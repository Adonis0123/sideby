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
  /** Printed before launching when sign-in happens inside the Host. */
  notice?: string
  /** Terminal title set before the Host starts (config `accountTitle`), for example `[codex002]`. */
  title?: string
  /** Canonical task title carried from an Auto Handoff chain, used for initial and fallback tab titles (ADR-0121). */
  handoffTitle?: string
  /**
   * Every argument sideby added to `args` for its own session hooks (Network Guard §3.35, Unattended Mode §3.37): one
   * `--settings` for Claude, `-c hooks.*` for Codex. Auto Handoff merges Claude's into its own settings file.
   */
  sessionHookArgs?: string[]
  /** The same as `sessionHookArgs`, set when Network Guard's hooks are among them (kept for tools that read it). */
  networkArgs?: string[]
  /** Best-effort cleanup after the Host exits, such as removing session-scoped settings files (ADR-0088). */
  cleanup?: (pid?: number) => Promise<void> | void
}

/** What `runHost` needs: a prepared Account launch, or the Host run unchanged (`sideby resume`). */
export type HostLaunch = Pick<
  PreparedLaunch,
  'family' | 'bin' | 'args' | 'env' | 'title' | 'handoffTitle' | 'notice' | 'cleanup'
> & {
  /** The Account the Host runs as, when sideby chose one: its Live Session can then grow the title (spec §3.32). */
  account?: Account
}

/**
 * Whether the title `[cc002]` should grow into the Session Label as the Host runs (spec §3.32): only with config
 * `accountTitle`, for a known Account, and on a terminal.
 */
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

/** Finds an executable on PATH; returns null when the Host is not installed. */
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

/**
 * The first PATH entry named `bin` that exists but cannot run, such as a link left dangling by an interrupted
 * upgrade; null when there is none. Only meaningful when `which` found nothing.
 */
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

/** What to tell a user whose Host cannot run: the install command when the Family has one, else the page. */
export function installHint(family: Pick<FamilyDef, 'installUrl' | 'installCommand'>): string {
  return family.installCommand
    ? `\`${family.installCommand}\` (or see ${family.installUrl})`
    : family.installUrl
}

/**
 * Why a Host could not run `sideby` by name, or null when it can: something the Host runs on its own (the status line
 * tap, the handoff hook) needs sideby installed on PATH, not the npx cache, which can disappear. `why` completes
 * "sideby is not on PATH, and …".
 */
export async function sidebyBinProblem(env: Env, why: string): Promise<string | null> {
  const bin = await which('sideby', env)
  if (!bin) return `sideby is not on PATH, and ${why}; install it with \`npm i -g sideby\` and retry`
  const real = (await realpathOrNull(bin)) ?? bin
  if (bin.includes('/_npx/') || real.includes('/_npx/'))
    return `sideby on PATH comes from the npx cache (${bin}), which can disappear; install it with \`npm i -g sideby\` and retry`
  return null
}

/**
 * The Account's environment before its Secret File and Plugin hooks: `baseEnv` with the Hijack Variables cleared and
 * the Family's `selectVar` set for every Account but the Main Account.
 */
export function accountEnv(family: FamilyDef, account: Account, baseEnv: Env): Env {
  const env: Env = { ...baseEnv }
  for (const v of family.hijackVars) delete env[v]
  if (family.selectVar) {
    delete env[family.selectVar]
    if (!account.isMain) env[family.selectVar] = account.dir
  }
  // WHY: apply extra per-Account isolation env (e.g. forced file credential storage, ADR-0090) after hijackVars.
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
  /** Config `accountTitle`: set the terminal title to `[<label>]` and keep the Host from replacing it. */
  title?: boolean
}

/**
 * The Host and its arguments for a Launch before any `launch.before` hook: Family defaults, the title arguments, the
 * Account's config arguments, then the user's. Pure: reads no file and runs no Plugin, so a preview can show it.
 */
export function launchCommand(opts: LaunchCommandOptions): { bin: string; args: string[]; notice?: string } {
  const { account, family } = opts
  // WHY: Families without `selectVar` isolate non-main Accounts via Host flags (ADR-0090) across login, run, and probe.
  const select = account.isMain ? [] : (family.selectArgs?.(account) ?? [])
  if (opts.command === 'login') {
    // Family arguments still apply: Codex must store a non-main login in the Account's own file.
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

/** Shared `accountTitle` setup for `prepareLaunch` and `resumeLaunch`: safe bracket title plus Host `keepTitle` args. */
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
/** The arguments of an AI Task's Launch, without the Family's permission bypasses (ADR-0031). */
function aiTaskArgs(family: FamilyDef, args: string[]): string[] {
  return family.aiTaskArgs ? family.aiTaskArgs(args) : args
}

/**
 * Builds the Host's environment and arguments (spec §3.5):
 * copy the current env, clear Hijack Variables, merge the Secret File, set the select variable,
 * then let `launch.before` hooks adjust or abort. Never touches the caller's environment.
 */
export async function prepareLaunch(
  opts: LaunchCommandOptions & {
    baseEnv: Env
    bus: HookBus
    /** What the Host may show as the Account (`SIDEBY_LABEL`): the short command, else the ref. */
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
  // Before the Secret File, so the Account's own proxy.env still decides; a value already in the environment stays.
  if (opts.apiBetasOff) advisorMod!.apiBetasEnv(env, family.id, account)
  if (needsSecret) Object.assign(env, await secretMod!.readSecretFile(account.secretFile!, opts.baseEnv))
  // The Secret File may not move the Account: its directory always wins.
  if (!account.isMain && family.selectVar) env[family.selectVar] = account.dir
  if (!account.isMain && family.selectEnv) Object.assign(env, family.selectEnv(account))
  // Which Account this is, for a status line, prompt or hook to show (spec §3.5); set for every Launch, so a value
  // inherited from another sideby Launch never leaks through.
  env.SIDEBY_ACCOUNT = account.ref
  env.SIDEBY_LABEL = opts.label || account.ref
  // ADR-0099: sideby decides this session's Egress, checked or not (off, an API Account, `--ignore-network`), so a
  // guard that does not start sessions leaves it alone. The pid is this process, the Host's parent: a Host started
  // inside the session inherits the variable but has another parent, and that guard checks it.
  env[egressMod.DECIDED_BY_ENV] = egressMod.decidedByMark(process.pid)
  // Before the Plugins' `launch.before`, so a Plugin sees it and may take it out again.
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
  // A `launch.before` hook cannot add a bypass back into an AI Task either.
  const finalArgs = opts.aiTask && opts.command === 'run' ? aiTaskArgs(family, args) : args
  // Control characters would end the escape sequence early; labels are shell-safe names, so this is a guard only.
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

/**
 * Runs the Host with the terminal attached and returns sideby's exit code (spec §3.5):
 * the Host's own code, 128 + signal number when a signal ended it, 1 when it could not start.
 * While the Host runs, sideby ignores SIGINT/SIGQUIT (the terminal delivers them to the whole foreground
 * process group, so the Host receives them directly) and forwards SIGTERM/SIGHUP once. SIGTSTP keeps its
 * default action so Ctrl-Z suspends sideby together with the Host and `fg` resumes both.
 */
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

/**
 * `runHost` with the child process exposed, so the Auto Handoff (spec §3.17) can end the Host and start the next
 * Account in the same terminal. Same signal handling, exit codes and title as `runHost`.
 */
export function spawnHost(
  p: HostLaunch,
  /** Reads the Host's stdout while it passes through unchanged (ADR-0157); without it the Host writes to ours itself. */
  onOutput?: (chunk: Buffer) => void,
): { child: ChildProcess; exited: Promise<number> } {
  // OSC 0 sets the terminal's tab and window title; only on a terminal, never into a pipe.
  if (p.title && process.stdout.isTTY) {
    const cleanHandoff = p.handoffTitle ? stripControlChars(p.handoffTitle).trim() : ''
    const initial =
      cleanHandoff && p.title.startsWith('[') && p.title.endsWith(']')
        ? `[${p.title.slice(1, -1)} · ${cleanHandoff}]`
        : p.title
    process.stdout.write(`\x1b]0;${initial}\x07`)
  }
  // The handlers go in before the Host exists: once spawn() returns, the Host may already be running and a signal
  // can arrive before the next line, and with the default action it would end sideby instead of reaching the Host.
  // A handler only runs from the event loop, so `child` is always set by then.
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
    // Loaded only here, so a Launch without the title pays nothing for it.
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

/** `args` with `extra` before the first `--`, so a user's own `--` cannot turn sideby's options into prompt text. */
export function beforeDashes(args: readonly string[], extra: readonly string[]): string[] {
  const at = args.indexOf('--')
  return at === -1 ? [...args, ...extra] : [...args.slice(0, at), ...extra, ...args.slice(at)]
}
