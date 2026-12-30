// Progress Reminders' state (spec §3.42, ADR-0076): the config value the hook reads by hand, the two records each
// Claude session keeps under `<state>/progress/sessions/`, and whether a `Stop` ends a reminder's turn. A leaf module
// (Node built-ins and leaf modules only): `progress-hook` and `handoff-hook` import it.
//
// Every level of the folder must be a real folder of the user that nobody else can write to (`ownedFolder`). The
// records hold hashes, times and a random id only: never a command, a task's description, a reply or a prompt.
import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { ownedFolder, readSmallFile, sha256, writeFileAtomic } from './fs-safe.ts'
import { takeFileLock } from './lock.ts'

export const PROGRESS_ENV = 'SIDEBY_PROGRESS_EVERY'
export const PROGRESS_MIN = 1
export const PROGRESS_MAX = 240
export const PROGRESS_DEFAULT = 30
export const PROGRESS_CHOICES: readonly number[] = [5, 10, 15, 30, 60]
export const PROGRESS_STOP_TIMEOUT_S = 18_000
export const PROGRESS_PROMPT_TIMEOUT_S = 10

const PARTS = ['progress', 'sessions'] as const
const KEEP_MS = 24 * 3600_000
const RECORD_MAX = 4096

export const validEvery = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= PROGRESS_MIN && v <= PROGRESS_MAX

const fromEnv = (env: Record<string, string | undefined>): number | undefined => {
  const raw = env[PROGRESS_ENV]
  const n = raw === undefined || raw === '' ? Number.NaN : Number(raw)
  return validEvery(n) ? n : undefined
}

export async function readProgressEvery(
  configFile: string,
  env: Record<string, string | undefined>,
): Promise<number | undefined> {
  let text: string
  try {
    text = await readFile(configFile, 'utf8')
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : fromEnv(env)
  }
  if (text.length > 4 * 1024 * 1024) return fromEnv(env)
  let config: unknown
  try {
    config = JSON.parse(text)
  } catch {
    return fromEnv(env)
  }
  const section =
    config && typeof config === 'object' ? (config as { progress?: unknown }).progress : undefined
  const every = section && typeof section === 'object' ? (section as { every?: unknown }).every : undefined
  return validEvery(every) ? every : undefined
}

export const hashOf = (s: string): string => sha256(s).slice(0, 32)

export interface WatchRecord {
  id: string
  since: string
  at: string
  wokeAt?: string
}

export interface PromptRecord {
  at: string
  prompt: string
  reminder: boolean
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const isTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v))

function parseJson(text: string | undefined): Record<string, unknown> | undefined {
  if (!text) return undefined
  try {
    const v = JSON.parse(text) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

function parseWatch(text: string | undefined): WatchRecord | undefined {
  const v = parseJson(text)
  const id = str(v?.id)
  if (!v || !id || !isTime(v.since) || !isTime(v.at)) return undefined
  return { id, since: v.since, at: v.at, ...(isTime(v.wokeAt) ? { wokeAt: v.wokeAt } : {}) }
}

function parsePrompt(text: string | undefined): PromptRecord | undefined {
  const v = parseJson(text)
  const prompt = str(v?.prompt)
  if (!v || !prompt || !isTime(v.at)) return undefined
  return { at: v.at, prompt, reminder: v.reminder === true }
}

const watchName = (sessionId: string) => `${hashOf(sessionId)}.json`
const promptName = (sessionId: string) => `${hashOf(sessionId)}.prompt.json`
const LOCK = { staleMs: 15_000, beatMs: 5_000 }
// WHY: under the 10 s Claude Code gives the `UserPromptSubmit` entry.
const LOCK_WAIT = { timeoutMs: 8_000, pollMs: 25 }

export interface LockWait {
  lockWait?: { timeoutMs: number; pollMs: number }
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

async function folder(stateDir: string, create: boolean): Promise<string | null> {
  if (!create) return ownedFolder(stateDir, PARTS, { create: false }).catch(() => null)
  return ownedFolder(stateDir, PARTS, { create: true, private: true })
}

export async function readWatch(stateDir: string, sessionId: string): Promise<WatchRecord | undefined> {
  const dir = await folder(stateDir, false)
  return dir ? parseWatch(await readSmallFile(join(dir, watchName(sessionId)), RECORD_MAX)) : undefined
}

export async function writeWatch(
  stateDir: string,
  sessionId: string,
  record: WatchRecord,
  opts: LockWait = {},
): Promise<boolean> {
  const dir = (await folder(stateDir, true))!
  const done = await underLock(dir, hashOf(sessionId), opts.lockWait ?? LOCK_WAIT, async () => {
    const file = join(dir, watchName(sessionId))
    const old = parseWatch(await readSmallFile(file, RECORD_MAX))
    const t = Date.parse(record.at)
    if (old && (old.id === record.id ? Date.parse(old.at) > t : Date.parse(old.at) >= t)) return false
    await writeFileAtomic(file, `${JSON.stringify(record)}\n`, 0o600)
    return true
  })
  return done?.value === true
}

// WHY: by id, not time: the next prompt's record can be written before the watch of this `Stop` starts.
export function newerPrompt(p: PromptRecord | undefined, own: string | undefined, stopAt: number): boolean {
  return Boolean(p && (own ? p.prompt !== own : Date.parse(p.at) > stopAt))
}

export async function markWatchWoken(
  stateDir: string,
  sessionId: string,
  id: string,
  at: Date,
  deps: { beforeWrite?: () => Promise<void>; turn?: { prompt?: string; stopAt: number } } = {},
): Promise<boolean> {
  const dir = await folder(stateDir, false)
  if (!dir) return false
  const done = await underLock(dir, hashOf(sessionId), LOCK_WAIT, async () => {
    const file = join(dir, watchName(sessionId))
    const fresh = parseWatch(await readSmallFile(file, RECORD_MAX))
    if (fresh?.id !== id) return false
    if (deps.turn) {
      const p = parsePrompt(await readSmallFile(join(dir, promptName(sessionId)), RECORD_MAX))
      if (newerPrompt(p, deps.turn.prompt, deps.turn.stopAt)) return false
    }
    await deps.beforeWrite?.()
    await writeFileAtomic(file, `${JSON.stringify({ ...fresh, wokeAt: at.toISOString() })}\n`, 0o600)
    return true
  })
  return done?.value === true
}

export async function readPromptRecord(
  stateDir: string,
  sessionId: string,
): Promise<PromptRecord | undefined> {
  const dir = await folder(stateDir, false)
  return dir ? parsePrompt(await readSmallFile(join(dir, promptName(sessionId)), RECORD_MAX)) : undefined
}

export async function writePromptRecord(
  stateDir: string,
  sessionId: string,
  record: PromptRecord,
  now: Date,
  opts: LockWait & { beforeRemove?: (name: string) => Promise<void> } = {},
): Promise<boolean> {
  const dir = (await folder(stateDir, true))!
  const done = await underLock(dir, hashOf(sessionId), opts.lockWait ?? LOCK_WAIT, async () => {
    const file = join(dir, promptName(sessionId))
    const old = parsePrompt(await readSmallFile(file, RECORD_MAX))
    const t = Date.parse(record.at)
    if (old && (old.prompt === record.prompt ? Date.parse(old.at) > t : Date.parse(old.at) >= t)) return false
    await writeFileAtomic(file, `${JSON.stringify(record)}\n`, 0o600)
    return true
  })
  await pruneRecords(dir, now, opts.beforeRemove)
  return done?.value === true
}

async function pruneRecords(
  dir: string,
  now: Date,
  beforeRemove?: (name: string) => Promise<void>,
): Promise<void> {
  const old = async (file: string) => {
    const st = await stat(file).catch(() => null)
    return Boolean(st && now.getTime() - st.mtimeMs > KEEP_MS)
  }
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const hash = /^([0-9a-f]{32})\.(?:prompt\.)?json$/.exec(name)?.[1]
    if (!hash) continue
    const file = join(dir, name)
    if (!(await old(file))) continue
    await beforeRemove?.(name)
    await underLock(dir, hash, null, async () => {
      if (await old(file)) await rm(file, { force: true }).catch(() => {})
    })
  }
}

export async function progressReminderTurn(
  stateDir: string,
  sessionId: string | undefined,
  promptId: string | undefined,
): Promise<boolean> {
  if (!sessionId || !promptId) return false
  try {
    const r = await readPromptRecord(stateDir, sessionId)
    return Boolean(r?.reminder && r.prompt === hashOf(promptId))
  } catch {
    return false
  }
}
