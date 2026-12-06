// The Unattended page's routes (spec §3.37 "面板"): the status in the Panel state, turning it on and off with the
// request that undoes it, the Schedule written whole, Pending Decisions with the way back to their Session, and the
// Panel's usual checks. Live Sessions come from a fake, so no test reads real processes.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runInNewContext } from 'node:vm'
import { asBuiltin, demoFamily, demoPlugin, seedDemoMain } from '../../testing/demo.ts'
import { diffSnapshots, type FakeHome, fakeHost, snapshot, withFakeHome } from '../../testing/index.ts'
import type { LiveSession } from '../core/live-sessions.ts'
import { addPendingDecision } from '../core/unattended-pending.ts'
import { createRuntime } from '../runtime.ts'
import {
  createPanelHandler,
  LIVE_SESSIONS_SOURCE,
  type PanelState,
  type PanelUnattended,
  type PanelUnattendedChange,
} from './handler.ts'
import { PAGE_SCRIPT } from './page-script.ts'

const LIVE = '7a1c0d2e-0000-4000-8000-00000000a001'
const ENDED = '7a1c0d2e-0000-4000-8000-00000000a002'

function live(home: string): LiveSession {
  return {
    account: 'demo:main',
    accountLabel: 'dm',
    family: 'demo',
    sessionId: LIVE,
    title: 'night run',
    label: 'dm · night run · 7a1c0d2e',
    status: 'busy',
    cwd: join(home, 'code/app'),
    guessed: false,
    resumeCommand: `sideby run demo:main -- --resume ${LIVE}`,
    reference: "dm's session 7a1c0d2e (night run).",
    pid: 101,
  }
}

function call(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, method, path, headers: { 'content-type': 'application/json', ...headers } },
      (res) => {
        let text = ''
        res.on('data', (d: Buffer) => (text += d))
        res.on('end', () => {
          let parsed: Record<string, unknown> = {}
          try {
            parsed = JSON.parse(text) as Record<string, unknown>
          } catch {}
          resolve({ status: res.statusCode ?? 0, body: parsed })
        })
      },
    )
    req.on('error', reject)
    req.end(body === undefined ? undefined : JSON.stringify(body))
  })
}

async function panel(h: FakeHome, readOnly = false, useBuiltins = false) {
  await seedDemoMain(h.write)
  const runtime = () =>
    createRuntime({
      env: h.env,
      ...(useBuiltins ? {} : { builtins: [asBuiltin(demoPlugin(demoFamily()))] }),
    })
  const home = h.env.HOME!
  let handler: ReturnType<typeof createPanelHandler> | undefined
  const server = createServer((req, res) => void handler!(req, res))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  handler = createPanelHandler({
    runtime,
    allowedHosts: [`127.0.0.1:${port}`],
    readOnly,
    ...{ [LIVE_SESSIONS_SOURCE]: { list: async () => ({ sessions: [live(home)], problems: [] }) } },
  })
  const good = { origin: `http://127.0.0.1:${port}`, 'x-sideby-token': handler.token }
  const post = (path: string, body: unknown = {}) => call(port, 'POST', path, good, body)
  const state = async () => (await call(port, 'GET', '/api/state', {})).body as unknown as PanelState
  return { server, port, good, post, state, home }
}

const close = (s: Server) =>
  new Promise<void>((r) => {
    s.close(() => r())
    s.closeAllConnections()
  })

const config = async (h: FakeHome) =>
  JSON.parse(await readFile(join(h.env.XDG_CONFIG_HOME ?? h.path('.config'), 'sideby/config.json'), 'utf8'))

describe('the Unattended page (spec §3.37)', () => {
  it('puts the status in the Panel state, for the computer and not for a session the server runs in', async () => {
    await withFakeHome(async (h) => {
      h.env.SIDEBY_UNATTENDED = '1'
      const p = await panel(h)
      try {
        const st = (await p.state()).unattended!
        assert.equal(st.on, false)
        assert.equal(st.reason, 'off')
        assert.equal(st.configured, false)
        assert.deepEqual(st.schedule, [])
        const page = (await p.post('/api/unattended')).body as unknown as PanelUnattended
        assert.equal(page.status.reason, 'off')
        assert.deepEqual(page.pending, [])
      } finally {
        await close(p.server)
      }
    })
  })

  it('turns it on for a chosen time, off again, and gives the request that undoes each', async () => {
    await withFakeHome(async (h) => {
      const p = await panel(h)
      try {
        const before = Date.now()
        const on = (await p.post('/api/unattended/on', { for: '4h' }))
          .body as unknown as PanelUnattendedChange
        assert.equal(on.changed, true)
        assert.equal(on.status.on, true)
        assert.equal(on.status.reason, 'manual')
        const until = Date.parse(on.status.until!)
        assert.ok(until >= before + 4 * 3600_000 - 1000 && until <= Date.now() + 4 * 3600_000 + 1000)
        assert.deepEqual(on.undo, { route: '/api/unattended/off', body: {} })
        assert.equal((await p.state()).unattended!.on, true)
        // A clock time is the next time it is that time, as the page shows it ("tomorrow 07:30" once it has passed).
        const clock = (await p.post('/api/unattended/on', { until: '07:30' }))
          .body as unknown as PanelUnattendedChange
        const at = new Date(Date.parse(clock.status.until!))
        assert.equal(`${at.getHours()}:${at.getMinutes()}`, '7:30')
        assert.ok(at.getTime() > Date.now() && at.getTime() - Date.now() <= 24 * 3600_000)
        const off = (await p.post('/api/unattended/off')).body as unknown as PanelUnattendedChange
        assert.equal(off.status.on, false)
        assert.equal(off.undo?.route, '/api/unattended/on')
        assert.match(String(off.undo?.body.until), /^\d{4}-\d{2}-\d{2}T/)
        // What the CLI refuses, the page is refused too, with the CLI's reason.
        const noSlot = await p.post('/api/unattended/on', { slotEnd: true })
        assert.equal(noSlot.status, 400)
        assert.equal(noSlot.body.code, 'bad-time')
        assert.equal((await p.post('/api/unattended/on', { for: '100h' })).status, 400)
        assert.equal((await p.state()).unattended!.on, false)
      } finally {
        await close(p.server)
      }
    })
  })

  it('writes the whole Schedule, refuses a bad Slot without writing, and returns what was there', async () => {
    await withFakeHome(async (h) => {
      const p = await panel(h)
      try {
        const slot = {
          name: 'Weeknights',
          days: ['mon', 'tue', 'wed', 'thu', 'fri'],
          start: '23:00',
          end: '08:00',
        }
        const r = await p.post('/api/unattended/schedule', { schedule: [slot] })
        assert.equal(r.status, 200)
        assert.equal(r.body.changed, true)
        assert.deepEqual(r.body.previous, [])
        assert.deepEqual((await config(h)).unattended.schedule, [slot])
        assert.deepEqual((await p.state()).unattended!.schedule, [slot])
        assert.equal((await p.post('/api/unattended/schedule', { schedule: [slot] })).body.changed, false)
        const bad = await p.post('/api/unattended/schedule', {
          schedule: [slot, { days: [], start: '23:00', end: '08:00' }],
        })
        assert.equal(bad.status, 400)
        assert.match(String(bad.body.error), /Slot 2 is not one/)
        assert.equal(
          (await p.post('/api/unattended/schedule', { schedule: [{ ...slot, start: '25:00' }] })).status,
          400,
        )
        assert.equal((await p.post('/api/unattended/schedule', { schedule: 'weeknights' })).status, 400)
        assert.deepEqual((await config(h)).unattended.schedule, [slot])
        // The page's undo writes `previous` back.
        const undo = await p.post('/api/unattended/schedule', { schedule: [] })
        assert.deepEqual(undo.body.previous, [slot])
        assert.deepEqual((await config(h)).unattended.schedule, [])
      } finally {
        await close(p.server)
      }
    })
  })

  it('sets how long a question waits (Answer Wait), refuses another value, and returns what was there', async () => {
    await withFakeHome(async (h) => {
      const p = await panel(h)
      try {
        assert.equal((await p.state()).unattended!.answerWait, 10)
        const r = await p.post('/api/unattended/wait', { minutes: 30 })
        assert.equal(r.status, 200)
        assert.deepEqual([r.body.changed, r.body.before], [true, 10])
        assert.equal((r.body.status as { answerWait: number }).answerWait, 30)
        assert.equal((await config(h)).unattended.answerWait, 30)
        const never = await p.post('/api/unattended/wait', { minutes: null })
        assert.deepEqual([never.body.changed, never.body.before], [true, 30])
        assert.equal((await config(h)).unattended.answerWait, false)
        assert.equal((await p.state()).unattended!.answerWait, null)
        for (const minutes of [0, 121, 2.5, '10', undefined]) {
          const bad = await p.post('/api/unattended/wait', { minutes })
          assert.equal(bad.status, 400, String(minutes))
        }
        assert.equal((await config(h)).unattended.answerWait, false)
        // The page's undo sends `before` back.
        assert.equal((await p.post('/api/unattended/wait', { minutes: 30 })).body.before, null)
      } finally {
        await close(p.server)
      }
    })
  })

  it('keeps the latest wait shown while earlier clicks are still being written, and sends a click back to it', async () => {
    // The page's own uaWaitNow and uaSetWait, run with a status that answers each request only when the test says so.
    const src = /\n( {2}function uaWaitNow\(st\) \{[\s\S]*?)\n {2}function uaWaitBlock\(/.exec(
      PAGE_SCRIPT,
    )![1]!
    const sent: { minutes: number | null; answer: (answerWait: number | null) => void }[] = []
    const ctx: Record<string, unknown> = {
      status: { configured: true, answerWait: 10 },
      api: (_path: string, body: { minutes: number | null }) =>
        new Promise((resolve) => {
          const before = (ctx.status as { answerWait: number | null }).answerWait
          sent.push({
            minutes: body.minutes,
            answer: (answerWait) =>
              resolve({ changed: true, before, status: { configured: true, answerWait } }),
          })
        }),
      toast: () => {},
      t: (k: string) => k,
      renderUaPage: () => {},
      uaRedraw: () => {},
    }
    runInNewContext(
      `const ua = { wait: undefined, waitSaves: 0 }
      let uaSaving = Promise.resolve()
      function uaStatusNow() { return status }
      function uaKeepStatus(st) { status = st }
      ${src}
      this.shown = () => uaWaitNow(status)
      this.set = (m) => uaSetWait(m)
      this.idle = () => uaSaving`,
      ctx,
    )
    const shown = ctx.shown as () => number | null
    const set = ctx.set as (m: number | null) => Promise<void>
    const tick = () => new Promise((r) => setImmediate(r))
    await set(30)
    await set(null)
    assert.equal(shown(), null)
    await tick()
    sent[0]!.answer(30)
    await tick()
    // The first answer is back; the second click is still on its way and stays shown.
    assert.equal(shown(), null)
    await set(30)
    sent[1]!.answer(null)
    await tick()
    await tick()
    sent[2]!.answer(30)
    await (ctx.idle as () => Promise<void>)()
    assert.deepEqual(
      sent.map((x) => x.minutes),
      [30, null, 30],
    )
    assert.equal(shown(), 30)
  })

  it('lists Pending Decisions with the way back to their Session, marks them done and opens them again', async () => {
    await withFakeHome(async (h) => {
      const p = await panel(h)
      try {
        const state = join(h.env.XDG_STATE_HOME ?? h.path('.local/state'), 'sideby')
        const cwd = join(p.home, "code/it's")
        const a = await addPendingDecision(state, {
          kind: 'question',
          family: 'demo',
          account: 'demo:main',
          sessionId: LIVE,
          cwd,
          text: 'Which database?',
        })
        const b = await addPendingDecision(state, {
          kind: 'deferred',
          family: 'demo',
          account: 'demo:main',
          sessionId: ENDED,
          cwd,
          text: 'Publish it.',
        })
        const c = await addPendingDecision(state, {
          kind: 'deferred',
          family: 'demo',
          account: 'demo:main',
          sessionId: 'x; rm -rf ~',
          text: 'Odd id.',
        })
        const d = await addPendingDecision(state, {
          kind: 'deferred',
          family: 'unknown',
          text: 'From a terminal.',
        })
        const page = (await p.post('/api/unattended')).body as unknown as PanelUnattended
        const by = (id: string) => page.pending.find((x) => x.id === id)!
        assert.equal(page.pending.length, 4)
        assert.equal(page.status.pending, 4)
        assert.deepEqual([...page.status.pendingIds].sort(), page.pending.map((x) => x.id).sort())
        // Running: where it runs; no command needed.
        assert.deepEqual(by(a.id).live, { label: 'dm · night run · 7a1c0d2e', accountLabel: 'dm' })
        assert.equal(by(a.id).cwd, "~/code/it's")
        // Ended: the command that resumes it, from its folder, quoted for the shell.
        assert.equal(by(b.id).live, undefined)
        assert.equal(
          by(b.id).resume,
          `cd '${cwd.replace("'", "'\\''")}' && sideby run demo:main -- ${by(b.id).resume!.split(' -- ')[1]}`,
        )
        assert.ok(by(b.id).resume!.endsWith(ENDED))
        // An id that is not plain text gets no command; one without an Account has nothing to resume.
        assert.equal(by(c.id).resume, undefined)
        assert.equal(by(d.id).resume, undefined)
        assert.equal(by(d.id).accountLabel, undefined)

        assert.deepEqual((await p.post('/api/unattended/pending', { id: b.id })).body, { ids: [b.id] })
        const after = (await p.post('/api/unattended')).body as unknown as PanelUnattended
        assert.deepEqual(after.pending.map((x) => x.id).sort(), [a.id, c.id, d.id].sort())
        assert.equal((await p.state()).unattended!.pending, 3)
        assert.deepEqual([...(await p.state()).unattended!.pendingIds].sort(), [a.id, c.id, d.id].sort())
        // The toast's undo opens it again.
        assert.deepEqual((await p.post('/api/unattended/pending', { id: b.id, done: false })).body, {
          ids: [b.id],
        })
        assert.equal(((await p.post('/api/unattended')).body as unknown as PanelUnattended).pending.length, 4)
        const all = await p.post('/api/unattended/pending', { all: true })
        assert.equal((all.body.ids as string[]).length, 4)
        assert.equal(((await p.post('/api/unattended')).body as unknown as PanelUnattended).pending.length, 0)
        assert.equal((await p.post('/api/unattended/pending', {})).status, 400)
        const missing = await p.post('/api/unattended/pending', { id: 'nope' })
        assert.equal(missing.status, 400)
        assert.equal(missing.body.code, 'no-pending')
      } finally {
        await close(p.server)
      }
    })
  })

  it('gives each one its Project and state, marks a list done and back in one request, and lists the done ones (ADR-0078)', async () => {
    await withFakeHome(async (h) => {
      const p = await panel(h)
      try {
        const state = join(h.env.XDG_STATE_HOME ?? h.path('.local/state'), 'sideby')
        await h.mkdir('code/app/.git')
        const keep = (sessionId: string, text: string, cwd?: string) =>
          addPendingDecision(state, {
            kind: 'question',
            family: 'demo',
            account: 'demo:main',
            sessionId,
            ...(cwd ? { cwd: h.path(cwd) } : {}),
            text,
          })
        const a = await keep(LIVE, 'Which database?', 'code/app')
        const b = await keep(ENDED, 'Publish it?', 'code/app')
        const c = await keep(ENDED, 'Somewhere else?')
        const page = (await p.post('/api/unattended')).body as unknown as PanelUnattended
        const by = (id: string) => page.pending.find((x) => x.id === id)!
        assert.deepEqual(
          [by(a.id).project, by(a.id).projectName, by(a.id).state],
          ['~/code/app', 'app', 'open'],
        )
        // sideby reads no session records of this Family, and says so.
        assert.equal(by(a.id).replyCheck, 'unsupported')
        assert.deepEqual([by(c.id).project, by(c.id).projectName], ['', ''])
        assert.deepEqual(
          page.projects.map((x) => [x.project, x.open]),
          [
            ['~/code/app', 2],
            ['', 1],
          ],
        )
        assert.equal((await p.post('/api/unattended/pending', { ids: [] })).status, 400)
        assert.equal((await p.post('/api/unattended/pending', { ids: [1] })).status, 400)
        // WHY: a and b can share a millisecond, and then their order follows the random id suffix.
        const ids = async (body: object) =>
          ((await p.post('/api/unattended/pending', body)).body as { ids: string[] }).ids.sort()
        assert.deepEqual(await ids({ ids: [a.id, b.id] }), [a.id, b.id].sort())
        assert.equal((await p.state()).unattended!.pending, 1)
        // The done list holds them, so one marked by mistake can be reopened; Projects count only open ones.
        const marked = (await p.post('/api/unattended')).body as unknown as PanelUnattended
        assert.deepEqual(marked.done.map((x) => x.id).sort(), [a.id, b.id].sort())
        assert.ok(marked.done.every((x) => x.state === 'done' && x.projectName === 'app'))
        assert.deepEqual(
          marked.projects.map((x) => x.project),
          [''],
        )
        // A list marks only what is still open, and answers with those.
        assert.deepEqual((await p.post('/api/unattended/pending', { ids: [a.id] })).body, { ids: [] })
        // The toast's undo opens both again, in one request; again, nothing more opens.
        assert.deepEqual(await ids({ ids: [a.id, b.id], done: false }), [a.id, b.id].sort())
        assert.deepEqual(await ids({ ids: [a.id, b.id], done: false }), [])
        const back = (await p.post('/api/unattended')).body as unknown as PanelUnattended
        assert.deepEqual([back.pending.length, back.done.length], [3, 0])
      } finally {
        await close(p.server)
      }
    })
  })

  it('keeps the Panel checks, and a read-only Panel shows everything but writes nothing', async () => {
    await withFakeHome(async (h) => {
      const rw = await panel(h)
      try {
        const bare = { origin: rw.good.origin }
        assert.equal((await call(rw.port, 'POST', '/api/unattended/on', bare, {})).status, 403)
        assert.equal(
          (
            await call(
              rw.port,
              'POST',
              '/api/unattended/on',
              { ...rw.good, origin: 'http://evil.example' },
              {},
            )
          ).status,
          403,
        )
        assert.equal(
          (
            await call(
              rw.port,
              'POST',
              '/api/unattended/schedule',
              { ...rw.good, host: 'evil.example:80' },
              { schedule: [] },
            )
          ).status,
          403,
        )
        await rw.post('/api/unattended/schedule', {
          schedule: [{ days: ['sat'], start: '01:00', end: '02:00' }],
        })
        await addPendingDecision(join(h.env.XDG_STATE_HOME ?? h.path('.local/state'), 'sideby'), {
          kind: 'deferred',
          family: 'demo',
          text: 'Keep me.',
        })
      } finally {
        await close(rw.server)
      }
      const ro = await panel(h, true)
      try {
        const before = await snapshot(h.home)
        const page = await ro.post('/api/unattended')
        assert.equal(page.status, 200)
        assert.equal((page.body as unknown as PanelUnattended).pending.length, 1)
        assert.equal((await ro.state()).unattended!.schedule.length, 1)
        for (const [path, body] of [
          ['/api/unattended/on', { for: '4h' }],
          ['/api/unattended/off', {}],
          ['/api/unattended/pause', { for: '1h' }],
          ['/api/unattended/ask-while-here', { enabled: true }],
          ['/api/unattended/when-away', { enabled: true }],
          ['/api/unattended/schedule', { schedule: [] }],
          ['/api/unattended/wait', { minutes: 5 }],
          ['/api/unattended/pending', { all: true }],
          ['/api/unattended/setup', { family: 'agy', confirm: true }],
          ['/api/unattended/teardown', { family: 'agy' }],
        ] as const) {
          const r = await ro.post(path, body)
          assert.equal(r.status, 403, path)
          assert.equal(r.body.error, 'this panel is read-only')
        }
        assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
      } finally {
        await close(ro.server)
      }
    })
  })

  it('previews, applies and tears down agy hooks via /api/unattended/setup and /teardown (ADR-0089)', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'sideby')
      const rw = await panel(h, false, true)
      try {
        const preview = await rw.post('/api/unattended/setup', { family: 'agy' })
        assert.equal(preview.status, 200)
        assert.equal(preview.body.applied, false)
        assert.equal((preview.body.plan as { status: string }).status, 'ready')

        const applied = await rw.post('/api/unattended/setup', { family: 'agy', confirm: true })
        assert.equal(applied.status, 200)
        assert.equal(applied.body.applied, true)
        assert.equal((applied.body.status as { coverage: Record<string, string> }).coverage.agy, 'covered')

        const torn = await rw.post('/api/unattended/teardown', { family: 'agy' })
        assert.equal(torn.status, 200)
        assert.equal((torn.body.result as { ok: boolean }).ok, true)
        assert.equal((torn.body.status as { coverage: Record<string, string> }).coverage.agy, 'not-covered')
      } finally {
        await close(rw.server)
      }
    })
  })

  it('toggles askWhileHere, whenAway, and pauses/resumes via API routes (ADR-0094)', async () => {
    await withFakeHome(async (h) => {
      const rw = await panel(h)
      try {
        const askOn = await rw.post('/api/unattended/ask-while-here', { enabled: true })
        assert.equal(askOn.status, 200)
        assert.equal(askOn.body.changed, true)
        assert.equal((askOn.body.status as { askWhileHere: boolean }).askWhileHere, true)

        const awayOn = await rw.post('/api/unattended/when-away', { enabled: true })
        assert.equal(awayOn.status, 200)
        assert.equal((awayOn.body.status as { whenAway: { enabled: boolean } }).whenAway.enabled, true)

        const paused = await rw.post('/api/unattended/pause', { for: '90m' })
        assert.equal(paused.status, 200)
        assert.equal((paused.body.status as { reason: string }).reason, 'paused')
        const pausedUntil = (paused.body.status as { effective: { until?: string } }).effective.until
        assert.ok(pausedUntil)
        assert.deepEqual(paused.body.undo, { route: '/api/unattended/pause', body: { off: true } })

        const resumed = await rw.post('/api/unattended/pause', { off: true })
        assert.equal(resumed.status, 200)
        assert.equal((resumed.body.status as { reason: string }).reason, 'off')
        assert.deepEqual(resumed.body.undo, { route: '/api/unattended/pause', body: { until: pausedUntil } })
        const undoRes = resumed.body.undo as { route: string; body: Record<string, unknown> }
        const restored = await rw.post(undoRes.route, undoRes.body)
        assert.equal(restored.status, 200)
        assert.equal((restored.body.status as { effective: { until?: string } }).effective.until, pausedUntil)
      } finally {
        await close(rw.server)
      }
    })
  })
})
