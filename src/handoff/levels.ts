// Hand-over Levels (spec §3.17 "交接档", ADR-0032): each Quota window hands over when it would not survive another
// turn like the run's recent ones. Pure, and a leaf module: the handoff hook runs on every tool call.
import type { PlanFile, RunState, WindowReading } from '../core/handoff-chain.ts'
import type { QuotaWindow } from '../types.ts'

export const TURNS_KEPT = 5
export const HEADROOM = 1.5
export const LEVEL_MAX = 99

type Levels = Pick<PlanFile, 'prepareAt' | 'threshold' | 'adaptive'>

export function handOverLevel(label: string, plan: Levels, state: RunState): number {
  const used = state.turnUse?.[label]
  if (plan.adaptive !== true || !used?.length) return plan.threshold
  const level = Math.floor(100 - HEADROOM * Math.max(...used))
  return Math.max(plan.prepareAt, Math.min(LEVEL_MAX, level))
}

export const reading = (w: QuotaWindow): WindowReading => ({
  label: w.label,
  usedPercent: w.usedPercent,
  resetsAt: w.resetsAt,
})

export function crossedWindow(
  windows: readonly QuotaWindow[],
  plan: Levels,
  state: RunState,
): WindowReading | undefined {
  let best: { w: QuotaWindow; past: number } | undefined
  for (const w of windows) {
    const past = w.usedPercent - handOverLevel(w.label, plan, state)
    if (past >= 0 && (!best || past > best.past)) best = { w, past }
  }
  return best && reading(best.w)
}

export function fullestWindow(windows: readonly QuotaWindow[]): WindowReading | undefined {
  let top: QuotaWindow | undefined
  for (const w of windows) if (!top || w.usedPercent > top.usedPercent) top = w
  return top && reading(top)
}

function sameWindow(a: string, b: string): boolean {
  const d = Math.abs(Date.parse(a) - Date.parse(b))
  return Number.isFinite(d) && d < 10 * 60_000
}

export function firstMark(state: RunState, windows: readonly QuotaWindow[]): RunState | undefined {
  if (state.turnMark || windows.length === 0) return undefined
  return {
    ...state,
    turnMark: Object.fromEntries(
      windows.map((w) => [w.label, { usedPercent: w.usedPercent, resetsAt: w.resetsAt }]),
    ),
  }
}

export function recordTurn(state: RunState, windows: readonly QuotaWindow[]): RunState {
  const turnUse: Record<string, number[]> = { ...state.turnUse }
  const turnMark: NonNullable<RunState['turnMark']> = {}
  for (const w of windows) {
    const before = state.turnMark?.[w.label]
    const grew = before && sameWindow(before.resetsAt, w.resetsAt) ? w.usedPercent - before.usedPercent : 0
    if (grew > 0) turnUse[w.label] = [...(turnUse[w.label] ?? []), grew].slice(-TURNS_KEPT)
    turnMark[w.label] = { usedPercent: w.usedPercent, resetsAt: w.resetsAt }
  }
  return { ...state, turnMark, turnUse }
}
