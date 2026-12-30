import assert from 'node:assert/strict'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { typedText } from '../families/shared/history-text.ts'
import type { OrcaDeps } from '../panel/orca.ts'
import type { LiveSession } from './live-sessions.ts'
import { type OrcaTurn, orcaTurns, turnsOf } from './orca-turns.ts'
import {
  chatReplies,
  markOpened,
  openDecisions,
  openedBefore,
  previewText,
  waitingFor,
  withReplies,
} from './session-attention.ts'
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
      assert.deepEqual(await chat(1), { sessionId: 'c1', text: 'Done', unread: true, at: iso(1) })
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

  it('takes a reply as read once Orca does, keeps that, and never against the user or a newer reply (ADR-0159)', () =>
    withFakeHome(async (home) => {
      const file = home.path('s1.jsonl')
      await writeFile(file, `${line('user', 'Go', 1)}\n${line('assistant', 'Done.', 2)}\n`)
      const [state, now] = [home.path('state'), T0 + 60 * 60_000]
      const turn = (min: number, o: Partial<OrcaTurn> = {}): OrcaTurn => ({
        state: 'done',
        at: T0 + min * 60_000,
        read: true,
        ...o,
      })
      const list = async (t?: OrcaTurn, o: Partial<LiveSession> = {}) =>
        (await withReplies(state, [session(file, o)], now, new Map(t ? [['claude:work s1', t]] : [])))[0]!
      const target = { account: 'claude:work', sessionId: 's1', at: iso(2) }

      assert.equal((await list(turn(2, { read: false }))).unread, true)
      assert.equal((await list(turn(1))).unread, true, 'Orca read the turn before this one')
      assert.equal(
        (await list({ ...turn(2), at: T0 + 60_000 - 1 }, {})).unread,
        true,
        'the prompt of this reply came after the turn Orca has as read',
      )
      const other = new Map([['claude:other s1', turn(2)]])
      assert.equal(
        (await withReplies(state, [session(file)], now, other))[0]!.unread,
        true,
        'another Account',
      )
      const looked = new Map([['claude:work s1', turn(2)]])
      const only = await withReplies(state, [session(file)], now, looked, { readOnly: true })
      assert.equal(only[0]!.unread, false)
      assert.equal((await list()).unread, true, 'a read-only Panel keeps no mark')
      assert.equal((await list(turn(2))).unread, false)
      assert.equal((await list()).unread, false, 'also once Orca is closed')
      await markSeen(state, [target], { undo: true, now })
      assert.equal((await list(turn(2))).unread, true, 'the user made it new again')
      await markSeen(state, [target], { fromOrca: true, now })
      await markSeen(state, [{ ...target, at: iso(1) }], { now })
      assert.equal(
        (await list(turn(2))).unread,
        true,
        'nor does a listing read before that, or an older mark',
      )
      await markOpened(state, await list(turn(2)), now)
      assert.equal((await list()).unread, false)

      const unknown = { status: 'unknown' as const, family: 'claude', sessionId: 's1' }
      assert.equal((await list(undefined, unknown)).unread, undefined, 'nothing says it ended')
      await writeFile(file, `${line('user', 'Go', 3)}\n${line('assistant', 'More.', 4)}\n`)
      const ended = await list(turn(4, { read: false }), unknown)
      assert.deepEqual([ended.status, ended.unread], ['idle', true])
      assert.equal((await list(turn(4, { state: 'working', read: false }), unknown)).status, 'busy')
      const asks = await list(turn(4, { state: 'waiting', read: false }), unknown)
      assert.deepEqual([asks.status, asks.reason], ['needs-you', 'host-waits'])
      const past = await list(turn(3.5, { state: 'waiting', read: false }), unknown)
      assert.equal(past.status, 'unknown', 'it went on since')
      assert.deepEqual(await openedBefore(state, [asks]), [])
      await markOpened(state, asks, now)
      assert.deepEqual(await openedBefore(state, [asks]), [asks], 'it still asks, and was looked at')

      const chat = async (min: number, t?: OrcaTurn) =>
        (
          await chatReplies(
            state,
            [{ sessionId: 'c1', at: iso(min), text: 'Slept' }],
            now,
            new Map(t ? [['c1', t]] : []),
          )
        )[0]!
      const late = await chat(50, turn(5, { read: false }))
      assert.deepEqual(
        [late.unread, late.at],
        [true, iso(5)],
        'when the turn ended, not when the chat was stamped',
      )
      await markSeen(state, [{ account: 'orca', sessionId: 'c1', at: late.at }], { now })
      assert.equal((await chat(59, turn(5, { read: false }))).unread, false, 'stamped again, still read')
      assert.equal((await chat(59, turn(58, { read: false }))).unread, true, 'a new turn is new')
      const early = await chat(30, turn(40, { read: false }))
      assert.deepEqual(
        [early.unread, early.at],
        [true, iso(30)],
        'the text of an earlier turn keeps its time',
      )
      const was = { account: 'claude:work', sessionId: 's2', at: iso(45), text: 'Slept' }
      await markSeen(state, [was], { undo: true, now })
      const undone = [{ sessionId: 'c1', at: iso(50), text: 'Slept', was }]
      const slept = await chatReplies(state, undone, now, new Map([['c1', turn(45)]]))
      assert.equal(slept[0]!.unread, true, 'made new again while its program ran')
      const more = await chatReplies(state, undone, now, new Map([['c1', turn(48)]]))
      assert.equal(more[0]!.unread, false, 'the same words in a later turn, read in Orca')
      await markSeen(state, [{ ...was, at: iso(50) }], { now })
      const again = [{ sessionId: 'c2', at: iso(57), text: 'Slept', was: { ...was, at: iso(50) } }]
      const say = async (min: number, chats: Parameters<typeof chatReplies>[1] = again) =>
        (await chatReplies(state, chats, now, new Map([['c2', turn(min, { read: false })]])))[0]!
      assert.deepEqual([(await say(50)).unread, (await say(50)).turn], [false, true])
      assert.equal((await say(55)).unread, true, 'the same words in a later turn, not read yet')
      const alone = [{ sessionId: 'c2', at: iso(57), text: 'Slept' }]
      assert.equal((await say(50, alone)).unread, false, 'read while it ran, kept under the chat too')
    }))

  it("reads Orca's list of agents, and nothing from an answer it does not know (ADR-0159)", async () => {
    const now = T0
    const agent = (o: Record<string, unknown>) => ({ state: 'done', stateStartedAt: 5, updatedAt: now, ...o })
    const agents = [
      agent({ orcaSessionId: 'orca_session_id:read', activity: { listed: false } }),
      agent({ orcaSessionId: 'orca_session_id:closed', activity: { listed: false, unread: true } }),
      agent({ address: 'term_new', activity: { listed: true, unread: true } }),
      agent({ address: 'term_old', activity: { listed: true, unread: false }, stateStartedAt: 3 }),
      agent({ address: 'term_old', state: 'working', stateStartedAt: 9, activity: { listed: true } }),
      agent({ address: 'term_silent' }),
      agent({ address: 'term_asks', state: 'waiting', updatedAt: now - 31 * 60_000 }),
      agent({ address: 'term_stuck', state: 'working', updatedAt: now - 31 * 60_000 }),
      agent({ address: 'term_ahead', state: 'working', updatedAt: now + 3_600_000 }),
      agent({ address: 'term_vague', activity: { listed: true } }),
      agent({ address: 'term_later', stateStartedAt: now + 3_600_000, activity: { listed: false } }),
      agent({ address: 'term_odd', state: 'other' }),
      null,
    ]
    const says = (stdout: string, exitCode = 0): Pick<OrcaDeps, 'run'> => ({
      run: async () => ({ exitCode, stdout }),
    })
    const answer = JSON.stringify({ ok: true, result: { worktrees: [{ agents }, {}, null] } })
    const turns = await orcaTurns(says(answer), now)
    assert.deepEqual(Object.fromEntries(turns), {
      read: { state: 'done', at: 5, read: true },
      closed: { state: 'done', at: 5, read: false },
      term_new: { state: 'done', at: 5, read: false },
      term_old: { state: 'working', at: 9, read: false },
      term_silent: { state: 'done', at: 5, read: false },
      term_asks: { state: 'waiting', at: 5, read: false },
      term_vague: { state: 'done', at: 5, read: false },
    })
    for (const bad of [says(answer, 1), says('{"ok":false}'), says('no'), says('{"ok":true,"result":[]}')])
      assert.equal((await orcaTurns(bad, now)).size, 0)

    let asked = 0
    const read = async () => {
      asked++
      return turns
    }
    const inOrca = [
      { account: 'x', sessionId: 'a', orcaSessionId: 'orca_session_id:read' },
      { account: 'x', sessionId: 'b' },
      { account: 'x', sessionId: 'c' },
    ]
    const tabs = new Map([['x b', 'term_new']])
    assert.deepEqual([...(await turnsOf(inOrca, tabs, read)).keys()], ['x a', 'x b'])
    await turnsOf([{ account: 'x', sessionId: 'c' }], new Map(), read)
    assert.equal(asked, 1, 'Orca is asked only when a session runs in it')
  })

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
