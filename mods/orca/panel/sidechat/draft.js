export function createDraft(side) {
  const { slots } = side.state

  const kinds = () => side.all('item')
  /** WHY: what goes along with the words of a question, by kind; everything a draft goes through names no kind of its own. */
  const itemsOf = (from) => Object.fromEntries(kinds().map((k) => [k.id, from?.[k.id] ?? []]))
  const hasItems = (s) => kinds().some((k) => s[k.id].length > 0)
  const asIs = (list) => list
  const boxEmpty = (s) => !s.draft.trim() && !hasItems(s) && !s.shooting
  /** WHY: spaces alone are still what the user typed; such a draft is neither used for another question nor left by itself. */
  const untouched = (s) => !s.draft && !hasItems(s) && !s.shooting
  const placeholder = (s) => kinds().findLast((k) => k.placeholder && s[k.id].length)?.placeholder

  // ADR-0150, §3.64 item 19: asking from selected text.
  /** ADR-0150: a question and what it quotes go side by side all the way, so words that look like a quote stay words. */
  const inBox = (s) => ({
    question: s.draft,
    ...Object.fromEntries(kinds().map((k) => [k.id, (k.toAsk ?? asIs)(s[k.id])])),
  })
  const idsOf = (k, asks) => JSON.stringify((k.idsOf ?? asIs)(asks[k.id] ?? []))
  const sameAsk = (a, b) =>
    a.question.trim() === b.question.trim() && kinds().every((k) => idsOf(k, a) === idsOf(k, b))
  const askKey = (asks) => JSON.stringify([asks.question, ...kinds().map((k) => idsOf(k, asks))])
  const boxKey = (s) => askKey(inBox(s))
  const emptyKey = () => askKey({ question: '' })
  /** WHY: what a feature put into a box while it heard `opened` or `loaded` is no change of the user's, so it is not said. */
  const known = (s) => {
    s.boxed = boxKey(s)
  }
  /** WHY: of every tab: a file can arrive, or a removed chat's words can move, in one that is not in front. */
  function tellBoxed() {
    for (const s of [...slots.values()]) {
      if ((s.boxed ?? emptyKey()) === boxKey(s)) continue
      known(s)
      side.tell('boxed', s)
    }
  }
  /** WHY: by what the lists are, not by what is in them: a file that has arrived since is no new one. */
  const leftAs = (s) => {
    const was = s && [s.draft, ...kinds().map((k) => s[k.id])]
    return (now) =>
      was ? [now?.draft, ...kinds().map((k) => now?.[k.id])].every((x, i) => x === was[i]) : !now
  }
  const wireOf = (asks) =>
    Object.fromEntries(
      kinds().flatMap((k) => (asks[k.id]?.length ? [[k.id, (k.toWire ?? asIs)(asks[k.id])]] : [])),
    )
  const draftOf = (asks) => ({
    draft: asks.question,
    ...Object.fromEntries(kinds().map((k) => [k.id, (k.fromAsk ?? asIs)(asks[k.id] ?? [])])),
    full: false,
  })
  const take = (s) => {
    const box = { draft: s.draft, ...itemsOf(s), full: false }
    Object.assign(s, { draft: '', ...itemsOf() }, ...kinds().map((k) => k.fresh))
    return box
  }

  // ADR-0161: files beside the question. One belongs to the draft it was added to, wherever that draft goes.
  const isPicture = (x) => /^image\//.test(x.type ?? '')
  /** WHY: ADR-0161: the slot a draft is in now; none once it is gone, so what was started there goes nowhere else. */
  const homeOf = (s) => {
    let at = s
    while (at?.movedTo) at = at.movedTo
    return [...slots.values()].includes(at) ? at : null
  }
  /** ADR-0161: nothing is asked while a file of the draft is still on its way. */
  const held = (s) => kinds().some((k) => k.waits?.(s))
  const holderOf = (x) => [...slots.values()].find((s) => s.files.includes(x))
  /**
   * WHY: a problem still names what the user has taken out since; that is never asked with again. ADR-0171: a question
   * from the card above the box (`quiet`) is as its card shows it: what is taken out of the box is not taken out of it.
   */
  const stillIn = (s, asks) =>
    asks.quiet
      ? asks
      : {
          ...asks,
          ...Object.fromEntries(kinds().map((k) => [k.id, (k.still ?? asIs)(asks[k.id] ?? [], s)])),
        }
  const joined = (box, back) => {
    const free = Boolean(back) && !box.draft.trim()
    const out = { draft: free ? back.draft : box.draft }
    for (const k of kinds()) {
      const mine = box[k.id]
      const all = free ? (k.back ?? ((x, y) => [...y, ...x]))(mine, back[k.id] ?? []) : mine
      out[k.id] = all.slice(0, k.limit)
      // WHY: ADR-0161: what was added while the question was on its way can be too much beside its own; the user is told.
      if (all.length > k.limit) Object.assign(out, k.over)
    }
    return out
  }
  return {
    askKey,
    boxEmpty,
    draftOf,
    hasItems,
    held,
    holderOf,
    homeOf,
    inBox,
    isPicture,
    itemsOf,
    joined,
    known,
    leftAs,
    placeholder,
    sameAsk,
    stillIn,
    take,
    tellBoxed,
    untouched,
    wireOf,
  }
}
