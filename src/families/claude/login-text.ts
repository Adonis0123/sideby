// The words Claude Code uses when an Account's sign-in is gone (ADR-0071, ADR-0158). Leaf module: the handoff hook
// loads it on every tool call.

/**
 * ADR-0071: phrases Claude Code is known to use for an expired login, compared in lower case with every run of spaces and
 * punctuation as one space. A `/login` hint or "Invalid API key" alone is not one: that is a different problem.
 */
export const EXPIRY_PHRASES = [
  'login reached its time limit',
  'oauth session expired and could not be refreshed',
  'oauth access token has expired',
] as const

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** ADR-0158: refusals with another cause, whatever else the text says: a 403, a wrong key or token, no network. */
const OTHER_CAUSE =
  /\b403\b|invalid (?:api key|bearer token|x-api-key|token)|network|proxy|timed? ?out|fetch failed|\bE(?:CONN|NOTFOUND|TIMEDOUT|AI_AGAIN)/i

/** ADR-0071: whether a Host message says the login expired, by the phrases above. */
export function saysLoginExpired(text: string): boolean {
  if (OTHER_CAUSE.test(text)) return false
  const t = ` ${plain(text)} `
  return EXPIRY_PHRASES.some((p) => t.includes(` ${p} `))
}

/** ADR-0158: whether a failed turn says the sign-in is gone: expired, or none stored any more. */
export function saysLoginLost(...texts: string[]): boolean {
  if (texts.some((t) => OTHER_CAUSE.test(t))) return false
  return texts.some((t) => saysLoginExpired(t) || /^not logged in(?: please run login)?$/.test(plain(t)))
}
