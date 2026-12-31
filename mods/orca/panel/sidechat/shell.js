export function createShell(side) {
  const { el, text: t } = side.host
  const { subject } = side.state
  const { icon, live } = side.kit
  const foot = el('div', { class: 'c-foot' }, side.composer.node)
  const main = el(
    'div',
    { class: 'c-main' },
    side.tabs.bar,
    side.tabs.offerBox,
    side.tabs.strip,
    el('div', { class: 'c-stage' }, side.transcript.thread, side.transcript.newest),
    foot,
  )
  const dropBox = el(
    'div',
    { class: 'c-drop', 'aria-hidden': 'true' },
    el('span', null, icon('image', 16), t.dropHere),
  )
  const node = el(
    'section',
    { class: 'sb-side', hidden: true, 'aria-label': t.tab },
    side.sessions.rail,
    main,
    dropBox,
    live,
  )

  /** WHY: with Orca's own font Chat uses the system's; a font the user chose for the app is used in Chat too. */
  function takeFont() {
    const font = getComputedStyle(document.documentElement).getPropertyValue('--orca-font-sans').trim()
    node.style.setProperty('--c-font', !font || /^["']?Geist\b/.test(font) ? '' : font)
  }
  function draw() {
    // WHY: a question can come back while another tab of the panel is in front, and its box is then drawn by nobody.
    side.draft.tellBoxed()
    if (!side.now.shown) return
    takeFont()
    const sub = subject()
    node.classList.toggle('bare', !sub || Boolean(side.now.trouble))
    side.tabs.drawBar()
    side.tabs.drawOffer()
    side.tabs.drawStrip()
    side.sessions.drawRail()
    side.transcript.drawThread()
    side.composer.drawComposer()
  }
  function wire() {
    // WHY: as in Orca Chat a click leaves the look of the box alone; who comes to it with Tab must see where the focus is.
    for (const type of ['keydown', 'keyup'])
      document.addEventListener(type, (ev) => ev.key === 'Tab' && node.classList.add('by-keys'), true)
    document.addEventListener('pointerdown', () => node.classList.remove('by-keys'), true)
  }
  return { node, draw, foot, main, wire }
}
