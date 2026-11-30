// What the Menu Bar Item shows (spec §3.31, ADR-0034, ADR-0094), computed here so the menu bar script only draws it.
import { AWAY_IDLE_MINUTES, type DesktopPresence } from '../core/desktop-presence.ts'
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
import { clockText, type UnattendedEffective, type UnattendedState } from '../core/unattended-state.ts'
import { resetDate, resetWhen } from '../panel/page-logic.ts'
import type { Account, FamilyLogo, LoginState, QuotaResult, QuotaWindow } from '../types.ts'
import { fill, MENUBAR_STRINGS, type MenubarLang, type MenubarStrings } from './strings.ts'

export type MenubarLevel = 'ok' | 'warn' | 'fail' | 'none'

/** One quota window drawn as a small bar. */
export interface MenubarBar {
  label: string
  /** For a window past its reset: what it had used, drawn grey with `–` for the percent. */
  percent: number
  /** `none` for a window past its reset. */
  level: MenubarLevel
  /** The window's reset time has passed and no newer reading has come yet; it counts toward no level. */
  passed?: true
}

export interface MenubarRow {
  ref: string
  label: string
  /** The whole row as one line of text, for readers that do not draw bars. */
  detail: string
  level: MenubarLevel
  /** The account `sideby next` would pick in this Family. */
  recommended: boolean
  /** When the quota was observed, independently of the menu's check time; null without quota. */
  observedAt: string | null
  /** An old or undated reading, or a failed quota query; true when any of the row's windows is. */
  stale: boolean
  /**
   * Whether the account's own bars are old, when that differs from `stale`: a model group under them was read at
   * another time (ADR-0073). Left out, `stale` stands for them.
   */
  barsStale?: boolean
  /** Hover text: when the numbers were read, each window's use and reset, and what a click does. */
  tip: string
  /**
   * The bars, in two columns: the shorter window, then the longer one. A Family with one window (such as `7d`) fills
   * the second, so the long windows of all Families line up. Null when the row has no Quota to draw.
   */
  bars: [MenubarBar | null, MenubarBar | null] | null
  /**
   * A Host whose every limit covers one model group (Antigravity CLI): a line per group under the account, each with
   * its own two bars, reset and hover text, while the account's own `bars` stay null. Null otherwise.
   */
  groups:
    | ({
        label: string
        bars: MenubarRow['bars']
        tip: string
        /** Whether this group's numbers are old by their own read time (ADR-0073); left out, the row's `stale` stands. */
        stale?: boolean
      } & Pick<MenubarRow, 'reset' | 'resetLabel' | 'resetTime'>)[]
    | null
  /**
   * Which window resets and when, such as `7d · tomorrow 4:59 PM`: the window closest to its own red level (85% for 5
   * hours, 95% for a week), so the one that runs out first. `resetLabel` and `resetTime` joined, for readers that do
   * not draw. Empty when nothing is used.
   */
  reset: string
  /** The window of `reset` as the column headers name it (`5h`, `7d`); empty when the cell names no window. */
  resetLabel: string
  /**
   * When it resets (`in 4h 20m`, `tomorrow 4:59 PM`, spec §3.31), or what the cell says instead: every window is past
   * its reset, the row is refreshing, or its refresh failed.
   */
  resetTime: string
  /** A manual refresh is asking the Host for this account and has no answer yet; the old bars stay. */
  refreshing?: true
  /** This refresh asked the Host for this account and it failed; the old bars stay. */
  refreshFailed?: true
  /** A no-quota explanation, or an old-reading warning beside the bars. */
  note: string
  /** The Limit Resets the account holds, in words (`1 reset available`, ADR-0072); left out for none or unknown. */
  limitResets?: string
  /**
   * A line under the account that leads to using a Limit Reset (spec §3.40, ADR-0072): its words and hover text.
   * `sideby menubar reset <account>` is what a click runs; it opens a page and never uses one itself. Present for an
   * Account that holds one where the Host can use it (Codex), and for one with a window at its warning level where
   * only the vendor's page can (Claude Code). Left out otherwise.
   */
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
  /**
   * The Family's mark before its title, as the Panel draws it: in its brand `color` when it has one, else in the
   * menu's text colour; null when the Family has no mark.
   */
  logo: Pick<FamilyLogo, 'path' | 'fillRule' | 'color' | 'gradients'> | null
  /** The window names above the two bar columns, such as `5h` and `7d`; null where no row has that column. */
  columns: [string | null, string | null]
  /** In the order config `menubar.sort` asks for (`menubarSort`): pinned accounts always first. */
  rows: MenubarRow[]
  /** API key and signed-out accounts, behind one submenu; null when there are none or nothing else to show. */
  more: { title: string; rows: MenubarRow[] } | null
}

export interface MenubarUnattended {
  state: 'asking' | 'paused' | 'unattended'
  headline: string
  detail: string
  checkedAt: string
  action?: { kind: 'on-4h' | 'pause' | 'resume' | 'off'; label: string }
  pendingCount: number
  pendingPartial?: boolean
  pendingLabel?: string
}

export interface MenubarSnapshot {
  schemaVersion: 1
  /**
   * The words next to the icon, such as `Codex 62%`: only once the tightest Family's best account reaches the warning
   * level; empty while every Family has quota left, or without Quota data, so the icon stands alone.
   */
  title: string
  level: MenubarLevel
  tooltip: string
  /** The first line of the menu as one line of text: which account the title belongs to; empty without Quota data. */
  headline: string
  /** The card at the top of the menu: a bold status and a grey line naming the account; null without Quota data. */
  card: { status: string; detail: string; level: MenubarLevel } | null
  /** The shortcut that opens the menu from anywhere (config `menubar.hotkey`); null when turned off. */
  hotkey: MenubarHotkey | null
  /** When this snapshot was made (ISO). */
  updatedAt: string
  lang: MenubarLang
  sections: MenubarSection[]
  /** Optional Unattended Mode status summary shown at the bottom of the menu (`ADR-0094`). */
  unattended?: MenubarUnattended
  /** Footer words; the script fills `{n}` of `updatedMinutes` itself. */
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
  /**
   * Whether "Refresh" asks the Host for new numbers (the Family has `fetchQuota`). False for a Family whose Quota
   * changes only when a session runs in the account; old readings then say so. Default true.
   */
  refreshable?: boolean
  /** How often the Family asks its Host for Quota (`fetchQuota.everyMinutes`); the age shows once a reading is older. */
  everyMinutes?: number
  /**
   * How a Limit Reset is used in this Family (`FamilyDef.limitReset`): `use` when the Host's CLI can, `page` when only
   * the vendor's page can, with that page's host name in `limitResetSite`. Left out when it offers neither.
   */
  limitReset?: 'use' | 'page'
  limitResetSite?: string
  /** Its Handoff ranking (`sideby next`); null when the Family has no Quota source. */
  plan: HandoffPlan | null
  /** In Display Order. */
  accounts: {
    ref: string
    name: string
    kind: Account['kind']
    login: LoginState | 'not-needed'
    /** Its sign-in expired (an Expired Login, ADR-0071): marked in its row, never recommended. */
    loginExpired?: true
    /**
     * A Pinned Account (spec §3.25), or a directory of a Same Login that is: it leads its group in every sort. Pinned
     * accounts come in pinned order (the Display Order puts them first).
     */
    pinned?: true
    quota: QuotaResult
    /** The other refs of its Same Login: the same subscription, so one quota. */
    sameLogin?: readonly string[]
    /**
     * Where a manual refresh stands for this account (spec §3.31): `waiting` while it is asked and has not answered,
     * `failed` when this refresh's answer failed. Left out for accounts the refresh does not ask.
     */
    refresh?: 'waiting' | 'failed'
    /**
     * The newest use of its login on this computer (its own and its Same Login's sessions), when known. A reading
     * older than an hour with no use since is not marked old (`quotaIsStale`).
     */
    lastUseAt?: string
  }[]
}

/**
 * How each group lists its accounts (config `menubar.sort`, spec §3.31): `order`, pinned accounts, then the
 * recommended one, then Display Order; `room`, pinned accounts, then the rest as the Family's Handoff plan ranks them.
 */
export type MenubarSort = 'order' | 'room'

/** Config `menubar.sort` as the menu uses it: `order` unless it says `room`. */
export function menubarSort(value: string | undefined): MenubarSort {
  return value === 'room' ? 'room' : 'order'
}

/** A shortcut as the menu bar script registers it: a macOS virtual key code and Carbon modifier flags. */
export interface MenubarHotkey {
  keyCode: number
  modifiers: number
  /** How macOS writes it, such as `⌥⌘S`. */
  label: string
}

export const DEFAULT_MENUBAR_HOTKEY = 'opt+x'

// macOS virtual key codes of the ANSI letters and digits (HIToolbox Events.h, kVK_ANSI_*).
const KEY_CODES: Record<string, number> = {
  a: 0,
  s: 1,
  d: 2,
  f: 3,
  h: 4,
  g: 5,
  z: 6,
  x: 7,
  c: 8,
  v: 9,
  b: 11,
  q: 12,
  w: 13,
  e: 14,
  r: 15,
  y: 16,
  t: 17,
  '1': 18,
  '2': 19,
  '3': 20,
  '4': 21,
  '6': 22,
  '5': 23,
  '9': 25,
  '7': 26,
  '8': 28,
  '0': 29,
  o: 31,
  u: 32,
  i: 34,
  p: 35,
  l: 37,
  j: 38,
  k: 40,
  n: 45,
  m: 46,
}
// Carbon modifier flags (cmdKey, shiftKey, optionKey, controlKey) and their signs, in the order macOS writes them.
const MODIFIERS = [
  ['ctrl', 4096, '⌃'],
  ['opt', 2048, '⌥'],
  ['shift', 512, '⇧'],
  ['cmd', 256, '⌘'],
] as const

/** Config `menubar.hotkey` (`opt+x`, `off`) as the script registers it; null for `off` or a bad value. */
export function menubarHotkey(value: string | undefined): MenubarHotkey | null {
  const parts = (value ?? DEFAULT_MENUBAR_HOTKEY).toLowerCase().split('+')
  const key = parts.pop()!
  const keyCode = KEY_CODES[key]
  if (keyCode === undefined || !parts.length) return null
  const mods = MODIFIERS.filter(([name]) => parts.includes(name))
  if (mods.length !== parts.length) return null
  return {
    keyCode,
    modifiers: mods.reduce((n, [, flag]) => n + flag, 0),
    label: mods.map(([, , sign]) => sign).join('') + key.toUpperCase(),
  }
}

/** `2h 5m`, `3d 4h` or `12m` until `at`; at least one minute. */
export function untilText(at: string, now: Date, s: MenubarStrings): string {
  return durationText(Math.ceil((Date.parse(at) - now.getTime()) / 60000), s)
}

/** `2h 5m`, `3d 4h` or `12m` for a number of minutes; at least one minute. */
function durationText(minutes: number, s: MenubarStrings): string {
  const total = Math.max(1, minutes)
  const d = Math.floor(total / 1440)
  const h = Math.floor((total % 1440) / 60)
  const m = total % 60
  if (d > 0) return fill(s.daysHours, { d, h })
  if (h > 0) return fill(s.hoursMinutes, { h, m })
  return fill(s.minutes, { m })
}

/**
 * The model groups of a Quota, from its windows that cover one group (Antigravity CLI's, Cursor's "Other models"), in
 * the order the Host lists them, as the Panel shows them: each with its own windows, so the menu draws a line per group
 * with its `5h` and `7d` bars. Windows that cover every model stay on the account's own line. Null when no window
 * covers a single group.
 */
export function quotaGroups(
  quota: QuotaResult,
): { name: string; quota: QuotaResult & { status: 'ok' } }[] | null {
  if (quota.status !== 'ok' || !quota.windows.some((w) => w.name)) return null
  const groups = new Map<string, QuotaWindow[]>()
  for (const { name, ...w } of quota.windows) if (name) groups.set(name, [...(groups.get(name) ?? []), w])
  return [...groups].map(([name, windows]) => ({ name, quota: { ...quota, windows } }))
}

/** A model group's name over its line, without a trailing "models" so it fits. */
function groupLabel(name: string): string {
  return name.replace(/\s+models$/i, '') || name
}

/** A window by its length, as hover text spells it (`5-hour window`, `7天窗口`); its label when the length is odd. */
function windowName(w: QuotaWindow, s: MenubarStrings): string {
  const m = Number(w.windowMinutes)
  if (m > 0 && m % 1440 === 0) return fill(s.daysWindow, { n: m / 1440 })
  if (m > 0 && m % 60 === 0) return fill(s.hoursWindow, { n: m / 60 })
  return w.label
}

/**
 * What a Quota whose windows cover every model draws: two bar columns (the shortest window, then the fullest of the
 * others, so a third window that is used up still shows; a single window fills the second), each colored by its own
 * levels (a weekly window warns later, spec §3.26), which window runs out first and when it resets, and one hover line
 * per window with its use and reset. A window past its reset keeps its old bar in grey and counts toward no level;
 * when every window is past its reset, the reset cell says so instead of a time.
 */
function drawn(quota: QuotaResult & { status: 'ok' }, now: Date, s: MenubarStrings, lang: MenubarLang) {
  const open = openWindows(quota, now) ?? []
  const windows = quota.windows
    .filter((w) => !w.name)
    .sort((x, y) => (x.windowMinutes ?? 0) - (y.windowMinutes ?? 0))
  const openOf = (w: QuotaWindow) => open.find((o) => o.label === w.label)
  const bar = (w: QuotaWindow): MenubarBar => {
    const o = openOf(w)
    if (!o)
      return {
        label: w.label,
        percent: Math.round(Math.min(100, Math.max(0, Number(w.usedPercent) || 0))),
        level: 'none',
        passed: true,
      }
    const percent = Math.round(o.usedPercent)
    return { label: w.label, percent, level: windowLevel({ ...w, usedPercent: percent }) }
  }
  // An open window always beats one past its reset, whatever the old reading said.
  const weight = (b: MenubarBar) => (b.passed ? -1 : b.percent)
  const longer = windows
    .slice(1)
    .map(bar)
    .reduce<MenubarBar | null>((best, b) => (!best || weight(b) > weight(best) ? b : best), null)
  const bars: MenubarRow['bars'] = !windows.length
    ? null
    : longer
      ? [bar(windows[0]!), longer]
      : [null, bar(windows[0]!)]
  // The window that runs out first relative to its own kind: a weekly 87% before a 5-hour 60%.
  const fullest = bindingWindow(open) ?? null
  const level = open.reduce<QuotaLevel>((l, w) => worseLevel(l, windowLevel(w)), 'ok')
  const allPassed = windows.length > 0 && open.length === 0
  const shown = fullest && fullest.usedPercent > 0 ? fullest : null
  const resetLabel = shown ? shown.label : ''
  const resetTime = shown ? resetWhen(shown.resetsAt, now.getTime(), lang) : allPassed ? s.resetDue : ''
  const reset = resetLabel ? fill(s.resetIn, { label: resetLabel, time: resetTime }) : resetTime
  const lines = windows.map((w) => {
    const o = openOf(w)
    const b = bar(w)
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
    parts: windows.map((w) => {
      const b = bar(w)
      return b.passed
        ? fill(s.windowPassed, { label: w.label })
        : fill(s.window, { label: w.label, p: b.percent })
    }),
    lines,
  }
}

/** When the numbers were read, in words: "just now", "25 min ago", or the time itself when the date is unknown. */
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
  // A manual refresh in progress (spec §3.31): the old bars stay, and the reset cell says where the refresh stands.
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
  // Over an hour old but unused here since: the numbers stand, and the hover text says what it cannot see.
  const quiet = !stale && age.quiet
  // The head of the hover text: when the numbers were read, and why they may be old.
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
  // The line that leads to using one: where the Host can, whenever the Account holds one; where only the vendor's
  // page can, once a window is at its warning level, as sideby cannot see the count.
  const offered =
    limitReset?.kind === 'use'
      ? stock !== null
      : limitReset?.kind === 'page' &&
        limitResetOffer(quota, 'page', now.getTime(), {
          short: QUOTA_WARN_PERCENT,
          long: QUOTA_LONG_WARN_PERCENT,
        }) !== null
  const extra = {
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
  // Every window is past its reset: Refresh asks now, where the Family can be asked.
  const due = (d: { allPassed: boolean }) => (d.allPassed && refreshable ? [s.resetDueTip] : [])
  const groups = quotaGroups(quota)
  if (groups) {
    // One line per model group under the account, each with its own 5h and 7d bars (spec §3.31). Windows that cover
    // every model (Cursor's plan total) keep their bars on the account's own line.
    const drawnGroups = groups.map((g) => ({
      name: g.name,
      d: drawn(g.quota, now, s, lang),
      age: ageOf(g.quota.windows),
    }))
    const groupTip = (g: (typeof drawnGroups)[number]) => [
      g.name,
      ...g.d.lines.map((l) => `   ${l}`),
      // A group read at another time than the rest says when.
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
      // Under an account with its own plan-wide bars, a model group nobody has used yet (Claude's Fable at 0%) gets no
      // line of its own: it would double the list with zeros. Its numbers stay in the hover text, and its line comes
      // back once it is used or its window passes its reset. An account made only of groups keeps every line.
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

/** The recommended row first; API key and signed-out rows into `more` while other rows remain to show. */
function columns(rows: MenubarRow[]): MenubarSection['columns'] {
  const at = (i: 0 | 1) =>
    rows
      .flatMap((r) => [r.bars, ...(r.groups ?? []).map((g) => g.bars)])
      .map((bars) => bars?.[i]?.label)
      .find((l) => l !== undefined) ?? null
  return [at(0), at(1)]
}

/**
 * The rows on show, in the order `sort` asks for (spec §3.31). Pinned accounts lead either way, in the order they
 * arrive (pinned order). `order`: the recommended one next, then the rest as they arrive (Display Order). `room`: the
 * rest by their place in the Family's Handoff plan, the same snapshot the recommendation reads, so usable accounts
 * come first, then those without Quota data, then the full ones by when they come back; a Same Login row takes the
 * best place of its directories. Without a plan or any Quota data, `room` is `order`.
 */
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
  // A stable sort: accounts the plan does not list keep Display Order, after the ones it does.
  const ranked = rest
    .map((x, i) => ({ x, i, at: at(x) }))
    .sort((p, q) => (p.at === q.at ? p.i - q.i : p.at < q.at ? -1 : 1))
    .map((p) => p.x)
  // The recommended row leads the unpinned ones, as in the plan; kept explicit for a plan whose pick is not its first.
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
  // A Same Login is one quota, so one row, named like the Panel's: after the directory first in Display Order (the
  // Panel's "Set as shown name" moves one there). It is recommended when any of its directories is. The other
  // directories move into the submenu, where a click still starts them.
  const shown: typeof all = []
  const same: typeof all = []
  const done = new Set<string>()
  for (const x of all.filter((y) => !aside(y.a))) {
    if (done.has(x.a.ref)) continue
    const peers = new Set(x.a.sameLogin ?? [])
    const group = all.filter((y) => y === x || (peers.has(y.a.ref) && !aside(y.a) && !done.has(y.a.ref)))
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
      // The shared Quota, its Limit Resets and its age are said once, on the row that leads the login.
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

/**
 * Each Family's number is the account `sideby next` would pick, or, when every account is full, the one with the lowest
 * Limit Use: the used percent of its window closest to its own limit, colored by that account's windows at their own
 * levels (spec §3.26). The title shows the tightest of these by Limit Use, so it turns red when some tool has nothing
 * left to hand over to, and a weekly window at 87% stays quiet.
 */
/** Formats the compact Unattended Mode section for the Menu Bar Item (`ADR-0094`). */
export function menubarUnattended(
  input: {
    policy: UnattendedState
    whenAway: boolean
    presence: DesktopPresence
    effective: UnattendedEffective
    pending: number | { count: number; partial?: boolean }
  },
  now: Date,
  lang: MenubarLang,
): MenubarUnattended {
  const s = MENUBAR_STRINGS[lang]
  const zh = lang === 'zh'
  const clock = (iso: string) => clockText(Date.parse(iso), now.getTime(), zh)
  const { policy, whenAway, presence, effective, pending } = input
  const pendingCount = typeof pending === 'number' ? pending : pending.count
  const pendingPartial = typeof pending === 'number' ? false : Boolean(pending.partial)
  const pendingOut = pendingPartial
    ? {
        pendingCount,
        pendingPartial: true,
        pendingLabel:
          pendingCount > 0 ? fill(s.uaPendingPartialSome, { n: pendingCount }) : s.uaPendingPartial,
      }
    : pendingCount > 0
      ? { pendingCount, pendingLabel: fill(s.uaPending, { n: pendingCount }) }
      : { pendingCount: 0 }
  if (effective.state === 'asking') {
    const headline = presence.state === 'here' ? s.uaAskingHere : s.uaAsking
    const detail =
      policy.reason === 'slot'
        ? policy.until
          ? fill(s.uaAskingSlot, { time: clock(policy.until) })
          : s.uaAskingSlotEndless
        : whenAway
          ? fill(s.uaAskingWhenAway, { m: AWAY_IDLE_MINUTES })
          : policy.next
            ? fill(s.uaAskingNext, { time: clock(policy.next.at) })
            : s.uaAskingIdle
    return {
      state: 'asking',
      headline,
      detail,
      checkedAt: presence.checkedAt,
      action: { kind: 'on-4h', label: s.uaActOn4h },
      ...pendingOut,
    }
  }
  if (effective.state === 'paused') {
    const headline = effective.until ? fill(s.uaPausedAt, { time: clock(effective.until) }) : s.uaPausedOpen
    return {
      state: 'paused',
      headline,
      detail: s.uaPausedDetail,
      checkedAt: presence.checkedAt,
      action: { kind: 'resume', label: s.uaActResume },
      ...pendingOut,
    }
  }
  const headline =
    effective.reason === 'slot-locked' || effective.reason === 'away-locked'
      ? s.uaUnattendedLocked
      : effective.reason === 'slot-idle' || effective.reason === 'away-idle'
        ? s.uaUnattendedIdle
        : effective.reason === 'manual'
          ? s.uaUnattendedManual
          : s.uaUnattendedSlot
  const detail = effective.until
    ? fill(s.uaUnattendedUntil, { time: clock(effective.until) })
    : effective.reason.startsWith('away-')
      ? s.uaUnattendedAwayDetail
      : s.uaUnattendedSlotDetail
  const action =
    effective.reason === 'session'
      ? undefined
      : effective.reason === 'manual'
        ? ({ kind: 'off', label: s.uaActOff } as const)
        : policy.reason === 'slot'
          ? ({
              kind: 'pause',
              label: effective.until
                ? fill(s.uaActPauseUntil, { time: clock(effective.until) })
                : s.uaActPause,
            } as const)
          : ({ kind: 'pause', label: s.uaActPauseHour } as const)
  return {
    state: 'unattended',
    headline,
    detail,
    checkedAt: presence.checkedAt,
    ...(action ? { action } : {}),
    ...pendingOut,
  }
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
  for (const f of families) {
    if (!f.accounts.length) continue
    sections.push(section(f, now, s, lang, sort))
    if (!f.plan?.hasQuota) continue
    // The plan lists the usable accounts first, least used first; past them, the least used of the full ones.
    // A pick without Quota of its own (`unknown`) says nothing about how much is left.
    const best = f.plan.pick
      ? f.plan.accounts.find((e) => e.ref === f.plan!.pick)
      : f.plan.accounts
          .filter((e) => e.state === 'full' && e.limitUse !== null)
          .sort((x, y) => x.limitUse! - y.limitUse!)[0]
    const use = best?.limitUse ?? null
    if (best && use !== null && (!worst || use > worst.use)) {
      const quota = f.accounts.find((a) => a.ref === best.ref)?.quota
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
  const old = sections.some((s) => s.rows.some((r) => r.stale))
  // "Refresh" brings new numbers only for a Family that can be asked; otherwise a session in that account must run.
  const oldSays =
    old &&
    sections.every(
      (sec) =>
        !sec.rows.some((r) => r.stale) || families.find((f) => f.id === sec.family)?.refreshable === false,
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
          detail: old ? oldSays : fill(low ? s.detailLow : s.detailOk, values),
          level: old ? 'none' : worst.level,
        }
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

/** The language of the menu: config `panel.language`, else the system language the script passes, else English. */
export function menubarLang(configured: string | undefined, system: string | undefined): MenubarLang {
  if (configured === 'en' || configured === 'zh') return configured
  return /^zh/i.test(system ?? '') ? 'zh' : 'en'
}
