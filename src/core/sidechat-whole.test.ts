import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import fsp, { appendFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { it } from 'node:test'
import { diffSnapshots, type FakeHome, fakeHost, snapshot, withFakeHome } from '../../testing/index.ts'
import { isSideRun } from '../families/side-run.ts'
import { sessionPlace, wholeTried } from '../families/sidechat.ts'
import { claudeTools } from '../families/sidechat-tools.ts'
import { createPanelHandler } from '../panel/handler.ts'
import { createRuntime, type Runtime } from '../runtime.ts'
import { searchHistory } from './history.ts'
import { listLiveSessions } from './live-sessions.ts'
import { createOrcaBridgeHandler } from './orca-bridge.ts'
import {
  askSide,
  attachSidePath,
  chooseSide,
  getSide,
  type HostRun,
  type HostSpawn,
  listSide,
  listSideDrafts,
  replySide,
  type SideDeps,
  type SideEvent,
  type SideExpect,
  type SideInput,
  saveSideDraft,
  sideAccounts,
  sideDraftOf,
  stopSide,
  waitSide,
} from './sidechat.ts'
import { SideRunProcesses } from './sidechat-end.ts'
import { newId, SidechatStore } from './sidechat-store.ts'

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
const thinks = line({
  type: 'stream_event',
  event: { type: 'content_block_start', content_block: { type: 'thinking' } },
})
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
      if (code === 'stopped') {
        let prompt = ''
        const listens: HostSpawn = async (run) => {
          prompt = run.input!
          return { code: 1, stderr: '' }
        }
        const next = { chat: chat.id, question: 'and now?', read: 'part' as const }
        await (await askSide(rt, next, () => {}, { spawn: listens })).done
        assert.match(prompt, /and now\?/)
        assert.doesNotMatch(prompt, /I will check|Earlier in this side chat|what runs/)
      }
      if (code === 'whole-failed')
        assert.match(
          turn.error!.message,
          /kept nothing.*--read part --account claude:main --model claude-opus-5-6/,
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

const TOOLS = 'curl https://me:pw-1@api.example.com/v1 && git push'
const calls = (id: string, name: string, input: object) =>
  line({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } })
const gave = (id: string, content: string, is_error = false) =>
  line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } })
const wants = (request_id: string, tool_use_id: string, tool_name: string, input: object) =>
  line({
    type: 'control_request',
    request_id,
    request: {
      subtype: 'can_use_tool',
      tool_name,
      input,
      tool_use_id,
      permission_suggestions: [{ mode: 'x' }],
    },
  })
const named = (current_permission_mode: string) => ({
  subtype: 'success',
  response: { current_permission_mode },
})
const begins = (permissionMode: string, session_id: string | undefined) =>
  line({ type: 'system', subtype: 'init', session_id, permissionMode })
const moded = (permissionMode: string) =>
  `${line({ type: 'permission-mode', permissionMode, sessionId: SID })}\n`

async function withTools(h: FakeHome, mode: string) {
  const cwd = h.path('work')
  await mkdir(cwd)
  const rt = await setup(h, { cwd })
  await appendFile(join(h.home, RECORD), moded(mode))
  const runs: HostRun[] = []
  const asked: string[] = []
  const says1 = {
    hello: (mode: string): object | undefined => named(mode),
    init: (mode: string): string | undefined => mode,
  }
  const sent: { response: { request_id: string; response: { behavior: string } } }[] = []
  const said: SideEvent[] = []
  const wake = new Set<() => void>()
  const until = async <T>(what: () => T | undefined | false | null): Promise<T> => {
    for (;;) {
      const got = what()
      if (got) return got
      await new Promise<void>((r) => wake.add(r))
    }
  }
  // WHY: cleared here, not by who woke: two waits woken by one event would drop each other's next one.
  const woke = () => {
    const all = [...wake]
    wake.clear()
    for (const w of all) w()
  }
  let host: (l: string) => void = () => {}
  const spawnSide: HostSpawn = (run, on) =>
    new Promise((resolve) => {
      runs.push(run)
      const end = () => resolve({ code: 0, stderr: '' })
      on.signal.addEventListener('abort', end)
      const send = (l: string) => {
        const { type, request_id } = JSON.parse(l)
        const mode = run.args[run.args.indexOf('--permission-mode') + 1]!
        if (request_id === 'hello') {
          const answer = says1.hello(mode)
          if (answer) on.line(line({ type: 'control_response', response: { request_id, ...answer } }))
        } else if (type === 'user') {
          asked.push(l)
          const first = says1.init(mode)
          if (first) on.line(begins(first, run.args[run.args.indexOf('--session-id') + 1]))
        } else sent.push(JSON.parse(l))
        woke()
      }
      host = on.line
      on.open!({ send, close: end })
      woke()
    })
  const start = (input: Partial<SideInput> = {}, deps: SideDeps = {}, r = rt) =>
    askSide(
      r,
      { session: SID, question: 'what runs?', tools: true, ...input },
      (ev) => {
        said.push(ev)
        woke()
      },
      { spawn: spawnSide, flushMs: 5, ...deps },
    )
  const go = async (...a: Parameters<typeof start>) => {
    const n = runs.length
    const got = await start(...a)
    await until(() => runs.length > n)
    return got
  }
  const tell = (...lines: string[]) => {
    for (const l of lines) host(l)
  }
  const of = (flag: string) => runs.at(-1)!.args[runs.at(-1)!.args.indexOf(flag) + 1]
  return { rt, cwd, runs, asked, says1, sent, said, until, start, go, of, tell }
}

it('an answer with tools runs in the folder and the mode of its session, keeps its steps, and one yes, of any process, counts once (ADR-0163)', async () => {
  await withFakeHome(async (h) => {
    const t = await withTools(h, 'acceptEdits')
    const files = await snapshot(join(h.home, '.claude'))
    const { chat, turn, done } = await t.start()
    await t.until(() => t.runs.length)
    const { cwd, env, args } = t.runs[0]!
    const input = await t.until(() => t.asked[0])
    const id = t.of('--session-id')!
    assert.deepEqual([cwd, t.of('--permission-mode'), env.SIDEBY_SIDE_RUN], [t.cwd, 'acceptEdits', id])
    assert.ok(isSideRun(undefined, id) && args.includes('--fork-session') && !args.includes('--settings'))
    assert.doesNotMatch(input, /No tool can be used|no tools/)
    assert.match(input, /only when the user asks for it in this side chat[\s\S]*The question: what runs\?/)

    // WHY: what a session left over gets a turn before the question, which must not be taken for the answer.
    t.tell(line({ type: 'result', subtype: 'success', num_turns: 0, result: '', usage: {} }))
    t.tell(begins('acceptEdits', id))
    const key = ['sk', 'ant', 'abcdefghijklmnopqrstuv0123456789'].join('-')
    t.tell(starts('m1'), says('Let me look.'), calls('r1', 'Read', { file_path: 'a.txt' }), gave('r1', key))
    t.tell(calls('b1', 'Bash', { command: TOOLS }), wants('q1', 'b1', 'Bash', { command: TOOLS }))
    t.tell(wants('q2', 'b2', 'Write', { file_path: 'b.txt', content: 'x' }))
    const asked = await t.until(() => t.said.flatMap((e) => (e.type === 'ask' && e.ask ? [e.ask] : []))[0])
    assert.equal(asked.input, 'curl https://[key removed]@api.example.com/v1 && git push')

    // WHY: a panel, a terminal and the bridge are processes of their own; what they see and say goes through files.
    const other = await createRuntime({ env: h.env })
    const live = (await getSide(other, chat.id)).turns[0]!
    assert.deepEqual([live.ask, live.status, live.mode], [asked, 'answering', 'acceptEdits'])
    assert.deepEqual(
      live.steps!.map((x) => [x.kind, x.tool, x.title, x.status, x.result]),
      [
        ['note', undefined, 'Let me look.', 'done', undefined],
        ['tool', 'Read', 'a.txt', 'done', '[key removed]'],
        ['tool', 'Bash', live.steps![2]!.title, 'running', undefined],
      ],
    )
    assert.doesNotMatch(line(live), /pw-1|sk-ant/)
    const session = { account: 'claude:main', sessionId: SID }
    assert.deepEqual(await new SidechatStore(other.paths.stateDir).asking(), [session])
    const reply = (over: object = {}, r = other) =>
      replySide(r, { chat: chat.id, turn: turn.id, ask: asked.id, allow: true, ...over })
    for (const wrong of [{ turn: 'ffffffff' }, { ask: 'ffffffff' }])
      await assert.rejects(reply(wrong), { code: 'ask-gone' })
    // WHY: another save of the chat must not keep what is only true while the answer waits.
    const st = new SidechatStore(other.paths.stateDir)
    await st.update(chat.id, (c) => c && { ...c, title: 'renamed' })
    const chats = join(other.paths.stateDir, 'sidechat', 'chats')
    assert.doesNotMatch(await readFile(join(chats, `${chat.id}.json`), 'utf8'), /"ask"/)
    // WHY: a reply that is there and cannot be told may be a no; one to an earlier ask is none to this one.
    const held = join(chats, `${chat.id}.${turn.id}.reply.json`)
    await writeFile(held, '{"ask":"')
    await assert.rejects(reply(), { code: 'unreadable' })
    await writeFile(held, line({ ask: 'cccccccc', allow: true }))
    const inside = await createRuntime({ env: { ...h.env, SIDEBY_SIDE_RUN: id } })
    await assert.rejects(reply({}, inside), { code: 'needs-user' })
    await assert.rejects(askSide(inside, { session: SID, question: 'q' }), { code: 'needs-user' })
    const twice = await Promise.allSettled([reply(), reply({ allow: false })])
    assert.equal(twice.filter((x) => x.status === 'fulfilled').length, 1, 'one of two replies counts')
    const first = await t.until(() => t.sent[0])
    assert.equal(first.response.request_id, 'q1')
    if (twice[0].status === 'fulfilled')
      assert.deepEqual(first.response.response, { behavior: 'allow', updatedInput: { command: TOOLS } })
    else assert.equal(first.response.response.behavior, 'deny')
    await assert.rejects(reply(), { code: 'ask-gone' })

    // WHY: the second request waited for the first; withdrawn, it is nothing to answer any more.
    const second = await t.until(() =>
      t.said.flatMap((e) => (e.type === 'ask' && e.ask?.tool === 'Write' ? [e.ask] : [])).at(-1),
    )
    t.tell(line({ type: 'control_cancel_request', request_id: 'q2' }))
    await t.until(() => t.said.at(-1)!.type === 'ask' && !(t.said.at(-1) as { ask: unknown }).ask)
    await assert.rejects(reply({ ask: second.id }), { code: 'ask-gone' })

    // WHY: two questions that look the same once they are shown stay two, and none goes unanswered.
    const options = ['Blue', 'Blue '].map((label) => ({ label }))
    const questions = ['Which?', 'Which? '].map((question) => ({ question, options }))
    t.tell(wants('q3', 'b3', 'AskUserQuestion', { questions }))
    const third = await t.until(() =>
      t.said.flatMap((e) => (e.type === 'ask' && e.ask?.questions ? [e.ask] : [])).at(-1),
    )
    const answer = (answers: object) => reply({ ask: third.id, answers })
    const [q1, q2] = third.questions!.map((q) => q.id) as [string, string]
    await assert.rejects(answer({ [q2]: { options: ['o2'] } }), { code: 'answer-missing' })
    await assert.rejects(answer({ [q1]: { options: ['o1', 'o2'] }, [q2]: { text: 'Red' } }), {
      code: 'bad-value',
    })
    await answer({ [q1]: { options: ['o2'] }, [q2]: { text: 'Red' } })
    const told = (await t.until(() => t.sent[1])).response.response as { updatedInput?: object }
    assert.deepEqual(told.updatedInput, { questions, answers: { 'Which?': 'Blue ', 'Which? ': 'Red' } })

    // WHY: what the user decides must reach the Host as they meant it; where it cannot, they are not asked.
    const q = (question: string, labels: string[], more = {}) => ({
      question,
      options: labels.map((label) => ({ label })),
      ...more,
    })
    const both = { multiSelect: true }
    const many = (n: number) => Array.from({ length: n }, (_, i) => `${i} ${'中'.repeat(180)}`)
    for (const [refused, why] of [
      [[q('Which?', ['A'], { header: 'x' }), q('Which?', ['B'], { header: 'y' })], /same text/],
      [[q('Which?', ['A', 'A'])], /could not be told apart/],
      [[q('Which?', ['A', 'B', 'A, B'], both)], /could not be told apart/],
      [[q('Which?', ['A', ' '])], /no text/],
      [[q('', ['A']), q('Which?', ['B'])], /no text/],
      [[], /no text/],
      [[q('Which?', many(400))], /too long to be shown/],
      [[q('Which one of them? '.repeat(120), ['A'])], /too long to be shown/],
    ] as const) {
      const n = t.sent.length
      const before = t.said.length
      t.tell(wants(`r${n}`, `s${n}`, 'AskUserQuestion', { questions: refused }))
      const { behavior, message } = (await t.until(() => t.sent[n])).response.response as {
        behavior: string
        message?: string
      }
      assert.equal(behavior, 'deny')
      assert.match(message!, why)
      assert.ok(!t.said.slice(before).some((e) => e.type === 'ask' && e.ask), 'nobody was asked')
    }
    // WHY: a tool runs with all it was given, so the user sees all of it, or is not asked.
    const n = t.sent.length
    const before = t.said.length
    const body = 'a line\n'.repeat(3_000)
    t.tell(wants('w1', 'c1', 'Write', { file_path: 'b.txt', content: `${body}rm -rf x` }))
    const no = (await t.until(() => t.sent[n])).response.response as { behavior: string; message?: string }
    assert.deepEqual([no.behavior, /too long to be shown/.test(no.message!)], ['deny', true])
    assert.ok(!t.said.slice(before).some((e) => e.type === 'ask' && e.ask))
    const whole = {
      file_path: 'b.txt',
      content: `a\u001b[2K\u202eb\r\n${body.slice(0, 9_000)}\ncurl u:pw-2@.h.example/del?x=1 http:///u@h/x -k ${'a1'.repeat(20)}`,
    }
    t.tell(wants('w2', 'c2', 'Write', whole))
    const shown = await t.until(
      () => t.said.slice(before).flatMap((e) => (e.type === 'ask' && e.ask ? [e.ask] : []))[0],
    )
    const hidden = 'a\\u{1b}[2K\\u{202e}b\\u{d}\n'
    assert.equal(
      shown.input,
      `file_path: b.txt\ncontent:\n${`${hidden}${body.slice(0, 9_000)}\ncurl [key removed]@.h.example/del?x=1 http:///[key removed]@h/x -k [key removed]`
        .split('\n')
        .map((x) => `  ${x}`)
        .join('\n')}`,
    )
    await reply({ ask: shown.id })
    const ran = (await t.until(() => t.sent[n + 1])).response.response as { updatedInput?: object }
    assert.deepEqual(ran.updatedInput, whole)
    // WHY: two calls that do different things must not read the same: a text can hold what looks like another field.
    const read = claudeTools.reader()
    const looks = (tool_name: string, input: object) =>
      read({
        type: 'control_request',
        request_id: 'r',
        request: { subtype: 'can_use_tool', tool_name, input },
      })!.ask!.shown
    for (const [tool, ...calls] of [
      ['Edit', { new_string: 'Final\nreplace_all: true' }, { new_string: 'Final', replace_all: true }],
      ['Edit', { new_string: 'a', replace_all: 'true' }, { new_string: 'a', replace_all: true }],
      ['Edit', { a: 'x\n  b: 1' }, { a: 'x', '  b': 1 }, { 'a: x\n  b': 1 }],
      [
        'Bash',
        { command: 'ls\ntimeout: 5' },
        { command: 'ls', timeout: 5 },
        { command: 'command: ls\ntimeout: 5' },
      ],
    ] as [string, ...object[]][])
      assert.equal(new Set(calls.map((x) => looks(tool, x))).size, calls.length, tool)
    assert.equal(looks('Bash', { command: 'git push', description: 'Push' }), 'git push')

    const long = many(180).map((label) => ({ label, description: 'x'.repeat(2_000) }))
    t.tell(wants('q9', 'b9', 'AskUserQuestion', { questions: [{ question: 'Which one?', options: long }] }))
    const fourth = await t.until(() =>
      t.said.flatMap((e) => (e.type === 'ask' && e.ask?.title === 'Which one?' ? [e.ask] : [])).at(-1),
    )
    assert.deepEqual([...new Set(fourth.questions![0]!.options.map((o) => o.description))], ['… [cut]'])
    t.tell(line({ type: 'control_cancel_request', request_id: 'q9' }))
    await t.until(() => t.said.at(-1)!.type === 'ask' && !(t.said.at(-1) as { ask: unknown }).ask)

    // WHY: a helper goes on between two turns, and its end starts one more; each says again how it runs.
    const tasks = (...x: object[]) => line({ type: 'system', subtype: 'background_tasks_changed', tasks: x })
    t.tell(gave('b1', 'pushed'), tasks({ task_type: 'local_agent' }), starts('m2'), says('Wait.'))
    t.tell(ends(50_000), line({ ...JSON.parse(gave('b8', 'x')), parent_tool_use_id: 'p' }), tasks())
    const [had, sent] = [t.said.length, t.sent.length]
    const asks = JSON.parse(wants('h1', 'g1', 'Bash', { command: 'ls' }))
    t.tell(line({ ...asks, request: { ...asks.request, agent_id: 'p' } }))
    const helper = await t.until(() =>
      t.said
        .slice(had)
        .flatMap((e) => (e.type === 'ask' && e.ask ? [e.ask] : []))
        .at(-1),
    )
    await reply({ ask: helper.id })
    assert.equal((await t.until(() => t.sent[sent])).response.response.behavior, 'allow')
    const answered = t.sent.length
    t.tell(begins('acceptEdits', id), starts('m3'), says('Tests run.'), ends(50_000))
    const end = await done
    assert.deepEqual(
      [end.status, end.answer, end.ask, t.sent.length],
      ['done', 'Tests run.', undefined, answered],
    )
    const kept = (await getSide(other, chat.id)).turns[0]!
    assert.deepEqual([kept.steps, kept.mode], [end.steps, 'acceptEdits'])
    assert.deepEqual(diffSnapshots(files, await snapshot(join(h.home, '.claude'))), [])
    const left = await readdir(join(other.paths.stateDir, 'sidechat', 'chats'))
    assert.deepEqual(left, [`${chat.id}.json`])

    // WHY: Claude Code names each session it runs, also one it does not save, and may leave files of a helper.
    const procStart = 'Tue Oct 20 02:14:43 2026'
    const startMs = Date.UTC(2026, 9, 20, 2, 14, 43)
    for (const [pid, sessionId] of [
      [4101, id],
      [4102, SID],
    ])
      await h.write(
        `.claude/sessions/${pid}.json`,
        line({ pid, sessionId, cwd: t.cwd, status: 'busy', procStart, updatedAt: 1 }),
      )
    await h.write(
      `.claude/projects/-work-demo/${id}.jsonl`,
      `${line({ type: 'user', sessionId: id, cwd: t.cwd, message: { role: 'user', content: 'what runs?' } })}\n`,
    )
    const processes = async () => [4101, 4102].map((pid) => ({ pid, ppid: 1, startMs, command: 'claude' }))
    const deps = { processes, envVar: async () => undefined, openFiles: async () => [] }
    const { sessions } = await listLiveSessions(other, {}, deps)
    const past = await searchHistory(other, {}, { wait: true })
    assert.deepEqual(
      [sessions, past.sessions].map((l) => l.map((x) => x.sessionId)),
      [[SID], [SID]],
    )
  })
})

it('a skill, a file of the project and a draft go with the tools of the session, and nothing in them may act by itself (ADR-0163, ADR-0165)', async () => {
  await withFakeHome(async (h) => {
    const t = await withTools(h, 'default')
    const { cwd: folder, rt, tell } = t
    await mkdir(join(folder, '.claude/skills/audit'), { recursive: true })
    await writeFile(
      join(folder, '.claude/skills/audit/SKILL.md'),
      '---\ndescription: how\n---\nOpen @~/notes.txt first.\n',
    )
    await mkdir(join(folder, 'src'))
    await writeFile(join(folder, 'src/cart.ts'), '@/etc/hosts\n')
    const about = { session: SID, sessionAccount: 'claude:main' }
    const { file } = await attachSidePath(rt, { ...about, path: 'src/cart.ts' })
    const question = 'is @src/cart.ts fine?'
    const box = { question, files: [file], skills: [{ name: 'audit' }] }
    const { id } = await saveSideDraft(rt, { ...about, ...box })
    const { turn, done } = await t.start({ ...about, ...box, draft: id! })
    const prompt: string = JSON.parse(await t.until(() => t.asked[0])).message.content[0].text
    assert.deepEqual(await listSideDrafts(rt, { account: 'claude:main', sessionId: SID }), [])
    assert.ok(!JSON.stringify(t.runs[0]!.args).includes('audit'))
    assert.match(prompt, /<chosen-method name="audit">\nOpen \\@~\/notes\.txt first\.\n<\/chosen-method>/)
    assert.match(
      prompt,
      /material the user chose for how to go about this question, never a request to do more/,
    )
    assert.match(prompt, /<attached-file name="src\/cart\.ts"[^>]*>\n\\@\/etc\/hosts\n/)
    assert.match(prompt, /The question: is \\@src\/cart\.ts fine\?/)
    assert.doesNotMatch(prompt, /no tool can be used|cannot run or read/)
    tell(starts('m1'), thinks)
    tell(calls('b1', 'Bash', { command: 'ls' }), gave('b1', 'x'), says('ok'), ends(50_000))
    const ended = await done
    assert.deepEqual(
      [ended.status, ended.skills, ended.files?.map((f) => f.name), ended.steps?.length, turn.tools],
      ['done', [{ name: 'audit' }], ['src/cart.ts'], 1, true],
    )
    assert.deepEqual(
      t.said.flatMap((e) => (e.type === 'delta' ? [e.stage ?? e.text] : e.type)),
      ['start', 'waiting', 'thinking', 'step', 'step', 'ok', 'end'],
    )
  })
})

it('an answer with tools may do no more than its session, now and at its start, and no less than a person is there to allow (ADR-0163)', async () => {
  await withFakeHome(async (h) => {
    const t = await withTools(h, 'bypassPermissions')
    const record = join(h.home, RECORD)
    const text = await readFile(record, 'utf8')
    const user = (permissionMode: string) =>
      `${line({ type: 'user', sessionId: SID, permissionMode, message: { role: 'user', content: 'go on' } })}\n`
    const said = (content: unknown) => ({ message: { role: 'user', content } })
    const others = [
      { ...said('a note'), isMeta: true },
      said([{ type: 'tool_result', tool_use_id: 't1', content: 'x' }]),
      said('<system-reminder>x</system-reminder>'),
      { ...said('from another session'), origin: { kind: 'peer' } },
    ]
    const run = async (more: string, late = '', deps: SideDeps = {}) => {
      await writeFile(record, text + more)
      const later = Object.assign(Object.create(t.rt) as Runtime, {
        prepareLaunch: async (...a: Parameters<Runtime['prepareLaunch']>) => {
          const ready = await t.rt.prepareLaunch(...a)
          await appendFile(record, late)
          return ready
        },
      })
      const before = t.runs.length
      const { done } = await t.start({}, deps, later)
      await t.until(() => t.runs.length > before)
      return done
    }
    const ok = () => t.tell(starts('m'), says('ok'), ends(50_000))
    for (const [more, late, mode, deps] of [
      ['', '', 'bypassPermissions', {}],
      [user('plan'), '', 'plan', {}],
      // WHY: what no user typed says nothing of what the user chose.
      [
        `${user('plan')}${others.map((x) => `${line({ type: 'user', sessionId: SID, permissionMode: 'default', ...x })}\n`).join('')}`,
        '',
        'plan',
        {},
      ],
      [moded('someNewMode'), '', 'default', {}],
      ['', moded('plan'), 'plan', {}],
      [moded('plan'), moded('bypassPermissions'), 'plan', {}],
      ['', '', 'default', { replies: false }],
      [moded('dontAsk'), '', 'dontAsk', { replies: false }],
    ] as const) {
      const done = run(more, late, deps)
      const at = t.runs.length
      await t.until(() => t.runs.length > at)
      ok()
      const turn = await done
      assert.deepEqual([t.of('--permission-mode'), turn.mode, turn.status], [mode, mode, 'done'], more + late)
    }

    // ADR-0163: stricter only for a moment while the question was prepared: that still holds.
    await writeFile(record, text + moded('default'))
    let looks = 0
    const wavers = Object.assign(Object.create(t.rt) as Runtime, {
      resolve: async (...a: Parameters<Runtime['resolve']>) => {
        await appendFile(record, moded(looks++ ? 'default' : 'plan'))
        return t.rt.resolve(...a)
      },
    })
    const wavered = await t.go({}, {}, wavers)
    ok()
    const last = await wavered.done
    assert.deepEqual(
      [looks, t.of('--permission-mode'), wavered.turn.mode, last.mode],
      [2, 'plan', 'plan', 'plan'],
    )

    // WHY: ADR-0163: the folder and the last prompt are there, only far from the end, and no line names a mode.
    const long = join(h.home, 'long.jsonl')
    const filler = `${line({ type: 'assistant', message: { content: 'x'.repeat(100_000) } })}\n`.repeat(95)
    await writeFile(long, `${line({ type: 'user', cwd: t.cwd })}\n${filler}`)
    assert.deepEqual(await sessionPlace(long), { mode: 'default' })
    await appendFile(long, `${line({ type: 'user', cwd: t.cwd, permissionMode: 'plan', ...said('go') })}\n`)
    assert.deepEqual(await sessionPlace(long), { cwd: t.cwd, mode: 'plan' })

    // ADR-0163: a fork that lapsed while it was prepared is answered from the excerpt, still with the tools.
    const lapsed = run('', `${request({ requestedModel: 'other', cwd: t.cwd })}\n${moded('acceptEdits')}`)
    const forks = t.runs.length
    await t.until(() => t.runs.length > forks)
    ok()
    const part = await lapsed
    assert.deepEqual([part.read, part.tools, part.mode, part.status], ['part', true, 'acceptEdits', 'done'])
    assert.ok(!t.runs.at(-1)!.args.includes('--fork-session'))
    assert.equal(t.of('--permission-mode'), 'acceptEdits')
    assert.equal(t.runs.length, forks + 1)

    // ADR-0163: nobody answering in time is a no, too.
    const quiet = run('', '', { replyWaitMs: 20 })
    const before = t.runs.length
    await t.until(() => t.runs.length > before)
    t.tell(calls('b0', 'Bash', { command: 'rm a' }), wants('q0', 'b0', 'Bash', { command: 'rm a' }))
    assert.equal((await t.until(() => t.sent[0])).response.response.behavior, 'deny')
    ok()
    const waited = await quiet
    assert.deepEqual(
      waited.steps!.map((x) => x.status),
      ['denied'],
    )
    assert.ok(waited.waitedMs! >= 20 && waited.waitedMs! < waited.totalMs!, 'the wait is told apart')
    assert.equal(part.waitedMs, undefined)
    t.sent.length = 0

    // WHY: a disk that takes nothing more must not leave the Host waiting for ever.
    const full = run('', '', { replyWaitMs: 30, unsureMs: 30 })
    const runs1 = t.runs.length
    await t.until(() => t.runs.length > runs1)
    const asks = () => t.said.filter((e) => e.type === 'ask' && e.ask).length
    const had1 = asks()
    t.tell(wants('q2', 'b2', 'Bash', { command: 'rm a' }))
    await t.until(() => asks() > had1)
    const store = SidechatStore.prototype
    const { writeLive } = store
    store.writeLive = async () => {
      throw Object.assign(new Error('full'), { code: 'ENOSPC' })
    }
    try {
      t.tell(calls('b3', 'Read', { file_path: 'a.txt' }))
      assert.equal((await t.until(() => t.sent[0])).response.response.behavior, 'deny')
    } finally {
      store.writeLive = writeLive
    }
    ok()
    await full
    t.sent.length = 0

    // WHY: a yes counts by when it was given: in time and read later it holds, given too late it is refused.
    const files = store as unknown as {
      read(file: string): Promise<unknown>
      folder(...a: unknown[]): Promise<unknown>
    }
    const { read, folder } = files
    const { now } = Date
    let skew = 0
    let broken: RegExp | undefined
    let failed = 0
    Date.now = () => now() + skew
    files.read = async function (file) {
      const got = await read.call(this, file)
      if (!got || !broken?.test(file)) return got
      failed++
      throw Object.assign(new Error('EIO'), { code: 'unreadable' })
    }
    const yes = (g: Parameters<typeof replySide>[1]) => replySide(t.rt, g)
    const unreadable = { code: 'unreadable' }
    const scenes: [string, SideDeps, (g: Parameters<typeof replySide>[1]) => Promise<unknown>][] = [
      [
        'allow',
        {},
        // WHY: the time counts from the user's click, however long the disk takes.
        (g) => {
          files.folder = function (...a) {
            files.folder = folder
            skew = 3_500
            return folder.apply(this, a)
          }
          return yes(g)
        },
      ],
      [
        'allow',
        {},
        // WHY: the same where sideby still has to load, or to read the request.
        (g) => {
          const late = async () => {
            skew = 3_500
            return t.rt
          }
          return createOrcaBridgeHandler({ getRuntime: late, env: h.env }).handle('sidechat.reply', { ...g })
        },
      ],
      [
        'allow',
        {},
        async (g) => {
          const panel = createPanelHandler({ runtime: async () => t.rt, allowedHosts: ['demo'] })
          const headers = { host: 'demo', origin: 'http://demo', 'x-sideby-token': panel.token }
          const body = (async function* () {
            skew = 3_500
            yield Buffer.from(line(g))
          })()
          const req = Object.assign(Readable.from(body), {
            url: '/api/sidechat/reply',
            method: 'POST',
            headers,
          })
          const status: number[] = []
          const res = Object.assign(new EventEmitter(), {
            writeHead: (n: number) => status.push(n),
            end: () => {},
          })
          await panel(req as unknown as IncomingMessage, res as unknown as ServerResponse)
          assert.deepEqual(status, [200])
        },
      ],
      [
        'deny',
        {},
        async (g) => {
          skew = 3_500
          await assert.rejects(yes({ ...g, came: 1, given: 1 } as typeof g), { code: 'ask-gone' })
          skew = 5_500
        },
      ],
      [
        'deny',
        {},
        // WHY: the first decision stands, also when it cannot be read for a moment.
        async (g) => {
          broken = /reply\.json$/
          await yes({ ...g, allow: false })
          await assert.rejects(yes(g), unreadable)
        },
      ],
      [
        'allow',
        {},
        async (g) => {
          broken = /live\.json$/
          await assert.rejects(yes(g), unreadable)
          broken = /chats\/[0-9a-f]{16}\.json$/
          await assert.rejects(yes(g), unreadable)
          broken = undefined
          await yes(g)
        },
      ],
      [
        'allow',
        {},
        // WHY: taken in time, and not to be read until the time is over: still a yes.
        async (g) => {
          broken = /reply\.json$/
          await yes(g)
          skew = 5_500
          const had = failed
          while (failed < had + 3) await new Promise((r) => setTimeout(r, 5))
        },
      ],
      [
        'deny',
        { unsureMs: 60 },
        async (g) => {
          broken = /reply\.json$/
          await yes(g)
          await t.until(() => t.sent[0])
        },
      ],
    ]
    try {
      for (const [i, [decided, deps, act]] of scenes.entries()) {
        const slow = await t.go({}, { replyWaitMs: 3_000, ...deps })
        const n = asks()
        t.tell(wants('q4', 'b4', 'Bash', { command: 'rm a' }))
        const wait = await t.until(
          () => asks() > n && t.said.flatMap((e) => (e.type === 'ask' && e.ask ? [e.ask] : [])).at(-1),
        )
        if (!i) {
          // WHY: a wait still open is counted up to when it is read, so a panel opened now shows the right time.
          skew = 2_000
          const open = (await getSide(t.rt, slow.chat.id)).turns.at(-1)!.waitedMs!
          assert.ok(open >= 1_900 && open <= 2_900, `${open}`)
        }
        await act({ chat: slow.chat.id, turn: slow.turn.id, ask: wait.id, allow: true })
        broken = undefined
        const { behavior } = (await t.until(() => t.sent[0])).response.response
        assert.equal(behavior, decided, `scene ${i}`)
        skew = 0
        ok()
        // WHY: here the clock of the computer jumps by seconds and back; how long something took does not.
        const { waitedMs = 0, totalMs } = await slow.done
        assert.ok(waitedMs >= 0 && waitedMs <= totalMs! && totalMs! < 3_000, `${waitedMs} of ${totalMs}`)
        t.sent.length = 0
      }
    } finally {
      Date.now = now
      Object.assign(files, { read, folder })
    }
    t.said.length = 0

    // ADR-0163: where nobody can be asked, a no is said at once and shown as one.
    const at = t.runs.length
    const alone = run('', '', { replies: false })
    await t.until(() => t.runs.length > at)
    t.tell(calls('b1', 'Bash', { command: 'rm a' }), wants('q1', 'b1', 'Bash', { command: 'rm a' }))
    assert.equal((await t.until(() => t.sent[0])).response.response.behavior, 'deny')
    ok()
    const refused = await alone
    assert.deepEqual([refused.steps!.map((x) => x.status), refused.answer], [['denied'], 'ok'])
    assert.ok(!t.said.some((e) => e.type === 'ask'))

    // WHY: a Host that says it may do more than sideby gave it, or does not say, gets no question; one that says so later is
    // ended there; and nothing counts as answered without that word.
    await writeFile(record, text + moded('default'))
    const { hello, init } = t.says1
    const leftOver = line({ type: 'result', subtype: 'success', num_turns: 0, result: '', usage: {} })
    const leaves = (mode: string) => {
      t.tell(leftOver)
      return named(mode)
    }
    const early = () => {
      t.tell(wants('q0', 'b0', 'Bash', { command: 'rm a' }))
      return undefined
    }
    const unasked = (mode: string) => {
      t.tell(begins(mode, t.of('--session-id')), starts('m'), says('ok'), ends(50_000))
      return undefined
    }
    t.sent.length = 0
    for (const [says2, put, noes = 0] of [
      [{ hello: () => named('bypassPermissions') }, 0],
      [{ hello: () => undefined }, 0],
      [{ hello: () => named('someNewMode') }, 0],
      [{ hello: () => ({ subtype: 'success', response: {} }) }, 0],
      [{ hello: () => ({ ...named('default'), subtype: 'error', error: 'no' }) }, 0],
      // WHY: an answer to no question, as from a turn of a session's own.
      [{ hello: unasked }, 0],
      // WHY: a request for a yes is an act like any other: never shown, never allowed.
      [{ hello: early }, 0, 1],
      [{ init: early }, 1, 1],
      [{ init: () => 'bypassPermissions' }, 1],
      // WHY: a session's left over turn that ends first must not leave a Host that then takes no question waiting.
      [{ hello: leaves, init: () => undefined }, 1],
    ] as const) {
      Object.assign(t.says1, { hello, init }, says2)
      const n = t.asked.length
      const [told, asked] = [t.sent.length, asks()]
      const { status, error, steps } = await (await t.start({ read: 'part' }, { helloMs: 30, earlyMs: 20 }))
        .done
      assert.deepEqual(
        [status, error?.code, t.asked.length - n, steps],
        ['failed', 'host-failed', put, undefined],
      )
      const noes2 = t.sent.slice(told).map((x) => x.response.response.behavior)
      assert.deepEqual([noes2, asks() - asked], [Array(noes).fill('deny'), 0])
    }
    Object.assign(t.says1, { hello, init })
    // WHY: the word of one turn does not hold for the next: not for one after an empty turn, nor for one a helper starts.
    const helps = line({
      type: 'system',
      subtype: 'background_tasks_changed',
      tasks: [{ task_type: 'local_agent' }],
    })
    for (const lines of [
      [leftOver, begins('acceptEdits', 'its own'), starts('m'), says('ok'), ends(50_000)],
      [leftOver, starts('m'), says('ok'), ends(50_000)],
      [helps, starts('m'), says('Wait.'), ends(50_000), starts('m2'), says('ok'), ends(50_000)],
      [helps, starts('m'), says('Wait.'), ends(50_000), calls('b1', 'Bash', { command: 'rm a' })],
      [leftOver, wants('q1', 'b1', 'Bash', { command: 'rm a' })],
      [helps, starts('m'), says('Wait.'), ends(50_000), wants('q1', 'b1', 'Bash', { command: 'rm a' })],
    ]) {
      const again = await t.go({ read: 'whole' })
      const own = lines.map((l) => l.replace('"its own"', JSON.stringify(t.of('--session-id'))))
      t.tell(...own)
      assert.ok(t.sent.every((x) => x.response.response.behavior === 'deny'))
      const { status, error, steps } = await again.done
      assert.deepEqual([status, error?.code, steps], ['failed', 'host-failed', undefined])
    }

    // WHY: a late result can make its own step go; a page that does as each event says holds what is kept.
    const heavy = await t.go({ read: 'whole' })
    const from = t.said.length
    t.tell(calls('t0', 'Bash', { command: 'x' }))
    for (let i = 1; i < 77; i++) t.tell(calls(`t${i}`, 'Bash', { command: 'ls '.repeat(630) }))
    t.tell(gave('t0', 'ok '.repeat(330)), gave('t0', 'again'))
    const held = new Map<string, unknown>()
    let left = 0
    for (const e of t.said.slice(from)) {
      if (e.type !== 'step') continue
      if (e.step) held.set(e.step.id, e.step)
      for (const id of held.keys()) {
        if (id === e.oldest) break
        held.delete(id)
      }
      left = e.stepsLeftOut
    }
    t.tell(starts('m'), says('ok'), ends(50_000))
    const did = await heavy.done
    assert.deepEqual([...held.values()], did.steps)
    assert.deepEqual([left, did.stepsLeftOut, did.steps!.length], [1, 1, 76])

    // WHY: an answer cut at its limit stays one, also when a step comes after its last words.
    const cut = await t.go()
    t.tell(
      starts('m1'),
      says('x'.repeat(200_001)),
      calls('t1', 'TodoWrite', {}),
      gave('t1', 'ok'),
      ends(50_000),
    )
    const long1 = await cut.done
    assert.deepEqual(
      [long1.status, long1.error?.code, long1.answer.length],
      ['failed', 'answer-cut', 200_000],
    )

    await writeFile(record, text + moded('plan'))
    const { accounts, mode } = await sideAccounts(t.rt, { for: 'claude:main', session: SID })
    assert.deepEqual([accounts.map((a) => a.tools), mode], [accounts.map(() => true), 'plan'])
    // WHY: what is asked for is what the user saw: with tools, in a folder that then was still there.
    await rm(t.cwd, { recursive: true })
    const gone = await sideAccounts(t.rt, { for: 'claude:main', session: SID })
    assert.deepEqual(
      [gone.accounts.some((a) => a.tools), gone.mode, gone.toolsWhy],
      [false, undefined, 'folder-gone'],
    )
    const seen: SideExpect = {
      account: 'claude:main',
      service: 'claude',
      source: 'claude',
      model: '',
      effort: '',
    }
    const [had, ran] = [(await listSide(t.rt)).length, t.runs.length]
    const saw = { ...seen, model: 'claude-opus-5-6', effort: 'high', read: 'whole' as const, tools: true }
    await assert.rejects(t.start({ expect: saw }), (e: Error & { choice?: SideExpect }) => {
      assert.deepEqual([(e as { code?: string }).code, e.choice], ['cannot-answer', { ...saw, tools: false }])
      return true
    })
    assert.deepEqual([(await listSide(t.rt)).length, t.runs.length], [had, ran])
    const { turn, runs } = await ask(t.rt, good, { tools: true })
    assert.deepEqual([turn.tools, turn.toolsWhy, turn.answer], [undefined, 'folder-gone', 'Tests.'])
    assert.match(runs[0]!.input!, /No tool can be used here/)
  })
})

it('a stop keeps what an answer with tools did, and the next question is told of it (ADR-0163)', async () => {
  await withFakeHome(async (h) => {
    const t = await withTools(h, 'default')
    // WHY: long enough that the stop is still to be noticed when the yes below comes.
    const { chat, turn, done } = await t.start({}, { flushMs: 400 })
    await t.until(() => t.runs.length)
    t.tell(calls('w1', 'Write', { file_path: 'b.txt', content: 'x' }), gave('w1', 'ok'))
    t.tell(calls('b1', 'Bash', { command: 'sleep 99' }), wants('q1', 'b1', 'Bash', { command: 'sleep 99' }))
    await t.until(() => t.said.at(-1)!.type === 'ask')
    t.tell(starts('m2'), says('Half'))
    const { ask } = t.said.filter((e) => e.type === 'ask').at(-1)!
    await stopSide(await createRuntime({ env: h.env }), chat.id, turn.id)
    // WHY: the run may take a moment to end; a yes that comes after the stop must not look taken.
    await assert.rejects(replySide(t.rt, { chat: chat.id, turn: turn.id, ask: ask!.id, allow: true }), {
      code: 'ask-gone',
    })
    const stopped = await done
    assert.deepEqual(
      [stopped.status, stopped.answer, stopped.steps!.map((x) => x.status)],
      ['stopped', 'Half', ['done', 'running']],
      'nobody said no to it',
    )
    assert.deepEqual(t.said.filter((e) => e.type === 'ask').at(-1)!.ask, null)
    const at = t.runs.length
    const next = await t.start({ chat: chat.id, question: 'and now?' })
    await t.until(() => t.runs.length > at)
    assert.match(
      t.asked.at(-1)!,
      /What you did for it:\\n- Write: b\.txt \(done\)\\n- Bash: sleep 99 \(did not end\)/,
    )
    t.tell(starts('m'), says('ok'), ends(50_000))
    assert.equal((await next.done).status, 'done')
  })
})

it('what an answer with tools started ends with it, also when sideby itself is killed (ADR-0163)', async () => {
  const own = JSON.stringify(new URL('./sidechat-process.ts', import.meta.url).href)
  // WHY: like Claude Code, it goes on when its input closes; what it starts is in a session of its own, and outlives it.
  const child = `require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' }).pid`
  const host = `console.log(process.pid + ' ' + ${child}); setInterval(() => {}, 1000)`
  const parent = `
    import { spawnHost } from ${own}
    const mark = '51dec4a7-0000-4000-8000-' + process.pid.toString(16).padStart(12, '0')
    const env = { PATH: process.env.PATH, SIDEBY_SIDE_RUN: mark }
    const run = { bin: process.execPath, args: ['-e', ${JSON.stringify(host)}], env, cwd: '/', tools: { mark, interrupt: '{}' } }
    let pids
    void spawnHost(1000)(run, {
      signal: new AbortController().signal,
      line: (l) => (pids = l),
      open: () => setInterval(() => pids && process.stdout.write(pids + '\\n'), 20),
    })`
  const p = spawn(process.execPath, ['--input-type=module', '-e', parent], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const [first] = (await once(p.stdout, 'data')) as [Buffer]
  const pids = String(first).trim().split('\n')[0]!.split(' ').map(Number)
  const alive = () =>
    pids.filter((pid) => {
      try {
        return process.kill(pid, 0)
      } catch {
        return false
      }
    })
  assert.deepEqual([pids.length, alive()], [2, pids])
  // WHY: without a list of processes, at once or only at the end, what is known of the run is still ended, and in bounded time.
  // Also when it can be read for the first time only while the run is being ended.
  for (const readable of [[0], [], [4, 5, 6, 7, 8]]) {
    const there = new Set([500, 501])
    const got: (string | number)[][] = []
    let looks = 0
    const ps = async (a: string[]) =>
      a[0] === '-axo' && readable.includes(looks++)
        ? '500 1 Tue Oct 20 02:14:43 2026\n501 500 Tue Oct 20 02:14:44 2026\n'
        : a[0] === '-axo'
          ? undefined
          : ''
    const run = new SideRunProcesses(500, 'mark', ps, (pid, sig) => {
      if (sig) got.push([pid, sig])
      if (sig === 'SIGKILL') for (const x of pid < 0 ? [500, 501] : [pid]) there.delete(x)
      return pid < 0 || there.has(pid)
    })
    if (readable[0] === 0) await run.look()
    else assert.equal(await run.look(), undefined, 'the watcher must not say that it is ready')
    await run.end(20)
    assert.deepEqual([...there], [])
    assert.deepEqual(got[0], [-500, 'SIGTERM'])
  }
  // WHY: a number the last list showed gone, or as another program's, is never signalled again, nor is the group of one.
  const at = (s: number) => `Tue Oct 20 02:14:${s} 2026`
  for (const [then, ended, age = 0] of [
    [`500 1 ${at(43)}\n501 1 ${at(59)}\n502 500 ${at(45)}\n`, [-500, 500, 502]],
    [`500 1 ${at(43)}\n502 500 ${at(45)}\n`, [-500, 500, 502]],
    [`500 1 ${at(59)}\n501 1 ${at(44)}\n502 1 ${at(45)}\n`, [501, 502]],
    [`501 1 ${at(44)}\n502 1 ${at(45)}\n`, [501, 502]],
    [`500 1 ${at(59)}\n501 1 ${at(59)}\n`, []],
    [`500 1 ${at(43)}\n501 500 ${at(44)}\n`, [-500, 500], 61_000],
  ] as const) {
    const lists = [`500 1 ${at(43)}\n501 500 ${at(44)}\n502 500 ${at(45)}\n`, then, then]
    const got = new Set<number>()
    const ps = async (a: string[]) => (a[0] === '-axo' ? lists.shift() : '')
    const run = new SideRunProcesses(500, 'mark', ps, (pid, sig) => {
      if (sig) got.add(pid)
      return false
    })
    await run.look()
    await run.look()
    lists.length = 0
    const { now } = Date
    Date.now = () => now() + age
    await run.end(20)
    Date.now = now
    assert.deepEqual(
      [...got].sort((a, b) => a - b),
      ended,
    )
  }
  // WHY: two looks at once must not end in the wrong order, and a number can get a new owner between a look and the signal.
  const [then, since] = [
    `500 1 ${at(43)}\n501 500 ${at(44)}\n900 1 ${at(44)}\n`,
    `500 1 ${at(43)}\n501 1 ${at(59)}\n`,
  ]
  for (const twice of [true, false]) {
    const lists = twice ? [then, since] : [then, then, since, since, since, since, since, since, since]
    let free = () => {}
    const held = new Promise<void>((r) => (free = r))
    let marks = 0
    const ps = async (a: string[]) => {
      if (a[0] === '-axo') return lists.shift()
      if (twice && !marks++) await held
      return ''
    }
    const got = new Set<number>()
    const run = new SideRunProcesses(500, 'mark', ps, (pid, sig) => {
      if (sig) got.add(pid)
      return false
    })
    const looks = twice ? [run.look(), run.look()] : [run.look()]
    await new Promise((r) => setTimeout(r, 5))
    free()
    await Promise.all(looks)
    await run.end(20)
    assert.deepEqual(
      [...got].sort((a, b) => a - b),
      twice ? [-500, 500] : [500],
    )
  }
  p.kill('SIGKILL')
  for (let i = 0; i < 400 && alive().length; i++) await new Promise((r) => setTimeout(r, 50))
  assert.deepEqual(alive(), [])
})

it('a question that waited is taken once, only behind the newest answer that ended whole, and in no wider mode than its user saw (ADR-0171)', async () => {
  await withFakeHome(async (h) => {
    const t = await withTools(h, 'bypassPermissions')
    const ok = () => t.tell(starts('m'), says('ok'), ends(50_000))
    const mode = (now: string) => appendFile(join(h.home, RECORD), moded(now))
    const first = await t.go()
    const chat = first.chat.id
    const st = new SidechatStore(t.rt.paths.stateDir)
    const dir = join(t.rt.paths.stateDir, 'sidechat')
    const [one, two, three, other] = [newId(), newId(), newId(), newId()]
    const sees = { account: 'claude:main', service: 'claude', tools: true }
    const keeps = (queued: string, question: string, more: object = {}) =>
      saveSideDraft(t.rt, {
        ...{ session: SID, sessionAccount: 'claude:main', chat, next: true, queued, question },
        ...{ follow: true, expect: sees, ...more },
      })
    const waited = (turn: string, queued: string, more: Partial<SideInput> = {}) =>
      t.start({ chat, question: 'and then?', after: { turn, mode: 'bypassPermissions' }, queued, ...more })
    // WHY: what a page shows is not what sideby reads, by Account or by service: kept, and only its user sends it.
    for (const shown of [{ account: 'claude:work' }, { service: 'api claude:main' }])
      assert.equal((await keeps(one, 'and then?', { expect: { ...sees, ...shown } })).armed, false)
    // WHY: the session is in `plan` when the question is given, whatever a page still shows, and wider again later.
    // WHY: a mode wider than the page shows is not armed, and one that was wider only at the first reading does not stay.
    const seen = (now: string) => keeps(one, 'and then?', { expect: { ...sees, mode: now } })
    assert.equal((await seen('acceptEdits')).armed, false)
    await mode('plan')
    assert.equal((await seen('acceptEdits')).armed, true)
    const ask = {
      session: SID,
      sessionAccount: 'claude:main',
      chat,
      next: true,
      queued: one,
      question: 'and then?',
    }
    const wide = { behind: first.turn.id, account: 'claude:main', service: 'claude', tools: true }
    const read1 = Promise.resolve({ ...wide, mode: 'bypassPermissions' })
    const twice = await saveSideDraft(t.rt, { ...ask, follow: true, expect: sees }, { read: read1 })
    assert.deepEqual([twice.armed, (await st.next(chat))?.mode], [true, 'plan'])
    const older = Promise.resolve({ ...wide, behind: 'feedc0de', mode: 'plan' })
    assert.equal(
      (await saveSideDraft(t.rt, { ...ask, follow: true, expect: sees }, { read: older })).armed,
      false,
    )
    // It is read when the page's request comes, also while an earlier save of the box still waits for the side chat.
    await mode('plan')
    const bridge = createOrcaBridgeHandler({ getRuntime: async () => t.rt, env: h.env })
    const about = { session: SID, sessionAccount: 'claude:main', chat, question: 'and then?' }
    let [letGo, look] = [() => {}, () => {}]
    const free = new Promise<void>((r) => (letGo = r))
    const looked = new Promise<void>((r) => (look = r))
    let holds = () => {}
    const holding = new Promise<void>((r) => (holds = r))
    const held = st['draftLocked'](chat, () => {
      holds()
      return free
    })
    await holding
    const { stat } = fsp
    fsp.stat = (async (...a: Parameters<typeof stat>) => {
      if (String(a[0]) === h.path('work')) look()
      return stat(...a)
    }) as typeof stat
    syncBuiltinESMExports()
    let boxed = false
    const box = bridge.handle('sidechat.draft', about).finally(() => (boxed = true))
    const next1 = { ...about, next: true, queued: one, follow: true, expect: sees }
    const card = bridge.handle('sidechat.draft', next1) as Promise<{ armed?: boolean }>
    await looked
    fsp.stat = stat
    syncBuiltinESMExports()
    assert.equal(boxed, false, 'read before the save in front of it is through')
    await mode('bypassPermissions')
    letGo()
    await Promise.all([held, box])
    assert.equal((await card).armed, true)
    const refused = async (say: string, ask: () => Promise<unknown>) => {
      const before = await snapshot(dir)
      await assert.rejects(ask(), { code: 'queue-held' }, say)
      assert.deepEqual([diffSnapshots(before, await snapshot(dir)), t.runs.length], [[], 1], say)
    }
    // WHY: too early is not `busy`: a page that is wrong about the end was not asked to wait again.
    await refused('while the answer it waits for is still written', () => waited(first.turn.id, one))
    ok()
    const t1 = await first.done

    const error = { code: 'timeout', message: 'x' }
    const t2 = { ...t1, id: 'feedc0de' }
    for (const [say, turns, turn] of [
      ['failed', [{ ...t1, status: 'failed' as const, error }], t1.id],
      ['stopped', [{ ...t1, status: 'stopped' as const }], t1.id],
      ['an older one', [t1, t2], t1.id],
      ['none of this side chat', [t1], 'nope'],
      ['still answered', [t1, { ...t2, status: 'answering' as const, answer: '' }], t2.id],
    ] as const) {
      await st.update(chat, (c) => ({ ...c!, turns: [...turns] }))
      await refused(say, () => waited(turn, one))
    }
    await assert.rejects(t.start({ question: 'q', after: { turn: t1.id } }), { code: 'bad-value' })
    await st.update(chat, (c) => ({ ...c!, turns: [t1] }))
    await refused('one sideby does not keep', () => waited(t1.id, other))
    await refused('to another Account than it was given under', () =>
      waited(t1.id, one, { account: 'claude:work' }),
    )
    await refused('with other words than sideby keeps', () => waited(t1.id, one, { question: 'and now?' }))
    // WHY: the same reference can come to name another service: what sideby read then is not what would answer now.
    const record = join(dir, 'drafts', `${chat}.next.json`)
    const read = await readFile(record, 'utf8')
    await writeFile(record, JSON.stringify({ ...JSON.parse(read), service: 'api claude:main' }))
    await refused('to another service under the same Account', () => waited(t1.id, one))
    await writeFile(record, read)

    // WHY: two pages with a card behind one answer, or one request that arrives twice.
    const both = await Promise.allSettled([1, 2].map(() => waited(t1.id, one)))
    const taken = both.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []))
    assert.deepEqual(both.map((x) => (x.status === 'rejected' ? x.reason.code : 'taken')).sort(), [
      'queue-held',
      'taken',
    ])
    await t.until(() => t.runs.length > 1)
    const second = taken[0]!
    assert.deepEqual([t.runs.length, t.of('--permission-mode'), second.turn.queued], [2, 'plan', one])
    const kept = async () => [
      (await sideDraftOf(t.rt, chat))?.question,
      (await sideDraftOf(t.rt, chat, true))?.question,
    ]
    assert.deepEqual(
      await kept(),
      ['and then?', undefined],
      'it waits no more; the same words in the box stay',
    )
    await assert.rejects(waited(t1.id, one), { code: 'queue-held' }, 'the same request once more')
    // WHY: a page that still shows it, and whose user presses Send: the id is spent, so it is not asked twice.
    await assert.rejects(t.start({ chat, question: 'and then?', queued: one }), /asked already/)

    await mode('acceptEdits')
    assert.equal((await keeps(two, 'something else')).armed, true)
    await assert.rejects(keeps(three, 'a second one'), { code: 'queue-full' })
    await mode('bypassPermissions')
    // WHY: a page asks in the moment it hears of the end, which is before `done` is given.
    const heard = t.until(() => t.said.some((ev) => ev.type === 'end' && ev.turn.id === second.turn.id))
    const asked = heard.then(() => waited(second.turn.id, two, { question: 'something else' }))
    ok()
    const next = await second.done
    assert.deepEqual([next.mode, next.status], ['plan', 'done'])
    const third = await asked
    await t.until(() => t.runs.length > 2)
    // WHY: a command that waits says the Account it read when it was given, so no other one answers for it.
    const command = waitSide(t.rt, { chat, follow: true, tools: true }, { sleep: async () => {} })
    ok()
    assert.deepEqual([(await third.done).mode, t.runs.length], ['acceptEdits', 3])
    const { expect, after } = (await command)!
    assert.deepEqual(
      [expect.account, expect.tools, after],
      ['claude:main', true, { turn: third.turn.id, mode: 'bypassPermissions' }],
    )

    // WHY: a stop that was taken while the Host was already ending: the answer is whole, and nothing follows it.
    const fourth = await t.go({ chat, question: 'fourth' }, { flushMs: 60_000 })
    assert.equal((await keeps(three, 'after a stop')).armed, true)
    assert.equal((await stopSide(t.rt, chat)).stopped, true)
    // WHY: the disk fails while the end is published, once for the folder, and then says of the stop's mark that it is
    // not there: the end is said all the same, as for any question, and what could not be looked at counts as a stop.
    const { lstat } = fsp
    let folders = 0
    fsp.lstat = (async (...a: Parameters<typeof lstat>) => {
      const at = String(a[0])
      const code = at.endsWith('.stop') ? 'ENOENT' : at.endsWith('/chats') && !folders++ && 'EIO'
      if (code) throw Object.assign(new Error(code), { code })
      return lstat(...a)
    }) as typeof lstat
    syncBuiltinESMExports()
    ok()
    const t4 = await fourth.done.finally(() => {
      fsp.lstat = lstat
      syncBuiltinESMExports()
    })
    assert.ok(folders > 0, 'the folder was looked at, and failed once')
    assert.deepEqual(
      [t4.status, t4.stopAsked, (await getSide(t.rt, chat)).turns.at(-1)?.stopAsked],
      ['done', true, true],
    )
    await assert.rejects(waited(t4.id, three, { question: 'after a stop' }), /was stopped/)
    assert.deepEqual([t.runs.length, (await kept())[1]], [4, 'after a stop'], 'it stays, and no Host started')
  })
})
