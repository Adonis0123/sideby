// What the Menu Bar Item shows (spec §3.31, ADR-0034, ADR-0094), computed here so the menu bar script only draws it.
import type { HandoffPlan } from '../core/handoff.ts'
import {
  bindingWindow,
  limitResetOffer,
  openWindows,
  QUOTA_LONG_WARN_PERCENT,
  QUOTA_WARN_PERCENT,
  type QuotaLevel,
  quotaAge,
  windowLevel,
  worseLevel,
} from '../core/quota-levels.ts'
import { resetDate, resetWhen } from '../panel/page-logic.ts'
import type { Account, FamilyLogo, LoginState, QuotaResult, QuotaWindow } from '../types.ts'
import {
  DEFAULT_MENUBAR_HOTKEY,
  type MenubarHotkey,
  type MenubarSort,
  menubarHotkey,
  menubarSort,
} from './hotkey.ts'
import { fill, MENUBAR_STRINGS, type MenubarLang, type MenubarStrings } from './strings.ts'
import { type MenubarUnattended, menubarLang, menubarUnattended } from './unattended-fast.ts'

export {
  DEFAULT_MENUBAR_HOTKEY,
  type MenubarHotkey,
  type MenubarSort,
  type MenubarUnattended,
  menubarHotkey,
  menubarLang,
  menubarSort,
  menubarUnattended,
}

export type MenubarLevel = 'ok' | 'warn' | 'fail' | 'none'

export interface MenubarBar {
  label: string
  percent: number
  level: MenubarLevel
  passed?: true
}

export interface MenubarRow {
  ref: string
  label: string
  detail: string
  level: MenubarLevel
  recommended: boolean
  observedAt: string | null
  stale: boolean
  /**
   * Whether the account's own bars are old, when that differs from `stale`: a model group under them was read at
   * another time (ADR-0073). Left out, `stale` stands for them.
   */
  barsStale?: boolean
  tip: string
  bars: [MenubarBar | null, MenubarBar | null] | null
  groups:
    | ({
        label: string
        bars: MenubarRow['bars']
        tip: string
        /** Whether this group's numbers are old by their own read time (ADR-0073); left out, the row's `stale` stands. */
        stale?: boolean
      } & Pick<MenubarRow, 'reset' | 'resetLabel' | 'resetTime'>)[]
    | null
  reset: string
  resetLabel: string
  resetTime: string
  refreshing?: true
  refreshFailed?: true
  checkFailed?: true
  note: string
  limitResets?: string
  // ADR-0072: a click only opens a page (`sideby menubar reset <account>`); it never uses a reset itself.
  useReset?: { title: string; tip: string }
  /**
   * How old the numbers are, in words (`read 25m ago`), once they are older than the Family's check interval or old
   * (ADR-0073); left out while they are current. The hover text always says when they were read.
   */
  age?: string
}

export interface MenubarSection {
  family: string
  title: string
  logo: Pick<FamilyLogo, 'path' | 'fillRule' | 'color' | 'gradients'> | null
  columns: [string | null, string | null]
  rows: MenubarRow[]
  more: { title: string; rows: MenubarRow[] } | null
}

export interface MenubarSnapshot {
  schemaVersion: 1
  title: string
  level: MenubarLevel
  tooltip: string
  headline: string
  card: { status: string; detail: string; level: MenubarLevel } | null
  hotkey: MenubarHotkey | null
  updatedAt: string
  lang: MenubarLang
  sections: MenubarSection[]
  unattended?: MenubarUnattended
  labels: Pick<
    MenubarStrings,
    | 'recommended'
    | 'empty'
    | 'loading'
    | 'addAccount'
    | 'resetsHeader'
    | 'updatedJustNow'
    | 'updatedMinutes'
    | 'refreshing'
    | 'refreshFailed'
    | 'refresh'
    | 'openPanel'
    | 'hide'
    | 'hideTitle'
    | 'hideBody'
    | 'hideYes'
    | 'cancel'
    | 'hotkeyTaken'
  >
}

export interface MenubarFamilyInput {
  id: string
  title: string
  logo?: FamilyLogo | null
  refreshable?: boolean
  everyMinutes?: number
  limitReset?: 'use' | 'page'
  limitResetSite?: string
  plan: HandoffPlan | null
  accounts: {
    ref: string
    name: string
    kind: Account['kind']
    login: LoginState | 'not-needed'
    /** Its sign-in expired (an Expired Login, ADR-0071): marked in its row, never recommended. */
    loginExpired?: true
    pinned?: true
    quota: QuotaResult
    sameLogin?: readonly string[]
    refresh?: 'waiting' | 'failed'
    lastUseAt?: string
  }[]
}

export function untilText(at: string, now: Date, s: MenubarStrings): string {
  return durationText(Math.ceil((Date.parse(at) - now.getTime()) / 60000), s)
}

function durationText(minutes: number, s: MenubarStrings): string {
  const total = Math.max(1, minutes)
  const d = Math.floor(total / 1440)
  const h = Math.floor((total % 1440) / 60)
  const m = total % 60
  if (d > 0) return fill(s.daysHours, { d, h })
  if (h > 0) return fill(s.hoursMinutes, { h, m })
  return fill(s.minutes, { m })
}

export function quotaGroups(
  quota: QuotaResult,
): { name: string; quota: QuotaResult & { status: 'ok' } }[] | null {
  if (quota.status !== 'ok' || !quota.windows.some((w) => w.name)) return null
  const groups = new Map<string, QuotaWindow[]>()
  for (const { name, ...w } of quota.windows) if (name) groups.set(name, [...(groups.get(name) ?? []), w])
  return [...groups].map(([name, windows]) => ({ name, quota: { ...quota, windows } }))
}

function groupLabel(name: string): string {
  return name.replace(/\s+models$/i, '') || name
}

function windowName(w: QuotaWindow, s: MenubarStrings): string {
  const m = Number(w.windowMinutes)
  if (m > 0 && m % 1440 === 0) return fill(s.daysWindow, { n: m / 1440 })
  if (m > 0 && m % 60 === 0) return fill(s.hoursWindow, { n: m / 60 })
  return w.label
}

function drawn(quota: QuotaResult & { status: 'ok' }, now: Date, s: MenubarStrings, lang: MenubarLang) {
  const open = openWindows(quota, now) ?? []
  const windows = quota.windows
    .filter((w) => !w.name)
    .sort((x, y) => (x.windowMinutes ?? 0) - (y.windowMinutes ?? 0))
  const openByLabel = new Map(open.map((o) => [o.label, o]))
  const windowBars = windows.map((w): MenubarBar => {
    const o = openByLabel.get(w.label)
    if (!o)
      return {
        label: w.label,
        percent: Math.round(Math.min(100, Math.max(0, Number(w.usedPercent) || 0))),
        level: 'none',
        passed: true,
      }
    const percent = Math.round(o.usedPercent)
    return { label: w.label, percent, level: windowLevel({ ...w, usedPercent: percent }) }
  })
  const weight = (b: MenubarBar) => (b.passed ? -1 : b.percent)
  const longer = windowBars
    .slice(1)
    .reduce<MenubarBar | null>((best, b) => (!best || weight(b) > weight(best) ? b : best), null)
  const bars: MenubarRow['bars'] = !windowBars.length
    ? null
    : longer
      ? [windowBars[0]!, longer]
      : [null, windowBars[0]!]
  const fullest = bindingWindow(open) ?? null
  const level = open.reduce<QuotaLevel>((l, w) => worseLevel(l, windowLevel(w)), 'ok')
  const allPassed = windows.length > 0 && open.length === 0
  const shown = fullest && fullest.usedPercent > 0 ? fullest : null
  const resetLabel = shown ? shown.label : ''
  const resetTime = shown ? resetWhen(shown.resetsAt, now.getTime(), lang) : allPassed ? s.resetDue : ''
  const reset = resetLabel ? fill(s.resetIn, { label: resetLabel, time: resetTime }) : resetTime
  const lines = windows.map((w, i) => {
    const o = openByLabel.get(w.label)
    const b = windowBars[i]!
    const label = windowName(w, s)
    if (b.passed) return fill(s.windowPassedTip, { label, date: resetDate(w.resetsAt, now.getTime(), lang) })
    return o && b.percent > 0
      ? fill(s.windowResetsTip, {
          label,
          p: b.percent,
          date: resetDate(o.resetsAt, now.getTime(), lang),
          left: untilText(o.resetsAt, now, s),
        })
      : fill(s.windowTip, { label, p: b.percent })
  })
  return {
    bars,
    fullest: shown,
    level,
    reset,
    resetLabel,
    resetTime,
    allPassed,
    parts: windows.map((w, i) => {
      const b = windowBars[i]!
      return b.passed
        ? fill(s.windowPassed, { label: w.label })
        : fill(s.window, { label: w.label, p: b.percent })
    }),
    lines,
  }
}

/** WHY: ADR-0167 an account whose checks fail shows its last bars for a day, then only that it cannot be read. */
const FAILED_BARS_MS = 24 * 3600_000
const FAILED_COUNTS_MS = 3600_000

function observedText(observedAt: string, now: Date, s: MenubarStrings): string {
  const at = Date.parse(observedAt)
  if (!Number.isFinite(at)) return fill(s.observedAt, { time: '?' })
  const minutes = Math.max(0, Math.floor((now.getTime() - at) / 60000))
  if (minutes < 1) return s.observedJustNow
  return fill(s.observedAgo, { time: durationText(minutes, s) })
}

function row(
  a: MenubarFamilyInput['accounts'][number],
  plan: HandoffPlan | null,
  now: Date,
  s: MenubarStrings,
  refreshable: boolean,
  lang: MenubarLang,
  everyMinutes?: number,
  limitReset?: { kind: 'use' | 'page'; site?: string },
): MenubarRow {
  const r = quotaRow(a, plan, now, s, refreshable, lang, everyMinutes, limitReset)
  if (!a.refresh) return r
  const says = a.refresh === 'waiting' ? s.rowRefreshing : s.rowRefreshFailed
  const flag = a.refresh === 'waiting' ? { refreshing: true as const } : { refreshFailed: true as const }
  const cell = { reset: says, resetLabel: '', resetTime: says }
  if (!r.bars && !r.groups) return { ...r, ...flag, note: says, detail: says }
  return {
    ...r,
    ...flag,
    ...(r.bars ? cell : {}),
    groups: r.groups?.map((g) => ({ ...g, ...cell })) ?? null,
    detail: [r.detail, says].filter(Boolean).join(s.sep),
  }
}

function quotaRow(
  a: MenubarFamilyInput['accounts'][number],
  plan: HandoffPlan | null,
  now: Date,
  s: MenubarStrings,
  refreshable: boolean,
  lang: MenubarLang,
  everyMinutes?: number,
  limitReset?: { kind: 'use' | 'page'; site?: string },
): MenubarRow {
  const recommended = Boolean(plan?.hasQuota && plan.pick === a.ref)
  const startTip = fill(s.startTip, { account: a.ref })
  const base = {
    ref: a.ref,
    label: a.name,
    recommended,
    tip: startTip,
    bars: null,
    groups: null,
    reset: '',
    resetLabel: '',
    resetTime: '',
    observedAt: null,
    stale: false,
  }
  const noted = (note: string): MenubarRow => ({ ...base, detail: note, note, level: 'none' })
  if (a.kind === 'api') return noted(s.api)
  if (a.login === 'logged-out') return noted(s.signedOut)
  if (a.loginExpired) return { ...noted(s.loginExpired), tip: fill(s.loginExpiredTip, { account: a.ref }) }
  const quota = a.quota
  if (quota.status !== 'ok') return noted(s.noData)
  // Each window by its own read time (ADR-0073): a model group kept under a newer plan reading may be older.
  const ageOf = (windows: readonly QuotaWindow[]) =>
    quotaAge({ ...quota, windows }, now.getTime(), a.lastUseAt, everyMinutes)
  const age = ageOf(quota.windows)
  const stale = age.stale
  const quiet = !stale && age.quiet
  const head = [
    observedText(quota.observedAt, now, s),
    ...(stale ? [refreshable ? s.olderReadingTip : s.olderReadingSessionTip] : []),
    ...(quiet ? [s.quietTip] : []),
    ...(quota.fetchError ? [fill(s.fetchFailed, { error: quota.fetchError })] : []),
  ]
  // The Limit Resets the Host tells (ADR-0072): a quiet note on the row, with the next expiry in the hover text.
  const stock = quota.limitResets && quota.limitResets.available > 0 ? quota.limitResets : null
  const resetsNote = stock
    ? stock.available === 1
      ? s.limitResetsOne
      : fill(s.limitResetsMany, { n: stock.available })
    : ''
  const resetsTip = stock
    ? [
        '',
        fill(s.limitResetsTip, { n: stock.available }),
        ...(stock.nextExpiresAt
          ? [fill(s.limitResetsExpiry, { date: resetDate(stock.nextExpiresAt, now.getTime(), lang) })]
          : []),
      ]
    : []
  const minutesOld = Math.floor((now.getTime() - Date.parse(age.observedAt)) / 60000)
  const ageNote =
    age.showAge && Number.isFinite(minutesOld) && minutesOld >= 1
      ? fill(s.readAgo, { time: durationText(minutesOld, s) })
      : ''
  const offered =
    limitReset?.kind === 'use'
      ? stock !== null
      : limitReset?.kind === 'page' &&
        limitResetOffer(quota, 'page', now.getTime(), {
          short: QUOTA_WARN_PERCENT,
          long: QUOTA_LONG_WARN_PERCENT,
        }) !== null
  // WHY: ADR-0167 a check that keeps failing (such as an expired sign-in) is not mended by Refresh, and day-old bars say nothing.
  if (quota.fetchError && !(now.getTime() - Date.parse(quota.observedAt) < FAILED_BARS_MS))
    return { ...noted(s.cannotRead), stale, checkFailed: true, tip: [...head, '', startTip].join('\n') }
  const extra = {
    ...(quota.fetchError ? { checkFailed: true as const } : {}),
    ...(offered
      ? {
          useReset: {
            title: s.useReset,
            tip:
              limitReset!.kind === 'use'
                ? s.useResetTip
                : fill(s.useResetPageTip, { site: limitReset!.site ?? '' }),
          },
        }
      : {}),
    ...(resetsNote ? { limitResets: resetsNote } : {}),
    ...(ageNote ? { age: ageNote } : {}),
  }
  const due = (d: { allPassed: boolean }) => (d.allPassed && refreshable ? [s.resetDueTip] : [])
  const groups = quotaGroups(quota)
  if (groups) {
    const drawnGroups = groups.map((g) => ({
      name: g.name,
      d: drawn(g.quota, now, s, lang),
      age: ageOf(g.quota.windows),
    }))
    const groupTip = (g: (typeof drawnGroups)[number]) => [
      g.name,
      ...g.d.lines.map((l) => `   ${l}`),
      ...(g.age.observedAt !== quota.observedAt ? [`   ${observedText(g.age.observedAt, now, s)}`] : []),
      ...due(g.d).map((l) => `   ${l}`),
    ]
    const all = openWindows(quota, now) ? drawn(quota, now, s, lang) : null
    const ownStale = all ? ageOf(quota.windows.filter((w) => !w.name)).stale : stale
    return {
      ...base,
      ...extra,
      observedAt: quota.observedAt,
      stale,
      ...(ownStale !== stale ? { barsStale: ownStale } : {}),
      detail: [
        ...(all ? [all.parts.join(' ')] : []),
        ...drawnGroups.map((g) => `${groupLabel(g.name)} ${g.d.parts.join(' ')}`),
        ...(stale ? [s.olderReading] : []),
        ...(resetsNote ? [resetsNote] : []),
      ].join(s.sep),
      level: drawnGroups.reduce<QuotaLevel>((l, g) => worseLevel(l, g.d.level), all?.level ?? 'ok'),
      tip: [
        ...head,
        '',
        ...(all ? [...all.lines, ...due(all), ''] : []),
        ...drawnGroups.flatMap(groupTip),
        ...resetsTip,
        '',
        startTip,
      ].join('\n'),
      ...(all
        ? { bars: all.bars, reset: all.reset, resetLabel: all.resetLabel, resetTime: all.resetTime }
        : {}),
      groups: drawnGroups
        .filter((g) => !all || (g.d.bars ?? []).some((b) => b && (b.percent > 0 || b.passed)))
        .map((g) => ({
          label: groupLabel(g.name),
          bars: g.d.bars,
          reset: g.d.reset,
          resetLabel: g.d.resetLabel,
          resetTime: g.d.resetTime,
          tip: [...head, '', ...groupTip(g), '', startTip].join('\n'),
          ...(g.age.stale !== stale ? { stale: g.age.stale } : {}),
        })),
      note: ownStale ? s.olderReading : '',
    }
  }
  if (openWindows(quota, now) === null) return noted(s.noData)
  const d = drawn(quota, now, s, lang)
  const parts = [...d.parts]
  if (d.fullest) parts.push(fill(s.resets, { label: d.fullest.label, time: d.resetTime }))
  else if (d.allPassed) parts.push(s.resetDue)
  if (stale) parts.push(s.olderReading)
  if (resetsNote) parts.push(resetsNote)
  return {
    ...base,
    ...extra,
    observedAt: quota.observedAt,
    stale,
    detail: parts.join(s.sep),
    level: d.level,
    tip: [...head, '', ...d.lines, ...due(d), ...resetsTip, '', startTip].join('\n'),
    bars: d.bars,
    reset: d.reset,
    resetLabel: d.resetLabel,
    resetTime: d.resetTime,
    note: stale ? s.olderReading : '',
  }
}

function columns(rows: MenubarRow[]): MenubarSection['columns'] {
  const at = (i: 0 | 1) =>
    rows
      .flatMap((r) => [r.bars, ...(r.groups ?? []).map((g) => g.bars)])
      .map((bars) => bars?.[i]?.label)
      .find((l) => l !== undefined) ?? null
  return [at(0), at(1)]
}

function ordered<T extends { a: MenubarFamilyInput['accounts'][number]; r: MenubarRow }>(
  list: readonly T[],
  f: MenubarFamilyInput,
  sort: MenubarSort,
): T[] {
  const pinned = list.filter((x) => x.a.pinned)
  const rest = list.filter((x) => !x.a.pinned)
  const plan = f.plan
  if (sort !== 'room' || !plan?.hasQuota)
    return [...pinned, ...rest.filter((x) => x.r.recommended), ...rest.filter((x) => !x.r.recommended)]
  const place = new Map(plan.accounts.map((e, i) => [e.ref, i]))
  const at = (x: T) =>
    Math.min(...[x.a.ref, ...(x.a.sameLogin ?? [])].map((ref) => place.get(ref) ?? Number.POSITIVE_INFINITY))
  const ranked = rest
    .map((x, i) => ({ x, i, at: at(x) }))
    .sort((p, q) => (p.at === q.at ? p.i - q.i : p.at < q.at ? -1 : 1))
    .map((p) => p.x)
  return [...pinned, ...ranked.filter((x) => x.r.recommended), ...ranked.filter((x) => !x.r.recommended)]
}

function section(
  f: MenubarFamilyInput,
  now: Date,
  s: MenubarStrings,
  lang: MenubarLang,
  sort: MenubarSort,
): MenubarSection {
  const logo = f.logo
    ? {
        path: f.logo.path,
        ...(f.logo.fillRule ? { fillRule: f.logo.fillRule } : {}),
        ...(f.logo.color ? { color: f.logo.color } : {}),
        ...(f.logo.gradients?.length ? { gradients: f.logo.gradients } : {}),
      }
    : null
  const all = f.accounts.map((a) => ({
    a,
    r: row(
      a,
      f.plan,
      now,
      s,
      f.refreshable !== false,
      lang,
      f.everyMinutes,
      f.limitReset
        ? { kind: f.limitReset, ...(f.limitResetSite ? { site: f.limitResetSite } : {}) }
        : undefined,
    ),
  }))
  const aside = (a: MenubarFamilyInput['accounts'][number]) => a.kind === 'api' || a.login === 'logged-out'
  const shown: typeof all = []
  const same: typeof all = []
  const done = new Set<string>()
  const active = all.filter((y) => !aside(y.a))
  const activeByRef = new Map(active.map((y) => [y.a.ref, y]))
  const activeIndex = new Map(active.map((y, i) => [y.a.ref, i]))
  for (const x of active) {
    if (done.has(x.a.ref)) continue
    const group: typeof all = [x]
    for (const ref of x.a.sameLogin ?? []) {
      const y = activeByRef.get(ref)
      if (y && y !== x && !done.has(y.a.ref)) group.push(y)
    }
    // WHY: preserve Display Order within each Same Login group so an expired first member falls back to the next displayed member, not discovery order.
    if (group.length > 2) group.sort((a, b) => activeIndex.get(a.a.ref)! - activeIndex.get(b.a.ref)!)
    for (const y of group) done.add(y.a.ref)
    // The shared Quota stays on show: a directory whose sign-in expired does not lead the row while another works
    // (ADR-0071); it is listed in the submenu with its mark.
    const lead = group.find((y) => !y.a.loginExpired) ?? x
    const others = group.filter((y) => y !== lead)
    shown.push(
      others.length
        ? {
            ...lead,
            r: {
              ...lead.r,
              recommended: group.some((y) => y.r.recommended),
              tip: [fill(s.sameLoginTip, { names: others.map((y) => y.a.name).join(', ') }), lead.r.tip].join(
                '\n',
              ),
            },
          }
        : lead,
    )
    for (const y of others) {
      const note = y.a.loginExpired ? s.loginExpired : fill(s.sameLoginNote, { name: lead.a.name })
      const { limitResets: _resets, age: _age, useReset: _use, ...rest } = y.r
      same.push({
        ...y,
        r: {
          ...rest,
          bars: null,
          reset: '',
          resetLabel: '',
          resetTime: '',
          note,
          detail: note,
          level: 'none',
          recommended: false,
        },
      })
    }
  }
  const main = shown
  const rest = [...same, ...all.filter((x) => aside(x.a))]
  const head = { family: f.id, title: f.title, logo }
  if (!main.length)
    return { ...head, columns: columns(rest.map((x) => x.r)), rows: rest.map((x) => x.r), more: null }
  const rows = ordered(main, f, sort).map((x) => x.r)
  if (!rest.length) return { ...head, columns: columns(rows), rows, more: null }
  const api = rest.filter((x) => x.a.kind === 'api').length
  const out = rest.filter((x) => x.a.login === 'logged-out' && x.a.kind !== 'api').length
  const n = rest.length
  const title = fill(api === n ? s.moreApi : out === n ? s.moreSignedOut : s.moreMixed, { n })
  return { ...head, columns: columns(rows), rows, more: { title, rows: rest.map((x) => x.r) } }
}

export function menubarSnapshot(
  families: readonly MenubarFamilyInput[],
  now: Date,
  lang: MenubarLang,
  hotkey: MenubarHotkey | null = null,
  sort: MenubarSort = 'order',
  unattended?: MenubarUnattended,
): MenubarSnapshot {
  const s = MENUBAR_STRINGS[lang]
  let worst: { use: number; value: number; level: QuotaLevel; ref: string; tool: string } | null = null
  const sections: MenubarSection[] = []
  let unread = false
  for (const f of families) {
    if (!f.accounts.length) continue
    sections.push(section(f, now, s, lang, sort))
    if (!f.plan?.hasQuota) continue
    const best = f.plan.pick
      ? f.plan.accounts.find((e) => e.ref === f.plan!.pick)
      : f.plan.accounts
          .filter((e) => e.state === 'full' && e.limitUse !== null)
          .sort((x, y) => x.limitUse! - y.limitUse!)[0]
    const use = best?.limitUse ?? null
    if (best && use !== null && (!worst || use > worst.use)) {
      const quota = f.accounts.find((a) => a.ref === best.ref)?.quota
      // WHY: ADR-0167 one failed check does not hide a warning; an hour without an answer makes the number no guide.
      const read = quota?.status === 'ok' && quota.fetchError ? Date.parse(quota.observedAt) : now.getTime()
      if (!(now.getTime() - read < FAILED_COUNTS_MS)) {
        unread = true
        continue
      }
      const level = (openWindows(quota, now) ?? []).reduce<QuotaLevel>(
        (l, w) => worseLevel(l, windowLevel(w)),
        'ok',
      )
      worst = {
        use,
        value: best.window?.usedPercent ?? best.pressure ?? 0,
        level,
        ref: best.ref,
        tool: f.title,
      }
    }
  }
  const values: Record<string, string | number> = worst
    ? { account: worst.ref, tool: worst.tool, p: Math.round(worst.value) }
    : {}
  const low = worst !== null && worst.level !== 'ok'
  const isOld = (r: MenubarRow) => r.stale && !r.checkFailed
  const old = sections.some((s) => s.rows.some(isOld))
  const oldSays =
    old &&
    sections.every(
      (sec) => !sec.rows.some(isOld) || families.find((f) => f.id === sec.family)?.refreshable === false,
    )
      ? s.detailOldSession
      : s.detailOld
  const {
    recommended,
    empty,
    loading,
    addAccount,
    resetsHeader,
    updatedJustNow,
    updatedMinutes,
    refreshing,
    refreshFailed,
    refresh,
    openPanel,
    hide,
    hideTitle,
    hideBody,
    hideYes,
    cancel,
    hotkeyTaken,
  } = s
  return {
    schemaVersion: 1,
    title: low ? fill(s.title, values) : '',
    level: worst && !old ? worst.level : 'none',
    tooltip: [
      old
        ? `${s.statusOld} · ${oldSays}`
        : worst
          ? fill(low ? s.tooltipLow : s.tooltipOk, values)
          : s.tooltipEmpty,
      ...(hotkey ? [fill(s.hotkeyTip, { key: hotkey.label })] : []),
    ].join('\n'),
    hotkey,
    headline: worst ? (old ? s.statusOld : fill(low ? s.headlineLow : s.headlineOk, values)) : '',
    card: worst
      ? {
          status: old ? s.statusOld : fill(low ? s.statusLow : s.statusOk, values),
          // WHY: ADR-0167 the card shows only in the open menu, and opening it is what starts the check.
          detail: old
            ? oldSays === s.detailOld
              ? s.detailUpdating
              : oldSays
            : fill(low ? s.detailLow : s.detailOk, values),
          level: old ? 'none' : worst.level,
        }
      : unread
        ? { status: s.statusUnread, detail: s.detailUnread, level: 'none' }
        : null,
    updatedAt: now.toISOString(),
    lang,
    sections,
    ...(unattended ? { unattended } : {}),
    labels: {
      recommended,
      empty,
      loading,
      addAccount,
      resetsHeader,
      updatedJustNow,
      updatedMinutes,
      refreshing,
      refreshFailed,
      refresh,
      openPanel,
      hide,
      hideTitle,
      hideBody,
      hideYes,
      cancel,
      hotkeyTaken,
    },
  }
}
