import { stat, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { fileURLToPath } from 'node:url'
import type { AdvisorGroup, AdvisorState } from '../core/advisor.ts'
import type { CliCommand } from '../core/cli-commands.ts'
import type { DisabledConfig, DisplayConfig } from '../core/config.ts'
import type { DoctorReport } from '../core/doctor.ts'
import { UserError } from '../core/errors.ts'
import type { HandoffRule } from '../core/handoff-rules.ts'
import type { HandoffIo } from '../core/handoff-run.ts'
import type { HandoffDecision } from '../core/handoff-select.ts'
import type { HandoffChange } from '../core/handoff-status.ts'
import type { HistoryQuery, HistoryResult } from '../core/history.ts'
import { ANSWER_IN_BRIEF_LANGUAGE, shellQuote } from '../core/leaf-util.ts'
import type { LimitResetPlan } from '../core/limit-reset.ts'
import type { LiveSession } from '../core/live-sessions.ts'
import type { LoginSnapshot } from '../core/login-check.ts'
import type { ModelChange } from '../core/model-choice.ts'
import { resolvePaths, tildify } from '../core/paths.ts'
import type { QuotaFetchMode } from '../core/quota-fetch.ts'
import type { RemoteControlGroup, RemoteControlState } from '../core/remote-control.ts'
import { sameLoginExtras } from '../core/same-login.ts'
import type { Shell, ShellInitWrite } from '../core/shell-init.ts'
import type { TuneApplyPlan } from '../core/tuning-apply.ts'
import type { AiTaskKind } from '../panel/page-logic.ts'
import type { Runtime } from '../runtime.ts'
import type { Account, Finding, QuotaResult, QuotaWindow } from '../types.ts'
import { type ParsedArgs, UsageError } from './args.ts'

// WHY: keep ANSI colors leaf-only so importing commands.ts never pulls format.ts, page-logic.ts, or network-portal.
const useColor = (): boolean => !process.env.NO_COLOR && Boolean(process.stdout.isTTY)
const paint = (code: number) => (s: string) => (useColor() ? `\x1b[${code}m${s}\x1b[0m` : s)
const c = {
  dim: paint(2),
  bold: paint(1),
  red: paint(31),
  green: paint(32),
  yellow: paint(33),
  cyan: paint(36),
}

// WHY: lazy-load runtime.ts on first use so commands that do not need Runtime skip 135+ transitive modules and typebox.
const createRuntime: typeof import('../runtime.ts').createRuntime = async (opts) =>
  (await import('../runtime.ts')).createRuntime(opts)

/** A change was shown and waits for `--yes` (AGENTS.md, Output contract). */
export const EXIT_PREVIEW = 10

export interface Io {
  out(s: string): void
  err(s: string): void
  /** The terminal Auto Handoff counts down on (spec §3.17); `process.stdin` when left out. */
  stdin?: HandoffIo['stdin']
}

/** Runs `fn` while a record under the state directory says a Host runs (also for `login`), so an Auto Update waits (spec §3.23). */
async function whileRunning<T>(rt: Runtime, fn: () => Promise<T>): Promise<T> {
  const { markRunning } = await import('../core/update.ts')
  const done = await markRunning(rt.paths)
  try {
    return await fn()
  } finally {
    await done().catch(() => {})
  }
}

/**
 * Runs the Account with Auto Handoff when it applies (spec §3.17), else the Host as usual. `opts.aiTask`: an AI Task's
 * Host, started without permission bypasses (ADR-0031); `sideby run` leaves it out.
 */
async function runAccount(
  rt: Runtime,
  ref: string,
  args: readonly string[],
  io: Io,
  opts: LaunchFlags & { aiTask?: boolean; replaceIfRemoved?: boolean } = {},
): Promise<number> {
  return whileRunning(rt, () => runAccountNow(rt, ref, args, io, opts))
}

/** sideby's own options on a Launch: `--ignore-network` (spec §3.35) and `--unattended` (§3.37). */
interface LaunchFlags {
  ignoreNetwork?: boolean
  unattended?: boolean
}

/**
 * Takes sideby's own `--unattended` (spec §3.37) out of the arguments `run` and `resume` pass to the Host, anywhere
 * before `--`: no Host has an option of that name.
 */
export function takeUnattended(args: readonly string[]): { args: string[]; unattended: boolean } {
  const end = args.indexOf('--')
  const head = end === -1 ? args : args.slice(0, end)
  if (!head.includes('--unattended')) return { args: [...args], unattended: false }
  return {
    args: [...head.filter((x) => x !== '--unattended'), ...(end === -1 ? [] : args.slice(end))],
    unattended: true,
  }
}

/** Both of sideby's own Launch options, as `run` and `resume` find them among the Host's arguments. */
function takeLaunchFlags(args: readonly string[]): { args: string[]; flags: LaunchFlags } {
  const net = takeIgnoreNetwork(args)
  const un = takeUnattended(net.args)
  return {
    args: un.args,
    flags: {
      ...(net.ignoreNetwork ? { ignoreNetwork: true } : {}),
      ...(un.unattended ? { unattended: true } : {}),
    },
  }
}

/**
 * Takes sideby's own `--ignore-network` (spec §3.35) out of the arguments `run` and `resume` pass to the Host,
 * anywhere before `--`: no Host has an option of that name.
 */
export function takeIgnoreNetwork(args: readonly string[]): { args: string[]; ignoreNetwork: boolean } {
  const end = args.indexOf('--')
  const head = end === -1 ? args : args.slice(0, end)
  if (!head.includes('--ignore-network')) return { args: [...args], ignoreNetwork: false }
  return {
    args: [...head.filter((x) => x !== '--ignore-network'), ...(end === -1 ? [] : args.slice(end))],
    ignoreNetwork: true,
  }
}

async function maybePassThroughOrcaAgyDiscovery(
  args: readonly string[],
  io: Io,
  env: NodeJS.ProcessEnv = process.env,
): Promise<number | null> {
  const { ORCA_STRUCTURED_VAR } = await import('../core/orca-chat.ts')
  if (env[ORCA_STRUCTURED_VAR] === '1') return null
  const { AGY_SKIP_VALUE_FLAGS, isAgyAcpLaunch } = await import('../families/agy/mod.ts')
  if (!isAgyAcpLaunch(args)) return null
  const { AGY_FORCE_FILE_TOKEN_VAR, isOrcaDiscoverySlotArgs } = await import('../families/agy/layout.ts')
  const { resolvePaths } = await import('../core/paths.ts')
  const home = resolvePaths(env).home
  if (!(await isOrcaDiscoverySlotArgs(args, AGY_SKIP_VALUE_FLAGS, home, env))) return null
  const [{ findRealAgyBin }, { runHost }, { agyFamily }] = await Promise.all([
    import('../core/orca-shim.ts'),
    import('../core/launch.ts'),
    import('../families/agy/index.ts'),
  ])
  const realAgy = await findRealAgyBin(env, home)
  if (!realAgy) {
    io.err('sideby: could not find real agy binary on PATH; check `agy --version` in your terminal')
    return 127
  }
  const { [AGY_FORCE_FILE_TOKEN_VAR]: _inherited, ...cleanEnv } = env
  return runHost({
    family: agyFamily,
    bin: realAgy,
    args: [...args],
    env: { ...cleanEnv, SIDEBY_AGY_SHIM_ACTIVE: '1' },
  })
}

async function runAccountNow(
  rt: Runtime,
  ref: string,
  args: readonly string[],
  io: Io,
  opts: LaunchFlags & { aiTask?: boolean; replaceIfRemoved?: boolean },
): Promise<number> {
  if (process.env.ORCA_STRUCTURED_SESSION === '1') {
    const { routeOrcaChat } = await import('../core/handoff-chat.ts')
    const moved = await routeOrcaChat(rt, args)
    if (moved) {
      const { aliasArgs } = await import('../core/config.ts')
      args = [...aliasArgs(rt.config.aliases?.[ref]), ...moved.args]
      ref = moved.ref
    }
  }
  const { runWithHandoff } = await import('../core/handoff-run.ts')
  const handed = await runWithHandoff(
    rt,
    ref,
    args,
    { err: (l) => io.err(c.dim(l)), stdin: io.stdin ?? process.stdin },
    opts,
  )
  if (handed !== null) return handed
  if (process.env.ORCA_STRUCTURED_SESSION !== '1' && args.includes('acp')) {
    const account = await rt.resolve(ref).catch(() => null)
    if (account?.family === 'agy') {
      const discoveryCode = await maybePassThroughOrcaAgyDiscovery(args, io)
      if (discoveryCode !== null) return discoveryCode
    }
  }
  const [prepared, { runHost }] = await Promise.all([
    rt.prepareLaunch(ref, args, 'run', opts),
    import('../core/launch.ts'),
  ])
  await rt.recordOrcaChatAccount(prepared.account, prepared.args, {
    ...(opts.replaceIfRemoved ? { replaceIfRemoved: true } : {}),
  })
  if (prepared.notice) io.err(c.cyan(prepared.notice))
  const code = await runHost(prepared)
  if ((io.stdin ?? process.stdin).isTTY) {
    const { handoffHint } = await import('../core/handoff-status.ts')
    const hint = await handoffHint(rt, ref)
    if (hint) io.err(c.dim(`sideby: ${hint}`))
  }
  return code
}

// The `_notice` main.ts works out before a `--json` command (spec §3.23); every JSON output of this run carries it.
let notice: object | null = null
export function setJsonNotice(n: object | null): void {
  notice = n
}
export const json = (io: Io, data: object) =>
  io.out(JSON.stringify({ schemaVersion: 1, ...data, ...(notice ? { _notice: notice } : {}) }, null, 2))

function stripFix(f: Finding): Omit<Finding, 'fix'> {
  const { fix: _fix, ...rest } = f
  return rest
}

export function serializeDoctor(r: DoctorReport) {
  return {
    status: r.status,
    accounts: r.accounts.map((a) => ({ ...a, findings: a.findings.map(stripFix) })),
    general: r.general.map(stripFix),
    fixes: r.fixes,
  }
}

/** Shows paths under HOME as `~/…` so output is short and safe to share. */
function tilde(text: string, home: string): string {
  return text.split(`${home}/`).join('~/')
}

/** Accounts in the Display Order the user gave them in the Panel (spec §3.25): Families first, then each one's, Pinned Accounts leading. */
async function displayOrdered(accounts: Account[], rt: Runtime): Promise<Account[]> {
  const { inDisplayOrder, withPinned } = await import('../panel/page-logic.ts')
  const d = rt.displayOrder()
  const ids = inDisplayOrder([...new Set(accounts.map((x) => x.family))], (id) => id, d.families)
  return ids.flatMap((id) =>
    withPinned(
      inDisplayOrder(
        accounts.filter((x) => x.family === id),
        (x) => x.name,
        d.accounts?.[id],
      ),
      d.pinned?.[id],
    ),
  )
}

/**
 * Groups the Display Order may name (spec §3.25): every Family, and every desktop app with windows of its own (Grok
 * Bot, `grok-bot`), each with the names it holds.
 */
async function orderGroups(rt: Runtime, accounts: Account[]): Promise<Map<string, string[]>> {
  const { listAppProfiles } = await import('../core/app-profiles.ts')
  const out = new Map<string, string[]>()
  for (const id of rt.families.keys())
    out.set(
      id,
      accounts.filter((a) => a.family === id).map((a) => a.name),
    )
  for (const p of await listAppProfiles(rt)) {
    const [id, name] = [p.ref.slice(0, p.ref.indexOf(':')), p.ref.slice(p.ref.indexOf(':') + 1)]
    out.set(id, [...(out.get(id) ?? []), name])
  }
  return out
}

/** Drop deleted accounts and unloaded Families only when saving a display change. */
function cleanDisplay(rt: Runtime, groups: Map<string, string[]>): DisplayConfig {
  const d = rt.displayOrder()
  const clean = (lists: Record<string, string[]> | undefined) =>
    Object.fromEntries(
      Object.entries(lists ?? {})
        .filter(([id]) => groups.has(id))
        .map(([id, names]) => [id, names.filter((name) => groups.get(id)?.includes(name))]),
    )
  return {
    families: d.families?.filter((id) => groups.has(id)),
    accounts: clean(d.accounts),
    pinned: clean(d.pinned),
    hiddenFamilies: d.hiddenFamilies?.filter((id) => groups.has(id)),
    hidden: clean(d.hidden),
  }
}

export async function cmdPin(a: ParsedArgs, io: Io, pin: boolean): Promise<number> {
  if (a.positionals.length !== 1 || a.rest.length)
    throw new UsageError('usage: sideby pin|unpin <account|short command> [--json]')
  const rt = await createRuntime()
  const account = await rt.resolve(a.positionals[0]!)
  const accounts = await rt.accounts()
  const d = cleanDisplay(rt, await orderGroups(rt, accounts))
  const peers = new Set([account.ref, ...(await rt.sameLogin(account))])
  const names = accounts.filter((x) => peers.has(x.ref)).map((x) => x.name)
  const pins = d.pinned?.[account.family] ?? []
  const already = names.some((name) => pins.includes(name))
  if (pin && !already) {
    const units = new Set<string>()
    for (const x of accounts.filter((x) => x.family === account.family && pins.includes(x.name))) {
      units.add([x.ref, ...(await rt.sameLogin(x))].sort().join('|'))
    }
    if (units.size >= 3)
      throw new UserError('At most 3 pinned logins per family; unpin one first with sideby unpin <account>.')
  }
  const next = pin
    ? [...pins, ...names.filter((name) => !pins.includes(name))]
    : pins.filter((name) => !names.includes(name))
  d.pinned = { ...d.pinned, [account.family]: next }
  const before = JSON.stringify(rt.displayOrder())
  const display = await rt.setDisplayOrder(d)
  const changed = before !== JSON.stringify(display)
  const message = pin
    ? already
      ? 'Already pinned.'
      : 'Pinned.'
    : already
      ? 'Unpinned.'
      : 'Account is not pinned; nothing to change.'
  if (a.flags.has('json')) json(io, { ref: account.ref, pinned: pin, changed, message, display })
  else io.out(`${account.ref}: ${message}`)
  return 0
}

/**
 * `sideby hide|unhide <family|account>` (spec §3.25): takes a Family, or an Account with the other directories of its
 * Same Login, out of the lists or puts it back. Display only.
 */
export async function cmdHide(a: ParsedArgs, io: Io, hide: boolean): Promise<number> {
  if (a.positionals.length !== 1 || a.rest.length)
    throw new UsageError('usage: sideby hide|unhide <family|account|short command> [--json]')
  const rt = await createRuntime()
  const target = a.positionals[0]!
  const accounts = await rt.accounts()
  const d = cleanDisplay(rt, await orderGroups(rt, accounts))
  let kind: 'family' | 'account'
  let ref: string
  let already: boolean
  if (rt.families.has(target)) {
    kind = 'family'
    ref = target
    const list = d.hiddenFamilies ?? []
    already = list.includes(target)
    d.hiddenFamilies = hide ? (already ? list : [...list, target]) : list.filter((id) => id !== target)
  } else {
    kind = 'account'
    const account = await rt.resolve(target)
    ref = account.ref
    const peers = new Set([account.ref, ...(await rt.sameLogin(account))])
    const names = accounts.filter((x) => peers.has(x.ref)).map((x) => x.name)
    const list = d.hidden?.[account.family] ?? []
    already = names.some((name) => list.includes(name))
    d.hidden = {
      ...d.hidden,
      [account.family]: hide
        ? [...list, ...names.filter((name) => !list.includes(name))]
        : list.filter((name) => !names.includes(name)),
    }
    if (!hide && !already && d.hiddenFamilies?.includes(account.family))
      throw new UserError(
        `All of ${account.family} is hidden, not just ${account.ref}; run sideby unhide ${account.family} to show the family again.`,
      )
  }
  const before = JSON.stringify(rt.displayOrder())
  const display = await rt.setDisplayOrder(d)
  const changed = before !== JSON.stringify(display)
  const message = hide
    ? already
      ? 'Already hidden.'
      : `Hidden from the Panel, the menu bar and sideby list; it can still be started. sideby unhide ${ref} shows it again.`
    : already
      ? 'Shown again.'
      : 'Not hidden; nothing to change.'
  if (a.flags.has('json')) json(io, { target: ref, kind, hidden: hide, changed, message, display })
  else io.out(`${ref}: ${message}`)
  return 0
}

/**
 * `sideby disable [<family|account|short command>] [--keep <accounts>] [--all] [--json]` and
 * `sideby enable <family|account|short command> [--json]` (ADR-0095): pause or resume quota checks,
 * picks, handoffs and launches while preserving history and configuration.
 */
export async function cmdDisable(a: ParsedArgs, io: Io, disable: boolean): Promise<number> {
  const rt = await createRuntime()
  const asJson = a.flags.has('json')
  const hasKeep = a.flags.has('keep')
  const allFlag = a.flags.has('all')
  if (a.rest.length)
    throw new UsageError(
      disable
        ? 'usage: sideby disable [<family|account|short command>] [--keep <accounts>] [--all] [--json]'
        : 'usage: sideby enable <family|account|short command> [--json]',
    )
  if (a.positionals.length === 0) {
    if (!disable || hasKeep || allFlag)
      throw new UsageError(
        disable
          ? 'usage: sideby disable [<family|account|short command>] [--keep <accounts>] [--all] [--json]'
          : 'usage: sideby enable <family|account|short command> [--json]',
      )
    const d = rt.disabled()
    if (asJson) {
      json(io, { config: d })
      return 0
    }
    const fams = d.families ?? []
    const accs = Object.entries(d.accounts ?? {}).filter(([, names]) => names.length > 0)
    if (!fams.length && !accs.length) {
      io.out('No families or accounts are disabled.')
      return 0
    }
    for (const fam of fams) {
      const kept = d.keep?.[fam] ?? []
      io.out(
        `${fam}: subscriptions disabled (API accounts stay active${kept.length ? `; keeping ${kept.map((n) => `${fam}:${n}`).join(', ')}` : ''})`,
      )
    }
    for (const [fam, names] of accs) {
      for (const name of names) io.out(`${fam}:${name}: disabled`)
    }
    io.out(c.dim('\nsideby enable <family|account> resumes one.'))
    return 0
  }
  if (a.positionals.length !== 1)
    throw new UsageError(
      disable
        ? 'usage: sideby disable [<family|account|short command>] [--keep <accounts>] [--all] [--json]'
        : 'usage: sideby enable <family|account|short command> [--json]',
    )
  const target = a.positionals[0]!
  const [accounts, { planDisabledChange }] = await Promise.all([rt.accounts(), import('../core/disabled.ts')])
  let plan!: ReturnType<typeof planDisabledChange>
  let buildPlan: (current: DisabledConfig | undefined) => ReturnType<typeof planDisabledChange>
  if (rt.families.has(target)) {
    if (!disable && (hasKeep || allFlag))
      throw new UsageError('usage: sideby enable <family|account|short command> [--json]')
    if (hasKeep && allFlag) throw new UsageError('choose --keep or --all, not both')
    let keepNames: string[] | undefined
    if (hasKeep) {
      const raw = a.flags.get('keep')
      const tokens =
        typeof raw === 'string'
          ? raw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : []
      if (!tokens.length) throw new UsageError('--keep needs one or more comma-separated accounts')
      keepNames = []
      for (const tok of tokens) {
        const byName = accounts.find((x) => x.family === target && x.name === tok)
        const acc = byName ?? (await rt.resolve(tok))
        if (acc.family !== target)
          throw new UsageError(`${tok} (${acc.ref}) belongs to ${acc.family}, not ${target}`)
        const peers = new Set([acc.ref, ...(await rt.sameLogin(acc))])
        for (const member of accounts) if (peers.has(member.ref)) keepNames.push(member.name)
      }
    }
    const apiNames = accounts.filter((x) => x.family === target && x.kind === 'api').map((x) => x.name)
    buildPlan = (current) =>
      planDisabledChange({
        current,
        kind: 'family',
        family: target,
        target,
        disable,
        apiNames,
        ...(keepNames !== undefined ? { keepNames } : {}),
        ...(allFlag ? { all: true } : {}),
      })
  } else {
    if (hasKeep || allFlag) throw new UsageError('--keep and --all apply to a family, not a single account')
    const account = await rt.resolve(target)
    const peers = new Set([account.ref, ...(await rt.sameLogin(account))])
    const names = accounts.filter((x) => peers.has(x.ref)).map((x) => x.name)
    buildPlan = (current) =>
      planDisabledChange({
        current,
        kind: 'account',
        family: account.family,
        target: account.ref,
        disable,
        accountKind: account.kind,
        names,
      })
  }
  const saved = await rt.setDisabled((current) => {
    plan = buildPlan(current)
    return plan.next
  })
  const message = disable
    ? plan.already && !plan.changed
      ? 'Already disabled.'
      : plan.kind === 'family'
        ? `Paused subscription quota, picks, handoffs and launches (API accounts stay active${plan.kept.length ? `; keeping ${plan.kept.map((n) => `${target}:${n}`).join(', ')}` : ''}); history stays searchable. sideby enable ${plan.target} resumes it.`
        : `Paused quota, picks, handoffs and launches; history stays searchable. sideby enable ${plan.target} resumes it.`
    : plan.already && !plan.changed
      ? 'Already enabled.'
      : 'Enabled again.'
  if (asJson) {
    json(io, {
      target: plan.target,
      kind: plan.kind,
      disabled: disable,
      changed: plan.changed,
      kept: plan.kept,
      message,
      config: saved,
    })
  } else {
    io.out(`${plan.target}: ${message}`)
  }
  return 0
}

export async function cmdRemove(a: ParsedArgs, io: Io): Promise<number> {
  if (a.positionals.length !== 1 || a.rest.length)
    throw new UsageError('usage: sideby remove <account|short command> [--yes] [--json]')
  const target = a.positionals[0]!
  const rt = await createRuntime()
  const yes = a.flags.has('yes')
  const asJson = a.flags.has('json')
  if (!yes) {
    const plan = await rt.removeAccountPlan(target)
    if (plan.blocked) throw new UserError(plan.blocked.message, { code: plan.blocked.code })
    if (asJson) {
      json(io, {
        ref: plan.ref,
        family: plan.family,
        name: plan.name,
        dir: plan.dir,
        ...(plan.appData ? { appData: plan.appData } : {}),
        aliases: plan.aliases,
        sameLogin: plan.sameLogin,
        configCleanup: plan.configCleanup,
        removed: false,
        next: `sideby remove ${plan.ref} --yes`,
      })
      return EXIT_PREVIEW
    }
    const lines = [
      `Plan to remove ${plan.ref} (moves to trash, never permanently deleted):`,
      `  Account folder: ${plan.dir}`,
    ]
    if (plan.appData) lines.push(`  Desktop app data: ${plan.appData}`)
    if (plan.configCleanup.length) lines.push(`  Config cleanup: ${plan.configCleanup.join(', ')}`)
    if (plan.sameLogin.length)
      lines.push(`  Same login kept: ${plan.sameLogin.join(', ')} (only ${plan.ref} will be moved)`)
    lines.push('', `Run \`sideby remove ${plan.ref} --yes\` to move it to the trash.`)
    io.out(lines.join('\n'))
    return EXIT_PREVIEW
  }
  const result = await rt.removeAccount(target)
  if (asJson) {
    json(io, {
      ...result,
      removed: true,
    })
    return 0
  }
  const lines = [`Moved ${result.ref} (${result.dir}) to ${result.trashedTo}.`]
  if (result.appDataTrashedTo) lines.push(`Moved desktop app data to ${result.appDataTrashedTo}.`)
  if (result.removedAliases.length) lines.push(`Removed short commands: ${result.removedAliases.join(', ')}.`)
  if (result.sameLoginKept.length) lines.push(`Kept same-login accounts: ${result.sameLoginKept.join(', ')}.`)
  io.out(lines.join('\n'))
  return 0
}

/** `sideby merge` (spec §3.66, ADR-0144): preview first (exit 10), `--yes` folds the folder into the Main Account. */
export async function cmdMerge(a: ParsedArgs, io: Io): Promise<number> {
  if (a.positionals.length !== 1 || a.rest.length)
    throw new UsageError('usage: sideby merge <account|short command> [--yes] [--json]')
  const target = a.positionals[0]!
  const rt = await createRuntime()
  const home = rt.paths.home
  const asJson = a.flags.has('json')
  const also = (r: { ask: boolean; pinned: boolean; handoff: boolean; crossOrganization: boolean }) =>
    [
      r.ask ? 'the account used by AI Tasks' : '',
      r.pinned ? 'its pin at the top' : '',
      r.handoff ? 'its place in the handoff order' : '',
      r.crossOrganization ? 'its permission to take over from another organization' : '',
    ]
      .filter(Boolean)
      .join(', ')
  const cleaned = (entry: string) => {
    if (entry === 'display') return 'its settings in the account list'
    if (entry === 'quota cache') return 'its saved quota numbers'
    return entry.startsWith('accounts.') ? `its own start options (${entry})` : entry
  }
  if (!a.flags.has('yes')) {
    const plan = await rt.mergeAccountPlan(target)
    if (plan.blocked) throw new UserError(plan.blocked.message, { code: plan.blocked.code })
    const { blocked: _none, ...rest } = plan
    if (asJson) {
      json(io, { action: 'merge', merged: false, ...rest, next: `sideby merge ${plan.ref} --yes` })
      return EXIT_PREVIEW
    }
    const n = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
    const moves = [
      `${n(plan.sessions, 'session')} in ${n(plan.projects, 'project')}`,
      plan.memory.files ? `memory of ${n(plan.memory.projects, 'project')}` : '',
      plan.otherFiles ? `${n(plan.otherFiles, 'other session file')}` : '',
    ].filter(Boolean)
    const lines = [
      `Plan to merge ${plan.ref} into ${plan.into} (the same login, so one folder is enough):`,
      `  Brought into ${plan.into}: ${moves.join(', ')}`,
    ]
    if (plan.repoint.aliases.length)
      lines.push(`  Short commands that will start ${plan.into}: ${plan.repoint.aliases.join(', ')}`)
    if (also(plan.repoint)) lines.push(`  Also switched to ${plan.into}: ${also(plan.repoint)}`)
    lines.push(
      `  Then ${tildify(plan.dir, home)} goes to the trash whole, with its saved sign-in (and MCP servers added only there), its input history and its links to shared settings (the settings themselves stay)`,
    )
    if (plan.ownSettings)
      lines.push(
        `  Not brought over: its own ${plan.ownSettings.join(', ')}. Afterwards only the trash has ${plan.ownSettings.length === 1 ? 'it' : 'them'}; copy what you still need first`,
      )
    if (plan.appData) lines.push(`  Desktop app data, to the trash too: ${tildify(plan.appData, home)}`)
    if (plan.configCleanup.length)
      lines.push(`  Cleaned up in sideby: ${plan.configCleanup.map(cleaned).join(', ')}`)
    lines.push(
      '',
      `Nothing in ${plan.into} is replaced: where both folders have a file of the same name with different content, ${plan.into} keeps its own and the other one is kept next to it. Nothing is deleted.`,
      `There is no automatic undo, but the folder stays complete in the trash: put it back and you have it as it was. What ${plan.into} got and the changed settings stay as they are.`,
      `Run \`sideby merge ${plan.ref} --yes\` to do it.`,
    )
    io.out(lines.join('\n'))
    return EXIT_PREVIEW
  }
  const r = await rt.mergeAccount(target)
  if (asJson) {
    json(io, { action: 'merge', merged: true, ...r })
    return 0
  }
  const lines = [
    r.resumed
      ? `Finished merging ${r.ref} into ${r.into}: an earlier try had stopped partway, and its sessions and memory are in ${r.into} now.`
      : `Merged ${r.ref} into ${r.into}: ${r.sessions} session${r.sessions === 1 ? '' : 's'} of its own now there${r.sessionsThere ? ` (${r.sessionsThere} more already ${r.sessionsThere === 1 ? 'was' : 'were'})` : ''}${r.memory.files ? `, memory of ${r.memory.projects} project${r.memory.projects === 1 ? '' : 's'}` : ''}.`,
  ]
  if (r.renamed.length)
    lines.push(
      `${r.renamed.length === 1 ? '1 file had' : `${r.renamed.length} files had`} the same name as a file in ${r.into}, with different content. ${r.into} kept its own (the one that opens when you resume a session); the other ${r.renamed.length === 1 ? 'copy is' : 'copies are'} saved at: ${r.renamed
        .slice(0, 3)
        .map((x) => x.to)
        .join(', ')}${r.renamed.length > 3 ? ', …' : ''}.`,
    )
  if (r.repointed.aliases.length)
    lines.push(`Short commands now start ${r.into}: ${r.repointed.aliases.join(', ')}.`)
  if (also(r.repointed)) lines.push(`Also switched to ${r.into}: ${also(r.repointed)}.`)
  lines.push(`Moved ${tildify(r.dir, home)} to ${tildify(r.trashedTo, home)}.`)
  const left = r.notCleaned?.filter((x) => x !== 'record').map(cleaned) ?? []
  if (left.length)
    lines.push(
      `Not cleaned up in sideby: ${left.join(', ')}. This changes nothing for ${r.into}; it only matters if you use the name ${r.ref} again.`,
    )
  if (r.ownSettings)
    lines.push(
      `Not brought over, so only the trash has: ${r.ownSettings.join(', ')}. Copy what you still need from there before you empty it.`,
    )
  if (r.appDataTrashedTo) lines.push(`Moved desktop app data to ${tildify(r.appDataTrashedTo, home)}.`)
  lines.push(
    r.notCleaned?.includes('record')
      ? `The record of this merge could not be finished, so ${tildify(r.record, home)} may leave out part of what was done; keep this answer if you may want to look it up. The merge itself is complete.`
      : `What ${r.into} got and what was changed is listed in ${tildify(r.record, home)}.`,
    `The folder in the trash is complete, so putting it back restores it as it was; ${r.into} keeps what it got, and the short commands keep starting ${r.into}. Files that are in both places are one file on disk: emptying the trash leaves them in ${r.into}, overwriting files in the trash changes both.`,
  )
  io.out(lines.join('\n'))
  printShellInitWrites(io, r.shellInitFiles ?? [], home)
  return 0
}

export async function cmdOrder(a: ParsedArgs, io: Io): Promise<number> {
  const reset = a.flags.has('reset')
  const families = a.flags.has('families')
  if (
    a.rest.length ||
    (reset && (families || a.positionals.length)) ||
    (families && !a.positionals.length) ||
    (!reset && !families && a.positionals.length === 1)
  )
    throw new UsageError('usage: sideby order [--json] | <family> <name>... | --families <id>... | --reset')
  const rt = await createRuntime()
  const accounts = await rt.accounts()
  if (reset || families || a.positionals.length) {
    const groups = await orderGroups(rt, accounts)
    let d = cleanDisplay(rt, groups)
    if (reset) d = { pinned: d.pinned, hiddenFamilies: d.hiddenFamilies, hidden: d.hidden }
    else {
      const [id, ...names] = a.positionals
      const requested = families ? a.positionals : names
      const unknown = families
        ? requested.filter((x) => !groups.has(x))
        : !groups.has(id!)
          ? [id!]
          : names.filter((name) => !groups.get(id!)?.includes(name))
      if (unknown.length)
        throw new UserError(
          `Unknown ${families || !groups.has(id!) ? 'families' : 'account names'}: ${unknown.join(', ')}; run sideby families or sideby list to choose existing names.`,
        )
      if (new Set(requested).size !== requested.length)
        throw new UsageError('Names must not repeat; list each name once.')
      if (families) d.families = requested
      else d.accounts = { ...d.accounts, [id!]: names }
    }
    await rt.setDisplayOrder(d)
  }
  const display = rt.displayOrder()
  const [ordered, groups, { hiddenIn, inDisplayOrder }] = await Promise.all([
    displayOrdered(accounts, rt),
    orderGroups(rt, accounts),
    import('../panel/page-logic.ts'),
  ])
  const rows = inDisplayOrder([...groups.keys()], (id) => id, display.families).map((family) => ({
    family,
    hidden: display.hiddenFamilies?.includes(family) ?? false,
    accounts: rt.families.has(family)
      ? ordered
          .filter((x) => x.family === family)
          .map((x) => ({
            name: x.name,
            ref: x.ref,
            pinned: display.pinned?.[family]?.includes(x.name) ?? false,
            hidden: hiddenIn(x, display),
          }))
      : inDisplayOrder(groups.get(family) ?? [], (n) => n, display.accounts?.[family]).map((name) => ({
          name,
          ref: `${family}:${name}`,
          pinned: false,
          hidden: hiddenIn({ family, name }, display),
        })),
  }))
  if (a.flags.has('json')) json(io, { display, families: rows })
  else
    for (const row of rows)
      io.out(
        `${row.family}${row.hidden ? ' (hidden)' : ''}: ${row.accounts.map((x) => `${x.name}${x.pinned ? ' (pinned)' : ''}${x.hidden && !row.hidden ? ' (hidden)' : ''}`).join(', ') || '(no accounts)'}`,
      )
  return 0
}

function onOff(value: string | boolean | undefined, usage: string): boolean {
  if (value !== 'on' && value !== 'off') throw new UsageError(usage)
  return value === 'on'
}

export async function cmdList(a: ParsedArgs, io: Io): Promise<number> {
  const [rt, { withDesktopApps }, { listAppProfiles }, { hiddenIn, inDisplayOrder, pinnedIn }] =
    await Promise.all([
      createRuntime(),
      import('../core/desktop-app.ts'),
      import('../core/app-profiles.ts'),
      import('../panel/page-logic.ts'),
    ])
  const d = rt.displayOrder()
  const accounts = await displayOrdered(await rt.accounts(), rt)
  // WHY: run familyInfo concurrently with status, desktopStatuses, and listAppProfiles so which() and ps coalesce.
  const [statuses, appProfiles, rawFamilies] = await Promise.all([
    withDesktopApps(rt, accounts, Promise.all(accounts.map((x) => rt.status(x)))).then((list) =>
      list.map((s) => {
        const marked = pinnedIn(s, d.pinned?.[s.family] ?? []) ? { ...s, pinned: true as const } : s
        return hiddenIn(s, d) ? { ...marked, hidden: true as const } : marked
      }),
    ),
    // Desktop app windows in the Display Order too (spec §3.25), the main window first by default.
    listAppProfiles(rt).then((list) => {
      const appOf = (ref: string) => ref.slice(0, ref.indexOf(':'))
      const nameOf = (ref: string) => ref.slice(ref.indexOf(':') + 1)
      const apps = inDisplayOrder([...new Set(list.map((p) => appOf(p.ref)))], (id) => id, d.families)
      return apps.flatMap((app) =>
        inDisplayOrder(
          list.filter((p) => appOf(p.ref) === app),
          (p) => nameOf(p.ref),
          d.accounts?.[app],
        ),
      )
    }),
    rt.familyInfo(),
  ])
  const hasDesktop = statuses.some((s) => s.desktopApp)
  const families = inDisplayOrder(rawFamilies, (f) => f.id, d.families).map((f) =>
    d.hiddenFamilies?.includes(f.id) ? { ...f, hidden: true as const } : f,
  )
  if (a.flags.has('json')) {
    json(io, { families, accounts: statuses, appProfiles, pluginErrors: [...rt.pluginErrors] })
    return 0
  }
  const [{ installHint }, { table }] = await Promise.all([import('../core/launch.ts'), import('./format.ts')])
  const home = rt.paths.home
  // Hidden and Disabled Accounts stay out of the text unless --all asks for them; --json above has them all.
  const all = a.flags.has('all')
  const shown = all ? statuses : statuses.filter((s) => !s.hidden && !s.disabled)
  const hiddenCount = statuses.filter((s) => s.hidden && !s.disabled).length
  const disabledCount = statuses.filter((s) => s.disabled).length
  const hiddenLine = c.dim(
    `\n${hiddenCount} hidden; sideby list --all shows them, sideby unhide <family|account> puts one back.`,
  )
  const disabledLine = c.dim(
    `\n${disabledCount} disabled; sideby list --all shows them, sideby enable <family|account> resumes one.`,
  )
  if (statuses.length && !shown.length) {
    io.out(
      disabledCount && !hiddenCount
        ? `All ${statuses.length} accounts are disabled.`
        : disabledCount
          ? `All ${statuses.length} accounts are hidden or disabled.`
          : `All ${statuses.length} accounts are hidden.`,
    )
    if (hiddenCount) io.out(hiddenLine)
    if (disabledCount) io.out(disabledLine)
  } else if (statuses.length === 0) {
    io.out('No accounts found yet.')
    const installed = families.filter((f) => f.installed)
    if (installed.length === 0)
      io.out(`Install a host first:\n${families.map((f) => `  ${f.title}: ${installHint(f)}`).join('\n')}`)
    else io.out(`Run ${installed.map((f) => f.bin).join(' or ')} once, then \`sideby new <family> <name>\`.`)
  } else {
    // `= main`: the other Accounts of its Same Login, which share its Quota (spec §3.21).
    const brokenOf = (id: string) => families.find((f) => f.id === id)?.brokenBin
    const sameMark = (refs: readonly string[] | undefined) =>
      refs?.length ? ` ${c.dim(`= ${refs.map((r) => r.slice(r.indexOf(':') + 1)).join(', ')}`)}` : ''
    const rows = shown.map((s) => [
      `${c.bold(s.ref)}${sameMark(s.sameLogin)}${s.hidden ? ` ${c.dim('(hidden)')}` : ''}${s.disabled ? ` ${c.dim('(disabled)')}` : ''}`,
      s.isMain ? 'main' : s.kind === 'api' ? c.cyan('api') : 'sub',
      s.loginProblem?.kind === 'expired'
        ? c.yellow('expired')
        : s.login === 'logged-in'
          ? c.green('✓')
          : s.login === 'not-needed'
            ? c.dim('key')
            : s.login === 'logged-out'
              ? c.yellow('login needed')
              : c.dim('?'),
      s.identity?.email ?? c.dim('—'),
      s.model ?? c.dim('—'),
      s.hostInstalled
        ? tildify(s.dir, home)
        : `${tildify(s.dir, home)} ${c.yellow(brokenOf(s.family) ? '(host install broken)' : '(host not installed)')}`,
      ...(hasDesktop ? [s.desktopApp?.running ? c.green('open') : c.dim('—')] : []),
    ])
    io.out(
      table(rows, ['ACCOUNT', 'TYPE', 'LOGIN', 'EMAIL', 'MODEL', 'DIR', ...(hasDesktop ? ['DESKTOP'] : [])]),
    )
    // One line per Host that cannot run, with what to do: the rows only say which accounts it affects.
    for (const f of families.filter((x) => !x.installed && shown.some((s) => s.family === x.id)))
      io.out(
        c.yellow(
          f.brokenBin
            ? `\n${f.title}'s install is broken (${tildify(f.brokenBin, home)} cannot run, often after an interrupted upgrade); reinstall it: ${installHint(f)}`
            : `\n${f.title} is not installed; install it: ${installHint(f)}`,
        ),
      )
    const extras = sameLoginExtras(shown)
    if (shown.some((s) => s.sameLogin?.length))
      io.out(c.dim('\n= <account>: signed in as the same login as that account, so they share one quota.'))
    if (extras.length) {
      // ADR-0144: a Claude folder of the Main Account's login can be folded into it; any other duplicate only removed.
      const merges = extras.filter((ref) =>
        shown.some((s) => s.ref === ref && s.family === 'claude' && s.sameLogin?.includes('claude:main')),
      )
      const one = extras.length > 1 ? '<account>' : extras[0]
      const merge = `fold ${merges.length > 1 ? 'one' : 'it'} into the main account with \`sideby merge ${merges.length > 1 ? '<account>' : merges[0]}\` (its sessions and memory move, the folder goes to the trash)`
      const remove = `remove it with \`sideby remove ${one}\``
      let or = remove
      if (merges.length === extras.length) or = merge
      else if (merges.length) or = `${merge.replace(/^fold (one|it)/, 'fold a Claude one')}, or ${remove}`
      io.out(
        c.yellow(
          `${extras.join(', ')} ${extras.length > 1 ? 'add' : 'adds'} no quota of ${extras.length > 1 ? 'their' : 'its'} own. To get more quota, sign ${extras.length > 1 ? 'one' : 'it'} in to another login with \`sideby login ${one}\` (sign out of the website in the browser first, or open the sign-in link in a private window); or ${or}.`,
        ),
      )
    }
    // An Expired Login (ADR-0071): the login file is there, but the Host said it no longer works.
    for (const s of shown.filter((x) => x.loginProblem?.kind === 'expired'))
      io.out(
        c.yellow(
          extras.includes(s.ref)
            ? `\n${s.ref}: sign-in expired; it was the same login as ${s.sameLogin!.join(', ')}, so signing back in with the same login adds no quota (see above)`
            : `\n${s.ref}: sign-in expired; sign in again with \`sideby login ${s.ref}\``,
        ),
      )
    if (hiddenCount) io.out(hiddenLine)
    if (disabledCount) io.out(disabledLine)
    io.out(c.dim('\nsideby run <account>  ·  sideby new <family> <name>  ·  sideby quota  ·  sideby ui'))
  }
  // App Profiles (ADR-0019): windows of an app that signs in apart from the Accounts above. Not on the first screen
  // of someone without Accounts yet, where they would only distract from installing a Host; --json keeps them.
  for (const app of statuses.length ? new Set(appProfiles.map((p) => p.app)) : []) {
    const list = appProfiles.filter((p) => p.app === app)
    io.out(`\n${c.bold(app)} ${c.dim('(signs in on its own, not with the accounts above)')}`)
    io.out(
      table(
        list.map((p) => [
          c.bold(p.ref),
          p.running ? c.green('open') : c.dim('—'),
          p.signedIn === true
            ? c.green('signed in')
            : p.signedIn === false
              ? c.yellow('not signed in')
              : c.dim('?'),
          p.appData ? tildify(p.appData, home) : c.dim('default'),
        ]),
        ['WINDOW', 'STATE', 'SIGN-IN', 'DATA'],
      ),
    )
    if (!list[0]?.installed) io.out(c.yellow(`${app} is not installed; these windows open again once it is`))
    const id = list[0]?.ref.slice(0, list[0].ref.indexOf(':'))
    io.out(c.dim(`sideby desktop ${id}:<name> opens one (a new name makes a new window)`))
  }
  for (const s of shown) for (const p of s.problems ?? []) io.err(c.yellow(`${s.ref}: ${p}`))
  for (const e of rt.pluginErrors) io.err(c.yellow(`plugin ${e.where}: ${e.message}`))
  for (const note of await unknownConfigNotes(rt.paths.configFile)) io.err(c.yellow(`sideby: ${note}`))
  return 0
}

/**
 * One line per config key this sideby does not know (ADR-0080), for the commands a person reads: `sideby list` and
 * `sideby doctor`. Never from hooks or `--json` output on stdout.
 */
async function unknownConfigNotes(file: string): Promise<string[]> {
  const { readConfig, unknownConfigKeyNote } = await import('../core/config.ts')
  const read = await readConfig(file).catch(() => null)
  if (!read?.unknownKeys.length) return []
  const { packageVersion } = await import('../core/version.ts')
  return read.unknownKeys.map((k) => unknownConfigKeyNote(k, packageVersion()))
}

export interface NewSuggestion {
  name: string
  alias?: string
  /** Why the alias the pattern suggests was left out (taken, reserved); the Account is created without it. */
  aliasProblem?: string
  /** No short command was suggested, and how to get one (an API Account without `--vendor`, or no prefix to use). */
  aliasHint?: string
}

/**
 * `new --next` and `new --vendor`: the name (the next one of the Family with `--next`), and a short command from the
 * same helpers the Panel uses (spec §3.16). A Subscription Account follows the pattern of the Family's aliases
 * (`cc008`); an API Account is named after its Vendor (`cc-ds`) and never gets a numbered one.
 */
async function suggestNew(
  rt: Runtime,
  family: string,
  opts: { name?: string; alias?: string; api: boolean; vendor?: string },
): Promise<NewSuggestion> {
  if (!(await rt.familyInfo()).some((f) => f.id === family)) {
    const { UnknownFamilyError } = await import('../runtime.ts')
    throw new UnknownFamilyError(`unknown family "${family}"; run \`sideby families\` to see them`)
  }
  const [all, { aliasesByAccount }, { aliasRefs }, { suggestAlias, suggestName, vendorAlias }] =
    await Promise.all([
      rt.accounts(),
      import('../core/accounts.ts'),
      import('../core/config.ts'),
      import('../panel/page-logic.ts'),
    ])
  const mine = all.filter((x) => x.family === family)
  const name = opts.name ?? suggestName(mine.map((x) => x.name))
  if (opts.alias !== undefined) return { name }
  const byRef = aliasesByAccount(aliasRefs(rt.config.aliases), all)
  const logic = mine.map((x) => ({
    family: x.family,
    name: x.name,
    ref: x.ref,
    aliases: byRef.get(x.ref) ?? [],
  }))
  const ref = `${family}:${name}`
  if (opts.api && opts.vendor === undefined) {
    const example = vendorAlias(logic, family, '<slug>')
    return example
      ? {
          name,
          aliasHint: `API accounts get a short command named after their vendor: add \`--vendor <slug>\` for ${example}, or run \`sideby alias add ${example} ${ref}\` later`,
        }
      : { name }
  }
  const offer = opts.api ? vendorAlias(logic, family, opts.vendor ?? '') : suggestAlias(logic, family, name)
  if (!offer)
    return opts.api
      ? {
          name,
          aliasHint: `your ${family} short commands show no prefix to put before ${opts.vendor}: add one with \`sideby alias add <short> ${ref}\``,
        }
      : { name }
  const problem = rt.aliasProblem(offer, ref)
  return problem ? { name, aliasProblem: `${offer}: ${problem}` } : { name, alias: offer }
}

export async function cmdNew(a: ParsedArgs, io: Io): Promise<number> {
  const [family, given] = a.positionals
  const next = a.flags.has('next')
  if (!family || (next ? given !== undefined : !given) || a.positionals.length > 2)
    throw new UsageError(
      next
        ? 'usage: sideby new <family> --next [--api [--vendor <slug>]] [--alias <short-command>]; --next picks the name, so leave it out'
        : 'usage: sideby new <family> <name> [--api [--vendor <slug>]] [--alias <short-command>], or `--next` instead of <name>',
    )
  const givenAlias = a.flags.get('alias')
  const givenVendor = a.flags.get('vendor')
  const vendor = typeof givenVendor === 'string' ? givenVendor.trim() : undefined
  if (vendor !== undefined && !a.flags.has('api'))
    throw new UsageError(
      '--vendor names the vendor an API account calls; add --api (usage: sideby new <family> --next --api --vendor <slug>)',
    )
  if (vendor === '') throw new UsageError('--vendor needs a short name for the vendor, such as ds (DeepSeek)')
  const rt = await createRuntime()
  const suggestion =
    next || vendor !== undefined
      ? await suggestNew(rt, family, {
          ...(next ? {} : { name: given }),
          ...(typeof givenAlias === 'string' ? { alias: givenAlias } : {}),
          api: a.flags.has('api'),
          ...(vendor !== undefined ? { vendor } : {}),
        })
      : undefined
  const name = suggestion?.name ?? given!
  const alias = typeof givenAlias === 'string' ? givenAlias : suggestion?.alias
  const res = await rt.createAccount(family, name, {
    api: a.flags.has('api'),
    ...(alias !== undefined ? { alias } : {}),
  })
  const pickOffer = await pickOfferAfterNew(rt, res.account)
  if (a.flags.has('json')) {
    json(io, {
      ...res,
      ...(suggestion ? { suggestion } : {}),
      ...(pickOffer ? { pickCommandOffer: pickOffer } : {}),
    })
    return res.ok ? 0 : 1
  }
  if (suggestion?.aliasProblem)
    io.out(`${c.yellow('!')} no short command: the pattern suggests ${suggestion.aliasProblem}`)
  const home = rt.paths.home
  const where = tildify(res.account.dir, home)
  if (res.ok) io.out(`${c.green('✓')} created ${c.bold(res.account.ref)} at ${where}`)
  else io.out(`${c.yellow('!')} created ${c.bold(res.account.ref)} at ${where} with problems; see below`)
  // Items the main account does not have are normal for a new setup: one line, not one per item, so a beginner does
  // not read a list of problems.
  const notInMain = res.steps.filter(
    (x) => x.ok && x.action === 'skipped' && x.message === 'not in the main account',
  )
  for (const s of res.steps.filter((x) => (!x.ok || x.action === 'skipped') && !notInMain.includes(x)))
    io.out(`  ${s.ok ? c.dim('·') : c.red('✗')} ${s.item}: ${s.message ?? s.action}`)
  if (notInMain.length)
    io.out(
      `  ${c.dim('·')} nothing to share yet: ${notInMain.map((x) => x.item).join(', ')} ${notInMain.length === 1 ? 'is' : 'are'} not in the main account (add ${notInMain.length === 1 ? 'it' : 'them'} there; \`sideby doctor\` then says what to do)`,
    )
  for (const e of res.hookErrors) io.err(c.red(`  ${e.message}`))
  if (res.alias?.added)
    io.out(`${c.green('✓')} short command ${c.bold(res.alias.name)} (at your next prompt)`)
  else if (res.alias) io.out(`  ${c.red('✗')} ${res.alias.message}`)
  else if (suggestion?.aliasHint)
    io.out(
      `  ${c.dim('·')} no short command yet. ${suggestion.aliasHint[0]?.toUpperCase()}${suggestion.aliasHint.slice(1)}`,
    )
  printShellInitWrites(io, res.shellInitFiles ?? [], home)
  io.out('\nNext:')
  for (const n of res.nextSteps) io.out(`  ${n}`)
  if (pickOffer)
    io.out(
      c.dim(
        `\nTip: with two ${res.account.family} accounts, \`${pickOffer.command}\` adds ${pickOffer.name}, which starts the one with the most quota left each time.`,
      ),
    )
  return res.ok ? 0 : 1
}

/**
 * The Pick Command `sideby new` offers once, when the new Account is its Family's second Subscription Account and
 * the Family has none yet (spec §3.13).
 */
async function pickOfferAfterNew(
  rt: Runtime,
  account: Account,
): Promise<{ name: string; command: string; shadows?: string } | null> {
  if (account.kind === 'api') return null
  const subs = (await rt.accounts()).filter((x) => x.family === account.family && x.kind !== 'api')
  if (subs.length !== 2) return null
  const offer = await rt.pickSuggestion(account.family)
  if (!offer || offer.exists || offer.name === null) return null
  return {
    name: offer.name,
    command: `sideby alias add ${offer.name} --pick ${account.family}`,
    ...(offer.shadows ? { shadows: offer.shadows } : {}),
  }
}

function printShellInitWrites(io: Io, files: readonly ShellInitWrite[], home: string) {
  for (const f of files) {
    const path = f.path.startsWith('/') ? tildify(f.path, home) : f.path
    if (f.ok) io.out(`${c.green('✓')} ${f.action === 'unchanged' ? 'up to date' : 'updated'} ${path}`)
    else io.out(`  ${c.red('✗')} ${f.message}`)
  }
}

export async function cmdRun(a: ParsedArgs, io: Io, command: 'run' | 'login'): Promise<number> {
  const [ref, ...extra] = a.positionals
  if (!ref)
    throw new UsageError(`usage: sideby ${command} <account>${command === 'run' ? ' [-- host args]' : ''}`)
  if (command === 'login' && (extra.length || a.rest.length))
    throw new UsageError('login takes no extra arguments')
  const rt = await createRuntime()
  const { args, flags } = takeLaunchFlags([...extra, ...a.rest])
  if (command === 'run' && rt.pickCommandFamily(ref) !== undefined) return runPick(rt, ref, args, io, flags)
  if (command === 'run') return runAccount(rt, ref, args, io, flags)
  if (a.flags.has('private') && a.flags.has('default-browser'))
    throw new UsageError('choose one of --private and --default-browser')
  const browser = a.flags.has('private') ? 'private' : a.flags.has('default-browser') ? 'default' : 'auto'
  return runLogin(rt, ref, io, browser)
}

/** Who an Account is signed in as, for `runLogin`; identity fields and Same Login peers only, never a credential. */
async function loginSnapshot(rt: Runtime, account: Account): Promise<LoginSnapshot> {
  const s = await rt.status(account)
  return {
    login: s.login,
    ...(s.identity?.email ? { email: s.identity.email } : {}),
    sameLogin: s.sameLogin ?? [],
  }
}

/**
 * `sideby login` and the Panel's sign-in (spec §3.21 "换个账号登录"): the Host's own sign-in, with a line before on how
 * to choose another login and a line after on whether the Account now has a login of its own. Exits as the Host does.
 */
async function runLogin(
  rt: Runtime,
  ref: string,
  io: Io,
  browser: 'auto' | 'private' | 'default' = 'auto',
): Promise<number> {
  const [{ runHost }, { loginAfterLine, loginBeforeLine }, pb] = await Promise.all([
    import('../core/launch.ts'),
    import('../core/login-check.ts'),
    import('../core/private-browser.ts'),
  ])
  const account = await rt.resolve(ref)
  // pi signs in inside the app (`login.args` null), so there is no sign-in of its own to compare around.
  const before = rt.families.get(account.family)?.login.args
    ? await loginSnapshot(rt, account).catch(() => undefined)
    : undefined
  const prepared = await rt.prepareLaunch(account.ref, [], 'login')
  if (prepared.notice) io.err(c.cyan(prepared.notice))
  // A private window (ADR-0123): only for a Host that hands its sign-in link to `BROWSER`.
  const wantsPrivate =
    pb.PRIVATE_SIGN_IN_FAMILIES.has(account.family) &&
    account.kind === 'subscription' &&
    (browser === 'private' || (browser === 'auto' && !account.isMain))
  const found = wantsPrivate ? await pb.findPrivateBrowser() : undefined
  let privateWindow: string | undefined
  if (found) {
    try {
      prepared.env.BROWSER = await pb.writePrivateBrowserScript(resolvePaths().stateDir, found)
      privateWindow = `The sign-in page opens in a ${found.app} private window, so it does not reuse the login your browser is signed in to (--default-browser uses your usual browser).`
    } catch (err) {
      io.err(
        c.yellow(
          `sideby: could not prepare the private window (${(err as Error)?.message ?? String(err)}); the sign-in page opens in your usual browser. To sign in as another account, copy the sign-in link into a private window.`,
        ),
      )
    }
  } else if (wantsPrivate)
    io.err(
      c.dim(
        'sideby: no browser with a private window was found here; to sign in as another account, copy the sign-in link into a private window.',
      ),
    )
  const hint = before ? loginBeforeLine(account.ref, before, privateWindow) : undefined
  if (hint) io.err((privateWindow ? c.cyan : c.dim)(`sideby: ${hint}`))
  else if (privateWindow) io.err(c.cyan(`sideby: ${privateWindow}`))
  const expired = await rt.loginProblem(account).catch(() => undefined)
  const code = await whileRunning(rt, () => runHost(prepared))
  if (code === 0 && expired) await confirmLogin(rt, account, io)
  if (!before) return code
  const after = await loginSnapshot(rt, account).catch(() => undefined)
  const result = after && loginAfterLine(account.ref, before, after)
  if (result) io.err((result.ok ? c.green : c.yellow)(`sideby: ${result.line}`))
  return code
}

/**
 * After a sign-in that ended with exit 0 for an Account with an Expired Login (ADR-0071 Q9): ask its Quota once, so a
 * good answer clears the state; say whether it did, or that sideby waits for the next session or Quota answer.
 */
export async function confirmLogin(rt: Runtime, account: Account, io: Io): Promise<void> {
  let r: Awaited<ReturnType<Runtime['afterLogin']>>
  try {
    r = await rt.afterLogin(account)
  } catch (err) {
    io.err(
      c.yellow(
        `sideby: sign-in finished, but sideby could not confirm it (${(err as Error)?.message ?? String(err)}); ${account.ref} shows as expired until its next session or quota check confirms it`,
      ),
    )
    return
  }
  if (!r.loginProblem) io.err(c.green(`sideby: ${account.ref} is signed in again`))
  else
    io.err(
      c.dim(
        `sideby: sign-in finished; ${account.ref} shows as expired until its next session or quota check confirms it${
          r.checked ? '' : ' (quota checks are off)'
        }`,
      ),
    )
}

/** A Pick Command (spec §3.13, ADR-0035): start the Account with the most room, else the Main Account, and say which. */
async function runPick(
  rt: Runtime,
  name: string,
  args: readonly string[],
  io: Io,
  opts: LaunchFlags = {},
): Promise<number> {
  const pickFamily = rt.pickCommandFamily(name)
  if (pickFamily === 'agy') {
    const discoveryCode = await maybePassThroughOrcaAgyDiscovery(args, io)
    if (discoveryCode !== null) return discoveryCode
    const { ORCA_AGENT_SESSION_VAR, ORCA_SHARED_SERVER_VAR, ORCA_STRUCTURED_VAR } = await import(
      '../core/orca-chat.ts'
    )
    const { AGY_SKIP_VALUE_FLAGS, isAgyAcpLaunch } = await import('../families/agy/mod.ts')
    if (process.env[ORCA_STRUCTURED_VAR] === '1' && isAgyAcpLaunch(args)) {
      const [{ orcaShimInstalled }, { resolvePaths }, { detectOrcaIsolatedSlotArgs, findAgyDirFlag }] =
        await Promise.all([
          import('../core/orca-shim.ts'),
          import('../core/paths.ts'),
          import('../families/agy/layout.ts'),
        ])
      const home = resolvePaths(process.env).home
      const dirFlag = findAgyDirFlag(args, AGY_SKIP_VALUE_FLAGS)
      const safeForShim =
        !dirFlag || Boolean(await detectOrcaIsolatedSlotArgs(args, AGY_SKIP_VALUE_FLAGS, home, process.env))
      const sharedServer = Boolean(
        process.env[ORCA_SHARED_SERVER_VAR]?.trim() === 'antigravity' && !process.env[ORCA_AGENT_SESSION_VAR],
      )
      if (safeForShim && (sharedServer || (await orcaShimInstalled(home, process.env)))) {
        const { runAgyShim } = await import('./agy-shim.ts')
        return runAgyShim(args, io, {
          env: process.env,
          prepareLaunch: (acc, rawArgs, pOpts) =>
            rt.prepareLaunch(acc.ref, rawArgs, 'run', { ...opts, ...pOpts }),
        })
      }
    }
  }
  // An Orca Claude Chat that Auto Handoff moved goes on where its mark says (ADR-0157).
  if (pickFamily === 'claude') {
    const { routeOrcaChat } = await import('../core/handoff-chat.ts')
    const moved = await routeOrcaChat(rt, args)
    if (moved) return runAccount(rt, moved.ref, moved.args, io, opts)
  }
  // A resumed session lives in one Account only, so it starts there whatever the Quota (spec §3.13 "按 id 恢复").
  const target = pickFamily === undefined ? null : await rt.resumeTarget(pickFamily, args)
  if (target) {
    io.err(
      c.dim(
        target.newSession
          ? `sideby: session ${target.sessionId} was never saved; starting a new session in ${target.account.ref}`
          : `sideby: session ${target.sessionId} is in ${target.account.ref}; starting it there`,
      ),
    )
    return runAccount(rt, target.account.ref, target.args, io, opts)
  }
  const bound = pickFamily === undefined ? null : await rt.orcaChatAccount(pickFamily, args)
  if (bound) {
    io.err(c.dim(`sideby: Orca chat ${bound.orcaSessionId} is in ${bound.account.ref}; starting it there`))
    return runAccount(rt, bound.account.ref, args, io, opts)
  }
  const { choice, family } = await rt.pickChoice(name, { record: true, args })
  if (choice.ref === null) {
    const { resetWhen } = await import('../panel/page-logic.ts')
    const now = rt.readContext().now
    const why = choice.earliestReset
      ? `every signed-in ${family} account has used up its quota${choice.model ? ` for ${choice.model}` : ''}; ${choice.earliestReset.ref} is back ${resetWhen(choice.earliestReset.at, now.getTime(), 'en')}`
      : `no ${family} account can be used now`
    const signIn = choice.signIn.length
      ? `; sign in with \`sideby login ${choice.signIn.join('` or `sideby login ')}\``
      : ''
    const other = choice.model ? `; another model still has room, pass it with \`--model\`` : ''
    io.err(c.yellow(`${name}: ${why}${other}${signIn}, or start one yourself with \`sideby run <account>\`.`))
    return 1
  }
  const { pickLine } = await import('../core/pick-commands.ts')
  io.err((choice.reason === 'tight' ? c.yellow : c.dim)(`sideby: ${pickLine(name, choice, family)}`))
  return runAccount(rt, choice.ref, args, io, { ...opts, replaceIfRemoved: true })
}

/**
 * `sideby resume <family>`: what the Host-named shell function calls (spec §3.15). Starts the Account that holds the
 * session the arguments resume by id, a new session where a never-saved one started (ADR-0009), or the Host unchanged.
 */
export async function cmdResume(a: ParsedArgs, io: Io, runtime?: Runtime): Promise<number> {
  const [family, ...extra] = a.positionals
  if (!family) throw new UsageError('usage: sideby resume <family> [-- host args]')
  const rt = runtime ?? (await createRuntime())
  const { args, flags } = takeLaunchFlags([...extra, ...a.rest])
  const route = await rt.resumeLaunch(family, args, flags)
  // The Main Account under `handoff.auto` starts exactly as `sideby run` would (ADR-0059).
  if (route.run && route.account) {
    io.err(
      c.dim(
        route.newSession
          ? `sideby: session ${route.sessionId} was never saved; starting a new session in ${route.account.ref} with Auto Handoff`
          : route.sessionId
            ? `sideby: session ${route.sessionId} is in ${route.account.ref}; starting it there with Auto Handoff`
            : `sideby: Orca chat is in ${route.account.ref}; starting it there with Auto Handoff`,
      ),
    )
    return runAccount(rt, route.account.ref, route.run.args, io, flags)
  }
  if (route.launch.notice) io.err(c.cyan(route.launch.notice))
  if (route.newSession)
    io.err(
      c.dim(
        `sideby: session ${route.sessionId} was never saved; starting a new session in ${route.account!.ref}`,
      ),
    )
  else if (route.account)
    io.err(
      c.dim(
        route.sessionId
          ? `sideby: session ${route.sessionId} is in ${route.account.ref}; starting it there`
          : `sideby: Orca chat is in ${route.account.ref}; starting it there`,
      ),
    )
  const { runHost } = await import('../core/launch.ts')
  return whileRunning(rt, () => runHost(route.launch))
}

/** `sideby next <family>`: recommend the Account with the most room, then start it (spec §3.13). */
export async function cmdNext(a: ParsedArgs, io: Io): Promise<number> {
  const [family, ...extra] = a.positionals
  if (!family || extra.length)
    throw new UsageError(
      'usage: sideby next <family> [--among <ref,ref,...>] [--dry-run] [--include-api] [--ignore-network] [--unattended] [-- host args]',
    )
  const includeApi = a.flags.has('include-api')
  // An orchestrator's allow-list (ADR-0102): only these Accounts are ranked and may be started.
  const amongFlag = a.flags.get('among')
  const among =
    amongFlag === undefined
      ? undefined
      : String(amongFlag === true ? '' : amongFlag)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
  const rt = await createRuntime()
  // A preview (`--json`, `--dry-run`) reads the Pick Records; a start writes one for its pick (ADR-0083).
  const preview = a.flags.has('json') || a.flags.has('dry-run')
  const plan = await rt.handoff(family, {
    includeApi,
    ...(among ? { among } : {}),
    args: a.rest,
    picks: preview ? 'read' : (p) => (p.pick && p.hasQuota ? p.pick : null),
  })
  if (a.flags.has('json')) {
    json(io, plan)
    return plan.pick && plan.hasQuota ? 0 : 1
  }
  const [{ takeoverLimits }, { resetWhen }, { table }] = await Promise.all([
    import('../core/quota-levels.ts'),
    import('../panel/page-logic.ts'),
    import('./format.ts'),
  ])
  const now = rt.readContext().now
  const limits = plan.tight
    ? { short: plan.tight.limit, long: plan.tight.longLimit }
    : takeoverLimits(rt.handoffSettings().threshold)
  const low = (e: (typeof plan.accounts)[number]) =>
    e.state === 'full' && e.pressure !== null && e.pressure < 100
  // The window closest to its own Takeover Limit, which decides the rank: "7d 87% of 95%".
  const closest = (e: (typeof plan.accounts)[number]) =>
    e.window
      ? `${e.window.label} ${e.window.usedPercent}% of ${e.window.limit}%`
      : `${Math.round(e.pressure ?? 0)}%`
  // Live Sessions of its login, Pick Records included: picks spread by the room each one leaves (ADR-0083).
  const running = (e: (typeof plan.accounts)[number]) => (e.liveSessions ? `; ${e.liveSessions} running` : '')
  const note = (e: (typeof plan.accounts)[number]): string => {
    if (e.sameLoginAs) return `same login as ${e.sameLoginAs}, which shares its quota; skipped`
    if (e.skip?.reason === 'login-expired')
      return `sign-in expired; skipped, sign in with \`${e.skip.command}\``
    if (e.state === 'ready')
      return `closest to its limit: ${closest(e)}${running(e)}${e.modelSpent ? `; its ${e.modelSpent} quota is used up` : ''}`
    if (e.state === 'unknown') return `no quota data yet${running(e)}`
    if (e.state === 'api')
      return includeApi ? 'API account, pay per use' : 'left out; add --include-api to use it'
    if (low(e)) {
      const over = `past its limit: ${closest(e)} (limits ${limits.short}% for 5-hour, ${limits.long}% for weekly windows)`
      return e.resetsAt ? `${over}; resets ${resetWhen(e.resetsAt, now.getTime(), 'en')}` : over
    }
    if (e.state === 'full')
      return e.resetsAt ? `used up; back ${resetWhen(e.resetsAt, now.getTime(), 'en')}` : 'used up'
    return `signed out; sign in with \`sideby login ${e.ref}\``
  }
  const mark = { ready: c.green, unknown: c.yellow, api: c.cyan, full: c.red, 'logged-out': c.dim } as const
  // A full Account with no window used up still has some quota: `low` in the table, and a Last Resort can start it.
  const stateText = (e: (typeof plan.accounts)[number]): string =>
    e.skip?.reason === 'login-expired'
      ? c.yellow('expired')
      : low(e)
        ? c.yellow('low')
        : mark[e.state](e.state === 'logged-out' ? 'signed out' : e.state)
  io.out(
    table(
      plan.accounts.map((e) => [
        e.ref === plan.pick ? c.green('→') : ' ',
        c.bold(e.ref),
        stateText(e),
        c.dim(note(e)),
      ]),
      ['', 'ACCOUNT', 'STATE', 'NOTE'],
    ),
  )
  if (!plan.pick) {
    const out = plan.accounts
      .filter((e) => e.state === 'logged-out' || e.skip?.reason === 'login-expired')
      .map((e) => `sideby login ${e.ref}`)
    const { modelFullOf } = await import('../core/pick-commands.ts')
    const full = modelFullOf(plan)
    const apiLeft = !includeApi && plan.accounts.some((e) => e.state === 'api')
    const why = plan.earliestReset
      ? `every signed-in ${among ? 'listed ' : ''}${family} account has used up its quota${full.model ? ` for ${full.model}` : ''}; ${plan.earliestReset.ref} is back ${resetWhen(plan.earliestReset.at, now.getTime(), 'en')}`
      : among
        ? `none of the listed ${family} accounts can be used now`
        : `no ${family} account can be used now`
    const same = plan.accounts.filter((e) => e.sameLoginAs).map((e) => e.ref)
    const sameNote = same.length ? `; ${same.join(', ')} share the quota of ${plan.from}` : ''
    const next = [
      ...(full.model ? ['pass another model after `--`, which still has room'] : []),
      ...(out.length ? [`sign in with \`${out.join('` or `')}\``] : []),
      ...(apiLeft ? ['add --include-api to use an API account'] : []),
    ]
    io.err(c.yellow(`\n${why}${sameNote}${next.length ? `; ${next.join(', or ')}` : ''}.`))
    return 1
  }
  const picked = plan.accounts.find((e) => e.ref === plan.pick)!
  const runCmd = ['sideby run', plan.pick, ...(a.rest.length ? ['--', ...a.rest.map(shellQuote)] : [])].join(
    ' ',
  )
  if (!plan.hasQuota) {
    // Without any Quota the pick is a guess, often the Account that just ran out: recommend nothing, start nothing.
    const setup = (await rt.quotaSetups()).some(
      (s) => s.family === family && s.plan.status === 'ready' && !s.plan.upgrade,
    )
    io.err(
      c.yellow(
        `\nno ${family} account has quota data yet, so sideby cannot tell which one has room; ${
          setup ? `turn it on with \`sideby quota setup ${family}\`, or ` : ''
        }start one yourself, for example \`${runCmd}\`.`,
      ),
    )
    return 1
  }
  // A weekly window "7d" reads as "weekly"; any other Long Window by its label.
  const longName = (label: string) => (label === '7d' ? 'weekly' : label)
  const reason =
    plan.reason === 'expiring' && picked.expiring
      ? `its ${longName(picked.expiring.label)} quota resets ${resetWhen(picked.expiring.resetsAt, now.getTime(), 'en')} with ${100 - picked.expiring.usedPercent}% left, so it goes first`
      : picked.state === 'ready'
        ? `the most room per running session, ${closest(picked)}${picked.liveSessions ? ` with ${picked.liveSessions} running` : ''}`
        : plan.tight
          ? `every ${family} account is past its limit (${plan.tight.limit}% of a 5-hour window, ${plan.tight.longLimit}% of a weekly one); this one has the most left, ${closest(picked)}`
          : picked.state === 'unknown'
            ? 'no account with known room; this one has no quota data yet'
            : 'API account, pay per use'
  const spent = picked.modelSpent ? `; its ${picked.modelSpent} quota is used up, so use another model` : ''
  io.out(`\nNext: ${c.bold(plan.pick)} (${reason}${spent}).`)
  if (a.flags.has('dry-run')) {
    io.out(`Start it with \`${runCmd}\`.`)
    return 0
  }
  // The old session stays in the old Account (spec §3.13); a short note carries the context over.
  io.out(c.dim('Tip: ask your old session for a short handoff note and paste it into the new one.'))
  if (!rt.handoffSettings().auto)
    io.out(
      c.dim('Sessions can also hand over by themselves when quota runs low: see `sideby handoff status`.'),
    )
  return runAccount(rt, plan.pick, a.rest, io, {
    ...(a.flags.has('ignore-network') ? { ignoreNetwork: true } : {}),
    ...(a.flags.has('unattended') ? { unattended: true } : {}),
  })
}

export async function cmdDoctor(a: ParsedArgs, io: Io): Promise<number> {
  const rt = await createRuntime()
  const report = await rt.doctor({
    ...(a.positionals[0] ? { target: a.positionals[0] } : {}),
    fix: a.flags.has('fix'),
    force: a.flags.has('force'),
  })
  if (a.flags.has('json')) {
    json(io, serializeDoctor(report))
    return report.status === 'ok' ? 0 : 1
  }
  const home = rt.paths.home
  for (const f of report.fixes)
    io.out(`${f.ok ? c.green('fixed') : c.red('not fixed')} ${f.account} ${f.item}: ${f.message}`)
  for (const note of await unknownConfigNotes(rt.paths.configFile)) io.out(`${c.yellow('!')} ${note}`)
  for (const f of report.general)
    io.out(
      `${f.level === 'fail' ? c.red('✗') : c.yellow('!')} ${tilde(f.message, home)}${f.hint ? c.dim(` — ${f.hint}`) : ''}`,
    )
  for (const acc of report.accounts) {
    const bad = acc.findings.filter((f) => f.level !== 'ok')
    const mark = bad.some((f) => f.level === 'fail') ? c.red('✗') : bad.length ? c.yellow('!') : c.green('✓')
    const shared = acc.shared.total ? `shared ${acc.shared.ok}/${acc.shared.total}` : ''
    const backups = acc.backups ? c.dim(`  ${acc.backups} backup leftovers`) : ''
    io.out(
      `${mark} ${c.bold(acc.ref)} ${c.dim(acc.kind)} ${shared}${backups}  ${c.dim(tildify(acc.dir, home))}`,
    )
    for (const f of bad) {
      const lvl = f.level === 'fail' ? c.red('fail') : c.yellow('warn')
      const src = f.source === 'core' ? '' : c.dim(` [${f.source}]`)
      io.out(`    ${lvl} ${tilde(f.message, home)}${src}`)
      if (f.hint) io.out(`         ${c.dim(tilde(f.hint, home))}`)
    }
  }
  if (report.accounts.length === 0 && report.general.length === 0) io.out('No accounts to check.')
  const fixable = report.accounts.flatMap((x) => x.findings).filter((f) => f.fixable).length
  if (!a.flags.has('fix') && fixable)
    io.out(c.cyan(`\n${fixable} issue(s) can be fixed with \`sideby doctor --fix\`.`))
  return report.status === 'ok' ? 0 : 1
}

/** The words a person reads before agreeing to a change: where, from what to what, and who else it reaches. */
function tuneChangeLines(plan: TuneApplyPlan, home: string, compactNumber: (n: number) => string): string[] {
  const from = plan.current === null ? 'the default' : compactNumber(plan.current)
  const lines = [
    `  File:    ${tilde(plan.file, home)}${plan.creates ? ' (will be created)' : ''}`,
    `  Change:  auto-compact size ${from} -> ${plan.next === null ? 'the default' : compactNumber(plan.next)}`,
  ]
  if (plan.affected.length > 1)
    lines.push(`  Careful: this file is shared, so it also changes ${plan.affected.slice(1).join(', ')}`)
  if (plan.overrides.length)
    lines.push(
      `  Careful: these models save a size of their own, which wins over this one: ${plan.overrides.map((o) => `${o.model} (${compactNumber(o.value)})`).join(', ')}`,
    )
  lines.push('  Sessions already running keep the old value; new ones use the new one. You can undo it.')
  return lines
}

/** `160000`, `160k` or `1m` as a number of tokens, `default` as null (go back to the default); NaN when it is none of those. */
function parseTokens(text: string): number | null {
  if (text.trim().toLowerCase() === 'default') return null
  const m = /^(\d+(?:\.\d+)?)([kKmM]?)$/.exec(text.trim())
  if (!m) return Number.NaN
  return Math.round(Number(m[1]) * (m[2] === '' ? 1 : m[2]?.toLowerCase() === 'k' ? 1_000 : 1_000_000))
}

/** `sideby tune apply <account> [tokens]` and `sideby tune undo <account>` (spec §3.18, ADR-0012). */
async function cmdTuneChange(a: ParsedArgs, io: Io, action: 'apply' | 'undo'): Promise<number> {
  const [, ref, tokens] = a.positionals
  if (!ref || a.positionals.length > (action === 'apply' ? 3 : 2))
    throw new UsageError(
      `usage: sideby tune ${action} <account>${action === 'apply' ? ' [tokens]' : ''} [--yes] [--json]`,
    )
  const wantJson = a.flags.has('json')
  const yes = a.flags.has('yes')
  const rt = await createRuntime()
  const account = await rt.resolve(ref)
  const home = rt.paths.home
  const out = (data: object) => json(io, { account: account.ref, action, ...data })
  if (action === 'undo') {
    const info = await rt.tuneUndoInfo(account)
    if (!info) {
      if (wantJson) out({ applied: false, message: 'There is nothing from sideby to undo for this account.' })
      else io.out('There is nothing from sideby to undo for this account.')
      return 1
    }
    if (!yes) {
      if (wantJson) out({ applied: false, message: 'Run again with --yes to undo.' })
      else {
        const { compactNumber } = await import('./format.ts')
        io.out(
          `Undo: auto-compact size ${info.applied === null ? 'the default' : compactNumber(info.applied)} -> ${info.previous === null ? 'the default' : compactNumber(info.previous)} in ${tilde(info.file, home)}\nRun again with --yes to undo.`,
        )
      }
      return EXIT_PREVIEW
    }
    const r = await rt.tuneUndo(account)
    if (wantJson) out({ applied: r.ok, message: r.message })
    else io.out(r.message)
    return r.ok ? 0 : 1
  }
  let value = tokens === undefined ? undefined : parseTokens(tokens)
  if (value === undefined) {
    const pick = (await rt.tuneGroups(account)).groups[0]?.pick ?? null
    if (!pick)
      throw new UserError(
        `no suggested size for ${account.ref} to use: give one, for example \`sideby tune apply ${account.ref} 160000\`, or run \`sideby tune ${account.ref}\` to see why`,
        { code: 'no-suggestion' },
      )
    value = pick.threshold
  }
  const plan = await rt.tuneApplyPlan(account, value)
  const planJson = { ...plan, file: tilde(plan.file, home) }
  if (plan.status === 'blocked') {
    if (wantJson) out({ applied: false, plan: planJson, message: plan.reason })
    else io.out(plan.reason ?? 'blocked')
    return 1
  }
  if (plan.status === 'unchanged') {
    if (wantJson)
      out({ applied: false, plan: planJson, message: 'It is already set to that value; nothing changed.' })
    else io.out('It is already set to that value; nothing changed.')
    return 0
  }
  if (!yes) {
    if (wantJson) out({ applied: false, plan: planJson, message: 'Run again with --yes to apply.' })
    else {
      const { compactNumber } = await import('./format.ts')
      io.out(
        [
          `${plan.next === null ? 'Go back to the default' : `Use ${compactNumber(plan.next)}`} for ${account.ref}?`,
          ...tuneChangeLines(plan, home, compactNumber),
          'Run again with --yes to apply.',
        ].join('\n'),
      )
    }
    return EXIT_PREVIEW
  }
  const r = await rt.tuneApply(account, value)
  if (wantJson)
    out({ applied: r.ok, plan: { ...r.plan, file: tilde(r.plan.file, home) }, message: r.message })
  else io.out(r.message)
  return r.ok ? 0 : 1
}

const RC_STATE: Record<RemoteControlState, string> = {
  on: 'on',
  default: 'default',
  off: 'off',
  missing: 'no file',
  blocked: 'cannot change',
}

function rcGroupLine(g: RemoteControlGroup, home: string): string {
  const state = RC_STATE[g.state].padEnd(13)
  const paint =
    g.state === 'on'
      ? c.yellow
      : g.state === 'off'
        ? c.green
        : g.state === 'default'
          ? (x: string) => x
          : c.dim
  const where = g.reason ? tilde(g.reason, home) : tildify(g.file, home)
  return `  ${paint(state)} ${c.bold(g.accounts.join(', '))}  ${c.dim(where)}`
}

/**
 * `sideby remote-control [on|off|undo] [--yes] [--json]` (spec §3.22, ADR-0017): whether Claude sessions connect to
 * claude.ai by themselves, and turning that on or off for every Account (a preview with exit 10 until --yes).
 */
export async function cmdRemoteControl(a: ParsedArgs, io: Io, runtime?: Runtime): Promise<number> {
  const [action, extra] = a.positionals
  if (
    extra !== undefined ||
    (action !== undefined && action !== 'on' && action !== 'off' && action !== 'undo')
  )
    throw new UsageError('usage: sideby remote-control [on|off|undo] [--yes] [--json]')
  const wantJson = a.flags.has('json')
  const [rt, { groupsToUndo, remoteControlNothingToDo, remoteControlTodo }] = await Promise.all([
    runtime ? Promise.resolve(runtime) : createRuntime(),
    import('../core/remote-control.ts'),
  ])
  const home = rt.paths.home
  const show = (gs: RemoteControlGroup[]) => gs.map((g) => ({ ...g, file: tildify(g.file, home) }))
  const out = (data: object) => json(io, { action: action ?? 'status', ...data })
  const groups = await rt.remoteControl()
  if (!action) {
    if (wantJson) {
      out({ groups: show(groups) })
      return 0
    }
    if (groups.length === 0) {
      io.out('No Claude accounts found.')
      return 0
    }
    io.out(
      'Remote Control: whether Claude sessions connect to claude.ai/code and the Claude app by themselves',
    )
    for (const g of groups) io.out(rcGroupLine(g, home))
    io.out(
      c.dim(
        '  on: every session connects; default: Claude Code or your organization decides; off: only when you run /remote-control',
      ),
    )
    if (remoteControlTodo(groups, 'off').length)
      io.out(
        c.cyan(
          '\nRun `sideby remote-control off` so no session connects by itself (it shows the change first).',
        ),
      )
    return 0
  }
  const apply = () =>
    action === 'off' ? rt.remoteControlOff() : action === 'on' ? rt.remoteControlOn() : rt.remoteControlUndo()
  const todo =
    action === 'off'
      ? remoteControlTodo(groups, 'off')
      : action === 'on'
        ? remoteControlTodo(groups, 'on')
        : groupsToUndo(groups)
  const verb = action === 'off' ? 'turn it off' : action === 'on' ? 'turn it on' : 'undo'
  if (todo.length === 0) {
    // Only what was read: writing here would act on a file the user never saw in a preview.
    const r = remoteControlNothingToDo(action, groups)
    if (wantJson) out({ applied: false, groups: show(groups), message: r.message })
    else io.out(tilde(r.message, home))
    return 1
  }
  if (!a.flags.has('yes')) {
    if (wantJson)
      out({
        applied: false,
        groups: show(todo),
        message: `Run again with --yes to ${verb}.`,
      })
    else {
      io.out(
        action === 'off'
          ? 'Turn off Remote Control at startup?'
          : action === 'on'
            ? 'Turn on Remote Control at startup?'
            : 'Put back the Remote Control setting sideby replaced?',
      )
      for (const g of todo) {
        const to = action === 'off' ? 'false' : action === 'on' ? 'true' : 'what it was before'
        const from = g.state === 'default' ? 'not set' : g.state === 'on' ? 'true' : 'false'
        io.out(`  ${tildify(g.file, home)}: remoteControlAtStartup ${from} -> ${to}`)
        io.out(c.dim(`    used by ${g.accounts.join(', ')}`))
      }
      io.out(
        action === 'off'
          ? 'Sessions already running stay connected until you restart them. You can still start it in a session with /remote-control, and undo this with `sideby remote-control undo`.'
          : action === 'on'
            ? 'Every new session then connects to claude.ai and the Claude app, where every device signed in to that account can read it. Undo this with `sideby remote-control undo`.'
            : 'New sessions go back to the previous setting.',
      )
      io.out(`Run again with --yes to ${verb}.`)
    }
    return EXIT_PREVIEW
  }
  const r = await apply()
  const results = r.results.map((x) => ({ ...x, file: tildify(x.file, home) }))
  if (wantJson) out({ applied: r.ok, results, message: r.message })
  else {
    for (const x of results) io.out(`  ${x.ok ? c.green('ok') : c.red('failed')} ${x.file}: ${x.message}`)
    io.out(r.message)
  }
  return r.ok ? 0 : 1
}

const ADVISOR_STATE: Record<AdvisorState, string> = {
  fable: 'Fable',
  opus: 'Opus',
  sonnet: 'Sonnet',
  other: 'other',
  off: 'off',
  missing: 'no file',
  blocked: 'cannot change',
}

/** The value a group's `advisorModel` holds, as a preview shows it. */
function advisorValue(g: AdvisorGroup): string {
  if (g.state === 'off') return 'not set'
  if (g.state === 'other') return g.model ? `"${g.model}"` : 'another value'
  return `"${g.state}"`
}

function advisorGroupLine(g: AdvisorGroup, home: string): string {
  const label = g.state === 'other' && g.model ? g.model : ADVISOR_STATE[g.state]
  const paint =
    g.state === 'off' ? (x: string) => x : g.state === 'missing' || g.state === 'blocked' ? c.dim : c.green
  const where = g.reason ? tilde(g.reason, home) : tildify(g.file, home)
  return `  ${paint(label.padEnd(13))} ${c.bold(g.accounts.join(', '))}  ${c.dim(where)}`
}

const ADVISOR_USAGE =
  'usage: sideby advisor [fable|opus|sonnet|off] [--account <account>] [--yes] [--json]\n       sideby advisor undo [--yes] [--json]\n       sideby advisor unlock on|off [--yes] [--json]'

/**
 * `sideby advisor` (spec §3.41, ADR-0074): which model Claude Code's advisor asks in each Claude settings file, and
 * whether sideby unlocks it at launch; `<model>|off`, `undo` and `unlock on|off` show the change (exit 10) until --yes.
 */
export async function cmdAdvisor(a: ParsedArgs, io: Io, runtime?: Runtime): Promise<number> {
  const {
    ADVISOR_UNLOCK_VAR,
    advisorGroupsToUndo,
    advisorNothingToDo,
    advisorPlan,
    advisorScope,
    BETAS_VAR,
    checkAdvisorAccount,
    isAdvisorChoice,
  } = await import('../core/advisor.ts')
  const [action, arg, extra] = a.positionals
  const accountFlag = a.flags.get('account')
  const choice = isAdvisorChoice(action) ? action : undefined
  const bad =
    extra !== undefined ||
    accountFlag === true ||
    (action !== undefined && !choice && action !== 'undo' && action !== 'unlock') ||
    (action === 'unlock' ? arg !== 'on' && arg !== 'off' : arg !== undefined) ||
    (accountFlag !== undefined && !choice)
  if (bad) throw new UsageError(ADVISOR_USAGE)
  const wantJson = a.flags.has('json')
  const yes = a.flags.has('yes')
  const rt = runtime ?? (await createRuntime())
  const home = rt.paths.home
  const show = (gs: readonly AdvisorGroup[]) =>
    gs.map((g) => ({
      ...g,
      file: tildify(g.file, home),
      ...(g.reason ? { reason: tilde(g.reason, home) } : {}),
    }))
  const out = (data: object) =>
    json(io, { action: choice ? 'set' : (action ?? 'status'), ...(choice ? { to: choice } : {}), ...data })
  const status = await rt.advisor()
  const restart =
    'Restart sessions that are already running; sessions started with plain `claude` get it only where Anthropic has turned the advisor on.'

  const apiBetasLine = (on: boolean) =>
    on
      ? `  API accounts get ${BETAS_VAR} from sideby: yes (config claude.apiBetasOff; \`sideby config set claude.apiBetasOff false\` stops it)`
      : `  API accounts get ${BETAS_VAR} from sideby: no`

  if (!action) {
    if (wantJson) {
      out({
        groups: show(status.groups),
        unlock: status.unlock,
        apiBetasOff: status.apiBetasOff,
        ...(status.envOff ? { envOff: status.envOff } : {}),
      })
      return 0
    }
    if (!status.groups.length) {
      io.out(
        'No Claude subscription accounts found. The advisor needs a Claude login; API accounts cannot use it.',
      )
      return 0
    }
    io.out('Advisor: Claude asks a stronger model for advice at key moments (this uses more quota)')
    for (const g of status.groups) {
      io.out(advisorGroupLine(g, home))
      if (g.betasOff)
        io.out(
          c.yellow(
            `    env.${BETAS_VAR} is set here: it turns off Claude Code's experimental features, the advisor too. \`sideby advisor <model>\` offers to remove it.`,
          ),
        )
      if (g.apiAccounts?.length)
        io.out(
          c.dim(
            `    Also used by API accounts ${g.apiAccounts.join(', ')}${g.betasOff ? `; if sideby removes the variable here, it gives it to them when it starts them` : ''}`,
          ),
        )
    }
    io.out(
      status.unlock
        ? `  Unlocked when sideby starts Claude: yes (${ADVISOR_UNLOCK_VAR}=1)`
        : '  Unlocked when sideby starts Claude: no (Claude Code shows /advisor only where Anthropic has turned it on)',
    )
    if (status.apiBetasOff || status.groups.some((g) => g.apiAccounts?.length))
      io.out(apiBetasLine(status.apiBetasOff))
    if (status.envOff)
      io.out(
        c.yellow(
          `  Your shell sets ${status.envOff}, so Claude Code hides the advisor in every session, also the ones sideby starts. sideby does not change your shell; remove it from your shell profile to use the advisor.`,
        ),
      )
    io.out(
      c.cyan(
        '\nRun `sideby advisor opus` (or fable, sonnet, off) to choose; it shows the change first. If a session says "Advisor unavailable", Anthropic has not enabled it for that account.',
      ),
    )
    return 0
  }

  if (action === 'unlock') {
    const on = arg === 'on'
    if (status.unlock === on) {
      const message = on
        ? 'sideby already unlocks /advisor at launch (nothing changed).'
        : 'sideby already leaves /advisor to Claude Code (nothing changed).'
      if (wantJson) out({ to: arg, applied: false, unlock: status.unlock, message })
      else io.out(message)
      return 1
    }
    if (!yes) {
      if (wantJson)
        out({
          to: arg,
          applied: false,
          unlock: status.unlock,
          message: `Run again with --yes to turn it ${arg}.`,
        })
      else {
        io.out(
          on ? 'Unlock /advisor in the Claude sessions sideby starts?' : 'Stop unlocking /advisor at launch?',
        )
        io.out(`  sideby config: advisor.unlock ${status.unlock} -> ${on}`)
        io.out(
          c.dim(
            on
              ? `    Sessions sideby starts for Claude subscription accounts get ${ADVISOR_UNLOCK_VAR}=1. ${restart}`
              : '    Claude Code then shows /advisor only where Anthropic has turned it on. Restart sessions that are already running.',
          ),
        )
        io.out(`Run again with --yes to turn it ${arg}.`)
      }
      return EXIT_PREVIEW
    }
    const r = await rt.advisorUnlock(on)
    if (wantJson) out({ to: arg, applied: r.ok, unlock: r.unlock, message: r.message })
    else io.out(r.message)
    return r.ok ? 0 : 1
  }

  let scope: AdvisorGroup[] = status.groups
  let accountRef: string | undefined
  if (typeof accountFlag === 'string') {
    accountRef = checkAdvisorAccount(await rt.resolve(accountFlag)).ref
    scope = advisorScope(status.groups, accountRef)
  }
  const plan = choice ? advisorPlan(scope, choice, status) : null
  const todo = plan ? plan.todo : advisorGroupsToUndo(status.groups)
  if (!todo.length && !plan?.unlock) {
    // Only what was read: writing here would act on a file the user never saw in a preview.
    const r = advisorNothingToDo(choice ?? 'undo', scope)
    if (wantJson)
      out({
        applied: false,
        groups: show(scope),
        unlock: status.unlock,
        apiBetasOff: status.apiBetasOff,
        message: r.message,
      })
    else io.out(tilde(r.message, home))
    return 1
  }
  const name = choice && choice !== 'off' ? choice[0]!.toUpperCase() + choice.slice(1) : ''
  const verb = choice === 'off' ? 'turn it off' : choice ? `use ${name}` : 'undo'
  // Undo turns config claude.apiBetasOff back only while it is on and every file it was turned on for comes back.
  const apiBack = !plan && status.apiBetasOff && todo.some((g) => g.undoApiBetas)
  if (!yes) {
    if (wantJson)
      out({
        applied: false,
        groups: show(todo),
        ...(plan?.skipped.length ? { skipped: show(plan.skipped) } : {}),
        ...(plan ? { unlocks: plan.unlock } : {}),
        ...(plan?.betas.length ? { removesBetas: true } : {}),
        ...(plan?.apiAccounts.length ? { apiAccounts: plan.apiAccounts, apiBetasOn: plan.apiBetas } : {}),
        ...(apiBack ? { apiBetasBack: true } : {}),
        unlock: status.unlock,
        apiBetasOff: status.apiBetasOff,
        message: `Run again with --yes to ${verb}.`,
      })
    else {
      io.out(
        choice === 'off'
          ? 'Turn off the advisor?'
          : choice
            ? `Use ${name} as the advisor?`
            : 'Put back the advisor setting sideby replaced?',
      )
      for (const g of todo) {
        const file = tildify(g.file, home)
        if (choice) {
          const to = choice === 'off' ? 'removed' : `"${choice}"`
          if (g.state !== choice) io.out(`  ${file}: advisorModel ${advisorValue(g)} -> ${to}`)
          if (plan?.betas.includes(g)) io.out(`  ${file}: env.${BETAS_VAR} ${g.betasValue} -> removed`)
        } else {
          // Only what undo really puts back: a change that kept the model only removed the env entry.
          if (g.undoModel) io.out(`  ${file}: advisorModel ${advisorValue(g)} -> ${g.undoModel}`)
          if (g.undoBetas) io.out(`  ${file}: env.${BETAS_VAR} absent -> ${g.undoBetas}`)
        }
        io.out(c.dim(`    used by ${g.accounts.join(', ')}`))
        if (g.apiAccounts?.length && (plan ? plan.betas.includes(g) : g.undoApiBetas))
          io.out(c.dim(`    and by API accounts ${g.apiAccounts.join(', ')}`))
      }
      if (plan?.betas.length)
        io.out(
          c.yellow(
            `  ${BETAS_VAR} turns off Claude Code's experimental features, the advisor among them; removing it also turns the others back on for subscription accounts.`,
          ),
        )
      if (plan?.apiAccounts.length) {
        const names = plan.apiAccounts.join(', ')
        if (plan.apiBetas) {
          io.out('  sideby config: claude.apiBetasOff false -> true')
          io.out(
            c.dim(
              `    sideby gives ${BETAS_VAR}=1 to ${names} when it starts them, so a gateway that rejects experimental headers keeps working. A value in their proxy.env still wins.`,
            ),
          )
        } else
          io.out(
            c.dim(
              `  ${names} already get ${BETAS_VAR}=1 from sideby (config claude.apiBetasOff), so they keep it.`,
            ),
          )
      }
      if (apiBack) {
        io.out('  sideby config: claude.apiBetasOff true -> as before')
        io.out(c.dim(`    The settings file sets ${BETAS_VAR} for the API accounts again.`))
      }
      for (const g of plan?.skipped ?? [])
        io.out(c.dim(`  Not changed: ${g.accounts.join(', ')}: ${tilde(g.reason ?? '', home)}`))
      if (plan?.unlock) {
        io.out('  sideby config: advisor.unlock false -> true')
        io.out(
          c.dim(
            `    Sessions sideby starts for Claude subscription accounts get ${ADVISOR_UNLOCK_VAR}=1, which shows /advisor.`,
          ),
        )
      }
      io.out(
        choice === 'off'
          ? 'Restart sessions that are already running. Undo this with `sideby advisor undo`.'
          : choice
            ? `The advisor uses more quota. ${restart} Undo this with \`sideby advisor undo\`.`
            : 'New sessions go back to the previous setting.',
      )
      io.out(`Run again with --yes to ${verb}.`)
    }
    return EXIT_PREVIEW
  }
  const r = choice
    ? await rt.advisorSet(choice, accountRef ? { account: accountRef } : {})
    : await rt.advisorUndo()
  const results = r.results.map((x) => ({ ...x, file: tildify(x.file, home) }))
  if (wantJson)
    out({
      applied: r.ok,
      results,
      ...(choice ? { unlocked: r.unlocked } : {}),
      unlock: status.unlock || r.unlocked,
      apiBetasOff: r.apiBetas ?? status.apiBetasOff,
      message: tilde(r.message, home),
    })
  else {
    for (const x of results) io.out(`  ${x.ok ? c.green('ok') : c.red('failed')} ${x.file}: ${x.message}`)
    if (r.unlocked) io.out(`  ${c.green('ok')} sideby config: advisor.unlock true`)
    if (r.apiBetas !== undefined)
      io.out(`  ${c.green('ok')} sideby config: claude.apiBetasOff ${r.apiBetas ? 'true' : 'back as before'}`)
    io.out(tilde(r.message, home))
  }
  return r.ok ? 0 : 1
}

const FROM: Record<string, string> = {
  sideby: 'set by sideby',
  host: 'from the host config',
  last: 'last session',
}

/**
 * `sideby model <account> [<model>|default] [--effort <level>|default] [--yes]` (spec §3.19, ADR-0014): shows the
 * Account's model and effort; with a change, shows it (exit 10) and writes it with --yes.
 */
export async function cmdModel(a: ParsedArgs, io: Io): Promise<number> {
  const [ref, model] = a.positionals
  if (!ref || a.positionals.length > 2 || a.flags.get('effort') === true)
    throw new UsageError(
      'usage: sideby model <account> [<model>|default] [--effort <level>|default] [--yes] [--json]',
    )
  const wantJson = a.flags.has('json')
  const [rt, { accountModel, setAccountModel }] = await Promise.all([
    createRuntime(),
    import('../core/model-choice.ts'),
  ])
  const account = await rt.resolve(ref)
  const effort = a.flags.get('effort')
  const view = await accountModel(rt, account)
  const shown = {
    account: account.ref,
    family: account.family,
    settable: view.settable,
    ...(view.reason ? { reason: view.reason } : {}),
    efforts: view.efforts,
    models: view.models,
    sideby: view.sideby,
    host: view.host,
    last: view.last,
    ...(view.model ? { model: view.model } : {}),
    ...(view.effort ? { effort: view.effort } : {}),
  }
  if (model === undefined && effort === undefined) {
    if (a.flags.has('yes'))
      throw new UsageError('--yes needs a change: sideby model <account> <model> or --effort <level>')
    if (wantJson) json(io, shown)
    else {
      io.out(account.ref)
      io.out(
        `  model   ${view.model ? `${view.model.value}  (${FROM[view.model.from]})` : 'the host default'}`,
      )
      io.out(
        `  effort  ${view.effort ? `${view.effort.value}  (${FROM[view.effort.from]})` : 'the host default'}`,
      )
      if (view.settable)
        io.out(
          c.dim(
            `Change it: sideby model ${account.ref} <model|default> --effort <${view.efforts.join('|')}|default>`,
          ),
        )
      else if (view.reason) io.out(c.dim(view.reason))
    }
    return 0
  }
  const asChange = (v: string | undefined) => (v === undefined ? undefined : v === 'default' ? null : v)
  const change: ModelChange = {
    ...(model !== undefined ? { model: asChange(model) } : {}),
    ...(typeof effort === 'string' ? { effort: asChange(effort) } : {}),
  }
  const yes = a.flags.has('yes')
  const r = await setAccountModel(rt, account, change, { apply: yes })
  const home = rt.paths.home
  const result = { ...r, file: tilde(r.file, home) }
  if (wantJson) json(io, { ...shown, change: result })
  else if (!r.changed) io.out('Nothing to change.')
  else if (!yes)
    io.out(`${r.diff}Run again with --yes to apply. It affects sessions started with sideby from now on.`)
  else
    io.out(
      `Saved. New sessions of ${account.ref} started with sideby use: ${r.args.join(' ') || 'the host defaults'}`,
    )
  return r.changed && !yes ? EXIT_PREVIEW : 0
}

/** `sideby tune [account|family]`: estimated Compaction Threshold per model (spec §3.18). */
export async function cmdTune(a: ParsedArgs, io: Io): Promise<number> {
  if (a.positionals[0] === 'apply' || a.positionals[0] === 'undo')
    return cmdTuneChange(a, io, a.positionals[0])
  if (a.positionals.length > 1 || a.flags.has('yes'))
    throw new UsageError(
      'usage: sideby tune [account|family] [--json]  (--yes belongs to `tune apply` and `tune undo`)',
    )
  const rt = await createRuntime()
  const target = a.positionals[0]
  const all = await rt.accounts()
  let accounts = all
  if (target) {
    const ofFamily = all.filter((x) => x.family === target)
    if (ofFamily.length) accounts = ofFamily
    else if ((await rt.familyInfo()).some((f) => f.id === target)) accounts = []
    else accounts = [await rt.resolve(target)]
  }
  const rows = await Promise.all(
    accounts.map(async (x) => ({ ref: x.ref, family: x.family, tuning: await rt.tuning(x) })),
  )
  if (a.flags.has('json')) {
    json(io, { accounts: rows })
    return 0
  }
  if (rows.length === 0) {
    io.out(
      target
        ? `No ${target} accounts yet. Run \`sideby new ${target} <name>\` to add one.`
        : 'No accounts found yet. Run `sideby` for how to start.',
    )
    return 0
  }
  const [{ USAGE_DAYS }, { tuningLines }] = await Promise.all([
    import('../core/quota-levels.ts'),
    import('./format.ts'),
  ])
  for (const r of rows) {
    io.out(c.bold(r.ref))
    for (const line of tuningLines(r.tuning)) io.out(`  ${line}`)
  }
  io.out(
    c.dim(
      `\nEstimates from your last ${USAGE_DAYS} days of local sessions; sideby does not change any setting.`,
    ),
  )
  return 0
}

export async function cmdQuota(a: ParsedArgs, io: Io): Promise<number> {
  const sub = a.positionals[0]
  if (sub === 'check') {
    const usage = 'usage: sideby quota check <family> on|off [--json]'
    if (a.positionals.length !== 3 || a.rest.length || a.flags.has('refresh') || a.flags.has('yes'))
      throw new UsageError(usage)
    const on = onOff(a.positionals[2], usage)
    const family = a.positionals[1]!
    const rt = await createRuntime()
    if (!rt.quotaChecks().some((x) => x.family === family))
      throw new UserError(
        `${family} has no quota fetcher; run sideby families to choose a family that fetches quota.`,
      )
    const r = await rt.setQuotaCheck(family, on)
    if (a.flags.has('json')) json(io, { family, on, ...r })
    else io.out(`${family}: quota checks ${on ? 'on' : 'off'}.`)
    return 0
  }
  if (sub === 'setup' || sub === 'teardown') return cmdQuotaSetup(a, io, sub)
  if (sub === 'reset') return cmdQuotaReset(a, io)
  if (a.flags.has('open') || a.flags.has('operation'))
    throw new UsageError('--open and --operation go with `sideby quota reset <account>`')
  const [rt, { pruneLimitResetRecords }] = await Promise.all([
    createRuntime(),
    import('../core/limit-reset.ts'),
  ])
  // Records of Limit Reset operations that finished a day ago go with the next quota command (spec §3.40).
  const [, allAccounts] = await Promise.all([
    pruneLimitResetRecords(rt.paths.stateDir, rt.readContext().now).catch(() => {}),
    rt.accounts(),
  ])
  const accounts = !sub
    ? await displayOrdered(allAccounts, rt)
    : rt.families.has(sub)
      ? (await displayOrdered(allAccounts, rt)).filter((x) => x.family === sub)
      : [await rt.resolve(sub)]
  // Asks the Families that fetch Quota again now (spec §3.26); a check that is turned off stays off.
  if (a.flags.has('refresh')) await rt.refreshQuota(accounts)
  // WHY: read quota and usage concurrently per account instead of awaiting quota before starting usage.
  const rows = await Promise.all(
    accounts.map(async (x) => {
      const [quota, usage] = await Promise.all([rt.quota(x), rt.usage(x)])
      return { ref: x.ref, kind: x.kind, quota, usage }
    }),
  )
  if (a.flags.has('json')) {
    json(io, { accounts: rows })
    return 0
  }
  if (rows.length === 0) {
    io.out('No accounts found yet. Run `sideby` for how to start.')
    return 0
  }
  const [{ USAGE_DAYS }, { quotaText, table, usageText }] = await Promise.all([
    import('../core/quota-levels.ts'),
    import('./format.ts'),
  ])
  const now = new Date()
  // A reading over an hour old is old only when this computer used the login since (spec §3.31); a Same Login's
  // sessions count too, read only then.
  const accountByRef = new Map(accounts.map((y) => [y.ref, y]))
  const lastUse = new Map<string, string | undefined>()
  await Promise.all(
    rows.map(async (r) => {
      if (r.quota.status !== 'ok' || !(await oldEnough(r.quota, now.getTime()))) return
      const x = accountByRef.get(r.ref)!
      const peers = await rt.sameLogin(x)
      const all = peers.length ? allAccounts.filter((y) => peers.includes(y.ref)) : []
      lastUse.set(r.ref, await lastLocalUse(rt, [x, ...all]))
    }),
  )
  const listed = new Set(rows.map((r) => r.ref))
  io.out(
    table(
      rows.map((r) => [
        c.bold(r.ref),
        // A Same Login's Limit Resets are said once, on the row the reading came from.
        `${quotaText(r.quota, now, {
          lastUseAt: lastUse.get(r.ref),
          resets: !(r.quota.status === 'ok' && r.quota.from && listed.has(r.quota.from)),
        })}${r.quota.status === 'ok' && r.quota.from ? c.dim(` read from ${r.quota.from} (same login)`) : ''}`,
        usageText(r.usage),
      ]),
      ['ACCOUNT', 'QUOTA', `USAGE (${USAGE_DAYS}d)`],
    ),
  )
  for (const r of rows) {
    if (r.quota.status === 'unavailable' && r.quota.detail) io.out(c.dim(`${r.ref}: ${r.quota.detail}`))
    if (r.quota.status === 'ok' && r.quota.fetchError)
      io.out(c.dim(`${r.ref}: the latest check failed: ${r.quota.fetchError}`))
  }
  // Suggest a setup only where it would help: the Family has one and its plan can be applied.
  const off = new Set(
    rows
      .filter((r) => r.quota.status === 'unavailable' && r.quota.reason === 'not-enabled')
      .map((r) => r.ref.slice(0, r.ref.indexOf(':'))),
  )
  if (off.size)
    for (const s of await rt.quotaSetups())
      if (off.has(s.family) && s.plan.status === 'ready')
        io.out(
          c.cyan(
            `\nTurn on ${s.family} quota with \`sideby quota setup ${s.family}\` (shows the change first).`,
          ),
        )
  return 0
}

/** One window as the Limit Reset plan lists it: its name, used percent and own reset time. */
function resetWindowLine(
  w: QuotaWindow,
  now: Date,
  resetWhen: (iso: string, now: number, lang: 'en' | 'zh') => string,
): string {
  const label = w.name ? `${w.name} ${w.label}` : w.label
  const passed = Date.parse(w.resetsAt) <= now.getTime()
  return `  ${label.padEnd(8)} ${String(Math.round(w.usedPercent)).padStart(3)}% used · ${
    passed ? 'reset time passed' : `resets ${resetWhen(w.resetsAt, now.getTime(), 'en')}`
  }`
}

/**
 * `sideby quota reset <account> [--yes] [--operation <id>] [--open] [--json]` (spec §3.40, ADR-0072): use a Limit
 * Reset. Where the Host can spend one (Codex) it shows the plan, read from the Host now, and exits 10; `--yes` spends
 * one, which cannot be undone. Where only the vendor's page can (Claude Code) it prints the page, and `--open` opens
 * it. A spend that got no final answer fails with the `operationId` to retry.
 */
export async function cmdQuotaReset(a: ParsedArgs, io: Io, runtime?: Runtime): Promise<number> {
  const usage =
    'usage: sideby quota reset <account> [--yes] [--operation <id>] [--open [--profile <browser user>]] [--json]'
  const ref = a.positionals[1]
  if (!ref || a.positionals.length !== 2 || a.rest.length || a.flags.has('refresh'))
    throw new UsageError(usage)
  const operation = a.flags.get('operation') as string | undefined
  // Which Chrome browser user `--open` opens the page in (folder, name or Google account); without it, the Account's own.
  const profile = a.flags.get('profile') as string | undefined
  if (profile !== undefined && !a.flags.has('open'))
    throw new UsageError(
      `--profile chooses the browser user that --open opens the page in; add --open\n${usage}`,
    )
  const asJson = a.flags.has('json')
  const [
    rt,
    { LimitResetError, pruneLimitResetRecords },
    { limitResetOffer, QUOTA_LONG_WARN_PERCENT, QUOTA_WARN_PERCENT },
    { resetWhen },
    { clock, quotaText },
  ] = await Promise.all([
    runtime ? Promise.resolve(runtime) : createRuntime(),
    import('../core/limit-reset.ts'),
    import('../core/quota-levels.ts'),
    import('../panel/page-logic.ts'),
    import('./format.ts'),
  ])
  const now = rt.readContext().now
  await pruneLimitResetRecords(rt.paths.stateDir, now).catch(() => {})
  const account = await rt.resolve(ref)
  const kind = rt.limitResetKind(account)
  const f = rt.families.get(account.family)!
  if (kind?.kind === 'page') {
    if (a.flags.has('yes') || operation !== undefined)
      throw new UserError(
        `${f.title} cannot use a limit reset from the command line, so there is nothing to confirm; it is used on ${kind.url} (open it with \`sideby quota reset ${account.ref} --open\`)`,
        { code: 'no-limit-reset' },
      )
    const [quota, st] = await Promise.all([rt.quota(account), rt.status(account)])
    const offer = limitResetOffer(quota.status === 'ok' ? quota : null, 'page', now.getTime(), {
      short: QUOTA_WARN_PERCENT,
      long: QUOTA_LONG_WARN_PERCENT,
    })
    const tight = quota.status === 'ok' ? (offer?.tight ?? []).map((i) => quota.windows[i]!) : []
    const opened = a.flags.has('open')
      ? await (await import('../core/browser-profiles.ts')).openVendorPage(rt, account, profile)
      : undefined
    const who = st.identity?.email
    const message = `${f.title} cannot use a limit reset from the command line: it is used on the vendor's page, and then applies to ${f.title} too. sideby cannot see whether ${account.ref} holds one.`
    if (asJson) {
      json(io, {
        account: account.ref,
        outcome: 'open-vendor-page',
        url: kind.url,
        opened: Boolean(opened),
        ...(opened?.profile ? { profile: opened.profile } : {}),
        ...(who ? { identity: { email: who, ...(st.identity?.org ? { org: st.identity.org } : {}) } } : {}),
        tight: tight.map((w) => ({
          label: w.label,
          ...(w.name ? { name: w.name } : {}),
          usedPercent: w.usedPercent,
          resetsAt: w.resetsAt,
        })),
        message,
      })
      return 0
    }
    io.out(message)
    io.out(`  ${c.bold(kind.url)}`)
    io.out(
      who
        ? `Check that the page is signed in as ${who} (${account.ref}): a reset used there belongs to the login of the page.`
        : `Check that the page is signed in as the login of ${account.ref}: a reset used there belongs to the login of the page.`,
    )
    if (tight.length) {
      io.out('Windows that are tight now:')
      for (const w of tight) io.out(resetWindowLine(w, now, resetWhen))
    }
    io.out(
      opened
        ? `${c.green('✓')} Opened it${opened.profile ? ` in the browser user ${opened.profile.name}` : ' in your browser'}. Run \`sideby quota ${account.ref} --refresh\` after using one.`
        : c.cyan(`Open it with \`sideby quota reset ${account.ref} --open\`.`),
    )
    return 0
  }
  if (a.flags.has('open')) {
    if (!f.limitReset?.vendorPage)
      throw new UserError(
        `--open is for an account whose limit reset is used on the vendor's page (Claude Code); for ${account.ref} run \`sideby quota reset ${account.ref}\``,
        { code: 'no-vendor-page' },
      )
    // A Family whose Host can use one and that has a vendor page too: `--open` only opens the page, and uses nothing.
    const opened = await (await import('../core/browser-profiles.ts')).openVendorPage(rt, account, profile)
    const message = `Opened ${opened.url}${opened.profile ? ` in the browser user ${opened.profile.name}` : ' in your browser'}: the vendor's page for the limit resets of ${account.ref}. Nothing was used from here; to use one through ${f.title} itself, run \`sideby quota reset ${account.ref}\`.`
    if (asJson)
      json(io, {
        account: account.ref,
        outcome: 'open-vendor-page',
        url: opened.url,
        opened: true,
        ...(opened.profile ? { profile: opened.profile } : {}),
        message,
      })
    else io.out(`${c.green('✓')} ${message}`)
    return 0
  }
  const planLines = (plan: LimitResetPlan): string[] => {
    const q = plan.quota
    const stock = plan.limitResets
    return [
      c.bold(`Use a limit reset for ${plan.account}`),
      ...(plan.sameLogin.length ? [`  Also applies to: ${plan.sameLogin.join(', ')} (same login)`] : []),
      ...(plan.via !== plan.account ? [`  Sent through: ${plan.via}`] : []),
      ...(q.status === 'ok'
        ? q.windows.map((w) => resetWindowLine(w, now, resetWhen))
        : [`  quota: ${q.detail ?? q.reason}`]),
      stock
        ? `  Limit resets: ${stock.available} available${
            plan.expectedAfter !== undefined ? ` → ${plan.expectedAfter} expected afterwards` : ''
          } · ${stock.nextExpiresAt ? `the next one expires ${clock(stock.nextExpiresAt, now)}` : 'expiry unknown'}`
        : '  Limit resets: unknown',
      '',
      plan.message,
    ]
  }
  if (!a.flags.has('yes')) {
    if (operation !== undefined) throw new UsageError(`--operation goes with --yes; ${usage}`)
    const plan = await rt.limitResetPlan(account)
    if (asJson) json(io, { confirmationRequired: plan.canUse, ...plan })
    else {
      for (const l of planLines(plan)) io.out(l)
      io.out(
        plan.canUse
          ? c.cyan(
              `\nConfirm with \`sideby quota reset ${account.ref} --yes --operation ${plan.operationId}\`. It cannot be undone.`,
            )
          : c.yellow(`\nNot possible now: ${plan.blocked}.`),
      )
    }
    // 10: the plan is shown and waits for the user's yes (spec §3.9); agents ask before adding --yes.
    return plan.canUse ? EXIT_PREVIEW : 1
  }
  let operationId = operation
  if (operationId === undefined) {
    // `--yes` alone: the plan is read first, so a spend never goes out on old numbers. An earlier attempt of this
    // login that got no final answer is the plan's operation, and is asked again with its own key.
    const plan = await rt.limitResetPlan(account)
    if (!asJson) for (const l of planLines(plan)) io.out(l)
    if (!plan.canUse || !plan.operationId)
      throw new LimitResetError(
        `${plan.blocked ?? 'this limit reset cannot be used now'}; nothing was sent`,
        {
          code: 'cannot-use',
        },
      )
    operationId = plan.operationId
    if (!asJson) io.out('')
  }
  const r = await rt.limitResetUse(account, operationId)
  const used = r.outcome === 'reset' || r.outcome === 'already-done'
  if (asJson) json(io, r)
  else {
    io.out(`${used ? c.green('✓') : c.yellow('•')} ${r.message}`)
    if (r.quota) io.out(`${c.bold(r.account)}  ${quotaText(r.quota, new Date())}`)
  }
  return used ? 0 : 1
}

async function cmdQuotaSetup(a: ParsedArgs, io: Io, sub: 'setup' | 'teardown'): Promise<number> {
  const familyId = a.positionals[1]
  if (!familyId)
    throw new UsageError(`usage: sideby quota ${sub} <family>${sub === 'setup' ? ' [--yes]' : ''}`)
  const rt = await createRuntime()
  return runSetup(a, io, rt, 'quota', sub, familyId, rt.quotaSetup(familyId))
}

/** `sideby quota|handoff setup|teardown <family>`: show the change, apply it only with --yes (exit 10 before). */
async function runSetup(
  a: ParsedArgs,
  io: Io,
  rt: Runtime,
  command: 'quota' | 'handoff' | 'unattended',
  sub: 'setup' | 'teardown',
  familyId: string,
  setup: ReturnType<Runtime['quotaSetup']>,
): Promise<number> {
  if (sub === 'teardown') {
    const r = await setup.teardown()
    if (a.flags.has('json')) json(io, { family: familyId, ...r })
    else {
      io.out(`${r.ok ? c.green('✓') : c.red('✗')} ${r.message}`)
      if (r.diff) io.out(r.diff)
    }
    return r.ok ? 0 : 1
  }
  const plan = await setup.plan()
  const apply = a.flags.has('yes')
  if (plan.status !== 'ready' || !apply) {
    if (a.flags.has('json')) json(io, { family: familyId, applied: false, plan })
    else {
      io.out(plan.message)
      if (plan.status === 'ready') {
        // An upgrade's message already says what the one added key does; the summary describes the first setup.
        io.out(
          `\n${plan.upgrade ? '' : `${setup.summary}\n`}Change to ${tildify(plan.file, rt.paths.home)}:\n`,
        )
        io.out(plan.diff)
        io.out(
          c.cyan(
            `\nApply it with \`sideby ${command} setup ${familyId} --yes\`; undo any time with \`sideby ${command} teardown ${familyId}\`.`,
          ),
        )
      }
    }
    // 10: the change is shown and waits for the user's yes (spec §3.9); agents ask before adding --yes.
    return plan.status === 'blocked' ? 1 : plan.status === 'ready' ? EXIT_PREVIEW : 0
  }
  const after = await setup.apply()
  if (a.flags.has('json')) json(io, { family: familyId, applied: after.status === 'enabled', plan: after })
  else io.out(`${after.status === 'enabled' ? c.green('✓') : c.red('✗')} ${after.message}`)
  return after.status === 'enabled' ? 0 : 1
}

/** `sideby handoff status` (spec §3.17): what Auto Handoff still needs, with the commands to run. */
async function cmdHandoffStatus(a: ParsedArgs, io: Io): Promise<number> {
  const [rt, { handoffStatus }, { handoffRulesView }] = await Promise.all([
    createRuntime(),
    import('../core/handoff-status.ts'),
    import('../core/handoff-rules.ts'),
  ])
  const st = await handoffStatus(rt)
  if (a.flags.has('json')) {
    const { handoffOverview } = await import('../core/handoff-overview.ts')
    const overview = await handoffOverview(rt)
    json(io, { ...st, apiUndecided: (await handoffRulesView(rt, overview)).apiUndecided, overview })
    return 0
  }
  const { table } = await import('./format.ts')
  io.out(
    `Auto Handoff: ${st.auto ? c.green('on') : c.yellow('off')} (same family ${st.sameFamily ? 'on' : 'off'}; brief at ${st.prepareAt}%, hand over at ${st.threshold}%)`,
  )
  if (st.sideby.problem) io.out(c.red(`sideby on PATH: ${st.sideby.problem}`))
  if ((await handoffRulesView(rt)).apiUndecided) io.out(c.yellow(API_UNDECIDED))
  io.out(c.dim('Every rule in plain words: `sideby handoff rules`.'))
  if (st.families.length)
    io.out(
      `\n${table(
        st.families.map((f) => [
          c.bold(f.family),
          f.starts.length ? f.starts.join(', ') : c.dim('takes over only'),
          f.ready ? c.green('ready') : f.starts.length ? c.yellow('not yet') : c.dim('—'),
          f.order.policy === 'order' ? f.order.order.join(' → ') : c.dim('by quota'),
        ]),
        ['FAMILY', 'STARTS', 'STATE', 'ORDER'],
      )}`,
    )
  for (const f of st.families) {
    for (const p of f.problems) io.out(c.yellow(`${f.family}: ${p}`))
    for (const n of f.notes) io.out(c.dim(`${f.family}: ${n}`))
  }
  for (const chat of st.chats)
    io.out(
      c.yellow(
        `${chat.project ? `${chat.project}: ` : ''}${
          chat.state === 'waiting'
            ? `Orca chat ${chat.reason === 'login' ? 'signed out' : 'at its limit'} in ${chat.account}: no other Claude account can take over now. It goes on by itself as soon as one can${chat.reason === 'login' ? `, or sign in again with \`sideby login ${chat.account}\`` : ''} (Claude session ${chat.sessionId})`
            : `Orca chat handed over from ${chat.from} to ${chat.account}, but Orca did not start it again: send any message in it (Claude session ${chat.sessionId})`
        }`,
      ),
    )
  if (st.orcaClaudeAccounts)
    io.out(
      'Orca has Claude accounts of its own. If "Switch accounts automatically" is on in Orca (Settings > AI Provider Accounts), Orca and sideby may both act on one chat at a limit: turn it off there, or keep it for other AIs and pause the Claude accounts.',
    )
  if (st.nextSteps.length) {
    io.out('\nNext:')
    for (const [i, step] of st.nextSteps.entries()) io.out(`  ${i + 1}. ${step}`)
  }
  return 0
}

/** `sideby handoff rules` (spec §3.17 "接力规则"): every rule in effect, in plain words, and how to change each. */
async function cmdHandoffRules(a: ParsedArgs, io: Io): Promise<number> {
  const [rt, { handoffRulesView }] = await Promise.all([createRuntime(), import('../core/handoff-rules.ts')])
  const view = await handoffRulesView(rt)
  if (a.flags.has('json')) {
    json(io, view)
    return 0
  }
  io.out(
    `Auto Handoff: ${view.auto ? c.green('on') : c.yellow('off')}${view.auto ? '' : c.dim(' (these rules apply once it is on)')}`,
  )
  if (view.apiUndecided) io.out(c.yellow(`\n${API_UNDECIDED}`))
  io.out('')
  for (const [i, r] of view.rules.entries()) {
    io.out(`${String(i + 1).padStart(2)}. ${r.text}`)
    const change = ruleCommand(r)
    if (change) io.out(c.dim(`    change: ${change}`))
  }
  if (view.takeover.length) {
    io.out('\nIf a handoff started now:')
    for (const t of view.takeover) io.out(`  ${t.ref} → ${decisionText(t.decision)}`)
  }
  return 0
}

const API_UNDECIDED =
  'API accounts no longer take over by default: they are billed per use. Keep them as the last resort with `sideby config set handoff.api true --yes`, or say no with `sideby config set handoff.api false --yes`.'

/** The command that changes a rule, or null for a fixed one. */
function ruleCommand(r: HandoffRule): string | null {
  const set = (key: string, v: string) => `sideby config set handoff.${key} ${v} --yes`
  switch (r.id) {
    case 'when':
      return `${set('threshold', '<percent>')}; ${set('prepareAt', '<percent>')}; ${set('adaptive', String(!r.params.adaptive))}`
    case 'takeover':
      return `follows the threshold: ${set('threshold', '<percent>')}`
    case 'wait':
      return set('waitIfResetWithinMinutes', '<minutes>')
    case 'sameFamily':
    case 'otherFamilies':
    case 'api':
      return (
        set(r.id, String(!r.params.on)) +
        (r.id === 'otherFamilies' ? `; ${set('familyOrder', '\'["codex","grok"]\'')}` : '')
      )
    case 'organization':
      return set('crossOrganization', '\'["<account>"]\'')
    case 'order':
      return `sideby handoff enable --order ${r.params.family}=<account,account>`
    case 'countdown':
      return set('countdownSeconds', '<seconds>')
    default:
      return null
  }
}

function decisionText(d: HandoffDecision): string {
  if (d.kind === 'pick') return d.ref
  if (d.kind === 'wait') return `waits for the reset at ${new Date(d.until).toLocaleTimeString()}`
  return d.earliestReset
    ? `none now (${d.reason}); ${d.earliestReset.ref} is back at ${new Date(d.earliestReset.at).toLocaleTimeString()}`
    : `none (${d.reason})`
}

function intFlag(a: ParsedArgs, name: string): number | undefined {
  const v = a.flags.get(name)
  if (v === undefined) return undefined
  const n = Number(v)
  if (typeof v !== 'string' || !Number.isInteger(n) || n < 0)
    throw new UsageError(`--${name} takes a whole number, for example --${name} 95`)
  return n
}

/** The `enable`/`disable` command line for `change`, to repeat with --yes. */
function switchCommand(sub: 'enable' | 'disable', change: HandoffChange): string {
  const parts = [`sideby handoff ${sub}`]
  if (change.sameFamily === true) parts.push('--same-family')
  if (change.sameFamily === false) parts.push('--no-same-family')
  if (change.otherFamilies === true) parts.push('--other-ai')
  if (change.otherFamilies === false) parts.push('--no-other-ai')
  if (change.familyOrder) parts.push(`--ai-order ${change.familyOrder.join(',')}`)
  if (change.api === true) parts.push('--api')
  if (change.api === false) parts.push('--no-api')
  for (const o of change.orders ?? []) parts.push(`--order ${o.family}=${o.order.join(',')}`)
  if (change.prepareAt !== undefined) parts.push(`--prepare-at ${change.prepareAt}`)
  if (change.threshold !== undefined) parts.push(`--threshold ${change.threshold}`)
  if (change.waitIfResetWithinMinutes !== undefined)
    parts.push(`--wait-minutes ${change.waitIfResetWithinMinutes}`)
  if (change.countdownSeconds !== undefined) parts.push(`--countdown ${change.countdownSeconds}`)
  return parts.join(' ')
}

/** `sideby handoff enable|disable` (spec §3.17): show the config change (exit 10), write it with --yes. */
async function cmdHandoffSwitch(a: ParsedArgs, io: Io, sub: 'enable' | 'disable'): Promise<number> {
  const { configureHandoff, handoffStatus } = await import('../core/handoff-status.ts')
  const change: HandoffChange = { auto: sub === 'enable' }
  if (sub === 'enable') {
    if (a.flags.has('same-family')) change.sameFamily = true
    if (a.flags.has('no-same-family')) change.sameFamily = false
    if (a.flags.has('other-ai')) change.otherFamilies = true
    if (a.flags.has('no-other-ai')) change.otherFamilies = false
    if (a.flags.has('api')) change.api = true
    if (a.flags.has('no-api')) change.api = false
    const aiOrder = a.flags.get('ai-order')
    if (aiOrder === true) throw new UsageError('--ai-order takes families, for example --ai-order codex,grok')
    if (typeof aiOrder === 'string')
      change.familyOrder = aiOrder
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
    const order = a.flags.get('order')
    if (typeof order === 'string') {
      const eq = order.indexOf('=')
      if (eq <= 0)
        throw new UsageError(
          '--order takes <family>=<account,account>, for example --order claude=codex001,cc002',
        )
      change.orders = [
        {
          family: order.slice(0, eq),
          order: order
            .slice(eq + 1)
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
        },
      ]
    }
    const nums = {
      prepareAt: 'prepare-at',
      threshold: 'threshold',
      waitIfResetWithinMinutes: 'wait-minutes',
      countdownSeconds: 'countdown',
    } as const
    for (const [key, flag] of Object.entries(nums)) {
      const n = intFlag(a, flag)
      if (n !== undefined) change[key as keyof typeof nums] = n
    }
  }
  const rt = await createRuntime()
  const r = await configureHandoff(rt, change, { apply: a.flags.has('yes') })
  const nextSteps =
    r.applied && sub === 'enable' ? (await handoffStatus(await createRuntime())).nextSteps : []
  if (a.flags.has('json')) {
    json(io, { applied: r.applied, file: r.file, diff: r.diff, settings: r.settings, nextSteps })
  } else if (!r.changed)
    io.out(`Auto Handoff is already ${sub === 'enable' ? 'set that way' : 'off'}; nothing to change.`)
  else if (!r.applied) {
    io.out(`Change to ${tildify(r.file, rt.paths.home)}:\n\n${r.diff}`)
    if (sub === 'enable' && r.settings.api)
      io.out(
        c.yellow(
          'API accounts are billed per use and sideby does not cap spending; set a limit in the provider’s console.',
        ),
      )
    if (sub === 'enable' && r.settings.sameFamily)
      io.out(
        c.yellow(
          'Same-family hand-over moves work between subscriptions of one vendor; vendors may act on that.',
        ),
      )
    io.out(c.cyan(`\nApply it with \`${switchCommand(sub, change)} --yes\`.`))
  } else {
    io.out(`${c.green('✓')} Auto Handoff is ${sub === 'enable' ? 'on' : 'off'}.`)
    if (nextSteps.length) {
      io.out('Still to do:')
      for (const [i, step] of nextSteps.entries()) io.out(`  ${i + 1}. ${step}`)
    }
  }
  // 10: the change is shown and waits for the user's yes, as for `quota setup`.
  return r.changed && !r.applied ? EXIT_PREVIEW : 0
}

/** `sideby handoff ready|setup|teardown` (spec §3.17). */
export async function cmdHandoff(a: ParsedArgs, io: Io): Promise<number> {
  const sub = a.positionals[0]
  if (sub === 'setup' || sub === 'teardown') {
    const familyId = a.positionals[1]
    if (!familyId)
      throw new UsageError(`usage: sideby handoff ${sub} <family>${sub === 'setup' ? ' [--yes]' : ''}`)
    const rt = await createRuntime()
    return runSetup(a, io, rt, 'handoff', sub, familyId, rt.handoffSetup(familyId))
  }
  if (sub === 'status') return cmdHandoffStatus(a, io)
  if (sub === 'rules') return cmdHandoffRules(a, io)
  if (sub === 'enable' || sub === 'disable') return cmdHandoffSwitch(a, io, sub)
  if (sub !== 'ready')
    throw new UsageError(
      'usage: sideby handoff status | rules | enable [--same-family] [--other-ai] [--ai-order <family,…>] [--api] [--order <family>=<acct,…>] [--threshold n] [--prepare-at n] [--yes] | disable [--yes] | ready [--to <account>] [--brief <file>] | setup|teardown <family> [--yes]',
    )
  const flag = a.flags.get('brief')
  const brief = typeof flag === 'string' ? flag : undefined
  const toFlag = a.flags.get('to')
  if (toFlag === true) throw new UsageError('usage: sideby handoff ready --to <account> [--brief <file>]')
  const [rt, { explain, readyDecision }, { requestHandoff }] = await Promise.all([
    createRuntime(),
    import('../core/handoff-run.ts'),
    import('../core/handoff-chain.ts'),
  ])
  // An Account or a short command; resolve() says what to do when there is no such Account.
  const to = toFlag === undefined ? undefined : (await rt.resolve(toFlag)).ref
  const decision = await readyDecision(rt, process.env, to)
  if (decision && decision.kind !== 'pick')
    throw new UserError(
      to
        ? `cannot hand over to ${to}: ${explain(decision)}; keep working in this account or pick another with --to`
        : `nothing can take over now: ${explain(decision)}; keep working in this account`,
      { code: 'no-pick' },
    )
  let request: Awaited<ReturnType<typeof requestHandoff>>
  try {
    request = await requestHandoff(process.env, brief, to)
  } catch (err) {
    throw new UserError(
      `cannot read the brief ${brief}: ${(err as Error).message}; check the path and retry`,
      {
        code: 'brief-unreadable',
      },
    )
  }
  if (!request)
    throw new UserError(
      'not inside a session sideby started with Auto Handoff; set `handoff.auto` in the config and start the account with sideby (`sideby run`, a short command), or use `sideby next <family>`',
      { code: 'not-in-handoff-run' },
    )
  // The account that will really take over; `sideby next` cannot tell, it does not know the chain.
  const next = decision?.kind === 'pick' ? decision.ref : undefined
  if (a.flags.has('json'))
    json(io, {
      requested: true,
      ...(next ? { next } : {}),
      ...(request.brief ? { brief: request.brief } : {}),
      ...(request.now ? { now: true } : {}),
    })
  else if (request.now)
    io.out(`This session was standing still; ${next ?? 'the next account'} takes over now.`)
  else
    io.out(
      `${next ? `${next} takes over` : 'The next account starts'} when this turn ends; finish the turn now.`,
    )
  return 0
}

export async function cmdPlugins(a: ParsedArgs, io: Io): Promise<number> {
  const rt = await createRuntime()
  if (a.positionals.length) {
    const [action, target, ...extra] = a.positionals
    if (!target || extra.length || a.rest.length || !['new', 'check'].includes(action!))
      throw new UsageError('Use sideby plugins new <id> or sideby plugins check <id|path>.')
    const { join, isAbsolute } = await import('node:path')
    const { expandUserPath } = await import('../core/paths.ts')
    const dirs = (rt.config.pluginDirs ?? [rt.paths.userPluginsDir]).map(
      (p) => expandUserPath(p, rt.paths.home) ?? p,
    )
    if (action === 'new') {
      const { scaffoldPlugin } = await import('../plugins/scaffold.ts')
      const result = await scaffoldPlugin({ id: target, dir: dirs[0] ?? rt.paths.userPluginsDir })
      if (a.flags.has('json')) json(io, result)
      else io.out(`Created ${result.dir}. Fill in the TODOs, then run sideby plugins check ${target}.`)
      return 0
    }
    const { checkPlugin } = await import('../plugins/check.ts')
    const { access } = await import('node:fs/promises')
    let dir = target
    if (!isAbsolute(target) && !target.includes('/') && !target.startsWith('.')) {
      dir = join(dirs[0] ?? rt.paths.userPluginsDir, target)
      for (const root of dirs)
        if (
          await access(join(root, target)).then(
            () => true,
            () => false,
          )
        ) {
          dir = join(root, target)
          break
        }
    }
    const result = await checkPlugin({ dir })
    if (a.flags.has('json')) json(io, result)
    else {
      io.out(result.ok ? 'OK' : result.problems.map((p) => `${p.message}: ${p.fix}`).join('\n'))
      io.out('Plugins run as you, with your permissions. Only load plugins you trust.')
    }
    return result.ok ? 0 : 1
  }
  if (a.flags.has('json'))
    // Plugin settings can hold tokens: report which keys are set, never their values.
    json(io, {
      plugins: rt.plugins.map(({ config, ...p }) => ({ ...p, configKeys: Object.keys(config).sort() })),
      errors: [...rt.pluginErrors],
    })
  else {
    const { table } = await import('./format.ts')
    io.out(
      table(
        rt.plugins.map((p) => [
          c.bold(p.name),
          p.version,
          p.source === 'builtin' ? 'built-in' : tildify(p.source, rt.paths.home),
          [...p.families, ...(p.name === rt.projectCategoriesFrom ? ['project categories'] : [])].join(
            ', ',
          ) || c.dim('hooks'),
        ]),
        ['PLUGIN', 'VERSION', 'SOURCE', 'PROVIDES'],
      ),
    )
    for (const e of rt.pluginErrors) io.err(c.red(`✗ ${e.where}: ${e.message}`))
    io.out(c.dim('\nPlugins run as you, with your permissions. Only load plugins you trust.'))
  }
  return rt.pluginErrors.length ? 1 : 0
}

export async function cmdShellInit(a: ParsedArgs, io: Io): Promise<number> {
  if (a.positionals[0] === 'setup') return cmdShellSetup(a, io)
  const { SHELLS } = await import('../core/shell-init.ts')
  const shell = a.positionals[0]
  const write = a.flags.has('write')
  const usage = 'usage: sideby shell-init zsh|bash  |  sideby shell-init [zsh|bash] --write'
  if (a.positionals.length > 1 || (shell === undefined && !write)) throw new UsageError(usage)
  if (shell !== undefined && !SHELLS.includes(shell as Shell)) throw new UsageError(usage)
  const rt = await createRuntime()
  if (!write) {
    io.out((await rt.shellInitScript(shell as Shell)).replace(/\n$/, ''))
    return 0
  }
  const configured = SHELLS.filter((s) => rt.config.shellInitFile?.[s])
  const wanted = shell ? [shell as Shell] : configured
  const missing = shell && !configured.includes(shell as Shell) ? shell : wanted.length ? null : 'zsh'
  if (missing)
    throw new UserError(
      `no shellInitFile.${missing} in ${tildify(rt.paths.configFile, rt.paths.home)}; add for example "shellInitFile": { "${missing}": "~/.config/sideby/shell-init.${missing}" }`,
    )
  const files = await rt.writeShellInitFiles(wanted)
  printShellInitWrites(io, files, rt.paths.home)
  return files.every((f) => f.ok) ? 0 : 1
}

/**
 * `sideby shell-init setup [zsh|bash] [--yes|--undo]` (spec §3.13, ADR-0036): shows the line it would add to the rc
 * file and exits 10, adds it with --yes, or takes out exactly what it added with --undo.
 */
async function cmdShellSetup(a: ParsedArgs, io: Io): Promise<number> {
  const { SHELLS } = await import('../core/shell-init.ts')
  const [, given, ...extra] = a.positionals
  if (extra.length || (given !== undefined && !SHELLS.includes(given as Shell)) || a.flags.has('write'))
    throw new UsageError('usage: sideby shell-init setup [zsh|bash] [--yes|--undo] [--json]')
  const { applyShellSetup, setupBlock, shellSetupStatus, userShell } = await import('../core/shell-setup.ts')
  const rt = await createRuntime()
  const shell = (given as Shell | undefined) ?? userShell(rt.env)
  const home = rt.paths.home
  const undo = a.flags.has('undo')
  const st = await shellSetupStatus(shell, home, rt.env, rt.config.shellInitFile)
  const rc = tildify(st.rc, home)
  const out = (data: object, code: number) => {
    if (a.flags.has('json')) json(io, { shell, rc, ...data })
    return code
  }
  if (!undo && st.loaded) {
    if (!a.flags.has('json')) io.out(`${c.green('✓')} new terminals already load your short commands (${rc})`)
    return out({ status: 'loaded' }, 0)
  }
  if (undo && !st.added) {
    if (!a.flags.has('json')) io.out(`${c.dim('·')} ${rc} has no line sideby added; nothing to undo`)
    return out({ status: 'not-added' }, 0)
  }
  if (!a.flags.has('yes') && !undo) {
    if (!a.flags.has('json')) {
      io.out(`New terminals do not load your short commands yet. sideby would add to the end of ${rc}:\n`)
      io.out(c.dim(setupBlock(shell).replace(/\n$/, '')))
      io.out('\nRun again with --yes to add it; `sideby shell-init setup --undo` takes it out again.')
    }
    return out({ status: 'confirm', block: setupBlock(shell) }, 10)
  }
  const r = await applyShellSetup(shell, home, rt.env, rt.config.shellInitFile, { undo })
  if (!a.flags.has('json'))
    io.out(
      r.status === 'added'
        ? `${c.green('✓')} added the line to ${rc}; it works in a new terminal window`
        : `${c.green('✓')} took sideby's line out of ${rc}`,
    )
  return out({ status: r.status }, 0)
}

/** Absolute path of this CLI's entry (`main.ts` from source, `main.js` from dist), for detached processes. */
function cliEntry(): string {
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  return fileURLToPath(new URL(`./main.${ext}`, import.meta.url))
}

function parsePort(a: ParsedArgs): number | undefined {
  const portFlag = a.flags.get('port')
  const port = typeof portFlag === 'string' ? Number(portFlag) : undefined
  if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536))
    throw new UsageError('--port must be a number between 1 and 65535')
  return port
}

// `urgent`: the Unattended page opened at its "Waiting for your OK" list (ADR-0125).
const PANEL_PAGES = new Set(['accounts', 'sessions', 'tuning', 'handoff', 'unattended', 'urgent'])

function parseUiPage(a: ParsedArgs): string | undefined {
  const v = a.flags.get('page')
  if (v === undefined) return undefined
  if (typeof v !== 'string' || !PANEL_PAGES.has(v))
    throw new UsageError('--page takes one of: accounts, sessions, tuning, handoff, unattended, urgent')
  return v
}

export async function cmdUi(a: ParsedArgs, io: Io): Promise<number> {
  const port = parsePort(a)
  const page = parseUiPage(a)
  const bg = await import('../panel/background.ts')
  const paths = resolvePaths(process.env)
  if (a.flags.has('stop')) {
    if (a.flags.size > 1) throw new UsageError('--stop takes no other options')
    const r = await bg.stopBackgroundPanel(paths)
    if (r.status === 'stopped')
      io.out(`${c.green('✓')} stopped the background panel (pid ${r.pid}, ${r.url})`)
    else if (r.status === 'not-running')
      io.out(`No background panel is running.${r.detail ? ` ${r.detail}.` : ''}`)
    else io.err(c.red(`✗ could not stop the background panel: ${r.detail}`))
    return r.status === 'failed' ? 1 : 0
  }
  if (a.flags.has('wait') && !a.flags.has('background'))
    throw new UsageError('--wait goes with --background: sideby ui --background --wait')
  if (a.flags.has(bg.DETACHED_FLAG))
    return bg.serveDetached({
      paths,
      env: process.env,
      ...(port ? { port } : {}),
      runtimeFactory: (env) => createRuntime({ env }),
      log: (s) => io.out(s),
    })
  const { openBrowser, startPanelServer } = await import('../panel/server.ts')
  const targetUrl = (url: string) => (page ? `${url.replace(/#.*$/, '')}#${page}` : url)
  if (a.flags.has('background')) {
    const r = await bg.startBackgroundPanel({
      paths,
      env: process.env,
      entry: cliEntry(),
      ...(port ? { port } : {}),
    })
    const url = targetUrl(r.url)
    io.out(
      r.reused
        ? `sideby panel is already running at ${url}`
        : `sideby panel: ${url} (in the background${r.replaced ? ', replacing the one from an older sideby' : ''}; stop it with \`sideby ui --stop\`)`,
    )
    if (!a.flags.has('no-open') && !(await openBrowser(url))) io.out(`open ${url} in your browser`)
    // Under WSL the Startup script's `wsl.exe` waits here, so WSL keeps the distribution (and the Panel) up (ADR-0055).
    if (a.flags.has('wait'))
      while ((await bg.backgroundPanelPort(paths)) !== null) await new Promise((r) => setTimeout(r, 30_000))
    return 0
  }
  const srv = await startPanelServer({
    runtimeFactory: () => createRuntime(),
    ...(port ? { port } : {}),
    open: !a.flags.has('no-open'),
    log: (s) => io.out(s),
  })
  if (srv.reused) return 0
  io.out(c.dim('Ctrl+C to stop'))
  // Like the background Panel, a Panel left running notices the end of a stretch of Unattended Mode (spec §3.37).
  const { watchUnattendedEnded } = await import('../core/unattended-ended.ts')
  const stopWatch = watchUnattendedEnded(paths, async (ctx) => {
    for (const f of await (await createRuntime()).unattendedEnded(ctx))
      io.err(`sideby: [${f.plugin}] unattended.ended failed: ${f.error}`)
  })
  await new Promise<void>((resolve) => {
    const stop = () => {
      stopWatch()
      void srv.close().then(resolve)
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  })
  return 0
}

/**
 * `sideby update --skill [--yes] [--json]` (spec §3.23): only the installed sideby skill, toward this version. It
 * never installs the CLI, also when a newer one exists (it says that update is separate), and asks no registry. The
 * new code runs it after an install, so a registry that moved meanwhile never installs a version nobody confirmed.
 */
async function cmdUpdateSkill(a: ParsedArgs, io: Io): Promise<number> {
  if (a.positionals.length || a.rest.length)
    throw new UsageError('usage: sideby update --skill [--yes] [--json]')
  const u = await import('../core/update.ts')
  const { SKILL_INSTALL } = await import('../core/skill-check.ts')
  const paths = resolvePaths(process.env)
  const asJson = a.flags.has('json')
  const plan = await u.planSkillUpdate(paths, process.env)
  const shown = u.shownPlan(plan)
  const sk = plan.skill
  // The skills tool fetches the newest skill, so a newer CLI should follow; that stays the user's own step.
  const cliLine = () => {
    if (plan.available)
      io.out(
        c.cyan(`sideby ${plan.latest} is available; updating sideby itself is separate: \`sideby update\`.`),
      )
  }
  if (!sk?.outdated || !sk.canRun) {
    if (asJson) json(io, { ...shown, updated: false })
    else {
      if (!sk) io.out(`No sideby skill is installed. To install it: ${SKILL_INSTALL}`)
      else if (!sk.outdated) io.out(`${c.green('✓')} The sideby skill is already for sideby ${plan.current}.`)
      else io.out(c.yellow(`The sideby skill is not updated by sideby: ${sk.reason}.\n  ${sk.command}`))
      cliLine()
    }
    return 0
  }
  if (!a.flags.has('yes')) {
    if (asJson) json(io, { ...shown, updated: false })
    else {
      const from = sk.installed.map((v) => v ?? 'no version').join(', ')
      io.out(`Updating the sideby skill (for ${from}) to sideby ${plan.current} runs:\n  ${sk.command}`)
      cliLine()
      io.out(c.cyan('\nRun it with `sideby update --skill --yes`.'))
    }
    return EXIT_PREVIEW
  }
  if (!asJson) io.out(c.dim(`$ ${sk.command}`))
  const r = await u.applySkillOnly(
    paths,
    sk,
    process.env,
    asJson ? undefined : (t) => process.stderr.write(t),
  )
  if (asJson) json(io, { ...shown, updated: false, skillUpdated: r?.ok ?? false, message: r?.message ?? '' })
  else {
    if (r?.ok) io.out(`${c.green('✓')} ${r.message}; agents load it in their next session.`)
    else io.err(c.red(`✗ ${r?.message}`))
    cliLine()
  }
  return r?.ok ? 0 : 1
}

/**
 * `sideby update [--yes] [--json]` (spec §3.23): asks the registry now, shows what an Update runs, and runs it with
 * `--yes` (exit 10 before). An install sideby cannot update gets the command to run and exit 1. `--skill` updates the
 * skill alone (cmdUpdateSkill).
 */
export async function cmdUpdate(a: ParsedArgs, io: Io): Promise<number> {
  if (a.positionals.length) throw new UsageError('usage: sideby update [--skill] [--yes] [--json]')
  if (a.flags.has('auto')) {
    if (a.rest.length) throw new UsageError('usage: sideby update --auto on|off [--json]')
    const auto = onOff(a.flags.get('auto'), 'usage: sideby update --auto on|off [--json]')
    const paths = resolvePaths(process.env)
    const { editConfigUpdate } = await import('../core/config.ts')
    const r = await editConfigUpdate(paths.configFile, (cur) => ({ ...cur, auto }))
    if (a.flags.has('json')) json(io, { auto, changed: r.changed })
    else io.out(`Auto Update ${auto ? 'on' : 'off'}${r.changed ? '.' : ' (unchanged).'}`)
    return 0
  }
  if (a.flags.has('skill')) return cmdUpdateSkill(a, io)
  const u = await import('../core/update.ts')
  const { SKILL_INSTALL } = await import('../core/skill-check.ts')
  const { backgroundPanelPort } = await import('../panel/background.ts')
  const paths = resolvePaths(process.env)
  const asJson = a.flags.has('json')
  const plan = await u.planUpdate(paths, process.env)
  const shown = u.shownPlan(plan)
  const sk = plan.skill
  const orcaPlan = plan.orcaPlugin
  const skillLine = (s: NonNullable<typeof sk>) =>
    s.canRun
      ? `the sideby skill (for ${s.installed.map((v) => v ?? 'no version').join(', ')}) is updated too:\n  ${s.command}`
      : `the sideby skill is not updated by sideby: ${s.reason}.\n  ${s.command}`
  const orcaLine = (o: NonNullable<typeof orcaPlan>) =>
    o.canRun
      ? `the Orca sideby-sessions plugin (for ${o.installed ?? 'unknown version'}) is updated too:\n  ${o.command}`
      : `the Orca sideby-sessions plugin is not updated by sideby: ${o.reason}.\n  ${o.command}`
  if (!plan.available) {
    // The CLI is current; an outdated skill or Orca plugin is the one thing left to update (ADR-0119).
    const skillDue = Boolean(sk?.outdated && sk.canRun)
    const orcaDue = Boolean(orcaPlan?.outdated && orcaPlan.canRun)
    if (skillDue || orcaDue) {
      if (!a.flags.has('yes')) {
        if (asJson) json(io, { ...shown, updated: false })
        else {
          io.out(`${c.green('✓')} sideby ${plan.current} is the latest version.`)
          if (skillDue && sk) io.out(`\nUpdating ${skillLine(sk)}`)
          if (orcaDue && orcaPlan) io.out(`\nUpdating ${orcaLine(orcaPlan)}`)
          io.out(c.cyan('\nRun it with `sideby update --yes`.'))
        }
        return EXIT_PREVIEW
      }
      let skillRes: { ok: boolean; message: string; busy?: boolean } | null = null
      if (skillDue && sk) {
        if (!asJson) io.out(c.dim(`$ ${sk.command}`))
        skillRes = await u.applySkillOnly(
          paths,
          sk,
          process.env,
          asJson ? undefined : (t) => process.stderr.write(t),
        )
      }
      const orcaRes =
        orcaDue && !skillRes?.busy
          ? await u.applyOrcaPluginOnly(paths, process.env, {
              packageDir: plan.method.packageDir,
              targetVersion: plan.current,
            })
          : undefined
      const orcaUpdated =
        orcaRes?.status && orcaRes.status !== 'not-installed'
          ? orcaRes.status === 'updated'
            ? true
            : orcaRes.status === 'up-to-date'
              ? undefined
              : false
          : undefined
      const ok = (skillRes ? skillRes.ok : true) && (orcaRes ? orcaRes.ok : true)
      if (asJson) {
        json(io, {
          ...shown,
          updated: false,
          ...(skillRes ? { skillUpdated: skillRes.ok, message: skillRes.message } : {}),
          ...(orcaRes?.status && orcaRes.status !== 'not-installed'
            ? { orcaPluginStatus: orcaRes.status }
            : {}),
          ...(orcaUpdated === undefined ? {} : { orcaPluginUpdated: orcaUpdated }),
          ...(orcaRes?.message ? { orcaPluginMessage: orcaRes.message } : {}),
          ...(orcaRes?.command ? { orcaPluginApprovalCommand: orcaRes.command } : {}),
          ...(orcaRes?.details ? { orcaPluginApprovalDetails: orcaRes.details } : {}),
          ...(!skillRes && orcaRes?.message ? { message: orcaRes.message } : {}),
        })
      } else {
        if (skillRes) {
          if (skillRes.ok)
            io.out(`${c.green('✓')} ${skillRes.message}; agents load it in their next session.`)
          else io.err(c.red(`✗ ${skillRes.message}`))
        }
        if (orcaRes) {
          if (orcaRes.ok) io.out(`${c.green('✓')} ${orcaRes.message}.`)
          else io.err(c.yellow(`! ${orcaRes.message}`))
        }
      }
      return ok ? 0 : 1
    }
    if (asJson) json(io, { ...shown, updated: false })
    else {
      io.out(`${c.green('✓')} sideby ${plan.current} is the latest version.`)
      if (sk?.outdated) io.out(c.yellow(skillLine(sk)))
      if (orcaPlan && (orcaPlan.outdated || orcaPlan.sourceMoved)) io.out(c.yellow(orcaLine(orcaPlan)))
    }
    return 0
  }
  if (!plan.canRun) {
    if (asJson) json(io, { ...shown, updated: false })
    else {
      io.out(
        `sideby ${c.bold(plan.latest)} is available (you have ${plan.current}). What changed: ${plan.releaseNotes}`,
      )
      io.err(
        c.yellow(`sideby cannot update itself: ${plan.method.reason}. Run it yourself:\n  ${plan.command}`),
      )
    }
    return 1
  }
  if (!a.flags.has('yes')) {
    if (asJson) json(io, { ...shown, updated: false })
    else {
      io.out(
        `sideby ${c.bold(plan.latest)} is available (you have ${plan.current}). What changed: ${plan.releaseNotes}`,
      )
      io.out(`\nUpdating runs:\n  ${plan.command}`)
      if (sk?.outdated) io.out(`Then ${skillLine(sk)}`)
      if (orcaPlan) io.out(`Then ${orcaLine(orcaPlan)}`)
      io.out(c.cyan('\nRun it with `sideby update --yes`.'))
    }
    return EXIT_PREVIEW
  }
  if (!asJson) io.out(c.dim(`$ ${plan.command}`))
  const r = await u.applyUpdate(paths, plan, process.env, {
    ...(asJson ? {} : { onOutput: (text: string) => process.stderr.write(text) }),
    panelPort: () => backgroundPanelPort(paths),
  })
  if (asJson) {
    json(io, {
      ...shown,
      updated: r.ok,
      message: r.message,
      restartedPanel: r.restartedPanel,
      refreshedApp: r.refreshedApp,
      ...(r.refreshedAutostart === undefined ? {} : { refreshedAutostart: r.refreshedAutostart }),
      ...(r.orcaPluginStatus === undefined ? {} : { orcaPluginStatus: r.orcaPluginStatus }),
      ...(r.orcaPluginUpdated === undefined ? {} : { orcaPluginUpdated: r.orcaPluginUpdated }),
      ...(r.orcaPluginMessage === undefined ? {} : { orcaPluginMessage: r.orcaPluginMessage }),
      ...(r.orcaPluginApprovalCommand === undefined
        ? {}
        : { orcaPluginApprovalCommand: r.orcaPluginApprovalCommand }),
      ...(r.orcaPluginApprovalDetails === undefined
        ? {}
        : { orcaPluginApprovalDetails: r.orcaPluginApprovalDetails }),
      skill: SKILL_INSTALL,
      ...(r.skillUpdated === undefined ? {} : { skillUpdated: r.skillUpdated }),
      ...(r.skillMessage === undefined ? {} : { skillMessage: r.skillMessage }),
      ...(r.ok ? {} : { output: r.output }),
    })
    return r.ok ? 0 : 1
  }
  if (!r.ok) {
    io.err(c.red(`✗ ${r.message}`))
    return 1
  }
  io.out(`${c.green('✓')} ${r.message}.`)
  if (r.restartedPanel)
    io.out('  The background panel is restarting with the new version; open pages reload by themselves.')
  if (r.refreshedApp) io.out('  The desktop app now starts the new version and shows its icon.')
  if (r.refreshedAutostart) io.out('  The login item now starts the new version.')
  else if (r.refreshedAutostart === false)
    io.out('  The login item could not be pointed at the new version; run `sideby autostart` to see why.')
  if (r.orcaPluginUpdated) io.out('  The Orca sideby-sessions plugin was updated too.')
  else if (r.orcaPluginUpdated === false && r.orcaPluginMessage) io.err(c.yellow(`  ${r.orcaPluginMessage}`))
  io.out(
    '  A `sideby ui` running in a terminal and sessions already running keep the old version until you restart them.',
  )
  if (r.skillUpdated) io.out('  The sideby skill was updated too; agents load it in their next session.')
  else if (r.skillUpdated === false) io.err(c.yellow(`  ${r.skillMessage}`))
  else if (sk?.outdated) io.out(c.yellow(`  ${skillLine(sk)}`))
  else if (!sk) io.out(`  If you use the sideby skill, install it with: ${SKILL_INSTALL}`)
  return 0
}

/** The internal `sideby update-check` the CLI starts detached: one Update Check, then Auto Update if it is on. */
export async function cmdUpdateCheck(_a: ParsedArgs, _io: Io): Promise<number> {
  const { backgroundCheck } = await import('../core/update.ts')
  const { loadConfig } = await import('../core/config.ts')
  const { backgroundPanelPort } = await import('../panel/background.ts')
  const paths = resolvePaths(process.env)
  const config = await loadConfig(paths.configFile).catch(() => ({}))
  await backgroundCheck(paths, process.env, config, () => backgroundPanelPort(paths))
  return 0
}

/**
 * `sideby local [on|off]` (ADR-0024): which side the global `sideby` runs, and a switch between the newest Local
 * Build (`pnpm local` builds it) and the npm package. Shows the change first and exits 10 without `--yes`.
 */
export async function cmdLocal(a: ParsedArgs, io: Io): Promise<number> {
  const usage = 'usage: sideby local [on|off] [--yes] [--json]'
  const sub = a.positionals[0]
  if (a.positionals.length > 1 || (sub !== undefined && sub !== 'on' && sub !== 'off'))
    throw new UsageError(usage)
  const lb = await import('../core/local-build.ts')
  const asJson = a.flags.has('json')
  const d = await lb.localDirs(process.env)
  if (!d)
    throw new UserError(
      '`npm prefix -g` failed; switching needs npm on PATH and an npm global install of sideby',
    )
  const s = await lb.localStatus(d)
  const { clock } = await import('./format.ts')
  const now = new Date()
  const build = (l: NonNullable<typeof s.local>) =>
    `${l.version}-dev · ${l.commit || 'no commit'}${l.dirty ? '+' : ''}${l.builtAt ? `, built ${clock(l.builtAt, now)}` : ''}`
  if (sub === undefined) {
    if (asJson) json(io, { ...s, switched: false })
    else {
      io.out(
        s.running === 'local' && s.local
          ? `The global sideby runs the local build ${build(s.local)}.`
          : s.running === 'npm'
            ? 'The global sideby runs the npm package.'
            : 'The global sideby is not an npm global install; switching supports `npm install -g sideby` only.',
      )
      if (s.running === 'local') io.out(c.dim('Back to the release: sideby local off'))
      else if (s.running === 'npm' && s.local)
        io.out(c.dim(`A local build is kept (${build(s.local)}): sideby local on`))
    }
    return 0
  }
  const to = sub === 'on' ? 'local' : 'npm'
  const blocked = lb.switchBlocker(s, to)
  if (blocked) {
    if (asJson) json(io, { ...s, to, switched: false, blocked })
    else io.err(c.yellow(`sideby cannot switch: ${blocked}`))
    return 1
  }
  if (s.running === to) {
    if (asJson) json(io, { ...s, to, switched: false })
    else
      io.out(
        `${c.green('✓')} The global sideby already runs the ${to === 'local' ? 'local build' : 'npm package'}.`,
      )
    return 0
  }
  if (!a.flags.has('yes')) {
    if (asJson) json(io, { ...s, to, switched: false })
    else {
      io.out(
        to === 'local' && s.local
          ? `Switching runs the local build ${build(s.local)} instead of the npm package. It is not rebuilt: \`pnpm local\` in the checkout builds a new one.`
          : `Switching goes back to the npm package: the kept ${s.kept ?? 'copy'} when it is the latest, else \`npm install -g sideby@latest\`.`,
      )
      io.out(c.cyan(`\nRun it with \`sideby local ${sub} --yes\`.`))
    }
    return EXIT_PREVIEW
  }
  const { backgroundPanelPort } = await import('../panel/background.ts')
  const paths = resolvePaths(process.env)
  const r = await lb.switchLocal(paths, d, to, process.env, {
    panelPort: () => backgroundPanelPort(paths),
    ...(asJson ? {} : { onOutput: (t: string) => process.stderr.write(t) }),
  })
  if (asJson)
    json(io, {
      ...(await lb.localStatus(d)),
      to,
      switched: r.ok,
      message: r.message,
      restartedPanel: r.restartedPanel,
      ...(r.orcaPluginStatus === undefined ? {} : { orcaPluginStatus: r.orcaPluginStatus }),
      ...(r.orcaPluginUpdated === undefined ? {} : { orcaPluginUpdated: r.orcaPluginUpdated }),
      ...(r.orcaPluginMessage === undefined ? {} : { orcaPluginMessage: r.orcaPluginMessage }),
      ...(r.orcaPluginApprovalCommand === undefined
        ? {}
        : { orcaPluginApprovalCommand: r.orcaPluginApprovalCommand }),
      ...(r.orcaPluginApprovalDetails === undefined
        ? {}
        : { orcaPluginApprovalDetails: r.orcaPluginApprovalDetails }),
      ...(r.skillSynced === undefined ? {} : { skillSynced: r.skillSynced }),
    })
  else if (r.ok) {
    io.out(`${c.green('✓')} ${r.message}.`)
    if (r.orcaPluginUpdated) io.out('  The Orca sideby-sessions plugin was updated too.')
    else if (r.orcaPluginUpdated === false && r.orcaPluginMessage)
      io.err(c.yellow(`  ${r.orcaPluginMessage}`))
    if (r.skillSynced === false)
      io.err(c.yellow('The sideby skill was not brought along; run `sideby update` to see why.'))
    if (r.restartedPanel)
      io.out(c.dim('The background panel restarted with it; open panels reload by themselves.'))
  } else io.err(c.red(`✗ ${r.message}`))
  return r.ok ? 0 : 1
}

export async function cmdApp(a: ParsedArgs, io: Io): Promise<number> {
  const sub = a.positionals[0]
  const usage = 'usage: sideby app install [--url <url>] | sideby app uninstall'
  if ((sub !== 'install' && sub !== 'uninstall') || a.positionals.length > 1) throw new UsageError(usage)
  if (sub === 'uninstall' && a.flags.has('url')) throw new UsageError('--url belongs to `sideby app install`')
  const { installApp, uninstallApp } = await import('../desktop/app.ts')
  const home = resolvePaths(process.env).home
  const ctx = { home, env: process.env, platform: process.platform }
  if (sub === 'install') {
    const url = a.flags.get('url')
    const { packageVersion } = await import('../core/version.ts')
    const r = await installApp(ctx, {
      node: process.execPath,
      entry: cliEntry(),
      version: packageVersion(),
      ...(typeof url === 'string' ? { url } : {}),
    })
    if (a.flags.has('json')) json(io, r)
    else {
      io.out(`${c.green('✓')} ${r.updated ? 'updated' : 'installed'} ${c.bold(tildify(r.path, home))}`)
      io.out(c.dim(`  starts ${tildify(r.node, home)} ${tildify(r.entry, home)}`))
      for (const h of r.hints) io.out(`  ${h}`)
    }
    return 0
  }
  const r = await uninstallApp(ctx)
  if (a.flags.has('json')) json(io, r)
  else {
    for (const p of r.removed) io.out(`${c.green('✓')} removed ${tildify(p, home)}`)
    for (const s of r.skipped) io.err(c.yellow(`! ${tildify(s.path, home)}: ${s.reason}`))
    if (!r.removed.length && !r.skipped.length) io.out('No sideby app is installed.')
  }
  return r.skipped.length ? 1 : 0
}

/**
 * `sideby desktop <account>`: the Family's Desktop App as that Account (spec §3.20); `sideby desktop grok-bot:<name>`:
 * a Grok Bot window, new or open, and with `--remove` its removal (ADR-0019).
 */
export async function cmdDesktop(a: ParsedArgs, io: Io): Promise<number> {
  const [ref, ...extra] = a.positionals
  if (!ref || extra.length || a.rest.length)
    throw new UsageError(
      'usage: sideby desktop <account> | sideby desktop grok-bot:<name> [--remove [--yes]]',
    )
  const [rt, { openAppProfile, parseProfileRef, removeAppProfile }, { openDesktopApp }] = await Promise.all([
    createRuntime(),
    import('../core/app-profiles.ts'),
    import('../core/desktop-app.ts'),
  ])
  const profile = parseProfileRef(ref) !== undefined
  if (a.flags.has('remove')) {
    if (!profile)
      throw new UsageError('--remove works on Grok Bot windows only: sideby desktop grok-bot:<name> --remove')
    const r = await removeAppProfile(rt, ref, { yes: a.flags.has('yes') })
    if (a.flags.has('json')) json(io, r)
    else if (r.removed) io.out(`${c.green('✓')} removed the ${r.app} window ${c.bold(r.ref)} and its data`)
    else {
      io.out(`Remove the ${r.app} window ${c.bold(r.ref)}?`)
      io.out(`  deletes ${tildify(r.appData, rt.paths.home)}: its sign-in, bots and local data on this Mac`)
      io.out('Run again with --yes to remove it.')
    }
    return r.removed ? 0 : 10
  }
  const r = profile ? await openAppProfile(rt, ref) : await openDesktopApp(rt, ref)
  if (a.flags.has('json')) {
    json(io, r)
    return 0
  }
  const home = rt.paths.home
  if (r.action === 'started') io.out(`${c.green('✓')} opened ${r.app} as ${c.bold(r.ref)}`)
  else if (r.action === 'focused')
    io.out(`${c.green('✓')} ${r.app} is already open as ${c.bold(r.ref)}; brought it to the front`)
  if (r.appData) io.out(c.dim(`  its data: ${tildify(r.appData, home)}`))
  for (const f of r.linked) io.out(c.dim(`  linked ${f} to the main account's`))
  for (const n of r.notices) io.err(c.cyan(n))
  return 0
}

/**
 * `sideby edit <account> [--path] [--with <editor>]`: the Account's Host settings file in the user's editor (spec §3.30,
 * ADR-0033).
 */
export async function cmdEdit(a: ParsedArgs, io: Io): Promise<number> {
  const [ref, ...extra] = a.positionals
  const usage = 'usage: sideby edit <account> [--path] [--with <editor>]'
  if (!ref || extra.length || a.rest.length) throw new UsageError(usage)
  const editor = a.flags.get('with')
  const [{ EDITORS }, { EDITOR_APPS, editSettings, isEditor }] = await Promise.all([
    import('../core/config.ts'),
    import('../core/edit-settings.ts'),
  ])
  if (editor !== undefined && !isEditor(editor))
    throw new UsageError(`--with takes one of ${EDITORS.join(', ')}; ${usage}`)
  const rt = await createRuntime()
  const r = await editSettings(rt, ref, { open: !a.flags.has('path'), ...(editor ? { editor } : {}) })
  if (a.flags.has('json')) {
    json(io, r)
    return 0
  }
  const home = rt.paths.home
  if (!r.opened) io.out(r.target ?? r.path)
  else
    io.out(
      `${c.green('✓')} opened ${c.bold(r.ref)}'s ${r.file} with ${r.editor && r.editor !== 'system' ? EDITOR_APPS[r.editor].title : 'your default program'}`,
    )
  if (r.opened || r.target)
    io.out(
      c.dim(
        `  ${tildify(r.target ?? r.path, home)}${r.target ? ` (linked from ${tildify(r.path, home)})` : ''}`,
      ),
    )
  if (r.sharedWith.length) io.out(c.dim(`  shared: a change also applies to ${r.sharedWith.join(', ')}`))
  return 0
}

/** `sideby browser [--enable|--disable] [--yes]` and `sideby browser open <account> [--profile <p>]` (spec §3.24). */
export async function cmdBrowser(a: ParsedArgs, io: Io): Promise<number> {
  const [sub, ref, ...extra] = a.positionals
  const [rt, { browserReport, openInBrowser, setBrowserChoice, setBrowserSignIns }] = await Promise.all([
    createRuntime(),
    import('../core/browser-profiles.ts'),
  ])
  const home = rt.paths.home
  if (sub === 'open') {
    if (!ref || extra.length || a.rest.length)
      throw new UsageError('usage: sideby browser open <account> [--profile <folder|name>]')
    const profile = a.flags.get('profile')
    const r = await openInBrowser(
      rt,
      await rt.resolve(ref),
      typeof profile === 'string' ? profile : undefined,
    )
    if (a.flags.has('json')) json(io, r)
    else io.out(`${c.green('✓')} opened ${r.url} in Chrome as ${c.bold(r.profile.name)} for ${c.bold(r.ref)}`)
    return 0
  }
  if (sub === 'set') {
    const auto = a.flags.has('auto')
    const [profile, ...more] = extra
    if (!ref || more.length || a.rest.length || auto === (profile !== undefined))
      throw new UsageError(
        'usage: sideby browser set <account> <folder|name> | sideby browser set <account> --auto',
      )
    const r = await setBrowserChoice(rt, await rt.resolve(ref), auto ? null : (profile as string))
    if (a.flags.has('json')) json(io, r)
    else if (r.profile)
      io.out(
        `${c.green('✓')} ${c.bold(r.ref)} now opens in ${c.bold(r.profile.name)} (${r.profile.dir})${r.changed ? '' : '; it already did'}.`,
      )
    else
      io.out(
        r.changed
          ? `${c.green('✓')} sideby finds the browser user of ${c.bold(r.ref)} by itself again.`
          : `Nothing was chosen for ${r.ref}; sideby already finds its browser user by itself.`,
      )
    return 0
  }
  if (sub !== undefined || a.rest.length)
    throw new UsageError(
      'usage: sideby browser [--enable|--disable] [--yes] | sideby browser open <account> | sideby browser set <account> <folder|name>',
    )
  const enable = a.flags.has('enable')
  if (enable || a.flags.has('disable')) {
    if (enable && a.flags.has('disable')) throw new UsageError('pass --enable or --disable, not both')
    const r = await setBrowserSignIns(rt, enable, { apply: a.flags.has('yes') })
    if (a.flags.has('json')) json(io, r)
    else if (!r.changed)
      io.out(`Finding browser sign-ins is already ${enable ? 'on' : 'off'}; nothing to change.`)
    else if (!r.applied) {
      if (enable) {
        io.out('sideby will read, on this computer only (nothing is sent anywhere):')
        for (const x of r.reads) io.out(`  - ${x}`)
        io.out('It never opens cookies, saved passwords or the Keychain, and never changes Chrome.')
      }
      io.out(`\nChange to ${tildify(r.file, home)}: browser.signIns ${enable ? 'off → on' : 'on → off'}`)
      io.out(c.cyan(`Apply it with \`sideby browser --${enable ? 'enable' : 'disable'} --yes\`.`))
    } else io.out(`${c.green('✓')} finding browser sign-ins is ${enable ? 'on' : 'off'}.`)
    return r.changed && !r.applied ? EXIT_PREVIEW : 0
  }
  const accounts = await rt.accounts()
  const r = await browserReport(rt, accounts)
  if (a.flags.has('json')) {
    json(io, r)
    return 0
  }
  for (const p of r.problems) io.err(c.yellow(p))
  if (!r.enabled) {
    io.out('Finding which Chrome browser user signed in to each account is off.')
    io.out(c.cyan('Turn it on with `sideby browser --enable` (it shows what it reads first).'))
    io.out(
      c.dim(
        'Without it, open a website in a browser user you name: sideby browser open <account> --profile <name>',
      ),
    )
    return 0
  }
  if (r.unreadable) {
    io.out("Which browser user signed in to each account is not known until Chrome's data can be read.")
    return 0
  }
  if (!r.found) {
    io.out('Google Chrome has no data on this computer yet; open it once, then try again.')
    return 0
  }
  const { clock, table } = await import('./format.ts')
  const signedIn = new Set(r.profiles.flatMap((p) => p.signIns))
  const now = new Date()
  io.out(
    table(
      r.profiles.map((p) => [
        p.name,
        p.email ?? c.dim('-'),
        p.dir,
        p.signIns.map((x) => (r.choices[x] ? `${x} (chosen)` : x)).join(', ') || c.dim('-'),
        p.changedAt ? clock(p.changedAt, now) : '-',
      ]),
      ['Browser user', 'Google account', 'Folder', 'Signed in to', 'Changed'],
    ),
  )
  const missing = accounts.filter(
    (x) => r.families.matched.includes(x.family) && x.kind !== 'api' && !signedIn.has(x.ref),
  )
  if (missing.length) io.out(c.dim(`\nNo browser user found for: ${missing.map((x) => x.ref).join(', ')}`))
  if (r.families.openOnly.length)
    io.out(
      c.dim(
        `${r.families.openOnly.join(', ')}: the website keeps no id to match, so only the login email can find it; choose one with \`sideby browser set\`.`,
      ),
    )
  io.out(c.dim('\nRead from Chrome on this computer only; a browser user that signed out may still show.'))
  io.out(c.dim('Open one: sideby browser open <account> [--profile <name>]'))
  io.out(c.dim('Wrong one? sideby browser set <account> <folder|name>; --auto finds it again'))
  return 0
}

export async function cmdAlias(a: ParsedArgs, io: Io): Promise<number> {
  const [sub, alias, target, ...more] = a.positionals
  const usage =
    'usage: sideby alias add <short-command> <account> [-- host args]  |  sideby alias add <short-command> --pick <family> [--yes]  |  sideby alias rename <old> <new>  |  sideby alias rm <short-command>  |  sideby alias list'
  const pick = a.flags.get('pick')
  if (sub === 'list' && alias === undefined && pick === undefined) return aliasList(a, io)
  const addPick =
    sub === 'add' && alias !== undefined && typeof pick === 'string' && target === undefined && !a.rest.length
  const add =
    sub === 'add' && pick === undefined && alias !== undefined && target !== undefined && more.length === 0
  const rm =
    sub === 'rm' && pick === undefined && alias !== undefined && target === undefined && a.rest.length === 0
  const rename =
    sub === 'rename' &&
    pick === undefined &&
    alias !== undefined &&
    target !== undefined &&
    !more.length &&
    !a.rest.length
  if (!add && !rm && !addPick && !rename) throw new UsageError(usage)
  const rt = await createRuntime()
  const res = rename
    ? await rt.renameAlias(alias, target)
    : addPick
      ? await rt.addPickCommand(alias, pick, { yes: a.flags.has('yes') })
      : add
        ? await rt.addAlias(alias, target, a.rest)
        : await rt.removeAlias(alias)
  if (a.flags.has('json')) {
    json(io, res)
    return res.status === 'confirm' ? EXIT_PREVIEW : res.ok ? 0 : 1
  }
  if (res.status === 'confirm') {
    io.out(
      `Adds ${c.bold(res.alias)}: typed in a new terminal, it starts the ${res.family} account with the most quota left.`,
    )
    io.out(c.dim(`Saved in ${tildify(rt.paths.configFile, rt.paths.home)} (pickCommands).`))
    if (res.shadows)
      io.out(
        `${c.yellow('!')} ${res.alias} is already a command (${res.shadows}): in your shell, typing ${res.alias} would start ${res.family} instead.`,
      )
    io.out(`Run again with --yes to add it${res.shadows ? ' anyway, or pick another name' : ''}.`)
    return EXIT_PREVIEW
  }
  const starts =
    res.kind === 'pick'
      ? ` → the ${res.family} account with the most room`
      : res.account
        ? ` → ${res.account}${res.args ? ` ${res.args.join(' ')}` : ''}`
        : ''
  const what = res.kind === 'pick' ? 'pick command' : 'short command'
  const said = {
    added: `${c.green('✓')} ${what} ${c.bold(res.alias)}${starts} (at your next prompt)`,
    exists: `${c.green('✓')} ${what} ${c.bold(res.alias)}${starts} was already in the config`,
    removed: `${c.green('✓')} removed ${what} ${c.bold(res.alias)}${starts}`,
    renamed: `${c.green('✓')} renamed ${what} ${res.renamedFrom} to ${c.bold(res.alias)}${starts} (open terminals pick it up at their next prompt)`,
    absent: `${c.dim('·')} no short command ${res.alias} in the config; nothing to remove`,
  }
  io.out(said[res.status])
  printShellInitWrites(io, res.shellInitFiles ?? [], rt.paths.home)
  return res.ok ? 0 : 1
}

/** `sideby alias list`: every Alias and Pick Command in the config. */
async function aliasList(a: ParsedArgs, io: Io): Promise<number> {
  const [rt, { aliasAccount, aliasArgs }] = await Promise.all([createRuntime(), import('../core/config.ts')])
  const shortCommands = [
    ...Object.entries(rt.config.aliases ?? {}).map(([name, v]) => {
      const args = aliasArgs(v)
      return { name, kind: 'account' as const, account: aliasAccount(v), ...(args.length ? { args } : {}) }
    }),
    ...Object.entries(rt.config.pickCommands ?? {}).map(([name, family]) => ({
      name,
      kind: 'pick' as const,
      family,
    })),
  ].sort((x, y) => x.name.localeCompare(y.name))
  if (a.flags.has('json')) {
    json(io, { shortCommands })
    return 0
  }
  if (!shortCommands.length) {
    io.out(
      'No short commands yet. Add one with `sideby alias add cc --pick claude` or `sideby alias add cc008 claude:008`.',
    )
    return 0
  }
  const { table } = await import('./format.ts')
  io.out(
    table(
      shortCommands.map((s) => [
        c.bold(s.name),
        s.kind === 'pick'
          ? `the ${s.family} account with the most room`
          : `${s.account}${s.args ? ` ${s.args.join(' ')}` : ''}`,
      ]),
      ['SHORT', 'STARTS'],
    ),
  )
  return 0
}

/** `sideby families [family]`: each Family's layout, sign-in and Shared Items, from its FamilyDef (spec §3.16). */
export async function cmdFamilies(a: ParsedArgs, io: Io): Promise<number> {
  const [only, ...extra] = a.positionals
  if (extra.length) throw new UsageError('usage: sideby families [family] [--json]')
  const rt = await createRuntime()
  const all = await rt.familyDetails()
  const families = only === undefined ? all : all.filter((f) => f.id === only)
  if (only !== undefined && families.length === 0) {
    const { UnknownFamilyError } = await import('../runtime.ts')
    throw new UnknownFamilyError(
      `unknown family "${only}"; available: ${all.map((f) => f.id).join(', ') || 'none (check `sideby plugins`)'}`,
    )
  }
  if (a.flags.has('json')) {
    json(io, { families })
    return 0
  }
  const [{ installHint }, { table }] = await Promise.all([import('../core/launch.ts'), import('./format.ts')])
  families.forEach((f, i) => {
    if (i) io.out('')
    io.out(
      `${c.bold(f.title)} (${f.id})  ${f.installed ? c.green('installed') : c.yellow(f.brokenBin ? `install broken (${tildify(f.brokenBin, rt.paths.home)} cannot run); reinstall: ${installHint(f)}` : `not installed: ${installHint(f)}`)}`,
    )
    io.out(
      f.mainOnly
        ? `  Accounts   ~/${f.layout.main} (main only: ${f.title} keeps one sign-in per computer)`
        : `  Accounts   ~/${f.layout.main} (main), ~/${f.layout.account}; selected with ${f.selectVar ?? (f.id === 'agy' ? '--app_data_dir and AGY_CLI_FORCE_FILE_TOKEN_STORAGE' : 'Host arguments')}`,
    )
    io.out(
      `  Sign in    sideby login ${f.id}:${f.mainOnly ? 'main' : '<name>'}  ${c.dim(f.login.args ? `(runs ${[f.bin, ...f.login.args].join(' ')})` : `(${f.login.hint})`)}`,
    )
    const yes = (b: boolean) => (b ? c.green('yes') : c.dim('no public source'))
    io.out(
      `  Quota      ${yes(f.quota)}${f.quotaSetup ? c.dim(`, after \`sideby quota setup ${f.id}\``) : ''}   Usage ${yes(f.usage)}`,
    )
    if (!f.shared.length) {
      io.out(c.dim('  No shared items: everything in the account directory is its own.'))
      return
    }
    io.out('  Shared items, and how each account holds them:')
    const rows = f.shared.map((s) => [
      `    ${s.path}${s.key ? `#${s.key}` : ''}`,
      s.source === 'config' ? `${s.mode} ${c.dim('(config)')}` : s.mode,
      s.meaning,
    ])
    io.out(table(rows, ['    ITEM', 'MODE', 'IN EACH ACCOUNT']))
    io.out(c.dim('  Everything else in an account directory is its own: sign-in, sessions and history.'))
  })
  return 0
}

/** `sideby ask` arguments: `--attach` may repeat, so main.ts collects every value here. */
export type AskArgs = ParsedArgs & { attach?: string[] }

/** AI Task CLI; the terminal receives only an opaque task id. */
export async function cmdAsk(a: AskArgs, io: Io, runtime?: Runtime): Promise<number> {
  const [
    {
      movedCwdError,
      previewAttachments,
      promptForTask,
      readTask,
      realCwdInHome,
      startAiTask,
      taskEnv,
      taskHostArgs,
      taskStateDir,
    },
    { AI_TASK_KINDS, networkDiagnoseTaskFacts },
  ] = await Promise.all([import('../core/ask.ts'), import('../panel/page-logic.ts')])
  const run = a.flags.get('run')
  if (typeof run === 'string') {
    const stateDir = a.flags.get('state-dir')
    if (
      a.positionals.length ||
      a.rest.length ||
      [...a.flags.keys()].some((f) => f !== 'run' && f !== 'state-dir') ||
      stateDir === true
    )
      throw new UsageError('Use `sideby ask --run <id> [--state-dir <dir>]` on its own.')
    // The task names the state folder the Panel wrote it to; without it, this environment's folder is used.
    const where =
      typeof stateDir === 'string'
        ? { stateDir: await taskStateDir(stateDir) }
        : (runtime?.paths ?? resolvePaths())
    const task = await readTask(run, where)
    // The Host starts with the HOME, config and state the Panel used, whatever this terminal's environment says.
    const rt =
      task.home && (!runtime || runtime.paths.home !== task.home || runtime.paths.stateDir !== task.stateDir)
        ? await createRuntime({ env: taskEnv(task, runtime?.env ?? process.env) })
        : (runtime ?? (await createRuntime()))
    const cwd = process.cwd()
    try {
      try {
        process.chdir(task.cwd)
      } catch (err) {
        if (task.cwdInHome) throw movedCwdError('does not exist')
        throw err
      }
      // A Portal's folder is checked where the process now is, so a link swapped in after the task was written is
      // caught, and the folder cannot change between the check and the Host start.
      if (task.cwdInHome) {
        const now = await realCwdInHome(process.cwd(), task.home ?? rt.paths.home)
        if ('why' in now) throw movedCwdError(now.why)
        if (now.real !== task.cwd) throw movedCwdError('points somewhere else')
      }
      if (task.kind === 'prompt')
        return await runAccount(rt, task.account, await taskHostArgs(rt, task), io, { aiTask: true })
      if (task.kind === 'resume') {
        const acct = await rt.resolve(task.account)
        const { historyReader } = await import('../families/history.ts')
        const { hostResumeArgs } = await import('../core/live-sessions.ts')
        const custom = historyReader(acct.family, rt.families)?.resumeArgs?.(task.sessionId!)
        const resumeArgs = custom ? [...custom] : hostResumeArgs(acct.family, task.sessionId!).split(' ')
        return await runAccount(rt, task.account, resumeArgs, io)
      }
      if (task.kind === 'run')
        return rt.pickCommandFamily(task.account) !== undefined
          ? await runPick(rt, task.account, [], io)
          : await runAccount(rt, task.account, [], io)
      return await runLogin(rt, task.account, io)
    } finally {
      process.chdir(cwd)
    }
  }
  if (a.flags.has('spec') || a.flags.has('choices')) return cmdAskSpec(a, io, runtime)
  if (a.flags.has('permissions')) return cmdAskPermissions(a, io, runtime)
  if (a.flags.has('yes'))
    throw new UsageError('--yes goes with `sideby ask --permissions checked|account`; a task needs no --yes.')
  const rt = runtime ?? (await createRuntime())
  const task = String(a.flags.get('task') ?? 'free')
  if (!AI_TASK_KINDS.includes(task as AiTaskKind))
    throw new UsageError(`Choose --task ${AI_TASK_KINDS.join('|')}.`)
  if (a.positionals.length > 1 || a.rest.length)
    throw new UsageError('Pass the text as one quoted argument: sideby ask "help me".')
  const rawSurface = a.flags.get('surface') as string | undefined
  if (rawSurface !== undefined && rawSurface !== 'chat' && rawSurface !== 'terminal')
    throw new UsageError('--surface takes chat or terminal.')
  const input = {
    task,
    text: a.positionals[0],
    account: a.flags.get('account') as string | undefined,
    terminal: a.flags.get('terminal') as string | undefined,
    ...(rawSurface ? { surface: rawSurface as 'chat' | 'terminal' } : {}),
    files: a.attach ?? [],
    ...(task === 'network-diagnose'
      ? { context: { networkDiagnose: networkDiagnoseTaskFacts(await rt.networkDiagnose()) } }
      : {}),
  }
  // The files are checked before anything else; `--print` lists them where they are and copies nothing.
  const preview = promptForTask(rt, input, await previewAttachments(rt, input))
  if (preview.removedSecrets)
    io.err('Key-shaped text was removed. Enter keys with `sideby key` or the Panel key box.')
  if (a.flags.has('print')) {
    io.out(preview.prompt)
    return 0
  }
  // A chosen account becomes the next default, as choosing it in the Panel does.
  const result = await startAiTask(rt, {
    ...input,
    remember: Boolean(input.account || input.terminal || input.surface),
  })
  if (a.flags.has('json')) json(io, result)
  else if (result.opened) io.out(await openedLine(rt, result))
  else if (result.command) io.out(result.command)
  else io.out(result.prompt ?? preview.prompt)
  if (!result.opened) io.err(result.detail!)
  return result.opened ? 0 : 1
}

/**
 * What `sideby ask` prints once the terminal opened: with config `ask.permissions: account` that the Host gets the
 * Account's own arguments (ADR-0070); otherwise a Family with `aiTaskArgs` adds that its checks stay on (ADR-0031).
 */
async function openedLine(
  rt: Runtime,
  result: { terminal: string | null; account: string | null; surface?: 'chat' | 'terminal' },
) {
  const { aiTaskPermissions } = await import('../core/config.ts')
  const where = result.terminal === 'orca' && result.surface === 'chat' ? 'Orca Chat' : result.terminal
  const line = `Opened ${where} for ${result.account}.`
  if (aiTaskPermissions(rt.config) === 'account')
    return `${line} ${c.yellow("It starts with the account's own arguments, so its permission checks may be off.")}`
  const family = result.account
    ? await rt.resolve(result.account).then(
        (a) => rt.families.get(a.family),
        () => undefined,
      )
    : undefined
  return family?.aiTaskArgs
    ? `${line} Its permission checks stay on, so risky actions are checked first.`
    : line
}

/**
 * `sideby ask --permissions [checked|account] [--yes]` (ADR-0070): shows config `ask.permissions`, or changes it after
 * showing the change (exit 10 without `--yes`, in both directions).
 */
async function cmdAskPermissions(a: AskArgs, io: Io, runtime?: Runtime): Promise<number> {
  const usage =
    'Use `sideby ask --permissions [checked|account] [--yes] [--json]` on its own, without a task or its text.'
  const others = [...a.flags.keys()].filter((f) => f !== 'permissions' && f !== 'yes' && f !== 'json')
  const [value, ...more] = a.positionals
  if (others.length || more.length || a.rest.length || a.attach?.length) throw new UsageError(usage)
  if (value !== undefined && value !== 'checked' && value !== 'account')
    throw new UsageError(
      `Choose \`checked\` (permission checks stay on, the default) or \`account\` (the account's own arguments): sideby ask --permissions account`,
    )
  const paths = runtime?.paths ?? resolvePaths()
  const { aiTaskPermissions, editConfigAskPermissions, loadConfig } = await import('../core/config.ts')
  const file = tildify(paths.configFile, paths.home)
  const wantJson = a.flags.has('json')
  if (value === undefined) {
    if (a.flags.has('yes')) throw new UsageError(usage)
    const now = aiTaskPermissions(await loadConfig(paths.configFile))
    if (wantJson) json(io, { permissions: now, file })
    else {
      io.out(`AI Tasks: ${PERMISSION_WORDS[now]} (ask.permissions = ${now}).`)
      io.out(
        c.cyan(
          now === 'checked'
            ? "To start them with the account's own arguments instead: `sideby ask --permissions account`."
            : 'To turn the permission checks back on: `sideby ask --permissions checked`.',
        ),
      )
    }
    return 0
  }
  const yes = a.flags.has('yes')
  const r = await editConfigAskPermissions(paths.configFile, value, { dryRun: !yes })
  const before = aiTaskPermissions({ ask: r.before })
  const after = aiTaskPermissions({ ask: r.after })
  const applied = r.changed && yes
  if (wantJson)
    json(io, { permissions: applied ? after : before, changed: r.changed, applied, file, before, after })
  else if (!r.changed) io.out(`Nothing to change: AI Tasks already ${PERMISSION_WORDS[after]}.`)
  else if (!applied) {
    io.out(`Change to ${file}: ask.permissions ${before} → ${after}`)
    io.out(
      after === 'account'
        ? c.yellow(
            "AI Tasks (the Panel's Ask AI, `sideby ask`, Task Specs) will start each account with its own arguments, as `sideby run` does, including any that switch the permission checks off (such as Claude Code's --dangerously-skip-permissions). sideby adds no --permission-mode auto.",
          )
        : c.dim(
            'AI Tasks will leave out the arguments that switch the permission checks off, and Claude Code starts in its auto mode.',
          ),
    )
    io.out(c.cyan(`Apply it with \`sideby ask --permissions ${after} --yes\`.`))
  } else io.out(`${c.green('✓')} AI Tasks now ${PERMISSION_WORDS[after]}.`)
  return r.changed && !yes ? EXIT_PREVIEW : 0
}

const PERMISSION_WORDS = {
  checked: 'keep the permission checks on',
  account: "start with the account's own arguments, so the permission checks may be off",
} as const

/**
 * `sideby ask --spec - [--print]` and `sideby ask --choices` (ADR-0030): the AI Tasks a Portal starts. The Task Spec
 * comes on stdin, never through a shell. A refused spec exits 1 with its `code` (and `reason`, as the Portal reads
 * it), or 2 for a spec version this sideby does not know.
 */
async function cmdAskSpec(a: AskArgs, io: Io, runtime?: Runtime): Promise<number> {
  const { previewTaskSpec, parseTaskSpec, readSpecText, SpecError, startTaskSpec, taskChoices } =
    await import('../core/task-spec.ts')
  const choices = a.flags.has('choices')
  const allowed = choices ? ['choices', 'json'] : ['spec', 'print', 'json']
  if (
    a.positionals.length ||
    a.rest.length ||
    a.attach?.length ||
    [...a.flags.keys()].some((f) => !allowed.includes(f))
  )
    throw new UsageError(
      'Use `sideby ask --spec - [--print] --json` or `sideby ask --choices --json` on their own.',
    )
  const rt = runtime ?? (await createRuntime())
  if (choices) {
    const result = await taskChoices(rt)
    if (a.flags.has('json')) json(io, result)
    else {
      io.out(result.account ? `Account: ${result.account}` : `No account: ${result.detail}`)
      io.out(`Terminal: ${result.terminal}`)
    }
    return 0
  }
  if (a.flags.get('spec') !== '-')
    throw new UsageError('Pass the Task Spec on stdin: sideby ask --spec - --json')
  const stdin = io.stdin ?? process.stdin
  if (stdin.isTTY)
    throw new UsageError('Pipe the Task Spec into stdin: sideby ask --spec - --json < spec.json')
  try {
    const spec = parseTaskSpec(await readSpecText(stdin as AsyncIterable<Buffer>))
    if (a.flags.has('print')) {
      const preview = await previewTaskSpec(rt, spec)
      if (a.flags.has('json')) json(io, preview)
      else io.out(preview.prompt)
      return 0
    }
    const result = await startTaskSpec(rt, spec)
    if (a.flags.has('json')) json(io, result)
    else if (result.command) io.out(result.opened ? await openedLine(rt, result) : result.command)
    else io.out(result.prompt ?? '')
    if (!result.opened) io.err(result.detail!)
    return result.opened ? 0 : 1
  } catch (err) {
    // A folder that changed between the check and the task file is refused like a bad one.
    if (!(err instanceof SpecError) && !(err instanceof UserError && err.code === 'bad-cwd')) throw err
    if (a.flags.has('json'))
      json(io, { schemaVersion: 1, error: err.message, code: err.code, reason: err.code })
    else io.err(`sideby: ${err.message}`)
    return err.code === 'spec-version' ? 2 : 1
  }
}

export async function cmdTerminal(a: ParsedArgs, io: Io): Promise<number> {
  const { terminals, setCustomTerminal, setPreferredTerminal } = await import('../core/ask.ts')
  const rt = await createRuntime()
  const changes = ['set', 'unset', 'custom'].filter((f) => a.flags.has(f))
  if (a.positionals.length || a.rest.length || changes.length > 1)
    throw new UsageError(
      "Use sideby terminal [--set <id>|--custom '<program> … {cwd} … {cmd}'|--unset] [--json].",
    )
  const custom = a.flags.get('custom')
  if (a.flags.has('custom')) {
    if (typeof custom !== 'string')
      throw new UsageError("Use sideby terminal --custom '<program> … {cwd} … {cmd}'.")
    await setCustomTerminal(rt, custom)
  } else if (a.flags.has('set') || a.flags.has('unset'))
    await setPreferredTerminal(rt, a.flags.get('set') as string | undefined)
  const result = await terminals(rt)
  if (a.flags.has('json')) json(io, result)
  else {
    const { table } = await import('./format.ts')
    io.out(
      table(
        result.terminals.map((t) => [t.id, t.installed ? 'yes' : 'no']),
        ['Terminal', 'Installed'],
      ),
    )
    io.out(
      `Preferred: ${result.preferred ?? 'automatic'}; selected: ${result.guess.id} (${result.guess.source}).`,
    )
  }
  return 0
}

/** Reads a key only from an interactive terminal, restoring its original mode on every exit. */
export function readKeyLine(input: NodeJS.ReadStream = process.stdin): Promise<string> {
  if (!input.isTTY || !input.setRawMode)
    throw new UserError('Run `sideby key` in a terminal or use the Panel key box.', { code: 'tty-required' })
  return new Promise((resolve, reject) => {
    const raw = input.isRaw
    // A stdin nobody read yet is not paused but not flowing either; leaving it flowing keeps the process alive.
    const flowing = input.readableFlowing === true
    let value = ''
    const finish = (error?: Error) => {
      input.off('data', onData)
      input.off('end', onEnd)
      input.off('error', onError)
      input.setRawMode(raw)
      if (!flowing) input.pause()
      if (error) reject(error)
      else resolve(value)
    }
    const onEnd = () => finish(new UserError('Key input ended; rerun `sideby key` in a terminal.'))
    const onError = () => finish(new UserError('Cannot read the key; use the Panel key box.'))
    // Bytes decode across chunks, so a character split by a paste arrives whole.
    const decoder = new StringDecoder('utf8')
    // An escape sequence (an arrow key: ESC [ D) is dropped whole: 0 none, 1 after ESC, 2 inside CSI, 3 inside SS3.
    let sequence = 0
    const onData = (data: Buffer | string) => {
      for (const ch of typeof data === 'string' ? data : decoder.write(data)) {
        // A control character (Enter, Ctrl-C) still counts inside a sequence; it also ends the sequence.
        if (sequence && ch >= ' ' && ch !== '\u007f') {
          if (sequence === 1) sequence = ch === '[' ? 2 : ch === 'O' ? 3 : 0
          else if (sequence === 3 || (ch >= '@' && ch <= '~')) sequence = 0
          continue
        }
        sequence = 0
        if (ch === '\u001b') {
          sequence = 1
          continue
        }
        if (ch === '\u0003') {
          finish(new UserError('Cancelled; rerun `sideby key` when ready.'))
          return
        }
        if (ch === '\r' || ch === '\n') {
          finish()
          return
        }
        if (ch === '\u007f' || ch === '\b') value = [...value].slice(0, -1).join('')
        else if (ch >= ' ') value += ch
      }
    }
    input.setRawMode(true)
    input.on('data', onData)
    input.once('end', onEnd)
    input.once('error', onError)
    input.resume()
  })
}
export async function cmdKey(a: ParsedArgs, io: Io, runtime?: Runtime): Promise<number> {
  const rt = runtime ?? (await createRuntime())
  const { join } = await import('node:path')
  const { setSecret, secretVarFor, SECRET_VAR_NAME } = await import('../core/secret-file.ts')
  if (a.positionals.length !== 1 || a.rest.length)
    throw new UsageError('Use sideby key <account> [--var <NAME>] [--json].')
  const account = await rt.resolve(a.positionals[0]!)
  const family = rt.families.get(account.family)!
  if (account.kind !== 'api' && family.secretFileMeansApi !== false)
    throw new UserError(
      'This is a subscription account; use `sideby login <account>` or create an API account with `sideby new <family> <name> --api`.',
    )
  const name = (a.flags.get('var') as string | undefined) ?? secretVarFor(family)
  if (!SECRET_VAR_NAME.test(name)) throw new UsageError('Use an uppercase variable name such as API_KEY.')
  const input = (io.stdin ?? process.stdin) as NodeJS.ReadStream
  if (!input.isTTY)
    throw new UserError('Run `sideby key` in a terminal or use the Panel key box.', { code: 'tty-required' })
  io.err(`Enter ${name} (hidden), then press Enter:`)
  const value = await readKeyLine(input)
  if (!value.trim())
    throw new UserError(`No key entered; nothing was written. Run \`sideby key ${account.ref}\` again.`, {
      code: 'key-empty',
    })
  const result = await setSecret(account.secretFile ?? join(account.dir, 'proxy.env'), name, value)
  if (a.flags.has('json')) json(io, { account: account.ref, var: name, written: true, path: result.path })
  else io.out(`Wrote ${name} to ${result.path}.`)
  return 0
}
export async function cmdTry(a: ParsedArgs, io: Io): Promise<number> {
  const { tryAccount, tryPreview } = await import('../core/ask.ts')
  if (a.positionals.length !== 1 || a.rest.length)
    throw new UsageError('Use sideby try <account> [--model <model>] [--yes] [--json].')
  const model = a.flags.get('model') as string | undefined
  const rt = await createRuntime()
  const ref = a.positionals[0]!
  const { account, command } = await tryPreview(rt, ref, model)
  if (!a.flags.has('yes')) {
    if (a.flags.has('json'))
      json(io, { account: account.ref, ...(model === undefined ? {} : { model }), command, confirmed: false })
    else
      io.out(
        `This spends a few tokens: ${command.map((v) => JSON.stringify(v)).join(' ')}. Run again with --yes to continue.`,
      )
    return EXIT_PREVIEW
  }
  const { account: done, command: _command, ...result } = await tryAccount(rt, ref, undefined, model)
  if (a.flags.has('json')) json(io, { account: done, confirmed: true, ...result })
  else io.out(result.ok ? 'OK' : result.output || 'The Host did not reply; check the account and try again.')
  return result.ok ? 0 : 1
}

/** `sideby autostart [on|off] [--yes]` (spec §3.29, ADR-0029): start the Panel in the background at login. */
export async function cmdAutostart(a: ParsedArgs, io: Io): Promise<number> {
  const { applyAutostart, autostartStatus, autostartWhen, planAutostart, refreshAutostart } = await import(
    '../core/autostart.ts'
  )
  const [action, extra] = a.positionals
  if (extra !== undefined || (action !== undefined && action !== 'on' && action !== 'off'))
    throw new UsageError('usage: sideby autostart [on|off] [--yes] [--json]')
  if (a.flags.has('yes') && !action)
    throw new UsageError('--yes needs a change: sideby autostart on|off --yes')
  const paths = resolvePaths()
  const home = paths.home
  const ctx = { home }
  const wantJson = a.flags.has('json')
  if (a.flags.has('refresh')) {
    // After an update or a local build switch: point an existing agent at this sideby; never create one.
    const r = await refreshAutostart(ctx)
    const status = await autostartStatus(ctx)
    if (wantJson)
      json(io, {
        ...status,
        path: tilde(status.path, home),
        changed: r.rewritten,
        ...(r.note ? { note: r.note } : {}),
      })
    else io.out(r.rewritten ? 'The login item now starts this sideby.' : (r.note ?? 'Nothing to change.'))
    return 0
  }
  if (!action) {
    const s = await autostartStatus(ctx)
    if (wantJson) json(io, { ...s, path: tilde(s.path, home) })
    else if (!s.supported) io.out(`${s.reason}.`)
    else if (s.state === 'off')
      io.out(`Off: sideby does not start ${autostartWhen(s.mechanism)}. Turn it on: sideby autostart on`)
    else if (s.state === 'foreign')
      io.out(
        `${tilde(s.path, home)} is not sideby's, so sideby leaves it alone; remove or rename it yourself if it is not needed.`,
      )
    else if (s.state === 'stale')
      io.out(
        `Out of date: the login item starts ${s.missing!.join(' and ')}, which no longer exists. Run \`sideby autostart on\` to point it at this sideby.`,
      )
    else {
      io.out(
        `On: the panel starts in the background ${autostartWhen(s.mechanism)}, without opening a window.`,
      )
      if (!s.current)
        io.out(c.dim('It starts another sideby than this one; `sideby autostart on` points it here.'))
      io.out(c.dim('Turn it off: sideby autostart off'))
    }
    return 0
  }
  const plan = await planAutostart(ctx, action)
  if (plan.blocked) throw new UserError(plan.blocked.message, { code: plan.blocked.code })
  const yes = a.flags.has('yes')
  const shown = {
    ...plan.status,
    path: tilde(plan.path, home),
    action,
    changed: plan.changed,
    applied: false,
    ...(plan.content ? { content: plan.content } : {}),
    ...(plan.programArguments ? { programArguments: plan.programArguments } : {}),
    commands: plan.commands,
  }
  if (!plan.changed) {
    if (wantJson) json(io, shown)
    else io.out(action === 'on' ? 'Already on.' : 'Already off.')
    return 0
  }
  if (!yes) {
    if (wantJson) json(io, shown)
    else {
      if (action === 'on') {
        io.out(`Writes ${tilde(plan.path, home)}:`)
        io.out(c.dim(plan.content!.trimEnd()))
      } else io.out(`Removes ${tilde(plan.path, home)}.`)
      if (plan.commands.length) io.out(`Then runs: ${plan.commands.map((cmd) => cmd.join(' ')).join('; ')}`)
      io.out(
        action === 'on'
          ? `Then the panel starts in the background ${autostartWhen(plan.status.mechanism)}, without opening a window. Run again with --yes to turn it on.`
          : 'Run again with --yes to turn it off.',
      )
    }
    return EXIT_PREVIEW
  }
  const r = await applyAutostart(ctx, plan)
  if (wantJson)
    json(io, {
      ...shown,
      state: r.state,
      applied: true,
      loaded: r.loaded,
      ...(r.note ? { note: r.note } : {}),
    })
  else {
    io.out(
      action === 'on'
        ? `On: the panel starts in the background ${autostartWhen(plan.status.mechanism)}. Undo: sideby autostart off`
        : `Off: sideby no longer starts ${autostartWhen(plan.status.mechanism)}.`,
    )
    if (r.note) io.out(c.dim(r.note))
  }
  return 0
}

/** Whether any window of the reading was read over an hour ago (a window may be older than the rest, ADR-0073). */
// WHY: ADR-0164 the age at which `quotaIsStale` starts to ask when the login was last used.
async function oldEnough(quota: Extract<QuotaResult, { status: 'ok' }>, now: number): Promise<boolean> {
  const { quotaAge } = await import('../core/quota-levels.ts')
  return !(now - Date.parse(quotaAge(quota, now).observedAt) <= 900_000)
}

/** The newest session activity among these Accounts, from their Usage; undefined when none can be read. */
async function lastLocalUse(rt: Runtime, list: readonly Account[]): Promise<string | undefined> {
  const times = await Promise.all(
    list.map(async (x) => {
      const u = await rt.usage(x).catch(() => null)
      return u?.status === 'ok' && u.lastActivityAt ? Date.parse(u.lastActivityAt) : Number.NaN
    }),
  )
  const newest = Math.max(...times.filter(Number.isFinite))
  return Number.isFinite(newest) ? new Date(newest).toISOString() : undefined
}

/**
 * What the Menu Bar Item lists (spec §3.31): each Family's accounts in Display Order, with its Handoff ranking. `fetch`
 * `never` reads only the kept answers (the script's cache-only snapshots during a refresh). With `since` (when a manual
 * refresh started, ms), each account that refresh asks says whether its answer is still to come or failed.
 */
async function menubarFamilies(
  rt: Runtime,
  o: { fetch?: QuotaFetchMode; since?: number; final?: boolean } = {},
) {
  const [
    { hiddenIn, pinnedIn },
    { isAccountDisabled },
    { quotaCheckOff },
    { quotaStoreFile, readQuotaStore },
    rawAccounts,
  ] = await Promise.all([
    import('../panel/page-logic.ts'),
    import('../core/disabled.ts'),
    import('../core/quota-fetch.ts'),
    import('../core/quota-store.ts'),
    rt.accounts(),
  ])
  // Hidden and Disabled Families/Accounts stay out of the menu bar and its percent.
  const display = rt.displayOrder()
  const disabled = rt.disabled?.() ?? {}
  const every = await displayOrdered(rawAccounts, rt)
  // WHY: fetch sameLogin once per account in parallel instead of serially and again inside the per-account map.
  const sameLogins = new Map(
    await Promise.all(every.map(async (x) => [x.ref, await rt.sameLogin(x)] as const)),
  )
  const accounts = every.filter(
    (x) => !hiddenIn({ ...x, sameLogin: sameLogins.get(x.ref)! }, display) && !isAccountDisabled(x, disabled),
  )
  const ids = [...new Set(accounts.map((x) => x.family))]
  return Promise.all(
    ids.map(async (id) => {
      const f = rt.families.get(id)!
      const plan =
        f.readQuota || f.fetchQuota ? await rt.handoff(id, { fetch: o.fetch }).catch(() => null) : null
      const now = rt.readContext().now.getTime()
      // Whether the refresh asks this Family at all: the same rule as `refreshQuota` and `ownQuota`.
      const asks = o.since !== undefined && Boolean(f.fetchQuota) && !quotaCheckOff(f.id, rt.config, rt.env)
      const list = await Promise.all(
        accounts
          .filter((x) => x.family === id)
          .map(async (x) => {
            const [quota, st] = await Promise.all([
              rt.quota(x, { fetch: o.fetch }),
              x.kind === 'api' ? Promise.resolve(null) : rt.status(x),
            ])
            const sameLogin = sameLogins.get(x.ref)!
            const login = st ? st.login : ('not-needed' as const)
            let refresh: 'waiting' | 'failed' | undefined
            if (asks && x.kind === 'subscription' && login !== 'logged-out') {
              // A Same Login is asked once, through one of its Accounts (spec §3.26): that answer is this one's.
              const asked = await rt.quotaAsker(x)
              const kept = await readQuotaStore(quotaStoreFile(rt.paths.stateDir, asked.family, asked.name))
              const attempted = kept ? Date.parse(kept.attemptedAt) : Number.NaN
              // The refresh's own snapshot has nothing left waiting: an answer it could not keep counts as failed.
              if (!(attempted >= o.since!)) refresh = o.final ? 'failed' : 'waiting'
              else if (kept?.error) refresh = 'failed'
            }
            // Usage is read only for a reading over an hour old, to tell whether this computer used the login since.
            if (st?.loginProblem) void rt.remindLogin(x).catch(() => {})
            const old = quota.status === 'ok' && (await oldEnough(quota, now))
            const lastUseAt = old
              ? await lastLocalUse(rt, [x, ...accounts.filter((p) => sameLogin.includes(p.ref))])
              : undefined
            return {
              ref: x.ref,
              name: x.name,
              kind: x.kind,
              login,
              ...(st?.loginProblem?.kind === 'expired' ? { loginExpired: true as const } : {}),
              ...(pinnedIn({ name: x.name, sameLogin }, display.pinned?.[id] ?? [])
                ? { pinned: true as const }
                : {}),
              quota,
              sameLogin,
              ...(refresh ? { refresh } : {}),
              ...(lastUseAt ? { lastUseAt } : {}),
            }
          }),
      )
      return {
        id,
        title: f.title,
        logo: f.logo ?? null,
        refreshable: Boolean(f.fetchQuota) && !quotaCheckOff(f.id, rt.config, rt.env),
        ...(f.fetchQuota ? { everyMinutes: f.fetchQuota.everyMinutes } : {}),
        ...(f.limitReset?.use
          ? { limitReset: 'use' as const }
          : f.limitReset?.vendorPage
            ? { limitReset: 'page' as const, limitResetSite: new URL(f.limitReset.vendorPage).host }
            : {}),
        plan,
        accounts: list,
      }
    }),
  )
}

/**
 * `sideby menubar [on|off] [--yes]`, `menubar snapshot` and `menubar start <account>` (spec §3.31, ADR-0034): quota in
 * the macOS menu bar.
 */
export async function cmdMenubar(a: ParsedArgs, io: Io): Promise<number> {
  const [action, extra] = a.positionals
  const wantJson = a.flags.has('json')
  if (action === 'snapshot') {
    const reported = a.flags.get('hotkey') as string | undefined
    const icon = a.flags.get('icon') as string | undefined
    const sinceFlag = a.flags.get('refreshing-since') as string | undefined
    const since = sinceFlag === undefined ? undefined : Date.parse(sinceFlag)
    const cached = a.flags.has('cached')
    const ask = a.flags.get('ask') as string | undefined
    const looking = a.flags.has('looking')
    if (
      extra !== undefined ||
      (looking && (cached || a.flags.has('refresh'))) ||
      (cached && a.flags.has('refresh')) ||
      (ask !== undefined && (cached || a.flags.has('refresh'))) ||
      (since !== undefined && (!cached || !Number.isFinite(since))) ||
      (reported !== undefined && reported !== 'ok' && reported !== 'taken') ||
      (icon !== undefined && icon !== 'visible' && icon !== 'hidden')
    )
      throw new UsageError(
        'usage: sideby menubar snapshot [--refresh | [--looking] [--ask <account>] | --cached [--refreshing-since <ISO time>]] [--lang en|zh] [--hotkey ok|taken [--hotkey-label <label>]] [--icon visible|hidden] [--json]',
      )
    const { menubarHotkey, menubarLang, menubarSnapshot, menubarSort } = await import(
      '../menubar/snapshot.ts'
    )
    const rt = await createRuntime()
    const hotkey = menubarHotkey(rt.config.menubar?.hotkey)
    // The menu bar script says whether it could register the shortcut; the Panel and `menubar hotkey` show it.
    // The script says whether macOS shows its icon now; the Panel says where it went when it does not.
    if (icon) {
      const { writeMenubarState } = await import('../menubar/hotkey.ts')
      await writeMenubarState(rt.paths.stateDir, {
        icon: { visible: icon === 'visible', at: rt.readContext().now.toISOString() },
      }).catch(() => {})
    }
    // The script names the shortcut it registered; config may have changed since, and the Panel then shows nothing.
    const label = (a.flags.get('hotkey-label') as string | undefined) ?? hotkey?.label
    if (reported && label) {
      const { readHotkeyState, writeHotkeyState } = await import('../menubar/hotkey.ts')
      const before = await readHotkeyState(rt.paths.stateDir)
      const registered = reported === 'ok'
      if (before?.label !== label || before.registered !== registered)
        await writeHotkeyState(rt.paths.stateDir, {
          label,
          registered,
          at: rt.readContext().now.toISOString(),
        }).catch(() => {})
    }
    const lang = menubarLang(
      rt.config.panel?.language,
      (a.flags.get('lang') as string | undefined) ?? rt.env.LANG,
    )
    // A refresh asks every account now; its own snapshot then marks the ones whose answer failed. A cache-only snapshot
    // (`--cached`, which the menu bar script runs every 2 s during a refresh) never asks a Host.
    let refreshedSince: number | undefined
    if (a.flags.has('refresh')) {
      refreshedSince = Date.now()
      await rt.refreshQuota()
    }
    // After "Use a reset…" (spec §3.40): that one account is asked once, as its numbers may have changed on the
    // vendor's page or in the Panel. An account that is gone by now is not an error for the menu.
    if (ask) {
      const one = await rt.resolve(ask).catch(() => null)
      if (one) await rt.refreshQuota([one]).catch(() => {})
    }
    const families = await menubarFamilies(
      rt,
      cached
        ? { fetch: 'never', since }
        : { since: refreshedSince, final: true, ...(looking ? { fetch: 'look' as const } : {}) },
    )
    const { runMenubarUnattendedFast } = await import('../menubar/unattended-fast.ts')
    const { RUNTIME_DESKTOP_PRESENCE } = await import('../runtime.ts')
    const ua = await runMenubarUnattendedFast({
      langFlag: (a.flags.get('lang') as string | undefined) ?? rt.env.LANG,
      env: rt.env,
      now: rt.readContext().now,
      probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
    })
    const snap = menubarSnapshot(
      families,
      rt.readContext().now,
      lang,
      hotkey,
      menubarSort(rt.config.menubar?.sort),
      ua.unattended,
    )
    if (wantJson) json(io, snap)
    else {
      io.out(snap.title ? `${snap.title}  ${c.dim(snap.tooltip)}` : snap.tooltip)
      const line = (r: (typeof snap.sections)[number]['rows'][number], indent: string) =>
        io.out(
          `${indent}${r.label}${r.recommended ? ` (${snap.labels.recommended})` : ''}  ${c.dim(r.detail)}`,
        )
      for (const s of snap.sections) {
        io.out(c.bold(s.title))
        for (const r of s.rows) line(r, '  ')
        if (s.more) {
          io.out(`  ${s.more.title}`)
          for (const r of s.more.rows) line(r, '    ')
        }
      }
    }
    return 0
  }
  if (action === 'hotkey') {
    if (a.positionals.length > 2)
      throw new UsageError('usage: sideby menubar hotkey [<keys>|off|default] [--json]')
    const { hotkeyView, readHotkeyState, setMenubarHotkey } = await import('../menubar/hotkey.ts')
    const paths = resolvePaths()
    if (extra === undefined) {
      const { loadConfig } = await import('../core/config.ts')
      const v = hotkeyView(
        (await loadConfig(paths.configFile)).menubar?.hotkey,
        await readHotkeyState(paths.stateDir),
      )
      if (wantJson) json(io, v)
      else {
        io.out(
          !v.enabled
            ? 'Menu bar shortcut: off.'
            : `Menu bar shortcut: ${v.label}${v.isDefault ? ' (default)' : ''}${v.registered === false ? ', but macOS did not accept it (something else uses it)' : ''}.`,
        )
        if (v.registered === false)
          io.out(
            c.dim(
              'Pick another: sideby menubar hotkey ctrl+opt+s (or free it in System Settings › Keyboard › Keyboard Shortcuts)',
            ),
          )
        if (v.problem) io.out(c.dim(`It works, but a new choice would be refused: ${v.problem.message}.`))
        io.out(c.dim('Change it: sideby menubar hotkey <keys>|off|default, such as opt+x (one hand)'))
      }
      return 0
    }
    const r = await setMenubarHotkey({
      configFile: paths.configFile,
      stateDir: paths.stateDir,
      value: extra,
      ctx: { home: paths.home },
    })
    if (wantJson) json(io, r)
    else if (!r.changed) io.out('Nothing to change.')
    else
      io.out(
        r.hotkey.enabled
          ? `Menu bar shortcut: ${r.hotkey.label}.${r.nudged ? ' The menu bar item takes it within seconds.' : ''}`
          : 'Menu bar shortcut turned off.',
      )
    return 0
  }
  if (action === 'sort') {
    if (a.positionals.length > 2) throw new UsageError('usage: sideby menubar sort [order|room] [--json]')
    const { setMenubarSort, sortView } = await import('../menubar/hotkey.ts')
    const paths = resolvePaths()
    const said = (v: { sort: string }) =>
      v.sort === 'room'
        ? 'Menu bar account order: by available quota (pinned accounts first, then the ones with the most room).'
        : 'Menu bar account order: default (pinned accounts first, then the recommended one, then your order).'
    if (extra === undefined) {
      const { loadConfig } = await import('../core/config.ts')
      const v = sortView((await loadConfig(paths.configFile)).menubar?.sort)
      if (wantJson) json(io, v)
      else {
        io.out(said(v))
        io.out(c.dim('Change it: sideby menubar sort room|order'))
      }
      return 0
    }
    const r = await setMenubarSort({ configFile: paths.configFile, value: extra, ctx: { home: paths.home } })
    if (wantJson) json(io, r)
    else if (!r.changed) io.out('Nothing to change.')
    else io.out(`${said(r)}${r.nudged ? ' The menu bar item shows it within seconds.' : ''}`)
    return 0
  }
  if (action === 'reset') {
    // What "Use a reset…" in the menu runs (spec §3.40, ADR-0072). It only opens a page: the Panel on that account's
    // confirmation where the Host can use one, the vendor's page where only that can. It never uses one.
    if (!extra || a.positionals.length > 2)
      throw new UsageError('usage: sideby menubar reset <account> [--json]')
    const rt = await createRuntime()
    const account = await rt.resolve(extra)
    const kind = rt.limitResetKind(account)
    if (!kind)
      throw new UserError(
        `${rt.families.get(account.family)!.title} offers no way to use a limit reset; its quota comes back when its window resets (see \`sideby quota ${account.ref}\`)`,
        { code: 'no-limit-reset' },
      )
    if (kind.kind === 'page') {
      const { openVendorPage } = await import('../core/browser-profiles.ts')
      const r = await openVendorPage(rt, account)
      if (wantJson)
        json(io, {
          account: account.ref,
          url: r.url,
          opened: true,
          ...(r.profile ? { profile: r.profile.name } : {}),
        })
      else
        io.out(
          `Opened ${r.url} for ${account.ref}${r.profile ? ` in the browser profile ${r.profile.name}` : ''}.`,
        )
      return 0
    }
    const bg = await import('../panel/background.ts')
    const { openBrowser } = await import('../panel/server.ts')
    const paths = resolvePaths()
    const panel = await bg.startBackgroundPanel({ paths, env: process.env, entry: cliEntry() })
    const url = `${panel.url.replace(/#.*$/, '')}#reset=${encodeURIComponent(account.ref)}`
    // The browser is started detached and does not keep this process alive, so a short timer waits for its answer;
    // without one, the page is taken as opened.
    let timer: NodeJS.Timeout | undefined
    const opened = await Promise.race([
      openBrowser(url),
      new Promise<boolean>((done) => {
        timer = setTimeout(() => done(true), 3000)
      }),
    ])
    clearTimeout(timer)
    if (wantJson) json(io, { account: account.ref, url, opened })
    else io.out(opened ? `Opened the panel on ${account.ref}'s limit reset.` : `Open ${url} in your browser.`)
    return opened ? 0 : 1
  }
  if (action === 'start') {
    if (!extra || a.positionals.length > 2)
      throw new UsageError('usage: sideby menubar start <account> [--json]')
    const { openRunInTerminal } = await import('../core/ask.ts')
    const rt = await createRuntime()
    const r = await openRunInTerminal(rt, extra)
    if (wantJson) json(io, r)
    else io.out(r.opened ? `Opened ${r.terminal} for ${r.account}.` : r.command)
    if (!r.opened) io.err(r.detail!)
    return r.opened ? 0 : 1
  }
  const { applyAutostart, autostartStatus, planAutostart, refreshAutostart } = await import(
    '../core/autostart.ts'
  )
  const { MENUBAR_AGENT } = await import('../menubar/agent.ts')
  if (extra !== undefined || (action !== undefined && action !== 'on' && action !== 'off'))
    throw new UsageError('usage: sideby menubar [on|off] [--yes] [--json]')
  if (a.flags.has('yes') && !action) throw new UsageError('--yes needs a change: sideby menubar on|off --yes')
  const home = resolvePaths().home
  const ctx = { home }
  if (a.flags.has('refresh')) {
    // After an update or a local build switch: point an existing agent at this sideby; never create one.
    const r = await refreshAutostart(ctx, MENUBAR_AGENT)
    const status = await autostartStatus(ctx, MENUBAR_AGENT)
    if (wantJson)
      json(io, {
        ...status,
        path: tilde(status.path, home),
        changed: r.rewritten,
        ...(r.note ? { note: r.note } : {}),
      })
    else io.out(r.rewritten ? 'The menu bar item now runs this sideby.' : (r.note ?? 'Nothing to change.'))
    return 0
  }
  if (!action) {
    const s = await autostartStatus(ctx, MENUBAR_AGENT)
    const { hotkeyView, iconView, readMenubarState } = await import('../menubar/hotkey.ts')
    const { menubarSort } = await import('../menubar/snapshot.ts')
    const { loadConfig } = await import('../core/config.ts')
    const paths = resolvePaths()
    const kept = await readMenubarState(paths.stateDir)
    const menubarConfig = (await loadConfig(paths.configFile)).menubar
    const hotkey = hotkeyView(menubarConfig?.hotkey, kept.hotkey ?? null)
    const sort = menubarSort(menubarConfig?.sort)
    const icon = iconView(kept.icon, new Date())
    if (wantJson)
      json(io, {
        ...s,
        path: tilde(s.path, home),
        ...(s.supported ? { hotkey, sort, ...(s.state === 'on' ? { icon } : {}) } : {}),
      })
    else if (!s.supported) io.out('The menu bar item is only available on macOS for now.')
    else if (s.state === 'off')
      io.out('Menu bar item: off. Run `sideby menubar on` to show quota in the menu bar.')
    else if (s.state === 'foreign')
      io.out(
        `${tilde(s.path, home)} is not sideby's, so sideby leaves it alone; remove or rename it yourself if it is not needed.`,
      )
    else if (s.state === 'stale')
      io.out(
        'Menu bar item: points to a sideby or Node that is no longer there. Run `sideby menubar on` to fix it.',
      )
    else if (s.loaded === false)
      io.out(
        'Menu bar item: on, but not running, so no icon shows. Run `sideby menubar on --yes` to start it again.',
      )
    else {
      io.out('Menu bar item: on.')
      if (icon.visible === false)
        io.out(
          'Its icon is hidden right now: click « in the menu bar to see it, or set it to always show in System Settings › Menu Bar.',
        )
      if (!s.current)
        io.out(c.dim('It runs another sideby than this one; `sideby menubar on` points it here.'))
      if (hotkey.registered === false)
        io.out(
          `macOS did not accept its shortcut ${hotkey.label}; pick another with \`sideby menubar hotkey <keys>\`.`,
        )
      else if (hotkey.enabled)
        io.out(c.dim(`Open it from anywhere with ${hotkey.label} (sideby menubar hotkey to change).`))
      io.out(c.dim('Turn it off: sideby menubar off'))
    }
    return 0
  }
  const plan = await planAutostart(ctx, action, MENUBAR_AGENT)
  if (plan.blocked)
    throw new UserError(
      plan.blocked.code === 'unsupported'
        ? 'The menu bar item is only available on macOS for now.'
        : plan.blocked.message,
      { code: plan.blocked.code },
    )
  const shown = {
    ...plan.status,
    path: tilde(plan.path, home),
    action,
    changed: plan.changed,
    applied: false,
    ...(plan.content ? { content: plan.content } : {}),
    ...(plan.programArguments ? { programArguments: plan.programArguments } : {}),
    commands: plan.commands,
  }
  if (!plan.changed) {
    if (wantJson) json(io, shown)
    else io.out(action === 'on' ? 'Already on.' : 'Already off.')
    return 0
  }
  const path = tilde(plan.path, home)
  if (!a.flags.has('yes')) {
    // The file holds the whole menu bar script, so only its path is printed; `--json` carries the content.
    if (wantJson) json(io, shown)
    else
      io.out(
        action === 'on'
          ? `This adds a login item at ${path} that shows your quota in the menu bar and starts at login. Run \`sideby menubar on --yes\` to turn it on.`
          : `This removes ${path} and hides the menu bar item. Run \`sideby menubar off --yes\` to turn it off.`,
      )
    return EXIT_PREVIEW
  }
  const r = await applyAutostart(ctx, plan, MENUBAR_AGENT)
  if (wantJson)
    json(io, {
      ...shown,
      state: r.state,
      applied: true,
      loaded: r.loaded,
      ...(r.note ? { note: r.note } : {}),
    })
  else {
    io.out(
      action === 'on'
        ? 'The menu bar item is on and in your menu bar now. To turn it off later, run `sideby menubar off`.'
        : 'The menu bar item is off. Run `sideby menubar on` to turn it on again.',
    )
    if (r.note) io.out(c.dim(r.note))
  }
  return 0
}

/** The `accounts.<ref>.args` check of `sideby config set`: only the model and effort arguments, as `sideby model`. */
async function modelArgsProblem(rt: Runtime): Promise<(ref: string, args: string[]) => string | null> {
  const { MODEL_NAME } = await import('../families/shared/model-args.ts')
  return (ref, args) => {
    const family = ref.split(':')[0] ?? ''
    const f = rt.families.get(family)
    const mc = f?.modelChoice
    if (!mc) return `${f?.title ?? family} has no model choice in sideby`
    const { choice, rest } = mc.fromArgs(args)
    if (rest.length) return `${rest.join(' ')} is not a model or effort argument`
    if (choice.effort && !mc.efforts.includes(choice.effort))
      return `"${choice.effort}" is not an effort level for ${f!.title}; use one of: ${mc.efforts.join(', ')}`
    if (choice.model && !MODEL_NAME.test(choice.model))
      return `"${choice.model}" is not a model name sideby passes on`
    return null
  }
}

const shownValue = (v: unknown) => (v === undefined ? '(not set)' : JSON.stringify(v))

/** `sideby config get|set|unset` (spec §3.29): every setting has a command. */
export async function cmdConfig(a: ParsedArgs, io: Io): Promise<number> {
  const cfg = await import('../core/config.ts')
  const [sub = 'get', key, value, ...more] = a.positionals
  const wantJson = a.flags.has('json')
  const yes = a.flags.has('yes')
  const paths = resolvePaths()
  const file = paths.configFile
  const shownFile = tilde(file, paths.home)
  if (sub === 'get') {
    if (value !== undefined || yes) throw new UsageError('usage: sideby config get [<key>] [--json]')
    if (key === undefined) {
      const keys = cfg.settableKeys(await cfg.loadConfig(file))
      if (wantJson) json(io, { file: shownFile, keys })
      else {
        for (const k of keys) {
          const now =
            k.value !== undefined
              ? shownValue(k.value)
              : k.entries?.length
                ? k.entries.map((e) => `${e.key}=${JSON.stringify(e.value)}`).join(', ')
                : c.dim('(not set)')
          io.out(`${k.key} = ${now}`)
          io.out(c.dim(`    ${k.meaning} Takes ${k.takes}.`))
        }
        io.out(c.dim(`Change one: sideby config set <key> <value>. File: ${shownFile}`))
      }
      return 0
    }
    const d = cfg.describeConfigKey(key)
    const r = await cfg.configGet(file, key)
    if (wantJson)
      json(io, {
        key,
        set: r.value !== undefined,
        ...(r.value !== undefined ? { value: r.value } : {}),
        meaning: d.meaning,
        takes: d.takes,
      })
    else {
      io.out(r.value === undefined ? '(not set)' : JSON.stringify(r.value, null, 2))
      io.out(c.dim(`${d.meaning} Takes ${d.takes}.`))
    }
    return 0
  }
  if (sub !== 'set' && sub !== 'unset')
    throw new UsageError(
      'usage: sideby config get [<key>] | set <key> <value> | unset <key> [--yes] [--json]',
    )
  if (
    !key ||
    (sub === 'set' && value === undefined) ||
    (sub === 'unset' && value !== undefined) ||
    more.length
  )
    throw new UsageError(
      sub === 'set'
        ? 'usage: sideby config set <key> <value> [--yes] [--json]  (quote a value with spaces)'
        : 'usage: sideby config unset <key> [--yes] [--json]',
    )
  const next = sub === 'set' ? cfg.parseConfigValue(value!) : undefined
  const top = key.split('.')[0]
  const rt = top === 'accounts' || top === 'handoff' ? await createRuntime() : undefined
  const argsProblem = rt && top === 'accounts' ? await modelArgsProblem(rt) : undefined
  const handoffMod = rt && top === 'handoff' ? await import('../core/handoff-status.ts') : undefined
  const refs = rt && handoffMod ? await handoffMod.handoffRefs(rt) : undefined
  const r = await cfg.editConfigPath(file, key, next, {
    dryRun: !yes,
    ...(argsProblem ? { argsProblem } : {}),
    ...(refs && handoffMod
      ? { checkHandoff: (before, after) => handoffMod.checkHandoffRefs(refs, before, after) }
      : {}),
  })
  // A running menu bar item reads its settings with each snapshot; tell it to take a saved change now (spec §3.31).
  if (r.changed && yes && top === 'menubar') {
    const { nudgeMenubar } = await import('../menubar/hotkey.ts')
    await nudgeMenubar({ home: paths.home }).catch(() => false)
  }
  const out = {
    action: sub,
    key,
    file: shownFile,
    changed: r.changed,
    applied: r.changed && yes,
    ...(r.before !== undefined ? { before: r.before } : {}),
    ...(r.after !== undefined ? { after: r.after } : {}),
  }
  if (wantJson) json(io, out)
  else if (!r.changed) io.out('Nothing to change.')
  else {
    io.out(`${key}: ${shownValue(r.before)} → ${shownValue(r.after)}`)
    io.out(yes ? `Saved to ${shownFile}.` : 'Run again with --yes to save it.')
  }
  return r.changed && !yes ? EXIT_PREVIEW : 0
}

const SESSION_STATUS: Record<string, string> = {
  'needs-you': 'needs you',
  busy: 'running',
  idle: 'idle',
  unknown: '—',
}

/** What the user does for a Session that needs them, when it is not the Host itself asking (spec §3.32 step 1). */
const NEEDS_YOU_FOR: Record<string, string> = {
  'pending-decision': 'a decision',
  'message-to-approve': 'approve a message',
  'message-to-paste': 'paste a message',
}

function sessionStatusText(s: { status: string; reason?: string; unread?: boolean }): string {
  if (s.unread) return c.green('new reply')
  const why = s.reason ? NEEDS_YOU_FOR[s.reason] : undefined
  const text = SESSION_STATUS[s.status] ?? SESSION_STATUS.unknown!
  return s.status === 'needs-you' ? c.yellow(why ? `${text}: ${why}` : text) : text
}

/**
 * `sideby sessions [<account>|<family>]`: the Live Sessions of every Account (spec §3.32);
 * `sideby sessions copy <account|session-id> [--as reference|id|resume]` copies one of them for another AI;
 * `sideby sessions open <account|session-id>` brings one to the front in Orca (ADR-0113);
 * `sideby sessions next` brings the one that needs the user, or else has a new reply, to the front (ADR-0159);
 * `sideby sessions open-run <account|session-id>` opens the Run Board of one (spec §3.32 step 2b);
 * `sideby sessions restart` restarts idle ones in their Orca terminal (spec §3.54, ADR-0112).
 */
const SESSIONS_SUBS = new Set(['copy', 'open', 'next', 'open-run', 'restart', 'seen'])

export async function cmdSessions(a: ParsedArgs, io: Io, runtime?: Runtime): Promise<number> {
  const [first, ...more] = a.positionals
  const only = (flags: string[], sub: string) => {
    for (const f of flags)
      if (a.flags.has(f) && first !== sub)
        throw new UsageError(`--${f} works only with sideby sessions ${sub}`)
  }
  only(['undo'], 'seen')
  only(['yes', 'dry-run'], 'restart')
  const byProject = a.flags.has('group')
  if (byProject && (a.flags.get('group') !== 'project' || SESSIONS_SUBS.has(first ?? '')))
    throw new UsageError('--group takes project, and only when listing: sideby sessions --group project')
  if (first === 'copy') return sessionsCopy(a, more, io, runtime)
  if (first === 'open-run') return sessionsOpenRun(a, more, io, runtime)
  if (first === 'open') return sessionsOpen(a, more, io, runtime)
  if (first === 'next') return sessionsNext(a, more, io, runtime)
  if (first === 'restart') return sessionsRestart(a, more, io, runtime)
  if (first === 'seen') return sessionsSeen(a, more, io, runtime)
  if (more.length || a.rest.length)
    throw new UsageError(
      'usage: sideby sessions [<account>|<family>] | sideby sessions copy <account|session-id> | sideby sessions open <account|session-id> | sideby sessions next | sideby sessions open-run <account|session-id> | sideby sessions restart <session-id|account|family>... | --all | sideby sessions seen <session-id>... [--undo] | --all',
    )
  const rt = runtime ?? (await createRuntime())
  const { listAndRecordSessions, sessionLabel, startedFromName } = await import('../core/live-sessions.ts')
  const r = await listAndRecordSessions(rt, first ? { only: first } : {})
  const { projectsOf } = await import('../core/history-project.ts')
  const { sessions: found, tabs } = await heardSessions(rt, r.sessions)
  const { projectGroups, groupWords } = await import('../panel/page-logic.ts')
  const cwd = process.cwd()
  const groups = byProject
    ? projectGroups(found, { here: (await projectsOf([cwd])).get(cwd)?.project })
    : undefined
  const sessions = groups ? groups.flatMap((g) => g.rows) : found
  if (a.flags.has('json')) {
    const { sessionKey } = await import('../core/orca-terminals.ts')
    json(io, {
      sessions: sessions.map((s) =>
        !s.orcaSessionId && tabs.has(sessionKey(s)) ? { ...s, orcaTerminal: tabs.get(sessionKey(s)) } : s,
      ),
      ...(groups
        ? {
            groups: groups.map((g) => ({
              kind: g.kind,
              name: groupWords(g, 'en').name,
              ...(g.kind === 'project' ? { project: g.rows[0]?.project ?? '' } : {}),
              here: g.here,
              needsYou: g.needs,
              newReplies: g.fresh,
              working: g.busy,
              sessions: g.rows.map((s) => s.sessionId),
            })),
          }
        : {}),
      problems: r.problems,
    })
    return 0
  }
  for (const p of r.problems) io.err(c.yellow(`sideby: ${p}`))
  if (!sessions.length) {
    io.out(
      first
        ? `${first} has no running session now. Start one with \`sideby run <account>\` and it shows up here.`
        : 'No sessions are running now. Start an account with `sideby run <account>` and it shows up here.',
    )
    return 0
  }
  const { ago, clock, table, truncate } = await import('./format.ts')
  const now = rt.readContext().now
  const home = rt.paths.home
  // A long title (often in Chinese, two columns a character) is cut so the table stays readable.
  // The RUN column shows only when an orchestrator's Session Index ties a Session to a Run (spec §3.32 step 2b).
  const anyRun = sessions.some((s) => s.run)
  // Where a Session was started from, when not a plain terminal (Started From, spec §3.32): `· Orca`.
  const rows = sessions.map((s) =>
    [
      c.bold(sessionLabel(s.accountLabel, truncate(s.title, 40), s.sessionId)) +
        (s.startedFrom ? c.dim(` · ${startedFromName(s.startedFrom)}`) : ''),
      sessionStatusText(s),
      s.cwd ? tildify(s.cwd, home) : '',
      s.startedAt ? clock(s.startedAt, now) : '',
      ...(anyRun
        ? [s.run ? truncate(s.run.title, 30) + (s.run.others ? ` +${s.run.others.length}` : '') : '']
        : []),
      s.guessed ? c.dim('newest session (guessed)') : '',
    ].map((cell) => cell.replace(/[\r\n]+/g, ' ')),
  )
  const lines = table(rows, ['SESSION', 'STATUS', 'DIRECTORY', 'STARTED', ...(anyRun ? ['RUN'] : []), ''])
  if (!groups) io.out(lines)
  else {
    const [head = '', ...body] = lines.split('\n')
    io.out(head)
    for (const g of groups) {
      const { name, marks } = groupWords(g, 'en')
      const says = marks.map((m) =>
        m.kind === 'needs' ? c.yellow(m.text) : m.kind === 'fresh' ? c.green(m.text) : c.dim(m.text),
      )
      io.out(`\n${[c.bold(name), ...(g.here ? [c.dim('(here)')] : []), ...says].join('  ')}`)
      for (const _ of g.rows) io.out(body.shift() ?? '')
    }
  }
  // WHY: ADR-0130: under the table, what each Session that needs the user or has a new reply says.
  for (const s of sessions) {
    const at = s.waitingFor?.at ?? s.lastReply?.at
    const text = s.waitingFor?.text ?? s.lastReply?.text
    if (!text || !(s.status === 'needs-you' || s.unread)) continue
    const head = `${s.status === 'needs-you' ? c.yellow('Needs you') : c.green('New reply')} · ${sessionLabel(s.accountLabel, truncate(s.title, 40), s.sessionId)}`
    io.out(`${head}${at ? c.dim(` · ${ago(at, now)}`) : ''}`)
    io.out(`  ${truncate(text, 160)}${s.waitingFor?.more ? c.dim(` (+${s.waitingFor.more} more)`) : ''}`)
  }
  if (sessions.some((s) => s.unread))
    io.out(c.dim('Mark the new replies as read: sideby sessions seen --all'))
  // One line per Run board (each checked one, once), so the user can open it.
  const boards = new Map<string, string>()
  for (const s of sessions)
    for (const r of s.run ? [s.run, ...(s.run.others ?? [])] : [])
      if (!boards.has(r.board)) boards.set(r.board, r.title)
  for (const [board, title] of boards) io.out(c.dim(`Run: ${title}  ${tildify(board, home)}`))
  if (boards.size) io.out(c.dim('Open its run report: sideby sessions open-run <account|session-id>'))
  if (sessions.some((s) => s.reason === 'pending-decision'))
    io.out(c.dim('See the decisions waiting for you: sideby unattended pending'))
  if (sessions.some((s) => s.reason === 'message-to-paste' || s.reason === 'message-to-approve'))
    io.out(c.dim('See the messages waiting for you, with the line to paste: sideby messages'))
  io.out(c.dim('Copy one for another AI: sideby sessions copy <account|session-id>'))
  return 0
}

/** `sideby sessions seen` (ADR-0130): marks new replies as read, or with --undo as new again. */
async function sessionsSeen(a: ParsedArgs, ids: string[], io: Io, runtime?: Runtime): Promise<number> {
  const all = a.flags.has('all')
  const undo = a.flags.has('undo')
  if (all === ids.length > 0 || (all && undo) || a.rest.length)
    throw new UsageError('usage: sideby sessions seen <session-id>... [--undo] | --all [--json]')
  const rt = runtime ?? (await createRuntime())
  const [{ listLiveSessions }, { markSeen }] = await Promise.all([
    import('../core/live-sessions.ts'),
    import('../core/session-seen.ts'),
  ])
  const r = await listLiveSessions(rt)
  if (!a.flags.has('json')) for (const p of r.problems) io.err(c.yellow(`sideby: ${p}`))
  // WHY: a list with Accounts missing would mark only some, or take a short id for the wrong session.
  const short = ids.some((id) => !r.sessions.some((s) => s.sessionId === id))
  if ((r.partial && all) || (short && (r.partial || r.problems.length > 0)))
    throw new UserError(
      `could not list every session now (${r.problems.join('; ')}); nothing was marked, ${short ? 'give the full session id' : 'try again'}`,
    )
  const { sessions } = await heardSessions(rt, r.sessions)
  const named = ids.map((id) => {
    const hits = sessions.filter((s) => s.sessionId === id || (id.length >= 8 && s.sessionId.startsWith(id)))
    if (hits.length === 1) return hits[0]!
    throw new UserError(
      hits.length
        ? `${id} names several running sessions; give the full id from \`sideby sessions --json\``
        : `no running session ${id}; run \`sideby sessions\` to see the ids`,
    )
  })
  const targets = (all ? sessions : named)
    .filter((s) => s.unread === !undo)
    .flatMap((s) =>
      s.lastReply?.at ? [{ account: s.account, sessionId: s.sessionId, at: s.lastReply.at }] : [],
    )
  await markSeen(rt.paths.stateDir, targets, { undo })
  if (a.flags.has('json'))
    json(io, {
      undo,
      marked: targets.map(({ account, sessionId }) => ({ account, sessionId })),
      problems: r.problems,
    })
  else if (!targets.length)
    io.out(`Nothing to mark: ${undo ? 'that reply was not marked read' : 'no new reply there'}.`)
  else
    io.out(
      `Marked ${targets.length} ${targets.length === 1 ? 'reply' : 'replies'} as ${undo ? 'new' : 'read'}.`,
    )
  return 0
}

/** The line that says a session id was followed along its Handoff chain (ADR-0057). */
export function handedOverLine(from: string, label: string, doing: string): string {
  return c.dim(`${from.slice(0, 8)} was handed over to ${label}; ${doing}`)
}

/** Prints the listing's problems to stderr unless the output is JSON. */
const listedProblems =
  (a: ParsedArgs, io: Io) =>
  (l: { problems: string[] }): void => {
    if (!a.flags.has('json')) for (const p of l.problems) io.err(c.yellow(`sideby: ${p}`))
  }

const RESTART_OUTCOME: Record<string, string> = {
  planned: 'will restart',
  skipped: 'skipped',
  restarted: 'restarted',
  unconfirmed: 'typed, not confirmed',
  failed: 'failed',
}

/** Skip reasons that the user clears in the session itself; the others get the line to run by hand. */
const RESTART_LATER = new Set([
  'busy',
  'waits-for-you',
  'message-waiting',
  'input-not-empty',
  'background-work',
  'screen-unreadable',
  'changed',
  'in-progress',
  'disabled',
])

/** `sideby sessions restart` (spec §3.54, ADR-0112): idle Claude sessions in Orca, ended with /exit and resumed. */
async function sessionsRestart(a: ParsedArgs, targets: string[], io: Io, runtime?: Runtime): Promise<number> {
  const all = a.flags.has('all')
  if ((all && targets.length) || (!all && !targets.length) || a.rest.length)
    throw new UsageError(
      'usage: sideby sessions restart <session-id|account|family>... | --all [--yes] [--dry-run] [--json]',
    )
  const dryRun = a.flags.has('dry-run')
  const apply = a.flags.has('yes') && !dryRun
  const rt = runtime ?? (await createRuntime())
  const [{ restartSessions, restartChecks }, { listLiveSessions }, orcaMod, terminal, { systemDeps }] =
    await Promise.all([
      import('../core/session-restart.ts'),
      import('../core/live-sessions.ts'),
      import('../panel/orca.ts'),
      import('../core/terminal.ts'),
      import('../core/live-sessions-procs.ts'),
    ])
  const launcher = terminal.askLauncher()
  const problem = terminal.launcherProblem(launcher)
  if (problem) throw new UserError(problem.detail)
  const procs = systemDeps(rt.env)
  const handle = rt.env[orcaMod.ORCA_HANDLE_VAR]
  const items = await restartSessions(
    {
      orca: orcaMod.systemOrca(rt.env),
      processes: () => procs.processes(),
      sessions: () => listLiveSessions(rt),
      accountRef: (w) =>
        rt.resolve(w).then(
          (x) => x.ref,
          () => undefined,
        ),
      launcher,
      caller: { ...(handle ? { handle } : {}), pid: process.pid },
      ...restartChecks(rt),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    },
    {
      // WHY: a Pick Command (`cc`) names its Family's sessions, as `sideby sessions cc` would.
      targets: targets.map((t) => (/^[0-9a-f-]{8,}$/.test(t) ? t : (rt.pickCommandFamily(t) ?? t))),
      all,
      apply,
      families: new Set(rt.families.keys()),
    },
  )
  const planned = items.filter((i) => i.outcome === 'planned')
  const tried = items.filter((i) => i.outcome !== 'skipped')
  const code = dryRun
    ? 0
    : !apply
      ? planned.length
        ? EXIT_PREVIEW
        : 1
      : tried.length && tried.every((i) => i.outcome === 'restarted')
        ? 0
        : 1
  if (a.flags.has('json')) {
    json(io, { dryRun, applied: apply, sessions: items })
    return code
  }
  if (!items.length) {
    io.out('No sessions are running now; nothing to restart.')
    return code
  }
  const { table } = await import('./format.ts')
  const result = (o: string) =>
    o === 'restarted'
      ? c.green(RESTART_OUTCOME[o]!)
      : o === 'planned'
        ? RESTART_OUTCOME[o]!
        : c.yellow(RESTART_OUTCOME[o]!)
  io.out(
    table(
      items.map((i) => [
        c.bold(i.label),
        result(i.outcome),
        i.newPid !== undefined ? `pid ${i.pid} → ${i.newPid}` : (i.detail ?? ''),
      ]),
      ['SESSION', 'RESULT', ''],
    ),
  )
  for (const i of items) {
    if (i.outcome === 'skipped' && i.command && !RESTART_LATER.has(i.reason ?? ''))
      io.out(c.dim(`  ${i.label}: end it, then run  ${i.command}`))
    if (i.reason === 'shell-busy' || i.reason === 'resume-not-sent')
      io.out(`  ${i.label}: run this in its Orca tab:  ${i.command}`)
  }
  if (!apply && planned.length) {
    io.out('Each one gets /exit in its Orca tab, then this line in the same tab:')
    for (const i of planned) io.out(c.dim(`  ${i.command}`))
    if (!dryRun) io.out('Run again with --yes to restart them.')
  }
  return code
}

async function sessionsOpen(a: ParsedArgs, args: string[], io: Io, runtime?: Runtime): Promise<number> {
  const [target, ...extra] = args
  if (!target || extra.length || a.rest.length)
    throw new UsageError('usage: sideby sessions open <account|session-id>')
  const rt = runtime ?? (await createRuntime())
  const [{ selectSession }, { focusSession }, { systemOrca }] = await Promise.all([
    import('../core/session-select.ts'),
    import('../core/session-open.ts'),
    import('../panel/orca.ts'),
  ])
  const { session: s, handedOverFrom } = await selectSession(rt, target, {
    next: { verb: 'bring to the front', command: (id) => `sideby sessions open ${id}` },
    onListed: listedProblems(a, io),
  })
  const { withAttention, markOpened } = await import('../core/session-attention.ts')
  const { withRuns } = await import('../core/run-link.ts')
  const orca = systemOrca(rt.env)
  const linked = await withRuns(rt.env, rt.paths.home, [s])
  const { sessions } = await withAttention(rt.paths.stateDir, orca, linked)
  const r = await focusSession(orca, s)
  if (sessions[0]) await markOpened(rt.paths.stateDir, sessions[0])
  const workspace = r.focused === 'workspace' ? tildify(r.workspace, rt.paths.home) : undefined
  if (a.flags.has('json')) {
    json(io, {
      focused: r.focused,
      ...(workspace ? { workspace } : {}),
      sessionId: s.sessionId,
      label: s.label,
      ...(handedOverFrom ? { handedOverFrom } : {}),
    })
    return 0
  }
  if (handedOverFrom) io.out(handedOverLine(handedOverFrom, s.label, 'bringing it to the front'))
  if (workspace) {
    io.out(`${c.green('✓')} opened the Orca workspace of ${c.bold(s.label)}`)
    io.out(c.dim(`  ${workspace} (its own tab could not be found; pick it in the workspace)`))
  } else io.out(`${c.green('✓')} switched Orca to the tab of ${c.bold(s.label)}`)
  return 0
}

const NEXT_TRIES_MS = 10_000

/** ADR-0159: the listed Sessions with what the user acts on: Runs, replies, read marks, Orca tabs, projects, bots. */
async function heardSessions(rt: Runtime, listed: readonly LiveSession[]) {
  const [{ withAttention }, { systemOrca }, { withRuns }, { readHandoffChains }, handoffs, { withProjects }] =
    await Promise.all([
      import('../core/session-attention.ts'),
      import('../panel/orca.ts'),
      import('../core/run-link.ts'),
      import('../core/session-handoffs.ts'),
      import('../core/handoff-title-lookup.ts'),
      import('../core/history-project.ts'),
    ])
  // WHY: where an Auto Handoff chain led to a Session, the Run Link falls back to its earlier ids (ADR-0057).
  const chains = await readHandoffChains(rt.paths.stateDir)
  const handed = await handoffs.withResolvedHandoffs(chains, listed, () => rt.accounts())
  const linked = await withRuns(rt.env, rt.paths.home, handed)
  const { sessions, tabs } = await withAttention(rt.paths.stateDir, systemOrca(rt.env), linked)
  return { sessions: await withProjects(sessions), tabs }
}

/** `sideby sessions next` (ADR-0159): goes to what waits for the user, the way `sessions open` does. */
async function sessionsNext(a: ParsedArgs, args: string[], io: Io, runtime?: Runtime): Promise<number> {
  if (args.length || a.rest.length) throw new UsageError('usage: sideby sessions next [--json]')
  const rt = runtime ?? (await createRuntime())
  const [{ listLiveSessions }, { markOpened, openedBefore }, { focusSession }] = await Promise.all([
    import('../core/live-sessions.ts'),
    import('../core/session-attention.ts'),
    import('../core/session-open.ts'),
  ])
  const [{ systemOrca }, { nextUp, turnKey }] = await Promise.all([
    import('../panel/orca.ts'),
    import('../panel/page-logic.ts'),
  ])
  const orca = systemOrca(rt.env)
  const listed = await listLiveSessions(rt)
  if (!a.flags.has('json')) for (const p of listed.problems) io.err(c.yellow(`sideby: ${p}`))
  let left = (await heardSessions(rt, listed.sessions)).sessions.filter(
    (s) => s.status === 'needs-you' || s.unread,
  )
  const total = left.length
  // WHY: going to a Session answers nothing; run again, this goes on to the next one instead of staying there.
  const visited = (await openedBefore(rt.paths.stateDir, left)).map(turnKey)
  let refused: unknown
  // WHY: while Orca does not answer, each session would take its whole time limit.
  const until = Date.now() + NEXT_TRIES_MS
  for (let s = nextUp(left, visited); s && Date.now() < until; s = nextUp(left, visited)) {
    const it = s
    left = left.filter((x) => x !== it)
    let focused: 'tab' | 'workspace'
    try {
      focused = (await focusSession(orca, it)).focused
    } catch (err) {
      // WHY: one that runs outside Orca must not keep the user from the next one that can be shown.
      refused ??= err
      continue
    }
    await markOpened(rt.paths.stateDir, it)
    const why = it.status === 'needs-you' ? 'needs-you' : 'new-reply'
    if (a.flags.has('json')) {
      json(io, {
        next: { account: it.account, sessionId: it.sessionId, label: it.label, why },
        focused,
        left: total - 1,
        problems: listed.problems,
      })
      return 0
    }
    io.out(
      `${c.green('✓')} switched Orca to ${c.bold(it.label)} (${why === 'needs-you' ? 'needs you' : 'new reply'})`,
    )
    if (total > 1) io.out(c.dim(`  ${total - 1} more: sideby sessions next`))
    return 0
  }
  if (refused) throw refused
  if (a.flags.has('json')) json(io, { next: null, left: 0, problems: listed.problems })
  else io.out('Nothing needs you now, and no reply is new.')
  return 0
}

async function sessionsOpenRun(a: ParsedArgs, args: string[], io: Io, runtime?: Runtime): Promise<number> {
  const [target, ...extra] = args
  if (!target || extra.length || a.rest.length)
    throw new UsageError('usage: sideby sessions open-run <account|session-id>')
  const rt = runtime ?? (await createRuntime())
  const { selectSession } = await import('../core/session-select.ts')
  const { openRunBoard } = await import('../core/run-link.ts')
  const { session: s, handedOverFrom } = await selectSession(rt, target, {
    next: { verb: 'open the run report of', command: (id) => `sideby sessions open-run ${id}` },
    onListed: listedProblems(a, io),
  })
  // The same checks and opener as the Panel's "Open run report": the board comes only from the Session Index.
  const r = await openRunBoard(rt, s.sessionId)
  const board = tildify(r.board, rt.paths.home)
  if (a.flags.has('json')) {
    json(io, {
      opened: true,
      board,
      sessionId: s.sessionId,
      label: s.label,
      ...(handedOverFrom ? { handedOverFrom } : {}),
    })
    return 0
  }
  if (handedOverFrom) io.out(handedOverLine(handedOverFrom, s.label, 'opening its run report'))
  io.out(`${c.green('✓')} opened the run report of ${c.bold(s.label)}`)
  io.out(c.dim(`  ${board}`))
  return 0
}

async function sessionsCopy(a: ParsedArgs, args: string[], io: Io, runtime?: Runtime): Promise<number> {
  const self = a.flags.has('self')
  const [target, ...extra] = args
  if ((self && target) || (!self && !target) || extra.length || a.rest.length)
    throw new UsageError(
      'usage: sideby sessions copy <account|session-id> [--as reference|id|resume] | sideby sessions copy --self [--as reference|id|resume]',
    )
  const as = (a.flags.get('as') ?? 'reference') as string
  if (as !== 'reference' && as !== 'id' && as !== 'resume')
    throw new UsageError('--as takes reference, id or resume')
  const rt = runtime ?? (await createRuntime())
  const { listLiveSessions, sessionCopyText } = await import('../core/live-sessions.ts')
  const { copyToClipboard } = await import('../core/live-sessions-copy.ts')
  let s: import('../core/live-sessions.ts').LiveSession
  let handedOverFrom: string | undefined
  if (self) {
    const { UserError } = await import('../core/errors.ts')
    const { resolveSenderSession } = await import('../core/messages.ts')
    let processes: readonly import('../core/live-sessions-procs.ts').ProcessInfo[] = []
    const listed = await listLiveSessions(rt, {
      onProcesses: (scanned) => {
        processes = scanned
      },
    })
    listedProblems(a, io)(listed)
    const { from, conflict } = resolveSenderSession(process.pid, processes, listed.sessions, rt.env)
    if (conflict || !from) {
      throw new UserError(
        'sideby could not identify the current session; run `sideby sessions` to pick one by id',
        { code: 'no-session' },
      )
    }
    const [{ readHandoffChains }, { withResolvedHandoffs }] = await Promise.all([
      import('../core/session-handoffs.ts'),
      import('../core/handoff-title-lookup.ts'),
    ])
    const chains = await readHandoffChains(rt.paths.stateDir)
    s = (await withResolvedHandoffs(chains, [from], () => rt.accounts()))[0]!
  } else {
    const { selectSession } = await import('../core/session-select.ts')
    const picked = await selectSession(rt, target!, { onListed: listedProblems(a, io) })
    s = picked.session
    handedOverFrom = picked.handedOverFrom
  }
  const text = sessionCopyText(s, as)
  const program = await copyToClipboard(text, rt.env)
  if (a.flags.has('json')) {
    json(io, {
      copied: program !== null,
      as,
      text,
      sessionId: s.sessionId,
      label: s.label,
      ...(handedOverFrom ? { handedOverFrom } : {}),
    })
    return 0
  }
  if (handedOverFrom) io.out(handedOverLine(handedOverFrom, s.label, 'copying that one'))
  const what = as === 'reference' ? 'a reference to' : as === 'id' ? 'the id of' : 'the resume command of'
  if (program) {
    io.out(`${c.green('✓')} copied ${what} ${c.bold(s.label)}; paste it into the other AI`)
    io.out(c.dim(text))
  } else {
    io.out(text)
    io.err(
      c.yellow(
        'sideby: no clipboard program found (pbcopy on macOS, wl-copy or xclip on Linux); copy the text above yourself',
      ),
    )
  }
  return 0
}

const HISTORY_USAGE =
  'usage: sideby history [<words>...] [--project <p>] [--family <id>] [--account <a>] [--since today|7d|30d|all] [--category <c>] [--group project|category|account|family|day|none] [--closed] [--scripts] [--tools] [--limit <n>] [--offset <n>] | sideby history show <id> [--account <a>] | sideby history open <id> [--account <a>] [--terminal <id>] [--surface chat|terminal] | sideby history projects [--family <id>] [--account <a>] [--since <s>] [--closed] [--scripts] | sideby history index [--clear]'

function positiveInt(a: ParsedArgs, name: string): number | undefined {
  const v = a.flags.get(name)
  if (v === undefined) return undefined
  const n = Number(v)
  if (!Number.isInteger(n) || n < 1) throw new UsageError(`--${name} takes a whole number of 1 or more`)
  return n
}

/** Prints how far the first build of the History Index is, on stderr, while `work` runs. */
async function withIndexProgress<T>(rt: Runtime, io: Io, quiet: boolean, work: Promise<T>): Promise<T> {
  const { historyBuilt, historyIndexInfo } = await import('../core/history.ts')
  if (quiet || historyBuilt(rt) || !process.stderr.isTTY) return work
  const timer = setInterval(() => {
    historyIndexInfo(rt)
      .then((i) => {
        if (i.progress.total)
          io.err(c.dim(`Building the History Index: ${i.progress.done}/${i.progress.total} files…`))
      })
      .catch(() => {})
  }, 2_000)
  try {
    return await work
  } finally {
    clearInterval(timer)
  }
}

/**
 * `sideby history [<words>...]` (spec §3.33, ADR-0042): every Session of every Account, newest or best match first;
 * `history show <id>` reads one, `history projects` lists Projects, `history index [--clear]` shows or deletes the
 * History Index.
 */
const HISTORY_FLAGS = {
  search: [
    'json',
    'project',
    'category',
    'group',
    'family',
    'account',
    'since',
    'closed',
    'scripts',
    'tools',
    'limit',
    'offset',
  ],
  show: ['json', 'account', 'before', 'limit'],
  open: ['json', 'account', 'terminal', 'surface', 'lang'],
  projects: ['json', 'family', 'account', 'since', 'closed', 'scripts'],
  index: ['json', 'clear'],
} as const

/** The filters `history` and `history projects` share, from their flags. */
function historyFilters(a: ParsedArgs): Pick<HistoryQuery, 'family' | 'account' | 'since' | 'scripts'> {
  const since = a.flags.get('since') as string | undefined
  if (since !== undefined && !['today', '7d', '30d', 'all'].includes(since))
    throw new UsageError('--since takes today, 7d, 30d or all')
  return {
    ...(a.flags.has('family') ? { family: a.flags.get('family') as string } : {}),
    ...(a.flags.has('account') ? { account: a.flags.get('account') as string } : {}),
    ...(since ? { since: since as 'today' | '7d' | '30d' | 'all' } : {}),
    ...(a.flags.has('scripts') ? { scripts: true } : {}),
  }
}

export async function cmdHistory(a: ParsedArgs, io: Io): Promise<number> {
  const [first, ...more] = a.positionals
  const sub =
    first === 'show' || first === 'open' || first === 'projects' || first === 'index' ? first : 'search'
  const allowed: readonly string[] = HISTORY_FLAGS[sub]
  const extra = [...a.flags.keys()].find((f) => !allowed.includes(f))
  if (extra)
    throw new UsageError(
      `${sub === 'search' ? 'sideby history' : `sideby history ${sub}`} does not take --${extra}. ${HISTORY_USAGE}`,
    )
  if (first === 'show') return historyShowCmd(a, more, io)
  if (first === 'open') return historyOpenCmd(a, more, io)
  if (first === 'projects' || first === 'index') {
    if (more.length || a.rest.length) throw new UsageError(HISTORY_USAGE)
    return first === 'projects' ? historyProjectsCmd(a, io) : historyIndexCmd(a, io)
  }
  const words = [...a.positionals, ...a.rest].join(' ')
  const limit = positiveInt(a, 'limit') ?? 30
  if (limit > HISTORY_PAGE_MAX)
    throw new UsageError(`--limit is at most ${HISTORY_PAGE_MAX}; page on with --offset ${HISTORY_PAGE_MAX}`)
  const offset = a.flags.has('offset') ? Number(a.flags.get('offset')) : 0
  if (!Number.isInteger(offset) || offset < 0)
    throw new UsageError('--offset takes a whole number of 0 or more')
  const asJson = a.flags.has('json')
  const filters = historyFilters(a)
  const rt = await createRuntime()
  const { scanToolOutput, searchHistory } = await import('../core/history.ts')
  const { listAndRecordSessions, liveKey } = await import('../core/live-sessions.ts')
  const group = a.flags.get('group') as string | undefined
  if (group !== undefined && !['project', 'category', 'account', 'family', 'day', 'none'].includes(group))
    throw new UsageError('--group takes project, category, account, family, day or none')
  if (group && group !== 'none' && a.flags.has('tools'))
    throw new UsageError('--tools lists its finds ungrouped; leave out --group to use it')
  const query: HistoryQuery = {
    q: words,
    limit,
    ...(offset ? { offset } : {}),
    ...(a.flags.has('project') ? { project: a.flags.get('project') as string } : {}),
    ...(a.flags.has('category') ? { category: a.flags.get('category') as string } : {}),
    ...(group ? { group: group as HistoryQuery['group'] } : {}),
    ...(a.flags.has('closed') ? { closed: true } : {}),
    ...filters,
  }
  const reading = listAndRecordSessions(rt, { deadlineMs: 3_000 })
  // ADR-0133: which Sessions ended is known only once the running ones are, so a listing that fails is an error there.
  const listed = query.closed ? await reading : undefined
  const [live, r] = await Promise.all([
    reading.catch(() => ({ sessions: [], problems: [] })),
    withIndexProgress(
      rt,
      io,
      asJson,
      searchHistory(rt, query, { wait: true, ...(listed ? { listed } : {}) }),
    ),
  ])
  // The live list is read alongside the search, not before it, so the mark is set here rather than in the query.
  const running = new Set(live.sessions.map((s) => liveKey(s.account, s.sessionId)))
  if (!query.closed) for (const s of r.sessions) s.live = running.has(liveKey(s.account, s.sessionId))
  let toolHits = 0
  let toolsMore = false
  // Tool output is read only to fill a page the index left short; a full page needs none of it. It is searched as
  // the records are now and not paged, so the first page that is short gets its finds and later pages none.
  if (
    a.flags.has('tools') &&
    words.trim() &&
    r.sessions.length < limit &&
    offset + r.sessions.length >= r.total
  ) {
    const skip = new Set(r.sessions.map((s) => liveKey(s.account, s.sessionId)))
    for await (const hit of scanToolOutput(rt, query, {
      skip,
      live: running,
      ...(listed ? { listed } : {}),
    })) {
      if (r.sessions.length >= limit) {
        toolsMore = true
        break
      }
      r.sessions.push({ ...hit.session, foundIn: 'tools' })
      toolHits++
    }
    r.total += toolHits
  }
  if (asJson) {
    json(io, {
      sessions: r.sessions,
      total: r.total,
      ...(r.groups ? { groups: r.groups } : {}),
      ...(r.categories ? { categories: r.categories } : {}),
      ...(toolsMore ? { toolOutputMore: true } : {}),
      index: { state: r.state, progress: r.progress },
      sources: r.sources,
      problems: r.problems,
    })
    return 0
  }
  for (const p of r.problems) io.err(c.yellow(`sideby: ${p}`))
  if (!r.sessions.length) {
    io.out(historyEmptyHint(r, query, a.flags.has('tools'), (await rt.accounts()).length > 0))
    return 0
  }
  const { clock, table, truncate } = await import('./format.ts')
  const now = rt.readContext().now
  const home = rt.paths.home
  const rows = r.sessions.map((s) => [
    query.closed
      ? s.closedAt
        ? clock(s.closedAt, now)
        : c.dim(s.updatedAt ? `~${clock(s.updatedAt, now)}` : '~')
      : s.updatedAt
        ? clock(s.updatedAt, now)
        : '',
    s.accountLabel,
    c.bold(truncate(s.title || '(no title)', 50)) +
      (s.live ? c.green(' ●') : '') +
      (s.children ? c.dim(` +${s.children}`) : ''),
    truncate(s.projectName ? s.projectName : tildify(s.cwd, home), 24) + (s.cwdGone ? c.dim(' (gone)') : ''),
    s.branch ? truncate(s.branch, 20) : '',
    c.dim(s.sessionId.slice(0, 8)),
  ])
  // A snippet goes on its own line under its row, so it does not widen the table; a group header goes above the
  // first row of its group.
  const lines = table(rows, [
    query.closed ? 'CLOSED' : 'UPDATED',
    'ACCOUNT',
    'SESSION',
    'PROJECT',
    'BRANCH',
    'ID',
  ]).split('\n')
  const headers = new Map((r.groups ?? []).map((g) => [g.key, g]))
  io.out(
    [
      lines[0],
      ...r.sessions.flatMap((s, i) => {
        const g =
          s.group !== undefined && s.group !== r.sessions[i - 1]?.group ? headers.get(s.group) : undefined
        return [
          ...(g ? [c.bold(`${g.label} (${g.sessions})`)] : []),
          lines[i + 1] ?? '',
          ...(s.snippet ? [c.dim(`    ${truncate(s.snippet, 100)}`)] : []),
        ]
      }),
    ].join('\n'),
  )
  const legend = [
    r.sessions.some((s) => s.live) ? `${c.green('●')} running now` : '',
    r.sessions.some((s) => s.children) ? '+n subagents it started' : '',
    query.closed && r.sessions.some((s) => !s.closedAt) ? '~ last activity: sideby did not see it close' : '',
  ].filter(Boolean)
  if (legend.length) io.out(c.dim(legend.join('; ')))
  const shown = r.sessions.length
  const next = offset + shown
  if (r.total > next)
    io.out(
      c.dim(
        `Sessions ${offset + 1}-${next} of ${r.total}; --offset ${next} shows the next ${Math.min(limit, r.total - next)}.`,
      ),
    )
  else if (offset) io.out(c.dim(`Sessions ${offset + 1}-${next} of ${r.total}.`))
  if (toolsMore)
    io.out(
      c.dim(
        `More sessions match in tool output; --limit ${Math.min(limit * 2, HISTORY_PAGE_MAX)} shows more of them.`,
      ),
    )
  if (r.state === 'building')
    io.out(
      c.dim(
        `The History Index is still being built (${r.progress.done}/${r.progress.total} files); run again for the rest.`,
      ),
    )
  if (toolHits) io.out(c.dim(`${toolHits} found only in tool output.`))
  io.out(c.dim('Read one, and get the command that continues it in its folder: sideby history show <id>'))
  return 0
}

const HISTORY_PAGE_MAX = 500

/** What to try when a search lists nothing, by what the search was narrowed by. */
function historyEmptyHint(r: HistoryResult, q: HistoryQuery, tools: boolean, hasAccounts: boolean): string {
  if (!r.sources.some((s) => s.sessions)) {
    if (r.state === 'building') return 'The search index is still being built; run this again in a moment.'
    return hasAccounts
      ? 'No session records yet. Start an account with `sideby run <account>`, chat a little, and it shows up here.'
      : 'No accounts yet. Add one with `sideby new <family>` (see `sideby families`), then start it with `sideby run`.'
  }
  if (q.offset) return `No sessions after the first ${q.offset}; leave out --offset to see the first page.`
  const narrowed = [
    q.project !== undefined ? '--project' : '',
    q.category !== undefined ? '--category' : '',
    q.family ? '--family' : '',
    q.account ? '--account' : '',
    q.closed ? '--closed' : '',
  ].filter(Boolean)
  const tries = [
    q.since && q.since !== 'all' ? '--since all' : '',
    narrowed.length ? `without ${narrowed.join(', ')}` : '',
    q.q?.trim() ? 'fewer or shorter words' : '',
    q.q?.trim() && !tools ? '--tools to search tool output too' : '',
  ].filter(Boolean)
  const words = q.q?.trim() ?? ''
  // Words the user already quoted as a phrase are shown as they typed them.
  return `Nothing found${words ? ` for ${words.startsWith('"') ? words : `"${words}"`}` : ''}.${tries.length ? ` Try ${tries.join('; ')}.` : ''}`
}

async function historyShowCmd(a: ParsedArgs, args: string[], io: Io): Promise<number> {
  const [id, ...extra] = args
  if (!id || extra.length || a.rest.length)
    throw new UsageError(
      'usage: sideby history show <session-id> [--account <a>] [--before <n>] [--limit <n>]',
    )
  const rt = await createRuntime()
  const { historyShow } = await import('../core/history.ts')
  const before = positiveInt(a, 'before')
  const limit = positiveInt(a, 'limit')
  const r = await historyShow(rt, id, {
    ...(a.flags.has('account') ? { account: a.flags.get('account') as string } : {}),
    ...(before !== undefined ? { before } : {}),
    ...(limit !== undefined ? { limit } : {}),
  })
  if (a.flags.has('json')) {
    json(io, r as unknown as Record<string, unknown>)
    return 0
  }
  const { clock } = await import('./format.ts')
  const s = r.session
  const home = rt.paths.home
  io.out(c.bold(s.title || '(no title)'))
  io.out(
    c.dim(
      [s.accountLabel, s.projectName, s.branch, s.updatedAt ? clock(s.updatedAt, rt.readContext().now) : '']
        .filter(Boolean)
        .join(' · '),
    ),
  )
  if (s.cwd) io.out(c.dim(`${tildify(s.cwd, home)}${s.cwdGone ? ' (folder no longer exists)' : ''}`))
  if (r.before) io.out(c.dim(`Earlier messages: sideby history show ${s.sessionId} --before ${r.before}`))
  io.out('')
  for (const m of r.messages) {
    if (m.role === 'tool') io.out(c.dim(`  · ${m.tool ?? m.text}`))
    else if (m.role === 'user') io.out(`${c.bold(c.green('›'))} ${m.text}\n`)
    else io.out(`${c.bold('‹')} ${m.text}\n`)
  }
  io.out(c.dim(`Continue it: ${s.continueCommand}`))
  return 0
}

async function historyOpenCmd(a: ParsedArgs, args: string[], io: Io): Promise<number> {
  const [id, ...extra] = args
  if (!id || extra.length || a.rest.length)
    throw new UsageError(
      'usage: sideby history open <session-id> [--account <a>] [--terminal <id>] [--surface chat|terminal]',
    )
  const rawSurface = a.flags.get('surface') as string | undefined
  if (rawSurface !== undefined && rawSurface !== 'chat' && rawSurface !== 'terminal')
    throw new UsageError('--surface takes chat or terminal.')
  const rt = await createRuntime()
  const { openHistorySession } = await import('../core/history-open.ts')
  const res = await openHistorySession(rt, {
    id,
    ...(a.flags.has('account') ? { account: a.flags.get('account') as string } : {}),
    ...(a.flags.has('terminal') ? { terminal: a.flags.get('terminal') as string } : {}),
    ...(rawSurface ? { surface: rawSurface as 'chat' | 'terminal' } : {}),
    ...(a.flags.has('lang') ? { lang: a.flags.get('lang') as string } : {}),
  })
  if (a.flags.has('json')) {
    json(io, res as unknown as Record<string, unknown>)
    return res.opened ? 0 : 1
  }
  if (res.opened) {
    const where = res.terminal === 'orca' && res.surface === 'chat' ? 'Orca Chat' : res.terminal
    io.out(`Opened ${where} for ${res.account} (${res.sessionId.slice(0, 8)}).`)
    if (res.worktreeFallback) {
      io.out(c.dim('Session folder was not open in Orca; opened in the active Orca workspace instead.'))
    }
    return 0
  }
  io.out(res.continueCommand)
  if (res.detail) io.err(res.detail)
  return 1
}

async function historyProjectsCmd(a: ParsedArgs, io: Io): Promise<number> {
  const filters = historyFilters(a)
  const rt = await createRuntime()
  const { historyProjects } = await import('../core/history.ts')
  const asJson = a.flags.has('json')
  const closed = a.flags.has('closed')
  const { listAndRecordSessions } = await import('../core/live-sessions.ts')
  const listed = closed ? await listAndRecordSessions(rt, { deadlineMs: 3_000 }) : undefined
  const r = await withIndexProgress(
    rt,
    io,
    asJson,
    historyProjects(rt, { ...filters, closed }, { wait: true, ...(listed ? { listed } : {}) }),
  )
  if (asJson) {
    json(io, {
      projects: r.projects,
      ...(r.categories ? { categories: r.categories } : {}),
      ...(r.problems ? { problems: r.problems } : {}),
    })
    return 0
  }
  for (const p of r.problems ?? []) io.err(c.yellow(`sideby: ${p}`))
  if (!r.projects.length) {
    io.out(
      closed
        ? 'No closed sessions found. Leave out --closed to list every project.'
        : 'No session records yet. Start an account with `sideby run <account>`, chat a little, and it shows up here.',
    )
    return 0
  }
  const { clock, table } = await import('./format.ts')
  const now = rt.readContext().now
  io.out(
    table(
      r.projects.map((p) => [
        c.bold(p.name || '(no folder)'),
        ...(r.categories ? [p.category ?? ''] : []),
        String(p.sessions),
        p.updatedAt ? clock(p.updatedAt, now) : '',
        tildify(p.project, rt.paths.home) + (p.gone ? c.dim(' (gone)') : ''),
      ]),
      [
        'PROJECT',
        ...(r.categories ? [(r.categories.label || 'Category').toUpperCase()] : []),
        'SESSIONS',
        'UPDATED',
        'PATH',
      ],
    ),
  )
  io.out(
    c.dim(
      `Sessions of one: sideby history --project <name>${r.categories ? '; of a category: --category <name>' : ''}`,
    ),
  )
  return 0
}

async function historyIndexCmd(a: ParsedArgs, io: Io): Promise<number> {
  const rt = await createRuntime()
  const { historyIndexInfo } = await import('../core/history.ts')
  const clear = a.flags.has('clear')
  const asJson = a.flags.has('json')
  const r = await withIndexProgress(
    rt,
    io,
    asJson,
    historyIndexInfo(rt, { clear, wait: !clear, rebuild: !clear }),
  )
  if (asJson) {
    json(io, r as unknown as Record<string, unknown>)
    return 0
  }
  if (clear)
    io.out(
      r.cleared
        ? `${c.green('✓')} deleted the History Index; it is built again from the hosts' files the next time you look`
        : 'There was no History Index to delete.',
    )
  if (!r.enabled)
    io.out('The History Index is off (config history.index false): searches look at titles and folders only.')
  else if (!clear) {
    io.out(`${tildify(r.path, rt.paths.home)}  ${(r.bytes / 1e6).toFixed(1)} MB`)
    io.out(
      r.state === 'building'
        ? `Building: ${r.progress.done}/${r.progress.total} files read`
        : `${r.sessions} sessions from ${r.files} files`,
    )
  }
  if (!clear)
    for (const s of r.sources)
      io.out(
        `  ${s.accountLabel.padEnd(14)} ${String(s.sessions).padStart(5)} sessions${s.failed ? c.yellow(`, ${s.failed} unreadable`) : ''}${s.note ? c.dim(`  ${s.note}`) : ''}`,
      )
  return 0
}

export interface SendArgs extends ParsedArgs {
  /** Every `--image` given, in order (main.ts collects them; parseArgs keeps only the last). */
  images?: string[]
}

/**
 * `sideby send <account|session> "<text>" [--image <path>]...` (spec §3.32 step 2, ADR-0040): keeps the Message as a
 * file, delivers it through the Host's own channel where it has one (Claude Code), else copies the line to paste.
 */
export async function cmdSend(a: SendArgs, io: Io): Promise<number> {
  const [target, ...words] = a.positionals
  const text = [...words, ...a.rest].join(' ')
  if (!target || (!text.trim() && !a.images?.length))
    throw new UsageError('usage: sideby send <account|session> "<text>" [--image <path>]... [--json]')
  const rt = await createRuntime()
  const { sendMessage } = await import('../core/messages.ts')
  const { copyToClipboard } = await import('../core/live-sessions-copy.ts')
  const r = await sendMessage(rt, target, { text, images: a.images ?? [] })
  const copied = r.status === 'paste-needed' ? (await copyToClipboard(r.pasteText, rt.env)) !== null : false
  if (a.flags.has('json')) {
    json(io, { message: r, copied })
    return 0
  }
  const home = rt.paths.home
  if (r.handedOverFrom) io.out(handedOverLine(r.handedOverFrom, r.to, 'sending there'))
  if (r.status === 'delivered') {
    io.out(`${c.green('✓')} delivered to ${c.bold(r.to)} (message ${r.id})`)
    if (r.note) io.out(c.yellow(`  ${r.note}`))
    if (r.needsApproval)
      io.out(`  To receive messages without approving each one: ${c.bold('sideby messages inbound accept')}`)
  } else if (r.status === 'unknown') {
    // Not copied: it may already be there, and a paste on top would deliver it twice (ADR-0065).
    io.out(`${c.yellow('●')} sideby could not confirm that ${c.bold(r.to)} got message ${r.id}`)
    // The note says why, and ends with the same advice.
    io.out(`  ${r.note ?? UNCONFIRMED_ADVICE}`)
  } else {
    io.out(`${c.yellow('●')} kept message ${r.id} for ${c.bold(r.to)}; it needs a paste`)
    if (r.note) io.out(`  ${r.note}`)
    io.out(`  Paste this into the tab of ${c.bold(r.to)}${copied ? ' (it is on the clipboard)' : ''}:`)
    io.out(`  ${r.pasteText}`)
  }
  io.out(
    c.dim(
      `  Kept at ${tildify(r.file, home)}${r.attachments.length ? ` with ${r.attachments.length} screenshot(s)` : ''}`,
    ),
  )
  return 0
}

const MESSAGE_STATUS: Record<string, string> = {
  stored: 'kept',
  delivered: 'delivered',
  read: 'read',
  'paste-needed': 'needs paste',
  unknown: 'Not confirmed',
}

const UNCONFIRMED_ADVICE = 'It may still show up: look at that session before you send it again.'

/**
 * `sideby messages [--to <account|session>] [--limit <n>]`: the Messages sideby kept and how far each got;
 * `sideby messages inbound [accept|undo] [--yes]`: whether Claude sessions show them at once.
 */
export async function cmdMessages(a: ParsedArgs, io: Io, runtime?: Runtime): Promise<number> {
  const [first, ...more] = a.positionals
  if (first === 'inbound') return messagesInbound(a, more, io, runtime)
  if (first !== undefined || a.rest.length)
    throw new UsageError(
      'usage: sideby messages [--to <account|session>] [--limit <n>] | sideby messages inbound [accept|undo] [--yes]',
    )
  const to = a.flags.get('to')
  const limitFlag = a.flags.get('limit')
  const limit = limitFlag === undefined ? undefined : Number(limitFlag)
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0))
    throw new UsageError('--limit takes a whole number above 0')
  const rt = runtime ?? (await createRuntime())
  const { listMessages } = await import('../core/messages.ts')
  const list = await listMessages(rt, {
    ...(typeof to === 'string' ? { to } : {}),
    ...(limit ? { limit } : {}),
  })
  if (a.flags.has('json')) {
    json(io, { messages: list })
    return 0
  }
  if (!list.length) {
    io.out('No messages yet. Send one with `sideby send <account|session> "<text>"`.')
    return 0
  }
  const { clock, table } = await import('./format.ts')
  const now = rt.readContext().now
  const rows = list.map((m) => [
    clock(m.sentAt, now),
    c.bold(m.to),
    m.status === 'paste-needed' || m.status === 'unknown'
      ? c.yellow(MESSAGE_STATUS[m.status]!)
      : m.needsApproval
        ? c.yellow('waits for approval')
        : MESSAGE_STATUS[m.status]!,
    m.id,
    m.from ?? c.dim('you'),
  ])
  io.out(table(rows, ['SENT', 'TO', 'STATUS', 'ID', 'FROM']))
  // A session whose latest Message waits for a paste gets the line to paste and why, newest first.
  const seen = new Set<string>()
  const waiting = list.filter(
    (m) => !seen.has(m.toSessionId) && seen.add(m.toSessionId) && m.status === 'paste-needed',
  )
  for (const m of waiting.slice(0, 5)) {
    io.out('')
    io.out(`${c.yellow('Paste this line into')} ${c.bold(m.to)}${m.note ? c.dim(` (${m.note})`) : ''}:`)
    io.out(`  ${m.pasteText}`)
  }
  if (list.some((m) => m.status === 'unknown')) {
    io.out('')
    io.out(
      `${c.yellow('Some messages are not confirmed:')} sideby could not tell if they arrived. ${UNCONFIRMED_ADVICE}`,
    )
  }
  if (list.some((m) => m.needsApproval)) {
    io.out('')
    io.out(
      `${c.yellow('Some messages wait for approval')} in the target's terminal and are dropped after about 5 minutes. To receive them directly: ${c.bold('sideby messages inbound accept')}`,
    )
  }
  return 0
}

const INBOUND_WORDS: Record<string, string> = {
  accept: 'accept',
  hold: 'hold',
  refuse: 'refuse',
  default: 'not set',
  other: 'unknown value',
  missing: 'no settings',
  blocked: 'blocked',
}

async function messagesInbound(a: ParsedArgs, args: string[], io: Io, runtime?: Runtime): Promise<number> {
  const [action, extra] = args
  if (extra !== undefined || (action !== undefined && action !== 'accept' && action !== 'undo'))
    throw new UsageError('usage: sideby messages inbound [accept|undo] [--yes] [--json]')
  const wantJson = a.flags.has('json')
  const [rt, inbound] = await Promise.all([
    runtime ? Promise.resolve(runtime) : createRuntime(),
    import('../core/inbound.ts'),
  ])
  const home = rt.paths.home
  const accounts = await rt.accounts()
  const ctx = rt.readContext()
  const groups = await inbound.inboundGroups(accounts, ctx)
  type G = (typeof groups)[number]
  const show = (gs: G[]) => gs.map((g) => ({ ...g, file: tildify(g.file, home) }))
  const out = (data: object) => json(io, { action: action ?? 'status', ...data })
  if (!action) {
    if (wantJson) {
      out({ groups: show(groups) })
      return 0
    }
    if (!groups.length) {
      io.out('No Claude accounts found.')
      return 0
    }
    io.out('Messages from other sessions: whether Claude sessions show them at once')
    for (const g of groups) {
      const word = INBOUND_WORDS[g.state]!
      const paint = g.state === 'accept' ? c.green : g.state === 'blocked' ? c.red : c.yellow
      io.out(
        `  ${paint(word)} ${c.bold(g.accounts.join(', '))}  ${c.dim(g.reason ? tilde(g.reason, home) : tildify(g.file, home))}`,
      )
    }
    io.out(
      c.dim(
        '  accept: shown at once; hold or not set: a session in bypass permission mode waits for you to approve each one, and drops it after about 5 minutes; refuse: dropped',
      ),
    )
    if (inbound.groupsToAccept(groups).length)
      io.out(
        c.cyan(
          '\nRun `sideby messages inbound accept` so they are shown at once (it shows the change first).',
        ),
      )
    return 0
  }
  const todo = action === 'accept' ? inbound.groupsToAccept(groups) : inbound.inboundGroupsToUndo(groups)
  const apply = () =>
    action === 'accept' ? inbound.acceptInbound(accounts, ctx) : inbound.undoInbound(accounts, ctx)
  const verb = action === 'accept' ? 'set it' : 'undo'
  if (todo.length === 0) {
    // Only from what was read: a run without --yes never writes, even if a file changed since (exit 1).
    const r = inbound.inboundNothingToDo(action, groups)
    if (wantJson) out({ applied: false, groups: show(groups), message: r.message })
    else io.out(tilde(r.message, home))
    return 1
  }
  if (!a.flags.has('yes')) {
    if (wantJson) {
      // The same facts as the text preview: the key and value each file gets, and what is left alone and why.
      const preview =
        action === 'accept'
          ? show(todo).map((g) => ({
              ...g,
              change: {
                key: inbound.INBOUND_KEY,
                from: g.state === 'default' ? null : g.state,
                to: 'accept',
              },
            }))
          : show(todo)
      const leftAlone = inbound
        .inboundLeftAlone(groups)
        .map((g) => ({ ...g, file: tildify(g.file, home), reason: tilde(g.reason ?? '', home) }))
      out({ applied: false, groups: preview, leftAlone, message: `Run again with --yes to ${verb}.` })
    } else {
      io.out(
        action === 'accept'
          ? 'Show messages from other sessions at once?'
          : 'Put back the setting sideby replaced?',
      )
      for (const g of todo) {
        const from = g.state === 'default' ? 'not set' : `"${g.state}"`
        io.out(
          `  ${tildify(g.file, home)}: crossSessionInbound ${action === 'accept' ? `${from} -> "accept"` : '-> what it was before'}`,
        )
        io.out(c.dim(`    used by ${g.accounts.join(', ')}`))
      }
      for (const g of inbound.inboundLeftAlone(groups))
        io.out(c.dim(`  left alone, ${g.accounts.join(', ')}: ${tilde(g.reason ?? '', home)}`))
      if (action === 'accept')
        io.out(
          'A session then shows a message from another session of yours as soon as it arrives, also in bypass permission mode. Only your own sessions on this computer can send one. Undo it with `sideby messages inbound undo`.',
        )
      io.out(`Run again with --yes to ${verb}.`)
    }
    return EXIT_PREVIEW
  }
  const r = await apply()
  const results = r.results.map((x) => ({ ...x, file: tildify(x.file, home) }))
  if (wantJson) out({ applied: r.ok, results, message: r.message })
  else {
    for (const x of results) io.out(`  ${x.ok ? c.green('ok') : c.red('failed')} ${x.file}: ${x.message}`)
    io.out(r.message)
  }
  return r.ok ? 0 : 1
}

/** `sideby theme` (spec §3.34): list, use, undo, check, preview, import, export and remove Themes. */
export async function cmdTheme(a: ParsedArgs, io: Io): Promise<number> {
  const t = await import('../core/themes.ts')
  const { loadConfig } = await import('../core/config.ts')
  const { DEFAULT_THEME_ID } = await import('../panel/themes.ts')
  const [sub = 'list', target, ...more] = a.positionals
  const wantJson = a.flags.has('json')
  const paths = resolvePaths()
  const usage =
    'usage: sideby theme [list] | use <name> | use --undo | check <name|file> | preview <name|file> | import <file> [--id <name>] [--yes] | export <name> [--out <file>] | remove <name> [--yes] [--json]'
  if (more.length) throw new UsageError(usage)
  const active = async () =>
    (await loadConfig(paths.configFile).catch(() => ({}) as { panel?: { colorTheme?: string } })).panel
      ?.colorTheme ?? DEFAULT_THEME_ID
  // A name, or a path to a Theme File not yet in the themes folder.
  const load = async (ref: string) => {
    if (t.THEME_ID_RE.test(ref) && !ref.endsWith('.json'))
      return { id: ref, theme: await t.exportTheme(paths, ref) }
    const r = await t.readThemeFile(resolve(ref))
    if (!r.theme) throw new UserError(`${ref} ${r.problems.join('; ')}`)
    for (const w of r.warnings) io.err(c.yellow(`! ${w}`))
    return { id: basename(ref, '.json'), theme: r.theme }
  }
  if (sub === 'list') {
    if (target) throw new UsageError(usage)
    const now = await active()
    const themes = (await t.listThemes(paths)).map((e) => ({
      id: e.id,
      name: e.name,
      source: e.source,
      ...(e.path ? { path: tilde(e.path, paths.home) } : {}),
      active: e.id === now,
      problems: e.problems,
      warnings: e.warnings,
    }))
    if (wantJson) json(io, { folder: tilde(t.themesDir(paths), paths.home), themes })
    else {
      for (const e of themes) {
        const mark = e.active ? c.green('●') : ' '
        io.out(`${mark} ${e.id.padEnd(14)} ${e.name}${e.source === 'builtin' ? c.dim(' (built in)') : ''}`)
        for (const p of e.problems) io.out(c.red(`    ✗ ${p}${e.path ? ` (${e.path})` : ''}`))
        for (const w of e.warnings) io.out(c.yellow(`    ! ${w}`))
      }
      io.out(
        c.dim(
          `Switch: sideby theme use <name>. Your Theme Files go in ${tilde(t.themesDir(paths), paths.home)}.`,
        ),
      )
    }
    return 0
  }
  if (sub === 'use') {
    const undo = a.flags.has('undo')
    if (undo === Boolean(target))
      throw new UsageError(
        'usage: sideby theme use <name> | sideby theme use --undo | sideby theme use default [--json]',
      )
    let r: { before: string; after: string; changed?: boolean }
    try {
      r = undo ? await t.undoTheme(paths) : await t.useTheme(paths, target!)
    } catch (e) {
      throw new UserError((e as Error).message)
    }
    if (wantJson) json(io, { before: r.before, after: r.after, changed: r.changed ?? true })
    else
      io.out(
        r.changed === false
          ? `Already using ${r.after}.`
          : `${c.green('✓')} Theme ${r.before} → ${r.after}. The Panel shows it on its next refresh${undo ? '.' : '; undo with `sideby theme use --undo`.'}`,
      )
    return 0
  }
  if (sub === 'check') {
    if (!target) throw new UsageError(usage)
    const { id, theme } = await load(target)
    const pairs = t.contrastPairs(t.themeColors(theme))
    const failing = pairs.filter((p) => !p.ok)
    if (wantJson) json(io, { id, ok: failing.length === 0, pairs, warnings: [] })
    else {
      for (const p of pairs)
        if (p.ratio !== undefined)
          io.out(
            `${p.ok ? c.green('✓') : c.red('✗')} ${p.mode.padEnd(5)} ${`${p.fg} on ${p.bg}`.padEnd(24)} ${p.ratio.toFixed(2)}:1 (needs ${p.min})${p.suggest ? c.dim(`  try ${p.fg}: ${p.suggest}`) : ''}`,
          )
      io.out(
        failing.length
          ? c.yellow(
              `${failing.length} pair(s) too faint. The Panel moves them to the value shown; set those values in the file to choose them yourself.`,
            )
          : `${c.green('✓')} Every pair is readable in light and dark.`,
      )
    }
    return failing.length ? 1 : 0
  }
  if (sub === 'preview') {
    if (!target) throw new UsageError(usage)
    const { theme } = await load(target)
    await t.setPreview(paths, theme)
    const { backgroundPanelPort, findRunningPanel } = await import('../panel/background.ts')
    const port = await backgroundPanelPort(paths)
    const url = port ? await findRunningPanel(paths, port) : undefined
    if (!url) {
      if (wantJson)
        json(io, {
          opened: false,
          hint: 'start the Panel with `sideby ui --background`, then run this again',
        })
      else
        io.err(
          c.yellow('The Panel is not running. Start it with `sideby ui --background`, then run this again.'),
        )
      return 1
    }
    const { openBrowser } = await import('../panel/server.ts')
    const opened = await openBrowser(`${url}?theme=preview`)
    if (wantJson) json(io, { opened, url: `${url}?theme=preview` })
    else
      io.out(
        `Showing ${theme.name} for this one look (${url}?theme=preview); your Theme stays the same. Keep it with \`sideby theme import\` and \`sideby theme use\`.`,
      )
    return 0
  }
  if (sub === 'import') {
    if (!target) throw new UsageError(usage)
    const { id: fromName, theme } = await load(target)
    const idFlag = a.flags.get('id')
    const id = typeof idFlag === 'string' ? idFlag : fromName
    const dest = join(t.themesDir(paths), `${id}.json`)
    const exists = await stat(dest).then(
      () => true,
      () => false,
    )
    if (exists && !a.flags.has('yes')) {
      if (wantJson) json(io, { id, path: tilde(dest, paths.home), replaced: false, exists: true })
      else
        io.out(
          `${tilde(dest, paths.home)} already exists. Replace it with \`sideby theme import ${target} --yes\`.`,
        )
      return EXIT_PREVIEW
    }
    let path: string
    try {
      path = await t.saveThemeFile(paths, id, theme)
    } catch (e) {
      throw new UserError((e as Error).message)
    }
    if (wantJson) json(io, { id, path: tilde(path, paths.home), replaced: exists })
    else io.out(`${c.green('✓')} Saved ${theme.name} as ${id}. Use it with \`sideby theme use ${id}\`.`)
    return 0
  }
  if (sub === 'export') {
    if (!target) throw new UsageError(usage)
    let theme: Awaited<ReturnType<typeof t.exportTheme>>
    try {
      theme = await t.exportTheme(paths, target)
    } catch (e) {
      throw new UserError((e as Error).message)
    }
    const text = `${JSON.stringify(theme, null, 2)}\n`
    const out = a.flags.get('out')
    if (typeof out === 'string') {
      await writeFile(resolve(out), text, { flag: 'wx' }).catch((e: NodeJS.ErrnoException) => {
        throw new UserError(
          e.code === 'EEXIST'
            ? `${out} already exists; pick another file`
            : `cannot write ${out} (${e.code})`,
        )
      })
      if (wantJson) json(io, { id: target, out })
      else
        io.out(
          `${c.green('✓')} Wrote ${out}. Edit it, then \`sideby theme check ${out}\` and \`sideby theme import ${out}\`.`,
        )
    } else if (wantJson) json(io, { id: target, theme })
    else io.out(text.trimEnd())
    return 0
  }
  if (sub === 'remove') {
    if (!target) throw new UsageError(usage)
    if (!a.flags.has('yes')) {
      if (wantJson) json(io, { id: target, removed: false })
      else
        io.out(`This deletes the Theme File ${target}. Run \`sideby theme remove ${target} --yes\` to do it.`)
      return EXIT_PREVIEW
    }
    let r: { path: string; wasActive: boolean }
    try {
      r = await t.removeThemeFile(paths, target)
    } catch (e) {
      throw new UserError((e as Error).message)
    }
    if (wantJson) json(io, { id: target, removed: true, wasActive: r.wasActive })
    else
      io.out(
        `${c.green('✓')} Removed ${tilde(r.path, paths.home)}${r.wasActive ? '; the Panel is back on Sky' : ''}.`,
      )
    return 0
  }
  throw new UsageError(usage)
}

/**
 * `sideby network`: Network Guard (spec §3.35). Without a subcommand shows the switch, the allowed countries and the
 * newest result per address from the cache; `check` asks each address now; `on`, `off`, `allow` and `ip` change the
 * shared settings file (ADR-0099) after a preview (exit 10 without `--yes`).
 */
export async function cmdNetwork(a: ParsedArgs, io: Io, runtime?: Runtime): Promise<number> {
  const [sub, ...rest] = a.positionals
  const { setNetwork } = await import('../core/network.ts')
  const rt = runtime ?? (await createRuntime())
  const asJson = a.flags.has('json')
  if (sub === 'ip') return networkIp(rt, rest, a, io)
  if (sub === 'diagnose') {
    if (rest.length || a.rest.length) throw new UsageError('usage: sideby network diagnose [--json]')
    const d = await rt.networkDiagnose()
    if (asJson) {
      json(io, d)
      return 0
    }
    const { clock } = await import('./format.ts')
    io.out(
      `Offline diagnosis: checked ${clock(d.checkedAt, rt.readContext().now)}; no online trace was sent.`,
    )
    for (const t of d.targets) {
      io.out(`${new URL(t.url).hostname}: ${t.proxy}`)
      if (t.listener)
        io.out(
          `  TCP listener ${t.listener.reachable ? c.green('reachable') : c.red('not reachable')} (${t.listener.host}:${t.listener.port}${t.listener.error ? `, ${t.listener.error}` : ''}).`,
        )
      else if (t.guardSupport !== 'direct')
        io.out('  No local TCP listener probe (remote proxy, invalid address, or no explicit port).')
      if (t.guardSupport === 'unsupported')
        io.out(
          c.yellow(
            '  Network Guard supports HTTP CONNECT only; this proxy scheme is not supported. Configure an HTTP proxy or direct connection, then run `sideby network check`.',
          ),
        )
      else if (t.guardSupport === 'invalid')
        io.out(
          c.yellow(
            '  The proxy address is invalid; correct it in the environment, then start a new session.',
          ),
        )
      io.out(
        `  Guard cache: ${t.guard.status}${t.guard.loc ? `, ${t.guard.loc}` : ''}${t.guard.checkedAt ? `, checked ${clock(t.guard.checkedAt, rt.readContext().now)}` : ', not checked yet'}${t.guard.error ? `, ${t.guard.error}` : ''}.`,
      )
    }
    if (!d.targets.length) io.out('No Claude or Codex trace target is configured.')
    io.out(
      c.dim('A reachable TCP listener does not prove that HTTP CONNECT, SOCKS or the upstream proxy works.'),
    )
    io.out(c.cyan('For a fresh online country check, run `sideby network check`.'))
    return 0
  }
  if (sub === 'on' || sub === 'off' || sub === 'allow') {
    if (sub !== 'allow' && rest.length) throw new UsageError(`usage: sideby network ${sub} [--yes]`)
    if (sub === 'allow' && !rest.length)
      throw new UsageError(
        'usage: sideby network allow <country>... [--yes] (for example: sideby network allow US JP)',
      )
    const change = sub === 'allow' ? { allow: rest } : { guard: sub === 'on' }
    const r = await setNetwork(rt.env, change, { apply: a.flags.has('yes') })
    if (asJson) json(io, r)
    else if (!r.changed) io.out('Nothing to change.')
    else if (!r.applied) {
      const show = (v: { guard: boolean; allow: string[] }) =>
        `${v.guard ? 'on' : 'off'}, allowed: ${v.allow.join(', ') || 'none'}`
      io.out(`Change to ${tildify(r.file, rt.paths.home)}: network ${show(r.before)} → ${show(r.after)}`)
      if (r.after.guard && !r.before.guard)
        io.out(
          c.dim(
            "Claude and Codex accounts started by sideby are then checked before starting and before each prompt and tool call; sideby asks the vendor's own /cdn-cgi/trace through the account's proxy, with no credential.",
          ),
        )
      io.out(c.cyan(`Apply it with \`sideby network ${[sub, ...rest].join(' ')} --yes\`.`))
    } else
      io.out(
        `${c.green('✓')} network check ${r.after.guard ? 'on' : 'off'}, allowed: ${r.after.allow.join(', ') || 'none'}.`,
      )
    return r.changed && !r.applied ? EXIT_PREVIEW : 0
  }
  if ((sub !== undefined && sub !== 'check') || rest.length || a.rest.length)
    throw new UsageError(
      'usage: sideby network [check|diagnose] | sideby network on|off [--yes] | sideby network allow <country>... [--yes] | sideby network ip [lock|add|remove|clear]',
    )
  const s = await rt.networkStatus(sub === 'check' ? { check: true } : {})
  if (asJson) {
    json(io, s)
    return 0
  }
  const state = s.problem
    ? c.red('settings cannot be used')
    : s.active
      ? c.green('on')
      : s.guard
        ? c.yellow(s.ci ? 'on, but not in CI' : 'on')
        : c.dim('off')
  io.out(
    `Network check: ${state}${s.allow.length ? `, allowed: ${s.allow.join(', ')}` : ''}${s.allowIp.length ? `, exit IP limited to ${s.allowIp.length}` : ''}`,
  )
  if (s.problem)
    io.out(
      c.yellow(
        s.problem.state === 'newer'
          ? `${tildify(s.file, rt.paths.home)} has a newer format (${s.problem.reason}) than this sideby understands: until you update sideby (\`sideby update\`), Claude and Codex subscription accounts are refused and messages in sessions sideby started are stopped. API accounts are not affected.`
          : `${tildify(s.file, rt.paths.home)} cannot be read (${s.problem.reason}): until it is fixed or moved away, Claude and Codex subscription accounts are refused and messages in sessions sideby started are stopped. API accounts are not affected.`,
      ),
    )
  else io.out(c.dim(`Settings: ${tildify(s.file, rt.paths.home)}`))
  const { clock, table } = await import('./format.ts')
  const now = rt.readContext().now
  const mark = {
    ok: c.green('ok'),
    blocked: c.red('blocked'),
    unknown: c.red('cannot tell'),
    'not-checked': c.dim('not checked yet'),
  }
  if (s.targets.length)
    io.out(
      table(
        s.targets.map((t) => [
          new URL(t.url).hostname,
          t.loc ?? '-',
          s.allow.length || t.status === 'not-checked'
            ? mark[t.status]
            : c.dim(t.loc ? 'seen' : 'not checked yet'),
          c.dim(
            [
              t.checkedAt ? `checked ${clock(t.checkedAt, now)}` : '',
              t.error ?? '',
              t.blockedByIp ? 'exit IP not in the allowed list' : '',
              t.ipChanged ? 'exit address changed in the last day' : '',
              t.accounts.join(', '),
            ]
              .filter(Boolean)
              .join(' · '),
          ),
        ]),
        ['ADDRESS', 'COUNTRY', 'RESULT', 'NOTE'],
      ),
    )
  const skipped = s.accounts.filter((x) => x.skip)
  if (skipped.length) {
    const why = {
      'third-party': 'third-party endpoint, not checked',
      'at-launch': 'API account, checked when it starts',
      api: 'API account, not checked',
      'not-covered': 'not covered',
    }
    for (const x of skipped) io.out(c.dim(`  ${x.ref}: ${why[x.skip!]}`))
  }
  // ADR-0099: a settings file that cannot be used was explained above, and switching cannot write it.
  if (!s.problem && !s.guard)
    io.out(
      c.cyan(
        s.allow.length
          ? 'Turn it on with `sideby network on --yes`.'
          : 'Choose the countries your requests may leave from, then turn it on: `sideby network allow US JP --yes` and `sideby network on --yes`.',
      ),
    )
  else if (!s.problem && sub !== 'check') io.out(c.dim('Check now with `sideby network check`.'))
  io.out(c.dim('Sessions started without sideby (running `claude` or `codex` directly) are not checked.'))
  return 0
}

const NETWORK_IP_USAGE =
  'usage: sideby network ip [--json] | sideby network ip lock [--yes] | sideby network ip add|remove <ip>... [--yes] | sideby network ip clear [--yes]'

/**
 * `sideby network ip` (spec §3.35, ADR-0099 amendment): the exit addresses allowed besides the country. Without a
 * subcommand lists them (no request); `lock` asks both vendors' trace addresses for the current one and adds it;
 * `add`, `remove` and `clear` change the list. Changes are previewed (exit 10) until `--yes`, also while the check is off.
 */
async function networkIp(rt: Runtime, args: string[], a: ParsedArgs, io: Io): Promise<number> {
  const { lockIps, setNetwork } = await import('../core/network.ts')
  const [op, ...ips] = args
  const asJson = a.flags.has('json')
  if (a.rest.length) throw new UsageError(NETWORK_IP_USAGE)
  const shownIps = (list: readonly string[]) => list.join(', ') || 'any (no IP limit)'
  if (op === undefined) {
    const s = await rt.networkStatus()
    if (asJson) {
      json(io, {
        allowIp: s.allowIp,
        guard: s.guard,
        active: s.active,
        file: s.file,
        ...(s.problem ? { problem: s.problem } : {}),
      })
      return 0
    }
    io.out(`Allowed exit IPs: ${shownIps(s.allowIp)}`)
    if (s.problem)
      io.out(
        c.yellow(
          `${tildify(s.file, rt.paths.home)} cannot be used (${s.problem.reason}); see \`sideby network\`.`,
        ),
      )
    else io.out(c.dim(`Settings: ${tildify(s.file, rt.paths.home)}`))
    if (!s.guard && s.allowIp.length)
      io.out(c.dim('The list applies while the network check is on (`sideby network on --yes`).'))
    io.out(
      c.cyan(
        s.allowIp.length
          ? 'Add the current exit IP with `sideby network ip lock --yes`, or remove one with `sideby network ip remove <ip> --yes`.'
          : 'Allow only the current exit IP with `sideby network ip lock --yes`.',
      ),
    )
    return 0
  }
  if (op !== 'lock' && op !== 'add' && op !== 'remove' && op !== 'clear')
    throw new UsageError(NETWORK_IP_USAGE)
  if ((op === 'lock' || op === 'clear') && ips.length) throw new UsageError(NETWORK_IP_USAGE)
  if ((op === 'add' || op === 'remove') && !ips.length)
    throw new UsageError(
      `usage: sideby network ip ${op} <ip>... [--yes] (for example: sideby network ip ${op} 203.0.113.7)`,
    )
  const exits = op === 'lock' ? await rt.networkExits() : undefined
  const found = exits ? lockIps(exits) : []
  const change =
    op === 'clear' ? { set: [] } : op === 'remove' ? { remove: ips } : { add: op === 'lock' ? found : ips }
  const r = await setNetwork(rt.env, { allowIp: change }, { apply: a.flags.has('yes') })
  if (asJson) {
    json(io, exits ? { ...r, exits } : r)
    return r.changed && !r.applied ? EXIT_PREVIEW : 0
  }
  for (const x of exits ?? [])
    io.out(
      `${new URL(x.url).hostname}: ${x.ip ? `exit IP ${x.ip}${x.loc ? ` (${x.loc})` : ''}` : c.yellow(`could not tell (${x.error ?? 'no answer'}); run \`sideby network ip lock\` again later to add it too`)}`,
    )
  const added = r.after.allowIp.filter((ip) => !r.before.allowIp.includes(ip))
  const removed = r.before.allowIp.filter((ip) => !r.after.allowIp.includes(ip))
  if (!r.changed)
    io.out(
      op === 'lock' || op === 'add'
        ? 'Nothing to change: already allowed.'
        : op === 'remove'
          ? 'Nothing to change: not in the list.'
          : 'Nothing to change: the exit IP is not limited.',
    )
  else if (!r.applied) {
    io.out(
      `Change to ${tildify(r.file, rt.paths.home)}: allowed exit IPs ${shownIps(r.before.allowIp)} → ${shownIps(r.after.allowIp)}`,
    )
    if (!r.before.allowIp.length && r.after.guard)
      io.out(
        c.dim(
          'While the network check is on, requests then go through only when the country is allowed and the exit IP is one of these.',
        ),
      )
    io.out(c.cyan(`Apply it with \`sideby network ip ${args.join(' ')} --yes\`.`))
  } else {
    if (added.length) io.out(`${c.green('✓')} added ${added.join(', ')}.`)
    if (removed.length) io.out(`${c.green('✓')} removed ${removed.join(', ')}.`)
    io.out(`Allowed exit IPs: ${shownIps(r.after.allowIp)}`)
  }
  if (r.changed && !r.after.guard && r.after.allowIp.length)
    io.out(c.dim('The list applies while the network check is on (`sideby network on --yes`).'))
  return r.changed && !r.applied ? EXIT_PREVIEW : 0
}

/** The family a `defer` from inside a session comes from: its Account, else the Host's own variables. */
function deferFamily(env: NodeJS.ProcessEnv): string {
  const ref = env.SIDEBY_ACCOUNT
  if (ref?.includes(':')) return ref.slice(0, ref.indexOf(':'))
  if (env.CLAUDE_CODE_SESSION_ID || env.CLAUDECODE) return 'claude'
  if (env.CODEX_THREAD_ID) return 'codex'
  if (env.ANTIGRAVITY_CONVERSATION_ID) return 'agy'
  return 'unknown'
}

/** What happens to a question nobody answers (Answer Wait, ADR-0077), and how to change it. */
function answerWaitLine(minutes: number | null): string {
  return minutes === null
    ? `If nobody answers: questions shown in a Claude session wait for you, however long. ${c.dim('Change it with `sideby unattended wait <minutes>`.')}`
    : `If nobody answers: after ${minutes} minute${minutes === 1 ? '' : 's'} with Unattended Mode on, the session goes on (the recommended choice; a step needing your OK is skipped). ${c.dim('Change it with `sideby unattended wait <minutes>|off`.')}`
}

/** One line for where Unattended Mode stands now (`ADR-0094`). */
function unattendedLine(
  s: import('../core/unattended.ts').UnattendedStatus,
  now: Date,
  clockText: (atMs: number, nowMs: number) => string,
): string {
  const at = (iso: string) => clockText(Date.parse(iso), now.getTime())
  const slot = s.slot ? ` · Slot "${s.slot}"` : ''
  const eff = s.effective
  if (eff.state === 'asking' && s.reason === 'slot') {
    const whyHere =
      eff.reason === 'probe-failed' ? 'desktop probe failed (asking normally)' : 'recent local activity'
    return `${c.dim('asking normally')} (${whyHere}${s.until ? ` · Slot until ${at(s.until)}` : ''}${slot})`
  }
  if (eff.state === 'unattended' && (eff.reason === 'away-locked' || eff.reason === 'away-idle')) {
    const why = eff.reason === 'away-locked' ? 'screen locked' : 'computer idle'
    return `${c.green('on')} (${why}; pauses on return)`
  }
  if (eff.state === 'unattended' && (eff.reason === 'slot-locked' || eff.reason === 'slot-idle')) {
    const why = eff.reason === 'slot-locked' ? 'screen locked' : 'computer idle'
    return `${c.green('on')} (${why}${eff.until ? ` · until ${at(eff.until)}` : ''}${slot})`
  }
  if (s.reason === 'manual')
    return `${c.green('on')}${eff.until ? ` · until ${at(eff.until)}` : ' · no end: the Schedule covers every hour'} · turned on by hand`
  if (s.reason === 'slot')
    return `${c.green('on')}${s.until ? ` · until ${at(s.until)}` : ' · no end: the Schedule covers every hour'}${slot}`
  if (s.reason === 'session') return `${c.green('on')} for this session only (started with --unattended)`
  if (s.reason === 'paused')
    return `${c.yellow('paused')}${s.until ? ` · auto rules back at ${at(s.until)}` : ' · until you turn it on (`sideby unattended on`)'}${slot}`
  return `${c.dim('off')}${s.next ? ` · next Slot at ${at(s.next.at)}${s.next.slot ? ` (Slot "${s.next.slot}")` : ''}` : ''}`
}

function printSchedule(
  io: Io,
  schedule: readonly import('../core/unattended-state.ts').UnattendedSlot[],
  daysText: (days: readonly import('../core/unattended-state.ts').Day[]) => string,
) {
  if (!schedule.length) {
    io.out(
      c.dim(
        'Schedule: empty. Add weeknights 23:00-08:00 with `sideby unattended schedule preset weeknights`.',
      ),
    )
    return
  }
  io.out('Schedule:')
  schedule.forEach((s, i) => {
    const night = s.end <= s.start ? (s.end === s.start ? ' (whole day)' : ' (next day)') : ''
    io.out(`  ${i + 1}. ${s.name ? `${s.name}  ` : ''}${daysText(s.days)} ${s.start}-${s.end}${night}`)
  })
}

function presenceLine(s: import('../core/unattended.ts').UnattendedStatus): string {
  const p = s.presence
  const when =
    p.reason === 'locked'
      ? 'away (screen locked)'
      : p.reason === 'locked-briefly'
        ? 'here (screen locked a moment ago, not counted as away yet)'
        : p.reason === 'idle'
          ? `away (idle ${Math.floor((p.idleSeconds ?? 0) / 60)}m)`
          : p.reason === 'active'
            ? 'here (recent input, unlocked)'
            : p.reason === 'probe-blocked'
              ? 'unknown (console probe blocked by sandbox)'
              : p.reason === 'probe-failed'
                ? 'unknown (local console probe failed)'
                : 'unknown (not a local graphical console)'
  return `Desktop presence: ${when}  ${c.dim(`ask-while-here: ${s.askWhileHere ? 'on' : 'off'} · when-away: ${s.whenAway.enabled ? `on (${s.whenAway.idleMinutes}m)` : 'off'}`)}`
}

function printUnattended(
  io: Io,
  s: import('../core/unattended.ts').UnattendedStatus,
  now: Date,
  fmt: {
    clockText: (atMs: number, nowMs: number) => string
    daysText: (days: readonly import('../core/unattended-state.ts').Day[]) => string
  },
  opts: { schedule?: boolean } = {},
) {
  io.out(`Unattended Mode: ${unattendedLine(s, now, fmt.clockText)}`)
  io.out(c.dim(presenceLine(s)))
  if (s.askWhileHerePrompt)
    io.out(
      c.cyan(
        'Tip: run `sideby unattended ask-while-here on` so active work during Schedule Slots asks normally.',
      ),
    )
  if (s.problem) io.out(c.red(s.problem))
  if (opts.schedule !== false) printSchedule(io, s.schedule, fmt.daysText)
  if (s.pending)
    io.out(
      `Pending decisions: ${c.yellow(String(s.pending))} open; see them with \`sideby unattended pending\`.`,
    )
  // Attended Sessions (ADR-0075, ADR-0094): shown while effective unattended mode is active.
  if (!s.effective.askNormally && s.attended.length) {
    io.out('Asking you as usual (you typed there in the last 30 minutes):')
    for (const x of s.attended)
      io.out(
        `  ${x.account ?? x.family}${x.cwd ? ` · ${basename(x.cwd)}` : ''} · ${x.sessionId.slice(0, 8)} · until ${fmt.clockText(Date.parse(x.until), now.getTime())}`,
      )
  } else if (!s.effective.askNormally && s.configured)
    io.out(c.dim('Type in a session and it asks you as usual for 30 minutes; the others stay unattended.'))
  io.out(answerWaitLine(s.answerWait))
  if (!s.configured)
    io.out(
      c.cyan(
        'Not set up yet: `sideby unattended on` or `sideby unattended schedule preset weeknights` sets it up, and Claude and Codex sessions sideby starts after that are covered.',
      ),
    )
  else
    io.out(
      c.dim(
        'Covers Claude sessions sideby starts (questions, permission prompts and MCP forms), and new questions in Codex sessions once you trust both `unattended-hook` entries in /hooks (dialogs already shown before stepping away, and Codex approvals, keep waiting). Not pi, desktop apps or Claude/Codex sessions started without sideby.',
      ),
    )
  if (s.agySetup) {
    if (s.agySetup.status === 'enabled')
      io.out(
        c.dim(
          `Antigravity CLI: covered for new questions (every local agy session via ${s.agySetup.file}; already-shown dialogs keep waiting; remove with \`sideby unattended teardown agy\`).`,
        ),
      )
    else if (s.agySetup.status === 'ready')
      io.out(
        c.dim(
          'Antigravity CLI: not set up yet. Run `sideby unattended setup agy` (shows the change first) to cover agy questions.',
        ),
      )
    else io.out(c.yellow(`Antigravity CLI: ${s.agySetup.message}`))
  }
  if (s.grokSetup) {
    if (s.grokSetup.status === 'enabled')
      io.out(
        c.dim(
          `Grok Build: covered for new questions (every Grok session of the Main Account via ${s.grokSetup.file}; remove with \`sideby unattended teardown grok\`).`,
        ),
      )
    else if (s.grokSetup.status === 'ready')
      io.out(
        c.dim(
          'Grok Build: not set up yet. Run `sideby unattended setup grok` (shows the change first) to cover Grok questions.',
        ),
      )
    else io.out(c.yellow(`Grok Build: ${s.grokSetup.message}`))
  }
}

/**
 * `sideby progress`: Progress Reminders (spec §3.42, ADR-0076). Without a subcommand shows whether they are on and how
 * often; `on [--every <minutes>]` and `off` change config `progress` at once (only sideby's config is written, so there
 * is no preview) and print the undo.
 */
export async function cmdProgress(a: ParsedArgs, io: Io): Promise<number> {
  const [sub, ...rest] = a.positionals
  const asJson = a.flags.has('json')
  const usage =
    'usage: sideby progress [status] | sideby progress on [--every <minutes>] | sideby progress off [--json]'
  if (rest.length || a.rest.length) throw new UsageError(usage)
  for (const k of a.flags.keys())
    if (k !== 'json' && !(k === 'every' && sub === 'on'))
      throw new UsageError(`--${k} does not go with \`sideby progress ${sub ?? ''}\`; ${usage}`)
  const { PROGRESS_DEFAULT, PROGRESS_MAX, PROGRESS_MIN, validEvery } = await import(
    '../core/progress-state.ts'
  )
  const rt = await createRuntime()
  const notes = (every: number | undefined) => [
    every === undefined
      ? `Off. While a Claude session sideby started waits on background work (subagents, long commands), it can tell you what it waits for: \`sideby progress on\` (every ${PROGRESS_DEFAULT} minutes; --every <minutes> for another interval).`
      : `On: while a Claude session sideby started waits on background work (subagents, long commands), it tells you every ${every} minutes what it waits for, how long, and whether there is new output.`,
    'Each reminder is one model turn, which reads the whole conversation: it uses quota, and a longer interval uses less.',
    'Turning it on reaches Claude sessions sideby starts from now on; turning it off or changing the interval also reaches running ones. No reminders while a session is unattended.',
    'Codex is not covered: it has no way for sideby to wake a waiting session.',
  ]
  if (sub === undefined || sub === 'status') {
    const v = rt.progressView()
    if (asJson) json(io, { action: 'status', ...v })
    else {
      const [first, ...more] = notes(v.every)
      io.out(first!)
      for (const line of more) io.out(c.dim(line))
    }
    return 0
  }
  if (sub !== 'on' && sub !== 'off') throw new UsageError(usage)
  let every: number | undefined
  if (sub === 'on') {
    const raw = a.flags.get('every')
    const given = raw === undefined ? undefined : Number(raw)
    if (raw !== undefined && !validEvery(given))
      throw new UsageError(
        `--every takes whole minutes from ${PROGRESS_MIN} to ${PROGRESS_MAX} (for example --every 10)`,
      )
    every = given ?? rt.progressView().every ?? PROGRESS_DEFAULT
  }
  const r = await rt.setProgress(every)
  const undo =
    r.before === r.after
      ? undefined
      : r.before === undefined
        ? 'sideby progress off'
        : `sideby progress on --every ${r.before}`
  const message =
    sub === 'on'
      ? r.changed
        ? r.before === undefined
          ? `Progress reminders on: every ${every} minutes. Claude sessions sideby starts from now on get them.`
          : `Progress reminders now every ${every} minutes (was ${r.before}), also in running sessions.`
        : `Progress reminders were already on, every ${every} minutes.`
      : r.changed
        ? 'Progress reminders off, also in running sessions.'
        : 'Progress reminders were already off.'
  if (asJson) {
    json(io, {
      action: sub,
      changed: r.changed,
      on: sub === 'on',
      ...(sub === 'on' ? { every } : {}),
      ...(r.before === undefined ? {} : { before: r.before }),
      ...(undo ? { undo } : {}),
      message,
    })
    return 0
  }
  io.out(r.changed ? `${c.green('✓')} ${message}` : message)
  if (sub === 'on') io.out(c.dim(notes(every).slice(1).join('\n')))
  if (undo && r.changed) io.out(c.dim(`Undo: ${undo}`))
  return 0
}

/**
 * `sideby trust` (spec §3.43, ADR-0078): carried folder trust between Claude accounts. Without a subcommand shows config
 * `claude.carryTrust`, the carries sideby recorded and, while it is on, each Claude account's trust of the folder
 * (`--dir`, default the current one): booleans only. `on` and `off` change the config, `undo` takes the copied marks
 * back; each shows the change first and exits 10 until `--yes`.
 */
export async function cmdTrust(a: ParsedArgs, io: Io): Promise<number> {
  const [sub, ...rest] = a.positionals
  const asJson = a.flags.has('json')
  const usage = 'usage: sideby trust [--dir <path>] | sideby trust on|off [--yes] | sideby trust undo [--yes]'
  if (rest.length || a.rest.length || (sub !== undefined && !['status', 'on', 'off', 'undo'].includes(sub)))
    throw new UsageError(usage)
  const status = sub === undefined || sub === 'status'
  for (const k of a.flags.keys())
    if (k !== 'json' && !(k === 'dir' && status) && !(k === 'yes' && !status))
      throw new UsageError(`--${k} does not go with \`sideby trust ${sub ?? ''}\`; ${usage}`)
  const rt = await createRuntime()
  const home = rt.paths.home
  // Inside text too: a reason names a path in the middle of a sentence.
  const show = (p: string) => tilde(p, home)
  const what =
    'Before sideby starts a Claude session in a folder one of your Claude accounts has not trusted yet, it copies the trust another of your Claude accounts already gave that folder, so Claude Code does not ask "Is this a project you created or one you trust?" again. It never trusts a folder none of your accounts trusted.'
  if (sub === 'on' || sub === 'off') {
    const r = await rt.trustSet(sub === 'on', { apply: a.flags.has('yes') })
    const turnedOffNote =
      'Turning it off keeps the trust sideby already copied; `sideby trust undo` takes it back.'
    if (asJson) {
      json(io, {
        action: sub,
        on: r.applied ? r.after : r.before,
        changed: r.changed,
        applied: r.applied,
        before: r.before,
        after: r.after,
        file: show(r.file),
      })
    } else if (!r.changed) io.out(`Carrying folder trust was already ${sub}.`)
    else if (!r.applied) {
      io.out(`Change to ${show(r.file)}: claude.carryTrust ${r.before} → ${r.after}`)
      io.out(c.dim(sub === 'on' ? what : turnedOffNote))
      io.out(c.cyan(`Apply it with \`sideby trust ${sub} --yes\`.`))
    } else {
      io.out(`${c.green('✓')} Carrying folder trust is ${sub}.`)
      io.out(
        c.dim(
          sub === 'on'
            ? `${what} Each copy prints one line; \`sideby trust undo\` takes them back.`
            : turnedOffNote,
        ),
      )
    }
    return r.changed && !r.applied ? EXIT_PREVIEW : 0
  }
  if (sub === 'undo') {
    const apply = a.flags.has('yes')
    const items = await rt.trustUndo({ apply })
    const out = items.map((x) => ({
      id: x.id,
      account: x.account,
      path: show(x.key),
      from: x.from,
      at: x.at,
      status: x.status,
      ...(x.why ? { why: show(x.why) } : {}),
    }))
    const todo = out.filter((x) => x.status === 'undo')
    const stuck = out.filter((x) => x.status === 'blocked' || x.status === 'busy')
    if (asJson) json(io, { action: 'undo', applied: apply, items: out })
    else if (!out.length) io.out('sideby has not copied any folder trust, so there is nothing to undo.')
    else {
      const word: Record<string, string> = {
        undo: 'will no longer trust',
        undone: c.green('no longer trusts'),
        changed: c.dim('left alone (changed since sideby copied it):'),
        gone: c.dim('left alone (its .claude.json is gone):'),
        blocked: c.yellow('not changed:'),
        busy: c.yellow('not changed:'),
      }
      for (const x of out)
        io.out(
          `  ${x.account} ${word[x.status]} ${x.path}${c.dim(` (copied from ${x.from})`)}${x.why ? ` ${c.dim(x.why)}` : ''}`,
        )
      if (!apply && todo.length) io.out(c.cyan('Take it back with `sideby trust undo --yes`.'))
      else if (!apply) io.out('Nothing to undo: each mark changed since sideby copied it.')
      if (apply && stuck.length)
        io.out(c.cyan('Fix what is named above, then run `sideby trust undo --yes` again.'))
    }
    if (!apply) return todo.length ? EXIT_PREVIEW : 0
    return stuck.length ? 1 : 0
  }
  const dirFlag = a.flags.get('dir')
  if (dirFlag === true) throw new UsageError(`--dir takes a folder; ${usage}`)
  const dir = typeof dirFlag === 'string' ? resolve(dirFlag) : process.cwd()
  const st = await rt.trustStatus(dir)
  if (asJson) {
    json(io, {
      action: 'status',
      on: st.on,
      carried: st.carried.map(({ key, ...x }) => ({ ...x, path: show(key) })),
      ...(st.dir ? { dir: show(st.dir) } : {}),
      ...(st.root
        ? {
            root: {
              kind: st.root.kind,
              ...(st.root.path ? { path: show(st.root.path) } : {}),
              ...(st.root.why ? { why: show(st.root.why) } : {}),
            },
          }
        : {}),
      ...(st.accounts
        ? { accounts: st.accounts.map((x) => (x.problem ? { ...x, problem: show(x.problem) } : x)) }
        : {}),
    })
    return 0
  }
  io.out(`Carry folder trust between Claude accounts: ${st.on ? c.green('on') : c.dim('off')}`)
  if (!st.on) {
    io.out(c.dim(what))
    io.out(c.cyan('Turn it on with `sideby trust on`.'))
  } else if (st.root) {
    const where =
      st.root.kind === 'git'
        ? `git repository; trust is kept for ${show(st.root.path!)}`
        : st.root.kind === 'folder'
          ? 'not in a git repository; trust of this folder or a parent folder counts'
          : `sideby cannot tell (${show(st.root.why!)}), so it copies nothing here`
    io.out(`Folder: ${show(st.dir!)} (${where})`)
    const width = Math.max(0, ...(st.accounts ?? []).map((x) => x.ref.length))
    for (const x of st.accounts ?? []) {
      const state =
        x.trusts === true
          ? c.green('trusts it')
          : x.trusts === false
            ? `asks${x.carryFrom ? c.dim(` · gets ${x.carryFrom}'s trust when sideby starts it here`) : ''}`
            : c.dim(`cannot tell${x.problem ? `: ${show(x.problem)}` : ''}`)
      io.out(`  ${x.ref.padEnd(width)}  ${state}`)
    }
  }
  if (st.carried.length)
    io.out(
      `Copied by sideby: ${st.carried.length} ${st.carried.length === 1 ? 'mark' : 'marks'}${c.dim(' (see or take back with `sideby trust undo`)')}`,
    )
  if (st.on) io.out(c.dim('Turning it off keeps what was copied; `sideby trust undo` takes it back.'))
  return 0
}

/**
 * `sideby speed` (spec §3.52, ADR-0109): whether each Host shows the output speed; `setup|teardown grok [<account>...]`
 * change it, in every Grok account or only the ones named.
 */
export async function cmdSpeed(a: ParsedArgs, io: Io): Promise<number> {
  const [sub, ...rest] = a.positionals
  const asJson = a.flags.has('json')
  const usage =
    'usage: sideby speed [--json] | sideby speed setup|teardown grok [<account>...] [--yes] [--json]'
  const change = sub === 'setup' || sub === 'teardown'
  if (
    a.rest.length ||
    (sub !== undefined && sub !== 'status' && !change) ||
    (change ? !rest.length : rest.length)
  )
    throw new UsageError(usage)
  for (const k of a.flags.keys())
    if (k !== 'json' && !(k === 'yes' && change))
      throw new UsageError(`--${k} does not go with \`sideby speed ${sub ?? ''}\`; ${usage}`)
  const rt = await createRuntime()
  if (!change) {
    const st = await rt.speedStatus()
    if (asJson) {
      json(io, st)
      return 0
    }
    if (!st.hosts.length) io.out('No accounts yet; add one with `sideby new <family> <name>`.')
    const word = {
      on: c.green('on'),
      off: c.yellow('off'),
      partly: c.yellow('partly'),
      unsupported: c.dim('—'),
    }
    for (const h of st.hosts) {
      io.out(`${c.bold(h.title)}: ${word[h.status]} ${c.dim(h.how)}`)
      for (const x of h.accounts ?? []) io.out(`  ${x.account} ${x.status} ${c.dim(x.message)}`)
      if (h.problem) io.out(c.yellow(`  ${h.problem}`))
    }
    return 0
  }
  const [family, ...named] = rest as [string, ...string[]]
  const setup = rt.speedSetup(family)
  const only = named.length
    ? (await Promise.all(named.map((r) => rt.resolve(r)))).map((x) => x.ref)
    : undefined
  const apply = a.flags.has('yes')
  const plan = sub === 'setup' ? await setup.plan(only) : await setup.teardownPlan(only)
  if (plan.status !== 'ready' || !apply) {
    if (asJson) json(io, { action: sub, family, applied: false, plan })
    else {
      io.out(plan.message)
      for (const x of plan.accounts)
        if ((x.status !== 'off' || sub === 'setup') && x.message !== plan.message)
          io.out(`  ${x.account}: ${c.dim(x.message)}`)
      if (plan.status === 'ready') {
        io.out(`\n${sub === 'setup' ? `${setup.summary}\n` : ''}Changes:\n`)
        io.out(plan.diff)
        io.out(
          c.cyan(
            `\nApply it with \`sideby speed ${sub} ${[family, ...named].join(' ')} --yes\`${sub === 'setup' ? `; undo any time with \`sideby speed teardown ${family}\`` : ''}.`,
          ),
        )
      }
    }
    // 10: the change is shown and waits for the user's yes (spec §3.9); agents ask before adding --yes.
    return plan.status === 'blocked' ? 1 : plan.status === 'ready' ? EXIT_PREVIEW : 0
  }
  const after = sub === 'setup' ? await setup.apply(only) : await setup.teardown(only)
  if (asJson) json(io, { action: sub, family, applied: after.changed, plan: after })
  else {
    io.out(`${after.status === 'enabled' ? c.green('✓') : c.red('✗')} ${after.message}`)
    for (const x of after.accounts)
      if (x.message !== after.message) io.out(`  ${x.account}: ${c.dim(x.message)}`)
  }
  return after.status === 'enabled' ? 0 : 1
}

/** `sideby memory [status|on|off]` (spec §3.44, ADR-0081): Shared Project Memory between Claude accounts. */
export async function cmdMemory(a: ParsedArgs, io: Io): Promise<number> {
  const [sub, ...rest] = a.positionals
  const asJson = a.flags.has('json')
  const usage = 'usage: sideby memory [--dir <path>] | sideby memory on|off [--yes]'
  if (rest.length || a.rest.length || (sub !== undefined && !['status', 'on', 'off'].includes(sub)))
    throw new UsageError(usage)
  const status = sub === undefined || sub === 'status'
  for (const k of a.flags.keys())
    if (k !== 'json' && !(k === 'dir' && status) && !(k === 'yes' && !status))
      throw new UsageError(`--${k} does not go with \`sideby memory ${sub ?? ''}\`; ${usage}`)
  const rt = await createRuntime()
  const home = rt.paths.home
  // Inside text too: a reason names a path in the middle of a sentence.
  const show = (p: string) => tilde(p, home)
  const what =
    "Every Claude session sideby starts in another account reads and writes the main account's memory for its project, so what one account learned about a project the next one knows. `sideby doctor --fix` moves memory an account wrote on its own (sessions sideby did not start) into the main account."
  const offNote =
    'Turning it off stops sharing from the next session on; the memory already in the main account stays there.'
  if (sub === 'on' || sub === 'off') {
    const r = await rt.memorySet(sub === 'on', { apply: a.flags.has('yes') })
    if (asJson) {
      json(io, {
        action: sub,
        on: r.applied ? r.after : r.before,
        changed: r.changed,
        applied: r.applied,
        before: r.before,
        after: r.after,
        file: show(r.file),
      })
    } else if (!r.changed) io.out(`Shared memory was already ${sub}.`)
    else if (!r.applied) {
      io.out(`Change to ${show(r.file)}: claude.shareMemory ${r.before} → ${r.after}`)
      io.out(c.dim(sub === 'on' ? what : offNote))
      io.out(c.cyan(`Apply it with \`sideby memory ${sub} --yes\`.`))
    } else {
      io.out(`${c.green('✓')} Shared memory is ${sub}.`)
      io.out(
        c.dim(
          sub === 'on'
            ? `${what} Run \`sideby doctor --fix\` to move what your accounts already wrote.`
            : offNote,
        ),
      )
    }
    return r.changed && !r.applied ? EXIT_PREVIEW : 0
  }
  const dirFlag = a.flags.get('dir')
  if (dirFlag === true) throw new UsageError(`--dir takes a folder; ${usage}`)
  const dir = typeof dirFlag === 'string' ? resolve(dirFlag) : process.cwd()
  const st = await rt.memoryStatus(dir)
  if (asJson) {
    json(io, {
      action: 'status',
      on: st.on,
      main: show(st.main),
      folded: st.folded,
      ...(st.dir
        ? {
            dir: {
              path: show(st.dir.path),
              ...(st.dir.name ? { name: st.dir.name } : {}),
              ...(st.dir.memory ? { memory: show(st.dir.memory) } : {}),
              ...(st.dir.why ? { why: show(st.dir.why) } : {}),
            },
          }
        : {}),
      ...(st.projects ? { projects: st.projects } : {}),
    })
    return 0
  }
  io.out(`Shared memory between Claude accounts: ${st.on ? c.green('on') : c.dim('off')}`)
  if (!st.on) {
    io.out(c.dim(what))
    io.out(c.cyan('Turn it on with `sideby memory on`.'))
  } else {
    if (st.dir)
      io.out(
        st.dir.memory
          ? `Folder: ${show(st.dir.path)} → memory in ${show(st.dir.memory)}`
          : `Folder: ${show(st.dir.path)} → ${c.dim(`keeps each account's own memory (${show(st.dir.why ?? 'sideby cannot tell')})`)}`,
      )
    const pending = (st.projects ?? []).filter((p) => p.pending.length)
    const shared = (st.projects ?? []).filter((p) => p.main > 0).length
    io.out(`Projects with shared memory: ${shared}${c.dim(` (in ${show(st.main)})`)}`)
    if (pending.length) {
      io.out(`Waiting to be moved into the main account (${pending.length}):`)
      for (const p of pending.slice(0, 20))
        io.out(`  ${p.name}  ${c.dim(p.pending.map((x) => `${x.account} ${x.files}`).join(', '))}`)
      if (pending.length > 20) io.out(c.dim(`  … and ${pending.length - 20} more`))
      io.out(c.cyan('Move them with `sideby doctor --fix`.'))
    }
  }
  if (st.folded.length) {
    const files = st.folded.reduce((n, f) => n + f.files, 0)
    io.out(
      `Moved by Doctor: ${files} ${files === 1 ? 'file' : 'files'} from ${st.folded.length} ${st.folded.length === 1 ? 'project folder' : 'project folders'}`,
    )
  }
  if (st.on) io.out(c.dim(offNote))
  return 0
}

/**
 * ADR-0106: `sideby skills [--dir <path>]` (spec §3.49): the Skill Scopes, and what a session in a folder hides.
 * ADR-0107: also config `repoSkills` (spec §3.50), each root with how many skills it keeps and lists on demand.
 * ADR-0108: each root's `collapse` (spec §3.51), and what Claude Code and Codex get in the folder.
 */
export async function cmdSkills(a: ParsedArgs, io: Io): Promise<number> {
  if (a.positionals[0] === 'apply') return cmdSkillsApply(a, io)
  if (a.positionals[0] === 'list') return cmdSkillsList(a, io)
  if (a.positionals[0] === 'workflow') return cmdSkillsWorkflow(a, io)
  if (a.positionals[0] === 'manual') return cmdSkillsManual(a, io)
  const usage =
    'usage: sideby skills [--dir <path>] [--json] | sideby skills list [--dir <path>] [--family <id>] [--account <a>] [--untried] [--limit <n>] | sideby skills workflow [<id>|auto] [--dir <path>] [--yes] | sideby skills manual [<name>...] [--off] [--yes] | sideby skills apply [--dir <path>] [--off] [--yes]'
  if (a.positionals.length || a.rest.length) throw new UsageError(usage)
  for (const k of ['family', 'account', 'limit', 'untried'])
    if (a.flags.has(k)) throw new UsageError(`--${k} goes with \`sideby skills list\`; ${usage}`)
  if (a.flags.has('yes') || a.flags.has('off'))
    throw new UsageError(
      `--yes and --off go with \`sideby skills manual\` or \`sideby skills apply\`; ${usage}`,
    )
  const dirFlag = a.flags.get('dir')
  if (dirFlag === true) throw new UsageError(`--dir takes a folder; ${usage}`)
  const [rt, { SKILL_SCOPE_FAMILIES }] = await Promise.all([
    createRuntime(),
    import('../core/skill-delivery.ts'),
  ])
  const show = (p: string) => tilde(p, rt.paths.home)
  const dir = typeof dirFlag === 'string' ? resolve(dirFlag) : process.cwd()
  const st = await rt.skillScopes(dir)
  const { scope: v, repo, onDemand, collapsed, overrides, codexOff, manual } = st.dir!.skills
  const fileRows = st.repoSkills.flatMap((r, i) =>
    (st.repoFiles[i] ?? []).flatMap((p) => (p ? [{ root: r.root, ...repoFilesJson(p, show) }] : [])),
  )
  if (a.flags.has('json')) {
    json(io, {
      action: 'status',
      scopes: st.scopes,
      repoSkills: st.repoSkills,
      repoFiles: fileRows,
      manualSkills: st.manualSkills,
      families: [...SKILL_SCOPE_FAMILIES],
      dir: {
        path: show(dir),
        ...(v.project ? { project: show(v.project) } : {}),
        hidden: v.status === 'hide' ? v.skills : [],
        ...(v.status === 'hide' ? { scopes: v.scopes } : { why: show(v.why) }),
        ...(repo.status === 'on-demand'
          ? {
              repo: {
                root: repo.root,
                checkout: show(repo.checkout),
                others: repo.others,
                onDemand,
                collapse: repo.collapse,
              },
            }
          : {}),
        overrides,
        manual,
        codexOff,
        hosts: st.dir!.hosts,
      },
    })
    return 0
  }
  const example = `sideby config set skillScopes '[{"name":"work","paths":["~/work"],"skills":["deploy"]}]'`
  const others =
    'sideby changes Claude Code and Codex sessions it starts; Antigravity CLI only in repositories you applied (`sideby skills apply`); other tools (Grok Build, pi) keep their skills as they are, unless a skill manager turns some off in that tool everywhere.'
  if (st.manualSkills.length) {
    io.out(`Only when you call it: ${st.manualSkills.join(', ')}`)
    io.out(
      c.dim(
        `  Here (${show(dir)}): ${manual.length ? `Claude Code does not show the AI ${manual.join(', ')}` : 'nothing more is hidden from the AI'}. \`sideby skills manual\` shows and changes them.`,
      ),
    )
  }
  if (!st.scopes.length && !st.repoSkills.length) {
    io.out(
      st.manualSkills.length
        ? 'No skill scopes yet: no skill is kept to some folders.'
        : 'No skill scopes yet: every skill shows in every project.',
    )
    io.out(
      c.dim(
        'A skill scope keeps some skills to some folders: Claude Code and Codex sessions sideby starts in a git project outside them do not see those skills.',
      ),
    )
    io.out(c.cyan(`Add one with \`${example}\` (it shows the change first), or ask your AI.`))
    return 0
  }
  if (st.scopes.length) {
    io.out('Skill scopes (Claude Code and Codex sessions sideby starts):')
    for (const s of st.scopes)
      io.out(`  ${s.name}  ${s.paths.join(', ')}  ${c.dim(`→ ${s.skills.join(', ') || '(no skills)'}`)}`)
    io.out(
      v.status === 'hide'
        ? `Here (${show(v.project)}): hides ${v.skills.length} ${v.skills.length === 1 ? 'skill' : 'skills'}: ${v.skills.join(', ')}`
        : `Here (${show(dir)}): ${c.dim(`every skill stays visible (${show(v.why)})`)}`,
    )
  }
  if (st.repoSkills.length) {
    io.out('Repository skills on demand (skills a repository ships that the AI sees only when needed):')
    for (const r of st.repoSkills)
      io.out(
        r.why
          ? `  ${r.root}  ${c.dim(`(${r.why})`)}`
          : `  ${r.root}  ${r.kept} kept, ${r.onDemand.length} on demand${Object.keys(r.collapse).length ? `, ${Object.keys(r.collapse).length} collapsed` : ''}  ${c.dim(`(${r.others})`)}`,
      )
    if (repo.status === 'on-demand') {
      io.out(
        `Here (${show(repo.checkout)}): ${onDemand.length} on demand${onDemand.length ? `: ${onDemand.join(', ')}` : ''}`,
      )
      if (collapsed.length)
        io.out(
          `Collapsed here: ${collapsed.map((k) => `${k} (${overrides[k]})`).join(', ')}${c.dim(`; Codex turns off ${codexOff.length} in all`)}`,
        )
    }
    for (const f of fileRows) {
      const title = rt.families.get(f.family)?.title ?? f.family
      const due = f.checkouts.filter((x) => x.state === 'missing' || x.state === 'stale').length
      io.out(
        f.applied
          ? `  ${title} in ${f.root}: applied to ${f.checkouts.length - due} of ${f.checkouts.length} checkouts${due ? c.cyan(` (run \`sideby skills apply --dir ${f.root}\` to update ${due})`) : ''}`
          : c.dim(
              `  ${title} in ${f.root}: not applied; \`sideby skills apply --dir ${f.root}\` writes ${f.file} into its checkouts`,
            ),
      )
    }
  }
  io.out(c.dim(others))
  io.out(
    c.dim(
      'Sessions sideby does not start (plain `claude`, a resume of a main-account session, other apps) keep every skill.',
    ),
  )
  io.out(
    c.dim(
      `Change them with \`sideby config set skillScopes '<json list>'\` or \`sideby config set repoSkills '<json list>'\`.`,
    ),
  )
  return 0
}

/**
 * ADR-0135: `sideby skills list [--dir <path>] [--family <id>] [--account <a>] [--untried] [--limit <n>]` (spec
 * §3.61): the skills a session in the folder can use, newest first, each with a hint and what to type. Reads only.
 */
/** ADR-0141: `sideby skills workflow [<id>|auto]`: the workflows the Skills lists can show here, and the choice. */
async function cmdSkillsWorkflow(a: ParsedArgs, io: Io): Promise<number> {
  const usage = 'usage: sideby skills workflow [<id>|auto] [--dir <path>] [--yes] [--json]'
  const [, id, ...extra] = a.positionals
  if (extra.length || a.rest.length) throw new UsageError(usage)
  for (const k of ['family', 'account', 'limit', 'untried', 'off'])
    if (a.flags.has(k)) throw new UsageError(`--${k} does not go with \`sideby skills workflow\`; ${usage}`)
  const dir = a.flags.get('dir')
  if (dir === true || dir === '') throw new UsageError(`--dir takes a folder; ${usage}`)
  const yes = a.flags.has('yes')
  const rt = await createRuntime()
  const r = await rt.skillWorkflow({ dir: resolve(dir ?? process.cwd()), ...(id ? { id } : {}), apply: yes })
  const waits = r.changed && !r.applied
  if (a.flags.has('json')) {
    json(io, { action: 'workflow', ...r })
    return waits ? EXIT_PREVIEW : 0
  }
  const where = dir ? ` --dir '${dir.replaceAll("'", "'\\''")}'` : ''
  const nameOf = (x: string | undefined) =>
    x && x !== 'auto' ? (r.workflows.find((w) => w.id === x)?.name ?? x) : 'the one sideby picks'
  if (id && r.applied) io.out(`${c.green('✓')} Your skills now show ${nameOf(id)}.`)
  else if (waits) {
    io.out(`Show another workflow with your skills: ${nameOf(r.chosen)} → ${nameOf(id)}`)
    io.out(c.cyan(`Run \`sideby skills workflow ${id}${where} --yes\` to save.`))
  } else if (id) io.out(`Your skills already show ${nameOf(id)}.`)
  else if (!r.workflows.length)
    io.out(
      'No workflow fits the skills here yet. Add some skills, or write one: `sideby skills --help` shows how.',
    )
  else {
    const wide = Math.max(...r.workflows.map((w) => w.id.length))
    for (const w of r.workflows)
      io.out(
        `${w.id === r.current ? c.green('●') : ' '} ${w.id.padEnd(wide)}  ${w.name}${c.dim(` · ${w.skills} ${w.skills === 1 ? 'skill' : 'skills'}${w.own ? ' · yours' : ''}`)}`,
      )
    io.out(c.dim(`Switch: sideby skills workflow <id>${where} --yes`))
  }
  return waits ? EXIT_PREVIEW : 0
}

/** ADR-0143: `sideby skills manual [<name>...] [--off]` (spec §3.63): the skills only the user calls, and the choice. */
async function cmdSkillsManual(a: ParsedArgs, io: Io): Promise<number> {
  const usage =
    'usage: sideby skills manual [<name>...] [--off] [--dir <path>] [--account <a>] [--yes] [--json]'
  const names = a.positionals.slice(1)
  if (a.rest.length) throw new UsageError(usage)
  for (const k of ['family', 'limit', 'untried'])
    if (a.flags.has(k)) throw new UsageError(`--${k} does not go with \`sideby skills manual\`; ${usage}`)
  const [dir, account] = ['dir', 'account'].map((k) => {
    const v = a.flags.get(k)
    if (v === true || v === '') throw new UsageError(`--${k} needs a value; ${usage}`)
    return v
  })
  const [off, yes] = [a.flags.has('off'), a.flags.has('yes')]
  if (!names.length && (off || yes))
    throw new UsageError(`name the skills to ${off ? 'move back' : 'keep for your own calls'}; ${usage}`)
  const rt = await createRuntime()
  const r = await rt.skillManual({
    dir: resolve(dir ?? process.cwd()),
    names,
    off,
    apply: yes,
    ...(account ? { account } : {}),
  })
  const waits = r.changed && !r.applied
  if (a.flags.has('json')) {
    json(io, { action: 'manual', ...r })
    return waits ? EXIT_PREVIEW : 0
  }
  const quoted = (x: string) => (/^[\w@%+=:,./-]+$/.test(x) ? x : `'${x.replaceAll("'", "'\\''")}'`)
  const what = (r.changes ?? []).join(', ')
  const ais = (hides: Record<string, boolean>, hidden: boolean) =>
    Object.entries(hides).flatMap(([id, h]) => (h === hidden ? [rt.families.get(id)?.title ?? id] : []))
  if (names.length && !r.changed)
    io.out(
      off
        ? `The AI may already use ${(r.names ?? []).join(', ')}.`
        : `Already only for your own calls: ${(r.names ?? []).join(', ')}.`,
    )
  else if (names.length) {
    io.out(
      `${r.applied ? `${c.green('✓')} ` : ''}${off ? 'Let the AI use it too' : 'Only when you call it'}: ${what}`,
    )
    for (const x of r.changesInfo ?? []) {
      const [hid, seen] = [ais(x.hides, true), ais(x.hides, false)]
      const said = [
        ...(hid.length ? [`hidden from the AI in ${hid.join(', ')}`] : []),
        ...(seen.length ? [`the AI sees it in ${seen.join(', ')}`] : []),
      ]
      if (said.length) io.out(`  ${x.name}: ${said.join('; ')}`)
    }
    io.out(
      c.dim(
        `Counts from the next session you open with sideby.${off ? '' : ' You can still call it everywhere.'}`,
      ),
    )
    const more = `${dir ? ` --dir ${quoted(dir)}` : ''}${account ? ` --account ${quoted(account)}` : ''}`
    io.out(
      waits
        ? c.cyan(
            `Run \`sideby skills manual ${(r.changes ?? []).join(' ')}${off ? ' --off' : ''}${more} --yes\` to save.`,
          )
        : c.dim(
            `Undo: sideby skills manual ${(r.changes ?? []).join(' ')}${off ? '' : ' --off'}${more} --yes`,
          ),
    )
  } else if (!r.skills.length && !r.notHere.length) {
    io.out('No skill is only for your own calls yet: the AI sees them all.')
    io.out(c.cyan('Keep one for yourself with `sideby skills manual <name>` (it shows the change first).'))
  } else {
    io.out('Only when you call it:')
    for (const s of r.skills) {
      const seen = ais(s.hides, false)
      const notes = [
        ...(s.manualBy === 'own' ? ['set by the skill itself'] : []),
        ...(seen.length ? [`still seen by the AI in ${seen.join(', ')}`] : []),
      ]
      io.out(`  ${s.name}${notes.length ? c.dim(`  ${notes.join('; ')}`) : ''}`)
    }
    if (r.notHere.length) io.out(c.dim(`  not in this folder: ${r.notHere.join(', ')}`))
    io.out(c.dim('Let the AI use one too: sideby skills manual <name> --off'))
  }
  return waits ? EXIT_PREVIEW : 0
}

async function cmdSkillsList(a: ParsedArgs, io: Io): Promise<number> {
  const usage =
    'usage: sideby skills list [--dir <path>] [--family <id>] [--account <a>] [--untried] [--limit <n>] [--json]'
  if (a.positionals.length > 1 || a.rest.length) throw new UsageError(usage)
  for (const k of ['yes', 'off'])
    if (a.flags.has(k)) throw new UsageError(`--${k} goes with \`sideby skills apply\`; ${usage}`)
  const value = (k: string) => {
    const v = a.flags.get(k)
    if (v === true || v === '') throw new UsageError(`--${k} needs a value; ${usage}`)
    return v
  }
  const [dirFlag, family, account, limitFlag] = ['dir', 'family', 'account', 'limit'].map(value)
  const limit = limitFlag === undefined ? undefined : Number(limitFlag)
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1))
    throw new UsageError(`--limit takes a whole number from 1; ${usage}`)
  const rt = await createRuntime()
  const dir = resolve(dirFlag ?? process.cwd())
  if (
    !(await stat(dir).then(
      (st) => st.isDirectory(),
      () => false,
    ))
  )
    throw new UserError(
      `${tilde(dir, rt.paths.home)} is not a folder; give --dir the folder a session runs in.`,
      {
        code: 'not-found',
      },
    )
  const r = await rt.skillList({ dir, ...(family ? { family } : {}), ...(account ? { account } : {}) })
  const { closeHistory, skillCalls } = await import('../core/history.ts')
  const { skillUntried } = await import('../panel/page-logic.ts')
  const calls = a.flags.has('untried')
    ? await skillCalls(
        rt,
        r.skills.map((s) => s.name),
        { sync: true },
      ).finally(() => closeHistory(rt))
    : undefined
  const match = calls ? r.skills.filter((s) => skillUntried(s, calls, Date.now())) : r.skills
  const skills = limit === undefined ? match : match.slice(0, limit)
  if (a.flags.has('json')) {
    json(io, {
      action: 'list',
      ...r,
      ...(calls ? { usageKnown: calls.known } : {}),
      total: match.length,
      skills,
    })
    return 0
  }
  for (const p of r.problems) io.err(c.yellow(p))
  const asked = r.families.find((f) => f.id === r.family)
  const some = (n: number) => `${n} ${n === 1 ? 'skill' : 'skills'}`
  if (asked && !asked.known) {
    io.out(
      `sideby does not know where ${asked.title} keeps its skills, so it cannot list them. Look in ${asked.title} itself.`,
    )
    return 0
  }
  if (calls && !calls.known) {
    io.out('sideby cannot tell yet: its Session History has not been read, or is off.')
    io.out(
      c.cyan(
        'Run `sideby history` once and try again (`sideby config set history.index true` if you turned it off).',
      ),
    )
    return 0
  }
  if (calls && r.skills.length && !skills.length) {
    io.out('You have called every skill you added in the last 30 days. `sideby skills list` shows them all.')
    return 0
  }
  if (!skills.length) {
    const looked = [...new Set(r.families.flatMap((f) => (!asked || f.id === asked.id ? f.lookedIn : [])))]
    io.out(asked ? `${asked.title} has no skills in ${r.dir.path}.` : `No skills found for ${r.dir.path}.`)
    io.out(c.dim(`Looked in: ${looked.join(', ')}`))
    if (r.elsewhere) io.out(c.dim(`${some(r.elsewhere)} only in folders other tools read.`))
    io.out(
      c.cyan(
        'A skill is a folder with a SKILL.md in it. Add one with `npx skills add <owner/repo> -g`, or ask your AI to write one, then run this again.',
      ),
    )
    return 0
  }
  const titles = new Map(r.families.map((f) => [f.id, f.title]))
  const WHY: Record<string, string> = {
    scope: 'a skill scope keeps it to other folders',
    repo: 'set in repoSkills',
    manual: 'your choice in `sideby skills manual`',
    excluded: 'excluded in its skills.json',
  }
  const NOTE: Record<string, string> = {
    'name-only': 'listed by name only',
    'on-demand': 'the AI does not see it; you can still call it',
    off: 'off here',
  }
  const note = (h: (typeof skills)[number]['families'][string]) =>
    NOTE[h.state] ? `${NOTE[h.state]}${h.why && WHY[h.why] ? ` (${WHY[h.why]})` : ''}` : ''
  for (const s of skills) {
    const day = s.installedAt ? c.dim(`  ${s.installedAt.slice(0, 10)}`) : ''
    const mine = asked ? s.families[asked.id] : undefined
    const manual = mine ? mine.manual || mine.hides : s.manualBy
    io.out(`${mine?.invocation ?? s.name}${manual ? c.dim('  only when you call it') : ''}${day}`)
    io.out(`  ${s.hint ?? c.dim('(no description)')}`)
    const say = mine ? mine.say : s.say
    if (say) io.out(c.dim(`  e.g. ${say}`))
    if (mine) {
      if (note(mine)) io.out(c.yellow(`  ${note(mine)}`))
      continue
    }
    const has = Object.entries(s.families).filter(([, h]) => h.state !== 'missing')
    io.out(
      c.dim(
        `  ${has.map(([id, h]) => `${titles.get(id)} ${h.invocation ?? ''}${note(h) ? ` [${note(h)}]` : ''}`.trim()).join(' · ') || 'no tool loads it as it is'}`,
      ),
    )
  }
  if (skills.length < match.length)
    io.out(c.dim(`${match.length - skills.length} more; raise --limit to see them.`))
  if (r.elsewhere) io.out(c.dim(`And ${some(r.elsewhere)} only in folders other tools read.`))
  return 0
}

/** ADR-0120: one repo-file plan as `sideby skills --json` and `sideby skills apply --json` print it. */
function repoFilesJson(p: import('../core/skill-delivery.ts').RepoFilesPlan, show: (p: string) => string) {
  return {
    family: p.family,
    file: p.file,
    main: show(p.main),
    applied: p.applied,
    checkouts: p.checkouts.map((x) => ({ checkout: show(x.checkout), state: x.state, off: x.want })),
  }
}

/**
 * ADR-0120: `sideby skills apply [--dir <path>] [--off] [--yes]` (spec §3.57): writes (or with `--off` removes) the
 * repository skill file each repo-file Host (Antigravity CLI) reads, in every checkout of the repository `--dir` lies
 * in, plus two lines in its `.git/info/exclude`. Shows the change and exits 10 without `--yes`.
 */
async function cmdSkillsApply(a: ParsedArgs, io: Io): Promise<number> {
  const usage = 'usage: sideby skills apply [--dir <path>] [--off] [--yes] [--json]'
  if (a.positionals.length > 1 || a.rest.length) throw new UsageError(usage)
  const dirFlag = a.flags.get('dir')
  if (dirFlag === true) throw new UsageError(`--dir takes a folder; ${usage}`)
  const rt = await createRuntime()
  const show = (p: string) => tilde(p, rt.paths.home)
  const dir = typeof dirFlag === 'string' ? resolve(dirFlag) : process.cwd()
  const off = a.flags.has('off')
  const yes = a.flags.has('yes')
  const { planChanges } = await import('../core/skill-delivery.ts')
  const before = await rt.skillFiles(dir, { off })
  if (!before.plans.length)
    throw new UserError(
      `${show(dir)} is not inside a git repository; run it with --dir <a checkout of the repository>.`,
      {
        code: 'not-a-repository',
      },
    )
  if (!off && !before.plans.some((p) => p.root))
    throw new UserError(
      `No repoSkills entry names ${show(before.plans[0]!.main)}; add one first (sideby config set repoSkills '<whole list>'), or ask your AI.`,
      { code: 'no-repo-skills' },
    )
  const due = before.plans.some((p) => planChanges(p, off))
  const r = yes && due ? await rt.skillFiles(dir, { off, apply: true }) : null
  const plans = r?.plans ?? before.plans
  if (a.flags.has('json')) {
    json(io, {
      action: off ? 'off' : 'apply',
      applied: Boolean(r?.changed),
      changed: due,
      plans: plans.map((p) => repoFilesJson(p, show)),
      written: (r?.written ?? []).map(show),
      removed: (r?.removed ?? []).map(show),
      failed: (r?.failed ?? []).map((f) => ({ checkout: show(f.checkout), error: show(f.error) })),
      ...(r?.failed.length
        ? {
            error: `${r.failed.length} checkout${r.failed.length === 1 ? '' : 's'} could not be changed; see failed[] for what to do, then run the command again`,
            code: 'write-failed',
          }
        : {}),
    })
    if (r?.failed.length) return 1
    return due && !yes ? EXIT_PREVIEW : 0
  }
  for (const p of before.plans) {
    const title = rt.families.get(p.family)?.title ?? p.family
    io.out(
      off
        ? `${title}: remove sideby's ${p.file} from the checkouts of ${show(p.main)}`
        : `${title} reads ${p.file} in each checkout of ${show(p.main)}; sideby keeps it listing only what config repoSkills keeps:`,
    )
    for (const x of p.checkouts) {
      const what =
        x.state === 'missing'
          ? `write (${x.want.length} turned off)`
          : x.state === 'stale'
            ? x.want.length
              ? `update (${x.want.length} turned off)`
              : 'remove'
            : x.state === 'current'
              ? 'up to date'
              : x.state === 'foreign'
                ? c.yellow("leave it: the file there is not sideby's")
                : c.yellow('leave it: it is a link or cannot be read')
      io.out(`  ${show(x.checkout)}  ${what}`)
    }
    if (p.applied === off)
      io.out(
        `  ${show(p.main)}/.git/info/exclude  ${off ? 'remove' : 'add'} sideby's two lines${off ? '' : ` so git does not list the file; a new worktree gets it when sideby starts a session there`}`,
      )
  }
  if (!due) {
    io.out(c.dim('Nothing to change.'))
    return 0
  }
  if (!yes) {
    io.out(c.cyan(`Run again with --yes to ${off ? 'remove' : 'write'} it.`))
    return EXIT_PREVIEW
  }
  for (const f of r?.failed ?? []) io.err(c.red(show(f.error)))
  if (r?.failed.length) return 1
  io.out(
    off
      ? c.green(`Removed from ${r?.removed.length ?? 0} checkouts.`)
      : c.green(
          `Written to ${r?.written.length ?? 0} checkouts. Undo: sideby skills apply --off --yes --dir ${show(before.plans[0]!.main)}`,
        ),
  )
  return 0
}

/** `sideby unattended …` (spec §3.37, ADR-0058): status, on and off, the Schedule, Pending Decisions and `defer`. */
export async function cmdUnattended(a: ParsedArgs, io: Io): Promise<number> {
  const [sub, ...rest] = a.positionals
  const asJson = a.flags.has('json')
  const allow = (...names: string[]) => {
    for (const k of a.flags.keys())
      if (k !== 'json' && !names.includes(k))
        throw new UsageError(
          `--${k} does not go with \`sideby unattended ${sub ?? ''}\`; run \`sideby unattended --help\``,
        )
    if (a.rest.length) throw new UsageError('`sideby unattended` takes no arguments after `--`')
  }
  const [u, { clockText, daysText }, rt] = await Promise.all([
    import('../core/unattended.ts'),
    import('../core/unattended-state.ts'),
    createRuntime(),
  ])
  const clock2 = (iso: string, at: Date) => clockText(Date.parse(iso), at.getTime())
  const unFmt = { clockText, daysText }
  const families = [...rt.families.keys()]
  const paths = rt.paths
  const env = rt.readContext().env
  const now = () => rt.readContext().now
  const { RUNTIME_DESKTOP_PRESENCE } = await import('../runtime.ts')
  const probeDesktop = RUNTIME_DESKTOP_PRESENCE.get(rt)
  const syncMenubar = async () => {
    const { nudgeMenubar } = await import('../menubar/hotkey.ts')
    await nudgeMenubar({ home: paths.home }).catch(() => false)
  }
  const { checkUnattendedEnded } = await import('../core/unattended-ended.ts')
  // Turning it off or on may end a stretch: notice it now, not at the next command (spec §3.37).
  const noticeEnd = () => checkUnattendedEnded(paths, async (ctx) => void (await rt.unattendedEnded(ctx)))
  const show = (change: import('../core/unattended.ts').UnattendedChange, done: string) => {
    if (asJson) {
      json(io, { ...change.status, changed: change.changed, ...(change.undo ? { undo: change.undo } : {}) })
      return 0
    }
    io.out(change.changed ? `${c.green('✓')} ${done}` : done)
    printUnattended(io, change.status, now(), unFmt)
    if (change.undo) io.out(c.dim(`Undo: ${change.undo}`))
    return 0
  }

  if (sub === undefined || sub === 'status') {
    allow()
    if (rest.length) throw new UsageError('usage: sideby unattended [status] [--json]')
    const s = await rt.unattendedStatus()
    if (asJson) json(io, s)
    else printUnattended(io, s, now(), unFmt)
    return 0
  }

  if (sub === 'on') {
    allow('for', 'until', 'slot-end')
    if (rest.length)
      throw new UsageError(
        'usage: sideby unattended on [--for <n>h|<n>m | --until <HH:MM|date and time> | --slot-end]',
      )
    const status = await rt.unattendedStatus()
    const value = (k: string) => {
      const v = a.flags.get(k)
      return typeof v === 'string' ? v : undefined
    }
    const r = u.onUntil(
      {
        ...(a.flags.has('for') ? { for: value('for') ?? '' } : {}),
        ...(a.flags.has('until') ? { until: value('until') ?? '' } : {}),
        ...(a.flags.has('slot-end') ? { slotEnd: true } : {}),
      },
      status.schedule,
      now(),
    )
    if ('error' in r) throw new UsageError(r.error)
    const change = await u.turnUnattendedOn({
      paths,
      families,
      until: r.until,
      env,
      now: now(),
      probeDesktop,
    })
    await noticeEnd()
    await syncMenubar()
    return show(change, `Unattended Mode is on until ${clock2(new Date(r.until).toISOString(), now())}.`)
  }

  if (sub === 'off') {
    allow()
    if (rest.length) throw new UsageError('usage: sideby unattended off [--json]')
    const change = await u.turnUnattendedOff({ paths, families, env, now: now(), probeDesktop })
    await noticeEnd()
    if (change.changed) await syncMenubar()
    const s = change.status
    return show(
      change,
      !change.changed
        ? s.reason === 'paused'
          ? s.until
            ? 'Unattended Mode auto rules are already paused.'
            : 'Unattended Mode is already paused until you turn it on.'
          : s.reason === 'session'
            ? 'Unattended Mode is off for the computer; this session was started with --unattended and stays on.'
            : 'Unattended Mode is already off.'
        : s.reason === 'paused'
          ? s.until
            ? `Unattended Mode auto rules are paused until ${clock2(s.until, now())}.`
            : 'Unattended Mode is paused until you turn it on: your Schedule covers every hour, so it has no end.'
          : 'Unattended Mode is off.',
    )
  }

  if (sub === 'pause') {
    allow('for', 'until')
    if (rest.length > 1 || (rest.length === 1 && rest[0] !== 'off'))
      throw new UsageError(
        'usage: sideby unattended pause [--for <n>h|<n>m | --until <HH:MM|date and time> | off] [--json]',
      )
    const off = rest[0] === 'off'
    if (off && (a.flags.has('for') || a.flags.has('until')))
      throw new UsageError('choose --for, --until, or `pause off`, not both')
    if (a.flags.has('for') && a.flags.has('until')) throw new UsageError('choose one of --for and --until')
    const rawFor = a.flags.get('for')
    if (a.flags.has('for') && (typeof rawFor !== 'string' || !rawFor.trim()))
      throw new UsageError(
        '--for takes hours or minutes up to 72h, such as `sideby unattended pause --for 1h`',
      )
    const rawUntil = a.flags.get('until')
    if (a.flags.has('until') && (typeof rawUntil !== 'string' || !rawUntil.trim()))
      throw new UsageError(
        '--until takes a time such as 07:30, or a date and time such as 2026-11-02T07:30; use one of those',
      )
    const change = await u.pauseUnattended({
      paths,
      families,
      ...(typeof rawFor === 'string' ? { for: rawFor } : {}),
      ...(typeof rawUntil === 'string' ? { until: rawUntil } : {}),
      ...(off ? { off: true } : {}),
      env,
      now: now(),
      probeDesktop,
    })
    await noticeEnd()
    if (change.changed) await syncMenubar()
    const s = change.status
    return show(
      change,
      off
        ? change.changed
          ? 'Resumed automatic Unattended Mode rules.'
          : 'Automatic Unattended Mode rules were not paused.'
        : s.effective.until
          ? `Paused automatic Unattended Mode rules until ${clock2(s.effective.until, now())}.`
          : 'Paused automatic Unattended Mode rules until you turn Unattended Mode on.',
    )
  }

  if (sub === 'ask-while-here' || sub === 'when-away') {
    allow()
    const usage = `usage: sideby unattended ${sub} [on|off] [--json]`
    if (rest.length > 1 || (rest.length === 1 && rest[0] !== 'on' && rest[0] !== 'off'))
      throw new UsageError(usage)
    if (rest.length === 0) {
      const s = await rt.unattendedStatus()
      if (asJson) json(io, s)
      else printUnattended(io, s, now(), unFmt)
      return 0
    }
    const enabled = rest[0] === 'on'
    const change =
      sub === 'ask-while-here'
        ? await u.setAskWhileHere({ paths, families, enabled, env, now: now(), probeDesktop })
        : await u.setWhenAway({ paths, families, enabled, env, now: now(), probeDesktop })
    if (change.changed) await syncMenubar()
    const label =
      sub === 'ask-while-here'
        ? enabled
          ? 'Schedule Slots now ask normally while you are active at this computer.'
          : 'Schedule Slots now ignore local activity and run unattended whenever scheduled.'
        : enabled
          ? 'Unattended Mode will now activate automatically when your Mac is locked or idle for 10+ minutes.'
          : 'Turned off automatic Unattended Mode when away.'
    return show(change, change.changed ? label : `Already ${rest[0]}. ${label}`)
  }

  if (sub === 'setup' || sub === 'teardown') {
    allow(...(sub === 'setup' ? ['yes'] : []))
    if (rest.length !== 1)
      throw new UsageError(
        `usage: sideby unattended ${sub} <family>${sub === 'setup' ? ' [--yes]' : ''} [--json] (for example: sideby unattended ${sub} agy, or grok)`,
      )
    const familyId = rest[0]!
    if (!rt.unattendedSetup)
      throw new UserError('Unattended Mode setup is not supported by this runtime', { code: 'no-setup' })
    return runSetup(a, io, rt, 'unattended', sub, familyId, rt.unattendedSetup(familyId))
  }

  if (sub === 'schedule') {
    const [action, ...args] = rest
    if (action === undefined) {
      allow()
      const s = await rt.unattendedStatus()
      if (asJson) json(io, s)
      else printSchedule(io, s.schedule, daysText)
      return 0
    }
    if (action === 'add') {
      allow('days', 'from', 'to', 'name', 'at')
      if (args.length)
        throw new UsageError(
          'usage: sideby unattended schedule add --days <mon-fri|sat,sun|…> --from HH:MM --to HH:MM [--name <name>]',
        )
      const get = (k: string) => {
        const v = a.flags.get(k)
        return typeof v === 'string' ? v : undefined
      }
      const slot = u.slotFromOptions({
        ...(get('days') !== undefined ? { days: get('days')! } : {}),
        ...(get('from') !== undefined ? { from: get('from')! } : {}),
        ...(get('to') !== undefined ? { to: get('to')! } : {}),
        ...(get('name') !== undefined ? { name: get('name')! } : {}),
      })
      if ('error' in slot) throw new UsageError(slot.error)
      const at = get('at')
      if (at !== undefined && !/^[1-9]\d{0,2}$/.test(at))
        throw new UsageError(
          '--at takes a position such as 1 (the first Slot); leave it out to add at the end',
        )
      const change = await u.addUnattendedSlot({
        paths,
        families,
        slot,
        env,
        probeDesktop,
        ...(at ? { at: Number(at) } : {}),
      })
      await noticeEnd()
      if (change.changed) await syncMenubar()
      return show(change, change.changed ? 'Added the Slot.' : 'That Slot is already in the Schedule.')
    }
    if (action === 'remove') {
      allow()
      const n = args[0]
      if (args.length !== 1 || !n || !/^[1-9]\d{0,2}$/.test(n))
        throw new UsageError(
          'usage: sideby unattended schedule remove <number>, the number `sideby unattended` shows (1 is the first)',
        )
      const change = await u.removeUnattendedSlot({ paths, families, n: Number(n), env, probeDesktop })
      await noticeEnd()
      if (change.changed) await syncMenubar()
      return show(change, `Removed Slot ${n}.`)
    }
    if (action === 'preset') {
      allow()
      const preset = args[0] ? u.UNATTENDED_PRESETS[args[0]] : undefined
      if (args.length !== 1 || !preset)
        throw new UsageError(
          `usage: sideby unattended schedule preset weeknights (Monday to Friday, 23:00 to 08:00)`,
        )
      const change = await u.addUnattendedSlot({ paths, families, slot: preset, env, probeDesktop })
      await noticeEnd()
      if (change.changed) await syncMenubar()
      return show(
        change,
        change.changed
          ? `Added ${preset.name}: ${daysText(preset.days)} ${preset.start}-${preset.end}.`
          : `${preset.name} is already in the Schedule.`,
      )
    }
    throw new UsageError(
      'usage: sideby unattended schedule [add --days … --from … --to … [--name …] | remove <number> | preset weeknights]',
    )
  }

  if (sub === 'wait') {
    allow()
    const usage =
      'usage: sideby unattended wait [<minutes>|off]: minutes from 1 to 120 (for example 10), or off to wait for you however long'
    if (rest.length > 1) throw new UsageError(usage)
    const raw = rest[0]
    if (raw === undefined) {
      const s = await rt.unattendedStatus()
      if (asJson) json(io, s)
      else io.out(answerWaitLine(s.answerWait))
      return 0
    }
    const minutes = raw === 'off' || raw === 'never' ? null : /^\d{1,3}$/.test(raw) ? Number(raw) : Number.NaN
    if (minutes !== null && !(minutes >= 1 && minutes <= 120)) throw new UsageError(usage)
    const change = await u.setAnswerWait({ paths, families, minutes, env, now: now(), probeDesktop })
    if (change.changed) await syncMenubar()
    const said =
      minutes === null
        ? 'Questions shown in Claude sessions now wait for you, however long.'
        : `Questions shown in Claude sessions now wait ${minutes} minute${minutes === 1 ? '' : 's'}; then, with Unattended Mode on, the session goes on.`
    return show(change, change.changed ? said : `It was already set. ${said}`)
  }

  if (sub === 'pending') {
    const {
      findPendingDecision,
      listPendingDecisions,
      markPendingDone,
      markPendingSeen,
      reopenPendingDecisions,
    } = await import('../core/unattended-pending.ts')
    const { keepSharedCards, pendingOverview, pendingProjectsNamed } = await import(
      '../core/unattended-followup.ts'
    )
    const { summarize, writePendingSummary } = await import('../core/pending-summary.ts')
    const { uaCards, uaGroupByProject } = await import('../panel/page-logic.ts')
    const [action, ...args] = rest
    // Every listing has each open decision's state, so it also writes the Pending Summary (ADR-0125).
    const overview = async (all: boolean) => {
      const o = await pendingOverview({
        decisions: await listPendingDecisions(paths.stateDir, { all, now: now() }),
        accounts: await rt.accounts(),
        stateDir: paths.stateDir,
      })
      await writePendingSummary(paths.stateDir, summarize(o.rows, now()))
      return o
    }
    // `--project <name>`: one Project, as `sideby history --project` reads a name; an unknown or unclear one names
    // the choices.
    const projectFlag = a.flags.get('project')
    if (a.flags.has('project') && (typeof projectFlag !== 'string' || !projectFlag.trim()))
      throw new UsageError(
        '--project takes a project name, such as --project shop (`sideby unattended pending` shows them)',
      )
    const projectOf = async (o: import('../core/unattended-followup.ts').PendingOverview) => {
      if (typeof projectFlag !== 'string') return undefined
      const hit = await pendingProjectsNamed(o.projects, projectFlag, paths.home)
      const choices = o.projects
        .filter((p) => p.project)
        .map((p) => p.projectName)
        .join(', ')
      if (hit.length === 1) return hit[0]!
      throw new UsageError(
        hit.length
          ? `"${projectFlag}" names ${hit.length} projects (${hit.map((p) => tildify(p, paths.home)).join(', ')}); give more of its path`
          : `no project named "${projectFlag}" has a Pending Decision${choices ? `; the projects are: ${choices}` : ''}`,
      )
    }
    // `--ids a,b`: whole ids, as `sideby unattended pending` prints them.
    const idList = (): string[] | undefined => {
      if (!a.flags.has('ids')) return undefined
      const v = a.flags.get('ids')
      const list =
        typeof v === 'string'
          ? [
              ...new Set(
                v
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean),
              ),
            ]
          : []
      if (!list.length)
        throw new UsageError(
          '--ids takes ids separated by commas, such as --ids <id>,<id> (`sideby unattended pending` shows them)',
        )
      return list
    }
    // What is still open afterwards: the full list for --json, else only how many (no session record is read).
    const left = async (key: 'done' | 'reopened', ids: string[]) => {
      if (asJson) {
        const o = await overview(false)
        json(io, { [key]: ids, pending: o.rows, projects: o.projects })
        return undefined
      }
      return (await listPendingDecisions(paths.stateDir, { now: now() })).length
    }
    if (action === 'done') {
      allow('all', 'replied', 'project', 'ids')
      const all = a.flags.has('all')
      const replied = a.flags.has('replied')
      const byProject = a.flags.has('project')
      const ids = idList()
      const usage =
        'usage: sideby unattended pending done <id> | --ids <a,b> | --all | --replied [--project <name>] | --project <name> (ids and projects are in `sideby unattended pending`)'
      const ways = [all, args.length > 0, ids !== undefined, replied || byProject].filter(Boolean).length
      if (ways !== 1 || args.length > 1) throw new UsageError(usage)
      let done: import('../core/unattended-pending.ts').PendingDecision[]
      let picked = ids
      if (replied || byProject) {
        const o = await overview(false)
        const project = await projectOf(o)
        picked = o.rows
          .filter(
            (r) => (!replied || r.state === 'replied') && (project === undefined || r.project === project),
          )
          .map((r) => r.id)
      }
      try {
        done =
          picked === undefined
            ? await markPendingDone(paths.stateDir, all ? 'all' : args[0]!, now())
            : await markPendingDone(paths.stateDir, picked, now())
      } catch (err) {
        throw new UserError((err as Error).message, { code: 'no-pending' })
      }
      if (done.length) await syncMenubar()
      const open = await left(
        'done',
        done.map((d) => d.id),
      )
      if (open === undefined) return 0
      if (!done.length)
        io.out(
          picked === undefined
            ? `Nothing to mark: it is done already. ${open} still open.`
            : ids
              ? `Nothing to mark: those are done already. ${open} still open.`
              : `Nothing to mark: ${replied ? 'you wrote in the session after none of the open ones' : 'no open decision'}${byProject ? ' in that project' : ''}. ${open} still open.`,
        )
      else
        io.out(
          `${c.green('✓')} marked ${done.length === 1 ? '1 decision' : `${done.length} decisions`} done; ${open} still open. Marked one by mistake? \`sideby unattended pending reopen <id>\` puts it back.`,
        )
      return 0
    }
    if (action === 'seen') {
      allow('ids', 'undo')
      const ids = idList()
      if ([args.length > 0, ids !== undefined].filter(Boolean).length !== 1 || args.length > 1)
        throw new UsageError(
          'usage: sideby unattended pending seen <id> | --ids <a,b> [--undo] (`sideby unattended pending --urgent` lists the urgent ones)',
        )
      const seen = !a.flags.has('undo')
      let changed: import('../core/unattended-pending.ts').PendingDecision[]
      try {
        const one = args[0] && (await findPendingDecision(paths.stateDir, args[0]))?.id
        changed = await markPendingSeen(paths.stateDir, ids ?? [one || args[0]!], seen, now())
      } catch (err) {
        throw new UserError((err as Error).message, { code: 'no-pending' })
      }
      if (changed.length) await syncMenubar()
      if (asJson) {
        const o = await overview(false)
        const urgent = o.rows.filter((r) => r.urgent)
        json(io, {
          [seen ? 'seen' : 'unseen']: changed.map((d) => d.id),
          pending: o.rows,
          projects: o.projects,
          urgent: { total: urgent.length, unseen: urgent.filter((r) => !r.seenAt).length },
        })
        return 0
      }
      const one = changed.length === 1
      if (!changed.length)
        io.out(
          `Nothing to change: ${ids && ids.length > 1 ? 'they are' : 'it is'} already marked ${seen ? 'seen' : 'not seen'}.`,
        )
      else if (seen)
        io.out(
          `${c.green('✓')} marked ${one ? '1 decision' : `${changed.length} decisions`} seen; ${one ? 'it stays' : 'they stay'} open until you mark ${one ? 'it' : 'them'} done. \`sideby unattended pending seen <id> --undo\` counts one again.`,
        )
      else
        io.out(
          `${c.green('✓')} ${one ? '1 decision counts' : `${changed.length} decisions count`} as not seen again.`,
        )
      return 0
    }
    if (action === 'reopen') {
      allow('ids')
      const ids = idList()
      if ([args.length > 0, ids !== undefined].filter(Boolean).length !== 1 || args.length > 1)
        throw new UsageError(
          'usage: sideby unattended pending reopen <id> | --ids <a,b> (`sideby unattended pending --all` lists the done ones too)',
        )
      let reopened: import('../core/unattended-pending.ts').PendingDecision[]
      try {
        // One id may be a start of it, as with `done`; it is whole when nothing else starts the same way.
        const one = args[0] && (await findPendingDecision(paths.stateDir, args[0]))?.id
        reopened = await reopenPendingDecisions(paths.stateDir, ids ?? [one || args[0]!])
      } catch (err) {
        throw new UserError((err as Error).message, { code: 'no-pending' })
      }
      if (reopened.length) await syncMenubar()
      const open = await left(
        'reopened',
        reopened.map((d) => d.id),
      )
      if (open === undefined) return 0
      io.out(
        reopened.length
          ? `${c.green('✓')} reopened ${reopened.length === 1 ? '1 decision' : `${reopened.length} decisions`}; ${open} open.`
          : `Nothing to reopen: ${ids && ids.length > 1 ? 'none of them is' : 'it is not'} marked done. ${open} open.`,
      )
      return 0
    }
    allow('all', 'project', 'urgent')
    if (action !== undefined)
      throw new UsageError(
        'usage: sideby unattended pending [--all] [--project <name>] [--urgent] | pending done <id> | --ids <a,b> | --all | --replied [--project <name>] | --project <name> | pending reopen <id> | --ids <a,b> | pending seen <id> | --ids <a,b> [--undo]',
      )
    const onlyUrgent = a.flags.has('urgent')
    if (onlyUrgent && a.flags.has('all'))
      throw new UsageError('--urgent lists open ones only; leave out --all')
    const o = await overview(a.flags.has('all'))
    const project = await projectOf(o)
    const inProject = project === undefined ? o.rows : o.rows.filter((r) => r.project === project)
    const rows = keepSharedCards(onlyUrgent ? inProject.filter((r) => r.urgent) : inProject)
    const inScope = project === undefined ? o.projects : o.projects.filter((p) => p.project === project)
    // With --urgent, only the Projects that hold one of the listed rows.
    const projects = onlyUrgent ? inScope.filter((p) => rows.some((r) => r.project === p.project)) : inScope
    const urgentRows = inProject.filter((r) => r.urgent)
    const urgent = { total: urgentRows.length, unseen: urgentRows.filter((r) => !r.seenAt).length }
    if (asJson) {
      json(io, { pending: rows, projects, urgent })
      return 0
    }
    if (!rows.length) {
      io.out(onlyUrgent ? 'Nothing waits for your go-ahead.' : 'Nothing is waiting for you.')
      return 0
    }
    if (onlyUrgent) {
      const { ago } = await import('./format.ts')
      const { stripControlChars } = await import('../core/handoff-title.ts')
      io.out(
        c.bold(
          `${urgent.total} waiting for your go-ahead${urgent.unseen < urgent.total ? ` (${urgent.unseen} not seen yet)` : ''}`,
        ),
      )
      for (const d of [...rows].sort(
        (x, y) =>
          Number(Boolean(x.seenAt)) - Number(Boolean(y.seenAt)) || Date.parse(x.at) - Date.parse(y.at),
      )) {
        const where = [
          stripControlChars(d.projectName) || 'no folder',
          URGENT_WORDS[d.urgent!],
          ago(d.at, now()),
          d.seenAt ? 'seen' : '',
        ]
          .filter(Boolean)
          .join(' · ')
        io.out(`  ${c.dim(d.id)}  ${where}`)
        io.out(`    ${stripControlChars(d.text.replace(/\s+/g, ' ')).slice(0, 300)}`)
      }
      io.out(
        c.dim(
          'Looked at one? `sideby unattended pending seen <id>` stops counting it; it stays open until you mark it done.',
        ),
      )
      return 0
    }
    const counts = (g: { open: number; replied: number; done: number }) =>
      [
        g.open ? `${g.open} untouched` : '',
        g.replied ? `${g.replied} you wrote in afterwards` : '',
        g.done ? `${g.done} done` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    for (const g of uaGroupByProject(rows)) {
      io.out(`${c.bold(g.project ? g.name : 'Other (no folder)')}  ${c.dim(counts(g))}`)
      // Within a Project: what nobody touched first, then what was replied to, then the done ones.
      const items = g.sessions.flatMap((s) => s.items)
      const { ago } = await import('./format.ts')
      const rank = (r: (typeof items)[number]) => (r.state === 'open' ? 0 : r.state === 'replied' ? 1 : 2)
      const sorted = [...items].sort((x, y) => rank(x) - rank(y) || Date.parse(x.at) - Date.parse(y.at))
      // ADR-0126: a card's rows one after the other, under a line with their count and the command for all of them.
      const cards = [0, 1, 2].flatMap((r) => uaCards(sorted.filter((d) => rank(d) === r)))
      for (const card of cards) {
        if (card.items.length > 1)
          io.out(
            `  ${c.bold(`${card.items.length} together`)}  ${c.dim(`one session, kept close together · all done: sideby unattended pending done --ids ${card.items.map((d) => d.id).join(',')}`)}`,
          )
        for (const d of card.items) {
          const where = [
            d.account ?? d.family,
            d.kind === 'question' ? 'question' : d.kind === 'permission' ? 'needed your OK' : 'left undone',
            d.waited ? `no answer for ${d.waited} min` : '',
            d.agentType ? `subagent ${d.agentType}` : '',
            d.state === 'replied' && d.repliedAt
              ? `you wrote in the session afterwards (${ago(d.repliedAt, now())})`
              : '',
            d.replyCheck === 'no-record' ? 'its session record is gone' : '',
            d.state === 'done' ? 'done' : '',
          ]
            .filter(Boolean)
            .join(' · ')
          io.out(`  ${c.bold(d.id)}  ${clock2(d.at, now())}  ${c.dim(where)}`)
          for (const line of d.text.split('\n')) io.out(`    ${line}`)
          if (d.sessionId)
            io.out(c.dim(`    session ${d.sessionId}${d.cwd ? ` in ${tildify(d.cwd, paths.home)}` : ''}`))
        }
      }
    }
    io.out(
      c.dim(
        `${rows.some((r) => r.state === 'replied') ? '"You wrote in the session afterwards" only says you typed there later, not that it was finished. ' : ''}Mark one done once you have checked it: \`sideby unattended pending done <id>\` (several: \`--ids <a,b>\`); \`reopen <id>\` puts back one marked by mistake.`,
      ),
    )
    return 0
  }

  if (sub === 'defer') {
    allow()
    const text = rest.join(' ').trim()
    if (!text) throw new UsageError('usage: sideby unattended defer "<one sentence on what was left undone>"')
    const { clipPendingText, deferPendingDecision } = await import('../core/unattended-pending.ts')
    const deferEnv = process.env
    const family = deferFamily(deferEnv)
    const { callerSession } = await import('../core/caller-session.ts')
    const sessionId = callerSession(deferEnv)
    const input = {
      kind: 'deferred' as const,
      family,
      ...(deferEnv.SIDEBY_ACCOUNT ? { account: deferEnv.SIDEBY_ACCOUNT } : {}),
      ...(sessionId ? { sessionId } : {}),
      cwd: process.cwd(),
      text,
    }
    // ADR-0126: an eval run (`SIDEBY_EVAL=1`) keeps nothing in the user's Pending Decisions.
    if (deferEnv.SIDEBY_EVAL === '1') {
      const decision = { ...input, text: clipPendingText(text), id: '', at: now().toISOString() }
      if (asJson) json(io, { decision, eval: true })
      else io.out('Not kept: this is an eval run (SIDEBY_EVAL=1). Go on with the rest of the task.')
      return 0
    }
    const decision = await deferPendingDecision(paths.stateDir, input, now())
    if (asJson) json(io, { decision, ...(decision.attachTo ? { attachTo: decision.attachTo } : {}) })
    else
      io.out(
        `${c.green('✓')} kept for the user (${decision.id}${decision.attachTo ? `, with ${decision.attachTo} that this session kept just before` : ''}); they see it with \`sideby unattended pending\`. Go on with the rest of the task.`,
      )
    return 0
  }

  throw new UsageError(
    'usage: sideby unattended [status|on|off|setup|teardown|schedule|wait|pending|defer]; run `sideby unattended --help`',
  )
}

/** One command of the Command List as `sideby commands --json` gives it (spec §3.38). */
function commandOut(cmd: CliCommand, catalog: typeof import('../core/search-catalog.ts').SEARCH_CATALOG) {
  const place = cmd.feature ? catalog.find((e) => e.id === cmd.feature) : undefined
  return {
    id: cmd.id,
    usage: cmd.usage,
    description: cmd.summary.en,
    example: cmd.example ?? null,
    featureId: place?.id ?? null,
    panel: place?.panel.en ?? null,
  }
}

/** Rows of `command  description`; a command too long for the column gets the description on the next line. */
function commandRows(rows: [string, string][]): string[] {
  const col = Math.min(44, Math.max(...rows.map(([u]) => u.length)) + 2)
  return rows.flatMap(([u, d]) =>
    u.length + 2 <= col ? [`  ${u.padEnd(col)}${d}`] : [`  ${u}`, `  ${' '.repeat(col)}${d}`],
  )
}

/** `sideby commands` with no words: every command by task, the common ones first, each with an example there. */
async function listCommands(a: ParsedArgs, io: Io): Promise<number> {
  const [{ CLI_COMMANDS, COMMAND_GROUPS, commonCommands }, { SEARCH_CATALOG }] = await Promise.all([
    import('../core/cli-commands.ts'),
    import('../core/search-catalog.ts'),
  ])
  const common = commonCommands()
  if (a.flags.has('json')) {
    json(io, {
      common: common.map((cmd) => cmd.id),
      groups: COMMAND_GROUPS.map((g) => ({
        id: g.id,
        title: g.title.en,
        commands: CLI_COMMANDS.filter((cmd) => cmd.group === g.id).map((cmd) =>
          commandOut(cmd, SEARCH_CATALOG),
        ),
      })).filter((g) => g.commands.length),
    })
    return 0
  }
  const out: string[] = [
    c.bold('Common'),
    ...commandRows(common.map((cmd) => [cmd.example ?? cmd.usage, cmd.summary.en])),
  ]
  for (const g of COMMAND_GROUPS) {
    const cmds = CLI_COMMANDS.filter((cmd) => cmd.group === g.id)
    if (cmds.length)
      out.push('', c.bold(g.title.en), ...commandRows(cmds.map((cmd) => [cmd.usage, cmd.summary.en])))
  }
  out.push(
    '',
    c.dim(
      '`sideby <command> --help` explains one; `sideby commands <words>` finds where a feature lives in the Panel. In the Panel: Commands, or press ?.',
    ),
  )
  io.out(out.join('\n'))
  return 0
}

/**
 * `sideby commands <words>` (spec §3.36, ADR-0054): the Search Catalog the Panel's Command Palette searches, read-only.
 * Titles and places are in English, as every other command prints; the words may be English or Chinese.
 */
export async function cmdCommands(a: ParsedArgs, io: Io): Promise<number> {
  const query = a.positionals.join(' ').trim()
  if (!query) return listCommands(a, io)
  const { SEARCH_CATALOG, searchCatalog } = await import('../core/search-catalog.ts')
  const results = searchCatalog(query, SEARCH_CATALOG).map(({ entry }) => ({
    id: entry.id,
    kind: entry.kind,
    title: entry.title.en,
    panel: entry.panel.en,
    cliCommand: entry.cliCommand,
  }))
  if (a.flags.has('json')) {
    json(io, { results })
    return 0
  }
  if (!results.length) {
    io.out(`No feature of sideby matches "${query}".`)
    io.out(
      c.dim(
        `Try other words (English or Chinese), \`sideby history ${query}\` to find a past session, or ask your AI.`,
      ),
    )
    return 0
  }
  const { table } = await import('./format.ts')
  io.out(
    table(
      results.map((r) => [r.title, r.kind, r.panel, r.cliCommand ?? c.dim('Panel only')]),
      ['Feature', 'Kind', 'In the Panel', 'Command'],
    ),
  )
  return 0
}

/** WHY: internal ACP shim router invoked by `~/.local/share/sideby/shims/agy` (ADR-0096). */
export async function cmdAgyShim(a: ParsedArgs, io: Io): Promise<number> {
  const { runAgyShim } = await import('./agy-shim.ts')
  const args = a.rest.length ? a.rest : a.positionals
  return runAgyShim(args, io)
}

async function readOrcaChatIdsStdin(): Promise<{ ids: string[]; titles?: Record<string, string> }> {
  const MAX_BYTES = 64 * 1024
  let total = 0
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : (chunk as Buffer)
    total += buf.length
    if (total > MAX_BYTES) {
      throw new UserError('stdin JSON for `sideby orca chats --ids-stdin` exceeds 64 KB', {
        code: 'too-large',
      })
    }
    chunks.push(buf)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) throw new UsageError('usage: echo \'{"ids":["<id>"]}\' | sideby orca chats --ids-stdin --json')
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new UsageError('stdin must be valid JSON: {"ids":["<orca-chat-id>"]}')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new UsageError('stdin JSON must be an object: {"ids":["<orca-chat-id>"]}')
  }
  const obj = parsed as { ids?: unknown; titles?: unknown }
  const ids = obj.ids
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) {
    throw new UsageError('stdin JSON must contain string array "ids"')
  }
  if (ids.length > 100) {
    throw new UserError('too many chat ids in one batch (maximum 100)', { code: 'too-many-ids' })
  }
  let titles: Record<string, string> | undefined
  if (obj.titles !== undefined) {
    if (!obj.titles || typeof obj.titles !== 'object' || Array.isArray(obj.titles)) {
      throw new UsageError('stdin JSON field "titles" must be an object of string titles')
    }
    const safe = Object.create(null) as Record<string, string>
    for (const [k, v] of Object.entries(obj.titles as Record<string, unknown>)) {
      if (typeof v === 'string') safe[k] = v
    }
    titles = safe
  }
  return titles ? { ids: ids as string[], titles } : { ids: ids as string[] }
}

/** Why Auto chose an Account, for `orca open --here --dry-run` (ADR-0153). */
const START_WHY = {
  expiring: 'its quota resets within a day, so it goes first',
  'most-room': 'the most room per session',
  tight: 'every account is nearly used up; this one has the most left',
  'others-full': 'no quota data for it yet; the others are used up',
  'no-quota-data': 'no quota data yet',
} as const

/**
 * `sideby orca open <account|family> --here` (ADR-0153): a new session in the Orca workspace of this folder. Without a
 * target, `--dry-run` lists what each AI would start, as the picker in Orca shows it.
 */
async function cmdOrcaOpenHere(
  a: ParsedArgs,
  io: Io,
  target: string | undefined,
  extra: string[],
): Promise<number> {
  const repoFlag = a.flags.get('repo')
  const dry = a.flags.has('dry-run')
  if (
    extra.length ||
    (!target && !dry) ||
    repoFlag === true ||
    [...a.flags.keys()].some((f) => !['here', 'repo', 'dry-run', 'json'].includes(f))
  )
    throw new UsageError(
      'usage: sideby orca open <account|family> --here [--repo <folder>] [--dry-run] [--json]\n' +
        '       sideby orca open --here --dry-run [--json]',
    )
  const { startChoices, startInOrca } = await import('../core/orca-start.ts')
  const { accountLabels } = await import('../core/live-sessions.ts')
  const rt = await createRuntime()
  if (dry) {
    const { families } = await startChoices(rt)
    const family = target && (rt.families.has(target) ? target : rt.pickCommandFamily(target))
    const ref = target && !family ? (await rt.resolve(target)).ref : undefined
    const label = ref && (accountLabels(rt, await rt.accounts()).get(ref) ?? ref)
    const shown = families.flatMap((f) => {
      if (family && f.family !== family) return []
      const accounts = ref
        ? f.accounts.filter((x) => x.ref === ref || x.sharedWith?.includes(label!))
        : f.accounts
      return accounts.length ? [{ ...f, accounts }] : []
    })
    if (a.flags.has('json')) {
      json(io, { schemaVersion: 1, dryRun: true, families: shown })
      return 0
    }
    if (!shown.length) io.out('No account to show here; `sideby list` shows every account.')
    for (const f of shown) {
      io.out(
        `${c.bold(f.title)}  ${f.auto ? `auto: ${f.auto.label} (${START_WHY[f.auto.why]})` : 'auto: none can start now'}`,
      )
      for (const x of f.accounts) {
        const left = x.leftPercent === undefined ? x.state : `${x.leftPercent}% left`
        const notes = [
          x.state === 'api' ? 'pay per use' : x.command ? `signed out; run \`${x.command}\`` : left,
          ...(x.running ? [`${x.running} running`] : []),
          ...(x.sharedWith ? [`same login as ${x.sharedWith.join(', ')}`] : []),
        ]
        io.out(`  ${x.label}  ${c.dim(notes.join(', '))}`)
      }
    }
    return 0
  }
  const out = await startInOrca(rt, {
    target: target!,
    cwd: resolve(typeof repoFlag === 'string' ? repoFlag : process.cwd()),
  })
  if (!out.ok)
    throw new UserError(`${out.detail}${out.command ? ` Run this yourself: ${out.command}` : ''}`, {
      code: out.reason,
    })
  if (a.flags.has('json')) json(io, { schemaVersion: 1, dryRun: false, ...out })
  else io.out(c.green(`Started ${out.accountLabel} in a new Orca ${out.opened === 'chat' ? 'Chat' : 'tab'}.`))
  return 0
}

/** `sideby orca open` (ADR-0111, spec §3.53): a session of one Account, or of a Family's pick, in a new Orca worktree. */
async function cmdOrcaOpen(
  a: ParsedArgs,
  io: Io,
  target: string | undefined,
  extra: string[],
): Promise<number> {
  const name = a.flags.get('name')
  const repoFlag = a.flags.get('repo')
  const briefFlag = a.flags.get('brief')
  const titleFlag = a.flags.get('title')
  const branchFlag = a.flags.get('branch')
  if (a.flags.has('here')) return cmdOrcaOpenHere(a, io, target, extra)
  if (
    !target ||
    extra.length ||
    typeof name !== 'string' ||
    repoFlag === true ||
    briefFlag === true ||
    titleFlag === true ||
    branchFlag === true ||
    a.flags.has('yes') ||
    a.flags.has('ids-stdin')
  )
    throw new UsageError(
      'usage: sideby orca open <account|family> --name <worktree> [--title <text>] [--branch <name>] [--repo <folder>] [--brief <file>] [--dry-run] [--json]\n' +
        '       sideby orca open <account|family> --here [--repo <folder>] [--dry-run] [--json]',
    )
  const [
    { askLauncher, launcherProblem, quote, safePath },
    { orcaOpen, DEFAULT_OPEN_LIMIT },
    { systemOrca },
  ] = await Promise.all([
    import('../core/terminal.ts'),
    import('../core/orca-open.ts'),
    import('../panel/orca.ts'),
  ])
  const rt = await createRuntime()
  const launcher = askLauncher()
  const problem = launcherProblem(launcher)
  if (problem) throw new UserError(problem.detail)
  const familyId = rt.families.has(target) ? target : rt.pickCommandFamily(target)
  let family: string
  let words: string[]
  let pick: string | undefined
  if (familyId !== undefined) {
    const plan = await rt.handoff(familyId, { picks: 'read' })
    if (!plan.pick || !plan.hasQuota)
      throw new UserError(
        `no ${familyId} account can be picked now (\`sideby next ${familyId} --json\` says why); name an account instead: sideby orca open <account> --name ${name}`,
      )
    family = familyId
    pick = plan.pick
    words = ['next', familyId]
  } else {
    const account = await rt.resolve(target)
    if ((await rt.status(account)).login === 'logged-out')
      throw new UserError(
        `${account.ref} is signed out; the user signs in with \`sideby login ${account.ref}\` in their own terminal, then try again`,
      )
    family = account.family
    words = ['run', account.ref]
  }
  let hostArgs: string[] = []
  if (typeof briefFlag === 'string') {
    const brief = resolve(briefFlag)
    const info = await stat(brief).catch(() => undefined)
    if (!info?.isFile()) throw new UserError(`no brief file at ${brief}; write the brief there first`)
    // WHY: the path goes into a line a shell reads; one it could read another way is refused, not escaped.
    if (!safePath(brief))
      throw new UserError(
        `the brief path ${brief} has a character a terminal may misread; move the brief to a plain folder`,
      )
    const handoff = rt.families.get(family)?.handoff
    if (!handoff)
      throw new UserError(
        `${family} cannot take a first message from sideby; leave out --brief and paste it into the session`,
      )
    hostArgs = handoff.promptArgs(`Read ${brief} and follow it. ${ANSWER_IN_BRIEF_LANGUAGE}`)
  }
  const word = (s: string) => (/^[A-Za-z0-9_:./@%+=,-]+$/.test(s) ? s : quote(s))
  const command = [launcher.node, launcher.entry, ...words, ...(hostArgs.length ? ['--', ...hostArgs] : [])]
    .map(word)
    .join(' ')
  const repo = resolve(typeof repoFlag === 'string' ? repoFlag : process.cwd())
  const orca = systemOrca(rt.env)
  const out = await orcaOpen(
    {
      orca: orca.run,
      createOrca: systemOrca(rt.env, { timeoutMs: 120_000 }).run,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    },
    {
      repo,
      name,
      command,
      ...(typeof titleFlag === 'string' ? { title: titleFlag } : {}),
      ...(typeof branchFlag === 'string' ? { branch: branchFlag } : {}),
      dryRun: a.flags.has('dry-run'),
      stateDir: rt.paths.stateDir,
      limit: rt.config.orca?.openLimit ?? DEFAULT_OPEN_LIMIT,
    },
  )
  const home = rt.paths.home
  if (a.flags.has('json')) {
    json(io, {
      schemaVersion: 1,
      ...out,
      repo: tildify(out.repo, home),
      ...(out.worktree ? { worktree: tildify(out.worktree, home) } : {}),
      opened: {
        limit: out.opened.limit,
        worktrees: out.opened.worktrees.map((w) => ({ ...w, worktree: tildify(w.worktree, home) })),
      },
      family,
      ...(pick ? { pick } : {}),
    })
    return 0
  }
  if (out.dryRun) {
    io.out(
      `Would create the Orca worktree "${out.name}" of ${tildify(out.repo, home)} and run in its first terminal:`,
    )
    io.out(`  ${out.command}`)
    const limit = out.opened.limit ? ` of at most ${out.opened.limit}` : ''
    io.out(c.dim(`Worktrees sideby opened that are still in Orca: ${out.opened.worktrees.length}${limit}.`))
    return 0
  }
  io.out(
    c.green(`Started a session in the Orca worktree "${out.name}" (${tildify(out.worktree ?? '', home)}).`),
  )
  if (typeof titleFlag === 'string' && !out.title)
    io.out(c.yellow('Orca did not take the title; the tab shows the worktree name instead.'))
  io.out(c.dim('Open it in Orca to watch; the worktree stays until you remove it in Orca.'))
  return 0
}

/**
 * `sideby orca launch-link` (ADR-0114, ADR-0115, spec §3.55): register an Orca Launch Link and print its address. With
 * `--switch-terminal` the link shows an Orca terminal that already runs instead of starting an agent.
 */
async function cmdOrcaLaunchLink(a: ParsedArgs, io: Io, extra: string | undefined): Promise<number> {
  const repoFlag = a.flags.get('repo')
  const promptFlag = a.flags.get('prompt-file')
  const agentFlag = a.flags.get('agent')
  const switchFlag = a.flags.get('switch-terminal')
  const titleFlag = a.flags.get('title')
  const ttlFlag = a.flags.get('ttl-days')
  const toSwitch = typeof switchFlag === 'string'
  if (
    extra ||
    switchFlag === true ||
    (toSwitch
      ? repoFlag !== undefined || promptFlag !== undefined || agentFlag !== undefined
      : typeof repoFlag !== 'string' || typeof promptFlag !== 'string') ||
    agentFlag === true ||
    titleFlag === true ||
    ttlFlag === true ||
    (typeof ttlFlag === 'string' && !/^\d{1,3}$/.test(ttlFlag))
  )
    throw new UsageError(
      'usage: sideby orca launch-link --repo <folder> --prompt-file <file> [--agent claude] [--title <text>] [--ttl-days 7] [--json]\n' +
        '       sideby orca launch-link --switch-terminal <term_handle> [--title <text>] [--ttl-days 7] [--json]',
    )
  const [{ readFile }, links, { DEFAULT_PANEL_PORT }] = await Promise.all([
    import('node:fs/promises'),
    import('../core/orca-launch-link.ts'),
    import('../panel/server.ts'),
  ])
  const rt = await createRuntime()
  const common = {
    ...(typeof titleFlag === 'string' ? { title: titleFlag } : {}),
    ...(typeof ttlFlag === 'string' ? { ttlDays: Number(ttlFlag) } : {}),
  }
  let link: import('../core/orca-launch-link.ts').OrcaLink
  if (toSwitch) {
    const { systemOrca } = await import('../panel/orca.ts')
    // WHY: callers such as a reminder hook give this about 2 s; a slow Orca only costs the page its worktree line.
    const facts = links.TERMINAL_HANDLE.test(switchFlag)
      ? await links.readTerminalFacts(systemOrca(rt.env, { timeoutMs: 1000 }).run, switchFlag)
      : {}
    link = await links.createSwitchLink(rt.paths.stateDir, { terminal: switchFlag, ...common }, facts)
  } else {
    const promptPath = resolve(promptFlag as string)
    const prompt = await readFile(promptPath, 'utf8').catch(() => {
      throw new UserError(`cannot read the prompt file ${promptPath}; write the prompt there first`)
    })
    link = await links.createLaunchLink(rt.paths.stateDir, {
      repo: resolve(repoFlag as string),
      prompt,
      ...(typeof agentFlag === 'string' ? { agent: agentFlag } : {}),
      ...common,
    })
  }
  const recorded = await links.readPanelAddress(rt.paths.stateDir)
  const url = `${recorded ?? `http://127.0.0.1:${DEFAULT_PANEL_PORT}`}/launch/${link.id}`
  const action = link.action === 'switch' ? 'switch' : 'launch'
  if (a.flags.has('json')) {
    json(io, { schemaVersion: 1, url, id: link.id, action, expiresAt: link.expiresAt })
    return 0
  }
  io.out(url)
  io.out(
    c.dim(
      `Works until ${new Date(link.expiresAt * 1000).toLocaleString()}; ${
        action === 'switch'
          ? 'opening it switches Orca to that terminal.'
          : 'opening it starts the agent once from a Panel page.'
      }`,
    ),
  )
  if (!recorded)
    io.out(
      c.yellow(
        'The link points at `sideby ui`; open your Panel once (`sideby ui`, or the page that shows it) so links point there.',
      ),
    )
  return 0
}

function printOrcaApprovalLines(
  io: Io,
  approval: import('../core/orca-plugin.ts').OrcaPluginApprovalInfo | undefined,
): void {
  if (!approval) return
  if (approval.repositoryMoved) {
    io.out(`  source moved: ${approval.repositoryMoved.from} -> ${approval.repositoryMoved.to}`)
  }
  if (approval.growth) {
    const g = approval.growth
    if (g.execution) io.out(`  new execution level: ${g.execution}`)
    if (g.capabilities?.length) io.out(`  new capabilities: ${g.capabilities.join(', ')}`)
    if (g.contributions?.length) io.out(`  new contributions: ${g.contributions.join(', ')}`)
  }
  if (approval.grants) {
    const gr = approval.grants
    if (gr.execution) {
      io.out(
        gr.executionDescription
          ? `  execution: ${gr.execution} (${gr.executionDescription})`
          : `  execution: ${gr.execution}`,
      )
    }
    for (const cap of gr.capabilities) {
      io.out(cap.description ? `  capability: ${cap.kind} — ${cap.description}` : `  capability: ${cap.kind}`)
    }
  }
  if (approval.sourcePath) io.out(`  source: ${approval.sourcePath}`)
  if (approval.approvalFingerprint) io.out(c.dim(`  fingerprint: ${approval.approvalFingerprint}`))
}

/** WHY: CLI entry for `sideby orca plugin [status|install|update|uninstall|open]` with exit-10 permission preview (ADR-0119). */
async function cmdOrcaPlugin(
  a: ParsedArgs,
  io: Io,
  arg1: string | undefined,
  extra: string[],
): Promise<number> {
  if (extra.length || a.flags.has('ids-stdin') || a.flags.has('dry-run')) {
    throw new UsageError(
      'usage: sideby orca plugin [status|install|update|uninstall|open] [--yes] [--approve <fp>] [--json]',
    )
  }
  const action = (arg1 ?? 'status') as string
  if (!['status', 'install', 'update', 'uninstall', 'open'].includes(action)) {
    throw new UsageError(
      `unknown \`sideby orca plugin\` action "${action}"; use status, install, update, uninstall, or open`,
    )
  }
  const asJson = a.flags.has('json')
  const yes = a.flags.has('yes')
  const approveRaw = a.flags.get('approve')
  const approve = typeof approveRaw === 'string' && approveRaw.trim() ? approveRaw.trim() : undefined
  const rt = await createRuntime()
  const home = rt.paths.home
  const [op, { clearOrcaPluginNotice, ownPackageDir }, { packageVersion }] = await Promise.all([
    import('../core/orca-plugin.ts'),
    import('../core/update.ts'),
    import('../core/version.ts'),
  ])
  const pkgVer = packageVersion()
  const packageDir = await ownPackageDir().catch(() => undefined)

  if (action === 'status') {
    const st = await op.orcaPluginStatus(home, process.env, pkgVer, {
      ...(packageDir ? { packageDir } : {}),
      fast: true,
    })
    if (asJson) {
      json(io, { schemaVersion: 1, action: 'status', currentVersion: pkgVer, ...st })
      return 0
    }
    if (st.installed) {
      const pver = st.version ?? 'unknown'
      if (st.sourceMoved) {
        io.out(
          c.yellow(
            `Orca plugin (sideby-sessions): ${pver} (source folder moved; run \`sideby orca plugin install\` to review permissions and reconnect)`,
          ),
        )
      } else if (st.outdated) {
        io.out(
          c.yellow(
            `Orca plugin (sideby-sessions): ${pver} (behind sideby ${pkgVer}; syncs automatically or run \`sideby orca plugin update --yes\`)`,
          ),
        )
      } else {
        io.out(
          `Orca plugin (sideby-sessions): ${pver} (${st.catalog ? "from Orca's plugin catalog; Orca keeps it up to date" : 'installed and auto-syncs with sideby'})`,
        )
      }
      if (st.oldCopy)
        io.out(
          c.yellow(
            `  an older copy (${st.oldCopy.version ?? 'unknown'}) is still there; run \`sideby orca plugin install\` to remove it`,
          ),
        )
    } else if (st.orcaAvailable) {
      io.out(
        c.cyan(
          'Orca plugin (sideby-sessions): not installed (run `sideby orca plugin install` to review permissions and install)',
        ),
      )
    } else {
      io.out('Orca plugin (sideby-sessions): not installed (Orca CLI not detected)')
    }
    return 0
  }

  if (action === 'open') {
    const r = await op.openOrcaPlugin(home, process.env)
    if (asJson) {
      if (!r.opened) {
        json(io, {
          schemaVersion: 1,
          error: r.message ?? 'could not open Orca plugin',
          code: 'orca-plugin-open-failed',
        })
        return 1
      }
      json(io, { schemaVersion: 1, action: 'open', opened: true })
      return 0
    }
    if (!r.opened) {
      io.err(r.message ?? 'could not open Orca plugin')
      return 1
    }
    io.out('Opened sideby Sessions in Orca.')
    return 0
  }

  if (action === 'uninstall') {
    const st = await op.orcaPluginStatus(home, process.env, pkgVer, {
      ...(packageDir ? { packageDir } : {}),
      fast: true,
    })
    if (!st.installed) {
      if (asJson) {
        json(io, {
          schemaVersion: 1,
          action: 'uninstall',
          applied: false,
          status: 'not-installed',
          message: 'Orca sideby-sessions plugin is not installed',
        })
      } else {
        io.out('Orca plugin (sideby-sessions) is not installed.')
      }
      return 0
    }
    if (!yes) {
      if (asJson) {
        json(io, {
          schemaVersion: 1,
          action: 'uninstall',
          applied: false,
          status: 'uninstall-ready',
          installed: true,
          version: st.version ?? null,
          message:
            'Will remove the Orca sideby-sessions plugin and its preferences (accounts, sessions, and history stay untouched). Re-run with --yes to remove.',
        })
      } else {
        io.out(
          `Will remove the Orca sideby-sessions plugin (${st.version ?? 'installed'}) and its saved Orca preferences.`,
        )
        io.out(c.dim('  Your accounts, sessions, and history stay untouched.'))
        io.out('Run `sideby orca plugin uninstall --yes` to remove.')
      }
      return EXIT_PREVIEW
    }
    const r = await op.uninstallOrcaPlugin(home, process.env)
    if (r.status === 'uninstalled') await clearOrcaPluginNotice(rt.paths)
    if (asJson) {
      if (r.status === 'failed') {
        json(io, { schemaVersion: 1, error: r.message, code: 'orca-plugin-failed' })
        return 1
      }
      json(io, { schemaVersion: 1, action: 'uninstall', applied: r.status === 'uninstalled', ...r })
      return 0
    }
    if (r.status === 'failed') {
      io.err(r.message)
      return 1
    }
    io.out(`${c.green('✓')} ${r.message}.`)
    return 0
  }

  if (action === 'install') {
    if (!packageDir) throw new UserError('could not locate the sideby package directory')
    if (approve && !op.isValidOrcaApproveFingerprint(approve)) {
      throw new UsageError('invalid `--approve` fingerprint')
    }
    if (!yes) {
      const preview = await op.previewOrcaPluginInstall(home, process.env, { packageDir })
      if (preview.status === 'already-installed') {
        if (asJson) {
          json(io, {
            schemaVersion: 1,
            action: 'install',
            applied: false,
            alreadyInstalled: true,
            ...preview,
          })
        } else {
          io.out(`${preview.message}.`)
        }
        return 0
      }
      if (preview.status === 'old-copy') {
        if (asJson) {
          json(io, { schemaVersion: 1, action: 'install', applied: false, ...preview })
        } else {
          io.out(`${preview.message}.`)
          io.out('Run `sideby orca plugin install --yes` to remove it.')
        }
        return EXIT_PREVIEW
      }
      if (preview.status === 'approval-required') {
        if (asJson) {
          json(io, { schemaVersion: 1, action: 'install', applied: false, ...preview })
        } else {
          if (preview.replaces) {
            io.out(`${preview.message}.`)
            io.out(
              preview.replaces.keepsView
                ? 'Your filters and view choices are kept.'
                : 'Its filters and view choices start fresh.',
            )
          }
          if (preview.catalogNoAnswer)
            io.out(
              'Orca could not get it from its plugin catalog, so this installs the copy that comes with sideby.',
            )
          io.out('Orca asks you to review permissions before installing sideby-sessions:')
          printOrcaApprovalLines(io, preview.approval)
          io.out(
            c.dim(
              preview.catalog
                ? '  Orca keeps it up to date from its plugin catalog.'
                : '  After installing, future sideby updates stay in sync automatically unless permissions expand.',
            ),
          )
          io.out(
            preview.approval?.approvalFingerprint
              ? `Run \`sideby orca plugin install --approve ${preview.approval.approvalFingerprint} --yes\` (or \`sideby orca plugin install --yes\`) to approve and install.`
              : 'Run `sideby orca plugin install --yes` to approve and install.',
          )
        }
        return EXIT_PREVIEW
      }
      if (asJson) {
        json(io, { schemaVersion: 1, error: preview.message, code: 'orca-plugin-failed' })
      } else {
        io.err(preview.message)
      }
      return 1
    }
    const r = await op.applyOrcaPluginInstall(home, process.env, {
      packageDir,
      ...(approve ? { fingerprint: approve } : {}),
    })
    if (r.status === 'installed' || r.status === 'already-installed') {
      await clearOrcaPluginNotice(rt.paths)
      if (asJson) {
        json(io, { schemaVersion: 1, action: 'install', applied: r.status === 'installed', ...r })
      } else {
        io.out(
          `${c.green('✓')} ${r.message}.${r.catalog ? '' : ' Future sideby updates will keep it in sync automatically.'}`,
        )
      }
      return 0
    }
    if (r.status === 'approval-required') {
      if (asJson) {
        json(io, { schemaVersion: 1, action: 'install', applied: false, ...r })
      } else {
        io.out(r.message)
        printOrcaApprovalLines(io, r.approval)
        if (r.approval?.approvalFingerprint) {
          io.out(
            `Run \`sideby orca plugin install --approve ${r.approval.approvalFingerprint} --yes\` to approve and install.`,
          )
        }
      }
      return EXIT_PREVIEW
    }
    if (asJson) {
      json(io, { schemaVersion: 1, error: r.message, code: 'orca-plugin-failed' })
    } else {
      io.err(r.message)
    }
    return 1
  }

  // WHY: `sideby orca plugin update` previews before `--yes`, and stops at exit 10 if Orca asks for expanded permissions (ADR-0119).
  if (approve && !op.isValidOrcaApproveFingerprint(approve)) {
    throw new UsageError('invalid `--approve` fingerprint')
  }
  const st = await op.orcaPluginStatus(home, process.env, pkgVer, {
    ...(packageDir ? { packageDir } : {}),
    fast: true,
  })
  if (!st.installed) {
    const msg = 'Orca sideby-sessions plugin is not installed; run `sideby orca plugin install` first'
    if (asJson) json(io, { schemaVersion: 1, error: msg, code: 'not-installed' })
    else io.err(msg)
    return 1
  }
  if (st.sourceMoved) {
    const msg =
      'Orca sideby-sessions plugin points to another sideby folder; run `sideby orca plugin install` to review permissions and reconnect'
    if (asJson) {
      json(io, {
        schemaVersion: 1,
        action: 'update',
        applied: false,
        status: 'source-moved',
        version: st.version ?? null,
        targetVersion: pkgVer,
        command: st.installCommand,
        message: msg,
      })
    } else {
      io.err(msg)
    }
    return 1
  }
  if (!yes) {
    if (!st.outdated) {
      const msg = st.version
        ? `Orca sideby-sessions plugin is already at ${st.version}`
        : 'Orca sideby-sessions plugin is already up to date'
      if (asJson) {
        json(io, {
          schemaVersion: 1,
          action: 'update',
          applied: false,
          status: 'up-to-date',
          version: st.version ?? null,
          targetVersion: pkgVer,
          message: msg,
        })
      } else {
        io.out(`${msg}.`)
      }
      return 0
    }
    const msg = `Will update Orca sideby-sessions plugin from ${st.version ?? 'older version'} to ${pkgVer}`
    if (asJson) {
      json(io, {
        schemaVersion: 1,
        action: 'update',
        applied: false,
        status: 'update-available',
        version: st.version ?? null,
        targetVersion: pkgVer,
        command: st.updateCommand,
        message: msg,
      })
    } else {
      io.out(`${msg}.`)
      io.out('Run `sideby orca plugin update --yes` to update.')
    }
    return EXIT_PREVIEW
  }
  const r = await op.applyOrcaPluginUpdate(home, process.env, {
    ...(packageDir ? { packageDir } : {}),
    targetVersion: pkgVer,
    ...(approve ? { fingerprint: approve } : {}),
  })
  if (r.status === 'updated' || r.status === 'up-to-date') {
    await clearOrcaPluginNotice(rt.paths)
    if (asJson) {
      json(io, { schemaVersion: 1, action: 'update', applied: r.status === 'updated', ...r })
    } else {
      io.out(`${c.green('✓')} ${r.message}.`)
    }
    return 0
  }
  if (r.status === 'approval-required') {
    if (asJson) {
      json(io, { schemaVersion: 1, action: 'update', applied: false, ...r })
    } else {
      io.out(r.message)
      printOrcaApprovalLines(io, r.approval)
      if (r.approval?.approvalFingerprint) {
        io.out(
          `Run \`sideby orca plugin update --approve ${r.approval.approvalFingerprint} --yes\` to approve and update.`,
        )
      }
    }
    return EXIT_PREVIEW
  }
  if (asJson) {
    json(io, { schemaVersion: 1, error: r.message, code: 'orca-plugin-failed' })
  } else {
    io.err(r.message)
  }
  return 1
}

/**
 * `sideby orca status|setup|teardown|target|tag|chats` (ADR-0096): manage Orca Antigravity Chat routing and labels.
 */
export async function cmdOrca(a: ParsedArgs, io: Io): Promise<number> {
  if (a.rest.length) throw new UsageError('run `sideby orca --help` for usage')
  const [rawSub, arg1, ...extra] = a.positionals
  const sub = rawSub ?? 'status'
  if (sub === 'open') return cmdOrcaOpen(a, io, arg1, extra)
  if (sub === 'launch-link') return cmdOrcaLaunchLink(a, io, arg1 ?? extra[0])
  if (sub === 'plugin') return cmdOrcaPlugin(a, io, arg1, extra)
  const asJson = a.flags.has('json')
  const yes = a.flags.has('yes')
  const idsStdin = a.flags.has('ids-stdin')
  if (sub === 'chats') {
    if (arg1 || !idsStdin) throw new UsageError('usage: sideby orca chats --ids-stdin [--json]')
    // WHY: overlap stdin JSON read with Runtime startup and fail fast on usage errors before creating Runtime.
    const [{ ids, titles }, rt] = await Promise.all([readOrcaChatIdsStdin(), createRuntime()])
    const res = await rt.orcaResolveChats(ids, titles ? { titles } : undefined)
    if (asJson) {
      json(io, { schemaVersion: 1, ...res })
    } else {
      res.bindings.forEach((b, i) => {
        io.out(`${i + 1}: ${b.state}${b.accountLabel ? ` (${b.accountLabel})` : ''}`)
      })
    }
    return 0
  }
  if (
    !['status', 'setup', 'teardown', 'target', 'auto-tag', 'fill-chat', 'surface', 'tag', 'rebind'].includes(
      sub,
    )
  ) {
    throw new UsageError(`unknown \`sideby orca\` subcommand "${sub}"; run \`sideby orca --help\``)
  }
  const rt = await createRuntime()
  const home = rt.paths.home

  if (sub === 'status') {
    if (arg1 || idsStdin) throw new UsageError('usage: sideby orca [status] [--json]')
    const [st, { orcaPluginStatus }, { ownPackageDir }, { packageVersion }] = await Promise.all([
      rt.orcaStatus(),
      import('../core/orca-plugin.ts'),
      import('../core/update.ts'),
      import('../core/version.ts'),
    ])
    const pkgVer = packageVersion()
    const packageDir = await ownPackageDir().catch(() => undefined)
    const pluginSummary = await orcaPluginStatus(home, process.env, pkgVer, {
      ...(packageDir ? { packageDir } : {}),
      fast: true,
    })
    if (asJson) {
      json(io, {
        schemaVersion: 1,
        shim: {
          ...st.shim,
          shimPath: tildify(st.shim.shimPath, home),
          shimDir: tildify(st.shim.shimDir, home),
          profileFile: tildify(st.shim.profileFile, home),
          ...(st.shim.realAgyPath ? { realAgyPath: tildify(st.shim.realAgyPath, home) } : {}),
          ...(st.shim.shadowedBy ? { shadowedBy: tildify(st.shim.shadowedBy, home) } : {}),
        },
        orca: st.orca,
        plugin: pluginSummary,
        target: st.target,
        options: st.options,
        autoTag: st.autoTag,
        fillChat: st.fillChat,
        surface: st.surface,
        agyAccountCount: st.agyAccountCount,
        nonMainBoundCount: st.nonMainBoundCount,
      })
      return 0
    }
    const shimState = st.shim.active
      ? 'active'
      : st.shim.profileModified
        ? `profile block modified in ${tildify(st.shim.profileFile, home)}`
        : st.shim.shadowed
          ? `shadowed by ${tildify(st.shim.shadowedBy ?? 'another agy', home)}`
          : st.shim.installed && st.shim.profileLoaded && st.shim.probeStatus === 'missing-from-path'
            ? `unverified (shim directory not on ${st.shim.profileShell} login PATH)`
            : st.shim.installed && st.shim.profileLoaded && st.shim.probeStatus === 'probe-failed'
              ? `unverified (could not probe ${st.shim.profileShell} login PATH)`
              : st.shim.installed && !st.shim.shimValid
                ? 'outdated (run `sideby orca setup --yes` to update)'
                : st.shim.installed
                  ? 'installed (not loaded in login shell profile)'
                  : 'not set up'
    io.out(`Orca Chat shim: ${shimState}`)
    io.out(
      c.dim(`  shim: ${tildify(st.shim.shimPath, home)} · profile: ${tildify(st.shim.profileFile, home)}`),
    )
    io.out(
      `New Chat default: ${
        st.target.mode === 'pinned'
          ? `${st.target.resolvedLabel ?? st.target.account} (${st.target.account})`
          : st.target.resolvedLabel
            ? `Auto → ${st.target.resolvedLabel}`
            : 'Auto'
      }`,
    )
    io.out(`Auto-tag new Chats: ${st.autoTag ? 'on' : 'off'}`)
    if (st.fillChat)
      io.out('Fill the Chat in front: on, but no longer used (`sideby orca fill-chat off --yes` clears it)')
    io.out(`Launch surface (agy): ${st.surface}`)
    if (pluginSummary.installed) {
      const pver = pluginSummary.version ?? 'unknown'
      if (pluginSummary.sourceMoved && pluginSummary.installCommand) {
        io.out(
          c.yellow(
            `Orca plugin (sideby-sessions): ${pver} (source folder moved; run \`sideby orca plugin install\` to review permissions and reconnect)`,
          ),
        )
      } else if (pluginSummary.outdated) {
        io.out(
          c.yellow(
            `Orca plugin (sideby-sessions): ${pver} (behind sideby ${pkgVer}; syncs automatically or run \`sideby orca plugin update --yes\`)`,
          ),
        )
      } else {
        io.out(`Orca plugin (sideby-sessions): ${pver} (auto-syncs with sideby)`)
      }
    } else if ((pluginSummary.orcaAvailable || st.orca.orcaInstalled) && pluginSummary.installCommand) {
      io.out(
        c.cyan(
          'Orca plugin (sideby-sessions): not installed (run `sideby orca plugin install` to review permissions and install)',
        ),
      )
    }
    if (st.nonMainBoundCount > 0) {
      io.out(c.dim(`Bound non-main Chats: ${st.nonMainBoundCount}`))
    }
    if (st.orca.orcaManagedConflict) {
      io.out(
        c.yellow(
          '! Orca native Antigravity accounts are configured; Orca managed account selection takes precedence when active.',
        ),
      )
    }
    if (st.agyAccountCount > 1 && st.orca.chatAgySignedOut === true) {
      io.out(
        c.yellow(
          '! Main Antigravity account (agy:main) reports signed out in Orca; run `sideby login agy:main` so Chat readiness passes.',
        ),
      )
    }
    if (
      st.shim.active &&
      st.orca.orcaInstalled &&
      !st.orca.orcaManagedConflict &&
      st.orca.chatAgySignedOut !== true &&
      st.orca.chatUsesAgy === false
    ) {
      io.out(
        c.yellow(
          '! Orca Chat is not launching host `agy` directly (chatUsesAgy: false); if Settings → Agents → Antigravity → Command is set in Orca, clear it so Orca uses the agy shim cleanly.',
        ),
      )
    }
    if (!st.shim.active && st.agyAccountCount > 1) {
      if (st.shim.installed && st.shim.profileLoaded && st.shim.probeStatus === 'probe-failed') {
        io.out(
          c.yellow(
            `Verify ${st.shim.profileShell} login PATH with \`${st.shim.profileShell} -ilc 'which -a agy'\` (or run \`sideby doctor\`).`,
          ),
        )
      } else if (st.shim.installed && st.shim.profileLoaded && st.shim.probeStatus === 'missing-from-path') {
        io.out(
          c.yellow(
            `Check ${tildify(st.shim.profileFile, home)} or run \`sideby orca setup\` so ${tildify(st.shim.shimDir, home)} appears first on PATH.`,
          ),
        )
      } else {
        io.out(c.cyan('Enable routing with `sideby orca setup` (shows exact changes first).'))
      }
    }
    return 0
  }

  if (sub === 'setup') {
    if (arg1 || idsStdin) throw new UsageError('usage: sideby orca setup [--yes] [--json]')
    if (a.flags.has('refresh')) {
      const { orcaProfileFile, orcaShimPath, orcaShimShell, refreshInstalledOrcaShim } = await import(
        '../core/orca-shim.ts'
      )
      const shell = orcaShimShell(process.env)
      const [refreshed, profileFile] = await Promise.all([
        refreshInstalledOrcaShim(home, process.env),
        orcaProfileFile(shell, home, process.env),
      ])
      const shimPath = orcaShimPath(home, process.env)
      if (asJson) {
        json(io, {
          schemaVersion: 1,
          changed: refreshed,
          applied: refreshed,
          shimPath: tildify(shimPath, home),
          profileFile: tildify(profileFile, home),
          profileShell: shell,
          shimWritten: refreshed,
          profileStatus: 'unchanged',
        })
      } else {
        io.out(
          refreshed
            ? `${c.green('✓')} Updated installed Orca Chat agy shim at ${tildify(shimPath, home)}.`
            : 'Orca Chat agy shim is already up to date (or not installed).',
        )
      }
      return 0
    }
    const plan = await rt.orcaSetupPlan()
    if (!plan.changed) {
      if (asJson) {
        json(io, {
          schemaVersion: 1,
          changed: false,
          applied: false,
          alreadyActive: plan.alreadyActive,
          probeStatus: plan.probeStatus,
          ...(plan.shadowedBy ? { shadowedBy: tildify(plan.shadowedBy, home) } : {}),
          shimPath: tildify(plan.shimPath, home),
          profileFile: tildify(plan.profileFile, home),
          profileShell: plan.profileShell,
          ...(plan.realAgyPath ? { realAgyPath: tildify(plan.realAgyPath, home) } : {}),
        })
      } else if (plan.alreadyActive) {
        io.out('Orca Chat agy routing is already set up and active.')
      } else if (plan.probeStatus === 'shadowed') {
        io.out(
          c.yellow(
            `Orca Chat shim is installed, but ${tildify(plan.shadowedBy ?? 'another agy', home)} comes before it on ${plan.profileShell} login PATH; run \`sideby orca status\` to inspect.`,
          ),
        )
      } else if (plan.probeStatus === 'missing-from-path') {
        io.out(
          c.yellow(
            `Orca Chat shim is installed, but its directory did not appear on ${plan.profileShell} login PATH; check ${tildify(plan.profileFile, home)} with \`${plan.profileShell} -ilc 'which -a agy'\`.`,
          ),
        )
      } else {
        io.out(
          c.yellow(
            `Orca Chat shim files are present, but ${plan.profileShell} login PATH could not be verified; run \`${plan.profileShell} -ilc 'which -a agy'\` or \`sideby orca status\`.`,
          ),
        )
      }
      return 0
    }
    if (!yes) {
      if (asJson) {
        json(io, {
          schemaVersion: 1,
          changed: true,
          applied: false,
          shimPath: tildify(plan.shimPath, home),
          profileFile: tildify(plan.profileFile, home),
          profileShell: plan.profileShell,
          block: plan.block,
          ...(plan.realAgyPath ? { realAgyPath: tildify(plan.realAgyPath, home) } : {}),
        })
      } else {
        io.out(`Shim: ${tildify(plan.shimPath, home)}`)
        io.out(`Add to ${tildify(plan.profileFile, home)} (${plan.profileShell}):`)
        io.out(plan.block.trimEnd())
        io.out(c.cyan('\nRun `sideby orca setup --yes` to apply (then restart Orca if already open).'))
      }
      return EXIT_PREVIEW
    }
    const res = await rt.orcaSetupApply()
    if (asJson) {
      json(io, {
        schemaVersion: 1,
        changed: true,
        applied: true,
        shimPath: tildify(res.shimPath, home),
        profileFile: tildify(res.profileFile, home),
        profileShell: res.shell,
        shimWritten: res.shimWritten,
        profileStatus: res.profileResult.status,
        importedLegacy: res.importedLegacy,
        snapshottedChats: res.snapshottedChats,
      })
    } else {
      io.out(
        `${c.green('✓')} Installed Orca Chat agy shim at ${tildify(res.shimPath, home)} and updated ${tildify(res.profileFile, home)}.`,
      )
      if (res.snapshottedChats > 0) {
        io.out(c.dim(`Snapshotted ${res.snapshottedChats} pre-existing Orca Antigravity Chat(s).`))
      }
      io.out(c.dim('Restart Orca once so its login-shell PATH picks up the shim.'))
    }
    return 0
  }

  if (sub === 'teardown') {
    if (arg1 || idsStdin) throw new UsageError('usage: sideby orca teardown [--yes] [--json]')
    const plan = await rt.orcaTeardownPlan()
    if (!plan.changed) {
      if (asJson) {
        json(io, {
          schemaVersion: 1,
          changed: false,
          applied: false,
          shimPath: tildify(plan.shimPath, home),
          profileFile: tildify(plan.profileFile, home),
          nonMainBoundCount: plan.nonMainBoundCount,
        })
      } else {
        io.out('Orca Chat agy shim is not installed; nothing to remove.')
      }
      return 0
    }
    if (!yes) {
      if (asJson) {
        json(io, {
          schemaVersion: 1,
          changed: true,
          applied: false,
          shimPath: tildify(plan.shimPath, home),
          profileFile: tildify(plan.profileFile, home),
          shimExists: plan.shimExists,
          profileAdded: plan.profileAdded,
          nonMainBoundCount: plan.nonMainBoundCount,
        })
      } else {
        if (plan.shimExists) io.out(`Remove shim: ${tildify(plan.shimPath, home)}`)
        if (plan.profileAdded) io.out(`Remove sideby orca-shim block from ${tildify(plan.profileFile, home)}`)
        if (plan.nonMainBoundCount > 0) {
          io.out(
            c.yellow(
              `Warning: ${plan.nonMainBoundCount} non-main bound Orca Chat(s) exist; tearing down makes future wakes in Orca open on agy:main.`,
            ),
          )
        }
        io.out(c.cyan('\nRun `sideby orca teardown --yes` to remove.'))
      }
      return EXIT_PREVIEW
    }
    const res = await rt.orcaTeardownApply()
    if (asJson) {
      json(io, {
        schemaVersion: 1,
        changed: true,
        applied: true,
        shimPath: tildify(res.shimPath, home),
        profileFile: tildify(res.profileFile, home),
        shimRemoved: res.shimRemoved,
        profileStatus: res.profileResult.status,
        nonMainBoundCount: res.nonMainBoundCount,
      })
    } else {
      io.out(`${c.green('✓')} Removed Orca Chat agy shim (${tildify(res.profileFile, home)} updated).`)
    }
    return 0
  }

  if (sub === 'target') {
    if (extra.length || idsStdin)
      throw new UsageError('usage: sideby orca target [<auto|agy:<name>|alias>] [--yes] [--json]')
    if (!arg1) {
      const st = await rt.orcaStatus()
      if (asJson) {
        json(io, { schemaVersion: 1, target: st.target, options: st.options, applied: false, changed: false })
      } else {
        io.out(
          st.target.mode === 'pinned'
            ? `${st.target.resolvedLabel ?? st.target.account} (${st.target.account})`
            : st.target.resolvedLabel
              ? `auto → ${st.target.resolvedLabel}`
              : 'auto',
        )
      }
      return 0
    }
    const plan = await rt.orcaTargetPlan(arg1)
    if (!plan.changed) {
      if (asJson) json(io, { schemaVersion: 1, ...plan, applied: false })
      else io.out(`Orca Chat default account is already ${plan.label ?? plan.target}.`)
      return 0
    }
    if (!yes) {
      if (asJson) json(io, { schemaVersion: 1, ...plan, applied: false })
      else {
        io.out(`Change Orca Chat default account: ${plan.current} → ${plan.target}`)
        io.out(c.cyan(`Run \`sideby orca target ${arg1} --yes\` to save.`))
      }
      return EXIT_PREVIEW
    }
    const applied = await rt.orcaTargetApply(arg1)
    if (asJson) json(io, { schemaVersion: 1, ...applied, applied: true })
    else io.out(`${c.green('✓')} New Orca Chats default to ${applied.label ?? applied.target}.`)
    return 0
  }

  if (sub === 'fill-chat') {
    if (extra.length || idsStdin) throw new UsageError('usage: sideby orca fill-chat [off] [--yes] [--json]')
    if (!arg1) {
      const st = await rt.orcaStatus()
      if (asJson) {
        json(io, { schemaVersion: 1, fillChat: st.fillChat, changed: false, applied: false })
      } else {
        io.out(st.fillChat ? 'on' : 'off')
      }
      return 0
    }
    const mode = arg1.trim().toLowerCase()
    if (mode !== 'on' && mode !== 'off') {
      throw new UsageError('usage: sideby orca fill-chat [off] [--yes] [--json]')
    }
    const enabled = mode === 'on'
    const plan = await rt.orcaFillChatPlan(enabled)
    if (!plan.changed) {
      if (asJson) json(io, { schemaVersion: 1, ...plan, applied: false })
      else io.out('Filling Orca Chats is already off.')
      return 0
    }
    if (!yes) {
      if (asJson) json(io, { schemaVersion: 1, ...plan, applied: false })
      else {
        io.out('A click on a skill fills the Orca Chat in front (no longer used): on → off')
        io.out(c.cyan('Run `sideby orca fill-chat off --yes` to save.'))
      }
      return EXIT_PREVIEW
    }
    const applied = await rt.orcaFillChatApply(enabled)
    if (asJson) json(io, { schemaVersion: 1, ...applied, applied: true })
    else {
      io.out(`${c.green('✓')} The old setting is off. In an Orca Chat, a click on a skill copies it.`)
    }
    return 0
  }

  if (sub === 'auto-tag') {
    if (extra.length || idsStdin)
      throw new UsageError('usage: sideby orca auto-tag [on|off] [--yes] [--json]')
    if (!arg1) {
      const st = await rt.orcaStatus()
      if (asJson) {
        json(io, { schemaVersion: 1, autoTag: st.autoTag, changed: false, applied: false })
      } else {
        io.out(st.autoTag ? 'on' : 'off')
      }
      return 0
    }
    const mode = arg1.trim().toLowerCase()
    if (mode !== 'on' && mode !== 'off') {
      throw new UsageError('usage: sideby orca auto-tag [on|off] [--yes] [--json]')
    }
    const enabled = mode === 'on'
    const plan = await rt.orcaAutoTagPlan(enabled)
    if (!plan.changed) {
      if (asJson) json(io, { schemaVersion: 1, ...plan, applied: false })
      else io.out(`Auto-tag for new Orca Chats is already ${enabled ? 'on' : 'off'}.`)
      return 0
    }
    if (!yes) {
      if (asJson) json(io, { schemaVersion: 1, ...plan, applied: false })
      else {
        io.out(`Auto-tag new Orca Chat tabs with [agy00x]: ${plan.current ? 'on' : 'off'} → ${mode}`)
        io.out(c.cyan(`Run \`sideby orca auto-tag ${mode} --yes\` to save.`))
      }
      return EXIT_PREVIEW
    }
    const applied = await rt.orcaAutoTagApply(enabled)
    if (asJson) json(io, { schemaVersion: 1, ...applied, applied: true })
    else {
      io.out(`${c.green('✓')} Auto-tag for new Orca Chat tabs is now ${applied.autoTag ? 'on' : 'off'}.`)
    }
    return 0
  }

  if (sub === 'surface') {
    if (extra.length || idsStdin)
      throw new UsageError('usage: sideby orca surface [chat|terminal] [--yes] [--json]')
    if (!arg1) {
      const st = await rt.orcaStatus()
      if (asJson) {
        json(io, { schemaVersion: 1, surface: st.surface, changed: false, applied: false })
      } else {
        io.out(`Orca launch surface for agy: ${st.surface}`)
        io.out(c.dim('Change with `sideby orca surface chat --yes` or `sideby orca surface terminal --yes`.'))
      }
      return 0
    }
    const mode = arg1.trim().toLowerCase()
    if (mode !== 'chat' && mode !== 'terminal') {
      throw new UsageError('usage: sideby orca surface [chat|terminal] [--yes] [--json]')
    }
    const plan = await rt.orcaSurfacePlan(mode)
    if (!plan.changed) {
      if (asJson) json(io, { schemaVersion: 1, ...plan, applied: false })
      else io.out(`Orca launch surface for agy is already ${mode}.`)
      return 0
    }
    if (!yes) {
      if (asJson) json(io, { schemaVersion: 1, ...plan, applied: false })
      else {
        io.out(`Orca launch surface for agy: ${plan.current} → ${mode}`)
        io.out(c.cyan(`Run \`sideby orca surface ${mode} --yes\` to save.`))
      }
      return EXIT_PREVIEW
    }
    const applied = await rt.orcaSurfaceApply(mode)
    if (asJson) json(io, { schemaVersion: 1, ...applied, applied: true })
    else {
      io.out(`${c.green('✓')} Orca launch surface for agy is now ${applied.surface}.`)
    }
    return 0
  }

  if (sub === 'rebind') {
    const [target, ...more] = extra
    if (!arg1 || !target || more.length || idsStdin)
      throw new UsageError('usage: sideby orca rebind <chat-id> <auto|account> [--yes] [--json]')
    const { sessionId: _id, ...plan } = yes
      ? await rt.orcaRebindApply(arg1, target)
      : await rt.orcaRebindPlan(arg1, target)
    if (asJson) json(io, { schemaVersion: 1, ...plan, applied: yes && plan.changed })
    else if (!plan.changed) io.out(`This Chat already opens with ${plan.accountLabel}.`)
    else if (yes)
      io.out(
        `${c.green('✓')} This Chat opens with ${plan.accountLabel} from its next start. Send your message again.`,
      )
    else {
      io.out(
        `Open this Chat with ${plan.accountLabel}${plan.previous ? ` instead of ${plan.previous}` : ''}.`,
      )
      io.out(c.dim('The new account starts a fresh conversation; what you see in the Chat stays.'))
      io.out(c.cyan(`Run \`sideby orca rebind ${arg1} ${target} --yes\` to apply.`))
    }
    return plan.changed && !yes ? EXIT_PREVIEW : 0
  }

  if (sub === 'tag') {
    if (!arg1 || extra.length || idsStdin)
      throw new UsageError('usage: sideby orca tag <chat-id> [--yes] [--json]')
    const plan = await rt.orcaTagPlan(arg1)
    if (!plan.changed) {
      if (asJson) {
        json(io, {
          schemaVersion: 1,
          account: plan.accountRef,
          accountLabel: plan.accountLabel,
          currentTitle: plan.currentTitle,
          nextTitle: plan.nextTitle,
          changed: false,
          applied: false,
        })
      } else {
        io.out(`Chat already shows [${plan.accountLabel}]: ${plan.nextTitle}`)
      }
      return 0
    }
    if (!yes) {
      if (asJson) {
        json(io, {
          schemaVersion: 1,
          account: plan.accountRef,
          accountLabel: plan.accountLabel,
          currentTitle: plan.currentTitle,
          nextTitle: plan.nextTitle,
          changed: true,
          applied: false,
        })
      } else {
        io.out(`Rename Chat (${plan.accountRef}): "${plan.currentTitle}" → "${plan.nextTitle}"`)
        io.out(c.cyan(`Run \`sideby orca tag ${arg1} --yes\` to apply.`))
      }
      return EXIT_PREVIEW
    }
    const applied = await rt.orcaTagApply(arg1)
    if (asJson) {
      json(io, {
        schemaVersion: 1,
        account: applied.accountRef,
        accountLabel: applied.accountLabel,
        title: applied.title,
        changed: applied.changed,
        applied: true,
      })
    } else {
      io.out(`${c.green('✓')} Tagged Chat: ${applied.title}`)
    }
    return 0
  }

  throw new UsageError(`unknown \`sideby orca\` subcommand "${sub}"; run \`sideby orca --help\``)
}

/** `sideby args [family] [--yes] [--json] [-- <host args...>|--clear]` (ADR-0097). */
export async function cmdArgs(a: ParsedArgs, io: Io, runtime?: Runtime): Promise<number> {
  const [familyId, ...extra] = a.positionals
  if (extra.length) {
    throw new UsageError(
      'usage: sideby args [family] [--json] | sideby args <family> [--yes] [--json] -- <host args...> | sideby args <family> --clear [--yes] [--json]',
    )
  }
  const wantJson = a.flags.has('json')
  const wantClear = a.flags.has('clear')
  const wantYes = a.flags.has('yes')
  const hasRest = a.rest.length > 0

  if (wantClear && hasRest) {
    throw new UsageError('use either `--clear` or `-- <host args...>`, not both')
  }
  const isWrite = wantClear || hasRest
  if (isWrite && !familyId) {
    throw new UsageError(
      'name the family to change, for example `sideby args agy -- --dangerously-skip-permissions`',
    )
  }
  if (wantYes && !isWrite) {
    throw new UsageError('`--yes` goes with `-- <host args...>` or `--clear`')
  }

  const rt = runtime ?? (await createRuntime())

  if (!isWrite) {
    const all = await rt.familyInfo()
    const list = familyId === undefined ? all : all.filter((f) => f.id === familyId)
    if (familyId !== undefined && !list.length) {
      const { UnknownFamilyError } = await import('../runtime.ts')
      throw new UnknownFamilyError(
        `unknown family "${familyId}"; available: ${all.map((f) => f.id).join(', ') || 'none'}`,
      )
    }
    const families = list.map((f) => ({ family: f.id, title: f.title, args: f.defaultArgs ?? [] }))
    if (wantJson) {
      json(io, {
        families,
        file: tildify(rt.paths.configFile, rt.paths.home),
      })
      return 0
    }
    for (const f of families) {
      const shown = f.args.length ? f.args.join(' ') : c.dim('(none)')
      io.out(`${c.bold(f.family.padEnd(10))} ${shown}`)
    }
    if (familyId && !families[0]!.args.length) {
      io.out(
        c.dim(
          `\nSet defaults for every ${families[0]!.title} account: \`sideby args ${familyId} -- <host args...>\``,
        ),
      )
    }
    return 0
  }

  const nextArgs = wantClear ? [] : a.rest
  const r = await rt.setFamilyArgs(familyId!, nextArgs, { dryRun: !wantYes })
  const applied = wantYes && r.changed
  if (wantJson) {
    json(io, {
      family: r.family,
      title: r.title,
      before: r.before,
      after: r.after,
      args: applied ? r.after : r.before,
      changed: r.changed,
      applied,
      file: r.file,
    })
  } else if (!r.changed) {
    io.out(
      r.after.length
        ? `${r.title} (${r.family}) already defaults to: ${r.after.join(' ')}`
        : `${r.title} (${r.family}) already has no default arguments.`,
    )
  } else {
    const fmt = (xs: readonly string[]) => (xs.length ? xs.join(' ') : '(none)')
    io.out(
      `${applied ? 'Updated' : 'Change to'} ${r.file}: families.${r.family}.args ${fmt(r.before)} → ${fmt(r.after)}`,
    )
    io.out(
      c.dim(
        r.after.length
          ? `Every ${r.title} account will start with these arguments before per-account and command-line arguments.`
          : `Cleared default arguments for ${r.title}; per-account \`accounts.<ref>.args\` are unchanged.`,
      ),
    )
    if (!wantYes) {
      const cmd = wantClear
        ? `sideby args ${r.family} --clear --yes`
        : `sideby args ${r.family} --yes -- ${r.after.map(shellQuote).join(' ')}`
      io.out(c.cyan(`Apply it with \`${cmd}\`.`))
    }
  }
  return r.changed && !wantYes ? EXIT_PREVIEW : 0
}

/** How `sideby unattended pending --urgent` names what an urgent Pending Decision waits for (ADR-0125). */
const URGENT_WORDS: Record<import('../core/pending-urgent.ts').UrgentCategory, string> = {
  production: 'production change',
  payment: 'payment',
  deploy: 'deploy or release',
  send: 'message to send',
  merge: 'push or merge',
  delete: 'delete',
}
