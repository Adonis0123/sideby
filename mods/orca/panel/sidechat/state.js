import { isDraft } from './rules.js'

const MAX_KEPT_SESSIONS = 40
const RAIL_PX = 840

export function createState(side) {
  const { kept, keep, badge, request } = side.host
  const chats = new Map()
  /** ADR-0150: by tab: a chat's id, or `new<n>` for a question not asked yet. */
  const slots = new Map()
  const subjects = new Map()
  const answerers = new Map()
  /** ADR-0156: by session: its Account decides who is proposed, its record whether it can be read whole. */
  const whosKey = (x) => `${x.account} ${x.sessionId}`
  const models = new Map()
  /** ADR-0150: a list or a chat asked for before it was removed must not bring it back. */
  const removed = new Set()
  const wait = new Set(kept().wait)
  /**
   * ADR-0161: by the service of the session asked about: what the user chose here and sideby has not confirmed yet. It is
   * shown at once, and holds for every tab.
   */
  const picks = new Map()
  /** ADR-0161: small pictures by file id, as `data:` addresses, the only ones Orca's frame shows. */
  const thumbs = new Map()

  const subject = () => subjects.get(side.now.at)
  const slotOf = (id) => {
    if (!slots.has(id))
      slots.set(id, {
        id,
        uid: `s${++side.now.seq}`,
        draft: '',
        ...side.draft.itemsOf(),
        stick: true,
        turns: new Map(),
      })
    return slots.get(id)
  }
  const current = () => (subject() ? slotOf(subject().on) : null)
  const lastTurn = (id) => chats.get(id)?.turns?.at(-1)
  const answering = (id) => {
    const chat = chats.get(id)
    return (chat?.stale ? chat.status : (lastTurn(id)?.status ?? chat?.status)) === 'answering'
  }
  /** ADR-0163: requests that were answered or withdrawn: a read that began before that must not bring one back. */
  const over = new Set()
  /** ADR-0163: what the answer of this chat waits for; of a chat that was never opened its events or its line in the list say it. */
  const asking = (id) => {
    if (!answering(id)) return null
    const chat = chats.get(id)
    const want = (!chat.stale && lastTurn(id)?.ask) || chat.asking
    return want && !over.has(want.id) ? want : null
  }
  const seen = (id) => side.now.shown && document.visibilityState !== 'hidden' && subject()?.on === id
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  const wide = () => side.shell.node.clientWidth >= RAIL_PX

  function remember() {
    const tabs = { ...kept().tabs }
    // WHY: the session on screen goes last, where a reopened panel looks for it.
    for (const [key, s] of [...subjects].sort(([a], [b]) => (a === side.now.at) - (b === side.now.at))) {
      delete tabs[key]
      // WHY: ADR-0150: ids only: a question kept here would outlive its removed chat.
      tabs[key] = { tabs: s.tabs.filter((id) => !isDraft(id)), on: isDraft(s.on) ? '' : s.on }
    }
    // WHY: ADR-0150: also of a session not opened yet, whose chat was found to be removed while it was read.
    for (const [key, s] of Object.entries(tabs))
      if (removed.has(s.on) || s.tabs.some((id) => removed.has(id)))
        tabs[key] = { tabs: s.tabs.filter((id) => !removed.has(id)), on: removed.has(s.on) ? '' : s.on }
    keep({
      tabs: Object.fromEntries(Object.entries(tabs).slice(-MAX_KEPT_SESSIONS)),
      wait: [...wait],
      more: kept().more,
    })
  }
  const saved = (name) => kept().more?.[name]
  /** WHY: small choices of a feature, never the words of a question: those would outlive a removed chat. */
  const save = (name, value) => keep({ ...kept(), more: { ...kept().more, [name]: value } })
  function tellBadge() {
    const busy = [...chats.keys()].some(answering)
    const waits = [...chats.keys()].some(asking)
    const fresh = waits || [...wait].some((id) => chats.has(id) && !answering(id))
    // WHY: while the view is open its own tabs and session names carry the marks.
    badge(side.now.shown ? {} : { busy, waits, fresh })
    if (side.now.shown) {
      side.tabs.drawBar()
      if (wide()) side.sessions.drawRail()
    }
  }
  function look(id) {
    if (!wait.has(id) || answering(id) || !seen(id)) return
    wait.delete(id)
    remember()
    tellBadge()
  }

  const ask = async (method, params, timeoutMs) => {
    const got = await request(`sidechat.${method}`, params, timeoutMs).catch(() => null)
    return got ?? { ok: false, code: 'lost', error: '' }
  }
  /** ADR-0129: reads begun before it is known which session opens, by name; whoever needs one takes it, once. */
  const ahead = new Map()
  const taken = (name) => {
    const got = ahead.get(name)
    ahead.delete(name)
    return got
  }
  return {
    ahead,
    taken,
    calm,
    subject,
    wait,
    chats,
    answering,
    asking,
    over,
    slotOf,
    wide,
    current,
    look,
    ask,
    lastTurn,
    answerers,
    whosKey,
    thumbs,
    slots,
    subjects,
    picks,
    removed,
    remember,
    tellBadge,
    models,
    seen,
    saved,
    save,
  }
}
