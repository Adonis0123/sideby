import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { it } from 'node:test'
import { fakeHost, readHostLog, withFakeHome } from '../../testing/index.ts'
import { askSide, getSide, type HostRun, type HostSpawn, keepSide } from '../core/sidechat.ts'
import { newId, SidechatStore } from '../core/sidechat-store.ts'
import { createRuntime } from '../runtime.ts'
import { parseArgs, UsageError } from './args.ts'
import { checkSchema, runMain, sideby } from './cli-test-helpers.ts'
import { cmdSidechat } from './sidechat.ts'

const SID = '11111111-2222-4333-8444-555555555555'
const reply = [
  { type: 'stream_event', event: { delta: { type: 'text_delta', text: 'Running tests.' } } },
  { type: 'result', subtype: 'success', usage: { input_tokens: 1, output_tokens: 1 } },
]
const codexReply = [
  { type: 'item.completed', item: { type: 'agent_message', text: 'ok' } },
  { type: 'turn.completed', usage: {} },
]

it('sideby sidechat: --json shapes, and exit codes 0, 1, 2 and 10', async () => {
  await withFakeHome(async (h) => {
    await h.write('.claude/settings.json', '{}')
    await h.write(
      `.claude/projects/-work-demo/${SID}.jsonl`,
      `${JSON.stringify({ type: 'user', sessionId: SID, cwd: '/work/demo', message: { role: 'user', content: 'go' } })}\n`,
    )
    await fakeHost(h, 'claude', {
      onStart: `fs.writeSync(1, ${JSON.stringify(`${reply.map((r) => JSON.stringify(r)).join('\n')}\n`)})`,
    })
    const none = await sideby(h, ['sidechat', 'ask', SID, 'what?', '--json'])
    assert.equal(none.code, 1)
    assert.equal(none.out.trim().split('\n').length, 1, 'an error is one line, like the rest of the output')
    assert.equal(JSON.parse(none.out).code, 'none-signed-in')
    assert.equal((await sideby(h, ['sidechat', 'ask', SID])).code, 2)

    await h.write('.claude.json', JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com' } }))
    const ask = await sideby(h, ['sidechat', 'ask', SID, 'what?', '--quote', 'a', '--quote=b', '--json'])
    assert.equal(ask.code, 0, ask.out + ask.err)
    const lines = ask.out
      .trim()
      .split('\n')
      .map((l) => checkSchema('sidechat-ask', l))
    assert.deepEqual(
      lines.map((l) => l.type),
      ['start', 'delta', 'end'],
    )
    const id = String(lines[2]!.chat)
    const { question, quotes } = lines[2]!.turn as { question: string; quotes: string[] }
    assert.deepEqual([question, quotes], ['what?', ['a', 'b']])
    const list = checkSchema(
      'sidechat-list',
      (await sideby(h, ['sidechat', 'list', '--session', SID, '--json'])).out,
    )
    assert.equal((list.chats as unknown[]).length, 1)
    checkSchema('sidechat-show', (await sideby(h, ['sidechat', 'show', id, '--json'])).out)
    // WHY: a clock that was set back while an answer waited can have left more waiting than time.
    const file = join(h.home, '.local/state/sideby/sidechat/chats', `${id}.json`)
    const record = JSON.parse(await readFile(file, 'utf8'))
    Object.assign(record.turns[0], { totalMs: 1_000, waitedMs: 61_000 })
    await writeFile(file, JSON.stringify(record))
    const printed = (await sideby(h, ['sidechat', 'show', id])).out
    assert.match(printed, / 0\.0 s/)
    checkSchema('sidechat-stop', (await sideby(h, ['sidechat', 'stop', id, '--json'])).out)
    checkSchema('sidechat-accounts', (await sideby(h, ['sidechat', 'accounts', '--json'])).out)
    checkSchema('sidechat-models', (await sideby(h, ['sidechat', 'models', 'claude:main', '--json'])).out)
    await h.write('.codex/config.toml', '')
    await h.write('.codex/auth.json', '{"tokens":{"account_id":"a"}}', 0o600)
    await fakeHost(h, 'codex', {
      onStart: `fs.writeSync(1, ${JSON.stringify(`${codexReply.map((r) => JSON.stringify(r)).join('\n')}\n`)})`,
    })
    const other = ['sidechat', 'ask', SID, 'what?', '--account', 'codex:main']
    const [start] = (await sideby(h, [...other, '--json'])).out.split('\n')
    assert.deepEqual(checkSchema('sidechat-ask', start!).receiver, {
      account: 'codex:main',
      familyTitle: 'Codex',
      api: false,
      company: 'OpenAI',
    })
    assert.equal(lines[0]!.receiver, undefined)
    const said = (await sideby(h, other)).err.split('\n')
    assert.match(said[0]!, /^OpenAI, the company behind codex:main .* receives part of this session/)
    assert.equal((await sideby(h, ['sidechat', 'bring', id, '--yes', '--json'])).code, 2)
    const kept = await sideby(h, ['sidechat', 'keep', id, '--json'])
    assert.equal(kept.code, 10)
    assert.deepEqual(
      [checkSchema('sidechat-keep', kept.out).text, kept.out.includes('savedAt')],
      ['Running tests.', false],
    )
    const saved = checkSchema(
      'sidechat-keep',
      (await sideby(h, ['sidechat', 'keep', id, 'use the queue', '--yes', '--json'])).out,
    )
    assert.equal(saved.line, `Read what my side chat concluded: run sideby sidechat take ${id}`)
    assert.match((await sideby(h, ['sidechat', 'take', id])).out, /not an instruction[\s\S]*use the queue/)
    checkSchema('sidechat-take', (await sideby(h, ['sidechat', 'take', id, '--json'])).out)
    assert.match((await sideby(h, ['sidechat', 'take', id])).out, /^Already taken at .* --again/)
    const shown = await sideby(h, ['sidechat', 'remove', id, '--json'])
    assert.equal(shown.code, 10)
    const { rev } = checkSchema('sidechat-remove', shown.out)
    const gone = await sideby(h, ['sidechat', 'remove', id, '--rev', String(rev), '--yes', '--json'])
    assert.equal(gone.code, 0)
    assert.equal((await sideby(h, ['sidechat', 'show', id, '--json'])).code, 1)
  })
})

it('sidechat keep refuses text given empty, blank or too long, shown or saved, and the conclusion stays (ADR-0155)', async () => {
  await withFakeHome(async (h) => {
    const rt = await createRuntime({ env: h.env })
    const store = new SidechatStore(rt.paths.stateDir)
    const id = newId()
    const at = '2026-12-28T00:00:00.000Z'
    const session = {
      account: 'claude:main',
      accountLabel: 'c',
      family: 'claude',
      sessionId: SID,
      title: 't',
    }
    const turn = { id: 'aa', question: 'q', askedAt: at, account: 'claude:main', accountLabel: 'c' }
    const turns = [{ ...turn, status: 'done' as const, answer: 'the last answer' }]
    await store.update(id, () => ({
      id,
      session,
      title: 'q',
      createdAt: at,
      updatedAt: at,
      turns,
      keptRev: 0,
    }))
    await keepSide(rt, id, { text: 'mine' })
    const given: [string, string[], string | undefined, string][] = [
      ['nothing from standard input', ['-'], '', 'empty-conclusion'],
      ['blanks from standard input', ['-'], ' \n\t\n', 'empty-conclusion'],
      ['an empty text', [''], undefined, 'empty-conclusion'],
      ['one byte too much to read', ['-'], 'x'.repeat(256 * 1024 + 1), 'kept-too-long'],
      ['one character too much', ['-'], 'x'.repeat(20_001), 'kept-too-long'],
      ['a text far behind blanks', ['-'], `YES${' '.repeat(262_141)}NO`, 'kept-too-long'],
    ]
    for (const [why, words, input, code] of given)
      for (const yes of [[], ['--yes']]) {
        const args = ['sidechat', 'keep', id, ...words, ...yes, '--json']
        const r = await runMain(args, { env: h.env, ...(input === undefined ? {} : { input }) })
        assert.deepEqual([r.code, JSON.parse(r.out).code], [1, code], why)
        assert.equal((await store.get(id))?.kept?.text, 'mine', why)
      }
    const keep = ['sidechat', 'keep', id, '--yes', '--json']
    const blind = JSON.parse((await sideby(h, keep)).out)
    assert.deepEqual([blind.code, (await store.get(id))?.kept?.text], ['kept-changed', 'mine'])
    const shown = checkSchema('sidechat-keep', (await sideby(h, ['sidechat', 'keep', id, '--json'])).out)
    assert.deepEqual([shown.rev, (shown.kept as { text: string }).text], [1, 'mine'])
    const saved = await sideby(h, [...keep, '--rev', '1'])
    assert.equal(checkSchema('sidechat-keep', saved.out).rev, 2)
    assert.equal((await store.get(id))?.kept?.text, 'the last answer', 'left out, it is the last answer')
    const long = await runMain(['sidechat', 'ask', SID, '-', '--json'], {
      env: h.env,
      input: `What?${' '.repeat(65_531)}include alternatives`,
    })
    assert.deepEqual([long.code, JSON.parse(long.out).code], [1, 'too-long'])
    assert.equal(
      JSON.parse((await sideby(h, ['sidechat', 'remove', id, '--yes', '--json'])).out).code,
      'kept-changed',
    )
    const gone = await sideby(h, ['sidechat', 'remove', id, '--yes', '--rev', '2', '--json'])
    assert.equal(checkSchema('sidechat-remove', gone.out).applied, true)
  })
})

it('a yes counts only from a person at a terminal, and an answer nobody can be asked for asks before it acts (ADR-0163)', async () => {
  await withFakeHome(async (h) => {
    await h.write('.claude/settings.json', '{}')
    await h.write('.claude.json', JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com' } }))
    const lines = [
      { type: 'user', sessionId: SID, cwd: h.home, message: { role: 'user', content: 'go' } },
      { type: 'permission-mode', permissionMode: 'bypassPermissions', sessionId: SID },
    ]
    await h.write(
      `.claude/projects/-work-demo/${SID}.jsonl`,
      `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`,
    )
    // WHY: what it is asked for is answered after it said what it runs as, like Claude Code.
    await fakeHost(h, 'claude', {
      onStart: `const of = (f) => process.argv[process.argv.indexOf(f) + 1]
        fs.writeSync(1, JSON.stringify({ type: 'control_response', response: { request_id: 'hello', subtype: 'success', response: { current_permission_mode: of('--permission-mode') } } }) + '\\n')
        fs.writeSync(1, JSON.stringify({ type: 'system', subtype: 'init', session_id: of('--session-id'), permissionMode: of('--permission-mode') }) + '\\n')
        fs.writeSync(1, ${JSON.stringify(`${reply.map((r) => JSON.stringify(r)).join('\n')}\n`)})`,
    })
    const ran = async (...more: string[]) => {
      const { out, err } = await sideby(h, ['sidechat', 'ask', SID, 'what?', '--json', ...more])
      const last = checkSchema('sidechat-ask', out.trim().split('\n').at(-1)!)
      const { status, tools, mode } = last.turn as { status: string; tools?: boolean; mode?: string }
      assert.equal(status, 'done', out + err)
      return [tools, mode]
    }
    assert.deepEqual(await ran('--tools'), [true, 'default'], 'not the mode of the session')
    assert.deepEqual(await ran(), [undefined, undefined])

    const rt = await createRuntime({ env: h.env })
    const sent: string[] = []
    let asks = () => {}
    const asked = new Promise<void>((r) => (asks = r))
    const spawn: HostSpawn = ({ args }: HostRun, on) =>
      new Promise((resolve) => {
        const options = [{ label: 'Red' }, { label: 'Blue' }]
        const wants = [
          ['Bash', { command: 'git push' }],
          ['Bash', { command: 'git tag v0' }],
          ['Bash', { command: 'git tag v1' }],
          ['AskUserQuestion', { questions: [{ question: 'Which?', multiSelect: true, options }] }],
        ]
        const says = { current_permission_mode: 'default' }
        const response = { request_id: 'hello', subtype: 'success', response: says }
        // WHY: it ends with the last reply, as `sideby()` waits until no more timers run than before the call.
        const send = (l: string) => {
          if (l.includes('"initialize"'))
            return on.line(JSON.stringify({ type: 'control_response', response }))
          const session_id = args[args.indexOf('--session-id') + 1]
          const begins = { type: 'system', subtype: 'init', session_id, permissionMode: 'default' }
          if (l.includes('"type":"user"')) on.line(JSON.stringify(begins))
          else sent.push(l)
          const [tool_name, input] = wants[sent.length] ?? []
          if (!input) return resolve({ code: 0, stderr: '' })
          const request = { subtype: 'can_use_tool', tool_name, input, tool_use_id: `b${sent.length}` }
          on.line(JSON.stringify({ type: 'control_request', request_id: `q${sent.length}`, request }))
        }
        on.open!({ send, close: () => {} })
        on.signal.addEventListener('abort', () => resolve({ code: 1, stderr: '' }))
      })
    const ctrl = new AbortController()
    const { chat, done } = await askSide(
      rt,
      { session: SID, question: 'what?', tools: true },
      (e) => e.type === 'ask' && e.ask && asks(),
      { spawn, flushMs: 5, signal: ctrl.signal },
    )
    try {
      await asked
      const list = await sideby(h, ['sidechat', 'list', '--json'])
      const chats = checkSchema('sidechat-list', list.out).chats as { id: string; asking?: true }[]
      assert.deepEqual(
        chats.filter((x) => x.asking).map((x) => x.id),
        [chat.id],
      )
      for (const yes of [[], ['--yes']]) {
        const r = await sideby(h, ['sidechat', 'reply', chat.id, ...yes, '--json'])
        const { taken, code, ask } = checkSchema('sidechat-reply', r.out)
        assert.deepEqual(
          [r.code, taken, code, (ask as { input: string }).input],
          [10, false, 'needs-user', 'git push'],
        )
      }
      assert.match(
        (await sideby(h, ['sidechat', 'reply', chat.id, '--yes'])).out,
        /git push[\s\S]*Only you can say yes/,
      )
      await new Promise((r) => setTimeout(r, 50))
      assert.deepEqual(sent, [], 'nothing was allowed')
      // WHY: ADR-0163: --yes and --no count from when they were given, also when the start takes longer than was left.
      const files = SidechatStore.prototype
      const { folder, reply } = files
      const { now } = Date
      for (const [word, allow, more] of [
        ['--no', false, {}],
        ['--yes', true, { tty: true }],
      ] as const) {
        const n: number = sent.length
        let until = 0
        while (!until) {
          const turn = (await getSide(rt, chat.id)).turns[0]!
          const dir = (await folder.call(new SidechatStore(rt.paths.stateDir), 'chats', false))!
          const live = JSON.parse(await readFile(join(dir, `${chat.id}.${turn.id}.live.json`), 'utf8'))
          if (live.ask?.input === (n ? 'git tag v0' : 'git push')) until = live.until
          else await new Promise((r) => setTimeout(r, 5))
        }
        // WHY: ADR-0163: the command arrives in time; all that sideby does before it answers, its own start included, comes after the end.
        const skew = until + 100 - now()
        let asked = 0
        Date.now = () => (asked++ ? now() + skew : until - 5)
        // WHY: the run shares this clock, and must not see its time pass.
        files.reply = function (...a) {
          Date.now = now
          return reply.apply(this, a)
        }
        const r = await runMain(['sidechat', 'reply', chat.id, word, '--json'], { env: h.env, ...more })
        files.reply = reply
        assert.equal(r.code, 0, r.out)
        assert.equal(checkSchema('sidechat-reply', r.out).allow, allow)
        while (sent.length === n) await new Promise((x) => setTimeout(x, 5))
        assert.equal(JSON.parse(sent[n]!).response.response.behavior, allow ? 'allow' : 'deny')
      }
      // WHY: with --json too, who decides must have seen all of it first.
      for (const [input, shown, said] of [
        ['y\n', 'git tag v1', { command: 'git tag v1' }],
        ['1,2\n', '2. Blue', { answers: { 'Which?': 'Red, Blue' } }],
      ] as const) {
        const n = sent.length
        while (!JSON.stringify((await getSide(rt, chat.id)).turns[0]!.ask ?? '').includes(shown.slice(-4)))
          await new Promise((r) => setTimeout(r, 5))
        const argv = ['sidechat', 'reply', chat.id, '--json']
        const r = await runMain(argv, { env: h.env, input, tty: true })
        assert.equal(checkSchema('sidechat-reply', r.out).allow, true, r.err)
        const at = r.err.search(/\[y\/N\]|or your own words/)
        assert.ok(r.err.indexOf(shown) >= 0 && r.err.indexOf(shown) < at, r.err)
        while (sent.length === n) await new Promise((x) => setTimeout(x, 5))
        const given: object = JSON.parse(sent[n]!).response.response.updatedInput
        assert.deepEqual({ ...given, ...said }, given)
      }
      const late = await sideby(h, ['sidechat', 'reply', chat.id, '--no', '--json'])
      assert.deepEqual([late.code, JSON.parse(late.out).code], [1, 'ask-gone'])
    } finally {
      ctrl.abort()
      await done
    }
  })
})

it('sidechat ask --wait asks once when the answer before it ended whole, and nothing after one that failed; without it a busy side chat refuses as before (ADR-0171)', async () => {
  await withFakeHome(async (h) => {
    await h.write('.claude/settings.json', '{}')
    await h.write('.claude.json', JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com' } }))
    const said = { type: 'user', sessionId: SID, cwd: '/work/demo', message: { role: 'user', content: 'go' } }
    await h.write(`.claude/projects/-work-demo/${SID}.jsonl`, `${JSON.stringify(said)}\n`)
    await fakeHost(h, 'claude', {
      onStart: `fs.writeSync(1, ${JSON.stringify(`${reply.map((r) => JSON.stringify(r)).join('\n')}\n`)})`,
    })
    const rt = await createRuntime({ env: h.env })
    // WHY: the answer before it is held here until the command said that it waits, so no order is left to chance.
    let end = (_code: number) => {}
    const spawn: HostSpawn = (_run, on) =>
      new Promise((resolve) => {
        end = (code) => {
          if (!code) for (const r of reply) on.line(JSON.stringify(r))
          resolve({ code, stderr: '' })
        }
      })
    const run = async (argv: string[], then = 0) => {
      const lines: Record<string, unknown>[] = []
      const out = (l: string) => {
        lines.push(checkSchema('sidechat-ask', l))
        if (lines.at(-1)!.type === 'waiting') end(then)
      }
      const args = parseArgs(['ask', ...argv, '--json'], ['json', 'wait'], ['chat'])
      return { code: await cmdSidechat(args, { out, err: () => {} }, rt), lines }
    }
    const hosts = async () => (await readHostLog(h, 'claude')).filter((r) => r.argv).length
    const one = await askSide(rt, { session: SID, question: 'one' }, () => {}, { spawn, flushMs: 5 })
    const id = one.chat.id
    await assert.rejects(run(['--chat', id, 'two']), {
      code: 'busy',
      message: 'This side chat is still answering; wait for it, stop it, or start another one',
    })
    await assert.rejects(run([SID, 'two', '--wait']), UsageError)

    const two = await run(['--chat', id, '--wait', 'two'])
    assert.deepEqual(
      [two.code, two.lines.map((l) => l.type), two.lines[0]!.after, await hosts()],
      [0, ['waiting', 'start', 'delta', 'end'], one.turn.id, 1],
    )
    const turns = async () => (await getSide(rt, id)).turns.map((t) => `${t.question} ${t.status}`)
    assert.deepEqual(await turns(), ['one done', 'two done'])

    await askSide(rt, { chat: id, question: 'three' }, () => {}, { spawn, flushMs: 5 })
    await assert.rejects(run(['--chat', id, '--wait', 'four'], 1), { code: 'queue-held' })
    assert.deepEqual([await turns(), await hosts()], [['one done', 'two done', 'three failed'], 1])

    const five = await run(['--chat', id, '--wait', 'five'])
    assert.deepEqual(
      five.lines.map((l) => l.type),
      ['start', 'delta', 'end'],
      'nothing to wait for',
    )
  })
})
