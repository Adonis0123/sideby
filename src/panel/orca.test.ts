// Orca tabs for the Sessions page: which Live Session runs in which Orca terminal, with a fake Orca only.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { type OrcaDeps, orcaHandles, orcaTabs } from './orca.ts'

function fake(answer: string | Error, envs: Record<number, string | Error> = {}, exitCode = 0) {
  const calls: string[][] = []
  const deps: OrcaDeps = {
    async run(args) {
      calls.push(args)
      if (answer instanceof Error) throw answer
      return { exitCode, stdout: answer }
    },
    async envVar(pid) {
      const v = envs[pid]
      if (v instanceof Error) throw v
      return v
    },
  }
  return { deps, calls }
}
const listOf = (terminals: object[]) => JSON.stringify({ ok: true, result: { terminals } })

describe('orca tabs', () => {
  it('ties a Session to a tab only through a connected handle of its own process, asking Orca only when needed', async () => {
    const live = fake(listOf([{ handle: 'a' }, { handle: 'b', connected: false }, { handle: 3 }, {}]))
    assert.deepEqual([...(await orcaHandles(live.deps))], ['a'])
    assert.deepEqual(live.calls[0], ['terminal', 'list', '--json', '--limit', '1000'])
    assert.equal((await orcaHandles(fake(new Error('Orca is not installed')).deps)).size, 0)
    assert.equal((await orcaHandles(fake('not json').deps)).size, 0)
    assert.equal((await orcaHandles(fake(JSON.stringify({ ok: false, error: {} })).deps)).size, 0)
    // Only an explicit success counts: no `ok`, a failing exit or a list that is not one gives no handles.
    const one = [{ handle: 'a' }]
    assert.equal((await orcaHandles(fake(JSON.stringify({ result: { terminals: one } })).deps)).size, 0)
    assert.equal((await orcaHandles(fake(listOf(one), {}, 1).deps)).size, 0)
    assert.equal(
      (await orcaHandles(fake(JSON.stringify({ ok: true, result: { terminals: {} } })).deps)).size,
      0,
    )
    const f = fake(listOf([{ handle: 'h1' }, { handle: 'h2' }]), {
      1: 'h1',
      2: 'stale',
      3: new Error('ps failed'),
    })
    const tabs = await orcaTabs(f.deps, [
      { sessionId: 's1', pid: 1 },
      { sessionId: 's2', pid: 2 },
      { sessionId: 's3', pid: 3 },
      { sessionId: 's4' },
      { sessionId: 'chat', pid: 1, orcaSessionId: 'chat-1' },
    ])
    assert.deepEqual([...tabs], [['s1', 'h1']], 'a chat is in no terminal, though it can inherit a handle')
    const noPid = fake(listOf([{ handle: 'h1' }]))
    assert.equal((await orcaTabs(noPid.deps, [{ sessionId: 's' }])).size, 0)
    assert.equal(noPid.calls.length, 0, 'no process id: Orca is not asked')
  })
})
