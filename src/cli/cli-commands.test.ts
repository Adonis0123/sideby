import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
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
import { checkSchema, codexMain, sideby, sidebySpawn } from './cli-test-helpers.ts'

describe('plugins', () => {
  async function writePlugin(h: FakeHome, name: string, body: string, mode = 0o755) {
    const dir = h.path('.config/sideby/plugins', name)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'plugin.json'), JSON.stringify({ name, version: '1.0.0' }))
    await writeFile(join(dir, 'index.ts'), body)
    await chmod(dir, mode)
    return dir
  }

  it('a launch.before or account.create.before abort stops the host or `new` (no folder) with exit 1 and names the plugin', async () => {
    await withFakeHome(async (h) => {
      await codexMain(h)
      await fakeHost(h, 'codex')
      await writePlugin(
        h,
        'gateway',
        `export default { name: 'gateway', register(api) { api.on('launch.before', { family: 'codex' }, () => { throw api.abort('gateway is down') }) } }\n`,
      )
      const r = await sideby(h, ['run', 'codex:main'])
      assert.equal(r.code, 1)
      assert.match(r.err, /\[gateway\] gateway is down/)
      assert.equal((await readHostLog(h, 'codex')).length, 0)
    })
    await withFakeHome(async (h) => {
      await codexMain(h)
      await writePlugin(
        h,
        'one-login',
        `export default { name: 'one-login', register(api) { api.on('account.create.before', { family: 'codex' }, (ctx) => { if (!ctx.api) throw api.abort('codex:' + ctx.name + ' would share a login; use --api') }) } }\n`,
      )
      const before = await snapshot(h.home)
      const r = await sideby(h, ['new', 'codex', 'work'])
      assert.equal(r.code, 1)
      assert.match(r.err, /sideby: \[one-login\] codex:work would share a login; use --api/)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
      const asJson = await sideby(h, ['new', 'codex', 'work', '--json'])
      assert.equal(asJson.code, 1)
      assert.match(JSON.parse(asJson.out).error, /would share a login/)
      assert.equal((await sideby(h, ['new', 'codex', 'work', '--api'])).code, 0)
    })
  })

  it('a hook can add environment variables, and sees only its own settings', async () => {
    await withFakeHome(async (h) => {
      await codexMain(h)
      await fakeHost(h, 'codex')
      await writePlugin(
        h,
        'env-adder',
        `export default { name: 'env-adder', register(api) { api.on('launch.before', (ctx) => { ctx.env.FROM_PLUGIN = String(ctx.config.value); ctx.args.push('--added') }) } }\n`,
      )
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({ plugins: { 'env-adder': { value: 'kept-out-of-the-listing' } } }),
      )
      assert.equal((await sideby(h, ['run', 'codex:main'])).code, 0)
      const [rec] = await readHostLog(h, 'codex')
      assert.equal(rec!.env.FROM_PLUGIN, 'kept-out-of-the-listing')
      assert.deepEqual(rec!.argv, ['--added'])
      const listed = await sideby(h, ['plugins', '--json'])
      const data = checkSchema('plugins', listed.out) as { plugins: { name: string; configKeys: string[] }[] }
      assert.deepEqual(data.plugins.find((p) => p.name === 'env-adder')!.configKeys, ['value'])
      // A value no temporary folder name can hold by chance, as a short number can.
      assert.doesNotMatch(listed.out, /kept-out-of-the-listing/)
    })
  })

  it('refuses a plugin directory others can write, and reports it', async () => {
    await withFakeHome(async (h) => {
      await codexMain(h)
      await fakeHost(h, 'codex')
      await writePlugin(h, 'loose', `export default { name: 'loose', register() {} }\n`, 0o777)
      const r = await sideby(h, ['plugins', '--json'])
      assert.equal(r.code, 1)
      const data = checkSchema('plugins', r.out)
      assert.match(JSON.stringify(data.errors), /writable by group or others/)
      assert.equal((await sideby(h, ['run', 'codex:main'])).code, 0)
    })
  })
})

describe('short commands', () => {
  it('new --alias and alias add/rm change the aliases, rewrite shellInitFile like shell-init prints, and refuse a bad alias first', async () => {
    await withFakeHome(async (h) => {
      await codexMain(h)
      await fakeHost(h, 'codex')
      await h.write(
        '.config/sideby/config.json',
        `${JSON.stringify({ $schema: 'x', aliases: { codex002: 'codex:002' }, shellInitFile: { zsh: '~/.config/sideby/shell-init.zsh' } }, null, 2)}\n`,
      )
      const bad = await sideby(h, ['new', 'codex', 'work', '--alias', 'cd'])
      assert.equal(bad.code, 1)
      assert.match(bad.err, /shell keyword.*nothing was created/)
      assert.equal(await stat(h.path('.codex-work')).catch(() => null), null)

      const r = await sideby(h, ['new', 'codex', '003', '--alias', 'codex003', '--json'])
      assert.equal(r.code, 0, r.out + r.err)
      const data = checkSchema('new', r.out)
      assert.deepEqual(data.alias, { name: 'codex003', added: true })
      const config = JSON.parse(await readFile(h.path('.config/sideby/config.json'), 'utf8'))
      assert.deepEqual(Object.keys(config), ['$schema', 'aliases', 'shellInitFile'])
      assert.deepEqual(config.aliases, { codex002: 'codex:002', codex003: 'codex:003' })
      const file = await readFile(h.path('.config/sideby/shell-init.zsh'), 'utf8')
      assert.equal(file, (await sideby(h, ['shell-init', 'zsh'])).out)
      assert.match(file, /^function codex003 \{ command sideby run 'codex003' -- "\$@"; \}$/m)

      // --write regenerates on demand, and says what to configure when nothing is.
      await writeFile(h.path('.config/sideby/shell-init.zsh'), `${file}# stale\n`)
      const w = await sideby(h, ['shell-init', '--write'])
      assert.equal(w.code, 0, w.err)
      assert.match(w.out, /updated ~\/\.config\/sideby\/shell-init\.zsh/)
      assert.equal(await readFile(h.path('.config/sideby/shell-init.zsh'), 'utf8'), file)
      const none = await sideby(h, ['shell-init', 'bash', '--write'])
      assert.equal(none.code, 1)
      assert.match(none.err, /no shellInitFile\.bash .*"shellInitFile"/)
      assert.equal((await sideby(h, ['shell-init'])).code, 2)
    })
    await withFakeHome(async (h) => {
      await codexMain(h)
      await fakeHost(h, 'codex')
      assert.equal((await sideby(h, ['new', 'codex', 'work'])).code, 0)
      const configFile = '.config/sideby/config.json'
      await h.write(
        configFile,
        JSON.stringify({
          accounts: { 'codex:work': { args: ['--a'] } },
          aliases: { cx: 'codex:work' },
          shellInitFile: { zsh: '~/.config/sideby/shell-init.zsh' },
        }),
      )
      // The target may be a name or another alias; the config keeps the Account ref.
      const r = await sideby(h, ['alias', 'add', 'cx-m', 'cx', '--json', '--', '--model', 'm'])
      assert.equal(r.code, 0, r.out + r.err)
      const data = checkSchema('alias', r.out)
      assert.equal(data.status, 'added')
      assert.equal(data.account, 'codex:work')
      assert.deepEqual(data.args, ['--model', 'm'])
      const config = JSON.parse(await readFile(h.path(configFile), 'utf8'))
      assert.deepEqual(config.aliases, {
        cx: 'codex:work',
        'cx-m': { account: 'codex:work', args: ['--model', 'm'] },
      })
      const file = await readFile(h.path('.config/sideby/shell-init.zsh'), 'utf8')
      assert.equal(file, (await sideby(h, ['shell-init', 'zsh'])).out)
      assert.match(file, /^function cx-m \{ command sideby run 'cx-m' -- "\$@"; \}$/m)

      // Family args, then the Account's, then the alias's, then the user's; login and doctor ignore the alias's.
      assert.equal((await sideby(h, ['run', 'cx-m', '--', '--resume'])).code, 0)
      assert.equal((await sideby(h, ['login', 'cx-m'])).code, 0)
      const [run, login] = await readHostLog(h, 'codex')
      assert.deepEqual(run!.argv, [
        '-c',
        'cli_auth_credentials_store="file"',
        '--a',
        '--model',
        'm',
        '--resume',
      ])
      assert.equal(run!.env.CODEX_HOME, h.path('.codex-work'))
      assert.deepEqual(login!.argv, ['-c', 'cli_auth_credentials_store="file"', 'login'])
      const doctor = checkSchema('doctor', (await sideby(h, ['doctor', 'cx-m', '--json'])).out)
      assert.deepEqual(
        (doctor.accounts as { ref: string }[]).map((a) => a.ref),
        ['codex:work'],
      )

      // Adding it again is a no-op; other arguments, a missing Account or a bad name change nothing.
      const written = await readFile(h.path(configFile), 'utf8')
      const again = await sideby(h, ['alias', 'add', 'cx-m', 'codex:work', '--', '--model', 'm'])
      assert.equal(again.code, 0, again.err)
      assert.match(again.out, /already in the config/)
      const other = await sideby(h, ['alias', 'add', 'cx-m', 'codex:work', '--', '--model', 'n'])
      assert.equal(other.code, 1)
      assert.match(other.err, /already starts codex:work with --model m; .*sideby alias rm cx-m/)
      const missing = await sideby(h, ['alias', 'add', 'cx9', 'codex:nope', '--json'])
      assert.equal(missing.code, 1)
      assert.match(
        checkSchema('error', missing.out).error as string,
        /no account codex:nope; run `sideby list`/,
      )
      assert.equal((await sideby(h, ['alias', 'add', 'cd', 'codex:work'])).code, 1)
      assert.equal(await readFile(h.path(configFile), 'utf8'), written)
      assert.equal((await sideby(h, ['alias', 'add', 'cx9'])).code, 2)
      const noSep = await sideby(h, ['alias', 'add', 'cx9', 'codex:work', '--model', 'm'])
      assert.equal(noSep.code, 2)
      assert.match(noSep.err, /unknown option --model; put Host arguments after `--`/)
      assert.equal((await sideby(h, ['alias', 'rm', 'cx9', '--', '-x'])).code, 2)

      const rm = await sideby(h, ['alias', 'rm', 'cx-m', '--json'])
      assert.equal(rm.code, 0, rm.err)
      const removed = checkSchema('alias', rm.out)
      assert.equal(removed.status, 'removed')
      assert.deepEqual(removed.args, ['--model', 'm'])
      assert.deepEqual(JSON.parse(await readFile(h.path(configFile), 'utf8')).aliases, { cx: 'codex:work' })
      assert.doesNotMatch(await readFile(h.path('.config/sideby/shell-init.zsh'), 'utf8'), /cx-m/)
      const absent = await sideby(h, ['alias', 'rm', 'cx-m', '--json'])
      assert.equal(absent.code, 0)
      assert.equal(checkSchema('alias', absent.out).status, 'absent')
    })
  })
})

describe('read-only commands', () => {
  it('list, doctor, quota and shell-init never write into host directories; JSON matches the schemas', async () => {
    await withFakeHome(async (h) => {
      await codexMain(h)
      await fakeHost(h, 'codex')
      await sideby(h, ['new', 'codex', 'work'])
      await h.write('.config/sideby/config.json', JSON.stringify({ aliases: { cx2: 'codex:work' } }))
      const before = await snapshot(h.home)
      checkSchema('list', (await sideby(h, ['list', '--json'])).out)
      checkSchema('doctor', (await sideby(h, ['doctor', '--json'])).out)
      checkSchema('quota', (await sideby(h, ['quota', '--json'])).out)
      const init = await sideby(h, ['shell-init', 'zsh'])
      assert.match(init.out, /sideby-codex-work\(\) \{ command sideby run 'codex:work' -- "\$@"; \}/)
      assert.match(init.out, /function cx2 \{ command sideby run 'cx2' -- "\$@"; \}/)
      // bash accepts these names outside POSIX mode: the script parses and the functions are callable.
      const { execFileSync } = await import('node:child_process')
      const bashInit = (await sideby(h, ['shell-init', 'bash'])).out
      const typed = execFileSync('/bin/bash', [
        '-c',
        `${bashInit}\ntype sideby-codex-work cx2 >/dev/null && echo ok`,
      ]).toString()
      assert.equal(typed.trim(), 'ok')
      // A user's own zsh alias of the same name must not break the script: every function is still defined.
      const zshPath = '/bin/zsh'
      if (await stat(zshPath).catch(() => null)) {
        // Outside the fake HOME, which this test checks for writes.
        const file = join(h.bin, 'init.zsh')
        await writeFile(file, (await sideby(h, ['shell-init', 'zsh'])).out)
        const zsh = execFileSync(zshPath, [
          '-fc',
          `alias cx2=echo; eval "$(cat '${file}')"; type sideby-codex-work cx2 >/dev/null && echo ok`,
        ]).toString()
        assert.equal(zsh.trim(), 'ok')
      }
      // An alias also works wherever an account is named.
      const doctorAlias = JSON.parse((await sideby(h, ['doctor', 'cx2', '--json'])).out)
      assert.deepEqual(
        doctorAlias.accounts.map((a: { ref: string }) => a.ref),
        ['codex:work'],
      )
      // Only sideby's own state directory (and its parents) may appear.
      const changed = diffSnapshots(before, await snapshot(h.home)).filter(
        (p) => !['.local', '.local/state'].includes(p) && !p.startsWith('.local/state/sideby'),
      )
      assert.deepEqual(changed, [])
    })
  })

  it('reports a broken config with the fix', async () => {
    await withFakeHome(async (h) => {
      await h.write('.config/sideby/config.json', '{ "aliases": ')
      const r = await sideby(h, ['list'])
      assert.equal(r.code, 1)
      assert.match(r.err, /not valid JSON.*fix the syntax/)
      await h.write('.config/sideby/config.json', JSON.stringify({ pluginDirs: 'nope' }))
      const r2 = await sideby(h, ['list', '--json'])
      assert.equal(r2.code, 1)
      checkSchema('error', r2.out)
      assert.equal(await readFile(h.path('.config/sideby/config.json'), 'utf8'), '{"pluginDirs":"nope"}')
    })
  })
})

describe('model (spec §3.19) and the confirmation exit code', () => {
  it('shows the model and effort; model and quota setup preview a change with exit 10, changing nothing, and write only with --yes', async () => {
    await withFakeHome(async (h) => {
      await h.write('.claude/settings.json', '{"model":"sonnet"}\n')
      await fakeHost(h, 'claude')
      const shown = await sideby(h, ['model', 'claude:main'])
      assert.equal(shown.code, 0)
      assert.match(shown.out, /model {3}sonnet {2}\(from the host config\)/)
      const data = checkSchema('model', (await sidebySpawn(h, ['model', 'claude:main', '--json'])).out)
      assert.deepEqual(data.model, { value: 'sonnet', from: 'host' })
      const preview = await sideby(h, ['model', 'claude:main', 'opus', '--effort', 'high'])
      assert.equal(preview.code, 10)
      await assert.rejects(readFile(h.path('.config/sideby/config.json'), 'utf8'))
      const done = await sideby(h, ['model', 'claude:main', 'opus', '--effort', 'high', '--yes', '--json'])
      assert.equal(done.code, 0)
      const out = checkSchema('model', done.out) as { change: { applied: boolean; args: string[] } }
      assert.equal(out.change.applied, true)
      assert.deepEqual(out.change.args, ['--model', 'opus', '--effort', 'high'])
      assert.equal(JSON.parse(await readFile(h.path('.claude/settings.json'), 'utf8')).model, 'sonnet')
      const bad = await sideby(h, ['model', 'claude:main', '--effort', 'huge', '--json'])
      assert.equal(bad.code, 1)
      assert.equal(JSON.parse(bad.out).code, 'bad-value')
      assert.equal((await sideby(h, ['model', 'claude:main', '--yes'])).code, 2)
    })
    await withFakeHome(async (h) => {
      await h.write('.claude/settings.json', '{}\n')
      await h.write('.claude.json', JSON.stringify({ oauthAccount: { id: 'x' } }), 0o600)
      await fakeHost(h, 'claude')
      await fakeHost(h, 'sideby')
      const before = await snapshot(h.home)
      const r = await sideby(h, ['quota', 'setup', 'claude'])
      assert.equal(r.code, 10, r.err)
      assert.match(r.out, /--yes/)
      const j = await sideby(h, ['quota', 'setup', 'claude', '--json'])
      assert.equal(j.code, 10)
      assert.equal((checkSchema('quota-setup', j.out) as { applied: boolean }).applied, false)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
    })
  })
})
