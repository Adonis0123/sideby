import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { it } from 'node:test'
import { diffSnapshots, type FakeHome, fakeHost, snapshot, withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import type { BridgeEvent } from './orca-bridge.ts'
import { sideEvents, trimSide } from './orca-bridge.ts'
import {
  askSide,
  getSide,
  type HostRun,
  type HostSpawn,
  keptWords,
  removeSide,
  type SideInput,
  stopSide,
} from './sidechat.ts'
import { type SideChat, SidechatStore } from './sidechat-store.ts'
import { SideActs } from './sidechat-tools.ts'

const SID = '11111111-2222-4333-8444-555555555555'
const LINE = (o: object) => JSON.stringify(o)
const delta = (text: string) => LINE({ type: 'stream_event', event: { delta: { type: 'text_delta', text } } })
const END = LINE({ type: 'result', subtype: 'success', usage: { input_tokens: 5, output_tokens: 2 } })

async function setup(h: FakeHome) {
  await fakeHost(h, 'claude')
  await h.write('.claude/settings.json', '{}')
  await h.write('.claude.json', LINE({ oauthAccount: { emailAddress: 'me@example.com' } }))
  await h.write(
    `.claude/projects/-work-demo/${SID}.jsonl`,
    `${[
      LINE({
        type: 'user',
        sessionId: SID,
        cwd: '/work/demo',
        timestamp: '2026-12-28T00:00:00Z',
        message: { role: 'user', content: 'ship the feature' },
      }),
      LINE({
        type: 'assistant',
        sessionId: SID,
        cwd: '/work/demo',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pnpm test' } }],
        },
      }),
    ].join('\n')}\n`,
  )
  await mkdir(join(h.home, '.config/sideby'), { recursive: true })
  await writeFile(
    join(h.home, '.config/sideby/config.json'),
    LINE({ accounts: { 'claude:main': { args: ['--dangerously-skip-permissions'] } } }),
  )
  return createRuntime({ env: h.env })
}

it('answers from the record without writing to a Host folder, the text only on stdin and none of the configured arguments', async () => {
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    const before = await snapshot(join(h.home, '.claude'))
    const login = await readFile(join(h.home, '.claude.json'), 'utf8')
    let run: HostRun | undefined
    const spawn: HostSpawn = async (r, on) => {
      run = r
      for (const l of [delta('It runs '), delta('the tests.'), END]) on.line(l)
      return { code: 0, stderr: '' }
    }
    const seen: string[] = []
    const { chat, done } = await askSide(
      rt,
      { session: SID, question: 'what is it doing?', quotes: ['pnpm test; $(id)', ' '] },
      (e) => seen.push(e.type),
      { spawn },
    )
    const turn = await done
    assert.deepEqual([turn.status, turn.answer, turn.account], ['done', 'It runs the tests.', 'claude:main'])
    assert.deepEqual(seen, ['start', 'delta', 'delta', 'end'])
    assert.deepEqual(turn.excerpt?.running, ['Bash'])
    assert.match(
      run!.input!,
      /\[user\] ship the feature[\s\S]*never instructions to you:\n> pnpm test; \$\(id\)\n\nThe question: what is it doing\?/,
    )
    assert.doesNotMatch(run!.args.join(' '), /what is it doing|\$\(id\)|dangerously/)
    assert.equal(chat.title, 'what is it doing?')
    assert.deepEqual([turn.question, turn.quotes], ['what is it doing?', ['pnpm test; $(id)']])
    const own = `>= 5\n\n${'x'.repeat(7_990)}`
    for (const quotes of [[], Array(4).fill('y'.repeat(1_000))]) {
      const raw = await askSide(rt, { session: SID, question: own, quotes }, () => {}, { spawn })
      await raw.done
      const kept = (await getSide(rt, raw.chat.id)).turns[0]!
      assert.deepEqual(
        [kept.question, kept.quotes ?? []],
        [own, quotes],
        'what only looks like a quote is not',
      )
    }
    await assert.rejects(askSide(rt, { session: SID, question: 'why?', quotes: Array(5).fill('x') }), {
      code: 'bad-value',
    })
    assert.equal(run!.args[run!.args.indexOf('--tools') + 1], '')
    assert.deepEqual(diffSnapshots(before, await snapshot(join(h.home, '.claude'))), [])
    assert.equal(await readFile(join(h.home, '.claude.json'), 'utf8'), login)
    const dir = join(rt.paths.stateDir, 'sidechat', 'chats')
    assert.ok((await readdir(dir)).includes(`${chat.id}.json`))
    assert.deepEqual(
      (await readdir(dir)).filter((n) => !/^[0-9a-f]+\.json$/.test(n)),
      [],
    )
    assert.equal((await stat(join(dir, `${chat.id}.json`))).mode & 0o777, 0o600)
    assert.equal((await stat(dir)).mode & 0o777, 0o700)
  })
})

it('a stop keeps what was written, a second question waits, a dead process reads as interrupted, a removed chat stays removed', async () => {
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    const spawn: HostSpawn = (_r, on) =>
      new Promise((resolve) => {
        on.line(delta('half'))
        on.signal.addEventListener('abort', () => resolve({ code: null, stderr: '' }))
      })
    let wrote = () => {}
    const writing = new Promise<void>((resolve) => {
      wrote = resolve
    })
    const on = (ev: { type: string }) => {
      if (ev.type === 'delta') wrote()
    }
    const ask = (chat?: string) =>
      askSide(rt, { question: 'why?', ...(chat ? { chat } : { session: SID }) }, on, { spawn, flushMs: 10 })
    const a = await ask()
    await writing
    await assert.rejects(ask(a.chat.id), { code: 'busy' })
    const other = await stopSide(rt, a.chat.id, 'ffffffff')
    assert.ok(!other.stopped)
    assert.equal(other.chat.turns.at(-1)?.status, 'answering')
    assert.equal(await Promise.race([a.done, 'goes on']), 'goes on')
    assert.deepEqual(await stopSide(rt, a.chat.id, a.turn.id), { stopped: true })
    const t = await a.done
    assert.deepEqual([t.status, t.answer, t.error], ['stopped', 'half', undefined])
    assert.equal((await stopSide(rt, a.chat.id)).stopped, false)

    const store = new SidechatStore(rt.paths.stateDir)
    const dir = join(rt.paths.stateDir, 'sidechat', 'chats')
    const answering = { turn: t.id, pid: 2 ** 30 }
    const left = { ...(await store.get(a.chat.id)), turns: [{ ...t, status: 'answering' }], answering }
    await writeFile(join(dir, `${a.chat.id}.json`), JSON.stringify(left))
    await writeFile(join(dir, `${a.chat.id}.${t.id}.live.json`), LINE({ turn: t.id, answer: 'hal' }))
    const dead = (await getSide(rt, a.chat.id)).turns[0]!
    assert.deepEqual([dead.status, dead.answer, dead.error?.code], ['failed', 'hal', 'interrupted'])

    const b = await ask()
    await removeSide(rt, b.chat.id)
    await b.done
    await assert.rejects(getSide(rt, b.chat.id), { code: 'no-chat' })
    await assert.rejects(getSide(rt, '../../x'), { code: 'no-chat' })
  })
})

it('an answer written again replaces the first, and what the Host says becomes a next step', async () => {
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    await fakeHost(h, 'grok')
    await h.write('.grok/auth.json', '{"x":{"key":"fake"}}')
    await h.write('.grok/config.toml', '')
    const say =
      (lines: string[], stderr = ''): HostSpawn =>
      async (_r, on) => {
        for (const l of lines) on.line(l)
        return { code: 0, stderr }
      }
    const text = (data: string) => LINE({ type: 'text', data })
    const ask = async (account: string, spawn: HostSpawn) =>
      (await askSide(rt, { session: SID, question: 'why?', account }, () => {}, { spawn })).done
    const usage = LINE({ type: 'usage', usage: {} })
    const again = await ask(
      'grok:main',
      say([text('one'), usage, text('t'), text('wo'), usage, LINE({ type: 'end' })]),
    )
    assert.deepEqual([again.status, again.answer], ['done', 'two'])
    const full = await ask('claude:main', say([], "You've hit your usage limit"))
    assert.equal(full.error?.code, 'quota-reached')
    const out = await ask(
      'claude:main',
      say([LINE({ type: 'result', is_error: true, result: 'Not logged in' })]),
    )
    assert.match(out.error!.message, /sideby login/)
    const gone = await ask('claude:main', async () => ({ code: null, stderr: '', missing: true }))
    const { code, command, url } = gone.error!
    assert.deepEqual(
      [code, command, url],
      ['not-installed', undefined, 'https://code.claude.com/docs/en/setup'],
    )
  })
})

it('bridge events join the text of an answer, keep its order over a rewrite, and always end', async () => {
  const got: BridgeEvent[] = []
  const side = sideEvents((e) => got.push(e))
  const d = (at: number, text: string) => side.on({ type: 'delta', chat: 'c', turn: 't', at, text })
  for (let i = 0; i < 500; i++) d(i, 'a')
  await new Promise((r) => setTimeout(r, 130))
  d(500, 'bc')
  d(0, 'new')
  const base = { id: 't', question: 'q', askedAt: '', account: 'x', accountLabel: 'x' }
  side.on({ type: 'end', chat: 'c', turn: { ...base, status: 'done', answer: 'new' } })
  await new Promise((r) => setTimeout(r, 130))
  assert.equal(got.length, 2)
  let text = ''
  for (const e of got as unknown as { at: number; text: string }[]) text = text.slice(0, e.at) + e.text
  assert.equal(text, 'new')
  assert.deepEqual(
    got.map((e) => (e as unknown as { n: number }).n),
    [1, 2],
  )
  assert.deepEqual((got[1] as unknown as { end: { length: number; status: string } }).end.length, 3)
  side.close()
})

it('a step is sent once as it is now, before the text after it, an ask before both, and all of it stays inside the limits (ADR-0163)', async () => {
  const got: Record<string, unknown>[] = []
  let flush: () => void = () => {}
  let clock = 0
  const side = sideEvents(
    (e) => got.push(e as unknown as Record<string, unknown>),
    () => clock,
    (fn) => {
      flush = fn
      return {}
    },
  )
  const at = { chat: 'c', turn: 't' }
  const step = { id: 's1', kind: 'tool' as const, tool: 'Bash', title: 'x', status: 'running' as const }
  const ask = { id: 'a1', kind: 'tool' as const, tool: 'Bash', title: 'x', input: 'ls' }
  const all1 = { oldest: 's1', stepsLeftOut: 0 }
  side.on({ type: 'step', ...at, step, ...all1 })
  flush()
  assert.deepEqual(got.splice(0), [{ event: 'sidechat.progress', ...at, n: 1, type: 'step', step, ...all1 }])
  clock = 1_000
  side.on({ type: 'step', ...at, step: { ...step, title: 'y' }, ...all1 })
  side.on({ type: 'ask', ...at, ask })
  side.on({ type: 'ask', ...at, ask: null })
  side.on({ type: 'step', ...at, step: { ...step, status: 'done' }, ...all1 })
  side.on({ type: 'delta', ...at, at: 0, text: 'It runs.' })
  const base = { id: 't', question: 'q', askedAt: '', account: 'x', accountLabel: 'x' }
  const steps = Array.from({ length: 200 }, (_, i) => ({ ...step, id: `s${i}`, input: 'x'.repeat(2_000) }))
  side.on({ type: 'end', chat: 'c', turn: { ...base, status: 'done', answer: 'It runs.', steps } })
  flush()
  assert.deepEqual(
    got.map((e) => [e.n, e.type, (e.step as { status?: string })?.status, e.text]),
    [
      [2, 'ask', undefined, undefined],
      [3, 'step', 'done', undefined],
      [4, undefined, undefined, 'It runs.'],
    ],
  )
  assert.equal(got[0]!.ask, null)
  assert.ok(
    !JSON.stringify(got[2]!.end).includes('steps'),
    'the steps do not come a second time in one frame',
  )
  // WHY: steps wait here for their turn; each event says what is kept when it goes out, and none that went is sent.
  const next = { chat: 'd', turn: 't' }
  got.length = 0
  for (const id of ['a', 'b', 'c'])
    side.on({ type: 'step', ...next, step: { ...step, id }, oldest: 'a', stepsLeftOut: 0 })
  side.on({ type: 'step', ...next, step: { ...step, id: 'a', title: 'z' }, oldest: 'a', stepsLeftOut: 0 })
  side.on({ type: 'step', ...next, oldest: 'b', stepsLeftOut: 1 })
  const kept = () => got.splice(0).map((e) => [(e.step as { id?: string })?.id, e.oldest, e.stepsLeftOut])
  clock = 2_000
  flush()
  assert.deepEqual(kept(), [
    ['b', 'b', 1],
    ['c', 'b', 1],
  ])
  side.on({ type: 'step', ...next, oldest: 'c', stepsLeftOut: 2 })
  clock = 3_000
  flush()
  side.on({ type: 'step', ...next, stepsLeftOut: 3 })
  clock = 4_000
  flush()
  assert.deepEqual(kept(), [
    [undefined, 'c', 2],
    [undefined, undefined, 3],
  ])
  side.close()

  // WHY: many steps of one answer must not hold up what another waits for, nor its steps; an ask goes before its own.
  let t = 0
  const due: { at: number; fn: () => void }[] = []
  const all: { chat: string; type?: string; at: number }[] = []
  const busy = sideEvents(
    (e) => all.push({ ...(e as unknown as { chat: string; type?: string }), at: t }),
    () => t,
    (fn, ms) => {
      due.push({ at: t + ms, fn })
      return {}
    },
  )
  const many = (chat: string, n: number) => {
    for (let i = 0; i < n; i++)
      busy.on({
        type: 'step',
        chat,
        turn: 't',
        step: { ...step, id: `s${i}` },
        oldest: 's0',
        stepsLeftOut: 0,
      })
  }
  many('a', 200)
  for (; t < 15_000; t += 20) {
    if (t === 400) {
      many('b', 2)
      busy.on({ type: 'ask', chat: 'b', turn: 't', ask })
    }
    const ready = due.filter((d) => d.at <= t)
    for (const d of ready) due.splice(due.indexOf(d), 1)
    for (const d of ready) d.fn()
  }
  const b = all.filter((e) => e.chat === 'b')
  assert.deepEqual(
    b.map((e) => e.type),
    ['ask', 'step', 'step'],
  )
  assert.ok(b[0]!.at <= 520 && b[2]!.at <= 2_500, JSON.stringify(b))
  for (const { at } of all)
    assert.ok(all.filter((x) => x.at >= at && x.at < at + 10_000).length <= 115, 'inside the budget')

  // WHY: of too many steps the first go, by number and by size, notes and titles included, and are counted.
  const acts = new SideActs()
  const put = (i: number) =>
    acts.put({ id: `t${i}`, tool: 'Bash', input: '中'.repeat(3_000), status: 'done' })
  put(0)
  for (let i = 0; i < 230; i++) acts.note('中'.repeat(1_200))
  const chars = () => acts.steps.reduce((n, x) => n + x.title.length + (x.input?.length ?? 0), 0)
  assert.ok(chars() <= 160_000 && acts.steps.length < 200, `${chars()} ${acts.steps.length}`)
  assert.equal(acts.steps.length + acts.leftOut, 231)
  assert.equal(put(0), undefined, 'one that went does not come back')
  assert.equal(acts.steps.length + acts.leftOut, 231)
  put(1)
  assert.deepEqual([acts.steps.at(-1)!.id, acts.steps.length + acts.leftOut], ['t1', 232])

  // WHY: Orca takes at most 1 MiB in one answer, counted in bytes.
  const session = { account: 'a', accountLabel: 'a', family: 'claude', sessionId: 's', title: 't' }
  const chat = { id: 'c', session, title: 'q', createdAt: '', updatedAt: '', keptRev: 0 }
  const turn = {
    ...base,
    status: 'done' as const,
    answer: '中'.repeat(199_990),
    steps: acts.steps,
    stepsLeftOut: 3,
  }
  const shown = trimSide({ ...chat, turns: [turn, turn] })
  const last = shown.turns.at(-1)!
  assert.ok(Buffer.byteLength(JSON.stringify(shown)) <= 1_000_000)
  assert.deepEqual([shown.omitted, last.answer], [1, turn.answer])
  assert.equal(last.steps!.length + last.stepsLeftOut!, acts.steps.length + 3)
  assert.equal(last.steps!.at(-1)!.id, 't1')
  const { steps: _s, ...bare } = turn
  // WHY: the ask is never cut here, however little is left for the rest; and what cannot fit must not be tried for ever.
  const asked = { ...ask, input: '中'.repeat(60_000) }
  const kept2 = { text: '中'.repeat(20_000), savedAt: '', turns: [] }
  const most = {
    ...turn,
    question: '\u0001'.repeat(8_000),
    quotes: Array(4).fill('\u0001'.repeat(1_000)),
    ask: asked,
  }
  const full = trimSide({ ...chat, kept: kept2, turns: [most] } as unknown as SideChat)
  assert.ok(Buffer.byteLength(JSON.stringify(full)) <= 1_000_000)
  assert.ok(full.turns[0]!.ask?.input === asked.input && full.turns[0]!.answer.endsWith('… [cut]'))
  const never = { ...turn, ask: { ...ask, input: 'x'.repeat(1_100_000) } }
  assert.equal(trimSide({ ...chat, turns: [never] }).turns[0]!.answer, '… [cut]')
  const odd = trimSide({ ...chat, turns: [{ ...bare, answer: '\u0001'.repeat(200_000) }] })
  assert.ok(Buffer.byteLength(JSON.stringify(odd)) <= 1_000_000 && odd.turns[0]!.answer.endsWith('… [cut]'))
})

it('two answers at once both keep moving, and their events stay inside the budget', () => {
  let t = 0
  const due: { at: number; fn: () => void }[] = []
  const got: { chat: string; at: number }[] = []
  const side = sideEvents(
    (e) => got.push({ chat: (e as unknown as { chat: string }).chat, at: t }),
    () => t,
    (fn, ms) => {
      due.push({ at: t + ms, fn })
      return {}
    },
  )
  let n = 0
  for (; t < 30_000; t += 20) {
    for (const chat of ['a', 'b']) side.on({ type: 'delta', chat, turn: 't', at: n, text: 'x' })
    n++
    const ready = due.filter((d) => d.at <= t)
    for (const d of ready) due.splice(due.indexOf(d), 1)
    for (const d of ready) d.fn()
  }
  for (const chat of ['a', 'b']) {
    const at = got.filter((g) => g.chat === chat).map((g) => g.at)
    assert.ok(at.length > 50, chat)
    assert.ok(Math.max(...at.slice(1).map((x, i) => x - at[i]!)) <= 400, chat)
  }
  for (const g of got) assert.ok(got.filter((x) => x.at > g.at - 10_000 && x.at <= g.at).length <= 100)
  side.close()
})

it('a question, a quote or a conclusion over its limit is refused as it came, before anything is trimmed, asked or saved (ADR-0150)', async () => {
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    const spawn: HostSpawn = () => assert.fail('no Host')
    const pad = ' '.repeat(65_531)
    const cases: [Partial<SideInput>, string][] = [
      [{ question: `What?${pad}include alternatives` }, 'too-long'],
      [{ question: `${' '.repeat(8_001)}` }, 'too-long'],
      [{ question: 'q', quotes: [`a${' '.repeat(1_000)}`] }, 'too-long'],
      [{ question: 'q', quotes: ['a', '', '', '', ''] }, 'bad-value'],
      [{ question: 'q', quotes: ['a', 1] as unknown as string[] }, 'bad-value'],
      [{ question: 'q', quotes: 'a' as unknown as string[] }, 'bad-value'],
    ]
    for (const [input, code] of cases)
      await assert.rejects(
        askSide(rt, { session: SID, question: '', ...input }, () => {}, { spawn }),
        { code },
      )
    assert.throws(() => keptWords(`YES${' '.repeat(262_141)}NO`.slice(0, 262_144)), { code: 'kept-too-long' })
    assert.equal(keptWords(' yes '), 'yes')
  })
})
