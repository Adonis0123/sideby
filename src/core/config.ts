import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { type Static, Type } from 'typebox'
import { Value } from 'typebox/value'
import { RENAMED_THEMES } from '../panel/themes.ts'
import type { Account } from '../types.ts'
import { UserError } from './errors.ts'
import { lstatOrNull, parseJsonSafely, realpathOrNull, sha256, writeIfUnchanged } from './fs-safe.ts'
import { isPlainObject as isObj } from './leaf-util.ts'
import { takeFileLock } from './lock.ts'
import { SHARE_MODES } from './share-mode-names.ts'

const SharedItemSchema = Type.Object(
  {
    path: Type.String({ minLength: 1, pattern: '^(?!/)(?!.*(^|/)\\.\\.(/|$)).+$' }),
    // json-key needs a key and a main-side path, which the config does not offer.
    mode: Type.Union(SHARE_MODES.filter((m) => m !== 'json-key').map((m) => Type.Literal(m))),
    noSymlink: Type.Optional(Type.Boolean()),
    credential: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
)

export const ALIAS_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/

/** Shell keywords and builtins an alias must not shadow (`command() { command sideby … }` would recurse). */
export const RESERVED_ALIASES = new Set(
  'alias bg bind break builtin case cd command compgen complete continue declare dirs disown do done echo elif else enable esac eval exec exit export false fc fg fi for function getopts hash help history if in jobs kill let local logout popd printf pushd pwd read readonly return select set shift shopt source suspend test then time times trap true type typeset ulimit umask unalias unset until wait while sideby'.split(
    ' ',
  ),
)

export function aliasProblem(alias: string): string | null {
  if (!ALIAS_NAME.test(alias)) return `must match ${ALIAS_NAME.source}`
  if (RESERVED_ALIASES.has(alias)) return 'is a shell keyword, builtin or sideby itself'
  return null
}

/** One `aliases` value: an Account ref, or a ref plus Host arguments that only `sideby run` adds (ADR-0005). */
const AliasSchema = Type.Union([
  Type.String(),
  Type.Object(
    {
      account: Type.String({ pattern: '^[^:]+:.+$', description: 'The Account ref, `<family>:<name>`.' }),
      args: Type.Optional(
        Type.Array(Type.String(), {
          description:
            'Host arguments `sideby run <alias>` adds after the Account `args`, before the user’s.',
        }),
      ),
    },
    { additionalProperties: false },
  ),
])

export type AliasValue = Static<typeof AliasSchema>

/** The Account ref an Alias starts. */
export const aliasAccount = (value: AliasValue): string => (typeof value === 'string' ? value : value.account)

/** The Host arguments an Alias adds to `sideby run`; none for a plain ref. */
export const aliasArgs = (value: AliasValue | undefined): string[] =>
  typeof value === 'object' ? [...(value.args ?? [])] : []

/** `aliases` as alias → Account ref, for lookups that ignore the arguments. */
export function aliasRefs(aliases: Readonly<Record<string, AliasValue>> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(aliases ?? {}).map(([name, v]) => [name, aliasAccount(v)]))
}

const sameAlias = (a: AliasValue, b: AliasValue) =>
  aliasAccount(a) === aliasAccount(b) && JSON.stringify(aliasArgs(a)) === JSON.stringify(aliasArgs(b))

const describeAlias = (v: AliasValue) => {
  const args = aliasArgs(v)
  return args.length ? `${aliasAccount(v)} with ${args.join(' ')}` : aliasAccount(v)
}

const Percent = (description: string) =>
  Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description }))

/** Auto Handoff (spec §3.17, ADR-0010). Every key is optional; `handoffSettings` fills the defaults. */
const HandoffSchema = Type.Object(
  {
    auto: Type.Optional(
      Type.Boolean({
        description:
          'Hand a running session to the next account when its Quota runs low: within the family only with `sameFamily`, to other families only with `otherFamilies`, to API accounts only with `api`. Off by default.',
      }),
    ),
    sameFamily: Type.Optional(
      Type.Boolean({
        description:
          'Also hand off to an account of the same family (cc001 → cc002). The kind vendors are most likely to act on. Off by default.',
      }),
    ),
    otherFamilies: Type.Optional(
      Type.Boolean({
        description:
          'When no account of the family can take over, let accounts of other families take over, family by family in `familyOrder`. Off by default.',
      }),
    ),
    familyOrder: Type.Optional(
      Type.Array(Type.String(), {
        description:
          'Families to try with `otherFamilies`, first to last (for example ["codex", "grok"]); families left out come after, in the usual order.',
      }),
    ),
    api: Type.Optional(
      Type.Boolean({
        description:
          'Let API accounts take over as the last resort, when no subscription account can. They are billed per use and sideby does not cap spending. Off by default (ADR-0046).',
      }),
    ),
    prepareAt: Percent('Quota Pressure at which the session starts keeping a Handoff Brief (default 80).'),
    threshold: Percent(
      'Quota Pressure at which the Handoff begins (default 95). With `adaptive`, a window uses it until the run has measured a turn of it.',
    ),
    adaptive: Type.Optional(
      Type.Boolean({
        description:
          'Hand over by each window’s own pace: when it has less room left than 1.5 times its largest recent turn, between `prepareAt` and 99 (default true; ADR-0032). False uses `threshold` for every window.',
      }),
    ),
    waitIfResetWithinMinutes: Type.Optional(
      Type.Integer({
        minimum: 0,
        description:
          'Stay and wait when the full window resets within this many minutes (default 30; 0 never waits).',
      }),
    ),
    countdownSeconds: Type.Optional(
      Type.Integer({
        minimum: 0,
        description: 'Countdown before the next account starts; Enter cancels (default 10; 0 skips it).',
      }),
    ),
    crossOrganization: Type.Optional(
      Type.Array(Type.String(), {
        description:
          'Accounts (ref or short command) that may take over from an account of another organization.',
      }),
    ),
    families: Type.Optional(
      Type.Record(
        Type.String(),
        Type.Object(
          {
            policy: Type.Optional(
              Type.Union([Type.Literal('pressure'), Type.Literal('order')], {
                description:
                  '`pressure` picks the account with the most Quota left; `order` follows `order`.',
              }),
            ),
            order: Type.Optional(
              Type.Array(Type.String(), { description: 'Accounts (ref or short command) to try, in order.' }),
            ),
          },
          { additionalProperties: false },
        ),
        {
          description:
            'Handoff Order per family the session starts in: `pressure` (default) or an `order` list.',
        },
      ),
    ),
  },
  { additionalProperties: false },
)

/**
 * The `handoff` settings with every default filled in (`handoffSettings`). One schema for the type, the `--json`
 * outputs that carry it and the Panel page.
 */
export const HandoffSettingsSchema = Type.Object({
  auto: Type.Boolean(),
  sameFamily: Type.Boolean(),
  otherFamilies: Type.Boolean({
    description: 'Other AIs may take over when this one has no account that can (ADR-0046).',
  }),
  familyOrder: Type.Array(Type.String(), { description: 'The order other AIs are tried in.' }),
  api: Type.Boolean({ description: 'API accounts may take over, last; billed per use (ADR-0046).' }),
  prepareAt: Type.Number(),
  threshold: Type.Number(),
  adaptive: Type.Boolean(),
  waitIfResetWithinMinutes: Type.Number(),
  countdownSeconds: Type.Number(),
  crossOrganization: Type.Array(Type.String()),
  families: Type.Record(
    Type.String(),
    Type.Object({
      policy: Type.Union([Type.Literal('pressure'), Type.Literal('order')]),
      order: Type.Array(Type.String()),
    }),
  ),
})

export type HandoffSettings = Static<typeof HandoffSettingsSchema>

const CLOCK = '^([01][0-9]|2[0-3]):[0-5][0-9]$'
/** One Slot of Unattended Mode's Schedule (spec §3.37). Checked by hand where `unattended-hook` reads it. */
export const UnattendedSlotSchema = Type.Object(
  {
    name: Type.Optional(
      Type.String({ minLength: 1, maxLength: 60, description: 'What the Slot is called.' }),
    ),
    days: Type.Array(
      Type.Union([
        Type.Literal('mon'),
        Type.Literal('tue'),
        Type.Literal('wed'),
        Type.Literal('thu'),
        Type.Literal('fri'),
        Type.Literal('sat'),
        Type.Literal('sun'),
      ]),
      { minItems: 1, uniqueItems: true, description: 'The days it starts on.' },
    ),
    start: Type.String({ pattern: CLOCK, description: 'When it starts, `HH:MM` in 24-hour local time.' }),
    end: Type.String({
      pattern: CLOCK,
      description:
        'When it ends, `HH:MM`. An end before the start is the next day; an end equal to the start lasts the whole day.',
    }),
  },
  { additionalProperties: false },
)

/**
 * What `sideby edit` and the Panel's "Open settings.json" open the file with (spec §3.30, ADR-0033): `system` is the
 * system's default program; the others are editors sideby starts through their own command line.
 */
export const EDITORS = ['system', 'cursor', 'vscode', 'windsurf', 'zed'] as const
export type EditorChoice = (typeof EDITORS)[number]

export const ConfigSchema = Type.Object(
  {
    $schema: Type.Optional(Type.String()),
    panel: Type.Optional(
      Type.Object(
        {
          theme: Type.Optional(
            Type.String({
              enum: ['system', 'light', 'dark'],
              description: 'Panel colours: follow the system (default), always light, or always dark.',
            }),
          ),
          language: Type.Optional(
            Type.String({
              enum: ['auto', 'en', 'zh'],
              description: "Panel language: the browser's (default), English, or Chinese.",
            }),
          ),
          colorTheme: Type.Optional(
            Type.String({
              pattern: '^[a-z0-9][a-z0-9-]{0,39}$',
              description:
                'Panel Theme: a Built-in Theme (teal, the default, leaf, celeste, claude or codex; the old sky reads as celeste) or a Theme File in <config>/themes (spec §3.34).',
            }),
          ),
        },
        { additionalProperties: false, description: 'How the Panel looks (spec §3.29).' },
      ),
    ),
    menubar: Type.Optional(
      Type.Object(
        {
          hotkey: Type.Optional(
            Type.String({
              pattern: '^(off|((ctrl|opt|cmd|shift)\\+)+[a-z0-9])$',
              description:
                'The shortcut that opens the menu bar item from anywhere, such as `opt+x` (default), or `off`.',
            }),
          ),
          sort: Type.Optional(
            Type.String({
              enum: ['order', 'room'],
              description:
                'How each tool lists its accounts in the menu bar item: `order` (default) puts pinned accounts first, then the recommended one, then your order; `room` puts pinned accounts first, then the rest by available quota, as `sideby next` ranks them.',
            }),
          ),
        },
        { additionalProperties: false, description: 'The Menu Bar Item on macOS (spec §3.31).' },
      ),
    ),
    terminal: Type.Optional(
      Type.Object(
        {
          preferred: Type.Optional(
            Type.String({
              enum: [
                'terminal',
                'iterm2',
                'ghostty',
                'orca',
                'wezterm',
                'kitty',
                'alacritty',
                'windows-terminal',
                'custom',
              ],
              description: 'The terminal sideby opens for AI Tasks; without it sideby picks the one you use.',
            }),
          ),
          custom: Type.Optional(
            Type.String({
              description:
                'Your own launch command for `preferred: custom`, with `{cwd}` and `{cmd}` placeholders.',
            }),
          ),
        },
        { additionalProperties: false, description: 'The terminal AI Tasks open in (spec §3.28).' },
      ),
    ),
    editor: Type.Optional(
      Type.String({
        enum: [...EDITORS],
        description:
          'The editor `sideby edit` and the Panel open an account’s settings file with: `system` (the default) uses the system’s default program; `cursor`, `vscode`, `windsurf` and `zed` start that editor.',
      }),
    ),
    ask: Type.Optional(
      Type.Object(
        {
          account: Type.Optional(
            Type.String({
              description:
                'The account AI Tasks start (`<family>:<name>` or a short command); sideby picks one without it.',
            }),
          ),
          permissions: Type.Optional(
            Type.String({
              enum: ['checked', 'account'],
              description:
                "How AI Tasks start the Host (ADR-0070). `checked` (the default) removes the arguments that switch the Host's permission checks off and starts Claude Code in its auto mode (ADR-0031); `account` starts it with the Account's own arguments exactly as `sideby run` does, including a permission bypass you put there. Change it with `sideby ask --permissions`.",
            }),
          ),
        },
        { additionalProperties: false, description: 'AI Tasks (spec §3.28).' },
      ),
    ),
    accounts: Type.Optional(
      Type.Record(
        Type.String(),
        Type.Object(
          {
            args: Type.Optional(
              Type.Array(Type.String(), {
                description:
                  'Host arguments sideby starts the account with; `sideby config` and `sideby model` set only the model and effort ones.',
              }),
            ),
          },
          { additionalProperties: false },
        ),
        { description: 'Per-Account settings keyed by `<family>:<name>`.' },
      ),
    ),
    families: Type.Optional(
      Type.Record(
        Type.String({ minLength: 1 }),
        Type.Object(
          {
            args: Type.Optional(
              Type.Array(Type.String(), {
                description:
                  'Default Host arguments sideby passes when starting any account of this family, before `accounts.<ref>.args`, alias arguments and command-line arguments (ADR-0097).',
              }),
            ),
          },
          { additionalProperties: false },
        ),
        { description: 'Per-Family settings keyed by family id (such as `claude`, `codex`, `grok`, `agy`).' },
      ),
    ),
    aliases: Type.Optional(
      Type.Record(Type.String({ pattern: '^[A-Za-z_][A-Za-z0-9_-]*$' }), AliasSchema, {
        description:
          'Short shell function names created by `sideby shell-init`, mapped to an Account ref or to `{ account, args }`.',
      }),
    ),
    pickCommands: Type.Optional(
      Type.Record(Type.String({ pattern: '^[A-Za-z_][A-Za-z0-9_-]*$' }), Type.String({ minLength: 1 }), {
        description:
          'Pick Commands: short shell function names created by `sideby shell-init`, mapped to a Family. Each run starts the Account of that Family with the most Quota left, or the Main Account when none has Quota data (ADR-0035). They share one namespace with `aliases`.',
      }),
    ),
    ignore: Type.Optional(Type.Array(Type.String(), { description: 'Account refs that are not Accounts.' })),
    pluginDirs: Type.Optional(
      Type.Array(Type.String(), { description: 'Absolute or `~/` paths of Plugin directories.' }),
    ),
    plugins: Type.Optional(
      Type.Record(Type.String(), Type.Record(Type.String(), Type.Unknown()), {
        description: 'Per-Plugin settings; `enabled: false` turns a Plugin off.',
      }),
    ),
    extraSharedItems: Type.Optional(
      Type.Record(Type.String(), Type.Array(SharedItemSchema), {
        description:
          'Per family, more items each account shares with the main account: `{ path, mode }` with a relative path.',
      }),
    ),
    accountTitle: Type.Optional(
      Type.Boolean({
        description:
          'Set the terminal title to `[<short command or account>]` when sideby starts an Account, and keep Hosts that allow it (Codex) from replacing it. Off by default.',
      }),
    ),
    claudeMod: Type.Optional(
      Type.Boolean({
        description:
          "Load sideby's Claude Code mod (`--plugin-dir`, Claude Code 2.1.287 or later) when sideby starts a Claude Code account: a band with the Session Label, a toast when a Message arrives and a `/sessions` pane. On by default; false turns it off.",
      }),
    ),
    agyMod: Type.Optional(
      Type.Boolean({
        description:
          "Show the Session Label in Antigravity CLI's status bar and title via session-scoped `--settings` when sideby starts `agy` interactively (ADR-0088). On by default; false turns it off.",
      }),
    ),
    piMod: Type.Optional(
      Type.Boolean({
        description:
          "Load sideby's pi extension (`-e`) when sideby starts pi interactively: the current prompt's output speed in pi's footer. On by default; false turns it off.",
      }),
    ),
    resumeRouting: Type.Optional(
      Type.Boolean({
        description:
          'Make `sideby shell-init` also define Host-named functions (`claude`, `codex`, `grok`) that resume a session by id in the Account that holds it. Off by default.',
      }),
    ),
    handoff: Type.Optional(HandoffSchema),
    login: Type.Optional(
      Type.Object(
        {
          remind: Type.Optional(
            Type.Boolean({
              description:
                'Show one desktop notification when an account needs a new sign-in. On by default; `SIDEBY_NO_LOGIN_REMINDER` also turns it off.',
            }),
          ),
        },
        { additionalProperties: false, description: 'Expired sign-ins (ADR-0158).' },
      ),
    ),
    update: Type.Optional(
      Type.Object(
        {
          check: Type.Optional(
            Type.Boolean({
              description:
                'Ask the npm registry once a day whether a newer sideby exists, and say so after a command and in the Panel. On by default; `NO_UPDATE_NOTIFIER` or `SIDEBY_NO_UPDATE_NOTIFIER` also turn it off.',
            }),
          ),
          auto: Type.Optional(
            Type.Boolean({
              description:
                'Install a newer version by itself after a check, when no `sideby run` is running and the version is not a major one. Off by default.',
            }),
          ),
        },
        { additionalProperties: false, description: 'Update Check and Auto Update (ADR-0021).' },
      ),
    ),
    history: Type.Optional(
      Type.Object(
        {
          index: Type.Optional(
            Type.Boolean({
              description:
                "Keep a local History Index of every Session's title, Project, typed prompts and model replies (never tool output) in sideby's state folder, so Session History opens and searches at once. On by default; false stops it and deletes the index.",
            }),
          ),
        },
        { additionalProperties: false, description: 'Session History (spec §3.33, ADR-0042).' },
      ),
    ),
    network: Type.Optional(
      Type.Object(
        {
          guard: Type.Optional(
            Type.Boolean({
              description:
                "No longer read (ADR-0099): Network Guard's switch now lives in `~/.config/network-guard/config.json` (`$XDG_CONFIG_HOME/network-guard/config.json`), set with `sideby network on|off`. sideby copies this value there once when that file does not exist; it stays here for older sideby versions.",
            }),
          ),
          allow: Type.Optional(
            Type.Array(Type.String({ pattern: '^[A-Z]{2}$' }), {
              uniqueItems: true,
              description:
                'No longer read (ADR-0099): the allowed countries now live in `~/.config/network-guard/config.json`, set with `sideby network allow`. sideby copies this list there once when that file does not exist.',
            }),
          ),
        },
        {
          additionalProperties: false,
          description:
            'Network Guard as older sideby versions keep it (spec §3.35, ADR-0053); no longer read since ADR-0099.',
        },
      ),
    ),
    advisor: Type.Optional(
      Type.Object(
        {
          unlock: Type.Optional(
            Type.Boolean({
              description:
                "Unlock Claude Code's advisor (`/advisor`) in the sessions sideby starts for Claude subscription accounts, by setting `CLAUDE_CODE_ENABLE_EXPERIMENTAL_ADVISOR_TOOL=1` at launch (never when `CLAUDE_CODE_DISABLE_ADVISOR_TOOL` is set). Off by default; choosing a model with `sideby advisor <model>` turns it on.",
            }),
          ),
        },
        { additionalProperties: false, description: 'Advisor (spec §3.41, ADR-0074).' },
      ),
    ),
    claude: Type.Optional(
      Type.Object(
        {
          apiBetasOff: Type.Optional(
            Type.Boolean({
              description:
                "Give Claude API accounts `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1` when sideby starts them, for gateways that reject Claude Code's `anthropic-beta` headers. The account's own proxy.env and a value already in the environment win. Off by default; `sideby advisor <model>` turns it on when it removes that variable from a settings file API accounts share.",
            }),
          ),
          carryTrust: Type.Optional(
            Type.Boolean({
              description:
                'Carry folder trust between Claude accounts (spec §3.43, ADR-0078): before sideby starts an interactive Claude session in a folder this account has not trusted yet, when another Claude account of yours already trusts it (the folder, a parent folder outside any git repository, or the repository\'s main checkout), sideby copies that one trust mark (`projects["<path>"].hasTrustDialogAccepted`) into this account\'s `.claude.json`, so Claude Code does not ask again. It never adds trust no account gave. Off by default; turning it off does not remove marks already copied (`sideby trust undo` does).',
            }),
          ),
          shareMemory: Type.Optional(
            Type.Boolean({
              description:
                "Shared Project Memory (spec §3.44, ADR-0081): every interactive Claude session sideby starts in an account other than the main one reads and writes the main account's auto memory for its project (`~/.claude/projects/<project>/memory`, passed as `autoMemoryDirectory` through sideby's `--settings`), and `sideby doctor --fix` moves memory an account wrote on its own into the main account. Off by default; turning it off stops passing the folder and leaves the memory where it is.",
            }),
          ),
        },
        {
          additionalProperties: false,
          description:
            'Claude Code launches (spec §3.41, ADR-0074; `carryTrust`: spec §3.43, ADR-0078; `shareMemory`: spec §3.44, ADR-0081).',
        },
      ),
    ),
    skillScopes: Type.Optional(
      Type.Array(
        Type.Object(
          {
            name: Type.String({
              pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$',
              description: 'A short name for the scope, such as `work`.',
            }),
            paths: Type.Array(Type.String({ pattern: '^(~|~/.*|/.*)$' }), {
              minItems: 1,
              description:
                'Folders the skills belong to: absolute, or starting with `~/`. A project inside one of them (its main checkout, for a git worktree) sees the skills.',
            }),
            skills: Type.Array(Type.String({ pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' }), {
              description: 'Skill names, as the Host lists them (`deploy`, `my-plugin:review`).',
            }),
          },
          { additionalProperties: false },
        ),
        {
          description:
            "Skill Scopes (spec §3.49, ADR-0106): skills that belong to some folders only. A Claude Code or Codex session sideby starts in a git repository outside every path of the scopes that list a skill does not see that skill (Claude: `skillOverrides` in sideby's `--settings`; Codex: `-c skills.config`). Outside any git repository, in a folder sideby cannot tell and in sessions sideby does not start, every skill stays visible; other tools are left as they are (a skill manager may turn skills off there for every project). Not set: nothing is hidden.",
        },
      ),
    ),
    skillWorkflow: Type.Optional(
      Type.String({
        pattern: '^[a-z0-9][a-z0-9-]{0,39}$',
        description:
          'The workflow the Skills lists show, by its id in `sideby skills workflow` (spec §3.61, ADR-0141). Not set, or not usable in a folder: your own, else one that fits the skills you have.',
      }),
    ),
    manualSkills: Type.Optional(
      Type.Array(Type.String({ pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' }), {
        description:
          'Skills only you call (spec §3.63, ADR-0143), by the names `sideby skills list` shows. A Claude Code session sideby starts, in any folder, does not show them to the AI (`skillOverrides: user-invocable-only`); `/<name>` still runs them. Other tools still see them. A name with no skill on disk is ignored. Change it with `sideby skills manual`.',
      }),
    ),
    repoSkills: Type.Optional(
      Type.Array(
        Type.Object(
          {
            root: Type.String({
              pattern: '^(~|~/.*|/.*)$',
              description:
                "A git repository's main checkout: absolute, or starting with `~/`. Sessions in it or in any of its worktrees get this entry.",
            }),
            keep: Type.Array(Type.String({ pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' }), {
              description:
                "The repository's skills that stay listed as usual (folder names under `.claude/skills` or `.agents/skills`).",
            }),
            others: Type.Optional(
              Type.Union(
                [Type.Literal('user-invocable-only'), Type.Literal('name-only'), Type.Literal('off')],
                {
                  description:
                    'How Claude Code lists the rest: `user-invocable-only` (default; the AI does not see it, `/<name>` still runs it), `name-only` (its name without the description) or `off`. Codex turns the rest off whatever this says.',
                },
              ),
            ),
            collapse: Type.Optional(
              Type.Record(
                Type.String({ pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' }),
                Type.Union([
                  Type.Literal('name-only'),
                  Type.Literal('user-invocable-only'),
                  Type.Literal('off'),
                ]),
                {
                  additionalProperties: false,
                  description:
                    "Skills listed less in this repository's sessions (spec §3.51, ADR-0108), each at its own mode: any skill, your own, a scoped one or one the repository ships (even one in `keep`). Where several lists name a skill the strictest mode wins (`off` over `user-invocable-only` over `name-only`). Codex has no name-only: a name-only skill the checkout does not ship stays listed there; every other one is turned off.",
                },
              ),
            ),
          },
          { additionalProperties: false },
        ),
        {
          description:
            "Repository skills on demand (spec §3.50, ADR-0107): for a git repository whose main checkout is an entry's `root`, a Claude Code or Codex session sideby starts in it, or in one of its worktrees, lists the skills the session's own checkout ships in `.claude/skills` and `.agents/skills` (folder names only) and keeps those outside `keep` out of the AI's list (Claude: `skillOverrides` at `others` in sideby's `--settings`; Codex: `-c skills.config` with `enabled=false`). An entry's `collapse` lists any skill less there, each at its own mode (ADR-0108). A skill a Skill Scope turns off stays off. When the folders cannot be read, in other tools and in sessions sideby does not start, every skill stays listed. A skill manager usually writes the whole list. Not set: nothing changes.",
        },
      ),
    ),
    agy: Type.Optional(
      Type.Object(
        {
          pickGroup: Type.Optional(
            Type.String({
              minLength: 1,
              maxLength: 60,
              description:
                'Which Antigravity CLI quota model group sideby ranks when picking an account (`sideby next agy`, pick commands, and the Panel recommendation; ADR-0091). Default: `Gemini Models`.',
            }),
          ),
        },
        {
          additionalProperties: false,
          description: 'Antigravity CLI launches and account picking (ADR-0091).',
        },
      ),
    ),
    orca: Type.Optional(
      Type.Object(
        {
          target: Type.Optional(
            Type.String({
              pattern: '^(auto|agy:[a-z0-9][a-z0-9-]*)$',
              description:
                'Default Antigravity CLI account for new Orca Chats (`auto` or `agy:<name>`, ADR-0096). Defaults to `auto`.',
            }),
          ),
          autoTag: Type.Optional(
            Type.Boolean({
              description:
                'Automatically prefix new Orca Antigravity Chat tab titles with `[agy00x]` on first start (ADR-0096). Defaults to `false`.',
            }),
          ),
          fillChat: Type.Optional(
            Type.Boolean({
              description:
                "Let a click on a skill in Orca's sideby panel put its call into the Chat in front, through Orca's own computer-use helper on macOS; never sends it (ADR-0140). Defaults to `false`.",
            }),
          ),
          surface: Type.Optional(
            Type.Union([Type.Literal('chat'), Type.Literal('terminal')], {
              description:
                'How Orca opens Antigravity CLI AI Tasks and historical session continuations (`chat` or `terminal`, ADR-0098). Defaults to `chat`.',
            }),
          ),
          openLimit: Type.Optional(
            Type.Integer({
              minimum: 0,
              maximum: 50,
              description:
                'How many worktrees `sideby orca open` made may be in Orca at once; 0 for no limit (ADR-0111). Defaults to 3.',
            }),
          ),
        },
        {
          additionalProperties: false,
          description: 'Orca Antigravity Chat routing and `sideby orca open` (ADR-0096, ADR-0098, ADR-0111).',
        },
      ),
    ),
    unattended: Type.Optional(
      Type.Object(
        {
          schedule: Type.Optional(
            Type.Array(UnattendedSlotSchema, {
              description:
                "Slots that turn Unattended Mode on and off by themselves, in this computer's time zone. Empty by default.",
            }),
          ),
          answerWait: Type.Optional(
            Type.Union([Type.Integer({ minimum: 1, maximum: 120 }), Type.Literal(false)], {
              description:
                'Answer Wait (ADR-0077): how many minutes a question or a permission prompt shown in a Claude session sideby started waits for a person. Once it has waited this long with nobody answering and Unattended Mode is on, the session goes on as Unattended Mode would: the question with the recommended choice where it can be undone, the permission prompt refused (never allowed); each is kept as a Pending Decision. A turn that ended on a question written as text goes on the same way. `false`: never, questions wait for you. Not set: 10 minutes.',
            }),
          ),
          askWhileHere: Type.Optional(
            Type.Boolean({
              description:
                'When true (ADR-0094), sessions ask normally during Schedule Slots while the local macOS console is unlocked and had input within 10 minutes; defaults to true on first Slot creation on macOS, false when omitted on existing schedules.',
            }),
          ),
          whenAway: Type.Optional(
            Type.Boolean({
              description:
                'When true (ADR-0094), Unattended Mode activates automatically outside Schedule Slots when the local macOS console is locked or idle for 10+ minutes. False by default.',
            }),
          ),
        },
        {
          additionalProperties: false,
          description:
            'Unattended Mode (spec §3.37, ADR-0058): while it is on, sessions sideby starts never stop to wait for a person. Present once the feature is used; from then on sideby adds its hook to every Claude and Codex session it starts, so turning it on later covers sessions already running. `sideby config unset unattended` stops adding it.',
        },
      ),
    ),
    progress: Type.Optional(
      Type.Object(
        {
          every: Type.Optional(
            Type.Integer({
              minimum: 1,
              maximum: 240,
              description:
                'Progress Reminders: while a Claude session sideby started waits on background work (subagents, background commands), wake it every this many minutes so the model tells you in one or two sentences what it waits for. Each reminder is one model turn over the whole conversation, so it uses quota. Not set: off (the default). Sessions started afterwards get it; turning it off or changing the interval also reaches running sessions. Not while the session is unattended; Codex is not covered.',
            }),
          ),
        },
        { additionalProperties: false, description: 'Progress Reminders (spec §3.42, ADR-0076).' },
      ),
    ),
    browser: Type.Optional(
      Type.Object(
        {
          signIns: Type.Optional(
            Type.Boolean({
              description:
                "Look in Google Chrome's local data for which browser user signed in to each Account's website (key names only, never cookies or passwords; nothing leaves this computer). Off by default.",
            }),
          ),
          choices: Type.Optional(
            Type.Record(
              Type.String({ pattern: '^[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9-]*$' }),
              Type.String({ pattern: '^[\\w .-]{1,64}$' }),
              {
                description:
                  'The Chrome browser user (its folder, such as `Profile 7`) the user chose for an Account, by ref. It replaces what sideby found for that Account; set with `sideby browser set` or the Panel.',
              },
            ),
          ),
        },
        { additionalProperties: false, description: 'Browser Sign-ins (spec §3.24, ADR-0023).' },
      ),
    ),
    display: Type.Optional(
      Type.Object(
        {
          families: Type.Optional(
            Type.Array(Type.String({ minLength: 1 }), {
              uniqueItems: true,
              description:
                'Family ids in the order the Panel and `sideby list` show them; families not listed follow in their usual order.',
            }),
          ),
          accounts: Type.Optional(
            Type.Record(Type.String(), Type.Array(Type.String({ minLength: 1 }), { uniqueItems: true }), {
              description:
                'Per family, account names (not refs or short commands) in the order they are shown; accounts not listed follow, main first, then by name.',
            }),
          ),
          pinned: Type.Optional(
            Type.Record(Type.String(), Type.Array(Type.String({ minLength: 1 }), { uniqueItems: true }), {
              description:
                'Per family, the names of the accounts pinned to the top of their group, in the order they are shown; they lead the group in every sort. Resetting the order keeps them.',
            }),
          ),
          hiddenFamilies: Type.Optional(
            Type.Array(Type.String({ minLength: 1 }), {
              uniqueItems: true,
              description:
                'Family ids hidden from the Panel, the menu bar and `sideby list` (spec §3.25). Display only: they can still be started and picked by a Handoff.',
            }),
          ),
          hidden: Type.Optional(
            Type.Record(Type.String(), Type.Array(Type.String({ minLength: 1 }), { uniqueItems: true }), {
              description:
                'Per family, the names of the accounts hidden from the Panel, the menu bar and `sideby list`. Display only: they can still be started and picked by a Handoff.',
            }),
          ),
        },
        {
          additionalProperties: false,
          description:
            'Display Order (spec §3.25): the order you gave families and accounts in the Panel, the accounts you pinned, and what you hid. Display only: it never changes which account a Handoff picks.',
        },
      ),
    ),
    disabled: Type.Optional(
      Type.Object(
        {
          families: Type.Optional(
            Type.Array(Type.String({ minLength: 1 }), {
              uniqueItems: true,
              description:
                'Family ids paused from quota checks, picks, handoffs, AI Tasks and launches (ADR-0095). Session History and shared items stay intact.',
            }),
          ),
          accounts: Type.Optional(
            Type.Record(Type.String(), Type.Array(Type.String({ minLength: 1 }), { uniqueItems: true }), {
              description:
                'Per family, account names paused individually (ADR-0095); same-login directories are toggled together.',
            }),
          ),
          keep: Type.Optional(
            Type.Record(Type.String(), Type.Array(Type.String({ minLength: 1 }), { uniqueItems: true }), {
              description:
                'Per disabled family, API account names that stay runnable as explicit exceptions (ADR-0095). Preserved across enable/disable.',
            }),
          ),
        },
        {
          additionalProperties: false,
          description:
            'Disabled Families and Accounts (ADR-0095): pauses quota fetches, picks, handoffs and launches while keeping Session History and configuration.',
        },
      ),
    ),
    quota: Type.Optional(
      Type.Object(
        {
          check: Type.Optional(
            Type.Record(Type.String(), Type.Boolean(), {
              description:
                'Per family, whether sideby may ask for Quota in a way that costs a request (Grok: its own CLI asks xAI, at most every 15 minutes per account). On by default; `false` turns it off. Off in CI.',
            }),
          ),
        },
        { additionalProperties: false, description: 'Quota that sideby asks for (spec §3.26, ADR-0025).' },
      ),
    ),
    shellInitFile: Type.Optional(
      Type.Object(
        {
          zsh: Type.Optional(Type.String({ minLength: 1, description: 'The file for zsh.' })),
          bash: Type.Optional(Type.String({ minLength: 1, description: 'The file for bash.' })),
        },
        {
          additionalProperties: false,
          description:
            'Absolute or `~/` paths of files sideby rewrites with the `sideby shell-init <shell>` output whenever it adds an Account or an alias; source the file from your shell rc.',
        },
      ),
    ),
  },
  { additionalProperties: false, title: 'sideby config' },
)

export type Config = Static<typeof ConfigSchema>

/** The `handoff` settings with every default filled in. */
export function handoffSettings(config: Config): HandoffSettings {
  const h = config.handoff ?? {}
  return {
    auto: h.auto ?? false,
    sameFamily: h.sameFamily ?? false,
    otherFamilies: h.otherFamilies ?? false,
    familyOrder: [...(h.familyOrder ?? [])],
    api: h.api ?? false,
    prepareAt: h.prepareAt ?? 80,
    threshold: h.threshold ?? 95,
    adaptive: h.adaptive ?? true,
    waitIfResetWithinMinutes: h.waitIfResetWithinMinutes ?? 30,
    countdownSeconds: h.countdownSeconds ?? 10,
    crossOrganization: [...(h.crossOrganization ?? [])],
    families: Object.fromEntries(
      Object.entries(h.families ?? {}).map(([f, v]) => [
        f,
        { policy: v.policy ?? 'pressure', order: [...(v.order ?? [])] },
      ]),
    ),
  }
}

export class ConfigError extends UserError {}

// ---- Keys this sideby does not know (spec §3.10, ADR-0080). A newer sideby, or a typo, may leave a key the schema
// does not have. Reading ignores it and reports it; writing keeps it where it was; only `config set` refuses a new one.

/**
 * The node whose keys are walked; none inside a union. An alias is a ref or `{ account, args }`, and anything else in
 * that object stays an error (ADR-0005 keeps `env` out of aliases), as does every other value of a union.
 */
const objectForm = (node: SchemaNode): SchemaNode | undefined => (node.anyOf ? undefined : node)

const recordChild = (node: SchemaNode, key: string): SchemaNode | undefined =>
  Object.entries(node.patternProperties ?? {}).find(([re]) => new RegExp(re).test(key))?.[1]

/** Whether `key` is one a closed object node does not declare. Record keys are the user's own names, never unknown. */
const unknownIn = (node: SchemaNode, key: string): boolean =>
  !!node.properties && !Object.hasOwn(node.properties, key) && node.additionalProperties === false

/** The paths of keys in `value` that `node` does not declare, walking objects, records and arrays. */
function findUnknown(node: SchemaNode, value: unknown, path: string[], out: string[][]): void {
  if (Array.isArray(value)) {
    if (node.items)
      for (const [i, v] of value.entries()) findUnknown(node.items, v, [...path, String(i)], out)
    return
  }
  const form = isObj(value) ? objectForm(node) : undefined
  if (!form || !isObj(value)) return
  for (const [k, v] of Object.entries(value)) {
    if (unknownIn(form, k)) out.push([...path, k])
    else {
      const child =
        form.properties && Object.hasOwn(form.properties, k) ? form.properties[k] : recordChild(form, k)
      if (child) findUnknown(child, v, [...path, k], out)
    }
  }
}

/** A copy of `value` without the keys `node` does not declare. */
function stripUnknown(node: SchemaNode, value: unknown): unknown {
  if (Array.isArray(value)) return node.items ? value.map((v) => stripUnknown(node.items!, v)) : value
  const form = isObj(value) ? objectForm(node) : undefined
  if (!form || !isObj(value)) return value
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value)) {
    if (unknownIn(form, k)) continue
    const child =
      form.properties && Object.hasOwn(form.properties, k) ? form.properties[k] : recordChild(form, k)
    out[k] = child ? stripUnknown(child, v) : v
  }
  return out
}

const hasUnknown = (node: SchemaNode, value: unknown): boolean => {
  const found: string[][] = []
  findUnknown(node, value, [], found)
  return found.length > 0
}

/**
 * Puts the unknown keys of `orig` back into `edited`, which an edit made from `orig` without them. An unknown key stays
 * after the same sibling it followed; the known keys keep the edit's order. An object the edit removed keeps just its
 * unknown keys (a section emptied of known keys is not the user asking to drop a newer sideby's setting), but a record
 * entry the edit removed, or a list item it removed or changed, goes with its unknown keys (a list item has no name to
 * match it by). `drop` is the path `config unset` named: there nothing is put back.
 */
function graftUnknown(node: SchemaNode, orig: unknown, edited: unknown, drop: string[] | null): unknown {
  if ((drop && drop.length === 0) || !hasUnknown(node, orig)) return edited
  if (Array.isArray(orig)) {
    if (!Array.isArray(edited) || !node.items) return edited
    const used = new Set<number>()
    return edited.map((e) => {
      const same = JSON.stringify(e)
      const i = orig.findIndex(
        (o, j) => !used.has(j) && JSON.stringify(stripUnknown(node.items!, o)) === same,
      )
      if (i < 0) return e
      used.add(i)
      return orig[i]
    })
  }
  const form = objectForm(node)
  if (!form || !isObj(orig)) return edited
  const sub = (k: string) => (drop && drop[0] === k ? drop.slice(1) : null)
  if (form.patternProperties && !form.properties) {
    if (!isObj(edited)) return edited
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(edited)) {
      const child = recordChild(form, k)
      out[k] = child && Object.hasOwn(orig, k) ? graftUnknown(child, orig[k], v, sub(k)) : v
    }
    return out
  }
  if (!form.properties || (edited !== undefined && !isObj(edited))) return edited
  const now = edited ?? {}
  // Each kept key of `orig` that the edit does not have goes after the last key before it that the edit kept.
  const after = new Map<string | null, [string, unknown][]>()
  let anchor: string | null = null
  for (const [k, v] of Object.entries(orig)) {
    if (Object.hasOwn(now, k)) {
      anchor = k
      continue
    }
    let kept: unknown
    if (unknownIn(form, k)) kept = sub(k)?.length === 0 ? undefined : v
    else if (form.properties[k]) kept = graftUnknown(form.properties[k], v, undefined, sub(k))
    if (kept !== undefined) after.set(anchor, [...(after.get(anchor) ?? []), [k, kept]])
  }
  const out: Record<string, unknown> = Object.fromEntries(after.get(null) ?? [])
  for (const [k, v] of Object.entries(now)) {
    const child = form.properties[k]
    out[k] = child && Object.hasOwn(orig, k) ? graftUnknown(child, orig[k], v, sub(k)) : v
    for (const [uk, uv] of after.get(k) ?? []) out[uk] = uv
  }
  return edited === undefined && Object.keys(out).length === 0 ? undefined : out
}

/** The first way `data` (unknown keys already left out) does not match the schema, or null. */
function schemaProblem(data: unknown): { where: string; message: string } | null {
  if (Value.Check(ConfigSchema, data)) return null
  const first = [...Value.Errors(ConfigSchema, data)][0]
  // A key the schema does not have shows up as "schema is false" or "must not have additional properties".
  const extra = first?.message === 'schema is false' || first?.keyword === 'additionalProperties'
  return {
    where: first?.instancePath || '/',
    message: extra ? 'is not a config key' : (first?.message ?? 'is invalid'),
  }
}

/**
 * What `sideby list` and `sideby doctor` say about a key this sideby does not know (ADR-0080): why it is there and
 * what to do. Never printed by `loadConfig`, which hooks and `--json` commands use too.
 */
export function unknownConfigKeyNote(key: string, version: string): string {
  return `config key "${key}" is not one sideby ${version} knows, so it is ignored: a newer sideby wrote it, or it is a typo. Run \`sideby update\` to get the newer sideby, or remove it with \`sideby config unset ${key} --yes\``
}

export interface ConfigRead {
  config: Config
  /** Keys in the file this sideby does not know, as dot paths (`claude.someKey`); left out of `config`. */
  unknownKeys: string[]
}

// WHY: TypeBox schema validation dominates repeated loadConfig() calls on unchanged files; memoize by exact raw bytes.
const configReadCache = new Map<string, { raw: string; result: ConfigRead }>()
const CONFIG_CACHE_MAX = 16

/** `loadConfig`, and also the keys in the file this sideby does not know. */
export async function readConfig(file: string): Promise<ConfigRead> {
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch (err) {
    configReadCache.delete(file)
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { config: {}, unknownKeys: [] }
    throw new ConfigError(`cannot read ${file}: ${(err as Error).message}`)
  }
  const hit = configReadCache.get(file)
  if (hit && hit.raw === raw) return structuredClone(hit.result)
  configReadCache.delete(file)
  let parsed: unknown
  try {
    parsed = parseJsonSafely(raw, file)
  } catch {
    throw new ConfigError(`${file} is not valid JSON; fix the syntax or delete the file`)
  }
  const schema = ConfigSchema as unknown as SchemaNode
  const found: string[][] = []
  findUnknown(schema, parsed, [], found)
  const data = found.length ? stripUnknown(schema, parsed) : parsed
  const problem = schemaProblem(data)
  if (problem) throw new ConfigError(`${file}: ${problem.where} ${problem.message}; see schemas/config.json`)
  const config = checkLoaded(file, data as Config)
  const result: ConfigRead = { config, unknownKeys: found.map((p) => p.join('.')) }
  if (configReadCache.size >= CONFIG_CACHE_MAX && !configReadCache.has(file)) {
    const oldest = configReadCache.keys().next().value
    if (oldest !== undefined) configReadCache.delete(oldest)
  }
  configReadCache.set(file, { raw, result: structuredClone(result) })
  return result
}

/**
 * Reads the config file; a missing file is `{}`. Keys this sideby does not know are left out and not an error
 * (`readConfig` lists them); a known key with a wrong value is. Prints nothing.
 */
export async function loadConfig(file: string): Promise<Config> {
  return (await readConfig(file)).config
}

function checkLoaded(file: string, data: Config): Config {
  const handoff = handoffSettings(data)
  if (handoff.prepareAt >= handoff.threshold)
    throw new ConfigError(
      `${file}: handoff.prepareAt (${handoff.prepareAt}) must be lower than handoff.threshold (${handoff.threshold}); lower prepareAt or raise threshold`,
    )
  // TypeBox does not enforce key patterns on records; alias names become shell function names.
  for (const alias of Object.keys(data.aliases ?? {})) {
    const problem = aliasProblem(alias)
    if (problem)
      throw new ConfigError(`${file}: alias "${alias}" ${problem} (it becomes a shell function name)`)
  }
  const shortProblem = shortCommandProblem(data)
  if (shortProblem) throw new ConfigError(`${file}: ${shortProblem}`)
  // Built-in Themes renamed with the design system (sky is now celeste): an old name reads as the new one,
  // so a Panel set up before keeps a Theme instead of falling back.
  const color = data.panel?.colorTheme
  if (color && Object.hasOwn(RENAMED_THEMES, color))
    data.panel = { ...data.panel, colorTheme: RENAMED_THEMES[color] }
  return data
}

/** A Pick Command whose name is unsafe in a shell or also an Alias (they share one namespace), or null. */
function shortCommandProblem(data: Config): string | null {
  for (const name of Object.keys(data.pickCommands ?? {})) {
    const problem = aliasProblem(name)
    if (problem)
      return `pick command "${name}" ${problem} (it becomes a shell function name); pick another name`
    if (data.aliases && Object.hasOwn(data.aliases, name))
      return `"${name}" is both an alias and a pick command; remove one with \`sideby alias rm ${name}\` and add it again`
  }
  return null
}

/** Where the config file is read and written: the target of a link (a dotfiles manager may link it). */
async function configTarget(file: string): Promise<string> {
  return (await lstatOrNull(file))?.isSymbolicLink() ? ((await realpathOrNull(file)) ?? file) : file
}

/**
 * Re-reads the config file, lets `edit` change one top-level `key` (the keys sideby writes are listed in spec §3.10;
 * `sideby config set|unset` may change any but plugin settings, §3.29), and an `edit` that returns undefined removes it, and writes the result: every other key and their order kept (with `$schema`), 2-space JSON
 * with a trailing newline, atomically, keeping the file's mode (0600 for a new file). Refuses, without writing, a
 * file that is not valid JSON or not a valid config, a result that is not a valid config, or a file that changed
 * while sideby wrote it. `edit` returns null to leave the file alone; `dryRun` returns the change without writing.
 * `retry` names what to do again after a fix.
 */
async function editConfigKey<K extends Exclude<keyof Config, '$schema'>>(
  file: string,
  key: K,
  retry: string,
  edit: (current: Config[K] | undefined) => Config[K] | null,
  opts: { dryRun?: boolean; drop?: string[] } = {},
): Promise<{ changed: boolean; before: Config[K] | undefined; after: Config[K] | undefined }> {
  const { target, raw, data } = await readConfigForEdit(file, retry)
  // The edit and every check see only the keys this sideby knows; the others go back in when the file is written
  // (ADR-0080), so a key the edit adds that the schema does not have is still refused.
  const schema = ConfigSchema as unknown as SchemaNode
  const known = stripUnknown(schema, data) as Record<string, unknown>
  const before = known[key] as Config[K] | undefined
  const after = edit(before)
  if (after === null || JSON.stringify(after) === JSON.stringify(before))
    return { changed: false, before, after: before }
  // A new file gets the schema link editors use for completion; an existing file keeps its keys in order.
  const next: Record<string, unknown> =
    raw === null
      ? { $schema: 'https://unpkg.com/sideby/schemas/config.json', [key]: after }
      : { ...known, [key]: after }
  if (after === undefined) delete next[key]
  const problem = schemaProblem(next)
  if (problem) {
    const where = problem.where.replace(/^\//, '').split('/').join('.') || key
    throw new ConfigError(
      `${where} ${problem.message}, so nothing was changed; \`sideby config get\` lists the keys and the values they take`,
      { code: 'bad-value' },
    )
  }
  for (const alias of Object.keys((next as Config).aliases ?? {})) {
    const problem = aliasProblem(alias)
    if (problem)
      throw new ConfigError(
        `alias "${alias}" ${problem} (it becomes a shell function name); pick another name`,
        {
          code: 'bad-value',
        },
      )
  }
  const shortProblem = shortCommandProblem(next as Config)
  if (shortProblem) throw new ConfigError(shortProblem, { code: 'bad-value' })
  const h = handoffSettings(next as Config)
  if (h.prepareAt >= h.threshold)
    throw new ConfigError(
      `handoff.prepareAt must be lower than handoff.threshold; fix them in ${file} and ${retry} again`,
    )
  let out = next
  if (raw !== null) {
    const kept = schema.properties?.[key]
      ? graftUnknown(schema.properties[key], data[key], after, opts.drop ?? null)
      : after
    // A section that holds only keys this sideby does not know stays as it is: nothing changes.
    if (JSON.stringify(kept) === JSON.stringify(data[key])) return { changed: false, before, after: before }
    out = { ...data, [key]: kept }
    if (kept === undefined) delete out[key]
  }
  if (opts.dryRun) return { changed: true, before, after }
  await writeConfigFile(file, target, raw, out)
  return { changed: true, before, after }
}

/** The config file for a change: its real path, its text (null when missing) and the JSON object in it. */
async function readConfigForEdit(
  file: string,
  retry: string,
): Promise<{ target: string; raw: string | null; data: Record<string, unknown> }> {
  const target = await configTarget(file)
  let raw: string | null = null
  try {
    raw = await readFile(target, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT')
      throw new ConfigError(`cannot read ${file}: ${(err as Error).message}`)
  }
  if (raw === null) return { target, raw, data: {} }
  let parsed: unknown
  try {
    parsed = parseJsonSafely(raw, file)
  } catch {
    throw new ConfigError(`${file} is not valid JSON; nothing was changed. Fix the syntax and ${retry} again`)
  }
  if (!isObj(parsed))
    throw new ConfigError(`${file} is not a JSON object; nothing was changed. Fix it and ${retry} again`)
  const problem = schemaProblem(stripUnknown(ConfigSchema as unknown as SchemaNode, parsed))
  if (problem) {
    const where = problem.where.replace(/^\//, '').split('/').join('.') || 'the file'
    throw new ConfigError(
      `${file}: ${where} ${problem.message}, so nothing was changed. Fix it in the file (schemas/config.json lists the values it takes) and ${retry} again`,
    )
  }
  return { target, raw, data: parsed }
}

/** Writes `data` as 2-space JSON atomically, keeping the file's mode (0600 for a new file), only if it did not change. */
async function writeConfigFile(
  file: string,
  target: string,
  raw: string | null,
  data: Record<string, unknown>,
): Promise<void> {
  const st = raw === null ? null : await lstatOrNull(target)
  if (raw === null) await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  const written = await writeIfUnchanged(
    target,
    raw === null ? null : sha256(raw),
    `${JSON.stringify(data, null, 2)}\n`,
    st ? st.mode & 0o777 : 0o600,
  )
  if (!written)
    throw new ConfigError(`${file} changed while sideby was writing it; nothing was changed. Try again`)
}

/**
 * `sideby config unset <key>` for a key in the file this sideby does not know (ADR-0080): removes just that key, and
 * objects it leaves empty. Null when the file has no such unknown key.
 */
async function unsetUnknownKey(
  file: string,
  key: string,
  opts: { dryRun?: boolean },
): Promise<ConfigChange | null> {
  const { target, raw, data } = await readConfigForEdit(file, 'run the command')
  const found: string[][] = []
  findUnknown(ConfigSchema as unknown as SchemaNode, data, [], found)
  const path = found.find((p) => p.join('.') === key)
  if (!path) return null
  const before = getIn(data, path)
  if (!opts.dryRun) {
    const next = structuredClone(data)
    const chain: unknown[] = [next]
    for (const seg of path.slice(0, -1)) chain.push((chain.at(-1) as Record<string, unknown>)[seg])
    for (let i = path.length - 1; i >= 0; i--) {
      const parent = chain[i] as Record<string, unknown> | unknown[]
      const child = (parent as Record<string, unknown>)[path[i]!]
      if (i < path.length - 1 && !isEmptyObject(child)) break
      if (Array.isArray(parent)) break
      delete parent[path[i]!]
    }
    await writeConfigFile(file, target, raw, next)
  }
  return { key, before, after: undefined, changed: true }
}

async function editConfigAliases(
  file: string,
  retry: string,
  edit: (current: Record<string, AliasValue>) => Record<string, AliasValue> | null,
): Promise<Record<string, AliasValue>> {
  const r = await editConfigKey(file, 'aliases', retry, (current) => edit(current ?? {}))
  return r.after ?? {}
}

export type HandoffConfig = NonNullable<Config['handoff']>

/**
 * `sideby handoff enable|disable` (spec §3.17): changes the config `handoff` key with `edit` (see `editConfigKey`
 * for how the file is written). With `dryRun`, shows the change without writing.
 */
export function editConfigHandoff(
  file: string,
  edit: (current: HandoffConfig) => HandoffConfig,
  opts: { dryRun?: boolean } = {},
): Promise<{ changed: boolean; before: HandoffConfig | undefined; after: HandoffConfig | undefined }> {
  return editConfigKey(file, 'handoff', 'run the command', (current) => edit(current ?? {}), opts)
}

export type UpdateConfig = NonNullable<Config['update']>

/**
 * The Panel's Auto Update switch (spec §3.23): changes the config `update` key with `edit` (see `editConfigKey` for
 * how the file is written). With `dryRun`, shows the change without writing.
 */
export function editConfigUpdate(
  file: string,
  edit: (current: UpdateConfig) => UpdateConfig,
  opts: { dryRun?: boolean } = {},
): Promise<{ changed: boolean; before: UpdateConfig | undefined; after: UpdateConfig | undefined }> {
  return editConfigKey(file, 'update', 'change the setting', (current) => edit(current ?? {}), opts)
}

export type AdvisorConfig = NonNullable<Config['advisor']>

/**
 * `sideby advisor` and the Panel's Advisor dialog (spec §3.41): changes the config `advisor` key with `edit` (see
 * `editConfigKey` for how the file is written); `edit` returns undefined to remove the section. With `dryRun`, shows
 * the change without writing.
 */
export function editConfigAdvisor(
  file: string,
  edit: (current: AdvisorConfig) => AdvisorConfig | undefined,
  opts: { dryRun?: boolean } = {},
): Promise<{ changed: boolean; before: AdvisorConfig | undefined; after: AdvisorConfig | undefined }> {
  return editConfigKey(file, 'advisor', 'change the setting', (current) => edit(current ?? {}), opts)
}

export type ClaudeConfig = NonNullable<Config['claude']>

/**
 * The config `claude` key (spec §3.41, §3.43): changed with `edit` (see `editConfigKey` for how the file is written);
 * `edit` returns undefined to remove the section, or null to leave the file as it is. With `dryRun`, shows the change
 * without writing.
 */
export function editConfigClaude(
  file: string,
  edit: (current: ClaudeConfig) => ClaudeConfig | undefined | null,
  opts: { dryRun?: boolean } = {},
): Promise<{ changed: boolean; before: ClaudeConfig | undefined; after: ClaudeConfig | undefined }> {
  return editConfigKey(file, 'claude', 'change the setting', (current) => edit(current ?? {}), opts)
}

export type UnattendedConfig = NonNullable<Config['unattended']>

/**
 * `sideby unattended on|schedule …` (spec §3.37): changes the config `unattended` key with `edit` (see `editConfigKey`
 * for how the file is written); `edit` gets `undefined` while the section is missing and returns null to leave it.
 */
export function editConfigUnattended(
  file: string,
  edit: (current: UnattendedConfig | undefined) => UnattendedConfig | null,
): Promise<{
  changed: boolean
  before: UnattendedConfig | undefined
  after: UnattendedConfig | undefined
}> {
  return editConfigKey(file, 'unattended', 'run the command', edit)
}

export type BrowserConfig = NonNullable<Config['browser']>

/**
 * `sideby browser --enable|--disable` and the Panel's switch (spec §3.24): changes the config `browser` key with
 * `edit` (see `editConfigKey` for how the file is written). With `dryRun`, shows the change without writing.
 */
export function editConfigBrowser(
  file: string,
  edit: (current: BrowserConfig) => BrowserConfig,
  opts: { dryRun?: boolean } = {},
): Promise<{ changed: boolean; before: BrowserConfig | undefined; after: BrowserConfig | undefined }> {
  return editConfigKey(file, 'browser', 'change the setting', (current) => edit(current ?? {}), opts)
}

export type DisplayConfig = NonNullable<Config['display']>
export type DisabledConfig = NonNullable<Config['disabled']>

/** WHY: deduplicates and drops empty arrays/records so `config.disabled` stays canonical across CLI and Panel (ADR-0095). */
export function normalizeDisabledConfig(disabled: DisabledConfig | undefined): DisabledConfig {
  const dedupe = (list: readonly string[] | undefined) => [...new Set(list ?? [])]
  const cleanMap = (r: Record<string, string[]> | undefined) =>
    Object.fromEntries(
      Object.entries(r ?? {})
        .map(([k, v]) => [k, dedupe(v)] as const)
        .filter(([, v]) => v.length > 0),
    )
  const families = dedupe(disabled?.families)
  const accounts = cleanMap(disabled?.accounts)
  const keep = cleanMap(disabled?.keep)
  return {
    ...(families.length ? { families } : {}),
    ...(Object.keys(accounts).length ? { accounts } : {}),
    ...(Object.keys(keep).length ? { keep } : {}),
  }
}

/** WHY: atomically updates `config.disabled` under concurrent-change retry so parallel writes do not clobber (ADR-0095 F09). */
export async function editConfigDisabled(
  file: string,
  disabled:
    | DisabledConfig
    | undefined
    | ((current: DisabledConfig | undefined) => DisabledConfig | undefined),
): Promise<{ changed: boolean; before: DisabledConfig | undefined; after: DisabledConfig | undefined }> {
  const target = await configTarget(file)
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  const release = await takeFileLock(join(dirname(target), 'config.lock'), {
    staleMs: 10_000,
    beatMs: 2_000,
    maxMs: 30_000,
    wait: { timeoutMs: 3_000, pollMs: 20 },
  })
  if (!release) throw new ConfigError(`${file} is busy; nothing was changed. Try again`)
  try {
    const maxAttempts = typeof disabled === 'function' ? 5 : 1
    for (let attempt = 1; ; attempt++) {
      try {
        return await editConfigKey(file, 'disabled', 'change the setting', (current) => {
          const next = normalizeDisabledConfig(typeof disabled === 'function' ? disabled(current) : disabled)
          return Object.keys(next).length ? next : undefined
        })
      } catch (err) {
        if (
          attempt < maxAttempts &&
          err instanceof ConfigError &&
          /changed while sideby was writing it/.test(err.message)
        )
          continue
        throw err
      }
    }
  } finally {
    await release().catch(() => {})
  }
}

/**
 * The Panel's drag and drop (spec §3.25): replaces the config `display` key, or removes it when `display` is undefined
 * or empty (see `editConfigKey` for how the file is written).
 */
export function editConfigDisplay(
  file: string,
  display: DisplayConfig | undefined,
): Promise<{ changed: boolean; before: DisplayConfig | undefined; after: DisplayConfig | undefined }> {
  const lists = (r: Record<string, string[]> | undefined) =>
    Object.fromEntries(Object.entries(r ?? {}).filter(([, names]) => names.length))
  const accounts = lists(display?.accounts)
  const pinned = lists(display?.pinned)
  const hidden = lists(display?.hidden)
  const next: DisplayConfig = {
    ...(display?.families?.length ? { families: [...display.families] } : {}),
    ...(Object.keys(accounts).length ? { accounts } : {}),
    ...(Object.keys(pinned).length ? { pinned } : {}),
    ...(display?.hiddenFamilies?.length ? { hiddenFamilies: [...display.hiddenFamilies] } : {}),
    ...(Object.keys(hidden).length ? { hidden } : {}),
  }
  return editConfigKey(file, 'display', 'move it again', () => (Object.keys(next).length ? next : undefined))
}

export type QuotaConfig = NonNullable<Config['quota']>

/**
 * The Panel's Quota check switch (spec §3.26): `false` writes `quota.check.<family>: false`, `true` removes that key
 * (on is the default), and an empty `quota` goes away with it (see `editConfigKey` for how the file is written).
 */
export function editConfigQuotaCheck(
  file: string,
  family: string,
  on: boolean,
): Promise<{ changed: boolean; before: QuotaConfig | undefined; after: QuotaConfig | undefined }> {
  return editConfigKey(file, 'quota', 'change the setting', (current) => {
    const check = { ...(current?.check ?? {}) }
    if (on) delete check[family]
    else check[family] = false
    const { check: _old, ...rest } = current ?? {}
    const next: QuotaConfig = { ...rest, ...(Object.keys(check).length ? { check } : {}) }
    return Object.keys(next).length ? next : undefined
  })
}

export type ProgressConfig = NonNullable<Config['progress']>

/**
 * `sideby progress on|off` and the Panel's switch (spec §3.42): a number writes `progress.every`, undefined removes
 * `progress` (off is the default) (see `editConfigKey` for how the file is written).
 */
export function editConfigProgress(
  file: string,
  every: number | undefined,
): Promise<{ changed: boolean; before: ProgressConfig | undefined; after: ProgressConfig | undefined }> {
  return editConfigKey(file, 'progress', 'change the setting', (current) => {
    const { every: _old, ...rest } = current ?? {}
    const next: ProgressConfig = { ...rest, ...(every === undefined ? {} : { every }) }
    return Object.keys(next).length ? next : undefined
  })
}

export type OrcaConfig = NonNullable<Config['orca']>
export type OrcaSurface = 'chat' | 'terminal'

/** Effective Orca launch surface for `agy` AI Tasks and history opens (`chat` by default, ADR-0098). */
export function orcaSurfaceOf(config: Pick<Config, 'orca'> | undefined): OrcaSurface {
  return config?.orca?.surface === 'terminal' ? 'terminal' : 'chat'
}

/** WHY: writes `config.orca` and drops defaults (`target: 'auto'`, `autoTag: false`, `fillChat: false`, `surface: 'chat'`) so config stays minimal (ADR-0096, ADR-0098). */
export function editConfigOrca(
  file: string,
  edit: (current: OrcaConfig) => OrcaConfig | undefined,
  opts: { dryRun?: boolean } = {},
): Promise<{ changed: boolean; before: OrcaConfig | undefined; after: OrcaConfig | undefined }> {
  return editConfigKey(
    file,
    'orca',
    'change the setting',
    (current) => {
      const next = edit(current ?? {})
      if (!next) return undefined
      const cleaned: OrcaConfig = {
        ...next,
        ...(next.target === undefined || next.target === 'auto' ? {} : { target: next.target }),
      }
      if (next.target === 'auto') delete cleaned.target
      if (!next.autoTag) delete cleaned.autoTag
      if (!next.fillChat) delete cleaned.fillChat
      if (!next.surface || next.surface === 'chat') delete cleaned.surface
      return Object.keys(cleaned).length ? cleaned : undefined
    },
    opts,
  )
}

/** ADR-0141: writes config `skillWorkflow`; undefined leaves the choice to sideby. */
export const editSkillWorkflow = (file: string, id: string | undefined) =>
  editConfigKey(file, 'skillWorkflow', 'change the workflow', () => id)

/** ADR-0143: writes config `manualSkills` with `edit`, each name once; an empty list removes the key. */
export const editManualSkills = (file: string, edit: (current: readonly string[]) => string[]) =>
  editConfigKey(file, 'manualSkills', 'change your manual skills', (current) => {
    const next = [...new Set(edit(current ?? []))]
    return next.length ? next : undefined
  })

export type AccountsConfig = NonNullable<Config['accounts']>
export type FamiliesConfig = NonNullable<Config['families']>

/** Default Host arguments configured for a Family (`families.<id>.args`, ADR-0097). */
export function familyArgsOf(config: Pick<Config, 'families'>, familyId: string): string[] {
  const args = config.families?.[familyId]?.args
  return args ? [...args] : []
}

/**
 * Sets or clears `families.<familyId>.args` in the config file (ADR-0097). Empty `args` removes the family entry
 * (and `families` when nothing remains). With `dryRun`, previews the change without writing.
 */
export async function setFamilyArgs(
  file: string,
  familyId: string,
  args: readonly string[],
  opts: { dryRun?: boolean } = {},
): Promise<{ before: string[]; after: string[]; changed: boolean }> {
  const clean = args.filter((a) => a.length > 0)
  const r = await editConfigKey(
    file,
    'families',
    `run \`sideby args ${familyId}\``,
    (current) => {
      const next: FamiliesConfig = { ...(current ?? {}) }
      if (clean.length) next[familyId] = { ...next[familyId], args: [...clean] }
      else if (next[familyId]) {
        const rest = { ...next[familyId] }
        delete rest.args
        if (Object.keys(rest).length) next[familyId] = rest
        else delete next[familyId]
      }
      return Object.keys(next).length ? next : undefined
    },
    opts,
  )
  return {
    before: [...(r.before?.[familyId]?.args ?? [])],
    after: [...(r.after?.[familyId]?.args ?? [])],
    changed: r.changed,
  }
}

/**
 * `sideby model` (spec §3.19): changes the config `accounts` key with `edit` (see `editConfigKey` for how the file is
 * written). With `dryRun`, shows the change without writing.
 */
export function editConfigAccounts(
  file: string,
  /** Returns null to leave the file as it is. */
  edit: (current: AccountsConfig) => AccountsConfig | null,
  opts: { dryRun?: boolean } = {},
): Promise<{ changed: boolean; before: AccountsConfig | undefined; after: AccountsConfig | undefined }> {
  return editConfigKey(file, 'accounts', 'run the command', (current) => edit(current ?? {}), opts)
}

/**
 * Adds `alias → ref` to the config file's `aliases`, as `{ account, args }` when `args` is not empty (see
 * `editConfigAliases` for how the file is written). Refuses an invalid alias, or one that already starts another
 * Account or the same Account with other arguments. Returns the aliases now in the file.
 */
export async function addConfigAlias(
  file: string,
  alias: string,
  ref: string,
  args: readonly string[] = [],
): Promise<{ status: 'added' | 'exists'; aliases: Record<string, AliasValue> }> {
  const problem = aliasProblem(alias)
  if (problem) throw new ConfigError(`alias "${alias}" ${problem} (it becomes a shell function name)`)
  const value: AliasValue = args.length ? { account: ref, args: [...args] } : ref
  let status: 'added' | 'exists' = 'added'
  const aliases = await editConfigAliases(file, 'add the alias', (current) => {
    if (!Object.hasOwn(current, alias)) return { ...current, [alias]: value }
    if (!sameAlias(current[alias]!, value))
      throw new ConfigError(
        `alias "${alias}" already starts ${describeAlias(current[alias]!)}; pick another name, or remove it first with \`sideby alias rm ${alias}\``,
      )
    status = 'exists'
    return null
  })
  return { status, aliases }
}

/** ADR-0144: what the config said about an Account before it was pointed at another one; nothing when it named it nowhere. */
export interface RepointedConfig {
  /** Each Alias that started the Account, with the target it had (never its arguments). */
  aliases: Record<string, string>
  ask?: string
  pinned?: string[]
  handoff?: { crossOrganization?: string[]; orders?: Record<string, string[]> }
  /** What only described the Account and was dropped: its place in the lists, and the names of the options in its own
   * `accounts` entry (never their values, which are free text). */
  dropped?: { accounts?: string[]; hidden?: string[]; settings?: string[] }
}

/**
 * ADR-0144: points everything in the config that names the Account `from` at `to`, in one write of the file as it is
 * now. `names` says whether a saved target means `from`; an Alias keeps its arguments. `before` gets what the file
 * said and runs before the write; the write is refused when the file changed since it was read. Without `before`,
 * nothing is written. What only describes `from` stays (`dropConfigAccount`).
 */
export async function repointConfigAccount(
  file: string,
  from: Account,
  to: Account,
  names: (target: string) => boolean,
  before?: (was: RepointedConfig) => Promise<void>,
): Promise<RepointedConfig> {
  const { target, raw, data } = await readConfigForEdit(file, 'run the command')
  const was: RepointedConfig = { aliases: {} }
  if (raw === null) return was
  const next = structuredClone(data) as Config & Record<string, unknown>
  for (const [name, value] of Object.entries(next.aliases ?? {})) {
    if (!names(aliasAccount(value))) continue
    was.aliases[name] = aliasAccount(value)
    next.aliases![name] = typeof value === 'string' ? to.ref : { ...value, account: to.ref }
  }
  // WHY: read as Auto Handoff reads these lists (`refOf` in `handoff-select.ts`): a short command, else a full ref. A
  // bare account name means nothing there, and must not start to mean the Main Account.
  const means = (x: string) =>
    Object.hasOwn(next.aliases ?? {}, x) ? Object.hasOwn(was.aliases, x) : x === from.ref
  const swap = (list: string[], is: (x: string) => boolean, into: string) => [
    ...new Set(list.map((x) => (is(x) ? into : x))),
  ]
  // WHY: AI Tasks compare this with an Account's full ref, so a short command here is written as one.
  const ask = next.ask?.account
  if (ask && (Object.hasOwn(next.aliases ?? {}, ask) ? Object.hasOwn(was.aliases, ask) : names(ask))) {
    was.ask = ask
    next.ask!.account = to.ref
  }
  const d = next.display
  const own = (x: string) => x === from.name
  const pinned = d?.pinned?.[from.family]
  if (pinned?.some(own)) {
    was.pinned = [...pinned]
    d!.pinned![from.family] = swap(pinned, own, to.name)
  }
  const h = next.handoff
  if (h?.crossOrganization?.some(means)) {
    was.handoff = { crossOrganization: [...h.crossOrganization] }
    h.crossOrganization = swap(h.crossOrganization, means, to.ref)
  }
  for (const [id, f] of Object.entries(h?.families ?? {})) {
    if (!f.order?.some(means)) continue
    was.handoff = { ...was.handoff, orders: { ...was.handoff?.orders, [id]: [...f.order] } }
    f.order = swap(f.order, means, to.ref)
  }
  if (!before) return was
  await before(was)
  if (JSON.stringify(next) !== JSON.stringify(data)) await writeConfigFile(file, target, raw, next)
  return was
}

/**
 * ADR-0144: drops what only describes the Account `from` (its place in the lists, its own `accounts` entry), in one
 * write, for when its folder is gone: until then it is an Account that may be started again. `may` is asked
 * right before the write: an Account made again under that name, or a setting nobody confirmed, is kept. Answers what it dropped.
 */
export async function dropConfigAccount(
  file: string,
  from: Pick<Account, 'family' | 'name' | 'ref'>,
  may: (config: Config) => Promise<boolean>,
): Promise<NonNullable<RepointedConfig['dropped']>> {
  const { target, raw, data } = await readConfigForEdit(file, 'run the command')
  const was: NonNullable<RepointedConfig['dropped']> = {}
  if (raw === null) return was
  const next = structuredClone(data) as Config & Record<string, unknown>
  const d = next.display
  for (const key of ['accounts', 'hidden'] as const) {
    const lists = d?.[key]
    if (!lists?.[from.family]?.includes(from.name)) continue
    was[key] = [...lists[from.family]!]
    const left = lists[from.family]!.filter((x) => x !== from.name)
    if (left.length) lists[from.family] = left
    else delete lists[from.family]
    if (!Object.keys(lists).length) delete d![key]
    if (!Object.keys(d!).length) delete next.display
  }
  if (next.accounts && Object.hasOwn(next.accounts, from.ref)) {
    was.settings = Object.keys(next.accounts[from.ref] ?? {})
    delete next.accounts[from.ref]
    if (!Object.keys(next.accounts).length) delete next.accounts
  }
  if (!(await may(data))) return {}
  if (Object.keys(was).length) await writeConfigFile(file, target, raw, next)
  return was
}

/** Removes `alias` from the config file's `aliases`; `absent` when it was not there (nothing is written then). */
export async function removeConfigAlias(
  file: string,
  alias: string,
): Promise<{ status: 'removed' | 'absent'; aliases: Record<string, AliasValue> }> {
  let status: 'removed' | 'absent' = 'absent'
  const aliases = await editConfigAliases(file, 'remove the alias', (current) => {
    if (!Object.hasOwn(current, alias)) return null
    status = 'removed'
    const { [alias]: _gone, ...rest } = current
    return rest
  })
  return { status, aliases }
}

/**
 * Adds `name → family` to the config file's `pickCommands` (see `editConfigKey` for how the file is written). Refuses
 * an invalid name, one that is an Alias, or one that already picks in another Family.
 */
export async function addConfigPickCommand(
  file: string,
  name: string,
  family: string,
): Promise<{ status: 'added' | 'exists'; pickCommands: Record<string, string> }> {
  const problem = aliasProblem(name)
  if (problem) throw new ConfigError(`pick command "${name}" ${problem} (it becomes a shell function name)`)
  let status: 'added' | 'exists' = 'added'
  const r = await editConfigKey(file, 'pickCommands', 'add the pick command', (current) => {
    const now = current ?? {}
    if (!Object.hasOwn(now, name)) return { ...now, [name]: family }
    if (now[name] !== family)
      throw new ConfigError(
        `"${name}" already starts the ${now[name]} account with the most room; pick another name, or remove it first with \`sideby alias rm ${name}\``,
      )
    status = 'exists'
    return null
  })
  return { status, pickCommands: r.after ?? {} }
}

/** Removes `name` from `pickCommands`; `absent` when it was not there. An emptied key goes away with it. */
export async function removeConfigPickCommand(
  file: string,
  name: string,
): Promise<{ status: 'removed' | 'absent'; pickCommands: Record<string, string> }> {
  let status: 'removed' | 'absent' = 'absent'
  const r = await editConfigKey(file, 'pickCommands', 'remove the pick command', (current) => {
    if (!current || !Object.hasOwn(current, name)) return null
    status = 'removed'
    const { [name]: _gone, ...rest } = current
    return Object.keys(rest).length ? rest : undefined
  })
  return { status, pickCommands: r.after ?? {} }
}

export function editConfigTerminal(file: string, patch: { preferred?: string; custom?: string }) {
  return editConfigKey(file, 'terminal', 'run `sideby terminal`', (current) => {
    const next = { ...current, ...patch }
    for (const key of ['preferred', 'custom'] as const) if (next[key] === undefined) delete next[key]
    return Object.keys(next).length ? next : undefined
  })
}
/** Saves (or with no account removes) config `ask.account`, keeping the other `ask` keys. */
export function editConfigAsk(file: string, account?: string) {
  return editConfigKey(file, 'ask', 'run `sideby ask`', (current) => {
    const next = { ...current }
    if (account) next.account = account
    else delete next.account
    return Object.keys(next).length ? next : undefined
  })
}

export type AiTaskPermissions = 'checked' | 'account'

/** Config `ask.permissions` (ADR-0070): how AI Tasks start the Host; `checked` when it is not set. */
export function aiTaskPermissions(config: Pick<Config, 'ask'>): AiTaskPermissions {
  return config.ask?.permissions === 'account' ? 'account' : 'checked'
}

/**
 * `sideby ask --permissions` (ADR-0070): sets config `ask.permissions`; `checked`, the default, removes the key, and
 * an empty `ask` goes away with it. With `dryRun`, shows the change without writing.
 */
export function editConfigAskPermissions(
  file: string,
  value: AiTaskPermissions,
  opts: { dryRun?: boolean } = {},
): Promise<{ changed: boolean; before: AskConfig | undefined; after: AskConfig | undefined }> {
  return editConfigKey(
    file,
    'ask',
    'run `sideby ask --permissions`',
    (current) => {
      const next: AskConfig = { ...current }
      if (value === 'account') next.permissions = 'account'
      else delete next.permissions
      return Object.keys(next).length ? next : undefined
    },
    opts,
  )
}

export type AskConfig = NonNullable<Config['ask']>

export type PanelConfig = NonNullable<Config['panel']>

/**
 * The Panel's light/dark, language and Theme (spec §3.29, §3.34): a value sets the key, null removes it (back to the default), and an
 * empty `panel` goes away with it (see `editConfigKey` for how the file is written).
 */
export function editConfigPanel(
  file: string,
  patch: {
    theme?: PanelConfig['theme'] | null
    language?: PanelConfig['language'] | null
    colorTheme?: PanelConfig['colorTheme'] | null
  },
  opts: { dryRun?: boolean } = {},
): Promise<{ changed: boolean; before: PanelConfig | undefined; after: PanelConfig | undefined }> {
  return editConfigKey(
    file,
    'panel',
    'change the setting',
    (current) => {
      const next: Record<string, unknown> = { ...current }
      for (const k of ['theme', 'language', 'colorTheme'] as const)
        if (patch[k] === null) delete next[k]
        else if (patch[k] !== undefined) next[k] = patch[k]
      return Object.keys(next).length ? (next as PanelConfig) : undefined
    },
    opts,
  )
}

// ---- `sideby config get|set|unset` (spec §3.29): any key of the schema except a plugin's own settings.

type SchemaNode = {
  type?: string
  description?: string
  properties?: Record<string, SchemaNode>
  patternProperties?: Record<string, SchemaNode>
  additionalProperties?: boolean | SchemaNode
  anyOf?: SchemaNode[]
  items?: SchemaNode
  enum?: string[]
  const?: unknown
  minimum?: number
  maximum?: number
}

/** The name shown for a key the user picks, per record in the schema. */
const PLACEHOLDERS: Record<string, string> = {
  accounts: '<family>:<name>',
  families: '<family>',
  aliases: '<short>',
  pickCommands: '<short>',
  plugins: '<plugin>',
  extraSharedItems: '<family>',
  'handoff.families': '<family>',
  'display.accounts': '<family>',
  'display.pinned': '<family>',
  'display.hidden': '<family>',
  'disabled.accounts': '<family>',
  'disabled.keep': '<family>',
  'quota.check': '<family>',
}

const BAD_SEGMENT = new Set(['__proto__', 'constructor', 'prototype'])

export interface SettableKey {
  /** Dot path; `<…>` marks a part the user fills in (`accounts.<family>:<name>.args`). */
  key: string
  /** One line on what it does. */
  meaning: string
  /** The values it takes, in words. */
  takes: string
  /** The current value of a key without `<…>`; absent when not set. */
  value?: unknown
  /** For a key with `<…>`: the keys set now and their values. */
  entries?: { key: string; value: unknown }[]
}

function takes(node: SchemaNode): string {
  if (node.anyOf) {
    const consts = node.anyOf.filter((n) => n.const !== undefined).map((n) => String(n.const))
    if (consts.length === node.anyOf.length) return `one of: ${consts.join(', ')}`
    return 'an account ref (`<family>:<name>`), or JSON {"account": …, "args": […]}'
  }
  if (node.enum) return `one of: ${node.enum.join(', ')}`
  if (node.type === 'boolean') return 'true or false'
  if (node.type === 'integer')
    return node.maximum !== undefined
      ? `a whole number from ${node.minimum ?? 0} to ${node.maximum}`
      : `a whole number, ${node.minimum ?? 0} or more`
  if (node.type === 'array')
    return node.items?.type === 'string' ? 'a JSON list of text, such as ["a","b"]' : 'a JSON list'
  if (node.type === 'string') return 'text'
  return 'a JSON object'
}

/** Every key `sideby config set` takes, with its meaning and current value, in schema order. */
export function settableKeys(config: Config): SettableKey[] {
  const out: SettableKey[] = []
  const walk = (node: SchemaNode, path: string[], meaning: string) => {
    const key = path.join('.')
    const here = node.description ?? meaning
    if (node.properties) {
      // ADR-0099: `network` is kept for older sideby versions only; `sideby network` sets it.
      for (const [name, child] of Object.entries(node.properties))
        if (name !== '$schema' && !(path.length === 0 && name === 'network'))
          walk(child, [...path, name], here)
      return
    }
    const pattern = node.patternProperties && Object.values(node.patternProperties)[0]
    if (pattern) {
      const holder = PLACEHOLDERS[key] ?? '<name>'
      if (key === 'plugins') {
        walk(
          {
            type: 'boolean',
            description: 'false turns the plugin off; its own settings are not changed here.',
          },
          [...path, holder, 'enabled'],
          here,
        )
        return
      }
      if (pattern.properties) return walk(pattern, [...path, holder], here)
      return leaf(pattern, [...path, holder], here)
    }
    leaf(node, path, here)
  }
  const leaf = (node: SchemaNode, path: string[], meaning: string) => {
    const key = path.join('.')
    const item: SettableKey = { key, meaning: node.description ?? meaning, takes: takes(node) }
    const holder = path.findIndex((p) => p.startsWith('<'))
    if (holder < 0) {
      const v = getIn(config, path)
      if (v !== undefined) item.value = v
    } else {
      const entries: { key: string; value: unknown }[] = []
      const parent = getIn(config, path.slice(0, holder))
      if (parent && typeof parent === 'object')
        for (const name of Object.keys(parent)) {
          const concrete = [...path.slice(0, holder), name, ...path.slice(holder + 1)]
          const v = getIn(config, concrete)
          if (v !== undefined) entries.push({ key: concrete.join('.'), value: v })
        }
      if (entries.length) item.entries = entries
    }
    out.push(item)
  }
  walk(ConfigSchema as unknown as SchemaNode, [], '')
  return out
}

function getIn(value: unknown, path: readonly string[]): unknown {
  let at = value
  for (const seg of path) {
    if (!at || typeof at !== 'object' || Array.isArray(at) || !Object.hasOwn(at, seg)) return undefined
    at = (at as Record<string, unknown>)[seg]
  }
  return at
}

/** Splits and checks a dot path; refuses what `config` may not read or change. */
export function configKeyPath(key: string): string[] {
  return describeConfigKey(key).path
}

/** The path of `key`, what it does and the values it takes; refuses what `config` may not read or change. */
export function describeConfigKey(key: string): { path: string[]; meaning: string; takes: string } {
  const path = key.split('.')
  const list = '`sideby config get` lists the keys you can use'
  if (!key || path.some((p) => !p || BAD_SEGMENT.has(p)))
    throw new ConfigError(`"${key}" is not a config key; ${list}`, { code: 'bad-key' })
  if (path[0] === '$schema')
    throw new ConfigError(`$schema is for editors and is not a setting; ${list}`, { code: 'bad-key' })
  if (path[0] === 'plugins' && !(path.length === 3 && path[2] === 'enabled'))
    throw new ConfigError(
      `a plugin's own settings may hold secrets, so \`sideby config\` does not read or change them (only plugins.<plugin>.enabled); edit them in the config file`,
      { code: 'plugin-config' },
    )
  let node: SchemaNode | undefined = ConfigSchema as unknown as SchemaNode
  let meaning = ''
  for (const seg of path) {
    const n: SchemaNode | undefined = node
    if (!n) break
    const holder: SchemaNode[] = n.anyOf ?? [n]
    node = undefined
    for (const h of holder) {
      if (h.properties?.[seg]) node = h.properties[seg]
      else if (h.patternProperties) {
        const [re, child] = Object.entries(h.patternProperties)[0]!
        if (new RegExp(re).test(seg)) node = child
      }
      if (node) break
    }
    if (node?.description) meaning = node.description
  }
  if (!node) throw new ConfigError(`"${key}" is not a config key; ${list}`, { code: 'bad-key' })
  if (path[0] === 'plugins') return { path, meaning: 'false turns the plugin off.', takes: 'true or false' }
  return { path, meaning, takes: takes(node) }
}

/** A value from the command line: JSON when it parses (90, true, ["a"]), else the text itself. */
export function parseConfigValue(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/** `sideby config get [key]`: the value at `key` (undefined when not set). */
export async function configGet(file: string, key: string): Promise<{ key: string; value: unknown }> {
  const path = configKeyPath(key)
  return { key, value: getIn(await loadConfig(file), path) }
}

function setIn(value: unknown, path: readonly string[], next: unknown, key: string): unknown {
  const [seg, ...rest] = path
  if (seg === undefined) return next
  if (value !== undefined && (typeof value !== 'object' || value === null || Array.isArray(value)))
    throw new ConfigError(
      `${key} cannot be set inside a value that is not an object; set the part before it as a whole (JSON), or unset it first`,
      { code: 'bad-key' },
    )
  const obj: Record<string, unknown> = { ...(value as Record<string, unknown> | undefined) }
  const child = setIn(obj[seg], rest, next, key)
  if (child === undefined || (rest.length && isEmptyObject(child) && next === undefined)) delete obj[seg]
  else obj[seg] = child
  return obj
}

const isEmptyObject = (v: unknown) =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0

export interface ConfigChange {
  key: string
  before: unknown
  after: unknown
  changed: boolean
}

/**
 * `sideby config set|unset` (spec §3.29): sets `key` to `value`, or removes it when `value` is undefined (and parents
 * left empty with it). The whole result must match the schema; `accounts.<ref>.args` takes only what `argsProblem`
 * accepts (the model and effort arguments, as `sideby model`), and without `argsProblem` it is refused; a
 * `handoff` change passes `checkHandoff`, the same check the Panel and `sideby handoff` use. Written as
 * every other config change (see `editConfigKey`); `dryRun` shows the change without writing.
 */
export async function editConfigPath(
  file: string,
  key: string,
  value: unknown,
  opts: {
    dryRun?: boolean
    argsProblem?: (ref: string, args: string[]) => string | null
    /** Throws when a changed `handoff` setting names a Family or Account that does not exist. */
    checkHandoff?: (before: HandoffConfig | undefined, after: HandoffConfig | undefined) => void
  } = {},
): Promise<ConfigChange> {
  // A key this sideby does not know (ADR-0080) can only be removed, and only where the file has it.
  const segs = key.split('.')
  // ADR-0099: setting the old section would change nothing, since it is no longer read.
  if (segs[0] === 'network' && value !== undefined)
    throw new ConfigError(
      "Network Guard's switch and countries moved to ~/.config/network-guard/config.json, so config `network` is no longer read; use `sideby network on|off` or `sideby network allow <country>...`",
      { code: 'network-moved' },
    )
  if (
    value === undefined &&
    key &&
    !segs.some((p) => !p || BAD_SEGMENT.has(p)) &&
    segs[0] !== '$schema' &&
    segs[0] !== 'plugins'
  ) {
    const removed = await unsetUnknownKey(file, key, opts)
    if (removed) return removed
  }
  const path = configKeyPath(key)
  if (path[0] === 'plugins' && value !== undefined && typeof value !== 'boolean')
    throw new ConfigError(`${key} takes true or false`, { code: 'bad-value' })
  const top = path[0] as Exclude<keyof Config, '$schema'>
  const r = await editConfigKey(
    file,
    top,
    'run the command',
    (current) => {
      const next = setIn(current, path.slice(1), value, key) as Config[typeof top]
      const result = path.length === 1 ? next : isEmptyObject(next) ? undefined : next
      if (top === 'accounts')
        checkAccountArgs(
          current as AccountsConfig | undefined,
          result as AccountsConfig | undefined,
          opts.argsProblem,
        )
      if (top === 'handoff')
        opts.checkHandoff?.(current as HandoffConfig | undefined, result as HandoffConfig | undefined)
      return result
    },
    // `config unset` of a section removes it whole, also keys this sideby does not know; anything else keeps them.
    { ...opts, ...(value === undefined ? { drop: path.slice(1) } : {}) },
  )
  const inner = path.slice(1)
  return { key, before: getIn(r.before, inner), after: getIn(r.after, inner), changed: r.changed }
}

function checkAccountArgs(
  before: AccountsConfig | undefined,
  after: AccountsConfig | undefined,
  argsProblem: ((ref: string, args: string[]) => string | null) | undefined,
): void {
  for (const [ref, entry] of Object.entries(after ?? {})) {
    const args = entry.args
    if (!args || JSON.stringify(args) === JSON.stringify(before?.[ref]?.args)) continue
    const problem = argsProblem ? argsProblem(ref, args) : 'sideby cannot check these arguments here'
    if (problem)
      throw new ConfigError(
        `accounts.${ref}.args: ${problem}. \`sideby config\` sets only the model and effort arguments, as \`sideby model ${ref}\` does; other host arguments go in a short command (\`sideby alias add <short> ${ref} -- <args>\`)`,
        { code: 'bad-value' },
      )
  }
}
