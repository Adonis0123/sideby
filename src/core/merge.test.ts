// ADR-0144 (spec §3.66): `sideby merge` folds a duplicate Claude folder of the Main Account's login into it.
import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, readlink, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { diffSnapshots, type FakeHome, snapshot, withFakeHome } from '../../testing/index.ts'
import { checkSchema, runMain } from '../cli/cli-test-helpers.ts'
import { createRuntime } from '../runtime.ts'
import { FOLD_STAGE } from './claude-memory.ts'
import { lstatOrNull } from './fs-safe.ts'
import { MergeError } from './merge.ts'
import { BLOG, configOf, duplicate, quiet, SHOP, transcript } from './merge-test-helpers.ts'

describe('merging a duplicate folder into the main account (ADR-0144)', () => {
  it('brings sessions and memory over without writing over a main file, points the config at main, trashes the folder and records it', async () => {
    await withFakeHome(async (h) => {
      await duplicate(h)
      const shell = h.path('.sideby-init.zsh')
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({
          aliases: { cc001: { account: 'claude:001', args: ['--model', 'opus'] }, ccm: 'claude:main' },
          shellInitFile: { zsh: shell },
          ask: { account: 'cc001' },
          display: { accounts: { claude: ['001', 'main'] }, pinned: { claude: ['001'] } },
          handoff: {
            crossOrganization: ['claude:001', '001'],
            families: { claude: { policy: 'order', order: ['claude:001', 'claude:main'] } },
          },
          accounts: { 'claude:001': { args: ['--model', 'sonnet'] } },
        }),
      )
      const rt = await quiet(h)
      const accounts = await rt.accounts()
      const usageOf = async (ref: string) => {
        const u = await rt.usage(accounts.find((a) => a.ref === ref)!)
        return u.status === 'ok' ? u.totalTokens : 0
      }
      assert.equal((await usageOf('claude:main')) + (await usageOf('claude:001')), 150, 'counted per folder')
      const mainBefore = await snapshot(h.path('.claude'))
      await h.write('.claude-001/statusline.sh', 'x')
      await h.write('.claude-001/cache/x', 'x')
      const dupBefore = await snapshot(h.path('.claude-001'))
      const loginBefore = await readFile(h.path('.claude.json'), 'utf8')

      const plan = await rt.mergeAccountPlan('cc001')
      assert.deepEqual(plan.ownSettings, ['statusline.sh'], 'no link to a shared setting, no cache')
      await h.write('.claude-001/skills/tidy/SKILL.md', 'x')
      assert.deepEqual((await rt.mergeAccountPlan('cc001')).ownSettings, ['skills', 'statusline.sh'])
      await rm(h.path('.claude-001/skills'), { recursive: true })
      assert.equal(plan.blocked, undefined)
      assert.deepEqual(
        [plan.into, plan.sessions, plan.projects, plan.memory, plan.repoint],
        [
          'claude:main',
          5,
          2,
          { projects: 2, files: 5 },
          { aliases: ['cc001'], ask: true, pinned: true, handoff: true, crossOrganization: true },
        ],
      )
      assert.deepEqual(
        diffSnapshots(dupBefore, await snapshot(h.path('.claude-001'))),
        [],
        'a plan only reads',
      )

      const r = await rt.mergeAccount('claude:001')
      assert.deepEqual(r.ownSettings, ['statusline.sh'], 'the result says what only the trash has')
      const main = await snapshot(h.path('.claude'))
      for (const [path, was] of mainBefore)
        if (path !== `${SHOP}/memory/MEMORY.md` && !was.startsWith('dir:'))
          assert.equal(main.get(path), was, `${path} of the main account was changed`)
      assert.equal(await readFile(h.path('.claude.json'), 'utf8'), loginBefore, 'main login')
      for (const p of [
        `${SHOP}/s-own.jsonl`,
        `${SHOP}/s-own/subagents/agent-1.jsonl`,
        `${SHOP}/merged-from-001/s-both.jsonl`,
        `${SHOP}/merged-from-001/s-both/subagents/agent-2.jsonl`,
        `${SHOP}/memory/a.001.md`,
        `${SHOP}/memory/b.md`,
        `${BLOG}/s-blog.jsonl`,
        `${BLOG}/memory/n.md`,
        'file-history/s-own/x@v1',
        'session-env/s-own/env',
        'plans/calm-river.001.md',
        'plans/quiet-hill.md',
      ])
        assert.equal(
          main.get(p),
          dupBefore.get(p.replace('.001.', '.').replace('merged-from-001/', '')),
          `${p} did not arrive whole`,
        )
      assert.ok(![...main.keys()].some((p) => p.includes(FOLD_STAGE)), 'no stage in the main account')
      assert.deepEqual(r.renamed.map((x) => x.to).sort(), [
        'plans/calm-river.001.md',
        `${SHOP}/memory/a.001.md`,
        `${SHOP}/merged-from-001/s-both.jsonl`,
        `${SHOP}/merged-from-001/s-both/subagents/agent-2.jsonl`,
      ])
      assert.equal(r.sessions, 2, 'the two sessions the main account already had are not counted as moved')
      assert.equal(await usageOf('claude:main'), 110, 'each message counted once after the merge')
      const history = JSON.parse((await runMain(['history', '--json'], { env: h.env })).out)
      assert.deepEqual(
        history.sessions
          .filter((x: { sessionId: string }) => /both|longer/.test(x.sessionId))
          .map((x: { sessionId: string; messages: number; children: number; resumeCommand: string }) => [
            x.sessionId,
            x.messages,
            x.children,
            x.resumeCommand,
          ])
          .sort(),
        [
          ['s-both', 1, 1, 'sideby run claude:main -- --resume s-both'],
          ['s-longer', 2, 0, 'sideby run claude:main -- --resume s-longer'],
        ],
        'a session both folders held is listed once, as the main account has it',
      )

      assert.equal(await lstatOrNull(h.path('.claude-001')), null)
      const trashed = await snapshot(r.trashedTo)
      assert.deepEqual(diffSnapshots(dupBefore, trashed), [], 'the folder reached the trash whole')
      assert.equal(await readlink(join(r.trashedTo, 'CLAUDE.md')), h.path('.claude/CLAUDE.md'))
      assert.equal(await readFile(h.path('.claude/CLAUDE.md'), 'utf8'), '# main rules\n')

      const cfg = await configOf(h)
      assert.deepEqual(cfg.aliases, {
        cc001: { account: 'claude:main', args: ['--model', 'opus'] },
        ccm: 'claude:main',
      })
      assert.equal(cfg.ask.account, 'claude:main')
      assert.deepEqual(cfg.display, { accounts: { claude: ['main'] }, pinned: { claude: ['main'] } })
      assert.deepEqual(
        cfg.handoff.crossOrganization,
        ['claude:main', '001'],
        'a bare name means nothing there',
      )
      assert.deepEqual(cfg.handoff.families.claude.order, ['claude:main'])
      assert.equal(cfg.accounts?.['claude:001'], undefined)
      assert.match(await readFile(shell, 'utf8'), /cc001/)
      assert.deepEqual(
        (await rt.accounts()).map((a) => a.ref),
        ['claude:main'],
      )

      const record = JSON.parse(await readFile(r.record, 'utf8'))
      assert.equal(record.status, 'done')
      assert.equal(record.trashedTo, r.trashedTo)
      assert.ok(
        record.placed.includes(`${BLOG}/s-blog.jsonl`) && record.same.includes(`${SHOP}/s-same.jsonl`),
      )
      assert.deepEqual(record.repointed.aliases, { cc001: 'claude:001' })
      assert.deepEqual(record.repointed.pinned, ['001'])
      assert.deepEqual(record.repointed.dropped, {
        accounts: ['001', 'main'],
        settings: ['args'],
      })
      assert.ok(!JSON.stringify(record).includes('me@example.com'), 'no identity in the record')
    })
  })

  it('refuses another login, a live session, a session it cannot tell about, the main account and other hosts, changing nothing', async () => {
    const refused = async (
      setup: (h: FakeHome) => Promise<void>,
      ref: string,
      code: string,
      rtOf: (h: FakeHome) => ReturnType<typeof createRuntime> = (h) => quiet(h),
    ) =>
      withFakeHome(async (h) => {
        await setup(h)
        await h.write('.config/sideby/config.json', JSON.stringify({ aliases: { cc001: 'claude:001' } }))
        const before = await snapshot(h.home)
        const rt = await rtOf(h)
        const plan = await rt.mergeAccountPlan(ref)
        assert.equal(plan.blocked?.code, code)
        assert.match(plan.blocked!.message, /`sideby |Name the duplicate/, 'the refusal says what to do next')
        await assert.rejects(
          () => rt.mergeAccount(ref),
          (e: unknown) => e instanceof MergeError && e.code === code,
        )
        assert.deepEqual(
          diffSnapshots(before, await snapshot(h.home)).filter(
            (p) => !p.startsWith('.local/state/sideby/cache'),
          ),
          [],
        )
      })
    await refused((h) => duplicate(h, 'other@example.com'), 'claude:001', 'not-same-login')
    await refused(duplicate, 'claude:001', 'live-sessions', (h) => quiet(h, 1))
    await refused(duplicate, 'claude:001', 'live-unknown', (h) =>
      createRuntime({
        env: h.env,
        picks: { liveSessions: async () => new Map() },
        memory: { liveRuns: async () => ({ unknown: 'a session record cannot be read' }) },
      }),
    )
    await refused(duplicate, 'claude:main', 'main-account')
    await refused(
      async (h) => {
        await duplicate(h)
        await rm(h.path('.claude'), { recursive: true })
        await rm(h.path('.claude.json'))
      },
      'claude:001',
      'missing-dir',
    )
    await refused(
      async (h) => {
        await duplicate(h)
        await h.write('.codex/config.toml', 'model = "gpt"\n')
        await h.write('.codex-team/config.toml', 'model = "gpt"\n')
        await h.write('.grok/config.toml', 'model = "grok"\n')
        await h.write('.grok-lab/config.toml', 'model = "grok"\n')
      },
      'codex:team',
      'merge-family',
    )
    await withFakeHome(async (h) => {
      await duplicate(h)
      await h.write('.grok/config.toml', 'model = "grok"\n')
      await h.write('.grok-lab/config.toml', 'model = "grok"\n')
      const before = await snapshot(h.home)
      for (const [ref, text] of [
        ['grok:lab', /only works for Claude Code.*sideby remove grok:lab/],
        ['claude:nope', /no account claude:nope; run `sideby list`/],
      ] as const) {
        const run = await runMain(['merge', ref, '--yes'], { env: h.env })
        assert.equal(run.code, 1)
        assert.match(run.err, text)
      }
      assert.deepEqual(
        diffSnapshots(before, await snapshot(h.home)).filter((p) => !p.startsWith('.local/state/sideby/')),
        [],
      )
    })
  })

  it('never follows or moves a link: a link among the session files refuses the merge, one that shares the main folder counts as merged', async () => {
    await withFakeHome(async (h) => {
      await duplicate(h)
      const outside = await h.write('elsewhere/s-linked.jsonl', transcript('s-linked', 'msg_x'))
      await symlink(outside, h.path(`.claude-001/${SHOP}/s-linked.jsonl`))
      const before = await snapshot(h.home)
      const rt = await quiet(h)
      assert.equal((await rt.mergeAccountPlan('claude:001')).blocked?.code, 'link')
      await assert.rejects(() => rt.mergeAccount('claude:001'), MergeError)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.home)), [])
    })
    await withFakeHome(async (h) => {
      await duplicate(h)
      await rm(h.path('.claude/plans'), { recursive: true })
      await mkdir(h.path('elsewhere/plans'), { recursive: true })
      await symlink(h.path('elsewhere/plans'), h.path('.claude/plans'))
      const rt = await quiet(h)
      assert.equal((await rt.mergeAccountPlan('claude:001')).blocked?.code, 'link')
      await assert.rejects(() => rt.mergeAccount('claude:001'), MergeError)
      assert.deepEqual(await readdir(h.path('elsewhere/plans')), [], 'nothing written through the link')
    })
    await withFakeHome(async (h) => {
      await duplicate(h)
      await rm(h.path('.claude-001/projects'), { recursive: true })
      await symlink(h.path('.claude/projects'), h.path('.claude-001/projects'))
      const before = await snapshot(h.path('.claude/projects'))
      const rt = await quiet(h)
      const r = await rt.mergeAccount('claude:001')
      assert.equal(r.sessions, 0)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.path('.claude/projects'))), [])
      assert.equal(await readlink(join(r.trashedTo, 'projects')), h.path('.claude/projects'))
    })
    await withFakeHome(async (h) => {
      await duplicate(h)
      await rm(h.path(`.claude-001/${SHOP}/memory`), { recursive: true })
      await symlink(h.path(`.claude/${SHOP}/memory`), h.path(`.claude-001/${SHOP}/memory`))
      const before = await snapshot(h.path(`.claude/${SHOP}/memory`))
      const r = await (await quiet(h)).mergeAccount('claude:001')
      assert.deepEqual([r.sessions, r.sessionsThere], [2, 2])
      assert.deepEqual(diffSnapshots(before, await snapshot(h.path(`.claude/${SHOP}/memory`))), [])
    })
  })

  it('CLI merge exits 10 with the plan, and merges with --yes --json', async () => {
    await withFakeHome(async (h) => {
      await duplicate(h)
      const text = await runMain(['merge', 'claude:001'], { env: h.env })
      assert.equal(text.code, 10)
      assert.match(text.out, /Plan to merge claude:001 into claude:main/)
      assert.match(text.out, /sideby merge claude:001 --yes/)
      const preview = await runMain(['merge', 'claude:001', '--json'], { env: h.env })
      assert.equal(preview.code, 10)
      const plan = checkSchema('merge', preview.out)
      assert.deepEqual([plan.merged, plan.sessions, plan.next], [false, 5, 'sideby merge claude:001 --yes'])
      assert.ok(await lstatOrNull(h.path(`.claude-001/${SHOP}/s-own.jsonl`)))

      const done = await runMain(['merge', 'claude:001', '--yes', '--json'], { env: h.env })
      assert.equal(done.code, 0, done.err)
      const result = checkSchema('merge', done.out)
      assert.equal(result.merged, true)
      assert.equal(await lstatOrNull(h.path('.claude-001')), null)
      assert.ok(await lstatOrNull(h.path(`.claude/${SHOP}/s-own.jsonl`)))
      const list = JSON.parse((await runMain(['list', '--json'], { env: h.env })).out)
      assert.deepEqual(
        list.accounts.map((a: { ref: string }) => a.ref),
        ['claude:main'],
      )
    })
  })
})
