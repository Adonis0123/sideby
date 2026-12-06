import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { pathToFileURL } from 'node:url'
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

  it('shows output tokens per second of the prompt, summed over its timed replies', async () => {
    const mod = (await import(pathToFileURL(piModFile()!).href)) as {
      default: (pi: unknown, now: () => number) => void
    }
    const on = new Map<string, (event: unknown, ctx: unknown) => Promise<unknown>>()
    let clock = 0
    const lang = process.env.LC_ALL
    process.env.LC_ALL = 'C'
    mod.default(
      { on: (name: string, fn: (e: unknown, c: unknown) => Promise<unknown>) => on.set(name, fn) },
      () => clock,
    )
    if (lang === undefined) delete process.env.LC_ALL
    else process.env.LC_ALL = lang
    const shown: (string | undefined)[] = []
    const ctx = { hasUI: true, ui: { setStatus: (_k: string, v: string | undefined) => shown.push(v) } }
    const fire = (name: string, event: unknown = {}) => on.get(name)!(event, ctx)
    const reply = async (
      startAt: number,
      endAt: number,
      output: number,
      stopReason = 'stop',
      piece = 'thinking_delta',
      reasoning?: number,
    ) => {
      clock = startAt - 300
      await fire('message_start', { message: { role: 'assistant' } })
      await fire('message_update', { assistantMessageEvent: { type: 'start' } })
      clock = startAt
      await fire('message_update', { assistantMessageEvent: { type: piece } })
      clock = endAt
      assert.equal(
        await fire('message_end', {
          message: { role: 'assistant', stopReason, usage: { output, reasoning } },
        }),
        undefined,
      )
    }
    await fire('session_start')
    await fire('agent_start')
    await reply(1000, 1200, 30, 'toolUse')
    await fire('message_end', { message: { role: 'toolResult' } })
    await reply(2000, 2300, 20, 'aborted')
    assert.deepEqual(shown, [undefined])
    await reply(3000, 4800, 70, 'toolUse')
    assert.deepEqual(shown, [undefined, '50 tokens/s'])
    await reply(5000, 6000, 50)
    assert.deepEqual(shown, [undefined, '50 tokens/s'])
    await fire('agent_start')
    await reply(7000, 8000, 220, 'stop', 'text_delta', 100)
    assert.deepEqual(shown, [undefined, '50 tokens/s', '120 tokens/s'])
  })
})
