const SINGLE = /[\u2018\u2019\u201a\u201b\u2032\u2035\u2039\u203a\uff07]/g
const DOUBLE = /[\u201c\u201d\u201e\u201f\u2033\u2036\u00ab\u00bb\uff02]/g
const plain = (text) =>
  text.replace(SINGLE, "'").replace(DOUBLE, '"').toLowerCase().replaceAll('\u03c2', '\u03c3')

/**
 * WHY: as in Orca Chat (Orca 1.4.323) the case of a letter and the kind of a quote mark do not matter. A few letters get
 * longer in lower case; `from` and `to` then say where each sign of `text` stood, and are missing where nothing moved.
 */
export function fold(text) {
  const whole = plain(text)
  if (whole.length === text.length) return { text: whole }
  const from = []
  const to = []
  let out = ''
  let at = 0
  for (const sign of text) {
    const low = plain(sign)
    for (let i = 0; i < low.length; i++) {
      from.push(at)
      to.push(at + sign.length)
    }
    out += low
    at += sign.length
  }
  return { text: out, from, to }
}

/** WHY: a field with spaces alone looks empty, so it finds nothing; elsewhere they count as typed. */
export const wordOf = (typed) => (typed.trim() ? plain(typed) : '')

export function placesOf({ text, from, to }, word) {
  const out = []
  if (!word) return out
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + word.length))
    out.push([from ? from[i] : i, to ? to[i + word.length - 1] : i + word.length])
  return out
}
