// `sideby network-hook` (spec §3.35): blocks with exit 2 and a reason, lets the Host go on with exit 0, and imports
// only leaf modules. Requests go through a fake fetcher.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { mkdir, readdir, readFile, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { diffSnapshots, snapshot, withFakeHome } from '../../testing/index.ts'
import { inCase } from '../case-test-helpers.ts'
import { NETWORK_ENV, RETRY_BUDGET_MS, TIMEOUT_MS } from '../core/egress.ts'
import { progressWakeUp } from '../core/prompt-origin.ts'
import { runNetworkHook } from './hook.ts'

const trace = (loc: string) => async () => `ip=203.0.113.7\nloc=${loc}\n`
const sink = () => {
  const lines: string[] = []
  return { lines, write: (s: string) => lines.push(s) }
}

/** A clock that moves only when the fake fetcher or the fake sleep says so: nothing really waits. */
const fakeTime = (start = Date.parse('2026-10-29T00:00:00Z')) => {
  let t = start
  const waits: number[] = []
  return {
    waits,
    elapsed: () => t - start,
    now: () => new Date(t),
    sleep: async (ms: number) => {
      waits.push(ms)
      t += ms
    },
    /** A request that runs out of time, as `fetchTrace` would after `TIMEOUT_MS` (or a little later). */
    timeout: (late = 0) => {
      t += TIMEOUT_MS + late
      throw new Error('timeout')
    },
  }
}

/** The shared settings file a session's hook reads (ADR-0099). */
const guardFile = (env: { XDG_CONFIG_HOME: string }) =>
  join(env.XDG_CONFIG_HOME, 'network-guard', 'config.json')
const writeGuard = (env: { XDG_CONFIG_HOME: string }, guard: object, pad = '') =>
  writeFile(guardFile(env), `${JSON.stringify({ version: 1, ...guard })}${pad}`)

/** A session started with Network Guard on, and settings that still say so (tests change them to see the hook follow). */
const sessionEnv = (dir: string, allow = 'US,JP') => {
  // Settings, cache and sideby's state are read from here, never from the real HOME.
  const config = join(dir, 'config')
  mkdirSync(join(config, 'network-guard'), { recursive: true })
  writeFileSync(
    join(config, 'network-guard', 'config.json'),
    JSON.stringify({ version: 1, guard: true, allow: allow.split(',') }),
  )
  return {
    [NETWORK_ENV.url]: 'https://api.anthropic.com/cdn-cgi/trace',
    [NETWORK_ENV.allow]: allow,
    [NETWORK_ENV.dir]: dir,
    XDG_CONFIG_HOME: config,
    XDG_CACHE_HOME: join(dir, 'cache'),
    XDG_STATE_HOME: join(dir, 'state'),
    SIDEBY_LABEL: 'cc008',
    LANG: 'zh_CN.UTF-8',
  }
}

describe('network hook', () => {
  it('does nothing outside a session sideby started with Network Guard, nor for an event it does not guard', async () => {
    await inCase('does nothing outside a session sideby started with Network Guard', async () => {
      const err = sink()
      assert.equal(await runNetworkHook(['claude', 'UserPromptSubmit'], {}, err, { fetcher: trace('HK') }), 0)
      assert.deepEqual(err.lines, [])
    })
    await inCase('ignores events it does not guard', async () => {
      await withFakeHome(async (h) => {
        const env = sessionEnv(h.path('net'))
        assert.equal(
          await runNetworkHook(['claude', 'Stop'], env, sink(), { fetcher: trace('HK') }),
          0,
          'Stop',
        )
      })
    })
  })

  it('lets an allowed country through and blocks another at once with the reason, without asking again', async () => {
    await inCase('lets an allowed country through and blocks another with the reason', async () => {
      await withFakeHome(async (h) => {
        const ok = sink()
        const env = sessionEnv(h.path('net'))
        assert.equal(
          await runNetworkHook(['claude', 'UserPromptSubmit'], env, ok, { fetcher: trace('JP'), print: 'p' }),
          0,
        )
        assert.deepEqual(ok.lines, [])
        const bad = sink()
        const env2 = sessionEnv(h.path('net2'))
        assert.equal(
          await runNetworkHook(['codex', 'PreToolUse'], env2, bad, { fetcher: trace('HK'), print: 'p' }),
          2,
        )
        assert.match(bad.lines.join(''), /exits in HK/)
        assert.match(bad.lines.join(''), /direct/)
        assert.match(bad.lines.join(''), /older session may need restarting/)
        assert.match(bad.lines.join(''), /sideby run cc008 --ignore-network/)
      })
    })
    await inCase('blocks a country outside the list at once, without asking again', async () => {
      await withFakeHome(async (h) => {
        const err = sink()
        const time = fakeTime()
        let calls = 0
        const fetcher = async () => {
          calls++
          return trace('HK')()
        }
        const deps = { fetcher, print: 'p', now: time.now, sleep: time.sleep }
        assert.equal(
          await runNetworkHook(['claude', 'UserPromptSubmit'], sessionEnv(h.path('net')), err, deps),
          2,
        )
        assert.equal(calls, 1, 'outside the list: asked once')
        assert.deepEqual(time.waits, [], 'outside the list: no wait')
        assert.match(err.lines.join(''), /香港（HK）/)
      })
    })
  })

  it('gives a next step for each proxy failure, never showing what the proxy URL hides', async () => {
    await inCase('keeps connection-refused guidance and redacts the session proxy', async () => {
      await withFakeHome(async (h) => {
        const err = sink()
        const env = {
          ...sessionEnv(h.path('net'), 'US'),
          LANG: 'en_US.UTF-8',
          HTTPS_PROXY: 'http://user:password@127.0.0.1:10809/private?token=secret',
        }
        const fetcher = async () => {
          const e = new Error('connect ECONNREFUSED') as NodeJS.ErrnoException
          e.code = 'ECONNREFUSED'
          throw e
        }
        const clock = fakeTime()
        assert.equal(
          await runNetworkHook(['claude', 'UserPromptSubmit'], env, err, {
            fetcher,
            print: 'p',
            now: clock.now,
            sleep: clock.sleep,
          }),
          2,
        )
        const text = err.lines.join('')
        assert.match(text, /http:\/\/127\.0\.0\.1:10809/)
        assert.match(text, /connection was refused/)
        assert.match(text, /older session may need restarting/)
        assert.doesNotMatch(text, /user|password|private|token|secret/)
      })
    })
    await inCase('gives SOCKS and HTTPS proxies an HTTP CONNECT or direct next step', async () => {
      await withFakeHome(async (h) => {
        for (const [scheme, lang] of [
          ['socks5', 'en_US.UTF-8'],
          ['https', 'zh_CN.UTF-8'],
        ] as const) {
          const err = sink()
          const env = {
            ...sessionEnv(h.path(`net-${scheme}`), 'US'),
            LANG: lang,
            HTTPS_PROXY: `${scheme}://127.0.0.1:10808`,
          }
          const clock = fakeTime()
          const fetcher = async () => {
            throw new Error(`a ${scheme} proxy is not supported`)
          }
          assert.equal(
            await runNetworkHook(['claude', 'UserPromptSubmit'], env, err, {
              fetcher,
              print: 'p',
              now: clock.now,
              sleep: clock.sleep,
            }),
            2,
            scheme,
          )
          const text = err.lines.join('')
          assert.match(text, /HTTP CONNECT/, scheme)
          assert.match(
            text,
            lang.startsWith('zh') ? /HTTP 代理或直连/ : /HTTP proxy or a direct connection/,
            scheme,
          )
        }
      })
    })
  })

  it('follows config as it is now: off or CI lets everything through without asking, a newly allowed country passes', async () => {
    await inCase(
      'follows config as it is now: off lets everything through, a newly allowed country passes',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          await writeGuard(env, { allow: ['US'] })
          const off = sink()
          assert.equal(
            await runNetworkHook(['claude', 'UserPromptSubmit'], env, off, {
              fetcher: trace('HK'),
              print: 'p',
            }),
            0,
            'off',
          )
          assert.deepEqual(off.lines, [])
          await writeGuard(env, { guard: true, allow: ['US', 'SG'] })
          const sg = sink()
          assert.equal(
            await runNetworkHook(['claude', 'PreToolUse'], env, sg, { fetcher: trace('SG'), print: 'p' }),
            0,
            'newly allowed SG',
          )
          const hk = sink()
          assert.equal(
            await runNetworkHook(['claude', 'PreToolUse'], { ...env, XDG_CACHE_HOME: h.path('net-hk') }, hk, {
              fetcher: trace('HK'),
              print: 'p',
            }),
            2,
            'HK',
          )
          assert.match(hk.lines.join(''), /not an allowed country \(US, SG\)/)
        })
      },
    )
    await inCase('makes no request in CI, and follows a large config that says off', async () => {
      await withFakeHome(async (h) => {
        const env = sessionEnv(h.path('net'), 'US')
        let asked = 0
        const fetcher = async () => {
          asked++
          return 'loc=HK\n'
        }
        assert.equal(
          await runNetworkHook(['claude', 'PreToolUse'], { ...env, CI: 'true' }, sink(), { fetcher }),
          0,
          'CI',
        )
        assert.equal(asked, 0, 'CI asks nothing')
        await writeGuard(env, { allow: ['US'] }, ' '.repeat(5 * 1024 * 1024))
        assert.equal(
          await runNetworkHook(['claude', 'PreToolUse'], env, sink(), { fetcher, print: 'p' }),
          0,
          'large off',
        )
        assert.equal(asked, 0, 'a large config that says off asks nothing')
      })
    })
  })

  it('blocks as "cannot tell" without asking when the settings cannot be used, and treats missing settings as off (ADR-0099)', async () => {
    await inCase(
      'treats a missing config as off, and blocks without asking when config is not JSON (ADR-0099 amendment)',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          await writeFile(guardFile(env), '{ not json')
          const broken = sink()
          let asked = 0
          const fetcher = async () => {
            asked++
            return trace('US')()
          }
          assert.equal(
            await runNetworkHook(['claude', 'UserPromptSubmit'], env, broken, { fetcher, print: 'p' }),
            2,
            'not JSON',
          )
          assert.equal(asked, 0, 'not JSON asks nothing')
          assert.match(broken.lines.join(''), /读不了/)
          const gone = sink()
          const noConfig = { ...env, XDG_CONFIG_HOME: h.path('no-config') }
          assert.equal(
            await runNetworkHook(['claude', 'UserPromptSubmit'], noConfig, gone, {
              fetcher: trace('HK'),
              print: 'p',
            }),
            0,
            'missing config',
          )
          assert.deepEqual(gone.lines, [])
        })
      },
    )
    await inCase(
      'blocks as "cannot tell" on a newer settings format, asks nothing and keeps a notification held (ADR-0099)',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          await writeGuard(env, { version: 2, guard: true, allow: ['US'] })
          const noRequest = async () => assert.fail('a newer format asks nothing')
          for (const [event, version] of [
            ['UserPromptSubmit', /版本 2/],
            ['PreToolUse', /version 2/],
          ] as const) {
            const err = sink()
            assert.equal(
              await runNetworkHook(['claude', event], env, err, { fetcher: noRequest, print: 'p' }),
              2,
              event,
            )
            assert.match(err.lines.join(''), version, event)
            assert.match(err.lines.join(''), /sideby update/, event)
          }
          await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
            fetcher: noRequest,
            input: promptInput(NOTIFICATION),
          })
          const held = await markers(env[NETWORK_ENV.dir])
          assert.equal(held.length, 1, 'newer format keeps the notification held')
          assert.equal(await readFile(join(env[NETWORK_ENV.dir], 'held', held[0]!), 'utf8'), 'blocked')
        })
      },
    )
    await inCase(
      'blocks without asking when allowIp in the running settings is not a list of addresses (ADR-0099 amendment)',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          await writeGuard(env, { guard: true, allow: ['US'], allowIp: ['not an address'] })
          let asked = 0
          const err = sink()
          const fetcher = async () => {
            asked++
            return trace('US')()
          }
          assert.equal(
            await runNetworkHook(['claude', 'UserPromptSubmit'], env, err, { fetcher, print: 'p' }),
            2,
            'bad allowIp',
          )
          assert.equal(asked, 0, 'bad allowIp asks nothing')
          assert.match(err.lines.join(''), /allowIp is not a list of IP addresses/)
          assert.match(err.lines.join(''), /sideby network ip clear --yes/)
        })
      },
    )
  })

  it('passes only an exit IP in allowIp, and says a block is about the address without naming one (ADR-0099 amendment)', async () => {
    await withFakeHome(async (h) => {
      const env = sessionEnv(h.path('net'), 'US')
      await writeGuard(env, { guard: true, allow: ['US'], allowIp: ['198.51.100.9'] })
      const bad = sink()
      assert.equal(
        await runNetworkHook(['claude', 'UserPromptSubmit'], env, bad, { fetcher: trace('US'), print: 'p' }),
        2,
      )
      const text = bad.lines.join('')
      assert.match(text, /出口 IP 不在允许的 IP 里/)
      assert.match(text, /sideby network ip lock/)
      assert.doesNotMatch(text, /203\.0\.113\.7|198\.51\.100\.9/)
      await writeGuard(env, { guard: true, allow: ['US'], allowIp: ['198.51.100.9', '203.0.113.7'] })
      const ok = sink()
      assert.equal(
        await runNetworkHook(['codex', 'PreToolUse'], env, ok, { fetcher: trace('US'), print: 'p' }),
        0,
      )
      assert.deepEqual(ok.lines, [])
    })
  })

  it('blocks when it cannot tell after asking again within the budget, saying how long it tried', async () => {
    await inCase('blocks when it cannot tell after asking again within the budget', async () => {
      await withFakeHome(async (h) => {
        const err = sink()
        const time = fakeTime()
        let calls = 0
        const fetcher = async () => {
          calls++
          return time.timeout()
        }
        const env = { ...sessionEnv(h.path('net')), LANG: 'en_US.UTF-8' }
        const deps = { fetcher, print: 'p', now: time.now, sleep: time.sleep }
        assert.equal(await runNetworkHook(['claude', 'UserPromptSubmit'], env, err, deps), 2, 'en')
        assert.equal(calls, 5, 'en')
        assert.deepEqual(time.waits, [1000, 2000, 4000, 8000], 'en')
        assert.ok(time.elapsed() <= RETRY_BUDGET_MS, `${time.elapsed()} ms is over the budget`)
        assert.match(err.lines.join(''), /could not tell this network's exit after 5 tries in about 30 s/)
        assert.match(err.lines.join(''), /no answer within 3 seconds/)
      })
    })
    await inCase(
      'says how long it tried in Chinese to the user, and in English to the model (ADR-0134)',
      async () => {
        await withFakeHome(async (h) => {
          for (const [event, says] of [
            ['UserPromptSubmit', /试了 5 次（约 30 秒）仍没能确认网络出口（3 秒内没有回应）/],
            [
              'PreToolUse',
              /after 5 tries in about 30 s[^\p{Script=Han}]*Tell the user in the language they write in\.\n$/u,
            ],
          ] as const) {
            const err = sink()
            const time = fakeTime()
            const deps = { fetcher: async () => time.timeout(), print: 'p', now: time.now, sleep: time.sleep }
            const env = sessionEnv(h.path(`net-${event}`))
            assert.equal(await runNetworkHook(['claude', event], env, err, deps), 2, event)
            assert.match(err.lines.join(''), says, event)
          }
        })
      },
    )
    await inCase('stops asking when the next try would not fit the budget', async () => {
      await withFakeHome(async (h) => {
        const time = fakeTime()
        let calls = 0
        // Each timeout fires half a second late: a fifth try after the 8-second wait would end past the budget.
        const fetcher = async () => {
          calls++
          return time.timeout(500)
        }
        const deps = { fetcher, print: 'p', now: time.now, sleep: time.sleep }
        assert.equal(
          await runNetworkHook(['claude', 'UserPromptSubmit'], sessionEnv(h.path('net')), sink(), deps),
          2,
          'late timeouts',
        )
        assert.equal(calls, 4, 'late timeouts stop before the budget')
        assert.deepEqual(time.waits, [1000, 2000, 4000], 'late timeouts')
        assert.ok(time.elapsed() <= RETRY_BUDGET_MS, `${time.elapsed()} ms`)
      })
    })
  })

  it('goes on when a later try answers with an allowed country, also after an answer that named none', async () => {
    await inCase('goes on when a later try answers with an allowed country', async () => {
      await withFakeHome(async (h) => {
        const err = sink()
        const time = fakeTime()
        let calls = 0
        const fetcher = async () => (++calls === 1 ? time.timeout() : trace('JP')())
        const deps = { fetcher, print: 'p', now: time.now, sleep: time.sleep }
        assert.equal(
          await runNetworkHook(['claude', 'UserPromptSubmit'], sessionEnv(h.path('net')), err, deps),
          0,
          'after a timeout',
        )
        assert.equal(calls, 2, 'after a timeout')
        assert.deepEqual(time.waits, [1000])
        assert.deepEqual(err.lines, [])
      })
    })
    await inCase('asks again when the answer names no country', async () => {
      await withFakeHome(async (h) => {
        const time = fakeTime()
        let calls = 0
        const fetcher = async () => (++calls === 1 ? 'ip=203.0.113.7\n' : trace('US')())
        const deps = { fetcher, print: 'p', now: time.now, sleep: time.sleep }
        assert.equal(
          await runNetworkHook(['codex', 'PreToolUse'], sessionEnv(h.path('net')), sink(), deps),
          0,
          'after no country',
        )
        assert.equal(calls, 2, 'after no country')
      })
    })
  })

  it('a tool call in the middle tier goes on and starts a refresh; Refresh asks and keeps the answer', async () => {
    await withFakeHome(async (h) => {
      const env = sessionEnv(h.path('net'))
      const t0 = Date.parse('2026-10-27T00:00:00Z')
      await runNetworkHook(['claude', 'Refresh'], env, sink(), {
        fetcher: trace('US'),
        print: 'p',
        now: () => new Date(t0),
      })
      let started = 0
      const code = await runNetworkHook(['claude', 'PreToolUse'], env, sink(), {
        fetcher: async () => assert.fail('no request in this tier'),
        print: 'p',
        now: () => new Date(t0 + 90_000),
        background: () => started++,
      })
      assert.equal(code, 0)
      assert.equal(started, 1)
    })
  })
})

/** What Claude Code hands a `UserPromptSubmit` hook; every hook of one submit gets the same `prompt_id`. */
const promptInput = (prompt: string, id = 'prompt-1') =>
  JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt_id: id, prompt })
const NOTIFICATION =
  '<task-notification>\n<task-id>task-7</task-id>\n<status>failed</status>\n<summary>Agent "review" failed</summary>\n</task-notification>'
const markers = async (dir: string) => readdir(join(dir, 'held')).catch(() => [] as string[])

describe('network hook: a prompt the Host made itself (spec §3.35)', () => {
  it('holds a blocked background-task notification and hands it over once the exit is allowed again, by country or by allowIp', async () => {
    await inCase(
      'holds a blocked background-task notification and hands it over once the exit is allowed again',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          const before = await snapshot(h.home)
          const blocked = sink()
          assert.equal(
            await runNetworkHook(['claude', 'UserPromptSubmit'], env, blocked, {
              fetcher: trace('CN'),
              print: 'p',
              input: promptInput(NOTIFICATION),
            }),
            2,
          )
          assert.match(blocked.lines.join(''), /中国大陆（CN）/)
          const time = fakeTime()
          const locs = ['CN', 'US']
          let asked = 0
          const held = sink()
          const code = await runNetworkHook(['claude', 'Held'], env, held, {
            fetcher: async () => `ip=203.0.113.7\nloc=${locs[asked++] ?? 'US'}\n`,
            print: 'p',
            now: time.now,
            sleep: time.sleep,
            parentGone: () => false,
            input: promptInput(NOTIFICATION),
          })
          assert.equal(code, 2, 'country')
          assert.equal(asked, 2, 'country')
          assert.deepEqual(time.waits, [15_000, 30_000])
          const text = held.lines.join('')
          assert.ok(text.includes(`<sideby-held-message>\n${NOTIFICATION}\n</sideby-held-message>`), text)
          assert.match(
            text,
            /held back a message.*Answer the user in the language they write in\. The message as it was:/,
          )
          assert.deepEqual(await markers(env[NETWORK_ENV.dir]), [])
          // Nothing outside sideby's own folders: no Host directory is written.
          assert.deepEqual(
            diffSnapshots(before, await snapshot(h.home)).filter(
              (f) => !f.includes('net') && !f.includes('config'),
            ),
            [],
          )
        })
      },
    )
    await inCase(
      'hands a held notification over only from an exit IP in allowIp (ADR-0099 amendment)',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          await writeGuard(env, { guard: true, allow: ['US'], allowIp: ['198.51.100.9'] })
          await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
            fetcher: trace('US'),
            print: 'p',
            input: promptInput(NOTIFICATION),
          })
          const time = fakeTime()
          const ips = ['203.0.113.7', '198.51.100.9']
          let asked = 0
          const held = sink()
          const code = await runNetworkHook(['claude', 'Held'], env, held, {
            fetcher: async () => `ip=${ips[asked++] ?? '198.51.100.9'}\nloc=US\n`,
            print: 'p',
            now: time.now,
            sleep: time.sleep,
            parentGone: () => false,
            input: promptInput(NOTIFICATION),
          })
          assert.equal(code, 2, 'allowIp')
          assert.equal(asked, 2, 'allowIp')
          assert.ok(held.lines.join('').includes(NOTIFICATION), 'allowIp')
        })
      },
    )
  })

  it('hands nothing over while it cannot: the exit stays outside the list, the settings cannot be read, its time runs out', async () => {
    await inCase(
      'hands nothing over while the exit stays outside the list, asking at 15 s, 30 s, then every 60 s',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
            fetcher: trace('CN'),
            print: 'p',
            input: promptInput(NOTIFICATION),
          })
          const time = fakeTime()
          let asked = 0
          const held = sink()
          const code = await runNetworkHook(['claude', 'Held'], env, held, {
            fetcher: async () => {
              asked++
              return 'ip=203.0.113.7\nloc=CN\n'
            },
            print: 'p',
            now: time.now,
            sleep: time.sleep,
            parentGone: () => asked >= 4,
            input: promptInput(NOTIFICATION),
          })
          assert.equal(code, 0, 'outside the list')
          assert.deepEqual(held.lines, [], 'outside the list')
          assert.deepEqual(
            time.waits,
            [15_000, 30_000, 60_000, 60_000, 60_000],
            'asks at 15 s, 30 s, then every 60 s',
          )
          assert.equal(asked, 4, 'outside the list')
        })
      },
    )
    await inCase(
      'keeps a held notification, asking nothing, while the settings cannot be read (ADR-0099 amendment)',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
            fetcher: trace('HK'),
            print: 'p',
            input: promptInput(NOTIFICATION),
          })
          await writeGuard(env, { guard: true, allow: ['US'], allowIp: ['not an address'] })
          const time = fakeTime()
          let asked = 0
          const held = sink()
          const code = await runNetworkHook(['claude', 'Held'], env, held, {
            fetcher: async () => {
              asked++
              return trace('US')()
            },
            print: 'p',
            now: time.now,
            sleep: time.sleep,
            parentGone: () => time.waits.length >= 3,
            input: promptInput(NOTIFICATION),
          })
          assert.equal(code, 0, 'unreadable settings')
          assert.equal(asked, 0, 'unreadable settings ask nothing')
          assert.deepEqual(held.lines, [], 'unreadable settings')
        })
      },
    )
    await inCase('gives up without a word when its time runs out', async () => {
      await withFakeHome(async (h) => {
        const env = sessionEnv(h.path('net'), 'US')
        await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
          fetcher: async () => {
            throw new Error('timeout')
          },
          print: 'p',
          sleep: async () => {},
          input: promptInput(NOTIFICATION),
        })
        const time = fakeTime()
        const held = sink()
        const code = await runNetworkHook(['claude', 'Held'], env, held, {
          fetcher: trace('CN'),
          print: 'p',
          now: time.now,
          sleep: time.sleep,
          parentGone: () => false,
          input: promptInput(NOTIFICATION),
        })
        assert.equal(code, 0, 'time runs out')
        assert.deepEqual(held.lines, [], 'time runs out')
        assert.ok(time.elapsed() < 5 * 3600_000, `${time.elapsed()} ms`)
        assert.ok(time.elapsed() > 4.9 * 3600_000, `${time.elapsed()} ms`)
        assert.ok(time.waits.slice(2).every((w) => w === 60_000))
      })
    })
  })

  it('holds nothing for a prompt it did not hold: one the user typed, one that went through, one with no decision', async () => {
    await inCase(
      'leaves a prompt the user typed as it was: blocked with the same words, nothing held',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          const blocked = sink()
          assert.equal(
            await runNetworkHook(['claude', 'UserPromptSubmit'], env, blocked, {
              fetcher: trace('CN'),
              print: 'p',
              input: promptInput('continue'),
            }),
            2,
            'typed',
          )
          assert.match(blocked.lines.join(''), /然后重新发送这条消息/)
          assert.deepEqual(await markers(env[NETWORK_ENV.dir]), [], 'typed')
          const held = sink()
          assert.equal(
            await runNetworkHook(['claude', 'Held'], env, held, {
              fetcher: async () => assert.fail('no request for a typed prompt'),
              sleep: async () => assert.fail('no wait for a typed prompt'),
              input: promptInput('continue'),
            }),
            0,
            'typed',
          )
          assert.deepEqual(held.lines, [], 'typed')
        })
      },
    )
    await inCase('does nothing for a notification that went through', async () => {
      await withFakeHome(async (h) => {
        const env = sessionEnv(h.path('net'), 'US')
        assert.equal(
          await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
            fetcher: trace('US'),
            print: 'p',
            input: promptInput(NOTIFICATION),
          }),
          0,
          'went through',
        )
        assert.equal((await markers(env[NETWORK_ENV.dir])).length, 1, 'went through')
        const held = sink()
        assert.equal(
          await runNetworkHook(['claude', 'Held'], env, held, {
            fetcher: async () => assert.fail('the hook that decided already asked'),
            sleep: async () => assert.fail('no wait'),
            input: promptInput(NOTIFICATION),
          }),
          0,
          'went through',
        )
        assert.deepEqual(held.lines, [], 'went through')
        assert.deepEqual(await markers(env[NETWORK_ENV.dir]), [], 'went through')
      })
    })
    await inCase('stops waiting for a decision that never comes', async () => {
      await withFakeHome(async (h) => {
        const env = sessionEnv(h.path('net'), 'US')
        const time = fakeTime()
        const held = sink()
        assert.equal(
          await runNetworkHook(['claude', 'Held'], env, held, {
            fetcher: async () => assert.fail('no request without a decision'),
            now: time.now,
            sleep: time.sleep,
            input: promptInput(NOTIFICATION),
          }),
          0,
          'no decision',
        )
        assert.deepEqual(held.lines, [], 'no decision')
        assert.ok(
          time.elapsed() >= 65_000 && time.elapsed() <= 65_200,
          'stops waiting for a decision that never comes',
        )
      })
    })
  })

  it('hands the notification over when the check is turned off, while it waits or right after the block', async () => {
    await inCase('hands the notification over when the check is turned off while it waits', async () => {
      await withFakeHome(async (h) => {
        const env = sessionEnv(h.path('net'), 'US')
        await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
          fetcher: trace('CN'),
          print: 'p',
          input: promptInput(NOTIFICATION),
        })
        const held = sink()
        const code = await runNetworkHook(['claude', 'Held'], { ...env, LANG: 'en_US.UTF-8' }, held, {
          fetcher: async () => assert.fail('off makes no request'),
          sleep: async () => {
            await writeGuard(env, { guard: false, allow: ['US'] })
          },
          parentGone: () => false,
          input: promptInput(NOTIFICATION),
        })
        assert.equal(code, 2, 'off while waiting')
        assert.match(held.lines.join(''), /held back/)
        assert.ok(held.lines.join('').includes(NOTIFICATION), 'off while waiting')
      })
    })
    await inCase(
      'hands the notification over at once when the check was turned off right after the block',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
            fetcher: trace('CN'),
            print: 'p',
            input: promptInput(NOTIFICATION),
          })
          await writeGuard(env, { guard: false, allow: ['US'] })
          const held = sink()
          const code = await runNetworkHook(['claude', 'Held'], env, held, {
            fetcher: async () => assert.fail('off makes no request'),
            sleep: async () => assert.fail('the decision is already there'),
            input: promptInput(NOTIFICATION),
          })
          assert.equal(code, 2, 'off right after the block')
          assert.ok(held.lines.join('').includes(NOTIFICATION), 'off right after the block')
          assert.deepEqual(await markers(env[NETWORK_ENV.dir]), [], 'off right after the block')
        })
      },
    )
  })

  it('hands the held message over whole: a Progress Reminder, a text with the tags, a wake-up blocked again', async () => {
    await inCase(
      'holds a blocked Progress Reminder and hands it over whole, its start time with it (spec §3.42)',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          // How Claude Code 2.1.325 hands a background Stop hook's exit 2 to the session.
          const wake =
            '<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": sideby progress reminder: you are waiting on background work (1 task: subagent "review"), since 11:40, 10 minutes as of this reminder.\n\n</system-reminder>'
          assert.equal(
            await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
              fetcher: trace('CN'),
              print: 'p',
              input: promptInput(wake, 'prompt-wake'),
            }),
            2,
            'reminder',
          )
          const time = fakeTime()
          const held = sink()
          const code = await runNetworkHook(['claude', 'Held'], env, held, {
            fetcher: trace('US'),
            print: 'p',
            now: time.now,
            sleep: time.sleep,
            parentGone: () => false,
            input: promptInput(wake, 'prompt-wake'),
          })
          assert.equal(code, 2, 'reminder')
          const text = held.lines.join('')
          assert.ok(text.includes('sideby progress reminder: you are waiting on background work'), text)
          assert.ok(text.includes('since 11:40'), text)
          // Claude Code wakes the session with it; the turn it starts is still a reminder's (spec §3.42).
          const delivered = `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "UserPromptSubmit": ${text}\n</system-reminder>`
          assert.equal(progressWakeUp(delivered), true)
        })
      },
    )
    await inCase('hands a notification over whole when its own text contains the tags', async () => {
      await withFakeHome(async (h) => {
        const env = sessionEnv(h.path('net'), 'US')
        const tagged = `${NOTIFICATION}\n<sideby-held-message>\nnot the message\n</sideby-held-message>`
        await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
          fetcher: trace('CN'),
          print: 'p',
          input: promptInput(tagged),
        })
        const time = fakeTime()
        const held = sink()
        const code = await runNetworkHook(['claude', 'Held'], env, held, {
          fetcher: trace('US'),
          print: 'p',
          now: time.now,
          sleep: time.sleep,
          parentGone: () => false,
          input: promptInput(tagged),
        })
        assert.equal(code, 2, 'tags in the text')
        assert.ok(held.lines.join('').includes(NOTIFICATION), held.lines.join(''))
      })
    })
    await inCase('hands over the first message alone when its own wake-up was blocked again', async () => {
      await withFakeHome(async (h) => {
        const env = sessionEnv(h.path('net'), 'US')
        const wake = `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "UserPromptSubmit": held back.\n<sideby-held-message>\n${NOTIFICATION}\n</sideby-held-message>\n\n</system-reminder>`
        await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
          fetcher: trace('CN'),
          print: 'p',
          input: promptInput(wake, 'prompt-2'),
        })
        const held = sink()
        const code = await runNetworkHook(['claude', 'Held'], env, held, {
          fetcher: trace('US'),
          print: 'p',
          sleep: async () => {},
          parentGone: () => false,
          input: promptInput(wake, 'prompt-2'),
        })
        assert.equal(code, 2, 'blocked again')
        const text = held.lines.join('')
        assert.equal(text.split('<sideby-held-message>').length, 2, 'blocked again: the first message alone')
        assert.ok(text.includes(`<sideby-held-message>\n${NOTIFICATION}\n</sideby-held-message>`), text)
        assert.ok(!text.includes('Stop hook feedback'), 'blocked again')
      })
    })
  })

  it('decides as before when its input is not JSON or never ends, holding nothing', async () => {
    await inCase(
      'does not wait for input that never ends: the check runs as if it were given none',
      async () => {
        await withFakeHome(async (h) => {
          const env = sessionEnv(h.path('net'), 'US')
          const never: AsyncIterable<string> = {
            [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<string>>(() => {}) }),
          }
          const err = sink()
          const code = await runNetworkHook(['claude', 'UserPromptSubmit'], env, err, {
            fetcher: trace('CN'),
            print: 'p',
            input: never,
            inputWaitMs: 50,
          })
          assert.equal(code, 2, 'never-ending input')
          assert.match(err.lines.join(''), /中国大陆（CN）/)
          assert.deepEqual(await markers(env[NETWORK_ENV.dir]), [], 'never-ending input')
        })
      },
    )
    await inCase('a hook that is given no input decides as before', async () => {
      await withFakeHome(async (h) => {
        const env = sessionEnv(h.path('net'), 'US')
        assert.equal(
          await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
            fetcher: trace('CN'),
            print: 'p',
            input: 'not json',
          }),
          2,
          'not JSON',
        )
        assert.equal(
          await runNetworkHook(['claude', 'Held'], env, sink(), { input: 'not json' }),
          0,
          'not JSON',
        )
        assert.deepEqual(await markers(env[NETWORK_ENV.dir]), [], 'not JSON')
      })
    })
  })

  it('cuts a long message, keeps no text on disk, and removes decisions nobody read within an hour', async () => {
    await withFakeHome(async (h) => {
      const env = sessionEnv(h.path('net'), 'US')
      const dir = env[NETWORK_ENV.dir]
      await mkdir(join(dir, 'held'), { recursive: true, mode: 0o700 })
      const old = join(dir, 'held', 'a'.repeat(32))
      await writeFile(old, 'blocked')
      const twoHoursAgo = new Date(Date.now() - 2 * 3600_000)
      await utimes(old, twoHoursAgo, twoHoursAgo)
      const long = `<task-notification>\nSECRET-${'x'.repeat(9000)}END</task-notification>`
      await runNetworkHook(['claude', 'UserPromptSubmit'], env, sink(), {
        fetcher: trace('CN'),
        print: 'p',
        input: promptInput(long, 'prompt-3'),
      })
      const left = await markers(dir)
      assert.equal(left.length, 1)
      assert.match(left[0]!, /^[0-9a-f]{32}$/)
      assert.notEqual(left[0], 'a'.repeat(32))
      assert.equal(await readFile(join(dir, 'held', left[0]!), 'utf8'), 'blocked')
      for (const [file, hash] of await snapshot(dir)) assert.ok(!`${file}${hash}`.includes('prompt-3'))
      const held = sink()
      await runNetworkHook(['claude', 'Held'], { ...env, LANG: 'en_US.UTF-8' }, held, {
        fetcher: trace('US'),
        print: 'p',
        sleep: async () => {},
        parentGone: () => false,
        input: promptInput(long, 'prompt-3'),
      })
      const text = held.lines.join('')
      assert.ok(text.includes('SECRET-') && !text.includes('END</task-notification>'))
      assert.match(text, /cut at 8000 characters/)
    })
  })
})
