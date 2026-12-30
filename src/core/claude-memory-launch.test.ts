// Shared Project Memory at Launch (spec §3.44, ADR-0081): only with config `claude.shareMemory`, only for an interactive
// Claude session of an account other than the main one, as `autoMemoryDirectory` in sideby's one `--settings` file.
import assert from 'node:assert/strict'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { type FakeHome, fakeHost, readHostLog, withFakeHome } from '../../testing/index.ts'
import { claudePlugin } from '../families/claude/index.ts'
import { claudeProjectDirName } from '../families/claude/layout.ts'
import { createRuntime } from '../runtime.ts'
import { runWithHandoff } from './handoff-run.ts'
import { withClaudeSessionHooks } from './session-hooks.ts'

const builtins = [{ plugin: claudePlugin, version: '0.1.0', description: '', defaultEnabled: true }]

async function setup(h: FakeHome, config: object, cwd = 'code/app') {
  await h.mkdir(cwd)
  await h.write('.claude/settings.json', '{}\n')
  await h.write('.claude-work/settings.json', '{}\n')
  await h.write('.config/sideby/config.json', JSON.stringify(config))
  return createRuntime({ env: h.env, builtins, trust: { cwd: () => h.path(cwd), print: () => {} } })
}

/** The `--settings` files in a Launch's arguments, read. */
async function settingsFiles(args: readonly string[]): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = []
  for (let i = 0; i < args.length; i++)
    if (args[i] === '--settings')
      out.push(JSON.parse(await readFile(args[i + 1]!, 'utf8')) as Record<string, unknown>)
  return out
}

const memoryOf = (h: FakeHome, cwd: string) =>
  h.path('.claude/projects', claudeProjectDirName(h.path(cwd)), 'memory')

describe('shared memory at Launch', () => {
  it("passes the main account's memory folder of the project, in one --settings file per project", async () => {
    await withFakeHome(async (h) => {
      const rt = await setup(h, { claude: { shareMemory: true } })
      const p = await rt.prepareLaunch('claude:work', ['--model', 'opus'], 'run')
      assert.deepEqual(await settingsFiles(p.args), [{ autoMemoryDirectory: memoryOf(h, 'code/app') }])
      // Kept as sideby's own session settings, so Auto Handoff never takes it for the user's `--settings`.
      assert.deepEqual(
        p.sessionHookArgs,
        p.args.slice(p.args.indexOf('--settings'), p.args.indexOf('--settings') + 2),
      )
      assert.equal(p.notice, undefined)
      const other = await setup(h, { claude: { shareMemory: true } }, 'code/other')
      const q = await other.prepareLaunch('claude:work', [], 'run')
      assert.notEqual(q.sessionHookArgs![1], p.sessionHookArgs![1])
      assert.deepEqual(await settingsFiles(q.args), [{ autoMemoryDirectory: memoryOf(h, 'code/other') }])
    })
  })

  it("goes into the same file as sideby's session hooks, never as a second --settings", async () => {
    await withFakeHome(async (h) => {
      const rt = await setup(h, { claude: { shareMemory: true }, unattended: {} })
      const p = await rt.prepareLaunch('claude:work', [], 'run')
      assert.equal(p.args.filter((a) => a === '--settings').length, 1)
      const [file] = await settingsFiles(p.args)
      assert.equal(file?.autoMemoryDirectory, memoryOf(h, 'code/app'))
      assert.ok(file?.hooks && typeof file.hooks === 'object')
      // Auto Handoff merges sideby's session file into its own: the folder comes along.
      const merged = await withClaudeSessionHooks(['--settings', h.path('handoff.json')], p.sessionHookArgs!)
      assert.equal((await settingsFiles(merged))[0]?.autoMemoryDirectory, memoryOf(h, 'code/app'))
    })
  })

  it("adds no second --settings next to the user's own, and says so once", async () => {
    await withFakeHome(async (h) => {
      const rt = await setup(h, { claude: { shareMemory: true } })
      const own = h.path('mine.json')
      const p = await rt.prepareLaunch('claude:work', ['--settings', own], 'run')
      assert.deepEqual(
        p.args.filter((a, i) => a === '--settings' || p.args[i - 1] === '--settings'),
        ['--settings', own],
      )
      assert.equal(p.notice?.match(/own memory instead of the shared one/g)?.length, 1)
    })
  })

  it('passes nothing while off, nor for a headless run (-p, -cp), a sign-in or the main account', async () => {
    await withFakeHome(async (h) => {
      const rt = await setup(h, {})
      const p = await rt.prepareLaunch('claude:work', [], 'run')
      assert.equal(p.args.includes('--settings'), false, 'off')
      assert.equal(p.sessionHookArgs, undefined, 'off')
    })
    await withFakeHome(async (h) => {
      const rt = await setup(h, { claude: { shareMemory: true } })
      const p = await rt.prepareLaunch('claude:work', ['-p', 'hi'], 'run')
      assert.deepEqual(await settingsFiles(p.args), [], 'a headless run (-p)')
      assert.equal(p.notice, undefined, 'a headless run (-p)')
    })
    await withFakeHome(async (h) => {
      const rt = await setup(h, { claude: { shareMemory: true } })
      const p = await rt.prepareLaunch('claude:work', ['-cp', 'hi'], 'run')
      assert.deepEqual(await settingsFiles(p.args), [], 'a headless run in a group of short flags (-cp)')
      assert.equal(p.notice, undefined, 'a headless run in a group of short flags (-cp)')
    })
    await withFakeHome(async (h) => {
      const rt = await setup(h, { claude: { shareMemory: true } })
      const p = await rt.prepareLaunch('claude:work', [], 'login')
      assert.deepEqual(await settingsFiles(p.args), [], 'a sign-in')
      assert.equal(p.notice, undefined, 'a sign-in')
    })
    await withFakeHome(async (h) => {
      const rt = await setup(h, { claude: { shareMemory: true } })
      const p = await rt.prepareLaunch('claude:main', [], 'run')
      assert.deepEqual(await settingsFiles(p.args), [], 'the main account (that folder is already its own)')
      assert.equal(p.notice, undefined, 'the main account (that folder is already its own)')
    })
  })

  it('an Auto Handoff hop gets the folder in the one --settings file its Host starts with', async () => {
    await withFakeHome(async (h) => {
      const seen = join(h.bin, 'seen.jsonl')
      // Each start records the memory folder its `--settings` file names; the first marks itself ready.
      await fakeHost(h, 'claude', {
        sleep: 20,
        onStart: `
const args = process.argv.slice(2)
const at = args.indexOf('--settings')
const s = at >= 0 ? JSON.parse(fs.readFileSync(args[at + 1], 'utf8')) : {}
fs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify({ dir: process.env.CLAUDE_CONFIG_DIR, memory: s.autoMemoryDirectory || null, settings: args.filter((a) => a === '--settings').length, hooks: Boolean(s.hooks) }) + '\\n')
if (process.argv.includes('--')) process.exit(0)
if (process.env.SIDEBY_HANDOFF_DIR) fs.writeFileSync(path.join(process.env.SIDEBY_HANDOFF_DIR, 'ready.json'),
  JSON.stringify({ runId: process.env.SIDEBY_HANDOFF_RUN, at: new Date().toISOString(), trigger: 'manual', sessionId: 's1' }))
`,
      })
      // Two logins, so the hop may move between them; the hop's order names claude:002, not the main account.
      const login = (email: string) =>
        `${JSON.stringify({ oauthAccount: { emailAddress: email }, projects: {} })}\n`
      await h.write('.claude-001/.claude.json', login('me@example.com'), 0o600)
      await h.write('.claude-002/.claude.json', login('work@example.com'), 0o600)
      const rt = await setup(h, {
        claude: { shareMemory: true },
        handoff: {
          auto: true,
          sameFamily: true,
          countdownSeconds: 0,
          families: { claude: { policy: 'order', order: ['claude:002'] } },
        },
      })
      await writeFile(join(h.bin, 'sideby'), '#!/bin/sh\necho ok\n')
      await chmod(join(h.bin, 'sideby'), 0o755)
      const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} })
      assert.equal(await runWithHandoff(rt, 'claude:001', [], { err: () => {}, stdin }), 0)
      assert.equal((await readHostLog(h, 'claude')).filter((r) => r.argv).length, 2)
      const starts = (await readFile(seen, 'utf8'))
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as Record<string, unknown>)
      const memory = memoryOf(h, 'code/app')
      assert.deepEqual(starts, [
        { dir: h.path('.claude-001'), memory, settings: 1, hooks: true },
        { dir: h.path('.claude-002'), memory, settings: 1, hooks: true },
      ])
    })
  })
})
