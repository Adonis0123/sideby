import assert from 'node:assert/strict'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { closeHistory, historyProjects, scanToolOutput, searchHistory } from './history.ts'
import type { LiveSession } from './live-sessions.ts'
import { applyListing, type ClosedSessions, readClosed, recordListing } from './session-closed.ts'

const MIN = 60_000
const DAY = 24 * 60 * MIN
const T = Date.parse('2026-12-24T10:00:00.000Z')
const WORK = 'claude:work'
const s = (sessionId: string, extra: Partial<LiveSession> = {}) =>
  ({ account: 'claude:main', sessionId, guessed: false, ...extra }) as LiveSession
const none = (): ClosedSessions => ({ open: new Map(), closed: new Map() })
const look = (
  kept: ClosedSessions,
  at: number,
  sessions: LiveSession[],
  read = ['claude:main', WORK],
  chats?: string[],
) => applyListing(kept, { sessions, read }, at, at, chats && new Set(chats))

describe('closed sessions (ADR-0133)', () => {
  it('dates a session by when it left the list, or by when it was last seen after nobody looked', () => {
    const kept = none()
    look(kept, T, [s('a'), s('b')])
    look(kept, T + MIN, [s('b')])
    assert.equal(kept.closed.get('claude:main a')?.at, T + MIN)
    look(kept, T + DAY, [])
    assert.equal(kept.closed.get('claude:main b')?.at, T + MIN)
    look(kept, T + DAY + MIN, [s('a')])
    assert.deepEqual([...kept.closed.keys()], ['claude:main b'], 'running again')
  })

  it('never calls a session closed that may still run, and never reopens one from an older listing', () => {
    const kept = none()
    look(kept, T, [s('a'), s('b', { account: WORK }), s('d', { guessed: true })])
    assert.equal(kept.open.size, 2, 'a guessed session is not kept')
    look(kept, T + MIN, [], [WORK])
    assert.deepEqual([...kept.closed.keys()], ['claude:work b'])
    look(kept, T + 3 * MIN + 1, [])
    assert.equal(kept.closed.get('claude:main a')?.at, T, 'last seen, since nobody had looked for 3 minutes')
    look(kept, T + 3 * MIN, [s('a')])
    assert.ok(kept.closed.has('claude:main a'), 'this listing began before the one that missed it')
    look(kept, T + 4 * MIN, [s('a')])
    look(kept, T + 5 * MIN, [])
    look(kept, T + 5 * MIN + 20_000, [])
    look(kept, T + 5 * MIN + 19_000, [s('a')])
    assert.ok(kept.closed.has('claude:main a'), 'missed twice, then an older listing')
    look(kept, T + 10 * MIN, [s('a')])
    look(kept, T + 14 * MIN, [])
    look(kept, T + 14 * MIN + 4_000, [])
    look(kept, T + 14 * MIN + 3_000, [s('a')])
    assert.ok(kept.closed.has('claude:main a'), 'also when it is dated earlier than it was missed')
    for (let i = 1; i < 40; i++) look(kept, T + 14 * MIN + i * 15_000, [])
    assert.equal(look(kept, T + 30 * MIN, []), false, 'nothing more to write')
    look(kept, T + 32 * DAY, [])
    assert.equal(kept.closed.size, 0, 'kept for 30 days')
  })

  it('keeps an Orca chat that sleeps open, and dates it by when the chat was closed', () => {
    const kept = none()
    const [main, chat] = [['claude:main'], ['c1']]
    look(kept, T, [s('a')], main, chat)
    look(kept, T + MIN / 2, [s('a', { orcaSessionId: 'c1' })], main, chat)
    for (let at = T + MIN; at < T + 2 * DAY; at += MIN) look(kept, at, [], main, chat)
    look(kept, T + 2 * DAY, [], main)
    assert.equal(kept.closed.size, 0, 'a listing that knows no chats leaves it')
    look(kept, T + 2 * DAY + 1, [], main, [])
    assert.equal(kept.closed.get('claude:main a')?.at, T + 2 * DAY + 1)
  })

  it('lists closed sessions by closing time, whatever their last activity and the words, and says what it cannot tell', () =>
    withFakeHome(async (h: FakeHome) => {
      await h.write('.claude/settings.json', '{}')
      const app = await h.mkdir('code/app')
      const now = Date.now()
      const ages: Record<string, number> = { old: 5 * DAY, recent: 2 * MIN, runs: 3 * MIN }
      for (const [id, age] of Object.entries(ages)) {
        const timestamp = new Date(now - age).toISOString()
        const base = { sessionId: id, timestamp }
        await h.write(
          `.claude/projects/-code-app/${id}.jsonl`,
          `${[
            {
              type: 'user',
              ...base,
              cwd: app,
              entrypoint: 'cli',
              message: { content: id === 'old' ? 'plan' : 'ask me' },
            },
            {
              type: 'assistant',
              ...base,
              message: {
                model: 'claude-opus-4-5',
                content: [
                  { type: 'text', text: 'you may ask' },
                  { type: 'tool_use', id: 't', name: 'Bash', input: { command: 'ZEBRATOOL' } },
                ],
              },
            },
          ]
            .map((x) => JSON.stringify(x))
            .join('\n')}\n`,
        )
      }
      const rt = await createRuntime({ env: h.env })
      const dir = rt.paths.stateDir
      const file = `${dir}/sessions/closed.json`
      const listed = (...sessions: LiveSession[]) => ({ sessions, read: ['claude:main'] })
      await recordListing(dir, listed(s('old'), s('runs')), now - MIN)
      await recordListing(dir, listed(s('runs')), now)
      assert.equal((await stat(file)).mode & 0o777, 0o600)
      const closed = { closed: true, since: '7d' } as const
      const opts = { wait: true, listed: listed(s('runs')) }
      const ids = async (q: object) =>
        (await searchHistory(rt, { ...closed, ...q }, opts)).sessions.map((x) => x.sessionId)
      try {
        const byDay = (await searchHistory(rt, { ...closed, group: 'day' }, opts)).sessions
        assert.deepEqual(
          byDay.map((x) => [x.sessionId, x.closedAt, x.group]),
          [
            ['old', new Date(now).toISOString(), 'today'],
            ['recent', undefined, 'today'],
          ],
        )
        assert.deepEqual(await ids({ q: 'ask', limit: 1 }), ['old'], 'the title of `recent` matches better')
        const hits = []
        for await (const x of scanToolOutput(rt, { ...closed, q: 'ZEBRATOOL' }, opts)) hits.push(x.session)
        assert.deepEqual(
          hits.map((x) => [x.sessionId, Boolean(x.closedAt)]),
          [
            ['old', true],
            ['recent', false],
          ],
        )
        const blind = await searchHistory(rt, closed, {
          listed: { sessions: [], read: [], unread: ['claude:main'] },
        })
        assert.ok(!blind.sessions.some((x) => x.sessionId === 'runs'))
        assert.match(blind.problems.join(), /could not check which sessions of claude:main still run/)
        const again = { ...opts, listed: { sessions: [], read: ['claude:main'], startedAt: now + MIN } }
        const unwritten = (await searchHistory(rt, closed, again)).sessions
        assert.equal(
          unwritten[0]?.closedAt,
          new Date(now + MIN).toISOString(),
          'also when nothing may be written',
        )
        const later = { ...opts, listed: { sessions: [], read: ['claude:main'], startedAt: now + 3 * MIN } }
        const still = (await searchHistory(rt, closed, later)).sessions
        assert.equal(still[0]?.closedAt, unwritten[0]?.closedAt, 'and it stays the time first shown')
        const stale = { ...opts, listed: { ...listed(s('runs')), startedAt: now } }
        assert.equal(
          (await searchHistory(rt, closed, stale)).sessions[0]?.sessionId,
          'runs',
          'a later look counts',
        )
        const projects = await historyProjects(rt, closed, opts)
        assert.equal(projects.projects[0]?.sessions, 3)
      } finally {
        await closeHistory(rt)
      }
      await writeFile(file, '{"open":')
      await recordListing(dir, listed(s('new')), now + MIN)
      assert.equal(await readFile(file, 'utf8'), '{"open":', 'a file it cannot read is never replaced')
      assert.match((await readClosed(dir)).problem ?? '', /move it away to start over/)
      const unsure = await historyProjects(rt, closed, opts)
      assert.match(unsure.problems?.join() ?? '', /move it away to start over/)
      await closeHistory(rt)
    }))
})
