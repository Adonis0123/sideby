// Lightweight Menu Bar Unattended snapshot helper (ADR-0094): imports only paths and leaf Unattended modules so
// `sideby menubar snapshot --cached --unattended-only --json` skips Runtime, plugins, update checks and pruning.
import {
  AWAY_IDLE_MINUTES,
  type DesktopPresence,
  type DesktopPresenceProbe,
  probeDesktopPresence,
  UI_PRESENCE_CACHE_MS,
} from '../core/desktop-presence.ts'
import { resolvePaths } from '../core/paths.ts'
import { readPendingSummary } from '../core/pending-summary.ts'
import { countOpenPendingDecisions } from '../core/unattended-pending.ts'
import {
  clockText,
  effectiveUnattended,
  readUnattendedOverride,
  readUnattendedPolicyConfig,
  UNATTENDED_ENV,
  type UnattendedEffective,
  type UnattendedState,
  unattendedState,
} from '../core/unattended-state.ts'
import { fill, MENUBAR_STRINGS, type MenubarLang } from './strings.ts'

export interface MenubarUnattended {
  state: 'asking' | 'paused' | 'unattended'
  headline: string
  detail: string
  checkedAt: string
  action?: { kind: 'on-4h' | 'pause' | 'resume' | 'off'; label: string }
  pendingCount: number
  pendingPartial?: boolean
  pendingLabel?: string
  /** Urgent ones from the Pending Summary (ADR-0125), the Panel's number; absent without a summary. */
  urgentCount?: number
  urgentUnseen?: number
}

export interface MenubarUnattendedFastResult {
  schemaVersion: 1
  updatedAt: string
  lang: MenubarLang
  unattended: MenubarUnattended
}

// WHY: colocating menubarLang and menubarUnattended in this leaf module avoids importing snapshot.ts + page-logic.ts
// (180 KB) on every menuWillOpen unattended fast-path spawn (ADR-0094).
export function menubarLang(configured: string | undefined, system: string | undefined): MenubarLang {
  if (configured === 'en' || configured === 'zh') return configured
  return /^zh/i.test(system ?? '') ? 'zh' : 'en'
}

/** Formats the compact Unattended Mode section for the Menu Bar Item (`ADR-0094`). */
export function menubarUnattended(
  input: {
    policy: UnattendedState
    whenAway: boolean
    presence: DesktopPresence
    effective: UnattendedEffective
    pending: number | { count: number; partial?: boolean; urgent?: number; unseen?: number }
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
  const urgent = typeof pending === 'number' ? undefined : pending.urgent
  const urgentOut =
    urgent === undefined
      ? {}
      : { urgentCount: urgent, urgentUnseen: typeof pending === 'number' ? 0 : (pending.unseen ?? 0) }
  const pendingOut = urgent
    ? { pendingCount, pendingLabel: fill(s.uaUrgent, { n: urgent }), ...urgentOut }
    : pendingPartial
      ? {
          pendingCount,
          pendingPartial: true,
          pendingLabel:
            pendingCount > 0 ? fill(s.uaPendingPartialSome, { n: pendingCount }) : s.uaPendingPartial,
        }
      : pendingCount > 0
        ? { pendingCount, pendingLabel: fill(s.uaPending, { n: pendingCount }), ...urgentOut }
        : { pendingCount: 0, ...urgentOut }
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

/**
 * Computes `{ schemaVersion: 1, updatedAt, lang, unattended }` read-only without loading the Runtime (`ADR-0094`).
 */
export async function runMenubarUnattendedFast(
  opts: {
    langFlag?: string
    env?: Record<string, string | undefined>
    now?: Date
    probeDesktop?: DesktopPresenceProbe
  } = {},
): Promise<MenubarUnattendedFastResult> {
  const env = opts.env ?? process.env
  const now = opts.now ?? new Date()
  const paths = resolvePaths(env)
  const [cfg, override, presence, pending] = await Promise.all([
    readUnattendedPolicyConfig(paths.configFile),
    readUnattendedOverride(paths.stateDir),
    (opts.probeDesktop ?? probeDesktopPresence)({ env, now, cacheMs: UI_PRESENCE_CACHE_MS }).catch(() => ({
      state: 'unknown' as const,
      reason: 'probe-failed' as const,
      source: 'none' as const,
      checkedAt: now.toISOString(),
    })),
    // WHY: ADR-0125 the Pending Summary carries the Panel's own numbers in one small file; the bounded scan is only for
    // before any listing wrote one.
    readPendingSummary(paths.stateDir).then(async (sum) =>
      sum
        ? { count: sum.open, urgent: sum.urgent, unseen: sum.unseen }
        : await countOpenPendingDecisions(paths.stateDir),
    ),
  ])
  const lang = menubarLang(cfg.panelLanguage, opts.langFlag ?? env.LANG)
  const session = env[UNATTENDED_ENV] === '1'
  const policy = unattendedState({
    schedule: cfg.schedule,
    override,
    now,
    session,
  })
  const effective = effectiveUnattended({
    policy,
    override,
    askWhileHere: cfg.askWhileHere,
    whenAway: cfg.whenAway,
    presence,
    session,
  })
  return {
    schemaVersion: 1,
    updatedAt: now.toISOString(),
    lang,
    unattended: menubarUnattended(
      { policy, whenAway: cfg.whenAway, presence, effective, pending },
      now,
      lang,
    ),
  }
}
