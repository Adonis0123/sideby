// biome-ignore-all lint/suspicious/noExplicitAny: values of the page, whose types this program does not load
// WHY: spec §3.64 item 19. Both panels copy this into their page with `fn.toString()`, so it uses nothing of this file
// or of an import, and the page's own types are not known here.
declare const document: any
declare const matchMedia: any
declare const requestAnimationFrame: any

export interface OfferPlace {
  box: any
  host: any
  view: any
}

interface Offer extends OfferPlace {
  range: any
  text: string
}

/**
 * ADR-0150, §3.64 item 19: the buttons beside selected text. `place` answers for a node in text that can be quoted: `box`,
 * the one text it is in; `host`, positioned and not redrawn while that text stays, which holds `bar`; `view`, what the
 * user sees of the text, where the bar stays inside.
 */
export function selectOffer(opts: {
  bar: any
  place: (node: any) => OfferPlace | null
  pick: (which: number, text: string, range: any) => void
}): { hide: () => void } {
  const { bar, place, pick } = opts
  const buttons: any[] = Array.from(bar.children)
  let on: Offer | null = null
  let pressed: Offer | null = null
  let back: any = null
  let timer: any
  let gone: any
  let down = false
  const touch = () => matchMedia('(pointer: coarse)').matches
  const hide = () => {
    if (!on) return
    on = null
    bar.classList.remove('on')
    bar.inert = true
    clearTimeout(gone)
    gone = setTimeout(() => bar.remove(), 140)
  }
  const put = () => {
    if (!on) return
    const view = on.view.getBoundingClientRect()
    const host = on.host.getBoundingClientRect()
    const rects = Array.from(on.range.getClientRects() as any[]).filter(
      (r) => r.width > 0 && r.bottom > view.top && r.top < view.bottom,
    )
    if (!rects.length) return bar.classList.remove('on')
    if (bar.parentNode !== on.host) on.host.append(bar)
    clearTimeout(gone)
    const [wide, high] = [bar.offsetWidth, bar.offsetHeight]
    const above = { line: rects[0], top: rects[0].top - high - 6 }
    // WHY: a finger's selection has handles below it and the system's own menu above it.
    const below = { line: rects.at(-1), top: rects.at(-1).bottom + (touch() ? 24 : 6) }
    const fits = (x: typeof above) => x.top >= view.top + 4 && x.top + high <= view.bottom - 4
    const at = (touch() ? [below, above] : [above, below]).find(fits)
    const { line } = at ?? below
    const left = Math.min(line.left + (line.width - wide) / 2, view.right - wide - 4)
    bar.style.left = `${Math.max(left, view.left + 4) - host.left}px`
    bar.style.top = `${(at ? at.top : view.bottom - high - 8) - host.top}px`
    bar.inert = false
    bar.classList.add('on')
  }
  // WHY: three clicks on a paragraph end the selection at the start of whatever comes after it, past text that is hidden or
  // cannot be selected (the buttons of an answer). The range counts that text; what the selection says ends before it.
  const toText = (range: any, text: string) => {
    const bare = (x: string) => x.replace(/\s+/g, '')
    const said = bare(text)
    const [end, offset] = [range.endContainer, range.endOffset]
    const walk = document.createTreeWalker(range.commonAncestorContainer, 4)
    const nodes: any[] = []
    for (let n = walk.currentNode; n; n = walk.nextNode())
      if (n.nodeType === 3 && range.intersectsNode(n)) nodes.push(n)
    for (const n of nodes.reverse()) {
      const upTo = n === end ? offset : n.length
      const part = bare(n.data.slice(n === range.startContainer ? range.startOffset : 0, upTo))
      if (part && said.endsWith(part)) return range.setEnd(n, upTo)
    }
  }
  const read = () => {
    if (pressed || bar.contains(document.activeElement)) return
    const sel = document.getSelection()
    if (!sel?.rangeCount || sel.isCollapsed) return hide()
    const range = sel.getRangeAt(0).cloneRange()
    const from = place(range.startContainer)
    const text = sel.toString().trim()
    if (!from || !text) return hide()
    toText(range, text)
    if (!from.box.contains(range.endContainer) && place(range.endContainer)?.host !== from.host) return hide()
    on = { ...from, range, text }
    put()
  }
  const soon = (ms: number) => {
    clearTimeout(timer)
    timer = setTimeout(read, ms)
  }
  document.addEventListener('selectionchange', () => {
    if (!down) soon(touch() ? 250 : 80)
  })
  document.addEventListener(
    'pointerdown',
    (e: any) => {
      if (bar.contains(e.target)) {
        pressed = on
        return
      }
      pressed = null
      down = e.pointerType === 'mouse'
      if (down) hide()
    },
    true,
  )
  for (const name of ['pointerup', 'pointercancel'])
    document.addEventListener(
      name,
      () => {
        if (!down) return
        down = false
        soon(0)
      },
      true,
    )
  let frame = 0
  document.addEventListener(
    'scroll',
    () => {
      if (!on || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        put()
      })
    },
    { capture: true, passive: true },
  )
  document.addEventListener(
    'keydown',
    (e: any) => {
      if (!on || e.isComposing) return
      const here = document.activeElement
      const i = buttons.indexOf(here)
      if (e.key === 'Escape') {
        if (i >= 0) back?.focus?.({ preventScroll: true })
        hide()
      } else if (e.key === 'Tab' && !e.shiftKey && i < 0 && bar.classList.contains('on')) {
        if (here !== document.body && !on.host.contains(here) && !here?.contains(on.box)) return
        back = here
        buttons[0].focus({ preventScroll: true })
      } else if (i >= 0 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        buttons[(i + 1) % buttons.length].focus({ preventScroll: true })
      } else return
      e.preventDefault()
      e.stopPropagation()
    },
    true,
  )
  // WHY: a press on the bar must not take the selection away.
  bar.addEventListener('mousedown', (e: any) => e.preventDefault())
  buttons.forEach((b, i) => {
    b.addEventListener('click', () => {
      const x = pressed ?? on
      pressed = null
      back = null
      if (!x) return
      hide()
      pick(i, x.text, x.range)
    })
  })
  return { hide }
}
