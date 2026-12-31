/** WHY: the text quotes pages nobody vetted, so only these open; the parser keeps every address, `javascript:` too. */
export function safeHref(address) {
  try {
    const url = new URL(address)
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

/**
 * WHY: raw HTML stays the characters it is and is never made into elements. Two things are read, as in Orca Chat: a line
 * break, since a table cell has no other way to have one, and a comment, which shows nothing.
 */
export const htmlAs = (html) =>
  /^<br\s*\/?>$/i.test(html.trim()) ? 'break' : /^\s*(<!--[\s\S]*?-->\s*)+$/.test(html) ? 'nothing' : 'text'

const INDENT = /^(?:\s*(?:>|(?:[-*+]|\d{1,9}[.)])(?=\s)))*\s*/
const FENCE = /^(`{3,}(?=[^`]*$)|~{3,})/
/** WHY: a sign in code is code: the fence the last line stands in, and whether that line is the one that opens it. */
function fenceAtEnd(lines) {
  let fence = ''
  let opens = false
  let inside = false
  for (const line of lines) {
    opens = false
    inside = Boolean(fence)
    if (fence) {
      const bare = line.replace(/^[\s>]*/, '').trimEnd()
      if (bare.startsWith(fence) && bare.replaceAll(fence[0], '') === '') fence = ''
    } else {
      fence = FENCE.exec(line.replace(INDENT, ''))?.[1] ?? ''
      opens = Boolean(fence)
    }
  }
  return inside || fence ? { fence, opens } : null
}
/** WHY: what the last line still is only in part: a mark alone, a task's box, a callout's name, an address for further up. */
const UNDECIDED = [
  /^[\s>]*(?:#{1,6}|[+>]|\d{1,9}[.)]?|[-*_=~`]{1,3})\s*$/,
  /^[\s>]*(?:[-*+]|\d{1,9}[.)]) \[[ xX]?\]?\s*$/,
  /^[\s>]*\[![a-z]*\]?$/i,
  /^ {0,3}\[[^\]]+\]:/,
]
/** WHY: half a picture, the first signs of bold or code, the words of a link before its address. */
const HALF = /(?:!\[[^\]\n]*(?:\]\([^)\s]*|\]?)|(?<!\\)[*_~`]+|(?<=\[[^\]\n]*)\])$/
/**
 * WHY: the end of a growing answer that would be drawn as one thing and turn into another with its next signs is held
 * back until it is told apart, and so are a fence with its language, the head of a table and half a picture. `code`: it
 * ends inside code, where a mark is a character like any other.
 */
export function untilClear(text) {
  const lines = text.split('\n')
  const last = lines.at(-1)
  const before = text.slice(0, text.length - last.length)
  const code = fenceAtEnd(lines)
  if (code) {
    const mark = last.replace(/^[\s>]*/, '').trimEnd()
    return { text: code.opens || (mark && code.fence.startsWith(mark)) ? before : text, code: !code.opens }
  }
  if (UNDECIDED.some((x) => x.test(last))) return { text: before }
  if (!/^[\s>]*\|/.test(last || lines.at(-2) || '')) {
    // WHY: the end alone is looked at; over a long text these would cost more than drawing it.
    const at = Math.max(0, text.length - 300)
    return { text: text.slice(0, at) + text.slice(at).replace(HALF, '') }
  }
  let from = lines.length - 1
  while (from > 0 && /^[\s>]*\|/.test(lines[from - 1])) from--
  const rows = lines.length - 1 - from
  return { text: rows < 2 ? lines.slice(0, from).concat('').join('\n') : before }
}

/** WHY: numbers wider than two digits would stand outside the list, so it moves in by one digit each, as in Orca Chat. */
export function numberRoom(list) {
  let next = list.start ?? 1
  let widest = 0
  for (const item of list.children) {
    const number = item.number ?? next
    widest = Math.max(widest, String(number).length)
    next = number + 1
  }
  return widest > 2 ? `${widest - 2}ch` : ''
}

/** WHY: people and agents often title a part with a bold line alone; it gets the room of a heading. */
export function isBoldLine(paragraph) {
  const kids = paragraph.children.filter((x) => x.type !== 'text' || x.value.trim())
  return kids.length === 1 && kids[0].type === 'strong'
}

/** WHY: a block with the same characters can mean something else once an address further down is known. */
export function meaningOf(node) {
  if (node.type.endsWith('Reference')) return ` ${node.type} ${node.identifier}`
  return node.children?.map(meaningOf).join('') ?? ''
}
export function definitionsOf(node, found = new Map()) {
  if (node.type === 'definition' && !found.has(node.identifier)) found.set(node.identifier, node.url)
  for (const kid of node.children ?? []) definitionsOf(kid, found)
  return found
}

/**
 * WHY: hundreds of quotes or lists begun on one line take the parser seconds, and nobody reads them: such a line is said
 * to be plain text.
 */
const TOO_DEEP = /^([ \t]*)(?=(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))){60})/gm
export const sourceOf = (answer) => answer.replace(/\r\n?/g, '\n').replace(TOO_DEEP, '$1\\')
