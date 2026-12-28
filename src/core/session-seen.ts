// WHY: ADR-0130. When the user last looked at each Session's reply, shared by the Panel, the CLI and the Orca plugin:
// `<state>/sessions/seen.json` (folder 700, file 600). Session ids and times only, never any text.
import { join } from 'node:path'
import { ownedFolder, readRegularFile, writeFileAtomic } from './fs-safe.ts'
import { takeFileLock } from './lock.ts'

/** WHY: a reply older than this is not called new, so a first listing does not call every open Session unread. */
export const UNREAD_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
// WHY: KEPT_MAX marks of KEY_MAX characters always fit in FILE_MAX bytes, so what is written can be read back.
const FILE_MAX = 16 * 1024 * 1024
const KEPT_MAX = 5_000
const KEY_MAX = 400
const PARTS = ['sessions'] as const

export interface SeenTarget {
  account: string
  sessionId: string
  /** WHY: the time of the reply that was on screen, so a newer one stays unread. */
  at: string
}

type Times = Map<string, number>
/** `again`: what the user marked as new again. WHY: ADR-0159, only that stands against Orca having it as read. */
export interface Seen {
  read: Times
  again: Times
}
const noMarks = (): Seen => ({ read: new Map(), again: new Map() })
const keyOf = (s: { account: string; sessionId: string }) => `${s.account} ${s.sessionId}`

/** WHY: a writer must tell a missing file from one it cannot read, or it would replace every mark with its own. */
async function loadSeen(stateDir: string): Promise<Seen> {
  const out = noMarks()
  const dir = await ownedFolder(stateDir, PARTS, { create: false })
  if (!dir) return out
  const file = join(dir, 'seen.json')
  const read = await readRegularFile(file, { maxBytes: FILE_MAX, encoding: 'utf8' })
  if (!read.ok) {
    if (read.reason === 'missing') return out
    throw new Error(`could not read ${file} (${read.code ?? read.reason}); move it away to start over`)
  }
  let kept: { seen?: unknown; again?: unknown } | null = null
  try {
    kept = JSON.parse(read.data)
  } catch {}
  const seen = kept?.seen
  const bad = () => new Error(`${file} is not a list of read marks; move it away to start over`)
  if (!seen || typeof seen !== 'object' || Array.isArray(seen)) throw bad()
  const again = kept?.again ?? {}
  if (typeof again !== 'object' || Array.isArray(again)) throw bad()
  for (const [to, from] of [
    [out.read, seen],
    [out.again, again],
  ] as const)
    for (const [k, v] of Object.entries(from)) {
      const at = typeof v === 'string' ? Date.parse(v) : Number.NaN
      if (!Number.isFinite(at)) throw bad()
      to.set(k, at)
    }
  return out
}

export const readSeen = (stateDir: string): Promise<Seen> => loadSeen(stateDir).catch(noMarks)

export const isUnread = (seen: Seen, s: { account: string; sessionId: string }, at: number): boolean =>
  at > (seen.read.get(keyOf(s)) ?? 0)

export const isNewAgain = (seen: Seen, s: { account: string; sessionId: string }, at: number): boolean =>
  seen.again.get(keyOf(s)) === at

/**
 * ADR-0130: `undo` makes a reply new again, unless a newer one was marked since. Never touches a Pending Decision.
 * `fromOrca` (ADR-0159): not what the user did here, so it never undoes a reply the user made new again.
 */
export async function markSeen(
  stateDir: string,
  targets: readonly SeenTarget[],
  opts: { undo?: boolean; fromOrca?: boolean; now?: number } = {},
): Promise<void> {
  if (!targets.length) return
  if (
    targets.some(
      (t) =>
        keyOf(t).length > KEY_MAX || /[\p{Cc}\p{Cs}]/u.test(keyOf(t)) || !Number.isFinite(Date.parse(t.at)),
    )
  )
    throw new Error('a session to mark has no usable id or time; refresh the list and try again')
  if (targets.length > KEPT_MAX) throw new Error(`at most ${KEPT_MAX} replies can be marked at once`)
  const dir = await ownedFolder(stateDir, PARTS, { create: true, private: true })
  if (!dir) throw new Error(`could not use ${join(stateDir, ...PARTS)}; check that it is your own folder`)
  const file = join(dir, 'seen.json')
  const release = await takeFileLock(`${file}.lock`, {
    staleMs: 10_000,
    beatMs: 2_000,
    wait: { timeoutMs: 3_000, pollMs: 25 },
  })
  if (!release) throw new Error('another sideby is saving this now; try again')
  try {
    const seen = await loadSeen(stateDir)
    for (const t of targets) {
      const [key, at] = [keyOf(t), Date.parse(t.at)]
      const had = seen.read.get(key) ?? 0
      const again = seen.again.get(key) ?? 0
      if (opts.undo && (had > at || again > at)) continue
      if (opts.fromOrca && again >= at) continue
      // WHY: set again at the end, so the cap below drops what was marked longest ago, never this user's last marks.
      if (!opts.undo || had === at) seen.read.delete(key)
      if (opts.undo || again <= at) seen.again.delete(key)
      if (opts.undo) seen.again.set(key, at)
      else seen.read.set(key, Math.max(at, had))
    }
    const oldest = (opts.now ?? Date.now()) - UNREAD_MAX_AGE_MS
    const kept = (times: Times) =>
      Object.fromEntries(
        [...times]
          .filter(([, at]) => at > oldest)
          .slice(-KEPT_MAX)
          .map(([k, at]) => [k, new Date(at).toISOString()]),
      )
    const again = kept(seen.again)
    const text = JSON.stringify({
      schemaVersion: 1,
      seen: kept(seen.read),
      ...(Object.keys(again).length ? { again } : {}),
    })
    await writeFileAtomic(file, `${text}\n`)
  } finally {
    await release()
  }
}
