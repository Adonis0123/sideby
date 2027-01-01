// Entry for `sideby handoff-hook <family> <event>` (spec §3.17). A Host runs it on PostToolUse, Stop and
// StopFailure, and Claude also runs `IdleWatch` in the background after a Stop (ADR-0056), so it imports only Node
// built-ins and leaf modules: never the Runtime, a Family index or core/accounts.ts. It never fails the Host: any
// problem means no output and exit 0.
import { randomBytes } from 'node:crypto'
import { readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  BRIEF_DONE,
  dropRequest,
  FILES,
  HANDOFF_ENV,
  type PlanFile,
  putOutcome,
  type ReadyFile,
  type RunState,
  readJsonFile,
  setBriefAside,
  stoppedBy,
  type WaitingFile,
  withRequestLock,
  writeJsonFile,
} from '../core/handoff-chain.ts'
import { readStreamText } from '../core/leaf-util.ts'
import { resolvePaths } from '../core/paths.ts'
import { progressReminderTurn } from '../core/progress-state.ts'
import { openWindows } from '../core/quota-levels.ts'
import { claudeHookReader } from '../families/claude/handoff-hook.ts'
import { codexHookReader } from '../families/codex/handoff-hook.ts'
import { grokHookReader } from '../families/grok/handoff-hook.ts'
import type { Env, HandoffHookEvent, QuotaResult } from '../types.ts'
import { crossedWindow, firstMark, fullestWindow, recordTurn } from './levels.ts'
import {
  askedMessage,
  endTurnMessage,
  idleThresholdMessage,
  notifySequence,
  prepareMessage,
  sessionStartMessage,
  stopMessage,
  thresholdMessage,
  waitNotice,
} from './messages.ts'
import { field, type HookInput, type HookReader } from './reader.ts'

export const HOOK_COMMAND = 'sideby handoff-hook'

const READERS: Record<string, HookReader> = {
  claude: claudeHookReader,
  codex: codexHookReader,
  grok: grokHookReader,
}

export const HOOK_FAMILIES: readonly string[] = Object.keys(READERS)

const EVENTS = new Set<string>(['SessionStart', 'PostToolUse', 'Stop', 'StopFailure', 'IdleWatch'])

/** WHY: the Host waits for its hooks, so a lock somebody holds may not stop it for long. */
const LOCK_WAIT_MS = 1_500

export const WATCH_EVERY_MS = 15_000
export const WATCH_FOR_MS = (4 * 60 + 55) * 60_000

function readAll(stream: AsyncIterable<Uint8Array | string>): Promise<string> {
  return readStreamText(stream, { partialOnError: true })
}

const contextOutput = (text: string, hookEventName: 'SessionStart' | 'PostToolUse' = 'PostToolUse') => ({
  hookSpecificOutput: { hookEventName, additionalContext: text },
})
const blockOutput = (reason: string) => ({ decision: 'block', reason })

/** ADR-0157: the Account's open windows, from the plan where the parent keeps them (an Orca Claude Chat), else the Host's own. */
async function readWindows(plan: PlanFile | null, reader: HookReader, input: HookInput, env: Env, now: Date) {
  if (plan?.windows)
    return openWindows(
      { status: 'ok', windows: plan.windows, observedAt: plan.at, source: 'plan' } as QuotaResult,
      now,
    )
  return reader.windows ? reader.windows(input, env, now) : null
}

async function briefFinished(path: string, since: number): Promise<boolean> {
  try {
    if ((await stat(path)).mtimeMs <= since) return false
    return (await readFile(path, 'utf8')).includes(BRIEF_DONE)
  } catch {
    return false
  }
}

export async function decide(opts: {
  family: string
  event: HandoffHookEvent
  input: HookInput
  env: Env
  now: Date
}): Promise<{ output?: unknown }> {
  const { family, event, input, env, now } = opts
  const runId = env[HANDOFF_ENV.run]
  const dir = env[HANDOFF_ENV.dir]
  const reader = READERS[family]
  // WHY: the Family must match: Grok also runs the hooks in Claude's settings.
  if (!runId || !dir || env[HANDOFF_ENV.family] !== family || !reader) return {}
  // `IdleWatch` has its own entry; a `PostToolUse` inside a subagent or teammate (`agent_id`) would speak to that agent,
  // not the main conversation, so it says nothing and marks nothing sent (ADR-0056).
  if (event === 'IdleWatch') return {}
  if (event === 'PostToolUse' && field(input, 'agent_id', 'agentId')) return {}

  const plan = await readJsonFile<PlanFile>(join(dir, FILES.plan))
  const usable = plan && plan.runId === runId ? plan : null
  const runFile = join(dir, FILES.run(runId))
  const sessionId = field(input, 'session_id', 'sessionId')
  const readState = async () => (await readJsonFile<RunState>(runFile)) ?? {}
  const state = await readState()
  // WHY: a hook of the session before can come, or end, after `/clear` or `/resume` has put another in its place.
  const isPast = (s: RunState) =>
    event !== 'SessionStart' && Boolean(sessionId && s.past?.includes(sessionId))
  if (isPast(state)) return {}
  const transcriptPath = field(input, 'transcript_path', 'transcriptPath')
  const session = {
    ...(sessionId ? { sessionId } : {}),
    ...(transcriptPath ? { transcriptPath } : {}),
  }
  // WHY: the record belongs to the session id beside it; after `/clear` or `/resume` the earlier one is another task's.
  const save = async ({ transcriptPath: was, ...next }: RunState) => {
    if (isPast(await readState())) return
    await writeJsonFile(runFile, {
      ...next,
      ...(was && (!sessionId || next.sessionId === sessionId) ? { transcriptPath: was } : {}),
      ...session,
    })
  }
  const size = async () => (transcriptPath ? (await stat(transcriptPath).catch(() => null))?.size : undefined)
  let st: RunState =
    event === 'Stop' || event === 'StopFailure' ? { ...state, recordSize: await size() } : state
  const readyFile = join(dir, FILES.ready)
  const putReady = async (r: Omit<ReadyFile, 'runId' | 'at'>) => {
    // WHY: a Chat's session can work again and run out again before sideby has looked at the first limit (ADR-0157). What
    // the user asked for stays, with its Account and Brief.
    const first = await readJsonFile<ReadyFile>(readyFile)
    // WHY: a hook of a Host that ended can come late, and the run that took its place has files of its own by then.
    const current = await readJsonFile<PlanFile>(join(dir, FILES.plan))
    if ((current && (current.runId !== runId || current.over)) || isPast(await readState())) return
    if (first?.runId === runId && first.id && (r.halted || stoppedBy(r.trigger))) {
      const lost = Boolean(r.loginLost || r.trigger === 'login')
      // WHY: the parent may be picking an Account with what it read before; by `at` it sees that it has to look again.
      const more = !first.halted || (lost && !first.loginLost)
      return await writeJsonFile(readyFile, {
        ...first,
        halted: true,
        ...(st.recordSize !== undefined ? { recordSize: st.recordSize } : {}),
        ...(lost ? { loginLost: true } : {}),
        ...(more ? { at: now.toISOString() } : {}),
      })
    }
    // A sign-in that is gone is said even after a limit: the parent looks again before it ends the Host (ADR-0158).
    const later = usable?.chat || r.trigger === 'login'
    if (first?.runId === runId && !(later && stoppedBy(r.trigger) && stoppedBy(first.trigger))) return
    await writeJsonFile(readyFile, { ...r, ...session, runId, at: now.toISOString() })
  }
  const ready = async (r: Omit<ReadyFile, 'runId' | 'at'>) => {
    // WHY: a limit said only once has to be told, lock or no lock.
    if (!(await withRequestLock(dir, () => putReady(r), LOCK_WAIT_MS))) await putReady(r)
  }
  /**
   * ADR-0174: what the user asked for from outside, read under the lock so that it was not taken back meanwhile.
   * `act` says what to answer; undefined when there is none. Without the lock it stays: `handOverWhenIdle` and
   * `takeAsked` find it there.
   */
  const withAsked = async (act: (r: ReadyFile) => Promise<{ output?: unknown } | undefined>) => {
    const file = join(dir, FILES.request)
    if ((await readJsonFile<ReadyFile>(file))?.runId !== runId) return undefined
    const done = await withRequestLock(
      dir,
      async () => {
        const r = await readJsonFile<ReadyFile>(file)
        if (r?.runId !== runId) return undefined
        // WHY: this hook can be the late one of the session before, so it says nothing about a request for another.
        // Where that other one is really gone, `SessionStart` or the parent's own look ends it.
        if (r.id && r.sessionId && sessionId && r.sessionId !== sessionId) return undefined
        return act(r)
      },
      LOCK_WAIT_MS,
    )
    return done ? done.value : event === 'Stop' ? {} : undefined
  }

  if (event === 'SessionStart') {
    const ref = env.SIDEBY_ACCOUNT
    if (!ref || !usable) return {}
    // WHY: a list finds the session that took over by this id, also where no Quota is ever shown (ADR-0174).
    const before = sessionId && state.sessionId !== sessionId ? state.sessionId : undefined
    const past = (state.past ?? []).filter((id) => id !== sessionId)
    // WHY: only these two put another session in the same Host; the one before is then over.
    if (before && ['resume', 'clear'].includes(field(input, 'source') ?? '')) past.push(before)
    await save({
      ...state,
      past: past.slice(-20),
      ...(before ? { since: now.toISOString(), recordSize: undefined } : {}),
    })
    if (before) await setBriefAside(usable.brief)
    if (sessionId)
      await dropRequest(dir, 'session-changed', (r) =>
        Boolean(r.id && r.sessionId && r.runId === runId && r.sessionId !== sessionId),
      )
    const text = sessionStartMessage(ref, usable.brief, usable.chat === true)
    // WHY: not after `/clear` or a compaction: the task is under way by then.
    const source = field(input, 'source')
    const note = source === 'startup' || source === 'resume' ? usable.startNote : undefined
    return { output: contextOutput(note ? `${note}\n\n${text}` : text, 'SessionStart') }
  }

  const threshold = usable?.threshold ?? 95
  const levels = usable ?? { prepareAt: 80, threshold }
  const windows = await readWindows(usable, reader, input, env, now)
  const pressure = windows ? Math.max(0, ...windows.map((w) => w.usedPercent)) : null
  const ref = env.SIDEBY_ACCOUNT ?? family
  const waiting = usable?.decision === 'wait' && usable.until ? usable.until : undefined
  const keep = async (next: RunState) => {
    st = next
    await save(next)
  }
  const waitOutput = async () => {
    if (!waiting || pressure === null || pressure < threshold || st.waitNoticeSentAt) return undefined
    await keep({ ...st, waitNoticeSentAt: now.toISOString() })
    return { systemMessage: waitNotice(ref, waiting, pressure) }
  }

  if (event === 'StopFailure') {
    // WHY: kept past `ready.json`, which goes when nobody can take over; a handoff asked for later needs the session.
    await save(st)
    // WHY: without a plan nothing says whether this Account has a sign-in at all.
    const lost = usable && !usable.apiAccount && reader.loginLost?.(input, env)
    if (!lost && !reader.limitHit?.(input, pressure, threshold)) return {}
    const window = windows && !lost ? fullestWindow(windows) : undefined
    // WHY: the user has already said where this session goes, and no later turn would pick the request up (ADR-0174).
    const asked = await withAsked(async (r) => {
      if (!r.id) return undefined
      await putReady({
        ...r,
        trigger: 'manual',
        halted: true,
        ...(lost ? { loginLost: true as const } : {}),
        ...(window ? { window } : {}),
        ...(st.recordSize !== undefined ? { recordSize: st.recordSize } : {}),
      })
      await rm(join(dir, FILES.request), { force: true })
      return {}
    })
    if (asked) return asked
    await ready({ trigger: lost ? 'login' : 'limit', ...(window ? { window } : {}) })
    if (lost) return {}
    // WHY: the Host keeps only `terminalSequence` of a StopFailure hook's output.
    return waiting ? { output: { terminalSequence: notifySequence(waitNotice(ref, waiting)) } } : {}
  }

  if (event === 'Stop') {
    // WHY: Grok also fires Stop when the session ends; only a finished turn counts.
    const reason = field(input, 'reason')
    if (reason && reason !== 'end_turn') return {}
    if (sessionId && state.sessionId === sessionId) await save(st)
    // A turn a Progress Reminder started while the session waits on background work (spec §3.42, ADR-0076): handled so
    // that handing over goes as it would without the reminder. A record that is missing or late says no: an ordinary turn.
    const reminder =
      family === 'claude' &&
      (await progressReminderTurn(
        resolvePaths(env).stateDir,
        sessionId,
        field(input, 'prompt_id', 'promptId'),
      ))
    const waitingFile = join(dir, FILES.waiting)
    const held = await readJsonFile<WaitingFile>(waitingFile)
    if (held && held.runId === runId && stoppedBy(held.trigger)) await rm(waitingFile, { force: true })
    // WHY: a finished turn proves the sign-in works, also while the parent still picks (ADR-0158).
    const lost = await readJsonFile<ReadyFile>(readyFile)
    if (lost?.runId === runId && lost.trigger === 'login') await rm(readyFile, { force: true })
    const asked = await withAsked(async (request) => {
      const brief = request.askBrief && usable && usable.agentBrief !== false ? usable.brief : undefined
      const written = brief && (await briefFinished(brief, Date.parse(request.briefAskedAt ?? request.at)))
      if (brief && !written && !request.briefAskedAt) {
        await writeJsonFile(join(dir, FILES.request), { ...request, briefAskedAt: now.toISOString() })
        await putOutcome(dir, request.id, { state: 'writing' })
        return { output: blockOutput(askedMessage(brief)) }
      }
      await putReady({
        ...request,
        trigger: 'manual',
        ...(written ? { brief, briefSource: 'agent' as const } : {}),
      })
      await rm(join(dir, FILES.request), { force: true })
      return {}
    })
    if (asked) return asked
    if (!usable) return {}
    // The turn that just ended joins the window's recent turns before anything is judged (ADR-0032). A reminder's turn
    // does not: what the wait used counts toward the next real turn, as without reminders, so one wait is not cut into
    // small turns that would move the adaptive level later.
    if (windows && !reminder) await keep(recordTurn(st, windows))
    const notice = await waitOutput()
    if (notice) return { output: notice }
    const window = st.thresholdWindow ? { window: st.thresholdWindow } : {}
    if (st.thresholdSentAt && usable.agentBrief === false) {
      await ready({ trigger: 'threshold', ...window })
      return {}
    }
    if (st.thresholdSentAt) {
      // WHY: the session may have been told before another took its place, and then wrote about its own task.
      const told = Math.max(Date.parse(st.thresholdSentAt), Date.parse(st.since ?? '') || 0)
      if (await briefFinished(usable.brief, told))
        await ready({ trigger: 'threshold', brief: usable.brief, briefSource: 'agent', ...window })
      else if (
        !st.stopBlocked &&
        // WHY: a reminder's turn always has `stop_hook_active`, though nobody asked it for the Brief yet.
        (reminder || (input.stop_hook_active !== true && input.stopHookActive !== true))
      ) {
        await keep({ ...st, stopBlocked: true })
        return { output: blockOutput(stopMessage(usable.brief)) }
      } else await ready({ trigger: 'threshold', ...window })
      return {}
    }
    const crossed = windows ? crossedWindow(windows, levels, st) : undefined
    if (crossed && usable.decision === 'pick') {
      if (usable.agentBrief === false) {
        await ready({ trigger: 'threshold', window: crossed })
        return {}
      }
      await keep({ ...st, thresholdSentAt: now.toISOString(), thresholdWindow: crossed, stopBlocked: true })
      const text = reminder
        ? idleThresholdMessage(usable.brief, crossed)
        : thresholdMessage(usable.brief, crossed)
      return { output: blockOutput(text) }
    }
    return {}
  }

  if (!usable || windows === null || pressure === null) return {}
  const first = firstMark(st, windows)
  if (first) await keep(first)
  const notice = await waitOutput()
  if (notice) return { output: notice }
  const crossed = crossedWindow(windows, levels, st)
  if (crossed && usable.decision === 'pick' && !st.thresholdSentAt) {
    await keep({ ...st, thresholdSentAt: now.toISOString(), thresholdWindow: crossed })
    const text =
      usable.agentBrief === false ? endTurnMessage(crossed) : thresholdMessage(usable.brief, crossed)
    return { output: contextOutput(text) }
  }
  if (usable.agentBrief === false) return {}
  const top = fullestWindow(windows)
  if (top && pressure >= usable.prepareAt && !st.prepareSentAt && !st.thresholdSentAt) {
    await keep({ ...st, prepareSentAt: now.toISOString() })
    return { output: contextOutput(prepareMessage(usable.brief, top)) }
  }
  return {}
}

export interface IdleWatchOptions {
  family: string
  input: HookInput
  env: Env
  clock?: () => Date
  sleep?: (ms: number) => Promise<void>
  parentGone?: () => boolean
  everyMs?: number
  forMs?: number
  id?: string
}

/**
 * Claude's background `Stop` hook (spec §3.17 "主会话等后台任务时", ADR-0056). While the session waits on background
 * work, reads the Quota every 15 s; when a window reaches its Hand-over Level under a `pick` plan, marks the threshold
 * as sent and returns the message with exit 2, which wakes the session. Ends with exit 0 when a later `Stop` starts a
 * new watch, the run is over or handing over, the session handled the threshold itself, the parent is gone, or time
 * runs out. A `wait` or `none` plan never wakes the session.
 */
export async function idleWatch(o: IdleWatchOptions): Promise<{ exit: 0 | 2; message?: string }> {
  const { family, input, env } = o
  const runId = env[HANDOFF_ENV.run]
  const dir = env[HANDOFF_ENV.dir]
  const reader = READERS[family]
  if (family !== 'claude' || !runId || !dir || env[HANDOFF_ENV.family] !== family || !reader?.windows)
    return { exit: 0 }
  const clock = o.clock ?? (() => new Date())
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const parentGone = o.parentGone ?? (() => process.ppid === 1)
  const id = o.id ?? randomBytes(8).toString('hex')
  const watchFile = join(dir, FILES.watch(runId))
  const runFile = join(dir, FILES.run(runId))
  // WHY: before any early return, so an earlier Stop's watch ends even when this one has nothing to watch.
  await writeJsonFile(watchFile, { id })
  const tasks = input.background_tasks ?? input.backgroundTasks
  if (!Array.isArray(tasks) || tasks.length === 0) return { exit: 0 }

  const start = clock().getTime()
  for (;;) {
    await sleep(o.everyMs ?? WATCH_EVERY_MS)
    const now = clock()
    if (now.getTime() - start >= (o.forMs ?? WATCH_FOR_MS) || parentGone()) return { exit: 0 }
    if ((await readJsonFile<{ id?: string }>(watchFile))?.id !== id) return { exit: 0 }
    const plan = await readJsonFile<PlanFile>(join(dir, FILES.plan))
    if (!plan || plan.runId !== runId) return { exit: 0 }
    if (await readJsonFile<ReadyFile>(join(dir, FILES.ready))) return { exit: 0 }
    const state = (await readJsonFile<RunState>(runFile)) ?? {}
    if (state.thresholdSentAt) return { exit: 0 }
    if (plan.decision !== 'pick') continue
    const windows = await readWindows(plan, reader, input, env, now)
    const crossed = windows ? crossedWindow(windows, plan, state) : undefined
    if (!crossed) continue
    // WHY: read again right before marking: a turn may have handled the threshold meanwhile.
    const fresh = (await readJsonFile<RunState>(runFile)) ?? {}
    if (fresh.thresholdSentAt) return { exit: 0 }
    await writeJsonFile(runFile, { ...fresh, thresholdSentAt: now.toISOString(), thresholdWindow: crossed })
    const message =
      plan.agentBrief === false ? endTurnMessage(crossed) : idleThresholdMessage(plan.brief, crossed)
    return { exit: 2, message }
  }
}

export async function runHandoffHook(
  argv: readonly string[],
  env: Env,
  stdin: AsyncIterable<Uint8Array | string>,
  stdout: NodeJS.WritableStream,
  stderr: NodeJS.WritableStream = process.stderr,
  watch: Partial<IdleWatchOptions> = {},
): Promise<number> {
  if (argv[0] === '--check') {
    stdout.write('ok\n')
    return 0
  }
  try {
    const [family, event] = argv
    if (!family || !event || !EVENTS.has(event) || !env[HANDOFF_ENV.run]) return 0
    let input: unknown
    try {
      input = JSON.parse(await readAll(stdin))
    } catch {
      return 0
    }
    if (input === null || typeof input !== 'object' || Array.isArray(input)) return 0
    if (event === 'IdleWatch') {
      const w = await idleWatch({ ...watch, family, input: input as HookInput, env })
      if (w.exit === 2 && w.message) {
        stderr.write(`${w.message}\n`)
        return 2
      }
      return 0
    }
    const r = await decide({
      family,
      event: event as HandoffHookEvent,
      input: input as HookInput,
      env,
      now: new Date(),
    })
    if (r.output) stdout.write(`${JSON.stringify(r.output)}\n`)
  } catch {}
  return 0
}
