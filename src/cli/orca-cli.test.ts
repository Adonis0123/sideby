// WHY: ADR-0096 tests for `runAgyShim`, `sideby orca` subcommands + schema validation, and Doctor `orca.*` warnings.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import {
  accountGeneration,
  bindOrcaChatIfAbsent,
  orcaChatBindingsV2Dir,
  readOrcaChatBinding,
  writeOrcaSetupMeta,
} from '../core/orca-chat-bindings.ts'
import { writeOrcaChatIntent } from '../core/orca-chat-launch.ts'
import { isOrcaChatSwitchedToAgy } from '../core/orca-chat-record.ts'
import { orcaShimDir } from '../core/orca-shim.ts'
import { quotaStoreFile, writeQuotaStore } from '../core/quota-store.ts'
import { agyFamily } from '../families/agy/index.ts'
import { createRuntime } from '../runtime.ts'
import type { Account } from '../types.ts'
import type { AcpBackendProcess } from './agy-acp-proxy.ts'
import { runAgyShim } from './agy-shim.ts'
import { checkSchema, runMain, sideby } from './cli-test-helpers.ts'

async function seedAgyAccounts(
  h: {
    write: (rel: string, data: string, mode?: number) => Promise<unknown>
    path: (rel: string) => string
    bin: string
  },
  opts: { with003?: boolean; signedOut002?: boolean } = {},
) {
  await h.write('.gemini/antigravity-cli/settings.json', '{}')
  await h.write('.gemini/antigravity-cli-002/settings.json', '{}')
  if (!opts.signedOut002) {
    await h.write('.gemini/antigravity-cli-002/antigravity-oauth-token', 'tok-2', 0o600)
  }
  if (opts.with003) {
    await h.write('.gemini/antigravity-cli-003/settings.json', '{}')
    await h.write('.gemini/antigravity-cli-003/antigravity-oauth-token', 'tok-3', 0o600)
  }
  await h.write(
    '.config/sideby/config.json',
    JSON.stringify({
      aliases: {
        agy002: 'agy:002',
        ...(opts.with003 ? { agy003: 'agy:003' } : {}),
      },
    }),
  )
  await writeFile(join(h.bin, 'agy'), '#!/bin/sh\necho real-agy\n', { mode: 0o755 })
}

async function seedAgyQuota(stateDir: string, name: string, usedPercent: number) {
  const day = 24 * 60 * 60_000
  const observed = new Date(Date.now() - day).toISOString()
  await writeQuotaStore(quotaStoreFile(stateDir, 'agy', name), {
    version: 1,
    attemptedAt: observed,
    quota: {
      status: 'ok',
      observedAt: observed,
      source: 'cli',
      windows: [
        {
          label: '7d',
          name: 'Gemini Models',
          windowMinutes: 10080,
          usedPercent,
          resetsAt: new Date(Date.now() + 6 * day).toISOString(),
        },
      ],
    },
  })
}

const fakeOrcaClean = {
  findBin: async () => '/usr/local/bin/orca',
  run: async (_bin: string, args: readonly string[]) => {
    if (args[0] === 'account') {
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          ok: true,
          result: {
            accounts: [],
            activeAccountId: null,
            selectedAccountId: null,
            chatAgySignedOut: false,
            chatUsesAgy: true,
          },
        }),
      }
    }
    if (args[0] === 'agent' && args[1] === 'show') {
      const id = args[2] ?? ''
      if (id.startsWith('old-') || id.startsWith('unconfirmed-')) {
        return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { places: [] } }) }
      }
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          ok: true,
          result: {
            places: [
              {
                orcaSessionId: id,
                kind: 'chat',
                agent: 'antigravity',
                state: 'working',
                title: 'Antigravity Chat',
                lastAssistantMessage: null,
                updatedAt: Date.now(),
              },
            ],
          },
        }),
      }
    }
    if (args[0] === 'agent' && args[1] === 'read') {
      return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { entries: [] } }) }
    }
    return { exitCode: 0, stdout: '{"ok":true}' }
  },
}

describe('sideby orca CLI, agy-shim, and Doctor (ADR-0096)', () => {
  it('routes bound and unbound Orca acp Chats by pinned target, cached quota, or fallback to main without spawning /usage', async () => {
    await withFakeHome(async (h) => {
      await seedAgyAccounts(h, { with003: true })
      const stateDir = h.path('.local/state/sideby')
      const baseEnv = { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-auto-1' }
      const spawned: Array<{
        bin: string
        args: readonly string[]
        account?: string
        flag?: string
        shimActive?: string
      }> = []
      const spawner = async (bin: string, args: readonly string[], env: NodeJS.ProcessEnv) => {
        spawned.push({
          bin,
          args,
          account: env.SIDEBY_ACCOUNT,
          flag: env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE,
          shimActive: env.SIDEBY_AGY_SHIM_ACTIVE,
        })
        return 0
      }
      const errs: string[] = []
      const io = { err: (s: string) => errs.push(s) }

      // WHY: `acp --help`/`-help`/`--version` run in a Chat shell must pass through without creating a binding (ADR-0096).
      for (const probeArgs of [
        ['acp', '--help'],
        ['acp', '-help'],
        ['acp', '--version'],
      ]) {
        assert.equal(
          await runAgyShim(probeArgs, io, { env: baseEnv, spawnHost: spawner, inspectOrca: fakeOrcaClean }),
          0,
        )
        assert.equal(spawned.at(-1)?.account, undefined)
        assert.equal(spawned.at(-1)?.shimActive, '1')
        assert.equal(await readOrcaChatBinding(stateDir, 'chat-auto-1', 'agy'), null)
      }

      // WHY: when no quota is cached, auto picks agy:main first and binds it to the Chat id.
      assert.equal(
        await runAgyShim(['acp'], io, { env: baseEnv, spawnHost: spawner, inspectOrca: fakeOrcaClean }),
        0,
      )
      assert.equal(spawned.at(-1)?.account, 'agy:main')
      assert.equal(spawned.at(-1)?.flag, undefined)
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-auto-1', 'agy'), 'agy:main')

      // WHY: once cached quota shows 003 has most headroom, a new Chat picks agy:003 even when reused later.
      await seedAgyQuota(stateDir, 'main', 80)
      await seedAgyQuota(stateDir, '002', 60)
      await seedAgyQuota(stateDir, '003', 10)
      const env2 = { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-auto-2' }
      assert.equal(
        await runAgyShim(['acp', '--cwd', '/tmp'], io, {
          env: env2,
          spawnHost: spawner,
          inspectOrca: fakeOrcaClean,
        }),
        0,
      )
      assert.equal(spawned.at(-1)?.account, 'agy:003')
      assert.ok(spawned.at(-1)?.args.some((x) => x.startsWith('--app_data_dir=')))
      assert.equal(spawned.at(-1)?.flag, '1')

      // WHY: waking chat-auto-1 stays on agy:main regardless of new target or higher quota elsewhere.
      assert.equal((await sideby(h, ['orca', 'target', 'agy002', '--yes', '--json'])).code, 0)
      assert.equal(
        await runAgyShim(['acp'], io, { env: baseEnv, spawnHost: spawner, inspectOrca: fakeOrcaClean }),
        0,
      )
      assert.equal(spawned.at(-1)?.account, 'agy:main')

      // WHY: a brand-new Chat obeys the pinned config.orca.target (agy:002).
      const env3 = { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-pinned-3' }
      assert.equal(
        await runAgyShim(['acp'], io, { env: env3, spawnHost: spawner, inspectOrca: fakeOrcaClean }),
        0,
      )
      assert.equal(spawned.at(-1)?.account, 'agy:002')
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-pinned-3', 'agy'), 'agy:002')

      // WHY: configured families.agy.args reaches both existing bound Chats and brand-new Chats (ADR-0097 F12).
      const baseCfg = JSON.parse(await readFile(h.path('.config/sideby/config.json'), 'utf8')) as Record<
        string,
        unknown
      >
      await writeFile(
        h.path('.config/sideby/config.json'),
        JSON.stringify({ ...baseCfg, families: { agy: { args: ['--model', 'family-model'] } } }),
      )
      assert.equal(
        await runAgyShim(['acp'], io, { env: env3, spawnHost: spawner, inspectOrca: fakeOrcaClean }),
        0,
      )
      assert.equal(spawned.at(-1)?.account, 'agy:002')
      assert.ok(spawned.at(-1)?.args.includes('--model'))
      assert.ok(spawned.at(-1)?.args.includes('family-model'))
      assert.ok(spawned.at(-1)?.args.some((x) => x.startsWith('--app_data_dir=')))
      const env4 = { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-family-args-new' }
      assert.equal(
        await runAgyShim(['acp'], io, { env: env4, spawnHost: spawner, inspectOrca: fakeOrcaClean }),
        0,
      )
      assert.equal(spawned.at(-1)?.account, 'agy:002')
      assert.ok(spawned.at(-1)?.args.includes('--model'))
      assert.ok(spawned.at(-1)?.args.includes('family-model'))
      assert.ok(spawned.at(-1)?.args.some((x) => x.startsWith('--app_data_dir=')))

      // WHY: Orca 1.4.282 sets `title` to the first user message and records `{ kind: 'message', role: 'user' }` before spawning `agy acp`,
      // and may return `places: []` on a new Chat or retry after startup error; both must confirm and route (ADR-0096).
      // With `config.orca.autoTag` on, brand-new Chats also trigger best-effort `orca chat rename` concurrently without blocking launch.
      assert.equal((await sideby(h, ['orca', 'auto-tag', 'on', '--yes', '--json'])).code, 0)
      const renamedCalls: Array<{ session: string; name: string }> = []
      for (const [chatId, showPlaces, readResult, expectedName, failRename] of [
        [
          'chat-orca-first-msg',
          [
            {
              orcaSessionId: 'chat-orca-first-msg',
              kind: 'chat',
              agent: 'antigravity',
              state: 'working',
              title: 'hi',
              lastAssistantMessage: null,
              updatedAt: Date.now(),
            },
          ],
          {
            kind: 'chat',
            agent: 'antigravity',
            limited: false,
            entries: [{ kind: 'message', role: 'user', text: 'hi' }],
          },
          '[agy002] hi',
          false,
        ],
        [
          'chat-orca-empty-places-retry',
          [],
          {
            kind: 'chat',
            agent: 'antigravity',
            limited: false,
            entries: [
              { kind: 'message', role: 'user', text: 'ggello' },
              { kind: 'error', text: 'Antigravity stopped before it finished starting.' },
            ],
          },
          '[agy002] ggello',
          true,
        ],
      ] as const) {
        assert.equal(
          await runAgyShim(['acp'], io, {
            env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: chatId },
            spawnHost: spawner,
            inspectOrca: {
              findBin: async () => '/usr/local/bin/orca',
              run: async (bin, args) => {
                if (args[0] === 'agent' && args[1] === 'show') {
                  return {
                    exitCode: 0,
                    stdout: JSON.stringify({ ok: true, result: { places: showPlaces } }),
                  }
                }
                if (args[0] === 'agent' && args[1] === 'read') {
                  return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: readResult }) }
                }
                if (args[0] === 'chat' && args[1] === 'rename') {
                  const sIdx = args.indexOf('--session')
                  const nIdx = args.indexOf('--name')
                  renamedCalls.push({ session: args[sIdx + 1] ?? '', name: args[nIdx + 1] ?? '' })
                  return failRename
                    ? { exitCode: 1, stdout: '{"ok":false,"error":{"message":"boom"}}' }
                    : { exitCode: 0, stdout: '{"ok":true}' }
                }
                return fakeOrcaClean.run(bin, args)
              },
            },
          }),
          0,
        )
        assert.equal(spawned.at(-1)?.account, 'agy:002')
        assert.equal(await readOrcaChatBinding(stateDir, chatId, 'agy'), 'agy:002')
        assert.deepEqual(renamedCalls.at(-1), { session: chatId, name: expectedName })
      }
      // WHY: waking an already-bound Chat must never re-run auto-tag rename (ADR-0096).
      const renamesBeforeWake = renamedCalls.length
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-orca-first-msg' },
          spawnHost: spawner,
          inspectOrca: {
            findBin: async () => '/usr/local/bin/orca',
            run: async (bin, args) => {
              if (args[0] === 'chat' && args[1] === 'rename') {
                renamedCalls.push({ session: 'unexpected', name: 'unexpected' })
              }
              return fakeOrcaClean.run(bin, args)
            },
          },
        }),
        0,
      )
      assert.equal(renamedCalls.length, renamesBeforeWake)

      // WHY: Orca 1.4.299+ launches Chats with `--gemini-dir ~/.gemini --app-data-dir ../.../orca/agy-sessions/<id>`.
      // Extra Accounts strip the isolated slot flags to use `--app_data_dir=antigravity-cli-<name>`, `agy:main` keeps
      // Orca's isolated slot flags, pre-existing unbound isolated slots with `.db` recover to `agy:main`, and foreign
      // `--gemini-dir` overrides pass through untouched.
      const isoSlotArgs = [
        'acp',
        '--dangerously-skip-permissions',
        '--gemini-dir',
        h.path('.gemini'),
        '--app-data-dir',
        '../Library/Application Support/orca/agy-sessions/iso-new-002',
      ]
      assert.equal(
        await runAgyShim(isoSlotArgs, io, {
          env: {
            ...h.env,
            ORCA_STRUCTURED_SESSION: '1',
            ORCA_AGENT_SESSION_ID: 'chat-iso-002',
            ORCA_USER_DATA_PATH: h.path('Library/Application Support/orca'),
          },
          spawnHost: spawner,
          inspectOrca: {
            findBin: async () => '/usr/local/bin/orca',
            run: async (bin, args) => {
              if (args[0] === 'agent' && args[1] === 'show') {
                return {
                  exitCode: 0,
                  stdout: JSON.stringify({
                    ok: true,
                    result: {
                      places: [
                        {
                          orcaSessionId: 'chat-iso-002',
                          kind: 'chat',
                          agent: 'antigravity',
                          state: 'working',
                          title: 'Iso test',
                          lastAssistantMessage: null,
                          updatedAt: Date.now(),
                        },
                      ],
                    },
                  }),
                }
              }
              if (args[0] === 'agent' && args[1] === 'read') {
                return {
                  exitCode: 0,
                  stdout: JSON.stringify({
                    ok: true,
                    result: {
                      kind: 'chat',
                      agent: 'antigravity',
                      limited: false,
                      entries: [{ kind: 'message', role: 'user', text: 'Iso test' }],
                    },
                  }),
                }
              }
              if (args[0] === 'chat' && args[1] === 'rename') {
                const sIdx = args.indexOf('--session')
                const nIdx = args.indexOf('--name')
                renamedCalls.push({ session: args[sIdx + 1] ?? '', name: args[nIdx + 1] ?? '' })
                return { exitCode: 0, stdout: '{"ok":true}' }
              }
              return fakeOrcaClean.run(bin, args)
            },
          },
        }),
        0,
      )
      assert.equal(spawned.at(-1)?.account, 'agy:002')
      assert.equal(spawned.at(-1)?.flag, '1')
      assert.equal(spawned.at(-1)?.args[0], '--app_data_dir=antigravity-cli-002')
      assert.equal(spawned.at(-1)?.args.includes('--gemini-dir'), false)
      assert.equal(spawned.at(-1)?.args.includes('--app-data-dir'), false)
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-iso-002', 'agy'), 'agy:002')
      assert.deepEqual(renamedCalls.at(-1), { session: 'chat-iso-002', name: '[agy002] Iso test' })

      // WHY: routing an isolated slot to `agy:main` must keep Orca's isolated dir flags so migrated DBs remain accessible.
      assert.equal((await sideby(h, ['orca', 'target', 'agy:main', '--yes', '--json'])).code, 0)
      const isoMainArgs = [
        'acp',
        '--dangerously-skip-permissions',
        '--gemini-dir',
        h.path('.gemini'),
        '--app-data-dir',
        '../Library/Application Support/orca/agy-sessions/iso-new-main',
      ]
      assert.equal(
        await runAgyShim(isoMainArgs, io, {
          env: {
            ...h.env,
            ORCA_STRUCTURED_SESSION: '1',
            ORCA_AGENT_SESSION_ID: 'chat-iso-main',
            ORCA_USER_DATA_PATH: h.path('Library/Application Support/orca'),
          },
          spawnHost: spawner,
          inspectOrca: fakeOrcaClean,
        }),
        0,
      )
      assert.equal(spawned.at(-1)?.account, 'agy:main')
      assert.equal(spawned.at(-1)?.flag, undefined)
      assert.ok(spawned.at(-1)?.args.includes('--app-data-dir'))
      assert.ok(
        spawned.at(-1)?.args.includes('../Library/Application Support/orca/agy-sessions/iso-new-main'),
      )
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-iso-main', 'agy'), 'agy:main')

      // WHY: an unbound pre-existing isolated slot created before upgrading the shim already holds its `.db` under
      // Orca's `agy-sessions/<id>` and must recover onto `agy:main` instead of failing closed on wake.
      await h.write(
        'Library/Application Support/orca/agy-sessions/iso-legacy-main/conversations/conv-old.db',
        'sqlite',
      )
      const isoLegacyArgs = [
        'acp',
        '--dangerously-skip-permissions',
        '--gemini-dir',
        h.path('.gemini'),
        '--app-data-dir',
        '../Library/Application Support/orca/agy-sessions/iso-legacy-main',
      ]
      assert.equal(
        await runAgyShim(isoLegacyArgs, io, {
          env: {
            ...h.env,
            ORCA_STRUCTURED_SESSION: '1',
            ORCA_AGENT_SESSION_ID: 'chat-iso-legacy-main',
            ORCA_USER_DATA_PATH: h.path('Library/Application Support/orca'),
          },
          spawnHost: spawner,
          inspectOrca: {
            findBin: async () => '/usr/local/bin/orca',
            run: async (bin, args) => {
              if (args[0] === 'agent' && args[1] === 'show') {
                return {
                  exitCode: 0,
                  stdout: JSON.stringify({
                    ok: true,
                    result: {
                      places: [
                        {
                          orcaSessionId: 'chat-iso-legacy-main',
                          kind: 'chat',
                          agent: 'antigravity',
                          state: 'done',
                          title: 'Earlier chat',
                          lastAssistantMessage: 'Already replied',
                          updatedAt: Date.now(),
                        },
                      ],
                    },
                  }),
                }
              }
              return fakeOrcaClean.run(bin, args)
            },
          },
        }),
        0,
      )
      assert.equal(spawned.at(-1)?.account, 'agy:main')
      assert.ok(
        spawned.at(-1)?.args.includes('../Library/Application Support/orca/agy-sessions/iso-legacy-main'),
      )
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-iso-legacy-main', 'agy'), 'agy:main')

      // WHY: transient Orca inspect failure must fail closed even when an isolated slot contains a `.db` file, and
      // an isolated slot whose owner symlink points to a non-main Account must refuse `agy:main` recovery (ADR-0096).
      await h.write(
        'Library/Application Support/orca/agy-sessions/iso-flaky/conversations/conv-flaky.db',
        'sqlite',
      )
      const isoFlakyArgs = [
        'acp',
        '--dangerously-skip-permissions',
        '--gemini-dir',
        h.path('.gemini'),
        '--app-data-dir',
        '../Library/Application Support/orca/agy-sessions/iso-flaky',
      ]
      assert.equal(
        await runAgyShim(isoFlakyArgs, io, {
          env: {
            ...h.env,
            ORCA_STRUCTURED_SESSION: '1',
            ORCA_AGENT_SESSION_ID: 'chat-iso-flaky',
            ORCA_USER_DATA_PATH: h.path('Library/Application Support/orca'),
          },
          spawnHost: spawner,
          inspectOrca: {
            findBin: async () => '/usr/local/bin/orca',
            run: async (bin, args) => {
              if (args[0] === 'agent' && args[1] === 'read') return { exitCode: 1, stdout: '' }
              return fakeOrcaClean.run(bin, args)
            },
          },
        }),
        1,
      )
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-iso-flaky', 'agy'), null)

      await h.write(
        'Library/Application Support/orca/agy-sessions/iso-other-owner/conversations/conv-other.db',
        'sqlite',
      )
      await h.mkdir('.gemini/antigravity-cli-002/mcp')
      await symlink(
        h.path('.gemini/antigravity-cli-002/mcp'),
        h.path('Library/Application Support/orca/agy-sessions/iso-other-owner/mcp'),
      )
      const isoOtherOwnerArgs = [
        'acp',
        '--dangerously-skip-permissions',
        '--gemini-dir',
        h.path('.gemini'),
        '--app-data-dir',
        '../Library/Application Support/orca/agy-sessions/iso-other-owner',
      ]
      assert.equal(
        await runAgyShim(isoOtherOwnerArgs, io, {
          env: {
            ...h.env,
            ORCA_STRUCTURED_SESSION: '1',
            ORCA_AGENT_SESSION_ID: 'chat-iso-other-owner',
            ORCA_USER_DATA_PATH: h.path('Library/Application Support/orca'),
          },
          spawnHost: spawner,
          inspectOrca: {
            findBin: async () => '/usr/local/bin/orca',
            run: async (bin, args) => {
              if (args[0] === 'agent' && args[1] === 'show') {
                return {
                  exitCode: 0,
                  stdout: JSON.stringify({
                    ok: true,
                    result: {
                      places: [
                        {
                          orcaSessionId: 'chat-iso-other-owner',
                          kind: 'chat',
                          agent: 'antigravity',
                          state: 'done',
                          title: 'Other owner',
                          lastAssistantMessage: 'Replied',
                          updatedAt: Date.now(),
                        },
                      ],
                    },
                  }),
                }
              }
              return fakeOrcaClean.run(bin, args)
            },
          },
        }),
        1,
      )
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-iso-other-owner', 'agy'), null)

      // WHY: a Chat switched here from another AI shows that AI's replies but never held an Antigravity conversation, so
      // it starts and binds without a launch intent or a tag; any other record, slot or a resume flag stays refused.
      const { DatabaseSync } = await import('node:sqlite')
      const dbFile = h.path('Library/Application Support/orca/agent-session-domain.db')
      const orcaDb = new DatabaseSync(dbFile)
      orcaDb.exec(`PRAGMA journal_mode = WAL;
        CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
        CREATE TABLE agent_session_past_conversations (session_id TEXT, provider TEXT, native_id TEXT)`)
      const configFile = h.path('.config/sideby/config.json')
      const savedConfig = await readFile(configFile, 'utf8').catch(() => null)
      const parsedConfig = JSON.parse(savedConfig ?? '{}')
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({ ...parsedConfig, orca: { ...parsedConfig.orca, autoTag: true } }),
      )
      const intentDir = join(stateDir, 'orca-chat', 'intents')
      await writeOrcaChatIntent(stateDir, { prompt: 'earlier question', account: 'agy:002' })
      const intents = (await readdir(intentDir)).sort()
      assert.ok(intents.length > 0)
      const handoff = { providerHandoff: { fromProvider: 'codex' }, providerHandleChain: [] as unknown }
      const cases: Array<
        [string, object, boolean, { held?: true; other?: true; past?: true; resume?: true; userOnly?: true }?]
      > = [
        ['switched-new', handoff, true],
        ['switched-user-only', handoff, true, { userOnly: true }],
        ['switched-elsewhere', { ...handoff, providerHandleChain: [{}] }, false],
        ['switched-null-chain', { ...handoff, providerHandleChain: null }, false],
        ['switched-object-from', { ...handoff, providerHandoff: { fromProvider: {} } }, false],
        ['switched-never', { providerHandleChain: [] }, false],
        ['switched-held', handoff, false, { held: true }],
        ['switched-other-slot', handoff, false, { other: true }],
        ['switched-and-back', handoff, false, { past: true }],
        ['switched-resume', handoff, false, { resume: true }],
      ]
      for (const [id, record, starts, opt = {}] of cases) {
        const name = createHash('sha256')
          .update(opt.other ? 'another-chat' : id)
          .digest('hex')
          .slice(0, 32)
        const slot = `Library/Application Support/orca/agy-sessions/${name}`
        await h.mkdir(`${slot}/conversations`)
        if (opt.held) await h.write(`${slot}/conversations/c.db.migrating`, 'sqlite')
        orcaDb
          .prepare('INSERT INTO agent_session_records VALUES (?, ?)')
          .run(id, JSON.stringify({ schemaVersion: 2, provider: 'antigravity', ...record }))
        if (opt.past)
          orcaDb
            .prepare('INSERT INTO agent_session_past_conversations VALUES (?, ?, ?)')
            .run(id, 'antigravity', 'x')
        const before = spawned.length
        const renames: string[] = []
        const code = await runAgyShim(
          [
            'acp',
            '--gemini-dir',
            h.path('.gemini'),
            '--app-data-dir',
            `../${slot}`,
            ...(opt.resume ? ['--resume', '11111111-2222-4333-8444-555555555555'] : []),
          ],
          io,
          {
            env: {
              ...h.env,
              ORCA_STRUCTURED_SESSION: '1',
              ORCA_AGENT_SESSION_ID: id,
              ORCA_USER_DATA_PATH: h.path('Library/Application Support/orca'),
            },
            spawnHost: spawner,
            inspectOrca: {
              findBin: async () => '/usr/local/bin/orca',
              run: async (bin, args) => {
                if (args[0] === 'chat') renames.push(args.join(' '))
                if (args[0] !== 'agent' || args[1] !== 'read') return fakeOrcaClean.run(bin, args)
                return {
                  exitCode: 0,
                  stdout: JSON.stringify({
                    ok: true,
                    result: {
                      kind: 'chat',
                      agent: 'antigravity',
                      limited: false,
                      entries: [
                        { kind: 'message', role: 'user', text: 'earlier question' },
                        ...(opt.userOnly
                          ? []
                          : [{ kind: 'message', role: 'assistant', text: 'reply from the other AI' }]),
                        { kind: 'error', text: 'Antigravity stopped before it finished starting.' },
                      ],
                    },
                  }),
                }
              },
            },
          },
        )
        assert.equal(code, starts ? 0 : 1, id)
        assert.equal(spawned.length - before, starts ? 1 : 0, id)
        assert.equal((await readOrcaChatBinding(stateDir, id, 'agy')) !== null, starts, id)
        assert.deepEqual(renames, [], id)
        assert.deepEqual((await readdir(intentDir)).sort(), intents, id)
      }
      const closedId = 'switched-new'
      const closedSlot = h.path(
        `Library/Application Support/orca/agy-sessions/${createHash('sha256').update(closedId).digest('hex').slice(0, 32)}`,
      )
      assert.equal(await isOrcaChatSwitchedToAgy(closedSlot, closedId), true)
      orcaDb.close()
      assert.equal(await isOrcaChatSwitchedToAgy(closedSlot, closedId), false)
      assert.deepEqual(
        (await readdir(h.path('Library/Application Support/orca'))).filter((f) => /-(wal|shm)$/.test(f)),
        [],
      )
      await rm(intentDir, { recursive: true, force: true })
      if (savedConfig === null) await rm(configFile, { force: true })
      else await writeFile(configFile, savedConfig)

      // WHY: non-default `--gemini-dir` (e.g. Orca managed account home) must still pass straight through untouched.
      const foreignArgs = [
        'acp',
        '--gemini-dir',
        h.path('Library/Application Support/orca/managed-home'),
        '--app-data-dir',
        '../agy-sessions/iso-foreign',
      ]
      assert.equal(
        await runAgyShim(foreignArgs, io, {
          env: {
            ...h.env,
            ORCA_STRUCTURED_SESSION: '1',
            ORCA_AGENT_SESSION_ID: 'chat-iso-foreign',
            ORCA_USER_DATA_PATH: h.path('Library/Application Support/orca'),
          },
          spawnHost: spawner,
          inspectOrca: fakeOrcaClean,
        }),
        0,
      )
      assert.equal(spawned.at(-1)?.account, undefined)
      assert.deepEqual(spawned.at(-1)?.args, foreignArgs)
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-iso-foreign', 'agy'), null)

      // WHY: an unbound Chat whose context was cleared starts a fresh conversation (no prior turns to resume)
      // and keeps its existing tab title rather than being overwritten by auto-tag.
      const clearedRenames: string[][] = []
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: {
            ...h.env,
            ORCA_STRUCTURED_SESSION: '1',
            ORCA_AGENT_SESSION_ID: 'chat-context-cleared-prompt',
          },
          spawnHost: spawner,
          inspectOrca: {
            findBin: async () => '/usr/local/bin/orca',
            run: async (bin, args) => {
              if (args[0] === 'chat' && args[1] === 'rename') {
                clearedRenames.push([...args])
                return { exitCode: 0, stdout: '{"ok":true}' }
              }
              if (args[0] === 'agent' && args[1] === 'show') {
                return {
                  exitCode: 0,
                  stdout: JSON.stringify({
                    ok: true,
                    result: {
                      places: [
                        {
                          orcaSessionId: 'chat-context-cleared-prompt',
                          kind: 'chat',
                          agent: 'antigravity',
                          state: 'done',
                          title: 'Workspace',
                          lastAssistantMessage: null,
                          updatedAt: Date.now(),
                        },
                      ],
                    },
                  }),
                }
              }
              if (args[0] === 'agent' && args[1] === 'read') {
                return {
                  exitCode: 0,
                  stdout: JSON.stringify({
                    ok: true,
                    result: {
                      kind: 'chat',
                      agent: 'antigravity',
                      limited: false,
                      entries: [
                        { kind: 'message', role: 'system', text: 'Context cleared' },
                        { kind: 'message', role: 'user', text: 'hi' },
                        { kind: 'error', text: 'Antigravity stopped before it finished starting.' },
                      ],
                    },
                  }),
                }
              }
              return fakeOrcaClean.run(bin, args)
            },
          },
        }),
        0,
      )
      assert.ok(await readOrcaChatBinding(stateDir, 'chat-context-cleared-prompt', 'agy'))
      assert.deepEqual(clearedRenames, [])

      // WHY: a cleared Chat with no user prompt yet (and places still empty) is also a fresh unbound context.
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: {
            ...h.env,
            ORCA_STRUCTURED_SESSION: '1',
            ORCA_AGENT_SESSION_ID: 'chat-context-cleared-empty',
          },
          spawnHost: spawner,
          inspectOrca: {
            findBin: async () => '/usr/local/bin/orca',
            run: async (bin, args) => {
              if (args[0] === 'agent' && args[1] === 'show') {
                return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { places: [] } }) }
              }
              if (args[0] === 'agent' && args[1] === 'read') {
                return {
                  exitCode: 0,
                  stdout: JSON.stringify({
                    ok: true,
                    result: {
                      kind: 'chat',
                      agent: 'antigravity',
                      limited: false,
                      entries: [{ kind: 'message', role: 'system', text: 'Context cleared' }],
                    },
                  }),
                }
              }
              return fakeOrcaClean.run(bin, args)
            },
          },
        }),
        0,
      )
      assert.ok(await readOrcaChatBinding(stateDir, 'chat-context-cleared-empty', 'agy'))

      assert.equal((await sideby(h, ['orca', 'auto-tag', 'off', '--yes', '--json'])).code, 0)
    })
  })

  it('fails closed on missing session id, disabled/missing/recreated/signed-out/exhausted accounts, and Orca managed conflicts', async () => {
    await withFakeHome(async (h) => {
      await seedAgyAccounts(h)
      const stateDir = h.path('.local/state/sideby')
      const acc2: Account = {
        ref: 'agy:002',
        family: 'agy',
        name: '002',
        isMain: false,
        dir: h.path('.gemini/antigravity-cli-002'),
        kind: 'subscription',
      }
      const now = new Date('2026-11-30T00:00:00Z')
      let spawns = 0
      const spawner = async () => {
        spawns++
        return 0
      }
      const errs: string[] = []
      const io = { err: (s: string) => errs.push(s) }

      // WHY: invalid/missing ORCA_AGENT_SESSION_ID must never silently fall back to main.
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1' },
          spawnHost: spawner,
          inspectOrca: fakeOrcaClean,
        }),
        1,
      )
      assert.equal(spawns, 0)

      // WHY: Orca 1.4.290+ shared ACP server strips ORCA_AGENT_SESSION_ID and sets ORCA_SHARED_TOOL_PROCESS_PROVIDER;
      // with multiple agy accounts, runAgyShim starts the ACP multiplexing proxy to route per-session across accounts.
      await h.write('.gemini/antigravity-cli-002/conversations/existing-002.db', 'sqlite')
      assert.equal((await sideby(h, ['orca', 'target', 'agy002', '--yes', '--json'])).code, 0)
      const clientIn = new PassThrough()
      const clientOut = new PassThrough()
      const clientMsgs: Array<Record<string, unknown>> = []
      let clientWaiter: (() => void) | null = null
      let clientBuf = ''
      clientOut.setEncoding('utf8')
      clientOut.on('data', (chunk: string) => {
        clientBuf += chunk
        for (;;) {
          const nl = clientBuf.indexOf('\n')
          if (nl === -1) break
          const line = clientBuf.slice(0, nl).trim()
          clientBuf = clientBuf.slice(nl + 1)
          if (line) {
            clientMsgs.push(JSON.parse(line) as Record<string, unknown>)
            clientWaiter?.()
            clientWaiter = null
          }
        }
      })
      const nextClientMsg = async (pred: (m: Record<string, unknown>) => boolean) => {
        for (;;) {
          const idx = clientMsgs.findIndex(pred)
          if (idx !== -1) return clientMsgs.splice(idx, 1)[0]!
          await new Promise<void>((r) => {
            clientWaiter = r
          })
        }
      }

      const spawnedBackends: Array<{
        account: string
        args: readonly string[]
        methods: string[]
        permReplies: Array<Record<string, unknown>>
      }> = []
      const spawnBackend = (
        _bin: string,
        args: readonly string[],
        env: Record<string, string | undefined>,
      ): AcpBackendProcess => {
        const stdin = new PassThrough()
        const stdout = new PassThrough()
        const rec = {
          account: env.SIDEBY_ACCOUNT ?? 'unknown',
          args: [...args],
          methods: [] as string[],
          permReplies: [] as Array<Record<string, unknown>>,
        }
        spawnedBackends.push(rec)
        let exitCb: ((code: number | null, signal: NodeJS.Signals | null) => void) | undefined
        let buf = ''
        stdin.setEncoding('utf8')
        stdin.on('data', (chunk: string) => {
          buf += chunk
          for (;;) {
            const nl = buf.indexOf('\n')
            if (nl === -1) break
            const line = buf.slice(0, nl).trim()
            buf = buf.slice(nl + 1)
            if (!line) continue
            const msg = JSON.parse(line) as Record<string, unknown>
            if (typeof msg.method === 'string') {
              rec.methods.push(msg.method)
              if (msg.method === 'initialize') {
                stdout.write(
                  `${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { agentInfo: { name: rec.account } } })}\n`,
                )
              } else if (msg.method === 'authenticate') {
                stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { ok: true } })}\n`)
              } else if (msg.method === 'session/new') {
                stdout.write(
                  `${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: `sid-${rec.account}` } })}\n`,
                )
              } else if (msg.method === 'session/load') {
                const p = msg.params as { sessionId?: string }
                stdout.write(
                  `${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: p.sessionId, owner: rec.account } })}\n`,
                )
              } else if (msg.method === 'session/prompt') {
                const p = msg.params as { sessionId?: string }
                stdout.write(
                  `${JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: p.sessionId, text: 'hi' } })}\n`,
                )
                stdout.write(
                  `${JSON.stringify({ jsonrpc: '2.0', id: 77, method: 'session/request_permission', params: { sessionId: p.sessionId } })}\n`,
                )
                stdout.write(
                  `${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn', owner: rec.account } })}\n`,
                )
              }
            } else if (msg.id !== undefined) {
              rec.permReplies.push(msg)
            }
          }
        })
        return {
          stdin,
          stdout,
          kill: () => exitCb?.(0, 'SIGTERM'),
          onExit: (cb) => {
            exitCb = cb
          },
        }
      }

      const proxyDone = runAgyShim(['acp'], io, {
        env: {
          ...h.env,
          ORCA_STRUCTURED_SESSION: '1',
          ORCA_SHARED_TOOL_PROCESS_PROVIDER: 'antigravity',
        },
        spawnHost: spawner,
        inspectOrca: fakeOrcaClean,
        acpProxy: { clientIn, clientOut, spawnBackend },
      })

      clientIn.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } })}\n`,
      )
      const initRes = await nextClientMsg((m) => m.id === 1)
      assert.deepEqual(initRes.result, { agentInfo: { name: 'agy:main' } })

      clientIn.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'authenticate', params: { methodId: 'oauth' } })}\n`,
      )
      await nextClientMsg((m) => m.id === 2)

      clientIn.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'session/new', params: { cwd: '/tmp' } })}\n`,
      )
      const newRes = await nextClientMsg((m) => m.id === 3)
      assert.deepEqual(newRes.result, { sessionId: 'sid-agy:002' })

      clientIn.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'session/prompt', params: { sessionId: 'sid-agy:002', prompt: [] } })}\n`,
      )
      const updateMsg = await nextClientMsg((m) => m.method === 'session/update')
      assert.deepEqual(updateMsg.params, { sessionId: 'sid-agy:002', text: 'hi' })
      const permReq = await nextClientMsg((m) => m.method === 'session/request_permission')
      clientIn.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: permReq.id, result: { outcome: { outcome: 'selected' } } })}\n`,
      )
      const promptRes = await nextClientMsg((m) => m.id === 4)
      assert.deepEqual(promptRes.result, { stopReason: 'end_turn', owner: 'agy:002' })

      // WHY: a stale loginExpiredAt from a transient `/usage` probe must not block session/load or live session/prompt.
      await writeQuotaStore(quotaStoreFile(stateDir, 'agy', '002'), {
        version: 1,
        attemptedAt: '2026-12-04T13:23:01.000Z',
        loginExpiredAt: '2026-12-04T13:23:01.000Z',
        quota: { status: 'ok', windows: [], observedAt: '2026-12-04T13:00:00.000Z', source: 'agy /usage' },
      })
      clientIn.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'session/load', params: { sessionId: 'existing-002' } })}\n`,
      )
      const loadRes = await nextClientMsg((m) => m.id === 5)
      assert.deepEqual(loadRes.result, { sessionId: 'existing-002', owner: 'agy:002' })
      await rm(quotaStoreFile(stateDir, 'agy', '002'), { force: true })

      clientIn.end()
      assert.equal(await proxyDone, 0)
      assert.equal(spawnedBackends.length, 2)
      const b002 = spawnedBackends.find((b) => b.account === 'agy:002')!
      assert.ok(b002.args.some((a) => a.startsWith('--app_data_dir=') && a.includes('antigravity-cli-002')))
      assert.deepEqual(b002.methods.slice(0, 5), [
        'initialize',
        'authenticate',
        'session/new',
        'session/prompt',
        'session/load',
      ])
      assert.equal(b002.permReplies.length, 1)
      assert.equal(b002.permReplies[0]!.id, 77)
      assert.equal((await sideby(h, ['orca', 'target', 'auto', '--yes', '--json'])).code, 0)

      // WHY: a restored older Chat omitted by setup snapshot stays unconfirmed under both auto and pinned targets (ADR-0096 F02).
      await writeOrcaSetupMeta(stateDir, {
        setupAt: new Date(Date.now() - 1_000).toISOString(),
        snapshotComplete: true,
      })
      for (const modeTarget of ['auto', 'agy002']) {
        assert.equal((await sideby(h, ['orca', 'target', modeTarget, '--yes', '--json'])).code, 0)
        assert.equal(
          await runAgyShim(['acp'], io, {
            env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'old-missed-1' },
            spawnHost: spawner,
            inspectOrca: fakeOrcaClean,
          }),
          1,
        )
        assert.equal(await readOrcaChatBinding(stateDir, 'old-missed-1', 'agy'), null)
      }
      assert.equal((await sideby(h, ['orca', 'target', 'auto', '--yes', '--json'])).code, 0)

      // WHY: incomplete setup snapshot fails closed even when Orca `updatedAt` looks recent (ADR-0096 F02).
      await writeOrcaSetupMeta(stateDir, {
        setupAt: new Date(Date.now() - 10_000).toISOString(),
        snapshotComplete: false,
      })
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-incomplete-snap' },
          spawnHost: spawner,
          inspectOrca: fakeOrcaClean,
        }),
        1,
      )
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-incomplete-snap', 'agy'), null)
      await writeOrcaSetupMeta(stateDir, {
        setupAt: new Date(Date.now() - 1_000).toISOString(),
        snapshotComplete: true,
      })

      // WHY: generic recent Chat stays unconfirmed if `agent read` fails, is limited, or returns prior assistant/tool turns (ADR-0096 F02).
      for (const [id, readRes] of [
        ['unconfirmed-timeout', { exitCode: 1, stdout: '' }],
        [
          'unconfirmed-one-turn',
          {
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                kind: 'chat',
                agent: 'antigravity',
                limited: false,
                entries: [
                  { kind: 'message', role: 'user', text: 'earlier question' },
                  { kind: 'message', role: 'assistant', text: 'earlier reply' },
                ],
              },
            }),
          },
        ],
        [
          'unconfirmed-limited-history',
          {
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                kind: 'chat',
                agent: 'antigravity',
                limited: true,
                entries: [{ kind: 'message', role: 'user', text: 'hi' }],
              },
            }),
          },
        ],
        [
          'unconfirmed-other-system',
          {
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                kind: 'chat',
                agent: 'antigravity',
                limited: false,
                entries: [
                  { kind: 'message', role: 'system', text: 'Session note' },
                  { kind: 'message', role: 'user', text: 'hi' },
                ],
              },
            }),
          },
        ],
      ] as const) {
        assert.equal(
          await runAgyShim(['acp'], io, {
            env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: id },
            spawnHost: spawner,
            inspectOrca: {
              findBin: async () => '/usr/local/bin/orca',
              run: async (bin, args) => {
                if (args[0] === 'agent' && args[1] === 'show') {
                  return {
                    exitCode: 0,
                    stdout: JSON.stringify({
                      ok: true,
                      result: {
                        places: [
                          {
                            orcaSessionId: id,
                            kind: 'chat',
                            agent: 'antigravity',
                            state: 'working',
                            title: 'Antigravity Chat',
                            lastAssistantMessage: null,
                            updatedAt: Date.now(),
                          },
                        ],
                      },
                    }),
                  }
                }
                if (args[0] === 'agent' && args[1] === 'read') return readRes
                return fakeOrcaClean.run(bin, args)
              },
            },
          }),
          1,
        )
        assert.equal(await readOrcaChatBinding(stateDir, id, 'agy'), null)
      }

      // WHY: Orca native account switching rejects unreadable bindings, disabled main, and valid bound main/non-main/pre-existing Chats (ADR-0096 F03).
      const accMain: Account = {
        ref: 'agy:main',
        family: 'agy',
        name: 'main',
        isMain: true,
        dir: h.path('.gemini/antigravity-cli'),
        kind: 'subscription',
      }
      await bindOrcaChatIfAbsent(stateDir, 'chat-nonmain', acc2, 'agy', now, { origin: 'shim' })
      await bindOrcaChatIfAbsent(stateDir, 'chat-bound-main', accMain, 'agy', now, { origin: 'shim' })
      await bindOrcaChatIfAbsent(stateDir, 'chat-preexisting-main', accMain, 'agy', now, {
        origin: 'pre-existing',
      })
      const badHash = createHash('sha256').update('chat-bad-shard').digest('hex')
      await mkdir(join(orcaChatBindingsV2Dir(stateDir), 'by-id', badHash.slice(0, 2)), {
        recursive: true,
        mode: 0o700,
      })
      await writeFile(
        join(orcaChatBindingsV2Dir(stateDir), 'by-id', badHash.slice(0, 2), `${badHash}.json`),
        '{corrupt',
        { mode: 0o600 },
      )
      const orcaConflict = {
        findBin: async () => '/usr/local/bin/orca',
        run: async () => ({
          exitCode: 0,
          stdout: JSON.stringify({
            ok: true,
            result: { accounts: [{ id: 'x' }], activeAccountId: 'x', selectedAccountId: 'x' },
          }),
        }),
      }
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-bad-shard' },
          spawnHost: spawner,
          inspectOrca: orcaConflict,
        }),
        1,
      )
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-bound-main' },
          spawnHost: spawner,
          inspectOrca: orcaConflict,
        }),
        1,
      )
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-preexisting-main' },
          spawnHost: spawner,
          inspectOrca: orcaConflict,
        }),
        1,
      )
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-nonmain' },
          spawnHost: spawner,
          inspectOrca: orcaConflict,
        }),
        1,
      )
      assert.equal((await sideby(h, ['disable', 'agy:main', '--json'])).code, 0)
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-bound-main' },
          spawnHost: spawner,
          inspectOrca: orcaConflict,
        }),
        1,
      )
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-preexisting-main' },
          spawnHost: spawner,
          inspectOrca: orcaConflict,
        }),
        1,
      )
      assert.equal((await sideby(h, ['enable', 'agy:main', '--json'])).code, 0)
      assert.equal(spawns, 0)

      // Unbound under Orca native switching passes through cleanly without touching Orca's launch.
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-unbound-native' },
          spawnHost: spawner,
          inspectOrca: orcaConflict,
        }),
        0,
      )
      assert.equal(spawns, 1)

      // WHY: legacy `sideby run <acct> -- acp` cannot overwrite an existing sticky Chat binding (ADR-0096 F01).
      const hNonMain = createHash('sha256').update('chat-nonmain').digest('hex')
      const nonMainShard = join(
        orcaChatBindingsV2Dir(stateDir),
        'by-id',
        hNonMain.slice(0, 2),
        `${hNonMain}.json`,
      )
      const shardBeforeRun = await readFile(nonMainShard, 'utf8')
      const legacyOverwrite = await sideby(h, ['run', 'agy:main', '--', 'acp'], {
        ORCA_STRUCTURED_SESSION: '1',
        ORCA_AGENT_SESSION_ID: 'chat-nonmain',
      })
      assert.equal(legacyOverwrite.code, 1)
      assert.equal(await readFile(nonMainShard, 'utf8'), shardBeforeRun)

      // WHY: an alias that injects `acp` cannot overwrite an existing sticky Chat binding either (ADR-0096 F01).
      const cfgBeforeAlias = JSON.parse(await readFile(h.path('.config/sideby/config.json'), 'utf8')) as {
        aliases?: Record<string, unknown>
      }
      await writeFile(
        h.path('.config/sideby/config.json'),
        JSON.stringify({
          ...cfgBeforeAlias,
          aliases: { ...(cfgBeforeAlias.aliases ?? {}), agyacp: { account: 'agy:main', args: ['acp'] } },
        }),
      )
      const aliasOverwrite = await sideby(h, ['run', 'agyacp'], {
        ORCA_STRUCTURED_SESSION: '1',
        ORCA_AGENT_SESSION_ID: 'chat-nonmain',
      })
      assert.equal(aliasOverwrite.code, 1)
      assert.equal(await readFile(nonMainShard, 'utf8'), shardBeforeRun)

      // WHY: disabling agy:002 blocks waking chat-nonmain both normally and under managedActive.
      assert.equal((await sideby(h, ['disable', 'agy:002', '--json'])).code, 0)
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-nonmain' },
          spawnHost: spawner,
          inspectOrca: fakeOrcaClean,
        }),
        1,
      )
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-nonmain' },
          spawnHost: spawner,
          inspectOrca: orcaConflict,
        }),
        1,
      )
      assert.equal((await sideby(h, ['enable', 'agy:002', '--json'])).code, 0)

      // WHY: recreating the account directory invalidates the stored generation (bound-missing -> fail), pinning the old inode while creating the new dir on Linux ext4.
      const oldDir = `${acc2.dir}.removed`
      await rename(acc2.dir, oldDir)
      await mkdir(acc2.dir, { recursive: true })
      await rm(oldDir, { recursive: true, force: true })
      await h.write('.gemini/antigravity-cli-002/settings.json', '{}')
      await h.write('.gemini/antigravity-cli-002/antigravity-oauth-token', 'tok-2', 0o600)
      assert.notEqual(await accountGeneration(acc2.dir), undefined)
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-nonmain' },
          spawnHost: spawner,
          inspectOrca: fakeOrcaClean,
        }),
        1,
      )

      // WHY: pinned signed-out target fails closed; exhausted 100% quota across all enabled accounts fails closed.
      await seedAgyQuota(stateDir, 'main', 100)
      await seedAgyQuota(stateDir, '002', 100)
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-exhausted' },
          spawnHost: spawner,
          inspectOrca: fakeOrcaClean,
        }),
        1,
      )
      assert.equal(spawns, 1)

      // WHY: `sideby resume agy -- --app_data_dir=...` enforces sticky Chat bindings and disabled status (ADR-0096 F01),
      // while Orca 1.4.299+ isolated `agy-sessions/<id>` slots route cleanly to the bound account.
      await bindOrcaChatIfAbsent(stateDir, 'chat-resume-bound', acc2, 'agy', now, { origin: 'shim' })
      const rtResumeConflict = await createRuntime({
        env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-resume-bound' },
      })
      await assert.rejects(
        () => rtResumeConflict.resumeLaunch('agy', ['--app_data_dir=antigravity-cli', 'acp']),
        (err: { code?: string }) => err.code === 'conflict',
      )
      const resumeIso = await rtResumeConflict.resumeLaunch('agy', [
        'acp',
        '--gemini-dir',
        h.path('.gemini'),
        '--app-data-dir',
        '../Library/Application Support/orca/agy-sessions/slot-resume',
      ])
      assert.equal(resumeIso.account?.ref, 'agy:002')
      assert.ok(resumeIso.launch.args.includes('--app_data_dir=antigravity-cli-002'))
      assert.ok(!resumeIso.launch.args.includes('--gemini-dir'))

      const rtResumeUnboundNoShim = await createRuntime({
        env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-resume-unbound' },
      })
      const resumeUnboundNoShim = await rtResumeUnboundNoShim.resumeLaunch('agy', [
        'acp',
        '--gemini-dir',
        h.path('.gemini'),
        '--app-data-dir',
        '../Library/Application Support/orca/agy-sessions/slot-unbound',
      ])
      assert.equal(resumeUnboundNoShim.account, undefined)
      assert.equal(resumeUnboundNoShim.launch.env.SIDEBY_AGY_SHIM_ACTIVE, '1')

      const shimDir = orcaShimDir(h.path(''), h.env)
      const shimFile = join(shimDir, 'agy')
      await mkdir(shimDir, { recursive: true })
      await writeFile(shimFile, '#!/bin/sh\n# sideby orca-shim v2\n', { mode: 0o755 })
      const shimPathEnv = { ...h.env, PATH: `${shimDir}:${h.env.PATH ?? ''}` }
      const rtResumeInherited = await createRuntime({
        env: {
          ...shimPathEnv,
          ORCA_STRUCTURED_SESSION: '1',
          ORCA_SHARED_TOOL_PROCESS_PROVIDER: 'antigravity',
          AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1',
        },
      })
      const resumeInherited = await rtResumeInherited.resumeLaunch('agy', ['acp'])
      assert.equal(resumeInherited.account, undefined)
      assert.equal(resumeInherited.launch.env.SIDEBY_AGY_SHIM_ACTIVE, undefined)
      assert.equal(resumeInherited.launch.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, undefined)

      assert.equal((await sideby(h, ['disable', 'agy:main', '--json'])).code, 0)
      const rtResumeMainDisabled = await createRuntime({
        env: { ...shimPathEnv, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-resume-unbound' },
      })
      const resumeMainDisabled = await rtResumeMainDisabled.resumeLaunch('agy', [
        'acp',
        '--gemini-dir',
        h.path('.gemini'),
        '--app-data-dir',
        '../Library/Application Support/orca/agy-sessions/slot-unbound',
      ])
      assert.equal(resumeMainDisabled.account, undefined)
      assert.equal(resumeMainDisabled.launch.env.SIDEBY_AGY_SHIM_ACTIVE, undefined)
      assert.equal((await sideby(h, ['disable', 'agy:002', '--json'])).code, 0)
      await assert.rejects(() => rtResumeMainDisabled.resumeLaunch('agy', ['acp']), /disabled/i)
      assert.equal((await sideby(h, ['enable', 'agy:main', '--json'])).code, 0)
      assert.equal((await sideby(h, ['enable', 'agy:002', '--json'])).code, 0)
      await rm(shimFile, { force: true })

      // WHY: shared ACP proxy must validate `checkArgs` so `agy:main` keeps an Orca isolated slot cleanly.
      const isoClientIn = new PassThrough()
      const isoClientOut = new PassThrough()
      const isoOutBuf: Array<{ id?: unknown; result?: unknown; error?: unknown }> = []
      let onIsoInit!: () => void
      const isoInitReady = new Promise<void>((r) => {
        onIsoInit = r
      })
      isoClientOut.on('data', (chunk: Buffer) => {
        for (const line of chunk.toString('utf8').split('\n')) {
          if (!line.trim()) continue
          const msg = JSON.parse(line) as { id?: unknown; result?: unknown; error?: unknown }
          isoOutBuf.push(msg)
          if (msg.id === 1) onIsoInit()
        }
      })
      const isoSharedArgs = [
        'acp',
        '--gemini-dir',
        h.path('.gemini'),
        '--app-data-dir',
        '../Library/Application Support/orca/agy-sessions/slot-shared',
      ]
      const isoSharedDone = runAgyShim(isoSharedArgs, io, {
        env: {
          ...h.env,
          ORCA_STRUCTURED_SESSION: '1',
          ORCA_SHARED_TOOL_PROCESS_PROVIDER: 'antigravity',
        },
        spawnHost: spawner,
        inspectOrca: fakeOrcaClean,
        acpProxy: {
          clientIn: isoClientIn,
          clientOut: isoClientOut,
          spawnBackend: (_bin, bArgs) => {
            const stdin = new PassThrough()
            const stdout = new PassThrough()
            let exitCb: ((code: number | null, signal: NodeJS.Signals | null) => void) | undefined
            stdin.on('data', (chunk: Buffer) => {
              for (const line of chunk.toString('utf8').split('\n')) {
                if (!line.trim()) continue
                const msg = JSON.parse(line) as { id?: unknown; method?: string }
                if (msg.method === 'initialize') {
                  stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { bArgs } })}\n`)
                }
              }
            })
            return {
              stdin,
              stdout,
              kill: () => exitCb?.(0, 'SIGTERM'),
              onExit: (cb) => {
                exitCb = cb
              },
            }
          },
        },
      })
      isoClientIn.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`)
      await isoInitReady
      isoClientIn.end()
      assert.equal(await isoSharedDone, 0)
      const isoInit = isoOutBuf.find((m) => m.id === 1) as { result?: { bArgs?: string[] } } | undefined
      assert.ok(
        isoInit?.result?.bArgs?.includes('../Library/Application Support/orca/agy-sessions/slot-shared'),
      )

      // WHY: shared ACP proxy fails closed when all accounts are disabled and never spawns after shutdown during async prep.
      assert.equal((await sideby(h, ['disable', 'agy:main', '--json'])).code, 0)
      assert.equal((await sideby(h, ['disable', 'agy:002', '--json'])).code, 0)
      const disClientIn = new PassThrough()
      const disClientOut = new PassThrough()
      let disSpawns = 0
      let onDisResp!: (msg: { id?: unknown; error?: { message?: string } }) => void
      const disResp = new Promise<{ id?: unknown; error?: { message?: string } }>((r) => {
        onDisResp = r
      })
      disClientOut.on('data', (chunk: Buffer) => {
        for (const line of chunk.toString('utf8').split('\n')) {
          if (line.trim()) onDisResp(JSON.parse(line) as { id?: unknown; error?: { message?: string } })
        }
      })
      const disDone = runAgyShim(isoSharedArgs, io, {
        env: {
          ...h.env,
          ORCA_STRUCTURED_SESSION: '1',
          ORCA_SHARED_TOOL_PROCESS_PROVIDER: 'antigravity',
        },
        spawnHost: spawner,
        inspectOrca: fakeOrcaClean,
        acpProxy: {
          clientIn: disClientIn,
          clientOut: disClientOut,
          spawnBackend: () => {
            disSpawns++
            return { stdin: new PassThrough(), stdout: new PassThrough(), kill: () => {}, onExit: () => {} }
          },
        },
      })
      disClientIn.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'initialize', params: {} })}\n`)
      const disMsg = await disResp
      disClientIn.end()
      assert.equal(await disDone, 0)
      assert.equal(disSpawns, 0)
      assert.match(disMsg.error?.message ?? '', /all agy accounts are disabled/)
      assert.equal((await sideby(h, ['enable', 'agy:main', '--json'])).code, 0)
      assert.equal((await sideby(h, ['enable', 'agy:002', '--json'])).code, 0)

      const cancelClientIn = new PassThrough()
      const cancelClientOut = new PassThrough()
      let cancelSpawns = 0
      let prepStarted!: () => void
      const prepStartedReady = new Promise<void>((r) => {
        prepStarted = r
      })
      let finishPrep!: () => void
      const prepGate = new Promise<void>((r) => {
        finishPrep = r
      })
      const cancelDone = runAgyShim(isoSharedArgs, io, {
        env: {
          ...h.env,
          ORCA_STRUCTURED_SESSION: '1',
          ORCA_SHARED_TOOL_PROCESS_PROVIDER: 'antigravity',
        },
        spawnHost: spawner,
        inspectOrca: fakeOrcaClean,
        prepareLaunch: async (acc, raw) => {
          prepStarted()
          await prepGate
          return {
            bin: 'agy',
            args: [...raw],
            env: { ...h.env, SIDEBY_ACCOUNT: acc.ref },
            account: acc,
            family: agyFamily,
          }
        },
        acpProxy: {
          clientIn: cancelClientIn,
          clientOut: cancelClientOut,
          spawnBackend: () => {
            cancelSpawns++
            return { stdin: new PassThrough(), stdout: new PassThrough(), kill: () => {}, onExit: () => {} }
          },
        },
      })
      cancelClientIn.write(`${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'initialize', params: {} })}\n`)
      await prepStartedReady
      cancelClientIn.end()
      assert.equal(await cancelDone, 0)
      finishPrep()
      await Promise.resolve()
      await Promise.resolve()
      assert.equal(cancelSpawns, 0)

      assert.equal((await sideby(h, ['disable', 'agy:002', '--json'])).code, 0)
      const rtResumeDisabled = await createRuntime({ env: h.env })
      await assert.rejects(
        () => rtResumeDisabled.resumeLaunch('agy', ['--app_data_dir=antigravity-cli-002']),
        /disabled/i,
      )
      assert.equal((await sideby(h, ['enable', 'agy:002', '--json'])).code, 0)

      // WHY: invalid launch args on a new unbound Chat reject without writing a sticky binding (ADR-0096 F13).
      const cfgForF13 = JSON.parse(await readFile(h.path('.config/sideby/config.json'), 'utf8')) as Record<
        string,
        unknown
      >
      await writeFile(
        h.path('.config/sideby/config.json'),
        JSON.stringify({ ...cfgForF13, families: { agy: { args: ['--app_data_dir=other'] } } }),
      )
      assert.equal((await sideby(h, ['orca', 'target', 'agy002', '--yes', '--json'])).code, 0)
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-bad-args-unbound' },
          spawnHost: spawner,
          inspectOrca: fakeOrcaClean,
        }),
        1,
      )
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-bad-args-unbound', 'agy'), null)
      await writeFile(h.path('.config/sideby/config.json'), JSON.stringify({ ...cfgForF13, families: {} }))
      await seedAgyQuota(stateDir, '002', 20)
      assert.equal((await sideby(h, ['orca', 'target', 'agy002', '--yes', '--json'])).code, 0)
      assert.equal(
        await runAgyShim(['acp'], io, {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-bad-args-unbound' },
          spawnHost: spawner,
          inspectOrca: fakeOrcaClean,
        }),
        0,
      )
      assert.equal(await readOrcaChatBinding(stateDir, 'chat-bad-args-unbound', 'agy'), 'agy:002')
      assert.equal(spawns, 2)
    })
  })

  it('validates sideby orca exit-10 vs --yes subcommands, schemas, antigravity-only snapshotting, and disabled tag errors', async () => {
    await withFakeHome(async (h) => {
      await seedAgyAccounts(h)
      const st = await sideby(h, ['orca', 'status', '--json'])
      assert.equal(st.code, 0, st.err)
      checkSchema('orca-status', st.out)

      const setupPlan = await sideby(h, ['orca', 'setup', '--json'])
      assert.equal(setupPlan.code, 10)
      assert.equal(checkSchema('orca-setup', setupPlan.out).changed, true)

      const setupYes = await sideby(h, ['orca', 'setup', '--yes', '--json'])
      assert.equal(setupYes.code, 0, setupYes.err)
      assert.equal(checkSchema('orca-setup', setupYes.out).applied, true)

      // WHY: setup must report inactive/unverified when login PATH is missing the shim or probe fails (ADR-0096 F07).
      await h.mkdir('fake-shell-missing')
      await writeFile(
        h.path('fake-shell-missing/zsh'),
        `#!/bin/sh\nprintf '__SIDEBY_PATH__%s__END__\\n' "${h.path('fake-shell-missing')}"\n`,
        { mode: 0o755 },
      )
      await writeFile(
        h.path('fake-shell-missing/bash'),
        `#!/bin/sh\nprintf '%s\\n' "${h.path('fake-shell-missing')}"\n`,
        { mode: 0o755 },
      )
      const setupMissingJson = await sideby(h, ['orca', 'setup', '--json'], {
        PATH: `${h.path('fake-shell-missing')}:${h.env.PATH ?? ''}`,
      })
      assert.equal(setupMissingJson.code, 0, setupMissingJson.err)
      const setupMissingParsed = checkSchema('orca-setup', setupMissingJson.out)
      assert.equal(setupMissingParsed.changed, false)
      assert.equal(setupMissingParsed.alreadyActive, false)
      assert.equal(setupMissingParsed.probeStatus, 'missing-from-path')

      await h.mkdir('fake-shell-fail')
      await writeFile(h.path('fake-shell-fail/zsh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
      await writeFile(h.path('fake-shell-fail/bash'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
      const setupFailedJson = await sideby(h, ['orca', 'setup', '--json'], {
        PATH: `${h.path('fake-shell-fail')}:${h.env.PATH ?? ''}`,
      })
      assert.equal(setupFailedJson.code, 0, setupFailedJson.err)
      const setupFailedParsed = checkSchema('orca-setup', setupFailedJson.out)
      assert.equal(setupFailedParsed.changed, false)
      assert.equal(setupFailedParsed.alreadyActive, false)
      assert.equal(setupFailedParsed.probeStatus, 'probe-failed')
      const setupFailedText = await sideby(h, ['orca', 'setup'], {
        PATH: `${h.path('fake-shell-fail')}:${h.env.PATH ?? ''}`,
      })
      assert.equal(setupFailedText.code, 0, setupFailedText.err)
      assert.ok(!setupFailedText.out.includes('already set up and active'))

      const tgtPlan = await sideby(h, ['orca', 'target', 'agy002', '--json'])
      assert.equal(tgtPlan.code, 10)
      checkSchema('orca-target', tgtPlan.out)
      const tgtYes = await sideby(h, ['orca', 'target', 'agy002', '--yes', '--json'])
      assert.equal(tgtYes.code, 0)
      assert.equal(checkSchema('orca-target', tgtYes.out).applied, true)

      // WHY: with the Orca shim installed, `sideby run ag -- acp ...` delegates to `runAgyShim` so pinned `orca.target`
      // and isolated `agy-sessions/<id>` routing still work under Orca 1.4.313 `agentCmdOverrides.antigravity`.
      await writeOrcaSetupMeta(h.path('.local/state/sideby'), {
        setupAt: new Date(Date.now() - 1_000).toISOString(),
        snapshotComplete: true,
      })
      await sideby(h, ['alias', 'add', 'ag', '--pick', 'agy', '--yes', '--json'])
      const pickLog = h.path('pick-override-agy.log')
      await writeFile(
        join(h.bin, 'agy'),
        `#!/bin/sh\nprintf '%s\\n' "$SIDEBY_ACCOUNT|$AGY_CLI_FORCE_FILE_TOKEN_STORAGE|$*" > "${pickLog}"\n`,
        { mode: 0o755 },
      )
      await h.write(
        '.local/bin/orca',
        `#!/bin/sh
if [ "$1" = "account" ]; then
  printf '{"ok":true,"result":{"accounts":[],"chatUsesAgy":false,"chatAgySignedOut":false}}\\n'
elif [ "$1" = "agent" ] && [ "$2" = "show" ]; then
  printf '{"ok":true,"result":{"places":[{"orcaSessionId":"%s","kind":"chat","agent":"antigravity","state":"working","title":"Antigravity Chat","lastAssistantMessage":null,"updatedAt":%s000}]}}\\n' "$3" "$(date +%s)"
elif [ "$1" = "agent" ] && [ "$2" = "read" ]; then
  printf '{"ok":true,"result":{"kind":"chat","agent":"antigravity","limited":false,"entries":[{"kind":"message","role":"user","text":"hello"}]}}\\n'
else
  printf '{"ok":true,"result":{"agents":[]}}\\n'
fi
`,
        0o755,
      )
      const pickShimEnv = {
        ...h.env,
        PATH: `${h.path('.local/bin')}:${h.env.PATH ?? ''}`,
        ORCA_STRUCTURED_SESSION: '1',
        ORCA_AGENT_SESSION_ID: 'chat-via-pick-override',
      }
      const pickViaOverride = await sideby(
        h,
        [
          'run',
          'ag',
          '--',
          'acp',
          '--dangerously-skip-permissions',
          '--gemini-dir',
          h.path('.gemini'),
          '--app-data-dir',
          '../Library/Application Support/orca/agy-sessions/slot-pick',
        ],
        pickShimEnv,
      )
      assert.equal(pickViaOverride.code, 0, pickViaOverride.err)
      assert.equal(
        await readOrcaChatBinding(h.path('.local/state/sideby'), 'chat-via-pick-override', 'agy'),
        'agy:002',
      )
      const pickLogged = await readFile(pickLog, 'utf8')
      assert.match(pickLogged, /^agy:002\|1\|--app_data_dir=antigravity-cli-002 /)
      assert.ok(!pickLogged.includes('--gemini-dir'))

      // WHY: even with the Orca shim installed, `sideby run ag` must reject non-slot dir flags rather than passing through.
      const badDirWithShim = await sideby(h, ['run', 'ag', '--', 'acp', '--gemini-dir', '/tmp/evil'], {
        ...pickShimEnv,
        ORCA_AGENT_SESSION_ID: 'chat-bad-dir-with-shim',
      })
      assert.notEqual(badDirWithShim.code, 0)
      assert.match(badDirWithShim.err, /manages the Antigravity CLI account directory/)
      assert.equal(
        await readOrcaChatBinding(h.path('.local/state/sideby'), 'chat-bad-dir-with-shim', 'agy'),
        null,
      )

      // WHY: `runAgyShim` respects `prepareLaunch` hook aborts before writing any new sticky binding.
      let abortSpawns = 0
      const abortErrs: string[] = []
      const abortCode = await runAgyShim(
        ['acp'],
        { err: (l) => abortErrs.push(l) },
        {
          env: { ...pickShimEnv, ORCA_AGENT_SESSION_ID: 'chat-hook-abort' },
          spawnHost: async () => {
            abortSpawns++
            return 0
          },
          prepareLaunch: async () => {
            throw new Error('[custom-plugin] launch blocked')
          },
        },
      )
      assert.equal(abortCode, 1)
      assert.equal(abortSpawns, 0)
      assert.match(abortErrs.join('\n'), /launch blocked/)
      assert.equal(await readOrcaChatBinding(h.path('.local/state/sideby'), 'chat-hook-abort', 'agy'), null)

      // WHY: non-antigravity shared provider must not enter shared ACP proxy; disabled main must fail closed.
      const wrongProviderErrs: string[] = []
      const wrongProviderCode = await runAgyShim(
        ['acp'],
        { err: (l) => wrongProviderErrs.push(l) },
        {
          env: { ...h.env, ORCA_STRUCTURED_SESSION: '1', ORCA_SHARED_TOOL_PROCESS_PROVIDER: 'codex' },
          spawnHost: async () => 0,
        },
      )
      assert.equal(wrongProviderCode, 1)
      assert.match(wrongProviderErrs.join('\n'), /ORCA_AGENT_SESSION_ID/)

      await rm(h.path('.gemini/antigravity-cli-002'), { recursive: true, force: true })
      await sideby(h, ['disable', 'agy:main', '--json'])
      let disabledSharedSpawns = 0
      const disabledSharedCode = await runAgyShim(
        ['acp'],
        { err: () => {} },
        {
          env: {
            ...h.env,
            ORCA_STRUCTURED_SESSION: '1',
            ORCA_SHARED_TOOL_PROCESS_PROVIDER: 'antigravity',
            AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1',
          },
          spawnHost: async () => {
            disabledSharedSpawns++
            return 0
          },
          inspectOrca: {
            findBin: async () => '/usr/local/bin/orca',
            run: async () => ({
              exitCode: 0,
              stdout: JSON.stringify({ ok: true, result: { accounts: [] } }),
            }),
          },
        },
      )
      assert.equal(disabledSharedCode, 1)
      assert.equal(disabledSharedSpawns, 0)
      await sideby(h, ['enable', 'agy:main', '--json'])
      await h.write('.gemini/antigravity-cli-002/settings.json', '{}')
      await h.write('.gemini/antigravity-cli-002/antigravity-oauth-token', 'tok-2', 0o600)

      await h.mkdir('fake-shell-active')
      const activePath = `${orcaShimDir(h.path(''), h.env)}:${h.bin}`
      await writeFile(
        h.path('fake-shell-active/zsh'),
        `#!/bin/sh\nprintf '__SIDEBY_PATH__%s__END__\\n' "${activePath}"\n`,
        { mode: 0o755 },
      )
      await writeFile(h.path('fake-shell-active/bash'), `#!/bin/sh\nprintf '%s\\n' "${activePath}"\n`, {
        mode: 0o755,
      })
      const statusText = await sideby(h, ['orca', 'status'], {
        PATH: `${h.path('fake-shell-active')}:${h.path('.local/bin')}:${h.env.PATH ?? ''}`,
      })
      assert.equal(statusText.code, 0, statusText.err)
      assert.match(statusText.out, /chatUsesAgy: false/)
      await writeFile(join(h.bin, 'agy'), '#!/bin/sh\necho real-agy\n', { mode: 0o755 })
      await rm(h.path('.local/bin/orca'), { force: true })

      const autoTagRead = await sideby(h, ['orca', 'auto-tag', '--json'])
      assert.equal(autoTagRead.code, 0, autoTagRead.err)
      assert.equal(checkSchema('orca-auto-tag', autoTagRead.out).autoTag, false)
      const autoTagPlan = await sideby(h, ['orca', 'auto-tag', 'on', '--json'])
      assert.equal(autoTagPlan.code, 10)
      assert.equal(checkSchema('orca-auto-tag', autoTagPlan.out).changed, true)
      const autoTagOn = await sideby(h, ['orca', 'auto-tag', 'on', '--yes', '--json'])
      assert.equal(autoTagOn.code, 0, autoTagOn.err)
      assert.equal(checkSchema('orca-auto-tag', autoTagOn.out).autoTag, true)
      const autoTagOff = await sideby(h, ['orca', 'auto-tag', 'off', '--yes', '--json'])
      assert.equal(autoTagOff.code, 0, autoTagOff.err)
      assert.equal(checkSchema('orca-auto-tag', autoTagOff.out).autoTag, false)

      // WHY: verify batch chat lookup schema and pre-existing snapshot ignoring non-Antigravity chats via runtime.
      const acc2: Account = {
        ref: 'agy:002',
        family: 'agy',
        name: '002',
        isMain: false,
        dir: h.path('.gemini/antigravity-cli-002'),
        kind: 'subscription',
      }
      await bindOrcaChatIfAbsent(h.path('.local/state/sideby'), 'chat-bound-1', acc2, 'agy', new Date(), {
        origin: 'shim',
      })
      const chatsRes = await runMain(['orca', 'chats', '--ids-stdin', '--json'], {
        env: h.env,
        input: JSON.stringify({
          ids: ['chat-bound-1', 'chat-missing-2'],
          titles: { 'chat-bound-1': 'Fix auth' },
        }),
      })
      assert.equal(chatsRes.code, 0, chatsRes.err)
      const chatsJson = checkSchema('orca-chats', chatsRes.out)
      const bindings = chatsJson.bindings as Array<{ state: string; accountLabel?: string; canTag: boolean }>
      assert.equal(bindings[0]?.state, 'bound')
      assert.equal(bindings[0]?.accountLabel, 'agy002')
      assert.equal(bindings[0]?.canTag, true)
      assert.equal(bindings[1]?.state, 'unbound')

      const renameCalls: string[][] = []
      let orcaAgentsCalls = 0
      const rt = await createRuntime({
        env: h.env,
        orcaShim: {
          findOrcaBin: async () => '/usr/local/bin/orca',
          runCommand: async (_bin, args) => {
            renameCalls.push([...args])
            if (args[0] === 'account') {
              return { exitCode: 0, stdout: JSON.stringify({ ok: true, result: { accounts: [] } }) }
            }
            return { exitCode: 0, stdout: '{"ok":true}' }
          },
          orcaAgents: async () => {
            orcaAgentsCalls++
            return {
              exitCode: 0,
              stdout: JSON.stringify({
                ok: true,
                result: {
                  agents: [
                    {
                      orcaSessionId: 'orca_session_id:chat-bound-1',
                      kind: 'chat',
                      agent: 'antigravity',
                      title: 'Fix auth',
                    },
                    {
                      orcaSessionId: 'orca_session_id:pre-agy',
                      kind: 'chat',
                      agent: 'antigravity',
                      title: 'Old agy',
                    },
                    {
                      orcaSessionId: 'orca_session_id:claude-chat',
                      kind: 'chat',
                      agent: 'claude',
                      title: 'Claude chat',
                    },
                  ],
                },
              }),
            }
          },
          probeLoginPath: async () => `${orcaShimDir(h.path(''), h.env)}:${h.bin}`,
        },
      })
      // WHY: supplied titles and empty batches must skip redundant `orca agent list --json` spawns (ADR-0096).
      const resolvedWithTitles = await rt.orcaResolveChats(['chat-bound-1'], {
        titles: { 'chat-bound-1': 'Fix auth' },
      })
      assert.equal(resolvedWithTitles.bindings[0]?.canTag, true)
      await rt.orcaResolveChats([])
      assert.equal(orcaAgentsCalls, 0)
      const appliedRt = await rt.orcaSetupApply()
      assert.equal(appliedRt.snapshottedChats, 1)
      assert.equal(await readOrcaChatBinding(h.path('.local/state/sideby'), 'claude-chat', 'agy'), null)

      const tagPlan = await rt.orcaTagPlan('chat-bound-1')
      assert.equal(tagPlan.nextTitle, '[agy002] Fix auth')
      const tagRes = await rt.orcaTagApply('chat-bound-1')
      assert.equal(tagRes.changed, true)
      assert.ok(
        renameCalls.some((a) => a[0] === 'chat' && a[1] === 'rename' && a.includes('[agy002] Fix auth')),
      )

      // WHY: tagging a Chat bound to a disabled account throws UserError with code `'disabled'`.
      await sideby(h, ['disable', 'agy:002', '--json'])
      await assert.rejects(
        () => rt.orcaTagPlan('chat-bound-1'),
        (err: { code?: string }) => err.code === 'disabled',
      )

      const tdPlan = await sideby(h, ['orca', 'teardown', '--json'])
      assert.equal(tdPlan.code, 10)
      checkSchema('orca-teardown', tdPlan.out)
      const tdYes = await sideby(h, ['orca', 'teardown', '--yes', '--json'])
      assert.equal(tdYes.code, 0)
      checkSchema('orca-teardown', tdYes.out)
    })
  })

  it('emits Doctor warnings when shim is shadowed, Orca native accounts conflict, or agy:main is signed out', async () => {
    await withFakeHome(async (h) => {
      await seedAgyAccounts(h)
      await sideby(h, ['orca', 'setup', '--yes', '--json'])
      const rt = await createRuntime({
        env: h.env,
        orcaShim: {
          probeLoginPath: async () => `${h.bin}:${orcaShimDir(h.path(''), h.env)}`,
          findOrcaBin: async () => '/usr/local/bin/orca',
          runCommand: async () => ({
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                accounts: [{ id: 'orca-1' }],
                activeAccountId: 'orca-1',
                selectedAccountId: 'orca-1',
                chatAgySignedOut: true,
                chatUsesAgy: true,
              },
            }),
          }),
        },
      })
      const report = await rt.doctor({ persist: false })
      const codes = new Set(report.general.map((f) => f.code))
      assert.equal(codes.has('orca.shim-shadowed'), true)
      assert.equal(codes.has('orca.managed-conflict'), true)
      assert.equal(codes.has('orca.main-signed-out'), true)
    })
  })
})
