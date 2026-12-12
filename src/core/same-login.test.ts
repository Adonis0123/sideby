// Same Login (spec §3.21, ADR-0016): which Accounts share one Quota, and which reading they show.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { inCase } from '../case-test-helpers.ts'
import type { QuotaResult } from '../types.ts'
import { isSameLogin, type LoginMember, sameLoginGroups, sharedQuota } from './same-login.ts'

const m = (
  ref: string,
  identity?: LoginMember['identity'],
  over: Partial<LoginMember> = {},
): LoginMember => ({
  ref,
  family: ref.slice(0, ref.indexOf(':')),
  kind: 'subscription',
  ...(identity ? { identity } : {}),
  ...over,
})

describe('isSameLogin', () => {
  it('groups only subscription Accounts of one Family with the same email, the same organization for Claude and equal Login Keys for Codex and Grok', async () => {
    await inCase('does not group a different organization, or one side without an organization', async () => {
      const a = m('claude:main', { email: 'a@x.dev', org: 'Acme' })
      assert.equal(isSameLogin(a, m('claude:001', { email: 'a@x.dev', org: 'Other' })), false)
      assert.equal(isSameLogin(a, m('claude:001', { email: 'a@x.dev' })), false)
      assert.equal(isSameLogin(m('claude:001', { email: 'a@x.dev' }), a), false)
    })
    await inCase('groups codex only with the same email and equal Login Keys (ADR-0028)', async () => {
      const id = { email: 'a@x.dev' }
      const k = (loginKey: string) => ({ loginKey })
      assert.ok(isSameLogin(m('codex:main', id, k('aaaa')), m('codex:001', { email: 'A@x.dev' }, k('aaaa'))))
      assert.equal(isSameLogin(m('codex:main', id, k('aaaa')), m('codex:001', id, k('bbbb'))), false)
      assert.equal(isSameLogin(m('codex:main', id, k('aaaa')), m('codex:001', id)), false)
      assert.equal(isSameLogin(m('codex:main', id), m('codex:001', id, k('aaaa'))), false)
      assert.equal(
        isSameLogin(m('codex:main', id, k('aaaa')), m('codex:001', { email: 'b@x.dev' }, k('aaaa'))),
        false,
      )
      // Claude ignores a key: its rule stays email plus organization.
      assert.ok(isSameLogin(m('claude:main', id, k('aaaa')), m('claude:001', id, k('bbbb'))))
    })
    await inCase(
      'never groups without an email, API Accounts, different Families, or codex without equal Login Keys',
      async () => {
        assert.equal(isSameLogin(m('claude:main', { org: 'Acme' }), m('claude:001', { org: 'Acme' })), false)
        assert.equal(isSameLogin(m('claude:main'), m('claude:001')), false)
        const id = { email: 'a@x.dev' }
        assert.equal(isSameLogin(m('claude:main', id), m('claude:key', id, { kind: 'api' })), false)
        assert.equal(isSameLogin(m('claude:main', id), m('codex:main', id)), false)
        assert.equal(isSameLogin(m('codex:main', id), m('codex:001', id)), false, 'codex needs Login Keys')
        assert.equal(isSameLogin(m('grok:main', id), m('grok:001', id)), false, 'grok needs Login Keys')
        assert.ok(
          isSameLogin(
            m('grok:main', undefined, { loginKey: 'alone:cccc' }),
            m('grok:001', undefined, { loginKey: 'alone:cccc' }),
          ),
          'grok Cursor key alone',
        )
        assert.equal(
          isSameLogin(
            m('grok:main', undefined, { loginKey: 'alone:cccc' }),
            m('grok:001', undefined, { loginKey: 'alone:dddd' }),
          ),
          false,
        )
        assert.equal(
          isSameLogin(
            m('grok:main', undefined, { loginKey: 'cccc' }),
            m('grok:001', undefined, { loginKey: 'cccc' }),
          ),
          false,
          'an x.ai key needs an email',
        )
        assert.equal(isSameLogin(m('claude:main', id), m('claude:main', id)), false, 'not with itself')
      },
    )
  })
})

describe('sameLoginGroups', () => {
  it('lists the other members for each Account of a group, in the order given', () => {
    const id = { email: 'a@x.dev' }
    const groups = sameLoginGroups([
      m('claude:main', id),
      m('claude:001', id),
      m('claude:002', { email: 'b@x.dev' }),
      m('claude:003', id),
      m('codex:main', id),
    ])
    assert.deepEqual(Object.fromEntries(groups), {
      'claude:main': ['claude:001', 'claude:003'],
      'claude:001': ['claude:main', 'claude:003'],
      'claude:003': ['claude:main', 'claude:001'],
    })
  })
})

describe('sharedQuota', () => {
  const ok = (observedAt: string, used: number): QuotaResult => ({
    status: 'ok',
    observedAt,
    source: 'test',
    windows: [{ label: '5h', windowMinutes: 300, usedPercent: used, resetsAt: '2026-10-14T20:00:00Z' }],
  })
  const fresh = ok('2026-10-14T12:00:00Z', 64)
  const old = ok('2026-10-14T06:00:00Z', 25)
  const readings = (r: Record<string, QuotaResult>) => new Map(Object.entries(r))

  it('shows the freshest reading of the group, its own on a tie, a fetched reset first where records replay, and its own reason when nobody has one', async () => {
    await inCase('takes the freshest reading of the group and names where it came from', async () => {
      const r = readings({ 'claude:main': old, 'claude:001': fresh })
      assert.deepEqual(sharedQuota('claude:main', r, ['claude:001']), { ...fresh, from: 'claude:001' })
      assert.deepEqual(sharedQuota('claude:001', r, ['claude:main']), fresh, 'its own reading has no from')
    })
    await inCase(
      'keeps a fetched reset ahead of another directory replaying older quota with a new timestamp',
      async () => {
        const fetched = { ...old, fetched: true }
        const r = readings({ 'codex:main': fetched, 'codex:work': fresh })
        assert.deepEqual(sharedQuota('codex:work', r, ['codex:main'], true), {
          ...fetched,
          from: 'codex:main',
        })
        assert.deepEqual(sharedQuota('codex:main', r, ['codex:work'], true), fetched)
        assert.deepEqual(sharedQuota('codex:work', r, ['codex:main']), fresh)
      },
    )
    await inCase(
      'borrows when the Account has no reading of its own, and keeps its own reason when nobody has one',
      async () => {
        const none: QuotaResult = { status: 'unavailable', reason: 'no-session' }
        assert.deepEqual(
          sharedQuota('claude:main', readings({ 'claude:main': none, 'claude:001': old }), ['claude:001']),
          {
            ...old,
            from: 'claude:001',
          },
        )
        const off: QuotaResult = { status: 'unavailable', reason: 'not-enabled' }
        assert.deepEqual(
          sharedQuota('claude:main', readings({ 'claude:main': off, 'claude:001': none }), ['claude:001']),
          off,
        )
      },
    )
    await inCase('keeps its own reading on a tie', async () => {
      const same = ok(fresh.status === 'ok' ? fresh.observedAt : '', 10)
      assert.deepEqual(
        sharedQuota('claude:main', readings({ 'claude:main': same, 'claude:001': fresh }), ['claude:001']),
        same,
      )
    })
  })

  it('keeps the count of Limit Resets when the freshest reading of the login does not tell it', () => {
    const count = { available: 3, observedAt: '2026-10-14T11:50:00Z' }
    const withCount = { ...ok('2026-10-14T11:50:00Z', 60), limitResets: count }
    const r = readings({ 'codex:main': withCount, 'codex:work': fresh })
    // `codex:work` holds the newer numbers, kept without a count: both show them with the count read ten minutes ago.
    assert.deepEqual(sharedQuota('codex:main', r, ['codex:work']), {
      ...fresh,
      limitResets: count,
      from: 'codex:work',
    })
    assert.deepEqual(sharedQuota('codex:work', r, ['codex:main']), { ...fresh, limitResets: count })
    // A count the freshest reading tells itself stands, zero included; one read over an hour before is not carried.
    const none = { ...fresh, limitResets: { available: 0, observedAt: '2026-10-14T12:00:00Z' } }
    assert.deepEqual(
      sharedQuota('codex:work', readings({ 'codex:main': withCount, 'codex:work': none }), ['codex:main']),
      none,
    )
    const stale = { ...old, limitResets: { available: 3, observedAt: '2026-10-14T06:00:00Z' } }
    assert.deepEqual(
      sharedQuota('codex:work', readings({ 'codex:main': stale, 'codex:work': fresh }), ['codex:main']),
      fresh,
    )
  })
})
