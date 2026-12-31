import { fill, isDraft } from '../../rules.js'
import { ASKED, dueIn, EMPTY, LOST, tooLong, wantOf } from './when.js'

/** ADR-0165: what is typed and not sent is kept by sideby in its state folder, and nowhere else: never with Orca's settings. */
export default function drafts(side) {
  const { el, text: t } = side.host
  const { ask, chats, current, removed, slots } = side.state
  /**
   * ADR-0165: by draft id, which for a side chat that was asked is its own. `sent`: the `wantOf` sideby was last asked to
   * keep, null when nobody knows what it has; `first`: the time of the first change after that; `s`: whose box it is
   * while its side chat was not asked yet.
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
      records.set(id, { id, s: own ? s : null, sent: '', first: 0, timer: null, lost: null, long: false })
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
  /** WHY: `now`: the user leaves, so what is in the box is kept whatever is still on its way. */
  async function put(d, now = false, yields = false) {
    clearTimeout(d.timer)
    d.first = 0
    // WHY: a removed side chat took its draft along.
    if (off || removed.has(d.id)) return
    const { s, body, want } = holds(d)
    d.long = tooLong(body)
    if (s && s === current()) draw(s)
    if (want === d.sent || d.long) return
    // WHY: until it is taken, a question can come back, and its draft is the only copy that outlives the panel.
    if (s?.sending?.typed && !now) return later(d)
    const some = ![ASKED, LOST, ''].includes(want)
    const about = some && aboutOf(s)
    if (some && !about) return
    d.sent = want
    const got = await ask('draft', {
      ...(d.s ? { id: d.id } : { chat: d.id }),
      ...about,
      ...(some ? body : EMPTY),
      ...(yields ? { yields } : {}),
    })
    // WHY: `sent` is what sideby was asked to keep; only its answer says that it does.
    // ADR-0171: `kept: false`: other words are there, of another page; they stay until this box is changed by its user.
    if (got.ok) return got.kept || !some ? want : undefined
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
   * ADR-0171: sideby is asked, now, to keep what this box holds, and has answered that it does. What it was asked
   * before says nothing here: another page may have put its own words there since.
   */
  side.add('keeper', {
    id: 'drafts',
    async now(s) {
      if (off) return false
      const d = recordOf(s)
      d.sent = null
      const kept = await put(d, true, true)
      return kept !== undefined && kept === d.sent && kept === holds(d).want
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
