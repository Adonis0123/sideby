import { didThings } from '../../rules.js'
import { createSteps } from './steps.js'
import { createWant } from './want.js'

/** ADR-0163: what an answer did with tools, and what it waits for the user to allow or to say. */
export default function tools(side) {
  const { el, text: t } = side.host
  side.add('part', { id: 'steps', order: 10, at: 'before', ...createSteps(side) })
  side.add('part', { id: 'want', order: 10, at: 'after', ...createWant(side) })
  side.add('row', {
    id: 'stays',
    order: 45,
    draw: (_s, turn, { phase }) =>
      phase === 'failed' && didThings(turn) && el('div', { class: 'c-note', key: 'stays' }, t.doneStays),
  })
  side.add('row', {
    id: 'folder',
    order: 72,
    draw: (_s, turn, { growing }) =>
      !growing &&
      turn.answer &&
      turn.toolsWhy === 'folder-gone' &&
      el('div', { class: 'c-note', key: 'folder' }, t.folderGone),
  })
}
