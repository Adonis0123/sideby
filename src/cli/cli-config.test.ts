import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { fakeHost, withFakeHome } from '../../testing/index.ts'
import { checkSchema, sideby, sidebySpawn } from './cli-test-helpers.ts'

describe('config get|set|unset (spec §3.29)', () => {
  it('previews a change with exit 10, writes it with --yes, and lists every key', async () => {
    await withFakeHome(async (h) => {
      const file = h.path('.config/sideby/config.json')
      const preview = await sideby(h, ['config', 'set', 'panel.theme', 'dark'])
      assert.equal(preview.code, 10)
      assert.match(preview.out, /panel\.theme: \(not set\) → "dark"/)
      await assert.rejects(readFile(file, 'utf8'))
      const set = await sidebySpawn(h, ['config', 'set', 'panel.theme', 'dark', '--yes', '--json'])
      assert.equal(set.code, 0)
      const done = checkSchema('config-set', set.out)
      assert.deepEqual([done.applied, done.after], [true, 'dark'])
      assert.equal(JSON.parse(await readFile(file, 'utf8')).panel.theme, 'dark')
      const one = checkSchema('config-get', (await sideby(h, ['config', 'get', 'panel.theme', '--json'])).out)
      assert.deepEqual([one.set, one.value], [true, 'dark'])
      const all = checkSchema('config-get', (await sideby(h, ['config', '--json'])).out)
      assert.ok((all.keys as { key: string }[]).some((k) => k.key === 'handoff.threshold'))
      const same = await sideby(h, ['config', 'set', 'panel.theme', 'dark'])
      assert.equal(same.code, 0)
      const unset = await sideby(h, ['config', 'unset', 'panel.theme', '--yes'])
      assert.equal(unset.code, 0)
      assert.equal(JSON.parse(await readFile(file, 'utf8')).panel, undefined)
    })
  })

  it('refuses bad values, unknown handoff names as `sideby handoff` does, plugin settings and non-model account arguments with exit 1, and bad shapes with 2', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude')
      await h.mkdir('.claude/skills')
      const bad = await sideby(h, ['config', 'set', 'handoff.threshold', '200', '--json'])
      assert.equal(bad.code, 1)
      assert.equal(checkSchema('error', bad.out).code, 'bad-value')
      const plugin = await sideby(h, ['config', 'get', 'plugins.x.token', '--json'])
      assert.equal(plugin.code, 1)
      assert.equal(JSON.parse(plugin.out).code, 'plugin-config')
      const args = await sideby(h, [
        'config',
        'set',
        'accounts.claude:main.args',
        '["--dangerously-skip-permissions"]',
      ])
      assert.equal(args.code, 1)
      assert.match(args.err, /model and effort/)
      const ok = await sideby(h, ['config', 'set', 'accounts.claude:main.args', '["--model","opus"]'])
      assert.equal(ok.code, 10)
      const order = await sideby(h, [
        'config',
        'set',
        'handoff.families.claude',
        '{"policy":"order","order":["claude:nope"]}',
        '--json',
      ])
      assert.equal(order.code, 1)
      assert.equal(checkSchema('error', order.out).code, 'unknown-account')
      const family = await sideby(h, ['config', 'set', 'handoff.familyOrder', '["nope"]'])
      assert.equal(family.code, 1)
      assert.match(family.err, /unknown family "nope"/)
      const cross = await sideby(h, ['config', 'set', 'handoff.crossOrganization', '["ghost"]'])
      assert.equal(cross.code, 1)
      assert.match(cross.err, /ghost is not an account/)
      const okNames = await sideby(h, ['config', 'set', 'handoff.crossOrganization', '["claude:main"]'])
      assert.equal(okNames.code, 10)
      assert.equal((await sideby(h, ['config', 'set', 'panel.theme'])).code, 2)
      assert.equal((await sideby(h, ['config', 'frob'])).code, 2)
    })
  })
})

describe('autostart (spec §3.29)', () => {
  it('reports the state in the schema and refuses or skips without touching launchd', async () => {
    await withFakeHome(async (h) => {
      const status = checkSchema('autostart', (await sidebySpawn(h, ['autostart', '--json'])).out)
      assert.equal(status.state, 'off')
      const supported = process.platform === 'darwin' || process.platform === 'linux'
      assert.equal(status.supported, supported)
      const off = await sideby(h, ['autostart', 'off', '--json'])
      assert.equal(off.code, supported ? 0 : 1)
      await h.write('Library/LaunchAgents/dev.sideby.panel.plist', '<plist/>\n', 0o644)
      if (process.platform === 'darwin') {
        assert.equal(
          checkSchema('autostart', (await sideby(h, ['autostart', '--json'])).out).state,
          'foreign',
        )
        const refused = await sideby(h, ['autostart', 'off', '--yes', '--json'])
        assert.equal(refused.code, 1)
        assert.equal(JSON.parse(refused.out).code, 'foreign')
      }
      assert.equal(
        await readFile(h.path('Library/LaunchAgents/dev.sideby.panel.plist'), 'utf8'),
        '<plist/>\n',
      )
      assert.equal((await sideby(h, ['autostart', 'maybe'])).code, 2)
      assert.equal((await sideby(h, ['autostart', '--yes'])).code, 2)
    })
  })
})

describe('menubar (spec §3.31)', () => {
  it('reports its state, shows the change before --yes, and prints what the menu shows', async () => {
    await withFakeHome(async (h) => {
      await h.write('.claude/settings.json', '{}')
      const status = checkSchema('menubar', (await sideby(h, ['menubar', '--json'])).out)
      assert.deepEqual([status.state, status.supported], ['off', process.platform === 'darwin'])
      const shown = await sideby(h, ['menubar', 'on', '--json'])
      // A checkout in a temporary folder cannot start at login, so `on` refuses it there (`temp-dir`).
      const inTemp = shown.code === 1 && JSON.parse(shown.out).code === 'temp-dir'
      if (process.platform === 'darwin' && !inTemp) {
        assert.equal(shown.code, 10)
        const plan = checkSchema('menubar', shown.out)
        assert.equal((plan.programArguments as string[])[0], '/usr/bin/osascript')
        assert.match((await sideby(h, ['menubar', 'on'])).out, /dev\.sideby\.menubar\.plist.*--yes/s)
      } else assert.equal(shown.code, 1)
      // Nothing is written before --yes.
      await assert.rejects(readFile(h.path('Library/LaunchAgents/dev.sideby.menubar.plist')))
      const snap = checkSchema(
        'menubar-snapshot',
        (await sideby(h, ['menubar', 'snapshot', '--json', '--lang', 'zh'])).out,
      ) as { lang: string; sections: { rows: { ref: string }[] }[] }
      assert.equal(snap.lang, 'zh')
      assert.deepEqual(
        snap.sections.map((x) => x.rows.map((r) => r.ref)),
        [['claude:main']],
      )
      assert.equal((await sideby(h, ['menubar', 'maybe'])).code, 2)
      assert.equal((await sideby(h, ['menubar', '--yes'])).code, 2)
      assert.equal((await sideby(h, ['menubar', 'start'])).code, 2)
    })
  })
})
