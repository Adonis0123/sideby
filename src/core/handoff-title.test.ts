// ADR-0121: pure unit tests for handoff task title sanitization, Brief H1 extraction, high-precision secret prefix
// filtering, structural next-hop title priority, and the shared display-title decision.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { piHandoff } from '../families/pi/handoff.ts'
import {
  cleanHandoffTitle,
  extractBriefTitle,
  HANDOFF_TITLE_MAX,
  isHandoffBoilerplatePrompt,
  pickDisplayTitle,
  resolveNextHandoffTitle,
  safeArgTitle,
  stripControlChars,
} from './handoff-title.ts'

describe('handoff-title helpers (ADR-0121)', () => {
  it('cleans titles, extracts top-level Brief H1s, matches exact handoff prompts, and blocks credential prefixes before clipping', () => {
    assert.equal(stripControlChars('a\x07b\x1bc\x7fd'), 'abcd')
    assert.equal(cleanHandoffTitle('  Fix\n\tlogin\x07  '), 'Fix login')
    assert.equal([...cleanHandoffTitle('a'.repeat(100))!].length, HANDOFF_TITLE_MAX)

    assert.equal(
      isHandoffBoilerplatePrompt(
        'This task was handed over from claude:work by sideby because its quota ran low. Read /tmp/b.md first.',
      ),
      true,
    )
    assert.equal(
      isHandoffBoilerplatePrompt(
        'Task: Fix login. This task was handed over from claude:work by sideby because you asked. Read /tmp/b.md first.',
      ),
      true,
    )
    assert.equal(isHandoffBoilerplatePrompt('This task was handed over from X by sideby-side review.'), false)
    assert.equal(
      isHandoffBoilerplatePrompt('Task handed over from the support team. Draft release notes.'),
      false,
    )
    assert.equal(isHandoffBoilerplatePrompt('Fix login button'), false)

    assert.equal(extractBriefTitle('# Migrate queue worker\n\n## Goal\nShip it'), 'Migrate queue worker')
    assert.equal(
      extractBriefTitle('> note\n<!-- multi\nline comment -->\n# MCP walkthrough fix\n'),
      'MCP walkthrough fix',
    )
    assert.equal(extractBriefTitle('- list item\n  # nested heading\nBody'), undefined)
    assert.equal(extractBriefTitle('- list item\n  # nested heading\n# Real heading'), 'Real heading')
    assert.equal(
      extractBriefTitle('line one\nline two\nline three\n\n# Second block heading'),
      'Second block heading',
    )
    assert.equal(
      extractBriefTitle('    # code1\n    # code2\n    # code3\n\n# After indented code'),
      'After indented code',
    )
    assert.equal(extractBriefTitle('p1\n\np2\n\np3\n\n# Fourth block'), undefined)
    assert.equal(extractBriefTitle('```sh\n# shell comment\n```\nBody'), undefined)
    assert.equal(extractBriefTitle('    # indented code comment\nBody'), undefined)
    assert.equal(extractBriefTitle('## Task (first request)\nFix login'), undefined)

    assert.deepEqual(safeArgTitle('Add bearer authentication'), { title: 'Add bearer authentication' })
    assert.deepEqual(safeArgTitle('Set NODE_ENV=production'), { title: 'Set NODE_ENV=production' })
    assert.deepEqual(safeArgTitle('Fix https://example.com redirect'), {
      title: 'Fix https://example.com redirect',
    })
    assert.deepEqual(safeArgTitle('Use sk-1234567890abcdef for test'), { blocked: true })
    assert.deepEqual(safeArgTitle('https://example.com/sk-1234567890abcdef'), { blocked: true })
    assert.deepEqual(safeArgTitle(`${'a'.repeat(74)} sk-1234567890abcdef`), { blocked: true })
    assert.deepEqual(safeArgTitle('Token ghp_1234567890abcdef'), { blocked: true })
    assert.deepEqual(safeArgTitle(`Key ${'AKIA'}1234567890AB`), { blocked: true })
    assert.deepEqual(safeArgTitle(`${'-----'}BEGIN PRIVATE KEY-----`), { blocked: true })
    assert.deepEqual(piHandoff.titleArgs!('-leading-dash'), ['--name', '-leading-dash'])
    assert.deepEqual(safeArgTitle(''), {})
  })

  it('resolves next-hop and display titles structurally and rejects secret-prefixed candidates to safe fallbacks', () => {
    assert.deepEqual(
      resolveNextHandoffTitle({
        isFirstHop: true,
        userTitle: 'Renamed by user',
        worktreeTitle: 'lane-a',
        chainTitle: 'Earlier title',
        hostTitle: 'Auto title',
        briefTitle: 'Brief title',
      }),
      { title: 'Renamed by user' },
    )
    assert.deepEqual(
      resolveNextHandoffTitle({
        isFirstHop: true,
        userTitle: 'Rotate sk-1234567890abcdef',
        chainTitle: 'Earlier safe title',
      }),
      { title: 'Earlier safe title', blocked: true },
    )
    assert.deepEqual(
      resolveNextHandoffTitle({
        isFirstHop: true,
        worktreeTitle: 'lane-a',
        chainTitle: 'Earlier title',
        hostTitle: 'Auto title',
      }),
      { title: 'lane-a' },
    )
    // ADR-0121: hop 2+ never trusts a Host auto-title over the chain title or to invent a title from boilerplate.
    assert.deepEqual(
      resolveNextHandoffTitle({
        isFirstHop: false,
        chainTitle: 'Billing audit',
        hostTitle: 'Sideby handoff continuation',
        briefTitle: 'Fallback brief',
      }),
      { title: 'Billing audit' },
    )
    assert.deepEqual(
      resolveNextHandoffTitle({
        isFirstHop: false,
        hostTitle: 'Sideby handoff continuation',
        briefTitle: 'Migrate queue worker',
      }),
      { title: 'Migrate queue worker' },
    )
    assert.deepEqual(
      resolveNextHandoffTitle({
        isFirstHop: true,
        hostTitle: 'Handoff quota',
      }),
      { title: 'Handoff quota' },
    )
    assert.deepEqual(resolveNextHandoffTitle({ isFirstHop: false, hostTitle: 'Sideby handoff' }), {})

    assert.equal(
      pickDisplayTitle({
        title: 'User rename',
        titleFrom: 'user',
        worktreeTitle: 'lane-a',
        chainTitle: 'Chain title',
      }),
      'User rename',
    )
    assert.equal(
      pickDisplayTitle({
        title: 'Host auto',
        titleFrom: 'host',
        worktreeTitle: 'lane-a',
        chainTitle: 'Chain title',
      }),
      'lane-a',
    )
    assert.equal(
      pickDisplayTitle({ title: 'Sideby handoff', titleFrom: 'host', chainTitle: 'Chain title' }),
      'Chain title',
    )
    assert.equal(pickDisplayTitle({ title: 'Normal task', titleFrom: 'host' }), 'Normal task')
  })
})
