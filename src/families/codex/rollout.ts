// Reads Codex Quota and Usage from the Account's local rollout files (spec §3.7, ADR-0003).
// No network, no credentials: only `token_count` events the Host writes into `sessions/**/rollout-*.jsonl`.
// Each file's parse is remembered until the file changes (core/file-memo.ts), so a refresh reads only new rollouts.
import type { Dirent } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import {
  decodeVarints,
  encodeVarints,
  FileMemo,
  type FileStats,
  fastDailyAdder,
  scanJsonlFile,
} from '../../core/file-memo.ts'
import { mapLimit } from '../../core/live-sessions-procs.ts'
import { USAGE_DAYS } from '../../core/quota-levels.ts'
import { dailyBuckets } from '../../core/usage-days.ts'
import type { QuotaResult, QuotaWindow, UsageResult } from '../../types.ts'
import { isNum, isObj, rateLimits } from './rate-limits.ts'

export { windowLabel } from './rate-limits.ts'

export const MAX_QUOTA_FILES = 20
const ROLLOUT = /^rollout-.*\.jsonl$/
const B_TOKEN_COUNT = Buffer.from('token_count')
const B_RATE_LIMITS = Buffer.from('rate_limits')
const B_TURN_CONTEXT = Buffer.from('turn_context')
const CODEX_HEAD =
  /^\{"timestamp":"[^"\\]+"(?:,"[a-zA-Z0-9_]+":(?:"[^"\\]*"|\d+|true|false|null))*,"type":"([^"\\]+)"(?:,"payload":\{"type":"([^"\\]+)")?/

export interface RolloutFile {
  path: string
  mtimeMs: number
  stats: FileStats
}

type Obj = Record<string, unknown>

/** WHY: skips multi-MB Codex `response_item` and non-`token_count` `event_msg` lines from their first 256 bytes without decoding. */
export function skipCodexLongLine(head: Buffer, wantTurnContext: boolean, wantCompacted: boolean): boolean {
  const m = CODEX_HEAD.exec(head.toString('latin1'))
  if (!m) return false
  const top = m[1]!
  if (top === 'turn_context') return !wantTurnContext
  if (top === 'compacted') return !wantCompacted
  if (top !== 'event_msg') return true
  const payloadType = m[2]
  return payloadType !== undefined && payloadType !== 'token_count'
}

async function walkRolloutPaths(dir: string, out: string[] = []): Promise<string[]> {
  let entries: Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  const subs: string[] = []
  for (const e of entries) {
    if (e.isDirectory()) subs.push(join(dir, e.name))
    else if (e.isFile() && ROLLOUT.test(e.name)) out.push(join(dir, e.name))
  }
  if (!subs.length) return out
  const nested = await mapLimit(subs, 64, (sub) => walkRolloutPaths(sub, []))
  for (const list of nested) for (const p of list) out.push(p)
  return out
}

/** Every rollout file under `<dir>/sessions`, newest mtime first. */
export async function listRollouts(dir: string): Promise<RolloutFile[]> {
  const paths = await walkRolloutPaths(join(dir, 'sessions'))
  if (!paths.length) return []
  // WHY: stat rollout files with bounded concurrency while keeping every directory in scope for resumed older sessions.
  const rows = await mapLimit(paths, 64, async (path): Promise<RolloutFile | null> => {
    try {
      const st = await stat(path)
      return { path, mtimeMs: st.mtimeMs, stats: st }
    } catch {
      return null
    }
  })
  return rows.filter((r): r is RolloutFile => r !== null).sort((a, b) => b.mtimeMs - a.mtimeMs)
}

interface FileLimitsBest {
  at: number
  windows: QuotaWindow[]
  plan?: string
}

interface FileLimits {
  /** The file's newest well-formed `rate_limits` (the later line on a tie), or null. */
  best: FileLimitsBest | null
}

const failedLimits = new WeakSet<FileLimits>()

async function fileLimits(file: string): Promise<FileLimits> {
  let best: FileLimitsBest | null = null
  const { failed } = await scanJsonlFile(
    file,
    (line) => {
      if (!line.includes(B_TOKEN_COUNT) || !line.includes(B_RATE_LIMITS)) return
      let o: unknown
      try {
        o = JSON.parse(line.toString('utf8'))
      } catch {
        return
      }
      if (!isObj(o) || !isObj(o.payload) || o.payload.type !== 'token_count') return
      const at = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : Number.NaN
      if (!Number.isFinite(at)) return
      if (best && at < best.at) return
      const rl = rateLimits(o.payload)
      if (rl) best = { at, ...rl }
    },
    (head) => skipCodexLongLine(head, false, false),
  )
  const out: FileLimits = { best }
  if (failed) failedLimits.add(out)
  return out
}

/** Parsed `rate_limits` per Account directory; a rollout is read again only after it changed. */
export const codexQuotaMemo = new FileMemo<FileLimits>({ name: 'codex-quota', version: 3, shard: true })

/** Newest well-formed `rate_limits` across the newest rollout files, by event timestamp. */
export async function readCodexQuota(dir: string): Promise<QuotaResult> {
  const files = (await listRollouts(dir)).slice(0, MAX_QUOTA_FILES)
  if (files.length === 0)
    return { status: 'unavailable', reason: 'no-session', detail: 'no Codex session in this account yet' }
  let best: { at: number; file: string; windows: QuotaWindow[]; plan?: string } | null = null
  const memo = codexQuotaMemo.pass(dir)
  // WHY: parse cache misses concurrently while picking `best` in exact newest-mtime-first order for tie-breaking parity.
  const results = await mapLimit(files, 8, (f) =>
    memo.get(
      f.path,
      f.stats,
      () => fileLimits(f.path),
      (v) => !failedLimits.has(v),
    ),
  )
  memo.done()
  for (let i = 0; i < files.length; i++) {
    // Same pick as reading every line in this order: the newest event wins, a later one on a tie.
    const fb = results[i]!.best
    if (fb && (!best || fb.at >= best.at)) best = { ...fb, file: files[i]!.path }
  }
  if (!best)
    return {
      status: 'unavailable',
      reason: 'unrecognized',
      detail: `no rate_limits event in the newest ${files.length} rollout file(s)`,
    }
  return {
    status: 'ok',
    windows: best.windows,
    observedAt: new Date(best.at).toISOString(),
    source: relative(dir, best.file),
    ...(best.plan ? { plan: best.plan } : {}),
  }
}

interface Totals {
  input: number
  cached: number
  output: number
  cacheWrite: number
}

function parseTotals(t: unknown): Totals | null {
  if (!isObj(t) || !isNum(t.input_tokens) || !isNum(t.output_tokens)) return null
  return {
    input: t.input_tokens,
    cached: isNum(t.cached_input_tokens) ? t.cached_input_tokens : 0,
    output: t.output_tokens,
    cacheWrite: isNum(t.cache_write_input_tokens) ? t.cache_write_input_tokens : 0,
  }
}

/** Cumulative totals so far in the session, plus this turn's own usage when the event carries it. */
function totals(payload: Obj): { total: Totals; turn: Totals | null } | null {
  const info = payload.info
  if (!isObj(info)) return null
  const total = parseTotals(info.total_token_usage)
  return total ? { total, turn: parseTotals(info.last_token_usage) } : null
}

const ZERO: Totals = { input: 0, cached: 0, output: 0, cacheWrite: 0 }
const FIELDS = ['input', 'cached', 'output', 'cacheWrite'] as const
const plus = (a: Totals, b: Totals): Totals => ({
  input: a.input + b.input,
  cached: a.cached + b.cached,
  output: a.output + b.output,
  cacheWrite: a.cacheWrite + b.cacheWrite,
})
const minus = (a: Totals, b: Totals): Totals => ({
  input: Math.max(0, a.input - b.input),
  cached: Math.max(0, a.cached - b.cached),
  output: Math.max(0, a.output - b.output),
  cacheWrite: Math.max(0, a.cacheWrite - b.cacheWrite),
})
/** True when any counter went down: each one only grows within a segment. */
const dropped = (now: Totals, prev: Totals) => FIELDS.some((k) => now[k] < prev[k])

/**
 * What each event adds, by index. `total_token_usage` is cumulative per segment: every field, cached input
 * included, only grows until the Host starts a new segment, where they all start again from zero. A subagent's
 * file starts from its parent's running total. So the first event adds its total minus the starting baseline
 * (that total minus the first turn's own usage, zero for an ordinary session), an event where any field went
 * down starts a new segment and adds its whole total, and any other event adds its growth. Every field of every
 * increment is therefore zero or more, and any run of events sums to exactly what it added.
 */
export function fileDeltas(events: { total: Totals; turn: Totals | null }[]): Totals[] {
  if (events.length === 0) return []
  const first = events[0]!
  const baseline = first.turn ? minus(first.total, first.turn) : ZERO
  const out = [minus(first.total, baseline)]
  let prev = first.total
  for (let i = 1; i < events.length; i++) {
    const e = events[i]!
    out.push(dropped(e.total, prev) ? minus(e.total, ZERO) : minus(e.total, prev))
    prev = e.total
  }
  return out
}

/** Tokens one whole rollout file adds: the sum of its fileDeltas. */
export function fileTokens(events: { total: Totals; turn: Totals | null }[]): Totals | null {
  if (events.length === 0) return null
  return fileDeltas(events).reduce(plus, ZERO)
}

interface RolloutContext {
  at: number
  model?: string
  effort?: string
}

/** WHY: persists only delta-encoded event increments, non-event timestamps and latest context (drops dead cumulative totals). */
type PackedCodexUsage = [
  hasTokenCount: 0 | 1,
  t0: number,
  packedEvents: string | number[],
  extraTimes: number[],
  context: RolloutContext | null,
]

interface DecodedCodexUsage {
  hasTokenCount: boolean
  count: number
  at: Float64Array
  input: Float64Array
  cached: Float64Array
  output: Float64Array
  cacheWrite: Float64Array
  extraTimes: number[]
  context: RolloutContext | null
}

const failedUsage = new WeakSet<PackedCodexUsage>()
const decodedUsageCache = new WeakMap<PackedCodexUsage, DecodedCodexUsage>()

function decodeCodexUsage(packed: PackedCodexUsage): DecodedCodexUsage {
  const hit = decodedUsageCache.get(packed)
  if (hit) return hit
  const [hasTc, t0, packedEvents, extraTimes, context] = packed
  const nums = typeof packedEvents === 'string' ? decodeVarints(packedEvents) : packedEvents
  const count = (nums.length / 5) | 0
  const at = new Float64Array(count)
  const input = new Float64Array(count)
  const cached = new Float64Array(count)
  const output = new Float64Array(count)
  const cacheWrite = new Float64Array(count)
  let curT = t0
  let p = 0
  for (let i = 0; i < count; i++) {
    curT += nums[p++]!
    at[i] = curT
    input[i] = nums[p++]!
    cached[i] = nums[p++]!
    output[i] = nums[p++]!
    cacheWrite[i] = nums[p++]!
  }
  const decoded: DecodedCodexUsage = {
    hasTokenCount: hasTc === 1,
    count,
    at,
    input,
    cached,
    output,
    cacheWrite,
    extraTimes,
    context,
  }
  decodedUsageCache.set(packed, decoded)
  return decoded
}

async function fileUsage(file: string): Promise<PackedCodexUsage> {
  let hasTokenCount: 0 | 1 = 0
  const events: { at: number; total: Totals; turn: Totals | null }[] = []
  const extraTimes: number[] = []
  let context: RolloutContext | null = null
  // WHY: read both token_count and turn_context in a single chunked Buffer pass, skipping multi-MB response lines.
  const { failed } = await scanJsonlFile(
    file,
    (line) => {
      const hasToken = line.includes(B_TOKEN_COUNT)
      const hasTurn = line.includes(B_TURN_CONTEXT)
      if (!hasToken && !hasTurn) return
      let o: unknown
      try {
        o = JSON.parse(line.toString('utf8'))
      } catch {
        return
      }
      if (!isObj(o) || !isObj(o.payload)) return
      const at = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : Number.NaN
      if (!Number.isFinite(at)) return
      if (hasToken && o.payload.type === 'token_count') {
        hasTokenCount = 1
        const t = totals(o.payload)
        if (t) events.push({ at, ...t })
        else extraTimes.push(at)
      } else if (hasTurn && o.type === 'turn_context' && (!context || at >= context.at)) {
        const { model, effort } = o.payload
        context = {
          at,
          ...(typeof model === 'string' && model ? { model } : {}),
          ...(typeof effort === 'string' && effort ? { effort } : {}),
        }
      }
    },
    (head) => skipCodexLongLine(head, true, false),
  )
  const deltas = fileDeltas(events)
  let t0 = 0
  let prevT = 0
  let hasT0 = false
  let allInt = true
  const nums: number[] = []
  for (let i = 0; i < events.length; i++) {
    const at = Math.trunc(events[i]!.at)
    const d = deltas[i]!
    if (!hasT0) {
      hasT0 = true
      t0 = at
      prevT = at
    }
    const dt = at - prevT
    prevT = at
    if (
      allInt &&
      (!Number.isSafeInteger(d.input) ||
        !Number.isSafeInteger(d.cached) ||
        !Number.isSafeInteger(d.output) ||
        !Number.isSafeInteger(d.cacheWrite))
    )
      allInt = false
    nums.push(dt, d.input, d.cached, d.output, d.cacheWrite)
  }
  const packed: PackedCodexUsage = [
    hasTokenCount,
    t0,
    allInt ? encodeVarints(nums) : nums,
    extraTimes,
    context,
  ]
  if (failed) failedUsage.add(packed)
  return packed
}

/** Parsed token totals per Account directory; a rollout is read again only after it changed. */
export const codexUsageMemo = new FileMemo<PackedCodexUsage>({ name: 'codex-usage', version: 3, shard: true })

/**
 * Token totals for events in the last `days` x 24 h, from rollout files modified in that window (mtime only
 * picks which files to read). Each event counts its fileDeltas increment, so a long session resumed today
 * adds only its recent turns. `daily` spreads the same increments over local days.
 */
export async function readCodexUsage(dir: string, now: Date, days = USAGE_DAYS): Promise<UsageResult> {
  const end = now.getTime()
  const since = end - days * 24 * 60 * 60 * 1000
  const files = (await listRollouts(dir)).filter((f) => f.mtimeMs >= since)
  if (files.length === 0)
    return {
      status: 'unavailable',
      reason: 'no-session',
      detail: `no Codex session in the last ${days} days`,
    }
  let sessions = 0
  let sawTokenCount = false
  let sawTotals = false
  let last = Number.NEGATIVE_INFINITY
  let lastContextSeen: RolloutContext | null = null
  const daily = dailyBuckets(now, days)
  const addDay = fastDailyAdder(daily, now)
  const sum = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }
  const memo = codexUsageMemo.pass(dir)
  // WHY: parse cache misses concurrently while accumulating in exact newest-mtime-first order.
  const parsedFiles = await mapLimit(files, 8, (f) =>
    memo.get(
      f.path,
      f.stats,
      () => fileUsage(f.path),
      (v) => !failedUsage.has(v),
    ),
  )
  memo.done()
  for (const packed of parsedFiles) {
    const d = decodeCodexUsage(packed)
    if (d.hasTokenCount) sawTokenCount = true
    if (d.context?.model && d.context.at <= end && (!lastContextSeen || d.context.at >= lastContextSeen.at))
      lastContextSeen = d.context
    for (let i = 0; i < d.extraTimes.length; i++) {
      const at = d.extraTimes[i]!
      if (at <= end && at > last) last = at
    }
    if (d.count > 0) sawTotals = true
    let usedIn = 0
    let usedCached = 0
    let usedOut = 0
    let usedCw = 0
    let inWindow = false
    const { at: ats, input, cached, output, cacheWrite } = d
    for (let i = 0; i < d.count; i++) {
      const t = ats[i]!
      if (t <= end && t > last) last = t
      if (t < since || t > end) continue
      inWindow = true
      const inp = input[i]!
      const out = output[i]!
      const cw = cacheWrite[i]!
      usedIn += inp
      usedCached += cached[i]!
      usedOut += out
      usedCw += cw
      addDay(t, inp + out + cw)
    }
    if (!inWindow) continue
    sessions++
    const effCached = Math.min(usedCached, usedIn)
    sum.inputTokens += usedIn - effCached
    sum.cacheReadTokens += effCached
    sum.outputTokens += usedOut
    sum.cacheWriteTokens += usedCw
  }
  if (sessions === 0)
    return sawTokenCount && !sawTotals
      ? { status: 'unavailable', reason: 'unrecognized', detail: 'token_count events have no usable totals' }
      : { status: 'unavailable', reason: 'no-session', detail: `no Codex turn in the last ${days} days` }
  return {
    status: 'ok',
    days,
    sessions,
    ...sum,
    totalTokens: sum.inputTokens + sum.outputTokens + sum.cacheReadTokens + sum.cacheWriteTokens,
    daily: daily.daily,
    ...(Number.isFinite(last) ? { lastActivityAt: new Date(last).toISOString() } : {}),
    ...(lastContextSeen?.model ? { lastModel: lastContextSeen.model } : {}),
    ...(lastContextSeen?.effort ? { lastEffort: lastContextSeen.effort } : {}),
  }
}
