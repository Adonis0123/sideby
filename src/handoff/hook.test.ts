// The handoff hook (spec §3.17): when it speaks to the model, when it marks a run ready, and that it never fails.
import assert from 'node:assert/strict'
import { readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { inCase } from '../case-test-helpers.ts'
import {
  BRIEF_DONE,
  ensureChainDir,
  FILES,
  type PlanFile,
  type ReadyFile,
  type RunState,
  readJsonFile,
  writeJsonFile,
} from '../core/handoff-chain.ts'
import { PROGRESS_MARK } from '../core/prompt-origin.ts'
import { writeQuotaCache } from '../families/claude/quota-cache.ts'
import { runProgressHook } from '../progress/hook.ts'
import type { Env, HandoffHookEvent } from '../types.ts'
import { decide, idleWatch, runHandoffHook } from './hook.ts'
import type { HookInput } from './reader.ts'

const NOW = new Date('2026-10-09T12:00:00Z')

async function setup(h: FakeHome, plan: Partial<PlanFile> = {}) {
  const dir = h.path('.local/state/sideby/handoffs/c1')
  await ensureChainDir(dir)
  const brief = join(dir, '1-claude-001.md')
  await writeJsonFile(join(dir, FILES.plan), {
    runId: 'r1',
    brief,
    at: NOW.toISOString(),
    decision: 'pick',
    pick: 'claude:002',
    prepareAt: 80,
    threshold: 95,
    ...plan,
  } satisfies PlanFile)
  const env: Env = {
    HOME: h.home,
    XDG_STATE_HOME: h.path('.local/state'),
    CLAUDE_CONFIG_DIR: h.path('.claude-001'),
    SIDEBY_HANDOFF_RUN: 'r1',
    SIDEBY_HANDOFF_FAMILY: 'claude',
    SIDEBY_HANDOFF_DIR: dir,
  }
  return { dir, brief, env }
}

async function pressure(env: Env, used: number, weekly?: number) {
  await writeQuotaCache(join(env.XDG_STATE_HOME!, 'sideby'), '001', {
    version: 1,
    observedAt: NOW.toISOString(),
    windows: [
      { label: '5h', windowMinutes: 300, usedPercent: used, resetsAt: '2026-10-09T15:00:00Z' },
      ...(weekly === undefined
        ? []
        : [{ label: '7d', windowMinutes: 10080, usedPercent: weekly, resetsAt: '2026-10-12T20:00:00Z' }]),
    ],
  })
}

const call = (env: Env, event: HandoffHookEvent, input = {}, family = 'claude') =>
  decide({ family, event, input, env, now: NOW })

describe('handoff hook', () => {
  it('tells a session at start how to move the task to another account when the user asks', async () => {
    await withFakeHome(async (h) => {
      const { env, brief } = await setup(h)
      const out = (await call({ ...env, SIDEBY_ACCOUNT: 'claude:001' }, 'SessionStart')).output as {
        hookSpecificOutput: { hookEventName: string; additionalContext: string }
      }
      assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart')
      const text = out.hookSpecificOutput.additionalContext
      assert.match(text, /runs in claude:001/)
      assert.match(text, /sideby handoff ready --to <account>/)
      assert.ok(text.includes(brief))
      // Nothing to say outside a run, or when the account is unknown.
      assert.deepEqual(
        await call({ ...env, SIDEBY_HANDOFF_RUN: undefined, SIDEBY_ACCOUNT: 'claude:001' }, 'SessionStart'),
        {},
      )
      assert.deepEqual(await call(env, 'SessionStart'), {})
    })
  })

  it("stays silent outside its run's main conversation: no run, another Family, another run's plan, a subagent", async () => {
    await inCase('stays silent outside a handoff run and for another Family’s hook', async () => {
      await withFakeHome(async (h) => {
        const { env } = await setup(h)
        await pressure(env, 99)
        assert.deepEqual(await call({ ...env, SIDEBY_HANDOFF_RUN: undefined }, 'PostToolUse'), {})
        assert.deepEqual(await call(env, 'PostToolUse', {}, 'grok'), {})
      })
    })
    await inCase('ignores a plan left by another run', async () => {
      await withFakeHome(async (h) => {
        const { env } = await setup(h, { runId: 'old' })
        await pressure(env, 99)
        assert.deepEqual(await call(env, 'PostToolUse'), {})
      })
    })
    await inCase(
      'says nothing to a subagent and marks nothing sent (PostToolUse with agent_id)',
      async () => {
        await withFakeHome(async (h) => {
          const { env, dir } = await setup(h)
          await pressure(env, 99)
          assert.deepEqual(await call(env, 'PostToolUse', { agent_id: 'a1', session_id: 's1' }), {})
          assert.equal(await readJsonFile(join(dir, FILES.run('r1'))), null)
          // The main conversation still gets it at its next tool call.
          const out = (await call(env, 'PostToolUse')).output as {
            hookSpecificOutput: { additionalContext: string }
          }
          assert.match(out.hookSpecificOutput.additionalContext, /end your turn/)
        })
      },
    )
  })

  it('asks once for a Brief at the preparing level, once to finish at the threshold, naming the window that reached its level', async () => {
    await inCase(
      'asks once for a Brief at the preparing level, once to finish at the threshold',
      async () => {
        await withFakeHome(async (h) => {
          const { env, brief } = await setup(h)
          await pressure(env, 82)
          const first = (await call(env, 'PostToolUse')).output as {
            hookSpecificOutput: { additionalContext: string }
          }
          assert.match(first.hookSpecificOutput.additionalContext, /handoff brief/)
          assert.ok(first.hookSpecificOutput.additionalContext.includes(brief))
          assert.deepEqual(await call(env, 'PostToolUse'), {})
          await pressure(env, 96)
          const second = (await call(env, 'PostToolUse')).output as {
            hookSpecificOutput: { additionalContext: string }
          }
          assert.match(second.hookSpecificOutput.additionalContext, /end your turn/)
          assert.deepEqual(await call(env, 'PostToolUse'), {})
        })
      },
    )
    await inCase(
      'names the window that reached its level: the weekly one while the 5-hour one is nearly empty',
      async () => {
        await withFakeHome(async (h) => {
          const { env } = await setup(h)
          await pressure(env, 1, 95)
          const out = (await call(env, 'PostToolUse')).output as {
            hookSpecificOutput: { additionalContext: string }
          }
          assert.match(out.hookSpecificOutput.additionalContext, /weekly \(7d\) quota is at 95%/)
        })
      },
    )
  })

  it('when the plan is to wait: never asks to finish, and tells the user once, not the model, how to move on now', async () => {
    await inCase('does not ask to finish when the plan is to wait', async () => {
      await withFakeHome(async (h) => {
        const { env } = await setup(h, { decision: 'wait' })
        await pressure(env, 96)
        const out = (await call(env, 'PostToolUse')).output as {
          hookSpecificOutput: { additionalContext: string }
        }
        assert.doesNotMatch(out.hookSpecificOutput.additionalContext, /end your turn/)
      })
    })
    await inCase(
      'tells the user once, not the model, that the session will wait for the reset and how to move on now',
      async () => {
        await withFakeHome(async (h) => {
          const until = '2026-10-09T12:26:00Z'
          const { env } = await setup(h, { decision: 'wait', until })
          const e = { ...env, SIDEBY_ACCOUNT: 'claude:008' }
          await pressure(env, 90)
          assert.equal(
            ((await call(e, 'PostToolUse')).output as { systemMessage?: string }).systemMessage,
            undefined,
          )
          await pressure(env, 96)
          const out = (await call(e, 'PostToolUse')).output as {
            systemMessage: string
            hookSpecificOutput?: unknown
          }
          assert.match(
            out.systemMessage,
            /claude:008 is at 96%.*waits and goes on by itself.*! sideby handoff ready/,
          )
          assert.ok(
            out.systemMessage.includes(
              new Date(until).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
            ),
          )
          assert.equal(out.hookSpecificOutput, undefined)
          for (const event of ['PostToolUse', 'Stop'] as const) {
            const again = (await call(e, event)).output as { systemMessage?: string } | undefined
            assert.equal(again?.systemMessage, undefined)
          }
        })
      },
    )
  })

  it('on Stop: ready with a finished Brief written after the ask; otherwise blocks once with the threshold text, then ready without it', async () => {
    await inCase('on Stop: blocks once when the Brief was not updated, then ready without it', async () => {
      await withFakeHome(async (h) => {
        const { env, dir } = await setup(h)
        await pressure(env, 96)
        await call(env, 'PostToolUse')
        const blocked = (await call(env, 'Stop', { session_id: 's1' })).output as { decision: string }
        assert.equal(blocked.decision, 'block')
        assert.equal(await readJsonFile(join(dir, FILES.ready)), null)
        await call(env, 'Stop', { session_id: 's1', stop_hook_active: true })
        const ready = await readJsonFile<{ trigger: string; brief?: string; sessionId: string }>(
          join(dir, FILES.ready),
        )
        assert.equal(ready?.trigger, 'threshold')
        assert.equal(ready?.brief, undefined)
        assert.equal(ready?.sessionId, 's1')
      })
    })
    await inCase('on Stop: ready with the Brief when the agent wrote it after being asked', async () => {
      await withFakeHome(async (h) => {
        const { env, dir, brief } = await setup(h)
        await pressure(env, 96)
        await call(env, 'PostToolUse')
        await writeFile(brief, `# brief\n${BRIEF_DONE}\n`)
        const later = new Date(NOW.getTime() + 60_000)
        await utimes(brief, later, later)
        assert.deepEqual(await call(env, 'Stop'), {})
        const ready = await readJsonFile<ReadyFile>(join(dir, FILES.ready))
        assert.equal(ready?.brief, brief)
        assert.equal(ready?.briefSource, 'agent')
        assert.deepEqual(ready?.window, { label: '5h', usedPercent: 96, resetsAt: '2026-10-09T15:00:00Z' })
      })
    })
    await inCase(
      'on Stop: a Brief without the finished line counts as not written: block once, then ready without it',
      async () => {
        await withFakeHome(async (h) => {
          const { env, dir, brief } = await setup(h)
          await pressure(env, 96)
          await call(env, 'PostToolUse')
          await writeFile(brief, '# brief, half done\n')
          const later = new Date(NOW.getTime() + 60_000)
          await utimes(brief, later, later)
          const blocked = (await call(env, 'Stop')).output as { decision: string; reason: string }
          assert.equal(blocked.decision, 'block')
          assert.ok(blocked.reason.includes(BRIEF_DONE))
          await call(env, 'Stop', { stop_hook_active: true })
          const ready = await readJsonFile<ReadyFile>(join(dir, FILES.ready))
          assert.equal(ready?.trigger, 'threshold')
          assert.equal(ready?.brief, undefined)
        })
      },
    )
    await inCase(
      'on Stop: blocks with the threshold text when a turn reached it without tool calls',
      async () => {
        await withFakeHome(async (h) => {
          const { env } = await setup(h)
          await pressure(env, 97)
          const out = (await call(env, 'Stop')).output as { decision: string; reason: string }
          assert.equal(out.decision, 'block')
          assert.match(out.reason, /end your turn/)
        })
      },
    )
  })

  it('adaptive: a window of light turns hands over later than threshold, a heavy turn earlier', async () => {
    await withFakeHome(async (h) => {
      const { env } = await setup(h, { adaptive: true })
      // Turns of 1–2 points: the level is 100 − 1.5 × 2 = 97.
      await pressure(env, 90)
      await call(env, 'PostToolUse')
      await pressure(env, 92)
      await call(env, 'Stop')
      await pressure(env, 93)
      await call(env, 'Stop')
      await pressure(env, 96)
      assert.deepEqual(await call(env, 'PostToolUse'), {})
      await pressure(env, 97)
      const out = (await call(env, 'PostToolUse')).output as {
        hookSpecificOutput: { additionalContext: string }
      }
      assert.match(out.hookSpecificOutput.additionalContext, /end your turn/)
    })
    await withFakeHome(async (h) => {
      const { env } = await setup(h, { adaptive: true })
      // One turn of 8 points: the level is 100 − 12 = 88, so a turn that ends at 88 is told to finish.
      await pressure(env, 80)
      await call(env, 'PostToolUse')
      await pressure(env, 88)
      const out = (await call(env, 'Stop')).output as { decision: string; reason: string }
      assert.equal(out.decision, 'block')
      assert.match(out.reason, /5-hour \(5h\) quota is at 88%/)
    })
  })

  it('without an agent Brief: no preparing step, the threshold only ends the turn, Stop marks ready', async () => {
    await withFakeHome(async (h) => {
      const { env, dir } = await setup(h, { agentBrief: false })
      await pressure(env, 85)
      assert.deepEqual(await call(env, 'PostToolUse'), {})
      await pressure(env, 96)
      const out = (await call(env, 'PostToolUse')).output as {
        hookSpecificOutput: { additionalContext: string }
      }
      assert.match(out.hookSpecificOutput.additionalContext, /end your turn/)
      assert.doesNotMatch(out.hookSpecificOutput.additionalContext, /handoff brief/)
      assert.deepEqual(await call(env, 'Stop'), {})
      assert.equal((await readJsonFile<{ brief?: string }>(join(dir, FILES.ready)))?.brief, undefined)
    })
  })

  it('turns a manual request into ready on the next Stop', async () => {
    await withFakeHome(async (h) => {
      const { env, dir } = await setup(h)
      await writeJsonFile(join(dir, FILES.request), {
        runId: 'r1',
        at: NOW.toISOString(),
        trigger: 'manual',
        brief: '/b.md',
        briefSource: 'user',
      })
      await call(env, 'Stop')
      const ready = await readJsonFile<{ trigger: string; brief: string }>(join(dir, FILES.ready))
      assert.deepEqual([ready?.trigger, ready?.brief], ['manual', '/b.md'])
      assert.equal(await readJsonFile(join(dir, FILES.request)), null)
    })
  })

  it('clears a waiting file left at the limit once a turn finishes, but not one kept to wait after a threshold', async () => {
    await withFakeHome(async (h) => {
      const { env, dir } = await setup(h)
      const waiting = { runId: 'r1', until: '2026-10-09T15:00:00Z', at: NOW.toISOString() }
      await writeJsonFile(join(dir, FILES.waiting), { ...waiting, trigger: 'threshold' })
      await call(env, 'Stop')
      assert.ok(await readJsonFile(join(dir, FILES.waiting)))
      await writeJsonFile(join(dir, FILES.waiting), { ...waiting, trigger: 'limit' })
      await call(env, 'Stop', { reason: 'interrupted' })
      assert.ok(await readJsonFile(join(dir, FILES.waiting)))
      await call(env, 'Stop')
      assert.equal(await readJsonFile(join(dir, FILES.waiting)), null)
    })
  })

  it('on StopFailure: marks ready only when the Quota is used up, with a desktop notification while the plan is to wait', async () => {
    await inCase('a sign-in that is gone counts until a turn works, never in an API Account', async () => {
      const lost = {
        error: 'authentication_failed',
        last_assistant_message: 'Not logged in · Please run /login',
      }
      for (const plan of [{ apiAccount: true as const }, { runId: 'old' }, {}])
        await withFakeHome(async (h) => {
          const { env, dir } = await setup(h, plan)
          const trigger = async () =>
            (await readJsonFile<{ trigger: string }>(join(dir, FILES.ready)))?.trigger
          await call(env, 'StopFailure', lost)
          assert.equal(await trigger(), Object.keys(plan).length ? undefined : 'login')
          await call(env, 'Stop')
          assert.equal(await trigger(), undefined)
        })
    })
    await inCase('marks ready on StopFailure only when the Quota is used up', async () => {
      await withFakeHome(async (h) => {
        const { env, dir } = await setup(h)
        await pressure(env, 40)
        await call(env, 'StopFailure', { error: 'rate_limit', error_details: '529 Overloaded' })
        assert.equal(await readJsonFile(join(dir, FILES.ready)), null)
        await call(env, 'StopFailure', { error: 'rate_limit', error_details: 'Claude usage limit reached' })
        assert.equal((await readJsonFile<{ trigger: string }>(join(dir, FILES.ready)))?.trigger, 'limit')
      })
    })
    await inCase('in an Orca Chat, a later limit takes the place of one not looked at yet', async () => {
      await withFakeHome(async (h) => {
        const { env, dir } = await setup(h, { chat: true })
        await writeJsonFile(join(dir, FILES.ready), {
          runId: 'r1',
          at: '2026-10-09T11:00:00Z',
          trigger: 'limit',
        })
        await call(env, 'StopFailure', { error: 'rate_limit', error_details: 'Claude usage limit reached' })
        assert.equal((await readJsonFile<ReadyFile>(join(dir, FILES.ready)))?.at, NOW.toISOString())
        const asked = {
          runId: 'r1',
          at: NOW.toISOString(),
          trigger: 'manual',
          to: 'claude:003',
          brief: '/b.md',
        }
        await writeJsonFile(join(dir, FILES.ready), asked)
        await call(env, 'StopFailure', { error: 'rate_limit', error_details: 'Claude usage limit reached' })
        assert.deepEqual(
          await readJsonFile(join(dir, FILES.ready)),
          asked,
          'but not of what the user asked for',
        )
      })
    })
    await inCase(
      'at the limit while the plan is to wait, marks the run and sends a desktop notification',
      async () => {
        await withFakeHome(async (h) => {
          const { env, dir } = await setup(h, { decision: 'wait', until: '2026-10-09T12:26:00Z' })
          await pressure(env, 100)
          const r = await call({ ...env, SIDEBY_ACCOUNT: 'claude:008' }, 'StopFailure', {
            error: 'rate_limit',
          })
          const seq = (r.output as { terminalSequence: string }).terminalSequence
          assert.ok(seq.startsWith('\u001b]9;sideby: claude:008 hit its limit'))
          assert.ok(seq.includes('\u001b]777;notify;sideby;'))
          assert.ok(seq.endsWith('! sideby handoff ready\u0007'))
          assert.equal((await readJsonFile<{ trigger: string }>(join(dir, FILES.ready)))?.trigger, 'limit')
          // A plan that moves on needs no notice: sideby hands over itself.
          const other = await setup(h, { decision: 'pick', runId: 'r1' })
          await writeFile(join(other.dir, FILES.ready), '')
          assert.deepEqual(await call(other.env, 'StopFailure', { error: 'rate_limit' }), {})
        })
      },
    )
  })

  it('exits 0 with no output on bad input or broken state files', async () => {
    await withFakeHome(async (h) => {
      const { env, dir } = await setup(h)
      await writeFile(join(dir, FILES.plan), '{broken')
      await pressure(env, 99)
      const chunks: string[] = []
      const out = new Writable({
        write(c, _e, cb) {
          chunks.push(String(c))
          cb()
        },
      })
      assert.equal(await runHandoffHook(['claude', 'PostToolUse'], env, Readable.from(['not json']), out), 0)
      assert.equal(await runHandoffHook(['claude', 'PostToolUse'], env, Readable.from(['{}']), out), 0)
      assert.equal(await runHandoffHook(['claude', 'Nope'], env, Readable.from(['{}']), out), 0)
      assert.deepEqual(chunks, [])
      assert.equal(await readFile(join(dir, FILES.plan), 'utf8'), '{broken')
    })
  })
})

describe('handoff hook IdleWatch', () => {
  const BUSY = {
    background_tasks: [{ id: 't1', type: 'local_agent', status: 'running', description: 'tests' }],
  }
  // No real waiting: each sleep moves the clock 15 s on.
  const fake = (opts: { parentGone?: () => boolean; onSleep?: (n: number) => Promise<void> } = {}) => {
    let t = NOW.getTime()
    let n = 0
    return {
      clock: () => new Date(t),
      sleep: async (ms: number) => {
        t += ms
        n++
        await opts.onSleep?.(n)
      },
      parentGone: opts.parentGone ?? (() => false),
      id: 'w1',
      get sleeps() {
        return n
      },
    }
  }
  const watch = (env: Env, input: object, f = fake(), family = 'claude') =>
    idleWatch({ family, input: input as HookInput, env, ...f })

  it('IdleWatch never wakes: no background work, a wait or none plan, a later watch, already handled, a hand-over under way, the parent gone', async () => {
    await inCase('exits 0 at once without background work, after replacing an earlier watch', async () => {
      await withFakeHome(async (h) => {
        const { env, dir } = await setup(h)
        await pressure(env, 99)
        await writeJsonFile(join(dir, FILES.watch('r1')), { id: 'old' })
        const f = fake()
        assert.deepEqual(await watch(env, { background_tasks: [] }, f), { exit: 0 })
        assert.deepEqual(await watch(env, {}, f), { exit: 0 })
        assert.equal(f.sleeps, 0)
        assert.deepEqual(await readJsonFile(join(dir, FILES.watch('r1'))), { id: 'w1' })
        assert.equal(await readJsonFile(join(dir, FILES.run('r1'))), null)
      })
    })
    await inCase('never wakes the session for a wait or none plan', async () => {
      await withFakeHome(async (h) => {
        for (const decision of ['wait', 'none'] as const) {
          const { env, dir } = await setup(h, { decision })
          await pressure(env, 99)
          const r = await watch(env, BUSY, fake({ parentGone: () => false }), 'claude')
          // It watches until time runs out (the clock moves 15 s per reading), never waking.
          assert.deepEqual(r, { exit: 0 })
          assert.equal((await readJsonFile<RunState>(join(dir, FILES.run('r1'))))?.thresholdSentAt, undefined)
        }
      })
    })
    await inCase(
      'ends without waking: a later watch took over, the session already handled it, a hand-over is under way, the parent is gone',
      async () => {
        await withFakeHome(async (h) => {
          const { env, dir } = await setup(h)
          await pressure(env, 99)
          const watchFile = join(dir, FILES.watch('r1'))
          const superseded = fake({ onSleep: async () => writeJsonFile(watchFile, { id: 'newer' }) })
          assert.deepEqual(await watch(env, BUSY, superseded), { exit: 0 })
          assert.equal(await readJsonFile(join(dir, FILES.run('r1'))), null)

          await writeJsonFile(join(dir, FILES.run('r1')), { thresholdSentAt: NOW.toISOString() })
          assert.deepEqual(await watch(env, BUSY), { exit: 0 })
          await rm(join(dir, FILES.run('r1')))

          await writeJsonFile(join(dir, FILES.ready), {
            runId: 'r1',
            at: NOW.toISOString(),
            trigger: 'manual',
          })
          assert.deepEqual(await watch(env, BUSY), { exit: 0 })
          await rm(join(dir, FILES.ready))

          assert.deepEqual(await watch(env, BUSY, fake({ parentGone: () => true })), { exit: 0 })
          assert.equal(await readJsonFile(join(dir, FILES.run('r1'))), null)
          // Another Family, or outside a run: nothing at all.
          assert.deepEqual(await watch(env, BUSY, fake(), 'codex'), { exit: 0 })
          assert.deepEqual(await watch({ ...env, SIDEBY_HANDOFF_RUN: undefined }, BUSY), { exit: 0 })
        })
      },
    )
  })

  it('IdleWatch wakes the session when a window reaches its level under a pick plan: marks it sent, exit 2, the message on stderr', async () => {
    await inCase(
      'wakes the session when a window reaches its level under a pick plan: marks it sent, exit 2 with the message',
      async () => {
        await withFakeHome(async (h) => {
          const { env, dir, brief } = await setup(h)
          await pressure(env, 90)
          await writeJsonFile(join(dir, FILES.run('r1')), {
            prepareSentAt: NOW.toISOString(),
            sessionId: 's1',
          })
          const f = fake({ onSleep: async (n) => (n === 3 ? pressure(env, 96) : undefined) })
          const r = await watch(env, BUSY, f)
          assert.equal(r.exit, 2)
          assert.equal(f.sleeps, 3)
          assert.match(r.message!, /sideby Auto Handoff, set up when this session started/)
          assert.match(r.message!, /background task/)
          assert.match(r.message!, /end your turn/)
          assert.ok(r.message!.includes(brief))
          assert.ok(r.message!.includes(BRIEF_DONE))
          const state = await readJsonFile<RunState>(join(dir, FILES.run('r1')))
          assert.equal(state?.thresholdWindow?.label, '5h')
          assert.ok(state?.thresholdSentAt)
          assert.equal(state?.sessionId, 's1')
          assert.ok(state?.prepareSentAt)
        })
      },
    )
    await inCase('through the entry: the message goes to stderr and the exit code is 2', async () => {
      await withFakeHome(async (h) => {
        const { env } = await setup(h)
        await pressure(env, 99)
        const out: string[] = []
        const err: string[] = []
        const sink = (to: string[]) =>
          new Writable({
            write(c, _e, cb) {
              to.push(String(c))
              cb()
            },
          })
        const code = await runHandoffHook(
          ['claude', 'IdleWatch'],
          env,
          Readable.from([JSON.stringify(BUSY)]),
          sink(out),
          sink(err),
          fake(),
        )
        assert.equal(code, 2)
        assert.deepEqual(out, [])
        assert.match(err.join(''), /end your turn/)
      })
    })
  })
})

// Progress Reminders (spec §3.42, ADR-0076) wake the session while it waits on background work; the turn they start
// ends in a Stop that Auto Handoff also sees. Handing over must go as it would without them.
describe('handoff hook with Progress Reminders', () => {
  const SID = 's1'
  const BUSY = {
    background_tasks: [{ id: 't1', type: 'subagent', status: 'running', description: 'tests' }],
  }
  /** The wake-up of a reminder, as Claude Code 2.1.325 hands it to `UserPromptSubmit`. */
  const WAKE = `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": ${PROGRESS_MARK} you are waiting on background work (1 task: subagent "tests"), since 11:40, 10 minutes as of this reminder.\n\n</system-reminder>`
  /** The progress hook notes each prompt (its `UserPromptSubmit` entry runs in the background). */
  const prompt = async (env: Env, promptId: string, text: string) => {
    const code = await runProgressHook(
      ['claude', 'UserPromptSubmit'],
      env,
      JSON.stringify({ session_id: SID, prompt_id: promptId, prompt: text }),
      { err: { write: () => true } },
    )
    assert.equal(code, 0)
  }
  const stop = (env: Env, promptId: string, active = false) =>
    call(env, 'Stop', { session_id: SID, prompt_id: promptId, stop_hook_active: active, ...BUSY })
  const progressOn = (h: FakeHome) =>
    h.write('.config/sideby/config.json', JSON.stringify({ progress: { every: 10 } }))

  /** One wait on background work: a turn at 84%, the wait (with or without reminders), and the notification's turn. */
  async function wait(h: FakeHome, reminders: boolean, wake = WAKE): Promise<RunState> {
    await progressOn(h)
    const { env, dir } = await setup(h, { adaptive: true })
    await pressure(env, 80)
    await prompt(env, 'p1', 'run the tests in the background')
    await call(env, 'PostToolUse')
    await pressure(env, 84)
    await stop(env, 'p1')
    for (const [i, used] of [86, 88].entries()) {
      await pressure(env, used)
      if (!reminders) continue
      await prompt(env, `p-wake-${i}`, wake)
      assert.deepEqual(await stop(env, `p-wake-${i}`, true), {})
    }
    await pressure(env, 90)
    await prompt(env, 'p-note', '<task-notification>\n<task-id>t1</task-id>\n<status>completed</status>')
    await stop(env, 'p-note')
    return (await readJsonFile<RunState>(join(dir, FILES.run('r1'))))!
  }

  it("counts turns as without reminders: a reminder's turn, held or not, is no turn; an ordinary turn or another prompt's record is", async () => {
    await inCase(
      'a reminder’s turn does not count as a turn: the adaptive level is what it would be without reminders',
      async () => {
        let without: RunState | undefined
        let withReminders: RunState | undefined
        await withFakeHome(async (h) => {
          without = await wait(h, false)
        })
        await withFakeHome(async (h) => {
          withReminders = await wait(h, true)
        })
        // The wait counts as one turn of 6 points, after the first of 4.
        assert.deepEqual(without?.turnUse, { '5h': [4, 6] })
        assert.deepEqual(withReminders?.turnUse, without?.turnUse)
        assert.deepEqual(withReminders?.turnMark, without?.turnMark)
      },
    )
    await inCase(
      'a reminder Network Guard held and handed over later does not count as a turn either',
      async () => {
        // `Held`'s wake-up, with the reminder's wake-up between its tags (network/hook.ts).
        const held = `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "UserPromptSubmit": sideby's Network Guard held back a message Claude Code made itself. The message as it was:\n<sideby-held-message>\n${WAKE}\n</sideby-held-message>\n</system-reminder>`
        let without: RunState | undefined
        let withHeld: RunState | undefined
        await withFakeHome(async (h) => {
          without = await wait(h, false)
        })
        await withFakeHome(async (h) => {
          withHeld = await wait(h, true, held)
        })
        assert.deepEqual(withHeld?.turnUse, without?.turnUse)
        assert.deepEqual(withHeld?.turnMark, without?.turnMark)
      },
    )
    await inCase('an ordinary turn, or a reminder record for another prompt, still counts', async () => {
      await withFakeHome(async (h) => {
        await progressOn(h)
        const { env, dir } = await setup(h, { adaptive: true })
        await pressure(env, 80)
        await call(env, 'PostToolUse')
        await prompt(env, 'p-wake', WAKE)
        await pressure(env, 83)
        // The Stop carries another prompt's id (the record was for the wake-up, this turn is a typed one).
        await stop(env, 'p-typed')
        const st = await readJsonFile<RunState>(join(dir, FILES.run('r1')))
        assert.deepEqual(st?.turnUse, { '5h': [3] })
      })
    })
  })

  it("at the level, a reminder's Stop still asks for the Brief naming the background work, and IdleWatch still wakes the session", async () => {
    await inCase(
      'at the level, a reminder’s Stop asks for the Brief naming the background work, as IdleWatch would',
      async () => {
        await withFakeHome(async (h) => {
          await progressOn(h)
          const { env, brief } = await setup(h)
          await pressure(env, 90)
          await prompt(env, 'p-wake', WAKE)
          await pressure(env, 96)
          const out = (await stop(env, 'p-wake', true)).output as { decision: string; reason: string }
          assert.equal(out.decision, 'block')
          assert.match(out.reason, /sideby Auto Handoff, set up when this session started/)
          assert.match(out.reason, /background task/)
          assert.ok(out.reason.includes(brief))
        })
      },
    )
    await inCase(
      'when IdleWatch marked the level and its wake-up waits behind a reminder, the Brief is still asked for',
      async () => {
        await withFakeHome(async (h) => {
          await progressOn(h)
          const { env, dir } = await setup(h)
          await pressure(env, 96)
          // IdleWatch reached the level while the reminder's turn ran: it marked the threshold and woke the session.
          const marked = {
            thresholdSentAt: NOW.toISOString(),
            thresholdWindow: { label: '5h', usedPercent: 96, resetsAt: '2026-10-09T15:00:00Z' },
          }
          await writeJsonFile(join(dir, FILES.run('r1')), marked)
          await prompt(env, 'p-wake', WAKE)
          const held = (await stop(env, 'p-wake', true)).output as { decision: string; reason: string }
          assert.equal(held.decision, 'block')
          assert.match(held.reason, /before you stop, update the handoff brief/)
          assert.equal(await readJsonFile<ReadyFile>(join(dir, FILES.ready)), null)
          // The held turn goes on and ends: it hands over, once.
          assert.deepEqual(await stop(env, 'p-wake', true), {})
          assert.equal((await readJsonFile<ReadyFile>(join(dir, FILES.ready)))?.trigger, 'threshold')
        })
        await withFakeHome(async (h) => {
          // Without a reminder, IdleWatch's own wake-up turn hands over at its own Stop.
          await progressOn(h)
          const { env, dir } = await setup(h)
          await pressure(env, 96)
          await writeJsonFile(join(dir, FILES.run('r1')), { thresholdSentAt: NOW.toISOString() })
          await prompt(
            env,
            'p-idle',
            '<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": sideby: this is sideby Auto Handoff …\n</system-reminder>',
          )
          assert.deepEqual(await stop(env, 'p-idle', true), {})
          assert.equal((await readJsonFile<ReadyFile>(join(dir, FILES.ready)))?.trigger, 'threshold')
        })
      },
    )
    await inCase(
      'IdleWatch, started again by a reminder’s Stop, still wakes the session at the level',
      async () => {
        await withFakeHome(async (h) => {
          await progressOn(h)
          const { env, dir } = await setup(h)
          await pressure(env, 90)
          await writeJsonFile(join(dir, FILES.watch('r1')), { id: 'before-reminder' })
          await prompt(env, 'p-wake', WAKE)
          assert.deepEqual(await stop(env, 'p-wake', true), {})
          let t = NOW.getTime()
          let n = 0
          const r = await idleWatch({
            family: 'claude',
            input: { session_id: SID, prompt_id: 'p-wake', stop_hook_active: true, ...BUSY } as HookInput,
            env,
            clock: () => new Date(t),
            sleep: async (ms) => {
              t += ms
              if (++n === 2) await pressure(env, 96)
            },
            parentGone: () => false,
            id: 'after-reminder',
          })
          assert.equal(r.exit, 2)
          assert.equal(n, 2)
          assert.match(r.message!, /sideby Auto Handoff, set up when this session started/)
        })
      },
    )
  })
})
