// Desktop Presence (spec §3.37, ADR-0094): zero-permission estimation of whether a person is at the local
// graphical console right now, from screen lock and HID idle time, never reading keystrokes. A leaf module (Node
// built-ins only): `unattended-hook`, `progress-hook`, the Runtime, the Panel and the Menu Bar fast path import it.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** Inactivity minutes before local Desktop Presence counts as idle/away (ADR-0094). */
export const AWAY_IDLE_MINUTES = 10
export const AWAY_IDLE_SECONDS = AWAY_IDLE_MINUTES * 60
/**
 * WHY: ADR-0100 a lock held for less than this, judged by HID idle time (locking takes a key or a pointer move), is a
 * person stepping away briefly: it does not count as away. Below ActivityWatch's 3-minute AFK default it would flag
 * normal pauses; 5 minutes matches macOS's common "require password after 5 minutes".
 */
export const LOCK_GRACE_MINUTES = 5
export const LOCK_GRACE_SECONDS = LOCK_GRACE_MINUTES * 60
/** Shared deadline (ms) for hook desktop probes, alongside ~40 ms Node startup (ADR-0094). */
export const HOOK_PRESENCE_TIMEOUT_MS = 200
/** In-process reuse window (ms) for CLI / Panel / Menubar status queries (ADR-0094). */
export const UI_PRESENCE_CACHE_MS = 5000
const MAX_PROBE_BUFFER = 512 * 1024

export type DesktopPresenceState = 'here' | 'away' | 'unknown'
export type DesktopPresenceReason =
  | 'active'
  | 'locked'
  | 'locked-briefly'
  | 'idle'
  | 'not-local'
  | 'probe-blocked'
  | 'probe-failed'

export interface DesktopPresence {
  state: DesktopPresenceState
  reason: DesktopPresenceReason
  source: 'macos' | 'none'
  checkedAt: string
  idleSeconds?: number
  locked?: boolean
}

/**
 * Whether a lock counts as the person being away (ADR-0094, ADR-0100): confirmed locked past the grace, or locked with
 * the idle probe failed. `locked` alone is the console's state, also true for a brief lock.
 */
export function countedLock(p: Pick<DesktopPresence, 'locked' | 'reason'>): boolean {
  return p.locked === true && p.reason === 'locked'
}

export type DesktopPresenceProbe = (opts?: {
  env?: Record<string, string | undefined>
  now?: Date
  timeoutMs?: number
  cacheMs?: number
}) => Promise<DesktopPresence>

export interface DesktopPresenceExecResult {
  stdout: string
  code?: string | number | null
}

/**
 * Whether this process can inspect local graphical Desktop Presence (`ADR-0094`). Excludes tests unless opted in,
 * non-macOS hosts, SSH/WSL sessions, and CI environments.
 */
export function hasLocalDesktopPresence(
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (env.SIDEBY_NO_DESKTOP_PRESENCE === '1') return false
  if (platform !== 'darwin') return false
  if (env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY) return false
  if (env.WSL_DISTRO_NAME || env.WSL_INTEROP) return false
  if (env.CI && env.CI !== '0' && env.CI !== 'false') return false
  return true
}

/** Parses `HIDIdleTime` nanoseconds from `ioreg -c IOHIDSystem -d 4 -S` into whole idle seconds (`ADR-0094`). */
export function parseMacHidIdleSeconds(stdout: string): number | undefined {
  const m = /"HIDIdleTime"\s*=\s*(\d+)/.exec(stdout)
  if (!m) return undefined
  const ns = Number(m[1])
  if (!Number.isFinite(ns) || ns < 0) return undefined
  return Math.floor(ns / 1_000_000_000)
}

/** Parses `"Yes"/"No"` or `"true"/"false"` values from `ioreg` text property lines (`ADR-0094`). */
function parseIoregBool(block: string, key: string): boolean | undefined {
  const m = new RegExp(`"${key}"\\s*=\\s*(Yes|No|true|false)`, 'i').exec(block)
  if (!m) return undefined
  const v = m[1]!.toLowerCase()
  return v === 'yes' || v === 'true'
}

/**
 * Parses `IOConsoleLocked` and foreground GUI session ownership (`IOConsoleUsers`) from `ioreg -n Root -d 1 -w 0`
 * for `uid` (`ADR-0094`). Requires `kCGSSessionUserIDKey === uid`, `kCGSSessionOnConsoleKey = Yes`, and
 * `kCGSessionLoginDoneKey = Yes` so Fast User Switching or logged-out consoles never count as local presence.
 */
export function parseMacRootConsole(
  stdout: string,
  uid: number,
): { owned: boolean; locked: boolean } | undefined {
  const usersMatch = /"IOConsoleUsers"\s*=\s*\(([^\n]*)\)/.exec(stdout)
  const rootLocked = parseIoregBool(stdout, 'IOConsoleLocked')
  if (!usersMatch) {
    if (rootLocked === undefined) return undefined
    return { owned: false, locked: rootLocked }
  }
  const entries = [...usersMatch[1]!.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]!)
  if (!entries.length) return { owned: false, locked: rootLocked ?? true }
  const mine = entries.find((entry) => {
    const id = /"kCGSSessionUserIDKey"\s*=\s*(\d+)/.exec(entry)
    if (!id || Number(id[1]) !== uid) return false
    return (
      parseIoregBool(entry, 'kCGSSessionOnConsoleKey') === true &&
      parseIoregBool(entry, 'kCGSessionLoginDoneKey') === true
    )
  })
  if (!mine) return { owned: false, locked: rootLocked ?? false }
  const sessionLocked = parseIoregBool(mine, 'CGSSessionScreenIsLocked')
  if (rootLocked === undefined && sessionLocked === undefined) return undefined
  return { owned: true, locked: rootLocked === true || sessionLocked === true }
}

function isBlockedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: unknown; message?: unknown; stderr?: unknown }
  if (e.code === 'EPERM' || e.code === 'EACCES') return true
  const msg = `${typeof e.message === 'string' ? e.message : ''} ${typeof e.stderr === 'string' ? e.stderr : ''}`
  return /operation not permitted|permission denied/i.test(msg)
}

async function runIoreg(
  args: readonly string[],
  signal: AbortSignal,
  timeoutMs: number,
): Promise<DesktopPresenceExecResult> {
  const { stdout } = await execFileAsync('/usr/sbin/ioreg', [...args], {
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
    maxBuffer: MAX_PROBE_BUFFER,
    encoding: 'utf8',
    signal,
  })
  return { stdout }
}

let cachedProbe: { uid: number; atMs: number; value: DesktopPresence } | undefined

/**
 * Samples local macOS graphical Desktop Presence (`ADR-0094`). Never reads keystrokes, uses `-w 0` text output (never
 * `-a`, which reopens `/dev/stdout` and fails in sandboxes), shares one deadline across both child processes, and
 * accepts optional test overrides (`exec`, `platform`, `uid`).
 */
export async function probeDesktopPresence(
  opts: {
    env?: Record<string, string | undefined>
    now?: Date
    timeoutMs?: number
    cacheMs?: number
    platform?: NodeJS.Platform
    uid?: number
    exec?: (file: string, args: readonly string[], signal: AbortSignal) => Promise<DesktopPresenceExecResult>
  } = {},
): Promise<DesktopPresence> {
  const env = opts.env ?? process.env
  const now = opts.now ?? new Date()
  const checkedAt = now.toISOString()
  const platform = opts.platform ?? process.platform
  const uid = opts.uid ?? process.getuid?.() ?? -1

  if (!hasLocalDesktopPresence(env, platform)) {
    return { state: 'unknown', reason: 'not-local', source: 'none', checkedAt }
  }

  const cacheMs = opts.cacheMs ?? 0
  if (
    cacheMs > 0 &&
    !opts.exec &&
    cachedProbe &&
    cachedProbe.uid === uid &&
    now.getTime() - cachedProbe.atMs <= cacheMs &&
    now.getTime() >= cachedProbe.atMs
  ) {
    return { ...cachedProbe.value, checkedAt }
  }

  const timeoutMs = opts.timeoutMs ?? HOOK_PRESENCE_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const rawRun =
    opts.exec ??
    ((_file: string, args: readonly string[], signal: AbortSignal) => runIoreg(args, signal, timeoutMs))
  const run = (file: string, args: readonly string[]): Promise<DesktopPresenceExecResult> =>
    new Promise((resolve, reject) => {
      if (controller.signal.aborted) {
        reject(new Error('aborted'))
        return
      }
      const onAbort = () => reject(new Error('aborted'))
      controller.signal.addEventListener('abort', onAbort, { once: true })
      rawRun(file, args, controller.signal).then(
        (res) => {
          controller.signal.removeEventListener('abort', onAbort)
          resolve(res)
        },
        (err) => {
          controller.signal.removeEventListener('abort', onAbort)
          reject(err)
        },
      )
    })

  let rootOut: string | undefined
  let idleOut: string | undefined
  let blocked = false

  // WHY: abort sibling immediately on permission denial or shared timeout so deadline is bounded (ADR-0094).
  const rootPromise = run('/usr/sbin/ioreg', ['-n', 'Root', '-d', '1', '-w', '0'])
    .then((r) => {
      rootOut = r.stdout
    })
    .catch((err) => {
      if (isBlockedError(err)) {
        blocked = true
        controller.abort()
      }
    })
  const idlePromise = run('/usr/sbin/ioreg', ['-c', 'IOHIDSystem', '-d', '4', '-S'])
    .then((r) => {
      idleOut = r.stdout
    })
    .catch((err) => {
      if (isBlockedError(err)) {
        blocked = true
        controller.abort()
      }
    })

  try {
    await Promise.all([rootPromise, idlePromise])
  } finally {
    clearTimeout(timer)
  }

  let result: DesktopPresence
  if (blocked) {
    result = { state: 'unknown', reason: 'probe-blocked', source: 'none', checkedAt }
  } else {
    const consoleState = rootOut !== undefined ? parseMacRootConsole(rootOut, uid) : undefined
    const idleSeconds = idleOut !== undefined ? parseMacHidIdleSeconds(idleOut) : undefined
    if (consoleState && !consoleState.owned) {
      result = { state: 'unknown', reason: 'not-local', source: 'none', checkedAt }
    } else if (
      consoleState?.owned &&
      consoleState.locked &&
      idleSeconds !== undefined &&
      idleSeconds < LOCK_GRACE_SECONDS
    ) {
      // WHY: ADR-0100 a short lock is not away: `countedLock` is false, so Attended Sessions and Answer Wait carry on.
      result = {
        state: 'here',
        reason: 'locked-briefly',
        source: 'macos',
        checkedAt,
        idleSeconds,
        locked: true,
      }
    } else if (consoleState?.owned && consoleState.locked) {
      // WHY: confirmed local screen lock held past the grace, or with the idle probe timed out, is away (ADR-0094, ADR-0100).
      result = {
        state: 'away',
        reason: 'locked',
        source: 'macos',
        checkedAt,
        locked: true,
        ...(idleSeconds !== undefined ? { idleSeconds } : {}),
      }
    } else if (consoleState?.owned && !consoleState.locked && idleSeconds !== undefined) {
      result =
        idleSeconds >= AWAY_IDLE_SECONDS
          ? { state: 'away', reason: 'idle', source: 'macos', checkedAt, idleSeconds, locked: false }
          : { state: 'here', reason: 'active', source: 'macos', checkedAt, idleSeconds, locked: false }
    } else if (consoleState?.owned && !consoleState.locked) {
      // WHY: confirmed unlocked local console ownership with only HID idle failing fails open as probe-failed (ADR-0094).
      result = { state: 'unknown', reason: 'probe-failed', source: 'macos', checkedAt, locked: false }
    } else {
      result = { state: 'unknown', reason: 'probe-failed', source: 'macos', checkedAt }
    }
  }

  if (cacheMs > 0 && !opts.exec) cachedProbe = { uid, atMs: now.getTime(), value: result }
  return result
}
