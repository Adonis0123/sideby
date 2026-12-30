// The Runtime is the one seam the CLI and the Panel cross: Doctor history and quota setup rules live here.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { asBuiltin, demoPlugin, seedDemoMain } from '../testing/demo.ts'
import { withFakeHome } from '../testing/index.ts'
import { inCase } from './case-test-helpers.ts'
import { createRuntime } from './runtime.ts'

const fixedNow = () => new Date('2026-10-05T08:00:00Z')

describe('Runtime doctor history', () => {
  it('records per Account, replaces only what a run covered, honours persist: false, and treats an older format as no history', async () => {
    await inCase(
      'records per Account, replaces only what a run covered, and honours persist: false',
      async () => {
        await withFakeHome(async (h) => {
          await seedDemoMain(h.write)
          const rt = await createRuntime({ env: h.env, builtins: [asBuiltin(demoPlugin())], now: fixedNow })
          await rt.createAccount('demo', 'work')
          await rt.createAccount('demo', 'side')
          assert.equal(await rt.doctorHistory(), undefined)
          await rt.doctor({ persist: false })
          assert.equal(await rt.doctorHistory(), undefined)

          await rt.doctor()
          const all = await rt.doctorHistory()
          assert.deepEqual(Object.keys(all!.accounts).sort(), ['demo:main', 'demo:side', 'demo:work'])
          assert.equal(all!.accounts['demo:work']!.at, '2026-10-05T08:00:00.000Z')

          // Break one account, then check only that one: the others keep their earlier (healthy) result.
          const { rm: remove } = await import('node:fs/promises')
          await remove(h.path('.demo-work/rules.md'))
          await h.write('.demo-work/rules.md', 'own rules')
          const later = () => new Date('2026-10-05T09:00:00Z')
          const rt2 = await createRuntime({ env: h.env, builtins: [asBuiltin(demoPlugin())], now: later })
          await rt2.doctor({ target: 'demo:work' })
          const one = await rt2.doctorHistory()
          assert.equal(one!.accounts['demo:work']!.at, '2026-10-05T09:00:00.000Z')
          assert.ok(one!.accounts['demo:work']!.findings.some((f) => f.code === 'link.real-file'))
          assert.equal(one!.accounts['demo:side']!.at, '2026-10-05T08:00:00.000Z')

          // A whole-family run drops Accounts that no longer exist.
          const { rm } = await import('node:fs/promises')
          await rm(h.path('.demo-side'), { recursive: true })
          await rt2.doctor({ target: 'demo' })
          assert.deepEqual(Object.keys((await rt2.doctorHistory())!.accounts).sort(), [
            'demo:main',
            'demo:work',
          ])
        })
      },
    )
    await inCase('treats an older record format as no history', async () => {
      await withFakeHome(async (h) => {
        await h.write('.local/state/sideby/last-doctor.json', JSON.stringify({ at: 'x', findings: [] }))
        const rt = await createRuntime({ env: h.env, builtins: [] })
        assert.equal(await rt.doctorHistory(), undefined)
      })
    })
  })
})
