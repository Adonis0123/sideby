import { MOVE_MS } from './rules.js'

const POP_PX = 416
const ACTS = ['Enter', 'Tab', 'Escape']

export function createMenus(side) {
  const { el, morph } = side.host
  const { calm } = side.state
  const pop = el('div', { class: 'popover c-pop', hidden: true })
  let hideTimer = null
  function closePop(back = false) {
    if (!side.now.open) return
    const { anchor } = side.now.open
    side.now.open = null
    pop.classList.remove('open')
    clearTimeout(hideTimer)
    hideTimer = setTimeout(
      () => {
        pop.hidden = true
        pop.replaceChildren()
      },
      calm() ? 0 : MOVE_MS,
    )
    if (back) (anchor?.isConnected ? anchor : side.composer.input).focus({ preventScroll: true })
    side.tabs.drawBar()
    side.tabs.drawStrip()
    for (const menu of side.all('menu')) menu.closed?.()
  }
  /** ADR-0150: another session took the screen: the menu fades as ever, and nothing in it can be used meanwhile. */
  function dropPop() {
    if (!side.now.open) return
    closePop()
    pop.inert = true
  }
  function placePop() {
    if (!side.now.open) return
    const { under = () => side.tabs.bar, over, align } = side.get('menu', side.now.open.kind) ?? {}
    const box = side.shell.main.getBoundingClientRect()
    const near = over?.().getBoundingClientRect()
    // WHY: as in Orca Chat a menu of the box stands right above its button and ends where the button ends.
    const up = near ? box.bottom - near.top + 4 : 0
    pop.style.bottom = up ? `${up}px` : ''
    pop.style.maxHeight = up ? `${box.height - up - 8}px` : ''
    pop.style.top = up ? '' : `${under().offsetTop + under().offsetHeight - 2}px`
    pop.style.left = align === 'start' ? `${near.left - box.left}px` : ''
    const room = box.width - Math.min(POP_PX, box.width - 16) - 8
    pop.style.right = align === 'end' ? `${Math.max(8, Math.min(box.right - near.right, room))}px` : ''
  }
  function openPop(kind, body, label, up = false) {
    clearTimeout(hideTimer)
    side.now.open = { kind, anchor: document.activeElement }
    if (!pop.parentNode) side.shell.main.append(pop)
    pop.inert = false
    pop.className = `popover c-pop ${up ? 'up' : 'down'} c-pop-${kind}`
    pop.style.height = ''
    pop.setAttribute('role', 'dialog')
    pop.setAttribute('aria-label', label)
    pop.replaceChildren(...body)
    placePop()
    pop.hidden = false
    requestAnimationFrame(() => side.now.open?.kind === kind && pop.classList.add('open'))
    side.tabs.drawBar()
    side.tabs.drawStrip()
  }
  const togglePop = (kind, run) => (side.now.open?.kind === kind ? closePop() : void run())
  const redraw = (body) => {
    const next = pop.cloneNode(false)
    next.append(...body)
    morph(pop, next)
  }
  /** WHY: a key that is held acts only where it was pressed, never in what a menu it opened or closed left in front. */
  const pressed = new Map()
  function stays(ev) {
    if (!ACTS.includes(ev.key)) return
    if (!ev.repeat) return void pressed.set(ev.key, side.now.open)
    if (!pressed.has(ev.key) || pressed.get(ev.key) === side.now.open) return
    ev.preventDefault()
    ev.stopImmediatePropagation()
  }
  function step(ev) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[ev.key]
    if (!by || side.now.open?.kind !== 'chats') return
    const row = ev.target.closest('.c-kept')
    const rows = [...pop.querySelectorAll('.c-kept')].filter((x) => !x.inert)
    if (!row || !rows.length) return
    ev.preventDefault()
    rows
      .at((rows.indexOf(row) + by) % rows.length)
      .querySelector('.c-item')
      .focus()
  }
  function wire() {
    side.shell.node.addEventListener('keydown', stays, true)
    pop.addEventListener('keydown', step)
    document.addEventListener('pointerdown', (ev) => {
      if (side.now.open && !pop.contains(ev.target) && !ev.target.closest?.('[aria-haspopup="dialog"]'))
        closePop()
    })
    side.shell.node.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || ev.isComposing) return
      if (!side.now.open) return
      closePop(true)
      ev.preventDefault()
      ev.stopPropagation()
    })
  }
  return { togglePop, closePop, dropPop, openPop, redraw, pop, placePop, wire }
}
