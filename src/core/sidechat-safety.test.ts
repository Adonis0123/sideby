import assert from 'node:assert/strict'
import { chmod, readdir, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { it } from 'node:test'
import { asBuiltin, demoFamily, demoPlugin } from '../../testing/demo.ts'
import { type FakeHome, fakeHost, withFakeHome } from '../../testing/index.ts'
import { historyReader } from '../families/history.ts'
import { BUILTIN_PLUGINS } from '../families/index.ts'
import { RecordTooBig, recordEntries } from '../families/sidechat.ts'
import { createRuntime } from '../runtime.ts'
import { historyIndexPath } from './history.ts'
import type { LiveSession } from './live-sessions.ts'
import { takeFileLock } from './lock.ts'
import { runOrcaBridge } from './orca-bridge.ts'
import {
  askSide,
  chooseSide,
  getSide,
  type HostRun,
  type HostSpawn,
  listSide,
  removeSide,
  type SideExpect,
  sideAccounts,
  sideModels,
} from './sidechat.ts'
import { buildExcerpt, sidePrompt } from './sidechat-excerpt.ts'
import { type SideChat, SidechatStore, type SideTurn } from './sidechat-store.ts'

const root = process.getuid?.() === 0
const SID = '11111111-2222-4333-8444-555555555555'
const J = JSON.stringify
const ALL = { start: 0, bytes: 1_000_000 }
const END = J({ type: 'result', subtype: 'success', usage: {} })
const delta = (text: string) => J({ type: 'stream_event', event: { delta: { text } } })
const says =
  (text: string, seen?: HostRun[]): HostSpawn =>
  async (r, on) => {
    seen?.push(r)
    on.line(delta(text))
    on.line(END)
    return { code: 0, stderr: '' }
  }
const record = `${J({ type: 'user', sessionId: SID, cwd: '/work/demo', message: { role: 'user', content: 'ship it' } })}\n`

async function claude(h: FakeHome) {
  await fakeHost(h, 'claude')
  await h.write('.claude/settings.json', '{}')
  await h.write('.claude.json', J({ oauthAccount: { emailAddress: 'me@example.com' } }))
  await h.write(`.claude/projects/-work-demo/${SID}.jsonl`, record)
}

const turn = (id: string, status: SideTurn['status'], answer = 'a'): SideTurn => ({
  id,
  question: 'q',
  askedAt: '2026-12-28T00:00:00.000Z',
  account: 'claude:main',
  accountLabel: 'main',
  status,
  answer,
})
const chatOf = (n: number, turns: SideTurn[], at = n): SideChat => ({
  id: n.toString(16).padStart(16, '0'),
  session: { account: 'claude:main', accountLabel: 'main', family: 'claude', sessionId: SID, title: 't' },
  title: 'q',
  createdAt: '2026-12-28T00:00:00.000Z',
  updatedAt: new Date(Date.UTC(2026, 11, 28) + at * 1000).toISOString(),
  turns,
  keptRev: 0,
})

it('no key reaches the prompt from the title, an earlier turn or a cut message, and results share one cap', () => {
  const key = ['sk', 'ant', 'abcdefghijklmnopqrstuv0123456789'].join('-')
  const cut = `${'x '.repeat(1_990)}${' '.repeat(5)}${key}`
  const excerpt = buildExcerpt([{ kind: 'user', text: cut }], 'q')
  const prompt = sidePrompt({
    question: `q ${key}`,
    excerpt,
    title: `t ${key}`,
    busy: false,
    earlier: [{ question: `e ${key}`, answer: `a ${key}` }],
  })
  assert.ok(!prompt.includes('sk-ant'), prompt.slice(-400))
  // WHY: CPU time: on a busy machine the clock alone runs past any limit.
  const before = process.cpuUsage()
  const long = { question: 'q', answer: '中'.repeat(200_000) }
  sidePrompt({
    question: '中'.repeat(8_000),
    excerpt: buildExcerpt([{ kind: 'user', text: long.answer }], 'q'),
    title: 't',
    busy: false,
    earlier: [long],
  })
  assert.ok(
    process.cpuUsage(before).user < 2_000_000,
    'a long text without spaces does not hold up the process',
  )

  const entries = Array.from({ length: 460 }, (_, i) => [
    { kind: 'call' as const, id: `c${i}`, tool: 'Bash', input: i < 30 ? 'zebra' : 'ls' },
    { kind: 'result' as const, id: `c${i}`, text: 'out' },
  ]).flat()
  const e = buildExcerpt(entries, 'zebra?')
  assert.equal(e.matched, 12)
  assert.equal(e.text.match(/^ {2}result:/gm)?.length, 40)
})

it('the same Family answers before another, and an API Account keeps its own model', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    await fakeHost(h, 'codex')
    for (const d of ['.codex', '.codex-api']) await h.write(`${d}/config.toml`, 'model = "gpt-own"\n')
    await h.write('.codex/auth.json', J({ tokens: { account_id: 'x' } }), 0o600)
    await h.write('.codex-api/proxy.env', 'OPENAI_API_KEY=fake\n', 0o600)
    await h.write('.claude-api/settings.json', '{}')
    await h.write(
      '.claude-api/proxy.env',
      'ANTHROPIC_MODEL=vendor-model\nANTHROPIC_BASE_URL=http://127.0.0.1:1\n',
      0o600,
    )
    await h.write('.config/sideby/config.json', J({ ask: { account: 'codex:api' } }))
    const id = '01a2b83b-1111-7111-8111-111111111111'
    const file = await h.write(
      `.codex/sessions/2026/12/28/rollout-2026-12-28T00-00-00-${id}.jsonl`,
      `${J({ type: 'session_meta', payload: { id, cwd: '/work/demo' } })}\n${J({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'go' }] } })}\n`,
    )
    const live = [
      {
        sessionId: id,
        account: 'codex:main',
        accountLabel: 'main',
        family: 'codex',
        title: 't',
        transcript:
          typeof file === 'string'
            ? file
            : join(h.home, `.codex/sessions/2026/12/28/rollout-2026-12-28T00-00-00-${id}.jsonl`),
        status: 'idle',
      } as unknown as LiveSession,
    ]
    const rt = await createRuntime({ env: h.env })
    const codex: HostSpawn = async (_r, on) => {
      on.line(J({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } }))
      on.line(J({ type: 'turn.completed', usage: {} }))
      return { code: 0, stderr: '' }
    }
    const a = await askSide(rt, { session: id, question: 'q' }, () => {}, { live, spawn: codex })
    assert.equal((await a.done).account, 'codex:main')

    const runs: HostRun[] = []
    const ask = (more: object) =>
      askSide(rt, { session: SID, question: 'q', account: 'claude:api', ...more }, () => {}, {
        spawn: says('x', runs),
      })
    await assert.rejects(ask({ model: 'opus', effort: 'high' }), { code: 'bad-value' })
    await new SidechatStore(rt.paths.stateDir).updatePrefs((p) => ({
      ...p,
      choices: { 'claude:api': { model: 'opus', effort: 'high' } },
    }))
    const t = await (await ask({})).done
    assert.equal(t.model, 'vendor-model')
    assert.doesNotMatch(runs[0]!.args.join(' '), /--model|--effort/)
    assert.deepEqual((await sideModels(rt, 'claude:api')).efforts, [])

    const back = Math.floor(Date.now() / 1000) + 7200
    await h.write(
      `.codex/sessions/2026/12/28/rollout-2026-12-28T00-00-01-${id.replace('01a2', '01a3')}.jsonl`,
      `${J({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: { used_percent: 100, window_minutes: 300, resets_at: back } } } })}\n`,
    )
    const { accounts } = await sideAccounts(await createRuntime({ env: h.env }), { family: 'codex' })
    const of = (ref: string) => accounts.find((x) => x.ref === ref)
    assert.equal(of('codex:main')?.fullUntil, new Date(back * 1000).toISOString())
    assert.deepEqual([of('claude:api')?.api, of('codex:main')?.api], [true, undefined])
  })
})

it('another process can remove a chat that is answering, and one turn never clears the next', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const rt = await createRuntime({ env: h.env })
    const other = new SidechatStore(rt.paths.stateDir)
    let stopped = false
    let begun = () => {}
    const started = new Promise<void>((resolve) => {
      begun = resolve
    })
    const hang: HostSpawn = (_r, on) =>
      new Promise((resolve) => {
        begun()
        on.signal.addEventListener('abort', () => {
          stopped = true
          resolve({ code: null, stderr: '' })
        })
      })
    const a = await askSide(rt, { session: SID, question: 'q' }, () => {}, { spawn: hang, flushMs: 10 })
    await started
    await other.remove(a.chat.id)
    await a.done
    assert.ok(stopped)
    assert.equal(await other.get(a.chat.id), undefined)
    assert.deepEqual(await readdir(join(rt.paths.stateDir, 'sidechat', 'chats')), [])

    const c = chatOf(2, [turn('aaaa', 'done'), turn('bbbb', 'answering', '')])
    await other.writeLive(c.id, { turn: 'bbbb', answer: 'so far' })
    await other.update(c.id, () => c)
    assert.equal(await other.stop(c.id), 'stopped')
    await other.clearLive(c.id, 'aaaa')
    assert.deepEqual(
      [(await other.get(c.id))!.turns[1]!.status, (await other.get(c.id))!.turns[1]!.answer],
      ['answering', 'so far'],
    )
    assert.equal(await other.mustStop(c.id, 'bbbb'), true)
  })
})

it('pruning leaves a chat that went on after the list was read, and drops the next oldest', async () => {
  await withFakeHome(async (h) => {
    const rt = await createRuntime({ env: h.env })
    const st = new SidechatStore(rt.paths.stateDir)
    for (let i = 1; i <= 51; i++) await st.update(chatOf(i, []).id, () => chatOf(i, [turn('aaaa', 'done')]))
    const list = st.list.bind(st)
    st.list = async (s) => {
      const r = await list(s)
      await st.writeLive(chatOf(1, []).id, { turn: 'bbbb', answer: '' })
      await st.update(chatOf(1, []).id, (c) => ({
        ...c!,
        updatedAt: new Date().toISOString(),
        turns: [...c!.turns, turn('bbbb', 'answering', '')],
      }))
      return r
    }
    await st.prune({ account: 'claude:main', sessionId: SID })
    assert.ok(await st.get(chatOf(1, []).id))
    assert.equal(await st.get(chatOf(2, []).id), undefined)
    assert.equal((await list()).length, 50)
  })
})

it('an answer that could not be saved says so and can still be read', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const rt = await createRuntime({ env: h.env })
    const { update, writeLive } = SidechatStore.prototype
    const full = async () => {
      throw Object.assign(new Error('full'), { code: 'ENOSPC' })
    }
    const spawn: HostSpawn = async (r, on) => {
      Object.assign(SidechatStore.prototype, { update: full, writeLive: full })
      return says('the whole answer')(r, on)
    }
    const a = await askSide(rt, { session: SID, question: 'q' }, () => {}, { spawn })
    try {
      const t = await a.done
      assert.deepEqual([t.status, t.error?.code, t.answer], ['failed', 'not-saved', 'the whole answer'])
      const kept = (await getSide(rt, a.chat.id)).turns[0]!
      assert.deepEqual([kept.status, kept.answer], ['failed', 'the whole answer'])
    } finally {
      Object.assign(SidechatStore.prototype, { update, writeLive })
    }
    const b = await askSide(rt, { chat: a.chat.id, question: 'again' }, () => {}, { spawn: says('two') })
    await b.done
    assert.deepEqual(
      (await getSide(rt, a.chat.id)).turns.map((t) => t.answer),
      ['the whole answer', 'two'],
    )
  })
})

it('a chat never grows past what can be read back', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const rt = await createRuntime({ env: h.env })
    const spawn = says('中'.repeat(200_000))
    const first = await askSide(rt, { session: SID, question: 'q' }, () => {}, { spawn })
    assert.equal((await first.done).answer.length, 200_000)
    const chat = first.chat.id
    let full = false
    for (let i = 0; i < 16 && !full; i++)
      await askSide(rt, { chat, question: 'q' }, () => {}, { spawn }).then(
        (a) => a.done,
        (e: { code?: string }) => {
          assert.equal(e.code, 'chat-full')
          full = true
        },
      )
    assert.ok(full)
    const kept = (await getSide(rt, chat)).turns
    assert.ok(kept.length > 8 && kept.every((t) => t.status === 'done'))
    assert.equal((await listSide(rt)).length, 1)
  })
})

it('five questions at once start four Hosts, and a bridge that closes while it starts up starts none', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const rt = await createRuntime({ env: h.env })
    const go: (() => void)[] = []
    const spawn: HostSpawn = (r, on) => new Promise((res) => go.push(() => res(says('x')(r, on))))
    const all = await Promise.allSettled(
      Array.from({ length: 5 }, () => askSide(rt, { session: SID, question: 'q' }, () => {}, { spawn })),
    )
    assert.deepEqual(
      all.filter((r) => r.status === 'rejected').map((r) => r.reason.code),
      ['too-many'],
    )
    const done = all.flatMap((r) => (r.status === 'fulfilled' ? [r.value.done] : []))
    while (go.length < 4) await new Promise((r) => setTimeout(r, 5))
    for (const g of go) g()
    await Promise.all(done)

    let open: () => void = () => {}
    const ready = new Promise<void>((r) => (open = r))
    let hosts = 0
    const stdin = new PassThrough()
    const ended = runOrcaBridge(stdin, new PassThrough(), {
      getRuntime: async () => {
        await ready
        return rt
      },
      askSide: (r, i, on, d) =>
        askSide(r, i, on, {
          ...d,
          spawn: async () => {
            hosts++
            return { code: 0, stderr: '' }
          },
        }),
    })
    stdin.write(`${J({ id: 1, method: 'sidechat.ask', params: { session: SID, question: 'q' } })}\n`)
    await new Promise((r) => setTimeout(r, 20))
    stdin.end()
    await new Promise((r) => setTimeout(r, 20))
    open()
    await ended
    await new Promise((r) => setTimeout(r, 300))
    assert.equal(hosts, 0)
  })
})

it('an ended Antigravity session is read from its transcript, and a Grok result ends its call', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const id = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
    await h.write(`.gemini/antigravity-cli/conversations/${id}.db`, 'SQLite format 3\0not json')
    await h.write(
      `.gemini/antigravity-cli/brain/${id}/.system_generated/logs/transcript.jsonl`,
      `${J({ type: 'USER_INPUT', content: '<USER_REQUEST>fix the bug</USER_REQUEST>' })}\n${J({ type: 'PLANNER_RESPONSE', content: 'fixed it' })}\n`,
    )
    const rt = await createRuntime({ env: h.env })
    const runs: HostRun[] = []
    const live = [
      {
        sessionId: id,
        account: 'agy:main',
        accountLabel: 'agy',
        family: 'agy',
        title: 't',
        transcript: join(h.home, `.gemini/antigravity-cli/conversations/${id}.db`),
        status: 'idle',
      } as unknown as LiveSession,
    ]
    const a = await askSide(rt, { session: id, question: 'q', account: 'claude:main' }, () => {}, {
      live,
      spawn: says('x', runs),
    })
    await a.done
    assert.match(runs[0]!.input!, /\[user\] fix the bug\n\[assistant\] fixed it/)

    const file = join(h.home, 'chat_history.jsonl')
    await writeFile(
      file,
      `${[
        { type: 'assistant', content: '', tool_calls: [{ id: 'c1', name: 'bash', arguments: '{}' }] },
        { type: 'user', synthetic_reason: 'tool_result', tool_call_id: 'c1', content: 'all good' },
        { type: 'assistant', content: '', tool_calls: [{ id: 'c2', name: 'bash', arguments: '{}' }] },
        { type: 'user', synthetic_reason: 'tool_result', content: 'no id' },
      ]
        .map((r) => J(r))
        .join('\n')}\n`,
    )
    const entries = []
    for await (const e of recordEntries('grok', file, ALL)) entries.push(e)
    const e = buildExcerpt(entries, 'q')
    assert.deepEqual(e.running, [])
    assert.match(e.text, /result: all good[\s\S]*result: no id/)
    assert.ok((await readFile(file, 'utf8')).length)
  })
})

it('no Host starts for a chat that another process stopped or removed during the preparation', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const base = await createRuntime({ env: h.env })
    const other = new SidechatStore(base.paths.stateDir)
    for (const act of ['remove', 'stop'] as const) {
      const rt = Object.assign(Object.create(base) as typeof base, {
        prepareLaunch: async (...a: Parameters<typeof base.prepareLaunch>) => {
          for (const c of await other.list()) await other[act](c.id)
          return base.prepareLaunch(...a)
        },
      })
      const runs: HostRun[] = []
      const deps = { spawn: says('x', runs), flushMs: 60_000 }
      const a = await askSide(rt, { session: SID, question: 'q' }, () => {}, deps)
      assert.equal((await a.done).status, 'stopped')
      assert.equal(runs.length, 0, act)
      const left = (await other.get(a.chat.id))?.turns.map((t) => t.status)
      assert.deepEqual(left, act === 'stop' ? ['stopped'] : undefined)
    }
  })
})

it('a file that cannot be read never looks like an answer that ended or a chat that is gone', {
  skip: root,
}, async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const rt = await createRuntime({ env: h.env })
    const st = new SidechatStore(rt.paths.stateDir)
    const dir = join(rt.paths.stateDir, 'sidechat', 'chats')
    let hosts = 0
    const hang: HostSpawn = (_r, on) => {
      hosts++
      return new Promise((resolve) =>
        on.signal.addEventListener('abort', () => resolve({ code: null, stderr: '' })),
      )
    }
    const a = await askSide(rt, { session: SID, question: 'q' }, () => {}, { spawn: hang, flushMs: 10 })
    const live = join(dir, `${a.chat.id}.${a.turn.id}.live.json`)
    await chmod(live, 0)
    const again = askSide(rt, { chat: a.chat.id, question: 'two' }, () => {}, { spawn: hang })
    await assert.rejects(again, { code: 'busy' })
    for (let i = 1; i <= 50; i++) {
      const c = chatOf(i, [turn('aaaa', 'done')], 9_999_999 + i)
      await st.update(c.id, () => c)
    }
    await st.prune({ account: 'claude:main', sessionId: SID })
    for (let i = 1; i <= 50; i++) await st.remove(chatOf(i, []).id)
    await chmod(live, 0o600)
    assert.equal((await getSide(rt, a.chat.id)).turns[0]!.status, 'answering')
    assert.equal(await st.stop(a.chat.id), 'stopped')
    assert.equal((await a.done).status, 'stopped')
    assert.equal(hosts, 1)

    let file = ''
    const shut: HostSpawn = async (r, on) => {
      await chmod(file, 0)
      return says('the whole answer')(r, on)
    }
    const b = await askSide(
      rt,
      { session: SID, question: 'q' },
      (ev) => {
        if (ev.type === 'start') file = join(dir, `${ev.chat.id}.json`)
      },
      { spawn: shut },
    )
    const t = await b.done
    assert.deepEqual([t.status, t.error?.code], ['failed', 'not-saved'])
    await assert.rejects(getSide(rt, b.chat.id), { code: 'unreadable' })
    await assert.rejects(st.remove(b.chat.id), { code: 'unreadable' })
    await chmod(file, 0o600)
    assert.equal((await getSide(rt, b.chat.id)).turns[0]!.answer, 'the whole answer')

    const proto = SidechatStore.prototype as unknown as { read(f: string): Promise<unknown> }
    const read = proto.read
    const first = join(dir, `${a.chat.id}.json`)
    let failed = 0
    const once: HostSpawn = async (r, on) => {
      proto.read = async function (f) {
        if (f !== first || failed++) return read.call(this, f)
        throw Object.assign(new Error('read'), { code: 'EIO' })
      }
      return says('kept')(r, on)
    }
    try {
      const c = await askSide(rt, { chat: a.chat.id, question: 'q' }, () => {}, { spawn: once })
      assert.equal((await c.done).status, 'done')
      assert.ok(failed > 1)
      assert.equal((await getSide(rt, a.chat.id)).turns[1]!.answer, 'kept')
      const left = (await readdir(dir)).filter((n) => n.startsWith(a.chat.id))
      assert.deepEqual(left, [`${a.chat.id}.json`])
    } finally {
      proto.read = read
    }
  })
})

it('saving an older turn does not take over the answer another process is writing', async () => {
  await withFakeHome(async (h) => {
    const rt = await createRuntime({ env: h.env })
    const st = new SidechatStore(rt.paths.stateDir)
    const c = chatOf(1, [turn('aaaa', 'answering', ''), turn('bbbb', 'answering', '')])
    await st.update(c.id, () => c)
    const file = join(rt.paths.stateDir, 'sidechat', 'chats', `${c.id}.json`)
    const answering = { turn: 'bbbb', pid: process.ppid }
    await writeFile(file, J({ ...c, answering }))
    assert.equal(await st.finish(c.id, turn('aaaa', 'done')), undefined)
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).answering, answering)
  })
})

it("every Family's side chat takes as the user's what its history reader does, and no injected text", async () => {
  await withFakeHome(async (h) => {
    const wrap = 'INJECTED'
    const both = `typed one<system-reminder>${wrap}</system-reminder>`
    const alone = `<environment_context>${wrap}</environment_context>`
    const claudeLine = (content: string, more = {}) => J({ type: 'user', message: { content }, ...more })
    const codexLine = (role: string, text: string) =>
      J({
        type: 'response_item',
        payload: { type: 'message', role, content: [{ type: 'input_text', text }] },
      })
    const pi = (content: string) => J({ type: 'message', message: { role: 'user', content } })
    const agy = (content: string) => J({ type: 'USER_INPUT', content })
    const records: Record<string, string[]> = {
      claude: [
        claudeLine(both, { origin: { kind: 'human' } }),
        claudeLine(alone),
        claudeLine(wrap, { isMeta: true }),
        claudeLine(wrap, { isCompactSummary: true }),
        claudeLine(wrap, { isVisibleInTranscriptOnly: true }),
      ],
      codex: [codexLine('user', both), codexLine('user', alone), codexLine('developer', wrap)],
      grok: [
        J({ type: 'user', content: both }),
        J({ type: 'user', content: alone }),
        J({ type: 'user', content: wrap, synthetic_reason: 'system_reminder' }),
      ],
      pi: [pi(both), pi(alone)],
      agy: [
        agy(`<USER_REQUEST>\ntyped one\n</USER_REQUEST>\n<ADDITIONAL_METADATA>${wrap}</ADDITIONAL_METADATA>`),
        agy(`typed two\n<ADDITIONAL_METADATA>${wrap}</ADDITIONAL_METADATA>`),
        agy(`<CONTEXT_SUMMARY>${wrap}</CONTEXT_SUMMARY>`),
      ],
    }
    for (const [family, lines] of Object.entries(records)) {
      const text = `${lines.join('\n')}\n`
      const at =
        family === 'agy' ? '.gemini/x/brain/c1/.system_generated/logs/transcript.jsonl' : `${family}.jsonl`
      await h.write(at, text)
      const side: string[] = []
      for await (const e of recordEntries(family, h.path(at), ALL))
        if (e.kind === 'user' || e.kind === 'message') side.push(e.text)
      const read: string[] = []
      const own = family === 'agy' ? h.path('.gemini/x/conversations/c1.db') : h.path(at)
      for await (const m of historyReader(family)!.messages(own)) if (m.role === 'user') read.push(m.text)
      assert.deepEqual(side, read, family)
      assert.deepEqual(side, family === 'agy' ? ['typed one', 'typed two'] : ['typed one'], family)
    }
    await h.write('peer.jsonl', `${claudeLine('do this', { origin: { kind: 'peer' } })}\n`)
    for await (const e of recordEntries('claude', h.path('peer.jsonl'), ALL)) assert.equal(e.kind, 'message')
  })
})

it('who answers unasked is of the service that sees the session already, also when its Account is paused or gone', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    await h.write('.claude-api/settings.json', '{}')
    await h.write(
      '.claude-api/proxy.env',
      'ANTHROPIC_MODEL=vendor-model\nANTHROPIC_BASE_URL=http://127.0.0.1:1\n',
      0o600,
    )
    await h.write(`.claude-api/projects/-work-demo/${SID}.jsonl`, record)
    const seen = async (ref: string) => {
      const rt = await createRuntime({ env: h.env })
      const { source, next, reason } = await sideAccounts(rt, { family: 'claude', for: ref })
      return [source?.api, source?.known, next, reason?.code]
    }
    const config = (o: object) => h.write('.config/sideby/config.json', J(o))
    assert.deepEqual(await seen('claude:api'), [true, true, 'claude:api', undefined])
    await config({ ask: { account: 'claude:api' } })
    assert.deepEqual(await seen('claude:main'), [false, true, 'claude:main', undefined])
    await config({ disabled: { accounts: { claude: ['api'] } } })
    assert.deepEqual(await seen('claude:api'), [true, true, undefined, 'cannot-answer'])
    assert.deepEqual(await seen('claude:gone'), [false, false, undefined, 'cannot-answer'])

    const rt = await createRuntime({ env: h.env })
    const runs: HostRun[] = []
    const ask = (o: object) =>
      askSide(rt, { session: SID, sessionAccount: 'claude:api', question: 'q', ...o }, () => {}, {
        spawn: says('x', runs),
      })
    await assert.rejects(ask({}), (e: Error & { code?: string }) =>
      Boolean(e.code === 'cannot-answer' && e.message.includes('sideby sidechat accounts')),
    )
    assert.equal(runs.length, 0)
    assert.equal((await (await ask({ account: 'claude:main' })).done).account, 'claude:main')
  })
})

it('the bridge hands on what the core takes for a question, and its command with a refusal', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    await h.write('.codex/config.toml', '')
    const rt = await createRuntime({ env: h.env })
    const asked: object[] = []
    const [stdin, stdout] = [new PassThrough(), new PassThrough()]
    let out = ''
    stdout.on('data', (d) => (out += d))
    const ended = runOrcaBridge(stdin, stdout, {
      getRuntime: async () => rt,
      askSide: async (r, input, on, deps) => {
        asked.push(input)
        return askSide(r, input, on, deps)
      },
    })
    const lines = [
      {
        method: 'sidechat.ask',
        params: { session: SID, question: 'q', account: 'codex:main', effort: '', remember: false },
      },
      {
        method: 'sidechat.ask',
        params: { session: SID, question: 'q', account: 'codex:main', follow: true, files: [] },
      },
      { method: 'sidechat.accounts', params: {} },
      { method: 'sidechat.bring', params: { chat: 'x', apply: true, text: 'x' } },
    ]
    lines.forEach((l, id) => void stdin.write(`${J({ id, ...l })}\n`))
    const answers = () =>
      out
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
        .filter((r) => typeof r.id === 'number')
        .sort((a, b) => a.id - b.id)
    for (let i = 0; answers().length < lines.length && i < 500; i++)
      await new Promise((r) => setTimeout(r, 10))
    stdin.end()
    await ended
    const plain = { question: 'q', session: SID, account: 'codex:main' }
    assert.deepEqual(asked, [
      { ...plain, effort: '', remember: false },
      { ...plain, follow: true, files: [] },
    ])
    const [first, , list, send] = answers()
    assert.match(send.error, /unknown bridge method/)
    assert.deepEqual([first.code, first.command], ['login-needed', 'sideby login codex:main'])
    const codex = list.result.accounts.find((a: { ref: string }) => a.ref === 'codex:main')
    assert.deepEqual([codex.code, codex.command], ['not-signed-in', 'sideby login codex:main'])
  })
})

it('no Host starts for a chat whose file became unreadable during the preparation, and the chat is kept', {
  skip: root,
}, async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const base = await createRuntime({ env: h.env })
    const st = new SidechatStore(base.paths.stateDir)
    const dir = join(base.paths.stateDir, 'sidechat', 'chats')
    const rt = Object.assign(Object.create(base) as typeof base, {
      prepareLaunch: async (...a: Parameters<typeof base.prepareLaunch>) => {
        for (const c of await st.list()) await chmod(join(dir, `${c.id}.json`), 0o000)
        return base.prepareLaunch(...a)
      },
    })
    const runs: HostRun[] = []
    const a = await askSide(rt, { session: SID, question: 'q' }, () => {}, {
      spawn: says('x', runs),
      flushMs: 60_000,
    })
    await a.done.catch(() => undefined)
    assert.equal(runs.length, 0)
    await chmod(join(dir, `${a.chat.id}.json`), 0o600)
    assert.equal((await st.get(a.chat.id))?.turns.length, 1)
  })
})

it('an Account only shown is used and not remembered, no effort stays none, and why one cannot answer has a code', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    await h.write('.claude-work/settings.json', '{}')
    await h.write('.claude-work/.claude.json', J({ oauthAccount: { emailAddress: 'work@example.com' } }))
    await h.write('.codex/config.toml', '')
    const rt = await createRuntime({ env: h.env })
    const st = new SidechatStore(rt.paths.stateDir)
    const runs: HostRun[] = []
    const ask = async (o: object) =>
      (await askSide(rt, { session: SID, question: 'q', ...o }, () => {}, { spawn: says('x', runs) })).done
    const shown = await ask({ account: 'claude:work', model: 'opus', effort: 'high', remember: false })
    assert.deepEqual([shown.account, shown.model, shown.effort], ['claude:work', 'opus', 'high'])
    assert.deepEqual(await st.prefs(), {})
    const none = await ask({ account: 'claude:work', model: 'opus', effort: '' })
    assert.deepEqual([none.model, none.effort], ['opus', undefined])
    assert.doesNotMatch(runs[1]!.args.join(' '), /--effort/)
    const { accounts } = await sideAccounts(rt)
    const of = (ref: string) => accounts.find((a) => a.ref === ref)
    assert.deepEqual([of('claude:work')?.model, of('claude:work')?.effort], ['opus', undefined])
    assert.deepEqual(
      [of('codex:main')?.canAnswer, of('codex:main')?.code, of('codex:main')?.command],
      [false, 'not-signed-in', 'sideby login codex:main'],
    )
    await assert.rejects(ask({ account: 'codex:main' }), {
      code: 'login-needed',
      command: 'sideby login codex:main',
    })
    const out = await askSide(rt, { session: SID, question: 'q', account: 'claude:work' }, () => {}, {
      spawn: async () => ({ code: 1, stderr: 'Not logged in' }),
    })
    const { error } = await out.done
    assert.deepEqual([error?.code, error?.command], ['login-needed', 'sideby login claude:work'])
  })
})

/** A side chat kept on disk, with one answered question. */
async function kept(h: FakeHome) {
  await claude(h)
  const rt = await createRuntime({ env: h.env })
  const st = new SidechatStore(rt.paths.stateDir)
  const chat = chatOf(1, [turn('aaaa', 'done', 'first')])
  await st.update(chat.id, () => chat)
  return { rt, st, chat, dir: join(rt.paths.stateDir, 'sidechat', 'chats') }
}

it('a chat kept with records of messages an earlier build sent lists, shows and goes with all of them (ADR-0150)', async () => {
  await withFakeHome(async (h) => {
    const { rt, st, chat, dir } = await kept(h)
    const to = { account: 'claude:main', sessionId: SID, label: 'main' }
    const names = ['a', 'b'].map((c) => `${chat.id}.${c.repeat(32)}.sent.json`)
    await writeFile(join(dir, names[0]!), J({ text: 'x', to, pid: 2 ** 30, givenUp: true }))
    await writeFile(join(dir, names[1]!), 'no record')
    await writeFile(join(dir, `.${names[0]}.sideby-0011aabbccdd.tmp`), 'words')
    const foreign = `${chat.id}.20261228.sent.json`
    await writeFile(join(dir, foreign), 'not of sideby')
    const file = await readFile(join(dir, `${chat.id}.json`), 'utf8')
    assert.deepEqual(await listSide(rt), [chat])
    assert.deepEqual(await getSide(rt, chat.id), chat)
    const old = new Date(Date.now() - 25 * 60 * 60_000)
    for (const n of names) await utimes(join(dir, n), old, old)
    await st.prune({ account: 'claude:main', sessionId: SID })
    assert.equal(await readFile(join(dir, `${chat.id}.json`), 'utf8'), file)
    assert.equal((await removeSide(rt, chat.id)).id, chat.id)
    assert.deepEqual(await readdir(dir), [foreign])
  })
})

it('a chat with a broken shape is unreadable: the list shows the others, and nothing changes or removes it', async () => {
  await withFakeHome(async (h) => {
    const b = await kept(h)
    const whole = chatOf(2, [turn('aaaa', 'done')])
    const file = join(b.dir, `${whole.id}.json`)
    const aside = join(b.dir, `${whole.id}.bbbb.live.json`)
    const { session: _s, ...noSession } = whole
    const { answer: _a, ...noAnswer } = turn('aaaa', 'done')
    const old = new Date(Date.now() - 25 * 60 * 60_000)
    for (const bad of [
      { ...noSession, turns: [] },
      { ...whole, session: { ...whole.session, sessionId: 7 } },
      { ...whole, turns: [noAnswer] },
      { ...whole, turns: [null] },
      { ...whole, turns: [{ ...turn('aaaa', 'done'), status: 'fine' }] },
      { ...whole, updatedAt: 'soon' },
      { ...whole, title: undefined },
      { ...whole, answering: { turn: 'aaaa' } },
      { ...whole, answering: { turn: 'aaaa', pid: process.pid } },
      { ...whole, turns: [turn('aaaa', 'answering')], answering: { turn: 'cccc', pid: process.pid } },
      { ...whole, turns: [turn('aaaa', 'answering')] },
    ]) {
      const text = J(bad)
      await writeFile(file, text)
      await writeFile(aside, 'kept')
      await utimes(aside, old, old)
      assert.deepEqual(
        (await listSide(b.rt, { account: 'claude:main', sessionId: SID })).map((c) => c.id),
        [b.chat.id],
        text,
      )
      await b.st.prune({ account: 'claude:main', sessionId: SID })
      const unreadable = { code: 'unreadable' }
      await assert.rejects(getSide(b.rt, whole.id), unreadable)
      await assert.rejects(b.st.remove(whole.id), unreadable)
      await assert.rejects(
        b.st.update(whole.id, (c) => c),
        unreadable,
      )
      await assert.rejects(b.st.stop(whole.id), unreadable)
      assert.deepEqual([await readFile(file, 'utf8'), await readFile(aside, 'utf8')], [text, 'kept'])
    }
  })
})

it('what a dead answering process left goes with its chat or the next cleanup, never what a live one still needs', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const rt = await createRuntime({ env: h.env })
    const st = new SidechatStore(rt.paths.stateDir)
    const DEAD = 2 ** 30
    const prompts = (await st.folder('prompts', true))!
    const chats = (await st.folder('chats', true))!
    const [dead, live, loose] = [1, 2, 3].map((n) => chatOf(n, [turn('aaaa', 'answering', '')])) as [
      SideChat,
      SideChat,
      SideChat,
    ]
    for (const [c, pid] of [
      [dead, DEAD],
      [live, process.pid],
    ] as const) {
      await writeFile(join(chats, `${c.id}.json`), J({ ...c, answering: { turn: 'aaaa', pid } }))
      await st.writeLive(c.id, { turn: 'aaaa', answer: 'so far' })
      await writeFile(join(prompts, `${c.id}.aaaa.${pid}.txt`), 'excerpt')
    }
    const cutOff = join(chats, `.${dead.id}.json.sideby-0011aabbccdd.tmp`)
    await writeFile(cutOff, 'words')
    await writeFile(join(prompts, `${loose.id}.aaaa.${DEAD}.txt`), 'excerpt')
    const old = new Date(Date.now() - 25 * 60 * 60_000)
    await utimes(join(prompts, `${live.id}.aaaa.${process.pid}.txt`), old, old)
    await st.remove(dead.id)
    const left = async (dir: string) => (await readdir(dir)).filter((n) => !n.includes('.lock')).sort()
    assert.deepEqual(await left(chats), [`${live.id}.aaaa.live.json`, `${live.id}.json`])
    assert.deepEqual(await left(prompts), [
      `${live.id}.aaaa.${process.pid}.txt`,
      `${loose.id}.aaaa.${DEAD}.txt`,
    ])

    const tmp = join(chats, `.${loose.id}.json.sideby-0011aabbccdd.tmp`)
    await writeFile(tmp, 'words')
    await utimes(tmp, old, old)
    await st.prune({ account: 'claude:main', sessionId: SID })
    assert.deepEqual(await left(chats), [`${live.id}.aaaa.live.json`, `${live.id}.json`])
    assert.deepEqual(await left(prompts), [`${live.id}.aaaa.${process.pid}.txt`])
    assert.equal((await st.get(live.id))?.turns[0]?.answer, 'so far')

    // ADR-0163: what an answer waited for is of no use to anybody once its process is gone; the text it left still is.
    const ask = { id: 'ab', kind: 'tool' as const, tool: 'Bash', title: 'x', input: 'ls' }
    for (const [c, pid] of [
      [dead, DEAD],
      [live, process.pid],
    ] as const) {
      await writeFile(join(chats, `${c.id}.json`), J({ ...c, answering: { turn: 'aaaa', pid } }))
      await st.writeLive(c.id, { turn: 'aaaa', answer: 'so far', ask })
      await writeFile(join(chats, `${c.id}.aaaa.reply.json`), J({ ask: 'ab', allow: true }))
      for (const e of ['live', 'reply']) await utimes(join(chats, `${c.id}.aaaa.${e}.json`), old, old)
    }
    await st.prune({ account: 'claude:main', sessionId: SID })
    assert.deepEqual(await left(chats), [
      `${dead.id}.aaaa.live.json`,
      `${dead.id}.json`,
      `${live.id}.aaaa.live.json`,
      `${live.id}.aaaa.reply.json`,
      `${live.id}.json`,
    ])
    assert.doesNotMatch(await readFile(join(chats, `${dead.id}.aaaa.live.json`), 'utf8'), /"ask"/)
    assert.equal((await st.get(dead.id))?.turns[0]?.answer, 'so far')
  })
})

it('a follow-up knows an answer that ended while it was prepared, and the first request is seen past a huge result', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const base = await createRuntime({ env: h.env })
    const runs: HostRun[] = []
    const first = await askSide(base, { session: SID, question: 'Q1' }, () => {}, { spawn: says('A1') })
    await first.done
    let go: () => void = () => {}
    let waits: () => void = () => {}
    const paused = new Promise<void>((r) => (go = r))
    const there = new Promise<void>((r) => (waits = r))
    const slow = Object.assign(Object.create(base) as typeof base, {
      accounts: async () => {
        waits()
        await paused
        return base.accounts()
      },
    })
    const chat = first.chat.id
    const third = askSide(slow, { chat, question: 'Q3' }, () => {}, { spawn: says('A3', runs) })
    await there
    await (await askSide(base, { chat, question: 'Q2' }, () => {}, { spawn: says('A2') })).done
    go()
    await (await third).done
    assert.match(runs[0]!.input!, /Q1[\s\S]*A1[\s\S]*Q2[\s\S]*A2[\s\S]*The question: Q3/)

    const line = (type: string, content: unknown) =>
      J({ type, sessionId: SID, message: { role: type, content } })
    const big = 'x'.repeat(8_400_000)
    await h.write(
      `.claude/projects/-work-demo/${SID}.jsonl`,
      `${line('user', 'ship the cart')}\n${line('assistant', [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }])}\n${line('user', [{ type: 'tool_result', tool_use_id: 't1', content: big }])}\n`,
    )
    await (await askSide(base, { session: SID, question: 'q' }, () => {}, { spawn: says('x', runs) })).done
    assert.match(runs[1]!.input!, /\[user\] ship the cart/)
  })
})

it('an Account set for AI Tasks that has used its quota does not answer unasked, but does when the user names it', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const day = new Date().toISOString().slice(0, 10).replaceAll('-', '/')
    const resets = Math.floor(Date.now() / 1000) + 7200
    await fakeHost(h, 'codex')
    for (const [dir, used] of [
      ['.codex', 100],
      ['.codex-team', 20],
    ] as const) {
      await h.write(`${dir}/config.toml`, 'model = "gpt-own"\n')
      await h.write(`${dir}/auth.json`, J({ tokens: { account_id: dir } }), 0o600)
      const window = { used_percent: used, window_minutes: 300, resets_at: resets }
      await h.write(
        `${dir}/sessions/${day}/rollout-q.jsonl`,
        `${J({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: window } } })}\n`,
      )
    }
    for (const config of [{ ask: { account: 'codex:main' } }, {}]) {
      await h.write('.config/sideby/config.json', J(config))
      const rt = await createRuntime({ env: h.env })
      assert.equal((await sideAccounts(rt, { for: 'codex:main' })).next, 'codex:team', J(config))
    }
    const spawn: HostSpawn = async (_r, on) => {
      on.line(J({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } }))
      on.line(J({ type: 'turn.completed', usage: {} }))
      return { code: 0, stderr: '' }
    }
    const rt = await createRuntime({ env: h.env })
    const a = await askSide(rt, { session: SID, question: 'q', account: 'codex:main' }, () => {}, { spawn })
    assert.equal((await a.done).account, 'codex:main')
  })
})

it('cleanup deletes only what sideby writes itself, and keeps the prompt of a process it cannot look at (ADR-0150)', async () => {
  await withFakeHome(async (h) => {
    const b = await kept(h)
    const id = b.chat.id
    const gone = 'f'.repeat(16)
    const prompts = (await b.st.folder('prompts', true))!
    const DEAD = 2 ** 30
    const request = '1'.repeat(16)
    const old = new Date(Date.now() - 25 * 60 * 60_000)
    const foreign = [id, gone].flatMap((x) => [
      `${x}.json.bak`,
      `${x}.notes`,
      `.${x}.notes.tmp`,
      `.${x}.json.tmp`,
      `.${x}.notes.sideby-0011aabbccdd.tmp`,
      `${x}.sent.json`,
      `${x}.aaaa.json`,
    ])
    const own = [
      `${id}.aaaa.live.json`,
      `${id}.aaaa.stop`,
      `${id}.${request}.sent.json`,
      `.${id}.json.sideby-0011aabbccdd.tmp`,
      `.${gone}.${request}.sent.json.sideby-0011aabbccdd.tmp`,
      `${gone}.aaaa.live.json`,
    ]
    for (const name of [...foreign, ...own]) {
      await writeFile(join(b.dir, name), name)
      await utimes(join(b.dir, name), old, old)
    }
    const notes = [`${id}.txt`, `${id}.aaaa.${DEAD}.txt.bak`]
    for (const name of [...notes, `${id}.aaaa.${DEAD}.txt`]) await writeFile(join(prompts, name), name)
    await b.st.remove(id)
    await b.st.prune({ account: 'claude:main', sessionId: SID })
    assert.deepEqual((await readdir(b.dir)).sort(), [...foreign].sort())
    for (const name of foreign) assert.equal(await readFile(join(b.dir, name), 'utf8'), name)
    assert.deepEqual((await readdir(prompts)).sort(), [...notes].sort())

    // WHY: a link to itself: the name is there and `stat` fails, as when a disk or a permission is away for a moment.
    const away = `${gone}.aaaa.${process.pid}.txt`
    await symlink(away, join(prompts, away))
    await b.st.prune({ account: 'claude:main', sessionId: SID })
    assert.ok((await readdir(prompts)).includes(away))

    // WHY: a prompt that is no text fails after its file was made, as a full disk does.
    const cut = {
      get [Symbol.asyncIterator]() {
        return async function* () {
          yield 'the first part'
          throw Object.assign(new Error('full'), { code: 'ENOSPC' })
        }
      },
    }
    await assert.rejects(b.st.writePrompt(gone, 'bbbb', cut as unknown as string), { code: 'ENOSPC' })
    assert.ok(!(await readdir(prompts)).some((n) => n.includes('.bbbb.')))
  })
})

it('a question starts nothing when what would answer is not what the user saw, and says what it is now (ADR-0150)', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    await h.write('.claude-api/settings.json', '{}')
    await h.write(
      '.claude-api/proxy.env',
      'ANTHROPIC_MODEL=own-model\nANTHROPIC_BASE_URL=http://127.0.0.1:1\n',
      0o600,
    )
    const rt = await createRuntime({ env: h.env })
    const runs: HostRun[] = []
    const ask = (account: string, expect: SideExpect, more = {}) =>
      askSide(rt, { session: SID, question: 'q', account, expect, ...more }, () => {}, {
        spawn: says('x', runs),
      })
    const st = new SidechatStore(rt.paths.stateDir)
    const read = 'part' as const
    const own = { service: 'api claude:api', source: 'claude', model: 'own-model', effort: '', read }
    const seen = { service: 'claude', source: 'claude', model: 'opus', effort: 'high', read }
    const named = { model: 'opus', effort: 'high' }
    for (const [account, expect, more] of [
      ['claude:api', { ...own, service: 'claude' }, {}],
      ['claude:api', seen, named],
      ['claude:main', { ...seen, source: 'api claude:main' }, named],
      ['claude:main', { ...seen, model: 'sonnet' }, named],
      ['claude:main', { ...seen, effort: 'low' }, named],
      ['claude:main', seen, {}],
    ] as const)
      await assert.rejects(ask(account, expect, more), (e: Error & { code?: string; choice?: object }) => {
        assert.equal(e.code, 'cannot-answer')
        assert.deepEqual(
          e.choice,
          account === 'claude:api'
            ? { account, ...own, tools: false }
            : {
                account,
                tools: false,
                ...seen,
                ...(more === named ? {} : { model: 'sonnet', effort: 'low' }),
              },
        )
        return true
      })
    assert.deepEqual([runs.length, await st.list(), await st.prefs()], [0, [], {}])
    await (await ask('claude:api', own)).done
    await (await ask('claude:main', seen, named)).done
    assert.equal(runs.length, 2)
  })
})

it('what the user saw is looked at again after their choice was saved and right before the Host starts (ADR-0150)', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    await h.write('.claude-work/settings.json', '{}')
    await h.write('.claude-work/.claude.json', J({ oauthAccount: { emailAddress: 'work@example.com' } }))
    const rt = await createRuntime({ env: h.env })
    const st = new SidechatStore(rt.paths.stateDir)
    const runs: HostRun[] = []
    const keyed = (dir: string, model: string) =>
      h.write(`${dir}/proxy.env`, `ANTHROPIC_MODEL=${model}\nANTHROPIC_BASE_URL=http://127.0.0.1:1\n`, 0o600)
    await st.folder('chats', true)
    const prefs = join(rt.paths.stateDir, 'sidechat', 'prefs.json')
    const source = 'claude'
    const read = 'part' as const
    const seen = { service: 'claude', source, model: 'opus', effort: 'low', read }
    const own = { service: 'api claude:work', source, model: 'own', effort: '', read }
    const ask = (o: object, r = rt) =>
      askSide(r, { session: SID, question: 'q', ...o }, () => {}, { spawn: says('x', runs) })
    const named = { account: 'claude:work', model: 'opus', expect: seen }
    const api = { account: 'claude:work', expect: own }
    const plain = () => rm(h.path('.claude-work/proxy.env'), { force: true })
    for (const [before, asked, change, choice] of [
      [plain, named, () => keyed('.claude-work', 'own'), own],
      [plain, named, () => keyed('.claude', 'x'), { source: 'api claude:main' }],
      [() => keyed('.claude-work', 'own'), api, () => keyed('.claude-work', 'other'), { model: 'other' }],
    ] as const) {
      const start = async () => {
        await rm(h.path('.claude/proxy.env'), { force: true })
        await before()
      }
      await start()
      const free = (await takeFileLock(`${prefs}.lock`, { staleMs: 10_000, beatMs: 2_000 }))!
      const held = ask(asked)
      held.catch(() => {})
      await new Promise((r) => setTimeout(r, 400))
      await change()
      await free()
      await assert.rejects(held, (e: Error & { code?: string; choice?: object }) => {
        assert.equal(e.code, 'cannot-answer')
        assert.deepEqual(e.choice, { account: 'claude:work', tools: false, ...asked.expect, ...choice })
        return true
      })
      assert.deepEqual(await st.list(), [])

      await start()
      const late = Object.assign(Object.create(rt) as typeof rt, {
        prepareLaunch: async (...a: Parameters<typeof rt.prepareLaunch>) => {
          const ready = await rt.prepareLaunch(...a)
          await change()
          return ready
        },
      })
      const a = await ask(asked, late)
      const { status, error } = await a.done
      assert.deepEqual([status, error?.code], ['failed', 'cannot-answer'])
      assert.deepEqual(error?.choice, { account: 'claude:work', tools: false, ...asked.expect, ...choice })
      await st.remove(a.chat.id)
      assert.equal(runs.length, 0)
    }
    await rm(h.path('.claude/proxy.env'), { force: true })
    await plain()
    assert.equal((await (await ask(named)).done).status, 'done')
    assert.equal(runs.length, 1)
  })
})

it('a kept or listed session is that very one; only what a user typed may be the start of an id (ADR-0150)', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const other = `${SID}-new`
    const line = J({ type: 'user', sessionId: other, message: { role: 'user', content: 'other work' } })
    await h.write(`.claude/projects/-work-demo/${other}.jsonl`, `${line}\n`)
    const live = [
      {
        sessionId: other,
        account: 'claude:main',
        accountLabel: 'main',
        family: 'claude',
        title: 'other',
        transcript: h.path(`.claude/projects/-work-demo/${other}.jsonl`),
        status: 'idle',
      } as unknown as LiveSession,
    ]
    const { rt, chat } = await kept(h)
    const runs: HostRun[] = []
    const ask = async (o: object) =>
      (await askSide(rt, { question: 'q', ...o }, () => {}, { live, spawn: says('x', runs) })).done
    const from = { session: SID, sessionAccount: 'claude:main' }
    for (const o of [{ chat: chat.id }, from]) {
      await ask(o)
      assert.match(runs.at(-1)!.input!, /ship it/)
      assert.ok(!runs.at(-1)!.input!.includes('other work'))
    }
    await rm(h.path(`.claude/projects/-work-demo/${SID}.jsonl`))
    const again = await createRuntime({ env: h.env })
    for (const o of [{ chat: chat.id }, from, { ...from, session: SID.slice(0, 8) }])
      await assert.rejects(
        askSide(again, { question: 'q', ...o }, () => {}, { live, spawn: says('x', runs) }),
        (e: { code?: string }) => ['no-session', 'record-unreadable'].includes(e.code ?? ''),
      )
    assert.equal(runs.length, 2)
    await ask({ ...from, session: SID.slice(0, 8), typed: true })
    assert.match(runs[2]!.input!, /other work/)
  })
})

it('of a record only its first 2 MB and last 8 MB are read, and a plugin record over that not at all (ADR-0150)', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const said = (content: string) =>
      J({ type: 'user', sessionId: SID, cwd: '/work/demo', message: { role: 'user', content } })
    const noise = J({ type: 'progress', data: 'x'.repeat(1_000_000) })
    const path = `.claude/projects/-work-demo/${SID}.jsonl`
    const long = [
      said('first ask'),
      ...Array(3).fill(noise),
      said('zebra early'),
      ...Array(9).fill(noise),
      said('last ask'),
    ]
    await h.write(path, `${long.join('\n')}\n`)
    const rt = await createRuntime({ env: h.env })
    const reader = historyReader('claude')!
    const { messages, scanMessages, parse, toolText } = reader
    let wholes = 0
    const whole = () => {
      wholes++
      throw new Error('the whole record was read')
    }
    Object.assign(reader, { messages: whole, parse: whole, toolText: whole })
    if (scanMessages) reader.scanMessages = whole
    const runs: HostRun[] = []
    const ask = async () =>
      (await askSide(rt, { session: SID, question: 'zebra' }, () => {}, { live: [], spawn: says('x', runs) }))
        .done
    try {
      await ask()
      assert.match(runs[0]!.input!, /first ask[\s\S]*last ask/)
      assert.ok(!runs[0]!.input!.includes('zebra early'))
      await h.write(
        path,
        `${[...Array(3).fill(noise), said('late first'), ...Array(9).fill(noise), said('last ask')].join('\n')}\n`,
      )
      await ask()
      assert.ok(!runs[1]!.input!.includes('late first'))
      assert.deepEqual(
        (await listSide(rt)).map((c) => c.session.title),
        ['last ask', 'first ask'],
      )
      assert.equal(wholes, 0)
      await assert.rejects(readdir(dirname(historyIndexPath(rt))), { code: 'ENOENT' })
    } finally {
      Object.assign(reader, { messages, scanMessages, parse, toolText })
    }

    let reads = 0
    const plugin = {
      history: {
        messages: async function* () {
          reads++
          for (let i = 0; i < 20; i++) yield { role: 'user' as const, text: 'x'.repeat(100) }
        },
      },
    }
    const families = new Map([['demo', plugin]]) as never
    const read = async (start: number, bytes: number) => {
      let n = 0
      for await (const _ of recordEntries('demo', h.path(path), { start, bytes }, families)) n++
      return n
    }
    await assert.rejects(read(1, 5_000), RecordTooBig)
    assert.equal(reads, 0)
    await assert.rejects(read(0, 1_000), RecordTooBig)
    assert.equal(await read(0, 5_000), 20)
  })
})

it('an answer over the limit is kept, says that its end is missing and is no answer for the next question (ADR-0150)', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    const rt = await createRuntime({ env: h.env })
    const parts =
      (...sizes: number[]): HostSpawn =>
      async (_r, on) => {
        for (const n of sizes) on.line(delta('b'.repeat(n)))
        on.line(END)
        return { code: 0, stderr: '' }
      }
    let chat = ''
    for (const [sizes, status, code] of [
      [[200_000], 'done', undefined],
      [[200_001], 'failed', 'answer-cut'],
      [[150_000, 50_000, 1], 'failed', 'answer-cut'],
    ] as const) {
      const a = await askSide(rt, { session: SID, question: 'q' }, () => {}, { spawn: parts(...sizes) })
      const end = await a.done
      assert.deepEqual([end.status, end.error?.code, end.answer.length], [status, code, 200_000])
      chat = a.chat.id
    }
    const runs: HostRun[] = []
    await (await askSide(rt, { chat, question: 'and?' }, () => {}, { spawn: says('x', runs) })).done
    assert.ok(!runs[0]!.input!.includes('Earlier in this side chat'))
  })
})

it('an Antigravity model says its effort itself, so none is shown, kept or accepted beside it (ADR-0150)', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    await fakeHost(h, 'agy')
    await h.write('.gemini/antigravity-cli/settings.json', '{}')
    const rt = await createRuntime({ env: h.env })
    const st = new SidechatStore(rt.paths.stateDir)
    await st.updatePrefs(() => ({
      pins: { claude: { account: 'agy:main', service: 'agy', model: 'gem-medium', effort: 'medium' } },
    }))
    const shown = (await sideAccounts(rt, { family: 'claude' })).accounts.find((x) => x.ref === 'agy:main')
    assert.deepEqual([shown?.model, shown?.effort], ['gem-medium', undefined])
    const runs: HostRun[] = []
    const ask = (o: object) =>
      askSide(rt, { session: SID, question: 'q', account: 'agy:main', ...o }, () => {}, {
        spawn: says('x', runs),
      })
    await assert.rejects(ask({ effort: 'high' }), { code: 'bad-value' })
    const said = { for: 'claude:main', account: 'agy:main', model: 'gem-high', effort: 'high' }
    await assert.rejects(chooseSide(rt, said), { code: 'bad-value' })
    assert.equal((await sideAccounts(rt, { for: 'claude:main' })).pin?.effort, undefined)
    const a = await ask({ expect: { model: 'gem-medium', effort: '' } })
    await a.done
    assert.equal(a.turn.effort, undefined)
    assert.ok(runs[0]!.args.includes('--model') && !runs[0]!.args.includes('--effort'))
  })
})

it('a session of a plugin is found by the name of its record, whose size is looked at before anything reads it (ADR-0150)', async () => {
  await withFakeHome(async (h) => {
    await claude(h)
    let reads = 0
    const read = () => {
      reads++
      throw new Error('read')
    }
    const history = {
      list: async (a: { dir: string }) =>
        (await readdir(join(a.dir, 'sessions'))).map((n) => ({
          path: join(a.dir, 'sessions', n),
          sig: n,
          mtimeMs: 1,
        })),
      parse: read,
      async *messages(path: string) {
        yield { role: 'user' as const, text: await readFile(path, 'utf8') }
      },
      resumeArgs: () => [],
    }
    await h.write('.demo/rules.md', 'x')
    await h.write('.demo/sessions/demo-0001.json', 'small ask')
    await h.write('.demo/sessions/demo-0002.json', 'x'.repeat(8 * 1024 * 1024 + 1))
    const rt = await createRuntime({
      env: h.env,
      builtins: [...BUILTIN_PLUGINS, asBuiltin(demoPlugin(demoFamily({ history })))],
    })
    const runs: HostRun[] = []
    const ask = (session: string) =>
      askSide(rt, { session, sessionAccount: 'demo:main', account: 'claude:main', question: 'q' }, () => {}, {
        live: [],
        spawn: says('x', runs),
      })
    await (await ask('demo-0001')).done
    assert.match(runs[0]!.input!, /small ask/)
    history.messages = read as never
    await assert.rejects(ask('demo-0002'), { code: 'record-too-big' })
    assert.deepEqual([reads, runs.length], [0, 1])
  })
})
