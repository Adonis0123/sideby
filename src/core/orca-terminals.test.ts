import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { OrcaDeps } from '../panel/orca.ts'
import { orcaTerminals, orcaWorktreeName } from './orca-terminals.ts'

const LIVE = 'term_0a1b2c3d-1111-4111-8111-111111111111'
const GONE = 'term_0a1b2c3d-2222-4222-8222-222222222222'

function fakeOrca(live: string[], envs: Record<number, string>) {
  const calls: string[][] = []
  const reads: number[] = []
  const deps: OrcaDeps = {
    run: async (args) => {
      calls.push(args)
      return {
        exitCode: 0,
        stdout: JSON.stringify({ ok: true, result: { terminals: live.map((handle) => ({ handle })) } }),
      }
    },
    envVar: async (pid, name) => {
      reads.push(pid)
      return name === 'ORCA_TERMINAL_HANDLE' ? envs[pid] : undefined
    },
  }
  return { deps, calls, reads }
}

describe('Orca terminals for sessions --json (ADR-0101)', () => {
  it('names only a live Orca terminal, and asks Orca only when a session names one', async () => {
    const sessions = [
      { account: 'claude:main', sessionId: 'in-orca', pid: 101 },
      { account: 'claude:main', sessionId: 'closed-tab', pid: 102 },
      { account: 'claude:main', sessionId: 'plain', pid: 103 },
      { account: 'claude:work', sessionId: 'in-orca', pid: 103 },
      { account: 'claude:main', sessionId: 'no-pid' },
    ]
    const orca = fakeOrca([LIVE], { 101: LIVE, 102: GONE })
    assert.deepEqual([...(await orcaTerminals(orca.deps, sessions))], [['claude:main in-orca', LIVE]])
    assert.deepEqual(orca.reads, [101, 102, 103])
    const none = fakeOrca([LIVE], {})
    assert.equal((await orcaTerminals(none.deps, sessions)).size, 0)
    assert.equal(none.calls.length, 0)
  })
})

describe('Orca worktree name for the tab title (ADR-0105)', () => {
  const answer = (worktree: Record<string, unknown>, ok = true) => ({
    exitCode: 0,
    stdout: JSON.stringify({ ok, result: { worktree } }),
  })
  const task = {
    isMainWorktree: false,
    displayName: 'lane-x-fake-task',
    cliProvenance: { kind: 'created-by-cli' },
  }
  const ask = async (
    reply: () => Promise<{ exitCode: number; stdout: string }>,
    env: Record<string, string> = { ORCA_TERMINAL_HANDLE: LIVE },
  ) => {
    const calls: string[][] = []
    const run: OrcaDeps['run'] = (args) => {
      calls.push(args)
      return reply()
    }
    return { name: await orcaWorktreeName({ run }, env), calls }
  }

  it('names only a worktree Orca CLI created that is not the main one', async () => {
    const got = await ask(async () => answer(task))
    assert.equal(got.name, 'lane-x-fake-task')
    assert.deepEqual(got.calls, [['worktree', 'show', '--worktree', 'current', '--json']])
    for (const reply of [
      async () => answer({ ...task, isMainWorktree: true }),
      async () => answer({ ...task, cliProvenance: null }),
      async () => answer({ ...task, displayName: ' ' }),
      async () => answer(task, false),
      async () => ({ ...answer(task), exitCode: 1 }),
      async () => ({ exitCode: 0, stdout: 'not json' }),
      async () => Promise.reject(new Error('Orca is not installed')),
    ])
      assert.equal((await ask(reply)).name, undefined)
    assert.deepEqual(await ask(async () => answer(task), {}), { name: undefined, calls: [] })
  })
})
