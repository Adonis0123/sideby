// ADR-0083: one lock is held across counting, ranking and writing, so picks at the same moment do not all land on
// one Account.
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomic } from './fs-safe.ts'
import { type PickRecord, pickRecordFresh } from './handoff.ts'
import { type ReleaseLock, takeFileLock } from './lock.ts'

const DIR = 'picks'
const FILE = 'records.json'
const LOCK = { staleMs: 10_000, beatMs: 2_000, maxMs: 60_000 }
const WAIT_MS = 5_000

const isRecord = (r: unknown): r is PickRecord =>
  typeof r === 'object' &&
  r !== null &&
  typeof (r as PickRecord).ref === 'string' &&
  typeof (r as PickRecord).at === 'string' &&
  Number.isFinite((r as PickRecord).liveAtPick)

export async function readPickRecords(stateDir: string, now: Date): Promise<PickRecord[]> {
  let list: unknown
  try {
    list = JSON.parse(await readFile(join(stateDir, DIR, FILE), 'utf8'))
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  return list.filter(isRecord).filter((r) => pickRecordFresh(r.at, now))
}

async function takePickLock(stateDir: string, waitMs = WAIT_MS): Promise<ReleaseLock | null> {
  const dir = join(stateDir, DIR)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  return takeFileLock(join(dir, 'pick.lock'), { ...LOCK, wait: { timeoutMs: waitMs, pollMs: 50 } })
}

export interface PickStart {
  ref: string
  liveAtPick: number
  keep?: readonly PickRecord[]
}

export async function withPickRecords<T>(
  stateDir: string,
  clock: () => Date,
  record: boolean,
  rank: (picks: readonly PickRecord[], now: Date) => Promise<T>,
  started: (result: T, picks: readonly PickRecord[], now: Date) => PickStart | null,
  written?: (rec: PickRecord) => void,
  opts: { waitMs?: number } = {},
): Promise<T> {
  const release = record ? await takePickLock(stateDir, opts.waitMs).catch(() => null) : null
  try {
    // WHY: read once the lock is held, or a pick that waited would miss the record before it. Without the lock
    // nothing is written: an older list would replace a record written meanwhile.
    const now = clock()
    const picks = await readPickRecords(stateDir, now)
    const result = await rank(picks, now)
    const start = release ? started(result, picks, now) : null
    if (start) {
      const rec = { ref: start.ref, at: now.toISOString(), liveAtPick: start.liveAtPick }
      const next = [...(start.keep ?? picks), rec]
      if (await writeFileAtomic(join(stateDir, DIR, FILE), `${JSON.stringify(next)}\n`).catch(() => false))
        written?.(rec)
    }
    return result
  } finally {
    await release?.()
  }
}

export async function dropPickRecord(stateDir: string, rec: PickRecord): Promise<void> {
  const release = await takePickLock(stateDir).catch(() => null)
  if (!release) return
  try {
    const picks = await readPickRecords(stateDir, new Date())
    const next = picks.filter((r) => !(r.ref === rec.ref && r.at === rec.at))
    if (next.length !== picks.length)
      await writeFileAtomic(join(stateDir, DIR, FILE), `${JSON.stringify(next)}\n`).catch(() => false)
  } finally {
    await release()
  }
}
