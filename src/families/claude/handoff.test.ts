import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../../testing/index.ts'
import type { Account } from '../../types.ts'
import { DigestBuilder, shorten } from '../shared/brief.ts'
import { claudeHandoff } from './handoff.ts'

const account = (dir: string): Account =>
  ({ family: 'claude', name: '001', ref: 'claude:001', dir, isMain: false, kind: 'subscription' }) as Account

describe('claude handoff', () => {
  it('carries options with their values, drops resume, continue, name and the old prompt, and puts the first prompt after --', () => {
    const args = [
      '--model',
      'opus',
      '--resume',
      '0b6f1a5e-1111-4222-8333-944445555666',
      '-c',
      '--dangerously-skip-permissions',
      '--add-dir',
      'a',
      'b',
      '-n',
      'old',
      'fix the bug',
    ]
    assert.deepEqual(claudeHandoff.continueArgs(args), [
      '--model',
      'opus',
      '--dangerously-skip-permissions',
      '--add-dir',
      'a',
      'b',
    ])
    assert.deepEqual(claudeHandoff.continueArgs(['-r', '--model', 'x', '--', 'prompt']), ['--model', 'x'])
    assert.deepEqual(
      [...claudeHandoff.dirArgs!('/c'), ...claudeHandoff.promptArgs('read /c/1.md')],
      ['--add-dir', '/c', '--', 'read /c/1.md'],
      '--add-dir cannot swallow the prompt',
    )
  })

  it('takes no part in a headless run, and only receives when --settings is already given', async () => {
    assert.equal((await claudeHandoff.eligibility(['-p', 'x'], account('/a'), {})).receive, false)
    const own = await claudeHandoff.eligibility(['--settings', 'mine.json'], account('/a'), {})
    assert.deepEqual([own.start, own.receive], [false, true])
    assert.deepEqual(await claudeHandoff.eligibility(['--model', 'opus'], account('/a'), {}), {
      start: true,
      receive: true,
    })
  })

  it('writes its hooks to a settings file in the state directory, mode 600', async () => {
    await withFakeHome(async (h) => {
      const args = await claudeHandoff.hookArgs!((e) => `sideby handoff-hook claude ${e}`, h.path('state'))
      assert.equal(args[0], '--settings')
      assert.equal((await stat(args[1]!)).mode & 0o777, 0o600)
      const s = JSON.parse(await readFile(args[1]!, 'utf8'))
      assert.equal(s.hooks.PostToolUse[0].hooks[0].command, 'sideby handoff-hook claude PostToolUse')
      assert.equal(s.hooks.SessionStart[0].hooks[0].command, 'sideby handoff-hook claude SessionStart')
      assert.equal(s.hooks.StopFailure[0].matcher, 'rate_limit|authentication_failed')
      // The usual Stop hook, and the background one that wakes a session waiting on background work (ADR-0056).
      assert.deepEqual(s.hooks.Stop[0].hooks, [
        { type: 'command', command: 'sideby handoff-hook claude Stop' },
        {
          type: 'command',
          command: 'sideby handoff-hook claude IdleWatch',
          asyncRewake: true,
          timeout: 18000,
        },
      ])
    })
  })

  it('puts a Brief together from the session file: first request, last messages, edited files', async () => {
    await withFakeHome(async (h) => {
      const lines = [
        { type: 'user', message: { content: 'Add a dark mode toggle' } },
        {
          type: 'assistant',
          message: {
            content: [
              { type: 'text', text: 'Looking at the settings page.' },
              { type: 'tool_use', name: 'Edit', input: { file_path: '/repo/settings.tsx' } },
            ],
          },
        },
        { type: 'user', message: { content: [{ type: 'tool_result', content: 'SECRET TOOL OUTPUT' }] } },
        { type: 'user', isMeta: true, message: { content: 'meta' } },
      ]
      await h.write(
        '.claude-001/projects/-repo/s1.jsonl',
        `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`,
      )
      const brief = await claudeHandoff.briefFromSession!(account(h.path('.claude-001')), { id: 's1' })
      assert.match(brief!, /Add a dark mode toggle/)
      assert.match(brief!, /\/repo\/settings\.tsx/)
      assert.doesNotMatch(brief!, /SECRET TOOL OUTPUT|meta/)
      assert.equal(
        await claudeHandoff.briefFromSession!(account(h.path('.claude-001')), { id: 'nope' }),
        undefined,
      )

      const KEY = `sk-${'a1B2'.repeat(8)}`
      const HANDLE = 'term_0a1b2c3d-1111-4222-8333-444455556666'
      const said = (role: 'user' | 'assistant', text: string, more = {}) => ({
        type: role,
        message: { content: [{ type: 'text', text }] },
        ...more,
      })
      const bash = (id: string, command: string) => ({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] },
      })
      const long = [
        said('user', `[Image #1] Fix this. Report to ${HANDLE}. My key is ${KEY}`),
        said('user', '[Image: source: /tmp/shot.png]', { isMeta: true }),
        said('assistant', `OLD PLAN ${'x '.repeat(4000)} Shall I use plan B?`),
        said('user', 'yes, plan B'),
        said('user', 'SUMMARY OF EARLIER WORK', { isCompactSummary: true }),
        ...Array.from({ length: 40 }, (_, i) => said('assistant', `progress ${i} ${'y '.repeat(900)}`)),
        said('user', '<task-notification>\n<summary>Agent failed</summary>\n</task-notification>', {
          origin: { kind: 'task-notification' },
        }),
        said('user', 'How do I turn off <skill> lookup?\n<system-reminder>\nREMINDER\n</system-reminder>'),
        said('assistant', 'SUBAGENT TALK', { isSidechain: true }),
        said('user', 'Treat <task-notification> as history. Do not push.'),
        said('user', '<task-notification>done</task-notification>\nRead the output file'),
        { type: 'user', message: { role: { toString: null }, content: [{ type: { toString: null } }] } },
        {
          type: 'assistant',
          message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: `/repo/${KEY}.ts` } }] },
        },
        bash('t1', 'sed -i s/a/b/ src/a.ts'),
        {
          type: 'user',
          message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'OUTPUT' }] },
        },
        bash('t2', `curl -H "x-api-key: ${KEY}" https://example.com`),
      ]
      await h.write(
        '.claude-001/projects/-repo/s2.jsonl',
        `${long.map((l) => JSON.stringify(l)).join('\n')}\n`,
      )
      const b = (await claudeHandoff.briefFromSession!(account(h.path('.claude-001')), { id: 's2' }))!
      assert.ok(!b.includes(KEY), 'no key reaches the next account')
      assert.ok(b.includes(HANDLE), 'a worker keeps the handle it reports back with')
      assert.match(b, /\(picture: \/tmp\/shot\.png\)/)
      assert.match(
        b,
        /Shall I use plan B\?\n\n\*\*user:\*\* yes, plan B/,
        'a decision stays with its question',
      )
      assert.match(b, /progress 39 /, 'the latest reply stays')
      assert.match(b, /\(\d+ messages left out here\.\)/)
      assert.match(b, /context ran full\n\nSUMMARY OF EARLIER WORK/)
      assert.doesNotMatch(b, /Agent failed|SUBAGENT TALK|OUTPUT|REMINDER/)
      assert.match(b, /- Bash sed -i s\/a\/b\/ src\/a\.ts\n- Bash curl .*\(no result in the record/)
      assert.match(b, /\*\*user:\*\* Treat <task-notification> as history\. Do not push\./)
      assert.match(b, /\*\*message from another session or program:\*\* Read the output file/)
      assert.match(b, /\*\*user:\*\* How do I turn off <skill> lookup\?\n/)
      assert.ok(b.length < 50_000)
      const gap = new DigestBuilder()
      for (const [kind, text] of [
        ['user', 'Start'],
        ['assistant', 'Should I push?'],
        ['user', `No, keep it local. ${'n '.repeat(2000)}`],
        ['assistant', `${'p '.repeat(2000)} Should I run the tests?`],
        ['user', 'Yes'],
        ...Array.from({ length: 5 }, (_, i) => ['user', `${i} ${'z '.repeat(2500)}`] as const),
      ] as const)
        gap.entry({ kind, text })
      assert.doesNotMatch(
        gap.text()!,
        /Should I push\?\s+\*\*user:\*\* Yes/,
        'an answer never lands on another question',
      )
      const url = `${'x'.repeat(583)}0 https://a:pass!@example.test/${'x'.repeat(900)}`
      assert.doesNotMatch(shorten(url, 300), /pass!/, 'no address loses its host and keeps its password')
      assert.equal(shorten('问'.repeat(9000), 300).length, 300)
    })
  })
})
