export const FIX = { old: 'sideby update', missing: 'npm install -g sideby' }
export const SAID_MS = 1_800
export const MOVE_MS = 160
export const MAC = /mac/i.test(globalThis.navigator?.platform ?? '')
export const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''))
export const keyOf = (s) => `${s.account} ${s.sessionId}`
export const isDraft = (id) => id.startsWith('new')
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
/** ADR-0150: why an account cannot answer, as a code; a sideby from before it had one says it in words only. */
export const reasonOf = ({ code, why = '' }) =>
  code ??
  (/not signed in/i.test(why)
    ? 'not-signed-in'
    : /safe way/i.test(why)
      ? 'no-safe-way'
      : /address of its API/i.test(why)
        ? 'api-unsupported'
        : undefined)
const roomLeft = (a) => a.canAnswer && !(a.usedPercent >= 100)
export const leastUsed = (list) =>
  list.filter(roomLeft).toSorted((a, b) => (a.usedPercent ?? 0) - (b.usedPercent ?? 0))[0]
/** ADR-0150: whose service an account is, or the session's own (`source`): one with its own key is a service of its own. */
export const serviceOf = ({ ref, family, api, known }) =>
  known === false ? `? ${ref}` : api ? `api ${ref}` : family
/**
 * ADR-0150: whether what would answer `now` is what stood on the screen at the click. With nobody there, only the service
 * that sees the session already needs no look first.
 */
export function sameAnswer(shown, now) {
  if (!shown) return now.service === now.source
  return ['ref', 'service', 'source', 'model', 'effort', 'read'].every(
    (k) => (shown[k] ?? '') === (now[k] ?? ''),
  )
}
/** ADR-0150: what an account can be asked with belongs to its service too. */
export const modelsKey = (a) => `${serviceOf(a)} ${a.ref}`
/**
 * ADR-0150, ADR-0161: how a request says who answers. sideby itself looks up whom the session or the user's choice means
 * now; only an answer meant for one Account (`fixed`) names it. `expect` is what is on screen: when that is not what
 * sideby finds, nothing starts. A choice is kept when it is made, so a question never makes one.
 */
export function namedChoice({ ref, service, source, api, pinned, fixed, model = '', effort = '', read }) {
  const reads = read ? { read } : {}
  return {
    ...(fixed
      ? // WHY: an account with its own key takes no model; the one it has is only looked at.
        { account: ref, ...(model && !api ? { model } : {}), effort: api ? '' : effort }
      : pinned
        ? {}
        : { follow: true }),
    ...reads,
    expect: { account: ref, service, source, model, effort, ...reads },
    remember: false,
    rememberRead: false,
  }
}
/** WHY: ADR-0161: a sideby from before it names only who is next; its own proposal is then what holds unasked. */
export function followed(got) {
  if (got.follow || got.pin || !got.next) return got
  const from =
    got.read === 'whole' && got.whole?.can ? got.whole : got.accounts.find((a) => a.ref === got.next)
  if (!from) return got
  return { ...got, follow: { account: from.account ?? got.next, model: from.model, effort: from.effort } }
}
/**
 * ADR-0161: the files a paste brings, none when it is text: cells of a spreadsheet come with a picture of themselves, and a
 * copied file comes with its name as text.
 */
export function pastedFiles(data) {
  const files = [...(data?.files ?? [])]
  const text = files.length ? data.getData('text/plain').trim() : ''
  return !text || files.some((f) => f.name && text.includes(f.name)) ? files : []
}
/** ADR-0161: files beside words, as `sideBackIn` has quotes: what comes back goes before what was added since. */
export const filesBack = (box, back) => [...back, ...box.filter((x) => !back.some((y) => y.id === x.id))]
/**
 * ADR-0150: what a read brought, joined to what is held: a late read takes back neither a newer question nor an end.
 * `before`: the questions held when the read was asked for; one it leaves out is gone, any other came after it.
 */
export function joinTurns(held = [], got = [], before = new Set()) {
  const mine = new Map(held.map((t) => [t.id, t]))
  const joined = got.map((t) => {
    const h = mine.get(t.id)
    if (!h || t.status !== 'answering') return t
    return h.status !== 'answering' || h.answer.startsWith(t.answer) ? h : t
  })
  const known = new Set(got.map((t) => t.id))
  return [...joined, ...held.filter((t) => !known.has(t.id) && !before.has(t.id))]
}
/** WHY: two accounts can hold a session with the same id; a row of the panel names its account by the label. */
export const isRowOf = (row, session) =>
  row.sessionId === session.sessionId &&
  (row.account === session.accountLabel || row.account === session.account)
