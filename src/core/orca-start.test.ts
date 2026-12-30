import assert from 'node:assert/strict'
import { it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import type { HandoffEntry, HandoffPlan } from './handoff.ts'
import { startChoices, startFamily, startInOrca } from './orca-start.ts'
import { readPickRecords } from './pick-records.ts'

const entry = (ref: string, o: Partial<HandoffEntry> = {}): HandoffEntry => ({
  ref,
  kind: 'subscription',
  state: 'ready',
  pressure: 20,
  limitUse: 21,
  window: { label: '7d', usedPercent: 20, limit: 95 },
  windows: [
    { label: '5h', usedPercent: 5, resetsAt: '2026-12-28T10:00:00.000Z' },
    { label: '7d', usedPercent: 20, resetsAt: '2026-12-30T10:00:00.000Z' },
  ],
  liveSessions: 0,
  ...o,
})
const fold = (plan: Partial<HandoffPlan>, same: Record<string, string[]> = {}) =>
  startFamily(
    { family: 'codex', pick: null, hasQuota: true, accounts: [], ...plan },
    {
      title: 'Codex',
      opens: 'terminal',
      mainRef: 'codex:main',
      labels: new Map([['codex:work', 'cx002']]),
      sameLogin: new Map(Object.entries(same)),
      live: new Map([
        ['codex:main', 1],
        ['codex:work', 1],
      ]),
    },
  )

it('says the oldest number shown, and gives no number or praise to an account whose windows all reset since it was read (ADR-0164)', () => {
  const gone = entry('codex:gone', { observedAt: '2026-10-01T00:00:00.000Z', pressure: 0, windows: [] })
  const f = fold({
    accounts: [
      entry('codex:main', { observedAt: '2026-12-28T09:59:00.000Z' }),
      entry('codex:work', { observedAt: '2026-12-28T09:20:00.000Z' }),
      gone,
    ],
  })
  assert.equal(f.observedAt, '2026-12-28T09:20:00.000Z')
  assert.deepEqual([f.accounts[2]!.state, f.accounts[2]!.leftPercent], ['unknown', undefined])
  assert.equal(fold({ pick: gone.ref, reason: 'room', accounts: [gone] }).auto?.why, 'no-quota-data')
})

it('opens only in the workspace asked for, never after a cancel, and takes its Pick Record back when nothing opened (ADR-0153)', async () => {
  await withFakeHome(async (h) => {
    await h.write('.gemini/antigravity-cli/settings.json', '{}')
    await h.write('.gemini/antigravity-cli-work/settings.json', '{}')
    await h.write('.gemini/antigravity-cli-work/antigravity-oauth-token', 'tok', 0o600)
    await h.write('.config/sideby/config.json', JSON.stringify({ orca: { surface: 'terminal' } }))
    await h.write('Apps/Orca.app/Contents/Info.plist', '')
    await h.write('code/app/a.txt', '')
    const cwd = h.path('code/app')
    const worktrees = [{ id: 'other', path: '/work/other', lastActivityAt: 9 }]
    const opened: string[] = []
    let scans = 0
    const options: Parameters<typeof createRuntime>[0] = {
      env: h.env,
      picks: {
        liveSessions: async () => {
          scans++
          return new Map<string, number>()
        },
      },
      desktop: {
        platform: 'darwin',
        appDirs: [h.path('Apps')],
        exec: async (_file: string, args: readonly string[]) => {
          if (args[0] === 'worktree')
            return { code: 0, stdout: JSON.stringify({ ok: true, result: { worktrees } }), stderr: '' }
          if (args[0] !== 'terminal') return { code: 0, stdout: '', stderr: '' }
          const at = args[args.indexOf('--worktree') + 1]!
          opened.push(at)
          return at.startsWith('path:')
            ? { code: 1, stdout: '{"ok":false,"error":{"code":"selector_not_found"}}', stderr: '' }
            : { code: 0, stdout: '{"ok":true}', stderr: '' }
        },
      },
    }
    const rt = await createRuntime(options)
    const picks = () => readPickRecords(rt.paths.stateDir, new Date())

    await startChoices(rt)
    assert.equal(scans, 1, 'every row and ranking of one menu counts the running sessions once')

    const lost = await startInOrca(rt, { target: 'agy', cwd })
    assert.equal(lost.ok, false)
    assert.match(lost.ok ? '' : lost.detail, /no workspace open for this folder/)
    assert.deepEqual(opened, [`path:${cwd}`], 'not in the workspace used last')
    assert.deepEqual(await picks(), [])

    worktrees.push({ id: 'app', path: cwd, lastActivityAt: 1 })
    const cancelled = await startInOrca(rt, { target: 'agy', cwd, signal: AbortSignal.abort() })
    assert.equal(cancelled.ok, false)
    assert.equal(opened.length, 1)
    assert.deepEqual(await picks(), [])

    const done = await startInOrca(rt, { target: 'agy', cwd })
    assert.ok(done.ok, JSON.stringify(done))
    assert.equal(opened.at(-1), 'id:app')
    assert.deepEqual(
      (await picks()).map((r) => r.ref),
      [done.account],
    )

    const at = new Date().toISOString()
    const window = {
      name: 'Gemini Models',
      label: 'Gemini Models',
      windowMinutes: 300,
      usedPercent: 100,
      resetsAt: new Date(Date.now() + 3_600_000).toISOString(),
    }
    await h.write(
      '.local/state/sideby/quota/agy/work.fetched.json',
      JSON.stringify({
        version: 1,
        attemptedAt: at,
        quota: { status: 'ok', observedAt: at, source: 'cli', windows: [window] },
      }),
    )
    const spent = await startInOrca(await createRuntime(options), { target: 'agy:work', cwd })
    assert.equal(spent.ok, false, 'a named account that is used up does not start')
    assert.match(spent.ok ? '' : spent.detail, /used up its quota; start another account/)
    assert.match(spent.ok ? '' : (spent.command ?? ''), /--here --repo \S/, 'the retry opens in this folder')
    assert.equal(opened.length, 2)
  })
})

it('starts nothing when every account is used up, and names the first to come back (ADR-0153)', () => {
  const full = { state: 'full', pressure: 100, limitUse: 105 } as const
  const f = fold({
    earliestReset: { ref: 'codex:work', at: '2026-12-28T12:00:00.000Z' },
    accounts: [entry('codex:work', full), entry('codex:main', { ...full, pressure: 96 })],
  })
  assert.equal(f.auto, null)
  assert.deepEqual(f.back, { ref: 'codex:work', at: '2026-12-28T12:00:00.000Z', label: 'cx002' })
  assert.deepEqual(
    f.accounts.map((a) => [a.state, a.leftPercent]),
    [
      ['full', 0],
      ['low', 4],
    ],
  )
})
