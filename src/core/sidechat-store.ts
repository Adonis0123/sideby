// WHY: ADR-0150, spec §3.64. Side chats on disk, under `<state>/sidechat/chats`, and the rules every function here keeps:
//
// 1. `<id>.json` is the chat. It is written, removed and judged ("is it answering?") only under `<id>.lock`, and the
//    judgement and the change it allows happen inside the same hold. Reading to show a chat takes no lock. Only one
//    chat lock is held at a time, and never together with the lock of `prefs.json`.
// 2. While its last turn is `answering`, the chat names the process that answers it. That process running is what makes
//    a turn "being answered"; no other file is needed to know it. Saving an older turn leaves that name as it is.
// 3. `<id>.<turn>.live.json` holds the text so far and, once there, the finished turn. Only the answering process writes
//    it, before the chat names the turn, and removes it after the chat holds the finished turn.
// 4. A file is there, absent (ENOENT), or unreadable. Unreadable is never taken for absent: a chat that cannot be read is
//    an error, nothing is written over it, and pruning leaves it alone. Every write is a rename, so no file is ever half
//    written; a live file with other content than JSON holds nothing.
//    What is there is judged whole (`isChat`, `isLive`): a chat with a broken shape is unreadable too, a
//    live file with one holds nothing.
// 5. Removed means `<id>.json` is absent. The answering process then starts no Host, or stops the one it runs, and never
//    writes the chat again. `<id>.<turn>.stop` asks for a stop without a removal.
// 6. Every file that holds the user's text goes with its chat: the answering process removes its own (live, prompt),
//    `remove` those nobody answers from any more, and `sweep` what a crash left. A prompt is
//    `prompts/<id>.<turn>.<pid>.txt` (`.json` with pictures); while that process runs, or cannot be looked at, it is still needed.
// 7. ADR-0163: what an answer waits for (`ask`) stands in its live file only. The answering process sets it and takes it
//    back under `<id>.lock`; the user's reply is `<id>.<turn>.reply.json`, written once, under the same lock, by whoever
//    was answered, and only while that very ask stands there. The next change of the ask removes it. The first one stands:
//    while it is not certain that there is none (unreadable, broken), no other is taken.
// 8. Only names sideby writes itself (`ownFile`) are ever deleted; anything else in these folders is somebody else's.
// 9. `drafts/<id>.json` (ADR-0165, `sidechat-drafts.ts`) is a question typed and not sent. Its id is its chat's, or its
//    own for a side chat not asked yet; nothing of it is in a chat's file. It is written and removed only under
//    `drafts/<id>.lock`, and a chat's only while that chat is there, looked at in the same hold; `remove` takes it once
//    the chat's file is gone, so none is left behind. That lock may be taken inside a chat's, never the other way round.
//    One that cannot be read is an error, nothing is written over it, and files still waiting to be sent stay.
//    ADR-0171: `drafts/<id>.next.json` is the question that waits for the answer before it, under the same lock and
//    with the same rules. Nothing that finds one sends it: only the page or command it was given to does.
import { randomBytes } from 'node:crypto'
import { lstat, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SideUsage } from '../families/sidechat.ts'
import { UserError } from './errors.ts'
import { ownedFolder, readRegularFile, writeFileAtomic } from './fs-safe.ts'
import { isPlainObject } from './leaf-util.ts'
import { processAlive, takeFileLock } from './lock.ts'
import { SideDrafts, type StoredDraft, sameWords, unreadable } from './sidechat-drafts.ts'
import { type SideFile, SideFiles } from './sidechat-files.ts'

export type SideTurnStatus = 'answering' | 'done' | 'stopped' | 'failed'

/** WHY: ADR-0150: who answers and how, as the user is shown it; '' where there is none. */
export interface SideChoice {
  account: string
  service: string
  source: string
  model: string
  effort: string
  read: SideRead
  /** ADR-0163 */
  tools?: boolean
}

export type SideRead = 'whole' | 'part'

/** ADR-0163: one thing an answer did, or (`note`) words it wrote before it went on; secrets removed. */
export interface SideStep {
  id: string
  kind: 'tool' | 'note'
  tool?: string
  title: string
  input?: string
  result?: string
  /** ADR-0163: `running` in an answer that ended: it was cut off, by a stop or because sideby was gone. */
  status: 'running' | 'done' | 'failed' | 'denied'
}

/** ADR-0163: what an answer waits for: a yes to one call (`tool`), or answers to questions of the Host. */
export interface SideAsk {
  id: string
  kind: 'tool' | 'question'
  tool: string
  title: string
  input?: string
  /** WHY: never set, as an input that cannot be shown whole is refused (ADR-0163); the pages still look for it. */
  cut?: true
  reason?: string
  questions?: {
    id: string
    question: string
    header?: string
    multiSelect?: boolean
    options: { id: string; label: string; description?: string }[]
  }[]
}

/** ADR-0163: to one question: ids of its options, or the user's own words. */
export interface SideAnswer {
  options?: string[]
  text?: string
}

export interface SideReply {
  allow: boolean
  /** ADR-0163: by the id of the question. */
  answers?: Record<string, SideAnswer>
}

export interface SideTurn {
  id: string
  /** ADR-0150: the user's own words; what they quote stands beside them, never in them. */
  question: string
  quotes?: string[]
  /** ADR-0161: what the user attached; the files themselves are in `SideFiles`. */
  files?: SideFile[]
  /** ADR-0161: names of files of earlier questions that this answer did not see. */
  unseen?: string[]
  /** ADR-0161: names of text files of which only the beginning fit. */
  cut?: string[]
  /** ADR-0165: the skill the user chose for this question; `cut` when only its beginning went in. Never its text. */
  skills?: { name: string; cut?: true }[]
  askedAt: string
  account: string
  accountLabel: string
  model?: string
  effort?: string
  status: SideTurnStatus
  answer: string
  firstTextMs?: number
  totalMs?: number
  /** ADR-0163: how much of `totalMs` the answer waited for the user to allow or to say something. */
  waitedMs?: number
  excerpt?: { entries: number; leftOut: number; matched: number; running: string[] }
  /** WHY: ADR-0156: a fork's usage says how much of it came from the cache. */
  usage?: SideUsage
  /** ADR-0156: answered from the whole conversation, by a fork of it, or from its last part, by the excerpt. */
  read?: SideRead
  /** ADR-0163: this answer may use tools, in the permission mode `mode`. */
  tools?: boolean
  mode?: string
  /** ADR-0163: why it may not, where the session's Host could: its folder is gone. */
  toolsWhy?: 'folder-gone'
  steps?: SideStep[]
  /** ADR-0163: how many of the first steps are not kept. */
  stepsLeftOut?: number
  /** ADR-0163: only while it is answering and waits for the user; never in the chat's own file. */
  ask?: SideAsk
  /** ADR-0171: a stop was taken for this turn before its end was published; no question that waited goes behind it. */
  stopAsked?: true
  /** ADR-0171: the question that waited which this turn was asked from, by the id its page gave it. */
  queued?: string
  error?: {
    code: string
    message: string
    command?: string
    /** WHY: a web page is no command: whoever shows it offers to open it. */
    url?: string
    /** WHY: ADR-0150: with `cannot-answer`: what would answer now, when that is no longer what the user saw. */
    choice?: SideChoice
    /** ADR-0165: with `whole-failed`: a tool was not refused or the hooks did not report, whatever was asked. */
    broke?: true
  }
}

/** ADR-0155: what the user keeps of a side chat for a session to take; one per chat, in the chat's own file. */
export interface SideKept {
  id: string
  text: string
  /** WHY: the questions whose answers it came from, so an edit can start from them. */
  turns: string[]
  savedAt: string
  taken?: { at: string; account?: string; accountLabel?: string; sessionId?: string }
}

export interface SideChat {
  id: string
  session: {
    account: string
    accountLabel: string
    family: string
    sessionId: string
    title: string
  }
  title: string
  createdAt: string
  updatedAt: string
  turns: SideTurn[]
  kept?: SideKept
  /** ADR-0155: goes up with every change of `kept`, also when it goes; who changes it names the one they read. */
  keptRev: number
}

/** ADR-0161: who the user wants to answer; `service` is that Account's own: when it changes, the pin holds no more. */
export interface SidePin {
  account: string
  service: string
  model?: string
  effort?: string
}

export interface SidePrefs {
  /** ADR-0161: by the service of the session asked about; without one a side chat follows its session. */
  pins?: Record<string, SidePin>
  /** ADR-0156: only when the user chose the last part. */
  read?: 'part'
}

type StoredChat = Omit<SideChat, 'keptRev'> & { keptRev?: number } & {
  answering?: { turn: string; pid: number }
}

interface LiveAnswer {
  turn: string
  answer: string
  /** ADR-0163: the waits that are over; one that is not began at `waitsFrom`, which only the reader can count up to now. */
  waitedMs?: number
  waitsFrom?: number
  firstTextMs?: number
  steps?: SideStep[]
  stepsLeftOut?: number
  ask?: SideAsk
  /** ADR-0163: a reply given after it does not count. */
  until?: number
  end?: SideTurn
}

type Shape = Record<string, unknown>
const text = (v: unknown): v is string => typeof v === 'string'
const named = (v: unknown): boolean => text(v) && v !== ''
const optional = (v: unknown, is: (v: unknown) => boolean): boolean => v === undefined || is(v)
const isTrue = (v: unknown): boolean => v === true
const count = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v)
const time = (v: unknown): boolean => text(v) && !Number.isNaN(Date.parse(v))
const pidOf = (v: unknown): boolean => Number.isInteger(v) && (v as number) > 0
const shape = (v: unknown, is: Record<string, (v: unknown) => boolean>): boolean =>
  isPlainObject(v) && Object.entries(is).every(([k, ok]) => ok((v as Shape)[k]))

const TURN_STATUS: Record<SideTurnStatus, true> = { answering: true, done: true, stopped: true, failed: true }
const oneOf = (all: object) => (v: unknown) => text(v) && Object.hasOwn(all, v)

const flag = (v: unknown): boolean => typeof v === 'boolean'
const listOf = (is: Record<string, (v: unknown) => boolean>) => (v: unknown) =>
  Array.isArray(v) && v.every((x) => shape(x, is))
const STEP_STATUS: Record<SideStep['status'], true> = {
  running: true,
  done: true,
  failed: true,
  denied: true,
}
const isSteps = listOf({
  id: named,
  kind: oneOf({ tool: true, note: true }),
  tool: (x) => optional(x, text),
  title: text,
  input: (x) => optional(x, text),
  result: (x) => optional(x, text),
  status: oneOf(STEP_STATUS),
})
export const isAnswer = (v: unknown): v is SideAnswer =>
  shape(v, {
    options: (x) => optional(x, (o) => Array.isArray(o) && o.every(text)),
    text: (x) => optional(x, text),
  })
const isReply = (v: unknown): v is SideReply & { ask: string } =>
  shape(v, {
    ask: named,
    allow: flag,
    answers: (x) => optional(x, (a) => isPlainObject(a) && Object.values(a).every(isAnswer)),
  })
const isAsk = (v: unknown): boolean =>
  shape(v, {
    id: named,
    kind: oneOf({ tool: true, question: true }),
    tool: text,
    title: text,
    input: (x) => optional(x, text),
    reason: (x) => optional(x, text),
    questions: (x) =>
      optional(
        x,
        listOf({
          id: named,
          question: text,
          header: (h) => optional(h, text),
          multiSelect: (m) => optional(m, flag),
          options: listOf({ id: named, label: text, description: (d) => optional(d, text) }),
        }),
      ),
  })

const isTurn = (v: unknown): v is SideTurn =>
  shape(v, {
    id: (x) => text(x) && /^[a-f0-9]+$/.test(x),
    question: text,
    quotes: (x) => optional(x, (q) => Array.isArray(q) && q.every(text)),
    cut: (x) => optional(x, (q) => Array.isArray(q) && q.every(text)),
    unseen: (x) => optional(x, (q) => Array.isArray(q) && q.every(text)),
    files: (x) =>
      optional(
        x,
        (f) =>
          Array.isArray(f) && f.every((y) => shape(y, { id: named, name: text, type: named, size: count })),
      ),
    skills: (x) =>
      optional(
        x,
        (s) => Array.isArray(s) && s.every((y) => shape(y, { name: named, cut: (c) => optional(c, isTrue) })),
      ),
    askedAt: time,
    account: named,
    accountLabel: text,
    model: (x) => optional(x, text),
    effort: (x) => optional(x, text),
    status: oneOf(TURN_STATUS),
    answer: text,
    firstTextMs: (x) => optional(x, count),
    totalMs: (x) => optional(x, count),
    waitedMs: (x) => optional(x, count),
    read: (x) => optional(x, (v) => v === 'whole' || v === 'part'),
    tools: (x) => optional(x, flag),
    mode: (x) => optional(x, text),
    toolsWhy: (x) => optional(x, text),
    steps: (x) => optional(x, isSteps),
    stepsLeftOut: (x) => optional(x, count),
    stopAsked: (x) => optional(x, isTrue),
    queued: (x) => optional(x, isChatId as (v: unknown) => boolean),
    excerpt: (x) =>
      optional(x, (e) =>
        shape(e, {
          entries: count,
          leftOut: count,
          matched: count,
          running: (r) => Array.isArray(r) && r.every(text),
        }),
      ),
    usage: (x) =>
      optional(x, (u) =>
        shape(u, {
          inputTokens: count,
          outputTokens: count,
          cachedTokens: (n) => optional(n, count),
          cold: (c) => optional(c, flag),
        }),
      ),
    error: (x) =>
      optional(x, (e) =>
        shape(e, {
          code: text,
          message: text,
          command: (c) => optional(c, text),
          url: (u) => optional(u, text),
          broke: (b) => optional(b, isTrue),
          choice: (c) =>
            optional(c, (s) =>
              shape(s, {
                account: named,
                service: text,
                source: text,
                model: text,
                effort: text,
                read: (r) => optional(r, (v) => v === 'whole' || v === 'part'),
                tools: (t) => optional(t, flag),
              }),
            ),
        }),
      ),
  })

const isChat = (v: unknown, id: string): v is StoredChat => isChatShape(v, id) && answersOnce(v)

/** WHY: ADR-0150: the chat names who answers its last turn, exactly while that is being answered; else two could at once. */
const answersOnce = ({ turns, answering }: StoredChat): boolean => {
  const last = turns.at(-1)
  return (last?.status === 'answering' ? last.id : undefined) === answering?.turn
}

const isChatShape = (v: unknown, id: string): v is StoredChat =>
  shape(v, {
    id: (x) => x === id,
    session: (x) =>
      shape(x, { account: named, accountLabel: text, family: named, sessionId: named, title: text }),
    title: text,
    createdAt: time,
    updatedAt: time,
    turns: (x) => Array.isArray(x) && x.every(isTurn),
    answering: (x) => optional(x, (a) => shape(a, { turn: named, pid: pidOf })),
    keptRev: (x) => optional(x, (n) => Number.isInteger(n) && (n as number) >= 0),
    kept: (x) =>
      optional(x, (k) =>
        shape(k, {
          id: named,
          text: named,
          turns: (r) => Array.isArray(r) && r.every(text),
          savedAt: time,
          taken: (r) =>
            optional(r, (by) =>
              shape(by, {
                at: time,
                account: (a) => optional(a, text),
                accountLabel: (a) => optional(a, text),
                sessionId: (a) => optional(a, text),
              }),
            ),
        }),
      ),
  })

const isLive = (v: unknown, turn: string): v is LiveAnswer =>
  shape(v, {
    turn: (x) => x === turn,
    answer: text,
    waitsFrom: (x) => optional(x, count),
    waitedMs: (x) => optional(x, count),
    firstTextMs: (x) => optional(x, count),
    steps: (x) => optional(x, isSteps),
    stepsLeftOut: (x) => optional(x, count),
    ask: (x) => optional(x, isAsk),
    until: (x) => optional(x, count),
    end: (x) => optional(x, (e) => isTurn(e) && e.id === turn && e.status !== 'answering'),
  })

/**
 * WHY: ADR-0150: the names sideby writes in `chats`, and the atomic writer's temporary file of one (`fs-safe.ts`).
 * Nothing reads a `<id>.<request>.sent.json`; it holds the user's words, so it still goes with its chat.
 */
const OWN =
  /^([a-f0-9]{16})\.(?:([a-f0-9]+)\.(?=live|stop|reply)|([a-f0-9]{16,32})\.(?=sent))?(json|live\.json|stop|reply\.json|sent\.json)$/
const TEMP = /^\.(.+)\.sideby-[a-f0-9]{12}\.tmp$/
function ownFile(name: string): { id: string; key: string; kind: string; temp: boolean } | undefined {
  const temp = TEMP.exec(name)?.[1]
  const [, id, turn, old, kind] = OWN.exec(temp ?? name) ?? []
  const key = turn ?? old ?? ''
  return id && kind && (kind === 'json') === !key ? { id, key, kind, temp: Boolean(temp) } : undefined
}

export const MAX_CHATS_PER_SESSION = 50
export const MAX_CHATS = 500
const CHAT_ID = /^[a-f0-9]{16}$/
const MAX_BYTES = 8 * 1024 * 1024
const SWEEP_MS = 24 * 60 * 60_000
export const INTERRUPTED = {
  code: 'interrupted',
  message: 'The answer was cut off because sideby or Orca closed; ask the question again.',
}

/** ADR-0163: for a list, which leaves the questions themselves out. */
export const askingMark = (chat: Pick<SideChat, 'turns'>): { asking?: true } =>
  chat.turns.at(-1)?.ask ? { asking: true } : {}

const missing = (err: unknown): boolean =>
  ['ENOENT', 'ENOTDIR'].includes((err as NodeJS.ErrnoException)?.code ?? '')

export const isChatId = (id: string): boolean => CHAT_ID.test(id)
export const newId = (bytes = 8): string => randomBytes(bytes).toString('hex')
export const chatTitle = (question: string): string => {
  const one = question.replace(/\s+/g, ' ').trim()
  const chars = [...one]
  return chars.length > 60 ? `${chars.slice(0, 60).join('')}…` : one
}

// WHY: ADR-0150: answers this process could not save anywhere on disk, by turn id, so it can still show them.
const unsaved = new Map<string, SideTurn>()

/** WHY: ADR-0171: a stop's mark is absent only when the disk says just that; any other answer counts as a stop. */
const marked = (file: string): Promise<boolean> =>
  lstat(file).then(
    () => true,
    (err: NodeJS.ErrnoException) => err.code !== 'ENOENT',
  )

async function exists(file: string): Promise<boolean> {
  try {
    await lstat(file)
    return true
  } catch (err) {
    if (missing(err)) return false
    throw unreadable((err as NodeJS.ErrnoException).code ?? 'unexpected error')
  }
}

export class SidechatStore {
  readonly stateDir: string
  constructor(stateDir: string) {
    this.stateDir = stateDir
  }

  folder(name: 'chats' | 'run' | 'prompts', create: boolean): Promise<string | null> {
    // WHY: a look must change nothing, not even a mode: a read-only Panel looks too.
    return ownedFolder(this.stateDir, ['sidechat', name], { create, private: create })
  }

  private async read(file: string): Promise<{ text: string } | undefined> {
    const r = await readRegularFile(file, { maxBytes: MAX_BYTES, checkOwner: true, encoding: 'utf8' })
    if (r.ok) return { text: r.data }
    if (r.reason === 'missing') return undefined
    throw unreadable(r.code ?? r.reason)
  }

  private async json(file: string): Promise<unknown> {
    const r = await this.read(file)
    if (!r) return undefined
    try {
      const v: unknown = JSON.parse(r.text)
      return isPlainObject(v) ? v : undefined
    } catch {
      return undefined
    }
  }

  private async stored(dir: string, id: string): Promise<(StoredChat & SideChat) | undefined> {
    const file = join(dir, `${id}.json`)
    const chat = await this.json(file)
    if (isChat(chat, id)) return { ...chat, keptRev: chat.keptRev ?? (chat.kept ? 1 : 0) }
    if (!chat && !(await exists(file))) return undefined
    throw unreadable('unexpected content')
  }

  async get(id: string): Promise<SideChat | undefined> {
    const dir = isChatId(id) ? await this.folder('chats', false) : null
    if (!dir) return undefined
    let seen = ''
    for (;;) {
      const chat = await this.stored(dir, id)
      if (!chat) return undefined
      const { answering, ...shown } = chat
      const last = shown.turns.at(-1)
      if (last?.status !== 'answering') return shown
      const alive = answering?.turn === last.id && processAlive(answering.pid)
      const held = await this.json(join(dir, `${id}.${last.id}.live.json`)).catch((err) => {
        // WHY: with its process running the text can wait; without it this file may hold the whole answer.
        if (alive) return undefined
        throw err
      })
      const live = isLive(held, last.id) ? held : undefined
      const end = unsaved.get(last.id) ?? live?.end
      if (end) return { ...shown, turns: [...shown.turns.slice(0, -1), end] }
      if (live) {
        // WHY: ADR-0156: a fork whose process is gone never ended, so nothing it wrote is kept. ADR-0163: one with tools may
        // have changed something, so what it did stays.
        const keeps = alive || last.read !== 'whole' || last.tools === true
        if (live.steps) last.steps = live.steps
        if (live.stepsLeftOut) last.stepsLeftOut = live.stepsLeftOut
        const open = alive && live.waitsFrom !== undefined ? Date.now() - live.waitsFrom : 0
        const most = Math.max(0, Date.now() - (Date.parse(last.askedAt) || 0))
        const waited = Math.min((live.waitedMs ?? 0) + Math.max(0, open), most)
        if (waited || (alive && live.waitsFrom !== undefined)) last.waitedMs = waited
        if (alive && live.ask) last.ask = live.ask
        last.answer = keeps ? live.answer : ''
        if (keeps && live.firstTextMs !== undefined) last.firstTextMs = live.firstTextMs
        if (alive) return shown
      }
      // WHY: the answer may have ended, and the next one begun, between the two reads; only a second look is sure.
      if (seen === last.id) {
        if (alive) return shown
        last.status = 'failed'
        last.error = INTERRUPTED
        return shown
      }
      seen = last.id
    }
  }

  async list(session?: { account: string; sessionId: string }): Promise<SideChat[]> {
    const dir = await this.folder('chats', false)
    if (!dir) return []
    const ids = (await readdir(dir)).flatMap((n) => /^([a-f0-9]{16})\.json$/.exec(n)?.[1] ?? [])
    // WHY: one chat that cannot be read must not hide the others; whoever opens it is told.
    const all = (await Promise.all(ids.map((id) => this.get(id).catch(() => undefined)))).filter(
      (c): c is SideChat => Boolean(c),
    )
    return all
      .filter(
        (c) =>
          !session || (c.session.account === session.account && c.session.sessionId === session.sessionId),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  private async locked<T>(file: string, fn: () => Promise<T>): Promise<T> {
    const release = await takeFileLock(file, {
      staleMs: 10_000,
      beatMs: 2_000,
      wait: { timeoutMs: 5_000, pollMs: 25 },
    })
    if (!release)
      throw new UserError('Another sideby process is using this side chat; try again in a moment', {
        code: 'busy',
      })
    try {
      return await fn()
    } finally {
      await release()
    }
  }

  /** WHY: ADR-0150: `reserve` keeps room for bytes still to come, so a chat never grows past what `get` can read. */
  async update(
    id: string,
    change: (chat: SideChat | undefined) => SideChat | undefined | Promise<SideChat | undefined>,
    reserve = 0,
    undo: () => Promise<void> = async () => {},
  ): Promise<SideChat | undefined> {
    const dir = (await this.folder('chats', true))!
    const save = async () => {
      const held = (await this.stored(dir, id))?.answering
      const next = await change(await this.get(id))
      if (!next) return undefined
      const last = next.turns.at(-1)
      const stored: StoredChat =
        last?.status === 'answering'
          ? { ...next, answering: held?.turn === last.id ? held : { turn: last.id, pid: process.pid } }
          : next
      // WHY: what could not be read back would be hidden from the list and could not be removed.
      if (!isChat(stored, id)) throw unreadable('refused to save an incomplete side chat')
      // WHY: ADR-0163: what is waited for stands in the live file only, and goes with it.
      const text = JSON.stringify({ ...stored, turns: stored.turns.map(({ ask: _ask, ...t }) => t) })
      if (Buffer.byteLength(text, 'utf8') + reserve > MAX_BYTES)
        throw new UserError(
          'This side chat has become too long to go on; start a new one about the session',
          {
            code: 'chat-full',
          },
        )
      await writeFileAtomic(join(dir, `${id}.json`), text, 0o600)
      for (const t of next.turns) if (t.status !== 'answering') unsaved.delete(t.id)
      return next
    }
    // WHY: ADR-0161: undone in the same hold: after it, a retry may have taken the same files for good.
    return this.locked(join(dir, `${id}.lock`), () =>
      save().catch(async (err: unknown) => {
        await undo()
        throw err
      }),
    )
  }

  /**
   * WHY: ADR-0150: `failed` is the error when the answer could not be saved; the live file is then kept. ADR-0171: `turn`
   * is the end as it was published. A stop is taken under the chat's lock and only while the turn is answered, so the
   * hold that publishes the end knows of every stop that was taken, however the Host ended. A stop once seen stays
   * seen, and whatever fails up to there counts as one: in doubt nothing goes behind this answer by itself.
   */
  async finish(id: string, turn: SideTurn): Promise<{ turn: SideTurn; failed?: unknown }> {
    let dir: string | null | undefined
    let asked = false
    const end = (): SideTurn => (asked ? { ...turn, stopAsked: true } : turn)
    const look = async (): Promise<SideTurn> => {
      asked ||= await (async () => {
        dir ??= await this.folder('chats', false)
        return dir !== null && (await marked(join(dir, `${id}.${turn.id}.stop`)))
      })().catch(() => true)
      return end()
    }
    const live = () => this.writeLive(id, { turn: turn.id, answer: turn.answer, end: end() })
    await (async () => {
      dir = (await this.folder('chats', true))!
      await this.locked(join(dir, `${id}.lock`), async () => {
        await look()
        await live()
      })
    })().catch(() => {
      asked = true
      return live().catch(() => {})
    })
    let failed: unknown
    for (let i = 0; i < 3; i++)
      try {
        if (i) await new Promise((r) => setTimeout(r, 100))
        await this.update(id, async (now) => {
          if (!now) return undefined
          const said = await look()
          return {
            ...now,
            updatedAt: new Date().toISOString(),
            turns: now.turns.map((t) => (t.id === turn.id ? said : t)),
          }
        })
        await this.clearLive(id, turn.id).catch(() => {})
        return { turn: end() }
      } catch (err) {
        failed = err
      }
    return { turn: end(), failed }
  }

  /** ADR-0171: whether a stop was taken for `turn`: its mark while the end is being published, the saved turn after. */
  async stopTaken(id: string, turn: string): Promise<boolean> {
    const dir = await this.folder('chats', false)
    if (!dir) return true
    if (await marked(join(dir, `${id}.${turn}.stop`))) return true
    return (await this.stored(dir, id))?.turns.find((t) => t.id === turn)?.stopAsked === true
  }

  async keepUnsaved(id: string, turn: SideTurn): Promise<void> {
    unsaved.set(turn.id, turn)
    await this.writeLive(id, { turn: turn.id, answer: turn.answer, end: turn }).catch(() => {})
    const dir = await this.folder('chats', false).catch(() => null)
    if (dir && !(await exists(join(dir, `${id}.json`)).catch(() => true))) {
      unsaved.delete(turn.id)
      await this.clearLive(id, turn.id).catch(() => {})
    }
  }

  async writeLive(id: string, live: LiveAnswer): Promise<void> {
    const dir = (await this.folder('chats', true))!
    await writeFileAtomic(join(dir, `${id}.${live.turn}.live.json`), JSON.stringify(live), 0o600)
  }

  async clearLive(id: string, turn: string): Promise<void> {
    const dir = await this.folder('chats', false)
    if (dir)
      await Promise.all(
        ['live.json', 'stop', 'reply.json'].map((e) => rm(join(dir, `${id}.${turn}.${e}`), { force: true })),
      )
  }

  /** ADR-0163: what the answer waits for now, or nothing more: from here on no reply to an earlier ask counts. */
  async writeAsk(id: string, live: LiveAnswer): Promise<void> {
    const dir = (await this.folder('chats', true))!
    await this.locked(join(dir, `${id}.lock`), async () => {
      await this.writeLive(id, live)
      await rm(join(dir, `${id}.${live.turn}.reply.json`), { force: true })
    })
  }

  /**
   * ADR-0163: false when that ask is answered, withdrawn or over, its time was up at `given`, or the answer was told to stop;
   * judged and written in one hold of the lock. WHY: every file is read by `sure` here: what cannot be read may hold a
   * decision of the user, which stands, so this one is refused. `check` throws where the reply does not fit the ask.
   */
  async reply(
    id: string,
    turn: string,
    ask: string,
    reply: SideReply,
    given: number,
    check: (ask: SideAsk) => void = () => {},
  ): Promise<boolean> {
    const dir = isChatId(id) ? await this.folder('chats', false) : null
    if (!dir) return false
    return this.locked(join(dir, `${id}.lock`), async () => {
      const chat = await this.stored(dir, id)
      const last = chat?.turns.at(-1)
      if (last?.id !== turn || last.status !== 'answering' || unsaved.has(turn)) return false
      if (chat?.answering?.turn !== turn || !processAlive(chat.answering.pid)) return false
      const live = await this.sure(join(dir, `${id}.${turn}.live.json`), (v): v is LiveAnswer =>
        isLive(v, turn),
      )
      if (!live?.ask || live.ask.id !== ask || live.end || given > (live.until ?? given)) return false
      if ((await this.mustStop(id, turn)) || (await this.replied(id, turn, ask))) return false
      check(live.ask)
      await writeFileAtomic(join(dir, `${id}.${turn}.reply.json`), JSON.stringify({ ask, ...reply }), 0o600)
      return true
    })
  }

  /** ADR-0163: undefined when it is certain that nothing is there; what is there and cannot be read, or is broken, throws. */
  private async sure<T>(file: string, is: (v: unknown) => v is T): Promise<T | undefined> {
    const r = await this.read(file)
    if (!r) return undefined
    let v: unknown
    try {
      v = JSON.parse(r.text)
    } catch {
      // WHY: every write is a rename, so a broken file is not one that was never finished: it held something.
    }
    if (!is(v)) throw unreadable('unexpected content')
    return v
  }

  /** ADR-0163: the user's reply, for the process that waits for it; throws when it cannot tell whether there is one. */
  async replied(id: string, turn: string, ask: string): Promise<SideReply | undefined> {
    const dir = await this.folder('chats', false)
    const got = dir ? await this.sure(join(dir, `${id}.${turn}.reply.json`), isReply) : undefined
    if (got?.ask !== ask) return undefined
    return { allow: got.allow, ...(got.answers ? { answers: got.answers } : {}) }
  }

  /** WHY: ADR-0163: a reply given in time may have been written just now, so both are settled in one hold of the lock. */
  async expireAsk(id: string, live: LiveAnswer, ask: string): Promise<SideReply | undefined> {
    const dir = (await this.folder('chats', true))!
    return this.locked(join(dir, `${id}.lock`), async () => {
      const got = await this.replied(id, live.turn, ask)
      if (!got) await this.writeLive(id, live)
      return got
    })
  }

  /** ADR-0163: the chats whose answer waits for the user, whoever answers them. Only one being answered has a live file. */
  async asking(): Promise<{ account: string; sessionId: string }[]> {
    const dir = await this.folder('chats', false)
    if (!dir) return []
    const ids = (await readdir(dir)).flatMap(
      (n) => /^([a-f0-9]{16})\.[a-f0-9]+\.live\.json$/.exec(n)?.[1] ?? [],
    )
    const chats = await Promise.all(ids.map((id) => this.get(id).catch(() => undefined)))
    return chats.flatMap((c) =>
      c && askingMark(c).asking ? [{ account: c.session.account, sessionId: c.session.sessionId }] : [],
    )
  }

  /** WHY: ADR-0150: the chat as it is when `turn` (any, when left out) is not being answered; judged and asked in one hold of the lock. */
  async stop(id: string, turn?: string): Promise<'stopped' | SideChat | undefined> {
    const dir = await this.folder('chats', false)
    if (!dir) return undefined
    return this.locked(join(dir, `${id}.lock`), async () => {
      const chat = await this.get(id)
      const last = chat?.turns.at(-1)
      if (last?.status !== 'answering' || (turn && turn !== last.id)) return chat
      await writeFile(join(dir, `${id}.${last.id}.stop`), '', { mode: 0o600 })
      return 'stopped'
    })
  }

  /** WHY: ADR-0150: a turn must stop when asked to, and when its chat is gone; a failed look says nothing. */
  async mustStop(id: string, turn: string): Promise<boolean> {
    const dir = await this.folder('chats', false)
    if (!dir) return true
    return (await exists(join(dir, `${id}.${turn}.stop`))) || !(await exists(join(dir, `${id}.json`)))
  }

  /**
   * WHY: ADR-0150: the last look and the start of the Host are one hold of the lock, so a stop or a removal is either seen
   * here and no Host starts, or comes after the start and `mustStop` tells the running one. `run` is not waited for;
   * `last` is, and starts nothing when it throws.
   */
  async start<T>(
    id: string,
    turn: string,
    last: () => Promise<void>,
    run: () => Promise<T>,
  ): Promise<{ ended: Promise<T> } | undefined> {
    const dir = (await this.folder('chats', true))!
    return this.locked(join(dir, `${id}.lock`), async () => {
      await last()
      if (await this.mustStop(id, turn)) return undefined
      // WHY: ADR-0150: a chat that is there but cannot be read gets no Host; `get` says so with `unreadable`.
      if (!(await this.get(id))) return undefined
      const ended = run()
      ended.catch(() => {})
      return { ended }
    })
  }

  /** WHY: ADR-0150: `when` is asked under the lock, because a chat may go on after the caller read it. */
  async remove(
    id: string,
    when: (chat: SideChat) => boolean = () => true,
  ): Promise<SideChat | 'gone' | 'kept'> {
    const dir = isChatId(id) ? await this.folder('chats', false) : null
    if (!dir) return 'gone'
    return this.locked(join(dir, `${id}.lock`), async () => {
      const chat = await this.get(id)
      if (!chat) return 'gone'
      if (!when(chat)) return 'kept'
      await rm(join(dir, `${id}.json`), { force: true })
      // WHY: ADR-0150: they hold the user's words, which go with the chat; a process that still answers takes its own.
      const last = chat.turns.at(-1)
      const live = last?.status === 'answering' ? last.id : undefined
      const files = (await readdir(dir)).filter((n) => {
        const own = ownFile(n)
        return own?.id === id && !(live && own.key === live)
      })
      await Promise.all(files.map((n) => rm(join(dir, n), { force: true })))
      await this.dropPrompts(id)
      await new SideFiles(this.stateDir).drop({ chat: id })
      await this.dropDraft(id).catch(() => {})
      await this.dropDraft(id, undefined, true).catch(() => {})
      return chat
    })
  }

  async writePrompt(id: string, turn: string, prompt: string, ext: 'txt' | 'json' = 'txt'): Promise<string> {
    const file = join((await this.folder('prompts', true))!, `${id}.${turn}.${process.pid}.${ext}`)
    try {
      await writeFile(file, prompt, { mode: 0o600 })
    } catch (err) {
      // WHY: a full disk leaves the first part of the excerpt, and nobody else knows this name.
      await rm(file, { force: true }).catch(() => {})
      throw err
    }
    return file
  }

  /** WHY: ADR-0150: a prompt holds the excerpt; once its process is gone nobody reads it, whatever became of the chat. */
  private async dropPrompts(id?: string): Promise<void> {
    const dir = await this.folder('prompts', false)
    if (!dir) return
    for (const name of await readdir(dir)) {
      const m = /^([a-f0-9]{16})\.[a-f0-9]+\.(\d+)\.(?:txt|json)$/.exec(name)
      if (!m || (id && m[1] !== id)) continue
      if (!processAlive(Number(m[2]))) await rm(join(dir, name), { force: true })
    }
  }

  /**
   * WHY: Drops the least recently used chats over the limits, never one being answered, one that cannot be read, or one
   * whose conclusion no session has taken yet (ADR-0155).
   */
  async prune(session: { account: string; sessionId: string }): Promise<void> {
    const drop = async (of: () => Promise<SideChat[]>, max: number) => {
      const list = await of()
      let over = list.length - max
      for (const seen of list.reverse()) {
        if (over <= 0) return
        const idle = (c: SideChat) =>
          c.updatedAt === seen.updatedAt &&
          c.turns.at(-1)?.status !== 'answering' &&
          !(c.kept && !c.kept.taken)
        if (idle(seen) && (await this.remove(seen.id, idle).catch(() => 'kept')) !== 'kept') over--
      }
    }
    await drop(() => this.list(session), MAX_CHATS_PER_SESSION)
    await drop(() => this.list(), MAX_CHATS)
    await this.sweep()
  }

  /** WHY: ADR-0150: an answering process that died leaves its files; a day later nobody waits for them. */
  private async sweep(): Promise<void> {
    await this.dropPrompts().catch(() => {})
    await this.sweepDrafts().catch(() => {})
    const dir = await this.folder('chats', false)
    if (!dir) return
    await new SideFiles(this.stateDir).sweep((id) => exists(join(dir, `${id}.json`))).catch(() => {})
    for (const name of await readdir(dir)) {
      const own = ownFile(name)
      if (!own || (own.kind === 'json' && !own.temp)) continue
      const at = await stat(join(dir, name)).catch(() => undefined)
      if (!at || Date.now() - at.mtimeMs < SWEEP_MS) continue
      await this.locked(join(dir, `${own.id}.lock`), async () => {
        const chat = await this.stored(dir, own.id)
        const last = chat?.turns.at(-1)
        // WHY: a write cut off by a crash leaves its temporary file, with the same text and of no use to anybody.
        const used =
          !own.temp && (own.kind === 'sent.json' ? chat : last?.id === own.key && last.status === 'answering')
        // WHY: ADR-0163: a process that is gone takes no reply and no stop; the text it left is still shown.
        const gone = !chat?.answering || !processAlive(chat.answering.pid)
        const kept = used && !(gone && ['reply.json', 'stop'].includes(own.kind))
        if (!kept) return rm(join(dir, name), { force: true })
        const live = gone && own.kind === 'live.json' ? await this.json(join(dir, name)) : undefined
        if (isLive(live, own.key) && live.ask)
          await this.writeLive(own.id, { ...live, ask: undefined, until: undefined, waitsFrom: undefined })
      }).catch(() => {})
    }
  }

  private async draftLocked<T>(id: string, fn: (drafts: SideDrafts) => Promise<T>): Promise<T> {
    const drafts = new SideDrafts(this.stateDir)
    const dir = (await drafts.folder(true))!
    return this.locked(join(dir, `${id}.lock`), () => fn(drafts))
  }

  private async chatThere(id: string): Promise<boolean> {
    const dir = await this.folder('chats', false)
    return Boolean(dir) && exists(join(dir!, `${id}.json`))
  }

  private async dropDraft(
    id: string,
    when: (drafts: SideDrafts) => Promise<boolean> = async () => true,
    next = false,
  ) {
    // WHY: a look first: who removes a chat that never had a draft leaves no folder behind.
    if ((await new SideDrafts(this.stateDir).changed(id, next)) === undefined) return
    await this.draftLocked(id, async (drafts) => {
      if (await when(drafts)) await drafts.drop(id, next)
    })
  }

  /**
   * ADR-0165: false when its chat is gone, and then nothing is written. ADR-0171: `next`: the question that waits. One
   * waits at a time: `other` when another one, with another id, is kept already, and then nothing is written either.
   * `replaces`: the id of the one this was edited from, which it takes the place of in the same hold. `yields`: a box
   * that is given back words from a card: it takes the place of nothing but the same, so `other` for any other box.
   */
  async saveDraft(
    draft: StoredDraft,
    next = false,
    replaces?: string,
    yields = false,
  ): Promise<boolean | 'other'> {
    const saved = await this.draftLocked(draft.id, async (drafts) => {
      if (draft.chat && !(await this.chatThere(draft.id))) return undefined
      const now = await drafts.get(draft.id, next)
      if (next && now?.queued && now.queued !== draft.queued && now.queued !== replaces)
        return 'other' as const
      if (yields && now && !sameWords(now, draft)) return 'other' as const
      await drafts.put(draft, next)
      return { first: !now }
    })
    if (saved === 'other') return saved
    if (saved?.first) await this.sweepDrafts(draft.session).catch(() => {})
    return Boolean(saved)
  }

  /** ADR-0171: `queued`: only the question that waits with this id goes; one kept before ids has none and goes too. */
  clearDraft(id: string, next = false, queued?: string): Promise<void> {
    return this.dropDraft(
      id,
      async (drafts) => {
        const now = await drafts.get(id, next)
        return !queued || !now?.queued || now.queued === queued
      },
      next,
    )
  }

  /** ADR-0171: the question that waits for `chat`, when sideby still keeps it. */
  next(chat: string): Promise<StoredDraft | undefined> {
    return new SideDrafts(this.stateDir).shown(chat, true)
  }

  /** ADR-0171: the waiting question that was taken waits no more: the one with this id, and no other. */
  takeNext(chat: string, queued: string): Promise<void> {
    return this.dropDraft(chat, async (d) => (await d.get(chat, true))?.queued === queued, true)
  }

  /**
   * ADR-0165: a question that was taken is no draft any more. `sent` says of a draft whether it is that question, asked
   * in the lock, so what was typed since stays. Looked at are only `named`, else the one of `chat`, else the unsent ones.
   */
  async takeDraft(
    { chat, named, session }: { chat?: string; named?: string; session: StoredDraft['session'] },
    sent: (draft: StoredDraft) => boolean,
  ): Promise<void> {
    const drafts = new SideDrafts(this.stateDir)
    const one = named ?? chat
    const ids = one ? [one] : (await drafts.unsent(session)).filter(sent).map((d) => d.id)
    for (const id of ids)
      await this.dropDraft(id, async (d) => {
        const now = await d.get(id)
        const same = now?.chat ? now.chat === chat : now?.session.sessionId === session.sessionId
        return Boolean(now && same && sent(now))
      })
  }

  /** ADR-0165: judged first and looked at again in the lock, so one that was changed meanwhile stays. */
  private async sweepDrafts(session?: StoredDraft['session']): Promise<void> {
    const drafts = new SideDrafts(this.stateDir)
    await drafts.dropLeft()
    for (const { id, at } of await drafts.over(session))
      await this.dropDraft(id, async (d) => (await d.changed(id)) === at).catch(() => {})
    for (const { id, at } of await drafts.overNext())
      await this.dropDraft(id, async (d) => (await d.changed(id, true)) === at, true).catch(() => {})
    for (const id of await drafts.ofChats())
      if (!(await this.chatThere(id)))
        for (const next of [false, true])
          await this.dropDraft(id, async () => !(await this.chatThere(id)), next).catch(() => {})
  }

  private async prefsFile(create: boolean): Promise<string | null> {
    const dir = await ownedFolder(this.stateDir, ['sidechat'], { create, private: create })
    return dir && join(dir, 'prefs.json')
  }

  async prefs(): Promise<SidePrefs> {
    const file = await this.prefsFile(false)
    const { v, pins, read } = ((file && (await this.json(file))) || {}) as SidePrefs & { v?: number }
    // WHY: ADR-0161: what an older sideby remembered cannot be told from a choice one question left behind.
    if (v !== 2) return {}
    return { ...(isPlainObject(pins) ? { pins } : {}), ...(read === 'part' ? { read } : {}) }
  }

  async updatePrefs(change: (prefs: SidePrefs) => SidePrefs): Promise<void> {
    const file = (await this.prefsFile(true))!
    await this.locked(`${file}.lock`, async () => {
      await writeFileAtomic(file, JSON.stringify({ v: 2, ...change(await this.prefs()) }), 0o600)
    })
  }
}
