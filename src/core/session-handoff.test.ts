import assert from 'node:assert/strict'
import { access, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { diffSnapshots, type FakeHome, fakeHost, snapshot, withFakeHome } from '../../testing/index.ts'
import { decide as hook } from '../handoff/hook.ts'
import { createRuntime } from '../runtime.ts'
import {
  askAgain,
  BRIEF_DONE,
  closeRun,
  dropRequest,
  ensureChainDir,
  FILES,
  HANDOFF_ENV,
  handOverWhenIdle,
  type OutcomeFile,
  outcomesDir,
  type PlanFile,
  putNewReady,
  type ReadyFile,
  type RunState,
  readJsonFile,
  requestHandoff,
  setOutcome,
  takeAsked,
  writeJsonFile,
} from './handoff-chain.ts'
import { saveBrief, worksAgain } from './handoff-run.ts'
import type { LiveSessionDeps } from './live-sessions-procs.ts'
import {
  cancelSessionHandoff,
  readOutcomes,
  requestSessionHandoff,
  type SessionHandoffDeps,
  sessionHandoffPlan,
  statusNow,
} from './session-handoff.ts'

const ID = '61230c3d-1111-4111-8111-111111111111'
const PID = 4101
const START = Date.UTC(2026, 9, 20, 2, 14, 43)

async function machine(
  h: FakeHome,
  o: { status?: string; plan?: Partial<PlanFile> | null; env?: Record<string, string>; sent?: string } = {},
) {
  await fakeHost(h, 'claude')
  await h.write('.claude-001/settings.json', '{}')
  await h.write('.claude-002/settings.json', '{}')
  await h.write('.config/sideby/config.json', JSON.stringify({ handoff: { auto: true } }))
  await h.write(
    `.claude-001/sessions/${PID}.json`,
    JSON.stringify({
      pid: PID,
      sessionId: ID,
      cwd: '/work/a',
      status: o.status ?? 'idle',
      procStart: 'Tue Oct 20 02:14:43 2026',
    }),
  )
  const dir = h.path('.local/state/sideby/handoffs/c1')
  await ensureChainDir(dir)
  const brief = join(dir, '1-claude-001.md')
  if (o.plan !== null)
    await writeJsonFile(join(dir, FILES.plan), {
      runId: 'r1',
      brief,
      at: new Date().toISOString(),
      decision: 'none',
      prepareAt: 80,
      threshold: 95,
      acceptsTo: true,
      acceptsAsk: true,
      ...o.plan,
    } satisfies PlanFile)
  const env: Record<string, string> = {
    [HANDOFF_ENV.run]: 'r1',
    [HANDOFF_ENV.dir]: dir,
    [HANDOFF_ENV.family]: 'claude',
    ...o.env,
  }
  const procs: LiveSessionDeps = {
    processes: async () => [{ pid: PID, ppid: 1, startMs: START, command: 'claude' }],
    envVar: async (_pid, name) => (name === 'CLAUDE_CONFIG_DIR' ? h.path('.claude-001') : env[name]),
    openFiles: async () => [],
  }
  const sent: string[] = []
  const deps: SessionHandoffDeps = {
    procs,
    send: async (text) => {
      sent.push(text)
      return { status: (o.sent ?? 'delivered') as 'delivered' }
    },
  }
  const rt = await createRuntime({ env: { ...h.env, HOME: h.home } })
  const file = <T>(name: string) => readJsonFile<T>(join(dir, name))
  const outcome = async () => (await readOutcomes(rt.paths.stateDir, new Date()))[0]
  const stop = (input: object = {}, event: 'Stop' | 'StopFailure' = 'Stop') =>
    hook({
      family: 'claude',
      event,
      input: { session_id: ID, ...input },
      env: { ...h.env, HOME: h.home, ...env },
      now: new Date(Date.now() + 1000),
    })
  return { rt, deps, dir, brief, sent, file, outcome, stop, hookEnv: { ...h.env, HOME: h.home, ...env } }
}

const to = { to: 'claude:002', byUser: true }
const LOGGED_OUT = 'Not logged in · Please run /login'

describe('handing a running session over from outside (ADR-0174)', () => {
  it('asks an idle session for the Brief, and its next Stop hands over to the Account the user picked', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const before = await snapshot(h.path('.claude-001'))
      const r = await requestSessionHandoff(m.rt, ID, to, m.deps)
      assert.deepEqual([r.when, r.brief, m.sent.length], ['brief', 'session', 1])
      assert.match(m.sent[0]!, /1-claude-001\.md/)
      assert.equal(await m.file(FILES.ready), null, 'the turn under way is never cut')
      await h.write('.local/state/sideby/handoffs/c1/1-claude-001.md', `# Task\n${BRIEF_DONE}\n`)
      await hook({
        family: 'claude',
        event: 'Stop',
        input: { session_id: ID },
        env: m.hookEnv,
        now: new Date(Date.now() + 1000),
      })
      const ready = await m.file<ReadyFile>(FILES.ready)
      assert.deepEqual(
        [ready?.to, ready?.byUser, ready?.brief, ready?.briefSource, ready?.id],
        ['claude:002', true, m.brief, 'agent', r.id],
      )
      assert.equal(await m.file(FILES.request), null)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.path('.claude-001'))), [])
    })
  })

  it('lets a busy session end its turn, asks it once for the Brief, and goes on without one', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'busy' })
      const r = await requestSessionHandoff(m.rt, ID, to, m.deps)
      assert.deepEqual([r.when, m.sent.length], ['turn-end', 0])
      const stop = (n: number) =>
        hook({
          family: 'claude',
          event: 'Stop',
          input: { session_id: ID },
          env: m.hookEnv,
          now: new Date(Date.now() + n * 1000),
        })
      assert.match(JSON.stringify((await stop(1)).output), /"decision":"block"/)
      assert.equal(await m.file(FILES.ready), null)
      assert.equal((await readOutcomes(m.rt.paths.stateDir, new Date()))[0]?.state, 'writing')
      assert.deepEqual(await stop(2), {})
      const ready = await m.file<ReadyFile>(FILES.ready)
      assert.deepEqual([ready?.to, ready?.brief], ['claude:002', undefined])
    })
  })

  it('falls back to a Brief of its own when the message does not arrive, or the user does not want to wait', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h, { sent: 'paste-needed' })
      const r = await requestSessionHandoff(m.rt, ID, to, m.deps)
      assert.deepEqual([r.when, r.brief], ['now', 'sideby'])
      assert.equal((await m.file<ReadyFile>(FILES.ready))?.now, true)
    })
    await withFakeHome(async (h) => {
      const m = await machine(h)
      await requestSessionHandoff(m.rt, ID, to, m.deps)
      await assert.rejects(requestSessionHandoff(m.rt, ID, to, m.deps), { code: 'already-asked' })
      assert.equal((await requestSessionHandoff(m.rt, ID, { byUser: true, now: true }, m.deps)).when, 'now')
      const ready = await m.file<ReadyFile>(FILES.ready)
      assert.deepEqual([ready?.to, ready?.cut], ['claude:002', undefined])
    })
    // WHY: the message got there, and that alone does not say which turn runs: only the record does.
    const line = (text: string) => JSON.stringify({ type: 'user', message: { role: 'user', content: text } })
    const queued = JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: 'And the docs.' })
    for (const [said, cut] of [
      [(brief: string) => [line('Fix it.'), line(`Write the handoff brief to ${brief}`)], true],
      [(brief: string) => [line(`Write the handoff brief to ${brief}`), line('Run the tests first.')], false],
      [(brief: string) => [line(`Write the handoff brief to ${brief}`), queued], false],
      [(brief: string) => [line('Fix it.'), queued.replace('And the docs.', brief)], false],
      [() => ['not json'], false],
    ] as const)
      await withFakeHome(async (h) => {
        const m = await machine(h)
        const at = h.path('.claude-001/projects/p/s.jsonl')
        await h.write('.claude-001/projects/p/s.jsonl', `${said(m.brief).join('\n')}\n`)
        await writeJsonFile(join(m.dir, FILES.run('r1')), { sessionId: ID, transcriptPath: at })
        await requestSessionHandoff(m.rt, ID, to, m.deps)
        await h.write(
          `.claude-001/sessions/${PID}.json`,
          JSON.stringify({
            pid: PID,
            sessionId: ID,
            cwd: '/work/a',
            status: 'busy',
            procStart: 'Tue Oct 20 02:14:43 2026',
          }),
        )
        const r = await requestSessionHandoff(m.rt, ID, { byUser: true, now: true }, m.deps)
        const ready = await m.file<ReadyFile>(FILES.ready)
        assert.deepEqual([r.when, ready?.cut], cut ? ['now', true] : ['turn-end', undefined])
        if (ready) {
          const busy = async () => 'busy'
          assert.equal(await worksAgain(ready, m.brief, busy), 'no')
          assert.equal(await worksAgain(ready, m.brief, async () => 'decision'), 'yes', 'it asks the user')
          await h.write('.claude-001/projects/p/s.jsonl', `${line('Something else.')}\n`)
          assert.equal(await worksAgain(ready, m.brief, busy), 'yes', 'another turn runs by now')
        }
      })
  })

  it("never ends a turn it cannot see or that is at the user's own work", async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'somethingnew' })
      const r = await requestSessionHandoff(m.rt, ID, to, m.deps)
      assert.deepEqual([r.when, m.sent.length, await m.file(FILES.ready)], ['turn-end', 1, null])
      assert.equal((await m.file<ReadyFile>(FILES.request))?.askBrief, true)
      await requestSessionHandoff(m.rt, ID, { byUser: true, now: true }, m.deps)
      assert.equal(await m.file(FILES.ready), null, '--now cannot tell either')
    })
    await withFakeHome(async (h) => {
      const m = await machine(h, {
        status: 'somethingnew',
        sent: 'paste-needed',
        plan: { agentBrief: false },
      })
      const r = await requestSessionHandoff(m.rt, ID, to, m.deps)
      assert.deepEqual([r.when, await m.file(FILES.ready)], ['next-turn', null])
      assert.doesNotMatch(m.sent[0]!, /Write the handoff brief/, 'it may not be able to write a file')
      assert.equal((await m.outcome())?.waits, 'next-turn')
    })
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'busy' })
      const until = new Date(Date.now() + 3_600_000).toISOString()
      await writeJsonFile(join(m.dir, FILES.waiting), { runId: 'r1', until, at: until, trigger: 'limit' })
      await requestSessionHandoff(m.rt, ID, to, m.deps)
      assert.equal(await m.file(FILES.ready), null, 'it works again after its limit')
    })
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'busy' })
      await requestSessionHandoff(m.rt, ID, to, m.deps)
      const r = await requestSessionHandoff(m.rt, ID, { byUser: true, now: true }, m.deps)
      assert.deepEqual([r.when, r.brief, await m.file(FILES.ready)], ['turn-end', 'sideby', null])
      assert.equal((await m.file<ReadyFile>(FILES.request))?.askBrief, undefined)
    })
  })

  it('goes where the user said also when the sign-in ends before the Brief is written', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const { id } = await requestSessionHandoff(m.rt, ID, to, m.deps)
      await hook({
        family: 'claude',
        event: 'StopFailure',
        input: {
          session_id: ID,
          error: 'authentication_failed',
          last_assistant_message: 'Not logged in · Please run /login',
        },
        env: m.hookEnv,
        now: new Date(Date.now() + 1000),
      })
      const ready = await m.file<ReadyFile>(FILES.ready)
      assert.deepEqual(
        [ready?.id, ready?.to, ready?.byUser, ready?.loginLost],
        [id, 'claude:002', true, true],
      )
      assert.equal(await m.file(FILES.request), null)
    })
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const { id } = await requestSessionHandoff(m.rt, ID, to, m.deps)
      const lost: ReadyFile = { runId: 'r1', at: new Date().toISOString(), trigger: 'login', sessionId: ID }
      await writeJsonFile(join(m.dir, FILES.ready), lost)
      const both = await takeAsked(m.dir, lost)
      assert.deepEqual([both.id, both.to, both.loginLost, both.at], [id, 'claude:002', true, lost.at])
      assert.equal(await m.file(FILES.request), null)
    })
  })

  it('can be taken back until the session ends', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'busy' })
      const { id } = await requestSessionHandoff(m.rt, ID, to, m.deps)
      assert.equal((await sessionHandoffPlan(m.rt, ID, m.deps)).pending?.id, id)
      assert.equal((await cancelSessionHandoff(m.rt, ID, m.deps)).cancelled, true)
      assert.equal(await m.file(FILES.request), null)
      assert.equal((await cancelSessionHandoff(m.rt, ID, m.deps)).cancelled, false)
      assert.equal((await readOutcomes(m.rt.paths.stateDir, new Date()))[0]?.state, 'cancelled')
    })
  })

  it('stays taken back, whatever the message under way or the end of the turn says later', async () => {
    for (const sent of ['delivered', 'paste-needed'])
      await withFakeHome(async (h) => {
        const m = await machine(h)
        const send = m.deps.send!
        m.deps.send = async (text) => {
          assert.equal((await cancelSessionHandoff(m.rt, ID, m.deps)).cancelled, true)
          return { ...(await send(text)), status: sent as 'delivered' }
        }
        await assert.rejects(requestSessionHandoff(m.rt, ID, to, m.deps), { code: 'cancelled' })
        assert.deepEqual(await m.stop(), {})
        assert.deepEqual(
          [await m.file(FILES.request), await m.file(FILES.ready), (await m.outcome())?.state],
          [null, null, 'cancelled'],
        )
      })
  })

  it('goes on by itself when the turn that began meanwhile ended before the request was put back', async () => {
    for (const idle of [true, false])
      await withFakeHome(async (h) => {
        const m = await machine(h, { sent: 'paste-needed' })
        const { id } = await requestSessionHandoff(m.rt, ID, to, m.deps)
        const ready = (await m.file<ReadyFile>(FILES.ready))!
        assert.equal(ready.held, undefined)
        const stop = handOverWhenIdle(m.dir, 'r1', async () => (idle ? 'idle' : 'other'), {
          looks: [5, 5],
          again: 5,
        })
        await askAgain(m.dir, ready)
        for (let i = 0; i < 100 && !(idle && (await m.file(FILES.ready))); i++)
          await new Promise((r) => setTimeout(r, 10))
        stop()
        const [there, gone] = idle ? [FILES.ready, FILES.request] : [FILES.request, FILES.ready]
        assert.deepEqual([(await m.file<ReadyFile>(there))?.id, await m.file(gone)], [id, null])
      })
  })

  it('ends a session only where what it shows is no work and no question of the user', async () => {
    const at = { runId: 'r1', at: '', trigger: 'manual', id: 'a-00000000', sessionId: ID } as const
    const table: [Partial<ReadyFile>, string, string][] = [
      [{}, 'idle', 'no'],
      [{}, 'unknown', 'no'],
      [{ now: true }, 'unknown', 'yes'],
      [{ now: true, halted: true }, 'unknown', 'no'],
      [{ held: true, now: true }, 'needs-you', 'no'],
      [{ held: true, now: true }, 'decision', 'yes'],
      [{ halted: true }, 'decision', 'yes'],
      [{ halted: true }, 'needs-you', 'no'],
      [{ now: true }, 'needs-you', 'yes'],
      [{ cut: true, now: true }, 'busy', 'yes'],
      [{}, 'gone', 'other-session'],
    ]
    for (const [o, status, is] of table)
      assert.equal(
        await worksAgain({ ...at, ...o }, '/b.md', async () => status),
        is,
        JSON.stringify([o, status]),
      )
  })

  it('touches only the request and the run it is about', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const { id } = await requestSessionHandoff(m.rt, ID, to, m.deps)
      await dropRequest(m.dir, 'session-changed', (r) => r.id === 'older-00000000')
      assert.equal((await m.file<ReadyFile>(FILES.request))?.id, id)
      const old: ReadyFile = {
        runId: 'r0',
        at: new Date().toISOString(),
        trigger: 'manual',
        id: 'old-00000000',
      }
      await writeJsonFile(join(m.dir, FILES.ready), old)
      await writeFile(m.brief, `# Task\n${BRIEF_DONE}\n`)
      await m.stop()
      assert.equal((await m.file<ReadyFile>(FILES.ready))?.id, id)
    })
    await withFakeHome(async (h) => {
      const m = await machine(h)
      await closeRun(m.dir, 'r1')
      await assert.rejects(requestSessionHandoff(m.rt, ID, to, m.deps), { code: 'run-ended' })
      assert.equal(await m.file(FILES.request), null)
    })
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'busy' })
      await requestSessionHandoff(m.rt, ID, to, m.deps)
      const lost = { runId: 'r1', at: new Date().toISOString(), trigger: 'login', sessionId: ID }
      await writeJsonFile(join(m.dir, FILES.ready), lost)
      const stop = handOverWhenIdle(m.dir, 'r1', async () => 'idle', { looks: [5], again: 5 })
      const request = (await m.file<ReadyFile>(FILES.request))!
      await writeJsonFile(join(m.dir, FILES.request), request)
      await new Promise((r) => setTimeout(r, 300))
      stop()
      assert.deepEqual(await m.file(FILES.ready), lost, 'the lost sign-in is still told')
    })
  })

  it('loses neither a request nor a lost sign-in to a hook or a command that comes late', async () => {
    const OTHER = '71230c3d-1111-4111-8111-111111111111'
    const at = () => new Date().toISOString()
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const { id } = await requestSessionHandoff(m.rt, ID, to, m.deps)
      const request = (await m.file<ReadyFile>(FILES.request))!
      assert.equal(await putNewReady(m.dir, { ...request, now: true }), true)
      const gone = {
        error: 'authentication_failed',
        last_assistant_message: LOGGED_OUT,
      }
      await m.stop(gone, 'StopFailure')
      const both = await m.file<ReadyFile>(FILES.ready)
      assert.deepEqual([both?.id, both?.loginLost, both?.halted], [id, true, true])
      assert.notEqual(both?.at, request.at, 'the parent, which may be picking, looks again')
      // WHY: the other way round the sign-in is there first, and the request stays for the parent to take along.
      const lost: ReadyFile = { runId: 'r1', at: at(), trigger: 'login', sessionId: ID }
      await writeJsonFile(join(m.dir, FILES.ready), lost)
      assert.equal(await putNewReady(m.dir, { ...request, now: true }), false)
      assert.deepEqual(await m.file(FILES.ready), lost)
      // WHY: a run that took this one's place has files of its own.
      const plan = (await m.file<PlanFile>(FILES.plan))!
      await writeJsonFile(join(m.dir, FILES.plan), { ...plan, runId: 'r2' })
      const next = { ...lost, runId: 'r2' }
      await writeJsonFile(join(m.dir, FILES.ready), next)
      await m.stop(gone, 'StopFailure')
      await assert.rejects(requestHandoff(m.hookEnv), { code: 'run-ended' })
      assert.deepEqual(await m.file(FILES.ready), next)
    })
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const begins = (session_id: string, source: string) =>
        hook({
          family: 'claude',
          event: 'SessionStart',
          input: { session_id, source },
          env: { ...m.hookEnv, SIDEBY_ACCOUNT: 'claude:001' },
          now: new Date(),
        })
      await begins(ID, 'startup')
      await writeFile(m.brief, `# The task before\n${BRIEF_DONE}\n`)
      await begins(OTHER, 'resume')
      await assert.rejects(access(m.brief), 'what was written for another task is not this one’s Brief')
      await m.stop({ error: 'rate_limit', last_assistant_message: 'You’ve hit your limit' }, 'StopFailure')
      await m.stop({ error: 'authentication_failed', last_assistant_message: LOGGED_OUT }, 'StopFailure')
      assert.equal(await m.file(FILES.ready), null, 'a late limit of the session before')
      assert.equal((await m.file<RunState>(FILES.run('r1')))?.sessionId, OTHER)
      const mine: ReadyFile = { runId: 'r1', id: 'b-00000000', at: at(), trigger: 'manual', sessionId: OTHER }
      await writeJsonFile(join(m.dir, FILES.request), mine)
      await m.stop()
      assert.deepEqual(await m.file(FILES.request), mine, 'a late Stop of the session before')
      const stop = handOverWhenIdle(m.dir, 'r1', async () => 'gone', { looks: [5], again: 5 })
      await writeJsonFile(join(m.dir, FILES.request), mine)
      for (let i = 0; i < 100 && (await m.file(FILES.request)); i++)
        await new Promise((r) => setTimeout(r, 10))
      stop()
      assert.equal(await m.file(FILES.request), null, 'a session that is no longer there')
    })
  })

  it('takes a stopped session that says nothing of itself only while it was told nothing since', async () => {
    const line = (type: string, text: string) =>
      `${JSON.stringify({ type, message: { role: type, content: [{ type: 'text', text }] } })}\n`
    for (const [more, when] of [
      ['', 'now'],
      [line('assistant', 'You’ve hit your limit'), 'now'],
      [line('user', 'Now the docs.'), 'turn-end'],
    ] as const)
      await withFakeHome(async (h) => {
        const m = await machine(h, { status: 'somethingnew' })
        const name = '.claude-001/projects/p/s.jsonl'
        const first = line('user', 'Fix it.')
        await h.write(name, first)
        await m.stop({ transcript_path: h.path(name), error: 'rate_limit' }, 'StopFailure')
        await writeJsonFile(join(m.dir, FILES.waiting), {
          runId: 'r1',
          until: new Date(Date.now() + 3_600_000).toISOString(),
          at: new Date().toISOString(),
          trigger: 'limit',
        })
        await rm(join(m.dir, FILES.ready), { force: true })
        await h.write(name, first + more)
        assert.equal((await requestSessionHandoff(m.rt, ID, to, m.deps)).when, when, more)
        const ready = await m.file<ReadyFile>(FILES.ready)
        if (!ready) return
        assert.equal(await worksAgain(ready, m.brief, async () => 'unknown'), 'no')
        await h.write(name, first + more + line('user', 'And the tests.'))
        assert.equal(
          await worksAgain(ready, m.brief, async () => 'unknown'),
          'yes',
          'told while sideby picked',
        )
      })
  })

  it('hands over no Brief of a request taken back or of the session before', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const account = (await m.rt.accounts()).find((a) => a.ref === 'claude:001')!
      const handoff = {
        ...m.rt.families.get('claude')!.handoff!,
        briefFromSession: async () => '## Task\nThe task now\n',
      }
      const handed = async (ready: Partial<ReadyFile>) => {
        const at = new Date().toISOString()
        const all = { runId: 'r1', at, trigger: 'manual' as const, ...ready }
        const o = { dir: m.dir, brief: m.brief, runId: 'r1', cwd: h.home }
        return readFile((await saveBrief(handoff, account, all, o)).done.path, 'utf8')
      }
      const old = `# The task before\n${BRIEF_DONE}\n`
      await requestSessionHandoff(m.rt, ID, to, m.deps)
      await writeFile(m.brief, old)
      assert.equal((await cancelSessionHandoff(m.rt, ID, m.deps)).cancelled, true)
      await assert.rejects(access(m.brief), 'written before it was taken back')
      await writeFile(m.brief, old)
      const late = await handed({ id: 'b-00000000' })
      assert.match(late, /The task now/)
      assert.doesNotMatch(late, /The task before/, 'written after it was taken back')
      const asked = new Date(Date.now() - 1000).toISOString()
      await writeFile(m.brief, '# Half of it\n')
      assert.match(await handed({ id: 'b-00000000', briefAskedAt: asked }), /Half of it.*The task now/s)
      await writeFile(m.brief, old)
      assert.match(await handed({ trigger: 'limit' }), /The task before.*The task now/s, 'it worked on since')
      await writeFile(m.brief, old)
      const since = new Date(Date.now() + 1000).toISOString()
      await writeJsonFile(join(m.dir, FILES.run('r1')), { sessionId: ID, since })
      assert.doesNotMatch(await handed({}), /The task before/, 'older than this session')
    })
  })

  it('looks again at a request that came back while it looked', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const at = join(m.dir, FILES.request)
      const r: ReadyFile = { runId: 'r1', id: 'b-00000000', at: new Date().toISOString(), trigger: 'manual' }
      let looks = 0
      const look = async () => {
        if (looks++) return 'idle' as const
        await writeJsonFile(at, { ...r, to: 'claude:002' })
        await new Promise((done) => setTimeout(done, 400))
        return 'other' as const
      }
      const stop = handOverWhenIdle(m.dir, 'r1', look, { looks: [5], again: 5 })
      await writeJsonFile(at, r)
      for (let i = 0; i < 300 && !(await m.file(FILES.ready)); i++)
        await new Promise((d) => setTimeout(d, 10))
      stop()
      assert.equal((await m.file<ReadyFile>(FILES.ready))?.to, 'claude:002')
    })
  })

  it('takes a pick made in the session itself past two rules only, and never in a Chat', async () => {
    const own = { [HANDOFF_ENV.run]: 'r1' }
    for (const [env, chat, ok] of [
      [own, false, true],
      [{}, false, false],
      [own, true, false],
    ] as const)
      await withFakeHome(async (h) => {
        const m = await machine(h, {
          status: 'busy',
          ...(chat ? { plan: { chat: true } } : {}),
        })
        Object.assign(m.rt.env, env)
        const ask = requestSessionHandoff(
          m.rt,
          ID,
          { to: 'claude:002', byUser: false, ownSession: true },
          m.deps,
        )
        if (!ok) return assert.rejects(ask, { code: 'ask-the-user' })
        await ask
        const r = await m.file<ReadyFile>(FILES.request)
        assert.deepEqual([r?.byUser, r?.byAi], [true, true])
      })
  })

  it('never goes back from a later state', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const { id } = await requestSessionHandoff(m.rt, ID, to, m.deps)
      for (const [next, is] of [
        ['done', 'done'],
        ['writing', 'done'],
        ['failed', 'failed'],
        ['done', 'failed'],
      ] as const) {
        await setOutcome(m.dir, id, { state: next })
        assert.equal((await m.outcome())?.state, is, next)
      }
    })
  })

  it('counts the Brief as asked for only once the session has the message', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const send = m.deps.send!
      m.deps.send = async (text) => {
        const r = await m.file<ReadyFile>(FILES.request)
        assert.deepEqual([r?.asking, r?.briefAskedAt], [true, undefined])
        await requestSessionHandoff(m.rt, ID, { byUser: true, now: true }, m.deps)
        assert.equal(
          (await m.file<ReadyFile>(FILES.ready))?.cut,
          undefined,
          'a turn that runs is the user’s own',
        )
        return send(text)
      }
      await requestSessionHandoff(m.rt, ID, to, m.deps)
    })
  })

  it('leaves the session alone that goes on in another run or under another id', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const real = m.rt.handoffChoices
      m.rt.handoffChoices = async (...args) => {
        const plan = (await m.file<PlanFile>(FILES.plan))!
        await writeJsonFile(join(m.dir, FILES.plan), { ...plan, runId: 'r2' })
        return real(...args)
      }
      await assert.rejects(requestSessionHandoff(m.rt, ID, to, m.deps), { code: 'changed' })
      assert.deepEqual([await m.file(FILES.request), await m.outcome(), m.sent], [null, undefined, []])
    })
    await withFakeHome(async (h) => {
      const m = await machine(h, { sent: 'paste-needed' })
      await requestSessionHandoff(m.rt, ID, to, m.deps)
      await hook({
        family: 'claude',
        event: 'SessionStart',
        input: { session_id: '71230c3d-1111-4111-8111-111111111111', source: 'clear' },
        env: { ...m.hookEnv, SIDEBY_ACCOUNT: 'claude:001' },
        now: new Date(),
      })
      assert.deepEqual([await m.file(FILES.ready), (await m.outcome())?.reason], [null, 'session-changed'])
    })
  })

  it('takes one of two requests made at once, and says so to the other', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'busy' })
      const both = await Promise.allSettled([
        requestSessionHandoff(m.rt, ID, to, m.deps),
        requestSessionHandoff(m.rt, ID, to, m.deps),
        requestSessionHandoff(m.rt, ID, to, m.deps),
      ])
      const lost = both.filter((r) => r.status === 'rejected')
      assert.deepEqual(
        lost.map((r) => (r.reason as { code?: string }).code),
        ['already-asked', 'already-asked'],
      )
      assert.equal((await readOutcomes(m.rt.paths.stateDir, new Date())).length, 1)
      await assert.rejects(requestHandoff(m.hookEnv), { code: 'already-asked' })
    })
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'busy' })
      await requestHandoff(m.hookEnv)
      await assert.rejects(requestSessionHandoff(m.rt, ID, to, m.deps), { code: 'already-asked' })
      assert.equal((await m.file<ReadyFile>(FILES.request))?.id, undefined)
    })
  })

  it('does nothing for a click on a list that is out of date', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'busy' })
      const old = await requestSessionHandoff(m.rt, ID, to, m.deps)
      await cancelSessionHandoff(m.rt, ID, m.deps)
      await requestSessionHandoff(m.rt, ID, to, m.deps)
      const request = await m.file<ReadyFile>(FILES.request)
      const seen = { ask: old.id }
      assert.equal((await cancelSessionHandoff(m.rt, ID, m.deps, seen)).cancelled, false)
      for (const o of [
        { byUser: true, now: true, seen },
        { ...to, seen: { run: 'r0' } },
        { ...to, seen: { from: 'claude:002' } },
      ])
        await assert.rejects(requestSessionHandoff(m.rt, ID, o, m.deps), { code: 'changed' })
      assert.deepEqual(await m.file(FILES.request), request)
    })
    await withFakeHome(async (h) => {
      const m = await machine(h)
      await assert.rejects(requestSessionHandoff(m.rt, ID, { byUser: true, now: true }, m.deps), {
        code: 'not-asked',
      })
    })
  })

  it('leaves "Automatic" to the Handoff Rules of the moment the session ends', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'busy' })
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({ handoff: { auto: true, sameFamily: true } }),
      )
      const r = await requestSessionHandoff(m.rt, ID, { to: 'auto', byUser: true }, m.deps)
      const request = await m.file<ReadyFile>(FILES.request)
      assert.deepEqual([r.to, request?.to, request?.byUser], ['claude:002', undefined, undefined])
    })
  })

  it('takes the record of the session that was picked, and none when the terminal went on in another', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'busy' })
      await m.stop({ session_id: 'another', transcript_path: '/work/another.jsonl' })
      await requestSessionHandoff(m.rt, ID, to, m.deps)
      assert.equal((await m.file<ReadyFile>(FILES.request))?.transcriptPath, undefined)
      await m.stop({ session_id: 'another', transcript_path: '/work/another.jsonl' })
      const o = await m.outcome()
      assert.deepEqual([o?.state, o?.reason], ['requested', undefined])
      assert.equal(await m.file(FILES.ready), null)
    })
    await withFakeHome(async (h) => {
      const m = await machine(h, { status: 'busy', plan: { agentBrief: false } })
      await requestSessionHandoff(m.rt, ID, to, m.deps)
      await m.stop({ transcript_path: '/work/now.jsonl' })
      assert.equal((await m.file<ReadyFile>(FILES.ready))?.transcriptPath, '/work/now.jsonl')
    })
  })

  it('forgets a request whose `sideby run` is gone', async () => {
    await withFakeHome(async (h) => {
      const gone = 2 ** 30
      const m = await machine(h, { status: 'busy', plan: { pid: process.pid } })
      const { id } = await requestSessionHandoff(m.rt, ID, to, m.deps)
      assert.equal((await m.outcome())?.state, 'requested')
      const at = join(outcomesDir(m.rt.paths.stateDir), `${id}.json`)
      await writeJsonFile(at, { ...(await readJsonFile<OutcomeFile>(at))!, pid: gone })
      assert.equal(await m.outcome(), undefined)
      const plan = (await m.file<PlanFile>(FILES.plan))!
      await writeJsonFile(join(m.dir, FILES.plan), { ...plan, pid: gone })
      await assert.rejects(requestSessionHandoff(m.rt, ID, to, m.deps), { code: 'run-ended' })
    })
  })

  it('keeps the Handoff Rules for a request an AI made', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h)
      await assert.rejects(requestSessionHandoff(m.rt, ID, { to: 'claude:002', byUser: false }, m.deps), {
        code: 'ask-the-user',
      })
      assert.equal(await m.file(FILES.request), null)
    })
  })

  it('writes nothing where the session cannot hand over, and says what to do', async () => {
    const cases: [string, Parameters<typeof machine>[1]][] = [
      ['older-sideby', { plan: { acceptsAsk: undefined } }],
      ['older-sideby', { plan: { runId: 'another' } }],
      ['older-sideby', { env: { [HANDOFF_ENV.dir]: '/tmp' } }],
      ['not-started-by-sideby', { env: { [HANDOFF_ENV.run]: '' } }],
      ['waiting-for-answer', { status: 'waiting' }],
    ]
    for (const [code, o] of cases)
      await withFakeHome(async (h) => {
        const m = await machine(h, o)
        const before = await snapshot(h.home)
        const plan = await sessionHandoffPlan(m.rt, ID, m.deps)
        assert.equal(plan.problem?.code, code)
        assert.ok(plan.problem?.command, 'every refusal names the next step')
        await assert.rejects(requestSessionHandoff(m.rt, ID, to, m.deps), { code })
        const diff = diffSnapshots(before, await snapshot(h.home))
        assert.deepEqual(
          diff.filter((p) => /handoff/.test(p)),
          [],
        )
      })
  })

  it('offers an Orca Claude Chat only other Claude Accounts', async () => {
    await withFakeHome(async (h) => {
      await h.write('.codex/config.toml', '')
      const m = await machine(h, { env: { ORCA_STRUCTURED_SESSION: '1' } })
      const plan = await sessionHandoffPlan(m.rt, ID, m.deps)
      assert.equal(plan.place, 'chat')
      assert.ok(plan.choices.length > 0)
      assert.deepEqual([...new Set(plan.choices.map((c) => c.family))], ['claude'])
    })
  })

  // WHY: a request is made over seconds in which the session, the user and another surface go on. So each kind of change
  // is made at every single look; then the parent's own check says whether it would end the session.
  it('never lets a session be ended that works, asks or is another one, whenever something changes', async () => {
    const OTHER = '71230c3d-1111-4111-8111-111111111111'
    const kinds = ['works', 'asks', 'clears', 'cancels', 'next-run', 'twin', 'limit'] as const
    const run = async (kind: (typeof kinds)[number] | 'nothing', at: number, now: boolean, sent: string) => {
      let looks = 0
      await withFakeHome(async (h) => {
        const m = await machine(h, { sent })
        let id = ID
        let status = 'idle'
        const show = async (account: string, pid: number, sessionId: string, is: string) => {
          const body = { pid, sessionId, cwd: '/work/a', status: is, procStart: 'Tue Oct 20 02:14:43 2026' }
          await h.write(`.claude-${account}/sessions/${pid}.json`, JSON.stringify(body))
        }
        const change = async () => {
          if (kind === 'works' || kind === 'asks' || kind === 'twin') {
            status = kind === 'asks' ? 'waiting' : 'busy'
            await show('001', PID, ID, status)
          }
          if (kind === 'twin') await show('002', PID + 1, ID, 'idle')
          if (kind === 'clears') {
            id = OTHER
            await show('001', PID, OTHER, 'idle')
            await hook({
              family: 'claude',
              event: 'SessionStart',
              input: { session_id: OTHER, source: 'clear' },
              env: { ...m.hookEnv, SIDEBY_ACCOUNT: 'claude:001' },
              now: new Date(),
            })
          }
          if (kind === 'cancels') await cancelSessionHandoff(m.rt, ID, m.deps)
          if (kind === 'next-run') {
            const plan = (await m.file<PlanFile>(FILES.plan))!
            await writeJsonFile(join(m.dir, FILES.plan), { ...plan, runId: 'r2' })
          }
          if (kind === 'limit')
            await m.stop(
              { error: 'rate_limit', last_assistant_message: 'You have hit your limit' },
              'StopFailure',
            )
        }
        const look = async () => {
          if (++looks === at) await change()
        }
        const looked =
          <A extends unknown[], R>(real: (...a: A) => Promise<R>) =>
          async (...a: A): Promise<R> => {
            await look()
            return real(...a)
          }
        const real = m.deps.procs!
        m.deps.procs = { ...real }
        m.deps.procs.processes = async () => {
          await look()
          const own = await real.processes()
          return kind === 'twin' ? [...own, { ...own[0]!, pid: PID + 1 }] : own
        }
        m.deps.procs.envVar = async (pid, name) =>
          pid === PID + 1 && name === 'CLAUDE_CONFIG_DIR' ? h.path('.claude-002') : real.envVar(pid, name)
        const { handoffChoices, handoffDecision } = m.rt
        m.rt.handoffChoices = looked(handoffChoices)
        m.rt.handoffDecision = looked(handoffDecision)
        const send = m.deps.send!
        m.deps.send = looked(send)
        const why = `${kind} at ${at}, now ${now}, ${sent}`
        const asked = async (o: Parameters<typeof requestSessionHandoff>[2]) =>
          requestSessionHandoff(m.rt, ID, o, m.deps).catch((err: Error & { code?: string }) => {
            assert.ok(err.code, `${why}: ${err.message}`)
          })
        await asked({ ...to, ...(now ? { now } : {}) })
        if (!now) await asked({ byUser: true, now: true })
        const ready = await m.file<ReadyFile>(FILES.ready)
        if (ready?.id && ready.runId === 'r1') {
          const end = await worksAgain(ready, m.brief, async () =>
            statusNow(m.rt, { ref: 'claude:001', family: 'claude' }, ready.sessionId!, m.deps.procs),
          )
          if (end === 'no') {
            assert.equal(ready.sessionId, id, `${why}: ends another session`)
            assert.ok(status === 'idle' || ready.halted, `${why}: ends one that ${status}`)
          }
        }
        // WHY: nothing may wait for good: what is open has a file somebody acts on, and what has none is over.
        const left = await m.file<ReadyFile>(FILES.ready)
        const request = await m.file<ReadyFile>(FILES.request)
        const o = await m.outcome()
        const open = ['requested', 'writing'].includes(o?.state ?? '')
        if (kind !== 'next-run') assert.equal(open, [request?.id, left?.id].includes(o?.id ?? '-'), why)
      })
      return looks
    }
    for (const [sent, now] of [
      ['delivered', false],
      ['paste-needed', true],
    ] as const) {
      const looks = await run('nothing', 0, now, sent)
      assert.ok(looks > 2, `${looks} looks`)
      for (const kind of now ? (['works', 'asks', 'twin'] as const) : kinds)
        await Promise.all(Array.from({ length: looks }, (_, n) => run(kind, n + 1, now, sent)))
    }
  })
})
