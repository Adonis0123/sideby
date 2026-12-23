// WHY: ADR-0130. When the user last looked at each Session's reply, shared by the Panel, the CLI and the Orca plugin:
// `<state>/sessions/seen.json` (folder 700, file 600). Session ids and times only, never any text.
import { join } from 'node:path'
import { ownedFolder, readRegularFile, writeFileAtomic } from './fs-safe.ts'
import { takeFileLock } from './lock.ts'

/** WHY: a reply older than this is not called new, so a first listing does not call every open Session unread. */
export const UNREAD_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
// WHY: KEPT_MAX marks of KEY_MAX characters always fit in FILE_MAX bytes, so what is written can be read back.
const FILE_MAX = 8 * 1024 * 1024
const KEPT_MAX = 5_000
const KEY_MAX = 400
const PARTS = ['sessions'] as const

export interface SeenTarget {
  account: string
  sessionId: string
  /** WHY: the time of the reply that was on screen, so a newer one stays unread. */
  at: string
}

type Seen = Map<string, number>
const keyOf = (s: { account: string; sessionId: string }) => `${s.account} ${s.sessionId}`

/** WHY: a writer must tell a missing file from one it cannot read, or it would replace every mark with its own. */
async function loadSeen(stateDir: string): Promise<Seen> {
  const out: Seen = new Map()
  const dir = await ownedFolder(stateDir, PARTS, { create: false })
  if (!dir) return out
  const file = join(dir, 'seen.json')
  const read = await readRegularFile(file, { maxBytes: FILE_MAX, encoding: 'utf8' })
  if (!read.ok) {
    if (read.reason === 'missing') return out
    throw new Error(`could not read ${file} (${read.code ?? read.reason}); move it away to start over`)
  }
  let seen: unknown
  try {
    seen = (JSON.parse(read.data) as { seen?: unknown } | null)?.seen
  } catch {
    seen = undefined
  }
  const bad = () => new Error(`${file} is not a list of read marks; move it away to start over`)
  if (!seen || typeof seen !== 'object' || Array.isArray(seen)) throw bad()
  for (const [k, v] of Object.entries(seen)) {
    const at = typeof v === 'string' ? Date.parse(v) : Number.NaN
    if (!Number.isFinite(at)) throw bad()
    out.set(k, at)
  }
  return out
}

export const readSeen = (stateDir: string): Promise<Seen> => loadSeen(stateDir).catch(() => new Map())

export const isUnread = (seen: Seen, s: { account: string; sessionId: string }, at: number): boolean =>
  at > (seen.get(keyOf(s)) ?? 0)

/** ADR-0130: `undo` makes a reply new again, unless a newer one was marked since. Never touches a Pending Decision. */
export async function markSeen(
  stateDir: string,
  targets: readonly SeenTarget[],
  opts: { undo?: boolean; now?: number } = {},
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
      const had = seen.get(key) ?? 0
      if (opts.undo && had !== at) continue
      // WHY: set again at the end, so the cap below drops what was marked longest ago, never this user's last marks.
      seen.delete(key)
      if (!opts.undo) seen.set(key, Math.max(at, had))
    }
    const oldest = (opts.now ?? Date.now()) - UNREAD_MAX_AGE_MS
    const kept = [...seen]
      .filter(([, at]) => at > oldest)
      .slice(-KEPT_MAX)
      .map(([k, at]) => [k, new Date(at).toISOString()])
    await writeFileAtomic(file, `${JSON.stringify({ schemaVersion: 1, seen: Object.fromEntries(kept) })}\n`)
  } finally {
    await release()
  }
}
