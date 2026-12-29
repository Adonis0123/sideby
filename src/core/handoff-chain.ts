// The files one Handoff chain keeps under `<state>/handoffs/<chain>/` (spec §3.17). The handoff hook runs on every
// tool call, so this module imports only Node built-ins and leaf modules (never the Runtime or a Family index).
// The parent `sideby run` writes `plan.json`, `chain.json` and, while a session waits for a reset, `waiting.json`; the
// hook writes `run-<id>.json`, `ready.json` and, for Claude's background `IdleWatch`, `watch-<id>.json`; `sideby
// handoff ready` writes `request.json` (`ready.json` while the session waits). Every file is mode 600 in a mode 700 directory.
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chmod, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { QuotaWindow } from '../types.ts'
import { writeFileAtomic } from './fs-safe.ts'

/** Environment sideby sets for a Host run that may start a Handoff. The hook does nothing without all three. */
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

/** One Quota window as the hook read it: which window, how full, when it resets. */
export interface WindowReading {
  /** `5h`, `7d` or `<n>m`, as `QuotaWindow.label`. */
  label: string
  usedPercent: number
  resetsAt: string
}

/** What the parent decided the next Handoff would do, refreshed while the Host runs. */
export interface PlanFile {
  /** The run this plan is for; a plan left by an earlier hop of the chain is ignored. */
  runId: string
  /** Where this run's session writes its Handoff Brief. */
  brief: string
  at: string
  decision: 'pick' | 'wait' | 'none'
  pick?: string
  /** For `wait`: when the full window resets and the session goes on by itself. */
  until?: string
  prepareAt: number
  threshold: number
  /** Each window hands over at its own pace (ADR-0032); missing (an older parent) means every window uses `threshold`. */
  adaptive?: boolean
  /** False when the session cannot write its Brief: no preparing step, and the threshold only ends the turn. */
  agentBrief?: boolean
  /** The parent reads `to` from a manual request; a parent from before 0.9.3 does not write it and ignores `to`. */
  acceptsTo?: true
  /** ADR-0158: the run is in an API Account, which has no sign-in to lose. */
  apiAccount?: true
  /** ADR-0157: this run is an Orca Claude Chat, which moves only between Accounts of its Family. */
  chat?: true
  /** An Orca Claude Chat's Quota, read by the parent: Claude Code runs no status line there (ADR-0157). */
  windows?: QuotaWindow[]
  /** What the first session of a Chat's next Account is told at its start (ADR-0157). */
  startNote?: string
  /** The model this run's arguments name, so a manual request previews the same pick (ADR-0145). */
  model?: string
}

/** What the hook already did in one run. */
export interface RunState {
  prepareSentAt?: string
  thresholdSentAt?: string
  stopBlocked?: boolean
  /** The user was told this run waits for a reset instead of moving on (ADR-0018). */
  waitNoticeSentAt?: string
  /** The window that reached its Hand-over Level, when the threshold message went out. */
  thresholdWindow?: WindowReading
  /** Each window at the last `Stop`, by label: where the next turn's growth is measured from (ADR-0032). */
  turnMark?: Record<string, { usedPercent: number; resetsAt: string }>
  /** Each window's growth in the run's last finished turns, newest last, by label. */
  turnUse?: Record<string, number[]>
  sessionId?: string
  transcriptPath?: string
}

/** The run is ready to hand off; written by the hook (`ready.json`), or asked for by `sideby handoff ready`. */
export interface ReadyFile {
  runId: string
  at: string
  trigger: HandoffTrigger
  /** The Brief file, when the session or the user wrote one. */
  brief?: string
  briefSource?: 'agent' | 'user'
  /** The window that started a `threshold` or `limit` Handoff. */
  window?: WindowReading
  /** `sideby handoff ready --to`: the Account ref to hand over to. */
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
  /** Run id of this hop when sideby injected an initial `--name` title (ADR-0121). */
  runId?: string
  /** Initial `--name` title sideby injected for this hop, so an unchanged `--name` is told apart from `/rename` (ADR-0121). */
  injectedTitle?: string
  /** How this hop ended, when it handed off. */
  trigger?: HandoffTrigger
  briefSource?: 'agent' | 'sideby' | 'user'
  brief?: string
  /** The window that started the Handoff, when the Quota did. */
  window?: WindowReading
}

export interface ChainFile {
  hops: ChainHop[]
  /** Canonical task title carried across hops (ADR-0121). */
  title?: string
}

export const FILES = {
  plan: 'plan.json',
  ready: 'ready.json',
  request: 'request.json',
  waiting: 'waiting.json',
  chain: 'chain.json',
  /** ADR-0157: what Orca answered to the message that wakes a Chat. */
  wake: (id: string) => `wake-${id}.json`,
  run: (runId: string) => `run-${runId}.json`,
  /** `{ id }` of the run's current `IdleWatch` (ADR-0056): a later one replaces it, and the earlier one then ends. */
  watch: (runId: string) => `watch-${runId}.json`,
} as const

/** A short random id for a chain or a run: safe in file names and environment values. */
export function newId(): string {
  return `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
}

export function chainDir(stateDir: string, chain: string): string {
  return join(stateDir, 'handoffs', chain)
}

/** Creates the chain directory (and its parents) and makes sure it is mode 700. */
export async function ensureChainDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await chmod(dir, 0o700)
}

/** `<dir>/<n>-<ref>.md`, with the ref's `:` made safe for file names (`claude:001` → `claude-001`). */
export function briefPath(dir: string, n: number, ref: string): string {
  return join(dir, `${n}-${ref.replace(/[^A-Za-z0-9._-]/g, '-')}.md`)
}

/** The parsed JSON object in `path`, or null when it is missing, unreadable or not a JSON object. */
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

/**
 * `sideby handoff ready` (spec §3.17): asks the parent to hand over after this turn. Works only inside a run sideby
 * started with Auto Handoff; `briefFile`, when given, is copied into the chain directory (mode 600); `to` is the
 * Account ref to hand over to. While the session waits for a reset (`waiting.json`: the parent chose to wait, or the
 * Host stopped at its limit with no account to take over; typed as `! sideby handoff ready`), no turn will end to pick
 * up a request, so it writes `ready.json` at once (`now`).
 * Returns the request, or null outside such a run.
 */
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
