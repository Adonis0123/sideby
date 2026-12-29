import assert from 'node:assert/strict'
import { appendFile, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { it } from 'node:test'
import { diffSnapshots, type FakeHome, fakeHost, snapshot, withFakeHome } from '../../testing/index.ts'
import { wholeTried } from '../families/sidechat.ts'
import { createRuntime, type Runtime } from '../runtime.ts'
import {
  askSide,
  chooseSide,
  getSide,
  type HostRun,
  type HostSpawn,
  listSide,
  type SideDeps,
  type SideEvent,
  type SideInput,
  sideAccounts,
  stopSide,
} from './sidechat.ts'
import { SidechatStore } from './sidechat-store.ts'

const SID = '11111111-2222-4333-8444-555555555555'
const RECORD = `.claude/projects/-work-demo/${SID}.jsonl`
const line = (o: object) => JSON.stringify(o)
const request = (over: object = {}) =>
  line({
    type: 'assistant',
    sessionId: SID,
    cwd: '/work/demo',
    version: '2.1.358',
    timestamp: new Date(Date.now() - 60_000).toISOString(),
    requestedModel: 'claude-opus-5-6',
    promptCacheRequested: '1h',
    effort: 'high',
    message: {
      role: 'assistant',
      content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pnpm test' } }],
    },
    ...over,
  })

async function setup(h: FakeHome, over?: object, installed = '2.1.358 (Claude Code)'): Promise<Runtime> {
  await fakeHost(h, 'claude', { version: installed })
  const login = line({ oauthAccount: { emailAddress: 'me@example.com' } })
  await h.write('.claude/settings.json', '{}')
  await h.write('.claude.json', login)
  await h.write('.claude-work/settings.json', '{}')
  await h.write('.claude-work/.claude.json', login)
  const asked = { type: 'user', sessionId: SID, message: { role: 'user', content: 'ship it' } }
  await h.write(RECORD, `${line(asked)}\n${request(over)}\n`)
  return createRuntime({ env: h.env })
}

const armed = line({
  type: 'system',
  subtype: 'hook_response',
  hook_event: 'UserPromptSubmit',
  outcome: 'success',
})
const starts = (id: string) =>
  line({ type: 'stream_event', event: { type: 'message_start', message: { id } } })
const says = (text: string) => line({ type: 'stream_event', event: { delta: { type: 'text_delta', text } } })
const gives = (refused: boolean) =>
  line({
    type: 'user',
    message: { content: [{ type: 'tool_result', content: 'x', ...(refused ? { is_error: true } : {}) }] },
  })
const ends = (cached: number) =>
  line({
    type: 'result',
    subtype: 'success',
    usage: {
      input_tokens: 2,
      cache_read_input_tokens: cached,
      cache_creation_input_tokens: 1_000,
      output_tokens: 9,
    },
  })
const good = [
  armed,
  starts('m1'),
  says('Let me look.'),
  gives(true),
  starts('m2'),
  says('Tests.'),
  ends(50_000),
]

async function askAll(rt: Runtime, lines: string[], input: Partial<SideInput> = {}, live?: SideDeps['live']) {
  const runs: HostRun[] = []
  const said: SideEvent[] = []
  const spawn: HostSpawn = async (run, on) => {
    runs.push(run)
    for (const l of lines) on.line(l)
    return { code: 0, stderr: '' }
  }
  const { chat, done } = await askSide(
    rt,
    { session: SID, question: 'what runs?', ...input },
    (ev) => said.push(ev),
    {
      spawn,
      ...(live ? { live } : {}),
    },
  )
  return { chat, turn: await done, runs, said }
}
const ask = async (...given: Parameters<typeof askAll>) => {
  const got = await askAll(...given)
  return { ...got, forked: got.runs[0]!.args.includes('--fork-session') }
}

it("a fork answers with the session's own Account and model, every tool refused, and changes no byte of the Account (ADR-0156)", async () => {
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    const before = await snapshot(h.home)
    const session = { account: 'claude:main', accountLabel: 'claude', family: 'claude', sessionId: SID }
    const busy = { ...session, title: 'ship it', transcript: join(h.home, RECORD), status: 'busy' }
    const { turn, runs, forked } = await ask(rt, good, {}, [busy] as unknown as SideDeps['live'])
    assert.ok(forked)
    assert.deepEqual(
      [turn.status, turn.answer, turn.read, turn.account, turn.model, turn.effort, turn.usage?.cachedTokens],
      ['done', 'Tests.', 'whole', 'claude:main', 'claude-opus-5-6', 'high', 50_000],
    )
    const { args, input } = runs[0]!
    const of = (flag: string) => args[args.indexOf(flag) + 1]
    assert.equal(of('--resume'), join(h.home, RECORD))
    assert.deepEqual([of('--setting-sources'), of('--permission-mode')], ['', 'dontAsk'])
    assert.ok(args.includes('--no-session-persistence') && !args.includes('--tools'))
    assert.equal(JSON.parse(of('--settings')!).hooks.PreToolUse[0].matcher, '*')
    assert.match(input!, /Bash is still running there[\s\S]*The question: what runs\?/)
    assert.doesNotMatch(args.join(' '), /what runs/)
    const moved = diffSnapshots(before, await snapshot(h.home)).filter(
      (x) => !JSON.stringify(x).includes('.local'),
    )
    assert.deepEqual(moved, [])
  })
})

it('the excerpt answers when Account, model, version or cache are not the ones a fork needs, or the user chose it (ADR-0156)', async () => {
  const hour = new Date(Date.now() - 3_500_000).toISOString()
  const cases: [string, object | undefined, string | undefined, Partial<SideInput>][] = [
    ['another Account', undefined, undefined, { account: 'claude:work', read: 'whole' }],
    ['another model', undefined, undefined, { model: 'sonnet', read: 'whole' }],
    ['a record of another version', { version: '2.2.0' }, undefined, { read: 'whole' }],
    ['another installed version', undefined, '2.2.0 (Claude Code)', { read: 'whole' }],
    ['a cache that is gone', { timestamp: hour }, undefined, { read: 'whole' }],
    ['a record that does not say', { promptCacheRequested: undefined }, undefined, { read: 'whole' }],
    ['the user chose the last part', undefined, undefined, { read: 'part' }],
  ]
  for (const [why, record, installed, input] of cases)
    await withFakeHome(async (h) => {
      const { turn, forked } = await ask(await setup(h, record, installed), good, input)
      assert.deepEqual([forked, turn.read, turn.status], [false, 'part', 'done'], why)
      if (why === 'a cache that is gone') assert.equal(turn.model, 'claude-opus-5-6', 'who answers stays')
    })
})

it('a fork that could act, or whose hooks did not report, is ended with nothing kept, and the next question takes the excerpt (ADR-0156)', async () => {
  const bad = {
    'a tool gave a result': [armed, starts('m1'), says('Reading.'), gives(false), says('secret'), ends(9)],
    'no report of the hooks': [starts('m1'), says('Hi'), ends(50_000)],
  }
  for (const [why, lines] of Object.entries(bad))
    await withFakeHome(async (h) => {
      const rt = await setup(h)
      const { turn, runs } = await ask(rt, lines)
      assert.deepEqual([turn.status, turn.answer, turn.error?.code], ['failed', '', 'whole-failed'], why)
      assert.equal(runs.length, 1, 'never asked again by itself')
      assert.equal((await ask(rt, good, { read: 'whole' })).forked, false)
      const { whole, read } = await sideAccounts(rt, { for: 'claude:main', session: SID })
      assert.deepEqual([whole?.can, whole?.why, read], [false, 'failed', 'part'])
    })
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    assert.ok((await ask(rt, [...good.slice(0, -1), ends(10)])).forked)
    assert.equal(
      (await ask(rt, good)).forked,
      false,
      'one that paid for the whole conversation is not repeated',
    )
  })
})

it('the choice of how much is read is remembered, and picking who answers does not change it (ADR-0156, ADR-0161)', async () => {
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    const now = async () => (await sideAccounts(rt, { for: 'claude:main', session: SID })).read
    assert.equal(await now(), 'whole')
    await ask(rt, good, { read: 'part', rememberRead: false, remember: false })
    assert.equal(await now(), 'whole', 'what was only shown is not remembered')
    await ask(rt, good, { account: 'claude:work' })
    assert.equal(await now(), 'part', 'another Account cannot read the whole')
    await chooseSide(rt, { for: 'claude:main', follow: true })
    assert.equal(await now(), 'whole', 'who answered says nothing about how much is read (ADR-0161)')
    await ask(rt, good, { read: 'part' })
    assert.equal(await now(), 'part')
    await ask(rt, good, { read: 'whole' })
    assert.equal(await now(), 'whole')
  })
})

it("unasked, a side chat follows its session's model; a pin is kept when it is made and goes with `follow` (ADR-0161)", async () => {
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    const st = new SidechatStore(rt.paths.stateDir)
    const file = join((await st.folder('chats', true))!, '..', 'prefs.json')
    const old = { read: 'part', account: 'claude:work', choices: { 'claude:main': { model: 'haiku' } } }
    await writeFile(file, JSON.stringify(old))
    const next = async () => {
      const { turn } = await ask(rt, good)
      return [turn.account, turn.model, turn.effort, turn.read]
    }
    const followed = ['claude:main', 'claude-opus-5-6', 'high', 'whole']
    assert.deepEqual(await next(), followed, 'what an older sideby remembered holds no more')
    const about = { for: 'claude:main' }
    const expect = { account: 'claude:main', model: followed[1]!, effort: 'high' }
    await appendFile(join(h.home, RECORD), `${request({ requestedModel: 'claude-sonnet-5-6' })}\n`)
    await assert.rejects(ask(rt, good, { follow: true, remember: false, expect }), { code: 'cannot-answer' })
    await writeFile(join(h.home, RECORD), `${request()}\n`)
    await chooseSide(rt, { ...about, account: 'claude:work' })
    assert.equal(
      (await sideAccounts(rt, { ...about, session: SID })).read,
      'part',
      'as the next answer reads',
    )
    assert.deepEqual(await next(), ['claude:work', 'claude-opus-5-6', 'high', 'part'], 'only who answers')
    await chooseSide(rt, { ...about, account: 'claude:main', model: 'haiku', effort: 'low' })
    const got = await sideAccounts(rt, { ...about, session: SID })
    assert.deepEqual(
      [got.pin?.model, got.next, got.follow],
      ['haiku', 'claude:main', { account: 'claude:main', model: 'claude-opus-5-6', effort: 'high' }],
    )
    assert.deepEqual(await next(), ['claude:main', 'haiku', 'low', 'part'])
    await assert.rejects(chooseSide(rt, { ...about, model: 'opus' }), { code: 'bad-value' })
    await chooseSide(rt, { ...about, follow: true })
    assert.deepEqual(await next(), followed)
  })
})

it('a fork is looked at once more at its start: what lapsed while it was prepared is answered from the excerpt, once, by the same Account and model (ADR-0156)', async () => {
  const cases: [string, object | undefined, (h: FakeHome) => Promise<unknown>][] = [
    [
      'another version was installed',
      undefined,
      (h) => fakeHost(h, 'claude', { version: '2.2.0 (Claude Code)' }),
    ],
    [
      'the cache ran out',
      { promptCacheRequested: '5m' },
      (h) =>
        writeFile(
          join(h.home, RECORD),
          `${request({ promptCacheRequested: '5m', timestamp: new Date(Date.now() - 324_000).toISOString() })}\n`,
        ),
    ],
    [
      'the session changed its model',
      undefined,
      (h) => appendFile(join(h.home, RECORD), `${request({ requestedModel: 'claude-haiku-5-5' })}\n`),
    ],
  ]
  for (const [why, over, change] of cases)
    await withFakeHome(async (h) => {
      const rt = await setup(h, over)
      const { prepareLaunch } = rt
      let cleaned = 0
      let changed = false
      rt.prepareLaunch = async (...given) => {
        const ready = await prepareLaunch.apply(rt, given)
        if (!changed) await change(h)
        changed = true
        return {
          ...ready,
          cleanup: async () => {
            cleaned++
            await ready.cleanup?.()
          },
        }
      }
      const { turn, runs, said } = await ask(rt, [says('Tests.'), ends(0)])
      assert.deepEqual([runs.length, runs[0]!.args.includes('--fork-session'), cleaned], [1, false, 2], why)
      assert.match(runs[0]!.input!, /<session-excerpt|excerpt of that session/)
      assert.deepEqual(
        [turn.status, turn.answer, turn.read, turn.account, turn.model, turn.excerpt!.entries > 0],
        ['done', 'Tests.', 'part', 'claude:main', 'claude-opus-5-6', true],
        why,
      )
      assert.equal(said.filter((x) => x.type === 'start').length, 1)
    })
})

it('the newest request of the session decides alone, and a fork needs proof that the last one read the cache (ADR-0156)', async () => {
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    await appendFile(
      join(h.home, RECORD),
      `${request({ version: '2.2.0', requestedModel: undefined })}\n${request({ isSidechain: true })}\n`,
    )
    assert.equal((await ask(rt, good)).forked, false, 'an older request says nothing of the newest one')
  })
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    await ask(rt, good)
    const [chat] = await listSide(rt)
    const { usage: _, ...stopped } = { ...chat!.turns[0]!, status: 'stopped' as const, answer: '' }
    await new SidechatStore(rt.paths.stateDir).update(chat!.id, (now) => ({ ...now!, turns: [stopped] }))
    assert.ok((await ask(rt, good)).forked, 'one the user stopped does not end it for the session')
  })
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    const silent = line({ type: 'result', subtype: 'success' })
    assert.ok((await ask(rt, [...good.slice(0, -1), silent])).forked)
    const { whole } = await sideAccounts(rt, { for: 'claude:main', session: SID })
    assert.deepEqual([whole?.can, whole?.why], [false, 'cache'])
    assert.equal((await ask(rt, good)).forked, false)
  })
})

it('a fork keeps nothing unless it answered to the end, whatever stopped it, and its message says so (ADR-0156)', async () => {
  const error = (result: string) =>
    line({ type: 'result', subtype: 'error_during_execution', is_error: true, result })
  const cases: [string, string[], string][] = [
    [
      'too many turns',
      [line({ type: 'result', subtype: 'error_max_turns', is_error: true })],
      'whole-failed',
    ],
    ['its limit', [error("You've hit your usage limit")], 'quota-reached'],
    ['a sign-in', [error('Please log in')], 'login-needed'],
    ['an answer too long', [says('x'.repeat(200_001)), ends(50_000)], 'whole-failed'],
    ['the user', ['stop'], 'stopped'],
    ['the time', ['wait'], 'timeout'],
  ]
  for (const [why, last, code] of cases)
    await withFakeHome(async (h) => {
      const rt = await setup(h)
      const said: SideEvent[] = []
      const spawn: HostSpawn = async (_run, on) => {
        for (const l of [armed, starts('m1'), says('I will check.')]) on.line(l)
        const [first] = last
        if (first !== 'stop' && first !== 'wait') for (const l of last) on.line(l)
        else
          await new Promise<void>((resolve) => {
            on.signal.addEventListener('abort', () => resolve(), { once: true })
            if (first === 'stop') void listSide(rt).then(([c]) => stopSide(rt, c!.id))
          })
        return { code: 1, stderr: '' }
      }
      const input = { session: SID, question: 'what runs?' }
      const { chat, done } = await askSide(rt, input, (ev) => said.push(ev), {
        spawn,
        flushMs: 5,
        ...(last[0] === 'wait' ? { timeoutMs: 50 } : {}),
      })
      const turn = await done
      const kept = (await getSide(rt, chat.id)).turns[0]!
      let shown = ''
      for (const ev of said) if (ev.type === 'delta') shown = shown.slice(0, ev.at) + ev.text
      const end = said.at(-1)
      assert.deepEqual(
        [
          turn.error?.code ?? turn.status,
          turn.answer,
          kept.answer,
          shown,
          end?.type === 'end' && end.turn.answer,
        ],
        [code, '', '', '', ''],
        why,
      )
      if (code === 'whole-failed')
        assert.match(
          turn.error!.message,
          /kept nothing.*--read part --account claude:main --model claude-opus-5-6/,
        )
    })
})

it('a fork whose process is gone shows nothing of what it wrote, and an excerpt answer still does (ADR-0156)', async () => {
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    const st = new SidechatStore(rt.paths.stateDir)
    for (const [read, answer] of [
      ['whole', ''],
      ['part', 'I will check.'],
    ] as const) {
      const { chat, turn } = await askAll(rt, good, { read })
      const file = join(rt.paths.stateDir, 'sidechat', 'chats', `${chat.id}.json`)
      const kept = JSON.parse(await readFile(file, 'utf8'))
      kept.turns = [{ ...turn, status: 'answering', answer: '', firstTextMs: undefined }]
      await writeFile(file, JSON.stringify({ ...kept, answering: { turn: turn.id, pid: 2 ** 30 } }))
      await st.writeLive(chat.id, { turn: turn.id, answer: 'I will check.', firstTextMs: 5 })
      const now = (await getSide(rt, chat.id)).turns[0]!
      assert.deepEqual(
        [now.error?.code, now.answer, now.firstTextMs],
        ['interrupted', answer, answer ? 5 : undefined],
      )
    }
  })
})

it('an answer that fell back to the excerpt at its start is stored as one, so its process being gone loses none of it; a fork cut off the same way keeps nothing (ADR-0156)', async () => {
  for (const lapses of [true, false])
    await withFakeHome(async (h) => {
      const rt = await setup(h)
      const { prepareLaunch } = rt
      let changed = !lapses
      rt.prepareLaunch = async (...given) => {
        const ready = await prepareLaunch.apply(rt, given)
        if (!changed) await fakeHost(h, 'claude', { version: '2.2.0 (Claude Code)' })
        changed = true
        return ready
      }
      const dir = join(rt.paths.stateDir, 'sidechat', 'chats')
      const held = new Map<string, string>()
      const spawn: HostSpawn = async (_run, on) => {
        for (const l of [armed, starts('m1'), says('I will check.')]) on.line(l)
        for (let i = 0; i < 400 && !held.size; i++) {
          await new Promise((r) => setTimeout(r, 5))
          const names = (await readdir(dir)).filter((n) => n.endsWith('.json'))
          const texts = await Promise.all(names.map((n) => readFile(join(dir, n), 'utf8').catch(() => '')))
          if (texts.some((x) => x.includes('"answer":"I will check."')))
            names.forEach((n, at) => void held.set(n, texts[at]!))
        }
        on.line(ends(50_000))
        return { code: 0, stderr: '' }
      }
      const { chat, done } = await askSide(rt, { session: SID, question: 'what runs?' }, () => {}, {
        spawn,
        flushMs: 5,
      })
      await done
      assert.equal(held.size, 2, 'the chat and its running answer, as they were on disk')
      for (const [name, text] of held) {
        const kept = JSON.parse(text)
        await writeFile(
          join(dir, name),
          JSON.stringify(kept.answering ? { ...kept, answering: { ...kept.answering, pid: 2 ** 30 } } : kept),
        )
      }
      const now = (await getSide(rt, chat.id)).turns[0]!
      assert.deepEqual(
        [now.read, now.answer, now.error?.code, now.excerpt!.entries > 0],
        lapses ? ['part', 'I will check.', 'interrupted', true] : ['whole', '', 'interrupted', false],
      )
    })
})

it('what the screen shows is what runs: another Account or way of reading than expected starts no Host (ADR-0150)', async () => {
  const hour = new Date(Date.now() - 3_500_000).toISOString()
  const seen = { service: 'claude', source: 'claude', model: 'claude-opus-5-6', effort: 'high' }
  const base = { account: 'claude:main', model: 'claude-opus-5-6', effort: 'high' }
  const cases: [string, object | undefined, Partial<SideInput>, object][] = [
    ['another Account', undefined, { ...base, read: 'whole' }, { account: 'claude:work', read: 'whole' }],
    ['the last part', undefined, { ...base, read: 'part' }, { account: 'claude:main', read: 'whole' }],
    [
      'a cache that is gone',
      { timestamp: hour },
      { ...base, read: 'whole' },
      { account: 'claude:main', read: 'whole' },
    ],
  ]
  for (const [why, record, input, expect] of cases)
    await withFakeHome(async (h) => {
      const rt = await setup(h, record)
      const spawn: HostSpawn = () => assert.fail(why)
      await assert.rejects(
        askSide(rt, { session: SID, question: 'q', ...input, expect: { ...seen, ...expect } }, () => {}, {
          spawn,
        }),
        (err: Error & { code?: string; choice?: { account: string; read: string } }) => {
          assert.deepEqual([err.code, err.choice?.account], ['cannot-answer', 'claude:main'], why)
          assert.equal(err.choice?.read, why === 'another Account' ? 'whole' : 'part', why)
          return true
        },
      )
      assert.deepEqual(await listSide(rt), [])
    })
  await withFakeHome(async (h) => {
    const rt = await setup(h)
    const { prepareLaunch } = rt
    rt.prepareLaunch = async (...given) => {
      const ready = await prepareLaunch.apply(rt, given)
      await fakeHost(h, 'claude', { version: '2.2.0 (Claude Code)' })
      return ready
    }
    const expect = { ...seen, account: 'claude:main', read: 'whole' as const }
    const { turn, runs } = await askAll(rt, good, { ...base, read: 'whole', expect })
    assert.deepEqual([runs.length, turn.error?.code, turn.error?.choice?.read], [0, 'cannot-answer', 'part'])
  })
})

it('a version of Claude Code may be asked for a fork when it is a release of a tried minor line, at or after a tried one (ADR-0156)', async () => {
  const may = ['2.1.355', '2.1.356', '2.1.357', '2.1.999', '2.2.0', '2.0.999', '3.1.400', '2.1.360-dev', '']
  const said = may.concat(
    may.map((v) => `${v} (Claude Code)`),
    '2.1.999 (Claude Code) dev',
    '2.1.999+1',
  )
  assert.deepEqual(
    said.filter((v) => wholeTried(v)),
    ['2.1.356', '2.1.357', '2.1.999']
      .flatMap((v) => [v])
      .concat(['2.1.356', '2.1.357', '2.1.999'].map((v) => `${v} (Claude Code)`)),
  )
  for (const [version, can] of [
    ['2.1.360-dev', false],
    ['2.1.356-rc.1', false],
    ['2.1.999', true],
    ['2.2.0', false],
  ] as const)
    await withFakeHome(async (h) => {
      const rt = await setup(h, undefined, `${version} (Claude Code)`)
      const cache = join(rt.paths.stateDir, 'cache', 'claude-version.json')
      const look = async () => (await sideAccounts(rt, { for: 'claude:main', session: SID })).whole?.can
      assert.equal(await look(), can, `${version}, asked now`)
      assert.equal(await look(), can, `${version}, from what was kept`)
      const kept = JSON.parse(await readFile(cache, 'utf8'))
      delete kept.said
      await writeFile(cache, JSON.stringify(kept))
      assert.equal(await look(), can, `${version}, kept by an older sideby`)
    })
})
