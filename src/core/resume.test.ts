// Session routing for `sideby resume` (spec §3.15, ADR-0007).
import assert from 'node:assert/strict'
import { utimes } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { inCase } from '../case-test-helpers.ts'
import { agyFamily, agyPlugin } from '../families/agy/index.ts'
import { claudeFamily, claudePlugin } from '../families/claude/index.ts'
import { codexFamily, codexPlugin } from '../families/codex/index.ts'
import { grokFamily, grokPlugin } from '../families/grok/index.ts'
import { piFamily, piPlugin } from '../families/pi/index.ts'
import { createRuntime } from '../runtime.ts'
import { DECIDED_BY_ENV, decidedByMark } from './egress.ts'

const ID = '0a4964a7-fb75-40c0-a9eb-f0755cc54449'
const builtins = [claudePlugin, codexPlugin, grokPlugin, piPlugin, agyPlugin].map((plugin) => ({
  plugin,
  version: '0.1.0',
  description: '',
  defaultEnabled: true,
}))

/** A Claude Account holding session `ID` (the `projects` directory also marks it as an Account). */
async function claudeSession(h: FakeHome, dir: string, mtime?: Date) {
  const p = await h.write(`${dir}/projects/-work-app/${ID}.jsonl`, '{}\n')
  if (mtime) await utimes(p, mtime, mtime)
}

/** A Claude Account that started session `ID` but saved nothing for it (ADR-0009). */
async function claudeStarted(h: FakeHome, dir: string, mtime?: Date) {
  await h.mkdir(`${dir}/projects`)
  const p = h.path(`${dir}/session-env/${ID}`)
  await h.mkdir(`${dir}/session-env/${ID}`)
  if (mtime) await utimes(p, mtime, mtime)
}

describe('resumedSession', () => {
  it('reads the resumed id the way each Family takes it, only before --, and pi offers none', async () => {
    await inCase(
      'reads the id from --resume, --resume= and -r for Claude and Grok, and only before --',
      async () => {
        for (const f of [claudeFamily, grokFamily]) {
          assert.equal(f.resumedSession!(['--dangerously-skip-permissions', '--resume', ID]), ID)
          assert.equal(f.resumedSession!([`--resume=${ID}`]), ID)
          assert.equal(f.resumedSession!(['-r', ID]), ID)
          // Titles, a bare --resume and --continue stay with the Host.
          assert.equal(f.resumedSession!(['--resume', 'fix login']), undefined)
          assert.equal(f.resumedSession!(['--resume']), undefined)
          assert.equal(f.resumedSession!(['--continue']), undefined)
          assert.equal(f.resumedSession!(['--', '--resume', ID]), undefined)
        }
        assert.equal(agyFamily.resumedSession!(['--conversation', ID]), ID)
        assert.equal(agyFamily.resumedSession!([`--conversation=${ID}`]), ID)
        assert.equal(agyFamily.resumedSession!(['--resume', ID]), ID)
        assert.equal(agyFamily.resumedSession!(['-r', ID]), ID)
        assert.equal(agyFamily.resumedSession!(['--', '--conversation', ID]), undefined)
        assert.deepEqual(agyFamily.withoutResume!(['--dangerously-skip-permissions', '--conversation', ID]), [
          '--dangerously-skip-permissions',
        ])
      },
    )
    await inCase('reads the first UUID after the resume subcommand for Codex', async () => {
      const f = codexFamily
      assert.equal(f.resumedSession!(['resume', ID]), ID)
      assert.equal(f.resumedSession!(['-c', 'model="x"', 'resume', '-c', 'a=b', ID, 'go on']), ID)
      assert.equal(f.resumedSession!(['resume', '--last']), undefined)
      assert.equal(f.resumedSession!(['exec', ID]), undefined)
    })
    await inCase('is not offered by pi', async () => {
      assert.equal(piFamily.resumedSession, undefined)
      assert.equal(piFamily.sessionWrittenAt, undefined)
    })
  })

  it('drops only the by-id resume for Claude, before --, and only Claude handles never-saved sessions', async () => {
    await inCase('drops only the by-id resume for Claude, before --', async () => {
      const f = claudeFamily
      assert.deepEqual(f.withoutResume!(['--dangerously-skip-permissions', '--resume', ID]), [
        '--dangerously-skip-permissions',
      ])
      assert.deepEqual(f.withoutResume!([`--resume=${ID}`, '--model', 'opus']), ['--model', 'opus'])
      assert.deepEqual(f.withoutResume!(['-r', ID, '-p', 'hi']), ['-p', 'hi'])
      assert.deepEqual(f.withoutResume!(['--resume', 'fix login']), ['--resume', 'fix login'])
      assert.deepEqual(f.withoutResume!(['-p', 'x', '--', '--resume', ID]), ['-p', 'x', '--', '--resume', ID])
    })
    await inCase('leaves never-saved sessions to Claude alone', async () => {
      for (const f of [codexFamily, grokFamily, piFamily]) {
        assert.equal(f.sessionStartedAt, undefined)
        assert.equal(f.withoutResume, undefined)
      }
    })
  })
})

describe('resumeLaunch', () => {
  it('starts the non-main Account that holds the session as run would, for every Family', async () => {
    await inCase('starts the non-main Claude Account that holds the session as run would', async () => {
      await withFakeHome(async (h) => {
        await claudeSession(h, '.claude-work')
        await h.mkdir('.claude/projects')
        await h.write(
          '.config/sideby/config.json',
          JSON.stringify({ accounts: { 'claude:work': { args: ['--model', 'opus'] } } }),
        )
        const rt = await createRuntime({ env: { ...h.env, ANTHROPIC_API_KEY: 'leak' }, builtins })
        const r = await rt.resumeLaunch('claude', ['--resume', ID])
        assert.equal(r.account?.ref, 'claude:work')
        assert.equal(r.sessionId, ID)
        assert.equal(r.launch.env.CLAUDE_CONFIG_DIR, h.path('.claude-work'))
        assert.equal(r.launch.env.ANTHROPIC_API_KEY, undefined)
        assert.deepEqual(r.launch.args, ['--model', 'opus', '--resume', ID])
      })
    })
    await inCase('finds Codex rollout files and Grok session directories', async () => {
      await withFakeHome(async (h) => {
        await h.write('.codex-team/AGENTS.md', '# rules\n')
        await h.write(`.codex-team/sessions/2026/10/08/rollout-2026-10-08T09-00-00-${ID}.jsonl`, '{}\n')
        await h.mkdir('.grok-lab/skills')
        await h.mkdir(`.grok-lab/sessions/%2Fwork%2Fapp/${ID}`)
        const rt = await createRuntime({ env: h.env, builtins })
        const codex = await rt.resumeLaunch('codex', ['resume', ID])
        assert.equal(codex.account?.ref, 'codex:team')
        assert.equal(codex.launch.env.CODEX_HOME, h.path('.codex-team'))
        const grok = await rt.resumeLaunch('grok', ['--resume', ID])
        assert.equal(grok.account?.ref, 'grok:lab')
        assert.equal(grok.launch.env.GROK_HOME, h.path('.grok-lab'))
        await h.mkdir('.gemini/antigravity-cli')
        await h.write(`.gemini/antigravity-cli-002/conversations/${ID}.db`, 'sqlite')
        const agyRt = await createRuntime({ env: h.env, builtins })
        const agy = await agyRt.resumeLaunch('agy', ['--conversation', ID])
        assert.equal(agy.account?.ref, 'agy:002')
        assert.ok(agy.launch.args.includes('--app_data_dir=antigravity-cli-002'))
        assert.equal(agy.launch.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, '1')
        // WHY: a bare `agy` started inside an extra Account's session runs Main, so the inherited variable must go.
        const inner = await createRuntime({
          env: { ...h.env, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1' },
          builtins,
        })
        const plain = await inner.resumeLaunch('agy', ['-p', 'hi'])
        assert.equal(plain.launch.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, undefined)
      })
    })
  })

  it('runs the Host unchanged when the session is in the Main Account, nowhere, or an Account is already chosen', async () => {
    await withFakeHome(async (h) => {
      await claudeSession(h, '.claude')
      await h.mkdir('.claude-work/projects')
      const env = { ...h.env, ANTHROPIC_API_KEY: 'kept' }
      const rt = await createRuntime({ env, builtins })
      const main = await rt.resumeLaunch('claude', ['--resume', ID])
      assert.equal(main.account, undefined)
      assert.equal(main.sessionId, ID)
      assert.deepEqual(main.launch.env, { ...env, [DECIDED_BY_ENV]: decidedByMark(process.pid) })
      assert.deepEqual(main.launch.args, ['--resume', ID])

      const other = '1b4964a7-fb75-40c0-a9eb-f0755cc54449'
      const none = await rt.resumeLaunch('claude', ['--resume', other])
      assert.equal(none.account, undefined)
      assert.deepEqual(none.launch.args, ['--resume', other])

      await claudeSession(h, '.claude-work')
      const chosen = await createRuntime({ env: { ...env, CLAUDE_CONFIG_DIR: '/picked' }, builtins })
      const kept = await chosen.resumeLaunch('claude', ['--resume', ID])
      assert.equal(kept.account, undefined)
      assert.equal(kept.launch.env.CLAUDE_CONFIG_DIR, '/picked')

      // ADR-0121: with accountTitle enabled, main-account and explicit-env resume launches keep title watching and Codex keepTitle.
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({
          accountTitle: true,
          claude: { shareMemory: true },
          aliases: { ccmain: 'claude:main', cxmain: 'codex:main' },
        }),
      )
      const mainOnly = '2c5075b8-0c86-41d1-b0fc-11866dd65550'
      await h.write(`.claude/projects/-work-app/${mainOnly}.jsonl`, '{}\n')
      await h.write(`.codex/sessions/2026/10/08/rollout-2026-10-08T09-00-00-${ID}.jsonl`, '{}\n')
      await h.write('.codex/AGENTS.md', '# rules\n')
      const titledRt = await createRuntime({ env, builtins })
      const titledClaude = await titledRt.resumeLaunch('claude', ['--resume', mainOnly])
      assert.equal(titledClaude.launch.title, '[ccmain]')
      assert.equal(titledClaude.launch.account?.ref, 'claude:main')
      const titledCodex = await titledRt.resumeLaunch('codex', ['resume', ID])
      assert.equal(titledCodex.launch.title, '[cxmain]')
      assert.deepEqual(titledCodex.launch.args.slice(0, 2), ['-c', 'tui.terminal_title=[]'])
      const explicitRt = await createRuntime({
        env: { ...env, CLAUDE_CONFIG_DIR: h.path('.claude-work') },
        builtins,
      })
      const explicitClaude = await explicitRt.resumeLaunch('claude', ['--resume', ID])
      assert.equal(explicitClaude.launch.title, '[claude:work]')
      assert.equal(explicitClaude.launch.account?.ref, 'claude:work')
      assert.equal(explicitClaude.launch.args.includes('--settings'), false)

      // Unknown explicit select dir must not be tagged as Main Account.
      const unknownRt = await createRuntime({
        env: { ...env, CLAUDE_CONFIG_DIR: h.path('.claude-unregistered') },
        builtins,
      })
      const unknownClaude = await unknownRt.resumeLaunch('claude', ['--resume', ID])
      assert.equal(unknownClaude.launch.title, undefined)
      assert.equal(unknownClaude.launch.account, undefined)

      // ADR-0121: resuming a handed-over session inherits prior chain title (or legacy hop-0 Host title) onto launch.handoffTitle.
      const LEG0 = '11111111-1111-4111-8111-111111111111'
      const leg0Path = await h.write(
        `.claude-work/projects/-work-app/${LEG0}.jsonl`,
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'Legacy audit task' })}\n`,
      )
      await h.write(
        '.local/state/sideby/handoffs/c-legacy/chain.json',
        JSON.stringify({ hops: [{ ref: 'claude:work', startedAt: '2026-12-09T02:00:00Z' }] }),
      )
      await h.write(
        '.local/state/sideby/handoffs/c-legacy/run-mvt4ly00-a.json',
        JSON.stringify({ sessionId: LEG0, transcriptPath: leg0Path }),
      )
      await h.write(
        '.local/state/sideby/handoffs/c-legacy/run-mvt4ly10-b.json',
        JSON.stringify({ sessionId: mainOnly }),
      )
      await h.write(
        '.local/state/sideby/handoffs/c-titled/chain.json',
        JSON.stringify({
          hops: [{ ref: 'claude:main', startedAt: '2026-12-09T10:00:00Z' }],
          title: 'Titled work',
        }),
      )
      await h.write(
        '.local/state/sideby/handoffs/c-titled/run-mvt4lz00-a.json',
        JSON.stringify({ sessionId: LEG0 }),
      )
      await h.write(
        '.local/state/sideby/handoffs/c-titled/run-mvt4lz10-b.json',
        JSON.stringify({ sessionId: ID }),
      )
      const inheritedMain = await titledRt.resumeLaunch('claude', ['--resume', mainOnly])
      assert.equal(inheritedMain.launch.handoffTitle, 'Legacy audit task')
      const inheritedWithName = await titledRt.resumeLaunch('claude', [
        '--resume',
        mainOnly,
        '--name',
        'Explicit',
      ])
      assert.equal(inheritedWithName.launch.handoffTitle, undefined)
      const inheritedWork = await titledRt.resumeLaunch('claude', ['--resume', ID])
      assert.equal(inheritedWork.launch.handoffTitle, 'Titled work')

      await h.write('.claude-work/proxy.env', 'ANTHROPIC_BASE_URL=https://example.invalid\n', 0o600)
      await h.write('.config/network-guard/config.json', JSON.stringify({ guard: true, allow: ['US'] }))
      let probed = false
      const guardedRt = await createRuntime({
        env: { ...env, CLAUDE_CONFIG_DIR: h.path('.claude-work') },
        builtins,
        network: {
          fetcher: async () => {
            probed = true
            return 'ip=203.0.113.7\nloc=US\n'
          },
          print: 'p',
          probe: async () => ({ reachable: false, error: 'ECONNREFUSED' }),
          system: { platform: 'win32' },
        },
      })
      const guardedExplicit = await guardedRt.resumeLaunch('claude', ['--resume', ID])
      assert.equal(probed, true)
      assert.equal(guardedExplicit.launch.title, '[claude:work]')
      assert.equal(guardedExplicit.launch.handoffTitle, 'Titled work')
    })
  })

  it('picks a saved session over a started one, and the Account that wrote or started it last among several', async () => {
    await inCase('picks the Account that wrote the session last when several hold it', async () => {
      await withFakeHome(async (h) => {
        await claudeSession(h, '.claude-a', new Date('2026-10-01T00:00:00Z'))
        await claudeSession(h, '.claude-b', new Date('2026-10-07T00:00:00Z'))
        const rt = await createRuntime({ env: h.env, builtins })
        assert.equal((await rt.resumeLaunch('claude', ['-r', ID])).account?.ref, 'claude:b')
      })
    })
    await inCase(
      'prefers a saved session over a started one, and the newest start among several',
      async () => {
        await withFakeHome(async (h) => {
          await claudeStarted(h, '.claude-a', new Date('2026-10-07T00:00:00Z'))
          await claudeStarted(h, '.claude-b', new Date('2026-10-08T00:00:00Z'))
          const rt = await createRuntime({ env: h.env, builtins })
          const started = await rt.resumeLaunch('claude', ['--resume', ID])
          assert.equal(started.account?.ref, 'claude:b')
          assert.equal(started.newSession, true)

          await claudeSession(h, '.claude-a')
          const saved = await rt.resumeLaunch('claude', ['--resume', ID])
          assert.equal(saved.account?.ref, 'claude:a')
          assert.equal(saved.newSession, undefined)
          assert.deepEqual(saved.launch.args, ['--resume', ID])
        })
      },
    )
  })

  it('starts a new session in the Account that started a never-saved session, keeping the environment in the Main Account (ADR-0009)', async () => {
    await inCase(
      'starts a new session in the Account that started a never-saved session (ADR-0009)',
      async () => {
        await withFakeHome(async (h) => {
          await h.mkdir('.claude/projects')
          await claudeStarted(h, '.claude-work')
          await h.write(
            '.config/sideby/config.json',
            JSON.stringify({ accounts: { 'claude:work': { args: ['--model', 'opus'] } } }),
          )
          const rt = await createRuntime({ env: { ...h.env, ANTHROPIC_API_KEY: 'leak' }, builtins })
          const r = await rt.resumeLaunch('claude', ['--dangerously-skip-permissions', '--resume', ID])
          assert.equal(r.newSession, true)
          assert.equal(r.account?.ref, 'claude:work')
          assert.equal(r.sessionId, ID)
          assert.equal(r.launch.env.CLAUDE_CONFIG_DIR, h.path('.claude-work'))
          assert.equal(r.launch.env.ANTHROPIC_API_KEY, undefined)
          assert.deepEqual(r.launch.args, ['--model', 'opus', '--dangerously-skip-permissions'])
        })
      },
    )
    await inCase(
      'starts a new session in the Main Account with the environment kept when it started the session',
      async () => {
        await withFakeHome(async (h) => {
          await claudeStarted(h, '.claude')
          await h.mkdir('.claude-work/projects')
          const env = { ...h.env, ANTHROPIC_API_KEY: 'kept' }
          const rt = await createRuntime({ env, builtins })
          const r = await rt.resumeLaunch('claude', ['--resume', ID])
          assert.equal(r.newSession, true)
          assert.equal(r.account?.ref, 'claude:main')
          assert.deepEqual(r.launch.env, { ...env, [DECIDED_BY_ENV]: decidedByMark(process.pid) })
          assert.deepEqual(r.launch.args, [])
        })
      },
    )
  })

  it('refuses a Family that cannot route sessions', async () => {
    await withFakeHome(async (h) => {
      const rt = await createRuntime({ env: h.env, builtins })
      await assert.rejects(rt.resumeLaunch('pi', ['--resume', ID]), /cannot be routed.*sideby run/)
      await assert.rejects(rt.resumeLaunch('nope', []), /unknown family/)
    })
  })
})
