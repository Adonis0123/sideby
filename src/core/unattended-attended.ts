// WHY: ADR-0075. Hooks import this, so it uses only Node built-ins and leaf modules. A record is written only
// after the session's own transcript said a person typed the prompt; nothing of the prompt is kept. Reads and
// writes share its lock, so a told mark never puts back an older `at` that a prompt has just renewed.
import { type FileHandle, readdir, realpath, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import {
  countedLock,
  type DesktopPresence,
  type DesktopPresenceProbe,
  HOOK_PRESENCE_TIMEOUT_MS,
  probeDesktopPresence,
} from './desktop-presence.ts'
import { openRegularFile, ownedFolder, readSmallFile, sha256, writeFileAtomic } from './fs-safe.ts'
import { takeFileLock } from './lock.ts'
import {
  effectivePolicyState,
  effectiveUnattended,
  needsPresenceForPolicy,
  readUnattendedOverride,
  readUnattendedPolicyConfig,
  type UnattendedEffective,
  type UnattendedState,
  unattendedState,
} from './unattended-state.ts'

export const ATTENDED_MS = 30 * 60_000
export const ATTENDED_HOOK_TIMEOUT_S = 30
export const ORIGIN_WAIT_MS = 10_000
const ORIGIN_POLL_MS = 50
const ORIGIN_BACK_BYTES = 256 * 1024
const ORIGIN_READ_MAX = 32 * 1024 * 1024
const LINE_MAX = 8 * 1024 * 1024
const KEEP_EXPIRED_MS = 60 * 60_000

const PARTS = ['unattended', 'attended'] as const

export interface AttendedRecord {
  sessionId: string
  family: string
  account?: string
  cwd?: string
  at: string
  since: string
  toldAt?: string
}

export interface AttendedSession {
  sessionId: string
  family: string
  account?: string
  cwd?: string
  since: string
  until: string
}

const fileName = (sessionId: string) => `${sha256(sessionId).slice(0, 32)}.json`
const lockName = (sessionId: string) => `${sha256(sessionId).slice(0, 32)}.lock`
const LOCK = { staleMs: 15_000, beatMs: 5_000 }
const LOCK_WAIT = { timeoutMs: 5_000, pollMs: 25 }
const iso = (ms: number) => new Date(ms).toISOString()

function parse(text: string | undefined): AttendedRecord | undefined {
  if (!text) return undefined
  try {
    const v = JSON.parse(text) as Record<string, unknown>
    const str = (x: unknown) => (typeof x === 'string' && x ? x : undefined)
    const sessionId = str(v.sessionId)
    const family = str(v.family)
    const at = str(v.at)
    const since = str(v.since)
    if (!sessionId || !family || !at || !since) return undefined
    if (!Number.isFinite(Date.parse(at)) || !Number.isFinite(Date.parse(since))) return undefined
    const account = str(v.account)
    const cwd = str(v.cwd)
    const toldAt = str(v.toldAt)
    return {
      sessionId,
      family,
      ...(account ? { account } : {}),
      ...(cwd ? { cwd } : {}),
      at,
      since,
      ...(toldAt && Number.isFinite(Date.parse(toldAt)) ? { toldAt } : {}),
    }
  } catch {
    return undefined
  }
}

export const attendedEnd = (r: AttendedRecord): number => Date.parse(r.at) + ATTENDED_MS

export async function readAttended(
  stateDir: string,
  sessionId: string,
  now: Date,
  opts: { locked?: boolean } = {},
): Promise<AttendedRecord | undefined> {
  if (opts.locked === true) return undefined
  const dir = await ownedFolder(stateDir, PARTS, { create: false }).catch(() => null)
  if (!dir) return undefined
  const r = parse(await readSmallFile(join(dir, fileName(sessionId)), 8192))
  const t = now.getTime()
  return r && r.sessionId === sessionId && Date.parse(r.at) <= t && t < attendedEnd(r) ? r : undefined
}

export async function markAttended(
  stateDir: string,
  who: { sessionId: string; family: string; account?: string; cwd?: string },
  at: Date,
): Promise<AttendedRecord> {
  const dir = (await ownedFolder(stateDir, PARTS, { create: true, private: true }))!
  const file = join(dir, fileName(who.sessionId))
  const t = at.getTime()
  const release = await takeFileLock(join(dir, lockName(who.sessionId)), { ...LOCK, wait: LOCK_WAIT })
  if (!release)
    throw new Error(`the Attended Session record ${file} stayed locked; the next prompt notes it again`)
  let record: AttendedRecord
  try {
    const old = parse(await readSmallFile(file, 8192))
    if (old && old.sessionId === who.sessionId && t <= Date.parse(old.at) && t < attendedEnd(old)) return old
    const running = old && old.sessionId === who.sessionId && t < attendedEnd(old) && Date.parse(old.at) <= t
    record = {
      sessionId: who.sessionId,
      family: who.family,
      ...(who.account ? { account: who.account } : {}),
      ...(who.cwd ? { cwd: who.cwd } : {}),
      at: iso(t),
      since: running ? old.since : iso(t),
      ...(running && old.toldAt ? { toldAt: old.toldAt } : {}),
    }
    await writeFileAtomic(file, `${JSON.stringify(record)}\n`, 0o600)
  } finally {
    await release()
  }
  await pruneAttended(dir, t)
  return record
}

export async function markTold(
  stateDir: string,
  sessionId: string,
  since: string,
  now: Date,
  deps: { beforeWrite?: () => Promise<void> } = {},
): Promise<void> {
  const dir = await ownedFolder(stateDir, PARTS, { create: false }).catch(() => null)
  if (!dir) return
  const file = join(dir, fileName(sessionId))
  const release = await takeFileLock(join(dir, lockName(sessionId)), { ...LOCK, wait: LOCK_WAIT }).catch(
    () => null,
  )
  if (!release) return
  try {
    const r = parse(await readSmallFile(file, 8192))
    if (!r || r.sessionId !== sessionId || r.since !== since) return
    await deps.beforeWrite?.()
    await writeFileAtomic(file, `${JSON.stringify({ ...r, toldAt: now.toISOString() })}\n`, 0o600)
  } finally {
    await release()
  }
}

async function pruneAttended(
  dir: string,
  t: number,
  deps: { beforeRemove?: () => Promise<void> } = {},
): Promise<void> {
  const gone = (r: AttendedRecord | undefined) => !r || attendedEnd(r) + KEEP_EXPIRED_MS < t
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (!name.endsWith('.json')) continue
    const file = join(dir, name)
    if (!gone(parse(await readSmallFile(file, 8192)))) continue
    await deps.beforeRemove?.()
    const release = await takeFileLock(join(dir, `${name.slice(0, -'.json'.length)}.lock`), LOCK).catch(
      () => null,
    )
    if (!release) continue
    try {
      if (gone(parse(await readSmallFile(file, 8192)))) await rm(file, { force: true }).catch(() => {})
    } finally {
      await release()
    }
  }
}

export async function listAttended(
  stateDir: string,
  now: Date,
  opts: { prune?: boolean; locked?: boolean; beforeRemove?: () => Promise<void> } = {},
): Promise<AttendedSession[]> {
  const dir = await ownedFolder(stateDir, PARTS, { create: false }).catch(() => null)
  if (!dir) return []
  const t = now.getTime()
  const out: AttendedSession[] = []
  if (opts.locked !== true) {
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      if (!name.endsWith('.json')) continue
      const r = parse(await readSmallFile(join(dir, name), 8192))
      if (!r || name !== fileName(r.sessionId) || Date.parse(r.at) > t || attendedEnd(r) <= t) continue
      out.push({
        sessionId: r.sessionId,
        family: r.family,
        ...(r.account ? { account: r.account } : {}),
        ...(r.cwd ? { cwd: r.cwd } : {}),
        since: r.since,
        until: iso(attendedEnd(r)),
      })
    }
  }
  if (opts.prune) await pruneAttended(dir, t, opts.beforeRemove ? { beforeRemove: opts.beforeRemove } : {})
  return out.sort(
    (a, b) => Date.parse(b.until) - Date.parse(a.until) || a.sessionId.localeCompare(b.sessionId),
  )
}

export async function ownTranscript(
  transcript: string,
  sessionId: string,
  env: { HOME?: string | undefined; CLAUDE_CONFIG_DIR?: string | undefined },
): Promise<boolean> {
  const config = env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), '.claude')
  if (!isAbsolute(transcript) || !isAbsolute(config) || basename(transcript) !== `${sessionId}.jsonl`)
    return false
  const [got, want] = await Promise.all([
    realpath(dirname(dirname(transcript))).catch(() => undefined),
    realpath(join(config, 'projects')).catch(() => undefined),
  ])
  return got !== undefined && got === want
}

export interface PromptLine {
  origin: 'human' | 'other'
  at?: number
  text?: string
}

export async function promptOrigin(
  transcript: string,
  promptId: string,
  deps: { sleep?: (ms: number) => Promise<void>; clock?: () => number } = {},
): Promise<PromptLine | undefined> {
  if (!isAbsolute(transcript) || !transcript.endsWith('.jsonl') || !promptId) return undefined
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const clock = deps.clock ?? Date.now
  const start = clock()
  let offset: number | undefined
  let rest = ''
  let read = 0
  for (;;) {
    const opened = await openRegularFile(transcript)
    if (opened.ok) {
      const { handle: fh, stat: st } = opened
      try {
        if (offset === undefined) offset = await lineStart(fh, Math.max(0, st.size - ORIGIN_BACK_BYTES))
        if (st.size < offset) [offset, rest] = [0, '']
        while (offset < st.size) {
          const len = Math.min(st.size - offset, 1024 * 1024)
          const buf = Buffer.alloc(len)
          const { bytesRead } = await fh.read(buf, 0, len, offset)
          if (!bytesRead) break
          offset += bytesRead
          read += bytesRead
          const lines = (rest + buf.subarray(0, bytesRead).toString('utf8')).split('\n')
          rest = lines.pop() ?? ''
          for (const line of lines) {
            const found = originOf(line, promptId)
            if (found) return found
          }
          if (read > ORIGIN_READ_MAX || rest.length > LINE_MAX) return undefined
        }
      } finally {
        await fh.close().catch(() => {})
      }
    } else if (opened.reason === 'not-file') return undefined
    else offset ??= 0
    if (clock() - start >= ORIGIN_WAIT_MS) return undefined
    await sleep(ORIGIN_POLL_MS)
  }
}

async function lineStart(fh: FileHandle, at: number): Promise<number> {
  const stop = Math.max(0, at - LINE_MAX)
  let end = at
  while (end > stop) {
    const len = Math.min(end - stop, 64 * 1024)
    const buf = Buffer.alloc(len)
    const { bytesRead } = await fh.read(buf, 0, len, end - len)
    if (bytesRead < len) return at
    const nl = buf.lastIndexOf(0x0a)
    if (nl >= 0) return end - len + nl + 1
    end -= len
  }
  return stop === 0 ? 0 : at
}

function originOf(line: string, promptId: string): PromptLine | undefined {
  if (!line.includes(promptId) || !line.includes('"origin"')) return undefined
  try {
    const r = JSON.parse(line) as {
      type?: unknown
      promptId?: unknown
      origin?: { kind?: unknown } | null
      timestamp?: unknown
      message?: { content?: unknown } | null
    }
    if (r.type !== 'user' || r.promptId !== promptId || !r.origin || typeof r.origin !== 'object')
      return undefined
    const at = typeof r.timestamp === 'string' ? Date.parse(r.timestamp) : Number.NaN
    const text = textOf(r.message?.content)
    return {
      origin: r.origin.kind === 'human' ? 'human' : 'other',
      ...(Number.isFinite(at) ? { at } : {}),
      ...(text !== undefined ? { text } : {}),
    }
  } catch {
    return undefined
  }
}

function textOf(content: unknown): string | undefined {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return undefined
  const parts: string[] = []
  for (const b of content as { type?: unknown; text?: unknown }[])
    if (b && b.type === 'text' && typeof b.text === 'string') parts.push(b.text)
  return parts.join('\n')
}

export async function sessionUnattended(opts: {
  stateDir: string
  configFile: string
  session: boolean
  sessionId?: string
  now: Date
  env?: Record<string, string | undefined>
  probeDesktop?: DesktopPresenceProbe
}): Promise<{
  on: boolean
  state: UnattendedState
  effective: UnattendedEffective
  presence: DesktopPresence
  attended?: AttendedRecord
}> {
  const { schedule, askWhileHere, whenAway } = await readUnattendedPolicyConfig(opts.configFile)
  const override = await readUnattendedOverride(opts.stateDir)
  const policy = unattendedState({ schedule, override, now: opts.now, session: opts.session })
  const rawAttended = opts.sessionId ? await readAttended(opts.stateDir, opts.sessionId, opts.now) : undefined
  const needPresence =
    needsPresenceForPolicy(policy, askWhileHere, whenAway, opts.session) ||
    (rawAttended !== undefined && (policy.on || whenAway))
  const probe = opts.probeDesktop ?? probeDesktopPresence
  const presence: DesktopPresence = needPresence
    ? await probe({
        env: opts.env ?? process.env,
        now: opts.now,
        timeoutMs: HOOK_PRESENCE_TIMEOUT_MS,
      }).catch(() => ({
        state: 'unknown' as const,
        reason: 'probe-failed' as const,
        source: 'none' as const,
        checkedAt: opts.now.toISOString(),
      }))
    : { state: 'unknown', reason: 'not-local', source: 'none', checkedAt: opts.now.toISOString() }
  const eff = effectiveUnattended({
    policy,
    override,
    askWhileHere,
    whenAway,
    presence,
    session: opts.session,
  })
  const attended = countedLock(presence) ? undefined : rawAttended
  const state = effectivePolicyState(policy, eff)
  return {
    on: !eff.askNormally && !attended,
    state,
    effective: eff,
    presence,
    ...(attended ? { attended } : {}),
  }
}
