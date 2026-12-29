// Switching between a Local Build and the npm package (ADR-0024). npm and the registry are replaced through
// bindUpdateDeps; nothing here installs anything or reaches the network.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chmod, lstat, mkdir, readFile, readlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import type { Env } from '../types.ts'
import {
  configReadProblem,
  globalPkg,
  type LocalDirs,
  linkGlobal,
  localStatus,
  pkgDir,
  switchLocal,
} from './local-build.ts'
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
  it('tells which side the global sideby runs and what is kept', async () => {
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      await pkgAt(globalPkg(d), '0.15.0')
      assert.deepEqual(await localStatus(d), { running: 'npm', local: null, kept: null })
      await pkgAt(pkgDir(d), '0.15.0', localBuild)
      await linkGlobal(d)
      const s = await localStatus(d)
      assert.equal(s.running, 'local')
      assert.equal(s.kept, '0.15.0')
      assert.deepEqual(s.local, {
        commit: 'abc1234',
        dirty: true,
        builtAt: localBuild.builtAt,
        version: '0.15.0',
      })
    })
  })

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

  it('starts the skill on its own for the Panel without waiting, or once the lock is free, and restarts the background Panel last (after-install.ts)', async () => {
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      const ran = machine('0.15.0')
      await pkgAt(globalPkg(d), '0.15.0')
      await pkgAt(pkgDir(d), '0.15.0', localBuild)
      await linkGlobal(d)
      const r = await switchLocal(resolvePaths(h.env), d, 'npm', h.env, { skillSync: 'background' })
      assert.deepEqual([r.ok, r.skillSyncStarted, r.skillSynced], [true, true, undefined])
      assert.deepEqual(ran, ['detached: sideby update --skill --yes'])
    })
    unbind?.()
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      const paths = resolvePaths(h.env)
      const lock = join(paths.stateDir, 'update-install.lock')
      const locked = () => (existsSync(lock) ? ' (locked)' : '')
      for (const skillSync of ['wait', 'background'] as const) {
        const ran = machine('0.15.0')
        bindUpdateDeps({
          exec: async (file, args) => {
            ran.push(`${[file, ...args].join(' ')}${locked()}`)
            return { code: 0, output: '' }
          },
          startDetached: async (file, args) => {
            ran.push(`detached: ${[file, ...args].join(' ')}${locked()}`)
            return true
          },
          restartPanel: async () => {
            ran.push('panel')
            return true
          },
        })
        await pkgAt(globalPkg(d), '0.15.0')
        await pkgAt(pkgDir(d), '0.15.0', localBuild)
        await linkGlobal(d)
        const r = await switchLocal(paths, d, 'npm', h.env, { skillSync, panelPort: async () => 17420 })
        assert.equal(r.ok, true)
        assert.deepEqual(ran, [
          skillSync === 'wait' ? 'sideby update --skill --yes' : 'detached: sideby update --skill --yes',
          'panel',
        ])
        unbind?.()
      }
    })
  })

  it("installs the latest npm package when the kept one is older, into npm's own global prefix from a pnpm script", async () => {
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      const ran = machine('0.16.0')
      await pkgAt(globalPkg(d), '0.15.0')
      await pkgAt(pkgDir(d), '0.16.0', localBuild)
      await linkGlobal(d)
      const r = await switchLocal(resolvePaths(h.env), d, 'npm', h.env)
      assert.equal(r.ok, true)
      assert.deepEqual(ran, ['npm install -g sideby@0.16.0', 'sideby update --skill --yes'])
    })
    unbind?.()
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      machine('0.16.0')
      const envs = new Map<string, Env>()
      let during: string | null = null
      bindUpdateDeps({
        exec: async (file, args, opts) => {
          envs.set([file, ...args].join(' '), opts.env)
          if (args[0] === 'install') during = await versionAt(globalPkg(d)).catch(() => null)
          return { code: 0, output: '' }
        },
      })
      await pkgAt(globalPkg(d), '0.15.0')
      await pkgAt(pkgDir(d), '0.16.0', localBuild)
      await linkGlobal(d)
      // What `pnpm -C <checkout> local --off` gives its script.
      const env = {
        ...h.env,
        npm_config_user_agent: 'pnpm/10.0.0 npm/? node/v22.18.0 darwin arm64',
        npm_config_prefix: h.path('checkout'),
        npm_config_dir: h.path('checkout'),
      }
      const r = await switchLocal(resolvePaths(h.env), d, 'npm', env)
      assert.equal(r.ok, true)
      const install = envs.get('npm install -g sideby@0.16.0')
      assert.ok(install, 'the install ran')
      assert.equal(during, '0.15.0', '`sideby` keeps working while npm installs')
      assert.equal('npm_config_prefix' in install, false)
      assert.equal('npm_config_dir' in install, false)
      assert.equal(install.HOME, h.home, 'the rest of the environment stays')
    })
  })

  it('refuses the Local Build when there is none, and changes nothing when already there', async () => {
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      machine('0.15.0')
      await pkgAt(globalPkg(d), '0.15.0')
      const paths = resolvePaths(h.env)
      const none = await switchLocal(paths, d, 'local', h.env)
      assert.equal(none.ok, false)
      assert.match(none.message, /pnpm local/)
      const same = await switchLocal(paths, d, 'npm', h.env)
      assert.equal(same.ok, true)
      assert.equal(same.unchanged, true)
    })
  })
})

describe('a build must read the config before it goes live (ADR-0080)', () => {
  /** A build whose `sideby` prints `out` and exits with `code`, as an older build does on a newer config. */
  async function buildThat(dir: string, code: number, out: string): Promise<void> {
    await mkdir(join(dir, 'dist', 'src', 'cli'), { recursive: true })
    await writeFile(
      join(dir, 'dist', 'src', 'cli', 'main.js'),
      `process.stdout.write(${JSON.stringify(out)}); process.exit(${code})\n`,
    )
  }
  const oldError = `${JSON.stringify({ schemaVersion: 1, error: '/path/to/config.json: /claude/futureKey schema is false; see schemas/config.json', code: 'config' }, null, 2)}\n`

  it('says what a build that cannot read the config said, running it with the same HOME and config folder and no update check', async () => {
    await withFakeHome(async (h) => {
      await buildThat(h.path('bad'), 1, oldError)
      assert.equal(
        await configReadProblem(h.path('bad'), h.env),
        '/path/to/config.json: /claude/futureKey schema is false; see schemas/config.json',
      )
      await buildThat(h.path('good'), 0, '{"schemaVersion":1,"keys":[]}')
      assert.equal(await configReadProblem(h.path('good'), h.env), null)
      assert.match((await configReadProblem(h.path('missing'), h.env)) ?? '', /Cannot find module/)
    })
    await withFakeHome(async (h) => {
      const seen: { args: readonly string[]; env: Env }[] = []
      await configReadProblem(h.path('b'), h.env, async (_file, args, opts) => {
        seen.push({ args, env: opts.env })
        return { code: 0, output: '' }
      })
      assert.deepEqual(seen[0]?.args.slice(1), ['config', 'get', '--json'])
      assert.equal(seen[0]?.env.HOME, h.home)
      assert.equal(seen[0]?.env.XDG_CONFIG_HOME, h.env.XDG_CONFIG_HOME)
      assert.equal(seen[0]?.env.SIDEBY_NO_UPDATE_NOTIFIER, '1')
    })
  })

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
