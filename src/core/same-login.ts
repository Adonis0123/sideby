// Same Login (spec §3.21, ADR-0016): Subscription Accounts of one Family signed in as the same Identity share one
// vendor Quota. Pure: the Runtime gathers each Account's Identity and own Quota reading, this groups and picks.
import type { Account, AccountIdentity, QuotaResult } from '../types.ts'

/** Families whose Accounts can be a Same Login (ADR-0016, ADR-0028, ADR-0037). */
export const SAME_LOGIN_FAMILIES: ReadonlySet<string> = new Set(['claude', 'codex', 'grok'])

/**
 * Families whose Identity alone does not tell one Quota apart, so two Accounts also need equal Login Keys. Codex: one
 * email can belong to several ChatGPT workspaces, each with its own Quota (ADR-0028). Grok: one email
 * can sign in on its own or in an x.ai team (ADR-0037).
 */
export const LOGIN_KEY_FAMILIES: ReadonlySet<string> = new Set(['codex', 'grok'])

/**
 * The start of a Login Key that tells a login by itself, so two Accounts without an email still group by it: a Grok
 * Build 2.0 Cursor sign-in stores no email, and its key is the Cursor user id (ADR-0122). Other keys need an email.
 */
export const KEY_ALONE = 'alone:'

export interface LoginMember {
  ref: string
  family: string
  kind: Account['kind']
  identity?: AccountIdentity
  /** The opaque Login Key (ADR-0028), only for comparing here; never put into an output. */
  loginKey?: string
}

const norm = (s: string | undefined) => s?.trim().toLowerCase()

/**
 * Whether two Accounts are the same login: same Family (one that groups), both subscriptions, the same email, and the
 * same organization (both have one and it is equal, or neither has one). Without an email nothing groups, except in a
 * Login Key that starts with `KEY_ALONE`: two Accounts without an email group by equal keys of that kind. In a Family of
 * `LOGIN_KEY_FAMILIES` both must also have a Login Key, and the keys must be equal.
 */
export function isSameLogin(a: LoginMember, b: LoginMember): boolean {
  if (a.ref === b.ref || a.family !== b.family || !SAME_LOGIN_FAMILIES.has(a.family)) return false
  if (a.kind !== 'subscription' || b.kind !== 'subscription') return false
  const ea = norm(a.identity?.email)
  if (!ea && !norm(b.identity?.email) && a.loginKey?.startsWith(KEY_ALONE))
    return !!a.loginKey && a.loginKey === b.loginKey
  if (!ea || ea !== norm(b.identity?.email)) return false
  if (LOGIN_KEY_FAMILIES.has(a.family) && (!a.loginKey || a.loginKey !== b.loginKey)) return false
  return norm(a.identity?.org) === norm(b.identity?.org)
}

/**
 * Everything two Accounts must have equal to be the same login, as one string: the Family, the email, the
 * organization and, in a Family of `LOGIN_KEY_FAMILIES`, the Login Key. Undefined when the login cannot be told: not
 * a subscription, no email (and no Login Key that suffices alone), or no Login Key where one is needed. Any Family with an Identity has one, also one whose
 * Accounts never group. Only for comparing inside the Runtime: it holds the Login Key and the Identity, so it is
 * never put into an output, an error or a file as it is (a Limit Reset record keeps a salted digest of it, ADR-0072).
 */
export function loginComparisonKey(m: Omit<LoginMember, 'ref'>): string | undefined {
  if (m.kind !== 'subscription') return undefined
  const email = norm(m.identity?.email)
  if (!email && m.loginKey?.startsWith(KEY_ALONE)) return JSON.stringify([m.family, '', '', m.loginKey])
  if (!email) return undefined
  const keyed = LOGIN_KEY_FAMILIES.has(m.family)
  if (keyed && !m.loginKey) return undefined
  return JSON.stringify([m.family, email, norm(m.identity?.org) ?? '', keyed ? m.loginKey : ''])
}

/** Ref → the other refs of its Same Login, in the order given; Accounts without one are left out. */
export function sameLoginGroups(members: readonly LoginMember[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const a of members) {
    const peers = members.filter((b) => isSameLogin(a, b)).map((b) => b.ref)
    if (peers.length) out.set(a.ref, peers)
  }
  return out
}

/** How much older than the reading shown a count of Limit Resets from another reading of the login may be. */
const RESETS_CARRY_MS = 60 * 60_000

/**
 * The Quota an Account of a Same Login shows: the freshest `ok` reading of the group (its own wins a tie), marked
 * with `from` when it is another member's. Without any `ok` reading the Account keeps its own result.
 */
export function sharedQuota(
  ref: string,
  readings: ReadonlyMap<string, QuotaResult>,
  peers: readonly string[],
  localFallbackOnly = false,
): QuotaResult {
  const own = readings.get(ref) ?? { status: 'unavailable', reason: 'unrecognized' }
  let best: { ref: string; q: Extract<QuotaResult, { status: 'ok' }>; t: number; rank: number } | undefined
  for (const r of [ref, ...peers]) {
    const q = readings.get(r)
    if (q?.status !== 'ok') continue
    const t = Date.parse(q.observedAt)
    if (!Number.isFinite(t)) continue
    // A peer's replayed rollout must not overwrite an authoritative fetch either (ADR-0038).
    const rank = localFallbackOnly && q.fetched ? 1 : 0
    if (!best || rank > best.rank || (rank === best.rank && t > best.t)) best = { ref: r, q, t, rank }
  }
  if (!best) return own
  // The count of Limit Resets belongs to the login. A reading that does not tell it (kept by a sideby from before
  // the count was read, which may still run in an open session) takes the newest count another reading of the login
  // tells, while that count was read within the hour; it carries its own read time.
  let resets = best.q.limitResets
  if (!resets)
    for (const r of [ref, ...peers]) {
      const q = readings.get(r)
      const c = q?.status === 'ok' ? q.limitResets : undefined
      const at = Date.parse(c?.observedAt ?? '')
      if (!c || !(best.t - at <= RESETS_CARRY_MS)) continue
      if (!resets || at > Date.parse(resets.observedAt)) resets = c
    }
  const carried = resets && !best.q.limitResets ? { limitResets: resets } : {}
  if (best.ref === ref) return { ...own, ...carried }
  const { from: _from, ...reading } = best.q
  return { ...reading, ...carried, from: best.ref }
}

/**
 * The Accounts that add no Quota of their own: in each Same Login, every Account but the one kept. The kept one is
 * the first that works (signed in, not expired, not disabled), the Main Account first; when none works, the Main
 * Account or the first one given. The Main Account is never named: it cannot be removed. So the hint never suggests
 * removing the only Account of a login that still works.
 */
export function sameLoginExtras(
  accounts: readonly {
    ref: string
    isMain: boolean
    sameLogin?: readonly string[]
    login?: string
    loginProblem?: unknown
    disabled?: true
  }[],
): string[] {
  const works = (x: (typeof accounts)[number]) => x.login === 'logged-in' && !x.loginProblem && !x.disabled
  const out: string[] = []
  for (const a of accounts) {
    if (!a.sameLogin?.length || a.isMain) continue
    const group = accounts.filter((x) => x === a || a.sameLogin!.includes(x.ref))
    const order = [...group.filter((x) => x.isMain), ...group.filter((x) => !x.isMain)]
    const kept = order.find(works) ?? order[0]
    if (kept && kept.ref !== a.ref) out.push(a.ref)
  }
  return out
}
