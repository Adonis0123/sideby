// WHY: which modules may change files or reach the network. A new one is a decision a reader must see in the diff, so
// each list only grows by hand (AGENTS.md "Invariants").
import { codeOf, minus, type Rule, read, SOURCES } from './repo.ts'

const CALLS = '(?:writeFile|appendFile|rename|copyFile|cp|rm|unlink|symlink|link|truncate|rmdir)(?:Sync)?\\('
const RAW = new RegExp(`(?<![\\w.#])${CALLS}`)
const SAFE = /\b(?:writeFileAtomic|writeIfUnchanged|replaceWithCopy|openWriteNoFollow|writeJsonFile)\(/

/** Modules that change files, below `src/`. */
const WRITERS = new Set<string>([
  'agy/statusline.ts',
  'cli/commands.ts',
  'cli/schemas.ts',
  'core/advisor.ts',
  'core/agy-chat-move.ts',
  'core/agy-hooks.ts',
  'core/app-profiles.ts',
  'core/ask.ts',
  'core/attachments.ts',
  'core/autostart.ts',
  'core/claude-memory.ts',
  'core/claude-settings-file.ts',
  'core/claude-trust.ts',
  'core/config.ts',
  'core/create.ts',
  'core/desktop-app.ts',
  'core/egress.ts',
  'core/fold-files.ts',
  'core/fs-safe.ts',
  'core/handoff-brief.ts',
  'core/handoff-chain.ts',
  'core/handoff-chat-mark.ts',
  'core/handoff-chat.ts',
  'core/handoff-enable.ts',
  'core/handoff-run.ts',
  'core/handoff-status.ts',
  'core/history-index.ts',
  'core/last-doctor.ts',
  'core/limit-reset.ts',
  'core/local-build.ts',
  'core/lock.ts',
  'core/login-mark.ts',
  'core/login-reminder.ts',
  'core/memo-store.ts',
  'core/merge-fold.ts',
  'core/merge.ts',
  'core/messages.ts',
  'core/network.ts',
  'core/orca-chat-bindings.ts',
  'core/orca-chat-choice.ts',
  'core/orca-chat-launch.ts',
  'core/orca-launch-link.ts',
  'core/orca-open.ts',
  'core/orca-plugin.ts',
  'core/orca-shim.ts',
  'core/pending-summary.ts',
  'core/pick-records.ts',
  'core/private-browser.ts',
  'core/progress-state.ts',
  'core/quota-fetch.ts',
  'core/quota-store.ts',
  'core/remove.ts',
  'core/repo-skill-file.ts',
  'core/secret-file.ts',
  'core/session-closed.ts',
  'core/session-handoff.ts',
  'core/session-hooks.ts',
  'core/session-seen.ts',
  'core/share-modes.ts',
  'core/shell-init.ts',
  'core/shell-setup.ts',
  'core/sidechat-drafts.ts',
  'core/sidechat-files.ts',
  'core/sidechat-store.ts',
  'core/sidechat.ts',
  'core/skill-calls.ts',
  'core/speed-grok.ts',
  'core/themes.ts',
  'core/trash.ts',
  'core/tuning-apply.ts',
  'core/unattended-attended.ts',
  'core/unattended-ended.ts',
  'core/unattended-grok.ts',
  'core/unattended-pending.ts',
  'core/unattended-retry.ts',
  'core/unattended-state.ts',
  'core/unattended.ts',
  'core/update.ts',
  'desktop/app.ts',
  'desktop/notifier.ts',
  'families/agy/deliver.ts',
  'families/agy/mod.ts',
  'families/agy/quota.ts',
  'families/claude/handoff.ts',
  'families/claude/mod.ts',
  'families/claude/quota-cache.ts',
  'families/codex/index.ts',
  'families/grok/handoff.ts',
  'families/orca-terminal.ts',
  'handoff/hook.ts',
  'menubar/hotkey.ts',
  'network/hook.ts',
  'panel/background.ts',
  'plugins/account-script.ts',
  'plugins/check.ts',
  'plugins/loader.ts',
  'plugins/scaffold.ts',
  'quota/claude-statusline.ts',
  'speed/grok-line.ts',
])

/** `fetch`, `http.request` and the like: the Update Check, and the Panel asking its own server. */
const NETWORK = new Set(['src/core/update.ts', 'src/panel/launch-page.ts', 'src/panel/server.ts'])
const REQUEST =
  /(?<![\w.])fetch\((?!account)|\bglobalThis\.fetch\(|\.fetch\(`|\bhttps?\.(?:request|get)\(|\btls\.connect\(|new WebSocket\(/

/** WHY: files and variables that hold a login, and the modules that may name them, in code or in words a user reads. */
const SECRETS: readonly (readonly [RegExp, readonly string[]])[] = [
  [
    /\.claude\.json/,
    ['cli/commands.ts', 'cli/json-schemas.ts', 'cli/main.ts', 'core/config.ts', 'families/claude/index.ts'],
  ],
  [
    /auth\.json/,
    [
      'families/codex/browser.ts',
      'families/codex/index.ts',
      'families/codex/login-key.ts',
      'families/grok/index.ts',
      'families/grok/login-key.ts',
      'families/pi/index.ts',
    ],
  ],
  [
    /proxy\.env/,
    [
      'cli/commands.ts',
      'cli/json-schemas.ts',
      'cli/main.ts',
      'core/accounts.ts',
      'core/cli-commands.ts',
      'core/config.ts',
      'core/create.ts',
      'core/doctor.ts',
      'core/model-choice.ts',
      'core/secret-file.ts',
      'core/share-modes.ts',
      'families/agy/index.ts',
      'panel/handler.ts',
      'panel/i18n.ts',
      'plugins/check.ts',
      'runtime.ts',
    ],
  ],
  [/unified\.jsonl/, ['families/grok/quota-log.ts', 'speed/grok-line.ts']],
  [/Login Data|['"`/]Cookies/, []],
  [/MESSAGING_TOKEN/, ['core/desktop-app.ts']],
  [/oauth-token/, ['families/agy/layout.ts']],
]
// WHY: codeOf blanks strings, and these names stand in strings.
const uncommented = (f: string): string => read(f).replace(/^\s*(?:\/\/|\/\*|\*).*$/gm, '')

const writes = (f: string): boolean => {
  const code = codeOf(read(f))
  const names = [...read(f).matchAll(/import ([^'"]*?) from ['"](?:node:)?fs(?:\/promises)?['"]/g)]
    .flatMap((m) => [...(m[1] ?? '').matchAll(/(?:^|\* as |promises as |default as )(\w+)|\b(promises)\b/g)])
    .map((m) => m[1] ?? m[2])
  const named =
    names.length > 0 && new RegExp(`\\b(?:${names.join('|')})\\.(?:promises\\.)?${CALLS}`).test(code)
  return (
    SAFE.test(code) || named || (RAW.test(code) && /from ['"](?:node:)?fs(?:\/promises)?['"]/.test(read(f)))
  )
}

export const writerRules: Rule[] = [
  {
    id: 'file-writers',
    fix: 'Write through src/core/fs-safe.ts. For a file in a Host directory or a shell rc file: show the change first (exit 10), never write through a link, write only if the file is unchanged since it was read, and undo it exactly. Then add the module to WRITERS in scripts/repo-lint/writers.ts.',
    find: () =>
      minus(
        SOURCES.filter((f) => f !== 'src/types.ts' && writes(f)),
        [...WRITERS].map((f) => `src/${f}`),
      ),
  },
  {
    id: 'file-writers-stale',
    fix: 'Remove the module from WRITERS in scripts/repo-lint/writers.ts: it changes no file any more.',
    find: () => [...WRITERS].map((f) => `src/${f}`).filter((f) => !SOURCES.includes(f) || !writes(f)),
  },
  {
    id: 'network-requests',
    fix: "sideby makes two requests of its own: the Update Check (ADR-0021) and Network Guard (ADR-0053). Anything else goes through the Host's own CLI. A new request needs an ADR, then NETWORK in scripts/repo-lint/writers.ts.",
    find: () => SOURCES.filter((f) => !NETWORK.has(f) && REQUEST.test(codeOf(read(f)))),
  },
  {
    id: 'credential-files',
    fix: "Ask the module that already reads this file for the one field you need (`src/core/secret-file.ts` for `proxy.env`), and never pass a value on. A new reader needs the maintainer's yes, then SECRETS in scripts/repo-lint/writers.ts; a name listed there that the module no longer holds is removed.",
    find: () =>
      SECRETS.flatMap(([name, allowed]) => {
        const named = SOURCES.filter((f) => name.test(uncommented(f)))
        const known = allowed.map((f) => `src/${f}`)
        return [
          ...minus(named, known).map((f) => `${f}: ${name.source}`),
          ...minus(known, named).map((f) => `${f}: listed for ${name.source}, not named there`),
        ]
      }),
  },
]
