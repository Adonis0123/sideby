// Lightweight Menu Bar Unattended snapshot helper (ADR-0094): imports only paths and leaf Unattended modules so
// `sideby menubar snapshot --cached --unattended-only --json` skips Runtime, plugins, update checks and pruning.
import {
  type DesktopPresenceProbe,
  probeDesktopPresence,
  UI_PRESENCE_CACHE_MS,
} from '../core/desktop-presence.ts'
import { resolvePaths } from '../core/paths.ts'
import { countOpenPendingDecisions } from '../core/unattended-pending.ts'
import {
  effectiveUnattended,
  readUnattendedOverride,
  readUnattendedPolicyConfig,
  UNATTENDED_ENV,
  unattendedState,
} from '../core/unattended-state.ts'
import { type MenubarUnattended, menubarLang, menubarUnattended } from './snapshot.ts'
import type { MenubarLang } from './strings.ts'

export interface MenubarUnattendedFastResult {
  schemaVersion: 1
  updatedAt: string
  lang: MenubarLang
  unattended: MenubarUnattended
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
    countOpenPendingDecisions(paths.stateDir),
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
