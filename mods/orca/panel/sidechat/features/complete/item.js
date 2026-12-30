import { fill } from '../../rules.js'

const words = (name) =>
  name
    .split(/[-_]/)
    .filter(Boolean)
    .map((x) => x[0].toUpperCase() + x.slice(1))
    .join(' ')
/** WHY: Orca Chat shows a chosen skill so: `shop-cart` reads "Shop Cart", and one of a plugin names that behind it. */
function labelOf(name) {
  const own = name.replace(/^skill:/, '')
  const cut = own.indexOf(':')
  return cut > 0 ? `${words(own.slice(cut + 1))} (${words(own.slice(0, cut))})` : words(own) || name
}

/** ADR-0165: the one skill a question carries, in the box, in the request and beside a question that was sent. */
export function skillItem(side, known) {
  const { el, text: t } = side.host
  const { icon, fillBox } = side.kit
  const { input, box, drawComposer } = side.composer
  const node = el('div', { class: 'f-complete-box' })
  const named = (list) => list.map(({ name }) => ({ name }))
  const pill = (name) => [
    icon('skill', 12),
    el('span', { class: 'c-unseen' }, fill(t.completeSkill, { name: labelOf(name) })),
    el('span', { class: 'f-complete-pill-name', 'aria-hidden': 'true' }, labelOf(name)),
  ]
  const tip = (name) => [name, known(name)?.hint].filter(Boolean).join('\n')
  function drop(s) {
    s.skills = []
    drawComposer()
    input.focus({ preventScroll: true })
  }
  side.add('item', {
    id: 'skills',
    order: 40,
    limit: 1,
    placeholder: t.completeHint,
    toAsk: named,
    fromAsk: named,
    toWire: named,
    still: named,
    idsOf: (list) => list.map((x) => x.name),
    // WHY: the one chosen since the question left is the newer choice.
    back: (list, was) => (list.length ? list : was),
    sent: (list) => list.map((x) => el('div', { class: 'f-complete-pill', title: x.name }, pill(x.name))),
  })
  side.add('tray', {
    id: 'skills',
    order: 40,
    node,
    draw: (s) =>
      fillBox(
        node,
        s,
        s.skills.map((x) => tip(x.name)),
        () =>
          s.skills.map(({ name }) => {
            const label = fill(t.completeDrop, { name })
            return el(
              'div',
              { class: 'f-complete-pill', title: tip(name) },
              pill(name),
              el(
                'button',
                {
                  class: 'f-complete-x',
                  type: 'button',
                  title: label,
                  'aria-label': label,
                  onclick: () => drop(s),
                },
                icon('clear', 12),
              ),
            )
          }),
      ),
  })
  side.add('row', {
    id: 'skill-cut',
    order: 5,
    draw: (_, turn) => {
      const cut = turn.skills?.find((x) => x.cut)
      return cut && el('p', { class: 'c-note', key: 'skill-cut' }, fill(t.completeCut, { name: cut.name }))
    },
  })
  // WHY: as in Orca Chat, where the skill stands in the text, Backspace takes out what is right before the caret.
  side.add('key', {
    id: 'skills',
    order: 20,
    take(ev, s) {
      const { to } = box.caret()
      if (ev.key !== 'Backspace' || ev.repeat || to !== 0 || !s?.skills.length) return false
      ev.preventDefault()
      drop(s)
      return true
    },
  })
  for (const id of ['skill-gone', 'skill-unreadable'])
    side.add('problem', { id, cures: ['without-skill', 'edit'] })
  side.add('cure', {
    id: 'without-skill',
    asks: true,
    make: (s, err) => [
      t.completeWithout,
      () => {
        // WHY: a question that came back is asked as the box says it now, so the skill has to leave the box.
        if (s.error?.back && side.draft.sameAsk(err, s.error)) s.error.skills = s.skills = []
        void side.asking.retry(s, { ...err, skills: [] })
        side.composer.takeFocus()
      },
    ],
  })
}
