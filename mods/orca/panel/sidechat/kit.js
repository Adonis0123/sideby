import { MOVE_MS, SAID_MS } from './rules.js'
import { SIDE_TEXT } from './text.js'

/** WHY: Lucide shapes as Orca Chat draws them (Orca 1.4.323), for what `svgIcon` has no shape or another one for. */
const LUCIDE = {
  message:
    'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z',
  alert: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M12 8v4M12 16h.01',
  copy: 'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2zM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
  wrap: 'm16 16-3 3 3 3M3 12h14.5a1 1 0 0 1 0 7H13M3 19h6M3 5h18',
  up: 'm5 12 7-7 7 7M12 19V5',
  down: 'M12 5v14m7-7-7 7-7-7',
  square: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
  terminal: 'm7 11 2-2-2-2M11 13h4M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
  user: 'M7 8a5 5 0 1 0 10 0a5 5 0 1 0-10 0M20 21a8 8 0 0 0-16 0',
}

export function createKit(side) {
  const { svgIcon, el, text: t, copyText } = side.host
  const { calm } = side.state

  const icon = (name, size = 13) => {
    const svg = svgIcon(name, size)
    const shape = LUCIDE[name] ?? side.get('icon', name)?.path
    if (!shape) return svg
    const path = document.createElementNS(svg.namespaceURI, 'path')
    path.setAttribute('d', shape)
    svg.replaceChildren(path)
    return svg
  }
  const iconButton = (name, label, onclick, extra = {}) =>
    el(
      'button',
      { type: 'button', class: 'ic-btn', title: label, 'aria-label': label, onclick, ...extra },
      icon(name),
    )
  const live = el('p', { class: 'k-live', role: 'status' })

  const actions = (kids) => el('div', { class: 'c-acts' }, kids)
  /** WHY: the button shows only the model; a screen reader is also told whose account and why, which stand below it. */
  const unseen = (words) => el('span', { class: 'c-unseen' }, words)
  const iconAct = (name, label, onclick, extra = {}) =>
    el(
      'button',
      { class: 'c-act c-act-icon', type: 'button', title: label, 'aria-label': label, onclick, ...extra },
      icon(name, 14),
    )
  const clock = new Intl.DateTimeFormat(t === SIDE_TEXT.zh ? 'zh-CN' : [], {
    hour: 'numeric',
    minute: '2-digit',
  })
  const clockOf = (at) =>
    at &&
    el(
      'time',
      { class: 'c-time', key: 'time', datetime: new Date(at).toISOString() },
      clock.format(new Date(at)),
    )
  const textButton = (label, onclick, extra = {}) =>
    el('button', { class: 'c-act', type: 'button', key: label, onclick, ...extra }, label)

  /** WHY: as in Orca Chat the button itself says for a moment how it went. */
  async function copyShown(btn, text) {
    const done = await copyText(text)
    live.textContent = done ? t.copied : t.copyFailed
    btn.replaceChildren(icon(done ? 'check' : 'clear', 14))
    clearTimeout(btn._back)
    btn._back = setTimeout(() => btn.replaceChildren(icon('copy', 14)), SAID_MS)
  }

  const seconds = (ms) => (ms > 0 ? `${Math.max(1, Math.round(ms / 1000))} s` : '')
  function commandBox(command) {
    return el(
      'div',
      { class: 'setup-cmd', key: command },
      el(
        'code',
        { class: 'setup-code' },
        command.split(' ').map((word, i) => [i ? ' ' : '', el('span', { class: 'c-word' }, word)]),
      ),
      el(
        'button',
        {
          class: 'btn setup-copy',
          type: 'button',
          title: t.copy,
          'aria-label': `${t.copy}: ${command}`,
          onclick: async (ev) => {
            const btn = ev.currentTarget
            const done = await copyText(command)
            live.textContent = done ? t.copied : t.copyFailed
            btn.title = done ? t.copied : t.copyFailed
            btn.replaceChildren(icon(done ? 'check' : 'clear'))
            setTimeout(() => {
              btn.title = t.copy
              btn.replaceChildren(icon('copy'))
            }, SAID_MS)
          },
        },
        icon('copy'),
      ),
    )
  }
  /**
   * WHY: what an answer stands above changes its height in one short move, which starts where the last one stood.
   * `card`: the box holds one card. The card is what moves, so no bare band opens under it, and with `empties` what
   * the box held stays until it has closed, since an empty box takes no room at all.
   */
  function grow(box, moves, change, card = null) {
    const from = moves && !calm() ? box.getBoundingClientRect().height : null
    box._move?.cancel()
    box.inert = false
    const size = (n) => ({ height: `${n}px`, minHeight: 0, overflow: 'clip' })
    if (card?.empties && from) {
      const move = box.animate([size(from), { ...size(0), opacity: 0 }], {
        duration: MOVE_MS,
        easing: 'ease-out',
        fill: 'forwards',
      })
      box._move = move
      box.inert = true
      const end = () => {
        if (box._move !== move) return
        change()
        move.cancel()
        box.inert = false
      }
      return void move.finished.then(end, () => {})
    }
    change()
    const to = box.getBoundingClientRect().height
    if (from === null || from === to) return
    const one = card && from && to ? box.firstElementChild : null
    const under = one ? to - one.getBoundingClientRect().height : 0
    box._move = (one ?? box).animate([size(from - under), size(to - under)], {
      duration: MOVE_MS,
      easing: 'ease-out',
    })
  }
  /** WHY: a box above the question is built again only when what it says changed, and moves only within one side chat. */
  function fillBox(box, s, about, rows) {
    const key = JSON.stringify([s.uid, about])
    if (box._key === key) return
    const moves = box._of === s
    box._key = key
    box._of = s
    grow(box, moves, () => box.replaceChildren(...rows().filter(Boolean)))
  }
  return {
    icon,
    iconButton,
    iconAct,
    copyShown,
    clockOf,
    seconds,
    actions,
    textButton,
    commandBox,
    unseen,
    grow,
    fillBox,
    live,
  }
}
