import { keptEdited, keptNewer, keptPick } from '../shared.js'
import { fill, SAID_MS } from './rules.js'

/** WHY: where the focus goes when the button it stood on is not there after its press. */
const GIVE_NEXT = { save: 'copy', drop: 'no', no: 'drop', yes: 'drop' }

export function createGive(side) {
  const { el, text: t, whenLabel, copyText } = side.host
  const { chats, current, ask } = side.state
  const { live, textButton, icon, grow } = side.kit
  const giveBox = el('div', { class: 'c-give-box' })

  // ADR-0155: what a session should know. The user saves it here and gives the session one line; sideby sends nothing.
  /**
   * ADR-0155: the field the user edits is the one draft and the one text that is saved. While it is open another answer is
   * added to what stands in it, and the same one changes nothing.
   */
  async function openGive(s, turn) {
    if (s.keep?.busy) return
    s.unseen = null
    s.dropError = ''
    if (!s.keep && !(await readKept(s))) {
      // WHY: ADR-0155: one that waits and could not be read must not be replaced unseen.
      s.unseen = { turn }
      return side.composer.drawComposer()
    }
    if (s.keep?.busy) return
    const { turns = [], kept, keptRev } = chats.get(s.id) ?? {}
    if (!turn && !s.keep && !kept) return
    const draft = s.keep ?? (kept && (!turn || !kept.taken) ? kept : { text: '', turns: [] })
    const ids = !turn || draft.turns.includes(turn.id) ? draft.turns : [...draft.turns, turn.id]
    const next = turn ? keptPick(draft, turns, ids) : { text: draft.text, turns: ids }
    if (s.keep) {
      if (turn) Object.assign(s.keep, next)
      side.composer.drawComposer()
      return s.keep.area.focus({ preventScroll: true })
    }
    const area = el('textarea', {
      class: 'c-give-text',
      rows: '4',
      'aria-label': t.giveText,
      oninput: () => {
        s.keep.text = area.value
        giveBox.querySelector('[data-save]').disabled = !area.value.trim()
        giveBox.querySelector('[data-hint]').textContent = giveHint(s)
      },
    })
    s.keep = { ...next, area, rev: keptRev, now: '', busy: false, error: '' }
    s.dropKept = false
    side.composer.drawComposer()
    if (current() === s) area.focus({ preventScroll: true })
  }
  /** ADR-0155: whether the conclusion kept in this side chat, if any, is here with its text; a list leaves the text out. */
  async function readKept(s) {
    const unread = () => {
      const { kept } = chats.get(s.id) ?? {}
      return Boolean(kept) && kept.text === undefined
    }
    if (unread()) await side.sync.load(s.id)
    return !unread()
  }
  /** ADR-0155: once the words are the user's, a tick says only where the conclusion came from. */
  const giveHint = ({ id, keep }) => {
    const { turns = [] } = chats.get(id) ?? {}
    const several = turns.filter((x) => x.status === 'done' && x.answer.trim()).length > 1
    return several && (keep.edited || keptEdited(keep.text, turns, keep.turns)) ? t.giveYours : t.giveHint
  }
  async function keepGive(s, clear = false) {
    const mine = s.keep
    const asked = s.dropRev
    if (mine) Object.assign(mine, { text: mine.area.value, busy: true, error: '' })
    s.dropError = ''
    side.composer.drawComposer()
    if (clear && !(await readKept(s))) {
      s.dropError = t.giveUnread
      return side.composer.drawComposer()
    }
    const got = await ask('keep', {
      chat: s.id,
      ...(clear ? { clear, rev: asked } : { text: mine.text, turns: mine.turns, rev: mine.rev }),
    })
    if (!got.ok && got.code === 'no-chat') {
      side.places.gone(s.id)
      return side.shell.draw()
    }
    if (got.ok) {
      const chat = chats.get(s.id)
      if (chat) chats.set(s.id, { ...chat, ...keptNewer(chat, got.chat) })
      if (s.keep === mine) s.keep = null
      s.dropKept = false
      live.textContent = clear ? '' : t.giveSaved
    } else {
      if (got.code === 'kept-changed') {
        await side.sync.load(s.id)
        // WHY: ADR-0155: the user may replace it only after it stands on the screen; unread, the next try is refused too.
        const { kept, keptRev } = chats.get(s.id) ?? {}
        if (mine && (!kept || kept.text !== undefined))
          Object.assign(mine, { rev: keptRev, now: kept?.text ?? '' })
      }
      if (mine) Object.assign(mine, { busy: false, error: side.problems.sayAll(got) })
      else s.dropError = got.code === 'kept-changed' ? t.giveChanged : side.problems.sayAll(got)
      if (clear && got.code === 'kept-changed') s.dropKept = false
    }
    side.composer.drawComposer()
  }
  let looks = false
  /** WHY: ADR-0155: nothing says that a session took it, so it is looked at when the sessions changed anyway. */
  async function lookKept() {
    const { kept, session } = chats.get(current()?.id) ?? {}
    if (!kept || kept.taken || looks || document.visibilityState === 'hidden') return
    looks = true
    const got = await ask('list', { account: session.account, sessionId: session.sessionId })
    looks = false
    if (!got.ok) return
    side.sync.takeList(got.chats)
    side.composer.drawComposer()
  }
  const giveButton = (key, label, onclick, more = {}) =>
    el('button', { class: `btn btn-sm${more.tone ?? ''}`, type: 'button', 'data-give': key, onclick }, label)
  function giveEdit(s) {
    const { keep } = s
    const turns = chats.get(s.id)?.turns ?? []
    const done = turns.filter((x) => x.status === 'done' && x.answer.trim())
    keep.area.disabled = keep.busy
    const pickOne = (x) => {
      const on = keep.turns.includes(x.id)
      const box = el('input', {
        type: 'checkbox',
        'data-give': x.id,
        disabled: keep.busy,
        onchange: () => {
          const next = turns.map((y) => y.id).filter((id) => (id === x.id ? !on : keep.turns.includes(id)))
          Object.assign(keep, keptPick(keep, turns, next))
          side.composer.drawComposer()
        },
      })
      box.checked = on
      return el(
        'label',
        { class: 'c-give-pick', title: x.question.trim() },
        box,
        el('span', { class: 'c-item-title' }, x.question.trim()),
      )
    }
    return el(
      'div',
      { class: 'c-give' },
      el('div', { class: 'c-give-title' }, t.giveTitle),
      done.length > 1 &&
        el('div', { class: 'c-give-picks', role: 'group', 'aria-label': t.givePick }, done.map(pickOne)),
      keep.area,
      el('p', { class: 'c-note', 'data-hint': '' }, giveHint(s)),
      keep.error && el('p', { class: 'c-note warn', role: 'alert' }, keep.error),
      keep.error && keep.now && el('div', { class: 'c-quoted', title: keep.now }, keep.now),
      el(
        'div',
        { class: 'c-give-acts' },
        el(
          'button',
          {
            class: 'btn btn-sm btn-primary',
            type: 'button',
            'data-save': '',
            'data-give': 'save',
            disabled: keep.busy || !keep.text.trim(),
            onclick: () => void keepGive(s),
          },
          t.giveSave,
        ),
        giveButton('cancel', t.cancel, () => {
          s.keep = null
          side.composer.drawComposer()
          side.composer.input.focus({ preventScroll: true })
        }),
      ),
    )
  }
  function takenLine({ taken }, session) {
    const when = whenLabel(taken.at)
    if (taken.sessionId === session.sessionId) return fill(t.giveTaken, { when })
    return taken.accountLabel
      ? fill(t.giveTakenBy, { who: taken.accountLabel, when })
      : fill(t.giveTakenAny, { when })
  }
  function giveKept(s, kept) {
    const drop = (on) => () => {
      s.dropKept = on
      // WHY: ADR-0155: a yes deletes the conclusion this question was asked about, never one that came while it waited.
      s.dropRev = chats.get(s.id)?.keptRev
      s.dropError = ''
      side.composer.drawComposer()
    }
    const changed = s.dropError && el('p', { class: 'c-note warn', role: 'alert' }, s.dropError)
    if (s.unseen)
      return el(
        'div',
        { class: 'c-give' },
        el('span', { role: 'alert' }, t.giveUnread),
        el(
          'div',
          { class: 'c-give-acts' },
          giveButton('retry', t.retry, () => void openGive(s, s.unseen.turn), { tone: ' btn-primary' }),
          giveButton('later', t.cancel, () => {
            s.unseen = null
            side.composer.drawComposer()
          }),
        ),
      )
    if (s.dropKept)
      return el(
        'div',
        { class: 'c-give' },
        el('span', { role: 'status' }, s.dropError || t.giveDropAsk),
        el(
          'div',
          { class: 'c-give-acts' },
          giveButton('yes', t.giveDrop, () => void keepGive(s, true), { tone: ' c-danger' }),
          giveButton('no', t.cancel, drop(false)),
        ),
      )
    const more = [
      textButton(t.giveEdit, () => void openGive(s), { 'data-give': 'edit' }),
      textButton(t.giveDrop, drop(true), { 'data-give': 'drop' }),
    ]
    if (kept.taken)
      return el(
        'div',
        { class: 'c-give taken' },
        changed,
        el('span', { class: 'c-give-said' }, icon('check', 14), takenLine(kept, chats.get(s.id).session)),
        el('div', { class: 'c-give-acts' }, more),
      )
    const line = fill(t.giveLine, { cmd: `sideby sidechat take ${s.id}` })
    return el(
      'div',
      { class: 'c-give' },
      changed,
      el('span', null, t.giveSaved),
      el('code', { class: 'setup-code c-give-line' }, line),
      el(
        'div',
        { class: 'c-give-acts' },
        giveButton(
          'copy',
          s.lineCopied === undefined ? t.giveCopy : s.lineCopied ? t.copied : t.copyFailed,
          async () => {
            s.lineCopied = await copyText(line)
            live.textContent = s.lineCopied ? t.copied : t.copyFailed
            drawGive()
            setTimeout(() => {
              s.lineCopied = undefined
              drawGive()
            }, SAID_MS)
          },
          { tone: ' btn-primary' },
        ),
        more,
      ),
    )
  }
  function drawGive() {
    const s = current()
    if (!s) return
    const chat = chats.get(s.id)
    const { keep } = s
    if (keep && keep.area.value !== keep.text) keep.area.value = keep.text
    const about = keep
      ? [keep.turns, keep.busy, keep.error, keep.now, giveHint(s), chat?.turns?.map((x) => x.status)]
      : [
          chat?.kept,
          Boolean(s.unseen),
          s.dropKept,
          s.dropError,
          s.lineCopied,
          chat?.kept?.taken && whenLabel(chat.kept.taken.at),
        ]
    const key = JSON.stringify([s.uid, Boolean(keep), about])
    if (giveBox._key === key) return
    const moves = giveBox._of === s
    const held = giveBox.contains(document.activeElement) ? document.activeElement : null
    // WHY: a button that goes grey while its request runs gives the focus up; it comes back to what stands there after.
    const lost = document.activeElement === document.body ? giveBox._lost : null
    const name = (held ? held.getAttribute('data-give') : lost) || null
    giveBox._key = key
    giveBox._of = s
    giveBox._lost = null
    const empties = !keep && !chat?.kept
    // WHY: the text field is one node, so the box is measured before the next body takes it away.
    const body = () => (keep ? giveEdit(s) : empties ? '' : giveKept(s, chat.kept))
    grow(giveBox, moves, () => giveBox.replaceChildren(body()), { empties })
    // WHY: never the question field: a second Enter after the one on Delete would ask what stands there.
    if (empties) {
      if (name)
        [...side.transcript.thread.querySelectorAll('[data-give-open]')]
          .at(-1)
          ?.focus({ preventScroll: true })
      return
    }
    if (keep && held === keep.area) return held.focus({ preventScroll: true })
    const find = (x) => x && giveBox.querySelector(`[data-give="${x}"]:not(:disabled)`)
    const back = find(name) ?? find(GIVE_NEXT[name])
    if (back) back.focus({ preventScroll: true })
    else if (keep?.busy) giveBox._lost = name
  }
  side.add('tray', { id: 'give', order: 10, at: 'over', node: giveBox, draw: drawGive })
  side.add('act', {
    id: 'give',
    order: 30,
    draw: (s, turn, { phase }) =>
      phase === 'done' &&
      textButton(t.give, () => void openGive(s, turn), {
        key: 'give',
        title: t.giveTip,
        'data-give-open': '',
      }),
  })
  return { openGive, lookKept }
}
