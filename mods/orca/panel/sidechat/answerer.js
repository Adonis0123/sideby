import { sideFailed, sideNext } from '../shared.js'
import { followed, modelsKey, serviceOf } from './rules.js'

const MODELS_MS = 600_000

export function createAnswerer(side) {
  const { text: t } = side.host
  const { answerers, chats, whosKey, subject, picks, current, lastTurn, ask, slots, models } = side.state

  function accountOf(ref) {
    for (const got of answerers.values()) {
      const hit = got.accounts?.find((a) => a.ref === ref)
      if (hit) return hit
    }
    return undefined
  }
  /** WHY: ADR-0156: a choice on its way is shown in place of who failed, and only one that was saved ends that for good. */
  const lockOf = (s) => sideFailed(chats.get(s.id)?.turns, s.chose) ?? s.after ?? null
  const failedIn = (s) => (s.choosing?.size ? null : lockOf(s))
  /** WHY: a draft can move while a choice is on its way: when that is not saved, it stays with who failed there too. */
  function heir(s, to, after = lockOf(s)) {
    to.after = after
    to.choosing = new Set(s.choosing)
    for (const x of to.choosing) x.add(to)
  }
  const settled = (s, turn) => Object.assign(s, { chose: turn, after: null })
  const sourceOf = (session) => {
    const got = session && answerers.get(whosKey(session))
    return got && serviceOf(got.source)
  }
  /**
   * ADR-0150, ADR-0161: the one place that says who answers: the button shows it, and a click sends it. `only`: an Account
   * of the same service that a button named for this one question: that one or nobody. After a whole answer that failed it
   * is who failed, with the same model, until the user chooses.
   */
  function answerer(s, session = subject()?.session, only = null) {
    const failed = only ? null : failedIn(s)
    const now = wanted(session, only ? { pin: { account: only.ref }, read: 'part' } : {}, failed)
    if (!now || (only && (now.ref !== only.ref || now.service !== only.service))) return null
    return only ? { ...now, fixed: true } : now
  }
  /** ADR-0161: who answers by what the user set, before any failure. */
  function wanted(session, mine = {}, failed = null) {
    const got = session && answerers.get(whosKey(session))
    const next = got && sideNext(got, { ...picks.get(sourceOf(session))?.want, ...mine }, failed ?? undefined)
    if (!next) return null
    const { a, pinned, fixed, model, effort, read } = next
    return {
      ...a,
      pinned,
      fixed,
      model,
      effort,
      service: serviceOf(a),
      source: serviceOf(got.source),
      ...(got.whole ? { read } : {}),
    }
  }
  /**
   * ADR-0161: a choice is sent to sideby when it is made, one after the other; `next` is `{ account, model?, effort? }`,
   * `{ follow: true }` or `{ read }`. When the last one is through, what sideby says counts again.
   */
  function choose(next) {
    const s = current()
    s.pickSaid = ''
    const { session } = subject()
    const service = sourceOf(session)
    const pick = picks.get(service) ?? { want: {}, left: 0, done: Promise.resolve() }
    picks.set(service, pick)
    Object.assign(pick.want, next.read ? { read: next.read } : { pin: next.follow ? null : next })
    pick.left++
    const by = new Set([s])
    s.choosing = new Set(s.choosing).add(by)
    const last = lastTurn(s.id)?.id
    pick.done = pick.done.then(() => keepPick(s, by, session, service, next, last))
    side.now.listing = false
    const a = answerer(s)
    const read = a && readModels(a)
    side.who.drawWho()
    side.composer.drawComposer()
    side.transcript.drawThread()
    return read
  }
  /** ADR-0161: another account goes on with the model and effort the user chose, as far as it is known to have them. */
  async function chooseAccount(a) {
    const { session } = subject()
    const s = current()
    const before = wanted(session)
    const mine = picks.get(sourceOf(session))?.want.pin
    const pin = (before?.pinned && (mine ?? answerers.get(whosKey(session))?.pin)) || {}
    const take = (part) => {
      const read = choose({ account: a.ref, ...part })
      // WHY: what the user never chose is the session's or the account's own, and the button says it.
      const lost = ['model', 'effort'].filter((k) => pin[k])
      const said = side.problems.sayChanges(before, wanted(session), lost)
      s.pickSaid = said.map((x) => `${x}${t.fullStop.trim()}`).join(t.fullStop.slice(1))
      side.composer.drawComposer()
      return read
    }
    const part = carried(pin, before, a)
    await take(part)
    // WHY: the list of the new account came after the choice; a model it does not have would fail the next question.
    const fits = carried(pin, before, a)
    const now = current() === s && subject()?.session === session && wanted(session)
    const stands = now?.pinned && now.ref === a.ref && Object.keys(part).every((k) => now[k] === part[k])
    if (stands && JSON.stringify(fits) !== JSON.stringify(part)) await take(fits)
  }
  function carried({ model, effort }, from, to) {
    if (!from || to.api || from.api || to.family !== from.family) return {}
    const [old, got] = [from, to].map((x) => models.get(modelsKey(x)))
    const known = got?.ok && got.models?.length > 0
    const lists = (x) => x?.ok && x.models?.some((m) => m.id === model)
    // WHY: a name the user typed is in no list; only one the old account lists and this one does not is known to be missing.
    const keeps = model && (!known || lists(got) || !lists(old))
    const efforts = known ? side.who.effortsOf(got, keeps ? model : to.model) : null
    const fits = effort !== undefined && (!effort || !efforts || efforts.includes(effort))
    return { ...(keeps ? { model } : {}), ...(fits ? { effort } : {}) }
  }
  /** WHY: ADR-0156: a click on what holds already is the look a question waited for after a whole answer failed. */
  function stay() {
    const s = current()
    // WHY: one still on its way may not be saved.
    const going = picks.get(sourceOf(subject().session))?.want.pin
    if (going) return choose(going)
    settled(s, lastTurn(s.id)?.id)
    side.who.drawWho()
    side.composer.drawComposer()
    side.transcript.drawThread()
  }
  async function keepPick(s, by, session, service, next, last) {
    const pick = picks.get(service)
    const got = await ask('choose', { for: session.account, ...next })
    side.now.kepts++
    const about = `${service} ${next.read ? 'read' : 'pin'}`
    if (!got.ok) {
      const text = `${t.pickFailed}${side.problems.sayWhy(got, next.account ?? session.account)}`
      s.pickError = { about, text }
    } else {
      for (const x of by) x.after = null
      settled(s, last)
      for (const x of slots.values()) if (x.pickError?.about === about) x.pickError = null
      // WHY: the choice holds for every session of the service, also for those whose accounts were read before it.
      for (const [key, held] of answerers)
        if (serviceOf(held.source) === service)
          answerers.set(key, {
            ...held,
            pin: got.pin,
            read: got.read ?? (held.whole?.can ? 'whole' : 'part'),
          })
    }
    if (pick.left === 1) await readAnswerers(session)
    if (!--pick.left) picks.delete(service)
    for (const x of by) x.choosing.delete(by)
    if (!side.now.shown) return
    side.composer.drawComposer()
    side.transcript.drawThread()
    if (side.now.open?.kind === 'who') side.who.drawWho()
  }

  const sayModel = ({ model, effort }) =>
    [model || t.modelDefault, effort && (t[effort] ?? effort)].filter(Boolean).join(' · ')
  const sayWho = (a) => (a ? { account: a.ref, accountLabel: a.label, model: a.model } : {})

  const reads = new Map()
  /** ADR-0150: by the session's own account, which decides who is proposed. A read that failed marks what is held. */
  function readAnswerers({ account, family, sessionId }) {
    const key = whosKey({ account, sessionId })
    if (!reads.has(key)) {
      const before = side.now.kepts
      reads.set(
        key,
        ask('accounts', { family, for: account, session: sessionId }).then((got) => {
          reads.delete(key)
          if (before !== side.now.kepts) return readAnswerers({ account, family, sessionId })
          const held = answerers.get(key)
          if (got.ok) answerers.set(key, { source: { ref: account, family, known: false }, ...followed(got) })
          else if (held) answerers.set(key, { ...held, failed: true })
          if (side.now.shown) {
            side.composer.drawComposer()
            if (side.now.open?.kind === 'who') side.who.drawWho()
          }
          return got.ok ? answerers.get(key) : got
        }),
      )
    }
    return reads.get(key)
  }
  async function readModels(a) {
    const key = modelsKey(a)
    if (ahead.has(key)) return ahead.get(key)
    const held = models.get(key)
    if (held?.ok && !held.problem && Date.now() - held.at < MODELS_MS) return
    const got = await ask('models', { account: a.ref })
    if (got.ok || !held?.ok) models.set(key, { ...got, at: Date.now() })
    if (side.now.open?.kind === 'who') side.who.drawWho()
  }
  const ahead = new Map()
  /**
   * ADR-0165: the names of the models, for the button, before anyone opens the list. Nothing waits for it, and it is the
   * one request the list would send.
   */
  async function readAhead() {
    const session = subject()?.session
    if (!session) return
    if (!answerers.has(whosKey(session))) await reads.get(whosKey(session))
    const a = subject()?.session === session && answerer(current(), session)
    const key = a && modelsKey(a)
    if (!a || models.has(key) || ahead.has(key)) return
    const read = readModels(a).finally(() => ahead.delete(key))
    ahead.set(key, read)
    await read
    side.who.nameAgain()
  }
  side.on('typed', (s) => {
    if (!s.pickSaid) return
    s.pickSaid = ''
    side.composer.drawComposer()
  })
  return {
    readAhead,
    chooseAccount,
    accountOf,
    failedIn,
    answerer,
    sayModel,
    sayWho,
    sourceOf,
    reads,
    readAnswerers,
    heir,
    lockOf,
    readModels,
    wanted,
    stay,
    choose,
  }
}
