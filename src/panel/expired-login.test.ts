// Expired Login (ADR-0071) in the Panel: the state field, the recommendation and the row's badge reason.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { asBuiltin, demoFamily, demoPlugin } from '../../testing/demo.ts'
import { withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { handoffByFamily, type PanelAccount } from './handler.ts'

const EXPIRED_AT = '2026-11-08T10:00:00.000Z'

describe('Expired Login in the Panel', () => {
  it('never recommends an expired account', async () => {
    await withFakeHome(async (h) => {
      const def = demoFamily({ readQuota: async () => ({ status: 'unavailable', reason: 'no-session' }) })
      const rt = await createRuntime({ env: h.env, builtins: [asBuiltin(demoPlugin(def))] })
      const quota = (used: number) => ({
        status: 'ok' as const,
        observedAt: '2026-11-08T11:00:00.000Z',
        source: 'test',
        windows: [
          { label: '5h', windowMinutes: 300, usedPercent: used, resetsAt: '2026-11-08T14:00:00.000Z' },
        ],
      })
      const row = (name: string, used: number, expired: boolean): PanelAccount => ({
        family: 'demo',
        name,
        ref: `demo:${name}`,
        dir: h.path(`.demo-${name}`),
        isMain: name === 'main',
        kind: 'subscription',
        familyTitle: 'Demo',
        hostInstalled: true,
        login: 'logged-in',
        quota: quota(used),
        ...(expired ? { loginProblem: { kind: 'expired' as const, since: EXPIRED_AT, message: 'x' } } : {}),
      })
      const now = new Date('2026-11-08T12:00:00Z')
      assert.deepEqual(handoffByFamily(rt, [row('main', 5, true), row('work', 40, false)], now), {
        demo: 'demo:work',
      })
      assert.deepEqual(handoffByFamily(rt, [row('main', 5, false), row('work', 40, false)], now), {
        demo: 'demo:main',
      })
    })
  })
})
