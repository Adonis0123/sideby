// The Project of a Session (spec §3.33): repository root, subfolders and worktrees fold into it; a gone folder keeps
// the Host's root or itself; names get their parent folder when two Projects share one.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { ProjectResolver, projectNames, withProjects } from './history-project.ts'

describe('ProjectResolver', () => {
  it('resolves a live folder to its repository root, the main repository of a worktree, or itself', async () => {
    await withFakeHome(async (h) => {
      const repo = await h.mkdir('code/app')
      await h.mkdir('code/app/.git')
      await h.mkdir('code/app/src/login')
      const r = new ProjectResolver()
      assert.deepEqual(await r.resolve(repo), { path: repo, gone: false }, 'repository root')
      assert.deepEqual(
        await r.resolve(h.path('code/app/src/login')),
        { path: repo, gone: false },
        'subfolder',
      )
    })
    await withFakeHome(async (h) => {
      const repo = await h.mkdir('code/app')
      await h.mkdir('code/app/.git/worktrees/wt')
      await h.write('code/app-wt/.git', `gitdir: ${h.path('code/app/.git/worktrees/wt')}\n`)
      await h.mkdir('code/app-wt/pkg')
      await h.write('code/app-rel/.git', 'gitdir: ../app/.git/worktrees/rel\n')
      const r = new ProjectResolver()
      assert.deepEqual(
        await r.resolve(h.path('code/app-wt/pkg')),
        { path: repo, gone: false },
        'absolute gitdir',
      )
      assert.deepEqual(
        await r.resolve(h.path('code/app-rel')),
        { path: repo, gone: false },
        'relative gitdir',
      )
      // A `.git` file of another shape (a submodule) is its own Project.
      await h.write('code/sub/.git', `gitdir: ${h.path('code/app/.git/modules/sub')}\n`)
      assert.deepEqual(
        await r.resolve(h.path('code/sub')),
        { path: h.path('code/sub'), gone: false },
        'submodule',
      )
    })
    await withFakeHome(async (h) => {
      const dir = await h.mkdir('notes/today')
      assert.deepEqual(
        await new ProjectResolver().resolve(dir),
        { path: dir, gone: false },
        'outside a repository',
      )
    })
  })

  it('keeps the Host root, else the folder, when the folder is gone', async () => {
    await withFakeHome(async (h) => {
      const repo = await h.mkdir('code/app')
      await h.mkdir('code/app/.git/worktrees/wt')
      await h.write('code/app-wt/.git', `gitdir: ${h.path('code/app/.git/worktrees/wt')}\n`)
      const r = new ProjectResolver()
      const gone = h.path('code/removed/sub')
      assert.deepEqual(await r.resolve(gone), { path: gone, gone: true })
      assert.deepEqual(await r.resolve(gone, repo), { path: repo, gone: true })
      // A trailing separator on the Host's root is dropped, so it matches the live folder's Project.
      assert.deepEqual(await r.resolve(gone, `${repo}/`), { path: repo, gone: true })
      // The Host's root is itself a worktree: folded too.
      assert.deepEqual(await r.resolve(h.path('code/app-wt/gone'), h.path('code/app-wt')), {
        path: repo,
        gone: true,
      })
      // A relative root from the Host is not trusted.
      assert.deepEqual(await r.resolve(gone, 'relative/root'), { path: gone, gone: true })
    })
  })

  it('folds a removed worktree into the repository of the worktrees beside it (ADR-0131)', async () => {
    await withFakeHome(async (h) => {
      const repo = await h.mkdir('code/app')
      await h.mkdir('code/app/.git/worktrees/one')
      await h.write('trees/app/one/.git', `gitdir: ${h.path('code/app/.git/worktrees/one')}\n`)
      const gone = { path: h.path('trees/app/two'), gone: true }
      assert.deepEqual(await new ProjectResolver().resolve(gone.path), { path: repo, gone: true })
      const inside = h.path('code/app/.worktrees/feat/three')
      assert.deepEqual(
        await new ProjectResolver().resolve(inside),
        { path: repo, gone: true },
        'in the repository',
      )
      const beside = h.path('code/old')
      assert.equal(
        (await new ProjectResolver().resolve(beside)).path,
        beside,
        'beside a repository, not in it',
      )
      await h.mkdir('code/lib/.git/worktrees/x')
      await h.write('trees/app/x/.git', `gitdir: ${h.path('code/lib/.git/worktrees/x')}\n`)
      assert.equal(
        (await new ProjectResolver().resolve(gone.path)).path,
        gone.path,
        'two repositories: unknown',
      )
    })
  })

  it('answers without a working directory and remembers what it found', async () => {
    await withFakeHome(async (h) => {
      const r = new ProjectResolver()
      assert.deepEqual(await r.resolve(undefined), { path: '', gone: false })
      assert.deepEqual(await r.resolve(undefined, '/work/app'), { path: '/work/app', gone: false })
      const dir = await h.mkdir('code/late')
      assert.deepEqual(await r.resolve(dir), { path: dir, gone: false })
      await h.mkdir('code/late/.git')
      assert.deepEqual(await r.resolve(dir), { path: dir, gone: false })
      assert.equal(r.resolve(dir), r.resolve(dir))
    })
  })
})

describe('withProjects', () => {
  it('names the repository of a worktree, tells namesakes apart and marks the folder of an Orca bot (ADR-0154)', async () => {
    await withFakeHome(async (h) => {
      await h.mkdir('code/app/.git/worktrees/wt')
      await h.write('trees/app-wt/.git', `gitdir: ${h.path('code/app/.git/worktrees/wt')}\n`)
      await h.mkdir('work/app/.git')
      await h.mkdir('.orca/bots/helper')
      const cwds = ['trees/app-wt', 'code/app', 'work/app', '.orca/bots/helper'].map((p) => h.path(p))
      const got = await withProjects([...cwds.map((cwd) => ({ cwd })), {}])
      assert.deepEqual(
        got.map((s) => [s.project, s.projectName, s.bot]),
        [
          [cwds[1], 'code/app', undefined],
          [cwds[1], 'code/app', undefined],
          [cwds[2], 'work/app', undefined],
          [cwds[3], 'helper', 'helper'],
          [undefined, undefined, undefined],
        ],
      )
    })
  })
})

describe('projectNames', () => {
  it('uses the folder name, adding parent folders until the names differ', () => {
    {
      const names = projectNames(['/work/a/app', '/work/b/app', '/work/web', '/work/web', '/'])
      assert.deepEqual(
        Object.fromEntries(names),
        {
          '/work/a/app': 'a/app',
          '/work/b/app': 'b/app',
          '/work/web': 'web',
          '/': '/',
        },
        'one parent folder',
      )
    }
    {
      const names = projectNames(['/x/src/app', '/y/src/app', '/z/lib/app'])
      assert.deepEqual(
        Object.fromEntries(names),
        {
          '/x/src/app': 'x/src/app',
          '/y/src/app': 'y/src/app',
          '/z/lib/app': 'lib/app',
        },
        'several parent folders',
      )
    }
  })
})
