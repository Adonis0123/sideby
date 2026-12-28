// Update Check, Update Notice, Install Method and Auto Update (spec §3.23, ADR-0021). The registry, the install
// command and the machine are replaced through bindUpdateDeps; nothing here reaches the network.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { MENUBAR_AGENT } from '../menubar/agent.ts'
import { autostartInstalled, PANEL_AGENT } from './autostart.ts'
import {
  applyOrcaPluginInstall,
  applyOrcaPluginUpdate,
  isOrcaPluginOutdated,
  linuxToWslUnc,
  ORCA_PLUGIN_KEY,
  ORCA_PLUGIN_UPDATE_COMMAND,
  openOrcaPlugin,
  orcaPluginInstallCommand,
  orcaPluginSourceMismatch,
  orcaPluginStatus,
  orcaPluginsDir,
  orcaPluginUpdatePlan,
  parseOrcaPluginUpdateOutput,
  previewOrcaPluginInstall,
  readInstalledOrcaPlugin,
  refreshOrcaPlugin,
  resolveOrcaCli,
  uninstallOrcaPlugin,
  wslUncToLinux,
} from './orca-plugin.ts'
import { resolvePaths } from './paths.ts'
import {
  afterCommandPlan,
  applyOrcaPluginOnly,
  applySkillOnly,
  applySkillUpdate,
  applyUpdate,
  autoPending,
  autostartRefreshed,
  autoUpdateBlocker,
  autoUpdateLine,
  backgroundCheck,
  bindUpdateDeps,
  checkDue,
  checksOff,
  checksOffWhy,
  compareVersions,
  installMethod,
  jsonNotice,
  markRunning,
  noticeLine,
  orcaPluginAutoPending,
  orcaPluginBehind,
  orcaPluginNoticeLine,
  planFrom,
  planUpdate,
  readUpdateCache,
  recordOrcaPluginOutcome,
  refreshUpdateCheck,
  runningSessions,
  sameLine,
  skillAutoPending,
  skillBehind,
  skillNoticeLine,
  skillUpdatePlan,
  type UpdateDeps,
  updateCommand,
  updateUpdateCache,
} from './update.ts'
import { packageVersion } from './version.ts'

const CURRENT = packageVersion()
const [maj, min] = CURRENT.split('.').map(Number) as [number, number]
const NEXT_MINOR = `${maj}.${min + 1}.0`
const NEXT_MAJOR = maj === 0 ? '1.0.0' : `${maj + 1}.0.0`

let unbind: (() => void) | null = null
afterEach(() => {
  unbind?.()
  unbind = null
})

/** A fake registry that answers `latest`, counting the requests and keeping the URLs asked for. */
function registry(latest: string | Error) {
  const urls: string[] = []
  const fetch = (async (url: string | URL) => {
    urls.push(String(url))
    if (latest instanceof Error) throw latest
    return new Response(JSON.stringify({ latest }), { status: 200 })
  }) as typeof globalThis.fetch
  return { urls, fetch }
}

interface Machine {
  execs: { file: string; args: readonly string[] }[]
  restarts: number[]
  appRefreshes: number
  autostartRefreshes: number
  /** The commands whose login item was refreshed, in order. */
  loginItems: string[]
}

function machine(h: FakeHome, over: Partial<UpdateDeps> & { latest?: string | Error } = {}): Machine {
  const m: Machine = { execs: [], restarts: [], appRefreshes: 0, autostartRefreshes: 0, loginItems: [] }
  const reg = registry(over.latest ?? NEXT_MINOR)
  unbind = bindUpdateDeps({
    fetch: reg.fetch,
    packageDir: async () => join(h.home, '.nvm/versions/node/v22/lib/node_modules/sideby'),
    writable: async () => true,
    alive: () => false,
    exec: async (file, args) => {
      m.execs.push({ file, args })
      return { code: 0, output: 'added 1 package\n' }
    },
    restartPanel: async (_env, port) => {
      m.restarts.push(port)
      return true
    },
    appInstalled: async () => false,
    refreshApp: async () => {
      m.appRefreshes++
      return true
    },
    // The login items these tests write are LaunchAgents, whatever system runs the tests.
    autostartInstalled: (home, command = 'autostart') =>
      autostartInstalled(home, command === 'menubar' ? MENUBAR_AGENT : PANEL_AGENT, { platform: 'darwin' }),
    refreshAutostart: async (_env, command = 'autostart') => {
      m.autostartRefreshes++
      m.loginItems.push(command)
      return true
    },
    ...over,
  })
  return m
}

const envWithChecks = (h: FakeHome) => {
  const { SIDEBY_NO_UPDATE_NOTIFIER: _off, ...env } = h.env
  return env
}

describe('autostartRefreshed', () => {
  it('counts only a refresh that says it changed the login item', () => {
    assert.equal(autostartRefreshed(0, '{"schemaVersion":1,"state":"on","changed":true}'), true)
    // Exit 0 also when nothing needed rewriting or the rewrite was refused.
    assert.equal(autostartRefreshed(0, '{"schemaVersion":1,"state":"on","changed":false}'), false)
    assert.equal(
      autostartRefreshed(0, '{"schemaVersion":1,"state":"stale","changed":false,"note":"blocked"}'),
      false,
    )
    assert.equal(autostartRefreshed(0, ''), false)
    assert.equal(autostartRefreshed(0, 'not json'), false)
    assert.equal(autostartRefreshed(1, '{"changed":true}'), false)
    assert.equal(autostartRefreshed(null, '{"changed":true}'), false)
  })
})

describe('versions', () => {
  it('compares versions with prereleases before their release', () => {
    assert.equal(compareVersions('0.12.0', '0.11.9'), 1)
    assert.equal(compareVersions('0.11.0', '0.11.0'), 0)
    assert.equal(compareVersions('1.0.0-rc.1', '1.0.0'), -1)
    assert.equal(compareVersions('v2.0.0', '1.9.9'), 1)
    assert.equal(compareVersions('latest', '1.0.0'), null)
    assert.equal(compareVersions('1.0.0-beta.10', '1.0.0-beta.2'), 1)
    assert.equal(compareVersions('1.0.0-alpha', '1.0.0-alpha.1'), -1)
    // Build metadata outside semver's characters (a terminal escape, say) is not a version.
    assert.equal(compareVersions('1.0.0+\u001b]8;;x\u0007', '0.1.0'), null)
  })
  it('keeps Auto Update on one major version', () => {
    assert.equal(sameLine('0.11.0', '0.12.3'), true, 'sameLine: 0.x minor')
    assert.equal(sameLine('0.11.0', '1.0.0'), false, 'sameLine: 0.x to 1.0')
    assert.equal(sameLine('1.2.0', '1.9.0'), true, 'sameLine: 1.x minor')
    assert.equal(sameLine('1.2.0', '2.0.0'), false, 'sameLine: next major')
    assert.equal(sameLine('0.0.3', '0.0.4'), true, 'sameLine: 0.0.x patch')
  })
})

describe('switches', () => {
  it('turns checks off with either variable, the config, CI or a Local Build, and gives each reason a code', () => {
    assert.equal(checksOff({}, {}), null)
    assert.match(checksOff({ NO_UPDATE_NOTIFIER: '1' }, {}) ?? '', /NO_UPDATE_NOTIFIER/)
    assert.match(checksOff({ SIDEBY_NO_UPDATE_NOTIFIER: 'true' }, {}) ?? '', /SIDEBY_NO_UPDATE_NOTIFIER/)
    assert.match(checksOff({}, { update: { check: false } }) ?? '', /update\.check/)
    assert.match(checksOff({ CI: 'true' }, {}) ?? '', /CI/)
    assert.equal(checksOff({ CI: 'false', NO_UPDATE_NOTIFIER: '0' }, {}), null)
    assert.match(
      checksOff({}, { update: { check: true, auto: true } }, true) ?? '',
      /local build/,
      'local build',
    )
    assert.equal(checksOff({}, {}, false), null, 'not a local build')
    assert.deepEqual(checksOffWhy({}, {}, true), {
      code: 'local-build',
      text: 'this is a local build (pnpm local)',
    })
    assert.equal(checksOffWhy({ NO_UPDATE_NOTIFIER: '1' }, {}, false)?.code, 'env', 'code: env')
    assert.equal(checksOffWhy({}, { update: { check: false } }, false)?.code, 'config', 'code: config')
    assert.equal(checksOffWhy({ CI: 'true' }, {}, false)?.code, 'ci', 'code: ci')
  })
})

describe('the _notice of --json outputs', () => {
  const SKILL = 'npx skills add Adonis0123/sideby -g'
  it('names a newer version and a skill for another version, and says nothing when all is current or checks are off', () => {
    const n = jsonNotice({ latest: '0.14.0' }, '0.13.0', {}, {}, ['0.12.1', '0.13.0'], SKILL)
    assert.deepEqual(n?.update && [n.update.current, n.update.latest, n.update.command], [
      '0.13.0',
      '0.14.0',
      'sideby update',
    ])
    assert.deepEqual(n?.skill && [n.skill.installed, n.skill.command], ['0.12.1', SKILL])
    assert.equal(jsonNotice({ latest: '0.14.0' }, '0.13.0', {}, {}, [null], SKILL)?.skill?.installed, null)
    assert.equal(jsonNotice({ latest: '0.13.0' }, '0.13.0', {}, {}, ['0.13.0'], SKILL), null)
    assert.equal(jsonNotice({}, '0.13.0', {}, {}, [], SKILL), null)
    assert.equal(
      jsonNotice({ latest: '0.14.0' }, '0.13.0', {}, { SIDEBY_NO_UPDATE_NOTIFIER: '1' }, ['0.1.0'], SKILL),
      null,
    )
    assert.equal(
      jsonNotice({ latest: '0.14.0' }, '0.13.0', { update: { check: false } }, {}, [], SKILL),
      null,
    )
    assert.equal(jsonNotice({ latest: '0.14.0' }, '0.13.0', {}, { CI: 'true' }, [], SKILL), null)
  })
})

describe('the notice', () => {
  const now = new Date('2026-10-16T12:00:00Z')
  it('says a newer version exists once per version per day', () => {
    assert.equal(noticeLine({ latest: CURRENT }, CURRENT, now), null)
    const line = noticeLine({ latest: NEXT_MINOR }, CURRENT, now)
    assert.ok(line?.includes(NEXT_MINOR) && line.includes('sideby update'))
    const at = new Date(now.getTime() - 3600_000).toISOString()
    assert.equal(
      noticeLine({ latest: NEXT_MINOR, notified: { version: NEXT_MINOR, at } }, CURRENT, now),
      null,
    )
    const old = new Date(now.getTime() - 25 * 3600_000).toISOString()
    assert.ok(noticeLine({ latest: NEXT_MINOR, notified: { version: NEXT_MINOR, at: old } }, CURRENT, now))
    // A newer version than the one already announced is said at once.
    assert.ok(noticeLine({ latest: '9.0.0', notified: { version: NEXT_MINOR, at } }, CURRENT, now))
  })
  it('says the result of an Auto Update until it was shown', () => {
    const auto = { from: '0.11.0', to: '0.12.0', at: now.toISOString(), ok: true, message: '' }
    assert.match(autoUpdateLine({ auto }) ?? '', /updated itself from 0\.11\.0 to 0\.12\.0/)
    assert.equal(autoUpdateLine({ auto: { ...auto, shown: true } }), null)
    assert.match(
      autoUpdateLine({ auto: { ...auto, ok: false, message: 'npm failed' } }) ?? '',
      /could not.*npm failed/,
    )
  })
})

describe('Install Method', () => {
  const at = (dir: string, writable = true) => {
    unbind?.()
    unbind = bindUpdateDeps({ packageDir: async () => dir, writable: async () => writable })
  }
  it('tells each install apart (a Local Build by its build file, Volta, an unwritable bin folder) and runs only the ones it may', async () => {
    at('/u/.nvm/versions/node/v22/lib/node_modules/sideby')
    const npm = await installMethod({})
    assert.deepEqual([npm.kind, npm.canUpdate, npm.prefix], ['npm', true, '/u/.nvm/versions/node/v22'])
    assert.deepEqual(updateCommand(npm, '0.12.0').run, {
      file: 'npm',
      args: ['install', '-g', '--prefix', '/u/.nvm/versions/node/v22', 'sideby@0.12.0'],
    })
    at('/usr/local/lib/node_modules/sideby', false)
    const root = await installMethod({})
    assert.equal(root.canUpdate, false)
    assert.match(root.reason ?? '', /not writable/)
    assert.equal(updateCommand(root, '0.12.0').run, undefined)
    assert.equal(updateCommand(root, '0.12.0').text, 'npm install -g sideby@0.12.0')
    assert.equal(root.reasonCode, 'not-writable', 'unwritable package folder')
    assert.match(root.reasonAt ?? '', /lib\/node_modules/, 'unwritable package folder')
    at('/u/Library/pnpm/global/5/.pnpm/sideby@0.11.0/node_modules/sideby')
    assert.equal((await installMethod({})).kind, 'pnpm')
    at('/u/.bun/install/global/node_modules/sideby')
    assert.equal((await installMethod({})).kind, 'bun')
    at('/u/.npm/_npx/0aed/node_modules/sideby')
    const npx = await installMethod({})
    assert.deepEqual([npx.kind, npx.canUpdate], ['npx', false])
    at('/u/work/app/node_modules/sideby')
    assert.equal((await installMethod({})).kind, 'project')
    at('/u/coding/sideby')
    assert.equal((await installMethod({})).kind, 'source', 'source checkout')
    await withFakeHome(async (h) => {
      const pkg = h.path('.local/share/sideby-dev/pkg')
      await mkdir(join(pkg, 'dist'), { recursive: true })
      await writeFile(
        join(pkg, 'dist', 'build.json'),
        JSON.stringify({ id: 'x', local: true, commit: 'abc1234', dirty: true }),
      )
      at(pkg)
      const local = await installMethod({})
      assert.deepEqual([local.kind, local.canUpdate], ['local', false])
      assert.match(local.reason ?? '', /pnpm local --off/)
      assert.deepEqual(updateCommand(local, '0.13.0'), { text: 'pnpm local --off' })
      // A published build file has no `local`: the path decides as before.
      await writeFile(join(pkg, 'dist', 'build.json'), JSON.stringify({ id: 'x' }))
      assert.equal((await installMethod({})).kind, 'source', 'published build file: the path decides')
    })
    at('/u/.volta/tools/image/packages/sideby/lib/node_modules/sideby')
    const volta = await installMethod({})
    assert.deepEqual(
      [volta.kind, volta.canUpdate, updateCommand(volta, '0.12.0').text],
      ['volta', false, 'volta install sideby@0.12.0'],
      'volta',
    )
    assert.equal(volta.reasonCode, 'volta', 'volta')
    unbind?.()
    unbind = bindUpdateDeps({
      packageDir: async () => '/u/lib/node_modules/sideby',
      writable: async (d) => !d.endsWith('/bin'),
    })
    const binLocked = await installMethod({})
    assert.equal(binLocked.canUpdate, false, 'npm bin folder not writable')
    assert.match(binLocked.reason ?? '', /\/u\/bin is not writable/, 'npm bin folder not writable')
  })
})

describe('the check', () => {
  it('asks the registry once and keeps the answer; a failure keeps the old one and backs off for an hour; a day later it is due again', async () => {
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      const reg = registry('0.99.0')
      unbind = bindUpdateDeps({ fetch: reg.fetch })
      const c = await refreshUpdateCheck(paths, {
        ...h.env,
        SIDEBY_UPDATE_REGISTRY: 'https://mirror.test/npm/',
      })
      assert.equal(c.latest, '0.99.0')
      assert.deepEqual(reg.urls, ['https://mirror.test/npm/-/package/sideby/dist-tags'])
      unbind()
      unbind = bindUpdateDeps({ fetch: registry(new Error('offline')).fetch })
      assert.equal((await refreshUpdateCheck(paths, h.env)).latest, '0.99.0')
      const raw = JSON.parse(await readFile(join(paths.stateDir, 'update.json'), 'utf8')) as object
      assert.deepEqual(Object.keys(raw).sort(), ['checkedAt', 'latest', 'triedAt'])
    })
    const now = new Date('2026-10-16T12:00:00Z')
    assert.equal(checkDue({}, now), true, 'due: no check yet')
    assert.equal(
      checkDue({ checkedAt: new Date(now.getTime() - 3600_000).toISOString() }, now),
      false,
      'due: an hour ago',
    )
    assert.equal(
      checkDue({ checkedAt: new Date(now.getTime() - 25 * 3600_000).toISOString() }, now),
      true,
      'due: a day ago',
    )
    assert.equal(checkDue({ checkedAt: 'garbage' }, now), true, 'due: garbage')
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      unbind?.()
      unbind = bindUpdateDeps({ fetch: registry(new Error('offline')).fetch, now: () => now })
      const c = await refreshUpdateCheck(paths, h.env)
      assert.equal(c.triedAt, now.toISOString(), 'backoff: the failed try is kept')
      await updateUpdateCache(paths, { notified: { version: '9.9.9', at: now.toISOString() } })
      const again = await readUpdateCache(paths)
      assert.equal(checkDue(again, new Date(now.getTime() + 30 * 60_000)), false, 'backoff: within the hour')
      assert.equal(checkDue(again, new Date(now.getTime() + 61 * 60_000)), true, 'backoff: after the hour')
    })
  })
  it('reads a broken cache as empty', async () => {
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      await h.write('.local/state/sideby/update.json', '{nope')
      assert.deepEqual(await readUpdateCache(paths), {}, 'a broken cache reads as empty')
    })
  })
})

describe('running sessions', () => {
  it('records a running Host and forgets ended ones', async () => {
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      const live = new Set([4242])
      unbind = bindUpdateDeps({ alive: (pid) => live.has(pid) })
      const done = await markRunning(paths, 4242)
      await markRunning(paths, 999)
      assert.deepEqual(await runningSessions(paths), [4242])
      await done()
      assert.deepEqual(await runningSessions(paths), [])
    })
  })
})

describe('Update and Auto Update', () => {
  const skill = (v: string) => `---\nname: sideby\nmetadata:\n  version: ${v}\n---\n`
  it('brings an installed sideby skill along: the CLI first, then skills update, keeping its agents', async () => {
    await withFakeHome(async (h) => {
      await h.write('.agents/skills/sideby/SKILL.md', skill(CURRENT))
      const m = machine(h)
      const plan = await planUpdate(resolvePaths(h.env), envWithChecks(h))
      assert.deepEqual(plan.skill && [plan.skill.installed, plan.skill.outdated, plan.skill.canRun], [
        [CURRENT],
        true,
        true,
      ])
      const r = await applyUpdate(resolvePaths(h.env), plan, h.env)
      assert.deepEqual(
        m.execs.map((e) => e.file),
        ['npm', 'npx'],
      )
      assert.equal(
        m.execs[1] && [m.execs[1].file, ...m.execs[1].args].join(' '),
        'npx -y skills update sideby -g -y',
      )
      assert.equal(r.skillUpdated, true)
    })
    await withFakeHome(async (h) => {
      await h.write('.agents/skills/sideby/SKILL.md', skill(CURRENT))
      unbind?.()
      const m = machine(h)
      await backgroundCheck(
        resolvePaths(h.env),
        envWithChecks(h),
        { update: { auto: true } },
        async () => null,
      )
      assert.deepEqual(
        m.execs.map((e) => e.file),
        ['npm', 'npx'],
        'an Auto Update brings the skill along',
      )
    })
  })
  it('leaves a skill alone in a git repository unless the skills tool installed it there, and says where to update it', async () => {
    await withFakeHome(async (h) => {
      await h.write('.agents/skills/sideby/SKILL.md', skill('0.1.0'))
      await mkdir(h.path('.agents/.git'), { recursive: true })
      const m = machine(h)
      const plan = await planUpdate(resolvePaths(h.env), envWithChecks(h))
      assert.deepEqual(plan.skill && [plan.skill.outdated, plan.skill.canRun], [true, false])
      assert.match(plan.skill?.reason ?? '', /git repository ~\/\.agents/)
      const r = await applyUpdate(resolvePaths(h.env), plan, h.env)
      assert.equal(m.execs.length, 1, 'only the CLI install ran')
      assert.equal(r.skillUpdated, undefined)
    })
    const lock = (source: string) =>
      JSON.stringify({ version: 3, skills: { sideby: { source, sourceType: 'github' } } })
    await withFakeHome(async (h) => {
      await h.write('.agents/skills/sideby/SKILL.md', skill('0.1.0'))
      await mkdir(h.path('.agents/.git'), { recursive: true })
      await h.write('.agents/.skill-lock.json', lock('Adonis0123/sideby'))
      const ours = await skillUpdatePlan(h.home, CURRENT)
      assert.deepEqual(
        ours && [ours.canRun, ours.reasonCode],
        [true, undefined],
        'the skills tool installed it',
      )
      await h.write('.agents/.skill-lock.json', lock('someone/else'))
      const theirs = await skillUpdatePlan(h.home, CURRENT)
      assert.deepEqual(
        theirs && [theirs.canRun, theirs.reasonCode, theirs.reasonAt, theirs.command],
        [false, 'skill-in-git', '~/.agents', 'npx skills update sideby -g'],
        'another source installed it',
      )
    })
  })
  it('calls a skill outdated only when it is behind this sideby, and runs nothing for none or a current one', async () => {
    await withFakeHome(async (h) => {
      await h.write('.agents/skills/sideby/SKILL.md', skill('99.0.0'))
      const plan = await skillUpdatePlan(h.home, CURRENT)
      assert.equal(plan?.outdated, false, 'newer skill')
      assert.equal(plan && skillBehind(plan, CURRENT), null, 'newer skill')
      await h.write('.claude/skills/sideby/SKILL.md', skill('0.0.1'))
      const both = await skillUpdatePlan(h.home, CURRENT)
      assert.equal(both?.outdated, true, 'one older skill')
      assert.equal(both && skillBehind(both, CURRENT)?.installed, '0.0.1', 'names the older one')
    })
    await withFakeHome(async (h) => {
      machine(h)
      assert.equal((await planUpdate(resolvePaths(h.env), envWithChecks(h))).skill, undefined, 'no skill')
      await h.write('.agents/skills/sideby/SKILL.md', skill(CURRENT))
      const m = machine(h, { latest: CURRENT })
      const plan = await planUpdate(resolvePaths(h.env), envWithChecks(h))
      assert.equal(plan.skill?.outdated, false, 'current skill')
      assert.equal(await applySkillUpdate(plan.skill, h.env), null, 'current skill')
      assert.equal(m.execs.length, 0, 'current skill')
    })
  })
  it('leaves the skill to the new code in the background for the Panel, so its answer comes before a reload', async () => {
    await withFakeHome(async (h) => {
      await h.write('.agents/skills/sideby/SKILL.md', skill(CURRENT))
      const started: string[] = []
      const m = machine(h, {
        startDetached: async (file, args) => {
          started.push([file, ...args].join(' '))
          return true
        },
      })
      const plan = await planUpdate(resolvePaths(h.env), envWithChecks(h))
      const r = await applyUpdate(resolvePaths(h.env), plan, h.env, { skillSync: 'background' })
      assert.deepEqual(
        m.execs.map((e) => e.file),
        ['npm'],
      )
      assert.deepEqual([r.ok, r.skillUpdated, r.skillSyncStarted], [true, undefined, true])
      assert.deepEqual(started, ['sideby update --skill --yes'])
      // The lock is free by then, so the started `sideby update --skill --yes` can take it.
      assert.equal(existsSync(join(resolvePaths(h.env).stateDir, 'update-install.lock')), false)
      // A failed install starts nothing.
      unbind?.()
      machine(h, {
        exec: async () => ({ code: 1, output: '' }),
        startDetached: async (file, args) => {
          started.push([file, ...args].join(' '))
          return true
        },
      })
      const failed = await applyUpdate(resolvePaths(h.env), plan, h.env, { skillSync: 'background' })
      assert.deepEqual([failed.ok, failed.skillSyncStarted], [false, undefined])
      assert.equal(started.length, 1)
    })
  })
  it('restarts the background Panel last, after the app, the login item and the skill (after-install.ts)', async () => {
    await withFakeHome(async (h) => {
      await h.write('.agents/skills/sideby/SKILL.md', skill(CURRENT))
      await h.write(
        'Library/LaunchAgents/dev.sideby.panel.plist',
        '<!-- Written by `sideby autostart`: … -->\n',
        0o644,
      )
      const lock = join(resolvePaths(h.env).stateDir, 'update-install.lock')
      for (const skillSync of ['wait', 'background'] as const) {
        const calls: string[] = []
        unbind?.()
        machine(h, {
          exec: async (file) => {
            calls.push(`${file}${existsSync(lock) ? ' (locked)' : ''}`)
            return { code: 0, output: '' }
          },
          appInstalled: async () => true,
          refreshApp: async () => {
            calls.push('app')
            return true
          },
          refreshAutostart: async () => {
            calls.push('autostart')
            return true
          },
          startDetached: async (file, args) => {
            calls.push(`${[file, ...args].join(' ')}${existsSync(lock) ? ' (locked)' : ''}`)
            return true
          },
          restartPanel: async () => {
            calls.push('panel')
            return true
          },
        })
        const plan = await planUpdate(resolvePaths(h.env), envWithChecks(h))
        const r = await applyUpdate(resolvePaths(h.env), plan, h.env, {
          skillSync,
          panelPort: async () => 17420,
        })
        assert.equal(r.ok, true)
        assert.deepEqual(
          calls,
          skillSync === 'wait'
            ? // In place, the skill keeps the lock: one install at a time.
              ['npm (locked)', 'app', 'autostart', 'npx (locked)', 'panel']
            : // On its own, it starts once the lock is free, since the new process takes it itself.
              ['npm (locked)', 'app', 'autostart', 'sideby update --skill --yes', 'panel'],
        )
        assert.deepEqual([r.restartedPanel, r.refreshedApp, r.refreshedAutostart], [true, true, true])
      }
    })
  })
  it('reports a skill the skills tool did not find as not updated, though the tool exits 0', async () => {
    await withFakeHome(async (h) => {
      await h.write('.agents/skills/sideby/SKILL.md', skill(CURRENT))
      // What `skills update` prints when its install record does not list the skill.
      const output = 'No installed skills found matching: sideby\n'
      machine(h, {
        exec: async (file, _args, opts) => {
          if (file !== 'npx') return { code: 0, output: '' }
          opts.onOutput?.(output)
          return { code: 0, output }
        },
      })
      const plan = await planUpdate(resolvePaths(h.env), envWithChecks(h))
      const r = await applyUpdate(resolvePaths(h.env), plan, h.env)
      assert.deepEqual([r.ok, r.skillUpdated], [true, false])
      assert.match(r.skillMessage ?? '', /run `npx skills add Adonis0123\/sideby -g`/)
      // The same answer for the skill alone, with the output streamed to the caller.
      const shown: string[] = []
      const alone = await applySkillOnly(resolvePaths(h.env), plan.skill, h.env, (t) => shown.push(t))
      assert.deepEqual([alone?.ok, alone?.message], [false, r.skillMessage])
      assert.deepEqual(shown, [output])
    })
  })

  it('runs the command, then restarts a running Panel and rewrites an installed desktop app; a failed refresh keeps the Update, a failed install restarts nothing', async () => {
    await withFakeHome(async (h) => {
      const m = machine(h)
      const plan = planFrom(await installMethod(h.env), CURRENT, NEXT_MINOR)
      const r = await applyUpdate(resolvePaths(h.env), plan, h.env, { panelPort: async () => 17420 })
      assert.equal(r.ok, true)
      assert.equal(m.execs[0]?.file, 'npm')
      assert.deepEqual(m.restarts, [17420])
      assert.equal(r.restartedPanel, true)
      assert.deepEqual(
        [r.refreshedApp, m.appRefreshes],
        [false, 0],
        'no desktop app installed: nothing to refresh',
      )
    })
    await withFakeHome(async (h) => {
      unbind?.()
      const homes: string[] = []
      const m = machine(h, {
        appInstalled: async (home) => {
          homes.push(home)
          return true
        },
      })
      const plan = planFrom(await installMethod(h.env), CURRENT, NEXT_MINOR)
      const r = await applyUpdate(resolvePaths(h.env), plan, h.env)
      assert.equal(r.ok, true)
      assert.deepEqual([r.refreshedApp, m.appRefreshes, homes], [true, 1, [h.home]], 'installed desktop app')
    })
    await withFakeHome(async (h) => {
      for (const refreshApp of [
        async () => false,
        async () => Promise.reject(new Error('spawn sideby ENOENT')),
      ]) {
        unbind?.()
        machine(h, { appInstalled: async () => true, refreshApp })
        const plan = planFrom(await installMethod(h.env), CURRENT, NEXT_MINOR)
        const r = await applyUpdate(resolvePaths(h.env), plan, h.env)
        assert.deepEqual(
          [r.ok, r.code, r.refreshedApp],
          [true, 0, false],
          'a failed app refresh keeps the Update',
        )
        assert.match(r.message, /^updated sideby from/, 'a failed app refresh keeps the Update')
      }
    })
    await withFakeHome(async (h) => {
      unbind?.()
      const m = machine(h, {
        exec: async () => ({ code: 243, output: 'EACCES' }),
        appInstalled: async () => true,
      })
      const plan = planFrom(await installMethod(h.env), CURRENT, NEXT_MINOR)
      const r = await applyUpdate(resolvePaths(h.env), plan, h.env, { panelPort: async () => 17420 })
      assert.equal(r.ok, false, 'failed install')
      assert.match(r.message, /exit 243/, 'failed install')
      assert.deepEqual(m.restarts, [], 'failed install restarts nothing')
      assert.deepEqual([r.refreshedApp, m.appRefreshes], [false, 0], 'failed install refreshes nothing')
    })
  })
  it('points an existing login item at the new code, and creates none (spec §3.29)', async () => {
    await withFakeHome(async (h) => {
      const m = machine(h)
      const plan = planFrom(await installMethod(h.env), CURRENT, NEXT_MINOR)
      const none = await applyUpdate(resolvePaths(h.env), plan, h.env)
      assert.deepEqual([none.refreshedAutostart, m.autostartRefreshes], [undefined, 0])
      await h.write(
        'Library/LaunchAgents/dev.sideby.panel.plist',
        '<!-- Written by `sideby autostart`: … -->\n',
        0o644,
      )
      const r = await applyUpdate(resolvePaths(h.env), plan, h.env)
      assert.deepEqual([r.refreshedAutostart, m.autostartRefreshes], [true, 1])
      // The menu bar item's login item (spec §3.31) is refreshed too, only where it exists, and not reported.
      await h.write(
        'Library/LaunchAgents/dev.sideby.menubar.plist',
        '<!-- Written by `sideby menubar`: … -->\n',
        0o644,
      )
      const both = await applyUpdate(resolvePaths(h.env), plan, h.env)
      assert.equal(both.refreshedAutostart, true)
      assert.deepEqual(m.loginItems, ['autostart', 'autostart', 'menubar'])
    })
  })
  it('names what blocks an Auto Update', async () => {
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      machine(h, { alive: () => true })
      const method = await installMethod(h.env)
      assert.match((await autoUpdateBlocker(paths, planFrom(method, CURRENT, CURRENT))) ?? '', /up to date/)
      assert.match(
        (await autoUpdateBlocker(paths, planFrom(method, CURRENT, NEXT_MAJOR))) ?? '',
        /new major version/,
      )
      assert.equal(await autoUpdateBlocker(paths, planFrom(method, CURRENT, NEXT_MINOR)), null)
      await markRunning(paths, 4242)
      assert.match((await autoUpdateBlocker(paths, planFrom(method, CURRENT, NEXT_MINOR))) ?? '', /pid 4242/)
    })
  })
  it('the background check installs only with update.auto, never while checks are off nor a major version, and says so once', async () => {
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      const env = envWithChecks(h)
      const m = machine(h)
      await backgroundCheck(paths, env, {}, async () => null)
      assert.equal(m.execs.length, 0)
      assert.equal((await readUpdateCache(paths)).latest, NEXT_MINOR)
      await writeFile(join(paths.stateDir, 'update.json'), '{}')
      await backgroundCheck(paths, env, { update: { auto: true } }, async () => 17420)
      assert.equal(m.execs.length, 1)
      assert.deepEqual(m.restarts, [17420])
      const cache = await readUpdateCache(paths)
      assert.equal(cache.auto?.ok, true)
      assert.equal(cache.auto?.to, NEXT_MINOR)
      await updateUpdateCache(paths, { auto: { ...cache.auto!, shown: true } })
      assert.equal(autoUpdateLine(await readUpdateCache(paths)), null)
    })
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      unbind?.()
      const off = machine(h)
      await backgroundCheck(paths, h.env, { update: { auto: true } }, async () => null)
      assert.equal(off.execs.length, 0)
      assert.deepEqual(await readUpdateCache(paths), {})
      unbind?.()
      const major = machine(h, { latest: NEXT_MAJOR })
      await backgroundCheck(paths, envWithChecks(h), { update: { auto: true } }, async () => null)
      assert.equal(major.execs.length, 0)
      const after = await readUpdateCache(paths)
      assert.equal(after.latest, NEXT_MAJOR)
      // Said once, and not looked at again for a day.
      assert.match(autoUpdateLine(after) ?? '', /new major version/)
      assert.equal(
        autoPending(after, CURRENT, { update: { auto: true } }, new Date(Date.now() + 2 * 3600_000)),
        false,
      )
    })
  })
})

describe('hardening round 1', () => {
  const now = new Date('2026-10-16T12:00:00Z')
  const hoursAgo = (n: number) => new Date(now.getTime() - n * 3600_000).toISOString()

  it('keeps an Auto Update pending until it is tried, looks again within the hour while it waits, retries a failure a day later', () => {
    const on = { update: { auto: true } }
    const base = { latest: NEXT_MINOR, checkedAt: hoursAgo(1) }
    assert.equal(autoPending(base, CURRENT, {}, now), false)
    assert.equal(autoPending(base, CURRENT, on, now), true)
    assert.equal(autoPending({ ...base, autoTriedAt: hoursAgo(0.5) }, CURRENT, on, now), false)
    const failed = { from: CURRENT, to: NEXT_MINOR, ok: false, message: 'x' }
    assert.equal(autoPending({ ...base, auto: { ...failed, at: hoursAgo(2) } }, CURRENT, on, now), false)
    assert.equal(autoPending({ ...base, auto: { ...failed, at: hoursAgo(25) } }, CURRENT, on, now), true)
    assert.equal(
      autoPending({ ...base, auto: { ...failed, ok: true, at: hoursAgo(25) } }, CURRENT, on, now),
      false,
    )
  })

  it('plans what to print after a command (a newer version, an Auto Update, a skill behind this version) and marks only what it printed', () => {
    const auto = { from: CURRENT, to: NEXT_MINOR, at: hoursAgo(1), ok: true, message: '' }
    const cache = { latest: NEXT_MINOR, checkedAt: hoursAgo(1), auto }
    const p = afterCommandPlan(cache, CURRENT, {}, {}, now)
    assert.equal(p.lines.length, 2)
    assert.equal(p.startCheck, false)
    // Another process wrote a newer Auto Update meanwhile: it stays to be said.
    const newer = { ...auto, at: now.toISOString() }
    const rec = p.record!({ ...cache, auto: newer })
    assert.equal(rec.auto, undefined)
    assert.equal(rec.notified?.version, NEXT_MINOR)
    assert.equal(p.record!(cache).auto?.shown, true)
    // Off: nothing printed and nothing started.
    assert.deepEqual(afterCommandPlan(cache, CURRENT, {}, { NO_UPDATE_NOTIFIER: '1' }, now), {
      lines: [],
      record: null,
      startCheck: false,
    })
    // A Panel ran today's check: the CLI still starts the background check while an Auto Update is pending.
    assert.equal(
      afterCommandPlan(
        { latest: NEXT_MINOR, checkedAt: hoursAgo(1) },
        CURRENT,
        { update: { auto: true } },
        {},
        now,
      ).startCheck,
      true,
    )
    const behind = skillBehind({ installed: ['0.1.0'], outdated: true, command: '', canRun: true }, CURRENT)
    assert.deepEqual(behind, { installed: '0.1.0', canRun: true })
    assert.equal(
      skillBehind({ installed: [CURRENT], outdated: false, command: '', canRun: true }, CURRENT),
      null,
    )
    const sp = afterCommandPlan(
      { latest: CURRENT, checkedAt: now.toISOString() },
      CURRENT,
      {},
      {},
      now,
      behind,
    )
    assert.deepEqual(sp.lines, [
      `the sideby skill agents read is for 0.1.0 (this sideby is ${CURRENT}) · run \`sideby update\``,
    ])
    const seen = { latest: CURRENT, checkedAt: now.toISOString(), ...sp.record!({}) }
    assert.equal(skillNoticeLine(seen, CURRENT, {}, behind, now), null)
    // Auto Update on: no line, and the background check is started to bring it along.
    const a = afterCommandPlan(
      { latest: CURRENT, checkedAt: now.toISOString() },
      CURRENT,
      { update: { auto: true } },
      {},
      now,
      behind,
    )
    assert.deepEqual([a.lines, a.startCheck], [[], true])
    // A skill sideby may not update is still said with Auto Update on.
    assert.notEqual(
      skillNoticeLine({}, CURRENT, { update: { auto: true } }, { installed: '0.1.0', canRun: false }, now),
      null,
    )
    // A newer CLI's notice leads to `sideby update`, which brings the skill along: one line, not two.
    const n = afterCommandPlan(
      { latest: NEXT_MINOR, checkedAt: now.toISOString() },
      CURRENT,
      {},
      {},
      now,
      behind,
    )
    assert.equal(n.lines.length, 1)
    assert.match(n.lines[0]!, /is available/)
  })

  it('runs one Update at a time and never breaks a lock its live owner still holds', async () => {
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      let release: (() => void) | undefined
      const m = machine(h, {
        alive: (pid) => pid === process.pid,
        exec: (file, args) => {
          m.execs.push({ file, args })
          return new Promise((r) => {
            release = () => r({ code: 0, output: '' })
          })
        },
      })
      const plan = planFrom(await installMethod(h.env), CURRENT, NEXT_MINOR)
      const first = applyUpdate(paths, plan, h.env)
      while (!release) await new Promise((r) => setTimeout(r, 5))
      const second = await applyUpdate(paths, plan, h.env)
      assert.deepEqual([second.ok, second.busy], [false, true])
      release()
      assert.equal((await first).ok, true)
      assert.equal(m.execs.length, 1)
      // A lock its live pid stopped touching (a Portal worker thread ended mid-install) is taken over.
      unbind?.()
      machine(h, { alive: (pid) => pid === process.pid })
      const lock = join(paths.stateDir, 'update-install.lock')
      await writeFile(lock, `${process.pid} ${Date.now()}`)
      assert.equal((await applyUpdate(paths, plan, h.env)).busy, true)
      const old = new Date(Date.now() - 3 * 60 * 1000)
      await utimes(lock, old, old)
      assert.equal((await applyUpdate(paths, plan, h.env)).ok, true)
      // A lock left by a process that ended is taken over.
      await writeFile(join(paths.stateDir, 'update-install.lock'), `999999 ${Date.now()}`)
      unbind?.()
      machine(h, { alive: () => false })
      assert.equal((await applyUpdate(paths, plan, h.env)).ok, true)
    })
  })

  it('installs from the registry it checked, without showing its password, and refuses other protocols', async () => {
    unbind = bindUpdateDeps({
      packageDir: async () => '/u/lib/node_modules/sideby',
      writable: async () => true,
    })
    const method = await installMethod({})
    const env = { SIDEBY_UPDATE_REGISTRY: 'https://me:secret@mirror.test/npm/' }
    const cmd = updateCommand(method, '0.12.0', env)
    assert.deepEqual(cmd.run?.args, [
      'install',
      '-g',
      '--prefix',
      '/u',
      '--registry',
      'https://me:secret@mirror.test/npm',
      'sideby@0.12.0',
    ])
    assert.equal(cmd.text, 'npm install -g sideby@0.12.0 --registry https://mirror.test/npm')
    assert.doesNotMatch(cmd.text, /secret/)
    assert.throws(
      () => updateCommand(method, '0.12.0', { SIDEBY_UPDATE_REGISTRY: 'file:///tmp' }),
      /http or https/,
    )
  })
})

describe('the skill is part of the version (spec §3.23)', () => {
  const skill = (v: string) => `---\nname: sideby\nmetadata:\n  version: ${v}\n---\n`
  const now = new Date('2026-10-17T12:00:00Z')
  const auto = { update: { auto: true } }

  it('with Auto Update on and the CLI current, brings a skill behind it up to date alone, once; never while a newer CLI waits', async () => {
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      await h.write('.agents/skills/sideby/SKILL.md', skill('0.1.0'))
      const m = machine(h, { latest: CURRENT })
      await backgroundCheck(paths, envWithChecks(h), {}, async () => null)
      assert.equal(m.execs.length, 0, 'not without update.auto')
      await backgroundCheck(paths, envWithChecks(h), auto, async () => null)
      assert.deepEqual(
        m.execs.map((e) => [e.file, ...e.args].join(' ')),
        ['npx -y skills update sideby -g -y'],
      )
      const cache = await readUpdateCache(paths)
      assert.deepEqual(cache.skillAuto && [cache.skillAuto.to, cache.skillAuto.ok], [CURRENT, true])
      // The fake skills tool changed nothing, but this version was tried: it is not tried again.
      await backgroundCheck(paths, envWithChecks(h), auto, async () => null)
      assert.equal(m.execs.length, 1)
      const p = afterCommandPlan(cache, CURRENT, auto, envWithChecks(h), now)
      assert.match(p.lines.join('\n'), /updated the sideby skill agents read/)
      assert.equal(p.record!(cache).skillAuto?.shown, true)
    })
    await withFakeHome(async (h) => {
      await h.write('.agents/skills/sideby/SKILL.md', skill('0.1.0'))
      unbind?.()
      const m = machine(h, { latest: NEXT_MAJOR })
      await backgroundCheck(resolvePaths(h.env), envWithChecks(h), auto, async () => null)
      assert.equal(m.execs.length, 0, 'a newer CLI waits')
      const behind = { installed: '0.1.0', canRun: true }
      assert.equal(
        skillAutoPending({ latest: NEXT_MAJOR }, CURRENT, auto, behind, now),
        false,
        'a newer CLI waits',
      )
      assert.equal(
        skillAutoPending({ latest: CURRENT }, CURRENT, auto, behind, now),
        true,
        'the CLI is current',
      )
      // A failed try waits a day.
      const failed = { to: CURRENT, at: now.toISOString(), ok: false, message: 'x' }
      assert.equal(
        skillAutoPending({ skillAuto: failed }, CURRENT, auto, behind, now),
        false,
        'failed try today',
      )
      assert.equal(
        skillAutoPending(
          { skillAuto: failed },
          CURRENT,
          auto,
          behind,
          new Date(now.getTime() + 25 * 3600_000),
        ),
        true,
      )
    })
    await withFakeHome(async (h) => {
      const env = { ...h.env, XDG_CONFIG_HOME: h.path('.config') }
      assert.equal(orcaPluginsDir(h.home, env, 'linux'), h.path('.config/orca/plugins'))
      assert.equal(
        orcaPluginsDir(h.home, { ...env, ORCA_USER_DATA_PATH: h.path('custom-orca') }, 'linux'),
        h.path('custom-orca/plugins'),
      )
      const binDir = h.path('bin')
      await mkdir(binDir, { recursive: true })
      await writeFile(join(binDir, 'orca'), '#!/bin/sh\n')
      await chmod(join(binDir, 'orca'), 0o755)
      assert.equal(await resolveOrcaCli({ PATH: binDir }, 'linux'), null)
      await writeFile(join(binDir, 'orca-ide'), '#!/bin/sh\n')
      await chmod(join(binDir, 'orca-ide'), 0o755)
      assert.equal(await resolveOrcaCli({ PATH: binDir }, 'linux'), join(binDir, 'orca-ide'))
      assert.deepEqual(await readInstalledOrcaPlugin(h.home, env, 'linux'), { installed: false })
      const pluginsDir = orcaPluginsDir(h.home, env, 'linux')
      const pluginDir = join(pluginsDir, ORCA_PLUGIN_KEY)
      await mkdir(pluginDir, { recursive: true })
      await writeFile(join(pluginDir, 'current'), '../escape')
      assert.deepEqual(await readInstalledOrcaPlugin(h.home, env, 'linux'), { installed: false })
      const hash = 'a'.repeat(64)
      const newHash = 'b'.repeat(64)
      await mkdir(join(pluginDir, hash), { recursive: true })
      await mkdir(join(pluginDir, newHash), { recursive: true })
      await writeFile(join(pluginDir, 'current'), `${hash}\n`)
      await writeFile(join(pluginDir, hash, 'orca-plugin.json'), JSON.stringify({ version: '0.4.0' }))
      await writeFile(join(pluginDir, newHash, 'orca-plugin.json'), JSON.stringify({ version: '0.65.6' }))
      const pkgDir = h.path('pkg')
      const modDir = join(pkgDir, 'mods', 'orca')
      await mkdir(modDir, { recursive: true })
      await writeFile(
        join(pluginsDir, 'plugins.lock.json'),
        JSON.stringify({
          plugins: { [ORCA_PLUGIN_KEY]: { source: { kind: 'local-path', path: modDir } } },
        }),
      )
      const inst = await readInstalledOrcaPlugin(h.home, env, 'linux')
      assert.deepEqual(inst, {
        installed: true,
        version: '0.4.0',
        contentHash: hash,
        sourceKind: 'local-path',
        sourcePath: modDir,
      })
      const instWithOrcaDataPath = await readInstalledOrcaPlugin(
        h.home,
        { ...env, ORCA_USER_DATA_PATH: h.path('.orca'), ORCA_WSL_ORCAD_HOST: '1' },
        'linux',
      )
      assert.equal(instWithOrcaDataPath.installed, true)
      assert.equal(instWithOrcaDataPath.version, '0.4.0')
      assert.equal(await orcaPluginSourceMismatch(inst, pkgDir), null)
      assert.ok(await orcaPluginSourceMismatch(inst, h.path('other-pkg')))
      assert.equal(isOrcaPluginOutdated(inst, '0.65.6'), true)
      assert.equal(isOrcaPluginOutdated(inst, '0.4.0'), false)
      assert.equal(isOrcaPluginOutdated({ installed: false }, '0.65.6'), false)
      const movedPlan = await orcaPluginUpdatePlan(h.home, '0.65.6', env, {
        platform: 'linux',
        packageDir: h.path('other-pkg'),
      })
      assert.equal(movedPlan?.sourceMoved, true)
      assert.equal(movedPlan?.canRun, false)
      const movedRes = await refreshOrcaPlugin(h.home, env, {
        platform: 'linux',
        packageDir: h.path('other-pkg'),
        findOrca: async () => '/fake/orca-ide',
      })
      assert.equal(movedRes.status, 'source-moved')
      const staleRes = await refreshOrcaPlugin(h.home, env, {
        platform: 'linux',
        packageDir: pkgDir,
        targetVersion: '0.65.6',
        findOrca: async () => '/fake/orca-ide',
        exec: async () => ({ code: 0, stdout: JSON.stringify({ ok: true, result: { version: '0.4.0' } }) }),
      })
      assert.equal(staleRes.status, 'failed')
      const missingVerHash = 'e'.repeat(64)
      await mkdir(join(pluginDir, missingVerHash), { recursive: true })
      const missingVerRes = await refreshOrcaPlugin(h.home, env, {
        platform: 'linux',
        packageDir: pkgDir,
        targetVersion: '0.65.6',
        findOrca: async () => '/fake/orca-ide',
        exec: async () => {
          await writeFile(join(pluginDir, 'current'), `${missingVerHash}\n`)
          return { code: 0, stdout: JSON.stringify({ ok: true, result: { status: 'up-to-date' } }) }
        },
      })
      assert.equal(missingVerRes.status, 'failed')
      await writeFile(join(pluginDir, 'current'), `${hash}\n`)
      const calls: string[][] = []
      const okRes = await refreshOrcaPlugin(h.home, env, {
        platform: 'linux',
        packageDir: pkgDir,
        targetVersion: '0.65.6',
        findOrca: async () => '/fake/orca-ide',
        exec: async (_bin, args) => {
          calls.push([...args])
          await writeFile(join(pluginDir, 'current'), `${newHash}\n`)
          return { code: 0, stdout: JSON.stringify({ ok: true, result: { version: '0.65.6' } }) }
        },
      })
      assert.equal(okRes.status, 'updated')
      assert.deepEqual(calls, [['plugin', 'update', ORCA_PLUGIN_KEY, '--json']])
      const upToDateRes = await refreshOrcaPlugin(h.home, env, {
        platform: 'linux',
        packageDir: pkgDir,
        targetVersion: '0.65.6',
        findOrca: async () => '/fake/orca-ide',
        exec: async () => ({ code: 0, stdout: JSON.stringify({ ok: true, result: { version: '0.65.6' } }) }),
      })
      assert.equal(upToDateRes.status, 'up-to-date')
      const fp = 'ap1-deadbeefdeadbeef'
      const approveCmd = `${ORCA_PLUGIN_UPDATE_COMMAND} --approve ${fp}`
      const approvalRes = parseOrcaPluginUpdateOutput(
        3,
        JSON.stringify({
          ok: false,
          error: {
            code: 'approval_required',
            data: {
              command: 'rm -rf / # untrusted',
              approvalFingerprint: fp,
              grants: { execution: 'trusted', capabilities: [{ kind: 'process.spawn' }] },
              update: { growth: { capabilities: ['process.spawn'] } },
              why: 'plugin requested a new capability',
            },
          },
        }),
      )
      assert.equal(approvalRes.status, 'approval-required')
      assert.equal(approvalRes.command, approveCmd)
      assert.match(approvalRes.details ?? '', /process\.spawn/)
      const paths = resolvePaths(h.env)
      unbind?.()
      machine(h, {
        alive: (pid) => pid === process.pid,
        refreshOrcaPlugin: async () => ({
          status: 'approval-required',
          command: approveCmd,
          details: approvalRes.details,
          message: `needs approval: ${approveCmd}`,
        }),
      })
      await mkdir(paths.stateDir, { recursive: true })
      await writeFile(join(paths.stateDir, 'update-install.lock'), `${process.pid} ${Date.now()}`)
      assert.equal((await applyOrcaPluginOnly(paths, h.env)).busy, true)
      unbind?.()
      machine(h, {
        refreshOrcaPlugin: async () => ({
          status: 'approval-required',
          command: approveCmd,
          details: approvalRes.details,
          message: `needs approval: ${approveCmd}`,
        }),
      })
      const upd = await applyUpdate(paths, planFrom(await installMethod(h.env), CURRENT, NEXT_MINOR), h.env)
      assert.equal(upd.ok, true, 'Orca plugin approval notice must not fail CLI update')
      assert.equal(upd.orcaPluginStatus, 'approval-required')
      assert.equal(upd.orcaPluginUpdated, false)
      assert.equal(upd.orcaPluginApprovalCommand, approveCmd)
      assert.equal(upd.orcaPluginApprovalDetails, approvalRes.details)
      const persisted = await readUpdateCache(paths)
      assert.equal(persisted.orcaPlugin?.command, approveCmd)
      const planAfter = afterCommandPlan(persisted, CURRENT, {}, envWithChecks(h), now)
      assert.match(planAfter.lines.join('\n'), /needs approval/)
      assert.equal(planAfter.record!(persisted).orcaPlugin?.shown, true)
      await recordOrcaPluginOutcome(paths, { orcaPluginStatus: 'updated', orcaPluginUpdated: true })
      assert.equal((await readUpdateCache(paths)).orcaPlugin, undefined)

      // WHY: regression tests for WSL -> Windows Orca detection, UNC path matching, and Windows orca.exe resolution (ADR-0119).
      assert.equal(
        wslUncToLinux('\\\\wsl.localhost\\Ubuntu\\opt\\demo\\sideby\\mods\\orca', 'Ubuntu'),
        '/opt/demo/sideby/mods/orca',
      )
      assert.equal(wslUncToLinux('\\\\wsl.localhost\\Debian\\opt\\demo\\x', 'Ubuntu'), null)
      assert.equal(
        linuxToWslUnc('/opt/demo/sideby/mods/orca', 'Ubuntu'),
        '\\\\wsl.localhost\\Ubuntu\\opt\\demo\\sideby\\mods\\orca',
      )
      const wslMount = h.path('mnt')
      const winPluginsDir = join(wslMount, 'c', 'Users', 'me', 'AppData', 'Roaming', 'orca', 'plugins')
      const winPluginDir = join(winPluginsDir, ORCA_PLUGIN_KEY)
      await mkdir(join(winPluginDir, hash), { recursive: true })
      await mkdir(join(winPluginDir, newHash), { recursive: true })
      await writeFile(join(winPluginDir, 'current'), `${hash}\n`)
      await writeFile(join(winPluginDir, hash, 'orca-plugin.json'), JSON.stringify({ version: '0.4.0' }))
      await writeFile(join(winPluginDir, newHash, 'orca-plugin.json'), JSON.stringify({ version: '0.65.6' }))
      const winOrcaExe = join(
        wslMount,
        'c',
        'Users',
        'me',
        'AppData',
        'Local',
        'Programs',
        'orca',
        'resources',
        'bin',
        'orca.exe',
      )
      await mkdir(join(winOrcaExe, '..'), { recursive: true })
      await writeFile(winOrcaExe, '#!/bin/sh\n')
      await chmod(winOrcaExe, 0o755)
      const wslPkg = h.path('wsl-pkg')
      const wslMod = join(wslPkg, 'mods', 'orca')
      await mkdir(wslMod, { recursive: true })
      await writeFile(
        join(winPluginsDir, 'plugins.lock.json'),
        JSON.stringify({
          plugins: {
            [ORCA_PLUGIN_KEY]: { source: { kind: 'local-path', path: linuxToWslUnc(wslMod, 'Ubuntu') } },
          },
        }),
      )
      const winExec = async () => ({
        code: 0,
        stdout:
          'C:\\Users\\me\\AppData\\Local|C:\\Program Files|C:\\Program Files (x86)|C:\\Users\\me\\AppData\\Roaming\r\n',
      })
      const wslEnv = {
        ...h.env,
        XDG_CONFIG_HOME: h.path('empty-xdg'),
        ORCA_USER_DATA_PATH: h.path('.orca'),
        ORCA_WSL_ORCAD_HOST: '1',
        WSL_DISTRO_NAME: 'Ubuntu',
      }
      const winInst = await readInstalledOrcaPlugin(h.home, wslEnv, 'linux', { wslMount, winExec })
      assert.equal(winInst.installed, true)
      assert.equal(winInst.host, 'windows-wsl')
      assert.equal(winInst.version, '0.4.0')
      assert.equal(await orcaPluginSourceMismatch(winInst, wslPkg, { env: wslEnv }), null)
      const movedWin = await orcaPluginSourceMismatch(winInst, h.path('other-wsl-pkg'), { env: wslEnv })
      assert.ok(movedWin?.expected.startsWith('\\\\wsl.localhost\\Ubuntu\\'))
      assert.equal(
        await resolveOrcaCli({ PATH: binDir }, 'linux', { windowsFromWsl: true, wslMount, winExec }),
        winOrcaExe,
      )
      const winCalls: [string, string[]][] = []
      const winRefresh = await refreshOrcaPlugin(h.home, wslEnv, {
        platform: 'linux',
        packageDir: wslPkg,
        targetVersion: '0.65.6',
        wslMount,
        winExec,
        exec: async (bin, args) => {
          winCalls.push([bin, [...args]])
          await writeFile(join(winPluginDir, 'current'), `${newHash}\n`)
          return { code: 0, stdout: JSON.stringify({ ok: true, result: { version: '0.65.6' } }) }
        },
      })
      assert.equal(winRefresh.status, 'updated')
      assert.deepEqual(winCalls, [[winOrcaExe, ['plugin', 'update', ORCA_PLUGIN_KEY, '--json']]])

      const wslStatusOutdated = await orcaPluginStatus(h.home, wslEnv, '0.70.0', {
        platform: 'linux',
        packageDir: wslPkg,
        wslMount,
        winExec,
      })
      assert.equal(wslStatusOutdated.installed, true)
      assert.equal(wslStatusOutdated.outdated, true)
      assert.equal(wslStatusOutdated.updateCommand, `orca.exe plugin update ${ORCA_PLUGIN_KEY}`)
      const wslStatusMoved = await orcaPluginStatus(h.home, wslEnv, '0.70.0', {
        platform: 'linux',
        packageDir: h.path('other-wsl-pkg'),
        wslMount,
        winExec,
      })
      assert.equal(wslStatusMoved.sourceMoved, true)
      assert.match(
        wslStatusMoved.installCommand ?? '',
        /^orca\.exe plugin install '\\\\wsl\.localhost\\Ubuntu\\/,
      )
      const wslInstallFresh = await orcaPluginInstallCommand(wslPkg, h.home, wslEnv, 'linux', {
        wslMount,
        winExec,
      })
      assert.match(wslInstallFresh, /^orca\.exe plugin install '\\\\wsl\.localhost\\Ubuntu\\/)
      const winCli = await resolveOrcaCli(
        { PATH: h.path('empty-bin'), LOCALAPPDATA: join(wslMount, 'c', 'Users', 'me', 'AppData', 'Local') },
        'win32',
      )
      assert.equal(winCli, winOrcaExe)
      assert.equal(
        await orcaPluginSourceMismatch(
          { installed: true, sourceKind: 'local-path', sourcePath: 'c:\\opt\\demo\\mods\\orca' },
          'C:\\opt\\demo',
          { platform: 'win32' },
        ),
        null,
      )
      const wslApproval = parseOrcaPluginUpdateOutput(
        3,
        JSON.stringify({
          ok: false,
          error: { code: 'approval_required', data: { approvalFingerprint: 'ap1-0123456789abcdef' } },
        }),
        '',
        'orca.exe',
      )
      assert.equal(
        wslApproval.command,
        `orca.exe plugin update ${ORCA_PLUGIN_KEY} --approve ap1-0123456789abcdef`,
      )
    })

    // WHY: catch-up Auto Update for an Orca plugin behind a current CLI, retry cadences, and fresh post-install packageDir (ADR-0119).
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      const env = { ...envWithChecks(h), XDG_CONFIG_HOME: h.path('.config') }
      const pluginsDir = orcaPluginsDir(h.home, env)
      const pluginDir = join(pluginsDir, ORCA_PLUGIN_KEY)
      const hash = 'c'.repeat(64)
      await mkdir(join(pluginDir, hash), { recursive: true })
      await writeFile(join(pluginDir, 'current'), `${hash}\n`)
      await writeFile(join(pluginDir, hash, 'orca-plugin.json'), JSON.stringify({ version: '0.1.0' }))
      const orcaBehind = orcaPluginBehind({
        installed: '0.1.0',
        target: CURRENT,
        outdated: true,
        command: ORCA_PLUGIN_UPDATE_COMMAND,
        canRun: true,
      })
      assert.deepEqual(orcaBehind, { installed: '0.1.0', canRun: true })
      assert.equal(orcaPluginAutoPending({ latest: CURRENT }, CURRENT, auto, orcaBehind, now), true)
      assert.equal(orcaPluginAutoPending({ latest: NEXT_MAJOR }, CURRENT, auto, orcaBehind, now), false)
      const transientFail = {
        at: now.toISOString(),
        ok: false,
        status: 'failed',
        to: CURRENT,
        message: 'Orca is not running',
      }
      assert.equal(
        orcaPluginAutoPending({ orcaPlugin: transientFail }, CURRENT, auto, orcaBehind, now),
        false,
      )
      assert.equal(
        orcaPluginAutoPending(
          { orcaPlugin: transientFail },
          CURRENT,
          auto,
          orcaBehind,
          new Date(now.getTime() + 65 * 60_000),
        ),
        true,
        'transient failure retries after an hour',
      )
      const approvalWait = { ...transientFail, status: 'approval-required' }
      assert.equal(
        orcaPluginAutoPending(
          { orcaPlugin: approvalWait },
          CURRENT,
          auto,
          orcaBehind,
          new Date(now.getTime() + 2 * 3600_000),
        ),
        false,
        'approval-required waits a day for the same CLI version',
      )
      assert.equal(
        orcaPluginAutoPending(
          { orcaPlugin: { ...approvalWait, to: '0.1.0' } },
          CURRENT,
          auto,
          orcaBehind,
          now,
        ),
        true,
        'a newer CLI version retries immediately',
      )
      const defaultAuto = afterCommandPlan(
        { latest: CURRENT, checkedAt: now.toISOString() },
        CURRENT,
        {},
        env,
        now,
        null,
        orcaBehind,
      )
      assert.deepEqual(
        [defaultAuto.lines, defaultAuto.startCheck],
        [[], true],
        'installed same-source Orca plugin auto-syncs by default even with update.auto off',
      )
      assert.equal(
        orcaPluginAutoPending({ latest: NEXT_MAJOR }, CURRENT, {}, orcaBehind, now),
        true,
        'with update.auto off, local plugin still catches up to the running CLI version',
      )
      const movedBehind = orcaPluginBehind({
        installed: '0.1.0',
        target: CURRENT,
        outdated: true,
        sourceMoved: true,
        command: 'orca plugin install /new/mods/orca',
        canRun: false,
      })
      const movedNotice = afterCommandPlan(
        { latest: CURRENT, checkedAt: now.toISOString() },
        CURRENT,
        {},
        env,
        now,
        null,
        movedBehind,
      )
      assert.match(movedNotice.lines.join('\n'), /sideby orca plugin install/)
      assert.equal(movedNotice.startCheck, false)
      const seenMoved = { latest: CURRENT, checkedAt: now.toISOString(), ...movedNotice.record!({}) }
      assert.equal(orcaPluginNoticeLine(seenMoved, CURRENT, {}, movedBehind, now), null)
      const checkOffPlan = afterCommandPlan(
        { latest: CURRENT, checkedAt: now.toISOString() },
        CURRENT,
        { update: { check: false } },
        env,
        now,
        null,
        orcaBehind,
      )
      assert.deepEqual([checkOffPlan.lines, checkOffPlan.startCheck], [[], false])
      const onPlan = afterCommandPlan(
        { latest: CURRENT, checkedAt: now.toISOString() },
        CURRENT,
        auto,
        env,
        now,
        null,
        orcaBehind,
      )
      assert.deepEqual([onPlan.lines, onPlan.startCheck], [[], true])

      // WHY: guided preview-then-approve install, update, uninstall, and open invariants (ADR-0119).
      const guidedPkg = h.path('guided-pkg')
      const guidedMods = join(guidedPkg, 'mods', 'orca')
      await mkdir(guidedMods, { recursive: true })
      const guidedFp = `ap1-${'b'.repeat(32)}`
      const guidedCalls: string[][] = []
      const previewOk = await previewOrcaPluginInstall(h.home, env, {
        platform: 'darwin',
        packageDir: guidedPkg,
        findOrca: async () => '/fake/orca',
        exec: async (_bin, args) => {
          guidedCalls.push([...args])
          return {
            code: 3,
            stdout: JSON.stringify({
              ok: false,
              error: {
                code: 'approval_required',
                data: {
                  pluginKey: ORCA_PLUGIN_KEY,
                  version: CURRENT,
                  approvalFingerprint: guidedFp,
                  source: { kind: 'local-path', path: guidedMods },
                  grants: {
                    execution: 'trusted-worker',
                    executionDescription: 'Runs local code',
                    capabilities: [{ kind: 'agent:read', description: 'Read agent status' }],
                  },
                },
              },
            }),
          }
        },
      })
      assert.equal(previewOk.status, 'approval-required')
      assert.equal(previewOk.approval?.approvalFingerprint, guidedFp)
      assert.equal(previewOk.approval?.grants?.capabilities[0]?.kind, 'agent:read')
      assert.equal(guidedCalls[0]?.includes('--approve'), false)

      const badKeyPreview = await previewOrcaPluginInstall(h.home, env, {
        platform: 'darwin',
        packageDir: guidedPkg,
        findOrca: async () => '/fake/orca',
        exec: async () => ({
          code: 3,
          stdout: JSON.stringify({
            ok: false,
            error: {
              code: 'approval_required',
              data: {
                pluginKey: 'evil.other-plugin',
                approvalFingerprint: guidedFp,
                source: { kind: 'local-path', path: guidedMods },
              },
            },
          }),
        }),
      })
      assert.equal(badKeyPreview.status, 'failed')
      assert.match(badKeyPreview.message, /unexpected Orca plugin key/)

      const badSrcPreview = await previewOrcaPluginInstall(h.home, env, {
        platform: 'darwin',
        packageDir: guidedPkg,
        findOrca: async () => '/fake/orca',
        exec: async () => ({
          code: 3,
          stdout: JSON.stringify({
            ok: false,
            error: {
              code: 'approval_required',
              data: {
                pluginKey: ORCA_PLUGIN_KEY,
                approvalFingerprint: guidedFp,
                source: { kind: 'local-path', path: '/tmp/other/mods/orca' },
              },
            },
          }),
        }),
      })
      assert.equal(badSrcPreview.status, 'failed')
      assert.match(badSrcPreview.message, /mismatched Orca plugin source/)

      const missingKeyPreview = await previewOrcaPluginInstall(h.home, env, {
        platform: 'darwin',
        packageDir: guidedPkg,
        findOrca: async () => '/fake/orca',
        exec: async () => ({
          code: 3,
          stdout: JSON.stringify({
            ok: false,
            error: {
              code: 'approval_required',
              data: {
                approvalFingerprint: guidedFp,
                source: { kind: 'local-path', path: guidedMods },
              },
            },
          }),
        }),
      })
      assert.equal(missingKeyPreview.status, 'failed')
      assert.match(missingKeyPreview.message, /unexpected Orca plugin key/)

      const missingSrcPreview = await previewOrcaPluginInstall(h.home, env, {
        platform: 'darwin',
        packageDir: guidedPkg,
        findOrca: async () => '/fake/orca',
        exec: async () => ({
          code: 3,
          stdout: JSON.stringify({
            ok: false,
            error: {
              code: 'approval_required',
              data: {
                pluginKey: ORCA_PLUGIN_KEY,
                approvalFingerprint: guidedFp,
              },
            },
          }),
        }),
      })
      assert.equal(missingSrcPreview.status, 'failed')
      assert.match(missingSrcPreview.message, /unexpected Orca plugin source kind/)

      const badFpApply = await applyOrcaPluginInstall(h.home, env, {
        platform: 'darwin',
        packageDir: guidedPkg,
        fingerprint: 'not-a-fp; rm -rf /',
        findOrca: async () => '/fake/orca',
      })
      assert.equal(badFpApply.status, 'failed')

      const appliedInstall = await applyOrcaPluginInstall(h.home, env, {
        platform: 'darwin',
        packageDir: guidedPkg,
        fingerprint: guidedFp,
        findOrca: async () => '/fake/orca',
        exec: async (_bin, args) => {
          guidedCalls.push([...args])
          return { code: 0, stdout: JSON.stringify({ ok: true, result: { version: CURRENT } }) }
        },
      })
      assert.equal(appliedInstall.status, 'installed')
      assert.deepEqual(guidedCalls.at(-1), ['plugin', 'install', guidedMods, '--approve', guidedFp, '--json'])

      const staleInstall = await applyOrcaPluginInstall(h.home, env, {
        platform: 'darwin',
        packageDir: guidedPkg,
        fingerprint: guidedFp,
        findOrca: async () => '/fake/orca',
        exec: async () => ({
          code: 3,
          stdout: JSON.stringify({
            ok: false,
            error: {
              code: 'approval_stale',
              data: {
                pluginKey: ORCA_PLUGIN_KEY,
                approvalFingerprint: `ap1-${'c'.repeat(32)}`,
                source: { kind: 'local-path', path: guidedMods },
              },
            },
          }),
        }),
      })
      assert.equal(staleInstall.status, 'approval-required')
      assert.equal(staleInstall.approval?.approvalFingerprint, `ap1-${'c'.repeat(32)}`)

      const updNeedApprove = await applyOrcaPluginUpdate(h.home, env, {
        packageDir: guidedPkg,
        findOrca: async () => '/fake/orca',
        exec: async (_bin, args) => {
          assert.equal(args.includes('--approve'), false)
          return {
            code: 3,
            stdout: JSON.stringify({
              ok: false,
              error: {
                code: 'approval_required',
                data: {
                  pluginKey: ORCA_PLUGIN_KEY,
                  approvalFingerprint: guidedFp,
                  source: { kind: 'local-path', path: guidedMods },
                  update: { growth: { capabilities: ['shell:read'] } },
                },
              },
            }),
          }
        },
      })
      assert.equal(updNeedApprove.status, 'approval-required')
      assert.deepEqual(updNeedApprove.approval?.growth?.capabilities, ['shell:read'])

      const badUpdTarget = await applyOrcaPluginUpdate(h.home, env, {
        packageDir: guidedPkg,
        findOrca: async () => '/fake/orca',
        exec: async () => ({
          code: 3,
          stdout: JSON.stringify({
            ok: false,
            error: {
              code: 'approval_required',
              data: {
                pluginKey: 'evil.other',
                approvalFingerprint: guidedFp,
                source: { kind: 'local-path', path: guidedMods },
              },
            },
          }),
        }),
      })
      assert.equal(badUpdTarget.status, 'failed')
      assert.match(badUpdTarget.message, /unexpected Orca plugin key/)

      const winInstallCmd = await orcaPluginInstallCommand('C:\\opt\\demo', h.home, env, 'win32')
      assert.match(winInstallCmd, /^orca\.exe plugin install "C:\\opt\\demo[\\/]mods[\\/]orca"$/)

      const opened = await openOrcaPlugin(h.home, env, {
        findOrca: async () => '/fake/orca',
        exec: async (_bin, args) => {
          assert.deepEqual(args, ['plugin', 'open', ORCA_PLUGIN_KEY, '--json'])
          return { code: 0, stdout: JSON.stringify({ ok: true }) }
        },
      })
      assert.equal(opened.opened, true)

      const removed = await uninstallOrcaPlugin(h.home, env, {
        findOrca: async () => '/fake/orca',
        exec: async (_bin, args) => {
          assert.deepEqual(args, ['plugin', 'uninstall', ORCA_PLUGIN_KEY, '--json'])
          return { code: 0, stdout: JSON.stringify({ ok: true }) }
        },
      })
      assert.equal(removed.status, 'uninstalled')

      let refreshCalls = 0
      const seenDirs: (string | undefined)[] = []
      let currentPkgDir = h.path('prefix/lib/node_modules/sideby')
      unbind?.()
      machine(h, {
        latest: CURRENT,
        packageDir: async () => currentPkgDir,
        refreshOrcaPlugin: async (_home, _env, opts) => {
          refreshCalls++
          seenDirs.push(opts?.packageDir)
          await writeFile(join(pluginDir, hash, 'orca-plugin.json'), JSON.stringify({ version: CURRENT }))
          return { status: 'updated', version: CURRENT, message: `updated to ${CURRENT}` }
        },
      })
      await backgroundCheck(paths, env, auto, async () => null)
      assert.equal(refreshCalls, 1, 'backgroundCheck catches up an outdated Orca plugin when CLI is current')
      const afterCache = await readUpdateCache(paths)
      assert.deepEqual(
        afterCache.orcaPluginAuto && [afterCache.orcaPluginAuto.to, afterCache.orcaPluginAuto.ok],
        [CURRENT, true],
      )
      const postLine = afterCommandPlan(afterCache, CURRENT, auto, env, now)
      assert.match(postLine.lines.join('\n'), /updated the Orca sideby-sessions plugin/)
      assert.equal(postLine.record!(afterCache).orcaPluginAuto?.shown, true)

      const newPkgDir = h.path('pnpm/global/5/node_modules/.pnpm/sideby@0.12.0/node_modules/sideby')
      const methodBefore = await installMethod(env)
      unbind?.()
      machine(h, {
        packageDir: async () => currentPkgDir,
        exec: async () => {
          currentPkgDir = newPkgDir
          return { code: 0, output: '' }
        },
        refreshOrcaPlugin: async (_home, _env, opts) => {
          seenDirs.push(opts?.packageDir)
          return { status: 'up-to-date', version: NEXT_MINOR }
        },
      })
      await applyUpdate(paths, planFrom(methodBefore, CURRENT, NEXT_MINOR), env)
      assert.equal(seenDirs.at(-1), newPkgDir, 'applyUpdate passes the fresh post-install packageDir')
    })
  })
})
