// "Go to its Orca tab" on the Sessions page (spec §3.32, ADR-0039). Orca sets `ORCA_TERMINAL_HANDLE` in every
// terminal it runs, and `orca terminal list --json` lists the handles of its live terminals: a Live Session whose Host
// process carries a listed handle runs in that tab. A handle that is not listed (Orca restarted, the tab closed) offers
// nothing. Tried with Orca 1.4.230 on macOS on 2026-10-20. Every Orca call goes through OrcaDeps, without a shell.
// What the page gets back is one of three fixed sentences: never the command, the handle or anything Orca printed.
import { spawn } from 'node:child_process'
import { access, constants, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { UserError } from '../core/errors.ts'
import { which } from '../core/launch.ts'
import { systemDeps } from '../core/live-sessions-procs.ts'
import type { Env } from '../types.ts'

export const ORCA_HANDLE_VAR = 'ORCA_TERMINAL_HANDLE'
/** Where the Orca app keeps its CLI on macOS, for a user who never added `orca` to PATH. */
export const ORCA_APP_CLI = '/Applications/Orca.app/Contents/Resources/bin/orca'

export interface OrcaDeps {
  /**
   * Runs the Orca CLI with these arguments: its exit code and output. Throws only when Orca cannot be run or does not
   * finish in time.
   */
  run(args: string[]): Promise<{ exitCode: number; stdout: string }>
  /** The value of one environment variable of a running process. */
  envVar(pid: number, name: string): Promise<string | undefined>
}

/** The only texts a failed switch shows, so nothing of the command, the handle or Orca's output reaches the page. */
export const ORCA_MESSAGES = {
  notRunning: 'Orca is not running or did not answer. Open Orca and try again.',
  gone: 'That Orca tab no longer exists. Refresh the list and try again.',
  unconfirmed: 'Orca did not confirm the switch. Look in Orca, then try again.',
} as const
/** Orca error codes that mean the terminal is gone (Orca 1.4.230 answers `terminal_handle_stale`). */
const GONE_CODES = new Set(['terminal_handle_stale', 'terminal_not_found'])
const MAX_OUTPUT = 8 * 1024 * 1024

/**
 * Runs a program without a shell and always settles: after `timeoutMs` it gets SIGTERM, and SIGKILL `graceMs` later if
 * it is still there. Gives the exit code and stdout; stderr is dropped. Rejects when the program cannot start, does
 * not finish, or prints more than 8 MB.
 */
export function runBounded(
  file: string,
  args: string[],
  env: Env,
  opts: { timeoutMs?: number; graceMs?: number } = {},
): Promise<{ exitCode: number; stdout: string }> {
  const timeoutMs = opts.timeoutMs ?? 5000
  const graceMs = opts.graceMs ?? 1000
  return new Promise((resolve, reject) => {
    let settled = false
    let stdout = ''
    let failure: Error | undefined
    const child = spawn(file, args, { env: env as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'ignore'] })
    let killTimer: NodeJS.Timeout | undefined
    const stop = (why: Error) => {
      failure ??= why
      child.kill('SIGTERM')
      killTimer ??= setTimeout(() => child.kill('SIGKILL'), graceMs)
      // The last word: a child that survives even SIGKILL (or never reports its exit) still ends the call.
      setTimeout(() => finish(), graceMs + 500).unref()
    }
    const finish = (exitCode?: number | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(killTimer)
      if (failure || typeof exitCode !== 'number') reject(failure ?? new Error('the program did not finish'))
      else resolve({ exitCode, stdout })
    }
    const timer = setTimeout(() => stop(new Error('the program did not finish in time')), timeoutMs)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
      if (stdout.length > MAX_OUTPUT) stop(new Error('the program printed too much'))
    })
    child.on('error', (err) => {
      failure ??= err
      finish()
    })
    child.on('close', (code) => finish(code))
  })
}

// WHY: short-lived per-env caches inside systemOrca avoid repeated `which`, `orca terminal list` (~250ms) and
// per-PID `ps eww` spawns within one Orca context while isolating distinct environments (e.g. different HOME/ORCA_*).
const ORCA_BIN_TTL_MS = 60_000
const ORCA_BIN_MISSING_TTL_MS = 10_000
const ORCA_LIST_TTL_MS = 3_000
const ORCA_ENV_TTL_MS = 15_000
const ORCA_ENV_CACHE_MAX = 256

interface OrcaListEntry {
  at: number
  value?: { exitCode: number; stdout: string }
  inFlight?: Promise<{ exitCode: number; stdout: string }>
}

interface OrcaContextCache {
  sig: string
  bin?: { at: number; bin: string | null }
  procs: ReturnType<typeof systemDeps>
  listCache: Map<number, OrcaListEntry>
  envCache: Map<string, { at: number; value: string | undefined }>
}

const orcaContextCache = new WeakMap<Env, OrcaContextCache>()

function envSignature(env: Env): string {
  const keys = Object.keys(env).sort()
  let out = ''
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!
    const v = env[k]
    if (v !== undefined) out += `${k}=${v}\0`
  }
  return out
}

function contextFor(env: Env): OrcaContextCache {
  const sig = envSignature(env)
  const hit = orcaContextCache.get(env)
  if (hit && hit.sig === sig) return hit
  const next: OrcaContextCache = {
    sig,
    procs: systemDeps(env),
    listCache: new Map(),
    envCache: new Map(),
  }
  orcaContextCache.set(env, next)
  return next
}

function isTerminalListArgs(args: readonly string[]): boolean {
  return (
    args.length === 5 &&
    args[0] === 'terminal' &&
    args[1] === 'list' &&
    args[2] === '--json' &&
    args[3] === '--limit' &&
    args[4] === '1000'
  )
}

/** The real Orca CLI (`orca` on PATH, else the macOS app's copy) and the real process environment reader. */
export function systemOrca(env: Env, opts: { timeoutMs?: number } = {}): OrcaDeps {
  const timeoutKey = opts.timeoutMs ?? 5000
  const bin = async (ctx: OrcaContextCache): Promise<string> => {
    const now = Date.now()
    const hit = ctx.bin
    if (hit && now - hit.at < (hit.bin ? ORCA_BIN_TTL_MS : ORCA_BIN_MISSING_TTL_MS)) {
      if (hit.bin) return hit.bin
      throw new Error('Orca is not installed')
    }
    const onPath = await which('orca', env)
    if (onPath) {
      ctx.bin = { at: now, bin: onPath }
      return onPath
    }
    if (process.platform === 'darwin') {
      try {
        await access(ORCA_APP_CLI, constants.X_OK)
        ctx.bin = { at: now, bin: ORCA_APP_CLI }
        return ORCA_APP_CLI
      } catch {}
    }
    if (process.platform === 'linux' && env.HOME) {
      const wslCli = join(env.HOME, '.orca', 'cli', 'bin', 'orca')
      try {
        if ((await stat(wslCli)).isFile()) {
          await access(wslCli, constants.X_OK)
          ctx.bin = { at: now, bin: wslCli }
          return wslCli
        }
      } catch {}
    }
    ctx.bin = { at: now, bin: null }
    throw new Error('Orca is not installed')
  }
  return {
    run: async (args) => {
      const ctx = contextFor(env)
      if (isTerminalListArgs(args)) {
        const now = Date.now()
        const entry = ctx.listCache.get(timeoutKey)
        if (entry?.value && now - entry.at < ORCA_LIST_TTL_MS) return entry.value
        if (entry?.inFlight) return entry.inFlight
        const pending = (async () => {
          try {
            // WHY: resolve bin() inside try so a missing binary clears inFlight instead of poisoning subsequent calls.
            const resolved = await bin(ctx)
            const answer = await runBounded(resolved, args, env, opts)
            ctx.listCache.set(timeoutKey, { at: Date.now(), value: answer })
            return answer
          } catch (err) {
            if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') ctx.bin = undefined
            ctx.listCache.delete(timeoutKey)
            throw err
          }
        })()
        ctx.listCache.set(timeoutKey, { at: now, inFlight: pending })
        return pending
      }
      // WHY: a read changes no terminal, so it does not make the next list start Orca again.
      if (args[1] !== 'read' && args[1] !== 'list') ctx.listCache.clear()
      const resolved = await bin(ctx)
      try {
        return await runBounded(resolved, args, env, opts)
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') ctx.bin = undefined
        throw err
      }
    },
    envVar: async (pid, name) => {
      const ctx = contextFor(env)
      if (name === ORCA_HANDLE_VAR) {
        const key = `${pid}\0${name}`
        const hit = ctx.envCache.get(key)
        if (hit && Date.now() - hit.at < ORCA_ENV_TTL_MS) return hit.value
        const value = await ctx.procs.envVar(pid, name)
        if (ctx.envCache.size >= ORCA_ENV_CACHE_MAX) ctx.envCache.delete(ctx.envCache.keys().next().value!)
        ctx.envCache.set(key, { at: Date.now(), value })
        return value
      }
      return ctx.procs.envVar(pid, name)
    },
  }
}

/** Orca's JSON answer when it is an object that says `ok: true` and the CLI exited 0; else undefined. */
function confirmed(answer: { exitCode: number; stdout: string }): Record<string, unknown> | undefined {
  try {
    const out: unknown = JSON.parse(answer.stdout)
    if (answer.exitCode !== 0 || !out || typeof out !== 'object' || Array.isArray(out)) return undefined
    return (out as { ok?: unknown }).ok === true ? (out as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** The handles of the terminals Orca runs now; empty when Orca is missing, not running or answers something else. */
export async function orcaHandles(deps: OrcaDeps): Promise<Set<string>> {
  try {
    const out = confirmed(await deps.run(['terminal', 'list', '--json', '--limit', '1000']))
    const terminals = (out?.result as { terminals?: unknown } | undefined)?.terminals
    if (!Array.isArray(terminals)) return new Set()
    return new Set(
      terminals
        .filter(
          (t): t is { handle: string } =>
            !!t && typeof t.handle === 'string' && t.handle !== '' && t.connected !== false,
        )
        .map((t) => t.handle),
    )
  } catch {
    return new Set()
  }
}

/**
 * The Orca terminal of each Session that runs in one, by Session id. Asks Orca only when some Session has a process
 * id; a Session whose process has no listed handle is left out, and so is an Orca Chat, whose process can carry the
 * handle of a terminal it does not run in (ADR-0130).
 */
export async function orcaTabs(
  deps: OrcaDeps,
  sessions: readonly { sessionId: string; pid?: number; orcaSessionId?: string }[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const withPid = sessions.filter((s) => typeof s.pid === 'number' && s.pid > 0 && !s.orcaSessionId)
  if (!withPid.length) return out
  const live = await orcaHandles(deps)
  if (!live.size) return out
  // WHY: shared-process Hosts (e.g. agy acp) report multiple sessions on one PID; query each unique PID once.
  const uniquePids = [...new Set(withPid.map((s) => s.pid!))]
  const handleByPid = new Map<number, string | undefined>()
  await Promise.all(
    uniquePids.map(async (pid) => {
      const handle = await deps.envVar(pid, ORCA_HANDLE_VAR).catch(() => undefined)
      handleByPid.set(pid, handle)
    }),
  )
  for (const s of withPid) {
    const handle = handleByPid.get(s.pid!)
    if (handle && live.has(handle)) out.set(s.sessionId, handle)
  }
  return out
}

/** Brings one Orca terminal tab to the front; a refusal throws one of ORCA_MESSAGES and nothing else. */
export async function switchOrcaTab(deps: OrcaDeps, handle: string): Promise<void> {
  let answer: { exitCode: number; stdout: string }
  try {
    answer = await deps.run(['terminal', 'switch', '--terminal', handle, '--json'])
  } catch {
    throw new UserError(ORCA_MESSAGES.notRunning, { code: 'orca-refused' })
  }
  const said = confirmed(answer)
  if (said) {
    // WHY: Orca answers `navigated: false` when no window showed the tab (Orca 1.4.323).
    const { focus } = (said.result ?? {}) as { focus?: { navigated?: unknown } }
    if (focus?.navigated === false) throw new UserError(ORCA_MESSAGES.unconfirmed, { code: 'orca-refused' })
    return
  }
  let code: unknown
  try {
    code = (JSON.parse(answer.stdout) as { error?: { code?: unknown } } | null)?.error?.code
  } catch {}
  throw new UserError(
    typeof code === 'string' && GONE_CODES.has(code) ? ORCA_MESSAGES.gone : ORCA_MESSAGES.unconfirmed,
    { code: 'orca-refused' },
  )
}
