// Side Chats in the Panel (spec §3.64, ADR-0150): the core's functions as routes, and the text of an answer on its way
// to the page. The page asks `/api/sidechat/wait` with what it holds of every answer it shows; the request is held
// until there is more, like `/api/changes`, so a Portal has nothing new to do.
import { randomBytes } from 'node:crypto'
import { UserError } from '../core/errors.ts'
import type { LiveSession } from '../core/live-sessions.ts'
import type * as Core from '../core/sidechat.ts'
import type { SideAsk, SideChat, SideEvent, SideStep, SideTurn } from '../core/sidechat.ts'
import { askingMark, SidechatStore, type SideReply } from '../core/sidechat-store.ts'
import type { Runtime } from '../runtime.ts'

const HOLD_MS = 25_000
const OTHERS_MS = 1000
const KEEP = 50
const MAX_ATS = 4096
/** WHY: ADR-0163: what moves the cursor on without touching the text. */
const NO_TEXT = Number.POSITIVE_INFINITY

interface Known {
  session: string
  turn: string
  /** WHY: A cursor counts the writes of this one record; after a restart or a new turn the count means nothing. */
  key: string
  text: string
  ats: number[]
  /** WHY: How many of the oldest writes `ats` no longer holds; a cursor from before them gets the whole text. */
  dropped: number
  /** ADR-0163: what the answer did, each with the count at its last change. */
  steps: Map<string, { step: SideStep; n: number }>
  leftOut: number
  /** ADR-0163: the count after `leftOut` last changed. */
  wentAt: number
  ask?: { ask: SideAsk | null; n: number }
  end?: SideTurn
  /** WHY: Written by this process: its events arrive here, so its files are not read. */
  own: boolean
}

export interface SidePiece {
  chat: string
  turn?: string
  at?: number
  text?: string
  cursor?: string
  /** ADR-0163: those that are new or changed since the cursor, by id in the order they came. */
  steps?: SideStep[]
  oldest?: string
  stepsLeftOut?: number
  /** ADR-0163: only when it changed since the cursor; null: nothing more is waited for. */
  ask?: SideAsk | null
  end?: Omit<SideTurn, 'answer'> & { length: number }
  gone?: true
  problem?: { code: string; message: string }
}

export interface SideMark {
  answering?: number
  /** ADR-0163: one of them waits for the user, whichever process answers it. */
  asking?: true
  ended?: { chat: string; turn: string }[]
}

const sessionKey = (account: string, sessionId: string) => `${account}\n${sessionId}`

/** WHY: What the page shows of an answer, by chat id. Never by "the chat in front": several answer at once. */
export class SideFeed {
  private readonly known = new Map<string, Known>()
  private readonly wakes = new Set<() => void>()
  /** WHY: ADR-0150: by chat, how often this process started or removed something in it: what was read before that is older. */
  private readonly revs = new Map<string, number>()

  readonly on = (ev: SideEvent): void => {
    if (ev.type === 'start') {
      this.moved(ev.chat.id)
      this.begin(ev.chat, true)
    } else {
      // WHY: ADR-0165: a stage changes nothing of the text, and this page does not show it yet.
      if (ev.type === 'delta' && ev.stage) return
      const k = this.known.get(ev.chat)
      if (!k || k.turn !== (ev.type === 'end' ? ev.turn.id : ev.turn)) return
      if (ev.type === 'delta') this.write(k, ev.at, ev.text)
      else if (ev.type === 'step') this.step(k, ev.step, ev.oldest, ev.stepsLeftOut)
      else if (ev.type === 'ask') this.ask(k, ev.ask)
      else this.finish(k, ev.turn)
    }
    this.wake()
  }

  rev(chat: string): number {
    return this.revs.get(chat) ?? 0
  }

  private moved(chat: string): void {
    this.revs.set(chat, this.rev(chat) + 1)
  }

  read(chat: SideChat): void {
    const last = chat.turns.at(-1)
    if (!last) return
    let k = this.known.get(chat.id)
    if (k?.own && k.turn === last.id) return
    if (k?.turn !== last.id) k = this.begin(chat, false)
    let at = 0
    while (at < k.text.length && at < last.answer.length && k.text[at] === last.answer[at]) at++
    if (at < k.text.length || at < last.answer.length) this.write(k, at, last.answer.slice(at))
    const [oldest, leftOut] = [last.steps?.[0]?.id, last.stepsLeftOut ?? 0]
    for (const step of last.steps ?? []) {
      const had = k.steps.get(step.id)?.step
      // WHY: ADR-0163: another process writes these; only what differs is news.
      if (!had || JSON.stringify(had) !== JSON.stringify(step)) this.step(k, step, oldest, leftOut)
    }
    if (leftOut !== k.leftOut) this.step(k, undefined, oldest, leftOut)
    if (last.ask?.id !== k.ask?.ask?.id) this.ask(k, last.ask ?? null)
    if (last.status !== 'answering') this.finish(k, last)
  }

  forget(chat: string): void {
    this.moved(chat)
    this.known.delete(chat)
    this.wake()
  }

  /** WHY: ADR-0150: an answer this process writes has events; any other has to be read again. */
  isOwn(chat: string): boolean {
    const k = this.known.get(chat)
    return Boolean(k?.own && !k.end)
  }

  piece(chat: string, cursor: string): SidePiece | undefined {
    const k = this.known.get(chat)
    if (!k) return undefined
    const [key, seen] = cursor.split('.')
    const n = key === k.key ? Number(seen) : Number.NaN
    const count = k.dropped + k.ats.length + (k.end ? 1 : 0)
    if (n === count) return undefined
    let at = 0
    const since = n >= k.dropped && n < count ? n : -1
    if (since >= 0) {
      at = k.text.length
      for (let i = n - k.dropped; i < k.ats.length; i++) at = Math.min(at, k.ats[i]!)
    }
    const out: SidePiece = { chat, turn: k.turn, at, text: k.text.slice(at), cursor: `${k.key}.${count}` }
    const steps = [...k.steps.values()].filter((x) => x.n > since).map((x) => x.step)
    if (steps.length) out.steps = steps
    // WHY: ADR-0163: a page keeps the steps from `oldest` on, also when nothing came but others went.
    if (steps.length || (k.leftOut && k.wentAt > since)) {
      const [oldest] = k.steps.keys()
      if (oldest) out.oldest = oldest
      out.stepsLeftOut = k.leftOut
    }
    if (k.end) {
      const { answer, ...end } = k.end
      out.end = { ...end, length: answer.length }
    } else if (since < 0) out.ask = k.ask?.ask ?? null
    else if (k.ask && k.ask.n > since) out.ask = k.ask.ask
    return out
  }

  /** WHY: ADR-0150: whether `cursor` is a place in what is held; from any other the page would take an older answer for the newest. */
  follows(chat: string, cursor: string): boolean {
    return this.known.get(chat)?.key === cursor.split('.')[0]
  }

  running(): string[] {
    return [...this.known].filter(([, k]) => k.own && !k.end).map(([chat]) => chat)
  }

  marks(): Map<string, SideMark> {
    const out = new Map<string, SideMark>()
    for (const [chat, k] of this.known) {
      if (!k.own) continue
      const m = out.get(k.session) ?? {}
      if (k.end) m.ended = [...(m.ended ?? []), { chat, turn: k.turn }]
      else {
        m.answering = (m.answering ?? 0) + 1
        if (k.ask?.ask) m.asking = true
      }
      out.set(k.session, m)
    }
    return out
  }

  change(ms: number, gone: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        this.wakes.delete(done)
        gone.removeEventListener('abort', done)
        resolve()
      }
      const timer = setTimeout(done, ms)
      timer.unref()
      this.wakes.add(done)
      gone.addEventListener('abort', done, { once: true })
      if (gone.aborted) done()
    })
  }

  private wake(): void {
    for (const w of [...this.wakes]) w()
  }

  private begin(chat: SideChat, own: boolean): Known {
    const { account, sessionId } = chat.session
    const k: Known = {
      session: sessionKey(account, sessionId),
      turn: chat.turns.at(-1)!.id,
      key: randomBytes(6).toString('hex'),
      text: '',
      ats: [],
      dropped: 0,
      steps: new Map(),
      leftOut: 0,
      wentAt: 0,
      own,
    }
    this.known.delete(chat.id)
    this.known.set(chat.id, k)
    for (const [id, old] of this.known) {
      if (this.known.size <= KEEP) break
      if (old.end || !old.own) this.known.delete(id)
    }
    return k
  }

  private write(k: Known, at: number, text: string): void {
    k.text = k.text.slice(0, at) + text
    this.moves(k, at)
  }

  /** ADR-0163: gives the count after it, which a cursor from before it does not have yet. */
  private moves(k: Known, at: number): number {
    k.ats.push(at)
    if (k.ats.length > MAX_ATS * 2) k.dropped += k.ats.splice(0, MAX_ATS).length
    return k.dropped + k.ats.length
  }

  /** ADR-0163: the steps before `oldest` are not kept any more where they come from; without one, none is. */
  private step(k: Known, step: SideStep | undefined, oldest: string | undefined, leftOut: number): void {
    const n = this.moves(k, NO_TEXT)
    if (step) k.steps.set(step.id, { step, n })
    for (const id of k.steps.keys()) {
      if (id === oldest) break
      k.steps.delete(id)
    }
    if (leftOut !== k.leftOut) k.wentAt = n
    k.leftOut = leftOut
  }

  private ask(k: Known, ask: SideAsk | null): void {
    k.ask = { ask, n: this.moves(k, NO_TEXT) }
  }

  private finish(k: Known, turn: SideTurn): void {
    if (turn.answer !== k.text) this.write(k, 0, turn.answer)
    k.end = turn
  }
}

type Body = Record<string, unknown>
interface SideRoute {
  writes?: (body: Body) => boolean
  queued: false
  /** ADR-0163: `came`: when the request arrived, before its body was read. */
  run(body: Body, gone: AbortSignal, came?: number): Promise<unknown>
}

type SideCore = Pick<
  typeof Core,
  | 'askSide'
  | 'attachSide'
  | 'captureSide'
  | 'chooseSide'
  | 'detachSide'
  | 'readSideFile'
  | 'getSide'
  | 'keepSide'
  | 'listSide'
  | 'removeSide'
  | 'replySide'
  | 'sideAccounts'
  | 'sideModels'
  | 'stopSide'
>

export interface SideRoutesOptions {
  runtime: () => Promise<Runtime>
  /** WHY: Running sessions the Panel listed a moment ago, so a question does not wait for a new listing. */
  live?: () => readonly LiveSession[] | undefined
  core?: () => Promise<SideCore>
  readOnly?: boolean
}

export function sideChatRoutes(opts: SideRoutesOptions): {
  routes: Record<string, SideRoute>
  marks(): Promise<(account: string, sessionId: string) => SideMark | undefined>
  close(): void
} {
  const feed = new SideFeed()
  // WHY: ADR-0150: one per Panel. Another Panel in this process has its own, so closing one ends only its answers.
  const closed = new AbortController()
  // WHY: When each answer another process writes may be read again. Kept over the requests of a page, which asks anew
  // for every piece, so an answer of this process that keeps moving does not make the others be read more often.
  const due = new Map<string, { next: number; read: number }>()
  const core = () => opts.core?.() ?? import('../core/sidechat.ts')
  const ready = async (): Promise<[SideCore, Runtime]> => {
    const both = await Promise.all([core(), opts.runtime()])
    if (closed.signal.aborted)
      throw new UserError('sideby was closing, so nothing was started; try again', { code: 'interrupted' })
    return both
  }
  const str = (body: Body, key: string): string | undefined => {
    const v = body[key]
    if (v === undefined || v === null || v === '') return undefined
    if (typeof v !== 'string') throw new UserError(`"${key}" must be text`, { code: 'bad-value' })
    return v
  }
  const some = (body: Body, keys: readonly string[]) =>
    Object.fromEntries(
      keys.flatMap((k) => {
        const v = str(body, k)
        return v ? [[k, v]] : []
      }),
    )
  const need = (body: Body, key: string): string => {
    const v = str(body, key)
    if (!v) throw new UserError(`"${key}" is required`, { code: 'bad-value' })
    return v
  }
  const revOf = (body: Body) => (typeof body.rev === 'number' ? body.rev : undefined)
  const read = { writes: () => false, queued: false } as const

  const routes: Record<string, SideRoute> = {
    '/api/sidechat/list': {
      ...read,
      async run(body) {
        const session = { account: need(body, 'account'), sessionId: need(body, 'sessionId') }
        const [c, rt] = await ready()
        const all = await c.listSide(rt, session)
        const show = Array.isArray(body.show) ? body.show : []
        return {
          chats: all.map(({ turns, ...chat }) => ({
            ...chat,
            questions: turns.length,
            status: turns.at(-1)?.status,
            ...askingMark({ turns }),
          })),
          // WHY: The tabs that were open come whole with the list, so the view opens at its final size.
          open: all.filter(
            (chat, i) =>
              (show.length ? show.includes(chat.id) : i === 0) || chat.turns.at(-1)?.status === 'answering',
          ),
        }
      },
    },
    '/api/sidechat/show': {
      ...read,
      async run(body) {
        const [c, rt] = await ready()
        const chat = await c.getSide(rt, need(body, 'chat'))
        // WHY: ADR-0155: whether a session took the conclusion is asked again and again; the answers are not needed for it.
        return { chat: body.brief === true ? { ...chat, turns: [] } : chat }
      },
    },
    '/api/sidechat/ask': {
      queued: false,
      async run(body) {
        const [c, rt] = await ready()
        const live = opts.live?.()
        const { chat, turn, done } = await c.askSide(
          rt,
          {
            question: str(body, 'question') ?? '',
            ...some(body, ['chat', 'session', 'sessionAccount', 'account', 'model', 'effort', 'read']),
            ...(body.effort === '' ? { effort: '' } : {}),
            ...(body.remember === false ? { remember: false } : {}),
            ...(typeof body.rememberRead === 'boolean' ? { rememberRead: body.rememberRead } : {}),
            // WHY: ADR-0150: as it came: the core refuses what is not a list of texts, nothing is left out here.
            ...(body.quotes == null ? {} : { quotes: body.quotes as string[] }),
            ...(body.follow === true ? { follow: true } : {}),
            ...(body.files == null ? {} : { files: body.files as { id: string; name: string }[] }),
            ...(body.expect ? { expect: body.expect } : {}),
          },
          feed.on,
          { signal: closed.signal, ...(live ? { live } : {}) },
        )
        // WHY: ADR-0150: the core keeps every failure in the turn; a rejection here has no reader and must not end the Panel.
        done.catch(() => feed.forget(chat.id))
        const { turns, ...rest } = chat
        return { chat: { ...rest, questions: turns.length }, turn }
      },
    },
    // ADR-0161: a choice is kept when it is made, not when a question is sent.
    '/api/sidechat/choose': {
      queued: false,
      async run(body) {
        const [c, rt] = await ready()
        return c.chooseSide(rt, {
          for: need(body, 'for'),
          ...some(body, ['account', 'model', 'effort', 'read']),
          ...(body.effort === '' ? { effort: '' } : {}),
          ...(body.follow === true ? { follow: true } : {}),
        })
      },
    },
    '/api/sidechat/attach': {
      queued: false,
      async run(body) {
        const [c, rt] = await ready()
        const id = str(body, 'id')
        if (body.drop === true) return c.detachSide(rt, need(body, 'id')).then(() => ({ dropped: true }))
        return c.attachSide(rt, {
          ...(id ? { id } : {}),
          at: typeof body.at === 'number' ? body.at : 0,
          data: str(body, 'data') ?? '',
          name: need(body, 'name'),
          last: body.last === true,
        })
      },
    },
    '/api/sidechat/capture': {
      queued: false,
      async run() {
        const [c, rt] = await ready()
        return c.captureSide(rt)
      },
    },
    '/api/sidechat/file': {
      ...read,
      async run(body) {
        const [c, rt] = await ready()
        const at = typeof body.at === 'number' ? body.at : 0
        return c.readSideFile(rt, need(body, 'id'), str(body, 'chat'), at)
      },
    },
    '/api/sidechat/wait': {
      ...read,
      async run(body, left) {
        const gone = AbortSignal.any([left, closed.signal])
        const asked = Object.entries((body.chats ?? {}) as Record<string, unknown>)
          .filter((e): e is [string, string] => typeof e[1] === 'string')
          .slice(0, KEEP)
        const [c, rt] = await ready()
        const from = Date.now()
        const until = from + HOLD_MS
        const mine = new Set<string>()
        for (;;) {
          const pieces: SidePiece[] = []
          let next = Number.POSITIVE_INFINITY
          for (const [id, cursor] of asked) {
            const now = Date.now()
            if (!feed.isOwn(id) && (due.get(id)?.next ?? 0) <= now) {
              const mark = { next: now + OTHERS_MS, read: due.get(id)?.read ?? 0 }
              due.delete(id)
              due.set(id, mark)
              for (const old of due.keys()) {
                if (due.size <= KEEP * 4) break
                due.delete(old)
              }
              const rev = feed.rev(id)
              try {
                const chat = await c.getSide(rt, id)
                if (feed.rev(id) === rev) {
                  feed.read(chat)
                  mark.read = now
                  mine.add(id)
                } else mark.next = now
              } catch (err) {
                if (!(err instanceof UserError)) throw err
                // WHY: ADR-0150: a read that failed says as little of a newer question as one that worked.
                if (feed.rev(id) === rev) {
                  pieces.push(
                    err.code === 'no-chat'
                      ? { chat: id, gone: true }
                      : { chat: id, problem: { code: err.code ?? 'failed', message: err.message } },
                  )
                  continue
                }
                mark.next = now
              }
            }
            if (!feed.isOwn(id)) {
              const { next: at = now, read = 0 } = due.get(id) ?? {}
              next = Math.min(next, at)
              // WHY: ADR-0150: what was read before this request may be an answer another one has followed since.
              if (!mine.has(id) && read <= from && !feed.follows(id, cursor)) continue
            }
            const p = feed.piece(id, cursor)
            if (p) pieces.push(p)
          }
          const rest = until - Date.now()
          if (pieces.length || !asked.length || rest <= 0 || gone.aborted) return { pieces }
          await feed.change(Math.max(1, Math.min(next - Date.now(), rest)), gone)
        }
      },
    },
    // ADR-0163: the user's yes, no or answers; the core gives them to the one run that waits for them, once.
    '/api/sidechat/reply': {
      queued: false,
      async run(body, _gone, came = Date.now()) {
        const [c, rt] = await ready()
        return c.replySide(
          rt,
          {
            chat: need(body, 'chat'),
            turn: need(body, 'turn'),
            ask: need(body, 'ask'),
            allow: body.allow as boolean,
            ...(body.answers == null ? {} : { answers: body.answers as SideReply['answers'] & object }),
          },
          came,
        )
      },
    },
    '/api/sidechat/stop': {
      queued: false,
      async run(body) {
        const [c, rt] = await ready()
        return c.stopSide(rt, need(body, 'chat'), str(body, 'turn'))
      },
    },
    // WHY: ADR-0150: a question refused as one too many is only of use with the ones that hold the places.
    '/api/sidechat/running': {
      ...read,
      async run() {
        const [c, rt] = await ready()
        const all = await Promise.all(feed.running().map((id) => c.getSide(rt, id).catch(() => undefined)))
        return {
          running: all.flatMap((chat) => {
            const last = chat?.turns.at(-1)
            return chat && last?.status === 'answering'
              ? [{ chat: chat.id, turn: last.id, question: last.question, session: chat.session }]
              : []
          }),
        }
      },
    },
    '/api/sidechat/remove': {
      queued: false,
      async run(body) {
        const [c, rt] = await ready()
        const { id } = await c.removeSide(rt, need(body, 'chat'), revOf(body))
        feed.forget(id)
        return { removed: id }
      },
    },
    '/api/sidechat/keep': {
      queued: false,
      async run(body) {
        const [c, rt] = await ready()
        const { turns } = body
        const kept =
          body.clear === true
            ? undefined
            : { text: str(body, 'text') ?? '', ...(turns == null ? {} : { turns: turns as string[] }) }
        return { chat: await c.keepSide(rt, need(body, 'chat'), kept, revOf(body)) }
      },
    },
    '/api/sidechat/accounts': {
      ...read,
      async run(body) {
        const [c, rt] = await ready()
        const live = opts.live?.()
        // WHY: ADR-0156: whether a session can be read whole asks the Host for its version and keeps the answer.
        const keys = opts.readOnly ? (['family', 'for'] as const) : (['family', 'for', 'session'] as const)
        return c.sideAccounts(rt, some(body, keys), live ? { live } : {})
      },
    },
    // WHY: ADR-0150: a Host is started to list its models, which a read-only Panel must not do.
    '/api/sidechat/models': {
      queued: false,
      async run(body, gone) {
        const [c, rt] = await ready()
        return c.sideModels(rt, need(body, 'account'), AbortSignal.any([gone, closed.signal]))
      },
    },
  }

  return {
    routes,
    marks: async () => {
      const all = feed.marks()
      // WHY: ADR-0163: an answer that waits for its user may be written by another process, whose events never come here.
      const waiting = await opts
        .runtime()
        .then((rt) => new SidechatStore(rt.paths.stateDir).asking())
        .catch(() => [])
      for (const x of waiting) {
        const key = sessionKey(x.account, x.sessionId)
        all.set(key, { ...all.get(key), asking: true })
      }
      return (account, sessionId) => all.get(sessionKey(account, sessionId))
    },
    close: () => closed.abort(),
  }
}
