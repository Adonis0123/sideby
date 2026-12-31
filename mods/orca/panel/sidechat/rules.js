export const FIX = { old: 'sideby update', missing: 'npm install -g sideby' }
export const SAID_MS = 1_800
export const MOVE_MS = 160
export const MAC = /mac/i.test(globalThis.navigator?.platform ?? '')
/** WHY: Orca takes the platform's own close key (Mod+W) for its tab before a panel sees it (Orca 1.4.327), so Shift goes with it. */
export const CLOSE_KEY = MAC
  ? { says: '⇧⌘W', aria: 'Meta+Shift+W' }
  : { says: 'Ctrl+Shift+W', aria: 'Control+Shift+W' }
export const isCloseKey = (ev) =>
  (MAC ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey) &&
  ev.shiftKey &&
  !ev.altKey &&
  ev.key.toLowerCase() === 'w'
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
  // WHY: ADR-0163: an answer that may act is never started for someone who saw one that only reads.
  if (Boolean(shown.tools) !== Boolean(now.tools)) return false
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
export function namedChoice({
  ref,
  service,
  source,
  api,
  pinned,
  fixed,
  model = '',
  effort = '',
  read,
  tools,
}) {
  const reads = read ? { read } : {}
  return {
    ...(fixed
      ? // WHY: an account with its own key takes no model; the one it has is only looked at.
        { account: ref, ...(model && !api ? { model } : {}), effort: api ? '' : effort }
      : pinned
        ? {}
        : { follow: true }),
    ...reads,
    // WHY: ADR-0163: a sideby from before side chats had tools says nothing of them, and refuses what it does not know.
    expect: {
      account: ref,
      service,
      source,
      model,
      effort,
      ...reads,
      ...(tools === undefined ? {} : { tools }),
    },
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
    if (h.status !== 'answering') return h
    // WHY: ADR-0163: words written before a step leave the answer and become a step, so more steps are the later state.
    // WHY: both numbers only ever grow, so of two with as many steps the one that dropped more is the later.
    const more = stepCount(h) - stepCount(t) || (h.stepsLeftOut ?? 0) - (t.stepsLeftOut ?? 0)
    const base = more > 0 || (!more && h.answer.startsWith(t.answer)) ? h : t
    // WHY: the later of the two has the whole list; the other can only know that a step in it has ended.
    const ended = new Map(
      (base === h ? t : h).steps?.flatMap((x) => (x.status === 'running' ? [] : [[x.id, x]])),
    )
    const steps = base.steps?.map((x) => (x.status === 'running' && ended.get(x.id)) || x)
    return same(steps, base.steps) ? base : { ...base, steps }
  })
  const known = new Set(got.map((t) => t.id))
  return [...joined, ...held.filter((t) => !known.has(t.id) && !before.has(t.id))]
}
/** ADR-0163: how much of the time of an answer was the user's, up to now; `waitsAt` is when the wait still open was heard of. */
export const waitedOf = ({ waitedMs = 0, waitsAt }) =>
  waitedMs + (waitsAt === undefined ? 0 : performance.now() - waitsAt)
export function putWait(turn, open) {
  if (Boolean(open) === (turn.waitsAt !== undefined)) return
  turn.waitedMs = waitedOf(turn)
  turn.waitsAt = open ? performance.now() : undefined
}
/** ADR-0163: what an answer did may have changed something, so it stays in sight however the answer ended. */
export const didThings = (turn) => Boolean(turn.steps?.some((x) => x.kind !== 'note'))
const stepCount = ({ steps, stepsLeftOut = 0 }) => (steps?.length ?? 0) + stepsLeftOut
/**
 * ADR-0163: a step that came or changed, in its place. What goes is sideby's to say: `oldest` is the first step it still
 * keeps, `stepsLeftOut` how many went before it. `late`: the event waited for a read, which can be the later of the two.
 */
export function withStep(
  { steps = [], stepsLeftOut: left = 0 },
  { step, oldest, stepsLeftOut },
  late = false,
) {
  const now = stepsLeftOut ?? left
  const was = step && steps.find((x) => x.id === step.id)
  let next = steps
  if (was)
    next = steps.map((x) => (x === was && (step.status !== 'running' || x.status === 'running') ? step : x))
  // WHY: a step the read left out was dropped since; it must not come back at the end of the list.
  else if (step && !(late && now < left)) next = [...steps, step]
  const at = next.findIndex((x) => x.id === oldest)
  // WHY: a step not known here is newer than all that are, except for the one the event brings.
  if (now >= left && at >= 0) next = next.slice(at)
  else if (now > left) next = next.filter((x) => x.id === step?.id)
  const count = Math.max(now, left)
  return { steps: next, ...(count ? { stepsLeftOut: count } : {}) }
}
/** ADR-0163: what a tool does, for its icon and its plain word. */
const DOES = {
  run: ['Bash', 'PowerShell'],
  read: ['Read', 'NotebookRead'],
  change: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'],
  search: ['Grep', 'Glob', 'LS', 'ToolSearch'],
  web: ['WebFetch', 'WebSearch'],
  skill: ['Skill', 'SlashCommand'],
  helper: ['Task', 'Agent'],
  question: ['AskUserQuestion'],
}
/** ADR-0163: what a step does as one of the kinds with a word of its own, and the name of any other tool as people read it. */
export function stepDoes({ kind, tool = '' }) {
  if (kind === 'note') return { does: 'note', tool: '' }
  const does = Object.keys(DOES).find((k) => DOES[k].includes(tool)) ?? 'other'
  const [, server, operation] = /^mcp__(.+?)__(.+)$/.exec(tool) ?? []
  // WHY: this is what a user says yes to, so the name stands as it is: two tools never look like one.
  return { does, tool: server ? `${server}: ${operation}` : tool }
}
/** WHY: two accounts can hold a session with the same id; a row of the panel names its account by the label. */
export const isRowOf = (row, session) =>
  row.sessionId === session.sessionId &&
  (row.account === session.accountLabel || row.account === session.account)
