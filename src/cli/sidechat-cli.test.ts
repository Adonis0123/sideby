import assert from 'node:assert/strict'
import { it } from 'node:test'
import { fakeHost, withFakeHome } from '../../testing/index.ts'
import { keepSide } from '../core/sidechat.ts'
import { newId, SidechatStore } from '../core/sidechat-store.ts'
import { createRuntime } from '../runtime.ts'
import { checkSchema, runMain, sideby } from './cli-test-helpers.ts'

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
