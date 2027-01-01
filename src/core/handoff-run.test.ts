import assert from 'node:assert/strict'
import { chmod, mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { type FakeHome, fakeHost, readHostLog, withFakeHome } from '../../testing/index.ts'
import { claudePlugin } from '../families/claude/index.ts'
import { cacheStateDir, writeQuotaCache } from '../families/claude/quota-cache.ts'
import { codexPlugin } from '../families/codex/index.ts'
import { firstPrompt } from '../handoff/messages.ts'
import { createRuntime } from '../runtime.ts'
import {
  type ChainFile,
  chainDir,
  ensureChainDir,
  FILES,
  HANDOFF_ENV,
  type OutcomeFile,
  outcomesDir,
  readJsonFile,
  requestHandoff,
  type WaitingFile,
  writeJsonFile,
} from './handoff-chain.ts'
import { readyDecision, runWithHandoff, startFailedBy } from './handoff-run.ts'
import { isHandoffBoilerplatePrompt } from './handoff-title.ts'

const builtins = [claudePlugin, codexPlugin].map((plugin) => ({
  plugin,
  version: '0.1.0',
  description: '',
  defaultEnabled: true,
}))

/**
 * The hook's job, done by the fake Host on its first run: mark the run ready, then wait to be ended.
 * WHY: written through a rename like the real hook's; a half-written file read on the watch event waits a poll (1 s).
 */
const READY_ON_FIRST_RUN = `
if (process.argv.includes('--')) process.exit(0)
if (process.env.SIDEBY_HANDOFF_DIR) {
  const readyTmp = path.join(process.env.SIDEBY_HANDOFF_DIR, 'ready.json.tmp')
  fs.writeFileSync(readyTmp,
    JSON.stringify({ runId: process.env.SIDEBY_HANDOFF_RUN, at: new Date().toISOString(), trigger: 'manual', sessionId: 's1' }))
  fs.renameSync(readyTmp, path.join(process.env.SIDEBY_HANDOFF_DIR, 'ready.json'))
}
`

const SEEN_SETTINGS = `
const at = process.argv.indexOf('--settings')
if (at !== -1 && process.env.SIDEBY_HANDOFF_DIR)
  fs.appendFileSync(path.join(process.env.SIDEBY_HANDOFF_DIR, 'seen.jsonl'),
    JSON.stringify({ file: process.argv[at + 1], settings: JSON.parse(fs.readFileSync(process.argv[at + 1], 'utf8')) }) + '\\n')
`

async function setup(h: FakeHome, handoff: object, accounts = ['001', '002']) {
  for (const a of accounts) await h.write(`.claude-${a}/projects/.keep`, '')
  await h.write(
    '.config/sideby/config.json',
    JSON.stringify({
      aliases: { cc001: 'claude:001' },
      handoff,
      quota: { check: { claude: false, codex: false } },
    }),
  )
  await writeFile(join(h.bin, 'sideby'), '#!/bin/sh\necho ok\n')
  await chmod(join(h.bin, 'sideby'), 0o755)
  return createRuntime({ env: h.env, builtins })
}

function terminal(): PassThrough & { isTTY: boolean; setRawMode: () => void } {
  return Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} })
}

/**
 * The fake Host ends on its own as soon as sideby has acted: once `file` in the chain directory is there, or gone.
 * WHY: a fixed sleep either slows every run or, on a busy machine, ends the Host before sideby decided.
 */
const endOnce = (file: string, state: 'there' | 'gone') => `
const endFile = path.join(process.env.SIDEBY_HANDOFF_DIR || '.', ${JSON.stringify(file)})
setInterval(() => { if (fs.existsSync(endFile) === ${state === 'there'}) process.exit(0) }, 10)
`

const LIMIT_ON_FIRST_RUN = READY_ON_FIRST_RUN.replace("trigger: 'manual'", "trigger: 'limit'")

async function fullSoon(h: FakeHome) {
  await writeQuotaCache(cacheStateDir(h.env), '001', {
    version: 1,
    observedAt: new Date().toISOString(),
    windows: [
      {
        label: '5h',
        windowMinutes: 300,
        usedPercent: 100,
        resetsAt: new Date(Date.now() + 20 * 60_000).toISOString(),
      },
    ],
  })
}

async function waitFor<T>(get: () => Promise<T | null>): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const v = await get()
    if (v) return v
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('timed out')
}

describe('runWithHandoff', () => {
  it('at the limit, keeps the session waiting; `handoff ready` typed meanwhile moves on at once', async () => {
    {
      const c = 'reset soon'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude', { sleep: 20, onStart: LIMIT_ON_FIRST_RUN })
        await fullSoon(h)
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
        const lines: string[] = []
        const run = runWithHandoff(rt, 'cc001', [], { err: (l) => lines.push(l), stdin: terminal() })
        const root = join(rt.paths.stateDir, 'handoffs')
        const dir = join(root, (await waitFor(async () => (await readdir(root).catch(() => []))[0] ?? null))!)
        const waiting = await waitFor(() => readJsonFile<WaitingFile>(join(dir, FILES.waiting)))
        assert.ok(Date.parse(waiting.until) > Date.now(), c)
        const asked = await requestHandoff({ SIDEBY_HANDOFF_RUN: waiting.runId, SIDEBY_HANDOFF_DIR: dir })
        assert.equal(asked?.now, true, c)
        assert.equal(await run, 0, c)
        const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
        assert.equal(starts.length, 2, c)
        assert.equal(starts[1]!.env.CLAUDE_CONFIG_DIR, h.path('.claude-002'), c)
        assert.match(starts[1]!.argv.at(-1)!, /because the user asked to hand over/, c)
        assert.ok(
          lines.some((l) => /handing over from claude:001 to claude:002/.test(l)),
          c,
        )
        assert.equal(await readJsonFile(join(dir, FILES.waiting)), null, c)
      })
    }
    {
      const c = 'no account to take over'
      await withFakeHome(async (h) => {
        const resetsAt = new Date(Date.now() + 3 * 60 * 60_000).toISOString()
        const atLimit = LIMIT_ON_FIRST_RUN.replace(
          "sessionId: 's1'",
          `sessionId: 's1', window: { label: '5h', usedPercent: 100, resetsAt: '${resetsAt}' }`,
        )
        await fakeHost(h, 'claude', { sleep: 20, onStart: atLimit })
        const full = (ref: string, used: number) =>
          writeQuotaCache(cacheStateDir(h.env), ref, {
            version: 1,
            observedAt: new Date().toISOString(),
            windows: [{ label: '5h', windowMinutes: 300, usedPercent: used, resetsAt }],
          })
        await full('001', 100)
        await full('002', 100)
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
        const lines: string[] = []
        const run = runWithHandoff(rt, 'cc001', [], { err: (l) => lines.push(l), stdin: terminal() })
        const root = join(rt.paths.stateDir, 'handoffs')
        const dir = join(root, (await waitFor(async () => (await readdir(root).catch(() => []))[0] ?? null))!)
        const waiting = await waitFor(() => readJsonFile<WaitingFile>(join(dir, FILES.waiting)))
        assert.equal(waiting.until, resetsAt, c)
        assert.equal(waiting.trigger, 'limit', c)
        await full('002', 10)
        const asked = await requestHandoff({ SIDEBY_HANDOFF_RUN: waiting.runId, SIDEBY_HANDOFF_DIR: dir })
        assert.equal(asked?.now, true, c)
        assert.equal(await run, 0, c)
        const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
        assert.equal(starts.length, 2, c)
        assert.equal(starts[1]!.env.CLAUDE_CONFIG_DIR, h.path('.claude-002'), c)
        assert.match(starts[1]!.argv.at(-1)!, /because the user asked to hand over/, c)
        assert.equal(await readJsonFile(join(dir, FILES.waiting)), null, c)
      })
    }
  })

  it('when nothing can take over, does not end the session, and at the threshold writes no waiting file', async () => {
    {
      const c = 'threshold'
      await withFakeHome(async (h) => {
        const atThreshold = `${READY_ON_FIRST_RUN.replace("trigger: 'manual'", "trigger: 'threshold'")}
if (process.env.SIDEBY_HANDOFF_DIR) fs.writeFileSync(path.join(process.env.SIDEBY_HANDOFF_DIR, 'started'), '{}')
`
        await fakeHost(h, 'claude', { sleep: 20, onStart: atThreshold + endOnce(FILES.request, 'there') })
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 }, ['001'])
        const lines: string[] = []
        const run = runWithHandoff(rt, 'cc001', [], { err: (l) => lines.push(l), stdin: terminal() })
        const root = join(rt.paths.stateDir, 'handoffs')
        const dir = join(root, (await waitFor(async () => (await readdir(root).catch(() => []))[0] ?? null))!)
        await waitFor(async () =>
          (await readJsonFile(join(dir, 'chain.json'))) &&
          (await readJsonFile(join(dir, 'started'))) &&
          !(await readJsonFile(join(dir, FILES.ready)))
            ? true
            : null,
        )
        assert.equal(await readJsonFile(join(dir, FILES.waiting)), null, c)
        const runId = (await readHostLog(h, 'claude')).find((r) => r.argv)!.env.SIDEBY_HANDOFF_RUN!
        const asked = await requestHandoff({ SIDEBY_HANDOFF_RUN: runId, SIDEBY_HANDOFF_DIR: dir })
        assert.equal(asked?.now, false, c)
        assert.equal(await run, 0, c)
        assert.equal((await readHostLog(h, 'claude')).filter((r) => r.argv).length, 1, c)
        assert.ok(
          lines.some((l) => /claude:001 did not hand over/.test(l)),
          c,
        )
      })
    }
    {
      const c = 'ready'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude', { sleep: 20, onStart: READY_ON_FIRST_RUN + endOnce(FILES.ready, 'gone') })
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 }, ['001'])
        const lines: string[] = []
        await runWithHandoff(rt, 'cc001', [], { err: (l) => lines.push(l), stdin: terminal() })
        const log = await readHostLog(h, 'claude')
        assert.deepEqual(
          log.filter((r) => r.signal),
          [],
          c,
        )
        assert.ok(
          lines.some((l) => /did not hand over/.test(l)),
          c,
        )
      })
    }
  })

  it('at the limit, waits when the fullest window resets soon and Claude continues by itself at the reset', async () => {
    {
      const c = 'says why once the session ends'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude', { sleep: 20, onStart: LIMIT_ON_FIRST_RUN + endOnce(FILES.ready, 'gone') })
        await fullSoon(h)
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
        const lines: string[] = []
        assert.equal(
          await runWithHandoff(rt, 'cc001', [], { err: (l) => lines.push(l), stdin: terminal() }),
          0,
          c,
        )
        assert.equal((await readHostLog(h, 'claude')).filter((r) => r.argv).length, 1, c)
        assert.ok(
          lines.some((l) => /claude:001 did not hand over: .*waiting beats moving on/.test(l)),
          c,
        )
      })
    }
    {
      const c = 'no auto-continue'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude', { sleep: 20, onStart: LIMIT_ON_FIRST_RUN })
        await fullSoon(h)
        await h.write('.claude-001/settings.json', '{"autoContinueAtUsageLimit": false}')
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
        assert.equal(await runWithHandoff(rt, 'cc001', [], { err: () => {}, stdin: terminal() }), 0, c)
        const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
        assert.equal(starts[1]?.env.CLAUDE_CONFIG_DIR, h.path('.claude-002'), c)
        assert.match(starts[1]!.argv.at(-1)!, /because its quota ran out/, c)
        // ADR-0121: Session History tells this prompt from what a person typed, also with the task's title before it.
        assert.equal(isHandoffBoilerplatePrompt(starts[1]!.argv.at(-1)!), true, c)
        const titled = firstPrompt('claude:001', '/b.md', 'limit', { taskTitle: '登录页收尾' })
        assert.equal(isHandoffBoilerplatePrompt(titled), true, c)
        assert.match(starts[1]!.argv.at(-1)!, /check the working tree, git history and any remote state/, c)
        assert.match(starts[1]!.argv.at(-1)!, /do not repeat one that already happened/, c)
        assert.match(starts[1]!.argv.at(-1)!, /in the language the brief names or quotes them in\.$/, c)
      })
    }
    {
      const c = 'plan says wait'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude')
        const resetsAt = new Date(Date.now() + 20 * 60_000).toISOString()
        await writeQuotaCache(cacheStateDir(h.env), '001', {
          version: 1,
          observedAt: new Date().toISOString(),
          windows: [{ label: '5h', windowMinutes: 300, usedPercent: 90, resetsAt }],
        })
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
        await runWithHandoff(rt, 'cc001', [], { err: () => {}, stdin: terminal() })
        const root = join(rt.paths.stateDir, 'handoffs')
        const [dir] = await readdir(root)
        const plan = JSON.parse(await readFile(join(root, dir!, 'plan.json'), 'utf8'))
        assert.equal(plan.decision, 'wait', c)
      })
    }
  })

  it('starts the Host before any Host is asked for its Quota, with a plan already there', async () => {
    await withFakeHome(async (h) => {
      // WHY: the question answers only once the session runs; a session that waits for the answer comes too late for it.
      const onStart = `
const mark = (n) => path.join(${JSON.stringify(h.bin)}, n)
const until = (n, then) => setInterval(() => { if (fs.existsSync(mark(n))) { then(); process.exit(0) } }, 10)
if (process.argv[2] === '-p') {
  setTimeout(() => process.exit(0), 900)
  until('session', () => fs.writeFileSync(mark('asked-after'), ''))
} else {
  if (fs.existsSync(path.join(process.env.SIDEBY_HANDOFF_DIR, 'plan.json'))) fs.writeFileSync(mark('planned'), '')
  fs.writeFileSync(mark('session'), '')
  until('asked-after', () => {})
}
`
      await fakeHost(h, 'claude', { quota: true, sleep: 5, onStart })
      await setup(h, {}, ['001'])
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({ aliases: { cc001: 'claude:001' }, handoff: { auto: true, sameFamily: true } }),
      )
      const rt = await createRuntime({ env: h.env, builtins: builtins.slice(0, 1) })
      assert.equal(await runWithHandoff(rt, 'cc001', [], { err: () => {}, stdin: terminal() }), 0)
      const marks = await readdir(h.bin)
      assert.ok(marks.includes('asked-after'), 'the Quota question was still open when the session started')
      assert.ok(marks.includes('planned'), 'plan.json was there when the session started')
    })
  })

  it('picks the next Account only after a refresh still under way has ended', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude', { sleep: 20, onStart: READY_ON_FIRST_RUN })
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      const order: string[] = []
      const slow: typeof rt = {
        ...rt,
        handoffDecision: async (origin, used, opts) => {
          const refresh = opts?.ahead && opts.fetch === 'wait'
          if (refresh) await new Promise((r) => setTimeout(r, 600))
          order.push(refresh ? 'refreshed' : opts?.ahead ? 'planned' : 'picked')
          return rt.handoffDecision(origin, used, opts)
        },
      }
      assert.equal(await runWithHandoff(slow, 'cc001', [], { err: () => {}, stdin: terminal() }), 0)
      assert.deepEqual(order.slice(0, 3), ['planned', 'refreshed', 'picked'])
    })
  })

  it('ends the ready Host and starts the next Account with the Brief path after --, and keeps sideby’s options before the user’s own --', async () => {
    {
      const c = 'hand over'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude', { sleep: 20, onStart: READY_ON_FIRST_RUN })
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
        const lines: string[] = []
        const code = await runWithHandoff(rt, 'cc001', ['--model', 'opus'], {
          err: (l) => lines.push(l),
          stdin: terminal(),
        })
        assert.equal(code, 0, c)
        const log = await readHostLog(h, 'claude')
        const starts = log.filter((r) => r.argv)
        assert.equal(starts.length, 2, c)
        assert.deepEqual(
          log.filter((r) => r.signal).map((r) => r.signal),
          ['SIGTERM'],
          c,
        )
        const [one, two] = starts as [(typeof starts)[0], (typeof starts)[0]]
        assert.ok(one.env.SIDEBY_HANDOFF_RUN, c)
        assert.ok(one.argv.includes('--settings'), c)
        assert.equal(two.env.CLAUDE_CONFIG_DIR, h.path('.claude-002'), c)
        assert.ok(two.env.SIDEBY_HANDOFF_RUN && two.env.SIDEBY_HANDOFF_RUN !== one.env.SIDEBY_HANDOFF_RUN, c)
        assert.equal(two.env.SIDEBY_HANDOFF_DIR, one.env.SIDEBY_HANDOFF_DIR, c)
        assert.deepEqual(two.argv.slice(0, 2), ['--model', 'opus'], c)
        const dashes = two.argv.indexOf('--')
        assert.match(two.argv[dashes + 1]!, /handed over from claude:001.*Read .*1-claude-001\.md/, c)
        assert.ok(!two.argv.includes('--add-dir'), c)
        assert.ok(
          lines.some((l) => /handing over from claude:001 to claude:002/.test(l)),
          c,
        )
      })
    }
    {
      const c = 'user gives --'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude')
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
        await runWithHandoff(rt, 'cc001', ['--model', 'opus', '--', 'fix the tests'], {
          err: () => {},
          stdin: terminal(),
        })
        const argv = (await readHostLog(h, 'claude')).find((r) => r.argv)!.argv
        const dashes = argv.indexOf('--')
        assert.ok(argv.indexOf('--settings') < dashes, c)
        assert.deepEqual(argv.slice(dashes), ['--', 'fix the tests'], c)
      })
    }
  })

  it('starts the next Account with its config arguments as they are now, not as they were when the chain began', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude', { sleep: 20, onStart: READY_ON_FIRST_RUN })
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({
          aliases: { cc001: 'claude:001' },
          accounts: { 'claude:002': { args: ['--dangerously-skip-permissions'] } },
          handoff: { auto: true, sameFamily: true, countdownSeconds: 0 },
        }),
      )
      const code = await runWithHandoff(rt, 'cc001', [], { err: () => {}, stdin: terminal() })
      assert.equal(code, 0)
      const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
      assert.equal(starts.length, 2)
      assert.ok(!starts[0]!.argv.includes('--dangerously-skip-permissions'))
      assert.ok(starts[1]!.argv.includes('--dangerously-skip-permissions'))
    })
  })

  for (const permissions of ['checked', 'account'] as const)
    it(`an AI Task with ask.permissions ${permissions} starts every Account it hands over to the same way (ADR-0070)`, async () => {
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude', { sleep: 20, onStart: READY_ON_FIRST_RUN })
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
        const bypass = { args: ['--dangerously-skip-permissions'] }
        await h.write(
          '.config/sideby/config.json',
          JSON.stringify({
            aliases: { cc001: 'claude:001' },
            accounts: { 'claude:001': bypass, 'claude:002': bypass },
            handoff: { auto: true, sameFamily: true, countdownSeconds: 0 },
            ...(permissions === 'account' ? { ask: { permissions } } : {}),
          }),
        )
        const io = { err: () => {}, stdin: terminal() }
        const code = await runWithHandoff(rt, 'cc001', ['hi'], io, { aiTask: true })
        assert.equal(code, 0)
        const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
        assert.equal(starts.length, 2)
        for (const s of starts) {
          const before = s.argv.includes('--') ? s.argv.slice(0, s.argv.indexOf('--')) : s.argv
          assert.equal(before.includes('--dangerously-skip-permissions'), permissions === 'account')
          assert.equal(before.join(' ').includes('--permission-mode auto'), permissions === 'checked')
        }
      })
    })

  it('hands over to the account a manual request names, not the first in line', async () => {
    await withFakeHome(async (h) => {
      const toThree = READY_ON_FIRST_RUN.replace("sessionId: 's1'", "sessionId: 's1', to: 'claude:003'")
      await fakeHost(h, 'claude', { sleep: 20, onStart: toThree })
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 }, ['001', '002', '003'])
      const code = await runWithHandoff(rt, 'cc001', [], { err: () => {}, stdin: terminal() })
      assert.equal(code, 0)
      const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
      assert.equal(starts.length, 2)
      assert.equal(starts[1]!.env.CLAUDE_CONFIG_DIR, h.path('.claude-003'))
      assert.match(starts[1]!.argv.at(-1)!, /because the user asked to hand over/)
      const plan = JSON.parse(await readFile(join(starts[1]!.env.SIDEBY_HANDOFF_DIR!, 'plan.json'), 'utf8'))
      assert.equal(plan.acceptsTo, true)
    })
  })

  it('lets every Claude session of a chain write the chain directory through one --settings file, and --add-dir only where an Account gives its own', async () => {
    {
      const c = 'sideby settings file'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude', { sleep: 20, onStart: SEEN_SETTINGS + READY_ON_FIRST_RUN })
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
        assert.equal(await runWithHandoff(rt, 'cc001', [], { err: () => {}, stdin: terminal() }), 0, c)
        const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
        assert.equal(starts.length, 2, c)
        const dir = starts[0]!.env.SIDEBY_HANDOFF_DIR!
        for (const s of starts) assert.ok(!s.argv.includes('--add-dir'), c)
        const lines = (await readFile(join(dir, 'seen.jsonl'), 'utf8')).trim().split('\n')
        assert.equal(lines.length, 2, c)
        for (const line of lines) {
          const { file, settings } = JSON.parse(line)
          assert.ok(settings.permissions.additionalDirectories.includes(dir), c)
          assert.ok(settings.hooks.Stop, 'Auto Handoff hooks stay in the same file')
          assert.ok(
            !file.startsWith(dir),
            'the session may write the chain directory, so the file is elsewhere',
          )
          await assert.rejects(readFile(file, 'utf8'), c)
        }
      })
    }
    {
      const c = 'own --settings'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude', { sleep: 20, onStart: READY_ON_FIRST_RUN })
        const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
        await h.write('own-settings.json', '{}')
        await h.write(
          '.config/sideby/config.json',
          JSON.stringify({
            aliases: { cc001: 'claude:001' },
            accounts: { 'claude:002': { args: ['--settings', h.path('own-settings.json')] } },
            handoff: { auto: true, sameFamily: true, countdownSeconds: 0 },
          }),
        )
        assert.equal(await runWithHandoff(rt, 'cc001', [], { err: () => {}, stdin: terminal() }), 0, c)
        const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
        assert.equal(starts.length, 2, c)
        assert.ok(!starts[0]!.argv.includes('--add-dir'), c)
        const two = starts[1]!.argv
        assert.equal(two[two.indexOf('--settings') + 1], h.path('own-settings.json'), c)
        assert.equal(two[two.indexOf('--add-dir') + 1], starts[0]!.env.SIDEBY_HANDOFF_DIR, c)
      })
    }
    {
      const c = 'Network Guard hooks (spec §3.35)'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude', { onStart: SEEN_SETTINGS })
        await setup(h, {})
        await h.write(
          '.config/sideby/config.json',
          JSON.stringify({
            aliases: { cc001: 'claude:001' },
            handoff: { auto: true, sameFamily: true, countdownSeconds: 0 },
            network: { guard: true, allow: ['US'] },
          }),
        )
        const rt = await createRuntime({
          env: h.env,
          builtins,
          network: { fetcher: async () => 'ip=203.0.113.7\nloc=US\n', print: 'p' },
        })
        const handed = await runWithHandoff(rt, 'cc001', [], { err: () => {}, stdin: terminal() })
        assert.notEqual(handed, null, 'the network --settings does not read as the user’s own')
        const argv = (await readHostLog(h, 'claude')).find((r) => r.argv)!.argv
        assert.equal(argv.filter((a) => a === '--settings').length, 1, c)
        const dir = (await readHostLog(h, 'claude')).find((r) => r.argv)!.env.SIDEBY_HANDOFF_DIR!
        const seen = JSON.parse(await readFile(join(dir, 'seen.jsonl'), 'utf8'))
        assert.equal(seen.file, argv[argv.indexOf('--settings') + 1], c)
        const hooks = seen.settings.hooks
        for (const e of ['PostToolUse', 'Stop', 'UserPromptSubmit', 'PreToolUse'])
          assert.ok(hooks[e], `${c} ${e}`)
      })
    }
  })

  const ASK = 'abc-12345678'
  const ASKED = (now: boolean) =>
    READY_ON_FIRST_RUN.replace("sessionId: 's1'", `sessionId: 's1', id: '${ASK}', now: ${now}`)
  const outcome = (stateDir: string) => readJsonFile<OutcomeFile>(join(outcomesDir(stateDir), `${ASK}.json`))
  const ask = (h: FakeHome) =>
    h.write(
      `.local/state/sideby/handoff/asks/${ASK}.json`,
      JSON.stringify({ id: ASK, at: new Date().toISOString(), state: 'requested', from: 'claude:001' }),
    )

  it('leaves a session alone that got a turn or a question since the user asked, and forgets the request with it (ADR-0174)', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude', { sleep: 20, onStart: ASKED(true) + endOnce(FILES.request, 'there') })
      await ask(h)
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      const io = { err: () => {}, stdin: terminal() }
      await runWithHandoff(rt, 'cc001', [], io, { statusNow: async () => 'needs-you' })
      assert.equal(
        (await readHostLog(h, 'claude')).filter((r) => r.argv).length,
        1,
        'no other account started',
      )
      const o = await outcome(rt.paths.stateDir)
      assert.deepEqual([o?.state, o?.reason], ['refused', 'session-ended'])
    })
  })

  it('ends a session that only waits for a yes to the message sideby sent it (ADR-0174)', async () => {
    await withFakeHome(async (h) => {
      const held = ASKED(true).replace('now: true', 'now: true, held: true')
      await fakeHost(h, 'claude', { sleep: 20, onStart: held })
      await ask(h)
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      const io = { err: () => {}, stdin: terminal() }
      await runWithHandoff(rt, 'cc001', [], io, { statusNow: async () => 'needs-you' })
      assert.equal((await readHostLog(h, 'claude')).filter((r) => r.argv).length, 2)
      assert.equal((await outcome(rt.paths.stateDir))?.state, 'done')
    })
  })

  it('always leaves a moment to stay when the pick came from inside the session (ADR-0174)', async () => {
    await withFakeHome(async (h) => {
      const own = ASKED(true).replace('now: true', "now: true, to: 'claude:002', byUser: true, byAi: true")
      const once = own.replace("process.argv.includes('--')", "process.argv.includes('--resume')")
      await fakeHost(h, 'claude', {
        sleep: 20,
        onStart: `${once}\nif (process.argv.includes('--resume')) process.exit(0)`,
      })
      await ask(h)
      const rt = await setup(h, { auto: true, sameFamily: false, countdownSeconds: 0 })
      const tty = terminal()
      const err = (l: string) => {
        if (/press Enter to stay/.test(l)) tty.write('\r')
      }
      await runWithHandoff(rt, 'cc001', [], { err, stdin: tty }, { statusNow: async () => 'idle' })
      const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
      assert.deepEqual(
        starts.map((r) => r.env.CLAUDE_CONFIG_DIR),
        [h.path('.claude-001'), h.path('.claude-001')],
      )
      assert.equal((await outcome(rt.paths.stateDir))?.state, 'cancelled')
    })
  })

  it('says what to do when the Brief could not be saved after the session ended (ADR-0174)', async () => {
    await withFakeHome(async (h) => {
      const blocks = `fs.mkdirSync(path.join(process.env.SIDEBY_HANDOFF_DIR, '1-claude-001.md', 'x'), { recursive: true })\n`
      await fakeHost(h, 'claude', { sleep: 20, onStart: blocks + ASKED(true) })
      await ask(h)
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      const io = { err: () => {}, stdin: terminal() }
      await assert.rejects(runWithHandoff(rt, 'cc001', [], io, { statusNow: async () => 'idle' }))
      const o = await outcome(rt.paths.stateDir)
      assert.equal(o?.state, 'failed')
      assert.match(o?.command ?? '', /sideby run .*001.* -- --resume s1/)
      assert.equal((await readHostLog(h, 'claude')).filter((r) => r.argv).length, 1)
    })
  })

  it('takes a host that was told to end for one that did take over (ADR-0174)', () => {
    const at = Date.now()
    assert.deepEqual(
      [1, 0, 129, 130, 143].map((code) => startFailedBy(code, at)),
      [true, false, false, false, false],
    )
    assert.equal(startFailedBy(1, at - 20_000), false)
  })

  it('says that the next account could not be started, and how to go back to the right account and folder (ADR-0174)', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude', { sleep: 20, onStart: ASKED(true) })
      await ask(h)
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      const real = rt.prepareLaunch
      let starts = 0
      rt.prepareLaunch = async (...args) => {
        if (++starts > 1) throw new Error('no such program')
        return real(...args)
      }
      const io = { err: () => {}, stdin: terminal() }
      await assert.rejects(
        runWithHandoff(rt, 'cc001', [], io, { statusNow: async () => 'idle' }),
        /no such program/,
      )
      const o = await outcome(rt.paths.stateDir)
      assert.deepEqual([o?.state, o?.reason, o?.to], ['failed', 'cannot-start', 'claude:002'])
      assert.match(o!.command!, /^cd .+ && sideby run claude:001 -- --resume s1$/)
    })
  })

  it('does nothing when Auto Handoff is off, stdin is not a terminal, the run is headless or sideby on PATH lacks the hook entry', async () => {
    {
      const c = 'headless or old sideby'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude')
        const rt = await setup(h, { auto: true, sameFamily: true })
        const lines: string[] = []
        assert.equal(
          await runWithHandoff(rt, 'cc001', ['-p', 'hi'], { err: (l) => lines.push(l), stdin: terminal() }),
          null,
          c,
        )
        assert.equal(lines.length, 0, c)
        await writeFile(join(h.bin, 'sideby'), '#!/bin/sh\nexit 2\n')
        assert.equal(
          await runWithHandoff(rt, 'cc001', [], { err: (l) => lines.push(l), stdin: terminal() }),
          null,
          c,
        )
        assert.ok(
          lines.some((l) => /older than this one/.test(l)),
          c,
        )
      })
    }
    {
      const c = 'off or not a terminal'
      await withFakeHome(async (h) => {
        await fakeHost(h, 'claude')
        const off = await setup(h, { auto: false })
        assert.equal(await runWithHandoff(off, 'cc001', [], { err: () => {}, stdin: terminal() }), null, c)
        const on = await setup(h, { auto: true })
        assert.equal(
          await runWithHandoff(on, 'cc001', [], {
            err: () => {},
            stdin: Object.assign(new PassThrough(), { isTTY: false }),
          }),
          null,
          c,
        )
        assert.deepEqual(await readHostLog(h, 'claude'), [], c)
      })
    }
  })

  it('leaves a Host that will not exit running and starts nothing else', async () => {
    await withFakeHome(async (h) => {
      // WHY: it outlives the 100 ms grace by a margin, then exits on its own instead of running out its 10 s sleep.
      const stubborn = `${READY_ON_FIRST_RUN}\nprocess.removeAllListeners('SIGTERM'); process.on('SIGTERM', () => setTimeout(() => process.exit(0), 400))`
      await fakeHost(h, 'claude', { sleep: 10, onStart: stubborn })
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      const lines: string[] = []
      const code = await runWithHandoff(
        rt,
        'cc001',
        [],
        { err: (l) => lines.push(l), stdin: terminal() },
        { exitGraceMs: 100 },
      )
      assert.equal(code, 0)
      assert.equal((await readHostLog(h, 'claude')).filter((r) => r.argv).length, 1)
      assert.ok(lines.some((l) => /did not exit within/.test(l)))
    })
  })

  it('stays when the countdown is cancelled: resumes the session in the same account, without hooks', async () => {
    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude', {
        sleep: 20,
        onStart: `${READY_ON_FIRST_RUN.replace("process.argv.includes('--')", "process.argv.includes('--resume')")}`,
      })
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 5 })
      const tty = terminal()
      const lines: string[] = []
      const run = runWithHandoff(rt, 'cc001', [], {
        err: (l) => {
          lines.push(l)
          if (/press Enter to stay/.test(l)) tty.write('\r')
        },
        stdin: tty,
      })
      assert.equal(await run, 0)
      const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
      assert.equal(starts.length, 2)
      assert.equal(starts[1]!.env.CLAUDE_CONFIG_DIR, h.path('.claude-001'))
      assert.deepEqual(starts[1]!.argv.slice(-2), ['--resume', 's1'])
      assert.equal(starts[1]!.env.SIDEBY_HANDOFF_RUN, undefined)
    })
  })

  it('persists the chain title in chain.json, passes --name to Claude and Task prefix to Codex without leaking secrets (ADR-0121)', async () => {
    await withFakeHome(async (h) => {
      const transcript = await h.write(
        '.claude-001/projects/-work/s1.jsonl',
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'Fix billing retry' })}\n`,
      )
      await fakeHost(h, 'claude', {
        sleep: 20,
        onStart: `
if (process.argv.includes('--')) process.exit(0)
const dir = process.env.SIDEBY_HANDOFF_DIR
if (dir) {
  const readyTmp = path.join(dir, 'ready.json.tmp')
  fs.writeFileSync(readyTmp, JSON.stringify({
    runId: process.env.SIDEBY_HANDOFF_RUN,
    at: new Date().toISOString(),
    trigger: 'manual',
    sessionId: 's1',
    transcriptPath: ${JSON.stringify(transcript)},
  }))
  fs.renameSync(readyTmp, path.join(dir, 'ready.json'))
}
`,
      })
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      const code = await runWithHandoff(rt, 'cc001', [], { err: () => {}, stdin: terminal() })
      assert.equal(code, 0)
      const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
      assert.equal(starts.length, 2)
      const hop2Args = starts[1]!.argv!
      const nameIdx = hop2Args.indexOf('--name')
      assert.ok(nameIdx !== -1 && nameIdx < hop2Args.indexOf('--'), `expected --name before --: ${hop2Args}`)
      assert.equal(hop2Args[nameIdx + 1], 'Fix billing retry')
      assert.doesNotMatch(hop2Args[hop2Args.length - 1]!, /^Task:/)
      const chains = await readdir(join(rt.paths.stateDir, 'handoffs'))
      const chain = await readJsonFile<ChainFile>(
        join(rt.paths.stateDir, 'handoffs', chains[0]!, FILES.chain),
      )
      assert.equal(chain?.title, 'Fix billing retry')
    })

    await withFakeHome(async (h) => {
      await fakeHost(h, 'claude', {
        sleep: 20,
        onStart: `
const dir = process.env.SIDEBY_HANDOFF_DIR
if (dir) {
  fs.writeFileSync(path.join(dir, '1-claude-001.md'), '# Migrate queue worker\\n\\nDone\\n<!-- handoff brief complete -->\\n')
  const readyTmp = path.join(dir, 'ready.json.tmp')
  fs.writeFileSync(readyTmp, JSON.stringify({
    runId: process.env.SIDEBY_HANDOFF_RUN,
    at: new Date().toISOString(),
    trigger: 'manual',
    brief: path.join(dir, '1-claude-001.md'),
    briefSource: 'agent',
    sessionId: 's1',
  }))
  fs.renameSync(readyTmp, path.join(dir, 'ready.json'))
}
`,
      })
      await fakeHost(h, 'codex', { onStart: 'process.exit(0)' })
      await h.write('.codex/auth.json', JSON.stringify({ tokens: {} }))
      const rt = await setup(h, { auto: true, sameFamily: false, otherFamilies: true, countdownSeconds: 0 }, [
        '001',
      ])
      const code = await runWithHandoff(rt, 'cc001', [], { err: () => {}, stdin: terminal() })
      assert.equal(code, 0)
      const codexStarts = (await readHostLog(h, 'codex')).filter((r) => r.argv)
      assert.equal(codexStarts.length, 1)
      const prompt = codexStarts[0]!.argv!.at(-1)!
      assert.match(prompt, /^Task: Migrate queue worker\. This task was handed over from claude:001/)
      assert.doesNotMatch(prompt, /--name/)
    })

    await withFakeHome(async (h) => {
      const outside = await h.write(
        'outside.jsonl',
        `${JSON.stringify({ type: 'custom-title', customTitle: 'Leaked outside title' })}\n`,
      )
      const outsideBrief = await h.write('outside-brief.md', '# Leaked outside brief\n\nBody\n')
      await mkdir(h.path('.claude-001/projects/-work'), { recursive: true })
      await symlink(outside, h.path('.claude-001/projects/-work/s1.jsonl'))
      await fakeHost(h, 'claude', {
        sleep: 20,
        onStart: `
if (process.argv.includes('--')) process.exit(0)
const dir = process.env.SIDEBY_HANDOFF_DIR
if (dir) {
  fs.writeFileSync(path.join(dir, '1-claude-001.md'), '# Rotate sk-1234567890abcdef\\n\\nDone\\n<!-- handoff brief complete -->\\n')
  const readyTmp = path.join(dir, 'ready.json.tmp')
  fs.writeFileSync(readyTmp, JSON.stringify({
    runId: process.env.SIDEBY_HANDOFF_RUN,
    at: new Date().toISOString(),
    trigger: 'manual',
    brief: ${JSON.stringify(outsideBrief)},
    briefSource: 'agent',
    sessionId: 's1',
    transcriptPath: ${JSON.stringify(outside)},
  }))
  fs.renameSync(readyTmp, path.join(dir, 'ready.json'))
}
`,
      })
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      const errs: string[] = []
      const code = await runWithHandoff(rt, 'cc001', [], { err: (l) => errs.push(l), stdin: terminal() })
      assert.equal(code, 0)
      const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
      assert.equal(starts.length, 2)
      const hop2Args = starts[1]!.argv!.join(' ')
      assert.doesNotMatch(hop2Args, /Leaked outside title|Leaked outside brief|sk-1234567890/)
      assert.ok(
        errs.some((l) => /credential prefix/i.test(l)),
        `expected stderr warning: ${errs.join('\n')}`,
      )
      const chains = await readdir(join(rt.paths.stateDir, 'handoffs'))
      const chain = await readJsonFile<ChainFile>(
        join(rt.paths.stateDir, 'handoffs', chains[0]!, FILES.chain),
      )
      assert.equal(chain?.title, undefined)
    })

    // ADR-0121: resuming a pre-ADR-0121 handed-over session inherits hop-0 title and stays non-first-hop on re-handoff.
    await withFakeHome(async (h) => {
      const S0 = '11111111-1111-4111-8111-111111111111'
      const S1 = '22222222-2222-4222-8222-222222222222'
      const hop0Path = await h.write(
        `.claude-002/projects/-work/${S0}.jsonl`,
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'UI 1:1 audit' })}\n`,
      )
      const hop1Path = await h.write(
        `.claude-001/projects/-work/${S1}.jsonl`,
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'Sideby handoff continuation' })}\n`,
      )
      await h.write(
        '.local/state/sideby/handoffs/prior-chain/chain.json',
        JSON.stringify({ hops: [{ ref: 'claude:002', startedAt: '2026-12-09T02:00:00Z' }] }),
      )
      await h.write(
        '.local/state/sideby/handoffs/prior-chain/run-mvt4ly00-a.json',
        JSON.stringify({ sessionId: S0, transcriptPath: hop0Path }),
      )
      await h.write(
        '.local/state/sideby/handoffs/prior-chain/run-mvt4ly10-b.json',
        JSON.stringify({ sessionId: S1, transcriptPath: hop1Path }),
      )
      await fakeHost(h, 'claude', {
        sleep: 20,
        onStart: `
if (process.argv.includes('--')) process.exit(0)
const dir = process.env.SIDEBY_HANDOFF_DIR
if (dir) {
  const readyTmp = path.join(dir, 'ready.json.tmp')
  fs.writeFileSync(readyTmp, JSON.stringify({
    runId: process.env.SIDEBY_HANDOFF_RUN,
    at: new Date().toISOString(),
    trigger: 'manual',
    sessionId: ${JSON.stringify(S1)},
    transcriptPath: ${JSON.stringify(hop1Path)},
  }))
  fs.renameSync(readyTmp, path.join(dir, 'ready.json'))
}
`,
      })
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      const code = await runWithHandoff(rt, 'cc001', ['--resume', S1], { err: () => {}, stdin: terminal() })
      assert.equal(code, 0)
      const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
      assert.equal(starts.length, 2)
      const hop2Args = starts[1]!.argv!
      const nameIdx = hop2Args.indexOf('--name')
      assert.ok(
        nameIdx !== -1 && hop2Args[nameIdx + 1] === 'UI 1:1 audit',
        `unexpected hop2 args: ${hop2Args}`,
      )
      const chains = (await readdir(join(rt.paths.stateDir, 'handoffs'))).filter((d) => d !== 'prior-chain')
      const chain = await readJsonFile<ChainFile>(
        join(rt.paths.stateDir, 'handoffs', chains[0]!, FILES.chain),
      )
      assert.equal(chain?.title, 'UI 1:1 audit')
    })

    // ADR-0121: even when hop-0's transcript is gone, resumed handed-over hop stays non-first-hop and falls back to Brief H1.
    await withFakeHome(async (h) => {
      const S0 = '33333333-3333-4333-8333-333333333333'
      const S1 = '44444444-4444-4444-8444-444444444444'
      const hop1Path = await h.write(
        `.claude-001/projects/-work/${S1}.jsonl`,
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'Sideby handoff continuation' })}\n`,
      )
      await h.write(
        '.local/state/sideby/handoffs/prior-missing/chain.json',
        JSON.stringify({ hops: [{ ref: 'claude:002', startedAt: '2026-12-09T02:00:00Z' }] }),
      )
      await h.write(
        '.local/state/sideby/handoffs/prior-missing/run-mvt4ly00-a.json',
        JSON.stringify({ sessionId: S0 }),
      )
      await h.write(
        '.local/state/sideby/handoffs/prior-missing/run-mvt4ly10-b.json',
        JSON.stringify({ sessionId: S1, transcriptPath: hop1Path }),
      )
      await fakeHost(h, 'claude', {
        sleep: 20,
        onStart: `
if (process.argv.includes('--')) process.exit(0)
const dir = process.env.SIDEBY_HANDOFF_DIR
if (dir) {
  fs.writeFileSync(path.join(dir, '1-claude-001.md'), '# Recover audit work\\n\\nDone\\n<!-- handoff brief complete -->\\n')
  const readyTmp = path.join(dir, 'ready.json.tmp')
  fs.writeFileSync(readyTmp, JSON.stringify({
    runId: process.env.SIDEBY_HANDOFF_RUN,
    at: new Date().toISOString(),
    trigger: 'manual',
    brief: path.join(dir, '1-claude-001.md'),
    briefSource: 'agent',
    sessionId: ${JSON.stringify(S1)},
    transcriptPath: ${JSON.stringify(hop1Path)},
  }))
  fs.renameSync(readyTmp, path.join(dir, 'ready.json'))
}
`,
      })
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      const code = await runWithHandoff(rt, 'cc001', ['--resume', S1], { err: () => {}, stdin: terminal() })
      assert.equal(code, 0)
      const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
      const hop2Args = starts[1]!.argv!
      const nameIdx = hop2Args.indexOf('--name')
      assert.ok(
        nameIdx !== -1 && hop2Args[nameIdx + 1] === 'Recover audit work',
        `expected Brief H1 fallback, got: ${hop2Args}`,
      )
    })

    // ADR-0121: switching via `/new` after `--resume` must not inherit the resumed session's prior chain title.
    await withFakeHome(async (h) => {
      const S0 = '55555555-5555-4555-8555-555555555555'
      const S1 = '66666666-6666-4666-8666-666666666666'
      const FRESH = '77777777-7777-4777-8777-777777777777'
      const freshPath = await h.write(
        `.claude-001/projects/-work/${FRESH}.jsonl`,
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'Fresh billing task' })}\n`,
      )
      await h.write(
        '.local/state/sideby/handoffs/prior-old/chain.json',
        JSON.stringify({
          hops: [{ ref: 'claude:002', startedAt: '2026-12-09T02:00:00Z' }],
          title: 'Old resumed task',
        }),
      )
      await h.write(
        '.local/state/sideby/handoffs/prior-old/run-mvt4ly00-a.json',
        JSON.stringify({ sessionId: S0 }),
      )
      await h.write(
        '.local/state/sideby/handoffs/prior-old/run-mvt4ly10-b.json',
        JSON.stringify({ sessionId: S1 }),
      )
      await fakeHost(h, 'claude', {
        sleep: 20,
        onStart: `
if (process.argv.includes('--')) process.exit(0)
const dir = process.env.SIDEBY_HANDOFF_DIR
if (dir) {
  const readyTmp = path.join(dir, 'ready.json.tmp')
  fs.writeFileSync(readyTmp, JSON.stringify({
    runId: process.env.SIDEBY_HANDOFF_RUN,
    at: new Date().toISOString(),
    trigger: 'manual',
    sessionId: ${JSON.stringify(FRESH)},
    transcriptPath: ${JSON.stringify(freshPath)},
  }))
  fs.renameSync(readyTmp, path.join(dir, 'ready.json'))
}
`,
      })
      const rt = await setup(h, { auto: true, sameFamily: true, countdownSeconds: 0 })
      const code = await runWithHandoff(rt, 'cc001', ['--resume', S1], { err: () => {}, stdin: terminal() })
      assert.equal(code, 0)
      const starts = (await readHostLog(h, 'claude')).filter((r) => r.argv)
      const hop2Args = starts[1]!.argv!
      const nameIdx = hop2Args.indexOf('--name')
      assert.ok(
        nameIdx !== -1 && hop2Args[nameIdx + 1] === 'Fresh billing task',
        `expected fresh task title, got: ${hop2Args}`,
      )
    })
  })
})

describe('readyDecision', () => {
  // claude:001 handed over at its 5h limit, then claude:002 at its limit; claude:003 now runs. The window 001 left for
  // reset at `resetsAt`; 002's has not (ADR-0060).
  async function chainOf(h: FakeHome, resetsAt: string) {
    await fakeHost(h, 'claude', {})
    const rt = await setup(h, { auto: true, sameFamily: true }, ['001', '002', '003'])
    const dir = chainDir(rt.paths.stateDir, 'c1')
    await ensureChainDir(dir)
    const later = new Date(Date.now() + 60 * 60_000).toISOString()
    const chain: ChainFile = {
      hops: [
        {
          ref: 'claude:001',
          startedAt: '2026-10-09T06:00:00Z',
          trigger: 'limit',
          window: { label: '5h', usedPercent: 100, resetsAt },
        },
        {
          ref: 'claude:002',
          startedAt: '2026-10-09T08:00:00Z',
          trigger: 'limit',
          window: { label: '5h', usedPercent: 100, resetsAt: later },
        },
        { ref: 'claude:003', startedAt: '2026-10-09T10:00:00Z' },
      ],
    }
    await writeJsonFile(join(dir, FILES.chain), chain)
    return readyDecision(rt, {
      ...h.env,
      [HANDOFF_ENV.run]: 'r3',
      [HANDOFF_ENV.dir]: dir,
      SIDEBY_ACCOUNT: 'claude:003',
    })
  }

  it('goes back to an Account the chain used only once the window it left for has reset', async () => {
    {
      const c = 'window has reset'
      await withFakeHome(async (h) => {
        const d = await chainOf(h, new Date(Date.now() - 60_000).toISOString())
        assert.deepEqual(d, { kind: 'pick', ref: 'claude:001' }, c)
      })
    }
    {
      const c = 'windows not reset'
      await withFakeHome(async (h) => {
        const d = await chainOf(h, new Date(Date.now() + 30 * 60_000).toISOString())
        assert.equal(d?.kind, 'none', c)
      })
    }
  })
})
