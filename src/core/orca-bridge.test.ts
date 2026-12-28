// WHY: ADR-0129 unit tests for the warm Orca NDJSON stdio bridge (in-process streams, zero subprocesses).
import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { seedSkills } from '../families/shared/skill-test-helpers.ts'
import { createRuntime, type Runtime } from '../runtime.ts'
import type { HistoryShow } from './history.ts'
import {
  createOrcaBridgeHandler,
  ORCA_BRIDGE_PROTOCOL,
  resolvePanelUrlOverride,
  runOrcaBridge,
  trimShowForFrame,
} from './orca-bridge.ts'
import type { SkillList } from './skill-list.ts'

test('trimShowForFrame keeps newest messages within budget and adjusts before cursor', () => {
  const show: HistoryShow = {
    session: {
      account: 'claude:work',
      accountLabel: 'claude:work',
      family: 'claude',
      sessionId: 'sess-1',
      title: 'Long chat',
      cwd: '/work/demo',
      project: '/work/demo',
      projectName: 'demo',
      updatedAt: '2026-12-21T00:00:00.000Z',
      messages: 5,
      transcript: '/work/demo/t.jsonl',
      resumeCommand: 'sideby run claude:work',
      continueCommand: 'cd /work/demo && sideby run claude:work',
    } as HistoryShow['session'],
    messages: [
      { n: 10, role: 'user', text: 'a'.repeat(5000) },
      { n: 11, role: 'assistant', text: 'b'.repeat(5000) },
      { n: 12, role: 'user', text: 'c'.repeat(5000) },
      { n: 13, role: 'assistant', text: 'd'.repeat(2000) },
    ],
    before: 10,
  }
  const trimmed = trimShowForFrame(show, 12_000)
  assert.ok(trimmed.messages.length < show.messages.length)
  assert.equal(trimmed.messages.at(-1)?.n, 13)
  assert.equal(trimmed.before, trimmed.messages[0]?.n)
})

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

test('runOrcaBridge serves NDJSON ping, errors cleanly on bad lines, and exits on stdin EOF', async () => {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const lines: Record<string, unknown>[] = []
  let buf = ''
  stdout.on('data', (chunk) => {
    buf += String(chunk)
    let nl = buf.indexOf('\n')
    while (nl !== -1) {
      lines.push(JSON.parse(buf.slice(0, nl)) as Record<string, unknown>)
      buf = buf.slice(nl + 1)
      nl = buf.indexOf('\n')
    }
  })

  const fakeRt = {
    paths: { home: '/tmp/fake', stateDir: '/tmp/fake-state' },
    env: {},
    families: new Map(),
    accounts: async () => [],
  } as unknown as Runtime

  const run = runOrcaBridge(stdin, stdout, {
    getRuntime: async () => fakeRt,
    version: '0.69.5',
  })

  stdin.write(`${JSON.stringify({ id: 1, method: 'ping' })}\n`)
  stdin.write('not-json\n')
  stdin.write(`${JSON.stringify({ id: 2, method: 'unknown.method' })}\n`)
  stdin.write(`${JSON.stringify({ id: 3, method: 'panel.ensureUrl' })}\n`)
  stdin.end()

  const code = await run
  assert.equal(code, 0)
  const byId = new Map(lines.map((l) => [l.id, l]))
  assert.deepEqual(byId.get(1), {
    id: 1,
    ok: true,
    result: { protocol: ORCA_BRIDGE_PROTOCOL, version: '0.69.5' },
  })
  assert.equal(byId.get(null)?.ok, false)
  assert.equal(byId.get(2)?.ok, false)
  assert.match(String(byId.get(2)?.error), /unknown bridge method/)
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

test('skills.list answers for the folder and Host it is given, as `sideby skills list --json` does (ADR-0135)', async () => {
  await withFakeHome(async (h) => {
    await seedSkills(h, [
      ['.codex/skills', 'sql'],
      ['app/.agents/skills', 'repo'],
      ['.claude/skills', 'review'],
    ])
    const rt = await createRuntime({ env: h.env })
    const bridge = createOrcaBridgeHandler({ getRuntime: () => Promise.resolve(rt), env: h.env })
    try {
      const r = (await bridge.handle('skills.list', { cwd: '~/app/web', account: 'codex:main' })) as SkillList
      assert.equal(r.family, 'codex')
      assert.equal(r.dir.checkout, '~/app')
      assert.deepEqual(r.skills.map((s) => s.families.codex?.invocation).sort(), ['$repo', '$sql'])
      assert.equal(r.elsewhere, 1)
    } finally {
      bridge.close()
    }
  })
})
