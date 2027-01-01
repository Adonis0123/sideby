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
  loginProblem?: LoginProblem
  quota: QuotaResult
  model?: string
  identity?: AccountIdentity
  sameLogin?: readonly string[]
  installed: boolean
  receive: boolean
  resumesAtReset?: boolean
  liveSessions?: number
}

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

export type UsedAccount =
  | string
  | {
      ref: string
      window?: { resetsAt: string }
      startedAt?: string
      /**
       * Set by the Runtime: a Limit Reset the user confirmed was spent for this Account after the hop began, and the
       * Quota read that followed it is kept (ADR-0072, amending ADR-0060).
       */
      resetUsed?: boolean
    }

export interface UsedRule {
  out: Set<string>
  ifReady: Set<string>
}

export function stillUsed(origin: string, used: readonly UsedAccount[], now: Date): UsedRule {
  const latest = new Map<string, 'out' | 'back' | 'ifReady'>()
  for (const u of used) {
    if (typeof u === 'string') latest.set(u, 'out')
    else if (u.window === undefined) latest.set(u.ref, 'ifReady')
    else if (windowReset(u.window.resetsAt, now)) latest.set(u.ref, 'back')
    else latest.set(u.ref, u.resetUsed ? 'ifReady' : 'out')
  }
  latest.set(origin, 'out')
  const refs = (k: string) => new Set([...latest].flatMap(([ref, v]) => (v === k ? [ref] : [])))
  return { out: refs('out'), ifReady: refs('ifReady') }
}

const domain = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase()

export function sameOrganization(a?: AccountIdentity, b?: AccountIdentity): boolean {
  if (a?.org && b?.org) return a.org.toLowerCase() === b.org.toLowerCase()
  if (a?.email && b?.email) return domain(a.email) === domain(b.email)
  return true
}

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

function stateOf(c: SelectCandidate, s: HandoffSettings, now: Date, quotaGroup?: string): HandoffEntry {
  return planHandoff(c.family, [c], now, {
    includeApi: true,
    limits: takeoverLimits(s.threshold),
    ...(quotaGroup ? { quotaGroup } : {}),
  }).accounts[0]!
}

function familiesInOrder(s: HandoffSettings, candidates: readonly SelectCandidate[]): string[] {
  const seen = [...new Set(candidates.map((c) => c.family))]
  return [...new Set([...s.familyOrder.filter((f) => seen.includes(f)), ...seen])]
}

export function selectNext(input: {
  origin: SelectCandidate
  candidates: readonly SelectCandidate[]
  settings: HandoffSettings
  aliases: Readonly<Record<string, string>>
  used: readonly UsedAccount[]
  now: Date
  ahead?: boolean
  to?: string
  /** The user asked to hand over (`sideby handoff ready`): never wait for a reset (ADR-0018). */
  manual?: boolean
  /**
   * ADR-0174: the user picked `to` from a list that named the risk, so the rules for a move nobody watches
   * (`sameFamily`, `crossOrganization`) do not apply. Never set for a request an AI made.
   */
  byUser?: boolean
  /** ADR-0174: an AI named `to` from outside the session, so it has to be one Auto Handoff itself could pick. */
  byAi?: boolean
  loginLost?: boolean
  picks?: readonly PickRecord[]
}): HandoffDecision {
  const { origin, settings: s, now } = input
  const refOf = (name: string) => input.aliases[name] ?? name
  const byRef = new Map(input.candidates.map((c) => [c.ref, c]))
  if (input.to !== undefined) {
    const target = byRef.get(refOf(input.to))
    if (!target) return { kind: 'none', reason: `${input.to} is not an account sideby can find` }
    const allowed = new Set(s.crossOrganization.map(refOf))
    const d = toTarget(origin, target, s, allowed, now, input.byUser === true)
    const off = d.kind === 'pick' && input.byAi ? offForAi(input, target, refOf) : undefined
    return off ? { kind: 'none', reason: `${target.ref} may not take over: ${off}` } : d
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
  const expired = (c: SelectCandidate) => loginGone(c.loginProblem)
  for (const c of list)
    if (expired(c) && !sameLogin.has(c.ref) && c.ref !== origin.ref)
      skipped.push({
        ref: c.ref,
        reason: `its sign-in has expired; run \`sideby login ${c.ref}\` to use it again`,
      })
  const unsure = (c: SelectCandidate) =>
    used.ifReady.has(c.ref) && !['ready', 'full', 'logged-out'].includes(stateOf(c, s, now).state)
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

function offForAi(
  input: Parameters<typeof selectNext>[0],
  target: SelectCandidate,
  refOf: (name: string) => string,
): string | undefined {
  const { origin, settings: s, now } = input
  const family = s.families[origin.family]
  if (target.kind === 'api' && !s.api) return 'paying per request is off (`handoff.api`)'
  if (family?.policy === 'order') {
    if (!family.order.map(refOf).includes(target.ref))
      return `it is not in the order your Handoff Rules give (\`handoff.families.${origin.family}\`)`
  } else if (target.kind !== 'api' && target.family !== origin.family && !s.otherFamilies)
    return 'handing over to other AIs is off (`handoff.otherFamilies`)'
  const used = stillUsed(origin.ref, input.used, now)
  if (used.out.has(target.ref)) return 'this task already used it up, and its quota is not back yet'
  return used.ifReady.has(target.ref) && stateOf(target, s, now).state !== 'ready'
    ? 'this task already used it, and its quota is not known'
    : undefined
}

export type RefusalCode =
  | 'same-account'
  | 'same-login'
  | 'expired'
  | 'not-installed'
  | 'cannot-take-over'
  | 'same-ai-off'
  | 'other-organization'
  | 'full'
  | 'signed-out'

interface Refusal {
  code: RefusalCode
  text: string
}

function refusal(
  origin: SelectCandidate,
  target: SelectCandidate,
  s: HandoffSettings,
  allowed: ReadonlySet<string>,
  byUser: boolean,
): Refusal | null {
  const no = (code: RefusalCode, text: string): Refusal => ({ code, text })
  if (target.ref === origin.ref) return no('same-account', 'it is the account this session runs in')
  if (!loginGone(origin.loginProblem) && origin.sameLogin?.includes(target.ref))
    return no('same-login', `it is the same login as ${origin.ref}, so it shares the same quota`)
  if (loginGone(target.loginProblem))
    return no('expired', `its sign-in has expired; run \`sideby login ${target.ref}\` first`)
  if (!target.installed) return no('not-installed', 'its host is not installed')
  if (!target.receive) return no('cannot-take-over', 'it cannot take over a task')
  if (byUser) return null
  if (!s.sameFamily && target.family === origin.family && target.kind !== 'api')
    return no('same-ai-off', 'handing over within one host is off; turn on `handoff.sameFamily`')
  if (!allowed.has(target.ref) && !sameOrganization(origin.identity, target.identity))
    return no(
      'other-organization',
      `it is signed in to another organization; add it to \`handoff.crossOrganization\` to allow it`,
    )
  return null
}

function toTarget(
  origin: SelectCandidate,
  target: SelectCandidate,
  s: HandoffSettings,
  allowed: ReadonlySet<string>,
  now: Date,
  byUser: boolean,
): HandoffDecision {
  const why = refusal(origin, target, s, allowed, byUser)
  if (why) return { kind: 'none', reason: `${target.ref} may not take over: ${why.text}` }
  const e = stateOf(target, s, now)
  if (e.state === 'ready' || e.state === 'unknown' || e.state === 'api')
    return { kind: 'pick', ref: target.ref }
  return {
    kind: 'none',
    reason: `${target.ref} cannot take over now: ${e.state === 'full' ? `its quota${e.modelFull ? ` for ${e.modelFull}` : ''} is full${e.modelFull ? '; another model still has room, start it yourself' : ''}` : 'it is signed out'}`,
    ...(e.state === 'full' && e.resetsAt ? { earliestReset: { ref: target.ref, at: e.resetsAt } } : {}),
  }
}

/** ADR-0174: what the user should know before they pick this Account; shown, never a second confirmation. */
export type ChoiceWarning = 'same-ai' | 'other-organization' | 'paid'

export interface HandoffChoice {
  ref: string
  family: string
  kind: Account['kind']
  ok: boolean
  reason?: RefusalCode
  detail?: string
  usedPercent?: number
  resetsAt?: string
  organization?: string
  warnings: ChoiceWarning[]
}

/** ADR-0174: every other Account as the user's list shows it: the ones that can take over first, the most room first. */
export function handoffChoices(input: {
  origin: SelectCandidate
  candidates: readonly SelectCandidate[]
  settings: HandoffSettings
  now: Date
  /** The models whose Quota counts, where a Family has several (ADR-0096). */
  quotaGroup?: string
}): HandoffChoice[] {
  const { origin, settings: s, now } = input
  const choices = input.candidates
    .filter((c) => c.ref !== origin.ref)
    .map((c): HandoffChoice => {
      const e = stateOf(c, s, now, input.quotaGroup)
      const no = refusal(origin, c, s, new Set(), true)
      const other = !sameOrganization(origin.identity, c.identity)
      const organization = c.identity?.org ?? (c.identity?.email ? domain(c.identity.email) : undefined)
      const reason =
        no?.code ?? (e.state === 'full' ? 'full' : e.state === 'logged-out' ? 'signed-out' : undefined)
      const warnings: ChoiceWarning[] = [
        ...(c.kind !== 'api' && c.family === origin.family ? (['same-ai'] as const) : []),
        ...(other ? (['other-organization'] as const) : []),
        ...(c.kind === 'api' ? (['paid'] as const) : []),
      ]
      return {
        ref: c.ref,
        family: c.family,
        kind: c.kind,
        ok: reason === undefined,
        ...(reason ? { reason } : {}),
        ...(no ? { detail: no.text } : {}),
        ...(e.pressure === null ? {} : { usedPercent: Math.round(e.pressure) }),
        ...(e.resetsAt ? { resetsAt: e.resetsAt } : {}),
        ...(other && organization ? { organization } : {}),
        warnings: reason === undefined ? warnings : [],
      }
    })
  const rank = (c: HandoffChoice) => (c.ok ? (c.kind === 'api' ? 1 : 0) : 2)
  return choices.sort(
    (a, b) =>
      rank(a) - rank(b) || (a.usedPercent ?? 50) - (b.usedPercent ?? 50) || a.ref.localeCompare(b.ref),
  )
}
