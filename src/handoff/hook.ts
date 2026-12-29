// Entry for `sideby handoff-hook <family> <event>` (spec §3.17). A Host runs it on PostToolUse, Stop and
// StopFailure, and Claude also runs `IdleWatch` in the background after a Stop (ADR-0056), so it imports only Node
// built-ins and leaf modules: never the Runtime, a Family index or core/accounts.ts. It never fails the Host: any
// problem means no output and exit 0.
import { randomBytes } from 'node:crypto'
import { readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  BRIEF_DONE,
  FILES,
  HANDOFF_ENV,
  type PlanFile,
  type ReadyFile,
  type RunState,
  readJsonFile,
  stoppedBy,
  type WaitingFile,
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

/** Families whose hooks this entry understands; only they can start a Handoff. */
export const HOOK_FAMILIES: readonly string[] = Object.keys(READERS)

const EVENTS = new Set<string>(['SessionStart', 'PostToolUse', 'Stop', 'StopFailure', 'IdleWatch'])

/** How often `IdleWatch` reads the Quota, and how long it watches at most: under its five-hour hook timeout. */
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

/** The session's Brief was written after `since` and ends finished (`BRIEF_DONE`, ADR-0032). */
async function briefFinished(path: string, since: number): Promise<boolean> {
  try {
    if ((await stat(path)).mtimeMs <= since) return false
    return (await readFile(path, 'utf8')).includes(BRIEF_DONE)
  } catch {
    return false
  }
}

/** What one hook call decided: output for the Host, and files to write. Separate from I/O for the tests. */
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
  // Not a run sideby started for a Handoff, or another Family's hook (Grok also runs Claude's settings hooks).
  if (!runId || !dir || env[HANDOFF_ENV.family] !== family || !reader) return {}
  // `IdleWatch` has its own entry; a `PostToolUse` inside a subagent or teammate (`agent_id`) would speak to that agent,
  // not the main conversation, so it says nothing and marks nothing sent (ADR-0056).
  if (event === 'IdleWatch') return {}
  if (event === 'PostToolUse' && field(input, 'agent_id', 'agentId')) return {}

  const plan = await readJsonFile<PlanFile>(join(dir, FILES.plan))
  const usable = plan && plan.runId === runId ? plan : null
  const runFile = join(dir, FILES.run(runId))
  const state = (await readJsonFile<RunState>(runFile)) ?? {}
  const sessionId = field(input, 'session_id', 'sessionId')
  const transcriptPath = field(input, 'transcript_path', 'transcriptPath')
  const session = {
    ...(sessionId ? { sessionId } : {}),
    ...(transcriptPath ? { transcriptPath } : {}),
  }
  const save = (next: RunState) => writeJsonFile(runFile, { ...next, ...session })
  const readyFile = join(dir, FILES.ready)
  const ready = async (r: Omit<ReadyFile, 'runId' | 'at'>) => {
    // WHY: a Chat's session can work again and run out again before sideby has looked at the first limit (ADR-0157). What
    // the user asked for stays, with its Account and Brief.
    const first = await readJsonFile<ReadyFile>(readyFile)
    // A sign-in that is gone is said even after a limit: the parent looks again before it ends the Host (ADR-0158).
    const later = usable?.chat || r.trigger === 'login'
    if (first && !(later && stoppedBy(r.trigger) && stoppedBy(first.trigger))) return
    await writeJsonFile(readyFile, { runId, at: now.toISOString(), ...session, ...r })
  }

  // The session learns it may move the task on when the user asks; without this it tells the user to start the
  // other account by hand.
  if (event === 'SessionStart') {
    const ref = env.SIDEBY_ACCOUNT
    if (!ref || !usable) return {}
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
  let st = state
  const keep = async (next: RunState) => {
    st = next
    await save(next)
  }
  // Once per run, shown to the user (not the model): sideby will wait for the reset, and how to move on now.
  const waitOutput = async () => {
    if (!waiting || pressure === null || pressure < threshold || st.waitNoticeSentAt) return undefined
    await keep({ ...st, waitNoticeSentAt: now.toISOString() })
    return { systemMessage: waitNotice(ref, waiting, pressure) }
  }

  if (event === 'StopFailure') {
    // WHY: kept past `ready.json`, which goes when nobody can take over; a handoff asked for later needs the session.
    await save(st)
    // WHY: without a plan nothing says whether this Account has a sign-in at all.
    if (usable && !usable.apiAccount && reader.loginLost?.(input, env)) {
      await ready({ trigger: 'login' })
      return {}
    }
    if (!reader.limitHit?.(input, pressure, threshold)) return {}
    const window = windows ? fullestWindow(windows) : undefined
    await ready({ trigger: 'limit', ...(window ? { window } : {}) })
    // The Host keeps only `terminalSequence` of a StopFailure hook's output.
    return waiting ? { output: { terminalSequence: notifySequence(waitNotice(ref, waiting)) } } : {}
  }

  if (event === 'Stop') {
    // Grok also fires Stop when the session ends; only a finished turn counts.
    const reason = field(input, 'reason')
    if (reason && reason !== 'end_turn') return {}
    // A turn a Progress Reminder started while the session waits on background work (spec §3.42, ADR-0076): handled so
    // that handing over goes as it would without the reminder. A record that is missing or late says no: an ordinary turn.
    const reminder =
      family === 'claude' &&
      (await progressReminderTurn(
        resolvePaths(env).stateDir,
        sessionId,
        field(input, 'prompt_id', 'promptId'),
      ))
    // A finished turn means a Host kept at its limit has continued: a later `handoff ready` waits for the turn again.
    const waitingFile = join(dir, FILES.waiting)
    const held = await readJsonFile<WaitingFile>(waitingFile)
    if (held && held.runId === runId && stoppedBy(held.trigger)) await rm(waitingFile, { force: true })
    // WHY: a finished turn proves the sign-in works, also while the parent still picks (ADR-0158).
    const lost = await readJsonFile<ReadyFile>(readyFile)
    if (lost?.runId === runId && lost.trigger === 'login') await rm(readyFile, { force: true })
    const request = await readJsonFile<ReadyFile>(join(dir, FILES.request))
    if (request && request.runId === runId) {
      await ready({ ...request, trigger: 'manual' })
      await rm(join(dir, FILES.request), { force: true })
      return {}
    }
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
      if (await briefFinished(usable.brief, Date.parse(st.thresholdSentAt)))
        await ready({ trigger: 'threshold', brief: usable.brief, briefSource: 'agent', ...window })
      // A reminder's turn always has `stop_hook_active` (a hook woke it), but nobody asked it for the Brief yet: hold
      // it once like an ordinary turn instead of handing over without the agent's Brief.
      else if (
        !st.stopBlocked &&
        (reminder || (input.stop_hook_active !== true && input.stopHookActive !== true))
      ) {
        await keep({ ...st, stopBlocked: true })
        return { output: blockOutput(stopMessage(usable.brief)) }
      } else await ready({ trigger: 'threshold', ...window })
      return {}
    }
    // A turn without tool calls: the level is first reached here.
    const crossed = windows ? crossedWindow(windows, levels, st) : undefined
    if (crossed && usable.decision === 'pick') {
      if (usable.agentBrief === false) {
        await ready({ trigger: 'threshold', window: crossed })
        return {}
      }
      await keep({ ...st, thresholdSentAt: now.toISOString(), thresholdWindow: crossed, stopBlocked: true })
      // A reminder's turn ends while background work runs: the message IdleWatch would have sent.
      const text = reminder
        ? idleThresholdMessage(usable.brief, crossed)
        : thresholdMessage(usable.brief, crossed)
      return { output: blockOutput(text) }
    }
    return {}
  }

  // PostToolUse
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
  /** Replaced in tests; the defaults are the clock, a real wait, and whether the parent is gone (`ppid` 1). */
  clock?: () => Date
  sleep?: (ms: number) => Promise<void>
  parentGone?: () => boolean
  everyMs?: number
  forMs?: number
  /** This watch's id in `watch-<run>.json`; random by default. */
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
  // Only Claude Code can wake an idle session from a hook.
  if (family !== 'claude' || !runId || !dir || env[HANDOFF_ENV.family] !== family || !reader?.windows)
    return { exit: 0 }
  const clock = o.clock ?? (() => new Date())
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const parentGone = o.parentGone ?? (() => process.ppid === 1)
  const id = o.id ?? randomBytes(8).toString('hex')
  const watchFile = join(dir, FILES.watch(runId))
  const runFile = join(dir, FILES.run(runId))
  // Written first, so a watch left by an earlier Stop ends even when this one has nothing to watch.
  await writeJsonFile(watchFile, { id })
  const tasks = input.background_tasks ?? input.backgroundTasks
  if (!Array.isArray(tasks) || tasks.length === 0) return { exit: 0 }

  const start = clock().getTime()
  for (;;) {
    // The Stop that started this watch judged the Quota itself; the first reading comes one interval later.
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
    // Read again just before marking, so a turn that handled the threshold meanwhile is neither repeated nor undone.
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
  // `sideby run` asks this first, so an older sideby on PATH without the hook entry is caught before any hook runs.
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
      // Exit 2 wakes the session (asyncRewake), which shows stderr to the model.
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
  } catch {
    // never fail the Host
  }
  return 0
}
