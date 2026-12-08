// Estimates the cheapest Compaction Threshold for one model from its recorded turns (spec §3.18). Pure: no I/O,
// no clock. A different threshold changes the summary and what is left after compaction, which the records cannot
// show, so everything here is an estimate that replays the recorded growth against a candidate threshold.
import type { TuningModel, TuningReason, TuningResult } from '../types.ts'

/** Relative cost of a token, input = 1. These are Anthropic's published multipliers, not prices (spec §3.18). */
export const WEIGHT = { input: 1, cacheRead: 0.1, write5m: 1.25, write1h: 2, output: 5 } as const

/**
 * The sizes Claude Code accepts for the auto-compact window: 100K to 1M tokens, never above the model's context
 * window (https://code.claude.com/docs/en/model-config#set-the-auto-compact-window).
 */
export const MIN_COMPACT_WINDOW = 100_000
export const MAX_COMPACT_WINDOW = 1_000_000

/**
 * Claude Code compacts a conversation on its own when it has sat idle for about 90% of the one-hour prompt cache
 * and holds at least 200K tokens (read from Claude Code 2.1.296 and matched against real logs: 30 of 31 automatic
 * compactions came after 54-55 minutes of silence and none was smaller than 202K). `autoCompactWindow` does not
 * control it. A compaction after this much silence is recorded as `idle`.
 */
export const IDLE_AFTER_MS = 54 * 60_000
export const IDLE_MIN_CTX = 200_000
/**
 * How long a silence must be to call a logged compaction `idle`. Deliberately a little below `IDLE_AFTER_MS`, since the log
 * only has the timestamp of the last message. Replaying with 45, 50 or 54 minutes gave the same simulated counts on real
 * logs, so the difference does not matter; why the replay finds fewer idle compactions than were logged is not this.
 */
export const IDLE_OBSERVED_MS = 50 * 60_000

/** A model with fewer turns than this in the window gets no suggestion. */
export const MIN_CALLS = 200

/** Candidate thresholds as a share of the model's context window. */
export const CANDIDATE_PERCENTS = [
  4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 35, 40, 50, 60, 70, 80, 90, 95,
] as const

/** A suggestion must save at least this share against the current threshold; otherwise it is already the best. */
const MIN_SAVING_PERCENT = 1

/** One assistant turn: the whole context it ran with, what it wrote, and what it added to the prompt cache. */
export interface Turn {
  ts: number
  /** `input + cache read + cache write` tokens of the turn. */
  ctx: number
  out: number
  write5m: number
  write1h: number
}

/** One compaction the Host recorded. */
export interface Compaction {
  ts: number
  trigger: 'auto' | 'manual' | 'unknown'
  /** Claude Code did it by itself after the conversation sat idle (not because a size was reached). */
  idle?: boolean
  pre: number
  post: number
}

export interface ModelRecords {
  model: string
  /** Turns of this model per session, each in time order. */
  sessions: Turn[][]
  compactions: Compaction[]
  contextWindow: number
  /** Where the Host compacts when nothing is set (documented), or null when that is not known. */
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

/** WHY: precomputes per-session growth, median, write weights and idle-gap flags once across all candidate thresholds. */
function prepareSession(turns: Turn[], idle: boolean): PreparedSession | null {
  const first = turns[0]
  if (!first) return null
  const len = turns.length - 1
  const growth: number[] = []
  for (let i = 1; i < turns.length; i++) {
    const d = (turns[i]?.ctx ?? 0) - (turns[i - 1]?.ctx ?? 0)
    if (d >= 0) growth.push(d)
  }
  // A recorded drop means the Host compacted there; what the turn then added is unknown, so use the usual growth.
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
    // Long silence with a big context: Claude Code compacts by itself, whatever the threshold is.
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

/** Weighted cost of the prepared sessions if the Host compacted whenever the context reached `threshold`. */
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
        // The whole context goes in as input, a summary of about `post` tokens comes out, and the next turn
        // writes that summary to the cache again.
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

/** Weighted cost of the sessions at a threshold. Exported for the tests of the engine. */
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
  /** The Account's configured threshold in tokens; null is the Host default. */
  configured: number | null
  /** The model's cost weights are known (a Claude model), so a suggestion is possible. */
  known: boolean
  /** The Family may suggest at all (Codex only observes). */
  mayRecommend: boolean
}

export function summarizeModel(rec: ModelRecords, o: SummarizeOptions): TuningModel {
  let calls = 0
  for (const s of rec.sessions) calls += s.length
  const pre: number[] = []
  const posts: number[] = []
  // Threshold-triggered compactions only: the idle ones say nothing about the size Claude Code was set to.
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
  // Replay idle compaction too once the records show Claude Code doing it for this Account.
  const idleMode = idleCount > 0
  // What is in effect: the configured size, else where Claude Code compacts by default, else what it did.
  // A size outside 100K-1M is not one Claude Code runs with (the documentation does not say what it does with it),
  // so it is not taken as the baseline.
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
  // What is left after a compaction can only be read from compactions the Host recorded.
  const post = median(posts)
  if (post === null) return stop('no-compactions')

  // Only sizes Claude Code accepts: the lowest allowed one is always a candidate.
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
    // On a tie the larger threshold wins: fewer compactions for the same cost.
    if (!best || cost < best.cost || (cost === best.cost && threshold > best.threshold))
      best = { threshold, cost }
  }
  if (!best) return stop('insufficient-calls')
  // The lowest allowed size can still be the cheapest: that is a real answer, "as low as Claude Code lets you".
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
  /** The Account's configured threshold in tokens; null is the Host default. */
  configured: number | null
  /** Whether a model's cost weights are known (spec §3.18); an unknown model gets no suggestion. */
  known: (model: string) => boolean
  /** The Family may suggest at all (Codex only observes). */
  mayRecommend: boolean
}

/** The whole result for an Account: every model summarized, the busiest first. */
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

/**
 * The one suggestion for Accounts that share a settings file: the busiest model across them that has one, with the
 * Account it was seen on. Their other numbers stay as information.
 */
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

/** One Account's result, as the Panel and `sideby tune` list it. */
export interface TuneEntry {
  ref: string
  family: string
  tuning: TuningResult
}

/** The Accounts that share one settings file: they get one suggestion and one thing to apply. */
export interface TuneGroup {
  /** The size in the file is outside what Claude Code accepts, so it cannot be offered again. */
  outOfRange: boolean
  /** Models that save an auto-compact size of their own, which wins over the file's size for them. */
  overrides: { model: string; value: number }[]
  /** The real settings file. */
  file: string
  members: string[]
  /** The member to ask for the change and the undo (the one the suggestion came from). */
  target: string
  /** The size in the file now, or null for the default. */
  current: number | null
  pick: { ref: string; model: string; threshold: number; savedPercent: number | null; calls: number } | null
  undo: { value: number | null; previous: number | null } | null
}
