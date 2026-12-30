const SETTLE_MS = 500
const LONGEST_MS = 2_000
/** WHY: ADR-0165: as in sideby, which refuses a longer one; looked at here too, since Orca drops a message over 64 KiB unsaid. */
const MAX_CHARS = 12_000

/** ADR-0165: half a second after the last change, never over two seconds after the `first` one that is not saved yet. */
export const dueIn = (now, first) => Math.max(0, Math.min(SETTLE_MS, first + LONGEST_MS - now))

export const EMPTY = { question: '' }
export const tooLong = (body) => body.question.length > MAX_CHARS
const nothingIn = (body) =>
  !body.question.trim() && !Object.values(body).some((x) => Array.isArray(x) && x.length)

/** WHY: an empty box keeps its draft while its words are on their way as a question, or while it says which files are gone. */
export const ASKED = 'asked'
export const LOST = 'lost'
/**
 * ADR-0165: what a box holds, as one text to compare: its body, or '' for nothing. A draft is up to date while this is
 * what sideby was last asked to keep, whether or not it has answered.
 */
export const wantOf = (body, { asked, lost } = {}) =>
  !nothingIn(body) ? JSON.stringify(body) : asked ? ASKED : lost ? LOST : ''
