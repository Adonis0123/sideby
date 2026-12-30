const SETTLE_MS = 500
const LONGEST_MS = 2_000
/** WHY: ADR-0163: as in sideby, which refuses a longer one; looked at here too, since Orca drops a message over 64 KiB unsaid. */
const MAX_CHARS = 12_000

export const EMPTY = { question: '' }
const nothingIn = (body) =>
  !body.question.trim() && !Object.values(body).some((x) => Array.isArray(x) && x.length)

/** ADR-0163: half a second after the last change, never over two seconds after the `first` one that is not saved yet. */
export const dueIn = (now, first) => Math.max(0, Math.min(SETTLE_MS, first + LONGEST_MS - now))

/**
 * ADR-0163: what is to be done about the box `body`. `stored` is what sideby has of it as JSON, '' when it has nothing
 * and `null` when that is not known; `sending`: what was in the box is on its way as a question.
 */
export function nextStep({ body, stored, sending }) {
  if (nothingIn(body)) return sending || stored === '' ? 'none' : 'clear'
  if (sending) return 'wait'
  if (body.question.length > MAX_CHARS) return 'long'
  return JSON.stringify(body) === stored ? 'none' : 'save'
}
