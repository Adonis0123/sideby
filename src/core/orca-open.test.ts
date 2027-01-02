import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { orcaOpen, withoutOrcaCaller } from './orca-open.ts'

const REPO = '/demo/code/app'
const WT = '/demo/orca/workspaces/app/fix-login'
const COMMAND =
  "/demo/bin/node /demo/sideby/main.js run claude:work -- -- 'Read /demo/brief.md and follow it. Answer the user in the language the brief names or quotes them in.'"

function fakeOrca(terminals: object[][], worktrees: object[] = []) {
  const calls: string[][] = []
  const reply = (result: object) => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result }) })
  const run = async (args: string[]) => {
    calls.push(args)
    const [a, b] = args
    if (a === 'status') return reply({ runtime: { reachable: true } })
    if (a === 'repo') return reply({ repos: [{ id: 'r1', path: REPO }] })
    if (a === 'worktree' && b === 'list')
      return reply({ worktrees: [{ path: '/demo/orca/workspaces/app/other', repoId: 'r1' }, ...worktrees] })
    if (a === 'worktree' && b === 'create') return reply({ worktree: { path: WT } })
    if (a === 'terminal' && b === 'list') return reply({ terminals: terminals.shift() ?? [] })
    if (a === 'terminal' && b === 'send') return reply({ accepted: true })
    if (a === 'worktree' && b === 'set') return reply({ worktree: { path: WT } })
    return { exitCode: 1, stdout: '' }
  }
  return { calls, deps: { orca: run, sleep: async () => {} } }
}
const created = (calls: string[][]) => calls.some(([a, b]) => a === 'worktree' && b === 'create')

describe('sideby orca open (ADR-0111)', () => {
  it('hides who is calling from Orca and keeps the rest of the environment', () => {
    const env = { PATH: '/bin', ORCA_USER_DATA_PATH: '/demo/orca', ORCA_TERMINAL_HANDLE: 'term_1' }
    assert.deepEqual(withoutOrcaCaller({ ...env, ORCA_AGENT_SESSION_ID: 's1', ORCA_WORKTREE_ID: 'w1' }), {
      PATH: '/bin',
      ORCA_USER_DATA_PATH: '/demo/orca',
    })
    assert.equal(env.ORCA_TERMINAL_HANDLE, 'term_1')
  })

  it('checks before it creates, finds the repository from one of its worktrees, and types into the first terminal that is in a tab', async () => {
    await withFakeHome(async (h) => {
      const stateDir = h.path('.local/state/sideby')
      const at = { stateDir, limit: 3 }
      const unknown = fakeOrca([])
      await assert.rejects(
        orcaOpen(unknown.deps, { ...at, repo: '/demo/elsewhere', name: 'fix-login', command: COMMAND }),
        /Orca does not know the repository/,
      )
      await assert.rejects(
        orcaOpen(unknown.deps, { ...at, repo: REPO, name: 'fix login', command: COMMAND }),
        /cannot name/,
      )
      await assert.rejects(
        orcaOpen(unknown.deps, {
          ...at,
          repo: REPO,
          name: 'fix-login',
          title: 'two\nlines',
          command: COMMAND,
        }),
        /--title is one line/,
      )
      await assert.rejects(
        orcaOpen(unknown.deps, {
          ...at,
          repo: REPO,
          name: 'fix-login',
          branch: 'feat/../x',
          command: COMMAND,
        }),
        /cannot name a branch/,
      )
      assert.ok(!created(unknown.calls))

      const dry = fakeOrca([])
      const plan = await orcaOpen(dry.deps, {
        ...at,
        repo: '/demo/orca/workspaces/app/other/src',
        name: 'fix-login',
        command: COMMAND,
        dryRun: true,
      })
      assert.deepEqual(
        [plan.repo, plan.dryRun, plan.worktree, plan.opened.worktrees],
        [REPO, true, undefined, []],
      )
      assert.ok(!created(dry.calls))

      const orphan = { handle: 'term_orphan', orphaned: true, writable: true }
      const tab = { handle: 'term_tab', orphaned: false, writable: true }
      const ok = fakeOrca([[], [orphan], [orphan, tab]])
      const out = await orcaOpen(ok.deps, {
        ...at,
        repo: `${REPO}/src`,
        name: 'fix-login',
        title: '查 CI 为什么慢',
        branch: 'feat/fix-login',
        command: COMMAND,
      })
      assert.deepEqual([out.worktree, out.terminal, out.title], [WT, 'term_tab', '查 CI 为什么慢'])
      // The display name is set before the line goes: sideby reads it once, when the session starts (ADR-0105).
      const order = ok.calls.map(([a, b]) => `${a} ${b}`)
      assert.ok(
        order.indexOf('worktree set') > 0 && order.indexOf('worktree set') < order.indexOf('terminal send'),
      )
      assert.deepEqual(
        ok.calls.find(([a, b]) => a === 'worktree' && b === 'set'),
        ['worktree', 'set', '--worktree', `path:${WT}`, '--display-name', '查 CI 为什么慢', '--json'],
      )
      assert.deepEqual(
        ok.calls.find(([a, b]) => a === 'worktree' && b === 'create'),
        [
          'worktree',
          'create',
          '--repo',
          'id:r1',
          '--name',
          'fix-login',
          '--branch',
          'feat/fix-login',
          '--no-parent',
          '--json',
        ],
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
  })

  it('counts the worktrees it made while Orca lists them, refuses at the limit, and sends nothing without a terminal', async () => {
    await withFakeHome(async (h) => {
      const stateDir = h.path('.local/state/sideby')
      const input = { stateDir, limit: 1, repo: REPO, name: 'fix-login', command: COMMAND }
      const none = fakeOrca([])
      await assert.rejects(
        orcaOpen(none.deps, input),
        (err: Error) => err.message.includes(WT) && err.message.includes(COMMAND),
      )
      assert.ok(!none.calls.some(([a, b]) => a === 'terminal' && b === 'send'))

      const full = fakeOrca([], [{ path: WT, repoId: 'r1' }])
      await assert.rejects(
        orcaOpen(full.deps, { ...input, name: 'next-task', dryRun: true }),
        (err: Error) => {
          return (err as { code?: string }).code === 'open-limit' && err.message.includes('fix-login')
        },
      )
      assert.ok(!created(full.calls))
      const free = await orcaOpen(fakeOrca([], [{ path: WT, repoId: 'r1' }]).deps, {
        ...input,
        limit: 0,
        dryRun: true,
      })
      assert.deepEqual(
        free.opened.worktrees.map((w) => w.name),
        ['fix-login'],
      )

      const gone = await orcaOpen(fakeOrca([]).deps, { ...input, name: 'next-task', dryRun: true })
      assert.deepEqual(gone.opened, { limit: 1, worktrees: [] })
    })
  })
})
