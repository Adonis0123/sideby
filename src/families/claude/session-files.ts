// Claude Code's own session files (spec §3.32), read one way wherever sideby needs them: the per-process record
// `<dir>/sessions/<pid>.json` that Live Sessions lists and Messages delivers through, and the tail of a session
// transcript (title, permission mode, read receipts). Tried with Claude Code 2.1.304 on 2026-10-20.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openRegularFile, openRegularFileUnder, type RegularFileFailReason } from '../../core/fs-safe.ts'
import { type ProcessInfo, parseLstart, sameStart } from '../../core/live-sessions-procs.ts'

/** A session record as Claude Code writes it; callers pick only the fields they need. */
export type SessionRecord = Record<string, unknown>

/** Where Claude Code keeps the record of the session process `pid` runs. */
export const sessionRecordPath = (accountDir: string, pid: number): string =>
  join(accountDir, 'sessions', `${pid}.json`)

/** The record at `file`, or null when it cannot be read or is not a JSON object. */
export async function readSessionRecord(file: string): Promise<SessionRecord | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as SessionRecord) : null
  } catch {
    return null
  }
}

/** When the record's process started (`procStart`, UTC, in ms), or NaN when it does not say. */
export const recordStart = (rec: SessionRecord): number =>
  parseLstart(typeof rec.procStart === 'string' ? rec.procStart : '')

/**
 * Whether `proc` is the process that wrote the record: the pid may have been reused since, so the record's start
 * time must be readable and match. Without one the record cannot be tied to the process.
 */
export function recordRunsOn(rec: SessionRecord, proc: ProcessInfo | undefined): proc is ProcessInfo {
  const started = recordStart(rec)
  return proc !== undefined && !Number.isNaN(started) && sameStart(proc, started)
}

/** How far back from the end of a transcript sideby looks; Claude Code repeats what it needs as it goes. */
export const TAIL_BYTES = 256 * 1024

const needleBufs = new Map<string, Buffer>()
function needleBuffer(needle: string): Buffer {
  let b = needleBufs.get(needle)
  if (!b) {
    b = Buffer.from(needle, 'utf8')
    if (needleBufs.size < 32) needleBufs.set(needle, b)
  }
  return b
}

/**
 * The lines of the last `TAIL_BYTES` of a file that contain `needle`. The first line is dropped only when the window
 * cuts it, which the byte just before the window tells (anything but a newline).
 */
export async function tailLinesWith(
  file: string,
  needle: string,
  opts?: { safeRoot?: string; onOpenFail?: (reason: RegularFileFailReason) => void },
): Promise<string[]> {
  if (needle.includes('\n')) return []
  // WHY: delegate to fs-safe no-follow/non-blocking openers so receipt checks never follow symlinks or hang on FIFOs (ADR-0088).
  const opened = opts?.safeRoot
    ? await openRegularFileUnder(opts.safeRoot, file)
    : await openRegularFile(file)
  if (!opened.ok) {
    opts?.onOpenFail?.(opened.reason)
    return []
  }
  const { handle: fh, stat: st } = opened
  try {
    if (st.size === 0) return needle === '' ? [''] : []
    const len = Math.min(st.size, TAIL_BYTES)
    const cut = len < st.size ? 1 : 0
    const buf = Buffer.allocUnsafe(len + cut)
    const { bytesRead } = await fh.read(buf, 0, len + cut, st.size - len - cut)
    if (bytesRead <= cut) return []
    const data = bytesRead === buf.length ? buf : buf.subarray(0, bytesRead)
    let start = cut
    if (cut && data[0] !== 0x0a) {
      const firstNl = data.indexOf(0x0a, cut)
      if (firstNl === -1) return []
      start = firstNl + 1
    }
    if (!needle) return data.subarray(start).toString('utf8').split('\n')
    // WHY: search raw UTF-8 bytes in C++ before decoding so non-matching 256 KB tails allocate zero strings.
    const nb = needleBuffer(needle)
    let hit = data.indexOf(nb, start)
    if (hit === -1) return []
    const out: string[] = []
    while (hit !== -1) {
      const prevNl = hit > start ? data.lastIndexOf(0x0a, hit - 1) : -1
      const lineStart = prevNl >= start ? prevNl + 1 : start
      const nextNl = data.indexOf(0x0a, hit + nb.length)
      const lineEnd = nextNl === -1 ? data.length : nextNl
      out.push(data.subarray(lineStart, lineEnd).toString('utf8'))
      if (lineEnd >= data.length) break
      hit = data.indexOf(nb, lineEnd + 1)
    }
    return out
  } finally {
    await fh.close()
  }
}
