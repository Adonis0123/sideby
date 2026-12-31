// WHY: ADR-0098 tests for prompt-hash Orca Chat intents, agy-shim intent routing, Ask AI & History Open in Orca Chat vs Terminal, CLI `sideby orca surface` / `sideby history open`, and Panel endpoints.
import assert from 'node:assert/strict'
import { chmod, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import { fakeHost, readHostLog, withFakeHome } from '../../testing/index.ts'
import { runOrcaChat as runAgyShim } from '../cli/agy-chat-test-helpers.ts'
import { checkSchema, sideby } from '../cli/cli-test-helpers.ts'
import { cmdAsk } from '../cli/commands.ts'
import { createPanelHandler } from '../panel/handler.ts'
import { createRuntime } from '../runtime.ts'
import { startAiTask } from './ask.ts'
import { closeHistory } from './history.ts'
import { openHistorySession } from './history-open.ts'
import { readOrcaChatBinding, writeOrcaSetupMeta } from './orca-chat-bindings.ts'
import { readOrcaChatChoice, writeOrcaChatChoice } from './orca-chat-choice.ts'
import {
  claimOrcaBlankLaunchIntent,
  claimOrcaChatIntent,
  keepChoiceForChat,
  launchAgyInOrcaChat,
  launchBlankAgyInOrcaChat,
  ORCA_INTENT_TTL_MS,
  removeOrcaChatIntent,
  resolveOrcaWorktree,
  writeOrcaBlankLaunchIntent,
  writeOrcaChatIntent,
} from './orca-chat-launch.ts'
import { applyOrcaSetup, orcaShimDir } from './orca-shim.ts'
import { startChoices } from './orca-start.ts'
import { parseTaskSpec, taskChoices } from './task-spec.ts'

async function seedAgyHistoryDb(
  dir: string,
  rows: readonly { id: string; title: string; cwd?: string; updatedAt: string }[],
) {
  await mkdir(dir, { recursive: true })
  const db = new DatabaseSync(join(dir, 'conversation_summaries.db'))
  try {
    db.exec(`
      CREATE TABLE conversation_summaries (
        conversation_id TEXT PRIMARY KEY,
        title TEXT,
        step_count INTEGER,
        last_modified_time TEXT,
        workspace_uris TEXT,
        parent_conversation_id TEXT,
        nesting_depth INTEGER
      );
    `)
    const stmt = db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?)')
    for (const r of rows) {
      stmt.run(r.id, r.title, 4, r.updatedAt, JSON.stringify(r.cwd ? [`file://${r.cwd}`] : []), '', 0)
    }
  } finally {
    db.close()
  }
}

async function seedAgyWithShim(
  h: {
    home: string
    bin: string
    env: Record<string, string | undefined>
    write: (rel: string, data: string, mode?: number) => Promise<unknown>
    path: (rel: string) => string
  },
  opts: { activeShim?: boolean; orcaSurface?: 'chat' | 'terminal'; managedActive?: boolean } = {},
) {
  await h.write('.gemini/antigravity-cli/settings.json', '{}')
  await h.write('.gemini/antigravity-cli-002/settings.json', '{}')
  await h.write('.gemini/antigravity-cli-002/antigravity-oauth-token', 'tok-2', 0o600)
  await h.write(
    '.config/sideby/config.json',
    JSON.stringify({
      aliases: { agy002: 'agy:002' },
      terminal: { preferred: 'orca' },
      ...(opts.orcaSurface ? { orca: { surface: opts.orcaSurface } } : {}),
    }),
  )
  await writeFile(join(h.bin, 'agy'), '#!/bin/sh\necho real-agy\n', { mode: 0o755 })
  await writeFile(join(h.bin, 'orca'), '#!/bin/sh\necho fake-orca\n', { mode: 0o755 })
  await mkdir(join(h.home, 'Apps', 'Orca.app'), { recursive: true })
  if (opts.activeShim) {
    await applyOrcaSetup({ home: h.home, env: { ...h.env, SHELL: '/bin/zsh' } })
  }
  const shimDir = orcaShimDir(h.home, h.env)
  return {
    appDirs: [join(h.home, 'Apps')],
    orcaShim: {
      probeLoginPath: async () => (opts.activeShim ? `${shimDir}:${h.bin}` : `${h.bin}`),
      inspectOrca: {
        findBin: async () => join(h.bin, 'orca'),
        run: async () => ({
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: {
              accounts: opts.managedActive ? [{ id: 'orca-1' }] : [],
              activeAccountId: opts.managedActive ? 'orca-1' : null,
              selectedAccountId: opts.managedActive ? 'orca-1' : null,
              chatAgySignedOut: false,
              chatUsesAgy: true,
            },
          }),
        }),
      },
    },
  }
}

describe('Orca Chat mode for agy AI Tasks and History (ADR-0098)', () => {
  it('stores prompt-hash intents at mode 600 without raw prompt text, claims once, and handles shortened prefix and expiry', async () => {
    await withFakeHome(async (h) => {
      const stateDir = h.path('.local/state/sideby')
      const now = new Date('2026-11-30T10:00:00.000Z')
      const secretPrompt = `Fix the billing bug in my-secret-repo\n${'x'.repeat(240)}`
      const written = await writeOrcaChatIntent(stateDir, {
        account: 'agy:002',
        prompt: secretPrompt,
        aiTask: true,
        now,
      })
      const st = await stat(written.path)
      assert.equal(st.mode & 0o777, 0o600)
      const raw = await readFile(written.path, 'utf8')
      assert.ok(!raw.includes('my-secret-repo'), 'intent file must never store raw prompt text')

      const first = await claimOrcaChatIntent(stateDir, secretPrompt, {
        now: new Date(now.getTime() + 5_000),
      })
      assert.equal(first?.account, 'agy:002')
      assert.equal(first?.aiTask, true)
      const second = await claimOrcaChatIntent(stateDir, secretPrompt, {
        now: new Date(now.getTime() + 6_000),
      })
      assert.equal(second, null)

      const w2 = await writeOrcaChatIntent(stateDir, {
        account: 'agy:main',
        prompt: secretPrompt,
        aiTask: false,
        now,
      })
      const shortenedClaim = await claimOrcaChatIntent(
        stateDir,
        `${secretPrompt.slice(0, 150)}\n[Orca: middle omitted]\nxx`,
        {
          shortened: true,
          now: new Date(now.getTime() + 5_000),
        },
      )
      assert.equal(shortenedClaim?.account, 'agy:main')
      assert.equal(shortenedClaim?.aiTask, false)
      await removeOrcaChatIntent(w2.path)

      await writeOrcaChatIntent(stateDir, { account: 'agy:002', prompt: 'expired prompt', now })
      const expired = await claimOrcaChatIntent(stateDir, 'expired prompt', {
        now: new Date(now.getTime() + ORCA_INTENT_TTL_MS + 1_000),
      })
      assert.equal(expired, null)
    })
  })

  it('routes agy-shim via matching prompt-hash intent, strips bypass args for AI tasks, and ignores unrelated manual chats', async () => {
    await withFakeHome(async (h) => {
      await seedAgyWithShim(h, { activeShim: true })
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({
          aliases: { agy002: 'agy:002' },
          families: { agy: { args: ['--dangerously-skip-permissions'] } },
          orca: { target: 'agy:main' },
        }),
      )
      const stateDir = h.path('.local/state/sideby')
      const now = new Date('2026-11-30T10:00:00.000Z')
      await writeOrcaSetupMeta(stateDir, { setupAt: '2026-11-30T09:00:00.000Z', snapshotComplete: true })

      const aiPrompt = 'Help me check sideby quota on agy:002'
      await writeOrcaChatIntent(stateDir, { account: 'agy:002', prompt: aiPrompt, aiTask: true, now })

      const spawned: { args: readonly string[]; account: string | undefined }[] = []
      const makeInspect = (userText: string) => ({
        findBin: async () => join(h.bin, 'orca'),
        run: async (_bin: string, args: readonly string[]) => {
          if (args[0] === 'account') {
            return {
              exitCode: 0,
              stdout: JSON.stringify({
                ok: true,
                result: { accounts: [], activeAccountId: null, selectedAccountId: null },
              }),
            }
          }
          if (args[0] === 'agent' && args[1] === 'show') {
            return {
              exitCode: 0,
              stdout: JSON.stringify({
                ok: true,
                result: {
                  places: [{ orcaSessionId: args[2], kind: 'chat', agent: 'antigravity', state: 'working' }],
                },
              }),
            }
          }
          return {
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                kind: 'chat',
                agent: 'antigravity',
                limited: false,
                entries: [{ kind: 'message', role: 'user', text: userText }],
              },
            }),
          }
        },
      })

      const manualCode = await runAgyShim(
        ['acp'],
        { err: () => {} },
        {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-manual-1' },
          now: () => now,
          inspectOrca: makeInspect('unrelated manual chat'),
          spawnHost: async (_bin, args, env) => {
            spawned.push({ args, account: env.SIDEBY_ACCOUNT })
            return 0
          },
        },
      )
      assert.equal(manualCode, 0)
      assert.equal(spawned[0]?.account, 'agy:main')
      assert.ok(spawned[0]?.args.includes('--dangerously-skip-permissions'))

      // WHY: a Chat whose prompt Orca cannot tell yet may be the waiting AI Task, so it starts without the flags too.
      const conv = 'a1111111-2222-4333-8444-555555555555'
      await h.write(`.gemini/antigravity-cli-002/conversations/${conv}.db`, 'sqlite')
      const again = { method: 'session/new', params: { cwd: '/tmp' } }
      let asked = 0
      for (const [n, orca] of [makeInspect(''), { findBin: async () => null }].entries()) {
        asked = 0
        const unsure = await runAgyShim(
          ['acp'],
          { err: () => {} },
          {
            env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: `chat-unsure-${n}` },
            now: () => now,
            inspectOrca: orca,
            // WHY: refused, sent back to a conversation of agy:002, refused again, then a new one there.
            requests: [again, { method: 'session/resume', params: { sessionId: conv } }, again],
            answer: (req) =>
              req.method.startsWith('session/') && ++asked < 3
                ? { error: { code: -32602 } }
                : { result: { sessionId: 'x' } },
            spawnHost: async (_bin, args, env) => {
              spawned.push({ args, account: env.SIDEBY_ACCOUNT })
              return 0
            },
          },
        )
        assert.equal(unsure, 0)
        assert.deepEqual(
          spawned.slice(-2).map((x) => x.account),
          ['agy:main', 'agy:002'],
        )
        for (const x of spawned.slice(-2)) assert.ok(!x.args.includes('--dangerously-skip-permissions'))
      }

      // Matching AI Task chat claims intent, routes to agy:002, and strips --dangerously-skip-permissions (ADR-0031)
      const aiCode = await runAgyShim(
        ['acp'],
        { err: () => {} },
        {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-ai-1' },
          now: () => now,
          inspectOrca: makeInspect(aiPrompt),
          spawnHost: async (_bin, args, env) => {
            spawned.push({ args, account: env.SIDEBY_ACCOUNT })
            return 0
          },
        },
      )
      assert.equal(aiCode, 0)
      assert.equal(spawned.at(-1)?.account, 'agy:002')
      assert.ok(spawned.at(-1)?.args.includes('--app_data_dir=antigravity-cli-002'))
      assert.ok(!spawned.at(-1)?.args.includes('--dangerously-skip-permissions'))
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-ai-1', 'agy'), 'agy:002')
      assert.equal(await readOrcaChatChoice(stateDir, 'chat-ai-1'), null)
    })
  })

  it('tries a failed first start again as it was asked, and never gives a task the Account of one that begins alike', async () => {
    await withFakeHome(async (h) => {
      await seedAgyWithShim(h, { activeShim: true })
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({
          families: { agy: { args: ['--dangerously-skip-permissions'] } },
          orca: { target: 'agy:main' },
        }),
      )
      const stateDir = h.path('.local/state/sideby')
      let now = new Date('2026-11-30T10:00:00.000Z')
      const start = async (chat: string, text: string, o: { refuse?: boolean; signedOut?: boolean } = {}) => {
        const seen: { account?: string; free: boolean }[] = []
        const errs: string[] = []
        const code = await runAgyShim(
          ['acp'],
          { err: (s) => errs.push(s) },
          {
            env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: chat },
            now: () => now,
            choicePollMs: 1,
            inspectOrca: {
              findBin: async () => join(h.bin, 'orca'),
              run: async (_bin, args) => ({
                exitCode: 0,
                stdout: JSON.stringify({
                  ok: true,
                  result:
                    args[0] === 'account'
                      ? { accounts: [], selectedAccountId: null, chatAgySignedOut: Boolean(o.signedOut) }
                      : {
                          kind: 'chat',
                          limited: false,
                          entries: [
                            {
                              kind: 'message',
                              role: 'user',
                              text,
                              ...(text.includes('[Orca:') ? { shortened: true } : {}),
                            },
                          ],
                        },
                }),
              }),
            },
            ...(o.refuse
              ? { answer: (q) => (q.method === 'initialize' ? { result: {} } : { error: { code: -32000 } }) }
              : {}),
            spawnHost: async (_bin, args, env) => {
              seen.push({
                ...(env.SIDEBY_ACCOUNT ? { account: env.SIDEBY_ACCOUNT } : {}),
                free: args.includes('--dangerously-skip-permissions'),
              })
              return 0
            },
          },
        )
        return { code, last: seen.at(-1), errs }
      }
      const task = { account: 'agy:002', free: false }

      // WHY: the launch intent lives 60 s and is taken by the first start; the Chat may be opened again much later.
      await writeOrcaChatIntent(stateDir, { account: 'agy:002', prompt: 'do it', aiTask: true, now })
      assert.deepEqual((await start('chat-again', 'do it', { refuse: true })).last, task)
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-again', 'agy'), null)
      now = new Date(now.getTime() + 60 * 60_000)
      await sideby(h, ['disable', 'agy:002', '--json'])
      const off = await start('chat-again', 'do it')
      assert.equal(off.code, 1)
      assert.match(off.errs.join('\n'), /sideby orca rebind chat-again auto --yes/)
      await sideby(h, ['enable', 'agy:002', '--json'])
      assert.deepEqual((await start('chat-again', 'do it')).last, task)
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-again', 'agy'), 'agy:002')

      const cut = '\n[Orca: middle omitted]\n'
      const same = 'w'.repeat(200)
      const [one, two] = [`${same}${'1'.repeat(400)}`, `${same}${'2'.repeat(400)}`]
      await writeOrcaChatIntent(stateDir, { account: 'agy:main', prompt: one, now })
      await writeOrcaChatIntent(stateDir, { account: 'agy:002', prompt: two, aiTask: true, now })
      assert.deepEqual((await start('chat-two', `${two.slice(0, 300)}${cut}22`)).last, task)
      assert.deepEqual((await start('chat-one', `${one.slice(0, 300)}${cut}11`)).last, {
        account: 'agy:main',
        free: true,
      })

      // WHY: nothing in the words tells these apart: the id Orca gave the launch does, and without it the Chat is careful.
      await writeOrcaChatIntent(stateDir, { account: 'agy:main', prompt: one, now })
      await writeOrcaChatIntent(stateDir, { account: 'agy:002', prompt: one, aiTask: true, now })
      assert.deepEqual((await start('chat-tied', one)).last, { account: 'agy:main', free: false })
      // WHY: two launches of the same words: taking the other one's intent would leave that Chat without its own.
      await writeOrcaChatIntent(stateDir, { account: 'agy:002', prompt: 'twice', aiTask: true, now })
      await writeOrcaChatIntent(stateDir, { account: 'agy:002', prompt: 'twice', aiTask: true, now })
      for (const chat of ['chat-twice-1', 'chat-twice-2'])
        assert.deepEqual((await start(chat, 'twice')).last, task)

      // WHY: a prompt that begins with another one's shortened text is not that prompt.
      const long = `${'v'.repeat(300)}${'m'.repeat(900)}${'z'.repeat(200)}`
      const shown = `${long.slice(0, 300)}${cut}${long.slice(-200)}`
      await writeOrcaChatIntent(stateDir, { account: 'agy:002', prompt: long, aiTask: true, now })
      await writeOrcaChatIntent(stateDir, { account: 'agy:main', prompt: `${shown} and more`, now })
      await writeOrcaChatIntent(stateDir, { account: 'agy:main', prompt: shown, now })
      assert.equal((await start('chat-cut', shown)).last?.free, false)

      // WHY: an intent that cannot be moved is not one another Chat took: starting as if nothing was asked frees an AI Task.
      const stuck = await writeOrcaChatIntent(stateDir, {
        account: 'agy:002',
        prompt: 'stuck',
        aiTask: true,
        now,
      })
      const frozen = claimOrcaChatIntent(stateDir, 'stuck', {
        now,
        keep: async () => {
          await chmod(dirname(stuck.path), 0o500)
          return true
        },
      })
      await assert.rejects(frozen, /cannot take the launch intent/)
      await chmod(dirname(stuck.path), 0o700)
      assert.deepEqual((await start('chat-stuck', 'stuck')).last, task)

      // WHY: the launcher's answer can come after the first start failed and the user picked the same Account again.
      const early = await writeOrcaChatIntent(stateDir, {
        account: 'agy:002',
        prompt: 'early',
        aiTask: true,
        now,
      })
      await start('chat-early', 'early', { refuse: true })
      const same2 = await sideby(h, ['orca', 'rebind', 'chat-early', 'agy:002', '--yes', '--json'])
      assert.equal(same2.code, 0, same2.err)
      await keepChoiceForChat(stateDir, 'chat-early', early.path, { account: 'agy:002', aiTask: true })
      assert.deepEqual((await start('chat-early', 'early')).last, task)
      await keepChoiceForChat(stateDir, 'chat-two', early.path, { account: 'agy:002', aiTask: true })
      assert.equal(await readOrcaChatChoice(stateDir, 'chat-two'), null)

      // WHY: of two Chats after one intent, only the one that took it keeps its Account.
      await writeOrcaChatIntent(stateDir, { account: 'agy:002', prompt: 'race', now })
      const raced = await Promise.all(['chat-race-1', 'chat-race-2'].map((chat) => start(chat, 'race')))
      assert.deepEqual(raced.map((x) => x.last?.account).sort(), ['agy:002', 'agy:main'])

      // WHY: what cannot be read may be an AI Task, and an Account made again under its name is another one.
      await writeOrcaChatIntent(stateDir, { account: 'agy:002', prompt: 'later', aiTask: true, now })
      await start('chat-later', 'later', { refuse: true })
      const kept = await readOrcaChatChoice(stateDir, 'chat-later')
      assert.ok(kept && kept !== 'unreadable' && kept.accountGen)
      assert.equal(
        await writeOrcaChatChoice(stateDir, 'chat-later', { aiTask: true }, { ifAbsent: true }),
        false,
      )
      await writeOrcaChatChoice(stateDir, 'chat-later', { ...kept, accountGen: '1:1:1' })
      const remade = await start('chat-later', 'later')
      assert.deepEqual([remade.code, await readOrcaChatBinding(stateDir, 'chat-later', 'agy')], [1, null])
      const folder = join(stateDir, 'orca-chat/choices')
      for (const f of await readdir(folder)) await writeFile(join(folder, f), '{', { mode: 0o600 })
      const broken = await start('chat-later', 'later')
      assert.deepEqual([broken.code, broken.last], [1, undefined])
      const out = await sideby(h, ['orca', 'rebind', 'chat-later', 'agy:002', '--yes', '--json'])
      assert.equal(out.code, 0, out.err)
      assert.deepEqual((await start('chat-later', 'later')).last, task)
      await writeOrcaChatChoice(stateDir, 'chat-named', { account: 'agy:002', aiTask: true })
      assert.deepEqual((await start('chat-named', one)).last, task)

      // WHY: Orca saw `agy:main` signed out, which sideby cannot tell from its folder.
      await sideby(h, ['orca', 'target', 'auto', '--yes', '--json'])
      assert.equal((await start('chat-auto', 'hello')).last?.account, 'agy:main')
      assert.equal((await start('chat-auto-out', 'hello', { signedOut: true })).last?.account, 'agy:002')
      for (const signedOut of [false, true]) {
        const rt = await createRuntime({
          env: h.env,
          orcaShim: {
            findOrcaBin: async () => join(h.bin, 'orca'),
            runCommand: async () => ({
              exitCode: 0,
              stdout: JSON.stringify({
                ok: true,
                result: { accounts: [], selectedAccountId: null, chatAgySignedOut: signedOut },
              }),
            }),
          },
        })
        const view = await rt.orcaStatus()
        const picked = view.options.filter((x) => x.autoPicked).map((x) => x.ref)
        assert.deepEqual(picked, [signedOut ? 'agy:002' : 'agy:main'])
        const agy = (await startChoices(rt)).families.find((f) => f.family === 'agy')
        assert.equal(agy?.auto?.ref, signedOut ? 'agy:002' : 'agy:main')
        assert.equal(agy?.accounts.find((a) => a.ref === 'agy:main')?.state === 'signed-out', signedOut)
      }
    })
  })

  it('opens agy AI Tasks in Orca Chat by default, fails closed without active shim, and honors terminal surface', async () => {
    await withFakeHome(async (h) => {
      const setup = await seedAgyWithShim(h, { activeShim: true })
      const calls: { file: string; args: readonly string[] }[] = []
      const exec = async (file: string, args: readonly string[]) => {
        calls.push({ file, args })
        if (args[0] === 'worktree') {
          return {
            exitCode: 0,
            code: 0,
            stdout: JSON.stringify({ ok: true, result: { worktrees: [] } }),
            stderr: '',
          }
        }
        if (args[0] === 'agent' && args[1] === 'launch') {
          return {
            code: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                outcome: {
                  kind: 'structured',
                  sessionId: 'chat-ask-1',
                  handle: 'orca_session_id:chat-ask-1',
                },
                receipt: { detail: 'opened chat' },
              },
            }),
            stderr: '',
          }
        }
        return { code: 0, stdout: JSON.stringify({ ok: true }), stderr: '' }
      }

      const rt = await createRuntime({
        env: h.env,
        desktop: { platform: 'darwin', appDirs: setup.appDirs, exec },
        orcaShim: setup.orcaShim,
      })

      const chatRes = await startAiTask(rt, { text: 'check my quota', account: 'agy:002' })
      assert.equal(chatRes.opened, true)
      assert.equal(chatRes.terminal, 'orca')
      assert.equal(chatRes.surface, 'chat')
      assert.equal(chatRes.command, null)
      const launchCall = calls.find((c) => c.args[0] === 'agent' && c.args[1] === 'launch')
      assert.ok(launchCall)
      assert.ok(launchCall.args.includes('--agent'))
      assert.ok(launchCall.args.includes('antigravity'))
      assert.ok(launchCall.args.includes('--surface'))
      assert.ok(launchCall.args.includes('chat'))
      assert.ok(calls.some((c) => c.file === '/usr/bin/open' && c.args.includes('com.stablyai.orca')))

      calls.length = 0
      const termRes = await startAiTask(rt, {
        text: 'check in terminal',
        account: 'agy:002',
        surface: 'terminal',
      })
      assert.equal(termRes.opened, true)
      assert.equal('surface' in termRes ? termRes.surface : undefined, 'terminal')
      assert.ok(calls.some((c) => c.args[0] === 'terminal' && c.args[1] === 'create'))

      const noShim = await seedAgyWithShim(h, { activeShim: false })
      const rtNoShim = await createRuntime({
        env: h.env,
        desktop: { platform: 'darwin', appDirs: noShim.appDirs, exec },
        orcaShim: noShim.orcaShim,
      })
      const blocked = await startAiTask(rtNoShim, {
        text: 'should block',
        account: 'agy:002',
        surface: 'chat',
      })
      assert.equal(blocked.opened, false)
      assert.equal(blocked.reason, 'orca-shim-inactive')
      assert.ok(blocked.command?.includes('ask --run'))

      const fallbackExec = async (_file: string, args: readonly string[]) => {
        if (args[0] === 'worktree') {
          return { code: 0, stdout: JSON.stringify({ ok: true, result: { worktrees: [] } }), stderr: '' }
        }
        return {
          code: 0,
          stdout: JSON.stringify({
            ok: true,
            result: { outcome: { kind: 'terminal', handle: 'term_1' }, receipt: { detail: 'fallback' } },
          }),
          stderr: '',
        }
      }
      const rtFallback = await createRuntime({
        env: h.env,
        desktop: { platform: 'darwin', appDirs: setup.appDirs, exec: fallbackExec },
        orcaShim: setup.orcaShim,
      })
      const fb = await startAiTask(rtFallback, { text: 'silent terminal fallback', account: 'agy:002' })
      assert.equal(fb.opened, false)
      assert.equal(fb.reason, 'failed')

      const parsedSpec = parseTaskSpec(
        JSON.stringify({
          specVersion: 1,
          account: 'agy:002',
          terminal: 'orca',
          surface: 'chat',
          prompt: 'hi',
        }),
      )
      assert.equal(parsedSpec.surface, 'chat')
      assert.throws(() => parseTaskSpec(JSON.stringify({ specVersion: 1, surface: 'browser', prompt: 'hi' })))
      const choices = await taskChoices(rt)
      assert.equal(choices.orcaSurface, 'chat')
      checkSchema('ask-choices', JSON.stringify(choices))

      const wslWorktrees = [
        { id: 'ssh-1::/srv/box', path: '/srv/box', hostId: 'ssh:box', lastActivityAt: 500 },
        { id: 'wsl-1::/tmp/work/app', path: '/tmp/work/app', hostId: 'local', lastActivityAt: 10 },
        { id: 'wsl-2::/tmp/work/other', path: '/tmp/work/other', hostId: 'local', lastActivityAt: 20 },
      ]
      const nativeResolved = await resolveOrcaWorktree(
        h.path('.orca/cli/bin/orca'),
        async () => ({
          code: 0,
          stdout: JSON.stringify({ ok: true, result: { worktrees: wslWorktrees } }),
          stderr: '',
        }),
        { platform: 'linux', wslDistro: 'Ubuntu', cwd: '/tmp/work/app/sub', preferCwd: true },
      )
      assert.deepEqual(nativeResolved, {
        selector: 'id:wsl-1::/tmp/work/app',
        fallback: false,
        path: '/tmp/work/app',
      })
      // ADR-0153: a start in one folder takes the worktree that holds it, listed under its Windows path or not at all.
      const exactIn = (cwd: string, folder?: boolean) =>
        resolveOrcaWorktree(
          h.path('.orca/cli/bin/orca'),
          async (_file, args) => ({
            code: args[0] === 'worktree' && !args.includes('--environment') ? 0 : 1,
            stdout: JSON.stringify({
              ok: true,
              result: {
                worktrees: [
                  ...wslWorktrees,
                  {
                    id: 'unc-1',
                    path: '\\\\wsl.localhost\\Ubuntu\\srv\\demo',
                    hostId: 'local',
                    lastActivityAt: 1,
                  },
                ],
              },
            }),
            stderr: '',
          }),
          {
            platform: 'linux',
            wslDistro: 'Ubuntu',
            cwd,
            preferCwd: true,
            exact: true,
            ...(folder ? { folder: true } : {}),
          },
        )
      assert.deepEqual(await exactIn('/srv/demo/sub'), {
        selector: 'id:unc-1',
        fallback: false,
        path: '/srv/demo',
      })
      assert.equal(await exactIn('/srv/elsewhere'), null)
      assert.equal(
        await exactIn('/srv/demo/sub', true),
        null,
        'a folder workspace is not the worktree around it',
      )
      assert.equal(await exactIn('/tmp/work/app/sub', true), null)
      assert.deepEqual(await exactIn('/srv/demo', true), {
        selector: 'id:unc-1',
        fallback: false,
        path: '/srv/demo',
      })

      const wslEnvCalls: string[][] = []
      const wslEnvExec = async (file: string, args: readonly string[]) => {
        wslEnvCalls.push([file, ...args])
        if (args[0] === 'worktree' && !args.includes('--environment')) {
          return {
            code: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                worktrees: [],
                hostScope: {
                  hostIds: [],
                  omittedHostIds: ['runtime:wsl%3Aubuntu'],
                  omittedHostSelectors: [
                    { hostId: 'runtime:wsl%3Aubuntu', selector: '--environment "Ubuntu (WSL)"' },
                  ],
                },
              },
            }),
            stderr: '',
          }
        }
        if (args[0] === 'worktree' && args.includes('--environment')) {
          return {
            code: 0,
            stdout: JSON.stringify({ ok: true, result: { worktrees: wslWorktrees } }),
            stderr: '',
          }
        }
        return {
          code: 0,
          stdout: JSON.stringify({
            ok: true,
            result: { outcome: { kind: 'structured', sessionId: 'chat-wsl-1' } },
          }),
          stderr: '',
        }
      }
      const rtWsl = await createRuntime({
        env: { ...h.env, WSL_DISTRO_NAME: 'Ubuntu' },
        desktop: { platform: 'linux', wslMount: h.path('mnt'), exec: wslEnvExec },
        orcaShim: setup.orcaShim,
      })
      const winOrca = h.path('mnt/c/orca/orca.exe')
      const wslLaunch = await launchAgyInOrcaChat(rtWsl, {
        account: { ref: 'agy:main', family: 'agy', isMain: true },
        prompt: 'check wsl chat',
        installed: [{ id: 'orca', executable: winOrca }],
      })
      assert.equal(wslLaunch.ok, true)
      const wslLaunchArgs = wslEnvCalls.find((c) => c[1] === 'agent' && c[2] === 'launch')
      assert.ok(wslLaunchArgs)
      const envIdx = wslLaunchArgs.indexOf('--environment')
      assert.equal(wslLaunchArgs[envIdx + 1], 'wsl:ubuntu')
      const wtIdx2 = wslLaunchArgs.indexOf('--worktree')
      assert.equal(wslLaunchArgs[wtIdx2 + 1], 'id:wsl-2::/tmp/work/other')

      const envListFallback = await resolveOrcaWorktree(
        winOrca,
        async (_file, args) => {
          if (args[0] === 'environment' && args[1] === 'list') {
            return {
              code: 0,
              stdout: JSON.stringify({
                ok: true,
                result: {
                  environments: [
                    {
                      id: 'wsl:custom-id',
                      name: 'Ubuntu (WSL)',
                      orcadDeployment: { kind: 'wsl', distro: 'Ubuntu' },
                    },
                  ],
                },
              }),
              stderr: '',
            }
          }
          if (args[0] === 'worktree' && args.includes('wsl:custom-id')) {
            return {
              code: 0,
              stdout: JSON.stringify({ ok: true, result: { worktrees: wslWorktrees } }),
              stderr: '',
            }
          }
          return { code: 0, stdout: JSON.stringify({ ok: true, result: { worktrees: [] } }), stderr: '' }
        },
        { platform: 'linux', wslDistro: 'Ubuntu' },
      )
      assert.deepEqual(envListFallback, {
        selector: 'id:wsl-2::/tmp/work/other',
        environment: 'wsl:custom-id',
        fallback: false,
      })
    })
  })

  it('opens historical agy sessions in Orca Chat with worktree + transcript path and supports terminal in-place resume', async () => {
    await withFakeHome(async (h) => {
      const setup = await seedAgyWithShim(h, { activeShim: true })
      const projDir = h.path('work/demo-app')
      await mkdir(projDir, { recursive: true })
      const sid = '11111111-2222-3333-4444-555555555555'
      await seedAgyHistoryDb(h.path('.gemini/antigravity-cli-002'), [
        { id: sid, title: 'Fix login banner', cwd: projDir, updatedAt: '2026-11-30T09:00:00.000Z' },
      ])
      const transcriptRel = `.gemini/antigravity-cli-002/brain/${sid}/.system_generated/logs/transcript.jsonl`
      await h.write(transcriptRel, '{"type":"PLANNER_RESPONSE","content":"hi"}\n')

      const calls: { file: string; args: readonly string[] }[] = []
      const exec = async (file: string, args: readonly string[]) => {
        calls.push({ file, args })
        if (args[0] === 'worktree') {
          return {
            code: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                worktrees: [
                  { id: `repo-1::${projDir}`, path: projDir, lastActivityAt: 100 },
                  { id: 'repo-2::/other/busy', path: '/other/busy', lastActivityAt: 900 },
                ],
              },
            }),
            stderr: '',
          }
        }
        if (args[0] === 'terminal' && args[1] === 'create') {
          return {
            code: 0,
            stdout: JSON.stringify({ ok: true, result: { terminal: { handle: 'term_resumed' } } }),
            stderr: '',
          }
        }
        return {
          code: 0,
          stdout: JSON.stringify({
            ok: true,
            result: { launch: { outcome: { kind: 'structured', handle: 'orca_session_id:chat-hist-1' } } },
          }),
          stderr: '',
        }
      }

      const rt = await createRuntime({
        env: h.env,
        desktop: { platform: 'darwin', appDirs: setup.appDirs, exec },
        orcaShim: setup.orcaShim,
      })
      try {
        const res = await openHistorySession(rt, { id: sid, lang: 'en' })
        assert.equal(res.opened, true)
        assert.equal(res.surface, 'chat')
        assert.equal(res.account, 'agy:002')
        assert.equal(res.worktreeFallback, false)
        const launch = calls.find((c) => c.args[0] === 'agent' && c.args[1] === 'launch')
        assert.ok(launch)
        const wtIdx = launch.args.indexOf('--worktree')
        assert.equal(launch.args[wtIdx + 1], `id:repo-1::${projDir}`)
        const promptArg = launch.args.find((a) => a.startsWith('--prompt='))
        const promptText = promptArg ? promptArg.slice('--prompt='.length) : ''
        assert.ok(promptText.includes('Fix login banner'))
        assert.ok(promptText.includes(sid))
        assert.ok(promptText.includes(h.path(transcriptRel)))

        const termOpen = await openHistorySession(rt, { id: sid, surface: 'terminal' })
        assert.equal(termOpen.opened, true)
        assert.equal(termOpen.surface, 'terminal')
        const created = calls.find((c) => c.args[0] === 'terminal' && c.args[1] === 'create')
        assert.equal(created?.args[created.args.indexOf('--worktree') + 1], `path:${projDir}`)
        assert.equal(termOpen.orcaTerminal, 'term_resumed')
        assert.ok(calls.some((c) => c.args.join(' ') === 'terminal switch --terminal term_resumed --json'))
        const m = /ask --run '([a-f0-9]{16})'/.exec(termOpen.command ?? '')
        assert.ok(m?.[1])
        await fakeHost(h, 'agy')
        const code = await cmdAsk(
          {
            positionals: [],
            flags: new Map([
              ['run', m[1]],
              ['state-dir', rt.paths.stateDir],
            ]),
            rest: [],
          },
          { out: () => {}, err: () => {} },
          rt,
        )
        assert.equal(code, 0)
        const recs = await readHostLog(h, 'agy')
        const rec = recs[recs.length - 1]
        assert.ok(rec?.argv.includes('--app_data_dir=antigravity-cli-002'))
        assert.ok(rec?.argv.includes('--conversation'))
        assert.ok(rec?.argv.includes(sid))
      } finally {
        await closeHistory(rt)
      }
    })
  })

  it('supports `sideby orca surface`, Panel `/api/orca/surface`, and `/api/history/open` without leaking orcaSessionId', async () => {
    await withFakeHome(async (h) => {
      const setup = await seedAgyWithShim(h, { activeShim: true })
      const sid = '22222222-2222-3333-4444-555555555555'
      await seedAgyHistoryDb(h.path('.gemini/antigravity-cli-002'), [
        { id: sid, title: 'Refactor panel', updatedAt: '2026-11-30T09:30:00.000Z' },
      ])

      const preview = await sideby(h, ['orca', 'surface', 'terminal', '--json'])
      assert.equal(preview.code, 10)
      const previewJson = checkSchema('orca-surface', preview.out)
      assert.equal(previewJson.changed, true)
      assert.equal(previewJson.applied, false)

      const applied = await sideby(h, ['orca', 'surface', 'terminal', '--yes', '--json'])
      assert.equal(applied.code, 0)
      const appliedJson = checkSchema('orca-surface', applied.out)
      assert.equal(appliedJson.surface, 'terminal')
      assert.equal(appliedJson.applied, true)

      const exec = async (_file: string, args: readonly string[]) => {
        if (args[0] === 'worktree') {
          return { code: 0, stdout: JSON.stringify({ ok: true, result: { worktrees: [] } }), stderr: '' }
        }
        return {
          code: 0,
          stdout: JSON.stringify({
            ok: true,
            result: {
              outcome: {
                kind: 'structured',
                sessionId: 'secret-orca-id',
                handle: 'orca_session_id:secret-orca-id',
              },
            },
          }),
          stderr: '',
        }
      }
      const rt = await createRuntime({
        env: h.env,
        desktop: { platform: 'darwin', appDirs: setup.appDirs, exec },
        orcaShim: setup.orcaShim,
      })
      let panel!: ReturnType<typeof createPanelHandler>
      const server = createServer((req, res) => {
        void panel(req, res)
      })
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
      try {
        const addr = server.address() as { port: number }
        panel = createPanelHandler({ runtime: rt, allowedHosts: [`127.0.0.1:${addr.port}`] })
        const origin = `http://127.0.0.1:${addr.port}`
        const post = async (path: string, body: unknown) => {
          const r = await fetch(`${origin}${path}`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              origin,
              'x-sideby-token': panel.token,
            },
            body: JSON.stringify(body),
          })
          return { status: r.status, body: (await r.json()) as Record<string, unknown> }
        }
        const st1 = await post('/api/orca/status', {})
        assert.equal(st1.status, 200)
        assert.equal(st1.body.surface, 'terminal')

        const sw = await post('/api/orca/surface', { surface: 'chat' })
        assert.equal(sw.status, 200)
        assert.equal(sw.body.surface, 'chat')

        const ho = await post('/api/history/open', { id: sid, surface: 'chat', lang: 'zh' })
        assert.equal(ho.status, 200)
        assert.equal(ho.body.opened, true)
        assert.equal(ho.body.surface, 'chat')
        assert.equal('orcaSessionId' in ho.body, false, 'Panel must never receive raw orcaSessionId')
      } finally {
        await new Promise<void>((r) => {
          server.close(() => r())
          server.closeAllConnections()
        })
        await closeHistory(rt)
      }
    })
  })

  it('launches blank single-account Orca Chats with cwd intent, pre-binding, folder workspace fallback, and enriched quota fields', async () => {
    await withFakeHome(async (h) => {
      const setup = await seedAgyWithShim(h, { activeShim: true, orcaSurface: 'chat' })
      await h.write('.gemini/antigravity-cli/antigravity-oauth-token', 'tok-1', 0o600)
      const obs1 = '2026-12-21T10:00:00.000Z'
      const obs2 = '2026-12-21T10:05:00.000Z'
      await h.write(
        '.local/state/sideby/quota/agy/main.fetched.json',
        JSON.stringify({
          version: 1,
          attemptedAt: obs1,
          quota: {
            status: 'ok',
            observedAt: obs1,
            source: 'cli',
            windows: [
              {
                name: 'Gemini Models',
                label: 'Gemini Models',
                windowMinutes: 300,
                usedPercent: 85,
                resetsAt: '2026-12-21T14:00:00.000Z',
              },
            ],
          },
        }),
      )
      await h.write(
        '.local/state/sideby/quota/agy/002.fetched.json',
        JSON.stringify({
          version: 1,
          attemptedAt: obs2,
          quota: {
            status: 'ok',
            observedAt: obs2,
            source: 'cli',
            windows: [
              {
                name: 'Gemini Models',
                label: 'Gemini Models',
                windowMinutes: 300,
                usedPercent: 10,
                resetsAt: '2026-12-21T16:00:00.000Z',
              },
            ],
          },
        }),
      )

      const folderDir = h.path('my-folder')
      await mkdir(folderDir, { recursive: true })
      const launchCalls: string[][] = []
      const exec = async (_bin: string, args: readonly string[]) => {
        if (args[0] === 'worktree' && args[1] === 'list') {
          return {
            code: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                worktrees: [
                  {
                    id: 'wt-other',
                    path: h.path('other-repo'),
                    displayName: 'other-repo',
                    lastActivityAt: 10,
                  },
                ],
              },
            }),
            stderr: '',
          }
        }
        if (args[0] === 'agent' && args[1] === 'launch') {
          launchCalls.push([...args])
          return {
            code: 0,
            stdout: JSON.stringify({
              ok: true,
              result: { outcome: { kind: 'structured', sessionId: 'blank-chat-1' } },
            }),
            stderr: '',
          }
        }
        return { code: 0, stdout: '{"ok":true}', stderr: '' }
      }

      const rt = await createRuntime({
        env: h.env,
        now: () => new Date('2026-12-21T11:00:00.000Z'),
        desktop: { platform: 'darwin', appDirs: setup.appDirs, exec },
        orcaShim: setup.orcaShim,
      })

      const chats = await rt.orcaResolveChats([])
      checkSchema('orca-chats', JSON.stringify({ schemaVersion: 1, ...chats }))
      assert.equal(chats.quotaUpdatedAt, obs1, 'the oldest number shown (ADR-0164)')
      const optMain = chats.options.find((o) => o.ref === 'agy:main')
      const opt002 = chats.options.find((o) => o.ref === 'agy:002')
      assert.equal(optMain?.remainingPercent, 15)
      assert.equal(optMain?.state, 'low')
      assert.equal(optMain?.resetsAt, '2026-12-21T14:00:00.000Z')
      assert.equal(opt002?.remainingPercent, 90)
      assert.equal(opt002?.state, 'ok')
      assert.equal(opt002?.autoPicked, true)

      const launched = await launchBlankAgyInOrcaChat(rt, {
        account: 'agy:main',
        cwd: folderDir,
        workspaceName: 'my-folder',
      })
      assert.equal(launched.ok, true)
      if (launched.ok) {
        assert.equal(launched.account, 'agy:main')
        assert.equal(launched.defaultMode, 'auto')
        assert.equal(launched.defaultLabel, 'agy002')
        assert.equal(launched.worktree, `path:${folderDir}`)
        assert.equal(launched.worktreeName, 'my-folder')
        assert.equal(launched.workspaceLabel, 'my-folder')
      }
      assert.equal(launchCalls.length, 1)
      assert.equal(
        launchCalls[0]?.some((a) => a.startsWith('--prompt')),
        false,
      )

      const claimed = await claimOrcaBlankLaunchIntent(h.path('.local/state/sideby'), {
        cwd: folderDir,
        now: new Date('2026-12-21T11:00:05.000Z'),
      })
      assert.equal(claimed?.account, 'agy:main')
      assert.equal(
        await claimOrcaBlankLaunchIntent(h.path('.local/state/sideby'), {
          cwd: folderDir,
          now: new Date('2026-12-21T11:00:06.000Z'),
        }),
        null,
      )
      const binding = await readOrcaChatBinding(h.path('.local/state/sideby'), 'blank-chat-1', 'agy')
      assert.equal(binding, 'agy:main')

      let reads = 0
      const midway = {
        get aborted() {
          return reads++ > 0
        },
      } as AbortSignal
      const stopped = await launchBlankAgyInOrcaChat(rt, {
        account: 'agy:main',
        cwd: folderDir,
        signal: midway,
      })
      assert.equal(stopped.ok, false)
      assert.equal(launchCalls.length, 1, 'a cancel that arrives while the intent is written opens no Chat')
      assert.equal(
        await claimOrcaBlankLaunchIntent(h.path('.local/state/sideby'), {
          cwd: folderDir,
          now: new Date('2026-12-21T11:00:07.000Z'),
        }),
        null,
        'and leaves no intent for the next Chat',
      )

      const expiredWrite = await writeOrcaBlankLaunchIntent(h.path('.local/state/sideby'), {
        account: 'agy:002',
        cwd: folderDir,
        now: new Date('2026-12-21T11:00:00.000Z'),
      })
      assert.equal((await stat(expiredWrite.path)).mode & 0o777, 0o600)
      assert.equal(
        await claimOrcaBlankLaunchIntent(h.path('.local/state/sideby'), {
          cwd: folderDir,
          now: new Date('2026-12-21T11:02:00.000Z'),
        }),
        null,
      )

      const noWsExec = async (_bin: string, args: readonly string[]) => {
        if (args[0] === 'worktree')
          return { code: 0, stdout: '{"ok":true,"result":{"worktrees":[]}}', stderr: '' }
        return {
          code: 1,
          stdout: JSON.stringify({
            ok: false,
            error: { code: 'selector_not_found', message: 'No active workspace' },
          }),
          stderr: '',
        }
      }
      const rtNoWs = await createRuntime({
        env: h.env,
        now: () => new Date('2026-12-21T11:00:00.000Z'),
        desktop: { platform: 'darwin', appDirs: setup.appDirs, exec: noWsExec },
        orcaShim: setup.orcaShim,
      })
      const failed = await launchBlankAgyInOrcaChat(rtNoWs, { account: 'agy:002' })
      assert.equal(failed.ok, false)
      if (!failed.ok) assert.equal(failed.reason, 'no-workspace')
      assert.equal(
        await claimOrcaBlankLaunchIntent(h.path('.local/state/sideby'), {
          now: new Date('2026-12-21T11:00:05.000Z'),
        }),
        null,
      )
    })
  })
})
