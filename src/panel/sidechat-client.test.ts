// WHY: ADR-0150: the rules of a side chat that only the page can break live between its awaits, so these tests run the
// page's own code (the side chat part of the page script) over a small stand-in for the DOM and the Panel's helpers.
import assert from 'node:assert/strict'
import { it } from 'node:test'
import { MESSAGES } from './i18n.ts'
import { mdBlocks } from './page-logic.ts'
import { PAGE_SCRIPT } from './page-script.ts'
import * as pure from './sidechat-page.ts'

/** WHY: a move ends when the test says so, and a cancelled one fails as in a browser, so no test waits for one. */
class Move {
  done: () => void = () => {}
  fail: (e: unknown) => void = () => {}
  finished = new Promise<void>((ok, no) => {
    this.done = ok
    this.fail = no
  })
  constructor() {
    this.finished.catch(() => {})
  }
  cancel(): void {
    this.fail(new Error('cancelled'))
  }
}
const focus: { on: El | null } = { on: null }
const matches = (x: El, sel: string): boolean => {
  const m = /^([a-z]*)((?:\.[\w-]+)*)(?:\[([\w-]+)="([^"]*)"\])?(:not\(:disabled\))?$/.exec(sel)
  if (!m) return false
  const [, tag, classes, attr, value, able] = m
  const has = new Set([...(x.attrs.class ?? '').split(' '), ...x.classes])
  return (
    (!tag || x.tag === tag) &&
    classes!.split('.').every((c) => !c || has.has(c)) &&
    (!attr || x.attrs[attr] === value) &&
    !(able && x.disabled)
  )
}

class El {
  tag = ''
  moves: Move[] = []
  inert = false
  style: Record<string, string> = {}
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
  getAttribute(k: string): string | null {
    return this.attrs[k] ?? null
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
  querySelector(sel: string): El | null {
    return this.all().find((x) => matches(x, sel)) ?? null
  }
  querySelectorAll(sel: string): El[] {
    return this.all().filter((x) => matches(x, sel))
  }
  closest(sel: string): El | null {
    return matches(this, sel) ? this : (this.parentNode?.closest(sel) ?? null)
  }
  contains(x: El | null): boolean {
    return x === this || (x !== null && this.all().includes(x))
  }
  insertBefore(kid: El, before: El | null): void {
    kid.remove()
    const at = before ? this.kids.indexOf(before) : -1
    this.set(at < 0 ? [...this.kids, kid] : [...this.kids.slice(0, at), kid, ...this.kids.slice(at)])
  }
  removeAttribute(k: string): void {
    delete this.attrs[k]
  }
  getBoundingClientRect(): { height: number } {
    return { height: this.kids.length ? 100 : 0 }
  }
  animate(): Move {
    const move = new Move()
    this.moves.push(move)
    return move
  }
  focus(): void {
    focus.on = this
  }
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
  els: Record<'who' | 'go' | 'sees' | 'view' | 'input' | 'give' | 'note', El>
  quotes: { text: string }[]
  kept: { text: string; turns: string[]; taken?: object } | null
  keptRev: number
  keep: { text: string; busy: boolean; rev: number; error: { code: string } | null } | null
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
  sideAsk(tab: Tab, question: string, quotes?: string[]): Promise<void>
  sideGive(tab: Tab, turn?: object | null): void
  sideKeep(tab: Tab): Promise<void>
  sideKeptLook(): Promise<void>
  sideChoice(tab: Tab): { a: { ref: string }; model: string; read: string } | null
  sideStop(tab: Tab): Promise<void>
  sideModelsLoad(ss: Side): Promise<void>
  sidePick(tab: Tab, pick: object): void
  sideTake(tab: Tab, chat: object): void
  sideDraw(tab: Tab): void
  sideReopen(ss: Side, chat: object): Promise<void>
  sidePast(ss: Side): unknown[]
  sideWhoOpen(tab: Tab): void
  sideNew(ss: Side): Tab
  sideFront(tab: Tab): void
  sidePiece(tab: Tab, piece: object): void
  sideWho(ss: Side, again?: boolean): { loading: Promise<void> | null }
  sideUnread(tab: Tab): boolean
  sideKept: { seen: Record<string, string>; tabs: Record<string, object> }
  sc: { read: string; cur: Side; picks: Map<string, object>; models: Map<string, object> }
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
  const h = (tag: string, props: Record<string, unknown> | null, ...kids: unknown[]) => {
    const el = new El()
    el.tag = tag
    for (const [k, v] of Object.entries(props ?? {}))
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v as () => void)
      else if (k === 'disabled' || k === 'hidden') el[k] = Boolean(v)
      else if (v !== null && v !== undefined && v !== false) el.attrs[k] = String(v)
    el.set(kids)
    return el
  }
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
    drawIf: (el: El & { _drawn?: string }, key: string, kids: () => unknown[]) => {
      if (el._drawn === key) return
      el._drawn = key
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
    ResizeObserver: class {
      observe() {}
    },
    clearTimeout: () => {},
    ...more,
  }
  // WHY: the list of side chats folds a removed row away with the page's own helper, which lives outside this part.
  const shrink = /\n {2}function uaShrink\(el\) \{[\s\S]*?\n {2}\}\n/.exec(PAGE_SCRIPT)?.[0]
  assert.ok(shrink)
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
    sideReopen, sidePast, sideWhoOpen, sideGive, sideKeep, sideKeptLook, sideChoice,
    sideNew, sideFront, sidePiece`
  const run = new Function(
    'scope',
    `with (scope) { return (() => { ${shrink}\n${PAGE_SCRIPT.slice(start, end)}\nreturn { ${names} } })() }`,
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
    account: 'claude:work',
    service: 'claude',
    source: 'claude',
    model: 'opus',
    effort: 'high',
    read: 'part',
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
  p.sidePick(p.sc.cur.front, { account: 'claude:two', model: 'opus', effort: 'high' })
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
    read: 'part',
    rememberRead: false,
    expect: {
      account: 'claude:two',
      service: 'api claude:two',
      source: 'claude',
      model: 'own',
      effort: '',
      read: 'part',
    },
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

it('after a whole answer that failed, asking from the last part stays with the account and model that failed, not one of another company picked before (ADR-0156)', async () => {
  const whole = { can: true, account: 'claude:work', model: 'opus-x', effort: 'high' }
  const failed = {
    ...turnOf('t1', 'failed'),
    read: 'whole',
    model: 'opus-x',
    effort: 'high',
    error: { code: 'whole-failed', message: 'no' },
  }
  const accounts = [account('claude:work', { model: 'haiku' }), account('grok:main')]
  const { p, tab, of } = await page({
    accounts: () => ({ ...ACCOUNTS, accounts, whole, read: 'whole' }),
    ask: () => ({ chat: { id: 'c1', title: 'Q', questions: 1 }, turn: failed }),
  })
  p.sidePick(tab, { account: 'grok:main' })
  p.sc.read = 'whole'
  await say(p, tab, 'why?')
  tab.els.view.key('sc-part').click()
  await settle()
  const sent = of('ask').map((x) => [x.account, x.model, x.effort, x.read, x.remember, x.rememberRead])
  assert.deepEqual(sent[1], ['claude:work', 'opus-x', 'high', 'part', false, false])
  assert.equal(p.sideChoice(tab)?.a.ref, 'claude:work')
  p.sidePick(tab, { account: 'grok:main' })
  assert.equal(p.sideChoice(tab)?.a.ref, 'grok:main', 'who is picked after that answers')
  tab.els.view.key('sc-part').click()
  await settle()
  assert.deepEqual([of('ask')[2]!.account, of('ask')[2]!.read], ['grok:main', 'part'])
})

it('a question goes with its quotes beside it, and comes back the same when it was refused (§3.64 item 19)', async () => {
  const { p, tab, of } = await page({ ask: () => refusal('record-empty') })
  const typed = '>= 5\n\nis that the limit?'
  for (const n of [0, 4]) {
    tab.text = typed
    tab.quotes = ['a', 'b', 'c', 'd'].slice(0, n).map((text) => ({ text }))
    const texts = tab.quotes.map((x) => x.text)
    await p.sideAsk(tab, typed, texts)
    const sent = of('ask').at(-1)!
    assert.deepEqual([sent.question, sent.quotes ?? []], [typed, texts])
    assert.deepEqual([tab.text, tab.quotes.map((x) => x.text)], [typed, texts])
  }
  let refuse = (_: unknown): void => {}
  const slow = await page({ ask: () => new Promise((resolve) => (refuse = resolve)) })
  slow.tab.text = 'why?'
  slow.tab.quotes = [{ text: 'a' }]
  const asking = slow.p.sideAsk(slow.tab, 'why?', ['a'])
  slow.tab.quotes = [{ text: 'since' }]
  refuse(refusal('record-empty'))
  await asking
  assert.deepEqual([slow.tab.text, slow.tab.quotes.map((x) => x.text)], ['why?', ['a', 'since']])
})

it('a side chat that fails behind another one changes nothing about who the other one asks (ADR-0156)', async () => {
  const whole = { can: true, account: 'claude:work', model: 'opus-x', effort: 'high' }
  let known: object = whole
  const accounts = [account('claude:work'), account('grok:main')]
  const {
    p,
    tab: a,
    of,
  } = await page({
    accounts: () => ({ ...ACCOUNTS, accounts, whole: known, read: 'whole' }),
    ask: ({ session }) => ({
      chat: { id: `c${of('ask').length}`, title: 'Q', questions: 1, session },
      turn: turnOf('t1', 'answering'),
    }),
  })
  await say(p, a, 'why?')
  const b = p.sideNew(p.sc.cur)
  p.sidePick(b, { account: 'grok:main' })
  p.sideDraw(b)
  known = { ...whole, can: false, why: 'failed' }
  const error = { code: 'whole-failed', message: 'no' }
  const end = { ...turnOf('t1', 'failed'), model: 'opus-x', effort: 'high', error }
  p.sidePiece(a, { turn: 't1', at: 0, text: '', cursor: 'x' })
  Object.assign(a.turns[0]!, end)
  p.sideDraw(a)
  assert.match(b.els.who.textContent, /grok:main/)
  await say(p, b, 'another question')
  const sent = of('ask')[1]!
  assert.deepEqual([sent.account, (sent.expect as { account: string }).account], ['grok:main', 'grok:main'])
  assert.deepEqual([p.sideChoice(a)?.a.ref, p.sideChoice(a)?.model], ['claude:work', 'opus-x'])
})

it('what was typed for a side chat that is gone moves to a new one, however the page learns of it (§3.64 item 19)', async () => {
  for (const [text, quotes] of [
    ['', ['a', 'b']],
    ['why?', ['a']],
  ] as const)
    for (const how of ['list', 'show', 'ask'] as const) {
      let gone = false
      const chats = ['c1', 'c2'].map((id) => ({ ...chatOf(turnOf('t1', 'done', 'x')), id, keptRev: 0 }))
      const { p, of } = await page({
        list: () => ({ chats: gone ? chats.slice(1) : chats, open: gone ? chats.slice(1) : chats }),
        show: ({ chat }) => (gone ? refusal('no-chat') : { chat: chats.find((x) => x.id === chat) }),
        ask: ({ chat }) =>
          chat === 'c1' ? refusal('no-chat') : { chat: chatOf(), turn: turnOf('t9', 'done') },
      })
      const ss = p.sc.cur
      await p.sideReopen(ss, chats[1]!)
      const [first, second] = ss.tabs as [Tab, Tab]
      Object.assign(first, { text, quotes: quotes.map((x) => ({ text: x })) })
      second.text = 'its own'
      p.sideFront(first)
      gone = true
      if (how === 'list') await p.sideLoad(ss)
      else if (how === 'show') p.sidePiece(first, { gone: true })
      else await p.sideAsk(first, 'why?', [...quotes])
      const why = `${how}: ${text || 'quotes alone'}`
      assert.equal(ss.tabs.includes(first), false, why)
      const to = ss.tabs.find((x) => !x.id)!
      const asked = how === 'ask' ? 'why?' : text
      assert.deepEqual(
        [to?.text, to?.quotes.map((x) => x.text), ss.front === to],
        [asked, [...quotes], true],
        why,
      )
      assert.deepEqual([second.text, second.quotes.length], ['its own', 0], why)
      await p.sideAsk(to, 'now?', [...quotes])
      const sent = of('ask').at(-1)!
      assert.deepEqual([sent.chat, sent.session, sent.quotes], [undefined, 's1', [...quotes]], why)
    }
})

it('a conclusion another one changed is shown before it can be replaced, and a late answer brings no older one back (ADR-0155)', async () => {
  const kept = (text: string, turns = ['a']) => ({
    id: text,
    text,
    turns,
    savedAt: '2026-12-28T00:00:00.000Z',
  })
  let [now, rev, reads] = [kept('old'), 1, true]
  const asking = later<unknown>()
  const { p, tab, of } = await page({
    show: () => (reads ? { chat: { ...chatOf(), kept: now, keptRev: rev } } : refusal('unreadable')),
    keep: (body) => {
      if (body.rev !== rev) return refusal('kept-changed')
      now = kept(String(body.text), body.turns as string[])
      return { chat: { ...chatOf(), kept: now, keptRev: ++rev } }
    },
    ask: () => asking.promise,
  })
  tab.id = 'c1'
  p.sideTake(tab, { ...chatOf(turnOf('a', 'done', 'because')), kept: now, keptRev: rev })
  const late = say(p, tab, 'more?')
  p.sideGive(tab)
  tab.keep!.text = 'mine'
  now = kept('from elsewhere')
  rev++
  reads = false
  for (const seen of [1, 1, 2]) {
    await p.sideKeep(tab)
    assert.deepEqual([tab.keep?.text, tab.keep?.rev, now.text], ['mine', seen, 'from elsewhere'])
    reads = of('keep').length > 1
  }
  assert.equal(tab.keep?.error?.code, 'kept-changed')
  assert.match(tab.els.give.textContent, /from elsewhere/)
  await p.sideKeep(tab)
  assert.deepEqual([tab.keep, tab.kept?.text, tab.keptRev], [null, 'mine', 3])
  asking.done({
    chat: { ...chatOf(), kept: kept('old'), keptRev: 1, questions: 2 },
    turn: turnOf('b', 'done'),
  })
  await late
  assert.deepEqual([tab.kept?.text, tab.keptRev, tab.turns.length], ['mine', 3, 2])
})

it('deleting a conclusion names the one that stood there when the user was asked; one that changed since stays, and is asked about again (ADR-0155)', async () => {
  const kept = (text: string) => ({ id: text, text, turns: ['a'], savedAt: '2026-12-28T00:00:00.000Z' })
  let now: ReturnType<typeof kept> | null = kept('old')
  let rev = 1
  const toasts: string[] = []
  const { p, tab, of } = await page(
    {
      show: () => ({ chat: { ...chatOf(), kept: now, keptRev: rev } }),
      keep: (body) => {
        if (body.rev !== rev) return refusal('kept-changed')
        now = null
        return { chat: { ...chatOf(), kept: null, keptRev: ++rev } }
      },
    },
    {},
    { toast: (said: string) => toasts.push(said) },
  )
  tab.id = 'c1'
  p.sideTake(tab, { ...chatOf(turnOf('a', 'done', 'because')), kept: now, keptRev: rev })
  p.sideDraw(tab)
  const asks = () => tab.els.give.all().some((x) => x.attrs['data-key'] === 'sc-give-yes')
  const click = async (key: string) => {
    tab.els.give.key(`sc-give-${key}`).click()
    await settle()
  }
  await click('drop')
  now = kept('from elsewhere')
  rev = 2
  await p.sideKeptLook()
  assert.deepEqual([tab.keptRev, asks()], [2, true])
  await click('yes')
  assert.deepEqual(
    [of('keep').map((x) => x.rev), now?.text, tab.kept?.text],
    [[1], 'from elsewhere', 'from elsewhere'],
  )
  assert.deepEqual([asks(), toasts], [false, [MESSAGES.en['sc.giveChanged']]])
  await click('drop')
  await click('yes')
  assert.deepEqual([of('keep').map((x) => x.rev), now, tab.kept ?? null], [[1, 2], null, null])
})

it('what stands in the field is what is saved, also after the same answer was given again, and an older read changes nothing (ADR-0155)', async () => {
  const [show, keep] = [later<unknown>(), later<unknown>()]
  const old = { text: 'old', turns: ['a'], savedAt: '2026-12-28T00:00:00.000Z' }
  const { p, tab, of } = await page({ show: () => show.promise, keep: () => keep.promise })
  const turns = [turnOf('a', 'done', 'because'), turnOf('b', 'done', 'wait')]
  p.sideTake(tab, { ...chatOf(...turns), kept: old, keptRev: 1 })
  tab.id = 'c1'
  const look = p.sideKeptLook()
  p.sideGive(tab, turns[0])
  const field = () => tab.els.give.querySelector('textarea')!
  field().value = 'my own words'
  for (const fn of field().listeners.input!) fn({})
  p.sideGive(tab, turns[0])
  assert.deepEqual([field().value, tab.keep?.text], ['my own words', 'my own words'])
  p.sideGive(tab, turns[1])
  assert.equal(field().value, 'my own words\n\n**Q b**\n\nwait')
  const saving = p.sideKeep(tab)
  const kept = { text: String(of('keep')[0]!.text), turns: ['a', 'b'], savedAt: '2026-12-28T00:01:00.000Z' }
  keep.done({ chat: { id: 'c1', kept, keptRev: 2 } })
  await saving
  show.done({ chat: { ...chatOf(), kept: old, keptRev: 1 } })
  await look
  assert.equal(kept.text, 'my own words\n\n**Q b**\n\nwait')
  assert.deepEqual([tab.keep, tab.kept], [null, kept])
})

it('removing a side chat names the conclusion that stood there when the user was asked; a changed one is asked about again (ADR-0155)', async () => {
  let rev = 1
  let removed = 0
  const row = { id: 'c1', title: 'Q', questions: 1, updatedAt: '2026-12-28T00:00:00.000Z', keptRev: 1 }
  const { p, of } = await page(
    {
      show: () => ({ chat: { ...chatOf(), kept: null, keptRev: rev } }),
      remove: (body) => {
        if (body.rev !== rev) return refusal('kept-changed')
        removed++
        return { ok: true }
      },
    },
    {},
    { toast: () => {}, refreshPopover: () => {} },
  )
  const ss = p.sc.cur
  ss.chats = [row]
  type Node = { attrs: Record<string, string>; all(): Node[]; click(): void }
  const button = (cls: string) =>
    (p.sidePast(ss) as Node[])
      .flatMap((r) => [r, ...r.all()])
      .find((x) => (x.attrs.class ?? '').includes(cls))!
  button('icon-btn').click()
  row.keptRev = rev = 2
  button('btn-danger').click()
  await settle()
  assert.deepEqual([of('remove').map((x) => x.rev), removed, ss.removing], [[1], 0, ''])
  button('icon-btn').click()
  button('btn-danger').click()
  await settle()
  assert.deepEqual([of('remove').map((x) => x.rev), removed], [[1, 2], 1])
})

/** WHY: these rules are about moves and the focus, so this page has both, and its list of earlier side chats is open. */
async function moving(answers: Record<string, Answer>, REDUCED = false) {
  const body = new El()
  const pop = new El()
  const anchor = new El()
  focus.on = body
  const menu = { el: pop, kind: 'sc-past', anchor, render: (): unknown[] => [] }
  // WHY: as the page's swapKids does: what had the focus gets it again by its key, and a node that left loses it.
  const refreshPopover = () => {
    const key = focus.on && pop.contains(focus.on) ? focus.on.attrs['data-key'] : undefined
    pop.set(menu.render())
    if (!pop.contains(focus.on) && focus.on !== anchor) focus.on = body
    if (key) pop.querySelector(`[data-key="${key}"]`)?.focus()
  }
  const got = await page(
    answers,
    {},
    {
      REDUCED,
      menu,
      refreshPopover,
      toast: () => {},
      folding: new Set(),
      uaBox: () => ({}),
      UA_FLAT: {},
      CSS: { escape: (x: string) => x },
      getComputedStyle: () => ({ rowGap: '8px' }),
      document: {
        visibilityState: 'visible',
        body,
        documentElement: { dataset: {} },
        get activeElement() {
          return focus.on
        },
      },
    },
  )
  const ss = got.p.sc.cur as Side & { leaving?: unknown }
  menu.render = () => got.p.sidePast(ss)
  const chat = (id: string) => ({ id, title: id, questions: 1, updatedAt: '2026-12-28T00:00:00.000Z' })
  /** WHY: a click or Enter leaves the focus on Delete, which gives it up to the page once it is disabled. */
  const remove = (id: string) => {
    pop.key(`sc-rm-${id}`).click()
    const yes = pop.key(`sc-rm-${id}`).closest('.sc-past-row')!.querySelector('.btn-danger')!
    yes.focus()
    yes.click()
    if (yes.disabled) focus.on = body
  }
  const title = (id: string) => pop.querySelectorAll('.sc-past-go').find((x) => x.attrs.title === id)!
  return { ...got, ss, pop, anchor, body, chat, remove, title, open: refreshPopover }
}

it('a Give editor opened again while its box closes stays, and takes the focus', async () => {
  const { p, tab } = await moving({})
  const turn = turnOf('a', 'done', 'because')
  tab.id = 'c1'
  p.sideTake(tab, chatOf(turn))
  p.sideGive(tab, turn)
  const box = tab.els.give
  box
    .all()
    .find((x) => x.textContent === MESSAGES.en['btn.cancel'])!
    .click()
  const closing = box.moves.at(-1)!
  assert.equal(box.inert, true, 'the box closes with what it held, and takes no clicks')
  p.sideGive(tab, turn)
  closing.done()
  await settle()
  const field = box.querySelector('textarea')
  assert.deepEqual(
    [Boolean(field), field?.disabled, box.inert, focus.on === field],
    [true, false, false, true],
  )
})

it('a side chat whose removal is answered late takes the focus only from its own row', async () => {
  for (const reduced of [false, true]) {
    const wait = later<unknown>()
    const { ss, chat, remove, title, open } = await moving({ remove: () => wait.promise }, reduced)
    ss.chats = ['A', 'B', 'C'].map(chat)
    open()
    remove('A')
    title('C').focus()
    wait.done({ ok: true })
    await settle()
    assert.equal(focus.on?.attrs.title, 'C', `the row the user moved to keeps the focus (reduced ${reduced})`)
    remove('B')
    await settle()
    assert.equal(focus.on?.attrs.title, 'C', `the row next to a removed one that had the focus gets it`)
  }
})

it('a removed side chat leaves nothing behind once its row has folded away', async () => {
  const { p, ss, pop, chat, remove, open } = await moving({ remove: () => ({ ok: true }) })
  const shape = (kids: unknown[]) => (kids as El[]).flatMap((x) => [x, ...x.all()]).map((x) => x.attrs.class)
  ss.chats = [chat('A')]
  open()
  remove('A')
  await settle()
  const row = pop.querySelector('.sc-past-row')!
  assert.equal(row.moves.length, 1, 'the row folds away in its place')
  row.moves[0]!.done()
  await settle()
  assert.deepEqual([shape(pop.children), ss.leaving ?? null], [shape(p.sidePast(ss)), null])
})
