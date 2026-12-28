import assert from 'node:assert/strict'
import { chmod, mkdir, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { it } from 'node:test'
import { diffSnapshots, fakeHost, snapshot, withFakeHome } from '../../testing/index.ts'
import { UserError } from '../core/errors.ts'
import type { SideChat, SideEvent, SideTurn } from '../core/sidechat.ts'
import { createRuntime, type Runtime } from '../runtime.ts'
import { createPanelHandler } from './handler.ts'
import { mdBlocks } from './page-logic.ts'
import { type SidePiece, sideChatRoutes } from './sidechat.ts'
import {
  sideAnswerer,
  sideCompany,
  sideCut,
  sideEffort,
  sideJoin,
  sideMark,
  sideMerge,
  sideSame,
  sideTabs,
} from './sidechat-page.ts'

const ID = 'aaaaaaaaaaaaaaaa'
const turn = (over: Partial<SideTurn> = {}): SideTurn => ({
  id: 't1',
  question: 'q',
  askedAt: '2026-12-28T00:00:00Z',
  account: 'claude:work',
  accountLabel: 'work',
  status: 'answering',
  answer: '',
  ...over,
})
const chat = (t: SideTurn): SideChat => ({
  id: ID,
  session: { account: 'claude:work', accountLabel: 'work', family: 'claude', sessionId: 's1', title: 'x' },
  title: 'q',
  createdAt: t.askedAt,
  updatedAt: t.askedAt,
  turns: [t],
})

function panel(getSide: () => Promise<SideChat> = async () => chat(turn())) {
  let on: (ev: SideEvent) => void = () => {}
  const side = sideChatRoutes({
    runtime: async () => ({}) as Runtime,
    core: async () =>
      ({
        askSide: async (_rt: Runtime, _input: unknown, listen: typeof on) => {
          on = listen
          listen({ type: 'start', chat: chat(turn()), turn: turn() })
          return { chat: chat(turn()), turn: turn(), done: new Promise(() => {}) }
        },
        getSide,
      }) as never,
  })
  const wait = (cursor: string, gone = new AbortController().signal) =>
    side.routes['/api/sidechat/wait']!.run({ chats: { [ID]: cursor } }, gone) as Promise<{
      pieces: SidePiece[]
    }>
  return {
    side,
    wait,
    emit: (ev: SideEvent) => on(ev),
    ask: () => side.routes['/api/sidechat/ask']!.run({ question: 'q' }, new AbortController().signal),
  }
}
const delta = (at: number, text: string): SideEvent => ({ type: 'delta', chat: ID, turn: 't1', at, text })

it('gives a page only what it does not hold, from where the answer was written again, and the end once', async () => {
  const p = panel()
  await p.ask()
  p.emit(delta(0, 'It runs '))
  const [a] = (await p.wait('')).pieces
  assert.deepEqual([a!.at, a!.text], [0, 'It runs '])
  const held = p.wait(a!.cursor!)
  p.emit(delta(8, 'the tests'))
  const [b] = (await held).pieces
  assert.deepEqual([b!.at, b!.text], [8, 'the tests'])
  p.emit(delta(3, 'waits'))
  p.emit(delta(8, '.'))
  const [c] = (await p.wait(b!.cursor!)).pieces
  assert.deepEqual([c!.at, c!.text], [3, 'waits.'])
  p.emit({ type: 'end', chat: ID, turn: turn({ status: 'done', answer: 'It waits.' }) })
  const [d] = (await p.wait(c!.cursor!)).pieces
  assert.deepEqual([d!.text, d!.end?.status, d!.end?.length], ['', 'done', 9])
  // WHY: the Panel's timer lets a process end; here nothing else waits.
  const awake = setInterval(() => {}, 100)
  assert.deepEqual((await p.wait('other.7')).pieces[0]!.text, 'It waits.')
  clearInterval(awake)
  assert.deepEqual(p.side.marks()('claude:work', 's1'), { ended: [{ chat: ID, turn: 't1' }] })
})

it('an answer of this Panel that keeps moving is read at once, another process its file once a second, however long the first is (ADR-0150)', async () => {
  const p = panel()
  await p.ask()
  p.emit(delta(0, 'a'))
  const [first] = (await p.wait('')).pieces
  for (let i = 1; i < 150_000; i++) p.emit(delta(i, 'b'))
  const [all] = (await p.wait(first!.cursor!)).pieces
  assert.equal(Math.min(first!.text!.length, all!.at!) + all!.text!.length, 150_000)
  const [late] = (await p.wait(all!.cursor!.replace(/\d+$/, (n) => String(Number(n) - 3)))).pieces
  assert.deepEqual([late!.at, late!.text], [149_997, 'bbb'])

  let reads = 0
  const other = 'b'.repeat(16)
  const two = panel(async () => {
    reads++
    return { ...chat(turn({ id: 't9', answer: 'far' })), id: other }
  })
  await two.ask()
  const cursors: Record<string, string> = { [ID]: '', [other]: '' }
  for (let i = 0; i < 8; i++) {
    two.emit(delta(i, 'c'))
    const { pieces } = (await two.side.routes['/api/sidechat/wait']!.run(
      { chats: cursors },
      new AbortController().signal,
    )) as { pieces: SidePiece[] }
    assert.ok(pieces.some((x) => x.chat === ID))
    for (const x of pieces) cursors[x.chat] = x.cursor!
  }
  assert.ok(cursors[other])
  assert.equal(reads, 1)
})

it('a page without a place in the answer never gets one from before another process went on, and still one read a second (ADR-0150)', async () => {
  const awake = setInterval(() => {}, 100)
  let reads = 0
  let now = chat(turn({ status: 'done', answer: 'one' }))
  const p = panel(async () => {
    reads++
    return now
  })
  assert.equal((await p.wait('')).pieces[0]!.turn, 't1')
  now = { ...now, turns: [...now.turns, turn({ id: 't2', answer: 'two' })] }
  const from = Date.now()
  const both = await Promise.all([p.wait(''), p.wait('other.3')])
  clearInterval(awake)
  assert.deepEqual(
    both.map(({ pieces }) => [pieces[0]!.turn, pieces[0]!.text]),
    [
      ['t2', 'two'],
      ['t2', 'two'],
    ],
  )
  assert.ok(reads <= 3 && Date.now() - from < 3_500, `${reads}`)
})

it('says a chat is gone only when it is, and shows one it cannot read as a problem', async () => {
  const fails = (code: string) => async () => {
    throw new UserError('why', { code })
  }
  assert.deepEqual((await panel(fails('no-chat')).wait('')).pieces, [{ chat: ID, gone: true }])
  assert.deepEqual((await panel(fails('unreadable')).wait('')).pieces, [
    { chat: ID, problem: { code: 'unreadable', message: 'why' } },
  ])
})

it('cuts a streamed answer only where the text before it means the same on its own', () => {
  const text =
    'One\n\n- a\n- b\n\n```ts\nconst a = 1\n\nconst b = 2\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nEnd'
  for (let i = 0; i <= text.length; i++) {
    const cut = sideCut(text.slice(0, i), 0)
    assert.deepEqual(
      [...mdBlocks(text.slice(0, cut)), ...mdBlocks(text.slice(cut))],
      mdBlocks(text),
      `at ${i}`,
    )
  }
  assert.equal(sideCut(text, 0), text.length - 3)
})

it('opens the tabs that were open, any chat that answers, else the newest one', () => {
  const chats = [{ id: 'c' }, { id: 'b', status: 'answering' }, { id: 'a' }]
  assert.deepEqual(sideTabs(chats, undefined), ['c', 'b'])
  assert.deepEqual(sideTabs(chats, ['a', 'x']), ['a', 'b'])
  const ended = [{ chat: 'c', turn: '1' }]
  assert.deepEqual(
    [sideMark({ answering: 1, ended }, {}), sideMark({ ended }, {}), sideMark({ ended }, { c: '1' })],
    ['busy', 'new', ''],
  )
})

it("reads a chat again once another process asked in it, and never takes one server's place in an answer for another's", async () => {
  let now = chat(turn())
  const p = panel(async () => now)
  await p.ask()
  p.emit({ type: 'end', chat: ID, turn: turn({ status: 'done', answer: 'one' }) })
  const [a] = (await p.wait('')).pieces
  now = { ...now, turns: [turn({ status: 'done', answer: 'one' }), turn({ id: 't2', answer: 'two' })] }
  const awake = setInterval(() => {}, 100)
  const [b] = (await p.wait(a!.cursor!)).pieces
  clearInterval(awake)
  assert.deepEqual([a!.turn, b!.turn, b!.text, b!.end], ['t1', 't2', 'two', undefined])

  now = chat(turn({ answer: 'It runs' }))
  const [c] = (await panel(async () => now).wait('')).pieces
  now = chat(turn({ answer: 'It runs the tests.', status: 'done' }))
  const [d] = (await panel(async () => now).wait(c!.cursor!)).pieces
  assert.deepEqual([d!.at, d!.text, d!.end?.status], [0, 'It runs the tests.', 'done'])
})

it('a list brings every chat that answers, also one that was not open before', async () => {
  const ids = ['c', 'b', 'a']
  const chats = ids.map((id) => ({
    ...chat(turn({ status: id === 'b' ? 'answering' : 'done' })),
    id: id.repeat(16),
  }))
  const side = sideChatRoutes({
    runtime: async () => ({}) as Runtime,
    core: async () => ({ listSide: async () => chats }) as never,
  })
  const r = (await side.routes['/api/sidechat/list']!.run(
    { account: 'claude:work', sessionId: 's1', show: ['a'.repeat(16)] },
    new AbortController().signal,
  )) as { open: SideChat[] }
  assert.deepEqual(
    r.open.map((c) => c.id[0]),
    ['b', 'a'],
  )
})

it('a Panel that closes ends only its own answers, and one still getting ready starts none', async () => {
  const signals: AbortSignal[] = []
  let asked = 0
  let ready: (rt: Runtime) => void = () => {}
  const late = new Promise<Runtime>((r) => (ready = r))
  const core = async () =>
    ({
      closeSide: () => assert.fail('ends the answers of every Panel in the process'),
      askSide: async (_rt: Runtime, _i: unknown, _on: unknown, deps: { signal: AbortSignal }) => {
        asked++
        signals.push(deps.signal)
        return { chat: chat(turn()), turn: turn(), done: new Promise(() => {}) }
      },
    }) as never
  const ask = (side: ReturnType<typeof sideChatRoutes>) =>
    side.routes['/api/sidechat/ask']!.run({ question: 'q' }, new AbortController().signal)
  const [a, b, c] = [async () => ({}) as Runtime, async () => ({}) as Runtime, () => late].map((runtime) =>
    sideChatRoutes({ runtime, core }),
  )
  await Promise.all([ask(a!), ask(b!)])
  const waits = assert.rejects(ask(c!), { code: 'interrupted' })
  a!.close()
  c!.close()
  ready({} as Runtime)
  await waits
  assert.deepEqual([asked, signals.map((s) => s.aborted)], [2, [true, false]])
})

it('a read-only Panel starts no Host for a list of models, and changes no file or mode', async () => {
  await withFakeHome(async (h) => {
    await fakeHost(h, 'agy')
    await h.write('.gemini/antigravity-cli/settings.json', '{}')
    const state = h.path('.local/state/sideby')
    await mkdir(join(state, 'sidechat'), { recursive: true })
    await chmod(join(state, 'sidechat'), 0o755)
    let handler: ReturnType<typeof createPanelHandler> | undefined
    const server = createServer((req, res) => void handler?.(req, res))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const host = `127.0.0.1:${(server.address() as AddressInfo).port}`
    handler = createPanelHandler({
      runtime: () => createRuntime({ env: h.env }),
      allowedHosts: [host],
      readOnly: true,
    })
    const post = (path: string, body: object) =>
      fetch(`http://${host}/api/sidechat/${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sideby-token': handler!.token,
          origin: `http://${host}`,
        },
        body: JSON.stringify(body),
      })
    try {
      const before = await snapshot(h.home)
      assert.equal((await post('models', { account: 'agy:main' })).status, 403)
      assert.equal((await post('accounts', { family: 'agy' })).status, 200)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
      assert.equal((await stat(join(state, 'sidechat'))).mode & 0o777, 0o755)
    } finally {
      await new Promise((r) => server.close(r))
    }
  })
})

it('a late list leaves alone what the page did since, and never opens a tab the user closed', () => {
  const now = [
    { id: 'same', rev: 1 },
    { id: 'went on', rev: 3 },
    { id: 'gone', rev: 1 },
    { id: 'new', rev: 1 },
  ]
  assert.deepEqual(
    sideMerge(now, { same: 1, 'went on': 2, gone: 1 }, ['same', 'went on', 'closed', 'other'], ['closed']),
    { take: ['same'], add: ['other'], drop: ['gone'] },
  )
})

it("shows sideby's proposal or a choice made for this very service, and asks nobody the user has not seen", () => {
  const of = (ref: string, over: { api?: boolean; known?: boolean } = {}) => ({
    ref,
    family: ref.split(':')[0]!,
    canAnswer: true,
    ...over,
  })
  const accounts = [of('claude:work'), of('claude:own', { api: true }), of('grok:main')]
  const paused = of('claude:api', { api: true, known: true })
  const work = of('claude:work', { known: true })
  const picks = new Map([[sideCompany(work), { account: 'grok:main' }]])
  const who = (source: typeof work, next?: string) =>
    sideAnswerer({ accounts, source, ...(next ? { next } : {}) }, picks)?.a.ref
  assert.deepEqual(
    [who(work, 'claude:work'), who(paused), who({ ...paused, api: false, known: false })],
    ['grok:main', undefined, undefined],
  )
  const seen = (over = {}) => ({
    a: { ref: 'claude:work' },
    service: 'claude',
    source: 'claude',
    model: 'opus',
    effort: 'low',
    ...over,
  })
  assert.deepEqual(
    [
      sideSame(seen(), seen()),
      sideSame(null, seen()),
      sideSame(null, seen({ service: 'grok' })),
      ...[
        { a: { ref: 'claude:main' } },
        { service: 'api claude:work' },
        { source: 'api claude:work' },
        { model: 'sonnet' },
        { effort: 'high' },
      ].map((x) => sideSame(seen(), seen(x))),
    ],
    [true, true, false, false, false, false, false, false],
  )
  assert.deepEqual(
    [sideEffort(['low', 'high'], 'high'), sideEffort(['medium', 'high'], 'low'), sideEffort([], 'low')],
    ['high', 'medium', ''],
  )
})

it('a chat a list brought before its question was answered for stays one tab, with the place it had', () => {
  const draft = { id: null, turns: [], cursor: '' }
  const listed = { id: ID, turns: [turn({ answer: 'It runs' })], cursor: 'k.3' }
  const j = sideJoin<SideTurn, { id: string | null; turns: SideTurn[]; cursor: string }>(
    [draft, listed],
    draft,
    ID,
    turn(),
  )
  assert.deepEqual([j.tabs, j.twin, j.turns, j.cursor], [[draft], listed, listed.turns, 'k.3'])
  const alone = sideJoin([draft], draft, ID, turn() as never)
  assert.deepEqual([alone.tabs.length, alone.turns.length, alone.cursor], [1, 1, ''])
})

it('a Stop names the turn on screen', async () => {
  const calls: unknown[] = []
  const side = sideChatRoutes({
    runtime: async () => ({}) as Runtime,
    core: async () =>
      ({
        stopSide: async (_rt: Runtime, ...a: unknown[]) => calls.push(a),
      }) as never,
  })
  const run = (name: string, body: object) =>
    side.routes[`/api/sidechat/${name}`]!.run(body as never, new AbortController().signal)
  await run('stop', { chat: ID, turn: 't1' })
  assert.deepEqual(calls, [[ID, 't1']])
})

it('a read that comes back after a newer question was asked here changes nothing of it (ADR-0150)', async () => {
  const awake = setInterval(() => {}, 100)
  let done: (c: SideChat) => void = () => {}
  let reads = 0
  const p = panel(() => (reads++ ? Promise.resolve(chat(turn())) : new Promise((r) => (done = r))))
  const held = p.wait('')
  while (!reads) await new Promise((r) => setImmediate(r))
  const asked = (await p.ask()) as { chat: { questions: number } }
  assert.equal(asked.chat.questions, 1)
  done(chat(turn({ id: 't0', status: 'done', answer: 'old' })))
  assert.equal((await held).pieces[0]!.turn, 't1')
  assert.deepEqual(p.side.marks()('claude:work', 's1'), { answering: 1 })
  p.emit({ type: 'end', chat: ID, turn: turn({ status: 'done', answer: 'new' }) })
  clearInterval(awake)
  assert.deepEqual(p.side.marks()('claude:work', 's1'), { ended: [{ chat: ID, turn: 't1' }] })
})

it('a read that failed after a newer question was asked here says nothing of it (ADR-0150)', async () => {
  const awake = setInterval(() => {}, 100)
  for (const code of ['unreadable', 'no-chat']) {
    let fail: (e: Error) => void = () => {}
    let reads = 0
    const p = panel(() => {
      reads++
      return new Promise((_, no) => (fail = no))
    })
    const held = p.wait('')
    while (!reads) await new Promise((r) => setImmediate(r))
    await p.ask()
    p.emit(delta(0, 'new'))
    fail(new UserError('why', { code }))
    const [piece] = (await held).pieces
    assert.deepEqual([piece!.text, piece!.problem, piece!.gone], ['new', undefined, undefined])
  }
  clearInterval(awake)
})
