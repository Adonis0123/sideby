import { fill } from './rules.js'

export function createSay(side) {
  const { el, text: t, familyName } = side.host
  const { chats } = side.state
  const { grow, fillBox } = side.kit
  const vendor = el('p', { class: 'c-note c-vendor', hidden: true })
  const vendorBox = el('div', { class: 'c-vendor-box' }, vendor)
  const sayBox = el('div', { class: 'c-say' })
  /** WHY: only what sideby read out of the bytes says what a file is; until then it has no type here. */
  const blind = (s, a) => a?.images === false && s.files.some(side.draft.isPicture)
  /** ADR-0161: whether earlier questions, which go along with the next one, have pictures this account cannot see. */
  const blindBefore = (s, a) =>
    a?.images === false &&
    (chats.get(s.id)?.turns ?? []).some((x) => x.status === 'done' && x.files?.some(side.draft.isPicture))
  /** ADR-0161: what stands in the way of the next question, above the box: a choice not kept, a picture nobody would see. */
  function drawSay(s, a) {
    const cannot = blind(s, a) ? fill(t.blindText, { tool: familyName(a.family) }) : ''
    const before = !cannot && blindBefore(s, a) ? fill(t.blindBefore, { tool: familyName(a.family) }) : ''
    fillBox(sayBox, s, [s.pickError?.text, cannot, before], () => [
      s.pickError && el('p', { class: 'c-note warn', role: 'alert' }, s.pickError.text),
      cannot &&
        el(
          'div',
          { class: 'c-blind', role: 'alert' },
          el('span', null, cannot),
          el(
            'button',
            {
              class: 'btn btn-sm',
              type: 'button',
              'aria-haspopup': 'dialog',
              onclick: () => side.who.openWho(),
            },
            t.other,
          ),
        ),
      before && el('p', { class: 'c-note', role: 'status' }, before),
    ])
  }
  function drawVendor(s, a) {
    const away = a && a.service !== a.source
    const warns = away
      ? fill(a.api ? t.otherApi : t.otherUsed, { tool: familyName(a.family), account: a.label })
      : ''
    if (vendorBox._of === s && vendorBox._key === warns) return
    const moves = vendorBox._of === s
    vendorBox._of = s
    vendorBox._key = warns
    grow(vendorBox, moves, () => {
      vendor.hidden = !away
      vendor.textContent = warns
    })
  }
  side.add('tray', { id: 'vendor', order: 40, at: 'over', node: vendorBox, draw: drawVendor })
  side.add('tray', { id: 'say', order: 50, at: 'over', node: sayBox, draw: drawSay })
  return { blind }
}
