import { sidePhase } from '../shared.js'
import { COMES } from './answer.js'
import { didThings, FIX, fill, isDraft, MOVE_MS, putWait, SAID_MS, waitedOf } from './rules.js'
import { SIDE_TEXT } from './text.js'

// WHY: measured first text of these tools is 12 to 16 s, a whole answer up to 52 s (spec §3.64).
const SLOW_TOOLS = ['grok', 'agy']
/** WHY: as in Orca Chat (Orca 1.4.323) the end is followed again from this near, and the button to it shows from that far. */
const NEAR_PX = 4
const FAR_PX = 48
const MINUTE = 60
/** ADR-0165: what is said while no text has come, in the order it can come in. */
const STAGES = ['sending', 'starting', 'waiting', 'thinking']
const STAGE_MS = 400
const toGo = (x) => x.scrollHeight - x.clientHeight - x.scrollTop

export function createTranscript(side) {
  const { el, text: t, familyName, morph, familyBadge, openHistory, copyText, sessionsRead } = side.host
  const { subject, current, chats, calm, look, ask, over } = side.state
  const { icon, iconAct, copyShown, actions, textButton, commandBox, grow } = side.kit
  const thread = el('div', { class: 'c-thread', role: 'log', tabindex: '-1', 'aria-live': 'off' })
  const newest = el(
    'button',
    {
      class: 'c-newest',
      type: 'button',
      tabindex: '-1',
      title: t.newest,
      'aria-label': t.newest,
      // WHY: a press here must not take the focus from the question being typed.
      onmousedown: (ev) => ev.preventDefault(),
      onclick: () => toEnd(true),
    },
    icon('down', 16),
  )
  // WHY: one node for all redraws, so its short wait before it shows is not begun again.
  const lookView = el(
    'div',
    { class: 'c-empty c-load', role: 'status' },
    el('span', { class: 'c-spin', 'aria-hidden': 'true' }),
    el('p', { class: 'state-desc' }, t.looking),
  )

  const place = t === SIDE_TEXT.zh ? 'zh-CN' : []
  const timeAs = (more) => new Intl.DateTimeFormat(place, { hour: 'numeric', minute: '2-digit', ...more })
  const timeToday = timeAs()
  const timeOfDay = timeAs({ month: 'short', day: 'numeric' })
  const timeOfYear = timeAs({ year: 'numeric', month: 'short', day: 'numeric' })
  const timeWhole = new Intl.DateTimeFormat(place, { dateStyle: 'full', timeStyle: 'long' })
  /** WHY: a time alone reads as today's, so an older one says its day; the whole date is its name and its tip. */
  function timeOf(at) {
    const when = new Date(at || Number.NaN)
    if (Number.isNaN(when.getTime())) return null
    const now = new Date()
    const before = new Date(now)
    before.setDate(now.getDate() - 1)
    const is = (day) => when.toDateString() === day.toDateString()
    const short = is(now)
      ? timeToday.format(when)
      : is(before)
        ? fill(t.yesterday, { time: timeToday.format(when) })
        : (when.getFullYear() === now.getFullYear() ? timeOfDay : timeOfYear).format(when)
    const whole = timeWhole.format(when)
    return el(
      'time',
      { class: 'c-time', key: 'time', datetime: when.toISOString(), title: whole, 'aria-label': whole },
      short,
    )
  }
  function lasted(ms) {
    const all = Math.max(0, Math.floor(ms / 1000))
    const [s, m, h] = [all % MINUTE, Math.floor(all / MINUTE) % MINUTE, Math.floor(all / MINUTE ** 2)]
    return fill(h ? t.lastedHours : m ? t.lastedMinutes : t.lastedSeconds, { s, m, h })
  }

  /** ADR-0150: one question with its answer. It stays on the page and is changed in place, so a long answer is not built again. */
  function turnView() {
    const q = el('div', { class: 'c-q' })
    const by = el('div', { class: 'c-by' })
    const said = el('span')
    const line = el('div', { class: 'c-line' }, icon('terminal', 14), said)
    const copy = iconAct('copy', t.copyQuestion, () => copyShown(copy, v.question))
    const asked = el('div', { class: 'c-q-acts' }, copy)
    const answer = el('div', {
      class: 'msg assistant c-a',
      onanimationend: (ev) => ev.target.classList.remove(...COMES),
    })
    const tail = el('div', { class: 'c-tail' })
    const parts = side.all('part').map((x) => ({ ...x, made: x.make() }))
    const at = (where) => parts.filter((x) => x.at === where).map((x) => x.made.node)
    const v = {
      node: el(
        'div',
        { class: 'c-turn' },
        q,
        asked,
        el('div', { class: 'c-reply' }, by, line, at('before'), answer, at('after'), tail),
      ),
      parts,
      q,
      asked,
      by,
      line,
      said,
      answer,
      tail,
      blocks: [],
      shown: 0,
      length: 0,
      arrivals: [],
      drawn: [],
    }
    return v
  }

  const familyOf = (turn) => side.answerer.accountOf(turn.account)?.family ?? turn.account?.split(':')[0]
  /**
   * ADR-0165: only what the panel was told: sideby has the question or not yet, and how far the tool is where sideby says
   * so. One that says nothing is waited for.
   */
  const stageOf = (turn) => (turn.sending ? 'sending' : STAGES.includes(turn.stage) ? turn.stage : 'waiting')
  function sayStage(turn, stage) {
    const tool = familyName(familyOf(turn))
    const [known, any] = {
      sending: [t.sendingTo, t.sendingNow],
      starting: [t.startingTool, t.startingNow],
      waiting: [t.waitingFor, t.waitingNow],
      thinking: [t.thinkingNow, t.thinkingNow],
    }[stage]
    return tool ? fill(known, { tool }) : any
  }
  /** WHY: each stage can be over at once; its word stays long enough to be read, and then the newest one shows. */
  function stageWord(v, turn) {
    const next = stageOf(turn)
    const now = performance.now()
    const left = v.stage && turn.stage ? v.stageAt + STAGE_MS - now : 0
    if (next !== v.stage && left > 0)
      v.hold ??= setTimeout(() => {
        v.hold = null
        v.again?.()
      }, left)
    else if (next !== v.stage) Object.assign(v, { stage: next, stageAt: now })
    return sayStage(turn, v.stage)
  }
  function lineOf(s, v, turn, phase, want) {
    // WHY: ADR-0163: the line of the steps stands in this place and says the same.
    if (turn.steps?.length) return []
    if (want) return [t.needsYou]
    const tool = (turn.excerpt?.running ?? []).join(', ')
    if (phase === 'reading')
      return [
        side.asking.stoppingNow(s) ? t.stopping : stageWord(v, turn),
        tool && fill(t.runningTool, { tool }),
      ]
    if (phase === 'slow') {
      if (side.asking.stoppingNow(s)) return [t.stopping]
      const family = familyOf(turn)
      return [SLOW_TOOLS.includes(family) ? fill(t.slowTool, { tool: familyName(family) }) : t.slow]
    }
    return [tool && fill(phase === 'streaming' ? t.runningTool : t.ranTool, { tool })]
  }

  /** WHY: ADR-0163: the time a card stands there waiting for a click is the user's, so the clock stands still. */
  const workedMs = (v, turn) => Math.max(0, performance.now() - v.from - waitedOf(turn))
  /** WHY: as in Orca Chat the clock begins when the question was taken, and goes on until the last word is shown. */
  function tookOf(v, turn, growing) {
    if (growing) return turn.sending ? '' : fill(t.workingFor, { time: lasted(workedMs(v, turn)) })
    if (!(turn.totalMs > 0)) return ''
    const said = { stopped: t.stoppedAfter, failed: t.failedAfter }[turn.status] ?? t.workedFor
    return fill(said, { time: lasted(Math.max(1000, turn.totalMs - (turn.waitedMs ?? 0))) })
  }
  let ticking = null
  /** WHY: one timer for the one answer that can be growing here; it changes two texts and draws nothing. */
  function tick(s) {
    clearTimeout(ticking)
    const v = [...s.turns.values()].find((x) => x.again)
    if (!v || !side.now.shown || side.now.inView !== s) return
    ticking = setTimeout(
      () => {
        v.again?.()
        tick(s)
      },
      v.waits ? 1000 : 1000 - (v.worked() % 1000),
    )
  }

  function putTurn(s, v, turn, isLast) {
    const now = turn.sending ? 'reading' : sidePhase(turn, Date.now())
    side.answer.takeAnswer(v, turn.answer ?? '', now === 'streaming', side.now.inView !== s)
    // WHY: what stands below an answer waits for its last words, so it does not come above them and move.
    const phase = v.shown < v.source.length ? 'streaming' : now
    const growing = phase === 'reading' || phase === 'slow' || phase === 'streaming'
    // WHY: not `growing`: the last words still come in after an answer ended, and what it asked for is over by then.
    const want = turn.status === 'answering' && turn.ask && !over.has(turn.ask.id) ? turn.ask : null
    const asks = side.draft.askKey(turn)
    if (v.asks !== asks) {
      v.asks = asks
      const items = side.all('item').flatMap((k) => (turn[k.id]?.length ? k.sent(turn[k.id], s) : []))
      v.q.replaceChildren(...items, turn.question.trim())
    }
    v.question = turn.question
    const at = `${turn.askedAt} ${new Date().toDateString()}`
    if (v.at !== at) {
      v.at = at
      v.asked.querySelector('time')?.remove()
      v.asked.append(...[timeOf(turn.askedAt)].filter(Boolean))
    }
    // WHY: sideby writes the question down a moment after it was sent; the clock must not go back then.
    const since = Math.min(v.since ?? Number.POSITIVE_INFINITY, Date.parse(turn.askedAt) || Date.now())
    // WHY: the time of day only says when it began, once; it can be set back or forward while this counts.
    if (v.since !== since) v.from = performance.now() - Math.max(0, Date.now() - since)
    v.since = since
    putWait(turn, want)
    v.waits = Boolean(want)
    v.worked = () => workedMs(v, turn)
    v.node.classList.toggle('growing', growing)
    const from = side.answerer.accountOf(turn.account)
    morph(
      v.by,
      el(
        'div',
        { class: 'c-by' },
        turn.account && familyBadge(from?.family ?? turn.account.split(':')[0], turn.account),
        el('span', { class: 'c-by-name' }, turn.accountLabel ?? ''),
        el(
          'span',
          { class: 'c-by-model', title: turn.model || null },
          side.who.nameBy(turn.account, turn.model),
        ),
        el('span', { class: 'c-by-time' }, tookOf(v, turn, growing)),
      ),
    )
    const putLine = () => {
      const parts = lineOf(s, v, turn, phase, want).filter(Boolean)
      const line = parts.join(' · ')
      v.line.hidden = !line
      if (v.said.textContent === line) return
      const [word, ...more] = parts
      // WHY: in a narrow panel what comes second goes to the next line whole, never its last word alone.
      const rest = more.flatMap((x) => [' · ', el('span', { class: 'c-part' }, x)])
      if (phase !== 'reading' || want) return v.said.replaceChildren(...parts.slice(0, 1), ...rest)
      const comes = turn.stage && v.word && v.word !== word ? 'c-now c-now-in' : 'c-now'
      v.word = word
      const shown = el('span', null, el('span', { class: comes }, word), rest)
      // WHY: the words are of different lengths, and what stands beside them must not go up or down with each.
      const room = STAGES.map((x) => [sayStage(turn, x), ...more].map((y) => el('span', { 'data-fit': y })))
      const fits = room.map((x) => el('span', { class: 'c-line-fit', 'aria-hidden': 'true' }, x))
      v.said.replaceChildren(shown, ...fits)
      const fit = () =>
        shown.classList.toggle(
          'c-line-two',
          more.length > 0 && room.some(([a, b]) => b.offsetTop > a.offsetTop),
        )
      fit()
      // WHY: a question found under way is written before it is on the page; it is measured there before it is seen.
      if (v.node.isConnected === false) requestAnimationFrame(fit)
    }
    const waits = !want && (phase === 'reading' || phase === 'slow')
    // WHY: as in Orca Chat each stage of the wait is also read out; the line under an old question is not.
    v.line.setAttribute('aria-live', waits ? 'polite' : 'off')
    putLine()
    v.again = growing
      ? () => {
          v.by.querySelector('.c-by-time').textContent = tookOf(v, turn, growing)
          putLine()
        }
      : null
    v.line.classList.toggle('wait', waits)
    const about = { phase, growing, isLast, want }
    for (const x of v.parts) x.draw(s, x.made, turn, about)
    morph(
      v.tail,
      el(
        'div',
        { class: 'c-tail' },
        side.all('row').map((x) => x.draw(s, turn, about)),
      ),
    )
  }
  const row = (id, order, draw) => side.add('row', { id, order, draw })
  const note = (key, text) => el('div', { class: 'c-note', key }, text)
  row(
    'now',
    10,
    (s, _turn, { phase, want }) =>
      phase === 'streaming' &&
      !want &&
      el(
        'div',
        { class: 'c-line wait', key: 'now' },
        el('span', null, side.asking.stoppingNow(s) ? t.stopping : t.answering),
      ),
  )
  // WHY: below the answer, so an answer that ends moves none of its lines.
  row(
    'unseen',
    20,
    (_s, turn, { growing }) =>
      !growing &&
      turn.answer &&
      turn.unseen?.length > 0 &&
      note('unseen', fill(t.unseen, { names: turn.unseen.join(', ') })),
  )
  row(
    'cut',
    30,
    (_s, turn, { growing }) =>
      !growing &&
      turn.answer &&
      turn.cut?.length > 0 &&
      note('cut', fill(t.cutFiles, { names: turn.cut.join(', ') })),
  )
  row(
    'stopped',
    40,
    (_s, turn, { phase }) =>
      phase === 'stopped' &&
      note('stopped', didThings(turn) ? `${t.stopped}${t.fullStop.slice(1)}${t.doneStays}` : t.stopped),
  )
  row(
    'problem',
    50,
    (s, turn, { phase, isLast }) =>
      phase === 'failed' &&
      (isLast || turn.answer || didThings(turn)) &&
      side.problems.errorCard(s, {
        code: turn.error?.choice ? 'who-changed' : turn.error?.code,
        message: turn.error?.message,
        command: turn.error?.command,
        url: turn.error?.url,
        was: turn,
        choice: turn.error?.choice,
        question: turn.question,
        ...side.draft.itemsOf(turn),
        account: turn.account,
        accountLabel: turn.accountLabel,
        turn,
        done: !isLast,
      }),
  )
  row(
    'acts',
    60,
    (s, turn, about) =>
      !about.growing &&
      (turn.answer || about.phase === 'stopped') &&
      !(about.phase === 'failed' && turn.error?.code === 'not-saved' && about.isLast) &&
      actions(side.all('act').map((x) => x.draw(s, turn, about))),
  )
  row(
    'from',
    70,
    (_s, turn, { growing }) =>
      !growing && turn.answer && turn.read && note('from', turn.read === 'whole' ? t.fromWhole : t.fromPart),
  )
  row(
    'stop',
    80,
    (s, turn, { growing }) =>
      growing &&
      s.stopFailed === turn.id &&
      el('div', { class: 'c-note warn', key: 'stop', role: 'alert' }, t.stopFailed),
  )
  side.add('act', {
    id: 'copy',
    order: 10,
    draw(s, turn) {
      const copied = s.copied === turn.id
      return (
        turn.answer &&
        iconAct(
          copied ? (s.copyFailed ? 'clear' : 'check') : 'copy',
          copied ? (s.copyFailed ? t.copyFailed : t.copied) : t.copyAnswer,
          () => void copyAnswer(s, turn),
          { key: 'copy' },
        )
      )
    },
  })
  side.add('act', {
    id: 'again',
    order: 20,
    draw: (s, turn, { phase, isLast }) =>
      phase === 'stopped' &&
      isLast &&
      textButton(t.again, () => void side.asking.retry(s, turn), {
        key: 'again',
        disabled: side.draft.held(s),
      }),
  })
  side.add('act', {
    id: 'time',
    order: 90,
    draw: (_s, turn) => timeOf(turn.askedAt && Date.parse(turn.askedAt) + (turn.totalMs ?? 0)),
  })

  /** ADR-0163: what is promised here is what the one who would answer can do. */
  const canLook = () => Boolean(side.answerer.answerer(current())?.tools)
  const emptyWords = () => {
    const works = side.tabs.stateOf(subject().session).tone === 'working'
    return canLook() ? (works ? t.emptyTools : t.emptyToolsIdle) : works ? t.emptyText : t.emptyIdle
  }
  /** WHY: an example is a whole question of its own; beside words or files it could only replace or leave them out. */
  function drawEmpty(s) {
    if (!s.empty) return
    const examples = [...s.empty.querySelectorAll('.c-example')]
    for (const b of examples) b.disabled = !side.draft.boxEmpty(s)
    const words = emptyWords()
    if (s.empty._says === words) return
    const text = s.empty.querySelector('.c-empty-text')
    // WHY: who answers is known a moment after the view opened, and what it can do takes more lines to say.
    grow(text, s.empty.isConnected && Boolean(s.empty._says), () => {
      text.textContent = words
    })
    s.empty._says = words
    examples[1].textContent = canLook() ? t.exampleLook : t.example2
  }
  const emptyMark = () => el('div', { class: 'c-empty-mark', 'aria-hidden': 'true' }, icon('message', 24))
  function empty() {
    return el(
      'div',
      { class: 'c-empty', key: 'empty' },
      emptyMark(),
      el('div', { class: 'state-title' }, t.emptyTitle),
      el('p', { class: 'state-desc c-empty-text' }, emptyWords()),
      el(
        'div',
        { class: 'c-examples' },
        [t.example1, t.example2, t.example3].map((q) =>
          el(
            'button',
            {
              class: 'c-example',
              key: q,
              type: 'button',
              onclick: (ev) => {
                if (side.draft.boxEmpty(current()))
                  void side.asking.send(current().id, { question: ev.currentTarget.textContent })
              },
            },
            q,
          ),
        ),
      ),
    )
  }

  function troubleView() {
    const command = FIX[side.now.trouble]
    const [title, text] = side.now.trouble === 'old' ? [t.oldTitle, t.oldText] : t.errors.lost
    return el(
      'div',
      { class: 'c-empty', key: `trouble ${side.now.trouble}` },
      emptyMark(),
      el('div', { class: 'state-title' }, title),
      el('p', { class: 'state-desc' }, text),
      command && commandBox(command),
      el(
        'div',
        { class: 'c-err-acts' },
        el(
          'button',
          { class: 'btn btn-primary', type: 'button', onclick: () => void side.places.again() },
          t.retry,
        ),
        !command &&
          el('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, t.reload),
      ),
    )
  }

  function chooseView() {
    const rows = side.sessions.running()
    const unsure = side.now.offer?.unsure
    return el(
      'div',
      { class: rows.length || side.places.ended().length ? 'c-choose' : 'c-empty', key: 'choose' },
      rows.length
        ? [
            el('div', { class: 'state-title' }, unsure ? t.unsureTitle : t.chooseSession),
            unsure && el('p', { class: 'state-desc' }, t.unsureText),
            el('div', { class: 'c-list' }, rows.map(side.sessions.sessionRow)),
          ]
        : [
            emptyMark(),
            el('div', { class: 'state-title' }, unsure ? t.unsureTitle : t.noSessionTitle),
            el('p', { class: 'state-desc' }, unsure ? t.unsureText : t.noSessionText),
            el('button', { class: 'btn btn-primary', type: 'button', onclick: openHistory }, t.openHistory),
          ],
      side.places.ended().length > 0 &&
        el(
          'div',
          { class: 'c-list' },
          el('div', { class: 'c-list-h' }, t.ended),
          side.places.ended().map(side.sessions.endedRow),
        ),
    )
  }
  function drawThread() {
    const s = side.now.trouble ? null : current()
    if (!s) {
      thread._of = null
      side.answer.settleAll(side.now.inView)
      side.now.inView = null
      if (side.now.trouble || (!side.now.looking && sessionsRead()))
        thread.replaceChildren(side.now.trouble ? troubleView() : chooseView())
      else if (thread.firstElementChild !== lookView) thread.replaceChildren(lookView)
      newest.classList.remove('on')
      return
    }
    const chat = chats.get(s.id)
    const all = chat?.turns ?? []
    // WHY: a question asked again takes the place of the one that got no answer, instead of standing there twice.
    const list = all.filter(
      // WHY: ADR-0163: what it did stays in sight, since it may have changed something.
      (x, i) =>
        x.status !== 'failed' ||
        x.answer ||
        x.steps?.length ||
        !all[i + 1] ||
        !side.draft.sameAsk(all[i + 1], x),
    )
    if (s.sending) {
      const last = list.at(-1)
      const nothing = last?.status === 'failed' && !last.answer && !last.steps?.length
      if (nothing && side.draft.sameAsk(last, s.sending)) list.pop()
      list.push({ ...s.sending, id: 'sending', status: 'answering', sending: true })
    }
    const came = side.now.inView !== s
    if (came) side.answer.settleAll(side.now.inView)
    s.box ??= el('div', { class: 'c-turns' })
    const nodes = []
    if (chat?.omitted) nodes.push(el('div', { class: 'c-note' }, fill(t.omitted, { n: chat.omitted })))
    for (const [i, turn] of list.entries()) {
      let v = s.turns.get(turn.id)
      if (!v) {
        // WHY: the question on its way becomes the real one in place, so nothing on the page moves.
        const waited = turn.id !== 'sending' && i === list.length - 1 ? s.turns.get('sending') : null
        if (waited) s.turns.delete('sending')
        v = waited ?? turnView()
        s.turns.set(turn.id, v)
      }
      putTurn(s, v, turn, i === list.length - 1)
      nodes.push(v.node)
    }
    if (s.error) nodes.push(side.problems.errorCard(s, s.error))
    else if (s.unread && !chat?.turns) nodes.push(side.problems.errorCard(s, { ...s.unread, load: true }))
    else if (s.gap) nodes.push(side.problems.errorCard(s, { code: 'gap', load: true }))
    const reads = !list.length && !s.error && !isDraft(s.id) && !chat?.turns
    if (!list.length && !s.error && !reads) {
      s.empty ??= empty()
      nodes.push(s.empty)
      drawEmpty(s)
    }
    const stays = new Set(nodes)
    for (const x of [...s.box.childNodes]) if (!stays.has(x)) x.remove()
    // WHY: what stays is not taken off the page, or the words of an answer would fade in once more.
    for (const [i, x] of nodes.entries()) {
      const there = s.box.childNodes[i] ?? null
      if (there !== x) s.box.insertBefore(x, there)
    }
    for (const id of [...s.turns.keys()]) if (!list.some((x) => x.id === id)) s.turns.delete(id)
    side.now.inView = s
    if (thread._of !== s) {
      const old = thread._of && !calm() ? thread.firstElementChild : null
      const top = thread.scrollTop
      thread._of = s
      thread.replaceChildren(s.box)
      sized?.disconnect()
      sized?.observe(s.box)
      thread.scrollTop = s.stick ? thread.scrollHeight : (s.top ?? 0)
      if (old) crossFade(old, top, side.now.parting)
    } else followEnd()
    offerEnd()
    tick(s)
    side.sync.watch(s)
    look(s.id)
    if (came) side.tell('tab', s)
  }
  /**
   * WHY: the old thread stays for the time the new one comes in, so no frame is empty. `apart` is for a side chat that
   * was removed: what it said leaves first and the empty state comes after, since the two are words in the same place
   * and would be read through each other.
   */
  function crossFade(old, top, apart) {
    const ghost = el('div', { class: 'c-thread c-ghost', 'aria-hidden': 'true', inert: true }, old)
    thread.after(ghost)
    ghost.scrollTop = top
    const move = { duration: apart ? 160 : 140, easing: 'ease-out' }
    const turn = apart ? [{ opacity: 0, offset: 0.45 }] : []
    ghost.animate([{ opacity: 1 }, ...turn, { opacity: 0 }], move).finished.then(
      () => ghost.remove(),
      () => ghost.remove(),
    )
    thread.firstElementChild.animate([{ opacity: 0 }, ...turn, { opacity: 1 }], move)
  }
  /** WHY: ADR-0163: what the user opened grows below their click; going to the end would take the line they clicked away. */
  const followEnd = () => thread._of?.stick && !thread._of.still && toEnd(false)
  function holdStill() {
    const s = thread._of
    if (!s) return
    clearTimeout(s.still)
    s.still = setTimeout(() => {
      s.still = null
      if (thread._of !== s) return
      s.stick = toGo(thread) <= NEAR_PX
      offerEnd()
    }, MOVE_MS + 60)
  }
  /** WHY: ADR-0163: a step or a card grows after it was drawn, and the end stays in sight on every frame of it. */
  const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(followEnd) : null
  function toEnd(byUser) {
    const s = thread._of
    if (!s) return
    s.stick = true
    thread.scrollTo({ top: thread.scrollHeight, behavior: byUser && !calm() ? 'smooth' : 'instant' })
  }

  const offerEnd = () =>
    newest.classList.toggle('on', Boolean(thread._of && !thread._of.stick && toGo(thread) > FAR_PX))
  /** WHY: an answer that grows goes to the end with every step, so waiting for the scroll event would pull back a small move up. */
  function leave() {
    if (!thread._of?.stick) return
    thread._of.stick = false
    offerEnd()
  }
  /** WHY: a box within the thread that can still go up itself takes the wheel; the thread stays where it is. */
  function movesThread(at) {
    for (let x = at; x && x !== thread; x = x.parentElement) if (x.scrollTop > 0) return false
    return thread.scrollTop > 0
  }

  let frame = 0
  /** WHY: pieces of several answers can come within one frame; the page is drawn once for all of them. */
  function drawSoon() {
    if (!side.now.shown || document.visibilityState === 'hidden') return
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      drawThread()
    })
  }

  async function copyAnswer(s, turn) {
    const got = await ask('copy', { chat: s.id, turn: turn.id })
    // WHY: an answer that could not be saved is only here.
    const done = got.copied || (await copyText(turn.answer))
    s.copied = turn.id
    s.copyFailed = !done
    drawThread()
    setTimeout(() => {
      if (s.copied !== turn.id) return
      s.copied = null
      if (current() === s) drawThread()
    }, SAID_MS)
  }
  function wire() {
    let was = {}
    thread.addEventListener('scroll', () => {
      const s = thread._of
      if (!s) return
      const { scrollTop: top, scrollHeight, clientHeight } = thread
      const left = toGo(thread)
      // WHY: only going up in a thread of the same size means the user reads elsewhere; a box growing below also leaves the end.
      const up = top < was.top && scrollHeight === was.scrollHeight && clientHeight === was.clientHeight
      if (s.stick ? up && left > NEAR_PX : left <= NEAR_PX && !(left > was.left)) s.stick = !s.stick
      was = { top, left, scrollHeight, clientHeight }
      s.top = top
      offerEnd()
    })
    const passive = { passive: true }
    thread.addEventListener(
      'wheel',
      (ev) => ev.deltaY < 0 && !ev.ctrlKey && movesThread(ev.target) && leave(),
      passive,
    )
    // WHY: a press on the scrollbar and a finger say no direction; they count once the end is out of reach.
    const pulled = () => toGo(thread) > NEAR_PX && leave()
    thread.addEventListener('touchmove', pulled, passive)
    thread.addEventListener('pointerdown', (ev) => ev.target === thread && pulled())
    thread.addEventListener('keydown', (ev) => {
      if (ev.altKey || ev.ctrlKey || ev.metaKey) return
      // WHY: the browser would go to where the end was when the key went down, and a growing answer has left that by then.
      if (ev.key === 'End' && !ev.shiftKey) {
        ev.preventDefault()
        return toEnd(true)
      }
      const up = ['ArrowUp', 'PageUp', 'Home'].includes(ev.key) && !ev.shiftKey
      if ((up || (ev.key === ' ' && ev.shiftKey && ev.target === thread)) && movesThread(ev.target)) leave()
    })
  }
  return {
    thread,
    newest,
    drawThread,
    toEnd,
    followEnd,
    holdStill,
    drawSoon,
    copyAnswer,
    drawEmpty,
    wire,
  }
}
