import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { it } from 'node:test'
import { fakeHost, withFakeHome } from '../../testing/index.ts'
import { checkSchema, sideby } from './cli-test-helpers.ts'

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
    const ask = await sideby(h, ['sidechat', 'ask', SID, 'what?', '--json'])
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
    const shown = await sideby(h, ['sidechat', 'remove', id, '--json'])
    assert.equal(shown.code, 10)
    checkSchema('sidechat-remove', shown.out)
    assert.equal((await sideby(h, ['sidechat', 'remove', id, '--yes', '--json'])).code, 0)
    assert.equal((await sideby(h, ['sidechat', 'show', id, '--json'])).code, 1)
  })
})

it('list --session takes what a user types: an account with one running session, the start of an id, or a whole one (ADR-0150)', async () => {
  await withFakeHome(async (h) => {
    const [run, a, b] = ['aa11aa11-new', 'bb22bb22-one', 'bb22bb22-two']
    await h.write('.claude/settings.json', '{}')
    await h.write('.claude-work/settings.json', '{}')
    const line = (sessionId: string) =>
      `${JSON.stringify({ type: 'user', sessionId, message: { role: 'user', content: 'go' } })}\n`
    for (const id of [run, a, b]) await h.write(`.claude-work/projects/-work-demo/${id}.jsonl`, line(id!))
    const procStart = 'Tue Oct 20 02:14:43 2026'
    await h.write(
      '.claude-work/sessions/4101.json',
      JSON.stringify({
        pid: 4101,
        sessionId: run,
        cwd: '/work/demo',
        status: 'idle',
        procStart,
        updatedAt: 1,
      }),
    )
    await writeFile(
      join(h.bin, 'ps'),
      `#!${process.execPath}\nprocess.stdout.write('4101 1 ${procStart} claude\\n')\n`,
      { mode: 0o755 },
    )
    const list = async (...args: string[]) =>
      JSON.parse((await sideby(h, ['sidechat', 'list', '--json', '--session', ...args])).out) as {
        chats?: unknown[]
        error?: string
      }
    for (const args of [
      ['aa11aa11'],
      ['claude:work'],
      [run!],
      ['bb22bb22-o'],
      ['bb22bb22-o', '--session-account', 'claude:work'],
      [a!],
    ])
      assert.deepEqual((await list(...args)).chats, [], args.join(' '))
    assert.match((await list('bb22bb22')).error!, /matches 2 sessions/)
    assert.match((await list('cc33cc33')).error!, /found no session/)
  })
})
