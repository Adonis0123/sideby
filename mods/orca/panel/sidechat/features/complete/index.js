import { FIX, fill } from '../../rules.js'
import { skillItem } from './item.js'
import { fileWord, matchPaths, matchSkills, rankName, tokenAt, tokenEnd } from './match.js'

const SKILLS_MS = 60_000
/** WHY: a request per letter is more than anyone reads; the first one, for the bare `@`, goes at once. */
const TYPING_MS = 120
const FINAL = ['old', 'no-folder']
/** ADR-0165: sideby takes no longer one. */
const MAX_QUERY = 200
const AGAIN_MS = 150

export default function complete(side) {
  const { el, text: t, familyName, copyText } = side.host
  const { current, subject, ask, whosKey } = side.state
  const { icon, live } = side.kit
  const { input, box } = side.composer
  skillItem(side, (name) => skillsOf.get(hereKey())?.got?.skills?.find((x) => x.name === name))

  const listId = `f-complete-${Math.random().toString(36).slice(2, 9)}`
  const list = el('div', { class: 'f-complete-list', id: listId, role: 'listbox' })
  let now = null
  /** WHY: §3.64: Escape is for one word, by side chat: closed while that word stands, wherever the caret goes meanwhile. */
  const closedFor = new WeakMap()
  let looked = ''
  let composing = false
  const isOpen = () => Boolean(now) && side.now.open?.kind === 'complete'
  const hereKey = () => (subject() ? whosKey(subject().session) : '')

  const skillsOf = new Map()
  function readSkills(always, stale = false) {
    const { session } = subject()
    const key = whosKey(session)
    const held = skillsOf.get(key) ?? { at: 0, got: null, going: false }
    skillsOf.set(key, held)
    const known = Date.now() - held.at < SKILLS_MS && (held.got?.ok || !always)
    if (held.going || (known && !stale)) return held
    held.going = true
    if (!held.got?.ok) held.got = null
    const about = { session: session.sessionId, sessionAccount: session.account }
    void ask('skills', about).then((got) => {
      Object.assign(held, { going: false, at: Date.now() })
      // WHY: a list that is there is worth more than the news that it could not be read again.
      if (got.ok || !held.got?.ok) held.got = got
      if (got.ok) held.rows = got.skills.map(skillRow)
      if (isOpen() && now.sign !== '@' && hereKey() === key) draw()
    })
    return held
  }

  const row = (id, run, ...kids) => ({
    id,
    run,
    node: el(
      'div',
      {
        class: 'f-complete-row',
        role: 'option',
        // WHY: the question field keeps the focus, or the word being completed would be left.
        onpointerdown: (ev) => ev.pointerType !== 'touch' && ev.preventDefault(),
        onmousedown: (ev) => ev.preventDefault(),
        onclick: () => take(now?.rows.find((x) => x.id === id)),
      },
      kids,
    ),
  })
  const words = (name, about) =>
    el(
      'span',
      { class: 'f-complete-words' },
      el('span', { class: 'f-complete-name' }, name),
      about && el('span', { class: 'f-complete-about' }, about),
    )
  const todo = (label) => el('span', { class: 'f-complete-do' }, label)
  const skillRow = (x) => {
    const mark = x.project && el('span', { class: 'f-complete-mark' }, t.completeProject)
    const made = row(
      `skill ${x.name}`,
      () => takeSkill(x.name),
      icon('skill', 14),
      words(x.call, x.hint),
      mark,
    )
    made.node.title = [x.call, x.hint].filter(Boolean).join('\n')
    return { ...x, about: x.hint, ...made }
  }
  const fileRow = (x) => {
    const cut = x.path.lastIndexOf('/') + 1
    const made = row(
      `file ${x.path}`,
      () => takeFile(x.path),
      icon('file', 14),
      el(
        'span',
        { class: 'f-complete-path' },
        el('span', { class: 'f-complete-file' }, x.path.slice(cut)),
        cut > 0 && el('span', { class: 'f-complete-dir' }, el('bdi', null, x.path.slice(0, cut))),
      ),
    )
    made.node.title = x.path
    return made
  }
  /** WHY: a list opened with the keyboard has the keys until it closes; in the question field Enter would ask. */
  let listed = null
  let opening = null
  /** WHY: a list still on its way must not come up, and take the focus, after the user went on to something else. */
  const leave = () => (opening = null)
  const hasKeys = () => opening || Boolean(listed && side.now.open === listed)
  function toList() {
    const { pop } = side.menus
    const row = pop.querySelector('.c-item[aria-current="true"]') ?? pop.querySelector('button')
    ;(row ?? side.tabs.strip.querySelector('[data-all]'))?.focus({ preventScroll: true })
  }
  async function openList(run) {
    const mine = {}
    opening = mine
    // WHY: New can stay in the same empty chat, and it is still somewhere the user went on to.
    const { goes } = side.now
    const still = () => opening === mine && side.now.goes === goes
    let wanted = false
    try {
      await run(still)
    } finally {
      wanted = still()
      if (opening === mine) opening = null
    }
    if (!wanted) return
    listed = side.now.open
    if (listed && document.activeElement === input) toList()
  }
  const act = (name, about, run) =>
    Object.assign(
      row(
        `act ${name}`,
        () => {
          takeOut(name)
          run()
        },
        words(`/${name}`, about),
      ),
      { name, about },
    )
  const acts = [
    act('new', t.completeNew, () => side.places.fresh()),
    act('chats', t.completeChats, () => void openList(side.history.openChats)),
    act('model', t.completeModel, () => {
      // WHY: the list can be there at once, and the second Enter of two quick ones would choose what stands first in it.
      const later = new Promise((r) => setTimeout(r, AGAIN_MS))
      void openList((still) => later.then(() => still() && side.who.openWho(still)))
    }),
  ]
  const again = () => {
    if (now.sign === '@') askFiles()
    else readSkills(true)
    now.again = true
    draw()
  }
  const retry = row('retry', again, todo(t.retry))
  /** WHY: only a terminal updates sideby, so the way out is its command, on the clipboard with one key. */
  const update = row('update', async () => {
    const done = await copyText(FIX.old)
    live.textContent = done ? t.copied : t.copyFailed
    update.node.replaceChildren(todo(done ? t.completeCopied : t.copyFailed))
  })

  function takeOut(name) {
    const { s, from, query } = now
    const to = tokenEnd(s.draft, box.caret().to, query, name)
    shut()
    box.replace(from, to, '')
  }
  function takeSkill(name) {
    // WHY: ADR-0165: Undo is for the words alone; a skill is in sight and has a button that takes it out.
    now.s.skills = [{ name }]
    takeOut(name)
    live.textContent = fill(t.completeOn, { name })
  }
  /** WHY: only a path has a `/` in its name; an added `README.md` may be another file than the one of the project. */
  const isThere = (s, path) => s.files.some((x) => x.path === path || (path.includes('/') && x.name === path))
  function takeFile(path) {
    const { s } = now
    const word = fileWord(s.draft, now, box.caret().to, path)
    const there = isThere(s, path)
    // WHY: with no place left the file is not added, so the question must not name it either.
    const fits = there || s.files.length < side.get('item', 'files').limit
    if (!fits) dismiss()
    shut()
    if (fits) box.replace(word.from, word.to, word.text)
    void side.files.addPath(s, path)
  }
  function take(x) {
    if (x && isOpen() && !composing) x.run()
  }

  // ADR-0165: sideby walks the project once and keeps that for a while; what is asked here is only which files fit.
  function askFiles() {
    const mine = now
    const { query } = mine
    clearTimeout(mine.later)
    // WHY: other letters change nothing about a folder that cannot be listed.
    if (FINAL.includes(mine.got?.code)) return
    const known = mine.known.get(query)
    if (known) {
      mine.got = known
      return
    }
    const send = async () => {
      const got = await ask('files', {
        ...side.places.aboutOf(mine.s),
        ...(query ? { q: query.slice(0, MAX_QUERY) } : {}),
      })
      const said = { query, ...got, rows: got.files?.map(fileRow) }
      if (got.ok) mine.known.set(query, said)
      if (mine !== now || !isOpen()) return
      // WHY: an answer for the letters before is a start while there is none yet.
      if (mine.query !== query && (mine.got?.ok || !got.ok)) return
      mine.got = said
      draw()
    }
    if (!mine.asked) void send()
    else mine.later = setTimeout(() => void send(), TYPING_MS)
    mine.asked = true
    if (mine.got && !mine.got.ok) mine.got = null
  }

  function said() {
    const lost = (got, words) =>
      got.code === 'old'
        ? { say: words.old, fix: update }
        : got.code === 'no-folder'
          ? { say: side.problems.sayWhy(got) }
          : { say: words.lost, fix: retry }
    if (now.sign === '@') {
      const { got, query } = now
      if (!got) return { groups: [], wait: t.completeLookingFiles }
      if (!got.ok) return { groups: [], ...lost(got, { old: t.completeOldFiles, lost: t.completeFilesLost }) }
      const late = got.query !== query
      const fit = late ? new Set(matchPaths(got.files, query)) : null
      const rows = got.rows.filter((_, i) => !fit || fit.has(got.files[i]))
      if (!rows.length && late) return { groups: [], wait: t.completeLookingFiles }
      const none = query ? t.completeNoFile : t.completeNoFiles
      return { groups: [['', rows]], say: got.more ? t.completeMore : rows.length ? '' : none }
    }
    const { query, sign } = now
    const { got, rows = [] } = skillsOf.get(hereKey()) ?? {}
    const mine = sign === '/' ? acts.filter((x) => rankName(x.name, x.about, query) >= 0) : []
    const groups = [[t.completeHere, mine]]
    if (!got) return { groups, title: t.completeSkills, wait: t.completeLooking }
    const more = { groups, title: t.completeSkills }
    if (!got.ok) return { ...more, ...lost(got, { old: t.completeOldSkills, lost: t.completeSkillsLost }) }
    if (!got.known)
      return { ...more, say: fill(t.completeUnknown, { tool: familyName(subject().session.family) }) }
    if (!rows.length) return { ...more, say: t.completeNone }
    const fits = matchSkills(rows, sign, query)
    if (fits.length) groups.push([t.completeSkills, fits])
    return {
      groups,
      say: fits.length || mine.length ? '' : sign === '$' ? t.completeNoSkill : t.completeNoName,
    }
  }
  function draw() {
    const was = now.rows?.[now.at]
    const { groups, title, wait, say, fix } = said()
    const kids = []
    const rows = []
    const heading = (word) => el('div', { class: 'f-complete-h', role: 'presentation' }, word)
    for (const [word, part] of groups) {
      if (!part.length) continue
      if (word && now.sign !== '$') kids.push(heading(word))
      for (const x of part) kids.push(x.node)
      rows.push(...part)
    }
    if ((wait || say) && title && now.sign !== '$') kids.push(heading(title))
    if (wait || say)
      kids.push(
        el(
          'div',
          { class: 'f-complete-say', role: 'presentation' },
          wait && el('span', { class: 'c-spin', 'aria-hidden': 'true' }),
          el('span', null, wait || say),
        ),
      )
    if (fix) {
      kids.push(fix.node)
      rows.push(fix)
    }
    list.replaceChildren(...kids)
    for (const [i, x] of rows.entries()) x.node.id = `${listId}-${i}`
    Object.assign(now, { rows, waits: Boolean(wait) })
    const word = wait || say || ''
    if (now.word !== word) live.textContent = word
    now.word = word
    // WHY: a row the user went to stays the active one when the list is read again; else it is the best one.
    const kept = now.moved ? rows.findIndex((x) => x.id === was?.id) : -1
    // WHY: Enter pressed twice on "Try again" must not start what stands first while that is under way.
    now.again &&= Boolean(wait)
    mark(kept >= 0 ? kept : now.again ? -1 : best(rows, wait))
  }
  function best(rows, wait) {
    if (now.sign === '@' || !now.query) return 0
    const fits = rows.map((x) => (x.name ? rankName(x.name, x.about ?? '', now.query) : -1))
    const top = Math.min(...fits.filter((n) => n >= 0))
    // WHY: the skill meant may still be on its way, so an early Enter takes an action only when its name begins so.
    return wait && !(top <= 1) ? -1 : Math.max(0, fits.indexOf(top))
  }
  function mark(i) {
    now.at = i
    for (const [n, x] of now.rows.entries()) {
      x.node.classList.toggle('on', n === i)
      x.node.setAttribute('aria-selected', String(n === i))
    }
    const node = now.rows[i]?.node
    if (node) input.setAttribute('aria-activedescendant', node.id)
    else input.removeAttribute('aria-activedescendant')
    if (i <= 0 || !node) list.scrollTop = 0
    else {
      const { offsetTop: top, offsetHeight: height } = node
      list.scrollTop = Math.max(top + height + 4 - list.clientHeight, Math.min(top - 4, list.scrollTop))
    }
  }

  function open() {
    const label = now.sign === '@' ? t.completeFiles : t.completeSkills
    list.setAttribute('aria-label', label)
    list.style.height = ''
    const { query } = now
    const known = now.sign !== '@' && skillsOf.get(hereKey())?.got?.ok
    // WHY: the menu keeps the size of the whole list, so it neither grows when answers come nor jumps with each letter.
    if (known) now.query = ''
    draw()
    side.menus.openPop('complete', [list], label, true)
    list.style.height = known ? `${list.offsetHeight}px` : ''
    list.classList.toggle('whole', !known)
    if (known && query) {
      now.query = query
      draw()
    } else mark(now.at)
    for (const [name, value] of Object.entries({
      role: 'combobox',
      'aria-autocomplete': 'list',
      'aria-haspopup': 'listbox',
      'aria-expanded': 'true',
      'aria-controls': listId,
    }))
      input.setAttribute(name, value)
  }
  const shut = () => isOpen() && side.menus.closePop()
  function closed() {
    if (!now) return
    clearTimeout(now.later)
    if (live.textContent === now.word) live.textContent = ''
    now = null
    looked = ''
    for (const name of [
      'role',
      'aria-autocomplete',
      'aria-haspopup',
      'aria-expanded',
      'aria-controls',
      'aria-activedescendant',
    ])
      input.removeAttribute(name)
  }

  const wordAt = (s, from) => /^\S*/.exec(s.draft.slice(from))[0]
  function dismiss() {
    closedFor.set(now.s, { key: now.key, word: wordAt(now.s, now.from) })
  }
  /** WHY: `typed`: only a change of the words makes one that was closed another one or gone, never a move of the caret. */
  function isClosed(s, key, from, typed) {
    const was = closedFor.get(s)
    if (!was) return false
    const word = key && wordAt(s, from)
    if (key && (was.word === word || (typed && was.key === key))) {
      closedFor.set(s, { key, word })
      return true
    }
    if (typed && !s.draft.includes(was.word)) closedFor.delete(s)
    return false
  }
  function look(typed = false) {
    const s = current()
    const { from, to } = box.caret()
    // WHY: letters an input method has not given yet are no name; the end of them looks again.
    if (composing || !s || !Number.isInteger(to)) return
    looked = `${s.uid} ${from} ${to} ${s.draft}`
    const token = from === to ? tokenAt(s.draft, to, side.state.subject().session.family === 'codex') : null
    const key = token && `${token.sign}${token.from}`
    const going = isOpen() && now.s === s && now.key === key
    const closed = !going && isClosed(s, key, token?.from, typed)
    // WHY: a whole path that is there as a file is done; a caret that comes by asks for nothing.
    const done = token?.sign === '@' && isThere(s, token.query)
    if (!token || closed || done || isShellWord(token)) return void shut()
    if (going) {
      if (now.query === token.query) return
      Object.assign(now, token, { moved: false })
      if (token.sign === '@') askFiles()
      return draw()
    }
    if (isOpen()) side.menus.closePop()
    now = { ...token, key, s, rows: [], at: 0, moved: false, known: new Map() }
    if (token.sign === '@') askFiles()
    // WHY: sideby just said that a skill of this list is not there any more.
    else readSkills(true, /^skill-/.test(s.error?.code ?? ''))
    update.node.replaceChildren(todo(fill(t.completeCopy, { command: FIX.old })))
    open()
  }
  /** WHY: `$JAVA_HOME` and the like are words for a shell; a name that no skill has opens nothing. */
  const isShellWord = ({ sign, query }) => {
    const { got, rows } = skillsOf.get(hereKey()) ?? {}
    return sign === '$' && Boolean(query && got?.ok && got.known) && !matchSkills(rows, sign, query).length
  }
  const caretMoved = () => {
    const s = current()
    const { from, to } = box.caret()
    if (s && looked !== `${s.uid} ${from} ${to} ${s.draft}`) look()
  }

  side.add('icon', {
    id: 'skill',
    path: 'M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73zM12 22V12M3.29 7 12 12l8.71-5M7.5 4.27l9 5.15',
  })
  side.add('menu', { id: 'complete', over: () => input.closest('.c-box'), closed })
  side.add('key', {
    id: 'complete',
    order: 10,
    take(ev) {
      if (opening && ev.key === 'Escape') {
        leave()
        ev.preventDefault()
        ev.stopPropagation()
        return true
      }
      if (hasKeys() && (ev.key === 'Enter' || ev.key === 'Tab')) {
        ev.preventDefault()
        if (!opening) toList()
        return true
      }
      if (!isOpen()) return false
      const { rows, at, waits } = now
      const by = { ArrowDown: 1, ArrowUp: -1 }[ev.key]
      const picks = (ev.key === 'Enter' || ev.key === 'Tab') && !ev.shiftKey
      if (ev.key === 'Escape') {
        dismiss()
        shut()
      } else if (by && rows.length) {
        now.moved = true
        mark((Math.max(at, by < 0 ? 0 : -1) + by + rows.length) % rows.length)
      } else if (picks && rows.length) take(rows[at])
      // WHY: as in Orca Chat an Enter before the list is there is a pick that came early, never a send.
      else if (!picks || !waits) return false
      ev.preventDefault()
      ev.stopPropagation()
      return true
    },
  })
  side.on('typed', () => {
    if (opening) leave()
    else if (hasKeys()) side.menus.closePop()
    look(true)
  })
  side.on('tab', () => {
    leave()
    shut()
  })
  side.on('boxed', (s) => !s.draft && closedFor.delete(s))
  input.addEventListener('compositionstart', () => (composing = true))
  input.addEventListener('compositionend', () => {
    composing = false
    look(true)
  })
  // WHY: §3.64: read before anyone types a `/`, so the menu opens whole.
  input.addEventListener('focus', () => subject() && readSkills(false))
  input.addEventListener('blur', () => {
    composing = false
    // WHY: another window in front takes the focus of this one along, but not from the field.
    if (document.activeElement !== input) shut()
  })
  input.addEventListener('keyup', caretMoved)
  input.addEventListener('click', caretMoved)
  // WHY: a press outside closes a menu, but one in the field only moves the caret, and that alone says what stays open.
  input.addEventListener('pointerdown', (ev) => isOpen() && ev.stopPropagation())
}
