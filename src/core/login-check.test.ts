// Sign in again (spec §3.21 "换个账号登录"): what `sideby login` says before and after the Host's sign-in.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { type LoginSnapshot, loginAfterLine, loginBeforeLine } from './login-check.ts'

const snap = (
  email: string | undefined,
  sameLogin: string[] = [],
  login: LoginSnapshot['login'] = 'logged-in',
) => ({
  login,
  ...(email ? { email } : {}),
  sameLogin,
})

describe('loginBeforeLine', () => {
  it('names the current login and its Same Login peers, and says nothing when signed out or without an email', () => {
    {
      const line = loginBeforeLine('codex:team', snap('me@example.com', ['codex:main']))
      assert.match(line!, /signed in as me@example\.com, the same login as codex:main/)
      assert.match(line!, /private window/)
    }
    assert.equal(loginBeforeLine('codex:team', snap(undefined, [], 'logged-out')), undefined)
    assert.equal(loginBeforeLine('codex:team', snap(undefined)), undefined)
    // A Grok Build 2.0 Cursor sign-in keeps no email (ADR-0122): the peers still say who it is.
    assert.match(loginBeforeLine('grok:001', snap(undefined, ['grok:main']))!, /same login as grok:main/)
  })
})

describe('loginAfterLine', () => {
  it('reports a login of its own, the quota it no longer shares, and a plain re-sign-in of the same login quietly', () => {
    {
      const r = loginAfterLine('codex:team', snap('me@example.com', ['codex:main']), snap('team@example.com'))
      assert.deepEqual(r, {
        line: 'codex:team is signed in as team@example.com; it no longer shares a quota with codex:main.',
        ok: true,
      })
    }
    {
      const r = loginAfterLine('claude:work', snap('me@example.com'), snap('me@example.com'))
      assert.deepEqual(r, { line: 'claude:work is signed in as me@example.com.', ok: true })
    }
  })

  it('warns when the sign-in is the same login as another Account, again or newly', () => {
    {
      const before = snap('me@example.com', ['codex:main'])
      const r = loginAfterLine('codex:team', before, before)
      assert.equal(r!.ok, false)
      assert.match(r!.line, /still signed in as me@example\.com, the same login as codex:main/)
      assert.match(r!.line, /sideby login codex:team` again/)
    }
    {
      const r = loginAfterLine(
        'codex:team',
        snap(undefined, [], 'logged-out'),
        snap('me@example.com', ['codex:main']),
      )
      assert.equal(r!.ok, false)
      assert.match(
        r!.line,
        /now signed in as me@example\.com, the same login as codex:main, so they share one quota/,
      )
    }
  })

  it('says when the Account is still signed out, nothing when the state is unknown, and names peers without an email', () => {
    assert.equal(loginAfterLine('codex:team', snap(undefined), snap(undefined, [], 'logged-out'))!.ok, false)
    assert.equal(loginAfterLine('pi:main', snap(undefined), snap(undefined, [], 'unknown')), undefined)
    // A login that keeps no email (ADR-0122) is named by its Same Login Accounts.
    const same = loginAfterLine('grok:001', snap(undefined, ['grok:main']), snap(undefined, ['grok:main']))
    assert.equal(same!.ok, false)
    assert.match(same!.line, /same login as grok:main, so they share one quota/)
    const split = loginAfterLine('grok:001', snap(undefined, ['grok:main']), snap(undefined))
    assert.deepEqual(split, { line: 'grok:001 no longer shares a quota with grok:main.', ok: true })
  })
})
