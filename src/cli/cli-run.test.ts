import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmod, readFile, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  diffSnapshots,
  type FakeHome,
  fakeHost,
  readHostLog,
  snapshot,
  withFakeHome,
} from '../../testing/index.ts'
import { checkSchema, codexMain, MAIN, sideby, sidebySpawn } from './cli-test-helpers.ts'

describe('a config written by a newer sideby (ADR-0080)', () => {
  it('lists, checks and reads config; says which key it ignores; refuses a new one', async () => {
    await withFakeHome(async (h) => {
      await codexMain(h)
      await fakeHost(h, 'codex')
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({ futureTop: true, claude: { futureKey: 1, carryTrust: true } }),
      )
      const list = await sideby(h, ['list'])
      assert.equal(list.code, 0, list.err)
      assert.match(list.out, /codex:main/)
      assert.match(list.err, /config key "claude\.futureKey" is not one sideby .* knows/)
      assert.match(list.err, /sideby config unset futureTop --yes/)
      const json = await sideby(h, ['list', '--json'])
      assert.equal(json.code, 0)
      checkSchema('list', json.out)
      const doctor = await sideby(h, ['doctor'])
      assert.match(doctor.out, /! config key "futureTop"/)
      // Reading the config touches no Host directory (what `pnpm local` runs to check a build).
      const before = await snapshot(h.home)
      const get = await sideby(h, ['config', 'get', '--json'])
      assert.equal(get.code, 0, get.err)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
      const typo = await sideby(h, ['config', 'set', 'claude.typoKey', 'true', '--yes', '--json'])
      assert.notEqual(typo.code, 0)
      assert.match(typo.out, /not a config key/)
      assert.equal((await sideby(h, ['config', 'unset', 'futureTop', '--yes'])).code, 0)
      assert.equal((await sideby(h, ['config', 'set', 'claude.carryTrust', 'false', '--yes'])).code, 0)
      assert.deepEqual(JSON.parse(await readFile(h.path('.config/sideby/config.json'), 'utf8')), {
        claude: { futureKey: 1, carryTrust: false },
      })
    })
  })
})

describe('run', () => {
  it('isolates the account: select variable, cleared hijack variables, file-store login, args', async () => {
    await withFakeHome(async (h) => {
      await codexMain(h)
      await fakeHost(h, 'codex')
      assert.equal((await sideby(h, ['new', 'codex', 'work'])).code, 0)
      const r = await sideby(h, ['run', 'work', '--', '--resume', 'x y'], {
        OPENAI_API_KEY: 'leak',
        CODEX_HOME: '/wrong',
      })
      assert.equal(r.code, 0, r.err)
      const [rec] = await readHostLog(h, 'codex')
      assert.equal(rec!.env.CODEX_HOME, h.path('.codex-work'))
      assert.equal(rec!.env.OPENAI_API_KEY, undefined)
      assert.deepEqual(rec!.argv, ['-c', 'cli_auth_credentials_store="file"', '--resume', 'x y'])

      await sideby(h, ['run', 'codex:main', 'exec', 'hi'], { CODEX_HOME: '/wrong' })
      const main = (await readHostLog(h, 'codex'))[1]!
      assert.equal(main.env.CODEX_HOME, undefined)
      assert.deepEqual(main.argv, ['exec', 'hi'])

      await sidebySpawn(h, ['login', 'codex:work'])
      assert.deepEqual((await readHostLog(h, 'codex'))[2]!.argv, [
        '-c',
        'cli_auth_credentials_store="file"',
        'login',
      ])
    })
  })

  it('loads an API account Secret File only into the host and enforces mode 600', async () => {
    await withFakeHome(async (h) => {
      await codexMain(h)
      await fakeHost(h, 'codex')
      // An API account copies config.toml; a FIFO cannot be copied, so creation is only partly done.
      const { execFileSync } = await import('node:child_process')
      const { rename } = await import('node:fs/promises')
      await rename(h.path('.codex/config.toml'), h.path('.codex/config.toml.real'))
      execFileSync('mkfifo', [h.path('.codex/config.toml')])
      const partial = await sideby(h, ['new', 'codex', 'partial', '--api'])
      assert.equal(partial.code, 1)
      assert.match(partial.out, /with problems; see below/)
      assert.doesNotMatch(partial.out, /✓ created/)
      const { rm } = await import('node:fs/promises')
      await rm(h.path('.codex/config.toml'))
      await rename(h.path('.codex/config.toml.real'), h.path('.codex/config.toml'))
      const created = await sidebySpawn(h, ['new', 'codex', 'relay', '--api', '--json'])
      checkSchema('new', created.out)
      const secret = h.path('.codex-relay', 'proxy.env')
      assert.equal((await stat(secret)).mode & 0o777, 0o600)
      await writeFile(
        secret,
        'export OPENAI_BASE_URL="https://relay.invalid/v1"\nMASTER=sk-test # comment\nOPENAI_API_KEY="$MASTER"\nNOTIFY=$HOME/bin/notify\n',
      )
      assert.equal((await sideby(h, ['run', 'relay'])).code, 0)
      const [rec] = await readHostLog(h, 'codex')
      assert.equal(rec!.env.OPENAI_BASE_URL, 'https://relay.invalid/v1')
      assert.equal(rec!.env.OPENAI_API_KEY, 'sk-test')
      assert.equal(rec!.env.NOTIFY, h.path('bin/notify'))

      await chmod(secret, 0o644)
      const loose = await sideby(h, ['run', 'relay'])
      assert.equal(loose.code, 1)
      assert.match(loose.err, /chmod 600/)
      assert.doesNotMatch(loose.err, /sk-test/)

      await chmod(secret, 0o600)
      await writeFile(secret, 'OPENAI_API_KEY=ok\nthis is not valid\n')
      const bad = await sideby(h, ['run', 'relay'])
      assert.equal(bad.code, 1)
      assert.match(bad.err, /proxy\.env:2: expected KEY=VALUE/)
      assert.doesNotMatch(bad.err, /this is not valid/)
      assert.equal((await readHostLog(h, 'codex')).length, 1)

      // A config alias starts the same account.
      await writeFile(secret, 'OPENAI_API_KEY=ok\n')
      await h.write('.config/sideby/config.json', JSON.stringify({ aliases: { rl: 'codex:relay' } }))
      assert.equal((await sideby(h, ['run', 'rl'])).code, 0)
      assert.equal((await readHostLog(h, 'codex')).at(-1)!.env.CODEX_HOME, h.path('.codex-relay'))
    })
  })

  it('returns the host exit code, and 128+n when a signal ends it', async () => {
    await withFakeHome(async (h) => {
      await codexMain(h)
      await fakeHost(h, 'codex', { exitCode: 3 })
      assert.equal((await sideby(h, ['run', 'codex:main'])).code, 3)
      await fakeHost(h, 'codex', { selfSignal: 'SIGTERM' })
      assert.equal((await sideby(h, ['run', 'codex:main'])).code, 143)
    })
  })

  it('tells a broken install (a dangling link on PATH) from a missing one, with the install command, and explains an ambiguous name', async () => {
    await withFakeHome(async (h) => {
      await h.write('.pi/agent/AGENTS.md', '# rules\n')
      await codexMain(h)
      // What an upgrade cut off half way leaves: the link stays, its target is gone.
      await symlink(join(h.bin, 'gone', 'cli.js'), join(h.bin, 'pi'))
      const listed = await sideby(h, ['list', '--json'])
      assert.equal(listed.code, 0)
      const data = JSON.parse(listed.out)
      const pi = data.families.find((f: { id: string }) => f.id === 'pi')
      assert.equal(pi.installed, false)
      assert.equal(pi.brokenBin, join(h.bin, 'pi'))
      assert.equal(pi.installCommand, 'curl -fsSL https://pi.dev/install.sh | sh')
      const codex = data.families.find((f: { id: string }) => f.id === 'codex')
      assert.equal(codex.installed, false)
      assert.equal(codex.brokenBin, undefined)
      assert.equal(data.accounts.find((a: { ref: string }) => a.ref === 'pi:main').hostInstalled, false)
      const text = await sideby(h, ['list'])
      assert.match(text.out, /\(host install broken\)/)
      assert.match(
        text.out,
        /pi's install is broken .*reinstall it: `curl -fsSL https:\/\/pi\.dev\/install\.sh \| sh`/,
      )
      assert.match(text.out, /Codex is not installed; install it: https:\/\/github\.com\/openai\/codex/)
      const run = await sideby(h, ['run', 'pi:main'])
      assert.equal(run.code, 1)
      assert.match(run.err, /pi is not installed.*`curl -fsSL https:\/\/pi\.dev\/install\.sh \| sh`/)
    })
    await withFakeHome(async (h) => {
      await codexMain(h)
      const missing = await sideby(h, ['run', 'codex:main'])
      assert.equal(missing.code, 1)
      assert.match(missing.err, /Codex is not installed.*github\.com\/openai\/codex/)
      await h.write('.codex-work/config.toml', '')
      await h.write('.grok/config.toml', 'model = "g"\n')
      await h.write('.grok-work/config.toml', '')
      const amb = await sideby(h, ['run', 'work'])
      assert.equal(amb.code, 1)
      assert.match(amb.err, /ambiguous; use one of: codex:work, grok:work/)
      const unknown = await sideby(h, ['frobnicate'])
      assert.equal(unknown.code, 2)
      // Missing accounts or families are 1; only malformed command lines are 2.
      assert.equal((await sideby(h, ['quota', 'setup', 'nofamily'])).code, 1)
      assert.equal((await sideby(h, ['doctor', 'nosuch'])).code, 1)
      assert.equal((await sideby(h, ['new', 'codex'])).code, 2)
      const passthrough = await sideby(h, ['run', 'nosuch', '--', '--json'])
      assert.equal(passthrough.out, '')
      assert.match(passthrough.err, /no account named nosuch/)
    })
  })
})

describe('signals', () => {
  async function startSleeping(h: FakeHome) {
    await codexMain(h)
    await fakeHost(h, 'codex', { sleep: 5 })
    const child = spawn(process.execPath, [MAIN, 'run', 'codex:main'], {
      env: h.env as NodeJS.ProcessEnv,
      detached: true,
      stdio: 'ignore',
    })
    const exited = new Promise<number | null>((r) => child.on('exit', (code) => r(code)))
    for (let i = 0; i < 100 && (await readHostLog(h, 'codex')).length === 0; i++)
      await new Promise((r) => setTimeout(r, 50))
    return { child, exited }
  }

  it('a terminal Ctrl+C (signal to the whole process group) and a SIGTERM sent only to sideby reach the host once; sideby survives and reports it', async () => {
    await withFakeHome(async (h) => {
      const { child, exited } = await startSleeping(h)
      process.kill(-child.pid!, 'SIGINT')
      assert.equal(await exited, 100)
      const signals = (await readHostLog(h, 'codex')).filter((r) => r.signal).map((r) => r.signal)
      assert.deepEqual(signals, ['SIGINT'])
    })
    await withFakeHome(async (h) => {
      const { child, exited } = await startSleeping(h)
      child.kill('SIGTERM')
      assert.equal(await exited, 100, 'SIGTERM to sideby only')
      const signals = (await readHostLog(h, 'codex')).filter((r) => r.signal).map((r) => r.signal)
      assert.deepEqual(signals, ['SIGTERM'], 'forwarded exactly once')
    })
  })
})
