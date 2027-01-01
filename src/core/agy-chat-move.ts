// ADR-0174: an Orca Antigravity Chat goes on in another Account. Orca keeps the Chat and hands its history to the new
// Account by itself; sideby changes which Account the Chat starts with (ADR-0166), ends the process that still runs
// under the old one, and has the Chat go on where a used-up Quota stopped it.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { isAgyAcpLaunch } from '../families/agy/mod.ts'
import { systemOrca } from '../panel/orca.ts'
import type { Runtime } from '../runtime.ts'
import type { QuotaResult } from '../types.ts'
import { UserError } from './errors.ts'
import { newId, type OutcomeFile, outcomesDir, writeJsonFile } from './handoff-chain.ts'
import { accountLabels, type LiveSession, listLiveSessions } from './live-sessions.ts'
import {
  hostArgs,
  hostProcesses,
  type LiveSessionDeps,
  type ProcessInfo,
  processView,
  runProgram,
  systemDeps,
} from './live-sessions-procs.ts'
import { processAlive } from './lock.ts'
import {
  findOrcaBin,
  normalizeOrcaSessionId,
  ORCA_AGENT_SESSION_VAR,
  ORCA_SEND_TIMEOUT_MS,
  ORCA_SHARED_SERVER_VAR,
  ORCA_STRUCTURED_VAR,
  type OrcaAgentEntry,
  orcaAgents,
  withoutOwnChat,
} from './orca-chat.ts'
import { orcaChatBindingWas, readOrcaChatBinding, restoreOrcaChatBinding } from './orca-chat-bindings.ts'
import { orcaTurns } from './orca-turns.ts'
import { windowReset } from './quota-levels.ts'
import type { SessionHandoffPlan, SessionHandoffResult, SessionHandoffSeen } from './session-handoff.ts'

const END_MS = 10_000
const AT_WORK: ReadonlySet<string> = new Set(['working', 'waiting', 'blocked'])
const READ_MS = 5_000
const ASK_MS = 12_000

/** WHY: the words Orca itself sends when a limit resets, so that a Chat reads the same whoever continued it. */
const GO_ON = 'Continue where you left off.'

export interface AgyChatDeps {
  procs?: LiveSessionDeps
  sendChat?: (chat: string, text: string) => Promise<boolean>
  end?: (pid: number) => void
  endMs?: number
}

export interface AgyChat {
  id: string
  entry?: OrcaAgentEntry
  /** ADR-0174: what either of Orca's lists says it does. */
  state?: string
  live?: LiveSession
  /** ADR-0174: sideby could not look at every process in time, so a missing `live` says nothing. */
  partial?: true
}

/**
 * What Orca says of the Chats in its two lists. WHY: the first can leave the state out, and the second can miss a Chat;
 * one that either calls at work is at work.
 */
async function orcaNow(rt: Runtime, procs: LiveSessionDeps) {
  const ask = procs.orcaAgents
  const run = ask
    ? (args: readonly string[]) => ask(args, READ_MS)
    : systemOrca(rt.env, { timeoutMs: READ_MS }).run
  const [agents, turns] = await Promise.all([
    orcaAgents(rt.env, { bypassCache: true, ...(ask ? { run: ask } : {}) }),
    orcaTurns({ run: (args) => run(args) }),
  ])
  const state = (id: string) => {
    const said = [agents?.get(id)?.state, turns.get(id)?.state]
    return said.find((x) => x !== undefined && AT_WORK.has(x)) ?? said.find((x) => x !== undefined)
  }
  return { agents, turns, state }
}

export async function findAgyChat(rt: Runtime, id: string, deps: AgyChatDeps = {}): Promise<AgyChat> {
  const procs = deps.procs ?? systemDeps(rt.env)
  const [orca, live] = await Promise.all([
    orcaNow(rt, procs),
    listLiveSessions(rt, { only: 'agy', deadlineMs: 4_000 }, procs),
  ])
  const entry = orca.agents?.get(id)
  const state = orca.state(id)
  const own = live.sessions.find((s) => s.orcaSessionId === id)
  if (!entry && !own)
    throw new UserError('Orca does not show this Chat any more; open Orca and refresh the list', {
      code: 'not-found',
    })
  return {
    id,
    ...(entry ? { entry } : {}),
    ...(state ? { state } : {}),
    ...(own ? { live: own } : {}),
    ...(live.partial ? { partial: true as const } : {}),
  }
}

/**
 * ADR-0174: when the last turn failed, undefined when it did not or another has begun. Orca keeps Antigravity's limit notice out of the
 * replies, and says no more than that.
 */
async function lastTurnFailed(rt: Runtime, chat: string, deps: AgyChatDeps): Promise<number | undefined> {
  const orca = await orcaNow(rt, deps.procs ?? systemDeps(rt.env))
  if (AT_WORK.has(orca.state(chat) ?? '')) return undefined
  const turn = orca.turns.get(chat)
  return turn?.state === 'done' && turn.failed ? turn.at : undefined
}

/**
 * ADR-0174: whether `ref` has used a Quota up. Which window the Chat's model counts in is not known, so each one does.
 * `ask` asks Antigravity when the kept answer says no: that one can be from before the limit.
 */
async function usedUp(rt: Runtime, ref: string | undefined, ask: boolean): Promise<boolean> {
  const account = (await rt.accounts()).find((a) => a.ref === ref)
  if (!account) return false
  const now = rt.readContext().now
  const full = (q: QuotaResult) =>
    q.status === 'ok' && q.windows.some((w) => w.usedPercent >= 100 && !windowReset(w.resetsAt, now))
  if (full(await rt.quota(account, { fetch: 'never' }))) return true
  if (!ask) return false
  const late = new AbortController()
  try {
    return await Promise.race([
      rt.quota(account, { fetch: 'force' }).then(full),
      sleep(ASK_MS, false, { signal: late.signal }),
    ])
  } catch {
    return false
  } finally {
    late.abort()
  }
}

/** WHY: Orca starts every Chat's program through it. */
const LAUNCHER = /(^|\/)orca-provider-exec$/

interface ChatProcess {
  pid: number
  account?: string
}

/** ADR-0174: the Chat's own processes; `shared` when one process answers for many Chats; null when sideby cannot tell. */
async function chatProcesses(
  id: string,
  procs: LiveSessionDeps,
  // WHY: once the Chat's own program is gone, a command it ran has nothing above it that tells what it is.
  tasks: Set<number> = new Set(),
  listed?: number,
): Promise<ChatProcess[] | 'shared' | null> {
  const view = processView(procs)
  try {
    const env = async (pid: number) => {
      try {
        const [chat, structured, shared, account] = await Promise.all(
          [ORCA_AGENT_SESSION_VAR, ORCA_STRUCTURED_VAR, ORCA_SHARED_SERVER_VAR, 'SIDEBY_ACCOUNT'].map((n) =>
            view.envVar(pid, n),
          ),
        )
        return { mine: structured?.trim() === '1' && normalizeOrcaSessionId(chat) === id, shared, account }
      } catch (err) {
        if (processAlive(pid)) throw err
        return undefined
      }
    }
    const hosts = await hostProcesses(view, 'agy')
    const seen = await Promise.all(hosts.map(async (p) => ({ ...p, ...(await env(p.pid)) })))
    const all = await view.list()
    const byPid = new Map(all.map((p) => [p.pid, p]))
    const tagged = seen.filter((p) => p.mine)
    // WHY: a command run inside the Chat inherits its variables and is the user's own work, also when it is another
    // `agy` (ADR-0091). Arguments tell them apart only where they can be read one by one; `ps` joins them, and a
    // prompt can hold the word `acp`. There the first `agy` under Orca's own launcher is the one that answers.
    const first = (p: ProcessInfo): boolean => {
      for (let at = byPid.get(p.ppid), n = 0; at && n < 64; at = byPid.get(at.ppid), n++) {
        if (tagged.some((t) => t.pid === at!.pid)) return false
        if (LAUNCHER.test(at.command.split(' --')[0]!)) return true
      }
      return false
    }
    const kinds = await Promise.all(
      tagged.map(async (p) => {
        const args = await view.argv(p.pid)
        if (args) return isAgyAcpLaunch(args) ? 'chat' : 'task'
        if (first(p)) return 'chat'
        const below = tasks.has(p.pid) || tagged.some((t) => t.pid === p.ppid)
        return !below && hostArgs(p.command).includes('acp') ? 'unsure' : 'task'
      }),
    )
    tagged.forEach((p, n) => {
      if (kinds[n] === 'task') tasks.add(p.pid)
    })
    const mine = tagged.filter((_, n) => kinds[n] === 'chat')
    if (mine.length)
      tagged.forEach((p, n) => {
        if (kinds[n] === 'unsure') tasks.add(p.pid)
      })
    // WHY: the session list knows this one as the Chat's, and here it does not say who it is.
    const nameless = listed !== undefined && byPid.has(listed) && !mine.some((p) => p.pid === listed)
    if (nameless && !tasks.has(listed)) return null
    if (mine.some((p) => p.shared) || (!mine.length && seen.some((p) => p.shared))) return 'shared'
    if (mine.length) return mine.map(({ pid, account }) => ({ pid, ...(account ? { account } : {}) }))
    if (kinds.includes('unsure')) return null
    // WHY: an Antigravity under another name would go on answering. What an earlier run left behind has no parent.
    const other = new Set(tagged.map((p) => p.pid))
    const names = new Set(
      (
        await Promise.all(
          all
            .filter((p) => p.ppid > 1)
            .map(async (p) => {
              const chat = await view.envVar(p.pid, ORCA_AGENT_SESSION_VAR).catch((err) => {
                // WHY: macOS hides the variables of its own programs, and those never answer a Chat.
                if (/\sacp(\s|$)/.test(p.command) && processAlive(p.pid)) throw err
                return undefined
              })
              return normalizeOrcaSessionId(chat) === id ? p.pid : 0
            }),
        )
      ).filter(Boolean),
    )
    const root = all.some(
      (p) => names.has(p.pid) && !names.has(p.ppid) && p.pid !== process.pid && !other.has(p.pid),
    )
    return root ? null : []
  } catch {
    return null
  }
}

/** ADR-0174: the Account whose Quota the Chat uses. One chosen for its next start is not that yet. */
function worksIn(procs: ChatProcess[] | 'shared' | null, chat: AgyChat, bound: string): string | undefined {
  if (!Array.isArray(procs)) return undefined
  const refs = new Set(procs.flatMap((p) => p.account ?? []))
  if (refs.size) return refs.size === 1 ? [...refs][0] : undefined
  return chat.live?.account ?? (procs.length ? undefined : bound)
}

/** ADR-0174: why the Chat may not be moved at this moment, asked before a list is shown and right before anything changes. */
function notNow(
  chat: AgyChat,
  procs: Awaited<ReturnType<typeof chatProcesses>>,
): SessionHandoffPlan['problem'] {
  // WHY: one process for many Chats picks the Account by conversation, so a new binding would change nothing there.
  if (procs === 'shared')
    return {
      code: 'cannot-hand-over',
      detail: 'Orca runs this Chat in one process with others, so its account cannot change',
    }
  const { state } = chat
  const status = chat.live?.status
  if (state === 'working' || status === 'busy')
    return {
      code: 'working',
      detail: 'it is working now; wait until this turn ends, then change its account',
    }
  if (state === 'waiting' || state === 'blocked' || status === 'needs-you')
    return {
      code: 'waiting-for-answer',
      detail: 'it waits for your answer; answer it first, then change its account',
    }
  // WHY: with a process there, somebody has to say that it is idle.
  const silent = procs?.length && state === undefined && (!chat.live || status === 'unknown')
  if (!procs || silent || (!chat.entry && !chat.live) || (chat.partial && !chat.live && procs.length > 0))
    return {
      code: 'cannot-tell',
      detail: 'sideby cannot tell whether it works right now; try again in a moment',
    }
  return undefined
}

export async function agyChatPlan(
  rt: Runtime,
  chat: AgyChat,
  deps: AgyChatDeps = {},
): Promise<SessionHandoffPlan> {
  const [status, bound, all, procs] = await Promise.all([
    rt.orcaStatus(),
    readOrcaChatBinding(rt.paths.stateDir, chat.id, 'agy'),
    rt.accounts(),
    chatProcesses(chat.id, deps.procs ?? systemDeps(rt.env), new Set(), chat.live?.pid),
  ])
  const labels = accountLabels(rt, all)
  const from = bound ?? chat.live?.account ?? 'agy:main'
  const plan: SessionHandoffPlan = {
    sessionId: chat.live?.sessionId ?? chat.id,
    title: chat.entry?.title ?? chat.live?.title ?? '',
    family: 'agy',
    from,
    fromLabel: labels.get(from) ?? from,
    place: 'agy-chat',
    when: 'now',
    choices: [],
  }
  const no = (
    code: NonNullable<SessionHandoffPlan['problem']>['code'],
    detail: string,
    command?: string,
  ) => ({
    ...plan,
    problem: { code, detail, ...(command ? { command } : {}) },
  })
  if (!status.shim.active)
    return no(
      'chat-setup',
      'let sideby choose the account of Antigravity Chats in Orca first, then restart Orca',
      'sideby orca setup',
    )
  if (status.orca.orcaManagedConflict)
    return no(
      'orca-chooses',
      "Orca chooses the Antigravity account itself now; change it in Orca's own account settings",
    )
  const problem = notNow(chat, procs)
  if (problem) return { ...plan, problem }
  if (
    (await lastTurnFailed(rt, chat.id, deps)) !== undefined &&
    (await usedUp(rt, worksIn(procs, chat, from), false))
  )
    plan.continues = true

  const origin = all.find((a) => a.ref === from) ?? all.find((a) => a.family === 'agy')
  // WHY: the kept Quota, as in the sidebar's own account menu (ADR-0096): asking Antigravity takes a run of its CLI.
  const choices = origin ? await rt.handoffChoices(origin, { chat: true, fetch: 'never' }) : []
  plan.choices = choices
    .filter((c) => c.ref !== from)
    .map((c) => ({
      ...c,
      // ADR-0166: sideby cannot always tell that `agy:main` is signed out; Orca asks Antigravity itself.
      ...(c.ref === 'agy:main' && status.orca.chatAgySignedOut === true
        ? { ok: false, reason: 'signed-out' as const, warnings: [] }
        : {}),
      label: labels.get(c.ref) ?? c.ref,
    }))
  const best = plan.choices.find((c) => c.ok)
  if (best) return { ...plan, auto: best.ref }
  const first = plan.choices
    .filter((c) => c.reason === 'full' && c.resetsAt)
    .sort((a, b) => Date.parse(a.resetsAt!) - Date.parse(b.resetsAt!))[0]
  return first
    ? {
        ...plan,
        problem: {
          code: 'all-full',
          detail: 'no account can take over now; the Chat stays as it is',
          resetsAt: first.resetsAt!,
          ref: first.ref,
        },
      }
    : no(
        'no-account',
        'there is no other Antigravity account this Chat can go on in',
        'sideby new agy --next',
      )
}

/**
 * WHY: only the Chat's next start reads the new binding. `ended`: no process of the old Account is left. `changed`: the
 * Chat was given another Account or runs in one that was not there before, and that process stays. Throws nothing: the
 * caller undoes.
 */
async function endOldProcesses(
  rt: Runtime,
  chat: string,
  move: { from: ReadonlySet<string>; to: string },
  procs: LiveSessionDeps,
  deps: AgyChatDeps,
  tasks: Set<number>,
  listed: number | undefined,
): Promise<'ended' | 'at-work' | 'changed'> {
  const old = async () => {
    const now = await chatProcesses(chat, procs, tasks, listed)
    // WHY: Orca may have started the Chat in its new Account already.
    return Array.isArray(now) ? now.filter((p) => p.account !== move.to) : null
  }
  const ours = async () => (await readOrcaChatBinding(rt.paths.stateDir, chat, 'agy')) === move.to
  const end = deps.end ?? ((pid: number) => process.kill(pid, 'SIGTERM'))
  const asked = new Set<number>()
  const until = Date.now() + (deps.endMs ?? END_MS)
  try {
    for (;;) {
      const left = await old()
      if (left?.length === 0) return (await ours()) ? 'ended' : 'changed'
      for (const p of left ?? []) {
        if (asked.has(p.pid)) continue
        // WHY: asked before every signal: Orca can start the Chat again meanwhile, and that one may be at work.
        if (notNow(await findAgyChat(rt, chat, deps), left)) return 'at-work'
        // WHY: that look takes seconds where many sessions run. This one is the shortest there is, and the binding is
        // only a file; nothing else is awaited before the signal.
        const orca = await orcaNow(rt, procs)
        if (!orca.agents || AT_WORK.has(orca.state(chat) ?? '')) return 'at-work'
        if ((p.account && !move.from.has(p.account)) || !(await ours())) return 'changed'
        asked.add(p.pid)
        try {
          end(p.pid)
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ESRCH') return 'at-work'
        }
      }
      if (Date.now() >= until) return 'at-work'
      await sleep(150)
    }
  } catch {
    return 'at-work'
  }
}

async function orcaSend(rt: Runtime, chat: string, text: string): Promise<boolean> {
  const bin = await findOrcaBin(rt.env)
  if (!bin) return false
  const args = ['agent', 'send', `orca_session_id:${chat}`, text, '--json']
  try {
    const out = await runProgram(bin, args, withoutOwnChat(rt.env), undefined, {
      timeoutMs: ORCA_SEND_TIMEOUT_MS,
    })
    return (JSON.parse(out) as { ok?: unknown }).ok === true
  } catch {
    return false
  }
}

export async function moveAgyChat(
  rt: Runtime,
  chat: AgyChat,
  opts: { to?: string; byUser: boolean; seen?: SessionHandoffSeen },
  deps: AgyChatDeps = {},
): Promise<SessionHandoffResult> {
  // WHY: read before the plan, so that an Account the user chooses from here on is seen as a change.
  const was = await orcaChatBindingWas(rt.paths.stateDir, chat.id)
  const bound = await readOrcaChatBinding(rt.paths.stateDir, chat.id, 'agy')
  const plan = await agyChatPlan(rt, chat, deps)
  const refuse = (code: string, text: string): never => {
    throw new UserError(text, { code })
  }
  if (plan.problem)
    return refuse(plan.problem.code, `this Chat cannot change its account: ${plan.problem.detail}`)
  if (opts.seen?.from && opts.seen.from !== plan.from)
    return refuse('changed', 'this Chat changed since you looked; look at the list again, then move it')
  if (!opts.to) return refuse('not-asked', 'this Chat is not being moved; pick an account first')
  const to = opts.to === 'auto' ? plan.auto! : (await rt.resolve(opts.to)).ref
  const choice = plan.choices.find((c) => c.ref === to)
  if (!choice?.ok)
    return refuse(
      'no-pick',
      `this Chat cannot go on in ${to}: ${choice?.reason ?? 'not an account it can use'}; pick another account`,
    )
  // WHY: every move here is between Accounts of one AI, and the earlier conversation goes along.
  if (!opts.byUser)
    return refuse(
      'ask-the-user',
      `only the user may move a Chat to another Antigravity account: ask them to use \`Use another account\` in the Orca sidebar, or to run \`sideby sessions handoff ${plan.sessionId} --to ${to}\` in their own terminal`,
    )

  const procs = deps.procs ?? systemDeps(rt.env)
  const before = await chatProcesses(chat.id, procs, new Set(), chat.live?.pid)
  const ran = worksIn(before, chat, plan.from)
  // WHY: read together, after everything that took long: a plan made before can be about an earlier turn.
  const failedAt = await lastTurnFailed(rt, chat.id, deps)
  const full =
    failedAt !== undefined &&
    // WHY: without a process only the choice is known, and one made after the turn failed says nothing about it.
    (chat.live || before?.length || !(Date.parse(was.shard?.updatedAt ?? '') > failedAt)) &&
    (await usedUp(rt, ran, true)) &&
    (await lastTurnFailed(rt, chat.id, deps)) === failedAt
  // WHY: reading the accounts took seconds, and a turn that began meanwhile would be cut off. Nothing is changed yet.
  const fresh = await findAgyChat(rt, chat.id, deps)
  const tasks = new Set<number>()
  const running = await chatProcesses(chat.id, procs, tasks, fresh.live?.pid)
  const limited = full && worksIn(running, fresh, plan.from) === ran
  const late = notNow(fresh, running)
  if (late) return refuse(late.code, `this Chat cannot change its account: ${late.detail}`)

  const id = newId()
  const dir = outcomesDir(rt.paths.stateDir)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const base: OutcomeFile = {
    id,
    at: rt.readContext().now.toISOString(),
    state: 'starting',
    from: plan.from,
    to,
    // WHY: a Chat with no process has only Orca's id, which stays out of what the Panel shows (ADR-0088).
    ...(chat.live ? { sessionId: chat.live.sessionId } : {}),
    chat: chat.id,
    title: plan.title,
  }
  const save = (next: Partial<OutcomeFile>) => writeJsonFile(join(dir, `${id}.json`), { ...base, ...next })
  await save({})
  try {
    await rt.orcaRebindApply(chat.id, to, bound ?? null)
  } catch (err) {
    await save({ state: 'failed', reason: 'cannot-start', detail: (err as Error).message })
    throw err
  }
  const moved = async () => {
    const detail = 'this Chat was given another account meanwhile, so it stays there'
    await save({ state: 'failed', reason: 'session-changed', detail })
    return refuse('changed', detail)
  }
  // WHY: an Account chosen earlier counts only from the Chat's next start, so it can still run in the one before.
  const from = new Set([
    plan.from,
    ...(Array.isArray(running) ? running.flatMap((p) => p.account ?? []) : []),
  ])
  const old = await endOldProcesses(rt, chat.id, { from, to }, procs, deps, tasks, fresh.live?.pid)
  if (old !== 'ended') {
    const undone = await restoreOrcaChatBinding(rt.paths.stateDir, chat.id, to, was)
    if (undone === 'changed') return moved()
    const detail =
      undone === 'failed'
        ? `the Chat is still at work in ${plan.fromLabel}, and sideby could not undo the change: it goes on in ${to} once Orca starts it again`
        : `the Chat is still at work in ${plan.fromLabel}; try again once it is idle`
    await save({ state: 'failed', reason: 'did-not-exit', detail })
    return refuse('did-not-exit', detail)
  }
  // WHY: looked at again, and only that same failed turn counts: a Chat that answered, began another turn or
  // failed at something else meanwhile, is not told to go on. Not sent, it only waits for the user's next message.
  const idle = async () => {
    const now = await findAgyChat(rt, chat.id, deps).catch(() => undefined)
    const status = now?.live?.status
    return now !== undefined && status !== 'busy' && status !== 'needs-you'
  }
  const sent =
    limited &&
    (await idle()) &&
    (await lastTurnFailed(rt, chat.id, deps)) === failedAt &&
    (await readOrcaChatBinding(rt.paths.stateDir, chat.id, 'agy')) === to &&
    (await (deps.sendChat ?? ((c: string, text: string) => orcaSend(rt, c, text)))(chat.id, GO_ON))
  if ((await readOrcaChatBinding(rt.paths.stateDir, chat.id, 'agy')) !== to) return moved()
  await save({ state: 'done', ...(sent ? {} : { next: 'message' as const }) })
  return {
    id,
    sessionId: plan.sessionId,
    from: plan.from,
    to,
    when: sent ? 'now' : 'next-message',
    brief: 'none',
  }
}
