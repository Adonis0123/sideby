import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { orcaOpen } from './orca-open.ts'

const REPO = '/demo/code/app'
const WT = '/demo/orca/workspaces/app/fix-login'
const COMMAND =
  "/demo/bin/node /demo/sideby/main.js run claude:work -- -- 'Read /demo/brief.md and follow it.'"

function fakeOrca(terminals: object[][]) {
  const calls: string[][] = []
  const reply = (result: object) => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result }) })
  const run = async (args: string[]) => {
    calls.push(args)
    const [a, b] = args
    if (a === 'status') return reply({ runtime: { reachable: true } })
    if (a === 'repo') return reply({ repos: [{ id: 'r1', path: REPO }] })
    if (a === 'worktree' && b === 'list')
      return reply({ worktrees: [{ path: '/demo/orca/workspaces/app/other', repoId: 'r1' }] })
    if (a === 'worktree' && b === 'create') return reply({ worktree: { path: WT } })
    if (a === 'terminal' && b === 'list') return reply({ terminals: terminals.shift() ?? [] })
    if (a === 'terminal' && b === 'send') return reply({ accepted: true })
    return { exitCode: 1, stdout: '' }
  }
  return { calls, deps: { orca: run, sleep: async () => {} } }
}

describe('sideby orca open (ADR-0111)', () => {
  it('checks before it creates, finds the repository from one of its worktrees, and types into the first terminal that is in a tab', async () => {
    const unknown = fakeOrca([])
    await assert.rejects(
      orcaOpen(unknown.deps, { repo: '/demo/elsewhere', name: 'fix-login', command: COMMAND }),
      /Orca does not know the repository/,
    )
    await assert.rejects(
      orcaOpen(unknown.deps, { repo: REPO, name: 'fix login', command: COMMAND }),
      /cannot name/,
    )
    assert.ok(!unknown.calls.some(([a, b]) => a === 'worktree' && b === 'create'))

    const dry = fakeOrca([])
    const plan = await orcaOpen(dry.deps, {
      repo: '/demo/orca/workspaces/app/other/src',
      name: 'fix-login',
      command: COMMAND,
      dryRun: true,
    })
    assert.deepEqual([plan.repo, plan.dryRun, plan.worktree], [REPO, true, undefined])
    assert.ok(!dry.calls.some(([a, b]) => a === 'worktree' && b === 'create'))

    const orphan = { handle: 'term_orphan', orphaned: true, writable: true }
    const tab = { handle: 'term_tab', orphaned: false, writable: true }
    const ok = fakeOrca([[], [orphan], [orphan, tab]])
    const out = await orcaOpen(ok.deps, { repo: `${REPO}/src`, name: 'fix-login', command: COMMAND })
    assert.deepEqual([out.worktree, out.terminal], [WT, 'term_tab'])
    assert.deepEqual(
      ok.calls.find(([a, b]) => a === 'worktree' && b === 'create'),
      ['worktree', 'create', '--repo', 'id:r1', '--name', 'fix-login', '--no-parent', '--json'],
    )
    assert.deepEqual(ok.calls.at(-1), [
      'terminal',
      'send',
      '--terminal',
      'term_tab',
      '--text',
      COMMAND,
      '--enter',
      '--json',
    ])
  })

  it('names the worktree and the command when no terminal comes, and sends nothing', async () => {
    const none = fakeOrca([])
    await assert.rejects(
      orcaOpen(none.deps, { repo: REPO, name: 'fix-login', command: COMMAND }),
      (err: Error) => err.message.includes(WT) && err.message.includes(COMMAND),
    )
    assert.ok(!none.calls.some(([a, b]) => a === 'terminal' && b === 'send'))
  })
})
