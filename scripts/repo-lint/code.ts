import { CLI_COMMANDS, COMMAND_GROUPS, commandWords, commonCommands } from '../../src/core/cli-commands.ts'
import { LOGIN_KEY_FAMILIES, SAME_LOGIN_FAMILIES } from '../../src/core/same-login.ts'
import { SEARCH_CATALOG } from '../../src/core/search-catalog.ts'
import { packageVersion } from '../../src/core/version.ts'
import { BUILTIN_PLUGINS } from '../../src/families/index.ts'
import { LOGIN_KEY_READERS } from '../../src/families/login-keys.ts'
import type { FamilyDef, PluginApi } from '../../src/types.ts'
import { copiedFiles } from '../local.ts'
import { codeOf, FILES, hits, minus, type Rule, read, repeated, SOURCES, TESTS } from './repo.ts'

const MAIN = 'src/cli/main.ts'
const COMMANDS = 'src/cli/commands.ts'

/** Entries sideby runs itself, never a person or their AI: hooks a Host runs and the background Update Check. */
const INTERNAL = new Set([
  'update-check',
  'statusline-tap',
  'handoff-hook',
  'network-hook',
  'unattended-hook',
  'progress-hook',
  'skill-hook',
  'speed-line',
  'agy-statusline',
  'agy-title',
  'agy-shim',
  'orca-bridge',
])

/**
 * CLI_COMMANDS ids without `--yes`: they only read, start or end something, or have saved at once since before this rule.
 */
const NO_PREVIEW = new Set(
  `list list.all new login key try skills.list skills edit families pin hide disable enable order
    order.accounts order.families order.reset run next resume desktop desktop.grok-bot browser.open
    browser.set alias.add alias.rm alias.list shell-init shell-init.write quota quota.teardown quota.check
    tune handoff.status handoff.rules handoff.ready handoff.teardown sessions sessions.copy sessions.next
    sessions.open-run sessions.handoff history history.show history.open history.index send sidechat messages orca.open
    orca.open-here progress doctor network unattended unattended.pause unattended.presence unattended.wait
    ui ui.background ui.stop app.install app.uninstall menubar.hotkey menubar.sort theme theme.check
    theme.files config.get terminal update.auto commands commands.find ask plugins plugins.new plugins.check`.split(
    /\s+/,
  ),
)

/** The helper that swaps the real HOME out, and a plugin's source text that runs in a fake one. */
const HOMEDIR_ALLOWED = new Set(['src/cli/cli-test-helpers.ts', 'src/plugins/check.test.ts'])

const words = (re: RegExp, text: string): string[] => [...text.matchAll(re)].map((m) => m[1] ?? '')

function dispatched(): string[] {
  const cases = words(/^ {4}case '([a-z-]+)':/gm, read(MAIN))
  if (cases.length < 20) throw new Error(`the command switch in ${MAIN} was not found`)
  return cases.filter((c) => !INTERNAL.has(c))
}

const skillText = (): string =>
  FILES.filter((f) => /^skills\/sideby\/(SKILL|references\/[^/]+)\.md$/.test(f))
    .map(read)
    .join('\n')

function families(): { id: string; mainDir: string }[] {
  const out: { id: string; mainDir: string }[] = []
  const api = {
    family: (def: FamilyDef) => out.push({ id: def.id, mainDir: def.layout.main }),
    on() {},
  } as unknown as PluginApi
  for (const b of BUILTIN_PLUGINS) if (b.defaultEnabled) b.plugin.register(api)
  return out
}

function familyGaps(): string[] {
  const skill = read('skills/sideby/SKILL.md')
  const main = read(MAIN)
  const places: [string, (id: string, dir: string) => boolean][] = [
    ['the frontmatter of SKILL.md', (id) => has(skill.slice(0, skill.indexOf('\n---', 3)), id)],
    [
      'the intro of SKILL.md',
      (_, dir) =>
        skill.slice(skill.indexOf('\n# sideby'), skill.indexOf('\n## Hard rules')).includes(`~/${dir}`),
    ],
    [
      'the "Families:" line of SKILL.md',
      (id) => has(skill.split('\n').find((l) => l.includes('Families:')) ?? '', id),
    ],
    [
      `COMMAND_HELP.new in ${MAIN}`,
      (id) => has(main.slice(main.indexOf('  new: `'), main.indexOf('  alias: `')), id),
    ],
    [
      'the help of `new` in CLI_COMMANDS',
      (id) => has(CLI_COMMANDS.find((c) => c.id === 'new')?.help ?? '', id),
    ],
  ]
  const all = families()
  if (all.length < 5) return [`only ${all.length} built-in Families are on by default; there were five`]
  return all.flatMap(({ id, mainDir }) =>
    places.filter(([, ok]) => !ok(id, mainDir)).map(([place]) => `${id} is missing in ${place}`),
  )
}

const has = (text: string, id: string): boolean => new RegExp(`\\b${id}\\b`, 'i').test(text)

function commandListGaps(): string[] {
  const top = words(/^ {2}if \(first === '([a-z-]+)'\) \{/gm, read(MAIN)).filter((c) => !INTERNAL.has(c))
  const listed = new Set(CLI_COMMANDS.flatMap((c) => commandWords(c.usage)))
  const out = [...dispatched(), ...top]
    .filter((c) => !listed.has(c))
    .map((c) => `${c} is dispatched, not listed`)
  for (const c of INTERNAL) if (listed.has(c)) out.push(`${c} is internal and must not be listed`)
  const table = /const COMMANDS: Record<string, [^=]*= \{([\s\S]*?)\n\}/.exec(read(MAIN))?.[1]
  if (!table) throw new Error(`the COMMANDS option table in ${MAIN} was not found`)
  const flags = new Map<string, Set<string>>()
  for (const m of table.matchAll(/^\s+(?:'([^']+)'|([a-z-]+)):\s*\{([\s\S]*?)\},$/gm))
    flags.set(m[1] ?? m[2] ?? '', new Set(words(/'([a-z0-9-]+)'/g, m[3] ?? '')))
  for (const c of CLI_COMMANDS) {
    const cmd = commandWords(c.usage)[0] ?? ''
    const known = flags.get(cmd)
    if (!known || cmd === 'run' || cmd === 'resume') continue
    for (const f of words(/--([a-z][a-z0-9-]*)/g, c.usage.split(' -- ')[0] ?? ''))
      if (f !== 'help' && f !== 'version' && !known.has(f)) out.push(`${c.id}: --${f} is listed, not parsed`)
  }
  return out
}

function commandListShape(): string[] {
  const groups = new Set<string>(COMMAND_GROUPS.map((g) => g.id))
  const features = new Set<string>(SEARCH_CATALOG.map((e) => e.id))
  const out = repeated(CLI_COMMANDS.map((c) => c.id)).map((id) => `duplicate id ${id}`)
  for (const c of CLI_COMMANDS) {
    if (!groups.has(c.group)) out.push(`${c.id}: unknown group ${c.group}`)
    if (!/^sideby( |$)/.test(c.usage)) out.push(`${c.id}: usage does not start with sideby`)
    if (!c.help || !c.summary.en || !c.summary.zh)
      out.push(`${c.id}: help, summary.en or summary.zh is empty`)
    if (/\n/.test(c.summary.en + c.summary.zh)) out.push(`${c.id}: a summary has more than one line`)
    if (c.example && !c.example.includes('sideby ')) out.push(`${c.id}: the example does not run sideby`)
    if (c.feature && !features.has(c.feature)) out.push(`${c.id}: no Search Catalog entry ${c.feature}`)
  }
  for (const g of COMMAND_GROUPS) if (!g.title.en || !g.title.zh) out.push(`${g.id}: a title is empty`)
  const common = commonCommands()
  const ranks = common.map((c) => String(c.common))
  if (common.length < 6 || common.length > 10) out.push(`${common.length} common commands, not 6 to 10`)
  if (repeated(ranks).length) out.push(`common commands share the rank ${repeated(ranks).join(', ')}`)
  if (common[0]?.id !== 'list') out.push('list is not the first common command')
  return out
}

function limitResetCallers(): string[] {
  const all = FILES.filter((f) => f.startsWith('src/') && f.endsWith('.ts') && !TESTS.includes(f))
  const only = (what: RegExp, allowed: string[]): string[] => {
    const found = all.filter((f) => what.test(read(f)))
    return [
      ...minus(found, allowed).map((f) => `${f} matches ${what}`),
      ...minus(allowed, found).map((f) => `${f} no longer matches ${what}; correct the list in this rule`),
    ]
  }
  const near = (file: string, needle: string, size: number): boolean => {
    const at = read(file).indexOf('.limitResetUse(')
    return (
      at > 0 &&
      read(file)
        .slice(Math.max(0, at - size), at)
        .includes(needle)
    )
  }
  const out = [
    ...only(/\.limitResetUse\(/, [COMMANDS, 'src/panel/handler.ts']),
    ...only(/limitReset!?\??\.use!?\(/, ['src/runtime.ts']),
    ...only(/rateLimitResetCredit\/consume/, ['src/families/codex/quota.ts']),
  ]
  if (!near(COMMANDS, "a.flags.has('yes')", 4000)) out.push(`${COMMANDS}: limitResetUse is not behind --yes`)
  if (!near('src/panel/handler.ts', 'confirm', 1500)) out.push('src/panel/handler.ts: not behind `confirm`')
  return out
}

export const codeRules: Rule[] = [
  {
    id: 'skill-commands',
    fix: 'Add each command to skills/sideby/: a routing row in SKILL.md and its use in a references/*.md (an entry only sideby runs goes in INTERNAL in scripts/repo-lint/code.ts).',
    find: () => {
      const text = skillText()
      return dispatched().filter((c) => !new RegExp(`\\bsideby ${c}\\b`).test(text))
    },
  },
  {
    id: 'llms-commands',
    fix: 'Describe each command in llms.txt as `sideby <command> …`.',
    find: () =>
      dispatched().filter((c) => !new RegExp(`\\bsideby (?:[a-z-]+\\|)*${c}\\b`).test(read('llms.txt'))),
  },
  {
    id: 'exit-preview',
    fix: 'Return EXIT_PREVIEW, not a bare 10, when a change waits for --yes.',
    find: () => hits([COMMANDS], /return 10\b|\? 10 :/),
  },
  {
    id: 'command-preview',
    fix: 'A command that changes a setting or a file shows the change, exits with EXIT_PREVIEW and saves only with --yes: put `[--yes]` in its usage in src/core/cli-commands.ts. Only one that just reads, starts or ends something goes into NO_PREVIEW in scripts/repo-lint/code.ts; take out an id that is gone or has --yes now.',
    find: () => {
      const saves = CLI_COMMANDS.filter((c) => !c.usage.includes('--yes')).map((c) => c.id)
      return [...minus(saves, NO_PREVIEW), ...minus([...NO_PREVIEW], saves)]
    },
  },
  { id: 'family-names', fix: 'Name every built-in Family in each of these places.', find: familyGaps },
  {
    id: 'command-list',
    fix: 'Keep CLI_COMMANDS in src/core/cli-commands.ts in step with src/cli/main.ts.',
    find: commandListGaps,
  },
  {
    id: 'command-list-shape',
    fix: 'Fix the entry in src/core/cli-commands.ts.',
    find: commandListShape,
  },
  {
    id: 'no-follow',
    fix: 'Use openRegularFile, readRegularFile or openWriteNoFollow from src/core/fs-safe.ts.',
    find: () =>
      hits(
        SOURCES.filter((f) => f !== 'src/core/fs-safe.ts'),
        /\bO_NOFOLLOW\b/,
        (f) => codeOf(read(f)),
      ),
  },
  {
    id: 'limit-reset-callers',
    fix: "A spent Limit Reset cannot be undone (ADR-0072): only `quota reset --yes` and the Panel's confirmed request may reach it, never a hook, Auto Handoff, `sideby next` or the menu.",
    find: limitResetCallers,
  },
  {
    id: 'login-keys',
    fix: 'Give every Family in LOGIN_KEY_FAMILIES a reader in src/families/login-keys.ts, and list it in SAME_LOGIN_FAMILIES.',
    find: () => [
      ...minus(LOGIN_KEY_FAMILIES, LOGIN_KEY_READERS.keys()).map((f) => `${f} has no reader`),
      ...minus(LOGIN_KEY_READERS.keys(), LOGIN_KEY_FAMILIES).map((f) => `${f} has a reader but needs none`),
      ...minus(LOGIN_KEY_FAMILIES, SAME_LOGIN_FAMILIES).map((f) => `${f} is not in SAME_LOGIN_FAMILIES`),
    ],
  },
  {
    id: 'package-version',
    fix: 'packageVersion() reads package.json; never write a version into src/core/version.ts.',
    find: () => {
      const { version } = JSON.parse(read('package.json')) as { version: string }
      return packageVersion() === version ? [] : [`packageVersion() is ${packageVersion()}, not ${version}`]
    },
  },
  {
    id: 'local-build-files',
    fix: 'copiedFiles() in scripts/local.ts must copy package.json and every `files` entry but dist.',
    find: async () => {
      const { files } = JSON.parse(read('package.json')) as { files: string[] }
      return [
        ...minus(['package.json', ...files.filter((f) => f !== 'dist')], await copiedFiles()).map(
          (f) => `${f} is not copied`,
        ),
        ...(files.includes('ai-tasks.json') ? [] : ['ai-tasks.json is not shipped; Portals read it']),
      ]
    },
  },
  {
    id: 'family-tests',
    fix: 'Add src/families/<id>/index.test.ts.',
    find: () =>
      SOURCES.filter((f) => /^src\/families\/[a-z]+\/index\.ts$/.test(f)).filter(
        (f) => !FILES.includes(f.replace(/\.ts$/, '.test.ts')),
      ),
  },
  {
    id: 'real-home-in-tests',
    fix: 'Use withFakeHome from testing/; a test never asks for the real HOME.',
    find: () =>
      hits(
        TESTS.filter((f) => !HOMEDIR_ALLOWED.has(f)),
        /\bhomedir\(\)/,
      ),
  },
]
