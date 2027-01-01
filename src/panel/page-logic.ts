// WHY: page-script.ts embeds these functions with toString(), so none may use an import, module scope or each
// other except through parameters.
import { networkDiagnoseTaskFacts } from 'network-portal'
import type { HandoffSettings } from '../core/config.ts'

export { networkDiagnoseTaskFacts }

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
    from?: string
  }
  sameLogin?: string[]
  loginProblem?: { kind: string; since?: string; signedInAt?: string }
  usage?: LogicUsage
}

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

export function resetWhen(resetsAt: string, now: number, lang: string, timeZone?: string): string {
  const zh = lang === 'zh'
  const at = Date.parse(resetsAt)
  if (!Number.isFinite(at)) return '?'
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

export function longWindow(w: { label?: string; windowMinutes?: number }): boolean {
  let minutes = Number(w.windowMinutes)
  if (!(Number.isFinite(minutes) && minutes > 0)) {
    const m = /^(\d+(?:\.\d+)?)\s*([mhdw])$/i.exec(String(w.label ?? '').trim())
    const units: Record<string, number> = { m: 1, h: 60, d: 1440, w: 10080 }
    minutes = m ? Number(m[1]) * units[m[2]!.toLowerCase()]! : 0
  }
  return minutes > 1440
}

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

export function bindingWindow<
  W extends { usedPercent: number; resetsAt: string; label?: string; windowMinutes?: number },
>(list: W[], now: number, warn: number, fail: number, long?: { warn: number; fail: number }): W | undefined {
  const share = (w: W) => windowState(w, now, warn, fail).pct / (long && longWindow(w) ? long.fail : fail)
  let best: W | undefined
  for (const w of list) if (!best || share(w) > share(best)) best = w
  return best
}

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

export function quotaPressure(a: LogicAccount, now: number): number {
  const q = a.quota
  if (q?.status !== 'ok' || !q.windows) return -1
  const windows = q.windows.filter((w) => !w.name)
  let max = -1
  for (const w of windows) {
    const reset = Date.parse(w.resetsAt)
    if (Number.isFinite(reset) && reset <= now) continue
    max = Math.max(max, Math.max(0, Math.min(100, Number(w.usedPercent) || 0)))
  }
  return windows.length && max < 0 ? 0 : max
}

export function attentionReasons(
  a: LogicAccount,
  health: { fail: number; warn: number } | null,
  now: number,
  warn: number,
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

export function rowBadge(reasons: string[], opts: { next?: boolean; api?: boolean }): string | null {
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

export function expiredLogins<T extends LogicAccount>(accounts: readonly T[]): T[] {
  return accounts.filter((a) => a.kind !== 'api' && a.loginProblem?.kind === 'expired')
}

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

export function categoryOrder(seen: readonly string[], saved: readonly string[]): string[] {
  const has = new Set(seen)
  const out: string[] = []
  for (const c of [...saved, ...seen]) if (c && has.has(c) && !out.includes(c)) out.push(c)
  if (has.has('')) out.push('')
  return out
}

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

export function pinnedIn(
  a: { name: string; sameLogin?: readonly string[] },
  pinned: readonly string[],
): boolean {
  return (
    pinned.includes(a.name) || (a.sameLogin ?? []).some((r) => pinned.includes(r.slice(r.indexOf(':') + 1)))
  )
}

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

export function withPinned<T extends { name: string; sameLogin?: readonly string[] }>(
  list: readonly T[],
  pinned?: readonly string[],
): T[] {
  if (!pinned?.length) return list.slice()
  const top: T[] = []
  for (const n of pinned) for (const a of list) if (!top.includes(a) && pinnedIn(a, [n])) top.push(a)
  return top.concat(list.filter((a) => !top.includes(a)))
}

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

export function aliasArgsOf(a: LogicAccount, name: string): string[] | null {
  const args = a.aliasArgs && Object.hasOwn(a.aliasArgs, name) ? a.aliasArgs[name] : undefined
  return Array.isArray(args) && args.length ? args : null
}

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

export function cacheHitRate(u: LogicAccount['usage']): number | null {
  if (u?.status !== 'ok') return null
  const read = Number(u.cacheReadTokens) || 0
  const total = (Number(u.inputTokens) || 0) + read + (Number(u.cacheWriteTokens) || 0)
  return total > 0 ? read / total : null
}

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

export function panelHint(hint: string, fixable: boolean, action: string): string {
  if (!fixable || !hint) return hint
  return hint.replace(/run `sideby doctor --fix`/g, (_m: string, at: number) =>
    at === 0 ? action.charAt(0).toUpperCase() + action.slice(1) : action,
  )
}

export function canLeaveLocal(
  u: { localSwitch?: { running: string | null } } | null,
  readOnly: boolean,
): boolean {
  return !readOnly && !!u?.localSwitch && u.localSwitch.running === 'local'
}
export function switchFailure(e: { network?: boolean; status?: number }): 'wait' | 'check' | 'fail' {
  if (e.network) return 'wait'
  return (e.status ?? 0) >= 500 ? 'check' : 'fail'
}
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
export function reloadForBuild(s: {
  newBuild: boolean
  busy: boolean
  working: boolean
  updateView: boolean
}): boolean {
  if (!s.newBuild || s.working) return false
  return !s.busy || s.updateView
}
export async function runCodeSwap(io: {
  send: () => Promise<unknown>
  readState: () => Promise<boolean>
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

export function panelFixes(f: { code?: string }, skillUpdatable: boolean): boolean {
  return skillUpdatable && f.code === 'skill.outdated'
}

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

export function suggestAlias(accounts: LogicAccount[], family: string, name: string): string {
  if (!name) return ''
  const prefix = aliasPrefix(accounts, family)
  if (prefix) return prefix + name
  // WHY: ADR-0090 offer `agy002` for numbered agy accounts before any alias exists, never hijacking bare `agy`.
  if (family === 'agy' && /^[0-9]+$/.test(name)) return `agy${name}`
  return ''
}

export function vendorAlias(accounts: LogicAccount[], family: string, vendor: string): string {
  const slug = String(vendor || '').trim()
  if (!slug) return ''
  const prefix = aliasPrefix(accounts, family).replace(/[-_]+$/, '')
  return prefix ? prefix + '-' + slug : ''
}

export function orderedAliases(a: LogicAccount): string[] {
  const all = (a.aliases || []).slice().sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))
  return all.filter((x) => !aliasArgsOf(a, x)).concat(all.filter((x) => aliasArgsOf(a, x)))
}

export function accountTitle(a: LogicAccount): { title: string; byAlias: boolean; aliases: string[] } {
  const all = orderedAliases(a)
  const plain = a.kind === 'api' ? all.filter((x) => !aliasArgsOf(a, x))[0] : undefined
  if (plain) return { title: plain, byAlias: true, aliases: all.filter((x) => x !== plain) }
  return { title: a.name, byAlias: false, aliases: all }
}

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

export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  const first = Array.from(email)[0] || ''
  return at > 0 ? `${first}•••${email.slice(at)}` : first ? `${first}•••` : ''
}

export function updatedAge(ms: number): { key: string; n?: number } {
  const m = Number.isFinite(ms) ? Math.floor(ms / 60000) : 0
  if (m < 1) return { key: 'time.justNow' }
  if (m < 60) return { key: 'time.minAgo', n: m }
  const h = Math.floor(m / 60)
  if (h < 24) return { key: 'time.hAgo', n: h }
  return { key: 'time.dAgo', n: Math.floor(h / 24) }
}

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

export function projectGroups<T extends GroupSession>(
  list: readonly T[],
  opts: { here?: string; shown?: readonly string[] } = {},
): ProjectGroup<T>[] {
  const at = new Map((opts.shown ?? []).map((k, i) => [k, i]))
  const stateOf = (s: T) =>
    s.status === 'needs-you' ? 'needs' : s.status === 'busy' ? 'busy' : s.unread ? 'fresh' : 'idle'
  const rank = { needs: 0, fresh: 1, busy: 2, idle: 3 }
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

export function runningCount(list: readonly GroupSession[]): number {
  return list.filter((s) => s.status !== 'sleeping' || s.unread).length
}

export function turnKey(s: GroupSession): string {
  const asks = s.status === 'needs-you' ? 'asks ' : ''
  return `${groupRowId(s)} ${asks}${s.waitingFor?.at || s.lastReply?.at || ''}`
}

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

/** WHY: ADR-0130. Nothing while it works, so a running turn does not redraw the page at every poll. */
export function sessionSaid(s: LogicSession): { text: string; at?: string; more?: number } | null {
  if (s.waitingFor) return s.waitingFor
  return s.status !== 'busy' && s.lastReply ? s.lastReply : null
}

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

export interface LogicHandoff {
  id: string
  at?: string
  state: string
  from: string
  to?: string
  sessionId?: string
  next?: string
}

/** ADR-0174: the newest hand-over each row shows, by row id, and the ones whose Session has no row (any more). */
export function handoffRows<O extends LogicHandoff, T extends LogicSession & { handedOverFrom?: string[] }>(
  outcomes: readonly O[],
  sessions: readonly T[],
  hidden: readonly string[],
  now: number,
): { rows: Record<string, O>; notices: O[] } {
  const rows: Record<string, O> = {}
  const placed = new Set<O>()
  for (const s of sessions) {
    // WHY: an Antigravity Chat that moved keeps its session id, and is listed under its new Account.
    const moved = (o: O) => o.state === 'done' && o.to === s.account
    const own = outcomes.find((o) => o.sessionId === s.sessionId && (o.from === s.account || moved(o)))
    const taken = outcomes.find((o) => moved(o) && s.handedOverFrom?.includes(o.sessionId ?? ''))
    const shown = own && (own.state !== 'done' || moved(own)) ? own : taken
    for (const o of [own, taken]) if (o) placed.add(o)
    if (shown && !hidden.includes(shown.id)) rows[groupRowId(s)] = shown
  }
  const notices = outcomes.filter((o) => {
    if (placed.has(o) || hidden.includes(o.id)) return false
    if (o.sessionId && outcomes.find((x) => x.sessionId === o.sessionId) !== o) return false
    if (o.state === 'failed' || (o.state === 'done' && o.next === 'message')) return true
    // WHY: a terminal closed halfway leaves `starting` behind for good, and a new Host is listed only after a moment.
    return (o.state === 'starting' || o.state === 'done') && now - Date.parse(o.at ?? '') < 90_000
  })
  return { rows, notices }
}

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

export function sessionAge(s: LogicSession, now: number): { key: string; n?: number } | null {
  const ts = Date.parse(s.updatedAt || s.startedAt || '')
  return Number.isFinite(ts) ? updatedAge(Math.max(0, now - ts)) : null
}

export function sessionLabelParts(s: LogicSession): { account: string; title: string; id: string } {
  const dir = (s.cwd || '').replace(/\/+$/, '').split('/').pop() || ''
  return {
    account: s.accountLabel || s.account,
    title: (s.title || '').trim() || dir,
    id: s.sessionId.slice(0, 8),
  }
}

export interface LogicMessage {
  status: string
  pasteText?: string
  note?: string
  needsApproval?: boolean
}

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

export function messageChip(
  status: string | undefined,
  needsApproval?: boolean,
): { key: string; tone: 'ok' | 'warn' | 'accent' } | null {
  if (status === 'delivered' && needsApproval) return { key: 'send.chip.approve', tone: 'warn' }
  if (status === 'delivered') return { key: 'send.chip.delivered', tone: 'accent' }
  if (status === 'read') return { key: 'send.chip.read', tone: 'ok' }
  if (status === 'paste-needed') return { key: 'send.chip.paste', tone: 'warn' }
  if (status === 'unknown') return { key: 'send.chip.unknown', tone: 'warn' }
  return null
}

export function messageToCheck(status: string | undefined): boolean {
  return status === 'paste-needed' || status === 'unknown'
}

export interface LogicMessageStatus {
  id: string
  status: string
  sentAt?: string
  to?: string
  from?: string
  needsApproval?: boolean
}

export function shortSessionLabel(label: string | undefined): string {
  const parts = (label || '').split(' · ').filter(Boolean)
  if (parts.length > 1 && /^[0-9a-f]{8}$/i.test(parts[parts.length - 1]!)) parts.pop()
  return parts.join(' · ')
}

export type MessageNewsKind = 'new' | 'approve' | 'read' | 'paste' | 'unknown'

export function messageNews(
  before: Record<string, LogicMessageStatus> | null,
  after: Record<string, LogicMessageStatus>,
): { kind: MessageNewsKind; sessionId: string; id: string; to: string; from: string }[] {
  if (!before) return []
  const out: { kind: MessageNewsKind; sessionId: string; id: string; to: string; from: string }[] = []
  for (const [sessionId, m] of Object.entries(after)) {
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

export function sendBlock(
  files: readonly { name: string; status: string }[],
): { key: 'send.blocked'; names: string } | null {
  const failed = files.filter((f) => f.status === 'error').map((f) => f.name)
  return failed.length ? { key: 'send.blocked', names: failed.join(', ') } : null
}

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

export function shortCwd(cwd: string | undefined, max = 44): string {
  if (!cwd) return ''
  if (cwd.length <= max) return cwd
  const parts = cwd.split('/')
  const head = parts[0] === '' ? `/${parts[1] || ''}` : parts[0]
  const short = `${head}/…/${parts.slice(-2).join('/')}`
  return short.length <= max && parts.length > 4 ? short : `…${cwd.slice(-(max - 1))}`
}

export function panelLang(host: string, saved: string, browser: string): string {
  if (host === 'en' || host === 'zh') return host
  if (saved === 'en' || saved === 'zh') return saved
  return /^zh/i.test(browser || '') ? 'zh' : 'en'
}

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

export type HandoffSettingsView = HandoffSettings

export interface HandoffForm {
  auto: boolean
  sameFamily: boolean
  prepareAt: number
  threshold: number
  wait: number
  countdown: number
  orders: Record<string, { policy: string; order: string[] }>
  crossOrganization?: string[]
}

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

export function advisorSummary(groups: readonly { state: string }[]): string | null {
  if (!groups.length) return null
  const seen = [
    ...new Set(groups.filter((g) => g.state !== 'missing' && g.state !== 'blocked').map((g) => g.state)),
  ]
  if (!seen.length) return 'off'
  return seen.length === 1 ? (seen[0] as string) : 'mixed'
}

export function advisorPick(
  v: string,
  current: string | null,
  pending: { todo: readonly unknown[]; unlocks: boolean },
): string | null {
  return v === current && !pending.todo.length && !pending.unlocks ? null : v
}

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

export function radioStep(count: number, index: number, key: string): number {
  if (count < 1) return -1
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return -1
}

export function dotsKeepKeyboard(focus: 'none' | 'dot' | 'other'): boolean {
  return focus !== 'other'
}

export function loginKey(refs: readonly string[]): string {
  return `login:${[...refs].sort().join(',')}`
}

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
    // WHY: URL userinfo is a credential, and the path or query beside it may hold one: only the origin stays.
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
  // WHY: these facts go into a prompt, so only the number of allowed addresses, never an address.
  if (n.allowIp?.length) out.push(`exit IP limited to ${n.allowIp.length} address(es) (not shown)`)
  for (const t of n.targets) {
    let host = t.url
    try {
      host = new URL(t.url).hostname
    } catch {}
    out.push(
      `${host}: ${t.status}${t.blockedByIp ? ' (exit IP not in the allowed list)' : ''}${t.loc ? `, country ${t.loc}` : ''}${t.checkedAt ? `, checked ${t.checkedAt}` : ''}${t.error ? `, ${t.error}` : ''} (${t.accounts.join(', ')})`,
    )
  }
  for (const a of n.accounts) if (a.skip) out.push(`${a.ref}: not checked here (${a.skip})`)
  return out
}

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

export function askPermissionNote(
  state: { aiTaskPermissions?: string; families?: { id: string; aiTaskSafe?: boolean }[] } | null,
  family: string,
): 'ask.accountArgs' | 'ask.safe' | null {
  if (!state) return null
  if (state.aiTaskPermissions === 'account') return 'ask.accountArgs'
  return (state.families || []).some((f) => f.id === family && f.aiTaskSafe) ? 'ask.safe' : null
}

export function askBridged(boot: { ask?: { bridge?: string } | null }, win: { parent: unknown }): boolean {
  return boot.ask?.bridge === 'postMessage' && Boolean(win.parent) && win.parent !== win
}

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

export function openBridged(boot: { open?: { bridge?: string } | null }, win: { parent: unknown }): boolean {
  return boot.open?.bridge === 'postMessage' && Boolean(win.parent) && win.parent !== win
}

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

export function portalRefresh(
  event: { source: unknown; origin: string; data: unknown },
  win: { parent: unknown; location: { origin: string } },
): boolean {
  if (!win.parent || win.parent === win || event.source !== win.parent) return false
  if (event.origin !== win.location.origin) return false
  const d = event.data as { type?: unknown; version?: unknown } | null
  return Boolean(d && typeof d === 'object' && d.type === 'local-tools:refresh' && d.version === 1)
}

export function attachedSection(files: readonly { path: string; kind: string }[], heading = ''): string {
  if (!files.length) return ''
  const lines = files.map((f) => '- ' + f.path + ' (' + (f.kind === 'video' ? 'video' : 'image') + ')')
  if (files.some((f) => f.kind === 'video'))
    lines.push(
      'To see what a video shows, extract a few frames with ffmpeg first, for example `ffmpeg -i <video> -vf fps=1 -frames:v 5 frame-%d.png`.',
    )
  return heading + 'Attached files\n' + lines.join('\n')
}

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
      terminalCustom?: string
      theme?: string
      terminals?: readonly string[]
      handoff?: readonly string[]
      network?: readonly string[]
      networkDiagnose?: readonly string[]
      updateError?: string
    }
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

export function aiTaskAccounts<A extends { ref: string; kind?: string; login?: string }>(
  accounts: readonly A[],
): A[] {
  const by = (x: A, y: A) => (x.ref < y.ref ? -1 : x.ref > y.ref ? 1 : 0)
  const subs = accounts.filter((a) => a.kind !== 'api' && a.login === 'logged-in').sort(by)
  const apis = accounts.filter((a) => a.kind === 'api').sort(by)
  return subs.concat(apis)
}

export function quotaAskable(reason: string | undefined): boolean {
  if (!reason) return false
  return ['not-enabled', 'api-account', 'no-source'].indexOf(reason) < 0
}

export function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB'
  const mb = bytes / (1024 * 1024)
  return (mb < 10 ? Math.round(mb * 10) / 10 : Math.round(mb)) + ' MB'
}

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

// WHY: reads `code`, not `key`: on a Mac Option+S types "ß".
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

export function hotkeyPressKind(code: string): 'key' | 'wait' | 'unsupported' {
  if (/^(?:Key[A-Z]|Digit[0-9])$/.test(code)) return 'key'
  if (/^(?:Meta|Control|Alt|Shift|OS|CapsLock|Fn)/.test(code) || code === '') return 'wait'
  return 'unsupported'
}

export function autostartNote(
  s: { supported: boolean; state: string; current: boolean; loaded?: boolean } | null,
  readOnly: boolean,
): { key: string; on: boolean; toggle: boolean; action: 'fix' | null } {
  if (!s) return { key: 'as.checking', on: false, toggle: false, action: null }
  if (!s.supported) return { key: 'as.unsupported', on: false, toggle: false, action: null }
  if (s.state === 'foreign') return { key: 'as.foreign', on: false, toggle: false, action: null }
  const on = s.state === 'on' || s.state === 'stale'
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

export function foldSkips(target: { closest(selector: string): unknown }): boolean {
  return Boolean(target.closest('button, a, input, select, textarea, .tip, .row-detail'))
}

export type WidthTier = 'wide' | 'medium' | 'narrow' | 'phone'

export function widthTier(width: number): WidthTier {
  return width <= 560 ? 'phone' : width <= 760 ? 'narrow' : width <= 1100 ? 'medium' : 'wide'
}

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

export function tailInView(tailTop: number, boxBottom: number, viewHeight: number, margin = 200): boolean {
  return tailTop < Math.min(boxBottom, viewHeight) + margin
}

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

export function historyRowSig(
  session: unknown,
  words: readonly string[],
  noProject: boolean,
  lang: string,
): string {
  return JSON.stringify([lang, words, Boolean(noProject), session])
}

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

export function historyEmpty(v: {
  q: string
  since: string
  state: string
  total: number
  tools: boolean
  project: string
  accounts: number
  stored: number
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

export type MdBlock =
  | { type: 'p'; text: string }
  | { type: 'h'; level: number; text: string }
  | { type: 'code'; lang: string; text: string }
  | { type: 'quote'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; head: string[]; align: ('left' | 'center' | 'right' | '')[]; rows: string[][] }
  | { type: 'hr' }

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

export async function saveHandoffChange(
  post: (path: string, body: object) => Promise<{ undo?: Record<string, unknown> }>,
  change: Record<string, unknown>,
  opts: { noUndo?: boolean } = {},
): Promise<{ undo: Record<string, unknown> | null }> {
  const r = await post('/api/handoff/configure', { change, confirm: true })
  return { undo: opts.noUndo || !r.undo ? null : r.undo }
}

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

export function uaSlotNight(slot: { start: string; end: string }): 'next' | 'whole' | '' {
  return slot.end === slot.start ? 'whole' : slot.end < slot.start ? 'next' : ''
}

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

export function uaToggleDay(days: readonly string[], day: string): string[] | null {
  const days7 = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
  const next = days.includes(day) ? days.filter((d) => d !== day) : [...days, day]
  return next.length ? days7.filter((d) => next.includes(d)) : null
}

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

export function uaParseClock(text: string): string | null {
  const m = /^ *([01]?[0-9]|2[0-3])(?:[:：.]?([0-5][0-9]))? *$/.exec(text)
  if (!m) return null
  return `${m[1]!.padStart(2, '0')}:${m[2] ?? '00'}`
}

export function uaStepClock(text: string, part: 'h' | 'm', delta: number): string | null {
  const clock = /^ *([01]?[0-9]|2[0-3])(?:[:：.]?([0-5][0-9]))? *$/.exec(text)
  if (!clock) return null
  let h = Number(clock[1])
  let m = Number(clock[2] ?? 0)
  if (part === 'h') h = (((h + delta) % 24) + 24) % 24
  else m = (((m + delta) % 60) + 60) % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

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

export function formatLaunchArgs(args: readonly string[] | undefined): string {
  return (args ?? []).map((a) => (a.length === 0 || /[\s"'\\]/.test(a) ? JSON.stringify(a) : a)).join(' ')
}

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

export interface SkillRow {
  name: string
  hint?: string
  say?: string
  note?: string
  scene?: string
  moments?: readonly string[]
  installedAt?: string
  manual?: boolean
  manualBy?: string
  families: Record<
    string,
    { state: string; why?: string; invocation?: string; say?: string; manual?: boolean; hides?: boolean }
  >
}

export function skillSight(s: SkillRow): { hide: string[]; see: string[] } {
  const of = (hides: boolean) => Object.keys(s.families).filter((id) => s.families[id]!.hides === hides)
  return { hide: of(true), see: of(false) }
}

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
  called: SkillItem<S>[]
  groups: { scene: string; items: SkillItem<S>[] }[]
  fresh: SkillItem<S>[]
  shown: number
}

export function skillUntried(
  s: Pick<SkillRow, 'name' | 'installedAt'>,
  used: SkillCallCounts | null,
  now: number,
): boolean {
  if (!used?.known || !s.installedAt || Object.hasOwn(used.calls, s.name)) return false
  return now - Date.parse(s.installedAt) < 30 * 86_400_000
}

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
  hintFrom?: string
  description?: string
  note?: string
  scene?: string
  tags?: readonly string[]
  installedAt?: string
  installedFrom?: string
}

export function findSkills<S extends FoundSkill>(list: readonly S[], query: string): S[] {
  const plain = (text: string) =>
    text
      .toLowerCase()
      .replace(/[\s_:-]+/g, ' ')
      .trim()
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

export function newSkills<S extends FoundSkill>(list: readonly S[], now: number): S[] {
  const given = list.filter((s) => s.installedFrom === 'file')
  const since = new Date(now - 30 * 86_400_000).toISOString()
  const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return (given.length ? given : list.filter((s) => (s.installedAt ?? '') >= since)).toSorted((a, b) =>
    text(b.installedAt ?? '', a.installedAt ?? ''),
  )
}

export function rowSkills<
  C extends { name: string; count?: number; rank?: number; moments?: readonly string[] },
>(skills: readonly C[] | undefined, moment: string | undefined, max = 3): C[] {
  const tied = (c: C) => Number(Boolean(moment && c.moments?.includes(moment)))
  return (skills ?? [])
    .filter((c) => c.count || tied(c))
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || tied(b) - tied(a))
    .slice(0, max)
}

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
