// WHY: ADR-0133. When each Session was closed, shared by the Panel, the CLI and the Orca plugin:
// `<state>/sessions/closed.json` (folder 700, file 600). Accounts, session ids, Orca chat ids and times, never any text.
import { join } from 'node:path'
import { ownedFolder, readRegularFile, writeFileAtomic } from './fs-safe.ts'
import type { LiveSessionsResult } from './live-sessions.ts'
import { takeFileLock } from './lock.ts'

const KEEP_MS = 30 * 24 * 60 * 60 * 1000
const KEPT_MAX = 5_000
const KEY_MAX = 400
const FILE_MAX = 8 * 1024 * 1024
/** WHY: a Session still running is written again at most this often, so a 15 s poll does not write every time. */
const TOUCH_MS = 60_000
/** WHY: seen this recently, it closed just now; longer ago nobody was looking, so the last time it was seen is closer. */
const WATCHED_MS = 2 * TOUCH_MS
const PARTS = ['sessions'] as const

export interface SessionMark {
  at: number
  chat?: string
  /** WHY: Orca ended the program and keeps the chat open; only a listing that knows the open chats can say so. */
  asleep?: boolean
  /** WHY: when the listing that found it closed began. `at` can be earlier, and a late older listing must not reopen it. */
  by?: number
  /** WHY: `by` moves on with later listings, for 2 minutes from this first one, so a poll does not write for ever. */
  first?: number
}

export interface ClosedSessions {
  open: Map<string, SessionMark>
  closed: Map<string, SessionMark>
}

const iso = (ms: number | undefined) => (ms === undefined ? undefined : new Date(ms).toISOString())

export type Listing = Pick<LiveSessionsResult, 'sessions' | 'read'>

export const closedKey = (s: { account: string; sessionId: string }): string => `${s.account} ${s.sessionId}`

function marksOf(raw: unknown): Map<string, SessionMark> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('not a list of sessions')
  const out = new Map<string, SessionMark>()
  for (const [key, v] of Object.entries(raw)) {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
    const time = (x: unknown) => (typeof x === 'string' ? Date.parse(x) : Number.NaN)
    const [at, by, first] = [time(o.at), time(o.by), time(o.first)]
    if (!Number.isFinite(at)) continue
    out.set(key, {
      at,
      ...(Number.isFinite(by) ? { by } : {}),
      ...(Number.isFinite(first) ? { first } : {}),
      ...(typeof o.chat === 'string' ? { chat: o.chat } : {}),
      ...(o.asleep === true ? { asleep: true } : {}),
    })
  }
  return out
}

/** WHY: throws on a file it cannot read, or a writer would replace every closing time with its own few. */
async function loadClosed(stateDir: string): Promise<ClosedSessions> {
  const none = { open: new Map(), closed: new Map() }
  const dir = await ownedFolder(stateDir, PARTS, { create: false })
  if (!dir) return none
  const file = join(dir, 'closed.json')
  const read = await readRegularFile(file, { maxBytes: FILE_MAX, encoding: 'utf8' })
  if (!read.ok) {
    if (read.reason === 'missing') return none
    throw new Error(`could not read ${file} (${read.code ?? read.reason}); move it away to start over`)
  }
  try {
    const o = JSON.parse(read.data) as { open?: unknown; closed?: unknown }
    return { open: marksOf(o.open), closed: marksOf(o.closed) }
  } catch {
    throw new Error(`${file} is not a list of closed sessions; move it away to start over`)
  }
}

export async function readClosed(stateDir: string): Promise<ClosedSessions & { problem?: string }> {
  try {
    const kept = await loadClosed(stateDir)
    for (const [k, m] of kept.closed) if (Date.now() - m.at > KEEP_MS) kept.closed.delete(k)
    return kept
  } catch (err) {
    return { open: new Map(), closed: new Map(), problem: (err as Error).message }
  }
}

const known = new Map<string, ClosedSessions>()

/**
 * ADR-0133: what is kept, with this listing applied, for the one who asks now. It is remembered in this process, since
 * a read-only Panel writes nothing and a write can fail: a closing time once shown stays the same.
 */
export async function closedAsOf(
  stateDir: string,
  listed: Listing | undefined,
  startedAt: number,
  chats?: ReadonlySet<string>,
): Promise<ClosedSessions & { problem?: string }> {
  const now = Date.now()
  const kept = await readClosed(stateDir)
  const told = (m: SessionMark | undefined) => (m ? (m.by ?? m.at) : 0)
  const mine = known.get(stateDir)
  for (const side of ['open', 'closed'] as const)
    for (const [key, m] of mine?.[side] ?? []) {
      if (now - m.at > KEEP_MS || told(m) <= Math.max(told(kept.open.get(key)), told(kept.closed.get(key))))
        continue
      kept.open.delete(key)
      kept.closed.delete(key)
      kept[side].set(key, { ...m })
    }
  if (listed) applyListing(kept, listed, startedAt, now, chats)
  known.set(stateDir, { open: kept.open, closed: kept.closed })
  return kept
}

/** ADR-0133: Orca's word that the chat is open counts for as long as the plugin keeps repeating it. */
export const sleeps = (m: SessionMark, now: number): boolean => Boolean(m.asleep) && now - m.at <= WATCHED_MS

/**
 * ADR-0133: applies one listing that began at `startedAt`; returns whether anything is to be written. A Session is
 * closed only when its Account was read without a problem (`listed.read`) and it is not there. A listing that began
 * before the one that last said something about a Session changes nothing about it. `chats`: the Orca chats that are
 * open, when the caller knows them.
 */
export function applyListing(
  kept: ClosedSessions,
  listed: Listing,
  startedAt: number,
  now: number,
  chats?: ReadonlySet<string>,
): boolean {
  let changed = false
  const running = new Set(listed.sessions.map(closedKey))
  for (const s of listed.sessions) {
    const key = closedKey(s)
    if (s.guessed || key.length > KEY_MAX || /[\p{Cc}\p{Cs}]/u.test(key)) continue
    const gone = kept.closed.get(key)
    if (gone && (gone.by ?? gone.at) > startedAt) continue
    if (gone) changed = kept.closed.delete(key)
    const had = kept.open.get(key)
    const chat = s.orcaSessionId ?? had?.chat ?? gone?.chat
    if (had && (had.at > startedAt || (startedAt - had.at < TOUCH_MS && had.chat === chat && !had.asleep)))
      continue
    kept.open.set(key, { at: startedAt, ...(chat ? { chat } : {}) })
    changed = true
  }
  const read = new Set(listed.read ?? [])
  for (const [key, had] of kept.open) {
    if (running.has(key) || had.at >= startedAt) continue
    if (had.chat && chats?.has(had.chat)) {
      if (had.asleep && startedAt - had.at < TOUCH_MS) continue
      kept.open.set(key, { at: startedAt, chat: had.chat, asleep: true })
      changed = true
      continue
    }
    if (!chats && sleeps(had, startedAt)) continue
    if (!read.has(key.slice(0, key.indexOf(' ')))) {
      if (now - had.at > KEEP_MS) changed = kept.open.delete(key)
      continue
    }
    kept.open.delete(key)
    kept.closed.set(key, {
      at: startedAt - had.at <= WATCHED_MS ? startedAt : had.at,
      by: startedAt,
      ...(had.chat ? { chat: had.chat } : {}),
    })
    changed = true
  }
  for (const [key, m] of kept.closed) {
    // WHY: said again while an older listing could still be on its way, so that one is known to be older.
    if (
      startedAt - (m.first ?? m.by ?? m.at) <= WATCHED_MS &&
      startedAt > (m.by ?? m.at) &&
      !running.has(key) &&
      read.has(key.slice(0, key.indexOf(' ')))
    ) {
      m.first ??= m.by ?? m.at
      m.by = startedAt
      changed = true
    }
    if (now - m.at > KEEP_MS) changed = kept.closed.delete(key)
    else if (m.chat && chats?.has(m.chat) && (m.by ?? m.at) <= startedAt) {
      kept.closed.delete(key)
      kept.open.set(key, { at: startedAt, chat: m.chat, asleep: true })
      changed = true
    }
  }
  return changed
}

/** ADR-0133: keeps what a listing shows. Never throws: a listing is right without it, and the next one tries again. */
export async function recordListing(
  stateDir: string,
  listed: Listing,
  startedAt: number,
  chats?: ReadonlySet<string>,
): Promise<void> {
  try {
    if (!applyListing(await loadClosed(stateDir), listed, startedAt, Date.now(), chats)) return
    const dir = await ownedFolder(stateDir, PARTS, { create: true, private: true })
    if (!dir) return
    const file = join(dir, 'closed.json')
    const release = await takeFileLock(`${file}.lock`, {
      staleMs: 10_000,
      beatMs: 2_000,
      wait: { timeoutMs: 1_000, pollMs: 25 },
    })
    if (!release) return
    try {
      const kept = await loadClosed(stateDir)
      if (!applyListing(kept, listed, startedAt, Date.now(), chats)) return
      const text = (marks: Map<string, SessionMark>) =>
        Object.fromEntries(
          [...marks]
            .sort((a, b) => a[1].at - b[1].at)
            .slice(-KEPT_MAX)
            .map(([key, m]) => [key, { ...m, at: iso(m.at), by: iso(m.by), first: iso(m.first) }]),
        )
      await writeFileAtomic(
        file,
        `${JSON.stringify({ schemaVersion: 1, open: text(kept.open), closed: text(kept.closed) })}\n`,
      )
    } finally {
      await release()
    }
  } catch {}
}
