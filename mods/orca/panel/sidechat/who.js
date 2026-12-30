import { modelName } from './names.js'
import { fill, MOVE_MS, modelsKey, reasonOf, serviceOf } from './rules.js'

const MODELS_WAIT_MS = 150
/** WHY: as tall as Orca Chat's with its models listed. */
const LEAST_PX = 293
/** ADR-0163: what the session's permission mode does without asking; of one not known here nothing is said. */
const ACTS = { bypassPermissions: 'actsAlone', auto: 'actsAlone', acceptEdits: 'editsAlone' }

export function createWho(side) {
  const { text: t, el, familyBadge, familyName } = side.host
  const { subject, current, answerers, whosKey, models, calm } = side.state
  const { icon } = side.kit
  /** WHY: `still` says whether the one who asked for it goes on wanting it; what it waits for can take a moment. */
  async function openWho(still) {
    if (side.now.open?.kind === 'who') return side.menus.closePop(true)
    side.now.listing = false
    const { session } = subject()
    const s = current()
    const was = side.now.open
    const { goes } = side.now
    const a = side.answerer.answerer(s)
    const held = answerers.get(whosKey(session))
    // WHY: what is known soon is waited for, so the list opens at its final size.
    const ready = Promise.all([
      held && !held.failed ? null : side.answerer.readAnswerers(session),
      a && side.answerer.readModels(a),
    ])
    void ready.then(nameAgain)
    await Promise.race([ready, new Promise((r) => setTimeout(r, MODELS_WAIT_MS))])
    if (!side.now.shown || current() !== s || side.now.open !== was) return
    // WHY: New can stay in the same empty chat, and it is still somewhere the user went on to.
    if (side.now.goes !== goes || still?.() === false) return
    side.menus.openPop('who', whoRows(), t.who, true)
    const { pop } = side.menus
    const list = pop.querySelector('.c-who-rows')
    // WHY: as high as its accounts need and the panel allows, set once: nothing that comes later or is chosen resizes it.
    pop.style.height = `${Math.max(LEAST_PX, pop.offsetHeight + list.scrollHeight - list.clientHeight)}px`
    const on = list.querySelector('.c-pick.on')
    if (on) list.scrollTop = Math.max(0, on.offsetTop + on.offsetHeight - list.clientHeight)
    ;(on ?? pop.querySelector('.c-pick.on'))?.focus({ preventScroll: true })
    side.composer.tellWho(true)
  }
  /** WHY: only for the screen: a model is asked for by its id. The Host's own list names it best. */
  const nameOf = (a, model = a.model) =>
    models.get(modelsKey(a))?.models?.find((m) => m.id === model)?.title ?? modelName(model)
  const nameBy = (ref = '', model = '') =>
    nameOf(side.answerer.accountOf(ref) ?? { ref, family: ref.split(':')[0] }, model)
  const sayEffort = (effort) => (effort ? (t[effort] ?? t.effortWord[effort] ?? effort) : t.effortDefault)
  const shortEffort = (effort) => t.effortShort[effort] ?? sayEffort(effort)
  function drawWho() {
    side.menus.redraw(whoRows())
    nameAgain()
  }
  let named = null
  /** WHY: a list of models that has just been read also has the names that the button and the answers show. */
  function nameAgain() {
    const s = side.now.shown && !side.now.trouble && current()
    const a = s && side.answerer.answerer(s)
    const list = a && models.get(modelsKey(a))
    if (!list || list === named) return
    named = list
    side.composer.drawComposer()
    side.transcript.drawThread()
  }
  const whyNot = (a) =>
    ({ 'not-signed-in': t.whyLogin, 'no-safe-way': t.whyTool, 'api-unsupported': t.whyCodexApi })[
      reasonOf(a)
    ] ?? a.why
  function whoRows() {
    const s = current()
    const { family } = subject().session
    const got = answerers.get(whosKey(subject().session))
    const now = side.answerer.answerer(s)
    const set = side.answerer.wanted(subject().session)
    const isOn = (a) => Boolean(set?.pinned) && a.ref === set.ref
    const row = (a) =>
      el(
        'button',
        {
          class: `c-item c-pick${isOn(a) ? ' on' : ''}`,
          key: a.ref,
          type: 'button',
          role: 'radio',
          'aria-checked': String(isOn(a)),
          disabled: !a.canAnswer,
          // WHY: ADR-0161: an account alone goes on with the session's model; chosen already, its model stays.
          onclick: () => (isOn(a) ? side.answerer.stay() : side.answerer.chooseAccount(a)),
        },
        familyBadge(a.family, a.ref),
        el(
          'span',
          { class: 'c-item-title' },
          a.label,
          !a.canAnswer && el('span', { class: 'c-item-why' }, whyNot(a)),
          a.canAnswer &&
            side.say.blind(s, a) &&
            el('span', { class: 'c-item-why' }, fill(t.blind, { tool: familyName(a.family) })),
          a.canAnswer &&
            own(a) &&
            a.tools === false &&
            !got.toolsWhy &&
            el('span', { class: 'c-item-why' }, t.recordOnly),
        ),
        a.canAnswer &&
          a.usedPercent !== undefined &&
          el('span', { class: 'c-item-side' }, fill(t.used, { n: a.usedPercent })),
        el('span', { class: 'c-tick', 'aria-hidden': 'true' }, isOn(a) && icon('check', 14)),
      )
    const follows = Boolean(set && !set.pinned)
    const follow = el(
      'button',
      {
        class: `c-item c-pick c-follow${follows ? ' on' : ''}`,
        key: 'follow',
        type: 'button',
        role: 'radio',
        'aria-checked': String(follows),
        title: t.followNote,
        disabled: !got?.follow && !got?.pin && !set?.pinned,
        // WHY: a choice whose account cannot answer now looks like following, and would come back later.
        onclick: () => side.answerer.choose({ follow: true }),
      },
      el('span', { class: 'c-item-title' }, t.follow, el('span', { class: 'c-item-why' }, t.followShort)),
      got?.follow && sayFollowed(got.follow),
      el('span', { class: 'c-tick', 'aria-hidden': 'true' }, follows && icon('check', 14)),
    )
    const all = got?.accounts ?? []
    const kept = Boolean(set?.pinned)
    // WHY: ADR-0150: an API session's own tool is another service too; one that cannot answer stands with its tool.
    const own = (a) => (a.canAnswer ? serviceOf(a) === serviceOf(got.source) : a.family === family)
    const others = all.filter((a) => !own(a))
    return [
      el(
        'div',
        { class: 'c-who-list', key: 'who' },
        el(
          'div',
          { class: 'c-list-h c-who-h', key: 'h' },
          el('span', {}, t.who),
          // WHY: its room is there before a choice, so choosing moves no row.
          el(
            'span',
            { class: `c-who-kept${kept ? ' on' : ''}`, title: kept ? t.pinnedNote : null },
            t.keptShort,
          ),
        ),
        got?.reason &&
          !now &&
          el(
            'p',
            { class: 'c-note warn', key: 'reason' },
            got.reason.code === 'cannot-answer'
              ? t.errors.choose[1]
              : (t.errors[got.reason.code]?.[0] ?? got.reason.message),
          ),
        el(
          'div',
          { class: 'c-picks', role: 'radiogroup', 'aria-label': t.who, key: 'list' },
          follow,
          el(
            'div',
            { class: 'c-who-rows', key: 'rows' },
            all.filter(own).map(row),
            got?.toolsWhy === 'folder-gone' &&
              el('p', { class: 'c-none c-kept-note', key: 'folder' }, t.folderGone),
            // WHY: ADR-0163: it holds for every account that can use the session's tools, and these are above it.
            got?.mode &&
              ACTS[got.mode] &&
              all.some((a) => a.canAnswer && a.tools) &&
              el('p', { class: 'c-none c-kept-note', key: 'mode' }, t[ACTS[got.mode]]),
            others.length > 0 && [
              el('div', { class: 'c-list-h', key: 'other' }, t.otherTools),
              el(
                'p',
                { class: 'c-none', key: 'note' },
                // WHY: ADR-0163: no other service has tools yet, so it is said once for all of them.
                others.some((a) => a.tools === false)
                  ? `${t.otherNote}${t.fullStop.slice(1)}${t.recordOnly}${t.fullStop.trim()}`
                  : t.otherNote,
              ),
              others.map(row),
            ],
            el('p', { class: 'c-none c-kept-note', key: 'kept' }, t.keptNote),
          ),
        ),
      ),
      now && modelRows(now),
      now && got.whole && readRows(now, got.whole),
    ].filter(Boolean)
  }
  const sayFollowed = ({ account, model, effort }) =>
    el(
      'span',
      { class: 'c-item-side', title: side.answerer.sayModel({ model, effort }) },
      [nameBy(account, model) || t.modelDefault, effort && shortEffort(effort)].filter(Boolean).join(' '),
    )
  function readRows(now, whole) {
    const can = whole.can && now.ref === whole.account && now.model === whole.model
    const pickRead = (read, label) =>
      el(
        'button',
        {
          class: `c-seg-btn${now.read === read ? ' on' : ''}`,
          key: read,
          type: 'button',
          role: 'radio',
          'aria-checked': String(now.read === read),
          disabled: read === 'whole' && !can,
          onclick: () => side.answerer.choose({ read }),
        },
        label,
      )
    const note = !whole.can
      ? t.noWhole[whole.why]
      : !can
        ? t.noWhole.other
        : now.read === 'whole'
          ? t.readWholeNote
          : t.readPartNote
    // WHY: the box has the room of the longest one that can stand here, so no control moves when the note changes.
    const notes = whole.can ? [t.readWholeNote, t.readPartNote, t.noWhole.other] : [note]
    return el(
      'div',
      { class: 'c-model c-read', key: 'read' },
      el(
        'div',
        { class: 'c-effort' },
        el('span', { class: 'c-field-name' }, t.read),
        el(
          'div',
          { class: 'c-seg', role: 'radiogroup', 'aria-label': t.read },
          pickRead('whole', t.readWhole),
          pickRead('part', t.readPart),
        ),
      ),
      el(
        'p',
        { class: 'c-note c-note-fit' },
        notes.map((x) => el('span', { 'aria-hidden': 'true', 'data-fit': x })),
        el('span', {}, note),
      ),
    )
  }
  let drag = null
  /**
   * WHY: as in Orca Chat the thumb follows the pointer. The levels are buttons, and only pressing one chooses: a press takes
   * the one under it or, beside them, the nearest; a drag presses the one it was let go at, above or below the line none.
   */
  /** WHY: a press that was dragged or cancelled; the release or the click that may still come of it chooses nothing. */
  const SPENT = { moved: true }
  const slides = {
    onpointerdown: (ev) => {
      drag = ev.button ? null : { id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: false }
    },
    onpointermove: (ev) => {
      if (drag?.id !== ev.pointerId || !ev.buttons) return
      const track = ev.currentTarget
      const along = Math.abs(ev.clientX - drag.x)
      // WHY: a finger that goes more up or down than along the line scrolls the list.
      if (!drag.moved && (along < 3 || along <= Math.abs(ev.clientY - drag.y))) return
      if (!drag.moved) track.setPointerCapture(ev.pointerId)
      drag.moved = true
      const { at, stop, off } = stopAt(ev)
      if (off) showLevel(track)
      else showLevel(track, at, stop.getAttribute('data-word'))
    },
    // WHY: a press that ends beside the line tells it nothing more, and must not be there for the next one to go on with.
    onpointerleave: () => {
      if (!drag?.moved) drag = null
    },
    onpointerup: (ev) => {
      const held = drag?.moved && drag.id === ev.pointerId
      if (held) drag = SPENT
      else if (!drag?.moved) drag = null
      if (!held || side.now.open?.kind !== 'who') return
      const { stop, off } = stopAt(ev)
      if (off) return showLevel(ev.currentTarget)
      // WHY: a model typed before is chosen when its field loses the focus, and the level is for that one.
      stop.focus({ preventScroll: true })
      ev.currentTarget.classList.remove('drags')
      if (stop.isConnected) stop.click()
    },
    // WHY: only the line goes back; a redraw would take a model name that is still being typed.
    onpointercancel: (ev) => {
      drag = SPENT
      showLevel(ev.currentTarget)
    },
    onfocusin: (ev) => !ev.currentTarget.classList.contains('drags') && showLevel(ev.currentTarget),
    onfocusout: (ev) => !ev.currentTarget.classList.contains('drags') && showLevel(ev.currentTarget),
    onclick: (ev) => {
      if (ev.detail && !drag?.moved && !ev.target.closest('.c-stop')) stopAt(ev).stop.click()
      if (ev.detail) drag = null
    },
  }
  /** WHY: 22 is the width of the thumb; the first and the last level lie under its middle at each end. */
  function stopAt({ currentTarget: track, clientX, clientY }) {
    const stops = [...track.querySelectorAll('.c-stop')]
    const box = track.getBoundingClientRect()
    const part = Math.max(0, Math.min(1, (clientX - box.left - 11) / (box.width - 22)))
    const at = part * (stops.length - 1)
    const row = track.parentNode.getBoundingClientRect()
    return { at, stop: stops[Math.round(at)], off: clientY < row.top || clientY > row.bottom }
  }
  const litStop = () => side.menus.pop.querySelector('.c-stop:focus-visible')?.getAttribute('data-word')
  /** WHY: without `at` the line says what is chosen, and its word the level the keyboard stands on. */
  function showLevel(track, at, word) {
    const stops = [...track.querySelectorAll('.c-stop')]
    const to = at ?? stops.findIndex((x) => x.getAttribute('aria-checked') === 'true')
    track.classList.toggle('none', to < 0)
    track.classList.toggle('drags', at !== undefined)
    track.style.setProperty('--c-at', String(Math.max(0, to)))
    for (const [i, x] of stops.entries()) x.classList.toggle('past', i <= to + 0.01)
    const now = track.parentNode.querySelector('.c-effort-now')
    now.textContent = word ?? litStop() ?? now.getAttribute('data-now')
  }
  const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max']
  /** ADR-0150: the efforts a model can be asked with: none where its name already says one. */
  const effortsOf = (got, model) =>
    got?.models?.find((m) => m.id === model)?.efforts ??
    (got?.effortInModel && model ? [] : (got?.efforts ?? []))
  function modelRows(now) {
    /** ADR-0161: a model or an effort is chosen together with the rest of what is on screen. */
    const pin = (more) => {
      const { model, effort } = { model: now.model, effort: now.effort, ...more }
      side.answerer.choose({ account: now.ref, ...(model ? { model } : {}), effort })
    }
    const got = models.get(modelsKey(now))
    const list = got?.models ?? []
    const efforts = effortsOf(got, now.model)
    const on = efforts.indexOf(now.effort)
    const word = got ? shortEffort(now.effort) : ''
    if (got?.ok && !got.efforts?.length && list.length < 2)
      return el('p', { class: 'c-none c-own', key: 'own' }, t.ownModel)
    const typed = !got?.ok || got.problem || !list.length
    return el(
      'div',
      { class: 'c-model', key: 'model' },
      el(
        'button',
        {
          class: 'c-field',
          type: 'button',
          title: now.model || null,
          'aria-expanded': String(side.now.listing),
          onclick: () => {
            side.now.listing = !side.now.listing
            drawWho()
            // WHY: in a low panel the models open below what the popover shows.
            if (side.now.listing)
              setTimeout(() => {
                const smooth = { block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }
                side.menus.pop.querySelector('.c-models')?.scrollIntoView(smooth)
              }, MOVE_MS + 60)
          },
        },
        el('span', { class: 'c-field-name c-unseen' }, t.model),
        el('span', { class: 'c-field-value' }, nameOf(now) || t.modelDefault),
        el('span', { class: 'c-chev', 'aria-hidden': 'true' }, icon('chevDown', 11)),
      ),
      el(
        'div',
        { class: side.now.listing ? 'k-fold open' : 'k-fold' },
        el(
          'div',
          { class: 'k-fold-in' },
          el(
            'div',
            { class: 'c-models' },
            list.map((m) =>
              el(
                'button',
                {
                  class: `c-item${m.id === now.model ? ' on' : ''}`,
                  key: m.id,
                  type: 'button',
                  title: m.id,
                  tabindex: side.now.listing ? null : '-1',
                  onclick: () => {
                    const fits = !m.efforts || m.efforts.includes(now.effort)
                    pin({ model: m.id, ...(fits ? {} : { effort: '' }) })
                  },
                },
                el('span', { class: 'c-item-title' }, nameOf(now, m.id)),
                el(
                  'span',
                  { class: 'c-tick', 'aria-hidden': 'true' },
                  m.id === now.model && icon('check', 14),
                ),
              ),
            ),
            typed &&
              el('input', {
                class: 'c-type',
                key: 'type',
                type: 'text',
                placeholder: t.modelType,
                'aria-label': t.modelType,
                spellcheck: 'false',
                value: now.pinned || now.fixed ? now.model : '',
                tabindex: side.now.listing ? null : '-1',
                onchange: (ev) => {
                  const model = ev.target.value.trim()
                  // WHY: what an unlisted model can be asked with is unknown, so an effort shown before it is not sent along.
                  if (model) pin({ model, ...(got?.ok && !got.effortInModel ? {} : { effort: '' }) })
                },
              }),
          ),
        ),
      ),
      (!got || efforts.length > 0) &&
        el(
          'div',
          { class: 'c-effort' },
          el('span', { class: 'c-field-name' }, t.effort),
          // WHY: as in Orca Chat the word has the room of the longest one, so the line under a held pointer never moves.
          el(
            'span',
            { class: 'c-effort-fit', 'aria-hidden': 'true' },
            [...new Set([...EFFORTS, ...efforts].map(shortEffort))].map((x) => el('span', { 'data-fit': x })),
            el('span', { class: 'c-effort-now', 'data-now': word }, litStop() ?? word),
          ),
          el(
            'div',
            {
              class: `c-slide${got ? '' : ' wait'}${on < 0 ? ' none' : ''}`,
              role: 'radiogroup',
              'aria-label': t.effort,
              style: `--c-at:${Math.max(0, on)};--c-last:${Math.max(1, efforts.length - 1)}`,
              ...(efforts.length ? slides : {}),
            },
            efforts.map((e, i) =>
              el(
                'button',
                {
                  class: `c-seg-btn c-stop${i <= on ? ' past' : ''}`,
                  key: e,
                  type: 'button',
                  role: 'radio',
                  title: sayEffort(e),
                  'data-word': shortEffort(e),
                  'aria-checked': String(e === now.effort),
                  style: `--c-stop:${i}`,
                  // WHY: the click of a pointer that was dragged; its level has been pressed already.
                  onclick: (ev) => !(ev.detail && drag?.moved) && pin({ effort: e }),
                },
                sayEffort(e),
              ),
            ),
          ),
        ),
    )
  }
  return { openWho, drawWho, nameOf, nameBy, sayEffort, shortEffort }
}
