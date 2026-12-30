import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { HandoffPlan } from '../core/handoff.ts'
import { type MenubarFamilyInput, menubarSnapshot } from './snapshot.ts'

const NOW = new Date('2026-12-30T12:00:00.000Z')

/** One Family with one Account, read `hours` ago; `error` when its last check failed. */
function family(id: string, usedPercent: number, hours: number, error?: string): MenubarFamilyInput {
  const ref = `${id}:work`
  const window = { label: '7d', windowMinutes: 10080, usedPercent, resetsAt: '2027-01-03T12:00:00.000Z' }
  return {
    id,
    title: id,
    logo: null,
    refreshable: true,
    plan: {
      hasQuota: true,
      pick: ref,
      accounts: [{ ref, state: 'ready', limitUse: usedPercent, pressure: usedPercent, window }],
    } as unknown as HandoffPlan,
    accounts: [
      {
        ref,
        name: 'work',
        kind: 'subscription',
        login: 'logged-in',
        quota: {
          status: 'ok',
          windows: [window],
          observedAt: new Date(NOW.getTime() - hours * 3600_000).toISOString(),
          source: 'test',
          ...(error ? { fetchError: error } : {}),
        },
      },
    ],
  }
}

test('an account whose checks fail speaks on its own row and leaves the card to the others (ADR-0167)', () => {
  const why = 'the login has expired; start it once'
  const good = family('claude', 40, 0)
  const s = menubarSnapshot([good, family('grok', 99, 48, why)], NOW, 'en')
  assert.equal(s.card?.status, 'Plenty of quota')
  assert.match(s.card?.detail ?? '', /claude:work/)
  const row = s.sections[1]!.rows[0]!
  assert.equal(row.checkFailed, true)
  assert.equal(row.bars, null, 'day-old bars are not shown')
  assert.ok(row.tip.includes(why), 'its hover text says what to do')

  // One failed check minutes after a good one leaves the warning on.
  assert.equal(menubarSnapshot([good, family('grok', 99, 0.3, why)], NOW, 'en').title, 'grok 99%')
  assert.ok(menubarSnapshot([family('grok', 99, 2, why)], NOW, 'en').sections[0]!.rows[0]!.bars)
  assert.equal(menubarSnapshot([family('grok', 99, 48, why)], NOW, 'en').card?.status, 'Quota cannot be read')
  // An old reading a check can mend still says so.
  assert.equal(
    menubarSnapshot([good, family('grok', 10, 48)], NOW, 'en').card?.status,
    'Quota needs refreshing',
  )
})
