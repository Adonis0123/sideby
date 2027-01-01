// WHY: ADR-0088 Orca Chat CLI adapter. Isolates `orca agent list --json` behind a short timeout and cache so a slow
// or stopped Orca never drops `agy` Live Sessions, and provides shell-free `orca orchestration send` with structured
// outcome mapping (delivered / paste-needed / unknown, ADR-0065).
import { spawn } from 'node:child_process'
import { access, constants, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { ORCA_APP_CLI, runBounded } from '../panel/orca.ts'
import type { Env } from '../types.ts'
import { which } from './launch.ts'

export const ORCA_STRUCTURED_VAR = 'ORCA_STRUCTURED_SESSION'
export const ORCA_AGENT_SESSION_VAR = 'ORCA_AGENT_SESSION_ID'
export const ORCA_SHARED_SERVER_VAR = 'ORCA_SHARED_TOOL_PROCESS_PROVIDER'
export const ORCA_SESSION_PREFIX = 'orca_session_id:'
export const ORCA_AGENT_LIST_TIMEOUT_MS = 4_500
export const ORCA_AGENT_CACHE_MS = 5_000
export const ORCA_SEND_TIMEOUT_MS = 20_000
const KILL_GRACE_MS = 2_000
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024
const GENERIC_ORCA_TITLE = /^antigravity\s+chat$/i

export interface OrcaAgentEntry {
  orcaSessionId: string
  kind?: string
  agent?: string
  state?: string
  title?: string
  lastAssistantMessage?: string
  updatedAt?: number
}

export type OrcaAgentListRunner = (
  args: readonly string[],
  timeoutMs: number,
) => Promise<{ exitCode: number; stdout: string }>

export type OrcaSendRunner = (
  args: readonly string[],
  env: Env,
  timeoutMs: number,
  killGraceMs?: number,
) => Promise<{ exitCode: number; stdout: string }>

/** WHY: distinguishes a failure before `orca` could start (safe to paste) from a post-start timeout (unknown, ADR-0065). */
export class OrcaPreSendError extends Error {}
export class OrcaSendTimeout extends Error {}

export type OrcaSendOutcome =
  | { kind: 'delivered'; warning?: string }
  | { kind: 'paste-needed'; reason: string }
  | { kind: 'unknown'; reason: string }

/** WHY: strip an optional `orca_session_id:` prefix so stored IDs stay canonical bare IDs (ADR-0088). */
const OWN_IDENTITY =
  /^(ORCA_PROVIDER_TREE|ORCA_AGENT_SESSION_\w+|ORCA_STRUCTURED_SESSION|ORCA_TERMINAL_HANDLE|SIDEBY_\w+)$/

/** WHY: with the caller's own identity left in, Orca takes a message for one the Chat sends to itself. */
export const withoutOwnChat = (env: Env): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([k]) => !OWN_IDENTITY.test(k)))

export function normalizeOrcaSessionId(raw: string | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const bare = trimmed.startsWith(ORCA_SESSION_PREFIX) ? trimmed.slice(ORCA_SESSION_PREFIX.length) : trimmed
  return /^[A-Za-z0-9._-]{1,128}$/.test(bare) ? bare : undefined
}

export async function findOrcaBin(env: Env): Promise<string | null> {
  const onPath = await which('orca', env)
  if (onPath) return onPath
  if (process.platform === 'darwin') {
    try {
      await access(ORCA_APP_CLI, constants.X_OK)
      return ORCA_APP_CLI
    } catch {}
  }
  if (process.platform === 'linux' && env.HOME) {
    const wslCli = join(env.HOME, '.orca', 'cli', 'bin', 'orca')
    try {
      if ((await stat(wslCli)).isFile()) {
        await access(wslCli, constants.X_OK)
        return wslCli
      }
    } catch {}
  }
  return null
}

function parseOrcaAgentObject(item: unknown): OrcaAgentEntry | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null
  const a = item as Record<string, unknown>
  const id = normalizeOrcaSessionId(
    typeof a.orcaSessionId === 'string' ? a.orcaSessionId : typeof a.id === 'string' ? a.id : undefined,
  )
  if (!id) return null
  const kind = typeof a.kind === 'string' ? a.kind : undefined
  const agent = typeof a.agent === 'string' && a.agent ? a.agent : undefined
  const state = typeof a.state === 'string' ? a.state : typeof a.status === 'string' ? a.status : undefined
  const rawTitle = typeof a.title === 'string' ? a.title.replace(/\s+/g, ' ').trim() : ''
  const title = rawTitle && !GENERIC_ORCA_TITLE.test(rawTitle) ? rawTitle : undefined
  const rawLastMsg = typeof a.lastAssistantMessage === 'string' ? a.lastAssistantMessage.trim() : ''
  const updatedAt = typeof a.updatedAt === 'number' && Number.isFinite(a.updatedAt) ? a.updatedAt : undefined
  return {
    orcaSessionId: id,
    ...(kind ? { kind } : {}),
    ...(agent ? { agent } : {}),
    ...(state ? { state } : {}),
    ...(title ? { title } : {}),
    ...(rawLastMsg ? { lastAssistantMessage: rawLastMsg } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  }
}

export function parseOrcaAgentList(stdout: string, exitCode: number): Map<string, OrcaAgentEntry> | null {
  if (exitCode !== 0) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const top = parsed as { ok?: unknown; result?: { agents?: unknown } }
  if (top.ok !== true) return null
  const agents = top.result?.agents
  if (!Array.isArray(agents)) return null
  const out = new Map<string, OrcaAgentEntry>()
  for (const item of agents) {
    const entry = parseOrcaAgentObject(item)
    if (entry) out.set(entry.orcaSessionId, entry)
  }
  return out
}

export function parseOrcaAgentShow(
  stdout: string,
  exitCode: number,
  expectedId?: string,
): { status: 'found'; entry: OrcaAgentEntry } | { status: 'missing' } | { status: 'unrecognized' } {
  if (exitCode !== 0) return { status: 'unrecognized' }
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return { status: 'unrecognized' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { status: 'unrecognized' }
  const top = parsed as { ok?: unknown; result?: { places?: unknown } }
  if (top.ok !== true || !top.result || !Array.isArray(top.result.places)) {
    return { status: 'unrecognized' }
  }
  for (const item of top.result.places) {
    const entry = parseOrcaAgentObject(item)
    if (entry && (!expectedId || entry.orcaSessionId === expectedId)) {
      return { status: 'found', entry }
    }
  }
  return { status: 'missing' }
}

export interface OrcaAgentReadEntry {
  kind?: string
  role?: string
  text?: string
  shortened?: boolean
}

export interface OrcaAgentReadResult {
  kind?: string
  agent?: string
  limited?: boolean
  entries: OrcaAgentReadEntry[]
}

export function parseOrcaAgentRead(stdout: string, exitCode: number): OrcaAgentReadResult | null {
  if (exitCode !== 0) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const top = parsed as {
    ok?: unknown
    result?: { kind?: unknown; agent?: unknown; limited?: unknown; entries?: unknown }
  }
  if (top.ok !== true || !top.result || !Array.isArray(top.result.entries)) return null
  const entries: OrcaAgentReadEntry[] = []
  for (const item of top.result.entries) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const o = item as { kind?: unknown; role?: unknown; text?: unknown; shortened?: unknown }
      entries.push({
        ...(typeof o.kind === 'string' ? { kind: o.kind } : {}),
        ...(typeof o.role === 'string' ? { role: o.role } : {}),
        ...(typeof o.text === 'string' ? { text: o.text } : {}),
        ...(o.shortened === true ? { shortened: true } : {}),
      })
    } else {
      entries.push({})
    }
  }
  return {
    ...(typeof top.result.kind === 'string' ? { kind: top.result.kind } : {}),
    ...(typeof top.result.agent === 'string' ? { agent: top.result.agent } : {}),
    ...(typeof top.result.limited === 'boolean' ? { limited: top.result.limited } : {}),
    entries,
  }
}

interface CacheEntry {
  at: number
  value: Map<string, OrcaAgentEntry> | null
}

const MAX_AGENT_CACHE = 32
const agentCache = new Map<string, CacheEntry>()
const agentInFlight = new Map<string, Promise<Map<string, OrcaAgentEntry> | null>>()

export function clearOrcaAgentCache(): void {
  agentCache.clear()
  agentInFlight.clear()
}

export async function orcaAgents(
  env: Env,
  opts: { run?: OrcaAgentListRunner; now?: () => number; bypassCache?: boolean; timeoutMs?: number } = {},
): Promise<Map<string, OrcaAgentEntry> | null> {
  const now = opts.now?.() ?? Date.now()
  const timeoutMs = opts.timeoutMs ?? ORCA_AGENT_LIST_TIMEOUT_MS
  const key = opts.run ? '' : `${env.HOME ?? ''}\0${env.PATH ?? ''}`
  if (key && !opts.bypassCache) {
    const cached = agentCache.get(key)
    if (cached && now - cached.at < ORCA_AGENT_CACHE_MS) return cached.value
    const active = agentInFlight.get(key)
    if (active) return active
  }
  const run: OrcaAgentListRunner =
    opts.run ??
    (async (args, limitMs) => {
      const bin = await findOrcaBin(env)
      if (!bin) throw new Error('Orca is not installed')
      return runBounded(bin, [...args], env, { timeoutMs: limitMs, graceMs: Math.min(250, limitMs) })
    })
  const task = (async (): Promise<Map<string, OrcaAgentEntry> | null> => {
    let value: Map<string, OrcaAgentEntry> | null = null
    try {
      const ans = await run(['agent', 'list', '--json'], timeoutMs)
      value = parseOrcaAgentList(ans.stdout, ans.exitCode)
    } catch {
      value = null
    }
    if (key) {
      if (agentCache.size >= MAX_AGENT_CACHE && !agentCache.has(key)) {
        const oldest = agentCache.keys().next().value
        if (oldest !== undefined) agentCache.delete(oldest)
      }
      agentCache.set(key, { at: opts.now?.() ?? Date.now(), value })
    }
    return value
  })()
  if (key && !opts.bypassCache) {
    agentInFlight.set(key, task)
    const clear = () => {
      if (agentInFlight.get(key) === task) agentInFlight.delete(key)
    }
    task.then(clear, clear)
  }
  return task
}

/**
 * WHY: confirmed pre-send refusal codes prove the message never entered Orca's runtime and may safely fall back to
 * `paste-needed`; all other failures after send starts map to `unknown` to prevent duplicate delivery (ADR-0088).
 */
const PRE_SEND_CODES = new Set([
  'not_found',
  'recipient_not_found',
  'session_not_found',
  'chat_not_found',
  'terminal_not_found',
  'terminal_handle_stale',
  'no_active_sender_terminal',
  'invalid_sender',
  'invalid_recipient',
  'invalid_argument',
  'invalid_request',
  'permission_denied',
  'refused',
  'self_send_refused',
  'sender_not_found',
])

const UNCERTAIN_CODES = new Set(['runtime_unavailable', 'outcome_unknown', 'timeout', 'disconnected'])

function extractHeldWarning(top: Record<string, unknown>): string | undefined {
  const res =
    top.result && typeof top.result === 'object' && !Array.isArray(top.result)
      ? (top.result as Record<string, unknown>)
      : undefined
  const check = (v: unknown): boolean => {
    if (typeof v === 'string') return v.includes('recipient_delivery_held')
    if (Array.isArray(v)) return v.some(check)
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>
      if (o.code === 'recipient_delivery_held' || o.recipient_delivery_held === true) return true
      return Object.values(o).some(check)
    }
    return false
  }
  if (
    check(res?.warning) ||
    check(res?.warnings) ||
    check(res?.delivery) ||
    check(res?.status) ||
    check(top.warning) ||
    check(top.warnings)
  ) {
    const said = heldMessage([res?.warnings, res?.warning, top.warnings, top.warning])
    return `Orca accepted the message, but delivery to the recipient is currently held (recipient_delivery_held)${said ? `: ${said}` : ''}`
  }
  return undefined
}

/** Orca's own words for a held delivery (ADR-0103: its `message` says what the recipient waits on), on one bounded line. */
function heldMessage(places: unknown[]): string | undefined {
  for (const place of places) {
    for (const w of Array.isArray(place) ? place : [place]) {
      if (!w || typeof w !== 'object' || Array.isArray(w)) continue
      const o = w as Record<string, unknown>
      if (o.code !== 'recipient_delivery_held' || typeof o.message !== 'string') continue
      const line = o.message.replace(/\s+/g, ' ').trim()
      if (line) return line.length > 300 ? `${line.slice(0, 299)}…` : line
    }
  }
  return undefined
}

export function classifyOrcaSend(answer: { exitCode: number; stdout: string }): OrcaSendOutcome {
  let parsed: unknown
  try {
    parsed = JSON.parse(answer.stdout)
  } catch {
    return {
      kind: 'unknown',
      reason: `Orca returned an unreadable answer (exit ${answer.exitCode})`,
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      kind: 'unknown',
      reason: `Orca returned an unexpected answer (exit ${answer.exitCode})`,
    }
  }
  const top = parsed as Record<string, unknown>
  if (answer.exitCode === 0 && top.ok === true) {
    const warning = extractHeldWarning(top)
    return warning ? { kind: 'delivered', warning } : { kind: 'delivered' }
  }
  const err =
    top.error && typeof top.error === 'object' && !Array.isArray(top.error)
      ? (top.error as Record<string, unknown>)
      : undefined
  const code = typeof err?.code === 'string' ? err.code : undefined
  if (code && UNCERTAIN_CODES.has(code)) {
    return { kind: 'unknown', reason: `Orca reported ${code}` }
  }
  if (code && PRE_SEND_CODES.has(code)) {
    return { kind: 'paste-needed', reason: `Orca refused the delivery (${code})` }
  }
  return {
    kind: 'unknown',
    reason: code ? `Orca did not confirm delivery (${code})` : `Orca exited with ${answer.exitCode}`,
  }
}

function isGroupAlive(pid: number | undefined): boolean {
  if (process.platform === 'win32' || pid === undefined) return false
  try {
    process.kill(-pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function signalChild(child: ReturnType<typeof spawn>, signal: NodeJS.Signals): void {
  const pid = child.pid
  if (process.platform !== 'win32' && pid !== undefined) {
    try {
      process.kill(-pid, signal)
      return
    } catch {
      // WHY: fall back to direct child signal if the process group already exited (ADR-0088).
    }
  }
  try {
    child.kill(signal)
  } catch {
    // WHY: child already exited before the signal arrived (ADR-0088).
  }
}

export async function runOrcaSend(
  args: readonly string[],
  env: Env,
  timeoutMs = ORCA_SEND_TIMEOUT_MS,
  killGraceMs = KILL_GRACE_MS,
): Promise<{ exitCode: number; stdout: string }> {
  const bin = await findOrcaBin(env)
  if (!bin) throw new OrcaPreSendError('Orca is not installed')
  return new Promise((resolve, reject) => {
    let settled = false
    let started = false
    let childClosed = false
    let stdout = ''
    let timeoutErr: Error | undefined
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(bin, [...args], {
        env: env as NodeJS.ProcessEnv,
        stdio: ['ignore', 'pipe', 'ignore'],
        detached: process.platform !== 'win32',
      })
    } catch (err) {
      reject(new OrcaPreSendError((err as Error).message))
      return
    }
    child.once('spawn', () => {
      started = true
    })
    let killTimer: NodeJS.Timeout | undefined
    let postKillTimer: NodeJS.Timeout | undefined
    let groupPoll: NodeJS.Timeout | undefined
    const finish = (err: Error | null, exitCode?: number | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(killTimer)
      clearTimeout(postKillTimer)
      clearInterval(groupPoll)
      if (err) reject(err)
      else resolve({ exitCode: exitCode ?? 1, stdout })
    }
    const timer = setTimeout(() => {
      const msg = `Orca did not finish within ${timeoutMs / 1000} s`
      timeoutErr = started ? new OrcaSendTimeout(msg) : new OrcaPreSendError(msg)
      signalChild(child, 'SIGTERM')
      // WHY: keep killTimer armed until the entire process group exits even if the direct process closes
      // while a background descendant ignores SIGTERM, so body-file cleanup waits until transport stops (ADR-0088).
      killTimer = setTimeout(() => {
        signalChild(child, 'SIGKILL')
        // WHY: keep poll and bounded post-kill timers ref'd until finish() clears them so a standalone
        // CLI does not exit 0 early after the outer process closes, skipping receipt and body-file cleanup (ADR-0088).
        groupPoll = setInterval(() => {
          if (!isGroupAlive(child.pid) && childClosed) finish(timeoutErr!)
        }, 20)
        postKillTimer = setTimeout(
          () => {
            child.stdout?.destroy()
            finish(timeoutErr!)
          },
          Math.min(Math.max(killGraceMs, 80), 500),
        )
      }, killGraceMs)
    }, timeoutMs)
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      if (stdout.length < MAX_OUTPUT_BYTES) stdout += chunk
    })
    child.once('error', (err: NodeJS.ErrnoException) => {
      finish(
        new OrcaPreSendError(
          err.code === 'ENOENT' ? 'Orca is not on PATH' : `Orca could not start: ${err.message}`,
        ),
      )
    })
    child.once('close', (code) => {
      childClosed = true
      if (timeoutErr && isGroupAlive(child.pid)) return
      finish(timeoutErr ?? null, code)
    })
  })
}
