import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { reopenBotChat } from './bot-chat.ts'
import { closeHistory, searchHistory } from './history.ts'
import { openHistorySession } from './history-open.ts'

const CHAT = '0c1d2e3f-0000-4000-8000-000000000001'

/** ADR-0175: Orca as 1.4.328 answers: only the bot that has the chat opens it. */
const fakeOrca = (owner: string | undefined, calls: string[]) => async (args: readonly string[]) => {
  calls.push(args.join(' '))
  const say = (o: unknown) => ({ exitCode: (o as { ok: boolean }).ok ? 0 : 1, stdout: JSON.stringify(o) })
  if (args[1] === 'list')
    return say({ ok: true, result: { bots: [{ name: 'other' }, { name: 'help desk' }] } })
  if (args[0] !== 'bot') return say({ ok: true, result: { terminal: { handle: 'term_1' }, worktrees: [] } })
  if (owner === undefined) return say({ ok: false, error: { code: 'runtime_error' } })
  const bot = args[args.indexOf('--bot') + 1]
  return say(
    bot === owner ? { ok: true, result: { bot } } : { ok: false, error: { code: 'invalid_argument' } },
  )
}

describe('a closed chat of an Orca bot (ADR-0175)', () => {
  it('opens in the bot that has it, the one named like the folder asked first, and stops when Orca fails', async () => {
    const ask = async (owner: string | undefined, folder: string) => {
      const calls: string[] = []
      const bot = await reopenBotChat(fakeOrca(owner, calls), CHAT, `/h/.orca/bots/${folder}`)
      return [bot, calls.slice(1).map((c) => c.split('--bot ')[1]?.replace(' --focus --json', ''))]
    }
    assert.deepEqual(await ask('help desk', 'help desk'), ['help desk', ['help desk']])
    assert.deepEqual(await ask('help desk', 'help'), ['help desk', ['other', 'help desk']])
    assert.deepEqual(await ask('gone', 'help'), [undefined, ['other', 'help desk']])
    assert.deepEqual(await ask(undefined, 'help'), [undefined, ['other']])
  })

  it('is opened again instead of a new session, and only --surface terminal starts one', () =>
    withFakeHome(async (h) => {
      await h.write('.claude/settings.json', '{}')
      await h.write('.claude.json', JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com' } }))
      await h.write('.claude/.credentials.json', '{}', 0o600)
      const at = new Date(Date.now() - 60_000).toISOString()
      const folders = { chat: '.orca/bots/help', group: '.orca/bots/help', work: 'code/app' }
      const chats = { chat: CHAT, group: `bot-group-member-${CHAT}`, work: CHAT }
      for (const [id, folder] of Object.entries(folders))
        await h.write(
          `.claude/projects/-x/${id}.jsonl`,
          `${JSON.stringify({ type: 'user', sessionId: id, timestamp: at, cwd: await h.mkdir(folder), entrypoint: 'cli', message: { content: id } })}\n`,
        )
      let owner: string | undefined = 'help desk'
      const calls: string[] = []
      const rt = await createRuntime({
        env: h.env,
        desktop: {
          platform: 'darwin',
          appDirs: [await h.mkdir('Applications')],
          exec: async (_file, args) => {
            const r = await fakeOrca(owner, calls)(args)
            return { code: r.exitCode, stdout: r.stdout, stderr: '' }
          },
        },
      })
      await h.mkdir('Applications/Orca.app')
      await h.write(
        '.local/state/sideby/sessions/closed.json',
        JSON.stringify({
          schemaVersion: 1,
          open: {},
          closed: Object.fromEntries(
            Object.entries(chats).map(([id, chat]) => [`claude:main ${id}`, { at, by: at, chat }]),
          ),
        }),
      )
      try {
        const { sessions } = await searchHistory(rt, {}, { wait: true })
        assert.deepEqual(
          sessions.map((s) => [s.sessionId, s.botChat]).sort(),
          [
            ['chat', true],
            ['group', undefined],
            ['work', undefined],
          ],
          'not a seat in a group, and not a chat outside a bot',
        )
        const started = () => calls.some((c) => c.startsWith('terminal create'))
        const again = await openHistorySession(rt, { id: 'chat' })
        assert.deepEqual([again.opened, again.surface, again.bot], [true, 'chat', 'help desk'])
        assert.equal(started(), false)

        owner = undefined
        for (const surface of [undefined, 'chat'] as const)
          await assert.rejects(openHistorySession(rt, { id: 'chat', ...(surface ? { surface } : {}) }), {
            code: 'orca-refused',
          })
        assert.equal(started(), false)
        calls.length = 0
        owner = 'help desk'
        const term = await openHistorySession(rt, { id: 'chat', terminal: 'orca', surface: 'terminal' })
        assert.deepEqual([term.opened, started()], [true, true])
        assert.equal(
          calls.some((c) => c.startsWith('bot ')),
          false,
        )
      } finally {
        await closeHistory(rt)
      }
    }))
})
