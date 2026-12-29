// Which Account an Auto Handoff moves on to (spec §3.17 "选号"). Pure: the Runtime gathers every Account's login,
// Quota and identity, this decides. Each Account's state and the pressure ranking come from `planHandoff` (§3.13).
import type { Account, AccountIdentity, LoginProblem, LoginState, QuotaResult } from '../types.ts'
import type { HandoffSettings } from './config.ts'
import { type HandoffEntry, loginGone, type PickRecord, planHandoff } from './handoff.ts'
import { quotaForModel, takeoverLimits, windowReset } from './quota-levels.ts'

export interface SelectCandidate {
  ref: string
  family: string
  name: string
  isMain: boolean
  kind: Account['kind']
  login: LoginState | 'not-needed'
  /** Its Expired Login (ADR-0071): such an Account never takes over. */
  loginProblem?: LoginProblem
  quota: QuotaResult
  /** The model the next session would run there, when its arguments name one (ADR-0145). */
  model?: string
  identity?: AccountIdentity
  /** The other Accounts of its Same Login (spec §3.21); they share its Quota. */
  sameLogin?: readonly string[]
  /** Whether the Account's Host is on PATH. */
  installed: boolean
  /** Whether its Family can start as the next Account (has `handoff`, and the run would be eligible). */
  receive: boolean
  /** A session stopped at the limit continues by itself at the reset (`FamilyHandoff.resumesAtReset`); set for the origin. */
  resumesAtReset?: boolean
  /** Its own Live Sessions now; a Family's ranking sums them over each Same Login (ADR-0083). */
  liveSessions?: number
}

/** An Account the Handoff Order lists that was left out, and why (spec §3.21). */
export interface SkippedAccount {
  ref: string
  reason: string
}

export type HandoffDecision =
  | { kind: 'pick'; ref: string; skipped?: SkippedAccount[] }
  | { kind: 'wait'; until: string }
  | {
      kind: 'none'
      reason: string
      earliestReset?: { ref: string; at: string }
      skipped?: SkippedAccount[]
    }

/**
 * An Account this chain already used: its ref, or its hop as `chain.json` keeps it, with the Quota window that made it
 * hand over (`ChainHop.window`).
 */
export type UsedAccount =
  | string
  | {
      ref: string
      window?: { resetsAt: string }
      /** When the hop began, as `chain.json` keeps it. */
      startedAt?: string
      /**
       * Set by the Runtime: a Limit Reset the user confirmed was spent for this Account after the hop began, and the
       * Quota read that followed it is kept (ADR-0072, amending ADR-0060).
       */
      resetUsed?: boolean
    }

/** What an automatic handoff does with the Accounts this chain already used (spec §3.17 "选号" 3, ADR-0060). */
export interface UsedRule {
  /** Left out: the origin, a bare ref, and an Account whose latest hop handed over for a window that has not reset. */
  out: Set<string>
  /**
   * Back only when its own Quota data shows it ready: its latest hop recorded no window (a manual handoff, an older
   * chain), or it handed over for a window that has not reset by itself but a Limit Reset was spent for it since.
   */
  ifReady: Set<string>
}

/**
 * Sorts the Accounts this chain used by their latest hop: one that handed over for a Quota window that has reset by
 * `now` may take over again like any other, one with no recorded window, or one a Limit Reset was spent for since
 * (`resetUsed`), only when it is `ready`, the rest stay out.
 * A bare ref stays out, and so does the origin.
 */
export function stillUsed(origin: string, used: readonly UsedAccount[], now: Date): UsedRule {
  const latest = new Map<string, 'out' | 'back' | 'ifReady'>()
  for (const u of used) {
    if (typeof u === 'string') latest.set(u, 'out')
    else if (u.window === undefined) latest.set(u.ref, 'ifReady')
    else if (windowReset(u.window.resetsAt, now)) latest.set(u.ref, 'back')
    // A confirmed Limit Reset may have emptied the window early: its Quota, read after the spend, decides.
    else latest.set(u.ref, u.resetUsed ? 'ifReady' : 'out')
  }
  latest.set(origin, 'out')
  const refs = (k: string) => new Set([...latest].flatMap(([ref, v]) => (v === k ? [ref] : [])))
  return { out: refs('out'), ifReady: refs('ifReady') }
}

const domain = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase()

/** Organizations when both have one, else email domains when both have one, else the same. */
export function sameOrganization(a?: AccountIdentity, b?: AccountIdentity): boolean {
  if (a?.org && b?.org) return a.org.toLowerCase() === b.org.toLowerCase()
  if (a?.email && b?.email) return domain(a.email) === domain(b.email)
  return true
}

/**
 * The latest reset of the origin's full windows, when they all reset in time to wait. Full means at the threshold;
 * `ahead` also counts the fullest window once it is past `prepareAt`, since it answers what happens when that window
 * reaches the threshold (spec §3.17 "选号" 1: plan.json and the Panel, decided before the moment comes).
 */
function waitUntil(
  origin: SelectCandidate,
  s: HandoffSettings,
  now: Date,
  ahead: boolean,
): string | undefined {
  // Waiting only makes sense when the session goes on by itself at the reset (ADR-0018).
  if (origin.quota.status !== 'ok' || s.waitIfResetWithinMinutes <= 0 || origin.resumesAtReset !== true)
    return undefined
  const { windows } = origin.quota
  const mine = quotaForModel(origin.quota, origin.model)
  // ADR-0145: with a model named, another model's window never decides the wait.
  const counted = origin.model && mine.status === 'ok' ? mine.windows.filter((w) => !w.name) : windows
  const open = counted.filter((w) => !windowReset(w.resetsAt, now))
  const top = Math.max(0, ...open.map((w) => w.usedPercent))
  let last: number | undefined
  for (const w of open) {
    if (w.usedPercent < s.threshold && !(ahead && w.usedPercent === top && top >= s.prepareAt)) continue
    const t = Date.parse(w.resetsAt)
    if (!Number.isFinite(t)) return undefined
    last = Math.max(last ?? t, t)
  }
  if (last === undefined || last - now.getTime() > s.waitIfResetWithinMinutes * 60_000) return undefined
  return new Date(last).toISOString()
}

/**
 * One candidate's §3.13 state; API accounts are pickable here, as the last resort. An Account with a window at or
 * above its Takeover Limit counts as full, so the next Account starts with room to work (spec §3.17 "接力规则").
 */
function stateOf(c: SelectCandidate, s: HandoffSettings, now: Date): HandoffEntry {
  return planHandoff(c.family, [c], now, { includeApi: true, limits: takeoverLimits(s.threshold) })
    .accounts[0]!
}

/** Families in the order `otherFamilies` tries them: `familyOrder` first, then the rest as the candidates come. */
function familiesInOrder(s: HandoffSettings, candidates: readonly SelectCandidate[]): string[] {
  const seen = [...new Set(candidates.map((c) => c.family))]
  return [...new Set([...s.familyOrder.filter((f) => seen.includes(f)), ...seen])]
}

export function selectNext(input: {
  origin: SelectCandidate
  candidates: readonly SelectCandidate[]
  settings: HandoffSettings
  /** Short command → Account ref, so lists may name either. */
  aliases: Readonly<Record<string, string>>
  /**
   * Accounts this chain already used, the origin included; one whose window has reset since may come back, and one
   * whose hop recorded no window when its Quota shows it ready.
   */
  used: readonly UsedAccount[]
  now: Date
  /** Decide now what happens when the origin's fullest window reaches the threshold (see `waitUntil`). */
  ahead?: boolean
  /**
   * `sideby handoff ready --to`: the only candidate, which may be an Account this chain already used (handing back to
   * an Account whose Quota came back); every other rule still applies.
   */
  to?: string
  /** The user asked to hand over (`sideby handoff ready`): never wait for a reset (ADR-0018). */
  manual?: boolean
  /** ADR-0158: the origin's sign-in is gone. */
  loginLost?: boolean
  /** Pick Records: the unexpired ones count as Live Sessions of their login when ranking (ADR-0083). */
  picks?: readonly PickRecord[]
}): HandoffDecision {
  const { origin, settings: s, now } = input
  const refOf = (name: string) => input.aliases[name] ?? name
  const byRef = new Map(input.candidates.map((c) => [c.ref, c]))
  if (input.to !== undefined) {
    const target = byRef.get(refOf(input.to))
    if (!target) return { kind: 'none', reason: `${input.to} is not an account sideby can find` }
    return toTarget(origin, target, s, new Set(s.crossOrganization.map(refOf)), now)
  }
  const lost = input.loginLost || loginGone(origin.loginProblem)
  const until = input.manual || lost ? undefined : waitUntil(origin, s, now, input.ahead === true)
  if (until) return { kind: 'wait', until }

  const allowed = new Set(s.crossOrganization.map(refOf))
  const used = stillUsed(origin.ref, input.used, now)
  const family = s.families[origin.family]

  const limits = takeoverLimits(s.threshold)
  const rank = (fam: string) =>
    planHandoff(
      fam,
      input.candidates.filter((c) => c.family === fam),
      now,
      { includeApi: true, limits, ...(input.picks ? { picks: input.picks } : {}) },
    ).accounts.map((e) => byRef.get(e.ref)!)
  let list: SelectCandidate[]
  if (family?.policy === 'order') {
    list = family.order.map(refOf).flatMap((r) => (byRef.has(r) ? [byRef.get(r)!] : []))
  } else {
    // The Family by §3.13's ranking; with `otherFamilies`, every other Family's subscriptions the same way, Family by
    // Family; API accounts last, the origin's Family first (spec §3.17 "接力规则").
    const families = familiesInOrder(s, input.candidates).filter((f) => f !== origin.family)
    const ranked = [origin.family, ...families].map((f) => ({ f, list: rank(f) }))
    list = [
      ...ranked[0]!.list.filter((c) => c.kind !== 'api'),
      ...(s.otherFamilies ? ranked.slice(1).flatMap((r) => r.list.filter((c) => c.kind !== 'api')) : []),
      ...ranked.flatMap((r) => r.list.filter((c) => c.kind === 'api')),
    ]
  }

  // The same login shares the origin's Quota, so taking over there gains nothing (spec §3.21).
  // WHY: each folder holds a sign-in of its own, so when this one's is gone another of the same login helps (ADR-0158).
  const sameLogin = new Set(lost ? [] : (origin.sameLogin ?? []))
  const skipped: SkippedAccount[] = list
    .filter((c) => sameLogin.has(c.ref))
    .map((c) => ({ ref: c.ref, reason: `same login as ${origin.ref}, so it shares the same quota` }))
  // An Expired Login cannot start a session, so it never takes over (ADR-0071).
  const expired = (c: SelectCandidate) => loginGone(c.loginProblem)
  for (const c of list)
    if (expired(c) && !sameLogin.has(c.ref) && c.ref !== origin.ref)
      skipped.push({
        ref: c.ref,
        reason: `its sign-in has expired; run \`sideby login ${c.ref}\` to use it again`,
      })
  // A used Account with no recorded window comes back only on Quota data that shows it ready: not on a guess
  // (`unknown`, an API account). It is still counted while full, so its reset can be named.
  const unsure = (c: SelectCandidate) =>
    used.ifReady.has(c.ref) && !['ready', 'full', 'logged-out'].includes(stateOf(c, s, now).state)
  // Could take over if the settings allowed it: another login, its Host installed and able to receive.
  const couldTake = (c: SelectCandidate) =>
    !sameLogin.has(c.ref) && !expired(c) && !used.out.has(c.ref) && !unsure(c) && c.installed && c.receive
  const allows = (c: SelectCandidate) =>
    // An API account pays per request, so it gets past no vendor's limit: sameFamily does not apply to it, but it
    // takes over only when the user allowed paying for it (`api`, ADR-0046).
    (c.kind === 'api' ? s.api : s.sameFamily || c.family !== origin.family) &&
    (allowed.has(c.ref) || sameOrganization(origin.identity, c.identity))
  const eligible = list.filter((c) => couldTake(c) && allows(c))
  for (const c of list)
    if (unsure(c) && !sameLogin.has(c.ref) && c.installed && c.receive && allows(c))
      skipped.push({
        ref: c.ref,
        reason: 'this chain already used it and its quota is not known, so it is not picked again',
      })
  const withSkipped = skipped.length ? { skipped } : {}
  const states = eligible.map((c) => ({ c, e: stateOf(c, s, now) }))
  const first =
    states.find(({ e }) => e.state === 'ready' || e.state === 'unknown') ??
    states.find(({ e }) => e.state === 'api')
  if (first) return { kind: 'pick', ref: first.c.ref, ...withSkipped }

  const full = states
    .filter(({ e }) => e.state === 'full' && e.resetsAt)
    .sort((a, b) => Date.parse(a.e.resetsAt!) - Date.parse(b.e.resetsAt!))[0]
  // Say what the user could allow, so "none" is never a dead end; only settings that would bring in an account
  // that can really take over.
  const notAllowed = [
    !s.sameFamily &&
    list.some((c) => c.family === origin.family && c.kind !== 'api' && c.ref !== origin.ref && couldTake(c))
      ? 'accounts of the same AI (`handoff.sameFamily`)'
      : null,
    !s.otherFamilies &&
    family?.policy !== 'order' &&
    input.candidates.some((c) => c.family !== origin.family && c.kind !== 'api' && couldTake(c))
      ? 'other AIs (`handoff.otherFamilies`)'
      : null,
    !s.api && list.some((c) => c.kind === 'api' && couldTake(c)) ? 'API accounts (`handoff.api`)' : null,
  ].filter(Boolean)
  const model = states.find(({ e }) => e.modelFull)?.e.modelFull
  const spent = model ? ` (for ${model}; another model still has room, start it yourself)` : ''
  const why = eligible.length
    ? `every account that may take over is full or signed out${spent}`
    : 'no account may take over'
  return {
    kind: 'none',
    reason: notAllowed.length ? `${why}; not allowed now: ${notAllowed.join(', ')}` : why,
    ...(full ? { earliestReset: { ref: full.c.ref, at: full.e.resetsAt! } } : {}),
    ...withSkipped,
  }
}

/** Why `target` may not take over from `origin`, or null when it may; the same rules as `selectNext` but `used`. */
function refusal(
  origin: SelectCandidate,
  target: SelectCandidate,
  s: HandoffSettings,
  allowed: ReadonlySet<string>,
): string | null {
  if (target.ref === origin.ref) return 'it is the account this session runs in'
  if (!loginGone(origin.loginProblem) && origin.sameLogin?.includes(target.ref))
    return `it is the same login as ${origin.ref}, so it shares the same quota`
  if (loginGone(target.loginProblem))
    return `its sign-in has expired; run \`sideby login ${target.ref}\` first`
  if (!target.installed) return 'its host is not installed'
  if (!target.receive) return 'it cannot take over a task'
  if (!s.sameFamily && target.family === origin.family && target.kind !== 'api')
    return 'handing over within one host is off; turn on `handoff.sameFamily`'
  if (!allowed.has(target.ref) && !sameOrganization(origin.identity, target.identity))
    return `it is signed in to another organization; add it to \`handoff.crossOrganization\` to allow it`
  return null
}

function toTarget(
  origin: SelectCandidate,
  target: SelectCandidate,
  s: HandoffSettings,
  allowed: ReadonlySet<string>,
  now: Date,
): HandoffDecision {
  const why = refusal(origin, target, s, allowed)
  if (why) return { kind: 'none', reason: `${target.ref} may not take over: ${why}` }
  const e = stateOf(target, s, now)
  if (e.state === 'ready' || e.state === 'unknown' || e.state === 'api')
    return { kind: 'pick', ref: target.ref }
  return {
    kind: 'none',
    reason: `${target.ref} cannot take over now: ${e.state === 'full' ? `its quota${e.modelFull ? ` for ${e.modelFull}` : ''} is full${e.modelFull ? '; another model still has room, start it yourself' : ''}` : 'it is signed out'}`,
    ...(e.state === 'full' && e.resetsAt ? { earliestReset: { ref: target.ref, at: e.resetsAt } } : {}),
  }
}
