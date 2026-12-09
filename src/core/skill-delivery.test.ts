// ADR-0120, spec §3.57: how each Host receives the skill changes. A Host lacking a mode gets `off` for it (except a
// name-only skill the checkout does not ship); Antigravity CLI gets `.agents/skills.json` in each checkout of an
// applied `repoSkills` repository, written only where missing or sideby's own, and removed byte for byte with `--off`.
import assert from 'node:assert/strict'
import { access, readFile, symlink, unlink } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { AGY_SKILL_FILE } from './repo-skill-file.ts'
import { deliveryOf, hostModes, type RepoFileDelivery, refreshAtLaunch } from './skill-delivery.ts'
import { sessionSkills } from './skill-scopes.ts'

const REPOS = [{ root: '~/work/api', keep: ['deploy'], collapse: { mine: 'name-only' as const } }]
const OWN_EXCLUDE = '# my own line'

/** `work/api` ships deploy, lint, tickets; its linked worktree `wt/api-b` ships deploy, extra, lint. */
async function setup(h: FakeHome, repos: object[] = REPOS) {
  await h.mkdir('work/api/.git/worktrees/b')
  await h.mkdir('work/api/.git/info')
  await h.write('work/api/.git/info/exclude', OWN_EXCLUDE)
  for (const s of ['deploy', 'lint', 'tickets']) await h.mkdir(`work/api/.agents/skills/${s}`)
  for (const s of ['deploy', 'extra', 'lint']) await h.mkdir(`wt/api-b/.agents/skills/${s}`)
  await h.write('wt/api-b/.git', `gitdir: ${h.path('work/api/.git/worktrees/b')}\n`)
  // WHY: git 2.48+ may record the worktree relative to its own folder.
  await h.write('work/api/.git/worktrees/b/gitdir', '../../../../../wt/api-b/.git\n')
  await h.write('work/api/.git/worktrees/b/commondir', '../..\n')
  await h.write('.config/sideby/config.json', JSON.stringify({ repoSkills: repos }))
  return createRuntime({ env: h.env, builtins: [] })
}

const agy = deliveryOf('agy') as RepoFileDelivery
const read = (h: FakeHome, rel: string) => readFile(h.path(rel), 'utf8')
const exists = (h: FakeHome, rel: string) =>
  access(h.path(rel)).then(
    () => true,
    () => false,
  )

describe('skill delivery', () => {
  it('gives each Host the modes it has, a missing one as off, and a repo-file Host nothing outside a repoSkills repository', async () => {
    await withFakeHome(async (h) => {
      await setup(h)
      await h.mkdir('own/app/.git')
      const v = await sessionSkills([], REPOS, h.path('work/api'), h.home)
      const claude = hostModes(v, deliveryOf('claude')!)
      assert.deepEqual(claude, {
        lint: 'user-invocable-only',
        mine: 'name-only',
        tickets: 'user-invocable-only',
      })
      assert.deepEqual(hostModes(v, deliveryOf('codex')!), { lint: 'off', tickets: 'off' })
      assert.deepEqual(hostModes(v, agy), { lint: 'off', tickets: 'off' })
      assert.deepEqual(Object.keys(hostModes(v, deliveryOf('codex')!)), v.codexOff)
      const own = await sessionSkills(
        [{ name: 'w', paths: ['~/work'], skills: ['x'] }],
        REPOS,
        h.path('own/app'),
        h.home,
      )
      assert.deepEqual(hostModes(own, deliveryOf('codex')!), { x: 'off' })
      assert.deepEqual(hostModes(own, agy), {})
    })
  })

  it("writes every checkout's file and the exclude lines, updates only its own file, leaves others and links, and --off restores the exclude file", async () => {
    await withFakeHome(async (h) => {
      const rt = await setup(h)
      const plan = await rt.skillFiles(h.path('wt/api-b'), {})
      assert.equal(plan.plans[0]!.applied, false)
      assert.deepEqual(
        plan.plans[0]!.checkouts.map((c) => [c.state, c.want]),
        [
          ['missing', ['lint', 'tickets']],
          ['missing', ['extra', 'lint']],
        ],
      )
      assert.equal(await exists(h, 'work/api/.agents/skills.json'), false)

      const done = await rt.skillFiles(h.path('work/api'), { apply: true })
      assert.equal(done.changed, true)
      assert.equal(await read(h, 'work/api/.agents/skills.json'), AGY_SKILL_FILE.render(['lint', 'tickets']))
      assert.equal(await read(h, 'wt/api-b/.agents/skills.json'), AGY_SKILL_FILE.render(['extra', 'lint']))
      const excl = await read(h, 'work/api/.git/info/exclude')
      assert.ok(excl.startsWith(`${OWN_EXCLUDE}\n# sideby:`) && excl.endsWith('\n/.agents/skills.json\n'))
      assert.equal((await rt.skillFiles(h.path('work/api'), { apply: true })).changed, false)

      // WHY: the entry keeps lint now: sideby's own files are rewritten; a file the user edited is left alone.
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({ repoSkills: [{ root: '~/work/api', keep: ['deploy', 'lint'] }] }),
      )
      const edited = `${AGY_SKILL_FILE.render(['extra', 'lint']).trimEnd()} `
      await h.write('wt/api-b/.agents/skills.json', edited)
      const again = await rt.skillFiles(h.path('work/api'), { apply: true })
      assert.deepEqual(
        again.plans[0]!.checkouts.map((c) => c.state),
        ['current', 'foreign'],
      )
      assert.equal(await read(h, 'work/api/.agents/skills.json'), AGY_SKILL_FILE.render(['tickets']))
      assert.equal(await read(h, 'wt/api-b/.agents/skills.json'), edited)

      await h.write('target.json', '{}')
      await unlink(h.path('wt/api-b/.agents/skills.json'))
      await symlink(h.path('target.json'), h.path('wt/api-b/.agents/skills.json'))
      const off = await rt.skillFiles(h.path('work/api'), { off: true, apply: true })
      assert.deepEqual(off.removed, [h.path('work/api')])
      assert.deepEqual(
        off.plans[0]!.checkouts.map((c) => c.state),
        ['current', 'unsafe'],
      )
      assert.equal(await exists(h, 'work/api/.agents/skills.json'), false)
      assert.equal(await read(h, 'target.json'), '{}')
      assert.equal(await read(h, 'work/api/.git/info/exclude'), OWN_EXCLUDE)
    })
  })

  it('brings a checkout up to date at Launch only in a repository the user applied', async () => {
    await withFakeHome(async (h) => {
      const rt = await setup(h)
      const at = (dir: string) => refreshAtLaunch(agy, [], REPOS, h.path(dir), h.home)
      assert.equal(await at('wt/api-b'), 'none')
      assert.equal(await exists(h, 'wt/api-b/.agents/skills.json'), false)
      await rt.skillFiles(h.path('work/api'), { apply: true })
      await unlink(h.path('wt/api-b/.agents/skills.json'))
      assert.equal(await at('wt/api-b'), 'written')
      assert.equal(await read(h, 'wt/api-b/.agents/skills.json'), AGY_SKILL_FILE.render(['extra', 'lint']))
      assert.equal(await at('wt/api-b'), 'none')
      // WHY: an entry the user removed leaves no hidden switch: the next Launch removes sideby's file.
      assert.equal(await refreshAtLaunch(agy, [], [], h.path('wt/api-b'), h.home), 'removed')
      assert.equal(await exists(h, 'wt/api-b/.agents/skills.json'), false)
    })
  })
})
