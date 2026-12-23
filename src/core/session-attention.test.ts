import assert from 'node:assert/strict'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { typedText } from '../families/shared/history-text.ts'
import type { LiveSession } from './live-sessions.ts'
import { chatReplies, openDecisions, previewText, waitingFor, withReplies } from './session-attention.ts'
import { markSeen } from './session-seen.ts'
import type { PendingDecision } from './unattended-pending.ts'

const T0 = Date.parse('2026-12-23T08:00:00.000Z')
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString()
const line = (type: 'user' | 'assistant', text: string, min: number) =>
  JSON.stringify({ type, timestamp: iso(min), message: { role: type, content: [{ type: 'text', text }] } })
const filler = (min: number) =>
  JSON.stringify({ type: 'progress', timestamp: iso(min), data: 'x'.repeat(400_000) })

const session = (transcript: string, o: Partial<LiveSession> = {}): LiveSession => ({
  account: 'claude:work',
  accountLabel: 'work',
  family: 'claude',
  sessionId: 's1',
  title: 'Task',
  label: 'work · Task · s1',
  status: 'idle',
  guessed: false,
  transcript,
  resumeCommand: '',
  reference: '',
  ...o,
})
const decision = (id: string, min: number, text = 'Which name?'): PendingDecision => ({
  id,
  at: iso(min),
  kind: 'question',
  family: 'claude',
  account: 'claude:work',
  sessionId: 's1',
  text,
})

describe('what a Session asks and last said (ADR-0130)', () => {
  it('drops a decision the user answered in the session, also when the answer is far up the record', () =>
    withFakeHome(async (home) => {
      const file = home.path('s1.jsonl')
      await writeFile(
        file,
        `${[line('assistant', 'Which name?', 1), line('user', 'Use the short one', 5), filler(6), line('assistant', 'Renamed.', 7)].join('\n')}\n`,
      )
      const asked = [decision('aaaaaa-000001', 2), { ...decision('aaaaaa-000002', 8), account: undefined }]
      const other = session(home.path('none.jsonl'), { account: 'claude:lab' })
      const left = await openDecisions(
        [session(file), other],
        [{ ...asked[0]!, account: undefined } as PendingDecision, asked[1] as PendingDecision],
      )
      const far = home.path('far.jsonl')
      const between = Array.from({ length: 13 }, () => filler(6))
      await writeFile(
        far,
        `${[line('user', 'Use the short one', 5), ...between, line('assistant', 'Renamed.', 7)].join('\n')}\n`,
      )
      const farOpen = await openDecisions([session(far)], [decision('aaaaaa-000001', 2)])
      assert.deepEqual(farOpen(session(far)), [], 'an answer 5 MB up the record')
      const [shown] = await withReplies(home.path('state'), [session(far)], T0 + 60 * 60_000)
      assert.equal(shown?.lastReply?.text, 'Renamed.', 'looking that far keeps the newest reply')
      const ids = (s: LiveSession) => left(s).map((d) => d.id)
      assert.deepEqual(ids(session(file)), ['aaaaaa-000002'])
      assert.deepEqual(ids(other), ['aaaaaa-000001', 'aaaaaa-000002'], 'answered in another account only')
      assert.equal(
        waitingFor([
          decision('aaaaaa-000003', 3, 'Should I publish the release now?'),
          decision('aaaaaa-000004', 9),
        ])?.id,
        'aaaaaa-000003',
        'an urgent one comes before a newer one',
      )
    }))

  it('calls a finished reply unread until it is marked, and again when a newer one comes', () =>
    withFakeHome(async (home) => {
      const file = home.path('s1.jsonl')
      const state = home.path('state')
      await mkdir(state, { recursive: true, mode: 0o700 })
      const at = T0 + 60 * 60_000
      const list = async (o: Partial<LiveSession> = {}) =>
        (await withReplies(state, [session(file, o)], at))[0]!
      await writeFile(file, `${line('user', 'Go', 1)}\n${line('assistant', '## Done\n\n**All** pass.', 2)}\n`)

      assert.deepEqual((await list()).lastReply, { text: 'Done All pass.', at: iso(2) })
      assert.equal((await list()).unread, true)
      assert.equal((await list({ status: 'busy' })).unread, undefined, 'still working')
      assert.equal((await list({ startedFrom: 'script' })).unread, undefined, 'a script reads its own')

      const target = { account: 'claude:work', sessionId: 's1', at: iso(2) }
      await markSeen(state, [target], { now: at })
      assert.equal((await list()).unread, false)
      assert.equal((await stat(join(state, 'sessions', 'seen.json'))).mode & 0o777, 0o600)
      await markSeen(state, [target], { undo: true, now: at })
      assert.equal((await list()).unread, true)

      await markSeen(state, [target], { now: at })
      await writeFile(file, `${line('user', 'Go on', 3)}\n${line('assistant', 'More done.', 4)}\n`)
      assert.equal((await list()).unread, true)

      const chat = async (min: number, text = '**Done**') =>
        (await chatReplies(state, [{ sessionId: 'c1', at: iso(min), text }], at))[0]
      assert.deepEqual(await chat(1), { sessionId: 'c1', text: 'Done', unread: true })
      await markSeen(state, [{ account: 'orca', sessionId: 'c1', at: iso(1) }], { now: at })
      assert.equal((await chat(1))?.unread, false)
      assert.equal((await chat(2))?.unread, true, 'a reply a minute later is new')
      assert.equal(await chat(5, 'NO_REPLY'), undefined)
      const was = { account: 'claude:work', sessionId: 's1', at: iso(2), text: 'Done' }
      const slept = async (text: string) =>
        (await chatReplies(state, [{ sessionId: 'c2', at: iso(3), text, was }], at))[0]?.unread
      assert.equal(await slept('Done'), false, 'read while its program ran')
      assert.equal(await slept('Another'), true)
      await markSeen(state, [target], { undo: true, now: at })
      assert.equal(await slept('Done'), true)

      const newer = { ...target, at: iso(4) }
      await markSeen(state, [newer], { now: at })
      await markSeen(state, [target], { undo: true, now: at })
      assert.equal((await list()).unread, false, 'undoing an older mark keeps the newer one')
      const seen = join(state, 'sessions', 'seen.json')
      const many = Array.from({ length: 5_000 }, (_, i) => ({ ...target, sessionId: `n${i}`, at: iso(9) }))
      await markSeen(state, many, { now: at })
      await markSeen(state, [newer], { now: at })
      await markSeen(state, [{ ...target, sessionId: 'later', at: iso(9) }], { now: at })
      assert.equal((await list()).unread, false, 'a full file still takes an older reply')
      await writeFile(seen, '{"seen":{"claude:work s1":1}}')
      await assert.rejects(markSeen(state, [newer], { now: at }), /move it away/)
      await writeFile(seen, '{ broken')
      await assert.rejects(markSeen(state, [newer], { now: at }), /move it away/)
      assert.equal(await readFile(seen, 'utf8'), '{ broken', 'a file it cannot read is left alone')
    }))

  it('turns Markdown into one short plain line', () => {
    const carried =
      '[Conversation context carried over from an earlier agent in this chat. Background only.]\n\n[user] old'
    const end = '[End of prior conversation context. Respond to the user’s message below.]'
    assert.equal(typedText(`${carried}\n${end}\n\nFix it`), 'Fix it')
    assert.equal(typedText(carried), '')
    assert.equal(
      previewText('**需要你拍板**\n\n1. See [the diff](https://example.com) and `x_y`\n- next'),
      '1. See the diff and x_y next',
    )
    assert.equal([...previewText('字'.repeat(900))].length, 240)
    assert.equal(previewText('ok\u001b[31m red\u001b[0m\u0007 👩‍💻'), 'ok red 👩‍💻')
  })
})
