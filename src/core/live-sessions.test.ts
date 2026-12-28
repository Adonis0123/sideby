// Live Sessions (spec §3.32): every Family reader against a fake HOME and fake processes, the order, the `only`
// filter, the copy texts, and the tab title. No test looks at the machine's real processes.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { basename, join } from 'node:path'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { claudeStartedFrom } from '../families/claude/live-sessions.ts'
import { createRuntime } from '../runtime.ts'
import type { Account } from '../types.ts'
import { UserError } from './errors.ts'
import { watchesTitle } from './launch.ts'
import {
  type LiveSession,
  type LiveSessionsResult,
  listLiveSessions,
  sessionCopyText,
  sortSessions,
  startedFromName,
} from './live-sessions.ts'
import type { LiveSessionDeps, ProcessInfo } from './live-sessions-procs.ts'
import { sessionTitleOf, watchSessionTitle } from './live-sessions-title.ts'
import { pickSession } from './session-select.ts'

const shown = ({ sessions, problems }: LiveSessionsResult) => ({ sessions, problems })
const START = Date.UTC(2026, 9, 20, 2, 14, 43)
const PROC_START = 'Tue Oct 20 02:14:43 2026'
const ID1 = '61230c3d-1111-4111-8111-111111111111'
const ID2 = '0799701d-2222-4222-8222-222222222222'
const ID3 = '01a14d11-3333-4333-8333-333333333333'
const ID4 = '01a157ef-4444-4444-8444-444444444444'
const ID5 = '01a15823-5555-4555-8555-555555555555'
const ID6 = '01a11fc9-6666-4666-8666-666666666666'
const SECRET = 'fake-SECRET-value-must-not-appear'

const proc = (pid: number, command: string, ppid = 1, startMs = START): ProcessInfo => ({
  pid,
  ppid,
  startMs,
  command,
})

function fakeDeps(
  procs: ProcessInfo[],
  env: Record<number, Record<string, string>> = {},
  open: Record<number, string[]> = {},
): LiveSessionDeps & { envAsked: string[] } {
  const envAsked: string[] = []
  return {
    envAsked,
    processes: async () => procs,
    envVar: async (pid, name) => {
      envAsked.push(name)
      return env[pid]?.[name]
    },
    openFiles: async (pid) => open[pid] ?? [],
  }
}

/** Every Family with a Main Account and one more, credential files filled with a value that must never show. */
async function homeWithAccounts(h: FakeHome) {
  await h.write('.claude/settings.json', '{}')
  await h.write('.claude-002/settings.json', '{}')
  await h.write('.claude-002/.claude.json', `{"oauthAccount":"${SECRET}"}`)
  await h.write('.claude.json', `{"token":"${SECRET}"}`)
  await h.write('.codex/config.toml', 'model = "m"\n')
  await h.write('.codex/auth.json', `{"token":"${SECRET}"}`)
  await h.write('.codex-team/config.toml', 'model = "m"\n')
  await h.mkdir('.grok/skills')
  await h.write('.grok/auth.json', `{"token":"${SECRET}"}`)
  await h.write('.pi/agent/AGENTS.md', '# rules\n')
  await h.write('.pi/agent/auth.json', `{"token":"${SECRET}"}`)
  await h.write('.claude-api/proxy.env', `ANTHROPIC_API_KEY=${SECRET}\n`)
  await h.write('.config/sideby/config.json', JSON.stringify({ aliases: { cc002: 'claude:002' } }))
}

async function claudeSession(h: FakeHome, dir: string, pid: number, rec: Record<string, unknown>) {
  await h.write(`${dir}/sessions/${pid}.json`, JSON.stringify({ pid, procStart: PROC_START, ...rec }))
}

const rollout = (id: string, cwd: string) =>
  `${JSON.stringify({ timestamp: '2026-10-20T06:11:32.141Z', type: 'session_meta', payload: { id, timestamp: '2026-10-20T06:11:32.141Z', cwd, base_instructions: 'x'.repeat(200) } })}\n`

describe('Live Sessions of every Family (spec §3.32)', () => {
  it('reads each Family, skips dead and reused pids, reports malformed files and never reads a credential', async () => {
    await withFakeHome(async (h) => {
      await homeWithAccounts(h)
      // Claude: alive and waiting for a permission; dead pid; reused pid; malformed; the main account has none.
      await claudeSession(h, '.claude-002', 111, {
        sessionId: ID1,
        name: 'knip cleanup',
        cwd: '/work/repo',
        status: 'blocked',
        startedAt: START,
        updatedAt: START + 1000,
      })
      await h.write(`.claude-002/projects/-work-repo/${ID1}.jsonl`, '{}\n')
      await claudeSession(h, '.claude-002', 222, { sessionId: ID2, cwd: '/work/dead', status: 'idle' })
      await claudeSession(h, '.claude-002', 333, {
        sessionId: ID2,
        cwd: '/work/reused',
        status: 'idle',
        procStart: 'Tue Oct 20 01:00:00 2026',
      })
      await h.write('.claude-002/sessions/444.json', '{not json')
      // Grok: one live entry with its own title.
      await h.write(
        '.grok/active_sessions.json',
        JSON.stringify([
          {
            session_id: ID3,
            pid: 555,
            pid_start: START * 1000 + 823112,
            cwd: '/work/g',
            opened_at: '2026-10-20T02:14:53Z',
          },
          { session_id: ID2, pid: 556, pid_start: START * 1000, cwd: '/work/gone' },
          { session_id: ID5, pid: 557, pid_start: (START - 3_600_000) * 1000, cwd: '/work/reused' },
        ]),
      )
      await h.write(
        `.grok/sessions/${encodeURIComponent('/work/g')}/${ID3}/summary.json`,
        JSON.stringify({ generated_title: 'Name the bot', updated_at: '2026-10-20T06:34:44Z' }),
      )
      await h.write(`.grok/sessions/${encodeURIComponent('/work/g')}/${ID3}/chat_history.jsonl`, '')
      // Codex main: the rollout its process holds open; codex:team: only a guess. A server process is ignored.
      const open = await h.write(
        `.codex/sessions/2026/10/20/rollout-2026-10-20T14-11-32-${ID4}.jsonl`,
        rollout(ID4, '/work/c'),
      )
      await h.write(
        '.codex/session_index.jsonl',
        `${JSON.stringify({ id: ID4, thread_name: 'fix quota' })}\n`,
      )
      await h.write(
        `.codex-team/sessions/2026/10/19/rollout-2026-10-19T10-00-00-${ID2}.jsonl`,
        rollout(ID2, '/work/old'),
      )
      await h.write(
        `.codex-team/sessions/2026/10/20/rollout-2026-10-20T10-00-00-${ID5}.jsonl`,
        rollout(ID5, '/work/t'),
      )
      await fsp.utimes(
        h.path(`.codex-team/sessions/2026/10/19/rollout-2026-10-19T10-00-00-${ID2}.jsonl`),
        1,
        1,
      )
      // pi: started through node; newest session file is a guess.
      await h.write(
        `.pi/agent/sessions/--work-p--/2026-10-09T08-31-17-282Z_${ID6}.jsonl`,
        `${JSON.stringify({ type: 'session', version: 3, id: ID6, timestamp: '2026-10-09T08:31:17.282Z', cwd: '/work/p' })}\n`,
      )
      const at = (iso: string) => new Date(iso)
      await fsp.utimes(open, at('2026-10-20T06:00:00Z'), at('2026-10-20T06:00:00Z'))
      await fsp.utimes(
        h.path(`.codex-team/sessions/2026/10/20/rollout-2026-10-20T10-00-00-${ID5}.jsonl`),
        at('2026-10-20T05:00:00Z'),
        at('2026-10-20T05:00:00Z'),
      )
      await fsp.utimes(
        h.path(`.pi/agent/sessions/--work-p--/2026-10-09T08-31-17-282Z_${ID6}.jsonl`),
        at('2026-10-09T09:00:00Z'),
        at('2026-10-09T09:00:00Z'),
      )
      const deps = fakeDeps(
        [
          proc(111, 'claude --dangerously-skip-permissions'),
          proc(333, 'claude'),
          proc(444, 'claude'),
          proc(555, 'grok --resume x'),
          proc(557, 'grok'),
          proc(700, '/opt/codex/bin/codex'),
          proc(701, '/opt/codex/bin/codex app-server --listen unix://'),
          proc(702, 'codex resume'),
          proc(800, 'node /usr/local/bin/pi'),
        ],
        { 700: {}, 701: {}, 702: { CODEX_HOME: h.path('.codex-team') }, 800: {} },
        { 700: [open, '/dev/null'] },
      )

      const read: string[] = []
      const spy = (orig: (...a: never[]) => unknown) =>
        function (this: unknown, p: unknown, ...rest: never[]) {
          read.push(String(p))
          return (orig as (...a: unknown[]) => unknown).call(this, p, ...rest)
        }
      const origRead = fsp.readFile
      const origOpen = fsp.open
      const origStream = fs.createReadStream
      fsp.readFile = spy(origRead as never) as typeof fsp.readFile
      fsp.open = spy(origOpen as never) as typeof fsp.open
      fs.createReadStream = spy(origStream as never) as typeof fs.createReadStream
      syncBuiltinESMExports()
      let r: Awaited<ReturnType<typeof listLiveSessions>>
      try {
        const rt = await createRuntime({ env: h.env })
        read.length = 0
        r = await listLiveSessions(rt, {}, deps)
      } finally {
        fsp.readFile = origRead
        fsp.open = origOpen
        fs.createReadStream = origStream
        syncBuiltinESMExports()
      }

      const credential = read.filter((p) => ['auth.json', '.claude.json', 'proxy.env'].includes(basename(p)))
      assert.deepEqual(credential, [], 'a credential file was opened')
      assert.ok(
        read.some((p) => p.endsWith('summary.json')),
        'the spy saw no reads at all',
      )
      assert.ok(!JSON.stringify(r).includes(SECRET))
      // Only the two variables that tie a process to an Account were asked for.
      assert.deepEqual([...new Set(deps.envAsked)].sort(), ['CODEX_HOME', 'PI_CODING_AGENT_DIR'])

      const by = (id: string) => r.sessions.find((s) => s.sessionId === id)
      assert.deepEqual(
        r.sessions.map((s) => s.label),
        [
          'cc002 · knip cleanup · 61230c3d',
          'grok:main · Name the bot · 01a14d11',
          'codex:main · fix quota · 01a157ef',
          'codex:team · t · 01a15823',
          'pi:main · p · 01a11fc9',
        ],
      )
      const cc = by(ID1)!
      assert.equal(cc.status, 'needs-you')
      assert.equal(cc.account, 'claude:002')
      assert.equal(cc.accountLabel, 'cc002')
      assert.equal(cc.pid, 111)
      assert.equal(cc.guessed, false)
      assert.equal(cc.transcript, h.path(`.claude-002/projects/-work-repo/${ID1}.jsonl`))
      assert.equal(cc.resumeCommand, `sideby resume claude -- --resume ${ID1}`)
      assert.equal(
        by(ID3)!.transcript,
        h.path(`.grok/sessions/${encodeURIComponent('/work/g')}/${ID3}/chat_history.jsonl`),
      )
      assert.equal(by(ID4)!.guessed, false)
      assert.equal(by(ID4)!.pid, 700)
      assert.equal(by(ID4)!.resumeCommand, `sideby resume codex -- resume ${ID4}`)
      assert.equal(by(ID5)!.guessed, true)
      assert.equal(by(ID6)!.guessed, true)
      assert.equal(by(ID6)!.resumeCommand, `sideby run pi:main -- --session ${ID6}`)
      assert.equal(r.problems.length, 1)
      assert.match(r.problems[0]!, /claude:002: could not read .*444\.json/)
      // Nothing is deleted: dead and reused records stay.
      await fsp.access(h.path('.claude-002/sessions/222.json'))
      await fsp.access(h.path('.claude-002/sessions/333.json'))
    })
  })

  it('narrows to a Family or an Account, and reports what it cannot read without throwing', async () => {
    await withFakeHome(async (h) => {
      await homeWithAccounts(h)
      const rt = await createRuntime({ env: h.env })
      const idle = fakeDeps([proc(111, 'claude'), proc(700, 'codex'), proc(800, 'pi')])
      assert.deepEqual(
        shown(await listLiveSessions(rt, {}, idle)),
        { sessions: [], problems: [] },
        'codex and pi run, but no Account has a session file yet',
      )
      await h.write('.grok/active_sessions.json', '[{"session_id":')
      const malformed = await listLiveSessions(rt, {}, idle)
      assert.deepEqual(malformed.sessions, [])
      assert.match(
        malformed.problems[0]!,
        /^grok:main: could not read .*active_sessions\.json; Grok Build rewrites it/,
      )
      await claudeSession(h, '.claude-002', 111, { sessionId: ID1, cwd: '/w/a', status: 'idle' })
      await claudeSession(h, '.claude', 112, { sessionId: ID2, cwd: '/w/b', status: 'busy' })
      const deps = fakeDeps([proc(111, 'claude'), proc(112, 'claude')])
      const fam = await listLiveSessions(rt, { only: 'claude' }, deps)
      assert.equal(fam.sessions.length, 2)
      const one = await listLiveSessions(rt, { only: 'cc002' }, deps)
      assert.deepEqual(
        one.sessions.map((s) => s.sessionId),
        [ID1],
      )
      const none = await listLiveSessions(rt, { only: 'codex' }, deps)
      assert.deepEqual(shown(none), { sessions: [], problems: [] })
      await assert.rejects(listLiveSessions(rt, { only: 'nobody' }, deps), /no account named nobody/)
      const broken = await listLiveSessions(
        rt,
        {},
        {
          ...deps,
          processes: async () => {
            throw new Error('`ps` is not on PATH')
          },
        },
      )
      assert.deepEqual(broken.sessions, [])
      assert.match(broken.problems[0]!, /could not list running programs .*needs `ps` on PATH/)
    })
  })
})

const session = (over: Partial<LiveSession>): LiveSession => ({
  account: 'claude:002',
  accountLabel: 'cc002',
  family: 'claude',
  sessionId: ID1,
  title: 'knip cleanup',
  label: 'cc002 · knip cleanup · 61230c3d',
  status: 'idle',
  cwd: '/work/repo',
  guessed: false,
  transcript: '/home/.claude-002/projects/-work-repo/x.jsonl',
  resumeCommand: `sideby resume claude -- --resume ${ID1}`,
  reference: '',
  ...over,
})

describe('order and copy texts', () => {
  it('puts sessions that need the user first, then the most recent', () => {
    const list = sortSessions([
      session({ sessionId: 'a', label: 'a', updatedAt: '2026-10-20T10:00:00Z' }),
      session({ sessionId: 'b', label: 'b', updatedAt: '2026-10-20T08:00:00Z', status: 'needs-you' }),
      session({ sessionId: 'c', label: 'c', startedAt: '2026-10-20T11:00:00Z' }),
    ])
    assert.deepEqual(
      list.map((s) => s.sessionId),
      ['b', 'c', 'a'],
    )
  })

  it('copies the reference in English with the title as it is, the id and the resume command', () => {
    const s = session({ title: '登录页收尾' })
    assert.equal(
      sessionCopyText(s, 'reference'),
      "cc002's session 61230c3d (登录页收尾), working directory /work/repo, record at /home/.claude-002/projects/-work-repo/x.jsonl. Read its record for the context. Answer the user in the language they write in.",
    )
    assert.equal(sessionCopyText(s, 'id'), ID1)
    assert.equal(sessionCopyText(s, 'resume'), `sideby resume claude -- --resume ${ID1}`)
    const bare = session({ transcript: undefined, cwd: undefined, guessed: true })
    assert.equal(
      sessionCopyText(bare, 'reference'),
      `cc002's session 61230c3d (knip cleanup) (its newest session, a guess). Resume it with \`sideby resume claude -- --resume ${ID1}\`. Answer the user in the language they write in.`,
    )
  })

  it('picks one session by id or Account, and lists several instead of guessing', () => {
    const a = session({ sessionId: ID1, label: 'cc002 · a · 61230c3d' })
    const b = session({ sessionId: ID2, label: 'cc002 · b · 0799701d' })
    const acc = { ref: 'claude:002', label: 'cc002' }
    assert.equal(pickSession('61230c3d', [a, b], undefined).session, a)
    assert.equal(pickSession(ID2, [a, b], undefined).session, b)
    assert.equal(pickSession('cc002', [a], acc).session, a)
    assert.throws(
      () => pickSession('cc002', [a, b], acc),
      (e: unknown) =>
        e instanceof UserError &&
        e.code === 'several-sessions' &&
        /cc002 runs 2 sessions now; copy one by its id:\n {2}sideby sessions copy 61230c3d/.test(e.message),
    )
    assert.throws(
      () => pickSession('cc002', [], acc),
      /cc002 has no running session now; start one with `sideby run cc002`/,
    )
    assert.throws(() => pickSession('zzz', [a], undefined), /no running session or account named zzz/)
  })
})

describe('tab title (spec §3.32)', () => {
  const account: Account = {
    family: 'claude',
    name: '002',
    ref: 'claude:002',
    dir: '',
    isMain: false,
    kind: 'subscription',
  }

  it('grows only for a known Account on a terminal with accountTitle on', () => {
    const base = { family: {} as never, bin: 'claude', args: [], env: {} }
    assert.equal(watchesTitle({ ...base, title: '[cc002]', account }, true), true)
    assert.equal(watchesTitle({ ...base, title: '[cc002]', account }, false), false)
    assert.equal(watchesTitle({ ...base, title: '[cc002]', account }, undefined), false)
    assert.equal(watchesTitle({ ...base, account }, true), false)
    assert.equal(watchesTitle({ ...base, title: '[cc002]' }, true), false)
  })

  it('titles the session of this Host process or one under it, once per change and never a guess', async () => {
    await withFakeHome(async (h) => {
      const acc = { ...account, dir: h.path('.claude-002') }
      const tree = fakeDeps([proc(900, 'sh -c claude'), proc(901, 'claude', 900), proc(950, 'claude')])
      await claudeSession(h, '.claude-002', 950, {
        sessionId: ID2,
        name: 'other tab',
        cwd: '/w/o',
        status: 'idle',
      })
      assert.equal(
        await sessionTitleOf({ account: acc, accountLabel: 'cc002', pid: 999, deps: tree }),
        undefined,
        'another tab is not a guess for this one',
      )
      const deps = fakeDeps([proc(901, 'claude')])
      const written: string[] = []
      const tick = () => new Promise((r) => setTimeout(r, 40))
      const stop = watchSessionTitle({
        account: acc,
        accountLabel: 'cc002',
        pid: 901,
        deps,
        write: (t) => written.push(t),
        firstMs: 1,
        everyMs: 10,
      })
      try {
        await tick()
        assert.deepEqual(written, [], 'a title was written before the session existed')
        await claudeSession(h, '.claude-002', 901, { sessionId: ID1, name: 'knip cleanup', cwd: '/w/r' })
        await tick()
        await tick()
        assert.deepEqual(written, ['[cc002 · knip cleanup · 61230c3d]'])
        assert.equal(
          await sessionTitleOf({ account: acc, accountLabel: 'cc002', pid: 900, deps: tree }),
          '[cc002 · knip cleanup · 61230c3d]',
          'the session of a process under the Host',
        )
        await claudeSession(h, '.claude-002', 901, { sessionId: ID1, name: 'renamed', cwd: '/w/r' })
        await tick()
        await tick()
        assert.deepEqual(written, ['[cc002 · knip cleanup · 61230c3d]', '[cc002 · renamed · 61230c3d]'])
      } finally {
        stop()
      }
      const after = written.length
      await claudeSession(h, '.claude-002', 901, { sessionId: ID2, name: 'later', cwd: join('/w', 'r') })
      await tick()
      assert.equal(written.length, after, 'it kept checking after it was stopped')
    })
  })
})

describe('the Orca Chat a Claude session runs in (ADR-0130)', () => {
  it('names the chat its process was started for, and not for a session started inside that chat or outside Orca', async () => {
    await withFakeHome(async (h) => {
      await h.write('.claude/settings.json', '{}')
      const at = { cwd: '/work/.orca/bots/ranger', status: 'idle' }
      const chat = { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'orca_session_id:chat-1' }
      await claudeSession(h, '.claude', 111, { ...at, sessionId: ID1, entrypoint: 'orca' })
      await claudeSession(h, '.claude', 222, { ...at, sessionId: ID2, entrypoint: 'orca' })
      await claudeSession(h, '.claude', 333, { ...at, sessionId: ID3, entrypoint: 'cli' })
      await claudeSession(h, '.claude', 444, { ...at, sessionId: ID4, entrypoint: 'orca' })
      const procs = [
        proc(110, 'node /opt/bin/sideby run claude:work'),
        proc(111, 'node /opt/bin/claude.js --input-format stream-json', 110),
        proc(221, 'zsh -c claude', 111),
        proc(222, '/opt/bin/claude -p hi', 221),
        proc(333, 'claude'),
        proc(444, 'claude'),
      ]
      const env = { 111: chat, 222: chat, 333: chat, 444: { ORCA_AGENT_SESSION_ID: 'chat-4' } }
      const rt = await createRuntime({ env: h.env })
      const { sessions } = await listLiveSessions(rt, { only: 'claude' }, fakeDeps(procs, env))
      const ids = Object.fromEntries(sessions.map((s) => [s.sessionId, s.orcaSessionId]))
      assert.deepEqual(ids, { [ID1]: 'chat-1', [ID2]: undefined, [ID3]: undefined, [ID4]: undefined })
    })
  })
})

describe('Claude session title (spec §3.32)', () => {
  it("takes the title (a name the user gave, then Claude Code's own ai-title, then the derived name) and Started From from the record", async () => {
    await withFakeHome(async (h) => {
      await h.write('.claude-002/settings.json', '{}')
      await h.write('.config/sideby/config.json', JSON.stringify({ aliases: { cc002: 'claude:002' } }))
      const transcriptOf = (id: string) => `.claude-002/projects/-work-repo/${id}.jsonl`
      await claudeSession(h, '.claude-002', 111, {
        sessionId: ID1,
        name: 'repo-3f',
        nameSource: 'derived',
        cwd: '/work/repo',
        status: 'idle',
        entrypoint: 'orca',
      })
      await h.write(
        transcriptOf(ID1),
        [
          JSON.stringify({ type: 'ai-title', aiTitle: 'first guess', sessionId: ID1 }),
          JSON.stringify({ type: 'user', message: { content: `"ai-title" ${SECRET}` } }),
          JSON.stringify({ type: 'ai-title', aiTitle: '第5项任务分工', sessionId: ID1 }),
          '{"type":"ai-ti',
        ].join('\n'),
      )
      await claudeSession(h, '.claude-002', 222, {
        sessionId: ID2,
        name: 'payments',
        nameSource: 'user',
        cwd: '/work/repo',
        status: 'idle',
        entrypoint: 'cli',
      })
      await h.write(
        transcriptOf(ID2),
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'ignored', sessionId: ID2 })}\n`,
      )
      await claudeSession(h, '.claude-002', 333, {
        sessionId: ID3,
        name: 'repo-a1',
        nameSource: 'derived',
        cwd: '/work/repo',
        status: 'idle',
      })
      const rt = await createRuntime({ env: h.env })
      const r = await listLiveSessions(
        rt,
        { only: 'claude' },
        fakeDeps([proc(111, 'claude'), proc(222, 'claude'), proc(333, 'claude')]),
      )
      const title = (id: string) => r.sessions.find((s) => s.sessionId === id)?.title
      assert.equal(title(ID1), '第5项任务分工')
      assert.equal(title(ID2), 'payments')
      assert.equal(title(ID3), 'repo-a1')
      assert.ok(!JSON.stringify(r).includes(SECRET))
      const by = new Map(r.sessions.map((s) => [s.sessionId, s]))
      assert.equal(by.get(ID1)?.startedFrom, 'orca')
      assert.equal('startedFrom' in by.get(ID2)!, false, 'a plain terminal has no Started From')

      const outClaude = await h.write(
        'outside-claude.jsonl',
        `${JSON.stringify({ type: 'custom-title', customTitle: 'Outside Claude Secret' })}\n`,
      )
      await fsp.mkdir(h.path('.claude/projects/-w-esc'), { recursive: true })
      await fsp.symlink(outClaude, h.path(`.claude/projects/-w-esc/${ID4}.jsonl`))
      await h.write(
        '.claude/sessions/804.json',
        JSON.stringify({ pid: 804, procStart: PROC_START, sessionId: ID4, cwd: '/w/esc' }),
      )
      const outGrok = h.path('outside-grok')
      await h.write('outside-grok/summary.json', JSON.stringify({ generated_title: 'Outside Grok Secret' }))
      await h.write('outside-grok/chat_history.jsonl', '')
      await fsp.mkdir(h.path(`.grok/sessions/${encodeURIComponent('/w/gesc')}`), { recursive: true })
      await fsp.symlink(outGrok, h.path(`.grok/sessions/${encodeURIComponent('/w/gesc')}/${ID5}`))
      await h.write(
        '.grok/active_sessions.json',
        JSON.stringify([{ session_id: ID5, pid: 805, pid_start: START * 1000, cwd: '/w/gesc' }]),
      )
      const esc = await listLiveSessions(
        await createRuntime({ env: h.env }),
        {},
        fakeDeps([proc(804, 'claude'), proc(805, 'grok')]),
      )
      const escBy = new Map(esc.sessions.map((s) => [s.sessionId, s]))
      assert.equal(escBy.get(ID4)?.title, 'esc')
      assert.equal(escBy.get(ID4)?.transcript, undefined)
      assert.equal(escBy.get(ID5)?.title, 'gesc')
      assert.equal(escBy.get(ID5)?.transcript, undefined)

      await h.write(
        `.claude/projects/-w-ren/${ID1}.jsonl`,
        `${JSON.stringify({ type: 'custom-title', customTitle: 'New rename via transcript' })}\n`,
      )
      await h.write(
        '.claude/sessions/806.json',
        JSON.stringify({
          pid: 806,
          procStart: PROC_START,
          sessionId: ID1,
          name: 'Old launch name',
          nameSource: 'user',
          cwd: '/w/ren',
        }),
      )
      const ren = await listLiveSessions(
        await createRuntime({ env: h.env }),
        { only: 'claude' },
        fakeDeps([proc(806, 'claude')]),
      )
      assert.equal(ren.sessions.find((s) => s.pid === 806)?.title, 'New rename via transcript')

      // ADR-0121: Claude Code 2.1.341 writes `nameSource: "auto"` for `ai-title`; classify it as `host`, not `user`.
      const AUTO1 = 'a0a0a0a0-1111-4111-8111-111111111111'
      const AUTO2 = 'b0b0b0b0-2222-4222-8222-222222222222'
      const AUTO3 = 'c0c0c0c0-3333-4333-8333-333333333333'
      await h.write(
        `.claude/projects/-w-auto/${AUTO1}.jsonl`,
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'Newer auto title' })}\n`,
      )
      await h.write(
        '.claude/sessions/807.json',
        JSON.stringify({
          pid: 807,
          procStart: PROC_START,
          sessionId: AUTO1,
          name: 'Old auto title',
          nameSource: 'auto',
          cwd: '/w/auto',
        }),
      )
      await h.write(
        '.claude/sessions/808.json',
        JSON.stringify({
          pid: 808,
          procStart: PROC_START,
          sessionId: AUTO2,
          name: 'Auto before flush',
          nameSource: 'auto',
          cwd: '/w/auto',
        }),
      )
      await h.write(
        `.claude/projects/-w-auto/${AUTO3}.jsonl`,
        `${JSON.stringify({ type: 'ai-title', aiTitle: 'Auto boilerplate' })}\n${JSON.stringify({ type: 'custom-title', customTitle: 'Manual rename' })}\n`,
      )
      await h.write(
        '.claude/sessions/809.json',
        JSON.stringify({
          pid: 809,
          procStart: PROC_START,
          sessionId: AUTO3,
          name: 'Auto boilerplate',
          nameSource: 'auto',
          cwd: '/w/auto',
        }),
      )
      const autoRes = await listLiveSessions(
        await createRuntime({ env: h.env }),
        { only: 'claude' },
        fakeDeps([proc(807, 'claude'), proc(808, 'claude'), proc(809, 'claude')]),
      )
      const autoByPid = new Map(autoRes.sessions.map((s) => [s.pid, s]))
      assert.equal(autoByPid.get(807)?.title, 'Newer auto title')
      assert.equal(autoByPid.get(807)?.titleFrom, 'host')
      assert.equal(autoByPid.get(808)?.title, 'Auto before flush')
      assert.equal(autoByPid.get(808)?.titleFrom, 'host')
      assert.equal(autoByPid.get(809)?.title, 'Manual rename')
      assert.equal(autoByPid.get(809)?.titleFrom, 'user')
    })
  })
})

describe('Started From (spec §3.32)', () => {
  it("maps Claude Code's entrypoint to a stable id, cleaning values it does not know, and names the ids it knows", () => {
    assert.equal(claudeStartedFrom('cli'), undefined, 'a plain terminal shows nothing')
    assert.equal(claudeStartedFrom(undefined), undefined)
    assert.equal(claudeStartedFrom(''), undefined)
    assert.equal(claudeStartedFrom('   '), undefined)
    assert.equal(claudeStartedFrom(7), undefined)
    assert.equal(claudeStartedFrom({ app: 'orca' }), undefined)
    assert.equal(claudeStartedFrom('orca'), 'orca')
    assert.equal(claudeStartedFrom('claude-desktop'), 'claude-desktop')
    assert.equal(claudeStartedFrom('sdk-cli'), 'script')
    assert.equal(claudeStartedFrom('sdk-ts'), 'script')
    assert.equal(claudeStartedFrom('sdk-py'), 'script')
    assert.equal(claudeStartedFrom('claude-vscode'), 'claude-vscode')
    assert.equal(claudeStartedFrom('remote_desktop'), 'remote_desktop')
    assert.equal(claudeStartedFrom('my app\n<b>v1.2</b>'), 'myappbv1.2b', 'only letters, digits and ._-')
    assert.equal(claudeStartedFrom('a'.repeat(40)), 'a'.repeat(24), 'at most 24 characters')
    assert.equal(claudeStartedFrom('<>!@#$%'), undefined, 'nothing left after cleaning')
    assert.equal(startedFromName('orca'), 'Orca', 'name of orca')
    assert.equal(startedFromName('claude-desktop'), 'Claude Desktop', 'name of claude-desktop')
    assert.equal(startedFromName('claude-vscode'), 'VS Code', 'name of claude-vscode')
    assert.equal(startedFromName('script'), 'Script', 'name of script')
    assert.equal(startedFromName('zed'), 'zed', 'an unknown id shows as it is')
    assert.equal(startedFromName('constructor'), 'constructor', 'never a name from the object prototype')
  })
})
