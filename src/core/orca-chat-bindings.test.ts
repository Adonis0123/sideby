// WHY: ADR-0096 tests for sharded Orca Chat bindings (`accounts-v2/`), generation drift, locks, migration, and counts.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chmod, readFile, rename, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import type { Account } from '../types.ts'
import { takeFileLock } from './lock.ts'
import {
  accountGeneration,
  bindOrcaChatIfAbsent,
  countNonMainBindings,
  importLegacyOrcaBindings,
  lookupOrcaChatBinding,
  orcaChatBindingsFile,
  orcaChatBindingsV2Dir,
  readAllV2OrcaChatBindings,
  readOrcaChatBinding,
  snapshotPreExistingChats,
  writeOrcaChatBinding,
} from './orca-chat-bindings.ts'

function agyAcc(h: { path: (rel: string) => string }, name: string): Account {
  const isMain = name === 'main'
  return {
    ref: `agy:${name}`,
    family: 'agy',
    name,
    isMain,
    dir: h.path(isMain ? '.gemini/antigravity-cli' : `.gemini/antigravity-cli-${name}`),
    kind: 'subscription',
  }
}

describe('orca chat bindings v2 (ADR-0096)', () => {
  it('stores per-chat v2 shards with generation detection, locking, and fail-closed lookup states', async () => {
    await withFakeHome(async (h) => {
      const stateDir = h.path('.local/state/sideby')
      await h.write('.gemini/antigravity-cli/settings.json', '{}')
      await h.write('.gemini/antigravity-cli-002/settings.json', '{}')
      const main = agyAcc(h, 'main')
      const acc2 = agyAcc(h, '002')
      const t = new Date('2026-11-30T00:00:00Z')

      // WHY: first-writer-wins lock serializes concurrent binds for the same Chat id without overwriting the winner.
      const [r1, r2] = await Promise.all([
        bindOrcaChatIfAbsent(stateDir, 'chat-race-1', acc2, 'agy', t, { origin: 'shim' }),
        bindOrcaChatIfAbsent(stateDir, 'chat-race-1', main, 'agy', t, { origin: 'shim' }),
      ])
      assert.equal(r1.ok, true)
      assert.equal(r2.ok, true)
      assert.equal(r1.ok && r2.ok && r1.binding.account === r2.binding.account, true)
      const winner = r1.ok ? r1.binding.account : ''
      const winnerAcc = winner === main.ref ? main : acc2

      const okLook = await lookupOrcaChatBinding(stateDir, 'chat-race-1', 'agy', {
        accounts: [main, acc2],
        checkGen: true,
      })
      assert.equal(okLook.state, 'bound')
      if (okLook.state === 'bound') {
        assert.equal(okLook.account.ref, winner)
        assert.equal(okLook.preExisting, false)
      }

      const disLook = await lookupOrcaChatBinding(stateDir, 'chat-race-1', 'agy', {
        accounts: [main, acc2],
        disabled: { accounts: { agy: [winnerAcc.name] } },
        checkGen: true,
      })
      assert.equal(disLook.state, 'bound-disabled')

      // WHY: macOS APFS reassigns st_dev across reboots while keeping ino and nanosecond birthtimeNs identical;
      // a dev-only change must stay `bound` instead of falsely marking existing Chats as `recreated`.
      const oldGen = await accountGeneration(winnerAcc.dir)
      assert.ok(oldGen)
      const oldParts = oldGen.split(':')
      if (oldParts.length === 3) {
        const shiftedDev = String(BigInt(oldParts[0]!) + 2n)
        await bindOrcaChatIfAbsent(stateDir, 'chat-dev-shift', winnerAcc, 'agy', t, {
          origin: 'shim',
          accountGen: `${shiftedDev}:${oldParts[1]}:${oldParts[2]}`,
        })
        const shiftedLook = await lookupOrcaChatBinding(stateDir, 'chat-dev-shift', 'agy', {
          accounts: [main, acc2],
          checkGen: true,
        })
        assert.equal(shiftedLook.state, 'bound')
      }

      // WHY: removing and recreating the same-named account dir rotates ino/birthtime, detecting stale Chat bindings.
      const removedDir = `${winnerAcc.dir}.removed`
      await rename(winnerAcc.dir, removedDir)
      const removedLook = await lookupOrcaChatBinding(stateDir, 'chat-race-1', 'agy', {
        accounts: winner === main.ref ? [acc2] : [main],
        checkGen: true,
      })
      assert.equal(removedLook.state, 'bound-missing')
      if (removedLook.state === 'bound-missing') assert.equal(removedLook.reason, 'removed')

      await h.write(
        winner === main.ref
          ? '.gemini/antigravity-cli/settings.json'
          : '.gemini/antigravity-cli-002/settings.json',
        '{}',
      )
      await rm(removedDir, { recursive: true, force: true })
      const recreatedLook = await lookupOrcaChatBinding(stateDir, 'chat-race-1', 'agy', {
        accounts: [main, acc2],
        checkGen: true,
      })
      assert.equal(recreatedLook.state, 'bound-missing')
      if (recreatedLook.state === 'bound-missing') assert.equal(recreatedLook.reason, 'recreated')

      assert.equal(
        (await lookupOrcaChatBinding(stateDir, 'chat-never', 'agy', { accounts: [main, acc2] })).state,
        'unbound',
      )
      assert.equal(
        (await lookupOrcaChatBinding(stateDir, '../bad', 'agy', { accounts: [main, acc2] })).state,
        'unreadable',
      )

      // WHY: non-private permissions or symlinked v2 dir fail closed as unreadable.
      await bindOrcaChatIfAbsent(stateDir, 'chat-perm', acc2, 'agy', t, { origin: 'shim' })
      const allV2 = await readAllV2OrcaChatBindings(stateDir)
      assert.ok(allV2['chat-perm'])
      const v2ById = join(orcaChatBindingsV2Dir(stateDir), 'by-id')
      const { createHash } = await import('node:crypto')
      const hex = createHash('sha256').update('chat-perm').digest('hex')
      await chmod(join(v2ById, hex.slice(0, 2), `${hex}.json`), 0o644)
      const badPerm = await lookupOrcaChatBinding(stateDir, 'chat-perm', 'agy', { accounts: [main, acc2] })
      assert.equal(badPerm.state, 'unreadable')

      const symTarget = h.path('other-v2')
      await h.mkdir('other-v2')
      await rm(orcaChatBindingsV2Dir(stateDir), { recursive: true, force: true })
      await symlink(symTarget, orcaChatBindingsV2Dir(stateDir))
      assert.equal(
        (await lookupOrcaChatBinding(stateDir, 'chat-race-1', 'agy', { accounts: [main, acc2] })).state,
        'unreadable',
      )
    })
  })

  it('imports legacy v1 bindings read-only once, snapshots pre-existing tabs, and counts non-main bindings', async () => {
    await withFakeHome(async (h) => {
      const stateDir = h.path('.local/state/sideby')
      await h.write('.gemini/antigravity-cli/settings.json', '{}')
      await h.write('.gemini/antigravity-cli-002/settings.json', '{}')
      const main = agyAcc(h, 'main')
      const acc2 = agyAcc(h, '002')
      const legacyPayload = JSON.stringify({
        version: 1,
        bindings: {
          'legacy-chat-1': { account: 'agy:002', family: 'agy', updatedAt: '2026-11-01T00:00:00.000Z' },
        },
      })
      const legacyPath = orcaChatBindingsFile(stateDir)
      await h.write('.local/state/sideby/orca-chat/accounts.json', legacyPayload, 0o600)

      // WHY: lookup reads legacy seamlessly before import and respects readOrcaChatBinding compatibility.
      const preImport = await lookupOrcaChatBinding(stateDir, 'legacy-chat-1', 'agy', {
        accounts: [main, acc2],
      })
      assert.equal(preImport.state, 'bound')
      assert.equal(await readOrcaChatBinding(stateDir, 'legacy-chat-1', 'agy'), 'agy:002')
      assert.equal(await countNonMainBindings(stateDir), 1)

      const now = new Date('2026-11-30T01:00:00Z')
      const first = await importLegacyOrcaBindings(stateDir, [main, acc2], now, {
        setupAt: now.toISOString(),
      })
      assert.deepEqual(first, { imported: 1, skipped: 0 })
      assert.equal(await readFile(legacyPath, 'utf8'), legacyPayload)
      const second = await importLegacyOrcaBindings(stateDir, [main, acc2], now)
      assert.deepEqual(second, { imported: 0, skipped: 0 })

      const snapped = await snapshotPreExistingChats(
        stateDir,
        [
          { id: 'old-tab-1', account: main, origin: 'pre-existing' },
          { id: 'live-tab-2', account: acc2, origin: 'live' },
          { id: 'legacy-chat-1', account: main, origin: 'pre-existing' },
        ],
        now,
      )
      assert.equal(snapped, 2)

      const oldLook = await lookupOrcaChatBinding(stateDir, 'old-tab-1', 'agy', { accounts: [main, acc2] })
      assert.equal(oldLook.state, 'bound')
      if (oldLook.state === 'bound') assert.equal(oldLook.preExisting, true)

      const liveLook = await lookupOrcaChatBinding(stateDir, 'live-tab-2', 'agy', { accounts: [main, acc2] })
      assert.equal(liveLook.state, 'bound')
      if (liveLook.state === 'bound') assert.equal(liveLook.preExisting, false)

      // WHY: countNonMainBindings excludes agy:main and pre-existing snapshots (`legacy-chat-1` + `live-tab-2` = 2).
      assert.equal(await countNonMainBindings(stateDir), 2)

      // WHY: writeOrcaChatBinding mirrors to both v1 and v2, refuses overwrites, preserves accountGen, and fails closed without v2 lock (ADR-0096 F01).
      const accWork = agyAcc(h, 'work')
      await h.write('.gemini/antigravity-cli-work/settings.json', '{}')
      const workBind = await bindOrcaChatIfAbsent(stateDir, 'sticky-chat-1', accWork, 'agy', now, {
        origin: 'shim',
      })
      assert.equal(workBind.ok, true)
      const hSticky = createHash('sha256').update('sticky-chat-1').digest('hex')
      const stickyShardPath = join(
        orcaChatBindingsV2Dir(stateDir),
        'by-id',
        hSticky.slice(0, 2),
        `${hSticky}.json`,
      )
      const stickyBefore = await readFile(stickyShardPath, 'utf8')
      assert.equal(await writeOrcaChatBinding(stateDir, 'sticky-chat-1', 'agy:main', 'agy', now), false)
      assert.equal(await readFile(stickyShardPath, 'utf8'), stickyBefore)
      assert.equal(await writeOrcaChatBinding(stateDir, 'sticky-chat-1', 'agy:work', 'agy', now), true)
      const stickyAfterSame = JSON.parse(await readFile(stickyShardPath, 'utf8')) as { accountGen?: string }
      assert.equal(stickyAfterSame.accountGen, workBind.ok ? workBind.binding.accountGen : undefined)

      assert.equal(await writeOrcaChatBinding(stateDir, 'dual-chat', 'agy:002', 'agy', now), true)
      assert.equal(await readOrcaChatBinding(stateDir, 'dual-chat', 'agy'), 'agy:002')
      const v2 = await readAllV2OrcaChatBindings(stateDir)
      assert.equal(v2['dual-chat']?.account, 'agy:002')

      // WHY: real lock timeout must abort before any v1 or v2 write (ADR-0096 F01).
      const v1BeforeLockFail = await readFile(orcaChatBindingsFile(stateDir), 'utf8')
      const locksDir = join(orcaChatBindingsV2Dir(stateDir), 'locks')
      const hFail = createHash('sha256').update('lock-fail-chat').digest('hex')
      const holdLock = await takeFileLock(join(locksDir, `${hFail}.lock`), {
        staleMs: 10_000,
        beatMs: 2_000,
      })
      assert.ok(holdLock)
      try {
        assert.equal(
          await writeOrcaChatBinding(stateDir, 'lock-fail-chat', 'agy:main', 'agy', now, { lockWaitMs: 60 }),
          false,
        )
      } finally {
        await holdLock()
      }
      assert.equal(await readFile(orcaChatBindingsFile(stateDir), 'utf8'), v1BeforeLockFail)
      assert.equal(await readOrcaChatBinding(stateDir, 'lock-fail-chat', 'agy'), null)
    })
  })
})
