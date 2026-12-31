import { selectOffer, sideBackIn, sideQuote } from '../shared.js'
import { fill } from './rules.js'

const MAX_QUOTES = 4

export function createQuotes(side) {
  const { el, text: t, reading, openReading } = side.host
  const { subject, current } = side.state
  const { icon, fillBox } = side.kit
  const quoteBox = el('div', { class: 'c-quotes' })
  function quoteIn(s, x) {
    const known = s.quotes.some((y) => y.text === x.text)
    s.full = !known && s.quotes.length >= MAX_QUOTES
    if (!known && !s.full) s.quotes = [...s.quotes, x]
    side.composer.drawComposer()
    side.composer.input.focus({ preventScroll: true })
  }
  /** ADR-0150: `row`: the conversation the text was selected in; none for an answer of the side chat on screen. */
  async function quote(which, text, range, row) {
    const x = { ...sideQuote(text), range }
    if (row) {
      await side.view.show(row)
      const session = subject()?.session
      if (!session || session.sessionId !== row.sessionId) return
    }
    if (which === 1) side.places.fresh()
    if (current()) quoteIn(current(), x)
  }
  const offerBar = el(
    'div',
    { class: 'c-offer-bar', role: 'toolbar', 'aria-label': t.offer },
    el('button', { class: 'btn btn-sm', type: 'button' }, t.quote),
    el('button', { class: 'btn btn-sm', type: 'button' }, t.quoteNew),
  )
  const offers = selectOffer({
    bar: offerBar,
    place(node) {
      const at = node.nodeType === 1 ? node : node.parentElement
      const box = at?.closest('.c-turn')
      if (!box) return reading(at)
      return box.classList.contains('growing') || !side.transcript.thread.contains(box)
        ? null
        : { box, host: side.transcript.thread.parentNode, view: side.transcript.thread }
    },
    pick(which, text, range) {
      const inside = side.transcript.thread.contains(range.startContainer)
      if (inside) void quote(which, text, range)
      else openReading((row) => quote(which, text, null, row))
    },
  })
  function drawQuotes(s) {
    fillBox(quoteBox, s, [s.quotes.map((x) => [x.text, x.cut]), s.full], () => [
      ...s.quotes.map((x, i) =>
        el(
          'div',
          { class: 'c-quote' },
          el('span', { class: 'c-item-title', title: x.text }, x.text.replace(/\s+/g, ' ')),
          x.cut && el('span', { class: 'c-item-side' }, t.quoteCut),
          el(
            'button',
            {
              class: 'c-quote-x',
              type: 'button',
              title: fill(t.quoteDrop, { text: x.text.slice(0, 60) }),
              'aria-label': fill(t.quoteDrop, { text: x.text.slice(0, 60) }),
              onclick: () => {
                s.quotes = s.quotes.filter((y) => y !== x)
                s.full = false
                side.composer.drawComposer()
                ;(quoteBox.querySelectorAll('.c-quote-x')[i] ?? side.composer.input).focus({
                  preventScroll: true,
                })
              },
            },
            icon('clear', 12),
          ),
        ),
      ),
      s.full && el('p', { class: 'c-note', role: 'status' }, t.quoteFull),
    ])
    light(s)
  }
  /** WHY: a highlight changes nothing in the page, so what was quoted stays marked while the user types. */
  function light(s) {
    const marks = globalThis.CSS?.highlights
    if (!marks) return
    const ranges = (s?.quotes ?? []).flatMap((x) =>
      x.range?.startContainer.isConnected && !x.range.collapsed ? [x.range] : [],
    )
    if (ranges.length) marks.set('sc-quote', new Highlight(...ranges))
    else marks.delete('sc-quote')
  }
  side.add('item', {
    id: 'quotes',
    order: 10,
    limit: MAX_QUOTES,
    placeholder: t.quotePlaceholder,
    fresh: { full: false },
    toAsk: (quotes) => quotes.map((x) => x.text),
    fromAsk: (texts) => texts.map((x) => ({ text: x, cut: false, range: null })),
    back: (quotes, back) => sideBackIn({ text: '', quotes }, { text: '', quotes: back }).quotes,
    sent: (texts) => texts.map((x) => el('div', { class: 'c-quoted', title: x }, x)),
  })
  side.add('tray', { id: 'quotes', order: 20, node: quoteBox, draw: drawQuotes })
  return { offers, light }
}
