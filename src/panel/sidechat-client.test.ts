// WHY: ADR-0150: the rules of a side chat that only the page can break live between its awaits, so these tests run the
// page's own code (the side chat part of the page script) over a small stand-in for the DOM and the Panel's helpers.
import assert from 'node:assert/strict'
import { it } from 'node:test'
import { MESSAGES } from './i18n.ts'
import { mdBlocks } from './page-logic.ts'
import { PAGE_SCRIPT } from './page-script.ts'
import * as pure from './sidechat-page.ts'

class El {
  kids: (El | string)[] = []
  attrs: Record<string, string> = {}
  listeners: Record<string, ((e: unknown) => void)[]> = {}
  classes = new Set<string>()
  parentNode: El | null = null
  value = ''
  hidden = false
  disabled = false
  visible = true
  scrollTop = 0
  scrollHeight = 0
  classList = {
    add: (...c: string[]) => c.forEach((x) => void this.classes.add(x)),
    remove: (...c: string[]) => c.forEach((x) => void this.classes.delete(x)),
    contains: (c: string) => this.classes.has(c),
    toggle: (c: string, on = !this.classes.has(c)) => (on ? this.classes.add(c) : this.classes.delete(c)),
  }
  set(kids: unknown[]): void {
    this.kids = (kids.flat(9) as (El | string)[]).filter((x) => x instanceof El || typeof x === 'string')
    for (const k of this.kids) if (k instanceof El) k.parentNode = this
  }
  append(...kids: unknown[]): void {
    this.set([...this.kids, ...kids])
  }
  replaceChildren(...kids: unknown[]): void {
    this.set(kids)
  }
  get children(): El[] {
    return this.kids.filter((k): k is El => k instanceof El)
  }
  get lastChild(): El | undefined {
    return this.children.at(-1)
  }
  get textContent(): string {
    return this.kids.map((k) => (typeof k === 'string' ? k : k.textContent)).join('')
  }
  set textContent(v: string) {
    this.kids = [v]
  }
  remove(): void {
    if (this.parentNode) this.parentNode.kids = this.parentNode.kids.filter((k) => k !== this)
  }
  replaceWith(next: El): void {
    if (this.parentNode) this.parentNode.set(this.parentNode.kids.map((k) => (k === this ? next : k)))
  }
  addEventListener(name: string, fn: (e: unknown) => void): void {
    const all = this.listeners[name] ?? []
    all.push(fn)
    this.listeners[name] = all
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v
  }
  getClientRects(): unknown[] {
    return this.visible ? [1] : []
  }
  all(): El[] {
    return this.children.flatMap((k) => [k, ...k.all()])
  }
  key(name: string): El {
    const hit = this.all().find((x) => x.attrs['data-key'] === name)
    assert.ok(hit, `no ${name}`)
    return hit
  }
  click(): void {
    for (const fn of this.listeners.click ?? []) fn({ currentTarget: this, preventDefault() {} })
  }
  querySelector(): null {
    return null
  }
  focus(): void {}
  scrollIntoView(): void {}
  scrollTo(): void {}
  setSelectionRange(): void {}
}

interface Tab {
  id: string | null
  text: string
  turns: { id: string; status: string; answer?: string }[]
  tried: boolean
  asking: unknown
  error: { error: { code: string } } | null
  els: Record<'who' | 'go' | 'sees' | 'view' | 'input', El>
}
interface Side {
  tabs: Tab[]
  front: Tab
  chats: object[]
  removing: string
}
interface Page {
  sideOpen(s: object): void
  sideLoad(ss: Side): Promise<void>
  sideAsk(tab: Tab, question: string): Promise<void>
  sideStop(tab: Tab): Promise<void>
  sideModelsLoad(ss: Side): Promise<void>
  sidePick(ss: Side, pick: object): void
  sideTake(tab: Tab, chat: object): void
  sideDraw(tab: Tab): void
  sideReopen(ss: Side, chat: object): Promise<void>
  sidePast(ss: Side): unknown[]
  sideWhoOpen(tab: Tab): void
  sideWho(ss: Side, again?: boolean): { loading: Promise<void> | null }
  sideUnread(tab: Tab): boolean
  sideKept: { seen: Record<string, string>; tabs: Record<string, object> }
  sc: { cur: Side; picks: Map<string, object>; models: Map<string, object> }
}
type Answer = (body: Record<string, unknown>) => unknown

const later = <T>() => {
  let done: (v: T) => void = () => {}
  const promise = new Promise<T>((r) => (done = r))
  return { promise, done }
}
const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}
const refusal = (code: string) => Object.assign(new Error(code), { code })
const account = (ref: string, over = {}) => ({
  ref,
  label: ref,
  family: ref.split(':')[0],
  familyTitle: ref,
  canAnswer: true,
  ...over,
})
const WORK = { account: 'claude:work', accountLabel: 'work', family: 'claude', sessionId: 's1' }
const SOURCE = { ref: 'claude:work', family: 'claude', familyTitle: 'Claude Code', api: false, known: true }
const ACCOUNTS = { source: SOURCE, next: 'claude:work', accounts: [account('claude:work')] }
const turnOf = (id: string, status: string, answer = '') => ({
  id,
  question: `Q ${id}`,
  askedAt: '2026-12-28T00:00:00.000Z',
  status,
  answer,
  account: 'claude:work',
  accountLabel: 'work',
})
const chatOf = (...turns: object[]) => ({ id: 'c1', title: 'Q', turns })

/** As typed in the box, then sent. */
const say = (p: Page, tab: Tab, words: string) => {
  tab.text = words
  return p.sideAsk(tab, words)
}

async function page(answers: Record<string, Answer>, over: object = {}, more: object = {}) {
  const storage = new Map<string, string>()
  const start = PAGE_SCRIPT.indexOf('// ---------- side chats (spec')
  const end = PAGE_SCRIPT.indexOf('// ---------- send to a session')
  assert.ok(start > 0 && end > start)
  const asked: [string, Record<string, unknown>][] = []
  const all: Record<string, Answer> = {
    accounts: () => ACCOUNTS,
    list: () => ({ chats: [], open: [] }),
    models: () => ({ models: [], efforts: [] }),
    ...answers,
  }
  const store = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
    ...over,
  }
  const h = (_tag: string, props: Record<string, unknown> | null, ...kids: unknown[]) => {
    const el = new El()
    for (const [k, v] of Object.entries(props ?? {}))
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v as () => void)
      else if (k === 'disabled' || k === 'hidden') el[k] = Boolean(v)
      else if (v !== null && v !== undefined && v !== false) el.attrs[k] = String(v)
    el.set(kids)
    return el
  }
  const drawn = new WeakMap<El, string>()
  const env: Record<string, unknown> = {
    ...pure,
    mdBlocks,
    h,
    MESSAGES,
    lang: 'en',
    t: (k: string, v: Record<string, string> = {}) =>
      ((MESSAGES.en as Record<string, string>)[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? ''),
    api: async (path: string, body: Record<string, unknown>) => {
      const name = path.split('/').at(-1)!
      asked.push([name, body])
      const got = await all[name]!(body)
      if (got instanceof Error) throw got
      return got
    },
    failure: (message: string, _r: unknown, _n: unknown, _s: unknown, code = '') =>
      Object.assign(new Error(message), { code }),
    drawIf: (el: El, key: string, kids: () => unknown[]) => {
      if (drawn.get(el) === key) return
      drawn.set(el, key)
      el.set(kids())
    },
    setKids: (el: El, kids: unknown[]) => el.set(kids),
    add: (el: El, kids: unknown[]) => el.append(...kids),
    icon: () => null,
    spinner: () => null,
    badge: () => null,
    mdNode: () => new El(),
    mdSpans: (x: string) => x,
    dots: (x: unknown[]) => x,
    sidePhase: (x: { status: string }) => (x.status === 'answering' ? 'streaming' : x.status),
    applySideProgress: () => ({ missed: true }),
    BOOT: { readOnly: false, basePath: '' },
    REDUCED: true,
    S: { state: null },
    menu: { kind: '' },
    dlg: { el: new El(), kind: 'history' },
    conn: { lost: true },
    document: { visibilityState: 'visible', activeElement: null, documentElement: { dataset: {} } },
    localStorage: store,
    sessionStorage: store,
    setTimeout: () => 0,
    clearTimeout: () => {},
    ...more,
  }
  const quiet = () => undefined
  const scope = new Proxy(env, {
    has: (_, k) => typeof k === 'string',
    get: (e, k) =>
      k === Symbol.unscopables
        ? undefined
        : k in e
          ? e[k as string]
          : k in globalThis
            ? (globalThis as never)[k]
            : quiet,
  })
  const names = `sideOpen, sideLoad, sideAsk, sideStop, sideModelsLoad, sidePick,
    sideTake, sideDraw, sideWho, sideUnread, sideKept, sc,
    sideReopen, sidePast, sideWhoOpen`
  const run = new Function(
    'scope',
    `with (scope) { return (() => { ${PAGE_SCRIPT.slice(start, end)}\nreturn { ${names} } })() }`,
  )
  const p = run(scope) as Page
  p.sideOpen(WORK)
  await p.sideLoad(p.sc.cur)
  await settle()
  return {
    p,
    tab: p.sc.cur.front,
    of: (name: string) => asked.filter(([n]) => n === name).map(([, b]) => b),
  }
}

it('an account that became another service while it was read again gets no question before the user asks again (ADR-0150)', async () => {
  const wait = later<unknown>()
  let reads = 0
  const now = {
    ...ACCOUNTS,
    source: { ...SOURCE, api: true },
    accounts: [account('claude:work', { api: true })],
  }
  const { p, tab, of } = await page({
    accounts: () => (reads++ ? wait.promise : ACCOUNTS),
    ask: () => ({ chat: { id: 'c1', title: 'Q' }, turn: turnOf('t1', 'answering') }),
  })
  p.sideWho(p.sc.cur, true)
  const ask = say(p, tab, 'why?')
  wait.done(now)
  await ask
  assert.deepEqual([of('ask').length, tab.text, tab.error?.error.code], [0, 'why?', 'who-changed'])
  await say(p, tab, 'why?')
  assert.equal(of('ask').length, 1)
})

it('a Stop that waited for its question never stops the one that came after it (ADR-0150)', async () => {
  for (const [turns, stops] of [
    [[turnOf('t1', 'done', 'whole'), turnOf('t2', 'answering')], []],
    [[turnOf('t1', 'done', 'whole')], []],
    [[turnOf('t1', 'answering')], ['t1']],
  ] as const) {
    const wait = later<unknown>()
    let there = false
    const { p, tab, of } = await page({
      ask: () => wait.promise,
      stop: () => ({ stopped: true }),
      list: () =>
        there
          ? { chats: [{ id: 'c1', title: 'Q', status: 'answering' }], open: [chatOf(...turns)] }
          : { chats: [], open: [] },
    })
    const ask = say(p, tab, 'why?')
    await settle()
    await p.sideStop(tab)
    there = true
    await p.sideLoad(p.sc.cur)
    assert.equal(p.sc.cur.tabs.length, 2)
    wait.done({ chat: { id: 'c1', title: 'Q' }, turn: turnOf('t1', 'answering') })
    await ask
    await settle()
    assert.deepEqual(
      of('stop').map((x) => x.turn),
      stops,
    )
    assert.equal(p.sc.cur.tabs.filter((x) => x.id === 'c1').length, 1)
  }
})

it('what the button says at the click is what goes: nobody shown sends to no new service, another model is not sent (ADR-0150)', async () => {
  let now: object = {
    ...ACCOUNTS,
    accounts: [account('claude:work', { model: 'sonnet', effort: 'low' }), account('grok:main')],
  }
  const own = account('grok:main', { api: true })
  let answer: unknown = refusal('none-signed-in')
  const { p, tab, of } = await page({
    accounts: () => now,
    ask: () => answer,
  })
  p.sc.picks.set('claude', { account: 'grok:main' })
  await say(p, tab, 'why?')
  assert.equal(of('ask').length, 1)
  await settle()
  assert.match(tab.els.who.textContent, /No account can answer/)
  now = { ...ACCOUNTS, accounts: [account('claude:work', { model: 'sonnet', effort: 'low' }), own] }
  await say(p, tab, 'why?')
  assert.deepEqual([of('ask').length, tab.error?.error.code, tab.text], [1, 'who-changed', 'why?'])
  assert.match(tab.els.sees.textContent, /own key/)

  p.sc.picks.clear()
  p.sideDraw(tab)
  assert.match(tab.els.who.textContent, /sonnet · Low/)
  now = { ...ACCOUNTS, accounts: [account('claude:work', { model: 'opus', effort: 'high' })] }
  p.sideWho(p.sc.cur, true)
  await say(p, tab, 'why?')
  assert.deepEqual([of('ask').length, tab.error?.error.code], [1, 'who-changed'])
  answer = Object.assign(refusal('cannot-answer'), { choice: {} })
  await say(p, tab, 'why?')
  assert.deepEqual(of('ask').at(-1)!.expect, {
    service: 'claude',
    source: 'claude',
    model: 'opus',
    effort: 'high',
  })
  assert.deepEqual([tab.error?.error.code, tab.text], ['who-changed', 'why?'])
})

it('the model and effort beside the button are the ones that go, also when the list of models comes late (ADR-0150)', async () => {
  for (const [efforts, name, effort] of [
    [['high'], 'High', 'high'],
    [[], '', ''],
  ] as const) {
    const wait = later<unknown>()
    const { p, tab, of } = await page({
      accounts: () => ({
        ...ACCOUNTS,
        accounts: [account('claude:work', { model: 'opus', effort: 'low' })],
      }),
      models: () => wait.promise,
      ask: () => ({ chat: { id: 'c1', title: 'Q' }, turn: turnOf('t1', 'answering') }),
    })
    assert.match(tab.els.who.textContent, /opus · Low/)
    const models = p.sideModelsLoad(p.sc.cur)
    wait.done({ models: [{ id: 'opus', efforts }], efforts })
    await models
    const says = tab.els.who.textContent
    await say(p, tab, 'why?')
    assert.equal(of('ask')[0]!.effort, effort)
    assert.equal(says, ['claude:work', 'opus', name].filter(Boolean).join(' · '))
  }
})

it('a question asked after a sign-in reads the accounts again, and an answer nobody could see stays new (ADR-0150)', async () => {
  let signed = false
  const { p, tab, of } = await page({
    accounts: () =>
      signed
        ? ACCOUNTS
        : {
            source: SOURCE,
            reason: { code: 'none-signed-in', message: 'x' },
            accounts: [account('claude:work', { canAnswer: false })],
          },
    ask: () => ({ chat: { id: 'c1', title: 'Q' }, turn: turnOf('t1', 'answering') }),
    models: () => refusal('failed'),
  })
  await say(p, tab, 'why?')
  assert.deepEqual([of('ask').length, tab.error?.error.code, tab.text], [0, 'none-signed-in', 'why?'])
  signed = true
  await say(p, tab, 'why?')
  assert.equal(of('ask').length, 1)

  tab.els.view.visible = false
  p.sideTake(tab, chatOf(turnOf('t1', 'done', 'whole')))
  p.sideDraw(tab)
  assert.deepEqual([p.sideUnread(tab), p.sideKept.seen], [true, {}])
  tab.els.view.visible = true
  p.sideDraw(tab)
  assert.deepEqual([p.sideUnread(tab), p.sideKept.seen], [false, { c1: 't1' }])
})

it('an account that became another service keeps no model, effort or list of the old one, and the next try goes through (ADR-0150)', async () => {
  const two = (over: object) => ({
    ...ACCOUNTS,
    accounts: [account('claude:work'), account('claude:two', over)],
  })
  let now = two({ model: 'sonnet', effort: 'low' })
  let answer: unknown = Object.assign(refusal('cannot-answer'), { choice: {} })
  const { p, tab, of } = await page({
    accounts: () => now,
    models: () => ({ models: [{ id: 'opus', efforts: ['high'] }], efforts: ['high'] }),
    ask: () => answer,
  })
  p.sidePick(p.sc.cur, { account: 'claude:two', model: 'opus', effort: 'high' })
  await p.sideModelsLoad(p.sc.cur)
  assert.match(tab.els.who.textContent, /claude:two · opus · High/)
  now = two({ api: true, model: 'own' })
  await say(p, tab, 'why?')
  await settle()
  assert.equal(tab.error?.error.code, 'who-changed')
  assert.equal(tab.els.who.textContent, 'claude:two · own')
  await p.sideModelsLoad(p.sc.cur)
  assert.equal(of('models').length, 2)
  answer = { chat: { id: 'c1', title: 'Q' }, turn: turnOf('t1', 'answering') }
  await say(p, tab, 'why?')
  assert.equal(tab.error, null)
  assert.deepEqual(of('ask')[1], {
    question: 'why?',
    session: 's1',
    sessionAccount: 'claude:work',
    account: 'claude:two',
    remember: true,
    expect: { service: 'api claude:two', source: 'claude', model: 'own', effort: '' },
  })
})

it('a chat removed while it was being opened or listed does not come back (ADR-0150)', async () => {
  const show = later<unknown>()
  const list = later<unknown>()
  let lists = 0
  const row = { id: 'c1', title: 'Q', status: 'done' }
  const { p } = await page({
    show: () => show.promise,
    list: () => (lists++ ? list.promise : { chats: [], open: [] }),
    remove: () => ({ removed: 'c1' }),
  })
  const ss = p.sc.cur
  ss.chats = [row]
  const open = p.sideReopen(ss, row)
  const load = p.sideLoad(ss)
  ss.removing = 'c1'
  const box = new El()
  box.set(p.sidePast(ss))
  box
    .all()
    .find((x) => x.attrs.class?.includes('btn-danger'))!
    .click()
  await settle()
  show.done({ chat: chatOf(turnOf('t1', 'done', 'secret')) })
  list.done({ chats: [row], open: [chatOf(turnOf('t1', 'done', 'secret'))] })
  await Promise.all([open, load])
  assert.deepEqual([ss.tabs.map((x) => x.id), ss.chats], [[null], []])
  assert.doesNotMatch(JSON.stringify(p.sideKept.tabs), /c1/)
})

it('an accounts request that fails is not repeated by drawing it, only by the user (ADR-0150)', async () => {
  let draw = (): unknown => undefined
  const menu = { kind: '' }
  const env = {
    menu,
    errorNote: (_e: unknown, again: () => void) => {
      const el = new El()
      el.addEventListener('click', again)
      return el
    },
    openPopover: (_b: unknown, kind: string, _t: string, kids: () => unknown) => {
      menu.kind = kind
      draw = kids
      draw()
    },
    refreshPopover: () => void draw(),
  }
  const { p, tab, of } = await page({ accounts: () => refusal('lost') }, {}, env)
  p.sideWhoOpen(tab)
  for (let i = 0; i < 5; i++) await settle()
  const asked = of('accounts').length
  assert.equal(asked, 2)
  for (let i = 1; i < 4; i++) {
    ;(draw() as El[])[0]!.click()
    for (let k = 0; k < 5; k++) await settle()
    assert.equal(of('accounts').length, asked + i)
  }
})

it('the list of models is asked again after ten minutes, and one that then fails is kept (ADR-0150)', async () => {
  const clock = Date.now
  let now = clock()
  let models: unknown = { models: [{ id: 'opus' }], efforts: [] }
  Date.now = () => now
  try {
    const { p, of } = await page({ models: () => models })
    for (const [ms, asks] of [
      [0, 1],
      [599_000, 1],
      [2_000, 2],
    ] as const) {
      now += ms
      await p.sideModelsLoad(p.sc.cur)
      assert.equal(of('models').length, asks)
      models = refusal('lost')
    }
    assert.match(JSON.stringify([...p.sc.models.values()]), /opus/)
  } finally {
    Date.now = clock
  }
})

it('a question answered elsewhere while this one was on its way comes on the screen too (ADR-0150)', async () => {
  const [one, two, three] = [turnOf('t1', 'done', 'a'), turnOf('t2', 'done', 'b'), turnOf('t3', 'answering')]
  const { p, tab } = await page({
    ask: () => ({ chat: { id: 'c1', title: 'Q', questions: 3 }, turn: three }),
    show: () => ({ chat: chatOf(one, two, three) }),
  })
  tab.id = 'c1'
  p.sideTake(tab, chatOf(one))
  await say(p, tab, 'and?')
  await settle()
  assert.deepEqual(
    tab.turns.map((x) => x.id),
    ['t1', 't2', 't3'],
  )
})

it('a chat being removed is neither opened by an older click nor left open once it is gone (ADR-0150)', async () => {
  for (const again of [false, true]) {
    const show = later<unknown>()
    const gone = later<unknown>()
    const row = { id: 'c1', title: 'Q', status: 'done' }
    const { p } = await page({ show: () => show.promise, remove: () => gone.promise })
    const ss = p.sc.cur
    ss.chats = [row]
    const opens = [p.sideReopen(ss, row)]
    ss.removing = 'c1'
    const box = new El()
    box.set(p.sidePast(ss))
    box
      .all()
      .find((x) => x.attrs.class?.includes('btn-danger'))!
      .click()
    if (again) opens.push(p.sideReopen(ss, row))
    show.done({ chat: chatOf(turnOf('t1', 'done', 'secret')) })
    await Promise.all(opens)
    assert.equal(
      ss.tabs.some((x) => x.id === 'c1'),
      again,
    )
    gone.done({ removed: 'c1' })
    await settle()
    assert.deepEqual([ss.tabs.map((x) => x.id), ss.chats, ss.front.id], [[null], [], null])
    assert.doesNotMatch(JSON.stringify(p.sideKept.tabs), /c1/)
  }
})
