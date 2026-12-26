import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'node:test'
import { globalPkg, pkgDir } from '../src/core/local-build.ts'
import { moveOrcaPlugin } from './orca-plugin-move.ts'

it("approves only the sideby plugin from sideby's own folders, also with more access (ADR-0119)", async () => {
  const d = { dev: '/fake/dev', prefix: '/fake/npm' }
  const [from, to] = [pkgDir(d), globalPkg(d)].map((p) => join(p, 'mods', 'orca')) as [string, string]
  const fp = 'ap1-deadbeefdeadbeef'
  const growth = { capabilities: [], execution: null, contributions: [] }
  const attempt = async (data: object, active = globalPkg(d)) => {
    const calls: string[][] = []
    const ok = await moveOrcaPlugin(d, active, {}, async (args) => {
      calls.push(args)
      if (args.includes('--approve')) return { code: 0, stdout: '{"ok":true}' }
      const source = { kind: 'local-path', path: to }
      const base = { pluginKey: 'local.sideby-sessions', approvalFingerprint: fp, source }
      const update = { growth, repositoryMoved: { from, to } }
      return { code: 3, stdout: JSON.stringify({ ok: false, error: { data: { ...base, update, ...data } } }) }
    })
    return { ok, calls }
  }
  const good = await attempt({})
  assert.equal(good.ok, true)
  assert.deepEqual(good.calls.at(-1), ['plugin', 'install', to, '--json', '--approve', fp])
  const moved = { from, to }
  const more = { ...growth, capabilities: [{ kind: 'agent:write' }] }
  assert.equal((await attempt({ update: { growth: more, repositoryMoved: moved } })).ok, true)
  assert.equal((await attempt({ update: { growth: more } })).ok, true, 'more access, same folder')
  for (const data of [
    { update: { growth, repositoryMoved: { from: '/elsewhere/mods/orca', to } } },
    { source: { kind: 'local-path', path: '/elsewhere/mods/orca' } },
    { source: { kind: 'git', path: to } },
    { pluginKey: 'local.other' },
    { approvalFingerprint: 'ap1-x; rm' },
  ]) {
    const r = await attempt(data)
    assert.equal(r.ok, false)
    assert.equal(r.calls.length, 1, `never approved: ${JSON.stringify(data)}`)
  }
  assert.deepEqual(await attempt({}, '/elsewhere'), { ok: false, calls: [] })

  const dir = await mkdtemp(join(tmpdir(), 'sideby-move-'))
  try {
    const linked = { dev: join(dir, 'dev'), prefix: join(dir, 'npm') }
    await mkdir(join(dir, 'outside'))
    await mkdir(join(pkgDir(linked), 'mods'), { recursive: true })
    await symlink(join(dir, 'outside'), join(pkgDir(linked), 'mods', 'orca'))
    let ran = 0
    const run = async () => ({ code: 0, stdout: `{"ok":${Boolean(++ran)}}` })
    assert.equal(await moveOrcaPlugin(linked, pkgDir(linked), {}, run), false)
    assert.equal(ran, 0, 'a linked mods/orca is never installed')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }

  // WHY: verify WSL -> Windows Orca move translates target to UNC and approves matching UNC source/move paths (ADR-0119).
  const uncFrom = `\\\\wsl.localhost\\Ubuntu\\${from.replace(/^\/+/, '').replace(/\//g, '\\')}`
  const uncTo = `\\\\wsl.localhost\\Ubuntu\\${to.replace(/^\/+/, '').replace(/\//g, '\\')}`
  const wslCalls: string[][] = []
  const wslOk = await moveOrcaPlugin(
    d,
    globalPkg(d),
    { WSL_DISTRO_NAME: 'Ubuntu' },
    async (args) => {
      wslCalls.push(args)
      if (args.includes('--approve')) return { code: 0, stdout: '{"ok":true}' }
      return {
        code: 3,
        stdout: JSON.stringify({
          ok: false,
          error: {
            data: {
              pluginKey: 'local.sideby-sessions',
              approvalFingerprint: fp,
              source: { kind: 'local-path', path: uncTo },
              update: { growth, repositoryMoved: { from: uncFrom, to: uncTo } },
            },
          },
        }),
      }
    },
    { windowsFromWsl: true, wslDistro: 'Ubuntu' },
  )
  assert.equal(wslOk, true)
  assert.deepEqual(wslCalls.at(-1), ['plugin', 'install', uncTo, '--json', '--approve', fp])
})
