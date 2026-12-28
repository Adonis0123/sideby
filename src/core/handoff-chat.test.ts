// ADR-0157: Auto Handoff in an Orca Claude Chat, with fake Hosts: the used-up Host is ended after its turn, the Chat
// goes on in the next Account under the same session id, and no Account folder is written by sideby.
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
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
import { routeOrcaChat, turnWatcher } from './handoff-chat.ts'
import { orcaClaudeChat, readChatMark, writeChatMark } from './handoff-chat-mark.ts'
import { runWithHandoff } from './handoff-run.ts'

const ID = '11111111-2222-4333-8444-555555555555'
const STREAM = [
  '--output-format',
  'stream-json',
  '--input-format',
  'stream-json',
  '--settings={"fastMode":false}',
]
const builtins = [{ plugin: claudePlugin, version: '0.1.0', description: '', defaultEnabled: true }]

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
      const wake = async (_env: unknown, chat: { orcaSessionId: string }, text: string) => {
        woken.push(chat.orcaSessionId, text)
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
      assert.match(woken[1]!, /handed over from claude:001 .*Read .*1-claude-001\.md/)
      // WHY: Claude Code reads only the last `--settings`, so Orca's and sideby's must share one.
      const argv = log[0]!.argv
      assert.equal(argv.filter((a) => a.startsWith('--settings')).length, 1)
      const seen = JSON.parse(await readFile(join(log[0]!.env.SIDEBY_HANDOFF_DIR!, 'seen.json'), 'utf8'))
      assert.equal(seen.fastMode, false)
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

  it('is only the Chat Orca itself starts, not a Claude Code a tool in it runs', () => {
    const env = { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-1' }
    const args = [...STREAM, `--resume=${ID}`]
    assert.deepEqual(orcaClaudeChat(env, args), { orcaSessionId: 'chat-1', sessionId: ID })
    assert.equal(orcaClaudeChat({ ...env, CLAUDECODE: '1' }, args), null)
    assert.equal(orcaClaudeChat(env, ['-p', ...args]), null)
    assert.equal(orcaClaudeChat({}, args), null)
  })
})
