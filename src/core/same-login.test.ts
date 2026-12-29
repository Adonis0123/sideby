// Same Login (spec §3.21, ADR-0016): which Accounts share one Quota, and which reading they show.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { inCase } from '../case-test-helpers.ts'
import { isSameLogin, type LoginMember } from './same-login.ts'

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
