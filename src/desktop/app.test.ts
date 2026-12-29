// `sideby app install|uninstall`: generated files, the icon, ownership checks and the launcher script's behaviour.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { access, constants, lstat, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Value } from 'typebox/value'
import { diffSnapshots, type FakeHome, snapshot, withFakeHome } from '../../testing/index.ts'
import { inCase } from '../case-test-helpers.ts'
import { runMain } from '../cli/cli-test-helpers.ts'
import { OUTPUT_SCHEMAS } from '../cli/json-schemas.ts'
import { UserError } from '../core/errors.ts'
import {
  type AppContext,
  desktopEntry,
  installApp,
  launcherScript,
  type Runner,
  uninstallApp,
} from './app.ts'
import { APP_MARKER } from './icon.ts'

const MAIN = fileURLToPath(new URL('../cli/main.ts', import.meta.url))
const NODE = '/opt/node/bin/node'
const ENTRY = '/opt/sideby/dist/src/cli/main.js'

function ctx(h: FakeHome, platform: NodeJS.Platform, calls: string[][] = []): AppContext {
  const run: Runner = async (cmd, args) => {
    calls.push([cmd, ...args])
    // The real iconutil on macOS; every other helper is stubbed out.
    if (cmd === 'iconutil' && process.platform === 'darwin')
      return new Promise((r) => execFile(cmd, args, (err) => r(!err)))
    return false
  }
  return { home: h.home, env: h.env, platform, run }
}

describe('app install on Linux', () => {
  it('writes a desktop entry, launcher and icons, updates in place, and uninstalls only its own files', async () => {
    await withFakeHome(async (h) => {
      const calls: string[][] = []
      const c = ctx(h, 'linux', calls)
      const before = await snapshot(h.home)
      const r = await installApp(c, { node: NODE, entry: ENTRY, version: '1.2.3' })
      const data = h.path('.local/share')
      assert.equal(r.path, `${data}/applications/sideby.desktop`)
      assert.equal(r.updated, false)
      assert.ok(Value.Check(OUTPUT_SCHEMAS['app-install']!, { schemaVersion: 1, ...r }))
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [
        '.local',
        '.local/share',
        '.local/share/applications',
        '.local/share/applications/sideby.desktop',
        '.local/share/icons',
        '.local/share/icons/hicolor',
        '.local/share/icons/hicolor/256x256',
        '.local/share/icons/hicolor/256x256/apps',
        '.local/share/icons/hicolor/256x256/apps/sideby.png',
        '.local/share/icons/hicolor/scalable',
        '.local/share/icons/hicolor/scalable/apps',
        '.local/share/icons/hicolor/scalable/apps/sideby.svg',
        '.local/share/sideby',
        '.local/share/sideby/sideby-launcher',
      ])
      const launcher = `${data}/sideby/sideby-launcher`
      assert.equal(await readFile(r.path, 'utf8'), desktopEntry(launcher))
      assert.match(await readFile(r.path, 'utf8'), /^Exec=".*\/sideby-launcher"$/m)
      assert.match(await readFile(r.path, 'utf8'), /^Icon=sideby$/m)
      await access(launcher, constants.X_OK)
      const script = await readFile(launcher, 'utf8')
      assert.match(script, new RegExp(`^NODE='${NODE}'$`, 'm'))
      assert.match(script, new RegExp(`^ENTRY='${ENTRY}'$`, 'm'))
      assert.match(script, /"\$NODE" "\$ENTRY" ui --background/)
      assert.match(script, new RegExp(`^export XDG_CONFIG_HOME='${h.home}/.config'$`, 'm'))
      assert.deepEqual(calls, [['update-desktop-database', `${data}/applications`]])

      const again = await installApp(c, {
        node: NODE,
        entry: ENTRY,
        url: 'http://accounts.localhost:17333',
        version: '1.2.3',
      })
      assert.equal(again.updated, true)
      assert.equal(again.mode, 'url')
      assert.equal(again.url, 'http://accounts.localhost:17333/')
      assert.match(await readFile(launcher, 'utf8'), /^URL='http:\/\/accounts\.localhost:17333\/'$/m)

      // A file someone else put there survives both install and uninstall.
      const svg = `${data}/icons/hicolor/scalable/apps/sideby.svg`
      await writeFile(svg, '<svg>mine</svg>')
      await assert.rejects(installApp(c, { node: NODE, entry: ENTRY, version: '1' }), UserError)
      const un = await uninstallApp(c)
      assert.ok(Value.Check(OUTPUT_SCHEMAS['app-uninstall']!, { schemaVersion: 1, ...un }))
      assert.deepEqual(
        un.skipped.map((s) => s.path),
        [svg],
      )
      assert.equal(un.removed.length, 3)
      assert.equal(await readFile(svg, 'utf8'), '<svg>mine</svg>')
    })
  })
})

describe('app install refuses links and odd files', () => {
  it('never writes through or removes a symlinked target, even one pointing at a marked file, on Linux and macOS', async () => {
    await inCase(
      'on Linux: never writes through or removes a symlinked target, even one pointing at a marked file',
      async () => {
        await withFakeHome(async (h) => {
          const c = ctx(h, 'linux')
          const data = h.path('.local/share')
          const launcher = `${data}/sideby/sideby-launcher`
          // An outside file that looks exactly like ours, reached through a symlink at the install target.
          const ours = launcherScript({ node: NODE, entry: ENTRY, platform: 'linux', xdg: {} })
          const outside = await h.write('outside/launcher', ours)
          await mkdir(dirname(launcher), { recursive: true })
          await symlink(outside, launcher)
          await assert.rejects(
            installApp(c, { node: NODE, entry: ENTRY, version: '1' }),
            (err: Error) => err instanceof UserError && /is a symbolic link/.test(err.message),
          )
          assert.equal(await readFile(outside, 'utf8'), ours)
          assert.ok((await lstat(launcher)).isSymbolicLink())
          const un = await uninstallApp(c)
          assert.deepEqual(
            un.skipped.map((s) => [s.path, /symbolic link/.test(s.reason)]),
            [[launcher, true]],
          )
          assert.equal(await readFile(outside, 'utf8'), ours)
          assert.ok((await lstat(launcher)).isSymbolicLink())

          // A directory where a file belongs, and a file that only mentions the marker, are not ours either.
          await rm(launcher)
          const png = `${data}/icons/hicolor/256x256/apps/sideby.png`
          await mkdir(png, { recursive: true })
          await assert.rejects(
            installApp(c, { node: NODE, entry: ENTRY, version: '1' }),
            /not a regular file/,
          )
          await rm(png, { recursive: true })
          const desktop = `${data}/applications/sideby.desktop`
          await h.write(
            '.local/share/applications/sideby.desktop',
            `[Desktop Entry]\nComment=${APP_MARKER}\n`,
          )
          await assert.rejects(installApp(c, { node: NODE, entry: ENTRY, version: '1' }), /not created by/)
          assert.deepEqual(
            (await uninstallApp(c)).skipped.map((s) => s.path),
            [desktop],
          )
        })
      },
    )
    await inCase('on macOS: refuses a symlinked bundle and links inside a marked bundle', async () => {
      await withFakeHome(async (h) => {
        const c = ctx(h, 'darwin')
        // A genuine marked bundle elsewhere, reached through a symlink at ~/Applications/sideby.app.
        const other = await installApp(
          { ...c, home: h.path('other') },
          { node: NODE, entry: ENTRY, version: '1' },
        )
        const before = await snapshot(other.path)
        const app = h.path('Applications/sideby.app')
        await mkdir(h.path('Applications'), { recursive: true })
        await symlink(other.path, app)
        await assert.rejects(installApp(c, { node: NODE, entry: ENTRY, version: '2' }), /is a symbolic link/)
        assert.deepEqual(
          (await uninstallApp(c)).skipped.map((s) => s.path),
          [app],
        )
        assert.deepEqual(diffSnapshots(before, await snapshot(other.path)), [])
        assert.ok((await lstat(app)).isSymbolicLink())
        await rm(app)

        // A real bundle whose Info.plist, launcher or icon is a link to a marked file outside.
        for (const inner of [
          'Contents/Info.plist',
          'Contents/MacOS/sideby',
          'Contents/Resources/AppIcon.icns',
        ]) {
          await installApp(c, { node: NODE, entry: ENTRY, version: '1' })
          await rm(join(app, inner))
          await symlink(join(other.path, inner), join(app, inner))
          await assert.rejects(
            installApp(c, { node: NODE, entry: ENTRY, version: '2' }),
            (err: Error) => /is a symbolic link/.test(err.message) && err.message.includes(inner),
            inner,
          )
          assert.equal((await uninstallApp(c)).removed.length, 0, inner)
          assert.deepEqual(diffSnapshots(before, await snapshot(other.path)), [], inner)
          await rm(app, { recursive: true })
        }
      })
    })
  })
})

describe('app install on macOS', () => {
  it('builds ~/Applications/sideby.app with Info.plist, launcher and icon, and refuses a foreign bundle', async () => {
    await withFakeHome(async (h) => {
      const calls: string[][] = []
      const c = ctx(h, 'darwin', calls)
      const r = await installApp(c, { node: NODE, entry: ENTRY, version: '1.2.3' })
      const app = h.path('Applications/sideby.app')
      assert.equal(r.path, app)
      const plist = await readFile(join(app, 'Contents/Info.plist'), 'utf8')
      assert.match(plist, /<key>CFBundleIdentifier<\/key>\s*<string>dev\.sideby\.panel<\/string>/)
      assert.match(plist, /<key>CFBundleExecutable<\/key>\s*<string>sideby<\/string>/)
      assert.match(plist, /<key>CFBundleIconFile<\/key>\s*<string>AppIcon<\/string>/)
      assert.ok(plist.includes(APP_MARKER))
      const exe = join(app, 'Contents/MacOS/sideby')
      assert.equal((await stat(exe)).mode & 0o777, 0o755)
      assert.match(await readFile(exe, 'utf8'), /^#!\/bin\/sh\n/)
      const icns = await readFile(join(app, 'Contents/Resources/AppIcon.icns'))
      assert.equal(icns.toString('latin1', 0, 4), 'icns')
      assert.ok(icns.length > 10_000)
      assert.equal(calls[0]![0], 'iconutil')
      assert.ok(calls.some((x) => x[0]!.endsWith('/lsregister')))
      const { readdir } = await import('node:fs/promises')
      assert.deepEqual(await readdir(h.path('Applications')), ['sideby.app'], 'no build leftovers')

      assert.equal((await installApp(c, { node: NODE, entry: ENTRY, version: '1.2.4' })).updated, true)
      assert.match(await readFile(join(app, 'Contents/Info.plist'), 'utf8'), /1\.2\.4/)
      assert.deepEqual((await uninstallApp(c)).removed, [app])

      await h.write('Applications/sideby.app/Contents/Info.plist', '<plist>someone else</plist>')
      await assert.rejects(installApp(c, { node: NODE, entry: ENTRY, version: '1' }), /not created by/)
      const un = await uninstallApp(c)
      assert.deepEqual([un.removed, un.skipped.length], [[], 1])
      assert.match(await readFile(join(app, 'Contents/Info.plist'), 'utf8'), /someone else/)
    })
  })
})

describe('sideby app (CLI)', () => {
  const sideby = (h: FakeHome, args: string[]) => runMain(args, { env: h.env })
  function sidebyChild(h: FakeHome, args: string[]) {
    return new Promise<{ code: number | null; out: string }>((resolve) => {
      const child = spawn(process.execPath, [MAIN, ...args], { env: h.env as NodeJS.ProcessEnv })
      let out = ''
      child.stdout.on('data', (d: Buffer) => (out += d))
      child.on('exit', (code) => resolve({ code, out }))
    })
  }

  it('reports usage errors and an empty uninstall as JSON', async () => {
    await withFakeHome(async (h) => {
      assert.equal((await sideby(h, ['app'])).code, 2)
      assert.equal((await sideby(h, ['app', 'uninstall', '--url', 'http://x/'])).code, 2)
      const bad = await sideby(h, ['app', 'install', '--url', 'ftp://x', '--json'])
      assert.equal(bad.code, 1)
      assert.ok(Value.Check(OUTPUT_SCHEMAS.error!, JSON.parse(bad.out)))
      const un = await sidebyChild(h, ['app', 'uninstall', '--json'])
      assert.equal(un.code, 0)
      const data = JSON.parse(un.out) as { removed: string[] }
      assert.ok(Value.Check(OUTPUT_SCHEMAS['app-uninstall']!, data))
      assert.deepEqual(data.removed, [])
    })
  })
})
