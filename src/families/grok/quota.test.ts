import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { diffSnapshots, type FakeHome, snapshot, withFakeHome } from '../../../testing/index.ts'
import { quotaStoreFile, readQuotaStore, writeQuotaStore } from '../../core/quota-store.ts'
import { createRuntime } from '../../runtime.ts'
import { grokAccountFromEnv, grokHookReader } from './handoff-hook.ts'
import { grokPlugin } from './index.ts'
import { fetchGrokQuota } from './quota.ts'
import {
  GROK_BILLING_MSG,
  grokQuota,
  grokUsageQuota,
  lastGrokBilling,
  readGrokLogQuota,
} from './quota-log.ts'

const top = (w: { usedPercent: number }[] | null) => (w ? Math.max(0, ...w.map((x) => x.usedPercent)) : null)

const builtins = [{ plugin: grokPlugin, version: '0.1.0', description: '', defaultEnabled: true }]

const iso = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString()
const START = iso(-24)
const END = iso(24 * 6)
const SECRETS = ['u-secret-7781', 'tok-tail-9f3c', 'team-secret-55']

const billing = (pct: number, end = END) => ({
  config: {
    creditUsagePercent: pct,
    currentPeriod: { type: 'USAGE_PERIOD_TYPE_WEEKLY', start: START, end },
    billingPeriodStart: START,
    billingPeriodEnd: end,
    teamId: SECRETS[2],
  },
  subscription_tier: 'SuperGrok Heavy',
  user_id: SECRETS[0],
})

const usagePayload = (pct: number, end = END) => ({
  status: 'ok',
  plan: 'Ultra',
  period: 'monthly',
  usedPercent: pct,
  resetsAt: end,
  userId: SECRETS[0],
})

type UnsupportedUsageKind =
  | 'unexpected-arg'
  | 'unexpected-arg-with-help'
  | 'unexpected-arg-with-ansi'
  | 'unrecognized-subcommand'
  | 'unrecognized-subcommand-with-help'
  | 'unrecognized-subcommand-with-ansi'
  | 'silent-exit'

async function fakeGrok(
  h: FakeHome,
  mode = 'usage-ok',
  pct = 6,
  unsupportedUsage: UnsupportedUsageKind = 'unexpected-arg',
): Promise<void> {
  await writeFile(join(h.bin, 'grok.mode'), mode)
  const answers = {
    ok: { result: billing(pct) },
    notfound: { error: { code: -32601, message: 'Method not found' } },
    auth: {
      error: {
        code: -32000,
        message: 'Authentication required',
        data: 'Authentication required to fetch billing data',
      },
    },
    apikey: {
      error: {
        code: -32000,
        message: 'Authentication required',
        data: 'Billing data requires auth with grok.com. Run `grok login` to authenticate.',
      },
    },
    garbage: { result: { nothing: SECRETS[0] } },
    internal: {
      error: { code: -32603, message: 'Internal error', data: `Billing service error: ${SECRETS[1]}` },
    },
  }
  const usageOk = usagePayload(pct)
  const script = `#!${process.execPath}
const fs = require('node:fs')
const log = ${JSON.stringify(join(h.bin, 'grok.log'))}
const rec = (o) => fs.appendFileSync(log, JSON.stringify(o) + '\\n')
process.on('SIGTERM', () => { rec({ signal: 'SIGTERM' }); process.exit(143) })
const argv = process.argv.slice(2)
rec({ argv, grokHome: process.env.GROK_HOME ?? null, noUpdate: process.env.GROK_DISABLE_AUTOUPDATER ?? null, xai: process.env.XAI_API_KEY ?? null })
const mode = fs.readFileSync(${JSON.stringify(join(h.bin, 'grok.mode'))}, 'utf8').trim()
if (argv[0] === 'usage') {
  if (mode === 'usage-ok') {
    process.stdout.write(JSON.stringify(${JSON.stringify(usageOk)}) + '\\n')
    process.exit(0)
  }
  if (mode === 'usage-not-signed-in') {
    process.stderr.write('Error: Not signed in. Run \`grok login\` to authenticate. ${SECRETS[1]}\\n')
    process.exit(1)
  }
  if (mode === 'usage-team') {
    process.stderr.write('Error: Usage limits are managed by your team (${SECRETS[2]}).\\n')
    process.exit(1)
  }
  if (mode === 'usage-garbage') {
    process.stdout.write(JSON.stringify({ status: 'ok', nothing: ${JSON.stringify(SECRETS[0])} }) + '\\n')
    process.exit(0)
  }
  if (mode === 'usage-runtime-error') {
    process.stderr.write('Error: failed to connect to daemon (${SECRETS[1]})\\n')
    process.exit(1)
  }
  if (mode === 'usage-einval') {
    process.stderr.write('Error: failed to connect to daemon: Invalid argument (os error 22)\\n')
    process.exit(1)
  }
  if (mode === 'usage-einval-mentioning-usage') {
    process.stderr.write('Error: failed to fetch usage: Invalid argument (os error 22)\\n')
    process.exit(1)
  }
  if (mode === 'usage-invalid-arg-usage-limit') {
    process.stderr.write('Error: failed to fetch usage: invalid argument: usage limit exceeded\\n')
    process.exit(1)
  }
  if (mode === 'usage-unrelated-flag') {
    process.stderr.write("error: unknown flag '--foo'\\n")
    process.exit(2)
  }
  if (mode === 'usage-unrelated-flag-ansi') {
    process.stderr.write("\\x1b[31merror:\\x1b[0m unknown flag '\\x1b[33m--foo\\x1b[0m'\\n")
    process.exit(2)
  }
  if (mode === 'usage-crossline-lf') {
    process.stderr.write('error: invalid argument\\n\\nUsage: grok usage [OPTIONS]\\n')
    process.exit(2)
  }
  if (mode === 'usage-crossline-crlf') {
    process.stderr.write('error: invalid argument\\r\\n\\r\\nUsage: grok usage [OPTIONS]\\r\\n')
    process.exit(2)
  }
  if (mode === 'usage-json-with-unsupported-stderr') {
    process.stdout.write(JSON.stringify({ status: 'error', message: ${JSON.stringify(SECRETS[1])} }) + '\\n')
    process.stderr.write("error: unrecognized subcommand 'usage'\\n")
    process.exit(2)
  }
  if (mode === 'usage-help-with-json-array') {
    process.stdout.write('Usage: grok [OPTIONS] [PROMPT]\\n["' + ${JSON.stringify(SECRETS[1])} + '"]\\n')
    process.stderr.write("error: unrecognized subcommand 'usage'\\n")
    process.exit(2)
  }
  if (mode === 'usage-json-error') {
    process.stdout.write(JSON.stringify({ status: 'error', message: ${JSON.stringify(SECRETS[1])} }) + '\\n')
    process.exit(1)
  }
  if (mode === 'usage-hang') {
    setInterval(() => {}, 1000)
    return
  }
  const unsupported = ${JSON.stringify(unsupportedUsage)}
  if (unsupported === 'unexpected-arg') {
    process.stderr.write("error: unexpected argument '--json' found\\n\\n  tip: a similar argument exists: '--json-schema'\\n")
    process.exit(2)
  }
  if (unsupported === 'unexpected-arg-with-help') {
    process.stdout.write('Usage: grok [OPTIONS] [PROMPT]\\n\\nArguments:\\n  [PROMPT]  Initial prompt\\n')
    process.stderr.write("error: unexpected argument '--json' found\\n")
    process.exit(2)
  }
  if (unsupported === 'unexpected-arg-with-ansi') {
    process.stdout.write('\\x1b[1;4mUsage:\\x1b[0m grok [OPTIONS] [PROMPT]\\n  [PROMPT]  Initial prompt\\n')
    process.stderr.write("\\x1b[31merror:\\x1b[0m unexpected argument '\\x1b[33m--json\\x1b[0m' found\\n")
    process.exit(2)
  }
  if (unsupported === 'unrecognized-subcommand') {
    process.stderr.write("error: unrecognized subcommand 'usage'\\n")
    process.exit(2)
  }
  if (unsupported === 'unrecognized-subcommand-with-help') {
    process.stdout.write('Usage: grok [OPTIONS] [PROMPT]\\n\\nArguments:\\n  [PROMPT]  Initial prompt\\n')
    process.stderr.write("error: unrecognized subcommand 'usage'\\n")
    process.exit(2)
  }
  if (unsupported === 'unrecognized-subcommand-with-ansi') {
    process.stdout.write('\\x1b[1;4mUsage:\\x1b[0m grok [OPTIONS] [PROMPT]\\n  [PROMPT]  Initial prompt\\n')
    process.stderr.write("\\x1b[31merror:\\x1b[0m unrecognized subcommand '\\x1b[33musage\\x1b[0m'\\n")
    process.exit(2)
  }
  process.exit(0)
}
const answers = ${JSON.stringify(answers)}
if (mode === 'exit') process.exit(0)
let buf = ''
process.stdin.on('data', (d) => {
  buf += d
  let i
  while ((i = buf.indexOf('\\n')) >= 0) {
    const req = JSON.parse(buf.slice(0, i))
    buf = buf.slice(i + 1)
    rec({ req })
    if (mode === 'hang') continue
    const once = { expired: answers.internal, authonce: answers.auth }[mode]
    const answer = once ? (req.id === 1 ? once : answers.ok) : mode.startsWith('usage-') ? answers.notfound : answers[mode]
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, ...answer }) + '\\n')
  }
})
process.stdin.on('end', () => { if (mode !== 'hang') process.exit(0) })
if (mode === 'hang') setInterval(() => {}, 1000)
`
  await writeFile(join(h.bin, 'grok'), script, { mode: 0o755 })
}

async function grokLog(h: FakeHome): Promise<Record<string, unknown>[]> {
  try {
    return (await readFile(join(h.bin, 'grok.log'), 'utf8'))
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
  } catch {
    return []
  }
}

const starts = async (h: FakeHome) => (await grokLog(h)).filter((r) => r.argv).length
const agentStarts = async (h: FakeHome) =>
  (await grokLog(h)).filter((r) => Array.isArray(r.argv) && r.argv[0] === 'agent').length

async function seed(h: FakeHome, ...names: string[]) {
  await h.write('.grok/auth.json', '{}', 0o600)
  await h.write('.grok/config.toml', 'model = "grok-main"\n')
  for (const n of names) {
    await h.write(`.grok-${n}/auth.json`, '{}', 0o600)
    await h.write(`.grok-${n}/config.toml`, '')
  }
}

const logLine = (ts: string, msg: string, ctx: unknown) =>
  JSON.stringify({ ts, src: 'x', lvl: 'info', msg, ctx })

const assertNoSecrets = (text: string) => {
  for (const s of SECRETS) assert.ok(!text.includes(s), `leaked ${s}`)
}

describe('Grok quota (spec §3.26)', () => {
  it('on Grok 2.0+ asks `grok usage --json` directly without starting `grok agent`, with each account GROK_HOME', async () => {
    await withFakeHome(async (h) => {
      await seed(h, 'work')
      await fakeGrok(h, 'usage-ok', 12.5)
      const rt = await createRuntime({ env: { ...h.env, XAI_API_KEY: 'leak-me' }, builtins })
      const before = await snapshot(h.home)
      const main = await rt.quota(await rt.resolve('grok:main'))
      const work = await rt.quota(await rt.resolve('grok:work'))
      for (const q of [main, work]) {
        assert.equal(q.status, 'ok')
        if (q.status !== 'ok') return
        assert.equal(q.fetched, true)
        assert.equal(q.plan, 'Ultra')
        assert.equal(q.source, 'grok usage')
        assert.deepEqual(q.windows, [
          { label: '30d', windowMinutes: 43200, usedPercent: 12.5, resetsAt: new Date(END).toISOString() },
        ])
        assertNoSecrets(JSON.stringify(q))
      }
      const log = await grokLog(h)
      const runs = log.filter((r) => r.argv)
      assert.deepEqual(
        runs.map((r) => r.argv),
        [
          ['usage', '--json'],
          ['usage', '--json'],
        ],
      )
      assert.deepEqual(runs.map((r) => r.grokHome).sort(), [h.path('.grok-work'), null].sort())
      assert.ok(runs.every((r) => r.noUpdate === '1' && r.xai === null))
      assert.equal(log.filter((r) => r.req).length, 0, 'Grok 2.0+ must never invoke deprecated _x.ai/billing')
      const changed = diffSnapshots(before, await snapshot(h.home))
      assert.ok(changed.length > 0)
      assert.deepEqual(
        changed.filter(
          (p) => !['.local', '.local/state'].includes(p) && !p.startsWith('.local/state/sideby'),
        ),
        [],
      )
      const kept = await readFile(quotaStoreFile(rt.paths.stateDir, 'grok', 'main'), 'utf8')
      assertNoSecrets(kept)
    })
  })

  it('on Grok 2.0+ errors and aborts never falls back to `grok agent`, leaks no secrets, and keeps the last good answer', async () => {
    const cases: [string, RegExp][] = [
      ['usage-not-signed-in', /not signed in.*run `sideby login grok:main`/],
      ['usage-team', /managed by its team/],
      ['usage-garbage', /does not recognise/],
      ['usage-runtime-error', /could not report the quota/],
      ['usage-einval', /could not report the quota/],
      ['usage-einval-mentioning-usage', /could not report the quota/],
      ['usage-invalid-arg-usage-limit', /could not report the quota/],
      ['usage-unrelated-flag', /could not report the quota/],
      ['usage-unrelated-flag-ansi', /could not report the quota/],
      ['usage-crossline-lf', /could not report the quota/],
      ['usage-crossline-crlf', /could not report the quota/],
      ['usage-json-with-unsupported-stderr', /could not report the quota/],
      ['usage-help-with-json-array', /could not report the quota/],
      ['usage-json-error', /could not report the quota/],
    ]
    for (const [mode, want] of cases)
      await withFakeHome(async (h) => {
        await seed(h)
        await fakeGrok(h, mode)
        const rt = await createRuntime({ env: h.env, builtins })
        const q = await rt.quota(await rt.resolve('grok:main'))
        assert.equal(q.status, 'unavailable', mode)
        if (q.status !== 'unavailable') return
        assert.equal(q.reason, 'fetch-failed', mode)
        assert.match(q.detail ?? '', want, mode)
        assertNoSecrets(JSON.stringify(q))
        assert.equal(await starts(h), 1, `${mode} should spawn grok once`)
        assert.equal(await agentStarts(h), 0, `${mode} must not fall back to grok agent`)
      })

    await withFakeHome(async (h) => {
      await seed(h)
      await fakeGrok(h, 'usage-ok', 35)
      const rt = await createRuntime({ env: h.env, builtins })
      const main = await rt.resolve('grok:main')
      await rt.quota(main)
      await fakeGrok(h, 'usage-runtime-error')
      await rt.refreshQuota([main])
      const q = await rt.quota(main)
      assert.equal(q.status, 'ok')
      if (q.status !== 'ok') return
      assert.equal(q.windows[0]!.usedPercent, 35)
      assert.match(q.fetchError ?? '', /could not report the quota/)
      assert.equal(await agentStarts(h), 0)
    })

    await withFakeHome(async (h) => {
      await seed(h)
      await fakeGrok(h, 'usage-hang')
      const rt = await createRuntime({ env: h.env, builtins })
      const main = await rt.resolve('grok:main')
      const aborted = await fetchGrokQuota(main, {
        home: h.home,
        env: h.env,
        hostEnv: h.env,
        configDir: rt.paths.configDir,
        stateDir: rt.paths.stateDir,
        now: new Date(),
        signal: AbortSignal.abort(),
      })
      assert.equal(aborted.status, 'unavailable')
      if (aborted.status === 'unavailable') assert.match(aborted.detail ?? '', /quota check was stopped/)
      assert.equal(await starts(h), 0)

      const ac = new AbortController()
      const pending = fetchGrokQuota(main, {
        home: h.home,
        env: h.env,
        hostEnv: h.env,
        configDir: rt.paths.configDir,
        stateDir: rt.paths.stateDir,
        now: new Date(),
        signal: ac.signal,
      })
      const deadline = Date.now() + 5000
      while ((await starts(h)) < 1 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25))
      assert.equal(await starts(h), 1)
      ac.abort()
      const q = await pending
      assert.equal(q.status, 'unavailable')
      if (q.status === 'unavailable') assert.match(q.detail ?? '', /quota check was stopped/)
      while (!(await grokLog(h)).some((r) => r.signal === 'SIGTERM') && Date.now() < deadline)
        await new Promise((r) => setTimeout(r, 25))
      assert.ok((await grokLog(h)).some((r) => r.signal === 'SIGTERM'))
      assert.equal(await starts(h), 1)
      assert.equal(await agentStarts(h), 0)
    })

    await withFakeHome(async (h) => {
      await seed(h)
      const rt = await createRuntime({ env: { ...h.env, PATH: h.bin }, builtins })
      const main = await rt.resolve('grok:main')
      const q = await fetchGrokQuota(main, {
        home: h.home,
        env: { ...h.env, PATH: h.bin },
        hostEnv: { ...h.env, PATH: h.bin },
        configDir: rt.paths.configDir,
        stateDir: rt.paths.stateDir,
        now: new Date(),
        signal: AbortSignal.timeout(5000),
      })
      assert.equal(q.status, 'unavailable')
      if (q.status === 'unavailable') assert.match(q.detail ?? '', /not installed or not on PATH/)
    })
  })

  it('falls back to `_x.ai/billing` when an older Grok CLI rejects `grok usage --json`', async () => {
    for (const kind of [
      'unexpected-arg',
      'unexpected-arg-with-help',
      'unexpected-arg-with-ansi',
      'unrecognized-subcommand',
      'unrecognized-subcommand-with-help',
      'unrecognized-subcommand-with-ansi',
      'silent-exit',
    ] as const)
      await withFakeHome(async (h) => {
        await seed(h, 'work')
        await fakeGrok(h, 'ok', 6, kind)
        const rt = await createRuntime({ env: { ...h.env, XAI_API_KEY: 'leak-me' }, builtins })
        const before = await snapshot(h.home)
        const main = await rt.quota(await rt.resolve('grok:main'))
        const work = await rt.quota(await rt.resolve('grok:work'))
        for (const q of [main, work]) {
          assert.equal(q.status, 'ok', kind)
          if (q.status !== 'ok') return
          assert.equal(q.fetched, true, kind)
          assert.equal(q.plan, 'SuperGrok Heavy', kind)
          assert.equal(q.source, 'grok agent', kind)
          assert.deepEqual(
            q.windows,
            [{ label: '7d', windowMinutes: 10080, usedPercent: 6, resetsAt: new Date(END).toISOString() }],
            kind,
          )
          assertNoSecrets(JSON.stringify(q))
        }
        const log = await grokLog(h)
        const runs = log.filter((r) => r.argv)
        const agentRuns = runs.filter((r) => Array.isArray(r.argv) && r.argv[0] === 'agent')
        assert.deepEqual(
          agentRuns.map((r) => r.argv),
          [
            ['agent', '--no-leader', 'stdio'],
            ['agent', '--no-leader', 'stdio'],
          ],
          kind,
        )
        assert.deepEqual(agentRuns.map((r) => r.grokHome).sort(), [h.path('.grok-work'), null].sort(), kind)
        assert.ok(
          runs.every((r) => r.noUpdate === '1' && r.xai === null),
          kind,
        )
        assert.deepEqual(
          log.filter((r) => r.req).map((r) => (r.req as { method: string }).method),
          ['_x.ai/billing', '_x.ai/billing'],
          kind,
        )
        const changed = diffSnapshots(before, await snapshot(h.home))
        assert.ok(changed.length > 0, kind)
        assert.deepEqual(
          changed.filter(
            (p) => !['.local', '.local/state'].includes(p) && !p.startsWith('.local/state/sideby'),
          ),
          [],
          kind,
        )
        const kept = await readFile(quotaStoreFile(rt.paths.stateDir, 'grok', 'main'), 'utf8')
        assertNoSecrets(kept)
      })
  })

  it('asks again only after 15 minutes or on refresh, and never when turned off, in CI, signed out or for an API account', async () => {
    await withFakeHome(async (h) => {
      await seed(h)
      await fakeGrok(h, 'usage-ok')
      const rt = await createRuntime({ env: h.env, builtins })
      const main = await rt.resolve('grok:main')
      await rt.quota(main)
      await rt.quota(main)
      assert.equal(await starts(h), 1)
      await rt.refreshQuota()
      assert.equal(await starts(h), 2)
      const file = quotaStoreFile(rt.paths.stateDir, 'grok', 'main')
      const entry = (await readQuotaStore(file))!
      await writeQuotaStore(file, { ...entry, attemptedAt: iso(-0.3) })
      await rt.quota(main)
      assert.equal(await starts(h), 3)
      await writeQuotaStore(file, { ...entry, attemptedAt: iso(-1) })
      await rt.quota(main, { fetch: 'never' })
      assert.equal(await starts(h), 3)
      assert.equal(await agentStarts(h), 0)
    })
    await withFakeHome(async (h) => {
      await seed(h)
      await h.mkdir('.grok-out')
      await h.write('.grok-out/config.toml', '')
      await h.write('.grok-key/proxy.env', 'XAI_API_KEY=x\n', 0o600)
      await fakeGrok(h, 'usage-ok')
      const off = await createRuntime({ env: h.env, builtins })
      assert.deepEqual(await off.setQuotaCheck('grok', false), { changed: true })
      const q = await off.quota(await off.resolve('grok:main'))
      assert.equal(q.status === 'unavailable' && q.reason, 'not-enabled')
      assert.deepEqual(JSON.parse(await readFile(off.paths.configFile, 'utf8')).quota, {
        check: { grok: false },
      })
      assert.equal(off.quotaChecks()[0]!.on, false)
      assert.equal(await starts(h), 0)
      await off.setQuotaCheck('grok', true)
      assert.equal(JSON.parse(await readFile(off.paths.configFile, 'utf8')).quota, undefined)

      const ci = await createRuntime({ env: { ...h.env, CI: 'true' }, builtins })
      assert.equal((await ci.quota(await ci.resolve('grok:main'))).status, 'unavailable')
      assert.match(ci.quotaChecks()[0]!.blocked ?? '', /CI/)
      const rt = await createRuntime({ env: h.env, builtins })
      await rt.quota(await rt.resolve('grok:out'))
      assert.equal((await rt.quota(await rt.resolve('grok:key'))).status, 'unavailable')
      assert.equal(await starts(h), 0)
    })
  })

  it('on a failed legacy billing answer asks once more in the same Grok, then says why and what to do, and keeps the last good answer on show', async () => {
    const cases: [string, RegExp][] = [
      ['notfound', /cannot report the quota; update Grok/],
      ['auth', /expired; run `sideby login grok:main`/],
      ['apikey', /API key, which has no subscription quota/],
      ['garbage', /does not recognise/],
      ['exit', /exited without answering/],
      ['internal', /could not get the quota from xAI \(error -32603\)/],
    ]
    for (const [mode, want] of cases)
      await withFakeHome(async (h) => {
        await seed(h)
        await fakeGrok(h, mode)
        const rt = await createRuntime({ env: h.env, builtins })
        const q = await rt.quota(await rt.resolve('grok:main'))
        assert.equal(q.status, 'unavailable', mode)
        if (q.status !== 'unavailable') return
        assert.equal(q.reason, 'fetch-failed', mode)
        assert.match(q.detail ?? '', want, mode)
        assert.ok(!(q.detail ?? '').includes('Billing data requires'), mode)
        assertNoSecrets(JSON.stringify(q))
      })
    for (const mode of ['expired', 'authonce'])
      await withFakeHome(async (h) => {
        await seed(h)
        await fakeGrok(h, mode)
        const rt = await createRuntime({ env: h.env, builtins })
        const main = await rt.resolve('grok:main')
        const q = await rt.quota(main)
        assert.equal(q.status === 'ok' && q.windows[0]?.usedPercent, 6, mode)
        assert.equal(await agentStarts(h), 1, mode)
        assert.deepEqual(
          (await grokLog(h)).filter((r) => r.req).map((r) => (r.req as { id: number }).id),
          [1, 2],
          mode,
        )
        assert.equal((await rt.status(main)).loginProblem, undefined, mode)
      })
    await withFakeHome(async (h) => {
      await seed(h)
      await fakeGrok(h, 'ok', 40)
      const rt = await createRuntime({ env: h.env, builtins })
      const main = await rt.resolve('grok:main')
      await rt.quota(main)
      await fakeGrok(h, 'notfound')
      await rt.refreshQuota([main])
      const q = await rt.quota(main)
      assert.equal(q.status, 'ok')
      if (q.status !== 'ok') return
      assert.equal(q.windows[0]!.usedPercent, 40)
      assert.match(q.fetchError ?? '', /update Grok/)
    })
  })

  it('marks the login expired when Grok asks for a sign-in, so list, quota and next all see it', async () => {
    await withFakeHome(async (h) => {
      await seed(h, 'work')
      await fakeGrok(h, 'ok', 20)
      const rt = await createRuntime({ env: h.env, builtins })
      const work = await rt.resolve('grok:work')
      await rt.quota(work)
      // WHY: a billing line newer than the kept answer, then the sign-in expires: the local-reading path (ADR-0071).
      await h.write(
        '.grok-work/logs/unified.jsonl',
        `${logLine(new Date().toISOString(), GROK_BILLING_MSG, { config: billing(30).config })}\n`,
      )
      // ADR-0071: an API-key login asks for grok.com instead, which is not an expired subscription login.
      const main = await rt.resolve('grok:main')
      await fakeGrok(h, 'apikey')
      await rt.refreshQuota([main])
      assert.equal((await rt.status(main)).loginProblem, undefined)
      await fakeGrok(h, 'auth')
      await rt.refreshQuota([work])
      const q = await rt.quota(work)
      assert.equal(q.status === 'ok' && q.windows[0]?.usedPercent, 30)
      assert.match((q.status === 'ok' && q.fetchError) || '', /sign-in for this account has expired/)
      assert.equal((await rt.status(work)).loginProblem?.kind, 'expired')
      const plan = await rt.handoff('grok')
      assert.equal(plan.accounts.find((e) => e.ref === 'grok:work')?.skip?.reason, 'login-expired')
      assert.notEqual(plan.pick, 'grok:work')
    })
  })
})

describe('Grok quota from its log (spec §3.26)', () => {
  it('reads the billing answer into windows: only billing lines of the log, newest first, and monthly or weekly answers', async () => {
    await withFakeHome(async (h) => {
      await seed(h)
      const lines = [
        logLine(iso(-3), GROK_BILLING_MSG, { config: billing(20).config, subscriptionTier: 'SuperGrok' }),
        logLine(iso(-2), 'auth init user_info check', { userId: SECRETS[0], token: `…${SECRETS[1]}` }),
        logLine(iso(-1), GROK_BILLING_MSG, { config: billing(35).config, subscriptionTier: 'SuperGrok' }),
        logLine(iso(-0.5), 'something else', { note: GROK_BILLING_MSG, config: billing(99).config }),
        '{not json',
      ]
      await h.write('.grok/logs/unified.jsonl', `${lines.join('\n')}\n`)
      const q = await readGrokLogQuota(h.path('.grok'))
      assert.equal(q.status, 'ok')
      if (q.status !== 'ok') return
      assert.equal(q.windows[0]!.usedPercent, 35)
      assert.equal(q.plan, 'SuperGrok')
      assert.equal(q.source, 'logs/unified.jsonl')
      assertNoSecrets(JSON.stringify(q))
      const filler = logLine(iso(-0.2), 'noise', { pad: 'x'.repeat(2000) })
      await h.write(
        '.grok-far/logs/unified.jsonl',
        `${lines[2]}\n${Array.from({ length: 200 }, () => filler).join('\n')}\n`,
      )
      const far = await lastGrokBilling(h.path('.grok-far/logs/unified.jsonl'), 8 * 1024 * 1024)
      assert.equal(far?.windows[0]?.usedPercent, 35)
      assert.equal(await lastGrokBilling(h.path('.grok-far/logs/unified.jsonl'), 64 * 1024), null)
    })
    const monthly = grokQuota(
      {
        config: {
          used: { val: '25' },
          monthlyLimit: { val: 100 },
          currentPeriod: {
            type: 'USAGE_PERIOD_TYPE_MONTHLY',
            start: '2026-10-01T00:00:00Z',
            end: '2026-10-31T00:00:00Z',
          },
        },
      },
      'now',
      'x',
    )
    assert.deepEqual(monthly?.windows, [
      { label: '30d', windowMinutes: 43200, usedPercent: 25, resetsAt: '2026-10-31T00:00:00.000Z' },
    ])
    const weekly = grokQuota(
      { config: { currentPeriod: { type: 'USAGE_PERIOD_TYPE_WEEKLY', end: END } } },
      'now',
      'x',
    )
    assert.equal(weekly?.windows[0]?.usedPercent, 0)
    assert.equal(weekly?.windows[0]?.label, '7d')
    assert.equal(grokQuota({ config: {} }, 'now', 'x'), null)
    // Grok Build 2.0's `grok usage --json` (ADR-0124).
    const usage = { status: 'ok', plan: 'Ultra', period: 'monthly', usedPercent: 9.07, resetsAt: END }
    assert.deepEqual(grokUsageQuota(usage, 'now', 'grok usage'), {
      status: 'ok',
      windows: [
        { label: '30d', windowMinutes: 43200, usedPercent: 9.07, resetsAt: new Date(END).toISOString() },
      ],
      observedAt: 'now',
      source: 'grok usage',
      plan: 'Ultra',
    })
    assert.equal(grokUsageQuota({ ...usage, period: 'weekly' }, 'now', 'x')?.windows[0]?.label, '7d')
    for (const bad of [
      { ...usage, status: 'error' },
      { ...usage, period: 'daily' },
      { ...usage, usedPercent: 'x' },
    ])
      assert.equal(grokUsageQuota(bad, 'now', 'x'), null, JSON.stringify(bad))
  })
})

describe('Grok handoff hook pressure (spec §3.26)', () => {
  it('finds the account from GROK_HOME and takes the newer of the kept answer and the log', async () => {
    await withFakeHome(async (h) => {
      assert.deepEqual(grokAccountFromEnv(h.env), { name: 'main', dir: h.path('.grok') })
      assert.deepEqual(grokAccountFromEnv({ ...h.env, GROK_HOME: h.path('.grok-work') }), {
        name: 'work',
        dir: h.path('.grok-work'),
      })
      assert.equal(grokAccountFromEnv({ ...h.env, GROK_HOME: '/tmp/other' }), null)
      const env = { ...h.env, GROK_HOME: h.path('.grok-work') }
      const now = new Date()
      assert.equal(top(await grokHookReader.windows!({}, env, now)), null)
      const stateDir = h.path('.local/state/sideby')
      await writeQuotaStore(quotaStoreFile(stateDir, 'grok', 'work'), {
        version: 1,
        attemptedAt: iso(-0.1),
        quota: grokQuota(billing(70), iso(-0.1), 'grok agent')!,
      })
      assert.equal(top(await grokHookReader.windows!({}, env, now)), 70)
      await h.write(
        '.grok-work/logs/unified.jsonl',
        `${logLine(iso(-0.01), GROK_BILLING_MSG, billing(96))}\n`,
      )
      assert.equal(top(await grokHookReader.windows!({}, env, now)), 96)
    })
  })
})
