import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { diffSnapshots, fakeHost, snapshot, withFakeHome } from '../../../testing/index.ts'
import { createRuntime } from '../../runtime.ts'
import { claudePlugin } from './index.ts'
import { claudeModDir } from './mod.ts'

const builtins = [{ plugin: claudePlugin, version: '0.1.0', description: '', defaultEnabled: true }]

describe('sideby run loads the mod (spec §3.32 step 3)', () => {
  async function setup(
    h: Parameters<Parameters<typeof withFakeHome>[0]>[0],
    version: string,
    config: object = {},
  ) {
    await h.write('.claude/settings.json', '{}')
    await h.write('.claude-001/settings.json', '{}')
    await h.write('.config/sideby/config.json', JSON.stringify(config))
    await fakeHost(h, 'claude', { version: `${version} (Claude Code)` })
    return createRuntime({ env: h.env, builtins })
  }

  it('gives only a Claude Code that runs mods the mod folder, never for sign-in or with claudeMod off, writing nothing into an Account', async () => {
    await withFakeHome(async (h) => {
      const rt = await setup(h, '2.1.300')
      const before = await snapshot(h.home)
      const launch = await rt.prepareLaunch('claude:001', ['--', 'hello'], 'run')
      assert.deepEqual(launch.args, ['--plugin-dir', claudeModDir(), '--', 'hello'])
      // Only sideby's own version cache appears, in its state folder.
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [
        '.local',
        '.local/state',
        '.local/state/sideby',
        '.local/state/sideby/cache',
        '.local/state/sideby/cache/claude-version.json',
      ])
    })
    await withFakeHome(async (h) => {
      const old = await setup(h, '2.1.286')
      assert.deepEqual((await old.prepareLaunch('claude:001', [], 'run')).args, [], 'older Claude Code')
    })
    await withFakeHome(async (h) => {
      const off = await setup(h, '2.1.300', { claudeMod: false })
      assert.deepEqual((await off.prepareLaunch('claude:001', [], 'run')).args, [], 'claudeMod false')
    })
    await withFakeHome(async (h) => {
      const rt = await setup(h, '2.1.300')
      assert.ok(!(await rt.prepareLaunch('claude:001', [], 'login')).args.includes('--plugin-dir'), 'sign-in')
    })
  })
})
