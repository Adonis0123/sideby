import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker.mjs'

let caseSeq = 0
let activeCleanup = null

afterEach(() => {
  if (activeCleanup) {
    activeCleanup()
    activeCleanup = null
  }
  assert.deepEqual(refused.splice(0), [], 'values Orca refuses, and the request with them')
})

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function flushMicrotasks(n = 8) {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

function makeFakeClock() {
  let now = 0
  let nextId = 1
  const timers = new Map()
  return {
    setTimeout(fn, ms = 0) {
      const id = nextId++
      timers.set(id, { fn, at: now + Math.max(0, Number(ms) || 0) })
      return id
    },
    clearTimeout(id) {
      timers.delete(id)
    },
    advance(ms) {
      const target = now + ms
      while (true) {
        let pickId = null
        let pick = null
        for (const [id, t] of timers) {
          if (t.at <= target && (!pick || t.at < pick.at)) {
            pickId = id
            pick = t
          }
        }
        if (!pick) break
        timers.delete(pickId)
        now = pick.at
        pick.fn()
      }
      now = target
    },
    clearAll() {
      timers.clear()
    },
  }
}

class FakeNode {
  constructor(nodeType) {
    this.nodeType = nodeType
    this.parentNode = null
    this.childNodes = []
  }
  get firstChild() {
    return this.childNodes[0] || null
  }
  get nextSibling() {
    const kin = this.parentNode?.childNodes || []
    return kin[kin.indexOf(this) + 1] || null
  }
  get isConnected() {
    return Boolean(this.parentNode)
  }
  remove() {
    if (!this.parentNode) return
    const i = this.parentNode.childNodes.indexOf(this)
    if (i >= 0) this.parentNode.childNodes.splice(i, 1)
    this.parentNode = null
  }
}

class FakeText extends FakeNode {
  constructor(text) {
    super(3)
    this._text = String(text)
  }
  get textContent() {
    return this._text
  }
  set textContent(v) {
    this._text = String(v ?? '')
  }
  get nodeName() {
    return '#text'
  }
  get data() {
    return this._text
  }
  set data(v) {
    this._text = String(v)
  }
}

function matchesSimple(el, part) {
  const tokens = part.match(/(?:[.#]?[a-zA-Z0-9_-]+|\[[^\]]+\])/g) || []
  for (const tok of tokens) {
    if (tok.startsWith('.')) {
      if (!el.classList.contains(tok.slice(1))) return false
    } else if (tok.startsWith('#')) {
      if (el.getAttribute('id') !== tok.slice(1)) return false
    } else if (tok.startsWith('[')) {
      const m = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(tok)
      if (!m) return false
      const val = el.getAttribute(m[1])
      if (m[2] !== undefined ? val !== m[2] : val === null) return false
    } else if (el.tagName.toLowerCase() !== tok.toLowerCase()) {
      return false
    }
  }
  return tokens.length > 0
}

function matchesSelector(el, sel) {
  for (const raw of sel.split(',')) {
    const parts = raw.trim().split(/\s+/).filter(Boolean)
    if (!parts.length) continue
    if (!matchesSimple(el, parts[parts.length - 1])) continue
    let cur = el.parentNode
    let idx = parts.length - 2
    while (idx >= 0 && cur) {
      if (cur instanceof FakeElement && matchesSimple(cur, parts[idx])) idx--
      cur = cur.parentNode
    }
    if (idx < 0) return true
  }
  return false
}

class FakeClassList {
  constructor(el) {
    this._el = el
    this._set = new Set()
  }
  _syncFrom(str) {
    this._set = new Set(
      String(str || '')
        .split(/\s+/)
        .filter(Boolean),
    )
  }
  add(...names) {
    for (const n of names) if (n) this._set.add(n)
  }
  remove(...names) {
    for (const n of names) this._set.delete(n)
  }
  toggle(name, force) {
    if (force === undefined) {
      if (this._set.has(name)) {
        this._set.delete(name)
        return false
      }
      this._set.add(name)
      return true
    }
    if (force) this._set.add(name)
    else this._set.delete(name)
    return Boolean(force)
  }
  contains(name) {
    return this._set.has(name)
  }
  toString() {
    return [...this._set].join(' ')
  }
  get 0() {
    return [...this._set][0]
  }
}

class FakeElement extends FakeNode {
  constructor(tag) {
    super(1)
    this.tagName = String(tag).toUpperCase()
    this.attrs = new Map()
    this.listeners = new Map()
    this.style = { cssText: '', setProperty() {}, getPropertyValue: () => '' }
    this.dataset = {}
    this.classList = new FakeClassList(this)
    this.hidden = false
    this.disabled = false
    this.value = ''
    this.scrollTop = 0
    this.scrollHeight = 400
    this.clientWidth = 800
    this.clientHeight = 600
    this.offsetWidth = 80
    this.offsetLeft = 0
  }
  get className() {
    return this.classList.toString()
  }
  set className(v) {
    this.classList._syncFrom(v)
  }
  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('')
  }
  set textContent(v) {
    for (const c of this.childNodes) c.parentNode = null
    this.childNodes = v === '' || v === null || v === undefined ? [] : [new FakeText(String(v))]
    for (const c of this.childNodes) c.parentNode = this
  }
  get nodeName() {
    return this.tagName
  }
  get children() {
    return this.childNodes.filter((c) => c instanceof FakeElement)
  }
  get attributes() {
    const all = new Map(this.attrs)
    if (this.className) all.set('class', this.className)
    return [...all].map(([name, value]) => ({ name, value }))
  }
  get nextElementSibling() {
    const kin = this.parentNode?.children ?? []
    return kin[kin.indexOf(this) + 1] ?? null
  }
  get previousElementSibling() {
    const kin = this.parentNode?.children ?? []
    return kin[kin.indexOf(this) - 1] ?? null
  }
  hasAttribute(k) {
    return this.getAttribute(k) !== null
  }
  insertBefore(child, at) {
    child.remove()
    child.parentNode = this
    this.childNodes.splice(at ? this.childNodes.indexOf(at) : this.childNodes.length, 0, child)
    return child
  }
  appendChild(child) {
    child.remove()
    child.parentNode = this
    this.childNodes.push(child)
    return child
  }
  append(...items) {
    for (const item of items) {
      if (item instanceof FakeNode) this.appendChild(item)
      else this.appendChild(new FakeText(String(item)))
    }
  }
  replaceChildren(...items) {
    for (const c of this.childNodes) c.parentNode = null
    this.childNodes = []
    this.append(...items)
  }
  setAttribute(k, v) {
    const val = String(v)
    if (k === 'class') this.className = val
    else if (k === 'hidden') this.hidden = true
    else if (k === 'disabled') this.disabled = true
    this.attrs.set(k, val)
  }
  getAttribute(k) {
    if (k === 'class') return this.className
    return this.attrs.has(k) ? this.attrs.get(k) : null
  }
  removeAttribute(k) {
    if (k === 'hidden') this.hidden = false
    if (k === 'disabled') this.disabled = false
    this.attrs.delete(k)
  }
  addEventListener(type, fn) {
    let list = this.listeners.get(type)
    if (!list) {
      list = []
      this.listeners.set(type, list)
    }
    list.push(fn)
  }
  click(detail = 0) {
    if (this.disabled) return
    const ev = {
      target: this,
      currentTarget: this,
      detail,
      stopped: false,
      preventDefault() {},
      stopPropagation() {
        this.stopped = true
      },
    }
    let cur = this
    while (cur) {
      for (const fn of cur.listeners?.get('click') || []) fn(ev)
      if (ev.stopped) break
      cur = cur.parentNode
    }
  }
  cloneNode() {
    const copy = new FakeElement(this.tagName)
    for (const { name, value } of this.attributes) copy.setAttribute(name, value)
    return copy
  }
  contains(node) {
    let cur = node
    while (cur) {
      if (cur === this) return true
      cur = cur.parentNode
    }
    return false
  }
  closest(sel) {
    let cur = this
    while (cur) {
      if (cur instanceof FakeElement && matchesSelector(cur, sel)) return cur
      cur = cur.parentNode
    }
    return null
  }
  querySelectorAll(sel) {
    const out = []
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c instanceof FakeElement) {
          if (matchesSelector(c, sel)) out.push(c)
          walk(c)
        }
      }
    }
    walk(this)
    return out
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null
  }
  getBoundingClientRect() {
    return { left: 10, top: 10, right: 110, bottom: 38, width: 100, height: 28 }
  }
  after(node) {
    this.parentNode.insertBefore(node, this.nextSibling)
  }
  focus() {}
  scrollIntoView() {}
  scrollTo() {}
  getAnimations() {
    return []
  }
}

const refused = []
const notJson = (x, at = '') =>
  x && typeof x === 'object'
    ? Object.entries(x).flatMap(([k, v]) => notJson(v, `${at}.${k}`))
    : x === null || ['string', 'boolean'].includes(typeof x) || Number.isFinite(x)
      ? []
      : [at]
async function mountPanel(requestHandler, itsStorage, slowMs = 0, itsOrca) {
  const clock = makeFakeClock()
  const intervals = []
  const heard = new Map()
  const prev = {
    orca: globalThis.orca,
    document: globalThis.document,
    window: globalThis.window,
    Node: globalThis.Node,
    localStorage: globalThis.localStorage,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    getComputedStyle: globalThis.getComputedStyle,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    ResizeObserver: globalThis.ResizeObserver,
    MutationObserver: globalThis.MutationObserver,
    matchMedia: globalThis.matchMedia,
    location: globalThis.location,
  }

  const root = new FakeElement('div')
  root.setAttribute('id', 'app')
  const docEl = new FakeElement('html')
  const body = new FakeElement('body')
  body.appendChild(root)
  docEl.appendChild(body)

  const docListeners = new Map()
  const fakeDoc = {
    documentElement: docEl,
    body,
    activeElement: null,
    getElementById(id) {
      return id === 'app' ? root : null
    },
    createElement(tag) {
      return new FakeElement(tag)
    },
    createElementNS(_ns, tag) {
      return new FakeElement(tag)
    },
    createTextNode(t) {
      return new FakeText(t)
    },
    addEventListener(type, fn) {
      let list = docListeners.get(type)
      if (!list) {
        list = []
        docListeners.set(type, list)
      }
      list.push(fn)
    },
  }

  const storage = new Map([['sideby.orcaPanel.lang', 'en']])
  const windowListeners = new Map()
  globalThis.Node = FakeNode
  globalThis.document = fakeDoc
  globalThis.window = {
    innerWidth: 800,
    innerHeight: 600,
    addEventListener(type, fn) {
      const list = windowListeners.get(type) ?? []
      list.push(fn)
      windowListeners.set(type, list)
    },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getSelection: () => '',
  }
  globalThis.localStorage = itsStorage ?? {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
  }
  globalThis.requestAnimationFrame = (fn) => clock.setTimeout(fn, 0)
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '', backgroundColor: '' })
  globalThis.setTimeout = (fn, ms) => clock.setTimeout(fn, ms)
  globalThis.clearTimeout = (id) => clock.clearTimeout(id)
  globalThis.setInterval = (fn, ms) => {
    const every = { id: 0 }
    const arm = () => {
      every.id = clock.setTimeout(() => {
        arm()
        fn()
      }, ms)
    }
    arm()
    intervals.push(every)
    return every
  }
  globalThis.clearInterval = (every) => every && clock.clearTimeout(every.id)
  globalThis.ResizeObserver = undefined
  globalThis.MutationObserver = undefined
  globalThis.matchMedia = () => ({ matches: true, addEventListener() {} })

  globalThis.orca = {
    locale: 'en',
    on() {},
    plugin: {
      on(name, fn) {
        heard.set(name, fn)
      },
      // WHY: Orca takes only JSON (`z.json()`), and refuses the whole request for one value that is `undefined`.
      request(name, input, ...more) {
        if (input !== undefined) refused.push(...notJson(input).map((at) => `${name}${at}`))
        return requestHandler(name, input, ...more)
      },
    },
  }
  // WHY: a spread would read `locale` once; it has to change while the panel runs.
  Object.defineProperties(globalThis.orca, Object.getOwnPropertyDescriptors(itsOrca?.(clock) ?? {}))

  activeCleanup = () => {
    clock.clearAll()
    for (const every of intervals) clock.clearTimeout(every.id)
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  }

  const started = import(`../panel/app.js?case=${++caseSeq}`)
  // WHY: the panel waits for its settings before it draws anything.
  let up = !slowMs
  void started.finally(() => (up = true)).catch(() => {})
  while (!up) {
    await new Promise((r) => setImmediate(r))
    clock.advance(slowMs)
  }
  await started
  await flushMicrotasks(12)
  return { root, clock, heard, docListeners, windowListeners }
}

function makeBaseResponses() {
  return {
    bootstrap: {
      meta: { accounts: 2, totalSessions: 2 },
      workspacePath: '/work/demo',
      snapshot: {
        sessions: [],
        error: null,
        orcaChat: {
          supported: true,
          agyAccountCount: 2,
          target: { mode: 'auto', value: 'auto', resolvedLabel: 'agy:one', label: 'Auto' },
          options: [
            { value: 'agy:one', ref: 'agy:one', label: 'agy:one', remainingPercent: 90, autoPicked: true },
            { value: 'agy:two', ref: 'agy:two', label: 'agy:two', remainingPercent: 80, autoPicked: false },
          ],
        },
      },
    },
    'history.list': {
      ok: true,
      rows: [
        {
          key: 'claude:a\u0000sess-a',
          sessionId: 'sess-a',
          account: 'claude:a',
          accountLabel: 'claude:a',
          family: 'claude',
          title: 'Session A',
          updatedAt: Date.now() - 1000,
        },
        {
          key: 'claude:b\u0000sess-b',
          sessionId: 'sess-b',
          account: 'claude:b',
          accountLabel: 'claude:b',
          family: 'claude',
          title: 'Session B',
          updatedAt: Date.now() - 2000,
        },
      ],
      total: 2,
      hasMore: false,
    },
    'history.projects': { ok: true, projects: [] },
  }
}

test('loadEarlierMessages ignores stale success, error, rejection, and loading cleanup after switching sessions', async () => {
  const base = makeBaseResponses()
  const earlierA = deferred()
  const showB = deferred()
  const earlierA2 = deferred()
  const earlierA3 = deferred()
  const earlierA4 = deferred()
  let earlierACall = 0

  const { root, clock } = await mountPanel(async (method, params) => {
    if (method in base) return base[method]
    if (method === 'history.show') {
      if (params.sessionId === 'sess-a' && params.before === undefined) {
        return {
          ok: true,
          session: {
            key: 'claude:a\u0000sess-a',
            sessionId: 'sess-a',
            account: 'claude:a',
            title: 'Session A',
          },
          messages: [{ role: 'user', text: 'A-latest' }],
          total: 2,
          before: 1,
        }
      }
      if (params.sessionId === 'sess-a' && params.before === 1) {
        earlierACall++
        if (earlierACall === 1) return earlierA.promise
        if (earlierACall === 2) return earlierA2.promise
        if (earlierACall === 3) return earlierA3.promise
        return earlierA4.promise
      }
      if (params.sessionId === 'sess-b') {
        return showB.promise
      }
    }
    return { ok: true }
  })

  const rowA = () => root.querySelector('.s-row[data-key="claude:a\u0000sess-a"]')
  const rowB = () => root.querySelector('.s-row[data-key="claude:b\u0000sess-b"]')
  const toastEl = root.querySelector('.sb-toast')

  rowA().click()
  await flushMicrotasks()
  assert.match(root.querySelector('.sb-reader-pane').textContent, /A-latest/)

  root.querySelector('.load-earlier').click()
  await flushMicrotasks()
  assert.equal(earlierACall, 1)

  rowB().click()
  await flushMicrotasks()
  clock.advance(180)
  assert.equal(root.querySelector('.sb-reader-pane').querySelector('.sk-line') !== null, true)

  earlierA.resolve({
    ok: true,
    messages: [{ role: 'user', text: 'A-stale-earlier' }],
    before: undefined,
  })
  await flushMicrotasks()

  assert.doesNotMatch(root.querySelector('.sb-reader-pane').textContent, /A-stale-earlier/)
  assert.equal(root.querySelector('.sb-reader-pane').querySelector('.sk-line') !== null, true)

  showB.resolve({
    ok: true,
    session: { key: 'claude:b\u0000sess-b', sessionId: 'sess-b', account: 'claude:b', title: 'Session B' },
    messages: [{ role: 'user', text: 'B-latest' }],
    total: 1,
    before: undefined,
  })
  await flushMicrotasks()
  assert.match(root.querySelector('.sb-reader-pane').textContent, /B-latest/)
  assert.doesNotMatch(root.querySelector('.sb-reader-pane').textContent, /A-stale-earlier/)

  rowA().click()
  await flushMicrotasks()
  root.querySelector('.load-earlier').click()
  await flushMicrotasks()
  assert.equal(earlierACall, 2)

  rowB().click()
  await flushMicrotasks()
  earlierA2.resolve({ ok: false, error: 'Stale A error' })
  await flushMicrotasks()
  assert.equal(toastEl.classList.contains('show'), false)
  assert.notEqual(toastEl.textContent, 'Stale A error')

  rowA().click()
  await flushMicrotasks()
  root.querySelector('.load-earlier').click()
  await flushMicrotasks()
  assert.equal(earlierACall, 3)

  rowB().click()
  await flushMicrotasks()
  earlierA3.reject(new Error('Stale A network reject'))
  await flushMicrotasks()
  assert.equal(toastEl.classList.contains('show'), false)
  assert.notEqual(toastEl.textContent, 'Stale A network reject')

  rowA().click()
  await flushMicrotasks()
  rowB().click()
  await flushMicrotasks()
  assert.match(root.querySelector('.sb-reader-pane').textContent, /B-latest/)
  assert.doesNotMatch(root.querySelector('.sb-reader-pane').textContent, /A-stale-earlier/)

  rowA().click()
  await flushMicrotasks()
  root.querySelector('.load-earlier').click()
  await flushMicrotasks()
  assert.equal(earlierACall, 4)
  earlierA4.resolve({
    ok: true,
    messages: [{ role: 'user', text: 'A-real-earlier' }],
    before: undefined,
  })
  await flushMicrotasks()
  const readerText = root.querySelector('.sb-reader-pane').textContent
  assert.match(readerText, /A-real-earlier.*A-latest/)
  assert.equal(root.querySelector('.load-earlier'), null)
})

test('selectAgyDefault ignores stale responses when switching default accounts rapidly', async () => {
  const base = makeBaseResponses()
  const reqs = []

  const { root, clock } = await mountPanel(async (method, params) => {
    if (method in base) return base[method]
    if (method === 'orca.setTarget') {
      const d = deferred()
      reqs.push({ value: params.value, deferred: d })
      return d.promise
    }
    return { ok: true }
  })

  const agyPill = root.querySelector('.agy-pill')
  const popover = root.querySelector('.popover')
  const toastEl = root.querySelector('.sb-toast')

  agyPill.click()
  await flushMicrotasks()
  assert.equal(popover.hidden, false)

  const optOne = root.querySelector('.agy-row[data-agy-val="agy:one"]')
  const optTwo = root.querySelector('.agy-row[data-agy-val="agy:two"]')
  assert.ok(optOne)
  assert.ok(optTwo)

  optOne.click()
  optTwo.click()
  await flushMicrotasks()
  assert.equal(reqs.length, 2)
  assert.equal(reqs[0].value, 'agy:one')
  assert.equal(reqs[1].value, 'agy:two')

  reqs[1].deferred.resolve({ ok: true })
  await flushMicrotasks()
  assert.equal(toastEl.classList.contains('show'), true)
  assert.match(toastEl.textContent, /agy:two/)

  clock.advance(200)
  assert.equal(popover.hidden, true)

  agyPill.click()
  await flushMicrotasks()
  assert.equal(popover.hidden, false)

  reqs[0].deferred.resolve({ ok: true })
  await flushMicrotasks()
  assert.match(toastEl.textContent, /agy:two/)
  assert.equal(popover.hidden, false)

  const optOneAgain = root.querySelector('.agy-row[data-agy-val="agy:one"]')
  const optTwoAgain = root.querySelector('.agy-row[data-agy-val="agy:two"]')
  optOneAgain.click()
  optTwoAgain.click()
  await flushMicrotasks()
  assert.equal(reqs.length, 4)

  reqs[2].deferred.resolve({ ok: false, error: 'Stale switch failed' })
  await flushMicrotasks()
  assert.notEqual(toastEl.textContent, 'Stale switch failed')
  assert.equal(popover.hidden, false)

  reqs[3].deferred.resolve({ ok: true })
  await flushMicrotasks()
  assert.match(toastEl.textContent, /agy:two/)
})

test('toast clears prior hide timer on rapid successive calls without hiding the latest message early', async () => {
  const base = makeBaseResponses()

  const { root, clock } = await mountPanel(async (method) => {
    if (method in base) return base[method]
    if (method === 'orca.setTarget') return { ok: true }
    return { ok: true }
  })

  const agyPill = root.querySelector('.agy-pill')
  const toastEl = root.querySelector('.sb-toast')

  agyPill.click()
  await flushMicrotasks()
  root.querySelector('.agy-row[data-agy-val="agy:one"]').click()
  await flushMicrotasks()
  assert.equal(toastEl.classList.contains('show'), true)
  assert.match(toastEl.textContent, /agy:one/)

  clock.advance(1500)
  agyPill.click()
  await flushMicrotasks()
  root.querySelector('.agy-row[data-agy-val="agy:two"]').click()
  await flushMicrotasks()
  assert.equal(toastEl.classList.contains('show'), true)
  assert.match(toastEl.textContent, /agy:two/)

  clock.advance(1000)
  assert.equal(toastEl.classList.contains('show'), true)
  assert.match(toastEl.textContent, /agy:two/)

  clock.advance(1300)
  assert.equal(toastEl.classList.contains('show'), false)
})

test('a waiting row sends the skill of the chip once, to its own session, and offers it again only when nothing was typed (ADR-0136)', async () => {
  const base = makeBaseResponses()
  const row = (id, more) => ({
    sessionId: id,
    seenRef: `r${id}`,
    account: 'claude:work',
    family: 'claude',
    title: `Task ${id}`,
    status: 'idle',
    openKind: 'tab',
    lastReply: { text: 'Done.', at: '2026-01-02T03:04:05.000Z' },
    ...more,
  })
  const skills = [
    { name: 'ship', call: '/ship', count: 4, rank: 0 },
    { name: 'recap', call: '/recap', count: 1, rank: 1, moments: ['returned'] },
    { name: 'idle', call: '/idle', count: 0, rank: 2, moments: ['turn-finished'] },
  ]
  base.bootstrap.snapshot.sessions = [
    row('a', { waits: 'returned', skills }),
    row('b', { waits: 'returned' }),
    row('c', { status: 'busy' }),
  ]
  const sends = []
  const opened = []
  let answer = deferred()
  const { root, clock, heard } = await mountPanel(async (method, params) => {
    if (method === 'skills.send') {
      sends.push(params)
      return answer.promise
    }
    if (method === 'sessions.open') opened.push(params)
    return base[method] ?? { ok: true }
  })
  const now = performance.now
  performance.now = () => now.call(performance) + 10_000
  try {
    root.querySelectorAll('.sb-seg-btn')[1].click()
    await flushMicrotasks(20)
    performance.now = () => now.call(performance) + 20_000
    const line = (id) =>
      root
        .querySelectorAll('.s-row')
        .find((n) => n.textContent.includes(`Task ${id}`))
        .querySelector('.s-chips')
    assert.equal(
      line('a').textContent,
      'shiprecap',
      'by use, also where the hint file ties another one to the moment',
    )
    assert.equal(line('b').textContent, '', 'an empty line is kept until they are read')
    assert.equal(line('c'), null)
    line('a').querySelectorAll('.s-chip')[0].click()
    await flushMicrotasks()
    assert.match(line('a').textContent, /Sending \/ship/)
    assert.equal(line('a').querySelectorAll('.s-chip').length, 0)
    assert.deepEqual(sends, [{ name: 'ship', sessionId: 'a', ref: 'ra', since: '2026-01-02T03:04:05.000Z' }])
    answer.resolve({ ok: true, outcome: 'skipped', reason: 'input-not-empty', text: '' })
    await flushMicrotasks(20)
    assert.match(line('a').textContent, /Not sent: something is typed/)
    clock.advance(6_100)
    assert.equal(line('a').textContent, 'shiprecap')
    answer = deferred()
    line('a').querySelectorAll('.s-chip')[0].click()
    answer.resolve({ ok: true, outcome: 'unconfirmed', reason: 'no-answer', text: '' })
    await flushMicrotasks(20)
    clock.advance(60_000)
    assert.match(line('a').textContent, /May have been sent/, 'an unclear send is not offered again')
    const all = base.bootstrap.snapshot.sessions
    for (const sessions of [[], all.map((s) => ({ ...s, waits: undefined })), all]) {
      heard.get('sessions.updated')({ ...base.bootstrap.snapshot, sessions })
      await flushMicrotasks(5)
    }
    assert.match(line('a').textContent, /May have been sent/, 'nor after a list that failed or lost the row')
    assert.equal(sends.length, 2)
    const later = '2026-01-02T04:00:00.000Z'
    heard.get('sessions.updated')({
      ...base.bootstrap.snapshot,
      sessions: [{ ...all[0], lastReply: { text: 'More.', at: later } }, ...all.slice(1)],
    })
    await flushMicrotasks(5)
    const press = () => line('a').querySelectorAll('.s-chip')[0].click()
    const moved = root.querySelectorAll('.s-row').find((n) => n.textContent.includes('Task a'))
    let reads = 0
    moved.getBoundingClientRect = () => ({
      left: 10,
      top: 28 * ++reads,
      right: 110,
      bottom: 138,
      width: 100,
      height: 28,
    })
    heard.get('sessions.updated')({
      ...base.bootstrap.snapshot,
      sessions: [{ ...all[0], title: 'Task a!', lastReply: { text: 'More.', at: later } }, ...all.slice(1)],
    })
    await flushMicrotasks(5)
    press()
    assert.equal(sends.length, 2, 'a press right after the row moved is not taken')
    performance.now = () => now.call(performance) + 30_000
    press()
    assert.equal(sends[2]?.since, later, 'the next reply is the one the press answers')
    assert.deepEqual(opened, [], 'the click does not open the session')
  } finally {
    performance.now = now
  }
})

test('"Here" is read again when the workspace in front is one elsewhere with the same path, and says so (ADR-0160)', async () => {
  const base = makeBaseResponses()
  base.bootstrap.snapshot = { ...base.bootstrap.snapshot, workspaceName: 'demo', workspacePath: '/work/demo' }
  const asked = []
  const { root, heard } = await mountPanel(async (method, params) => {
    if (method !== 'history.list') return base[method] ?? { ok: true }
    asked.push([params.here === true, params.project])
    return asked.length > 2
      ? { ok: true, rows: [], total: 0, state: 'ready', sources: [], elsewhere: true }
      : base[method]
  })
  root.querySelector('.here-chip').click()
  await flushMicrotasks()
  assert.deepEqual(asked, [
    [false, undefined],
    [true, '/work/demo'],
  ])
  const update = heard.get('sessions.updated')
  update({ ...base.bootstrap.snapshot })
  await flushMicrotasks()
  assert.equal(asked.length, 2, 'the same workspace asks nothing')
  update({ ...base.bootstrap.snapshot, workspaceElsewhere: true })
  await flushMicrotasks()
  assert.deepEqual(asked[2], [true, '/work/demo'])
  assert.match(root.querySelector('.state-box').textContent, /another machine or WSL distribution/)
})

test('hits of a tool search leave with the workspace they were found in, also those still on their way (ADR-0160)', async () => {
  const base = makeBaseResponses()
  base.bootstrap.snapshot = { ...base.bootstrap.snapshot, workspaceName: 'demo', workspacePath: '/work/demo' }
  let tag
  const { root, heard, clock } = await mountPanel(async (method, params) => {
    if (method === 'history.tools.start') tag = params.tag
    if (method === 'history.tools.start') return { ok: true, job: 'job-1' }
    if (method !== 'history.list' || !params.q) return base[method] ?? { ok: true }
    return { ok: true, rows: [], total: 0, state: 'ready', sources: [{ sessions: 2 }] }
  })
  root.querySelector('.here-chip').click()
  const input = root.querySelector('input')
  input.value = 'needle'
  for (const fn of input.listeners.get('input')) fn({ target: input })
  clock.advance(200)
  await flushMicrotasks()
  root
    .querySelectorAll('.btn')
    .find((b) => b.textContent === 'Also search tool output')
    .click()
  await flushMicrotasks()
  const hit = { ...base['history.list'].rows[0], title: 'Local hit' }
  const found = () => heard.get('history.tools')({ tag, job: 'job-1', done: 1, total: 2, hits: [hit] })
  found()
  assert.match(root.querySelector('.tool-box').textContent, /Local hit/)
  heard.get('sessions.updated')({ ...base.bootstrap.snapshot, workspaceElsewhere: true })
  await flushMicrotasks()
  assert.equal(root.querySelector('.tool-box'), null)
  found()
  assert.equal(root.querySelector('.tool-box'), null)
})

test('Resume says that the workspace was opened when the tab was not (ADR-0160)', async () => {
  const base = makeBaseResponses()
  base['history.list'].rows = [{ ...base['history.list'].rows[0], action: 'resume', cwd: '/work/demo' }]
  const { root } = await mountPanel(async (method) =>
    method === 'history.resume'
      ? { ok: true, switched: true, kind: 'workspace' }
      : (base[method] ?? { ok: true }),
  )
  root
    .querySelectorAll('button')
    .find((b) => /^Resume/.test(b.textContent))
    .click()
  await flushMicrotasks()
  assert.match(root.querySelector('.sb-toast').textContent, /Switched to worktree/)
})

test('the panel says which copy to switch off only while both are on (ADR-0160)', async () => {
  const base = makeBaseResponses()
  const { root, heard } = await mountPanel(async (method) => base[method] ?? { ok: true })
  const strip = () =>
    root.querySelectorAll('.sb-strip').find((n) => /sideby Sessions \(local\)/.test(n.textContent))
  // WHY: the note folds in and out, so it stays in the page and only its fold opens and closes.
  const fold = () => strip().parentNode.parentNode
  assert.equal(fold().className, 'sb-fold')
  for (const twoCopies of [true, false]) {
    heard.get('sessions.updated')({ ...base.bootstrap.snapshot, twoCopies })
    await flushMicrotasks()
    assert.equal(fold().className, twoCopies ? 'sb-fold open' : 'sb-fold')
  }
})

async function mountSkills({ at = 'chat', names = ['draft', 'plan', 'ship'], host, worker } = {}) {
  const base = makeBaseResponses()
  const both = (name) => ({ claude: `/${name}`, codex: `$${name}` })
  const front = (of) => ({
    family: of === 'chat' || of === 'terminal' ? 'claude' : '',
    chat: of === 'chat',
    terminal: of === 'terminal',
    chatKey: of === 'chat' ? 'c1' : '',
    cutOff: of === 'cutOff',
    ...(typeof of === 'object' ? of : {}),
  })
  const list = {
    ok: true,
    ranked: true,
    place: '/work/app',
    paste: '⌘V',
    ...front(at),
    skills: names.map((name) => ({ name, calls: both(name), hint: name, used: false })),
    flow: [],
    recent: [],
  }
  const uses = []
  const view = {
    uses,
    list: () => list,
    front: front(at),
    answer: () => ({ say: 'paste', family: front(at).family }),
  }
  const { root, clock, heard, windowListeners } = await mountPanel(
    async (method, params) => {
      if (worker && method.startsWith('skills.')) return worker(method, params)
      if (method === 'skills.list') return view.list()
      if (method === 'skills.front') {
        if (params?.atClick) return { terminalKey: view.front.terminal ? 't1' : '' }
        return view.front
      }
      if (method === 'skills.workflow') return view.workflow(params)
      if (method === 'skills.manual' && view.manual) return view.manual(params)
      if (!['skills.use', 'skills.copy'].includes(method)) return base[method] ?? { ok: true }
      uses.push({ method, ...params })
      return view.answer(params?.name, method, params)
    },
    undefined,
    0,
    host ? () => ({ host }) : undefined,
  )
  const settle = () => flushMicrotasks(20)
  root.querySelectorAll('.sb-seg-btn')[2].click()
  await settle()
  return {
    uses,
    root,
    sends: (more) => heard.get('skills.list')({ ...list, ...more }),
    tab: (i) => root.querySelectorAll('.sb-seg-btn')[i].click(),
    set: (more) => Object.assign(view, more),
    async goes(to) {
      heard.get('skills.list')({ ...list, ...front(to) })
      await settle()
    },
    async counted() {
      const { family, chat, terminal, chatKey, cutOff, ...counted } = list
      heard.get('skills.list')({ ...counted, recent: ['draft'] })
      await settle()
    },
    answered: async (to) => ({ ...list, ...front(to) }),
    async asks(to) {
      view.front = front(to)
      clock.advance(2_100)
      await settle()
    },
    settle,
    clock,
    rows: () => root.querySelectorAll('.k-go'),
    foot: () => root.querySelector('.k-foot').className.includes('open'),
    says: (i) => root.querySelectorAll('.k-say')[i].textContent,
    leave: () => {
      for (const fn of windowListeners.get('blur')) fn()
    },
    async tap(i) {
      root.querySelectorAll('.k-go')[i].click()
      await settle()
    },
    async other(i) {
      root.querySelectorAll('.k-alt')[i].click()
      await settle()
    },
    async search(value) {
      const input = root.querySelector('.sb-skills').querySelector('input')
      input.value = value
      for (const fn of input.listeners.get('input')) fn({ target: input })
      await settle()
    },
    async pressKey(key, target, extra = {}) {
      const ev = {
        key,
        target,
        stopped: false,
        preventDefault() {},
        stopPropagation() {
          this.stopped = true
        },
        ...extra,
      }
      for (let cur = target; cur && !ev.stopped; cur = cur.parentNode)
        for (const fn of cur.listeners?.get('keydown') ?? []) fn(ev)
      await settle()
    },
  }
}

test('a click in a Chat copies one skill, and only the latest row confirms the copy (ADR-0173)', async () => {
  const origNow = Date.now
  let now = origNow()
  Date.now = () => now
  try {
    const at = await mountSkills()
    assert.equal(at.foot(), false, 'nothing is explained before a click')
    await at.tap(0)
    assert.equal(at.says(0), 'Copied')
    assert.equal(at.root.querySelector('.k-live').textContent, 'Copied')
    const origin = { originPlace: '/work/app', originChat: 'c1', originFamily: 'claude' }
    assert.deepEqual(at.uses, [{ method: 'skills.use', name: 'draft', ...origin }])
    await at.tap(1)
    assert.deepEqual([at.says(0), at.says(1)], ['draft', 'Copied'], 'only the current copy is marked')
    now += 600
    await at.tap(2)
    assert.deepEqual([at.says(1), at.says(2)], ['plan', 'Copied'], 'it may be pasted by now')
    now += 600
    await at.tap(2)
    assert.equal(at.uses.length, 4)
    assert.equal(at.says(2), 'Copied', 'a second click copies again and takes nothing out')
    assert.equal(at.foot(), false)

    at.clock.advance(6_100)
    const slow = deferred()
    at.set({ answer: () => slow.promise })
    await at.tap(0)
    assert.equal(at.says(0), 'draft', 'no flash for a fast copy')
    at.clock.advance(250)
    assert.equal(at.says(0), 'Copying…', 'no success before the clipboard answers')
    at.set({ answer: () => ({ say: 'not-copied', family: 'claude' }) })
    await at.tap(1)
    slow.resolve({ say: 'paste', family: 'claude' })
    await at.settle()
    assert.equal(at.says(0), 'Copied', 'the later copy failed, so this one is still there')
    assert.equal(at.says(1), "Couldn't copy. Click again.")
    const third = deferred()
    at.set({ answer: () => third.promise })
    await at.tap(1)
    assert.equal(at.uses.length, 7, 'told to click again, the next click counts at once')
    assert.equal(at.says(0), 'Copied', 'not replaced before the new copy is there')
    third.resolve({ say: 'paste', family: 'claude' })
    await at.settle()
    assert.deepEqual([at.says(0), at.says(1)], ['draft', 'Copied'])
    const [fourth, fifth] = [deferred(), deferred()]
    at.set({ answer: (name) => (name === 'draft' ? fourth : fifth).promise })
    now += 600
    await at.tap(0)
    await at.tap(2)
    fifth.resolve({ say: 'paste', family: 'claude' })
    await at.settle()
    fourth.resolve({ say: 'paste', family: 'claude' })
    await at.settle()
    assert.deepEqual([at.says(0), at.says(2)], ['draft', 'Copied'])
    at.set({ answer: () => Promise.reject(Object.assign(new Error('busy'), { code: 'rate_limited' })) })
    await at.tap(1)
    assert.deepEqual([at.says(1), at.says(2)], ['Orca rate limit. Try again shortly.', 'Copied'])
    now += 600
    at.set({ answer: () => null })
    await at.tap(2)
    assert.equal(at.says(2), 'Might be in the input. Check it first.')

    const input = at.root.querySelector('.sb-skills input')
    const uses = at.uses.length
    await at.search('ship')
    await at.pressKey('Escape', input, { isComposing: true, keyCode: 229 })
    assert.equal(input.value, 'ship', 'an Escape of the input method leaves the words')
    await at.pressKey('Escape', at.rows()[0])
    assert.equal(input.value, '')
    const bare = { key: 'Escape', target: input, stopped: false }
    await at.pressKey('Escape', input, bare)
    assert.equal(at.uses.length, uses, 'Escape asks the worker nothing')
    at.set({ answer: () => ({ say: 'paste', family: '' }) })
    await at.tap(0)
    assert.equal(at.says(0), 'Copied', 'a copy never asks for keys, even when the AI is unknown')
  } finally {
    Date.now = origNow
  }
})

test('a new first skill in a workflow step neither inherits a copy nor loses the next click', async () => {
  const at = await mountSkills()
  const rank = (...skills) =>
    at.sends({ workflow: 'mine', flow: [{ steps: [[{ label: 'Write', skills }]] }] })
  rank('draft', 'plan')
  await at.tap(0)
  rank('plan', 'draft')
  assert.equal(at.says(0), '/plan')
  await at.tap(0)
  assert.deepEqual(
    at.uses.map((u) => u.name),
    ['draft', 'plan'],
  )
})

test('chat.insertInput is tried in the click wherever no terminal is in front, and a refusal copies on the same click (ADR-0168, ADR-0169)', async () => {
  const origNow = Date.now
  let now = origNow()
  Date.now = () => now
  const later = () => {
    now += 600
  }
  const tried = []
  let answer = () => ({ inserted: 'skill' })
  const host = {
    has: (method) => method === 'chat.insertInput',
    call: async (method, { skill }) => {
      assert.equal(method, 'chat.insertInput')
      tried.push(skill)
      return answer()
    },
  }
  const refuse = (code) => () => {
    throw Object.assign(new Error(code), { code })
  }
  try {
    const at = await mountSkills({ host })
    at.rows()[0].click()
    assert.deepEqual(tried, ['draft'], 'Orca asks for a call made inside the click itself')
    await at.settle()
    const origin = { originPlace: '/work/app', originChat: 'c1', originFamily: 'claude' }
    const told = { method: 'skills.use', inserted: true, mirror: true, ...origin }
    assert.deepEqual(at.uses, [{ ...told, name: 'draft' }])
    assert.equal(at.says(0), 'draft', 'the skill is in the input, so the row says nothing')
    at.leave()
    await at.tap(0)
    assert.equal(tried.length, 1, 'the second press of a double click, also as Orca moved the keyboard')
    later()
    await at.tap(0)
    assert.equal(tried.length, 2)

    // WHY: Orca may still be reading the skills of the Chat.
    const cold = deferred()
    answer = () => cold.promise
    await at.tap(1)
    await at.tap(1)
    assert.equal(at.says(1), 'plan', 'a double click is no second skill')
    later()
    answer = () => ({ inserted: 'skill' })
    await at.tap(2)
    assert.deepEqual(tried.slice(2), ['plan', 'ship'], 'each request starts inside its own gesture')
    assert.equal(at.says(2), 'ship')
    assert.deepEqual(at.uses.at(-1), { ...told, name: 'ship' })
    at.set({ answer: () => ({ say: 'copied' }) })
    await at.other(2)
    cold.resolve({ inserted: 'text' })
    await at.settle()
    assert.deepEqual(at.uses.at(-1), { ...told, name: 'plan', mirror: false }, 'the later copy stays')
    assert.equal(at.says(2), 'Copied $ship')
    assert.equal(at.says(1), 'Select the skill in Chat.', 'text is not a picked skill')

    const late = deferred()
    answer = () => late.promise
    later()
    await at.tap(0)
    await at.other(1)
    const uses = at.uses.length
    late.reject(Object.assign(new Error('gone'), { code: 'unavailable' }))
    await at.settle()
    assert.equal(at.uses.length, uses, 'a refusal that comes late replaces no later copy')
    assert.equal(at.says(0), 'draft')

    const input = at.root.querySelector('.sb-skills input')
    answer = () => ({ inserted: 'text' })
    await at.search('draft')
    await at.pressKey('Enter', input)
    assert.equal(at.says(0), 'Select the skill in Chat.')
    const entering = deferred()
    answer = () => entering.promise
    await at.search('plan')
    await at.pressKey('Enter', input)
    await at.search('ship')
    entering.resolve({ inserted: 'skill' })
    await at.settle()
    assert.equal(input.value, 'ship', 'a late insertion leaves the next search alone')
    await at.search('')

    at.set({
      answer: (_name, _method, p) =>
        p.inserted ? { say: null, copied: true } : { say: 'paste', family: 'claude' },
    })
    const copied = { method: 'skills.use', name: 'draft', copyOnly: true, ...origin }
    for (const code of ['unavailable', 'action_failed', 'timeout', 'rate_limited']) {
      answer = refuse(code)
      later()
      const before = [tried.length, at.uses.length]
      await at.tap(0)
      assert.deepEqual([tried.length, at.uses.length], [before[0] + 1, before[1] + 1], `${code}: one click`)
      assert.deepEqual(at.uses.at(-1), copied)
      assert.equal(at.says(0), code === 'rate_limited' ? 'Orca rate limit. Try again shortly.' : 'Copied')
    }
    answer = () => ({ inserted: 'skill' })
    later()
    await at.tap(1)
    assert.equal(tried.at(-1), 'plan', 'it is tried again after that')
    assert.equal(at.says(0), 'draft')

    for (const place of ['other', 'cutOff']) {
      await at.goes(place)
      later()
      const before = tried.length
      await at.tap(0)
      assert.equal(tried.length, before + 1, place)
      assert.deepEqual(at.uses.at(-1), { ...told, name: 'draft', originChat: '', originFamily: '' })
      assert.equal(at.foot(), false, 'no line says that a click only copies')
    }

    await at.goes('terminal')
    at.set({ front: { terminal: true } })
    later()
    const before = tried.length
    await at.tap(0)
    assert.equal(tried.length, before + 1, 'StartPage or launch card over a terminal tab inserts directly')
    assert.deepEqual(at.uses.at(-1), { ...told, name: 'draft', originChat: '' })
    answer = refuse('action_failed')
    later()
    await at.tap(0)
    assert.equal(at.uses.at(-1)?.copyOnly, true, 'a Chat refusal over a terminal tab never types into it')
    answer = refuse('unavailable')
    later()
    at.set({ answer: () => ({ say: null, family: 'claude' }) })
    await at.tap(0)
    assert.equal(tried.length, before + 3, 'an immediate unavailable falls through to terminal typing')
    assert.deepEqual(at.uses.at(-1), {
      method: 'skills.use',
      name: 'draft',
      ...origin,
      originChat: '',
      terminalKey: 't1',
    })
    answer = () => ({ inserted: 'skill' })
    at.root.querySelectorAll('.sb-seg-btn')[0].click()
    at.set({ list: () => new Promise(() => {}) })
    at.root.querySelectorAll('.sb-seg-btn')[2].click()
    await at.settle()
    later()
    await at.tap(1)
    assert.equal(tried.length, before + 4, 'an old look at a terminal keeps nothing from a Chat')

    for (const code of ['not_permitted', 'capability_denied', 'unknown_method']) {
      const no = await mountSkills({ host, at: 'cutOff' })
      answer = refuse(code)
      const first = tried.length
      await no.tap(0)
      assert.equal(no.uses.at(-1)?.copyOnly, true)
      assert.equal(no.foot(), true, 'from now on a click here only copies')
      await no.tap(1)
      assert.equal(tried.length, first + 1, `${code}: not asked again`)
      assert.equal(no.uses.at(-1).name, 'plan')
      assert.equal('copyOnly' in no.uses.at(-1), false)
    }
  } finally {
    Date.now = origNow
  }
})

test('a double click is measured from the press, and the same row in another Chat is a new click (ADR-0169)', async () => {
  const origNow = Date.now
  let now = origNow()
  Date.now = () => now
  const tried = []
  let answer = async () => ({ inserted: 'skill' })
  const host = { has: () => true, call: (_method, { skill }) => tried.push(skill) && answer() }
  try {
    const at = await mountSkills({ host })
    const slow = deferred()
    answer = () => slow.promise
    await at.tap(0)
    now += 950
    slow.resolve({ inserted: 'skill' })
    await at.settle()
    answer = async () => ({ inserted: 'skill' })
    now += 100
    await at.tap(0)
    assert.equal(tried.length, 2, '1,050 ms after the first press, which took 950 ms')

    now += 100
    await at.tap(0)
    assert.equal(tried.length, 2, 'a double click in place goes in once')
    await at.goes({ family: 'claude', chat: true, chatKey: 'c2' })
    now += 100
    await at.tap(0)
    assert.equal(tried.length, 3, 'another Chat of the same AI')
    assert.equal(at.uses.at(-1).originChat, 'c2')
    now += 100
    await at.tap(0)
    assert.equal(tried.length, 3)

    const refused = deferred()
    answer = () => refused.promise
    now += 600
    await at.tap(0)
    now += 700
    answer = () => ({ inserted: 'skill' })
    await at.tap(0)
    assert.equal(at.says(0), 'draft')
    assert.equal(at.uses.at(-1).inserted, true)
    const uses = at.uses.length
    refused.reject(Object.assign(new Error('gone'), { code: 'unavailable' }))
    await at.settle()
    assert.equal(at.uses.length, uses, 'the late refusal cannot copy over a later press')
    assert.equal(at.says(0), 'draft')
    assert.equal(at.root.querySelector('.k-live').textContent, '')
    now += 600
    await at.tap(0)
    assert.equal(tried.length, 6, 'also after a refusal that took its time')
    at.leave()
    at.rows()[0].click(2)
    await at.settle()
    assert.equal(tried.length, 6, 'a host without a repeat guard still gets one call per double click')
    answer = async () => ({ inserted: 'skill', coalescesSkillClicks: true })
    at.rows()[0].click(1)
    await at.settle()
    assert.equal(tried.length, 7, 'a fresh pointer click after changing panes precedes the next poll')
    at.leave()
    at.rows()[0].click(2)
    await at.settle()
    assert.equal(tried.length, 8, 'a host with a per-composer guard restores focus on a double click')
  } finally {
    Date.now = origNow
  }
})

test('a second click during discovery inserts too and a late result cannot replace its copy (ADR-0173)', async () => {
  for (const ends of ['skill', 'refused']) {
    const cold = deferred()
    const called = []
    const at = await mountSkills({
      host: {
        has: () => true,
        call: (_method, { skill }) => {
          called.push(skill)
          return skill === 'draft' ? cold.promise : { inserted: 'skill' }
        },
      },
    })
    at.set({
      answer: (_name, _method, p) => (p.inserted ? { say: null, copied: p.mirror } : { say: 'paste' }),
    })
    await at.tap(0)
    at.clock.advance(250)
    assert.equal(at.says(0), 'Inserting…')
    at.rows()[1].click()
    assert.deepEqual(called, ['draft', 'plan'], 'neither gesture can be saved for later')
    await at.settle()
    assert.equal(at.says(1), 'plan')
    if (ends === 'skill') cold.resolve({ inserted: 'skill' })
    else cold.reject(Object.assign(new Error('no'), { code: 'unavailable' }))
    await at.settle()
    assert.equal(at.says(1), 'plan', ends)
    assert.equal(at.says(0), 'draft')
    assert.equal(at.root.querySelector('.k-live').textContent, '')
    assert.ok(at.uses.every((u) => u.inserted))
    assert.deepEqual(
      at.uses.filter((u) => u.mirror).map((u) => u.name),
      ['plan'],
    )
  }
})

async function mountBoth({ insert = false, open } = {}) {
  const orca = { tab: null, typed: [], inserted: [], clip: '', keeps: true }
  const see = (kind, id, agent) => {
    orca.tab =
      kind === 'chat'
        ? { type: 'agent-session', id, agent, isActive: true }
        : {
            type: 'terminal',
            id: `tab_${id}`,
            terminal: id,
            isActive: true,
            viewMode: 'terminal',
            parentLayout: {},
            agentStatus: { agentType: agent, state: 'done' },
          }
  }
  see(...open)
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaChats: async () => null,
    readOrcaCliAgents: async () => [],
    platform: 'darwin',
    copyText: async (t) => {
      if (orca.keeps) orca.clip = t
      return orca.keeps
    },
    readScreen: async () => ({ source: 'screen', tail: [] }),
    addSkill: async ({ name }) => ({ ok: true, data: { text: `/${name} ` } }),
    skillTyped: async () => ({ ok: true }),
    skillUsage: async () => ({ ok: true, data: { calls: {} } }),
    listSkills: async () => ({
      ok: true,
      data: {
        skills: ['draft', 'plan'].map((name) => ({
          name,
          families: {
            claude: { state: 'listed', invocation: `/${name}` },
            codex: { state: 'listed', invocation: `$${name}` },
          },
        })),
      },
    }),
    readTabs: async () => ({
      worktree: 'repo::/work/app',
      activeTabId: orca.tab.id,
      activeTabType: orca.tab.type,
      tabs: [orca.tab],
    }),
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'app',
        terminals: [{ id: 'term_a' }, { id: 'term_b' }],
      },
      'workspace.list': {
        workspaces: [
          { id: 'ws-1', kind: 'worktree', name: 'app', branch: 'main', path: '/work/app', hostId: 'local' },
        ],
        truncated: false,
      },
      'agents.list': { agents: [] },
      'terminal.focus': { focused: true },
      'terminal.sendText': ({ terminalId, text }) => {
        orca.typed.push([terminalId, text])
        return { accepted: true }
      },
    },
  })
  const running = await mountWorker(main, { host })
  const holds = { list: null }
  const at = await mountSkills({
    host: insert
      ? {
          has: () => true,
          call: async (_method, { skill }) => {
            if (holds.insert?.[skill]) await holds.insert[skill]
            if (orca.tab.type === 'terminal') throw Object.assign(new Error('no'), { code: 'unavailable' })
            orca.inserted.push([orca.tab.id, skill])
            return { inserted: 'skill' }
          },
        }
      : undefined,
    worker: async (method, params) => {
      const got = await running.request(method, params)
      if (method === 'skills.list') await holds.list
      return got
    },
  })
  const settle = async () => {
    for (let i = 0; i < 12; i++) await new Promise((done) => setImmediate(done))
  }
  await settle()
  return {
    ...at,
    orca,
    see,
    holds,
    settle,
    async tap(i) {
      at.rows()[i].click()
      await settle()
    },
    async polls() {
      at.clock.advance(2_100)
      await settle()
    },
    async close() {
      await running.deactivate()
      main.setWorkerDepsForTest(null)
    },
  }
}

test('rapid terminal clicks keep their order and cannot follow a focus change (ADR-0173)', async () => {
  const at = await mountBoth({ insert: true, open: ['terminal', 'term_a', 'claude'] })
  try {
    const first = deferred()
    at.holds.insert = { draft: first.promise }
    at.rows()[0].click()
    at.rows()[1].click()
    await at.settle()
    first.resolve()
    await at.settle()
    assert.deepEqual(at.orca.typed, [
      ['term_a', '/draft '],
      ['term_a', '/plan '],
    ])
    assert.equal(at.orca.clip, '/plan ')
    const next = deferred()
    at.holds.insert = { draft: next.promise }
    await at.tap(0)
    at.see('terminal', 'term_b', 'claude')
    next.resolve()
    await at.settle()
    assert.equal(at.orca.typed.length, 2)
    at.see('chat', 'chat_a', 'claude')
    await at.polls()
    at.see('terminal', 'term_b', 'claude')
    await at.tap(1)
    assert.deepEqual(at.orca.typed.at(-1), ['term_b', '/plan '], 'before the next poll')
  } finally {
    await at.close()
  }
})

test('a double click types once into a terminal, also when the panel learns between its presses that it is one (ADR-0169)', async () => {
  const origNow = Date.now
  let now = origNow()
  Date.now = () => now
  const at = await mountBoth({ open: ['chat', 'chat_a', 'claude'] })
  try {
    at.see('terminal', 'term_a', 'claude')
    await at.tap(0)
    at.leave()
    await at.polls()
    now += 160
    await at.tap(0)
    assert.deepEqual(at.orca.typed, [['term_a', '/draft ']])
    now += 600
    await at.tap(0)
    assert.equal(at.orca.typed.length, 2, 'a click of its own')

    now += 600
    at.see('chat', 'chat_a', 'claude')
    await at.polls()
    at.see('terminal', 'term_a', 'claude')
    await at.tap(1)
    await at.polls()
    now += 160
    await at.tap(1)
    assert.equal(at.orca.typed.length, 3)

    at.see('terminal', 'term_b', 'claude')
    at.leave()
    now += 160
    await at.tap(1)
    assert.deepEqual(at.orca.typed.at(-1), ['term_b', '/plan '])
    assert.equal(at.orca.typed.length, 4)
    at.see('chat', 'chat_a', 'claude')
    at.leave()
    at.orca.clip = ''
    now += 160
    await at.tap(1)
    assert.equal(at.orca.clip, '/plan ')
    at.see('chat', 'chat_b', 'codex')
    at.leave()
    now += 160
    await at.tap(1)
    assert.equal(at.orca.clip, ' $plan', 'each Chat gets its own')
    assert.equal(at.says(1), 'Copied')
    at.see('terminal', 'term_b', 'claude')
    at.leave()
    now += 160
    await at.tap(1)
    assert.equal(at.orca.typed.length, 5)
  } finally {
    Date.now = origNow
    await at.close()
  }
})

test('a click made while the view opens belongs to the Chat of that moment, and one in the next Chat counts (ADR-0169)', async () => {
  const origNow = Date.now
  let now = origNow()
  Date.now = () => now
  try {
    for (const insert of [true, false]) {
      for (const first of ['the list', 'the look']) {
        const at = await mountBoth({ insert, open: ['chat', 'chat_a', 'claude'] })
        const count = () => (insert ? at.orca.inserted.length : at.orca.clip)
        at.tab(0)
        const slow = deferred()
        at.holds.list = slow.promise
        at.tab(2)
        await at.settle()
        await at.tap(0)
        const once = count()
        assert.equal(once, insert ? 1 : '/draft ')
        now += 100
        await at.tap(0)
        assert.equal(count(), once, 'a double click before anything is known')
        if (first === 'the list') {
          slow.resolve()
          await at.settle()
          now += 100
          await at.tap(0)
          assert.equal(count(), once, 'nor after the list came')
        }
        at.see('chat', 'chat_b', 'codex')
        await at.polls()
        now += 300
        await at.tap(0)
        if (insert)
          assert.deepEqual(at.orca.inserted, [
            ['chat_a', 'draft'],
            ['chat_b', 'draft'],
          ])
        assert.equal(at.orca.clip, ' $draft', `${insert ? 'put in' : 'copied'}, ${first} first`)
        slow.resolve()
        await at.settle()
        await at.close()
        now += 10_000
      }
    }
  } finally {
    Date.now = origNow
  }
})

test('what was typed but could not be copied leaves the row before it as it is (ADR-0169)', async () => {
  const at = await mountBoth({ open: ['chat', 'chat_a', 'claude'] })
  await at.tap(0)
  at.see('terminal', 'term_a', 'claude')
  at.orca.keeps = false
  await at.tap(1)
  assert.deepEqual([at.orca.typed, at.orca.clip], [[['term_a', '/plan ']], '/draft '])
  assert.equal(at.says(0), 'Copied')
  at.orca.keeps = true
  at.see('terminal', 'term_b', 'claude')
  at.leave()
  await at.tap(1)
  assert.equal(at.orca.clip, '/plan ')
  assert.equal(at.says(0).trim(), '')
  await at.close()
})

test('slow clipboard writes, hung reopen lists, ranked pushes, cross-workspace terminal switches and Chat-to-terminal clicks stay isolated (ADR-0169)', async () => {
  const origNow = Date.now
  let now = origNow()
  Date.now = () => now
  try {
    const hung = await mountBoth({ insert: true, open: ['chat', 'chat_a', 'claude'] })
    hung.tab(0)
    hung.holds.list = new Promise(() => {})
    hung.tab(2)
    await hung.settle()
    now += 1_900
    await hung.tap(0)
    await hung.polls()
    now += 160
    await hung.tap(0)
    assert.deepEqual(hung.orca.inserted, [['chat_a', 'draft']], 'same Chat double-click after poll')

    hung.holds.list = null
    now += 1_000
    await hung.tap(1)
    hung.see('terminal', 'term_a', 'claude')
    await hung.polls()
    now += 160
    await hung.tap(1)
    assert.deepEqual(hung.orca.typed, [['term_a', '/plan ']], 'first terminal click after Chat insert')
    await hung.close()

    const slowClip = await mountBoth({ open: ['terminal', 'term_a', 'claude'] })
    const clipHold = deferred()
    main.setWorkerDepsForTest({
      readSessions: async () => ({ sessions: [], error: null }),
      readOrcaChats: async () => null,
      readOrcaCliAgents: async () => [],
      platform: 'darwin',
      copyText: async (t) => {
        const wait = clipHold.promise
        await wait
        slowClip.orca.clip = t
        return true
      },
      readScreen: async () => ({ source: 'screen', tail: [] }),
      addSkill: async ({ name }) => ({ ok: true, data: { text: `/${name} ` } }),
      skillTyped: async () => ({ ok: true }),
      skillUsage: async () => ({ ok: true, data: { calls: {} } }),
      listSkills: async () => ({
        ok: true,
        data: {
          skills: ['draft', 'plan'].map((name) => ({
            name,
            families: { claude: { state: 'listed', invocation: `/${name}` } },
          })),
        },
      }),
      readTabs: async () => ({
        worktree: 'repo::/work/app',
        activeTabId: slowClip.orca.tab.id,
        activeTabType: slowClip.orca.tab.type,
        tabs: [slowClip.orca.tab],
      }),
      pollIntervalMs: 0,
    })
    await slowClip.tap(0)
    now += 750
    await slowClip.tap(0)
    now += 100
    await slowClip.tap(1)
    assert.deepEqual(slowClip.orca.typed, [
      ['term_a', '/draft '],
      ['term_a', '/draft '],
      ['term_a', '/plan '],
    ])
    clipHold.resolve()
    await slowClip.settle()
    assert.equal(slowClip.orca.clip, '/plan ')
    await slowClip.close()

    const ranked = await mountSkills()
    ranked.sends({
      workerId: 'one',
      frontSeq: 2,
      place: '/work/b',
      skills: [{ name: 'other', calls: { claude: '/other' }, hint: 'other' }],
    })
    ranked.sends({
      workerId: 'one',
      frontSeq: 1,
      ranked: true,
      place: '/work/app',
      skills: [{ name: 'draft', calls: { claude: '/draft' }, hint: 'draft', used: 5 }],
    })
    await ranked.settle()
    assert.deepEqual(
      ranked.root.querySelectorAll('.k-name').map((n) => n.textContent),
      ['/other'],
    )
  } finally {
    Date.now = origNow
  }
})

test('a list of an earlier visit or an ended worker does not come back, and one that took long still shows (ADR-0169)', async () => {
  const names = (at) => at.root.querySelectorAll('.k-name').map((n) => n.textContent)
  const other = { place: '/work/b', skills: [{ name: 'other', calls: { claude: '/other' }, hint: 'other' }] }
  const flows = ['one', 'two'].map((id) => ({ id, name: id, own: true }))
  const flow = (name, workflow) => ({
    workflow,
    workflows: flows,
    flow: [{ steps: [[{ label: name, skills: [name] }]] }],
  })

  const at = await mountSkills()
  at.sends(flow('draft', 'one'))
  await at.settle()
  const chosen = deferred()
  at.set({ workflow: () => chosen.promise })
  const select = at.root.querySelector('.k-pick select')
  for (const fn of select.listeners.get('change')) fn({ target: { value: 'two' } })
  await at.settle()
  at.tab(0)
  const late = await at.answered(flow('draft', 'two'))
  let lists = 0
  at.set({ list: () => at.answered({ ...other, ...flow('other', ++lists > 1 ? 'two' : 'one') }) })
  at.tab(2)
  await at.settle()
  assert.deepEqual(names(at), ['other'])
  chosen.resolve(late)
  await at.settle()
  assert.deepEqual(names(at), ['other'], 'the answer to a choice made in the workspace before')
  assert.equal(lists, 2, 'the choice was kept, so the list is read once more')

  const next = await mountSkills()
  next.sends({ workerId: 'one', frontSeq: 5 })
  next.sends({ workerId: 'two', frontSeq: 1, ...other })
  next.sends({ workerId: 'one', frontSeq: 6 })
  next.sends({ workerId: 'one', family: undefined })
  await next.settle()
  assert.deepEqual(names(next), ['/other'], 'also a list without a look')
  next.sends({ workerId: 'two', frontSeq: 4 })
  next.sends({ workerId: 'two', frontSeq: 3, ...other })
  await next.settle()
  assert.deepEqual(names(next), ['/draft', '/plan', '/ship'], 'an older list of the same worker')

  const slow = await mountSkills()
  slow.tab(0)
  const first = deferred()
  slow.set({ list: () => first.promise })
  slow.tab(2)
  await slow.asks({ family: 'codex', chat: true, chatKey: 'c2', workerId: 'one', frontSeq: 2 })
  first.resolve(await slow.answered({ ...other, family: 'claude', workerId: 'one', frontSeq: 1 }))
  await slow.settle()
  assert.deepEqual(names(slow), ['/other'], 'a look made after it says nothing about the skills')
})

test('a choice for one skill that is answered in the next visit changes no row of another workspace (ADR-0169)', async () => {
  const origNow = Date.now
  let now = origNow()
  Date.now = () => now
  try {
    for (const from of ['', '/work/app']) {
      const at = await mountSkills({ names: ['draft'] })
      at.sends({ place: from })
      const kept = deferred()
      at.set({ manual: ({ look }) => (look ? { ok: true } : kept.promise) })
      at.root.querySelector('button.k-eye').click()
      await at.settle()
      now += 1_000
      at.root.querySelector('.k-ask').querySelector('.k-btn').click()
      await at.settle()
      const [skill] = (await at.answered({})).skills
      const late = await at.answered({
        place: from,
        skills: [{ ...skill, manualBy: 'user', hides: { claude: true } }],
      })
      at.tab(0)
      let lists = 0
      at.set({ list: () => ++lists && at.answered({ place: '/work/b' }) })
      at.tab(2)
      await at.settle()
      const marks = () => at.root.querySelectorAll('.k-eye').map((n) => n.getAttribute('title'))
      const before = marks()
      kept.resolve({ ok: true, changed: true, list: late })
      await at.settle()
      assert.deepEqual(marks(), before, `made in "${from}"`)
      assert.equal(lists, 2, 'the choice was kept, so the list is read once more')
    }
  } finally {
    Date.now = origNow
  }
})

test('a click keeps the workspace, Chat and AI it was made for while Orca takes its time (ADR-0169)', async () => {
  for (const ends of ['inserted', 'copyOnly']) {
    const slow = deferred()
    const at = await mountSkills({ host: { has: () => true, call: () => slow.promise } })
    await at.tap(0)
    await at.goes({ place: '/work/other', chatKey: 'c9', family: 'codex' })
    if (ends === 'inserted') slow.resolve({ inserted: 'skill' })
    else slow.reject(Object.assign(new Error('gone'), { code: 'unavailable' }))
    await at.settle()
    const { originPlace, originChat, originFamily, ...sent } = at.uses.at(-1)
    assert.equal(sent[ends], true)
    assert.deepEqual([originPlace, originChat, originFamily], ['/work/app', 'c1', 'claude'], ends)
  }
})

test('a view opened again trusts no look from before: a skill is tried in Orca, and no old AI is named for it (ADR-0169)', async () => {
  const tried = []
  const host = {
    has: () => true,
    call: async (_method, { skill }) => {
      tried.push(skill)
      throw Object.assign(new Error('no'), { code: 'unavailable' })
    },
  }
  const terminal = { family: 'codex', terminal: true, chatKey: '' }
  for (const late of ['front', 'list']) {
    const at = await mountSkills({ host, at: 'terminal' })
    await at.goes(terminal)
    const tab = (i) => at.root.querySelectorAll('.sb-seg-btn')[i].click()
    const [front, list] = [deferred(), deferred()]
    if (late === 'front') {
      at.set({ front: front.promise })
      at.clock.advance(2_100)
    } else {
      tab(0)
      at.set({ list: () => list.promise })
      tab(2)
    }
    tab(0)
    const before = await at.answered(terminal)
    if (late === 'front') front.resolve(before)
    else list.resolve(before)
    await at.settle()
    at.set({ list: () => new Promise(() => {}) })
    tab(2)
    if (late === 'list') list.resolve(before)
    await at.settle()
    const n = tried.length
    await at.tap(0)
    assert.equal(tried.length, n + 1, `${late}: the terminal seen before is forgotten`)
    const { copyOnly, originFamily, originChat } = at.uses.at(-1)
    assert.deepEqual(
      { copyOnly, originFamily, originChat },
      { copyOnly: true, originFamily: '', originChat: '' },
    )
  }
})

test('a panel believes the worker that started last, whatever its clock says, and not a late answer of the one before (ADR-0169)', async () => {
  const at = await mountSkills({ at: 'cutOff' })
  const look = (workerId, frontSeq, cutOff) => ({ family: '', cutOff, chatKey: '', workerId, frontSeq })
  await at.goes(look('one', 900, true))
  assert.equal(at.foot(), true)
  await at.goes(look('one', 899, false))
  assert.equal(at.foot(), true, 'an older look')
  await at.goes(look('two', 1, false))
  assert.equal(at.foot(), false, 'the next worker counts from the start')
  await at.goes(look('one', 901, true))
  assert.equal(at.foot(), false, 'the worker before it answers late')
  await at.goes(look('two', 2, true))
  assert.equal(at.foot(), true)
})

test('the line at the bottom shows only where Orca does not say what is in front and a click can only copy (ADR-0169)', async () => {
  const at = await mountSkills({ at: 'cutOff' })
  assert.equal(at.foot(), true)
  assert.match(at.root.querySelector('.k-foot').textContent, /clicking a skill only copies it/)
  await at.asks('chat')
  assert.equal(at.foot(), false)
  for (const place of ['cutOff', 'terminal', 'cutOff', 'other']) {
    await at.goes(place)
    assert.equal(at.foot(), place === 'cutOff', place)
  }
  await at.goes('cutOff')
  await at.counted()
  assert.equal(at.foot(), true, 'a list without a look says nothing about what is in front')
  assert.equal((await mountSkills({ at: 'cutOff', names: [] })).foot(), false, 'nothing to click')
})

test('one row twice within 500 ms is one click, the worker decides after the panel lost the keyboard, and selected text ignores clicks (ADR-0139, ADR-0169)', async () => {
  const origNow = Date.now
  const now = origNow()
  Date.now = () => now
  const sent = (of) => of.uses.map((u) => [u.name, u.again === true])
  try {
    const term = await mountSkills({ at: 'terminal' })
    const typing = deferred()
    term.set({ answer: () => typing.promise })
    await term.tap(0)
    await term.tap(0)
    assert.deepEqual(sent(term), [['draft', false]], 'also while it is typed')
    term.leave()
    await term.tap(0)
    await term.tap(1)
    assert.deepEqual(sent(term), [
      ['draft', false],
      ['draft', true],
      ['plan', false],
    ])
    typing.resolve({ say: null, family: 'claude' })
    await term.settle()

    const form = await mountSkills()
    form.set({ answer: () => ({ say: 'copied', family: 'claude' }) })
    await form.other(0)
    await form.other(0)
    form.leave()
    await form.other(0)
    assert.deepEqual(
      sent(form),
      [
        ['draft', false],
        ['draft', true],
      ],
      'the other form too',
    )

    const origSel = globalThis.window.getSelection
    globalThis.window.getSelection = () => ({
      type: 'Range',
      isCollapsed: false,
      toString: () => 'picked hint',
    })
    await form.tap(2)
    assert.equal(form.uses.length, 2, 'selecting the text of a row is no click')
    globalThis.window.getSelection = origSel
  } finally {
    Date.now = origNow
  }
})

test('taking a skill out of "Only when you call it" names only the AIs that see it again (ADR-0143)', async () => {
  const base = makeBaseResponses()
  const list = {
    ok: true,
    ranked: true,
    place: '/work/app',
    skills: [
      {
        name: 'deploy',
        calls: { claude: '/deploy', grok: '/deploy', codex: '$deploy' },
        hint: 'Ship it',
        used: false,
        manualBy: 'user',
        hides: { claude: true, grok: true, codex: false },
      },
    ],
    flow: [],
    recent: [],
  }
  const cases = [
    [{ claude: true, grok: true, codex: false }, /This only takes the mark off/, /sees? deploy again/],
    [{ claude: true, grok: false, codex: false }, /on, Grok Build sees deploy again/, /Claude Code/],
  ]
  for (const [hides, want, not] of cases) {
    const { root } = await mountPanel(async (method) =>
      method === 'skills.list'
        ? list
        : method === 'skills.manual'
          ? { ok: true, hides }
          : method === 'skills.use'
            ? { say: 'no-host' }
            : (base[method] ?? { ok: true }),
    )
    root.querySelectorAll('.sb-seg-btn')[2].click()
    await flushMicrotasks(20)
    root.querySelector('button.k-go').click()
    await flushMicrotasks(20)
    const told = root.querySelector('.k-say.said')
    // WHY: a narrow panel can cut what a row says after a click, and its tooltip then has the rest.
    assert.deepEqual(
      [told.textContent, told.getAttribute('title')],
      Array(2).fill('Copied. No AI found. Paste into an AI.'),
    )
    root.querySelector('button.k-eye').click()
    await flushMicrotasks(20)
    const said = root.querySelector('.k-ask').textContent
    assert.match(said, want)
    assert.doesNotMatch(said, not)
    activeCleanup()
    activeCleanup = null
  }
})

const SIDE_ACCOUNTS = {
  ok: true,
  source: { ref: 'claude:main', family: 'claude', familyTitle: 'Claude Code', api: false, known: true },
  next: 'claude:main',
  follow: { account: 'claude:main' },
  accounts: ['claude:main', 'grok:main'].map((ref) => ({
    ref,
    label: ref,
    family: ref.split(':')[0],
    canAnswer: true,
  })),
}
const SIDE_SESSION = { account: 'claude:main', accountLabel: 'claude:main', family: 'claude', sessionId: 's' }
const sideTurn = (more) => ({
  id: 't1',
  question: 'why?',
  askedAt: '1',
  status: 'answering',
  answer: '',
  ...more,
})
const KEPT_LOCALE = 'sideby.orcaPanel.locale'
for (const [name, at, kept, chinese, reloads] of [
  ['its language in time is used at once', 100, {}, true, 0],
  ['late on a first start, the page starts again once', 3000, {}, false, 1],
  ['late, the language kept from last time is used', 3000, { [KEPT_LOCALE]: 'zh' }, true, 0],
  ['late with no storage, the page is not started again and again', 3000, null, false, 0],
])
  test(`Orca says its language after the panel loads: ${name} (ADR-0139)`, async (t) => {
    const held = new Map(Object.entries(kept ?? {}))
    const storage = {
      getItem(key) {
        if (!kept) throw new Error('no storage')
        return held.get(key) ?? null
      },
      setItem(key, value) {
        if (!kept) throw new Error('no storage')
        held.set(key, String(value))
      },
    }
    // WHY: the bug needs a system in another language than Orca; who runs this may have a Chinese one.
    const system = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en-US', languages: ['en-US'] },
    })
    t.after(() => Object.defineProperty(globalThis, 'navigator', system))
    let locale = 'en-US'
    let again = 0
    const { root, clock } = await mountPanel(
      async (method) => makeBaseResponses()[method] ?? { ok: true },
      storage,
      50,
      (clock) => {
        globalThis.location = { reload: () => again++ }
        const heard = []
        let started = false
        // WHY: the files of the panel take as long as they take; Orca's time runs from when the panel first asks it.
        const start = () => {
          if (started) return
          started = true
          clock.setTimeout(() => {
            locale = 'zh'
            for (const fn of heard) fn({ colorScheme: 'light' })
          }, at)
        }
        return {
          get locale() {
            start()
            return locale
          },
          on(name, fn) {
            start()
            if (name === 'theme') heard.push(fn)
            return { dispose() {} }
          },
          host: { call: () => new Promise(() => {}) },
        }
      },
    )
    assert.equal(/历史/.test(root.textContent), chinese)
    assert.equal(again, 0)
    for (let i = 0; i < 80; i++) {
      clock.advance(50)
      await flushMicrotasks(5)
    }
    assert.equal(again, reloads)
  })

/** ADR-0150: the Side chat tab on a running session; `replies` answer its requests, `asked` keeps them. */
async function mountSide(replies, kept, { storage, saves = [], slowMs, boot } = {}) {
  const base = makeBaseResponses()
  const asked = []
  const chat = { id: 'c1', title: 'why?', session: SIDE_SESSION, status: 'answering' }
  const all = {
    front: () => ({ session: SIDE_SESSION }),
    list: () => ({ ok: true, chats: [] }),
    accounts: () => SIDE_ACCOUNTS,
    models: () => ({ ok: true, models: [] }),
    ask: () => ({ ok: true, chat, turn: sideTurn() }),
    ...replies,
  }
  let prefs = kept
  /** ADR-0161: what sideby keeps of the choices made here, as its next `accounts` says it. */
  const choice = {}
  const panel = await mountPanel(
    async (method, params) => {
      if (method === 'prefs.load') return { prefs: await prefs }
      if (method === 'bootstrap' && boot) return boot
      if (method === 'prefs.save') {
        const next = JSON.parse(JSON.stringify(params.prefs))
        saves.push(next)
        prefs = next
        return { ok: true }
      }
      if (!method.startsWith('sidechat.')) return base[method] ?? { ok: true }
      const name = method.slice(9)
      asked.push([name, params])
      if (name === 'choose' && !all.choose) {
        const { for: _, follow, read, ...pin } = params
        if (read) choice.read = read
        else choice.pin = follow ? undefined : pin
        return { ok: true, ...choice }
      }
      const got = (await all[name]?.(name === 'show' ? { ...chat, ...params } : chat, params)) ?? {
        ok: false,
        code: 'lost',
      }
      return name === 'accounts' && got.ok ? { ...got, ...choice } : got
    },
    storage,
    slowMs,
  )
  const tick = () => flushMicrotasks(40)
  panel.root.querySelectorAll('.sb-seg-btn')[3].click()
  await tick()
  const go = () => panel.root.querySelector('.c-go').click()
  return {
    ...panel,
    answers: all,
    tick,
    go,
    prefs: () => prefs,
    asked: () => asked.map(([n]) => n),
    of: (name) => asked.filter(([n]) => n === name).map(([, p]) => p),
    input: panel.root.querySelector('.c-input'),
    send: async (text) => {
      const input = panel.root.querySelector('.c-input')
      input.value = text
      for (const fn of input.listeners.get('input')) fn({ target: input })
      go()
      await tick()
    },
    wait: async (ms) => {
      for (let t = 0; t < ms; t += 100) {
        panel.clock.advance(100)
        await flushMicrotasks(10)
      }
    },
  }
}

test('a question goes to the account on screen, and nowhere when the accounts could not be read again (ADR-0150)', async () => {
  let reads = 0
  const done = sideTurn({ status: 'done', answer: 'whole' })
  const side = await mountSide({
    accounts: () => (reads++ ? { ok: false, code: 'lost' } : SIDE_ACCOUNTS),
    ask: (chat) => ({ ok: true, chat, turn: done }),
  })
  assert.match(side.root.querySelector('.c-who').textContent, /claude:main/)
  await side.send('why?')
  const asked = () => side.of('ask').map((p) => p.expect.account)
  assert.deepEqual(asked(), ['claude:main'])
  assert.deepEqual(side.of('accounts')[0], { family: 'claude', for: 'claude:main', session: 's' })
  await side.send('and then?')
  assert.deepEqual(asked(), ['claude:main'])
  assert.equal(side.input.value, 'and then?')
  assert.ok(side.root.querySelector('.c-err'))
})

test('the whole conversation is asked of the account and model of the session, and a question keeps no choice (ADR-0156, ADR-0161)', async () => {
  const whole = { can: true, account: 'claude:main', model: 'opus-x', effort: 'high' }
  const done = sideTurn({ status: 'done', answer: 'whole', read: 'whole' })
  const failed = sideTurn({
    id: 't2',
    status: 'failed',
    account: 'claude:main',
    read: 'whole',
    error: { code: 'whole-failed', message: 'no' },
  })
  let turn = done
  const side = await mountSide({
    accounts: () => ({ ...SIDE_ACCOUNTS, follow: whole, whole, read: 'whole' }),
    ask: (chat) => ({ ok: true, chat, turn }),
  })
  assert.match(side.root.querySelector('.c-who').textContent, /claude:main.*opus-x · High.*Follows session/)
  await side.send('why?')
  const [first] = side.of('ask')
  assert.deepEqual(
    [
      first.expect.account,
      first.expect.model,
      first.expect.effort,
      first.read,
      first.rememberRead,
      first.remember,
    ],
    ['claude:main', 'opus-x', 'high', 'whole', false, false],
  )
  turn = failed
  await side.send('why not?')
  turn = done
  const [instead] = [...side.root.querySelectorAll('.c-tail button')].filter((b) =>
    /last part/.test(b.textContent),
  )
  instead.click()
  await side.tick()
  const way = side.of('ask').at(-1)
  assert.deepEqual([way.read, way.rememberRead], ['part', false], 'a way out of a failure is not a choice')
  side.root.querySelector('.c-who').click()
  await side.wait(300)
  side.root.querySelectorAll('.c-read .c-seg-btn')[1].click()
  await side.tick()
  await side.send('and then?')
  const next = side.of('ask').at(-1)
  assert.deepEqual(
    [next.expect.account, next.expect.model, next.read, next.rememberRead],
    ['claude:main', 'opus-x', 'part', false],
  )
  assert.deepEqual(side.of('choose'), [{ for: 'claude:main', read: 'part' }])
})

test('after a whole answer that failed, asking from the last part stays with the account and model that failed (ADR-0156)', async () => {
  const whole = { can: true, account: 'claude:main', model: 'opus-x', effort: 'high' }
  const failed = sideTurn({
    status: 'failed',
    account: 'claude:main',
    model: 'opus-x',
    effort: 'high',
    read: 'whole',
    error: { code: 'whole-failed', message: 'no' },
  })
  const side = await mountSide({
    accounts: () => ({ ...SIDE_ACCOUNTS, follow: whole, whole, read: 'whole' }),
    ask: (chat) => ({ ok: true, chat, turn: failed }),
  })
  const later = () => ({
    ...SIDE_ACCOUNTS,
    accounts: [
      ...SIDE_ACCOUNTS.accounts,
      { ...SIDE_ACCOUNTS.accounts[1], ref: 'agy:main', label: 'agy:main', family: 'agy' },
    ],
    // WHY: the session went on with another model meanwhile; the way out still asks who failed.
    follow: { account: 'claude:main', model: 'sonnet', effort: 'low' },
    whole: { ...whole, can: false, why: 'failed' },
    read: 'part',
  })
  side.answers.ask = (chat) => {
    side.answers.accounts = later
    return { ok: true, chat, turn: failed }
  }
  await side.send('why?')
  const button = (words) =>
    [...side.root.querySelectorAll('.c-tail button')].find((b) => words.test(b.textContent))
  assert.match(side.root.querySelector('.c-who').textContent, /claude:main/)
  button(/last part/).click()
  await side.tick()
  const way = side.of('ask').at(-1)
  assert.deepEqual(
    [way.account, way.model, way.effort, way.read, way.remember],
    ['claude:main', 'opus-x', 'high', 'part', false],
  )
  assert.equal(side.root.querySelector('.c-vendor').hidden, true)
  const { account, read } = way.expect
  assert.deepEqual([account, read], ['claude:main', 'part'])
  const pick = async (account) => {
    await side.wait(300)
    if (!side.root.querySelector('.c-pick')) side.root.querySelector('.c-who').click()
    await side.wait(300)
    side.root
      .querySelectorAll('.c-pick')
      .find((x) => x.textContent.includes(account))
      .click()
    await side.tick()
  }
  const pickGrok = () => pick('grok:main')
  side.answers.choose = () => ({ ok: false, code: 'unreadable' })
  side.root.querySelector('.c-who').click()
  await side.wait(300)
  await pickGrok()
  assert.match(side.root.querySelector('.c-who').textContent, /claude:main.*opus-x · High/)
  assert.match(side.root.querySelector('.c-say').textContent, /was not saved/)
  side.answers.choose = undefined
  await pickGrok()
  assert.match(side.root.querySelector('.c-who').textContent, /grok:main/)
  // WHY: what was on screen is who failed, not what the session goes on with.
  const lost =
    "It now uses the account's own default model, it was opus-x. Thinking is now Default, it was High."
  assert.equal(side.root.querySelector('.c-say').textContent, lost)
  side.answers.ask = (chat) => ({ ok: true, chat, turn: { ...failed, id: 't2' } })
  button(/last part/).click()
  await side.tick()
  assert.deepEqual([side.of('ask').length, side.of('ask').at(-1).expect.account], [3, 'grok:main'])
  // WHY: that answer failed too, so who failed goes on, also where the question moves to a new side chat.
  side.answers.ask = () => ({ ok: false, code: 'chat-full' })
  button(/last part/).click()
  await side.tick()
  side.root
    .querySelectorAll('.c-err button')
    .find((x) => /new side chat/.test(x.textContent))
    .click()
  await side.tick()
  const moved = side.of('ask').at(-1)
  assert.deepEqual(
    [side.of('ask').length, moved.chat, moved.account, moved.model],
    [5, undefined, 'claude:main', 'opus-x'],
  )
  // WHY: moved while a choice is on its way, it stays with who failed until that one is saved; a second click saves nothing.
  for (const kept of [false, true]) {
    const late = deferred()
    side.answers.choose = kept ? undefined : () => late.promise
    await pick('agy:main')
    await pick('agy:main')
    side.root
      .querySelectorAll('.c-err button')
      .find((x) => /new side chat/.test(x.textContent))
      .click()
    await side.tick()
    const asked = side.of('ask').length
    late.resolve({ ok: false, code: 'unreadable' })
    await side.tick()
    await side.wait(300)
    assert.match(
      side.root.querySelector('.c-who').textContent,
      kept ? /agy:main/ : /claude:main.*opus-x · High/,
    )
    if (!kept) {
      assert.equal(side.of('ask').length, asked, 'nothing goes to somebody else')
      await side.send('and now?')
      assert.equal(side.of('ask').at(-1).account, 'claude:main')
    }
  }
})

const key = (side, name) => {
  const ev = { key: name, target: side.input, preventDefault() {}, stopPropagation() {} }
  for (const fn of side.input.listeners.get('keydown')) fn(ev)
}
test('a choice is kept when it is made and holds in every tab; one that was not kept goes back and sends nothing (ADR-0161)', async () => {
  const follow = { account: 'claude:main', model: 'opus-x', effort: 'high' }
  let late = null
  const side = await mountSide({ accounts: () => ({ ...SIDE_ACCOUNTS, follow }) })
  const who = () => side.root.querySelector('.c-who').textContent
  const pick = async (word) => {
    side.root.querySelector('.c-who').click()
    await side.wait(300)
    side.root
      .querySelectorAll('.c-pick')
      .find((x) => x.textContent.includes(word))
      .click()
    await side.tick()
    side.root.querySelector('.c-who').click()
    await side.wait(300)
  }
  assert.match(who(), /claude:main.*opus-x · High.*Follows session/)
  await pick('grok:main')
  assert.deepEqual(side.of('choose'), [{ for: 'claude:main', account: 'grok:main' }])
  side.root
    .querySelectorAll('.ic-btn')
    .find((b) => b.getAttribute('title') === 'New side chat')
    .click()
  await side.tick()
  assert.match(who(), /grok:main.*Your choice/)
  await pick('Follow this session')
  assert.match(who(), /claude:main.*opus-x · High.*Follows session/)
  assert.deepEqual(side.of('choose').at(-1), { for: 'claude:main', follow: true })
  // WHY: a choice whose account cannot answer now looks the same here, and would come back.
  await pick('Follow this session')
  assert.equal(side.of('choose').length, 3)

  late = deferred()
  side.answers.choose = () => late.promise
  await pick('grok:main')
  assert.match(who(), /grok:main/)
  await side.send('why?')
  assert.equal(side.of('ask').length, 0)
  late.resolve({ ok: false, code: 'bad-value' })
  await side.tick()
  assert.equal(side.of('ask').length, 0)
  assert.equal(side.input.value, 'why?')
  assert.match(who(), /claude:main/)
  assert.match(side.root.querySelector('.c-say').textContent, /was not saved.*option for grok:main/)

  // WHY: another account is chosen alone, as its list of models is not known; what sideby then says to have changed is told.
  const two = { ...SIDE_ACCOUNTS.accounts[0], ref: 'claude:two', label: 'claude:two' }
  const pin = { account: 'claude:main', model: 'm1', effort: 'high' }
  const own = (model, effort) => ({ ...two, model, effort })
  for (const [there, after, said] of [
    [two, own('m2', 'low'), 'The model is now m2, it was m1. Thinking is now Low, it was High.'],
    [own('m1', 'high'), own('m1', 'medium'), 'Thinking is now Medium, it was High.'],
    [own('m2', 'low'), own('m1', 'high'), ''],
  ]) {
    let kept = false
    const next = await mountSide({
      accounts: () => ({
        ...SIDE_ACCOUNTS,
        follow,
        pin,
        accounts: [SIDE_ACCOUNTS.accounts[0], kept ? after : there],
      }),
      models: () => ({ ok: true, efforts: ['low', 'high'], models: [{ id: 'm1' }] }),
    })
    const say = () => next.root.querySelector('.c-say').textContent
    await next.tick()
    assert.deepEqual(next.of('models'), [], 'no list is read before it is asked for')
    next.root.querySelector('.c-who').click()
    await next.wait(300)
    const refresh = deferred()
    next.answers.accounts = () => refresh.promise
    const rows = next.root.querySelectorAll('.c-pick')
    rows.find((x) => x.textContent.includes('claude:two')).click()
    await next.tick()
    assert.equal(say(), '', 'nothing is said before sideby has')
    kept = true
    refresh.resolve({ ...SIDE_ACCOUNTS, follow, accounts: [SIDE_ACCOUNTS.accounts[0], after] })
    await next.wait(100)
    assert.deepEqual(next.of('choose'), [{ for: 'claude:main', account: 'claude:two' }])
    assert.equal(say(), said)
    next.input.value = 'x'
    for (const fn of next.input.listeners.get('input')) fn({ target: next.input })
    assert.equal(say(), '')
  }

  // WHY: the list of `/model` waits a moment for its names; it must not come up over what the user went on to.
  const lists = [deferred().promise, { ok: true, models: [{ id: 'm1' }] }]
  const ways = [
    [() => {}, true],
    [(next) => key(next, 'Escape'), false],
    [(next) => next.root.querySelector('.c-strip .ic-btn').click(), false],
  ]
  for (const [then, shown, models] of lists.flatMap((x) => ways.map((way) => [...way, x]))) {
    const next = await mountSide({ models: () => models })
    Object.assign(next.input, { selectionStart: 6, selectionEnd: 6, setSelectionRange() {} })
    const type = (value) => {
      next.input.value = value
      for (const fn of next.input.listeners.get('input')) fn({ target: next.input })
      return true
    }
    document.execCommand = () => type('')
    type('/model')
    await next.tick()
    key(next, 'Enter')
    await next.tick()
    then(next)
    await next.wait(500)
    assert.equal(Boolean(next.root.querySelector('.c-pop-who')), shown, String(then))
  }
})

test('“Ask X instead” asks X or nobody (ADR-0161)', async () => {
  const two = { ...SIDE_ACCOUNTS.accounts[0], ref: 'claude:two', label: 'claude:two' }
  let accounts = [...SIDE_ACCOUNTS.accounts, two]
  const side = await mountSide({
    accounts: () => ({ ...SIDE_ACCOUNTS, accounts }),
    ask: () => {
      accounts = SIDE_ACCOUNTS.accounts
      return { ok: false, code: 'quota-reached' }
    },
  })
  await side.send('why?')
  side.root
    .querySelectorAll('.c-err button')
    .find((b) => /Ask claude:two instead/.test(b.textContent))
    .click()
  await side.tick()
  assert.equal(side.of('ask').length, 1)
  assert.equal(side.input.value, 'why?')
})

test('a screenshot goes to the draft it was taken for or nowhere, and nothing is asked before it is there (ADR-0161)', async () => {
  const chats = ['c1', 'c2'].map((id) => ({ ...KEPT_CHAT, id, title: id, questions: 1 }))
  const late = deferred()
  let gone = false
  const side = await mountSide(
    {
      list: () => ({ ok: true, chats: gone ? [chats[1]] : chats }),
      show: ({ chat }) =>
        gone && chat === 'c1'
          ? { ok: false, code: 'no-chat' }
          : { ok: true, chat: { ...chats.find((x) => x.id === chat), turns: [TWO_TURNS[0]] } },
      capture: () => late.promise,
      attach: () => ({ ok: true, dropped: true }),
    },
    { sideTabs: { 'claude:main s': { tabs: ['c1', 'c2'], on: 'c1' } } },
  )
  side.root.querySelector('.c-plus').click()
  await side.tick()
  const shot = side.root.querySelectorAll('.c-pop .c-item').find((x) => /screenshot/.test(x.textContent))
  // WHY: only macOS has the menu; elsewhere there is nothing to take one with.
  if (!shot) return
  shot.click()
  await side.tick()
  await side.send('too early')
  assert.equal(side.of('ask').length, 0)
  side.input.value = ''
  for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
  gone = true
  side.root.querySelector('[data-all]').click()
  await side.tick()
  late.resolve({ ok: true, file: { id: 'f1', name: 'screenshot.png', type: 'image/png', size: 3 } })
  await side.tick()
  assert.equal(side.root.querySelectorAll('.c-files .c-file').length, 0)
  assert.deepEqual(side.of('attach'), [{ id: 'f1', drop: true }])
})

test('a file is deleted only once no tab holds it, one that is not taken at once, and nothing of a removed one is sent (ADR-0161)', async () => {
  let n = 0
  const late = deferred()
  const side = await mountSide({
    attach: () => {
      const { id = `f${++n}`, name, last, drop } = side.of('attach').at(-1)
      if (drop) return { ok: true, dropped: true }
      return { ok: true, id, ...(last ? { file: { id, name, type: 'image/png', size: 3 } } : {}) }
    },
    ask: () => ({ ok: false, code: 'chat-full' }),
    capture: () => late.promise,
  })
  const turns = async (until) => {
    for (let i = 0; i < 2_000 && !until(); i++) await new Promise((r) => setImmediate(r))
    await side.tick()
  }
  const paste = (...files) => {
    const ev = { target: document.body, clipboardData: { files, getData: () => '' }, preventDefault() {} }
    for (const fn of side.docListeners.get('paste')) fn(ev)
  }
  const chips = () => side.root.querySelectorAll('.c-files .c-file').length
  const busy = () => side.root.querySelectorAll('.c-files .busy').length
  const add = async (...names) => {
    paste(...names.map((name) => Object.assign(new Blob(['abc']), { name })))
    await turns(() => !busy())
  }
  const drops = () => side.of('attach').flatMap((x) => (x.drop ? [x.id] : []))
  const example = () => side.root.querySelector('.c-example').disabled
  assert.equal(example(), false)
  await add('a.png')
  assert.equal(example(), true, 'an example would leave the file out')
  await side.send('what is this?')
  side.root
    .querySelectorAll('.c-err button')
    .find((x) => /new side chat/.test(x.textContent))
    .click()
  await side.tick()
  assert.deepEqual(
    side.of('ask').map((x) => x.files),
    [[{ id: 'f1', name: 'a.png' }], [{ id: 'f1', name: 'a.png' }]],
  )
  side.root.querySelector('.c-file-x').click()
  assert.deepEqual([chips(), drops()], [0, []])
  side.root.querySelector('.c-tab button').click()
  await side.tick()
  assert.equal(chips(), 1)
  side.root.querySelector('.c-file-x').click()
  assert.deepEqual([chips(), drops()], [0, ['f1']])

  // WHY: Orca's limit makes a big file wait; the piece that waited must not follow a file that is gone.
  paste(Object.assign(new Blob([new Uint8Array(3_800_000)]), { name: 'big.png' }))
  const sent = side.of('attach').length
  await turns(() => side.of('attach').length >= sent + 75)
  const before = side.of('attach').length
  side.root.querySelector('.c-file-x').click()
  const real = Date.now
  Date.now = () => real() + 11_000
  await side.wait(11_000)
  await turns(() => drops().length > 1)
  Date.now = real
  assert.deepEqual([side.of('attach').length, drops()], [before + 1, ['f1', 'f2']])
  assert.equal(side.root.querySelector('.c-files').textContent, '')

  await add('b.png', 'c.png', 'd.png')
  side.root.querySelector('.c-plus').click()
  await side.tick()
  const shot = side.root.querySelectorAll('.c-pop .c-item').find((x) => /screenshot/.test(x.textContent))
  // WHY: only macOS has the menu; elsewhere there is nothing to take one with.
  if (!shot) return
  shot.click()
  await add('e.png')
  late.resolve({ ok: true, file: { id: 'f9', name: 'screenshot.png', type: 'image/png', size: 3 } })
  await side.tick()
  assert.deepEqual([chips(), drops().at(-1)], [4, 'f9'])
  assert.doesNotMatch(side.root.querySelector('.k-live').textContent, /screenshot/)
})

test('added files go with their question, come back when it was not sent, and a picture nobody can see is never left out (ADR-0161)', async () => {
  let n = 0
  const side = await mountSide({
    attach: () => {
      const { name, last, drop } = side.of('attach').at(-1)
      if (drop) return { ok: true, dropped: true }
      const id = `f${++n}`
      return { ok: true, id, ...(last ? { file: { id, name, type: 'image/png', size: 3 } } : {}) }
    },
    accounts: () => ({
      ...SIDE_ACCOUNTS,
      accounts: SIDE_ACCOUNTS.accounts.map((a) => (a.ref === 'grok:main' ? { ...a, images: false } : a)),
    }),
    ask: () => ({ ok: false, code: 'record-empty' }),
  })
  const add = async (...names) => {
    const files = names.map((name) => Object.assign(new Blob(['abc']), { name }))
    const ev = { target: document.body, clipboardData: { files, getData: () => '' }, preventDefault() {} }
    for (const fn of side.docListeners.get('paste')) fn(ev)
    assert.equal(side.root.querySelector('.c-go').disabled, true)
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
    await side.tick()
  }
  const chips = () => side.root.querySelectorAll('.c-files .c-file').length
  const type = (text) => {
    side.input.value = text
    for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
  }
  await add('a.png', 'b.png')
  assert.equal(side.root.querySelector('.c-go').disabled, true, 'a question is still needed')
  side.root.querySelector('.c-file-x').click()
  await side.tick()
  assert.deepEqual([chips(), side.of('attach').at(-1)], [1, { id: 'f1', drop: true }])
  await side.send('what is this?')
  assert.deepEqual(side.of('ask')[0].files, [{ id: 'f2', name: 'b.png' }])
  assert.deepEqual([side.input.value, chips()], ['what is this?', 1])
  const again = () =>
    side.root
      .querySelectorAll('.c-err button')
      .find((b) => /Ask again/.test(b.textContent))
      .click()
  side.root.querySelector('.c-file-x').click()
  again()
  await side.tick()
  assert.deepEqual([side.of('ask').length, side.of('ask')[1].files], [2, undefined])
  await add('c.png', 'd.png', 'e.png', 'f.png')
  assert.equal(chips(), 4)
  side.root.querySelector('.c-file-x').click()
  const adding = add('g.png', 'h.png')
  again()
  await adding
  assert.equal(side.of('ask').length, 2, 'nothing is asked while a file is on its way')
  assert.equal(chips(), 4)
  assert.match(side.root.querySelector('.c-files').textContent, /up to 4 files/)
  for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
  assert.doesNotMatch(side.root.querySelector('.c-files').textContent, /up to 4 files/)

  while (chips()) side.root.querySelector('.c-file-x').click()
  const refuse = async () => {
    const files = [Object.assign(new Blob([new Uint8Array(4_200_000)]), { name: 'big.log' })]
    const ev = { target: document.body, clipboardData: { files, getData: () => '' }, preventDefault() {} }
    for (const fn of side.docListeners.get('paste')) fn(ev)
    await side.wait(100)
    return side.root.querySelector('.c-files').textContent
  }
  assert.match(await refuse(), /shorter part of it, or a screenshot\./)
  await add('p.png')
  side.root.querySelector('.c-who').click()
  await side.wait(300)
  side.root
    .querySelectorAll('.c-pick')
    .find((x) => x.textContent.includes('grok:main'))
    .click()
  await side.tick()
  assert.match(await refuse(), /Add a shorter part of it\.$/, 'no screenshot where no picture can be seen')
  assert.match(side.root.querySelector('.c-say').textContent, /can't see pictures/)
  assert.equal(side.root.querySelector('.c-go').disabled, true)
  type('')
  again()
  await side.tick()
  assert.equal(side.of('ask').length, 2)
  assert.match(side.root.querySelector('.c-err').textContent, /can't see pictures/)

  while (chips()) side.root.querySelector('.c-file-x').click()
  const files = [{ id: 'f0', name: 'a.png', type: 'image/png', size: 3 }]
  const turn = sideTurn({ status: 'done', answer: 'whole', files, unseen: ['old.png'], cut: ['long.txt'] })
  side.answers.ask = (chat) => ({ ok: true, chat, turn })
  await side.send('and in words?')
  assert.match(
    side.root.querySelector('.c-tail').textContent,
    /did not see: old\.png.*beginning of: long\.txt/,
  )
  type('and now?')
  assert.match(
    side.root.querySelector('.c-say').textContent,
    /can't see the pictures of your earlier questions/,
  )
  assert.equal(side.root.querySelector('.c-go').disabled, false)
})

/** ADR-0155: a side chat whose conclusion the list names without its text, as the bridge does. */
const KEPT_CHAT = {
  id: 'c1',
  title: 'why?',
  session: SIDE_SESSION,
  updatedAt: '1',
  questions: 2,
  status: 'done',
}
const keptOf = (text, turns, id = text) => ({ id, text, turns, savedAt: '1' })
const listed = ({ kept, ...chat }) => {
  const { text: _, ...rest } = kept
  return { ...chat, kept: rest }
}
const TWO_TURNS = [
  sideTurn({ status: 'done', answer: 'Answer1' }),
  sideTurn({ id: 't2', question: 'and?', status: 'done', answer: 'Answer2' }),
]
const giveAt = (side, n) =>
  [...side.root.querySelectorAll('.c-tail button')]
    .filter((b) => /Give to the session/.test(b.textContent))
    .at(n)
const giveKey = (side, key) => side.root.querySelector(`[data-give="${key}"]`)

test('a choice made in another side chat holds everywhere but where a whole answer just failed (ADR-0156, ADR-0161)', async () => {
  const whole = { can: true, account: 'claude:main', model: 'opus-x', effort: 'high' }
  let known = whole
  const one = { ...KEPT_CHAT, id: 'c1', title: 'one', questions: 1, status: 'answering' }
  const two = { ...KEPT_CHAT, id: 'c2', title: 'two', questions: 1 }
  const running = sideTurn({ account: 'claude:main', model: 'opus-x', effort: 'high', read: 'whole' })
  const error = { code: 'whole-failed', message: 'no' }
  let turn = running
  const side = await mountSide(
    {
      accounts: () => ({ ...SIDE_ACCOUNTS, follow: whole, whole: known, read: 'whole' }),
      list: () => ({ ok: true, chats: [one, two] }),
      show: ({ chat }) => ({
        ok: true,
        chat:
          chat === 'c1' ? { ...one, status: turn.status, turns: [turn] } : { ...two, turns: [TWO_TURNS[0]] },
      }),
      ask: () => ({ ok: false, code: 'timeout' }),
    },
    { sideTabs: { 'claude:main s': { tabs: ['c1', 'c2'], on: 'c2' } } },
  )
  const open = async (title) => {
    const tab = side.root.querySelectorAll('.c-tab').find((x) => x.textContent.includes(title))
    tab.querySelector('button').click()
    await side.tick()
  }
  await open('one')
  await open('two')
  side.root.querySelector('.c-who').click()
  await side.wait(300)
  side.root
    .querySelectorAll('.c-pick')
    .find((x) => x.textContent.includes('grok:main'))
    .click()
  await side.tick()
  side.root.querySelector('.c-who').click()
  turn = { ...running, status: 'failed', error }
  known = { ...whole, can: false, why: 'failed' }
  await open('one')
  await side.wait(30_000)
  assert.match(side.root.querySelector('.c-who').textContent, /claude:main.*opus-x/)
  await open('two')
  assert.match(side.root.querySelector('.c-who').textContent, /grok:main.*Your choice/)
  await side.send('another question')
  const sent = side.of('ask').at(-1)
  assert.deepEqual([sent.chat, sent.account, sent.expect.account], ['c2', undefined, 'grok:main'])
})

test('a conclusion that waits and cannot be read is not replaced; read again, the new answer joins it (ADR-0155)', async () => {
  let chat = { ...KEPT_CHAT, keptRev: 1, kept: keptOf('Answer1, but mine', ['t1']) }
  let reads = true
  const side = await mountSide({
    list: () => ({ ok: true, chats: [listed(chat)] }),
    show: () =>
      reads ? { ok: true, chat: { ...chat, turns: TWO_TURNS } } : { ok: false, code: 'unreadable' },
    keep: () => {
      const { rev, text, turns } = side.of('keep').at(-1)
      if (rev !== chat.keptRev) return { ok: false, code: 'kept-changed' }
      chat = { ...chat, keptRev: rev + 1, kept: keptOf(text, turns) }
      return { ok: true, chat }
    },
  })
  chat = { ...chat, keptRev: 2, kept: keptOf('from elsewhere', ['t1']) }
  reads = false
  side.root.querySelector('[data-all]').click()
  await side.tick()
  giveAt(side, 1).click()
  await side.tick()
  assert.equal(Boolean(side.root.querySelector('.c-give-text')), false)
  assert.match(side.root.querySelector('.c-give').textContent, /could not be read/)
  giveKey(side, 'retry').click()
  await side.tick()
  assert.equal(Boolean(side.root.querySelector('.c-give-text')), false)
  reads = true
  giveKey(side, 'retry').click()
  await side.tick()
  const field = () => side.root.querySelector('.c-give-text')
  assert.equal(field().value, 'from elsewhere\n\n**and?**\n\nAnswer2')
  assert.equal(side.of('keep').length, 0)

  chat = { ...chat, keptRev: 3, kept: keptOf('changed again', ['t1']) }
  const save = async () => {
    side.root.querySelector('[data-save]').click()
    await side.tick()
  }
  await save()
  assert.equal(field().value, 'from elsewhere\n\n**and?**\n\nAnswer2')
  assert.match(side.root.querySelector('.c-give').textContent, /changed again/)
  await save()
  assert.equal(Boolean(field()), false)
  assert.deepEqual([chat.keptRev, chat.kept.text], [4, 'from elsewhere\n\n**and?**\n\nAnswer2'])
})

test('a late answer to a question brings back no conclusion replaced or deleted since (ADR-0155)', async () => {
  for (const clear of [false, true]) {
    let chat = { ...KEPT_CHAT, keptRev: 1, kept: keptOf('old', ['t1']) }
    const old = chat
    let answered = () => {}
    const side = await mountSide({
      list: () => ({ ok: true, chats: [listed(chat)] }),
      show: () => ({ ok: true, chat: { ...chat, turns: TWO_TURNS } }),
      ask: () => new Promise((resolve) => (answered = resolve)),
      keep: () => {
        const { rev, text, turns } = side.of('keep').at(-1)
        const { kept: _, ...rest } = chat
        chat = { ...rest, keptRev: rev + 1, ...(clear ? {} : { kept: keptOf(text, turns) }) }
        return { ok: true, chat }
      },
    })
    await side.send('more?')
    if (clear) {
      giveKey(side, 'drop').click()
      giveKey(side, 'yes').click()
    } else {
      giveAt(side, 1).click()
      await side.tick()
      side.root.querySelector('[data-save]').click()
    }
    await side.tick()
    const turn = sideTurn({ id: 't3', question: 'more?' })
    answered({ ok: true, chat: { ...old, questions: 3 }, turn })
    await side.tick()
    if (clear) assert.equal(Boolean(giveKey(side, 'edit')), false)
    else {
      giveKey(side, 'edit').click()
      await side.tick()
      assert.equal(side.root.querySelector('.c-give-text').value, 'old\n\n**and?**\n\nAnswer2')
    }
  }
})

test('a yes deletes the conclusion, or the side chat, it was asked about; what changed since stays and is asked about again (ADR-0155)', async () => {
  const mount = async (late) => {
    let chat = { ...KEPT_CHAT, keptRev: 1, kept: keptOf('old', ['t1']) }
    let lists = 0
    const answer = (name, change) => () => {
      if (side.of(name).at(-1).rev !== chat.keptRev) return { ok: false, code: 'kept-changed' }
      chat = change(chat)
      return { ok: true, chat }
    }
    const side = await mountSide({
      list: () => (late && lists++ ? late.promise : { ok: true, chats: [listed(chat)] }),
      show: () => ({ ok: true, chat: { ...chat, turns: TWO_TURNS } }),
      keep: answer('keep', ({ kept: _, ...rest }) => ({ ...rest, keptRev: rest.keptRev + 1 })),
      remove: answer('remove', (c) => c),
    })
    const elsewhere = () => {
      chat = { ...chat, keptRev: 2, kept: keptOf('from elsewhere', ['t1']) }
      return { ok: true, chats: [listed(chat)] }
    }
    const click = async (el) => {
      el.click()
      await side.tick()
    }
    return { side, elsewhere, click, revs: (name) => side.of(name).map((x) => x.rev), now: () => chat }
  }

  const a = await mount()
  await a.click(giveKey(a.side, 'drop'))
  a.elsewhere()
  await a.click(a.side.root.querySelector('[data-all]'))
  await a.click(giveKey(a.side, 'yes'))
  assert.deepEqual(
    [a.revs('keep'), a.now().kept?.text, Boolean(giveKey(a.side, 'yes'))],
    [[1], 'from elsewhere', false],
  )
  assert.match(a.side.root.querySelector('.c-give').textContent, /conclusion changed/)
  await a.click(giveKey(a.side, 'drop'))
  await a.click(giveKey(a.side, 'yes'))
  assert.deepEqual([a.revs('keep'), a.now().kept], [[1, 2], undefined])

  const late = deferred()
  const b = await mount(late)
  const yes = () => b.side.root.querySelector('.c-kept .c-danger')
  await b.click(b.side.root.querySelector('[data-all]'))
  await b.click(b.side.root.querySelector('.c-kept-row .ic-btn'))
  late.resolve(b.elsewhere())
  await b.side.tick()
  await b.click(yes())
  assert.deepEqual([b.revs('remove'), b.side.root.querySelectorAll('.c-kept').length], [[1], 1])
  assert.match(b.side.root.querySelector('.c-kept').textContent, /conclusion changed/)
  // WHY: the removed side chat was the one open; its words leave before the empty state's come, never through them.
  const moves = []
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {} })
  FakeElement.prototype.animate = function (frames, how) {
    moves.push([
      this.classList.contains('c-ghost') ? 'old' : 'new',
      frames.map((f) => f.opacity),
      how.duration,
    ])
    return { finished: Promise.resolve() }
  }
  Object.defineProperty(FakeElement.prototype, 'firstElementChild', {
    configurable: true,
    get() {
      return this.childNodes.find((n) => n.nodeType === 1) ?? null
    },
  })
  try {
    await b.click(yes())
  } finally {
    delete FakeElement.prototype.animate
    delete FakeElement.prototype.firstElementChild
  }
  const seen = (which, at) => {
    const [, opacity] = moves.find(([name]) => name === which)
    return opacity[at] > 0
  }
  assert.deepEqual(
    moves.map(([name, opacity, ms]) => [name, opacity.length, ms]),
    [
      ['old', 3, 160],
      ['new', 3, 160],
    ],
  )
  for (const at of [0, 1, 2])
    assert.equal(seen('old', at) && seen('new', at), false, `both drawn at step ${at}`)
  // WHY: the removed row stays while it folds away.
  await b.side.wait(200)
  assert.deepEqual([b.revs('remove'), b.side.root.querySelectorAll('.c-kept').length], [[1, 2], 0])
})

/** WHY: the fake DOM keeps no focus; for one test it does, as a browser would. `press` is a key on what has it. */
function withFocus(side) {
  const was = FakeElement.prototype.focus
  FakeElement.prototype.focus = function () {
    globalThis.document.activeElement = this
  }
  const press = (key) => {
    const ev = { key, target: globalThis.document.activeElement, preventDefault() {}, stopPropagation() {} }
    for (let at = ev.target; at; at = at.parentNode)
      for (const fn of at.listeners?.get('keydown') ?? []) fn(ev)
    return side.tick()
  }
  const click = async (el) => {
    el.focus()
    el.click()
    await side.tick()
  }
  return { press, click, done: () => (FakeElement.prototype.focus = was) }
}
const rowOf = (side, title) =>
  side.root
    .querySelectorAll('.c-kept')
    .find((x) => x.querySelector('.c-item').getAttribute('title') === title)

test('removing the last side chat leaves the focus on the button of the list, so Enter asks nothing (ADR-0150)', async () => {
  const side = await mountSide({
    list: () => ({ ok: true, chats: [KEPT_CHAT] }),
    show: () => ({ ok: true, chat: { ...KEPT_CHAT, turns: TWO_TURNS } }),
    remove: () => ({ ok: true }),
  })
  const { press, click, done } = withFocus(side)
  try {
    side.input.value = 'not sent yet'
    for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
    const list = side.root.querySelector('[data-all]')
    await click(list)
    await click(side.root.querySelector('.c-kept-row .ic-btn'))
    await click(side.root.querySelector('.c-kept .c-danger'))
    await side.wait(1)
    await press('Enter')
    await press('Enter')
    assert.deepEqual(
      [side.root.querySelectorAll('.c-kept').length, side.of('ask').length, side.input.value],
      [0, 0, 'not sent yet'],
    )
    assert.equal(globalThis.document.activeElement, side.root.querySelector('[data-all]'))
  } finally {
    done()
  }
})

test('a side chat whose removal is answered late takes the focus only from its own row (ADR-0150)', async () => {
  for (const reduced of [true, false]) {
    const late = deferred()
    const chats = ['A', 'B', 'C'].map((id) => ({ ...KEPT_CHAT, id, title: id }))
    const side = await mountSide({
      list: () => ({ ok: true, chats }),
      show: () => ({ ok: true, chat: { ...KEPT_CHAT, turns: TWO_TURNS } }),
      remove: () => late.promise,
    })
    globalThis.matchMedia = () => ({ matches: reduced, addEventListener() {} })
    const { click, done } = withFocus(side)
    try {
      await click(side.root.querySelector('[data-all]'))
      await click(rowOf(side, 'A').querySelector('.ic-btn'))
      await click(rowOf(side, 'A').querySelector('.c-danger'))
      rowOf(side, 'C').querySelector('.c-item').focus()
      late.resolve({ ok: true })
      await side.tick()
      await side.wait(200)
      assert.equal(globalThis.document.activeElement.getAttribute('title'), 'C', `reduced motion ${reduced}`)
      assert.equal(side.root.querySelectorAll('.c-kept').length, 2)
    } finally {
      done()
      activeCleanup()
      activeCleanup = null
    }
  }
})

test('a question and its quotes go side by side, come back the same, and quotes alone never move to another side chat (§3.64 item 19)', async () => {
  const question = '>= 5\n\nis that the limit?'
  const quotes = ['a', 'b', 'c', 'd']
  const chat = {
    id: 'c1',
    title: 'one',
    session: SIDE_SESSION,
    updatedAt: '1',
    questions: 1,
    status: 'stopped',
  }
  const chats = [chat, { ...chat, id: 'c2', title: 'two' }]
  let gone = false
  const side = await mountSide(
    {
      list: () => ({ ok: true, chats: gone ? [chats[1]] : chats }),
      show: ({ chat: id }) =>
        gone && id === 'c1'
          ? { ok: false, code: 'no-chat' }
          : {
              ok: true,
              chat: {
                ...chats.find((x) => x.id === id),
                turns: [sideTurn({ status: 'stopped', question, quotes })],
              },
            },
      ask: () => ({ ok: false, code: 'record-empty' }),
    },
    { sideTabs: { 'claude:main s': { tabs: ['c1', 'c2'], on: 'c1' } } },
  )
  const type = (text) => {
    side.input.value = text
    for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
  }
  const shown = () => side.root.querySelectorAll('.c-quote').length
  const open = async (title) => {
    const tab = side.root.querySelectorAll('.c-tab').find((x) => x.textContent.includes(title))
    tab.querySelector('button').click()
    await side.tick()
  }
  await open('two')
  type('its own draft')
  await open('one')
  assert.equal(side.root.querySelectorAll('.c-quoted').length, 4)
  await side.send(question)
  assert.deepEqual([side.of('ask')[0].question, side.of('ask')[0].quotes], [question, undefined])
  assert.deepEqual([side.input.value, shown()], [question, 0])
  type('')
  const again = [...side.root.querySelectorAll('.c-tail button')].find((b) => /Ask again/.test(b.textContent))
  again.click()
  await side.tick()
  assert.deepEqual([side.of('ask')[1].question, side.of('ask')[1].quotes], [question, quotes])
  assert.deepEqual([side.input.value, shown()], [question, 4])
  type('')
  gone = true
  side.root.querySelector('[data-all]').click()
  await side.tick()
  assert.equal(shown(), 4)
  await side.send('about these')
  assert.deepEqual([side.of('ask')[2].chat, side.of('ask')[2].quotes], [undefined, quotes])
  await open('two')
  assert.deepEqual([side.input.value, shown()], ['its own draft', 0], 'the other side chat keeps its own')
  side.go()
  await side.tick()
  const { chat: to, question: own, quotes: none } = side.of('ask')[3]
  assert.deepEqual([to, own, none], ['c2', 'its own draft', undefined])
})

test('what stands in the field is what is saved, also after the same answer was given again (ADR-0155)', async () => {
  const turns = [sideTurn({ status: 'done', answer: 'because' })]
  const chat = {
    id: 'c1',
    title: 'why?',
    session: SIDE_SESSION,
    updatedAt: '1',
    questions: 1,
    status: 'done',
  }
  const side = await mountSide({
    list: () => ({ ok: true, chats: [chat] }),
    show: () => ({ ok: true, chat: { ...chat, turns } }),
    keep: () => ({ ok: true, chat: { ...chat, kept: { id: 'k', text: 'x', turns: ['t1'], savedAt: '1' } } }),
  })
  const give = () =>
    [...side.root.querySelectorAll('.c-tail button')].find((b) => /Give to the session/.test(b.textContent))
  give().click()
  await side.tick()
  const field = () => side.root.querySelector('.c-give-text')
  assert.equal(field().value, 'because')
  field().value = 'my own words'
  for (const fn of field().listeners.get('input')) fn({ target: field() })
  give().click()
  await side.tick()
  assert.equal(field().value, 'my own words')
  side.root.querySelector('[data-save]').click()
  await side.tick()
  assert.equal(side.of('keep')[0].text, 'my own words')
})

test('a session whose service has nobody to answer is asked about only by the account the user then picks (ADR-0150)', async () => {
  const session = { ...SIDE_SESSION, account: 'claude:api', accountLabel: 'api' }
  const source = { ...SIDE_ACCOUNTS.source, ref: 'claude:api', api: true }
  const { next: _, follow: __, ...rest } = SIDE_ACCOUNTS
  const side = await mountSide({
    front: () => ({ session }),
    accounts: () => ({ ...rest, source, reason: { code: 'cannot-answer', message: 'x' } }),
    ask: () => ({ ok: false, code: 'timeout' }),
  })
  await side.send('why?')
  assert.equal(side.of('ask').length, 0)
  assert.match(side.root.querySelector('.c-err').textContent, /Choose who answers/)
  side.root.querySelector('.c-who').click()
  await side.wait(300)
  side.root
    .querySelectorAll('.c-pick')
    .find((x) => x.textContent.includes('claude:main'))
    .click()
  await side.tick()
  assert.equal(side.root.querySelector('.c-vendor').hidden, false)
  await side.send('why?')
  assert.deepEqual(
    side.of('ask').map((p) => p.expect.account),
    ['claude:main'],
  )
  assert.deepEqual(side.of('choose'), [{ for: 'claude:api', account: 'claude:main' }])
})

test('a yes goes once to the request on screen, which no late read brings back, and what was done stays in sight (ADR-0163)', async () => {
  const want = {
    id: 'a1',
    kind: 'tool',
    tool: 'mcp__files__archive',
    title: 'Remove it',
    input: 'rm <b>a</b>',
  }
  const step = { id: 's1', kind: 'tool', tool: 'Bash', title: 'rm notes.txt', input: 'rm notes.txt' }
  const chat = { id: 'c1', title: 'why?', session: SIDE_SESSION }
  const read = { ok: true, events: true, chat: { ...chat, turns: [sideTurn({ ask: want })] } }
  const lost = () => (side.of('reply').length > 3 ? { ok: false, code: 'ask-gone' } : null)
  const side = await mountSide({
    // WHY: the third reply never comes back; the one after it finds that the request is over.
    reply: () =>
      [{ ok: true, taken: true }, { ok: true, taken: true }, null][side.of('reply').length - 1] ?? lost(),
    show: ({ chat: id }) =>
      id === 'c1'
        ? read
        : { ...read, chat: { ...chat, id, turns: [sideTurn({ id: `t${id}`, ask: { ...want, id } })] } },
    // WHY: of two that wait, the view reads only the one in front; the other is known by its line in the list.
    list: () => ({
      ok: true,
      chats: ['c2', 'c3'].map((id) => ({
        ...chat,
        id,
        status: 'answering',
        questions: 1,
        turn: `t${id}`,
        updatedAt: id,
        asking: true,
      })),
    }),
  })
  let n = 0
  const hear = (ev) => side.heard.get('sidechat.progress')({ chat: 'c1', turn: 't1', n: ++n, ...ev })
  const press = async (n) => {
    side.root.querySelectorAll('.c-want-acts button')[n].click()
    await side.tick()
  }
  side.root.querySelector('[data-all]').click()
  await side.tick()
  for (const row of side.root.querySelectorAll('.c-kept')) assert.match(row.textContent, /Waiting for you/)
  const dot = side.root.querySelector('.sb-side-dot')
  side.root.querySelectorAll('.sb-seg-btn')[0].click()
  assert.deepEqual([dot.hidden, dot.title], [false, 'Waiting for you'])
  side.root.querySelectorAll('.sb-seg-btn')[3].click()
  await side.tick()
  side.root.querySelector('.c-strip .ic-btn').click()
  await side.send('why?')
  const says = () => side.root.querySelector('.c-steps-head').textContent
  hear({ type: 'step', step: { ...step, id: 's0', status: 'running' } })
  await side.wait(600)
  assert.match(says(), /Working on it/)
  // WHY: the dwell is on the page's own clock, which the fake timers do not move.
  const { now } = performance
  let skew = 0
  performance.now = () => now.call(performance) + skew
  try {
    hear({ type: 'step', step: { ...step, id: 's0', status: 'done' } })
    await side.wait(200)
    assert.match(says(), /Working on it/, 'the next step often follows at once')
    skew = 1000
    await side.wait(500)
    assert.match(says(), /Thinking/)
  } finally {
    performance.now = now
  }
  hear({ type: 'step', step: { ...step, status: 'running' } })
  hear({ type: 'ask', ask: want })
  await side.wait(100)
  assert.equal(side.root.querySelector('.c-want-what').textContent, want.input)
  assert.match(side.root.querySelector('.c-want-title').textContent, /files: archive/)
  assert.ok(side.root.querySelector('.c-tab.on .c-needs'))
  await press(0)
  assert.deepEqual(side.of('reply'), [{ chat: 'c1', turn: 't1', ask: 'a1', allow: true }])
  await side.wait(21_000)
  assert.ok(side.of('show').length > 0)
  assert.equal(side.root.querySelector('.c-want-what'), null, 'a read from before the yes asks nothing again')
  // WHY: cut to be shown, two questions or options can read the same; each still has an answer of its own.
  const options = ['o1', 'o2'].map((id) => ({ id, label: 'A' }))
  const questions = ['q1', 'q2', 'q3'].map((id) => ({
    id,
    question: 'Which?',
    options,
    multiSelect: id === 'q1',
  }))
  hear({
    type: 'ask',
    ask: { id: 'a2', kind: 'question', tool: 'AskUserQuestion', title: 'Which?', questions },
  })
  await side.wait(100)
  const picks = side.root.querySelectorAll('.c-option')
  const fields = side.root.querySelectorAll('.c-want-text')
  const type = (i, text) => {
    fields[i].value = text
    for (const fn of fields[i].listeners.get('input')) fn({ target: fields[i] })
  }
  const answer = side.root.querySelectorAll('.c-want-acts button')[0]
  picks[0].click()
  picks[1].click()
  type(1, 'Green')
  picks[3].click()
  assert.equal(fields[1].value, '')
  type(1, 'Green')
  assert.equal(picks[3].getAttribute('aria-pressed'), 'false')
  picks[3].click()
  assert.deepEqual([fields[1].value, picks[3].getAttribute('aria-pressed')], ['', 'true'])
  assert.equal(answer.disabled, true, 'the third question has no answer yet')
  picks[4].click()
  type(2, 'Mine')
  assert.equal(picks[4].getAttribute('aria-pressed'), 'false')
  assert.equal(answer.disabled, false)
  await press(0)
  assert.deepEqual(side.of('reply')[1].answers, {
    q1: { options: ['o1', 'o2'] },
    q2: { options: ['o2'] },
    q3: { text: 'Mine' },
  })
  hear({ type: 'ask', ask: { ...want, id: 'a3' } })
  await side.wait(100)
  await press(1)
  assert.match(side.root.querySelector('.c-want-card').textContent, /not known whether your answer arrived/)
  await press(1)
  assert.deepEqual(
    side
      .of('reply')
      .slice(2)
      .map((x) => [x.ask, x.allow]),
    [
      ['a3', false],
      ['a3', false],
    ],
  )
  assert.match(side.root.querySelector('.c-want').textContent, /no longer needs/)
  side.input.value = 'and then?'
  for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
  const enter = { key: 'Enter', preventDefault() {}, stopPropagation() {} }
  for (const fn of side.input.listeners.get('keydown')) fn(enter)
  assert.match(side.root.querySelector('.c-say').textContent, /^Still answering\. Your text is kept/)
  assert.deepEqual([side.input.value, side.of('ask').length], ['and then?', 1])
  hear({ at: 0, text: '', end: { status: 'stopped', length: 0, totalMs: 63_000, waitedMs: 60_000 } })
  await side.wait(100)
  assert.equal(side.root.querySelector('.c-say').textContent, '')
  assert.match(side.root.querySelector('.c-turn').textContent, /Stopped after 3s/)
  assert.equal(side.root.querySelector('.c-tab.on .c-needs'), null)
  side.root.querySelector('.c-steps-head').click()
  assert.match(side.root.querySelector('.c-steps').textContent, /Took 2 steps.*rm notes\.txt.*Stopped/)
  assert.match(side.root.querySelector('.c-tail').textContent, /already done stays done/)

  // WHY: opened anew 35 s in, with a request that came 5 s in; the clock of the computer is set forward meanwhile.
  const date = Date.now
  let later = 0
  Date.now = () => date() + later * 1000 + (later > 5 ? 3_600_000 : 0)
  performance.now = () => now.call(performance) + later * 1000
  try {
    const askedAt = new Date(date() - 35_000).toISOString()
    const turn = sideTurn({ askedAt, ask: want, waitedMs: 30_000 })
    const again = await mountSide({
      show: () => ({ ...read, chat: { ...chat, turns: [turn] } }),
      list: () => ({
        ok: true,
        chats: [{ ...chat, status: 'answering', questions: 1, turn: 't1', asking: true }],
      }),
    })
    const says = () => again.root.querySelector('.c-by-time').textContent
    const on = (ev) => again.heard.get('sidechat.progress')({ chat: 'c1', turn: 't1', ...ev })
    again.root.querySelector('[data-all]').click()
    await again.tick()
    again.root.querySelector('.c-kept .c-item').click()
    await again.wait(300)
    assert.match(says(), /Working for 5s/)
    later = 10
    await again.wait(1100)
    assert.match(says(), /Working for 5s/)
    on({ n: 1, type: 'ask', ask: null })
    later = 12
    await again.wait(1100)
    assert.match(says(), /Working for 7s/)
    Object.assign(turn, { status: 'done', ask: undefined, totalMs: 47_000, waitedMs: 40_000 })
    on({ n: 2, at: 0, text: '', end: { status: 'done', length: 0, totalMs: 47_000, waitedMs: 40_000 } })
    await again.wait(500)
    assert.match(says(), /Worked for 7s/)
  } finally {
    Date.now = date
    performance.now = now
  }
})

test('Stop names the question on screen, and a chat that went on elsewhere is shown as it is (ADR-0150)', async () => {
  const later = sideTurn({ id: 't2', question: 'and now?', askedAt: '2', answer: 'It' })
  const side = await mountSide({
    stop: (chat) => ({
      ok: true,
      stopped: false,
      chat: { ...chat, turns: [sideTurn({ status: 'done', answer: 'whole' }), later] },
    }),
  })
  await side.send('why?')
  side.go()
  await side.tick()
  assert.deepEqual(side.of('stop'), [{ chat: 'c1', turn: 't1' }])
  assert.match(side.root.querySelector('.c-thread').textContent, /and now\?/)
  assert.equal(side.root.querySelector('.c-go').disabled, false)
  assert.equal(side.root.querySelector('.c-go').classList.contains('busy'), true)
})

test('a chat the list brought before its question was answered for stays one tab with one answer (ADR-0150)', async () => {
  const late = deferred()
  const held = {
    id: 'c1',
    title: 'why?',
    session: SIDE_SESSION,
    status: 'answering',
    questions: 1,
    turn: 't1',
  }
  let there = false
  const side = await mountSide({
    ask: () => late.promise,
    list: () => ({ ok: true, chats: there ? [{ ...held, updatedAt: '1' }] : [] }),
    show: () => ({ ok: true, events: true, chat: { ...held, turns: [sideTurn({ answer: 'It runs' })] } }),
  })
  await side.send('why?')
  there = true
  side.root.querySelector('[data-all]').click()
  await side.tick()
  side.root.querySelector('.c-kept .c-item').click()
  await side.tick()
  assert.equal(side.root.querySelectorAll('.c-tab').length, 2)
  late.resolve({ ok: true, chat: held, turn: sideTurn() })
  await side.tick()
  assert.equal(side.root.querySelectorAll('.c-tab').length, 1)
  assert.equal(side.root.querySelectorAll('.c-turn').length, 1)
  assert.match(side.root.querySelector('.c-a').textContent, /It runs/)
  assert.equal(side.of('show').length, 1)
})

test('an answer that falls silent is read again, so its end is never missed for good (ADR-0150)', async () => {
  const chat = { id: 'c1', title: 'why?', session: SIDE_SESSION }
  const side = await mountSide({
    show: () => ({
      ok: true,
      events: false,
      chat: { ...chat, turns: [sideTurn({ status: 'done', answer: 'whole' })] },
    }),
  })
  await side.send('why?')
  await side.wait(60_000)
  assert.equal(side.of('show').length, 1)
  assert.equal(side.root.querySelector('.c-go').classList.contains('busy'), false)
})

test('an account that became another service while it was read again gets nothing before the user asks again (ADR-0150)', async () => {
  const late = deferred()
  const own = { ref: 'claude:main', api: true }
  const now = {
    ...SIDE_ACCOUNTS,
    source: { ...SIDE_ACCOUNTS.source, ...own },
    accounts: SIDE_ACCOUNTS.accounts.map((a) => (a.ref === own.ref ? { ...a, ...own } : a)),
  }
  let reads = 0
  const side = await mountSide({
    accounts: () => (reads++ === 1 ? late.promise : reads > 1 ? now : SIDE_ACCOUNTS),
    ask: (chat) => ({ ok: true, chat, turn: sideTurn({ status: 'done', answer: 'whole' }) }),
  })
  await side.send('why?')
  assert.equal(side.of('ask').length, 1)
  await side.send('and then?')
  assert.equal(side.of('ask').length, 1)
  late.resolve(now)
  await side.tick()
  assert.equal(side.of('ask').length, 1)
  assert.equal(side.input.value, 'and then?')
  assert.ok(side.root.querySelector('.c-err'))
  side.go()
  await side.tick()
  assert.equal(side.of('ask').length, 2)
})

test('the Stop of a question asked elsewhere works after the one before it was stopped (ADR-0150)', async () => {
  const later = sideTurn({ id: 't2', question: 'and now?', askedAt: '2', answer: 'It' })
  const side = await mountSide({
    stop: () => ({ ok: true, stopped: true }),
    show: (chat) => ({
      ok: true,
      events: false,
      chat: { ...chat, turns: [sideTurn({ status: 'stopped', answer: 'half' }), later] },
    }),
  })
  await side.send('why?')
  side.go()
  await side.tick()
  assert.equal(side.root.querySelector('.c-go').disabled, true)
  await side.wait(14_000)
  assert.match(side.root.querySelector('.c-thread').textContent, /and now\?/)
  assert.equal(side.root.querySelector('.c-go').disabled, false)
  assert.equal(side.root.querySelector('.c-go').title, 'Stop')
  assert.equal(side.of('stop').length, 1)
  side.go()
  await side.tick()
  assert.deepEqual(side.of('stop').at(-1), { chat: 'c1', turn: 't2' })
})

test('settings that come late are not written over, neither in the worker nor in the storage the next panel reads (ADR-0150)', async () => {
  const late = deferred()
  const saves = []
  const stored = []
  const storage = { getItem: (k) => (k.includes('lang') ? 'en' : null), setItem: (k) => stored.push(k) }
  const side = await mountSide({}, late.promise, { storage, saves, slowMs: 900 })
  late.resolve({ since: '7d' })
  await side.tick()
  side.root.querySelectorAll('.sb-seg-btn')[0].click()
  await side.tick()
  assert.deepEqual([saves, stored], [[], []])
})

test('a question that was stopped before it was asked is not asked (ADR-0150)', async () => {
  const late = deferred()
  const side = await mountSide({ accounts: () => late.promise })
  await side.send('why?')
  side.go()
  assert.equal(side.input.value, 'why?')
  late.resolve(SIDE_ACCOUNTS)
  await side.tick()
  assert.equal(side.of('ask').length, 0)
  assert.equal(side.root.querySelector('.c-go').disabled, false)
  side.go()
  await side.tick()
  assert.equal(side.of('ask').length, 1)
})

test('without accounts to read a question is kept and the reason is shown (ADR-0150)', async () => {
  const side = await mountSide({ accounts: () => ({ ok: false, code: 'no-answer' }) })
  await side.send('why?')
  assert.equal(side.of('ask').length, 0)
  assert.equal(side.input.value, 'why?')
  assert.ok(side.root.querySelector('.c-err'))
})

test('an answer whose bridge ended is read until its end is known, or the user is told (ADR-0150)', async () => {
  let shows = []
  const chat = { id: 'c1', title: 'why?', session: SIDE_SESSION }
  const got = (more) => ({ ok: true, events: false, chat: { ...chat, turns: [sideTurn(more)] } })
  const lose = async () => {
    const side = await mountSide({ show: () => shows.shift() ?? { ok: false, code: 'lost' } })
    await side.send('why?')
    side.heard.get('sidechat.lost')({ chats: ['c1'] })
    return side
  }
  shows = [{ ok: false, code: 'lost' }, got(), got({ status: 'done', answer: 'whole' })]
  const back = await lose()
  await back.wait(5_000)
  assert.equal(back.root.querySelector('.c-go').classList.contains('busy'), false)
  activeCleanup()
  const side = await lose()
  await side.wait(60_000)
  const reads = side.of('show').length
  await side.wait(60_000)
  assert.equal(side.of('show').length, reads)
  assert.match(side.root.querySelector('.c-err').textContent, /Try again/)
  shows = [got({ status: 'done', answer: 'whole' })]
  side.root.querySelector('.c-err button').click()
  await side.tick()
  assert.equal(side.root.querySelector('.c-err'), null)
  assert.equal(side.root.querySelector('.c-go').classList.contains('busy'), false)
})

test('a question another company would see is asked only once the user knows (ADR-0150)', async () => {
  const late = deferred()
  const side = await mountSide({ accounts: () => late.promise })
  await side.send('why?')
  late.resolve({ ...SIDE_ACCOUNTS, accounts: SIDE_ACCOUNTS.accounts.slice(1), pin: { account: 'grok:main' } })
  await side.tick()
  assert.equal(side.of('ask').length, 0)
  assert.match(side.root.querySelector('.c-err').textContent, /You chose grok:main/)
  side.root.querySelector('.c-err button').click()
  await side.tick()
  assert.deepEqual(
    side.of('ask').map((p) => p.expect.account),
    ['grok:main'],
  )
})

test('an account that became another service keeps no model, effort or list of the old one, and the next try goes through (ADR-0150)', async () => {
  const two = (over) => ({
    ...SIDE_ACCOUNTS,
    accounts: [
      SIDE_ACCOUNTS.accounts[0],
      { ref: 'claude:two', label: 'claude:two', family: 'claude', canAnswer: true, ...over },
    ],
  })
  let now = two({ model: 'sonnet', effort: 'low' })
  let refuse = true
  const side = await mountSide({
    accounts: () => now,
    models: () => ({ ok: true, models: [{ id: 'sonnet' }, { id: 'opus' }], efforts: ['low', 'high'] }),
    ask: (chat) =>
      refuse
        ? { ok: false, code: 'cannot-answer', choice: { account: 'claude:two', model: 'own' } }
        : { ok: true, chat, turn: sideTurn() },
  })
  const press = async (sel, word) => {
    side.root
      .querySelectorAll(sel)
      .find((x) => x.textContent.includes(word))
      .click()
    await side.wait(300)
  }
  await press('.c-who', '')
  await press('.c-pick', 'claude:two')
  await press('.c-seg-btn', 'High')
  assert.match(side.root.querySelector('.c-who').textContent, /Sonnet · High/)
  now = two({ api: true, model: 'own' })
  await side.send('why?')
  await side.tick()
  assert.match(side.root.querySelector('.c-err').textContent, /Who answers has changed/)
  assert.match(
    side.root.querySelector('.c-err').textContent,
    /model is now Own, it was Sonnet.*Nothing was sent/,
  )
  assert.doesNotMatch(side.root.querySelector('.c-who').textContent, /High|sonnet/)
  await press('.c-who', '')
  assert.deepEqual(
    side.of('models').map((x) => x.account),
    ['claude:main', 'claude:two', 'claude:two'],
  )
  refuse = false
  await side.send('why?')
  assert.deepEqual(side.of('ask')[1], {
    session: 's',
    sessionAccount: 'claude:main',
    question: 'why?',
    remember: false,
    rememberRead: false,
    expect: { account: 'claude:two', service: 'api claude:two', source: 'claude', model: 'own', effort: '' },
  })
})

const LAST_CHAT = {
  id: 'c9',
  title: 'before',
  session: { ...SIDE_SESSION, title: 'Mine' },
  updatedAt: '1',
  questions: 1,
}
const OTHER_SESSION = { ...SIDE_SESSION, sessionId: 'z', title: 'Other' }
/** ADR-0129: the last session has one side chat with an answer, and a draft that was kept. */
const lastSide = (replies, more) =>
  mountSide(
    {
      list: (_, p) => ({ ok: true, drafts: [], chats: p.sessionId === 'z' ? [] : [LAST_CHAT] }),
      show: () => ({
        ok: true,
        chat: { ...LAST_CHAT, turns: [sideTurn({ id: 't9', status: 'done', answer: 'as before' })] },
        draft: { id: 'd9', question: 'half a question' },
      }),
      ...replies,
    },
    { sideTabs: { 'claude:main s': { tabs: ['c9'], on: 'c9' } } },
    more,
  )
const onSide = (side) => ({
  title: side.root.querySelector('.c-subject-title')?.textContent,
  answer: /as before/.test(side.root.textContent),
  offer: side.root.querySelector('.k-fold').classList.contains('open'),
  box: side.input.value,
})
const offerOf = (side) => side.root.querySelector('.c-offer').textContent

test('the last side chat opens on a quick answer that nobody is known in front, and Orca is not asked a second time (ADR-0129)', async () => {
  const side = await lastSide({ front: () => ({ session: null, again: true }) })
  const before = { title: 'Mine', answer: true, offer: false, box: 'half a question' }
  assert.deepEqual(onSide(side), before)
  side.go()
  await side.wait(3_000)
  assert.deepEqual(onSide(side), { ...before, box: '' })
  assert.deepEqual(
    side.of('ask').map((x) => [x.chat, x.question]),
    [['c9', 'half a question']],
  )
  assert.deepEqual([side.of('front'), side.asked().filter((n) => n === 'show')], [[{ soon: true }], ['show']])
  activeCleanup()

  // ADR-0150: an AI is in front and nothing says which session it is: the last one never opens without a word.
  const unsure = { session: null, unsure: true, again: true }
  const told = await lastSide({ front: () => unsure })
  assert.deepEqual(onSide(told), { ...before, offer: true })
  assert.match(offerOf(told), /cannot tell which session is in front.*asking about “Mine”.*Choose session/)
  assert.deepEqual(told.asked().toSorted(), ['accounts', 'front', 'list', 'list', 'show'])
  told.root.querySelector('.c-offer button').click()
  await told.tick()
  const pop = told.root.querySelector('.c-pop')
  assert.equal(pop.getAttribute('aria-label'), 'Choose a session for the side chat')
  pop.querySelector('.c-item').click()
  await told.tick()
  assert.equal(onSide(told).offer, false, 'the user said which one')
  activeCleanup()
  // WHY: the list of the last session fails once: tried again, it still opens with the line.
  let fails = 1
  const lost = await lastSide({
    front: () => unsure,
    list: (_, p) =>
      p.sessionId && fails-- > 0 ? { ok: false, code: 'lost' } : { ok: true, drafts: [], chats: [LAST_CHAT] },
  })
  assert.equal(onSide(lost).answer, false)
  lost.root.querySelector('.c-trouble .btn-primary, .c-empty .btn-primary').click()
  await lost.tick()
  assert.deepEqual([onSide(lost).answer, onSide(lost).offer], [true, true])
  activeCleanup()
  const none = await mountSide({ front: () => unsure })
  assert.match(none.root.textContent, /does not know the session in front yet.*press Refresh sessions/)
  assert.doesNotMatch(none.root.textContent, /No session is running/)
  assert.equal(onSide(none).offer, false, 'said once')
})

test('before Orca says what is in front nothing of the last side chat is shown, saved or sent, and Enter asks nothing (ADR-0129)', async () => {
  const front = deferred()
  const saves = []
  const side = await lastSide({ front: () => front.promise }, { saves })
  const kept = JSON.stringify(saves.at(-1)?.sideTabs)
  const enter = () => {
    for (const fn of side.input.listeners.get('keydown'))
      fn({ key: 'Enter', target: side.input, preventDefault() {}, stopPropagation() {} })
  }
  enter()
  await side.wait(3_000)
  assert.deepEqual(onSide(side), { title: undefined, answer: false, offer: false, box: '' })
  assert.deepEqual(side.asked().toSorted(), ['front', 'list', 'list', 'show'])
  assert.equal(JSON.stringify(saves.at(-1)?.sideTabs), kept)
  front.resolve({ session: OTHER_SESSION })
  await side.wait(3_000)
  assert.deepEqual(onSide(side), { title: 'Other', answer: false, offer: false, box: '' })
  assert.deepEqual([side.of('draft'), side.of('ask')], [[], []])
  await side.send('for the other')
  assert.deepEqual(
    side.of('ask').map((x) => [x.session, x.chat]),
    [['z', undefined]],
  )
})

test('without a last session nothing is read ahead, and without a side chat to open meanwhile Orca is asked the whole question (ADR-0129)', async () => {
  const front = deferred()
  const side = await mountSide({ front: () => front.promise })
  assert.deepEqual([side.asked(), side.of('front')], [['front'], [{}]])
  activeCleanup()
  const kept = { sideTabs: { 'claude:main s': { tabs: [], on: '' } } }
  const bare = await mountSide({ front: () => front.promise }, kept)
  assert.deepEqual([bare.asked().toSorted(), bare.of('front')], [['front', 'list', 'list'], [{}]])
})

const BETA_SESSION = { ...SIDE_SESSION, sessionId: 'b', title: 'Beta' }

test('a list opened for the session before does nothing once another session is on screen: every request names the session in the title (ADR-0150)', async () => {
  const want = { kind: 'tool', tool: 'Bash', title: 'rm notes.txt', input: 'rm notes.txt' }
  for (const [name, waits, stale, sent] of [
    ['its row, then words and a question', false, '.c-item', ['draft cB b', 'ask cB']],
    ['its row, then a yes and Stop', true, '.c-item', ['reply cB tcB qcB', 'stop cB tcB']],
    ['its yes to deleting', false, '.c-danger', []],
  ]) {
    const late = deferred()
    const saves = []
    const chatOf = (id, session) => ({
      id,
      title: id,
      session,
      updatedAt: '1',
      questions: 1,
      keptRev: 1,
      status: waits ? 'answering' : 'done',
    })
    const turnOf = (id) =>
      sideTurn({
        id: `t${id}`,
        ...(waits ? { ask: { ...want, id: `q${id}` } } : { status: 'done', answer: 'whole' }),
      })
    const [c9, cB] = [chatOf('c9', LAST_CHAT.session), chatOf('cB', BETA_SESSION)]
    const side = await mountSide(
      {
        front: (_, p) => (p.soon ? { session: null, again: true } : { session: BETA_SESSION }),
        list: (_, p) => ({ ok: true, drafts: [], chats: [p.sessionId === 'b' ? cB : c9] }),
        show: ({ chat: id }) =>
          id === 'cB' ? late.promise : { ok: true, events: true, chat: { ...c9, turns: [turnOf('c9')] } },
        ask: (_, p) => ({ ok: true, chat: p.chat === 'cB' ? cB : c9, turn: sideTurn({ id: 't2' }) }),
        reply: () => ({ ok: true, taken: true }),
        stop: () => ({ ok: true, stopped: true }),
        remove: () => ({ ok: false, code: 'unreadable' }),
      },
      { sideTabs: { 'claude:main s': { tabs: ['c9'], on: 'c9' } } },
      { saves },
    )
    const click = async (el) => {
      el.click()
      await side.tick()
    }
    // WHY: Orca is asked what is in front when the user comes to the panel; Beta is then offered.
    for (const fn of side.windowListeners.get('focus')) void fn()
    await side.tick()
    await click(side.root.querySelector('.c-offer button'))
    await click(side.root.querySelector('[data-all]'))
    if (stale === '.c-danger') await click(rowOf(side, 'c9').querySelector('.ic-btn'))
    const old = rowOf(side, 'c9').querySelector(stale)
    assert.equal(onSide(side).title, 'Mine', name)
    late.resolve({ ok: true, events: true, chat: { ...cB, turns: [turnOf('cB')] } })
    await side.tick()
    const list = side.root.querySelector('[data-all]')
    assert.deepEqual(
      [list.getAttribute('aria-expanded'), side.root.querySelector('.c-pop').inert],
      ['false', true],
      name,
    )
    await click(old)
    if (waits) {
      await click(side.root.querySelector('.c-want-acts button'))
      side.go()
    } else if (sent.length) {
      side.input.value = 'next'
      for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
      await side.wait(1_000)
      side.go()
    }
    await side.tick()
    assert.deepEqual(
      ['draft', 'ask', 'reply', 'stop', 'remove'].flatMap((n) =>
        side.of(n).map((x) => [n, x.chat, x.session, x.turn, x.ask].filter(Boolean).join(' ')),
      ),
      sent,
      name,
    )
    assert.deepEqual(
      [onSide(side).title, saves.at(-1).sideTabs['claude:main b']],
      ['Beta', { tabs: ['cB'], on: 'cB' }],
      name,
    )
    activeCleanup()
  }
})

test('a side chat read ahead that is behind its list is read once more: a newer question, its Stop and its request are there, and an answer that ended has no Stop (ADR-0129)', async () => {
  const chat = { ...LAST_CHAT, questions: 2, status: 'answering', turn: 't10' }
  const one = sideTurn({ id: 't9', status: 'done', answer: 'as before' })
  const two = sideTurn({ id: 't10', question: 'and then?', askedAt: '2' })
  const want = { id: 'q10', kind: 'tool', tool: 'Bash', title: 'rm notes.txt', input: 'rm notes.txt' }
  let shows = 0
  const side = await lastSide({
    front: () => ({ session: LAST_CHAT.session }),
    list: () => ({ ok: true, drafts: [], chats: [chat] }),
    // WHY: another program asked the second question after the first read, and waits for a yes after the second.
    show: () => ({
      ok: true,
      events: false,
      chat: { ...chat, turns: [[one], [one, two]][shows++] ?? [one, { ...two, ask: want }] },
    }),
  })
  const seen = () => [
    side.root.querySelectorAll('.c-turn').length,
    side.root.querySelector('.c-go').title,
    side.root.querySelectorAll('.c-want-acts').length,
    shows,
  ]
  assert.deepEqual(seen(), [2, 'Stop', 0, 2])
  await side.wait(1_500)
  assert.deepEqual(seen(), [2, 'Stop', 1, 3])
  assert.deepEqual(side.of('ask'), [])
  activeCleanup()
  // WHY: here the answer ended between the read ahead and the lists, and its events went to no panel.
  let reads = 0
  const ended = await lastSide({
    front: () => ({ session: LAST_CHAT.session }),
    list: () => ({ ok: true, drafts: [], chats: [{ ...LAST_CHAT, status: 'done' }] }),
    show: () => ({
      ok: true,
      events: true,
      chat: { ...LAST_CHAT, turns: [reads++ ? one : sideTurn({ id: 't9' })] },
    }),
  })
  assert.deepEqual([ended.root.querySelector('.c-go').title, reads, ended.of('ask')], ['Send', 2, []])
})

test('a session is not called ended before the running ones were read (ADR-0129)', async () => {
  const boot = deferred()
  const side = await lastSide({ front: () => ({ session: null }) }, { boot: boot.promise })
  const word = () => side.root.querySelector('.c-state')?.textContent
  assert.deepEqual([onSide(side).title, word()], ['Mine', ''])
  boot.resolve(makeBaseResponses().bootstrap)
  await side.tick()
  assert.equal(word(), 'Ended')
})

test('Refresh and a tab opened again leave the side chat the user reads where it is, and only an empty one follows (ADR-0150)', async () => {
  const other = { ...SIDE_SESSION, sessionId: 'z', title: 'Other' }
  let front = { ...SIDE_SESSION, title: 'Mine' }
  const side = await mountSide({
    front: () => ({ session: front }),
    ask: (chat) => ({ ok: true, chat, turn: sideTurn({ status: 'done', answer: 'whole' }) }),
    show: (chat) => ({ ok: true, chat: { ...chat, turns: [sideTurn({ status: 'done', answer: 'whole' })] } }),
  })
  const subject = () => side.root.querySelector('.c-subject-title').textContent
  const offered = () => side.root.querySelector('.k-fold').classList.contains('open')
  const refresh = async () => {
    side.root.querySelector('.sb-refresh').click()
    await side.tick()
  }
  await side.send('why?')
  front = other
  await refresh()
  assert.deepEqual([subject(), offered()], ['Mine', true])
  assert.match(side.root.querySelector('.c-a').textContent, /whole/)
  side.root.querySelectorAll('.sb-seg-btn')[0].click()
  await side.tick()
  side.root.querySelectorAll('.sb-seg-btn')[3].click()
  await side.tick()
  assert.equal(subject(), 'Mine')

  side.root
    .querySelectorAll('.ic-btn')
    .find((b) => b.getAttribute('title') === 'New side chat')
    .click()
  await side.tick()
  side.input.value = 'half a question'
  for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
  await refresh()
  assert.equal(subject(), 'Mine')
  side.input.value = ''
  for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
  await refresh()
  assert.equal(subject(), 'Other')
})

test('the settings hold ids only, and what an older copy kept of a question is cleaned when they are read (ADR-0150)', async () => {
  const stored = new Map([['sideby.orcaPanel.lang', 'en']])
  const storage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => void stored.set(k, v) }
  const old = { tabs: ['aa'], on: 'aa', names: ['zebra question'] }
  stored.set('sideby.orcaPanel.prefs.v2', JSON.stringify({ sideTabs: { 'claude:x\nold': old } }))
  const side = await mountSide({}, undefined, { storage })
  const kept = () => JSON.stringify([[...stored], side.prefs()])
  assert.doesNotMatch(kept(), /zebra/)
  assert.deepEqual(side.prefs().sideTabs['claude:x\nold'], { tabs: ['aa'], on: 'aa' })
  const chat = { id: 'c1', title: 'giraffe question', session: SIDE_SESSION, questions: 1 }
  side.answers.ask = () => ({ ok: true, chat, turn: sideTurn({ status: 'done', answer: 'x' }) })
  await side.send('giraffe question')
  assert.match(kept(), /c1/)
  assert.doesNotMatch(kept(), /giraffe/)
})

test('an answer that lost a rewrite is shown as sideby saved it, whatever its length (ADR-0150)', async () => {
  const chat = { id: 'c1', title: 'why?', session: SIDE_SESSION }
  const saved = (answer) => ({
    ok: true,
    events: true,
    chat: { ...chat, turns: [sideTurn({ status: 'done', answer })] },
  })
  for (const [lost, answer, reads] of [
    [true, 'bravo', 1],
    [true, 'bra', 1],
    [false, 'alpha', 0],
  ]) {
    const side = await mountSide({ show: () => saved(answer) })
    await side.send('why?')
    const hear = (n, at, text, end) =>
      side.heard.get('sidechat.progress')({ chat: 'c1', turn: 't1', n, at, text, ...(end ? { end } : {}) })
    hear(1, 0, 'alpha')
    hear(lost ? 3 : 2, answer.length, '', { status: 'done', length: answer.length })
    await side.wait(1_000)
    assert.equal(side.root.querySelector('.c-a').textContent.trim(), answer)
    assert.equal(side.of('show').length, reads)
    assert.equal(side.root.querySelector('.c-go').classList.contains('busy'), false)
    activeCleanup()
  }
})

test('what the user began while the session in front was read stays, and that session is only offered (ADR-0150)', async (t) => {
  const late = deferred()
  let front = { ...SIDE_SESSION, title: 'Mine' }
  let slow = false
  const side = await mountSide({
    front: () => ({ session: front }),
    list: () => (slow ? late.promise : { ok: true, chats: [] }),
  })
  front = { ...SIDE_SESSION, sessionId: 'z', title: 'Other' }
  slow = true
  side.root.querySelector('.sb-refresh').click()
  await side.tick()
  side.input.value = 'half a question'
  for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
  late.resolve({ ok: true, chats: [] })
  await side.tick()
  assert.equal(side.root.querySelector('.c-subject-title').textContent, 'Mine')
  assert.equal(side.input.value, 'half a question')
  assert.equal(side.root.querySelector('.k-fold').classList.contains('open'), true)
  // WHY: the user comes back with an AI in front that is not known, then with a file: the line never names the one before.
  const real = Date.now
  let now = real()
  Date.now = () => now
  t.after(() => (Date.now = real))
  const comes = async (answer) => {
    side.answers.front = () => answer
    now += 2_000
    for (const fn of side.windowListeners.get('focus')) void fn()
    await side.tick()
  }
  await comes({ ok: false, code: 'lost' })
  assert.match(offerOf(side), /now in “Other”/)
  // WHY: two looks, neither answered: the first will not count, so the line stops naming a session.
  const pair = [deferred(), deferred()]
  await comes(pair[0].promise)
  assert.match(offerOf(side), /now in “Other”/)
  await comes(pair[1].promise)
  assert.match(offerOf(side), /cannot tell which session is in front/)
  for (const x of pair) x.resolve({ session: front })
  await side.tick()
  assert.match(offerOf(side), /now in “Other”/)
  await comes({ session: null, unsure: true })
  assert.match(offerOf(side), /cannot tell which session is in front.*asking about “Mine”/)
  side.root.querySelector('.c-offer button').click()
  await side.tick()
  assert.match(side.root.querySelector('.c-pop').textContent, /Open History/, 'never an empty list')
  side.heard.get('sessions.updated')({ ...makeBaseResponses().bootstrap.snapshot, error: 'x' })
  await side.tick()
  assert.match(side.root.querySelector('.c-pop').textContent, /Open History/, 'also once it is drawn again')
  await comes({ session: null })
  assert.equal(side.root.querySelector('.k-fold').classList.contains('open'), false)
  await comes({ session: null, unsure: true })
  assert.equal(
    side.root.querySelector('.k-fold').classList.contains('open'),
    false,
    'none comes up by itself',
  )
  // WHY: the look before this one is slow, and answers with the tab that was in front then.
  const slowLook = deferred()
  await comes(slowLook.promise)
  await comes({ session: null })
  slowLook.resolve({ session: front })
  await side.tick()
  assert.equal(side.root.querySelector('.k-fold').classList.contains('open'), false, 'the later look counts')
})

test('a question answered elsewhere meanwhile is shown, and a removed chat is not brought back by a late list (ADR-0150)', async () => {
  const chat = { id: 'c1', title: 'why?', session: SIDE_SESSION, updatedAt: '1' }
  const [one, two, three] = ['1', '2', '3'].map((n) =>
    sideTurn({ id: `t${n}`, question: `Q${n}`, askedAt: n, status: 'done', answer: `A${n}` }),
  )
  const late = deferred()
  let lists = 0
  let asked = false
  const side = await mountSide({
    list: () =>
      lists++ ? late.promise : { ok: true, chats: [{ ...chat, questions: 1, status: 'done', turn: 't1' }] },
    ask: () => {
      asked = true
      return {
        ok: true,
        chat: { ...chat, questions: 3 },
        turn: { ...three, status: 'answering', answer: '' },
      }
    },
    show: () => ({
      ok: true,
      events: true,
      chat: { ...chat, turns: asked ? [one, two, three] : [one] },
    }),
    remove: () => ({ ok: true }),
  })
  await side.send('Q3')
  await side.wait(500)
  assert.deepEqual(
    side.root.querySelectorAll('.c-turn').map((x) => /Q\d/.exec(x.textContent)[0]),
    ['Q1', 'Q2', 'Q3'],
  )
  side.root.querySelector('[data-all]').click()
  await side.tick()
  side.root.querySelector('.c-kept .c-danger').click()
  await side.tick()
  late.resolve({ ok: true, chats: [{ ...chat, questions: 3, status: 'done', turn: 't3' }] })
  // WHY: the removed row stays while it folds away.
  await side.wait(1)
  assert.equal(side.root.querySelectorAll('.c-kept').length, 0)
  assert.equal(side.root.querySelectorAll('.c-turn').length, 0)
})

test('a model typed while the list could not be read is asked with no effort of the one before (ADR-0150)', async () => {
  const accounts = [{ ...SIDE_ACCOUNTS.accounts[0], effort: 'low' }]
  const side = await mountSide({
    accounts: () => ({ ...SIDE_ACCOUNTS, accounts }),
    models: () => ({ ok: false, code: 'lost' }),
  })
  side.root.querySelector('.c-who').click()
  await side.wait(300)
  const type = side.root.querySelector('.c-type')
  type.value = 'gem-medium'
  for (const fn of type.listeners.get('change')) fn({ target: type })
  await side.send('why?')
  const [{ model, effort }] = side.of('choose')
  const [{ expect }] = side.of('ask')
  assert.deepEqual([model, effort, expect.model, expect.effort], ['gem-medium', '', 'gem-medium', ''])
})

test('a chat removed between the list and its own read leaves a real new question, and no trace in the settings (ADR-0150)', async () => {
  const chat = {
    id: 'c1',
    title: 'why?',
    session: SIDE_SESSION,
    updatedAt: '1',
    questions: 1,
    status: 'done',
  }
  const kept = { sideTabs: { 'claude:main\ns': { tabs: ['c1'], on: 'c1' } } }
  for (const prefs of [undefined, kept]) {
    const side = await mountSide(
      { list: () => ({ ok: true, chats: [chat] }), show: () => ({ ok: false, code: 'no-chat' }) },
      prefs,
    )
    assert.equal(side.root.querySelectorAll('.c-tab').length, 1)
    assert.doesNotMatch(JSON.stringify(side.prefs()?.sideTabs ?? {}), /c1/)
    side.answers.list = () => ({ ok: true, chats: [] })
    side.answers.ask = () => ({ ok: true, chat: { ...chat, id: 'c2' }, turn: sideTurn() })
    await side.send('again?')
    const [{ chat: to, session, sessionAccount }] = side.of('ask')
    assert.deepEqual([to, session, sessionAccount], [undefined, 's', 'claude:main'])
    assert.equal(side.of('show').length, 1)
    activeCleanup()
  }
  const two = ['c1', 'c2'].map((id) => ({ ...chat, id, turn: 't1' }))
  let gone = false
  const side = await mountSide(
    {
      list: () => ({ ok: true, chats: gone ? [two[1]] : two }),
      show: ({ chat: id }) =>
        gone && id === 'c1'
          ? { ok: false, code: 'no-chat' }
          : {
              ok: true,
              events: true,
              chat: { ...chat, id, turns: [sideTurn({ status: 'done', answer: 'x' })] },
            },
    },
    { sideTabs: { 'claude:main\ns': { tabs: ['c1', 'c2'], on: 'c1' } } },
  )
  side.input.value = 'half a question'
  for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
  gone = true
  side.root.querySelector('[data-all]').click()
  await side.tick()
  assert.equal(side.input.value, 'half a question')
  await side.send('half a question')
  assert.equal(side.of('ask')[0].chat, undefined)
})

test('a read asked for before the newest question is followed by another, so no question stays away (ADR-0150)', async () => {
  const chat = { id: 'c1', title: 'why?', session: SIDE_SESSION, updatedAt: '1' }
  const turn = (n, askedAt) =>
    sideTurn({ id: `t${n}`, question: `Q${n}`, askedAt, status: 'done', answer: `A${n}` })
  // WHY: Q3 was asked before Q2, which another program asked and finished while Q3 was being prepared.
  const [one, two, three] = [turn(1, '1'), turn(2, '3'), turn(3, '2')]
  for (const [older, most] of [
    [[one, two], 2],
    [[one], 4],
    [null, 4],
  ]) {
    const late = deferred()
    const ask = deferred()
    let shows = 0
    const show = (turns) => ({ ok: true, events: true, chat: { ...chat, turns } })
    let questions = 1
    const side = await mountSide({
      list: () => ({ ok: true, chats: [{ ...chat, questions, status: 'done', turn: 't1' }] }),
      ask: () => ask.promise,
      show: () => [show([one]), late.promise][shows++] ?? show([one, two, three]),
    })
    await side.send('Q3')
    questions = 2
    side.root.querySelector('[data-all]').click()
    await side.tick()
    assert.equal(shows, 2)
    side.heard.get('sidechat.progress')({
      chat: 'c1',
      turn: 't3',
      n: 1,
      at: 0,
      text: 'A3',
      end: { status: 'done', length: 2 },
    })
    ask.resolve({
      ok: true,
      chat: { ...chat, questions: 3 },
      turn: { ...three, status: 'answering', answer: '' },
    })
    await side.tick()
    late.resolve(older ? show(older) : { ok: false, code: 'unreadable' })
    await side.wait(3_000)
    assert.deepEqual(
      side.root.querySelectorAll('.c-turn').map((x) => /Q\d/.exec(x.textContent)[0]),
      ['Q1', 'Q2', 'Q3'],
    )
    assert.equal(side.root.querySelector('.c-go').classList.contains('busy'), false)
    assert.ok(shows <= most, `${shows}`)
    activeCleanup()
  }
})

test('a session in front that cannot be read, and a retry of it, leave the session and the words typed here (ADR-0150)', async () => {
  const other = { ...SIDE_SESSION, sessionId: 'z', title: 'Other' }
  for (const retry of [false, true]) {
    let front = { ...SIDE_SESSION, title: 'Mine' }
    let list = () => ({ ok: true, chats: [] })
    const side = await mountSide({ front: () => ({ session: front }), list: () => list() })
    const type = () => {
      side.input.value = 'half a question'
      for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
    }
    front = other
    if (retry) list = () => ({ ok: false, code: 'lost' })
    const late = deferred()
    if (!retry) list = () => late.promise
    side.root.querySelector('.sb-refresh').click()
    await side.tick()
    if (retry) {
      list = () => late.promise
      side.root.querySelector('.c-err-acts button').click()
      await side.tick()
    }
    type()
    late.resolve(retry ? { ok: true, chats: [] } : { ok: false, code: 'lost' })
    await side.tick()
    assert.equal(side.root.querySelector('.c-subject-title').textContent, 'Mine')
    assert.equal(side.input.value, 'half a question')
    assert.equal(side.root.querySelector('.c-foot')?.hidden ?? false, false)
    assert.equal(side.root.querySelector('.k-fold').classList.contains('open'), true)
    activeCleanup()
  }
})

test('the New session menu lists each AI, starts the account clicked in this workspace, and says why a start failed (ADR-0153)', async () => {
  const base = makeBaseResponses()
  const calls = []
  const account = (ref, leftPercent, more = {}) => ({ ref, label: ref, state: 'ok', leftPercent, ...more })
  const families = [
    {
      family: 'claude',
      title: 'Claude Code',
      opens: 'terminal',
      auto: { ref: 'claude:work', label: 'claude:work', why: 'most-room' },
      accounts: [
        account('claude:work', 80, { running: 2 }),
        account('claude:main', 0, { state: 'full' }),
        { ref: 'claude:old', label: 'claude:old', state: 'signed-out', command: 'sideby login claude:old' },
        { ref: 'claude:api', label: 'claude:api', state: 'api' },
      ],
    },
  ]
  let answer = { ok: false, detail: 'Orca has no workspace open.' }
  const { root, heard, clock } = await mountPanel(async (method, params) => {
    if (method in base) return base[method]
    if (method === 'start.choices') return { families }
    if (method.startsWith('start.')) {
      calls.push([method, params])
      return method === 'start.open' ? answer : { ok: true }
    }
    return { ok: true }
  })
  const pop = root.querySelector('.popover')
  const row = (ref) => pop.querySelector(`.agy-row[data-agy-val="${ref}"]`)
  assert.match(root.querySelector('.agy-pill').textContent, /claude:work/)
  root.querySelector('.agy-pill').click()
  assert.equal(pop.querySelectorAll('.start-tab').length, 2, 'Claude Code and Antigravity')
  assert.match(row('claude').textContent, /Auto → claude:work.*most quota per session/)
  assert.equal(row('claude:api'), null, 'folded away')

  row('claude:main').click()
  await flushMicrotasks()
  assert.deepEqual(calls, [], 'a used-up account does not start')

  row('claude:work').click()
  row('claude').click()
  await flushMicrotasks()
  assert.deepEqual(calls, [['start.open', { target: 'claude:work' }]], 'one start at a time')
  assert.match(pop.querySelector('[role="alert"]').textContent, /no workspace open/)
  assert.equal(pop.hidden, false, 'the menu stays, to show why')
  // WHY: the reason folds in and out, so the rows under it never jump; a frame after it is drawn it has its height.
  const fold = () => pop.querySelector('.agy-err-banner')?.parentNode.parentNode.className
  const frame = () => {
    const drawn = fold()
    clock.advance(0)
    return [drawn, fold()]
  }
  const came = frame()
  const move = (workspacePath, workspaceId = workspacePath && `wt::${workspacePath}`) =>
    heard.get('sessions.updated')({ ...base.bootstrap.snapshot, workspacePath, workspaceId })
  move(null)
  const kept = frame()
  move('/work/demo')
  assert.deepEqual(
    [came, kept, frame(), pop.querySelectorAll('[role="alert"]').length],
    [['sb-fold', 'sb-fold open'], ['sb-fold open', 'sb-fold open'], ['sb-fold open', 'sb-fold'], 0],
    'it was said of a start before this workspace came to the front',
  )

  // WHY: Orca said at the click that no workspace is in front, which the panel's own copy learns a moment later.
  answer = {
    ok: false,
    reason: 'no-workspace',
    none: true,
    detail: 'Open a workspace in Orca first, then try again.',
  }
  row('claude').click()
  await flushMicrotasks()
  const said = [...pop.querySelectorAll('[role="alert"]')].map((x) => [x.className, x.textContent])
  assert.deepEqual(
    said,
    [['agy-hint told', 'Open a workspace first to start a session']],
    'one line, at once',
  )
  assert.equal(row('claude').querySelector('.agy-plus-btn').disabled, true)
  row('claude:work').click()
  await flushMicrotasks()
  assert.equal(calls.length, 2, 'nothing starts until a workspace is in front')
  const plus = () => [...pop.querySelectorAll('.agy-plus-btn')].map((b) => b.disabled)
  const hint = () => [pop.querySelector('.agy-hint').className, pop.querySelector('.agy-hint').textContent]
  pop.querySelector('[data-start-tab="agy"]').click()
  const shut = plus()
  for (const b of pop.querySelectorAll('.agy-plus-btn')) b.click()
  await flushMicrotasks()
  assert.deepEqual(
    [calls.length, shut.length > 1 && shut.every(Boolean), ...hint()],
    [2, true, 'agy-hint told', 'Open a workspace first to start a session'],
    'nor for Antigravity, whose accounts sideby did not rank here',
  )
  move('/work/demo', 'folder:demo')
  assert.equal(
    hint()[0],
    'agy-hint',
    'another workspace on this folder is in front, and the open menu shows it',
  )
  pop.querySelector('[data-start-tab="claude"]').click()
  const reopen = () => {
    root.querySelector('.agy-pill').click()
    root.querySelector('.agy-pill').click()
  }
  reopen()
  assert.equal(pop.querySelector('.agy-hint').className, 'agy-hint', 'opened again, it asks Orca again')

  // WHY: an answer says something of the workspace and the menu it was asked for, and nothing of what came after,
  // also when the same workspace is in front again by then.
  const none = answer
  const askThen = async (meanwhile) => {
    const slow = deferred()
    answer = slow.promise
    move('/work/demo')
    reopen()
    row('claude').click()
    await flushMicrotasks()
    meanwhile()
    slow.resolve(none)
    await flushMicrotasks()
  }
  const late = []
  for (const meanwhile of [
    () => move('/work/other'),
    reopen,
    () => [null, '/work/demo'].map((path) => move(path)),
    () => ['/work/other', '/work/demo'].map((path) => move(path)),
    () => move('/work/demo', 'folder:demo'),
  ]) {
    await askThen(meanwhile)
    late.push([hint()[0], row('claude').querySelector('.agy-plus-btn').disabled])
  }
  assert.deepEqual(
    late,
    late.map(() => ['agy-hint', false]),
  )

  // WHY: the panel's own copy lost the workspace before Orca's answer came; no start control is left on by that.
  await askThen(() => move(null))
  const sent = calls.length
  pop.querySelector('[data-start-tab="agy"]').click()
  const off = plus()
  for (const b of pop.querySelectorAll('.agy-plus-btn')) b.click()
  await flushMicrotasks()
  assert.deepEqual(
    [calls.length - sent, off.length > 1 && off.every(Boolean), hint()[1]],
    [0, true, 'Open a workspace first to start a session'],
  )
  pop.querySelector('[data-start-tab="claude"]').click()
  move('/work/demo')

  answer = { ok: true, accountLabel: 'claude:work' }
  row('claude').click()
  await flushMicrotasks()
  assert.deepEqual(calls.at(-1), ['start.open', { target: 'claude' }])
  assert.match(root.querySelector('.sb-toast').textContent, /claude:work/)

  root.querySelector('.agy-pill').click()
  row('claude:old').querySelector('.start-act').click()
  await flushMicrotasks()
  assert.deepEqual(calls.at(-1), ['start.signIn', { account: 'claude:old' }])
})

test('the New session menu keeps the chosen account through a refresh, starts once across AIs, and leaves Enter to a focused button (ADR-0153)', async () => {
  const base = makeBaseResponses()
  const calls = []
  const account = (ref) => ({ ref, label: ref, state: 'ok', leftPercent: 60 })
  const menu = (...refs) => ({
    families: [
      {
        family: 'claude',
        title: 'Claude Code',
        opens: 'terminal',
        auto: { ref: refs[0], label: refs[0], why: 'most-room' },
        accounts: refs.map(account),
      },
    ],
  })
  const slow = deferred()
  let asks = 0
  const { root, docListeners, clock } = await mountPanel(async (method, params) => {
    if (method in base) return base[method]
    if (method === 'start.choices') {
      const got = menu('claude:work', 'claude:main')
      if (++asks > 1) got.families[0].accounts[0].leftPercent = 1
      if (asks === 1) return { ...got, checking: ['claude'] }
      const chat = structuredClone(base.bootstrap.snapshot.orcaChat)
      chat.options[0].remainingPercent = 0
      return { ...got, orcaChat: chat }
    }
    if (method === 'start.refresh') return menu('claude:main', 'claude:work')
    calls.push([method, params])
    return method === 'start.open' ? slow.promise : { ok: true }
  })
  const pop = root.querySelector('.popover')
  const row = (ref) => pop.querySelector(`.agy-row[data-agy-val="${ref}"]`)
  const key = (k, on = null) => {
    globalThis.document.activeElement = on
    for (const fn of docListeners.get('keydown')) fn({ key: k, preventDefault() {} })
  }
  root.querySelector('.agy-pill').click()
  assert.match(row('claude:work').textContent, /60%/)
  clock.advance(2_100)
  await flushMicrotasks()
  clock.advance(60_000)
  await flushMicrotasks()
  assert.match(
    row('claude:work').textContent,
    /1%/,
    'numbers still being checked show as they come (ADR-0164)',
  )
  assert.equal(asks, 2, 'and nothing is read again after that')
  key('ArrowDown')
  assert.equal(row('claude:work').classList.contains('kb-focus'), true)
  pop.querySelector('.agy-foot-btn').click()
  await flushMicrotasks()
  assert.equal(
    row('claude:work').classList.contains('kb-focus'),
    true,
    'the same account after the order changed',
  )

  key('Enter', pop.querySelector('.agy-foot-btn'))
  assert.equal(calls.filter(([m]) => m === 'start.open').length, 0)
  key('Enter', { tagName: 'INPUT' })
  assert.equal(calls.filter(([m]) => m === 'start.open').length, 0, 'Enter in the search field is a search')

  key('Enter', pop.querySelector('.agy-kb-box'))
  pop.querySelector('[data-start-tab="agy"]').click()
  assert.match(row('agy:one').textContent, /0%/, 'Antigravity shows the same answer (ADR-0164)')
  assert.doesNotMatch(row('agy:one').textContent, /90%/)
  for (const b of pop.querySelectorAll('.agy-plus-btn')) b.click()
  await flushMicrotasks()
  assert.deepEqual(
    calls.filter(([m]) => /open|launch/i.test(m)),
    [['start.open', { target: 'claude:work' }]],
  )
  slow.resolve({ ok: true, accountLabel: 'claude:work' })
  await flushMicrotasks()
})

test('Antigravity Auto names and starts the same account as the other AIs do, only in an open workspace, and a lost row takes no Enter (ADR-0153)', async () => {
  const base = makeBaseResponses()
  const calls = []
  let left = 60
  const menu = () => ({
    families: [
      {
        family: 'agy',
        title: 'Antigravity CLI',
        opens: 'chat',
        auto: { ref: 'agy:main', label: 'agy:main', why: 'most-room' },
        accounts: [{ ref: 'agy:main', label: 'agy:main', state: 'ok', leftPercent: 70 }],
      },
      {
        family: 'codex',
        title: 'Codex',
        opens: 'terminal',
        auto: { ref: 'codex:main', label: 'codex:main', why: 'most-room' },
        accounts: [
          { ref: 'codex:work', label: 'codex:work', state: left ? 'ok' : 'full', leftPercent: left },
          { ref: 'codex:main', label: 'codex:main', state: 'ok', leftPercent: 80 },
        ],
      },
    ],
  })
  const { root, heard, docListeners } = await mountPanel(async (method, params) => {
    if (method in base) return base[method]
    if (method === 'start.choices' || method === 'start.refresh') return menu()
    if (method === 'start.open') calls.push([method, params])
    return { ok: false, detail: 'no' }
  })
  const key = (k) => {
    for (const fn of docListeners.get('keydown')) fn({ key: k, preventDefault() {} })
  }
  const pop = root.querySelector('.popover')
  root.querySelector('.agy-pill').click()
  pop.querySelector('[data-start-tab="agy"]').click()
  const auto = () => pop.querySelector('.agy-row[data-agy-val="auto"]')
  assert.match(auto().textContent, /agy:main.*most quota per session/)
  auto().querySelector('.agy-plus-btn').click()
  await flushMicrotasks()
  assert.deepEqual(calls, [['start.open', { target: 'agy' }]])

  pop.querySelector('[data-start-tab="codex"]').click()
  key('ArrowDown')
  left = 0
  pop.querySelector('.agy-foot-btn').click()
  await flushMicrotasks()
  key('Enter')
  await flushMicrotasks()
  assert.equal(calls.length, 1)

  heard.get('sessions.updated')({ ...base.bootstrap.snapshot, workspacePath: null })
  pop.querySelector('[data-start-tab="agy"]').click()
  assert.equal(auto().querySelector('.agy-plus-btn').disabled, true)
})

test('an Antigravity Chat takes the old call only from a sideby that has no New session menu, never while its accounts are unread (ADR-0153)', async () => {
  const base = makeBaseResponses()
  const calls = []
  let choices = { error: 'The account list could not be read.' }
  let old
  const { root } = await mountPanel(async (method, params) => {
    if (method in base) return base[method]
    if (method === 'start.choices') return choices
    if (method === 'start.open' || method === 'orca.launchChat') calls.push(method)
    if (method === 'orca.launchChat') old = params
    return { ok: false, detail: 'no' }
  })
  const pop = root.querySelector('.popover')
  const plus = () => [...pop.querySelectorAll('.agy-plus-btn')].find((b) => !b.disabled)
  root.querySelector('.agy-pill').click()
  const auto = pop.querySelector('.agy-row[data-agy-val="auto"] .agy-plus-btn')
  assert.equal(auto.disabled, true, 'Auto waits for a ranking it can name')
  plus().click()
  await flushMicrotasks()
  assert.deepEqual(calls, ['start.open'])

  choices = { unsupported: true }
  pop.querySelector('.start-note button').click()
  await flushMicrotasks()
  plus().click()
  await flushMicrotasks()
  assert.deepEqual(calls, ['start.open', 'orca.launchChat'])
  assert.deepEqual(
    Object.keys(old).sort(),
    ['account', 'here'],
    'the folder the panel shows is never sent as one',
  )
  assert.equal(old.here, true)
})

test('a file pasted or dropped in Find is not added to the draft, and Enter there asks nothing (ADR-0161)', async () => {
  const side = await mountSide({ ask: () => ({ ok: false, code: 'busy' }) })
  const field = side.root.querySelector('.f-find-input')
  side.input.value = 'a draft that is not ready'
  for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
  const focused = []
  side.input.focus = () => focused.push('question')
  globalThis.document.activeElement = field
  const files = [Object.assign(new Blob(['abc']), { name: 'notes.txt' })]
  const ev = (more) => ({ target: field, preventDefault() {}, stopPropagation() {}, ...more })
  for (const fn of side.docListeners.get('paste'))
    fn(ev({ clipboardData: { files, getData: () => 'notes.txt' } }))
  const view = side.root.querySelector('.sb-side')
  for (const type of ['dragover', 'drop'])
    for (const fn of view.listeners.get(type)) fn(ev({ dataTransfer: { files, types: ['Files'] } }))
  for (const fn of field.listeners.get('keydown')) fn(ev({ key: 'Enter' }))
  await side.tick()
  assert.deepEqual([side.of('attach'), side.of('ask'), focused], [[], [], []])
})

test('the close key closes the side chat in front as its × does, and takes no key it has no use for', async () => {
  const side = await mountSide()
  const mac = /mac/i.test(globalThis.navigator?.platform ?? '')
  const press = (more) => {
    let taken = false
    const stop = () => (taken = true)
    const ev = { key: 'W', shiftKey: true, metaKey: mac, ctrlKey: !mac, target: side.input, ...more }
    for (const fn of side.docListeners.get('keydown'))
      fn({ ...ev, preventDefault: stop, stopPropagation() {} })
    return taken
  }
  const tabs = () => side.root.querySelectorAll('.c-tab-go').map((x) => x.textContent)
  // WHY: the one side chat that was not asked yet shows no ×, so there is nothing to close.
  assert.deepEqual([press(), tabs()], [false, ['New side chat']])
  await side.send('why?')
  assert.match(
    side.root.querySelector('.c-tab.on .c-tab-x').getAttribute('title'),
    /^Close.*\((⇧⌘W|Ctrl\+Shift\+W)\)$/,
  )
  const others = [{ isComposing: true }, { shiftKey: false }, { altKey: true }, { target: side.root }]
  assert.deepEqual([others.map(press), tabs()], [[false, false, false, false], ['why?']])
  assert.deepEqual([press({ repeat: true }), tabs()], [true, ['why?']])
  assert.deepEqual([press(), tabs(), press()], [true, ['New side chat'], false])
})

// ADR-0171: every state of a question kept above the box at every event. What a cell must be is judged by the spec (§3.64
// item 25): asks from the card, asks from the box, the card, where the words are. An ask from the card is there only where
// its user pressed Send: `early`, `send`, and all of `going`. `kept`: sideby has them as the kept question, so a page that
// starts again shows them; `theirs`: it has another page's instead; `theirBox`: another page's words in the box it keeps,
// which no cell loses; `stale`: that box still has words of this page that its box has not. `saving`: Enter was pressed,
// and sideby's answer comes after the event. `ready`: the answer has ended. `going`: Send was pressed, not answered yet.
const QUEUE_STATES = ['none', 'saving', 'waits', 'ready', 'going']
const QUEUE_WANT = Object.fromEntries(
  `
  done         0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 going card+kept
  failed       0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 going card+kept
  stopped      0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 going card+kept
  stop         0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 none asked
  permission   0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 going card+kept
  reload       0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 ready card+kept
  peer         0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 none asked
  elsewhere    0 0 none box                 | 0 0 waits card+kept          | 0 0 waits card+kept          | 0 0 waits card+kept          | 1 0 going card+kept
  tab          0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 going card+kept
  session      0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 going card+kept
  away         0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 going card+kept
  hidden       0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 going card+kept
  closed       0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 going card+kept
  early        0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 none asked               | 1 0 going card+kept
  enter        0 0 waits card+kept          | 0 0 waits card+kept          | 0 0 waits card+kept+box      | 0 1 waits card+kept+asked    | 1 0 going card+kept+box
  repeat       0 0 none box                 | 0 0 waits card+kept          | 0 0 waits card+kept+box      | 0 0 ready card+kept+box      | 1 0 going card+kept+box
  send         0 0 none box                 | 0 0 waits card+kept          | 0 0 waits card+kept          | 1 0 none asked               | 1 0 going card+kept
  edit         0 0 none box                 | 0 0 waits card+kept          | 0 0 none box                 | 0 0 none box                 | 1 0 going card+kept
  editOver     0 0 none box                 | 0 0 waits card+kept+box      | 0 0 waits card+kept+box      | 0 0 ready card+kept+box      | 1 0 going card+kept+box
  remove       0 0 none box                 | 0 0 waits card+kept          | 0 0 none nowhere             | 0 0 none nowhere             | 1 0 going card+kept
  unkept       0 0 none box                 | 0 0 none box                 | 0 0 waits card+kept+box      | 0 1 waits card+kept+asked    | 1 0 ready card+kept+box
  editUnkept   0 0 none box                 | 0 0 waits card+kept          | 0 0 waits card+kept          | 0 0 ready card+kept          | 1 0 ready card+kept
  editTheirs   0 0 none box+theirBox        | 0 0 waits card+kept+theirBox | 0 0 none kept+box+theirBox   | 0 0 none kept+box+theirBox   | 1 0 going card+kept+theirBox
  theirsAgain  0 0 waits card+kept+theirBox | 0 0 waits card+kept+theirBox | 0 0 waits card+kept+theirBox | 0 1 none asked+theirBox      | 1 0 going card+kept+theirBox
  theirsFailed 0 0 none box+theirBox        | 0 0 waits card+kept+theirBox | 0 0 none kept+box+theirBox   | 0 0 none kept+box+theirBox   | 1 0 going card+kept+theirBox
  theirsAfter  0 0 waits card+kept+theirBox | 0 0 waits card+kept+theirBox | 0 0 waits card+kept+theirBox | 0 0 ready card+kept+theirBox | 1 0 going card+kept+theirBox
  theirsUnsaved 0 0 waits card+kept+theirBox | 0 0 waits card+kept+theirBox | 0 0 waits card+kept+theirBox | 0 0 ready card+kept+theirBox | 1 0 going card+kept+theirBox
  editSoon     0 0 none nowhere             | 0 0 waits card+kept          | 0 0 none box                 | 0 0 none box                 | 1 0 going card+kept
  retyped      0 0 none box                 | 0 0 waits card+kept+box      | 0 0 waits card+kept+box      | 0 0 ready card+kept+box      | 1 0 going card+kept+box
  full         0 0 waits box+theirs         | 0 0 waits box+theirs         | 0 0 waits card+kept+box      | 0 1 waits card+kept+asked    | 1 0 going card+kept+box
  usurped      0 0 none box+theirs          | 0 0 waits card+theirs        | 0 0 none theirs              | 0 0 none theirs              | 1 0 going card+theirs
  usurpedEdit  0 0 none box+theirs          | 0 0 waits card+theirs        | 0 0 none box+theirs          | 0 0 none box+theirs          | 1 0 going card+theirs
  same         0 0 none box+asked           | 0 0 waits card+kept+asked    | 0 0 waits card+kept+asked    | 0 0 waits card+kept+asked    | 1 0 going card+kept+asked
  twin         0 0 none box                 | 0 0 ready card+kept+box      | 0 0 ready card+kept+box      | 0 0 ready card+kept+box      | 1 0 going card+kept+box
  tooMany      0 1 none asked               | 0 1 waits card+kept+asked    | 0 1 waits card+kept+asked    | 0 1 waits card+kept+asked    | 1 1 waits card+kept+asked
  lost         0 0 none box                 | 0 0 ready card+kept          | 0 0 ready card+kept          | 0 0 ready card+kept          | 1 0 none asked
  peerSent     0 0 none box                 | 0 0 none asked               | 0 0 none asked               | 0 0 none asked               | 1 0 none asked
`
    .trim()
    .split('\n')
    .map((row) => {
      const [, name, cells] = /^(\S+)\s+(.*)$/.exec(row.trim())
      return [name, cells.split('|').map((x) => x.trim())]
    }),
)
const QUEUE_THEIRS = { question: 'theirs', queued: 'f'.repeat(16), savedAt: '2026-01-01T00:00:00.000Z' }
/** WHY: one page with a side chat whose answer is being written, and a sideby that takes a waiting question as ADR-0171 says. */
async function queueAt(state, world = null) {
  const w = world ?? {
    turns: [sideTurn({ askedAt: new Date(Date.now() - 5_000).toISOString() })],
    disk: new Map(),
    // WHY: what sideby answers to the question from the card is held back by this: the state `going`.
    reply: null,
    // WHY: and what it answers to keeping the question by this: the state `saving`.
    hold: null,
    asks: [],
    // WHY: how often the user pressed Send on the card, the one thing that lets its question go.
    sends: 0,
    fails: {},
  }
  const chat = () => ({
    id: 'c1',
    title: 'why?',
    session: SIDE_SESSION,
    status: w.turns.at(-1).status,
    questions: w.turns.length,
    updatedAt: '1',
  })
  const taken = (p) => {
    const last = w.turns.at(-1)
    const kept = w.disk.get('next')
    if (w.fails.any) return { ok: false, code: w.fails.any }
    if (p.queued && w.fails.ask) return { ok: false, code: w.fails.ask }
    if (p.queued && w.turns.some((x) => x.queued === p.queued)) return { ok: false, code: 'asked-already' }
    if (last.status === 'answering') return { ok: false, code: 'busy' }
    const id = `t${w.turns.length + 1}`
    const from = p.queued ? { queued: p.queued } : {}
    const turn = sideTurn({ id, question: p.question, askedAt: new Date().toISOString(), ...from })
    w.turns.push(turn)
    if (p.queued && kept?.queued === p.queued) w.disk.delete('next')
    if (!p.queued && p.draft) w.disk.delete('box')
    return w.fails.lost && p.queued
      ? { ok: false, code: 'lost' }
      : { ok: true, chat: chat(), turn: { ...turn } }
  }
  const words = (d) => JSON.stringify([d?.question, d?.quotes, d?.files, d?.skills])
  const keeps = ({ replaces, ...d }) => {
    assert.match(d.queued, /^[0-9a-f]{16}$/)
    const now = w.disk.get('next')
    if (w.fails.next) return { ok: false, code: w.fails.next }
    if (!d.question) {
      if (now?.queued === d.queued) w.disk.delete('next')
      return { ok: true, id: 'c1', kept: false }
    }
    if (now && now.queued !== d.queued && now.queued !== replaces) return { ok: false, code: 'queue-full' }
    w.disk.set('next', { ...d, savedAt: new Date().toISOString() })
    if (words(w.disk.get('box')) === words(d)) w.disk.delete('box')
    return { ok: true, id: 'c1', kept: true }
  }
  const side = await mountSide(
    {
      list: () => w.slow ?? { ok: true, drafts: [], can: { next: true }, chats: world ? [chat()] : [] },
      accounts: () => SIDE_ACCOUNTS,
      show() {
        return {
          ok: true,
          events: true,
          chat: { ...chat(), turns: w.turns.map((x) => ({ ...x })) },
          ...(w.disk.has('box') ? { draft: w.disk.get('box') } : {}),
          ...(w.disk.has('next') ? { next: w.disk.get('next') } : {}),
        }
      },
      draft(_, { session: _s, sessionAccount: _a, next, ...d }) {
        if (next) {
          const box = w.disk.get('box')
          const got = keeps(d)
          if (!w.hold || !d.question) return got
          // WHY: a refusal took nothing: the box sideby keeps is as it was.
          return w.hold.then((other) => {
            if (other && box) w.disk.set('box', box)
            return other ?? got
          })
        }
        if (w.fails.box) return { ok: false, code: w.fails.box }
        const { yields, ...boxed } = d
        const there = w.disk.get('box')
        if (yields && there && words(there) !== words(boxed)) return { ok: true, id: 'c1', kept: false }
        if (d.question) w.disk.set('box', { ...boxed, savedAt: new Date().toISOString() })
        else w.disk.delete('box')
        return { ok: true, id: 'c1', kept: Boolean(d.question) }
      },
      ask(_, p) {
        w.asks.push(p)
        // WHY: what sideby has and what the page holds are two things: the page learns of an end only by being told.
        if (w.asks.length === 1) return { ok: true, chat: chat(), turn: { ...w.turns[0] } }
        return w.reply ? w.reply.then(() => taken(p)) : taken(p)
      },
      stop() {
        const last = w.turns.at(-1)
        if (last.status === 'answering') last.stopAsked = true
        return { ok: true, stopped: true }
      },
      reply: () => ({ ok: true, taken: true }),
    },
    world?.kept,
  )
  const $ = (sel) => side.root.querySelector(sel)
  let n = 0
  const q = {
    side,
    w,
    $,
    type(text) {
      side.input.value = text
      for (const fn of side.input.listeners.get('input')) fn({ target: side.input })
    },
    async enter(more = {}) {
      const ev = { key: 'Enter', preventDefault() {}, stopPropagation() {}, ...more }
      for (const fn of side.input.listeners.get('keydown')) fn(ev)
      await side.tick()
    },
    /** WHY: Enter as a user who has nothing in the box left to send would press it. */
    async more() {
      if (side.input.value === '') q.type('more')
      await q.enter()
      await side.wait(100)
    },
    hear: (ev) => side.heard.get('sidechat.progress')({ chat: 'c1', turn: 't1', n: ++n, ...ev }),
    /** WHY: the answer that is being written ends, in what sideby has and then as its event. */
    async end(status = 'done') {
      Object.assign(w.turns[0], { status, answer: 'ok' })
      q.hear({ at: 0, text: 'ok', end: { status, length: 2, totalMs: 900 } })
      await side.wait(600)
    },
    async press(sel) {
      if (sel === '.f-queue-send' && $(sel)) w.sends++
      $(sel)?.click()
      await side.tick()
    },
    /** WHY: sideby's answer to keeping the question arrives: as it was when asked, or as `other` says. */
    async settle(other) {
      const give = w.letGo
      Object.assign(w, { hold: null, letGo: null })
      give?.(other)
      if (give) await side.wait(300)
    },
    read() {
      const mine = w.asks.slice(1)
      const card = $('.f-queue-card')
      const line = card?.querySelector('.f-queue-line').textContent ?? ''
      const ready = card?.getAttribute('data-ready') === 'true'
      const shows = !card ? 'none' : /Sending/.test(line) ? 'going' : ready ? 'ready' : 'waits'
      const ours = /and then\?|more/
      const next = w.disk.get('next')
      const words = [
        card && ours.test(card.querySelector('.f-queue-q').textContent) && 'card',
        next && ours.test(next.question) && 'kept',
        ours.test(side.input.value) && 'box',
        w.turns.some((x) => ours.test(x.question)) && 'asked',
        next?.question === 'theirs' && 'theirs',
        w.disk.get('box')?.question === 'beta' && 'theirBox',
        ours.test(w.disk.get('box')?.question) && w.disk.get('box').question !== side.input.value && 'stale',
      ].filter(Boolean)
      const waited = mine.filter((p) => p.queued)
      // WHY: ADR-0171: the end of an answer, a stop, a reload or another page never sends it; a press does, once.
      assert.ok(waited.length <= w.sends, `${waited.length} asked for ${w.sends} presses`)
      assert.equal(new Set(waited.map((p) => p.queued)).size, waited.length, 'one id is asked once')
      return `${waited.length} ${mine.length - waited.length} ${shows} ${words.join('+') || 'nowhere'}`
    },
  }
  if (world) return q
  await side.send('why?')
  q.type('and then?')
  await side.wait(700)
  if (state === 'none') return q
  if (state === 'saving') w.hold = new Promise((give) => (w.letGo = give))
  await q.enter()
  if (state === 'saving' || state === 'waits') return q
  await q.end('done')
  if (state === 'going') {
    w.reply = new Promise((take) => (w.take = take))
    await q.press('.f-queue-send')
  }
  return q
}
const queueAgain = async (q) => {
  q.$('.sb-refresh').click()
  await q.side.wait(300)
}
const queueFront = async (q, session) => {
  q.side.answers.front = () => ({ session })
  await queueAgain(q)
  // WHY: an offer that folded away is still in the page, where nobody can press it.
  if (q.$('.k-fold').classList.contains('open')) await q.press('.c-offer .btn')
  await q.side.wait(300)
}
/** WHY: ADR-0165: a page that goes keeps its boxes as they are first; the next one is given back to be read. */
const queueReload = async (q) => {
  for (const fn of q.side.windowListeners.get('pagehide')) fn({})
  await q.side.tick()
  const next = await queueAt('', { ...q.w, kept: q.side.prefs() })
  await next.side.wait(300)
  return next
}
/** WHY: the page hears that something happened to its side chat elsewhere, and reads it again. */
const queueRead = async (q) => {
  q.side.heard.get('sidechat.lost')({ chats: ['c1'] })
  await q.side.wait(300)
}
/** WHY: each event, done to a page in any state; one that makes another page gives that one back to be read. */
const QUEUE_EVENTS = {
  done: (q) => q.end('done'),
  failed: (q) => q.end('failed'),
  stopped: (q) => q.end('stopped'),
  async stop(q) {
    q.side.go()
    await q.side.tick()
    q.w.take?.()
    await q.side.wait(100)
    await q.end('done')
  },
  async permission(q) {
    q.hear({ type: 'ask', ask: { id: 'a1', kind: 'tool', tool: 'Bash', title: 'rm x', input: 'rm x' } })
    await q.side.wait(100)
    q.side.root.querySelectorAll('.c-want-acts button').at(-1)?.click()
    await q.side.tick()
    q.hear({ type: 'ask', ask: null })
    await q.end('done')
  },
  async reload(q) {
    const next = await queueReload(q)
    await next.end('done')
    // WHY: a page that started again cannot place the end it hears, and reads the side chat a moment later.
    await next.side.wait(1_000)
    return next
  },
  async peer(q) {
    q.w.turns[0].status = 'done'
    q.w.turns.push(sideTurn({ id: 't2', question: 'theirs', status: 'done', answer: 'x', askedAt: '2' }))
    q.w.take?.()
    await q.end('done')
  },
  async elsewhere(q) {
    Object.assign(q.w.turns[0], { status: 'done', answer: 'ok' })
    q.w.turns.push(sideTurn({ id: 't2', question: 'theirs', askedAt: '2' }))
    await queueRead(q)
  },
  async tab(q) {
    const fresh = q.side.root
      .querySelectorAll('.ic-btn')
      .find((b) => b.getAttribute('title') === 'New side chat')
    fresh.click()
    await q.side.tick()
    await q.end('done')
    q.side.root.querySelector('.c-tab-go').click()
    await q.side.tick()
  },
  async session(q) {
    await queueFront(q, { ...SIDE_SESSION, sessionId: 'z', title: 'Other' })
    await q.end('done')
    await queueFront(q, { ...SIDE_SESSION, title: 'Mine' })
  },
  async away(q) {
    q.side.root.querySelectorAll('.sb-seg-btn')[0].click()
    await q.side.tick()
    await q.end('done')
    q.side.root.querySelectorAll('.sb-seg-btn')[3].click()
    await q.side.tick()
  },
  async hidden(q) {
    const doc = globalThis.document
    doc.visibilityState = 'hidden'
    try {
      for (const fn of q.side.docListeners.get('visibilitychange') ?? []) fn({})
      await q.end('done')
    } finally {
      doc.visibilityState = 'visible'
    }
  },
  async closed(q) {
    await q.press('.c-tab.on .c-tab-x')
    await q.end('done')
    await q.press('[data-all]')
    await q.press('.c-kept .c-item')
    await q.side.wait(300)
  },
  // WHY: Send is pressed too early, then Stop, and the answer ends whole all the same.
  async early(q) {
    const off = q.$('.f-queue-send')?.getAttribute('aria-disabled') === 'true'
    await q.press('.f-queue-send')
    // WHY: the card says already when it can be sent; said once more beside it, that would stand there after the end.
    if (off) assert.ok(!q.$('.f-queue-note'), 'nothing is added for a press that came too early')
    q.side.go()
    await q.end('done')
  },
  enter: (q) => q.more(),
  async repeat(q) {
    if (q.side.input.value === '') q.type('more')
    await q.enter({ repeat: true })
  },
  send: (q) => q.press('.f-queue-send'),
  async edit(q) {
    await q.press('.f-queue-edit')
    await q.side.wait(300)
  },
  async editOver(q) {
    q.type('more')
    await q.press('.f-queue-edit')
    await q.side.wait(700)
  },
  remove: (q) => q.press('.f-queue-drop'),
  async unkept(q) {
    q.w.fails.next = 'busy'
    if (q.w.letGo) {
      q.w.disk.delete('next')
      await q.settle({ ok: false, code: 'busy' })
    } else await q.more()
    await q.side.wait(700)
    return queueReload(q)
  },
  async editUnkept(q) {
    // WHY: the box that the question left empty is kept as empty first, so that nothing of the words is the box's.
    await q.side.wait(700)
    q.w.fails.box = 'busy'
    await q.press('.f-queue-edit')
    await q.side.wait(1_200)
    return queueReload(q)
  },
  async editTheirs(q) {
    q.w.disk.set('box', { question: 'beta', savedAt: new Date().toISOString() })
    await q.press('.f-queue-edit')
    await q.side.wait(1_200)
    for (const fn of q.side.windowListeners.get('blur')) fn()
    await q.side.wait(1_200)
  },
  // WHY: ADR-0171: another page's words are in the box sideby keeps. Edit, and then the same words above the box again.
  async theirsAgain(q) {
    await QUEUE_EVENTS.editTheirs(q)
    await q.enter()
    await q.side.wait(1_200)
  },
  // WHY: the save after Edit fails, and this page's user leaves without a change.
  async theirsFailed(q) {
    q.w.disk.set('box', { question: 'beta', savedAt: new Date().toISOString() })
    q.w.fails.box = 'busy'
    await q.press('.f-queue-edit')
    await q.side.tick()
    q.w.fails.box = ''
    for (const fn of q.side.windowListeners.get('blur')) fn()
    await q.side.wait(1_200)
  },
  // WHY: another page saves its words right after this page's box went above it, or went back from there.
  async theirsAfter(q) {
    if (q.w.letGo) await q.settle()
    else if (!q.$('.f-queue-card')) await q.enter()
    q.w.disk.set('box', { question: 'beta', savedAt: new Date().toISOString() })
    await q.side.wait(1_200)
  },
  // WHY: as `theirsAfter`, and the save of this page's box right before failed: what sideby has there is not its own.
  async theirsUnsaved(q) {
    if (q.w.letGo || q.$('.f-queue-card')) return QUEUE_EVENTS.theirsAfter(q)
    q.w.disk.delete('box')
    q.type('and then? more')
    q.w.fails.box = 'busy'
    await q.enter()
    q.w.fails.box = ''
    await QUEUE_EVENTS.theirsAfter(q)
  },
  // WHY: the box is emptied and Edit pressed before the emptied box was saved.
  async editSoon(q) {
    q.type('more')
    await q.side.wait(700)
    q.type('')
    await q.press('.f-queue-edit')
    await q.side.wait(1_200)
  },
  async retyped(q) {
    q.type('')
    q.type('and then?')
    await q.side.tick()
  },
  async full(q) {
    if (q.w.letGo || !q.w.disk.has('next')) q.w.disk.set('next', QUEUE_THEIRS)
    await q.settle({ ok: false, code: 'queue-full' })
    await q.more()
    await q.side.wait(300)
  },
  async usurped(q) {
    q.w.disk.set('next', QUEUE_THEIRS)
    await q.press('.f-queue-drop')
  },
  async usurpedEdit(q) {
    q.w.disk.set('next', QUEUE_THEIRS)
    await q.press('.f-queue-edit')
    await q.side.wait(300)
  },
  async same(q) {
    Object.assign(q.w.turns[0], { status: 'done', answer: 'ok' })
    const askedAt = new Date(Date.now() - 3_000).toISOString()
    q.w.turns.push(sideTurn({ id: 't2', question: 'and then?', askedAt }))
    await queueRead(q)
  },
  async twin(q) {
    q.type('and then?')
    await q.side.wait(700)
    await q.end('done')
  },
  async tooMany(q) {
    q.w.fails.ask = 'too-many'
    q.w.slow = new Promise((give) => (q.w.fast = give))
    q.w.take?.()
    await q.end('done')
    await q.more()
    q.w.fast({ ok: true, drafts: [], can: { next: true }, chats: [] })
    await q.side.wait(100)
  },
  async lost(q) {
    q.w.fails.lost = true
    q.w.take?.()
    await q.end('done')
    await q.side.wait(300)
  },
  async peerSent(q) {
    const kept = q.w.disk.get('next')
    Object.assign(q.w.turns[0], { status: 'done', answer: 'ok' })
    if (kept) {
      const asked = { id: 't2', question: kept.question, queued: kept.queued, status: 'done', answer: 'x' }
      q.w.turns.push(sideTurn({ ...asked, askedAt: new Date().toISOString() }))
      q.w.disk.delete('next')
    }
    q.w.take?.()
    await queueRead(q)
  },
}

test('a question kept above the box goes once, and only when its user presses Send: every state at every event (ADR-0171)', async () => {
  const names = Object.keys(QUEUE_EVENTS)
  assert.deepEqual(
    Object.keys(QUEUE_WANT).sort(),
    [...names].sort(),
    'every event has a row, and every row an event',
  )
  const wrong = []
  for (const event of names)
    for (const [i, state] of QUEUE_STATES.entries()) {
      const want = QUEUE_WANT[event][i]
      assert.ok(want, `${event} while ${state} has no cell`)
      const q = await queueAt(state)
      const after = (await QUEUE_EVENTS[event](q)) ?? q
      await after.settle()
      const got = after.read()
      if (got !== want) wrong.push(`${event} while ${state}: ${got}, not ${want}`)
    }
  assert.deepEqual(wrong, [], `${names.length} events by ${QUEUE_STATES.length} states`)

  // WHY: a file of the kept question stands in the box too: Edit over another page's words, and then given once more
  // while its user types on. Taken out of the box it stays with sideby until the card goes.
  const first = await queueAt('waits')
  const files = [{ id: 'f1', name: 'a.txt' }]
  first.w.disk.set('next', { ...first.w.disk.get('next'), files })
  const q = await queueReload(first)
  const drops = () => q.side.of('attach').flatMap((x) => (x.drop ? [x.id] : []))
  q.w.disk.set('box', { question: 'beta', savedAt: new Date().toISOString() })
  q.type('')
  await q.press('.f-queue-edit')
  await q.side.wait(1_200)
  const out = () => q.press('.c-file-x')
  await out()
  assert.deepEqual([q.w.disk.get('next').files, drops()], [files, []], 'sideby still keeps the card')

  /** WHY: the same file on the card and in the box: given to be kept, and typed on before sideby answered. */
  const both = async () => {
    const from = await queueAt('waits')
    from.w.disk.set('next', { ...from.w.disk.get('next'), files })
    const p = await queueReload(from)
    p.type('')
    await p.press('.f-queue-edit')
    await p.side.wait(1_200)
    p.w.hold = new Promise((give) => (p.w.letGo = give))
    await p.enter()
    p.type('and then? more')
    await p.settle()
    assert.equal(p.$('.f-queue-mark').textContent, 'a.txt')
    return p
  }
  const gone = (p) => p.side.of('attach').filter((x) => x.drop).length
  const again = async (p) => {
    p.w.fails.any = ''
    p.side.root
      .querySelectorAll('.c-err button')
      .find((x) => /again/i.test(x.textContent))
      .click()
    await p.side.wait(300)
    return p.w.asks.at(-1).files
  }
  const kept = await both()
  await kept.press('.c-file-x')
  assert.equal(gone(kept), 0, 'the card has its file')
  await kept.press('.f-queue-drop')
  assert.equal(gone(kept), 1, 'and it goes with the card')

  // WHY: refused and asked again, a question goes with the files it shows, whatever became of the other one.
  const card = await both()
  await card.press('.c-file-x')
  await card.end('done')
  card.w.fails.any = 'too-many'
  await card.press('.f-queue-send')
  await card.side.wait(300)
  assert.deepEqual([card.$('.f-queue-mark').textContent, await again(card)], ['a.txt', files])

  const box = await both()
  await box.end('done')
  box.w.fails.any = 'too-many'
  box.$('.f-queue-drop').click()
  for (const fn of box.side.input.listeners.get('keydown'))
    fn({ key: 'Enter', preventDefault() {}, stopPropagation() {} })
  box.type('gamma')
  await box.side.wait(300)
  assert.deepEqual([await again(box), gone(box)], [files, 0])
})

test('Running says which session is in front in Orca, also from a folded group, and a click finds its row (ADR-0172)', async () => {
  const base = makeBaseResponses()
  const row = (id, more) => ({
    sessionId: id,
    seenRef: `r${id}`,
    account: 'claude:work',
    family: 'claude',
    title: `Task ${id}`,
    status: 'idle',
    openKind: 'tab',
    project: '/work/app',
    projectName: 'app',
    ...more,
  })
  base.bootstrap.snapshot.sessions = [
    row('a'),
    row('b'),
    row('c', { bot: true, place: 'ranger', status: 'sleeping' }),
    row('d', { bot: true, place: 'scout' }),
  ]
  const at = (id) => ({ row: { sessionId: id, ref: `r${id}` }, kind: 'chat', ai: true, workspace: '' })
  let front = at('a')
  let asked = 0
  const { root, clock } = await mountPanel(async (method) => {
    if (method !== 'sessions.front') return base[method] ?? { ok: true }
    asked++
    if (!front) throw new Error('lost')
    return front
  })
  assert.equal(asked, 0, 'History asks nothing')
  const settle = () => flushMicrotasks(20)
  const goes = async (to) => {
    front = to
    clock.advance(1_100)
    await settle()
  }
  const marked = () =>
    root.querySelectorAll('.s-row.is-front').map((n) => n.querySelector('.s-title').textContent)
  const bar = () => root.querySelector('.now-bar')
  const heads = () => root.querySelectorAll('.grp-here').map((n) => n.querySelector('.grp-title').textContent)
  root.querySelectorAll('.sb-seg-btn')[1].click()
  await settle()
  assert.deepEqual([marked(), heads()], [['Task a'], ['app']])
  assert.match(bar().textContent, /^CurrentTask a/)
  await goes(at('c'))
  assert.deepEqual([marked(), heads()], [['Task c'], ['Orca bots']], 'a bot asleep is in sight')
  assert.match(bar().textContent, /Task cranger$/)
  root
    .querySelectorAll('button')
    .find((n) => n.title === 'Collapse all')
    .click()
  await settle()
  assert.deepEqual(marked(), [])
  assert.match(bar().textContent, /Task c/, 'the line stays while the row is folded away')
  bar().click()
  await settle()
  assert.deepEqual(marked(), ['Task c'])
  await goes({ row: null, kind: 'terminal', ai: false, workspace: 'app', cutOff: false })
  assert.deepEqual([marked(), bar().disabled], [[], true])
  assert.match(bar().textContent, /No AI in this tab/)
  await goes(at('a'))
  await goes(null)
  assert.match(bar().textContent, /Task a/, 'one lost answer changes nothing')
  await goes(null)
  await goes(null)
  assert.match(bar().textContent, /Orca does not say/)
  root.querySelectorAll('.sb-seg-btn')[0].click()
  const before = asked
  clock.advance(5_000)
  assert.equal(asked, before, 'nor once Running is left')
})

test('a slow answer still says who is in front, one question at a time, and moves no sleeping row (ADR-0172)', async () => {
  const base = makeBaseResponses()
  const row = (id, more) => ({
    sessionId: id,
    seenRef: `r${id}`,
    account: 'agy:main',
    family: 'agy',
    title: `Task ${id}`,
    status: 'sleeping',
    openKind: 'tab',
    bot: true,
    place: id,
    ...more,
  })
  base.bootstrap.snapshot.sessions = [row('a', { status: 'idle' }), row('b'), row('c')]
  const waiting = []
  const jump = deferred()
  const { root, clock, heard } = await mountPanel(async (method) => {
    if (method === 'sessions.open') return jump.promise
    if (method !== 'sessions.front') return base[method] ?? { ok: true }
    const asked = deferred()
    waiting.push(asked)
    return asked.promise
  })
  const settle = () => flushMicrotasks(20)
  const answer = async (id) => {
    waiting.shift().resolve({ row: { sessionId: id, ref: `r${id}` }, kind: 'chat', ai: true })
    await settle()
  }
  const titles = () => root.querySelectorAll('.s-row').map((n) => n.querySelector('.s-title').textContent)
  const bar = () => root.querySelector('.now-bar').textContent
  root.querySelectorAll('.sb-seg-btn')[1].click()
  await settle()
  clock.advance(4_500)
  assert.equal(waiting.length, 1, 'no second question before the first is answered')
  await answer('a')
  assert.match(bar(), /Task a/)
  root.querySelector('.grp-asleep').click()
  await settle()
  assert.deepEqual(titles(), ['Task a', 'Task b', 'Task c'])
  waiting.length || clock.advance(1_100)
  await answer('c')
  assert.match(bar(), /Task c/)
  assert.deepEqual(titles(), ['Task a', 'Task b', 'Task c'], 'it was in sight, so it keeps its place')
  clock.advance(1_100)
  root
    .querySelectorAll('.s-row')
    .find((n) => n.textContent.includes('Task a'))
    .querySelector('.act-jump')
    .click()
  await settle()
  await answer('b')
  assert.match(bar(), /Task c/, 'an answer from before the jump is not taken')
  jump.resolve({ ok: true, kind: 'tab' })
  await settle()
  await answer('a')
  assert.match(bar(), /Task a/)
  heard.get('sessions.updated')({ ...base.bootstrap.snapshot, sessions: [], missing: true })
  clock.advance(5_000)
  assert.equal(waiting.length, 0, 'the setup page asks nothing')
})
