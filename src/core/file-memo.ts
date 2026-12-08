// Remembers what a reader parsed out of a file until the file changes. Usage readers scan many session logs on
// every Panel refresh; most of them are untouched since the last scan, so their parsed form is reused. A file
// counts as unchanged while its size, mtime, ctime and inode all match (ctime moves on every write, even one that
// restores the mtime). Results stay exactly what a full parse gives: only the parse of one file is reused, and
// the reader still combines the files with the current time.
//
// A memo created with `persist` is also kept on disk by core/memo-store.ts, so a new process (a Panel worker after
// a restart) starts warm instead of parsing every log again.
import type { Stats } from 'node:fs'
import { open } from 'node:fs/promises'

/** The parts of `fs.Stats` that tell whether a file changed. */
export type FileStats = Pick<Stats, 'size' | 'mtimeMs' | 'ctimeMs' | 'ino'>

export function fileSignature(st: FileStats): string {
  return `${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`
}

/** One pass over a scope's files. Files the pass does not ask for are forgotten when it ends. */
export interface MemoPass<T> {
  /** The remembered value for this file version, or `parse()` (remembered unless `keep` says no). */
  get(path: string, st: FileStats, parse: () => Promise<T>, keep?: (value: T) => boolean): Promise<T>
  /** Ends the pass: the scope now holds only the files this pass asked for. */
  done(): void
}

/**
 * How a memo is kept on disk. `name` is its key in the cache file; bump `version` whenever the parsed value's shape
 * or meaning changes, so a cache written by an older sideby is dropped instead of misread.
 */
export interface MemoPersist {
  name: string
  version: number
  /** WHY: isolates large memos into their own shard file so unrelated readers never parse or rewrite them. */
  shard?: boolean
}

/** A memo as stored on disk: per scope, per file, the signature and the parsed value. */
export type MemoDump = Record<string, Record<string, [sig: string, value: unknown]>>

/** Every memo created with `persist`, by name. */
export const persistedMemos = new Map<string, FileMemo<unknown>>()

export class FileMemo<T> {
  readonly #scopes = new Map<string, Map<string, { sig: string; value: T }>>()
  /**
   * Parses running now, by scope and path: a second reader of the same file version (two passes at once, such as an
   * Account's own identity and the Same Login check) waits for that parse instead of starting another.
   */
  readonly #running = new Map<string, { sig: string; value: Promise<T> }>()
  /** Counters for tests and timing. */
  readonly stats = { hits: 0, misses: 0 }
  /** True when a pass changed what is remembered since the last `dump`. */
  dirty = false
  /**
   * Scopes a pass ended in since the last `takeFresh`. Only these are this process's own news: the others hold what
   * the cache file had when this process started, which another sideby process sharing the state directory may since
   * have replaced with newer parses.
   */
  readonly #fresh = new Set<string>()
  readonly persist?: MemoPersist

  constructor(persist?: MemoPersist) {
    if (!persist) return
    this.persist = persist
    persistedMemos.set(persist.name, this as FileMemo<unknown>)
  }

  /** Starts a pass over `scope`, such as one Account's directory. */
  pass(scope: string): MemoPass<T> {
    const before = this.#scopes.get(scope)
    const seen = new Map<string, { sig: string; value: T }>()
    return {
      get: async (path, st, parse, keep) => {
        const sig = fileSignature(st)
        const hit = seen.get(path) ?? before?.get(path)
        if (hit && hit.sig === sig) {
          this.stats.hits++
          seen.set(path, hit)
          return hit.value
        }
        const key = `${scope}\0${path}`
        const running = this.#running.get(key)
        if (running && running.sig === sig) {
          this.stats.hits++
          const value = await running.value
          if (!keep || keep(value)) seen.set(path, { sig, value })
          return value
        }
        this.stats.misses++
        const started = parse()
        this.#running.set(key, { sig, value: started })
        try {
          const value = await started
          if (!keep || keep(value)) seen.set(path, { sig, value })
          return value
        } finally {
          if (this.#running.get(key)?.value === started) this.#running.delete(key)
        }
      },
      done: () => {
        let changed = !before || before.size !== seen.size
        if (!changed && before) {
          for (const [k, v] of seen) {
            if (before.get(k) !== v) {
              changed = true
              break
            }
          }
        }
        if (changed) this.dirty = true
        this.#scopes.set(scope, seen)
        this.#fresh.add(scope)
      },
    }
  }

  /** What is remembered, for the cache file; clears `dirty`. */
  dump(): MemoDump {
    this.dirty = false
    const out: MemoDump = {}
    for (const [scope, files] of this.#scopes) {
      const entries: Record<string, [string, unknown]> = {}
      for (const [path, e] of files) entries[path] = [e.sig, e.value]
      out[scope] = entries
    }
    return out
  }

  /** The scopes a pass ended in since the last call, for merging into the cache file; clears `dirty`. */
  takeFresh(): MemoDump {
    this.dirty = false
    const out: MemoDump = {}
    for (const scope of this.#fresh) {
      const files = this.#scopes.get(scope)
      if (!files) continue
      const entries: Record<string, [string, unknown]> = {}
      for (const [path, e] of files) entries[path] = [e.sig, e.value]
      out[scope] = entries
    }
    this.#fresh.clear()
    return out
  }

  /**
   * Takes remembered parses from the cache file for scopes this process has not read yet. The values are trusted
   * to have the shape `persist.version` stands for; a stale one never matches, because its signature differs.
   */
  restore(data: MemoDump): void {
    for (const [scope, files] of Object.entries(data)) {
      if (this.#scopes.has(scope) || !files || typeof files !== 'object') continue
      const map = new Map<string, { sig: string; value: T }>()
      for (const [path, entry] of Object.entries(files))
        if (Array.isArray(entry) && typeof entry[0] === 'string')
          map.set(path, { sig: entry[0], value: entry[1] as T })
      this.#scopes.set(scope, map)
    }
  }

  /** Files remembered for a scope (for tests). */
  size(scope: string): number {
    return this.#scopes.get(scope)?.size ?? 0
  }

  clear(): void {
    this.#scopes.clear()
    this.#fresh.clear()
    this.dirty = false
    this.stats.hits = 0
    this.stats.misses = 0
  }
}

/** WHY: packs integer arrays into zigzag LEB128 base64 so persisted memos stay small and JSON.parse skips per-number parsing. */
export function encodeVarints(nums: readonly number[]): string {
  if (!nums.length) return ''
  const out = Buffer.allocUnsafe(nums.length * 9)
  let pos = 0
  for (let i = 0; i < nums.length; i++) {
    const n = nums[i]!
    if (n >= -1_073_741_824 && n <= 1_073_741_823) {
      let u = (n >= 0 ? n * 2 : -n * 2 - 1) >>> 0
      while (u >= 0x80) {
        out[pos++] = (u & 0x7f) | 0x80
        u >>>= 7
      }
      out[pos++] = u
    } else {
      const bn = BigInt(Math.trunc(n))
      let bu = bn >= 0n ? bn * 2n : -bn * 2n - 1n
      while (bu >= 0x80n) {
        out[pos++] = Number((bu & 0x7fn) | 0x80n)
        bu >>= 7n
      }
      out[pos++] = Number(bu)
    }
  }
  return out.subarray(0, pos).toString('base64')
}

/** WHY: decodes `encodeVarints` base64 back to integers without allocating intermediate JSON number arrays on store load. */
export function decodeVarints(b64: string): number[] {
  if (!b64) return []
  const buf = Buffer.from(b64, 'base64')
  const out: number[] = []
  let i = 0
  const len = buf.length
  while (i < len) {
    let b = buf[i++]!
    if (b < 0x80) {
      out.push(b & 1 ? -((b >>> 1) + 1) : b >>> 1)
      continue
    }
    let u = b & 0x7f
    let shift = 7
    let done = false
    while (shift < 28 && i < len) {
      b = buf[i++]!
      u |= (b & 0x7f) << shift
      if (b < 0x80) {
        out.push(u & 1 ? -((u >>> 1) + 1) : u >>> 1)
        done = true
        break
      }
      shift += 7
    }
    if (done) continue
    let bu = BigInt(u >>> 0)
    let bshift = BigInt(shift)
    while (i < len) {
      b = buf[i++]!
      bu |= BigInt(b & 0x7f) << bshift
      if (b < 0x80) break
      bshift += 7n
    }
    out.push(Number(bu & 1n ? -((bu >> 1n) + 1n) : bu >> 1n))
  }
  return out
}

/** WHY: front-codes time-ordered message ids into a single JSON string to cut memo cache size and JSON.parse overhead. */
export function encodeKeys(keys: readonly string[]): string {
  if (!keys.length) return ''
  for (let i = 0; i < keys.length; i++) {
    if (keys[i]!.includes('\n')) return `\0${JSON.stringify(keys)}`
  }
  const parts: string[] = new Array(keys.length)
  let prev = ''
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!
    const max = Math.min(prev.length, k.length, 90)
    let shared = 0
    while (shared < max && prev.charCodeAt(shared) === k.charCodeAt(shared)) shared++
    parts[i] = String.fromCharCode(33 + shared) + k.slice(shared)
    prev = k
  }
  return parts.join('\n')
}

/** WHY: reverses `encodeKeys` lazily when an Account scope is actually read. */
export function decodeKeys(packed: string): string[] {
  if (!packed) return []
  if (packed.charCodeAt(0) === 0) return JSON.parse(packed.slice(1)) as string[]
  const parts = packed.split('\n')
  const out: string[] = new Array(parts.length)
  let prev = ''
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!
    const shared = p.charCodeAt(0) - 33
    const full = prev.slice(0, shared) + p.slice(1)
    out[i] = full
    prev = full
  }
  return out
}

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`)
const localYmd = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export interface DailyBucketTarget {
  daily: { date: string; totalTokens: number }[]
  add(at: number, tokens: number): void
}

/** WHY: replaces per-turn `new Date` + string formatting in `dailyBuckets.add` with cached local-midnight range checks. */
export function fastDailyAdder(buckets: DailyBucketTarget, now: Date): (at: number, tokens: number) => void {
  const { daily } = buckets
  const count = daily.length
  if (count === 0) return () => {}
  const y = now.getFullYear()
  const m = now.getMonth()
  const d = now.getDate()
  const starts = new Float64Array(count + 1)
  let exact = true
  for (let i = 0; i <= count; i++) {
    const ms = new Date(y, m, d - (count - 1 - i)).getTime()
    starts[i] = ms
    if (i < count) {
      if (localYmd(ms) !== daily[i]!.date || localYmd(ms - 1) === daily[i]!.date) {
        exact = false
        break
      }
    } else if (localYmd(ms - 1) !== daily[count - 1]!.date || localYmd(ms) === daily[count - 1]!.date) {
      exact = false
    }
  }
  if (!exact) return buckets.add
  const first = starts[0]!
  const last = starts[count]!
  let cachedIdx = count - 1
  let cachedStart = starts[cachedIdx]!
  let cachedEnd = starts[cachedIdx + 1]!
  return (at: number, tokens: number): void => {
    if (tokens <= 0 || !(at >= first && at < last)) return
    if (at >= cachedStart && at < cachedEnd) {
      daily[cachedIdx]!.totalTokens += tokens
      return
    }
    let lo = 0
    let hi = count - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      const s = starts[mid]!
      if (at < s) hi = mid - 1
      else if (at >= starts[mid + 1]!) lo = mid + 1
      else {
        cachedIdx = mid
        cachedStart = s
        cachedEnd = starts[mid + 1]!
        daily[mid]!.totalTokens += tokens
        return
      }
    }
  }
}

const JSONL_CHUNK_BYTES = 512 * 1024
const LONG_LINE_THRESHOLD = 4096
const LONG_HEAD_BYTES = 256

function isBlankLine(buf: Buffer, start: number, end: number): boolean {
  for (let i = start; i < end; i++) {
    const b = buf[i]!
    if (b > 0x20) {
      if (b < 0x80) return false
      return buf.subarray(start, end).toString('utf8').trim().length === 0
    }
  }
  return true
}

export interface ScanJsonlOptions {
  skipLongLine?: (head: Buffer) => boolean
  onSkippedLongLine?: (head: Buffer, lineNo: number, offset: number, byteLen: number) => void
}

/**
 * WHY: replaces `readline` string-splitting with chunked Buffer scanning so multi-MB JSONL tool-output lines are skipped
 * via `memchr` without UTF-8 decoding or heap allocation, while preserving exact non-empty line counts and partial reads.
 */
export async function scanJsonlFile(
  file: string,
  onLine: (line: Buffer, lineNo: number, offset: number, byteLen: number) => void,
  skipOrOpts?: ((head: Buffer) => boolean) | ScanJsonlOptions,
): Promise<{ lines: number; failed: boolean }> {
  const skipLongLine = typeof skipOrOpts === 'function' ? skipOrOpts : skipOrOpts?.skipLongLine
  const onSkippedLongLine = typeof skipOrOpts === 'function' ? undefined : skipOrOpts?.onSkippedLongLine
  let lines = 0
  let failed = false
  let fh: import('node:fs/promises').FileHandle | undefined
  try {
    fh = await open(file, 'r')
    const st = await fh.stat()
    const bufSize = st.size > 0 && st.size <= JSONL_CHUNK_BYTES ? st.size : JSONL_CHUNK_BYTES
    const buf = Buffer.allocUnsafe(bufSize)
    let carry: Buffer[] = []
    let carryLen = 0
    let carryOffset = 0
    let skipping = false
    let skipCounted = false
    let skipOffset = 0
    let skipHead: Buffer | undefined
    let filePos = 0

    const emit = (line: Buffer, offset: number) => {
      let end = line.length
      if (end > 0 && line[end - 1] === 13) end--
      if (end === 0 || isBlankLine(line, 0, end)) return
      lines++
      const trimmed = end === line.length ? line : line.subarray(0, end)
      if (skipLongLine && trimmed.length > LONG_LINE_THRESHOLD) {
        const head = trimmed.subarray(0, LONG_HEAD_BYTES)
        if (skipLongLine(head)) {
          onSkippedLongLine?.(head, lines, offset, trimmed.length)
          return
        }
      }
      onLine(trimmed, lines, offset, trimmed.length)
    }

    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, null)
      if (bytesRead === 0) break
      let pos = 0
      while (pos < bytesRead) {
        const nl = buf.indexOf(10, pos)
        if (nl === -1 || nl >= bytesRead) {
          const pieceLen = bytesRead - pos
          if (skipping) {
            if (!skipCounted && !isBlankLine(buf, pos, bytesRead)) {
              lines++
              skipCounted = true
            }
          } else {
            if (carryLen === 0) carryOffset = filePos + pos
            const copy = Buffer.from(buf.subarray(pos, bytesRead))
            carry.push(copy)
            carryLen += pieceLen
            if (skipLongLine && carryLen > LONG_LINE_THRESHOLD) {
              const head =
                carry.length === 1
                  ? Buffer.from(carry[0]!.subarray(0, LONG_HEAD_BYTES))
                  : Buffer.concat(carry, Math.min(carryLen, LONG_HEAD_BYTES))
              if (skipLongLine(head)) {
                skipping = true
                skipOffset = carryOffset
                skipHead = head
                skipCounted = !isBlankLine(head, 0, head.length)
                if (skipCounted) lines++
                carry = []
                carryLen = 0
              }
            }
          }
          break
        }
        if (skipping) {
          const lineEnd = filePos + (nl > pos && buf[nl - 1] === 13 ? nl - 1 : nl)
          if (!skipCounted) {
            const end = nl > pos && buf[nl - 1] === 13 ? nl - 1 : nl
            if (end > pos && !isBlankLine(buf, pos, end)) {
              lines++
              skipCounted = true
            }
          }
          if (skipCounted && skipHead) onSkippedLongLine?.(skipHead, lines, skipOffset, lineEnd - skipOffset)
          skipping = false
          skipCounted = false
          skipHead = undefined
        } else if (carryLen > 0) {
          carry.push(Buffer.from(buf.subarray(pos, nl)))
          const full = Buffer.concat(carry, carryLen + (nl - pos))
          const off = carryOffset
          carry = []
          carryLen = 0
          emit(full, off)
        } else {
          let end = nl
          if (end > pos && buf[end - 1] === 13) end--
          if (end > pos && !isBlankLine(buf, pos, end)) {
            lines++
            const len = end - pos
            const off = filePos + pos
            if (skipLongLine && len > LONG_LINE_THRESHOLD) {
              const head = buf.subarray(pos, pos + LONG_HEAD_BYTES)
              if (skipLongLine(head)) {
                onSkippedLongLine?.(head, lines, off, len)
                pos = nl + 1
                continue
              }
            }
            onLine(buf.subarray(pos, end), lines, off, len)
          }
        }
        pos = nl + 1
      }
      filePos += bytesRead
    }
    if (skipping && skipCounted && skipHead)
      onSkippedLongLine?.(skipHead, lines, skipOffset, filePos - skipOffset)
    else if (!skipping && carryLen > 0) emit(Buffer.concat(carry, carryLen), carryOffset)
  } catch {
    failed = true
  } finally {
    await fh?.close().catch(() => {})
  }
  return { lines, failed }
}
