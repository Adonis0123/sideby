import { fill, stepDoes } from '../../rules.js'

/** ADR-0163: how many steps stand open while it works, and how many that went wrong stay in sight afterwards. */
const LIVE_STEPS = 4
const BAD_STEPS = 3
/** WHY: one step often follows the last at once, and the word must not flicker between them. */
const THINKS_MS = 400
/** WHY: the shape Orca Chat gives each kind of tool (Orca 1.4.323), drawn as Lucide has it. */
const ICONS = {
  read: 'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  change:
    'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zm15 5 4 4',
  search: 'm21 21-4.34-4.34M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0',
  web: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20',
  helper:
    'M12 8V4H8M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM2 14h2M20 14h2M15 13v2M9 13v2',
  question:
    'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2zM12 11h.01M16 11h.01M8 11h.01',
  plug: 'M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z',
  other:
    'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z',
}

export function createSteps(side) {
  const { el, text: t } = side.host
  const { icon } = side.kit
  for (const [id, path] of Object.entries(ICONS)) side.add('icon', { id: `step-${id}`, path })

  const iconOf = (does, x) =>
    does === 'run'
      ? 'terminal'
      : does === 'skill'
        ? 'skill'
        : does === 'note'
          ? 'message'
          : `step-${does === 'other' && x.tool?.startsWith('mcp__') ? 'plug' : does}`
  const stepWords = (x) => {
    const { does, tool } = stepDoes(x)
    // WHY: a command can come with words of its own for what it does, which need no "Run" before them.
    const told = does === 'run' && x.input && !x.input.includes(x.title.replace(/… \[cut\]$/, ''))
    const word = told ? '' : fill(t.does[does], { tool })
    return {
      does: told ? 'run told' : does,
      icon: iconOf(does, x),
      word,
      // WHY: a line cut at its end would show where a file is and never which one.
      title:
        x.title === x.tool
          ? ''
          : does === 'read' || does === 'change'
            ? x.title.replace(/^.*\/(?=[^/]+\/[^/]+$)/, '')
            : x.title,
    }
  }
  /** ADR-0163: one step in one line; a click shows what it was given and what came of it. It holds text from anywhere, so only as text. */
  function stepRow(box) {
    const r = { open: false }
    r.go = el('button', {
      class: 'c-step',
      type: 'button',
      'aria-expanded': 'false',
      onclick: () => {
        r.open = !r.open
        side.transcript.holdStill()
        r.go.setAttribute('aria-expanded', String(r.open))
        if (!r.fold) {
          r.fold = el('div', { class: 'k-fold' }, el('div', { class: 'k-fold-in' }))
          r.in.append(r.fold)
          // WHY: a box that opens needs one state to open from.
          void r.fold.offsetHeight
        }
        if (r.open) putDetail(r)
        r.fold.inert = !r.open
        r.fold.classList.toggle('open', r.open)
      },
    })
    r.in = el('div', { class: 'k-item-in' }, r.go)
    r.node = el('div', { class: 'k-item' }, r.in)
    if (box.drawn) {
      r.node.classList.add('came')
      // WHY: a thread that is shown again would play it again.
      r.node.addEventListener('animationend', () => r.node.classList.remove('came'))
    }
    return r
  }
  function putDetail(r) {
    const { kind, title, input: given, result } = r.step
    const part = (name, text) =>
      text && el('pre', { class: 'c-step-text', role: 'group', 'aria-label': name, tabindex: '0' }, text)
    const now = JSON.stringify([given, result, title])
    if (r.detail === now) return
    r.detail = now
    r.fold.firstChild.replaceChildren(
      el(
        'div',
        { class: `c-step-more${kind === 'note' ? ' note' : ''}` },
        part(t.stepInput, given || title),
        part(t.stepResult, result),
      ),
    )
  }
  function putStep(r, x, growing) {
    // WHY: what was running when the answer was stopped has not come to an end anybody saw.
    const status = !growing && x.status === 'running' ? 'stopped' : x.status
    const now = JSON.stringify([x, status])
    if (r.now === now) return
    r.now = now
    r.step = x
    const { does, icon: name, word, title } = stepWords(x)
    const said = { failed: t.stepFailed, denied: t.stepDenied, stopped: t.stepStopped }[status]
    r.go.className = `c-step ${does} ${status}`
    r.go.title = `${word} ${x.title}`.trim()
    r.go.replaceChildren(
      ...[
        icon(name, 14),
        word && el('span', { class: 'c-step-word' }, word),
        el('span', { class: 'c-step-title' }, title),
        said && el('span', { class: 'c-step-said' }, said),
        status === 'running' && el('span', { class: 'c-step-now', role: 'img', 'aria-label': t.stepRunning }),
        el('span', { class: 'c-steps-chev', 'aria-hidden': 'true' }, icon('chevDown', 14)),
      ].filter(Boolean),
    )
    if (r.open) putDetail(r)
  }
  /** ADR-0165: the Host said that the last step ended and no word has come: what goes on now is the model's. */
  function thinks(box, did) {
    clearTimeout(box.later)
    if (did.some((x) => x.status === 'running')) {
      box.rests = 0
      return false
    }
    box.rests ||= box.drawn ? performance.now() : Number.NEGATIVE_INFINITY
    const left = box.rests + THINKS_MS - performance.now()
    if (left > 0) box.later = setTimeout(side.transcript.drawThread, left)
    return left <= 0
  }
  /**
   * ADR-0163: what the answer did. While it works the last steps stand open; afterwards one line stands for all of them,
   * with what went wrong below it. The line has the place and the height of the one that says it is being read.
   */
  function putSteps(s, box, turn, { growing, phase, want }) {
    const steps = turn.steps ?? []
    box.node.hidden = !steps.length
    if (!steps.length) return
    if (!box.head) {
      box.head = el('button', {
        class: 'c-steps-head',
        type: 'button',
        onclick: () => {
          box.open = !box.open
          side.transcript.holdStill()
          side.transcript.drawThread()
        },
      })
      box.list = el('div', { class: 'c-steps-list' })
      box.left = el('p', { class: 'c-note', hidden: true })
      box.node.replaceChildren(box.head, box.left, box.list)
    }
    const did = steps.filter((x) => x.kind !== 'note')
    const bad = did.filter((x) => x.status === 'failed' || x.status === 'denied')
    // WHY: rows that fold away above what someone reads would move it, so they stay until the end is in sight again.
    box.keeps = growing || Boolean(box.keeps && !s.stick)
    const open = new Set(
      box.open
        ? steps
        : [
            ...(box.keeps
              ? steps.filter((x, i) => i >= steps.length - LIVE_STEPS || box.rows.get(x.id)?.open)
              : []),
            ...bad.slice(-BAD_STEPS),
            // WHY: what was cut off half way is what someone has to look at.
            ...(growing ? [] : did.filter((x) => x.status === 'running')),
          ],
    )
    const n = did.length + (turn.stepsLeftOut ?? 0)
    const failed = bad.filter((x) => x.status === 'failed').length
    const more = open.size < steps.length || box.open
    // WHY: once words come, the line under them says that it goes on; this one then says what was done, as in Orca Chat.
    const works = growing && phase !== 'streaming'
    const words = [
      want
        ? t.needsYou
        : works
          ? thinks(box, did)
            ? t.thinkingNow
            : t.stepsNow
          : n === 1
            ? t.step
            : fill(t.steps, { n }),
      (want || works) && more && fill(t.stepsMore, { n }),
      !growing && failed && fill(t.stepsFailed, { n: failed }),
      !growing && bad.length > failed && fill(t.stepsDenied, { n: bad.length - failed }),
    ].filter(Boolean)
    const head = words.join(' · ')
    if (box.says !== `${head} ${more}`) {
      box.says = `${head} ${more}`
      box.head.replaceChildren(
        el('span', null, head),
        ...(more ? [el('span', { class: 'c-steps-chev', 'aria-hidden': 'true' }, icon('chevDown', 14))] : []),
      )
    }
    box.head.disabled = !more
    box.head.classList.toggle('wait', works && !want)
    box.head.setAttribute('aria-expanded', String(Boolean(box.open)))
    box.left.hidden = !box.open || !turn.stepsLeftOut
    if (!box.left.hidden) box.left.textContent = fill(t.stepsLeftOut, { n: turn.stepsLeftOut })
    const known = new Set(steps.map((x) => x.id))
    for (const [id, r] of box.rows)
      if (!known.has(id)) {
        r.node.remove()
        box.rows.delete(id)
      }
    let place = box.list.firstChild
    for (const x of steps) {
      let r = box.rows.get(x.id)
      // WHY: a chat can hold thousands of steps; one that was never looked at is not on the page.
      if (!r && !open.has(x)) continue
      if (!r) {
        r = stepRow(box)
        box.rows.set(x.id, r)
      }
      putStep(r, x, growing)
      r.node.classList.toggle('gone', !open.has(x))
      r.node.inert = !open.has(x)
      if (r.node === place) place = place.nextSibling
      else box.list.insertBefore(r.node, place)
    }
  }
  return {
    make: () => ({ node: el('div', { class: 'c-steps', hidden: true }), rows: new Map() }),
    draw(s, box, turn, about) {
      putSteps(s, box, turn, about)
      box.drawn = true
    },
  }
}
