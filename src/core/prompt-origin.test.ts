// What sideby tells about a prompt from its text (spec §3.35, §3.37 "有人在的会话", §3.42, ADR-0075, ADR-0076).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { deliveredText, pasteLine } from './messages.ts'
import {
  hookWakeUp,
  hostMade,
  LAUNCH_PROMPTS_ENV,
  launchPrompt,
  launchPromptMarks,
  orcaInjected,
  PROGRESS_MARK,
  progressWakeUp,
  sidebyMessage,
} from './prompt-origin.ts'

describe('prompt origin', () => {
  it('tells a prompt Claude Code made itself', () => {
    assert.equal(hostMade('<task-notification>\n<task-id>b1</task-id>'), true)
    assert.equal(hostMade('  \n<task-notification><summary>Stop hook feedback</summary>'), true)
    assert.equal(hostMade('what does <task-notification> mean?'), false)
  })

  it('tells every Message `sideby send` delivers, and the line it asks the user to paste', () => {
    assert.equal(sidebyMessage(deliveredText('0a47374f', 'claude:work · 12ab34cd', 'hi', ['/x.png'])), true)
    assert.equal(sidebyMessage(deliveredText('0a47374f', undefined, '', [])), true)
    assert.equal(sidebyMessage(pasteLine('0a47374f', '/s/m.md', 1)), true)
    // The line as sideby wrote it in Chinese before ADR-0134; old session records hold it.
    assert.equal(sidebyMessage('请读取 sideby 存好的消息 /s/m.md（sideby message 0a47374f）。'), true)
    assert.equal(sidebyMessage('send a sideby message to claude:work'), false)
  })

  it("tells text Orca's orchestration typed into the terminal from a person's message about Orca", () => {
    const own = 'term_0a1b2c3d-1111-4222-8333-444455556666'
    const other = 'term_9f8e7d6c-aaaa-4bbb-8ccc-dddd0000eeee'
    // WHY: ADR-0075 Amendment: the dispatch preamble as Orca CLI 1.4.287 typed it on 2026-12-02, cut short, ids made up.
    const preamble = [
      'Please carry out this task from my Orca coordinator by following the brief I pasted below.',
      '<pasted_content id="ab12">',
      'You are working inside Orca, a multi-agent IDE. You are a dispatched worker.',
      'Your coordinator receives mail you send with no recipient.',
      'Your task ID is: task_0123456789ab',
      '=== CLI COMMANDS ===',
      '```sh',
      '  # When Orca says you have messages, read them:',
      `  orca orchestration check --terminal ${own}`,
      `  orca orchestration send --from ${own} --type worker_done --subject "<short status>" --task-id task_0123456789ab --dispatch-id ctx_abc123 --outcome succeeded`,
      '```',
      '=== TASK ===',
      'Fix the login page.',
      '</pasted_content id="ab12">',
    ].join('\n')
    const notice = `\nYou have 1 orchestration message. Run \`orca orchestration check --run run_ab12 --terminal ${own}\`.`
    // A stale handle, or another terminal's, leaves Orca's text Orca's.
    for (const t of [preamble, notice])
      for (const handle of [undefined, own, other, 'not-a-handle'])
        assert.equal(orcaInjected(t, handle), true)
    const dispatchOnly = 'orca orchestration send --dispatch-id ctx_abc123'
    assert.equal(orcaInjected(dispatchOnly), true)
    assert.equal(orcaInjected(dispatchOnly, own), true)
    // The session's own handle adds text that names it without the full command.
    const ownOnly = `You have 1 orchestration message for ${own}.`
    assert.deepEqual(
      [orcaInjected(ownOnly, own), orcaInjected(ownOnly, other), orcaInjected(ownOnly)],
      [true, false, false],
    )
    for (const t of ['let orca run the review in another pane', 'what does orca orchestration check do?'])
      assert.equal(orcaInjected(t) || orcaInjected(t, own), false, t)
  })

  it('marks every argument that may be a prompt and finds a prompt among them, and counts every prompt as a launch prompt when the launch did not say', () => {
    const marks = launchPromptMarks([
      '--model',
      'opus',
      '--settings=/s/x.json',
      '-p',
      '',
      'Read the brief\nat /b.md',
    ])
    assert.equal(marks.split(',').length, 3, 'marked launch')
    const env = { [LAUNCH_PROMPTS_ENV]: marks }
    assert.equal(launchPrompt('Read the brief at /b.md', env), true, 'marked launch')
    assert.equal(launchPrompt('  Read the brief   at /b.md\n', env), true, 'marked launch')
    assert.equal(launchPrompt('/s/x.json', env), true, 'marked launch')
    assert.equal(launchPrompt('Read the brief', env), false, 'marked launch')
    assert.equal(launchPrompt('typed', { [LAUNCH_PROMPTS_ENV]: '' }), false, 'marked launch')
    // After `--` every argument is prompt text, whole, even one that starts with `-` or holds `=`.
    const dashed = {
      [LAUNCH_PROMPTS_ENV]: launchPromptMarks([
        '--model',
        'opus',
        '--',
        '- Review the repository',
        '--task=value',
      ]),
    }
    assert.equal(launchPrompt('- Review the repository', dashed), true, 'marked launch')
    assert.equal(launchPrompt('--task=value', dashed), true, 'marked launch')
    assert.equal(launchPrompt('Review the repository', dashed), false, 'marked launch')
    // At most 64 marks; past them sideby cannot tell, and no prompt counts as typed.
    assert.equal(
      launchPromptMarks(Array.from({ length: 64 }, (_, i) => `p${i}`)).split(',').length,
      64,
      'marked launch',
    )
    const many = launchPromptMarks([
      ...Array.from({ length: 64 }, (_, i) => ['--add-dir', `/work/d${i}`]).flat(),
      'Read the brief at /b.md',
    ])
    assert.equal(many, '?')
    assert.equal(
      launchPrompt('Read the brief at /b.md', { [LAUNCH_PROMPTS_ENV]: many }),
      true,
      'marked launch',
    )
    assert.equal(launchPrompt('typed', {}), true, 'unmarked launch')
    assert.equal(launchPrompt('typed', { [LAUNCH_PROMPTS_ENV]: '?' }), true, 'unmarked launch')
    assert.equal(launchPrompt('typed', { [LAUNCH_PROMPTS_ENV]: 'abc' }), true, 'unmarked launch')
    assert.equal(
      launchPrompt('typed', { [LAUNCH_PROMPTS_ENV]: `${'0'.repeat(16)},` }),
      true,
      'unmarked launch',
    )
  })
})

describe('a background hook’s wake-up', () => {
  // How Claude Code 2.1.325 hands a background Stop hook's exit 2 to the session (seen on 2026-11-16).
  const wrap = (stderr: string) =>
    `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": ${stderr}\n\n</system-reminder>`
  const reminder = wrap(
    `${PROGRESS_MARK} you are waiting on background work (1 task: command "build"), since 11:40.`,
  )

  it('is host-made, and a Progress Reminder only when it is the reminder alone, also after Network Guard held it', () => {
    assert.equal(hostMade(reminder), true, 'direct')
    assert.equal(hookWakeUp(reminder), true, 'direct')
    assert.equal(progressWakeUp(reminder), true, 'direct')
    assert.equal(progressWakeUp(`  ${reminder}`), true, 'direct')
    // Another hook's wake-up, a task's notification, or two wake-ups joined in one prompt are not.
    assert.equal(progressWakeUp(wrap('sideby: this is sideby Auto Handoff')), false, 'direct')
    assert.equal(
      hookWakeUp('<task-notification>\n<task-id>t1</task-id>\n<status>completed</status>'),
      false,
      'direct',
    )
    assert.equal(
      progressWakeUp(`${reminder}\n${wrap('sideby: this is sideby Auto Handoff')}`),
      false,
      'direct',
    )
    // Typed text that quotes the reminder is not one.
    assert.equal(progressWakeUp(`please explain: ${reminder}`), false, 'direct')
    // `Held`'s own wake-up, with the message it held between the tags (network/hook.ts).
    const held = (message: string) =>
      wrap(
        `sideby's Network Guard held back a message. The message as it was:\n<sideby-held-message>\n${message}\n</sideby-held-message>`,
      )
    assert.equal(progressWakeUp(held(reminder)), true, 'held')
    assert.equal(hostMade(held(reminder)), true, 'held')
    // A held notification, a held reminder joined with another wake-up, or a held reminder joined at the outside are not.
    assert.equal(
      progressWakeUp(held('<task-notification>\n<task-id>t1</task-id>\n<status>completed</status>')),
      false,
    )
    assert.equal(
      progressWakeUp(held(`${reminder}\n${wrap('sideby: this is sideby Auto Handoff')}`)),
      false,
      'held',
    )
    assert.equal(
      progressWakeUp(`${held(reminder)}\n${wrap('sideby: this is sideby Auto Handoff')}`),
      false,
      'held',
    )
    assert.equal(progressWakeUp(held(`${held(reminder)}`)), false, 'held')
    // Tags out of order, or typed text that quotes a held reminder.
    assert.equal(progressWakeUp(held(reminder).replace('<sideby-held-message>', '')), false, 'held')
    assert.equal(progressWakeUp(`please explain: ${held(reminder)}`), false, 'held')
  })
})
