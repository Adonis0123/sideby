// ADR-0174: the user hands a running session over from outside it (the Panel, the Orca sidebar, `sideby sessions
// handoff`). sideby only leaves a request in the session's own chain folder; the `sideby run` beside the session acts on
// it exactly as on one made inside, and writes how far it got.
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { askedMessage, askedToEndMessage } from '../handoff/messages.ts'
import { type OrcaDeps, systemOrca } from '../panel/orca.ts'
import type { Runtime } from '../runtime.ts'
import type { Account } from '../types.ts'
import { type AgyChat, type AgyChatDeps, agyChatPlan, findAgyChat, moveAgyChat } from './agy-chat-move.ts'
import { toldSince, writesBrief } from './brief-turn.ts'
import { UserError } from './errors.ts'
import { realpathOrNull } from './fs-safe.ts'
import {
  ASK_ID,
  type ChainFile,
  FILES,
  HANDOFF_ENV,
  newId,
  type OutcomeFile,
  outcomesDir,
  type PlanFile,
  putNewReady,
  putOutcome,
  type ReadyFile,
  type RunState,
  readJsonFile,
  setBriefAside,
  type WaitingFile,
  withRequestLock,
  writeJsonFile,
} from './handoff-chain.ts'
import type { HandoffChoice } from './handoff-select.ts'
import { accountLabels, hostResumeArgs, type LiveSession, listLiveSessions } from './live-sessions.ts'
import { type LiveSessionDeps, systemDeps } from './live-sessions-procs.ts'
import { processAlive } from './lock.ts'
import { type MessageReceipt, sendMessage } from './messages.ts'
import { normalizeOrcaSessionId, ORCA_SESSION_PREFIX, ORCA_STRUCTURED_VAR } from './orca-chat.ts'
import { orcaTurns } from './orca-turns.ts'
import { withAttention } from './session-attention.ts'
import { selectSession } from './session-select.ts'

const KEEP_MS = 24 * 60 * 60_000
export const OUTCOME_SHOWN_MS = 10 * 60_000

export type SessionHandoffProblem =
  | 'auto-handoff-off'
  | 'not-started-by-sideby'
  | 'run-ended'
  | 'older-sideby'
  | 'cannot-hand-over'
  | 'waiting-for-answer'
  | 'no-account'
  | 'all-full'
  | 'working'
  | 'chat-setup'
  | 'orca-chooses'
  | 'cannot-tell'

export interface SessionHandoffChoice extends HandoffChoice {
  label: string
}

export interface SessionHandoffPlan {
  sessionId: string
  title: string
  family: string
  from: string
  fromLabel: string
  /**
   * `chat`: an Orca Claude Chat, which goes on in the same Chat and only in another Claude Account (ADR-0157).
   * `agy-chat`: an Orca Antigravity Chat; no Brief, Orca gives the new Account the conversation.
   */
  place: 'terminal' | 'chat' | 'agy-chat'
  when: 'now' | 'turn-end'
  choices: SessionHandoffChoice[]
  auto?: string
  problem?: { code: SessionHandoffProblem; detail: string; command?: string; resetsAt?: string; ref?: string }
  /** ADR-0174, `agy-chat` only: its last turn stopped at the Quota, so it goes on by itself once it is moved. */
  continues?: true
  pending?: OutcomeFile
  /** ADR-0174: it has a question of its own open while it writes the Brief; `pending` goes on once that is answered. */
  asks?: true
  /** ADR-0174: a request made from this plan says it back, so a click on an old list changes nothing new. */
  run?: string
}

/** ADR-0174: what the surface showed when the user clicked. Anything else there by now is left alone. */
export interface SessionHandoffSeen {
  session?: string
  from?: string
  run?: string
  ask?: string
}

export interface SessionHandoffDeps extends AgyChatDeps {
  orca?: OrcaDeps
  send?: (text: string) => Promise<Pick<MessageReceipt, 'status' | 'needsApproval'>>
}

interface Run {
  dir: string
  runId: string
  plan: PlanFile
  chat: boolean
}

type Found = Run | NonNullable<SessionHandoffPlan['problem']>

// WHY: a Message waiting to be approved makes a Session "needs you" too, and that is no question of its own.
const hostStatus = (s: LiveSession) =>
  s.reason === 'pending-decision' ? 'needs-you' : (s.hostStatus ?? s.status)

const OPEN: ReadonlySet<string> = new Set(['requested', 'writing', 'starting'])

async function findRun(rt: Runtime, s: LiveSession, procs: LiveSessionDeps): Promise<Found> {
  const read = (name: string) =>
    s.pid === undefined ? Promise.resolve(undefined) : procs.envVar(s.pid, name).catch(() => undefined)
  const [runId, dir, structured] = await Promise.all([
    read(HANDOFF_ENV.run),
    read(HANDOFF_ENV.dir),
    read(ORCA_STRUCTURED_VAR),
  ])
  const chat = structured?.trim() === '1' || Boolean(s.orcaSessionId)
  if (chat && s.family !== 'claude')
    return {
      code: 'cannot-hand-over',
      detail: `sideby cannot hand over an Orca Chat of this AI yet; use Orca's own "Hand off to agent" in the Chat`,
    }
  const starts = rt.families.get(s.family)?.handoff?.starts.length
  if (!starts)
    return { code: 'cannot-hand-over', detail: `a session of this AI cannot hand its task over yet` }
  if (!runId || !dir)
    return rt.handoffSettings().auto
      ? {
          code: 'not-started-by-sideby',
          detail: `this session was not started by sideby with Auto Handoff; the next one you start with \`sideby run ${s.accountLabel}\` can be handed over`,
          command: `sideby run ${s.accountLabel}`,
        }
      : {
          code: 'auto-handoff-off',
          detail: `turn on Auto Handoff first; it counts for sessions you start after that`,
          command: 'sideby handoff enable --yes',
        }
  // WHY: the folder comes from another process's environment, and sideby writes there.
  const root = await realpathOrNull(join(rt.paths.stateDir, 'handoffs'))
  const at = await realpathOrNull(dir)
  const plan = root && at?.startsWith(root + sep) ? await readJsonFile<PlanFile>(join(at, FILES.plan)) : null
  if (!at || plan?.runId !== runId || !plan.acceptsAsk)
    return {
      code: 'older-sideby',
      detail: `this session was started by an older sideby; restart it once and it can be handed over from here`,
      command: `sideby sessions restart ${s.sessionId}`,
    }
  // WHY: a Host can outlive its `sideby run`, and then nobody acts on a request.
  if (plan.over || (plan.pid !== undefined && !processAlive(plan.pid)))
    return {
      code: 'run-ended',
      detail: `the \`sideby run\` beside this session has ended; end the session and resume it with the command`,
      command: `sideby run ${s.accountLabel} -- ${hostResumeArgs(s.family, s.sessionId)}`,
    }
  // WHY: the run itself knows best whether it is a Chat; its Host's variables can be out of reach.
  return { dir: at, runId, plan, chat: chat || plan.chat === true }
}

export async function readOutcomes(stateDir: string, now: Date): Promise<OutcomeFile[]> {
  const dir = outcomesDir(stateDir)
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => ASK_ID.test(n.slice(0, -5)))
  const all = await Promise.all(names.map((n) => readJsonFile<OutcomeFile>(join(dir, n))))
  return all
    .filter((o): o is OutcomeFile => {
      // WHY: a closed terminal takes the parent along, which then says nothing more.
      const waits = o?.state === 'requested' || o?.state === 'writing'
      if (waits && o?.pid !== undefined && !processAlive(o.pid)) return false
      const age = now.getTime() - Date.parse(o?.at ?? '')
      return age <= (OPEN.has(o?.state ?? '') ? KEEP_MS : OUTCOME_SHOWN_MS)
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

/**
 * ADR-0174: as `readOutcomes`, for a list. "Your next message" is over once the Chat began or ended a turn after it
 * moved; Orca is asked only while such a line is shown.
 */
export async function shownOutcomes(
  rt: Runtime,
  opts: { orca?: OrcaDeps; readOnly?: boolean } = {},
): Promise<OutcomeFile[]> {
  const { stateDir } = rt.paths
  const all = await readOutcomes(stateDir, rt.readContext().now)
  const open = (o: OutcomeFile) => o.state === 'done' && o.next === 'message' && o.chat
  if (!all.some(open)) return all
  const turns = await orcaTurns(opts.orca ?? systemOrca(rt.env))
  return Promise.all(
    all.map(async (o) => {
      if (!open(o) || !((turns.get(o.chat!)?.at ?? 0) > Date.parse(o.at) + 1_000)) return o
      const { next: _next, ...said } = o
      if (!opts.readOnly)
        await writeJsonFile(join(outcomesDir(stateDir), `${o.id}.json`), said).catch(() => {})
      return said
    }),
  )
}

async function pendingFor(stateDir: string, run: Run, now: Date): Promise<OutcomeFile | undefined> {
  const ids = await Promise.all(
    [FILES.request, FILES.ready].map(async (f) => {
      const r = await readJsonFile<ReadyFile>(join(run.dir, f))
      return r?.runId === run.runId ? r.id : undefined
    }),
  )
  return (await readOutcomes(stateDir, now)).find((o) => ids.includes(o.id) && OPEN.has(o.state))
}

async function look(
  rt: Runtime,
  target: string,
  deps: SessionHandoffDeps,
): Promise<{ chat: AgyChat } | { chat?: undefined; session: LiveSession; run: Found }> {
  const procs = deps.procs ?? systemDeps(rt.env)
  // WHY: a Chat with no process running is in no session list, and can still change its Account.
  const named = target.startsWith(ORCA_SESSION_PREFIX) ? normalizeOrcaSessionId(target) : undefined
  if (named) return { chat: await findAgyChat(rt, named, { ...deps, procs }) }
  const { session } = await selectSession(rt, target, {
    next: { verb: 'hand over', command: (id) => `sideby sessions handoff ${id}` },
    deps: procs,
  })
  if (session.family === 'agy' && session.orcaSessionId)
    return { chat: await findAgyChat(rt, session.orcaSessionId, { ...deps, procs }) }
  const run = await findRun(rt, session, procs)
  return { session: await heardSession(rt, session, deps.orca), run }
}

/** WHY: Codex and Grok do not say whether they work; Orca does for those that run in it (ADR-0159). */
const heardSession = async (rt: Runtime, s: LiveSession, orca?: OrcaDeps): Promise<LiveSession> =>
  s.status === 'unknown'
    ? ((await withAttention(rt.paths.stateDir, orca ?? systemOrca(rt.env), [s], { readOnly: true }))
        .sessions[0] ?? s)
    : s

/**
 * ADR-0174: what session `id` of `account` does at this moment, for the parent that is about to end it. `decision`: it
 * waits for the user in a way that is no dialog of its Host. Another Account can hold the same session id, and one
 * Account can run it twice: then only the answer that keeps the session counts.
 */
export async function statusNow(
  rt: Runtime,
  account: Pick<Account, 'ref' | 'family'>,
  id: string,
  procs?: LiveSessionDeps,
): Promise<LiveSession['status'] | 'decision' | 'gone'> {
  const listed = await listLiveSessions(rt, { only: account.family, deadlineMs: 3_000 }, procs)
  const same = listed.sessions.filter((s) => s.sessionId === id)
  const mine = same.filter((s) => s.account === account.ref)
  if (!mine.length) return same.length || listed.partial ? 'unknown' : 'gone'
  const all = await Promise.all(
    mine.map(async (s) => {
      const heard = await heardSession(rt, s)
      const own = heard.hostStatus ?? heard.status
      return heard.reason === 'pending-decision' && own !== 'busy' ? 'decision' : own
    }),
  )
  return (['busy', 'decision', 'needs-you', 'unknown'] as const).find((x) => all.includes(x)) ?? all[0]!
}

async function planFor(rt: Runtime, s: LiveSession, run: Found): Promise<SessionHandoffPlan> {
  const now = rt.readContext().now
  const status = hostStatus(s)
  const base: SessionHandoffPlan = {
    sessionId: s.sessionId,
    title: s.title,
    family: s.family,
    from: s.account,
    fromLabel: s.accountLabel,
    place: 'terminal',
    when: status === 'busy' ? 'turn-end' : 'now',
    choices: [],
  }
  if ('code' in run) return { ...base, problem: run }
  const plan: SessionHandoffPlan = { ...base, place: run.chat ? 'chat' : 'terminal', run: run.runId }
  const pending = await pendingFor(rt.paths.stateDir, run, now)
  if (pending) return { ...plan, pending, ...(status === 'needs-you' ? { asks: true as const } : {}) }
  if (status === 'needs-you')
    return {
      ...plan,
      problem: {
        code: 'waiting-for-answer',
        detail: 'it waits for your answer; answer it first, then hand it over',
        command: `sideby sessions open ${s.sessionId}`,
      },
    }
  const origin = await rt.resolve(s.account)
  const chain = await readJsonFile<ChainFile>(join(run.dir, FILES.chain))
  const opts = {
    ...(run.plan.model ? { model: run.plan.model } : {}),
    ...(run.chat ? { chat: true } : {}),
  }
  const [choices, auto, all] = await Promise.all([
    // WHY: a list the user waits for; the `sideby run` beside the session asks again before it ends anything.
    rt.handoffChoices(origin, { ...opts, fetch: 'look-background' }),
    rt.handoffDecision(origin, chain?.hops ?? [origin.ref], {
      ...opts,
      manual: true,
      picks: 'read',
      fetch: 'look-background',
    }),
    rt.accounts(),
  ])
  const labels = accountLabels(rt, all)
  // WHY: an AI that can never take a task over is no choice, and hides the ones that are.
  plan.choices = choices
    .filter((c) => c.reason !== 'cannot-take-over')
    .map((c) => ({ ...c, label: labels.get(c.ref) ?? c.ref }))
  const open = plan.choices.filter((c) => c.ok)
  if (auto.kind === 'pick' && open.some((c) => c.ref === auto.ref)) plan.auto = auto.ref
  if (open.length) return plan
  const first = plan.choices
    .filter((c) => c.reason === 'full' && c.resetsAt)
    .sort((a, b) => Date.parse(a.resetsAt!) - Date.parse(b.resetsAt!))[0]
  return {
    ...plan,
    problem: first
      ? {
          code: 'all-full',
          detail: 'no account can take over now; the session stays as it is',
          resetsAt: first.resetsAt!,
          ref: first.ref,
        }
      : {
          code: 'no-account',
          detail: run.chat
            ? 'there is no other Claude account this Chat can go on in'
            : 'there is no other account that can take over',
          command: `sideby new ${s.family} --next`,
        },
  }
}

export async function sessionHandoffPlan(
  rt: Runtime,
  target: string,
  deps: SessionHandoffDeps = {},
): Promise<SessionHandoffPlan> {
  const at = await look(rt, target, deps)
  return at.chat ? agyChatPlan(rt, at.chat, deps) : planFor(rt, at.session, at.run)
}

export interface SessionHandoffResult {
  id: string
  sessionId: string
  from: string
  to: string
  /**
   * ADR-0174. `now`: the session ends at once; `turn-end`: when its turn ends; `brief`: once it has written the Brief;
   * `next-turn`: after the next turn that ends, where sideby cannot see whether one runs; `next-message`: an
   * Antigravity Chat that moved and goes on with what the user says next.
   */
  when: 'now' | 'turn-end' | 'next-turn' | 'brief' | 'next-message'
  /** ADR-0174: who writes the Brief: the session, or sideby from its records; `none` where Orca carries the conversation over. */
  brief: 'session' | 'sideby' | 'none'
}

const refuse = (code: string, text: string): never => {
  throw new UserError(text, { code })
}

const changed = (): never =>
  refuse('changed', 'this session changed since you looked; look at the list again, then hand it over')

function checkSeen(seen: SessionHandoffSeen | undefined, s: LiveSession, run: Found): void {
  if (
    (seen?.session && seen.session !== s.sessionId) ||
    (seen?.from && seen.from !== s.account) ||
    (seen?.run && !('code' in run) && seen.run !== run.runId)
  )
    changed()
}

const read = (run: Run, name: string) => readJsonFile<ReadyFile>(join(run.dir, name))

/** ADR-0174: inside the lock, what was asked of this run already, from inside the session or from outside. */
async function underWay(run: Run): Promise<ReadyFile | undefined> {
  for (const name of [FILES.ready, FILES.request]) {
    const r = await read(run, name)
    if (r?.runId === run.runId) return r
  }
  return undefined
}

async function locked<T>(run: Run, work: () => Promise<T>): Promise<T> {
  const done = await withRequestLock(run.dir, work)
  return done ? done.value : refuse('busy', 'this session is just being handed over; look again in a moment')
}

/** WHY: a limit stays on record until a turn ends, also while the next one already works again. */
async function standsStill(run: Run, s: LiveSession, at: number, state: RunState): Promise<boolean> {
  const w = await readJsonFile<WaitingFile>(join(run.dir, FILES.waiting))
  if (w?.runId !== run.runId || !(Date.parse(w.until) > at)) return false
  const status = hostStatus(s)
  if (status !== 'unknown') return status === 'idle'
  return state.sessionId === s.sessionId && !(await toldSince(state.transcriptPath, state.recordSize))
}

/** ADR-0174. `byUser` only where the user saw the list with its warnings; a request an AI made keeps the Handoff Rules. */
export async function requestSessionHandoff(
  rt: Runtime,
  target: string,
  opts: {
    to?: string
    byUser: boolean
    /** ADR-0174: from `/handover` in this session: counts as the user's pick only for who may be picked unwatched. */
    ownSession?: boolean
    now?: boolean
    seen?: SessionHandoffSeen
  },
  deps: SessionHandoffDeps = {},
): Promise<SessionHandoffResult> {
  const at = await look(rt, target, deps)
  if (at.chat) {
    await prune(outcomesDir(rt.paths.stateDir), rt.readContext().now.getTime())
    return moveAgyChat(rt, at.chat, opts, deps)
  }
  const { session: s, run } = at
  checkSeen(opts.seen, s, run)
  const plan = await planFor(rt, s, run)
  if ('code' in run || (plan.problem && !plan.choices.length))
    return refuse(
      plan.problem!.code,
      `${s.label} cannot be handed over: ${plan.problem!.detail}${plan.problem!.code === 'run-ended' ? `: \`${plan.problem!.command}\`` : ''}`,
    )
  if (!opts.to) {
    // WHY: `now` alone speeds up the request the user looked at, and that one may have just ended.
    if (!opts.now || !plan.pending)
      return refuse('not-asked', `${s.label} is not being handed over; pick an account first`)
    if (opts.seen?.ask && opts.seen.ask !== plan.pending.id) return changed()
    return skipWait(s, run, plan.pending)
  }
  if (plan.pending)
    return refuse('already-asked', `${s.label} is already being handed over to ${plan.pending.to}`)
  const auto = opts.to === 'auto'
  const to = auto ? plan.auto : (await rt.resolve(opts.to)).ref
  if (!to) return refuse('no-pick', 'your Handoff Rules let no account take over now; name one with --to')
  const choice = plan.choices.find((c) => c.ref === to)
  if (!choice)
    return refuse(
      'no-pick',
      `${to} cannot take this ${plan.place === 'chat' ? 'Chat' : 'session'} over; pick another account`,
    )
  if (!choice.ok)
    return refuse(
      'no-pick',
      `${to} cannot take over now: ${choice.detail ?? (choice.reason === 'full' ? 'its quota is used up' : 'it is signed out')}; pick another account`,
    )
  const byAi = !opts.byUser && !auto
  // WHY: a Chat has no countdown in which the user could still stay, so there the Handoff Rules hold as they are.
  const own = byAi && opts.ownSession === true && !run.chat && rt.env[HANDOFF_ENV.run] === run.runId
  if (byAi) {
    const hops = (await readJsonFile<ChainFile>(join(run.dir, FILES.chain)))?.hops
    const d = await rt.handoffDecision(await rt.resolve(s.account), hops ?? [s.account], {
      to,
      manual: true,
      byAi: true,
      ...(own ? { byUser: true } : {}),
      fetch: 'look-background',
      ...(run.plan.model ? { model: run.plan.model } : {}),
      ...(run.chat ? { chat: true } : {}),
    })
    if (d.kind === 'none')
      return refuse(
        'ask-the-user',
        `${d.reason}. The user can still pick it: ask them to run \`sideby sessions handoff ${s.sessionId} --to ${to}\` in their own terminal`,
      )
  }

  const id = newId()
  const asked = rt.readContext().now
  const askedAt = asked.toISOString()
  const dir = outcomesDir(rt.paths.stateDir)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await prune(dir, asked.getTime())
  const state = (await readJsonFile<RunState>(join(run.dir, FILES.run(run.runId)))) ?? {}
  const transcript = state.sessionId === s.sessionId ? state.transcriptPath : undefined
  const request: ReadyFile = {
    runId: run.runId,
    id,
    at: askedAt,
    trigger: 'manual',
    // WHY: "Automatic" is picked when the session ends, by the Handoff Rules of that moment.
    ...(auto ? {} : { to }),
    ...((opts.byUser && !auto) || own ? { byUser: true as const } : {}),
    ...(byAi ? { byAi: true as const } : {}),
    sessionId: s.sessionId,
    ...(transcript ? { transcriptPath: transcript } : {}),
  }
  const status = hostStatus(s)
  const writes = run.plan.agentBrief !== false && !opts.now
  // WHY: a session stopped at its limit cannot write anything, and its next turn may never come (ADR-0018).
  const stopped = await standsStill(run, s, asked.getTime(), state)
  const atOnce = stopped || (status === 'idle' && !writes)
  const asks = writes && !atOnce
  const taken = await locked(run, async () => {
    // WHY: reading the accounts took seconds. The session may have gone on in another run or under another id since.
    const plan = await readJsonFile<PlanFile>(join(run.dir, FILES.plan))
    const now = await readJsonFile<RunState>(join(run.dir, FILES.run(run.runId)))
    if (plan?.runId !== run.runId || plan.over || (now?.sessionId && now.sessionId !== s.sessionId))
      return changed()
    const other = await underWay(run)
    if (other) return other
    await writeJsonFile(join(dir, `${id}.json`), {
      id,
      at: askedAt,
      state: 'requested',
      from: s.account,
      to,
      sessionId: s.sessionId,
      title: s.title,
      ...(run.plan.pid !== undefined ? { pid: run.plan.pid } : {}),
    } satisfies OutcomeFile)
    // WHY: where a limit or a lost sign-in was said this moment, the request stays beside it and goes with it.
    if (
      !atOnce ||
      !(await putNewReady(run.dir, {
        ...request,
        now: true,
        ...(stopped ? { halted: true, recordSize: state.recordSize } : {}),
      }))
    )
      await writeJsonFile(join(run.dir, FILES.request), {
        ...request,
        ...(asks ? { askBrief: true } : {}),
        ...(status === 'idle' ? { asking: true } : {}),
      })
    return undefined
  })
  if (taken)
    return refuse(
      'already-asked',
      `${s.label} is already being handed over${taken.to ? ` to ${taken.to}` : ''}`,
    )
  const base = { id, sessionId: s.sessionId, from: s.account, to }
  const brief = asks ? ('session' as const) : ('sideby' as const)
  if (atOnce) return { ...base, when: 'now', brief }
  if (status === 'busy') return { ...base, when: 'turn-end', brief }

  const sent = await (
    deps.send ??
    ((text: string) => sendMessage(rt, s.sessionId, { text, fromUser: true }, { procs: deps.procs }))
  )(asks ? askedMessage(run.plan.brief) : askedToEndMessage()).catch(() => undefined)
  const heard = (sent?.status === 'delivered' || sent?.status === 'read') && !sent.needsApproval
  return locked(run, async () => {
    const mine = await read(run, FILES.request)
    if (mine?.id !== id) {
      const now = await readJsonFile<OutcomeFile>(join(dir, `${id}.json`))
      if (now?.state === 'cancelled' || now?.state === 'refused')
        return refuse(now.state, `${s.label} stays in its account; the hand-over was taken back`)
      return { ...base, when: 'now', brief }
    }
    // WHY: Codex outside Orca does not say whether it works, and ending it then would cut a turn off. The request stays
    // for the end of a turn; the message starts one where there is none.
    if (status !== 'idle') {
      if (!heard) await putOutcome(run.dir, id, { state: 'requested', waits: 'next-turn' })
      return { ...base, when: heard ? 'turn-end' : 'next-turn', brief }
    }
    if (heard) {
      // WHY: only now is its turn the one that writes the Brief, which the user may choose not to wait for.
      const { asking: _asking, ...told } = mine
      await writeJsonFile(join(run.dir, FILES.request), { ...told, briefAskedAt: askedAt })
      await putOutcome(run.dir, id, { state: 'writing' })
      return { ...base, when: 'brief', brief }
    }
    const ready = { ...request, now: true, ...(sent?.needsApproval ? { held: true as const } : {}) }
    if (await putNewReady(run.dir, ready)) await rm(join(run.dir, FILES.request), { force: true })
    return { ...base, when: 'now', brief: 'sideby' }
  })
}

/** ADR-0174: the user would rather not wait, so sideby puts the Brief together from what the session has recorded. */
async function skipWait(s: LiveSession, run: Run, seen: OutcomeFile): Promise<SessionHandoffResult> {
  const told = await read(run, FILES.request)
  // WHY: a long record takes a while to read, and a hook does not wait long for the lock.
  const writes = await writesBrief(told?.transcriptPath ?? s.transcript, run.plan.brief)
  return locked(run, async () => {
    const base = { id: seen.id, sessionId: s.sessionId, from: s.account, to: seen.to! }
    const request = await read(run, FILES.request)
    if (request?.id !== seen.id) {
      if ((await read(run, FILES.ready))?.id === seen.id) return { ...base, when: 'now', brief: 'sideby' }
      return changed()
    }
    if (request.sessionId && request.sessionId !== s.sessionId) return changed()
    // WHY: until it writes its Brief it is at the user's own work, and ending it now would cut that off. That it was
    // asked does not prove it: a turn of the user can have come first. One that does not say what it does may be too.
    const cut = request.briefAskedAt !== undefined && writes
    if (!cut && hostStatus(s) !== 'idle') {
      await writeJsonFile(join(run.dir, FILES.request), { ...request, askBrief: undefined })
      return { ...base, when: seen.waits ?? 'turn-end', brief: 'sideby' }
    }
    const { askBrief: _ask, asking: _asking, ...rest } = request
    const made = await putNewReady(run.dir, {
      ...rest,
      at: new Date().toISOString(),
      now: true,
      ...(cut ? { cut: true } : {}),
      ...(rest.transcriptPath || !s.transcript ? {} : { transcriptPath: s.transcript }),
    })
    if (made) await rm(join(run.dir, FILES.request), { force: true })
    return { ...base, when: 'now', brief: 'sideby' }
  })
}

/** WHY: only while the session has not ended; after that the terminal's own countdown is the way to stay. */
export async function cancelSessionHandoff(
  rt: Runtime,
  target: string,
  deps: SessionHandoffDeps = {},
  seen?: SessionHandoffSeen,
): Promise<{ sessionId: string; cancelled: boolean }> {
  const at = await look(rt, target, deps)
  // WHY: an Antigravity Chat moves at once, so nothing waits that could be taken back.
  if (at.chat) return { sessionId: at.chat.live?.sessionId ?? at.chat.id, cancelled: false }
  const { session: s, run } = at
  checkSeen(seen, s, run)
  if ('code' in run) return { sessionId: s.sessionId, cancelled: false }
  return locked(run, async () => {
    const request = await read(run, FILES.request)
    if (request?.runId !== run.runId || !request.id || (seen?.ask && seen.ask !== request.id))
      return { sessionId: s.sessionId, cancelled: false }
    await rm(join(run.dir, FILES.request), { force: true })
    await putOutcome(run.dir, request.id, { state: 'cancelled' })
    if (request.briefAskedAt) await setBriefAside(run.plan.brief)
    return { sessionId: s.sessionId, cancelled: true }
  })
}

async function prune(dir: string, now: number): Promise<void> {
  const names = await readdir(dir).catch(() => [] as string[])
  await Promise.all(
    names.map(async (n) => {
      const at = (await stat(join(dir, n)).catch(() => null))?.mtimeMs
      if (at !== undefined && now - at > KEEP_MS) await rm(join(dir, n), { force: true })
    }),
  )
}
