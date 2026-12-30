// Attended Sessions' store and the transcript reader (spec §3.37 "有人在的会话", ADR-0075).
import assert from 'node:assert/strict'
import { readdir, readFile, symlink } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { inCase } from '../case-test-helpers.ts'
import { resolvePaths } from './paths.ts'
import { unattendedStatus } from './unattended.ts'
import {
  ATTENDED_MS,
  listAttended,
  markAttended,
  markTold,
  ownTranscript,
  promptOrigin,
  readAttended,
} from './unattended-attended.ts'

const T0 = Date.UTC(2026, 10, 16, 15)
const line = (o: Record<string, unknown>) => `${JSON.stringify(o)}\n`

describe('transcript origin of a prompt', () => {
  it('answers other for anything but a person, and nothing for a line it cannot trust', async () => {
    await withFakeHome(async (h) => {
      const quick = {
        clock: (() => {
          let t = 0
          return () => (t += 1000)
        })(),
        sleep: async () => {},
      }
      const one = async (rec: Record<string, unknown>, name = 'a.jsonl') =>
        (await promptOrigin(await h.write(`t/${name}`, line(rec)), 'p1', quick))?.origin
      assert.equal(
        await one({ type: 'user', promptId: 'p1', origin: { kind: 'peer', from: 'unknown' } }),
        'other',
      )
      assert.equal(
        await one({ type: 'user', promptId: 'p1', origin: { kind: 'task-notification' } }),
        'other',
      )
      assert.equal(await one({ type: 'user', promptId: 'p1', promptSource: 'sdk' }), undefined)
      assert.equal(await one({ type: 'assistant', promptId: 'p1', origin: { kind: 'human' } }), undefined)
      assert.equal(
        await one({ type: 'user', promptId: 'p2', origin: { kind: 'human' }, note: 'p1' }),
        undefined,
      )
      // Not a transcript path, or a link in its place.
      assert.equal(await promptOrigin('relative/a.jsonl', 'p1', quick), undefined)
      assert.equal(await promptOrigin(h.path('t', 'a.json'), 'p1', quick), undefined)
      const real = await h.write(
        't/real.jsonl',
        line({ type: 'user', promptId: 'p1', origin: { kind: 'human' } }),
      )
      await symlink(real, h.path('t', 'link.jsonl'))
      assert.equal(await promptOrigin(h.path('t', 'link.jsonl'), 'p1', quick), undefined)
    })
  })

  it("believes only the session's own transcript in the account's projects folder", async () => {
    await withFakeHome(async (h) => {
      const own = await h.write('.claude/projects/p/s1.jsonl', '')
      const env = { HOME: h.path() }
      assert.equal(await ownTranscript(own, 's1', env), true)
      // Another session's file, a file elsewhere, a relative path, or a folder that is not there.
      assert.equal(await ownTranscript(own, 's2', env), false)
      assert.equal(await ownTranscript(await h.write('elsewhere/p/s1.jsonl', ''), 's1', env), false)
      assert.equal(await ownTranscript(await h.write('.claude/s1.jsonl', ''), 's1', env), false)
      assert.equal(await ownTranscript('.claude/projects/p/s1.jsonl', 's1', env), false)
      // An account's own config folder, and a projects folder reached through a link.
      const work = await h.write('.claude-work/projects/q/s1.jsonl', '')
      assert.equal(
        await ownTranscript(work, 's1', { ...env, CLAUDE_CONFIG_DIR: h.path('.claude-work') }),
        true,
      )
      assert.equal(
        await ownTranscript(own, 's1', { ...env, CLAUDE_CONFIG_DIR: h.path('.claude-work') }),
        false,
      )
      await symlink(h.path('.claude'), h.path('linked'))
      assert.equal(await ownTranscript(h.path('linked', 'projects', 'p', 's1.jsonl'), 's1', env), true)
    })
  })
})

describe('Attended Session records', () => {
  it('keeps a stretch going while it counts, starts a new one after it ran out, keeps a renewal made while told is written, and keeps nothing of the prompt', async () => {
    await inCase(
      'keeps a stretch going while it counts, starts a new one after it ran out, and keeps nothing of the prompt',
      async () => {
        await withFakeHome(async (h) => {
          const state = resolvePaths(h.env).stateDir
          const who = { sessionId: 's1', family: 'claude', account: 'claude:work', cwd: '/work/p' }
          const first = await markAttended(state, who, new Date(T0))
          assert.equal(first.since, new Date(T0).toISOString())
          await markTold(state, 's1', first.since, new Date(T0 + 1000))
          // Renewed inside the 30 minutes: same stretch, still told.
          const second = await markAttended(state, who, new Date(T0 + 20 * 60_000))
          assert.deepEqual([second.since, Boolean(second.toldAt)], [first.since, true])
          assert.equal((await readAttended(state, 's1', new Date(T0 + 49 * 60_000)))?.at, second.at)
          assert.equal(await readAttended(state, 's1', new Date(T0 + 20 * 60_000 + ATTENDED_MS)), undefined)
          // An older prompt than the one noted changes nothing.
          assert.deepEqual(await markAttended(state, who, new Date(T0 + 10 * 60_000)), second)
          assert.equal((await readAttended(state, 's1', new Date(T0 + 49 * 60_000)))?.at, second.at)
          // A told mark for an older stretch does not carry over.
          const third = await markAttended(state, who, new Date(T0 + 60 * 60_000))
          assert.deepEqual([third.since, third.toldAt], [new Date(T0 + 60 * 60_000).toISOString(), undefined])
          await markTold(state, 's1', first.since, new Date(T0 + 61 * 60_000))
          assert.equal((await readAttended(state, 's1', new Date(T0 + 61 * 60_000)))?.toldAt, undefined)
          const files = await readdir(`${state}/unattended/attended`)
          assert.equal(files.length, 1)
          assert.match(files[0]!, /^[0-9a-f]{32}\.json$/)
          assert.deepEqual(
            Object.keys(
              JSON.parse(await readFile(`${state}/unattended/attended/${files[0]}`, 'utf8')),
            ).sort(),
            ['account', 'at', 'cwd', 'family', 'sessionId', 'since'],
          )
        })
      },
    )
    await inCase('a told mark written while a prompt renews the stretch keeps the renewed time', async () => {
      await withFakeHome(async (h) => {
        const state = resolvePaths(h.env).stateDir
        const who = { sessionId: 's1', family: 'claude' }
        const first = await markAttended(state, who, new Date(T0))
        let renewal: Promise<unknown> | undefined
        // Between the told mark's read and its write, a prompt at T0 + 29 minutes renews the stretch to T0 + 59.
        await markTold(state, 's1', first.since, new Date(T0 + 60_000), {
          beforeWrite: async () => {
            renewal = markAttended(state, who, new Date(T0 + 29 * 60_000))
            await new Promise((r) => setTimeout(r, 150))
          },
        })
        await renewal
        const r = await readAttended(state, 's1', new Date(T0 + 45 * 60_000))
        assert.deepEqual(
          [r?.at, r?.since, r?.toldAt],
          [new Date(T0 + 29 * 60_000).toISOString(), first.since, new Date(T0 + 60_000).toISOString()],
        )
        // The lock is gone once both are done.
        assert.deepEqual(
          (await readdir(`${state}/unattended/attended`)).filter((f) => !f.endsWith('.json')),
          [],
        )
      })
    })
  })

  it('lists the sessions that count now, latest end first, and removes long-expired ones without losing a renewal made meanwhile', async () => {
    await inCase(
      'lists the sessions that count now, latest end first, in the status, and removes long-expired ones',
      async () => {
        await withFakeHome(async (h) => {
          const paths = resolvePaths(h.env)
          await h.write('.config/sideby/config.json', '{"unattended":{}}')
          await markAttended(
            paths.stateDir,
            { sessionId: 'old', family: 'claude' },
            new Date(T0 - 3 * 3600_000),
          )
          await markAttended(paths.stateDir, { sessionId: 'a', family: 'claude' }, new Date(T0 - 10 * 60_000))
          await markAttended(
            paths.stateDir,
            { sessionId: 'b', family: 'claude', account: 'claude:work' },
            new Date(T0),
          )
          const s = await unattendedStatus({
            paths,
            families: ['claude'],
            env: h.env,
            now: new Date(T0 + 60_000),
          })
          assert.deepEqual(
            s.attended.map((x) => [x.sessionId, x.until]),
            [
              ['b', new Date(T0 + ATTENDED_MS).toISOString()],
              ['a', new Date(T0 - 10 * 60_000 + ATTENDED_MS).toISOString()],
            ],
          )
          assert.equal((await readdir(`${paths.stateDir}/unattended/attended`)).length, 2)
          assert.deepEqual(await listAttended(paths.stateDir, new Date(T0 + ATTENDED_MS)), [])
        })
      },
    )
    await inCase('removing a long-expired record never loses a prompt that renews it meanwhile', async () => {
      await withFakeHome(async (h) => {
        const state = resolvePaths(h.env).stateDir
        const who = { sessionId: 's1', family: 'claude' }
        await markAttended(state, who, new Date(T0 - 3 * 3600_000))
        // Between the clean-up's read of the old record and its removal, someone types in that session again.
        await listAttended(state, new Date(T0), {
          prune: true,
          beforeRemove: async () => {
            await markAttended(state, who, new Date(T0))
          },
        })
        assert.equal((await readAttended(state, 's1', new Date(T0 + 60_000)))?.at, new Date(T0).toISOString())
        assert.deepEqual(await readdir(`${state}/unattended/attended`).then((f) => f.length), 1)
      })
    })
  })

  it('neither reads nor writes through a folder someone else could change', async () => {
    await withFakeHome(async (h) => {
      const state = resolvePaths(h.env).stateDir
      await h.mkdir('elsewhere')
      await h.mkdir('.local/state/sideby/unattended')
      await symlink(h.path('elsewhere'), `${state}/unattended/attended`)
      await assert.rejects(markAttended(state, { sessionId: 's1', family: 'claude' }, new Date(T0)))
      assert.equal(await readAttended(state, 's1', new Date(T0)), undefined)
      assert.deepEqual(await listAttended(state, new Date(T0)), [])
      assert.deepEqual(await readdir(h.path('elsewhere')), [])
    })
  })
})
