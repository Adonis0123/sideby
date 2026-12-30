// Session History with Plugins (spec §3.33, ADR-0044): a plugin Family's session reader, Project Categories from a
// Plugin, and the grouped list (project, category, day) with folded groups.
import assert from 'node:assert/strict'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { asBuiltin, demoFamily, demoPlugin } from '../../testing/demo.ts'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { BUILTIN_PLUGINS } from '../families/index.ts'
import { createRuntime } from '../runtime.ts'
import type { FamilyHistory, HistoryMessage, ProjectCategoriesDef } from '../types.ts'
import { closeHistory, historyShow, searchHistory } from './history.ts'

const ID1 = 'demo-0001'
const ID2 = 'demo-0002'
const ID3 = 'demo-0003'
const DAY = 86_400_000

interface Rec {
  cwd: string
  title: string
  at: number
  said: string
}

/** Reads `<account>/sessions/<id>.json`, one Session each. */
const demoHistory: FamilyHistory = {
  async list(account) {
    const dir = join(account.dir, 'sessions')
    let names: string[]
    try {
      names = await readdir(dir)
    } catch {
      return []
    }
    return Promise.all(
      names.map(async (n) => {
        const st = await stat(join(dir, n))
        return { path: join(dir, n), sig: `${st.size}:${st.mtimeMs}`, mtimeMs: st.mtimeMs }
      }),
    )
  },
  async parse(file) {
    const r = JSON.parse(await readFile(file.path, 'utf8')) as Rec
    return {
      sessionId: file.path
        .split('/')
        .pop()!
        .replace(/\.json$/, ''),
      cwd: r.cwd,
      title: r.title,
      titleFrom: 'host',
      updatedAt: new Date(r.at).toISOString(),
      startedAt: new Date(r.at).toISOString(),
      messages: 2,
      script: false,
      prompts: [r.said],
      replies: ['done'],
    }
  },
  async *messages(path): AsyncGenerator<HistoryMessage> {
    const r = JSON.parse(await readFile(path, 'utf8')) as Rec
    yield { role: 'user', text: r.said }
    yield { role: 'assistant', text: 'done' }
  },
  resumeArgs: (id) => ['--continue-chat', id],
}

async function seed(h: FakeHome) {
  await h.write('.demo/rules.md', 'rules\n')
  const app = await h.mkdir('code/app')
  const web = await h.mkdir('code/web')
  const tool = await h.mkdir('code/tool')
  const rec = (r: Rec) => `${JSON.stringify(r)}\n`
  const now = Date.now()
  await h.write(
    `.demo/sessions/${ID1}.json`,
    rec({ cwd: app, title: 'Fix login', at: now - 60_000, said: 'fix the login page' }),
  )
  await h.write(
    `.demo/sessions/${ID2}.json`,
    rec({ cwd: web, title: 'Dark mode', at: now - 3 * DAY, said: 'add dark mode' }),
  )
  await h.write(
    `.demo/sessions/${ID3}.json`,
    rec({ cwd: tool, title: 'Old tool', at: now - 90 * DAY, said: 'old login tool' }),
  )
  return { app, web, tool }
}

async function withDemo(
  opts: { categories?: ProjectCategoriesDef; history?: FamilyHistory | null },
  fn: (
    rt: Awaited<ReturnType<typeof createRuntime>>,
    dirs: Awaited<ReturnType<typeof seed>>,
  ) => Promise<void>,
) {
  await withFakeHome(async (h) => {
    const dirs = await seed(h)
    const def = demoFamily(opts.history === null ? {} : { history: opts.history ?? demoHistory })
    const cats = opts.categories
    const rt = await createRuntime({
      env: h.env,
      builtins: [
        ...BUILTIN_PLUGINS,
        asBuiltin(demoPlugin(def, cats ? (api) => api.projectCategories(cats) : undefined)),
      ],
    })
    try {
      await fn(rt, dirs)
    } finally {
      await closeHistory(rt)
    }
  })
}

describe('Session History from a plugin Family', () => {
  it('lists, searches and opens the sessions its reader gives, with its own command to continue', async () => {
    await withDemo({}, async (rt, { app }) => {
      const r = await searchHistory(rt, { since: 'all' }, { wait: true })
      assert.deepEqual(
        r.sessions.map((s) => s.sessionId),
        [ID1, ID2, ID3],
      )
      const s = r.sessions[0]!
      assert.equal(s.account, 'demo:main')
      assert.equal(s.project, app)
      assert.match(s.continueCommand, /sideby run demo:main -- --continue-chat demo-0001$/)
      const found = await searchHistory(rt, { q: 'login', since: 'all' })
      assert.deepEqual(found.sessions.map((x) => x.sessionId).sort(), [ID1, ID3])
      const shown = await historyShow(rt, ID1)
      assert.deepEqual(
        shown.messages.map((m) => m.text),
        ['fix the login page', 'done'],
      )
    })
  })
})
