export function createComposer(side) {
  const { el, text: t, familyBadge, morph } = side.host
  const { current, lastTurn, answerers, whosKey, subject } = side.state
  const { icon, unseen } = side.kit
  const input = el('textarea', {
    class: 'c-input',
    rows: '1',
    'aria-label': t.placeholder,
    oninput: () => {
      const s = current()
      if (!s) return
      s.draft = input.value
      drawComposer()
      side.tell('typed', s)
    },
    onkeydown: (ev) => {
      // WHY: the Enter that ends an input method's word must not send; some report it only by key code 229.
      if (ev.isComposing || ev.keyCode === 229) return
      side.all('key').find((x) => x.take(ev, current()))
    },
  })
  const who = el('button', {
    class: 'c-who',
    type: 'button',
    title: t.whoTip,
    'aria-haspopup': 'dialog',
    onclick: () => side.who.openWho(),
  })
  // WHY: Orca Chat says under the box where a message goes; here that is the account that answers.
  const whose = el('button', {
    class: 'c-whose',
    type: 'button',
    title: t.whoTip,
    'aria-haspopup': 'dialog',
    onclick: () => side.who.openWho(),
  })
  const go = el('button', {
    class: 'c-go',
    type: 'button',
    onclick: () => (side.asking.busyHere() ? side.asking.stop() : submit()),
  })
  const plus = el(
    'button',
    {
      class: 'c-plus',
      type: 'button',
      title: t.add,
      'aria-label': t.add,
      onclick: () => (choices() ? side.menus.togglePop('add', side.files.openAdd) : side.files.chooseFiles()),
    },
    icon('plus', 16),
  )
  input.addEventListener('focus', () => void side.answerer.readAhead())
  /** WHY: the words of the question for a feature that completes them; `from` and `to` are the same with nothing selected. */
  const box = {
    caret: () => ({ from: input.selectionStart, to: input.selectionEnd }),
    replace(from, to, text) {
      // WHY: with nothing to take out, `delete` takes the sign before the caret, as the key does.
      if (from === to && !text) return
      input.focus({ preventScroll: true })
      input.setSelectionRange(from, to)
      // WHY: old as it is, only this way of writing can be undone with the keyboard; the field then says `input` itself.
      if (document.execCommand(text ? 'insertText' : 'delete', false, text)) return
      input.setRangeText(text, from, to, 'end')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    },
  }
  /** WHY: what is pasted, dropped or pressed in another text field of this view is that field's, never the question's. */
  const otherField = (x) =>
    x !== input &&
    (x?.tagName === 'TEXTAREA' || (x?.tagName === 'INPUT' && x.getAttribute('type') === 'text'))
  /** WHY: what ends after a while must not take the focus from such a field, or its next Enter would ask. */
  function takeFocus() {
    const at = document.activeElement
    if (!side.shell.node.contains(at) || !otherField(at)) input.focus({ preventScroll: true })
  }
  /** WHY: a button with one thing to do does it; only more than one is a menu. */
  const choices = () => side.all('attach').length > 1
  const node = el('div', { class: 'c-composer' })
  side.add('key', {
    id: 'send',
    order: 90,
    take(ev) {
      if (ev.key !== 'Enter' || ev.shiftKey) return false
      ev.preventDefault()
      // WHY: ADR-0150: a question goes by a key the user pressed for it, never by one still held from an answer given elsewhere.
      if (ev.repeat) return true
      const s = current()
      if (!side.asking.busyHere()) submit()
      else if (s.draft.trim()) {
        s.early = true
        drawComposer()
      }
      return true
    },
  })
  side.add('tool', { id: 'plus', order: 10, node: plus })
  side.add('tool', { id: 'who', order: 20, node: who })
  side.add('tool', { id: 'go', order: 90, node: go })
  side.add('tool', { id: 'whose', order: 10, at: 'under', node: whose })
  side.add('menu', { id: 'who', over: () => who, align: 'end', closed: () => tellWho(false) })
  side.add('menu', {
    id: 'add',
    over: () => plus,
    align: 'start',
    closed: () => choices() && plus.setAttribute('aria-expanded', 'false'),
  })
  function wire() {
    const nodes = (place, at) => side.all(place).flatMap((x) => ((x.at ?? 'box') === at ? [x.node] : []))
    if (choices()) {
      plus.setAttribute('aria-haspopup', 'dialog')
      plus.setAttribute('aria-expanded', 'false')
    }
    node.append(
      el('div', { class: 'c-over' }, nodes('tray', 'over')),
      el(
        'div',
        { class: 'c-box' },
        nodes('tray', 'box'),
        input,
        el('div', { class: 'c-tools' }, nodes('tool', 'box')),
      ),
      el('div', { class: 'c-under' }, nodes('tool', 'under')),
      side.files.chooser,
    )
  }

  function drawComposer() {
    side.draft.tellBoxed()
    const s = current()
    side.shell.foot.hidden = !s || Boolean(side.now.trouble)
    if (side.shell.foot.hidden) return
    const a = side.answerer.answerer(s)
    for (const x of side.all('tray')) x.draw(s, a)
    side.transcript.drawEmpty(s)
    if (input._of !== s) {
      input._of = s
      input.value = s.draft
    } else if (input.value !== s.draft) input.value = s.draft
    const hint =
      side.draft.placeholder(s) ?? (lastTurn(s.id) || s.sending ? t.followPlaceholder : t.placeholder)
    if (input.placeholder !== hint) input.placeholder = hint
    const got = answerers.get(whosKey(subject().session))
    const nobody = !a && Boolean(got)
    plus.classList.toggle('busy', Boolean(s.shooting))
    // WHY: the buttons that ask again stand in the thread and wait for the files too.
    if (Boolean(s.waited) !== side.draft.held(s)) {
      s.waited = side.draft.held(s)
      side.transcript.drawThread()
    }
    if (choices()) plus.setAttribute('aria-expanded', String(side.now.open?.kind === 'add'))
    const next = el(
      'button',
      {
        class: `c-who${nobody ? ' warn' : ''}`,
        type: 'button',
        title: a
          ? [
              t.whoTip,
              `${a.label} · ${side.answerer.sayModel(a)}`,
              a.read && (a.read === 'whole' ? t.fromWhole : t.fromPart),
            ]
              .filter(Boolean)
              .join('\n')
          : t.whoTip,
        'aria-haspopup': 'dialog',
      },
      a && familyBadge(a.family, a.ref),
      a && unseen(`${a.label} `),
      // WHY: beside the tool's own mark the vendor's name only takes the room the version needs.
      el('span', { class: 'c-who-name' }, a ? side.who.nameOf(a) || t.modelDefault : nobody ? t.who : ''),
      a?.effort && [unseen(' · '), el('span', { class: 'c-who-model' }, side.who.shortEffort(a.effort))],
      a && !a.fixed && unseen(` ${a.pinned ? t.pinned : t.following}`),
      el('span', { class: 'c-chev', 'aria-hidden': 'true' }, icon('chevDown', 12)),
    )
    next._on = who._on
    morph(who, next)
    const under = el(
      'button',
      {
        class: 'c-whose',
        type: 'button',
        title: who.title,
        'aria-haspopup': 'dialog',
        'aria-expanded': String(side.now.open?.kind === 'who'),
        disabled: !a,
      },
      a && icon('user', 12),
      a && el('span', { class: 'c-whose-name' }, a.label),
      // WHY: who failed goes on for one question, which is neither of the two.
      a && !a.fixed && el('span', { class: 'c-whose-mode' }, a.pinned ? t.pinned : t.following),
    )
    under._on = whose._on
    morph(whose, under)
    who.setAttribute('aria-expanded', String(side.now.open?.kind === 'who'))
    const busy = side.asking.busyHere()
    const word = busy ? (side.asking.stoppingNow(s) ? t.stopping : t.stop) : t.send
    // WHY: the card says what to do and asks again; the arrow could only show the same card again.
    const stuck = nobody && ['no-accounts', 'none-signed-in'].includes(s.error?.code)
    go.disabled = busy ? side.asking.stoppingNow(s) : stuck || !canSend(s, a)
    if (go._word !== word) {
      go._word = word
      go.title = word
      go.setAttribute('aria-label', word)
      go.replaceChildren(icon(busy ? 'square' : 'up', busy ? 14 : 16))
      go.classList.toggle('busy', busy)
    }
    for (const x of side.all('tool')) x.draw?.(s, a)
  }
  const canSend = (s, a = side.answerer.answerer(s)) =>
    Boolean(s.draft.trim()) && !side.draft.held(s) && !side.say.blind(s, a)
  function submit() {
    const s = current()
    if (s && !side.asking.busyHere() && canSend(s)) void side.asking.send(s.id, side.draft.inBox(s))
  }

  const tellWho = (on) => {
    for (const button of [who, whose]) button.setAttribute('aria-expanded', String(on))
  }
  return { node, drawComposer, input, box, otherField, takeFocus, plus, tellWho, who, wire }
}
