// Switching between a Local Build and the npm package (ADR-0024). npm and the registry are replaced through
// bindUpdateDeps; nothing here installs anything or reaches the network.
import assert from 'node:assert/strict'
import { chmod, lstat, mkdir, readFile, readlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { globalPkg, type LocalDirs, linkGlobal, localStatus, pkgDir, switchLocal } from './local-build.ts'
import { resolvePaths } from './paths.ts'
import { bindUpdateDeps } from './update.ts'

const dirsOf = (h: FakeHome): LocalDirs => ({
  dev: h.path('.local/share/sideby-dev'),
  prefix: h.path('.npm-global'),
})

async function pkgAt(dir: string, version: string, build: object = { id: 'b1' }): Promise<void> {
  await mkdir(join(dir, 'dist'), { recursive: true })
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'sideby', version }))
  await writeFile(join(dir, 'dist', 'build.json'), JSON.stringify(build))
}
const localBuild = {
  id: 'l1',
  local: true,
  commit: 'abc1234',
  dirty: true,
  builtAt: '2026-10-17T12:00:00.000Z',
}
const versionAt = async (dir: string) =>
  (JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as { version: string }).version

let unbind: (() => void) | null = null
afterEach(() => {
  unbind?.()
  unbind = null
})
function machine(latest: string, installCode = 0) {
  const ran: string[] = []
  unbind = bindUpdateDeps({
    fetch: async () => new Response(JSON.stringify({ latest }), { status: 200 }),
    exec: async (file, args) => {
      ran.push([file, ...args].join(' '))
      return { code: installCode, output: '' }
    },
    restartPanel: async () => true,
    startDetached: async (file, args) => {
      ran.push(`detached: ${[file, ...args].join(' ')}`)
      return true
    },
  })
  return ran
}

describe('Local Build switch', () => {
  it('switches to the newest Local Build and back to the kept npm package when it is the latest', async () => {
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      const ran = machine('0.15.0')
      await pkgAt(globalPkg(d), '0.15.0')
      await pkgAt(pkgDir(d), '0.15.0', localBuild)
      const paths = resolvePaths(h.env)
      const on = await switchLocal(paths, d, 'local', h.env, { panelPort: async () => 17420 })
      assert.equal(on.ok, true)
      assert.equal(on.running, 'local')
      assert.equal(on.restartedPanel, true)
      assert.equal(await readlink(globalPkg(d)), pkgDir(d))
      await chmod(d.dev, 0o555)
      const first = unbind
      machine('0.16.0')
      assert.match((await switchLocal(paths, d, 'npm', h.env)).message, /EACCES.*the local build stays/)
      unbind?.()
      unbind = first
      assert.equal(
        await readlink(globalPkg(d)),
        pkgDir(d),
        'a failed move back leaves the Local Build running',
      )
      await chmod(d.dev, 0o755)
      const off = await switchLocal(paths, d, 'npm', h.env)
      assert.equal(off.ok, true)
      assert.equal(off.running, 'npm')
      assert.ok((await lstat(globalPkg(d))).isDirectory())
      assert.equal(await versionAt(globalPkg(d)), '0.15.0')
      assert.deepEqual(
        ran,
        [
          // The Local Build reads the config before it goes live (ADR-0080).
          `${process.execPath} ${join(pkgDir(d), 'dist/src/cli/main.js')} config get --json`,
          'sideby update --skill --yes',
        ],
        'restoring installs nothing; the npm code brings the skill along',
      )
    })
  })

  it('points an existing login item at the sideby switched to, and never creates one (spec §3.29)', async () => {
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      machine('0.15.0')
      await pkgAt(globalPkg(d), '0.15.0')
      await pkgAt(pkgDir(d), '0.15.0', localBuild)
      for (const dir of [globalPkg(d), pkgDir(d)]) {
        await mkdir(join(dir, 'dist', 'src', 'cli'), { recursive: true })
        await writeFile(join(dir, 'dist', 'src', 'cli', 'main.js'), '')
      }
      const paths = resolvePaths(h.env)
      const plist = h.path('Library/LaunchAgents/dev.sideby.panel.plist')
      const calls: string[][] = []
      // A fake launchd: the job is gone right after `bootout`, so nothing waits for it to wind down.
      let loaded = true
      const ctx = {
        platform: 'darwin' as const,
        uid: 501,
        loginHome: h.home,
        exec: async (file: string, args: readonly string[]) => {
          calls.push([file, ...args])
          if (args[0] === 'bootout') loaded = false
          if (args[0] === 'bootstrap') loaded = true
          if (args[0] === 'print' && !loaded) return { code: 113, output: '' }
          return { code: 0, output: '' }
        },
      }
      // No login item: none is created, and the result says nothing about one.
      const none = await switchLocal(paths, d, 'local', h.env, { autostart: ctx })
      assert.equal(none.refreshedAutostart, undefined)
      assert.equal(await readFile(plist).catch(() => null), null)
      // One that starts another sideby is rewritten to start the one now in use.
      const { applyAutostart, planAutostart, parseProgramArguments } = await import('./autostart.ts')
      const old = { ...ctx, home: h.home, launcher: { node: '/bin/sh', entry: '/bin/ls' } }
      await applyAutostart(old, await planAutostart(old, 'on'))
      const launcher = { node: '/bin/sh', entry: '/usr/bin/env' }
      const back = await switchLocal(paths, d, 'npm', h.env, { autostart: { ...ctx, launcher } })
      assert.equal(back.refreshedAutostart, true)
      assert.deepEqual(parseProgramArguments(await readFile(plist, 'utf8'))?.slice(0, 2), [
        '/bin/sh',
        '/usr/bin/env',
      ])
      // The real entry here sits in a temporary folder, which a login item may not start: it is left as it was.
      const kept = await switchLocal(paths, d, 'local', h.env, { autostart: ctx })
      assert.equal(kept.refreshedAutostart, false)
      assert.deepEqual(parseProgramArguments(await readFile(plist, 'utf8'))?.slice(0, 2), [
        '/bin/sh',
        '/usr/bin/env',
      ])
    })
  })
})

describe('a build must read the config before it goes live (ADR-0080)', () => {
  const oldError = `${JSON.stringify({ schemaVersion: 1, error: '/path/to/config.json: /claude/futureKey schema is false; see schemas/config.json', code: 'config' }, null, 2)}\n`

  it('keeps a working sideby when a switch fails: links the Local Build back after a failed install, keeps npm when the Local Build cannot read the config', async () => {
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      machine('0.16.0', 1)
      await pkgAt(globalPkg(d), '0.15.0')
      await pkgAt(pkgDir(d), '0.16.0', localBuild)
      await linkGlobal(d)
      const r = await switchLocal(resolvePaths(h.env), d, 'npm', h.env)
      assert.equal(r.ok, false)
      assert.match(r.message, /npm install -g sideby@0\.16\.0/)
      assert.equal(await readlink(globalPkg(d)), pkgDir(d))
      assert.equal((await localStatus(d)).kept, '0.15.0')
      assert.equal((await localStatus(d)).running, 'local')
      assert.deepEqual((await localStatus(d)).local, {
        commit: 'abc1234',
        dirty: true,
        builtAt: localBuild.builtAt,
        version: '0.16.0',
      })
    })
    unbind?.()
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      unbind = bindUpdateDeps({
        fetch: async () => new Response(JSON.stringify({ latest: '0.15.0' }), { status: 200 }),
        exec: async (_file, args) =>
          args.includes('config') ? { code: 1, output: oldError } : { code: 0, output: '' },
        restartPanel: async () => true,
        startDetached: async () => true,
      })
      await pkgAt(globalPkg(d), '0.15.0')
      await pkgAt(pkgDir(d), '0.15.0', localBuild)
      const r = await switchLocal(resolvePaths(h.env), d, 'local', h.env)
      assert.equal(r.ok, false)
      assert.equal(r.running, 'npm')
      assert.match(r.message, /cannot read your sideby config, so the running build was kept/)
      assert.match(r.message, /futureKey schema is false/)
      assert.match(r.message, /git rebase origin\/main/)
      assert.ok((await lstat(globalPkg(d))).isDirectory(), 'the npm package stays')
    })
  })
})
