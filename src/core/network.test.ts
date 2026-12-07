// Network Guard at Launch and in sessions sideby starts (spec §3.35, ADR-0053). Requests go through the Runtime's
// internal fake fetcher; Host directories are snapshotted to show nothing is written into them.
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { Value } from 'typebox/value'
import { diffSnapshots, type FakeHome, snapshot, withFakeHome } from '../../testing/index.ts'
import { inCase } from '../case-test-helpers.ts'
import { parseArgs } from '../cli/args.ts'
import { cmdNetwork, takeIgnoreNetwork } from '../cli/commands.ts'
import { OUTPUT_SCHEMAS } from '../cli/json-schemas.ts'
import { claudePlugin } from '../families/claude/index.ts'
import { codexPlugin } from '../families/codex/index.ts'
import { createRuntime, type Runtime } from '../runtime.ts'
import { editConfigPath, settableKeys } from './config.ts'
import {
  DECIDED_BY_ENV,
  decidedByMark,
  guardConfigPath,
  migratedMarkPath,
  NETWORK_ENV,
  RETRY_BUDGET_MS,
  redactedProxy,
  writeGuardConfig,
} from './egress.ts'
import { UserError } from './errors.ts'
import {
  networkTarget,
  normalizeAllow,
  setNetwork,
  TRACE,
  withClaudeNetworkHooks,
  withoutArgs,
} from './network.ts'

const builtins = [claudePlugin, codexPlugin].map((plugin) => ({
  plugin,
  version: '0.1.0',
  description: '',
  defaultEnabled: true,
}))

const trace = (loc: string) => async () => `ip=203.0.113.7\nloc=${loc}\n`

async function setup(h: FakeHome, network: object | undefined, loc = 'US') {
  await h.write('.claude/settings.json', '{}')
  await h.write('.claude-001/settings.json', '{}')
  await h.write('.claude-api/proxy.env', 'ANTHROPIC_BASE_URL=https://example.invalid\n', 0o600)
  await h.write('.codex/auth.json', '{}', 0o600)
  await h.write('.codex/config.toml', '')
  await h.write('.config/sideby/config.json', JSON.stringify(network ? { network } : {}))
  const asked: string[] = []
  const rt = await createRuntime({
    env: { ...h.env, LANG: 'en_US.UTF-8' },
    builtins,
    network: {
      fetcher: async (url) => {
        asked.push(url)
        return trace(loc)()
      },
      print: 'p',
      probe: async () => ({ reachable: false, error: 'ECONNREFUSED' }),
      system: { platform: 'win32' },
    },
  })
  return { rt, asked }
}

describe('networkTarget', () => {
  it("checks the vendor's own domain, nothing for a third-party endpoint, and never an API Account", () => {
    assert.deepEqual(networkTarget({ family: 'claude', kind: 'subscription' }, {}), { url: TRACE.anthropic })
    assert.deepEqual(
      networkTarget(
        { family: 'claude', kind: 'subscription' },
        { ANTHROPIC_BASE_URL: 'https://api.deepseek.com/anthropic' },
      ),
      { skip: 'third-party' },
    )
    // API Accounts are never checked (ADR-0079), on the official endpoint too.
    for (const ANTHROPIC_BASE_URL of ['https://api.anthropic.com', 'https://api.deepseek.com/anthropic'])
      assert.deepEqual(networkTarget({ family: 'claude', kind: 'api' }, { ANTHROPIC_BASE_URL }), {
        skip: 'api',
      })
    assert.deepEqual(networkTarget({ family: 'claude', kind: 'api' }, {}), { skip: 'api' })
    assert.deepEqual(networkTarget({ family: 'codex', kind: 'subscription' }, {}), { url: TRACE.chatgpt })
    assert.deepEqual(networkTarget({ family: 'codex', kind: 'api' }, {}), { skip: 'api' })
    assert.deepEqual(networkTarget({ family: 'grok', kind: 'subscription' }, {}), { skip: 'not-covered' })
  })
})

describe('Launch', () => {
  it('redacts proxy credentials and reports direct explicitly', () => {
    assert.equal(
      redactedProxy('http://user:password@127.0.0.1:10809/path?token=secret#fragment'),
      'http://127.0.0.1:10809',
    )
    assert.equal(redactedProxy('socks5://user:password@127.0.0.1:10808/private'), 'socks5://127.0.0.1:10808')
    assert.equal(redactedProxy(null), 'direct')
    assert.equal(redactedProxy('http://user:password@not a host'), 'invalid')
  })

  it('asks nothing while off, for an API Account on any endpoint, or in CI', async () => {
    await inCase('asks nothing while off', async () => {
      await withFakeHome(async (h) => {
        const { rt, asked } = await setup(h, undefined)
        const p = await rt.prepareLaunch('claude:001', [], 'run')
        assert.deepEqual(asked, [])
        assert.equal(p.networkArgs, undefined)
      })
    })
    await inCase('does not check an API Account, on any endpoint, nor in CI', async () => {
      await withFakeHome(async (h) => {
        const { rt, asked } = await setup(h, { guard: true, allow: ['US'] }, 'HK')
        await rt.prepareLaunch('claude:api', [], 'run')
        // On the official endpoint too (ADR-0079): no request, no session hooks, no variables for them.
        await h.write('.claude-official/proxy.env', 'ANTHROPIC_BASE_URL=https://api.anthropic.com\n', 0o600)
        const official = await rt.prepareLaunch('claude:official', [], 'run')
        assert.deepEqual(asked, [])
        assert.equal(official.networkArgs, undefined)
        assert.ok(!official.args.includes('--settings'))
        const ci = await createRuntime({
          env: { ...h.env, CI: '1' },
          builtins,
          network: { fetcher: async () => assert.fail('no request in CI') },
        })
        await ci.prepareLaunch('claude:001', [], 'run')
      })
    })
  })

  it("adds the session hooks through a settings file of its own (Claude) or -c (Codex), never next to the user's own --settings", async () => {
    await inCase(
      'adds the session hooks for Claude through a settings file of its own, writing nothing into a Host directory',
      async () => {
        await withFakeHome(async (h) => {
          const { rt, asked } = await setup(h, { guard: true, allow: ['US'] })
          const before = await snapshot(h.path('.claude-001'))
          const p = await rt.prepareLaunch('claude:001', ['--', 'hi'], 'run')
          assert.deepEqual(asked, [TRACE.anthropic])
          assert.equal(p.env[NETWORK_ENV.allow], 'US')
          assert.equal(p.env[NETWORK_ENV.url], TRACE.anthropic)
          const at = p.args.indexOf('--settings')
          assert.ok(at >= 0 && at < p.args.indexOf('--'), 'before the user’s own --')
          const file = p.args[at + 1]!
          assert.ok(file.startsWith(rt.paths.stateDir))
          const hooks = JSON.parse(await readFile(file, 'utf8')).hooks
          assert.deepEqual(Object.keys(hooks).sort(), ['PreToolUse', 'UserPromptSubmit'])
          assert.match(hooks.UserPromptSubmit[0].hooks[0].command, /network-hook claude UserPromptSubmit$/)
          // Claude Code's own 30-second default for prompts is shorter than the check's retries, and lets the prompt through.
          assert.equal(hooks.UserPromptSubmit[0].hooks[0].timeout, 60)
          assert.ok(hooks.UserPromptSubmit[0].hooks[0].timeout * 1000 >= 2 * RETRY_BUDGET_MS)
          assert.equal(hooks.PreToolUse[0].hooks[0].timeout, 60)
          // A prompt Claude Code made itself is held while it is blocked, by a background hook that can wake the session.
          const held = hooks.UserPromptSubmit[0].hooks[1]
          assert.match(held.command, /network-hook claude Held$/)
          assert.equal(held.asyncRewake, true)
          assert.equal(held.timeout, 18000)
          assert.equal(hooks.PreToolUse[0].hooks.length, 1)
          assert.deepEqual(diffSnapshots(before, await snapshot(h.path('.claude-001'))), [])
        })
      },
    )
    await inCase('adds Codex hooks with -c, and the trust note once', async () => {
      await withFakeHome(async (h) => {
        const { rt, asked } = await setup(h, { guard: true, allow: ['US'] })
        const p = await rt.prepareLaunch('codex:main', [], 'run')
        assert.deepEqual(asked, [TRACE.chatgpt])
        assert.ok(p.args.some((a) => a.startsWith('hooks.UserPromptSubmit=')))
        assert.ok(p.args.some((a) => a.startsWith('hooks.PreToolUse=')))
        // Codex has no background hook that can wake a session: nothing is held there.
        assert.ok(!p.args.some((a) => a.includes('Held') || a.includes('asyncRewake')))
        assert.match(p.notice ?? '', /\/hooks/)
        const again = await rt.prepareLaunch('codex:main', [], 'run')
        assert.doesNotMatch(again.notice ?? '', /\/hooks/)
      })
    })
    await inCase("checks before starting but adds no hooks next to the user's own --settings", async () => {
      await withFakeHome(async (h) => {
        const { rt, asked } = await setup(h, { guard: true, allow: ['US'] })
        const p = await rt.prepareLaunch('claude:001', ['--settings', 'mine.json'], 'run')
        assert.equal(asked.length, 1)
        assert.equal(p.networkArgs, undefined)
        assert.equal(p.args.filter((a) => a === '--settings').length, 1)
        assert.match(p.notice ?? '', /--settings/)
      })
    })
  })

  it('refuses a Launch from another country, from an address outside allowIp or when it cannot tell, says what to do without naming an address, and --ignore-network skips it', async () => {
    await inCase(
      'refuses a Launch from another country, says what to do, and --ignore-network skips it',
      async () => {
        await withFakeHome(async (h) => {
          const { rt } = await setup(h, { guard: true, allow: ['US', 'JP'] }, 'HK')
          await assert.rejects(rt.prepareLaunch('claude:001', [], 'run'), (err: unknown) => {
            assert.ok(err instanceof UserError)
            assert.equal(err.code, 'network-blocked')
            assert.match(err.message, /exits in HK/)
            assert.match(err.message, /direct/)
            assert.match(err.message, /--ignore-network/)
            return true
          })
          const p = await rt.prepareLaunch('claude:001', [], 'run', { ignoreNetwork: true })
          assert.equal(p.networkArgs, undefined)
        })
      },
    )
    await inCase('refuses when it cannot tell', async () => {
      await withFakeHome(async (h) => {
        await h.write('.claude/settings.json', '{}')
        await h.write(
          '.config/sideby/config.json',
          JSON.stringify({ network: { guard: true, allow: ['US'] } }),
        )
        const rt = await createRuntime({
          env: h.env,
          builtins,
          network: {
            fetcher: async () => {
              throw new Error('timeout')
            },
            print: 'p',
          },
        })
        await assert.rejects(rt.prepareLaunch('claude:main', [], 'run'), (err: unknown) => {
          assert.equal((err as UserError).code, 'network-unknown')
          return true
        })
      })
    })
    await inCase(
      'refuses a Launch from an address outside allowIp without naming one, and keeps addresses out of the session',
      async () => {
        await withFakeHome(async (h) => {
          const { rt } = await setup(h, undefined)
          const file = guardConfigPath(h.env)
          await writeGuardConfig(file, { guard: true, allow: ['US'], allowIp: ['198.51.100.9'] })
          await assert.rejects(rt.prepareLaunch('claude:001', [], 'run'), (err: unknown) => {
            assert.equal((err as UserError).code, 'network-blocked')
            assert.match((err as UserError).message, /not in the allowed list/)
            assert.match((err as UserError).message, /sideby network ip lock/)
            assert.doesNotMatch((err as UserError).message, /203\.0\.113\.7|198\.51\.100\.9/)
            return true
          })
          const s = await rt.networkStatus()
          assert.deepEqual(s.allowIp, ['198.51.100.9'])
          const anthropic = s.targets.find((t) => t.url === TRACE.anthropic)
          assert.equal(anthropic?.status, 'blocked')
          assert.equal(anthropic?.blockedByIp, true)
          assert.ok(Value.Check(OUTPUT_SCHEMAS.network!, { schemaVersion: 1, ...s }))
          await writeGuardConfig(file, { guard: true, allow: ['US'], allowIp: ['203.0.113.7'] })
          const p = await rt.prepareLaunch('claude:001', [], 'run')
          assert.ok(!Object.values(p.env).some((v) => v?.includes('203.0.113.7')))
        })
      },
    )
  })

  it('shows the redacted selected proxy on connection refusal and never persists it', async () => {
    await withFakeHome(async (h) => {
      await h.write('.claude/settings.json', '{}')
      await h.write('.config/sideby/config.json', JSON.stringify({ network: { guard: true, allow: ['US'] } }))
      const rt = await createRuntime({
        env: {
          ...h.env,
          LANG: 'en_US.UTF-8',
          HTTPS_PROXY: 'http://user:password@127.0.0.1:10809/private?token=secret',
        },
        builtins,
        network: {
          fetcher: async () => {
            const e = new Error('connect ECONNREFUSED') as NodeJS.ErrnoException
            e.code = 'ECONNREFUSED'
            throw e
          },
          print: 'p',
        },
      })
      await assert.rejects(rt.prepareLaunch('claude:main', [], 'run'), (err: unknown) => {
        const message = (err as UserError).message
        assert.match(message, /http:\/\/127\.0\.0\.1:10809/)
        assert.match(message, /connection was refused/)
        assert.doesNotMatch(message, /user|password|private|token|secret/)
        return true
      })
      const dir = h.path('.cache', 'network-guard')
      for (const file of await readdir(dir)) {
        const text = await readFile(`${dir}/${file}`, 'utf8')
        assert.doesNotMatch(text, /user|password|private|token|secret|10809/)
      }
    })
  })
})

describe('the decided-by mark (ADR-0099)', () => {
  it('is in every Launch environment, checked or not: an API Account, --ignore-network, the Host run unchanged', async () => {
    await withFakeHome(async (h) => {
      const { rt, asked } = await setup(h, { guard: true, allow: ['US'] }, 'HK')
      const launches = [
        await rt.prepareLaunch('claude:api', [], 'run'),
        await rt.prepareLaunch('claude:001', [], 'run', { ignoreNetwork: true }),
        (await rt.resumeLaunch('claude', [], { ignoreNetwork: true })).launch,
      ]
      // The Host's parent is this process: another guard ties the mark to it (network-portal decidedBySideby).
      for (const p of launches) assert.equal(p.env[DECIDED_BY_ENV], `sideby:${process.pid}`)
      assert.deepEqual(asked, [])
    })
  })
})

describe('the Host run unchanged (`sideby resume`)', () => {
  it('is checked as the Main Account, and left as it is while off', async () => {
    await withFakeHome(async (h) => {
      const { rt } = await setup(h, { guard: true, allow: ['US'] }, 'HK')
      await assert.rejects(rt.resumeLaunch('claude', []), /exits in HK/)
      const skipped = await rt.resumeLaunch('claude', [], { ignoreNetwork: true })
      assert.deepEqual(skipped.launch.env, { ...rt.env, [DECIDED_BY_ENV]: decidedByMark(process.pid) })
    })
  })
})

describe('Auto Handoff and Claude settings', () => {
  it("merges Network Guard's hooks into Auto Handoff's settings file", async () => {
    await withFakeHome(async (h) => {
      const file = await h.write(
        'state/handoff.json',
        JSON.stringify({
          hooks: {
            PostToolUse: [{ hooks: [{ type: 'command', command: 'x' }] }],
            Stop: [{ hooks: [{ type: 'command', command: 'w', asyncRewake: true, timeout: 18000 }] }],
          },
        }),
      )
      const args = await withClaudeNetworkHooks(['--settings', file], h.path('state'))
      const merged = JSON.parse(await readFile(args[1]!, 'utf8')).hooks
      assert.deepEqual(Object.keys(merged).sort(), ['PostToolUse', 'PreToolUse', 'Stop', 'UserPromptSubmit'])
      // Auto Handoff's background Stop hook keeps its options (ADR-0056).
      assert.deepEqual(merged.Stop, [
        { hooks: [{ type: 'command', command: 'w', asyncRewake: true, timeout: 18000 }] },
      ])
      assert.notEqual(args[1], file)
    })
  })
  it('withoutArgs drops one run of arguments', () => {
    assert.deepEqual(withoutArgs(['a', '--settings', 'f', 'b'], ['--settings', 'f']), ['a', 'b'])
    assert.deepEqual(withoutArgs(['a'], []), ['a'])
  })
})

describe('settings', () => {
  it('normalizes country codes and refuses others', () => {
    assert.deepEqual(normalizeAllow(['us', 'JP', 'us']), ['US', 'JP'])
    assert.throws(() => normalizeAllow(['USA']), /not a country code/)
  })

  it('shows first, writes the shared settings file with apply, and refuses on with no country', async () => {
    await withFakeHome(async (h) => {
      const config = await h.write('.config/sideby/config.json', '{}')
      const file = guardConfigPath(h.env)
      await assert.rejects(setNetwork(h.env, { guard: true }, { apply: true }), /Choose the countries first/)
      const preview = await setNetwork(h.env, { allow: ['us', 'jp'] }, { apply: false })
      assert.equal(preview.changed, true)
      assert.equal(preview.applied, false)
      assert.equal(preview.file, file)
      await assert.rejects(readFile(file, 'utf8'), { code: 'ENOENT' })
      await setNetwork(h.env, { allow: ['us', 'jp'] }, { apply: true })
      const on = await setNetwork(h.env, { guard: true }, { apply: true })
      assert.deepEqual(on.after, { guard: true, allow: ['US', 'JP'], allowIp: [] })
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
        version: 1,
        guard: true,
        allow: ['US', 'JP'],
      })
      assert.ok(Value.Check(OUTPUT_SCHEMAS['network-set']!, { schemaVersion: 1, ...on }))
      await assert.rejects(setNetwork(h.env, { allow: [] }, { apply: true }), /turn it off first/)
      const off = await setNetwork(h.env, { guard: false }, { apply: true })
      assert.deepEqual(off.after, { guard: false, allow: ['US', 'JP'], allowIp: [] })
      // ADR-0099: sideby's own config is no longer written.
      assert.equal(await readFile(config, 'utf8'), '{}')
    })
  })

  it('reads again after someone changed the file meanwhile, and never reports a value it did not write', async () => {
    await withFakeHome(async (h) => {
      const file = guardConfigPath(h.env)
      await setNetwork(h.env, { allow: ['US'] }, { apply: true })
      let calls = 0
      const otherWriterFirst: typeof writeGuardConfig = async (f, c, o) => {
        if (calls++ === 0) await writeGuardConfig(f, { guard: false, allow: ['SG'] })
        return writeGuardConfig(f, c, o)
      }
      const r = await setNetwork(h.env, { guard: true }, { apply: true, write: otherWriterFirst })
      assert.equal(calls, 2)
      assert.deepEqual(r.after, { guard: true, allow: ['SG'], allowIp: [] })
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { version: 1, guard: true, allow: ['SG'] })
      const alwaysChanged: typeof writeGuardConfig = async () => 'conflict'
      await assert.rejects(setNetwork(h.env, { guard: false }, { apply: true, write: alwaysChanged }), {
        code: 'network-conflict',
      })
      assert.equal(JSON.parse(await readFile(file, 'utf8')).guard, true)
    })
  })

  it('moves config `network` only when it writes, and refuses `config set network.*`', async () => {
    await withFakeHome(async (h) => {
      const config = await h.write(
        '.config/sideby/config.json',
        JSON.stringify({ network: { guard: true, allow: ['US'] } }),
      )
      const preview = await setNetwork(h.env, { allow: ['JP'] }, { apply: false })
      assert.deepEqual(preview.before, { guard: true, allow: ['US'], allowIp: [] })
      await assert.rejects(readFile(guardConfigPath(h.env), 'utf8'), { code: 'ENOENT' })
      await assert.rejects(readFile(migratedMarkPath(h.env), 'utf8'), { code: 'ENOENT' })
      await assert.rejects(editConfigPath(config, 'network.guard', false), { code: 'network-moved' })
      assert.ok(!settableKeys({}).some((k) => k.key.startsWith('network')))
      await editConfigPath(config, 'network', undefined)
      assert.deepEqual(JSON.parse(await readFile(config, 'utf8')), {})
    })
  })

  it('the status reads the cache, and check asks each address once', async () => {
    await withFakeHome(async (h) => {
      const { rt, asked } = await setup(h, { guard: true, allow: ['US'] })
      const cold = await rt.networkStatus()
      assert.deepEqual(asked, [])
      assert.ok(cold.targets.every((t) => t.status === 'not-checked'))
      assert.deepEqual(
        cold.accounts.find((a) => a.ref === 'claude:api'),
        { ref: 'claude:api', skip: 'api' },
      )
      const s = await rt.networkStatus({ check: true })
      assert.deepEqual(asked.sort(), [TRACE.anthropic, TRACE.chatgpt].sort())
      assert.ok(s.targets.every((t) => t.status === 'ok' && t.loc === 'US'))
      assert.ok(Value.Check(OUTPUT_SCHEMAS.network!, { schemaVersion: 1, ...s }))
    })
  })

  it('diagnoses cached Guard state and TCP listeners without an online trace', async () => {
    await withFakeHome(async (h) => {
      const { rt, asked } = await setup(h, { guard: true, allow: ['US'] })
      await rt.networkStatus({ check: true })
      asked.length = 0
      const d = await rt.networkDiagnose()
      assert.deepEqual(asked, [])
      assert.equal(d.targets.length, 2)
      assert.deepEqual(
        d.targets.map((t) => t.url),
        [TRACE.anthropic, TRACE.chatgpt],
      )
      assert.ok(
        d.targets.every((t) => t.proxy === 'direct' && t.listener === null && t.guardSupport === 'direct'),
      )
      assert.ok(d.targets.every((t) => t.guard.status === 'ok' && t.guard.checkedAt))
      assert.ok(Value.Check(OUTPUT_SCHEMAS['network-diagnose']!, { schemaVersion: 1, ...d }))
      const diagnosisWith = (proxy: object) => ({
        schemaVersion: 1,
        ...d,
        system: { ...d.system, proxy },
      })
      for (const proxy of [
        d.system.proxy,
        { ...d.system.proxy, status: 'available' as const, autoDiscoveryEnabled: false },
        { ...d.system.proxy, status: 'available' as const, autoDiscoveryEnabled: true },
      ])
        assert.ok(
          Value.Check(OUTPUT_SCHEMAS['network-diagnose']!, diagnosisWith(proxy)),
          JSON.stringify(proxy),
        )
      const { autoDiscoveryEnabled: _, ...withoutAutoDiscovery } = d.system.proxy
      assert.equal(
        Value.Check(OUTPUT_SCHEMAS['network-diagnose']!, diagnosisWith(withoutAutoDiscovery)),
        false,
      )

      const proxied = await createRuntime({
        env: { ...h.env, HTTPS_PROXY: 'socks5://user:password@127.0.0.1:10808/private' },
        builtins,
        network: {
          fetcher: async () => assert.fail('diagnose must not trace'),
          print: 'p',
          probe: async () => ({ reachable: false, error: 'ECONNREFUSED' }),
          system: { platform: 'win32' },
        },
      })
      const p = await proxied.networkDiagnose()
      assert.ok(p.targets.every((t) => t.proxy === 'socks5://127.0.0.1:10808'))
      assert.ok(p.targets.every((t) => t.guardSupport === 'unsupported'))
      assert.deepEqual(p.targets[0]!.listener, {
        host: '127.0.0.1',
        port: 10808,
        reachable: false,
        error: 'ECONNREFUSED',
      })
      assert.doesNotMatch(JSON.stringify(p), /user|password|private/)
    })
  })
})

/** `sideby network <argv>` in this process, against `rt`. */
async function network(rt: Runtime, argv: string[]) {
  const out: string[] = []
  const code = await cmdNetwork(
    parseArgs(argv, ['json', 'yes']),
    { out: (s) => out.push(s), err: () => {} },
    rt,
  )
  return { code, out: out.join('\n') }
}

describe('the exit IP limit (ADR-0099 amendment)', () => {
  it('`ip lock` adds every address the vendors see, previews first, and changes nothing when none answers', async () => {
    await withFakeHome(async (h) => {
      await h.write('.claude/settings.json', '{}')
      await h.write('.codex/auth.json', '{}', 0o600)
      await h.write('.codex/config.toml', '')
      const answers: Record<string, string> = {
        [TRACE.anthropic]: 'ip=203.0.113.7\nloc=US\n',
        [TRACE.chatgpt]: 'ip=2001:DB8::7\nloc=US\n',
      }
      let down = false
      const fetcher = async (url: string) => {
        if (down) throw new Error('timeout')
        return answers[url]!
      }
      const rt = await createRuntime({
        env: { ...h.env, LANG: 'en_US.UTF-8' },
        builtins,
        network: { fetcher, print: 'p' },
      })
      const file = guardConfigPath(h.env)
      const preview = await network(rt, ['ip', 'lock', '--json'])
      assert.equal(preview.code, 10)
      const shown = JSON.parse(preview.out)
      assert.deepEqual(shown.after.allowIp, ['203.0.113.7', '2001:db8::7'])
      assert.deepEqual(
        shown.exits.map((x: { ip?: string }) => x.ip),
        ['203.0.113.7', '2001:db8::7'],
      )
      assert.ok(Value.Check(OUTPUT_SCHEMAS['network-set']!, shown))
      await assert.rejects(readFile(file, 'utf8'), { code: 'ENOENT' })
      const done = await network(rt, ['ip', 'lock', '--yes'])
      assert.equal(done.code, 0)
      assert.match(done.out, /added 203\.0\.113\.7, 2001:db8::7/)
      const written = await readFile(file, 'utf8')
      assert.deepEqual(JSON.parse(written), {
        version: 1,
        guard: false,
        allow: [],
        allowIp: ['203.0.113.7', '2001:db8::7'],
      })
      down = true
      await assert.rejects(network(rt, ['ip', 'lock', '--yes']), { code: 'network-unknown' })
      assert.equal(await readFile(file, 'utf8'), written)
    })
  })

  it('`ip add|remove|clear` change only the address list, also while off, and a retry keeps another writer’s address', async () => {
    await withFakeHome(async (h) => {
      const { rt } = await setup(h, undefined)
      const file = guardConfigPath(h.env)
      await setNetwork(h.env, { allow: ['US'] }, { apply: true })
      assert.equal((await network(rt, ['ip', 'add', '198.51.100.9', '2001:DB8::7'])).code, 10)
      assert.equal((await network(rt, ['ip', 'add', '198.51.100.9', '2001:DB8::7', '--yes'])).code, 0)
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).allowIp, ['198.51.100.9', '2001:db8::7'])
      await assert.rejects(network(rt, ['ip', 'add', '198.51.100.300', '--yes']), { code: 'network-bad-ip' })
      let calls = 0
      const otherWriterFirst: typeof writeGuardConfig = async (f, c, o) => {
        if (calls++ === 0)
          await writeGuardConfig(f, {
            guard: false,
            allow: ['US'],
            allowIp: ['198.51.100.9', '203.0.113.50'],
          })
        return writeGuardConfig(f, c, o)
      }
      const r = await setNetwork(
        h.env,
        { allowIp: { add: ['203.0.113.60'] } },
        { apply: true, write: otherWriterFirst },
      )
      assert.equal(calls, 2)
      assert.deepEqual(r.after.allowIp, ['198.51.100.9', '203.0.113.50', '203.0.113.60'])
      const listed = JSON.parse((await network(rt, ['ip', '--json'])).out)
      assert.deepEqual(listed.allowIp, r.after.allowIp)
      assert.ok(Value.Check(OUTPUT_SCHEMAS['network-ip']!, listed))
      assert.equal((await network(rt, ['ip', 'remove', '203.0.113.50', '--yes'])).code, 0)
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).allowIp, ['198.51.100.9', '203.0.113.60'])
      assert.equal((await network(rt, ['ip', 'clear'])).code, 10)
      assert.equal((await network(rt, ['ip', 'clear', '--yes'])).code, 0)
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { version: 1, guard: false, allow: ['US'] })
    })
  })
})

describe('exit IP list repairs and limits (ADR-0099 amendment)', () => {
  it('refuses a value that is not an address and more than 20 addresses, and a removal always goes through', async () => {
    await inCase(
      'refuses to turn the check on over a value that is not an address, and `ip remove` takes it out',
      async () => {
        await withFakeHome(async (h) => {
          const { rt } = await setup(h, undefined)
          const file = guardConfigPath(h.env)
          const config = JSON.stringify({
            version: 1,
            guard: false,
            allow: ['US'],
            allowIp: ['198.51.100.9', 'oops'],
          })
          await h.write(file.slice(h.home.length + 1), config)
          await assert.rejects(setNetwork(h.env, { guard: true }, { apply: true }), (err: unknown) => {
            assert.equal((err as UserError).code, 'network-bad-ip')
            assert.match((err as UserError).message, /"oops"/)
            assert.match((err as UserError).message, /sideby network ip remove/)
            return true
          })
          assert.equal(await readFile(file, 'utf8'), config)
          assert.equal((await network(rt, ['ip', 'remove', 'oops', '--yes'])).code, 0)
          assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).allowIp, ['198.51.100.9'])
          assert.equal((await setNetwork(h.env, { guard: true }, { apply: true })).applied, true)
          const on = JSON.parse(await readFile(file, 'utf8'))
          await h.write(
            file.slice(h.home.length + 1),
            JSON.stringify({ ...on, allowIp: ['198.51.100.9', 'again'] }),
          )
          assert.equal((await network(rt, ['ip', 'remove', 'again', '--yes'])).code, 0)
          assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { ...on, allowIp: ['198.51.100.9'] })
        })
      },
    )
    await inCase('allows at most 20 addresses: over the limit only a removal goes through', async () => {
      await withFakeHome(async (h) => {
        const { rt } = await setup(h, undefined)
        const file = guardConfigPath(h.env)
        const ips = Array.from({ length: 22 }, (_, i) => `198.51.100.${i + 1}`)
        await writeGuardConfig(file, { guard: false, allow: ['US'], allowIp: ips.slice(0, 20) })
        await assert.rejects(network(rt, ['ip', 'add', '203.0.113.7', '--yes']), { code: 'network-ip-limit' })
        await writeGuardConfig(file, { guard: false, allow: ['US'], allowIp: ips })
        assert.equal((await network(rt, ['ip', 'remove', '198.51.100.1', '--yes'])).code, 0)
        assert.equal(JSON.parse(await readFile(file, 'utf8')).allowIp.length, 21)
        await assert.rejects(network(rt, ['ip', 'add', '203.0.113.7', '--yes']), { code: 'network-ip-limit' })
      })
    })
  })
})

describe('--ignore-network on the command line', () => {
  it('is taken out before `--` only', () => {
    assert.deepEqual(takeIgnoreNetwork(['--ignore-network', '--model', 'x']), {
      args: ['--model', 'x'],
      ignoreNetwork: true,
    })
    assert.deepEqual(takeIgnoreNetwork(['--', '--ignore-network']), {
      args: ['--', '--ignore-network'],
      ignoreNetwork: false,
    })
  })
})
