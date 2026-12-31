import { keptNewer } from '../shared.js'
import { FIX, isDraft, namedChoice, sameAnswer } from './rules.js'

const ASK_MS = 100_000
const SENDING = 'sending'
const STOP_MS = 10_000

export function createAsking(side) {
  const {
    current,
    answering,
    slotOf,
    subjects,
    picks,
    answerers,
    whosKey,
    ask,
    removed,
    slots,
    chats,
    wait,
    remember,
    tellBadge,
    lastTurn,
  } = side.state

  const busyHere = () => {
    const s = current()
    return Boolean(s && (s.sending || answering(s.id)))
  }

  /**
   * ADR-0161: asks again. A question that came back to the box is asked as the box says it now; a file the user took out is
   * never sent again, whichever card still names it.
   */
  function retry(s, asks, only) {
    if (s.error?.back && side.draft.sameAsk(asks, s.error)) {
      if (!s.draft.trim()) s.draft = asks.question
      return send(s.id, side.draft.inBox(s), only)
    }
    return send(s.id, side.draft.stillIn(s, asks), only, asks.quiet ?? false)
  }
  /**
   * ADR-0150: every question goes through here: typed, an example, asked again, a follow-up, to another account.
   * ADR-0170: `quiet`: one that waited above the box, by its id. Nobody pressed a key for this moment, so nothing the
   * user has in hand moves: the box, an open list, the place they scrolled to. Refused, it never comes back into the
   * box. What happens to it is told with that id (`sent`, `unsent`, `refused`), so only its own card is touched.
   */
  async function send(id, asks, only = null, quiet = false) {
    const s = slotOf(id)
    const question = asks.question.trim()
    const items = side.draft.itemsOf(asks)
    const sub = [...subjects.values()].find((x) => x.tabs.includes(id))
    if (!question || !sub || s.sending || answering(id) || (!quiet && side.draft.held(s))) return
    const { session } = sub
    // WHY: this is the account the user sees when they send, so it is the one the request is made for.
    const shown = side.answerer.answerer(s, session, only)
    let who = shown
    const mine = {
      question,
      ...items,
      askedAt: new Date().toISOString(),
      asked: false,
      ...side.answerer.sayWho(who),
      ...(quiet ? { quiet } : {}),
    }
    s.sending = mine
    s.error = null
    s.pickError = null
    s.pickSaid = null
    s.gap = false
    s.stopFailed = ''
    if (!quiet) s.stick = true
    if (!quiet && side.draft.sameAsk(side.draft.inBox(s), mine)) {
      mine.typed = side.draft.take(s)
    }
    // WHY: before anything is waited for: what is stored about the box can change once it is empty.
    const more = side.all('ask').flatMap((x) => {
      const value = x.of(s, Boolean(mine.typed), mine)
      return value === undefined ? [] : [[x.id, value]]
    })
    if (!quiet) side.menus.closePop()
    side.shell.draw()
    // WHY: ADR-0150: what is on screen is only as good as the last read of the accounts; when that failed, or is still
    // under way, nothing goes before it worked and says the same.
    // WHY: ADR-0161: the same while a choice is on its way: one that was not kept must not send this to who answered before.
    const pick = () => picks.get(side.answerer.sourceOf(session))
    const picked = Boolean(pick())
    while (pick()) await pick().done
    const unsure =
      !who || answerers.get(whosKey(session))?.failed || side.answerer.reads.has(whosKey(session))
    if (unsure || picked) {
      const read = unsure ? await side.answerer.readAnswerers(session) : answerers.get(whosKey(session))
      // WHY: Stop or closing the tab took the question back while nothing had been asked.
      if (s.sending !== mine) return
      if (!read.ok) return refused(s, read)
      who = side.answerer.answerer(s, session, only)
      if (!who) {
        // WHY: someone could answer, but not who this was for: the user looks and chooses, nobody takes over.
        if (only || read.follow || read.pin) return refused(s, { code: 'who-changed' })
        const { code = 'no-accounts', message = '', command } = read.reason ?? {}
        return refused(s, { code: code === 'cannot-answer' ? 'choose' : code, error: message, command })
      }
      Object.assign(mine, side.answerer.sayWho(who))
      if (!sameAnswer(shown, who))
        return refused(s, {
          code: who.service === who.source ? 'who-changed' : 'other-company',
          was: shown,
          choice: who,
        })
    }
    // WHY: ADR-0161: a question asked again does not come through the box, and no picture is ever left out unsaid.
    if (who.images === false && items.files.some(side.draft.isPicture))
      return refused(s, { code: 'no-images' })
    mine.asked = true
    side.sync.owed.delete(id)
    const about = isDraft(id)
      ? { session: sub.session.sessionId, sessionAccount: sub.session.account }
      : { chat: id }
    const got = await ask(
      'ask',
      {
        ...about,
        question,
        ...side.draft.wireOf(items),
        ...Object.fromEntries(more),
        ...namedChoice(who),
      },
      ASK_MS,
    )
    if (!got.ok) {
      refused(s, got.choice ? { code: 'who-changed', was: who, choice: got.choice } : got)
      // WHY: what stopped it can have changed who is able to answer.
      void side.answerer.readAnswerers(session)
      if (got.code === 'too-many') {
        await side.sync.readEnded()
        side.shell.draw()
      }
      return
    }
    // WHY: ADR-0150: the chat was removed before the answer to its question came; nothing may bring it back.
    if (removed.has(got.chat.id)) return slots.get(id) === s ? unsend(s) : undefined
    s.sending = null
    s.after = null
    // WHY: ADR-0150: a list can have brought this very chat while the question was on its way: it stays one chat, one
    // tab and one place in the answer.
    const chat = chats.get(got.chat.id)
    const turns = chat?.turns ?? []
    const there = turns.some((x) => x.id === got.turn.id)
    side.sync.putStage(there ? turns.find((x) => x.id === got.turn.id) : got.turn, got.stage)
    chats.set(got.chat.id, {
      ...chat,
      ...got.chat,
      ...keptNewer(chat, got.chat),
      status: there ? turns.at(-1).status : 'answering',
      turns: there ? turns : [...turns, got.turn],
    })
    if (isDraft(id)) {
      const twin = slots.get(got.chat.id)
      if (twin && side.draft.untouched(s)) {
        const { draft, shooting } = twin
        Object.assign(s, { draft, ...side.draft.itemsOf(twin), shooting })
        twin.movedTo = s
      }
      slots.delete(id)
      s.id = got.chat.id
      slots.set(s.id, s)
      sub.tabs = [...new Set(sub.tabs.map((x) => (x === id ? s.id : x)))]
      if (sub.on === id) sub.on = s.id
    }
    wait.add(s.id)
    remember()
    tellBadge()
    // WHY: ADR-0150: another question of this chat was answered elsewhere while this one was on its way.
    if (got.chat.questions > side.sync.countOf(chats.get(s.id))) void side.sync.load(s.id)
    else if (side.sync.early.has(s.id) || side.sync.owed.has(s.id)) side.sync.catchUp(s.id)
    side.shell.draw()
    side.tell('sent', s, got.turn, mine.quiet)
    if (s.stopWanted) void stopChat(s, got.turn.id)
    void side.answerer.readAnswerers(session)
  }
  /** ADR-0150: the question goes back where it was typed; nothing was asked. */
  function unsend(s) {
    const { quiet } = s.sending
    const back = s.sending.typed ?? side.draft.draftOf(s.sending)
    s.sending = null
    s.stopping = ''
    s.stopWanted = false
    const free = !quiet && !s.draft.trim()
    if (free) Object.assign(s, side.draft.joined(s, back), { full: false })
    side.tell('unsent', s, quiet)
    side.shell.draw()
    return free
  }
  function refused(s, got) {
    const { question, account, accountLabel, quiet } = s.sending
    const items = side.draft.itemsOf(s.sending)
    const back = unsend(s)
    if (FIX[got.code] && slots.get(s.id) === s) side.now.trouble = got.code
    const { code, error: message, command, was, choice } = got
    s.error = { code, message, command, was, choice, question, ...items, account, accountLabel, back }
    // WHY: ADR-0170: asked again from its card, it goes the same way.
    if (quiet) s.error.quiet = quiet
    side.tell('refused', s, s.error)
    side.shell.draw()
  }

  function stop() {
    const s = current()
    if (!s || stoppingNow(s)) return
    side.tell('stopping', s)
    if (s.sending && !s.sending.asked) return unsend(s)
    s.stopping = s.sending ? SENDING : turnOf(s.id)
    if (s.sending) s.stopWanted = true
    else void stopChat(s, turnOf(s.id))
    side.composer.drawComposer()
  }
  /** ADR-0150: the question a chat shows; one that was never opened is known by its line in the list only. */
  const turnOf = (id) => lastTurn(id)?.id ?? chats.get(id)?.turn
  /** ADR-0150: by question: one asked elsewhere takes the place of the stopped one, and has a Stop of its own. */
  const stoppingNow = (s) => Boolean(s.stopping) && s.stopping === (s.sending ? SENDING : turnOf(s.id))
  const stopOver = (s, turn) => {
    if (s.stopping === turn) s.stopping = ''
  }
  /** ADR-0150: `turn` is the question the user saw; sideby stops no other one. */
  async function stopChat(s, turn) {
    side.tell('stopping', s)
    s.stopWanted = false
    s.stopping = turn
    s.stopFailed = ''
    side.shell.draw()
    const before = side.sync.heldIds(s.id)
    const got = await ask('stop', { chat: s.id, turn })
    if (got.ok && !got.stopped && got.chat && chats.has(s.id)) {
      stopOver(s, turn)
      // WHY: that question has ended already; this is the chat as it is, maybe with one asked elsewhere going on.
      return side.sync.took(s.id, got.chat, false, before)
    }
    // WHY: the end comes as an event; without a running answer there is none, so the chat is read again.
    if (!got.ok || !got.stopped) return stopLate(s, turn)
    setTimeout(() => void (s.stopping === turn && stopLate(s, turn)), STOP_MS)
  }
  async function stopLate(s, turn) {
    await side.sync.load(s.id)
    stopOver(s, turn)
    if (lastTurn(s.id)?.id === turn && answering(s.id)) s.stopFailed = turn
    side.shell.draw()
  }
  return { busyHere, stop, retry, stoppingNow, stopChat, turnOf, send, unsend }
}
