// WHY: ADR-0150: the rules of a side chat that only the page can break live between its awaits, so these tests run the
// page's own code (the side chat part of the page script) over a small stand-in for the DOM and the Panel's helpers.
import assert from 'node:assert/strict'
import { it } from 'node:test'
import { MESSAGES } from './i18n.ts'
import { applySideProgress, mdBlocks } from './page-logic.ts'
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
  style: Record<string, unknown> = { setProperty() {} }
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
  get firstChild(): El | null {
    return this.children[0] ?? null
  }
  get nextSibling(): El | null {
    const all = this.parentNode?.children ?? []
    return all[all.indexOf(this) + 1] ?? null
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
  chose?: string
  tried: boolean
  asking: unknown
  error: { error: { code: string }; files?: { id: string }[] } | null
  els: Record<'pics' | 'files' | 'who' | 'go' | 'sees' | 'view' | 'input' | 'give' | 'note', El>
  quotes: { text: string }[]
  files: { id: string; name: string; ready: boolean }[]
  fileNote: { code: string } | null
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
  sideAsk(tab: Tab, question: string, quotes?: string[], files?: object[]): Promise<void>
  sideAskTyped(tab: Tab): Promise<void> | undefined
  sideAttach(tab: Tab, files: object[]): void
  sideShoot(tab: Tab): Promise<void>
  sideWhoKids(tab: Tab): (El | null)[]
  sideGive(tab: Tab, turn?: object | null): void
  sideKeep(tab: Tab): Promise<void>
  sideKeptLook(): Promise<void>
  sideChoice(tab: Tab): { a: { ref: string }; model: string; read: string } | null
  sideStop(tab: Tab): Promise<void>
  sideModelsLoad(ss: Side): Promise<void>
  sideChoose(tab: Tab, what: object): void
  sideTake(tab: Tab, chat: object): void
  sideDraw(tab: Tab): void
  sideReopen(ss: Side, chat: object): Promise<void>
  sidePast(ss: Side): unknown[]
  sideWhoOpen(tab: Tab): void
  sideNew(ss: Side): Tab
  sideFront(tab: Tab): void
  askButton(s: object, cls: string): El
  sideHint(s: object): string
  sidePiece(tab: Tab, piece: object): void
  sideWho(ss: Side, again?: boolean): { loading: Promise<void> | null }
  sideUnread(tab: Tab): boolean
  sideKept: { seen: Record<string, string>; tabs: Record<string, object> }
  sc: { cur: Side; models: Map<string, object> }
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
const FOLLOW = { account: 'claude:work' }
const ACCOUNTS = {
  source: SOURCE,
  next: 'claude:work',
  accounts: [account('claude:work')],
  follow: FOLLOW as object,
}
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
    // ADR-0161: sideby keeps a choice when it is made, and says it with the accounts from then on.
    choose: ({ for: _, follow, ...what }) => {
      if (what.read) read = what.read === 'part' ? { read: 'part' } : {}
      else pin = follow ? {} : { pin: what }
      return { ...pin, ...read }
    },
    ...answers,
  }
  let [pin, read]: object[] = [{}, {}]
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
      return name === 'accounts' ? { ...(got as object), ...pin, ...read } : got
    },
    failure: (message: string, _r: unknown, _n: unknown, _s: unknown, code = '') =>
      Object.assign(new Error(message), { code }),
    drawIf: (el: El & { _drawn?: string }, key: string, kids: () => unknown[]) => {
      if (el._drawn === key) return
      el._drawn = key
      el.set([kids()])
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
    toasts: [],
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
    IntersectionObserver: class {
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
  const names = `sideOpen, sideLoad, sideAsk, sideStop, sideModelsLoad, sideChoose, sideAskTyped, sideAttach, sideShoot, sideWhoKids,
    sideTake, sideDraw, sideWho, sideUnread, sideKept, sc,
    sideReopen, sidePast, sideWhoOpen, sideGive, sideKeep, sideKeptLook, sideChoice,
    sideNew, sideFront, sidePiece, askButton, sideHint`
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
    follow: { ...FOLLOW, model: 'sonnet', effort: 'low' },
    accounts: [account('claude:work'), account('grok:main')],
  }
  const own = account('grok:main', { api: true })
  let answer: unknown = refusal('none-signed-in')
  const { p, tab, of } = await page({
    accounts: () => now,
    ask: () => answer,
  })
  p.sideChoose(tab, { account: 'grok:main' })
  await say(p, tab, 'why?')
  assert.equal(of('ask').length, 1)
  await settle()
  assert.match(tab.els.who.textContent, /No account can answer/)
  now = { ...now, accounts: [account('claude:work'), own] }
  await say(p, tab, 'why?')
  assert.deepEqual([of('ask').length, tab.error?.error.code, tab.text], [1, 'who-changed', 'why?'])
  assert.match(tab.els.sees.textContent, /own key/)

  p.sideChoose(tab, { follow: true })
  await settle()
  assert.match(tab.els.who.textContent, /sonnet · Low/)
  now = {
    ...ACCOUNTS,
    accounts: [account('claude:work', { tools: true })],
    follow: { ...FOLLOW, model: 'opus', effort: 'high' },
  }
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
    tools: true,
  })
  for (const [mode, says] of [
    ['auto', /Acts without asking/],
    ['acceptEdits', /Changes files without asking/],
    ['constructor', /^(?!.*without asking)/],
  ] as const) {
    await settle()
    now = { ...now, mode }
    await p.sideWho(p.sc.cur, true).loading
    assert.match(
      p
        .sideWhoKids(tab)
        .map((x) => x?.textContent)
        .join(' '),
      says,
      mode,
    )
  }
  assert.deepEqual([tab.error?.error.code, tab.text], ['who-changed', 'why?'])
})

it('who follows the session or a pin is not named in the question, only what was shown, and a list of models that comes late changes nothing of it (ADR-0161)', async () => {
  const wait = later<unknown>()
  let answer: unknown = Object.assign(refusal('cannot-answer'), { choice: {} })
  let model = 'opus'
  const { p, tab, of } = await page({
    accounts: () => ({ ...ACCOUNTS, follow: { ...FOLLOW, model, effort: 'low' } }),
    models: () => wait.promise,
    ask: () => answer,
  })
  const models = p.sideModelsLoad(p.sc.cur)
  wait.done({ models: [{ id: 'opus', efforts: ['high'] }], efforts: ['high'] })
  await models
  assert.equal(tab.els.who.textContent, 'claude:work · opus · LowFollows session · reads the last part')
  model = 'newer'
  await say(p, tab, 'why?')
  await settle()
  const [sent] = of('ask') as [Record<string, unknown>]
  assert.deepEqual(
    [sent.follow, sent.account, sent.model, sent.effort],
    [true, undefined, undefined, undefined],
  )
  assert.deepEqual([(sent.expect as { model: string }).model, tab.error?.error.code], ['opus', 'who-changed'])
  assert.match(tab.els.who.textContent, /newer/, 'the accounts are read again')
  answer = { chat: { id: 'c1', title: 'Q' }, turn: turnOf('t1', 'answering') }
  await say(p, tab, 'why?')
  assert.equal((of('ask')[1]!.expect as { model: string }).model, 'newer')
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
  p.sideChoose(tab, { account: 'claude:two', model: 'opus', effort: 'high' })
  await settle()
  assert.match(tab.els.who.textContent, /claude:two · opus · High/)
  now = two({ api: true, model: 'own' })
  await say(p, tab, 'why?')
  await settle()
  assert.equal(tab.error?.error.code, 'who-changed')
  assert.match(tab.els.who.textContent, /^claude:two · ownYour choice/)
  await p.sideModelsLoad(p.sc.cur)
  assert.equal(of('models').length, 2)
  answer = { chat: { id: 'c1', title: 'Q' }, turn: turnOf('t1', 'answering') }
  await say(p, tab, 'why?')
  assert.equal(tab.error, null)
  assert.deepEqual(of('ask')[1], {
    question: 'why?',
    session: 's1',
    sessionAccount: 'claude:work',
    remember: false,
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

it('a question answered elsewhere while this one was on its way comes on the screen too, and so do the steps of an answer and what it asks, once (ADR-0150, ADR-0163)', async () => {
  const [one, two, three] = [turnOf('t1', 'done', 'a'), turnOf('t2', 'done', 'b'), turnOf('t3', 'answering')]
  let reply: unknown = refusal('unreadable')
  const { p, tab, of } = await page(
    {
      ask: () => ({ chat: { id: 'c1', title: 'Q', questions: 3 }, turn: three }),
      show: () => ({ chat: chatOf(one, two, three) }),
      reply: () => reply,
    },
    {},
    {
      applySideProgress,
      sideMark: (side: { asking?: boolean }) => (side.asking ? 'asking' : 'busy'),
    },
  )
  tab.id = 'c1'
  p.sideTake(tab, chatOf(one))
  await say(p, tab, 'and?')
  await settle()
  assert.deepEqual(
    tab.turns.map((x) => x.id),
    ['t1', 't2', 't3'],
  )

  const step = (id: string, more = {}) =>
    Object.assign({ id, kind: 'tool', tool: 'Bash', title: `run ${id}`, status: 'done' }, more)
  const piece = (more: object) => p.sidePiece(tab, { turn: 't3', at: 0, text: '', cursor: 'x', ...more })
  const { view } = tab.els
  const click = async (key: string) => {
    view.key(`sc-ask-${key}`).click()
    await settle()
  }
  const ask = { id: 'q1', kind: 'tool', tool: 'Bash', title: 'Run the tests', input: 'pnpm test' }
  piece({ steps: [step('a', { status: 'running' })], ask })
  assert.match(view.textContent, /Q t2.*run a.*It wants to run this command.*pnpm test/)
  p.sideNew(p.sc.cur)
  const { tabs } = (p.sc.cur as Side & { els: { tabs: El } }).els
  const names = tabs.all().map((x) => x.attrs['aria-label'])
  assert.ok(names.includes('Q, Waiting for you'), 'the tab says so while another one is open')
  const row = { ...WORK, side: { answering: 1, asking: true } }
  assert.match(p.askButton(row, '').attrs['aria-label']!, /Side chat: waiting for you$/)
  assert.equal(p.sideHint(row), 'Waiting for you')
  p.sideFront(tab)
  await click('yes')
  assert.match(view.textContent, /did not get through/)
  reply = { taken: true }
  await click('yes')
  assert.deepEqual(of('reply')[1], { chat: 'c1', turn: 't3', ask: 'q1', allow: true })
  piece({ steps: [step('a')], ask })
  assert.doesNotMatch(view.textContent, /wants to/, 'an older piece asks nothing again')

  const options = ['o1', 'o2', 'o3'].map((id, i) => ({ id, label: i ? 'y' : 'x' }))
  const questions = [
    { id: 'q1', question: 'Same?', options },
    { id: 'q2', question: 'Same?', multiSelect: true, options },
  ]
  const type = (at: number, words: string) => {
    const own = view.key(`sc-ask-own-${at}`)
    own.value = words
    for (const fn of own.listeners.input!) fn({})
  }
  piece({ ask: { id: 'q2', kind: 'question', tool: 'AskUserQuestion', title: 'Same?', questions } })
  type(0, 'my own')
  await click('0-1')
  assert.equal(view.key('sc-ask-send').disabled, true, 'not before every question has an answer')
  await click('1-0')
  type(1, 'none of them')
  await click('0-2')
  const shown = (at: number) => [
    [0, 1, 2].filter((j) => view.key(`sc-ask-${at}-${j}`).attrs['aria-pressed'] === 'true'),
    view.key(`sc-ask-own-${at}`).value,
    !view.key('sc-ask-send').disabled,
  ]
  assert.deepEqual(shown(1), [[], 'none of them', true])
  await click('1-1')
  assert.deepEqual(shown(1), [[1], '', true], 'a pick after typing brings no earlier one back')
  await click('1-1')
  assert.deepEqual(shown(1), [[], '', false])
  type(0, 'my own')
  await click('0-2')
  type(1, 'none of them')
  assert.deepEqual(shown(0), [[2], '', true], 'the same one again after typing is picked, not taken back')
  await click('send')
  assert.deepEqual(
    of('reply')[2]!.answers,
    { q1: { options: ['o3'] }, q2: { text: 'none of them' } },
    'what stands there is what goes, by question and option',
  )
  reply = refusal('ask-gone')
  piece({ ask: { ...ask, id: 'q3', tool: 'mcp__files__archive', cut: true } })
  assert.match(view.textContent, /wants to use files: archive.*only the beginning/)
  const shows = of('show').length
  await click('no')
  assert.deepEqual([of('show').length, /wants to/.test(view.textContent)], [shows + 1, false])

  piece({ steps: Array.from({ length: 85 }, (_, i) => step(`s${i}`)), oldest: 's6', stepsLeftOut: 7 })
  const last = () => tab.turns.at(-1) as unknown as { steps: { id: string }[]; stepsLeftOut: number }
  const held = () => last().steps.map((x) => x.id)
  const kept = () => [held().length, held()[0], last().stepsLeftOut]
  assert.deepEqual(kept(), [79, 's6', 7], 'what sideby still keeps, and the count it gives')
  piece({ oldest: 's9', stepsLeftOut: 11 })
  assert.deepEqual(kept(), [76, 's9', 11], 'also when no step comes with it')
  piece({ stepsLeftOut: 87 })
  assert.deepEqual(kept(), [0, undefined, 87])
  piece({ steps: [step('a')], cursor: 'y.1' })
  assert.deepEqual(held(), ['a'], 'all there is takes the place of what stood there')

  piece({
    cursor: 'y.2',
    steps: [step('b', { status: 'denied' }), step('c')],
    end: { status: 'stopped', toolsWhy: 'folder-gone' },
  })
  assert.match(view.textContent, /Took 3 steps.*run b.*Not allowed.*stays done.*folder is gone/)
  assert.doesNotMatch(view.textContent, /run a|run c/)
  view.key('sc-steps-t3').click()
  assert.match(view.textContent, /run a.*run b.*run c/)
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
  const { account: ref, model, effort } = whole
  const now = {
    ...ACCOUNTS,
    accounts,
    whole,
    read: 'whole',
    follow: { account: ref, model, effort } as object,
  }
  let [full, lost, pinned]: [boolean, boolean, object] = [false, false, {}]
  const { p, tab, of } = await page({
    accounts: () => ({ ...now, ...pinned }),
    ask: ({ chat }) =>
      full
        ? refusal('chat-full')
        : { chat: { id: chat ?? `c${of('ask').length}`, title: 'Q', questions: 1 }, turn: failed },
    choose: ({ for: _, follow, ...pin }) => {
      if (lost) return refusal('unreadable')
      pinned = follow ? {} : { pin }
      return pinned
    },
  })
  p.sideChoose(tab, { account: 'grok:main' })
  await settle()
  assert.equal(p.sideChoice(tab)?.read, 'part')
  delete (now as { follow?: object }).follow
  await p.sideWho(p.sc.cur, true).loading
  const follow = p.sideWhoKids(tab).find((x) => x?.attrs['data-key'] === 'sc-follow')!
  assert.equal(follow.disabled, false, 'a pin can be taken back when nobody of the service can answer')
  now.follow = { account: ref, model, effort }
  p.sideChoose(tab, { follow: true })
  await say(p, tab, 'why?')
  tab.els.view.key('sc-part').click()
  await settle()
  const sent = of('ask').map((x) => [x.account, x.model, x.effort, x.read, x.remember, x.rememberRead])
  assert.deepEqual(sent[1], ['claude:work', 'opus-x', 'high', 'part', false, false])
  assert.equal(p.sideChoice(tab)?.a.ref, 'claude:work')
  full = true
  await say(p, tab, 'more?')
  full = false
  for (const how of ['refused', 'saved'] as const) {
    lost = how === 'refused'
    await p.sideWho(p.sc.cur, true).loading
    p.sideChoose(tab, { account: 'grok:main' })
    assert.equal(p.sideChoice(tab)?.a.ref, 'grok:main', 'who is picked after that answers')
    await settle()
    const { a, model } = p.sideChoice(tab)!
    assert.deepEqual([a.ref, model], lost ? ['claude:work', 'opus-x'] : ['grok:main', ''], how)
    if (!lost) break
    pinned = { pin: { account: 'grok:main' } }
    await p.sideWho(p.sc.cur, true).loading
    tab.els.view.key('sc-fresh').click()
    const next = p.sc.cur.front
    assert.deepEqual([next === tab, next.text, of('ask').length], [false, 'more?', 3], 'a click sends it')
    assert.match(next.els.who.textContent, /claude:work · opus-x · High/)
    await p.sideAskTyped(next)
    assert.deepEqual([of('ask')[3]!.account, of('ask')[3]!.model], ['claude:work', 'opus-x'])
    p.sideFront(tab)
    for (const kept of [false, true]) {
      full = true
      await say(p, tab, 'once more?')
      full = false
      lost = !kept
      p.sideChoose(tab, { account: 'grok:main' })
      tab.els.view.key('sc-fresh').click()
      const moved = p.sc.cur.front
      await settle()
      assert.equal(p.sideChoice(moved)?.a.ref, kept ? 'grok:main' : 'claude:work', 'moved while it was saved')
      p.sideFront(tab)
      if (kept) tab.chose = undefined
    }
    lost = true
  }
  tab.els.view.key('sc-part').click()
  await settle()
  const last = of('ask').at(-1)!
  const { account: to } = last.expect as { account: string }
  assert.deepEqual([last.account, last.follow, to, last.read], [undefined, undefined, 'grok:main', 'part'])
})

it('a choice is kept at once and holds in a new tab, a question waits for it, and one that was not kept is taken back (ADR-0161)', async () => {
  let keeping: unknown = null
  const models = { models: [{ id: 'haiku', efforts: ['low'] }], efforts: ['low'] }
  const follow = { ...FOLLOW, model: 'opus', effort: 'high' }
  const toasts: object[] = []
  const { p, tab, of } = await page(
    {
      accounts: () => ({ ...ACCOUNTS, follow }),
      models: () => models,
      choose: () => keeping,
      ask: () => refusal('record-empty'),
    },
    {},
    {
      toasts,
      toast: (_: string, o: object) => toasts.push(o),
      dismiss: (x: object) => toasts.splice(toasts.indexOf(x), 1),
    },
  )
  const saved = later<unknown>()
  keeping = saved.promise
  const pin = { account: 'claude:work', model: 'haiku', effort: 'low' }
  p.sideChoose(tab, pin)
  assert.match(tab.els.who.textContent, /haiku · Low/)
  const ask = say(p, tab, 'why?')
  await settle()
  assert.deepEqual([of('choose'), of('ask').length], [[{ for: 'claude:work', ...pin }], 0])
  saved.done(refusal('unreadable'))
  await ask
  assert.deepEqual([of('ask').length, tab.error?.error.code, tab.text], [0, 'who-changed', 'why?'])
  assert.match(tab.els.who.textContent, /opus · High/)
  assert.equal(toasts.length, 1)
  await say(p, tab, 'why?')
  assert.equal((of('ask').at(-1)!.expect as { model: string }).model, 'opus')
  keeping = { pin }
  p.sideChoose(tab, pin)
  await settle()
  assert.equal(toasts.length, 0, 'the error goes once a later choice was kept')

  const kept = await page({ accounts: () => ({ ...ACCOUNTS, follow }), models: () => models })
  kept.p.sideChoose(kept.tab, pin)
  await settle()
  kept.tab.text = 'x'
  assert.match(kept.p.sideNew(kept.p.sc.cur).els.who.textContent, /haiku · LowYour choice/)
  kept.p.sideChoose(kept.tab, { follow: true })
  await settle()
  assert.match(kept.p.sc.cur.front.els.who.textContent, /opus · HighFollows session/)
})

it('a question goes with its quotes and files beside it, and comes back the same when it was refused (§3.64 items 19 and 21)', async () => {
  const pic = { id: 'f1', name: 'a.png', type: 'image/png' }
  let got = later<object>()
  const up = { sideShrink: async (blob: object) => ({ blob, thumb: 'x' }), sideUpload: () => got.promise }
  const shot = later<object>()
  const box = await page(
    { ask: () => refusal('record-empty'), capture: () => shot.promise, attach: () => ({}) },
    {},
    up,
  )
  await say(box.p, box.tab, 'why?')
  // WHY: some systems name no type; what the bytes are is for the core to say (ADR-0161).
  box.p.sideAttach(box.tab, [new File([new Uint8Array(300_000)], 'a.png')])
  const again = box.p.sideAsk(box.tab, 'why?')
  assert.equal(box.tab.files.length, 1, 'a retry leaves a file on its way')
  await again
  assert.equal(box.tab.text, 'why?')
  await box.p.sideAskTyped(box.tab)
  assert.deepEqual([box.of('ask').length, box.tab.els.go.disabled], [2, true], 'not while it is read')
  got.done(pic)
  await new Promise((done) => setImmediate(done))
  await box.p.sideAskTyped(box.tab)
  assert.deepEqual(box.of('ask')[2]!.files, [{ id: 'f1', name: 'a.png' }])
  assert.deepEqual([box.tab.text, box.tab.files.map((x) => x.id)], ['why?', ['f1']])
  box.tab.els.files
    .all()
    .find((x) => x.attrs.class?.includes('sc-x'))!
    .click()
  assert.deepEqual([box.tab.files, box.tab.error?.files], [[], []], 'what was taken out is not asked again')

  const other = box.p.sideNew(box.p.sc.cur)
  const late = box.p.sideShoot(other)
  const [first] = box.p.sc.cur.tabs as [Tab]
  other.text = 'x'
  await box.p.sideAsk(other, 'x')
  assert.equal(box.of('ask').length, 3, 'not while the user selects an area')
  box.p.sc.cur.tabs = [first]
  got = later()
  shot.done({ file: { ...pic, id: 'f2' } })
  await late
  assert.deepEqual([first.files, box.of('attach').at(-1)], [[], { id: 'f2', drop: true }])

  const taken = later<object>()
  const two = await page({
    ask: () => refusal('chat-full'),
    capture: () => taken.promise,
    attach: () => ({}),
  })
  const files = ['f1', 'f2', 'f3'].map((id) => ({ ...pic, id, key: id, ready: true }))
  two.tab.files = files
  const over = two.p.sideShoot(two.tab)
  two.tab.files = files.concat({ ...pic, id: 'f4', key: 'f4', ready: true })
  taken.done({ file: { ...pic, id: 'f5' } })
  await over
  assert.deepEqual([two.tab.files.length, two.tab.fileNote?.code], [4, 'too-many-files'])
  assert.deepEqual(two.of('attach'), [{ id: 'f5', drop: true }], 'one that is not taken is not kept')
  two.tab.files = files.slice(0, 1)
  await two.p.sideAskTyped(Object.assign(two.tab, { text: 'why?' }))
  two.tab.text = 'edited'
  two.p.sideDraw(two.tab)
  two.tab.els.view.key('sc-fresh').click()
  const next = two.p.sc.cur.front
  const drop = (at: Tab) => {
    two.p.sideFront(at)
    const x = at.els.files.all().find((y) => y.attrs.class?.includes('sc-x'))!
    x.click()
    return [two.tab.files.length, next.files.length, two.of('attach').length]
  }
  assert.deepEqual([two.tab.text, next.text, next.files.map((x) => x.id)], ['edited', 'why?', ['f1']])
  assert.deepEqual(
    [drop(next), drop(two.tab)],
    [
      [1, 0, 1],
      [0, 0, 2],
    ],
    'gone once no side chat holds it',
  )
  const chip = (text: string) => {
    next.els.input.value = text
    two.p.sideFront(next)
    two.p.sideDraw(next)
    return next.els.view.all().find((x) => x.attrs.class?.includes('chip-btn'))!
  }
  assert.equal(chip('my own').disabled, true, 'an example takes the place of no words of the user')
  chip('').click()
  assert.equal(chip(next.text).disabled, false, 'another example can still be chosen')

  const blind = await page({
    accounts: () => ({ ...ACCOUNTS, accounts: [account('claude:work', { images: false })] }),
    ask: () => refusal('record-empty'),
  })
  blind.p.sideTake(
    blind.tab,
    chatOf({
      ...turnOf('t1', 'done', 'yes'),
      unseen: ['old.png'],
      cut: ['log.txt'],
      files: [{ ...pic, type: 'image/png' }],
    }),
  )
  blind.p.sideDraw(blind.tab)
  assert.match(blind.tab.els.pics.textContent, /earlier questions/)
  assert.match(blind.tab.els.view.textContent, /only the beginning of: log\.txt/)
  assert.match(blind.tab.els.view.textContent, /This answer did not see: old\.png/)
  await say(blind.p, blind.tab, 'and?')
  assert.equal(blind.of('ask').length, 1, 'said, and no reason not to ask')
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

it('a side chat that fails behind another one changes nothing about who the other one asks, and goes on with the account and model that failed or with nobody (ADR-0156, ADR-0161)', async () => {
  const whole = { can: true, account: 'claude:work', model: 'opus-x', effort: 'high' }
  let known: object = whole
  let accounts = [account('claude:work'), account('grok:main')]
  const {
    p,
    tab: a,
    of,
  } = await page({
    accounts: () => ({ ...ACCOUNTS, accounts, whole: known, read: 'whole', follow: { ...whole } }),
    ask: ({ session }) => ({
      chat: { id: `c${of('ask').length}`, title: 'Q', questions: 1, session },
      turn: turnOf('t1', 'answering'),
    }),
  })
  await say(p, a, 'why?')
  const b = p.sideNew(p.sc.cur)
  p.sideChoose(b, { account: 'grok:main' })
  known = { ...whole, can: false, why: 'failed' }
  const error = { code: 'whole-failed', message: 'no' }
  const end = { ...turnOf('t1', 'failed'), model: 'opus-x', effort: 'high', error }
  p.sidePiece(a, { turn: 't1', at: 0, text: '', cursor: 'x' })
  Object.assign(a.turns[0]!, end)
  p.sideDraw(a)
  assert.match(b.els.who.textContent, /grok:main/)
  await say(p, b, 'another question')
  const sent = of('ask')[1]!
  assert.equal((sent.expect as { account: string }).account, 'grok:main')
  p.sideChoose(b, { account: 'claude:work', model: 'haiku', effort: 'low' })
  await settle()
  p.sideFront(a)
  assert.match(a.els.who.textContent, /claude:work · opus-x · HighSame as last time/)
  const go = a.els.view.key('sc-part')
  accounts = [account('claude:work', { canAnswer: false }), account('claude:spare'), account('grok:main')]
  await p.sideWho(p.sc.cur, true).loading
  p.sideDraw(a)
  go.click()
  await settle()
  assert.deepEqual([p.sideChoice(a), of('ask').length], [null, 2], 'nobody else answers for it')
  accounts = accounts.slice(1).concat(account('claude:work'))
  await p.sideWho(p.sc.cur, true).loading
  go.click()
  await settle()
  const { account: who, model } = of('ask')[2]!
  assert.deepEqual([who, model], ['claude:work', 'opus-x'])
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
      const file = { key: 'k', id: 'f1', name: 'a.txt', type: 'text/plain', ready: true }
      Object.assign(first, { text, quotes: quotes.map((x) => ({ text: x })), files: [file] })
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
        [to?.text, to?.quotes.map((x) => x.text), to?.files.map((x) => x.id), ss.front === to],
        [asked, [...quotes], ['f1'], true],
        why,
      )
      assert.deepEqual([second.text, second.quotes.length], ['its own', 0], why)
      assert.equal(of('attach').length, 0, why)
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
