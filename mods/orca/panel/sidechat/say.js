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
  /** ADR-0163: which earlier questions sideby tells the next one about. */
  const goesAlong = (x) =>
    x.status === 'done' || x.steps?.length > 0 || (x.status === 'stopped' && Boolean(x.answer?.trim()))
  /** ADR-0161: whether earlier questions, which go along with the next one, have pictures this account cannot see. */
  const blindBefore = (s, a) =>
    a?.images === false &&
    (chats.get(s.id)?.turns ?? []).some((x) => goesAlong(x) && x.files?.some(side.draft.isPicture))
  /** ADR-0161: what stands in the way of the next question, above the box: a choice not kept, a picture nobody would see. */
  function drawSay(s, a) {
    const cannot = blind(s, a) ? fill(t.blindText, { tool: familyName(a.family) }) : ''
    const before = !cannot && blindBefore(s, a) ? fill(t.blindBefore, { tool: familyName(a.family) }) : ''
    s.early = Boolean(s.early && s.draft.trim() && side.asking.busyHere())
    const { pickSaid: x } = s
    // WHY: it is about one answerer; with another one on screen by now it would say what is not so.
    const holds = x?.now && a?.ref === x.now.ref && a.model === x.now.model && a.effort === x.now.effort
    // WHY: two ids can have one name (`opus` and the version it stands for); on screen nothing changed then.
    const { nameBy, sayEffort } = side.who
    const model = holds && nameBy(x.from.ref, x.from.model) !== nameBy(a.ref, a.model)
    const effort = holds && sayEffort(x.from.effort) !== sayEffort(a.effort)
    const other = [model && 'model', effort && 'effort'].filter(Boolean)
    const said = side.problems.sayChanges(x?.from, a, other).map((y) => `${y}${t.fullStop.trim()}`)
    const switched = said.join(t.fullStop.slice(1))
    const line = (text) => text && el('p', { class: 'c-note', role: 'status' }, text)
    fillBox(sayBox, s, [s.pickError?.text, switched, cannot, before, s.early], () => [
      s.pickError && el('p', { class: 'c-note warn', role: 'alert' }, s.pickError.text),
      line(!s.pickError && switched),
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
      line(before),
      line(s.early && t.stillBusy),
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
