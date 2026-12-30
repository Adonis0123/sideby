// Desktop Apps per Account (spec §3.20, ADR-0015). Every program goes through a fake `exec`, so no test starts a
// real app, lists real processes or asks Spotlight.
import assert from 'node:assert/strict'
import { lstat, readFile, readlink, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { Value } from 'typebox/value'
import { diffSnapshots, type FakeHome, snapshot, withFakeHome } from '../../testing/index.ts'
import { OUTPUT_SCHEMAS } from '../cli/json-schemas.ts'
import { createRuntime } from '../runtime.ts'
import type { Env } from '../types.ts'
import {
  appDataDir,
  checkAppData,
  type DesktopDeps,
  desktopAppRuns,
  desktopStatuses,
  type ExecResult,
  openDesktopApp,
} from './desktop-app.ts'
import { UserError } from './errors.ts'

const plist = (id: string, exe: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key>
  <string>${exe}</string>
  <key>CFBundleIdentifier</key>
  <string>${id}</string>
</dict></plist>
`

interface Call {
  cmd: string
  args: string[]
  env?: Env
}

interface Fake {
  calls: Call[]
  deps: Partial<DesktopDeps>
  /** `ps -axo pid=,command=` lines. */
  procs: string[]
  /** What the activation script prints. */
  activate: string
  mdfind: string
  openCode: number
  psCode: number
}

function fakeDeps(appDirs: string[], platform: NodeJS.Platform = 'darwin'): Fake {
  const f: Fake = {
    calls: [],
    procs: [],
    activate: 'ok',
    mdfind: '',
    openCode: 0,
    psCode: 0,
    deps: {},
  }
  const exec = async (cmd: string, args: readonly string[], env?: Env): Promise<ExecResult> => {
    f.calls.push({ cmd, args: [...args], ...(env ? { env } : {}) })
    if (cmd === '/bin/ps')
      return f.psCode
        ? { code: f.psCode, stdout: '', stderr: 'ps failed' }
        : { code: 0, stdout: `${f.procs.join('\n')}\n`, stderr: '' }
    if (cmd === '/usr/bin/osascript') return { code: 0, stdout: `${f.activate}\n`, stderr: '' }
    if (cmd === '/usr/bin/mdfind') return { code: 0, stdout: f.mdfind, stderr: '' }
    if (cmd === '/usr/bin/open')
      return { code: f.openCode, stdout: '', stderr: f.openCode ? 'LSOpenURLsWithRole() failed' : '' }
    return { code: 1, stdout: '', stderr: `unexpected ${cmd}` }
  }
  f.deps = { platform, appDirs, exec }
  return f
}

const SUPPORT = 'Library/Application Support'

/** Main and `work` / `work2` accounts of claude and codex, a claude API account, grok main and `lab`, and pi. */
async function seed(h: FakeHome) {
  await h.write('.claude/settings.json', '{}\n')
  await h.write('.claude/.claude.json', '{"oauthAccount":{}}\n', 0o600)
  for (const n of ['work', 'work2']) {
    await h.write(`.claude-${n}/settings.json`, '{}\n')
    await h.write(`.codex-${n}/AGENTS.md`, '# rules\n')
  }
  await h.write('.codex-work/auth.json', '{}\n', 0o600)
  await h.write('.codex/AGENTS.md', '# rules\n')
  await h.write('.codex/auth.json', '{}\n', 0o600)
  await h.write('.claude-deepseek/proxy.env', 'ANTHROPIC_BASE_URL=https://example.invalid\n', 0o600)
  await h.write('.grok/skills/x.md', 'x\n')
  await h.write('.grok-lab/skills/x.md', 'x\n')
  await h.write('.pi/agent/AGENTS.md', '# rules\n')
  await h.write('Apps/Claude.app/Contents/Info.plist', plist('com.anthropic.claudefordesktop', 'Claude'))
  await h.write('Apps/ChatGPT.app/Contents/Info.plist', plist('com.openai.codex', 'ChatGPT'))
  await h.write('Apps/Grok Bot.app/Contents/Info.plist', plist('com.anysphere.sand', 'Grok Bot'))
  await h.write(`${SUPPORT}/Claude/claude_desktop_config.json`, '{"mcpServers":{}}\n')
}

async function setup(h: FakeHome, opts: { platform?: NodeJS.Platform; env?: Env } = {}) {
  await seed(h)
  const fake = fakeDeps([h.path('Apps'), h.path('Applications')], opts.platform)
  const rt = await createRuntime({ env: { ...h.env, ...opts.env }, desktop: fake.deps })
  return { rt, fake }
}

const opens = (f: Fake) => f.calls.filter((c) => c.cmd === '/usr/bin/open')

async function refused(p: Promise<unknown>, code: string) {
  await assert.rejects(p, (err: unknown) => {
    assert.ok(err instanceof UserError, String(err))
    assert.equal(err.code, code)
    return true
  })
}

describe('sideby desktop: launching', () => {
  it('opens Claude Desktop for a non-main account with its config dir and own app data, clearing hijack variables', async () => {
    await withFakeHome(async (h) => {
      const { rt, fake } = await setup(h, {
        env: {
          ANTHROPIC_API_KEY: 'sk-fake',
          CLAUDE_CONFIG_DIR: '/elsewhere',
          CLAUDE_USER_DATA_DIR: '/elsewhere',
          SIDEBY_ACCOUNT: 'claude:other',
          CLAUDE_CODE_SESSION_ID: 'sess',
          CLAUDE_CODE_MESSAGING_TOKEN: 'tok',
          CLAUDE_CODE_ENTRYPOINT: 'cli',
          CLAUDE_CODE_CHILD_SESSION: '1',
          CLAUDECODE: '1',
          CLAUDE_PID: '42',
          CLAUDE_PLUGIN_DATA: '/x',
          CODEX_COMPANION_SESSION_ID: 'c',
          CODEX_COMPANION_TRANSCRIPT_PATH: '/t',
          CODEX_THREAD_ID: 'th',
          CODEX_SANDBOX: 'seatbelt',
          CODEX_SANDBOX_NETWORK_DISABLED: '1',
          LANG: 'en_US.UTF-8',
          CLAUDE_CODE_USE_BEDROCK: '1',
        },
      })
      const r = await openDesktopApp(rt, 'claude:work')
      const app = h.path('Apps/Claude.app')
      const data = join(h.home, SUPPORT, 'sideby/claude/work')
      assert.equal(r.action, 'started')
      assert.equal(r.appData, data)
      assert.equal(r.createdAppData, true)
      const [call, ...more] = opens(fake)
      assert.equal(more.length, 0)
      assert.deepEqual(call!.args, [
        '-n',
        '-a',
        app,
        '--env',
        `CLAUDE_CONFIG_DIR=${h.path('.claude-work')}`,
        '--args',
        `--user-data-dir=${data}`,
      ])
      const cleared = Object.keys(call!.env ?? {}).filter(
        (k) => /^(ANTHROPIC_|CLAUDE|CODEX_|SIDEBY_)/.test(k) && k !== 'CLAUDE_CODE_USE_BEDROCK',
      )
      assert.deepEqual(cleared, [], 'hijack, selecting and agent-session variables are cleared')
      assert.equal(call!.env?.LANG, 'en_US.UTF-8', 'other variables pass through')
      assert.equal(
        call!.env?.CLAUDE_CODE_USE_BEDROCK,
        '1',
        'user settings with a session-like prefix pass through',
      )
      assert.equal(call!.env?.HOME, h.home)
      assert.equal((await stat(data)).mode & 0o777, 0o700)
      // The MCP config links to the Main Account's default App Data.
      assert.deepEqual(r.linked, ['claude_desktop_config.json'])
      assert.equal(
        await readlink(join(data, 'claude_desktop_config.json')),
        join(h.home, SUPPORT, 'Claude/claude_desktop_config.json'),
      )
      assert.match(r.notices.join('\n'), /sign in inside Claude Desktop/)
      assert.doesNotMatch(r.notices.join('\n'), /Close the other/)
      assert.ok(Value.Check(OUTPUT_SCHEMAS.desktop!, { schemaVersion: 1, ...r }))
    })
  })

  it('opens the Codex app with CODEX_HOME and both data path settings, telling a signed-out account to sign in first', async () => {
    await withFakeHome(async (h) => {
      const { rt, fake } = await setup(h, {
        env: { OPENAI_API_KEY: 'sk-fake', CODEX_HOME: '/elsewhere', CODEX_ELECTRON_USER_DATA_PATH: '/x' },
      })
      const r = await openDesktopApp(rt, 'codex:work')
      const data = join(h.home, SUPPORT, 'sideby/codex/work')
      const call = opens(fake)[0]!
      assert.deepEqual(call.args, [
        '-n',
        '--env',
        `CODEX_HOME=${h.path('.codex-work')}`,
        '--env',
        `CODEX_ELECTRON_USER_DATA_PATH=${data}`,
        h.path('Apps/ChatGPT.app'),
        '--args',
        `--user-data-dir=${data}`,
      ])
      for (const v of ['OPENAI_API_KEY', 'CODEX_HOME', 'CODEX_ELECTRON_USER_DATA_PATH'])
        assert.equal(call.env?.[v], undefined, v)
      assert.deepEqual(r.linked, [])
      assert.deepEqual(r.notices, [])
    })
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      const r = await openDesktopApp(rt, 'codex:work2')
      assert.match(r.notices.join('\n'), /sideby login codex:work2/)
    })
  })

  it('writes nothing into any Host account directory', async () => {
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      const dirs = ['.claude', '.claude-work', '.codex', '.codex-work']
      const before = await Promise.all(dirs.map((d) => snapshot(h.path(d))))
      const home = await snapshot(h.home)
      await openDesktopApp(rt, 'claude:work')
      await openDesktopApp(rt, 'codex:work')
      await openDesktopApp(rt, 'claude:main')
      const after = await Promise.all(dirs.map((d) => snapshot(h.path(d))))
      for (const [i, d] of dirs.entries()) assert.deepEqual(diffSnapshots(before[i]!, after[i]!), [], d)
      // The only new entries in HOME are the app data folders.
      assert.deepEqual(diffSnapshots(home, await snapshot(h.home)), [
        `${SUPPORT}/sideby`,
        `${SUPPORT}/sideby/claude`,
        `${SUPPORT}/sideby/claude/work`,
        `${SUPPORT}/sideby/claude/work/claude_desktop_config.json`,
        `${SUPPORT}/sideby/codex`,
        `${SUPPORT}/sideby/codex/work`,
      ])
    })
  })
})

describe('sideby desktop: one instance per account', () => {
  it('reports which accounts have their desktop app open', async () => {
    await withFakeHome(async (h) => {
      const { rt, fake } = await setup(h)
      const data = appDataDir(h.home, { family: 'claude', name: 'work' })
      fake.procs = [`  500 ${h.path('Apps/Claude.app')}/Contents/MacOS/Claude --user-data-dir=${data}`]
      const map = await desktopStatuses(rt, await rt.accounts())
      assert.deepEqual(map.get('claude:work'), { app: 'Claude Desktop', installed: true, running: true })
      assert.deepEqual(map.get('claude:main'), { app: 'Claude Desktop', installed: true, running: false })
      assert.deepEqual(map.get('codex:work'), { app: 'Codex app', installed: true, running: false })
      assert.equal(map.has('claude:deepseek'), false, 'API accounts get no desktop app')
      assert.equal(map.has('grok:lab'), false, 'Grok Bot windows are App Profiles, not a grok desktop app')
      assert.equal(map.has('pi:main'), false, 'a family without a desktop app gets none')
      // Listing never asks Spotlight.
      assert.equal(fake.calls.filter((c) => c.cmd === '/usr/bin/mdfind').length, 0)
      const work = (await rt.accounts()).find((x) => x.ref === 'claude:work')!
      fake.procs = [`  501 /Apps/Claude Beta.app/Contents/MacOS/Claude --user-data-dir=${data}`]
      assert.equal(await desktopAppRuns(rt, work), true, 'another copy of the app uses its data')
      fake.procs = [`  501 /Apps/Claude Beta.app/Contents/MacOS/Claude --user-data-dir=${data}-2`]
      assert.equal(await desktopAppRuns(rt, work), false)
    })
  })
})

describe('sideby desktop: refusals', () => {
  it('refuses an API account, another platform, a family without an app, a missing app and a failed open; finds the app through Spotlight when it is somewhere else', async () => {
    await withFakeHome(async (h) => {
      const { rt, fake } = await setup(h)
      await refused(openDesktopApp(rt, 'claude:deepseek'), 'api-account')
      await refused(openDesktopApp(rt, 'pi:main'), 'no-desktop-app')
      await assert.rejects(openDesktopApp(rt, 'grok:lab'), (err: UserError) => {
        assert.equal(err.code, 'no-desktop-app')
        assert.match(
          err.message,
          /for Grok Bot, which signs in on its own, use `sideby desktop grok-bot:<name>`/,
        )
        return true
      })
      assert.equal(fake.calls.length, 0)

      const linux = fakeDeps([h.path('Apps')], 'linux')
      const onLinux = await createRuntime({ env: h.env, desktop: linux.deps })
      await refused(openDesktopApp(onLinux, 'claude:work'), 'not-macos')
      assert.equal(linux.calls.length, 0)
      assert.equal((await desktopStatuses(onLinux, await onLinux.accounts())).size, 0)

      const none = fakeDeps([h.path('Nothing')])
      const noApp = await createRuntime({ env: h.env, desktop: none.deps })
      await assert.rejects(openDesktopApp(noApp, 'claude:work'), (err: UserError) => {
        assert.equal(err.code, 'app-not-installed')
        assert.match(err.message, /install it from https:\/\/claude\.ai\/download/)
        return true
      })
      assert.deepEqual(
        none.calls.map((c) => c.cmd),
        ['/usr/bin/mdfind'],
      )
      assert.equal(
        await lstat(appDataDir(h.home, { family: 'claude', name: 'work' })).catch(() => null),
        null,
      )
    })
    await withFakeHome(async (h) => {
      const { rt, fake } = await setup(h)
      fake.openCode = 1
      await refused(openDesktopApp(rt, 'claude:work'), 'open-failed')
    })
    await withFakeHome(async (h) => {
      await seed(h)
      await h.write(
        'Elsewhere/Claude Beta.app/Contents/Info.plist',
        plist('com.anthropic.claudefordesktop', 'Claude'),
      )
      const f = fakeDeps([h.path('Nothing')])
      f.mdfind = `${h.path('.Trash/Claude.app')}\n${h.path('Elsewhere/Claude Beta.app')}\n`
      const rt = await createRuntime({ env: h.env, desktop: f.deps })
      const r = await openDesktopApp(rt, 'claude:main')
      assert.equal(r.appPath, h.path('Elsewhere/Claude Beta.app'), 'found through Spotlight')
    })
  })
})

describe('sideby desktop: claude_desktop_config.json', () => {
  it('never replaces a real file in the app data, and links nothing when the main file is empty or the app data is used', async () => {
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      const data = appDataDir(h.home, { family: 'claude', name: 'work' })
      const own = await h.write(`${SUPPORT}/sideby/claude/work/claude_desktop_config.json`, '{"own":true}\n')
      const r = await openDesktopApp(rt, 'claude:work')
      assert.deepEqual(r.linked, [])
      assert.equal(r.createdAppData, false)
      assert.equal((await lstat(own)).isFile(), true)
      assert.equal(await readFile(own, 'utf8'), '{"own":true}\n')
      assert.equal(join(data, 'claude_desktop_config.json'), own)
    })
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      await writeFile(join(h.home, SUPPORT, 'Claude/claude_desktop_config.json'), '{}\n')
      // App Data already used by the app: not new, so no link and no first-sign-in notice.
      await h.write(`${SUPPORT}/sideby/claude/work/Preferences`, '{}\n')
      const r = await openDesktopApp(rt, 'claude:work')
      assert.deepEqual(r.linked, [])
      assert.deepEqual(r.notices, [])
    })
  })

  it("checkAppData: nothing while the app's own mcpServers match, nor for the main account, an API account, a family without one, or no app data yet", async () => {
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      const file = `${SUPPORT}/sideby/claude/work/claude_desktop_config.json`
      // Claude Desktop replaces the link with its own file when it saves its preferences.
      await h.write(file, '{"preferences":{"own":true},"mcpServers":{}}\n')
      const before = await snapshot(h.home)
      assert.deepEqual(await checkAppData(rt.plugins, h.home, await rt.resolve('claude:work')), [])
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
    })
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      await h.mkdir(`${SUPPORT}/sideby/codex/work`)
      for (const ref of ['claude:main', 'claude:deepseek', 'claude:work', 'codex:work', 'grok:main'])
        assert.deepEqual(await checkAppData(rt.plugins, h.home, await rt.resolve(ref)), [], ref)
    })
  })

  it('checkAppData: other mcpServers and a missing link are fixable, and the fix writes only inside the app data', async () => {
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      await h.write(`${SUPPORT}/Claude/claude_desktop_config.json`, '{"mcpServers":{"fs":{"command":"x"}}}\n')
      const file = `${SUPPORT}/sideby/claude/work/claude_desktop_config.json`
      await h.write(file, '{"preferences":{"own":true}}\n')
      const rs = await checkAppData(rt.plugins, h.home, await rt.resolve('claude:work'))
      assert.equal(rs.length, 1)
      const r = rs[0]!
      assert.equal(r.item, 'app-data/claude_desktop_config.json#mcpServers')
      assert.equal(r.code, 'json-key.drift')
      assert.match(r.message, /^Claude Desktop data: mcpServers differs from the main account \(adds fs\)/)
      assert.ok(r.fixable && r.fix)
      const before = await snapshot(h.home)
      assert.equal((await r.fix()).ok, true)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [file])
      assert.equal((await lstat(h.path(file))).isFile(), true)
      assert.deepEqual(JSON.parse(await readFile(h.path(file), 'utf8')), {
        preferences: { own: true },
        mcpServers: { fs: { command: 'x' } },
      })
    })
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      await h.mkdir(`${SUPPORT}/sideby/claude/work2`)
      const rs = await checkAppData(rt.plugins, h.home, await rt.resolve('claude:work2'))
      assert.equal(rs.length, 1)
      const r = rs[0]!
      assert.equal(r.item, 'app-data/claude_desktop_config.json')
      assert.match(r.message, /^Claude Desktop data: /)
      assert.ok(r.fixable && r.fix)
      const before = await snapshot(h.home)
      assert.equal((await r.fix()).ok, true)
      const diff = diffSnapshots(before, await snapshot(h.home))
      assert.deepEqual(diff, [`${SUPPORT}/sideby/claude/work2/claude_desktop_config.json`])
      assert.equal(
        await readlink(h.path(`${SUPPORT}/sideby/claude/work2/claude_desktop_config.json`)),
        join(h.home, SUPPORT, 'Claude/claude_desktop_config.json'),
      )
    })
  })

  it('checkAppData: a server only the app has is removed only with --force, keeping the rest of the file', async () => {
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      const file = `${SUPPORT}/sideby/claude/work/claude_desktop_config.json`
      await h.write(file, '{"mcpServers":{"mine":{"command":"y"}}}\n')
      const rs = await checkAppData(rt.plugins, h.home, await rt.resolve('claude:work'))
      assert.equal(rs.length, 1)
      assert.equal(rs[0]!.code, 'json-key.would-remove')
      assert.ok(!(rs[0]!.fixable && rs[0]!.fix))
      assert.equal(await readFile(h.path(file), 'utf8'), '{"mcpServers":{"mine":{"command":"y"}}}\n')
    })
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      const file = `${SUPPORT}/sideby/claude/work/claude_desktop_config.json`
      await h.write(file, '{"mcpServers":{"mine":{"command":"y"}},"other":1}\n')
      const rs = await checkAppData(rt.plugins, h.home, await rt.resolve('claude:work'), true)
      assert.equal(rs.length, 1)
      assert.equal(rs[0]!.code, 'json-key.drift')
      assert.ok(rs[0]!.fixable && rs[0]!.fix)
      assert.equal((await rs[0]!.fix!()).ok, true)
      assert.deepEqual(JSON.parse(await readFile(h.path(file), 'utf8')), { mcpServers: {}, other: 1 })
    })
  })

  it('doctor merges the app data checks, applies their fixes, keeps them out of shared.total and never replaces a real file the app wrote', async () => {
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      // claude:work: a real file where the link belongs; claude:work2: nothing there yet.
      await h.write(`${SUPPORT}/sideby/claude/work/claude_desktop_config.json`, '{"own":true}\n')
      const plain = await rt.doctor({ target: 'claude:work2' })
      await h.mkdir(`${SUPPORT}/sideby/claude/work2`)
      const report = await rt.doctor({ target: 'claude', fix: true })
      // Its mcpServers match the main account's, so the app's own copy is fine.
      const work = report.accounts.find((a) => a.ref === 'claude:work')!
      assert.equal(
        work.findings.some((x) => x.item.startsWith('app-data/')),
        false,
      )
      assert.equal(
        await readFile(h.path(`${SUPPORT}/sideby/claude/work/claude_desktop_config.json`), 'utf8'),
        '{"own":true}\n',
      )
      const work2 = report.accounts.find((a) => a.ref === 'claude:work2')!
      assert.deepEqual(work2.shared, plain.accounts[0]!.shared)
      assert.ok(
        report.fixes.some(
          (x) => x.account === 'claude:work2' && x.item === 'app-data/claude_desktop_config.json' && x.ok,
        ),
      )
      assert.equal(
        await readlink(h.path(`${SUPPORT}/sideby/claude/work2/claude_desktop_config.json`)),
        join(h.home, SUPPORT, 'Claude/claude_desktop_config.json'),
      )
      const main = report.accounts.find((a) => a.ref === 'claude:main')!
      assert.equal(
        main.findings.some((x) => x.item.startsWith('app-data/')),
        false,
      )
    })
    await withFakeHome(async (h) => {
      const { rt } = await setup(h)
      await openDesktopApp(rt, 'claude:work')
      const link = h.path(`${SUPPORT}/sideby/claude/work/claude_desktop_config.json`)
      await unlink(link)
      await writeFile(link, '{"written":"by the app"}\n')
      const report = await rt.doctor({ target: 'claude:work', fix: true })
      assert.deepEqual(
        report.accounts[0]!.findings.filter((x) => x.item.startsWith('app-data/')),
        [],
        'the app wrote a file over the link',
      )
      assert.equal(
        await readFile(link, 'utf8'),
        '{"written":"by the app"}\n',
        'the app wrote a file over the link',
      )
    })
  })
})
