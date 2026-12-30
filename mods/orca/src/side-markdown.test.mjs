import { assert, test } from 'orca/testing'
import { createDraw } from '../panel/sidechat/features/markdown/draw.js'

class Box {
  constructor(tag, attrs, kids) {
    Object.assign(this, { tag, attrs: attrs ?? {}, style: {}, kids: [], classList: { add() {} } })
    this.append(...kids)
  }
  append(...items) {
    for (const x of items.flat(9)) {
      if (x === null || x === undefined || x === false) continue
      if (x instanceof Box) x.parent = this
      this.kids.push(x)
    }
  }
  remove() {
    this.parent?.kids.splice(this.parent.kids.indexOf(this), 1)
  }
  querySelector() {
    const text = { data: this.words, appendData: (more) => this.kids.push(more) }
    return { firstChild: text }
  }
  all() {
    return this.kids.flatMap((x) => (x instanceof Box ? [x, ...x.all()] : []))
  }
  toString() {
    const attrs = Object.entries(this.attrs).filter(([, v]) => typeof v !== 'function' && v !== null)
    return `<${this.tag} ${JSON.stringify(attrs)}>${this.kids.join('')}</${this.tag}>`
  }
  get words() {
    return this.kids.map((x) => (x instanceof Box ? x.words : x)).join('')
  }
}
const el = (tag, attrs, ...kids) => new Box(tag, attrs, kids)
const opened = []
const side = {
  host: { el, openLink: (href) => opened.push(href), text: { callouts: {} } },
  kit: { icon: () => null },
  code: { blockNode: (_v, b) => el('pre', { lang: b.lang }, b.text) },
}
const drawn = (...steps) => {
  const draw = createDraw(side)
  const v = { answer: el('div') }
  for (const [i, text] of steps.entries()) draw(v, text, i < steps.length - 1)
  return v.answer
}

test('HTML in an answer is shown as the characters it is, and a picture is not loaded', () => {
  const text =
    'a <img src=x onerror=alert(1)> b\n\n<script>alert(1)</script>\n\n![p](https://example.com/p.png)'
  const answer = drawn(text)
  assert.deepEqual(
    answer.all().map((x) => x.tag),
    ['p', 'p', 'p', 'a'],
  )
  assert.match(answer.words, /a <img src=x onerror=alert\(1\)> b<script>alert\(1\)<\/script>p/)
})

test('only web and mail addresses become links; any other keeps its words', () => {
  const answer = drawn(
    '[a](javascript:alert(1)) [b](java&#115;cript:alert(1)) [c](data:text/html,x) [d](file:///x) <javascript:alert(1)> [e]\n\n[e]: JaVaScRiPt:alert(1)\n\n[f](https://example.com/f) g@example.com',
  )
  const links = answer.all().filter((x) => x.tag === 'a')
  assert.deepEqual(
    links.map((x) => x.attrs.href),
    ['https://example.com/f', 'mailto:g@example.com'],
  )
  assert.match(answer.words, /^a b c d javascript:alert\(1\) e/)
  let stopped = 0
  const press = { button: 1, preventDefault: () => stopped++ }
  links[0].attrs.onclick(press)
  links[0].attrs.onauxclick(press)
  assert.deepEqual([stopped, opened], [2, ['https://example.com/f', 'https://example.com/f']])
})

test('a line that looked like a list while it grew ends as the text it is', () => {
  const text = '    cont\n2. d\n```'
  const steps = Array.from(text, (_, i) => text.slice(0, i + 1))
  assert.equal(String(drawn(...steps, text)), String(drawn(text)))
})
