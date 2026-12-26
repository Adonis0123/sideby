// ADR-0135, spec §3.61: the skill list's pure parts (frontmatter, hint file) and what it reads.
import assert from 'node:assert/strict'
import { symlink } from 'node:fs/promises'
import { test } from 'node:test'
import { diffSnapshots, snapshot, withFakeHome } from '../../testing/index.ts'
import { seedSkills, skillText } from '../families/shared/skill-test-helpers.ts'
import { createRuntime } from '../runtime.ts'
import { guideOf, parseSkillFront, parseSkillHints, sayLine } from './skill-list.ts'

test('parseSkillFront reads plain, quoted, folded and continued values, and says when there is no header', () => {
  const front = (body: string) => parseSkillFront(`---\n${body}\n---\ntext`)
  assert.deepEqual(front('name: deploy\ndescription: Ship it. # later\ndisable-model-invocation: true'), {
    front: true,
    name: 'deploy',
    description: 'Ship it.',
    manual: true,
    aiOnly: false,
  })
  assert.equal(front('description: "Say \\"go\\": then # wait"').description, 'Say "go": then # wait')
  assert.equal(front("description: 'It''s ready'").description, "It's ready")
  assert.equal(front('description: >-\n  Two\n  lines\nname: x').description, 'Two lines')
  assert.equal(front('description: starts here\n  and goes on\nmetadata:\n  name: inner').name, undefined)
  assert.equal(front('description: starts here\n  and goes on').description, 'starts here and goes on')
  assert.equal(front('user-invocable: false').aiOnly, true)
  assert.equal(front(`description: ${'a'.repeat(900)}`).description?.length, 400)
  assert.equal(parseSkillFront('# no header\nname: x').front, false)
  assert.equal(parseSkillFront('---\nname: x\nnever closed').front, false)
})

test('parseSkillHints keeps the known keys and refuses another shape', () => {
  const ok = parseSkillHints(
    JSON.stringify({
      schemaVersion: 1,
      extra: true,
      skills: {
        deploy: { when: ' After\na merge ', say: 'deploy it', note: 3, installedAt: '2026-01-31', other: 1 },
        lint: {
          installedAt: 'yesterday',
          scene: ' Ship\nit ',
          moments: ['returned', 'later', 7, 'returned'],
        },
        plain: { scene: 5, moments: ['later'] },
        '../x': { when: 'no' },
      },
      flowIntro: ' Start\nhere ',
      flow: [
        7,
        {
          branch: 'Code',
          steps: [
            {
              step: 2,
              nodes: [{ label: 'Ship', scene: 'Ship it', skills: ['deploy', 'deploy', '../x', 4] }],
            },
            { step: 3, nodes: [{ skills: ['lint'] }, { label: 'Gone', skills: ['absent'] }, 'x'] },
          ],
        },
        { branch: 'Empty', steps: 'no' },
      ],
      scenes: [{ name: 'Ship it', skills: ['folder'], note: 5 }, { name: 'None', skills: [] }, null],
    }),
  )
  const found = new Map([
    ['deploy', 'deploy'],
    ['folder', 'called'],
  ])
  assert.deepEqual(guideOf(ok, found), {
    flowIntro: 'Start here',
    flow: [
      {
        branch: 'Code',
        steps: [{ step: 2, nodes: [{ label: 'Ship', scene: 'Ship it', skills: ['deploy'] }] }],
      },
    ],
    scenes: [{ name: 'Ship it', skills: ['called'] }],
  })
  const odd = parseSkillHints(
    '{"schemaVersion":1,"skills":{"a":{"when":"x"}},"flow":{"branch":1},"scenes":"no","flowIntro":[]}',
  )
  assert.deepEqual([odd.state, odd.skills.size, guideOf(odd, found)], ['read', 1, {}])
  assert.equal(ok.state, 'read')
  assert.deepEqual(
    [...ok.skills],
    [
      ['deploy', { when: 'After a merge', say: 'deploy it', installedAt: '2026-01-31' }],
      ['lint', { scene: 'Ship it', moments: ['returned'] }],
      ['plain', {}],
    ],
  )
  for (const bad of ['{', '[]', '{"skills":{}}', '{"schemaVersion":2,"skills":{}}', '{"schemaVersion":1}'])
    assert.equal(parseSkillHints(bad).state, 'invalid', bad)
})

test('sayLine writes the example with the call of each Host, however the file named the skill', () => {
  assert.equal(sayLine('$lint', 'lint', '/lint the api folder'), '$lint the api folder')
  assert.equal(sayLine('/skill:lint', 'lint', 'lint'), '/skill:lint')
  assert.equal(sayLine('/lint', 'lint', 'linting is slow'), '/lint linting is slow')
  assert.equal(sayLine('/lint', 'lint', '“Is the code tidy?”', true), 'Is the code tidy?')
  assert.equal(sayLine('$lint', 'lint', '/lint the api', true), '$lint the api')
})

test('one row per skill, its hint from the file or the description, and nothing is written', async () => {
  await withFakeHome(async (h) => {
    await seedSkills(h, [
      ['.agents/skills', 'deploy'],
      ['.agents/skills', 'lint'],
      ['.codex/skills', 'sql'],
    ])
    await h.write('.agents/skills/broken/SKILL.md', 'no header\n')
    await h.write('.agents/skills/folder/SKILL.md', skillText('called'))
    await h.mkdir('.agents/skills/not-a-skill')
    await h.mkdir('.claude/skills')
    for (const n of ['deploy', 'broken'])
      await symlink(h.path('.agents/skills', n), h.path('.claude/skills', n))
    await h.write(
      '.config/sideby/skill-hints.json',
      JSON.stringify({
        schemaVersion: 1,
        skills: {
          deploy: { when: 'After a merge', installedAt: '2099-01-01' },
          folder: { say: 'by its folder' },
        },
      }),
    )
    const before = await snapshot(h.home)
    const rt = await createRuntime({ env: h.env })
    const all = await rt.skillList({ dir: h.path('app') })
    assert.equal(all.skills[0]?.name, 'deploy')
    const row = (name: string) => all.skills.find((s) => s.name === name)
    assert.equal(row('deploy')?.hint, 'After a merge')
    assert.deepEqual(row('deploy')?.origins, ['~/.claude/skills/deploy', '~/.agents/skills/deploy'])
    assert.equal(row('lint')?.hint, 'marker lint')
    assert.equal(row('called')?.say, 'by its folder')
    assert.equal(row('broken')?.hint, undefined)
    assert.deepEqual(row('broken')?.families.codex, { state: 'missing', why: 'header' })
    assert.equal(row('broken')?.families.claude?.invocation, '/broken')
    assert.deepEqual(row('sql')?.families.claude, { state: 'missing', why: 'folders' })
    assert.equal(row('not-a-skill'), undefined)
    assert.equal(all.problems.length, 1)

    const claude = await rt.skillList({ dir: h.path('app'), family: 'claude' })
    assert.deepEqual(claude.skills.map((s) => s.name).sort(), ['broken', 'deploy'])
    assert.equal(claude.elsewhere, 3)
    assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])

    await h.write('.config/sideby/skill-hints.json', '{ not json')
    const bad = await rt.skillList({ dir: h.path('app') })
    assert.equal(bad.hintFile.state, 'invalid')
    assert.equal(bad.skills.find((s) => s.name === 'deploy')?.hint, 'marker deploy')
    assert.match(bad.problems.join('\n'), /skill-hints\.json is not used: it is not valid JSON/)
  })
})

test('a skill sideby lists less in the folder is marked for Claude Code and Codex, not dropped', async () => {
  await withFakeHome(async (h) => {
    await seedSkills(h, [
      ['app/.claude/skills', 'kept'],
      ['app/.claude/skills', 'later'],
      ['app/.claude/skills', 'x'],
      ['app/.agents/skills', 'x'],
      ['.claude/skills', 'work'],
      ['.codex/skills', 'work'],
    ])
    for (const n of ['.git/HEAD', '.git/config']) await h.write(`app/${n}`, '')
    await h.mkdir('app/.git/objects')
    await h.mkdir('app/.git/refs')
    await h.write(
      '.config/sideby/config.json',
      JSON.stringify({
        skillScopes: [{ name: 'work', paths: ['~/work'], skills: ['work'] }],
        repoSkills: [{ root: '~/app', keep: ['kept', 'x'], collapse: { x: 'name-only' } }],
        manualSkills: ['work', 'called', 'x'],
      }),
    )
    for (const d of ['.claude', '.codex']) await h.write(`${d}/skills/folder/SKILL.md`, skillText('called'))
    const rt = await createRuntime({ env: h.env })
    const of = async (family: string) =>
      Object.fromEntries(
        (await rt.skillList({ dir: h.path('app'), family })).skills.map((s) => [s.name, s.families[family]]),
      )
    assert.deepEqual(await of('claude'), {
      kept: { state: 'listed', invocation: '/kept' },
      later: { state: 'on-demand', why: 'repo', invocation: '/later' },
      work: { state: 'off', why: 'scope', hides: true },
      called: { state: 'on-demand', why: 'manual', invocation: '/called', hides: true },
      x: { state: 'on-demand', why: 'manual', invocation: '/x', hides: true },
    })
    assert.deepEqual(await of('codex'), {
      work: { state: 'off', why: 'scope', hides: true },
      called: { state: 'listed', invocation: '$called', hides: false },
      x: { state: 'off', why: 'repo', hides: true },
    })
    const back = await rt.skillManual({ dir: h.path('app'), names: ['x'], off: true })
    assert.equal(back.changesInfo?.[0]?.hides.codex, true)
    assert.equal(back.changesInfo?.[0]?.hides.claude, false)
  })
})
