// WHY: ADR-0077. A leaf module (Node built-ins and core/fs-safe.ts only), since the hook imports it. Tried with Claude
// Code 2.1.325 on 2026-11-16: its session record says `waiting` while a dialog is on screen and `idle` while it waits
// for a prompt, `statusUpdatedAt` changes only when that ends or another takes its place, and the record is written
// before the hook starts.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readSmallFile } from './fs-safe.ts'

export const ANSWER_HOOK_TIMEOUT_S = 12 * 60 * 60
const SHOWN_WAIT_MS = 2000
const SHOWN_POLL_MS = 100
export const WATCH_POLL_MS = 3000
export const LOCK_EARLY_WAIT_MS = 60_000
/** WHY: ADR-0094 a poll interval wider than this indicates sleep/stall and resets continuous lock tracking. */
const LOCK_TICK_GAP_MS = WATCH_POLL_MS * 3

export interface ScreenMark {
  status: string
  at: number
}

export function claudeConfigDir(env: {
  HOME?: string | undefined
  CLAUDE_CONFIG_DIR?: string | undefined
}): string {
  return env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), '.claude')
}

export async function readScreen(
  env: { HOME?: string | undefined; CLAUDE_CONFIG_DIR?: string | undefined },
  pid: number,
  sessionId: string,
): Promise<ScreenMark | undefined> {
  if (!Number.isInteger(pid) || pid <= 1) return undefined
  const text = await readSmallFile(join(claudeConfigDir(env), 'sessions', `${pid}.json`), 64 * 1024)
  if (text === undefined) return undefined
  try {
    const v = JSON.parse(text) as Record<string, unknown> | null
    if (!v || v.sessionId !== sessionId) return undefined
    if (typeof v.status !== 'string' || typeof v.statusUpdatedAt !== 'number') return undefined
    return { status: v.status, at: v.statusUpdatedAt }
  } catch {
    return undefined
  }
}

export interface WaitSettings {
  wait: number | null
  on: boolean
  locked?: boolean
}

export interface LockWaitState {
  since?: number
  lastTick?: number
}

export async function watchScreen(opts: {
  env: { HOME?: string | undefined; CLAUDE_CONFIG_DIR?: string | undefined }
  pid: number
  sessionId: string
  expect: 'waiting' | 'idle'
  startedAt: number
  clock: () => number
  sleep: (ms: number) => Promise<void>
  parentGone: () => boolean
  settings: () => Promise<WaitSettings>
  lockState?: LockWaitState
  moved?: () => Promise<boolean>
  shownBy?: number
  from?: ScreenMark
}): Promise<ScreenMark | undefined> {
  const lockState = opts.lockState ?? {}
  let mark = opts.from
  if (!mark) {
    mark = await readScreen(opts.env, opts.pid, opts.sessionId)
    if (!mark) return undefined
    for (let waited = 0; mark?.status !== opts.expect; waited += SHOWN_POLL_MS) {
      if (waited >= SHOWN_WAIT_MS) return undefined
      await opts.sleep(SHOWN_POLL_MS)
      mark = await readScreen(opts.env, opts.pid, opts.sessionId)
    }
    if (opts.shownBy !== undefined && mark.at > opts.shownBy) return undefined
    if (await opts.moved?.()) return undefined
  }
  for (;;) {
    await opts.sleep(WATCH_POLL_MS)
    if (opts.parentGone()) return undefined
    const m = await readScreen(opts.env, opts.pid, opts.sessionId)
    if (!sameMark(m, mark)) return undefined
    if (await opts.moved?.()) return undefined
    const d = await due(opts.settings, opts.clock, opts.startedAt, lockState)
    if (d === 'stop') return undefined
    if (d === 'act') return mark
  }
}

const sameMark = (a: ScreenMark | undefined, b: ScreenMark): boolean =>
  a !== undefined && a.status === b.status && a.at === b.at

async function due(
  settings: () => Promise<WaitSettings>,
  clock: () => number,
  startedAt: number,
  lockState: LockWaitState,
): Promise<'act' | 'wait' | 'stop'> {
  const s = await settings()
  const now = clock()
  if (lockState.lastTick !== undefined && now - lockState.lastTick > LOCK_TICK_GAP_MS) {
    lockState.since = undefined
  }
  lockState.lastTick = now
  if (s.on && s.locked === true) lockState.since ??= now
  else lockState.since = undefined
  if (s.wait === null) return 'stop'
  if (!s.on) return 'wait'
  const normalDue = now - startedAt >= s.wait * 60_000
  const lockDue =
    s.locked === true && lockState.since !== undefined && now - lockState.since >= LOCK_EARLY_WAIT_MS
  return normalDue || lockDue ? 'act' : 'wait'
}

export async function lastLook(opts: {
  env: { HOME?: string | undefined; CLAUDE_CONFIG_DIR?: string | undefined }
  pid: number
  sessionId: string
  mark: ScreenMark
  startedAt: number
  clock: () => number
  parentGone: () => boolean
  settings: () => Promise<WaitSettings>
  lockState?: LockWaitState
  moved?: () => Promise<boolean>
}): Promise<'act' | 'wait' | 'stop'> {
  try {
    if (opts.parentGone()) return 'stop'
    if (!sameMark(await readScreen(opts.env, opts.pid, opts.sessionId), opts.mark)) return 'stop'
    if (await opts.moved?.()) return 'stop'
    return await due(opts.settings, opts.clock, opts.startedAt, opts.lockState ?? {})
  } catch {
    return 'stop'
  }
}

export const waitedMinutes = (startedAt: number, now: number): number =>
  Math.max(1, Math.round((now - startedAt) / 60_000))
