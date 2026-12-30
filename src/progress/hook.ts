// WHY: ADR-0076. Runs after every turn, so it imports only Node built-ins and leaf modules, not the Runtime,
// a Family index or core/accounts.ts. Any problem means no output and exit 0; exit 2 wakes the session.
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import type { DesktopPresenceProbe } from '../core/desktop-presence.ts'
import { FILES, HANDOFF_ENV, type ReadyFile, type RunState, readJsonFile } from '../core/handoff-chain.ts'
import { readStreamText } from '../core/leaf-util.ts'
import { resolvePaths } from '../core/paths.ts'
import {
  hashOf,
  markWatchWoken,
  newerPrompt,
  progressReminderTurn,
  readProgressEvery,
  readPromptRecord,
  readWatch,
  writePromptRecord,
  writeWatch,
} from '../core/progress-state.ts'
import { PROGRESS_MARK, progressWakeUp } from '../core/prompt-origin.ts'
import { sessionUnattended } from '../core/unattended-attended.ts'
import { UNATTENDED_ENV } from '../core/unattended-state.ts'

type Env = Record<string, string | undefined>

export const CHECK_EVERY_MS = 60_000
export const WATCH_FOR_MS = (4 * 60 + 55) * 60_000
const STDIN_MAX = 8 * 1024 * 1024
const STDIN_WAIT_MS = 5000
const TASKS_NAMED = 5
const DESCRIPTION_MAX = 80

export interface ProgressHookDeps {
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
  parentGone?: () => boolean
  id?: string
  entered?: Date
  checkEveryMs?: number
  lockWait?: { timeoutMs: number; pollMs: number }
  beforeWake?: () => Promise<void>
  beforeLock?: () => Promise<void>
  probeDesktop?: DesktopPresenceProbe
}

type Input = AsyncIterable<string | Uint8Array> | string

function readInput(input: Input): Promise<string> {
  return readStreamText(input, { maxBytes: STDIN_MAX, onOverflow: 'empty', timeoutMs: STDIN_WAIT_MS })
}

async function parseInput(input: Input): Promise<Record<string, unknown> | undefined> {
  try {
    const v = JSON.parse(await readInput(input)) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const iso = (ms: number) => new Date(ms).toISOString()

async function notePrompt(env: Env, input: Input, now: Date): Promise<void> {
  const v = await parseInput(input)
  if (!v || v.agent_id !== undefined) return
  const sessionId = str(v.session_id)
  const promptId = str(v.prompt_id)
  if (!sessionId || !promptId) return
  const paths = resolvePaths(env)
  if ((await readProgressEvery(paths.configFile, env)) === undefined) return
  const prompt = typeof v.prompt === 'string' ? v.prompt : ''
  await writePromptRecord(
    paths.stateDir,
    sessionId,
    { at: now.toISOString(), prompt: hashOf(promptId), reminder: progressWakeUp(prompt) },
    now,
  )
}

function clean(s: string, max: number): string {
  const one = [...s]
    .map((ch) => (ch < ' ' || ch === '\u007f' || ch === '"' || ch === '`' ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

export function taskList(tasks: readonly unknown[]): string {
  const named = tasks.slice(0, TASKS_NAMED).map((t) => {
    const r = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>
    const kind =
      r.type === 'shell'
        ? 'command'
        : r.type === 'subagent'
          ? 'subagent'
          : typeof r.type === 'string' && r.type
            ? clean(r.type, 20)
            : 'task'
    const what = typeof r.description === 'string' ? clean(r.description, DESCRIPTION_MAX) : ''
    return what ? `${kind} "${what}"` : kind
  })
  const more = tasks.length > TASKS_NAMED ? `; and ${tasks.length - TASKS_NAMED} more` : ''
  return `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}: ${named.join('; ')}${more}`
}

const hhmm = (ms: number) => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function reminderMessage(o: {
  tasks: readonly unknown[]
  since: string
  now: Date
  every: number
}): string {
  const since = Date.parse(o.since)
  const minutes = Math.max(1, Math.round((o.now.getTime() - since) / 60_000))
  return [
    `${PROGRESS_MARK} you are waiting on background work (${taskList(o.tasks)}), since ${hhmm(since)}, ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} as of this reminder.`,
    'Tell the user, in the language they write in, in one or two sentences what you are waiting for, how long it has been, and whether there is new output (look only if that is quick), then end your turn.',
    'Do not start new work or stop the tasks.',
    `sideby sends this every ${o.every} ${o.every === 1 ? 'minute' : 'minutes'} while background work runs; if the user asks how to stop it, the command is \`sideby progress off\`.`,
  ].join(' ')
}

async function handingOver(env: Env): Promise<boolean> {
  const runId = env[HANDOFF_ENV.run]
  const dir = env[HANDOFF_ENV.dir]
  if (!runId || !dir) return false
  if (await readJsonFile<ReadyFile>(join(dir, FILES.ready))) return true
  return Boolean((await readJsonFile<RunState>(join(dir, FILES.run(runId))))?.thresholdSentAt)
}

export async function watchWhileWaiting(
  input: Record<string, unknown>,
  env: Env,
  deps: ProgressHookDeps = {},
): Promise<{ exit: 0 | 2; message?: string }> {
  const clock = deps.now ?? (() => new Date())
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const startPpid = process.ppid
  const parentGone = deps.parentGone ?? (() => process.ppid !== startPpid || process.ppid === 1)
  const checkEvery = deps.checkEveryMs ?? CHECK_EVERY_MS
  const sessionId = str(input.session_id)
  if (!sessionId) return { exit: 0 }
  const promptId = str(input.prompt_id)
  const paths = resolvePaths(env)
  const start = clock().getTime()
  const stopAt = deps.entered ? deps.entered.getTime() : start
  const prev = await readWatch(paths.stateDir, sessionId)
  const afterReminder = await progressReminderTurn(paths.stateDir, sessionId, promptId)
  const since = afterReminder && prev ? prev.since : iso(start)
  const id = deps.id ?? randomBytes(8).toString('hex')
  // WHY: written before the checks below, so an earlier Stop's watch ends even when this one has none.
  if (!(await writeWatch(paths.stateDir, sessionId, { id, since, at: iso(stopAt) }, deps))) return { exit: 0 }
  const tasks = input.background_tasks
  if (!Array.isArray(tasks) || tasks.length === 0) return { exit: 0 }
  let every = await readProgressEvery(paths.configFile, env)
  if (every === undefined) return { exit: 0 }
  const ownPrompt = promptId ? hashOf(promptId) : undefined
  let base = start
  for (;;) {
    const wait = Math.min(checkEvery, Math.max(1000, base + every * 60_000 - clock().getTime()))
    await sleep(wait)
    const now = clock()
    const t = now.getTime()
    if (t - start >= WATCH_FOR_MS || parentGone()) return { exit: 0 }
    if ((await readWatch(paths.stateDir, sessionId))?.id !== id) return { exit: 0 }
    if (newerPrompt(await readPromptRecord(paths.stateDir, sessionId), ownPrompt, stopAt)) return { exit: 0 }
    every = await readProgressEvery(paths.configFile, env)
    if (every === undefined) return { exit: 0 }
    if (await handingOver(env)) return { exit: 0 }
    if (t - base < every * 60_000) continue
    let quiet = true
    try {
      quiet = (
        await sessionUnattended({
          stateDir: paths.stateDir,
          configFile: paths.configFile,
          session: env[UNATTENDED_ENV] === '1',
          sessionId,
          now,
          env,
          ...(deps.probeDesktop ? { probeDesktop: deps.probeDesktop } : {}),
        })
      ).on
    } catch {}
    if (quiet) {
      base = t
      continue
    }
    // WHY: checked again under the session's lock: a Stop or prompt that came meanwhile must drop this one.
    const hook = {
      turn: { ...(ownPrompt ? { prompt: ownPrompt } : {}), stopAt },
      ...(deps.beforeWake ? { beforeWrite: deps.beforeWake } : {}),
    }
    await deps.beforeLock?.()
    if (!(await markWatchWoken(paths.stateDir, sessionId, id, now, hook))) return { exit: 0 }
    return { exit: 2, message: reminderMessage({ tasks, since, now, every }) }
  }
}

export async function runProgressHook(
  argv: readonly string[],
  env: Env,
  input: Input,
  io: { err: { write(s: string): unknown } },
  deps: ProgressHookDeps = {},
): Promise<number> {
  const [family, event] = argv
  if (family !== 'claude') return 0
  try {
    if (event === 'UserPromptSubmit') {
      await notePrompt(env, input, deps.now ? deps.now() : new Date())
      return 0
    }
    if (event !== 'Stop') return 0
    // WHY: taken before reading the input, which may wait: it orders this Stop among the session's others.
    const entered = deps.entered ?? (deps.now ? deps.now() : new Date())
    const v = await parseInput(input)
    if (!v) return 0
    const w = await watchWhileWaiting(v, env, { ...deps, entered })
    if (w.exit === 2 && w.message) {
      io.err.write(`${w.message}\n`)
      return 2
    }
  } catch {}
  return 0
}
