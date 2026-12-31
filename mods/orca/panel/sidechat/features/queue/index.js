import { fill, isDraft } from '../../rules.js'

/** WHY: as in sideby, which refuses a longer question; looked at here so that none is kept only to be refused later. */
const MAX_QUESTION = 8_000

/**
 * ADR-0171: while an answer is written, its user can give one more question. It stays above the box, kept by sideby, and
 * goes when its user presses Send on it, never by itself: not when the answer ends, and not after a reload.
 *
 * A card is there only for a question sideby said it keeps, and is known by the id it was given then. Only two things
 * take a card away without its user: sideby taking this card's own request, or a turn that says it was asked from this
 * id. Words that read the same say nothing.
 */
export default function queue(side) {
  const { el, text: t } = side.host
  const { ask, answering, chats, current, lastTurn, slotOf, slots, subjects } = side.state
  /**
   * WHY: by tab, and only here: `id` the one it was kept with, `asks` the question as `side.draft.inBox` gave it, `going`
   * while it is on its way to sideby, `refused` after sideby did not take it.
   */
  const cards = new Map()
  /** WHY: given, and sideby has not said yet that it keeps it: the words are still in the box, and only there. */
  const pending = new Map()
  const notes = new Map()
  /** WHY: ids this page took out of sight itself. What sideby may still keep under one is not shown here again. */
  const done = new Set()
  /** WHY: Edit moved a card (`id`, `asks`) into the box; what sideby keeps of it goes only once the box is kept, or was sent. */
  const edits = new Map()
  // ADR-0171: a sideby from before this says nothing of it in its list; Enter then does what it always did.
  let can = false

  const newId = () =>
    [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('')
  const subOf = (s) => [...subjects.values()].find((x) => x.tabs.includes(s.id))
  const busy = (s) => Boolean(s.sending || answering(s.id))
  const keeper = () => side.get('keeper', 'drafts')
  const sendable = (s, a) => Boolean(s.draft.trim()) && !side.draft.held(s) && !side.say.blind(s, a)
  /** WHY: only beside an answer this page has read. While a question is on its way, or a stop was asked for, Enter does what it always did. */
  const stands = (s) =>
    can &&
    Boolean(subOf(s)) &&
    !chats.get(s.id)?.stale &&
    lastTurn(s.id)?.status === 'answering' &&
    !s.sending &&
    !side.asking.stoppingNow(s)

  const redraw = () => side.now.shown && side.composer.drawComposer()
  const tell = (what) => {
    side.kit.live.textContent = t.queueSaid[what]
  }
  function say(s, what) {
    notes.set(s, what)
    side.kit.live.textContent = what === 'long' ? t.errors['too-long'].join(t.fullStop) : t[what]
    redraw()
  }
  function keep(s, id, asks, replaces) {
    const kept = chats.get(s.id)?.session
    const about =
      side.places.aboutOf(s) ?? (kept && { session: kept.sessionId, sessionAccount: kept.account })
    return ask('draft', {
      chat: s.id,
      next: true,
      queued: id,
      ...(replaces ? { replaces } : {}),
      ...about,
      question: asks.question,
      ...side.draft.wireOf(asks),
    })
  }
  const unkeep = (chat, id) => ask('draft', { chat, next: true, queued: id, question: '' })
  /** WHY: what an edited card left with sideby is given up for what stands in the box, or went from it, now. */
  function settled(s) {
    const card = edits.get(s)
    edits.delete(s)
    if (card) void unkeep(s.id, card.id)
  }
  /** WHY: out of sight by this page's own doing: asked, edited or removed. */
  function drop(s, card) {
    done.add(card.id)
    cards.delete(s)
    notes.delete(s)
    if (s.error?.quiet === card.id) s.error = null
  }

  /**
   * WHY: the one way a question comes to stand above the box: its user pressed Enter or the button for it. Its words
   * stay in the box until sideby says that it keeps them, so there is never a moment in which only this page has them.
   */
  function submit(s) {
    if (!stands(s) || pending.has(s)) return
    if (cards.has(s)) return say(s, 'queueOne')
    const asks = side.draft.inBox(s)
    if (asks.question.length > MAX_QUESTION) return say(s, 'long')
    // WHY: an id stands for the words it was given with, on every page. What an edited card left with sideby, and a
    // box that holds these words, go for the new question in one hold there: nothing is given up before.
    const wait = { id: newId(), asks, touched: false }
    pending.set(s, wait)
    notes.delete(s)
    redraw()
    keeper()?.give(s)
    void keep(s, wait.id, asks, edits.get(s)?.id)
      .catch(() => ({ ok: false }))
      .then((got) => kept(s, wait, got))
  }
  function kept(s, wait, got) {
    pending.delete(s)
    const ok = got.ok && got.kept === true
    if (slots.get(s.id) !== s) return void keeper()?.gave(s, ok)
    if (!ok) {
      keeper()?.gave(s, false)
      say(s, got.code === 'queue-full' ? 'queueFull' : 'queueUnkept')
      // WHY: the one that is kept already may be another page's; read, it is shown here too.
      if (got.code === 'queue-full') void side.sync.load(s.id)
      return
    }
    edits.delete(s)
    // WHY: the words go from the box only now, and only from a box that nothing was done to since they were given:
    // what is typed, taken out or put in meanwhile is its user's, also when it reads the same. It may then stand
    // twice, never nowhere.
    if (!wait.touched && side.draft.sameAsk(wait.asks, side.draft.inBox(s))) side.draft.take(s)
    keeper()?.gave(s, true)
    s.early = false
    notes.delete(s)
    cards.set(s, { id: wait.id, asks: wait.asks, going: false, refused: false })
    tell('kept')
    side.shell.draw()
    if (s === current()) side.composer.input.focus({ preventScroll: true })
    look(s)
  }

  /**
   * ADR-0171: the one place a kept question leaves from, and only its button calls it. The request names the id, and
   * sideby takes an id once.
   */
  async function send(s) {
    const card = cards.get(s)
    if (!card || card.going || busy(s)) return
    side.composer.input.focus({ preventScroll: true })
    Object.assign(card, { going: true, refused: false })
    const sent = side.asking.send(s.id, card.asks, null, card.id)
    redraw()
    await sent.catch(() => {})
    // WHY: whatever became of it is said at once (`sent`, `unsent`, `refused`); this is for a send that never began.
    if (cards.get(s) !== card || !card.going) return
    card.going = false
    redraw()
  }

  /** WHY: a turn says that it was asked from this very question: by another page, or by a request whose answer was lost. */
  function look(s) {
    const card = cards.get(s)
    if (!card || card.going || !chats.get(s.id)?.turns.some((x) => x.queued === card.id)) return
    drop(s, card)
    // WHY: what a page that did not know kept of it since goes too.
    void unkeep(s.id, card.id)
    side.shell.draw()
  }

  /** WHY: back into the box, which must be empty: the words there are the user's too. */
  function edit(s) {
    const card = cards.get(s)
    if (!card || card.going) return
    if (!side.draft.boxEmpty(s)) return say(s, 'queueEditBusy')
    const kept = keeper()
    // WHY: that the box was emptied may not have been said yet; said after, it would take these words along.
    kept?.leave(s)
    drop(s, card)
    Object.assign(s, side.draft.draftOf(card.asks))
    side.files.loadThumbs(s)
    // WHY: what sideby keeps of the card goes only for its answer to a save of this box that is asked for now: what
    // this page remembers of an earlier save says nothing, another page may have put its words there since. Without
    // that answer the words may stand twice, never nowhere.
    edits.set(s, card)
    side.shell.draw()
    side.composer.input.focus({ preventScroll: true })
    void kept?.now(s).then((ok) => ok && edits.get(s) === card && !pending.has(s) && settled(s))
  }
  async function remove(s) {
    const card = cards.get(s)
    if (!card || card.going) return
    // WHY: as the box is at this press: a moment later its question may be on its way, with the same file.
    const alone = side
      .all('item')
      .map((k) => [k, (card.asks[k.id] ?? []).filter((x) => !x.id || !s[k.id].some((y) => y.id === x.id))])
    drop(s, card)
    const gone = unkeep(s.id, card.id)
    side.shell.draw()
    side.composer.input.focus({ preventScroll: true })
    // WHY: sideby keeps a file as long as the question it keeps names it.
    await gone
    for (const [k, xs] of alone) for (const x of xs) k.dropped?.(s, x)
  }

  side.on('opened', (_sub, got) => {
    can = got.can?.next === true
  })
  side.on('loaded', (s, got) => {
    const { next } = got
    // WHY: the first side chats are read before `opened` says what this sideby can do; one that kept a question can.
    const mine = next?.queued && edits.get(s)?.id === next.queued
    // WHY: its user removed or sent it here, and sideby was not reached then: it would stay unseen and keep others out.
    if (next?.queued && done.has(next.queued) && !mine) void unkeep(s.id, next.queued)
    if (next?.queued && !done.has(next.queued) && !mine && !cards.has(s) && !pending.has(s)) {
      const asks = { question: next.question, ...side.draft.itemsOf(next) }
      cards.set(s, { id: next.queued, asks, going: false, refused: false })
    }
    // WHY: the read is still being taken in; the end it may bring is said first.
    queueMicrotask(() => look(s))
  })
  side.on('ended', (chat) => {
    const s = slots.get(chat.id)
    if (!s || !cards.has(s)) return
    if (s === current()) tell('ready')
    look(s)
    redraw()
  })
  side.on('sent', (s, _turn, quiet) => {
    const card = cards.get(s)
    // WHY: sideby took this very request, and what it kept of the question with it.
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
    redraw()
  })
  side.on('refused', (s, error) => {
    const card = cards.get(s)
    if (!card || error.quiet !== card.id) return
    Object.assign(card, { going: false, refused: true })
    tell('refused')
    redraw()
    // WHY: an answer that was lost, or one given to another page first, may mean that sideby has this very question:
    // the side chat is read, and `look` says so.
    if (['lost', 'asked-already'].includes(error.code)) void side.sync.load(s.id)
  })
  side.on('gone', (s, sub) => {
    const card = cards.get(s)
    pending.delete(s)
    edits.delete(s)
    if (!card) return
    cards.delete(s)
    notes.delete(s)
    // WHY: its words are still the user's: they go to a side chat of their own, never into a box that is in use.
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

  side.add('ask', {
    id: 'queued',
    of: (s, _typed, mine) => (mine?.quiet && cards.get(s)?.id === mine.quiet ? mine.quiet : undefined),
  })
  // WHY: what sideby keeps, or is asked to keep, names its files, whatever the box beside it does with the same ones.
  side.add('holder', {
    id: 'queue',
    asks: (s) => [cards, pending, edits].flatMap((x) => x.get(s)?.asks ?? []),
  })
  side.add('problem', { id: 'asked-already', cures: [] })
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
  /** WHY: a press on a button that is off yet takes nothing from the user: they type on where they were. */
  function early(s, why) {
    if (why) say(s, why)
    side.composer.input.focus({ preventScroll: true })
  }
  function draw(s) {
    const card = cards.get(s)
    const note = notes.get(s)
    const after = busy(s)
    const free = side.draft.boxEmpty(s)
    const about = card && [card.id, card.going, card.refused, after, free]
    const key = JSON.stringify([s.uid, about, note])
    if (node._key === key) return
    const moves = node._of === s
    Object.assign(node, { _key: key, _of: s })
    const rows = () => {
      const marks = card ? marksOf(card.asks) : []
      const idle = card?.going
      const act = (name, label, run, off, why = '') =>
        side.kit.textButton(label, () => (off ? early(s, why) : run(s)), {
          class: `c-act f-queue-${name}`,
          ...(off ? { 'aria-disabled': 'true', title: why && t[why] } : {}),
        })
      return [
        card &&
          el(
            'div',
            {
              class: 'f-queue-card',
              role: 'group',
              'aria-label': t.queueLabel,
              'data-ready': String(!idle && !after),
            },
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
              t[idle ? 'queueGoing' : card.refused ? 'queueRefused' : after ? 'queueWaits' : 'queueReady'],
            ),
            el(
              'div',
              { class: 'f-queue-acts' },
              // WHY: there from the start, so that nothing moves when the answer ends and it can be pressed.
              act('send', t.queueSend, send, idle || after),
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
