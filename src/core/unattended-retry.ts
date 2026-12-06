// Turn Retry (spec §3.37 item 6, ADR-0067): while Unattended Mode is on, a Claude turn that ended on a passing failure
// (an overloaded or failing server, a rate limit that is not a used-up Quota, a dropped or refused connection) is
// started again by `unattended-hook`'s background `StopFailure` entry, at most `RETRY_LIMIT` times in a row per
// session, each after a longer wait. A leaf module (Node built-ins and core/fs-safe.ts only): the hook imports it.
//
// The streak of one session is a file under `<state>/unattended/retries/`, named by a hash of the session id, so a
// session id never becomes a path. Both folders must be real folders of the user that nobody else can write to
// (`ownedFolder`, as for Pending Decisions); when one is not, nothing is read or written there and no turn is retried.
import { randomBytes } from 'node:crypto'
import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { ownedFolder, readSmallFile, sha256, writeFileAtomic } from './fs-safe.ts'
import { takeFileLock } from './lock.ts'

/** How many times in a row one session's failed turn is started again before it is left for the user. */
export const RETRY_LIMIT = 3
/** The wait before the first retry; each next one waits twice as long (1, 2 and 4 minutes). */
export const RETRY_FIRST_MS = 60_000
/** A streak older than this starts again from one (a failure the next night is not the fourth of last night's). */
export const RETRY_FRESH_MS = 6 * 60 * 60_000

/** The `timeout` of the hook entry: the longest wait (4 minutes) with room to spare. */
export const RETRY_HOOK_TIMEOUT_S = 600

/** The wait before retry `n` (1-based). */
export const retryDelay = (n: number): number => RETRY_FIRST_MS * 2 ** (Math.max(1, n) - 1)

/** The `StopFailure` error types (Claude Code's hook `error` field) that can be a passing failure. */
export const PASSING_ERRORS: readonly string[] = ['rate_limit', 'overloaded', 'server_error', 'unknown']

/**
 * Claude Code's wording when a Quota, a plan limit, a spend cap or credits are used up (its error reference: "You've
 * hit your session limit", "Fable limit reached", "monthly spend limit", "Credit balance is too low", "Usage credits
 * required"). Waiting minutes does not help those: Auto Handoff or `autoContinueAtUsageLimit` takes them. A plain
 * "Rate limit reached" is a throttle, not a used-up Quota.
 */
const USED_UP =
  /hit your|usage limit|out of (?:extra )?usage|spend limit|spending limit|credit balance|usage credits|(?<!rate )limit reached/i

/** What an `unknown` error must say to count as passing: a timeout or overload status, or a dropped connection. */
const PASSING_TEXT =
  /\b(?:408|429|5\d\d)\b|timed? ?out|timeout|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|EPIPE|socket hang up|connection (?:refused|reset|error|closed)|network|overloaded|temporarily/i

/**
 * Whether a failed turn's error is a passing one, from the hook input's `error` type and its text
 * (`last_assistant_message`, `error_details`). Checked with Claude Code 2.1.316 against a local server: HTTP 500 and
 * a refused connection come as `server_error`, 429 as `rate_limit`, 408 as `unknown`.
 */
export function passingFailure(error: string | undefined, text: string): boolean {
  if (!error || !PASSING_ERRORS.includes(error) || USED_UP.test(text)) return false
  return error !== 'unknown' || PASSING_TEXT.test(text)
}

/** One session's run of failed turns that were started again. */
export interface RetryStreak {
  /** How many failures in a row, this one included. */
  count: number
  /** The wait this failure's hook owns; a later failure or a finished turn replaces or removes it. */
  token: string
  at: string
  wokeAt?: string
}

export type CountFailureResult =
  | { status: 'retry'; streak: RetryStreak }
  | { status: 'gave-up'; count: number; at: string }
  | { status: 'superseded' }

export interface RetryLockWait {
  lockWait?: { timeoutMs: number; pollMs: number }
}

type RetryRecord =
  | { kind: 'streak'; count: number; token: string; at: string; wokeAt?: string }
  | { kind: 'cleared'; at: string }

const PARTS = ['unattended', 'retries'] as const
const LOCK = { staleMs: 15_000, beatMs: 5_000 }
const LOCK_WAIT = { timeoutMs: 5_000, pollMs: 25 }
const KEEP_MS = 24 * 3600_000
const RECORD_MAX = 4096
const RECORD_FILE = /^([0-9a-f]{32})(?:\.clear\.[0-9a-f]{12})?\.json$/

const isTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v))
const hashOf = (sessionId: string) => sha256(sessionId).slice(0, 32)

async function readPendingClears(
  dir: string,
  hash: string,
): Promise<{ files: string[]; latestAt?: string; latestMs?: number }> {
  const prefix = `${hash}.clear.`
  const re = new RegExp(`^${hash}\\.clear\\.[0-9a-f]{12}\\.json$`)
  const files: string[] = []
  let latestAt: string | undefined
  let latestMs: number | undefined
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (!name.startsWith(prefix) || !re.test(name)) continue
    files.push(name)
    const r = parseRecord(await readSmallFile(join(dir, name), RECORD_MAX))
    if (r?.kind !== 'cleared') continue
    const ms = Date.parse(r.at)
    if (latestMs === undefined || ms > latestMs) {
      latestMs = ms
      latestAt = r.at
    }
  }
  return { files, ...(latestAt !== undefined && latestMs !== undefined ? { latestAt, latestMs } : {}) }
}

function mergeRecord(
  old: RetryRecord | undefined,
  pending: { latestAt?: string; latestMs?: number },
): RetryRecord | undefined {
  if (pending.latestAt === undefined || pending.latestMs === undefined) return old
  if (!old || pending.latestMs >= Date.parse(old.at)) return { kind: 'cleared', at: pending.latestAt }
  return old
}

async function removeFiles(dir: string, files: readonly string[]): Promise<void> {
  await Promise.all(files.map((name) => rm(join(dir, name), { force: true }).catch(() => {})))
}

async function foldPendingClears(
  dir: string,
  file: string,
  raw: RetryRecord | undefined,
  merged: RetryRecord | undefined,
  files: readonly string[],
): Promise<void> {
  if (!files.length) return
  if (merged?.kind === 'cleared' && (!raw || merged.at !== raw.at || raw.kind !== 'cleared'))
    await writeFileAtomic(file, `${JSON.stringify({ cleared: true, at: merged.at })}\n`, 0o600)
  await removeFiles(dir, files)
}

function parseRecord(text: string | undefined): RetryRecord | undefined {
  if (!text) return undefined
  try {
    const v = JSON.parse(text) as Record<string, unknown>
    if (!v || typeof v !== 'object' || Array.isArray(v) || !isTime(v.at)) return undefined
    if (v.cleared === true) return { kind: 'cleared', at: v.at }
    if (typeof v.count !== 'number' || !Number.isInteger(v.count) || v.count < 1) return undefined
    if (typeof v.token !== 'string' || !v.token) return undefined
    return {
      kind: 'streak',
      count: v.count,
      token: v.token,
      at: v.at,
      ...(isTime(v.wokeAt) ? { wokeAt: v.wokeAt } : {}),
    }
  } catch {
    return undefined
  }
}

async function underLock<T>(
  dir: string,
  hash: string,
  wait: { timeoutMs: number; pollMs: number } | null,
  fn: () => Promise<T>,
): Promise<{ value: T } | undefined> {
  const release = await takeFileLock(join(dir, `${hash}.lock`), wait ? { ...LOCK, wait } : LOCK).catch(
    () => null,
  )
  if (!release) return undefined
  try {
    return { value: await fn() }
  } finally {
    await release()
  }
}

async function pruneRetries(
  dir: string,
  now: Date,
  beforeRemove?: (name: string) => Promise<void>,
): Promise<void> {
  const t = now.getTime()
  const stale = async (file: string) => {
    const r = parseRecord(await readSmallFile(file, RECORD_MAX))
    if (r) return t - Date.parse(r.at) > KEEP_MS
    const st = await stat(file).catch(() => null)
    return Boolean(st && Date.now() - st.mtimeMs > KEEP_MS)
  }
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const hash = RECORD_FILE.exec(name)?.[1]
    if (!hash) continue
    const file = join(dir, name)
    if (!(await stale(file))) continue
    await beforeRemove?.(name)
    await underLock(dir, hash, null, async () => {
      if (await stale(file)) await rm(file, { force: true }).catch(() => {})
    })
  }
}

/** The session's streak, or undefined when there is none or its folder is not safe to read. */
export async function readRetryStreak(stateDir: string, sessionId: string): Promise<RetryStreak | undefined> {
  const dir = await ownedFolder(stateDir, PARTS, { create: false }).catch(() => null)
  if (!dir) return undefined
  const hash = hashOf(sessionId)
  const raw = parseRecord(await readSmallFile(join(dir, `${hash}.json`), RECORD_MAX))
  const r = mergeRecord(raw, await readPendingClears(dir, hash))
  return r?.kind === 'streak'
    ? { count: r.count, token: r.token, at: r.at, ...(r.wokeAt ? { wokeAt: r.wokeAt } : {}) }
    : undefined
}

/**
 * Counts one more failure for the session and returns the streak with a new token. A streak older than
 * `RETRY_FRESH_MS` starts again from one. Throws when the folder is not safe to use (the caller then retries nothing).
 */
export async function countFailure(
  stateDir: string,
  sessionId: string,
  entered: Date,
  opts: RetryLockWait & { beforeRemove?: (name: string) => Promise<void> } = {},
): Promise<CountFailureResult> {
  const dir = (await ownedFolder(stateDir, PARTS, { create: true, private: true }))!
  const hash = hashOf(sessionId)
  const t = entered.getTime()
  const at = entered.toISOString()
  const done = await underLock(
    dir,
    hash,
    opts.lockWait ?? LOCK_WAIT,
    async (): Promise<CountFailureResult> => {
      const file = join(dir, `${hash}.json`)
      const raw = parseRecord(await readSmallFile(file, RECORD_MAX))
      const pending = await readPendingClears(dir, hash)
      const old = mergeRecord(raw, pending)
      // WHY: reject any failure entered at or before a recorded failure or clear tombstone so a delayed StopFailure cannot resurrect or clobber a newer state.
      if (old && Date.parse(old.at) >= t) {
        await foldPendingClears(dir, file, raw, old, pending.files)
        return { status: 'superseded' }
      }
      const fresh = old?.kind === 'streak' && t - Date.parse(old.at) < RETRY_FRESH_MS
      const count = fresh ? old.count + 1 : 1
      if (count > RETRY_LIMIT) {
        await writeFileAtomic(file, `${JSON.stringify({ cleared: true, at })}\n`, 0o600)
        if (pending.files.length) await removeFiles(dir, pending.files)
        return { status: 'gave-up', count, at }
      }
      const streak: RetryStreak = { count, token: randomBytes(8).toString('hex'), at }
      await writeFileAtomic(file, `${JSON.stringify(streak)}\n`, 0o600)
      if (pending.files.length) await removeFiles(dir, pending.files)
      return { status: 'retry', streak }
    },
  )
  await pruneRetries(dir, entered, opts.beforeRemove)
  return done?.value ?? { status: 'superseded' }
}

/** Ends the session's streak: its turn finished, or it was left for the user. */
export async function clearRetryStreak(
  stateDir: string,
  sessionId: string,
  at: Date = new Date(),
  opts: RetryLockWait & { beforeRemove?: (name: string) => Promise<void> } = {},
): Promise<boolean> {
  const dir = (await ownedFolder(stateDir, PARTS, { create: true, private: true }))!
  const hash = hashOf(sessionId)
  const t = at.getTime()
  const iso = at.toISOString()
  const done = await underLock(dir, hash, opts.lockWait ?? LOCK_WAIT, async () => {
    const file = join(dir, `${hash}.json`)
    const raw = parseRecord(await readSmallFile(file, RECORD_MAX))
    const pending = await readPendingClears(dir, hash)
    const old = mergeRecord(raw, pending)
    if (old && Date.parse(old.at) > t) {
      await foldPendingClears(dir, file, raw, old, pending.files)
      return false
    }
    if (!(raw?.kind === 'cleared' && Date.parse(raw.at) === t))
      await writeFileAtomic(file, `${JSON.stringify({ cleared: true, at: iso })}\n`, 0o600)
    if (pending.files.length) await removeFiles(dir, pending.files)
    return true
  })
  if (!done) {
    // WHY: if the per-session lock stays held past the wait, persist an immutable fallback clear tombstone so an earlier sleeping StopFailure cannot wake once the lock clears.
    const fallback = join(dir, `${hash}.clear.${randomBytes(6).toString('hex')}.json`)
    await writeFileAtomic(fallback, `${JSON.stringify({ cleared: true, at: iso })}\n`, 0o600)
  }
  await pruneRetries(dir, at, opts.beforeRemove)
  return done ? done.value : true
}

export async function confirmRetryWake(
  stateDir: string,
  sessionId: string,
  token: string,
  at: Date,
  opts: RetryLockWait & { beforeWrite?: () => Promise<void> } = {},
): Promise<boolean> {
  const dir = await ownedFolder(stateDir, PARTS, { create: false }).catch(() => null)
  if (!dir) return false
  const hash = hashOf(sessionId)
  const done = await underLock(dir, hash, opts.lockWait ?? LOCK_WAIT, async () => {
    const file = join(dir, `${hash}.json`)
    const raw = parseRecord(await readSmallFile(file, RECORD_MAX))
    const pending = await readPendingClears(dir, hash)
    const cur = mergeRecord(raw, pending)
    if (cur?.kind !== 'streak' || cur.token !== token || cur.wokeAt !== undefined) {
      await foldPendingClears(dir, file, raw, cur, pending.files)
      return false
    }
    await opts.beforeWrite?.()
    await writeFileAtomic(
      file,
      `${JSON.stringify({ count: cur.count, token: cur.token, at: cur.at, wokeAt: at.toISOString() })}\n`,
      0o600,
    )
    if (pending.files.length) await removeFiles(dir, pending.files)
    return true
  })
  return done?.value === true
}

const clip = (s: string, max: number) => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length <= max ? one : `${one.slice(0, max - 1)}…`
}

/** What the model reads when its session is woken to go on after a passing failure. */
export function retryMessage(error: string, text: string, count: number, zh: boolean): string {
  const why = clip(`${error}${text ? `: ${text}` : ''}`, 200)
  if (zh)
    return `sideby 无人值守：你上一个回合因为暂时性的错误中断了（${why}），没人在，sideby 让会话接着做（第 ${count} 次，最多 ${RETRY_LIMIT} 次）。先看看已经做完了什么，不要重做，从中断的地方继续完成任务。`
  return `sideby's Unattended Mode: your last turn failed for a passing reason (${why}), and nobody is here to start it again, so sideby did (retry ${count} of ${RETRY_LIMIT}). Check what is already done, do not redo it, and continue the task where it stopped.`
}

/** What the user reads in the morning when the retries ran out: kept as a Pending Decision. */
export function retryGaveUpText(error: string, text: string): string {
  const why = clip(`${error}${text ? `: ${text}` : ''}`, 300)
  const waits = Array.from({ length: RETRY_LIMIT }, (_, i) => retryDelay(i + 1) / 60_000).join(', ')
  return `The session stopped: its turn kept failing for a passing reason (${why}). sideby started it again ${RETRY_LIMIT} times (after ${waits} minutes) and then left it. Continue the session when you are back.`
}
