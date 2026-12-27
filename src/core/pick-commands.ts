// Pick Commands (spec §3.13, ADR-0035): a short command bound to a Family that starts the Account a Handoff would
// pick, or the Main Account when no Account of the Family has Quota data.
import { blocked, type HandoffPlan } from './handoff.ts'

/** The name offered for a built-in Family when its Aliases follow no pattern; pi gets none (`pi` is the Host). */
export const DEFAULT_PICK_NAMES: Readonly<Record<string, string>> = {
  claude: 'cc',
  codex: 'cx',
  grok: 'gk',
  agy: 'ag',
}

/**
 * The Pick Command name offered for a Family: the letters its numbered Aliases share (cc001, cc008 → cc), else the
 * built-in default. Never the Host's own command name, which would hide the Host from the shell.
 */
export function suggestPickName(
  family: string,
  bin: string,
  familyAliases: readonly string[],
): string | null {
  const prefixes = new Set(
    familyAliases.map((a) => /^([A-Za-z][A-Za-z_-]*?)-?\d+$/.exec(a)?.[1]).filter((p): p is string => !!p),
  )
  const fromAliases = prefixes.size === 1 ? [...prefixes][0]! : undefined
  // WHY: fall back to the built-in default when numbered aliases use the Host binary prefix (e.g. agy001 → ag, ADR-0091).
  const name = fromAliases && fromAliases !== bin ? fromAliases : DEFAULT_PICK_NAMES[family]
  return name && name !== bin ? name : null
}

/** What a Pick Command starts this time, or why it starts nothing. */
export type PickChoice =
  /**
   * `pressure`: the used percent of `window`, the window closest to its own Takeover Limit. `running`: the Live
   * Sessions of its login, Pick Records included, when any; `expiring`: its weekly room resets within 24 hours, which
   * is why it goes first (ADR-0083).
   */
  | {
      ref: string
      reason: 'most-room'
      pressure: number
      window: string
      running?: number
      expiring?: true
      modelSpent?: string
    }
  /**
   * A Last Resort (spec §3.13): every Account is past its Takeover Limits (`limit` for Short Windows, `longLimit` for
   * Long ones); this one is the furthest from them.
   */
  | { ref: string; reason: 'tight'; pressure: number; window: string; limit: number; longLimit: number }
  /** No Account of the Family has Quota data: the Main Account, or the Handoff pick when the main cannot start. */
  | { ref: string; reason: 'no-quota-data' }
  /** The Accounts with Quota data are full; this one has none yet. */
  | { ref: string; reason: 'others-full' }
  /** `signIn`: the Accounts to sign in, signed out or with an Expired Login (ADR-0071). */
  | {
      ref: null
      reason: 'none-usable'
      earliestReset?: { ref: string; at: string }
      signIn: string[]
      /** The model whose own Quota is what stops at least one Account; another model could start (ADR-0145). */
      model?: string
    }

/**
 * Turns a Handoff plan into the Account to start (ADR-0035). With some Quota data: the pick. Without any: the Main
 * Account (`mainRef`, a Subscription Account) when it can start, else the pick, which past the Takeover Limits is the
 * Account with the lowest Limit Use and no window used up (`tight`). Nothing usable (every window used up, signed out or API): nothing starts.
 */
export function choosePick(plan: HandoffPlan, mainRef: string | null): PickChoice {
  const startable = (ref: string) =>
    plan.accounts.some((e) => e.ref === ref && !blocked(e) && (e.state === 'ready' || e.state === 'unknown'))
  if (!plan.hasQuota && mainRef && startable(mainRef)) return { ref: mainRef, reason: 'no-quota-data' }
  if (plan.pick && plan.accounts.some((e) => e.ref === plan.pick && e.state !== 'api')) {
    const e = plan.accounts.find((x) => x.ref === plan.pick)!
    if (!plan.hasQuota) return { ref: plan.pick, reason: 'no-quota-data' }
    // The window that decided the pick: the one closest to its own limit (a weekly 87% before a 5-hour 43%).
    const w = e.window ?? { label: '', usedPercent: Math.round(e.pressure ?? 0) }
    if (plan.tight && e.pressure !== null)
      return {
        ref: plan.pick,
        reason: 'tight',
        pressure: w.usedPercent,
        window: w.label,
        limit: plan.tight.limit,
        longLimit: plan.tight.longLimit,
      }
    return e.state === 'ready' && e.pressure !== null
      ? {
          ref: plan.pick,
          reason: 'most-room',
          pressure: w.usedPercent,
          window: w.label,
          ...(e.liveSessions ? { running: e.liveSessions } : {}),
          ...(plan.reason === 'expiring' ? { expiring: true as const } : {}),
          ...(e.modelSpent ? { modelSpent: e.modelSpent } : {}),
        }
      : { ref: plan.pick, reason: 'others-full' }
  }
  return {
    ref: null,
    reason: 'none-usable',
    ...(plan.earliestReset ? { earliestReset: plan.earliestReset } : {}),
    ...modelFullOf(plan),
    signIn: plan.accounts
      .filter((e) => e.state === 'logged-out' || e.skip?.reason === 'login-expired')
      .map((e) => e.ref),
  }
}

/** The model whose own window stops an Account of the plan that another model could still use (ADR-0145). */
export function modelFullOf(plan: HandoffPlan): { model?: string } {
  const model = plan.accounts.find((e) => e.modelFull && !blocked(e))?.modelFull
  return model ? { model } : {}
}

/** The line a Pick Command prints before it starts the Host. */
export function pickLine(name: string, choice: Exclude<PickChoice, { ref: null }>, family: string): string {
  const used = (c: { window: string; pressure: number }) =>
    `${c.window ? `${c.window} ` : ''}${c.pressure}% used`
  if (choice.reason === 'tight')
    return `${name} → ${choice.ref} (every ${family} account is past its limit, ${choice.limit}% of a 5-hour window or ${choice.longLimit}% of a weekly one; this one has the most left, ${used(choice)})`
  if (choice.reason === 'most-room') {
    const note = choice.modelSpent ? `; its ${choice.modelSpent} quota is used up, so use another model` : ''
    if (choice.expiring)
      return `${name} → ${choice.ref} (${used(choice)}; its weekly or monthly quota resets within a day, so it goes first${note})`
    return choice.running
      ? `${name} → ${choice.ref} (${used(choice)}, ${choice.running} running, the most room per session${note})`
      : `${name} → ${choice.ref} (${used(choice)}, the most room${note})`
  }
  if (choice.reason === 'others-full')
    return `${name} → ${choice.ref} (no quota data for it yet; the accounts with data are full)`
  return `${name} → ${choice.ref} (no quota data yet; \`sideby quota\` shows why)`
}
