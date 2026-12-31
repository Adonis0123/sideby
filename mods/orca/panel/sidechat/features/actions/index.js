export default function actions(side) {
  const { text: t } = side.host
  const { thread } = side.transcript
  /** WHY: a long answer is left at its end; reading it from the start should not mean looking for where it began. */
  function toStart(s, turn) {
    const reply = s.turns.get(turn.id)?.node.querySelector('.c-reply')
    if (!reply) return
    const last = thread.scrollHeight - thread.clientHeight
    const start =
      thread.scrollTop + reply.getBoundingClientRect().top - thread.getBoundingClientRect().top - 8
    const top = Math.min(start, last)
    // WHY: at the end already nothing moves, and no scroll would tell the thread to follow a growing answer again.
    if (Math.abs(top - thread.scrollTop) < 1) return
    s.stick = false
    thread.scrollTo({ top, behavior: side.state.calm() ? 'instant' : 'smooth' })
  }
  side.add('act', {
    id: 'top',
    order: 60,
    draw: (s, turn) => turn.answer && side.kit.iconAct('up', t.toTop, () => toStart(s, turn), { key: 'top' }),
  })
}
