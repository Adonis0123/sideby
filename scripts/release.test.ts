import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { inCase } from '../src/case-test-helpers.ts'
import { packumentHasVersion, releaseProblem, switchToNpm, waitForRegistry } from './release.ts'

describe('pnpm release', () => {
  it('releases only a clean main that has every commit of origin/main', () => {
    assert.equal(releaseProblem({ branch: 'main', dirty: '', behind: 0 }), null)
    assert.match(releaseProblem({ branch: 'feat/x', dirty: '', behind: 0 }) ?? '', /switch to main/)
    const linked = releaseProblem({ branch: 'fix/x', dirty: '', behind: 0, mainWorktree: '/repo' }) ?? ''
    assert.match(linked, /release from the main worktree \/repo/)
    assert.doesNotMatch(linked, /switch to main/)
    assert.match(releaseProblem({ branch: 'main', dirty: ' M a.ts', behind: 0 }) ?? '', /commit or stash/)
    assert.match(releaseProblem({ branch: 'main', dirty: '', behind: 2 }) ?? '', /pull first/)
  })

  it('waits for both dist-tags and the abbreviated install packument before declaring a release ready', async () => {
    await inCase('polls until dist-tags and packument both serve the release', async () => {
      const tags: (string | null)[] = ['0.65.8', '0.65.9', '0.65.9']
      const pack: boolean[] = [false, true]
      const logs: string[] = []
      const probed: string[] = []
      let t = 0
      const ok = await waitForRegistry('0.65.9', {
        latest: async () => tags.shift() ?? '0.65.9',
        packumentReady: async (target) => {
          probed.push(target)
          return pack.shift() ?? true
        },
        now: () => t,
        sleep: async (ms) => {
          t += ms
        },
        log: (line) => logs.push(line),
        waitMs: 60_000,
        pollMs: 15_000,
      })
      assert.equal(ok, true)
      assert.deepEqual(probed, ['0.65.9', '0.65.9'])
      assert.match(logs[0] ?? '', /release\.yml/)
      assert.match(logs[1] ?? '', /install metadata/)
    })

    await inCase('probes the newer latest version when another release overtakes it', async () => {
      const probed: string[] = []
      let t = 0
      const ok = await waitForRegistry('0.65.9', {
        latest: async () => '0.65.10',
        packumentReady: async (target) => {
          probed.push(target)
          return true
        },
        now: () => t,
        sleep: async (ms) => {
          t += ms
        },
        log: () => {},
      })
      assert.equal(ok, true)
      assert.deepEqual(probed, ['0.65.10'])
    })

    await inCase('returns false when the deadline expires before the packument catches up', async () => {
      let t = 0
      const timedOut = await waitForRegistry('0.65.9', {
        latest: async () => '0.65.9',
        packumentReady: async () => false,
        now: () => t,
        sleep: async (ms) => {
          t += ms
        },
        log: () => {},
        waitMs: 30_000,
        pollMs: 15_000,
      })
      assert.equal(timedOut, false)
    })

    await inCase(
      'checks the abbreviated packument response, handles errors, and skips direct fetch behind a proxy',
      async () => {
        const seen: { url: string; accept: string | null }[] = []
        const okFetch = (async (input: string | URL | Request, init?: RequestInit) => {
          const headers = new Headers(init?.headers)
          seen.push({ url: String(input), accept: headers.get('accept') })
          return new Response(JSON.stringify({ versions: { '0.65.9': {} } }), { status: 200 })
        }) as typeof fetch
        assert.equal(await packumentHasVersion('0.65.9', 'https://registry.npmjs.org/', {}, okFetch), true)
        assert.deepEqual(seen, [
          { url: 'https://registry.npmjs.org/sideby', accept: 'application/vnd.npm.install-v1+json' },
        ])
        assert.equal(await packumentHasVersion('0.65.10', 'https://registry.npmjs.org', {}, okFetch), false)
        assert.equal(await packumentHasVersion('toString', 'https://registry.npmjs.org', {}, okFetch), false)
        assert.equal(
          await packumentHasVersion(
            '0.65.9',
            'https://registry.npmjs.org',
            {},
            (async () => new Response('err', { status: 503 })) as typeof fetch,
          ),
          false,
        )
        assert.equal(
          await packumentHasVersion(
            '0.65.9',
            'https://registry.npmjs.org',
            {},
            (async () => new Response('not-json', { status: 200 })) as typeof fetch,
          ),
          false,
        )
        assert.equal(
          await packumentHasVersion('0.65.9', 'https://registry.npmjs.org', {}, (async () => {
            throw new Error('network error')
          }) as typeof fetch),
          false,
        )
        assert.equal(
          await packumentHasVersion(
            '0.65.9',
            'https://registry.npmjs.org',
            { HTTPS_PROXY: 'http://127.0.0.1:8080' },
            (async () => {
              throw new Error('must not fetch directly when proxy is set')
            }) as typeof fetch,
          ),
          true,
        )
      },
    )
  })

  it('retries localOff with prefer-online on ETARGET and fails fast on other errors', async () => {
    const dirs = { dev: '/tmp/sideby-dev', prefix: '/tmp/npm' }
    await inCase('retries ETARGET with npm_config_prefer_online until install succeeds', async () => {
      const envs: (string | undefined)[] = []
      const logs: string[] = []
      let calls = 0
      await switchToNpm('0.65.9', dirs, {
        env: {},
        sleep: async () => {},
        log: (line) => logs.push(line),
        write: () => {},
        pollMs: 15_000,
        off: async (_d, opts) => {
          calls++
          envs.push(opts?.env?.npm_config_prefer_online)
          if (calls < 3) {
            opts?.onOutput?.('npm error code ETARGET\nnpm error notarget No matching version found\n')
            throw new Error('`npm install -g sideby@0.65.9` failed (exit 1); the local build stays.')
          }
        },
      })
      assert.equal(calls, 3)
      assert.deepEqual(envs, ['true', 'true', 'true'])
      assert.equal(logs.length, 2)
    })

    await inCase('fails immediately on non-ETARGET errors', async () => {
      let nonTargetCalls = 0
      await assert.rejects(
        switchToNpm('0.65.9', dirs, {
          env: {},
          sleep: async () => {},
          log: () => {},
          write: () => {},
          off: async (_d, opts) => {
            nonTargetCalls++
            opts?.onOutput?.('npm error code EACCES\n')
            throw new Error('permission denied')
          },
        }),
        /permission denied/,
      )
      assert.equal(nonTargetCalls, 1)
    })

    await inCase('throws once ETARGET retries are exhausted', async () => {
      let exhaustedCalls = 0
      await assert.rejects(
        switchToNpm('0.65.9', dirs, {
          env: {},
          sleep: async () => {},
          log: () => {},
          write: () => {},
          maxAttempts: 2,
          off: async (_d, opts) => {
            exhaustedCalls++
            opts?.onOutput?.('npm error code ETARGET\n')
            throw new Error('still missing')
          },
        }),
        /still missing/,
      )
      assert.equal(exhaustedCalls, 2)
    })
  })
})
