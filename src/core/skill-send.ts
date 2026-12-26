// ADR-0136, spec §3.62: calls one skill in sessions the user picked, by typing the Host's own call and Enter into each
// session's Orca terminal. The caller names a skill and sessions; the text is built here. Everything is checked when
// planning and again under the terminal's lock right before the keys, and an unclear answer is never sent again.
import { skillHostOf } from '../families/skill-hosts.ts'
import { type OrcaDeps, orcaHandles } from '../panel/orca.ts'
import { type LiveSession, type LiveSessionsResult, liveKey } from './live-sessions.ts'
import type { ProcessInfo } from './live-sessions-procs.ts'
import type { ReleaseLock } from './lock.ts'
import {
  type Caller,
  type NoTerminal,
  ownTerminals,
  readScreen,
  type ScreenState,
  sameProcess,
  screenOf,
  typeLine,
} from './orca-type.ts'
import { SKILL_NAME } from './skill-scopes.ts'

/** ADR-0136: one batch reaches at most this many sessions. */
export const MAX_SEND = 20
/** ADR-0138: at most 6 inline skills may be stacked in one prompt. */
export const MAX_SKILL_STACK = 6
const WAIT_SUBMIT_S = 3

export type SkillSendReason =
  | NoTerminal
  | 'ended'
  | 'not-supported'
  | 'no-skill'
  | 'busy'
  | 'waits-for-you'
  | 'state-unknown'
  | 'input-not-empty'
  | 'screen-unreadable'
  | 'in-progress'
  | 'send-failed'
  | 'no-answer'
  | 'not-started'

export type SkillSendOutcome = 'planned' | 'skipped' | 'sent' | 'added' | 'unconfirmed' | 'failed'

export interface SkillSendItem {
  sessionId: string
  account: string
  label: string
  title: string
  family: string
  outcome: SkillSendOutcome
  text?: string
  /** ADR-0135: with `added`, something was typed there already and the call landed at its cursor. */
  after?: boolean
  reason?: SkillSendReason
  detail?: string
}

export interface SkillSendTarget {
  sessionId: string
  account: string
  /** WHY: the time of the last reply the user saw; another one since then is one they have not read. */
  since?: string
}

export interface SeenSessions {
  listed: LiveSessionsResult
  procs: readonly ProcessInfo[]
}

export interface SkillSendDeps {
  orca: OrcaDeps
  sessions(): Promise<SeenSessions>
  /** WHY: the listing the user picked from, so a click plans at once; everything is read again before the keys. */
  known?: SeenSessions
  invocation(s: LiveSession, name: string): Promise<string | undefined>
  lockTerminal(terminal: string): Promise<ReleaseLock | null>
  caller: Caller
}

export interface SkillSendOptions {
  name: string
  targets: readonly SkillSendTarget[]
  apply: boolean
}

const DETAIL: Record<SkillSendReason, string> = {
  ended: 'it is no longer running; refresh the list',
  guessed: 'sideby could not tie it to a running process; type the call in it yourself',
  changed: 'it changed since the list was made; look at it, then try again',
  'not-in-orca': 'it does not run in an Orca terminal of its own; type the call in it yourself',
  'this-session': 'it is the session running this command',
  'shared-terminal': 'another session runs in the same terminal; type the call in it yourself',
  'not-supported': 'sideby cannot tell whether something is typed in this AI, so it sends nothing',
  'no-skill': 'it does not have this skill in its folder and account',
  busy: 'it is working; try again when it is done',
  'waits-for-you': 'it waits for your answer; answer it first',
  'state-unknown': 'neither it nor Orca says it is done; look at it first',
  'input-not-empty': 'something is typed in its input; send or clear it first',
  'screen-unreadable': 'sideby could not see an empty input there; open it in Orca, then try again',
  'in-progress': 'something is being typed into it right now',
  'send-failed': 'Orca did not take it and nothing was typed; open the session, then try again',
  'no-answer': 'it may have been sent; check the session before you send it again',
  'not-started': 'the call is in its input but was not started; open it and press Enter',
}

const SCREEN_REASON: Record<Exclude<ScreenState, 'empty' | 'background'>, SkillSendReason> = {
  typed: 'input-not-empty',
  busy: 'busy',
  unreadable: 'screen-unreadable',
}

type AgentState = 'done' | 'working' | 'asks' | undefined

async function agentStates(orca: OrcaDeps): Promise<ReadonlyMap<string, AgentState>> {
  const rows = async (args: string[], key: string): Promise<Record<string, unknown>[]> => {
    const { exitCode, stdout } = await orca.run(args)
    const list = (JSON.parse(stdout) as { result?: Record<string, unknown> })?.result?.[key]
    return exitCode === 0 && Array.isArray(list) ? list : []
  }
  try {
    const [terminals, agents] = await Promise.all([
      rows(['terminal', 'list', '--json', '--limit', '1000'], 'terminals'),
      rows(['agent', 'list', '--json'], 'agents'),
    ])
    const byPane = new Map(agents.map((a) => [a.paneKey, a.state]))
    return new Map(
      terminals.map((t) => {
        const state = byPane.get(`${t.tabId}:${t.leafId}`)
        return [
          String(t.handle),
          state === 'done' || state === 'working'
            ? state
            : state === 'waiting' || state === 'blocked'
              ? 'asks'
              : undefined,
        ]
      }),
    )
  } catch {
    return new Map()
  }
}

/** ADR-0136: a Host that gives no state of its own needs Orca's word that the turn is done. */
function notReady(s: LiveSession, agent: () => AgentState): SkillSendReason | undefined {
  if (s.status === 'busy') return 'busy'
  if (s.status === 'needs-you') return 'waits-for-you'
  if (s.status === 'idle') return undefined
  const state = agent()
  return state === 'done'
    ? undefined
    : state === 'working'
      ? 'busy'
      : state === 'asks'
        ? 'waits-for-you'
        : 'state-unknown'
}

interface Planned {
  item: SkillSendItem
  target: SkillSendTarget
  terminal: string
  host: ProcessInfo
  quiet: boolean
}

const itemOf = (s: LiveSession): SkillSendItem => ({
  sessionId: s.sessionId,
  account: s.account,
  label: s.label,
  title: s.title,
  family: s.family,
  outcome: 'planned',
})

const settle = (item: SkillSendItem, outcome: SkillSendOutcome, reason: SkillSendReason): SkillSendItem => ({
  ...item,
  outcome,
  reason,
  detail: DETAIL[reason],
})

const stateIn = (
  family: string,
  answer: { exitCode: number; stdout: string },
  anyTurn = false,
): ScreenState => {
  const screen = screenOf(answer)
  const box = skillHostOf(family)?.box
  if (!screen || !box) return 'unreadable'
  return screen.draft ? 'typed' : box(screen.lines, anyTurn)
}

const screenWhy = (state: ScreenState): SkillSendReason | undefined =>
  state === 'empty' || state === 'background' ? undefined : SCREEN_REASON[state]

const find = (listed: readonly LiveSession[], t: SkillSendTarget) =>
  listed.find((s) => s.sessionId === t.sessionId && s.account === t.account)

const newer = (s: LiveSession, t: SkillSendTarget) => t.since !== undefined && s.lastReply?.at !== t.since

async function plan(
  deps: SkillSendDeps,
  o: SkillSendOptions,
): Promise<{ items: SkillSendItem[]; planned: Planned[] }> {
  const quick = o.apply && deps.known && o.targets.every((t) => find(deps.known!.listed.sessions, t))
  const { listed, procs } = quick ? deps.known! : await deps.sessions()
  const chosen = o.targets.map((t) => ({ t, s: find(listed.sessions, t) }))
  const [terminalOf, agents] = await Promise.all([
    ownTerminals(deps.orca, listed.sessions, procs, deps.caller, { unlisted: o.apply }),
    !o.apply && chosen.some(({ s }) => s?.status === 'unknown') ? agentStates(deps.orca) : new Map(),
  ])
  const planned: Planned[] = []
  const items = await Promise.all(
    chosen.map(async ({ t, s }): Promise<SkillSendItem> => {
      if (!s)
        return settle(
          { ...t, label: t.sessionId.slice(0, 8), title: '', family: '', outcome: 'planned' },
          'skipped',
          'ended',
        )
      const item = itemOf(s)
      if (!skillHostOf(s.family)?.box) return settle(item, 'skipped', 'not-supported')
      const own = terminalOf(s)
      if (typeof own === 'string') return settle(item, 'skipped', own)
      if (newer(s, t)) return settle(item, 'skipped', 'changed')
      const why = notReady(s, () => (o.apply ? 'done' : agents.get(own.terminal)))
      if (why) return settle(item, 'skipped', why)
      const text = SKILL_NAME.test(o.name) ? await deps.invocation(s, o.name) : undefined
      if (!text) return settle(item, 'skipped', 'no-skill')
      // WHY: with `apply` Orca is asked once, under the lock and right before the keys.
      const seen = o.apply
        ? undefined
        : screenWhy(stateIn(s.family, await readScreen(deps.orca, own.terminal)))
      if (seen) return settle(item, 'skipped', seen)
      const ready = { ...item, text }
      planned.push({ item: ready, target: t, quiet: s.status === 'unknown', ...own })
      return ready
    }),
  )
  return { items, planned }
}

async function checkAgain(deps: SkillSendDeps, p: Planned): Promise<SkillSendReason | undefined> {
  // WHY: all at once, so little time passes between what is checked and the keys.
  const agentsRead = p.quiet ? agentStates(deps.orca) : undefined
  const [{ listed, procs }, screen] = await Promise.all([
    deps.sessions(),
    readScreen(deps.orca, p.terminal),
    orcaHandles(deps.orca),
  ])
  const s = find(listed.sessions, p.target)
  if (!s || !sameProcess(procs, p.host) || s.pid !== p.host.pid || newer(s, p.target)) return 'changed'
  const [terminalOf, agents] = await Promise.all([
    ownTerminals(deps.orca, listed.sessions, procs, deps.caller),
    s.status === 'unknown' ? (agentsRead ?? agentStates(deps.orca)) : new Map(),
  ])
  const own = terminalOf(s)
  if (typeof own === 'string') return own
  if (own.terminal !== p.terminal) return 'changed'
  return notReady(s, () => agents.get(own.terminal)) ?? screenWhy(stateIn(s.family, screen))
}

type Answer = 'started' | 'accepted' | 'refused' | 'asks' | 'unknown'

/** ADR-0136: only an answer that says nothing was typed counts as refused; anything unclear is `unknown`. */
function answerOf(answer: { exitCode: number; stdout: string }): Answer {
  try {
    const out = JSON.parse(answer.stdout) as {
      ok?: unknown
      result?: { send?: { accepted?: unknown; prompt?: { stages?: unknown } } }
      error?: { code?: unknown; data?: { effectsApplied?: unknown } }
    }
    if (answer.exitCode === 0 && out?.ok === true) {
      const send = out.result?.send
      if (send?.accepted !== true) return 'unknown'
      return Array.isArray(send.prompt?.stages) && send.prompt.stages.includes('turn_started')
        ? 'started'
        : 'accepted'
    }
    if (out?.ok !== false || out.error?.data?.effectsApplied !== false) return 'unknown'
    return out.error.code === 'agent_prompt_blocked' ? 'asks' : 'refused'
  } catch {
    return 'unknown'
  }
}

async function act(deps: SkillSendDeps, p: Planned): Promise<SkillSendItem> {
  const release = await deps.lockTerminal(p.terminal)
  if (!release) return settle(p.item, 'skipped', 'in-progress')
  try {
    const why = await checkAgain(deps, p).catch((): SkillSendReason => 'changed')
    if (why) return settle(p.item, 'skipped', why)
    // WHY: the space ends the name, so a completion menu cannot take the Enter or pick another skill (Codex 0.180.0).
    const answer = await typeLine(deps.orca, p.terminal, `${p.item.text} `, [
      '--wait-submit',
      String(WAIT_SUBMIT_S),
    ]).then(answerOf, (): Answer => 'unknown')
    if (answer === 'started') return { ...p.item, outcome: 'sent' }
    if (answer === 'asks') return settle(p.item, 'failed', 'waits-for-you')
    if (answer === 'refused') return settle(p.item, 'failed', 'send-failed')
    if (answer === 'unknown') return settle(p.item, 'unconfirmed', 'no-answer')
    // WHY: the keys are in; nothing from here on may throw, or the send would read as one that never happened.
    const after = await readScreen(deps.orca, p.terminal)
      .then((screen) => stateIn(p.item.family, screen))
      .catch((): ScreenState => 'unreadable')
    if (after === 'typed') return settle(p.item, 'unconfirmed', 'not-started')
    return after === 'unreadable'
      ? settle(p.item, 'unconfirmed', 'no-answer')
      : { ...p.item, outcome: 'sent' }
  } finally {
    await release().catch(() => {})
  }
}

/**
 * ADR-0135, ADR-0138: puts one or more calls into the input of the session's Orca terminal, without Enter; the user
 * goes on typing. It may be working or hold a draft, as nothing is submitted. It types nothing where a letter could
 * answer a question.
 */
export async function addSkill(
  deps: SkillSendDeps,
  o: { name?: string; names?: readonly string[]; target: SkillSendTarget },
): Promise<SkillSendItem> {
  const { listed, procs } = await deps.sessions()
  const s = find(listed.sessions, o.target)
  if (!s) {
    const none = { ...o.target, label: o.target.sessionId.slice(0, 8), title: '', family: '' }
    return settle({ ...none, outcome: 'planned' }, 'skipped', 'ended')
  }
  const item = itemOf(s)
  if (!skillHostOf(s.family)?.box) return settle(item, 'skipped', 'not-supported')
  const own = (await ownTerminals(deps.orca, listed.sessions, procs, deps.caller))(s)
  if (typeof own === 'string') return settle(item, 'skipped', own)
  if (s.status === 'needs-you') return settle(item, 'skipped', 'waits-for-you')
  const raw = (o.names?.length ? o.names : o.name ? [o.name] : []).filter(Boolean)
  const names = [...new Set(raw)]
  if (!names.length || names.length > MAX_SKILL_STACK || names.some((n) => !SKILL_NAME.test(n)))
    return settle(item, 'skipped', 'no-skill')
  const calls = await Promise.all(names.map((n) => deps.invocation(s, n)))
  if (calls.some((c) => !c)) return settle(item, 'skipped', 'no-skill')
  const text = (calls as string[]).join(' ')
  const release = await deps.lockTerminal(own.terminal)
  if (!release) return settle(item, 'skipped', 'in-progress')
  try {
    // WHY: read again under the lock, as `checkAgain` does: the terminal may belong to another session by now.
    const [agents, screen, now] = await Promise.all([
      agentStates(deps.orca),
      readScreen(deps.orca, own.terminal),
      deps.sessions(),
    ])
    const same = find(now.listed.sessions, o.target)
    if (!same || same.pid !== own.host.pid || !sameProcess(now.procs, own.host))
      return settle(item, 'skipped', 'changed')
    const still = (await ownTerminals(deps.orca, now.listed.sessions, now.procs, deps.caller))(same)
    if (typeof still === 'string') return settle(item, 'skipped', still)
    if (still.terminal !== own.terminal) return settle(item, 'skipped', 'changed')
    if (same.status === 'needs-you' || agents.get(own.terminal) === 'asks')
      return settle(item, 'skipped', 'waits-for-you')
    const state = stateIn(s.family, screen, true)
    if (state === 'unreadable') return settle(item, 'skipped', 'screen-unreadable')
    const after = state === 'typed'
    const args = ['terminal', 'send', '--terminal', own.terminal, '--text', `${after ? ' ' : ''}${text} `]
    const answer = await deps.orca.run([...args, '--json']).then(answerOf, (): Answer => 'unknown')
    if (answer === 'asks') return settle(item, 'failed', 'waits-for-you')
    if (answer === 'refused') return settle(item, 'failed', 'send-failed')
    if (answer === 'unknown') return settle(item, 'unconfirmed', 'no-answer')
    // WHY: the click was in the panel; this puts the keyboard back where the user goes on typing.
    await deps.orca.run(['terminal', 'switch', '--terminal', own.terminal, '--json']).catch(() => {})
    return { ...item, text, outcome: 'added', ...(after ? { after } : {}) }
  } finally {
    await release().catch(() => {})
  }
}

/** WHY: one after another, so a batch never makes Orca type into two terminals at once; no session gets a second try. */
export async function sendSkill(deps: SkillSendDeps, o: SkillSendOptions): Promise<SkillSendItem[]> {
  const targets = [...new Map(o.targets.map((t) => [liveKey(t.account, t.sessionId), t])).values()]
  const { items, planned } = await plan(deps, { ...o, targets: targets.slice(0, MAX_SEND) })
  if (!o.apply) return items
  const done = new Map<string, SkillSendItem>()
  for (const p of planned) done.set(liveKey(p.item.account, p.item.sessionId), await act(deps, p))
  return items.map((i) => done.get(liveKey(i.account, i.sessionId)) ?? i)
}
