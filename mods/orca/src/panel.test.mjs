import { afterEach, assert, test } from 'orca/testing'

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
  click() {
    if (this.disabled) return
    const ev = {
      target: this,
      currentTarget: this,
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
    const id = clock.setTimeout(fn, ms)
    intervals.push(id)
    return id
  }
  globalThis.clearInterval = (id) => clock.clearTimeout(id)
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
    for (const id of intervals) clock.clearTimeout(id)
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

async function mountSkills({ chat = true, family = 'claude', names = ['draft', 'plan', 'ship'], host } = {}) {
  const base = makeBaseResponses()
  const both = (name) => ({ claude: `/${name}`, codex: `$${name}` })
  const chatKey = chat ? 'c1' : ''
  const list = {
    ok: true,
    ranked: true,
    place: '/work/app',
    family,
    chat,
    chatKey,
    skills: names.map((name) => ({ name, calls: both(name), hint: name, used: false })),
    flow: [],
    recent: [],
  }
  const uses = []
  const view = {
    uses,
    front: { family, chat, chatKey, taken: [] },
    answer: (name) => ({ say: 'chat', family, chatKey, taken: [name] }),
  }
  const { root, clock, heard, windowListeners } = await mountPanel(
    async (method, params) => {
      if (method === 'skills.list') return list
      if (method === 'skills.front') return view.front
      if (!['skills.use', 'skills.copy', 'skills.recopy', 'skills.clear'].includes(method))
        return base[method] ?? { ok: true }
      uses.push({ method, ...params })
      if (method === 'skills.clear') return { ok: true, taken: [], apart: false }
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
    ...view,
    root,
    heard,
    set: (more) => Object.assign(view, more),
    settle,
    clock,
    rows: () => root.querySelectorAll('.k-go'),
    foot: () => root.querySelector('.k-foot'),
    text: () => root.querySelector('.k-foot').textContent,
    badge: (i) => root.querySelectorAll('.k-nth')[i],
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

test('the line at the bottom of a Chat keeps picked skills across blur, supports Copy and Clear, and omits Tab (ADR-0162, ADR-0168)', async () => {
  const at = await mountSkills()
  const open = () => at.foot().className.includes('open')
  assert.ok(open())
  assert.match(at.text(), /Click to copy.*click again to remove/)
  assert.doesNotMatch(at.text(), /Tab/)
  await at.search('zzzz')
  assert.ok(!open(), 'nothing to click, so nothing about clicking')
  await at.search('')
  await at.tap(0)
  assert.match(at.text(), /1 skill picked — paste in the Chat\..*paste at the very start/)
  await at.search('zzzz')
  assert.ok(open(), 'what was picked is still there to paste')
  await at.search('')
  at.set({ answer: () => ({ say: 'not-copied', family: 'claude', taken: ['draft'] }) })
  await at.tap(1)
  assert.match(at.text(), /1 skill picked/)
  at.leave()
  assert.equal(at.badge(0).textContent, '1', 'blur keeps the picked set')
  assert.match(at.text(), /1 skill picked/)

  at.set({ answer: () => ({ say: 'chat', family: 'claude', taken: ['draft'] }) })
  at.root.querySelector('.k-recopy').click()
  await at.settle()
  assert.equal(at.root.querySelector('.k-recopy').textContent, 'Copied')
  assert.equal(at.uses.at(-1)?.method, 'skills.recopy')

  at.set({ answer: () => ({ say: 'not-copied', family: 'claude', taken: ['draft'] }) })
  at.root.querySelector('.k-recopy').click()
  await at.settle()
  assert.equal(at.root.querySelector('.k-recopy').textContent, 'Try again')
  assert.match(at.text(), /Couldn't copy\. Click again\./)
  assert.equal(at.root.querySelector('.k-live').textContent, "Couldn't copy. Click again.")
  assert.equal(at.badge(0).textContent, '1')

  const fresh = await mountSkills()
  await fresh.tap(0)
  fresh.root.querySelector('.k-recopy').click()
  await fresh.settle()
  assert.equal(fresh.root.querySelector('.k-live').textContent, 'Copied')
  fresh.set({ answer: () => ({ say: 'not-copied', family: 'claude', taken: ['draft'] }) })
  fresh.root.querySelector('.k-recopy').click()
  await fresh.settle()
  assert.equal(
    fresh.root.querySelector('.k-live').textContent,
    "Couldn't copy. Click again.",
    'failed recopy announces failure even while prior row Copied timer is still active',
  )
  const heldRecopy1 = deferred()
  const heldShip1 = deferred()
  fresh.set({
    answer: (_name, method) => (method === 'skills.recopy' ? heldRecopy1.promise : heldShip1.promise),
  })
  fresh.root.querySelector('.k-recopy').click()
  void fresh.tap(2)
  heldRecopy1.resolve({ say: 'chat', family: 'claude', taken: ['draft'] })
  await fresh.settle()
  heldShip1.resolve({ say: 'not-copied', family: 'claude', taken: ['draft'] })
  await fresh.settle()
  assert.equal(
    fresh.root.querySelector('.k-live').textContent,
    "Couldn't copy. Click again.",
    'pending recopy success does not override newer row failure',
  )
  const heldRecopy2 = deferred()
  const heldShip2 = deferred()
  fresh.set({
    answer: (_name, method) => (method === 'skills.recopy' ? heldRecopy2.promise : heldShip2.promise),
  })
  fresh.root.querySelector('.k-recopy').click()
  void fresh.tap(1)
  heldRecopy2.resolve({ say: 'not-copied', family: 'claude', taken: ['draft'] })
  await fresh.settle()
  heldShip2.resolve({ say: 'chat', family: 'claude', taken: ['draft', 'plan'] })
  await fresh.settle()
  assert.equal(fresh.root.querySelector('.k-live').textContent, 'Copied')
  assert.equal(fresh.root.querySelector('.k-recopy').textContent, 'Copy')

  await at.search('ship')
  const usesBeforeEsc = at.uses.length
  await at.pressKey('Escape', at.root.querySelector('.sb-skills input'), { isComposing: true, keyCode: 229 })
  assert.equal(at.root.querySelector('.sb-skills input').value, 'ship', 'IME Escape leaves query intact')
  assert.equal(at.uses.length, usesBeforeEsc)
  await at.pressKey('Escape', at.rows()[0])
  assert.equal(at.root.querySelector('.sb-skills input').value, '')
  assert.equal(at.uses.length, usesBeforeEsc, 'Escape with an active query does not clear picks')
  await at.pressKey('Escape', at.root.querySelector('.k-recopy'))
  assert.equal(at.uses.at(-1)?.method, 'skills.clear')
  assert.equal(at.badge(0).getAttribute('aria-hidden'), 'true')

  at.set({ answer: (name) => ({ say: 'chat', family: 'codex', apart: true, taken: [name] }) })
  await at.tap(2)
  assert.match(at.text(), /1 skill picked.*Click a picked row to remove it/)

  at.root.querySelector('.k-over').click()
  await at.settle()
  assert.equal(at.uses.at(-1)?.method, 'skills.clear')
  assert.equal(at.badge(2).getAttribute('aria-hidden'), 'true')

  const slowRecopy = deferred()
  at.set({ answer: () => ({ say: 'chat', family: 'claude', taken: ['draft', 'ship'] }) })
  await at.tap(0)
  assert.match(at.text(), /2 skills picked/)
  at.set({ answer: () => slowRecopy.promise })
  at.root.querySelector('.k-recopy').click()
  await at.settle()
  at.heard.get('skills.taken')({ taken: [], apart: false })
  await at.settle()
  assert.equal(at.badge(0).getAttribute('aria-hidden'), 'true', 'cleared when the Chat starts its turn')
  slowRecopy.resolve({ say: 'chat', family: 'claude', taken: ['draft', 'ship'] })
  await at.settle()
  assert.equal(at.badge(0).getAttribute('aria-hidden'), 'true', 'stale reply after turn start is discarded')

  const nobody = await mountSkills({ family: '' })
  assert.doesNotMatch(nobody.text(), /combine/, 'no set where the AI is unknown')
})

test('chat.insertInput inserts directly, guards cold-start ordering, and falls back to copy on refusal (ADR-0168)', async () => {
  const inserted = []
  let impl = async (params) => {
    inserted.push(params.skill)
    return { inserted: 'skill' }
  }
  const host = {
    has: (method) => method === 'chat.insertInput',
    call: (method, params) => {
      assert.equal(method, 'chat.insertInput')
      return impl(params)
    },
  }
  const at = await mountSkills({ host })
  assert.equal(
    at.foot().className.includes('open'),
    false,
    'no copy banner when chat.insertInput is available',
  )
  await at.tap(0)
  at.leave()
  await at.tap(0)
  assert.deepEqual(inserted, ['draft'], '500 ms double-click guard holds across blur for direct insertion')
  assert.equal(at.uses.at(-1)?.inserted, true, 'worker mirrors single call to clipboard in the background')
  assert.equal(at.uses.at(-1)?.originFamily, 'claude')
  at.front.chatKey = 'c2'
  at.clock.advance(2100)
  await at.settle()
  await at.tap(0)
  assert.deepEqual(
    inserted,
    ['draft', 'draft'],
    'distinct Chat polled within 500 ms is not blocked by double-click guard',
  )
  assert.equal(
    at.badge(0).getAttribute('aria-hidden'),
    'true',
    'no multi-select badge when inserted directly',
  )

  const cold = deferred()
  impl = (params) => {
    inserted.push(params.skill)
    return cold.promise
  }
  await at.tap(1)
  await at.tap(2)
  assert.deepEqual(
    inserted,
    ['draft', 'draft', 'plan'],
    'second click does not race ahead of cold first pick',
  )
  assert.match(at.says(2), /Inserting the previous skill/)
  at.set({ answer: (_name, method) => (method === 'skills.copy' ? { say: 'copied' } : { say: null }) })
  await at.other(2)
  assert.equal(at.uses.at(-1)?.method, 'skills.copy')
  cold.resolve({ inserted: 'skill' })
  await at.settle()
  assert.equal(
    at.uses.at(-1)?.mirror,
    false,
    'older pending insertion does not overwrite a newer explicit copy',
  )
  assert.match(at.says(2), /Copied \$ship/)

  const lateRefuse = deferred()
  impl = () => lateRefuse.promise
  await at.tap(2)
  await at.other(1)
  const usesBeforeLateRefuse = at.uses.length
  lateRefuse.reject(Object.assign(new Error('gone'), { code: 'unavailable' }))
  await at.settle()
  assert.equal(
    at.uses.length,
    usesBeforeLateRefuse,
    'late rejected insertion does not overwrite newer explicit copy via fallback',
  )

  at.set({ answer: (name) => ({ say: 'chat', family: 'claude', chatKey: 'c2', taken: [name] }) })
  impl = async () => {
    throw Object.assign(new Error('split'), { code: 'unavailable' })
  }
  await at.tap(2)
  assert.equal(at.uses.at(-1)?.method, 'skills.use')
  assert.equal(at.uses.at(-1)?.copyOnly, true, 'rejected insertion uses copy-only fallback bound to origin')
  assert.equal(at.uses.at(-1)?.originChat, 'c2')
  assert.equal(at.uses.at(-1)?.originFamily, 'claude')
  assert.equal(
    at.foot().className.includes('open'),
    true,
    'fallback set exposes Copy and Clear actions even while direct insertion stays armed',
  )
  assert.ok(at.root.querySelector('.k-recopy'))

  let nowMs = Date.now()
  const origNow = Date.now
  Date.now = () => nowMs
  try {
    nowMs += 600
    impl = async (params) => {
      inserted.push(params.skill)
      return { inserted: 'skill' }
    }
    await at.tap(0)
    assert.deepEqual(inserted, ['draft', 'draft', 'plan', 'draft'], 'later clicks still use direct insertion')
    assert.equal(at.foot().className.includes('open'), false, 'direct insertion clears fallback footer')

    nowMs += 600
    impl = async () => {
      throw Object.assign(new Error('proposed'), { code: 'not_permitted' })
    }
    await at.tap(0)
    assert.equal(at.foot().className.includes('open'), true, 'not_permitted switches panel to copy mode')
  } finally {
    Date.now = origNow
  }
})

test('one row twice within 500 ms is one click; after leaving or 500 ms it counts, and selected text ignores clicks (ADR-0162, ADR-0168)', async () => {
  const term = await mountSkills({ chat: false })
  term.set({ answer: () => ({ say: null, family: 'claude', taken: [] }) })
  await term.tap(0)
  term.leave()
  await term.tap(0)
  const sent = (at) => at.uses.map((u) => u.again === true)
  assert.deepEqual(sent(term), [false, true], 'the worker knows whether that was one double click')
  let go
  term.set({
    answer: () =>
      new Promise((done) => {
        go = () => done({ say: null, family: 'claude', taken: [] })
      }),
  })
  await term.tap(1)
  term.leave()
  await term.tap(1)
  go()
  await term.settle()
  await term.tap(1)
  assert.deepEqual(sent(term), [false, true, false, true], 'also while it is typed')

  const chat = await mountSkills()
  const now = Date.now()
  const origDateNow = Date.now
  Date.now = () => now
  try {
    await chat.tap(0)
    await chat.tap(0)
    assert.equal(chat.uses.length, 1)
    chat.leave()
    await chat.tap(0)
    await chat.tap(0)
    assert.deepEqual(
      sent(chat),
      [false, true],
      'sends one again:true probe with same stay so worker deduplicates same-Chat focus bounce while allowing tab switches',
    )
    assert.equal(chat.uses[1].stay, chat.uses[0].stay, 'blur keeps the same stay')

    const origSel = globalThis.window.getSelection
    globalThis.window.getSelection = () => ({ isCollapsed: false, toString: () => 'picked hint' })
    await chat.tap(2)
    assert.equal(chat.uses.length, 2, 'selecting description text does not trigger a row click')
    globalThis.window.getSelection = origSel

    chat.set({ answer: () => ({ say: 'not-copied', family: 'claude', taken: ['draft'] }) })
    await chat.tap(1)
    await chat.tap(1)
    assert.equal(chat.uses.length, 4, 'told to click again, the next click counts')
  } finally {
    Date.now = origDateNow
  }
})

test('an answer that comes after blur, or not at all, still leaves true words and numbers (ADR-0162, ADR-0168)', async () => {
  const at = await mountSkills()
  let go
  const later = (got) =>
    at.set({
      answer: () =>
        new Promise((done) => {
          go = async () => {
            done({ say: 'chat', family: 'claude', ...got })
            await at.settle()
          }
        }),
    })
  later({ taken: ['draft'] })
  await at.tap(0)
  assert.deepEqual(
    [at.says(0), at.badge(0).textContent],
    ['draft', ''],
    'nothing is said before it is copied',
  )
  at.leave()
  await go()
  assert.match(at.text(), /1 skill picked/, 'the copy stays picked across blur')
  assert.equal(at.says(0), 'Copied')

  at.set({ answer: () => ({ say: 'copied', taken: [] }) })
  await at.other(1)
  assert.equal(at.badge(0).getAttribute('aria-hidden'), 'true', 'another form alone ends the set')

  const lost = await mountSkills()
  lost.set({ answer: (name) => ({ say: 'chat', family: 'claude', taken: [name] }) })
  await lost.tap(0)
  lost.set({
    answer: () => null,
    front: { family: 'claude', chat: true, taken: ['draft', 'plan'] },
  })
  await lost.tap(1)
  lost.clock.advance(2500)
  await lost.settle()
  assert.match(lost.text(), /2 skills picked/)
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

test('what the user began while the session in front was read stays, and that session is only offered (ADR-0150)', async () => {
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

test('a click after leaving counts also while the copy before it is still going (ADR-0162)', async () => {
  const at = await mountSkills()
  const free = []
  const slow = (more) => () => new Promise((done) => free.push(() => done(more)))
  const chat = { say: 'chat', family: 'claude', tab: true }
  await at.tap(0)
  at.set({ answer: slow({ ...chat, taken: ['draft', 'ship'] }) })
  await at.tap(2)
  await at.tap(2)
  assert.equal(at.uses.length, 2, 'who stayed clicked once')
  at.leave()
  at.set({ answer: slow({ ...chat, taken: ['ship'] }) })
  await at.tap(2)
  await at.tap(2)
  at.set({ answer: slow({ ...chat, taken: ['ship', 'plan'] }) })
  await at.tap(1)
  assert.deepEqual(
    at.uses.map((u) => [u.name, u.again === true]),
    [
      ['draft', false],
      ['ship', false],
      ['ship', true],
      ['plan', false],
    ],
    'sent at once, with a word that it may be a double click',
  )
  assert.equal(at.uses[2].stay, at.uses[3].stay)
  assert.equal(at.uses[2].stay, at.uses[1].stay, 'blur keeps the set in the same stay')
  for (const go of free) go()
  await at.settle()
  assert.match(at.text(), /2 skills/)

  const form = await mountSkills()
  form.set({ answer: slow({ say: 'copied', family: 'claude', taken: [] }) })
  await form.other(0)
  form.leave()
  await form.other(0)
  assert.deepEqual([form.uses.length, form.uses[1]?.again], [2, true], 'the other form too')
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

// ADR-0170: every state of a waiting question at every event. What a cell must be is written here from the spec
// (§3.64 item 25), not read from the code: [asks with `after`, asks without, the card, where the words are]. `kept`:
// sideby has them as the question that waits, so a page that starts again shows them; `theirs`: it has another page's
// instead. `saving`: Enter was pressed, and sideby has not answered yet that it keeps the question; its answer comes
// after the event.
const QUEUE_STATES = ['none', 'saving', 'waits', 'going', 'held']
const QUEUE_WANT = {
  done: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [1, 0, 'none', 'asked'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  failed: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held failed', 'card+kept'],
    [0, 0, 'held failed', 'card+kept'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  stopped: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held stopped', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: Stop is pressed, and the answer ends whole all the same: the press counts, not what the stop could still do.
  stop: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held stopped', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
    [1, 0, 'none', 'asked'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: ADR-0163: the answer asks for a yes, the user says no, and it ends whole: a no is not a stop.
  permission: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [1, 0, 'none', 'asked'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: the page starts again, then the answer ends whole: a page that was not given the question only shows it.
  reload: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held reload', 'card+kept+box'],
    [0, 0, 'held reload', 'card+kept'],
    [1, 0, 'held reload', 'card+kept'],
    [0, 0, 'held reload', 'card+kept'],
  ],
  // WHY: another page with the same side chat asked first, so sideby refuses this one.
  peer: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [1, 0, 'held refused', 'card+kept'],
    [1, 0, 'held refused', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: another question, asked elsewhere, is the newest one when this page reads the side chat again.
  elsewhere: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held moved', 'card+kept'],
    [0, 0, 'held moved', 'card+kept'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: another side chat, another session or another view is in front, or the page is hidden, when the answer ends: it goes, and the front stays.
  tab: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [1, 0, 'none', 'asked'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  session: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [1, 0, 'none', 'asked'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  away: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [1, 0, 'none', 'asked'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  hidden: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [1, 0, 'none', 'asked'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: its own tab was closed: nothing is asked for a side chat the user put away.
  closed: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [0, 0, 'held closed', 'card+kept'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: ADR-0163: another service would answer by now, or the answer would have no tools, which it had.
  service: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held who', 'card+kept'],
    [0, 0, 'held who', 'card+kept'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  tools: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held who', 'card+kept'],
    [0, 0, 'held who', 'card+kept'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: another Account of the same service, with the same tools, stands under the box by then: it goes to no other
  // Account than the one it was given under.
  account: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held who', 'card+kept'],
    [0, 0, 'held who', 'card+kept'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: ADR-0163: the session got a wider mode since: it goes, and sideby holds it to the mode it read itself.
  mode: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [1, 0, 'none', 'asked'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: 31 minutes passed when the answer ends whole.
  late: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [0, 0, 'held late', 'card+kept'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: Enter with words in the box: one question waits, and a second one is never asked in its place.
  enter: [
    [0, 0, 'waits', 'card+kept'],
    [0, 0, 'waits', 'card+kept'],
    [0, 0, 'waits', 'card+kept+box'],
    [1, 0, 'going', 'card+kept+box'],
    [0, 1, 'held stopped', 'card+kept+asked'],
  ],
  // WHY: ADR-0150: Enter held down, the key repeats: nobody pressed it for this.
  repeat: [
    [0, 0, 'none', 'box'],
    [0, 0, 'waits', 'card+kept'],
    [0, 0, 'waits', 'card+kept+box'],
    [1, 0, 'going', 'card+kept+box'],
    [0, 0, 'held stopped', 'card+kept+box'],
  ],
  send: [
    [0, 0, 'none', 'box'],
    [0, 0, 'waits', 'card+kept'],
    [0, 0, 'waits', 'card+kept'],
    [1, 0, 'going', 'card+kept'],
    [0, 1, 'none', 'asked'],
  ],
  // WHY: Edit puts the words back, and what sideby kept of them goes once it said that it keeps the box; never over other words.
  edit: [
    [0, 0, 'none', 'box'],
    [0, 0, 'waits', 'card+kept'],
    [0, 0, 'none', 'box'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'none', 'box'],
  ],
  editOver: [
    [0, 0, 'none', 'box'],
    [0, 0, 'waits', 'card+kept+box'],
    [0, 0, 'waits', 'card+kept+box'],
    [1, 0, 'going', 'card+kept+box'],
    [0, 0, 'held stopped', 'card+kept+box'],
  ],
  remove: [
    [0, 0, 'none', 'box'],
    [0, 0, 'waits', 'card+kept'],
    [0, 0, 'none', 'nowhere'],
    [1, 0, 'going', 'card+kept'],
    [0, 0, 'none', 'nowhere'],
  ],
  // WHY: sideby cannot keep the question, and the page starts again before the answer ends: the words are still the box's.
  unkept: [
    [0, 0, 'none', 'box'],
    [0, 0, 'none', 'box'],
    [0, 0, 'held reload', 'card+kept+box'],
    [1, 0, 'held reload', 'card+kept+box'],
    [0, 1, 'held reload', 'card+kept+asked'],
  ],
  // WHY: sideby cannot keep the box that Edit filled, and the page starts again: what it kept of the card is still there.
  editUnkept: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held reload', 'card+kept+box'],
    [0, 0, 'held reload', 'card+kept'],
    [1, 0, 'held reload', 'card+kept'],
    [0, 0, 'held reload', 'card+kept'],
  ],
  // WHY: another page's question waits in this side chat already: Enter leaves the words in the box and says why.
  full: [
    [0, 0, 'held reload', 'box+theirs'],
    [0, 0, 'held reload', 'box+theirs'],
    [0, 0, 'waits', 'card+kept+box'],
    [1, 0, 'going', 'card+kept+box'],
    [0, 1, 'held stopped', 'card+kept+asked'],
  ],
  // WHY: what sideby keeps is another page's question by now: Remove and Edit here take only this page's own away, and
  // the end of the answer sends neither.
  usurped: [
    [0, 0, 'none', 'box+theirs'],
    [0, 0, 'waits', 'card+theirs'],
    [0, 0, 'none', 'theirs'],
    [1, 0, 'going', 'card+theirs'],
    [0, 0, 'none', 'theirs'],
  ],
  usurpedEdit: [
    [0, 0, 'none', 'box+theirs'],
    [0, 0, 'waits', 'card+theirs'],
    [0, 0, 'none', 'box+theirs'],
    [1, 0, 'going', 'card+theirs'],
    [0, 0, 'none', 'box+theirs'],
  ],
  usurpedDone: [
    [0, 0, 'none', 'box+theirs'],
    [0, 0, 'held early', 'card+theirs'],
    [1, 0, 'held refused', 'card+theirs'],
    [1, 0, 'held refused', 'card+theirs'],
    [0, 0, 'held stopped', 'card+theirs'],
  ],
  // WHY: elsewhere the answer ended and the very same words were asked, before this page heard of either: words that
  // read the same are not this question.
  same: [
    [0, 0, 'none', 'box+asked'],
    [0, 0, 'held moved', 'card+kept+asked'],
    [0, 0, 'held moved', 'card+kept+asked'],
    [1, 0, 'going', 'card+kept+asked'],
    [0, 0, 'held stopped', 'card+kept+asked'],
  ],
  // WHY: the same words are typed again while the question waits: it goes, and the box keeps its own.
  twin: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [1, 0, 'none', 'box+asked'],
    [1, 0, 'going', 'card+kept+box'],
    [0, 0, 'held stopped', 'card+kept+box'],
  ],
  // WHY: sideby refuses the question that waited, the read after it is slow, and another question is sent by hand
  // meanwhile: that one's success is not this card's. While it is not kept yet, Enter after the end asks the box.
  tooMany: [
    [0, 1, 'none', 'asked'],
    [0, 1, 'held moved', 'card+kept+asked'],
    [1, 1, 'held refused', 'card+kept+asked'],
    [1, 1, 'held refused', 'card+kept+asked'],
    [0, 1, 'held stopped', 'card+kept+asked'],
  ],
  // WHY: sideby took the question and its answer never reached the page: the turn that carries its id says so.
  lost: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [1, 0, 'none', 'asked'],
    [1, 0, 'none', 'asked'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
  // WHY: another page that shows this very question sent it: it is asked once, and no page shows it any more.
  peerSent: [
    [0, 0, 'none', 'box'],
    [0, 0, 'none', 'asked'],
    [0, 0, 'none', 'asked'],
    [1, 0, 'none', 'asked'],
    [0, 0, 'none', 'asked'],
  ],
  // WHY: sideby reads another Account than the page shows when the question is given: it is kept, and only its user sends it.
  unsure: [
    [0, 0, 'held who', 'card+kept'],
    [0, 0, 'waits', 'card+kept'],
    [0, 0, 'waits', 'card+kept+box'],
    [1, 0, 'going', 'card+kept+box'],
    [0, 1, 'held stopped', 'card+kept+asked'],
  ],
  // WHY: sideby itself would give it to another Account when the answer ends than when it was given: it refuses.
  coreWho: [
    [0, 0, 'none', 'box'],
    [0, 0, 'held early', 'card+kept'],
    [1, 0, 'held refused', 'card+kept'],
    [1, 0, 'held refused', 'card+kept'],
    [0, 0, 'held stopped', 'card+kept'],
  ],
}
const QUEUE_THEIRS = { question: 'theirs', queued: 'f'.repeat(16), savedAt: '2026-01-01T00:00:00.000Z' }
/** WHY: one page with a side chat whose answer is being written, and a sideby that takes a waiting question as ADR-0170 says. */
async function queueAt(state, world = null) {
  const w = world ?? {
    turns: [sideTurn({ askedAt: new Date(Date.now() - 5_000).toISOString() })],
    disk: new Map(),
    accounts: {
      ...SIDE_ACCOUNTS,
      mode: 'plan',
      accounts: SIDE_ACCOUNTS.accounts.map((a) => ({ ...a, tools: a.family === 'claude' })),
    },
    // WHY: what sideby answers to the question that waited is held back by this: the state `going`.
    reply: null,
    // WHY: and what it answers to keeping the question that waits by this: the state `saving`.
    hold: null,
    asks: [],
    // WHY: who answers as sideby itself reads it, which is not what a page remembers.
    core: { account: 'claude:main', tools: true },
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
    if (p.queued && w.fails.ask) return { ok: false, code: w.fails.ask }
    if (p.queued && w.turns.some((x) => x.queued === p.queued)) return { ok: false, code: 'queue-held' }
    const whole = () => last.id === p.after.turn && last.status === 'done' && !last.stopAsked
    const mine = () =>
      kept?.queued === p.queued && kept.behind === p.after.turn && kept.question === p.question
    if (p.after && !(whole() && mine() && kept.account === w.core.account))
      return { ok: false, code: 'queue-held' }
    const id = `t${w.turns.length + 1}`
    const from = p.queued ? { queued: p.queued } : {}
    const turn = sideTurn({ id, question: p.question, askedAt: new Date().toISOString(), ...from })
    w.turns.push(turn)
    if (p.queued && kept?.queued === p.queued) w.disk.delete('next')
    return w.fails.lost && p.queued
      ? { ok: false, code: 'lost' }
      : { ok: true, chat: chat(), turn: { ...turn } }
  }
  const keeps = ({ expect, replaces, ...d }) => {
    assert.match(d.queued, /^[0-9a-f]{16}$/)
    const now = w.disk.get('next')
    if (w.fails.next) return { ok: false, code: w.fails.next }
    if (!d.question) {
      if (now?.queued === d.queued) w.disk.delete('next')
      return { ok: true, id: 'c1', kept: false }
    }
    if (now && now.queued !== d.queued && now.queued !== replaces) return { ok: false, code: 'queue-full' }
    const last = w.turns.at(-1)
    const same = expect?.account === w.core.account && expect.tools === w.core.tools
    const armed = last.status === 'answering' && same
    const read = armed ? { behind: last.id, account: w.core.account } : {}
    w.disk.set('next', { ...d, savedAt: new Date().toISOString(), ...read })
    w.id ??= d.queued
    return { ok: true, id: 'c1', kept: true, armed }
  }
  const side = await mountSide(
    {
      list: () => w.slow ?? { ok: true, drafts: [], can: { wait: true }, chats: world ? [chat()] : [] },
      accounts: () => w.accounts,
      show() {
        const { behind: _b, account: _a, ...next } = w.disk.get('next') ?? {}
        return {
          ok: true,
          events: true,
          chat: { ...chat(), turns: w.turns.map((x) => ({ ...x })) },
          ...(w.disk.has('box') ? { draft: w.disk.get('box') } : {}),
          ...(w.disk.has('next') ? { next } : {}),
        }
      },
      draft(_, { session: _s, sessionAccount: _a, next, account: _c, follow: _f, ...d }) {
        if (next) {
          const got = keeps(d)
          return w.hold && d.question ? w.hold.then((other) => other ?? got) : got
        }
        if (w.fails.box) return { ok: false, code: w.fails.box }
        if (d.question) w.disk.set('box', { ...d, savedAt: new Date().toISOString() })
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
      const held = card?.getAttribute('data-held')
      const shows = !card ? 'none' : held ? `held ${held}` : /Sending/.test(line) ? 'going' : 'waits'
      const ours = /and then\?|more/
      const next = w.disk.get('next')
      const words = [
        card && ours.test(card.querySelector('.f-queue-q').textContent) && 'card',
        next && ours.test(next.question) && 'kept',
        ours.test(side.input.value) && 'box',
        w.turns.some((x) => ours.test(x.question)) && 'asked',
        next?.question === 'theirs' && 'theirs',
      ].filter(Boolean)
      const waited = mine.filter((p) => p.after)
      // WHY: ADR-0170: what went by itself names the answer it waited for and the question sideby keeps, and no mode:
      // that is sideby's to read. It is for the Account its user saw.
      for (const p of waited)
        assert.deepEqual(
          [p.chat, p.question, p.after, p.queued, p.expect.account, p.expect.tools],
          ['c1', 'and then?', { turn: 't1' }, w.id, 'claude:main', true],
        )
      return [waited.length, mine.length - waited.length, shows, words.join('+') || 'nowhere']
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
  if (state === 'going') {
    w.reply = new Promise((take) => (w.take = take))
    await q.end('done')
    return q
  }
  await q.end('stopped')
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
  async service(q) {
    const accounts = SIDE_ACCOUNTS.accounts.map((a) => ({ ...a, tools: true }))
    q.w.accounts = { ...q.w.accounts, accounts, pin: { account: 'grok:main' }, next: 'grok:main' }
    await queueAgain(q)
    await q.end('done')
  },
  async account(q) {
    const work = { ref: 'claude:work', label: 'claude:work', family: 'claude', canAnswer: true, tools: true }
    const accounts = [...q.w.accounts.accounts, work]
    q.w.accounts = { ...q.w.accounts, accounts, pin: { account: work.ref }, next: work.ref }
    await queueAgain(q)
    await q.end('done')
  },
  async tools(q) {
    q.w.accounts = { ...q.w.accounts, accounts: SIDE_ACCOUNTS.accounts }
    await queueAgain(q)
    await q.end('done')
  },
  async mode(q) {
    q.w.accounts = { ...q.w.accounts, mode: 'bypassPermissions' }
    await queueAgain(q)
    await q.end('done')
  },
  async late(q) {
    const { now } = Date
    Date.now = () => now() + 31 * 60_000
    try {
      await q.end('done')
    } finally {
      Date.now = now
    }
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
    await q.side.wait(300)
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
  async usurpedDone(q) {
    q.w.disk.set('next', QUEUE_THEIRS)
    q.w.take?.()
    await q.end('done')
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
    q.w.fast({ ok: true, drafts: [], can: { wait: true }, chats: [] })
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
  async unsure(q) {
    q.w.core.account = 'claude:work'
    await q.more()
  },
  async coreWho(q) {
    q.w.core.account = 'claude:work'
    q.w.take?.()
    await q.end('done')
  },
}

test('a question that waits goes once, and only behind the answer that ended whole: every state at every event (ADR-0170)', async () => {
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
      if (JSON.stringify(got) !== JSON.stringify(want))
        wrong.push(`${event} while ${state}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`)
    }
  assert.deepEqual(wrong, [], `${names.length} events by ${QUEUE_STATES.length} states`)
})
