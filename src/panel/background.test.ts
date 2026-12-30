import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { type FakeHome, fakeHost, withFakeHome } from '../../testing/index.ts'
import { runMain, spawnMain } from '../cli/cli-test-helpers.ts'
import { resolvePaths } from '../core/paths.ts'
import { processStartTime } from './background.ts'
import { isSidebyPanel, panelOwner } from './server.ts'

const sideby = (env: Record<string, string>, args: string[]) => runMain(args, { env })
const sidebyChild = (env: Record<string, string>, args: string[]) => spawnMain(args, { env })

const pidFile = (h: FakeHome) => `${resolvePaths(h.env).stateDir}/panel.json`

async function readPid(h: FakeHome): Promise<{ pid: number; port: number; url: string } | undefined> {
  try {
    return JSON.parse(await readFile(pidFile(h), 'utf8'))
  } catch {
    return undefined
  }
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('background panel', () => {
  it('starts detached, finds Hosts through the login shell, is reused, and stops', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude')
      const hostDir = await h.mkdir('.local/bin')
      const { rename } = await import('node:fs/promises')
      await rename(`${h.bin}/claude`, `${hostDir}/claude`)
      const shell = await h.write(
        'login-shell',
        `#!/bin/sh\necho "rc noise"\nPATH="${hostDir}:$PATH"; export PATH\n/bin/sh -c "$2"\n`,
        0o755,
      )
      const env = { ...(h.env as Record<string, string>), PATH: '/usr/bin:/bin', SHELL: shell }
      const port = 30000 + Math.floor(Math.random() * 20000)
      let pid: number | undefined
      try {
        const first = await sidebyChild(env, ['ui', '--background', '--no-open', '--port', String(port)])
        assert.equal(first.code, 0, first.err)
        assert.match(first.out, /in the background; stop it with `sideby ui --stop`/)
        const rec = await readPid(h)
        assert.ok(rec, 'pid file written')
        pid = rec.pid
        assert.ok(first.out.includes(rec.url))
        assert.ok(await isSidebyPanel(rec.port, panelOwner(h.env.HOME)))

        const state = (await (await fetch(`${rec.url}api/state`)).json()) as {
          families: { id: string; installed: boolean }[]
        }
        assert.equal(state.families.find((f) => f.id === 'claude')?.installed, true)
        const log = await readFile(`${resolvePaths(h.env).stateDir}/panel.log`, 'utf8')
        assert.match(log, /host PATH: from the login shell/)

        const second = await sideby(env, ['ui', '--background', '--no-open', '--port', String(port)])
        assert.equal(second.code, 0, second.err)
        assert.match(second.out, /already running at/)
        assert.ok(second.out.includes(rec.url))
        assert.equal((await readPid(h))?.pid, pid, 'no second server')

        const stop = await sideby(env, ['ui', '--stop'])
        assert.equal(stop.code, 0, stop.err)
        assert.match(stop.out, /stopped the background panel/)
        assert.equal(alive(pid), false)
        assert.equal(await readPid(h), undefined)
        assert.equal(await isSidebyPanel(rec.port, panelOwner(h.env.HOME)), false)

        const again = await sideby(env, ['ui', '--stop'])
        assert.equal(again.code, 0)
        assert.match(again.out, /No background panel is running/)
        assert.equal(
          (await sideby(env, ['ui', '--stop', '--background'])).code,
          2,
          '--stop takes no other option',
        )
      } finally {
        if (pid && alive(pid)) process.kill(pid, 'SIGKILL')
      }
    })
  })

  it('never signals a process that is not this sideby panel: a live non-panel, a reused pid, another detached panel', async () => {
    await withFakeHome(async (h) => {
      const env = { ...(h.env as Record<string, string>), SHELL: '/bin/sh' }
      const { mkdir } = await import('node:fs/promises')
      await mkdir(resolvePaths(h.env).stateDir, { recursive: true })
      await writeFile(
        pidFile(h),
        JSON.stringify({ pid: process.pid, port: 1, url: 'http://127.0.0.1:1/', startedAt: '' }),
      )
      const notPanel = await sideby(env, ['ui', '--stop'])
      assert.equal(notPanel.code, 0, notPanel.err)
      assert.match(notPanel.out, /removed a stale pid file/)
      assert.equal(await readPid(h), undefined)
      const fake = spawn(
        process.execPath,
        ['-e', 'setInterval(() => {}, 1000)', '--', 'ui', '--serve-detached', '--no-open', '--port', '1'],
        { stdio: 'ignore' },
      )
      let otherPid: number | undefined
      try {
        await new Promise((r) => fake.once('spawn', r))
        const start = await processStartTime(fake.pid!)
        assert.ok(start, 'ps reports a start time')
        const port = 30000 + Math.floor(Math.random() * 20000)
        const rec = { pid: fake.pid, port, url: `http://127.0.0.1:${port}/`, startedAt: '', instance: 'abc' }

        const otherStart = start.startsWith('ticks:') ? 'ticks:1' : 'Mon Jan  1 00:00:00 2001'
        await writeFile(pidFile(h), JSON.stringify({ ...rec, processStart: otherStart }))
        let r = await sideby(env, ['ui', '--stop'])
        assert.equal(r.code, 0, r.err)
        assert.match(r.out, /removed a stale pid file/)
        assert.equal(alive(fake.pid!), true, 'not signalled')
        assert.equal(await readPid(h), undefined)

        await writeFile(pidFile(h), JSON.stringify({ ...rec, processStart: start }))
        r = await sideby(env, ['ui', '--stop'])
        assert.equal(alive(fake.pid!), true, 'not signalled')
        assert.equal(r.code, 1)
        assert.match(r.err, /does not answer/)

        if (start.startsWith('ticks:')) {
          await writeFile(pidFile(h), JSON.stringify({ ...rec, processStart: 'Mon Jan  1 00:00:00 2001' }))
          r = await sideby(env, ['ui', '--stop'])
          assert.equal(alive(fake.pid!), true, 'not signalled')
          assert.equal(r.code, 1)
          assert.match(r.err, /does not answer/)
        }

        const otherState = h.path('other-state')
        const otherEnv = { ...env, XDG_STATE_HOME: otherState }
        const started = await sideby(otherEnv, ['ui', '--background', '--no-open', '--port', String(port)])
        assert.equal(started.code, 0, started.err)
        const real = JSON.parse(await readFile(`${otherState}/sideby/panel.json`, 'utf8'))
        otherPid = real.pid
        assert.match(real.instance, /^[0-9a-f]{32}$/)
        await writeFile(pidFile(h), JSON.stringify({ ...real, instance: 'not-this-one' }))
        r = await sideby(env, ['ui', '--stop'])
        assert.equal(r.code, 0, r.err)
        assert.match(r.out, /removed a stale pid file/)
        assert.equal(alive(real.pid), true, 'the other panel keeps running')
        assert.ok(await isSidebyPanel(real.port, panelOwner(h.env.HOME)))

        r = await sideby(otherEnv, ['ui', '--stop'])
        assert.equal(r.code, 0, r.err)
        assert.equal(alive(real.pid), false)
      } finally {
        fake.kill('SIGKILL')
        if (otherPid && alive(otherPid)) process.kill(otherPid, 'SIGKILL')
      }
    })
  })
})
