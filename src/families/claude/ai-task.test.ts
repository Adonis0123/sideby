import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { claudeAiTaskArgs } from './ai-task.ts'

const AUTO = ['--permission-mode', 'auto']

describe('claude AI Task arguments', () => {
  it('drops every permission bypass and starts in auto mode unless a mode is picked, leaving other arguments and text after -- alone', () => {
    assert.deepEqual(claudeAiTaskArgs(['--dangerously-skip-permissions']), AUTO)
    assert.deepEqual(
      claudeAiTaskArgs(['--model', 'opus', '--dangerously-skip-permissions', '--effort', 'high', 'fix it']),
      [...AUTO, '--model', 'opus', '--effort', 'high', 'fix it'],
    )
    assert.deepEqual(claudeAiTaskArgs(['--permission-mode', 'bypassPermissions', '--model', 'opus', 'hi']), [
      ...AUTO,
      '--model',
      'opus',
      'hi',
    ])
    assert.deepEqual(claudeAiTaskArgs(['--permission-mode=bypassPermissions', 'hi']), [...AUTO, 'hi'])
    assert.deepEqual(claudeAiTaskArgs(['--allow-dangerously-skip-permissions', '--verbose', 'hi']), [
      ...AUTO,
      '--verbose',
      'hi',
    ])
    assert.deepEqual(
      claudeAiTaskArgs(['--permission-mode', 'plan', 'hi']),
      ['--permission-mode', 'plan', 'hi'],
      'picked mode is kept',
    )
    assert.deepEqual(
      claudeAiTaskArgs(['--dangerously-skip-permissions', '--permission-mode=acceptEdits', 'hi']),
      ['--permission-mode=acceptEdits', 'hi'],
      'picked mode wins over a bypass',
    )
    assert.deepEqual(
      claudeAiTaskArgs(['--model', 'x', '--', '--dangerously-skip-permissions']),
      [...AUTO, '--model', 'x', '--', '--dangerously-skip-permissions'],
      'text after --',
    )
  })
})
