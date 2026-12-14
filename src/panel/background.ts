// `sideby ui --background` and `--stop`: one detached Panel per state directory, found again through a pid file.
// The detached process runs `sideby ui --serve-detached`; that flag is internal. `--stop` signals a pid only when
// the process, its start time and the Panel answering on the recorded port all match the pid file.
import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { takeFileLock } from '../core/lock.ts'
import { loginShellPath } from '../core/login-path.ts'
import type { Paths } from '../core/paths.ts'
import { buildId } from '../core/version.ts'
import type { Env } from '../types.ts'
import {
  DEFAULT_PANEL_PORT,
  isSidebyPanel,
  type PanelServer,
  panelIdentity,
  panelOwner,
  startPanelServer,
} from './server.ts'

export const DETACHED_FLAG = 'serve-detached'
const START_TIMEOUT_MS = 20_000
const LOCK_STALE_MS = 30_000
const LOCK_BEAT_MS = 5000
const STOP_TIMEOUT_MS = 5000
const LOG_MAX_BYTES = 1_000_000

export interface PanelPidFile {
  pid: number
  port: number
  url: string
  startedAt: string
  /** Random id the Panel also returns on `/api/health`. */
  instance: string
  /** When the process started (`processStartTime`), when it could be read; a reused pid has another. */
  processStart?: string
}

export const pidFilePath = (p: Paths) => join(p.stateDir, 'panel.json')
export const logFilePath = (p: Paths) => join(p.stateDir, 'panel.log')
const lockPath = (p: Paths) => join(p.stateDir, 'panel.lock')

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function readPidFile(p: Paths): Promise<PanelPidFile | undefined> {
  try {
    const d = JSON.parse(await readFile(pidFilePath(p), 'utf8')) as Partial<PanelPidFile>
    if (Number.isInteger(d.pid) && Number.isInteger(d.port) && typeof d.url === 'string')
      return { ...d, instance: typeof d.instance === 'string' ? d.instance : '' } as PanelPidFile
  } catch {}
  return undefined
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Output of `ps -o <field>= -p <pid>`, or undefined when the process is gone or `ps` is unavailable. */
function psField(pid: number, field: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      'ps',
      ['-ww', '-o', `${field}=`, '-p', String(pid)],
      { timeout: 3000, env: { ...process.env, LC_ALL: 'C' } },
      (err, stdout) => resolve(err ? undefined : stdout.trim() || undefined),
    )
  })
}

/**
 * When `pid` started; with the pid it names one process, which a reused pid does not match. On Linux it is the start
 * in clock ticks since boot from `/proc/<pid>/stat` (`ticks:<n>`): `ps -o lstart` adds that to the boot time, which
 * moves when the system clock is adjusted (under WSL by seconds within minutes), so the same process would stop
 * matching its own pid file. Elsewhere it is `ps -o lstart`.
 */
export async function processStartTime(pid: number): Promise<string | undefined> {
  if (process.platform === 'linux') {
    try {
      const stat = await readFile(`/proc/${pid}/stat`, 'utf8')
      // Fields after the command name, which is in parentheses and may hold spaces; starttime is field 22.
      const ticks = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]
      if (ticks && /^\d+$/.test(ticks)) return `ticks:${ticks}`
    } catch {
      // gone, or no /proc: fall back to ps
    }
  }
  return psField(pid, 'lstart')
}

const LSTART_AND_CMD = /^\s*(\w{3}\s+\w{3}\s+\d{1,2}\s+[\d:]{8}\s+\d{4})\s+(.*)$/

// WHY: reading lstart and command in a single ps spawn (or /proc on Linux) halves subprocess spawns per panel check.
async function processStartAndCommand(
  pid: number,
  needStart: boolean,
): Promise<{ start?: string; command?: string }> {
  if (process.platform === 'linux') {
    const [start, cmd] = await Promise.all([
      needStart ? processStartTime(pid) : Promise.resolve(undefined),
      readFile(`/proc/${pid}/cmdline`, 'utf8')
        .then((raw) => raw.replace(/\0+$/, '').replaceAll('\0', ' ').trim() || undefined)
        .catch(() => psField(pid, 'command')),
    ])
    return { ...(start ? { start } : {}), ...(cmd ? { command: cmd } : {}) }
  }
  if (!needStart) {
    const command = await psField(pid, 'command')
    return command ? { command } : {}
  }
  const combined = await psField(pid, 'lstart=,command')
  const match = combined ? LSTART_AND_CMD.exec(combined) : null
  if (match) return { start: match[1]!.trim(), command: match[2]!.trim() }
  const [start, command] = await Promise.all([psField(pid, 'lstart'), psField(pid, 'command')])
  return { ...(start ? { start } : {}), ...(command ? { command } : {}) }
}

/**
 * Whether a pid file's start time names this process. One written in another form (an older sideby wrote `ps -o lstart`
 * on Linux too) cannot be compared and is not held against it; the command line and the Panel's answer still have to
 * match.
 */
function sameStartValue(now: string | undefined, recorded: string): boolean {
  if (!now) return false
  if (now.startsWith('ticks:') !== recorded.startsWith('ticks:')) return true
  return now === recorded
}

type PanelCheck =
  | { status: 'ours'; build?: string }
  /** The pid file does not name this process: stale, safe to remove. */
  | { status: 'stale'; reason: string }
  /** The process looks like the one that wrote the pid file, but no Panel on the port confirms it. */
  | { status: 'unconfirmed'; reason: string }

/**
 * Checks that the pid file names a live detached Panel: the process is alive, started when the pid file says,
 * runs `ui --serve-detached`, and the Panel on the recorded port answers with the same instance id and pid.
 */
async function checkPanel(rec: PanelPidFile): Promise<PanelCheck> {
  const stale = (reason: string): PanelCheck => ({ status: 'stale', reason })
  if (!rec.instance) return stale('it names no panel instance')
  if (!alive(rec.pid)) return stale(`process ${rec.pid} is not running`)
  // WHY: run the process inspection and localhost /api/health probe concurrently to halve checkPanel latency.
  const [proc, id] = await Promise.all([
    processStartAndCommand(rec.pid, Boolean(rec.processStart)),
    panelIdentity(rec.port),
  ])
  if (rec.processStart && !sameStartValue(proc.start, rec.processStart))
    return stale(`process ${rec.pid} is not the one that wrote it`)
  const cmd = proc.command
  if (!(cmd && / ui( |$)/.test(cmd) && cmd.includes(`--${DETACHED_FLAG}`)))
    return stale(`process ${rec.pid} is not a sideby panel`)
  if (!id)
    return {
      status: 'unconfirmed',
      reason: `process ${rec.pid} does not answer as a sideby panel on port ${rec.port}; if it is one, stop it with \`kill ${rec.pid}\``,
    }
  if (id.instance !== rec.instance || id.pid !== rec.pid)
    return stale(`the panel on port ${rec.port} is not the one it names`)
  return { status: 'ours', ...(id.build ? { build: id.build } : {}) }
}

/** The port of this state directory's background Panel when it runs and answers as itself, else null. */
export async function backgroundPanelPort(p: Paths): Promise<number | null> {
  const rec = await readPidFile(p)
  if (!rec) return null
  return (await checkPanel(rec)).status === 'ours' ? rec.port : null
}

/** URL of a running background Panel, or of any sideby Panel on `port`; removes a stale pid file. */
export async function findRunningPanel(p: Paths, port: number): Promise<string | undefined> {
  const rec = await readPidFile(p)
  if (rec) {
    const check = await checkPanel(rec)
    if (check.status === 'ours') return rec.url
    if (check.status === 'stale') await rm(pidFilePath(p), { force: true })
  }
  return (await isSidebyPanel(port, panelOwner(p.home))) ? `http://127.0.0.1:${port}/` : undefined
}

/**
 * Takes the start lock, waiting while another launch holds it. Its holder touches it every 5 s; a lock whose pid is gone
 * or that nobody touched for 30 s is taken over, and after waiting START_TIMEOUT_MS this launch takes it regardless.
 */
async function withStartLock<T>(p: Paths, fn: () => Promise<T>): Promise<T> {
  const lock = lockPath(p)
  const opts = { staleMs: LOCK_STALE_MS, beatMs: LOCK_BEAT_MS }
  let release = await takeFileLock(lock, { ...opts, wait: { timeoutMs: START_TIMEOUT_MS, pollMs: 200 } })
  while (!release) {
    await rm(lock, { force: true })
    release = await takeFileLock(lock, opts)
  }
  try {
    return await fn()
  } finally {
    await release()
  }
}

async function openLog(p: Paths) {
  const log = logFilePath(p)
  const size = await stat(log).then(
    (s) => s.size,
    () => 0,
  )
  if (size > LOG_MAX_BYTES) await rename(log, `${log}.1`).catch(() => {})
  return open(log, 'a', 0o600)
}

export interface StartBackgroundOptions {
  paths: Paths
  env: Env
  /** Absolute path of the sideby CLI entry the detached process runs. */
  entry: string
  port?: number
}

/**
 * Makes sure one background Panel runs and returns its URL. Reuses a running one; otherwise starts
 * `sideby ui --serve-detached` in its own session, logging to the state directory, and waits until it listens.
 */
export async function startBackgroundPanel(
  opts: StartBackgroundOptions,
): Promise<{ url: string; reused: boolean; pid?: number; replaced?: boolean }> {
  const { paths } = opts
  const port = opts.port ?? DEFAULT_PANEL_PORT
  // WHY: inspect the pid file and running panel once instead of separately in stopOutdated and findRunningPanel.
  const build = buildId(opts.env)
  let replaced = false
  const rec = await readPidFile(paths)
  if (rec) {
    const check = await checkPanel(rec)
    if (check.status === 'ours') {
      if (check.build === build) return { url: rec.url, reused: true }
      replaced = (await stopVerifiedPanel(paths, rec)).status === 'stopped'
    } else if (check.status === 'stale') {
      await rm(pidFilePath(paths), { force: true })
    }
  }
  if (await isSidebyPanel(port, panelOwner(paths.home)))
    return { url: `http://127.0.0.1:${port}/`, reused: true }
  await mkdir(paths.stateDir, { recursive: true, mode: 0o700 })
  return withStartLock(paths, async () => {
    // Another launch may have started one while this one waited for the lock.
    const again = await findRunningPanel(paths, port)
    if (again) return { url: again, reused: true }
    const log = await openLog(paths)
    try {
      await log.write(`\n[${new Date().toISOString()}] starting background panel on port ${port}\n`)
      const child = spawn(
        process.execPath,
        [opts.entry, 'ui', `--${DETACHED_FLAG}`, '--no-open', '--port', String(port)],
        {
          env: opts.env as NodeJS.ProcessEnv,
          detached: true,
          stdio: ['ignore', log.fd, log.fd, 'ipc'],
        },
      )
      const msg = await new Promise<{ url: string; reused: boolean }>((resolve, reject) => {
        const timer = setTimeout(() => {
          child.kill('SIGTERM')
          reject(new Error(`the background panel did not start; see ${logFilePath(paths)}`))
        }, START_TIMEOUT_MS)
        child.once('message', (m) => {
          clearTimeout(timer)
          resolve(m as { url: string; reused: boolean })
        })
        child.once('error', (err) => {
          clearTimeout(timer)
          reject(err)
        })
        child.once('exit', (code) => {
          clearTimeout(timer)
          reject(new Error(`the background panel exited (code ${code}); see ${logFilePath(paths)}`))
        })
      })
      child.removeAllListeners()
      if (child.connected) child.disconnect()
      child.unref()
      if (msg.reused) return { url: msg.url, reused: true }
      return { url: msg.url, reused: false, pid: child.pid!, ...(replaced ? { replaced } : {}) }
    } finally {
      await log.close()
    }
  })
}

/**
 * Body of the detached process: serve the Panel with Hosts found through the login shell's PATH, tell the
 * launching process the URL over IPC, keep the pid file while running, and remove it on SIGTERM or SIGINT.
 */
export async function serveDetached(opts: {
  paths: Paths
  env: Env
  port?: number
  runtimeFactory: (env: Env) => Promise<import('../runtime.ts').Runtime>
  log: (s: string) => void
}): Promise<number> {
  const { paths, log } = opts
  // Started now, awaited by the first request: the server listens without waiting for the shell.
  const envReady = loginShellPath(opts.env).then((r) => {
    log(
      r.source === 'login-shell'
        ? 'host PATH: from the login shell'
        : `host PATH: login shell unusable (${r.reason}); using the inherited PATH`,
    )
    return { ...opts.env, PATH: r.path }
  })
  const instance = randomBytes(16).toString('hex')
  const srv: PanelServer = await startPanelServer({
    runtimeFactory: async () => opts.runtimeFactory(await envReady),
    instance,
    owner: panelOwner(opts.paths.home),
    ...(opts.port ? { port: opts.port } : {}),
    open: false,
    log,
  })
  const send = (m: object) => {
    if (process.send) process.send(m)
    if (process.connected) process.disconnect()
  }
  if (srv.reused) {
    send({ url: srv.url, reused: true })
    return 0
  }
  const rec: PanelPidFile = {
    pid: process.pid,
    port: Number(new URL(srv.url).port),
    url: srv.url,
    startedAt: new Date().toISOString(),
    instance,
  }
  const processStart = await processStartTime(process.pid)
  if (processStart) rec.processStart = processStart
  await writeFile(pidFilePath(paths), `${JSON.stringify(rec, null, 2)}\n`, { mode: 0o600 })
  send({ url: srv.url, reused: false })
  // Unattended Mode (spec §3.37): the background Panel notices a stretch that ended within 30 seconds.
  const { watchUnattendedEnded } = await import('../core/unattended-ended.ts')
  const stopWatch = watchUnattendedEnded(paths, async (ctx) => {
    const rt = await opts.runtimeFactory(await envReady)
    for (const f of await rt.unattendedEnded(ctx))
      log(`[${new Date().toISOString()}] unattended.ended: [${f.plugin}] ${f.error}`)
  })
  // ADR-0125: the Pending Summary the Menu Bar Item and a Portal read stays true within 5 minutes.
  const { watchPendingSummary } = await import('../core/pending-summary-refresh.ts')
  let summaryRt: Promise<import('../runtime.ts').Runtime> | undefined
  const stopSummary = watchPendingSummary(
    paths.stateDir,
    async () => {
      // One Runtime for every round: it lists the Accounts afresh each time it is asked.
      summaryRt ??= envReady.then((env) => opts.runtimeFactory(env))
      try {
        return await (await summaryRt).accounts()
      } catch (err) {
        summaryRt = undefined
        throw err
      }
    },
    log,
  )
  await new Promise<void>((resolve) => {
    const stop = (sig: string) => {
      log(`[${new Date().toISOString()}] ${sig}: stopping`)
      stopWatch()
      stopSummary()
      void srv.close().finally(resolve)
    }
    process.once('SIGTERM', () => stop('SIGTERM'))
    process.once('SIGINT', () => stop('SIGINT'))
    process.on('SIGHUP', () => {})
  })
  const now = await readPidFile(paths)
  if (now?.pid === process.pid) await rm(pidFilePath(paths), { force: true })
  return 0
}

export type StopResult =
  | { status: 'stopped'; pid: number; url: string }
  | { status: 'not-running'; detail?: string }
  | { status: 'failed'; pid: number; detail: string }

// WHY: shared stop helper avoids re-running checkPanel when the caller already verified the pid record.
async function stopVerifiedPanel(paths: Paths, rec: PanelPidFile): Promise<StopResult> {
  try {
    process.kill(rec.pid, 'SIGTERM')
  } catch (err) {
    return { status: 'failed', pid: rec.pid, detail: (err as Error).message }
  }
  const deadline = Date.now() + STOP_TIMEOUT_MS
  let waitMs = 15
  while (alive(rec.pid) && Date.now() < deadline) {
    await sleep(waitMs)
    if (waitMs < 100) waitMs = Math.min(100, waitMs * 2)
  }
  if (alive(rec.pid))
    return {
      status: 'failed',
      pid: rec.pid,
      detail: `process ${rec.pid} did not exit within ${STOP_TIMEOUT_MS / 1000} s; stop it with \`kill ${rec.pid}\``,
    }
  await rm(pidFilePath(paths), { force: true })
  return { status: 'stopped', pid: rec.pid, url: rec.url }
}

/** Stops the background Panel named in the pid file, signalling it only when checkPanel confirms it. */
export async function stopBackgroundPanel(paths: Paths): Promise<StopResult> {
  const rec = await readPidFile(paths)
  if (!rec) return { status: 'not-running' }
  const check = await checkPanel(rec)
  if (check.status === 'stale') {
    await rm(pidFilePath(paths), { force: true })
    return { status: 'not-running', detail: `removed a stale pid file (${check.reason})` }
  }
  if (check.status === 'unconfirmed') return { status: 'failed', pid: rec.pid, detail: check.reason }
  return stopVerifiedPanel(paths, rec)
}
