// WHY: ADR-0130. What a user needs to see to act on a Live Session without opening it: the question it waits on, the end
// of its last reply, and whether that reply was looked at. Read from the end of the Session's record, never written
// anywhere; the only thing kept is when a reply was looked at (session-seen.ts).
import { lstat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { historyReader } from '../families/history.ts'
import type { Runtime } from '../runtime.ts'
import type { LiveSession, LiveSessionsResult } from './live-sessions.ts'
import { mapLimit, type ProcessInfo } from './live-sessions-procs.ts'
import { type UrgentCategory, urgentCategory } from './pending-urgent.ts'
import { isUnread, readSeen, UNREAD_MAX_AGE_MS } from './session-seen.ts'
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

/** ADR-0130: what each chat Orca put to sleep said last, as the user reads it; its program and record are gone from the listing. */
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
): Promise<{ sessionId: string; text: string; unread: boolean }[]> {
  const seen = await readSeen(stateDir)
  return chats.flatMap(({ sessionId, at, text, was }) => {
    const time = Date.parse(at)
    const shown = previewText(text)
    if (!shown || shown === 'NO_REPLY' || !Number.isFinite(time)) return []
    const chat = { account: ORCA_CHATS, sessionId }
    const read = was?.text === shown && !isUnread(seen, was, Date.parse(was.at))
    return [
      {
        sessionId,
        text: shown,
        unread: !read && now - time < CHAT_NEW_MS && isUnread(seen, chat, time),
      },
    ]
  })
}

/** WHY: a script or an orchestrator reads its own Sessions' replies, so those are never the user's to read. */
const readByUser = (s: LiveSession) => s.status === 'idle' && s.startedFrom !== 'script' && !s.run

export async function withReplies(
  stateDir: string,
  sessions: readonly LiveSession[],
  now = Date.now(),
): Promise<LiveSession[]> {
  const seen = await readSeen(stateDir)
  return mapLimit(sessions, 8, async (s) => {
    const read = s.transcript ? readTail(s.family, s.transcript).catch(() => undefined) : undefined
    const tail = read ? await within(REPLY_WAIT_MS, read) : undefined
    const reply = tail?.reply
    // WHY: Orca bots end a turn with NO_REPLY when they have nothing to tell the user.
    if (!reply?.text || reply.text === 'NO_REPLY') return s
    const at = reply.at ? Date.parse(reply.at) : Number.NaN
    const finished = readByUser(s) && at > (tail?.typedAt ?? 0)
    return {
      ...s,
      lastReply: reply,
      ...(finished && now - at < UNREAD_MAX_AGE_MS ? { unread: isUnread(seen, s, at) } : {}),
    }
  })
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
