// WHY: ADR-0109 appends to a file in a Host directory (each Grok Account's config.toml): preview first (exit 10),
// write only with `--yes`, leave an Account with its own status line alone, and teardown gives every byte back.
import assert from 'node:assert/strict'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { diffSnapshots, snapshot, withFakeHome } from '../../testing/index.ts'
import { checkSchema, sideby } from '../cli/cli-test-helpers.ts'
import { SPEED_BLOCK, speedBlock, wrapLines } from './speed-grok.ts'
import { tomlTableUse } from './toml-merge.ts'

const PATH = ['ui', 'status_line']

describe('tomlTableUse (ADR-0109)', () => {
  it('finds a status line in any spelling and calls what it cannot read unsafe', () => {
    const use = (text: string) => {
      const r = tomlTableUse(text, PATH)
      return r.use
    }
    assert.equal(use(''), 'absent')
    assert.equal(use('model = "x"\n[ui]\ntheme = "dark"\n[mcp_servers.a]\ncommand = "a"\n'), 'absent')
    assert.equal(use('s = """\n[ui.status_line]\n"""\n'), 'absent')
    assert.equal(use('list = [\n  "a",\n  ["b"]\n]\n'), 'absent')
    assert.equal(use('[ui.status_line]\ntype = "builtin"\n'), 'defined')
    assert.equal(use('[ "ui" . "status_line" ]\n'), 'defined')
    assert.equal(use('[ui.status_line.extra]\n'), 'defined')
    assert.equal(use('[ui]\nstatus_line = { type = "command" }\n'), 'defined')
    assert.equal(use('ui.status_line.type = "builtin"\n'), 'defined')
    assert.equal(use('ui = { status_line = { type = "builtin" } }\n'), 'defined')
    assert.equal(use('ui = { theme = "dark" }\n'), 'unsafe')
    assert.equal(use('[[ui]]\ntheme = "dark"\n'), 'unsafe')
    assert.equal(use('s = """\nnever closed\n'), 'unsafe')
    assert.equal(use('this is not toml\n'), 'unsafe')
    assert.equal(use('[ui."status\\U0000005Fline"]\n'), 'defined')
    assert.equal(use('["\\u0075i".status_line]\n'), 'defined')
    assert.equal(use('[ui."status\\q"]\n'), 'unsafe')
  })
})

describe('sideby speed setup grok (ADR-0109, ADR-0110)', () => {
  it('previews, appends its block or wraps an own command with --yes, skips a built-in one, and teardown restores every byte', async () => {
    await withFakeHome(async (h) => {
      await h.write('.grok/config.toml', 'model = "grok-code"')
      await h.write('.grok-work/config.toml', '# mine\n[mcp_servers.a]\ncommand = "a"\n', 0o600)
      const own = '[ui]\ntheme = "dark"\n\n[ui.status_line]\ntype = "builtin"\n'
      await h.write('.grok-own/config.toml', own)
      const mine = "command = '~/bin/my line.sh' # mine"
      const cmd = (line: string) => `[ui.status_line]\r\ntype = "command"\r\n${line}\r\npadding = 1\r\n`
      await h.write('.grok-cmd/config.toml', cmd(mine))
      await writeFile(join(h.bin, 'sideby'), '#!/bin/sh\n')
      await chmod(join(h.bin, 'sideby'), 0o755)
      const dirs = ['.grok', '.grok-work', '.grok-own', '.grok-cmd']
      const before = await Promise.all(dirs.map((d) => snapshot(h.path(d))))
      const same = async () =>
        assert.deepEqual(
          await Promise.all(dirs.map(async (d, i) => diffSnapshots(before[i]!, await snapshot(h.path(d))))),
          [[], [], [], []],
        )

      const preview = await sideby(h, ['speed', 'setup', 'grok', '--json'])
      assert.equal(preview.code, 10)
      const plan = checkSchema('speed-setup', preview.out).plan as {
        accounts: { account: string; status: string; reason?: string; command?: string }[]
      }
      assert.deepEqual(
        plan.accounts.map((a) => [a.account, a.status]),
        [
          ['grok:main', 'off'],
          ['grok:cmd', 'off'],
          ['grok:own', 'taken'],
          ['grok:work', 'off'],
        ],
      )
      assert.deepEqual(
        plan.accounts.map((a) => a.reason ?? a.command ?? null),
        [null, '~/bin/my line.sh', 'builtin', null],
      )
      assert.doesNotMatch(preview.out, /mcp_servers|grok-code|padding/)
      assert.match(preview.out, /-command = '~\/bin\/my line.sh' # mine/)
      await same()

      assert.equal((await sideby(h, ['speed', 'setup', 'grok', '--yes', '--json'])).code, 0)
      assert.equal(
        await readFile(h.path('.grok/config.toml'), 'utf8'),
        `model = "grok-code"\n\n${speedBlock('newline')}`,
      )
      assert.equal(
        await readFile(h.path('.grok-work/config.toml'), 'utf8'),
        `# mine\n[mcp_servers.a]\ncommand = "a"\n\n${SPEED_BLOCK}`,
      )
      assert.equal(await readFile(h.path('.grok-own/config.toml'), 'utf8'), own)
      assert.equal(
        await readFile(h.path('.grok-cmd/config.toml'), 'utf8'),
        cmd(wrapLines({ line: mine, command: '~/bin/my line.sh' }, '\r\n')!),
      )
      const status = checkSchema('speed', (await sideby(h, ['speed', '--json'])).out) as {
        hosts: { family: string; status: string }[]
      }
      assert.deepEqual(
        status.hosts.map((x) => [x.family, x.status]),
        [['grok', 'on']],
      )

      // WHY: what Grok or the user adds later stays; teardown takes out only sideby's block.
      const later = `${await readFile(h.path('.grok-work/config.toml'), 'utf8')}[mcp_servers.b]\ncommand = "b"\n`
      await writeFile(h.path('.grok-work/config.toml'), later)
      assert.equal((await sideby(h, ['speed', 'teardown', 'grok', '--json'])).code, 10)
      assert.equal((await sideby(h, ['speed', 'teardown', 'grok', '--yes', '--json'])).code, 0)
      assert.equal(
        await readFile(h.path('.grok-work/config.toml'), 'utf8'),
        '# mine\n[mcp_servers.a]\ncommand = "a"\n[mcp_servers.b]\ncommand = "b"\n',
      )
      await writeFile(h.path('.grok-work/config.toml'), '# mine\n[mcp_servers.a]\ncommand = "a"\n')
      await same()

      await sideby(h, ['speed', 'setup', 'grok', '--yes'])
      // WHY: an undo names the accounts its step changed and must leave the others as they are.
      const one = await sideby(h, ['speed', 'teardown', 'grok', 'grok:work', '--yes', '--json'])
      assert.deepEqual(
        (checkSchema('speed-setup', one.out).plan as { accountsChanged: string[] }).accountsChanged,
        ['grok:work'],
      )
      assert.match(await readFile(h.path('.grok/config.toml'), 'utf8'), /sideby speed-line grok/)
      await sideby(h, ['speed', 'setup', 'grok', 'grok:work', '--yes'])
      // WHY: TOML reads a key written below the block as part of it; taking the block out would move it elsewhere.
      const below = `${await readFile(h.path('.grok-work/config.toml'), 'utf8')}b = 2\n`
      await writeFile(h.path('.grok-work/config.toml'), below)
      const stuck = await sideby(h, ['speed', 'teardown', 'grok', 'grok:work', '--yes', '--json'])
      assert.equal(stuck.code, 1)
      assert.match(stuck.out, /settings below the status line/)
      assert.equal(await readFile(h.path('.grok-work/config.toml'), 'utf8'), below)
      const edited = (await readFile(h.path('.grok/config.toml'), 'utf8')).replace(
        'type = "command"',
        'type = "builtin"',
      )
      await writeFile(h.path('.grok/config.toml'), edited)
      const refused = await sideby(h, ['speed', 'teardown', 'grok', '--yes', '--json'])
      assert.equal(refused.code, 1)
      assert.match(refused.out, /was changed, so sideby leaves it/)
      assert.equal(await readFile(h.path('.grok/config.toml'), 'utf8'), edited)
    })
  })
})
