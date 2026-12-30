/** WHY: Orca Chat's own limits: a colour is a node of its own, so only the start of very long code gets them. */
const MOST = 50_000
const LONGEST_LINE = 20_000
const PIECE = 2_000
/** WHY: colours take their turn between frames, as in Orca Chat, so typing and scrolling never wait for them. */
const AT_ONCE_MS = 4
const TURN_MS = 6
const TRIES = 3
const TRY_AGAIN_MS = 2_000
const PLAIN = ['', 'ansi', 'plain', 'plaintext', 'text', 'txt']

/** WHY: the one thing kept for the whole page: the highlighter is one WebAssembly module, and it holds nothing of a user. */
let highlighter = null
let loading = null
let tries = 0
let failedAt = 0

async function read() {
  const at = '../../../vendor/highlights/'
  const wasm = async () => {
    const got = await fetch(new URL(`${at}highlights.wasm`, import.meta.url))
    if (!got.ok) throw new Error(String(got.status))
    return WebAssembly.compile(await got.arrayBuffer())
  }
  const [core, light, dark, module] = await Promise.all([
    import('../../../vendor/highlights/core.js'),
    import('../../../vendor/highlights/themes/light-plus.js'),
    import('../../../vendor/highlights/themes/dark-plus.js'),
    wasm(),
  ])
  core.init(module)
  // WHY: every sign carries the colour of both themes and the style sheet takes one, so a change of Orca's theme needs no script.
  const options = {
    themes: { light: light.default, dark: dark.default },
    defaultColor: false,
    tokenizeMaxLineLength: LONGEST_LINE,
  }
  const plain = core.codeToTokens('x', { ...options, lang: 'text' }).tokens[0][0].htmlStyle
  return { core, options, plain }
}
/** WHY: code that gets no colours is plain text, as it was before; nobody is told. */
function load() {
  if (highlighter || (!loading && (tries >= TRIES || Date.now() - failedAt < TRY_AGAIN_MS))) return
  loading ??= read().then(
    (got) => {
      highlighter = got
    },
    () => {
      tries++
      failedAt = Date.now()
      loading = null
    },
  )
  return loading
}

function nodesOf(line, tokens) {
  const out = []
  let end = 0
  for (const token of tokens) {
    const words = line.slice(token.offset, token.offset + token.content.length)
    end = token.offset + words.length
    // WHY: what has the theme's plain colour takes the one of the block, as in Orca Chat.
    const colours = Object.entries(token.htmlStyle ?? {}).filter(([k, v]) => highlighter.plain[k] !== v)
    if (!colours.length || !words.trim()) {
      if (out.at(-1)?.nodeType === 3) out.at(-1).appendData(words)
      else out.push(document.createTextNode(words))
      continue
    }
    const node = document.createElement('span')
    node.className = 'f-markdown-t'
    for (const [name, value] of colours) node.style.setProperty(name, value)
    node.textContent = words
    out.push(node)
  }
  if (end < line.length) out.push(document.createTextNode(line.slice(end)))
  return out
}

export function createColours() {
  /** WHY: the last one is taken first: what came last stands lowest, where the user reads. */
  const waiting = []
  let planned = false

  function turn(ms) {
    planned = false
    const end = performance.now() + ms
    while (waiting.length && performance.now() < end) {
      const paint = waiting.at(-1)
      if (paint.step()) waiting.splice(waiting.indexOf(paint), 1)
    }
    if (waiting.length) plan()
  }
  function plan(now) {
    if (planned) return
    planned = true
    if (now) queueMicrotask(() => turn(AT_ONCE_MS))
    else setTimeout(() => turn(TURN_MS), 0)
  }

  /** WHY: code is plain at once and gets its colours, from its start, when its turn comes. `box` holds one text node. */
  return function paint(box, name) {
    const key = name.trim().toLowerCase()
    const lang = ['ets', 'arkts'].includes(key) ? 'typescript' : key
    let rest = box.firstChild
    let text = rest?.data ?? ''
    let at = 0
    let lineStart = 0
    let lastLine = []
    let live = null
    let whole = false
    let gone = PLAIN.includes(lang)

    const free = () => {
      live?.dispose()
      live = null
    }
    function plain() {
      free()
      gone = true
      box.textContent = text
      rest = box.firstChild
    }
    function step() {
      const end = Math.min(text.length, MOST)
      if (gone || at >= end) {
        if (gone || whole) free()
        return true
      }
      try {
        if (!highlighter.core.isSupportedLanguage(lang)) {
          gone = true
          return true
        }
        live ??= new highlighter.core.LiveTokenizer({ ...highlighter.options, lang, code: '' })
        let to = Math.min(end, at + PIECE)
        if (to < end) {
          const line = text.lastIndexOf('\n', to - 1) + 1
          if (line > at) to = line
          else if (/[\ud800-\udbff]/.test(text[to - 1])) to++
        }
        const row = live.lineCount - 1
        const from = { line: row, character: live.getLineLength(row) }
        live.applyEdits([{ range: { start: from, end: from }, newText: text.slice(at, to) }])
        for (const x of lastLine) x.remove()
        const out = []
        const lines = text.slice(lineStart, to).split('\n')
        for (const [i, line] of lines.entries()) {
          if (i) out.push(document.createTextNode('\n'))
          lastLine = nodesOf(line, live.getLineTokens(row + i).tokens)
          out.push(...lastLine)
        }
        lineStart = to - lines.at(-1).length
        rest.before(...out)
        rest.data = text.slice(to)
        at = to
      } catch {
        plain()
        return true
      }
      return false
    }
    const self = { step }
    function want() {
      if (gone) return
      if (!waiting.includes(self)) waiting.push(self)
      if (highlighter) plan(true)
      else void load()?.then(() => (highlighter ? plan() : waiting.splice(0)))
    }
    want()

    return {
      put(next) {
        if (next === text) return
        // WHY: colours go on only from where their tokenizer stands; one that was given back begins again.
        if (next.startsWith(text) && (live || !at)) rest.appendData(next.slice(text.length))
        else {
          free()
          at = 0
          lineStart = 0
          lastLine = []
          box.textContent = next
          rest = box.firstChild ?? box.appendChild(document.createTextNode(''))
        }
        text = next
        want()
      },
      /** WHY: a block that still grows keeps its tokenizer, 448 KB each; one that is whole gives it back. */
      end() {
        whole = true
        if (at >= Math.min(text.length, MOST)) free()
      },
      drop() {
        gone = true
        free()
      },
    }
  }
}
