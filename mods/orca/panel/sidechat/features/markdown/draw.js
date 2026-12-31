import { closeMarks, parseMarkdown } from '../../../vendor/markdown/markdown.js'
import { createColours } from './colours.js'
import {
  definitionsOf,
  htmlAs,
  isBoldLine,
  meaningOf,
  numberRoom,
  safeHref,
  sourceOf,
  untilClear,
} from './rules.js'

/** WHY: a row is filled up to its head so that every cell has its lines, but not without end in a table made to be huge. */
const MOST_CELLS = 5_000
const DEEPEST = 60
/** WHY: as in Orca Chat, an answer that is slow to draw leaves most of the time to typing and scrolling. */
const BUSY_SHARE = 4
const LONGEST_WAIT_MS = 400

/**
 * WHY: an answer as Orca Chat draws it (Orca 1.4.323), from the syntax tree, node by node: never as HTML. While it grows,
 * only what is behind the last finished block is read again, and of that only the piece that grew is drawn again, so
 * what stands above keeps its nodes, its selection and its colours.
 */
export function createDraw(side) {
  const { el, openLink, text: t } = side.host
  const paint = createColours()

  function link(address, about, inner) {
    const href = safeHref(address)
    // WHY: an address that may not be opened keeps its words and loses only the link.
    if (!href || about.linked) return inner
    const open = (ev) => {
      ev.preventDefault()
      openLink(href)
    }
    return el(
      'a',
      { href, title: href, onclick: open, onauxclick: (ev) => ev.button === 1 && open(ev) },
      inner,
    )
  }
  const words = (nodes, about) => nodes.map((n) => word(n, about))
  function word(n, about) {
    switch (n.type) {
      case 'text':
        return n.value.split('\n').flatMap((line, i) => (i ? [el('br'), line] : [line]))
      case 'break':
        return el('br')
      case 'strong':
        return el('strong', null, words(n.children, about))
      case 'emphasis':
        return el('em', null, words(n.children, about))
      case 'delete':
        return el('del', null, words(n.children, about))
      case 'inlineCode':
        return el('code', null, n.value)
      case 'link':
      case 'linkReference': {
        const address = n.url ?? about.known.get(n.identifier)
        const inner = words(n.children, { ...about, linked: true })
        return link(address, about, n.children.length ? inner : address)
      }
      // WHY: a picture is never loaded: the panel has no network, and asking for one tells its server who reads.
      case 'image':
      case 'imageReference': {
        const address = n.url ?? about.known.get(n.identifier)
        return link(address, about, n.alt || address)
      }
      case 'footnoteReference':
        return el('sup', null, n.label ?? n.identifier)
      case 'html': {
        const as = htmlAs(n.value)
        return as === 'break' ? el('br') : as === 'text' && n.value
      }
      default:
        return n.children ? words(n.children, about) : n.value
    }
  }
  const cells = (tag, row, about) =>
    Array.from(
      { length: about.wide ? Math.max(row.children.length, about.wide) : row.children.length },
      (_, i) =>
        el(
          tag,
          { dir: 'auto', style: about.align?.[i] ? { textAlign: about.align[i] } : null },
          row.children[i] && words(row.children[i].children, about),
        ),
    )
  function table(n, about) {
    const wide = n.children[0].children.length
    return { ...about, align: n.align, wide: wide * n.children.length > MOST_CELLS ? 0 : wide }
  }

  function codeBlock(n, about) {
    const text = n.value
    const { v } = about
    const node = side.code.blockNode(
      v,
      { type: 'code', lang: n.lang ?? '', text },
      () => codeOf(v, node) ?? text,
    )
    if (!n.lang) node.classList.add('f-markdown-bare')
    return { node, code: paint(node.querySelector('code'), n.lang ?? '') }
  }
  /** WHY: what is shown can be some words behind; Copy gives the block as far as the answer has come. */
  function codeOf(v, node) {
    const all = []
    const walk = (n) => (n.type === 'code' ? all.push(n.value) : n.children?.forEach(walk))
    const source = sourceOf(v.source)
    const { text, code } = v.growing ? untilClear(source) : { text: source }
    walk(parseMarkdown(text))
    // WHY: the parser leaves out the last line end of a block, also of one whose next line is still to come.
    if (code && all.at(-1) && text.endsWith('\n')) all.push(`${all.pop()}\n`)
    return all[[...v.answer.querySelectorAll('.code-wrap')].indexOf(node)]
  }

  /** WHY: what a block is apart from its own text: with the same one it can go on growing in place. */
  function kindOf(n, about) {
    switch (n.type) {
      case 'code':
        return `code ${n.lang}`
      case 'list':
        return `list ${n.ordered} ${n.start} ${isTight(n)}`
      case 'listItem':
        return `item ${n.checked} ${n.number} ${about.tight}`
      case 'blockquote':
        return `quote ${n.callout}`
      case 'table':
        return `table ${n.align} ${textOf(n.children[0], about)}`
      default:
        return n.type
    }
  }
  const isTight = (list) => !list.spread && list.children.every((x) => !x.spread)
  const textOf = (n, about) => about.text.slice(n.position.start.offset, n.position.end.offset)
  const keyOf = (n, about) => `${kindOf(n, about)} ${textOf(n, about)}${about.refers ? meaningOf(n) : ''}`
  const kidsOf = (n) => (n.type === 'table' ? n.children.slice(1) : n.children)
  function insideOf(n, about) {
    if (n.type === 'list') return { ...about, tight: isTight(n), depth: about.depth + 1 }
    if (n.type === 'table') return table(n, about)
    return { ...about, tight: n.type === 'listItem' && about.tight, depth: about.depth + 1 }
  }

  function shell(n, about) {
    switch (n.type) {
      case 'paragraph':
        if (about.tight) return { node: el('span', { dir: 'auto' }, words(n.children, about)) }
        return {
          node: el('p', { dir: 'auto', 'data-bold-line': isBoldLine(n) }, words(n.children, about)),
        }
      case 'heading':
        return { node: el(`h${n.depth}`, { dir: 'auto' }, words(n.children, about)) }
      case 'thematicBreak':
        return { node: el('hr') }
      case 'code':
        return codeBlock(n, about)
      case 'list': {
        const start = n.ordered && n.start !== 1 && n.start !== null ? n.start : null
        const node = el(n.ordered ? 'ol' : 'ul', { dir: 'auto', start })
        return { node, into: node }
      }
      case 'listItem': {
        const node = el('li', { value: n.number })
        if (typeof n.checked === 'boolean')
          node.append(el('input', { type: 'checkbox', checked: n.checked, disabled: true }), ' ')
        return { node, into: node }
      }
      case 'blockquote': {
        if (!n.callout) {
          const node = el('blockquote')
          return { node, into: node }
        }
        const node = el(
          'div',
          { class: 'f-markdown-callout', 'data-callout': n.callout, role: 'note' },
          el(
            'div',
            { class: 'f-markdown-title' },
            side.kit.icon(`callout-${n.callout}`, 13),
            t.callouts[n.callout],
          ),
        )
        return { node, into: node }
      }
      case 'table': {
        const into = el('tbody')
        const head = el('thead')
        return {
          node: el('div', { class: 'md-table-wrap' }, el('table', { class: 'md-table' }, head, into)),
          into,
          head,
        }
      }
      case 'tableRow':
        return { node: el('tr', null, cells('td', n, about)) }
      case 'footnoteDefinition': {
        const into = el('div')
        const mark = el('sup', null, n.label ?? n.identifier)
        return { node: el('div', { class: 'f-markdown-foot' }, mark, into), into }
      }
      case 'definition':
        return {}
      case 'html': {
        const as = htmlAs(n.value)
        if (as === 'nothing') return {}
        return { node: as === 'break' ? el('br') : el('p', { class: 'f-markdown-html' }, n.value) }
      }
      default:
        return { node: el('p', { dir: 'auto' }, word(n, about)) }
    }
  }
  function build(n, about) {
    if (about.depth > DEEPEST) {
      const text = textOf(n, about)
      return { kind: 'deep', key: `deep ${text}`, node: el('p', { class: 'f-markdown-html' }, text) }
    }
    const block = { kind: kindOf(n, about), key: keyOf(n, about), ...shell(n, about) }
    if (block.code) about.top.last = block.code
    if (block.into) {
      block.kids = []
      update(block, n, about)
    }
    return block
  }
  /** WHY: an address that comes after a table can make a link of words in its head too. */
  function putHead(block, row, about) {
    const key = keyOf(row, about)
    if (block.headKey === key) return
    block.headKey = key
    block.head.replaceChildren(el('tr', null, cells('th', row, about)))
  }
  function update(block, n, about) {
    if (n.type === 'list' && n.ordered) block.node.style.paddingInlineStart = numberRoom(n)
    const inside = insideOf(n, about)
    if (block.head) putHead(block, n.children[0], inside)
    put(block.into, block.kids, kidsOf(n), 0, inside)
  }
  function grow(block, n, about) {
    if (block.kind !== kindOf(n, about)) return false
    if (block.code) {
      block.code.put(n.value)
      about.top.last = block.code
    } else if (block.kids) update(block, n, about)
    else return false
    block.key = keyOf(n, about)
    return true
  }
  function drop(block) {
    block.code?.drop()
    block.kids?.forEach(drop)
    block.node?.remove()
  }
  /** WHY: what is the same stays as it is, what grew goes on in place, and only the rest is drawn anew. */
  function put(into, held, nodes, from, about) {
    let i = 0
    while (i < nodes.length && held[from + i]?.key === keyOf(nodes[i], about)) i++
    if (i < nodes.length && held[from + i] && grow(held[from + i], nodes[i], about)) i++
    held.splice(from + i).forEach(drop)
    for (const n of nodes.slice(i)) {
      const block = build(n, about)
      held.push(block)
      if (!block.node) continue
      if (about.top.comes && /^(code|table|thematicBreak)/.test(block.kind))
        block.node.classList.add('c-chip-in')
      into.append(block.node)
    }
  }

  const lineOf = (n) => n.position.start.offset - (n.position.start.column - 1)
  function read(v, now, source, growing, comes) {
    // WHY: an address further down can give meaning to words above it, so such an answer is read whole once more at its end.
    if (!source.startsWith(now.head) || (!growing && source.includes(']:'))) {
      now.head = ''
      now.done = 0
      now.open = 0
    }
    const at = now.head.length
    let text = source.slice(at)
    if (growing) {
      const clear = untilClear(text)
      const open = Math.min(Math.max(0, now.open - at), clear.text.length)
      text = clear.code ? clear.text : clear.text.slice(0, open) + closeMarks(clear.text.slice(open))
    }
    const nodes = parseMarkdown(text).children
    const refers = text.includes(']:')
    const known = refers ? definitionsOf({ children: nodes }) : new Map()
    const about = { v, text, refers, known, depth: 0, top: { comes } }
    put(v.answer, now.blocks, nodes, now.done, about)
    if (now.last !== about.top.last || !growing) now.last?.end()
    now.last = about.top.last
    if (!growing) return now.last?.end()
    if (!nodes.length) return
    now.open = at + lineOf(nodes.at(-1))
    // WHY: `2` alone is a paragraph until its dot comes and it goes on with the list above, so a block that begins on the
    // line being written does not yet close the one before it.
    const open = nodes.length > 1 && !text.slice(lineOf(nodes.at(-1))).includes('\n') ? 2 : 1
    for (let i = nodes.length - open; i > 0; i--) {
      // WHY: without an empty line between them the one above can change how the next is read, and what was closed only for
      // now can have moved where it begins.
      const start = lineOf(nodes[i])
      const above = text.slice(text.lastIndexOf('\n', start - 2) + 1, start)
      if (above.trim() || !source.startsWith(text.slice(0, start), at)) continue
      now.done += i
      now.head = source.slice(0, at + start)
      return
    }
  }

  return function draw(v, text, growing, comes) {
    v.markdown ??= { blocks: [], head: '', done: 0, open: 0 }
    const now = v.markdown
    if (now.text === text && now.growing === growing) return
    now.text = text
    now.growing = growing
    const began = performance.now()
    const source = sourceOf(text)
    try {
      if (now.broken) v.answer.replaceChildren()
      now.broken = false
      read(v, now, source, growing, comes)
    } catch {
      // WHY: nothing an answer can hold may cost the user the answer: what cannot be drawn is shown as it was written.
      now.blocks.forEach(drop)
      v.answer.replaceChildren(el('p', { class: 'f-markdown-html' }, source))
      v.markdown = { blocks: [], head: '', done: 0, open: 0, text, growing, broken: true }
    }
    v.pace = Math.min(LONGEST_WAIT_MS, (performance.now() - began) * BUSY_SHARE)
  }
}
