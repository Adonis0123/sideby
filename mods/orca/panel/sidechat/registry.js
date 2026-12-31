/** WHY: every place a feature can add to, so a feature stands in its own folder and edits no other part; README.md says what each takes. */
const PLACES = [
  'item',
  'ask',
  'tray',
  'tool',
  'key',
  'strip',
  'menu',
  'attach',
  'part',
  'row',
  'act',
  'icon',
  'problem',
  'cure',
  'keeper',
]
const MOMENTS = [
  'shown',
  'hidden',
  'opened',
  'loaded',
  'tab',
  'typed',
  'boxed',
  'sent',
  'ended',
  'closed',
  'stopping',
  'gone',
  'unsent',
  'refused',
  'kept',
]

/** WHY: made anew for each view: one page can hold two, and what one adds must not show in the other. */
export function createRegistry() {
  const parts = new Map(PLACES.map((x) => [x, []]))
  const heard = new Map(MOMENTS.map((x) => [x, []]))
  const known = (map, name) => {
    if (!map.has(name)) throw new Error(`side chat: "${name}" is none of ${[...map.keys()].join(', ')}`)
    return map.get(name)
  }
  const all = (place) => known(parts, place)
  const get = (place, id) => all(place).find((x) => x.id === id)
  return {
    add(place, part) {
      if (get(place, part.id)) throw new Error(`side chat: two parts are the ${place} "${part.id}"`)
      all(place).push(part)
      all(place).sort((a, b) => (a.order ?? 50) - (b.order ?? 50))
    },
    all,
    get,
    on: (moment, run) => void known(heard, moment).push(run),
    tell(moment, ...about) {
      // WHY: what listens is beside the point of what happened; it must not keep a Stop or the next read from going on.
      for (const run of known(heard, moment))
        try {
          run(...about)
        } catch (err) {
          console.error(err)
        }
    },
  }
}
