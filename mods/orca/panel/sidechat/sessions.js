import { isRowOf, keyOf } from './rules.js'

export function createSessions(side) {
  const { el, text: t, sessions, sessionsRead, familyBadge, morph, openHistory } = side.host
  const { chats, answering, asking, wait, subject, wide, calm } = side.state
  const rail = el('nav', { class: 'c-rail', 'aria-label': t.chooseSession })

  const running = () =>
    sessions()
      .filter((s) => !s.sessionId.startsWith('sleeping:'))
      .toSorted((a, b) => (b.status === 'busy') - (a.status === 'busy'))
  const about = (row) =>
    [...chats.values()].flatMap((c) => (isRowOf(row, c.session) || row === c.session ? [c.id] : []))
  const mark = (session, busy) => {
    if (about(session).some(asking))
      return el('span', { class: 'c-needs', role: 'img', 'aria-label': t.needsYou, title: t.needsYou })
    if (about(session).some(answering))
      return el('span', { class: 'c-spin', role: 'img', 'aria-label': t.answering })
    return busy && el('span', { class: 'status-dot working', role: 'img', 'aria-label': t.working })
  }
  const news = (session) => about(session).some((id) => asking(id) || (wait.has(id) && !answering(id)))
  const titleOf = (session, title) =>
    el(
      'span',
      { class: `c-item-title${news(session) ? ' c-news' : ''}`, title: news(session) ? t.unread : null },
      title,
    )
  function sessionRow(r) {
    const on = Boolean(subject()) && isRowOf(r, subject().session)
    const busy = r.status === 'busy'
    return el(
      'button',
      {
        class: `c-item${on ? ' on' : ''}`,
        key: `${r.seenRef} ${r.sessionId}`,
        type: 'button',
        title: r.title,
        'aria-current': on ? 'true' : null,
        onclick: () => void side.places.askAbout(r),
      },
      familyBadge(r.family, r.account),
      titleOf(r, r.title || r.label),
      mark(r, busy),
      el('span', { class: 'c-item-side' }, r.account),
    )
  }
  const endedRow = (s) =>
    el(
      'button',
      {
        class: `c-item${side.now.at === keyOf(s) ? ' on' : ''}`,
        key: keyOf(s),
        type: 'button',
        title: s.title,
        onclick: () => void side.places.openSubject(s),
      },
      familyBadge(s.family, s.account),
      titleOf(s, s.title),
      mark(s, false),
      el('span', { class: 'c-item-side' }, s.accountLabel),
    )
  const sessionLists = () => {
    const now = running()
    const past = side.places.ended()
    return [
      ...(now.length
        ? [el('div', { class: 'c-list-h', key: 'running' }, t.running), ...now.map(sessionRow)]
        : []),
      ...(past.length
        ? [el('div', { class: 'c-list-h', key: 'ended' }, t.ended), ...past.map(endedRow)]
        : []),
    ]
  }
  const chooser = () => {
    const lists = sessionLists()
    if (lists.length) return lists
    return [
      el('div', { class: 'c-list-h', key: 'none' }, t.noSessionTitle),
      el('button', { class: 'c-item', key: 'history', type: 'button', onclick: openHistory }, t.openHistory),
    ]
  }
  async function openSubjects() {
    if (wide()) return
    const was = side.now.open
    await side.sync.readEnded()
    if (!side.now.shown || wide() || side.now.open !== was) return
    side.menus.openPop('subjects', chooser(), t.chooseSession)
  }
  function drawRail() {
    // WHY: the rail takes its room before its rows are known, or the side chat would move aside for it.
    const waits = Boolean(subject()) && !sessionsRead()
    const waited = rail.firstElementChild?.matches('.c-rail-wait')
    const rows = waits ? el('div', { class: 'c-rail-wait', key: 'wait' }) : sessionLists()
    morph(rail, el('nav', { class: 'c-rail' }, wide() ? rows : null))
    if (waited && !waits && !calm())
      for (const x of rail.children)
        x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' })
    rail.setAttribute('aria-label', t.chooseSession)
  }
  return { drawRail, rail, openSubjects, running, sessionRow, endedRow, chooser }
}
