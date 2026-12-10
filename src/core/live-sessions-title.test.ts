import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import type { OrcaDeps } from '../panel/orca.ts'
import type { Account } from '../types.ts'
import { fileSignature } from './file-memo.ts'
import type { LiveSessionDeps } from './live-sessions-procs.ts'
import {
  CODEX_REVERIFY_MS,
  claudeTitleDirect,
  codexTitleDirect,
  sessionTitleOf,
  watchSessionTitle,
} from './live-sessions-title.ts'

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

async function waitUntil(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 50 && !ready(); i++) await new Promise((r) => setTimeout(r, 10))
}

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
    await waitUntil(() => written.length > 0)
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
      const codexDir = h.path('.codex-002')
      const dayNow = new Date(2026, 9, 20, 12, 0, 0)
      await h.write('.codex-002/sessions/2026/10/20/rollout-a.jsonl', '{}\n')
      await h.write(
        '.codex-002/session_index.jsonl',
        `${JSON.stringify({ id: ID, thread_name: 'first codex title' })}\n`,
      )
      const dayDir = h.path('.codex-002/sessions/2026/10/20')
      const { stat } = await import('node:fs/promises')
      const daySt = await stat(dayDir)
      const idxSt = await stat(h.path('.codex-002/session_index.jsonl'))
      const initCache = {
        pid: 902,
        sessionId: ID,
        fallbackTitle: 'repo',
        dayDir,
        dayDirSig: `${daySt.ino}:${daySt.mtimeMs}:${daySt.ctimeMs}`,
        indexSig: fileSignature(idxSt),
        verifiedAt: dayNow.getTime(),
        title: '[cx002 · first codex title · 61230c3d]',
      }
      const cHit = await codexTitleDirect(codexDir, 'cx002', undefined, initCache, dayNow)
      assert.equal(cHit?.cache, initCache)
      assert.equal(
        await codexTitleDirect(
          codexDir,
          'cx002',
          undefined,
          initCache,
          new Date(dayNow.getTime() + CODEX_REVERIFY_MS),
        ),
        undefined,
      )
      await h.write(
        '.codex-002/session_index.jsonl',
        `${JSON.stringify({ id: ID, thread_name: 'first codex title' })}\n${JSON.stringify({ id: ID, thread_name: 'renamed codex' })}\n`,
      )
      const cUpdated = await codexTitleDirect(codexDir, 'cx002', undefined, initCache, dayNow)
      assert.equal(cUpdated?.title, '[cx002 · renamed codex · 61230c3d]')
      await h.write(
        '.codex-002/session_index.jsonl',
        `${JSON.stringify({ id: ID, thread_name: 'renamed codex' })}\n${JSON.stringify({ id: '99999999-2222-4222-8222-222222222222', thread_name: 'resumed other' })}\n`,
      )
      assert.equal(await codexTitleDirect(codexDir, 'cx002', undefined, cUpdated!.cache, dayNow), undefined)
      await h.write('.codex-002/sessions/2026/10/20/rollout-b.jsonl', '{}\n')
      assert.equal(await codexTitleDirect(codexDir, 'cx002', undefined, cUpdated!.cache, dayNow), undefined)

      // ADR-0121: transcript custom-title counts as user-named (beating worktreeName), a later rename updates the cache,
      // and handoffTitle heals generic handoff titles while keeping user renames intact.
      await session(h, { name: 'repo-3f', nameSource: 'derived' })
      await h.write(
        '.claude-002/projects/-w-repo/61230c3d-1111-4111-8111-111111111111.jsonl',
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'Sideby 任务交接续做' })}\n`,
      )
      const healed = await claudeTitleDirect(
        account(h).dir,
        'cc002',
        901,
        undefined,
        undefined,
        undefined,
        'Real task title',
      )
      assert.equal(healed?.title, '[cc002 · Real task title · 61230c3d]')
      await h.write(
        '.claude-002/projects/-w-repo/61230c3d-1111-4111-8111-111111111111.jsonl',
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'Sideby 任务交接续做' })}\n${JSON.stringify({ type: 'custom-title', customTitle: 'Custom via transcript' })}\n`,
      )
      const custom1 = await claudeTitleDirect(
        account(h).dir,
        'cc002',
        901,
        'lane-x-fake-task',
        healed?.cache,
        undefined,
        'Real task title',
      )
      assert.equal(custom1?.title, '[cc002 · Custom via transcript · 61230c3d]')
      await h.write(
        '.claude-002/projects/-w-repo/61230c3d-1111-4111-8111-111111111111.jsonl',
        `${JSON.stringify({ type: 'custom-title', customTitle: 'Renamed again' })}\n`,
      )
      const custom2 = await claudeTitleDirect(
        account(h).dir,
        'cc002',
        901,
        'lane-x-fake-task',
        custom1?.cache,
        undefined,
        'Real task title',
      )
      assert.equal(custom2?.title, '[cc002 · Renamed again · 61230c3d]')

      // ADR-0121: `nameSource: "auto"` is a Host auto-title, so worktreeName and handoffTitle still take precedence.
      await session(h, { name: 'Sideby handoff continuation', nameSource: 'auto' })
      await h.write(
        '.claude-002/projects/-w-repo/61230c3d-1111-4111-8111-111111111111.jsonl',
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'Sideby handoff continuation' })}\n`,
      )
      const autoWorktree = await claudeTitleDirect(
        account(h).dir,
        'cc002',
        901,
        'lane-x-fake-task',
        undefined,
        undefined,
        'Real task title',
      )
      assert.equal(autoWorktree?.title, '[cc002 · lane-x-fake-task · 61230c3d]')
      const autoChain = await claudeTitleDirect(
        account(h).dir,
        'cc002',
        901,
        undefined,
        undefined,
        undefined,
        'Real task title',
      )
      assert.equal(autoChain?.title, '[cc002 · Real task title · 61230c3d]')

      await session(h, { name: 'repo-3f', nameSource: 'derived' })
      await h.write(
        '.claude-002/projects/-w-repo/61230c3d-1111-4111-8111-111111111111.jsonl',
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'Sideby handoff' })}\n`,
      )
      const seen: string[] = []
      const stopWatch = watchSessionTitle({
        account: account(h),
        accountLabel: 'cc002',
        pid: 901,
        deps,
        handoffTitle: 'Handed over task',
        write: (t) => seen.push(t),
        firstMs: 1,
        everyMs: 15,
      })
      try {
        await waitUntil(() => seen.length >= 1)
        assert.equal(seen[0], '[cc002 · Handed over task · 61230c3d]')
        await session(h, {
          sessionId: '99999999-2222-4222-8222-222222222222',
          name: 'fresh task',
          nameSource: 'derived',
        })
        await waitUntil(() => seen.length >= 2)
        assert.equal(seen[1], '[cc002 · fresh task · 99999999]')
      } finally {
        stopWatch()
      }
    })
  })
})
