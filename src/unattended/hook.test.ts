// biome-ignore-all lint/suspicious/noTemplateCurlyInString: shell commands, not templates
// `sideby unattended-hook` (spec §3.37): silent while Unattended Mode is off; while on it refuses the Host's ask tool
// with exit 2 and a reason and keeps the question, and answers Claude Code's permission requests with a denial on
// stdout and keeps the request. It does nothing whenever it cannot tell, and imports only leaf modules.
import assert from 'node:assert/strict'
import { appendFile, readdir, readFile, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { inCase } from '../case-test-helpers.ts'
import type { DesktopPresenceProbe } from '../core/desktop-presence.ts'
import { sha256 } from '../core/fs-safe.ts'
import { takeFileLock } from '../core/lock.ts'
import { resolvePaths } from '../core/paths.ts'
import { pendingSummaryPath } from '../core/pending-summary.ts'
import { markAttended, readAttended } from '../core/unattended-attended.ts'
import { listPendingDecisions, pendingDir } from '../core/unattended-pending.ts'
import {
  clearRetryStreak,
  confirmRetryWake,
  countFailure,
  passingFailure,
  readRetryStreak,
} from '../core/unattended-retry.ts'
import { writeUnattendedOverride } from '../core/unattended-state.ts'
import {
  commandProgram,
  endingQuestion,
  permissionText,
  QUESTION_PATTERNS,
  QUESTION_TAIL,
  questionText,
  runUnattendedHook,
} from './hook.ts'

const now = new Date(2026, 9, 26, 12)
const sink = () => {
  const lines: string[] = []
  return { lines, write: (s: string) => lines.push(s) }
}
const ask = (tool = 'AskUserQuestion') =>
  JSON.stringify({
    hook_event_name: 'PreToolUse',
    tool_name: tool,
    tool_input: {
      questions: [{ header: 'Plan', question: 'Which?', options: [{ label: 'A' }, { label: 'B' }] }],
    },
    session_id: 's1',
    cwd: '/tmp/project',
  })
const bash = (command: string) =>
  JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } })
/** A permission request as Claude Code 2.1.312 sends it, from the main session or (with `agent`) a subagent. */
const permission = (command: string, agent?: { id: string; type: string }) =>
  JSON.stringify({
    hook_event_name: 'PermissionRequest',
    session_id: 's1',
    cwd: '/tmp/project',
    permission_mode: 'bypassPermissions',
    tool_name: 'Bash',
    tool_input: { command, description: 'Find top-level statements' },
    ...(agent ? { agent_id: agent.id, agent_type: agent.type } : {}),
  })

/** A Stop as Claude Code and Codex send it at the end of a turn. */
const stopInput = (message: string, active = false) =>
  JSON.stringify({
    hook_event_name: 'Stop',
    session_id: 's1',
    cwd: '/tmp/project',
    stop_hook_active: active,
    last_assistant_message: message,
  })
const ASKED = '改完了登录页，测试都过了。\n\n需要你拍板\n\n1. 旧接口现在删掉吗？\n2. 还是留到下个版本？'
const REPORT =
  'Done: the login page uses the new client and `pnpm check` passes.\n\nDeferred: publishing v0.31 (recorded with sideby unattended defer).'

async function turnOn(h: FakeHome) {
  await h.write('.config/sideby/config.json', '{"unattended":{}}')
  await writeUnattendedOverride(resolvePaths(h.env).stateDir, {
    mode: 'on',
    at: new Date(now.getTime() - 60_000).toISOString(),
    until: new Date(now.getTime() + 3_600_000).toISOString(),
  })
}

const run = (
  h: FakeHome,
  argv: string[],
  input: string,
  env: Record<string, string> = {},
  deps: { probeDesktop?: DesktopPresenceProbe; now?: () => Date; sleep?: (ms: number) => Promise<void> } = {},
) => {
  const out = sink()
  const err = sink()
  return runUnattendedHook(
    argv,
    { ...h.env, ...env },
    input,
    { out, err },
    { now: deps.now ?? (() => now), ...deps },
  ).then((code) => ({
    code,
    err: err.lines.join(''),
    ...(out.lines.length ? { out: out.lines.join('') } : {}),
  }))
}
const quiet = sink()
/** Claude Code's record of the Host process (the hook's parent), which Answer Wait watches. */
const sessionRecord = (h: FakeHome) =>
  h.write(
    `.claude/sessions/${process.ppid}.json`,
    JSON.stringify({ pid: process.ppid, sessionId: 's1', status: 'busy', updatedAt: 1, statusUpdatedAt: 1 }),
  )

describe('unattended hook', () => {
  it('allows everything, silently, while off, whenever it cannot tell, or when it fails before deciding', async () => {
    await inCase('allows everything, silently, while Unattended Mode is off', async () => {
      await withFakeHome(async (h) => {
        await h.write('.config/sideby/config.json', '{"unattended":{}}')
        assert.deepEqual(await run(h, ['claude', 'PreToolUse'], ask()), { code: 0, err: '' })
        // Claude Code then shows its permission prompt as usual.
        assert.deepEqual(await run(h, ['claude', 'PermissionRequest'], permission('rm -f $D/*')), {
          code: 0,
          err: '',
        })
        assert.deepEqual(await listPendingDecisions(resolvePaths(h.env).stateDir), [])
      })
    })
    await inCase('allows whenever it cannot tell: bad input, other events, a broken config', async () => {
      await withFakeHome(async (h) => {
        await turnOn(h)
        assert.deepEqual(await run(h, ['claude', 'PreToolUse'], 'not json'), { code: 0, err: '' })
        assert.deepEqual(await run(h, ['claude', 'Stop'], ask()), { code: 0, err: '' })
        assert.deepEqual(await run(h, [], ask()), { code: 0, err: '' })
        await h.write('.config/sideby/config.json', '{broken')
        await h.write('.local/state/sideby/unattended/override.json', '[]')
        assert.deepEqual(await run(h, ['claude', 'PreToolUse'], ask()), { code: 0, err: '' })
      })
    })
    await inCase('allows, silently, when it fails before deciding', async () => {
      await withFakeHome(async (h) => {
        await turnOn(h)
        const err = sink()
        const input = {
          async *[Symbol.asyncIterator]() {
            yield '{"tool_name":'
            throw new Error('stdin closed')
          },
        }
        const out = sink()
        assert.equal(
          await runUnattendedHook(['claude', 'PreToolUse'], h.env, input, { out, err }, { now: () => now }),
          0,
        )
        assert.deepEqual(err.lines, [])
        assert.equal(
          await runUnattendedHook(
            ['claude', 'PermissionRequest'],
            h.env,
            input,
            { out, err },
            { now: () => now },
          ),
          0,
        )
        assert.deepEqual([out.lines, err.lines], [[], []])
        assert.deepEqual(await run(h, ['claude', 'PermissionRequest'], 'not json'), { code: 0, err: '' })
      })
    })
  })

  it("refuses Claude's and Codex's ask tool with the reason, keeps it as a Pending Decision, and leaves the rest of Codex alone", async () => {
    await inCase(
      "refuses Claude's question with the reason, and keeps it as a Pending Decision",
      async () => {
        await withFakeHome(async (h) => {
          await turnOn(h)
          const r = await run(h, ['claude', 'PreToolUse'], ask(), { SIDEBY_ACCOUNT: 'claude:work' })
          assert.equal(r.code, 2)
          assert.match(r.err, /recommended option/)
          assert.match(r.err, /sideby unattended defer/)
          // A standing permission in the user's own rules or project docs still holds.
          assert.match(
            r.err,
            /Where the user's own rules or project docs already give standing permission for that kind of action, follow that permission instead/,
          )
          const [d, ...more] = await listPendingDecisions(resolvePaths(h.env).stateDir)
          assert.equal(more.length, 0)
          assert.equal(d?.kind, 'question')
          assert.equal(d?.family, 'claude')
          assert.equal(d?.account, 'claude:work')
          assert.equal(d?.sessionId, 's1')
          assert.equal(d?.cwd, '/tmp/project')
          assert.equal(d?.text, 'Plan: Which?\n- A\n- B')
          // Asked again: refused again, kept once.
          assert.equal((await run(h, ['claude', 'PreToolUse'], ask())).code, 2)
          assert.equal((await listPendingDecisions(resolvePaths(h.env).stateDir)).length, 1)
        })
      },
    )
    await inCase(
      "refuses Codex's request_user_input, and leaves everything else of Codex alone",
      async () => {
        await withFakeHome(async (h) => {
          await turnOn(h)
          const r = await run(h, ['codex', 'PreToolUse'], ask('request_user_input'), { LANG: 'zh_CN.UTF-8' })
          assert.equal(r.code, 2)
          assert.match(r.err, /sideby's Unattended Mode is on/)
          assert.match(r.err, /Write the report and any `defer` text in the user's language/)
          assert.doesNotMatch(r.err, /\p{Script=Han}/u, 'ADR-0134')
          assert.equal((await listPendingDecisions(resolvePaths(h.env).stateDir))[0]?.family, 'codex')
          assert.deepEqual(await run(h, ['codex', 'PreToolUse'], bash('rm -f $D/*')), { code: 0, err: '' })
          assert.equal((await run(h, ['codex', 'PreToolUse'], ask())).code, 0)
          // Codex has no permission hook of sideby's; a call for one does nothing.
          assert.deepEqual(await run(h, ['codex', 'PermissionRequest'], permission('rm -f x')), {
            code: 0,
            err: '',
          })
        })
      },
    )
  })

  it('names the kept Pending Decision in the reason, and asks to defer only what it did not cover (ADR-0126)', async () => {
    await withFakeHome(async (h) => {
      await turnOn(h)
      const dir = resolvePaths(h.env).stateDir
      const q = await run(h, ['claude', 'PreToolUse'], ask())
      const [kept] = await listPendingDecisions(dir)
      assert.ok(q.err.includes(`(${kept!.id})`), q.err)
      assert.match(q.err, /only for a hard-to-undo action this question did not already cover/)
      const stop = await run(h, ['claude', 'Stop'], stopInput(ASKED), { LANG: 'zh_CN.UTF-8' })
      const stopKept = (await listPendingDecisions(dir)).find((d) => d.text.includes('旧接口'))
      assert.ok(stop.out?.includes(`(${stopKept!.id})`), stop.out)
      assert.match(stop.out ?? '', /only for a hard-to-undo action your question did not already cover/)
      const p = await run(h, ['claude', 'PermissionRequest'], permission('rm -rf build'))
      const permKept = (await listPendingDecisions(dir)).find((d) => d.kind === 'permission')
      assert.ok(p.out?.includes(`(${permKept!.id})`), p.out)
      assert.match(p.out ?? '', /Write the report and any `defer` text in the user's language/)
    })
  })

  it('keeps nothing in an eval run (SIDEBY_EVAL=1), and still refuses (ADR-0126)', async () => {
    await withFakeHome(async (h) => {
      await turnOn(h)
      const dir = resolvePaths(h.env).stateDir
      const evalRun = { SIDEBY_EVAL: '1' }
      const q = await run(h, ['claude', 'PreToolUse'], ask(), evalRun)
      assert.equal(q.code, 2)
      assert.match(q.err, /already kept this question for the user\./)
      assert.match((await run(h, ['claude', 'Stop'], stopInput(ASKED), evalRun)).out ?? '', /"block"/)
      assert.match(
        (await run(h, ['claude', 'PermissionRequest'], permission('rm -rf build'), evalRun)).out ?? '',
        /"deny"/,
      )
      await assert.rejects(readdir(pendingDir(dir)), { code: 'ENOENT' })
      await assert.rejects(readFile(pendingSummaryPath(dir)), { code: 'ENOENT' })
    })
  })

  it("answers Claude Code's permission request with a denial on stdout, and keeps the request and which subagent it came from", async () => {
    await inCase(
      "answers Claude Code's permission request with a denial on stdout, and keeps the request",
      async () => {
        await withFakeHome(async (h) => {
          await turnOn(h)
          const command = 'grep -n "^  [a-zA-Z$(]" a.ts'
          const r = await run(h, ['claude', 'PermissionRequest'], permission(command), {
            SIDEBY_ACCOUNT: 'claude:work',
          })
          // Exit 2 is not honored for this event: the decision is JSON on stdout, with exit 0 and nothing on stderr.
          assert.equal(r.code, 0)
          assert.equal(r.err, '')
          const answer = JSON.parse(r.out!)
          assert.equal(answer.hookSpecificOutput.hookEventName, 'PermissionRequest')
          assert.equal(answer.hookSpecificOutput.decision.behavior, 'deny')
          const message: string = answer.hookSpecificOutput.decision.message
          assert.match(message, /wanted a person to confirm this action, and nobody is here/)
          assert.match(message, /"\$\{VAR:\?\}"/)
          assert.match(message, /sideby unattended defer "<what and why>"/)
          assert.match(message, /kept this request/)
          const [d, ...more] = await listPendingDecisions(resolvePaths(h.env).stateDir)
          assert.equal(more.length, 0)
          assert.equal(d?.kind, 'permission')
          assert.equal(d?.family, 'claude')
          assert.equal(d?.account, 'claude:work')
          assert.equal(d?.sessionId, 's1')
          assert.equal(d?.cwd, '/tmp/project')
          assert.equal(d?.text, 'Bash: grep\n(Find top-level statements)')
          assert.equal(d?.agentId, undefined)
          // The same request again: denied again, kept once.
          assert.equal(
            JSON.parse((await run(h, ['claude', 'PermissionRequest'], permission(command))).out!)
              .hookSpecificOutput.decision.behavior,
            'deny',
          )
          assert.equal((await listPendingDecisions(resolvePaths(h.env).stateDir)).length, 1)
        })
      },
    )
    await inCase('keeps which subagent a permission request came from', async () => {
      await withFakeHome(async (h) => {
        await turnOn(h)
        const r = await run(
          h,
          ['claude', 'PermissionRequest'],
          permission('rm -rf build', { id: 'a1b2c3', type: 'general-purpose' }),
        )
        assert.equal(JSON.parse(r.out!).hookSpecificOutput.decision.behavior, 'deny')
        const [d] = await listPendingDecisions(resolvePaths(h.env).stateDir)
        assert.equal(d?.agentId, 'a1b2c3')
        assert.equal(d?.agentType, 'general-purpose')
        // Anything but a plain id is left out.
        await run(h, ['claude', 'PermissionRequest'], permission('ls', { id: 'a b', type: 'x'.repeat(65) }))
        const odd = (await listPendingDecisions(resolvePaths(h.env).stateDir)).find((x) =>
          x.text.startsWith('Bash: ls'),
        )
        assert.equal(odd?.agentId, undefined)
        assert.equal(odd?.agentType, undefined)
        await run(
          h,
          ['claude', 'PermissionRequest'],
          permission('pwd', { id: 'id\nnext', type: 'Explore:v2' }),
        )
        const other = (await listPendingDecisions(resolvePaths(h.env).stateDir)).find((x) =>
          x.text.startsWith('Bash: pwd'),
        )
        assert.equal(other?.agentId, undefined)
        assert.equal(other?.agentType, 'Explore:v2')
      })
    })
  })

  it('keeps a short summary of a permission request, never the whole input', () => {
    // Bash: the program and the model's description only, never an argument.
    assert.equal(permissionText('Bash', { command: 'rm -rf build' }), 'Bash: rm')
    assert.equal(
      permissionText('Bash', { command: 'rm -rf build', description: 'Clear the build' }),
      'Bash: rm\n(Clear the build)',
    )
    assert.equal(permissionText('Bash', { command: '"$(which rm)" -rf x', description: 'd' }), 'Bash\n(d)')
    assert.equal(
      permissionText('Write', { file_path: '/etc/hosts', content: 'secret body' }),
      'Write: /etc/hosts',
    )
    assert.equal(
      permissionText('Edit', { file_path: 'a.ts', old_string: 'x', new_string: 'y' }),
      'Edit: a.ts',
    )
    assert.equal(
      permissionText('NotebookEdit', { notebook_path: 'n.ipynb', new_source: 'x' }),
      'NotebookEdit: n.ipynb',
    )
    // WebFetch: the host only, so a token in the address or the prompt is not kept.
    assert.equal(
      permissionText('WebFetch', { url: 'https://api.example.com/v1/x?token=abc', prompt: 'p' }),
      'WebFetch: api.example.com',
    )
    assert.equal(permissionText('WebFetch', { url: 'not a url' }), 'WebFetch')
    // Any other tool, MCP ones included: its name only.
    const mcp = { url: 'https://api.example.com', headers: { Authorization: 'Bearer sk-live-123' } }
    assert.equal(permissionText('mcp__http__request', mcp), 'mcp__http__request')
    assert.equal(permissionText('Glob', { pattern: '**/*.env' }), 'Glob')
    assert.equal(permissionText('ExitPlanMode', {}), 'ExitPlanMode')
    assert.equal(permissionText('Bash', {}), 'Bash')
  })

  it('tells the program a command runs, by its name only, or nothing', () => {
    assert.equal(commandProgram('curl -s https://example.com'), 'curl')
    assert.equal(commandProgram('/usr/bin/rm -rf x'), 'rm')
    assert.equal(commandProgram('./scripts/build.sh --fast'), 'build.sh')
    assert.equal(commandProgram('GH_TOKEN=abc LANG=C gh pr list'), 'gh')
    assert.equal(commandProgram('sudo -u root rm -rf /var/x'), 'rm')
    assert.equal(commandProgram('env -i PATH=/bin nice -n 10 make'), 'make')
    assert.equal(commandProgram('command -p ls'), 'ls')
    for (const unclear of [
      '"$BIN" x',
      '$(which rm) x',
      '(cd a && rm x)',
      'KEY="a b" run',
      '{ rm x; }',
      '',
      'sudo',
    ])
      assert.equal(commandProgram(unclear), undefined, unclear)
  })

  it('keeps no value of a token, password or header of a refused request anywhere in the Pending Decision', async () => {
    await withFakeHome(async (h) => {
      await turnOn(h)
      const SECRET = 'S3cr3tV4lue'
      const commands = [
        `curl -H 'X-Api-Key: ${SECRET}' https://api.example.com`,
        `curl -d '{"password":"${SECRET}"}' https://api.example.com/login`,
        `mysql -p'${SECRET}' app`,
        `psql --password 'abc'"${SECRET}" -h db`,
        `git clone me:${SECRET}@example.com:o/r.git`,
        `curl -H "Authorization: Bearer ${SECRET}" https://api.example.com`,
        `OPENAI_API_KEY=sk-live-${SECRET} node a.js`,
      ]
      for (const [n, command] of commands.entries())
        await run(
          h,
          ['claude', 'PermissionRequest'],
          JSON.stringify({
            hook_event_name: 'PermissionRequest',
            session_id: `s${n}`,
            tool_name: 'Bash',
            tool_input: { command },
          }),
        )
      const mcp = JSON.stringify({
        hook_event_name: 'PermissionRequest',
        session_id: 'm',
        tool_name: 'mcp__http__request',
        tool_input: { url: 'https://api.example.com', headers: { Authorization: `Bearer ${SECRET}` } },
      })
      assert.equal(
        JSON.parse((await run(h, ['claude', 'PermissionRequest'], mcp)).out!).hookSpecificOutput.decision
          .behavior,
        'deny',
      )
      const stateDir = resolvePaths(h.env).stateDir
      const kept = await listPendingDecisions(stateDir)
      assert.deepEqual(kept.map((d) => d.text).sort(), [
        'Bash: curl',
        'Bash: curl',
        'Bash: curl',
        'Bash: git',
        'Bash: mysql',
        'Bash: node',
        'Bash: psql',
        'mcp__http__request',
      ])
      assert.doesNotMatch(JSON.stringify(kept), new RegExp(SECRET))
      for (const f of await readdir(join(stateDir, 'unattended/pending')))
        assert.doesNotMatch(
          await readFile(join(stateDir, 'unattended/pending', f), 'utf8'),
          new RegExp(SECRET),
        )
    })
  })

  it('follows the Schedule on every call, and says there is no end when it covers every hour', async () => {
    await inCase('follows the Schedule on every call', async () => {
      await withFakeHome(async (h) => {
        const slot = { days: ['mon'], start: '11:00', end: '13:00' }
        await h.write('.config/sideby/config.json', JSON.stringify({ unattended: { schedule: [slot] } }))
        assert.equal((await run(h, ['claude', 'PreToolUse'], ask())).code, 2)
        await h.write('.config/sideby/config.json', JSON.stringify({ unattended: { schedule: [] } }))
        assert.equal((await run(h, ['claude', 'PreToolUse'], ask())).code, 0)
      })
    })
    await inCase('says there is no end when the Schedule covers every hour', async () => {
      await withFakeHome(async (h) => {
        const always = {
          days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
          start: '00:00',
          end: '00:00',
        }
        await h.write('.config/sideby/config.json', JSON.stringify({ unattended: { schedule: [always] } }))
        const r = await run(h, ['claude', 'PreToolUse'], ask())
        assert.equal(r.code, 2)
        assert.match(r.err, /on with no end set/)
      })
    })
  })

  it('refuses once it has decided to, even when keeping the question (a file or a linked folder in the way) or writing the reason fails', async () => {
    await inCase(
      'refuses once it has decided to, even when keeping the question or writing the reason fails',
      async () => {
        await withFakeHome(async (h) => {
          await turnOn(h)
          // A file where the pending folder should be: keeping fails, refusing does not.
          await h.write('.local/state/sideby/unattended/pending', 'x')
          const r = await run(h, ['claude', 'PreToolUse'], ask())
          assert.equal(r.code, 2)
          assert.match(r.err, /could not keep this question/)
          // The Host closed stderr: the call is still refused.
          const broken = {
            write() {
              throw new Error('EPIPE')
            },
          }
          const env = { ...h.env }
          assert.equal(
            await runUnattendedHook(
              ['claude', 'PreToolUse'],
              env,
              ask(),
              { out: quiet, err: broken },
              { now: () => now },
            ),
            2,
          )
          // A permission request is still answered when keeping it fails, without saying it was kept.
          const p = await run(h, ['claude', 'PermissionRequest'], permission('rm -rf build'))
          const message = JSON.parse(p.out!).hookSpecificOutput.decision.message
          assert.equal(p.code, 0)
          assert.doesNotMatch(message, /kept this request/)
          // Claude Code closed stdout: nothing reached it, so it shows its prompt; the hook does not fail.
          assert.equal(
            await runUnattendedHook(
              ['claude', 'PermissionRequest'],
              env,
              permission('rm -rf build'),
              { out: broken, err: quiet },
              {
                now: () => now,
              },
            ),
            0,
          )
        })
      },
    )
    await inCase('keeps nothing through a linked folder, and still refuses', async () => {
      await withFakeHome(async (h) => {
        await turnOn(h)
        const outside = await h.mkdir('elsewhere')
        await symlink(outside, h.path('.local/state/sideby/unattended/pending'))
        const r = await run(h, ['claude', 'PreToolUse'], ask())
        assert.equal(r.code, 2)
        assert.match(r.err, /could not keep this question/)
        assert.deepEqual(await readdir(outside), [])
      })
    })
    await inCase('still keeps the turn going when keeping the question fails, and says so', async () => {
      await withFakeHome(async (h) => {
        await turnOn(h)
        await h.write('.local/state/sideby/unattended/pending', 'x')
        const r = await run(h, ['claude', 'Stop'], stopInput(ASKED))
        const answer = JSON.parse(r.out!)
        assert.equal(answer.decision, 'block')
        assert.match(answer.reason, /could not keep your question/)
      })
    })
  })

  it('reads the question from either Host, and keeps any other input as it is', () => {
    assert.equal(
      questionText({ questions: [{ question: 'Q1', options: ['x', { label: 'y' }] }, { prompt: 'Q2' }] }),
      'Q1\n- x\n- y\n\nQ2',
    )
    assert.equal(questionText({ foo: 1 }), '{"foo":1}')
  })
})

describe('unattended hook at the end of a turn', () => {
  it('keeps a turn that ended on a question going once, with the reason, for Claude and Codex, in English under any locale', async () => {
    await inCase(
      'keeps a turn that ended on a question going once, with the reason, and keeps the question',
      async () => {
        await withFakeHome(async (h) => {
          await turnOn(h)
          const r = await run(h, ['claude', 'Stop'], stopInput(ASKED), { SIDEBY_ACCOUNT: 'claude:work' })
          assert.equal(r.code, 0)
          assert.equal(r.err, '')
          const answer = JSON.parse(r.out!)
          assert.equal(answer.decision, 'block')
          assert.match(answer.reason, /Nobody is here to answer/)
          assert.match(answer.reason, /recommended option/)
          assert.match(answer.reason, /sideby unattended defer "<one sentence>"/)
          assert.match(
            answer.reason,
            /Where the user's own rules or project docs already give standing permission for that kind of action, follow that permission instead/,
          )
          assert.match(answer.reason, /final report/)
          assert.match(answer.reason, /kept your question/)
          const [d, ...more] = await listPendingDecisions(resolvePaths(h.env).stateDir)
          assert.equal(more.length, 0)
          assert.equal(d?.kind, 'question')
          assert.equal(d?.family, 'claude')
          assert.equal(d?.account, 'claude:work')
          assert.equal(d?.sessionId, 's1')
          assert.equal(d?.cwd, '/tmp/project')
          assert.equal(d?.text, '需要你拍板\n\n1. 旧接口现在删掉吗？\n2. 还是留到下个版本？')
          // Inline code is kept as written in the Pending Decision.
          await run(
            h,
            ['claude', 'Stop'],
            stopInput('改好了。\n\n要不要改 `~/coding/sideby` 的 `network-hook`？'),
          )
          const texts = (await listPendingDecisions(resolvePaths(h.env).stateDir)).map((x) => x.text)
          assert.ok(texts.includes('要不要改 `~/coding/sideby` 的 `network-hook`？'), texts.join(' | '))
          // The same question again: kept once.
          assert.equal(
            JSON.parse((await run(h, ['claude', 'Stop'], stopInput(ASKED))).out!).decision,
            'block',
          )
          assert.equal((await listPendingDecisions(resolvePaths(h.env).stateDir)).length, 2)
        })
      },
    )
    await inCase('stays English under a Chinese locale, and does the same for Codex', async () => {
      await withFakeHome(async (h) => {
        await turnOn(h)
        const r = await run(h, ['codex', 'Stop'], stopInput('Want me to open the PR now?'), {
          LANG: 'zh_CN.UTF-8',
        })
        assert.equal(r.code, 0)
        const answer = JSON.parse(r.out!)
        assert.equal(answer.decision, 'block')
        assert.match(answer.reason, /Nobody is here to answer/)
        assert.match(answer.reason, /Write the report and any `defer` text in the user's language\.$/)
        assert.doesNotMatch(answer.reason, /\p{Script=Han}/u, 'ADR-0134')
        assert.equal((await listPendingDecisions(resolvePaths(h.env).stateDir))[0]?.family, 'codex')
      })
    })
  })

  it('lets the turn end: already kept going once, Unattended Mode off, a finished report, bad input', async () => {
    await withFakeHome(async (h) => {
      await h.write('.config/sideby/config.json', '{"unattended":{}}')
      assert.deepEqual(await run(h, ['claude', 'Stop'], stopInput(ASKED)), { code: 0, err: '' })
      await turnOn(h)
      assert.deepEqual(await run(h, ['claude', 'Stop'], stopInput(ASKED, true)), { code: 0, err: '' })
      assert.deepEqual(await run(h, ['claude', 'Stop'], stopInput(REPORT)), { code: 0, err: '' })
      assert.deepEqual(await run(h, ['claude', 'Stop'], stopInput('')), { code: 0, err: '' })
      assert.deepEqual(await run(h, ['claude', 'Stop'], 'not json'), { code: 0, err: '' })
      assert.deepEqual(await run(h, ['claude', 'Stop'], '[1]'), { code: 0, err: '' })
      // No `stop_hook_active` at all: it cannot tell whether it already kept this turn going.
      assert.deepEqual(
        await run(h, ['claude', 'Stop'], JSON.stringify({ last_assistant_message: 'Should I go on?' })),
        { code: 0, err: '' },
      )
      assert.deepEqual(await listPendingDecisions(resolvePaths(h.env).stateDir), [])
    })
  })
})

describe('telling a question at the end of a message', () => {
  it('endingQuestion: finds the asks of both languages, and lets a finished report end', async () => {
    await inCase('finds the asks of both languages', async () => {
      const asks = [
        ASKED,
        '## 需要你拍板\n\n用 A 还是 B',
        '**需要你拍板**：\n- 删掉旧表\n- 保留',
        '**需要你拍板**：今天的导出卡片正式发版时，是接受这一次缓存期内显示兜底文字，还是让 claude:work 给 `director-export` 单独挂一个新地址？我建议接受：影响有时限、不丢数据，而换地址在 ChatGPT 上有已知风险。\n\n另外，sideby 待决清单里的「轻卡片改造」那条已经过时，可以忽略。',
        'Needs your decision: ship today or wait for the review.\n\nThe rest is done.',
        'All done except the migration.\n\nShould I run it against staging?',
        'Tests pass. Want me to open a PR',
        'I found two ways.\n\nWhich do you prefer:\n1. Keep the cache\n2. Drop it',
        'Let me know which option you want.',
        'Let me know if you would like me to push it.',
        'Would you like me to delete the old files as well',
        'The build is fixed (see `a?b`). Is this what you wanted? ',
        '改好了。\n\n要不要顺便把旧配置也删了',
        '两个方案都能用，你来决定。',
        '你回来后选一个：\n\n1. 先发布\n2. 先补测试',
        '部署前请确认环境变量。',
        '这样改可以吗（不改也行）',
        '还差最后一步，要现在推送吗？）',
        'Two ways to go.\nWhich one?\n- Keep the cache\n- Drop it',
      ]
      for (const m of asks) assert.ok(endingQuestion(m), m)
    })
    await inCase('lets a finished report end, in both languages', async () => {
      const reports = [
        REPORT,
        'Done. All 42 tests pass.\n\nLet me know if you have any questions.',
        'Why did it fail? The cache key left out the locale.\n\nFixed it and added a test; `pnpm check` passes.',
        'Fixed the regex `^a?$` and the parser:\n\n```ts\nconst ok = x?.y ?? z\n```',
        '已完成：登录页改用新客户端，pnpm check 通过。\n\n已跳过：发布 v0.31（已用 sideby unattended defer 记下）。',
        '为什么会失败？缓存键里少了语言。\n\n已修复并补了测试。',
        '我按推荐选了方案 A，理由写在上面。如有问题随时告诉我。',
        'Why did it fail?\nFixed the cache key; all tests pass.',
        '已完成，无需你来决定。',
        'Nothing left to do: no need to confirm anything.',
        '全部改完，不用你确认。',
        'Done.\n\n> Should I also delete the old branch?\n\nLeft the branch as it is.',
        'Done; the check is below.\n\n~~~sh\nwhich node || echo "Want me to install it?"\n~~~',
        '',
        '   ',
      ]
      for (const m of reports) assert.equal(endingQuestion(m), undefined, m)
    })
  })

  it('endingQuestion: keeps the question as written, from the end of a long message or from the decision marker outside code and quotes', async () => {
    await inCase('keeps the question as written, inline code included', async () => {
      assert.equal(
        endingQuestion('改好了。\n\n要不要改 `~/coding/sideby` 的 `network-hook`？'),
        '要不要改 `~/coding/sideby` 的 `network-hook`？',
      )
      assert.equal(
        endingQuestion('Done.\n\nShould I run `pnpm release patch`?\r\n- yes\r\n- no'),
        // The last paragraph is a list, so the one before it is kept too.
        'Done.\n\nShould I run `pnpm release patch`?\n- yes\n- no',
      )
      assert.equal(
        endingQuestion(
          '**需要你拍板**：用 `~~~` 还是 `\u0060\u0060\u0060`？\n\n```sh\necho hi\n```\n\n旁注。',
        ),
        '**需要你拍板**：用 `~~~` 还是 `\u0060\u0060\u0060`？\n\n```sh\necho hi\n```\n\n旁注。',
      )
    })
    await inCase('reads only the end of a long message', async () => {
      const early = `Should I keep the old API?\n\n${'Done with the rest. '.repeat(40)}`
      assert.equal(endingQuestion(early), undefined)
      assert.ok(endingQuestion(`${'x'.repeat(5000)}\n\nWant me to go on?`))
    })
    await inCase('finds the decision marker anywhere, with a long report after it', async () => {
      const rest = `另外，${'旧分支已清理，测试全部通过，构建产物和上次一致。'.repeat(40)}`
      const zh = `改完了两张卡片，第三张还差一处。\n\n**需要你拍板**\n1. 第三张卡片要不要再开一轮？我推荐开。\n\n${rest}`
      assert.ok(zh.length - zh.indexOf('**需要你拍板**') > QUESTION_TAIL)
      assert.equal(endingQuestion(zh), zh.slice(zh.indexOf('**需要你拍板**')))
      const en = `Two of three cards are merged.\n\n## Needs your decision: ship the third card today or after review?\n\n${'The old branch is cleaned up and every test passes. '.repeat(20)}`
      assert.equal(endingQuestion(en), en.slice(en.indexOf('## Needs your decision')).trim())
    })
    await inCase('does not take the decision marker from a code block or a quote', async () => {
      const rest = 'Done with the rest; every test passes. '.repeat(20)
      const fenced = `Here is the template I used:\n\n\`\`\`md\n**需要你拍板**\n1. A or B\n\`\`\`\n\n${rest}`
      const quoted = `The rule says:\n\n> **Needs your decision**: ship or wait\n\n${rest}`
      for (const m of [fenced, quoted]) {
        assert.ok(m.trim().length > QUESTION_TAIL)
        assert.equal(endingQuestion(m), undefined, m)
      }
    })
  })

  it('keeps every pattern working on an example of its own', () => {
    const examples = [
      'want me to',
      'should I',
      'would you like',
      'do you want',
      'let me know whether',
      'which do you prefer',
      'your call',
      'please confirm',
      "when you're back",
      'waiting for your',
      '要不要',
      '你来决定',
      '等你回来',
      '请确认',
      '你看呢',
    ]
    assert.equal(examples.length, QUESTION_PATTERNS.length)
    for (const [i, p] of QUESTION_PATTERNS.entries()) assert.match(examples[i]!, p)
  })
})

describe('unattended hook on an MCP form', () => {
  const form = JSON.stringify({
    hook_event_name: 'Elicitation',
    session_id: 's1',
    cwd: '/tmp/project',
    mcp_server_name: 'issue-tracker',
    message: 'Which project key?',
    mode: 'form',
    requested_schema: { type: 'object', properties: { key: { type: 'string', default: 'SECRET-1' } } },
  })

  it('on an MCP form: declines it while on and keeps what the server asked, else leaves it to the dialog', async () => {
    await inCase('declines it while on and keeps what the server asked, never the form itself', async () => {
      await withFakeHome(async (h) => {
        await turnOn(h)
        const r = await run(h, ['claude', 'Elicitation'], form)
        assert.equal(r.code, 0)
        assert.equal(r.err, '')
        assert.deepEqual(JSON.parse(r.out!), {
          hookSpecificOutput: { hookEventName: 'Elicitation', action: 'decline' },
        })
        const [d] = await listPendingDecisions(resolvePaths(h.env).stateDir)
        assert.equal(d?.kind, 'question')
        assert.equal(d?.text, 'MCP issue-tracker: Which project key?')
        assert.doesNotMatch(JSON.stringify(d), /SECRET-1/)
      })
    })
    await inCase('leaves it to the dialog while off, on bad input, and in Codex', async () => {
      await withFakeHome(async (h) => {
        await h.write('.config/sideby/config.json', '{"unattended":{}}')
        assert.deepEqual(await run(h, ['claude', 'Elicitation'], form), { code: 0, err: '' })
        await turnOn(h)
        assert.deepEqual(await run(h, ['claude', 'Elicitation'], 'not json'), { code: 0, err: '' })
        assert.deepEqual(await run(h, ['codex', 'Elicitation'], form), { code: 0, err: '' })
      })
    })
  })
})

/** A failed turn as Claude Code 2.1.316 sends it to a `StopFailure` hook. */
const failed = (error: string, message: string, session = 's1') =>
  JSON.stringify({
    session_id: session,
    cwd: '/tmp/project',
    hook_event_name: 'StopFailure',
    error,
    last_assistant_message: message,
  })
const OVERLOADED = 'API Error: 500 Internal server error. This is a server-side issue, usually temporary'

const ticker = (start = now.getTime()) => {
  let t = start
  return () => {
    t += 1000
    return new Date(t)
  }
}

/** Runs the StopFailure hook with a fake wait that records how long it would sleep and can act meanwhile. */
const retry = async (
  h: FakeHome,
  input: string,
  o: { env?: Record<string, string>; during?: () => Promise<void>; gone?: boolean; at?: Date } = {},
) => {
  const slept: number[] = []
  const err = sink()
  const at = o.at ?? now
  const code = await runUnattendedHook(
    ['claude', 'StopFailure'],
    { ...h.env, ...o.env },
    input,
    { out: sink(), err },
    {
      now: () => at,
      sleep: async (ms) => {
        slept.push(ms)
        await o.during?.()
      },
      parentGone: () => o.gone === true,
    },
  )
  return { code, err: err.lines.join(''), slept }
}

describe('unattended hook after a turn failed for a passing reason (Turn Retry)', () => {
  it('counts failures per session, waits longer each time and wakes the session with exit 2, then leaves it for the user after three, in English under any locale', async () => {
    await inCase(
      'waits longer each time and wakes the session with exit 2, then leaves it for the user after three',
      async () => {
        await withFakeHome(async (h) => {
          await turnOn(h)
          const stateDir = resolvePaths(h.env).stateDir
          const next = ticker()
          const first = await retry(h, failed('server_error', OVERLOADED), {
            env: { SIDEBY_ACCOUNT: 'claude:work' },
            at: next(),
          })
          assert.equal(first.code, 2)
          assert.deepEqual(first.slept, [60_000])
          assert.match(first.err, /failed for a passing reason \(server_error: API Error: 500/)
          assert.match(first.err, /retry 1 of 3/)
          assert.match(first.err, /continue the task where it stopped/)
          assert.deepEqual(
            (
              await retry(h, failed('overloaded', 'API Error: Repeated 529 Overloaded errors'), {
                at: next(),
              })
            ).slept,
            [120_000],
          )
          const third = await retry(
            h,
            failed('rate_limit', 'API Error: Request rejected (429) · try again'),
            {
              at: next(),
            },
          )
          assert.equal(third.code, 2)
          assert.deepEqual(third.slept, [240_000])
          assert.match(third.err, /retry 3 of 3/)
          assert.deepEqual(await listPendingDecisions(stateDir), [])
          // The fourth failure in a row is not retried: it is kept for the morning, and the streak starts over.
          const fourth = await retry(h, failed('server_error', OVERLOADED), {
            env: { SIDEBY_ACCOUNT: 'claude:work' },
            at: next(),
          })
          assert.deepEqual(fourth, { code: 0, err: '', slept: [] })
          const [d, ...more] = await listPendingDecisions(stateDir)
          assert.equal(more.length, 0)
          assert.equal(d?.kind, 'deferred')
          assert.equal(d?.account, 'claude:work')
          assert.equal(d?.sessionId, 's1')
          assert.match(
            d!.text,
            /^The session stopped: its turn kept failing for a passing reason \(server_error: API Error: 500/,
          )
          assert.match(d!.text, /3 times \(after 1, 2, 4 minutes\)/)
          assert.equal(await readRetryStreak(stateDir, 's1'), undefined)
          assert.equal((await retry(h, failed('server_error', OVERLOADED), { at: next() })).code, 2)
        })
      },
    )
    await inCase(
      'starts the count again after a turn that finished, and counts each session on its own',
      async () => {
        await withFakeHome(async (h) => {
          await turnOn(h)
          const next = ticker()
          await retry(h, failed('server_error', OVERLOADED), { at: next() })
          await retry(h, failed('server_error', OVERLOADED), { at: next() })
          assert.deepEqual(
            (await retry(h, failed('server_error', OVERLOADED, 's2'), { at: next() })).slept,
            [60_000],
          )
          // The woken turn finished: its Stop ends the streak.
          await run(h, ['claude', 'Stop'], stopInput(REPORT), {}, { now: next })
          assert.deepEqual(
            (await retry(h, failed('server_error', OVERLOADED), { at: next() })).slept,
            [60_000],
          )
          assert.equal((await readRetryStreak(resolvePaths(h.env).stateDir, 's2'))?.count, 1)
        })
      },
    )
    await inCase('stays English under a Chinese locale', async () => {
      await withFakeHome(async (h) => {
        await turnOn(h)
        const r = await retry(h, failed('server_error', OVERLOADED), { env: { LANG: 'zh_CN.UTF-8' } })
        assert.equal(r.code, 2)
        assert.match(r.err, /failed for a passing reason/)
        assert.match(r.err, /retry 1 of 3\).*Answer the user in the language they write in\./)
      })
    })
  })

  it('wakes nothing when the wait was overtaken: the turn went on or ended (even delayed or in the same ms), a newer failure, the mode went off, or the Host is gone', async () => {
    await inCase(
      'wakes nothing when the wait was overtaken: the turn went on, the mode went off, or the Host is gone',
      async () => {
        await withFakeHome(async (h) => {
          await turnOn(h)
          const next = ticker()
          // Someone continued the session meanwhile and the turn finished.
          const finished = await retry(h, failed('server_error', OVERLOADED), {
            at: next(),
            during: async () => {
              await run(h, ['claude', 'Stop'], stopInput(REPORT), {}, { now: next })
            },
          })
          assert.deepEqual(finished, { code: 0, err: '', slept: [60_000] })
          // A later failure of the same session took over the wait.
          const overtaken = await retry(h, failed('server_error', OVERLOADED), {
            at: next(),
            during: async () => {
              await retry(h, failed('server_error', OVERLOADED), { at: next() })
            },
          })
          assert.equal(overtaken.code, 0)
          // A later failure that is not retried (a used-up Quota, a lasting error) still takes over the wait.
          for (const [error, message] of [
            ['rate_limit', "You've hit your session limit · resets 3:45pm"],
            ['authentication_failed', 'API Error: 401'],
          ])
            assert.equal(
              (
                await retry(h, failed('server_error', OVERLOADED), {
                  at: next(),
                  during: async () => {
                    await retry(h, failed(error!, message!), { at: next() })
                  },
                })
              ).code,
              0,
            )
          // The turn finished while the mode was paused, and the mode came back before the wait ended.
          const stateDir = resolvePaths(h.env).stateDir
          const pausedStop = await retry(h, failed('server_error', OVERLOADED), {
            at: next(),
            during: async () => {
              await writeUnattendedOverride(stateDir, { mode: 'pause', at: now.toISOString() })
              await run(h, ['claude', 'Stop'], stopInput(REPORT), {}, { now: next })
              await turnOn(h)
            },
          })
          assert.deepEqual(pausedStop, { code: 0, err: '', slept: [60_000] })
          assert.equal(await readRetryStreak(stateDir, 's1'), undefined)
          assert.equal(
            (await retry(h, failed('server_error', OVERLOADED), { gone: true, at: next() })).code,
            0,
          )
          const off = await retry(h, failed('server_error', OVERLOADED), {
            at: next(),
            during: async () => {
              await writeUnattendedOverride(resolvePaths(h.env).stateDir, {
                mode: 'pause',
                at: now.toISOString(),
              })
            },
          })
          assert.equal(off.code, 0)
        })
      },
    )
    await inCase(
      'a delayed StopFailure never writes a streak or wakes the session after a later or same-ms clear or newer failure',
      async () => {
        const gated = (payload: string) => {
          let open = () => {}
          const gate = new Promise<void>((r) => {
            open = r
          })
          const stream = (async function* () {
            await gate
            yield payload
          })()
          return { stream, open }
        }
        await withFakeHome(async (h) => {
          await turnOn(h)
          const stateDir = resolvePaths(h.env).stateDir
          const t0 = now.getTime()
          const g1 = gated(failed('server_error', OVERLOADED))
          const slept1: number[] = []
          const err1 = sink()
          const delayedStop = runUnattendedHook(
            ['claude', 'StopFailure'],
            h.env,
            g1.stream,
            { out: sink(), err: err1 },
            {
              now: () => new Date(t0),
              sleep: async (ms) => void slept1.push(ms),
              parentGone: () => false,
            },
          )
          await run(h, ['claude', 'Stop'], stopInput(REPORT), {}, { now: () => new Date(t0 + 1000) })
          g1.open()
          assert.equal(await delayedStop, 0)
          assert.deepEqual(slept1, [])
          assert.equal(err1.lines.join(''), '')
          assert.equal(await readRetryStreak(stateDir, 's1'), undefined)
        })
        await withFakeHome(async (h) => {
          await turnOn(h)
          const stateDir = resolvePaths(h.env).stateDir
          const t0 = now.getTime()
          const gSame = gated(failed('server_error', OVERLOADED))
          const sleptSame: number[] = []
          const delayedSame = runUnattendedHook(
            ['claude', 'StopFailure'],
            h.env,
            gSame.stream,
            { out: sink(), err: sink() },
            {
              now: () => new Date(t0),
              sleep: async (ms) => void sleptSame.push(ms),
              parentGone: () => false,
            },
          )
          await run(h, ['claude', 'Stop'], stopInput(REPORT), {}, { now: () => new Date(t0) })
          gSame.open()
          assert.equal(await delayedSame, 0)
          assert.deepEqual(sleptSame, [])
          assert.equal(await readRetryStreak(stateDir, 's1'), undefined)
        })
        await withFakeHome(async (h) => {
          await turnOn(h)
          const stateDir = resolvePaths(h.env).stateDir
          const t0 = now.getTime()
          const gQuota = gated(failed('server_error', OVERLOADED))
          const sleptQuota: number[] = []
          const delayedQuota = runUnattendedHook(
            ['claude', 'StopFailure'],
            h.env,
            gQuota.stream,
            { out: sink(), err: sink() },
            {
              now: () => new Date(t0),
              sleep: async (ms) => void sleptQuota.push(ms),
              parentGone: () => false,
            },
          )
          await run(
            h,
            ['claude', 'StopFailure'],
            failed('rate_limit', "You've hit your session limit · resets 3:45pm"),
            {},
            { now: () => new Date(t0 + 1000), sleep: async () => {} },
          )
          gQuota.open()
          assert.equal(await delayedQuota, 0)
          assert.deepEqual(sleptQuota, [])
          assert.equal(await readRetryStreak(stateDir, 's1'), undefined)
        })
        await withFakeHome(async (h) => {
          await turnOn(h)
          const stateDir = resolvePaths(h.env).stateDir
          const t0 = now.getTime()
          const gFail = gated(failed('server_error', OVERLOADED))
          const sleptOld: number[] = []
          const delayedFail = runUnattendedHook(
            ['claude', 'StopFailure'],
            h.env,
            gFail.stream,
            { out: sink(), err: sink() },
            { now: () => new Date(t0), sleep: async (ms) => void sleptOld.push(ms), parentGone: () => false },
          )
          const newerErr = sink()
          let oldExit: number | undefined
          const newerExit = await runUnattendedHook(
            ['claude', 'StopFailure'],
            h.env,
            failed('overloaded', 'API Error: Repeated 529 Overloaded errors'),
            { out: sink(), err: newerErr },
            {
              now: () => new Date(t0 + 1000),
              sleep: async () => {
                gFail.open()
                oldExit = await delayedFail
              },
              parentGone: () => false,
            },
          )
          assert.equal(oldExit, 0)
          assert.deepEqual(sleptOld, [])
          assert.equal(newerExit, 2)
          assert.match(newerErr.lines.join(''), /retry 1 of 3/)
          assert.equal((await readRetryStreak(stateDir, 's1'))?.count, 1)
        })
        await withFakeHome(async (h) => {
          await turnOn(h)
          const t0 = now.getTime()
          const gStop = gated(stopInput(REPORT))
          const delayedStop = runUnattendedHook(
            ['claude', 'Stop'],
            h.env,
            gStop.stream,
            { out: sink(), err: sink() },
            { now: () => new Date(t0) },
          )
          const newerErr = sink()
          const newerExit = await runUnattendedHook(
            ['claude', 'StopFailure'],
            h.env,
            failed('server_error', OVERLOADED),
            { out: sink(), err: newerErr },
            {
              now: () => new Date(t0 + 1000),
              sleep: async () => {
                gStop.open()
                assert.equal(await delayedStop, 0)
              },
              parentGone: () => false,
            },
          )
          assert.equal(newerExit, 2)
          assert.match(newerErr.lines.join(''), /retry 1 of 3/)
        })
      },
    )
  })

  it('re-checks the retry token under the per-session lock before waking, fails closed when locked, and prunes stale records', async () => {
    await withFakeHome(async (h) => {
      await h.write('.config/sideby/config.json', JSON.stringify({ unattended: { whenAway: true } }))
      const stateDir = resolvePaths(h.env).stateDir
      const t0 = now.getTime()
      let probes = 0
      const probeDesktop: DesktopPresenceProbe = async () => {
        probes++
        if (probes === 2) {
          await clearRetryStreak(stateDir, 's1', new Date(t0 + 61_000))
        }
        return {
          state: 'away',
          reason: 'locked',
          source: 'macos',
          checkedAt: new Date(t0).toISOString(),
          locked: true,
        }
      }
      const err = sink()
      const code = await runUnattendedHook(
        ['claude', 'StopFailure'],
        h.env,
        failed('server_error', OVERLOADED),
        { out: sink(), err },
        {
          now: () => new Date(t0),
          sleep: async () => {},
          parentGone: () => false,
          probeDesktop,
        },
      )
      assert.equal(code, 0)
      assert.equal(err.lines.join(''), '')
      assert.equal(probes, 2)
      assert.equal(await readRetryStreak(stateDir, 's1'), undefined)
    })
    await withFakeHome(async (h) => {
      await turnOn(h)
      const stateDir = resolvePaths(h.env).stateDir
      const t0 = now.getTime()
      await clearRetryStreak(stateDir, 's1', new Date(t0))
      const dir = join(stateDir, 'unattended', 'retries')
      const release = await takeFileLock(join(dir, `${sha256('s1').slice(0, 32)}.lock`), {
        staleMs: 15_000,
        beatMs: 5_000,
      })
      assert.ok(release)
      const slept: number[] = []
      try {
        const code = await runUnattendedHook(
          ['claude', 'StopFailure'],
          h.env,
          failed('server_error', OVERLOADED),
          { out: sink(), err: sink() },
          {
            now: () => new Date(t0 + 1000),
            sleep: async (ms) => void slept.push(ms),
            parentGone: () => false,
            lockWait: { timeoutMs: 40, pollMs: 5 },
          },
        )
        assert.equal(code, 0)
        assert.deepEqual(slept, [])
      } finally {
        await release()
      }
      assert.equal(await readRetryStreak(stateDir, 's1'), undefined)
    })
    await withFakeHome(async (h) => {
      await turnOn(h)
      const stateDir = resolvePaths(h.env).stateDir
      const dir = join(stateDir, 'unattended', 'retries')
      const t0 = now.getTime()
      const err = sink()
      const code = await runUnattendedHook(
        ['claude', 'StopFailure'],
        h.env,
        failed('server_error', OVERLOADED),
        { out: sink(), err },
        {
          now: () => new Date(t0),
          sleep: async () => {
            const release = await takeFileLock(join(dir, `${sha256('s1').slice(0, 32)}.lock`), {
              staleMs: 15_000,
              beatMs: 5_000,
            })
            assert.ok(release)
            try {
              const stopExit = await runUnattendedHook(
                ['claude', 'Stop'],
                h.env,
                stopInput(REPORT),
                { out: sink(), err: sink() },
                { now: () => new Date(t0 + 1000), lockWait: { timeoutMs: 40, pollMs: 5 } },
              )
              assert.equal(stopExit, 0)
            } finally {
              await release()
            }
          },
          parentGone: () => false,
        },
      )
      assert.equal(code, 0)
      assert.equal(err.lines.join(''), '')
      assert.equal(await readRetryStreak(stateDir, 's1'), undefined)
      const nextRetry = await retry(h, failed('server_error', OVERLOADED), { at: new Date(t0 + 2000) })
      assert.equal(nextRetry.code, 2)
      assert.deepEqual(nextRetry.slept, [60_000])
      assert.deepEqual(
        (await readdir(dir)).filter((n) => n.includes('.clear.')),
        [],
      )
      const active = await countFailure(stateDir, 's1', new Date(t0 + 3000))
      assert.equal(active.status, 'retry')
      const rel2 = await takeFileLock(join(dir, `${sha256('s1').slice(0, 32)}.lock`), {
        staleMs: 15_000,
        beatMs: 5_000,
      })
      assert.ok(rel2)
      try {
        assert.equal(
          await clearRetryStreak(stateDir, 's1', new Date(t0 + 4000), {
            lockWait: { timeoutMs: 40, pollMs: 5 },
          }),
          true,
        )
      } finally {
        await rel2()
      }
      assert.equal(await confirmRetryWake(stateDir, 's1', active.streak.token, new Date(t0 + 5000)), false)
      assert.deepEqual(
        (await readdir(dir)).filter((n) => n.includes('.clear.')),
        [],
      )
    })
    await withFakeHome(async (h) => {
      const stateDir = resolvePaths(h.env).stateDir
      const dir = join(stateDir, 'unattended', 'retries')
      const t0 = now.getTime()
      const oldAt = new Date(t0 - 48 * 3600_000)
      await countFailure(stateDir, 'busy', oldAt)
      await clearRetryStreak(stateDir, 'gone', oldAt)
      let rewritten = false
      await clearRetryStreak(stateDir, 'other', new Date(t0), {
        beforeRemove: async (name) => {
          if (rewritten || !name.startsWith(sha256('busy').slice(0, 32))) return
          rewritten = true
          await countFailure(stateDir, 'busy', new Date(t0))
        },
      })
      assert.equal((await readRetryStreak(stateDir, 'busy'))?.count, 1)
      const files = await readdir(dir)
      assert.ok(!files.includes(`${sha256('gone').slice(0, 32)}.json`))
      assert.deepEqual(
        files.filter((n) => n.endsWith('.lock')),
        [],
      )
    })
  })

  it('does nothing while off, for a used-up Quota or a lasting error, without a session id, or on bad input', async () => {
    await withFakeHome(async (h) => {
      await h.write('.config/sideby/config.json', '{"unattended":{}}')
      const none = { code: 0, err: '', slept: [] }
      assert.deepEqual(await retry(h, failed('server_error', OVERLOADED)), none)
      await turnOn(h)
      assert.deepEqual(
        await retry(h, failed('rate_limit', "You've hit your session limit · resets 3:45pm")),
        none,
      )
      assert.deepEqual(await retry(h, failed('authentication_failed', 'API Error: 401')), none)
      assert.deepEqual(await retry(h, failed('unknown', 'something odd')), none)
      assert.deepEqual(
        await retry(h, JSON.stringify({ error: 'server_error', last_assistant_message: 'x' })),
        none,
      )
      assert.deepEqual(await retry(h, 'not json'), none)
      // Codex has no such hook, and the entry answers only Claude's.
      const codex = await runUnattendedHook(
        ['codex', 'StopFailure'],
        h.env,
        failed('server_error', OVERLOADED),
        {
          out: sink(),
          err: sink(),
        },
      )
      assert.equal(codex, 0)
      assert.deepEqual(await listPendingDecisions(resolvePaths(h.env).stateDir), [])
    })
  })

  it('tells a passing failure from a used-up Quota by the error type and its text', () => {
    assert.equal(passingFailure('server_error', 'API Error: Connection refused (ECONNREFUSED)'), true)
    assert.equal(passingFailure('overloaded', 'API Error: Repeated 529 Overloaded errors'), true)
    assert.equal(passingFailure('rate_limit', 'API Error: Rate limit reached'), true)
    assert.equal(passingFailure('rate_limit', 'API Error: Server is temporarily limiting requests'), true)
    assert.equal(passingFailure('unknown', 'API Error: 408 Request Timeout'), true)
    assert.equal(passingFailure('unknown', 'API Error: socket hang up'), true)
    assert.equal(passingFailure('rate_limit', "You've hit your weekly limit · resets Mon 12:00am"), false)
    assert.equal(passingFailure('rate_limit', "You've hit your monthly spend limit"), false)
    assert.equal(
      passingFailure('rate_limit', 'Fable limit reached · continuing on Fable 5.1 uses usage credits'),
      false,
    )
    assert.equal(passingFailure('rate_limit', 'Claude usage limit reached'), false)
    assert.equal(passingFailure('billing_error', 'Credit balance is too low'), false)
    assert.equal(passingFailure('max_output_tokens', 'x'), false)
    assert.equal(passingFailure('unknown', 'API Error: 400 bad request'), false)
    assert.equal(passingFailure(undefined, '500'), false)
  })
})

describe('agy unattended hook (ADR-0089)', () => {
  it('denies ask_question with JSON on stdout while on, and stays silent while off', async () => {
    await withFakeHome(async (h) => {
      const payload = JSON.stringify({
        hookEventName: 'PreToolUse',
        conversationId: 'conv-1',
        cwd: '/tmp/proj',
        toolCall: {
          id: 'tc-1',
          name: 'ask_question',
          args: { questions: [{ question: 'Pick a color?', options: ['(Recommended) Blue', 'Green'] }] },
        },
      })
      await h.write('.config/sideby/config.json', '{"unattended":{}}')
      assert.deepEqual(await run(h, ['agy', 'PreToolUse'], payload), { code: 0, err: '' })

      await turnOn(h)
      const r = await run(h, ['agy', 'PreToolUse'], payload, { SIDEBY_ACCOUNT: 'agy:main' })
      assert.equal(r.code, 0)
      assert.equal(r.err, '')
      const out = JSON.parse(r.out!) as { decision: string; reason: string }
      assert.equal(out.decision, 'deny')
      assert.match(out.reason, /Unattended Mode is on/)
      const desktopPayload = JSON.stringify({
        hookEventName: 'PreToolUse',
        conversationId: 'conv-desk',
        transcriptPath: h.path('.gemini/antigravity/brain/conv-desk/transcript.jsonl'),
        toolCall: { id: 'tc-2', name: 'ask_question', args: { questions: [{ question: 'Desktop?' }] } },
      })
      assert.deepEqual(await run(h, ['agy', 'PreToolUse'], desktopPayload), { code: 0, err: '' })

      // WHY: AGY-06 reject substring paths outside ~/.gemini and SIDEBY_ACCOUNT mismatches on PreToolUse.
      const fakeTmpPayload = JSON.stringify({
        hookEventName: 'PreToolUse',
        conversationId: 'conv-tmp',
        transcriptPath: '/tmp/antigravity-cli/fake/transcript.jsonl',
        toolCall: { id: 'tc-3', name: 'ask_question', args: { questions: [{ question: 'Tmp?' }] } },
      })
      assert.deepEqual(await run(h, ['agy', 'PreToolUse'], fakeTmpPayload, { SIDEBY_ACCOUNT: 'agy:main' }), {
        code: 0,
        err: '',
      })
      const mismatchPayload = JSON.stringify({
        hookEventName: 'PreToolUse',
        conversationId: 'conv-mis',
        artifactDirectoryPath: h.path('.gemini/antigravity-cli/brain/conv-mis'),
        toolCall: { id: 'tc-4', name: 'ask_question', args: { questions: [{ question: 'Mismatch?' }] } },
      })
      await h.mkdir('.gemini/antigravity-cli')
      assert.deepEqual(await run(h, ['agy', 'PreToolUse'], mismatchPayload, { SIDEBY_ACCOUNT: 'agy:002' }), {
        code: 0,
        err: '',
      })

      const pending = await listPendingDecisions(resolvePaths(h.env).stateDir)
      assert.equal(pending.length, 1)
      assert.equal(pending[0]!.family, 'agy')
      assert.equal(pending[0]!.sessionId, 'conv-1')
      assert.equal(pending[0]!.cwd, '/tmp/proj')
      assert.match(pending[0]!.text, /Pick a color\?/)
    })
  })

  it('continues agy Stop once from transcript PLANNER_RESPONSE and rejects symlinks or outside paths', async () => {
    await withFakeHome(async (h) => {
      await turnOn(h)
      const rel = '.gemini/antigravity-cli/brain/conv-2/.system_generated/logs/transcript.jsonl'
      await h.write(
        rel,
        `${JSON.stringify({ type: 'PLANNER_RESPONSE', content: ASKED })}\n${JSON.stringify({ type: 'GENERIC', content: 'ignored' })}\n`,
      )
      const transcriptPath = h.path(rel)
      const stop = (extra: Record<string, unknown> = {}) =>
        JSON.stringify({
          hookEventName: 'Stop',
          conversationId: 'conv-2',
          cwd: '/tmp/proj',
          terminationReason: 'NO_TOOL_CALL',
          continuationActive: false,
          transcriptPath,
          ...extra,
        })

      const r = await run(h, ['agy', 'Stop'], stop())
      assert.equal(r.code, 0)
      const out = JSON.parse(r.out!) as { decision: string; reason: string }
      assert.equal(out.decision, 'continue')
      assert.match(out.reason, /Unattended Mode/)

      assert.deepEqual(JSON.parse((await run(h, ['agy', 'Stop'], stop({ continuationActive: true }))).out!), {
        decision: '',
      })
      assert.deepEqual(
        JSON.parse((await run(h, ['agy', 'Stop'], stop({ terminationReason: 'USER_CANCELED' }))).out!),
        { decision: '' },
      )

      const emptyTailRel = '.gemini/antigravity-cli/brain/conv-3/.system_generated/logs/transcript.jsonl'
      await h.write(
        emptyTailRel,
        `${JSON.stringify({ type: 'PLANNER_RESPONSE', content: ASKED })}\n${JSON.stringify({ type: 'PLANNER_RESPONSE', content: '   ' })}\n`,
      )
      assert.deepEqual(
        JSON.parse((await run(h, ['agy', 'Stop'], stop({ transcriptPath: h.path(emptyTailRel) }))).out!),
        { decision: '' },
      )

      const outside = h.path('outside.jsonl')
      await h.write('outside.jsonl', `${JSON.stringify({ type: 'PLANNER_RESPONSE', content: ASKED })}\n`)
      assert.deepEqual(JSON.parse((await run(h, ['agy', 'Stop'], stop({ transcriptPath: outside }))).out!), {
        decision: '',
      })

      const linked = h.path('.gemini/antigravity-cli/brain/conv-2/.system_generated/logs/link.jsonl')
      await symlink(transcriptPath, linked)
      assert.deepEqual(JSON.parse((await run(h, ['agy', 'Stop'], stop({ transcriptPath: linked }))).out!), {
        decision: '',
      })

      // WHY: ADR-0090 non-main agy accounts under ~/.gemini/antigravity-cli-<name>/ are allowed, never -ide or symlinks.
      const subRel = '.gemini/antigravity-cli-002/brain/conv-sub/.system_generated/logs/transcript.jsonl'
      await h.write(subRel, `${JSON.stringify({ type: 'PLANNER_RESPONSE', content: ASKED })}\n`)
      const subOut = JSON.parse(
        (await run(h, ['agy', 'Stop'], stop({ conversationId: 'conv-sub', transcriptPath: h.path(subRel) })))
          .out!,
      ) as { decision: string }
      assert.equal(subOut.decision, 'continue')

      // WHY: AGY-06 Stop with direct lastAssistantMessage still rejects non-~/.gemini paths and SIDEBY_ACCOUNT mismatch.
      assert.deepEqual(
        JSON.parse(
          (
            await run(
              h,
              ['agy', 'Stop'],
              stop({
                lastAssistantMessage: ASKED,
                transcriptPath: '/tmp/antigravity-cli/brain/conv-2/transcript.jsonl',
              }),
              { SIDEBY_ACCOUNT: 'agy:main' },
            )
          ).out!,
        ),
        { decision: '' },
      )
      assert.deepEqual(
        JSON.parse(
          (
            await run(
              h,
              ['agy', 'Stop'],
              stop({ conversationId: 'conv-sub', transcriptPath: h.path(subRel) }),
              { SIDEBY_ACCOUNT: 'agy:main' },
            )
          ).out!,
        ),
        { decision: '' },
      )

      const ideRel = '.gemini/antigravity-ide/brain/conv-ide/transcript.jsonl'
      await h.write(ideRel, `${JSON.stringify({ type: 'PLANNER_RESPONSE', content: ASKED })}\n`)
      assert.deepEqual(
        JSON.parse(
          (
            await run(
              h,
              ['agy', 'Stop'],
              stop({ conversationId: 'conv-ide', transcriptPath: h.path(ideRel) }),
            )
          ).out!,
        ),
        { decision: '' },
      )
    })
  })
})

describe('Desktop Presence and screen lock in unattended hook (ADR-0094)', () => {
  const slotNow = new Date(2026, 9, 26, 23, 30)
  const slotConfig = {
    unattended: {
      schedule: [{ days: ['mon'], start: '23:00', end: '08:00' }],
      askWhileHere: true,
    },
  }
  const probeOf =
    (
      state: 'here' | 'away' | 'unknown',
      reason: 'active' | 'locked' | 'idle' | 'not-local' | 'probe-blocked' | 'probe-failed',
      locked = false,
    ): DesktopPresenceProbe =>
    async () => ({
      state,
      reason,
      source: state === 'unknown' && reason === 'not-local' ? 'none' : 'macos',
      checkedAt: slotNow.toISOString(),
      ...(state !== 'unknown' ? { locked } : {}),
    })

  it('Desktop Presence decides in a Slot (ask while here, refuse when locked or away) and outside it with whenAway', async () => {
    await inCase(
      'lets Claude, Codex and agy ask normally while local desktop is active in a Slot, and blocks when locked/away',
      async () => {
        await withFakeHome(async (h) => {
          await h.write('.config/sideby/config.json', JSON.stringify(slotConfig))
          const here = probeOf('here', 'active', false)
          const away = probeOf('away', 'locked', true)
          const codexAsk = JSON.stringify({
            hook_event_name: 'PreToolUse',
            tool_name: 'request_user_input',
            tool_input: { questions: [{ question: 'Proceed?' }] },
            session_id: 'c1',
          })
          const agyAsk = JSON.stringify({
            hookEventName: 'PreToolUse',
            conversationId: 'conv-1',
            cwd: '/tmp/proj',
            toolCall: { id: 'tc-1', name: 'ask_question', args: { questions: [{ question: 'Proceed?' }] } },
          })

          assert.equal(
            (await run(h, ['claude', 'PreToolUse'], ask(), {}, { probeDesktop: here, now: () => slotNow }))
              .code,
            0,
          )
          assert.equal(
            (await run(h, ['codex', 'PreToolUse'], codexAsk, {}, { probeDesktop: here, now: () => slotNow }))
              .code,
            0,
          )
          assert.equal(
            (
              await run(
                h,
                ['codex', 'PreToolUse'],
                codexAsk,
                { SIDEBY_UNATTENDED: '1' },
                { probeDesktop: here, now: () => slotNow },
              )
            ).code,
            2,
          )
          await markAttended(resolvePaths(h.env).stateDir, { sessionId: 's1', family: 'claude' }, slotNow)
          assert.equal(
            (
              await run(
                h,
                ['claude', 'PreToolUse'],
                ask(),
                { SIDEBY_UNATTENDED: '1' },
                { probeDesktop: here, now: () => slotNow },
              )
            ).code,
            0,
          )
          const agyHere = await run(
            h,
            ['agy', 'PreToolUse'],
            agyAsk,
            { SIDEBY_ACCOUNT: 'agy:main' },
            { probeDesktop: here, now: () => slotNow },
          )
          assert.equal(agyHere.code, 0)
          assert.equal(agyHere.out, undefined)

          assert.equal(
            (await run(h, ['claude', 'PreToolUse'], ask(), {}, { probeDesktop: away, now: () => slotNow }))
              .code,
            2,
          )
          assert.equal(
            (await run(h, ['codex', 'PreToolUse'], codexAsk, {}, { probeDesktop: away, now: () => slotNow }))
              .code,
            2,
          )
          const agyAway = await run(
            h,
            ['agy', 'PreToolUse'],
            agyAsk,
            { SIDEBY_ACCOUNT: 'agy:main' },
            { probeDesktop: away, now: () => slotNow },
          )
          assert.equal(JSON.parse(agyAway.out!).decision, 'deny')
        })
      },
    )
    await inCase('activates outside a Slot when whenAway is enabled and Mac is away', async () => {
      await withFakeHome(async (h) => {
        await h.write('.config/sideby/config.json', JSON.stringify({ unattended: { whenAway: true } }))
        assert.equal(
          (
            await run(
              h,
              ['claude', 'PreToolUse'],
              ask(),
              {},
              { probeDesktop: probeOf('here', 'active', false) },
            )
          ).code,
          0,
        )
        assert.equal(
          (
            await run(
              h,
              ['claude', 'PreToolUse'],
              ask(),
              {},
              { probeDesktop: probeOf('unknown', 'not-local') },
            )
          ).code,
          0,
        )
        // WHY: ADR-0100 away by Desktop Presence alone: the main session's question is shown and Answer Wait decides;
        // a subagent's (not shown until the hooks return) and any with the wait set to never are refused at once.
        const idle = { probeDesktop: probeOf('away', 'idle', false) }
        // No session record to watch: nobody could decide later, so it is refused now.
        assert.equal((await run(h, ['claude', 'PreToolUse'], ask(), {}, idle)).code, 2)
        await sessionRecord(h)
        assert.equal((await run(h, ['claude', 'PreToolUse'], ask(), {}, idle)).code, 0)
        const sub = JSON.stringify({ ...JSON.parse(ask()), agent_id: 'a1' })
        const subRun = await run(h, ['claude', 'PreToolUse'], sub, {}, idle)
        assert.equal(subRun.code, 2)
        assert.match(subRun.err, /until the user is back/)
        await h.write(
          '.config/sideby/config.json',
          JSON.stringify({ unattended: { whenAway: true, answerWait: false } }),
        )
        assert.equal((await run(h, ['claude', 'PreToolUse'], ask(), {}, idle)).code, 2)
      })
    })
  })

  it('suspends Attended Session while screen is locked, enables Turn Retry, and restores on unlock without deleting record', async () => {
    await withFakeHome(async (h) => {
      await h.write('.config/sideby/config.json', JSON.stringify({ unattended: { whenAway: true } }))
      const stateDir = resolvePaths(h.env).stateDir
      const tTyped = new Date(now.getTime() - 5 * 60_000)
      await markAttended(stateDir, { sessionId: 's1', family: 'claude' }, tTyped)

      const locked = probeOf('away', 'locked', true)
      await sessionRecord(h)
      const unlocked = probeOf('here', 'active', false)
      // WHY: ADR-0100 locked past the grace: the question is shown and Answer Wait ends it after 60 s of lock.
      assert.equal((await run(h, ['claude', 'PreToolUse'], ask(), {}, { probeDesktop: locked })).code, 0)
      assert.ok(await readAttended(stateDir, 's1', now))
      // A counted lock still suspends the Attended Session when the user turned the mode on.
      await turnOn(h)
      assert.equal((await run(h, ['claude', 'PreToolUse'], ask(), {}, { probeDesktop: locked })).code, 2)

      const retry = await run(
        h,
        ['claude', 'StopFailure'],
        JSON.stringify({ hook_event_name: 'StopFailure', session_id: 's1', error: 'server_error' }),
        {},
        { probeDesktop: locked, sleep: async () => {} },
      )
      assert.equal(retry.code, 2)

      // WHY: ADR-0094 unlocking within the remaining 30-minute window asks normally again under manual/slot too.
      await turnOn(h)
      assert.equal((await run(h, ['claude', 'PreToolUse'], ask(), {}, { probeDesktop: unlocked })).code, 0)
    })
  })
})

describe('unattended hook and Orca', () => {
  /**
   * Submits `prompt` to session s1 through the background `UserPromptSubmit` entry, in a terminal with Orca handle
   * `handle` (none: not an Orca terminal); the transcript line says `human`, as Claude Code records what Orca types,
   * and holds `line` (default: the prompt). Returns whether it was counted.
   */
  async function counted(h: FakeHome, prompt: string, handle?: string, line = prompt): Promise<boolean> {
    const file = h.path('.claude', 'projects', 'p', 's1.jsonl')
    await h.write('.claude/projects/p/s1.jsonl', '{"type":"mode"}\n')
    let t = now.getTime()
    const rec = {
      type: 'user',
      promptId: 'p1',
      origin: { kind: 'human' },
      message: { role: 'user', content: line },
    }
    const input = { session_id: 's1', transcript_path: file, cwd: '/work', prompt_id: 'p1', prompt }
    const env = { ...h.env, SIDEBY_LAUNCH_PROMPTS: '', ...(handle ? { ORCA_TERMINAL_HANDLE: handle } : {}) }
    const io = { out: sink(), err: sink() }
    await runUnattendedHook(['claude', 'UserPromptSubmit'], env, JSON.stringify(input), io, {
      now: () => new Date(t),
      sleep: async (ms) => {
        await appendFile(file, `${JSON.stringify({ ...rec, timestamp: new Date(t).toISOString() })}\n`)
        t += ms
      },
    })
    return (await readAttended(resolvePaths(h.env).stateDir, 's1', new Date(t))) !== undefined
  }

  it("does not count what Orca typed into the terminal, and counts a person's words (ADR-0075 Amendment)", async () => {
    const own = 'term_0a1b2c3d-1111-4222-8333-444455556666'
    const other = 'term_9f8e7d6c-aaaa-4bbb-8ccc-dddd0000eeee'
    const notice = (handle: string) =>
      `\nYou have 1 orchestration message. Run \`orca orchestration check --run run_ab12 --terminal ${handle}\`.`
    const cases: [string, string | undefined, string | undefined, boolean][] = [
      [notice(own), own, undefined, false],
      // A stale handle, or another terminal's, in Orca's notice still does not count.
      [notice(other), own, undefined, false],
      // No Orca handle in the environment: the shape alone decides.
      [notice(own), undefined, undefined, false],
      // The transcript line decides: a plain prompt whose line is Orca's notice does not count.
      ['go on', own, notice(own), false],
      ['ask orca for a second pane', own, undefined, true],
    ]
    for (const [prompt, handle, line, want] of cases)
      await withFakeHome(async (h) => assert.equal(await counted(h, prompt, handle, line), want, prompt))
  })
})

describe('grok unattended hook (ADR-0104)', () => {
  it('grok: denies its ask tool in either spelling, and keeps a turn ending on a question going once, only with stopHookActive false', async () => {
    await inCase(
      'denies ask_user_question with a PreToolUse decision and keeps a turn ending on a question going once',
      async () => {
        await withFakeHome(async (h) => {
          const ask = JSON.stringify({
            hookEventName: 'PreToolUse',
            sessionId: 'g-1',
            workspaceRoot: '/work/g',
            toolName: 'ask_user_question',
            tool_name: 'AskUserQuestion',
            toolInput: { questions: [{ question: 'Delete the old API now?', options: [{ label: 'Yes' }] }] },
          })
          await h.write('.config/sideby/config.json', '{"unattended":{}}')
          assert.deepEqual(await run(h, ['grok', 'PreToolUse'], ask), { code: 0, err: '' })

          await turnOn(h)
          const r = await run(h, ['grok', 'PreToolUse'], ask)
          assert.equal(r.code, 0)
          const out = JSON.parse(r.out ?? '{}') as {
            hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string }
          }
          assert.equal(out.hookSpecificOutput?.permissionDecision, 'deny')
          assert.match(out.hookSpecificOutput?.permissionDecisionReason ?? '', /Unattended Mode is on/)

          const stop = (active: boolean) =>
            JSON.stringify({
              sessionId: 'g-1',
              workspaceRoot: '/work/g',
              stopHookActive: active,
              lastAssistantMessage: ASKED,
            })
          const s = await run(h, ['grok', 'Stop'], stop(false))
          assert.equal((JSON.parse(s.out ?? '{}') as { decision?: string }).decision, 'block')
          assert.deepEqual(await run(h, ['grok', 'Stop'], stop(true)), { code: 0, err: '' })
          const kept = await listPendingDecisions(resolvePaths(h.env).stateDir, { now })
          assert.deepEqual(
            kept.map((d) => [d.family, d.sessionId, d.cwd]),
            [
              ['grok', 'g-1', '/work/g'],
              ['grok', 'g-1', '/work/g'],
            ],
          )
        })
      },
    )
    await inCase(
      "refuses an ask named only in Claude's snake_case spelling and lets a Stop without stopHookActive end",
      async () => {
        await withFakeHome(async (h) => {
          await turnOn(h)
          const r = await run(h, ['grok', 'PreToolUse'], ask())
          assert.equal(r.code, 0)
          assert.equal(JSON.parse(r.out ?? '{}').hookSpecificOutput?.permissionDecision, 'deny')
          const stop = JSON.stringify({
            sessionId: 'g-2',
            workspaceRoot: '/work/g',
            lastAssistantMessage: ASKED,
          })
          assert.deepEqual(await run(h, ['grok', 'Stop'], stop), { code: 0, err: '' })
        })
      },
    )
  })
})
