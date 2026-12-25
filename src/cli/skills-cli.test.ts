// ADR-0106, spec §3.49: `sideby skills` in a fake HOME, in process: `sideby config set skillScopes` checks and writes
// the list, and `sideby skills --dir` says what a session in a folder hides, in the shape its JSON Schema promises.
// ADR-0107, spec §3.50: the same for config `repoSkills`.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { Value } from 'typebox/value'
import { withFakeHome } from '../../testing/index.ts'
import { seedSkills } from '../families/shared/skill-test-helpers.ts'
import { runMain } from './cli-test-helpers.ts'
import { OUTPUT_SCHEMAS } from './json-schemas.ts'

describe('sideby skills', () => {
  it('sets the scopes through config and shows what a folder hides', async () => {
    await withFakeHome(async (h) => {
      await h.write('.claude/settings.json', '{}\n')
      await h.mkdir('work/api/.git')
      await h.mkdir('own/app/.git')
      const run = (args: string[]) => runMain(args, { env: h.env, cwd: h.home })
      const scopes = [{ name: 'work', paths: ['~/work'], skills: ['tickets', 'deploy'] }]
      const bad = await run([
        'config',
        'set',
        'skillScopes',
        JSON.stringify([{ ...scopes[0], paths: ['work'] }]),
        '--yes',
      ])
      assert.notEqual(bad.code, 0)
      assert.equal((await run(['config', 'set', 'skillScopes', JSON.stringify(scopes), '--yes'])).code, 0)
      const own = await run(['skills', '--dir', h.path('own/app'), '--json'])
      assert.equal(own.code, 0)
      const data: unknown = JSON.parse(own.out)
      assert.ok(
        Value.Check(OUTPUT_SCHEMAS.skills!, data),
        JSON.stringify([...Value.Errors(OUTPUT_SCHEMAS.skills!, data)]),
      )
      assert.deepEqual((data as { dir: unknown }).dir, {
        path: '~/own/app',
        project: '~/own/app',
        hidden: ['deploy', 'tickets'],
        scopes: ['work'],
        overrides: { deploy: 'off', tickets: 'off' },
        codexOff: ['deploy', 'tickets'],
        hosts: [
          {
            family: 'claude',
            via: 'session',
            between: ['user-invocable-only', 'name-only'],
            modes: { deploy: 'off', tickets: 'off' },
          },
          { family: 'codex', via: 'session', between: [], modes: { deploy: 'off', tickets: 'off' } },
          { family: 'agy', via: 'repo-file', between: [], modes: {} },
        ],
      })
      const work = JSON.parse((await run(['skills', '--dir', h.path('work/api'), '--json'])).out) as {
        dir: { hidden: string[]; why?: string }
      }
      assert.deepEqual(work.dir.hidden, [])
      assert.match(work.dir.why ?? '', /inside the scopes/)
      // ADR-0107: each repoSkills root with what it keeps and lists on demand, and the folder's own on-demand list.
      for (const n of ['deploy', 'review']) await h.mkdir(`work/api/.claude/skills/${n}`)
      // ADR-0108: its collapse list as written, and what Claude Code and Codex get there.
      const collapse = { deploy: 'name-only', mine: 'name-only' }
      const repo = [{ root: '~/work/api', keep: ['deploy'], collapse }]
      assert.equal((await run(['config', 'set', 'repoSkills', JSON.stringify(repo), '--yes'])).code, 0)
      const layered: unknown = JSON.parse((await run(['skills', '--dir', h.path('work/api'), '--json'])).out)
      assert.ok(Value.Check(OUTPUT_SCHEMAS.skills!, layered))
      const l = layered as {
        repoSkills: unknown
        dir: { repo?: unknown; overrides: unknown; codexOff: unknown }
      }
      assert.deepEqual(l.repoSkills, [
        {
          root: '~/work/api',
          others: 'user-invocable-only',
          kept: 1,
          onDemand: ['review'],
          collapse,
          keptCollapsed: 1,
        },
      ])
      assert.deepEqual(l.dir.repo, {
        root: '~/work/api',
        checkout: '~/work/api',
        others: 'user-invocable-only',
        onDemand: ['review'],
        collapse,
      })
      assert.deepEqual(l.dir.overrides, {
        deploy: 'name-only',
        mine: 'name-only',
        review: 'user-invocable-only',
      })
      assert.deepEqual(l.dir.codexOff, ['deploy', 'review'])
    })
  })
})

it('sideby skills list prints what one tool loads, fits its schema, and says what to do when there is none', async () => {
  await withFakeHome(async (h) => {
    const run = (args: string[]) => runMain(args, { env: h.env, cwd: h.home })
    const none = await run(['skills', 'list', '--dir', h.home])
    assert.equal(none.code, 0)
    assert.match(
      none.out,
      /No skills found for ~\.\nLooked in: .*~\/\.agents\/skills.*\nA skill is a folder/s,
    )
    await seedSkills(h, [
      ['.codex/skills', 'sql'],
      ['.claude/skills', 'review'],
    ])
    const codex = await run(['skills', 'list', '--dir', h.path('app'), '--family', 'codex'])
    assert.match(codex.out, /^\$sql .*\n {2}marker sql\nAnd 1 skill only in folders other tools read\./)
    const all: unknown = JSON.parse((await run(['skills', 'list', '--dir', h.path('app'), '--json'])).out)
    assert.ok(Value.Check(OUTPUT_SCHEMAS['skills-list']!, all))
    const wrong = await run(['skills', 'list', '--family', 'nope', '--json'])
    assert.equal(wrong.code, 1)
    assert.match(wrong.out, /unknown family/)
  })
})
