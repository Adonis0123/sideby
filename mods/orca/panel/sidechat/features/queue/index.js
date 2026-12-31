import { fill, isDraft } from '../../rules.js'
import { MAX_QUESTION, settle } from './when.js'

/** WHY: after the half second in which the box, which has the words again, is kept (`features/drafts/when.js`). */
const UNKEEP_MS = 1_000

/**
 * ADR-0169: while an answer is written, one more question can be given. It waits above the box and goes once, when that
 * answer ended whole. Its user submitted it; the end of the answer only says when it goes. Whatever else happens, a stop,
 * a failure, a reload, a refusal, it stays in sight and goes only when its user presses Send on it.
 */
export default function queue(side) {
  const { el, text: t } = side.host
  const { ask, answerers, answering, chats, current, lastTurn, slotOf, slots, subjects, whosKey } = side.state
  /**
   * WHY: by tab, and only here: `asks` the question as `side.draft.inBox` gave it, `at` when it was submitted, `behind` the
   * turn it waits for, `service`, `tools` and `mode` of who would have answered then, `held` why it goes by itself no
   * more ('' while it waits), `going` while it is on its way to sideby.
   */
  const cards = new Map()
  const notes = new Map()
  const unkeeps = new Map()
  /** WHY: what sideby kept is shown once, by a page that knows nothing of it yet; after that this page knows better. */
  const known = new WeakSet()
  // ADR-0169: a sideby from before this says nothing of it in its list; Enter then does what it always did.
  let can = false
  /** WHY: the one request that may say `after`: set and taken back around the call that makes it, never across a wait. */
  let armed = null
  let n = 0

  const subOf = (s) => [...subjects.values()].find((x) => x.tabs.includes(s.id))
  const busy = (s) => Boolean(s.sending || answering(s.id))
  const sendable = (s, a) => Boolean(s.draft.trim()) && !side.draft.held(s) && !side.say.blind(s, a)
  /**
   * WHY: a question can wait only behind an answer this page has read and can name, for an answerer it can say; while
   * a question is still on its way to sideby, or a stop was asked for, Enter does what it always did.
   */
  function stands(s) {
    const sub = subOf(s)
    const turn = lastTurn(s.id)
    const off = !can || !sub || chats.get(s.id)?.stale || turn?.status !== 'answering'
    if (off || s.sending || side.asking.stoppingNow(s)) return null
    const a = side.answerer.answerer(s, sub.session)
    if (!a) return null
    const tools = Boolean(a.tools)
    // WHY: with tools and a mode nobody said, the strictest one stands in, so the answer never gets a wider one.
    const mode = tools ? (answerers.get(whosKey(sub.session))?.mode ?? 'default') : undefined
    return { behind: turn.id, service: a.service, tools, mode }
  }

  const redraw = () => side.now.shown && side.composer.drawComposer()
  const tell = (what) => {
    side.kit.live.textContent = t.queueSaid[what]
  }
  function say(s, what) {
    notes.set(s, what)
    side.kit.live.textContent = what === 'long' ? t.errors['too-long'].join(t.fullStop) : t[what]
    redraw()
  }
  function keep(s, card) {
    clearTimeout(unkeeps.get(s))
    unkeeps.delete(s)
    const kept = chats.get(s.id)?.session
    const about =
      side.places.aboutOf(s) ?? (kept && { session: kept.sessionId, sessionAccount: kept.account })
    void ask('draft', {
      chat: s.id,
      next: true,
      ...about,
      question: card.asks.question,
      ...side.draft.wireOf(card.asks),
    })
  }
  const unkeep = (id) => void ask('draft', { chat: id, next: true, question: '' })
  function put(s, card) {
    known.add(s)
    notes.delete(s)
    cards.set(s, { uid: ++n, held: '', going: false, ...card })
  }
  function drop(s) {
    cards.delete(s)
    notes.delete(s)
    redraw()
  }
  /** WHY: the problem of a question that went from here is its card's: taken back with it, nothing asks it again. */
  function unsay(s, card) {
    if (s.error?.quiet && side.draft.sameAsk(s.error, card.asks)) s.error = null
  }
  function hold(card, why) {
    card.held = why
    side.kit.live.textContent = t.queueHeld[why]
    redraw()
  }

  /** WHY: N1, N2: the one way a question comes to wait: its user pressed Enter or the button for it. */
  function submit(s) {
    const now = stands(s)
    if (!now) return
    if (cards.has(s)) return say(s, 'queueOne')
    const asks = side.draft.inBox(s)
    if (asks.question.length > MAX_QUESTION) return say(s, 'long')
    side.draft.take(s)
    s.early = false
    put(s, { asks, at: Date.now(), ...now })
    keep(s, cards.get(s))
    tell('waits')
    side.shell.draw()
    side.composer.input.focus({ preventScroll: true })
  }

  /**
   * ADR-0169: the one place a waiting question leaves from. `after`: it goes by itself, so sideby is told which answer
   * it waited for and judges that again; without it the user pressed Send, and it is a question like any other.
   */
  async function release(s, card, after) {
    Object.assign(card, { going: true, held: '', stopped: false })
    armed = after ? { s, after: { turn: card.behind, ...(card.mode ? { mode: card.mode } : {}) } } : null
    const sent = side.asking.send(s.id, card.asks, null, true)
    armed = null
    redraw()
    // WHY: whatever went wrong with it, it was not taken: it is held from here on, and never goes by itself again.
    await sent.catch(() => {})
    card.going = false
    // WHY: taken, it went at `sent`; removed with its side chat, its words have moved.
    if (cards.get(s) !== card) return
    const err = s.error?.quiet && side.draft.sameAsk(s.error, card.asks) ? s.error : null
    hold(card, err ? 'refused' : card.stopped ? 'stopped' : 'closed')
    // WHY: an answer that was lost, or one given to another page first, may mean that sideby has this very question:
    // the side chat is read, and `look` says so.
    if (['lost', 'queue-held'].includes(err?.code)) void side.sync.load(s.id)
  }
  /**
   * WHY: H5: this side chat's newest question is the one that waits here, asked since: by another page, or asked again.
   * One that was read from what sideby kept names no turn; it is told by sideby's own two times.
   */
  const isIt = (card, turn) =>
    Boolean(turn) &&
    turn.id !== card.behind &&
    (Boolean(card.behind) || Date.parse(turn.askedAt) >= card.at) &&
    side.draft.sameAsk(card.asks, { question: turn.question, ...side.draft.itemsOf(turn) })

  function look(s) {
    const card = cards.get(s)
    if (!card) return
    if (!card.going && isIt(card, lastTurn(s.id))) {
      unsay(s, card)
      cards.delete(s)
      notes.delete(s)
      return void side.shell.draw()
    }
    const sub = subOf(s)
    const a = sub && side.answerer.answerer(s, sub.session)
    const next = settle(card, {
      turn: lastTurn(s.id),
      open: Boolean(sub),
      sending: Boolean(s.sending),
      who: a ? { service: a.service, tools: Boolean(a.tools) } : null,
      at: Date.now(),
    })
    if (next === 'go') void release(s, card, true)
    else if (next !== 'wait' && next !== 'keep') hold(card, next)
  }

  /** WHY: H1, H2: the user sends a question that is held: now, or behind the answer that is being written. */
  function sendNow(s) {
    const card = cards.get(s)
    if (!card?.held || card.going) return
    side.composer.input.focus({ preventScroll: true })
    if (!busy(s)) return void release(s, card, false)
    const now = stands(s)
    if (!now) return
    Object.assign(card, { held: '', at: Date.now(), ...now })
    notes.delete(s)
    tell('waits')
    redraw()
  }
  /** WHY: W7: back into the box, which must be empty: the words there are the user's too. */
  function edit(s) {
    const card = cards.get(s)
    if (!card || card.going) return
    if (!side.draft.boxEmpty(s)) return say(s, 'queueEditBusy')
    cards.delete(s)
    notes.delete(s)
    unsay(s, card)
    Object.assign(s, side.draft.draftOf(card.asks))
    side.files.loadThumbs(s)
    // WHY: only once the box is kept, and never in a hurry on leaving: the words may then stand twice, never nowhere.
    unkeeps.set(
      s,
      setTimeout(() => {
        unkeeps.delete(s)
        unkeep(s.id)
      }, UNKEEP_MS),
    )
    side.shell.draw()
    side.composer.input.focus({ preventScroll: true })
  }
  function remove(s) {
    const card = cards.get(s)
    if (!card || card.going) return
    cards.delete(s)
    notes.delete(s)
    unsay(s, card)
    clearTimeout(unkeeps.get(s))
    unkeeps.delete(s)
    unkeep(s.id)
    for (const k of side.all('item'))
      for (const x of card.asks[k.id] ?? [])
        if (!x.id || !s[k.id].some((y) => y.id === x.id)) k.dropped?.(s, x)
    side.shell.draw()
    side.composer.input.focus({ preventScroll: true })
  }

  side.on('opened', (_sub, got) => {
    can = got.can?.wait === true
  })
  side.on('loaded', (s, got) => {
    if (!known.has(s)) {
      known.add(s)
      const { next } = got
      // WHY: W5: whatever the answer does now, a page that was not given the question only shows it. The first side
      // chats are read before `opened` says what this sideby can do; one that kept a question can.
      if (next && !cards.has(s))
        put(s, {
          asks: { question: next.question, ...side.draft.itemsOf(next) },
          at: Date.parse(next.savedAt) || Date.now(),
          behind: '',
          held: 'reload',
        })
    }
    // WHY: the read is still being taken in; the end it may bring is said first.
    queueMicrotask(() => look(s))
  })
  side.on('ended', (chat) => {
    const s = slots.get(chat.id)
    if (s) look(s)
  })
  side.on('sent', (s) => {
    known.add(s)
    const card = cards.get(s)
    // WHY: S1: sideby took it, and removed what it kept of it in the same hold.
    if (card?.going) {
      tell('sent')
      return drop(s)
    }
    look(s)
  })
  side.on('stopping', (s) => {
    const card = cards.get(s)
    if (!card || card.held) return
    // WHY: W4: at once, not when the stop has worked: an answer that ends whole a moment later must not send it.
    if (card.going) card.stopped = true
    else hold(card, 'stopped')
  })
  side.on('gone', (s, sub) => {
    const card = cards.get(s)
    clearTimeout(unkeeps.get(s))
    unkeeps.delete(s)
    if (!card) return
    cards.delete(s)
    notes.delete(s)
    // WHY: W15: its words are still the user's: they go to a side chat of their own, never into a box that is in use.
    const to = side.places.freeTab(sub, sub.tabs.filter(isDraft).map(slotOf))
    Object.assign(to, side.draft.draftOf(card.asks))
    side.files.loadThumbs(to)
  })
  side.on('typed', (s) => {
    if (notes.delete(s)) redraw()
  })
  side.on('tab', () => notes.clear())

  side.add('ask', { id: 'after', of: (s) => (armed?.s === s ? armed.after : undefined) })
  side.add('problem', { id: 'queue-held', cures: [] })
  side.add('key', {
    id: 'queue',
    order: 80,
    take(ev, s) {
      // WHY: ADR-0169: only a press made for it, by a key that went down now; any other Enter is the Send key's.
      if (ev.key !== 'Enter' || ev.shiftKey || ev.repeat || !s) return false
      if (!sendable(s, side.answerer.answerer(s)) || !stands(s)) return false
      ev.preventDefault()
      submit(s)
      return true
    },
  })
  const next = el(
    'button',
    {
      class: 'f-queue-next',
      type: 'button',
      title: t.queueAskTip,
      onclick: () => current() && submit(current()),
    },
    t.queueAsk,
  )
  // WHY: the button stands in a slot that is there all the time, so the row makes room for it, and takes it back, in one go.
  const slot = el('span', { class: 'f-queue-slot', hidden: true }, next)
  side.add('tool', {
    id: 'queue',
    order: 85,
    node: slot,
    draw(s, a) {
      const off = !sendable(s, a) || !stands(s)
      if (slot.hidden !== off) slot.hidden = off
    },
  })

  const node = el('div', { class: 'f-queue' })
  const marksOf = ({ quotes = [], files = [], skills = [] }) => [
    ...skills.map((x) => `/${x.name}`),
    ...files.map((x) => x.name),
    ...(quotes.length ? [quotes.length > 1 ? fill(t.queueQuotes, { n: quotes.length }) : t.queueQuote] : []),
  ]
  function draw(s) {
    const card = cards.get(s)
    const note = notes.get(s)
    const after = busy(s)
    const free = side.draft.boxEmpty(s)
    const about = card && [card.uid, card.held, card.going, after, after && Boolean(stands(s)), free]
    const key = JSON.stringify([s.uid, about, note])
    if (node._key === key) return
    const moves = node._of === s
    Object.assign(node, { _key: key, _of: s })
    const rows = () => {
      const marks = card ? marksOf(card.asks) : []
      const act = (name, label, run, off, why = '') =>
        side.kit.textButton(label, () => (off ? why && say(s, why) : run(s)), {
          class: `c-act f-queue-${name}`,
          ...(off ? { 'aria-disabled': 'true', title: why && t[why] } : {}),
        })
      return [
        card &&
          el(
            'div',
            { class: 'f-queue-card', role: 'group', 'aria-label': t.queueLabel, 'data-held': card.held },
            el('p', { class: 'f-queue-q', title: card.asks.question }, card.asks.question),
            marks.length > 0 &&
              el(
                'div',
                { class: 'f-queue-marks' },
                marks.map((x) => el('span', { class: 'f-queue-mark', title: x }, x)),
              ),
            el(
              'p',
              { class: 'f-queue-line' },
              card.going ? t.queueGoing : card.held ? t.queueHeld[card.held] : t.queueWaits,
            ),
            el(
              'div',
              { class: 'f-queue-acts' },
              card.held &&
                act(
                  'send',
                  after ? t.queueSendAfter : t.queueSend,
                  sendNow,
                  card.going || (after && !stands(s)),
                ),
              act('edit', t.queueEdit, edit, card.going || !free, card.going ? '' : 'queueEditBusy'),
              act('drop', t.queueDrop, remove, card.going),
            ),
          ),
        note &&
          el(
            'p',
            { class: 'c-note f-queue-note' },
            note === 'long' ? t.errors['too-long'].join(t.fullStop) : t[note],
          ),
      ]
    }
    // WHY: a card that goes stays until its place has closed; an empty place would let it go in one step.
    const change = () => node.replaceChildren(...rows().filter(Boolean))
    side.kit.grow(node, moves, change, card || note ? null : { empties: true })
  }
  side.add('tray', { id: 'queue', order: 20, at: 'over', node, draw })
}
