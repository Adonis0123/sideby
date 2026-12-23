import assert from 'node:assert/strict'
import { join } from 'node:path'
import { it } from 'node:test'
import { globalPkg, pkgDir } from '../src/core/local-build.ts'
import { moveOrcaPlugin } from './orca-plugin-move.ts'

it('approves only a move of the plugin between sideby folders that grants nothing more (ADR-0119)', async () => {
  const d = { dev: '/fake/dev', prefix: '/fake/npm' }
  const [from, to] = [pkgDir(d), globalPkg(d)].map((p) => join(p, 'mods', 'orca')) as [string, string]
  const fp = 'ap1-deadbeefdeadbeef'
  const growth = { capabilities: [], execution: null, contributions: [] }
  const attempt = async (data: object, active = globalPkg(d)) => {
    const calls: string[][] = []
    const ok = await moveOrcaPlugin(d, active, {}, async (args) => {
      calls.push(args)
      if (args.includes('--approve')) return { code: 0, stdout: '{"ok":true}' }
      const base = { pluginKey: 'local.sideby-sessions', approvalFingerprint: fp }
      const update = { growth, repositoryMoved: { from, to } }
      return { code: 3, stdout: JSON.stringify({ ok: false, error: { data: { ...base, update, ...data } } }) }
    })
    return { ok, calls }
  }
  const good = await attempt({})
  assert.equal(good.ok, true)
  assert.deepEqual(good.calls.at(-1), ['plugin', 'install', to, '--json', '--approve', fp])
  const moved = { from, to }
  for (const data of [
    { update: { growth: { ...growth, capabilities: [{ kind: 'x' }] }, repositoryMoved: moved } },
    { update: { growth: { ...growth, execution: 'trusted-worker' }, repositoryMoved: moved } },
    { update: { growth: { ...growth, contributions: [{ kind: 'x' }] }, repositoryMoved: moved } },
    { update: { growth, repositoryMoved: { from: '/elsewhere/mods/orca', to } } },
    { update: { repositoryMoved: moved } },
    { pluginKey: 'local.other' },
    { approvalFingerprint: 'ap1-x; rm' },
  ]) {
    const r = await attempt(data)
    assert.equal(r.ok, false)
    assert.equal(r.calls.length, 1, `never approved: ${JSON.stringify(data)}`)
  }
  assert.deepEqual(await attempt({}, '/elsewhere'), { ok: false, calls: [] })
})
