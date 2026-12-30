// WHY: ADR-0130. What a user needs to see to act on a Live Session without opening it: the question it waits on, the end
// of its last reply, and whether that reply was looked at. Read from the end of the Session's record, never written
// anywhere; the only thing kept is when a reply was looked at (session-seen.ts).
import { lstat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { historyReader } from '../families/history.ts'
import type { OrcaDeps } from '../panel/orca.ts'
import type { Runtime } from '../runtime.ts'
import { type LiveSession, type LiveSessionsResult, sortSessions } from './live-sessions.ts'
import { mapLimit, type ProcessInfo } from './live-sessions-procs.ts'
import { orcaTerminals } from './orca-terminals.ts'
import { type OrcaTurn, type OrcaTurns, orcaTurns, turnOf, turnsOf } from './orca-turns.ts'
import { type UrgentCategory, urgentCategory } from './pending-urgent.ts'
import {
  isNewAgain,
  isUnread,
  markSeen,
  readSeen,
  type SeenTarget,
  UNREAD_MAX_AGE_MS,
} from './session-seen.ts'
import { typedReply } from './unattended-followup.ts'
import type { PendingDecision, PendingKind } from './unattended-pending.ts'

export interface WaitingFor {
  id: string
  kind: PendingKind
  text: string
  at: string
  urgent?: UrgentCategory
  more?: number
}

export interface LastReply {
  text: string
  at?: string
}

export const PREVIEW_MAX = 240
const TAIL_START = 256 * 1024
const REPLY_MAX = 4 * 1024 * 1024
const DECISION_MAX = 32 * 1024 * 1024
const MEMO_MAX = 512
const REPLY_WAIT_MS = 2_000

const MARKER = /^(?:需要你拍板|Needs your decision)\s*[:：]?\s*/i

export function previewText(text: string): string {
  const plain = stripVTControlCharacters(text.slice(0, 8_000))
    .replace(/[^\S\n]|(?!\n)\p{Cc}|[\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/^[ \t]*(?:#{1,6}|>|[-*+])[ \t]+/gm, '')
    .replace(/^[ \t]*\|?[ \t:|-]{3,}$/gm, ' ')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(MARKER, '')
  const chars = [...plain]
  return chars.length <= PREVIEW_MAX
    ? plain
    : `${chars
        .slice(0, PREVIEW_MAX - 1)
        .join('')
        .trimEnd()}…`
}

interface Tail {
  sig: string
  back: number
  reply?: LastReply
  typedAt?: number
}

const tails = new Map<string, Tail>()

/** WHY: Session History keys an Antigravity record by its database, not by the transcript a Live Session names. */
function recordOf(family: string, transcript: string): string {
  if (family !== 'agy') return transcript
  const conversation = dirname(dirname(dirname(transcript)))
  return join(resolve(conversation, '..', '..'), 'conversations', `${conversation.split('/').at(-1)}.db`)
}

/**
 * WHY: the last reply in a record and when the user last typed. It starts near the end and goes further back only while no
 * reply was found, or while a decision kept at `since` could still have an answer further up.
 */
async function readTail(family: string, transcript: string, since = Infinity): Promise<Tail | undefined> {
  const reader = historyReader(family)
  if (!reader) return undefined
  const st = await lstat(transcript).catch(() => null)
  if (!st?.isFile()) return undefined
  const sig = `${st.ino}:${st.size}:${st.mtimeMs}`
  const hit = tails.get(transcript)
  if (hit?.sig === sig && hit.back <= since) return hit
  let reply: Tail['reply']
  for (let size = TAIL_START; ; size = Math.min(size * 4, size < REPLY_MAX ? REPLY_MAX : DECISION_MAX)) {
    const start = Math.max(0, st.size - size)
    const tail: Tail = { sig, back: since }
    let first: number | undefined
    for await (const m of reader.messages(recordOf(family, transcript), start)) {
      const at = m.at ? Date.parse(m.at) : Number.NaN
      if (Number.isFinite(at)) first ??= at
      if (m.role === 'assistant' && size <= REPLY_MAX) reply = { text: m.text, ...(m.at ? { at: m.at } : {}) }
      else if (
        m.role === 'user' &&
        Number.isFinite(at) &&
        (!m.origin || m.origin === 'human') &&
        typedReply(m.text)
      )
        tail.typedAt = at
    }
    const decided =
      since === Infinity ||
      tail.typedAt !== undefined ||
      (first !== undefined && first <= since) ||
      size >= DECISION_MAX
    if (start === 0 || (decided && (reply || size >= REPLY_MAX))) {
      if (reply) tail.reply = { ...reply, text: previewText(reply.text) }
      tails.delete(transcript)
      tails.set(transcript, tail)
      if (tails.size > MEMO_MAX) tails.delete(tails.keys().next().value!)
      return tail
    }
  }
}

/** WHY: a record on a slow disk must not hold the whole listing; past `ms` the caller goes on without it. */
export async function within<T>(ms: number, work: Promise<T>): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<undefined>((done) => {
    timer = setTimeout(() => done(undefined), Math.max(0, ms))
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

export const decides = (s: LiveSession) => (d: PendingDecision) =>
  !d.doneAt && d.sessionId === s.sessionId && d.family === s.family && (!d.account || d.account === s.account)

/** ADR-0130: the decisions still waiting. One the user typed an answer to in its Session no longer holds it up. */
export async function openDecisions(
  sessions: readonly LiveSession[],
  decisions: readonly PendingDecision[],
): Promise<(s: LiveSession) => PendingDecision[]> {
  const answered = new Set<string>()
  const key = (s: LiveSession, d: PendingDecision) => `${s.account} ${s.sessionId} ${d.id}`
  await mapLimit(sessions, 8, async (s) => {
    const mine = decisions.filter(decides(s))
    if (!mine.length || !s.transcript) return
    const since = Math.min(...mine.map((d) => Date.parse(d.at)))
    const tail = await readTail(s.family, s.transcript, since).catch(() => undefined)
    for (const d of mine) if (tail?.typedAt && tail.typedAt > Date.parse(d.at)) answered.add(key(s, d))
  })
  return (s) => decisions.filter((d) => decides(s)(d) && !answered.has(key(s, d)))
}

export function waitingFor(decisions: readonly PendingDecision[]): WaitingFor | undefined {
  const mine = [...decisions].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const d = mine.find((x) => urgentCategory(x)) ?? mine[0]
  if (!d) return undefined
  const urgent = urgentCategory(d)
  return {
    id: d.id,
    kind: d.kind,
    text: previewText(d.text),
    at: d.at,
    ...(urgent ? { urgent } : {}),
    ...(mine.length > 1 ? { more: mine.length - 1 } : {}),
  }
}

/** ADR-0130: Account name the read marks of Orca chats are kept under, by the chat's own id. */
export const ORCA_CHATS = 'orca'
const CHAT_NEW_MS = 24 * 60 * 60 * 1000

// WHY: the Host writes the reply a moment before Orca ends the turn, and the two clocks round differently.
const TURN_SLACK_MS = 2_000
/** ADR-0159: Orca has the turn this reply ended as read. A reply later than that turn is one Orca did not see yet. */
const readInOrca = (turn: OrcaTurn | undefined, replyAt: number): boolean =>
  Boolean(turn?.read && turn.at + TURN_SLACK_MS >= replyAt)

/** WHY: kept as sideby's own mark, so the reply stays read when Orca is closed or has let go of the tab. */
const keepRead = (stateDir: string, read: readonly SeenTarget[], now: number) =>
  read.length ? markSeen(stateDir, read, { fromOrca: true, now }).catch(() => {}) : undefined

/**
 * ADR-0130: what each chat Orca put to sleep said last, as the user reads it; its program and record are gone from the
 * listing. `at` is when that turn ended, as Orca says, so a chat it stamps again later is not new again (ADR-0159).
 */
export async function chatReplies(
  stateDir: string,
  chats: readonly {
    sessionId: string
    at: string
    text: string
    /** WHY: its last reply while its program ran; one read there is read here, though Orca stamps the chat later. */
    was?: { account: string; sessionId: string; at: string; text: string }
  }[],
  now = Date.now(),
  turns: OrcaTurns = new Map(),
): Promise<{ sessionId: string; text: string; unread: boolean; at: string; turn?: true }[]> {
  const seen = await readSeen(stateDir)
  const readThere: SeenTarget[] = []
  const out = chats.flatMap(({ sessionId, at, text, was }) => {
    const turn = turns.get(sessionId)
    const told = Date.parse(at)
    // WHY: the text can be older than the turn, since the plugin keeps Orca's list of chats for a while: the time of a
    // turn that ended after the text was told belongs to a reply that is not here yet, and is never marked for it.
    const same = turn?.state === 'done' && turn.at <= told
    const time = same ? turn.at : told
    const shown = previewText(text)
    if (!shown || shown === 'NO_REPLY' || !Number.isFinite(time)) return []
    const chat = { account: ORCA_CHATS, sessionId }
    const fresh = isUnread(seen, chat, time)
    // WHY: a bot can say the same words again; a turn that ended after that reply is another one.
    const still = was?.text === shown && !(same && time > Date.parse(was.at) + TURN_SLACK_MS)
    const read = still && !isUnread(seen, was, Date.parse(was.at))
    const again = isNewAgain(seen, chat, time) || (still && isNewAgain(seen, was, Date.parse(was.at)))
    const there = Boolean(turn?.read) && !again
    const when = new Date(time).toISOString()
    if (same && (there || read) && fresh && now - time < UNREAD_MAX_AGE_MS)
      readThere.push({ ...chat, at: when })
    return [
      {
        sessionId,
        text: shown,
        unread: !read && !there && now - time < CHAT_NEW_MS && fresh,
        at: when,
        // WHY: the plugin tells replies of older Orcas apart by their words; one with a turn has its own time.
        ...(same ? { turn: true as const } : {}),
      },
    ]
  })
  await keepRead(stateDir, readThere, now)
  return out
}

/** WHY: a script or an orchestrator reads its own Sessions' replies, so those are never the user's to read. */
const readByUser = (s: LiveSession) => s.status === 'idle' && s.startedFrom !== 'script' && !s.run

/**
 * ADR-0159: a Host that does not say what it does (Codex, Grok, pi) is what Orca's own list says of it. `wentOn`: its
 * record has a prompt or a reply from after that, so what Orca last heard is over.
 */
function stateInOrca(s: LiveSession, turn: OrcaTurn | undefined, wentOn: boolean): LiveSession {
  if (s.status !== 'unknown' || !turn) return s
  if (turn.state === 'working') return { ...s, status: 'busy' }
  if (wentOn) return s
  if (turn.state === 'done') return { ...s, status: 'idle' }
  return { ...s, status: 'needs-you', reason: 'host-waits', updatedAt: new Date(turn.at).toISOString() }
}

export async function withReplies(
  stateDir: string,
  sessions: readonly LiveSession[],
  now = Date.now(),
  turns: OrcaTurns = new Map(),
  opts: { readOnly?: boolean } = {},
): Promise<LiveSession[]> {
  const seen = await readSeen(stateDir)
  const readThere: SeenTarget[] = []
  const out = await mapLimit(sessions, 8, async (raw) => {
    const read = raw.transcript ? readTail(raw.family, raw.transcript).catch(() => undefined) : undefined
    const tail = read ? await within(REPLY_WAIT_MS, read) : undefined
    const reply = tail?.reply
    const at = reply?.at ? Date.parse(reply.at) : Number.NaN
    const turn = turnOf(turns, raw)
    // WHY: a prompt typed after the turn Orca knows of began another one, however soon its reply came.
    const last = !(turn && (tail?.typedAt ?? 0) > turn.at)
    const s = stateInOrca(raw, turn, !last || Boolean(turn && at > turn.at + TURN_SLACK_MS))
    // WHY: Orca bots end a turn with NO_REPLY when they have nothing to tell the user.
    if (!reply?.text || reply.text === 'NO_REPLY') return s
    const finished = readByUser(s) && at > (tail?.typedAt ?? 0)
    if (!finished || now - at >= UNREAD_MAX_AGE_MS) return { ...s, lastReply: reply }
    const fresh = isUnread(seen, s, at)
    const there = last && readInOrca(turn, at) && !isNewAgain(seen, s, at)
    if (fresh && there) readThere.push({ account: s.account, sessionId: s.sessionId, at: reply.at! })
    return { ...s, lastReply: reply, unread: fresh && !there }
  })
  if (!opts.readOnly) await keepRead(stateDir, readThere, now)
  return out
}

// WHY: a dialog of the Host has no time of its own; its state changed when the dialog came up, after the last reply.
const saidAt = (s: LiveSession): number => {
  const asked = s.waitingFor?.at ?? (s.status === 'needs-you' ? s.updatedAt : undefined)
  return Math.max(Date.parse(asked ?? '') || 0, Date.parse(s.lastReply?.at ?? '') || 0)
}

/** ADR-0159: the user was brought to this Session, so what it shows is read. What it asks still waits for an answer. */
export async function markOpened(stateDir: string, s: LiveSession, now = Date.now()): Promise<void> {
  const at = saidAt(s)
  if (!at || (!s.unread && s.status !== 'needs-you')) return
  // WHY: going there is what was asked for; a mark that cannot be saved only leaves the reply new.
  await markSeen(stateDir, [{ account: s.account, sessionId: s.sessionId, at: new Date(at).toISOString() }], {
    now,
  }).catch(() => {})
}

/** ADR-0159: the Sessions that still need the user though the user was brought to them, the longest ago first. */
export async function openedBefore(
  stateDir: string,
  sessions: readonly LiveSession[],
): Promise<LiveSession[]> {
  const seen = await readSeen(stateDir)
  const marks = [...seen.read.keys()]
  const place = (s: LiveSession) => marks.indexOf(`${s.account} ${s.sessionId}`)
  return sessions
    .filter((s) => s.status === 'needs-you' && saidAt(s) > 0 && !isUnread(seen, s, saidAt(s)))
    .sort((a, b) => place(a) - place(b))
}

/** ADR-0159: `withReplies`, with what Orca knows of the Sessions that run in it, and the terminal of each one in a tab. */
export async function withAttention(
  stateDir: string,
  orca: OrcaDeps,
  sessions: readonly LiveSession[],
  opts: { read?: () => Promise<OrcaTurns>; readOnly?: boolean } = {},
): Promise<{ sessions: LiveSession[]; tabs: Map<string, string>; turns: OrcaTurns }> {
  const tabs = await orcaTerminals(orca, sessions).catch(() => new Map<string, string>())
  const turns = await turnsOf(sessions, tabs, opts.read ?? (() => orcaTurns(orca)))
  const heard = await withReplies(stateDir, sessions, Date.now(), turns, { readOnly: opts.readOnly })
  // WHY: the listing was sorted before Orca said which of these wait for the user.
  return { sessions: sortSessions(heard), tabs, turns }
}

/** ADR-0136: the running Sessions with their last replies, and the processes that listing saw. */
export async function listWithProcesses(
  rt: Runtime,
): Promise<{ listed: LiveSessionsResult; procs: readonly ProcessInfo[] }> {
  const { listLiveSessions } = await import('./live-sessions.ts')
  let procs: readonly ProcessInfo[] = []
  const listed = await listLiveSessions(rt, {
    onProcesses: (p) => {
      procs = p
    },
  })
  return { listed: { ...listed, sessions: await withReplies(rt.paths.stateDir, listed.sessions) }, procs }
}
