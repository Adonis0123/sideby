// WHY: ADR-0088 tests for Antigravity CLI Live Session reader: strictly read-only listing, live cache status and
// staleness decay, batched SQLite candidate resolution, ambiguity/collision `guessed` guard, deterministic expected
// transcript path, and Orca terminal vs Orca Chat separation with timeout isolation.
import assert from 'node:assert/strict'
import { symlink } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import { diffSnapshots, type FakeHome, snapshot, withFakeHome } from '../../../testing/index.ts'
import { AGY_LIVE_DIR } from '../../agy/statusline.ts'
import { listLiveSessions } from '../../core/live-sessions.ts'
import type { LiveSessionDeps, ProcessInfo } from '../../core/live-sessions-procs.ts'
import { clearOrcaAgentCache, ORCA_AGENT_SESSION_VAR, ORCA_STRUCTURED_VAR } from '../../core/orca-chat.ts'
import { ORCA_HANDLE_VAR } from '../../panel/orca.ts'
import { createRuntime } from '../../runtime.ts'
import { agyPlugin } from './index.ts'
import { agyTranscriptPath, procMatchesAgyAccount } from './live-sessions.ts'

const MAIN = '.gemini/antigravity-cli'
const START = Date.UTC(2026, 10, 26, 10, 0, 0)
const NOW = new Date(Date.UTC(2026, 10, 26, 10, 10, 0))
const ID1 = '0f8fad5b-d9cb-469f-a165-70867728950e'
const ID2 = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const ID3 = '3b1f2c90-1111-4222-8333-444444444444'
const SUB1 = '99999999-aaaa-4bbb-8ccc-dddddddddddd'
const ORCA_CHAT = 'orca-chat-001'
const builtins = [{ plugin: agyPlugin, version: '0.1.0', description: '', defaultEnabled: true }]

async function seedSummaryDb(
  h: FakeHome,
  rows: {
    id: string
    title: string
    updatedAt: string
    workspaces?: string[]
    parent?: string
    depth?: number
  }[],
  relDir = MAIN,
): Promise<void> {
  await h.mkdir(`${relDir}/conversations`)
  const db = new DatabaseSync(h.path(`${relDir}/conversation_summaries.db`))
  db.exec('PRAGMA journal_mode = WAL')
  db.exec(`CREATE TABLE conversation_summaries (conversation_id text, title text NOT NULL DEFAULT "",
    preview text NOT NULL DEFAULT "", step_count integer NOT NULL DEFAULT 0, last_modified_time datetime NOT NULL,
    workspace_uris text NOT NULL, status text NOT NULL DEFAULT "", agent_name text NOT NULL DEFAULT "",
    parent_conversation_id text NOT NULL DEFAULT "", nesting_depth integer NOT NULL DEFAULT 0,
    raw_summary blob, PRIMARY KEY (conversation_id))`)
  const add = db.prepare(`INSERT INTO conversation_summaries (conversation_id, title, step_count,
    last_modified_time, workspace_uris, parent_conversation_id, nesting_depth) VALUES (?, ?, 1, ?, ?, ?, ?)`)
  for (const r of rows) {
    add.run(
      r.id,
      r.title,
      r.updatedAt,
      JSON.stringify((r.workspaces ?? []).map((p) => `file://${p}`)),
      r.parent ?? '',
      r.depth ?? 0,
    )
  }
  db.close()
}

const proc = (pid: number, command: string, startMs = START): ProcessInfo => ({
  pid,
  ppid: 1,
  startMs,
  command,
})

describe('Antigravity CLI Live Sessions (ADR-0088)', () => {
  it('reads live cache strictly read-only, maps states, decays stale entries to unknown, and rejects wrong procStart/symlinks', async () => {
    await withFakeHome(async (h) => {
      await h.mkdir(MAIN)
      const writeLive = (pid: number, rec: Record<string, unknown>) =>
        h.write(`.local/state/sideby/${AGY_LIVE_DIR}/${pid}.json`, `${JSON.stringify(rec)}\n`, 0o600)
      await writeLive(101, {
        version: 1,
        pid: 101,
        procStart: START,
        conversationId: ID1,
        title: 'Reviewing PR',
        agentState: 'reviewing',
        cwd: '/work/app',
        updatedAt: new Date(NOW.getTime() - 10_000).toISOString(),
      })
      await writeLive(102, {
        version: 1,
        pid: 102,
        procStart: START,
        conversationId: ID2,
        title: 'Stale review',
        agentState: 'reviewing',
        cwd: '/work/stale',
        updatedAt: new Date(NOW.getTime() - 300_000).toISOString(),
      })
      await writeLive(103, {
        version: 1,
        pid: 103,
        procStart: START - 90_000,
        conversationId: ID3,
        title: 'Reused pid',
        agentState: 'working',
        cwd: '/work/reused',
        updatedAt: NOW.toISOString(),
      })
      await writeLive(999, {
        version: 1,
        pid: 999,
        procStart: START,
        conversationId: ID3,
        title: 'Dead pid must stay untouched',
        agentState: 'idle',
        updatedAt: NOW.toISOString(),
      })
      const decoy = await h.write(
        'decoy.json',
        JSON.stringify({
          version: 1,
          pid: 104,
          procStart: START,
          conversationId: ID3,
          updatedAt: NOW.toISOString(),
        }),
        0o600,
      )
      await symlink(decoy, h.path(`.local/state/sideby/${AGY_LIVE_DIR}/104.json`))

      const before = await snapshot(h.home)
      const rt = await createRuntime({ env: h.env, builtins, now: () => NOW })
      const deps: LiveSessionDeps = {
        processes: async () => [
          proc(101, 'agy'),
          proc(102, 'agy'),
          proc(103, 'agy'),
          proc(104, 'agy'),
          proc(105, 'agy -p /usage'),
          proc(106, 'agy mcp list'),
        ],
        envVar: async () => undefined,
        openFiles: async () => [],
      }
      const listed = await listLiveSessions(rt, {}, deps)
      assert.equal(listed.sessions.length, 2)
      const s1 = listed.sessions.find((s) => s.sessionId === ID1)!
      const s2 = listed.sessions.find((s) => s.sessionId === ID2)!
      assert.equal(s1.status, 'needs-you')
      assert.equal(s1.reason, 'host-waits')
      assert.equal(s1.guessed, false)
      assert.equal(s1.transcript, agyTranscriptPath(h.path(MAIN), ID1))
      assert.equal(s2.status, 'unknown')
      assert.equal(s2.reason, undefined)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
    })
  })

  it('resolves conversations from open files: batched summary query, subagents filtered, basename title, open db over brain refs, collisions guessed', async () => {
    await withFakeHome(async (h) => {
      await seedSummaryDb(h, [
        { id: ID1, title: '', updatedAt: '2026-11-26 10:05:00+00:00', workspaces: ['/work/demo-repo'] },
        {
          id: SUB1,
          title: 'Subagent task',
          updatedAt: '2026-11-26 10:09:00+00:00',
          workspaces: ['/work/demo-repo'],
          parent: ID1,
          depth: 1,
        },
      ])
      const before = await snapshot(h.path(MAIN))
      const rt = await createRuntime({ env: h.env, builtins, now: () => NOW })
      const deps: LiveSessionDeps = {
        processes: async () => [proc(201, 'agy')],
        envVar: async () => undefined,
        openFiles: async (pid) =>
          pid === 201
            ? [h.path(`${MAIN}/conversations/${ID1}.db`), h.path(`${MAIN}/brain/${SUB1}/notes.md`)]
            : [],
      }
      const listed = await listLiveSessions(rt, {}, deps)
      assert.equal(listed.sessions.length, 1)
      const s = listed.sessions[0]!
      assert.equal(s.sessionId, ID1)
      assert.equal(s.title, 'demo-repo')
      assert.equal(s.guessed, false)
      assert.equal(s.transcript, agyTranscriptPath(h.path(MAIN), ID1))
      assert.deepEqual(diffSnapshots(before, await snapshot(h.path(MAIN))), [])
    })
    await withFakeHome(async (h) => {
      await seedSummaryDb(h, [
        { id: ID1, title: 'Older chat', updatedAt: '2026-11-26 09:00:00+00:00', workspaces: ['/work/a'] },
        { id: ID2, title: 'Newer chat', updatedAt: '2026-11-26 10:00:00+00:00', workspaces: ['/work/b'] },
        { id: ID3, title: 'Colliding chat', updatedAt: '2026-11-26 10:05:00+00:00', workspaces: ['/work/c'] },
      ])
      const rt = await createRuntime({ env: h.env, builtins, now: () => NOW })
      const deps: LiveSessionDeps = {
        processes: async () => [
          proc(300, 'agy acp'),
          proc(301, 'agy acp'),
          proc(302, 'agy'),
          proc(303, 'agy'),
        ],
        envVar: async () => undefined,
        openFiles: async (pid) => {
          if (pid === 300)
            return [h.path(`${MAIN}/conversations/${ID1}.db`), h.path(`${MAIN}/brain/${ID2}/x`)]
          if (pid === 301)
            return [h.path(`${MAIN}/conversations/${ID1}.db`), h.path(`${MAIN}/conversations/${ID2}.db`)]
          if (pid === 302 || pid === 303) return [h.path(`${MAIN}/conversations/${ID3}.db`)]
          return []
        },
      }
      const listed = await listLiveSessions(rt, {}, deps)
      assert.equal(listed.sessions.length, 4, 'collisions')
      const exactDb = listed.sessions.find((s) => s.pid === 300)!
      assert.equal(exactDb.sessionId, ID1)
      assert.equal(exactDb.guessed, false)
      assert.equal(exactDb.transcript, agyTranscriptPath(h.path(MAIN), ID1))
      const multi = listed.sessions.find((s) => s.pid === 301)!
      assert.equal(multi.sessionId, ID2)
      assert.equal(multi.guessed, true)
      assert.equal(multi.transcript, undefined)
      const collided = listed.sessions.filter((s) => s.sessionId === ID3)
      assert.equal(collided.length, 2)
      assert.ok(collided.every((s) => s.guessed === true && s.transcript === undefined))
    })
  })

  it('separates Orca terminal from Orca Chat, confirms orcaSessionId and status, and never drops rows when Orca fails', async () => {
    await withFakeHome(async (h) => {
      clearOrcaAgentCache()
      await seedSummaryDb(h, [
        { id: ID1, title: 'Terminal tab', updatedAt: '2026-11-26 10:01:00+00:00', workspaces: ['/work/t'] },
        { id: ID2, title: 'Orca chat', updatedAt: '2026-11-26 10:02:00+00:00', workspaces: ['/work/c'] },
      ])
      const rt = await createRuntime({ env: h.env, builtins, now: () => NOW })
      const baseDeps: LiveSessionDeps = {
        processes: async () => [proc(401, 'agy'), proc(402, 'agy acp')],
        envVar: async (pid, name) => {
          if (pid === 401 && name === ORCA_HANDLE_VAR) return 'term_abc'
          if (pid === 402 && name === ORCA_STRUCTURED_VAR) return '1'
          if (pid === 402 && name === ORCA_AGENT_SESSION_VAR) return ORCA_CHAT
          return undefined
        },
        openFiles: async (pid) =>
          pid === 401
            ? [h.path(`${MAIN}/conversations/${ID1}.db`)]
            : [h.path(`${MAIN}/conversations/${ID2}.db`)],
      }

      const ok = await listLiveSessions(
        rt,
        {},
        {
          ...baseDeps,
          orcaAgents: async () => ({
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                agents: [
                  {
                    orcaSessionId: ORCA_CHAT,
                    kind: 'chat',
                    state: 'working',
                    title: 'Fix login from Orca sidebar',
                  },
                ],
              },
            }),
          }),
        },
      )
      const term = ok.sessions.find((s) => s.sessionId === ID1)!
      const chat = ok.sessions.find((s) => s.sessionId === ID2)!
      assert.equal(term.startedFrom, 'orca')
      assert.equal(term.orcaSessionId, undefined)
      assert.equal(chat.startedFrom, 'orca')
      assert.equal(chat.orcaSessionId, ORCA_CHAT)
      assert.equal(chat.status, 'busy')
      assert.equal(chat.title, 'Fix login from Orca sidebar')

      const down = await listLiveSessions(
        rt,
        {},
        {
          ...baseDeps,
          orcaAgents: async () => {
            throw new Error('Orca timed out')
          },
        },
      )
      assert.equal(down.sessions.length, 2)
      const chatDown = down.sessions.find((s) => s.sessionId === ID2)!
      assert.equal(chatDown.startedFrom, 'orca')
      assert.equal(chatDown.orcaSessionId, undefined)
      assert.equal(chatDown.status, 'unknown')

      // WHY: slow Orca enrichment must yield within the outer listing deadline so local agy sessions stay visible (ADR-0088).
      let slowTimer: NodeJS.Timeout | undefined
      const slow = await listLiveSessions(
        rt,
        { deadlineMs: 250 },
        {
          ...baseDeps,
          orcaAgents: () =>
            new Promise((resolve) => {
              slowTimer = setTimeout(
                () =>
                  resolve({
                    exitCode: 0,
                    stdout: JSON.stringify({
                      ok: true,
                      result: { agents: [{ orcaSessionId: ORCA_CHAT, kind: 'chat', state: 'working' }] },
                    }),
                  }),
                800,
              )
              slowTimer.unref()
            }),
        },
      )
      clearTimeout(slowTimer)
      assert.equal(slow.partial, undefined)
      assert.equal(slow.sessions.length, 2)
      const chatSlow = slow.sessions.find((s) => s.sessionId === ID2)!
      assert.equal(chatSlow.startedFrom, 'orca')
      assert.equal(chatSlow.orcaSessionId, undefined)
      assert.equal(chatSlow.status, 'unknown')
    })
  })

  it('lists every Chat of an Orca shared agy acp process from orca-sessions file names (ADR-0117)', async () => {
    await withFakeHome(async (h) => {
      await seedSummaryDb(h, [
        { id: ID1, title: 'First chat', updatedAt: '2026-11-26 10:01:00+00:00', workspaces: ['/work/a'] },
        { id: ID2, title: 'Second chat', updatedAt: '2026-11-26 10:02:00+00:00', workspaces: ['/work/b'] },
      ])
      await h.write(`${MAIN}/conversations/${ID1}.db`, 'sqlite')
      await h.write(`${MAIN}/conversations/${ID2}.db`, 'sqlite')
      for (const id of [ID1, ID2, ID3]) await h.write(`${MAIN}/orca-sessions/${id}.json`, '{}', 0o600)
      const rt = await createRuntime({ env: h.env, builtins, now: () => NOW })
      const r = await listLiveSessions(
        rt,
        {},
        {
          // WHY: an older shared process Orca left running beside the new one must not list every Chat twice.
          processes: async () => [proc(500, 'agy acp', START - 3_600_000), proc(501, 'agy acp')],
          envVar: async (_pid, name) =>
            name === ORCA_STRUCTURED_VAR
              ? '1'
              : name === 'ORCA_SHARED_TOOL_PROCESS_PROVIDER'
                ? 'antigravity'
                : undefined,
          openFiles: async () => [],
        },
      )
      const rows = r.sessions.map((s) => [s.sessionId, s.pid, s.guessed, s.title, s.startedFrom])
      assert.deepEqual(rows.sort(), [
        [ID1, 501, false, 'First chat', 'orca'],
        [ID2, 501, false, 'Second chat', 'orca'],
      ])
    })
  })

  it('attributes concurrent agy main and extra accounts strictly by --app_data_dir and live account (ADR-0090)', async () => {
    await withFakeHome(async (h) => {
      const subDir = '.gemini/antigravity-cli-002'
      await h.mkdir(MAIN)
      await h.write(`${subDir}/settings.json`, '{}\n')
      assert.equal(procMatchesAgyAccount(['agy'], { dir: h.path(MAIN), isMain: true }, h.home), true)
      assert.equal(procMatchesAgyAccount(['agy'], { dir: h.path(subDir), isMain: false }, h.home), false)
      assert.equal(
        procMatchesAgyAccount(
          ['agy', '--app_data_dir=antigravity-cli-002'],
          { dir: h.path(subDir), isMain: false },
          h.home,
        ),
        true,
      )
      assert.equal(
        procMatchesAgyAccount(
          ['agy', '--app_data_dir=antigravity-cli-002'],
          { dir: h.path(MAIN), isMain: true },
          h.home,
        ),
        false,
      )
      assert.equal(
        procMatchesAgyAccount(
          ['agy', '--gemini_dir', '.gemini', '--app_data_dir', 'antigravity-cli-002'],
          { dir: h.path(subDir), isMain: false },
          h.home,
        ),
        true,
      )
      assert.equal(
        procMatchesAgyAccount(
          ['agy', '--prompt-interactive', 'run with --app_data_dir=antigravity-cli-002'],
          { dir: h.path(MAIN), isMain: true },
          h.home,
        ),
        true,
      )
      assert.equal(
        procMatchesAgyAccount(
          ['agy', '--prompt-interactive', 'run with --app_data_dir=antigravity-cli-002'],
          { dir: h.path(subDir), isMain: false },
          h.home,
        ),
        false,
      )

      const writeLive = (pid: number, rec: Record<string, unknown>) =>
        h.write(`.local/state/sideby/${AGY_LIVE_DIR}/${pid}.json`, `${JSON.stringify(rec)}\n`, 0o600)
      await writeLive(501, {
        version: 1,
        pid: 501,
        procStart: START,
        conversationId: ID1,
        account: 'agy:main',
        title: 'Main work',
        agentState: 'idle',
        updatedAt: NOW.toISOString(),
      })
      await writeLive(502, {
        version: 1,
        pid: 502,
        procStart: START,
        conversationId: ID2,
        account: 'agy:002',
        title: 'Sub account work',
        agentState: 'working',
        updatedAt: NOW.toISOString(),
      })
      const rt = await createRuntime({ env: h.env, builtins, now: () => NOW })
      const listed = await listLiveSessions(
        rt,
        {},
        {
          processes: async () => [
            proc(501, 'agy --settings /tmp/m.json'),
            proc(502, 'agy --settings /tmp/s.json --app_data_dir=antigravity-cli-002'),
          ],
          envVar: async () => undefined,
          openFiles: async () => [],
        },
      )
      assert.equal(listed.sessions.length, 2)
      const mainSess = listed.sessions.find((s) => s.pid === 501)!
      const subSess = listed.sessions.find((s) => s.pid === 502)!
      assert.equal(mainSess.account, 'agy:main')
      assert.equal(mainSess.sessionId, ID1)
      assert.equal(subSess.account, 'agy:002')
      assert.equal(subSess.sessionId, ID2)
      assert.equal(subSess.transcript, agyTranscriptPath(h.path(subDir), ID2))

      // WHY: ps space-split fallback must trust verified live record account over prompt tokens mentioning --app_data_dir (ADR-0090).
      const flatListed = await listLiveSessions(
        rt,
        {},
        {
          processes: async () => [
            proc(501, 'agy --prompt-interactive check --app_data_dir=antigravity-cli-002'),
          ],
          argv: async () => undefined,
          envVar: async () => undefined,
          openFiles: async () => [],
        },
      )
      assert.equal(flatListed.sessions.length, 1)
      assert.equal(flatListed.sessions[0]!.account, 'agy:main')
    })
  })

  it('discovers Orca isolated agy-sessions chats with spaces in path, attributes each once via 1-hop symlinks or SIDEBY_ACCOUNT, and reads isolated transcripts read-only', async () => {
    await withFakeHome(async (h) => {
      clearOrcaAgentCache()
      const subDir = '.gemini/antigravity-cli-002'
      const iso1 = 'Library/Application Support/orca/agy-sessions/iso001'
      const iso2 = 'Library/Application Support/orca/agy-sessions/iso002'
      const iso3 = 'Library/Application Support/orca/agy-sessions/iso003'
      await h.mkdir(`${MAIN}/mcp`)
      await h.mkdir(`${MAIN}/skills`)
      await h.write(`${subDir}/settings.json`, '{}\n')
      // WHY: extra agy accounts share skills via symlink into Main; 1-hop attribution must not collapse agy:002 into agy:main (ADR-0090).
      await symlink(h.path(`${MAIN}/skills`), h.path(`${subDir}/skills`))

      await seedSummaryDb(
        h,
        [
          {
            id: ID1,
            title: 'Main brain decoy',
            updatedAt: '2026-11-26 10:04:00+00:00',
            workspaces: ['/work/main'],
          },
        ],
        MAIN,
      )
      await seedSummaryDb(
        h,
        [
          {
            id: ID1,
            title: 'DB main title',
            updatedAt: '2026-11-26 10:05:00+00:00',
            workspaces: ['/work/iso-main'],
          },
        ],
        iso1,
      )
      await seedSummaryDb(
        h,
        [
          {
            id: ID2,
            title: 'Sub account chat',
            updatedAt: '2026-11-26 10:06:00+00:00',
            workspaces: ['/work/iso-sub'],
          },
          {
            id: SUB1,
            title: 'Subagent',
            updatedAt: '2026-11-26 10:07:00+00:00',
            workspaces: ['/work/iso-sub'],
            parent: ID2,
            depth: 1,
          },
        ],
        iso2,
      )
      await seedSummaryDb(
        h,
        [
          {
            id: ID3,
            title: 'Truncated cmd chat',
            updatedAt: '2026-11-26 10:08:00+00:00',
            workspaces: ['/work/iso-trunc'],
          },
        ],
        iso3,
      )

      await symlink(h.path(`${MAIN}/mcp`), h.path(`${iso1}/mcp`))
      await symlink(h.path(`${MAIN}/skills`), h.path(`${iso1}/skills`))
      await symlink(h.path(`${subDir}/skills`), h.path(`${iso2}/skills`))

      const before = await snapshot(h.home)
      const rt = await createRuntime({ env: h.env, builtins, now: () => NOW })
      const manyBrainFiles = Array.from({ length: 70 }, (_, i) =>
        h.path(`${iso1}/brain/subagent-${String(i).padStart(3, '0')}/notes.md`),
      )
      const listed = await listLiveSessions(
        rt,
        {},
        {
          processes: async () => [
            proc(
              601,
              // WHY: simulate `ps` truncating `--app-data-dir` mid-hash; `openFiles` must recover the real isolated folder (ADR-0088).
              `agy acp --dangerously-skip-permissions --gemini-dir ${h.path('.gemini')} --app-data-dir ../Library/Application Support/orca/agy-sessions/iso0`,
            ),
            proc(
              602,
              `agy acp --dangerously-skip-permissions --gemini-dir ${h.path('.gemini')} --app-data-dir ../${iso2}`,
            ),
            proc(603, 'agy acp'),
          ],
          argv: async () => undefined,
          envVar: async (pid, name) => {
            if (name === ORCA_STRUCTURED_VAR) return '1'
            if (name === ORCA_AGENT_SESSION_VAR) {
              if (pid === 601) return 'orca-iso-1'
              if (pid === 602) return 'orca-iso-2'
              if (pid === 603) return 'orca-iso-3'
            }
            if (pid === 603 && name === 'SIDEBY_ACCOUNT') return 'agy:002'
            return undefined
          },
          openFiles: async (pid) => {
            if (pid === 601) return [...manyBrainFiles, h.path(`${iso1}/conversations/${ID1}.db`)]
            if (pid === 602)
              return [
                h.path(`${iso2}/conversation_summaries.db`),
                h.path(`${iso2}/brain/${SUB1}/notes.md`),
                h.path(`${iso2}/brain/${ID2}/.system_generated`),
              ]
            // WHY: even if a truncated-ps isolated process also holds a main `brain/` handle open, it must attribute only once (ADR-0090).
            if (pid === 603)
              return [h.path(`${iso3}/conversations/${ID3}.db`), h.path(`${MAIN}/brain/${ID1}/notes.md`)]
            return []
          },
          orcaAgents: async () => ({
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                agents: [
                  {
                    orcaSessionId: 'orca-iso-1',
                    kind: 'chat',
                    state: 'working',
                    title: 'Main isolated chat',
                  },
                  { orcaSessionId: 'orca-iso-2', kind: 'chat', state: 'done', title: 'Sub isolated chat' },
                  {
                    orcaSessionId: 'orca-iso-3',
                    kind: 'chat',
                    state: 'waiting',
                    title: 'Truncated isolated chat',
                  },
                ],
              },
            }),
          }),
        },
      )

      assert.equal(listed.sessions.length, 3)
      const s1 = listed.sessions.find((s) => s.pid === 601)!
      const s2 = listed.sessions.find((s) => s.pid === 602)!
      const s3 = listed.sessions.find((s) => s.pid === 603)!
      assert.equal(s1.account, 'agy:main')
      assert.equal(s1.sessionId, ID1)
      assert.equal(s1.orcaSessionId, 'orca-iso-1')
      assert.equal(s1.status, 'busy')
      assert.equal(s1.title, 'Main isolated chat')
      assert.equal(s1.cwd, '/work/iso-main')
      assert.equal(s1.guessed, false)
      assert.equal(s1.transcript, agyTranscriptPath(h.path(iso1), ID1))
      assert.equal(
        s1.resumeCommand,
        `agy --gemini-dir ${h.path('.gemini')} --app-data-dir '../${iso1}' --conversation ${ID1}`,
      )

      assert.equal(s2.account, 'agy:002')
      assert.equal(s2.sessionId, ID2)
      assert.equal(s2.orcaSessionId, 'orca-iso-2')
      assert.equal(s2.status, 'idle')
      assert.equal(s2.title, 'Sub isolated chat')
      assert.equal(s2.guessed, false)
      assert.equal(s2.transcript, agyTranscriptPath(h.path(iso2), ID2))

      assert.equal(s3.account, 'agy:002')
      assert.equal(s3.sessionId, ID3)
      assert.equal(s3.orcaSessionId, 'orca-iso-3')
      assert.equal(s3.status, 'needs-you')
      assert.equal(s3.guessed, false)
      assert.equal(s3.transcript, agyTranscriptPath(h.path(iso3), ID3))

      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])

      // WHY: symlinked transcript segments under an isolated dir must be omitted so read-receipt checks never escape (ADR-0088).
      const outside = await h.write('outside.jsonl', '{"secret":true}\n')
      await h.mkdir(`${iso1}/brain/${ID1}/.system_generated/logs`)
      await symlink(outside, h.path(`${iso1}/brain/${ID1}/.system_generated/logs/transcript.jsonl`))
      const guarded = await listLiveSessions(
        rt,
        {},
        {
          processes: async () => [proc(601, 'agy acp')],
          argv: async () => undefined,
          envVar: async (_pid, name) =>
            name === ORCA_STRUCTURED_VAR ? '1' : name === ORCA_AGENT_SESSION_VAR ? 'orca-iso-1' : undefined,
          openFiles: async () => [h.path(`${iso1}/conversations/${ID1}.db`)],
        },
      )
      assert.equal(guarded.sessions.length, 1)
      assert.equal(guarded.sessions[0]!.transcript, undefined)
    })
  })
})
