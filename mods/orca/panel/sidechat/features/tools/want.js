import { fill, stepDoes } from '../../rules.js'

export function createWant(side) {
  const { el, text: t } = side.host
  const { ask, chats, over } = side.state

  /** ADR-0163: what the answer waits for, at the end of it. The card is made once, so what was picked or typed in it stays. */
  function putWant(s, box, turn, want) {
    const gone = !want && s.wantGone === turn.id
    const now = want ? want.id : gone ? 'gone' : ''
    if (box.wants === now) return
    box.wants = now
    // WHY: the button the user pressed goes with the card; what they do next is in the box.
    if (box.node.contains(document.activeElement)) side.composer.input.focus({ preventScroll: true })
    const next = want ? wantCard(s, turn, want) : gone ? el('p', { class: 'c-note' }, t.askGone) : null
    side.kit.grow(box.node, box.drawn, () => box.node.replaceChildren(...(next ? [next] : [])), {
      empties: !next,
    })
  }
  function wantCard(s, turn, want) {
    const id = `want-${++side.now.seq}`
    const questions = want.kind === 'question' ? (want.questions ?? []) : []
    const { does, tool } = stepDoes(want)
    const bad = el('p', { class: 'c-note warn', role: 'alert', hidden: true })
    let going = false
    // WHY: what stands on the card while an answer is on its way is that answer. The buttons keep the focus.
    const hold = (on) => {
      card.classList.toggle('going', on)
      for (const b of card.querySelectorAll('button'))
        if (on) b.setAttribute('aria-disabled', 'true')
        else b.removeAttribute('aria-disabled')
      for (const x of card.querySelectorAll('input')) x.readOnly = on
    }
    const reply = async (allow, answers) => {
      if (going) return
      going = true
      hold(true)
      const got = await ask('reply', {
        chat: s.id,
        turn: turn.id,
        ask: want.id,
        allow,
        ...(answers ? { answers } : {}),
      })
      if (got.ok || got.code === 'ask-gone') {
        const taken = got.ok && got.taken !== false
        over.add(want.id)
        if (chats.has(s.id)) chats.get(s.id).asking = null
        s.wantGone = taken ? '' : turn.id
        if (!taken) void side.sync.load(s.id)
        side.sync.told()
        return
      }
      going = false
      hold(false)
      bad.textContent =
        got.code === 'lost' ? t.askUnsure : `${t.askFailed}${side.problems.sayWhy(got, turn.account)}`
      bad.hidden = false
      // WHY: an answer whose reply was lost can have been taken; what sideby has says so.
      void side.sync.load(s.id)
    }
    const button = (label, onclick, main = false) =>
      el('button', { class: `btn btn-sm${main ? ' btn-primary' : ''}`, type: 'button', onclick }, label)
    const what = want.input || want.title
    const body = questions.length
      ? askQuestions(questions, reply, button)
      : [
          want.input &&
            want.title &&
            !want.input.includes(want.title) &&
            el('p', { class: 'c-want-say' }, want.title),
          el('pre', { class: 'c-want-what', tabindex: '0' }, what),
          want.cut && el('p', { class: 'c-note warn' }, t.askCut),
          want.reason && el('p', { class: 'c-note' }, want.reason),
          bad,
          el(
            'div',
            { class: 'c-want-acts' },
            button(t.allow, () => void reply(true), true),
            button(t.deny, () => void reply(false)),
          ),
        ]
    const card = el(
      'div',
      { class: 'c-want-card', role: 'group', 'aria-labelledby': id },
      el('div', { class: 'c-want-title', id }, fill(t.asks[questions.length ? 'question' : does], { tool })),
      ...body.filter(Boolean),
      questions.length > 0 && bad,
    )
    return card
  }
  /** ADR-0163: one question with one answer is answered by the click on it; anything more is answered together. */
  function askQuestions(questions, reply, button) {
    const picks = questions.map(() => new Set())
    const texts = []
    const at = questions.length === 1 && !questions[0].multiSelect
    const typed = (i) => texts[i].value.trim()
    // WHY: by id: two questions, or two options, can read the same once they were cleaned to be shown.
    const said = (i) => (typed(i) ? { text: typed(i) } : picks[i].size ? { options: [...picks[i]] } : null)
    const send = () => {
      if (questions.every((_, i) => said(i)))
        void reply(true, Object.fromEntries(questions.map((q, i) => [q.id, said(i)])))
    }
    const done = button(t.askAnswer, send, true)
    const look = () => {
      done.disabled = !questions.every((_, i) => said(i))
    }
    const asked = questions.map((q, i) => {
      const drawPicks = () => {
        options.forEach((b, n) => {
          b.setAttribute('aria-pressed', String(picks[i].has(q.options[n].id)))
        })
        look()
      }
      const options = (q.options ?? []).map((x) =>
        el(
          'button',
          {
            class: `c-option${q.multiSelect ? ' many' : ''}`,
            type: 'button',
            'aria-pressed': 'false',
            onclick: (ev) => {
              if (ev.currentTarget.getAttribute('aria-disabled')) return
              if (at) return void reply(true, { [q.id]: { options: [x.id] } })
              // WHY: what is on the screen is what is sent: a pick and own words are never both there.
              texts[i].value = ''
              const on = picks[i].has(x.id)
              if (!q.multiSelect) picks[i].clear()
              if (on) picks[i].delete(x.id)
              else picks[i].add(x.id)
              drawPicks()
            },
          },
          el('span', null, x.label),
          x.description && el('span', { class: 'c-option-why' }, x.description),
        ),
      )
      texts[i] = el('input', {
        class: 'c-want-text',
        type: 'text',
        placeholder: t.askOther,
        'aria-label': `${t.askOther}: ${q.question}`,
        oninput: () => {
          if (typed(i)) picks[i].clear()
          drawPicks()
        },
        onkeydown: (ev) => {
          if (ev.key !== 'Enter' || ev.isComposing || ev.keyCode === 229) return
          ev.preventDefault()
          send()
        },
      })
      return el(
        'div',
        { class: 'c-want-q', role: 'group', 'aria-label': q.question },
        el('p', { class: 'c-want-say' }, q.question),
        el('div', { class: 'c-options' }, options),
        texts[i],
      )
    })
    look()
    return [
      ...asked,
      el(
        'div',
        { class: 'c-want-acts' },
        done,
        button(t.askSkip, () => void reply(false)),
      ),
    ]
  }
  return {
    make: () => ({ node: el('div', { class: 'c-want' }), wants: '' }),
    draw(s, box, turn, { want }) {
      putWant(s, box, turn, want)
      box.drawn = true
    },
  }
}
