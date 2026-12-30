import type { QuotaResult, QuotaWindow } from '../types.ts'

/**
 * WHY: a Long Window warns later, since a full 5-hour window costs only about a fifth of a week: 87% of a
 * week still leaves several 5-hour windows of work (ADR-0062).
 */
export const QUOTA_FAIL_PERCENT = 85
export const QUOTA_WARN_PERCENT = 60
export const QUOTA_LONG_FAIL_PERCENT = 95
export const QUOTA_LONG_WARN_PERCENT = 85
export const LONG_WINDOW_MINUTES = 1440
export const TAKEOVER_GAP = 10

export function takeoverLimit(threshold: number): number {
  return Math.max(1, threshold - TAKEOVER_GAP)
}

export interface TakeoverLimits {
  short: number
  long: number
}

export function takeoverLimits(threshold: number): TakeoverLimits {
  return { short: takeoverLimit(threshold), long: Math.max(1, Math.min(100, threshold)) }
}

export const DEFAULT_TAKEOVER_LIMITS: TakeoverLimits = takeoverLimits(95)

const UNIT_MINUTES: Record<string, number> = { m: 1, h: 60, d: 1440, w: 10080 }

export function windowLength(w: { label?: string; windowMinutes?: number }): number {
  const minutes = Number(w.windowMinutes)
  if (Number.isFinite(minutes) && minutes > 0) return minutes
  const m = /^(\d+(?:\.\d+)?)\s*([mhdw])$/i.exec(String(w.label ?? '').trim())
  return m ? Number(m[1]) * UNIT_MINUTES[m[2]!.toLowerCase()]! : 0
}

export function isLongWindow(w: { label?: string; windowMinutes?: number }): boolean {
  return windowLength(w) > LONG_WINDOW_MINUTES
}

export function limitOf(w: { label?: string; windowMinutes?: number }, limits: TakeoverLimits): number {
  return isLongWindow(w) ? limits.long : limits.short
}

export const USAGE_DAYS = 7

export type QuotaLevel = 'ok' | 'warn' | 'fail'

export function quotaIsStale(
  quota: { observedAt: string; fetchError?: string },
  now: number,
  lastUseAt?: string | null,
): boolean {
  const at = Date.parse(quota.observedAt)
  if (quota.fetchError || !Number.isFinite(at) || at - now > 60_000) return true
  if (now - at <= 900_000) return false
  const used = lastUseAt ? Date.parse(lastUseAt) : Number.NaN
  // WHY: ADR-0164 a 5-hour window can fill in half an hour, so use after the reading makes it old before the hour is up.
  return Number.isFinite(used) ? used - at > 600_000 : now - at > 3600_000
}

export interface WindowAge {
  observedAt: string
  source: string
  /**
   * Old: the latest ask failed, the time cannot be read or lies ahead, it is over 15 minutes old and this computer
   * has used the login since, or over an hour old and its Usage cannot be read (`quotaIsStale`, ADR-0051, ADR-0164).
   */
  stale: boolean
  quiet: boolean
  showAge: boolean
}

export function windowAge(
  quota: { observedAt: string; source?: string; fetchError?: string },
  w: { observedAt?: string; source?: string } | null | undefined,
  now: number,
  lastUseAt?: string | null,
  everyMinutes?: number,
): WindowAge {
  const observedAt = w?.observedAt || quota.observedAt
  const source = w?.source || quota.source || ''
  const stale = quotaIsStale({ observedAt, fetchError: quota.fetchError }, now, lastUseAt)
  const age = now - Date.parse(observedAt)
  const every = Number(everyMinutes)
  return {
    observedAt,
    source,
    stale,
    quiet: !stale && age > 3600_000,
    showAge: stale || (Number.isFinite(every) && every > 0 && age > every * 60_000),
  }
}

export function quotaAge(
  quota: {
    observedAt: string
    source?: string
    fetchError?: string
    windows?: readonly { observedAt?: string; source?: string }[]
  },
  now: number,
  lastUseAt?: string | null,
  everyMinutes?: number,
): WindowAge {
  const list = quota.windows?.length ? quota.windows : [null]
  let out: WindowAge | undefined
  for (const w of list) {
    const a = windowAge(quota, w, now, lastUseAt, everyMinutes)
    if (!out) {
      out = a
      continue
    }
    const at = Date.parse(a.observedAt)
    const best = Date.parse(out.observedAt)
    const older = Number.isFinite(best) && !(at >= best)
    out = {
      observedAt: older ? a.observedAt : out.observedAt,
      source: older ? a.source : out.source,
      stale: out.stale || a.stale,
      quiet: out.quiet || a.quiet,
      showAge: out.showAge || a.showAge,
    }
  }
  return out!
}

export const LIMIT_RESET_EXPIRY_HOURS = 72

/**
 * WHY: a window past its reset time still counts: the numbers are read again before a spend (ADR-0072).
 * Self-contained, because the Panel inlines this function's source.
 */
export function limitResetOffer(
  quota:
    | {
        windows?: readonly { label?: string; name?: string; windowMinutes?: number; usedPercent: number }[]
        limitResets?: { available: number; nextExpiresAt?: string }
      }
    | null
    | undefined,
  kind: 'use' | 'page',
  now: number,
  warn: { short: number; long: number },
): { tight: number[]; expiring: boolean } | null {
  if (!quota) return null
  const stock = quota.limitResets
  if (kind === 'use' && !(stock && stock.available > 0)) return null
  const minutes = (w: { label?: string; windowMinutes?: number }) => {
    const n = Number(w.windowMinutes)
    if (Number.isFinite(n) && n > 0) return n
    const m = /^(\d+(?:\.\d+)?)\s*([mhdw])$/i.exec(String(w.label ?? '').trim())
    return m ? Number(m[1]) * ({ m: 1, h: 60, d: 1440, w: 10080 }[m[2]!.toLowerCase()] ?? 0) : 0
  }
  const tight: number[] = []
  ;(quota.windows ?? []).forEach((w, i) => {
    if (kind === 'use' && w.name) return
    if ((Number(w.usedPercent) || 0) >= (minutes(w) > 1440 ? warn.long : warn.short)) tight.push(i)
  })
  const expires = kind === 'use' && stock?.nextExpiresAt ? Date.parse(stock.nextExpiresAt) : Number.NaN
  const expiring = Number.isFinite(expires) && expires > now && expires - now <= 72 * 3600_000
  return tight.length || expiring ? { tight, expiring } : null
}

export function quotaLevel(usedPercent: number, long = false): QuotaLevel {
  if (usedPercent >= (long ? QUOTA_LONG_FAIL_PERCENT : QUOTA_FAIL_PERCENT)) return 'fail'
  if (usedPercent >= (long ? QUOTA_LONG_WARN_PERCENT : QUOTA_WARN_PERCENT)) return 'warn'
  return 'ok'
}

export function windowLevel(w: { label?: string; windowMinutes?: number; usedPercent: number }): QuotaLevel {
  return quotaLevel(w.usedPercent, isLongWindow(w))
}

const LEVEL_RANK: Record<QuotaLevel, number> = { ok: 0, warn: 1, fail: 2 }

export function worseLevel(a: QuotaLevel, b: QuotaLevel): QuotaLevel {
  return LEVEL_RANK[b] > LEVEL_RANK[a] ? b : a
}

export function bindingWindow<W extends { label?: string; windowMinutes?: number; usedPercent: number }>(
  windows: readonly W[],
): W | undefined {
  let best: W | undefined
  let bestShare = -1
  for (const w of windows) {
    const share = w.usedPercent / (isLongWindow(w) ? QUOTA_LONG_FAIL_PERCENT : QUOTA_FAIL_PERCENT)
    if (share > bestShare) {
      best = w
      bestShare = share
    }
  }
  return best
}

export function limitUse(
  quota: QuotaResult | undefined,
  now: Date,
  limits: TakeoverLimits,
  quotaGroup?: string,
): { percent: number; window: QuotaWindow | null } | null {
  const windows = openWindows(quota, now, quotaGroup)
  if (windows === null) return null
  let best: { percent: number; window: QuotaWindow | null } = { percent: 0, window: null }
  for (const w of windows) {
    const percent = Math.round((w.usedPercent / limitOf(w, limits)) * 1000) / 10
    if (best.window === null || percent > best.percent) best = { percent, window: w }
  }
  return best
}

/** WHY: true once a real reset time has passed; unreadable or Unix-epoch-0 (unstarted) timestamps never count as reset. */
export function windowReset(resetsAt: string, now: Date): boolean {
  const t = Date.parse(resetsAt)
  return Number.isFinite(t) && t > 0 && t <= now.getTime()
}

/**
 * WHY: a Launch whose model is known stops at that model's own window too (Claude's `Fable` week), so that window
 * counts for it like the plan-wide ones; a name counts when each of its words is one of the model's (ADR-0145).
 */
export function quotaForModel(quota: QuotaResult, model: string | undefined): QuotaResult {
  if (quota.status !== 'ok' || !model) return quota
  const words = new Set(nameWords(model))
  const windows = quota.windows.map((w) => {
    const name = nameWords(w.name ?? '')
    if (!name.length || !name.every((x) => words.has(x))) return w
    const { name: shown, ...rest } = w
    return { ...rest, windowMinutes: windowLength(w), label: `${shown} ${w.label}` }
  })
  return { ...quota, windows }
}

const nameWords = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

/** WHY: shared matcher so unnamed plan-wide windows stay default while per-group Families rank one primary group (ADR-0091). */
export function matchesQuotaWindow(w: { name?: string }, quotaGroup?: string): boolean {
  const wanted = quotaGroup?.trim().toLowerCase()
  if (!wanted) return !w.name
  return typeof w.name === 'string' && w.name.trim().toLowerCase() === wanted
}

/** WHY: a window with a `name` covers only some models, so it counts only when `quotaGroup` selects it. */
export function quotaPressure(quota: QuotaResult | undefined, now: Date, quotaGroup?: string): number | null {
  const windows = openWindows(quota, now, quotaGroup)
  if (windows === null) return null
  let max = 0
  for (const w of windows) max = Math.max(max, w.usedPercent)
  return max
}

export function openWindows(
  quota: QuotaResult | undefined,
  now: Date,
  quotaGroup?: string,
): QuotaWindow[] | null {
  if (quota?.status !== 'ok') return null
  const windows = quota.windows.filter((w) => matchesQuotaWindow(w, quotaGroup))
  if (windows.length === 0) return null
  return windows
    .filter((w) => !windowReset(w.resetsAt, now))
    .map((w) => ({ ...w, usedPercent: Math.min(100, Number(w.usedPercent) || 0) }))
}
