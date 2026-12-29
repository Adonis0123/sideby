// Per-Host hook readers (spec §3.17): a used-up Quota is told apart from a transient rate limit, and a half-written
// rollout line does not hide the last good one.
import assert from 'node:assert/strict'
import { appendFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { inCase } from '../case-test-helpers.ts'
import { claudeHookReader } from '../families/claude/handoff-hook.ts'
import { codexHookReader } from '../families/codex/handoff-hook.ts'
import { grokHookReader } from '../families/grok/handoff-hook.ts'

/** The fullest window's used percent, as the hook reads it; null when unknown. */
const top = (w: { usedPercent: number }[] | null) => (w ? Math.max(0, ...w.map((x) => x.usedPercent)) : null)

const NOW = new Date('2026-10-09T12:00:00Z')

describe('Claude hook reader', () => {
  const hit = (input: Record<string, unknown>, pressure: number | null) =>
    claudeHookReader.limitHit!(input, pressure, 95)
  it('needs rate_limit plus a full window or used-up wording, old or "hit your … limit" (2.1.312+), never a throttle', async () => {
    await inCase('needs rate_limit plus a full window or used-up wording', async () => {
      assert.equal(hit({ error: 'rate_limit', error_details: '529 Overloaded' }, 40), false)
      assert.equal(hit({ error: 'rate_limit', error_details: '529 Overloaded' }, 96), true)
      assert.equal(
        hit({ error: 'rate_limit', last_assistant_message: '5-hour limit reached ∙ resets 3pm' }, null),
        true,
      )
      assert.equal(hit({ error: 'server_error', error_details: 'usage limit reached' }, 99), false)
    })
    await inCase(
      'knows the "hit your … limit" wording of Claude Code 2.1.312 and later while the cache lags',
      async () => {
        const msg = "You've hit your 5-hour limit · resets 9:40pm (Asia/Singapore)"
        assert.equal(hit({ error: 'rate_limit', last_assistant_message: msg }, 35), true)
        assert.equal(
          hit({ error: 'rate_limit', last_assistant_message: "You've hit your weekly limit" }, null),
          true,
        )
        // A throttle is not a used-up Quota.
        assert.equal(hit({ error: 'rate_limit', error_details: "You've hit your rate limit" }, 35), false)
        assert.equal(hit({ error: 'rate_limit', error_details: 'Rate limit reached' }, 35), false)
      },
    )
  })
})

describe('Grok hook reader', () => {
  const hit = (input: Record<string, unknown>) => grokHookReader.limitHit!(input, null, 95)
  it('matches used-up wording whatever the error class, and nothing transient', () => {
    assert.equal(hit({ error: 'unknown', errorDetails: 'status 402: You hit your weekly limit.' }), true)
    assert.equal(
      hit({
        error: 'rate_limit',
        lastAssistantMessage: 'You’ve reached your free Grok Build usage limit for now… try again later',
      }),
      true,
    )
    assert.equal(hit({ error: 'unknown', errorDetails: 'status 403 Forbidden' }), false)
    assert.equal(
      hit({
        error: 'rate_limit',
        errorDetails: 'You’ve hit the rate limit for your plan. Upgrade your account or try again later.',
      }),
      false,
    )
    assert.equal(
      hit({
        error: 'rate_limit',
        errorDetails:
          'You’ve hit your team’s API rate limit. Ask a team admin to purchase more credits for higher limits, or try again later.',
      }),
      false,
    )
    assert.equal(hit({ error: 'unknown', errorDetails: 'out of credits', subagentType: 'explore' }), false)
  })
})

describe('Codex hook reader', () => {
  const event = (used: number) =>
    `${JSON.stringify({
      timestamp: NOW.toISOString(),
      type: 'event_msg',
      payload: {
        type: 'token_count',
        rate_limits: {
          primary: { used_percent: used, window_minutes: 300, resets_at: NOW.getTime() / 1000 + 3600 },
        },
      },
    })}\n`

  it('reads the last good rate_limits, skips a half-written line, and returns null without a transcript or rate_limits', async () => {
    await inCase('reads the last good rate_limits and skips a half-written line', async () => {
      await withFakeHome(async (h) => {
        const file = await h.write('rollout.jsonl', event(70) + event(91))
        await appendFile(file, event(99).slice(0, 40))
        assert.equal(top(await codexHookReader.windows!({ transcript_path: file }, {}, NOW)), 91)
      })
    })
    await inCase('returns null without a transcript or rate_limits', async () => {
      await withFakeHome(async (h) => {
        const file = await h.write('rollout.jsonl', '{"type":"session_meta"}\n')
        assert.equal(top(await codexHookReader.windows!({ transcript_path: file }, {}, NOW)), null)
        assert.equal(top(await codexHookReader.windows!({}, {}, NOW)), null)
      })
    })
  })
})

describe('claudeHookReader.loginLost (ADR-0158)', () => {
  const lost = (last_assistant_message: string, error = 'authentication_failed', env = {}) =>
    claudeHookReader.loginLost!({ error, last_assistant_message }, env)

  it('takes only words that say the login is gone, never another refusal', () => {
    for (const text of [
      'Login reached its time limit · Please run /login',
      'Failed to authenticate. API Error: 401 OAuth access token has expired. Re-authenticate to continue.',
      'Failed to authenticate: OAuth session expired and could not be refreshed',
      'Not logged in · Please run /login',
    ])
      assert.equal(lost(text), true, text)
    for (const text of [
      'API Error: 403 Request not allowed',
      'Please run /login · API Error: 403 Attention Required! | Cloudflare',
      'Failed to authenticate. API Error: 401 Invalid bearer token',
      'Invalid API key · Please run /login',
    ])
      assert.equal(lost(text), false, text)
    assert.equal(lost('Not logged in · Please run /login', 'rate_limit'), false)
    const both = { error: 'authentication_failed', error_details: '403 Request not allowed' }
    const said = { ...both, last_assistant_message: 'Not logged in · Please run /login' }
    assert.equal(claudeHookReader.loginLost!(said, {}), false, 'the named cause wins')
    for (const cause of ['Connection refused', 'Invalid access token'])
      assert.equal(claudeHookReader.loginLost!({ ...said, error_details: cause }, {}), false, cause)
    assert.equal(lost('403 forbidden: OAuth access token has expired'), false)
    assert.equal(
      lost('Not logged in · Please run /login', undefined, { ANTHROPIC_API_KEY: 'x' }),
      false,
      'an API Account has no login to lose',
    )
  })
})
