// ADR-0112, spec §3.54: `sideby sessions restart` ends an idle Claude Code session in its Orca terminal with `/exit`
// and types the same `sideby run` line with `--resume <id>` back into that terminal. Every check runs before the first
// keystroke; a session that fails one is skipped with a reason, and sideby never kills a process. Tried with Orca
// 1.4.290 and Claude Code on macOS on 2026-12-05.
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { ORCA_HANDLE_VAR, type OrcaDeps, orcaHandles } from '../panel/orca.ts'
import type { Runtime } from '../runtime.ts'
import { isAccountDisabled } from './disabled.ts'
import { UserError } from './errors.ts'
import { ownedFolder } from './fs-safe.ts'
import type { LiveSession, LiveSessionsResult } from './live-sessions.ts'
import type { ProcessInfo } from './live-sessions-procs.ts'
import { type ReleaseLock, takeFileLock } from './lock.ts'
import type { MessageReceipt } from './messages.ts'
import { MESSAGES_LOOKED_AT, readAttention, signalsOf } from './session-status.ts'

export type RestartReason =
  | 'not-supported'
  | 'guessed'
  | 'not-in-orca'
  | 'shared-terminal'
  | 'this-session'
  | 'busy'
  | 'waits-for-you'
  | 'message-waiting'
  | 'not-from-shell'
  | 'args-unclear'
  | 'screen-unreadable'
  | 'input-not-empty'
  | 'background-work'
  | 'changed'
  | 'send-failed'
  | 'did-not-exit'
  | 'disabled'
  | 'in-progress'
  | 'shell-busy'
  | 'resume-not-sent'

export type RestartOutcome = 'planned' | 'skipped' | 'restarted' | 'unconfirmed' | 'failed'

export interface RestartItem {
  sessionId: string
  label: string
  account: string
  family: string
  outcome: RestartOutcome
  reason?: RestartReason
  detail?: string
  command?: string
  pid?: number
  newPid?: number
}

interface Planned {
  item: RestartItem
  terminal: string
  host: ProcessInfo
  parent: ProcessInfo
  shell: ProcessInfo
}

export interface RestartOptions {
  targets: readonly string[]
  all: boolean
  apply: boolean
  families: ReadonlySet<string>
  exact?: { sessionId: string; account: string }
}

export interface RestartDeps {
  orca: OrcaDeps
  processes(): Promise<ProcessInfo[]>
  sessions(): Promise<LiveSessionsResult>
  accountRef(word: string): Promise<string | undefined>
  launcher: { node: string; entry: string }
  caller: { handle?: string; pid: number }
  messageWaiting(s: LiveSession): Promise<boolean>
  disabled(ref: string): Promise<boolean>
  /** WHY: one restart per terminal across the CLI and the Panel; null while another holds it. */
  lockTerminal(terminal: string): Promise<ReleaseLock | null>
  sleep(ms: number): Promise<void>
  waits?: { exitMs?: number; confirmMs?: number; pollMs?: number }
}

const EXIT_MS = 20_000
const CONFIRM_MS = 45_000

const PLAIN = /^[A-Za-z0-9_:./@%+=,-]+$/
/**
 * WHY: Claude Code options whose value is one word without a path; `ps` flattens arguments, so a path with a space
 * (a `--add-dir` folder) could hide a word that reads as another option. Any other bare word may be a prompt.
 */
const VALUE_OPTIONS = new Set(['--model', '--permission-mode', '--effort', '--agent'])
const PATH_OPTIONS =
  /^--(add-dir|settings|plugin-dir|mcp-config|system-prompt-file|append-system-prompt-file)(=|$)/
const LAUNCH_SWITCHES = new Set(['--ignore-network', '--unattended'])
const SHELLS = new Set(['zsh', 'bash', 'fish', 'sh', 'dash', 'ksh', 'tcsh', 'csh', 'nu', 'elvish', 'xonsh'])

const isSidebyWord = (w: string) =>
  /(^|\/)sideby$/.test(w) || /\/sideby[^/]*\/(dist\/|src\/)?cli\/main\.(js|ts)$/.test(w)

export function parseSidebyLine(
  command: string,
): { verb: 'run' | 'resume' | 'next'; words: string[] } | undefined {
  const words = command.trim().split(/\s+/)
  for (let i = 1; i < words.length; i++) {
    const verb = words[i]
    if ((verb === 'run' || verb === 'resume' || verb === 'next') && isSidebyWord(words[i - 1]!))
      return { verb, words: words.slice(i + 1) }
  }
  return undefined
}

export function isShell(command: string): boolean {
  const first = command.trim().split(/\s+/)[0] ?? ''
  return SHELLS.has(first.replace(/^-/, '').split('/').pop() ?? '')
}

export function withoutResumeArgs(host: readonly string[]): { args: string[] } | { problem: string } {
  const kept: string[] = []
  for (let i = 0; i < host.length; i++) {
    const w = host[i]!
    if (w === '--resume' || w === '-r' || w === '--session-id') {
      if (host[i + 1] !== undefined && !host[i + 1]!.startsWith('-')) i++
      continue
    }
    if (/^(--resume|--session-id)=/.test(w) || w === '--continue' || w === '-c' || w === '--fork-session')
      continue
    kept.push(w)
  }
  for (let i = 0; i < kept.length; i++) {
    const w = kept[i]!
    const at = `argument ${i + 1} after \`--\``
    if (w === '--') return { problem: `${at} ends the options, so what follows is a first message` }
    if (PATH_OPTIONS.test(w)) return { problem: `${at} takes a path, which sideby cannot repeat exactly` }
    if (!PLAIN.test(w)) return { problem: `${at} has a character a shell may read another way` }
    if (
      w.startsWith('-')
        ? w.includes('=') && !VALUE_OPTIONS.has(w.split('=')[0]!)
        : !VALUE_OPTIONS.has(kept[i - 1] ?? '')
    )
      return { problem: `${at} may be a path or a first message sideby cannot repeat exactly` }
  }
  return { args: kept }
}

export function restartWords(
  parsed: { verb: 'run' | 'resume' | 'next'; words: string[] },
  accountWord: string,
  sessionId: string,
): { words: string[] } | { problem: string } {
  const end = parsed.words.indexOf('--')
  const head = end === -1 ? parsed.words : parsed.words.slice(0, end)
  const tail = end === -1 ? [] : parsed.words.slice(end + 1)
  // WHY: `run` and `resume` pass words before `--` that are not their own to the Host; `next` takes only its own there.
  const after = parsed.verb === 'next' ? head : head.slice(1)
  // WHY: a flattened prompt can hold the word, and it turns Network Guard off; sideby never adds it back itself.
  if (after.includes('--ignore-network'))
    return { problem: 'it was started with --ignore-network, which sideby does not repeat on its own' }
  const switches = after.includes('--unattended') ? ['--unattended'] : []
  const hostHead = parsed.verb === 'next' ? [] : after.filter((w) => !LAUNCH_SWITCHES.has(w))
  const host = withoutResumeArgs([...hostHead, ...tail])
  if ('problem' in host) return host
  return { words: ['run', accountWord, ...switches, '--', ...host.args, '--resume', sessionId] }
}

export type ScreenState = 'empty' | 'typed' | 'busy' | 'background' | 'unreadable'

const RULE = /^[─━]{8,}$/
const PROMPT = /^\s*❯/
const BACKGROUND = /\b\d+\s+(background\s+tasks?|shells?|bash(es)?|agents?)\b|\bbackground task/i

/**
 * ADR-0112: what Claude Code's screen shows, from `orca terminal read --screen --json`: `empty` only when Orca rendered the
 * screen, its own composer draft is empty, the input box (a `❯` line right between two rules) holds nothing, nothing
 * says a turn runs and the footer below the box names no background work.
 */
export function screenState(answer: { exitCode: number; stdout: string }): ScreenState {
  let terminal: { tail?: unknown; source?: unknown; draft?: unknown } | undefined
  try {
    const out = JSON.parse(answer.stdout) as { ok?: unknown; result?: { terminal?: typeof terminal } }
    if (answer.exitCode !== 0 || out?.ok !== true) return 'unreadable'
    terminal = out.result?.terminal
  } catch {
    return 'unreadable'
  }
  if (terminal?.source !== 'screen' || !Array.isArray(terminal.tail)) return 'unreadable'
  if (typeof terminal.draft === 'string' ? terminal.draft !== '' : terminal.draft != null) return 'typed'
  const lines = terminal.tail.map((l) => (typeof l === 'string' ? l.replace(/\s+$/, '') : ''))
  if (lines.some((l) => l.includes('esc to interrupt'))) return 'busy'
  let at = -1
  for (let i = lines.length - 1; i > 0; i--) {
    if (PROMPT.test(lines[i]!) && RULE.test(lines[i - 1]!.trim())) {
      at = i
      break
    }
  }
  if (at === -1) return 'unreadable'
  // WHY: Claude Code's grey hint (`Try "…"`) reads like typed text without colors, so it counts as typed.
  if (lines[at]!.replace(PROMPT, '').trim() || !RULE.test((lines[at + 1] ?? '').trim())) return 'typed'
  if (lines.slice(at + 2).some((l) => BACKGROUND.test(l))) return 'background'
  return 'empty'
}

const SCREEN_REASON: Record<Exclude<ScreenState, 'empty'>, RestartReason> = {
  typed: 'input-not-empty',
  busy: 'busy',
  background: 'background-work',
  unreadable: 'screen-unreadable',
}

const DETAIL: Record<RestartReason, string> = {
  'not-supported': 'only Claude Code sessions can be restarted for now; end it, then run the line',
  guessed: 'sideby could not tie it to a running process; end it, then run the line',
  'not-in-orca': 'it does not run in an Orca terminal; end it there, then run the line',
  'shared-terminal': 'another session runs in the same Orca terminal; end it there, then run the line',
  'this-session': 'it is the session running this command; type /exit in it, then run the line',
  busy: 'it is working; try again when it is done',
  'waits-for-you': 'it waits for your answer; answer it, then try again',
  'message-waiting': 'a message waits for you in it (`sideby messages`); handle it, then try again',
  'not-from-shell':
    'it was not started from a shell by `sideby run`, so its terminal would close; end it, then run the line',
  'args-unclear': '',
  'screen-unreadable': 'Orca could not show its input box; look at its tab, then try again',
  'input-not-empty': 'something is typed in its input box; send or clear it, then try again',
  'background-work': 'it runs background work a restart would end; try again when it is done',
  changed: 'it changed while sideby was checking it; run the command again',
  'send-failed': 'Orca did not take the keystrokes; look at its tab, then try again',
  'did-not-exit': 'it did not end after /exit; look at its tab (nothing else was typed)',
  disabled: 'its account is disabled, so `sideby run` would not start it again; enable it first',
  'in-progress': 'another restart of it is running; wait for it to finish',
  'shell-busy':
    'it ended, but its terminal did not go back to a plain shell prompt, so nothing was typed; run the line there yourself',
  'resume-not-sent': 'it ended, but Orca did not take the line; run the line in its tab yourself',
}

export function restartChecks(
  rt: Runtime,
): Pick<RestartDeps, 'messageWaiting' | 'disabled' | 'lockTerminal'> {
  const stateDir = rt.paths.stateDir
  return {
    messageWaiting: messageWaitingFrom(stateDir, async () =>
      (await import('./messages.ts')).listMessages(rt, { limit: MESSAGES_LOOKED_AT, persist: false }),
    ),
    disabled: async (ref) => {
      const account = (await rt.accounts()).find((a) => a.ref === ref)
      return !account || isAccountDisabled(account, rt.config.disabled)
    },
    lockTerminal: terminalLocks(stateDir),
  }
}

/** WHY: whether a Message waits for the user in a session; true when what sideby keeps cannot be read. */
export function messageWaitingFrom(
  stateDir: string,
  messages: () => Promise<readonly MessageReceipt[]>,
): (s: LiveSession) => Promise<boolean> {
  return async (s) => {
    const problems: string[] = []
    const kept = await readAttention(stateDir, messages, problems)
    const signals = signalsOf({ ...s, status: s.hostStatus ?? s.status }, kept)
    return problems.length > 0 || signals.messagesToApprove + signals.messagesToPaste > 0
  }
}

export function terminalLocks(stateDir: string): (terminal: string) => Promise<ReleaseLock | null> {
  return async (terminal) => {
    const dir = await ownedFolder(stateDir, ['restart'], { create: true, private: true })
    if (!dir) return null
    const name = createHash('sha256').update(terminal).digest('hex').slice(0, 32)
    return takeFileLock(join(dir, `${name}.lock`), { staleMs: 30_000, beatMs: 5_000 }).catch(() => null)
  }
}

const shellWord = (w: string) => (PLAIN.test(w) ? w : `'${w.replaceAll("'", "'\\''")}'`)

export async function pickTargets(
  targets: readonly string[],
  all: boolean,
  listed: readonly LiveSession[],
  families: ReadonlySet<string>,
  accountRef: (word: string) => Promise<string | undefined>,
  exact?: { sessionId: string; account: string },
): Promise<LiveSession[]> {
  if (exact) {
    const one = listed.filter((s) => s.sessionId === exact.sessionId && s.account === exact.account)
    if (!one.length)
      throw new UserError('This session is no longer running; refresh the list.', { code: 'no-session' })
    return one
  }
  if (all) return [...listed]
  const picked = new Map<string, LiveSession>()
  for (const t of targets) {
    let found: LiveSession[]
    if (families.has(t)) found = listed.filter((s) => s.family === t)
    else {
      const byId = listed.filter((s) => s.sessionId === t || (t.length >= 8 && s.sessionId.startsWith(t)))
      const ref = byId.length ? undefined : await accountRef(t)
      found = ref ? listed.filter((s) => s.account === ref) : byId
      if (!found.length && ref)
        throw new UserError(`${t} has no running session now; run \`sideby sessions\` to see the others`, {
          code: 'no-session',
        })
    }
    if (!found.length)
      throw new UserError(
        `no running session, account or family named ${t}; run \`sideby sessions\` to see the running sessions`,
        { code: 'no-session' },
      )
    for (const s of found) picked.set(`${s.account}\0${s.sessionId}`, s)
  }
  return [...picked.values()]
}

function base(s: LiveSession): RestartItem {
  return {
    sessionId: s.sessionId,
    label: s.label,
    account: s.account,
    family: s.family,
    outcome: 'planned',
    ...(s.pid !== undefined ? { pid: s.pid } : {}),
  }
}

const skip = (s: LiveSession, reason: RestartReason, detail?: string): RestartItem => ({
  ...base(s),
  outcome: 'skipped',
  reason,
  detail: detail ?? DETAIL[reason],
  command: s.resumeCommand,
})

const readScreen = (orca: OrcaDeps, terminal: string) =>
  orca
    .run(['terminal', 'read', '--terminal', terminal, '--screen', '--json'])
    .then(screenState)
    .catch((): ScreenState => 'unreadable')

async function plan(
  deps: RestartDeps,
  opts: RestartOptions,
): Promise<{ items: RestartItem[]; planned: Planned[] }> {
  const listing = await deps.sessions()
  const chosen = await pickTargets(
    opts.targets,
    opts.all,
    listing.sessions,
    opts.families,
    deps.accountRef,
    opts.exact,
  )
  const [procs, live] = await Promise.all([deps.processes(), orcaHandles(deps.orca)])
  const byPid = new Map(procs.map((p) => [p.pid, p]))
  const handles = new Map<number, string | undefined>()
  await Promise.all(
    [...new Set(listing.sessions.map((s) => s.pid).filter((p): p is number => p !== undefined))].map(
      async (pid) => {
        handles.set(pid, (await deps.orca.envVar(pid, ORCA_HANDLE_VAR).catch(() => undefined))?.trim())
      },
    ),
  )
  const callerAncestors = new Set<number>()
  for (let p = byPid.get(deps.caller.pid); p && !callerAncestors.has(p.pid); p = byPid.get(p.ppid))
    callerAncestors.add(p.pid)

  const planned: Planned[] = []
  const items = await Promise.all(
    chosen.map(async (s): Promise<RestartItem> => {
      if (s.family !== 'claude') return skip(s, 'not-supported')
      if (s.guessed || s.pid === undefined) return skip(s, 'guessed')
      const host = byPid.get(s.pid)
      if (!host) return skip(s, 'changed')
      const terminal = handles.get(s.pid)
      if (!terminal || !live.has(terminal)) return skip(s, 'not-in-orca')
      if (terminal === deps.caller.handle?.trim() || callerAncestors.has(s.pid))
        return skip(s, 'this-session')
      if (
        listing.sessions.some(
          (o) => o !== s && o.pid !== s.pid && o.pid !== undefined && handles.get(o.pid) === terminal,
        )
      )
        return skip(s, 'shared-terminal')
      const hostStatus = s.hostStatus ?? s.status
      if (hostStatus === 'busy') return skip(s, 'busy')
      if (hostStatus === 'needs-you') return skip(s, 'waits-for-you')
      if (await deps.messageWaiting(s).catch(() => true)) return skip(s, 'message-waiting')
      if (await deps.disabled(s.account).catch(() => true)) return skip(s, 'disabled')
      const parent = byPid.get(host.ppid)
      const parsed = parent && parseSidebyLine(parent.command)
      const shell = parent && byPid.get(parent.ppid)
      if (!parent || !parsed || !shell || !isShell(shell.command)) return skip(s, 'not-from-shell')
      const typed = parsed.verb === 'run' ? parsed.words[0] : undefined
      const accountWord =
        typed && PLAIN.test(typed) && (await deps.accountRef(typed)) === s.account ? typed : s.account
      const rebuilt = restartWords(parsed, accountWord, s.sessionId)
      if ('problem' in rebuilt)
        return skip(
          s,
          'args-unclear',
          `${rebuilt.problem}; end it, then run the line with the arguments you want`,
        )
      const screen = await readScreen(deps.orca, terminal)
      if (screen !== 'empty') return skip(s, SCREEN_REASON[screen])
      const command = [deps.launcher.node, deps.launcher.entry, ...rebuilt.words].map(shellWord).join(' ')
      const item: RestartItem = { ...base(s), command }
      planned.push({ item, terminal, host, parent, shell })
      return item
    }),
  )
  return { items, planned }
}

/** WHY: `unknown` when Orca did not answer: the keys may have gone in, so the caller never asks to type them again. */
async function send(orca: OrcaDeps, terminal: string, text: string): Promise<'sent' | 'refused' | 'unknown'> {
  let answer: { exitCode: number; stdout: string }
  try {
    answer = await orca.run(['terminal', 'send', '--terminal', terminal, '--text', text, '--enter', '--json'])
  } catch {
    return 'unknown'
  }
  try {
    return answer.exitCode === 0 && (JSON.parse(answer.stdout) as { ok?: unknown })?.ok === true
      ? 'sent'
      : 'refused'
  } catch {
    return 'refused'
  }
}

const sameProcess = (procs: readonly ProcessInfo[], p: ProcessInfo) =>
  procs.some((q) => q.pid === p.pid && q.startMs === p.startMs)

async function act(deps: RestartDeps, p: Planned): Promise<RestartItem> {
  const release = await deps.lockTerminal(p.terminal)
  if (!release) return { ...p.item, outcome: 'skipped', reason: 'in-progress', detail: DETAIL['in-progress'] }
  try {
    return await actLocked(deps, p)
  } finally {
    await release().catch(() => {})
  }
}

async function actLocked(deps: RestartDeps, p: Planned): Promise<RestartItem> {
  const { item, terminal, host, parent, shell } = p
  const poll = deps.waits?.pollMs ?? 500
  const failed = (reason: RestartReason, outcome: RestartOutcome = 'failed'): RestartItem => ({
    ...item,
    outcome,
    reason,
    detail: DETAIL[reason],
  })
  // WHY: checked again under the lock, right before the first keystroke: the same process in the same terminal,
  // still idle with no Message waiting, and still nothing typed.
  const [procs, listing] = await Promise.all([deps.processes(), deps.sessions().catch(() => undefined)])
  const now = listing?.sessions.find((s) => s.sessionId === item.sessionId && s.account === item.account)
  if (!sameProcess(procs, host) || !now || now.pid !== host.pid) return failed('changed', 'skipped')
  if ((await deps.orca.envVar(host.pid, ORCA_HANDLE_VAR).catch(() => undefined))?.trim() !== terminal)
    return failed('changed', 'skipped')
  const status = now.hostStatus ?? now.status
  if (status === 'busy') return failed('busy', 'skipped')
  if (status === 'needs-you') return failed('waits-for-you', 'skipped')
  if (await deps.messageWaiting(now).catch(() => true)) return failed('message-waiting', 'skipped')
  if (await deps.disabled(item.account).catch(() => true)) return failed('disabled', 'skipped')
  const screen = await readScreen(deps.orca, terminal)
  if (screen !== 'empty') return failed(SCREEN_REASON[screen], 'skipped')
  if ((await send(deps.orca, terminal, '/exit')) === 'refused') return failed('send-failed')
  const exitBy = Date.now() + (deps.waits?.exitMs ?? EXIT_MS)
  let after: ProcessInfo[] | undefined
  while (Date.now() < exitBy) {
    await deps.sleep(poll)
    const seen = await deps.processes().catch(() => undefined)
    if (seen && !sameProcess(seen, host) && !sameProcess(seen, parent)) {
      after = seen
      break
    }
  }
  if (!after || !(await orcaHandles(deps.orca)).has(terminal)) return failed('did-not-exit')
  // WHY: the line goes only to the same shell back at its prompt: a shell that runs something else would read it.
  if (!sameProcess(after, shell) || after.some((q) => q.ppid === shell.pid)) return failed('shell-busy')
  const sent = await send(deps.orca, terminal, item.command!)
  if (sent === 'refused') return failed('resume-not-sent')
  const confirmBy = Date.now() + (deps.waits?.confirmMs ?? CONFIRM_MS)
  while (Date.now() < confirmBy) {
    await deps.sleep(Math.max(poll, 1000))
    const again = await deps.sessions().catch(() => undefined)
    const candidates = (again?.sessions ?? []).filter(
      (s) =>
        s.sessionId === item.sessionId &&
        s.account === item.account &&
        s.pid !== undefined &&
        s.pid !== host.pid,
    )
    for (const back of candidates)
      if ((await deps.orca.envVar(back.pid!, ORCA_HANDLE_VAR).catch(() => undefined))?.trim() === terminal)
        return { ...item, outcome: 'restarted', newPid: back.pid! }
  }
  return {
    ...item,
    outcome: 'unconfirmed',
    detail:
      sent === 'sent'
        ? 'the line was typed, but the session did not show again in its tab in time; look at its tab'
        : 'Orca did not answer, so sideby is not sure the line went in; look at its tab before you type it',
  }
}

export async function restartSessions(deps: RestartDeps, opts: RestartOptions): Promise<RestartItem[]> {
  const { items, planned } = await plan(deps, opts)
  if (!opts.apply || !planned.length) return items
  const key = (i: RestartItem) => `${i.account}\0${i.sessionId}`
  const done = new Map((await Promise.all(planned.map((p) => act(deps, p)))).map((r) => [key(r), r] as const))
  return items.map((i) => done.get(key(i)) ?? i)
}
