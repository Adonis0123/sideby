// ADR-0141: which workflows that come with sideby are offered for a set of skill names, and where a name goes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SkillGuide } from './skill-list.ts'
import { guideOf } from './skill-list.ts'
import { offeredWorkflows } from './skill-workflows.ts'

const offer = (names: string[]) => {
  const found = new Map(names.map((n) => [n, n]))
  return offeredWorkflows([], names, (g: SkillGuide) => guideOf(g, found))
}

test('Idea to ship places each skill by the words of its name, and a pack needs half its steps', () => {
  const all = offer([
    'grill-me',
    'writing-plans',
    'executing-plans',
    'systematic-debugging',
    'requesting-code-review',
    'deploy',
    'pdf',
  ])
  assert.deepEqual(
    all.map((w) => w.id),
    ['superpowers', 'common'],
  )
  assert.deepEqual(
    all[1]?.flow[0]?.steps.map((s) => [s.nodes[0]?.label, s.nodes[0]?.skills]),
    [
      ['Clarify', ['grill-me']],
      ['Plan', ['writing-plans']],
      ['Build', ['executing-plans']],
      ['Fix a bug', ['systematic-debugging']],
      ['Review', ['requesting-code-review']],
      ['Ship', ['deploy']],
    ],
  )
  assert.deepEqual(offer(['pdf', 'code-review']), [])
})
