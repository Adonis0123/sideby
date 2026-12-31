import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chmod, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { QuotaWindow } from '../types.ts'
import { writeFileAtomic } from './fs-safe.ts'

export const HANDOFF_ENV = {
  run: 'SIDEBY_HANDOFF_RUN',
  family: 'SIDEBY_HANDOFF_FAMILY',
  dir: 'SIDEBY_HANDOFF_DIR',
} as const

/** `login`: the Account's sign-in is gone (ADR-0158); like `limit`, the session stands still until it moves on. */
export type HandoffTrigger = 'threshold' | 'limit' | 'login' | 'manual'

/** ADR-0158: triggers after which the Host stands still, so no later turn would pick a request up. */
export const stoppedBy = (t: HandoffTrigger | undefined) => t === 'limit' || t === 'login'

/** The last line of a Brief the session finished (ADR-0032); a Brief without it is treated as unfinished. */
export const BRIEF_DONE = '<!-- handoff brief complete -->'

export interface WindowReading {
  label: string
  usedPercent: number
  resetsAt: string
}

export interface PlanFile {
  runId: string
  brief: string
  at: string
  decision: 'pick' | 'wait' | 'none'
  pick?: string
  until?: string
  prepareAt: number
  threshold: number
  /** Each window hands over at its own pace (ADR-0032); missing (an older parent) means every window uses `threshold`. */
  adaptive?: boolean
  agentBrief?: boolean
  acceptsTo?: true
  /** ADR-0158: the run is in an API Account, which has no sign-in to lose. */
  apiAccount?: true
  /** ADR-0157: this run is an Orca Claude Chat, which moves only between Accounts of its Family. */
  chat?: true
  /** An Orca Claude Chat's Quota, read by the parent: Claude Code runs no status line there (ADR-0157). */
  windows?: QuotaWindow[]
  startNote?: string
  model?: string
}

export interface RunState {
  prepareSentAt?: string
  thresholdSentAt?: string
  stopBlocked?: boolean
  waitNoticeSentAt?: string
  thresholdWindow?: WindowReading
  /** Each window at the last `Stop`, by label: where the next turn's growth is measured from (ADR-0032). */
  turnMark?: Record<string, { usedPercent: number; resetsAt: string }>
  turnUse?: Record<string, number[]>
  sessionId?: string
  transcriptPath?: string
}

export interface ReadyFile {
  runId: string
  at: string
  trigger: HandoffTrigger
  brief?: string
  briefSource?: 'agent' | 'user'
  window?: WindowReading
  to?: string
  sessionId?: string
  transcriptPath?: string
}

/**
 * The parent kept a session that waits for a reset at `until` (ADR-0018): it decided to wait, or the Host stopped at
 * its limit with no account to take over. `trigger` is what made the session ready; a `limit` one is cleared by the
 * hook at the next finished turn, since the Host has continued by then.
 */
export interface WaitingFile {
  runId: string
  until: string
  at: string
  trigger?: HandoffTrigger
  /** ADR-0157: the Orca Chat that waits, written again at every look for an account. */
  chat?: { account: string; sessionId: string; cwd?: string }
}

export interface ChainHop {
  ref: string
  startedAt: string
  runId?: string
  /** Initial `--name` title sideby injected for this hop, so an unchanged `--name` is told apart from `/rename` (ADR-0121). */
  injectedTitle?: string
  trigger?: HandoffTrigger
  briefSource?: 'agent' | 'sideby' | 'user'
  brief?: string
  window?: WindowReading
}

export interface ChainFile {
  hops: ChainHop[]
  title?: string
}

export const FILES = {
  plan: 'plan.json',
  ready: 'ready.json',
  request: 'request.json',
  waiting: 'waiting.json',
  chain: 'chain.json',
  wake: (id: string) => `wake-${id}.json`,
  run: (runId: string) => `run-${runId}.json`,
  /** `{ id }` of the run's current `IdleWatch` (ADR-0056): a later one replaces it, and the earlier one then ends. */
  watch: (runId: string) => `watch-${runId}.json`,
} as const

export function newId(): string {
  return `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
}

export function chainDir(stateDir: string, chain: string): string {
  return join(stateDir, 'handoffs', chain)
}

export async function ensureChainDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await chmod(dir, 0o700)
}

export function briefPath(dir: string, n: number, ref: string): string {
  return join(dir, `${n}-${ref.replace(/[^A-Za-z0-9._-]/g, '-')}.md`)
}

export async function readJsonFile<T>(path: string): Promise<T | null> {
  try {
    const v: unknown = JSON.parse(await readFile(path, 'utf8'))
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as T) : null
  } catch {
    return null
  }
}

/** ADR-0158: whether `ready` is still what the hook says, read at once so nothing happens between the look and a signal. */
export function stillReady(dir: string, ready: ReadyFile): boolean {
  try {
    const now = JSON.parse(readFileSync(join(dir, FILES.ready), 'utf8')) as ReadyFile
    return now.at === ready.at && now.trigger === ready.trigger
  } catch {
    return false
  }
}

export async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await writeFileAtomic(path, `${JSON.stringify(value, null, 2)}\n`, 0o600)
}

export async function requestHandoff(
  env: Readonly<Record<string, string | undefined>>,
  briefFile?: string,
  to?: string,
  now: Date = new Date(),
): Promise<(ReadyFile & { now: boolean }) | null> {
  const runId = env[HANDOFF_ENV.run]
  const dir = env[HANDOFF_ENV.dir]
  if (!runId || !dir) return null
  let brief: string | undefined
  if (briefFile) {
    brief = join(dir, `user-${runId}.md`)
    await writeFileAtomic(brief, await readFile(briefFile), 0o600)
  }
  const request: ReadyFile = {
    runId,
    at: now.toISOString(),
    trigger: 'manual',
    ...(brief ? { brief, briefSource: 'user' as const } : {}),
    ...(to ? { to } : {}),
  }
  const waiting = await readJsonFile<WaitingFile>(join(dir, FILES.waiting))
  if (waiting && waiting.runId === runId && Date.parse(waiting.until) > now.getTime()) {
    const state = (await readJsonFile<RunState>(join(dir, FILES.run(runId)))) ?? {}
    await writeJsonFile(join(dir, FILES.ready), {
      ...request,
      ...(state.sessionId ? { sessionId: state.sessionId } : {}),
      ...(state.transcriptPath ? { transcriptPath: state.transcriptPath } : {}),
    })
    return { ...request, now: true }
  }
  await writeJsonFile(join(dir, FILES.request), request)
  return { ...request, now: false }
}
