import { MOVE_MS } from './rules.js'

export function createHistory(side) {
  const { el, text: t, whenLabel } = side.host
  const { subject, answering, asking, chats, ask, calm } = side.state
  const { iconButton } = side.kit

  let removing = ''
  let removeRev
  let removeError = ''
  /** WHY: a removed side chat folds away in its place: its row, where it stood and whose list it was in. */
  let leaving = null
  const item = (key, state, ...kids) =>
    el(
      'div',
      { class: `${key === 'none' ? '' : 'c-kept '}k-item${state}`, key, inert: state === ' gone' },
      el('div', { class: 'k-item-in' }, kids),
    )
  function chatRows() {
    const sub = subject()
    // WHY: a closed list keeps its rows while it fades; they act only for the session they were drawn for.
    const still = () => subject() === sub
    const rows = side.places.chatsOf(side.now.at)
    const none = rows.length
      ? []
      : [item('none', leaving?.of === side.now.at ? ' came' : '', el('p', { class: 'c-none' }, t.noChats))]
    if (leaving?.of === side.now.at) rows.splice(leaving.place, 0, leaving.chat)
    return [
      el('div', { class: 'c-list-h' }, t.allChats),
      ...none,
      ...rows.map((c) => {
        const isOpen = sub.tabs.includes(c.id)
        const goes = leaving?.chat === c
        return item(
          c.id,
          goes ? ' gone' : '',
          el(
            'div',
            { class: `c-kept-row${sub.on === c.id ? ' on' : ''}` },
            el(
              'button',
              {
                class: 'c-item',
                type: 'button',
                title: c.title,
                'aria-current': sub.on === c.id ? 'true' : null,
                onclick: () => {
                  if (!still()) return
                  if (!isOpen) sub.tabs.push(c.id)
                  side.menus.closePop()
                  side.places.pick(c.id)
                },
              },
              el('span', { class: 'c-item-title' }, c.title),
              el(
                'span',
                { class: 'c-item-side' },
                asking(c.id)
                  ? t.needsYou
                  : answering(c.id)
                    ? t.answering
                    : c.kept && !c.kept.taken
                      ? t.giveMark
                      : isOpen
                        ? t.openMark
                        : whenLabel(c.updatedAt),
              ),
            ),
            iconButton('trash', `${t.remove}: ${c.title}`, () => askRemove(removing === c.id ? '' : c.id)),
          ),
          el(
            'div',
            { class: removing === c.id || goes ? 'k-fold open' : 'k-fold' },
            el(
              'div',
              { class: 'k-fold-in' },
              el(
                'div',
                { class: 'c-sure' },
                el('span', { role: 'status' }, ((removing === c.id || goes) && removeError) || t.removeAsk),
                el(
                  'button',
                  {
                    class: 'btn btn-sm',
                    type: 'button',
                    key: 'no',
                    onclick: (ev) => {
                      const asked = ev.currentTarget.closest('.c-kept')?.querySelector('.ic-btn')
                      askRemove('')
                      asked?.focus({ preventScroll: true })
                    },
                  },
                  t.cancel,
                ),
                el(
                  'button',
                  {
                    class: 'btn btn-sm c-danger',
                    type: 'button',
                    key: 'yes',
                    onclick: () => still() && void remove(c.id),
                  },
                  t.remove,
                ),
              ),
            ),
          ),
        )
      }),
    ]
  }
  function askRemove(id) {
    removing = id
    removeRev = chats.get(id)?.keptRev
    removeError = ''
    redrawChats()
  }
  const redrawChats = () => side.menus.redraw(chatRows())
  function openChats() {
    removing = ''
    void side.places.refresh().then(() => side.now.open?.kind === 'chats' && redrawChats())
    side.menus.openPop('chats', chatRows(), t.allChats)
  }
  async function remove(id) {
    const got = await ask('remove', { chat: id, rev: removing === id ? removeRev : chats.get(id)?.keptRev })
    if (!got.ok && got.code !== 'no-chat') {
      const stale = got.code === 'kept-changed'
      if (stale) await side.sync.load(id)
      if (removing !== id) return
      // WHY: ADR-0155: the row stays to say what happened, so the yes after it is the one about what was read just now.
      const now = chats.get(id)
      const seen = !now?.kept || now.kept.text !== undefined
      if (stale && seen) removeRev = now?.keptRev
      removeError = !stale ? side.problems.sayAll(got) : seen ? t.giveChanged : t.giveUnread
      if (side.now.open?.kind === 'chats') redrawChats()
      return
    }
    if (removing === id) removing = ''
    const trip = {
      chat: chats.get(id),
      of: side.now.at,
      place: side.places.chatsOf(side.now.at).findIndex((c) => c.id === id),
    }
    const listed = side.now.open?.kind === 'chats' && trip.place >= 0
    // WHY: the answer may come late: a focus the user has moved to another row since stays where it is.
    const held =
      listed && [...side.menus.pop.children].find((x) => x._key === id)?.contains(document.activeElement)
    side.places.gone(id, true)
    if (listed) {
      leaving = trip
      setTimeout(
        () => {
          if (leaving !== trip) return
          leaving = null
          if (side.now.open?.kind === 'chats') redrawChats()
        },
        calm() ? 0 : MOVE_MS,
      )
    }
    side.now.parting = true
    side.shell.draw()
    side.now.parting = false
    if (side.now.open?.kind !== 'chats') return
    redrawChats()
    if (!held) return
    const row = [...side.menus.pop.children].find((x) => x._key === id)
    const near = row?.nextElementSibling ?? row?.previousElementSibling
    // WHY: with no side chat left, the button of this list, never the question field, where Enter asks.
    ;(near?.querySelector('.c-item') ?? side.tabs.strip.querySelector('[data-all]'))?.focus({
      preventScroll: true,
    })
  }
  return { openChats, redrawChats }
}
