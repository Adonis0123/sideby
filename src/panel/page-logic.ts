// Pure helpers for the Panel page. page-script.ts embeds them with Function.prototype.toString(), so the
// browser runs exactly the code these tests cover. Each function must be self-contained: no imports, no
// references to module scope or to each other except through parameters, and only type annotations as
// TypeScript (they are stripped by Node and by the build, leaving plain JavaScript).

import { networkDiagnoseTaskFacts } from 'network-portal'
import type { HandoffSettings } from '../core/config.ts'

export { networkDiagnoseTaskFacts }

/** The parts of a PanelAccount the helpers read. */
export interface LogicAccount {
  family: string
  name: string
  ref: string
  dir?: string
  isMain?: boolean
  kind?: string
  login?: string
  model?: string
  aliases?: string[]
  aliasArgs?: Record<string, string[]>
  identity?: { email?: string; org?: string }
  hostInstalled?: boolean
  error?: string
  quota?: {
    status: string
    windows?: { label: string; name?: string; windowMinutes: number; usedPercent: number; resetsAt: string }[]
    observedAt?: string
    plan?: string
    /** The Account the reading came from, when it is another Account of the same login (spec §3.21). */
    from?: string
  }
  /** The other Accounts of its Same Login (spec §3.21). */
  sameLogin?: string[]
  /** Its Expired Login (ADR-0071). */
  loginProblem?: { kind: string; since?: string; signedInAt?: string }
  usage?: LogicUsage
}

/** The parts of an Account's usage the helpers read. */
export interface LogicUsage {
  status: string
  sessions?: number
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  totalTokens?: number
  daily?: { date: string; totalTokens: number }[]
  lastActivityAt?: string
}

/** A short countdown such as `2h 05m`, `3d 4h` or `12m` (`2小时05分` in Chinese); fixed shape so it does not jump. */
export function formatDuration(ms: number, lang: string): string {
  const zh = lang === 'zh'
  if (!Number.isFinite(ms) || ms < 60000) return zh ? '不到1分钟' : '<1m'
  const total = Math.floor(ms / 60000)
  const d = Math.floor(total / 1440)
  const h = Math.floor((total % 1440) / 60)
  const m = total % 60
  const mm = String(m).padStart(2, '0')
  if (d > 0) return zh ? `${d}天${h}小时` : `${d}d ${h}h`
  if (h > 0) return zh ? `${h}小时${mm}分` : `${h}h ${mm}m`
  return zh ? `${m}分钟` : `${m}m`
}

/**
 * When a quota window resets, in words (spec §3.31): under 24 hours a countdown (`in 4h 20m`, `4小时20分后`); else
 * the next local calendar day (`tomorrow 4:59 PM`, `明天 16:59`), up to 6 days the weekday (`Wed 4:59 PM`, `周三
 * 16:59`), later the date (`Nov 11, 4:59 PM`, `11月11日 16:59`) with the year when it is not this year. One rule for
 * the menu bar, the Panel and the CLI. `timeZone` is for tests; the local zone otherwise. Times are composed by hand
 * from numbers, so ICU's spacing (a narrow no-break space before PM) never shows.
 */
export function resetWhen(resetsAt: string, now: number, lang: string, timeZone?: string): string {
  const zh = lang === 'zh'
  const at = Date.parse(resetsAt)
  if (!Number.isFinite(at)) return '?'
  // Decided on the exact difference, so 23 h 59 m 30 s is still a countdown, not tomorrow's date.
  if (at - now < 86_400_000) {
    const minutes = Math.min(1439, Math.max(1, Math.ceil((at - now) / 60000)))
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    if (zh) return h > 0 ? `${h}小时${m}分后` : `${m}分后`
    return h > 0 ? `in ${h}h ${m}m` : `in ${m}m`
  }
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  })
  const parts = (t: number) => {
    const p: Record<string, number> = {}
    for (const x of fmt.formatToParts(new Date(t))) if (x.type !== 'literal') p[x.type] = Number(x.value)
    return { y: p.year!, mo: p.month!, d: p.day!, h: p.hour! % 24, mi: p.minute! }
  }
  const r = parts(at)
  const n = parts(now)
  const dayOf = (x: { y: number; mo: number; d: number }) =>
    Math.round(Date.UTC(x.y, x.mo - 1, x.d) / 86400000)
  const days = dayOf(r) - dayOf(n)
  const mm = String(r.mi).padStart(2, '0')
  const time = zh
    ? `${String(r.h).padStart(2, '0')}:${mm}`
    : `${r.h % 12 || 12}:${mm} ${r.h < 12 ? 'AM' : 'PM'}`
  if (days === 1) return zh ? `明天 ${time}` : `tomorrow ${time}`
  const weekday = new Date(Date.UTC(r.y, r.mo - 1, r.d)).getUTCDay()
  if (days > 1 && days <= 6)
    return zh
      ? `周${'日一二三四五六'.charAt(weekday)} ${time}`
      : `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekday]} ${time}`
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][r.mo - 1]
  if (zh) return `${r.y !== n.y ? `${r.y}年` : ''}${r.mo}月${r.d}日 ${time}`
  return `${month} ${r.d}${r.y !== n.y ? `, ${r.y}` : ''}, ${time}`
}

/**
 * A reset time in full for hover text, such as `Wed, Nov 4, 4:59 PM` or `11月4日周三 16:59`, with the year when it is
 * not this year. `timeZone` is for tests.
 */
export function resetDate(resetsAt: string, now: number, lang: string, timeZone?: string): string {
  const zh = lang === 'zh'
  const at = Date.parse(resetsAt)
  if (!Number.isFinite(at)) return '?'
  const p: Record<string, number> = {}
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  })
  for (const x of fmt.formatToParts(new Date(at))) if (x.type !== 'literal') p[x.type] = Number(x.value)
  const y = p.year!
  const mo = p.month!
  const d = p.day!
  const h = p.hour! % 24
  const mm = String(p.minute!).padStart(2, '0')
  let thisYear = y
  for (const x of fmt.formatToParts(new Date(now))) if (x.type === 'year') thisYear = Number(x.value)
  const weekday = new Date(Date.UTC(y, mo - 1, d)).getUTCDay()
  if (zh)
    return `${y !== thisYear ? `${y}年` : ''}${mo}月${d}日周${'日一二三四五六'.charAt(weekday)} ${String(h).padStart(2, '0')}:${mm}`
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mo - 1]
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekday]
  return `${wd}, ${month} ${d}${y !== thisYear ? `, ${y}` : ''}, ${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`
}

/**
 * A Long Window: longer than one day (weekly, a billing period), from `windowMinutes` or else a label such as `7d`.
 * The page's copy of `isLongWindow` in core/quota-levels.ts; a test keeps the two equal.
 */
export function longWindow(w: { label?: string; windowMinutes?: number }): boolean {
  let minutes = Number(w.windowMinutes)
  if (!(Number.isFinite(minutes) && minutes > 0)) {
    const m = /^(\d+(?:\.\d+)?)\s*([mhdw])$/i.exec(String(w.label ?? '').trim())
    const units: Record<string, number> = { m: 1, h: 60, d: 1440, w: 10080 }
    minutes = m ? Number(m[1]) * units[m[2]!.toLowerCase()]! : 0
  }
  return minutes > 1440
}

/**
 * One Quota window as the page draws it: percent used (0 after a reset passed) and its warning level. `warn` and
 * `fail` are a Short Window's levels; `long`, when given, a Long Window's (spec §3.26: a weekly window warns later).
 */
export function windowState(
  w: { usedPercent: number; resetsAt: string; label?: string; windowMinutes?: number },
  now: number,
  warn: number,
  fail: number,
  long?: { warn: number; fail: number },
): { pct: number; passed: boolean; level: string } {
  const reset = Date.parse(w.resetsAt)
  const passed = Number.isFinite(reset) && reset > 0 && reset <= now
  const raw = Math.max(0, Math.min(100, Math.round(Number(w.usedPercent) || 0)))
  const pct = passed ? 0 : raw
  const lv = long && longWindow(w) ? long : { warn, fail }
  const level = passed ? 'reset' : pct >= lv.fail ? 'fail' : pct >= lv.warn ? 'warn' : 'ok'
  return { pct, passed, level }
}

/** WHY: a model group with both 5-hour and weekly limits renders every window in its column, shortest first (spec §3.26). */
export function columnWindows<W extends { label?: string; name?: string; windowMinutes?: number }>(
  list: readonly W[],
  col: string,
): W[] {
  const mins = (w: W) => {
    const n = Number(w.windowMinutes)
    if (Number.isFinite(n) && n > 0) return n
    const m = /^(\d+(?:\.\d+)?)\s*([mhdw])$/i.exec(String(w.label ?? '').trim())
    const units: Record<string, number> = { m: 1, h: 60, d: 1440, w: 10080 }
    return m ? Number(m[1]) * units[m[2]!.toLowerCase()]! : Number.MAX_SAFE_INTEGER
  }
  return list.filter((w) => (w.name || w.label || '') === col).sort((x, y) => mins(x) - mins(y))
}

/**
 * The window that binds first among those sharing one column (a model group with a 5-hour and a weekly limit, as
 * Antigravity CLI reports): the most used as the page draws it, the first on a tie. Undefined for none.
 */
export function bindingWindow<
  W extends { usedPercent: number; resetsAt: string; label?: string; windowMinutes?: number },
>(list: W[], now: number, warn: number, fail: number, long?: { warn: number; fail: number }): W | undefined {
  // Closest to its own red level: a weekly 87% of 95 binds before a 5-hour 80% of 85.
  const share = (w: W) => windowState(w, now, warn, fail).pct / (long && longWindow(w) ? long.fail : fail)
  let best: W | undefined
  for (const w of list) if (!best || share(w) > share(best)) best = w
  return best
}

/**
 * A window whose reset time has passed: the numbers on record are from before the reset and nothing newer came
 * in. `since` is when they were last seen (the Quota's observation time, or the reset itself when that is
 * unknown). Null while the window is live, so the page shows a countdown instead.
 */
export function passedWindow(
  w: { resetsAt: string },
  observedAt: string | undefined,
  now: number,
): { since: string } | null {
  const reset = Date.parse(w.resetsAt)
  if (!(Number.isFinite(reset) && reset > 0 && reset <= now)) return null
  const seen = Date.parse(observedAt || '')
  return { since: Number.isFinite(seen) ? new Date(seen).toISOString() : w.resetsAt }
}

/** The fullest live Quota window in percent, or -1 when the Account has no Quota data. */
export function quotaPressure(a: LogicAccount, now: number): number {
  const q = a.quota
  if (q?.status !== 'ok' || !q.windows) return -1
  // A named window covers only some models and never counts (spec §3.26).
  const windows = q.windows.filter((w) => !w.name)
  let max = -1
  for (const w of windows) {
    const reset = Date.parse(w.resetsAt)
    if (Number.isFinite(reset) && reset <= now) continue
    max = Math.max(max, Math.max(0, Math.min(100, Number(w.usedPercent) || 0)))
  }
  return windows.length && max < 0 ? 0 : max
}

/**
 * Why an Account needs a look, most serious first: `error`, `health-fail`, `signed-out`, `login-expired` (ADR-0071),
 * `not-installed`,
 * `quota-high` (a live window at or over the warning level), `health-warn`. Empty when all is well. A Quota read from
 * another Account of the same login (`quota.from`, spec §3.21) is that Account's warning, so it counts once per group.
 */
export function attentionReasons(
  a: LogicAccount,
  health: { fail: number; warn: number } | null,
  now: number,
  warn: number,
  /** A Long Window's warning level (spec §3.26); without it every window uses `warn`. */
  longWarn: number = warn,
): string[] {
  const out: string[] = []
  if (a.error) out.push('error')
  if (health && health.fail > 0) out.push('health-fail')
  if (a.login === 'logged-out' && a.kind !== 'api') out.push('signed-out')
  else if (a.loginProblem?.kind === 'expired' && a.kind !== 'api') out.push('login-expired')
  if (a.hostInstalled === false) out.push('not-installed')
  const q = a.quota
  if (q && q.status === 'ok' && q.windows && !q.from)
    for (const w of q.windows) {
      if (w.name) continue
      const reset = Date.parse(w.resetsAt)
      if (Number.isFinite(reset) && reset <= now) continue
      if ((Number(w.usedPercent) || 0) >= (longWindow(w) ? longWarn : warn)) {
        out.push('quota-high')
        break
      }
    }
  if (health && !health.fail && health.warn > 0) out.push('health-warn')
  return out
}

/**
 * How serious an Account's `quota-high` is: `fail` once a live window reaches its red level (`fail`, or `longFail` for
 * a Long Window: the bar turns red), else `warn`, so a running-low label takes the same color as the bar it speaks
 * about.
 */
export function quotaHighLevel(
  a: LogicAccount,
  now: number,
  fail: number,
  longFail: number = fail,
): 'warn' | 'fail' {
  const q = a.quota
  if (q?.status !== 'ok' || !q.windows || q.from) return 'warn'
  for (const w of q.windows) {
    if (w.name) continue
    const reset = Date.parse(w.resetsAt)
    if (Number.isFinite(reset) && reset <= now) continue
    if ((Number(w.usedPercent) || 0) >= (longWindow(w) ? longFail : fail)) return 'fail'
  }
  return 'warn'
}

/**
 * The one status badge an account row shows after its name (spec §3.27), most important first: `health-fail`
 * (needs fixing; an Expired Login, `login-expired`, before it), `quota-high` (running low), the other attention labels (`signed-out`, `not-installed`,
 * `health-warn`), then `next` (recommended) and last `api`. Null when none applies. `reasons` are attentionReasons'.
 */
export function rowBadge(reasons: string[], opts: { next?: boolean; api?: boolean }): string | null {
  // An Expired Login comes first: the account cannot start, so its quota or health says little (ADR-0071).
  for (const r of [
    'login-expired',
    'health-fail',
    'quota-high',
    'signed-out',
    'not-installed',
    'health-warn',
  ])
    if (reasons.includes(r)) return r
  if (opts.next) return 'next'
  if (opts.api) return 'api'
  return null
}

/**
 * The Accounts whose sign-in expired (ADR-0071), API Accounts never, in the order given: what the Panel's summary
 * banner names. Its content changes only when this list does, so a refresh with the same answer redraws nothing.
 */
export function expiredLogins<T extends LogicAccount>(accounts: readonly T[]): T[] {
  return accounts.filter((a) => a.kind !== 'api' && a.loginProblem?.kind === 'expired')
}

/**
 * The most serious reason an Account needs a look, as a message key and its values for the Panel to show where the
 * attention count is: `why.<reason>`; for `quota-high` the fullest live window at or over `warn`, with its label and
 * rounded percentage. Null when all is well.
 */
export function attentionWhy(
  a: LogicAccount,
  health: { fail: number; warn: number } | null,
  now: number,
  warn: number,
  longWarn: number = warn,
): { key: string; vars: Record<string, string | number> } | null {
  const reason = attentionReasons(a, health, now, warn, longWarn)[0]
  if (!reason) return null
  if (reason !== 'quota-high') return { key: `why.${reason}`, vars: {} }
  // The window furthest past its own warning level: a weekly window warns at `longWarn` (spec §3.26).
  let top: { label: string; pct: number; at: number } | null = null
  for (const w of a.quota?.windows ?? []) {
    if (w.name) continue
    const reset = Date.parse(w.resetsAt)
    if (Number.isFinite(reset) && reset <= now) continue
    const pct = Number(w.usedPercent) || 0
    const at = longWindow(w) ? longWarn : warn
    if (pct >= at && (!top || pct / at > top.pct / top.at)) top = { label: w.label, pct, at }
  }
  return {
    key: 'why.quota-high',
    vars: { label: top?.label ?? '', pct: Math.round(top?.pct ?? 0), warn: top?.at ?? warn },
  }
}

/**
 * `items` in Display Order (spec §3.25): those whose key is in `order` first, in that order; the others after, in the
 * order they came. Names no longer there are simply not met.
 */
export function inDisplayOrder<T>(
  items: readonly T[],
  key: (t: T) => string,
  order?: readonly string[],
): T[] {
  const at = new Map((order ?? []).map((k, i) => [k, i]))
  return items
    .map((t, i) => ({ t, i, r: at.has(key(t)) ? (at.get(key(t)) as number) : (order?.length ?? 0) }))
    .sort((x, y) => x.r - y.r || x.i - y.i)
    .map((x) => x.t)
}

/**
 * The categories of the History side list in the order the user dragged them to: the saved ones first, then the
 * others in the order `seen` gives (latest Session first). The empty category (Projects without one) stays last.
 */
export function categoryOrder(seen: readonly string[], saved: readonly string[]): string[] {
  const has = new Set(seen)
  const out: string[] = []
  for (const c of [...saved, ...seen]) if (c && has.has(c) && !out.includes(c)) out.push(c)
  if (has.has('')) out.push('')
  return out
}

/**
 * The Display Order after a drag (spec §3.25). `all` is every key of the list in the current Display Order, hidden
 * ones included; `shown` is what the screen showed, in its order, as units (one key, or a Same Login group that moves
 * as one). The unit at `from` moves to `to`; the shown keys then fill the places shown keys held in `all`, so keys a
 * filter hides keep their place among themselves.
 */
export function reorder(
  all: readonly string[],
  shown: readonly (readonly string[])[],
  from: number,
  to: number,
): string[] {
  const units = shown.slice()
  if (from < 0 || from >= units.length || to < 0 || to >= units.length) return all.slice()
  const [unit] = units.splice(from, 1)
  units.splice(to, 0, unit as readonly string[])
  const next = units.flat()
  const visible = new Set(next)
  const out = all.slice()
  for (const k of next) if (!out.includes(k)) out.push(k)
  let i = 0
  for (let at = 0; at < out.length; at++) if (visible.has(out[at] as string)) out[at] = next[i++] as string
  return out
}

/**
 * Sorted copy: `pressure` (fullest Quota first), `name`, `recent` (last activity first), or `manual` (the Family's
 * Display Order `order`, names not in it after). The Main Account leads ties.
 */
export function sortAccounts<T extends LogicAccount>(
  list: T[],
  mode: string,
  now: number,
  order?: readonly string[],
): T[] {
  const byName = (x: LogicAccount, y: LogicAccount) =>
    Number(Boolean(y.isMain)) - Number(Boolean(x.isMain)) ||
    x.name.localeCompare(y.name, undefined, { numeric: true })
  const pressure = (a: LogicAccount) => {
    const q = a.quota
    if (q?.status !== 'ok' || !q.windows) return -1
    const windows = q.windows.filter((w) => !w.name)
    let max = windows.length ? 0 : -1
    for (const w of windows) {
      const reset = Date.parse(w.resetsAt)
      if (!(Number.isFinite(reset) && reset <= now)) max = Math.max(max, Number(w.usedPercent) || 0)
    }
    return max
  }
  const last = (a: LogicAccount) => {
    const t = Date.parse(a.usage?.lastActivityAt || '')
    return Number.isFinite(t) ? t : -1
  }
  const out = list.slice()
  if (mode === 'name') out.sort(byName)
  else if (mode === 'manual') return inDisplayOrder(out.sort(byName), (a) => a.name, order)
  else if (mode === 'recent') out.sort((x, y) => last(y) - last(x) || byName(x, y))
  else out.sort((x, y) => pressure(y) - pressure(x) || byName(x, y))
  return out
}

/**
 * Whether an Account is pinned (spec §3.25): its name is in `pinned`, or, for a Same Login, the name of any of its
 * directories, so the login is pinned as a whole.
 */
export function pinnedIn(
  a: { name: string; sameLogin?: readonly string[] },
  pinned: readonly string[],
): boolean {
  return (
    pinned.includes(a.name) || (a.sameLogin ?? []).some((r) => pinned.includes(r.slice(r.indexOf(':') + 1)))
  )
}

/**
 * Whether an Account is Hidden (spec §3.25): its Family is in `hiddenFamilies`, or its name is in `hidden.<family>`,
 * or, for a Same Login, the name of any of its directories, so the login is hidden as a whole.
 */
export function hiddenIn(
  a: { family: string; name: string; sameLogin?: readonly string[] },
  display: { hiddenFamilies?: readonly string[]; hidden?: Record<string, readonly string[]> },
): boolean {
  if (display.hiddenFamilies?.includes(a.family)) return true
  const names = display.hidden?.[a.family] ?? []
  return (
    names.includes(a.name) || (a.sameLogin ?? []).some((r) => names.includes(r.slice(r.indexOf(':') + 1)))
  )
}

/**
 * Whether an Account is Disabled (ADR-0095): paused via `disabled.accounts.<family>` or via a disabled Family
 * without an explicit `keep.<family>` exception.
 */
export function disabledIn(
  a: { family: string; name: string; kind?: string },
  disabled?: {
    families?: readonly string[]
    accounts?: Record<string, readonly string[]>
    keep?: Record<string, readonly string[]>
  },
): boolean {
  if (!disabled) return false
  if (disabled.accounts?.[a.family]?.includes(a.name)) return true
  if (a.kind === 'api') return false
  if (disabled.families?.includes(a.family)) {
    return !disabled.keep?.[a.family]?.includes(a.name)
  }
  return false
}

/**
 * Pinned Accounts first (spec §3.25): the names in `pinned`, in that order, then the rest in the order they came.
 * A Same Login follows any of its pinned directories, so it stays together. Names no longer there are simply not met.
 */
export function withPinned<T extends { name: string; sameLogin?: readonly string[] }>(
  list: readonly T[],
  pinned?: readonly string[],
): T[] {
  if (!pinned?.length) return list.slice()
  const top: T[] = []
  for (const n of pinned) for (const a of list) if (!top.includes(a) && pinnedIn(a, [n])) top.push(a)
  return top.concat(list.filter((a) => !top.includes(a)))
}

/**
 * The sorted list with each Same Login together (spec §3.21): an Account, or the shown members of one login, in
 * order, at the place of its first member. A login with one shown member stays a plain Account.
 */
export function loginClusters<T extends LogicAccount>(list: T[]): (T | T[])[] {
  const out: (T | T[])[] = []
  const placed = new Set<string>()
  for (const a of list) {
    if (placed.has(a.ref)) continue
    const peers = a.sameLogin || []
    const members = list.filter((b) => b.ref === a.ref || peers.includes(b.ref))
    for (const m of members) placed.add(m.ref)
    out.push(members.length > 1 ? members : a)
  }
  return out
}

/**
 * Whether every word of the query appears in the Account's name, ref, aliases (with their arguments), Family title,
 * model, plan, email or organization.
 */
export function matchesQuery(a: LogicAccount, query: string, familyTitle: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = [
    a.name,
    a.ref,
    familyTitle,
    a.model || '',
    a.quota?.plan || '',
    a.identity?.email || '',
    a.identity?.org || '',
  ]
    .concat(a.aliases || [])
    .concat(Object.values(a.aliasArgs || {}).flat())
    .join(' ')
    .toLowerCase()
  return words.every((w) => hay.includes(w))
}

/**
 * The Host arguments the alias `name` of this Account adds, or null when it adds none. Reads only own keys, so an
 * alias named like an Object method (`constructor`, `toString`) is not mistaken for one with arguments.
 */
export function aliasArgsOf(a: LogicAccount, name: string): string[] | null {
  const args = a.aliasArgs && Object.hasOwn(a.aliasArgs, name) ? a.aliasArgs[name] : undefined
  return Array.isArray(args) && args.length ? args : null
}

/**
 * Where a new Account would live, derived from an existing one of the same Family (`…/.claude-work` gives
 * `…/.claude-<name>`, `…/.pi-work/agent` gives `…/.pi-<name>/agent`), or from a Main Account directory that is a
 * single dot folder (`…/.codex` gives `…/.codex-<name>`). Null when neither tells.
 */
export function newAccountDir(
  accounts: LogicAccount[],
  family: string,
  name: string,
  layout?: string | { main?: string; account?: string },
): string | null {
  for (const a of accounts) {
    if (a.family !== family || a.isMain || !a.dir) continue
    const needle = `-${a.name}`
    let i = a.dir.lastIndexOf(needle)
    while (i >= 0) {
      const after = a.dir.charAt(i + needle.length)
      if (after === '' || after === '/' || after === '\\')
        return `${a.dir.slice(0, i)}-${name}${a.dir.slice(i + needle.length)}`
      i = a.dir.lastIndexOf(needle, i - 1)
    }
  }
  const acctLayout = typeof layout === 'string' ? layout : layout?.account
  const mainLayout = typeof layout === 'object' && layout ? layout.main : undefined
  const main = accounts.find((a) => a.family === family && a.isMain && a.dir)
  if (acctLayout?.includes('<name>')) {
    const rendered = acctLayout.replace('<name>', name)
    if (main?.dir && mainLayout) {
      const normDir = main.dir.replaceAll('\\', '/')
      const normMain = `/${mainLayout.replaceAll('\\', '/')}`
      if (normDir.endsWith(normMain))
        return `${main.dir.slice(0, main.dir.length - mainLayout.length)}${rendered}`
    }
    return `~/${rendered}`
  }
  if (main?.dir) {
    const seg = main.dir.split(/[\\/]/).pop() || ''
    if (/^\.[A-Za-z0-9_-]+$/.test(seg) || /[/\\]\.gemini[/\\]antigravity-cli$/.test(main.dir))
      return `${main.dir}-${name}`
  }
  return null
}

/** Share of input served from the prompt cache (0 to 1), or null without usage. */
export function cacheHitRate(u: LogicAccount['usage']): number | null {
  if (u?.status !== 'ok') return null
  const read = Number(u.cacheReadTokens) || 0
  const total = (Number(u.inputTokens) || 0) + read + (Number(u.cacheWriteTokens) || 0)
  return total > 0 ? read / total : null
}

/** Tokens per day summed over Accounts, oldest first; days missing from an Account count as 0. */
export function mergeDaily(lists: ({ date: string; totalTokens: number }[] | undefined)[]): {
  date: string
  totalTokens: number
}[] {
  const sums: Record<string, number> = {}
  for (const list of lists)
    for (const d of list || []) {
      if (!d || typeof d.date !== 'string') continue
      sums[d.date] = (sums[d.date] || 0) + (Number(d.totalTokens) || 0)
    }
  return Object.keys(sums)
    .sort()
    .map((date) => ({ date, totalTokens: sums[date] || 0 }))
}

/**
 * One usage for the directories of a Same Login (spec §3.21): their token counts and days added up, their newest
 * use. Directories without readable usage are left out; with none readable it is the first one's usage as it is.
 */
export function mergeUsage(usages: (LogicUsage | undefined)[]): LogicUsage | undefined {
  const ok = usages.filter((u): u is LogicUsage => Boolean(u && u.status === 'ok'))
  if (ok.length < 2) return ok[0] || usages[0]
  const sum = (
    k: 'sessions' | 'totalTokens' | 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens',
  ) => ok.reduce((n, u) => n + (Number(u[k]) || 0), 0)
  const at = (u: LogicUsage) => {
    const v = Date.parse(u.lastActivityAt || '')
    return Number.isFinite(v) ? v : -1
  }
  const newest = ok.reduce((x, y) => (at(y) > at(x) ? y : x))
  const days: Record<string, number> = {}
  for (const u of ok)
    for (const d of u.daily || [])
      if (d && typeof d.date === 'string') days[d.date] = (days[d.date] || 0) + (Number(d.totalTokens) || 0)
  return {
    ...ok[0],
    status: 'ok',
    sessions: sum('sessions'),
    totalTokens: sum('totalTokens'),
    inputTokens: sum('inputTokens'),
    outputTokens: sum('outputTokens'),
    cacheReadTokens: sum('cacheReadTokens'),
    cacheWriteTokens: sum('cacheWriteTokens'),
    daily: Object.keys(days)
      .sort()
      .map((date) => ({ date, totalTokens: days[date] || 0 })),
    lastActivityAt: newest.lastActivityAt,
  }
}

/** The soonest Quota reset still ahead of `now`, with the window label and Account. */
export function nextReset(
  accounts: LogicAccount[],
  now: number,
): { at: number; label: string; ref: string; name: string; family: string } | null {
  let best: { at: number; label: string; ref: string; name: string; family: string } | null = null
  for (const a of accounts) {
    const q = a.quota
    if (q?.status !== 'ok' || !q.windows) continue
    for (const w of q.windows) {
      const at = Date.parse(w.resetsAt)
      if (!Number.isFinite(at) || at <= now) continue
      if (!best || at < best.at) best = { at, label: w.label, ref: a.ref, name: a.name, family: a.family }
    }
  }
  return best
}

/**
 * Which tool the "Best to use now" card shows (spec §3.45): the one the family filter names, else the first in the
 * page's group `order` with a pick, else the first with an entry, so the card says why nothing can be picked. Quota
 * is never compared across tools. `others`: every other tool with an entry, in `order`, for the hover text.
 */
export function pickNowChoice(
  pickNow: Record<string, { pick: string | null }> | undefined,
  order: string[],
  filter: string,
): { family: string; others: string[] } | null {
  const has = (f: string) => Boolean(pickNow && Object.hasOwn(pickNow, f))
  const picks = order.filter((f) => has(f) && pickNow![f]!.pick)
  const family = filter ? (has(filter) ? filter : null) : (picks[0] ?? order.find(has) ?? null)
  return family ? { family, others: order.filter((f) => f !== family && has(f)) } : null
}

/**
 * A name to offer for a new Account of a Family, given its existing Account names (`main` included or not).
 * Numbered names (`001` … `007`) continue after the highest number with the same width (`008`); otherwise
 * `work`, then `work2`, `work3`, … whichever is free.
 */
export function suggestName(names: string[]): string {
  const taken: Record<string, boolean> = {}
  for (const n of names) taken[n] = true
  let max = -1
  let width = 0
  for (const n of names) {
    if (!/^[0-9]{1,32}$/.test(n)) continue
    max = Math.max(max, Number(n))
    width = Math.max(width, n.length)
  }
  if (max >= 0) {
    for (let i = max + 1; ; i++) {
      const s = String(i).padStart(width, '0')
      if (s.length > 32) break
      if (!taken[s]) return s
    }
  }
  if (!taken.work) return 'work'
  for (let i = 2; ; i++) if (!taken[`work${i}`]) return `work${i}`
}

/**
 * A Finding's hint as the Panel shows it: for a fixable Finding, "run `sideby doctor --fix`" becomes the
 * Panel's own action (`action`, such as "use Fix all"), capitalized when it starts the hint. Hints of Findings
 * that are not fixable, and `--fix --force`, keep the command: Fix all would not do them.
 */
export function panelHint(hint: string, fixable: boolean, action: string): string {
  if (!fixable || !hint) return hint
  return hint.replace(/run `sideby doctor --fix`/g, (_m: string, at: number) =>
    at === 0 ? action.charAt(0).toUpperCase() + action.slice(1) : action,
  )
}

/**
 * A Local Build the Panel can leave for npm itself (ADR-0024): the global `sideby` still runs it and the Panel may
 * write. Then switching to the release is the update, offered as a button instead of the `pnpm local --off` command.
 */
export function canLeaveLocal(
  u: { localSwitch?: { running: string | null } } | null,
  readOnly: boolean,
): boolean {
  return !readOnly && !!u?.localSwitch && u.localSwitch.running === 'local'
}
/**
 * What a failed Local Build switch request means (ADR-0024): a lost connection (a background Panel restarting) or a
 * Portal's 5xx (it moved to the new code mid-request) may follow a switch that happened, so the state decides;
 * anything else is the server saying it did not switch.
 */
export function switchFailure(e: { network?: boolean; status?: number }): 'wait' | 'check' | 'fail' {
  if (e.network) return 'wait'
  return (e.status ?? 0) >= 500 ? 'check' : 'fail'
}
/**
 * What a request that may swap the server's code (an Update, a Local Build switch; spec §3.23) has done. `failure` is
 * how the request failed (`switchFailure`), null for an answer. `landed` is what a fresh read of the state says
 * (the version runs, the switch is in place), null while the state cannot be read. `waitedOut`: the wait for the new
 * code is over. Without an answer only the state can confirm success; until the wait is over the page keeps reading.
 */
export function codeSwapOutcome(s: {
  failure: 'wait' | 'check' | 'fail' | null
  landed: boolean | null
  waitedOut: boolean
}): 'done' | 'waiting' | 'failed' | 'unknown' {
  if (s.failure === null) return 'done'
  if (s.failure === 'fail') return 'failed'
  if (s.landed === true) return 'done'
  if (!s.waitedOut) return 'waiting'
  return s.landed === false ? 'failed' : 'unknown'
}
/**
 * Whether a page whose server now runs another build reloads now (spec §3.23). It waits while the viewer is in the
 * middle of something, except in the update dialog or the version popover: they describe the old build, so a stale
 * version or error would stay on screen, and nothing is typed there. A running fix, check or update still waits.
 */
export function reloadForBuild(s: {
  newBuild: boolean
  busy: boolean
  working: boolean
  updateView: boolean
}): boolean {
  if (!s.newBuild || s.working) return false
  return !s.busy || s.updateView
}
/**
 * Runs a request that may swap the server's code (an Update, a Local Build switch; spec §3.23). A background Panel
 * restarting from the new code drops the answer, and a Portal moving to it may answer 5xx: without an answer only a
 * fresh read of the state that shows the change counts as success (`codeSwapOutcome`). Each wait starts when the
 * previous step ended, never before the request (an install can take longer than a wait): `windowMs` to confirm the
 * change, reading every `pollMs` and once more at the end, then `windowMs` for the new build, which `reload`s the
 * page. `done(answer)` returns false to stop after it; `stuck` when no new build came, `fail(error)` when the change
 * did not happen, `unknown` when the state never answered.
 */
export async function runCodeSwap(io: {
  send: () => Promise<unknown>
  /** Reads the state; true when this read answered. */
  readState: () => Promise<boolean>
  /** What the state just read says: the change is in place (true), is not (false), or cannot tell (null). */
  landed: () => boolean | null
  newBuild: () => boolean
  reload: () => void
  now: () => number
  pause: (ms: number) => Promise<void>
  windowMs: number
  pollMs: number
  confirming: () => void
  done: (answer: unknown) => boolean
  stuck: () => void
  fail: (error: unknown) => void
  unknown: () => void
}): Promise<void> {
  let answer: unknown = null
  let error: unknown = null
  let failure: 'wait' | 'check' | 'fail' | null = null
  try {
    answer = await io.send()
  } catch (e) {
    error = e
    failure = switchFailure((e ?? {}) as { network?: boolean; status?: number })
  }
  const cut = failure === 'wait' || failure === 'check'
  if (cut) io.confirming()
  let until = io.now() + io.windowMs
  for (;;) {
    const landed = cut ? ((await io.readState()) ? io.landed() : null) : null
    // The server runs another build: the change is in place, and this page reloads into it.
    if (io.newBuild()) return io.reload()
    const out = codeSwapOutcome({ failure, landed, waitedOut: io.now() > until })
    if (out === 'failed') return io.fail(error)
    if (out === 'unknown') return io.unknown()
    if (out === 'done') break
    await io.pause(io.pollMs)
  }
  if (!io.done(answer)) return
  until = io.now() + io.windowMs
  for (;;) {
    if (io.newBuild()) return io.reload()
    if (io.now() > until) return io.stuck()
    await io.pause(io.pollMs)
    await io.readState()
  }
}
/**
 * The plain sentence the Panel shows for a Finding, or for a Fix result with `prefix` `fixres.`: the message of
 * `<prefix><code>`, `.<params.form>` added when the check names a variant and `.one`/`.other` by `params.n` when the
 * message has both, in `table` (the Panel's language) or else in English, with `{item}` and every param put in. Empty
 * when English has no message for it, or the Finding lacks a value the message needs (one saved by an older sideby):
 * the check's own text is shown then.
 */
export function findingSentence(
  f: { code: string; item?: string; params?: Record<string, string | number> },
  table: Record<string, string>,
  en: Record<string, string>,
  prefix = 'finding.',
): string {
  const params = f.params || {}
  const base = prefix + f.code + (params.form ? `.${params.form}` : '')
  const key = Object.hasOwn(en, `${base}.one`) ? `${base}.${Number(params.n) === 1 ? 'one' : 'other'}` : base
  if (!Object.hasOwn(en, key)) return ''
  const text = Object.hasOwn(table, key) ? table[key]! : en[key]!
  const vars: Record<string, string | number> = { item: f.item ?? '', ...params }
  let missing = false
  const out = text.replace(/\{(\w+)\}/g, (m, k: string) => {
    if (Object.hasOwn(vars, k)) return String(vars[k])
    missing = true
    return m
  })
  return missing ? '' : out
}

/**
 * Whether the Panel fixes Finding `f` with a button of its own: a sideby skill behind this version while the
 * Update plan says sideby may update it (`skillUpdatable`). Such Findings stay out of the prompt for an AI agent.
 */
export function panelFixes(f: { code?: string }, skillUpdatable: boolean): boolean {
  return skillUpdatable && f.code === 'skill.outdated'
}

/**
 * The prompt "Copy for AI" puts on the clipboard, in English (ADR-0134): each Finding that has no automatic fix
 * (numbered, with its account, item, level, message and hint), `sideby doctor --fix` first when some Findings do have
 * one, and the language (`lang`) to talk to the user in. Empty when every Finding has an automatic fix.
 */
export function fixPrompt(
  findings: readonly {
    account: string
    item: string
    level: string
    message: string
    hint?: string
    fixable?: boolean
  }[],
  lang: string,
): string {
  const manual = findings.filter((f) => !f.fixable)
  if (!manual.length) return ''
  const items = manual.map((f, i) => {
    const lines = [i + 1 + '. [' + f.level + '] ' + f.account + ' · ' + f.item, '   ' + f.message]
    if (f.hint) lines.push('   Hint: ' + f.hint)
    return lines.join('\n')
  })
  return [
    "sideby's health check found these problems that it cannot fix by itself. Fix each one by following its hint. Ask me before you delete, move or overwrite any of my files. For sideby commands, use the sideby skill, or read https://github.com/Adonis0123/sideby/blob/main/llms.txt.",
    items.join('\n\n'),
    ...(manual.length < findings.length
      ? ['First run `sideby doctor --fix`: it fixes the other findings by itself.']
      : []),
    'When you are done, run `sideby doctor` and tell me what is left.',
    'Talk to me in ' + (lang === 'zh' ? 'Chinese' : 'English') + '.',
  ].join('\n\n')
}

/**
 * The prefix a Family's short commands put before their Account's name, from the config aliases of its Accounts: an
 * alias that is a prefix plus its Account's name (`cc001` for `claude:001`) gives the prefix, and the most common one
 * wins (then the longer, then the first alphabetically). Aliases that do not end in their Account's name (`codex001`
 * for `codex:main`, `cc-ds` for `claude:011`) are ignored. Empty when no pattern shows.
 */
export function aliasPrefix(accounts: LogicAccount[], family: string): string {
  const counts: Record<string, number> = {}
  for (const a of accounts) {
    if (a.family !== family) continue
    for (const alias of a.aliases || [])
      if (alias.length > a.name.length && alias.endsWith(a.name)) {
        const prefix = alias.slice(0, alias.length - a.name.length)
        counts[prefix] = (counts[prefix] || 0) + 1
      }
  }
  return (
    Object.keys(counts).sort(
      (x, y) => (counts[y] || 0) - (counts[x] || 0) || y.length - x.length || (x < y ? -1 : x > y ? 1 : 0),
    )[0] || ''
  )
}

/**
 * A short command to offer for a new Subscription Account `name` of a Family: its alias prefix (`aliasPrefix`) plus
 * `name` (`cc008`). Empty when no pattern shows, or without a name. The caller still checks the result like any alias.
 */
export function suggestAlias(accounts: LogicAccount[], family: string, name: string): string {
  if (!name) return ''
  const prefix = aliasPrefix(accounts, family)
  if (prefix) return prefix + name
  // WHY: ADR-0090 offer `agy002` for numbered agy accounts before any alias exists, never hijacking bare `agy`.
  if (family === 'agy' && /^[0-9]+$/.test(name)) return `agy${name}`
  return ''
}

/**
 * A short command to offer for a new API Account of a Family that calls `vendor` (its Vendor Slug, used as given): the
 * Family's alias prefix, a dash and the slug (`cc-ds`), so the name says what the Account calls rather than a number.
 * A prefix that already ends in a dash or underscore (`cc-` from `cc-001`) gets no second one. Empty without a slug,
 * or when the Family's short commands show no prefix: sideby never invents one. The caller still checks the result
 * like any alias (an invalid or taken slug fails there).
 */
export function vendorAlias(accounts: LogicAccount[], family: string, vendor: string): string {
  const slug = String(vendor || '').trim()
  if (!slug) return ''
  const prefix = aliasPrefix(accounts, family).replace(/[-_]+$/, '')
  return prefix ? prefix + '-' + slug : ''
}

/**
 * An Account's short commands in the order the Panel lists them: those that only start it (`pi001`) first, then those
 * that add Host arguments (`pi-glm`, `pi-kimi`), each group in name order.
 */
export function orderedAliases(a: LogicAccount): string[] {
  const all = (a.aliases || []).slice().sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))
  return all.filter((x) => !aliasArgsOf(a, x)).concat(all.filter((x) => aliasArgsOf(a, x)))
}

/**
 * What names an Account in its row or card. An API Account with a short command that adds no arguments is named by
 * it (`cc-kimi`): the short command says which Vendor it calls, its name is only a number, and its ref stays in the
 * line under the title. Every other Account keeps its name. `aliases`: the short commands shown after the title, in
 * `orderedAliases` order.
 */
export function accountTitle(a: LogicAccount): { title: string; byAlias: boolean; aliases: string[] } {
  const all = orderedAliases(a)
  const plain = a.kind === 'api' ? all.filter((x) => !aliasArgsOf(a, x))[0] : undefined
  if (plain) return { title: plain, byAlias: true, aliases: all.filter((x) => x !== plain) }
  return { title: a.name, byAlias: false, aliases: all }
}

/**
 * Why `alias` cannot become the short command of `ref`, by the config rules: `pattern` (not a shell-safe name,
 * matched against the config's own pattern source), `reserved` (a shell keyword, builtin or `sideby`), `taken`
 * (the config already maps it to another Account). Empty when it is fine or empty.
 */
export function aliasIssue(
  alias: string,
  pattern: string,
  reserved: string[],
  configAliases: Record<string, string> | undefined,
  ref: string,
): string {
  if (!alias) return ''
  if (!new RegExp(pattern).test(alias)) return 'pattern'
  if (reserved.indexOf(alias) >= 0) return 'reserved'
  const target = configAliases && Object.hasOwn(configAliases, alias) ? configAliases[alias] : undefined
  if (target !== undefined && target !== ref) return 'taken'
  return ''
}

/**
 * An email with the local part hidden for screen sharing: its first character, three dots, then the domain
 * (`a•••@example.com`). Text without an `@` keeps only its first character.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  const first = Array.from(email)[0] || ''
  return at > 0 ? `${first}•••${email.slice(at)}` : first ? `${first}•••` : ''
}

/**
 * The header's "Updated …" age as a message key and count. The state reloads every 20 s, so the whole first minute
 * is "just now": a count of seconds would tick all the time and make an idle page look busy. After that, whole
 * minutes, hours and days, which only show when refreshes stopped (connection lost, page hidden, load failing).
 */
export function updatedAge(ms: number): { key: string; n?: number } {
  const m = Number.isFinite(ms) ? Math.floor(ms / 60000) : 0
  if (m < 1) return { key: 'time.justNow' }
  if (m < 60) return { key: 'time.minAgo', n: m }
  const h = Math.floor(m / 60)
  if (h < 24) return { key: 'time.hAgo', n: h }
  return { key: 'time.dAgo', n: Math.floor(h / 24) }
}

/** What the Sessions page needs of a Live Session (spec §3.32); the full shape is `LiveSession` in core/live-sessions.ts. */
export interface LogicSession {
  account: string
  accountLabel?: string
  sessionId: string
  title?: string
  label?: string
  status: string
  cwd?: string
  startedAt?: string
  updatedAt?: string
  waitingFor?: { text: string; at: string; more?: number }
  lastReply?: { text: string; at?: string }
  unread?: boolean
}

/**
 * The Sessions page order: a Session that needs the user first, then the most recent activity (`updatedAt`, else
 * `startedAt`), then the label, so two answers with the same Sessions keep the same order.
 */
export function sortSessions<T extends LogicSession>(list: readonly T[]): T[] {
  const at = (s: T) => {
    const ts = Date.parse(s.updatedAt || s.startedAt || '')
    return Number.isFinite(ts) ? ts : 0
  }
  const label = (s: T) => s.label || s.sessionId
  return list
    .slice()
    .sort(
      (a, b) =>
        (a.status === 'needs-you' ? 0 : 1) - (b.status === 'needs-you' ? 0 : 1) ||
        at(b) - at(a) ||
        (label(a) < label(b) ? -1 : label(a) > label(b) ? 1 : 0),
    )
}

/** What a running list needs of a Session to group it by Project (ADR-0154). */
export interface GroupSession {
  account?: string
  sessionId: string
  status: string
  unread?: boolean
  project?: string
  projectName?: string
  bot?: string | boolean
  waitingFor?: { at?: string; urgent?: unknown }
  lastReply?: { at?: string }
  startedAt?: string
  updatedAt?: string
}

/**
 * ADR-0154: one heading of a running list grouped by Project, and what it says while it is folded. `key` is
 * `project:<path>`, `bots` or `asleep`, by which a fold is remembered; `here` is the Project of the workspace in
 * front; `asleep` holds chats with nothing new, behind one line; `open` says whether it starts unfolded.
 */
export interface ProjectGroup<T> {
  key: string
  kind: 'project' | 'bots' | 'asleep'
  name: string
  here: boolean
  rows: T[]
  asleep: T[]
  needs: number
  fresh: number
  busy: number
  idle: number
  open: boolean
}

export function groupRowId(s: GroupSession): string {
  return `${s.account || ''} ${s.sessionId}`
}

/**
 * WHY: ADR-0154. One grouping for the Orca plugin, the Panel and `sideby sessions --group project`. A Project has a
 * heading only while one of its Sessions is awake or has something new; chats asleep elsewhere share the last group,
 * and Orca bots, which work in no repository, one of their own. The Project in front comes first, then the ones with
 * the most that needs the user, the most new replies and the most at work. `shown` (group keys and row ids in screen
 * order) holds all that while the list is open: only a Session that needs the user moves up, inside its group.
 */
export function projectGroups<T extends GroupSession>(
  list: readonly T[],
  opts: { here?: string; shown?: readonly string[] } = {},
): ProjectGroup<T>[] {
  const at = new Map((opts.shown ?? []).map((k, i) => [k, i]))
  const stateOf = (s: T) =>
    s.status === 'needs-you' ? 'needs' : s.status === 'busy' ? 'busy' : s.unread ? 'fresh' : 'idle'
  const rank = { needs: 0, fresh: 1, busy: 2, idle: 3 }
  // WHY: a chat read in the open list stays where it is, though it is asleep and holds nothing new now.
  const quiet = (s: T) => s.status === 'sleeping' && !s.unread && !at.has(groupRowId(s))
  const groups = new Map<string, ProjectGroup<T>>()
  const add = (s: T, kind: ProjectGroup<T>['kind'], key: string, name: string) => {
    const g = groups.get(key) ?? {
      key,
      kind,
      name,
      here: kind === 'project' && Boolean(opts.here) && s.project === opts.here,
      rows: [],
      asleep: [],
      needs: 0,
      fresh: 0,
      busy: 0,
      idle: 0,
      open: false,
    }
    groups.set(key, g)
    if (quiet(s)) g.asleep.push(s)
    else {
      g.rows.push(s)
      g[stateOf(s)]++
    }
  }
  const awake = new Set(
    list
      .filter((s) => !s.bot && (!quiet(s) || at.has(`project:${s.project || ''}`)))
      .map((s) => s.project || ''),
  )
  const said = (s: T) =>
    Date.parse(s.waitingFor?.at || (s.status === 'busy' ? '' : s.lastReply?.at) || '') || 0
  const newest = (a: T, b: T) =>
    said(b) - said(a) || (Date.parse(b.startedAt || '') || 0) - (Date.parse(a.startedAt || '') || 0)
  for (const s of list) {
    if (s.bot) add(s, 'bots', 'bots', '')
    else if (awake.has(s.project || '')) add(s, 'project', `project:${s.project || ''}`, s.projectName || '')
    else add(s, 'asleep', 'asleep', '')
  }
  const last = { project: 0, bots: 1, asleep: 2 }
  const out = [...groups.values()].sort(
    (a, b) =>
      last[a.kind] - last[b.kind] ||
      Number(b.here) - Number(a.here) ||
      (at.get(a.key) ?? at.size) - (at.get(b.key) ?? at.size) ||
      b.needs - a.needs ||
      b.fresh - a.fresh ||
      b.busy - a.busy,
  )
  // WHY: a group with no other row lists its sleeping chats when it opens, so they count too.
  const few = out.reduce((n, g) => n + (g.kind === 'asleep' ? 0 : g.rows.length || g.asleep.length), 0) <= 12
  for (const g of out) {
    g.open = g.kind !== 'asleep' ? few || g.here || g.needs > 0 : out.length === 1
    g.rows.sort((a, b) => {
      const [x, y] = [at.get(groupRowId(a)), at.get(groupRowId(b))]
      return (
        Number(b.status === 'needs-you') - Number(a.status === 'needs-you') ||
        Number(x !== undefined) - Number(y !== undefined) ||
        (x ?? 0) - (y ?? 0) ||
        rank[stateOf(a)] - rank[stateOf(b)] ||
        newest(a, b)
      )
    })
    g.asleep.sort(newest)
  }
  return out
}

/** ADR-0159: how many a running list says it has. A chat asleep with nothing new does not run and waits for nobody. */
export function runningCount(list: readonly GroupSession[]): number {
  return list.filter((s) => s.status !== 'sleeping' || s.unread).length
}

/** ADR-0159: one turn of a Session, so a Session that asks again counts as not visited. */
export function turnKey(s: GroupSession): string {
  const asks = s.status === 'needs-you' ? 'asks ' : ''
  return `${groupRowId(s)} ${asks}${s.waitingFor?.at || s.lastReply?.at || ''}`
}

/**
 * ADR-0159: where "Next" goes: what needs the user, then new replies, an Orca bot's after the user's own Sessions.
 * `visited` holds the `turnKey` of what Next went to, oldest first: opening a Session answers nothing, so one that
 * still asks comes again only after everything else, and never blocks the rest.
 */
export function nextUp<T extends GroupSession>(
  list: readonly T[],
  visited: readonly string[] = [],
): T | undefined {
  const went = (s: T) => visited.lastIndexOf(turnKey(s))
  const rank = (s: T) => {
    if (s.status !== 'needs-you' && !s.unread) return 4
    return went(s) >= 0 ? 3 : s.status === 'needs-you' ? 0 : s.bot ? 2 : 1
  }
  // WHY: a dialog of the Host has no time of its own, and came after the last reply.
  const asked = (s: T) => s.waitingFor?.at || (s.status === 'needs-you' ? s.updatedAt : '')
  const at = (s: T) => Date.parse(asked(s) || s.lastReply?.at || '') || 0
  return list
    .filter((s) => rank(s) < 4)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        went(a) - went(b) ||
        Number(Boolean(b.waitingFor?.urgent)) - Number(Boolean(a.waitingFor?.urgent)) ||
        at(b) - at(a),
    )[0]
}

/**
 * ADR-0154: a group's name and what its heading says is inside, most pressing first; `n` alone fits where the words do not.
 * What is idle or asleep is said only when nothing else is.
 */
export function groupWords(
  g: Omit<ProjectGroup<unknown>, 'rows'>,
  lang: string,
): { name: string; marks: { kind: 'needs' | 'fresh' | 'busy' | 'idle'; n: number; text: string }[] } {
  const zh = lang === 'zh'
  const name =
    g.kind === 'bots'
      ? zh
        ? 'Orca bot'
        : 'Orca bots'
      : g.kind === 'asleep'
        ? zh
          ? '其他项目的休眠 Chat'
          : 'Sleeping in other projects'
        : g.name || (zh ? '无文件夹' : 'No folder')
  const asleep = g.asleep.length
  const quiet = !g.needs && !g.fresh && !g.busy
  const marks = [
    {
      kind: 'needs' as const,
      n: g.needs,
      text: zh ? `${g.needs} 个在等你` : `${g.needs} need${g.needs === 1 ? 's' : ''} you`,
    },
    { kind: 'fresh' as const, n: g.fresh, text: zh ? `${g.fresh} 条新回复` : `${g.fresh} new` },
    { kind: 'busy' as const, n: g.busy, text: zh ? `${g.busy} 个运行中` : `${g.busy} working` },
    { kind: 'idle' as const, n: quiet ? g.idle : 0, text: zh ? `${g.idle} 个空闲` : `${g.idle} idle` },
    {
      kind: 'idle' as const,
      n: quiet && !g.idle ? asleep : 0,
      text: zh ? `${asleep} 个已休眠` : `${asleep} asleep`,
    },
  ]
  return { name, marks: marks.filter((m) => m.n > 0) }
}

/**
 * WHY: ADR-0130. The line under a Session's title: what it asks, else how its last reply ends. Nothing while it works,
 * so a running turn does not redraw the page at every poll.
 */
export function sessionSaid(s: LogicSession): { text: string; at?: string; more?: number } | null {
  if (s.waitingFor) return s.waitingFor
  return s.status !== 'busy' && s.lastReply ? s.lastReply : null
}

/**
 * Everything a Sessions row shows except its age, as plain values: the page redraws a row only when this changes.
 * `reason` is in it, so a Session that keeps `needs-you` for another reason (a decision instead of its Host asking)
 * gets its button and its hint redrawn.
 */
export function sessionRowShape(
  s: LogicSession & {
    family?: string
    reason?: string
    guessed?: boolean
    copy?: unknown
    orca?: unknown
    run?: unknown
    startedFrom?: string
  },
  msg?: { status: string; needsApproval?: boolean },
): unknown[] {
  return [
    s.sessionId,
    s.account,
    s.accountLabel,
    s.family,
    s.title,
    s.label,
    s.status,
    s.reason || '',
    sessionSaid(s),
    Boolean(s.unread),
    s.cwd,
    s.guessed,
    s.copy,
    Boolean(s.orca),
    s.run || null,
    s.startedFrom || '',
    msg ? msg.status + (msg.needsApproval ? '+approve' : '') : '',
  ]
}

/**
 * How a Session's Started From id is shown (spec §3.32): the message key of the whole chip text for a name the page
 * translates, else the name.
 * The reader already cleans the id; it is cleaned again here, so the page never shows more than 24 letters, digits
 * and `._-`, and the caller puts it in as text only. Null when there is nothing to show.
 */
export function startedFromView(id: unknown): { key?: string; name: string; orca: boolean } | null {
  if (typeof id !== 'string') return null
  if (id === 'script') return { key: 'spage.fromScript', name: id, orca: false }
  const names: Record<string, string> = {
    orca: 'Orca',
    'claude-desktop': 'Claude Desktop',
    'claude-vscode': 'VS Code',
  }
  const name = Object.hasOwn(names, id) ? names[id]! : id.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 24)
  return name ? { name, orca: id === 'orca' } : null
}

/** How long ago a Session was last active, as a message key and count; null when it has no time at all. */
export function sessionAge(s: LogicSession, now: number): { key: string; n?: number } | null {
  const ts = Date.parse(s.updatedAt || s.startedAt || '')
  return Number.isFinite(ts) ? updatedAge(Math.max(0, now - ts)) : null
}

/**
 * The three parts of a Session Label as the row shows them: the Account's short name (bold), the Host's title (the
 * working directory's name when the Host gave none) and the first 8 characters of the id (monospace).
 */
export function sessionLabelParts(s: LogicSession): { account: string; title: string; id: string } {
  const dir = (s.cwd || '').replace(/\/+$/, '').split('/').pop() || ''
  return {
    account: s.accountLabel || s.account,
    title: (s.title || '').trim() || dir,
    id: s.sessionId.slice(0, 8),
  }
}

/** What "Send to it" needs of a Message receipt (spec §3.32 step 2); the full shape is `MessageReceipt` in core/messages.ts. */
export interface LogicMessage {
  status: string
  pasteText?: string
  note?: string
  needsApproval?: boolean
}

/**
 * What the "Send to it" dialog shows after a send: `done` (the Host took it; `hint` is any note, shown as a yellow
 * hint), `approve` (it took it, but the target shows it only once the user approves it there; `reason` says how, ADR-0045),
 * `paste` (the user pastes `pasteText`; `reason` says why, `jump` offers the
 * target's Orca tab), `stored` (kept as a file only; `pasteText` for reference) or `unknown` (sideby could not tell if
 * it arrived, ADR-0065: `reason` says why, and `pasteText` is offered only with a caution, never as the next step).
 * A status this page does not know is shown as `unknown`, never as a request to paste. `key` is the headline's key.
 */
export function sendResultView(
  m: LogicMessage,
  orca: boolean,
): {
  kind: 'done' | 'approve' | 'paste' | 'stored' | 'unknown'
  key: string
  pasteText: string
  reason: string
  hint: string
  jump: boolean
} {
  const pasteText = m.pasteText || ''
  const note = (m.note || '').trim()
  if (m.status === 'delivered' && m.needsApproval)
    return { kind: 'approve', key: 'send.approve', pasteText, reason: note, hint: '', jump: false }
  if (m.status === 'delivered' || m.status === 'read')
    return {
      kind: 'done',
      key: m.status === 'read' ? 'send.read' : 'send.done',
      pasteText,
      reason: '',
      hint: note,
      jump: false,
    }
  if (m.status === 'paste-needed')
    return {
      kind: 'paste',
      key: 'send.paste',
      pasteText,
      reason: note,
      hint: '',
      jump: Boolean(orca && pasteText),
    }
  if (m.status === 'stored')
    return { kind: 'stored', key: 'send.stored', pasteText, reason: note, hint: '', jump: false }
  return { kind: 'unknown', key: 'send.unknown', pasteText, reason: note, hint: '', jump: false }
}

/** The chip a Sessions row shows for the latest Message to it, or null when there is none worth showing. */
export function messageChip(
  status: string | undefined,
  needsApproval?: boolean,
): { key: string; tone: 'ok' | 'warn' | 'accent' } | null {
  // Taken by the Host, but shown only once the user approves it in the target's terminal (ADR-0045).
  if (status === 'delivered' && needsApproval) return { key: 'send.chip.approve', tone: 'warn' }
  if (status === 'delivered') return { key: 'send.chip.delivered', tone: 'accent' }
  if (status === 'read') return { key: 'send.chip.read', tone: 'ok' }
  if (status === 'paste-needed') return { key: 'send.chip.paste', tone: 'warn' }
  // Given to the channel, but never confirmed (ADR-0065).
  if (status === 'unknown') return { key: 'send.chip.unknown', tone: 'warn' }
  return null
}

/**
 * Whether a Session's latest Message asks the user to look: it waits for a paste, or it could not be confirmed. The
 * Sessions tab counts running Sessions for which this holds.
 */
export function messageToCheck(status: string | undefined): boolean {
  return status === 'paste-needed' || status === 'unknown'
}

/** The latest Message to one Session, as `/api/sessions/messages` gives it (`PanelMessageStatus` in handler.ts). */
export interface LogicMessageStatus {
  id: string
  status: string
  sentAt?: string
  to?: string
  from?: string
  needsApproval?: boolean
}

/** A Session Label without its short id: `cc002 · knip cleanup · 61230c3d` → `cc002 · knip cleanup`. */
export function shortSessionLabel(label: string | undefined): string {
  const parts = (label || '').split(' · ').filter(Boolean)
  if (parts.length > 1 && /^[0-9a-f]{8}$/i.test(parts[parts.length - 1]!)) parts.pop()
  return parts.join(' · ')
}

export type MessageNewsKind = 'new' | 'approve' | 'read' | 'paste' | 'unknown'

/**
 * What changed between two readings of the latest Messages, for the Panel's notices (spec §3.32): `new` (a Message
 * reached a Session), `approve` (it reached one that shows it only once the user approves it, ADR-0045), `read` (its
 * Session read it), `paste` (it waits for the user to paste it) or `unknown` (sideby could not confirm it arrived,
 * ADR-0065; announced once, as the status never changes by itself). The first reading (`before` null) only sets the
 * baseline, so opening the Panel announces nothing that was already there.
 */
export function messageNews(
  before: Record<string, LogicMessageStatus> | null,
  after: Record<string, LogicMessageStatus>,
): { kind: MessageNewsKind; sessionId: string; id: string; to: string; from: string }[] {
  if (!before) return []
  const out: { kind: MessageNewsKind; sessionId: string; id: string; to: string; from: string }[] = []
  for (const [sessionId, m] of Object.entries(after)) {
    // A kept Message that is not delivered yet says nothing; it is announced once it arrives or needs a paste.
    if (m.status === 'stored') continue
    const was = before[sessionId]
    const same = was && was.id === m.id
    if (same && was.status === m.status) continue
    const fresh = !same || was.status === 'stored'
    const kind: MessageNewsKind | null =
      m.status === 'paste-needed'
        ? 'paste'
        : m.status === 'unknown'
          ? 'unknown'
          : fresh
            ? m.status === 'delivered' && m.needsApproval
              ? 'approve'
              : 'new'
            : m.status === 'read'
              ? 'read'
              : null
    if (kind)
      out.push({ kind, sessionId, id: m.id, to: shortSessionLabel(m.to), from: shortSessionLabel(m.from) })
  }
  return out
}

/**
 * Whether "Send to it" must wait: any screenshot that failed (refused, or its upload broke) stops the send, so a
 * message never goes without a picture the user added. `names` lists them for the note; null lets it go.
 */
export function sendBlock(
  files: readonly { name: string; status: string }[],
): { key: 'send.blocked'; names: string } | null {
  const failed = files.filter((f) => f.status === 'error').map((f) => f.name)
  return failed.length ? { key: 'send.blocked', names: failed.join(', ') } : null
}

/**
 * Why "Send to it" refuses a file before uploading it, as a message key, or null when it may go: images only (PNG,
 * JPEG, GIF, WebP), at most 20 MB each, at most 5. `kept` is how many the dialog already holds. The server checks all
 * three again; this only says it sooner.
 */
export function sendFileProblem(
  file: { type?: string; size: number },
  kept: number,
): 'send.max' | 'send.notImage' | 'send.tooBig' | null {
  if (kept >= 5) return 'send.max'
  if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type || ''))
    return 'send.notImage'
  if (file.size > 20 * 1024 * 1024) return 'send.tooBig'
  return null
}

/**
 * A working directory short enough for one row: whole when it fits in `max` characters, else its root (`~` or the
 * first folder) and its last two folders around an ellipsis, else only the end. Empty when there is none.
 */
export function shortCwd(cwd: string | undefined, max = 44): string {
  if (!cwd) return ''
  if (cwd.length <= max) return cwd
  const parts = cwd.split('/')
  const head = parts[0] === '' ? `/${parts[1] || ''}` : parts[0]
  const short = `${head}/…/${parts.slice(-2).join('/')}`
  return short.length <= max && parts.length > 4 ? short : `…${cwd.slice(-(max - 1))}`
}

/**
 * The Panel's language: a host `lang` of `en` or `zh` wins; `auto` uses the viewer's saved choice, then the browser
 * language (`zh*` gives Chinese, anything else English).
 */
export function panelLang(host: string, saved: string, browser: string): string {
  if (host === 'en' || host === 'zh') return host
  if (saved === 'en' || saved === 'zh') return saved
  return /^zh/i.test(browser || '') ? 'zh' : 'en'
}

/**
 * The Account that makes the Panel's Auto Handoff hint worth showing (spec §3.17): Auto Handoff is off and a
 * subscription Account of a Family that can start a Handoff is at or above the threshold. The fullest wins.
 */
export function handoffHintAccount(
  accounts: readonly LogicAccount[],
  settings: { auto: boolean; threshold: number },
  starters: readonly string[],
  now: number,
): { ref: string; pressure: number } | null {
  if (settings.auto) return null
  let best: { ref: string; pressure: number } | null = null
  for (const a of accounts) {
    if (a.kind === 'api' || !starters.includes(a.family)) continue
    const p = quotaPressure(a, now)
    if (p >= settings.threshold && (!best || p > best.pressure))
      best = { ref: a.ref, pressure: Math.round(p) }
  }
  return best
}

/** The settings `/api/handoff/*` sends, as `sideby handoff --json` prints them. */
export type HandoffSettingsView = HandoffSettings

export interface HandoffForm {
  auto: boolean
  sameFamily: boolean
  prepareAt: number
  threshold: number
  wait: number
  countdown: number
  orders: Record<string, { policy: string; order: string[] }>
  /** Left out: unchanged. */
  crossOrganization?: string[]
}

/** What the Panel's Auto Handoff form changed, as the `change` /api/handoff/configure takes; {} when nothing. */
export function handoffChangeOf(s: HandoffSettingsView, f: HandoffForm): Record<string, unknown> {
  const c: Record<string, unknown> = {}
  if (f.auto !== s.auto) c.auto = f.auto
  if (f.sameFamily !== s.sameFamily) c.sameFamily = f.sameFamily
  if (f.prepareAt !== s.prepareAt) c.prepareAt = f.prepareAt
  if (f.threshold !== s.threshold) c.threshold = f.threshold
  if (f.wait !== s.waitIfResetWithinMinutes) c.waitIfResetWithinMinutes = f.wait
  if (f.countdown !== s.countdownSeconds) c.countdownSeconds = f.countdown
  const orders: { family: string; order: string[] }[] = []
  for (const family of Object.keys(f.orders)) {
    const o = f.orders[family]!
    const cur = s.families[family]
    const want = o.policy === 'order' ? o.order : []
    const have = cur && cur.policy === 'order' ? cur.order : []
    if (want.join('\n') !== have.join('\n')) orders.push({ family, order: want.slice() })
  }
  if (orders.length) c.orders = orders
  if (f.crossOrganization && f.crossOrganization.join('\n') !== s.crossOrganization.join('\n'))
    c.crossOrganization = f.crossOrganization.slice()
  return c
}

/**
 * What the Panel's Remote Control button says (spec §3.22): `on` when a group used by a subscription Account turns it
 * on, else `default` when one leaves it to Claude Code, else `off`; null without groups. Groups used only by API
 * Accounts do not count: those never sign in to claude.ai.
 */
export function remoteControlSummary(
  groups: readonly { accounts: readonly string[]; state: string }[],
  apiRefs: readonly string[],
): 'on' | 'default' | 'off' | null {
  if (!groups.length) return null
  const reach = groups.filter((g) => g.accounts.some((r) => !apiRefs.includes(r)))
  if (reach.some((g) => g.state === 'on')) return 'on'
  if (reach.some((g) => g.state === 'default')) return 'default'
  return 'off'
}

/**
 * What the Panel's Advisor row says (spec §3.41): the one state every readable settings file has (`fable`, `opus`,
 * `sonnet`, `other` or `off`), `mixed` when they differ, `off` when none can be read; null without groups.
 */
export function advisorSummary(groups: readonly { state: string }[]): string | null {
  if (!groups.length) return null
  const seen = [
    ...new Set(groups.filter((g) => g.state !== 'missing' && g.state !== 'blocked').map((g) => g.state)),
  ]
  if (!seen.length) return 'off'
  return seen.length === 1 ? (seen[0] as string) : 'mixed'
}

/**
 * The choice the Advisor dialog waits to confirm after a click on `v` (spec §3.41): `v`, unless it is the model the
 * files already name (`current`) and choosing it changes nothing (`pending`, from `advisorPending`); then nothing waits.
 * A file that already names the model but still needs a change (its `env` turns experimental features off, or the
 * unlock is off) keeps the choice, so the dialog offers that change.
 */
export function advisorPick(
  v: string,
  current: string | null,
  pending: { todo: readonly unknown[]; unlocks: boolean },
): string | null {
  return v === current && !pending.todo.length && !pending.unlocks ? null : v
}

/**
 * Where a menu or popover goes next to its anchor, all in viewport pixels. It opens below when its whole height fits
 * there, else above when it fits there, else on the side with more room, its height capped at that room so it scrolls
 * inside. Below `margin` from each edge and `gap` from the anchor. When neither side has even `min` pixels (a tiny
 * window, an anchor near an edge), it takes the whole height of the window instead, over the anchor. Horizontally it
 * lines up with the anchor's left edge (`start`) or right edge (`end`), kept inside the window.
 */
export function menuPlacement(
  anchor: { top: number; bottom: number; left: number; right: number },
  size: { width: number; height: number },
  view: { width: number; height: number },
  align: 'start' | 'end',
  gap = 4,
  margin = 8,
  min = 120,
): { left: number; top: number; maxHeight: number; above: boolean } {
  const x = align === 'start' ? anchor.left : anchor.right - size.width
  const left = Math.max(margin, Math.min(view.width - size.width - margin, x))
  const below = Math.floor(view.height - margin - anchor.bottom - gap)
  const above = Math.floor(anchor.top - gap - margin)
  if (size.height <= below) return { left, top: anchor.bottom + gap, maxHeight: below, above: false }
  if (size.height <= above)
    return { left, top: anchor.top - gap - size.height, maxHeight: above, above: true }
  if (Math.max(below, above) < Math.min(size.height, min)) {
    return { left, top: margin, maxHeight: Math.max(0, Math.floor(view.height - 2 * margin)), above: false }
  }
  if (below >= above) return { left, top: anchor.bottom + gap, maxHeight: below, above: false }
  return { left, top: margin, maxHeight: above, above: true }
}

/**
 * The option a key moves to in a row of radio buttons (WAI-ARIA radio group): the arrows step and wrap around, Home
 * and End go to the ends. -1 for any other key, or an empty row.
 */
export function radioStep(count: number, index: number, key: string): number {
  if (count < 1) return -1
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return -1
}

/**
 * Whether arrow-key use of a row of radio dots carries into the next render, which puts focus back on the dot in use.
 * `focus` is where focus is before the render: nowhere in particular (the page or the dialog, as when a busy render
 * disabled the dots), on a dot, or on another control. Once the user has moved to another control, keyboard use ends.
 */
export function dotsKeepKeyboard(focus: 'none' | 'dot' | 'other'): boolean {
  return focus !== 'other'
}

/** The key a Same Login group keeps its folded state under: its members, in a fixed order. */
export function loginKey(refs: readonly string[]): string {
  return `login:${[...refs].sort().join(',')}`
}

/**
 * `text` without key-shaped strings (spec §3.28), each replaced by `[key removed]`. First, anywhere in a word, URLs
 * and query strings included: a known key prefix (`sk-`, which covers `sk-ant-` and `sk-proj-`, `xai-`, `gsk_`,
 * `AIza`, `ghp_`, `github_pat_`) followed by 16 or more token characters, an AWS access key id (`AKIA` or `ASIA` and
 * 16 capitals or digits), and a JWT (three base64url parts joined by dots, the first starting `eyJ`). Then any run of
 * 32 or more letters, digits, `_`, `-` or `+` that mixes letters and digits, unless the whitespace-free word it sits
 * in is a URL or a file path (it has a `/`); a 40-character git SHA is such a run. Everything else, whitespace and
 * newlines included, stays as it was, except a URL with userinfo is reduced to scheme and host (credentials, path,
 * query and fragment removed). `removed` says whether anything was taken out, so the caller can point the user to the
 * key box.
 */
export function stripSecrets(text: string): { text: string; removed: boolean } {
  const mark = '[key removed]'
  let removed = false
  const out = String(text || '').replace(/\S+/g, (word) => {
    let w = word.replace(
      /(?<![A-Za-z0-9_-])(?:(?:sk-proj-|sk-|xai-|gsk_|AIza|ghp_|github_pat_)[A-Za-z0-9_-]{16,}|(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9])|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*)/g,
      () => {
        removed = true
        return mark
      },
    )
    // URL userinfo is a credential too. Keep only its origin, and drop path/query/fragment with it; this also covers
    // a proxy URL pasted into the fixed network diagnosis task before its prompt is previewed or written to disk.
    w = w.replace(/\b[a-z][a-z\d+.-]*:\/\/\S+/gi, (value) => {
      const trailing = /[),.;!?]+$/.exec(value)?.[0] ?? ''
      try {
        const url = new URL(value.slice(0, value.length - trailing.length))
        if (!url.username && !url.password) return value
        removed = true
        return `${url.protocol}//${url.host}${trailing}`
      } catch {
        return value
      }
    })
    // Proxy environment values also allow user:password@host without a scheme. Keep only the host and port.
    // WHY: both parts are bounded and a word without "@" is skipped, so a long run without spaces (200,000 CJK
    // characters took 27 s) costs time in proportion to its length.
    if (w.includes('@'))
      w = w.replace(
        /(?<![A-Za-z0-9_@])[^:@\s/]{1,512}:[^@\s/]{1,512}@(?:\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)(?::\d{1,5})?(?:[/?#]\S*)?/g,
        (value) => {
          const trailing = /[),.;!?]+$/.exec(value)?.[0] ?? ''
          try {
            const url = new URL(`http://${value.slice(0, value.length - trailing.length)}`)
            removed = true
            return `${url.host}${trailing}`
          } catch {
            return value
          }
        },
      )
    if (w.includes('/')) return w
    w = w.replace(/[A-Za-z0-9_+-]{32,}=*/g, (run) => {
      if (!/[A-Za-z]/.test(run) || !/[0-9]/.test(run)) return run
      removed = true
      return mark
    })
    return w
  })
  return { text: out, removed }
}

/**
 * Network Guard facts for the `network` AI Task (spec §3.35), one plain line each, from the Panel state's `network`:
 * the switch, the allowed countries and the newest result per address. No address is ever in it, only countries.
 */
export function networkTaskFacts(n: {
  guard: boolean
  allow: readonly string[]
  allowIp?: readonly string[]
  targets: readonly {
    url: string
    status: string
    loc?: string
    checkedAt?: string
    error?: string
    blockedByIp?: boolean
    accounts: readonly string[]
  }[]
  accounts: readonly { ref: string; skip?: string }[]
}): string[] {
  const out = [`guard: ${n.guard ? 'on' : 'off'}`, `allow: ${n.allow.join(', ') || 'none'}`]
  // ADR-0099 amendment: how many exit addresses are allowed, never which: the facts go into a prompt.
  if (n.allowIp?.length) out.push(`exit IP limited to ${n.allowIp.length} address(es) (not shown)`)
  for (const t of n.targets) {
    let host = t.url
    try {
      host = new URL(t.url).hostname
    } catch {
      // keep the URL
    }
    out.push(
      `${host}: ${t.status}${t.blockedByIp ? ' (exit IP not in the allowed list)' : ''}${t.loc ? `, country ${t.loc}` : ''}${t.checkedAt ? `, checked ${t.checkedAt}` : ''}${t.error ? `, ${t.error}` : ''} (${t.accounts.join(', ')})`,
    )
  }
  for (const a of n.accounts) if (a.skip) out.push(`${a.ref}: not checked here (${a.skip})`)
  return out
}

/** The kinds of AI Task (spec §3.28); anything else is refused. */
export const AI_TASK_KINDS = [
  'free',
  'fix',
  'quota',
  'account',
  'host',
  'plugin',
  'terminal',
  'theme',
  'handoff',
  'menubar',
  'hotkey',
  'network',
  'network-diagnose',
  'update',
] as const
export type AiTaskKind = (typeof AI_TASK_KINDS)[number]

/**
 * The message keys of the AI dialog for `task` (spec §3.28 "每个入口的提示"): its title, the text box placeholder and
 * the example chips. Each comes from the task's own key (`ask.title.<task>`, `ask.ph.<task>`, `ask.ex.<task>.1` to
 * `.3`) when `has` knows it, otherwise from `free`'s: `ask.title`, `ask.ph.free` and `freeChips`.
 */
export function askCopy(
  task: string,
  has: (key: string) => boolean,
  freeChips: readonly string[],
): { title: string; placeholder: string; chips: string[] } {
  const own = task !== 'free'
  const title = own && has('ask.title.' + task) ? 'ask.title.' + task : 'ask.title'
  const placeholder = own && has('ask.ph.' + task) ? 'ask.ph.' + task : 'ask.ph.free'
  const chips = own ? [1, 2, 3].map((n) => 'ask.ex.' + task + '.' + n).filter(has) : []
  return { title, placeholder, chips: chips.length ? chips : freeChips.slice() }
}

/**
 * The message key the AI dialog adds after its confirm line for an Account of `family` (ADR-0031, ADR-0070): with
 * config `ask.permissions: account` every AI Task starts with the Account's own arguments, so its checks may be off;
 * otherwise a Family whose checks stay on says so, and any other Family adds nothing.
 */
export function askPermissionNote(
  state: { aiTaskPermissions?: string; families?: { id: string; aiTaskSafe?: boolean }[] } | null,
  family: string,
): 'ask.accountArgs' | 'ask.safe' | null {
  if (!state) return null
  if (state.aiTaskPermissions === 'account') return 'ask.accountArgs'
  return (state.families || []).some((f) => f.id === family && f.aiTaskSafe) ? 'ask.safe' : null
}

/**
 * Whether the Panel hands its AI Tasks to the Portal around it (ADR-0030): createPanelHandler was given
 * `ask: { bridge: 'postMessage' }` and the page sits in a frame. A Panel opened on its own is its own parent; it keeps
 * its header "Let AI do it" button and its own dialog. The page decides this when it loads.
 */
export function askBridged(boot: { ask?: { bridge?: string } | null }, win: { parent: unknown }): boolean {
  return boot.ask?.bridge === 'postMessage' && Boolean(win.parent) && win.parent !== win
}

/**
 * Hands an AI Task to the Portal around the Panel (ADR-0030) when `askBridged` says so: posts
 * `{ type: 'local-tools:ask', version: 1, preset, native: { task, text, context }, text }` to the parent with the
 * Panel's own origin as the target, and says it did, so the Panel opens no dialog of its own. Otherwise posts nothing
 * and returns false.
 */
export function askBridge(
  boot: { ask?: { bridge?: string } | null },
  opts: { task?: string; text?: string; context?: object | null } | undefined,
  win: {
    parent: { postMessage(message: unknown, targetOrigin: string): void } | null
    location: { origin: string }
  },
): boolean {
  if (!askBridged(boot, win) || !win.parent) return false
  const o = opts || {}
  const task = o.task || 'free'
  const text = o.text || ''
  win.parent.postMessage(
    {
      type: 'local-tools:ask',
      version: 1,
      preset: task,
      native: { task, text, context: o.context || {} },
      text,
    },
    win.location.origin,
  )
  return true
}

/**
 * Whether "Open settings.json" hands the file to the Portal around the Panel (spec §3.30, ADR-0033 amendment):
 * createPanelHandler was given `open: { bridge: 'postMessage' }` and the page sits in a frame. A Panel opened on its
 * own is its own parent; its server opens the file.
 */
export function openBridged(boot: { open?: { bridge?: string } | null }, win: { parent: unknown }): boolean {
  return boot.open?.bridge === 'postMessage' && Boolean(win.parent) && win.parent !== win
}

/**
 * Hands a file to the Portal around the Panel when `openBridged` says so: posts
 * `{ type: 'local-tools:open', version: 1, path }` (an absolute path, never the file's content) to the parent with the
 * Panel's own origin as the target, and says it did. Otherwise, or for a path that is not absolute, posts nothing and
 * returns false.
 */
export function openBridge(
  boot: { open?: { bridge?: string } | null },
  path: unknown,
  win: {
    parent: { postMessage(message: unknown, targetOrigin: string): void } | null
    location: { origin: string }
  },
): boolean {
  if (!openBridged(boot, win) || !win.parent) return false
  if (typeof path !== 'string' || !/^(\/|[A-Za-z]:[\\/])/.test(path)) return false
  win.parent.postMessage({ type: 'local-tools:open', version: 1, path }, win.location.origin)
  return true
}

/**
 * Whether a `message` event asks the Panel to read its state again (ADR-0006, 2026-11-02 amendment): the Portal around
 * it changed something the Panel shows (its own Unattended switch, say) and posted
 * `{ type: 'local-tools:refresh', version: 1 }`. Only the frame's own parent at the Panel's own origin counts; a Panel
 * opened on its own has no parent to listen to. The message only triggers a read, never a change.
 */
export function portalRefresh(
  event: { source: unknown; origin: string; data: unknown },
  win: { parent: unknown; location: { origin: string } },
): boolean {
  if (!win.parent || win.parent === win || event.source !== win.parent) return false
  if (event.origin !== win.location.origin) return false
  const d = event.data as { type?: unknown; version?: unknown } | null
  return Boolean(d && typeof d === 'object' && d.type === 'local-tools:refresh' && d.version === 1)
}

/**
 * The "Attached files" section of a Task Prompt (spec §3.28 "附件"), in English (ADR-0134): one line per file with its
 * absolute path and kind, plus how to look at a video. Empty without files. `heading` goes before the section title,
 * so a prompt with Markdown headings (`## `, a Task Spec from a Portal) gets one of its level. sideby's own Task
 * Prompts and the ones a Portal hands over (ADR-0030) share it, word for word.
 */
export function attachedSection(files: readonly { path: string; kind: string }[], heading = ''): string {
  if (!files.length) return ''
  const lines = files.map((f) => '- ' + f.path + ' (' + (f.kind === 'video' ? 'video' : 'image') + ')')
  if (files.some((f) => f.kind === 'video'))
    lines.push(
      'To see what a video shows, extract a few frames with ffmpeg first, for example `ffmpeg -i <video> -vf fps=1 -frames:v 5 frame-%d.png`.',
    )
  return heading + 'Attached files\n' + lines.join('\n')
}

/**
 * The Task Prompt of an AI Task (spec §3.28), in English (ADR-0134): what to do, the context given, the fixed rules,
 * pointers for the task and the invitation to contribute. `lang` decides only the language it asks to be talked to
 * in. For `free` the user's `text` is what to do; for the other tasks it follows the task's own sentence. `text` and
 * every context string go through `strip` (pass `stripSecrets`), so no key-shaped string reaches the prompt; the
 * caller still checks `text` itself to warn the user. Context carries only what the caller passes, never a credential
 * value.
 */
export function taskPrompt(
  input: {
    task: string
    text?: string
    context?: {
      account?: string
      family?: string
      findings?: readonly { code?: string; account?: string; item?: string; message: string; hint?: string }[]
      quotaReason?: string
      version?: string
      /** The custom terminal command saved now (`terminal` task). */
      terminalCustom?: string
      /** The Theme in use, for `theme`. */
      theme?: string
      /** Names of the supported terminals installed on this computer (`terminal` task). */
      terminals?: readonly string[]
      /** Auto Handoff facts, one per line, as `handoffTaskFacts` gives them (`handoff` task). */
      handoff?: readonly string[]
      /** Network Guard facts, one per line, as `networkTaskFacts` gives them (`network` task, spec §3.35). */
      network?: readonly string[]
      /** Offline route/listener/cache facts for the fixed read-only `network-diagnose` task. */
      networkDiagnose?: readonly string[]
      /** The error the last Update Check or Update showed (`update` task, spec §3.23). */
      updateError?: string
    }
    /** Files saved for the task (spec §3.28 "附件"): absolute paths and their kind. */
    attachments?: readonly { path: string; kind: string }[]
    lang: string
  },
  strip: (text: string) => { text: string; removed: boolean },
): string {
  const clean = (s: string | undefined) => strip(String(s || '')).text.trim()
  const c = input.context || {}
  const text = clean(input.text)
  const account = clean(c.account)
  const family = clean(c.family)
  const L = {
    task: 'What to do',
    context: 'Context',
    rules: 'Rules',
    pointers: 'Pointers',
    says: 'In my words: ',
    free: 'Ask me what I want to do with sideby, then do it for me.',
    fix: "Fix the problems below that sideby's health check cannot fix by itself.",
    quota: 'sideby shows no quota' + (account ? ' for ' + account : '') + '. Find out why and make it show.',
    account:
      'Help me add a ' +
      (family ? family + ' ' : '') +
      'account to sideby (a subscription, or an API address).',
    host: 'Help me add an AI coding tool (Host) that sideby does not support yet, first as a local Family Plugin.',
    plugin: 'Help me write a sideby plugin or hook.',
    theme: 'Help me pick a set of colors (a Theme) for the sideby Panel.',
    terminal: 'Help sideby open AI Tasks in the terminal I use: write a custom terminal command.',
    handoff:
      "Help me tune sideby's Auto Handoff: from my accounts, recommend when to hand over (the threshold) and in what order.",
    menubar: "I can't see sideby's quota icon in the macOS menu bar. Find out why and make it show.",
    hotkey:
      "Pick a shortcut for sideby's menu bar menu that is easy to press with one hand and that nothing else uses, and set it for me.",
    pHotkey:
      'Run `sideby menubar hotkey --json` first to see the current shortcut. Then find the combinations already taken on this Mac: the system shortcuts with enabled 1 in `defaults read com.apple.symbolichotkeys AppleSymbolicHotKeys`, and the apps in /Applications that usually hold a global shortcut (Raycast, Alfred, ChatGPT, Claude and the like), judged by their default shortcuts; do not open their config files (they may hold keys), and ask me when unsure. Ask which hand I use and which shortcuts I press often, then recommend 2 or 3 combinations that are easy to press and free (two keys are easiest, such as ⌥X; each needs ⌥, ⌘ or ⌃), and say what each takes away (⌥X no longer types ≈). Once I pick one, run `sideby menubar hotkey <keys>`: it works within seconds, with no restart; then ask me to press it and check the menu opens. If nothing happens another app took it first, so try the next. Never change the shortcuts of macOS or another app.',
    pMenubar:
      'Run `sideby menubar --json` first. `state` is `off`: it was turned off (often with "Hide from Menu Bar…" in its menu); show me the preview of `sideby menubar on`, and add `--yes` after I agree. `state` is `on` with `loaded: false`: macOS is not running it; `sideby menubar on --yes` only starts it again and changes no file. `loaded: true`: it runs but is hidden; check in turn whether the menu bar is too full or the notch covers it (hold ⌘ and drag icons), whether a menu bar organizer such as Ice, Bartender or Hidden Bar tucked it away (look in /Applications, and tell me where in its settings to move sideby, shown as osascript, out), and, on macOS 26 and later, whether osascript is allowed under System Settings › Menu Bar. The shortcut in `hotkey.label` opens the menu from anywhere, which shows it is running. Never end or restart a process that is not sideby\'s.',
    cHandoff: 'Auto Handoff now (from `sideby handoff status --json`):',
    network:
      "Help me set up sideby's network check: stop Claude and Codex when my requests would leave from a country I did not allow (for example when the proxy stopped or a node in the wrong country is picked).",
    'network-diagnose':
      'Explain the current network problem and the most likely next step from the offline diagnosis facts below.',
    cNetwork: 'Network check now (from `sideby network --json`):',
    cNetworkDiagnose: 'Offline diagnosis (from `sideby network diagnose --json`):',
    update:
      'Bring sideby and its skill up to date: the Panel showed an error while checking for or installing an update. Find out why and fix it.',
    cUpdate: 'The error the Panel showed: ',
    pUpdate:
      'Run `sideby update --json` first to see whether it reaches npm, the latest version and how sideby is installed (`canRun`). When it cannot reach npm, check the network: behind a proxy, whether the terminal that starts sideby has `HTTPS_PROXY` and the proxy is on; in mainland China the mirror `SIDEBY_UPDATE_REGISTRY=https://registry.npmmirror.com` helps, but ask me before writing it into a shell config file. When it can update, `sideby update --json` already shows the change (exit 10); run `sideby update --yes --json` after I agree. When `canRun` is false (npx, a project dependency, a global folder I cannot write), give me the `command` from its output and tell me where to run it. A skill newer than sideby is fine: updating sideby is enough. Finish with `sideby update --json` again to confirm sideby and the skill are current.',
    pNetwork:
      "Run `sideby network check --json` first and tell me where each address's requests leave from now. Ask me which countries to allow; never decide for me, and never add the current country because it is current (on a wrong network that is the wrong one). Once I say, run `sideby network allow <codes>... --json` and `sideby network on --json` without `--yes` to show me the change, and add `--yes` after I agree. Tell me: only sessions sideby starts are checked; in Codex I trust `network-hook` once in `/hooks`; `sideby run <account> --ignore-network` skips it once. If something was blocked, help me check the proxy (is it on, which node) first, then run `sideby network check --json` to confirm. It guards against proxy accidents; it does not make use from an unsupported region allowed, and never help hide where I am (time zone, fingerprints).",
    pNetworkDiagnose:
      'Explain these facts only. A reachable TCP listener does not prove that HTTP CONNECT, SOCKS or the upstream proxy works. For a SOCKS or HTTPS proxy, say that Guard currently supports HTTP CONNECT only and suggest configuring an HTTP proxy or a direct connection. If a fresh egress country is needed, ask me to run `sideby network check --json` myself. Do not change the network, configuration, code or files, do not switch the exit, and do not run any write command.',
    pHandoff:
      'Run `sideby handoff status --json` and `sideby quota --json` first to see where each account gets its quota and how much is used. Change settings only with `sideby handoff enable …` or `sideby config set handoff.<key> <value>`; show me the preview without `--yes` first, and add `--yes` only after I agree. Put accounts without quota data last in the order, and tell me how to make them show it.',
    cAccount: 'Account: ',
    cFamily: 'Family: ',
    cFindings: 'Health check findings:',
    cQuota: 'Quota reason: ',
    cVersion: 'sideby version: ',
    cTheme: 'Theme now: ',
    cCustom: 'Custom terminal command now: ',
    cTerminals: 'Supported terminals installed here: ',
    cNoTerminals: 'No supported terminal is installed here',
    cLang:
      input.lang === 'zh'
        ? 'Panel language: Chinese (talk to me in Chinese)'
        : 'Panel language: English (talk to me in English)',
    r1: 'Use the sideby skill; its references/ai-tasks.md says how. If the skill is not installed, ask me first, and with my yes run `npx skills add Adonis0123/sideby -g`.',
    r1ReadOnly:
      'If the sideby skill is installed, read its references/ai-tasks.md. If not, just say so; do not install it or run any other write command.',
    r2: 'Show me the preview of any command that changes files; add `--yes` only after I agree.',
    rReadOnly:
      'This is a fixed read-only task: do not change the network, configuration, code or files, switch the exit, or automatically run an online check.',
    r3: 'Never sign in for me and never ask me to send you an API key: I enter keys myself with `sideby key <account>`.',
    pFix: 'Run `sideby doctor --json` first; `sideby doctor --fix` fixes what it can by itself. When you are done, run `sideby doctor` and tell me what is left.',
    pQuota: 'Use `sideby quota --json` and `sideby doctor --json` to see why.',
    pAccount:
      "Take addresses, model names and variables from the vendor's official docs. When the account exists, have me enter the key with `sideby key <account>`, then try it with `sideby try <account>`. For a subscription sign-in, have me click Sign in in the Panel or run `sideby login <account>` myself.",
    pHost:
      'Start with `sideby plugins new <id>`; note the Host version and the date with every fact you gather; check it with `sideby plugins check <id>` and try it in a demo HOME.',
    pPlugin:
      'Follow the plugins guide in the sideby repository (docs/guide/plugins.md); check it with `sideby plugins check <id>`.',
    pTheme:
      'Run `sideby theme --json` first to see the Themes and the one in use, then ask me what feel I want; if I give you a screenshot, a website or a brand color, take the colors from it. Write a Theme File (JSON, colors only, never code): `{"schemaVersion":1,"name":"…","base":"teal", "leaf", "celeste", "claude" or "codex","accent":"#rrggbb","light":{…},"dark":{…}}`; usually `base` and `accent` are enough, and `light` / `dark` hold only the tokens to change (`sideby theme export teal` shows them all). Keep it in the current folder, run `sideby theme check <file>` and change what fails to the suggested values until every pair passes, then run `sideby theme preview <file>` so I can look at it in the Panel. Only when I like it, run `sideby theme import <file>` and `sideby theme use <name>`; otherwise keep changing it. `sideby theme use --undo` goes back at any time.',
    pTerminal:
      "Ask me which terminal I use first. Read only that terminal's official docs and its `--help` to find how it opens a new window that runs one command in a given folder, and note the version you read. Write it as a template: `{cmd}` is the command and `{cwd}` the folder; sideby fills them in as separate arguments, no shell runs it. Save it with `sideby terminal --custom '<template>'`, which changes sideby's settings, so ask me first. Then have me click Let AI do it in the Panel once to try it; if it does not open, look at the error with me and fix the template.",
    share:
      'When it works, ask me whether to share the improvement with sideby. Only with my yes, follow the CONTRIBUTING.md of the sideby repository to open a pull request, and first remove my own account names, paths and emails.',
    shareTerminal:
      'When it works, ask me whether to make this terminal built into sideby. Only with my yes, add a row to the terminal table in src/core/terminal.ts of the sideby repository with tests, follow its CONTRIBUTING.md to open a pull request, and first remove my own account names, paths and emails.',
  }
  const task = AI_TASK_KINDS.indexOf(input.task as AiTaskKind) >= 0 ? input.task : 'free'
  const fixedReadOnly = task === 'network-diagnose'
  const sentence = (L as Record<string, string>)[task] || L.free
  const what = fixedReadOnly
    ? sentence
    : task === 'free'
      ? text || sentence
      : text
        ? sentence + '\n' + L.says + text
        : sentence
  const facts: string[] = []
  if (!fixedReadOnly && account) facts.push('- ' + L.cAccount + account)
  if (!fixedReadOnly && family) facts.push('- ' + L.cFamily + family)
  const findings = fixedReadOnly ? [] : c.findings || []
  if (findings.length) {
    facts.push('- ' + L.cFindings)
    findings.forEach((f, i) => {
      const where = [clean(f.account), clean(f.item)].filter(Boolean).join(' · ')
      const code = clean(f.code)
      facts.push(
        '  ' +
          (i + 1) +
          '. ' +
          (code ? '[' + code + '] ' : '') +
          (where ? where + ': ' : '') +
          clean(f.message),
      )
      const hint = clean(f.hint)
      if (hint) facts.push('     ' + hint)
    })
  }
  const reason = fixedReadOnly ? '' : clean(c.quotaReason)
  if (reason) facts.push('- ' + L.cQuota + reason)
  if (task === 'terminal') {
    const custom = clean(c.terminalCustom)
    if (custom) facts.push('- ' + L.cCustom + custom)
    const terms = (c.terminals || []).map(clean).filter(Boolean)
    facts.push('- ' + (terms.length ? L.cTerminals + terms.join(', ') : L.cNoTerminals))
  }
  if (task === 'theme') {
    const now = clean(c.theme)
    if (now) facts.push('- ' + L.cTheme + now)
  }
  if (task === 'handoff') {
    const lines = (c.handoff || []).map(clean).filter(Boolean)
    if (lines.length) facts.push('- ' + L.cHandoff, ...lines.map((l) => '  - ' + l))
  }
  if (task === 'network') {
    const lines = (c.network || []).map(clean).filter(Boolean)
    if (lines.length) facts.push('- ' + L.cNetwork, ...lines.map((l) => '  - ' + l))
  }
  if (task === 'network-diagnose') {
    const lines = (c.networkDiagnose || []).map(clean).filter(Boolean)
    if (lines.length) facts.push('- ' + L.cNetworkDiagnose, ...lines.map((l) => '  - ' + l))
  }
  if (task === 'update') {
    const err = clean(c.updateError)
    if (err) facts.push('- ' + L.cUpdate + err)
  }
  const version = fixedReadOnly ? '' : clean(c.version)
  if (version) facts.push('- ' + L.cVersion + version)
  facts.push('- ' + L.cLang)
  const pointerKey =
    task === 'network-diagnose' ? 'pNetworkDiagnose' : 'p' + task.charAt(0).toUpperCase() + task.slice(1)
  const pointer = (L as Record<string, string>)[pointerKey]
  const parts = [L.task + '\n' + what, L.context + '\n' + facts.join('\n')]
  const attached = fixedReadOnly ? '' : attachedSection(input.attachments || [])
  if (attached) parts.push(attached)
  parts.push(
    L.rules +
      '\n- ' +
      (fixedReadOnly ? L.r1ReadOnly : L.r1) +
      '\n- ' +
      (fixedReadOnly ? L.rReadOnly : L.r2) +
      '\n- ' +
      L.r3,
  )
  if (pointer) parts.push(L.pointers + '\n' + pointer)
  if (task !== 'network-diagnose') parts.push(task === 'terminal' ? L.shareTerminal : L.share)
  return parts.join('\n\n')
}

/**
 * The accounts an AI Task can start (spec §3.28), in the order the dialog lists them: signed-in subscription
 * accounts first, then API accounts, each by ref. A subscription that is not signed in cannot start one.
 */
export function aiTaskAccounts<A extends { ref: string; kind?: string; login?: string }>(
  accounts: readonly A[],
): A[] {
  const by = (x: A, y: A) => (x.ref < y.ref ? -1 : x.ref > y.ref ? 1 : 0)
  const subs = accounts.filter((a) => a.kind !== 'api' && a.login === 'logged-in').sort(by)
  const apis = accounts.filter((a) => a.kind === 'api').sort(by)
  return subs.concat(apis)
}

/**
 * Whether a quota cell offers "Ask AI why" (spec §3.28): it shows no data or an error the user cannot fix with a
 * button of its own. Quota that is off (it has its own switch), an API account and a Family without a public source
 * do not.
 */
export function quotaAskable(reason: string | undefined): boolean {
  if (!reason) return false
  return ['not-enabled', 'api-account', 'no-source'].indexOf(reason) < 0
}

/** A file size for an attachment tile (spec §3.28 "附件"): KB below 1 MB, MB with one decimal from there. */
export function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB'
  const mb = bytes / (1024 * 1024)
  return (mb < 10 ? Math.round(mb * 10) / 10 : Math.round(mb)) + ' MB'
}

/** Findings as an AI Task's context carries them: only the fields a Task Prompt shows. */
export function taskFindings(
  findings: readonly { code?: string; account?: string; item?: string; message: string; hint?: string }[],
): { code?: string; account?: string; item?: string; message: string; hint?: string }[] {
  return findings.map((f) => {
    const out: { code?: string; account?: string; item?: string; message: string; hint?: string } = {
      message: String(f.message),
    }
    if (f.code) out.code = f.code
    if (f.account) out.account = f.account
    if (f.item) out.item = f.item
    if (f.hint) out.hint = f.hint
    return out
  })
}

/**
 * The theme and language the Panel shows (spec §3.29). A Panel that can write takes them from config `panel`; a
 * read-only one from what this browser saved. `language` is empty for the browser's own language.
 */
export function panelPrefs(
  config: { theme?: string; language?: string },
  local: { theme: string; lang: string },
  fromConfig: boolean,
): { theme: string; language: string } {
  if (!fromConfig) return { theme: local.theme, language: local.lang }
  const theme = config.theme === 'light' || config.theme === 'dark' ? config.theme : 'system'
  const language = config.language === 'en' || config.language === 'zh' ? config.language : ''
  return { theme, language }
}

/**
 * What this browser's own choice adds to config `panel` the first time this version opens (spec §3.29): only keys
 * config does not have yet, and only a choice the person made, not a default. Null when nothing is to be written.
 */
export function panelMigration(
  config: { theme?: string; language?: string },
  local: { theme: string; lang: string },
): { theme?: string; language?: string } | null {
  const patch: { theme?: string; language?: string } = {}
  if (config.theme === undefined && (local.theme === 'light' || local.theme === 'dark'))
    patch.theme = local.theme
  if (config.language === undefined && (local.lang === 'en' || local.lang === 'zh'))
    patch.language = local.lang
  return patch.theme || patch.language ? patch : null
}

/**
 * A key press in the Panel's shortcut recorder as config `menubar.hotkey` writes it (`ctrl+opt+s`), or null while only
 * modifiers are held or the key is not a letter or digit. Reads `code`, not `key`: on a Mac ⌥S types "ß".
 */
export function hotkeyFromKey(e: {
  code: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}): string | null {
  const m = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code)
  if (!m) return null
  const mods = [e.ctrlKey && 'ctrl', e.altKey && 'opt', e.shiftKey && 'shift', e.metaKey && 'cmd'].filter(
    Boolean,
  )
  if (!mods.length) return null
  return [...mods, (m[1] || m[2])!.toLowerCase()].join('+')
}

/**
 * Whether a key press in the shortcut recorder is only a modifier being held (`wait`: the letter is still to come) or
 * a key the menu bar shortcut cannot use (`unsupported`: an arrow, F-key, Space and the like), so the recorder can say
 * so at once instead of looking stuck. A letter or digit is neither (see `hotkeyFromKey`).
 */
export function hotkeyPressKind(code: string): 'key' | 'wait' | 'unsupported' {
  if (/^(?:Key[A-Z]|Digit[0-9])$/.test(code)) return 'key'
  if (/^(?:Meta|Control|Alt|Shift|OS|CapsLock|Fn)/.test(code) || code === '') return 'wait'
  return 'unsupported'
}

/**
 * The line under the start-at-login switch (spec §3.29) as a message key, whether it is on, whether the switch can
 * be moved, and the action beside it: `fix` turns it on again so it starts this sideby. Read-only: no switch, no action.
 */
export function autostartNote(
  s: { supported: boolean; state: string; current: boolean; loaded?: boolean } | null,
  readOnly: boolean,
): { key: string; on: boolean; toggle: boolean; action: 'fix' | null } {
  if (!s) return { key: 'as.checking', on: false, toggle: false, action: null }
  if (!s.supported) return { key: 'as.unsupported', on: false, toggle: false, action: null }
  if (s.state === 'foreign') return { key: 'as.foreign', on: false, toggle: false, action: null }
  const on = s.state === 'on' || s.state === 'stale'
  // Not running comes after stale (that fix starts it too) and before another copy (the icon is what is missing).
  const fix =
    s.state === 'stale'
      ? 'as.stale'
      : on && s.loaded === false
        ? 'as.notRunning'
        : on && !s.current
          ? 'as.other'
          : null
  return { key: fix || 'as.hint', on, toggle: !readOnly, action: fix && !readOnly ? 'fix' : null }
}

/**
 * The facts an Auto Handoff AI Task carries (spec §3.29), one per line, named as `sideby handoff status --json`
 * names them: the settings, the order per Family, and where each account's quota comes from. Account refs only,
 * never an email. `status` is the readiness, when the page has it.
 */
export function handoffTaskFacts(
  settings: {
    auto: boolean
    sameFamily: boolean
    threshold: number
    prepareAt: number
    waitIfResetWithinMinutes?: number
    countdownSeconds?: number
    families?: Record<string, { policy: string; order: readonly string[] }>
  },
  starters: readonly string[],
  accounts: readonly LogicAccount[],
  now: number,
  status?: {
    families?: readonly { family: string; ready: boolean; problems: readonly string[] }[]
    nextSteps?: readonly string[]
  } | null,
): string[] {
  const out = [
    'auto: ' + settings.auto,
    'sameFamily: ' + settings.sameFamily,
    'threshold: ' + settings.threshold,
    'prepareAt: ' + settings.prepareAt,
  ]
  if (settings.waitIfResetWithinMinutes !== undefined)
    out.push('waitIfResetWithinMinutes: ' + settings.waitIfResetWithinMinutes)
  if (settings.countdownSeconds !== undefined) out.push('countdownSeconds: ' + settings.countdownSeconds)
  out.push('families that can start a handoff: ' + (starters.length ? starters.join(', ') : 'none'))
  const fams = settings.families || {}
  for (const f of Object.keys(fams).sort()) {
    const o = fams[f]!
    out.push('order of ' + f + ': ' + o.policy + (o.order.length ? ' [' + o.order.join(', ') + ']' : ''))
  }
  for (const a of accounts) {
    const q = a.quota as { status: string; source?: string; reason?: string } | undefined
    let line: string
    if (a.kind === 'api') line = 'API account, no quota'
    else if (q && q.status === 'ok') {
      const p = quotaPressure(a, now)
      line = 'quota from ' + (q.source || 'unknown') + (p >= 0 ? ', ' + Math.round(p) + '% used' : '')
    } else line = 'no quota data' + (q?.reason ? ' (' + q.reason + ')' : '')
    if (a.kind !== 'api' && a.login && a.login !== 'logged-in') line += ', ' + a.login
    out.push(a.ref + ': ' + line)
  }
  for (const f of status?.families || [])
    if (!f.ready && f.problems.length) out.push('not ready, ' + f.family + ': ' + f.problems.join('; '))
  if (status?.nextSteps?.length) out.push('next steps: ' + status.nextSteps.join('; '))
  return out
}

/**
 * Whether a click on `target` inside a foldable row leaves the row as it is: a control, a tooltip, or anything in
 * the open details, whose lines (a Same Login row's directories among them) are there to use, not to close the row.
 */
export function foldSkips(target: { closest(selector: string): unknown }): boolean {
  return Boolean(target.closest('button, a, input, select, textarea, .tip, .row-detail'))
}

/** The Panel's layout bands, widest first; page-styles.ts hangs its narrow-screen rules on them. */
export type WidthTier = 'wide' | 'medium' | 'narrow' | 'phone'

export function widthTier(width: number): WidthTier {
  return width <= 560 ? 'phone' : width <= 760 ? 'narrow' : width <= 1100 ? 'medium' : 'wide'
}

/**
 * Follows a viewport width that changes frame by frame (a window being dragged, a Portal's sidebar sliding open
 * around the Panel's frame) and calls `apply` with the new band as soon as the width crosses into one, so the layout
 * moves together with the sliding edge instead of after it. For `settleMs` after that (restarted while the width keeps
 * moving) it only notes further crossings, then applies the band the width came to rest in if that differs, so one
 * gesture changes the layout at most twice and never flickers on every frame. Returns the function to call with each
 * new width.
 */
export function widthFollower<T>(
  shown: T,
  tierOf: (width: number) => T,
  apply: (tier: T) => void,
  settleMs: number,
  timers: { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void },
): (width: number) => void {
  let current = shown
  let latest = shown
  let timer: unknown = null
  const settle = () => {
    timer = null
    if (latest === current) return
    current = latest
    apply(latest)
  }
  return (width) => {
    latest = tierOf(width)
    if (timer !== null) {
      timers.clear(timer)
      timer = timers.set(settle, settleMs)
      return
    }
    if (latest === current) return
    current = latest
    apply(latest)
    timer = timers.set(settle, settleMs)
  }
}

// ---------- Session History (spec §3.33) ----------

/**
 * Whether the end of a list is close enough to load its next page: within `margin` px of the bottom of what can be
 * seen, which is the viewport where the list's box grows with its rows (the page scrolls, not the box).
 */
export function tailInView(tailTop: number, boxBottom: number, viewHeight: number, margin = 200): boolean {
  return tailTop < Math.min(boxBottom, viewHeight) + margin
}

/** When a History row was last active: "x min ago" within a week, then its date (key `time.on`). */
export function historyWhen(
  iso: string | undefined,
  now: number,
): { key: string; n?: number; date?: string } | null {
  const ts = Date.parse(iso || '')
  if (!Number.isFinite(ts)) return null
  const ms = Math.max(0, now - ts)
  if (ms < 7 * 86_400_000) return updatedAge(ms)
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return { key: 'time.on', date: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) }
}

/**
 * When the words for `iso` (historyWhen, and the page's date, which shows the year only for another year) change
 * next, as a time after `now`: the next minute under an hour, the next hour under a day, the next day under a week
 * (the seventh is when they turn into a date), and after that the next New Year. Infinity for a time that is not a date.
 */
export function historyWhenNext(iso: string | undefined, now: number): number {
  const ts = Date.parse(iso || '')
  if (!Number.isFinite(ts)) return Number.POSITIVE_INFINITY
  const ms = Math.max(0, now - ts)
  if (ms < 7 * 86_400_000) {
    const step = ms < 3_600_000 ? 60_000 : ms < 86_400_000 ? 3_600_000 : 86_400_000
    return ts + (Math.floor(ms / step) + 1) * step
  }
  return new Date(new Date(now).getFullYear() + 1, 0, 1).getTime()
}

/**
 * A date formatter that keeps one Intl.DateTimeFormat per locale and options: `toLocaleDateString(locale, options)`
 * builds a new one on every call, which was most of the time a long list spent showing its dates.
 */
export function dateFormatter(): (date: Date, locale: string, options: Intl.DateTimeFormatOptions) => string {
  const made = new Map<string, Intl.DateTimeFormat>()
  return (date, locale, options) => {
    const key = `${locale} ${JSON.stringify(options)}`
    let f = made.get(key)
    if (!f) {
      f = new Intl.DateTimeFormat(locale, options)
      made.set(key, f)
    }
    return f.format(date)
  }
}

/** Everything a History row shows and its buttons act on, so a row drawn from the same can be kept as it is. */
export function historyRowSig(
  session: unknown,
  words: readonly string[],
  noProject: boolean,
  lang: string,
): string {
  return JSON.stringify([lang, words, Boolean(noProject), session])
}

/** `text` cut into the parts that match one of `words` (any case) and the parts between, for highlighting. */
export function highlightParts(text: string, words: readonly string[]): { text: string; hit: boolean }[] {
  const low = text.toLowerCase()
  const marks: [number, number][] = []
  for (const w of words) {
    const lw = w.toLowerCase()
    if (!lw) continue
    for (let at = low.indexOf(lw); at >= 0; at = low.indexOf(lw, at + lw.length))
      marks.push([at, at + lw.length])
  }
  marks.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  const out: { text: string; hit: boolean }[] = []
  let pos = 0
  for (const [from, to] of marks) {
    if (to <= pos) continue
    const start = Math.max(from, pos)
    if (start > pos) out.push({ text: text.slice(pos, start), hit: false })
    out.push({ text: text.slice(start, to), hit: true })
    pos = to
  }
  if (pos < text.length) out.push({ text: text.slice(pos), hit: false })
  return out
}

/**
 * What an empty History list says, and which way out it offers: a wider time range, searching tool output too.
 * Null while there are rows.
 */
export function historyEmpty(v: {
  q: string
  since: string
  state: string
  total: number
  tools: boolean
  project: string
  /** Accounts sideby found, and the Sessions stored for all of them, in any time. */
  accounts: number
  stored: number
  /** The chosen AI is one sideby reads no past Sessions of. */
  unreadable?: boolean
}): { key: string; widen: boolean; tools: boolean; accounts?: boolean; everywhere?: boolean } | null {
  if (v.total > 0) return null
  const searching = v.q.trim() !== ''
  const widen = v.since !== 'all'
  if (v.state === 'building') return { key: 'hist.emptyBuilding', widen: false, tools: false }
  if (v.unreadable) return { key: 'hist.emptyUnreadable', widen: false, tools: false }
  if (v.accounts === 0) return { key: 'hist.emptyNoAccounts', widen: false, tools: false, accounts: true }
  if (v.stored === 0 && !searching) return { key: 'hist.emptyNone', widen: false, tools: false }
  if (searching && v.project)
    return { key: 'hist.emptyMatchProject', widen, tools: !v.tools, everywhere: true }
  if (searching) return { key: 'hist.emptyMatch', widen, tools: !v.tools }
  if (v.project) return { key: 'hist.emptyProject', widen, tools: false }
  return { key: widen ? 'hist.emptySince' : 'hist.emptyNone', widen, tools: false }
}

/** A Session's messages for reading, with each run of tool calls folded into one line naming the tools. */
export function foldToolCalls<
  T extends { role: string; text: string; tool?: string; n: number; at?: string },
>(messages: readonly T[]): (T | { role: 'tools'; tools: string[]; n: number; at?: string })[] {
  const out: (T | { role: 'tools'; tools: string[]; n: number; at?: string })[] = []
  for (const m of messages) {
    const last = out[out.length - 1]
    if (m.role !== 'tool') out.push(m)
    else if (last && last.role === 'tools') (last as { tools: string[] }).tools.push(m.tool || m.text)
    else
      out.push(
        m.at
          ? { role: 'tools', tools: [m.tool || m.text], n: m.n, at: m.at }
          : { role: 'tools', tools: [m.tool || m.text], n: m.n },
      )
  }
  return out
}

/** One block of a message read as Markdown, for the conversation viewer. Text stays text: the page builds nodes. */
export type MdBlock =
  | { type: 'p'; text: string }
  | { type: 'h'; level: number; text: string }
  | { type: 'code'; lang: string; text: string }
  | { type: 'quote'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; head: string[]; align: ('left' | 'center' | 'right' | '')[]; rows: string[][] }
  | { type: 'hr' }

/**
 * Splits a message into Markdown blocks: headings, fenced code, quotes, lists, GitHub tables, rules and paragraphs.
 * An unclosed fence (a message cut short) runs to the end. Anything else is a paragraph, line breaks kept.
 */
export function mdBlocks(text: string): MdBlock[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: MdBlock[] = []
  const cells = (line: string) => {
    let s = line.trim()
    if (s.startsWith('|')) s = s.slice(1)
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
    return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
  }
  const isRule = (line: string) =>
    /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line) && line.includes('-')
  const listItem = (line: string) => /^\s{0,3}([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(line)
  let para: string[] = []
  const flush = () => {
    if (para.length) out.push({ type: 'p', text: para.join('\n') })
    para = []
  }
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const fence = /^\s{0,3}(`{3,}|~{3,})\s*([\w+-]*)/.exec(line)
    if (fence) {
      flush()
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) body.push(lines[i++]!)
      i++
      out.push({ type: 'code', lang: fence[2] || '', text: body.join('\n') })
      continue
    }
    if (!line.trim()) {
      flush()
      i++
      continue
    }
    const head = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (head) {
      flush()
      out.push({ type: 'h', level: head[1]!.length, text: head[2]! })
      i++
      continue
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush()
      out.push({ type: 'hr' })
      i++
      continue
    }
    if (line.includes('|') && i + 1 < lines.length && isRule(lines[i + 1]!)) {
      const headCells = cells(line)
      const align = cells(lines[i + 1]!).map((c) =>
        c.startsWith(':') && c.endsWith(':')
          ? 'center'
          : c.endsWith(':')
            ? 'right'
            : c.startsWith(':')
              ? 'left'
              : '',
      )
      if (align.length === headCells.length) {
        flush()
        const rows: string[][] = []
        i += 2
        while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim()) {
          const r = cells(lines[i++]!)
          rows.push(headCells.map((_, k) => r[k] ?? ''))
        }
        out.push({ type: 'table', head: headCells, align, rows })
        continue
      }
    }
    if (/^\s{0,3}>/.test(line)) {
      flush()
      const body: string[] = []
      while (i < lines.length && /^\s{0,3}>/.test(lines[i]!))
        body.push(lines[i++]!.replace(/^\s{0,3}>\s?/, ''))
      out.push({ type: 'quote', text: body.join('\n') })
      continue
    }
    const item = listItem(line)
    // A list may start right under a paragraph line; a numbered one only from 1, as in CommonMark.
    if (item && (!para.length || !/\d/.test(item[1]!) || /^1\D/.test(item[1]!))) {
      flush()
      const ordered = /\d/.test(item[1]!)
      const items: string[] = []
      while (i < lines.length) {
        const m = listItem(lines[i]!)
        if (m && /\d/.test(m[1]!) === ordered) items.push(m[2]!)
        else if (items.length && lines[i]!.trim() && /^\s{2,}/.test(lines[i]!))
          items[items.length - 1] += '\n' + lines[i]!.trim()
        else break
        i++
      }
      out.push({ type: 'list', ordered, items })
      continue
    }
    para.push(line)
    i++
  }
  flush()
  return out
}

/** Inline Markdown in one block: `code`, **bold**, *italic*, and [links](https://…) with a web address only. */
export function mdInline(
  text: string,
): { t: 'text' | 'code' | 'b' | 'i' | 'a'; text: string; href?: string }[] {
  const out: { t: 'text' | 'code' | 'b' | 'i' | 'a'; text: string; href?: string }[] = []
  const re =
    /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|\*([^*\s][^*\n]*?)\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push({ t: 'text', text: text.slice(last, m.index) })
    if (m[1]) out.push({ t: 'code', text: m[2]!.trim() || m[2]! })
    else if (m[3] || m[4]) out.push({ t: 'b', text: (m[3] || m[4])! })
    else if (m[5]) out.push({ t: 'i', text: m[5] })
    else out.push({ t: 'a', text: m[6]!, href: m[7]! })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ t: 'text', text: text.slice(last) })
  return out
}

/** The History filters a reload keeps. A tool-output search is left out: it reads every file again. */
export type HistFilters = {
  q: string
  since: string
  family: string
  account: string
  project: string
  category: string
  closed: boolean
  scripts: boolean
}

/** The History filters saved before a reload, each dropped back to its default when it is missing or malformed. */
export function histFilters(raw: unknown): HistFilters {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const str = (v: unknown) => (typeof v === 'string' && v.length <= 1000 ? v : '')
  const since = str(o.since)
  return {
    q: str(o.q),
    since: ['today', '7d', '30d', 'all'].includes(since) ? since : '30d',
    family: str(o.family),
    account: str(o.account),
    project: str(o.project),
    category: str(o.category),
    closed: o.closed === true,
    scripts: o.scripts === true,
  }
}

/**
 * Saves one Auto Handoff change from the Handoff page (spec §3.17 "接力规则"): every change applies at once, and
 * the toast offers the undo the server read from the config as it was. Undoing offers no undo of its own.
 */
export async function saveHandoffChange(
  post: (path: string, body: object) => Promise<{ undo?: Record<string, unknown> }>,
  change: Record<string, unknown>,
  opts: { noUndo?: boolean } = {},
): Promise<{ undo: Record<string, unknown> | null }> {
  const r = await post('/api/handoff/configure', { change, confirm: true })
  return { undo: opts.noUndo || !r.undo ? null : r.undo }
}

/**
 * What the Handoff page shows after confirming the plan that turns Auto Handoff on (ADR-0013): the plan again when
 * it changed since it was shown (unless nothing is left to do) or is blocked, the first step that failed, or done.
 */
export function enableOutcome<
  P extends { alreadyOn?: boolean; blocked?: unknown },
  S extends { ok: boolean },
>(r: {
  changed?: boolean
  plan: P
  results: S[]
}): { kind: 'changed' | 'blocked'; plan: P } | { kind: 'failed'; step: S; plan: P } | { kind: 'done' } {
  if (r.changed && !r.plan.alreadyOn) return { kind: 'changed', plan: r.plan }
  if (r.plan.blocked) return { kind: 'blocked', plan: r.plan }
  const bad = r.results.find((x) => !x.ok)
  return bad ? { kind: 'failed', step: bad, plan: r.plan } : { kind: 'done' }
}

// ---------- Unattended Mode (spec §3.37) ----------

/**
 * A moment as the Unattended page says it, relative to now in this computer's time zone: today (`08:00`), tomorrow,
 * a weekday within the coming week (0 = Sunday, as `Date.getDay`), else a date. The page words it in its language.
 */
export function uaWhen(
  atMs: number,
  nowMs: number,
): {
  hhmm: string
  day: 'today' | 'tomorrow' | 'week' | 'date'
  weekday: number
  month: number
  date: number
} {
  const d = new Date(atMs)
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((midnight(d) - midnight(new Date(nowMs))) / 86400000)
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 1 && days < 7 ? 'week' : 'date'
  return { hhmm, day, weekday: d.getDay(), month: d.getMonth() + 1, date: d.getDate() }
}

/**
 * The status card's sentence (like Android's Do Not Disturb): on (by a Slot or by hand), paused, or off; with the
 * Slot, when it ends or comes back, and when a Slot turns it on next. `noEnd`: the Schedule covers every hour.
 */
export function uaStatusParts(s: {
  on: boolean
  reason: string
  until?: string
  slotNumber?: number
  next?: { at: string; slotNumber?: number }
}): {
  state: 'on' | 'paused' | 'off'
  byHand: boolean
  slot: number | null
  until: number | null
  noEnd: boolean
  next: { at: number; slot: number | null } | null
} {
  const until = s.until ? Date.parse(s.until) : null
  const state = s.on && s.reason !== 'session' ? 'on' : s.reason === 'paused' ? 'paused' : 'off'
  return {
    state,
    byHand: state === 'on' && s.reason === 'manual',
    slot: s.slotNumber ? s.slotNumber - 1 : null,
    until,
    noEnd: state !== 'off' && until === null,
    next: s.next
      ? { at: Date.parse(s.next.at), slot: s.next.slotNumber ? s.next.slotNumber - 1 : null }
      : null,
  }
}

/**
 * Effective Unattended state and Desktop Presence controls for the Panel (`ADR-0094`), kept separate from
 * `uaStatusParts` so the legacy status shape stays exact while the page shows asking/paused/unattended.
 */
export function uaEffectiveParts(s: {
  on: boolean
  reason: string
  until?: string
  slotNumber?: number
  next?: { at: string; slotNumber?: number }
  askWhileHere?: boolean
  askWhileHerePrompt?: boolean
  whenAway?: { enabled: boolean; idleMinutes?: number }
  presence?: { state?: string; reason?: string }
  effective?: {
    state: 'asking' | 'paused' | 'unattended'
    askNormally: boolean
    reason: string
    until?: string
  }
}): {
  effectiveState: 'asking' | 'paused' | 'unattended'
  effectiveReason: string
  effectiveUntil: number | null
  effectiveNoEnd: boolean
  armedSlot: boolean
  askingHere: boolean
  whenAwayOn: boolean
  askWhileHereOn: boolean
  askWhileHerePrompt: boolean
} {
  const armedSlot = s.on && s.reason === 'slot'
  const effectiveState = s.effective
    ? s.effective.state
    : s.on && s.reason !== 'session'
      ? 'unattended'
      : s.reason === 'paused'
        ? 'paused'
        : 'asking'
  const effectiveReason = s.effective
    ? s.effective.reason
    : s.reason === 'manual'
      ? 'manual'
      : s.reason === 'slot'
        ? 'slot'
        : s.reason === 'paused'
          ? 'paused'
          : 'off'
  const rawUntil = s.effective ? s.effective.until : s.until
  const parsed = rawUntil ? Date.parse(rawUntil) : Number.NaN
  const effectiveUntil = Number.isFinite(parsed) ? parsed : null
  const effectiveNoEnd = effectiveState !== 'asking' && effectiveUntil === null
  const askingHere =
    effectiveState === 'asking' && (effectiveReason === 'here-in-slot' || effectiveReason === 'probe-failed')
  return {
    effectiveState,
    effectiveReason,
    effectiveUntil,
    effectiveNoEnd,
    armedSlot,
    askingHere,
    whenAwayOn: Boolean(s.whenAway?.enabled),
    askWhileHereOn: s.askWhileHere === true,
    askWhileHerePrompt: s.askWhileHerePrompt === true,
  }
}

/**
 * What "Turn on now" offers (spec §3.37): until the current or next Slot ends (only when there is one within 72
 * hours), 4 hours, 12 hours, or a time the user picks. The first is chosen; without a Slot, 12 hours.
 */
export function uaOnChoices(
  slotEnd: string | undefined,
  nowMs: number,
): { options: { id: 'slot' | '4h' | '12h' | 'time'; until: number | null }[]; chosen: 'slot' | '12h' } {
  const hour = 3600000
  const options: { id: 'slot' | '4h' | '12h' | 'time'; until: number | null }[] = []
  if (slotEnd) options.push({ id: 'slot', until: Date.parse(slotEnd) })
  options.push(
    { id: '4h', until: nowMs + 4 * hour },
    { id: '12h', until: nowMs + 12 * hour },
    { id: 'time', until: null },
  )
  return { options, chosen: slotEnd ? 'slot' : '12h' }
}

/**
 * When a picked clock time (`HH:MM`) is: today when that is still ahead, else tomorrow, built from the day so a clock
 * change in between does not move the hour (the server reads `until` the same way). Null for anything else.
 */
export function uaPickTime(hhmm: string, nowMs: number): { until: number; tomorrow: boolean } | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm)
  if (!m) return null
  const now = new Date(nowMs)
  const [y, mo, d] = [now.getFullYear(), now.getMonth(), now.getDate()]
  const today = new Date(y, mo, d, Number(m[1]), Number(m[2])).getTime()
  return today > nowMs
    ? { until: today, tomorrow: false }
    : { until: new Date(y, mo, d + 1, Number(m[1]), Number(m[2])).getTime(), tomorrow: true }
}

/** What follows a Slot's end time: `next` (it ends the next day) or `whole` (start equals end: 24 hours). */
export function uaSlotNight(slot: { start: string; end: string }): 'next' | 'whole' | '' {
  return slot.end === slot.start ? 'whole' : slot.end < slot.start ? 'next' : ''
}

/**
 * A Slot's days as runs of days in a row, Monday first (0 = Monday): `[[0, 4]]` for Monday to Friday, `[[4, 0]]` for
 * Friday to Monday; `all` when every day is in it.
 */
export function uaDayRuns(days: readonly string[]): { all: boolean; runs: [number, number][] } {
  const days7 = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
  const on = days7.map((d) => days.includes(d))
  if (on.every(Boolean)) return { all: true, runs: [] }
  const first = on.indexOf(false)
  const runs: [number, number][] = []
  for (let k = 1; k <= 7; k++) {
    const i = (first + k) % 7
    if (!on[i]) continue
    const last = runs[runs.length - 1]
    if (k > 1 && on[(i + 6) % 7] && last) last[1] = i
    else runs.push([i, i])
  }
  return { all: false, runs: runs.sort((a, b) => a[0] - b[0]) }
}

/** A day chip pressed: the days with it added or taken away, in week order; null when it would leave none. */
export function uaToggleDay(days: readonly string[], day: string): string[] | null {
  const days7 = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
  const next = days.includes(day) ? days.filter((d) => d !== day) : [...days, day]
  return next.length ? days7.filter((d) => next.includes(d)) : null
}

/** Whether two Slots cover the same days and times (names aside). */
export function uaSameSlot(
  a: { days: readonly string[]; start: string; end: string },
  b: { days: readonly string[]; start: string; end: string },
): boolean {
  return (
    a.start === b.start &&
    a.end === b.end &&
    a.days.length === b.days.length &&
    a.days.every((d) => b.days.includes(d))
  )
}

/**
 * Pending Decisions grouped by the Session that left them, the group with the newest one first and each group oldest
 * first; those kept outside a Session (`sideby unattended defer` in a terminal) form one group without a session.
 */
export function uaGroupPending<D extends { id: string; at: string; sessionId?: string }>(
  list: readonly D[],
): { key: string; first: D; items: D[] }[] {
  const groups = new Map<string, D[]>()
  for (const d of [...list].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id))) {
    const key = d.sessionId ? `s:${d.sessionId}` : 'none'
    groups.set(key, [...(groups.get(key) ?? []), d])
  }
  const newest = (items: D[]) => Date.parse(items[items.length - 1]!.at)
  return [...groups]
    .sort(([, a], [, b]) => newest(b) - newest(a))
    .map(([key, items]) => ({ key, first: items[0]!, items }))
}

/**
 * Where a new toast goes among the shown ones: `replaces`, a keyed one with the same key and other text (the theme's
 * toast, say); `merges`, one with the same text, and the same key when the new one has a key, so two marks that each
 * carry an Undo stay two toasts with their own Undo.
 */
export function toastMerge<T extends { text: string; key: string | null }>(
  shown: readonly T[],
  text: string,
  key?: string | null,
): { replaces: T | undefined; merges: T | undefined } {
  return {
    replaces: key ? shown.find((x) => x.key === key && x.text !== text) : undefined,
    merges: shown.find((x) => x.text === text && (!key || x.key === key)),
  }
}

/**
 * Rows grouped by their card (ADR-0126, `card`: same session, kept close together), each card where its first row is,
 * its rows in the order given. A row with no card is a card of its own. Only display: a card's Done acts on exactly
 * the rows it holds here. A card one of whose rows in `all` is in `gone` (marked done here, the list not read again
 * yet) is no longer known to be one: its rows show alone until the next read works the cards out again.
 */
export function uaCards<D extends { id: string; card?: string }>(
  list: readonly D[],
  all: readonly { id: string; card?: string }[] = [],
  gone: Readonly<Record<string, unknown>> = {},
): { key: string; items: D[] }[] {
  const split = new Set<string>()
  for (const d of all) if (d.card && gone[d.id]) split.add(d.card)
  const out: { key: string; items: D[] }[] = []
  const byKey = new Map<string, { key: string; items: D[] }>()
  for (const d of list) {
    const key = d.card && !split.has(d.card) ? d.card : d.id
    let c = byKey.get(key)
    if (!c) {
      c = { key, items: [] }
      byKey.set(key, c)
      out.push(c)
    }
    c.items.push(d)
  }
  return out
}

/**
 * Pending Decisions grouped by Project, then by the Session that left them, as the Unattended page and `sideby
 * unattended pending` show them (spec §3.37, ADR-0078). What nobody touched (`open`) comes first at every level: a
 * Project with an open one before the others, the newest open one first, then the rest by their newest one, and the
 * group without a Project (`project` '') last. Inside a Project a Session's open ones and its other ones are two
 * blocks, so every open block comes before every replied one, each set ordered the same way; inside a block the
 * replied ones before the done ones, each oldest first. Counts are per state.
 */
export function uaGroupByProject<
  D extends {
    id: string
    at: string
    sessionId?: string
    project: string
    projectName: string
    state?: string
  },
>(
  list: readonly D[],
): {
  key: string
  project: string
  name: string
  open: number
  replied: number
  done: number
  sessions: { key: string; first: D; items: D[] }[]
}[] {
  const rank = (d: D) => (d.state === 'replied' ? 1 : d.state === 'done' ? 2 : 0)
  const time = (d: D) => Date.parse(d.at)
  const order = (a: D, b: D) => rank(a) - rank(b) || time(a) - time(b) || a.id.localeCompare(b.id)
  // Those with an open one first, the newest open one first; then by the newest one.
  const lead = (items: readonly D[]): number[] => {
    const open = items.filter((d) => rank(d) === 0).map(time)
    return [open.length ? 0 : 1, -Math.max(...(open.length ? open : items.map(time)))]
  }
  const before = (a: readonly D[], b: readonly D[]) => {
    const [x, y] = [lead(a), lead(b)]
    return x[0]! - y[0]! || x[1]! - y[1]!
  }
  const projects = new Map<string, D[]>()
  for (const d of list) projects.set(d.project, [...(projects.get(d.project) ?? []), d])
  return [...projects]
    .sort(([pa, a], [pb, b]) => Number(pa === '') - Number(pb === '') || before(a, b) || pa.localeCompare(pb))
    .map(([project, items]) => {
      const sessions = new Map<string, D[]>()
      for (const d of items) {
        const key = `${project}|${d.sessionId ? `s:${d.sessionId}` : 'none'}|${rank(d) === 0 ? 'open' : 'rest'}`
        sessions.set(key, [...(sessions.get(key) ?? []), d])
      }
      const count = (r: number) => items.filter((d) => rank(d) === r).length
      return {
        key: `p:${project}`,
        project,
        name: items[0]!.projectName,
        open: count(0),
        replied: count(1),
        done: count(2),
        sessions: [...sessions]
          .sort(([ka, a], [kb, b]) => before(a, b) || ka.localeCompare(kb))
          .map(([key, s]) => {
            const sorted = [...s].sort(order)
            return { key, first: sorted[0]!, items: sorted }
          }),
      }
    })
}

/**
 * A time typed into the Unattended page's 24-hour fields as `HH:MM`, or null when it is not one. Takes `7:30`,
 * `07:30`, `730`, `0730`, `7` (07:00), and the full-width colon a Chinese input method types; the field's `pattern`
 * accepts the same.
 */
export function uaParseClock(text: string): string | null {
  const m = /^ *([01]?[0-9]|2[0-3])(?:[:：.]?([0-5][0-9]))? *$/.exec(text)
  if (!m) return null
  return `${m[1]!.padStart(2, '0')}:${m[2] ?? '00'}`
}

/** An arrow key in a time field: the hour or the minute one up or down, wrapping like the browser's own time field. */
export function uaStepClock(text: string, part: 'h' | 'm', delta: number): string | null {
  const clock = /^ *([01]?[0-9]|2[0-3])(?:[:：.]?([0-5][0-9]))? *$/.exec(text)
  if (!clock) return null
  let h = Number(clock[1])
  let m = Number(clock[2] ?? 0)
  if (part === 'h') h = (((h + delta) % 24) + 24) % 24
  else m = (((m + delta) % 60) + 60) % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/**
 * Whether the Unattended page reads its Pending Decisions now: at once the first time; otherwise not before `nextAt`
 * (a failed read puts it a full refresh round away, so a count that changed meanwhile cannot make it try again at
 * once), then when the last read is `everyMs` old, failed, or the status counts a different number than the list.
 */
export function uaShouldRead(o: {
  now: number
  at: number
  nextAt: number
  everyMs: number
  loading: boolean
  hasData: boolean
  failed: boolean
  statusCount?: number
  listCount?: number
}): boolean {
  if (o.loading) return false
  if (!o.hasData && !o.failed) return true
  if (o.now < o.nextAt) return false
  return (
    o.now - o.at >= o.everyMs ||
    o.failed ||
    (o.hasData && o.statusCount !== undefined && o.statusCount !== o.listCount)
  )
}

/**
 * How many Pending Decisions wait, as the Unattended tab counts them: the ones the latest status lists, less those
 * being marked done right now (`inflight`, each with the status it was made on). A status that lists its ids
 * subtracts only the ids it still has, so a status read after the server took a mark does not count it twice; one
 * without ids subtracts only the marks made on that same status.
 */
export function uaWaitingCount(
  status: { pending: number; pendingIds?: readonly string[] } | null | undefined,
  inflight: readonly { id: string; on: unknown }[],
): number {
  if (!status) return 0
  if (Array.isArray(status.pendingIds))
    return status.pendingIds.filter((id) => !inflight.some((x) => x.id === id)).length
  return Math.max(0, status.pending - inflight.filter((x) => x.on === status).length)
}

export type SortMenuEntry =
  | { kind: 'label'; key: string }
  | { kind: 'choice'; value: string; key: string; checked: boolean; meta?: string }
  | { kind: 'separator' }
  | { kind: 'action'; value: string; key: string }

/**
 * The toolbar's sort menu (spec §3.25): a "Sort by" label, one radio choice per sort with the current one checked,
 * then, apart, the action that opens the arrange mode. The action is never a choice, so it can never hold the check.
 * "My order" says "Not set" while there is no order of one's own, as picking it then opens the arrange mode. A
 * read-only Panel has no action. Entries carry i18n keys, not words.
 */
export function sortMenu(
  sorts: readonly string[],
  current: string,
  ordered: boolean,
  readOnly: boolean,
): SortMenuEntry[] {
  const out: SortMenuEntry[] = [{ kind: 'label', key: 'sort.by' }]
  for (const value of sorts) {
    const choice: SortMenuEntry = { kind: 'choice', value, key: `sort.${value}`, checked: value === current }
    if (value === 'manual' && !ordered) choice.meta = 'sort.notSet'
    out.push(choice)
  }
  if (!readOnly) out.push({ kind: 'separator' }, { kind: 'action', value: 'arrange', key: 'sort.arrange' })
  return out
}

export type LaunchArgsParseResult =
  { ok: true; args: string[] } | { ok: false; error: 'unclosed-quote' | 'trailing-escape' }

/** Format default launch arguments so whitespace, quotes, backslashes, and empty tokens round-trip through {@link parseLaunchArgs}. */
export function formatLaunchArgs(args: readonly string[] | undefined): string {
  return (args ?? []).map((a) => (a.length === 0 || /[\s"'\\]/.test(a) ? JSON.stringify(a) : a)).join(' ')
}

/** Parse shell-like default launch arguments into tokens, validating unclosed quotes and trailing escapes. */
export function parseLaunchArgs(text: string): LaunchArgsParseResult {
  const out: string[] = []
  let cur = ''
  let hasToken = false
  let quote: '' | "'" | '"' = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? ''
    if (quote === "'") {
      if (ch === "'") quote = ''
      else cur += ch
    } else if (quote === '"') {
      if (ch === '"') {
        quote = ''
      } else if (ch === '\\') {
        if (i + 1 >= text.length) return { ok: false, error: 'trailing-escape' }
        const next = text[++i] ?? ''
        if (next === '"' || next === '\\' || next === '/') cur += next
        else if (next === 'b') cur += '\b'
        else if (next === 'f') cur += '\f'
        else if (next === 'n') cur += '\n'
        else if (next === 'r') cur += '\r'
        else if (next === 't') cur += '\t'
        else if (next === 'u') {
          const hex = text.slice(i + 1, i + 5)
          if (i + 4 < text.length && /^[0-9a-fA-F]{4}$/.test(hex)) {
            cur += String.fromCharCode(Number.parseInt(hex, 16))
            i += 4
          } else {
            cur += '\\u'
          }
        } else {
          cur += `\\${next}`
        }
      } else {
        cur += ch
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch
      hasToken = true
    } else if (ch === '\\') {
      if (i + 1 >= text.length) return { ok: false, error: 'trailing-escape' }
      cur += text[++i] ?? ''
      hasToken = true
    } else if (/\s/.test(ch)) {
      if (hasToken) {
        out.push(cur)
        cur = ''
        hasToken = false
      }
    } else {
      cur += ch
      hasToken = true
    }
  }
  if (quote) return { ok: false, error: 'unclosed-quote' }
  if (hasToken) out.push(cur)
  return { ok: true, args: out }
}

/** ADR-0135: one skill as the Panel and Orca's sideby panel list it: a row of `sideby skills list --json`. */
export interface SkillRow {
  name: string
  hint?: string
  say?: string
  note?: string
  scene?: string
  moments?: readonly string[]
  installedAt?: string
  manual?: boolean
  /** ADR-0143: only the user calls it, by its own SKILL.md or by the user's choice. */
  manualBy?: string
  families: Record<
    string,
    { state: string; why?: string; invocation?: string; say?: string; manual?: boolean; hides?: boolean }
  >
}

/**
 * ADR-0143: the AIs that do not see a skill only the user calls (`hide`), and those that see it all the same (`see`).
 */
export function skillSight(s: SkillRow): { hide: string[]; see: string[] } {
  const of = (hides: boolean) => Object.keys(s.families).filter((id) => s.families[id]!.hides === hides)
  return { hide: of(true), see: of(false) }
}

/** ADR-0135: how often each skill was called; `known: false` before there is a Session History to look in. */
export interface SkillCallCounts {
  known: boolean
  calls: Record<string, { count: number; last: number }>
}

export type SkillFilter = 'all' | 'usable' | 'manual' | 'untried' | 'recent'

export interface SkillItem<S extends SkillRow> {
  s: S
  usable: boolean
  manual: boolean
  untried: boolean
  recent: boolean
}

export interface SkillView<S extends SkillRow> {
  counts: Record<SkillFilter, number>
  /** ADR-0143: the skills only the user calls, those the user chose first; empty while searching. They stay in `groups` too. */
  called: SkillItem<S>[]
  groups: { scene: string; items: SkillItem<S>[] }[]
  fresh: SkillItem<S>[]
  shown: number
}

/** ADR-0135: added in the last 30 days and never called, as far as Session History knows. */
export function skillUntried(
  s: Pick<SkillRow, 'name' | 'installedAt'>,
  used: SkillCallCounts | null,
  now: number,
): boolean {
  if (!used?.known || !s.installedAt || Object.hasOwn(used.calls, s.name)) return false
  return now - Date.parse(s.installedAt) < 30 * 86_400_000
}

/**
 * ADR-0135: everything a list of skills shows: counts for the filters, groups by scene (usable first, then the ones
 * called last, then the newest), or with search words one list, best match first. `order` is what was known of use when
 * the list opened: rows keep their places when newer counts (`used`) arrive.
 */
export function skillView<S extends SkillRow>(
  list: readonly S[],
  o: {
    family?: string
    words?: readonly string[]
    filter?: SkillFilter
    used: SkillCallCounts | null
    order?: SkillCallCounts | null
    now: number
  },
): SkillView<S> {
  const last = (s: S) => (o.order?.known ? (o.order.calls[s.name]?.last ?? 0) : 0)
  const canCall = (f: SkillRow['families'][string] | undefined) =>
    Boolean(f?.invocation) && f?.state !== 'missing' && f?.state !== 'off'
  const items = list.map((s): SkillItem<S> => {
    const mine = o.family ? s.families[o.family] : undefined
    const usable = o.family ? canCall(mine) : Object.values(s.families).some(canCall)
    const at = o.used?.known ? (o.used.calls[s.name]?.last ?? 0) : 0
    return {
      s,
      usable,
      manual: s.manualBy !== undefined || s.manual === true,
      untried: usable && skillUntried(s, o.used, o.now),
      recent: usable && at > 0 && o.now - at < 14 * 86_400_000,
    }
  })
  const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  items.sort(
    (a, b) =>
      Number(b.usable) - Number(a.usable) ||
      last(b.s) - last(a.s) ||
      text(b.s.installedAt ?? '', a.s.installedAt ?? '') ||
      text(a.s.name, b.s.name),
  )
  const counts = { all: items.length, usable: 0, manual: 0, untried: 0, recent: 0 }
  for (const i of items)
    for (const k of ['usable', 'manual', 'untried', 'recent'] as const) if (i[k]) counts[k]++
  const filter = o.filter ?? 'all'
  let shown = filter === 'all' ? items : items.filter((i) => i[filter])
  const fresh = items
    .filter((i) => i.untried)
    .sort((a, b) => text(b.s.installedAt ?? '', a.s.installedAt ?? '') || text(a.s.name, b.s.name))
  const words = (o.words ?? []).map((w) => w.toLowerCase()).filter(Boolean)
  if (words.length) {
    // WHY: people type the call as they know it, `/name` or `$name`.
    const bare = words.map((w) => w.replace(/^[/$](?=.)/, ''))
    const rank = (i: SkillItem<S>) => {
      const name = i.s.name.toLowerCase()
      const all = `${name}\n${i.s.hint ?? ''}\n${i.s.scene ?? ''}`.toLowerCase()
      if (!bare.every((w) => all.includes(w))) return -1
      const first = bare[0]!
      if (name === first) return 0
      if (name.startsWith(first)) return 1
      if (bare.every((w) => name.includes(w))) return 2
      return 3
    }
    const hits: { i: SkillItem<S>; at: number }[] = []
    for (const i of shown) {
      const at = rank(i)
      if (at >= 0) hits.push({ i, at })
    }
    hits.sort((a, b) => Number(b.i.usable) - Number(a.i.usable) || a.at - b.at)
    shown = hits.map((h) => h.i)
    const groups = shown.length ? [{ scene: '', items: shown }] : []
    return { counts, called: [], groups, fresh, shown: shown.length }
  }
  const byScene = new Map<string, SkillItem<S>[]>()
  for (const i of shown) {
    const k = i.s.scene ?? ''
    byScene.get(k)?.push(i) ?? byScene.set(k, [i])
  }
  const own = (i: SkillItem<S>) => Number(i.s.manualBy !== 'user')
  const called = shown.filter((i) => i.manual).sort((a, b) => own(a) - own(b))
  // WHY: the order of the whole list, not of what a filter leaves, so a filter never reorders the groups.
  const size = new Map<string, number>()
  for (const i of items) size.set(i.s.scene ?? '', (size.get(i.s.scene ?? '') ?? 0) + 1)
  const groups = [...byScene]
    .sort(
      ([a], [b]) =>
        Number(a === '') - Number(b === '') || (size.get(b) ?? 0) - (size.get(a) ?? 0) || text(a, b),
    )
    .map(([scene, of]) => ({ scene, items: of }))
  return { counts, called, groups, fresh, shown: shown.length }
}

export interface FoundSkill {
  name: string
  hint?: string
  /** Where `hint` is from; the skill's own description is searched as one. */
  hintFrom?: string
  description?: string
  note?: string
  scene?: string
  /** ADR-0139: the names of the scenes and steps the hint file puts it in. */
  tags?: readonly string[]
  installedAt?: string
  installedFrom?: string
}

/**
 * ADR-0139, spec §3.61: the skills every word fits, best first by the whole query: the name itself, how it starts, words
 * in it, its initials, letters inside its words, then a scene or step, the short text, the skill's own description; last
 * a part written as one word. Where nothing fits, names with one slip. Equal ones keep the list's order.
 */
export function findSkills<S extends FoundSkill>(list: readonly S[], query: string): S[] {
  const plain = (text: string) =>
    text
      .toLowerCase()
      .replace(/[\s_:-]+/g, ' ')
      .trim()
  // WHY: people type the call as they know it, `/name`, `$name` or `/skill:name`.
  const words = plain(query.replace(/(^|\s)(?:\/skill:|[/$])/gi, '$1'))
    .split(' ')
    .filter((w) => /[\p{L}\p{N}]/u.test(w))
  if (!words.length) return [...list]
  const whole = words.join(' ')
  const joined = words.join('')
  // WHY: `gate` means `goal-gate`, not `delegate`, and a few letters in the middle of its words fit nearly every
  // description (ADR-0139).
  const starts = words.map((w) => {
    const safe = w.replace(/[^\p{L}\p{N}]/gu, '\\$&')
    return new RegExp(/^[a-z0-9]/.test(w) ? `(?<![a-z0-9])${safe}` : safe)
  })
  const rank = (s: S) => {
    const name = plain(s.name)
    if (name === whole) return 0
    const parts = name.split(' ')
    if (parts.join('') === joined) return 1
    if (name.startsWith(whole)) return 2
    const inside = words.some((w, i) => name.includes(w) && !starts[i]!.test(name)) ? 0.5 : 0
    if (words.every((w) => name.includes(w)) && !inside) return 3
    if (parts.length > 1 && parts.map((p) => p[0]).join('') === joined) return 3.2
    const own = s.hintFrom === 'description'
    const texts = [name, [s.scene, ...(s.tags ?? [])].join('\n'), [own ? '' : s.hint, s.note].join('\n')]
    for (let n = 1; n <= texts.length; n++) {
      const said = texts.slice(0, n).join('\n').toLowerCase()
      if (words.every((w) => said.includes(w))) return 2 + n + inside
    }
    const said = texts.join('\n').toLowerCase()
    const about = `${s.description ?? ''}\n${own ? s.hint : ''}`.toLowerCase()
    if (words.every((w, i) => said.includes(w) || starts[i]!.test(about))) return 6 + inside
    return joined.length > 2 && parts.some((_, i) => parts.slice(i).join('').startsWith(joined)) ? 7 : -1
  }
  const found = list
    .map((s) => ({ s, at: rank(s) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((x) => x.s)
  if (found.length) return found
  const slip = (a: string, b: string) => {
    let i = 0
    while (i < a.length && a[i] === b[i]) i++
    const [x, y] = [a.slice(i), b.slice(i)]
    const swapped = x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2)
    return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1) || swapped
  }
  // WHY: a slip is looked for only where nothing fits, so it never stands above a skill that does.
  const near = (w: string, part: string) =>
    part.startsWith(w) || (w.length > 4 && [-1, 0, 1].some((n) => slip(w, part.slice(0, w.length + n))))
  return list.filter((s) =>
    words.every((w) =>
      plain(s.name)
        .split(' ')
        .some((part) => near(w, part)),
    ),
  )
}

/** ADR-0135: the skills added last, newest first: by the days the hint file gives, or without any, folders of 30 days. */
export function newSkills<S extends FoundSkill>(list: readonly S[], now: number): S[] {
  const given = list.filter((s) => s.installedFrom === 'file')
  const since = new Date(now - 30 * 86_400_000).toISOString()
  const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return (given.length ? given : list.filter((s) => (s.installedAt ?? '') >= since)).toSorted((a, b) =>
    text(b.installedAt ?? '', a.installedAt ?? ''),
  )
}

/** ADR-0136: the skills one waiting row offers: by use; one tied to its moment wins a tie and fills a free place. */
export function rowSkills<
  C extends { name: string; count?: number; rank?: number; moments?: readonly string[] },
>(skills: readonly C[] | undefined, moment: string | undefined, max = 3): C[] {
  const tied = (c: C) => Number(Boolean(moment && c.moments?.includes(moment)))
  return (skills ?? [])
    .filter((c) => c.count || tied(c))
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || tied(b) - tied(a))
    .slice(0, max)
}

// WHY: ADR-0150. A streamed piece of a side answer says where it starts; a start past what is held means pieces were
// lost and the chat has to be read again.
export function applySideProgress(
  held: string,
  at: number,
  text: string,
): { answer: string; missed: boolean } {
  if (!(at >= 0) || at > held.length) return { answer: held, missed: true }
  return { answer: held.slice(0, at) + text, missed: false }
}

export function sidePhase(
  turn: { status?: string; answer?: string; askedAt?: string },
  now: number,
): 'reading' | 'slow' | 'streaming' | 'done' | 'stopped' | 'failed' {
  if (turn.status === 'done' || turn.status === 'stopped' || turn.status === 'failed') return turn.status
  if (turn.answer) return 'streaming'
  const asked = Date.parse(turn.askedAt || '')
  return Number.isFinite(asked) && now - asked >= 15000 ? 'slow' : 'reading'
}
