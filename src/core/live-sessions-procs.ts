// The running processes Live Sessions are checked against (spec §3.32). Every program sideby runs here (`ps`,
// `lsof`) goes through LiveSessionDeps, so tests replace it and never look at the machine's real processes.
import { spawn } from 'node:child_process'
import { open, readdir, readFile, readlink } from 'node:fs/promises'
import { basename, isAbsolute, relative, resolve } from 'node:path'
import type { Env } from '../types.ts'
import { which } from './launch.ts'
import type { OrcaAgentListRunner } from './orca-chat.ts'

export interface ProcessInfo {
  pid: number
  ppid: number
  /** When the process started, epoch milliseconds (whole seconds, as `ps` gives it). */
  startMs: number
  /** The command line as `ps` shows it. */
  command: string
}

export interface LiveSessionDeps {
  /** Every process of the current user, or throws when `ps` cannot run. */
  processes(signal?: AbortSignal): Promise<ProcessInfo[]>
  /**
   * The value of one environment variable of a running process (never any other variable); undefined when the
   * process does not set it. Throws when the process's environment cannot be read, so a caller never takes "could
   * not read" for "not set".
   */
  envVar(pid: number, name: string, signal?: AbortSignal): Promise<string | undefined>
  /** Paths of the files a process holds open (`lsof`); empty when they cannot be read. */
  openFiles(pid: number, signal?: AbortSignal): Promise<string[]>
  /**
   * The exact arguments of a process (after the program), where the system gives them word by word (Linux
   * `/proc/<pid>/cmdline`); undefined where only the flattened `ps` line exists (macOS).
   */
  argv?(pid: number, signal?: AbortSignal): Promise<string[] | undefined>
  /** Optional runner for `orca agent list --json` in tests (ADR-0088). */
  orcaAgents?: OrcaAgentListRunner
}

/**
 * Runs a program and returns its stdout. It always settles: on a non-zero exit, on `signal`, or after `timeoutMs`
 * (it rejects at once, sends SIGTERM, and SIGKILL after `graceMs` for a program that ignores SIGTERM).
 */
export function runProgram(
  bin: string,
  args: string[],
  env: Env,
  signal?: AbortSignal,
  o: { timeoutMs?: number; graceMs?: number; maxBytes?: number } = {},
): Promise<string> {
  const timeoutMs = o.timeoutMs ?? 5_000
  const graceMs = o.graceMs ?? 1_000
  const maxBytes = o.maxBytes ?? 32 * 1024 * 1024
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error(`${basename(bin)} was stopped`))
    const child = spawn(bin, args, { env: env as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'ignore'] })
    const chunks: Buffer[] = []
    let size = 0
    let settled = false
    const end = (err: Error | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      if (err) {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGTERM')
          setTimeout(() => {
            if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
          }, graceMs).unref()
        }
        reject(err)
      } else resolve(Buffer.concat(chunks).toString('utf8'))
    }
    const onAbort = () => end(new Error(`${basename(bin)} was stopped`))
    const timer = setTimeout(
      () => end(new Error(`${basename(bin)} did not answer within ${timeoutMs / 1000} s`)),
      timeoutMs,
    )
    signal?.addEventListener('abort', onAbort, { once: true })
    child.stdout.on('data', (d: Buffer) => {
      size += d.length
      if (size > maxBytes) end(new Error(`${basename(bin)} printed more than sideby reads`))
      else chunks.push(d)
    })
    child.once('error', (err) => end(err))
    child.once('close', (code, sig) =>
      end(code === 0 ? null : new Error(`${basename(bin)} exited with ${sig ?? code}`)),
    )
  })
}

const run = (bin: string, args: string[], env: Env, signal?: AbortSignal): Promise<string> =>
  runProgram(bin, args, env, signal)

const MONTH_INDEX: Readonly<Record<string, number>> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
}
const LSTART_RE = /^\s*\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})\s+(\d{4})\s*$/
const PS_LINE_RE =
  /^\s*(\d+)\s+(\d+)\s+\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})\s+(\d{4})\s+(.*)$/

/** `Tue Oct 20 02:14:43 2026` read as UTC (`ps -o lstart` under `TZ=UTC`, Claude Code's `procStart`); NaN otherwise. */
export function parseLstart(s: string): number {
  const m = LSTART_RE.exec(s)
  if (!m) return Number.NaN
  const month = MONTH_INDEX[m[1]!]
  if (month === undefined) return Number.NaN
  return Date.UTC(Number(m[6]), month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]))
}

/** Parses `ps -Ao pid=,ppid=,lstart=,command=` output; lines it cannot read are skipped. */
export function parsePs(out: string): ProcessInfo[] {
  const procs: ProcessInfo[] = []
  for (const line of out.split('\n')) {
    const m = PS_LINE_RE.exec(line)
    if (!m) continue
    const month = MONTH_INDEX[m[3]!]
    if (month === undefined) continue
    const startMs = Date.UTC(Number(m[8]), month, Number(m[4]), Number(m[5]), Number(m[6]), Number(m[7]))
    procs.push({ pid: Number(m[1]), ppid: Number(m[2]), startMs, command: m[9]!.trim() })
  }
  return procs
}

const ENV_NAME = /\s[A-Za-z_][A-Za-z0-9_]*=/g

/**
 * One environment variable of a process on macOS, from two `ps` outputs of it: `argvOut` (`ps -ww -o command=`, the
 * arguments only) and `ewwOut` (`ps eww -o command=`, the same arguments followed by the environment). Only what
 * follows the exact arguments is read, so an argument such as `CODEX_HOME=/x` is never taken for the environment.
 * A value runs to the next ` NAME=`, so a path with spaces stays whole. Throws when the environment cannot be read:
 * the outputs do not match (the process changed, or one was cut off) or no environment is shown.
 */
export function envFromPs(argvOut: string, ewwOut: string, name: string): string | undefined {
  const argv = argvOut.replace(/\n+$/, '')
  const eww = ewwOut.replace(/\n+$/, '')
  if (!argv || !eww.startsWith(argv)) throw new Error('the environment of this process cannot be read')
  const env = eww.slice(argv.length)
  if (!/^\s/.test(env) || !/\sPATH=/.test(env))
    throw new Error('the environment of this process cannot be read')
  const key = ` ${name}=`
  const at = env.indexOf(key)
  if (at < 0) return undefined
  const from = at + key.length
  ENV_NAME.lastIndex = from
  const next = ENV_NAME.exec(env)
  return env.slice(from, next ? next.index : undefined)
}

/** WHY: parses `ps -o pid=,command=` lines by PID so batched `ps` replaces per-PID spawns. */
export function parsePsByPid(out: string): Map<number, string> {
  const byPid = new Map<number, string>()
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line)
    if (!m) continue
    byPid.set(Number(m[1]), m[2]!)
  }
  return byPid
}

/** WHY: parses `lsof -n -P -Fpn` output by PID so one batched `lsof` replaces per-PID spawns. */
export function parseLsofByPid(out: string): Map<number, string[]> {
  const byPid = new Map<number, string[]>()
  let current: string[] | undefined
  for (const line of out.split('\n')) {
    if (line.startsWith('p')) {
      const pid = Number(line.slice(1))
      if (Number.isInteger(pid) && pid > 0) {
        current = byPid.get(pid)
        if (!current) {
          current = []
          byPid.set(pid, current)
        }
      } else {
        current = undefined
      }
      continue
    }
    if (current && line.startsWith('n/')) current.push(line.slice(1))
  }
  return byPid
}

const BATCH_PID_LIMIT = 64
const DARWIN_SINGLE_PID_LIMIT = 32
const OPEN_BATCH_WINDOW_MS = 2

/** WHY: reads open file paths directly from `/proc/<pid>/fd` on Linux to avoid spawning `lsof`. */
async function linuxOpenFiles(pid: number): Promise<string[] | null> {
  let names: string[]
  try {
    names = await readdir(`/proc/${pid}/fd`)
  } catch {
    return null
  }
  const targets = await Promise.all(names.map((name) => readlink(`/proc/${pid}/fd/${name}`).catch(() => '')))
  return targets.filter((t) => t.startsWith('/'))
}

/** The real `ps` and `lsof`, found on `env.PATH`. */
export function systemDeps(env: Env): LiveSessionDeps {
  const bins = new Map<string, Promise<string>>()
  const tool = (name: string): Promise<string> => {
    let p = bins.get(name)
    if (!p) {
      p = which(name, env).then((bin) => {
        if (!bin) throw new Error(`\`${name}\` is not on PATH`)
        return bin
      })
      bins.set(name, p)
    }
    return p
  }

  type EnvReq = {
    name: string
    resolve: (v: string | undefined) => void
    reject: (err: Error) => void
  }
  const envBatches = new Map<AbortSignal | undefined, Map<number, EnvReq[]>>()
  const openBatches = new Map<AbortSignal | undefined, Map<number, ((files: string[]) => void)[]>>()

  const resolvePidEnv = (argvOut: string, ewwOut: string, reqs: EnvReq[]): boolean => {
    const values: (string | undefined)[] = []
    try {
      for (const req of reqs) values.push(envFromPs(argvOut, ewwOut, req.name))
    } catch {
      return false
    }
    for (let i = 0; i < reqs.length; i++) reqs[i]!.resolve(values[i])
    return true
  }

  const readSinglePidEnv = async (
    ps: string,
    pid: number,
    reqs: EnvReq[],
    signal?: AbortSignal,
  ): Promise<void> => {
    try {
      const [argvOut, ewwOut] = await Promise.all([
        run(ps, ['-ww', '-o', 'command=', '-p', String(pid)], env, signal),
        run(ps, ['eww', '-o', 'command=', '-p', String(pid)], env, signal),
      ])
      for (const req of reqs) req.resolve(envFromPs(argvOut, ewwOut, req.name))
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err))
      for (const req of reqs) req.reject(e)
    }
  }

  const flushEnvBatch = async (
    signal: AbortSignal | undefined,
    batch: Map<number, EnvReq[]>,
  ): Promise<void> => {
    if (process.platform === 'linux') {
      await Promise.all(
        [...batch].map(async ([pid, reqs]) => {
          try {
            const raw = await readFile(`/proc/${pid}/environ`, 'utf8')
            const parts = raw.split('\0')
            for (const req of reqs) {
              const hit = parts.find((kv) => kv.startsWith(`${req.name}=`))
              req.resolve(hit?.slice(req.name.length + 1))
            }
          } catch (err) {
            const e = new Error(
              `the environment of process ${pid} cannot be read (${(err as NodeJS.ErrnoException).code})`,
            )
            for (const req of reqs) req.reject(e)
          }
        }),
      )
      return
    }
    let ps: string
    try {
      ps = await tool('ps')
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err))
      for (const reqs of batch.values()) for (const req of reqs) req.reject(e)
      return
    }
    const entries = [...batch]
    if (entries.length === 1) {
      const [pid, reqs] = entries[0]!
      await readSinglePidEnv(ps, pid, reqs, signal)
      return
    }
    // WHY: macOS `ps -p <single>` uses O(1) KERN_PROC_PID (~2ms), whereas multi-PID `-p p1,p2` falls back to
    // KERN_PROC_ALL (~50ms wall / ~140ms kernel CPU); per-PID reads still coalesce multiple vars for the same PID.
    if (process.platform === 'darwin' && entries.length <= DARWIN_SINGLE_PID_LIMIT) {
      await mapLimit(entries, 8, ([pid, reqs]) => readSinglePidEnv(ps, pid, reqs, signal))
      return
    }
    // WHY: coalesce concurrent macOS env reads into 2 batched `ps` calls per chunk, falling back per-PID only when
    // a row is missing or fails validation (e.g. process exited mid-batch or embedded newlines in argv).
    for (let i = 0; i < entries.length; i += BATCH_PID_LIMIT) {
      const chunk = entries.slice(i, i + BATCH_PID_LIMIT)
      const pidArg = chunk.map(([pid]) => pid).join(',')
      let argvMap: Map<number, string> | undefined
      let ewwMap: Map<number, string> | undefined
      let batchErr: Error | undefined
      try {
        ;[argvMap, ewwMap] = await Promise.all([
          run(ps, ['-ww', '-o', 'pid=,command=', '-p', pidArg], env, signal).then(parsePsByPid),
          run(ps, ['eww', '-o', 'pid=,command=', '-p', pidArg], env, signal).then(parsePsByPid),
        ])
      } catch (err) {
        batchErr = err instanceof Error ? err : new Error(String(err))
      }
      if (batchErr && (signal?.aborted || /did not answer within/.test(batchErr.message))) {
        for (const [, reqs] of chunk) for (const req of reqs) req.reject(batchErr)
        continue
      }
      const fallback: [number, EnvReq[]][] = []
      for (const [pid, reqs] of chunk) {
        const argvOut = argvMap?.get(pid)
        const ewwOut = ewwMap?.get(pid)
        if (argvOut !== undefined && ewwOut !== undefined && resolvePidEnv(argvOut, ewwOut, reqs)) continue
        fallback.push([pid, reqs])
      }
      if (fallback.length) {
        await mapLimit(fallback, 4, ([pid, reqs]) => readSinglePidEnv(ps, pid, reqs, signal))
      }
    }
  }

  const flushOpenBatch = async (
    signal: AbortSignal | undefined,
    batch: Map<number, ((files: string[]) => void)[]>,
  ): Promise<void> => {
    if (signal?.aborted) {
      for (const resolvers of batch.values()) for (const r of resolvers) r([])
      return
    }
    let entries = [...batch]
    if (process.platform === 'linux') {
      const fallback: [number, ((files: string[]) => void)[]][] = []
      await mapLimit(entries, 16, async (entry) => {
        const [pid, resolvers] = entry
        const files = await linuxOpenFiles(pid)
        if (files !== null) {
          for (const r of resolvers) r(files)
        } else {
          fallback.push(entry)
        }
      })
      if (!fallback.length) return
      entries = fallback
    }
    let lsof: string
    try {
      lsof = await tool('lsof')
    } catch {
      for (const [, resolvers] of entries) for (const r of resolvers) r([])
      return
    }
    if (entries.length === 1) {
      const [pid, resolvers] = entries[0]!
      let files: string[] = []
      try {
        const out = await run(lsof, ['-n', '-P', '-Fn', '-p', String(pid)], env, signal)
        files = out
          .split('\n')
          .filter((l) => l.startsWith('n/'))
          .map((l) => l.slice(1))
      } catch {
        files = []
      }
      for (const r of resolvers) r(files)
      return
    }
    // WHY: one `lsof -n -P -Fpn -p p1,p2,...` per chunk replaces N individual spawns during Live Session scans.
    for (let i = 0; i < entries.length; i += BATCH_PID_LIMIT) {
      const chunk = entries.slice(i, i + BATCH_PID_LIMIT)
      const pidArg = chunk.map(([pid]) => pid).join(',')
      let byPid: Map<number, string[]>
      try {
        const out = await run(lsof, ['-n', '-P', '-Fpn', '-p', pidArg], env, signal)
        byPid = parseLsofByPid(out)
      } catch {
        byPid = new Map()
      }
      for (const [pid, resolvers] of chunk) {
        const files = byPid.get(pid) ?? []
        for (const r of resolvers) r(files)
      }
    }
  }

  return {
    async processes(signal) {
      // Only this user's processes; UTC and the C locale make `lstart` one fixed format to read.
      const uid = process.getuid?.()
      const who = uid === undefined ? ['-A'] : ['-U', String(uid)]
      const out = await run(
        await tool('ps'),
        [...who, '-o', 'pid=,ppid=,lstart=,command='],
        { ...env, TZ: 'UTC', LC_ALL: 'C' },
        signal,
      )
      return parsePs(out)
    },
    envVar(pid, name, signal) {
      return new Promise((resolve, reject) => {
        let batch = envBatches.get(signal)
        if (!batch) {
          batch = new Map()
          envBatches.set(signal, batch)
          queueMicrotask(() => {
            const current = envBatches.get(signal)
            if (current === batch) envBatches.delete(signal)
            void flushEnvBatch(signal, batch!)
          })
        }
        let reqs = batch.get(pid)
        if (!reqs) {
          reqs = []
          batch.set(pid, reqs)
        }
        reqs.push({ name, resolve, reject })
      })
    },
    async argv(pid) {
      if (process.platform !== 'linux') return undefined
      try {
        const raw = await readFile(`/proc/${pid}/cmdline`, 'utf8')
        const words = raw.split('\0')
        if (words.at(-1) === '') words.pop()
        const prog = basename(words[0] ?? '')
        return /^(node|bun|deno)$/.test(prog) ? words.slice(2) : words.slice(1)
      } catch {
        return undefined
      }
    },
    openFiles(pid, signal) {
      return new Promise((resolve) => {
        if (signal?.aborted) {
          resolve([])
          return
        }
        let batch = openBatches.get(signal)
        if (!batch) {
          batch = new Map()
          openBatches.set(signal, batch)
          const runBatch = () => {
            const current = openBatches.get(signal)
            if (current === batch) openBatches.delete(signal)
            void flushOpenBatch(signal, batch!)
          }
          if (process.platform === 'linux') {
            queueMicrotask(runBatch)
          } else {
            // WHY: a 2ms coalesce window merges concurrent macOS `openFiles` across families/accounts into one ~50ms `lsof`.
            const onAbort = () => {
              clearTimeout(t)
              runBatch()
            }
            const t = setTimeout(() => {
              signal?.removeEventListener('abort', onAbort)
              runBatch()
            }, OPEN_BATCH_WINDOW_MS)
            signal?.addEventListener('abort', onAbort, { once: true })
          }
        }
        let resolvers = batch.get(pid)
        if (!resolvers) {
          resolvers = []
          batch.set(pid, resolvers)
        }
        resolvers.push(resolve)
      })
    },
  }
}

/** What a Family's reader sees of the processes: one `ps` per listing, the rest asked per process. */
export interface ProcessView {
  list(): Promise<ProcessInfo[]>
  get(pid: number): Promise<ProcessInfo | undefined>
  envVar(pid: number, name: string): Promise<string | undefined>
  openFiles(pid: number): Promise<string[]>
  /** See `LiveSessionDeps.argv`. */
  argv(pid: number): Promise<string[] | undefined>
}

export function processView(deps: LiveSessionDeps, signal?: AbortSignal): ProcessView {
  let listed: Promise<ProcessInfo[]> | undefined
  let byPid: Promise<Map<number, ProcessInfo>> | undefined
  const list = () => {
    listed ??= deps.processes(signal)
    return listed
  }
  const index = () => {
    byPid ??= list().then((procs) => {
      const m = new Map<number, ProcessInfo>()
      for (const p of procs) m.set(p.pid, p)
      return m
    })
    return byPid
  }
  const files = new Map<number, Promise<string[]>>()
  const envs = new Map<string, Promise<string | undefined>>()
  return {
    list,
    async get(pid) {
      return (await index()).get(pid)
    },
    envVar(pid, name) {
      const key = `${pid}\0${name}`
      let v = envs.get(key)
      if (!v) {
        v = deps.envVar(pid, name, signal)
        envs.set(key, v)
      }
      return v
    },
    argv: async (pid) => (deps.argv ? deps.argv(pid, signal).catch(() => undefined) : undefined),
    openFiles(pid) {
      let f = files.get(pid)
      if (!f) {
        f = deps.openFiles(pid, signal)
        files.set(pid, f)
      }
      return f
    },
  }
}

/** Whether a start time a Host recorded is this process's: within 2 s, as `ps` rounds to the second. */
export const sameStart = (proc: ProcessInfo, recordedMs: number): boolean =>
  Math.abs(proc.startMs - recordedMs) <= 2000

const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12 || c === 11
const stripJsExt = (s: string): string => {
  if (s.endsWith('.js')) return s.slice(0, -3)
  if (s.endsWith('.mjs') || s.endsWith('.cjs')) return s.slice(0, -4)
  return s
}

/**
 * Whether a command line runs the Host `bin`: its program is named `bin`, or it is `node` (or another
 * interpreter) running a script named `bin` or `bin.js`.
 */
export function runsHost(command: string, bin: string): boolean {
  const len = command.length
  let i = 0
  while (i < len && !isSpace(command.charCodeAt(i))) i++
  const prog = i === 0 ? '' : stripJsExt(basename(command.slice(0, i)))
  if (prog === bin) return true
  if (prog !== 'node' && prog !== 'bun' && prog !== 'deno') return false
  while (i < len && isSpace(command.charCodeAt(i))) i++
  if (i >= len) return false
  const start = i
  while (i < len && !isSpace(command.charCodeAt(i))) i++
  return stripJsExt(basename(command.slice(start, i))) === bin
}

const hostProcIndex = new WeakMap<ProcessView, Map<string, Promise<ProcessInfo[]>>>()

/** WHY: indexes `runsHost` matches once per `(ProcessView, bin)` so multi-account families do not rescan all processes per account. */
export function hostProcesses(procs: ProcessView, bin: string): Promise<ProcessInfo[]> {
  let byBin = hostProcIndex.get(procs)
  if (!byBin) {
    byBin = new Map()
    hostProcIndex.set(procs, byBin)
  }
  let p = byBin.get(bin)
  if (!p) {
    p = procs.list().then((list) => list.filter((proc) => runsHost(proc.command, bin)))
    byBin.set(bin, p)
  }
  return p
}

/** The arguments of a command line after the Host program (and after the script, when an interpreter runs it). */
export function hostArgs(command: string): string[] {
  const words = command.split(/\s+/).filter(Boolean)
  const prog = basename(words[0] ?? '')
  return /^(node|bun|deno)$/.test(prog) ? words.slice(2) : words.slice(1)
}

/**
 * The Host processes of one Account: those running `bin` (and not left out by `skip`) whose variable `envName`
 * `belongs` to it. The variable is asked for all of them at once. A process whose environment cannot be read is left
 * out and named in `problems`, never taken as one without the variable (which would be the Main Account's).
 */
export async function accountProcesses(
  procs: ProcessView,
  o: {
    bin: string
    envName: string
    belongs(value: string | undefined): boolean
    /** `argv` holds the exact arguments where the system gives them, else the flattened `ps` words. */
    skip?(argv: string[], exact: boolean): boolean
  },
  problems: string[],
): Promise<number[]> {
  const candidates = await hostProcesses(procs, o.bin)
  if (!candidates.length) return []
  const owned = await Promise.all(
    candidates.map(async (p) => {
      if (o.skip) {
        const exact = await procs.argv(p.pid)
        if (o.skip(exact ?? hostArgs(p.command), exact !== undefined)) return null
      }
      try {
        return o.belongs(await procs.envVar(p.pid, o.envName)) ? p.pid : null
      } catch (err) {
        problems.push(
          `could not tell which account ${o.bin} process ${p.pid} runs as (${(err as Error).message}), so its session is left out; run the command again, or check that the process is yours`,
        )
        return null
      }
    }),
  )
  return owned.filter((pid): pid is number => pid !== null)
}

/** Runs `fn` over `items` with at most `limit` at a time, keeping their order. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i]!)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

/** The first `max` bytes of a file as text, for reading a header line without loading a large record. */
export async function readHead(path: string, max = 64 * 1024): Promise<string> {
  return (await readHeadWithStat(path, max)).head
}

/** WHY: reads a header slice and fstats the already-open file handle to avoid a second path lookup. */
export async function readHeadWithStat(
  path: string,
  max = 64 * 1024,
): Promise<{ head: string; mtimeMs: number }> {
  const fh = await open(path, 'r')
  try {
    const buf = Buffer.allocUnsafe(max)
    const [{ bytesRead }, st] = await Promise.all([fh.read(buf, 0, max, 0), fh.stat()])
    return { head: buf.subarray(0, bytesRead).toString('utf8'), mtimeMs: st.mtimeMs }
  } finally {
    await fh.close()
  }
}

function regexHeaderField(line: string, key: string): string | undefined {
  const m = new RegExp(`"${key}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(line)
  if (!m) return undefined
  try {
    return JSON.parse(m[1]!) as string
  } catch {
    return undefined
  }
}

/** WHY: parses a JSON header line once for multiple keys instead of calling JSON.parse per field. */
export function headerFields<K extends string>(head: string, keys: readonly K[]): Partial<Record<K, string>> {
  const nl = head.indexOf('\n')
  const line = nl < 0 ? head : head.slice(0, nl)
  const out: Partial<Record<K, string>> = {}
  try {
    const obj = JSON.parse(line) as Record<string, unknown>
    const payload = (obj.payload ?? obj) as Record<string, unknown>
    for (const key of keys) {
      const v = payload[key] ?? obj[key]
      if (typeof v === 'string') out[key] = v
    }
    return out
  } catch {
    for (const key of keys) {
      const v = regexHeaderField(line, key)
      if (v !== undefined) out[key] = v
    }
    return out
  }
}

/** A string field of a JSON header line, also when the line is cut off before it ends. */
export function headerField(head: string, key: string): string | undefined {
  return headerFields(head, [key])[key]
}

/** Whether `path` lies inside the directory `dir` (not merely next to it, as `dir-backup/` would). */
export function isInside(dir: string, path: string): boolean {
  const rel = relative(resolve(dir), resolve(path))
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

export const isoOf = (ms: number | undefined): string | undefined =>
  ms !== undefined && Number.isFinite(ms) ? new Date(ms).toISOString() : undefined
