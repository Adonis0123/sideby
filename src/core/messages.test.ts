// Messages between Sessions (spec §3.32 step 2): target resolution, the Message file and its screenshots, delivery to

// a fake Claude message socket (a server in the fake HOME's temp folder, never a real session), the socket checks,
// the read receipt, the sender, and the bypass note. No test looks at the machine's real processes or sessions.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { createServer, type Server } from 'node:net'
import { basename, join } from 'node:path'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { inCase } from '../case-test-helpers.ts'
import {
  argsBypass,
  claudeSocketOf,
  isSocketFolderName,
  messageLine,
  PassingWriteError,
  sessionBypass,
  socketProblem,
  socketRoots,
  UnconfirmedWrite,
  writeToSocket,
} from '../families/claude/messaging.ts'
import { createRuntime } from '../runtime.ts'
import { UserError } from './errors.ts'
import { type LiveSessionDeps, type ProcessInfo, processView } from './live-sessions-procs.ts'
import {
  deliveredText,
  imageType,
  listMessages,
  type MessageDeps,
  resolveSenderSession,
  senderSession,
  sendMessage,
} from './messages.ts'

const START = Date.UTC(2026, 9, 20, 2, 14, 43)
const PROC_START = 'Tue Oct 20 02:14:43 2026'
const ID_A = '61230c3d-1111-4111-8111-111111111111'
const ID_B = '0799701d-2222-4222-8222-222222222222'
const ID_C = '0799aaaa-3333-4333-8333-333333333333'
const ID_G = '01a14d11-4444-4444-8444-444444444444'
const ID_P = '01a11fc9-6666-4666-8666-666666666666'
const SECRET = 'fake-SECRET-value-must-not-appear'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82])

const proc = (pid: number, command: string, ppid = 1): ProcessInfo => ({ pid, ppid, startMs: START, command })

function fakeDeps(procs: ProcessInfo[], env: Record<number, Record<string, string>> = {}): LiveSessionDeps {
  return {
    processes: async () => procs,
    envVar: async (pid, name) => env[pid]?.[name],
    openFiles: async () => [],
  }
}

/** A message socket served in `<fake temp>/cc-socks/<name>.sock`; `got` collects each connection's text. */
async function socketServer(h: FakeHome, name: string) {
  const root = join(h.home, '..', 'tmp')
  const dir = join(root, 'cc-socks')
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 })
  await fsp.chmod(dir, 0o700)
  const path = join(dir, `${name}.sock`)
  const got: string[] = []
  const ended: boolean[] = []
  const server: Server = createServer((c) => {
    let d = ''
    c.on('data', (x) => (d += x))
    c.on('end', () => {
      got.push(d)
      ended.push(true)
    })
  })
  await new Promise<void>((r) => server.listen(path, r))
  return { root, dir, path, got, ended, close: () => new Promise<void>((r) => server.close(() => r())) }
}

/** claude:001 (cc001) runs session A, claude:002 (cc002) runs B; grok:main runs G; pi:main has a guessed session. */
async function machine(h: FakeHome, sock: string, o: { inbound?: string; twoInB?: boolean } = {}) {
  await h.write('.claude/settings.json', '{}')
  await h.write('.claude-001/settings.json', '{}')
  await h.write(
    '.claude-002/settings.json',
    JSON.stringify({ model: 'x', ...(o.inbound ? { crossSessionInbound: o.inbound } : {}) }),
  )
  await h.write('.claude-002/.claude.json', `{"oauthAccount":"${SECRET}"}`)
  await h.write(
    '.config/sideby/config.json',
    JSON.stringify({ aliases: { cc001: 'claude:001', cc002: 'claude:002' } }),
  )
  const rec = (dir: string, pid: number, sessionId: string, cwd: string) =>
    h.write(
      `${dir}/sessions/${pid}.json`,
      JSON.stringify({
        pid,
        sessionId,
        cwd,
        status: 'idle',
        procStart: PROC_START,
        messagingSocketPath: sock,
      }),
    )
  await rec('.claude-001', 4101, ID_A, '/work/a')
  await rec('.claude-002', 4102, ID_B, '/work/b')
  if (o.twoInB) await rec('.claude-002', 4103, ID_C, '/work/c')
  await h.write(`.claude-002/sessions/4102.0123abcd.key`, SECRET, 0o600)
  await h.write(`.claude-002/projects/-work-b/${ID_B}.jsonl`, '{"type":"user"}\n')
  await h.write(
    '.grok/active_sessions.json',
    JSON.stringify([{ session_id: ID_G, pid: 555, pid_start: START * 1000, cwd: '/work/g' }]),
  )
  await h.mkdir('.grok/skills')
  await h.write('.pi/agent/AGENTS.md', '# rules\n')
  await h.write(
    `.pi/agent/sessions/--work-p--/2026-10-09T08-31-17-282Z_${ID_P}.jsonl`,
    `${JSON.stringify({ type: 'session', id: ID_P, cwd: '/work/p' })}\n`,
  )
  const procs = [
    proc(4101, 'claude'),
    proc(6000, '/bin/zsh -c sideby send', 4101),
    proc(6001, 'node sideby send', 6000),
    proc(4102, 'claude --dangerously-skip-permissions'),
    ...(o.twoInB ? [proc(4103, 'claude')] : []),
    proc(555, 'grok'),
    proc(800, 'node /usr/local/bin/pi'),
  ]
  return fakeDeps(procs, { 800: {} })
}

const depsFor = (procs: LiveSessionDeps, root: string, extra: Partial<MessageDeps> = {}): MessageDeps => ({
  procs,
  tempRoots: [root],
  selfPid: 999_999,
  ...extra,
})

describe('sideby send', () => {
  it('keeps the Message, delivers one JSON line to the Claude socket and closes, without reading any key file', async () => {
    await withFakeHome(async (h) => {
      const s = await socketServer(h, '4102')
      const procs = await machine(h, s.path, { inbound: 'accept' })
      const shot = await h.write('shot.png', PNG.toString('latin1'))
      await fsp.writeFile(shot, PNG)
      const opened: string[] = []
      const spy = (orig: (...a: never[]) => unknown) =>
        function (this: unknown, p: unknown, ...rest: never[]) {
          opened.push(String(p))
          return (orig as (...a: unknown[]) => unknown).call(this, p, ...rest)
        }
      const origRead = fsp.readFile
      const origOpen = fsp.open
      const origStream = fs.createReadStream
      fsp.readFile = spy(origRead as never) as typeof fsp.readFile
      fsp.open = spy(origOpen as never) as typeof fsp.open
      fs.createReadStream = spy(origStream as never) as typeof fs.createReadStream
      syncBuiltinESMExports()
      let r: Awaited<ReturnType<typeof sendMessage>>
      try {
        const rt = await createRuntime({ env: h.env })
        r = await sendMessage(
          rt,
          'cc002',
          { text: 'run the tests\nthen push', images: [shot] },
          depsFor(procs, s.root),
        )
      } finally {
        fsp.readFile = origRead
        fsp.open = origOpen
        fs.createReadStream = origStream
        syncBuiltinESMExports()
      }
      await s.close()
      assert.equal(r.status, 'delivered')
      assert.equal(r.note, undefined)
      assert.equal(r.to, 'cc002 · b · 0799701d')
      assert.equal(r.toAccount, 'claude:002')
      assert.match(r.id, /^[0-9a-f]{8}$/)
      assert.deepEqual(
        opened.filter((p) => /\.key$|\.claude\.json$|auth\.json$|proxy\.env$/.test(p)),
        [],
        'a key or credential file was opened',
      )
      assert.ok(opened.length > 0, 'the spy saw no reads at all')
      assert.equal(s.got.length, 1)
      assert.deepEqual(s.ended, [true])
      assert.ok(s.got[0]!.endsWith('}\n') && s.got[0]!.split('\n').length === 2)
      const line = JSON.parse(s.got[0]!)
      assert.deepEqual(Object.keys(line), ['type', 'message'])
      assert.equal(line.type, 'user')
      assert.equal(line.message.role, 'user')
      assert.equal(
        line.message.content,
        `sideby message ${r.id} from the user via sideby\nrun the tests\nthen push\nScreenshot: ${r.attachments[0]}`,
      )
      // The Message file and its screenshot: mode 600 in folders of mode 700, under the target session's folder.
      const state = h.path('.local/state/sideby/messages')
      assert.equal(r.file, join(state, ID_B, basename(r.file)))
      assert.match(basename(r.file), new RegExp(`^\\d{4}-\\d\\d-\\d\\dT\\d\\d-\\d\\d-\\d\\dZ-${r.id}\\.md$`))
      for (const p of [r.file, r.attachments[0]!]) assert.equal((await fsp.stat(p)).mode & 0o777, 0o600)
      for (const p of [state, join(state, ID_B)]) assert.equal((await fsp.stat(p)).mode & 0o777, 0o700)
      assert.ok(r.attachments[0]!.endsWith('-1.png'))
      assert.deepEqual(await fsp.readFile(r.attachments[0]!), PNG)
      const md = await fsp.readFile(r.file, 'utf8')
      assert.match(
        md,
        new RegExp(`^# sideby message ${r.id}\n\nFrom: the user\nTo: cc002 · b · 0799701d\nSent: `),
      )
      assert.match(md, /run the tests\nthen push\n\nScreenshots:\n- .*-1\.png\n$/)
      assert.match(
        r.pasteText,
        new RegExp(
          `^Read the message sideby kept for you at .*\\(sideby message ${r.id}\\) and the screenshots it lists\\. Answer the user in the language they write in\\.$`,
        ),
      )
      assert.ok(!JSON.stringify(r).includes(SECRET))
      const kept = JSON.parse(await fsp.readFile(r.file.replace(/\.md$/, '.json'), 'utf8'))
      assert.equal(kept.status, 'delivered')
      assert.equal((await fsp.stat(r.file.replace(/\.md$/, '.json'))).mode & 0o777, 0o600)
    })
  })

  it('names the sender only when its signals agree, gives a Reply line only to one it knows exactly, and refuses to send to that same session', async () => {
    await inCase(
      'names the sender it finds among its parent processes, and refuses to send to that same session',
      async () => {
        await withFakeHome(async (h) => {
          const s = await socketServer(h, '4102')
          const procs = await machine(h, s.path, { inbound: 'accept' })
          const rt = await createRuntime({ env: h.env })
          const r = await sendMessage(rt, ID_B, { text: 'hi' }, depsFor(procs, s.root, { selfPid: 6001 }))
          // The Panel sends as the user, whatever process the server runs under: no sender, no Reply line.
          const user = await sendMessage(
            rt,
            ID_B,
            { text: 'hi', fromUser: true },
            depsFor(procs, s.root, { selfPid: 6001 }),
          )
          // A sender that is only a guess (pi's newest session) is named, but given no Reply line: it may be another one.
          const guessed = await sendMessage(
            rt,
            ID_B,
            { text: 'hi', fromSessionId: ID_P },
            depsFor(procs, s.root),
          )
          // WHY: an AI's command whose session sideby cannot tell must not read as the user's own words.
          const marks: Record<string, string>[] = [
            { SIDEBY_ACCOUNT: 'grok:main' },
            { CLAUDECODE: '1' },
            { CODEX_THREAD_ID: 'gone' },
          ]
          for (const mark of marks) {
            const ai = await createRuntime({ env: { ...h.env, ...mark } })
            const lost = await sendMessage(ai, ID_B, { text: 'hi' }, depsFor(procs, s.root))
            assert.equal(lost.from, undefined)
            assert.equal(
              JSON.parse(s.got.pop()!).message.content,
              `sideby message ${lost.id} from an unknown session via sideby\nhi`,
            )
            assert.match(await fsp.readFile(lost.file, 'utf8'), /\nFrom: an unknown session\n/)
          }
          const panel = await createRuntime({ env: { ...h.env, CLAUDECODE: '1' } })
          await sendMessage(panel, ID_B, { text: 'hi', fromUser: true }, depsFor(procs, s.root))
          assert.match(JSON.parse(s.got.pop()!).message.content, / from the user via sideby\n/)
          await s.close()
          assert.equal(r.from, 'cc001 · a · 61230c3d')
          // A sender sideby knows exactly gets the line to answer with, in the delivered text and the kept file.
          const reply = `Reply: sideby send ${ID_A} "<text>"`
          assert.equal(
            JSON.parse(s.got[0]!).message.content,
            `sideby message ${r.id} from cc001 · a · 61230c3d\nhi\n${reply}`,
          )
          assert.ok((await fsp.readFile(r.file, 'utf8')).endsWith(`hi\n\n${reply}\n`))
          assert.equal(user.from, undefined)
          assert.match(guessed.from ?? '', /01a11fc9/)
          for (const [i, m] of [user, guessed].entries()) {
            assert.doesNotMatch(JSON.parse(s.got[i + 1]!).message.content, /Reply:/)
            assert.doesNotMatch(await fsp.readFile(m.file, 'utf8'), /Reply:/)
          }
          await assert.rejects(
            sendMessage(rt, 'cc001', { text: 'hi' }, depsFor(procs, s.root, { selfPid: 6001 })),
            (e: Error) => e instanceof UserError && e.code === 'same-session',
          )
        })
        assert.equal(
          senderSession(3, [proc(3, 'x', 2), proc(2, 'y', 3)], []),
          undefined,
          'a parent loop ends the walk',
        )
      },
    )
    await inCase(
      'skips direct delivery for Claude, Codex and agy when sender signals conflict, keeping message file without Reply (ADR-0088)',
      async () => {
        await withFakeHome(async (h) => {
          const s = await socketServer(h, '4102')
          await h.write('.claude/settings.json', '{}')
          await h.write('.claude-002/settings.json', JSON.stringify({ crossSessionInbound: 'accept' }))
          await h.write(
            '.claude-002/sessions/4102.json',
            JSON.stringify({
              pid: 4102,
              sessionId: ID_B,
              cwd: '/work/b',
              status: 'idle',
              procStart: PROC_START,
              messagingSocketPath: s.path,
            }),
          )
          const codexId = '11112222-3333-4444-8555-666677778888'
          const rollout = `.codex/sessions/2026/11/26/rollout-2026-11-26T10-00-00-${codexId}.jsonl`
          await h.write(
            rollout,
            `${JSON.stringify({ type: 'session_meta', payload: { id: codexId, cwd: '/work/cx' } })}\n`,
          )
          const agySenderId = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
          const agyTargetId = '0f8fad5b-d9cb-469f-a165-70867728950e'
          const agyOtherId = '3b1f2c90-1111-4222-8333-444444444444'
          const nowIso = new Date().toISOString()
          await h.mkdir('.gemini/antigravity-cli')
          await h.write(
            '.local/state/sideby/agy-live/701.json',
            JSON.stringify({
              version: 1,
              pid: 701,
              procStart: START,
              conversationId: agySenderId,
              title: 'Sender agy',
              agentState: 'working',
              updatedAt: nowIso,
            }),
            0o600,
          )
          await h.write(
            '.local/state/sideby/agy-live/702.json',
            JSON.stringify({
              version: 1,
              pid: 702,
              procStart: START,
              conversationId: agyTargetId,
              title: 'Target agy',
              agentState: 'idle',
              updatedAt: nowIso,
            }),
            0o600,
          )

          const procs: LiveSessionDeps = {
            processes: async () => [
              proc(4102, 'claude'),
              proc(4201, 'codex'),
              proc(701, 'agy acp'),
              proc(702, 'agy acp'),
              proc(799, 'node sideby send', 701),
            ],
            envVar: async (pid, name) => {
              if (pid === 701 && name === 'ORCA_STRUCTURED_SESSION') return '1'
              if (pid === 701 && name === 'ORCA_AGENT_SESSION_ID') return 'orca-sender'
              if (pid === 702 && name === 'ORCA_STRUCTURED_SESSION') return '1'
              if (pid === 702 && name === 'ORCA_AGENT_SESSION_ID') return 'orca-target'
              return undefined
            },
            openFiles: async (pid) => (pid === 4201 ? [h.path(rollout)] : []),
          }
          const orcaAgents: NonNullable<MessageDeps['orcaAgents']> = async () => ({
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                agents: [
                  { orcaSessionId: 'orca-sender', kind: 'chat', state: 'working' },
                  { orcaSessionId: 'orca-target', kind: 'chat', state: 'done' },
                ],
              },
            }),
          })
          let codexCalls = 0
          let orcaCalls = 0
          const rt = await createRuntime({
            env: {
              ...h.env,
              ORCA_STRUCTURED_SESSION: '1',
              ORCA_AGENT_SESSION_ID: 'orca-sender',
              ANTIGRAVITY_CONVERSATION_ID: agyOtherId,
            },
          })
          const sharedDeps: MessageDeps = {
            procs,
            tempRoots: [s.root],
            selfPid: 799,
            orcaAgents,
            runCodex: async () => {
              codexCalls++
              return 0
            },
            runOrcaSend: async () => {
              orcaCalls++
              return { exitCode: 0, stdout: '{"ok":true}' }
            },
          }
          try {
            for (const target of [ID_B, codexId, agyTargetId]) {
              const r = await sendMessage(rt, target, { text: 'conflict check' }, sharedDeps)
              assert.equal(r.status, 'paste-needed')
              assert.equal(r.from, undefined)
              assert.match(r.note!, /could not verify which session sent this message/)
              assert.match(r.pasteText, new RegExp(`sideby message ${r.id}`))
              const body = await fsp.readFile(r.file, 'utf8')
              assert.match(body, /conflict check/)
              assert.doesNotMatch(body, /^Reply:/m)
            }
            assert.equal(s.got.length, 0)
            assert.equal(codexCalls, 0)
            assert.equal(orcaCalls, 0)
          } finally {
            await s.close()
          }
        })
      },
    )
  })

  it('resolves an id, its first 8 characters or the id it was handed over from, and lists several sessions instead of guessing', async () => {
    await inCase(
      'resolves an id, its first 8 characters, and lists several sessions instead of guessing',
      async () => {
        await withFakeHome(async (h) => {
          const s = await socketServer(h, '4102')
          const procs = await machine(h, s.path, { inbound: 'accept', twoInB: true })
          const rt = await createRuntime({ env: h.env })
          const d = depsFor(procs, s.root)
          await assert.rejects(
            sendMessage(rt, 'cc002', { text: 'x' }, d),
            (e: Error) =>
              e instanceof UserError &&
              e.code === 'several-sessions' &&
              /cc002 runs 2 sessions now; send to one by its id:\n {2}sideby send 0799701d "<text>"/.test(
                e.message,
              ),
          )
          // `0799` is too short to be an id; `0799701d` names exactly one.
          await assert.rejects(
            sendMessage(rt, '0799', { text: 'x' }, d),
            (e: Error) => (e as UserError).code === 'no-session',
          )
          assert.equal((await sendMessage(rt, '0799701d', { text: 'x' }, d)).toSessionId, ID_B)
          assert.equal((await sendMessage(rt, ID_C, { text: 'x' }, d)).toSessionId, ID_C)
          await assert.rejects(
            sendMessage(rt, 'claude:main', { text: 'x' }, d),
            (e: Error) =>
              (e as UserError).code === 'no-session' &&
              /claude:main has no running session now/.test(e.message),
          )
          await assert.rejects(
            sendMessage(rt, 'cc002', { text: '   ' }, d),
            (e: Error) => (e as UserError).code === 'empty',
          )
          await s.close()
        })
      },
    )
    await inCase(
      'sends to the session an old id was handed over to, and says so in handedOverFrom',
      async () => {
        await withFakeHome(async (h) => {
          const s = await socketServer(h, '4102')
          const procs = await machine(h, s.path)
          const old = '05966d31-7777-4777-8777-777777777777'
          const chain = '.local/state/sideby/handoffs/c1'
          await h.write(`${chain}/run-mvt4ly8k-a.json`, JSON.stringify({ sessionId: old }))
          await h.write(`${chain}/run-mvt4lz00-b.json`, JSON.stringify({ sessionId: ID_G }))
          const rt = await createRuntime({ env: h.env })
          const r = await sendMessage(rt, old.slice(0, 8), { text: 'x' }, depsFor(procs, s.root))
          await s.close()
          assert.equal(r.toSessionId, ID_G)
          assert.equal(r.toAccount, 'grok:main')
          assert.equal(r.handedOverFrom, old)
          assert.equal(r.status, 'paste-needed')
          // A session named by its own id carries no handedOverFrom.
          const direct = await sendMessage(rt, ID_G, { text: 'y' }, depsFor(procs, s.root))
          assert.equal('handedOverFrom' in direct, false)
        })
      },
    )
  })

  it('asks for a paste, with a plain reason, for Hosts without a channel, a guessed session or a settings file it cannot read', async () => {
    await inCase(
      'asks for a paste for Hosts without a channel and for a guessed session, with a plain reason',
      async () => {
        await withFakeHome(async (h) => {
          const s = await socketServer(h, '4102')
          const procs = await machine(h, s.path)
          const rt = await createRuntime({ env: h.env })
          const g = await sendMessage(rt, 'grok:main', { text: 'x' }, depsFor(procs, s.root))
          assert.equal(g.status, 'paste-needed')
          assert.match(
            g.note!,
            /^Grok Build cannot receive messages directly yet; paste the line into its terminal tab$/,
          )
          assert.match(
            g.pasteText,
            new RegExp(`^Read the message .*\\(sideby message ${g.id}\\)\\. Answer the user in `),
          )
          const p = await sendMessage(rt, 'pi:main', { text: 'x' }, depsFor(procs, s.root))
          assert.equal(p.status, 'paste-needed')
          assert.match(
            p.note!,
            /could not tell which pi:main session is running \(picked the newest one\)\. Paste the line into the right tab/,
          )
          await s.close()
          assert.equal(s.got.length, 0)
          // Both are kept all the same.
          assert.match(await fsp.readFile(g.file, 'utf8'), /^# sideby message /)
        })
      },
    )
    await inCase(
      'hands over a paste, without connecting, when the settings file cannot be read',
      async () => {
        await withFakeHome(async (h) => {
          const s = await socketServer(h, '4102')
          const procs = await machine(h, s.path)
          await h.write('.claude-002/settings.json', '{ not json')
          const rt = await createRuntime({ env: h.env })
          const r = await sendMessage(rt, 'cc002', { text: 'x' }, depsFor(procs, s.root))
          await s.close()
          assert.equal(r.status, 'paste-needed')
          assert.match(
            r.note!,
            /^sideby could not tell if cc002 accepts messages \(settings\.json cannot be changed safely/,
          )
          assert.equal(s.got.length, 0)
        })
      },
    )
  })

  it('refuses anything but a screenshot up to 20 MB before writing anything', async () => {
    await withFakeHome(async (h) => {
      const s = await socketServer(h, '4102')
      const procs = await machine(h, s.path)
      const rt = await createRuntime({ env: h.env })
      const text = await h.write('notes.txt', 'just text')
      const big = h.path('big.png')
      await fsp.writeFile(big, PNG)
      await fsp.truncate(big, 20 * 1024 * 1024 + 1)
      await assert.rejects(
        sendMessage(rt, 'cc002', { text: 'x', images: [text] }, depsFor(procs, s.root)),
        /notes\.txt is not a PNG, JPEG, GIF or WebP image\. Attach a screenshot in one of those formats/,
      )
      await assert.rejects(
        sendMessage(rt, 'cc002', { text: 'x', images: [big] }, depsFor(procs, s.root)),
        /big\.png is over 20 MB\. Crop it or pick a smaller screenshot/,
      )
      await assert.rejects(
        sendMessage(rt, 'cc002', { text: 'x', images: [h.path('gone.png')] }, depsFor(procs, s.root)),
        /sideby cannot read .*gone\.png; check the path/,
      )
      await s.close()
      assert.equal(await fsp.stat(h.path('.local/state/sideby/messages')).catch(() => null), null)
    })
    assert.equal(imageType(Buffer.from('GIF89a')), 'gif')
    assert.equal(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg')
    assert.equal(imageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'webp')
  })

  it('tries again only a delivery that failed before writing, then falls back to a paste', async () => {
    await inCase(
      'falls back to a paste when the socket refuses, does not answer, or fails a check',
      async () => {
        await withFakeHome(async (h) => {
          const s = await socketServer(h, '4102')
          // A socket nobody listens on any more: rename it away before the server closes (which removes only its name).
          const stale = join(s.dir, 'stale.sock')
          await fsp.rename(s.path, stale)
          await s.close()
          const procs = await machine(h, stale, { inbound: 'accept' })
          const rt = await createRuntime({ env: h.env })
          // A refused connection may pass: tried three times, 2 s then 4 s apart, before the paste.
          const slept: number[] = []
          const r = await sendMessage(
            rt,
            'cc002',
            { text: 'x' },
            depsFor(procs, s.root, { sleep: async (ms) => void slept.push(ms) }),
          )
          assert.equal(r.status, 'paste-needed')
          assert.deepEqual(slept, [2000, 4000])
          assert.match(
            r.note!,
            /^sideby could not reach cc002 · b · 0799701d \(it refused the connection; tried 3 times\); paste the line into its tab$/,
          )
          const slow = await sendMessage(
            rt,
            'cc002',
            { text: 'x' },
            depsFor(procs, s.root, {
              write: (_p, _line, ms) => {
                assert.equal(ms, 3000)
                return Promise.reject(new Error(`it did not answer within ${ms / 1000} s`))
              },
            }),
          )
          assert.match(slow.note!, /\(it did not answer within 3 s\)/)
          const other = await sendMessage(rt, 'cc002', { text: 'x' }, depsFor(procs, s.root, { uid: 4242 }))
          assert.match(
            other.note!,
            /^sideby did not deliver it because its message channel folder belongs to another user on this computer;/,
          )
        })
      },
    )
    await inCase('tries a delivery that failed before writing again, and delivers it once', async () => {
      await withFakeHome(async (h) => {
        const s = await socketServer(h, '4102')
        const procs = await machine(h, s.path, { inbound: 'accept' })
        const rt = await createRuntime({ env: h.env })
        const slept: number[] = []
        let tries = 0
        const r = await sendMessage(
          rt,
          'cc002',
          { text: 'hello again' },
          depsFor(procs, s.root, {
            sleep: async (ms) => void slept.push(ms),
            write: async (path, line, ms, verify) => {
              if (++tries < 3) throw new PassingWriteError('it refused the connection')
              return writeToSocket(path, line, ms, verify)
            },
          }),
        )
        await s.close()
        assert.equal(r.status, 'delivered')
        assert.equal(r.note, undefined)
        assert.deepEqual(slept, [2000, 4000])
        assert.equal(s.got.length, 1)
        assert.match(s.got[0]!, /hello again/)
        const kept = JSON.parse(await fsp.readFile(r.file.replace(/\.md$/, '.json'), 'utf8'))
        assert.equal(kept.status, 'delivered')
        assert.equal('retry' in kept, false)
      })
    })
    await inCase(
      'never tries again after a write that may have arrived, or once the session is gone',
      async () => {
        await withFakeHome(async (h) => {
          const s = await socketServer(h, '4102')
          const procs = await machine(h, s.path, { inbound: 'accept' })
          const rt = await createRuntime({ env: h.env })
          let writes = 0
          const slept: number[] = []
          const half = await sendMessage(
            rt,
            'cc002',
            { text: 'x' },
            depsFor(procs, s.root, {
              sleep: async (ms) => void slept.push(ms),
              write: async () => {
                writes++
                throw new UnconfirmedWrite('it did not answer within 3 s')
              },
            }),
          )
          assert.equal(half.status, 'unknown')
          assert.equal(writes, 1)
          // The target's process ended after the first refusal: no second try.
          writes = 0
          let alive = true
          const gone: LiveSessionDeps = {
            ...procs,
            processes: async () => (await procs.processes()).filter((p) => alive || p.pid !== 4102),
          }
          const r = await sendMessage(
            rt,
            'cc002',
            { text: 'x' },
            depsFor(gone, s.root, {
              sleep: async (ms) => void slept.push(ms),
              write: async () => {
                writes++
                alive = false
                throw new PassingWriteError('it refused the connection')
              },
            }),
          )
          await s.close()
          assert.equal(r.status, 'paste-needed')
          assert.equal(writes, 1)
          assert.deepEqual(slept, [])
          assert.match(r.note!, /\(it refused the connection\); paste the line/)
        })
      },
    )
  })
})

describe('the message socket checks', () => {
  it('accepts only a socket of this user in cc-socks inside a temp folder, and times out a socket that does not read', async () => {
    await withFakeHome(async (h) => {
      const s = await socketServer(h, '1')
      const uid = process.getuid?.()
      const o = { tempRoots: [s.root], uid }
      assert.equal(await socketProblem(s.path, o), null)
      assert.equal(
        await socketProblem('rel/cc-socks/1.sock', o),
        'its message channel path is invalid (restart the session to fix it)',
      )
      const link = join(s.dir, 'link.sock')
      await fsp.symlink(s.path, link)
      assert.equal(
        await socketProblem(link, o),
        'its message channel is a symlink instead of a live channel (restart the session to fix it)',
      )
      assert.equal(
        await socketProblem(join(s.dir, 'none.sock'), o),
        'its message channel is gone (the session may have ended)',
      )
      const file = join(s.dir, 'file.sock')
      await fsp.writeFile(file, '')
      assert.equal(
        await socketProblem(file, o),
        'its message channel is not a valid channel file (restart the session to fix it)',
      )
      assert.equal(
        await socketProblem(s.path, { tempRoots: [h.home], uid }),
        'its message channel is outside the system temp folder (restart the session to fix it)',
      )
      const elsewhere = join(s.root, 'socks')
      await fsp.mkdir(elsewhere)
      assert.equal(
        await socketProblem(join(elsewhere, '1.sock'), o),
        'its message channel is not in a cc-socks folder (restart the session to fix it)',
      )
      // Claude Code's per-user fallback folder, `cc-socks-<uid>`, is accepted for this user only.
      if (uid !== undefined) {
        const mine = join(s.root, `cc-socks-${uid}`)
        await fsp.mkdir(mine, { mode: 0o700 })
        await fsp.chmod(mine, 0o700)
        const srv = createServer()
        const minePath = join(mine, '2.sock')
        await new Promise<void>((r) => srv.listen(minePath, r))
        assert.equal(await socketProblem(minePath, o), null)
        assert.equal(
          await socketProblem(minePath, { ...o, uid: uid + 1 }),
          'its message channel is not in a cc-socks folder (restart the session to fix it)',
        )
        await new Promise<void>((r) => srv.close(() => r()))
      }
      if (uid !== undefined)
        assert.equal(
          await socketProblem(s.path, { ...o, uid: uid + 1 }),
          'its message channel folder belongs to another user on this computer',
        )
      await fsp.chmod(s.dir, 0o755)
      assert.equal(
        await socketProblem(s.path, o),
        'other users on this computer can access its message channel folder (restart the session to fix it)',
      )
      await fsp.chmod(s.dir, 0o700)
      await s.close()

      // A server that never reads: the line cannot be written out, so the write gives up after its timeout.
      const held: import('node:net').Socket[] = []
      const quiet = createServer({ pauseOnConnect: true }, (c) => held.push(c))
      const qp = join(s.dir, 'q.sock')
      await new Promise<void>((r) => quiet.listen(qp, r))
      const t0 = Date.now()
      // The line was handed over before the time ran out, so the outcome is unknown, not a refusal.
      await assert.rejects(
        writeToSocket(qp, messageLine('x'.repeat(16 * 1024 * 1024)), 200),
        (e) => e instanceof UnconfirmedWrite && /did not answer within 0\.2 s/.test(e.message),
      )
      // A failed check before writing is an ordinary refusal.
      await assert.rejects(
        writeToSocket(
          qp,
          messageLine('x'),
          2000,
          async () => 'its message channel changed while sending (send again)',
        ),
        (e) => !(e instanceof UnconfirmedWrite) && /changed while sending/.test((e as Error).message),
      )
      assert.ok(Date.now() - t0 < 2000)
      for (const c of held) c.destroy()
      await new Promise<void>((r) => quiet.close(() => r()))
    })
  })

  it('looks for cc-socks under XDG_RUNTIME_DIR first, then the system temp folders', () => {
    const roots = socketRoots({ XDG_RUNTIME_DIR: '/run/user/1000' })
    assert.equal(roots[0], '/run/user/1000')
    assert.ok(roots.includes('/tmp'))
    assert.deepEqual(socketRoots({}), socketRoots({ XDG_RUNTIME_DIR: 'relative/dir' }))
    assert.ok(!socketRoots({ XDG_RUNTIME_DIR: '' }).includes(''))
    assert.equal(isSocketFolderName('cc-socks', 501), true)
    assert.equal(isSocketFolderName('cc-socks-501', 501), true)
    assert.equal(isSocketFolderName('cc-socks-502', 501), false)
    assert.equal(isSocketFolderName('cc-socks-502', undefined), true)
    assert.equal(isSocketFolderName('cc-socks-', 501), false)
    assert.equal(isSocketFolderName('socks', 501), false)
  })

  it('reads the socket path only from a record whose process still runs that session', async () => {
    await withFakeHome(async (h) => {
      await h.write(
        '.claude-002/sessions/4102.json',
        JSON.stringify({
          sessionId: ID_B,
          procStart: PROC_START,
          messagingSocketPath: '/tmp/cc-socks/4102.sock',
        }),
      )
      const dir = h.path('.claude-002')
      const alive = processView(fakeDeps([proc(4102, 'claude')]))
      assert.deepEqual(await claudeSocketOf(dir, 4102, ID_B, alive), { path: '/tmp/cc-socks/4102.sock' })
      assert.deepEqual(await claudeSocketOf(dir, 4102, ID_B, processView(fakeDeps([]))), {
        problem: 'the session has ended',
      })
      const reused = processView(fakeDeps([{ ...proc(4102, 'claude'), startMs: START + 3_600_000 }]))
      assert.deepEqual(await claudeSocketOf(dir, 4102, ID_B, reused), { problem: 'the session has ended' })
      assert.deepEqual(await claudeSocketOf(dir, 4102, ID_A, alive), {
        problem: 'that terminal is now running a different session',
      })
    })
  })
})

describe('bypass and the read receipt', () => {
  it('tells from the transcript, else the arguments, whether a session holds messages, and says what to do', async () => {
    await withFakeHome(async (h) => {
      const t = await h.write(
        't.jsonl',
        [
          '{"type":"permission-mode","permissionMode":"bypassPermissions"}',
          '{"type":"user","message":"x"}',
          '{"type":"permission-mode","permissionMode":"default"}',
        ].join('\n'),
      )
      assert.equal(await sessionBypass(t, ['--dangerously-skip-permissions']), false, 'the last record wins')
      assert.equal(await sessionBypass(h.path('none.jsonl'), ['--dangerously-skip-permissions']), true)
      assert.equal(argsBypass(['--permission-mode', 'bypassPermissions']), true)
      assert.equal(argsBypass(['--permission-mode=bypassPermissions']), true)
      assert.equal(argsBypass(['--permission-mode', 'plan']), false)

      const s = await socketServer(h, '4102')
      const procs = await machine(h, s.path)
      const rt = await createRuntime({ env: h.env })
      const held = await sendMessage(rt, 'cc002', { text: 'x' }, depsFor(procs, s.root))
      assert.equal(held.status, 'delivered')
      assert.equal(
        held.note,
        'sent, but cc002 needs your approval: approve the message in its terminal within 5 minutes, or run `sideby messages inbound accept` to receive future messages right away',
      )
      assert.equal(held.needsApproval, true)
      const plain = await sendMessage(rt, 'cc001', { text: 'x' }, depsFor(procs, s.root))
      assert.equal(plain.note, undefined, 'a session not in bypass shows it at once')
      assert.equal(plain.needsApproval, undefined)
      await s.close()
      const kept = JSON.parse(await fsp.readFile(held.file.replace(/\.md$/, '.json'), 'utf8'))
      assert.equal(kept.needsApproval, true, 'the receipt remembers it waits for approval')
      assert.deepEqual(
        (await listMessages(rt, { to: 'cc002' })).map((m) => [m.status, m.needsApproval]),
        [['delivered', true]],
        'still within the time Claude Code keeps it',
      )
      // Approved in time: the id shows in the transcript, the Message is read and no longer waits.
      await fsp.appendFile(
        h.path(`.claude-002/projects/-work-b/${ID_B}.jsonl`),
        `${JSON.stringify({ type: 'user', message: { content: deliveredText(held.id, undefined, 'x', []) } })}\n`,
      )
      const read = (await listMessages(rt, { to: 'cc002' }))[0]!
      assert.equal(read.status, 'read')
      assert.equal(read.needsApproval, undefined)
    })
    await withFakeHome(async (h) => {
      // Nobody approved it within 6 minutes: Claude Code dropped it, so the user pastes the line instead.
      const s = await socketServer(h, '4102')
      const procs = await machine(h, s.path)
      const sent = new Date('2026-10-21T10:00:00Z')
      let clock = sent
      const rt = await createRuntime({ env: h.env, now: () => clock })
      const held = await sendMessage(rt, 'cc002', { text: 'x' }, depsFor(procs, s.root))
      await s.close()
      assert.equal(held.needsApproval, true)
      clock = new Date(sent.getTime() + 5 * 60_000)
      assert.equal((await listMessages(rt))[0]!.status, 'delivered')
      clock = new Date(sent.getTime() + 7 * 60_000)
      const late = (await listMessages(rt))[0]!
      assert.equal(late.status, 'paste-needed')
      assert.equal(late.needsApproval, undefined)
      assert.match(late.note!, /nobody approved it within 5 minutes/)
      const kept = JSON.parse(await fsp.readFile(held.file.replace(/\.md$/, '.json'), 'utf8'))
      assert.equal(kept.status, 'paste-needed')
      assert.equal(kept.needsApproval, undefined)
    })
    await withFakeHome(async (h) => {
      // "hold" waits for approval in every session, bypass or not.
      const s = await socketServer(h, '4102')
      const procs = await machine(h, s.path)
      await h.write('.claude-001/settings.json', '{"crossSessionInbound":"hold"}')
      const rt = await createRuntime({ env: h.env })
      const r = await sendMessage(rt, 'cc001', { text: 'x' }, depsFor(procs, s.root))
      await s.close()
      assert.equal(r.status, 'delivered')
      assert.equal(r.needsApproval, true)
    })
    await withFakeHome(async (h) => {
      const s = await socketServer(h, '4102')
      const procs = await machine(h, s.path, { inbound: 'refuse' })
      const rt = await createRuntime({ env: h.env })
      const r = await sendMessage(rt, 'cc002', { text: 'x' }, depsFor(procs, s.root))
      await s.close()
      assert.equal(r.status, 'paste-needed')
      assert.match(r.note!, /cc002 blocks messages from other sessions \(crossSessionInbound is "refuse"\)/)
      assert.equal(s.got.length, 0)
    })
  })

  it('marks a Message read once its id shows in the end of the target transcript, keeping an unconfirmed one unknown until then', async () => {
    await inCase(
      'marks a Message read once its id shows in the end of the target transcript, newest first',
      async () => {
        await withFakeHome(async (h) => {
          const s = await socketServer(h, '4102')
          const procs = await machine(h, s.path, { inbound: 'accept' })
          const rt = await createRuntime({ env: h.env })
          const one = await sendMessage(rt, 'cc002', { text: 'first' }, depsFor(procs, s.root))
          const two = await sendMessage(rt, 'cc001', { text: 'second' }, depsFor(procs, s.root))
          await s.close()
          assert.deepEqual(
            (await listMessages(rt)).map((m) => [m.id, m.status]),
            [
              [two.id, 'delivered'],
              [one.id, 'delivered'],
            ],
          )
          const transcript = h.path(`.claude-002/projects/-work-b/${ID_B}.jsonl`)
          // Old content first, so the id sits only near the end of a file larger than the part that is read.
          await fsp.writeFile(transcript, `${'{"type":"assistant","x":"pad"}\n'.repeat(20_000)}`)
          await fsp.appendFile(
            transcript,
            `${JSON.stringify({ type: 'user', message: { content: deliveredText(one.id, undefined, 'first', []) } })}\n`,
          )
          const now = await listMessages(rt)
          assert.deepEqual(
            now.map((m) => [m.id, m.status]),
            [
              [two.id, 'delivered'],
              [one.id, 'read'],
            ],
          )
          assert.ok(!('transcript' in now[0]!), 'the transcript path stays internal')
          assert.deepEqual(
            (await listMessages(rt, { to: 'cc002' })).map((m) => m.id),
            [one.id],
          )
          assert.deepEqual(
            (await listMessages(rt, { to: '61230c3d' })).map((m) => m.id),
            [two.id],
          )
          assert.equal((await listMessages(rt, { limit: 1 })).length, 1)
          const kept = JSON.parse(await fsp.readFile(one.file.replace(/\.md$/, '.json'), 'utf8'))
          assert.equal(kept.status, 'read')
        })
      },
    )
    await inCase(
      'keeps a written but unconfirmed Message unknown, with no paste asked, until its id shows',
      async () => {
        await withFakeHome(async (h) => {
          const s = await socketServer(h, '4102')
          const procs = await machine(h, s.path, { inbound: 'accept' })
          let clock = new Date('2026-10-31T08:00:00Z')
          const rt = await createRuntime({ env: h.env, now: () => clock })
          const half = depsFor(procs, s.root, {
            write: () => Promise.reject(new UnconfirmedWrite('it did not answer within 3 s')),
          })
          const r = await sendMessage(rt, 'cc002', { text: 'first' }, half)
          await s.close()
          assert.equal(r.status, 'unknown')
          assert.match(
            r.note!,
            /^sideby wrote it to cc002 · b · 0799701d but could not confirm it arrived \(it did not answer within 3 s\)\./,
          )
          assert.doesNotMatch(r.note!, /paste|has ended/i)
          assert.match(r.pasteText, new RegExp(`sideby message ${r.id}`))
          // No time turns it into anything else: an hour later it is still unknown.
          clock = new Date('2026-10-31T09:00:00Z')
          assert.deepEqual(
            (await listMessages(rt)).map((m) => [m.id, m.status]),
            [[r.id, 'unknown']],
          )
          const transcript = h.path(`.claude-002/projects/-work-b/${ID_B}.jsonl`)
          await fsp.appendFile(
            transcript,
            `${JSON.stringify({ type: 'user', message: { content: deliveredText(r.id, undefined, 'first', []) } })}\n`,
          )
          assert.deepEqual(
            (await listMessages(rt)).map((m) => [m.id, m.status]),
            [[r.id, 'read']],
          )
          const kept = JSON.parse(await fsp.readFile(r.file.replace(/\.md$/, '.json'), 'utf8'))
          assert.equal(kept.status, 'read')
        })
      },
    )
  })
})

describe('a receipt that cannot be recorded', () => {
  it('still returns the delivery result with a note instead of failing', async () => {
    await withFakeHome(async (h) => {
      const s = await socketServer(h, '4102')
      const procs = await machine(h, s.path, { inbound: 'accept' })
      const folder = h.path(`.local/state/sideby/messages/${ID_B}`)
      const rt = await createRuntime({ env: h.env })
      let r: Awaited<ReturnType<typeof sendMessage>>
      try {
        r = await sendMessage(
          rt,
          'cc002',
          { text: 'hello' },
          depsFor(procs, s.root, {
            write: async () => {
              // Delivered; then the folder turns read-only, so the final receipt write fails.
              await fsp.chmod(folder, 0o500)
            },
          }),
        )
      } finally {
        await fsp.chmod(folder, 0o700)
        await s.close()
      }
      assert.equal(r.status, 'delivered')
      assert.match(r.note ?? '', /could not save the message status \(EACCES\)/)
    })
  })

  it('resolves messages --to orca_session_id:<id> via live sessions while keeping receipt filtering for accounts/ids, and falls back to env sender (ADR-0088)', async () => {
    await withFakeHome(async (h) => {
      const s = await socketServer(h, '4102')
      const procs = await machine(h, s.path, { inbound: 'accept' })
      const rt = await createRuntime({ env: h.env })
      try {
        const sent = await sendMessage(rt, 'cc002', { text: 'kept receipt' }, depsFor(procs, s.root))
        // WHY: existing receipt filtering still finds exited sessions by account/id/prefix without needing live procs (ADR-0088).
        const byAccount = await listMessages(rt, { to: 'cc002' })
        assert.equal(byAccount.length, 1)
        assert.equal(byAccount[0]!.id, sent.id)
        const byPrefix = await listMessages(rt, { to: ID_B.slice(0, 8) })
        assert.equal(byPrefix.length, 1)

        const agyConv = '0f8fad5b-d9cb-469f-a165-70867728950e'
        const orcaId = 'orca-live-42'
        await h.write(
          `.local/state/sideby/messages/${agyConv}/2026-11-26T10-00-00Z-a1b2c3d4.md`,
          '# sideby message a1b2c3d4\n',
          0o600,
        )
        await h.write(
          `.local/state/sideby/messages/${agyConv}/2026-11-26T10-00-00Z-a1b2c3d4.json`,
          JSON.stringify({
            id: 'a1b2c3d4',
            to: 'agy:main · Demo · 0f8fad5b',
            toSessionId: agyConv,
            toAccount: 'agy:main',
            status: 'delivered',
            file: h.path(`.local/state/sideby/messages/${agyConv}/2026-11-26T10-00-00Z-a1b2c3d4.md`),
            attachments: [],
            pasteText: 'Read it',
            sentAt: '2026-11-26T10:00:00.000Z',
          }),
          0o600,
        )
        await h.mkdir('.gemini/antigravity-cli')
        await h.write(
          `.local/state/sideby/agy-live/777.json`,
          JSON.stringify({
            version: 1,
            pid: 777,
            procStart: START,
            conversationId: agyConv,
            title: 'Demo',
            agentState: 'idle',
            updatedAt: new Date().toISOString(),
          }),
          0o600,
        )
        const agyDeps: LiveSessionDeps = {
          processes: async () => [proc(777, 'agy acp')],
          envVar: async (pid, name) => {
            if (pid === 777 && name === 'ORCA_STRUCTURED_SESSION') return '1'
            if (pid === 777 && name === 'ORCA_AGENT_SESSION_ID') return orcaId
            return undefined
          },
          openFiles: async () => [],
          orcaAgents: async () => ({
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: { agents: [{ orcaSessionId: orcaId, kind: 'chat', state: 'done' }] },
            }),
          }),
        }
        const byOrca = await listMessages(rt, { to: `orca_session_id:${orcaId}`, deps: agyDeps })
        assert.deepEqual(
          byOrca.map((m) => m.id),
          ['a1b2c3d4'],
        )
        const noOrca = await listMessages(rt, { to: 'orca_session_id:missing', deps: agyDeps })
        assert.deepEqual(noOrca, [])

        const sessions = [
          {
            account: 'agy:main',
            accountLabel: 'agy:main',
            family: 'agy',
            sessionId: agyConv,
            title: 'Demo',
            label: 'agy:main · Demo · 0f8fad5b',
            status: 'idle' as const,
            pid: 777,
            guessed: false,
            startedFrom: 'orca',
            orcaSessionId: orcaId,
            resumeCommand: '',
            reference: '',
          },
        ]
        assert.equal(
          resolveSenderSession(999, [], sessions, { ANTIGRAVITY_CONVERSATION_ID: agyConv }).from?.sessionId,
          agyConv,
        )
        assert.deepEqual(
          resolveSenderSession(999, [], sessions, {
            ANTIGRAVITY_CONVERSATION_ID: agyConv,
            ORCA_AGENT_SESSION_ID: 'other-orca-id',
          }),
          { conflict: true },
        )
      } finally {
        await s.close()
      }
    })
  })

  it('names a session started inside an Orca Chat as the sender, though it inherits the id of the chat (ADR-0130)', () => {
    const claude = (sessionId: string, pid: number, orcaSessionId?: string) => ({
      account: 'claude:main',
      accountLabel: 'claude:main',
      family: 'claude',
      sessionId,
      title: 'Demo',
      label: `claude:main · ${sessionId}`,
      status: 'idle' as const,
      pid,
      guessed: false,
      ...(orcaSessionId ? { orcaSessionId } : {}),
      resumeCommand: '',
      reference: '',
    })
    const proc = (pid: number, ppid: number) => ({ pid, ppid, startMs: 0, command: 'x' })
    const sessions = [claude('chat', 10, 'chat-1'), claude('inner', 20), claude('apart', 30)]
    const procs = [proc(10, 1), proc(20, 10), proc(21, 20), proc(30, 1), proc(31, 30)]
    const env = { ORCA_AGENT_SESSION_ID: 'chat-1' }
    assert.equal(resolveSenderSession(21, procs, sessions, env).from?.sessionId, 'inner')
    assert.deepEqual(resolveSenderSession(31, procs, sessions, env), { conflict: true })
    assert.equal(resolveSenderSession(99, procs, sessions, env).from?.sessionId, 'chat')
    const detached = { ...env, CLAUDE_CODE_SESSION_ID: 'inner' }
    assert.equal(resolveSenderSession(99, procs, sessions, detached).from, undefined)
  })

  it('names a Codex sender by CODEX_THREAD_ID, and none from the shared daemon’s ancestry (ADR-0127, ADR-0128)', () => {
    const codex = (sessionId: string, pid: number) => ({
      account: 'codex:main',
      accountLabel: 'codex:main',
      family: 'codex',
      sessionId,
      title: 'Demo',
      label: `codex:main · ${sessionId.slice(0, 8)}`,
      status: 'idle' as const,
      pid,
      guessed: false,
      resumeCommand: '',
      reference: '',
    })
    const first = '01a2791c-0000-7000-8000-000000000001'
    const second = '01a2791c-0000-7000-8000-000000000002'
    const sessions = [codex(first, 10), codex(second, 20)]
    const daemon = 'codex app-server --listen unix:// --managed-daemon'
    const procs = [
      proc(10, 'codex'),
      proc(11, daemon, 10),
      proc(12, 'zsh -c sideby send', 11),
      proc(20, 'codex'),
    ]
    assert.equal(resolveSenderSession(12, procs, sessions, {}).from, undefined)
    assert.equal(
      resolveSenderSession(12, procs, sessions, { CODEX_THREAD_ID: second }).from?.sessionId,
      second,
    )
    // Outside the daemon the variable proves nothing: a plain shell or a Claude started inside Codex inherits it.
    assert.equal(
      resolveSenderSession(30, [proc(30, 'zsh')], sessions, { CODEX_THREAD_ID: second }).from,
      undefined,
    )
  })
})
