import assert from 'node:assert/strict'
import fsp, { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { diffSnapshots, snapshot } from '../../testing/index.ts'
import { AGY_SKILLS_KEY, agySkillCallsSetup, markClaudeChat, skillCallsAnywhere } from './skill-calls.ts'
import { agyUnattendedSetup } from './unattended-agy.ts'

let home: string
let stateDir: string
let bin: string
beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'sideby-calls-')))
  stateDir = join(home, 'state')
  bin = join(home, 'bin')
  await mkdir(bin)
  await writeFile(join(bin, 'sideby'), '#!/bin/sh\n', { mode: 0o755 })
})
afterEach(() => rm(home, { recursive: true, force: true }))

const now = new Date('2027-01-02T12:00:00.000Z')
const anywhere = (claudeMod = true) =>
  skillCallsAnywhere({ home, stateDir, env: { PATH: bin, HOME: home }, claudeMod, now })

test('setup adds one entry beside those of others, and teardown gives the file back (ADR-0177)', async () => {
  const opts = { home, stateDir, env: { PATH: bin, HOME: home } }
  const file = join(home, '.gemini', 'config', 'hooks.json')
  const before = `${JSON.stringify({ theirs: { Stop: [{ type: 'command', command: 'x' }] } }, null, 2)}\n`
  await mkdir(join(home, '.gemini', 'config'), { recursive: true })
  await writeFile(file, before)

  const setup = agySkillCallsSetup(opts)
  const plan = await setup.plan()
  assert.equal(plan.status, 'ready')
  assert.match(plan.diff, /\+ {2}"sideby-skills"/)
  assert.equal(await readFile(file, 'utf8'), before, 'a plan writes nothing')
  assert.equal((await anywhere()).agy, false)

  assert.equal((await setup.apply()).status, 'enabled')
  assert.equal((await anywhere()).agy, true)
  assert.equal((await agyUnattendedSetup(opts).apply()).status, 'enabled')
  assert.deepEqual(Object.keys(JSON.parse(await readFile(file, 'utf8'))), [
    'theirs',
    AGY_SKILLS_KEY,
    'sideby-unattended',
  ])
  assert.equal((await agyUnattendedSetup(opts).teardown()).ok, true)
  assert.equal((await setup.teardown()).ok, true)
  assert.equal(await readFile(file, 'utf8'), before)
  assert.equal((await anywhere()).agy, false)

  await setup.apply()
  await rm(join(bin, 'sideby'))
  assert.equal((await anywhere()).agy, false, 'the hook cannot run')
  await writeFile(join(bin, 'sideby'), '#!/bin/sh\n', { mode: 0o755 })
  assert.equal((await anywhere()).agy, true)
  await setup.teardown()

  const changed = JSON.stringify({ [AGY_SKILLS_KEY]: { PreInvocation: [] } })
  await writeFile(file, changed)
  assert.equal((await setup.plan()).status, 'blocked')
  assert.equal((await setup.teardown()).ok, false)
  assert.equal(await readFile(file, 'utf8'), changed, "an entry changed by hand is the user's")
})

test('whatever the file looked like, removing both entries in either order gives it back byte for byte (ADR-0177)', async () => {
  const opts = { home, stateDir, env: { PATH: bin, HOME: home } }
  const setups = [agySkillCallsSetup(opts), agyUnattendedSetup(opts)]
  const folder = join(home, '.gemini', 'config')
  await mkdir(folder, { recursive: true })
  for (const text of [
    null,
    '{}',
    '{ }\n',
    '{"a":{"Stop":[]}}',
    '{\n    "a": { "Stop": [ ] },\n\n    "n": 1.0\n}\n\n',
    '{\r\n\t"a": {}\r\n}\r\n',
  ]) {
    if (text === null) await rm(join(folder, 'hooks.json'), { force: true })
    else await writeFile(join(folder, 'hooks.json'), text)
    const before = await snapshot(folder)
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      for (const s of setups) assert.equal((await s.apply()).status, 'enabled')
      for (const i of order) assert.equal((await setups[i]!.teardown()).ok, true)
      assert.deepEqual(diffSnapshots(before, await snapshot(folder)), [], JSON.stringify([text, order]))
    }
  }
})

test('a file of the user is never deleted, reformatted or made too large to undo (ADR-0177)', async () => {
  const opts = { home, stateDir, env: { PATH: bin, HOME: home } }
  const file = join(home, '.gemini', 'config', 'hooks.json')
  for (const setup of [agySkillCallsSetup(opts), agyUnattendedSetup(opts)]) {
    await rm(file, { force: true })
    await setup.apply()
    await writeFile(file, '{}')
    await setup.apply()
    await setup.teardown()
    assert.equal(await readFile(file, 'utf8'), '{}', 'it replaced the one sideby made')

    await setup.apply()
    const backup = await readFile(file, 'utf8')
    await rm(file)
    for (const s of [agySkillCallsSetup(opts), agyUnattendedSetup(opts)]) await s.apply()
    await writeFile(file, backup)
    await setup.teardown()
    assert.equal(await readFile(file, 'utf8'), '{}', 'a backup put back is not the one sideby made')

    const own = JSON.stringify(JSON.parse(backup)).slice(1, -1)
    for (const twice of [
      `{${own.replace('sideby', 'sid\\u0065by')},${own}}`,
      `{"sideby-skills":1,"sideby-unattended":1,${own}}`,
    ]) {
      await writeFile(file, twice)
      assert.equal((await setup.apply()).status, 'blocked', 'which of two is meant is for the user to say')
      assert.equal((await setup.teardown()).ok, false)
      assert.equal(await readFile(file, 'utf8'), twice)
    }
    await writeFile(file, '{\n}\n')
    assert.equal((await setup.apply()).status, 'blocked')
    assert.equal(await readFile(file, 'utf8'), '{\n}\n', 'nor taken for one sideby made')
    await writeFile(file, '{}')

    await setup.apply()
    const saved = JSON.parse(await readFile(file, 'utf8'))
    await writeFile(file, `{"a": {"x":"}, \\"b"},${JSON.stringify(saved).slice(1, -1)}, "z":[1.0]}`)
    await setup.teardown()
    assert.equal(
      await readFile(file, 'utf8'),
      '{"a": {"x":"}, \\"b"}, "z":[1.0]}',
      'another program saved it',
    )

    await rm(file)
    const real = fsp.rm
    const stuck = mock.method(fsp, 'rm', (p: string, o?: object) =>
      String(p).includes('hooks.json.sideby-')
        ? Promise.reject(Object.assign(new Error('EIO'), { code: 'EIO' }))
        : real(p, o),
    )
    syncBuiltinESMExports()
    const kept = await setup.apply()
    stuck.mock.restore()
    syncBuiltinESMExports()
    assert.deepEqual([kept.status, kept.changed], ['enabled', true], 'the entry works, so it can be undone')
    const left = /(\S*hooks\.json\.sideby-\S+) could not be removed, so delete it/.exec(
      kept.message ?? '',
    )?.[1]
    assert.ok(left, 'what stays behind is named')
    await rm(left.replace('~', home))
    assert.equal((await setup.teardown()).ok, true)
    await assert.rejects(readFile(file))

    await writeFile(file, '{}\n')
    await setup.apply()
    const inner = JSON.stringify(JSON.parse(await readFile(file, 'utf8'))).slice(1, -1)
    await writeFile(file, `{${inner}\n\n}\n`)
    assert.equal((await setup.teardown()).ok, true)
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {}, 'laid out anew, the file stays')

    const big = (n: number) => `{"a":"${'x'.repeat(n - 8)}"}`
    for (const [size, status] of [
      [4_999_980, 'blocked'],
      [4_990_000, 'enabled'],
    ] as const) {
      await writeFile(file, big(size))
      assert.equal((await setup.plan()).status, status === 'enabled' ? 'ready' : 'blocked')
      assert.equal((await setup.apply()).status, status)
      assert.equal((await setup.teardown()).ok, true)
      assert.equal((await readFile(file, 'utf8')) === big(size), true)
    }
  }
})

test('Claude Code counts once Orca started a Chat through sideby (ADR-0177)', async () => {
  const chat = { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: '00000000-0000-4000-8000-000000000001' }
  const args = ['--input-format', 'stream-json', '--session-id', '00000000-0000-4000-8000-000000000002']
  await markClaudeChat(stateDir, {}, args, now)
  await markClaudeChat(stateDir, chat, ['--version'], now)
  await markClaudeChat(stateDir, { ...chat, CLAUDECODE: '1' }, args, now)
  assert.equal((await anywhere()).claude, false, 'a session in a terminal says nothing about a Chat')
  await markClaudeChat(stateDir, chat, args, now)
  assert.equal((await anywhere()).claude, true)
  assert.equal((await anywhere(false)).claude, false, 'the mod is off')
  const later = (days: number) =>
    skillCallsAnywhere({
      home,
      stateDir,
      env: {},
      claudeMod: true,
      now: new Date(now.getTime() + days * 86_400_000),
    })
  assert.equal((await later(29)).claude, true)
  assert.equal((await later(30)).claude, false, 'Orca may start it another way since')
  const mark = join(stateDir, 'orca-chat', 'claude-skill-calls')
  await rm(mark)
  await mkdir(mark)
  assert.equal((await anywhere()).claude, false, 'a folder there is no mark')
  await rm(mark, { recursive: true })
  const elsewhere = join(home, 'elsewhere')
  await mkdir(elsewhere)
  await writeFile(join(elsewhere, 'claude-skill-calls'), now.toISOString())
  await rm(join(stateDir, 'orca-chat'), { recursive: true })
  await symlink(elsewhere, join(stateDir, 'orca-chat'))
  assert.equal((await anywhere()).claude, false, 'nor is one behind a link')
  await rm(join(stateDir, 'orca-chat'))
  await markClaudeChat(stateDir, chat, args, now)
  assert.equal((await anywhere()).claude, true)
})
