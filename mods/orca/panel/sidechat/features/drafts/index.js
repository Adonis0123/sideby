import { fill, isDraft } from '../../rules.js'
import { dueIn, EMPTY, nextStep } from './when.js'

/** ADR-0163: what is typed and not sent is kept by sideby in its state folder, and nowhere else: never with Orca's settings. */
export default function drafts(side) {
  const { el, text: t } = side.host
  const { ask, chats, current } = side.state
  /** ADR-0163: by side chat: `id` its draft, `stored` as `nextStep` takes it, `first` the time of the first change not saved. */
  const records = new WeakMap()
  const due = new Map() // records with a change that sideby has not got yet, each with its side chat
  /** WHY: a chat is read again and again; only the first read may fill the box, or words the user took out come back. */
  const read = new WeakSet()
  // ADR-0163: a sideby from before drafts says so in its first list; nothing is then asked of it, and nothing said.
  let off = true

  const newId = () =>
    [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('')
  function recordOf(s, more) {
    if (more || !records.has(s)) {
      const chat = !isDraft(s.id)
      records.set(s, { id: chat ? s.id : newId(), chat, stored: '', first: 0, timer: null, ...more })
    }
    return records.get(s)
  }
  function bodyOf(s) {
    const asks = side.draft.inBox(s)
    // WHY: a file on its way has no id yet; the box is told again once it has.
    return {
      question: asks.question,
      ...side.draft.wireOf({ ...asks, files: asks.files.filter((x) => x.id) }),
    }
  }
  const hasSome = (d) => Boolean(d.busy) || d.stored !== ''

  function settle(d) {
    clearTimeout(d.timer)
    d.timer = null
    d.first = 0
    due.delete(d)
  }
  function later(s, d) {
    due.set(d, s)
    d.first ||= Date.now()
    clearTimeout(d.timer)
    d.timer = setTimeout(() => void put(s, d), dueIn(Date.now(), d.first))
  }
  /** WHY: `last`: the page goes away, so nothing can be waited for. */
  async function put(s, d, last = false) {
    settle(d)
    if (off || (!d.gone && side.draft.homeOf(s) !== s)) return
    if (d.busy && !last) {
      d.again = true
      due.set(d, s)
      return
    }
    const body = d.gone ? EMPTY : bodyOf(s)
    const step = nextStep({ body, stored: d.stored, sending: !d.gone && Boolean(s.sending) && d.typed })
    d.long = step === 'long'
    if (current() === s) draw(s)
    if (step === 'none' || step === 'long') return
    // WHY: until the question is taken its draft must stay as it is; what is typed meanwhile gets one of its own at the end.
    if (step === 'wait' && !last) return later(s, d)
    const id = step === 'wait' ? newId() : d.id
    const { session, sessionAccount } = aboutOf(s)
    if (step !== 'clear' && !session) return
    d.busy = (d.busy ?? 0) + 1
    const got = await ask('draft', {
      ...(d.chat && step !== 'wait' ? { chat: id } : { id }),
      ...(step === 'clear' ? {} : { session, sessionAccount }),
      ...body,
    })
    d.busy--
    if (got.ok) d.stored = step === 'clear' ? '' : JSON.stringify(body)
    else {
      d.stored = null
      if (got.code === 'old') off = true
      else if (got.code === 'draft-too-long') d.long = true
      // WHY: nobody asked for a save, so a failed one is not told; the next change, tab or leaving tries again.
      else if (['lost', 'unreadable'].includes(got.code) && records.get(s) === d) due.set(d, s)
      if (current() === s) draw(s)
    }
    if (!d.again) return
    d.again = false
    if (d.gone || records.get(s) === d) void put(s, d)
  }
  function aboutOf(s) {
    const about = side.places.aboutOf(s)
    const kept = chats.get(s.id)?.session
    return about ?? (kept ? { session: kept.sessionId, sessionAccount: kept.account } : {})
  }
  const flush = (last) => {
    for (const [d, s] of [...due]) void put(s, d, last)
  }
  function clear(s, d) {
    settle(d)
    if (!hasSome(d)) return
    d.gone = true
    void put(s, d)
  }

  /** WHY: a draft can have held only files that are gone; then there is nothing to come back with. */
  function restore(draft, slot) {
    const box = side.draft.draftOf(draft)
    if (!box.draft && !side.draft.hasItems(box)) return null
    const s = slot()
    Object.assign(s, box)
    recordOf(s, { id: draft.id, stored: JSON.stringify(bodyOf(s)), lost: draft.lost })
    side.files.loadThumbs(s)
    return s
  }
  side.on('opened', (sub, got, was) => {
    off = !Array.isArray(got.drafts)
    let last = null
    // WHY: the list has the last changed first; its tab goes to the end, where the user made it.
    for (const draft of (got.drafts ?? []).toReversed())
      last = restore(draft, () => side.places.freeTab(sub)) ?? last
    if (last && (was?.on === '' || isDraft(sub.on))) sub.on = last.id
  })
  side.on('loaded', (s, got) => {
    if (read.has(s)) return
    read.add(s)
    if (!got.draft || s.sending) return
    // WHY: what the user is typing wins; what sideby has is then replaced by it, or goes when they empty the box.
    if (!side.draft.untouched(s) || !restore(got.draft, () => s)) recordOf(s).stored = null
  })

  side.on('boxed', (s) => {
    if (off) return
    const d = recordOf(s)
    if (side.draft.boxEmpty(s)) Object.assign(d, { lost: null, long: false })
    later(s, d)
  })
  side.on('closed', (s) => {
    if (records.has(s)) clear(s, records.get(s))
  })
  side.add('ask', {
    id: 'draft',
    of(s, typed) {
      if (off) return undefined
      const d = recordOf(s)
      d.typed = typed
      if (!typed) return undefined
      settle(d)
      if (!hasSome(d)) return undefined
      // WHY: a question that comes back may find its draft gone, with a chat removed meanwhile; it is then saved anew.
      d.stored = null
      return d.id
    },
  })
  side.on('sent', (s) => {
    read.add(s)
    const d = records.get(s)
    if (!d || (d.chat && !d.typed)) return
    // WHY: an example or an older question was asked: the words beside it belong to the chat now, no more to a new one.
    if (!d.typed) clear(s, d)
    settle(d)
    records.delete(s)
    if (!side.draft.boxEmpty(s)) later(s, recordOf(s, { stored: null }))
  })
  side.on('tab', () => flush())
  side.on('hidden', () => flush())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
  window.addEventListener('pagehide', () => flush(true))
  // WHY: a panel closed from Orca's side goes without `pagehide` (Orca 1.4.323); the click that closes it takes the focus first.
  window.addEventListener('blur', () => flush())

  const node = el('div', { class: 'f-drafts-says' })
  function draw(s) {
    const d = records.get(s)
    const [title, line] = t.errors['draft-too-long']
    side.kit.fillBox(node, s, [Boolean(d?.long), d?.lost ?? []], () => [
      d?.long && el('p', { class: 'c-note warn', role: 'status' }, `${title}${t.fullStop}${line}`),
      d?.lost?.length &&
        el(
          'p',
          { class: 'c-note', role: 'status' },
          fill(t.draftLost, { names: d.lost.map((x) => x.split('/').at(-1)).join(t.draftAnd) }),
        ),
    ])
  }
  side.add('tray', { id: 'drafts', order: 40, node, draw })
}
