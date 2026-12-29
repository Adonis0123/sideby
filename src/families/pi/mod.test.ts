import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../../testing/index.ts'
import { packageRoot } from '../../core/version.ts'
import { createRuntime } from '../../runtime.ts'
import { piPlugin } from './index.ts'
import { piModFile, withPiMod } from './mod.ts'

const builtins = [{ plugin: piPlugin, version: '0.1.0', description: '', defaultEnabled: true }]

describe("sideby's pi extension (spec §3.32 step 3b)", () => {
  it('adds -e only to a session in a terminal, as pi 1.7.0 parses its arguments', async () => {
    const file = piModFile()
    assert.equal(file, join(packageRoot()!, 'mods', 'pi', 'speed.js'))
    const f = '/pkg/mods/pi/speed.js'
    const tty = { tty: true, env: {} }
    for (const args of [
      ['--model', 'm', 'hi'],
      ['--', 'list'],
      ['--name', 'list'],
      ['--model', 'm', 'list'],
      ['--name', '-p', 'hi'],
      ['--mode', 'text', 'hi'],
      ['--plan', 'list'],
    ])
      assert.deepEqual(withPiMod(args, f, tty), ['-e', f, ...args], args.join(' '))
    for (const args of [
      ['-p', 'hi'],
      ['hello', '-ne'],
      ['hello', '--print'],
      ['hello', '--mode', 'rpc'],
      ['hello', '--mode=json'],
      ['hello', '--mode'],
      ['hi', '-cp'],
      ['--list-models'],
      ['hi', '--version'],
      ['list'],
      ['--agent-dir', '/x', 'install', 'npm:x'],
      ['-e', f],
    ])
      assert.deepEqual(withPiMod(args, f, tty), args, args.join(' '))
    assert.deepEqual(withPiMod(['hi'], undefined, tty), ['hi'])
    assert.deepEqual(withPiMod(['hi'], f, { tty: false, env: {} }), ['hi'])
    assert.deepEqual(withPiMod(['hi'], f, { tty: true, env: { OSC7577_TOKEN: 't' } }), ['hi'])
    await withFakeHome(async (h) => {
      await h.write('.pi/agent/auth.json', '{}', 0o600)
      const rt = await createRuntime({ env: h.env, builtins, hostTerminal: () => true })
      assert.deepEqual((await rt.prepareLaunch('pi:main', ['hi'], 'run')).args, ['-e', file, 'hi'])
      assert.deepEqual((await rt.prepareLaunch('pi:main', [], 'login')).args, [])
      const piped = await createRuntime({ env: h.env, builtins, hostTerminal: () => false })
      assert.deepEqual((await piped.prepareLaunch('pi:main', ['hi'], 'run')).args, ['hi'])
      await h.write('.config/sideby/config.json', '{"piMod":false}\n')
      const off = await createRuntime({ env: h.env, builtins, hostTerminal: () => true })
      assert.deepEqual((await off.prepareLaunch('pi:main', ['hi'], 'run')).args, ['hi'])
    })
  })
})
