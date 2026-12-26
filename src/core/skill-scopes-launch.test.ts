// ADR-0106, spec §3.49: Skill Scopes at Launch. A Claude Code or Codex session `rt.prepareLaunch` prepares in a git

// repository outside a scope's paths gets that scope's skills turned off (Claude through sideby's one `--settings`
// file, Codex through `-c skills.config` before `--`); every doubt leaves them visible. ADR-0107, spec §3.50: in a
// repository config `repoSkills` names, the skills the session's own checkout ships outside `keep` join the same part.
// ADR-0108, spec §3.51: so does an entry's `collapse`.
import assert from 'node:assert/strict'
import { readFile, symlink, unlink } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { inCase } from '../case-test-helpers.ts'
import { claudePlugin } from '../families/claude/index.ts'
import { codexPlugin } from '../families/codex/index.ts'
import { grokPlugin } from '../families/grok/index.ts'
import { createRuntime } from '../runtime.ts'
import { withClaudeSessionHooks } from './session-hooks.ts'

const builtins = [claudePlugin, codexPlugin, grokPlugin].map((plugin) => ({
  plugin,
  version: '0.1.0',
  description: '',
  defaultEnabled: true,
}))

const SCOPES = [
  { name: 'work', paths: ['~/work'], skills: ['deploy', 'tickets'] },
  { name: 'ops', paths: ['~/ops'], skills: ['tickets', 'alerts'] },
]

/** ADR-0106: `work/api` and `own/app` are git checkouts; `own/app-wt` is a linked worktree of `work/api`. */
async function setup(h: FakeHome, cwd: string, config: object = { skillScopes: SCOPES }) {
  for (const d of ['.claude', '.claude-work']) await h.write(`${d}/settings.json`, '{}\n')
  for (const d of ['.codex', '.codex-work', '.grok-work']) await h.write(`${d}/AGENTS.md`, '# rules\n')
  await h.mkdir('work/api/.git/worktrees/wt')
  await h.mkdir('own/app/.git')
  await h.mkdir('own/app-wt')
  await h.mkdir('notes')
  await h.write('own/app-wt/.git', `gitdir: ${h.path('work/api/.git/worktrees/wt')}\n`)
  await h.write('work/api/.git/worktrees/wt/gitdir', `${h.path('own/app-wt/.git')}\n`)
  await h.write('work/api/.git/worktrees/wt/commondir', '../..\n')
  await h.write('.config/sideby/config.json', JSON.stringify(config))
  return createRuntime({ env: h.env, builtins, trust: { cwd: () => h.path(cwd), print: () => {} } })
}

async function settingsFiles(args: readonly string[]): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = []
  for (let i = 0; i < args.length; i++)
    if (args[i] === '--settings')
      out.push(JSON.parse(await readFile(args[i + 1]!, 'utf8')) as Record<string, unknown>)
  return out
}

const OFF = { alerts: 'off', deploy: 'off', tickets: 'off' }

describe('skill scopes at Launch', () => {
  it('turns off every scoped skill outside the scopes, headless or not, and keeps one wherever a scope that lists it holds the project', async () => {
    await inCase(
      'turns off every scoped skill in a Claude session outside the scopes, headless or not',
      async () => {
        await withFakeHome(async (h) => {
          const rt = await setup(h, 'own/app')
          for (const args of [[], ['-p', 'hi'], ['-cp', 'hi']]) {
            const p = await rt.prepareLaunch('claude:work', args, 'run')
            assert.deepEqual(await settingsFiles(p.args), [{ skillOverrides: OFF }], args.join(' '))
            assert.equal(p.args.filter((a) => a === '--settings').length, 1)
            assert.equal(p.notice, undefined)
          }
        })
      },
    )
    await inCase(
      'keeps a skill wherever any scope that lists it holds the project, a linked worktree by its main checkout',
      async () => {
        await withFakeHome(async (h) => {
          const work = await setup(h, 'work/api')
          assert.deepEqual(await settingsFiles((await work.prepareLaunch('claude:work', [], 'run')).args), [
            { skillOverrides: { alerts: 'off' } },
          ])
          const wt = await setup(h, 'own/app-wt')
          assert.deepEqual(await settingsFiles((await wt.prepareLaunch('claude:work', [], 'run')).args), [
            { skillOverrides: { alerts: 'off' } },
          ])
        })
      },
    )
  })

  it('passes nothing outside git, with no scopes, for a sign-in, another Family, unreadable skill folders or a resume handed to the Host', async () => {
    await inCase(
      'passes nothing outside git, with no scopes, for a sign-in or for another Family',
      async () => {
        for (const [what, cwd, config, ref, command] of [
          ['a folder outside any git repository', 'notes', { skillScopes: SCOPES }, 'claude:work', 'run'],
          ['no scopes set', 'own/app', {}, 'claude:work', 'run'],
          ['a sign-in', 'own/app', { skillScopes: SCOPES }, 'claude:work', 'login'],
          [
            'another Family (Grok Build has no per-session switch)',
            'own/app',
            { skillScopes: SCOPES },
            'grok:work',
            'run',
          ],
        ] as const)
          await withFakeHome(async (h) => {
            const rt = await setup(h, cwd, config)
            const p = await rt.prepareLaunch(ref, [], command)
            assert.deepEqual(await settingsFiles(p.args), [], what)
            assert.equal(p.args.join(' ').includes('skills.config'), false, what)
          })
      },
    )
    await inCase(
      'adds nothing where the skill folders cannot be read, outside git or on a resume handed to the Host',
      async () => {
        await withFakeHome(async (h) => {
          const config = {
            repoSkills: [
              { root: '~/work/api', keep: [] },
              { root: '~/notes', keep: [] },
            ],
          }
          const rt = await setup(h, 'work/api', config)
          await ship(h, 'work/api/.agents/skills', ['review'])
          await h.mkdir('work/api/.claude')
          await symlink(h.path('work/api/.claude/skills'), h.path('work/api/.claude/skills'))
          assert.deepEqual(await settingsFiles((await rt.prepareLaunch('claude:work', [], 'run')).args), [])
          await unlink(h.path('work/api/.claude/skills'))
          assert.deepEqual(await settingsFiles((await rt.prepareLaunch('claude:work', [], 'run')).args), [
            { skillOverrides: { review: 'user-invocable-only' } },
          ])
          assert.equal(
            (await settingsFiles((await rt.resumeLaunch('claude', [])).launch.args))[0]?.skillOverrides,
            undefined,
          )
          const own = await rt.prepareLaunch('claude:work', ['--settings', h.path('mine.json')], 'run')
          assert.match(own.notice ?? '', /also lists the 1 on-demand skill of this repository/)
          const notes = await setup(h, 'notes', config)
          await ship(h, 'notes/.claude/skills', ['review'])
          assert.deepEqual(
            await settingsFiles((await notes.prepareLaunch('claude:work', [], 'run')).args),
            [],
          )
        })
      },
    )
  })

  it("goes into the one --settings file with the session hooks (Claude) or one -c skills.config before `--` (Codex), never a second one next to the user's own", async () => {
    await inCase(
      'goes into the one --settings file with the session hooks, and Auto Handoff carries it along',
      async () => {
        await withFakeHome(async (h) => {
          const rt = await setup(h, 'own/app', { skillScopes: SCOPES, unattended: {} })
          const p = await rt.prepareLaunch('claude:work', [], 'run')
          const [file] = await settingsFiles(p.args)
          assert.equal(p.args.filter((a) => a === '--settings').length, 1)
          assert.deepEqual(file?.skillOverrides, OFF)
          assert.ok(file?.hooks)
          const merged = await withClaudeSessionHooks(
            ['--settings', h.path('handoff.json')],
            p.sessionHookArgs!,
          )
          assert.deepEqual((await settingsFiles(merged))[0]?.skillOverrides, OFF)
          // ADR-0106: a resume sideby hands to the Host unchanged skips `rt.prepareLaunch`, so it keeps every skill.
          const resumed = (await rt.resumeLaunch('claude', [])).launch
          assert.equal((await settingsFiles(resumed.args))[0]?.skillOverrides, undefined)
        })
      },
    )
    await inCase("adds no second --settings next to the user's own, and says so once", async () => {
      await withFakeHome(async (h) => {
        const rt = await setup(h, 'own/app')
        const own = h.path('mine.json')
        const p = await rt.prepareLaunch('claude:work', ['--settings', own], 'run')
        assert.deepEqual(
          p.args.filter((a, i) => a === '--settings' || p.args[i - 1] === '--settings'),
          ['--settings', own],
        )
        assert.equal(p.notice?.match(/also shows the 3 skills your skill scopes keep/g)?.length, 1)
      })
    })
    await inCase('gives Codex one -c skills.config before `--`, judged in the folder -C names', async () => {
      await withFakeHome(async (h) => {
        const rt = await setup(h, 'own/app')
        const p = await rt.prepareLaunch('codex:work', ['exec', '--', 'hi'], 'run')
        const at = p.args.indexOf(
          'skills.config=[{name="alerts",enabled=false},{name="deploy",enabled=false},{name="tickets",enabled=false}]',
        )
        assert.ok(at > 0 && p.args[at - 1] === '-c' && at < p.args.indexOf('--'), p.args.join(' '))
        assert.deepEqual(p.sessionHookArgs, p.args.slice(at - 1, at + 1))
        const inWork = await rt.prepareLaunch('codex:work', ['exec', '-C', h.path('work/api'), 'hi'], 'run')
        assert.ok(
          inWork.args.includes('skills.config=[{name="alerts",enabled=false}]'),
          inWork.args.join(' '),
        )
        const own = await rt.prepareLaunch('codex:work', ['-c', 'skills.config=[]', 'exec', 'hi'], 'run')
        assert.equal(own.args.filter((a) => a.startsWith('skills.config')).length, 1)
        assert.match(own.notice ?? '', /`-c skills.config` is already given/)
      })
    })
  })

  const ship = async (h: FakeHome, dir: string, names: string[]) => {
    for (const n of names) await h.mkdir(`${dir}/${n}`)
  }

  it("lists the repository's skills outside keep at its mode, from the session's own checkout, joined with Skill Scopes, a scope's off winning", async () => {
    await inCase(
      "lists the repository's skills outside keep at its mode, from the session's own checkout",
      async () => {
        await withFakeHome(async (h) => {
          const repo = [{ root: '~/work/api', keep: ['deploy'], others: 'name-only' }]
          const rt = await setup(h, 'work/api/src', { repoSkills: repo })
          await h.mkdir('work/api/src')
          await ship(h, 'work/api/.claude/skills', ['deploy', 'review'])
          await ship(h, 'work/api/.agents/skills', ['deploy', 'qa'])
          await h.write('work/api/.claude/skills/README.md', 'not a skill\n')
          await h.mkdir('shared/linked')
          await symlink(h.path('shared/linked'), h.path('work/api/.agents/skills/linked'))
          await ship(h, 'own/app-wt/.claude/skills', ['wt-only'])
          assert.deepEqual(await settingsFiles((await rt.prepareLaunch('claude:work', [], 'run')).args), [
            { skillOverrides: { linked: 'name-only', qa: 'name-only', review: 'name-only' } },
          ])
          const wt = await setup(h, 'own/app-wt', { repoSkills: [{ root: '~/work/api', keep: [] }] })
          assert.deepEqual(await settingsFiles((await wt.prepareLaunch('claude:work', [], 'run')).args), [
            { skillOverrides: { 'wt-only': 'user-invocable-only' } },
          ])
          const other = await setup(h, 'own/app', { repoSkills: repo })
          assert.deepEqual(
            await settingsFiles((await other.prepareLaunch('claude:work', [], 'run')).args),
            [],
          )
        })
      },
    )
    await inCase("joins Skill Scopes in one --settings and one -c, a scope's off winning", async () => {
      await withFakeHome(async (h) => {
        const rt = await setup(h, 'own/app', {
          skillScopes: SCOPES,
          repoSkills: [{ root: '~/own/app', keep: ['kept'] }],
        })
        await ship(h, 'own/app/.claude/skills', ['alerts', 'kept', 'notes'])
        const p = await rt.prepareLaunch('claude:work', [], 'run')
        assert.equal(p.args.filter((a) => a === '--settings').length, 1)
        assert.deepEqual(await settingsFiles(p.args), [
          { skillOverrides: { alerts: 'off', deploy: 'off', notes: 'user-invocable-only', tickets: 'off' } },
        ])
        const c = await rt.prepareLaunch('codex:work', ['exec', 'hi'], 'run')
        assert.deepEqual(c.sessionHookArgs, [
          '-c',
          'skills.config=[{name="alerts",enabled=false},{name="deploy",enabled=false},{name="notes",enabled=false},{name="tickets",enabled=false}]',
        ])
      })
    })
  })

  // ADR-0108: an entry's collapse list names any skill at its own mode, over `keep`, the strictest mode winning;
  // Codex keeps listing a name-only skill the checkout does not ship.
  it('collapses any skill at its own mode, the strictest winning, and Codex keeps name-only skills of its own', async () => {
    await withFakeHome(async (h) => {
      const collapse = { alerts: 'name-only', kept: 'user-invocable-only', mine: 'name-only' }
      const rt = await setup(h, 'own/app', {
        skillScopes: SCOPES,
        repoSkills: [
          {
            root: '~/own/app',
            keep: ['kept', 'pinned'],
            others: 'name-only',
            collapse: { ...collapse, notes: 'off', pinned: 'name-only', theirs: 'off' },
          },
        ],
      })
      await ship(h, 'own/app/.claude/skills', ['alerts', 'kept', 'notes', 'pinned'])
      assert.deepEqual(await settingsFiles((await rt.prepareLaunch('claude:work', [], 'run')).args), [
        {
          skillOverrides: {
            alerts: 'off',
            deploy: 'off',
            kept: 'user-invocable-only',
            mine: 'name-only',
            notes: 'off',
            pinned: 'name-only',
            theirs: 'off',
            tickets: 'off',
          },
        },
      ])
      const c = await rt.prepareLaunch('codex:work', ['exec', 'hi'], 'run')
      const off = ['alerts', 'deploy', 'kept', 'notes', 'pinned', 'theirs', 'tickets']
      assert.deepEqual(c.sessionHookArgs, [
        '-c',
        `skills.config=[${off.map((k) => `{name="${k}",enabled=false}`).join(',')}]`,
      ])
      const own = await rt.prepareLaunch('claude:work', ['--settings', h.path('mine.json')], 'run')
      assert.match(own.notice ?? '', /also lists the 6 skills this repository's collapse list names/)
      const mineOnly = await setup(h, 'own/app', {
        repoSkills: [{ root: '~/own/app', keep: ['kept'], collapse }],
      })
      const cm = await mineOnly.prepareLaunch('codex:work', ['exec', 'hi'], 'run')
      assert.deepEqual(cm.sessionHookArgs, [
        '-c',
        'skills.config=[{name="alerts",enabled=false},{name="kept",enabled=false},{name="notes",enabled=false},{name="pinned",enabled=false}]',
      ])
      const bare = await setup(h, 'work/api', {
        repoSkills: [{ root: '~/work/api', keep: [], collapse: { mine: 'name-only' } }],
      })
      assert.deepEqual(await settingsFiles((await bare.prepareLaunch('claude:work', [], 'run')).args), [
        { skillOverrides: { mine: 'name-only' } },
      ])
      assert.equal((await bare.prepareLaunch('codex:work', ['exec', 'hi'], 'run')).sessionHookArgs, undefined)
    })
  })

  // ADR-0143: Codex has no way to hide a skill and keep `$name`, so a manual skill alone changes nothing there.
  it('hides manual skills from the AI in Claude Code in every folder, by folder name, and leaves Codex as it is', async () => {
    await withFakeHome(async (h) => {
      const md = (name: string) => `---\nname: ${name}\ndescription: x\n---\n`
      const seed = async () => {
        await h.write('.claude-work/skills/hand/SKILL.md', md('hand'))
        await h.write('.claude-work/skills/folder/SKILL.md', md('called'))
      }
      const manualSkills = ['hand', 'called', 'gone', 'deploy']
      const rt = await setup(h, 'notes', { manualSkills })
      await seed()
      const mine = { folder: 'user-invocable-only', hand: 'user-invocable-only' }
      for (const args of [[], ['-p', 'hi']])
        assert.deepEqual(await settingsFiles((await rt.prepareLaunch('claude:work', args, 'run')).args), [
          { skillOverrides: mine },
        ])
      assert.equal((await rt.prepareLaunch('codex:work', ['exec', 'hi'], 'run')).sessionHookArgs, undefined)
      const own = await rt.prepareLaunch('claude:work', ['--settings', h.path('mine.json')], 'run')
      assert.match(own.notice ?? '', /the AI also sees the 2 skills you keep for your own calls/)

      const scoped = await setup(h, 'own/app', {
        manualSkills,
        skillScopes: [{ name: 'work', paths: ['~/work'], skills: ['hand'] }],
      })
      assert.deepEqual(await settingsFiles((await scoped.prepareLaunch('claude:work', [], 'run')).args), [
        { skillOverrides: { ...mine, hand: 'off' } },
      ])
      assert.deepEqual((await scoped.prepareLaunch('codex:work', ['exec', 'hi'], 'run')).sessionHookArgs, [
        '-c',
        'skills.config=[{name="hand",enabled=false}]',
      ])
    })
  })
})
