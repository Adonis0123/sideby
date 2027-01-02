import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { skillCallsBehind } from './calls.ts'
import { runSkillCallHook } from './hook.ts'

const root = await realpath(await mkdtemp(join(tmpdir(), 'sideby-skill-call-')))
after(() => rm(root, { recursive: true, force: true }))

test('only names behind other text count, and a path or a part of a word is no name (ADR-0177)', () => {
  for (const [text, names] of [
    ['fix this /review', ['review']],
    ['fix\n\n/review ', ['review']],
    ['看一下 /review /ship:it', ['review', 'ship:it']],
    ['/review fix this', []],
    ['/review /ship fix this', []],
    ['/review fix this, then /ship', ['ship']],
    ['a /review b /review', ['review']],
    ['see /usr/bin and and/or https://x.dev/review', []],
    ['so /review, please', ['review']],
    ['看一下/review。再/ship:it', ['review', 'ship:it']],
    ['use "/review" (/ship).', ['review', 'ship']],
    ['./review ~/review src/review /review/x </review>', []],
    ['/', []],
    ['', []],
  ] as const)
    assert.deepEqual(skillCallsBehind(text), names, JSON.stringify(text))
})

test('the AI hears where a named skill is, once a turn, and nothing else comes out (ADR-0177)', async () => {
  const home = join(root, 'me')
  const repo = join(home, 'code', 'app')
  const skill = async (folder: string, name: string) => {
    await mkdir(join(folder, name), { recursive: true })
    await writeFile(join(folder, name, 'SKILL.md'), 'never read')
    return join(folder, name, 'SKILL.md')
  }
  await mkdir(join(repo, '.git'), { recursive: true })
  await mkdir(join(repo, 'src'), { recursive: true })
  const shared = await skill(join(home, '.agents', 'skills'), 'review')
  const inRepo = await skill(join(repo, '.agents', 'skills'), 'deploy')
  const ofAccount = await skill(join(home, '.agy-work', 'cli', 'skills'), 'mine')
  await skill(join(home, 'code', '.agents', 'skills'), 'outside')

  const run = async (input: unknown, family = 'agy') => {
    let out = ''
    const text = typeof input === 'string' ? input : JSON.stringify(input)
    const code = await runSkillCallHook([family, 'PreInvocation'], { HOME: home }, text, {
      write: (s) => (out += s),
    })
    assert.equal(code, 0)
    return out ? (JSON.parse(out).injectSteps[0].systemMessage.systemMessage as string) : ''
  }
  const turn = { invocationNum: 0, cwd: join(repo, 'src') }
  const said = await run({ ...turn, lastUserInput: 'look /review then /deploy and /nothing' })
  assert.deepEqual(
    said.split('\n').map((l) => [/contains \/(\S+),/.exec(l)?.[1], /read (\S+) and/.exec(l)?.[1]]),
    [
      ['review', shared],
      ['deploy', inRepo],
    ],
  )
  const artifacts = join(home, '.agy-work', 'cli', 'brain', 'c1')
  assert.ok(
    (await run({ ...turn, lastUserInput: 'x /mine', artifactDirectoryPath: artifacts })).includes(ofAccount),
  )
  assert.equal(await run({ ...turn, lastUserInput: 'x /mine' }), '', 'not a skill of another Account')
  assert.equal(await run({ ...turn, lastUserInput: 'x /outside' }), '', 'not above the checkout')
  assert.equal(await run({ ...turn, invocationNum: 1, lastUserInput: 'x /review' }), '', 'a later step')
  assert.equal(await run({ ...turn, lastUserInput: '/review x' }), '', 'it runs there by itself')
  assert.equal(await run({ ...turn, lastUserInput: 'x /review' }, 'claude'), '')
  await writeFile(join(repo, '.agents', 'skills.json'), JSON.stringify({ exclude: ['deploy'] }))
  await mkdir(join(home, '.gemini', 'config'), { recursive: true })
  await writeFile(join(home, '.gemini', 'config', 'skills.json'), JSON.stringify({ exclude: ['mine'] }))
  const off = { ...turn, lastUserInput: 'x /deploy /mine /review', artifactDirectoryPath: artifacts }
  assert.match(await run(off), /^[^\n]*contains \/review,[^\n]*$/, 'what the user turned off stays off')
  for (const broken of ['', 'not json', '[]', 'null', { lastUserInput: 7 }])
    assert.equal(await run(broken), '')
})
