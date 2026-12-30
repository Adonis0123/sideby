import type { TuningModel, TuningReason, TuningResult } from '../types.ts'

export const WEIGHT = { input: 1, cacheRead: 0.1, write5m: 1.25, write1h: 2, output: 5 } as const

export const MIN_COMPACT_WINDOW = 100_000
export const MAX_COMPACT_WINDOW = 1_000_000

// WHY: Claude Code 2.1.296 compacts after this silence at 200K+ tokens; `autoCompactWindow` has no say.
export const IDLE_AFTER_MS = 54 * 60_000
export const IDLE_MIN_CTX = 200_000
export const IDLE_OBSERVED_MS = 50 * 60_000

export const MIN_CALLS = 200

export const CANDIDATE_PERCENTS = [
  4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 35, 40, 50, 60, 70, 80, 90, 95,
] as const

const MIN_SAVING_PERCENT = 1

export interface Turn {
  ts: number
  ctx: number
  out: number
  write5m: number
  write1h: number
}

export interface Compaction {
  ts: number
  trigger: 'auto' | 'manual' | 'unknown'
  idle?: boolean
  pre: number
  post: number
}

export interface ModelRecords {
  model: string
  sessions: Turn[][]
  compactions: Compaction[]
  contextWindow: number
  defaultThreshold?: number | null
}

function median(values: readonly number[]): number | null {
  const len = values.length
  if (!len) return null
  if (len === 1) return values[0] ?? 0
  const v = Float64Array.from(values)
  v.sort()
  const mid = len >> 1
  return len % 2 ? (v[mid] ?? 0) : ((v[mid - 1] ?? 0) + (v[mid] ?? 0)) / 2
}

function writeWeight(t: Turn): number {
  const n = t.write5m + t.write1h
  return n > 0 ? (t.write5m * WEIGHT.write5m + t.write1h * WEIGHT.write1h) / n : WEIGHT.write5m
}

interface PreparedSession {
  firstCtx: number
  firstCost: number
  gs: Float64Array
  stepFixed: Float64Array
  longGap: Uint8Array
}

function prepareSession(turns: Turn[], idle: boolean): PreparedSession | null {
  const first = turns[0]
  if (!first) return null
  const len = turns.length - 1
  const growth: number[] = []
  for (let i = 1; i < turns.length; i++) {
    const d = (turns[i]?.ctx ?? 0) - (turns[i - 1]?.ctx ?? 0)
    if (d >= 0) growth.push(d)
  }
  const usual = median(growth) ?? 0
  const gs = new Float64Array(len)
  const stepFixed = new Float64Array(len)
  const longGap = new Uint8Array(len)
  for (let i = 1; i < turns.length; i++) {
    const t = turns[i]
    const prev = turns[i - 1]
    if (!t || !prev) continue
    const d = t.ctx - prev.ctx
    const g = d >= 0 ? d : usual
    const k = i - 1
    gs[k] = g
    stepFixed[k] = g * writeWeight(t) + t.out * WEIGHT.output
    longGap[k] = idle && t.ts - prev.ts >= IDLE_AFTER_MS ? 1 : 0
  }
  return {
    firstCtx: first.ctx,
    firstCost: first.ctx * writeWeight(first) + first.out * WEIGHT.output,
    gs,
    stepFixed,
    longGap,
  }
}

function replayPrepared(sessions: readonly PreparedSession[], threshold: number, post: number): number {
  const compactOverhead = post * WEIGHT.output + post * WEIGHT.write5m
  let total = 0
  for (let s = 0; s < sessions.length; s++) {
    const ps = sessions[s]!
    const gs = ps.gs
    const fixed = ps.stepFixed
    const gaps = ps.longGap
    const len = gs.length
    let ctx = ps.firstCtx
    let cost = ps.firstCost
    for (let i = 0; i < len; i++) {
      const g = gs[i]!
      if ((gaps[i] === 1 && ctx >= IDLE_MIN_CTX) || ctx + g >= threshold) {
        cost += ctx * WEIGHT.input + compactOverhead
        ctx = post + g
      } else {
        cost += ctx * WEIGHT.cacheRead
        ctx += g
      }
      cost += fixed[i]!
    }
    total += cost
  }
  return total
}

export function replay(sessions: Turn[][], threshold: number, post: number, idle: boolean): number {
  const prepared: PreparedSession[] = []
  for (const s of sessions) {
    const p = prepareSession(s, idle)
    if (p) prepared.push(p)
  }
  return replayPrepared(prepared, threshold, post)
}

const roundTokens = (n: number) => Math.round(n / 1000) * 1000

export interface SummarizeOptions {
  configured: number | null
  known: boolean
  mayRecommend: boolean
}

export function summarizeModel(rec: ModelRecords, o: SummarizeOptions): TuningModel {
  let calls = 0
  for (const s of rec.sessions) calls += s.length
  const pre: number[] = []
  const posts: number[] = []
  const autoPre: number[] = []
  let autoCount = 0
  let manualCount = 0
  let idleCount = 0
  let preMax = 0
  for (const c of rec.compactions) {
    if (c.trigger === 'auto') {
      autoCount++
      if (c.idle) idleCount++
      else if (c.pre > 0) autoPre.push(c.pre)
    } else if (c.trigger === 'manual') {
      manualCount++
    }
    if (c.pre > 0) {
      pre.push(c.pre)
      if (c.pre > preMax) preMax = c.pre
    }
    if (c.post > 0) posts.push(c.post)
  }
  const idleMode = idleCount > 0
  const usable =
    o.configured !== null && o.configured >= MIN_COMPACT_WINDOW && o.configured <= MAX_COMPACT_WINDOW
  const effective =
    usable && o.configured !== null
      ? Math.min(o.configured, rec.contextWindow)
      : (rec.defaultThreshold ?? median(autoPre))
  const base: TuningModel = {
    model: rec.model,
    calls,
    contextWindow: rec.contextWindow,
    configured: o.configured,
    effective: effective === null ? null : Math.round(effective),
    compactions: {
      total: rec.compactions.length,
      auto: autoCount,
      manual: manualCount,
      idle: idleCount,
      preTokensP50: pre.length ? Math.round(median(pre) as number) : null,
      preTokensMax: pre.length ? preMax : null,
    },
    suggestion: null,
    reason: 'observe-only',
  }
  const stop = (reason: TuningReason): TuningModel => ({ ...base, reason })
  if (!o.mayRecommend) return stop('observe-only')
  if (!o.known) return stop('unknown-model')
  if (calls < MIN_CALLS) return stop('insufficient-calls')
  const post = median(posts)
  if (post === null) return stop('no-compactions')

  const top = Math.min(rec.contextWindow, MAX_COMPACT_WINDOW)
  const candidates = new Set<number>([MIN_COMPACT_WINDOW])
  for (const pct of CANDIDATE_PERCENTS) candidates.add(roundTokens((rec.contextWindow * pct) / 100))
  const sizes = [...candidates].filter((t) => t >= MIN_COMPACT_WINDOW && t <= top).sort((x, y) => x - y)
  if (!sizes.length) return stop('no-optimum')
  const prepared: PreparedSession[] = []
  for (const s of rec.sessions) {
    const p = prepareSession(s, idleMode)
    if (p) prepared.push(p)
  }
  let best: { threshold: number; cost: number } | null = null
  let currentCost: number | undefined
  for (const threshold of sizes) {
    const cost = replayPrepared(prepared, threshold, post)
    if (effective !== null && threshold === effective) currentCost = cost
    if (!best || cost < best.cost || (cost === best.cost && threshold > best.threshold))
      best = { threshold, cost }
  }
  if (!best) return stop('insufficient-calls')
  if (effective === null)
    return {
      ...base,
      reason: 'suggested',
      suggestion: { threshold: best.threshold, savedPercent: null, savedWeighted: null },
    }
  const current = currentCost ?? replayPrepared(prepared, effective, post)
  const saved = current - best.cost
  const percent = current > 0 ? (saved / current) * 100 : 0
  if (percent < MIN_SAVING_PERCENT) return stop('already-best')
  return {
    ...base,
    reason: 'suggested',
    suggestion: {
      threshold: best.threshold,
      savedPercent: Math.round(percent * 10) / 10,
      savedWeighted: Math.round(saved),
    },
  }
}

export function getOrCreate<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  const have = map.get(key)
  if (have !== undefined) return have
  const made = make()
  map.set(key, made)
  return made
}

export interface TuningOptions {
  configured: number | null
  known: (model: string) => boolean
  mayRecommend: boolean
}

export function tuningResult(days: number, records: ModelRecords[], o: TuningOptions): TuningResult {
  const models = records.map((rec) =>
    summarizeModel(rec, {
      configured: o.configured,
      known: o.known(rec.model),
      mayRecommend: o.mayRecommend,
    }),
  )
  models.sort((a, b) => b.calls - a.calls)
  return { status: 'ok', days, estimate: true, models }
}

export function groupSuggestion(
  entries: readonly { ref: string; tuning: TuningResult }[],
): { ref: string; model: string; threshold: number; savedPercent: number | null; calls: number } | null {
  let best: {
    ref: string
    model: string
    threshold: number
    savedPercent: number | null
    calls: number
  } | null = null
  for (const e of entries) {
    if (e.tuning.status !== 'ok') continue
    for (const m of e.tuning.models) {
      if (!m.suggestion) continue
      if (!best || m.calls > best.calls)
        best = {
          ref: e.ref,
          model: m.model,
          threshold: m.suggestion.threshold,
          savedPercent: m.suggestion.savedPercent,
          calls: m.calls,
        }
    }
  }
  return best
}

export interface TuneEntry {
  ref: string
  family: string
  tuning: TuningResult
}

export interface TuneGroup {
  outOfRange: boolean
  overrides: { model: string; value: number }[]
  file: string
  members: string[]
  target: string
  current: number | null
  pick: { ref: string; model: string; threshold: number; savedPercent: number | null; calls: number } | null
  undo: { value: number | null; previous: number | null } | null
}
