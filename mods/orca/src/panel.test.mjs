import { afterEach, assert, test } from 'orca/testing'

let caseSeq = 0
let activeCleanup = null

afterEach(() => {
  if (activeCleanup) {
    activeCleanup()
    activeCleanup = null
  }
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
  focus() {}
  scrollIntoView() {}
}

async function mountPanel(requestHandler) {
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

  const storage = new Map()
  globalThis.Node = FakeNode
  globalThis.document = fakeDoc
  globalThis.window = {
    innerWidth: 800,
    innerHeight: 600,
    addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getSelection: () => '',
  }
  globalThis.localStorage = {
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

  globalThis.orca = {
    locale: 'en',
    on() {},
    plugin: {
      on(name, fn) {
        heard.set(name, fn)
      },
      request: requestHandler,
    },
  }

  activeCleanup = () => {
    clock.clearAll()
    for (const id of intervals) clock.clearTimeout(id)
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  }

  await import(`../panel/app.js?case=${++caseSeq}`)
  await flushMicrotasks(12)
  return { root, clock, heard }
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

test('Skills view: a flow line copies the skill called most, a copy names the skill only, and it is whole without a flow (ADR-0135)', async () => {
  const base = makeBaseResponses()
  const both = (name) => ({
    claude: { state: 'listed', invocation: `/${name}`, say: `/${name} the shop` },
    codex: { state: 'listed', invocation: `$${name}`, say: `$${name} the shop` },
  })
  const off = { state: 'off', why: 'scope' }
  const deploy = { name: 'deploy', hint: 'After a merge', manual: true, families: both('deploy') }
  const skills = [
    { ...deploy, note: 'Tell the team', installedAt: '2026-01-31', installedFrom: 'file' },
    { name: 'sql', hint: 'Migrations', families: { claude: off, codex: { ...off, state: 'missing' } } },
    { name: 'plan', hint: 'Still vague', note: 'Asks first', families: { claude: both('plan').claude } },
    { name: 'spare', families: both('spare') },
  ]
  let answer = {
    ok: true,
    skills,
    families: [
      { id: 'claude', title: 'Claude Code', known: true },
      { id: 'codex', title: 'Codex', known: true },
    ],
    flowIntro: 'Top to bottom',
    flow: [
      {
        branch: 'Code',
        steps: [
          { step: 1, nodes: [{ label: 'Think', skills: ['plan'] }] },
          { step: 2, nodes: [{ label: 'Ship', scene: 'Ship it', skills: ['deploy', 'spare'] }] },
        ],
      },
    ],
    scenes: [{ name: 'Ship it', skills: ['deploy', 'sql'], note: 'Tell the team' }],
    hintsBroken: false,
  }
  const asked = []
  let front = null
  let targets = []
  let told = { ok: true, outcome: 'skipped', reason: 'waits-for-you' }
  let added = {
    ok: true,
    key: 'k',
    title: 'Cart total',
    outcome: 'added',
    reason: '',
    text: '$deploy',
    after: false,
  }
  const { root } = await mountPanel(async (method, params) => {
    if (method in base) return base[method]
    if (method === 'skills.front' || method === 'skills.pick') return { ok: true, front, targets }
    if (method.startsWith('skills.') || method === 'sessions.open') asked.push([method, params])
    if (method === 'skills.list') return answer
    if (method === 'skills.usage')
      return { known: true, calls: { spare: { count: 5, last: 1 }, plan: { count: 1, last: 1 } } }
    if (method === 'skills.add') return added
    if (method === 'skills.say') return told
    if (method === 'skills.copy') return { ok: true, copied: true, text: `/${params.name}` }
    return { ok: true }
  })
  root.querySelectorAll('.sb-seg-btn')[2].click()
  await flushMicrotasks(20)
  assert.deepEqual(
    root.querySelectorAll('.k-seg-b').map((n) => n.textContent),
    ['All', 'Flow', 'Cheat sheet', 'New 1'],
  )
  const lines = () => root.querySelectorAll('.k-line')
  assert.deepEqual(
    lines().map((n) => n.textContent.replace(/✓/g, '')),
    ['Think/plan', 'Ship/spare$+1', '/deployAfter a merge$'],
    'one line a step, with the skill called most; Codex only where it loads it',
  )
  const before = asked.length
  root.querySelector('.k-more').click()
  assert.equal(root.querySelector('.k-more').getAttribute('aria-expanded'), 'true')
  const input = root.querySelector('.sb-skills').querySelector('.sb-search-input')
  const type = (q) => {
    input.value = q
    for (const fn of [input._on.input].flat()) fn({ target: input })
  }
  type('team')
  assert.equal(root.querySelectorAll('.k-step').length, 1, 'only the steps that match')
  type('vague')
  assert.deepEqual(
    root.querySelectorAll('.k-item').map((n) => n.querySelector('.k-name').textContent),
    ['plan'],
  )
  type('nothing like it')
  assert.match(root.querySelector('.k-list').textContent, /Nothing matches/)
  type('')
  assert.equal(asked.length, before, 'neither a step nor the search asks')
  const chips = root.querySelectorAll('.k-chip')
  assert.equal(chips[1].getAttribute('title'), 'Your skill scopes keep it to other folders')
  assert.equal(chips[1].hasAttribute('disabled'), true)
  chips[0].click()
  root.querySelectorAll('.k-go')[0].click()
  root.querySelector('.k-recent').querySelector('.k-alt').click()
  await flushMicrotasks(20)
  assert.deepEqual(asked.slice(before), [
    ['skills.copy', { name: 'deploy', family: 'claude' }],
    ['skills.copy', { name: 'plan', family: 'claude' }],
    ['skills.copy', { name: 'deploy', family: 'codex' }],
  ])
  assert.match(root.querySelector('.sb-toast').textContent, /Copied \/deploy/)

  const refresh = async (next) => {
    answer = next
    root.querySelector('.ic-btn').click()
    await flushMicrotasks(30)
  }
  front = { key: 'k', sessionId: 's1', ref: 'r1', family: 'codex', title: 'Cart total' }
  await refresh(answer)
  assert.match(root.querySelector('.k-front').textContent, /Click any skill to add it to.*Cart total.*Codex/)
  assert.equal(root.querySelectorAll('.k-alt').length, 0, 'the row is the button')
  root.querySelector('.k-chat').click()
  await flushMicrotasks(20)
  assert.deepEqual(asked.at(-1), ['sessions.open', { sessionId: 's1', ref: 'r1' }])
  const from = asked.length
  const clicks = async (n) => {
    root.querySelectorAll('.k-chip')[n].click()
    await flushMicrotasks(20)
    return root.querySelector('.sb-toast').textContent
  }
  assert.match(await clicks(0), /Added \$deploy to “Cart total”/)
  for (const fn of [root.querySelectorAll('.k-chip')[0]._on.click].flat()) fn({ altKey: true })
  await flushMicrotasks(20)
  assert.deepEqual(asked.at(-1), ['skills.copy', { name: 'deploy', family: 'codex' }], 'Alt copies')
  added = { ...added, outcome: 'skipped', reason: 'waits-for-you' }
  assert.match(await clicks(0), /asks you something first\. Copied/)
  added = { ...added, outcome: 'unconfirmed', reason: 'no-answer' }
  assert.match(await clicks(0), /may have been added/)
  const add = ['skills.add', { name: 'deploy' }]
  assert.deepEqual(
    asked.slice(from).filter(([m]) => /add|copy/.test(m)),
    [
      add,
      ['skills.copy', { name: 'deploy', family: 'codex' }],
      add,
      ['skills.copy', { name: 'deploy', family: 'codex' }],
      add,
    ],
    'the call its AI takes, and no copy when it may be in already',
  )
  // ADR-0137: in an Orca Chat a click only opens a draft; the user's Enter sends it.
  const chat = {
    key: 'c',
    kind: 'chat',
    sessionId: 's2',
    ref: '',
    family: 'claude',
    title: 'Docs',
    sends: true,
  }
  targets = [{ ...front, kind: 'terminal' }, chat]
  front = null
  await refresh(answer)
  assert.match(await clicks(0), /Choose the chat/)
  front = chat
  const select = root.querySelector('.k-pick')
  select.value = 'c'
  for (const fn of [select._on.change].flat()) fn({ target: select })
  await flushMicrotasks(20)
  const words = root.querySelector('.k-words')
  assert.equal(words.value, '/deploy ', 'the skill clicked before the choice, as this AI takes it')
  const said = () => asked.filter(([m]) => m === 'skills.say')
  assert.equal(said().length, 0, 'nothing is sent by a click')
  words.value = '/deploy the shop'
  const enter = async (more) => {
    const ev = { key: 'Enter', preventDefault() {}, stopPropagation() {}, ...more }
    for (const fn of [words._on.keydown].flat()) fn(ev)
    await flushMicrotasks(20)
  }
  await enter({ isComposing: true })
  await enter({ shiftKey: true })
  assert.equal(said().length, 0, 'neither the end of a composition nor a new line sends')
  await enter()
  assert.match(root.querySelector('.k-problem').textContent, /asks you something first/)
  assert.equal(words.value, '/deploy the shop', 'the text stays when it was not sent')
  told = { ok: true, outcome: 'sent' }
  await enter()
  assert.deepEqual(said().at(-1), ['skills.say', { key: 'c', text: '/deploy the shop' }])
  assert.equal(words.value, '')
  targets = []
  root.querySelectorAll('.k-seg-b')[3].click()
  const more = root.querySelector('.k-day').querySelector('.k-more')
  more.click()
  assert.equal(root.querySelector('.k-day').querySelector('.k-more').getAttribute('aria-expanded'), 'true')
  root.querySelectorAll('.k-seg-b')[0].click()
  const plain = skills.map(({ installedFrom: _from, ...s }) => s)
  await refresh({ ...answer, skills: plain, flowIntro: '', flow: [], scenes: [] })
  assert.equal(root.querySelector('.k-seg').hasAttribute('hidden'), true, 'nothing to switch between')
  assert.deepEqual(
    root.querySelectorAll('.k-item').map((n) => n.querySelector('.k-name').textContent),
    ['spare', 'plan', 'deploy', 'sql'],
  )
  await refresh({ ...answer, skills: [] })
  assert.match(root.querySelector('.k-list').textContent, /No skills found.*Ask your AI/)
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
