// ADR-0153: "start a session" from Orca. One shape for every Family (which Account a new session would use, why, and
// the other Accounts with their room), and one way to start it in the Orca workspace the user is in.
import { stat } from 'node:fs/promises'
import type { Runtime } from '../runtime.ts'
import type { Account } from '../types.ts'
import { type AiTaskReason, openRunInTerminal } from './ask.ts'
import { orcaSurfaceOf } from './config.ts'
import { depsFor } from './desktop-app.ts'
import { disabledLaunchError, isAccountDisabled } from './disabled.ts'
import { UserError } from './errors.ts'
import type { HandoffEntry, HandoffPlan, PickRecord } from './handoff.ts'
import { shellQuote } from './leaf-util.ts'
import { accountLabels } from './live-sessions.ts'
import { launchBlankAgyInOrcaChat, resolveOrcaWorktree } from './orca-chat-launch.ts'
import { choosePick, type PickChoice } from './pick-commands.ts'
import { installedTerminals } from './terminal.ts'

/** ADR-0153. `low`: past its Takeover Limit with some room left; `full`: a window is used up; `api`: pay per use. */
export type StartState = 'ok' | 'low' | 'full' | 'unknown' | 'signed-out' | 'api'

export interface StartAccount {
  ref: string
  label: string
  state: StartState
  leftPercent?: number
  window?: string
  resetsAt?: string
  running?: number
  sharedWith?: string[]
  modelSpent?: string
  command?: string
}

export type StartWhy = Exclude<PickChoice, { ref: null }>['reason'] | 'expiring'

export interface StartFamily {
  family: string
  title: string
  opens: 'terminal' | 'chat'
  auto: { ref: string; label: string; why: StartWhy; resetsAt?: string } | null
  back?: { ref: string; label: string; at: string }
  accounts: StartAccount[]
  observedAt?: string
}

export interface StartChoices {
  families: StartFamily[]
}

const spent = (e: HandoffEntry): boolean => e.state === 'full' && !(e.pressure !== null && e.pressure < 100)

function stateOf(e: HandoffEntry): StartState {
  if (e.state === 'logged-out' || e.skip) return 'signed-out'
  if (e.state === 'api' || e.state === 'unknown') return e.state
  if (e.state === 'full') return spent(e) ? 'full' : 'low'
  return 'ok'
}

const whyOf = (c: Exclude<PickChoice, { ref: null }>): StartWhy =>
  c.reason === 'most-room' && c.expiring ? 'expiring' : c.reason

/** ADR-0153: folds a Handoff plan into the rows the picker shows, one per login, best first. Pure. */
export function startFamily(
  plan: HandoffPlan,
  o: {
    title: string
    opens: 'terminal' | 'chat'
    mainRef: string | null
    labels: ReadonlyMap<string, string>
    sameLogin: ReadonlyMap<string, readonly string[]>
    live?: ReadonlyMap<string, number>
  },
): StartFamily {
  const label = (ref: string) => o.labels.get(ref) ?? ref
  const choice = choosePick(plan, o.mainRef)
  const shown = new Set<string>()
  const accounts: StartAccount[] = []
  // WHY: the Account Auto starts stands for its login, so its row never names another one.
  const ranked = [...plan.accounts].sort(
    (a, b) => Number(b.ref === choice.ref) - Number(a.ref === choice.ref),
  )
  for (const e of ranked) {
    if (shown.has(e.ref)) continue
    // WHY: ADR-0164 once every window it was read with has reset, 100% left is a guess: the last reading may be months old.
    const guess = Boolean(e.observedAt && !e.windows?.length)
    const state = guess && stateOf(e) === 'ok' ? 'unknown' : stateOf(e)
    const peers = (o.sameLogin.get(e.ref) ?? []).filter((r) => plan.accounts.some((x) => x.ref === r))
    if (state !== 'signed-out') for (const r of peers) shown.add(r)
    const fullest = e.windows?.length
      ? e.windows.reduce((a, b) => (b.usedPercent > a.usedPercent ? b : a))
      : undefined
    // WHY: a used-up Account is back only once the last of its used-up windows has reset, which the plan knows.
    const resetsAt = (state === 'full' && e.resetsAt) || fullest?.resetsAt
    // WHY: the plan's load also counts picks that have not started yet (ADR-0083); the row says what is running.
    const running = [e.ref, ...(state === 'signed-out' ? [] : peers)].reduce(
      (n, r) => n + (o.live?.get(r) ?? 0),
      0,
    )
    accounts.push({
      ref: e.ref,
      label: label(e.ref),
      state,
      ...(e.pressure !== null && !guess ? { leftPercent: Math.max(0, Math.round(100 - e.pressure)) } : {}),
      ...(fullest ? { window: fullest.label } : {}),
      ...(resetsAt ? { resetsAt } : {}),
      ...(running ? { running } : {}),
      ...(state !== 'signed-out' && peers.length ? { sharedWith: peers.map(label) } : {}),
      ...(e.modelSpent ? { modelSpent: e.modelSpent } : {}),
      ...(state === 'signed-out' ? { command: e.skip?.command ?? `sideby login ${e.ref}` } : {}),
    })
  }
  const picked = plan.accounts.find((e) => e.ref === choice.ref)
  const guessed = Boolean(picked?.observedAt && !picked.windows?.length)
  // WHY: ADR-0164 one time stands for every row, so it is the oldest number shown, never the newest.
  const rows = new Set(accounts.filter((a) => a.leftPercent !== undefined).map((a) => a.ref))
  const observed = plan.accounts
    .flatMap((e) => (e.observedAt && rows.has(e.ref) && !e.skip ? [e.observedAt] : []))
    .sort()
  return {
    family: plan.family,
    title: o.title,
    opens: o.opens,
    auto:
      choice.ref === null
        ? null
        : {
            ref: choice.ref,
            label: label(choice.ref),
            why: guessed ? 'no-quota-data' : whyOf(choice),
            ...(picked?.expiring ? { resetsAt: picked.expiring.resetsAt } : {}),
          },
    ...(choice.ref === null && choice.earliestReset
      ? { back: { ...choice.earliestReset, label: label(choice.earliestReset.ref) } }
      : {}),
    accounts,
    ...(observed.length ? { observedAt: observed[0]! } : {}),
  }
}

const opensAs = (rt: Runtime, family: string): 'terminal' | 'chat' =>
  family === 'agy' ? orcaSurfaceOf(rt.config) : 'terminal'

/**
 * ADR-0166: Orca found `agy:main` signed out, which sideby cannot always tell: a new Chat is picked among the others that
 * can start. Undefined when nothing has to be passed over.
 */
async function passOverMain(rt: Runtime, own: readonly Account[]): Promise<string[] | undefined> {
  if (own.length < 2 || own[0]!.family !== 'agy' || opensAs(rt, 'agy') !== 'chat') return undefined
  const { orca, options } = await rt.orcaStatus()
  if (orca.chatAgySignedOut !== true || !own.some((a) => a.isMain)) return undefined
  const others = own.filter((a) => !a.isMain).map((a) => a.ref)
  const among = options.flatMap((o) =>
    o.ref && others.includes(o.ref) && o.state !== 'signed-out' ? o.ref : [],
  )
  return among.length ? among : undefined
}

const mainOf = (accounts: readonly Account[]) =>
  accounts.find((a) => a.isMain && a.kind !== 'api')?.ref ?? null

/**
 * Every Family with an Account that could start, from kept Quota answers only: asking the Hosts can take over ten
 * seconds with several Accounts, and this is read as a menu opens (ADR-0153). A Family sideby cannot rank is left out.
 */
export async function startChoices(rt: Runtime): Promise<StartChoices> {
  const all = await rt.accounts()
  const dis = rt.disabled()
  const labels = accountLabels(rt, all)
  const reading = rt.pickLoad(
    false,
    (counts) => ({ result: counts, candidates: [] }),
    () => null,
  )
  const ranked = Promise.all(
    [...rt.families.values()].map(async (f): Promise<StartFamily | null> => {
      const own = all.filter((a) => a.family === f.id && !isAccountDisabled(a, dis))
      if (!own.length || f.noHandoff || (!f.readQuota && !f.fetchQuota)) return null
      try {
        const among = await passOverMain(rt, own)
        const [plan, peers] = await Promise.all([
          rt.handoff(f.id, { fetch: 'never', picks: 'read', live: reading, ...(among ? { among } : {}) }),
          Promise.all(own.map(async (a) => [a.ref, await rt.sameLogin(a)] as const)),
        ])
        const main = among && mainOf(own)
        const shown = startFamily(plan, {
          title: f.title,
          opens: opensAs(rt, f.id),
          mainRef: mainOf(own),
          labels,
          sameLogin: new Map(peers),
          live: await reading,
        })
        if (main)
          shown.accounts.push({
            ref: main,
            label: labels.get(main) ?? main,
            state: 'signed-out',
            command: `sideby login ${main}`,
          })
        return shown
      } catch (err) {
        if (!(err instanceof UserError)) throw err
        const live = await reading
        // WHY: with a Family's subscriptions paused its API Accounts still start, only never as Auto.
        const api = own.filter((a) => a.kind === 'api')
        return api.length
          ? {
              family: f.id,
              title: f.title,
              opens: opensAs(rt, f.id),
              auto: null,
              accounts: api.map((a) => ({
                ref: a.ref,
                label: labels.get(a.ref) ?? a.ref,
                state: 'api',
                ...(live.get(a.ref) ? { running: live.get(a.ref)! } : {}),
              })),
            }
          : null
      }
    }),
  )
  const [families] = await Promise.all([ranked, reading])
  return { families: families.filter((f): f is StartFamily => f !== null) }
}

export type StartResult =
  | {
      ok: true
      account: string
      accountLabel: string
      family: string
      opened: 'terminal' | 'chat'
      why?: StartWhy
    }
  | { ok: false; reason: AiTaskReason | string; detail: string; command?: string }

async function workspaceFor(rt: Runtime, cwd: string, folder?: boolean): Promise<string | undefined> {
  const deps = depsFor(rt)
  // WHY: from WSL the terminal opener finds the worktree of this distribution itself.
  if (deps.platform !== 'darwin') return undefined
  if (folder) return `path:${cwd}`
  const orca = (await installedTerminals({ ...deps, home: rt.paths.home, env: rt.env })).find(
    (t) => t.id === 'orca',
  )
  if (!orca) return undefined
  const wt = await resolveOrcaWorktree(orca.executable ?? 'orca', deps.exec, {
    cwd,
    preferCwd: true,
    platform: deps.platform,
  })
  return !wt || wt.fallback ? `path:${cwd}` : wt.selector
}

/** ADR-0153: whether the kept Quota answers say this Account is used up, as its row in the menu does. No network. */
async function usedUp(rt: Runtime, account: Account): Promise<boolean> {
  const plan = await rt.handoff(account.family, { fetch: 'never' }).catch((err) => {
    // WHY: a Family sideby cannot rank has no row that says used up, and its Accounts still start.
    if (!(err instanceof UserError)) throw err
    return undefined
  })
  const e = plan?.accounts.find((x) => x.ref === account.ref)
  return e !== undefined && spent(e)
}

/**
 * ADR-0153: starts a new session in the Orca workspace that holds `cwd`: `target` is an Account, or a Family (or its Pick
 * Command) for Auto. The Account is fixed before anything opens and goes into the command, so the session starts in the
 * Account the answer names, whatever else starts at that moment. Antigravity CLI opens as a Chat unless the user chose
 * terminals (ADR-0098). `folder`: `cwd` is a folder workspace, also when a listed worktree holds it. Nothing opens once `signal` is aborted, nor in another workspace than the one asked for.
 */
export async function startInOrca(
  rt: Runtime,
  o: { target: string; cwd: string; folder?: boolean; signal?: AbortSignal },
): Promise<StartResult> {
  const info = await stat(o.cwd).catch(() => undefined)
  if (!info?.isDirectory())
    return {
      ok: false,
      reason: 'no-folder',
      detail: `The folder ${o.cwd} is not there; open a workspace in Orca and try again.`,
    }
  const all = await rt.accounts()
  const labels = accountLabels(rt, all)
  const label = (ref: string) => labels.get(ref) ?? ref
  const family = rt.families.has(o.target) ? o.target : rt.pickCommandFamily(o.target)
  const dis = rt.disabled()
  const named = family === undefined ? await rt.resolve(o.target) : undefined
  const surface = opensAs(rt, family ?? named!.family)
  let rec: PickRecord | undefined
  let started = false
  try {
    let account = named
    let why: StartWhy | undefined
    if (account) {
      if (isAccountDisabled(account, dis)) throw disabledLaunchError(account, dis)
      if (account.kind !== 'api' && (await rt.status(account)).login === 'logged-out')
        return {
          ok: false,
          reason: 'none-signed-in',
          detail: `${label(account.ref)} is signed out; sign it in first.`,
          command: `sideby login ${account.ref}`,
        }
      if (account.kind !== 'api' && (await usedUp(rt, account)))
        return {
          ok: false,
          reason: 'account-full',
          detail: `${label(account.ref)} has used up its quota; start another account, or use Auto.`,
          command: `sideby orca open ${account.family} --here --repo ${shellQuote(o.cwd)}`,
        }
    } else {
      const own = all.filter((a) => a.family === family && !isAccountDisabled(a, dis))
      const main = mainOf(own)
      const among = await passOverMain(rt, own)
      // WHY: the same kept answers the menu showed, so Auto starts what it said it would.
      const plan = await rt.handoff(family!, {
        fetch: 'never',
        ...(among ? { among } : {}),
        picks: (p) => choosePick(p, main).ref,
        recorded: (r) => {
          rec = r
        },
      })
      const choice = choosePick(plan, main)
      if (choice.ref === null)
        return {
          ok: false,
          reason: choice.earliestReset ? 'all-full' : 'none-signed-in',
          detail: choice.earliestReset
            ? `Every signed-in account has used up its quota; ${label(choice.earliestReset.ref)} is back first.`
            : 'No account can be used now; sign one in first.',
          ...(choice.signIn[0] ? { command: `sideby login ${choice.signIn[0]}` } : {}),
        }
      account = await rt.resolve(choice.ref)
      why = whyOf(choice)
    }
    const orcaWorktree = surface === 'chat' ? undefined : await workspaceFor(rt, o.cwd, o.folder)
    if (o.signal?.aborted)
      return { ok: false, reason: 'cancelled', detail: 'Cancelled before anything opened; try again.' }
    if (surface === 'chat') {
      const r = await launchBlankAgyInOrcaChat(rt, {
        account: account.ref,
        cwd: o.cwd,
        exact: true,
        ...(o.folder ? { folder: true } : {}),
        ...(o.signal ? { signal: o.signal } : {}),
      })
      if (!r.ok) return { ok: false, reason: r.reason, detail: r.detail }
      started = r.account === account.ref
      return {
        ok: true,
        account: r.account,
        accountLabel: r.accountLabel,
        family: account.family,
        opened: 'chat',
        ...(why && started ? { why } : {}),
      }
    }
    const r = await openRunInTerminal(rt, account.ref, {
      cwd: o.cwd,
      terminal: 'orca',
      orcaExact: { ...(o.signal ? { signal: o.signal } : {}), ...(o.folder ? { orcaFolder: true } : {}) },
      ...(orcaWorktree ? { orcaWorktree } : {}),
    })
    if (!r.opened) return { ok: false, reason: r.reason!, detail: r.detail!, command: r.command }
    started = true
    return {
      ok: true,
      account: account.ref,
      accountLabel: label(account.ref),
      family: account.family,
      opened: 'terminal',
      ...(why ? { why } : {}),
    }
  } finally {
    if (rec && !started) await rt.cancelPick(rec)
  }
}
