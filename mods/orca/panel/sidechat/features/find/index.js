import { isDraft, MAC } from '../../rules.js'
import { fold, placesOf, wordOf } from './match.js'

/** WHY: text of two of these is never one phrase; within one it is, whatever is bold or coloured in it. */
const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dt, dd, div'
/** WHY: a button or the name of a language is not what was said. */
const CHROME = 'button, .code-bar, .c-unseen, [hidden], [aria-hidden="true"]'
const SAID = '.c-q, .c-a'
/** WHY: as in Orca Chat (Orca 1.4.323): words without a match that keep coming are searched this often. */
const GROWS_MS = 120
const ALL = 'sc-find'
const ONE = 'sc-find-on'
/** WHY: the end of the thread fades out over this height, so a match there is not really seen. */
const FADE_PX = 24

export default function find(side) {
  const { el, text: t } = side.host
  const { thread } = side.transcript
  const { icon, iconButton } = side.kit
  side.add('icon', { id: 'find-before', path: 'm18 15-6-6-6 6' })
  side.add('icon', { id: 'find-next', path: 'm6 9 6 6 6-6' })
  side.add('icon', { id: 'find-close', path: 'M18 6 6 18M6 6l12 12' })

  const isOpen = () => bar.classList.contains('on')
  const tellOpen = () =>
    side.tabs.strip.querySelector('.f-find-open')?.setAttribute('aria-expanded', String(isOpen()))
  // WHY: a new side chat has nothing to find in, so its first screen stays without this button.
  side.add('strip', {
    id: 'find',
    order: 10,
    draw: (sub) =>
      !isDraft(sub.on) &&
      iconButton('search', t.find, () => (isOpen() ? close() : open()), {
        key: 'find',
        class: 'ic-btn f-find-open',
        title: `${t.find} (${MAC ? '⌘F' : 'Ctrl+F'})`,
        'aria-keyshortcuts': MAC ? 'Meta+F' : 'Control+F',
        'aria-expanded': String(isOpen()),
        // WHY: the focus stays where it was, so closing the bar gives it back to the question field.
        onmousedown: (ev) => ev.preventDefault(),
      }),
  })

  const kept = new WeakMap()
  let now = null
  let found = []
  let on = -1
  let holding = new Set()
  let asked = ''
  let back = null
  let later = null
  let watch = null
  let size = null
  const marks = {}

  const input = el('input', {
    class: 'f-find-input',
    type: 'text',
    placeholder: t.find,
    'aria-label': t.find,
    autocomplete: 'off',
    spellcheck: 'false',
    oninput: (ev) => !ev.isComposing && typed(),
    oncompositionend: () => typed(),
    onkeydown: (ev) => {
      if (ev.isComposing || ev.keyCode === 229) return
      const by = { Enter: ev.shiftKey ? -1 : 1, ArrowUp: -1, ArrowDown: 1 }[ev.key]
      if (!by) return
      ev.preventDefault()
      go(by)
    },
  })
  const count = el('span', { class: 'f-find-count', 'aria-live': 'polite' })
  const button = (name, label, onclick) =>
    el(
      'button',
      { class: 'f-find-btn', type: 'button', title: label, 'aria-label': label, onclick },
      icon(name, 12),
    )
  const before = button('find-before', t.findBefore, () => go(-1))
  const next = button('find-next', t.findNext, () => go(1))
  const line = () => el('span', { class: 'f-find-line' })
  const bar = el(
    'div',
    {
      class: 'f-find-bar',
      role: 'search',
      inert: true,
      onmousedown: (ev) => {
        if (ev.target.closest('button, input')) return
        ev.preventDefault()
        input.focus()
      },
    },
    input,
    count,
    line(),
    before,
    next,
    line(),
    button('find-close', t.findClose, () => close()),
  )
  thread.parentNode.append(bar)

  /** WHY: what stands in a block is read once and again only when it changed, so a key press costs one search in plain text. */
  let read = new WeakMap()
  function textOf(part) {
    if (read.has(part)) return read.get(part)
    const walk = document.createTreeWalker(part, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (x) =>
      x.nodeType === 1 && x.matches(CHROME) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    )
    const nodes = []
    let text = ''
    let block = null
    for (let x = walk.nextNode(); x; x = walk.nextNode()) {
      if (x.nodeType === 1) {
        // WHY: words on two lines are two words; no node holds this space.
        if (x.tagName === 'BR') text += ' '
        continue
      }
      const its = x.parentElement.closest(BLOCKS)
      if (block && its !== block) text += '\n'
      block = its
      nodes.push({ node: x, at: text.length })
      text += x.data
    }
    const got = { nodes, ...fold(text) }
    read.set(part, got)
    return got
  }
  const partsOf = (root) =>
    root.classList.contains('c-a') && root.children.length ? [...root.children] : [root]
  function partOf(node) {
    const at = node.nodeType === 1 ? node : node.parentElement
    const root = at?.closest(SAID)
    if (!root?.classList.contains('c-a')) return root ?? null
    let x = at
    while (x !== root && x.parentElement !== root) x = x.parentElement
    return x
  }

  const ruler = document.createRange?.()
  /** WHY: a `StaticRange` is not kept up by the page, so thousands of them do not slow an answer that grows. */
  function placeIn(part, [start, end]) {
    const { nodes } = part
    let i = part.i ?? 0
    while (i + 1 < nodes.length && nodes[i + 1].at <= start) i++
    part.i = i
    let j = i
    while (j + 1 < nodes.length && nodes[j + 1].at < end) j++
    // WHY: a match can begin or end with the space of a line break, beside the text of a node.
    const offset = ({ node, at }, to) => Math.max(0, Math.min(to - at, node.length))
    return new StaticRange({
      startContainer: nodes[i].node,
      startOffset: offset(nodes[i], start),
      endContainer: nodes[j].node,
      endOffset: offset(nodes[j], end),
    })
  }
  function rectOf({ place }) {
    ruler.setStart(place.startContainer, place.startOffset)
    ruler.setEnd(place.endContainer, place.endOffset)
    return ruler.getBoundingClientRect()
  }

  /** WHY: ranges in the registry of the page change nothing in an answer, so its blocks and the words coming in stay as they are. */
  function paint(name, list, priority) {
    const all = globalThis.CSS?.highlights
    if (!all) return
    // WHY: a second view of the page marks its own under the same name; only what was put here is taken away.
    if (all.get(name) === marks[name]) all.delete(name)
    if (!list.length) return
    const mark = new Highlight()
    for (const x of list) mark.add(x.place)
    mark.priority = priority
    marks[name] = mark
    all.set(name, mark)
  }
  let painted = 0
  /**
   * WHY: every mark is drawn again with each key, also far out of sight: 36 ms for a common letter in 50 questions. Only
   * those within a screen of the view are marked, and more when it moves half a screen.
   */
  function paintNear() {
    const { top, bottom, height } = thread.getBoundingClientRect()
    const near = new Map()
    for (const { part } of found) {
      if (near.has(part)) continue
      const b = part.getBoundingClientRect()
      near.set(part, b.bottom > top - height && b.top < bottom + height)
    }
    painted = thread.scrollTop
    paint(
      ALL,
      found.filter((x) => near.get(x.part)),
      1,
    )
  }
  const moved = () => {
    if (found.length && Math.abs(thread.scrollTop - painted) > thread.clientHeight / 2) paintNear()
  }
  const paintOne = () => paint(ONE, found[on] ? [found[on]] : [], 2)

  function search(word, fresh) {
    const was = found[on]
    found = []
    holding = new Set()
    for (const root of word ? thread.querySelectorAll(SAID) : [])
      for (const [n, part] of partsOf(root).entries()) {
        const text = textOf(part)
        text.i = 0
        for (const at of placesOf(text, word)) {
          found.push({ root, n, at: at[0], part, place: placeIn(text, at) })
          holding.add(part)
        }
      }
    // WHY: a long quote in a question shows its first lines only; a match below them could never be seen.
    if (found.some((x) => x.root !== x.part || x.root.firstElementChild)) found = found.filter(shows)
    on = !fresh && was?.root.isConnected ? sameAs(was) : firstSeen()
    asked = word
  }
  function shows(x) {
    const cut = x.place.startContainer.parentElement.closest('.c-quoted')
    return !cut || rectOf(x).top < cut.getBoundingClientRect().bottom
  }
  /** WHY: an answer that grows builds its last block anew, so the match is known by its place in the answer, not by its node. */
  function sameAs(was) {
    const there = found.findIndex(
      (x) => x.root === was.root && (x.n > was.n || (x.n === was.n && x.at >= was.at)),
    )
    if (there >= 0) return there
    const after = found.findIndex((x) => was.root.compareDocumentPosition(x.root) & 4)
    return after >= 0 ? after : found.length - 1
  }

  const view = () => {
    const b = thread.getBoundingClientRect()
    return { top: b.top, bottom: b.bottom - FADE_PX }
  }
  const under = (r, b) => r.left < b.right && r.right > b.left
  function seen(r) {
    const v = view()
    const b = bar.getBoundingClientRect()
    return r.top >= v.top && r.bottom <= v.bottom && !(under(r, b) && r.top < b.bottom)
  }
  function firstSeen() {
    const v = view()
    const gone = new Map()
    let below = -1
    for (const [i, x] of found.entries()) {
      if (!gone.has(x.part)) gone.set(x.part, x.part.getBoundingClientRect().bottom < v.top)
      if (gone.get(x.part)) continue
      const r = rectOf(x)
      if (r.bottom < v.top) continue
      if (seen(r)) return i
      if (below < 0 && r.top >= v.top) below = i
      if (r.top > v.bottom) break
    }
    return below < 0 ? found.length - 1 : below
  }
  function bring() {
    const x = found[on]
    if (!x) return
    for (let box = x.place.startContainer.parentElement; box !== x.root; box = box.parentElement) {
      if (box.scrollWidth <= box.clientWidth || !/auto|scroll/.test(getComputedStyle(box).overflowX)) continue
      const r = rectOf(x)
      const b = box.getBoundingClientRect()
      if (r.left < b.left || r.right > b.right) box.scrollLeft += (r.left + r.right - b.left - b.right) / 2
    }
    const r = rectOf(x)
    if (seen(r)) return
    const v = view()
    const b = bar.getBoundingClientRect()
    const middle = ((under(r, b) ? Math.max(v.top, b.bottom) : v.top) + v.bottom) / 2
    const last = thread.scrollHeight - thread.clientHeight
    const top = Math.min(Math.max(thread.scrollTop + (r.top + r.bottom) / 2 - middle, 0), last)
    if (Math.abs(top - thread.scrollTop) < 1) return
    // WHY: the user is taken to a match; an answer that grows below must not take them back to its end.
    now.stick = false
    thread.scrollTop = top
    moved()
  }

  function draw() {
    const cut = side.state.chats.get(now?.id)?.omitted
    const none = asked && !found.length
    const words = none ? (cut ? t.findNoneShown : t.findNone) : `${on + 1}/${found.length}`
    if (count._words !== words) {
      count._words = words
      count.title = none ? words : ''
      // WHY: a narrow panel has no room for the whole sentence beside the word being typed; its tip says it.
      count.replaceChildren(
        ...(none && cut
          ? [el('span', { class: 'f-find-long' }, words), el('span', { class: 'f-find-short' }, t.findNone)]
          : [words]),
      )
    }
    before.disabled = next.disabled = !found.length
    paintOne()
  }
  function again(fresh = false) {
    clearTimeout(later)
    later = null
    search(wordOf(input.value), fresh)
    paintNear()
    draw()
  }
  function typed() {
    kept.get(now).word = input.value
    again(true)
    bring()
  }
  function go(by) {
    if (!found.length) return
    on = (on + by + found.length) % found.length
    draw()
    bring()
  }

  function changed(list) {
    if (thread._of !== now) return follow()
    let soon = false
    let at = false
    for (const x of list) {
      const part = partOf(x.target)
      if (!part && !x.target.matches?.('.c-turns')) continue
      read.delete(part)
      at ||= holding.has(part) || [...x.removedNodes].some(holds)
      soon = true
    }
    // WHY: before the next frame is drawn, or a match in the block that was built anew would go dark for that frame.
    if (at) again()
    else if (soon) later ??= setTimeout(again, GROWS_MS)
  }
  const holds = (x) => holding.has(x) || (x.nodeType === 1 && found.some((y) => x.contains(y.part)))

  function show() {
    bar.classList.add('on')
    bar.inert = false
    tellOpen()
    if (typeof MutationObserver !== 'function') return
    watch ??= new MutationObserver(changed)
    watch.observe(thread, { subtree: true, childList: true, characterData: true })
    if (typeof ResizeObserver !== 'function') return
    size ??= new ResizeObserver(() => found.length && paintNear())
    size.observe(thread)
  }
  function hide() {
    bar.classList.remove('on')
    bar.inert = true
    tellOpen()
    watch?.disconnect()
    size?.disconnect()
    clearTimeout(later)
    later = null
    found = []
    on = -1
    holding = new Set()
    read = new WeakMap()
    paint(ALL, [], 1)
    paintOne()
  }
  /** WHY: as in Orca Chat the bar belongs to one chat: another tab has its own, and coming back finds it as it was left. */
  function follow() {
    const held = bar.contains(document.activeElement)
    now = thread._of ?? null
    back = null
    hide()
    if (now && kept.get(now)?.open) {
      input.value = kept.get(now).word
      show()
      again(true)
    } else if (held) side.composer.input.focus({ preventScroll: true })
  }
  function open() {
    if (side.now.open) side.menus.closePop(true)
    const from = document.activeElement
    if (now !== thread._of) follow()
    const was = kept.get(now)
    if (!was?.open) {
      back = from
      kept.set(now, { open: true, word: was?.word ?? '' })
      input.value = was?.word ?? ''
      show()
      again(true)
      bring()
    }
    input.focus({ preventScroll: true })
    input.select()
  }
  function close() {
    const at = document.activeElement
    const held = !at || at === document.body || bar.contains(at)
    kept.get(now).open = false
    hide()
    if (!held) return
    const there = back?.isConnected && side.shell.node.contains(back) && !back.closest('[hidden], [inert]')
    ;(there ? back : side.composer.input).focus({ preventScroll: true })
    back = null
  }

  thread.addEventListener('scroll', moved, { passive: true })
  side.on('tab', () => {
    if (now !== thread._of) follow()
  })
  document.addEventListener(
    'keydown',
    (ev) => {
      if (!side.now.shown || ev.defaultPrevented || ev.isComposing || ev.keyCode === 229) return
      const at = ev.target
      if (at !== document.body && !side.shell.node.contains(at)) return
      const chord =
        (MAC ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey) && !ev.altKey && !ev.shiftKey
      if (chord && ev.key.toLowerCase() === 'f' && thread._of) {
        ev.preventDefault()
        ev.stopPropagation()
        if (!ev.repeat) open()
      } else if (ev.key === 'Escape' && isOpen()) {
        // WHY: a list that is open closes first, also the one of the question field.
        const opens = at.getAttribute?.('aria-expanded') === 'true' && !at.classList.contains('f-find-open')
        if (side.now.open || opens) return
        ev.preventDefault()
        ev.stopPropagation()
        close()
      }
    },
    true,
  )
}
