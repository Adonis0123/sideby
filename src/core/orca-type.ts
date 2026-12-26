// ADR-0112, ADR-0136: what typing into a running session's own Orca terminal needs, shared by `sessions restart` and
// by sending a skill: which terminal is the session's alone, one lock per terminal, what its screen shows, and the send
// itself. Every call goes through OrcaDeps, without a shell.
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { ORCA_HANDLE_VAR, type OrcaDeps, orcaHandles } from '../panel/orca.ts'
import { ownedFolder } from './fs-safe.ts'
import type { LiveSession } from './live-sessions.ts'
import type { ProcessInfo } from './live-sessions-procs.ts'
import { type ReleaseLock, takeFileLock } from './lock.ts'

export type ScreenState = 'empty' | 'typed' | 'busy' | 'background' | 'unreadable'

export interface OrcaAnswer {
  exitCode: number
  stdout: string
}

export interface Caller {
  handle?: string
  pid: number
}

const RULE = /^[─━]{8,}$/
/** WHY: a session the user named shows that name in the upper line: `──── name ─` (Claude Code 2.1.356). */
const NAMED_RULE = /^[─━]{8,} \S.* [─━]+$/
const PROMPT = /^\s*❯/
const BACKGROUND = /\b\d+\s+(background\s+tasks?|shells?|bash(es)?|agents?)\b|\bbackground task/i

export interface Screen {
  lines: string[]
  /** The unsent text Orca keeps apart from the lines, without its trailing spaces. */
  draft: string
}

/** ADR-0136: the `terminal` of Orca's answer to a screen read; undefined unless Orca drew the screen. */
export function screenFrom(terminal: unknown): Screen | undefined {
  const t = terminal as { tail?: unknown; source?: unknown; draft?: unknown } | undefined
  if (t?.source !== 'screen' || !Array.isArray(t.tail)) return undefined
  return {
    lines: t.tail.map((l) => (typeof l === 'string' ? l.replace(/\s+$/, '') : '')),
    draft: typeof t.draft === 'string' ? t.draft : t.draft == null ? '' : '?',
  }
}

export function screenOf(answer: OrcaAnswer): Screen | undefined {
  try {
    const out = JSON.parse(answer.stdout) as { ok?: unknown; result?: { terminal?: unknown } }
    return answer.exitCode === 0 && out?.ok === true ? screenFrom(out.result?.terminal) : undefined
  } catch {
    return undefined
  }
}

/** ADR-0112: Claude Code's input box: `empty` only when it is recognised, holds nothing and no turn or background work runs. */
export function claudeBox(
  lines: readonly string[],
  opts: { named?: boolean; anyTurn?: boolean } = {},
): ScreenState {
  if (!opts.anyTurn && lines.some((l) => l.includes('esc to interrupt'))) return 'busy'
  const upper = (l: string) => RULE.test(l) || (opts.named === true && NAMED_RULE.test(l))
  let at = -1
  for (let i = lines.length - 1; i > 0; i--) {
    if (PROMPT.test(lines[i]!) && upper(lines[i - 1]!.trim())) {
      at = i
      break
    }
  }
  if (at === -1) return 'unreadable'
  // WHY: an option of a question may stand under a line too; only the input has a line below it as well.
  if (!lines.slice(at + 1).some((l) => RULE.test(l.trim()))) return 'unreadable'
  // WHY: Claude Code's grey hint (`Try "…"`) reads like typed text without colors, so it counts as typed.
  if (lines[at]!.replace(PROMPT, '').trim() || !RULE.test((lines[at + 1] ?? '').trim())) return 'typed'
  if (lines.slice(at + 2).some((l) => BACKGROUND.test(l))) return 'background'
  return 'empty'
}

/** ADR-0112: what Claude Code's screen shows, from `orca terminal read --screen --json`; Orca's own draft must be empty too. */
export function screenState(answer: OrcaAnswer): ScreenState {
  const screen = screenOf(answer)
  if (!screen) return 'unreadable'
  return screen.draft ? 'typed' : claudeBox(screen.lines)
}

export const readScreen = (orca: OrcaDeps, terminal: string): Promise<OrcaAnswer> =>
  orca
    .run(['terminal', 'read', '--terminal', terminal, '--screen', '--json'])
    .catch(() => ({ exitCode: 1, stdout: '' }))

export const typeLine = (
  orca: OrcaDeps,
  terminal: string,
  text: string,
  more: readonly string[] = [],
): Promise<OrcaAnswer> =>
  orca.run(['terminal', 'send', '--terminal', terminal, '--text', text, '--enter', ...more, '--json'])

/** WHY: one lock per terminal for everything sideby types, from the CLI, the Panel and Orca alike; null while another holds it. */
export function terminalLocks(stateDir: string): (terminal: string) => Promise<ReleaseLock | null> {
  return async (terminal) => {
    const dir = await ownedFolder(stateDir, ['restart'], { create: true, private: true })
    if (!dir) return null
    const name = createHash('sha256').update(terminal).digest('hex').slice(0, 32)
    return takeFileLock(join(dir, `${name}.lock`), { staleMs: 30_000, beatMs: 5_000 }).catch(() => null)
  }
}

export const sameProcess = (procs: readonly ProcessInfo[], p: ProcessInfo): boolean =>
  procs.some((q) => q.pid === p.pid && q.startMs === p.startMs)

export type NoTerminal = 'guessed' | 'changed' | 'not-in-orca' | 'this-session' | 'shared-terminal'

/** WHY: with `unlisted` Orca is not asked whether it still lists the terminal; that caller checks again before it types. */
export async function ownTerminals(
  orca: OrcaDeps,
  sessions: readonly LiveSession[],
  procs: readonly ProcessInfo[],
  caller: Caller,
  opts: { unlisted?: boolean } = {},
): Promise<(s: LiveSession) => { terminal: string; host: ProcessInfo } | NoTerminal> {
  const byPid = new Map(procs.map((p) => [p.pid, p]))
  const handles = new Map<number, string | undefined>()
  const pids = [...new Set(sessions.map((s) => s.pid).filter((p): p is number => p !== undefined))]
  const [live] = await Promise.all([
    opts.unlisted ? undefined : orcaHandles(orca),
    ...pids.map(async (pid) => {
      handles.set(pid, (await orca.envVar(pid, ORCA_HANDLE_VAR).catch(() => undefined))?.trim())
    }),
  ])
  const callerAncestors = new Set<number>()
  for (let p = byPid.get(caller.pid); p && !callerAncestors.has(p.pid); p = byPid.get(p.ppid))
    callerAncestors.add(p.pid)
  return (s) => {
    if (s.guessed || s.pid === undefined) return 'guessed'
    const host = byPid.get(s.pid)
    if (!host) return 'changed'
    const terminal = handles.get(s.pid)
    if (!terminal || (live && !live.has(terminal))) return 'not-in-orca'
    if (terminal === caller.handle?.trim() || callerAncestors.has(s.pid)) return 'this-session'
    if (
      sessions.some(
        (o) => o !== s && o.pid !== s.pid && o.pid !== undefined && handles.get(o.pid) === terminal,
      )
    )
      return 'shared-terminal'
    return { terminal, host }
  }
}
