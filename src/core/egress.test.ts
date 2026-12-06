// What core/egress.ts adds to network-portal/egress (ADR-0099): moving config `network` into the shared settings file
// once. The check itself (trace, verdict, cache, retries, messages) is tested in network-portal.
import assert from 'node:assert/strict'
import { chmod, readFile, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import {
  guardConfigPath,
  migratedMarkPath,
  migrateNetworkConfig,
  readNetworkGuard,
  writeGuardConfig,
} from './egress.ts'

describe('moving config `network` to the shared settings file (ADR-0099)', () => {
  it('writes the file from the old section, private, marks it moved, and leaves config as it was', async () => {
    await withFakeHome(async (h) => {
      const old = JSON.stringify({ network: { guard: true, allow: ['US', 'jp', 'JP', 'US'] } })
      const config = await h.write('.config/sideby/config.json', old)
      const file = guardConfigPath(h.env)
      const mark = migratedMarkPath(h.env)
      assert.equal(file, h.path('.config', 'network-guard', 'config.json'))
      assert.equal(mark, h.path('.local', 'state', 'sideby', 'network', 'config-migrated'))
      assert.deepEqual(await readNetworkGuard(h.env, { migrate: true }), {
        state: 'on',
        allow: ['US', 'JP'],
        allowIp: [],
      })
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
        version: 1,
        guard: true,
        allow: ['US', 'JP'],
      })
      assert.equal((await stat(file)).mode & 0o777, 0o600)
      assert.ok(!Number.isNaN(Date.parse((await readFile(mark, 'utf8')).trim())))
      assert.equal((await stat(mark)).mode & 0o777, 0o600)
      assert.equal(await readFile(config, 'utf8'), old)
      assert.equal(await migrateNetworkConfig(config, file, mark), undefined)
    })
    await withFakeHome(async (h) => {
      // ADR-0099: a switch that was on with no country moves as off, which is what it meant.
      await h.write('.config/sideby/config.json', JSON.stringify({ network: { guard: true } }))
      assert.deepEqual(await readNetworkGuard(h.env, { migrate: true }), {
        state: 'off',
        allow: [],
        allowIp: [],
      })
      const moved = JSON.parse(await readFile(guardConfigPath(h.env), 'utf8'))
      assert.deepEqual(moved, { version: 1, guard: false, allow: [] })
    })
  })

  it('reads a shared file deleted after the move as off: the old section never comes back', async () => {
    await withFakeHome(async (h) => {
      await h.write('.config/sideby/config.json', JSON.stringify({ network: { guard: true, allow: ['US'] } }))
      assert.deepEqual(await readNetworkGuard(h.env, { migrate: true }), {
        state: 'on',
        allow: ['US'],
        allowIp: [],
      })
      await rm(guardConfigPath(h.env))
      assert.deepEqual(await readNetworkGuard(h.env, { migrate: true }), {
        state: 'off',
        allow: [],
        allowIp: [],
      })
      await assert.rejects(stat(guardConfigPath(h.env)), { code: 'ENOENT' })
    })
  })

  it('reads without writing unless asked to move: `sideby network`, the Panel, a preview and the hook', async () => {
    await withFakeHome(async (h) => {
      await h.write('.config/sideby/config.json', JSON.stringify({ network: { guard: true, allow: ['US'] } }))
      assert.deepEqual(await readNetworkGuard(h.env), { state: 'on', allow: ['US'], allowIp: [] })
      await assert.rejects(stat(guardConfigPath(h.env)), { code: 'ENOENT' })
      await assert.rejects(stat(migratedMarkPath(h.env)), { code: 'ENOENT' })
    })
  })

  it('writes nothing when config has no `network` section, or there is no config', async () => {
    await withFakeHome(async (h) => {
      assert.deepEqual(await readNetworkGuard(h.env, { migrate: true }), {
        state: 'off',
        allow: [],
        allowIp: [],
      })
      await h.write('.config/sideby/config.json', JSON.stringify({ aliases: {} }))
      assert.deepEqual(await readNetworkGuard(h.env, { migrate: true }), {
        state: 'off',
        allow: [],
        allowIp: [],
      })
      await assert.rejects(stat(guardConfigPath(h.env)), { code: 'ENOENT' })
      await assert.rejects(stat(migratedMarkPath(h.env)), { code: 'ENOENT' })
    })
  })

  it('keeps a shared file that already exists and only writes the mark', async () => {
    await withFakeHome(async (h) => {
      await h.write('.config/sideby/config.json', JSON.stringify({ network: { guard: true, allow: ['US'] } }))
      const shared = `${JSON.stringify({ version: 1, guard: false, allow: ['SG'] })}\n`
      const file = await h.write('.config/network-guard/config.json', shared, 0o600)
      assert.deepEqual(await readNetworkGuard(h.env, { migrate: true }), {
        state: 'off',
        allow: ['SG'],
        allowIp: [],
      })
      assert.equal(await readFile(file, 'utf8'), shared)
      await stat(migratedMarkPath(h.env))
      await rm(file)
      assert.deepEqual(await readNetworkGuard(h.env, { migrate: true }), {
        state: 'off',
        allow: [],
        allowIp: [],
      })
    })
  })
})

describe('a settings file sideby may not read (ADR-0099 amendment)', () => {
  it('reads a folder it may not enter as unreadable, never as off', async () => {
    await withFakeHome(async (h) => {
      const file = guardConfigPath(h.env)
      await writeGuardConfig(file, { guard: true, allow: ['US'] })
      await chmod(dirname(file), 0o000)
      try {
        const read = await readNetworkGuard(h.env)
        assert.equal(read.state, 'unreadable')
      } finally {
        await chmod(dirname(file), 0o700)
      }
    })
  })
})
