// ADR-0157: Auto Handoff in an Orca Claude Chat, with fake Hosts: the used-up Host is ended after its turn, the Chat
// goes on in the next Account under the same session id, and no Account folder is written by sideby.
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { chmod, mkdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import {
  diffSnapshots,
  type FakeHome,
  fakeHost,
  readHostLog,
  snapshot,
  withFakeHome,
} from '../../testing/index.ts'
import { claudePlugin } from '../families/claude/index.ts'
import { cacheStateDir, writeQuotaCache } from '../families/claude/quota-cache.ts'
import { createRuntime } from '../runtime.ts'
import type { Plugin } from '../types.ts'
import { type OutcomeFile, outcomesDir, readJsonFile } from './handoff-chain.ts'
import { routeOrcaChat, turnWatcher } from './handoff-chat.ts'
import { orcaClaudeChat, readChatMark, writeChatMark } from './handoff-chat-mark.ts'
import { planWriter, runWithHandoff } from './handoff-run.ts'

const ID = '11111111-2222-4333-8444-555555555555'
const STREAM = [
  '--output-format',
  'stream-json',
  '--input-format',
  'stream-json',
  '--settings={"fastMode":false}',
]
/** WHY: a Plugin may change Orca's own `--settings` before the Launch; the Host must get what it left. */
const settingsPlugin: Plugin = {
  name: 'settings',
  register(api) {
    api.on('launch.before', (ctx) => {
      const at = ctx.args.findIndex((a) => a.startsWith('--settings={'))
      if (at === -1) return
      if (ctx.env.DROP_SETTINGS) ctx.args.splice(at, 1)
      else ctx.args[at] = '--settings={"fastMode":false,"fromPlugin":true}'
    })
  },
}
const builtins = [claudePlugin, settingsPlugin].map((plugin) => ({
  plugin,
  version: '0.1.0',
  description: '',
  defaultEnabled: true,
}))

/** WHY: the hook's file comes first and the turn's `result` a moment later, as in Claude Code. */
const LIMIT = `
const dir = process.env.SIDEBY_HANDOFF_DIR
const at = process.argv.indexOf('--settings')
fs.writeFileSync(path.join(dir, 'seen.json'), fs.readFileSync(process.argv[at + 1]))
process.stdout.write('{"type":"assistant","message":{}}\\n')
setTimeout(() => {
  fs.writeFileSync(path.join(dir, 'r.tmp'), JSON.stringify({ runId: process.env.SIDEBY_HANDOFF_RUN, at: new Date().toISOString(), trigger: 'limit', sessionId: '${ID}' }))
  fs.renameSync(path.join(dir, 'r.tmp'), path.join(dir, 'ready.json'))
}, 50)
setTimeout(() => { rec({ result: true }); process.stdout.write('{"is_error":true,"type":"result"}\\n') }, 700)
`

async function setup(h: FakeHome, accounts: string[]) {
  for (const a of accounts) await h.write(`.claude-${a}/projects/p/.keep`, '')
  await h.write(
    '.config/sideby/config.json',
    JSON.stringify({
      handoff: { auto: true, sameFamily: true },
      quota: { check: { claude: false } },
    }),
  )
  await writeFile(join(h.bin, 'sideby'), '#!/bin/sh\necho ok\n')
  await chmod(join(h.bin, 'sideby'), 0o755)
  const env = { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-1' }
  return createRuntime({ env, builtins })
}

const full = (h: FakeHome, name: string) =>
  writeQuotaCache(cacheStateDir(h.env), name, {
    version: 1,
    observedAt: new Date().toISOString(),
    windows: [
      {
        label: '5h',
        windowMinutes: 300,
        usedPercent: 100,
        resetsAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      },
    ],
  })

const pipe = () => Object.assign(new PassThrough(), { isTTY: false })

describe('Auto Handoff in an Orca Claude Chat', () => {
  it('at the limit, ends the Host after its turn and goes on in the next Account under the same session id', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude', { sleep: 20, onStart: LIMIT })
      const rt = await setup(h, ['001', '002'])
      const before = await snapshot(h.path('.claude-001'))
      const next = await snapshot(h.path('.claude-002'))
      const woken: string[] = []
      let receipt = ''
      const wake = async (_env: unknown, chat: { orcaSessionId: string }, text: string, file: string) => {
        woken.push(chat.orcaSessionId, text)
        receipt = file
        return true
      }
      const args = [...STREAM, `--session-id=${ID}`]
      await runWithHandoff(rt, 'claude:001', args, { err: () => {}, stdin: pipe() }, { wake })
      const log = await readHostLog(h, 'claude')
      assert.deepEqual(
        log.map((r) => r.signal ?? (r.argv ? 'start' : 'result')),
        ['start', 'result', 'SIGTERM'],
      )
      assert.equal(woken[0], 'chat-1')
      const moved = await readChatMark(rt.paths.stateDir, { orcaSessionId: 'chat-1', sessionId: ID })
      assert.ok(
        moved?.pending?.wake && receipt.endsWith(`wake-${moved.pending.wake}.json`),
        'its own receipt',
      )
      assert.match(woken[1]!, /handed over from claude:001 .*Read .*1-claude-001\.md/)
      // WHY: Claude Code reads only the last `--settings`, so Orca's and sideby's must share one.
      const argv = log[0]!.argv
      assert.equal(argv.filter((a) => a.startsWith('--settings')).length, 1)
      const seen = JSON.parse(await readFile(join(log[0]!.env.SIDEBY_HANDOFF_DIR!, 'seen.json'), 'utf8'))
      assert.equal(seen.fastMode, false)
      assert.equal(seen.fromPlugin, true)
      assert.ok(seen.hooks.StopFailure)
      // WHY: Orca asks to resume; the next Account never had the session, so it starts a new one with that id.
      const route = await routeOrcaChat(rt, [...STREAM, `--resume=${ID}`])
      assert.deepEqual(route, { ref: 'claude:002', args: [...STREAM, `--session-id=${ID}`] })
      assert.deepEqual(diffSnapshots(before, await snapshot(h.path('.claude-001'))), [])
      assert.deepEqual(diffSnapshots(next, await snapshot(h.path('.claude-002'))), [])
    })
  })

  it('opened again in a used-up Account, starts in the next one, even when the reset is near', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude', { onStart: LIMIT.split('process.stdout')[0]! })
      const rt = await setup(h, ['001', '002'])
      await h.write(`.claude-001/projects/p/${ID}.jsonl`, '{"type":"user"}\n')
      await full(h, '001')
      const file = await h
        .write('chat-settings.json', '{"fastMode":false}')
        .then(() => h.path('chat-settings.json'))
      const args = [...STREAM.slice(0, -1), `--settings=${file}`, `--resume=${ID}`]
      // WHY: the settings file goes away once the move is announced; the next session keeps what was read.
      const err = (t: string) => {
        if (t.includes('handing this chat over')) rmSync(file)
      }
      await runWithHandoff(rt, 'claude:001', args, { err, stdin: pipe() })
      const starts = await readHostLog(h, 'claude')
      assert.equal(starts.length, 1)
      assert.equal(starts[0]!.env.CLAUDE_CONFIG_DIR, h.path('.claude-002'))
      assert.ok(starts[0]!.argv.includes(`--session-id=${ID}`))
      const seen = JSON.parse(await readFile(join(starts[0]!.env.SIDEBY_HANDOFF_DIR!, 'seen.json'), 'utf8'))
      assert.equal(seen.fastMode, false)
      assert.ok(seen.hooks.StopFailure)
    })
  })

  it('waits for the result of the turn, and for a turn that began in the same chunk', async () => {
    const turns = turnWatcher(() => {})
    const at = new Date(Date.now() - 1).toISOString()
    let settled = false
    const done = turns.settled(at, 5000).then(() => {
      settled = true
    })
    const tick = () => new Promise((r) => setTimeout(r, 5))
    await tick()
    assert.equal(settled, false, 'nothing was printed yet')
    turns.read(Buffer.from('{"is_error":true,"type":"result"}\n{"type":"user"}\n{"type":"assistant"}\n'))
    await tick()
    assert.equal(settled, false, 'the next turn runs')
    turns.read(Buffer.from('{"type":"result","is_error":false}\n'))
    await done
    assert.equal(turns.recoveredSince(at), true)
    turns.read(Buffer.from('{"type":"result","is_error":true,"api_error":"usage_limit_reached: x"}\n'))
    assert.equal(turns.recoveredSince(at), false, 'out again')
    assert.ok(turns.outAt())
    const hook = new Date(Date.now() + 100).toISOString()
    await turns.settled(hook, 60_000)
  })

  it('a Host that ended by itself is not woken, but its Chat goes on in the next Account', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude', { onStart: `${LIMIT}\nsetTimeout(() => process.exit(0), 80)`, sleep: 5 })
      const rt = await setup(h, ['001', '002'])
      let woken = 0
      const wake = async () => {
        woken++
        return true
      }
      const args = [...STREAM, `--session-id=${ID}`]
      await runWithHandoff(rt, 'claude:001', args, { err: () => {}, stdin: pipe() }, { wake })
      assert.equal(woken, 0)
      assert.equal((await routeOrcaChat(rt, args))?.ref, 'claude:002')
      const chat = orcaClaudeChat(rt.env, args)!
      await rm(join(h.bin, 'claude'))
      await mkdir(join(h.bin, 'claude'))
      await runWithHandoff(rt, 'claude:002', args, { err: () => {}, stdin: pipe() }, { wake })
      const failed = await readChatMark(rt.paths.stateDir, chat)
      assert.ok(
        failed?.pending && !failed.pending.started && !failed.pending.wake,
        'a Host that could not start',
      )
      await rmdir(join(h.bin, 'claude'))
      // ADR-0174: one that starts and ends with an error at once never took the Chat over either.
      const ask = 'abc-12345678'
      const at = join(outcomesDir(rt.paths.stateDir), `${ask}.json`)
      await h.write(
        `.local/state/sideby/handoff/asks/${ask}.json`,
        JSON.stringify({ id: ask, at: new Date().toISOString(), state: 'starting', from: 'claude:001' }),
      )
      await writeChatMark(rt.paths.stateDir, chat, { ...failed, pending: { ...failed.pending, ask } })
      await fakeHost(h, 'claude', { onStart: 'process.exit(1)' })
      await runWithHandoff(rt, 'claude:002', args, { err: () => {}, stdin: pipe() }, { wake })
      const o = await readJsonFile<OutcomeFile>(at)
      assert.deepEqual([o?.state, o?.reason, o?.next], ['failed', 'ended-early', 'message'])
      assert.ok(!(await readChatMark(rt.paths.stateDir, chat))?.pending?.started)
      const starting = { id: ask, at: new Date().toISOString(), state: 'starting', from: 'claude:001' }
      for (const [onStart, state] of [
        ['process.exit(1)', 'failed'],
        ['process.exit(0)', 'done'],
      ] as const) {
        await h.write(`.local/state/sideby/handoff/asks/${ask}.json`, JSON.stringify(starting))
        await fakeHost(h, 'claude', { onStart })
        const off = await createRuntime({ env: rt.env, builtins })
        const settings = off.handoffSettings()
        off.handoffSettings = () => ({ ...settings, auto: false })
        const code = await runWithHandoff(off, 'claude:002', args, { err: () => {}, stdin: pipe() }, { wake })
        assert.equal(code, state === 'failed' ? 1 : 0)
        assert.equal((await readJsonFile<OutcomeFile>(at))?.state, state)
      }
      await fakeHost(h, 'claude', { onStart: LIMIT.split('process.stdout')[0]! })
      const env = { ...rt.env, DROP_SETTINGS: '1' }
      const again = await createRuntime({ env, builtins })
      await runWithHandoff(again, 'claude:002', args, { err: () => {}, stdin: pipe() }, { wake })
      assert.equal((await readChatMark(rt.paths.stateDir, chat))?.pending?.started, true)
      const dir = (await readHostLog(h, 'claude')).at(-1)!.env.SIDEBY_HANDOFF_DIR!
      const seen = JSON.parse(await readFile(join(dir, 'seen.json'), 'utf8'))
      assert.equal('fastMode' in seen, false, 'what a Plugin took out stays out')
    })
  })

  it('does not take a Chat for idle that has not said the first word of its answer', async () => {
    await withFakeHome(async (h) => {
      const ask = 'abc-12345679'
      await h.write(
        `.local/state/sideby/handoff/asks/${ask}.json`,
        JSON.stringify({ id: ask, at: new Date().toISOString(), state: 'requested', from: 'claude:001' }),
      )
      const asked = `
const body = { runId: process.env.SIDEBY_HANDOFF_RUN, id: '${ask}', at: new Date().toISOString(), trigger: 'manual', sessionId: '${ID}' }
fs.writeFileSync(path.join(process.env.SIDEBY_HANDOFF_DIR, 'request.json'), JSON.stringify(body))
setTimeout(() => process.exit(0), 3500)`
      await fakeHost(h, 'claude', { sleep: 20, onStart: asked })
      const rt = await setup(h, ['001', '002'])
      let looks = 0
      const statusNow = async () => {
        looks++
        return 'busy'
      }
      const args = [...STREAM, `--session-id=${ID}`]
      await runWithHandoff(rt, 'claude:001', args, { err: () => {}, stdin: pipe() }, { statusNow })
      assert.ok(looks > 0)
      assert.ok((await readHostLog(h, 'claude')).every((r) => !r.signal))
    })
  })

  it('leaves a session alone that works again while sideby picks', async () => {
    await withFakeHome(async (h) => {
      const again = LIMIT.replace('"is_error":true', '"is_error":false')
      await fakeHost(h, 'claude', { onStart: `${again}\nsetTimeout(() => process.exit(0), 1500)`, sleep: 5 })
      const rt = await setup(h, ['001', '002'])
      const args = [...STREAM, `--session-id=${ID}`]
      await runWithHandoff(rt, 'claude:001', args, { err: () => {}, stdin: pipe() })
      assert.ok((await readHostLog(h, 'claude')).every((r) => !r.signal))
      assert.equal(await routeOrcaChat(rt, args), null)
    })
  })

  it('never goes on in a paid Account the user did not allow', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude', { sleep: 20, onStart: LIMIT })
      const rt = await setup(h, ['001', '002'])
      const args = [...STREAM, `--session-id=${ID}`]
      const wake = async () => true
      await runWithHandoff(rt, 'claude:001', args, { err: () => {}, stdin: pipe() }, { wake })
      await h.write('.claude-002/proxy.env', 'ANTHROPIC_BASE_URL=http://127.0.0.1:1\n')
      await chmod(h.path('.claude-002/proxy.env'), 0o600)
      const again = await createRuntime({ env: rt.env, builtins })
      assert.equal(await routeOrcaChat(again, args), null)
      const chat = orcaClaudeChat(rt.env, args)!
      const { pending: _, ...done } = (await readChatMark(rt.paths.stateDir, chat))!
      await writeChatMark(rt.paths.stateDir, chat, done)
      assert.equal(await routeOrcaChat(again, args), null, 'nor after a turn there')
      const named = { to: 'claude:002', manual: true, chat: true }
      const d = await again.handoffDecision(await again.resolve('claude:001'), [], named)
      assert.equal(d.kind, 'none', 'nor when it was named')
      const handoff = (api: boolean, auto = true) =>
        h.write('.config/sideby/config.json', JSON.stringify({ handoff: { auto, sameFamily: true, api } }))
      const picks = async () =>
        (await again.handoffDecision(await again.resolve('claude:001'), [], { chat: true })).kind
      await handoff(true)
      assert.equal(await picks(), 'pick')
      await handoff(false)
      assert.equal(await picks(), 'none', 'nor once the user takes the permission back while it runs')
      await handoff(true, false)
      assert.equal(await picks(), 'none', 'nor once Auto Handoff is off')
      const origin = await again.resolve('claude:001')
      const dir = h.path('plan')
      await mkdir(dir)
      const run = { runId: 'r1', brief: '/b.md', agentBrief: true, chat: {} }
      await planWriter(again, origin, [], dir, run).write('never')
      const plan = JSON.parse(await readFile(join(dir, 'plan.json'), 'utf8'))
      assert.equal(plan.decision, 'none', 'and no session is told to stop for it')
      await handoff(false)
      const during = {
        // WHY: read after the candidates are known: another check reads a changed config meanwhile.
        get picks() {
          again.config.handoff = { auto: true, sameFamily: true, api: true }
          return undefined
        },
      }
      const one = await again.handoffDecision(origin, [], during)
      assert.equal(one.kind, 'none', 'nor when the rules change in the middle of one decision')
    })
  })

  it('goes on when the session runs out again right after it recovered', async () => {
    await withFakeHome(async (h) => {
      const twice = `
const ready = path.join(process.env.SIDEBY_HANDOFF_DIR, 'ready.json')
const out = (ms) => fs.writeFileSync(ready, JSON.stringify({ runId: process.env.SIDEBY_HANDOFF_RUN, at: new Date(Date.now() + ms).toISOString(), trigger: 'limit', sessionId: '${ID}' }))
process.stdout.write('{"type":"assistant"}\\n')
setTimeout(() => out(0), 50)
setTimeout(() => { out(300); process.stdout.write('{"type":"result","is_error":false}\\n{"type":"user"}\\n') }, 500)
setTimeout(() => process.stdout.write('{"is_error":true,"type":"result"}\\n'), 1000)
`
      await fakeHost(h, 'claude', { sleep: 5, onStart: twice })
      const rt = await setup(h, ['001', '002'])
      let woken = 0
      const wake = async () => {
        woken++
        return true
      }
      const args = [...STREAM, `--session-id=${ID}`]
      await runWithHandoff(rt, 'claude:001', args, { err: () => {}, stdin: pipe() }, { wake })
      assert.equal(woken, 1)
    })
  })

  it('opened in an Account whose login is gone, starts in the next one, and stays there only until a new sign-in', async () => {
    await withFakeHome(async (h) => {
      const none = `process.stdout.write('{"type":"control_response","response":{"subtype":"success","response":{"account":{"tokenSource":"none"}}}}\\n')`
      await fakeHost(h, 'claude', { onStart: none })
      const rt = await setup(h, ['001', '002'])
      for (const a of ['001', '002'])
        await h.write(`.claude-${a}/.claude.json`, '{"oauthAccount":{"emailAddress":"me@example.com"}}')
      const before = await snapshot(h.path('.claude-001'))
      const args = [...STREAM, `--session-id=${ID}`]
      const run = () => runWithHandoff(rt, 'claude:001', args, { err: () => {}, stdin: pipe() })
      // WHY: Orca ends a start that says so and tries once more; that second start must not end the same way (ADR-0158).
      await run()
      await run()
      const starts = await readHostLog(h, 'claude')
      assert.deepEqual(
        starts.map((r) => r.env.CLAUDE_CONFIG_DIR),
        [h.path('.claude-001'), h.path('.claude-002')],
      )
      const mark = await readChatMark(rt.paths.stateDir, { orcaSessionId: 'chat-1', sessionId: ID })
      assert.equal(mark?.account, 'claude:002')
      assert.equal(mark?.pending, undefined, 'a Chat without a turn has nothing to hand over')
      assert.deepEqual(diffSnapshots(before, await snapshot(h.path('.claude-001'))), [])
      const account = await rt.resolve('claude:001')
      assert.equal((await rt.loginProblem(account))?.kind, 'expired')
      const at = new Date(Date.now() + 1000).toISOString()
      await h.write('.local/state/sideby/login/claude/001.json', JSON.stringify({ signedInAt: at }))
      const d = await rt.handoffDecision(await rt.resolve('claude:002'), [], {
        chat: true,
        loginLost: true,
      })
      assert.equal(d.kind === 'pick' && d.ref, 'claude:001', 'signed in again: it takes part at once')
      await rt.loginLost(account, new Date(Date.now() - 60_000))
      assert.ok((await rt.loginProblem(account))?.signedInAt, 'an older failure does not outdate the sign-in')
      await rt.loginLost(account, new Date(Date.now() + 5000))
      assert.equal((await rt.loginProblem(account))?.signedInAt, undefined, 'a new one does')
    })
  })

  it('opened in an Account that is signed out, starts in the next one, and says so to who asked for it', async () => {
    for (const pending of [false, true])
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude', { sleep: 1 })
        const rt = await setup(h, ['001', '002'])
        await h.write('.claude-001/.claude.json', '{}')
        const out = join(outcomesDir(rt.paths.stateDir), 'a1b2c3d4-e5f60718.json')
        if (pending) {
          const body = {
            id: 'a1b2c3d4-e5f60718',
            at: new Date().toISOString(),
            state: 'starting',
            to: 'claude:001',
          }
          await h.write(relative(h.home, out), JSON.stringify({ ...body, from: 'claude:003', sessionId: ID }))
          await writeChatMark(
            rt.paths.stateDir,
            { orcaSessionId: 'chat-1', sessionId: ID },
            {
              version: 1,
              sessionId: ID,
              account: 'claude:001',
              chain: 'c1',
              cwd: process.cwd(),
              pending: {
                from: 'claude:003',
                brief: '/tmp/b.md',
                trigger: 'manual',
                ask: 'a1b2c3d4-e5f60718',
              },
            },
          )
        }
        await runWithHandoff(rt, 'claude:001', [...STREAM, `--session-id=${ID}`], {
          err: () => {},
          stdin: pipe(),
        })
        const dirs = (await readHostLog(h, 'claude')).map((r) => r.env.CLAUDE_CONFIG_DIR)
        assert.deepEqual(dirs, [h.path('.claude-002')])
        const said = await readJsonFile<OutcomeFile>(out)
        if (pending) assert.deepEqual([said?.state, said?.to], ['done', 'claude:002'])
      })
  })

  it('goes on in the next Account when the login ends during a turn', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude', { sleep: 20, onStart: LIMIT.replace("'limit'", "'login'") })
      const rt = await setup(h, ['001', '002'])
      await h.write('.claude-001/.claude.json', '{"oauthAccount":{"emailAddress":"me@example.com"}}')
      let text = ''
      const wake = async (_e: unknown, _c: unknown, t: string) => {
        text = t
        return true
      }
      const args = [...STREAM, `--session-id=${ID}`]
      await runWithHandoff(rt, 'claude:001', args, { err: () => {}, stdin: pipe() }, { wake })
      assert.match(text, /its sign-in expired/)
      assert.match(text, /sideby login claude:001/, 'the user is told how to sign in again')
      assert.equal((await routeOrcaChat(rt, args))?.ref, 'claude:002')
    })
  })

  it('is only the Chat Orca itself starts, not a Claude Code a tool in it runs', () => {
    const env = { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-1' }
    const args = [...STREAM, `--resume=${ID}`]
    assert.deepEqual(orcaClaudeChat(env, args), { orcaSessionId: 'chat-1', sessionId: ID })
    assert.equal(orcaClaudeChat({ ...env, CLAUDECODE: '1' }, args), null)
    assert.equal(orcaClaudeChat(env, ['-p', ...args]), null)
    assert.equal(orcaClaudeChat({}, args), null)
  })
})
