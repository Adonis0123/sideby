// ADR-0144 (spec §3.66): what a merge does when something is in its way or changes under it: it loses nothing.
import assert from 'node:assert/strict'
import {
  appendFile,
  chmod,
  link,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { describe, it } from 'node:test'
import { diffSnapshots, type FakeHome, snapshot, withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { FOLD_STAGE } from './claude-memory.ts'
import { dropConfigAccount } from './config.ts'
import { appDataDir } from './desktop-app.ts'
import { lstatOrNull } from './fs-safe.ts'
import { type MergeDeps, MergeError, takeMergeLock } from './merge.ts'
import { changedSincePass, foldPass } from './merge-fold.ts'
import { BLOG, configOf, duplicate, quiet, SHOP, transcript } from './merge-test-helpers.ts'
import { movedBy } from './trash.ts'

const ALIAS = { aliases: { cc001: 'claude:001' } }

describe('a merge never loses a file (ADR-0144)', () => {
  it('refuses before the first move whatever it could not merge whole: one folder under two names, a link or a file it cannot read anywhere', async () => {
    const cases: [string, string, (h: FakeHome) => Promise<unknown>][] = [
      [
        'the main folder is a link to the duplicate',
        'same-folder',
        async (h) => {
          await rm(h.path('.claude'), { recursive: true })
          await symlink(h.path('.claude-001'), h.path('.claude'))
        },
      ],
      [
        'the main folder is a link into the duplicate',
        'same-folder',
        async (h) => {
          await rename(h.path('.claude'), h.path('.claude-001/inner'))
          await symlink(h.path('.claude-001/inner'), h.path('.claude'))
        },
      ],
      [
        'the folder for kept copies is a link back to the source',
        'link',
        (h) => symlink(h.path(`.claude-001/${SHOP}`), h.path(`.claude/${SHOP}/merged-from-001`)),
      ],
      [
        'a memory folder that cannot be read',
        'unreadable',
        (h) => chmod(h.path(`.claude-001/${BLOG}/memory`), 0),
      ],
      [
        'a stage that cannot be read',
        'unreadable',
        async (h) => {
          await h.write(`.claude-001/${BLOG}/${FOLD_STAGE}/z.md`, 'z\n')
          await chmod(h.path(`.claude-001/${BLOG}/${FOLD_STAGE}`), 0)
        },
      ],
      [
        'a file where the memory folder belongs',
        'link',
        async (h) => {
          await h.write('.claude-001/projects/-code-zoo/memory', 'a note\n')
        },
      ],
      [
        'a link in the last memory folder',
        'link',
        async (h) => {
          await mkdir(h.path('.claude-001/projects/-code-zoo/memory'), { recursive: true })
          await symlink(h.path('elsewhere'), h.path('.claude-001/projects/-code-zoo/memory/z.md'))
        },
      ],
      [
        'a link where a session would go',
        'link',
        (h) => symlink(h.path('elsewhere'), h.path(`.claude/${SHOP}/s-own.jsonl`)),
      ],
      [
        'an entry of the main folder that lives in the duplicate',
        'link',
        async (h) => {
          await rename(h.path('.claude/settings.json'), h.path('.claude-001/theirs.json'))
          await symlink(h.path('.claude-001/theirs.json'), h.path('.claude/settings.json'))
        },
      ],
      [
        'sessions both folders link to that live in the duplicate',
        'link',
        async (h) => {
          await rename(h.path('.claude/plans'), h.path('.claude-001/shared'))
          await rm(h.path('.claude-001/plans'), { recursive: true })
          for (const d of ['.claude', '.claude-001'])
            await symlink(h.path('.claude-001/shared'), h.path(d, 'plans'))
        },
      ],
      [
        'the sign-in file of main lives in the duplicate',
        'link',
        async (h) => {
          await rm(h.path('.claude.json'))
          await symlink(h.path('.claude-001/.claude.json'), h.path('.claude.json'))
        },
      ],
      [
        "main's memory of a project lives in the duplicate",
        'link',
        async (h) => {
          await mkdir(h.path('.claude/projects/-code-zoo'), { recursive: true })
          await symlink(h.path(`.claude-001/${BLOG}/memory`), h.path('.claude/projects/-code-zoo/memory'))
        },
      ],
      [
        "the app data's folder is a link to main's projects",
        'link',
        async (h) => {
          const data = dirname(appDataDir(h.home, { family: 'claude', name: '001' }))
          await mkdir(dirname(data), { recursive: true })
          await symlink(h.path('.claude/projects'), data)
          await mkdir(appDataDir(h.home, { family: 'claude', name: '001' }))
        },
      ],
      [
        'a note of main in a project only main has lives in the duplicate',
        'link',
        async (h) => {
          await h.write('.claude-001/archive/a.md', 'the only copy\n')
          await mkdir(h.path('.claude/projects/-code-zoo/memory'), { recursive: true })
          await symlink(h.path('.claude-001/archive/a.md'), h.path('.claude/projects/-code-zoo/memory/a.md'))
        },
      ],
      [
        "main's settings are found through a link in the duplicate",
        'link',
        async (h) => {
          await h.write('dotfiles/settings.json', '{}')
          await symlink(h.path('dotfiles/settings.json'), h.path('.claude-001/theirs.json'))
          await rm(h.path('.claude/settings.json'))
          await symlink(h.path('.claude-001/theirs.json'), h.path('.claude/settings.json'))
        },
      ],
      [
        'sideby writes a shell init file into the duplicate',
        'link',
        (h) =>
          h.write(
            '.config/sideby/config.json',
            JSON.stringify({ ...ALIAS, shellInitFile: { zsh: h.path('.claude-001/init.zsh') } }),
          ),
      ],
      [
        'both share one projects folder, and a note in it lives in the duplicate',
        'link',
        async (h) => {
          await h.write('.claude-001/archive/a.md', 'the only copy\n')
          await rename(h.path('.claude/projects'), h.path('shared'))
          await rename(h.path('.claude-001/projects'), h.path('.claude-001/before'))
          for (const d of ['.claude', '.claude-001']) await symlink(h.path('shared'), h.path(d, 'projects'))
          await symlink(h.path('.claude-001/archive/a.md'), h.path(`shared/-code-shop/memory/z.md`))
        },
      ],
      [
        'a rule of main is found through another spelling of the folder',
        'link',
        async (h) => {
          await h.write('.claude-001/docs/rules.md', 'x')
          const other = (await lstatOrNull(h.path('.CLAUDE-001'))) ? '.CLAUDE-001' : '.claude-001'
          await symlink(`../${other}/docs/rules.md`, h.path('.claude/rules.md'))
        },
      ],
      [
        "main's projects are a link into its own folder, and a project there is a link to one with a note in it",
        'link',
        async (h) => {
          await h.write('.claude-001/archive/n.md', 'the only copy\n')
          await rename(h.path('.claude/projects'), h.path('.claude/workspace'))
          await symlink('workspace', h.path('.claude/projects'))
          await mkdir(h.path('external/memory'), { recursive: true })
          await symlink(h.path('external'), h.path('.claude/workspace/-demo'))
          await symlink(h.path('.claude-001/archive/n.md'), h.path('external/memory/n.md'))
          await rename(h.path('.claude-001/projects'), h.path('.claude-001/before'))
        },
      ],
      [
        "a note of a cut-off fix needs a new name, and main's index with the old line has a second name",
        'memory-index',
        async (h) => {
          const zoo = 'projects/-code-zoo'
          await h.write(`.claude-001/${zoo}/memory/a.md`, 'one\n')
          await h.write(`.claude-001/${zoo}/${FOLD_STAGE}/a.md`, 'two\n')
          await h.write(`.claude-001/${zoo}/${FOLD_STAGE}/MEMORY.md`, '- [a](a.md)\n')
          await h.write(`.claude/${zoo}/memory/MEMORY.md`, '- [a](a.md)\n')
          await link(h.path(`.claude/${zoo}/memory/MEMORY.md`), h.path('backup.md'))
        },
      ],
      [
        'a skill of main lives in the duplicate',
        'link',
        async (h) => {
          await h.write('.claude-001/skills/tidy/SKILL.md', 'x')
          await mkdir(h.path('.claude/skills'))
          await symlink(h.path('.claude-001/skills/tidy'), h.path('.claude/skills/tidy'))
        },
      ],
      [
        'the app data is a link',
        'link',
        async (h) => {
          await mkdir(dirname(appDataDir(h.home, { family: 'claude', name: '001' })), { recursive: true })
          await symlink(h.path('elsewhere'), appDataDir(h.home, { family: 'claude', name: '001' }))
        },
      ],
      [
        'two indexes of one project are too large together',
        'memory-index',
        async (h) => {
          for (const [d, c] of Object.entries({ memory: 'x', [FOLD_STAGE]: 'y' }))
            await h.write(`.claude-001/${SHOP}/${d}/MEMORY.md`, `- ${c.repeat(600_000)}\n`)
        },
      ],
      [
        'the app data is a file',
        'link',
        (h) => h.write(relative(h.home, appDataDir(h.home, { family: 'claude', name: '001' })), 'x'),
      ],
      [
        "main's memory index has a second name",
        'memory-index',
        (h) => link(h.path(`.claude/${SHOP}/memory/MEMORY.md`), h.path('backup.md')),
      ],
      [
        'a dangling link to an entry the main account lacks too',
        'link',
        (h) => symlink(h.path('.claude/todos'), h.path('.claude-001/todos')),
      ],
    ]
    await Promise.all(
      cases.map(([what, code, setup]) =>
        withFakeHome(async (h) => {
          await duplicate(h)
          await h.write('.config/sideby/config.json', JSON.stringify(ALIAS))
          await setup(h)
          const unlock = async () => {
            for (const n of ['memory', FOLD_STAGE])
              await chmod(h.path(`.claude-001/${BLOG}`, n), 0o700).catch(() => {})
          }
          const rt = await quiet(h)
          const before = await snapshot(h.home)
          const locked = await rt.mergeAccountPlan('claude:001')
          assert.equal(locked.blocked?.code, code, what)
          await assert.rejects(
            () => rt.mergeAccount('claude:001'),
            (e: unknown) => e instanceof MergeError && e.code === code,
            what,
          )
          assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [], what)
          await unlock()
          assert.deepEqual((await configOf(h)).aliases, { cc001: 'claude:001' }, what)
          assert.equal(await lstatOrNull(h.path('.local/state/sideby/merges')), null, what)
        }),
      ),
    )
  })

  it('loses nothing another program writes meanwhile: every version has a name in main or the folder is kept', async () => {
    const late = transcript('s-late', 'msg_z')
    const swap = async (h: FakeHome, path: string, text: string) => {
      await writeFile(h.path('new'), text)
      await rename(h.path('new'), h.path(path))
    }
    // WHY: before the config changes a later look would still find it; after, this look is the last one.
    const atTheEnd = async (h: FakeHome, at: string) =>
      at === 'checked' && (await configOf(h)).aliases.cc001 === 'claude:main'
    const both = [`${SHOP}/s-own.jsonl`, `${SHOP}/merged-from-001/s-own.jsonl`]
    const cases: [string, (h: FakeHome) => MergeDeps['step'], string[]][] = [
      [
        'a session replaced in the folder after it got its new name',
        (h) => async (at, rel) => {
          if (at === 'linked' && rel === both[0]) await swap(h, `.claude-001/${rel}`, late)
        },
        both,
      ],
      [
        'a session replaced in main after it got its new name',
        (h) => async (at, rel) => {
          if (at === 'linked' && rel === both[0]) await swap(h, `.claude/${rel}`, late)
        },
        both,
      ],
      [
        'a session and a note added after their folder was read',
        (h) => async (at) => {
          if (at !== 'folded') return
          await h.write(`.claude-001/${SHOP}/s-late.jsonl`, late)
          await h.write(`.claude-001/${SHOP}/memory/late.md`, 'late\n')
        },
        [`${SHOP}/s-late.jsonl`, `${SHOP}/memory/late.md`],
      ],
      [
        'a copy in main that went away after it was compared',
        (h) => async (at) => {
          if (at === 'folded') await rm(h.path(`.claude/${SHOP}/s-same.jsonl`))
        },
        [`${SHOP}/s-same.jsonl`],
      ],
      [
        'a copy in main that became another session of the same length',
        (h) => async (at) => {
          if (at === 'switched') await swap(h, `.claude/${SHOP}/s-same.jsonl`, transcript('s-same', 'msg_y'))
        },
        [`${SHOP}/merged-from-001/s-same.jsonl`],
      ],
      [
        'a session that grew after the config changed',
        (h) => async (at) => {
          if (at === 'switched') await h.write(`.claude-001/${SHOP}/s-same.jsonl`, late)
        },
        [`${SHOP}/merged-from-001/s-same.jsonl`],
      ],
      [
        'a session replaced while the last look gives it its name',
        (h) => async (at, rel) => {
          const late1 = `.claude-001/${SHOP}/s-late.jsonl`
          if (at === 'switched') await h.write(late1, late)
          if (at === 'linked' && rel.endsWith('s-late.jsonl') && !(await lstatOrNull(h.path('swapped')))) {
            await h.write('swapped', '')
            await swap(h, late1, transcript('s-late', 'msg_v', 'msg_w'))
          }
        },
        [`${SHOP}/s-late.jsonl`, `${SHOP}/merged-from-001/s-late.jsonl`],
      ],
      [
        'a copy in main that went away during the last look',
        (h) => async (at) => {
          if (!(await atTheEnd(h, at)) || (await lstatOrNull(h.path('removed')))) return
          await h.write('removed', '')
          await rm(h.path(`.claude/${SHOP}/s-same.jsonl`))
        },
        [`${SHOP}/s-same.jsonl`],
      ],
      [
        'a copy in main that was replaced during the last look',
        (h) => async (at) => {
          if ((await atTheEnd(h, at)) && !(await lstatOrNull(h.path('swapped')))) {
            await h.write('swapped', '')
            await swap(h, `.claude/${SHOP}/s-own.jsonl`, late)
          }
        },
        [`${SHOP}/s-own.jsonl`, `${SHOP}/merged-from-001/s-own.jsonl`],
      ],
      [
        'sessions of main that go on all the time',
        (h) => async (at) => {
          if (at !== 'checked') return
          for (const s of ['s-longer', 's-own'])
            await appendFile(h.path(`.claude/${SHOP}/${s}.jsonl`), `\n${transcript(s, 'msg_more')}`)
        },
        [`${SHOP}/s-longer.jsonl`, `${SHOP}/s-own.jsonl`],
      ],
      [
        'a new kind of entry written during the last look',
        (h) => async (at) => {
          if (!(await atTheEnd(h, at)) || (await lstatOrNull(h.path('.claude-001/tasks')))) return
          await h.write('.claude-001/tasks/job/1.json', 'task\n')
        },
        ['tasks/job/1.json'],
      ],
      [
        'a session written during the last look',
        (h) => async (at) => {
          if (!(await atTheEnd(h, at))) return
          if (!(await lstatOrNull(h.path(`.claude-001/${BLOG}/s-late.jsonl`))))
            await h.write(`.claude-001/${BLOG}/s-late.jsonl`, late)
        },
        [`${BLOG}/s-late.jsonl`],
      ],
      [
        'notes a cut-off fix of Doctor left in its stage',
        (h) => async (at) => {
          if (at === 'folded') await h.write(`.claude-001/${SHOP}/${FOLD_STAGE}/b.md`, 'edited\n')
        },
        [`${SHOP}/memory/b.md`, `${SHOP}/memory/b.001.md`],
      ],
    ]
    await Promise.all(
      cases.map(([what, make, arrive]) =>
        withFakeHome(async (h) => {
          await duplicate(h)
          await h.write('.config/sideby/config.json', JSON.stringify(ALIAS))
          const rt = await quiet(h, 0, { mergeStep: make(h) })
          const r = await rt.mergeAccount('claude:001')
          assert.equal(new Set(r.renamed.map((x) => x.to)).size, r.renamed.length, `${what}: named twice`)
          for (const p of arrive) assert.ok(await lstatOrNull(h.path('.claude', p)), `${what}: ${p} is lost`)
          const rec = JSON.parse(await readFile(r.record, 'utf8'))
          for (const p of [...rec.placed, ...rec.renamed.map((x: { to: string }) => x.to)])
            assert.ok(await lstatOrNull(h.path('.claude', p)), `${what}: ${p} is on record but not there`)
          const got = new Set([...rec.placed, ...rec.same, ...rec.renamed.map((x: { to: string }) => x.to)])
          for (const p of arrive) assert.ok(got.has(p), `${what}: ${p} is not on record`)
          const hashes = new Set((await snapshot(h.path('.claude'))).values())
          for (const [p, was] of await snapshot(r.trashedTo))
            if (/^(projects|plans)\/.*(jsonl|md)$/.test(p) && !/MEMORY\.md$|s-longer/.test(p))
              assert.ok(hashes.has(was), `${what}: ${p} is only in the trash`)
        }),
      ),
    )
  })

  it('keeps the folder when it is no longer the one the merge started with, or its login changed', async () => {
    const cases: [
      string,
      'planned' | 'linked' | 'folded' | 'switched' | 'end',
      (h: FakeHome) => Promise<void>,
    ][] = [
      [
        'another folder took its place',
        'folded',
        async (h) => {
          await rename(h.path('.claude-001'), h.path('away'))
          await h.write('.claude-001/.claude.json', await readFile(h.path('.claude.json'), 'utf8'))
          await h.write(`.claude-001/${SHOP}/s-foreign.jsonl`, transcript('s-foreign', 'msg_q'))
        },
      ],
      [
        'it was signed in to another login',
        'switched',
        async (h) => {
          const other = { oauthAccount: { emailAddress: 'other@example.com', organizationName: 'Other' } }
          await h.write('.claude-001/.claude.json', JSON.stringify(other))
        },
      ],
      [
        'it was signed in to another login that wrote a session',
        'folded',
        async (h) => {
          const other = { oauthAccount: { emailAddress: 'other@example.com', organizationName: 'Other' } }
          await h.write('.claude-001/.claude.json', JSON.stringify(other))
          await h.write(`.claude-001/${SHOP}/s-foreign.jsonl`, transcript('s-foreign', 'msg_q'))
        },
      ],
      [
        'another project folder took the place of the one being read',
        'linked',
        async (h) => {
          await rename(h.path('.claude-001', SHOP), h.path('away'))
          for (const s of ['s-foreign', 's-own', 's-same', 's-longer', 's-both'])
            await h.write(`.claude-001/${SHOP}/${s}.jsonl`, transcript('s-foreign', 'msg_q'))
        },
      ],
      [
        'it was signed in to another login while files were being placed',
        'linked',
        async (h) => {
          const other = { oauthAccount: { emailAddress: 'other@example.com', organizationName: 'Other' } }
          await h.write('.claude-001/.claude.json', JSON.stringify(other))
          for (const d of [BLOG, SHOP])
            await h.write(`.claude-001/${d}/s-foreign.jsonl`, transcript('s-foreign', 'msg_q'))
        },
      ],
      [
        'a new folder took the place of main while files were being placed',
        'linked',
        async (h) => {
          await rename(h.path('.claude'), h.path('main-a'))
          await h.write('.claude/s-foreign', '')
        },
      ],
      [
        'another folder took its place right after the plan',
        'planned',
        async (h) => {
          await rename(h.path('.claude-001'), h.path('away'))
          await h.write('.claude-001/.claude.json', await readFile(h.path('.claude.json'), 'utf8'))
          await h.write(`.claude-001/${SHOP}/s-foreign.jsonl`, transcript('s-foreign', 'msg_q'))
        },
      ],
      [
        'main got a link into it during the last look',
        'end',
        async (h) => {
          await h.write('.claude-001/rules.md', 'x')
          await symlink(h.path('.claude-001/rules.md'), h.path('.claude/RULES.md'))
        },
      ],
      [
        'a short command was given to it during the last look',
        'end',
        async (h) => {
          const now = await configOf(h)
          const cfg = { ...now, aliases: { ...now.aliases, late: 'claude:001' } }
          await h.write('.config/sideby/config.json', JSON.stringify(cfg))
        },
      ],
      [
        'it got start options nobody confirmed',
        'folded',
        async (h) => {
          const cfg = { ...ALIAS, accounts: { 'claude:001': { args: ['--model', 'opus'] } } }
          await h.write('.config/sideby/config.json', JSON.stringify(cfg))
        },
      ],
      [
        'it got a skill of its own',
        'end',
        (h) => h.write('.claude-001/skills/tidy/SKILL.md', 'x').then(() => {}),
      ],
      [
        'its app data was replaced before the config changed',
        'folded',
        async (h) => {
          const data = appDataDir(h.home, { family: 'claude', name: '001' })
          await rename(data, h.path('away'))
          await mkdir(data)
        },
      ],
      [
        'sideby was told to write a shell init file into it',
        'folded',
        async (h) => {
          const cfg = { ...ALIAS, shellInitFile: { zsh: h.path('.claude-001/init.zsh') } }
          await h.write('.config/sideby/config.json', JSON.stringify(cfg))
        },
      ],
      [
        'the config names it in one more place than the plan said',
        'folded',
        async (h) => {
          const cfg = { ...ALIAS, handoff: { crossOrganization: ['claude:001'] } }
          await h.write('.config/sideby/config.json', JSON.stringify(cfg))
        },
      ],
      [
        "main's folder is another one now",
        'folded',
        async (h) => {
          await rename(h.path('.claude'), h.path('main-a'))
          await symlink(h.path('.claude-001'), h.path('.claude'))
        },
      ],
      [
        'an empty folder took the place of main',
        'folded',
        async (h) => {
          await rename(h.path('.claude'), h.path('main-a'))
          await h.write('.claude/settings.json', '{}')
        },
      ],
      [
        'its app data was replaced',
        'switched',
        async (h) => {
          const data = appDataDir(h.home, { family: 'claude', name: '001' })
          await rename(data, h.path('away'))
          await mkdir(data)
        },
      ],
      [
        'the config names it again',
        'switched',
        async (h) => {
          const cfg = { ...(await configOf(h)), handoff: { crossOrganization: ['claude:001'] } }
          await h.write('.config/sideby/config.json', JSON.stringify(cfg))
        },
      ],
      [
        "main's sign-in file became a link into it",
        'switched',
        async (h) => {
          await rm(h.path('.claude.json'))
          await symlink(h.path('.claude-001/.claude.json'), h.path('.claude.json'))
        },
      ],
    ]
    for (const [what, when, change] of cases)
      await withFakeHome(async (h) => {
        await duplicate(h)
        await mkdir(appDataDir(h.home, { family: 'claude', name: '001' }), { recursive: true })
        await h.write('.config/sideby/config.json', JSON.stringify(ALIAS))
        const trashed: string[] = []
        let done = false
        // WHY: `SHOP` is read after `BLOG`, so a session put there now is still ahead of this look.
        const first = what.includes('another login while') ? BLOG : SHOP
        const rt = await quiet(h, 0, {
          mergeStep: async (at, rel) => {
            const end = at === 'checked' && (await configOf(h)).aliases.cc001 === 'claude:main'
            if (
              when === 'end'
                ? !end || done
                : at !== when || done || (at === 'linked' && !rel.startsWith(first))
            )
              return
            done = true
            await change(h)
          },
          trash: async (p) => {
            trashed.push(p)
            return { ok: true, to: p }
          },
        })
        await assert.rejects(
          () => rt.mergeAccount('claude:001'),
          (e: unknown) => {
            const code = String((e as MergeError).code)
            if (when === 'planned') return code === 'merge-changed'
            if (what === 'another folder took its place') return code === 'merge-incomplete-gone'
            return e instanceof MergeError && code.startsWith('merge-incomplete')
          },
          what,
        )
        assert.deepEqual(trashed, [], what)
        if (when !== 'switched' && when !== 'end')
          assert.deepEqual((await configOf(h)).aliases, ALIAS.aliases, what)
        for (const d of ['.claude', 'main-a']) {
          if (what === "main's folder is another one now" && d === '.claude') continue
          const there = [...(await snapshot(h.path(d)).catch(() => new Map())).keys()]
          assert.deepEqual(
            there.filter((p) => p.endsWith('s-foreign.jsonl')),
            [],
            what,
          )
          if (there.includes('s-foreign')) assert.deepEqual(there, ['s-foreign'], what)
        }
      })
  })

  it('points the index at the kept note also when a cut-off fix left them in two folders', async () => {
    await withFakeHome(async (h) => {
      await duplicate(h)
      const [memory, stage] = [`.claude-001/${SHOP}/memory`, `.claude-001/${SHOP}/${FOLD_STAGE}`]
      await h.write(`.claude/${SHOP}/memory/sub/n.md`, 'main n\n')
      await h.write(`${memory}/sub/n.md`, 'other n\n')
      await h.write(`${stage}/MEMORY.md`, '- [mine](a.md#x)\n- [deep](sub/n.md)\n')
      await rm(h.path(memory, 'MEMORY.md'))
      const folded = `.claude-001/${BLOG}/memory`
      await rename(h.path(folded, 'MEMORY.md'), h.path(folded, 'index'))
      await rename(h.path(folded, 'index'), h.path(folded, 'memory.md'))
      const oneName = await lstatOrNull(h.path(folded, 'MEMORY.md'))
      await (await quiet(h)).mergeAccount('claude:001')
      const index = await readFile(h.path(`.claude/${SHOP}/memory/MEMORY.md`), 'utf8')
      const blog = await lstatOrNull(h.path(`.claude/${BLOG}/memory/${oneName ? 'MEMORY' : 'memory'}.md`))
      assert.equal(blog?.nlink, oneName ? 1 : 2, 'an index is never linked, whatever its case')
      assert.equal(index, '- [a](a.md)\n- [mine](a.001.md#x)\n- [deep](sub/n.001.md)\n')
    })
  })

  it('sees a whole folder that came back after a pass had missed it', async () => {
    await withFakeHome(async (h) => {
      await duplicate(h)
      await rename(h.path('.claude-001/projects'), h.path('aside'))
      const pass = await foldPass({
        src: h.path('.claude-001'),
        dst: h.path('.claude'),
        entries: ['projects'],
        account: '001',
        apply: true,
        still: async () => {},
        seen: new Map(),
      })
      await rename(h.path('aside'), h.path('.claude-001/projects'))
      assert.equal(await changedSincePass(pass), h.path('.claude-001/projects'))
    })
  })

  it('cleans up only what was its own once the folder is gone', async () => {
    await withFakeHome(async (h) => {
      await duplicate(h)
      await h.write('.config/sideby/config.json', JSON.stringify(ALIAS))
      const cache = await h.write('.local/state/sideby/quota/claude/001.json', '{}')
      const fresh = {
        aliases: { mine: 'claude:001' },
        accounts: { 'claude:001': { args: ['--model', 'opus'] } },
      }
      const rt = await quiet(h, 0, {
        trash: async (p) => {
          await rename(p, h.path('binned'))
          await h.write('.claude-001/.claude.json', '{}')
          await h.write('.config/sideby/config.json', JSON.stringify(fresh))
          return { ok: true, to: h.path('binned') }
        },
      })
      const r = await rt.mergeAccount('claude:001')
      assert.deepEqual([r.configCleanup, r.notCleaned], [[], ['quota cache']])
      assert.deepEqual(await configOf(h), fresh, 'the settings of a new account of that name')
      assert.ok(await lstatOrNull(cache))
    })
    await withFakeHome(async (h) => {
      await duplicate(h)
      const job = await h.write('.claude/tasks/job/001.json', 'a task of main\n')
      await h.write('.claude/tasks/job/001.fetched.json', 'another\n')
      await mkdir(h.path('.local/state/sideby/quota'), { recursive: true })
      await symlink(dirname(job), h.path('.local/state/sideby/quota/claude'))
      await (await quiet(h)).mergeAccount('claude:001')
      assert.deepEqual((await readdir(dirname(job))).sort(), ['001.fetched.json', '001.json'])
    })
  })

  it('merges the account the user means now, and only what they saw in the plan', async () => {
    await withFakeHome(async (h) => {
      await duplicate(h)
      await h.write('.claude-002/.claude.json', await readFile(h.path('.claude.json'), 'utf8'), 0o600)
      await h.write(`.claude-002/${SHOP}/s-two.jsonl`, transcript('s-two', 'msg_t'))
      const cc = (ref: string) =>
        h.write('.config/sideby/config.json', JSON.stringify({ aliases: { cc: ref } }))
      await cc('claude:001')
      const rt = await quiet(h)
      await cc('claude:002')
      assert.equal((await rt.mergeAccountPlan('cc')).ref, 'claude:002')
      const release = await takeMergeLock(h.path('.local/state/sideby'))
      const waiting = rt.mergeAccount('cc')
      await new Promise((r) => setTimeout(r, 150))
      await cc('claude:001')
      await release()
      const changed = (e: unknown) => e instanceof MergeError && e.code === 'merge-changed'
      await assert.rejects(waiting, changed)

      const seen = await rt.mergeAccountPlan('claude:001')
      await rename(h.path('.claude-001'), h.path('away'))
      await h.write('.claude-001/.claude.json', await readFile(h.path('.claude.json'), 'utf8'))
      await assert.rejects(() => rt.mergeAccount('claude:001', seen), changed, 'another folder')
      const next = await rt.mergeAccountPlan('claude:001')
      const cfg = { aliases: { cc: 'claude:001' }, handoff: { crossOrganization: ['claude:001'] } }
      await h.write('.config/sideby/config.json', JSON.stringify(cfg))
      await assert.rejects(() => rt.mergeAccount('claude:001', next), changed, 'one more permission')
      const last = await rt.mergeAccountPlan('claude:001')
      await h.write('.claude-001/themes/mine.json', '{}')
      await assert.rejects(() => rt.mergeAccount('claude:001', last), changed, 'settings of its own')
      for (const d of ['.claude-001', '.claude-002']) assert.ok(await lstatOrNull(h.path(d)))
      assert.deepEqual(await configOf(h), cfg)
      assert.ok(await rt.mergeAccount('claude:001', await rt.mergeAccountPlan('claude:001')))
    })
  })

  it('leaves alone what was made under the old name while the trash command or the cleanup ran', async () => {
    await withFakeHome(async (h) => {
      const old = h.path('.claude-001')
      const remake = async () => {
        await rename(old, h.path('binned'))
        await h.write('.claude-001/new', 'new\n')
        return true
      }
      await mkdir(old)
      assert.deepEqual(await movedBy(old, remake), { ok: true, to: 'the trash' })
      assert.equal(await readFile(join(old, 'new'), 'utf8'), 'new\n')
      const failed = async () => !(await remake())
      await rm(h.path('binned'), { recursive: true })
      assert.deepEqual(await movedBy(old, failed), { ok: true, to: 'the trash' }, 'moved, then it failed')
      assert.equal(await movedBy(old, async () => false), null, 'the same folder may be moved another way')

      const locked = async () => {
        throw Object.assign(new Error('EIO'), { code: 'EIO' })
      }
      const unsure = await movedBy(old, async () => false, locked)
      assert.equal(unsure?.ok, false, 'what cannot be looked at was not moved for sure')

      const cfg = { accounts: { 'claude:001': { args: ['--model', 'opus'] } } }
      const file = await h.write('.config/sideby/config.json', JSON.stringify(cfg))
      const account = { family: 'claude', name: '001', ref: 'claude:001' }
      assert.deepEqual(await dropConfigAccount(file, account, async () => false), {})
      assert.deepEqual(await configOf(h), cfg)
    })
  })

  it('two merges into main at one moment take turns, and each keeps its memory lines and short command', async () => {
    await withFakeHome(async (h) => {
      await duplicate(h)
      await h.write('.claude-002/.claude.json', await readFile(h.path('.claude.json'), 'utf8'), 0o600)
      await h.write(`.claude-002/${SHOP}/memory/MEMORY.md`, '- [c](c.md)\n')
      await h.write(`.claude-002/${SHOP}/memory/c.md`, 'c\n')
      const aliases = { cc001: 'claude:001', cc002: 'claude:002' }
      await h.write('.config/sideby/config.json', JSON.stringify({ aliases }))
      const turns: string[] = []
      const merge = async (ref: string) => {
        const mergeStep = async () => {
          turns.push(ref)
          await new Promise((r) => setTimeout(r, 20))
        }
        await (await quiet(h, 0, { mergeStep })).mergeAccount(ref)
      }
      await Promise.all([merge('claude:001'), merge('claude:002')])
      assert.equal(turns.filter((ref, i) => ref !== turns[i - 1]).length, 2, 'the two never overlap')
      assert.deepEqual((await configOf(h)).aliases, { cc001: 'claude:main', cc002: 'claude:main' })
      const index = await readFile(h.path(`.claude/${SHOP}/memory/MEMORY.md`), 'utf8')
      assert.deepEqual(index.trim().split('\n').sort(), [
        '- [a](a.001.md)',
        '- [a](a.md)',
        '- [b](b.md)',
        '- [c](c.md)',
      ])
    })
  })

  it('a merge that is cut off or cannot finish says so, keeps the folder and the old settings on record, and finishes when run again', async () => {
    const cfg = {
      aliases: { cc001: { account: 'claude:001', args: ['--model', 'opus'] }, cw: '001', other: 'team' },
      display: { pinned: { codex: ['team'] } },
      accounts: { 'claude:001': { args: ['--model', 'sonnet'] } },
    }
    const start = async (h: FakeHome) => {
      await duplicate(h)
      await h.write(`.claude-001/${SHOP}/memory/.DS_Store`, 'x')
      for (const d of ['.claude', '.claude-001']) await h.write(`${d}/projects/.DS_Store`, 'x')
      await h.write('.codex/config.toml', 'model = "gpt"\n')
      await h.write('.codex-team/config.toml', 'model = "gpt"\n')
      await h.write('.config/sideby/config.json', JSON.stringify(cfg))
    }
    const recordsOf = async (h: FakeHome) => {
      const dir = h.path('.local/state/sideby/merges')
      const names = (await readdir(dir)).filter((n) => n.endsWith('.json') && !n.includes('other')).sort()
      return Promise.all(names.map(async (n) => JSON.parse(await readFile(join(dir, n), 'utf8'))))
    }
    const finish = async (h: FakeHome, what: string) => {
      const r = await (await quiet(h)).mergeAccount('claude:001')
      assert.equal(r.resumed, true, what)
      assert.equal(r.sessions, 2, `${what}: the numbers are those of the whole merge`)
      assert.equal(await lstatOrNull(h.path('.claude-001')), null, what)
      assert.deepEqual(r.repointed.aliases, ['cc001', 'cw'], what)
      assert.deepEqual(
        r.renamed.map((x) => x.to).sort(),
        [
          'plans/calm-river.001.md',
          `${SHOP}/memory/a.001.md`,
          `${SHOP}/merged-from-001/s-both.jsonl`,
          `${SHOP}/merged-from-001/s-both/subagents/agent-2.jsonl`,
        ],
        `${what}: each kept copy is named once`,
      )
      assert.deepEqual((await configOf(h)).aliases, {
        cc001: { account: 'claude:main', args: ['--model', 'opus'] },
        cw: 'claude:main',
        other: 'team',
      })
      assert.deepEqual((await configOf(h)).display, { pinned: { codex: ['team'] } })
      assert.equal((await configOf(h)).accounts, undefined, what)
      const last = (await recordsOf(h)).at(-1)
      assert.deepEqual(
        last.repointed.aliases,
        { cc001: 'claude:001', cw: '001' },
        `${what}: the first targets`,
      )
      const lines = last.indexes.reduce((n: number, x: { lines: number }) => n + x.lines, 0)
      // WHY: a run that is killed cannot write down the line it had just added.
      assert.equal(
        lines,
        what === 'after a cut-off run' ? 2 : 3,
        `${what}: every index line of the whole merge`,
      )
    }

    await withFakeHome(async (h) => {
      await start(h)
      const rt = await quiet(h, 0, { trash: async () => ({ ok: false, why: 'the trash is full' }) })
      assert.deepEqual((await rt.mergeAccountPlan('claude:001')).repoint.aliases, ['cc001', 'cw'])
      await assert.rejects(
        () => rt.mergeAccount('claude:001'),
        (e: unknown) =>
          e instanceof MergeError &&
          e.code === 'merge-incomplete-switched' &&
          /short commands and settings sideby changed use claude:main.*sideby merge claude:001 --yes/.test(
            e.message,
          ),
      )
      assert.ok(await lstatOrNull(h.path('.claude-001/.claude.json')), 'the folder stays')
      // WHY: `claude:other-claude-001` ends like this account's record, and is newer.
      const records = h.path('.local/state/sideby/merges')
      await h.write(
        join(relative(h.home, records), '2999-01-01T00-00-00-000Z-claude-other-claude-001.json'),
        '{}',
      )
      const [rec] = await recordsOf(h)
      assert.equal(rec.status, 'stopped')
      assert.deepEqual((await configOf(h)).accounts, cfg.accounts, 'it is still an account, with its options')
      const cut = await quiet(h, 0, {
        mergeStep: async (at) => {
          if (at === 'folded') throw new Error('cut off')
        },
      })
      await assert.rejects(
        () => cut.mergeAccount('claude:001'),
        (e: unknown) => e instanceof MergeError && e.code === 'merge-incomplete-switched',
        'a second stop still says the short commands start main',
      )
      assert.deepEqual(rec.repointed.aliases, { cc001: 'claude:001', cw: '001' })
      await finish(h, 'after a full trash')
    })

    await withFakeHome(async (h) => {
      await start(h)
      const before = await snapshot(h.path('.claude-001'))
      const dir = h.path('.local/state/sideby/merges')
      // WHY: the records are moved away for the stop's own save, so they stay as a run that was cut off leaves them.
      const rt = await quiet(h, 0, {
        mergeStep: async (point, rel) => {
          if (point !== 'linked' || rel !== `${SHOP}/s-own.jsonl`) return
          for (const n of (await readdir(dir)).filter((x) => x.endsWith('.json')))
            await rename(join(dir, n), join(dir, `${n}.kept`))
          throw new Error('cut off')
        },
      })
      await assert.rejects(() => rt.mergeAccount('claude:001'), MergeError)
      for (const n of (await readdir(dir)).filter((x) => x.endsWith('.kept')))
        await rename(join(dir, n), join(dir, n.replace(/\.kept$/, '')))
      const [rec] = await recordsOf(h)
      assert.equal(rec.status, 'started', 'the record as a cut-off run leaves it')
      assert.deepEqual((await configOf(h)).aliases, cfg.aliases)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.path('.claude-001'))), [], 'nothing left it')
      await finish(h, 'after a cut-off run')
    })

    await withFakeHome(async (h) => {
      await start(h)
      const live = createRuntime({
        env: h.env,
        picks: { liveSessions: async () => new Map() },
        memory: {
          liveRuns: async () =>
            (await lstatOrNull(h.path('.claude-001/sessions/1.json')))
              ? { unknown: 'a session record cannot be read' }
              : { runs: [] },
        },
        remove: {
          mergeStep: async (point) => {
            if (point === 'switched') await h.write('.claude-001/sessions/1.json', '{}')
          },
        },
      })
      await assert.rejects(
        async () => (await live).mergeAccount('claude:001'),
        (e: unknown) => e instanceof MergeError && e.code === 'merge-incomplete-switched',
      )
      assert.ok(await lstatOrNull(h.path('.claude-001')), 'a session it cannot tell about keeps the folder')
      await finish(h, 'after an unreadable session record')
    })

    await withFakeHome(async (h) => {
      await start(h)
      await h.write('.claude-work/.claude.json', '{}')
      const data = appDataDir(h.home, { family: 'claude', name: '001' })
      await mkdir(data, { recursive: true })
      const rt = await quiet(h, 0, {
        trash: async (p) => (p === data ? { ok: true, to: h.path('bin') } : { ok: false, why: 'it is full' }),
        mergeStep: async (at, rel) => {
          if (at === 'switched' && rel === 'app-data') await rename(data, h.path('bin'))
        },
      })
      const told = (e: unknown) => e instanceof MergeError && Boolean(e.detail?.includes(h.path('bin')))
      await assert.rejects(() => rt.mergeAccount('claude:001'), told, 'where the app data went')
      await assert.rejects(() => rt.mergeAccount('claude:001'), told, 'also when it stops again')
      const now = await configOf(h)
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({ ...now, aliases: { ...now.aliases, cw: 'claude:work' } }),
      )
      const r = await (await quiet(h)).mergeAccount('claude:001')
      assert.deepEqual(r.repointed.aliases, ['cc001'], 'only what starts main now')
      assert.equal((await configOf(h)).aliases.cw, 'claude:work')
      assert.deepEqual((await recordsOf(h)).at(-1).repointed.aliases, { cc001: 'claude:001', cw: '001' })
    })
  })
})
