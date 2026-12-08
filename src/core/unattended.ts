// Unattended Mode (spec §3.37, ADR-0058) for the CLI, the Runtime and the Panel: the full status, turning it on and
// off, editing the Schedule, and the hooks sideby adds to the sessions it starts. Whether it is on is decided in
// core/unattended-state.ts; Pending Decisions are kept by core/unattended-pending.ts; the end of a stretch is noticed by
// core/unattended-ended.ts.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Env } from '../types.ts'
import { editConfigUnattended } from './config.ts'
import {
  AWAY_IDLE_MINUTES,
  countedLock,
  type DesktopPresence,
  type DesktopPresenceProbe,
  hasLocalDesktopPresence,
  probeDesktopPresence,
  UI_PRESENCE_CACHE_MS,
} from './desktop-presence.ts'
import { UserError } from './errors.ts'
import { ownedFolder, writeFileAtomic } from './fs-safe.ts'
import { prefersChinese, shellQuote as quote } from './leaf-util.ts'
import type { Paths } from './paths.ts'
import { type SessionHookPart, sidebyHookCommand } from './session-hooks.ts'
import { type AgyUnattendedSummary, agyUnattendedStatus } from './unattended-agy.ts'
import { ATTENDED_HOOK_TIMEOUT_S, type AttendedSession, listAttended } from './unattended-attended.ts'
import { grokUnattendedStatus } from './unattended-grok.ts'
import { listPendingDecisions, type PendingDecision } from './unattended-pending.ts'
import { RETRY_HOOK_TIMEOUT_S } from './unattended-retry.ts'
import {
  ANSWER_WAIT_DEFAULT,
  clearUnattendedOverrideUnlocked,
  clockText,
  DEFAULT_PAUSE_MS,
  effectiveUnattended,
  ensureUnattendedDir,
  MAX_MANUAL_MS,
  parseClock,
  parseDays,
  parseSlot,
  readUnattendedConfig,
  readUnattendedOverride,
  readUnattendedPolicyConfig,
  scheduleStretchAt,
  slotEnd,
  UNATTENDED_ENV,
  type UnattendedEffective,
  type UnattendedOverride,
  type UnattendedSlot,
  type UnattendedState,
  unattendedState,
  validAnswerWait,
  withUnattendedOverrideLock,
  writeUnattendedOverrideUnlocked,
} from './unattended-state.ts'
import { ANSWER_HOOK_TIMEOUT_S } from './unattended-wait.ts'

/** How Unattended Mode reaches each supported Family (ADR-0089, ADR-0104). */
export type UnattendedModeKind = 'inject' | 'setup'

export const UNATTENDED_SUPPORT: Readonly<Record<string, { mode: UnattendedModeKind; label: string }>> = {
  claude: { mode: 'inject', label: 'Claude' },
  codex: { mode: 'inject', label: 'Codex' },
  agy: { mode: 'setup', label: 'Antigravity CLI' },
  grok: { mode: 'setup', label: 'Grok Build' },
}

export const UNATTENDED_FAMILIES: readonly string[] = Object.entries(UNATTENDED_SUPPORT)
  .filter(([, v]) => v.mode === 'inject')
  .map(([id]) => id)

export const UNATTENDED_SETUP_FAMILIES: readonly string[] = Object.entries(UNATTENDED_SUPPORT)
  .filter(([, v]) => v.mode === 'setup')
  .map(([id]) => id)

/**
 * covered: sessions get the hook; needs-trust: they get it, and Codex runs it once the user trusts it in
 * `/hooks`; not-covered: the Family has no hook sideby can add, its setup is not active, or the feature was never used.
 */
export type UnattendedCoverage = 'covered' | 'needs-trust' | 'not-covered'

/** Everything `sideby unattended --json` prints and the Panel shows. */
export interface UnattendedStatus extends UnattendedState {
  /** The config has an `unattended` section, so sessions sideby starts get the hook. */
  configured: boolean
  schedule: UnattendedSlot[]
  /**
   * Answer Wait (ADR-0077): minutes a question or permission prompt shown in a Claude session waits for a person
   * before, with the mode on, the session goes on without an answer; null: never. 10 when not set.
   */
  answerWait: number | null
  /** Open Pending Decisions. */
  pending: number
  /**
   * Attended Sessions (ADR-0075): Claude sessions someone typed into within the last 30 minutes, which ask as usual
   * while the mode stays on for the rest. Latest end first.
   */
  attended: AttendedSession[]
  coverage: Record<string, UnattendedCoverage>
  /** Antigravity CLI global hook setup status when `agy` is a known Family (ADR-0089). */
  agySetup?: AgyUnattendedSummary
  /** Grok Build hook file status when `grok` is a known Family (ADR-0104). */
  grokSetup?: AgyUnattendedSummary
  /** When `on --slot-end` would end: the end of the current or next Slot, when that is within 72 hours. */
  slotEnd?: string
  /** The manual state in effect now: on until, or paused until. */
  manual?: UnattendedOverride
  /**
   * Why sideby cannot keep its state: `<state>/unattended` is a link, someone else's, or others can write to it. The
   * message says what to do; until then the manual state and Pending Decisions are neither read nor written.
   */
  problem?: string
  /** Ask normally during Schedule Slots while at the local console (`ADR-0094`). */
  askWhileHere: boolean
  /** True when an existing non-empty Schedule never set `askWhileHere` on a local macOS console (`ADR-0094`). */
  askWhileHerePrompt?: boolean
  /** Automatic unattended activation when local console is locked or idle (`ADR-0094`). */
  whenAway: { enabled: boolean; idleMinutes: number }
  /** Latest local Desktop Presence reading (`ADR-0094`). */
  presence: DesktopPresence
  /** Effective decision after combining Unattended Policy + Desktop Presence (`ADR-0094`). */
  effective: UnattendedEffective
}

/** What a change did, and the command that puts back what was there. */
export interface UnattendedChange {
  changed: boolean
  status: UnattendedStatus
  undo?: string
}

const DEFAULT_HOURS = 12

/** The Weeknights preset: Monday to Friday, 23:00 to 08:00. */
export const WEEKNIGHTS: UnattendedSlot = {
  name: 'Weeknights',
  days: ['mon', 'tue', 'wed', 'thu', 'fri'],
  start: '23:00',
  end: '08:00',
}

/** Whether the manual state is in effect at `now`: started, not yet over. */
function activeManual(o: UnattendedOverride | undefined, now: number): UnattendedOverride | undefined {
  if (!o) return undefined
  // An open pause (no `until`) lasts until the user turns it on; the status shows it while the state says paused.
  if (!o.until) return o.mode === 'pause' && Date.parse(o.at) <= now ? o : undefined
  const end =
    o.mode === 'on' ? Math.min(Date.parse(o.until), Date.parse(o.at) + MAX_MANUAL_MS) : Date.parse(o.until)
  return Date.parse(o.at) <= now && now < end ? o : undefined
}

function coverageOf(
  families: readonly string[],
  configured: boolean,
  setupEnabled: Readonly<Record<string, boolean>> = {},
): Record<string, UnattendedCoverage> {
  const out: Record<string, UnattendedCoverage> = {}
  for (const f of families) {
    const support = UNATTENDED_SUPPORT[f]
    out[f] =
      support?.mode === 'setup'
        ? setupEnabled[f]
          ? 'covered'
          : 'not-covered'
        : !configured || !support
          ? 'not-covered'
          : f === 'codex'
            ? 'needs-trust'
            : 'covered'
  }
  return out
}

/** The full status. `env` matters only for a session started with `--unattended` and `agy` PATH checks (ADR-0089, ADR-0094). */
export async function unattendedStatus(opts: {
  paths: Paths
  families: readonly string[]
  env?: Env
  now?: Date
  /** Only read: old done Pending Decisions are not deleted (a read-only Panel). */
  readOnly?: boolean
  /** Desktop Presence probe override for tests (`ADR-0094`). */
  probeDesktop?: DesktopPresenceProbe
  /** WHY: optional pre-read open Pending Decisions and observer avoid scanning the pending directory twice in the Panel. */
  pendingDecisions?: readonly PendingDecision[]
  onPending?: (open: readonly PendingDecision[]) => void
}): Promise<UnattendedStatus> {
  const now = opts.now ?? new Date()
  const env = opts.env ?? process.env
  const probe = opts.probeDesktop ?? probeDesktopPresence
  // WHY: config, override, desktop presence, folder ownership, hook setup, pending and attended reads are independent.
  const presenceP: Promise<DesktopPresence> = probe({
    env,
    now,
    cacheMs: UI_PRESENCE_CACHE_MS,
  }).catch(() => ({
    state: 'unknown' as const,
    reason: 'probe-failed' as const,
    source: 'none' as const,
    checkedAt: now.toISOString(),
  }))
  const [policyCfg, override, presence, problem, agySetup, grokSetup, pendingList, attended] =
    await Promise.all([
      readUnattendedPolicyConfig(opts.paths.configFile),
      readUnattendedOverride(opts.paths.stateDir),
      presenceP,
      ownedFolder(opts.paths.stateDir, ['unattended'], { create: false }).then(
        () => undefined,
        (err: Error) => err.message,
      ),
      opts.families.includes('agy')
        ? agyUnattendedStatus({
            home: opts.paths.home,
            stateDir: opts.paths.stateDir,
            env,
          })
        : Promise.resolve(undefined),
      opts.families.includes('grok')
        ? grokUnattendedStatus({ home: opts.paths.home, env })
        : Promise.resolve(undefined),
      opts.pendingDecisions !== undefined
        ? Promise.resolve(opts.pendingDecisions)
        : listPendingDecisions(opts.paths.stateDir, { now, prune: !opts.readOnly }),
      presenceP.then((p) =>
        listAttended(opts.paths.stateDir, now, {
          prune: !opts.readOnly,
          locked: countedLock(p),
        }),
      ),
    ])
  opts.onPending?.(pendingList)
  const { configured, schedule, answerWait, askWhileHere, askWhileHereSet, whenAway } = policyCfg
  const session = env[UNATTENDED_ENV] === '1'
  const state = unattendedState({ schedule, override, now, session })
  const end = slotEnd(schedule, now)
  const manual = activeManual(override, now.getTime())
  const effective = effectiveUnattended({
    policy: state,
    override,
    askWhileHere,
    whenAway,
    presence,
    session,
  })
  const askWhileHerePrompt =
    schedule.length > 0 && !askWhileHereSet && (Boolean(opts.probeDesktop) || hasLocalDesktopPresence(env))
  return {
    ...state,
    configured,
    schedule,
    answerWait,
    askWhileHere,
    ...(askWhileHerePrompt ? { askWhileHerePrompt: true } : {}),
    whenAway: { enabled: whenAway, idleMinutes: AWAY_IDLE_MINUTES },
    presence,
    effective,
    pending: pendingList.length,
    attended,
    coverage: coverageOf(opts.families, configured, {
      agy: agySetup?.status === 'enabled',
      grok: grokSetup?.status === 'enabled',
    }),
    ...(agySetup ? { agySetup } : {}),
    ...(grokSetup ? { grokSetup } : {}),
    ...(end !== undefined && end - now.getTime() <= MAX_MANUAL_MS
      ? { slotEnd: new Date(end).toISOString() }
      : {}),
    ...(manual ? { manual } : {}),
    ...(problem ? { problem } : {}),
  }
}

/** How long to turn it on for, as the CLI and the Panel take it. At most one of the three. */
export interface OnChoice {
  /** `4h`, `90m` or `1h30m`. */
  for?: string
  /** `07:30` (the next time it is 07:30) or an ISO date and time. */
  until?: string
  /** Until the current or next Slot ends. */
  slotEnd?: boolean
}

/** `4h`, `90m`, `1h30m` in milliseconds; undefined for anything else. */
export function parseDuration(text: string): number | undefined {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?$/.exec(text.trim().toLowerCase())
  if (!m || (m[1] === undefined && m[2] === undefined)) return undefined
  return (Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 * 1000
}

// WHY: finite multi-day Schedule stretches span at most 7 days (+ DST hour), so restoring their default pause needs 8 days.
const MAX_PAUSE_MS = 8 * 24 * 60 * 60 * 1000

function parseUntilTime(
  rawUntil: string,
  now: Date,
  maxMessage: string,
  maxMs = MAX_MANUAL_MS,
): { until: number } | { error: string } {
  const t = now.getTime()
  const clock = parseClock(rawUntil)
  if (clock) {
    // The day first, then the time on it, so a clock change between now and then cannot move the hour: 02:30
    // asked at 03:45 on the day clocks go forward is 02:30 tomorrow, not 24 hours after a 02:30 that never was.
    const [h, m] = [Number(clock.slice(0, 2)), Number(clock.slice(3))]
    const [y, mo, d] = [now.getFullYear(), now.getMonth(), now.getDate()]
    const today = new Date(y, mo, d, h, m).getTime()
    return { until: today > t ? today : new Date(y, mo, d + 1, h, m).getTime() }
  }
  const at = /\d{4}-\d{2}-\d{2}/.test(rawUntil) ? Date.parse(rawUntil) : Number.NaN
  if (!Number.isFinite(at))
    return {
      error:
        '--until takes a time such as 07:30, or a date and time such as 2026-11-02T07:30; use one of those',
    }
  if (at <= t) return { error: `--until ${rawUntil} is not in the future; use a later time` }
  if (at - t > maxMs) return { error: maxMessage }
  return { until: at }
}

/**
 * When a manual "on" would end, or why it cannot (the message says what to do). Without a choice: until the current
 * or next Slot ends when that is within 72 hours, else 12 hours.
 */
export function onUntil(
  choice: OnChoice,
  schedule: readonly UnattendedSlot[],
  now: Date,
): { until: number } | { error: string } {
  const t = now.getTime()
  const given = [choice.for !== undefined, choice.until !== undefined, Boolean(choice.slotEnd)].filter(
    Boolean,
  )
  if (given.length > 1) return { error: 'choose one of --for, --until and --slot-end' }
  const end = slotEnd(schedule, now)
  if (choice.for !== undefined) {
    const ms = parseDuration(choice.for)
    if (!ms) return { error: `--for takes hours or minutes, such as 4h, 90m or 1h30m; use one of those` }
    if (ms > MAX_MANUAL_MS)
      return { error: 'use --for 72h or less: Unattended Mode stays on at most 72 hours' }
    return { until: t + ms }
  }
  if (choice.until !== undefined) {
    return parseUntilTime(
      choice.until,
      now,
      'use an --until within 72 hours: Unattended Mode stays on at most 72 hours',
    )
  }
  if (choice.slotEnd) {
    if (end === undefined && scheduleStretchAt(schedule, t)?.endless)
      return {
        error:
          'your Schedule covers every hour, so its Slot never ends; use --for or --until, such as --for 12h',
      }
    if (end === undefined)
      return {
        error:
          '--slot-end needs a Slot; add one with `sideby unattended schedule add --days mon-fri --from 23:00 --to 08:00`, or use --for 12h',
      }
    if (end - t > MAX_MANUAL_MS)
      return { error: 'the next Slot ends more than 72 hours from now; use --for or --until instead' }
    return { until: end }
  }
  if (end !== undefined && end - t <= MAX_MANUAL_MS) return { until: end }
  return { until: t + DEFAULT_HOURS * 60 * 60 * 1000 }
}

/** The command that turns it back the way `before` had it, or undefined when there is none. */
function undoFor(before: UnattendedState, now: Date): string | undefined {
  if (before.on && before.reason !== 'session') {
    // On with no end (the Schedule covers every hour): any `on` replaces the pause, and the Schedule goes on after it.
    if (!before.until) return 'sideby unattended on'
    const until = Date.parse(before.until)
    if (!Number.isFinite(until) || until - now.getTime() > MAX_MANUAL_MS) return undefined
    return `sideby unattended on --until ${new Date(until).toISOString()}`
  }
  return 'sideby unattended off'
}

/** Makes the config section, which starts adding the hook to sessions sideby starts. */
export async function ensureUnattendedConfig(configFile: string): Promise<void> {
  await editConfigUnattended(configFile, (current) => (current === undefined ? {} : null))
}

/**
 * Turns it on until `until` (at most 72 hours), creating the config section the first time. A Slot that ends later
 * keeps it on longer. Callers then run `checkUnattendedEnded`, so a stretch this ends is noticed at once.
 */
export async function turnUnattendedOn(opts: {
  paths: Paths
  families: readonly string[]
  until: number
  env?: Env
  now?: Date
  probeDesktop?: DesktopPresenceProbe
}): Promise<UnattendedChange> {
  const now = opts.now ?? new Date()
  const t = now.getTime()
  if (!(opts.until > t) || opts.until - t > MAX_MANUAL_MS)
    throw new UserError('Unattended Mode can be turned on for at most 72 hours; choose an end within that', {
      code: 'bad-time',
    })
  await ensureUnattendedConfig(opts.paths.configFile)
  let before!: UnattendedStatus
  await withUnattendedOverrideLock(opts.paths.stateDir, async () => {
    before = await unattendedStatus({ ...opts, now })
    await writeUnattendedOverrideUnlocked(opts.paths.stateDir, {
      mode: 'on',
      at: now.toISOString(),
      until: new Date(opts.until).toISOString(),
    })
  })
  const status = await unattendedStatus({ ...opts, now })
  const undo = undoFor(before, now)
  return { changed: true, status, ...(undo ? { undo } : {}) }
}

/**
 * Turns it off (`ADR-0094`): outside a Slot with `whenAway` idle/locked it pauses for 1 hour so auto-activation
 * stops immediately; outside a Slot otherwise it is off at once; in a Slot it pauses until that Slot ends.
 */
export async function turnUnattendedOff(opts: {
  paths: Paths
  families: readonly string[]
  env?: Env
  now?: Date
  probeDesktop?: DesktopPresenceProbe
}): Promise<UnattendedChange> {
  const now = opts.now ?? new Date()
  const t = now.getTime()
  let before!: UnattendedStatus
  let changed = false
  let pausedAway = false
  await withUnattendedOverrideLock(opts.paths.stateDir, async () => {
    before = await unattendedStatus({ ...opts, now })
    const awayActiveNow = !before.on && before.effective.state === 'unattended'
    if (before.reason === 'session' || (!before.on && !awayActiveNow)) return
    const { schedule, askWhileHere, whenAway } = await readUnattendedPolicyConfig(opts.paths.configFile)
    const inSlot = scheduleStretchAt(schedule, t)
    // In a Schedule that covers every hour, the pause has no end: it lasts until the user turns it on again.
    if (inSlot) {
      await writeUnattendedOverrideUnlocked(opts.paths.stateDir, {
        mode: 'pause',
        at: now.toISOString(),
        ...(inSlot.endless ? {} : { until: new Date(inSlot.stretch.end).toISOString() }),
      })
    } else {
      // WHY: ADR-0094 evaluate post-clear policy+presence under the lock so whenAway taking over triggers a 1h pause.
      const policyAfterClear = unattendedState({ schedule, now, session: false })
      const effAfterClear = effectiveUnattended({
        policy: policyAfterClear,
        askWhileHere,
        whenAway,
        presence: before.presence,
      })
      if (effAfterClear.state === 'unattended') {
        pausedAway = true
        await writeUnattendedOverrideUnlocked(opts.paths.stateDir, {
          mode: 'pause',
          at: now.toISOString(),
          until: new Date(t + DEFAULT_PAUSE_MS).toISOString(),
        })
      } else {
        await clearUnattendedOverrideUnlocked(opts.paths.stateDir)
      }
    }
    changed = true
  })
  if (!changed) return { changed: false, status: before }
  const status = await unattendedStatus({ ...opts, now })
  const undo =
    before.reason === 'manual'
      ? undoFor(before, now)
      : pausedAway
        ? 'sideby unattended pause off'
        : undoFor(before, now)
  return { changed: true, status, ...(undo ? { undo } : {}) }
}

/**
 * Pauses automatic Unattended rules (Schedule Slots and `whenAway`) for `--for <duration>` or `--until <time>`, or
 * resumes with `off` (`ADR-0094`). Without a limit: inside a Slot pauses until the Slot ends (or open-ended if 24/7);
 * outside a Slot pauses 1 hour.
 */
export async function pauseUnattended(opts: {
  paths: Paths
  families: readonly string[]
  for?: string
  until?: string
  off?: boolean
  env?: Env
  now?: Date
  probeDesktop?: DesktopPresenceProbe
}): Promise<UnattendedChange> {
  const now = opts.now ?? new Date()
  const t = now.getTime()
  if (opts.off && (opts.for !== undefined || opts.until !== undefined))
    throw new UserError('choose --for, --until, or `pause off`, not both', { code: 'bad-time' })
  if (opts.for !== undefined && opts.until !== undefined)
    throw new UserError('choose one of --for and --until', { code: 'bad-time' })
  let forMs: number | undefined
  if (opts.for !== undefined) {
    forMs = parseDuration(opts.for)
    if (!forMs || forMs < 60_000 || forMs > MAX_MANUAL_MS)
      throw new UserError('--for takes hours or minutes up to 72h, such as 1h, 90m or 30m', {
        code: 'bad-time',
      })
  }
  let untilMs: number | undefined
  if (opts.until !== undefined) {
    const parsed = parseUntilTime(
      opts.until,
      now,
      'use an --until within 8 days: auto rules pause for at most 8 days',
      MAX_PAUSE_MS,
    )
    if ('error' in parsed) throw new UserError(parsed.error, { code: 'bad-time' })
    untilMs = parsed.until
  }
  await ensureUnattendedConfig(opts.paths.configFile)
  let before!: UnattendedStatus
  let changed = false
  let wasPausedOff = false
  let clearedPause: UnattendedOverride | undefined
  await withUnattendedOverrideLock(opts.paths.stateDir, async () => {
    before = await unattendedStatus({ ...opts, now })
    const cur = await readUnattendedOverride(opts.paths.stateDir)
    if (opts.off) {
      // WHY: ADR-0094 `pause off` clears only an active pause so it never cancels a concurrent manual `on`.
      const activePause = cur?.mode === 'pause' && (!cur.until || Date.parse(cur.until) > t)
      if (!activePause) return
      clearedPause = cur
      await clearUnattendedOverrideUnlocked(opts.paths.stateDir)
      wasPausedOff = true
      changed = true
      return
    }
    const { schedule } = await readUnattendedConfig(opts.paths.configFile)
    const inSlot = scheduleStretchAt(schedule, t)
    let untilIso: string | undefined
    if (forMs !== undefined) untilIso = new Date(t + forMs).toISOString()
    else if (untilMs !== undefined) untilIso = new Date(untilMs).toISOString()
    else if (inSlot) untilIso = inSlot.endless ? undefined : new Date(inSlot.stretch.end).toISOString()
    else untilIso = new Date(t + DEFAULT_PAUSE_MS).toISOString()
    if (
      cur?.mode === 'pause' &&
      (cur.until ?? '') === (untilIso ?? '') &&
      (!cur.until || Date.parse(cur.until) > t)
    )
      return
    await writeUnattendedOverrideUnlocked(opts.paths.stateDir, {
      mode: 'pause',
      at: now.toISOString(),
      ...(untilIso ? { until: untilIso } : {}),
    })
    changed = true
  })
  if (!changed) return { changed: false, status: before }
  const status = await unattendedStatus({ ...opts, now })
  const prevUntil = clearedPause?.until ? Date.parse(clearedPause.until) : Number.NaN
  const undo = wasPausedOff
    ? clearedPause?.until
      ? Number.isFinite(prevUntil) && prevUntil > t && prevUntil - t <= MAX_PAUSE_MS
        ? `sideby unattended pause --until ${new Date(prevUntil).toISOString()}`
        : undefined
      : 'sideby unattended pause'
    : before.reason === 'manual'
      ? undoFor(before, now)
      : 'sideby unattended pause off'
  return { changed: true, status, ...(undo ? { undo } : {}) }
}

/**
 * Sets `config.unattended.askWhileHere` explicitly (`ADR-0094`): disabling saves `false` so later Schedule edits do
 * not silently re-enable it.
 */
export async function setAskWhileHere(opts: {
  paths: Paths
  families: readonly string[]
  enabled: boolean
  env?: Env
  now?: Date
  probeDesktop?: DesktopPresenceProbe
}): Promise<UnattendedChange & { before: boolean }> {
  let before = false
  const r = await editConfigUnattended(opts.paths.configFile, (current) => {
    before = current?.askWhileHere === true
    if (current && current.askWhileHere === opts.enabled) return null
    return { ...current, askWhileHere: opts.enabled }
  })
  const status = await unattendedStatus(opts)
  return {
    changed: r.changed,
    before,
    status,
    ...(r.changed ? { undo: `sideby unattended ask-while-here ${opts.enabled ? 'off' : 'on'}` } : {}),
  }
}

/** Sets `config.unattended.whenAway` explicitly (`ADR-0094`). */
export async function setWhenAway(opts: {
  paths: Paths
  families: readonly string[]
  enabled: boolean
  env?: Env
  now?: Date
  probeDesktop?: DesktopPresenceProbe
}): Promise<UnattendedChange & { before: boolean }> {
  let before = false
  const r = await editConfigUnattended(opts.paths.configFile, (current) => {
    before = current?.whenAway === true
    if (current && current.whenAway === opts.enabled) return null
    return { ...current, whenAway: opts.enabled }
  })
  const status = await unattendedStatus(opts)
  return {
    changed: r.changed,
    before,
    status,
    ...(r.changed ? { undo: `sideby unattended when-away ${opts.enabled ? 'off' : 'on'}` } : {}),
  }
}

const sameSlot = (a: UnattendedSlot, b: UnattendedSlot) =>
  a.start === b.start && a.end === b.end && a.days.join() === b.days.join()

function addCommand(slot: UnattendedSlot, at?: number): string {
  return [
    'sideby unattended schedule add',
    `--days ${slot.days.join(',')}`,
    `--from ${slot.start}`,
    `--to ${slot.end}`,
    ...(slot.name ? [`--name ${quote(slot.name)}`] : []),
    ...(at !== undefined ? [`--at ${at}`] : []),
  ].join(' ')
}

/**
 * Adds a Slot (at position `at`, 1-based, else last), creating the config section. A Slot with the same days and
 * times is not added twice.
 */
export async function addUnattendedSlot(opts: {
  paths: Paths
  families: readonly string[]
  slot: UnattendedSlot
  at?: number
  env?: Env
  now?: Date
  probeDesktop?: DesktopPresenceProbe
}): Promise<UnattendedChange> {
  let index = -1
  const r = await editConfigUnattended(opts.paths.configFile, (current) => {
    const schedule = [...(current?.schedule ?? [])] as UnattendedSlot[]
    if (schedule.some((s) => sameSlot(s, opts.slot))) return null
    const wasEmpty = schedule.length === 0
    index = opts.at === undefined ? schedule.length : Math.max(0, Math.min(schedule.length, opts.at - 1))
    schedule.splice(index, 0, opts.slot)
    // WHY: ADR-0094 creating the first Slot on macOS enables `askWhileHere` unless previously chosen.
    const autoAsk =
      wasEmpty && current?.askWhileHere === undefined && hasLocalDesktopPresence(opts.env ?? process.env)
    return { ...current, schedule, ...(autoAsk ? { askWhileHere: true } : {}) }
  })
  const status = await unattendedStatus(opts)
  const added = r.changed && index >= 0
  return {
    changed: added,
    status,
    ...(added ? { undo: `sideby unattended schedule remove ${index + 1}` } : {}),
  }
}

/** Removes Slot `n` (1-based, as `sideby unattended` numbers them). Throws when there is none. */
export async function removeUnattendedSlot(opts: {
  paths: Paths
  families: readonly string[]
  n: number
  env?: Env
  now?: Date
  probeDesktop?: DesktopPresenceProbe
}): Promise<UnattendedChange> {
  let removed: UnattendedSlot | undefined
  await editConfigUnattended(opts.paths.configFile, (current) => {
    const schedule = [...(current?.schedule ?? [])] as UnattendedSlot[]
    if (opts.n < 1 || opts.n > schedule.length) return null
    removed = schedule.splice(opts.n - 1, 1)[0]
    return { ...current, schedule }
  })
  if (!removed) {
    const count = (await readUnattendedConfig(opts.paths.configFile)).schedule.length
    throw new UserError(
      count
        ? `there is no Slot ${opts.n}; choose 1 to ${count} (\`sideby unattended\` lists them)`
        : 'the Schedule has no Slot to remove; add one with `sideby unattended schedule add`',
      { code: 'no-slot' },
    )
  }
  return { changed: true, status: await unattendedStatus(opts), undo: addCommand(removed, opts.n) }
}

/**
 * Replaces the whole Schedule (the Panel's editor writes each change this way), creating the config section. Every
 * Slot is checked as the config schema does; a bad one is refused with what to fix. `previous` is the Schedule it
 * replaced, which the Panel's Undo writes back.
 */
export async function setUnattendedSchedule(opts: {
  paths: Paths
  families: readonly string[]
  schedule: readonly unknown[]
  env?: Env
  now?: Date
  probeDesktop?: DesktopPresenceProbe
}): Promise<UnattendedChange & { previous: UnattendedSlot[] }> {
  const schedule = opts.schedule.map((value, i) => {
    const slot = parseSlot(value)
    const name = (value as { name?: unknown } | null)?.name
    if (!slot || (name !== undefined && (typeof name !== 'string' || name.length > 60)))
      throw new UserError(
        `Slot ${i + 1} is not one: give days (mon…sun, each once), a start and an end such as 23:00 and 08:00, and a name of at most 60 characters`,
        { code: 'bad-slot' },
      )
    return slot
  })
  let previous: UnattendedSlot[] = []
  const r = await editConfigUnattended(opts.paths.configFile, (current) => {
    previous = (current?.schedule ?? []) as UnattendedSlot[]
    if (current && JSON.stringify(previous) === JSON.stringify(schedule)) return null
    const autoAsk =
      previous.length === 0 &&
      schedule.length > 0 &&
      current?.askWhileHere === undefined &&
      hasLocalDesktopPresence(opts.env ?? process.env)
    return { ...current, schedule, ...(autoAsk ? { askWhileHere: true } : {}) }
  })
  return { changed: r.changed, status: await unattendedStatus(opts), previous }
}

/** The command that sets the Answer Wait to `minutes` (null: never). */
const waitCommand = (minutes: number | null) => `sideby unattended wait ${minutes === null ? 'off' : minutes}`

/**
 * Sets the Answer Wait (ADR-0077): whole minutes from 1 to 120, or null for never, creating the config section. It
 * reaches running sessions at once (their hooks read it at every look). Throws a UserError for any other value.
 */
export async function setAnswerWait(opts: {
  paths: Paths
  families: readonly string[]
  minutes: number | null
  env?: Env
  now?: Date
  probeDesktop?: DesktopPresenceProbe
}): Promise<UnattendedChange & { before: number | null }> {
  if (opts.minutes !== null && !validAnswerWait(opts.minutes))
    throw new UserError(
      'the wait takes whole minutes from 1 to 120, or off; for example `sideby unattended wait 10`',
      {
        code: 'bad-wait',
      },
    )
  let before: number | null = ANSWER_WAIT_DEFAULT
  const r = await editConfigUnattended(opts.paths.configFile, (current) => {
    before = current?.answerWait === false ? null : (current?.answerWait ?? ANSWER_WAIT_DEFAULT)
    if (current && current.answerWait !== undefined && before === opts.minutes) return null
    return { ...current, answerWait: opts.minutes === null ? false : opts.minutes }
  })
  const status = await unattendedStatus(opts)
  const changed = r.changed && before !== opts.minutes
  return { changed, status, before, ...(changed ? { undo: waitCommand(before) } : {}) }
}

/** The preset names `schedule preset` takes, with what each adds. */
export const UNATTENDED_PRESETS: Readonly<Record<string, UnattendedSlot>> = { weeknights: WEEKNIGHTS }

/** The Slot `schedule add` was given, or why it cannot be one (the message says what to do). */
export function slotFromOptions(o: {
  days?: string
  from?: string
  to?: string
  name?: string
}): UnattendedSlot | { error: string } {
  const example = 'for example: sideby unattended schedule add --days mon-fri --from 23:00 --to 08:00'
  if (!o.days || !o.from || !o.to) return { error: `give --days, --from and --to, ${example}` }
  const days = parseDays(o.days)
  if (!days?.length)
    return { error: `--days takes mon…sun, ranges and lists such as mon-fri or sat,sun; ${example}` }
  const start = parseClock(o.from)
  const end = parseClock(o.to)
  if (!start || !end)
    return { error: `--from and --to take a 24-hour time such as 23:00 or 08:00; ${example}` }
  const name = o.name?.trim()
  if (name !== undefined && (!name || [...name].length > 60))
    return { error: 'use a --name of 1 to 60 characters, or leave it out' }
  return { ...(name ? { name } : {}), days, start, end }
}

/** How a time reads in the CLI (`08:00`, `tomorrow 08:00`, `Mon 08:00`). */
export const unattendedClock = (iso: string, now: Date, zh = false): string =>
  clockText(Date.parse(iso), now.getTime(), zh)

/**
 * Unattended Mode's session hooks: before the ask tool and when the model ends its turn (`Stop`, which keeps a turn
 * that ended on a question going once) in Claude and Codex; and in Claude on every permission request Claude Code is
 * about to show, every MCP server form (`Elicitation`), every turn that failed on an API error (`StopFailure`, in the
 * background with `asyncRewake`, so its exit 2 wakes the session: Turn Retry, ADR-0067), and every prompt
 * (`UserPromptSubmit`, in the background with `async`, so it never holds a prompt back: Attended Sessions, ADR-0075).
 * For Answer Wait (ADR-0077) the `PermissionRequest` entry may wait while its prompt is on screen, so it has a long
 * `timeout`, and a second `Stop` entry waits in the background (`asyncRewake`) after a turn that ended on a question.
 * Codex has no such events for them; its own approval prompts and failed turns are not covered.
 */
export function unattendedHookPart(): SessionHookPart {
  const command = (family: string, event = 'PreToolUse') =>
    sidebyHookCommand('unattended-hook', family, event)
  const claude = (event: string) => [{ type: 'command', command: command('claude', event) }]
  const codex = (event: string) => `hooks=[{type="command",command="${command('codex', event)}"}]`
  return {
    id: 'unattended',
    claude: {
      PreToolUse: [{ matcher: 'AskUserQuestion', hooks: claude('PreToolUse') }],
      // Waits while its prompt is on screen (Answer Wait), so Claude Code's 10-minute default would cut it short.
      PermissionRequest: [
        { matcher: '*', hooks: [{ ...claude('PermissionRequest')[0], timeout: ANSWER_HOOK_TIMEOUT_S }] },
      ],
      Stop: [
        { hooks: claude('Stop') },
        // Answer Wait for a question written as text: in the background, so the turn ends at once.
        { hooks: [{ ...claude('StopWait')[0], asyncRewake: true, timeout: ANSWER_HOOK_TIMEOUT_S }] },
      ],
      Elicitation: [{ matcher: '*', hooks: claude('Elicitation') }],
      // Waits up to 4 minutes before it wakes the session; Claude Code still enforces `timeout` on `asyncRewake`.
      // No matcher: every failed turn reaches it, so a later failure that is not retried still ends an earlier wait.
      StopFailure: [
        {
          hooks: [{ ...claude('StopFailure')[0], asyncRewake: true, timeout: RETRY_HOOK_TIMEOUT_S }],
        },
      ],
      // Waits up to 10 seconds for the prompt's transcript line; `async`, so the prompt goes on at once and nothing
      // the hook prints or returns reaches the session.
      UserPromptSubmit: [
        { hooks: [{ ...claude('UserPromptSubmit')[0], async: true, timeout: ATTENDED_HOOK_TIMEOUT_S }] },
      ],
    },
    codex: {
      PreToolUse: [`{matcher="^request_user_input$",${codex('PreToolUse')}}`],
      Stop: [`{${codex('Stop')}}`],
    },
  }
}

/** The line a Claude Launch prints when the user's own `--settings` leaves no room for the hook. */
export function unattendedSettingsLine(env: Env): string {
  return prefersChinese(env)
    ? 'sideby：已经给了 `--settings`，无人值守管不到这个会话（它的 hook 要通过 `--settings` 加入）。'
    : 'sideby: `--settings` is already given, so Unattended Mode does not cover this session (its hook goes in through `--settings`).'
}

function joinList(items: readonly string[], conj: string, sep: string): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(sep)}${conj}${items.at(-1)}`
}

/** The line a Launch prints when `--unattended` asks for a Family Unattended Mode does not cover (ADR-0089, ADR-0104). */
export function unattendedFamilyLine(family: string, env: Env): string {
  const labels = Object.values(UNATTENDED_SUPPORT).map((v) => v.label)
  return prefersChinese(env)
    ? `sideby：无人值守只管 ${joinList(labels, ' 和 ', '、')} 会话，这个 ${family} 会话不受影响。`
    : `sideby: Unattended Mode covers ${joinList(labels, ' and ', ', ')} sessions only; this ${family} session is not covered.`
}

/** The line a `--unattended` Launch prints when a setup-based Family's hook is not installed yet (ADR-0089, ADR-0104). */
export function unattendedNeedSetupLine(family: string, env: Env, account?: string): string {
  const label = UNATTENDED_SUPPORT[family]?.label ?? family
  if (account)
    return prefersChinese(env)
      ? `sideby：${account} 还没有无人值守 hook；先运行 \`sideby unattended setup ${family}\`，再运行 \`sideby doctor ${family} --fix\` 复制到这个账号，无人值守才会对它生效。`
      : `sideby: ${account} has no Unattended Mode hook yet; run \`sideby unattended setup ${family}\`, then \`sideby doctor ${family} --fix\` to copy it to this account, so Unattended Mode covers its sessions.`
  return prefersChinese(env)
    ? `sideby：${label} 还没装无人值守 hook；先运行 \`sideby unattended setup ${family}\` 安装后，无人值守才会对 ${family} 会话生效。`
    : `sideby: ${label} Unattended Mode is not set up yet; run \`sideby unattended setup ${family}\` so Unattended Mode covers ${family} sessions.`
}

export function agyUnattendedNeedSetupLine(env: Env): string {
  return unattendedNeedSetupLine('agy', env)
}

/**
 * What a Codex Account has been told about, in `codex-trust-notices.json`: its ref once told to trust the hook before
 * questions, `<ref>#stop` once also told about the `Stop` hook (added later, and trusted on its own in `/hooks`).
 */
const trustNoticeKey = (ref: string): string => `${ref}#stop`

/** Once per Codex Account: Codex runs the hooks only after the user trusts them in `/hooks`. */
export async function codexUnattendedTrustLine(
  stateDir: string,
  ref: string,
  env: Env,
): Promise<string | undefined> {
  const file = join(stateDir, 'unattended', 'codex-trust-notices.json')
  let seen: string[] = []
  try {
    const v = JSON.parse(await readFile(file, 'utf8')) as { refs?: unknown }
    if (Array.isArray(v.refs)) seen = v.refs.filter((r): r is string => typeof r === 'string')
  } catch {
    // first notice
  }
  const key = trustNoticeKey(ref)
  if (seen.includes(key)) return undefined
  try {
    await ensureUnattendedDir(stateDir)
    await writeFileAtomic(file, `${JSON.stringify({ refs: [...seen, key] })}\n`, 0o600)
  } catch {
    // shown again next time
  }
  return prefersChinese(env)
    ? `sideby：Codex 要先信任 hook，无人值守才拦得住它的提问：在 ${ref} 里输入 /hooks，信任两个 \`unattended-hook\`（提问前和回合结束时各一个）。`
    : `sideby: Codex runs Unattended Mode's hooks only after you trust them: in ${ref}, type /hooks and trust both \`unattended-hook\` entries (before a question and at the end of a turn). Until then its questions are not stopped.`
}
