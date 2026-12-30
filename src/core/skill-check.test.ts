import assert from 'node:assert/strict'
import { mkdir, symlink } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'

const skill = (version?: string) =>
  `---\nname: sideby\ndescription: test\n${version ? `metadata:\n  version: "${version}"\n` : ''}---\n\n# sideby\n`

async function claudeMain(h: FakeHome) {
  await h.write('.claude/settings.json', '{}\n')
}

describe('doctor and the installed skill', () => {
  it('gives each family its own view, and keeps the saved warning when doctor then checks one account', async () => {
    await withFakeHome(async (h) => {
      await claudeMain(h)
      await h.write('.codex/config.toml', 'model = "m"\n')
      await h.write('.codex/AGENTS.md', '# rules\n')
      await h.write('.agents/skills/sideby/SKILL.md', skill('0.0.1'))
      await mkdir(h.path('.claude/skills'), { recursive: true })
      await symlink(h.path('.agents/skills/sideby'), h.path('.claude/skills/sideby'))
      const rt = await createRuntime({ env: h.env })
      const owners = async (target?: string) =>
        (await rt.doctor({ persist: false, ...(target ? { target } : {}) })).general
          .filter((f) => f.code === 'skill.outdated')
          .map((f) => `${f.account} ${f.item}`)
      // Claude reads ~/.claude/skills (a link here), Codex reads ~/.agents/skills: one file, two Hosts.
      assert.deepEqual(await owners(), [
        'claude:main ~/.claude/skills/sideby/SKILL.md',
        'codex:main ~/.agents/skills/sideby/SKILL.md',
      ])
      assert.deepEqual(await owners('codex'), ['codex:main ~/.agents/skills/sideby/SKILL.md'], 'per family')
      assert.deepEqual(await owners('claude'), ['claude:main ~/.claude/skills/sideby/SKILL.md'], 'per family')
    })
    await withFakeHome(async (h) => {
      await claudeMain(h)
      await h.write('.claude/skills/sideby/SKILL.md', skill('0.0.1'))
      const rt = await createRuntime({ env: h.env })
      await rt.doctor()
      await rt.doctor({ target: 'claude:main' })
      const saved = (await rt.doctorHistory())?.general.claude?.findings.map((f) => f.code)
      assert.deepEqual(saved, ['skill.outdated'], 'saved warning')
    })
  })
})
