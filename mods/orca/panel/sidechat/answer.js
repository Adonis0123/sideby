import { mdBlocks } from '../shared.js'
import { same } from './rules.js'

/** WHY: a sign in code is code. The fence the last line of `text` stands in, '' where it closes one, undefined outside code. */
function fenceAtEnd(text) {
  let fence = ''
  let inside = false
  for (const line of text.split('\n')) {
    inside = Boolean(fence)
    if (!fence) fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? ''
    else if (line.trim().startsWith(fence)) fence = ''
  }
  return inside || fence ? fence : undefined
}
/**
 * WHY: a mark whose other half is still on its way would show as a star or a backtick and then vanish. As in Orca Chat it
 * is closed for now, so words are bold from the start and none grows wider when the other half comes.
 */
function untilClosed(text) {
  const from = text.lastIndexOf('\n') + 1
  const fence = fenceAtEnd(text)
  const mark = text.slice(from).trim()
  if (fence !== undefined) return mark && fence.startsWith(mark) ? text.slice(0, from) : text
  const table = /(?:^|\n)((?:\|[^\n]*\n)*)(\|[^\n]*)?$/.exec(text)
  if (table?.[0].includes('|')) {
    const [, rows, last = ''] = table
    const head = rows.split('\n').length < 3
    if (head || last) return text.slice(0, text.length - last.length - (head ? rows.length : 0))
  }
  let line = text.slice(from)
  if (/^\s*(#{1,6}|[-*+>]|\d+[.)]|\*{1,2}|`{1,2}|_{1,2})\s*$/.test(line)) return text.slice(0, from)
  for (const mark of ['`', '**']) {
    if (line.replace(/`[^`]*`/g, '').split(mark).length % 2) continue
    const at = line.lastIndexOf(mark)
    line = line.slice(at + mark.length).trim() ? line.trimEnd() + mark : line.slice(0, at)
  }
  return text.slice(0, from) + line
}
/** WHY: what fades in as an answer grows: words, and links and code, which come as one piece. */
export const COMES = ['c-word-in', 'c-chip-in']
/** WHY: the pace and the fade of a growing answer in Orca Chat (Orca 1.4.323): each piece is shown over 350 ms. */
const REVEAL_MS = 350
const REVEAL_STEP_MS = 60
const FADE_MS = 300
/** WHY: a word is held until it is whole; text without spaces, such as Chinese, comes sign by sign. */
const ENDS_WORD = /[\s\u2e80-\ud7ff\uf900-\uffef]/
function wordEnd(text, at) {
  let end = Math.floor(at)
  while (end < text.length && !ENDS_WORD.test(text[end])) end++
  if (end < text.length) return end
  end = Math.floor(at)
  while (end > 0 && !ENDS_WORD.test(text[end - 1])) end--
  return end
}

export function createAnswer(side) {
  const { el } = side.host
  const { calm } = side.state

  /**
   * WHY: an answer comes in pieces of any size. As in Orca Chat each is shown word by word over a short time, and every
   * word fades in; what was there when the thread was opened or came back to (`atOnce`) is shown at once.
   */
  function takeAnswer(v, text, growing, atOnce) {
    const now = performance.now()
    const from = v.source
    v.source = text
    v.growing = growing
    if (from === undefined || atOnce || calm() || !text.startsWith(from)) {
      settle(v)
      v.shown = text.length
    } else if (text.length > from.length) v.arrivals.push({ from: from.length, to: text.length, at: now })
    if (v.shown < text.length) return step(v)
    draw(v, text, growing)
    if (from !== text || atOnce) v.length = v.answer.textContent.length
  }
  /** WHY: a fade starts again whenever its node is moved or hidden, so a word that has come keeps nothing of it. */
  function settle(v) {
    v.arrivals = []
    v.drawn = []
    for (const x of COMES.flatMap((c) => [...v.answer.querySelectorAll(`.${c}`)]))
      x.classList.remove(...COMES)
  }
  const settleAll = (s) => s?.turns.forEach(settle)
  function step(v) {
    const now = performance.now()
    if (v.stepping && now - v.stepped < Math.max(REVEAL_STEP_MS, v.pace ?? 0)) return
    v.stepped = now
    let at = v.arrivals[0]?.from ?? v.source.length
    let due = v.shown
    for (const x of v.arrivals) {
      const part = Math.min(1, (now - x.at) / REVEAL_MS)
      at += (x.to - x.from) * part
      if (part === 1) due = Math.max(due, x.to)
    }
    v.arrivals = v.arrivals.filter((x) => x.at + REVEAL_MS > now)
    // WHY: the user can turn motion off while words come in.
    const still = calm()
    if (still) settle(v)
    const shown = v.arrivals.length ? Math.max(due, wordEnd(v.source, at)) : v.source.length
    if (shown > v.shown) {
      v.shown = shown
      const all = shown === v.source.length
      draw(v, v.source.slice(0, shown), v.growing || !all, !still)
      if (still) v.length = v.answer.textContent.length
      else fade(v, now)
      if (side.transcript.thread._of?.stick) side.transcript.toEnd(false)
    }
    const behind = v.shown < v.source.length
    if (!behind) side.transcript.drawSoon()
    if (!behind || v.stepping) return
    v.stepping = true
    const tick = () => {
      if (v.shown >= v.source.length) v.stepping = false
      else {
        step(v)
        requestAnimationFrame(tick)
      }
    }
    requestAnimationFrame(tick)
  }
  /** WHY: the last block is built again with every step, so a word that is still coming in goes on from where it was. */
  function fade(v, now) {
    const total = v.answer.textContent.length
    v.drawn = v.drawn.filter((x) => now - x.at < FADE_MS)
    v.drawn.push({ at: now, from: Math.min(v.length, total) })
    v.length = total
    const walk = document.createTreeWalker(v.answer, NodeFilter.SHOW_TEXT)
    const fresh = []
    let start = total
    for (let n = walk.lastChild(); n && start > v.drawn[0].from; n = walk.previousNode()) {
      start -= n.length
      fresh.push([n, start])
    }
    for (const [text, at] of fresh) {
      if (text.parentElement.closest('.code-wrap, .c-word-in')) continue
      const whole = text.parentElement.closest('a, code')
      for (const x of v.drawn.toReversed()) {
        const cut = x.from - at
        if (cut >= text.length) continue
        let word = whole
        if (!whole) {
          const part = cut > 0 ? text.splitText(cut) : text
          word = el('span', { class: 'c-word-in' })
          part.replaceWith(word)
          word.append(part)
        } else whole.classList.add('c-chip-in')
        word.style.animationDelay = `${Math.round(x.at - now)}ms`
        if (cut <= 0) break
      }
    }
  }

  const blocksOf = (text, growing) => mdBlocks(growing ? untilClosed(text) : text)
  function putAnswer(v, text, growing) {
    const now = `${growing} ${text.length}`
    if (v.text === text && v.now === now) return
    v.text = text
    v.now = now
    const next = blocksOf(text, growing)
    let i = 0
    while (i < next.length && i < v.blocks.length && same(next[i], v.blocks[i].block)) i++
    const held = v.blocks[i]
    const b = next[i]
    // WHY: a long code block is one text; adding to it costs the same at its end as at its start. Its buttons stay as they
    // are, also when its closing fence takes a line end back.
    if (held && b?.type === 'code' && held.block.type === 'code' && held.block.lang === b.lang) {
      const code = held.node.querySelector('pre code')
      const more = b.text.startsWith(held.block.text) && b.text.slice(held.block.text.length)
      if (more === false) code.textContent = b.text
      else if (code.lastChild) code.lastChild.appendData(more)
      else code.append(more)
      held.block.text = b.text
      i++
    }
    for (const old of v.blocks.splice(i)) old.node.remove()
    for (; i < next.length; i++) {
      const block = { block: next[i], node: side.code.blockNode(v, next[i]) }
      v.blocks.push(block)
      v.answer.append(block.node)
    }
  }
  /** WHY: a feature can draw answers its own way; `comes` is said when what is new fades in. */
  let draw = putAnswer
  const drawWith = (its) => {
    draw = its
  }
  return { blocksOf, takeAnswer, settleAll, drawWith }
}
