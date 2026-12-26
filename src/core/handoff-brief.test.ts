// Finishing the Handoff Brief (spec §3.17): where its text comes from, the repository state, the file mode, and a
// first prompt that carries only the path.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { firstPrompt } from '../handoff/messages.ts'
import { ASSEMBLED_NOTE, finishBrief, gitSection, UNFINISHED_NOTE } from './handoff-brief.ts'
import { BRIEF_DONE } from './handoff-chain.ts'
import { isHandoffBoilerplatePrompt } from './handoff-title.ts'

// WHY: under a git hook these name the real repository, and `git init` and `git add` here would write to it.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name]

const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' }

describe('gitSection', () => {
  it('lists the branch and uncommitted files in a repository, and is empty elsewhere', async () => {
    await withFakeHome(async (h) => {
      const repo = h.path('repo')
      await h.write('repo/a.txt', 'a\n')
      execFileSync('git', ['init', '-q', '-b', 'feat/x', repo], { env: gitEnv })
      const text = await gitSection(repo)
      assert.match(text, /Repository state/)
      assert.match(text, /\?\? a\.txt/)
      assert.equal(await gitSection(h.path('.')), '')
    })
  })
})

describe('finishBrief', () => {
  it('keeps the session’s Brief (mode 600, records added under an unfinished one), else the user’s, else sideby’s assembly with a warning', async () => {
    await withFakeHome(async (h) => {
      const done = `# Goal\nShip it\n${BRIEF_DONE}\n`
      const target = await h.write('chain/1-claude-001.md', done)
      const r = await finishBrief({ target, ready: {}, assembled: 'unused', cwd: h.path('.') })
      assert.equal(r.source, 'agent', 'finished session Brief')
      assert.equal(
        await readFile(target, 'utf8'),
        done,
        'finished session Brief: nothing added outside a repository',
      )
      assert.equal((await stat(target)).mode & 0o777, 0o600, 'finished session Brief')
    })
    await withFakeHome(async (h) => {
      const target = await h.write('chain/1-claude-001.md', '# Goal\nShip it\n')
      const r = await finishBrief({ target, ready: {}, assembled: '## Task\nX\n', cwd: h.path('.') })
      assert.equal(r.source, 'agent', 'unfinished session Brief')
      assert.equal(
        await readFile(target, 'utf8'),
        `# Goal\nShip it\n\n${UNFINISHED_NOTE}\n\n## Task\nX\n`,
        'unfinished session Brief keeps sideby’s records under it',
      )
    })
    await withFakeHome(async (h) => {
      const mine = await h.write('mine.md', 'my notes\n')
      const target = h.path('chain/1.md')
      await h.write('chain/.keep', '')
      assert.equal(
        (await finishBrief({ target, ready: { brief: mine, briefSource: 'user' }, cwd: h.path('.') })).source,
        'user',
      )
      assert.equal(await readFile(target, 'utf8'), 'my notes\n')
      const other = h.path('chain/2.md')
      const r = await finishBrief({ target: other, ready: {}, assembled: '## Task\nX\n', cwd: h.path('.') })
      assert.equal(r.source, 'sideby')
      assert.equal(r.rawHead, undefined)
      const text = await readFile(other, 'utf8')
      assert.ok(text.startsWith(ASSEMBLED_NOTE))
      assert.match(text, /## Task/)

      const bigBrief = await h.write('big.md', `# Big brief\n\n${'a'.repeat(1024 * 1024 + 1)}\n`)
      const bigOut = h.path('chain/3.md')
      const bigRes = await finishBrief({
        target: bigOut,
        ready: { brief: bigBrief, briefSource: 'user' },
        cwd: h.path('.'),
      })
      assert.equal(bigRes.source, 'user')
      assert.ok(bigRes.rawHead?.startsWith('# Big brief'))

      const partialTarget = await h.write('chain/4.md', 'Body only without heading\n')
      const partialRes = await finishBrief({
        target: partialTarget,
        ready: {},
        assembled: '# Heading from assembled transcript\n',
        cwd: h.path('.'),
      })
      assert.equal(partialRes.source, 'agent')
      assert.equal(partialRes.rawHead, 'Body only without heading\n')
    })
  })
})

describe('firstPrompt', () => {
  it('names the previous account and the Brief path, not its text, says why and how to hand on, and to check before repeating an outside action', () => {
    const p = firstPrompt('claude:001', '/state/handoffs/c/2-claude-002.md', 'threshold')
    assert.match(p, /claude:001/)
    assert.match(p, /\/state\/handoffs\/c\/2-claude-002\.md/)
    assert.match(firstPrompt('claude:008', '/b.md', 'threshold'), /because its quota ran low/)
    assert.match(firstPrompt('claude:008', '/b.md', 'limit'), /because its quota ran out/)
    const manual = firstPrompt('claude:008', '/b.md', 'manual')
    assert.match(manual, /because the user asked to hand over/)
    assert.doesNotMatch(manual, /quota/)
    assert.match(manual, /sideby handoff ready --to <account>/)
    const limit = firstPrompt('claude:008', '/b.md', 'limit')
    assert.match(limit, /check the working tree, git history and any remote state/)
    assert.match(limit, /do not repeat one that already happened/)
    // ADR-0134: a Brief sideby put together names no language, but quotes the user.
    assert.match(limit, /Answer the user in the language the brief names or quotes them in\.$/)
    // Session History still tells it from what a person typed, with and without a task title.
    assert.equal(isHandoffBoilerplatePrompt(limit), true)
    const titled = firstPrompt('claude:008', '/b.md', 'limit', { taskTitle: '登录页收尾' })
    assert.equal(isHandoffBoilerplatePrompt(titled), true)
  })
})
