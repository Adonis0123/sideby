import assert from 'node:assert/strict'
import { stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import {
  createLaunchLink,
  LAUNCH_DIR,
  LAUNCH_ID,
  launchArgs,
  readLaunchLink,
  readPanelAddress,
  recordPanelAddress,
} from './orca-launch-link.ts'

describe('Orca Launch Links', () => {
  it('stores a link under a random id and reads it back until it expires', async () => {
    await withFakeHome(async (h) => {
      const state = join(h.env.HOME!, '.local/state/sideby')
      const repo = h.env.HOME!
      const now = 1_800_000_000_000
      const link = await createLaunchLink(
        state,
        { repo, prompt: '-x reply OK', title: 'Fix it', ttlDays: 2 },
        now,
      )
      assert.match(link.id, LAUNCH_ID)
      assert.equal(link.agent, 'claude')
      assert.equal(link.expiresAt, 1_800_000_000 + 2 * 86_400)
      const file = join(state, LAUNCH_DIR, `${link.id}.json`)
      assert.equal((await stat(file)).mode & 0o777, 0o600)
      assert.equal((await stat(join(state, LAUNCH_DIR))).mode & 0o777, 0o700)

      const found = await readLaunchLink(state, link.id, now + 1000)
      assert.equal(found.state, 'ok')
      assert.deepEqual(found.state === 'ok' && found.link, link)
      assert.deepEqual(await readLaunchLink(state, link.id, link.expiresAt * 1000), { state: 'expired' })
      assert.deepEqual(await readLaunchLink(state, 'A'.repeat(22), now), { state: 'unknown' })
      assert.deepEqual(await readLaunchLink(state, '../../etc/passwd', now), { state: 'unknown' })
      await writeFile(join(state, LAUNCH_DIR, `${'B'.repeat(22)}.json`), '{"version":1,"agent":"rm"}')
      assert.deepEqual(await readLaunchLink(state, 'B'.repeat(22), now), { state: 'unknown' })

      // WHY: a prompt starting with "-" must stay one value, not become an Orca flag.
      assert.deepEqual(launchArgs({ ...link, agent: 'agy' }), [
        'agent',
        'launch',
        '--agent',
        'antigravity',
        '--worktree',
        `path:${repo}`,
        '--prompt=-x reply OK',
        '--focus',
        '--json',
      ])
      await assert.rejects(createLaunchLink(state, { repo, prompt: 'x', agent: 'grok-bot' }), /unknown agent/)
      await assert.rejects(createLaunchLink(state, { repo: join(repo, 'gone'), prompt: 'x' }), /no folder/)
      await assert.rejects(createLaunchLink(state, { repo, prompt: 'x', ttlDays: 31 }), /--ttl-days/)

      await recordPanelAddress(state, 'http://accounts.localhost:17420/panel')
      assert.equal(await readPanelAddress(state), 'http://accounts.localhost:17420/panel')
      await recordPanelAddress(state, 'http://example.com/panel')
      assert.equal(
        await readPanelAddress(state),
        'http://accounts.localhost:17420/panel',
        'only loopback addresses',
      )
    })
  })
})
