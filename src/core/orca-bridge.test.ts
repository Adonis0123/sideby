// WHY: ADR-0129 unit tests for the warm Orca NDJSON stdio bridge (in-process streams, zero subprocesses).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Runtime } from '../runtime.ts'
import { createOrcaBridgeHandler, resolvePanelUrlOverride } from './orca-bridge.ts'

test('resolvePanelUrlOverride accepts localhost panel URLs and rejects external hosts', () => {
  assert.equal(
    resolvePanelUrlOverride({ SIDEBY_PANEL_URL: 'http://127.0.0.1:17420/#live' }),
    'http://127.0.0.1:17420/',
  )
  assert.equal(
    resolvePanelUrlOverride({ SIDEBY_PANEL_URL: 'http://sideby.localhost:17420/' }),
    'http://sideby.localhost:17420/',
  )
  assert.equal(resolvePanelUrlOverride({ SIDEBY_PANEL_URL: 'https://evil.example.com/' }), null)
  assert.equal(resolvePanelUrlOverride({}), null)
})

test('orca-bridge strips orcaSessionId on orca.launchChat and enforces cooldown on orca.refreshQuota', async () => {
  let nowMs = 1_700_000_000_000
  let refreshCalls = 0
  const addedCalls: unknown[] = []
  const fakeChat = {
    bindings: [],
    target: { mode: 'auto' as const, value: 'auto', resolvedAccount: 'agy:002', resolvedLabel: 'agy002' },
    options: [
      { value: 'auto', label: 'Auto → agy002', remainingPercent: 93, state: 'ok' as const },
      {
        value: 'agy:002',
        label: 'agy002',
        ref: 'agy:002',
        remainingPercent: 93,
        resetsAt: '2026-12-22T00:00:00.000Z',
        quotaObservedAt: '2026-12-21T11:00:00.000Z',
        state: 'ok' as const,
        autoPicked: true,
      },
    ],
    autoTag: true,
    shimActive: true,
    orcaManagedConflict: false,
    chatAgySignedOut: false,
    agyAccountCount: 1,
    quotaUpdatedAt: '2026-12-21T11:00:00.000Z',
  }
  let whileListing = () => {}
  const fakeRt = {
    paths: { home: '/tmp/fake', stateDir: '/tmp/fake-state' },
    env: {},
    config: {},
    families: new Map(),
    accounts: async () => {
      whileListing()
      return [
        {
          ref: 'agy:002',
          family: 'agy',
          name: '002',
          dir: '/tmp/fake/.a',
          isMain: false,
          kind: 'subscription',
        },
      ]
    },
    refreshQuota: async () => {
      refreshCalls += 1
    },
    orcaResolveChats: async () => fakeChat,
    skillAdd: async (o: unknown) => {
      addedCalls.push(o)
      return { text: '/review ' }
    },
  } as unknown as Runtime

  const bridge = createOrcaBridgeHandler({
    getRuntime: async () => fakeRt,
    now: () => nowMs,
    quotaRefreshCooldownMs: 30_000,
    launchBlankChat: async () => ({
      ok: true,
      account: 'agy:002',
      accountLabel: 'agy002',
      defaultMode: 'auto',
      defaultLabel: 'agy002',
      worktree: 'path:/work/demo',
      worktreeName: 'demo',
      workspaceLabel: 'demo',
      worktreeFallback: false,
      orcaSessionId: 'secret-orca-id',
    }),
  })

  const launched = (await bridge.handle('orca.launchChat', {
    account: 'agy:002',
    cwd: '~/demo',
  })) as Record<string, unknown>
  assert.equal(launched.ok, true)
  assert.equal(launched.account, 'agy:002')
  await assert.rejects(bridge.handle('orca.launchChat', {}, AbortSignal.abort()), /cancelled/)
  assert.equal(launched.worktreeName, 'demo')
  assert.equal(launched.workspaceLabel, 'demo')
  assert.equal('orcaSessionId' in launched, false)

  const ref1 = (await bridge.handle('orca.refreshQuota')) as Record<string, unknown>
  const ref2 = (await bridge.handle('orca.refreshQuota')) as Record<string, unknown>
  assert.equal(refreshCalls, 1)
  assert.equal(ref1.ok, true)
  assert.equal(ref1.cooledDown, false)
  assert.equal(ref2.ok, true)
  assert.equal(ref2.cooledDown, true)
  assert.equal(ref2.retryAfterMs, 30_000)

  nowMs += 35_000
  const ref3 = (await bridge.handle('orca.refreshQuota')) as Record<string, unknown>
  assert.equal(refreshCalls, 2)
  assert.equal(ref3.cooledDown, false)

  const at = { name: 'review', terminal: 'term_a', family: 'claude', screen: { tail: [] } }
  assert.deepEqual(await bridge.handle('skills.add', { ...at, text: 'rm -rf x' }), { text: '/review ' })
  assert.deepEqual(addedCalls, [at], 'never a text')
  await assert.rejects(() => bridge.handle('skills.add', { name: 'review' }), /required/)

  nowMs += 35_000
  whileListing = () => bridge.close()
  const closed = (await bridge.handle('orca.refreshQuota')) as Record<string, unknown>
  assert.equal(refreshCalls, 2, 'closed while the accounts were listed: no Host is asked')
  assert.equal(closed.cooledDown, true)
  bridge.close()
})
