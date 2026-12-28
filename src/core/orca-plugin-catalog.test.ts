// ADR-0152: one plugin, not two. A fake Orca keeps its plugins folder the way the real one does.
import assert from 'node:assert/strict'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { diffSnapshots, type FakeHome, snapshot, withFakeHome } from '../../testing/index.ts'
import {
  applyOrcaPluginInstall,
  ORCA_PLUGIN_KEY as FOLDER,
  ORCA_CATALOG_PLUGIN_KEY as LISTED,
  orcaPluginStatus,
  previewOrcaPluginInstall,
  refreshOrcaPlugin,
  uninstallOrcaPlugin,
} from './orca-plugin.ts'

const HASH = 'a'.repeat(64)
const FP = `ap1-${'b'.repeat(32)}`
const FOLDER_FP = `ap1-${'c'.repeat(32)}`

type Catalog = 'listed' | 'unlisted' | 'offline' | 'blocked' | 'download-fails' | 'stuck'

async function setup(h: FakeHome, catalog: Catalog) {
  const env = { ...h.env, ORCA_USER_DATA_PATH: undefined }
  const plugins = join(h.home, 'Library', 'Application Support', 'orca', 'plugins')
  const packageDir = join(h.home, 'pkg')
  const mods = join(packageDir, 'mods', 'orca')
  await mkdir(mods, { recursive: true })
  await writeFile(join(mods, 'orca-plugin.json'), JSON.stringify({ version: '1.0.0' }))
  const put = async (key: string, version: string) => {
    await mkdir(join(plugins, key, HASH), { recursive: true })
    await writeFile(join(plugins, key, 'current'), HASH)
    await writeFile(join(plugins, key, HASH, 'orca-plugin.json'), JSON.stringify({ version }))
  }
  const calls: string[] = []
  const status: Record<string, string> = { [LISTED]: 'errored', [FOLDER]: 'errored' }
  const fail = (code: string, message: string, data?: object) => ({
    code: code === 'approval_required' ? 3 : 1,
    stdout: JSON.stringify({ ok: false, error: { code, message, data } }),
  })
  const done = (result: object) => ({ code: 0, stdout: JSON.stringify({ ok: true, result }) })
  const opts = {
    platform: 'darwin' as const,
    packageDir,
    findOrca: async () => '/fake/orca',
    exec: async (_bin: string, args: readonly string[]) => {
      calls.push(args.filter((a) => a !== 'plugin' && a !== '--json').join(' '))
      const [, verb, what = ''] = args
      if (verb === 'list')
        return done({ plugins: Object.entries(status).map(([pluginKey, s]) => ({ pluginKey, status: s })) })
      if (verb === 'disable') return done({})
      if (verb === 'uninstall') {
        await rm(join(plugins, what), { recursive: true })
        return done({})
      }
      const key = args.includes('--catalog') ? LISTED : FOLDER
      if (key === LISTED) {
        if (catalog === 'unlisted') return fail('plugin_not_found', 'not in the catalog')
        if (catalog === 'offline') return fail('plugin_install_failed', 'could not resolve host')
        if (catalog === 'blocked') return fail('plugin_blocked', "plugin is blocked by Orca's safety list")
      }
      if (!args.includes('--approve'))
        return fail('approval_required', 'needs approval', {
          pluginKey: key,
          version: '1.0.0',
          approvalFingerprint: key === LISTED ? FP : FOLDER_FP,
          source:
            key === LISTED
              ? {
                  kind: 'catalog',
                  catalog: { url: 'https://github.com/stablyai/orca-community-plugins.git' },
                }
              : { kind: 'local-path', path: mods },
        })
      if (key === LISTED && catalog === 'stuck') return { code: 124, stdout: '' }
      if (key === LISTED && catalog === 'download-fails') return fail('plugin_install_failed', 'timed out')
      await put(key, '1.0.0')
      return done({ version: '1.0.0' })
    },
  }
  return { env, plugins, opts, put, calls, status }
}

describe('one Orca plugin, from the catalog or from sideby (ADR-0152)', () => {
  test('moves a folder install to the catalog copy: a preview changes nothing, then only the old copy goes', () =>
    withFakeHome(async (h) => {
      const o = await setup(h, 'listed')
      await o.put(FOLDER, '0.9.0')
      await h.write('.claude/.credentials.json', '{"fake":true}')
      const before = await snapshot(h.home)

      const preview = await previewOrcaPluginInstall(h.home, o.env, o.opts)
      assert.equal(preview.status, 'approval-required')
      assert.deepEqual(preview.replaces, { version: '0.9.0', keepsView: false })
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])

      const r = await applyOrcaPluginInstall(h.home, o.env, { ...o.opts, fingerprint: FP })
      assert.deepEqual([r.status, r.catalog, r.version], ['installed', true, '1.0.0'])
      assert.deepEqual(o.calls.slice(-2), [
        `install ${LISTED} --catalog community --approve ${FP}`,
        `uninstall ${FOLDER}`,
      ])
      const changed = diffSnapshots(before, await snapshot(h.home))
      assert.ok(changed.length > 0)
      assert.ok(changed.every((c) => JSON.stringify(c).includes('orca/plugins/')))
    }))

  test('a download that fails removes nothing from a folder install', () =>
    withFakeHome(async (h) => {
      const o = await setup(h, 'download-fails')
      await o.put(FOLDER, '0.9.0')
      const before = await snapshot(h.home)
      const r = await applyOrcaPluginInstall(h.home, o.env, { ...o.opts, fingerprint: FP })
      assert.equal(r.status, 'failed')
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
    }))

  test('with both copies there, sync switches the folder copy off, and install removes only it', () =>
    withFakeHome(async (h) => {
      const o = await setup(h, 'listed')
      await o.put(FOLDER, '0.9.0')
      await o.put(LISTED, '1.0.0')
      const status = await orcaPluginStatus(h.home, o.env, '2.0.0', o.opts)
      assert.deepEqual([status.catalog, status.outdated, status.oldCopy], [true, false, { version: '0.9.0' }])
      assert.equal((await refreshOrcaPlugin(h.home, o.env, o.opts)).status, 'not-installed')
      assert.deepEqual(o.calls.splice(0), ['list', `disable ${FOLDER}`])
      assert.equal((await previewOrcaPluginInstall(h.home, o.env, o.opts)).status, 'old-copy')
      assert.equal((await applyOrcaPluginInstall(h.home, o.env, o.opts)).status, 'installed')
      assert.deepEqual(o.calls, ['list', 'list', `uninstall ${FOLDER}`])
      assert.equal((await previewOrcaPluginInstall(h.home, o.env, o.opts)).status, 'already-installed')
    }))

  test('agreeing to remove the older copy never installs or approves anything when the catalog copy is gone by then', () =>
    withFakeHome(async (h) => {
      const o = await setup(h, 'listed')
      await o.put(FOLDER, '0.9.0')
      await o.put(LISTED, '1.0.0')
      assert.equal((await previewOrcaPluginInstall(h.home, o.env, o.opts)).status, 'old-copy')
      await rm(join(o.plugins, LISTED), { recursive: true })
      const before = await snapshot(h.home)
      o.calls.splice(0)
      const r = await applyOrcaPluginInstall(h.home, o.env, { ...o.opts, removeOnly: true })
      assert.deepEqual([r.status, r.approval?.approvalFingerprint], ['approval-required', FP])
      assert.ok(!o.calls.some((c) => c.includes('--approve') || c.startsWith('uninstall')), o.calls.join())
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
      await o.put(LISTED, '1.0.0')
      const again = await applyOrcaPluginInstall(h.home, o.env, { ...o.opts, removeOnly: true })
      assert.deepEqual([again.status, o.calls.at(-1)], ['installed', `uninstall ${FOLDER}`])
    }))

  test('beside a catalog copy the user switched off, the folder copy is left on and kept', () =>
    withFakeHome(async (h) => {
      const o = await setup(h, 'listed')
      await o.put(FOLDER, '0.9.0')
      await o.put(LISTED, '1.0.0')
      Object.assign(o.status, { [LISTED]: 'disabled', [FOLDER]: 'running' })
      const before = await snapshot(h.home)
      await refreshOrcaPlugin(h.home, o.env, o.opts)
      assert.equal((await previewOrcaPluginInstall(h.home, o.env, o.opts)).status, 'failed')
      assert.match((await applyOrcaPluginInstall(h.home, o.env, o.opts)).message, /switched off/)
      assert.deepEqual(new Set(o.calls), new Set(['list']))
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
    }))

  test('falls back to the folder copy when the catalog cannot give it, never when Orca blocks it', () =>
    withFakeHome(async (h) => {
      for (const [catalog, status, noAnswer] of [
        ['unlisted', 'installed', undefined],
        ['offline', 'installed', true],
        ['download-fails', 'installed', true],
        ['blocked', 'failed', undefined],
      ] as const) {
        const o = await setup(h, catalog)
        const r = await applyOrcaPluginInstall(h.home, o.env, o.opts)
        assert.deepEqual([catalog, r.status, r.catalogNoAnswer], [catalog, status, noAnswer])
        assert.equal(
          o.calls.some((c) => c.includes(FOLDER_FP)),
          status === 'installed',
        )
        await rm(o.plugins, { recursive: true, force: true })
      }
      // An approval given for the catalog copy is not used for the other one.
      const o = await setup(h, 'download-fails')
      const r = await applyOrcaPluginInstall(h.home, o.env, { ...o.opts, fingerprint: FP })
      assert.deepEqual([r.status, r.approval?.approvalFingerprint], ['approval-required', FOLDER_FP])
      assert.equal(
        o.calls.some((c) => c.includes(FOLDER_FP)),
        false,
      )
    }))

  test('a download that hangs is reported, and the next install takes the folder copy', () =>
    withFakeHome(async (h) => {
      const o = await setup(h, 'stuck')
      const r = await applyOrcaPluginInstall(h.home, o.env, o.opts)
      assert.equal(r.status, 'failed')
      assert.match(r.message, /restart Orca/)
      assert.equal(o.calls.length, 2)
      const next = await applyOrcaPluginInstall(h.home, o.env, o.opts)
      assert.deepEqual([next.status, next.catalogNoAnswer], ['installed', true])
      assert.equal(
        o.calls.slice(2).some((c) => c.includes('--catalog')),
        false,
      )
    }))

  test('uninstall removes both copies and the kept view choices', () =>
    withFakeHome(async (h) => {
      const o = await setup(h, 'listed')
      await o.put(FOLDER, '0.9.0')
      await o.put(LISTED, '1.0.0')
      await h.write('.local/state/sideby/orca-panel.json', '{}')
      assert.equal((await uninstallOrcaPlugin(h.home, o.env, o.opts)).status, 'uninstalled')
      assert.deepEqual(o.calls, [`uninstall ${FOLDER}`, `uninstall ${LISTED}`])
      const left = [...(await snapshot(h.home)).keys()]
      assert.equal(
        left.some((f) => /sideby-sessions|orca-panel/.test(f)),
        false,
      )
    }))
})
