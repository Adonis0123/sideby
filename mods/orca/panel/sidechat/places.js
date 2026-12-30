import { FIX, isDraft, keyOf } from './rules.js'

const FRONT_QUIET_MS = 1_500

export function createPlaces(side) {
  const { kept } = side.host
  const {
    subject,
    remember,
    chats,
    slotOf,
    slots,
    removed,
    wait,
    subjects,
    tellBadge,
    ask,
    answering,
    current,
    ahead,
    taken,
  } = side.state

  function pick(id) {
    const sub = subject()
    if (!sub) return
    sub.on = id
    side.now.goes++
    remember()
    side.shell.draw()
    side.composer.input.focus({ preventScroll: true })
    readIfOld(id)
  }
  /** ADR-0150: whatever brought this chat to the front, it shows what is saved now. */
  function readIfOld(id) {
    const chat = isDraft(id) ? null : chats.get(id)
    if (chat && (!chat.turns || chat.stale)) void side.sync.load(id)
  }
  /** ADR-0165: how a request names the session a side chat is about; nothing while that session is not open here. */
  function aboutOf(s) {
    const sub = [...subjects.values()].find((x) => x.tabs.includes(s.id))
    return sub && { session: sub.session.sessionId, sessionAccount: sub.session.account }
  }
  /** WHY: a side chat not asked yet and with nothing in it, a new tab when none is free; it is not brought to the front. */
  function freeTab(sub, but = []) {
    let id = sub.tabs.find(
      (x) =>
        isDraft(x) &&
        !but.includes(slotOf(x)) &&
        !slotOf(x).sending &&
        side.draft.untouched(slotOf(x)) &&
        !slotOf(x).after &&
        !slotOf(x).choosing?.size &&
        !slotOf(x).error,
    )
    if (!id) {
      id = `new${++side.now.seq}`
      sub.tabs.push(id)
    }
    return slotOf(id)
  }
  /** WHY: `after`: the failed turn that says who answers where this question comes from: the new tab asks nobody else unseen. */
  function fresh(asks = { question: '' }, now = false, from = null) {
    const sub = subject()
    if (!sub) return
    const s = freeTab(sub)
    const { id } = s
    Object.assign(s, side.draft.draftOf(asks))
    if (from) side.answerer.heir(from, s)
    pick(id)
    if (now) void side.asking.send(id, asks)
  }
  function close(id) {
    const sub = subject()
    const i = sub.tabs.indexOf(id)
    sub.tabs.splice(i, 1)
    const s = slots.get(id)
    if (s?.sending && !s.sending.asked) side.asking.unsend(s)
    if (isDraft(id)) {
      for (const k of side.all('item')) for (const x of s?.[k.id] ?? []) k.dropped?.(s, x)
      slots.delete(id)
      if (s) side.tell('closed', s)
    }
    if (!sub.tabs.length) sub.tabs.push(`new${++side.now.seq}`)
    if (sub.on === id) pick(sub.tabs[Math.min(i, sub.tabs.length - 1)])
    else {
      remember()
      side.tabs.drawStrip()
    }
  }
  /** ADR-0165: `here`: the user removed it in this panel, so its words, still in sight, are not kept anew until they change. */
  function gone(id, here = false) {
    const was = slots.get(id)
    const { draft = '', sending } = was ?? {}
    // WHY: what was typed for the removed chat is still the user's, quotes alone too, and belongs in no other chat's box.
    const box = side.draft.joined(
      { draft, ...side.draft.itemsOf(was) },
      sending && (sending.typed ?? side.draft.draftOf(sending)),
    )
    const left = box.draft.trim() || side.draft.hasItems(box) ? box : null
    const after = was && side.answerer.lockOf(was)
    removed.add(id)
    side.sync.places.delete(id)
    chats.delete(id)
    slots.delete(id)
    wait.delete(id)
    for (const sub of subjects.values()) {
      if (!sub.tabs.includes(id)) continue
      sub.tabs = sub.tabs.filter((x) => x !== id)
      if (left || !sub.tabs.length) sub.tabs.push(`new${++side.now.seq}`)
      if (left) {
        const to = slotOf(sub.tabs.at(-1))
        Object.assign(to, left, { shooting: was?.shooting })
        if (here) side.draft.known(to)
        if (was) {
          was.movedTo = to
          side.answerer.heir(was, to, after)
        }
      }
      if (sub.on !== id) continue
      sub.on = sub.tabs.at(-1)
      if (sub === subject()) readIfOld(sub.on)
    }
    remember()
    tellBadge()
  }
  const chatsOf = (key) =>
    [...chats.values()]
      .filter((c) => keyOf(c.session) === key)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  let turnTo = 0
  let looks = 0
  let heard = 0
  /**
   * ADR-0129: what a Refresh owes, the offer or the follow, also when nobody is in front, is done by the newest answer
   * about the front: by each one while the Refresh `waits` for its own, and by the next one when that came too late
   * and `left` it open. Whatever opens a session ends it.
   */
  let owed = ''
  const nextTurn = () => {
    owed = ''
    return ++turnTo
  }
  /** WHY: `still` is given when the view follows the front by itself; it then gives way to typing and takes no focus. */
  async function openSubject(session, still, focus = !still) {
    const key = keyOf(session)
    const mine = nextTurn()
    const here = key === side.now.at
    side.now.offer = null
    // WHY: a refresh comes back to the same session, with a list or a field the user may be using.
    if (!here || side.now.open?.kind === 'subjects') side.menus.closePop()
    if (!subjects.has(key)) {
      // WHY: the accounts take 160 ms more and only fill a line that is already there.
      void side.answerer.readAnswerers(session)
      const got = await (taken(`list ${key}`) ?? ask('list', session))
      if (mine !== turnTo) return
      if (still?.() === false) return offered(session)
      if (!got.ok) {
        side.now.trouble = FIX[got.code] ? got.code : 'lost'
        pendingSession = session
        side.now.looking = false
        side.shell.draw()
        return
      }
      side.sync.takeList(got.chats)
      const all = chatsOf(key)
      const was = kept().tabs[key]
      const lost = (was?.tabs ?? []).filter((id) => !chats.has(id))
      for (const id of lost) if (!removed.has(id)) chats.set(id, { id, session, title: '', updatedAt: '' })
      await Promise.all(lost.map(side.sync.load))
      const open = was
        ? was.tabs
        : all
            .filter((c, i) => !i || c.status === 'answering')
            .map((c) => c.id)
            .reverse()
      const there = () => open.filter((id) => chats.has(id))
      const front = () => (there().includes(was?.on) ? was.on : there().at(-1))
      // WHY: ADR-0150: a chat can be removed between the list and its own read; the next one is then read in its place.
      for (let id = front(), last; id && id !== last; last = id, id = front()) await side.sync.load(id)
      if (mine !== turnTo) return
      if (still?.() === false) return offered(session)
      const tabs = there()
      if (!tabs.length) tabs.push(`new${++side.now.seq}`)
      if (!subjects.has(key)) {
        const sub = { session, tabs, on: front() ?? tabs[0] }
        subjects.set(key, sub)
        side.tell('opened', sub, got, was)
        for (const id of sub.tabs) if (isDraft(id)) side.draft.known(slotOf(id))
      }
    } else {
      subjects.get(key).session = session
      void side.answerer.readAnswerers(session)
      void refresh(key)
    }
    side.now.trouble = null
    pendingSession = null
    side.now.looking = false
    // WHY: a menu the user opened while this session was read is one of the session before.
    if (!here) side.menus.dropPop()
    side.now.at = key
    remember()
    side.shell.draw()
    if (here && side.shell.node.contains(document.activeElement)) return
    if (focus || document.hasFocus()) side.composer.takeFocus()
  }
  /** ADR-0150: the user began something here while the other session was read: it is offered, not opened. */
  function offered(session) {
    side.now.offer = session
    side.now.trouble = null
    side.now.looking = false
    side.shell.draw()
  }
  async function refresh(key = side.now.at) {
    const sub = subjects.get(key)
    if (!sub) return
    const got = await ask('list', sub.session)
    if (!got.ok) {
      if (FIX[got.code] && key === side.now.at && !side.sync.writing()) {
        side.now.trouble = got.code
        side.shell.draw()
      }
      return
    }
    const there = new Set(got.chats.map((c) => c.id))
    side.sync.takeList(got.chats)
    // WHY: the list leaves out a chat sideby cannot read right now, so only a look at the chat itself says it is gone.
    await Promise.all(chatsOf(key).flatMap((c) => (there.has(c.id) ? [] : [side.sync.load(c.id)])))
    if (answering(sub.on)) await side.sync.load(sub.on)
    else if (key === side.now.at) readIfOld(sub.on)
    tellBadge()
    side.shell.draw()
  }

  let pendingSession = null
  async function again() {
    side.now.trouble = null
    side.now.looking = true
    side.shell.draw()
    const mine = turnTo
    const asLeft = side.draft.leftAs(current())
    // WHY: ADR-0150: the box is there again while this is read, so what is typed meanwhile keeps the view here.
    const still = side.now.at ? () => asLeft(current()) && !current()?.sending : undefined
    await ask('list', { again: true })
    if (mine !== turnTo) return
    const session = pendingSession
    pendingSession = null
    return session ? openSubject(session, still, true) : start()
  }

  /** ADR-0150: sessions with side chats that no row of the panel stands for now, so they are found from either list. */
  const ended = () =>
    side.host.sessionsRead()
      ? [...new Map([...chats.values()].map((c) => [keyOf(c.session), c.session])).values()].filter(
          (s) => !side.tabs.rowOf(s),
        )
      : []

  /** ADR-0150: nothing asked, typed or opened: only then may the view follow the AI in front in Orca by itself. */
  const idle = () => {
    const s = current()
    if (!s) return true
    return isDraft(s.id) && side.draft.untouched(s) && !s.sending && !side.now.open
  }
  /**
   * ADR-0129: Orca can answer an older look at what is in front after a later one; only the `newest` says where the
   * user is. `owes`: it also does what a Refresh owes.
   */
  async function inFront(params = {}) {
    const mine = ++looks
    const got = await ask('front', params)
    heard = Math.max(heard, mine)
    const newest = mine === looks
    const owes = newest && Boolean(owed)
    if (newest && owed === 'left') owed = ''
    return { ...got, newest, owes }
  }
  /** ADR-0150: the tab was opened or refreshed: the AI in front in Orca is what the user means, unless they are reading here. */
  async function start() {
    const mine = nextTurn()
    const [last, was] = (!side.now.at && Object.entries(kept().tabs).at(-1)) || []
    if (last) readAhead(last, was)
    if (side.now.at) owed = 'waits'
    let passing = false
    try {
      const { session, again, newest } = await inFront(last ? { soon: true } : {})
      if (mine !== turnTo) return
      owed = newest || heard === looks ? '' : 'left'
      // WHY: what was read for another session, or for want of one, is not needed any more.
      if (session && keyOf(session) !== last) ahead.clear()
      passing = await open(session, last, again, newest)
    } finally {
      ahead.clear()
    }
    if (passing) await lookAgain()
  }
  /**
   * ADR-0129: what the last session's side chat needs, read while Orca is asked what is in front. Nothing of it is drawn,
   * restored or saved here: each read waits for the one who would have asked for it, and is dropped when nobody does.
   */
  function readAhead(key, { tabs, on }) {
    const cut = key.lastIndexOf(' ')
    if (cut < 1) return
    const [account, sessionId] = [key.slice(0, cut), key.slice(cut + 1)]
    ahead.set('list', ask('list', {}))
    ahead.set(`list ${key}`, ask('list', { account, sessionId }))
    const chat = tabs.includes(on) ? on : tabs.at(-1)
    if (chat) ahead.set(`show ${chat}`, ask('show', { chat }))
  }
  /** ADR-0129: the tab in front had an AI nobody knew, as last time. If it is known by now, what is on screen stays. */
  async function lookAgain() {
    const mine = turnTo
    const { session, newest } = await inFront()
    if (mine !== turnTo || !newest || !session || keyOf(session) === side.now.at) return
    side.now.offer = session
    if (side.now.shown) side.tabs.drawOffer()
  }
  /**
   * ADR-0129: true when the last session was opened although the one in front may still turn up (`again`). An answer
   * that is not the `newest` still ends the wait and reads the lists again; it offers and follows nothing.
   */
  async function open(session, last, again, newest) {
    if (newest && session && keyOf(session) === side.now.at) return openSubject(session)
    if (newest && session && idle()) return openSubject(session, idle, true)
    if (side.now.at) {
      if (newest) side.now.offer = session ?? null
      side.now.trouble = null
      side.now.looking = false
      void side.answerer.readAnswerers(subject().session)
      void refresh()
      side.shell.draw()
      side.composer.takeFocus()
      return
    }
    const mine = turnTo
    const got = await side.sync.readEnded()
    if (mine !== turnTo) return
    // WHY: a panel that was closed opens where it was left.
    const before = got.chats?.find((c) => keyOf(c.session) === last)?.session
    if (before) {
      const opening = openSubject(before)
      const now = turnTo
      await opening
      // WHY: an opening that another one overtook begins no look of its own.
      return again && now === turnTo
    }
    if (again) {
      const late = await inFront()
      if (mine !== turnTo) return
      if (late.newest && late.session) return openSubject(late.session)
    }
    side.now.looking = false
    if (!got.ok) side.now.trouble = FIX[got.code] ? got.code : 'lost'
    side.shell.draw()
  }

  let lookedAt = 0
  /** WHY: Orca says nothing when another tab comes to the front, so it is asked when the user comes to this panel. */
  async function comes() {
    if (!side.now.shown || !side.now.at || Date.now() - lookedAt < FRONT_QUIET_MS) return
    lookedAt = Date.now()
    const mine = turnTo
    const { session, newest, owes } = await inFront()
    lookedAt = Date.now()
    if (!side.now.shown || mine !== turnTo || !newest || (!session && !owes)) return
    if (!session || keyOf(session) === side.now.at) side.now.offer = null
    else if (idle()) return openSubject(session, idle, owes)
    else side.now.offer = session
    side.tabs.drawOffer()
  }

  /** ADR-0150: a row of the panel's lists, or the conversation being read: its side chats, whatever is in front in Orca. */
  async function askAbout(row) {
    const mine = nextTurn()
    const { session } = row.seenRef
      ? await ask('session', { ref: row.seenRef, sessionId: row.sessionId })
      : {}
    if (mine !== turnTo) return
    if (session) return openSubject(session)
    const { account, sessionId, family, title } = row
    return openSubject({ account, sessionId, family, title, accountLabel: row.accountLabel || account })
  }
  function wire() {
    side.shell.node.addEventListener('pointerenter', () => void comes())
    window.addEventListener('focus', () => void comes())
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') return clearTimeout(side.now.timer)
      if (side.now.shown) void refresh()
    })
  }
  return {
    openSubject,
    pick,
    close,
    fresh,
    freeTab,
    aboutOf,
    again,
    ended,
    gone,
    askAbout,
    chatsOf,
    refresh,
    start,
    wire,
  }
}
