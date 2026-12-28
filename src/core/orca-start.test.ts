import assert from 'node:assert/strict'
import { it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import type { HandoffEntry, HandoffPlan } from './handoff.ts'
import { startFamily, startInOrca } from './orca-start.ts'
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

it('shows one row per login, headed by the account Auto starts, and says why it starts it (ADR-0153)', () => {
  const soon = { label: '7d', usedPercent: 20, resetsAt: '2026-12-28T12:00:00.000Z' }
  const f = fold(
    {
      pick: 'codex:work',
      reason: 'expiring',
      accounts: [
        entry('codex:main'),
        entry('codex:work', { expiring: soon, liveSessions: 3 }),
        entry('codex:old', { state: 'logged-out', pressure: null, limitUse: null, windows: undefined }),
        entry('codex:key', { kind: 'api', state: 'api', pressure: null, limitUse: null, windows: undefined }),
      ],
    },
    { 'codex:main': ['codex:work', 'codex:old'], 'codex:work': ['codex:main', 'codex:old'] },
  )
  assert.deepEqual(f.auto, {
    ref: 'codex:work',
    label: 'cx002',
    why: 'expiring',
    resetsAt: '2026-12-28T12:00:00.000Z',
  })
  assert.deepEqual(
    f.accounts.map((a) => [a.ref, a.state, a.leftPercent, a.sharedWith]),
    [
      ['codex:work', 'ok', 80, ['codex:main', 'codex:old']],
      ['codex:key', 'api', undefined, undefined],
    ],
  )
  assert.equal(f.accounts[0]!.resetsAt, '2026-12-30T10:00:00.000Z', 'the reset of its fullest window')
  assert.equal(f.accounts[0]!.running, 2, 'the sessions of its login, without picks still on their way')
})

it('is back only once the last used-up window has reset (ADR-0153)', () => {
  const windows = [
    { label: '5h', usedPercent: 100, resetsAt: '2026-12-28T10:00:00.000Z' },
    { label: '7d', usedPercent: 100, resetsAt: '2026-12-30T10:00:00.000Z' },
  ]
  const f = fold({
    accounts: [
      entry('codex:main', {
        state: 'full',
        pressure: 100,
        limitUse: 105,
        windows,
        resetsAt: windows[1]!.resetsAt,
      }),
    ],
  })
  assert.equal(f.accounts[0]!.resetsAt, '2026-12-30T10:00:00.000Z')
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
    const rt = await createRuntime({
      env: h.env,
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
    })
    const picks = () => readPickRecords(rt.paths.stateDir, new Date())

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
