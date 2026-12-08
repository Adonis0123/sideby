// WHY: ADR-0093 read-only Antigravity CLI local usage reader from `<account.dir>/conversations/*.db`.
// Opens each conversation SQLite database with the same WAL/immutable guard as history.ts (ADR-0082) so no
// `-wal`/`-shm` files are created in the Host directory, decodes only token/model/timestamp metadata from
// `gen_metadata` and `steps` (never conversation text or credentials), and caches per-file parses via FileMemo.
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  decodeVarints,
  encodeVarints,
  FileMemo,
  type FileStats,
  fastDailyAdder,
} from '../../core/file-memo.ts'
import { lstatOrNull } from '../../core/fs-safe.ts'
import { loadSqlite } from '../../core/history-index.ts'
import { mapLimit } from '../../core/live-sessions-procs.ts'
import { USAGE_DAYS } from '../../core/quota-levels.ts'
import { dailyBuckets } from '../../core/usage-days.ts'
import type { Account, ReadContext, UsageResult } from '../../types.ts'

const DAY_MS = 86_400_000
const GENERATION_STEP_TYPE = 15
const MAX_STEP_METADATA_BYTES = 65_536
const MAX_GEN_BLOB_BYTES = 64 * 1024 * 1024
const KNOWN_EFFORTS = new Set(['minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

export interface AgyGenerationTurn {
  timestamp: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  model?: string
  effort?: string
}

export interface ParsedConversationDb {
  rows: number
  parsed: number
  turns: AgyGenerationTurn[]
  failed: boolean
}

let varintValue = 0
let varintNext = 0

/** WHY: fast 32-bit varint path avoids BigInt and tuple allocations for protobuf tags, lengths and token counts. */
function readVarint(buf: Uint8Array, start: number): boolean {
  const len = buf.length
  if (start >= len) return false
  let b = buf[start]!
  if (b < 0x80) {
    varintValue = b
    varintNext = start + 1
    return true
  }
  let res = b & 0x7f
  let shift = 7
  for (let i = 1; i < 4; i++) {
    const pos = start + i
    if (pos >= len) return false
    b = buf[pos]!
    res |= (b & 0x7f) << shift
    if (b < 0x80) {
      varintValue = res >>> 0
      varintNext = pos + 1
      return true
    }
    shift += 7
  }
  let bres = BigInt(res >>> 0)
  let bshift = 28n
  for (let i = 4; i < 10; i++) {
    const pos = start + i
    if (pos >= len) return false
    b = buf[pos]!
    if (i === 9 && (b & 0x7f) > 1) return false
    bres |= BigInt(b & 0x7f) << bshift
    if (b < 0x80) {
      varintValue = bres <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bres) : Number.NaN
      varintNext = pos + 1
      return true
    }
    bshift += 7n
  }
  return false
}

const utf8 = new TextDecoder('utf-8', { fatal: false })

function decodeUtf8Trimmed(bytes: Uint8Array | undefined): string | undefined {
  if (!bytes?.length) return undefined
  const s = utf8.decode(bytes).trim()
  return s || undefined
}

export function extractAgyEffort(label: string | undefined): string | undefined {
  if (!label) return undefined
  const m = /\(([^()]+)\)\s*$/.exec(label.trim())
  if (!m) return undefined
  const candidate = m[1]!.trim().toLowerCase()
  return KNOWN_EFFORTS.has(candidate) ? candidate : undefined
}

function scanLastBytes(buf: Uint8Array, targetNum: number): Uint8Array | undefined {
  let found: Uint8Array | undefined
  let offset = 0
  const len = buf.length
  while (offset < len) {
    if (!readVarint(buf, offset)) break
    const tag = varintValue
    const afterTag = varintNext
    if (!Number.isSafeInteger(tag) || tag <= 0) break
    const num = Math.floor(tag / 8)
    const wire = tag % 8
    if (num <= 0) break
    if (wire === 0) {
      if (!readVarint(buf, afterTag)) break
      offset = varintNext
    } else if (wire === 1) {
      if (afterTag + 8 > len) break
      offset = afterTag + 8
    } else if (wire === 2) {
      if (!readVarint(buf, afterTag)) break
      const blen = varintValue
      const dataStart = varintNext
      if (!Number.isSafeInteger(blen) || blen < 0 || dataStart + blen > len) break
      if (num === targetNum) found = buf.subarray(dataStart, dataStart + blen)
      offset = dataStart + blen
    } else if (wire === 5) {
      if (afterTag + 4 > len) break
      offset = afterTag + 4
    } else {
      break
    }
  }
  return found
}

export function decodeAgyStepTimestampMs(metadata: Uint8Array): number | undefined {
  const tsBytes = scanLastBytes(metadata, 1)
  if (!tsBytes) return undefined
  let seconds: number | undefined
  let offset = 0
  const len = tsBytes.length
  while (offset < len) {
    if (!readVarint(tsBytes, offset)) break
    const tag = varintValue
    const afterTag = varintNext
    if (!Number.isSafeInteger(tag) || tag <= 0) break
    const num = Math.floor(tag / 8)
    const wire = tag % 8
    if (num <= 0) break
    if (wire === 0) {
      if (!readVarint(tsBytes, afterTag)) break
      if (num === 1 && Number.isSafeInteger(varintValue) && varintValue >= 0) seconds = varintValue
      offset = varintNext
    } else if (wire === 1) {
      if (afterTag + 8 > len) break
      offset = afterTag + 8
    } else if (wire === 2) {
      if (!readVarint(tsBytes, afterTag)) break
      const blen = varintValue
      const dataStart = varintNext
      if (!Number.isSafeInteger(blen) || blen < 0 || dataStart + blen > len) break
      offset = dataStart + blen
    } else if (wire === 5) {
      if (afterTag + 4 > len) break
      offset = afterTag + 4
    } else {
      break
    }
  }
  if (seconds === undefined || seconds <= 0) return undefined
  return seconds * 1000
}

export interface DecodedGeneration {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  model?: string
  effort?: string
}

export function decodeAgyGeneration(blob: Uint8Array): DecodedGeneration | undefined {
  const wrapped = scanLastBytes(blob, 1)
  if (!wrapped) return undefined
  let usageBytes: Uint8Array | undefined
  let modelIdBytes: Uint8Array | undefined
  let labelBytes: Uint8Array | undefined
  let offset = 0
  const wlen = wrapped.length
  while (offset < wlen) {
    if (!readVarint(wrapped, offset)) break
    const tag = varintValue
    const afterTag = varintNext
    if (!Number.isSafeInteger(tag) || tag <= 0) break
    const num = Math.floor(tag / 8)
    const wire = tag % 8
    if (num <= 0) break
    if (wire === 0) {
      if (!readVarint(wrapped, afterTag)) break
      offset = varintNext
    } else if (wire === 1) {
      if (afterTag + 8 > wlen) break
      offset = afterTag + 8
    } else if (wire === 2) {
      if (!readVarint(wrapped, afterTag)) break
      const blen = varintValue
      const dataStart = varintNext
      if (!Number.isSafeInteger(blen) || blen < 0 || dataStart + blen > wlen) break
      if (num === 4) usageBytes = wrapped.subarray(dataStart, dataStart + blen)
      else if (num === 19) modelIdBytes = wrapped.subarray(dataStart, dataStart + blen)
      else if (num === 21) labelBytes = wrapped.subarray(dataStart, dataStart + blen)
      offset = dataStart + blen
    } else if (wire === 5) {
      if (afterTag + 4 > wlen) break
      offset = afterTag + 4
    } else {
      break
    }
  }
  if (!usageBytes) return undefined
  let input = 0
  let output = 0
  let cacheWrite = 0
  let cacheRead = 0
  offset = 0
  const ulen = usageBytes.length
  while (offset < ulen) {
    if (!readVarint(usageBytes, offset)) break
    const tag = varintValue
    const afterTag = varintNext
    if (!Number.isSafeInteger(tag) || tag <= 0) break
    const num = Math.floor(tag / 8)
    const wire = tag % 8
    if (num <= 0) break
    if (wire === 0) {
      if (!readVarint(usageBytes, afterTag)) break
      if (Number.isSafeInteger(varintValue) && varintValue >= 0) {
        if (num === 2) input = varintValue
        else if (num === 3) output = varintValue
        else if (num === 4) cacheWrite = varintValue
        else if (num === 5) cacheRead = varintValue
      }
      offset = varintNext
    } else if (wire === 1) {
      if (afterTag + 8 > ulen) break
      offset = afterTag + 8
    } else if (wire === 2) {
      if (!readVarint(usageBytes, afterTag)) break
      const blen = varintValue
      const dataStart = varintNext
      if (!Number.isSafeInteger(blen) || blen < 0 || dataStart + blen > ulen) break
      offset = dataStart + blen
    } else if (wire === 5) {
      if (afterTag + 4 > ulen) break
      offset = afterTag + 4
    } else {
      break
    }
  }
  if (input + output + cacheRead + cacheWrite <= 0) return undefined
  const modelId = decodeUtf8Trimmed(modelIdBytes)
  const label = decodeUtf8Trimmed(labelBytes)
  const model = modelId ?? label
  const effort = extractAgyEffort(label)
  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
  }
}

export async function readAgyConversationDb(file: string, live: boolean): Promise<ParsedConversationDb> {
  const out: ParsedConversationDb = { rows: 0, parsed: 0, turns: [], failed: false }
  const sqlite = await loadSqlite()
  if (!sqlite) {
    out.failed = true
    return out
  }
  let target: string | URL = file
  if (!live) {
    target = pathToFileURL(file)
    target.searchParams.set('immutable', '1')
  }
  let db: InstanceType<typeof sqlite.DatabaseSync> | undefined
  try {
    db = new sqlite.DatabaseSync(target, { readOnly: true })
    const tables = new Set(
      (
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as unknown as {
          name?: unknown
        }[]
      )
        .map((r) => r.name)
        .filter((n): n is string => typeof n === 'string'),
    )
    if (!tables.has('gen_metadata')) return out

    const stepTimestamps: (number | undefined)[] = []
    if (tables.has('steps')) {
      const stepCols = new Set(
        (db.prepare("SELECT name FROM pragma_table_info('steps')").all() as unknown as { name?: unknown }[])
          .map((r) => r.name)
          .filter((n): n is string => typeof n === 'string'),
      )
      if (stepCols.has('step_type') && stepCols.has('metadata') && stepCols.has('idx')) {
        const sRows = db
          .prepare(
            `SELECT CASE WHEN length(metadata) <= ${MAX_STEP_METADATA_BYTES} THEN metadata ELSE NULL END AS metadata
             FROM steps WHERE step_type = ? ORDER BY idx`,
          )
          .all(GENERATION_STEP_TYPE) as unknown as { metadata?: Uint8Array | null }[]
        for (const r of sRows) {
          stepTimestamps.push(
            r.metadata instanceof Uint8Array ? decodeAgyStepTimestampMs(r.metadata) : undefined,
          )
        }
      }
    }

    let lastStepTs: number | undefined
    for (let i = stepTimestamps.length - 1; i >= 0; i--) {
      if (stepTimestamps[i] !== undefined) {
        lastStepTs = stepTimestamps[i]
        break
      }
    }

    const gRows = db
      .prepare(
        `SELECT CASE WHEN length(data) <= ${MAX_GEN_BLOB_BYTES} THEN data ELSE NULL END AS data
         FROM gen_metadata ORDER BY idx`,
      )
      .all() as unknown as { data?: Uint8Array | null }[]

    for (let i = 0; i < gRows.length; i++) {
      const blob = gRows[i]!.data
      out.rows++
      if (!(blob instanceof Uint8Array)) continue
      const gen = decodeAgyGeneration(blob)
      if (!gen) continue
      out.parsed++
      // WHY: ADR-0093 gen_metadata rows map ordinally to step_type=15 steps; occasional trailing auxiliary rows fall back to the final step timestamp.
      const ts = stepTimestamps[i] ?? lastStepTs
      if (ts === undefined) continue
      out.turns.push({ timestamp: ts, ...gen })
    }
  } catch {
    out.failed = true
  } finally {
    db?.close()
  }
  return out
}

interface ConversationFile {
  path: string
  stats: FileStats
  live: boolean
}

async function listConversationDbs(accountDir: string): Promise<ConversationFile[]> {
  const dir = join(accountDir, 'conversations')
  const dirSt = await lstatOrNull(dir)
  if (!dirSt?.isDirectory() || dirSt.isSymbolicLink()) return []
  let entries: import('node:fs').Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const fileNames = new Set<string>()
  const dbNames: string[] = []
  for (const e of entries) {
    if (!e.isFile()) continue
    fileNames.add(e.name)
    if (e.name.endsWith('.db')) dbNames.push(e.name)
  }
  // WHY: skip lstat on absent `-wal`/`-shm` sidecars using the directory listing we already read, and stat in parallel.
  const rows = await mapLimit(dbNames, 64, async (name): Promise<ConversationFile | null> => {
    const file = join(dir, name)
    const hasWal = fileNames.has(`${name}-wal`)
    const hasShm = fileNames.has(`${name}-shm`)
    const [dbSt, walSt, shmSt] = await Promise.all([
      lstatOrNull(file),
      hasWal ? lstatOrNull(`${file}-wal`) : Promise.resolve(null),
      hasShm ? lstatOrNull(`${file}-shm`) : Promise.resolve(null),
    ])
    if (!dbSt?.isFile() || dbSt.isSymbolicLink()) return null
    const walFile = walSt?.isFile() && !walSt.isSymbolicLink() ? walSt : null
    const shmFile = shmSt?.isFile() && !shmSt.isSymbolicLink() ? shmSt : null
    // WHY: ADR-0093 active SQLite WAL writes grow `-wal` before checkpointing `.db`, so combine both stats into the memo key and mtime filter.
    const stats: FileStats = walFile
      ? {
          size: dbSt.size + walFile.size,
          mtimeMs: Math.max(dbSt.mtimeMs, walFile.mtimeMs),
          ctimeMs: Math.max(dbSt.ctimeMs, walFile.ctimeMs),
          ino: dbSt.ino,
        }
      : dbSt
    return { path: file, stats, live: Boolean(walFile && shmFile) }
  })
  return rows.filter((r): r is ConversationFile => r !== null)
}

/** WHY: compact per-db representation (interned models/efforts + delta-second varints) cuts agy-usage cache size >5x. */
type PackedAgyDb =
  | [hasRows: 0 | 1, hasParsed: 0 | 1]
  | [
      hasRows: 0 | 1,
      hasParsed: 0 | 1,
      t0Sec: number,
      models: string[],
      efforts: string[],
      packedNums: string | number[],
      uniform: 0 | 1,
    ]

interface DecodedAgyDb {
  hasRows: boolean
  hasParsed: boolean
  count: number
  models: string[]
  efforts: string[]
  ts: Float64Array
  input: Float64Array
  output: Float64Array
  cacheRead: Float64Array
  cacheWrite: Float64Array
  mIdx: Int32Array | null
  eIdx: Int32Array | null
}

const failedDbs = new WeakSet<PackedAgyDb>()
const decodedCache = new WeakMap<PackedAgyDb, DecodedAgyDb>()

function intern(arr: string[], map: Map<string, number>, val: string | undefined): number {
  if (val === undefined) return -1
  let idx = map.get(val)
  if (idx === undefined) {
    idx = arr.length
    arr.push(val)
    map.set(val, idx)
  }
  return idx
}

function packAgyDb(parsed: ParsedConversationDb): PackedAgyDb {
  const hasRows: 0 | 1 = parsed.rows > 0 ? 1 : 0
  const hasParsed: 0 | 1 = parsed.parsed > 0 ? 1 : 0
  if (parsed.turns.length === 0) {
    const out: PackedAgyDb = [hasRows, hasParsed]
    if (parsed.failed) failedDbs.add(out)
    return out
  }
  const models: string[] = []
  const mMap = new Map<string, number>()
  const efforts: string[] = []
  const eMap = new Map<string, number>()
  let allHaveM = true
  let allHaveE = true
  for (const t of parsed.turns) {
    if (t.model !== undefined) intern(models, mMap, t.model)
    else allHaveM = false
    if (t.effort !== undefined) intern(efforts, eMap, t.effort)
    else allHaveE = false
  }
  const uniform: 0 | 1 =
    (models.length === 0 || (models.length === 1 && allHaveM)) &&
    (efforts.length === 0 || (efforts.length === 1 && allHaveE))
      ? 1
      : 0
  const t0Sec = Math.floor(parsed.turns[0]!.timestamp / 1000)
  let prevSec = t0Sec
  let allInt = true
  const nums: number[] = []
  for (const t of parsed.turns) {
    const sec = Math.floor(t.timestamp / 1000)
    const dt = sec - prevSec
    prevSec = sec
    if (
      allInt &&
      (!Number.isSafeInteger(t.input) ||
        !Number.isSafeInteger(t.output) ||
        !Number.isSafeInteger(t.cacheRead) ||
        !Number.isSafeInteger(t.cacheWrite))
    )
      allInt = false
    if (uniform) {
      nums.push(dt, t.input, t.output, t.cacheRead, t.cacheWrite)
    } else {
      nums.push(
        dt,
        t.input,
        t.output,
        t.cacheRead,
        t.cacheWrite,
        intern(models, mMap, t.model),
        intern(efforts, eMap, t.effort),
      )
    }
  }
  const out: PackedAgyDb = [
    hasRows,
    hasParsed,
    t0Sec,
    models,
    efforts,
    allInt ? encodeVarints(nums) : nums,
    uniform,
  ]
  if (parsed.failed) failedDbs.add(out)
  return out
}

function decodeAgyDb(packed: PackedAgyDb): DecodedAgyDb {
  const hit = decodedCache.get(packed)
  if (hit) return hit
  const hasRows = packed[0] === 1
  const hasParsed = packed[1] === 1
  if (packed.length === 2) {
    const empty: DecodedAgyDb = {
      hasRows,
      hasParsed,
      count: 0,
      models: [],
      efforts: [],
      ts: new Float64Array(0),
      input: new Float64Array(0),
      output: new Float64Array(0),
      cacheRead: new Float64Array(0),
      cacheWrite: new Float64Array(0),
      mIdx: null,
      eIdx: null,
    }
    decodedCache.set(packed, empty)
    return empty
  }
  const [, , t0Sec, models, efforts, packedNums, uniform] = packed
  const nums = typeof packedNums === 'string' ? decodeVarints(packedNums) : packedNums
  const stride = uniform ? 5 : 7
  const count = (nums.length / stride) | 0
  const ts = new Float64Array(count)
  const input = new Float64Array(count)
  const output = new Float64Array(count)
  const cacheRead = new Float64Array(count)
  const cacheWrite = new Float64Array(count)
  const mIdx = uniform ? null : new Int32Array(count)
  const eIdx = uniform ? null : new Int32Array(count)
  let curSec = t0Sec
  let p = 0
  for (let i = 0; i < count; i++) {
    curSec += nums[p++]!
    ts[i] = curSec * 1000
    input[i] = nums[p++]!
    output[i] = nums[p++]!
    cacheRead[i] = nums[p++]!
    cacheWrite[i] = nums[p++]!
    if (!uniform) {
      mIdx![i] = nums[p++]!
      eIdx![i] = nums[p++]!
    }
  }
  const decoded: DecodedAgyDb = {
    hasRows,
    hasParsed,
    count,
    models,
    efforts,
    ts,
    input,
    output,
    cacheRead,
    cacheWrite,
    mIdx,
    eIdx,
  }
  decodedCache.set(packed, decoded)
  return decoded
}

export const agyUsageMemo = new FileMemo<PackedAgyDb>({ name: 'agy-usage', version: 2, shard: true })

export async function readAgyUsage(account: Account, ctx: ReadContext): Promise<UsageResult> {
  const files = await listConversationDbs(account.dir)
  if (!files.length)
    return {
      status: 'unavailable',
      reason: 'no-session',
      detail: 'no Antigravity CLI sessions recorded for this account yet',
    }
  const now = ctx.now.getTime()
  const since = now - USAGE_DAYS * DAY_MS
  const memo = agyUsageMemo.pass(account.dir)
  const days = dailyBuckets(ctx.now)
  const addDay = fastDailyAdder(days, ctx.now)

  let sessions = 0
  let anyRows = false
  let anyParsed = false
  let failedFiles = 0
  let scannedFiles = 0
  let inputTokens = 0
  let outputTokens = 0
  let cacheReadTokens = 0
  let cacheWriteTokens = 0
  let last = Number.NEGATIVE_INFINITY
  let lastTurnTs = Number.NEGATIVE_INFINITY
  let lastModel: string | undefined
  let lastEffort: string | undefined

  for (const f of files) {
    if (f.stats.mtimeMs < since) continue
    scannedFiles++
    const packed = await memo.get(
      f.path,
      f.stats,
      async () => packAgyDb(await readAgyConversationDb(f.path, f.live)),
      (v) => !failedDbs.has(v),
    )
    if (failedDbs.has(packed)) failedFiles++
    const d = decodeAgyDb(packed)
    if (d.hasRows) anyRows = true
    if (d.hasParsed) anyParsed = true
    let inWindow = false
    const { ts, input, output, cacheRead, cacheWrite, mIdx, eIdx } = d
    const uniModel = mIdx === null ? d.models[0] : undefined
    const uniEffort = eIdx === null ? d.efforts[0] : undefined
    for (let i = 0; i < d.count; i++) {
      const t = ts[i]!
      if (!Number.isFinite(t) || t > now) continue
      if (t > last) last = t
      const model = mIdx === null ? uniModel : mIdx[i]! >= 0 ? d.models[mIdx[i]!] : undefined
      if (model && t >= lastTurnTs) {
        lastTurnTs = t
        lastModel = model
        lastEffort = eIdx === null ? uniEffort : eIdx[i]! >= 0 ? d.efforts[eIdx[i]!] : undefined
      }
      if (t < since) continue
      inWindow = true
      const inp = input[i]!
      const out = output[i]!
      const cr = cacheRead[i]!
      const cw = cacheWrite[i]!
      inputTokens += inp
      outputTokens += out
      cacheReadTokens += cr
      cacheWriteTokens += cw
      addDay(t, inp + out + cr + cw)
    }
    if (inWindow) sessions++
  }
  memo.done()

  if (sessions === 0) {
    if ((anyRows && !anyParsed) || (scannedFiles > 0 && failedFiles === scannedFiles))
      return {
        status: 'unavailable',
        reason: 'unrecognized',
        detail: `Antigravity CLI conversation databases in the last ${USAGE_DAYS} days could not be read`,
      }
    return {
      status: 'unavailable',
      reason: 'no-session',
      detail: `no Antigravity CLI turns in the last ${USAGE_DAYS} days`,
    }
  }

  return {
    status: 'ok',
    days: USAGE_DAYS,
    sessions,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens: inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens,
    daily: days.daily,
    ...(Number.isFinite(last) ? { lastActivityAt: new Date(last).toISOString() } : {}),
    ...(lastModel ? { lastModel } : {}),
    ...(lastEffort ? { lastEffort } : {}),
  }
}
