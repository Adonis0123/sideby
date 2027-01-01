// ADR-0135, spec §3.61: the skill list's pure parts (frontmatter, hint file) and what it reads.
import assert from 'node:assert/strict'
import { symlink } from 'node:fs/promises'
import { test } from 'node:test'
import { diffSnapshots, snapshot, withFakeHome } from '../../testing/index.ts'
import { seedSkills, skillText } from '../families/shared/skill-test-helpers.ts'
import { createRuntime } from '../runtime.ts'
import { typedSkill } from './skill-send.ts'

test('one row per skill, its hint from the file or the description, and nothing is written', async () => {
  await withFakeHome(async (h) => {
    await seedSkills(h, [
      ['.agents/skills', 'deploy'],
      ['.agents/skills', 'lint'],
      ['.codex/skills', 'sql'],
    ])
    await h.write('.agents/skills/broken/SKILL.md', 'no header\n')
    await h.write('.agents/skills/folder/SKILL.md', skillText('called'))
    await h.write(
      '.agents/skills/manual-own/SKILL.md',
      skillText('manual-own', 'disable-model-invocation: true\n'),
    )
    await h.write('.gemini/antigravity-cli/settings.json', '{}\n')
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
    assert.equal(row('manual-own')?.manualBy, 'own')
    assert.equal(row('manual-own')?.families.agy?.hides, true)
    assert.equal(row('manual-own')?.families.codex?.hides, false)
    assert.equal(row('broken')?.hint, undefined)
    assert.deepEqual(row('broken')?.families.codex, { state: 'missing', why: 'header' })
    assert.equal(row('broken')?.families.claude?.invocation, '/broken')
    assert.deepEqual(row('sql')?.families.claude, { state: 'missing', why: 'folders' })
    assert.equal(row('not-a-skill'), undefined)
    assert.equal(all.problems.length, 1)

    const claude = await rt.skillList({ dir: h.path('app'), family: 'claude' })
    assert.deepEqual(claude.skills.map((s) => s.name).sort(), ['broken', 'deploy'])
    assert.equal(claude.elsewhere, 4)
    assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])

    await h.write('.config/sideby/skill-hints.json', '{ not json')
    const bad = await rt.skillList({ dir: h.path('app') })
    assert.equal(bad.hintFile.state, 'invalid')
    assert.equal(bad.skills.find((s) => s.name === 'deploy')?.hint, 'marker deploy')
    assert.match(bad.problems.join('\n'), /skill-hints\.json is not used: it is not valid JSON/)

    const terminal = 'term_deploy'
    const screen = { source: 'screen', tail: ['› Ask Codex to do anything', '  model · ~/app'] }
    const installed = await snapshot(h.path('.agents'))
    const account = await snapshot(h.path('.codex'))
    const add = () =>
      rt
        .skillAdd({ family: 'codex', name: 'deploy', cwd: h.path('app'), terminal, screen })
        .finally(() => typedSkill({ terminal, typed: false }))
    assert.deepEqual(await add(), { text: '$deploy ' }, 'the Claude link is not a second Codex skill')
    await h.write('app/.codex/skills/release/SKILL.md', skillText('deploy'))
    assert.deepEqual(await add(), { text: '$deploy' }, 'a second Codex copy needs a choice immediately')
    await h.write('app/.codex/skills/release/SKILL.md', skillText('review'))
    assert.deepEqual(await add(), { text: '$deploy ' }, 'renaming a same-size header clears the ambiguity')
    assert.deepEqual(diffSnapshots(installed, await snapshot(h.path('.agents'))), [])
    assert.deepEqual(diffSnapshots(account, await snapshot(h.path('.codex'))), [])
  })
})
