import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { type FakeHome, fakeHost, readHostLog, snapshot, withFakeHome } from '../../../testing/index.ts'
import { inCase } from '../../case-test-helpers.ts'
import { quotaStoreFile, readQuotaStore } from '../../core/quota-store.ts'
import { createRuntime } from '../../runtime.ts'
import type { Account } from '../../types.ts'
import { claudeFamily, claudePlugin } from './index.ts'
import { claudeQuotaCacheFile } from './quota-cache.ts'
import { CLAUDE_QUOTA_ARGS, claudeUsageAnswer, resetInstant, usageQuota } from './quota-fetch.ts'

const builtins = [{ plugin: claudePlugin, version: '0.1.0', description: '', defaultEnabled: true }]
/** Words of the answer's other parts, which must never reach a result, the kept answer or a log. */
const PRIVATE = ['secret-skill-x1', 'secret-agent-x2', 'secret-mcp-x3', '4073 requests', 'Start fresh']

/** The text of `claude -p /usage` as Claude Code 2.1.314 writes it (2026-10-30), with fake names. */
const usageText = (session: string, week: string, extra = '') =>
  [
    'You are currently using your subscription to power your Claude Code usage',
    '',
    `Current session: 16% used · ${session}`,
    `Current week (all models): 90% used · ${week}`,
    `Current week (Fable): 0% used · ${week}`,
    extra,
    "What's contributing to your usage?",
    'Approximate · sessions on this machine only · shares overlap',
    'Last 24h · 4073 requests · 9 sessions',
    '  95%  Start fresh when you switch tasks · run /clear',
    '  Top skills: secret-skill-x1  Top subagents: secret-agent-x2  Top MCP servers: secret-mcp-x3',
  ].join('\n')

const answer = (result: string, more: Record<string, unknown> = {}) => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  num_turns: 0,
  total_cost_usd: 0,
  usage: { input_tokens: 0, output_tokens: 0 },
  result,
  local_command: 'usage',
  session_id: 'fake-session',
  ...more,
})

const acct = (name: string, kind: Account['kind'] = 'subscription'): Account => ({
  family: 'claude',
  name,
  ref: `claude:${name}`,
  dir: `/fake/.claude-${name}`,
  isMain: name === 'main',
  kind,
})

/** "resets Oct 30 at 8:30pm (UTC)" for `at`, as Claude Code words it. */
function resetText(at: Date): string {
  const mon = at.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
  const h = at.getUTCHours()
  const mm = at.getUTCMinutes()
  const time = `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`
  return `resets ${mon} ${at.getUTCDate()} at ${time} (UTC)`
}

/** A fake `claude` that records its start and cwd and answers as `<bin>/claude.answer` holds (`hang`: never). */
async function fakeClaude(h: FakeHome, body: unknown): Promise<void> {
  await writeFile(join(h.bin, 'claude.answer'), body === 'hang' ? 'hang' : JSON.stringify(body))
  await fakeHost(h, 'claude', {
    quota: true,
    sleep: body === 'hang' ? 30 : 0,
    onStart: `fs.appendFileSync(${JSON.stringify(join(h.bin, 'claude.cwd'))}, process.cwd() + '\\n')
const a = fs.readFileSync(${JSON.stringify(join(h.bin, 'claude.answer'))}, 'utf8')
if (a !== 'hang') process.stdout.write(a)`,
  })
}

/** ADR-0071: what Claude Code 2.1.358 answers `/usage` with when no subscription login is in effect (2026-12-27). */
const COST_SUMMARY = [
  'Estimated cost:        $0.0000',
  'Total duration (API):  0s',
  'Total duration (wall): 0s',
  'Total code changes:    0 lines added, 0 lines removed',
  'Usage:                 0 input, 0 output, 0 cache read, 0 cache write',
].join('\n')
/** ADR-0071: and with a stored login it could not use, offline or rejected by the server (same version and day). */
const NO_NUMBERS = 'You are currently using your subscription to power your Claude Code usage'

/** A signed-in main Account and `work`, and an API Account. */
async function seed(h: FakeHome): Promise<void> {
  const login = JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com' } })
  await h.write('.claude/.claude.json', login, 0o600)
  await h.write('.claude/settings.json', '{}\n')
  await h.write('.claude-work/.claude.json', login, 0o600)
  await h.write('.claude-work/settings.json', '{}\n')
  await h.write('.claude-api/proxy.env', 'ANTHROPIC_AUTH_TOKEN=fake\n', 0o600)
}

const live = () => {
  const now = new Date()
  return {
    now,
    session: resetText(new Date(now.getTime() + 2 * 3600_000)),
    week: resetText(new Date(now.getTime() + 3 * 86400_000)),
  }
}

describe('Claude quota from /usage (ADR-0063)', () => {
  // 18:00 in Singapore.
  const NOW = Date.parse('2026-10-30T10:00:00.000Z')

  it('reads the session, the week and a named week, each reset at its next occurrence, or nothing rather than a guess', () => {
    const text = usageText('resets Oct 30 at 8:30pm (Asia/Singapore)', 'resets Nov 2 at 4am (Asia/Singapore)')
    assert.deepEqual(usageQuota(text, NOW), [
      { label: '5h', windowMinutes: 300, usedPercent: 16, resetsAt: '2026-10-30T12:30:00.000Z' },
      { label: '7d', windowMinutes: 10080, usedPercent: 90, resetsAt: '2026-11-01T20:00:00.000Z' },
      {
        label: '7d',
        name: 'Fable',
        windowMinutes: 10080,
        usedPercent: 0,
        resetsAt: '2026-11-01T20:00:00.000Z',
      },
    ])
    const progress = usageText(
      '1h 55m of 5h · resets Oct 30 at 8:30pm (Asia/Singapore)',
      'day 7 of 7 · resets Nov 2 at 4am (Asia/Singapore)',
    )
    assert.deepEqual(usageQuota(progress, NOW), usageQuota(text, NOW), 'Claude Code 2.1.341 adds progress')
    const dec30 = Date.parse('2026-12-30T12:00:00.000Z')
    assert.equal(
      resetInstant('resets Jan 2 at 4am (Asia/Singapore)', dec30, 10080),
      Date.parse('2027-01-01T20:00:00.000Z'),
      'next year',
    )
    assert.equal(
      resetInstant('resets Dec 30 at 11am (America/New_York)', dec30, 300),
      Date.parse('2026-12-30T16:00:00.000Z'),
      'same day',
    )
    const newYearsEve = Date.parse('2026-12-31T23:00:00.000Z')
    assert.equal(resetInstant('resets 1am (UTC)', newYearsEve, 300), Date.parse('2027-01-01T01:00:00.000Z'))
    const ok = 'resets Nov 2 at 4am (Asia/Singapore)'
    for (const text of [
      usageText('resets Oct 30 at 8:30pm (Asia/Singapore)', ok).replace('16% used', 'lots used'),
      usageText('resets Oct 30 at 8:30pm (Nowhere/Land)', ok),
      // Not within the 5 hours of a session window.
      usageText('resets Nov 3 at 8:30pm (Asia/Singapore)', ok),
      usageText('resets Oct 30 at 13pm (Asia/Singapore)', ok),
      usageText('resets soon', ok),
      'You are currently using your subscription',
    ])
      assert.equal(usageQuota(text, NOW), null, text.split('\n')[2])
    assert.equal(resetInstant('resets Feb 30 at 4am (UTC)', NOW, 10080), null)
  })

  it('explains a failed answer without repeating its words, and marks only a Host error with the expiry phrase as an Expired Login (ADR-0071, Q10)', () => {
    const text = usageText('resets Oct 30 at 8:30pm (Asia/Singapore)', 'resets Nov 2 at 4am (Asia/Singapore)')
    const cases: [unknown, RegExp][] = [
      [answer(text, { num_turns: 1 }), /cannot report quota/],
      [answer(text, { local_command: undefined }), /cannot report quota/],
      [
        answer('Not logged in · Please run /login secret-mcp-x3', { is_error: true }),
        /sideby login claude:work/,
      ],
      [answer(`${text.replace('16% used', 'some used')}`), /does not recognise/],
      ['nope', /does not recognise/],
    ]
    for (const [a, expected] of cases) {
      const q = claudeUsageAnswer(a, acct('work'), NOW)
      assert.equal(q.status, 'unavailable')
      if (q.status === 'unavailable') {
        assert.equal(q.reason, 'fetch-failed')
        assert.match(q.detail!, expected)
      }
      for (const p of PRIVATE) assert.ok(!JSON.stringify(q).includes(p), p)
    }
    const q = claudeUsageAnswer(
      answer('Login reached its time limit · Please run /login', { is_error: true }),
      acct('work'),
      NOW,
    )
    assert.equal(q.status === 'unavailable' && q.loginExpired, true, 'expiry phrase')
    for (const text of [
      'Not logged in · Please run /login',
      'Please run /login',
      'Invalid API key · Please run /login',
      'Invalid API key · Login reached its time limit',
    ]) {
      for (const extra of [{ is_error: true }, {}]) {
        const r = claudeUsageAnswer(answer(text, extra), acct('work'), NOW)
        assert.equal(r.status === 'unavailable' && r.loginExpired, undefined, text)
      }
    }
    const other = claudeUsageAnswer('nope', acct('work'), NOW)
    assert.equal(other.status === 'unavailable' && other.loginExpired, undefined, 'not JSON')
    const phrase = 'Login reached its time limit · Please run /login'
    const reply = claudeUsageAnswer(
      answer(`You asked about "${phrase}"`, { num_turns: 1, is_error: false, local_command: undefined }),
      acct('work'),
      NOW,
    )
    assert.equal(reply.status === 'unavailable' && reply.loginExpired, undefined, 'model reply')
    assert.match(reply.status === 'unavailable' ? reply.detail! : '', /cannot report quota/, 'model reply')
    const turnError = claudeUsageAnswer(answer(phrase, { num_turns: 1, is_error: true }), acct('work'), NOW)
    assert.equal(turnError.status === 'unavailable' && turnError.loginExpired, undefined, 'turn error')
    const host = claudeUsageAnswer(answer(phrase, { is_error: true }), acct('work'), NOW)
    assert.equal(host.status === 'unavailable' && host.loginExpired, true, 'Host error')
    // The cost summary beside an earlier good answer of the same Account is a lost sign-in (ADR-0071, 2026-12-27).
    const had = { observedAt: '2026-10-30T09:00:00.000Z' }
    const mark = '2026-10-30T09:30:00.000Z'
    const signIn = /sideby login claude:work/
    const unclear = /does not recognise/
    const summary = (more: Record<string, unknown>) => answer(COST_SUMMARY, more)
    const lost: [string, unknown, Parameters<typeof claudeUsageAnswer>[3], true | undefined, RegExp][] = [
      ['after a good answer', answer(COST_SUMMARY), had, true, signIn],
      ['never had Quota, as with API billing', answer(COST_SUMMARY), undefined, undefined, signIn],
      ['a mark alone', answer(COST_SUMMARY), { loginExpiredAt: mark }, undefined, signIn],
      ['marked before', answer(COST_SUMMARY), { ...had, loginExpiredAt: mark }, undefined, signIn],
      ['offline or a rejected login', answer(NO_NUMBERS), had, undefined, /no quota numbers.*asks again/],
      ['an error result', summary({ is_error: true }), had, undefined, /cannot report/],
      ['a model turn', summary({ num_turns: 1 }), had, undefined, /cannot report/],
      ['no local command', summary({ local_command: undefined }), had, undefined, /cannot report/],
      ['another local command', summary({ local_command: 'cost' }), had, undefined, /cannot report/],
      ['no is_error', summary({ is_error: undefined }), had, undefined, unclear],
      ['is_error that is not false', summary({ is_error: 'false' }), had, undefined, unclear],
      ['no num_turns', summary({ num_turns: undefined }), had, undefined, unclear],
      ['num_turns that is not the number 0', summary({ num_turns: '0' }), had, undefined, unclear],
      ['an unused window', answer(`${COST_SUMMARY}\nCurrent session: 0% used`), had, undefined, unclear],
      [
        'an unused window first',
        answer(`Current session: 0% used\n${COST_SUMMARY}`),
        had,
        undefined,
        unclear,
      ],
      [
        'an unreadable window',
        answer(`${COST_SUMMARY}\nCurrent session: lots used`),
        had,
        undefined,
        unclear,
      ],
      ['a line of another kind', answer(`${COST_SUMMARY}\nSomething new: 1`), had, undefined, unclear],
      [
        'only its first two lines',
        answer(COST_SUMMARY.split('\n').slice(0, 2).join('\n')),
        had,
        undefined,
        unclear,
      ],
      ['an unclear form, never had Quota', summary({ is_error: undefined }), undefined, undefined, unclear],
      ['CRLF line ends', answer(`${COST_SUMMARY.replaceAll('\n', '\r\n')}\r\n`), had, true, signIn],
      ...['\r', '\u2028', '\u2029'].map((sep): (typeof lost)[number] => [
        `a window after ${JSON.stringify(sep)}`,
        answer(`${COST_SUMMARY}${sep}Current session: 0% used`),
        had,
        undefined,
        unclear,
      ]),
      ['an empty line first', answer(`\n${COST_SUMMARY}`), had, undefined, unclear],
      ['two line ends last', answer(`${COST_SUMMARY}\n\n`), had, undefined, unclear],
      [
        'Quota lines after it',
        answer(`${COST_SUMMARY}\n${text}`),
        { ...had, loginExpiredAt: mark },
        undefined,
        unclear,
      ],
      [
        'Quota lines before it',
        answer(`${text}\n${COST_SUMMARY}`),
        { ...had, loginExpiredAt: mark },
        undefined,
        unclear,
      ],
    ]
    for (const line of COST_SUMMARY.split('\n'))
      for (const mixed of [`${line}\n${text}`, `${text}\r\n${line}`])
        lost.push([`${line.split(':')[0]} beside Quota lines`, answer(mixed), had, undefined, unclear])
    for (const [why, a, kept, expired, says] of lost) {
      const r = claudeUsageAnswer(a, acct('work'), NOW, kept)
      assert.equal(r.status, 'unavailable', why)
      assert.equal(r.status === 'unavailable' && r.loginExpired, expired, why)
      const detail = r.status === 'unavailable' ? r.detail! : ''
      assert.match(detail, says, why)
      assert.ok(!detail.includes('$0.0000') && !detail.includes('cache read'), why)
    }
    const again = claudeUsageAnswer(answer(COST_SUMMARY), acct('work'), NOW, { ...had, loginExpiredAt: mark })
    assert.doesNotMatch(again.status === 'unavailable' ? again.detail! : '', /is signed out of/, 'a repeat')
    const reasons: [string, string][] = [
      ['You are using your API key', 'api-account'],
      ['You are using your API key. Please run /login to use a subscription.', 'api-account'],
      ['API usage billing. Please run /login', 'api-account'],
      ['Invalid API key · Please run /login', 'fetch-failed'],
      ['Please run /login', 'fetch-failed'],
    ]
    for (const [says, reason] of reasons) {
      const r = claudeUsageAnswer(answer(says), acct('work'), NOW, had)
      assert.equal(r.status === 'unavailable' && r.reason, reason, says)
      assert.equal(r.status === 'unavailable' && r.loginExpired, undefined, says)
    }
  })

  it('finds a lost sign-in from /usage only where the Account had Quota before (ADR-0071, 2026-12-27)', async () => {
    await withFakeHome(async (h) => {
      const login = JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com' } })
      await h.write('.claude.json', login, 0o600)
      await h.write('.claude/settings.json', '{}\n')
      await h.write('.claude-work/settings.json', '{}\n')
      await h.write('.claude-work/.claude.json', login, 0o600)
      const { session, week } = live()
      const good = answer(usageText(session, week))
      await fakeClaude(h, good)
      const answers = (body: unknown) => writeFile(join(h.bin, 'claude.answer'), JSON.stringify(body))
      const rt = await createRuntime({ env: h.env, builtins })
      const [main, work] = await Promise.all(['claude:main', 'claude:work'].map((r) => rt.resolve(r)))
      const kept = (name: string) => readQuotaStore(quotaStoreFile(rt.paths.stateDir, 'claude', name))
      const asked = async () =>
        (await readHostLog(h, 'claude')).map((r) => (r.env.CLAUDE_CONFIG_DIR ? 'work' : 'main'))
      await inCase(
        'a folder that never had Quota, as with API or Console billing, is not marked; the login’s answer still shows',
        async () => {
          await rt.quota(work!)
          await answers(answer(COST_SUMMARY))
          await rt.refreshQuota([work!])
          assert.deepEqual(
            await asked(),
            ['main', 'work'],
            'the first folder for the login, then the one named',
          )
          const never = await kept('work')
          assert.equal(never?.loginExpiredAt, undefined)
          assert.match(never?.error ?? '', /sideby login claude:work/)
          for (const p of ['$0.0000', 'cache read']) assert.ok(!JSON.stringify(never).includes(p), p)
          assert.equal(await rt.loginProblem(work!), undefined)
          const shown = await rt.quota(work!)
          assert.equal(shown.status === 'ok' && shown.from, 'claude:main', 'its failed ask is not what shows')
        },
      )
      let since: string | undefined
      await inCase('a folder that had Quota is marked, and a repeat keeps the first time', async () => {
        await rt.refreshQuota([main!])
        since = (await kept('main'))?.loginExpiredAt
        assert.ok(since)
        assert.equal((await rt.loginProblem(main!))?.kind, 'expired')
        await rt.refreshQuota([main!])
        assert.equal((await kept('main'))?.loginExpiredAt, since)
        assert.equal((await rt.loginProblem(main!))?.kind, 'expired')
      })
      await inCase('signed in again: the folder’s own good answer clears the mark', async () => {
        await answers(good)
        await rt.refreshQuota([main!])
        assert.equal((await kept('main'))?.loginExpiredAt, undefined)
        assert.equal(await rt.loginProblem(main!), undefined)
      })
    })
  })

  it('asks each subscription Account without a session and keeps only the Quota', async () => {
    await withFakeHome(async (h) => {
      await seed(h)
      const { session, week } = live()
      await fakeClaude(h, answer(usageText(session, week)))
      const rt = await createRuntime({
        env: { ...h.env, ANTHROPIC_API_KEY: 'sk-fake', CLAUDE_CONFIG_DIR: '/wrong' },
        builtins,
      })
      const before = await Promise.all(['.claude', '.claude-work'].map((d) => snapshot(h.path(d))))
      for (const ref of ['claude:main', 'claude:work']) {
        const q = await rt.quota(await rt.resolve(ref))
        assert.equal(q.status, 'ok', ref)
        if (q.status !== 'ok') return
        assert.equal(q.fetched, true)
        assert.equal(q.source, 'claude /usage')
        assert.deepEqual(
          q.windows.map((w) => [w.label, w.name, w.usedPercent]),
          [
            ['5h', undefined, 16],
            ['7d', undefined, 90],
            ['7d', 'Fable', 0],
          ],
        )
        for (const p of PRIVATE) assert.ok(!JSON.stringify(q).includes(p), p)
      }
      const runs = await readHostLog(h, 'claude')
      assert.equal(runs.length, 2)
      assert.ok(runs.every((r) => JSON.stringify(r.argv) === JSON.stringify(CLAUDE_QUOTA_ARGS)))
      assert.equal(runs[0]!.env.CLAUDE_CONFIG_DIR, undefined)
      assert.equal(runs[1]!.env.CLAUDE_CONFIG_DIR, h.path('.claude-work'))
      assert.ok(runs.every((r) => r.env.ANTHROPIC_API_KEY === undefined))
      const cwds = (await readFile(join(h.bin, 'claude.cwd'), 'utf8')).trim().split('\n')
      assert.deepEqual([...new Set(cwds)], [join(rt.paths.stateDir, 'quota', 'claude-run')])
      assert.deepEqual(await Promise.all(['.claude', '.claude-work'].map((d) => snapshot(h.path(d)))), before)
      // Nothing of the answer's other parts is kept anywhere in sideby's state.
      for (const name of await readdir(join(rt.paths.stateDir, 'quota', 'claude'))) {
        const kept = await readFile(join(rt.paths.stateDir, 'quota', 'claude', name), 'utf8')
        for (const p of PRIVATE) assert.ok(!kept.includes(p), `${name}: ${p}`)
      }
      // The API Account is never asked.
      const api = await rt.quota(await rt.resolve('claude:api'))
      assert.equal(api.status === 'unavailable' && api.reason, 'api-account')
      assert.equal((await readHostLog(h, 'claude')).length, 2)
      // Asked again only after `everyMinutes`.
      await rt.quota(await rt.resolve('claude:main'))
      assert.equal((await readHostLog(h, 'claude')).length, 2)
    })
  })

  it('shows the newer of the status line reading and the fetched answer', async () => {
    await withFakeHome(async (h) => {
      await seed(h)
      const { now, session, week } = live()
      await fakeClaude(h, answer(usageText(session, week)))
      const rt = await createRuntime({ env: h.env, builtins })
      const tap = (at: Date) =>
        h.write(
          claudeQuotaCacheFile(rt.paths.stateDir, 'work').slice(h.home.length + 1),
          JSON.stringify({
            version: 1,
            observedAt: at.toISOString(),
            windows: [
              {
                label: '5h',
                windowMinutes: 300,
                usedPercent: 42,
                resetsAt: new Date(now.getTime() + 3600_000).toISOString(),
              },
            ],
          }),
        )
      await tap(new Date(now.getTime() - 3600_000))
      const work = await rt.resolve('claude:work')
      const older = await rt.quota(work)
      assert.equal(older.status === 'ok' && older.fetched, true)
      await tap(new Date(Date.now() + 60_000))
      const newer = await rt.quota(work)
      assert.equal(newer.status === 'ok' && newer.windows[0]!.usedPercent, 42)
      assert.equal(newer.status === 'ok' && newer.fetched, undefined)
    })
  })

  it('does not start Claude Code when turned off or in CI, even for a refresh', async () => {
    for (const ci of [false, true])
      await withFakeHome(async (h) => {
        await seed(h)
        await fakeClaude(h, answer('unused'))
        if (!ci)
          await h.write('.config/sideby/config.json', JSON.stringify({ quota: { check: { claude: false } } }))
        const rt = await createRuntime({ env: { ...h.env, ...(ci ? { CI: '1' } : {}) }, builtins })
        await rt.refreshQuota([await rt.resolve('claude:main')])
        const q = await rt.quota(await rt.resolve('claude:main'))
        assert.equal(q.status === 'unavailable' && q.reason, 'not-enabled')
        assert.deepEqual(await readHostLog(h, 'claude'), [])
        await assert.rejects(readFile(quotaStoreFile(rt.paths.stateDir, 'claude', 'main')))
      })
  })

  it('ends only its own query when the deadline aborts it', async () => {
    await withFakeHome(async (h) => {
      await seed(h)
      await fakeClaude(h, 'hang')
      const rt = await createRuntime({ env: h.env, builtins })
      const a = await rt.resolve('claude:work')
      assert.ok(claudeFamily.fetchQuota)
      const ac = new AbortController()
      const logFile = join(h.bin, 'claude.log')
      const poll = setInterval(() => {
        if (existsSync(logFile)) ac.abort()
      }, 25)
      const fallback = setTimeout(() => ac.abort(), 5000)
      try {
        const q = await claudeFamily.fetchQuota.fetch(a, {
          ...rt.readContext(),
          hostEnv: { ...h.env, CLAUDE_CONFIG_DIR: a.dir },
          signal: ac.signal,
        })
        assert.equal(q.status === 'unavailable' && q.reason, 'fetch-failed')
        if (q.status === 'unavailable') assert.match(q.detail!, /stopped/)
      } finally {
        clearInterval(poll)
        clearTimeout(fallback)
      }
      const runs = await readHostLog(h, 'claude')
      assert.ok(runs.some((r) => r.signal === 'SIGTERM'))
    })
  })
})
