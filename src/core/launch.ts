import { type ChildProcess, spawn } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import { constants as osConstants } from 'node:os'
import { delimiter, join } from 'node:path'
import type { HookBus } from '../plugins/bus.ts'
import type { Account, Env, FamilyDef } from '../types.ts'
import { lstatOrNull, realpathOrNull } from './fs-safe.ts'
import { stripControlChars } from './handoff-title.ts'
import { LAUNCH_PROMPTS_ENV, launchPromptMarks } from './prompt-origin.ts'

export interface PreparedLaunch {
  account: Account
  family: FamilyDef
  bin: string
  args: string[]
  env: Env
  notice?: string
  title?: string
  /** Canonical task title carried from an Auto Handoff chain, used for initial and fallback tab titles (ADR-0121). */
  handoffTitle?: string
  sessionHookArgs?: string[]
  networkArgs?: string[]
  /** Best-effort cleanup after the Host exits, such as removing session-scoped settings files (ADR-0088). */
  cleanup?: (pid?: number) => Promise<void> | void
}

export type HostLaunch = Pick<
  PreparedLaunch,
  'family' | 'bin' | 'args' | 'env' | 'title' | 'handoffTitle' | 'notice' | 'cleanup'
> & {
  account?: Account
}

export const watchesTitle = (p: HostLaunch, isTTY: boolean | undefined): boolean =>
  Boolean(p.title && p.account && isTTY)

const inflightWhich = new Map<string, Promise<string | null>>()
const inflightBroken = new Map<string, Promise<string | null>>()

function uniquePathDirs(pathEnv: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir || seen.has(dir)) continue
    seen.add(dir)
    out.push(dir)
  }
  return out
}

async function firstMatchingDir(
  dirs: readonly string[],
  bin: string,
  check: (p: string) => Promise<boolean>,
): Promise<string | null> {
  if (dirs.length === 0) return null
  const first = join(dirs[0]!, bin)
  if (await check(first)) return first
  if (dirs.length === 1) return null
  const rest = dirs.slice(1)
  const hits = await Promise.all(rest.map((dir) => check(join(dir, bin))))
  const idx = hits.indexOf(true)
  return idx === -1 ? null : join(rest[idx]!, bin)
}

export function which(bin: string, env: Env): Promise<string | null> {
  const pathEnv = env.PATH ?? ''
  const key = `${bin}\0${pathEnv}`
  const existing = inflightWhich.get(key)
  if (existing) return existing
  // WHY: coalesce concurrent PATH scans for the same binary and probe tail dirs in parallel without caching stale state.
  const pending = firstMatchingDir(uniquePathDirs(pathEnv), bin, (p) =>
    access(p, constants.X_OK).then(
      () => true,
      () => false,
    ),
  ).finally(() => {
    inflightWhich.delete(key)
  })
  inflightWhich.set(key, pending)
  return pending
}

export function brokenOnPath(bin: string, env: Env): Promise<string | null> {
  const pathEnv = env.PATH ?? ''
  const key = `${bin}\0${pathEnv}`
  const existing = inflightBroken.get(key)
  if (existing) return existing
  const pending = firstMatchingDir(uniquePathDirs(pathEnv), bin, (p) => lstatOrNull(p).then(Boolean)).finally(
    () => {
      inflightBroken.delete(key)
    },
  )
  inflightBroken.set(key, pending)
  return pending
}

export function installHint(family: Pick<FamilyDef, 'installUrl' | 'installCommand'>): string {
  return family.installCommand
    ? `\`${family.installCommand}\` (or see ${family.installUrl})`
    : family.installUrl
}

export async function sidebyBinProblem(env: Env, why: string): Promise<string | null> {
  const bin = await which('sideby', env)
  if (!bin) return `sideby is not on PATH, and ${why}; install it with \`npm i -g sideby\` and retry`
  const real = (await realpathOrNull(bin)) ?? bin
  if (bin.includes('/_npx/') || real.includes('/_npx/'))
    return `sideby on PATH comes from the npx cache (${bin}), which can disappear; install it with \`npm i -g sideby\` and retry`
  return null
}

export function accountEnv(family: FamilyDef, account: Account, baseEnv: Env): Env {
  const env: Env = { ...baseEnv }
  for (const v of family.hijackVars) delete env[v]
  if (family.selectVar) {
    delete env[family.selectVar]
    if (!account.isMain) env[family.selectVar] = account.dir
  }
  if (!account.isMain && family.selectEnv) Object.assign(env, family.selectEnv(account))
  return env
}

export interface LaunchCommandOptions {
  account: Account
  family: FamilyDef
  /** Default Host arguments from config `families.<family>.args` (ADR-0097), placed before `accountArgs`. */
  familyArgs?: readonly string[]
  accountArgs: readonly string[]
  userArgs: readonly string[]
  command: 'run' | 'login'
  /** An AI Task (spec §3.28): the Family's `aiTaskArgs` removes every permission bypass (ADR-0031). */
  aiTask?: boolean
  title?: boolean
}

export function launchCommand(opts: LaunchCommandOptions): { bin: string; args: string[]; notice?: string } {
  const { account, family } = opts
  // WHY: Families without `selectVar` isolate non-main Accounts via Host flags (ADR-0090) across login, run, and probe.
  const select = account.isMain ? [] : (family.selectArgs?.(account) ?? [])
  if (opts.command === 'login') {
    const base = [...select, ...(family.defaultArgs?.(account, []) ?? [])]
    return family.login.args
      ? { bin: family.bin, args: [...base, ...family.login.args] }
      : { bin: family.bin, args: base, notice: family.login.hint }
  }
  const keep = opts.title ? accountTitleSetup(family, '', opts.userArgs).keepArgs : []
  const args = [
    ...select,
    ...(family.defaultArgs?.(account, opts.userArgs) ?? []),
    ...keep,
    ...(opts.familyArgs ?? []),
    ...opts.accountArgs,
    ...opts.userArgs,
  ]
  return { bin: family.bin, args: opts.aiTask ? aiTaskArgs(family, args) : args }
}

export function accountTitleSetup(
  family: Pick<FamilyDef, 'keepTitle'>,
  label: string,
  args: readonly string[],
): { title: string; keepArgs: readonly string[] } {
  const title = stripControlChars(`[${label}]`)
  const keepArgs =
    family.keepTitle && !args.some((a) => a.includes(family.keepTitle!.key)) ? family.keepTitle.args : []
  return { title, keepArgs }
}
function aiTaskArgs(family: FamilyDef, args: string[]): string[] {
  return family.aiTaskArgs ? family.aiTaskArgs(args) : args
}

export async function prepareLaunch(
  opts: LaunchCommandOptions & {
    baseEnv: Env
    bus: HookBus
    label?: string
    /** Config `advisor.unlock` (spec §3.41, ADR-0074): unlock Claude Code's advisor in a Claude subscription session. */
    advisorUnlock?: boolean
    /** Config `claude.apiBetasOff` (spec §3.41, ADR-0074): a Claude API Account gets `BETAS_VAR=1`. */
    apiBetasOff?: boolean
  },
): Promise<PreparedLaunch> {
  const { account, family } = opts
  const env = accountEnv(family, account, opts.baseEnv)
  const needsAdvisor = Boolean(opts.apiBetasOff || (opts.advisorUnlock && opts.command === 'run'))
  const needsSecret = Boolean(account.secretFile && !family.noApi)
  // WHY: lazy-load advisor/egress/secret-file only during prepareLaunch so which() callers do not pull typebox or network-portal.
  const [egressMod, advisorMod, secretMod] = await Promise.all([
    import('./egress.ts'),
    needsAdvisor ? import('./advisor.ts') : null,
    needsSecret ? import('./secret-file.ts') : null,
  ])
  if (opts.apiBetasOff) advisorMod!.apiBetasEnv(env, family.id, account)
  if (needsSecret) Object.assign(env, await secretMod!.readSecretFile(account.secretFile!, opts.baseEnv))
  // WHY: set again after the Secret File, which must not move the Account to another directory.
  if (!account.isMain && family.selectVar) env[family.selectVar] = account.dir
  if (!account.isMain && family.selectEnv) Object.assign(env, family.selectEnv(account))
  env.SIDEBY_ACCOUNT = account.ref
  env.SIDEBY_LABEL = opts.label || account.ref
  // ADR-0099: sideby decides this session's Egress, checked or not (off, an API Account, `--ignore-network`), so a
  // guard that does not start sessions leaves it alone. The pid is this process, the Host's parent: a Host started
  // inside the session inherits the variable but has another parent, and that guard checks it.
  env[egressMod.DECIDED_BY_ENV] = egressMod.decidedByMark(process.pid)
  if (opts.advisorUnlock && opts.command === 'run') advisorMod!.unlockAdvisorEnv(env, family.id, account)

  const { args, notice } = launchCommand(opts)

  await opts.bus.run('launch.before', family.id, {
    account,
    family,
    env,
    args,
    config: {},
    command: opts.command,
  })
  // WHY: again after the hooks, so a `launch.before` hook cannot put a permission bypass back in.
  const finalArgs = opts.aiTask && opts.command === 'run' ? aiTaskArgs(family, args) : args
  const title = opts.title ? stripControlChars(`[${env.SIDEBY_LABEL ?? account.ref}]`) : undefined
  return {
    account,
    family,
    bin: family.bin,
    args: finalArgs,
    env,
    ...(notice ? { notice } : {}),
    ...(title ? { title } : {}),
  }
}

export function runHost(p: HostLaunch): Promise<number> {
  return spawnHost(p).exited
}

/**
 * The environment the Host starts with. A session with `unattended-hook` gets the marks of the prompts sideby put on
 * its command line (ADR-0075), from the final arguments: Auto Handoff adds a relay prompt after the Launch is prepared.
 */
export function hostEnv(p: Pick<HostLaunch, 'args' | 'env'>): Env {
  if (p.env[LAUNCH_PROMPTS_ENV] === undefined) return p.env
  return { ...p.env, [LAUNCH_PROMPTS_ENV]: launchPromptMarks(p.args) }
}

export function spawnHost(
  p: HostLaunch,
  /** Reads the Host's stdout while it passes through unchanged (ADR-0157); without it the Host writes to ours itself. */
  onOutput?: (chunk: Buffer) => void,
): { child: ChildProcess; exited: Promise<number> } {
  if (p.title && process.stdout.isTTY) {
    const cleanHandoff = p.handoffTitle ? stripControlChars(p.handoffTitle).trim() : ''
    const initial =
      cleanHandoff && p.title.startsWith('[') && p.title.endsWith(']')
        ? `[${p.title.slice(1, -1)} · ${cleanHandoff}]`
        : p.title
    process.stdout.write(`\x1b]0;${initial}\x07`)
  }
  // WHY: handlers go in before spawn, or an early signal ends sideby and never reaches the Host. The terminal
  // sends SIGINT and SIGQUIT to the whole process group itself; SIGTSTP stays default so Ctrl-Z works.
  let child: ChildProcess | undefined
  const ignore = () => {}
  const forwarded = new Set<NodeJS.Signals>()
  const forward = (sig: NodeJS.Signals) => () => {
    if (!child || forwarded.has(sig) || child.exitCode !== null || child.signalCode !== null) return
    forwarded.add(sig)
    child.kill(sig)
  }
  const handlers: [NodeJS.Signals, () => void][] = [
    ['SIGINT', ignore],
    ['SIGQUIT', ignore],
    ['SIGTERM', forward('SIGTERM')],
    ['SIGHUP', forward('SIGHUP')],
  ]
  let ended = false
  let stopTitle: (() => void) | undefined
  const cleanup = () => {
    ended = true
    stopTitle?.()
    for (const [s, h] of handlers) process.off(s, h)
  }
  for (const [s, h] of handlers) process.on(s, h)
  try {
    child = spawn(p.bin, p.args, {
      stdio: onOutput ? ['inherit', 'pipe', 'inherit'] : 'inherit',
      env: hostEnv(p) as NodeJS.ProcessEnv,
    })
  } catch (err) {
    cleanup()
    void Promise.resolve(p.cleanup?.()).catch(() => {})
    throw err
  }
  const host = child
  if (onOutput && host.stdout) {
    host.stdout.on('data', onOutput)
    host.stdout.pipe(process.stdout, { end: false })
  }
  if (watchesTitle(p, process.stdout.isTTY) && host.pid !== undefined) {
    const watch = { account: p.account!, accountLabel: p.env.SIDEBY_LABEL || p.account!.ref, pid: host.pid }
    import('./live-sessions-title.ts')
      .then(async (m) => {
        // ADR-0105: Orca is asked only when the Host runs in one of its terminals.
        const orca = p.env.ORCA_TERMINAL_HANDLE
          ? (await import('../panel/orca.ts')).systemOrca(p.env, { timeoutMs: m.ORCA_NAME_MS })
          : undefined
        if (ended) return
        stopTitle = m.watchSessionTitle({
          ...watch,
          ...(orca ? { orca } : {}),
          ...(p.handoffTitle ? { handoffTitle: p.handoffTitle } : {}),
          write: (t) => process.stdout.write(`\x1b]0;${t}\x07`),
        })
      })
      .catch(() => {})
  }
  const exited = new Promise<number>((resolve) => {
    host.once('error', (err: NodeJS.ErrnoException) => {
      cleanup()
      const msg =
        err.code === 'ENOENT'
          ? `${p.family.title} is not installed (\`${p.bin}\` not found on PATH); install it: ${installHint(p.family)}`
          : `could not start ${p.bin}: ${err.message}`
      process.stderr.write(`sideby: ${msg}\n`)
      void Promise.resolve(p.cleanup?.(host.pid))
        .catch(() => {})
        .finally(() => resolve(1))
    })
    // WHY: `close` also waits for the last piped output; a background task may hold a pipe open, so only for a second.
    host.once('exit', async (code, signal) => {
      if (onOutput)
        await Promise.race([
          new Promise((r) => host.once('close', r)),
          new Promise((r) => setTimeout(r, 1000).unref()),
        ])
      host.stdout?.unpipe()
      host.stdout?.destroy()
      cleanup()
      const exitCode = signal ? 128 + (osConstants.signals[signal] ?? 0) : (code ?? 1)
      void Promise.resolve(p.cleanup?.(host.pid))
        .catch(() => {})
        .finally(() => resolve(exitCode))
    })
  })
  return { child: host, exited }
}

export function beforeDashes(args: readonly string[], extra: readonly string[]): string[] {
  const at = args.indexOf('--')
  return at === -1 ? [...args, ...extra] : [...args.slice(0, at), ...extra, ...args.slice(at)]
}
