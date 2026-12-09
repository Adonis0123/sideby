import assert from 'node:assert/strict'
import { lstat, mkdir, readdir, readFile, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { pathToFileURL } from 'node:url'
import { inCase } from '../src/case-test-helpers.ts'
import { type FakeHome, withFakeHome } from '../testing/index.ts'
import {
  copiedFiles,
  dirs,
  keptVersion,
  type LocalDirs,
  linkGlobal,
  offPlan,
  stageRuntimeDeps,
  switchBack,
  switchIn,
  unlinkGlobal,
} from './local.ts'

const dirsOf = (h: FakeHome): LocalDirs => ({
  dev: h.path('.local/share/sideby-dev'),
  prefix: h.path('.nvm/node'),
})

async function stage(d: LocalDirs, id: string): Promise<string> {
  const dir = join(d.dev, `.stage-${id}`)
  await mkdir(join(dir, 'dist'), { recursive: true })
  await writeFile(join(dir, 'dist', 'build.json'), JSON.stringify({ id, local: true }))
  return dir
}
const runningId = async (d: LocalDirs) =>
  (JSON.parse(await readFile(join(d.dev, 'pkg', 'dist', 'build.json'), 'utf8')) as { id: string }).id

describe('pnpm local', () => {
  it('copies package.json and every package.json `files` entry but dist into the build', async () => {
    const files = await copiedFiles()
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as {
      files: string[]
    }
    assert.deepEqual(files, ['package.json', ...pkg.files.filter((f) => f !== 'dist')])
    assert.ok(files.includes('ai-tasks.json'), 'a Portal reads ai-tasks.json from the package root')
  })

  it('switches a build into the same pkg folder, keeps the three newest old ones, and has nothing to go back to before a second build', async () => {
    await inCase(
      'switches a build into the same pkg folder and keeps the three newest old ones',
      async () => {
        await withFakeHome(async (h) => {
          const d = dirsOf(h)
          for (const id of [
            '20261016T100000-a',
            '20261016T110000-b',
            '20261016T120000-c',
            '20261016T130000-d',
            '20261016T140000-e',
          ])
            await switchIn(d, await stage(d, id))
          assert.equal(await runningId(d), '20261016T140000-e')
          assert.deepEqual((await readdir(join(d.dev, 'old'))).sort(), [
            '20261016T110000-b',
            '20261016T120000-c',
            '20261016T130000-d',
          ])
          assert.equal(await switchBack(d), true)
          assert.equal(await runningId(d), '20261016T130000-d')
          assert.ok((await readdir(join(d.dev, 'old'))).includes('20261016T140000-e'))
        })
      },
    )
    await inCase('has nothing to go back to before a second build', async () => {
      await withFakeHome(async (h) => {
        const d = dirsOf(h)
        await switchIn(d, await stage(d, '20261016T100000-a'))
        assert.equal(await switchBack(d), false)
        assert.equal(await runningId(d), '20261016T100000-a')
      })
    })
  })

  it('does not go back to a build that cannot read the config (ADR-0080)', async () => {
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      await switchIn(d, await stage(d, '20261016T100000-a'))
      await switchIn(d, await stage(d, '20261016T110000-b'))
      const checked: string[] = []
      const refuse = async (dir: string) => {
        checked.push(dir)
        return 'The previous build cannot read your sideby config'
      }
      await assert.rejects(switchBack(d, refuse), /cannot read your sideby config/)
      assert.deepEqual(checked, [join(d.dev, 'old', '20261016T100000-a')])
      assert.equal(await runningId(d), '20261016T110000-b')
      assert.deepEqual(await readdir(join(d.dev, 'old')), ['20261016T100000-a'])
      assert.equal(await switchBack(d, async () => null), true)
      assert.equal(await runningId(d), '20261016T100000-a')
    })
  })

  it('puts the npm package aside, links the global one to pkg, and --off puts it back or says nothing was kept', async () => {
    await inCase(
      'puts the npm package aside, links the global one to pkg, and --off puts it back',
      async () => {
        await withFakeHome(async (h) => {
          const d = dirsOf(h)
          const global = join(d.prefix, 'lib/node_modules/sideby')
          await mkdir(join(global, 'dist'), { recursive: true })
          await writeFile(join(global, 'package.json'), '{"name":"sideby","version":"0.12.1"}')
          await switchIn(d, await stage(d, '20261016T100000-a'))
          assert.match(await linkGlobal(d), /npm package moved/)
          assert.equal(await readlink(global), join(d.dev, 'pkg'))
          assert.equal(
            await readlink(join(d.prefix, 'bin/sideby')),
            '../lib/node_modules/sideby/dist/src/cli/main.js',
          )
          assert.match(await linkGlobal(d), /already runs/)
          assert.equal(await unlinkGlobal(d), true)
          assert.ok((await lstat(global)).isDirectory())
          assert.match(await readFile(join(global, 'package.json'), 'utf8'), /0\.12\.1/)
        })
      },
    )
    await inCase('says --off has nothing to restore when no npm package was kept', async () => {
      await withFakeHome(async (h) => {
        const d = dirsOf(h)
        await switchIn(d, await stage(d, '20261016T100000-a'))
        await linkGlobal(d)
        assert.equal(await unlinkGlobal(d), false)
      })
    })
  })

  it('--off installs the published version when the kept copy is older, and restores it otherwise', async () => {
    assert.equal(offPlan('0.13.1', '0.14.0'), 'install', 'after a release the kept copy is the old version')
    assert.equal(offPlan('0.14.0', '0.14.0'), 'restore')
    assert.equal(offPlan('0.13.1', null), 'restore', 'offline: the kept copy beats nothing')
    assert.equal(offPlan(null, '0.14.0'), 'install')
    await withFakeHome(async (h) => {
      const d = dirsOf(h)
      assert.equal(await keptVersion(d), null)
      await mkdir(join(d.dev, 'npm'), { recursive: true })
      await writeFile(join(d.dev, 'npm', 'package.json'), '{"name":"sideby","version":"0.13.1"}')
      assert.equal(await keptVersion(d), '0.13.1')
    })
  })

  it('finds the real global prefix when pnpm runs it with -C, and refuses one inside the checkout with how to fix it', async () => {
    await inCase(
      'asks npm for the real global prefix when pnpm runs it with -C (pnpm sets npm_config_prefix to that dir)',
      async () => {
        await withFakeHome(async (h) => {
          const checkout = h.path('src/sideby')
          const seen: Record<string, string | undefined>[] = []
          // A stand-in for `npm prefix -g`: npm answers with npm_config_prefix when it is set.
          const npmPrefix = (env: NodeJS.ProcessEnv) => {
            seen.push({ prefix: env.npm_config_prefix, dir: env.npm_config_dir })
            return env.npm_config_prefix ?? h.path('.nvm/node')
          }
          const env = {
            HOME: h.home,
            npm_config_user_agent: 'pnpm/10.15.0 npm/? node/v22.18.0 darwin arm64',
            npm_config_prefix: checkout,
            npm_config_dir: checkout,
          }
          const d = dirs(env, checkout, npmPrefix)
          assert.equal(d.prefix, h.path('.nvm/node'))
          assert.deepEqual(seen, [{ prefix: undefined, dir: undefined }])
        })
      },
    )
    await inCase('refuses a global prefix inside the checkout and says how to fix it', async () => {
      await withFakeHome(async (h) => {
        const checkout = h.path('src/sideby')
        for (const answer of [checkout, join(checkout, 'node_modules', '.npm')])
          assert.throws(
            () => dirs({ HOME: h.home }, checkout, () => answer),
            (e: Error) => /inside this checkout/.test(e.message) && /npm prefix -g/.test(e.message),
          )
        assert.equal(dirs({ HOME: h.home }, checkout, () => `${checkout}-other`).prefix, `${checkout}-other`)
      })
    })
  })

  it('copies runtime dependencies (including pnpm transitive deps) into the build so deleting a worktree keeps it working', async () => {
    await inCase('survives deleting a worktree and skips devDependencies', async () => {
      await withFakeHome(async (h) => {
        const worktree = h.path('worktrees/feature')
        const out = h.path('.local/share/sideby-dev/.stage-test')
        const pnpmA = join(worktree, 'node_modules/.pnpm/dep-a@1.0.0/node_modules')
        const pnpmB = join(worktree, 'node_modules/.pnpm/@scope+dep-b@1.0.0/node_modules')
        const pnpmDev = join(worktree, 'node_modules/.pnpm/dev-only@1.0.0/node_modules')
        await mkdir(join(pnpmA, 'dep-a'), { recursive: true })
        await mkdir(join(pnpmB, '@scope/dep-b'), { recursive: true })
        await mkdir(join(pnpmDev, 'dev-only'), { recursive: true })
        await mkdir(out, { recursive: true })

        await writeFile(
          join(worktree, 'package.json'),
          JSON.stringify({
            type: 'module',
            dependencies: { 'dep-a': '1.0.0' },
            devDependencies: { 'dev-only': '1.0.0' },
          }),
        )
        await writeFile(
          join(pnpmA, 'dep-a/package.json'),
          JSON.stringify({
            name: 'dep-a',
            version: '1.0.0',
            type: 'module',
            main: 'index.js',
            dependencies: { '@scope/dep-b': '1.0.0' },
          }),
        )
        await writeFile(
          join(pnpmA, 'dep-a/index.js'),
          "import { b } from '@scope/dep-b'\nexport const a = 1 + b\n",
        )
        await writeFile(
          join(pnpmB, '@scope/dep-b/package.json'),
          JSON.stringify({ name: '@scope/dep-b', version: '1.0.0', type: 'module', main: 'index.js' }),
        )
        await writeFile(join(pnpmB, '@scope/dep-b/index.js'), 'export const b = 2\n')
        await writeFile(join(pnpmDev, 'dev-only/package.json'), JSON.stringify({ name: 'dev-only' }))

        await mkdir(join(pnpmA, '@scope'), { recursive: true })
        await symlink(join(pnpmB, '@scope/dep-b'), join(pnpmA, '@scope/dep-b'), 'dir')
        await symlink(join(pnpmA, 'dep-a'), join(worktree, 'node_modules/dep-a'), 'dir')
        await symlink(join(pnpmDev, 'dev-only'), join(worktree, 'node_modules/dev-only'), 'dir')

        await writeFile(join(out, 'entry.mjs'), "export { a } from 'dep-a'\n")
        await stageRuntimeDeps(worktree, out)
        await rm(worktree, { recursive: true, force: true })

        assert.ok((await lstat(join(out, 'node_modules'))).isDirectory())
        const loaded = (await import(pathToFileURL(join(out, 'entry.mjs')).href)) as { a: number }
        assert.equal(loaded.a, 3)
        await assert.rejects(lstat(join(out, 'node_modules/dev-only')))
      })
    })
    await inCase(
      'preserves exact versions, shadowing, cycles, aliases, and peer/required dep semantics on real import',
      async () => {
        await withFakeHome(async (h) => {
          const worktree = h.path('worktrees/graph')
          const out = h.path('.local/share/sideby-dev/.stage-graph')
          const moved = h.path('.local/share/sideby-dev/pkg')
          const pnpm = join(worktree, 'node_modules/.pnpm')
          const mk = async (dir: string, pkg: Record<string, unknown>, code: string) => {
            await mkdir(dir, { recursive: true })
            await writeFile(
              join(dir, 'package.json'),
              JSON.stringify({ type: 'module', main: 'index.js', ...pkg }),
            )
            await writeFile(join(dir, 'index.js'), code)
          }

          const s1 = join(pnpm, 'shared@1.0.0/node_modules/shared')
          const s2 = join(pnpm, 'shared@2.0.0/node_modules/shared')
          const leaf = join(pnpm, 'leaf@1.0.0/node_modules/leaf')
          const parent = join(pnpm, 'parent@1.0.0/node_modules/parent')
          const cycA = join(pnpm, 'cyc-a@1.0.0/node_modules/cyc-a')
          const cycB = join(pnpm, 'cyc-b@1.0.0/node_modules/cyc-b')
          const engine2 = join(worktree, 'node_modules/engine-compat')
          const engine1 = join(engine2, 'node_modules/engine')

          await mk(s1, { name: 'shared', version: '1.0.0' }, "export const v = '1.0.0'\n")
          await mk(s2, { name: 'shared', version: '2.0.0' }, "export const v = '2.0.0'\n")
          await mk(
            leaf,
            { name: 'leaf', version: '1.0.0', dependencies: { shared: '1.0.0' } },
            "import { v } from 'shared'\nexport const leafShared = v\n",
          )
          await mk(
            parent,
            { name: 'parent', version: '1.0.0', dependencies: { shared: '2.0.0', leaf: '1.0.0' } },
            "import { v } from 'shared'\nimport { leafShared } from 'leaf'\nexport const res = v + '/' + leafShared\n",
          )
          await mk(
            cycA,
            { name: 'cyc-a', version: '1.0.0', dependencies: { 'cyc-b': '1.0.0' } },
            "import { b } from 'cyc-b'\nexport const a = () => 'a->' + b\n",
          )
          await mk(
            cycB,
            {
              name: 'cyc-b',
              version: '1.0.0',
              dependencies: { 'cyc-a': '1.0.0', 'cyc-a-alias': 'npm:cyc-a@1.0.0' },
            },
            "import * as a1 from 'cyc-a'\nimport * as a2 from 'cyc-a-alias'\nexport const b = 'ok'\nexport const same = () => a1 === a2\n",
          )
          await mk(engine1, { name: 'engine', version: '1.0.0' }, "export const ev = '1'\n")
          await mk(
            engine2,
            { name: 'engine', version: '2.0.0', dependencies: { engine: '1.0.0' } },
            "import { ev } from 'engine'\nexport const compat = '2/' + ev\n",
          )

          await symlink(s1, join(pnpm, 'leaf@1.0.0/node_modules/shared'), 'dir')
          await symlink(s2, join(pnpm, 'parent@1.0.0/node_modules/shared'), 'dir')
          await symlink(leaf, join(pnpm, 'parent@1.0.0/node_modules/leaf'), 'dir')
          await symlink(cycB, join(pnpm, 'cyc-a@1.0.0/node_modules/cyc-b'), 'dir')
          await symlink(cycA, join(pnpm, 'cyc-b@1.0.0/node_modules/cyc-a'), 'dir')
          await symlink(cycA, join(pnpm, 'cyc-b@1.0.0/node_modules/cyc-a-alias'), 'dir')

          await symlink(parent, join(worktree, 'node_modules/parent'), 'dir')
          await symlink(s1, join(worktree, 'node_modules/shared'), 'dir')
          await symlink(cycA, join(worktree, 'node_modules/cyc-a'), 'dir')
          await symlink(cycB, join(worktree, 'node_modules/cyc-b'), 'dir')

          await writeFile(
            join(worktree, 'package.json'),
            JSON.stringify({
              type: 'module',
              dependencies: {
                parent: '1.0.0',
                shared: '1.0.0',
                'cyc-a': '1.0.0',
                'cyc-b': '1.0.0',
                'engine-compat': 'npm:engine@2.0.0',
              },
              optionalDependencies: { 'opt-missing': '1.0.0' },
              peerDependencies: { 'opt-peer': '1.0.0' },
              peerDependenciesMeta: { 'opt-peer': { optional: true } },
            }),
          )
          await mkdir(out, { recursive: true })
          await writeFile(
            join(out, 'entry.mjs'),
            [
              "import { v as rootShared } from 'shared'",
              "import { res as parentRes } from 'parent'",
              "import { a } from 'cyc-a'",
              "import { same } from 'cyc-b'",
              "import { compat } from 'engine-compat'",
              'export const summary = { rootShared, parentRes, cyc: a(), aliasSame: same(), compat }',
            ].join('\n'),
          )

          await stageRuntimeDeps(worktree, out)
          await rm(worktree, { recursive: true, force: true })
          await rename(out, moved)

          const mod = (await import(pathToFileURL(join(moved, 'entry.mjs')).href)) as {
            summary: {
              rootShared: string
              parentRes: string
              cyc: string
              aliasSame: boolean
              compat: string
            }
          }
          assert.deepEqual(mod.summary, {
            rootShared: '1.0.0',
            parentRes: '2.0.0/1.0.0',
            cyc: 'a->ok',
            aliasSame: true,
            compat: '2/1',
          })

          const bad = h.path('worktrees/missing-peer-and-dep')
          await mkdir(bad, { recursive: true })
          await writeFile(
            join(bad, 'package.json'),
            JSON.stringify({
              dependencies: { 'missing-both': '1.0.0' },
              peerDependencies: { 'missing-both': '1.0.0' },
              peerDependenciesMeta: { 'missing-both': { optional: true } },
            }),
          )
          await assert.rejects(
            stageRuntimeDeps(bad, h.path('.local/share/sideby-dev/.stage-bad')),
            /missing runtime dependency 'missing-both'/,
          )
        })
      },
    )
  })
})
