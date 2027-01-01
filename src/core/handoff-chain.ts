import { randomBytes } from 'node:crypto'
import { readFileSync, watch } from 'node:fs'
import { chmod, link, mkdir, readFile, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import type { QuotaWindow } from '../types.ts'
import { UserError } from './errors.ts'
import { writeFileAtomic } from './fs-safe.ts'
import { takeFileLock } from './lock.ts'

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
  /** ADR-0174: the parent acts on a request made from outside the session, and writes its outcome. */
  acceptsAsk?: true
  /** The `sideby run` beside the session: a request it never got to is over when it is gone (ADR-0174). */
  over?: true
  pid?: number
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
  /** ADR-0174: how long the record was when the last turn ended (`toldSince`). */
  recordSize?: number
  /** ADR-0174: when this session took the place of another in the same Host; an older Brief is about that one's task. */
  since?: string
  /** ADR-0174: the sessions before it, whose late hooks say nothing about this one. */
  past?: string[]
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
  /** ADR-0174: set for a request made from outside the session; its outcome carries the same id. */
  id?: string
  /** ADR-0174: the user picked `to` from a list that named the risk. */
  byUser?: true
  /** ADR-0174: the session writes the Brief before it hands over. */
  askBrief?: true
  briefAskedAt?: string
  /** ADR-0174: made while no turn ran, so the parent looks again that none began before it ends the Host. */
  now?: boolean
  /** ADR-0174: sideby's own message waits for a yes in the session, which then "needs the user" for nothing else. */
  held?: true
  /** ADR-0174: no turn runs, and whoever asked is still telling the session; `handOverWhenIdle` leaves it alone. */
  asking?: true
  /** ADR-0174: its Host stopped at a limit or a lost sign-in, so what it shows then is no question of the task. */
  halted?: true
  /** ADR-0174: the user would not wait for the Brief, and the turn that writes it may be cut. */
  cut?: true
  /**
   * ADR-0174: an AI may have asked, so `to` has to be one the Handoff Rules allow. With `byUser` it came from
   * `/handover` in the session itself, and only the two rules about who may be picked unwatched are left out.
   */
  byAi?: true
  loginLost?: true
  /** ADR-0174: `RunState.recordSize` of a session that stopped. */
  recordSize?: number
}

/** ADR-0174: how far a request from outside the session got. `done`: the next Account's Host started. */
export type OutcomeState = 'requested' | 'writing' | 'starting' | 'done' | 'refused' | 'failed' | 'cancelled'

export interface OutcomeFile {
  id: string
  at: string
  state: OutcomeState
  from: string
  to?: string
  sessionId?: string
  title?: string
  brief?: string
  detail?: string
  chat?: string
  next?: 'message'
  /** ADR-0174: sideby cannot see whether a turn runs, so it hands over after the next one that ends. */
  waits?: 'next-turn'
  reason?:
    | 'ended-early'
    | 'cannot-start'
    | 'did-not-exit'
    | 'send-message'
    | 'session-ended'
    | 'session-changed'
  command?: string
  pid?: number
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
  lock: 'request.lock',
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

/** ADR-0174: one small folder, so that a list of sessions reads it at every refresh without looking at every chain. */
export const outcomesDir = (stateDir: string): string => join(stateDir, 'handoff', 'asks')
export const ASK_ID = /^[a-z0-9]+-[0-9a-f]{8}$/

/**
 * ADR-0174: the request, its `ready.json` and its outcome change together, and the surfaces, the Host's hooks and the
 * parent all change them. Null when the lock is not free in time. It is not reentrant.
 */
export async function withRequestLock<T>(
  dir: string,
  work: () => Promise<T>,
  waitMs = 5_000,
): Promise<{ value: T } | null> {
  const release = await takeFileLock(join(dir, FILES.lock), {
    staleMs: 10_000,
    beatMs: 2_000,
    wait: { timeoutMs: waitMs, pollMs: 25 },
  }).catch(() => null)
  if (!release) return null
  try {
    return { value: await work() }
  } finally {
    await release().catch(() => {})
  }
}

const AFTER: Record<OutcomeState, readonly OutcomeState[]> = {
  requested: ['requested', 'writing', 'starting', 'done', 'refused', 'failed', 'cancelled'],
  writing: ['writing', 'starting', 'done', 'refused', 'failed', 'cancelled'],
  starting: ['starting', 'done', 'refused', 'failed', 'cancelled'],
  // WHY: a Host that started can still end at once, and a Chat then goes on in yet another Account.
  done: ['done', 'failed'],
  // WHY: the Chat goes on with the message the user was asked to send.
  failed: ['done'],
  refused: [],
  cancelled: [],
}

const outcomeFile = (dir: string, id: string) => join(outcomesDir(dirname(dirname(dir))), `${id}.json`)

/** ADR-0174: only inside `withRequestLock`. An outcome never goes back to an earlier state. */
export async function putOutcome(
  dir: string,
  id: string | undefined,
  next: Partial<OutcomeFile> & { state: OutcomeState },
): Promise<void> {
  if (!id || !ASK_ID.test(id)) return
  try {
    const now = await readJsonFile<OutcomeFile>(outcomeFile(dir, id))
    if (now?.id !== id || !AFTER[now.state]?.includes(next.state)) return
    if (now.state === 'failed' && now.reason !== 'send-message' && now.next !== 'message') return
    const { waits: _waits, reason: _reason, detail: _detail, next: _next, ...kept } = now
    await writeJsonFile(outcomeFile(dir, id), {
      ...(next.state === now.state ? now : kept),
      ...next,
      id,
      at: new Date().toISOString(),
    })
  } catch {
    // WHY: it only informs; a full disk must not stop the handoff itself.
  }
}

/** ADR-0174: moves the outcome of request `id`, made for the chain in `dir`, on. */
export async function setOutcome(
  dir: string,
  id: string | undefined,
  next: Partial<OutcomeFile> & { state: OutcomeState },
): Promise<void> {
  if (id) await withRequestLock(dir, () => putOutcome(dir, id, next)).catch(() => null)
}

/** ADR-0174: ends what was asked of a session that is over, or is another one now. */
export async function dropRequest(
  dir: string,
  reason: 'session-ended' | 'session-changed',
  /** WHY: a run can have another request by now, so what ends is named, and compared inside the lock. */
  which: (r: ReadyFile) => boolean = () => true,
): Promise<void> {
  await withRequestLock(dir, async () => {
    for (const name of [FILES.request, FILES.ready]) {
      const r = await readJsonFile<ReadyFile>(join(dir, name))
      if (!r || !which(r)) continue
      await rm(join(dir, name), { force: true })
      const now = r.id && ASK_ID.test(r.id) ? await readJsonFile<OutcomeFile>(outcomeFile(dir, r.id)) : null
      // WHY: one that is starting goes on in the next Account, whatever its old files say.
      if (now?.state === 'requested' || now?.state === 'writing')
        await putOutcome(dir, r.id, { state: 'refused', reason })
    }
  }).catch(() => null)
}

/**
 * ADR-0174: writes `ready.json` for what was asked, unless one is there. WHY: a hook has to say a limit or a lost
 * sign-in also without the lock, so a look before the write is not enough; that one then takes the request along.
 */
export async function putNewReady(dir: string, ready: ReadyFile): Promise<boolean> {
  const at = join(dir, FILES.ready)
  const there = await readJsonFile<ReadyFile>(at)
  if (there && there.runId !== ready.runId) await rm(at, { force: true })
  const made = `${at}.${newId()}`
  try {
    await writeJsonFile(made, ready)
    await link(made, at)
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw err
  } finally {
    await rm(made, { force: true })
  }
}

/** ADR-0174: the Host of run `runId` has ended, and a request that still comes for it is refused. */
export async function closeRun(dir: string, runId: string): Promise<void> {
  await withRequestLock(dir, async () => {
    const plan = await readJsonFile<PlanFile>(join(dir, FILES.plan))
    if (plan?.runId === runId) await writeJsonFile(join(dir, FILES.plan), { ...plan, over: true })
  }).catch(() => null)
}

/** ADR-0174: what was written to a run's Brief for another task or a request taken back must not be handed over. */
export async function setBriefAside(brief: string): Promise<void> {
  await rename(brief, brief.replace(/\.md$/, `-${newId()}.md`)).catch(() => {})
}

const sameAsk = (a: ReadyFile | null, b: ReadyFile) => a?.id === b.id && a?.runId === b.runId

/** ADR-0174: a turn began after the session was ready, so what was asked waits for the end of that one again. */
export async function askAgain(dir: string, ready: ReadyFile): Promise<void> {
  await withRequestLock(dir, async () => {
    const r = await readJsonFile<ReadyFile>(join(dir, FILES.ready))
    if (!r || !sameAsk(r, ready)) return
    await writeJsonFile(join(dir, FILES.request), {
      ...r,
      now: undefined,
      cut: undefined,
      held: undefined,
      // WHY: it works again, so neither the limit nor the lost sign-in holds any more.
      halted: undefined,
      loginLost: undefined,
      recordSize: undefined,
      brief: undefined,
      briefSource: undefined,
      briefAskedAt: undefined,
    } satisfies ReadyFile)
    await rm(join(dir, FILES.ready), { force: true })
  }).catch(() => null)
}

/**
 * ADR-0174: a limit or a lost sign-in ends the session's turns, so a request still waiting for one goes with it, to
 * where the user said.
 */
export async function takeAsked(dir: string, ready: ReadyFile): Promise<ReadyFile> {
  if (ready.id || !stoppedBy(ready.trigger)) return ready
  const taken = await withRequestLock(dir, async () => {
    const r = await readJsonFile<ReadyFile>(join(dir, FILES.request))
    const now = await readJsonFile<ReadyFile>(join(dir, FILES.ready))
    if (!r?.id || r.runId !== ready.runId || now?.at !== ready.at) return ready
    if (r.sessionId && ready.sessionId && r.sessionId !== ready.sessionId) {
      await rm(join(dir, FILES.request), { force: true })
      await putOutcome(dir, r.id, { state: 'refused', reason: 'session-changed' })
      return ready
    }
    const both: ReadyFile = {
      ...r,
      ...ready,
      ...(r.to ? { to: r.to } : {}),
      trigger: 'manual',
      halted: true,
      ...(ready.trigger === 'login' ? { loginLost: true as const } : {}),
    }
    await writeJsonFile(join(dir, FILES.ready), both)
    await rm(join(dir, FILES.request), { force: true })
    return both
  }).catch(() => null)
  return taken?.value ?? ready
}

const IDLE_EVERY_MS = 60_000

/**
 * ADR-0174: hands over a session whose request waits for the end of a turn when no turn runs. The last one can end just
 * before the request is written, and no Stop comes then. Looks often in the first minute after a request appears and
 * then once a minute, only while one waits, until the returned function is called. A request for a session that is no longer there
 * ends.
 */
export function handOverWhenIdle(
  dir: string,
  runId: string,
  look: () => Promise<'idle' | 'gone' | 'other'>,
  waits = { looks: [1_500, 3_000, 6_000, 10_000, 15_000, 20_000], again: 700 },
): () => void {
  let stopped = false
  let looking = false
  let missed = false
  const waiting = async (): Promise<ReadyFile | undefined> => {
    const r = await readJsonFile<ReadyFile>(join(dir, FILES.request))
    if (stopped || r?.runId !== runId || !r.id) return undefined
    // WHY: a session that was told writes its Brief, and one being told is not late yet.
    const told = r.briefAskedAt ?? (r.asking ? r.at : undefined)
    return told && Date.now() - Date.parse(told) < IDLE_EVERY_MS ? undefined : r
  }
  const check = async (after: readonly number[]) => {
    if (looking) {
      missed = true
      return
    }
    looking = true
    missed = false
    try {
      for (const ms of after) {
        await pause(ms)
        const r = await waiting()
        if (!r) return
        const first = await look()
        if (first === 'other') continue
        await pause(waits.again)
        if (stopped || (await look()) !== first) continue
        if (first === 'gone') return await dropRequest(dir, 'session-changed', (x) => sameAsk(x, r))
        await withRequestLock(dir, async () => {
          const now = await waiting()
          if (!now || !sameAsk(now, r)) return
          const { askBrief: _ask, asking: _asking, ...rest } = now
          const ready = { ...rest, at: new Date().toISOString(), now: true }
          if (await putNewReady(dir, ready)) await rm(join(dir, FILES.request), { force: true })
        })
        return
      }
    } catch {
      // WHY: the next look tries again; it must never end the session it runs beside.
    } finally {
      looking = false
    }
    // WHY: a request can come back just as the last look found none, and no other event follows.
    if (missed && !stopped) void check(waits.looks)
  }
  let watcher: ReturnType<typeof watch> | undefined
  try {
    watcher = watch(dir, (_event, name) => {
      if (name === FILES.request) void check(waits.looks)
    })
    watcher.on('error', () => {})
    watcher.unref()
  } catch {}
  const timer = setInterval(() => void check([0]), IDLE_EVERY_MS)
  timer.unref()
  return () => {
    stopped = true
    clearInterval(timer)
    watcher?.close()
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
  const made = await withRequestLock(dir, async () => {
    const plan = await readJsonFile<PlanFile>(join(dir, FILES.plan))
    if (plan && (plan.runId !== runId || plan.over))
      throw new UserError('this session has already ended or was handed over; nothing was changed', {
        code: 'run-ended',
      })
    for (const name of [FILES.request, FILES.ready]) {
      const r = await readJsonFile<ReadyFile>(join(dir, name))
      if (r?.runId === runId && r.id)
        throw new UserError(
          `the user already asked for this session to go on in ${r.to ?? 'the next account'}; end your turn and it does`,
          { code: 'already-asked' },
        )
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
  })
  if (!made)
    throw new UserError('another hand-over of this session is being saved; try again', { code: 'busy' })
  return made.value
}
