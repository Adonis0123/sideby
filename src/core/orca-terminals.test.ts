import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { OrcaDeps } from '../panel/orca.ts'
import { orcaTerminals } from './orca-terminals.ts'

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
      { sessionId: 'in-orca', pid: 101 },
      { sessionId: 'closed-tab', pid: 102 },
      { sessionId: 'plain', pid: 103 },
      { sessionId: 'no-pid' },
    ]
    const orca = fakeOrca([LIVE], { 101: LIVE, 102: GONE })
    assert.deepEqual([...(await orcaTerminals(orca.deps, sessions))], [['in-orca', LIVE]])
    assert.deepEqual(orca.reads, [101, 102, 103])
    const none = fakeOrca([LIVE], {})
    assert.equal((await orcaTerminals(none.deps, sessions)).size, 0)
    assert.equal(none.calls.length, 0)
  })
})
