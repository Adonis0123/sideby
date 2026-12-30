// ADR-0163: when a side chat's box is kept, and when what was kept goes (`orca plugin test mods/orca`).
import { assert, test } from 'orca/testing'
import { ASKED, dueIn, LOST, tooLong, wantOf } from '../panel/sidechat/features/drafts/when.js'

test('a box is kept half a second after the last change, and at the latest two seconds after the first', () => {
  const first = 10_000
  assert.equal(dueIn(first, first), 500)
  assert.equal(dueIn(first + 1_400, first), 500)
  assert.equal(dueIn(first + 1_700, first), 300)
  assert.equal(dueIn(first + 5_000, first), 0)
})

test('what a box holds is its body, nothing, or why an empty one keeps its draft', () => {
  const box = (question, more) => ({ question, ...more })
  const same = box('why?', { quotes: ['a line'] })
  assert.equal(wantOf(same), wantOf({ ...same }))
  assert.notEqual(wantOf(same), wantOf(box('why?')))
  assert.equal(wantOf(box(' \n')), '')
  assert.notEqual(wantOf(box('', { files: [{ id: 'f', name: 'a.md' }] })), '', 'a file alone is a draft')
  assert.equal(wantOf(box(''), { asked: true }), ASKED, 'its question is on the way')
  assert.equal(
    wantOf(box('and?'), { asked: true }),
    wantOf(box('and?')),
    'what is typed meanwhile is the box',
  )
  assert.equal(wantOf(box(''), { lost: ['report.md'] }), LOST)
  assert.equal(tooLong(box('x'.repeat(12_000))), false)
  assert.equal(tooLong(box('x'.repeat(12_001))), true)
})
