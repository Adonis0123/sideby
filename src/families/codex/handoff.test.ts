import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../../testing/index.ts'
import type { Account } from '../../types.ts'
import { codexHandoff } from './handoff.ts'

const account = {
  family: 'codex',
  name: 'main',
  ref: 'codex:main',
  dir: '/c',
  isMain: true,
  kind: 'subscription',
} as Account

describe('codex handoff', () => {
  it('keeps -c config overrides and drops the resume subcommand, its id, --last and images', () => {
    const args = [
      '-c',
      'model="o3"',
      'resume',
      '--last',
      '-i',
      'a.png',
      'b.png',
      '-s',
      'workspace-write',
      'old prompt',
    ]
    assert.deepEqual(codexHandoff.continueArgs(args), ['-c', 'model="o3"', '-s', 'workspace-write'])
  })

  it('takes part only in interactive sessions without --remote; a read-only sandbox from -s, -c or config.toml means sideby writes the Brief', async () => {
    assert.equal((await codexHandoff.eligibility(['exec', 'do it'], account, {})).start, false)
    assert.equal((await codexHandoff.eligibility(['-m', 'o3', 'review'], account, {})).receive, false)
    assert.equal((await codexHandoff.eligibility(['--remote', 'ws://x'], account, {})).receive, false)
    assert.deepEqual(await codexHandoff.eligibility(['resume', 'abc'], account, {}), {
      start: true,
      receive: true,
      dirArgs: false,
      agentBrief: false,
    })
    assert.deepEqual(
      (await codexHandoff.eligibility(['-s', 'danger-full-access', 'resume', 'abc'], account, {})).agentBrief,
      undefined,
    )
    assert.deepEqual(await codexHandoff.eligibility(['-s', 'read-only'], account, {}), {
      start: true,
      receive: true,
      agentBrief: false,
    })
    assert.equal(
      (await codexHandoff.eligibility(['-m', 'o3', 'fix the review comments'], account, {})).start,
      true,
    )
    await withFakeHome(async (h) => {
      const acct = { ...account, dir: h.path('.codex') } as Account
      assert.equal(
        (await codexHandoff.eligibility(['-c', 'sandbox_mode="read-only"'], acct, {})).agentBrief,
        false,
      )
      await h.write('.codex/config.toml', 'sandbox_mode = "read-only"\n')
      assert.equal((await codexHandoff.eligibility([], acct, {})).agentBrief, false)
      assert.equal(
        (await codexHandoff.eligibility(['-s', 'workspace-write'], acct, {})).agentBrief,
        undefined,
      )
    })
  })

  it('adds PostToolUse and Stop hooks with -c, with a fixed command so each account trusts them once', async () => {
    const args = await codexHandoff.hookArgs!((e) => `sideby handoff-hook codex ${e}`, '/state')
    assert.deepEqual(args, [
      '-c',
      'hooks.PostToolUse=[{hooks=[{type="command",command="sideby handoff-hook codex PostToolUse"}]}]',
      '-c',
      'hooks.Stop=[{hooks=[{type="command",command="sideby handoff-hook codex Stop"}]}]',
    ])
  })

  it('puts a Brief together from the rollout, skipping injected context', async () => {
    await withFakeHome(async (h) => {
      const item = (payload: object) => JSON.stringify({ type: 'response_item', payload })
      const file = await h.write(
        'rollout.jsonl',
        `${[
          item({
            type: 'message',
            role: 'user',
            content: [{ type: 'input_text', text: '# AGENTS.md instructions' }],
          }),
          item({
            type: 'message',
            role: 'user',
            content: [
              { type: 'input_text', text: '# AGENTS.md instructions for /repo' },
              { type: 'input_text', text: 'Rename the config key' },
              {
                type: 'input_text',
                text: '<subagent_notification>{"status":"done"}</subagent_notification>',
              },
              {
                type: 'input_text',
                text: '<subagent_notification>{"status":"cancelled"}</subagent_notification>\nDo not restart it.',
              },
            ],
          }),
          item({
            type: 'custom_tool_call',
            name: 'apply_patch',
            input: '*** Begin Patch\n*** Update File: src/config.ts\n@@\n',
          }),
          item({
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: 'Renamed it.' }],
          }),
          item({
            type: 'message',
            role: 'assistant',
            channel: 'commentary',
            content: [{ type: 'output_text', text: 'Checking callers.' }],
          }),
          item({
            type: 'function_call',
            call_id: 'c1',
            name: 'exec_command',
            arguments: JSON.stringify({ cmd: `export API_KEY=${'a1B2'.repeat(10)}`, workdir: '/repo' }),
          }),
        ].join('\n')}\n`,
      )
      const brief = await codexHandoff.briefFromSession!(account, { transcriptPath: file })
      assert.match(brief!, /Rename the config key/)
      assert.match(brief!, /src\/config\.ts/)
      assert.match(brief!, /Checking callers/)
      assert.match(brief!, /Do not restart it\./)
      assert.doesNotMatch(brief!, /"status"/)
      assert.match(brief!, /export/)
      assert.doesNotMatch(brief!, /a1B2a1B2/)
      assert.doesNotMatch(brief!, /AGENTS\.md instructions/)
    })
  })
})
