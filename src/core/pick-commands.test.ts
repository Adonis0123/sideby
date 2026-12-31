import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inCase } from '../case-test-helpers.ts'
import type { HandoffPlan } from './handoff.ts'
import { choosePick } from './pick-commands.ts'

const plan = (accounts: HandoffPlan['accounts'], pick: string | null, hasQuota: boolean): HandoffPlan => ({
  family: 'claude',
  pick,
  accounts,
  hasQuota,
})
const e = (
  ref: string,
  state: HandoffPlan['accounts'][number]['state'],
  pressure: number | null = null,
  window?: { label: string; usedPercent: number; limit: number },
) => ({
  ref,
  kind: state === 'api' ? ('api' as const) : ('subscription' as const),
  state,
  pressure,
  limitUse: window ? (window.usedPercent / window.limit) * 100 : pressure,
  liveSessions: 0,
  ...(window ? { window } : {}),
})
const w5 = (usedPercent: number) => ({ label: '5h', usedPercent, limit: 85 })

test('the pick: most room with data, the main account without any data, never an Expired Login, nothing when none can start', async () => {
  await inCase(
    'the pick: most room with data, the main account without any data, nothing when none can start',
    async () => {
      assert.deepEqual(
        choosePick(
          plan([e('claude:lab', 'ready', 10, w5(10)), e('claude:main', 'full', 99)], 'claude:lab', true),
          'claude:main',
        ),
        { ref: 'claude:lab', reason: 'most-room', pressure: 10, window: '5h' },
      )
      assert.deepEqual(
        choosePick(
          plan(
            [e('claude:lab', 'ready', 87, { label: '7d', usedPercent: 87, limit: 95 })],
            'claude:lab',
            true,
          ),
          'claude:main',
        ),
        { ref: 'claude:lab', reason: 'most-room', pressure: 87, window: '7d' },
      )
      assert.deepEqual(
        choosePick(
          plan([e('claude:work', 'unknown'), e('claude:main', 'unknown')], 'claude:work', false),
          'claude:main',
        ),
        { ref: 'claude:main', reason: 'no-quota-data' },
      )
      assert.deepEqual(
        choosePick(
          plan([e('claude:work', 'unknown'), e('claude:main', 'logged-out')], 'claude:work', false),
          'claude:main',
        ),
        { ref: 'claude:work', reason: 'no-quota-data' },
      )
      assert.deepEqual(
        choosePick(
          plan([e('claude:work', 'unknown'), e('claude:main', 'full', 95)], 'claude:work', true),
          'claude:main',
        ),
        { ref: 'claude:work', reason: 'others-full' },
      )
      assert.deepEqual(
        choosePick(
          {
            ...plan(
              [e('claude:work', 'full', 87.4, w5(87)), e('claude:main', 'full', 92, w5(92))],
              'claude:work',
              true,
            ),
            tight: { limit: 85, longLimit: 95 },
          },
          'claude:main',
        ),
        { ref: 'claude:work', reason: 'tight', pressure: 87, window: '5h', limit: 85, longLimit: 95 },
      )
      const out = choosePick(plan([e('claude:main', 'logged-out', 20)], null, false), 'claude:main')
      assert.deepEqual(out, { ref: null, reason: 'none-usable', signIn: ['claude:main'] })
      assert.equal(choosePick(plan([e('claude:main', 'api')], 'claude:main', false), null).ref, null)
    },
  )
  await inCase(
    'an Expired Login is neither the fallback main account nor started, and is named to sign in (ADR-0071)',
    async () => {
      const skip = { reason: 'login-expired' as const, command: 'sideby login claude:main' }
      const main = { ...e('claude:main', 'unknown'), skip }
      const none = choosePick(plan([main], null, false), 'claude:main')
      assert.equal(none.ref, null)
      assert.deepEqual(none.ref === null ? none.signIn : [], ['claude:main'])
      const other = choosePick(plan([e('claude:work', 'unknown'), main], 'claude:work', false), 'claude:main')
      assert.equal(other.ref, 'claude:work')
    },
  )
})
