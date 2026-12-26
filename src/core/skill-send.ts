// ADR-0136, spec §3.62: calls one skill in sessions the user picked, by typing the Host's own call and Enter into each
// session's Orca terminal. The caller names a skill and sessions; the text is built here. Everything is checked when
// planning and again under the terminal's lock right before the keys, and an unclear answer is never sent again.
// ADR-0139, spec §3.61: `holdSkill` decides on one call for the terminal in front; the Orca plugin types it.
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
  type Screen,
  type ScreenState,
  sameProcess,
  screenFrom,
  screenOf,
  typeLine,
} from './orca-type.ts'
import { SKILL_NAME } from './skill-scopes.ts'

/** ADR-0136: one batch reaches at most this many sessions. */
export const MAX_SEND = 20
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

export type SkillSendOutcome = 'planned' | 'skipped' | 'sent' | 'unconfirmed' | 'failed'

export interface SkillSendItem {
  sessionId: string
  account: string
  label: string
  title: string
  family: string
  outcome: SkillSendOutcome
  text?: string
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

/** Where a skill is called; without an Account, the Family's main one. */
export type SkillPlace = Pick<LiveSession, 'family' | 'cwd'> & { account?: string }

export interface SkillSendDeps {
  orca: OrcaDeps
  sessions(): Promise<SeenSessions>
  /** WHY: the listing the user picked from, so a click plans at once; everything is read again before the keys. */
  known?: SeenSessions
  invocation(s: SkillPlace, name: string): Promise<string | undefined>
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

const stateIn = (family: string, screen: Screen | undefined, anyTurn = false): ScreenState => {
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
        : screenWhy(stateIn(s.family, screenOf(await readScreen(deps.orca, own.terminal))))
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
  return notReady(s, () => agents.get(own.terminal)) ?? screenWhy(stateIn(s.family, screenOf(screen)))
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
      .then((screen) => stateIn(p.item.family, screenOf(screen)))
      .catch((): ScreenState => 'unreadable')
    if (after === 'typed') return settle(p.item, 'unconfirmed', 'not-started')
    return after === 'unreadable'
      ? settle(p.item, 'unconfirmed', 'no-answer')
      : { ...p.item, outcome: 'sent' }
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

export interface SkillAdd extends SkillPlace {
  name: string
  terminal: string
  /** The `terminal` of Orca's answer to a screen read, as it is. */
  screen: unknown
}

const HOLD_MS = 5_000
const held = new Map<string, { text: string; end(): Promise<void> }>()
const REDRAW_MS = 250
const lastTyped = new Map<string, { text: string; at: number }>()

/**
 * WHY: no reading shows a trailing space, so only what sideby typed last says that one is there already. Claude Code
 * 2.1.358 draws no cursor while the click is in the panel, and Orca then leaves its text in the lines, not in `draft`.
 */
function endsWithCall(screen: Screen, last: string | undefined): boolean {
  if (!last) return false
  const lines = screen.draft ? screen.draft.split('\n') : inputLines(screen.lines)
  return lines.at(-1)?.endsWith(last) ?? false
}

/** WHY: Codex has no line under its input, only its model line, `model · folder`; with no edge at all this is empty. */
function inputLines(lines: readonly string[]): string[] {
  const at = lines.findLastIndex((l) => /^\s*(│\s*)?[❯›>]/.test(l))
  const under = (re: RegExp) => lines.findIndex((l, i) => i > at && re.test(l))
  const edge = under(/^\s*([─━]{8,}|╰)/)
  const end = edge < 0 ? under(/\s·\s/) : edge
  const input = at < 0 || end < 0 ? [] : lines.slice(at, end)
  return input.map((l) => l.replace(/\s*│?$/, '')).filter((l) => /[^\s│]/.test(l))
}

/**
 * ADR-0135, ADR-0139: the text that puts one call at the cursor of the Host in this terminal, for the user to go on
 * with, or why nothing may be typed there. The Host may be working or hold a draft, as nothing is submitted; where no
 * input box shows, a letter could answer a question. With a text the terminal's lock is held until `typedSkill`.
 */
export async function holdSkill(
  deps: Pick<SkillSendDeps, 'invocation' | 'lockTerminal'>,
  o: SkillAdd,
): Promise<{ text: string } | { reason: SkillSendReason }> {
  if (!skillHostOf(o.family)?.box) return { reason: 'not-supported' }
  const [release, call] = await Promise.all([
    deps.lockTerminal(o.terminal),
    SKILL_NAME.test(o.name) ? deps.invocation(o, o.name).catch(() => undefined) : undefined,
  ])
  if (!release) return { reason: 'in-progress' }
  const no = async (reason: SkillSendReason) => {
    await release().catch(() => {})
    return { reason }
  }
  if (!call) return no('no-skill')
  const screen = screenFrom(o.screen)
  const state = stateIn(o.family, screen, true)
  if (state === 'unreadable') return no('screen-unreadable')
  const last = lastTyped.get(o.terminal)
  // WHY: right after a call the screen may not show it yet; its space is there.
  const fresh = last !== undefined && Date.now() - last.at < REDRAW_MS
  const spaced = state !== 'typed' || fresh || endsWithCall(screen!, last?.text)
  const timer = setTimeout(() => void typedSkill({ terminal: o.terminal, typed: false }), HOLD_MS)
  timer.unref()
  held.set(o.terminal, {
    text: call,
    end: async () => {
      clearTimeout(timer)
      await release().catch(() => {})
    },
  })
  // WHY: with no space after the last call, the next one brings its own.
  if (skillHostOf(o.family)?.picks) return { text: `${state === 'typed' || fresh ? ' ' : ''}${call}` }
  return { text: `${spaced ? '' : ' '}${call} ` }
}

/** ADR-0139: ends what `holdSkill` holds, once the text is in the terminal or did not get there. */
export async function typedSkill(o: { terminal: string; typed: boolean }): Promise<void> {
  const h = held.get(o.terminal)
  held.delete(o.terminal)
  if (h && o.typed) lastTyped.set(o.terminal, { text: h.text, at: Date.now() })
  await h?.end()
}
