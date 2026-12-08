// Usage for a Claude Code Account, counted from its own session logs (`<dir>/projects/**/*.jsonl`).
// One assistant message can be logged on several lines; the last line per `message.id` wins. Each file's parse is
// remembered until the file changes (core/file-memo.ts), so a refresh reads only the logs that grew.
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  decodeKeys,
  decodeVarints,
  encodeKeys,
  encodeVarints,
  FileMemo,
  fastDailyAdder,
  scanJsonlFile,
} from '../../core/file-memo.ts'
import { mapLimit } from '../../core/live-sessions-procs.ts'
import { USAGE_DAYS } from '../../core/quota-levels.ts'
import { dailyBuckets } from '../../core/usage-days.ts'
import type { Account, ReadContext, UsageResult } from '../../types.ts'

const DAY_MS = 86_400_000
const B_ASSISTANT = Buffer.from('"assistant"')
const B_USAGE = Buffer.from('"usage"')
const CLAUDE_TOP_TYPE = /^\{"type":"([^"\\]+)"/
const CLAUDE_PARENT_HEAD =
  /^\{"parentUuid":(?:null|"[^"\\]+"),"isSidechain":(?:true|false)(?:,"[a-zA-Z0-9_]+":(?:"[^"\\]*"|\d+|true|false|null))*?(?:,"attachment":\{|,"type":"([^"\\]+)")/

function isNonAssistantHead(head: Buffer): boolean {
  const s = head.toString('latin1')
  const m1 = CLAUDE_TOP_TYPE.exec(s)
  if (m1) return m1[1] !== 'assistant'
  const m2 = CLAUDE_PARENT_HEAD.exec(s)
  if (m2) return m2[1] !== 'assistant'
  return false
}

interface Entry {
  timestamp: number
  session: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  model?: string
  effort?: string
}

export async function listJsonl(dir: string, out: string[] = []): Promise<string[]> {
  let entries: import('node:fs').Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  const subDirs: string[] = []
  for (const e of entries) if (e.isDirectory()) subDirs.push(join(dir, e.name))
  if (!subDirs.length) {
    for (const e of entries) if (e.isFile() && e.name.endsWith('.jsonl')) out.push(join(dir, e.name))
    return out
  }
  // WHY: walk subdirs concurrently but reassemble in original depth-first entry order for last-line-wins parity.
  const nested = await mapLimit(subDirs, 64, (sub) => listJsonl(sub, []))
  let dirIdx = 0
  for (const e of entries) {
    // Dirent types do not follow symlinks, so a linked directory can never loop the walk.
    if (e.isDirectory()) {
      for (const p of nested[dirIdx++]!) out.push(p)
    } else if (e.isFile() && e.name.endsWith('.jsonl')) {
      out.push(join(dir, e.name))
    }
  }
  return out
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

interface Row {
  type?: unknown
  timestamp?: unknown
  sessionId?: unknown
  requestId?: unknown
  effort?: unknown
  message?: { id?: unknown; model?: unknown; usage?: Record<string, unknown> | null } | null
}

/** WHY: compact per-file representation (interned strings, front-coded ids, delta varint counts) cuts cache size >10x. */
type PackedUsage =
  | [hasLines: 0 | 1, hasParsed: 0 | 1]
  | [
      hasLines: 0 | 1,
      hasParsed: 0 | 1,
      t0: number,
      sessions: string[],
      models: string[],
      efforts: string[],
      packedKeys: string,
      packedNums: string | number[],
      uniform: 0 | 1,
      badTsIdx?: number[],
    ]

interface DecodedUsage {
  hasLines: boolean
  hasParsed: boolean
  count: number
  sessions: string[]
  models: string[]
  efforts: string[]
  keys: string[]
  ts: Float64Array
  sIdx: Int32Array | null
  input: Float64Array
  output: Float64Array
  cacheRead: Float64Array
  cacheWrite: Float64Array
  mIdx: Int32Array | null
  eIdx: Int32Array | null
}

const failedParses = new WeakSet<PackedUsage>()
const decodedCache = new WeakMap<PackedUsage, DecodedUsage>()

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

function packRows(hasLines: 0 | 1, hasParsed: 0 | 1, byKey: Map<string, Entry>): PackedUsage {
  if (byKey.size === 0) return [hasLines, hasParsed]
  const sessions: string[] = []
  const sMap = new Map<string, number>()
  const models: string[] = []
  const mMap = new Map<string, number>()
  const efforts: string[] = []
  const eMap = new Map<string, number>()
  let allHaveM = true
  let allHaveE = true
  for (const e of byKey.values()) {
    intern(sessions, sMap, e.session)
    if (e.model !== undefined) intern(models, mMap, e.model)
    else allHaveM = false
    if (e.effort !== undefined) intern(efforts, eMap, e.effort)
    else allHaveE = false
  }
  const uniform: 0 | 1 =
    sessions.length <= 1 &&
    (models.length === 0 || (models.length === 1 && allHaveM)) &&
    (efforts.length === 0 || (efforts.length === 1 && allHaveE))
      ? 1
      : 0
  const keys: string[] = []
  const nums: number[] = []
  let badTsIdx: number[] | undefined
  let allInt = true
  let hasT0 = false
  let t0 = 0
  let prevT = 0
  let rowIdx = 0
  for (const [k, e] of byKey) {
    keys.push(k.charCodeAt(0) === 0 ? '' : k)
    let dt = 0
    if (Number.isFinite(e.timestamp)) {
      const ts = Math.trunc(e.timestamp)
      if (!hasT0) {
        hasT0 = true
        t0 = ts
        prevT = ts
      }
      dt = ts - prevT
      prevT = ts
    } else {
      if (!badTsIdx) badTsIdx = []
      badTsIdx.push(rowIdx)
    }
    if (
      allInt &&
      (!Number.isSafeInteger(e.input) ||
        !Number.isSafeInteger(e.output) ||
        !Number.isSafeInteger(e.cacheRead) ||
        !Number.isSafeInteger(e.cacheWrite))
    )
      allInt = false
    if (uniform) {
      nums.push(dt, e.input, e.output, e.cacheRead, e.cacheWrite)
    } else {
      nums.push(
        dt,
        intern(sessions, sMap, e.session),
        e.input,
        e.output,
        e.cacheRead,
        e.cacheWrite,
        intern(models, mMap, e.model),
        intern(efforts, eMap, e.effort),
      )
    }
    rowIdx++
  }
  const packedNums = allInt ? encodeVarints(nums) : nums
  const out: PackedUsage = badTsIdx
    ? [hasLines, hasParsed, t0, sessions, models, efforts, encodeKeys(keys), packedNums, uniform, badTsIdx]
    : [hasLines, hasParsed, t0, sessions, models, efforts, encodeKeys(keys), packedNums, uniform]
  return out
}

function decodeUsage(packed: PackedUsage): DecodedUsage {
  const cached = decodedCache.get(packed)
  if (cached) return cached
  const hasLines = packed[0] === 1
  const hasParsed = packed[1] === 1
  if (packed.length === 2) {
    const empty: DecodedUsage = {
      hasLines,
      hasParsed,
      count: 0,
      sessions: [],
      models: [],
      efforts: [],
      keys: [],
      ts: new Float64Array(0),
      sIdx: null,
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
  const [, , t0, sessions, models, efforts, packedKeys, packedNums, uniform, badTsIdx] = packed
  const keys = decodeKeys(packedKeys)
  const nums = typeof packedNums === 'string' ? decodeVarints(packedNums) : packedNums
  const n = keys.length
  const ts = new Float64Array(n)
  const input = new Float64Array(n)
  const output = new Float64Array(n)
  const cacheRead = new Float64Array(n)
  const cacheWrite = new Float64Array(n)
  const sIdx = uniform ? null : new Int32Array(n)
  const mIdx = uniform ? null : new Int32Array(n)
  const eIdx = uniform ? null : new Int32Array(n)
  const badSet = badTsIdx ? new Set(badTsIdx) : null
  let curT = t0
  let p = 0
  for (let i = 0; i < n; i++) {
    const dt = nums[p++]!
    if (badSet?.has(i)) {
      ts[i] = Number.NaN
    } else {
      curT += dt
      ts[i] = curT
    }
    if (uniform) {
      input[i] = nums[p++]!
      output[i] = nums[p++]!
      cacheRead[i] = nums[p++]!
      cacheWrite[i] = nums[p++]!
    } else {
      sIdx![i] = nums[p++]!
      input[i] = nums[p++]!
      output[i] = nums[p++]!
      cacheRead[i] = nums[p++]!
      cacheWrite[i] = nums[p++]!
      mIdx![i] = nums[p++]!
      eIdx![i] = nums[p++]!
    }
  }
  const decoded: DecodedUsage = {
    hasLines,
    hasParsed,
    count: n,
    sessions,
    models,
    efforts,
    keys,
    ts,
    sIdx,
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

async function parseFile(file: string): Promise<PackedUsage> {
  const byKey = new Map<string, Entry>()
  let hasParsed: 0 | 1 = 0
  const { lines, failed } = await scanJsonlFile(
    file,
    (line, lineNo) => {
      if (hasParsed && (!line.includes(B_ASSISTANT) || !line.includes(B_USAGE))) return
      let row: Row
      try {
        row = JSON.parse(line.toString('utf8')) as Row
      } catch {
        return
      }
      hasParsed = 1
      if (row?.type !== 'assistant') return
      const usage = row.message?.usage
      if (typeof usage !== 'object' || usage === null) return
      const id = row.message?.id
      const key =
        typeof id === 'string'
          ? id.startsWith('msg_01')
            ? `m${id.slice(6)}`
            : `i${id}`
          : typeof row.requestId === 'string'
            ? `r${row.requestId}`
            : ''
      const mapKey = key || `\0${lineNo}`
      const entry: Entry = {
        timestamp: typeof row.timestamp === 'string' ? Date.parse(row.timestamp) : Number.NaN,
        session: typeof row.sessionId === 'string' ? row.sessionId : file,
        input: count(usage.input_tokens),
        output: count(usage.output_tokens),
        cacheRead: count(usage.cache_read_input_tokens),
        cacheWrite: count(usage.cache_creation_input_tokens),
        // Claude Code logs a placeholder model for some local rows; it is not a model anyone chose.
        ...(typeof row.message?.model === 'string' && row.message.model && row.message.model !== '<synthetic>'
          ? { model: row.message.model }
          : {}),
        ...(typeof row.effort === 'string' && row.effort ? { effort: row.effort } : {}),
      }
      if (key) byKey.delete(mapKey)
      byKey.set(mapKey, entry)
    },
    (head) => hasParsed === 1 && isNonAssistantHead(head),
  )
  const packed = packRows(lines > 0 ? 1 : 0, hasParsed, byKey)
  if (failed) failedParses.add(packed)
  return packed
}

/** WHY: reuse the exact Usage parser for full-file fallback in `claudeLastActivityAt` when the 256 KiB tail cannot decide activity. */
export async function claudeFileUsageTimestamps(file: string): Promise<Float64Array> {
  return decodeUsage(await parseFile(file)).ts
}

/** Parsed session logs per Account directory; a file is parsed again only after it changed. */
export const claudeUsageMemo = new FileMemo<PackedUsage>({ name: 'claude-usage', version: 3, shard: true })

export async function readClaudeUsage(account: Account, ctx: ReadContext): Promise<UsageResult> {
  const files = await listJsonl(join(account.dir, 'projects'))
  if (!files.length)
    return {
      status: 'unavailable',
      reason: 'no-session',
      detail: 'no Claude Code sessions recorded for this account yet',
    }
  const now = ctx.now.getTime()
  const since = now - USAGE_DAYS * DAY_MS
  const memo = claudeUsageMemo.pass(account.dir)

  // WHY: stat session logs concurrently while preserving file order for deterministic last-line-wins deduplication.
  const recent = (
    await mapLimit(files, 64, async (file) => {
      const st = await stat(file).catch(() => null)
      return st && st.mtimeMs >= since ? { file, st } : null
    })
  ).filter((x): x is { file: string; st: import('node:fs').Stats } => x !== null)

  // WHY: parse cache misses concurrently while preserving `recent` order for deterministic cross-file dedupe.
  const parsedFiles = await mapLimit(recent, 8, ({ file, st }) =>
    memo.get(
      file,
      st,
      () => parseFile(file),
      (v) => !failedParses.has(v),
    ),
  )
  memo.done()

  let anyLines = false
  let anyParsed = false
  const decoded: DecodedUsage[] = []
  for (const p of parsedFiles) {
    const d = decodeUsage(p)
    if (d.hasLines) anyLines = true
    if (d.hasParsed) anyParsed = true
    if (d.count > 0) decoded.push(d)
  }
  if (anyLines && !anyParsed)
    return {
      status: 'unavailable',
      reason: 'unrecognized',
      detail: `session logs in the last ${USAGE_DAYS} days could not be parsed as JSON lines`,
    }

  // WHY: identify cross-file overwritten keys in one pass so accumulation skips them without Map.delete or Entry allocations.
  let overwritten: Set<number> | null = null
  if (decoded.length > 1) {
    const seen = new Map<string, number>()
    let gid = 0
    for (let f = 0; f < decoded.length; f++) {
      const keys = decoded[f]!.keys
      for (let i = 0; i < keys.length; i++, gid++) {
        const k = keys[i]!
        if (!k) continue
        const prev = seen.get(k)
        if (prev !== undefined) {
          if (!overwritten) overwritten = new Set()
          overwritten.add(prev)
        }
        seen.set(k, gid)
      }
    }
  }

  const sessions = new Set<string>()
  const days = dailyBuckets(ctx.now)
  const addDay = fastDailyAdder(days, ctx.now)
  let last = Number.NEGATIVE_INFINITY
  let lastTurnTs = Number.NEGATIVE_INFINITY
  let lastModel: string | undefined
  let lastEffort: string | undefined
  let inputTokens = 0
  let outputTokens = 0
  let cacheReadTokens = 0
  let cacheWriteTokens = 0
  let gid = 0
  for (let f = 0; f < decoded.length; f++) {
    const d = decoded[f]!
    const { ts, sIdx, input, output, cacheRead, cacheWrite, mIdx, eIdx } = d
    const uniSession = sIdx === null ? d.sessions[0] : undefined
    const uniModel = mIdx === null ? d.models[0] : undefined
    const uniEffort = eIdx === null ? d.efforts[0] : undefined
    for (let i = 0; i < d.count; i++, gid++) {
      if (overwritten?.has(gid)) continue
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
      sessions.add(sIdx === null ? uniSession! : d.sessions[sIdx[i]!]!)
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
  }
  return {
    status: 'ok',
    days: USAGE_DAYS,
    sessions: sessions.size,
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
