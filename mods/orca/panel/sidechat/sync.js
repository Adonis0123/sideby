import { applySideProgress, keptNewer } from '../shared.js'
import { FIX, joinTurns, putWait, waitedOf, withStep } from './rules.js'

const SLOW_MS = 15_000
const POLL_MS = 1_000
/** WHY: sideby writes a running answer down about every 0.3 s, so a gap can be filled only after that. */
const GAP_MS = 350
const MAX_READS = 5
const BEHIND_READS = 5
/** WHY: an answer that says nothing for this long is read once, so an end that never came does not leave Stop there for good. */
const QUIET_MS = 20_000

export function createSync(side) {
  const { text: t } = side.host
  const {
    lastTurn,
    chats,
    subject,
    slotOf,
    slots,
    wait,
    seen,
    look,
    tellBadge,
    current,
    ask,
    answering,
    removed,
    over,
    taken,
  } = side.state
  const { live } = side.kit

  /** ADR-0150: pieces that did not fit what is held here, by chat, until the text before them has been read. */
  const early = new Map()
  /** ADR-0150: chats whose answer ended with its bridge: how it ended is only in what sideby saved. */
  const owed = new Set()
  const gaps = new Map()

  /**
   * ADR-0150: by chat, the last event of its answer and whether every one before it came. An event that takes text back
   * can be lost without the lengths saying so; the end then counts only as saved by sideby.
   */
  const places = new Map()
  const placeOf = (chat, turn) => {
    const held = places.get(chat)
    return held?.turn === turn ? held : { turn, n: 0, whole: true }
  }

  /** ADR-0165: how far the tool is, only as sideby said it, and nothing once there is text. `newer`: later than what is held. */
  function putStage(turn, stage, newer = false) {
    if (turn.answer) turn.stage = undefined
    else if (stage && (newer || !turn.stage)) turn.stage = stage
  }
  function put(turn, ev, late = false) {
    const place = placeOf(ev.chat, turn.id)
    const whole = place.whole && ev.n === place.n + 1
    if (ev.type === 'step' || ev.type === 'ask') {
      if (ev.type === 'step') Object.assign(turn, withStep(turn, ev, late))
      else {
        if (turn.ask && turn.ask.id !== ev.ask?.id) over.add(turn.ask.id)
        turn.ask = ev.ask ?? undefined
        putWait(turn, turn.ask)
      }
      // WHY: a step can stand in the row of the pieces or beside it; only one in the row can say that another was lost.
      if (ev.n !== undefined) places.set(ev.chat, { turn: turn.id, n: ev.n, whole })
      return true
    }
    if (ev.end && !whole) return false
    const { answer, missed } = applySideProgress(turn.answer ?? '', ev.at, ev.text)
    if (missed || (ev.end && ev.end.length !== answer.length)) return false
    turn.answer = answer
    putStage(turn, ev.stage, true)
    places.set(ev.chat, { turn: turn.id, n: ev.n, whole })
    if (ev.end) {
      // WHY: how long it waited is sideby's to say; what was counted here only stood in for it.
      Object.assign(turn, { waitedMs: undefined, waitsAt: undefined }, ev.end, { answer })
      delete turn.ask
    }
    return true
  }
  /** ADR-0163: something began or stopped waiting for the user: every place that says so. */
  function told() {
    tellBadge()
    if (!side.now.shown) return
    side.tabs.drawStrip()
    side.transcript.drawThread()
    if (side.now.open?.kind === 'chats') side.history.redrawChats()
    if (side.now.open?.kind === 'subjects') side.menus.redraw(side.sessions.sessionLists())
  }
  function progress(ev) {
    if (ev.type === 'ask' && chats.has(ev.chat)) {
      chats.get(ev.chat).asking = ev.ask
      if (ev.ask && side.now.shown) live.textContent = `${t.needsYou}: ${side.tabs.nameOf(ev.chat)}`
    }
    takePiece(ev)
    if (ev.type === 'ask') told()
  }
  function takePiece(ev) {
    const turn = lastTurn(ev.chat)
    if (turn?.id !== ev.turn || early.has(ev.chat) || !put(turn, ev)) {
      if (!early.has(ev.chat)) early.set(ev.chat, [])
      early.get(ev.chat).push(ev)
      const chat = chats.get(ev.chat)
      if (chat?.turns && !loads.has(ev.chat)) catchUp(ev.chat)
      else if (chat && ev.end && !loads.has(ev.chat)) {
        // WHY: a chat behind another tab is known by its line in the list only; it is read when it is opened.
        chat.status = ev.end.status
        finished(ev.chat)
      }
      return
    }
    if (ev.end) finished(ev.chat)
    else if (subject()?.on === ev.chat) side.transcript.drawSoon()
  }
  const misses = new Map()
  /**
   * WHY: an answer that lost a piece is read again until it is whole, then the user is told. What sideby saved is a
   * moment behind the pieces, so a read that comes too early is tried again soon; one that fails waits longer each time.
   */
  function catchUp(id, failed = false) {
    if (gaps.has(id)) return
    const n = (misses.get(id) ?? 0) + (failed ? 1 : 1 / BEHIND_READS)
    if (n > MAX_READS) {
      slotOf(id).gap = true
      side.shell.draw()
      return
    }
    misses.set(id, n)
    gaps.set(
      id,
      setTimeout(
        async () => {
          gaps.delete(id)
          if (chats.has(id)) await load(id)
        },
        failed ? GAP_MS * 2 ** Math.floor(n) : GAP_MS,
      ),
    )
  }
  function finished(id) {
    const chat = chats.get(id)
    chat.status = lastTurn(id)?.status ?? chat.status
    early.delete(id)
    owed.delete(id)
    places.delete(id)
    const s = slots.get(id)
    if (s) {
      s.stopping = s.stopFailed = ''
      s.gap = false
    }
    misses.delete(id)
    if (chat.status === 'stopped') wait.delete(id)
    chat.asking = null
    if (seen(id)) live.textContent = chat.status === 'done' ? t.unread : ''
    if (chat.status === 'failed') void side.answerer.readAnswerers(chat.session)
    look(id)
    tellBadge()
    side.shell.draw()
    side.tell('ended', chat, lastTurn(id))
  }

  const loads = new Map()
  const heldIds = (id) => new Set(chats.get(id)?.turns?.map((x) => x.id))
  /**
   * ADR-0150: one read of a chat at a time. When a question or a list said meanwhile that there is more than it brought,
   * the read was too early, and the chat is read once more before anyone who waits for it goes on.
   */
  function load(id) {
    if (!loads.has(id)) {
      const known = chats.get(id)?.questions
      loads.set(
        id,
        read(id)
          .finally(() => loads.delete(id))
          .then(() => {
            const now = chats.get(id)
            return now && now.questions !== known && now.questions > countOf(now) ? load(id) : undefined
          }),
      )
    }
    return loads.get(id)
  }
  /** ADR-0150: with words in the box the view stays: sending them says what is wrong, and they are never hidden by it. */
  const writing = () => {
    const s = current()
    return Boolean(s && (s.draft.trim() || side.draft.hasItems(s) || s.sending))
  }
  async function read(id) {
    const before = heldIds(id)
    const ahead = taken(`show ${id}`)
    let got = await (ahead ?? ask('show', { chat: id }))
    if (ahead && got.ok && behind(got.chat, chats.get(id))) got = await ask('show', { chat: id })
    const was = chats.get(id)
    // WHY: the chat was removed while it was read.
    if (!was) return
    const s = slotOf(id)
    if (!got.ok) {
      if (got.code === 'no-chat') side.places.gone(id)
      else if (FIX[got.code] && !writing()) side.now.trouble = got.code
      else {
        // WHY: ADR-0150: a read that failed says nothing of a question asked after it.
        if (!was.turns?.some((x) => !before.has(x.id)))
          s.unread = { code: got.code, message: got.error, command: got.command }
        if (owed.has(id) || (was.turns && answering(id))) catchUp(id, true)
      }
      side.shell.draw()
      return
    }
    took(id, got.chat, got.events, before, got)
  }
  /** ADR-0150: the chat as sideby has it, joined to what is held; `events`: its answer comes piece by piece. `before`: `joinTurns`. `got`: it was read. */
  function took(id, now, events, before, got) {
    const was = chats.get(id)
    const s = slotOf(id)
    const chat = { ...was, ...now, stale: false, turns: joinTurns(was.turns, now.turns, before) }
    Object.assign(chat, keptNewer(was, now))
    chat.omitted = now.omitted
    const last = chat.turns.at(-1)
    // WHY: what sideby saved is a moment behind the events, so what follows it cannot be told from here.
    if (last?.status === 'answering' && !was.turns?.includes(last))
      places.set(id, { ...placeOf(id, last.id), whole: false })
    if (last?.status === 'answering') {
      const read = now.turns?.at(-1)
      const old = was.turns?.find((x) => x.id === last.id)
      const held = old?.ask
      // WHY: ADR-0163: with events, a request that came while this was read is only held here; without them, only the read knows.
      const asks = [read?.id === last.id && read.ask, events !== false && held]
      // WHY: a read from before an answered request must not hide the one that came after it.
      last.ask = asks.find((x) => x && !over.has(x.id))
      // WHY: what sideby counted, the wait still open among it, holds up to this read; from here on it is counted here.
      const waited = (read?.id === last.id ? read.waitedMs : undefined) ?? waitedOf(old ?? last)
      Object.assign(last, { waitedMs: waited, waitsAt: last.ask ? performance.now() : undefined })
    } else if (last) delete last.ask
    chat.asking = last?.ask
    chat.status = last?.status
    chats.set(id, chat)
    s.events = events
    s.unread = null
    s.gap = false
    if (got) {
      side.draft.tellBoxed()
      side.tell('loaded', s, got)
      side.draft.known(s)
    }
    const pieces = early.get(id)
    early.delete(id)
    if (last?.status === 'answering' && pieces) {
      const from = pieces.findIndex((ev) => ev.turn === last.id && !put(last, ev, true))
      if (from >= 0) early.set(id, pieces.slice(from))
      chat.status = last.status
    }
    if (chat.status !== 'answering') owed.delete(id)
    if (early.has(id) || owed.has(id)) catchUp(id)
    else misses.delete(id)
    if (was.status === 'answering' && chat.status !== 'answering') finished(id)
    tellBadge()
    side.shell.draw()
  }
  /** WHY: one timer, only while the answer on screen has no text yet or is written by another program (spec §3.64). */
  function watch(s) {
    clearTimeout(side.now.timer)
    side.now.timer = null
    const turn = lastTurn(s.id)
    // WHY: with the card on screen the user has been told, and its button reads again.
    if (turn?.status !== 'answering' || s.gap || !side.now.shown || document.visibilityState === 'hidden')
      return
    if (s.events === false) {
      side.now.timer = setTimeout(() => void load(s.id), POLL_MS)
      return
    }
    const left = Date.parse(turn.askedAt) + SLOW_MS - Date.now()
    if (!turn.answer && left > 0 && left < QUIET_MS)
      side.now.timer = setTimeout(side.transcript.drawThread, left + 20)
    else side.now.timer = setTimeout(() => void load(s.id), QUIET_MS)
  }

  const countOf = (chat) => (chat?.turns?.length ?? 0) + (chat?.omitted ?? 0)
  /** ADR-0129: a read begun before the lists can be older than its line there: it lacks a question, or the end of the answer. */
  const behind = (read, line) => {
    const [count, running] = [countOf(read), read.turns?.at(-1)?.status === 'answering']
    return count < line?.questions || (count === line?.questions && running && line.status !== 'answering')
  }
  function takeList(list) {
    for (const c of list) {
      if (removed.has(c.id)) continue
      const was = chats.get(c.id)
      const held = was?.turns
      const count = countOf(was)
      const status = held?.at(-1)?.status
      // WHY: a list asked for before the newest question here, or before its end, is older than what is held.
      const older = count > c.questions || (status !== 'answering' && c.status === 'answering')
      if (held && older && count >= c.questions) {
        Object.assign(was, keptNewer(was, c))
        continue
      }
      const stale = Boolean(held) && (count !== c.questions || status !== c.status)
      // WHY: ADR-0163: a line of the list names a request only while there is one.
      chats.set(c.id, { ...was, asking: null, ...c, stale, ...keptNewer(was, c) })
    }
  }

  async function readEnded() {
    const got = await (taken('list') ?? ask('list', {}))
    if (!got.ok) return got
    takeList(got.chats)
    tellBadge()
    return got
  }
  return {
    misses,
    load,
    watch,
    takeList,
    owed,
    readEnded,
    countOf,
    early,
    catchUp,
    heldIds,
    took,
    places,
    writing,
    progress,
    putStage,
    told,
  }
}
