import { fill, isDraft } from '../../rules.js'
import { ASKED, dueIn, EMPTY, LOST, tooLong, wantOf } from './when.js'

/** ADR-0165: what is typed and not sent is kept by sideby in its state folder, and nowhere else: never with Orca's settings. */
export default function drafts(side) {
  const { el, text: t } = side.host
  const { ask, chats, current, removed, slots } = side.state
  /**
   * ADR-0165: by draft id, which for a side chat that was asked is its own. `sent`: the `wantOf` sideby was last asked to
   * keep, null when nobody knows what it has; `first`: the time of the first change after that; `s`: whose box it is
   * while its side chat was not asked yet. ADR-0171: `back`: words of a kept question that Edit put into the box, until
   * its user changes them: sideby writes them only where no other words are, `is` says how far that is (`new` to be asked,
   * `asked`, `stays` other words are there), and until sideby has them, what it has is not this box's to take away.
   * `given`: what the box held when it was given to be kept above it, while sideby has not answered.
   */
  const records = new Map()
  const ids = new WeakMap()
  /** WHY: a chat is read again and again; only the first read may fill the box, or words the user took out come back. */
  const read = new WeakSet()
  // ADR-0165: a sideby from before drafts says so in its first list; nothing is then asked of it, and nothing said.
  let off = true

  const newId = () =>
    [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('')
  const idOf = (s) => (isDraft(s.id) ? ids.get(s) : s.id)
  function recordOf(s) {
    const own = isDraft(s.id)
    if (own && !ids.has(s)) ids.set(s, newId())
    const id = idOf(s)
    if (!records.has(id))
      records.set(id, {
        id,
        s: own ? s : null,
        sent: '',
        first: 0,
        timer: null,
        lost: null,
        long: false,
        back: null,
        given: null,
      })
    return records.get(id)
  }
  /** WHY: a draft is nobody's once its side chat was closed or, asked now, has a draft under its own id: its box is empty. */
  function holderOf(d) {
    const s = d.s ?? slots.get(d.id)
    return s && slots.get(s.id) === s && idOf(s) === d.id ? s : null
  }
  function bodyOf(s) {
    const asks = side.draft.inBox(s)
    // WHY: a file on its way has no id yet; the box is told again once it has.
    return {
      question: asks.question,
      ...side.draft.wireOf({ ...asks, files: asks.files.filter((x) => x.id) }),
    }
  }
  function holds(d) {
    const s = holderOf(d)
    if (!s) return { s, body: EMPTY, want: '' }
    const body = bodyOf(s)
    return { s, body, want: wantOf(body, { asked: s.sending?.typed && d.sent !== '', lost: d.lost }) }
  }

  function later(d) {
    d.first ||= Date.now()
    clearTimeout(d.timer)
    d.timer = setTimeout(() => void put(d), dueIn(Date.now(), d.first))
  }
  /** WHY: `now`: the user leaves, so what is in the box is kept whatever is still on its way. True when sideby said it is. */
  async function put(d, now = false) {
    clearTimeout(d.timer)
    d.first = 0
    // WHY: a removed side chat took its draft along.
    if (off || removed.has(d.id)) return
    const { s, body, want } = holds(d)
    d.long = tooLong(body)
    if (s && s === current()) draw(s)
    if (d.back && d.back.want !== want) {
      // WHY: whether sideby wrote them is not known yet; the box is looked at again when it has answered.
      if (d.back.is === 'asked' && want === '') return
      d.back = null
    }
    if (want === d.sent || d.long || d.given === want || (d.back && d.back.is !== 'new')) return
    // WHY: until it is taken, a question can come back, and its draft is the only copy that outlives the panel.
    if (s?.sending?.typed && !now) return later(d)
    const some = ![ASKED, LOST, ''].includes(want)
    const about = some && aboutOf(s)
    if (some && !about) return
    d.sent = want
    const { back } = d
    if (back) back.is = 'asked'
    const got = await ask('draft', {
      ...(d.s ? { id: d.id } : { chat: d.id }),
      ...about,
      ...(some ? body : EMPTY),
      ...(back ? { yields: true } : {}),
    })
    // WHY: `sent` is what sideby was asked to keep; only its answer says that it does.
    const yes = got.ok && (got.kept || !some)
    if (back) {
      back.is = got.ok ? 'stays' : 'new'
      // WHY: a box whose words sideby did not write has nothing there: emptied or sent, it takes nothing away.
      if (d.back === back && yes) d.back = null
      else if (d.back === back) d.sent = ''
      // WHY: a failed one is not tried again until something changes, or its user leaves.
      if (holds(d).want !== want) later(d)
    }
    if (got.ok) return yes
    if (got.code === 'old') off = true
    // WHY: nobody asked for a save, so a failed one is not told; the next change, tab or leaving tries again.
    if (d.sent === want) d.sent = null
    d.long = got.code === 'draft-too-long'
    if (s && s === current()) draw(s)
  }
  function aboutOf(s) {
    const kept = chats.get(s.id)?.session
    return side.places.aboutOf(s) ?? (kept && { session: kept.sessionId, sessionAccount: kept.account })
  }
  const flush = () => {
    for (const d of records.values()) void put(d, true)
  }
  /**
   * ADR-0171: for words that move between the box and the card above it. `leave`: the box is empty, and is about to be
   * filled again. `now`: words of a card stand in it: true once sideby has answered that it keeps them. `give`: what it
   * holds is about to be given to be kept above it; sideby has the box as it is by then, and gives up a box with these
   * words in the hold that takes them. `gave`: whether sideby took them.
   */
  side.add('keeper', {
    id: 'drafts',
    leave: (s) => void put(recordOf(s), true),
    async now(s) {
      const d = recordOf(s)
      const { want } = holds(d)
      Object.assign(d, { back: { want, is: 'new' }, sent: '' })
      return (await put(d, true)) === true && d.sent === want && holds(d).want === want
    },
    give(s) {
      const d = recordOf(s)
      // WHY: said before the question is, so the words are kept also when sideby refuses that and the panel is gone.
      void put(d, true)
      d.given = holds(d).want
    },
    gave(s, ok) {
      const d = recordOf(s)
      // WHY: what sideby had of these very words went with them, also when that was a save still on its way. When that save
      // failed (null), nobody knows whose words are there: a box that is empty now takes none of them away.
      if (ok && (d.sent === d.given || d.sent === null)) Object.assign(d, { sent: '', back: null })
      d.given = null
      later(d)
    },
  })

  function restore(draft, slot) {
    const box = side.draft.draftOf(draft)
    // WHY: with nothing left but files that are gone the user is still told which, until they close or use that box.
    if (!box.draft && !side.draft.hasItems(box) && !draft.lost?.length) return null
    const s = slot()
    Object.assign(s, box)
    if (isDraft(s.id)) ids.set(s, draft.id)
    const d = recordOf(s)
    d.lost = draft.lost?.length ? draft.lost : null
    d.sent = holds(d).want
    side.files.loadThumbs(s)
    return s
  }
  side.on('opened', (sub, got, was) => {
    off = !Array.isArray(got.drafts)
    const back = []
    // WHY: the list has the last changed first; its tab goes to the end, where the user made it.
    for (const draft of (got.drafts ?? []).toReversed()) {
      const s = restore(draft, () => side.places.freeTab(sub, back))
      if (s) back.push(s)
    }
    if (back.length && (was?.on === '' || isDraft(sub.on))) sub.on = back.at(-1).id
  })
  side.on('loaded', (s, got) => {
    if (read.has(s)) return
    read.add(s)
    if (!got.draft) return
    if (side.draft.untouched(s) && !s.sending && restore(got.draft, () => s)) return
    // WHY: what the user is typing wins; what sideby has is then replaced by it, or goes when they empty the box.
    const d = recordOf(s)
    if (d.sent === '') d.sent = null
  })

  side.on('boxed', (s) => {
    if (off) return
    const d = recordOf(s)
    if (side.draft.boxEmpty(s)) Object.assign(d, { lost: null, long: false })
    later(d)
  })
  side.on('closed', (s) => {
    const d = records.get(ids.get(s))
    if (d) void put(d)
  })
  side.add('ask', {
    id: 'draft',
    of(s, typed) {
      if (off || !typed) return undefined
      const d = recordOf(s)
      if (d.back) Object.assign(d, { back: null, sent: '' })
      if (d.sent === '') return undefined
      // WHY: a question that comes back may find its draft gone, with a chat removed meanwhile; it is then saved anew.
      d.sent = ASKED
      return d.id
    },
  })
  side.on('sent', (s) => {
    read.add(s)
    if (off) return
    // WHY: the question took the draft it named along; any other, and what was typed since, goes by the boxes as they are.
    for (const d of [records.get(ids.get(s)), recordOf(s)]) {
      if (!d) continue
      if (d.sent === ASKED) d.sent = ''
      void put(d)
    }
  })
  side.on('tab', flush)
  side.on('hidden', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
  window.addEventListener('pagehide', flush)
  // WHY: a panel closed from Orca's side goes without `pagehide` (Orca 1.4.323); the click that closes it takes the focus first.
  window.addEventListener('blur', flush)

  const node = el('div', { class: 'f-drafts-says' })
  function draw(s) {
    const d = records.get(idOf(s))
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
