import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import type { OrcaDeps } from '../panel/orca.ts'
import type { Account } from '../types.ts'
import type { LiveSessionDeps } from './live-sessions-procs.ts'
import { claudeTitleDirect, sessionTitleOf, watchSessionTitle } from './live-sessions-title.ts'

const PROC_START = 'Tue Oct 20 02:14:43 2026'
const ID = '61230c3d-1111-4111-8111-111111111111'
const deps: LiveSessionDeps = {
  processes: async () => [
    { pid: 901, ppid: 1, startMs: Date.UTC(2026, 9, 20, 2, 14, 43), command: 'claude' },
  ],
  envVar: async () => undefined,
  openFiles: async () => [],
}
const account = (h: FakeHome): Account => ({
  family: 'claude',
  name: '002',
  ref: 'claude:002',
  dir: h.path('.claude-002'),
  isMain: false,
  kind: 'subscription',
})
const session = (h: FakeHome, rec: Record<string, unknown>) =>
  h.write(
    '.claude-002/sessions/901.json',
    JSON.stringify({ pid: 901, procStart: PROC_START, sessionId: ID, cwd: '/w/repo', ...rec }),
  )
const created: OrcaDeps['run'] = async () => ({
  exitCode: 0,
  stdout: JSON.stringify({
    ok: true,
    result: {
      worktree: {
        isMainWorktree: false,
        displayName: 'lane-x-fake-task',
        cliProvenance: { kind: 'created-by-cli' },
      },
    },
  }),
})

async function firstTitle(h: FakeHome, orca?: Pick<OrcaDeps, 'run'>): Promise<string | undefined> {
  const written: string[] = []
  const stop = watchSessionTitle({
    account: account(h),
    accountLabel: 'cc002',
    pid: 901,
    deps,
    env: { ...process.env, ORCA_TERMINAL_HANDLE: 'term_0a1b2c3d-1111-4111-8111-111111111111' },
    write: (t) => written.push(t),
    ...(orca ? { orca } : {}),
    orcaMs: 20,
    firstMs: 1,
    everyMs: 1000,
  })
  try {
    for (let i = 0; i < 50 && !written.length; i++) await new Promise((r) => setTimeout(r, 10))
  } finally {
    stop()
  }
  return written[0]
}

describe('tab title in an Orca task worktree (ADR-0105)', () => {
  it("puts the worktree's name in place of the Host's own title, unless Orca is silent", async () => {
    await withFakeHome(async (h) => {
      await session(h, { name: 'repo-3f', nameSource: 'derived' })
      assert.equal(await firstTitle(h, { run: created }), '[cc002 · lane-x-fake-task · 61230c3d]')
      assert.equal(await firstTitle(h), '[cc002 · repo-3f · 61230c3d]')
      assert.equal(await firstTitle(h, { run: () => new Promise(() => {}) }), '[cc002 · repo-3f · 61230c3d]')
    })
  })

  it('keeps a name the user gave the session', async () => {
    await withFakeHome(async (h) => {
      await session(h, { name: 'knip cleanup' })
      const o = {
        account: account(h),
        accountLabel: 'cc002',
        pid: 901,
        deps,
        worktreeName: 'lane-x-fake-task',
      }
      assert.equal(await sessionTitleOf(o), '[cc002 · knip cleanup · 61230c3d]')
      assert.equal(await firstTitle(h, { run: created }), '[cc002 · knip cleanup · 61230c3d]')
      const direct1 = await claudeTitleDirect(account(h).dir, 'cc002', 901, 'lane-x-fake-task')
      assert.equal(direct1?.title, '[cc002 · knip cleanup · 61230c3d]')
      const directHit = await claudeTitleDirect(
        account(h).dir,
        'cc002',
        901,
        'lane-x-fake-task',
        direct1?.cache,
      )
      assert.equal(directHit?.cache, direct1?.cache)
      assert.equal(
        await claudeTitleDirect(
          account(h).dir,
          'cc002',
          901,
          'lane-x-fake-task',
          undefined,
          Date.UTC(2026, 10, 1),
        ),
        undefined,
      )
      await session(h, { name: 'renamed task' })
      const direct2 = await claudeTitleDirect(
        account(h).dir,
        'cc002',
        901,
        'lane-x-fake-task',
        direct1?.cache,
      )
      assert.equal(direct2?.title, '[cc002 · renamed task · 61230c3d]')
    })
  })
})
