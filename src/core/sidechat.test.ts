import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { it } from 'node:test'
import { diffSnapshots, type FakeHome, fakeHost, snapshot, withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { askSide, getSide, type HostRun, type HostSpawn, removeSide, stopSide } from './sidechat.ts'
import { SidechatStore } from './sidechat-store.ts'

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
