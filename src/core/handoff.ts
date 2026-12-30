import type { Account, LoginProblem, LoginState, QuotaResult, QuotaWindow } from '../types.ts'
import {
  DEFAULT_TAKEOVER_LIMITS,
  isLongWindow,
  limitOf,
  limitUse,
  matchesQuotaWindow,
  openWindows,
  quotaForModel,
  quotaPressure,
  type TakeoverLimits,
  windowReset,
} from './quota-levels.ts'

export type HandoffState = 'ready' | 'unknown' | 'api' | 'full' | 'logged-out'

export interface HandoffCandidate {
  ref: string
  name: string
  isMain: boolean
  kind: Account['kind']
  login: LoginState | 'not-needed'
  loginProblem?: LoginProblem
  quota: QuotaResult
  /** The model this start would run there, when the start's Host arguments name one: its own window counts too (ADR-0145). */
  model?: string
  sameLogin?: readonly string[]
  /** Its own Live Sessions now (ADR-0083); the ranking sums them over its Same Login. Left out: none. */
  liveSessions?: number
}

/**
 * A Pick Record (ADR-0083): a pick that just started `ref`, with the Live Sessions its login had then. Until the
 * login's Live Sessions rise above `liveAtPick` or `PICK_RECORD_MS` pass, it counts as one Live Session of that login.
 */
export interface PickRecord {
  ref: string
  at: string
  liveAtPick: number
}

export const PICK_RECORD_MS = 120_000
export const EXPIRING_HOURS = 24
export const EXPIRING_MIN_ROOM = 10

export interface HandoffSkip {
  reason: 'login-expired'
  command: string
}

export interface HandoffEntry {
  ref: string
  kind: Account['kind']
  state: HandoffState
  pressure: number | null
  limitUse: number | null
  window?: { label: string; usedPercent: number; limit: number }
  windows?: { label: string; usedPercent: number; resetsAt: string }[]
  resetsAt?: string
  observedAt?: string
  quotaFrom?: string
  sameLoginAs?: string
  /** For `full`: the model whose own window alone makes it so; another model could start there (ADR-0145). */
  modelFull?: string
  /**
   * For a start that names no model: a model whose own window is at its limit here (`Fable`). The Account ranks after
   * the ones where every model has room, and can still be picked (ADR-0145).
   */
  modelSpent?: string
  skip?: HandoffSkip
  /**
   * The Live Sessions of its Same Login group, its unexpired Pick Records included (ADR-0083). A `ready` Account
   * ranks by its Room per Session: (100 − `limitUse`) / (`liveSessions` + 1).
   */
  liveSessions: number
  /**
   * For `ready`: its counted Long Window that resets within 24 hours (the soonest), whose room would be lost at the
   * reset, so the Account goes before every other `ready` one (ADR-0083).
   */
  expiring?: { label: string; usedPercent: number; resetsAt: string }
}

export interface HandoffPlan {
  family: string
  from?: string
  pick: string | null
  accounts: HandoffEntry[]
  hasQuota: boolean
  tight?: { limit: number; longLimit: number }
  earliestReset?: { ref: string; at: string }
  /**
   * Why a `ready` pick goes first (ADR-0083): `expiring`, its weekly room resets within 24 hours; `room`, it has the
   * most Room per Session.
   */
  reason?: 'expiring' | 'room'
}

const ORDER: Record<HandoffState, number> = { ready: 0, unknown: 1, api: 2, full: 3, 'logged-out': 4 }
const resetTime = (e: HandoffEntry) => (e.resetsAt ? Date.parse(e.resetsAt) : Number.POSITIVE_INFINITY)

function lastReset(
  quota: QuotaResult,
  now: Date,
  level: (w: QuotaWindow) => number,
  quotaGroup?: string,
): number | undefined {
  let last: number | undefined
  if (quota.status === 'ok')
    for (const w of quota.windows) {
      const t = Date.parse(w.resetsAt)
      if (
        matchesQuotaWindow(w, quotaGroup) &&
        w.usedPercent >= level(w) &&
        !windowReset(w.resetsAt, now) &&
        Number.isFinite(t)
      )
        last = Math.max(last ?? t, t)
    }
  return last
}

const spentModel = (quota: QuotaResult, now: Date, limits: TakeoverLimits): string | undefined =>
  quota.status === 'ok'
    ? quota.windows.find(
        (w) => w.name && w.usedPercent >= limitOf(w, limits) && !windowReset(w.resetsAt, now),
      )?.name
    : undefined

const lastResortOk = (e: HandoffEntry) =>
  e.state === 'full' && !blocked(e) && e.pressure !== null && e.pressure < 100

export const blocked = (e: HandoffEntry): boolean => Boolean(e.sameLoginAs || e.skip)

function entry(
  c: HandoffCandidate,
  now: Date,
  limits: TakeoverLimits,
  lastResort: boolean,
  liveSessions: number,
  quotaGroup?: string,
): HandoffEntry {
  const pressure = quotaPressure(c.quota, now, quotaGroup)
  const use = limitUse(c.quota, now, limits, quotaGroup)
  const open = openWindows(c.quota, now, quotaGroup)
  const base = {
    ref: c.ref,
    kind: c.kind,
    pressure,
    limitUse: use?.percent ?? null,
    liveSessions,
    ...(use?.window
      ? {
          window: {
            label: use.window.label,
            usedPercent: Math.round(use.window.usedPercent),
            limit: limitOf(use.window, limits),
          },
        }
      : {}),
    ...(open?.length
      ? {
          windows: open.map((w) => ({
            label: w.label,
            usedPercent: Math.round(w.usedPercent),
            resetsAt: w.resetsAt,
          })),
        }
      : {}),
    ...(c.quota.status === 'ok' ? { observedAt: c.quota.observedAt } : {}),
    ...(c.quota.status === 'ok' && c.quota.from ? { quotaFrom: c.quota.from } : {}),
  }
  if (c.kind === 'api') return { ...base, state: 'api' }
  if (c.login === 'logged-out') return { ...base, state: 'logged-out' }
  return withSkip(c, stateOfQuota(c, base, pressure, now, limits, lastResort, quotaGroup))
}

/** ADR-0158: a sign-in sideby saw finish since counts as good until the Host says otherwise again. */
export const loginGone = (p: LoginProblem | undefined): boolean => p?.kind === 'expired' && !p.signedInAt

function withSkip(c: HandoffCandidate, e: HandoffEntry): HandoffEntry {
  return loginGone(c.loginProblem)
    ? { ...e, skip: { reason: 'login-expired', command: `sideby login ${c.ref}` } }
    : e
}

function stateOfQuota(
  c: HandoffCandidate,
  base: Omit<HandoffEntry, 'state'>,
  pressure: number | null,
  now: Date,
  limits: TakeoverLimits,
  lastResort: boolean,
  quotaGroup?: string,
): HandoffEntry {
  if (pressure === null) return { ...base, state: 'unknown' }
  const level = (w: QuotaWindow) => limitOf(w, limits)
  const open = openWindows(c.quota, now, quotaGroup)
  if (!open?.some((w) => w.usedPercent >= level(w))) {
    const roomy = open?.every((w) => level(w) - w.usedPercent >= EXPIRING_MIN_ROOM) ?? false
    const soon = roomy ? open?.filter((w) => isLongWindow(w) && expiresSoon(w.resetsAt, now)) : []
    const w = soon?.sort((a, b) => Date.parse(a.resetsAt) - Date.parse(b.resetsAt))[0]
    return {
      ...base,
      state: 'ready',
      ...(w
        ? { expiring: { label: w.label, usedPercent: Math.round(w.usedPercent), resetsAt: w.resetsAt } }
        : {}),
    }
  }
  const last = lastReset(c.quota, now, lastResort && pressure >= 100 ? () => 100 : level, quotaGroup)
  return { ...base, state: 'full', ...(last === undefined ? {} : { resetsAt: new Date(last).toISOString() }) }
}

function expiresSoon(resetsAt: string, now: Date): boolean {
  const t = Date.parse(resetsAt)
  return Number.isFinite(t) && t - now.getTime() <= EXPIRING_HOURS * 3_600_000
}

const groupOf = (c: HandoffCandidate | undefined, ref: string): string[] => [ref, ...(c?.sameLogin ?? [])]

export type LiveCounts = ReadonlyMap<string, number>

function groupLiveSessions(
  candidates: readonly HandoffCandidate[],
  counts?: LiveCounts,
): Map<string, number> {
  const own = counts ?? new Map(candidates.map((c) => [c.ref, c.liveSessions ?? 0]))
  return new Map(candidates.map((c) => [c.ref, groupOf(c, c.ref).reduce((n, r) => n + (own.get(r) ?? 0), 0)]))
}

// WHY: a time a little after `now` counts too: a peer may write its record after this caller read the clock.
export const pickRecordFresh = (at: string, now: Date): boolean => {
  const age = now.getTime() - Date.parse(at)
  return age > -PICK_RECORD_MS && age < PICK_RECORD_MS
}

export function activePicks(
  records: readonly PickRecord[],
  candidates: readonly HandoffCandidate[],
  now: Date,
  counts?: LiveCounts,
): PickRecord[] {
  const live = groupLiveSessions(candidates, counts)
  return records.filter((r) => {
    if (!pickRecordFresh(r.at, now)) return false
    const n = live.get(r.ref)
    return n === undefined || n <= r.liveAtPick
  })
}

// ADR-0083: Pick Records count too, and a new one keeps this load as `liveAtPick`: of two picks of one login
// that have not arrived yet, the first Session to show up then ends only the first record.
export function loginLoad(
  candidates: readonly HandoffCandidate[],
  picks: readonly PickRecord[],
  now: Date,
  counts?: LiveCounts,
): Map<string, number> {
  const live = groupLiveSessions(candidates, counts)
  const picked = new Map<string, number>()
  for (const r of activePicks(picks, candidates, now, counts)) picked.set(r.ref, (picked.get(r.ref) ?? 0) + 1)
  return new Map(
    candidates.map((c) => [
      c.ref,
      (live.get(c.ref) ?? 0) + groupOf(c, c.ref).reduce((n, r) => n + (picked.get(r) ?? 0), 0),
    ]),
  )
}

export const roomPerSession = (e: HandoffEntry): number => (100 - (e.limitUse ?? 0)) / (e.liveSessions + 1)

const compareNumericNames = new Intl.Collator(undefined, { numeric: true }).compare

export function planHandoff(
  family: string,
  candidates: readonly HandoffCandidate[],
  now: Date,
  /**
   * `limits`: the Takeover Limits, at or above which a window makes an Account full (default 85 for Short Windows and
   * 95 for Long ones, the limits at threshold 95).
   * `lastResort`: a start the user asks for; when no Subscription Account is `ready` or `unknown`, pick the full one
   * with the lowest Limit Use and no window used up, before any API Account (`tight` says so). Auto Handoff leaves it
   * off.
   * `picks`: Pick Records; the unexpired ones count as Live Sessions of their login (ADR-0083).
   * `live`: Live Sessions per Account, also of Accounts left out of `candidates`, for the Same Login sums.
   */
  opts: {
    includeApi?: boolean
    from?: string
    limits?: TakeoverLimits
    lastResort?: boolean
    picks?: readonly PickRecord[]
    live?: LiveCounts
    /** WHY: select a primary model-group window for Families without account-wide windows (ADR-0091). */
    quotaGroup?: string
    /**
     * WHY: an orchestrator's allow-list (`next --among`, ADR-0102). Only these refs are ranked or listed; the others
     * still count for the current Account's Same Login and for login loads.
     */
    among?: ReadonlySet<string>
  } = {},
): HandoffPlan {
  const limits = opts.limits ?? DEFAULT_TAKEOVER_LIMITS
  const current = opts.from ? candidates.find((c) => c.ref === opts.from) : undefined
  const byRef = new Map(candidates.map((c) => [c.ref, c]))
  const loads = loginLoad(candidates, opts.picks ?? [], now, opts.live)
  const load = (c: HandoffCandidate) => loads.get(c.ref) ?? 0
  const tie = (a: HandoffEntry, b: HandoffEntry) => {
    const x = byRef.get(a.ref)!
    const y = byRef.get(b.ref)!
    return Number(y.isMain) - Number(x.isMain) || compareNumericNames(x.name, y.name)
  }
  const rank = (e: HandoffEntry) => (opts.lastResort && lastResortOk(e) ? 1.5 : ORDER[e.state])
  const lastResort = (e: HandoffEntry) => Boolean(opts.lastResort) && lastResortOk(e)
  const onlyModelStops = (withModel: HandoffEntry, without: HandoffEntry) =>
    withModel.state === 'full' &&
    (without.state === 'ready' || (lastResort(without) && !lastResort(withModel)))
  const accounts = candidates
    .filter((c) => !opts.among || opts.among.has(c.ref))
    .map((c) => {
      const at = (quota: QuotaResult) =>
        entry({ ...c, quota }, now, limits, Boolean(opts.lastResort), load(c), opts.quotaGroup)
      const ranked = at(opts.quotaGroup ? c.quota : quotaForModel(c.quota, c.model))
      const spent = c.model || opts.quotaGroup ? undefined : spentModel(c.quota, now, limits)
      const e: HandoffEntry = {
        ...ranked,
        ...(c.model && onlyModelStops(ranked, at(c.quota)) ? { modelFull: c.model } : {}),
        ...(spent && c.kind !== 'api' ? { modelSpent: spent } : {}),
      }
      return current?.sameLogin?.includes(c.ref) ? { ...e, sameLoginAs: current.ref } : e
    })
    .sort(
      (a, b) =>
        Number(blocked(a)) - Number(blocked(b)) ||
        rank(a) - rank(b) ||
        Number(Boolean(a.modelSpent)) - Number(Boolean(b.modelSpent)) ||
        // Ready: weekly room about to be lost at its reset first, then the most Room per Session (ADR-0083).
        (a.state === 'ready' ? Number(Boolean(b.expiring)) - Number(Boolean(a.expiring)) : 0) ||
        (a.state === 'ready' ? roomPerSession(b) - roomPerSession(a) : 0) ||
        (rank(a) === 1.5 ? a.limitUse! - b.limitUse! : 0) ||
        (a.state === 'full' ? resetTime(a) - resetTime(b) || 0 : 0) ||
        tie(a, b),
    )
  const usable = (e: HandoffEntry) =>
    !blocked(e) &&
    (e.state === 'ready' ||
      e.state === 'unknown' ||
      (opts.lastResort && lastResortOk(e)) ||
      (e.state === 'api' && Boolean(opts.includeApi)))
  const chosen = accounts.find(usable)
  const pick = chosen?.ref ?? null
  const hasQuota = accounts.some((e) => e.state === 'ready' || e.state === 'full')
  const plan: HandoffPlan = { family, ...(current ? { from: current.ref } : {}), pick, accounts, hasQuota }
  if (chosen?.state === 'full') plan.tight = { limit: limits.short, longLimit: limits.long }
  if (chosen?.state === 'ready') plan.reason = chosen.expiring ? 'expiring' : 'room'
  if (pick === null) {
    const first = accounts.find((e) => e.state === 'full' && e.resetsAt && !e.skip)
    if (first?.resetsAt) plan.earliestReset = { ref: first.ref, at: first.resetsAt }
  }
  return plan
}
