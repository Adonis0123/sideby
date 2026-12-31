/** ADR-0170: a question waits for at most this long; nothing counts it down, it is looked at when the answer ends. */
export const WAIT_MS = 30 * 60_000
/** WHY: as in sideby, which refuses a longer question; looked at here so that one is never made to wait for a refusal. */
export const MAX_QUESTION = 8_000

/**
 * ADR-0170: what a question that waits does when its page learns how its side chat stands. `card`: `behind` the turn it
 * waits for, `at` when it was submitted, `account`, `service` and `tools` of who answers as its user saw them, `held` why it
 * does not go by itself any more, `going` it is on its way. `now`: the newest turn of the side chat as sideby said it,
 * whether its tab is open, whether another question is on its way, who would answer, the time.
 *
 * Answers `go` (ask it, once), `wait`, `keep` (nothing changes), or the reason it is held from now on. Only `go` sends
 * something, and only this function says `go`: for the turn the question was submitted behind, ended whole.
 */
export function settle(card, now) {
  if (card.held || card.going) return 'keep'
  const { turn } = now
  if (!turn) return 'wait'
  if (turn.id !== card.behind) return 'moved'
  if (turn.status === 'answering') return 'wait'
  if (turn.status === 'stopped' || turn.stopAsked) return 'stopped'
  if (turn.status !== 'done') return 'failed'
  if (now.at - card.at > WAIT_MS) return 'late'
  if (!now.open) return 'closed'
  if (now.sending) return 'moved'
  const { who } = now
  if (!who || ['account', 'service', 'tools'].some((k) => who[k] !== card[k])) return 'who'
  return 'go'
}
