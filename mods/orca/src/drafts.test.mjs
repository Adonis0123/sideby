// ADR-0163: when a side chat's box is kept, and when what was kept goes (`orca plugin test mods/orca`).
import { assert, test } from 'orca/testing'
import { dueIn, nextStep } from '../panel/sidechat/features/drafts/when.js'

test('a box is kept half a second after the last change, and at the latest two seconds after the first', () => {
  const first = 10_000
  assert.equal(dueIn(first, first), 500)
  assert.equal(dueIn(first + 1_400, first), 500)
  assert.equal(dueIn(first + 1_700, first), 300)
  assert.equal(dueIn(first + 5_000, first), 0)
})

test('only a box that is not as sideby has it is sent, and a draft goes only when the box is empty', () => {
  const box = (question, more) => ({ question, ...more })
  const step = (body, stored = '', sending = false) => nextStep({ body, stored, sending })
  const same = box('why?', { quotes: ['a line'] })
  assert.equal(step(same), 'save')
  assert.equal(step(same, JSON.stringify(same)), 'none')
  assert.equal(step(box('why?'), JSON.stringify(same)), 'save')
  assert.equal(step(same, null), 'save', 'after a save that failed nobody knows what is kept')
  assert.equal(step(box('', { files: [{ id: 'f', name: 'a.md' }] })), 'save', 'a file alone is a draft')
  assert.equal(step(box(' \n')), 'none')
  assert.equal(step(box(' \n'), JSON.stringify(same)), 'clear')
  assert.equal(step(box(''), null), 'clear')
  assert.equal(step(box(''), JSON.stringify(same), true), 'none', 'its question is on the way')
  assert.equal(step(box('and?'), '', true), 'wait')
  assert.equal(step(box('x'.repeat(12_000))), 'save')
  assert.equal(step(box('x'.repeat(12_001))), 'long')
})
