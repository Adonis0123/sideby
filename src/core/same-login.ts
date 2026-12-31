import type { Account, AccountIdentity, QuotaResult } from '../types.ts'

export const SAME_LOGIN_FAMILIES: ReadonlySet<string> = new Set(['claude', 'codex', 'grok'])

// WHY: one email can have several Quotas: one per ChatGPT workspace (ADR-0028) or x.ai team (ADR-0037).
export const LOGIN_KEY_FAMILIES: ReadonlySet<string> = new Set(['codex', 'grok'])

// WHY: a Grok Build 2.0 Cursor sign-in stores no email, so its key tells the login by itself (ADR-0122).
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

// WHY: it holds the Login Key and the Identity, so only compare it inside the Runtime: never put it into an
// output, an error or a file as it is (a Limit Reset record keeps a salted digest, ADR-0072).
export function loginComparisonKey(m: Omit<LoginMember, 'ref'>): string | undefined {
  if (m.kind !== 'subscription') return undefined
  const email = norm(m.identity?.email)
  if (!email && m.loginKey?.startsWith(KEY_ALONE)) return JSON.stringify([m.family, '', '', m.loginKey])
  if (!email) return undefined
  const keyed = LOGIN_KEY_FAMILIES.has(m.family)
  if (keyed && !m.loginKey) return undefined
  return JSON.stringify([m.family, email, norm(m.identity?.org) ?? '', keyed ? m.loginKey : ''])
}

export function sameLoginGroups(members: readonly LoginMember[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const a of members) {
    const peers = members.filter((b) => isSameLogin(a, b)).map((b) => b.ref)
    if (peers.length) out.set(a.ref, peers)
  }
  return out
}

const RESETS_CARRY_MS = 60 * 60_000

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
