import assert from 'node:assert/strict'
import { chmod, mkdir, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { it } from 'node:test'
import { diffSnapshots, fakeHost, snapshot, withFakeHome } from '../../testing/index.ts'
import type { SideChat, SideEvent, SideTurn } from '../core/sidechat.ts'
import { SidechatStore } from '../core/sidechat-store.ts'
import { createRuntime, type Runtime } from '../runtime.ts'
import { createPanelHandler } from './handler.ts'
import { type SidePiece, sideChatRoutes } from './sidechat.ts'
import { sideAnswerer, sideCompany, sideEffort, sideMark, sideSame } from './sidechat-page.ts'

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
  keptRev: 0,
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
  assert.deepEqual((await p.side.marks())('claude:work', 's1'), { ended: [{ chat: ID, turn: 't1' }] })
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
    await fakeHost(h, 'claude', { version: '2.1.358 (Claude Code)' })
    await h.write('.gemini/antigravity-cli/settings.json', '{}')
    const sessionId = '11111111-2222-4333-8444-555555555555'
    await h.write('.claude/settings.json', '{}')
    await h.write('.claude.json', JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com' } }))
    await h.write(
      `.claude/projects/-work-demo/${sessionId}.jsonl`,
      `${JSON.stringify({ type: 'assistant', sessionId, cwd: '/work/demo', version: '2.1.358', timestamp: new Date().toISOString(), requestedModel: 'opus', promptCacheRequested: '1h', message: { role: 'assistant', content: [{ type: 'text', text: 'hi' }] } })}\n`,
    )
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
      const about = { family: 'claude', for: 'claude:main', session: sessionId }
      assert.equal((await post('accounts', about)).status, 200)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
      assert.equal((await stat(join(state, 'sidechat'))).mode & 0o777, 0o755)
    } finally {
      await new Promise((r) => server.close(r))
    }
  })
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
  assert.deepEqual((await p.side.marks())('claude:work', 's1'), { answering: 1 })
  p.emit({ type: 'end', chat: ID, turn: turn({ status: 'done', answer: 'new' }) })
  clearInterval(awake)
  assert.deepEqual((await p.side.marks())('claude:work', 's1'), { ended: [{ chat: ID, turn: 't1' }] })
})

it('a page gets the steps and the ask that are new to it, all of them with a new cursor, and none beside the end (ADR-0163)', async () => {
  const awake = setInterval(() => {}, 100)
  const p = panel()
  await p.ask()
  const step = (id: string, status: 'running' | 'done', title = id): SideEvent => ({
    type: 'step',
    chat: ID,
    turn: 't1',
    step: { id, kind: 'tool', tool: 'Bash', title, status },
    oldest: 's1',
    stepsLeftOut: 0,
  })
  const ask = { id: 'a1', kind: 'tool' as const, tool: 'Bash', title: 'x', input: 'ls' }
  const asks = (x: typeof ask | null): SideEvent => ({ type: 'ask', chat: ID, turn: 't1', ask: x })
  const ids = (x: SidePiece) => x.steps?.map((s) => `${s.id} ${s.status}`)
  p.emit(delta(0, 'Let me look.'))
  p.emit(step('s1', 'running'))
  const [a] = (await p.wait('')).pieces
  assert.deepEqual([a!.text, ids(a!), a!.ask], ['Let me look.', ['s1 running'], null])
  const held = p.wait(a!.cursor!)
  p.emit(step('s2', 'running'))
  const [b] = (await held).pieces
  assert.deepEqual([b!.at, b!.text, ids(b!), 'ask' in b!], [12, '', ['s2 running'], false])
  assert.deepEqual([b!.oldest, b!.stepsLeftOut], ['s1', 0])
  p.emit(delta(0, ''))
  p.emit(step('s1', 'done'))
  p.emit(asks(ask))
  const [c] = (await p.wait(b!.cursor!)).pieces
  assert.deepEqual([c!.at, c!.text, ids(c!), c!.ask], [0, '', ['s1 done'], ask])
  assert.deepEqual((await p.side.marks())('claude:work', 's1'), { answering: 1, asking: true })
  const [again] = (await p.wait('other.3')).pieces
  assert.deepEqual([ids(again!), again!.ask], [['s1 done', 's2 running'], ask])
  p.emit(asks(null))
  const [d] = (await p.wait(c!.cursor!)).pieces
  assert.deepEqual([d!.ask, d!.steps], [null, undefined])
  // WHY: the first step was dropped where they are kept, so a page that comes new must not get it.
  p.emit({ ...step('s3', 'done'), oldest: 's2', stepsLeftOut: 1 } as SideEvent)
  const [e2] = (await p.wait('other.4')).pieces
  assert.deepEqual([ids(e2!), e2!.oldest, e2!.stepsLeftOut], [['s2 running', 's3 done'], 's2', 1])
  // WHY: a step can make others go, or itself, and leave nothing new to show.
  p.emit({ type: 'step', chat: ID, turn: 't1', oldest: 's3', stepsLeftOut: 2 })
  const [e3] = (await p.wait(e2!.cursor!)).pieces
  assert.deepEqual([e3!.steps, e3!.oldest, e3!.stepsLeftOut], [undefined, 's3', 2])
  const kept = (id: string) => ({
    id,
    kind: 'tool' as const,
    tool: 'Bash',
    title: id,
    status: 'done' as const,
  })
  let now = chat(turn({ steps: [kept('s1'), kept('s2')] }))
  const other = panel(async () => now)
  const [f] = (await other.wait('')).pieces
  now = chat(turn({ steps: [kept('s2')], stepsLeftOut: 1 }))
  const [g] = (await other.wait(f!.cursor!)).pieces
  assert.deepEqual([ids(f!), f!.oldest, f!.stepsLeftOut], [['s1 done', 's2 done'], 's1', 0])
  assert.deepEqual([g!.steps, g!.oldest, g!.stepsLeftOut], [undefined, 's2', 1])
  p.emit({ type: 'end', chat: ID, turn: turn({ status: 'done', answer: 'Done.', steps: [] }) })
  const [e] = (await p.wait(d!.cursor!)).pieces
  clearInterval(awake)
  assert.deepEqual([e!.text, e!.end?.status, e!.end?.steps, 'ask' in e!], ['Done.', 'done', [], false])
})

it('a session whose answer another process writes is marked while it waits for its user (ADR-0163)', async () => {
  await withFakeHome(async (h) => {
    const rt = await createRuntime({ env: h.env })
    const st = new SidechatStore(rt.paths.stateDir)
    const waits = { ...chat(turn({ id: 'aaaaaaaa' })), id: 'bbbbbbbbbbbbbbbb' }
    await st.update(waits.id, () => waits)
    const ask = { id: 'bbbbbbbb', kind: 'tool' as const, tool: 'Bash', title: 'x', input: 'ls' }
    await st.writeAsk(waits.id, { turn: 'aaaaaaaa', answer: '', ask })
    const side = sideChatRoutes({ runtime: async () => rt })
    assert.equal(sideMark((await side.marks())('claude:work', 's1'), {}), 'asking')
    await st.writeAsk(waits.id, { turn: 'aaaaaaaa', answer: '' })
    assert.equal((await side.marks())('claude:work', 's1'), undefined)
  })
})
