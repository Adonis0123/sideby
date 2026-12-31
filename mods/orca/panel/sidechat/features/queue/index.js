import { fill, isDraft, namedChoice } from '../../rules.js'
import { MAX_QUESTION, settle } from './when.js'

/**
 * ADR-0171: while an answer is written, one more question can be given. It waits above the box and goes once, when that
 * answer ended whole. Its user submitted it; the end of the answer only says when it goes. Whatever else happens, a stop,
 * a failure, a reload, a refusal, it stays in sight and goes only when its user presses Send on it.
 *
 * A card is there only for a question sideby said it keeps, and is known by the id it was given when it was submitted.
 * Only two things take a card away without its user: sideby taking this card's own request, or a turn that says it was
 * asked from this id. Words that read the same say nothing.
 */
export default function queue(side) {
  const { el, text: t } = side.host
  const { answerers, ask, answering, chats, current, lastTurn, slotOf, slots, subjects, whosKey } = side.state
  /**
   * WHY: by tab, and only here: `id` the one it was submitted with, `asks` the question as `side.draft.inBox` gave it,
   * `at` when it was submitted, `behind` the turn it waits for, `account`, `service` and `tools` of who answers as its
   * user saw them then, `held` why it does not go by itself ('' while it waits, which it does only when sideby read the same as its
   * user saw), `going` while it is on its way to sideby, `busy` while sideby is asked to keep it anew.
   */
  const cards = new Map()
  /** WHY: submitted, and sideby has not said yet that it keeps it: the words are still in the box, and only there. */
  const pending = new Map()
  const notes = new Map()
  /** WHY: ids this page took out of sight itself. What sideby may still keep under one is not shown here again. */
  const done = new Set()
  /** WHY: Edit moved a card's words into the box; what sideby keeps of it goes only once the box is kept, or was sent. */
  const edits = new Map()
  // ADR-0171: a sideby from before this says nothing of it in its list; Enter then does what it always did.
  let can = false
  /** WHY: the one request that may say `after`: set and taken back around the call that makes it, never across a wait. */
  let armed = null

  const newId = () =>
    [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('')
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
    return a ? { behind: turn.id, ...whoOf(a), a } : null
  }

  /** WHY: an Account can come to stand for another service under the same name, so both are looked at, always. */
  const whoOf = (a) => ({ account: a.ref, service: a.service, tools: Boolean(a.tools) })
  const redraw = () => side.now.shown && side.composer.drawComposer()
  const tell = (what) => {
    side.kit.live.textContent = t.queueSaid[what]
  }
  function say(s, what) {
    notes.set(s, what)
    side.kit.live.textContent = what === 'long' ? t.errors['too-long'].join(t.fullStop) : t[what]
    redraw()
  }
  /**
   * ADR-0171: sideby is asked to keep the question, with how an ask would say who answers, so that it reads that itself
   * and now. Its answer says whether it keeps it (`kept`) and whether it may go by itself (`armed`).
   */
  function keep(s, id, asks, a, replaces) {
    const kept = chats.get(s.id)?.session
    const about =
      side.places.aboutOf(s) ?? (kept && { session: kept.sessionId, sessionAccount: kept.account })
    const { account, follow } = namedChoice(a)
    // WHY: only to compare: sideby reads the mode itself, and does not arm the question when that is wider than this.
    const sub = subOf(s)
    const mode = sub && answerers.get(whosKey(sub.session))?.mode
    return ask('draft', {
      chat: s.id,
      next: true,
      queued: id,
      ...(replaces ? { replaces } : {}),
      ...about,
      question: asks.question,
      ...side.draft.wireOf(asks),
      ...(account ? { account } : {}),
      ...(follow ? { follow } : {}),
      expect: { ...whoOf(a), ...(mode ? { mode } : {}) },
    })
  }
  /** WHY: what this page shows of who answers and in which mode was not so any more; the next question sees it anew. */
  function reread(s) {
    const sub = subOf(s)
    if (sub) void side.answerer.readAnswerers(sub.session)
  }
  const unkeep = (chat, id) => void ask('draft', { chat, next: true, queued: id, question: '' })
  /** WHY: what an edited card left with sideby is given up for what stands in the box, or went from it, now. */
  function settled(s) {
    const id = edits.get(s)
    edits.delete(s)
    if (id) unkeep(s.id, id)
  }
  const put = (s, card) => void cards.set(s, { held: '', going: false, busy: false, ...card })
  /** WHY: out of sight by this page's own doing: asked, edited or removed. */
  function drop(s, card) {
    done.add(card.id)
    cards.delete(s)
    notes.delete(s)
    if (s.error?.quiet === card.id) s.error = null
  }
  function hold(card, why) {
    card.held = why
    side.kit.live.textContent = t.queueHeld[why]
    redraw()
  }

  /**
   * WHY: N1, N2: the one way a question comes to wait: its user pressed Enter or the button for it. Its words stay in
   * the box until sideby says that it keeps them, so there is never a moment in which only this page has them.
   */
  function submit(s) {
    const now = stands(s)
    if (!now || pending.has(s)) return
    if (cards.has(s)) return say(s, 'queueOne')
    const asks = side.draft.inBox(s)
    if (asks.question.length > MAX_QUESTION) return say(s, 'long')
    // WHY: an id stands for the words it was given with, on every page. What an edited card left with sideby goes
    // for the new question in one hold there, so nothing is given up before the new words are kept.
    const wait = { id: newId(), asks, stopped: false, touched: false }
    pending.set(s, wait)
    notes.delete(s)
    redraw()
    void keep(s, wait.id, asks, now.a, edits.get(s))
      .catch(() => ({ ok: false }))
      .then((got) => kept(s, wait, now, got))
  }
  function kept(s, wait, { a: _a, ...now }, got) {
    pending.delete(s)
    if (slots.get(s.id) !== s) return
    if (!got.ok || got.kept !== true) {
      say(s, got.code === 'queue-full' ? 'queueFull' : 'queueUnkept')
      // WHY: the one that waits already may be another page's; read, it is shown here too.
      if (got.code === 'queue-full') void side.sync.load(s.id)
      return
    }
    edits.delete(s)
    // WHY: the words go from the box only now, and only from a box that nothing was done to since they were given:
    // what is typed, taken out or put in meanwhile is its user's, also when it reads the same. It may then stand
    // twice, never nowhere.
    if (!wait.touched && side.draft.sameAsk(wait.asks, side.draft.inBox(s))) side.draft.take(s)
    s.early = false
    const card = { id: wait.id, asks: wait.asks, at: Date.now(), ...now }
    // WHY: what happened while sideby was asked counts as if the card had stood there. An answer that ended whole
    // meanwhile does not send it: nobody saw it wait, so its user sends it.
    const seen = judge(s, card)
    const held =
      (wait.stopped && 'stopped') ||
      (seen === 'go' && 'early') ||
      (seen !== 'wait' && seen) ||
      (got.armed === true ? '' : 'who')
    notes.delete(s)
    put(s, { ...card, held })
    if (held === 'who') reread(s)
    if (held) side.kit.live.textContent = t.queueHeld[held]
    else tell('waits')
    side.shell.draw()
    if (s === current()) side.composer.input.focus({ preventScroll: true })
    look(s)
  }

  /**
   * ADR-0171: the one place a waiting question leaves from. `after`: it goes by itself, so sideby is told which answer
   * it waited for and judges that again, from what it kept itself; without it the user pressed Send. Either way the
   * request names the id, and sideby takes it only while it still keeps that one.
   */
  async function release(s, card, after) {
    Object.assign(card, { going: true, held: '', stopped: false })
    armed = after ? { s, after: { turn: card.behind } } : null
    const sent = side.asking.send(s.id, card.asks, null, card.id)
    armed = null
    redraw()
    await sent.catch(() => {})
    // WHY: whatever became of it is said at once (`sent`, `unsent`, `refused`); this is for a send that never began.
    if (cards.get(s) !== card || !card.going) return
    card.going = false
    hold(card, card.stopped ? 'stopped' : 'closed')
  }

  function look(s) {
    const card = cards.get(s)
    if (!card) return
    // WHY: H5: a turn says that it was asked from this very question: by another page, or by a request whose answer
    // was lost. What a page that did not know kept of it since goes too.
    if (!card.going && chats.get(s.id)?.turns.some((x) => x.queued === card.id)) {
      drop(s, card)
      unkeep(s.id, card.id)
      return void side.shell.draw()
    }
    const next = judge(s, card)
    if (next === 'go') void release(s, card, true)
    else if (next !== 'wait' && next !== 'keep') hold(card, next)
  }
  function judge(s, card) {
    const sub = subOf(s)
    const a = sub && side.answerer.answerer(s, sub.session)
    return settle(card, {
      turn: lastTurn(s.id),
      open: Boolean(sub),
      sending: Boolean(s.sending),
      who: a ? whoOf(a) : null,
      at: Date.now(),
    })
  }

  /** WHY: H1, H2: the user sends a question that is held: now, or behind the answer that is being written. */
  function sendNow(s) {
    const card = cards.get(s)
    if (!card?.held || card.going || card.busy) return
    side.composer.input.focus({ preventScroll: true })
    if (!busy(s)) return void release(s, card, false)
    const now = stands(s)
    if (!now) return
    // WHY: it waits anew, so sideby reads anew who answers and what that answer may do, and keeps it under the same id.
    card.busy = true
    notes.delete(s)
    redraw()
    const { a, ...seen } = now
    void keep(s, card.id, card.asks, a)
      .catch(() => ({ ok: false }))
      .then((got) => {
        card.busy = false
        if (cards.get(s) !== card) return
        if (!got.ok || got.kept !== true) return say(s, 'queueUnkept')
        const turn = lastTurn(s.id)
        const still = turn?.id === seen.behind && turn.status === 'answering'
        if (got.armed === true && still) {
          Object.assign(card, { held: '', at: Date.now(), ...seen })
          tell('waits')
        } else {
          hold(card, still ? 'who' : 'early')
          if (still) reread(s)
        }
        redraw()
      })
  }
  /** WHY: W7: back into the box, which must be empty: the words there are the user's too. */
  function edit(s) {
    const card = cards.get(s)
    if (!card || card.going || card.busy) return
    if (!side.draft.boxEmpty(s)) return say(s, 'queueEditBusy')
    drop(s, card)
    Object.assign(s, side.draft.draftOf(card.asks))
    side.files.loadThumbs(s)
    // WHY: what sideby keeps of the card goes only for its answer to a save of this box that is asked for now: what
    // this page remembers of an earlier save says nothing, another page may have put its words there since. Without
    // that answer the words may stand twice, never nowhere.
    edits.set(s, card.id)
    side.shell.draw()
    side.composer.input.focus({ preventScroll: true })
    void side
      .get('keeper', 'drafts')
      ?.now(s)
      .then((ok) => ok && edits.get(s) === card.id && !pending.has(s) && settled(s))
  }
  function remove(s) {
    const card = cards.get(s)
    if (!card || card.going || card.busy) return
    drop(s, card)
    unkeep(s.id, card.id)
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
    const { next } = got
    // WHY: W5: whatever the answer does now, a page that was not given the question only shows it. The first side
    // chats are read before `opened` says what this sideby can do; one that kept a question can.
    const mine = next?.queued && edits.get(s) === next.queued
    // WHY: its user removed or sent it here, and sideby was not reached then: it would wait unseen and keep others out.
    if (next?.queued && done.has(next.queued) && !mine) unkeep(s.id, next.queued)
    const fresh = next?.queued && !done.has(next.queued) && !mine
    if (fresh && !cards.has(s) && !pending.has(s))
      put(s, {
        id: next.queued,
        asks: { question: next.question, ...side.draft.itemsOf(next) },
        at: Date.parse(next.savedAt) || Date.now(),
        behind: '',
        held: 'reload',
      })
    // WHY: the read is still being taken in; the end it may bring is said first.
    queueMicrotask(() => look(s))
  })
  side.on('ended', (chat) => {
    const s = slots.get(chat.id)
    if (s) look(s)
  })
  side.on('sent', (s, _turn, quiet) => {
    const card = cards.get(s)
    // WHY: S1: sideby took this very request, and what it kept of the question in the same hold.
    if (card && quiet === card.id) {
      tell('sent')
      drop(s, card)
      return redraw()
    }
    // WHY: a question went from the box, with what an edited card had put there. One that went from elsewhere left
    // the box as it was, and that is not kept yet.
    if (!quiet && side.draft.boxEmpty(s)) settled(s)
    look(s)
  })
  side.on('unsent', (s, quiet) => {
    const card = cards.get(s)
    if (!card?.going || quiet !== card.id) return
    card.going = false
    hold(card, card.stopped ? 'stopped' : 'closed')
  })
  side.on('refused', (s, error) => {
    const card = cards.get(s)
    if (!card || error.quiet !== card.id) return
    card.going = false
    hold(card, 'refused')
    // WHY: an answer that was lost, or one given to another page first, may mean that sideby has this very question:
    // the side chat is read, and `look` says so.
    if (['lost', 'queue-held'].includes(error.code)) void side.sync.load(s.id)
  })
  side.on('stopping', (s) => {
    const wait = pending.get(s)
    if (wait) wait.stopped = true
    const card = cards.get(s)
    if (!card || card.held) return
    // WHY: W4: at once, not when the stop has worked: an answer that ends whole a moment later must not send it.
    if (card.going) card.stopped = true
    else hold(card, 'stopped')
  })
  side.on('gone', (s, sub) => {
    const card = cards.get(s)
    pending.delete(s)
    edits.delete(s)
    if (!card) return
    cards.delete(s)
    notes.delete(s)
    // WHY: W15: its words are still the user's: they go to a side chat of their own, never into a box that is in use.
    const to = side.places.freeTab(sub, sub.tabs.filter(isDraft).map(slotOf))
    Object.assign(to, side.draft.draftOf(card.asks))
    side.files.loadThumbs(to)
  })
  const touched = (s) => {
    const wait = pending.get(s)
    if (wait) wait.touched = true
  }
  side.on('boxed', touched)
  side.on('typed', (s) => {
    touched(s)
    if (notes.delete(s)) redraw()
  })
  side.on('tab', () => notes.clear())

  side.add('ask', { id: 'after', of: (s) => (armed?.s === s ? armed.after : undefined) })
  side.add('ask', {
    id: 'queued',
    of: (s, _typed, mine) => (mine?.quiet && cards.get(s)?.id === mine.quiet ? mine.quiet : undefined),
  })
  side.add('problem', { id: 'queue-held', cures: [] })
  side.add('key', {
    id: 'queue',
    order: 80,
    take(ev, s) {
      // WHY: ADR-0171: only a press made for it, by a key that went down now; any other Enter is the Send key's.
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
      const on = pending.has(s)
      if ((next.getAttribute('aria-busy') === 'true') !== on) next.setAttribute('aria-busy', String(on))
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
    const about = card && [
      card.id,
      card.held,
      card.going,
      card.busy,
      after,
      after && Boolean(stands(s)),
      free,
    ]
    const key = JSON.stringify([s.uid, about, note])
    if (node._key === key) return
    const moves = node._of === s
    Object.assign(node, { _key: key, _of: s })
    const rows = () => {
      const marks = card ? marksOf(card.asks) : []
      const idle = card?.going || card?.busy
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
                act('send', after ? t.queueSendAfter : t.queueSend, sendNow, idle || (after && !stands(s))),
              act('edit', t.queueEdit, edit, idle || !free, idle ? '' : 'queueEditBusy'),
              act('drop', t.queueDrop, remove, idle),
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
