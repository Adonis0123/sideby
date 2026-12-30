import assert from 'node:assert/strict'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import type { LiveSession } from './live-sessions.ts'
import type { OrcaTurn } from './orca-turns.ts'
import { chatReplies, markOpened, openedBefore, withReplies } from './session-attention.ts'
import { markSeen } from './session-seen.ts'

const T0 = Date.parse('2026-12-23T08:00:00.000Z')
const iso = (min: number) => new Date(T0 + min * 60_000).toISOString()
const line = (type: 'user' | 'assistant', text: string, min: number) =>
  JSON.stringify({ type, timestamp: iso(min), message: { role: type, content: [{ type: 'text', text }] } })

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

describe('what a Session asks and last said (ADR-0130)', () => {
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
})
