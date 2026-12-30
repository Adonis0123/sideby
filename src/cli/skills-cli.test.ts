// ADR-0106, spec §3.49: `sideby skills` in a fake HOME, in process: `sideby config set skillScopes` checks and writes
// the list, and `sideby skills --dir` says what a session in a folder hides, in the shape its JSON Schema promises.
// ADR-0107, spec §3.50: the same for config `repoSkills`.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { it } from 'node:test'
import { Value } from 'typebox/value'
import { diffSnapshots, snapshot, withFakeHome } from '../../testing/index.ts'
import { seedSkills, skillText } from '../families/shared/skill-test-helpers.ts'
import { createRuntime } from '../runtime.ts'
import { runMain } from './cli-test-helpers.ts'
import { OUTPUT_SCHEMAS } from './json-schemas.ts'

interface WorkflowJson {
  workflow?: string
  workflows: { id: string }[]
  current?: string
  previous?: string
  flow?: unknown
  problems: string[]
}

it('sideby skills workflow previews, saves only its config key, and falls back where the choice holds nothing', async () => {
  await withFakeHome(async (h) => {
    await seedSkills(h, [
      ['.claude/skills', 'grill-me'],
      ['.claude/skills', 'writing-plans'],
      ['.claude/skills', 'code-review'],
      ['app/.claude/skills', 'draft'],
    ])
    const flow = (skill: string) => [
      { branch: 'A', steps: [{ step: 1, nodes: [{ label: 'Go', skills: [skill] }] }] },
    ]
    const hints = JSON.stringify({ schemaVersion: 1, skills: {}, flow: flow('grill-me') })
    await h.write('.config/sideby/skill-hints.json', hints)
    await h.write(
      '.config/sideby/workflows/article.json',
      JSON.stringify({ schemaVersion: 1, name: 'Write an article', flow: flow('draft') }),
    )
    await h.write('.config/sideby/workflows/broken.json', '{ no')
    await h.write(
      '.config/sideby/workflows/mine.json',
      JSON.stringify({ schemaVersion: 1, flow: flow('gone') }),
    )
    await h.write('.config/sideby/config.json', JSON.stringify({ panel: { language: 'zh' } }))
    const run = async (...args: string[]) => {
      const r = await runMain(['skills', ...args, '--json'], { env: h.env, cwd: h.path('app') })
      return { code: r.code, json: JSON.parse(r.out) as WorkflowJson }
    }
    const before = await snapshot(h.home)
    const shown = await run('workflow')
    assert.ok(Value.Check(OUTPUT_SCHEMAS['skills-workflow']!, shown.json))
    assert.deepEqual(
      shown.json.workflows.map((w) => w.id),
      ['mine', 'article', 'common'],
    )
    assert.equal(shown.json.current, 'mine')
    assert.equal((await run('workflow', 'article')).code, 10)
    assert.equal((await run('workflow', 'nope', '--yes')).code, 1)
    assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])

    const saved = await run('workflow', 'article', '--yes')
    assert.deepEqual([saved.code, saved.json.current, saved.json.previous], [0, 'article', 'auto'])
    const config = JSON.parse(await readFile(h.path('.config/sideby/config.json'), 'utf8'))
    assert.deepEqual([config.skillWorkflow, config.panel], ['article', { language: 'zh' }])
    const list = (await run('list')).json
    assert.ok(Value.Check(OUTPUT_SCHEMAS['skills-list']!, list))
    assert.deepEqual([list.workflow, list.flow], ['article', flow('draft')])
    assert.match(list.problems.join(), /broken\.json is not used: it is not valid JSON/)
    assert.equal((await run('list', '--dir', h.home)).json.workflow, 'mine')

    const rt = await createRuntime({ env: h.env })
    await rt.skillWorkflow({ dir: h.home, id: 'common', apply: true })
    await assert.rejects(
      rt.skillWorkflow({ dir: h.home, id: 'article', apply: true }),
      /no workflow "article"/,
    )
    const back = await rt.skillWorkflow({ dir: h.home, id: 'article', apply: true, restore: true })
    assert.deepEqual([back.chosen, back.current], ['article', 'mine'])

    await run('workflow', 'auto', '--yes')
    assert.equal(
      JSON.parse(await readFile(h.path('.config/sideby/config.json'), 'utf8')).skillWorkflow,
      undefined,
    )
  })
})

it('sideby skills manual previews, saves only its config key, and puts the file back byte for byte', async () => {
  await withFakeHome(async (h) => {
    await seedSkills(h, [
      ['.claude/skills', 'deploy'],
      ['.codex/skills', 'deploy'],
    ])
    await h.write('.claude/skills/own/SKILL.md', skillText('own', 'disable-model-invocation: true\n'))
    await h.write('.claude/skills/hidden/SKILL.md', skillText('hidden', 'user-invocable: false\n'))
    const file = '.config/sideby/config.json'
    const text = `${JSON.stringify({ panel: { language: 'zh' } }, null, 2)}\n`
    await h.write(file, text)
    const run = async (...args: string[]) => {
      const r = await runMain(['skills', 'manual', ...args, '--json'], { env: h.env, cwd: h.path('app') })
      const json = JSON.parse(r.out || r.err) as Record<string, unknown>
      if (r.out && !json.error) assert.ok(Value.Check(OUTPUT_SCHEMAS['skills-manual']!, json))
      return { code: r.code, json }
    }
    const own = { name: 'own', manualBy: 'own', hides: { claude: true } }

    const before = await snapshot(h.home)
    const plan = await run('/deploy')
    assert.deepEqual([plan.code, plan.json.changes, plan.json.chosen], [10, ['deploy'], []])
    const then = (claude: boolean) => [{ name: 'deploy', hides: { claude, codex: false } }]
    assert.deepEqual(plan.json.changesInfo, then(true))
    for (const [args, code] of [
      [['nope', '--yes'], 'not-found'],
      [['own', '--off', '--yes'], 'manual-own'],
      [['deploy', 'hidden', '--yes'], 'ai-only'],
    ] as const) {
      const r = await run(...args)
      assert.deepEqual([r.code, r.json.code], [1, code])
    }
    assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])

    assert.equal((await run('deploy', '--yes')).code, 0)
    const status = async (...a: string[]) =>
      (await runMain(['skills', ...a], { env: h.env, cwd: h.path('app') })).out
    const st = JSON.parse(await status('--json'))
    // WHY: as a type guard the check would narrow `st` to a type without the fields read below.
    const fits: boolean = Value.Check(OUTPUT_SCHEMAS.skills!, st)
    assert.ok(fits)
    assert.deepEqual(
      [st.manualSkills, st.dir.manual, st.dir.overrides, st.dir.codexOff],
      [['deploy'], ['deploy'], { deploy: 'user-invocable-only' }, []],
    )
    assert.match(await status(), /^Only when you call it: deploy\n/)
    const saved = JSON.parse(await readFile(h.path(file), 'utf8'))
    assert.deepEqual(saved, { panel: { language: 'zh' }, manualSkills: ['deploy'] })
    const shown = (await run()).json.skills as { name: string }[]
    assert.deepEqual(
      shown.sort((a, b) => (a.name < b.name ? -1 : 1)),
      [{ name: 'deploy', manualBy: 'user', hides: { claude: true, codex: false } }, own],
    )
    const back = await run('deploy', '--off', '--yes')
    assert.deepEqual([back.code, back.json.changesInfo], [0, then(false)])
    assert.equal(await readFile(h.path(file), 'utf8'), text)
  })
})
