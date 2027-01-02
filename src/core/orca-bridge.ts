// WHY: ADR-0129 warm NDJSON stdio bridge for the Orca `sideby-sessions` plugin. Keeps one Runtime, SQLite History Index,
// category cache and short-TTL live-id cache hot across queries so searches and reads answer in tens of milliseconds.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { extname, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import type { SideStage } from '../families/sidechat.ts'
import { createRuntime, type Runtime } from '../runtime.ts'
import type { Env } from '../types.ts'
import type { OutcomeFile } from './handoff-chain.ts'
import { withResolvedHandoffs } from './handoff-title-lookup.ts'
import {
  type CategoriesLookup,
  closeHistory,
  continueCommands,
  type HistoryQuery,
  type HistorySession,
  type HistoryShow,
  historyIndexInfo,
  historyProjects,
  historyShow,
  type Since,
  scanToolOutput,
  searchHistory,
  skillCalls,
  skillFollowUps,
  syncHistoryInBackground,
} from './history.ts'
import { openHistorySession } from './history-open.ts'
import { projectsOf } from './history-project.ts'
import {
  accountLabels,
  type LiveSessionsResult,
  listAndRecordSessions,
  listLiveSessions,
  liveKey,
} from './live-sessions.ts'
import { referenceText } from './live-sessions-format.ts'
import type { ProcessInfo } from './live-sessions-procs.ts'
import { systemDeps } from './live-sessions-procs.ts'
import { sendMessage } from './messages.ts'
import { ORCA_SESSION_PREFIX } from './orca-chat.ts'
import { launchBlankAgyInOrcaChat } from './orca-chat-launch.ts'
import { startChoices, startInOrca } from './orca-start.ts'
import { orcaPanes, sessionKey } from './orca-terminals.ts'
import { type OrcaTurns, orcaTurns, turnOf } from './orca-turns.ts'
import { tildify } from './paths.ts'
import type { ProjectCategories } from './project-categories.ts'
import { quotaAsking as quotaBeingAsked } from './quota-fetch.ts'
import { withRuns } from './run-link.ts'
import { chatReplies, withAttention } from './session-attention.ts'
import type { SessionHandoffSeen } from './session-handoff.ts'
import { readHandoffChains } from './session-handoffs.ts'
import { restartChecks, restartSessions } from './session-restart.ts'
import { markSeen } from './session-seen.ts'
import {
  askSide,
  attachSide,
  attachSidePath,
  captureSide,
  chooseSide,
  closeSide,
  detachSide,
  getSide,
  keepSide,
  listSide,
  listSideDrafts,
  readSideFile,
  removeSide,
  replySide,
  type SideAsk,
  type SideDraftInput,
  type SideEvent,
  type SideStep,
  saveSideDraft,
  sideAccounts,
  sideDraftOf,
  sideModels,
  sideSessionFiles,
  sideSessionSkills,
  stopSide,
} from './sidechat.ts'
import { CUT } from './sidechat-excerpt.ts'
import { askingMark, type SideChat, type SideReply, type SideTurn } from './sidechat-store.ts'
import { skillChips } from './skill-follow-ups.ts'
import type { SeenSessions, SkillSendTarget } from './skill-send.ts'
import { askLauncher, launcherProblem } from './terminal.ts'
import {
  checksOff,
  inCi,
  installMethod,
  orcaPluginAutoPending,
  orcaPluginBehind,
  readUpdateCache,
} from './update.ts'
import { localBuild, packageVersion } from './version.ts'

export const ORCA_BRIDGE_PROTOCOL = 1
// WHY: Orca caps `plugin.request` outputs at 1 MiB; keep `history.show` well below that ceiling (ADR-0129).
export const MAX_SHOW_BYTES = 520_000
const MAX_SINGLE_MSG_CHARS = 64_000
const MAX_MESSAGE_TEXT = 8_000
const MAX_LINE_BYTES = 256 * 1024
const LIVE_IDS_TTL_MS = 5_000
const TURNS_TTL_MS = 2_000
const CLOSED_IDS_TTL_MS = 1_000
const CATEGORIES_FRESH_MS = 60_000
const CATEGORIES_MAX_MS = 300_000
const TOOL_SCAN_MAX_HITS = 100
const TOOL_SCAN_MAX_MS = 120_000
const ORCA_QUOTA_REFRESH_COOLDOWN_MS = 30_000
const DUE_ASK_GAP_MS = 10_000
const DUE_ASK_WAIT_MS = 1_500
// WHY: Orca forwards at most 200 posts per 10 s to a panel; side answers take half of that at most, all together (ADR-0150).
const SIDE_TICK_MS = 100
const SIDE_SECOND_MS = 40
const SIDE_MAX_EVENTS = 100
const SIDE_ASK_EVENTS = 15
const SIDE_BURST = 20
const SIDE_WINDOW_MS = 10_000
const SIDE_MAX_TEXT = 60_000
type BridgeGroup = NonNullable<HistoryQuery['group']>
const HISTORY_GROUPS = new Set<BridgeGroup>(['project', 'category', 'account', 'family', 'day', 'none'])
const HISTORY_SINCE = new Set<Since>(['today', '7d', '30d', 'all'])
const LOCAL_PANEL_URL =
  /^http:\/\/(?:127\.0\.0\.1|localhost|[a-z0-9-]+\.localhost)(?::\d{1,5})?(?:\/[^\s#]*)?$/i

export interface BridgeRequest {
  id: number | string
  method?: string
  params?: Record<string, unknown>
  cancel?: boolean
}

export interface BridgeEvent {
  event: string
  [key: string]: unknown
}

export interface BridgeHandlerOptions {
  getRuntime: () => Promise<Runtime>
  emit?: (ev: BridgeEvent) => void
  ensurePanelUrl?: (rt: Runtime) => Promise<string>
  launchBlankChat?: typeof launchBlankAgyInOrcaChat
  startInOrca?: typeof startInOrca
  quotaRefreshCooldownMs?: number
  now?: () => number
  askSide?: typeof askSide
  env?: Env
  version?: string
}

const untildify = (p: string, home: string) => (p === '~' || p.startsWith('~/') ? home + p.slice(1) : p)

function str(obj: Record<string, unknown>, key: string): string | undefined {
  const v = obj[key]
  return typeof v === 'string' && v.length > 0 ? v : undefined
}

function bool(obj: Record<string, unknown>, key: string): boolean {
  return obj[key] === true
}

function int(obj: Record<string, unknown>, key: string, max: number): number | undefined {
  const v = obj[key]
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) return undefined
  return Math.min(v, max)
}

function parseHistoryQuery(params: Record<string, unknown>): HistoryQuery {
  const q: HistoryQuery = { scripts: bool(params, 'scripts') }
  const words = str(params, 'q')
  if (words !== undefined) q.q = words.slice(0, 200)
  const project = str(params, 'project')
  if (project !== undefined) q.project = project
  const family = str(params, 'family')
  if (family !== undefined) q.family = family
  const account = str(params, 'account')
  if (account !== undefined) q.account = account
  const since = str(params, 'since')
  if (since && HISTORY_SINCE.has(since as Since)) q.since = since as Since
  if (bool(params, 'closed')) q.closed = true
  const limit = int(params, 'limit', 500)
  if (limit !== undefined) q.limit = Math.max(1, limit)
  const offset = int(params, 'offset', 1_000_000)
  if (offset !== undefined) q.offset = offset
  const group = str(params, 'group')
  if (group && HISTORY_GROUPS.has(group as BridgeGroup)) q.group = group as BridgeGroup
  const category = str(params, 'category')
  if (category !== undefined) q.category = category
  const keys = (v: unknown) =>
    Array.isArray(v)
      ? v.filter((k): k is string => typeof k === 'string' && k.length <= 1024).slice(0, 500)
      : undefined
  const [collapsed, expanded] = [keys(params.collapsed), keys(params.expanded)]
  if (collapsed) q.collapsed = collapsed
  if (expanded) q.expanded = expanded
  const perGroup = int(params, 'perGroup', 500)
  if (perGroup) q.perGroup = perGroup
  return q
}

function viewSession(s: HistorySession, home: string) {
  return {
    ...s,
    cwd: tildify(s.cwd, home),
    project: tildify(s.project, home),
    transcript: tildify(s.transcript, home),
    reference: referenceText({
      accountLabel: s.accountLabel,
      sessionId: s.sessionId,
      title: s.title,
      cwd: s.cwd,
      transcript: s.transcript,
      guessed: false,
      resumeCommand: s.resumeCommand,
    }),
  }
}

// WHY: keeps `history.show` safely inside Orca's 1 MiB response ceiling by clipping extreme messages and
// dropping the oldest returned messages while advancing `before` so "Load earlier" still fetches them (ADR-0129).
export function trimShowForFrame(show: HistoryShow, maxBytes = MAX_SHOW_BYTES): HistoryShow {
  const clipped = show.messages.map((m) =>
    m.text.length > MAX_SINGLE_MSG_CHARS
      ? { ...m, text: `${m.text.slice(0, MAX_SINGLE_MSG_CHARS)}\n… [truncated for panel preview]` }
      : m,
  )
  const baseBytes = Buffer.byteLength(JSON.stringify({ ...show, messages: [] }), 'utf8')
  const budget = Math.max(8_192, maxBytes - baseBytes)
  const kept: typeof clipped = []
  let used = 2
  for (let i = clipped.length - 1; i >= 0; i--) {
    const m = clipped[i]!
    const size = Buffer.byteLength(JSON.stringify(m), 'utf8') + 1
    if (kept.length > 0 && used + size > budget) break
    kept.push(m)
    used += size
  }
  kept.reverse()
  const dropped = clipped.length - kept.length
  if (dropped === 0 && clipped.every((m, i) => m === show.messages[i])) return show
  const nextBefore = dropped > 0 ? kept[0]?.n : show.before
  return {
    ...show,
    messages: kept,
    ...(nextBefore !== undefined ? { before: nextBefore } : {}),
  }
}

const keptRev = (params: Record<string, unknown>) => (typeof params.rev === 'number' ? params.rev : undefined)
const keptInput = (params: Record<string, unknown>) =>
  params.clear === true
    ? undefined
    : {
        text: str(params, 'text') ?? '',
        ...(params.turns == null ? {} : { turns: params.turns as string[] }),
      }

const jsonBytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v), 'utf8')
// WHY: ADR-0163: an answer of 200,000 characters alone can take 600,000 bytes, so the last question may take more of
// Orca's 1 MiB than a page of history; the rest is for the frame around it.
const MAX_SIDE_BYTES = 900_000

/**
 * WHY: ADR-0150: keeps `sidechat.show` inside Orca's frame limit by leaving out the oldest questions; `omitted` says how
 * many. ADR-0163: of the last question first what its steps were given and gave goes, then its oldest steps, which
 * `stepsLeftOut` counts, and only then the end of its answer. What is left always fits: the question, its quotes, a kept
 * conclusion and an ask have limits of their own, and an ask is shown whole or not at all.
 */
export function trimSide(chat: SideChat): SideChat & { omitted?: number } {
  let from = 0
  let size = jsonBytes(chat)
  while (size > MAX_SHOW_BYTES && from < chat.turns.length - 1) size -= jsonBytes(chat.turns[from++])
  if (size <= MAX_SHOW_BYTES && !from) return chat
  const kept = { ...chat, turns: chat.turns.slice(from), ...(from ? { omitted: from } : {}) }
  if (size <= MAX_SHOW_BYTES) return kept
  const last = kept.turns.at(-1)!
  const fit = (turn: SideTurn) => ({ ...kept, turns: [...kept.turns.slice(0, -1), turn] })
  const over = (turn: SideTurn) => jsonBytes(fit(turn)) - MAX_SIDE_BYTES
  const { steps: all = [], ...rest } = last
  let steps = all.map(({ input: _i, result: _r, ...x }) => x)
  let gone = 0
  for (let more = over({ ...rest, steps }); more > 0 && steps.length; more = over({ ...rest, steps })) {
    let n = 0
    for (let bytes = 0; n < steps.length && bytes < more; n++) bytes += jsonBytes(steps[n])
    steps = steps.slice(n)
    gone += n
  }
  const turn = {
    ...rest,
    ...(steps.length ? { steps } : {}),
    ...(gone || last.stepsLeftOut ? { stepsLeftOut: (last.stepsLeftOut ?? 0) + gone } : {}),
  }
  // WHY: a character takes at most 6 bytes here, so this many must go; `length` falls each time, so it comes to an end.
  let { length } = turn.answer
  for (let more = over(turn); more > 0 && length; more = over(turn)) {
    length = Math.max(0, length - CUT.length - Math.ceil(more / 6))
    turn.answer = turn.answer.slice(0, length) + CUT
  }
  return fit(turn)
}

export function resolvePanelUrlOverride(env: Env): string | null {
  const raw = env.SIDEBY_PANEL_URL?.trim().replace(/#.*$/, '')
  if (!raw || !LOCAL_PANEL_URL.test(raw)) return null
  return raw
}

async function defaultEnsurePanelUrl(rt: Runtime): Promise<string> {
  const override = resolvePanelUrlOverride(rt.env)
  if (override) return `${override}#sessions`
  const { startBackgroundPanel } = await import('../panel/background.ts')
  const entry = fileURLToPath(new URL('../cli/main.js', import.meta.url))
  const res = await startBackgroundPanel({ paths: rt.paths, env: rt.env, entry })
  return `${res.url.replace(/#.*$/, '')}#sessions`
}

interface SidePending {
  chat: string
  turn: string
  /** WHY: ADR-0163: absent while the answer only did something: where its text stands then is not known here. */
  wrote?: { at: number; text: string }
  /** ADR-0165: told with an empty piece; text that came since says more. */
  stage?: SideStage
  /** WHY: when a piece of a long text went; its next piece waits for the next look, as each is a large frame. */
  said?: number
  steps: Map<string, SideStep>
  /** WHY: ADR-0163: steps went, and no event has said so yet. */
  went?: boolean
  ask?: SideAsk | null
  end?: SideTurn
}

/**
 * WHY: ADR-0150: `n` numbers the events of one answer, so a panel that lost one knows it, whatever the lengths say.
 * ADR-0163: `ids` are the steps still kept, in their order; each event says what holds when it goes out, not what held when
 * its step came.
 */
interface SideLine {
  n: number
  ids: Set<string>
  oldest?: string
  stepsLeftOut: number
  texts: number
  /** WHY: spec §3.64 item 23: when the second piece may go. */
  due: number
}

/**
 * ADR-0150: joins the text of every side answer into few `sidechat.progress` events; an answer's end is never dropped.
 * Spec §3.64 item 23: what comes up to an answer's first text goes out at once, the next piece soon after it.
 */
export function sideEvents(
  emit: (ev: BridgeEvent) => void,
  now: () => number = Date.now,
  later: (fn: () => void, ms: number) => { unref?: () => void } = setTimeout,
) {
  const pending = new Map<string, SidePending>()
  const answers = new Map<string, SideLine>()
  const about = (key: string): SideLine => {
    const a = answers.get(key) ?? { n: 0, ids: new Set<string>(), stepsLeftOut: 0, texts: 0, due: 0 }
    answers.set(key, a)
    return a
  }
  let sent: number[] = []
  let nextAt = 0
  let timer: { at: number; it: { unref?: () => void } } | undefined
  const acted = (p: SidePending) => p.steps.size > 0 || p.went === true
  /** WHY: spec §3.64 item 23: the first two pieces of a text wait for nobody; with steps before them they keep their place. */
  const quick = (key: string, p: SidePending, t: number) => {
    const { texts, due } = about(key)
    return !acted(p) && (texts === 0 || (texts === 1 && due <= t))
  }
  const flush = () => {
    const t = now()
    sent = sent.filter((x) => t - x < SIDE_WINDOW_MS)
    const before = sent.length
    const tell = (key: string, p: SidePending, more: object) => {
      const n = ++about(key).n
      emit({ event: 'sidechat.progress', chat: p.chat, turn: p.turn, n, ...more })
      sent.push(t)
    }
    const tellStep = (key: string, p: SidePending, step?: SideStep) => {
      const { oldest, stepsLeftOut } = about(key)
      p.went = false
      tell(key, p, {
        type: 'step',
        ...(step ? { step } : {}),
        ...(oldest ? { oldest } : {}),
        stepsLeftOut,
      })
    }
    const tellText = (key: string, p: SidePending) => {
      const { at, text } = p.wrote ?? { at: 0, text: '' }
      const rest = text.slice(SIDE_MAX_TEXT)
      const last = !rest && p.end
      // WHY: ADR-0163: the steps came as events of their own, and all of them would not fit one frame.
      const end = last && { ...last, answer: undefined, steps: undefined, length: last.answer.length }
      const stage = p.stage && !text && !end ? { stage: p.stage } : {}
      tell(key, p, { at, text: text.slice(0, SIDE_MAX_TEXT), ...stage, ...(end ? { end } : {}) })
      p.stage = undefined
      p.wrote = rest ? { at: at + SIDE_MAX_TEXT, text: rest } : undefined
      if (rest) p.said = t
      if (end) {
        answers.delete(key)
        p.ask = undefined
      } else if (text) Object.assign(about(key), { texts: about(key).texts + 1, due: t + SIDE_SECOND_MS })
    }
    // WHY: ADR-0163: what waits for the user goes first, before steps, and has events kept for it alone.
    for (const [key, p] of pending) {
      if (p.ask === undefined || sent.length >= SIDE_MAX_EVENTS + SIDE_ASK_EVENTS) continue
      tell(key, p, { type: 'ask', ask: p.ask })
      p.ask = undefined
      if (!acted(p) && !p.wrote && !p.stage) pending.delete(key)
    }
    // WHY: a look for an ask or for a first text comes early, and must not hurry the rest.
    const early = t + SIDE_TICK_MS / 10 < nextAt
    const most = Math.min(SIDE_MAX_EVENTS, before + SIDE_BURST)
    // WHY: one event of each answer in turn, so one with many steps holds up no other.
    for (let told = true; told; ) {
      told = false
      for (const [key, p] of [...pending]) {
        if (sent.length >= most) break
        if (p.said === t || (early && !quick(key, p, t))) continue
        if (!acted(p) && !p.wrote && !p.stage) continue
        told = true
        // WHY: a step comes before the text after it; what changed several times since the last look is told once.
        const [first] = p.steps
        if (first) {
          p.steps.delete(first[0])
          tellStep(key, p, first[1])
        } else if (p.went) tellStep(key, p)
        else tellText(key, p)
        // WHY: whose turn it was goes to the end, also for the next look.
        pending.delete(key)
        if (acted(p) || p.wrote || p.stage || p.ask !== undefined) pending.set(key, p)
      }
    }
    // WHY: ADR-0150: answers share the budget, so the wait grows with how many were sent; none stands still while
    // another uses the events up (two answers at once paused for 2 to 5 s).
    if (!early) nextAt = t + SIDE_TICK_MS * Math.max(1, sent.length - before)
    plan()
  }
  const plan = () => {
    if (!pending.size) return
    const t = now()
    const free = sent.length < SIDE_MAX_EVENTS ? 0 : sent[0]! + SIDE_WINDOW_MS
    const when = ([key, p]: [string, SidePending]): number => {
      if (p.ask !== undefined) return t + SIDE_TICK_MS
      // WHY: ADR-0163: a step often changes again at once, and what changed is told once.
      if (acted(p)) return Math.max(free, nextAt, t + SIDE_TICK_MS)
      const { texts, due } = about(key)
      return Math.max(free, p.said === t || texts > 1 ? nextAt : due)
    }
    const at = Math.min(...[...pending].map(when))
    if (timer && timer.at <= at) return
    clearTimeout(timer?.it as NodeJS.Timeout | undefined)
    const mine = {
      at,
      it: later(
        () => {
          if (timer !== mine) return
          timer = undefined
          flush()
        },
        Math.max(1, at - t),
      ),
    }
    timer = mine
    mine.it.unref?.()
  }
  return {
    on(ev: SideEvent) {
      if (ev.type === 'start') return
      const turn = ev.type === 'end' ? ev.turn.id : ev.turn
      const key = `${ev.chat} ${turn}`
      const p: SidePending = pending.get(key) ?? { chat: ev.chat, turn, steps: new Map() }
      if (ev.type === 'delta' && ev.stage) p.stage = ev.stage
      else if (ev.type === 'delta') {
        const { at, text } = p.wrote ?? { at: ev.at, text: '' }
        const from = Math.min(at, ev.at)
        p.wrote = { at: from, text: text.slice(0, ev.at - from) + ev.text }
      } else if (ev.type === 'step') {
        const a = about(key)
        const { step, oldest, stepsLeftOut } = ev
        if (step) {
          a.ids.add(step.id)
          p.steps.set(step.id, step)
        }
        for (const id of a.ids) {
          if (id === oldest) break
          a.ids.delete(id)
          p.steps.delete(id)
        }
        p.went ||= stepsLeftOut !== a.stepsLeftOut
        Object.assign(a, { oldest, stepsLeftOut })
      } else if (ev.type === 'ask') p.ask = ev.ask
      else {
        p.end = ev.turn
        p.wrote ??= { at: ev.turn.answer.length, text: '' }
      }
      pending.set(key, p)
      const t = now()
      const waits = acted(p) || p.ask !== undefined
      if (!waits && (quick(key, p, t) || nextAt <= t)) flush()
      else plan()
    },
    close() {
      clearTimeout(timer?.it as NodeJS.Timeout | undefined)
      timer = undefined
      pending.clear()
    },
  }
}

/** ADR-0174: a session, or an Antigravity Chat by Orca's id, which needs no process running. */
function handoffTarget(params: Record<string, unknown>): string {
  const chat = str(params, 'chat')
  const target = chat ? `${ORCA_SESSION_PREFIX}${chat}` : str(params, 'sessionId')
  if (!target) throw new Error('"sessionId" is required')
  return target
}

/** ADR-0174: what the sidebar showed when the user clicked; an older plugin says nothing of it. */
function handoffSeen(params: Record<string, unknown>): SessionHandoffSeen {
  const [from, run, ask, chat, session] = ['from', 'run', 'ask', 'chat', 'sessionId'].map((k) =>
    str(params, k),
  )
  return {
    ...(from ? { from } : {}),
    ...(run ? { run } : {}),
    ...(ask ? { ask } : {}),
    ...(session && !chat ? { session } : {}),
  }
}

/** ADR-0174: outcomes with the names the user knows; never the Brief's path. */
async function labelOutcomes(rt: Runtime, list: readonly OutcomeFile[]) {
  if (!list.length) return []
  const labels = accountLabels(rt, await rt.accounts())
  return list.map(({ brief: _brief, pid: _pid, ...o }) => ({
    ...o,
    fromLabel: labels.get(o.from) ?? o.from,
    ...(o.to ? { toLabel: labels.get(o.to) ?? o.to } : {}),
  }))
}

export function createOrcaBridgeHandler(opts: BridgeHandlerOptions) {
  const emit = opts.emit ?? (() => {})
  const env = opts.env ?? (process.env as Env)
  const side = sideEvents(emit)
  let openChats: ReadonlySet<string> | undefined
  let closedListing: { key: string; p: Promise<LiveSessionsResult> } | undefined
  const chatsKey = (chats?: ReadonlySet<string>) => (chats ? JSON.stringify([...chats].sort()) : '')
  let liveCache: {
    at: number
    ids: Set<string>
    listed?: LiveSessionsResult
    inFlight?: Promise<Set<string>>
  } = {
    at: 0,
    ids: new Set(),
  }
  let catCache: {
    owner: string
    asked: Set<string>
    at: number
    value?: ProjectCategories
    inFlight?: Promise<ProjectCategories | undefined>
  } | null = null
  /** ADR-0136: the listing the panel last got, which a click on one of its rows refers to. */
  let shown: SeenSessions | undefined
  let activeToolScan: { job: string; ctrl: AbortController } | null = null
  const quotaAskedAt = new Map<string, number>()
  const quotaAsking = new Map<string, Promise<void>>()
  // WHY: this program runs for days; a quota check or an account turned off since must hold for the next ask and start.
  // One at a time, so an older read never undoes a newer one; a config that cannot be read stops what asked for it.
  let configTurn: Promise<unknown> = Promise.resolve()
  const freshConfig = (rt: Runtime): Promise<void> => {
    const turn = configTurn.then(async () => {
      if (!rt.paths?.configFile) return
      const { loadConfig } = await import('./config.ts')
      const { quota, disabled, aliases, orca, handoff, agy } = await loadConfig(rt.paths.configFile)
      Object.assign(rt.config, { quota, disabled, aliases, orca, handoff, agy })
    })
    configTurn = turn.catch(() => {})
    return turn
  }
  let quotaLife = 0
  const refreshFamilyQuota = async (
    rt: Runtime,
    family: string,
  ): Promise<{ cooledDown: boolean; at?: string; retryAfterMs?: number }> => {
    const nowFn = opts.now ?? Date.now
    const cooldownMs = opts.quotaRefreshCooldownMs ?? ORCA_QUOTA_REFRESH_COOLDOWN_MS
    const life = quotaLife
    await freshConfig(rt)
    if (life !== quotaLife) return { cooledDown: true }
    if (rt.config.quota?.check?.[family] === false || inCi(rt.env)) return { cooledDown: true }
    const last = quotaAskedAt.get(family)
    const since = last === undefined ? Number.POSITIVE_INFINITY : nowFn() - last
    if (since < cooldownMs)
      return {
        cooledDown: true,
        at: new Date(last!).toISOString(),
        retryAfterMs: Math.max(0, cooldownMs - since),
      }
    let asking = quotaAsking.get(family)
    if (!asking) {
      const mine: { ask?: Promise<void> } = {}
      mine.ask = (async () => {
        const own = (await rt.accounts()).filter((a) => a.family === family)
        if (own.length && life === quotaLife) await rt.refreshQuota(own)
        if (quotaAsking.get(family) === mine.ask) quotaAskedAt.set(family, nowFn())
      })().finally(() => {
        if (quotaAsking.get(family) === mine.ask) quotaAsking.delete(family)
      })
      asking = mine.ask
      quotaAsking.set(family, mine.ask)
    }
    await asking
    if (life !== quotaLife) return { cooledDown: true }
    return { cooledDown: false, at: new Date(quotaAskedAt.get(family) ?? nowFn()).toISOString() }
  }

  const sideLive = () => {
    const live = shown?.listed.sessions ?? liveCache.listed?.sessions
    return live ? { live } : {}
  }
  const sideAbout = (params: Record<string, unknown>) => {
    const [session, sessionAccount] = [str(params, 'session'), str(params, 'sessionAccount')]
    if (!session || !sessionAccount) throw new Error('"session" and "sessionAccount" are required')
    return { session, sessionAccount }
  }

  // WHY: ADR-0165: requests run side by side and a lock keeps no order, so a box emptied right after it was typed in could
  // find its words again. Those of one draft follow each other; one that failed holds up nothing.
  const draftTurns = new Map<string, Promise<void>>()
  const draftTurn = <T>(id: string | undefined, run: () => Promise<T>): Promise<T> => {
    if (!id) return run()
    const turn = (draftTurns.get(id) ?? Promise.resolve()).then(run)
    const tail = turn.then(
      () => {},
      () => {},
    )
    draftTurns.set(id, tail)
    void tail.then(() => {
      if (draftTurns.get(id) === tail) draftTurns.delete(id)
    })
    return turn
  }

  // WHY: ADR-0164 the picker shows kept numbers at once; where nothing but Orca is open, no one else asked for newer ones.
  const dueAskedAt = { background: Number.NEGATIVE_INFINITY, 'look-background': Number.NEGATIVE_INFINITY }
  const askDueQuotas = async (rt: Runtime, looking: boolean): Promise<void> => {
    const fetch = looking ? 'look-background' : 'background'
    if (Date.now() - dueAskedAt[fetch] < DUE_ASK_GAP_MS) return
    dueAskedAt[fetch] = Date.now()
    const due = [...rt.families.values()].filter((f) => f.fetchQuota && !f.noHandoff)
    const started = Promise.all(due.map((f) => rt.handoff(f.id, { fetch }).catch(() => null)))
    // WHY: a Family with nothing kept waits seconds for its first answer; the menu does not.
    await Promise.race([started, new Promise((r) => setTimeout(r, DUE_ASK_WAIT_MS).unref())])
  }

  // WHY: ADR-0164 Antigravity's rows, the button and the status bar show these; without them they kept older numbers.
  const agyChats = async (rt: Runtime) => {
    if (!rt.families.has('agy')) return {}
    const orcaChat = await rt.orcaResolveChats([]).catch(() => undefined)
    return orcaChat ? { orcaChat } : {}
  }

  const quotaChecking = async (rt: Runtime) => [
    ...new Set(
      (await rt.accounts())
        .filter((a) => quotaBeingAsked(rt.paths.stateDir, a.family, a.name))
        .map((a) => a.family),
    ),
  ]

  function recordLive(listed: LiveSessionsResult): Set<string> {
    const ids = new Set<string>()
    for (const s of listed.sessions) {
      if (s.account && s.sessionId) ids.add(liveKey(s.account, s.sessionId))
    }
    if ((listed.startedAt ?? 0) < (liveCache.listed?.startedAt ?? 0)) return liveCache.ids
    liveCache = { ...liveCache, at: Date.now(), ids, listed }
    return ids
  }

  function refreshLiveInBackground(rt: Runtime): Promise<Set<string>> {
    if (liveCache.inFlight) return liveCache.inFlight
    const p = listNow(rt)
      .then(() => liveCache.ids)
      .catch(() => liveCache.ids)
      .finally(() => {
        if (liveCache.inFlight === p) liveCache.inFlight = undefined
      })
    liveCache.inFlight = p
    return p
  }

  function getLiveIdsNonBlocking(rt: Runtime): Set<string> {
    if (Date.now() - liveCache.at >= LIVE_IDS_TTL_MS) void refreshLiveInBackground(rt)
    return liveCache.ids
  }

  // WHY: on a cold bridge `history.list` can race ahead of `sessions.list`; wait briefly for the initial live scan
  // so fresh History rows carry `live: true` right away without blocking indefinitely (ADR-0129).
  async function getLiveIdsForHistory(rt: Runtime): Promise<Set<string>> {
    if (liveCache.at > 0) return getLiveIdsNonBlocking(rt)
    const pending = refreshLiveInBackground(rt)
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        pending,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 250)
          timer.unref?.()
        }),
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
    return liveCache.ids
  }

  // ADR-0133: what was closed a moment ago is what the user looks for, so a list of closed ones waits for a listing of
  // now, made with the chats Orca has open now. One that failed says nothing about any Account.
  async function listedForClosed(rt: Runtime, params: Record<string, unknown>): Promise<LiveSessionsResult> {
    noteChats(params)
    const want = chatsKey(openChats)
    const { listed, at } = liveCache
    if (listed && chatsKey(listed.chats) === want && Date.now() - at < CLOSED_IDS_TTL_MS) return listed
    const shared = closedListing?.key === want ? closedListing : { key: want, p: listNow(rt) }
    closedListing = shared
    return shared.p.finally(() => {
      if (closedListing === shared) closedListing = undefined
    })
  }

  async function listNow(
    rt: Runtime,
    onProcesses?: (p: readonly ProcessInfo[]) => void,
  ): Promise<LiveSessionsResult> {
    const listed = await listAndRecordSessions(rt, onProcesses ? { onProcesses } : {}, openChats)
    recordLive(listed)
    return listed
  }

  // WHY: one refresh of the panel asks for its sessions and then for the chats that sleep; both get one answer of Orca.
  let turnsAsked: { at: number; p: Promise<OrcaTurns> } | undefined
  function turnsNow(rt: Runtime): Promise<OrcaTurns> {
    if (!turnsAsked || Date.now() - turnsAsked.at > TURNS_TTL_MS)
      turnsAsked = {
        at: Date.now(),
        p: import('../panel/orca.ts').then((m) => orcaTurns(m.systemOrca(rt.env))),
      }
    return turnsAsked.p
  }

  function noteChats(params: Record<string, unknown>): void {
    openChats = Array.isArray(params.openChats)
      ? new Set(params.openChats.filter((c): c is string => typeof c === 'string').slice(0, 500))
      : undefined
  }

  function categoriesLookupFor(rt: Runtime): CategoriesLookup | undefined {
    if (!rt.projectCategoriesFrom) return undefined
    const owner = rt.projectCategoriesFrom
    return (projects: string[]) => {
      const list = [...new Set(projects.filter(Boolean))].sort()
      const now = Date.now()
      const covers = (c: NonNullable<typeof catCache>) =>
        c.owner === owner && list.every((p) => c.asked.has(p))
      if (catCache && covers(catCache)) {
        const age = now - catCache.at
        if (catCache.value && age < CATEGORIES_FRESH_MS) return Promise.resolve(catCache.value)
        if (catCache.value && age < CATEGORIES_MAX_MS) {
          if (!catCache.inFlight) {
            const entry = catCache
            entry.inFlight = rt
              .projectCategories([...entry.asked])
              .then((v) => {
                if (catCache === entry && v && !v.problem) {
                  entry.value = v
                  entry.at = Date.now()
                }
                return v
              })
              .catch(() => entry.value)
              .finally(() => {
                entry.inFlight = undefined
              })
          }
          return Promise.resolve(catCache.value)
        }
        if (catCache.inFlight) return catCache.inFlight
      }
      const merged =
        catCache && catCache.owner === owner ? [...new Set([...catCache.asked, ...list])].sort() : list
      const entry: NonNullable<typeof catCache> = { owner, asked: new Set(merged), at: now }
      const p = rt
        .projectCategories(merged)
        .then((v) => {
          if (catCache === entry && v && !v.problem) {
            entry.value = v
            entry.at = Date.now()
          } else if (catCache === entry) {
            catCache = null
          }
          return v
        })
        .catch(() => {
          if (catCache === entry) catCache = null
          return undefined
        })
        .finally(() => {
          entry.inFlight = undefined
        })
      entry.inFlight = p
      catCache = entry
      return p
    }
  }

  function stopToolScan(job?: string) {
    if (!activeToolScan) return false
    if (job && activeToolScan.job !== job) return false
    activeToolScan.ctrl.abort()
    activeToolScan = null
    return true
  }

  async function handle(
    method: string,
    params: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (method === 'ping') {
      return { protocol: ORCA_BRIDGE_PROTOCOL, version: opts.version ?? packageVersion() }
    }
    // WHY: ADR-0163: a reply of the user counts by when it came, however long sideby takes to load.
    const came = Date.now()
    const rt = await opts.getRuntime()
    const home = rt.paths.home
    // WHY: a caller that gave up while sideby was loading may already have asked again; opening now would open two.
    if (signal?.aborted) throw new Error('Request cancelled.')

    switch (method) {
      case 'meta': {
        const accounts = await rt.accounts()
        const aliasByRef = new Map<string, string>()
        for (const [short, entry] of Object.entries(rt.config.aliases ?? {})) {
          const ref = typeof entry === 'string' ? entry : entry.account
          if (ref && !aliasByRef.has(ref)) aliasByRef.set(ref, short)
        }
        const families = [...rt.families.values()].map((f) => ({
          id: f.id,
          title: f.title,
        }))
        // ADR-0139: the plugin's panels follow the language set for the Panel, read again as this program runs for days.
        const { loadConfig } = await import('./config.ts')
        const { panel, orca } = await loadConfig(rt.paths.configFile).catch(() => rt.config)
        return {
          families,
          ...(panel?.language ? { language: panel.language } : {}),
          // WHY: a plugin from before ADR-0160 offers the switch only where this is given, and one that is on must go off.
          ...(orca?.fillChat ? { fillChat: true } : {}),
          accounts: accounts.map((a) => ({
            ref: a.ref,
            family: a.family,
            label: aliasByRef.get(a.ref) || a.ref,
          })),
        }
      }

      case 'sessions.list': {
        noteChats(params)
        let procs: readonly ProcessInfo[] = []
        const [{ systemOrca }, listed, chains] = await Promise.all([
          import('../panel/orca.ts'),
          listNow(rt, (p) => {
            procs = p
          }),
          readHandoffChains(rt.paths.stateDir),
        ])
        const handed = await withResolvedHandoffs(chains, listed.sessions, () => rt.accounts())
        const orca = systemOrca(rt.env)
        const { sessions, tabs, turns } = await withAttention(
          rt.paths.stateDir,
          orca,
          await withRuns(rt.env, home, handed),
          { read: () => turnsNow(rt) },
        )
        shown = { listed: { ...listed, sessions }, procs }
        const panes = tabs.size ? await orcaPanes(orca) : new Map<string, string>()
        const at = (s: { account: string; sessionId: string }) => {
          const orcaTerminal = tabs.get(sessionKey(s))
          if (!orcaTerminal) return {}
          const orcaPane = panes.get(orcaTerminal)
          return { orcaTerminal, ...(orcaPane ? { orcaPane } : {}) }
        }
        return {
          sessions: sessions.map((s) => ({
            ...s,
            ...(s.orcaSessionId ? {} : at(s)),
            // WHY: ADR-0159: a chat's read mark is kept at this time, the only one that stays once the chat sleeps.
            ...(s.orcaSessionId && turnOf(turns, s)?.state === 'done'
              ? { orcaTurnAt: new Date(turnOf(turns, s)!.at).toISOString() }
              : {}),
            // WHY: an agy session in a data folder of its own resumes only with that folder named (ADR-0120).
            continueCommand: continueCommands(
              rt,
              s,
              s.resumeCommand.startsWith('agy --gemini-dir ') ? s.resumeCommand : undefined,
            ).continueCommand,
          })),
          problems: listed.problems,
        }
      }

      case 'sessions.chatReplies': {
        const items = Array.isArray(params.items) ? params.items.slice(0, 200) : []
        const chats = items.flatMap((x) => {
          const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
          const [sessionId, at, text] = [str(o, 'sessionId'), str(o, 'at'), str(o, 'text')]
          const w = (o.was && typeof o.was === 'object' ? o.was : {}) as Record<string, unknown>
          const [account, id, wasAt, wasText] = [
            str(w, 'account'),
            str(w, 'sessionId'),
            str(w, 'at'),
            str(w, 'text'),
          ]
          const was =
            account && id && wasAt && wasText
              ? { was: { account, sessionId: id, at: wasAt, text: wasText } }
              : {}
          return sessionId && at && text ? [{ sessionId, at, text, ...was }] : []
        })
        const turns = chats.length ? await turnsNow(rt) : undefined
        return { replies: await chatReplies(rt.paths.stateDir, chats, Date.now(), turns) }
      }

      case 'sessions.projects': {
        const folders = Array.isArray(params.folders) ? params.folders.slice(0, 1_000) : []
        const of = await projectsOf(folders.filter((f): f is string => typeof f === 'string'))
        return { projects: [...of].map(([folder, p]) => ({ folder, ...p })) }
      }

      case 'sessions.seen': {
        const items = Array.isArray(params.items) ? params.items.slice(0, 500) : []
        const targets = items.flatMap((x) => {
          const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
          const [account, sessionId, at] = [str(o, 'account'), str(o, 'sessionId'), str(o, 'at')]
          return account && sessionId && at ? [{ account, sessionId, at }] : []
        })
        await markSeen(rt.paths.stateDir, targets, { undo: bool(params, 'undo') })
        return { ok: true, marked: targets.length }
      }

      case 'history.list': {
        const q = parseHistoryQuery(params)
        const paths = q.group === 'project'
        if (paths && q.collapsed) q.collapsed = q.collapsed.map((k) => untildify(k, home))
        if (paths && q.expanded) q.expanded = q.expanded.map((k) => untildify(k, home))
        if (q.project) q.project = untildify(q.project, home)
        const categories = categoriesLookupFor(rt)
        const listed = q.closed ? await listedForClosed(rt, params) : undefined
        const live = await getLiveIdsForHistory(rt)
        const r = await searchHistory(rt, q, {
          live,
          ...(listed ? { listed } : {}),
          ...(categories ? { categories } : {}),
        })
        if (q.family || q.account) syncHistoryInBackground(rt)
        const key = (k: string) => (paths ? tildify(k, home) : k)
        return {
          ...r,
          ...(q.closed ? { closed: true } : {}),
          sessions: r.sessions.map((x) => {
            const v = viewSession(x, home)
            return v.group === undefined ? v : { ...v, group: key(v.group) }
          }),
          ...(r.groups ? { groups: r.groups.map((g) => ({ ...g, key: key(g.key) })) } : {}),
          problems: r.problems.map((p) => p.split(home).join('~')),
        }
      }

      case 'history.projects': {
        const q = parseHistoryQuery(params)
        const categories = categoriesLookupFor(rt)
        const listed = q.closed ? await listedForClosed(rt, params) : undefined
        const r = await historyProjects(rt, q, {
          ...(listed ? { listed } : {}),
          ...(categories ? { categories } : {}),
        })
        return {
          ...r,
          projects: r.projects.map((p) => ({ ...p, project: tildify(p.project, home) })),
          ...(r.problems ? { problems: r.problems.map((p) => p.split(home).join('~')) } : {}),
        }
      }

      case 'history.show': {
        const id = str(params, 'id')
        if (!id) throw new Error('"id" is required')
        const before = int(params, 'before', 1_000_000)
        const limit = int(params, 'limit', 500)
        const account = str(params, 'account')
        const raw = await historyShow(rt, id, {
          ...(before !== undefined ? { before } : {}),
          ...(limit !== undefined ? { limit: Math.max(1, limit) } : {}),
          ...(account ? { account } : {}),
        })
        const trimmed = trimShowForFrame(raw)
        const live = getLiveIdsNonBlocking(rt)
        const withLive =
          trimmed.session && live.has(liveKey(trimmed.session.account, trimmed.session.sessionId))
            ? { ...trimmed.session, live: true }
            : trimmed.session
        return { ...trimmed, session: viewSession(withLive, home) }
      }

      case 'history.open': {
        const id = str(params, 'id')
        if (!id) throw new Error('"id" is required')
        const account = str(params, 'account')
        const surface = str(params, 'surface')
        const r = await openHistorySession(rt, {
          id,
          ...(account ? { account } : {}),
          terminal: 'orca',
          ...(surface === 'chat' || surface === 'terminal' ? { surface } : {}),
          lang: params.lang === 'zh' ? 'zh' : 'en',
        })
        const { orcaSessionId: _oid, ...safe } = r
        return safe
      }

      case 'history.tools.start': {
        const q = parseHistoryQuery(params)
        if (!q.q?.trim()) throw new Error('Type the words to look for first.')
        if (q.project) q.project = untildify(q.project, home)
        stopToolScan()
        const job = randomBytes(8).toString('hex')
        const ctrl = new AbortController()
        activeToolScan = { job, ctrl }
        const tag = int(params, 'tag', Number.MAX_SAFE_INTEGER)
        const about = { job, ...(tag !== undefined ? { tag } : {}), ...(q.closed ? { closed: true } : {}) }
        if (signal) signal.addEventListener('abort', () => ctrl.abort(), { once: true })
        const skip = Array.isArray(params.skip)
          ? new Set(params.skip.filter((x): x is string => typeof x === 'string').slice(0, 500))
          : undefined
        const started = Date.now()
        const listed = q.closed ? await listedForClosed(rt, params) : undefined
        const live = getLiveIdsNonBlocking(rt)
        void (async () => {
          const hits: ReturnType<typeof viewSession>[] = []
          let done = 0
          let total = 0
          let lastEmit = 0
          let error: string | undefined
          try {
            for await (const hit of scanToolOutput(rt, q, {
              signal: ctrl.signal,
              live,
              ...(listed ? { listed } : {}),
              ...(skip ? { skip } : {}),
              onProgress: (d, t) => {
                done = d
                total = t
                const now = Date.now()
                if (now - started > TOOL_SCAN_MAX_MS) ctrl.abort()
                else if (now - lastEmit >= 250) {
                  lastEmit = now
                  emit({ event: 'tools.progress', ...about, done, total, hits, finished: false })
                }
              },
            })) {
              hits.push(viewSession(hit.session, home))
              lastEmit = Date.now()
              emit({ event: 'tools.progress', ...about, done, total, hits, finished: false })
              if (hits.length >= TOOL_SCAN_MAX_HITS) break
            }
          } catch (err) {
            if (!ctrl.signal.aborted) {
              error = (err instanceof Error ? err.message : String(err)).split(home).join('~')
            }
          } finally {
            if (activeToolScan?.job === job) activeToolScan = null
            emit({
              event: 'tools.progress',
              ...about,
              done,
              total,
              hits,
              finished: true,
              cancelled: ctrl.signal.aborted,
              ...(error ? { error } : {}),
            })
          }
        })()
        return { job }
      }

      case 'history.tools.cancel': {
        return { stopped: stopToolScan(str(params, 'job')) }
      }

      case 'history.index.clear': {
        const info = await historyIndexInfo(rt, { clear: true })
        return { ...info, path: tildify(info.path, home) }
      }

      // ADR-0135: the skills in `cwd`; `family` or `account` (a ref) answers for that Host, with `all` also what it does
      // not load, marked. Nothing is cached: every folder read again costs about 15 ms, and an edit shows at once.
      case 'skills.list': {
        const cwd = str(params, 'cwd')
        const [family, account] = [str(params, 'family'), str(params, 'account')]
        const [list, anywhere] = await Promise.all([
          rt.skillList({
            dir: cwd ? resolve(untildify(cwd, home)) : home,
            ...(family ? { family } : {}),
            ...(account ? { account } : {}),
            ...(bool(params, 'all') ? { all: true } : {}),
          }),
          rt.skillCalls(),
        ])
        return { ...list, anywhere }
      }

      // ADR-0177: with `apply` only after the user said yes in the panel to what the plan shows.
      case 'skills.anywhere': {
        const setup = rt.skillCallsSetup('agy')
        if (bool(params, 'undo')) return setup.teardown()
        return bool(params, 'apply') ? setup.apply() : setup.plan()
      }

      // ADR-0141: the choice is config `skillWorkflow`, the same for every list.
      case 'skills.workflow': {
        const [cwd, id] = [str(params, 'cwd'), str(params, 'id')]
        if (!id) throw new Error('"id" is required')
        return rt.skillWorkflow({ dir: cwd ? resolve(untildify(cwd, home)) : home, id, apply: true })
      }

      // ADR-0143: moves skills to "only when you call it" and back (config `manualSkills`); without `apply` only what
      // would change. An undo is the same call the other way with `restore`.
      case 'skills.manual': {
        const [cwd, account] = [str(params, 'cwd'), str(params, 'account')]
        const names = Array.isArray(params.names)
          ? params.names.filter((x): x is string => typeof x === 'string').slice(0, 200)
          : []
        return rt.skillManual({
          dir: cwd ? resolve(untildify(cwd, home)) : home,
          names,
          off: bool(params, 'off'),
          apply: bool(params, 'apply'),
          restore: bool(params, 'restore'),
          ...(account ? { account } : {}),
        })
      }

      // ADR-0135: how often each of `names` was called and when last; asked after the list, never with it.
      case 'skills.usage': {
        const names = Array.isArray(params.names)
          ? params.names.filter((x): x is string => typeof x === 'string').slice(0, 2_000)
          : []
        return skillCalls(rt, names)
      }

      // ADR-0136: the follow-up skills for sessions of these Accounts in these folders; asked beside the list, never with it.
      case 'skills.chips': {
        const places = (Array.isArray(params.places) ? params.places.slice(0, 100) : []).flatMap((x) => {
          const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
          const [account, cwd] = [str(o, 'account'), str(o, 'cwd')]
          return account && cwd ? [{ account, dir: resolve(untildify(cwd, home)) }] : []
        })
        const { known, chips } = await skillChips(rt, places, (names) => skillFollowUps(rt, names))
        return { known, chips: places.map((p) => ({ ...p, skills: chips[liveKey(p.account, p.dir)] ?? [] })) }
      }

      // ADR-0136: `name` and the sessions, never a text; without `apply` only what would happen.
      case 'skills.send': {
        const name = str(params, 'name')
        const targets = (Array.isArray(params.targets) ? params.targets.slice(0, 100) : []).flatMap(
          (x): SkillSendTarget[] => {
            const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
            const [sessionId, account, since] = [str(o, 'sessionId'), str(o, 'account'), str(o, 'since')]
            return sessionId && account ? [{ sessionId, account, ...(since ? { since } : {}) }] : []
          },
        )
        if (!name || !targets.length) throw new Error('"name" and "targets" are required')
        return {
          sessions: await rt.skillSend({
            name,
            targets,
            apply: params.apply === true,
            ...(shown ? { known: shown } : {}),
          }),
        }
      }

      // ADR-0139: what to type for `name` in this terminal, or why not; the plugin types it and says so with `skills.typed`.
      case 'skills.add': {
        const [name, terminal, family] = [str(params, 'name'), str(params, 'terminal'), str(params, 'family')]
        const [account, cwd] = [str(params, 'account'), str(params, 'cwd')]
        if (!name || !terminal || !family) throw new Error('"name", "terminal" and "family" are required')
        const at = { ...(account ? { account } : {}), ...(cwd ? { cwd: resolve(untildify(cwd, home)) } : {}) }
        return rt.skillAdd({ name, terminal, family, ...at, screen: params.screen })
      }

      case 'skills.typed': {
        const { typedSkill } = await import('./skill-send.ts')
        await typedSkill({ terminal: str(params, 'terminal') ?? '', typed: params.typed === true })
        return {}
      }

      case 'orca.chats': {
        const ids = Array.isArray(params.ids)
          ? params.ids.filter((x): x is string => typeof x === 'string').slice(0, 100)
          : []
        let titles: Record<string, string> | undefined
        if (params.titles && typeof params.titles === 'object' && !Array.isArray(params.titles)) {
          titles = Object.create(null) as Record<string, string>
          for (const [k, v] of Object.entries(params.titles as Record<string, unknown>)) {
            if (typeof v === 'string') titles[k] = v
          }
        }
        return rt.orcaResolveChats(ids, titles ? { titles } : undefined)
      }

      case 'orca.target': {
        const value = str(params, 'value')
        if (!value) throw new Error('"value" is required')
        return rt.orcaTargetApply(value)
      }

      case 'orca.fillChat': {
        // ADR-0160: only a plugin from before it still asks. Read again from the config as this program runs for days.
        // A config that cannot be read is an error here, which that plugin takes as off.
        if (params.enabled === undefined) {
          const { loadConfig } = await import('./config.ts')
          return { fillChat: (await loadConfig(rt.paths.configFile)).orca?.fillChat === true }
        }
        if (typeof params.enabled !== 'boolean') throw new Error('"enabled" must be true or false')
        return rt.orcaFillChatApply(params.enabled)
      }

      case 'orca.autoTag': {
        if (typeof params.enabled !== 'boolean') throw new Error('"enabled" is required')
        return rt.orcaAutoTagApply(params.enabled)
      }

      case 'orca.tag': {
        const id = str(params, 'id')
        if (!id) throw new Error('"id" is required')
        return rt.orcaTagApply(id)
      }

      case 'orca.launchChat': {
        const account = str(params, 'account')
        const rawCwd = str(params, 'cwd')
        const cwd = rawCwd ? untildify(rawCwd, home) : undefined
        const worktree = str(params, 'worktree')
        const workspaceName = str(params, 'workspaceName')
        const launcher = opts.launchBlankChat ?? launchBlankAgyInOrcaChat
        const res = await launcher(rt, {
          ...(account ? { account } : {}),
          ...(cwd ? { cwd } : {}),
          ...(worktree ? { worktree } : {}),
          ...(workspaceName ? { workspaceName } : {}),
        })
        if (!res.ok) return res
        // WHY: never send raw Orca session ids to the isolated panel frame (ADR-0088, ADR-0129).
        const { orcaSessionId: _oid, ...safe } = res
        return safe
      }

      case 'orca.refreshQuota': {
        const asked = await refreshFamilyQuota(rt, 'agy')
        const orcaChat = await rt.orcaResolveChats([])
        return {
          ok: true,
          orcaChat,
          refreshedAt:
            asked.at ?? orcaChat.quotaUpdatedAt ?? new Date((opts.now ?? Date.now)()).toISOString(),
          cooledDown: asked.cooledDown,
          ...(asked.retryAfterMs !== undefined ? { retryAfterMs: asked.retryAfterMs } : {}),
        }
      }

      case 'start.choices': {
        await freshConfig(rt)
        const asked = askDueQuotas(rt, params.looking === true)
        const [choices, chats] = await Promise.all([startChoices(rt), agyChats(rt)])
        await asked
        const checking = await quotaChecking(rt)
        return { ...choices, ...chats, ...(checking.length ? { checking } : {}) }
      }

      case 'start.open': {
        const target = str(params, 'target')
        const cwd = str(params, 'cwd')
        if (!target) throw new Error('"target" is required')
        if (!cwd)
          return {
            ok: false,
            reason: 'no-workspace',
            detail: 'Open a workspace in Orca first, then try again.',
          }
        await freshConfig(rt)
        const r = await (opts.startInOrca ?? startInOrca)(rt, {
          target,
          cwd: untildify(cwd, home),
          ...(params.folder === true ? { folder: true } : {}),
          ...(signal ? { signal } : {}),
        })
        // WHY: the recovery command holds local paths and a one-time task id, which the isolated panel never gets.
        return r.ok ? r : { ok: false, reason: r.reason, detail: r.detail }
      }

      case 'start.signIn': {
        const account = str(params, 'account')
        if (!account) throw new Error('"account" is required')
        const { openLoginInTerminal } = await import('./ask.ts')
        const r = await openLoginInTerminal(rt, account, signal)
        return r.opened ? { ok: true } : { ok: false, reason: r.reason, detail: r.detail }
      }

      case 'start.refresh': {
        const family = str(params, 'family')
        if (!family || !rt.families.has(family)) throw new Error('"family" must name an AI sideby knows')
        const asked = await refreshFamilyQuota(rt, family)
        return { ...(await startChoices(rt)), ...(await agyChats(rt)), cooledDown: asked.cooledDown }
      }

      case 'sessions.restart': {
        const sessionId = str(params, 'sessionId')
        const account = str(params, 'account')
        if (!sessionId || !account) throw new Error('"sessionId" and "account" are required')
        const { systemOrca } = await import('../panel/orca.ts')
        const launcher = askLauncher()
        const problem = launcherProblem(launcher)
        if (problem) throw new Error(problem.detail)
        const procs = systemDeps(rt.env)
        const [item] = await restartSessions(
          {
            orca: systemOrca(rt.env),
            processes: () => procs.processes(),
            sessions: () => listLiveSessions(rt),
            accountRef: (w) =>
              rt.resolve(w).then(
                (x) => x.ref,
                () => undefined,
              ),
            launcher,
            caller: { pid: process.pid },
            ...restartChecks(rt),
            sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
          },
          {
            targets: [],
            all: false,
            apply: params.apply === true,
            families: new Set(rt.families.keys()),
            exact: { sessionId, account },
          },
        )
        if (!item) throw new Error('This session is no longer running; refresh the list.')
        const manual = item.reason === 'shell-busy' || item.reason === 'resume-not-sent'
        const { command, detail: _detail, ...shown } = item
        return manual && command ? { ...shown, command } : shown
      }

      // ADR-0174: only the user's own click in the sidebar sends these, after it showed the account's warnings.
      case 'handoff.plan': {
        const target = handoffTarget(params)
        const { sessionHandoffPlan } = await import('./session-handoff.ts')
        const plan = await sessionHandoffPlan(rt, target)
        return plan.pending ? { ...plan, pending: (await labelOutcomes(rt, [plan.pending]))[0] } : plan
      }

      case 'handoff.request': {
        const target = handoffTarget(params)
        const now = params.now === true
        const to = str(params, 'to')
        if (!to && !now) throw new Error('"to" is required')
        const { requestSessionHandoff } = await import('./session-handoff.ts')
        return requestSessionHandoff(rt, target, {
          ...(to ? { to } : {}),
          byUser: true,
          ...(now ? { now } : {}),
          seen: handoffSeen(params),
        })
      }

      case 'handoff.cancel': {
        const target = handoffTarget(params)
        const { cancelSessionHandoff } = await import('./session-handoff.ts')
        return cancelSessionHandoff(rt, target, {}, handoffSeen(params))
      }

      case 'handoff.outcomes': {
        const { shownOutcomes } = await import('./session-handoff.ts')
        return { outcomes: await labelOutcomes(rt, await shownOutcomes(rt)) }
      }

      case 'sessions.send': {
        const sessionId = str(params, 'sessionId')
        const text = (str(params, 'text') ?? '').trim()
        if (!sessionId) throw new Error('"sessionId" is required')
        if (!text) throw new Error('Write a message first.')
        if (text.length > MAX_MESSAGE_TEXT)
          throw new Error(`The message is over ${MAX_MESSAGE_TEXT} characters; shorten it.`)
        const receipt = await sendMessage(rt, sessionId, { text, fromUser: true })
        return {
          id: receipt.id,
          status: receipt.status,
          ...(receipt.note ? { note: receipt.note } : {}),
          ...(receipt.status === 'paste-needed' && receipt.pasteText ? { pasteLine: receipt.pasteText } : {}),
        }
      }

      // ADR-0150, spec §3.64: side chats. `ask` answers once the question is on its way; the text comes as events.
      case 'sidechat.ask': {
        const known = shown?.listed.sessions ?? liveCache.listed?.sessions
        const optional = Object.fromEntries(
          (['chat', 'session', 'sessionAccount', 'account', 'model', 'effort', 'read'] as const).flatMap(
            (k) => {
              const v = str(params, k)
              return v ? [[k, v]] : []
            },
          ),
        )
        if (typeof params.draft === 'string') await draftTurns.get(params.draft)
        // WHY: ADR-0171: its save may still be on the way, and would bring the kept question back after it was taken.
        const queued = str(params, 'queued')
        if (queued && optional.chat) await draftTurns.get(optional.chat)
        const { chat, turn } = await (opts.askSide ?? askSide)(
          rt,
          {
            question: str(params, 'question') ?? '',
            ...optional,
            ...(params.effort === '' ? { effort: '' } : {}),
            ...(params.remember === false ? { remember: false } : {}),
            ...(typeof params.rememberRead === 'boolean' ? { rememberRead: params.rememberRead } : {}),
            ...(params.quotes == null ? {} : { quotes: params.quotes as string[] }),
            ...(params.follow === true ? { follow: true } : {}),
            ...(params.files == null ? {} : { files: params.files as { id: string; name: string }[] }),
            ...(params.skills == null ? {} : { skills: params.skills as { name: string }[] }),
            ...(params.draft == null ? {} : { draft: params.draft as string }),
            ...(params.expect ? { expect: params.expect } : {}),
            ...(queued ? { queued } : {}),
          },
          side.on,
          { ...(known ? { live: known } : {}), ...(signal ? { signal } : {}) },
        )
        // ADR-0165: what comes after this is a `stage` of `sidechat.progress`, once the Host shows it.
        const stage: SideStage = 'starting'
        return { chat: { ...chat, turns: undefined, questions: chat.turns.length }, turn, stage }
      }

      // ADR-0161: who answers is kept when it is chosen; a file comes in pieces that fit Orca's 64 KiB.
      case 'sidechat.choose': {
        const optional = Object.fromEntries(
          (['account', 'model', 'effort', 'read'] as const).flatMap((k) => {
            const v = str(params, k)
            return v ? [[k, v]] : []
          }),
        )
        return chooseSide(rt, {
          for: str(params, 'for') ?? '',
          ...optional,
          ...(params.effort === '' ? { effort: '' } : {}),
          ...(params.follow === true ? { follow: true } : {}),
        })
      }

      case 'sidechat.attach': {
        const id = str(params, 'id')
        if (params.drop === true) return detachSide(rt, id ?? '').then(() => ({ dropped: true }))
        const path = str(params, 'path')
        if (path) return attachSidePath(rt, { ...sideAbout(params), path }, sideLive())
        return attachSide(rt, {
          ...(id ? { id } : {}),
          at: typeof params.at === 'number' ? params.at : 0,
          data: str(params, 'data') ?? '',
          name: str(params, 'name') ?? '',
          last: params.last === true,
        })
      }

      // ADR-0165: what can be chosen for a question about this session; both only read.
      case 'sidechat.skills':
        return sideSessionSkills(rt, sideAbout(params), sideLive())

      case 'sidechat.files': {
        const q = str(params, 'q')
        return sideSessionFiles(rt, { ...sideAbout(params), ...(q ? { q } : {}) }, sideLive())
      }

      // ADR-0165: a question typed and not sent; with nothing in it what was kept goes.
      case 'sidechat.draft': {
        const { id, chat, session, sessionAccount, question, quotes, files, skills } = params
        // ADR-0171: `next` is the question kept above the box, in the same row as the box of its side chat.
        const next = params.next === true ? true : undefined
        const { queued, replaces } = next ? params : ({} as typeof params)
        const given = {
          id,
          chat,
          session,
          sessionAccount,
          question: question ?? '',
          quotes,
          files,
          skills,
          next,
          queued,
          replaces,
          yields: !next && params.yields === true ? true : undefined,
        }
        const draft = Object.fromEntries(Object.entries(given).filter(([, v]) => v != null))
        return draftTurn(str(params, 'chat') ?? str(params, 'id'), () =>
          saveSideDraft(rt, draft as unknown as SideDraftInput),
        )
      }

      case 'sidechat.capture':
        return captureSide(rt)

      case 'sidechat.file':
        return readSideFile(
          rt,
          str(params, 'id') ?? '',
          str(params, 'chat'),
          typeof params.at === 'number' ? params.at : 0,
        )

      case 'sidechat.list': {
        const [account, sessionId] = [str(params, 'account'), str(params, 'sessionId')]
        if (Boolean(account) !== Boolean(sessionId))
          throw new Error('Give both "account" and "sessionId", or neither for every side chat')
        const session = account && sessionId ? { account, sessionId } : undefined
        const [chats, drafts] = await Promise.all([
          listSide(rt, session),
          session && listSideDrafts(rt, session),
        ])
        return {
          // ADR-0171: what this sideby can do that an older one cannot; a panel asks for it only when this says so.
          ...(drafts ? { drafts, can: { next: true } } : {}),
          chats: chats.map(({ turns, kept, ...c }) => ({
            ...c,
            // WHY: a list of every chat must stay inside Orca's frame limit; `show` brings the text.
            ...(kept ? { kept: { ...kept, text: undefined } } : {}),
            questions: turns.length,
            status: turns.at(-1)?.status,
            turn: turns.at(-1)?.id,
            ...askingMark({ turns }),
          })),
        }
      }

      case 'sidechat.show': {
        const chat = await getSide(rt, str(params, 'chat') ?? '')
        const [draft, next] = await Promise.all([sideDraftOf(rt, chat.id), sideDraftOf(rt, chat.id, true)])
        return { chat: trimSide(chat), ...(draft ? { draft } : {}), ...(next ? { next } : {}) }
      }

      // ADR-0163: the user's yes, no or answers to what an answer waits for, also when another process runs it.
      case 'sidechat.reply':
        return replySide(
          rt,
          {
            chat: str(params, 'chat') ?? '',
            turn: str(params, 'turn') ?? '',
            ask: str(params, 'ask') ?? '',
            allow: params.allow as boolean,
            ...(params.answers == null ? {} : { answers: params.answers as SideReply['answers'] & object }),
          },
          came,
        )

      case 'sidechat.stop': {
        const r = await stopSide(rt, str(params, 'chat') ?? '', str(params, 'turn'))
        return r.stopped ? r : { ...r, chat: trimSide(r.chat) }
      }

      case 'sidechat.remove':
        return { removed: (await removeSide(rt, str(params, 'chat') ?? '', keptRev(params))).id }

      // ADR-0155: saved here, taken by the session itself; nothing is sent to it.
      case 'sidechat.keep':
        return {
          chat: trimSide(await keepSide(rt, str(params, 'chat') ?? '', keptInput(params), keptRev(params))),
        }

      case 'sidechat.accounts': {
        const known = shown?.listed.sessions ?? liveCache.listed?.sessions
        return sideAccounts(
          rt,
          { family: str(params, 'family'), for: str(params, 'for'), session: str(params, 'session') },
          known ? { live: known } : {},
        )
      }

      case 'sidechat.models': {
        const account = str(params, 'account')
        if (!account) throw new Error('"account" is required')
        return sideModels(rt, account, signal)
      }

      case 'panel.ensureUrl': {
        const url = await (opts.ensurePanelUrl ? opts.ensurePanelUrl(rt) : defaultEnsurePanelUrl(rt))
        return { url }
      }

      default:
        throw new Error(`unknown bridge method "${method}"`)
    }
  }

  function warm(rt: Runtime): void {
    void refreshLiveInBackground(rt)
  }

  function close(): void {
    stopToolScan()
    side.close()
    closeSide()
    catCache = null
    liveCache = { at: 0, ids: new Set() }
    quotaLife++
    quotaAskedAt.clear()
    quotaAsking.clear()
  }

  return { handle, warm, close, env }
}

export async function runOrcaBridge(
  stdin: Readable,
  stdout: Writable,
  opts: Partial<BridgeHandlerOptions> = {},
): Promise<number> {
  const rtRef: { current: Promise<Runtime> | null } = { current: null }
  const getRuntime =
    opts.getRuntime ??
    (() => {
      rtRef.current ??= createRuntime().then((rt) => {
        // WHY: kick off a non-blocking incremental History Index sync as soon as the bridge warms up (ADR-0129).
        syncHistoryInBackground(rt)
        return rt
      })
      return rtRef.current
    })

  const writeLine = (payload: object) => {
    if (stdout.writableEnded || stdout.destroyed) return
    try {
      stdout.write(`${JSON.stringify(payload)}\n`)
    } catch {}
  }

  const bridge = createOrcaBridgeHandler({
    ...opts,
    getRuntime,
    emit: (ev) => writeLine(ev),
  })

  // WHY: start warming Runtime, SQLite, and live-session IDs immediately on process start so the first request hits a hot cache.
  void getRuntime()
    .then((rt) => {
      bridge.warm(rt)
      void maybeSyncOrcaPluginOnBridgeStart(rt, process.env)
    })
    .catch(() => {
      rtRef.current = null
    })

  const inFlight = new Map<number | string, AbortController>()
  const rl = createInterface({ input: stdin, crlfDelay: Number.POSITIVE_INFINITY })

  rl.on('line', (line) => {
    if (!line.trim()) return
    if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) {
      writeLine({ id: null, ok: false, error: 'request line too large' })
      return
    }
    let req: BridgeRequest
    try {
      req = JSON.parse(line) as BridgeRequest
    } catch {
      writeLine({ id: null, ok: false, error: 'invalid JSON request' })
      return
    }
    const id = req?.id
    if (id === undefined || id === null) return
    if (req.cancel === true) {
      inFlight.get(id)?.abort()
      return
    }
    const method = typeof req.method === 'string' ? req.method : ''
    const params =
      req.params && typeof req.params === 'object' && !Array.isArray(req.params) ? req.params : {}
    const ctrl = new AbortController()
    inFlight.set(id, ctrl)
    void bridge
      .handle(method, params, ctrl.signal)
      .then(
        (result) => {
          if (!ctrl.signal.aborted) writeLine({ id, ok: true, result })
        },
        (err: unknown) => {
          if (ctrl.signal.aborted) return
          const msg = err instanceof Error ? err.message : String(err)
          const code =
            typeof (err as { code?: unknown })?.code === 'string' ? (err as { code: string }).code : undefined
          const { command, request, choice } = (err ?? {}) as Record<string, unknown>
          writeLine({
            id,
            ok: false,
            error: msg,
            ...(code ? { code } : {}),
            ...(typeof command === 'string' ? { command } : {}),
            ...(typeof request === 'string' ? { request } : {}),
            ...(choice && typeof choice === 'object' ? { choice } : {}),
          })
        },
      )
      .finally(() => {
        if (inFlight.get(id) === ctrl) inFlight.delete(id)
      })
  })

  await new Promise<void>((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      rl.close()
      for (const ctrl of inFlight.values()) ctrl.abort()
      inFlight.clear()
      bridge.close()
      resolve()
    }
    rl.once('close', finish)
    stdin.once('error', finish)
    process.once('SIGTERM', finish)
    process.once('SIGINT', finish)
  })

  if (rtRef.current) {
    const rt = await rtRef.current.catch(() => null)
    if (rt) await closeHistory(rt).catch(() => {})
  }
  return 0
}

// WHY: opening Orca after an external `npm i -g sideby` starts `orca-bridge` with the new CLI; trigger detached
// local catch-up sync so the installed plugin matches the running CLI without extra user steps (ADR-0119).
async function maybeSyncOrcaPluginOnBridgeStart(rt: Runtime, env: Env): Promise<void> {
  if (!rt?.paths?.home || checksOff(env, rt.config ?? {}) || localBuild() !== null) return
  try {
    const [{ orcaPluginUpdatePlan }, method, cache] = await Promise.all([
      import('./orca-plugin.ts'),
      installMethod(env).catch(() => null),
      readUpdateCache(rt.paths),
    ])
    if (!method || method.kind === 'local') return
    const current = packageVersion()
    const plan = await orcaPluginUpdatePlan(rt.paths.home, current, env, {
      fast: true,
      packageDir: method.packageDir,
    }).catch(() => null)
    if (!orcaPluginAutoPending(cache, current, rt.config ?? {}, orcaPluginBehind(plan), new Date())) return
    const cliMain = fileURLToPath(
      new URL(`../cli/main${extname(fileURLToPath(import.meta.url))}`, import.meta.url),
    )
    const child = spawn(process.execPath, [cliMain, 'update-check'], {
      env: env as NodeJS.ProcessEnv,
      detached: true,
      stdio: 'ignore',
    })
    child.on('error', () => {})
    child.unref()
  } catch {
    // WHY: background plugin sync must never disrupt the live bridge session (ADR-0119).
  }
}
