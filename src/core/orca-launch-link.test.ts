import assert from 'node:assert/strict'
import { stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import {
  createLaunchLink,
  createSwitchLink,
  LAUNCH_DIR,
  LAUNCH_ID,
  launchArgs,
  orcaToFront,
  readLaunchLink,
  readPanelAddress,
  readTerminalFacts,
  recordPanelAddress,
  runSwitch,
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

  it('makes a switch link from what Orca says about the terminal, and switches without a guard window', async () => {
    await withFakeHome(async (h) => {
      const state = join(h.env.HOME!, '.local/state/sideby')
      const term = 'term_0000aaaa-1111-2222-3333-444455556666'
      const answer = (exitCode: number, out: object) => async () => ({
        exitCode,
        stdout: JSON.stringify(out),
      })
      const show = answer(0, {
        ok: true,
        result: { terminal: { worktreePath: '/work/demo', title: 'demo tab' } },
      })
      const stale = answer(1, { ok: false, error: { code: 'terminal_handle_stale' } })
      const facts = await readTerminalFacts(show, term)
      assert.deepEqual(facts, { worktree: '/work/demo', title: 'demo tab' })
      assert.deepEqual(await readTerminalFacts(stale, term), { gone: true })
      assert.deepEqual(
        await readTerminalFacts(() => Promise.reject(new Error('timed out')), term),
        {},
        'a silent Orca still gets a link, without the worktree',
      )
      await assert.rejects(createSwitchLink(state, { terminal: term }, { gone: true }), /was closed/)
      await assert.rejects(
        createSwitchLink(state, { terminal: 'term_x; rm' }, {}),
        /not an Orca terminal handle/,
      )

      const link = await createSwitchLink(state, { terminal: term, title: 'Card' }, facts)
      const found = await readLaunchLink(state, link.id)
      assert.deepEqual(found.state === 'ok' && found.link, link)
      assert.deepEqual(
        [link.action, link.terminal, link.worktree, link.terminalTitle],
        ['switch', term, '/work/demo', 'demo tab'],
      )

      const calls: string[][] = []
      const run = async (args: string[]) => {
        calls.push(args)
        return { exitCode: 0, stdout: '{"ok":true,"result":{"focus":{"navigated":true}}}' }
      }
      assert.deepEqual(await runSwitch(run, async () => true, link), { switched: true, front: true })
      assert.deepEqual(await runSwitch(run, async () => false, link), { switched: true, front: false })
      assert.deepEqual(calls, [
        ['terminal', 'switch', '--terminal', term, '--json'],
        ['terminal', 'switch', '--terminal', term, '--json'],
      ])
      await assert.rejects(
        runSwitch(stale, async () => true, link),
        (e: Error & { code?: string }) => e.code === 'terminal-gone' && e.message.includes('/work/demo'),
      )

      const opened: string[][] = []
      const exec = async (cmd: string, args: readonly string[]) => {
        opened.push([cmd, ...args])
        return { code: 0, stdout: '', stderr: '' }
      }
      assert.equal(await orcaToFront({ platform: 'darwin', exec }), true)
      assert.equal(await orcaToFront({ platform: 'linux', exec }), false)
      assert.deepEqual(opened, [['/usr/bin/open', '-b', 'com.stablyai.orca']])
    })
  })
})
