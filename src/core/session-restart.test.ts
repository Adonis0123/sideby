// ADR-0112: what `sideby sessions restart` reads before it types, and the order it types in.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { LiveSession } from './live-sessions.ts'
import type { ProcessInfo } from './live-sessions-procs.ts'
import { screenState } from './orca-type.ts'
import { parseSidebyLine, type RestartDeps, restartSessions, restartWords } from './session-restart.ts'

const ID = '48dbccbc-fd8c-41c3-b89d-66f4d58c4e3a'
const RULE = '─'.repeat(40)
const screen = (lines: string[], extra: Record<string, unknown> = {}) => ({
  exitCode: 0,
  stdout: JSON.stringify({ ok: true, result: { terminal: { source: 'screen', tail: lines, ...extra } } }),
})
const box = (input: string, footer = '  ⏵⏵ bypass permissions on') => ['⏺ ok', RULE, input, RULE, footer]

describe('screenState', () => {
  it('reads only an empty input box as empty', () => {
    assert.equal(screenState(screen(box('❯'))), 'empty')
    assert.equal(screenState(screen(box('❯ Try "how does commands.ts work?"'))), 'typed')
    assert.equal(screenState(screen(box('❯'), { draft: ' ' })), 'typed')
    assert.equal(screenState(screen(box('❯ half a prompt'))), 'typed')
    assert.equal(screenState(screen(box('❯'), { draft: 'in the composer' })), 'typed')
    assert.equal(screenState(screen(['✻ Thinking… (esc to interrupt)', ...box('❯')])), 'busy')
    assert.equal(screenState(screen(box('❯', '  ⏵⏵ bypass permissions on · 1 shell'))), 'background')
    assert.equal(screenState(screen(['Do you want to proceed?', '❯ 1. Yes'])), 'unreadable')
    assert.equal(screenState(screen(box('❯'), { source: 'stream' })), 'unreadable')
  })
})

describe('restartWords', () => {
  const run = (line: string) => restartWords(parseSidebyLine(line)!, 'cc', ID)
  it('keeps run’s own arguments, drops any resume and adds this one, and refuses words that may be a first message', () => {
    assert.deepEqual(
      run('node /x/bin/sideby run cc --'),
      { words: ['run', 'cc', '--', '--resume', ID] },
      'usable line',
    )
    assert.deepEqual(run('node /x/bin/sideby run cc --unattended -- --model opus --resume 1234 -c'), {
      words: ['run', 'cc', '--unattended', '--', '--model', 'opus', '--resume', ID],
    })
    assert.deepEqual(
      restartWords(
        parseSidebyLine('node /x/bin/sideby next --unattended claude --among a,b')!,
        'claude:work',
        ID,
      ),
      { words: ['run', 'claude:work', '--unattended', '--', '--resume', ID] },
    )
    assert.ok(
      'problem' in run('node /x/bin/sideby run cc -- Read /tmp/brief.md and follow it.'),
      'refused line',
    )
    assert.ok(
      'problem' in run('node /x/bin/sideby run cc -- --add-dir /a b --dangerously-skip-permissions'),
      'refused line',
    )
    assert.ok('problem' in run('node /x/bin/sideby run cc --ignore-network --'), 'refused line')
    assert.equal(parseSidebyLine('/usr/bin/vim run cc'), undefined, 'refused line')
  })
})

describe('restartSessions', () => {
  const session: LiveSession = {
    account: 'claude:work',
    accountLabel: 'cc',
    family: 'claude',
    sessionId: ID,
    title: 't',
    label: 'cc · t · 48dbccbc',
    status: 'needs-you',
    reason: 'pending-decision',
    hostStatus: 'idle',
    pid: 30,
    guessed: false,
    resumeCommand: `sideby resume claude -- --resume ${ID}`,
    reference: '',
  }
  const shell: ProcessInfo = { pid: 10, ppid: 1, startMs: 1, command: '-/bin/zsh -l' }
  const parent: ProcessInfo = { pid: 20, ppid: 10, startMs: 2, command: 'node /x/bin/sideby run cc --' }
  const host: ProcessInfo = { pid: 30, ppid: 20, startMs: 3, command: 'claude --settings /s' }

  function fake(opts: { exits: boolean }) {
    const sent: string[] = []
    let procs = [shell, parent, host]
    let pid = 30
    const deps: RestartDeps = {
      orca: {
        envVar: async () => 'term_a',
        run: async (args) => {
          if (args[1] === 'list')
            return {
              exitCode: 0,
              stdout: JSON.stringify({ ok: true, result: { terminals: [{ handle: 'term_a' }] } }),
            }
          if (args[1] === 'read') return screen(box('❯'))
          sent.push(args[args.indexOf('--text') + 1]!)
          if (sent.length === 1 && opts.exits) procs = [shell]
          if (sent.length === 2) pid = 31
          return { exitCode: 0, stdout: '{"ok":true}' }
        },
      },
      processes: async () => procs,
      sessions: async () => ({ sessions: [{ ...session, pid }], problems: [] }),
      accountRef: async (w) => (w === 'cc' ? 'claude:work' : undefined),
      launcher: { node: '/n/node', entry: '/s/main.js' },
      caller: { handle: 'term_me', pid: 99 },
      messageWaiting: async () => false,
      disabled: async () => false,
      lockTerminal: async () => async () => {},
      sleep: async () => {},
      waits: { exitMs: 5, confirmMs: 5, pollMs: 0 },
    }
    return { deps, sent }
  }
  const families = new Set(['claude'])

  it('types /exit, then the resume line once the Host and its sideby ended, and nothing more when the Host does not end', async () => {
    const { deps, sent } = fake({ exits: true })
    const [r] = await restartSessions(deps, { targets: [ID], all: false, apply: true, families })
    assert.equal(r!.outcome, 'restarted', 'Host ends')
    assert.equal(r!.newPid, 31, 'Host ends')
    assert.deepEqual(sent, ['/exit', `/n/node /s/main.js run cc -- --resume ${ID}`], 'Host ends')
    const stays = fake({ exits: false })
    const [kept] = await restartSessions(stays.deps, { targets: [ID], all: false, apply: true, families })
    assert.equal(kept!.reason, 'did-not-exit')
    assert.deepEqual(stays.sent, ['/exit'], 'Host stays')
  })
})
