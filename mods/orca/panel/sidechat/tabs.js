import { CLOSE_KEY, fill, isDraft, isRowOf, keyOf, MOVE_MS } from './rules.js'

const EDGE_PX = 18
const FADE_PX = 36
const FOLLOW_MS = 3_000

export function createTabs(side) {
  const { el, sessions, sessionsRead, text: t, morph, familyBadge } = side.host
  const { subject, wait, chats, answering, asking, slotOf, calm, wide } = side.state
  const { icon, iconButton } = side.kit

  const bar = el('div', { class: 'c-bar' })
  const strip = el('div', { class: 'c-strip' })
  const offerBox = el('div', { class: 'k-fold' })

  const rowOf = (s) => sessions().find((r) => isRowOf(r, s))
  const stateOf = (s) => {
    const row = rowOf(s)
    // WHY: a session that runs has no row either before the first list, or while it cannot be read.
    if (!row) return { word: sessionsRead(true) ? t.endedWord : '', tone: '' }
    if (row.status === 'busy') return { word: t.working, tone: 'working' }
    if (row.status === 'needs-you') return { word: t.needsYou, tone: 'warn' }
    return { word: '', tone: '' }
  }

  /** WHY: the state of a session can be unknown when it is first drawn; its word then comes into a place kept for it. */
  let drawn = ''
  let unsaid = false
  function drawBar() {
    const s = subject()?.session
    const state = s && stateOf(s)
    if (s && drawn !== side.now.at) unsaid = !sessionsRead(true)
    drawn = side.now.at
    morph(
      bar,
      el(
        'div',
        { class: 'c-bar' },
        s &&
          el(
            'button',
            {
              class: 'c-subject',
              key: side.now.at,
              type: 'button',
              title: `${s.title}\n${t.chooseSession}`,
              'aria-haspopup': 'dialog',
              'aria-expanded': String(side.now.open?.kind === 'subjects'),
              onclick: () => side.menus.togglePop('subjects', side.sessions.openSubjects),
            },
            familyBadge(s.family, s.account),
            el('span', { class: 'c-subject-title' }, s.title),
            el('span', { class: 'c-subject-acct' }, s.accountLabel),
            (state.word || unsaid) &&
              el(
                'span',
                {
                  class: `c-state ${state.tone}${unsaid ? ' kept' : ''}${state.word ? '' : ' none'}`,
                  title: state.word || null,
                },
                state.tone && el('span', { class: `status-dot ${state.tone}` }),
                el('span', { class: 'c-state-word' }, state.word),
              ),
            elsewhere() &&
              (elsewhere() === 'needs'
                ? el('span', { class: 'c-needs', role: 'img', 'aria-label': t.needsYou, title: t.needsYou })
                : el('span', { class: 'c-fresh', role: 'img', 'aria-label': t.unread, title: t.unread })),
            el('span', { class: 'c-chev', 'aria-hidden': 'true' }, icon('chevDown', 12)),
          ),
      ),
    )
  }
  const elsewhere = () => {
    const away = [...chats.values()].filter((c) => keyOf(c.session) !== side.now.at).map((c) => c.id)
    if (away.some(asking)) return 'needs'
    return away.some((id) => wait.has(id) && !answering(id)) ? 'fresh' : ''
  }

  function drawOffer() {
    const { offer, trouble } = side.now
    // WHY: with no session on screen the list itself says that the one in front is not known.
    const next = offer && !trouble && (subject() || !offer.unsure) ? offer : null
    offerBox.classList.toggle('open', Boolean(next))
    offerBox.inert = !next
    // WHY: the line keeps its words while it folds away.
    if (!next) return
    const said = next.unsure
      ? fill(t.frontUnsure, { title: subject().session.title })
      : fill(t.frontNow, { title: next.title })
    morph(
      offerBox,
      el(
        'div',
        { class: 'k-fold open' },
        el(
          'div',
          { class: 'k-fold-in' },
          el(
            'div',
            { class: 'c-offer' },
            el('span', { class: 'c-offer-text', title: next.unsure ? said : next.title }, said),
            next.unsure
              ? !wide() &&
                  el(
                    'button',
                    {
                      class: 'btn btn-sm',
                      type: 'button',
                      key: 'pick',
                      'aria-haspopup': 'dialog',
                      onclick: () => side.menus.togglePop('subjects', side.sessions.openSubjects),
                    },
                    t.frontPick,
                  )
              : el(
                  'button',
                  {
                    class: 'btn btn-sm',
                    type: 'button',
                    key: keyOf(next),
                    onclick: () => void side.places.openSubject(next),
                  },
                  t.frontGo,
                ),
          ),
        ),
      ),
    )
  }

  const nameOf = (id) => (isDraft(id) ? draftName(slotOf(id)) || t.newTab : chats.get(id)?.title || t.newTab)
  const draftName = (s) =>
    s.sending?.question.trim() ||
    s.error?.question?.trim() ||
    (s.id !== subject()?.on && s.draft.trim().slice(0, 60))

  function drawStrip() {
    const sub = subject()
    const tab = (id) => {
      const s = slotOf(id)
      const busy = s.sending || answering(id)
      const fresh = !busy && wait.has(id) && sub.on !== id
      const needs = Boolean(asking(id))
      const state = needs ? t.needsYou : busy ? t.answering : fresh ? t.unread : ''
      const alone = sub.tabs.length === 1 && isDraft(id)
      return el(
        'div',
        { class: `c-tab${sub.on === id ? ' on' : ''}${alone ? ' alone' : ''}`, key: s.uid },
        el(
          'button',
          {
            class: 'c-tab-go',
            type: 'button',
            role: 'tab',
            'aria-selected': String(sub.on === id),
            title: nameOf(id),
            'aria-label': [nameOf(id), state].filter(Boolean).join(', '),
            onclick: () => side.places.pick(id),
            onauxclick: (ev) => ev.button === 1 && side.places.close(id),
          },
          nameOf(id),
        ),
        el(
          'span',
          { class: 'c-tab-end' },
          state &&
            el('span', { class: needs ? 'c-needs' : busy ? 'c-spin' : 'c-fresh', 'aria-hidden': 'true' }),
          el(
            'button',
            {
              class: 'c-tab-x',
              type: 'button',
              title: sub.on === id ? `${t.closeTab} (${CLOSE_KEY.says})` : t.closeTab,
              'aria-label': `${t.closeTab}: ${nameOf(id)}`,
              'aria-keyshortcuts': sub.on === id ? CLOSE_KEY.aria : null,
              onclick: () => side.places.close(id),
            },
            icon('clear', 12),
          ),
        ),
      )
    }
    morph(
      strip,
      el(
        'div',
        { class: 'c-strip' },
        sub && el('div', { class: 'c-tabs', role: 'tablist' }, sub.tabs.map(tab)),
        sub && iconButton('plus', t.newChat, () => side.places.fresh(), { key: 'new' }),
        sub && el('span', { class: 'c-gap' }),
        sub && side.all('strip').map((x) => x.draw(sub)),
        sub &&
          iconButton('clock', t.allChats, () => side.menus.togglePop('chats', side.history.openChats), {
            key: 'all',
            'data-all': '',
            'aria-haspopup': 'dialog',
            'aria-expanded': String(side.now.open?.kind === 'chats'),
          }),
      ),
    )
    // WHY: the new row has no number in it; without it for one look at the sizes, the tabs would be scrolled back.
    strip.querySelector('[data-all]')?.append(count)
    const on = strip.querySelector('.c-tab.on')
    const name = on && `${on._key} ${nameOf(sub.on)}`
    if (name !== strip._tab) {
      strip._tab = name
      if (on) follow()
    }
    drawEdges()
  }
  const tabsBox = () => strip.querySelector('.c-tabs')
  const count = el('span', { class: 'c-count', 'aria-hidden': 'true', hidden: true })
  function drawEdges() {
    const box = tabsBox()
    if (!box) return
    const on = box.querySelector('.c-tab.on')
    const before = on ? on.offsetLeft - box.scrollLeft : EDGE_PX
    const after = on ? box.clientWidth - before - on.offsetWidth : EDGE_PX
    // WHY: the tab in front is never faded while it fits; a narrow strip has less room for the fade beside it.
    const room = (px) => `${px < 0 ? EDGE_PX : Math.min(px, FADE_PX)}px`
    box.style.setProperty('--c-left', room(before))
    box.style.setProperty('--c-right', room(after))
    box.classList.toggle('more-left', box.scrollLeft > 1)
    box.classList.toggle('more-right', box.scrollWidth - box.clientWidth - box.scrollLeft > 1)
    // WHY: a narrow strip can show one tab only, so the button of the list says how many side chats that has.
    const n = (box.scrollWidth - box.clientWidth > 1 && side.places.chatsOf(side.now.at).length) || ''
    const other = count.textContent !== String(n)
    if (other) count.textContent = n
    count.hidden = !n
    // WHY: ADR-0163: a tab that waits for the user can be one there is no room for.
    count.classList.toggle('needs', Boolean(subject()?.tabs.some((id) => asking(id))))
    // WHY: the number takes its room from the tabs, and the one in front must stay whole.
    if (other) follow()
  }
  let followUntil = 0
  /** WHY: a tab grows as it comes in, so the strip keeps it in sight on every frame until it has its size. */
  function follow(atOnce = calm()) {
    const going = followUntil > performance.now()
    // WHY: a move in one step leaves nothing running that a later call could count on.
    if (!atOnce) followUntil = performance.now() + MOVE_MS + 40
    if (going) return
    const from = tabsBox()?.scrollLeft ?? 0
    const start = performance.now()
    const step = () => {
      const box = tabsBox()
      const on = box?.querySelector('.c-tab.on')
      if (!on) return
      const right = on.nextElementSibling ? EDGE_PX : 0
      const least = on.offsetLeft + on.offsetWidth + right - box.clientWidth
      const left = Math.max(0, Math.min(EDGE_PX, box.clientWidth - on.offsetWidth - right))
      const to = Math.max(0, Math.min(Math.max(box.scrollLeft, least), on.offsetLeft - left))
      const k = atOnce ? 1 : Math.min(1, (performance.now() - start) / MOVE_MS)
      // WHY: a panel that is just opening can start these moves late, all tabs at once; the end is known only after them.
      const grows = [...box.children].some((x) => x.getAnimations().length > 0)
      box.scrollLeft = grows ? to : from + (to - from) * (1 - (1 - k) ** 3)
      drawEdges()
      const more = performance.now() < followUntil || (grows && performance.now() - start < FOLLOW_MS)
      if (more && !atOnce) requestAnimationFrame(step)
      else {
        box.scrollLeft = to
        drawEdges()
      }
    }
    step()
  }
  side.add('menu', { id: 'subjects' })
  side.add('menu', { id: 'chats', under: () => strip })
  function wire() {
    strip.addEventListener('scroll', drawEdges, { capture: true, passive: true })
  }
  return { drawBar, bar, offerBox, strip, drawOffer, drawStrip, nameOf, stateOf, rowOf, follow, wire }
}
