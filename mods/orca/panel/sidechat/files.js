import { sideShrink, sideUpload } from '../shared.js'
import { filesBack, fill, isDraft, MAC, MOVE_MS, pastedFiles } from './rules.js'

/** WHY: the user selects the area in this time; sideby itself gives up after 120 s. */
const CAPTURE_MS = 130_000
const MAX_FILES = 4
const MAX_FILE_BYTES = 4 * 1024 * 1024
const MAX_PIECES = 80
const PIECES_MS = 10_500

export function createFiles(side) {
  const { el, text: t, morph } = side.host
  const { current, ask, thumbs, slots, calm } = side.state
  const { live, icon, grow } = side.kit
  const fileBox = el('div', { class: 'c-files' })
  const chooser = el('input', {
    type: 'file',
    multiple: true,
    hidden: true,
    tabindex: '-1',
    'aria-hidden': 'true',
    onchange: () => {
      const files = [...chooser.files]
      // WHY: the same file chosen again after it was removed must count as a change.
      chooser.value = ''
      const s = side.draft.homeOf(chooseFor)
      if (s) addFiles(s, files)
    },
  })
  const placesIn = (s) => MAX_FILES - s.files.length
  /** ADR-0161: the draft the open file dialog was asked for, whatever is in front when it closes. */
  let chooseFor = null
  const chooseFiles = () => {
    chooseFor = current()
    chooser.click()
  }

  function addFiles(s, list) {
    if (!list.length) return
    const places = Math.max(0, placesIn(s))
    s.fileError = list.length > places ? { code: 'too-many-files' } : null
    const added = list.slice(0, places).map((file) => ({
      key: `f${++side.now.seq}`,
      name: file.name || 'image.png',
      type: '',
      part: 0,
      busy: true,
    }))
    s.files = [...s.files, ...added]
    side.composer.drawComposer()
    if (current() === s) side.composer.takeFocus()
    for (const [i, x] of added.entries()) void readFile(x, list[i])
  }
  const pieces = []
  /** WHY: Orca refuses what a panel sends after 120 messages in 10 s (seen in 1.4.323), so a big file leaves room for the rest. */
  async function room() {
    for (;;) {
      const now = Date.now()
      while (pieces[0] <= now - PIECES_MS) pieces.shift()
      if (pieces.length < MAX_PIECES) return pieces.push(now)
      await new Promise((r) => setTimeout(r, pieces[0] + PIECES_MS - now))
    }
  }
  async function readFile(x, file) {
    const send = async (piece) => {
      await room()
      if (x.gone && !piece.drop) {
        if (piece.id) void ask('attach', { id: piece.id, drop: true })
        throw new Error('gone')
      }
      const got = await ask('attach', piece)
      // WHY: `sideUpload` goes on until something is thrown.
      if (!got.ok) throw Object.assign(new Error(got.code), { got })
      return got
    }
    try {
      const { blob, thumb } = await sideShrink(file).catch(() => ({ blob: file, thumb: '' }))
      if (x.gone) return
      x.thumb = thumb
      drawFiles()
      if (blob.size > MAX_FILE_BYTES)
        throw Object.assign(new Error('too big'), { got: { code: 'file-too-big' } })
      const got = await sideUpload(
        blob,
        x.name,
        send,
        (part) => {
          x.part = part
          drawPart(x)
        },
        () => Boolean(x.gone),
      )
      if (x.gone || !got) return
      arrived(x, got)
    } catch (err) {
      // WHY: a folder, or a file that went away, cannot be read at all; that has no code of sideby's.
      failed(x, err.got ?? { code: 'file-gone' })
    }
  }
  function arrived(x, got) {
    Object.assign(x, got, { busy: false })
    if (x.thumb) thumbs.set(x.id, x.thumb)
    else if (side.draft.isPicture(x)) loadThumb(x, '')
    live.textContent = fill(t.fileReady, { name: x.name })
    side.composer.drawComposer()
  }
  function failed(x, got) {
    const s = x.gone ? null : side.draft.holderOf(x)
    if (!s) return
    s.files = s.files.filter((y) => y !== x)
    s.fileError = { ...got, name: shortName(x) }
    side.composer.drawComposer()
  }
  /** ADR-0165: a file of the session's project by its path, as sideby lists it; false when it cannot be added. */
  async function addPath(s, path) {
    // WHY: only a path has a `/` in its name; one kept with a draft is known by that.
    if (s.files.some((x) => x.path === path || (path.includes('/') && x.name === path))) return true
    const about = side.places.aboutOf(s)
    if (!about) return false
    s.fileError = placesIn(s) < 1 ? { code: 'too-many-files' } : null
    if (s.fileError) {
      side.composer.drawComposer()
      return false
    }
    const x = { key: `f${++side.now.seq}`, name: path, path, type: '', part: 0, busy: true }
    s.files = [...s.files, x]
    side.composer.drawComposer()
    const got = await ask('attach', { path, ...about })
    if (got.ok && x.gone) void ask('attach', { id: got.id, drop: true })
    else if (got.ok) arrived(x, got.file)
    else failed(x, got.code === 'file-gone' ? { code: 'file-not-there' } : got)
    return Boolean(got.ok) && !x.gone
  }
  function dropFile(s, x) {
    x.gone = true
    s.files = s.files.filter((y) => y !== x)
    s.fileError = null
    if (!x.id || x.busy) return
    s.out = [...(s.out ?? []), x.id]
    // WHY: a question asked again in a new tab stands in both with the same files, and one kept above the box has its own.
    const used = [...slots.values()].some((o) => {
      const mine = [
        o.sending,
        ...(o === s ? [] : [{ files: o.files }, o.error && side.draft.stillIn(o, o.error)]),
        ...side.all('holder').flatMap((k) => k.asks(o)),
      ]
      return mine.some((y) => y?.files?.some((z) => z.id === x.id))
    })
    if (!used) void ask('attach', { id: x.id, drop: true })
  }
  async function shoot() {
    const s = current()
    side.menus.closePop()
    if (!s || s.shooting) return
    if (placesIn(s) < 1) {
      s.fileError = { code: 'too-many-files' }
      return side.composer.drawComposer()
    }
    s.fileError = null
    s.shooting = true
    live.textContent = t.shooting
    side.composer.drawComposer()
    const got = await ask('capture', {}, CAPTURE_MS)
    const to = side.draft.homeOf(s)
    for (const x of [s, to]) if (x) x.shooting = false
    const taken = got.file && to && placesIn(to) > 0
    if (got.file && !taken) void ask('attach', { id: got.file.id, drop: true })
    live.textContent = taken ? fill(t.fileReady, { name: got.file.name }) : ''
    if (!to) return
    if (!got.ok) to.fileError = got
    else if (taken) {
      to.files = [...to.files, { ...got.file, key: got.file.id }]
      loadThumb(got.file, '')
    } else if (got.file) to.fileError = { code: 'too-many-files' }
    side.composer.drawComposer()
    if (current() === to) side.composer.takeFocus()
  }

  /** ADR-0161: one picture at a time is read back from sideby, only once it is in sight; it shows by its name until then. */
  let thumbing = Promise.resolve()
  const asked = new Set()
  function loadThumb(x, chat) {
    if (thumbs.has(x.id) || asked.has(x.id)) return
    asked.add(x.id)
    thumbing = thumbing.then(async () => {
      const parts = []
      for (let at = 0, size = 1; at < size; ) {
        await room()
        const got = await ask('file', { id: x.id, at, ...(chat ? { chat } : {}) })
        if (!got.ok || !got.data) return void asked.delete(x.id)
        const bytes = Uint8Array.from(atob(got.data), (c) => c.charCodeAt(0))
        parts.push(bytes)
        at += bytes.length
        size = got.size
      }
      const { thumb } = await sideShrink(new Blob(parts, { type: x.type })).catch(() => ({ thumb: '' }))
      if (!thumb) return
      thumbs.set(x.id, thumb)
      for (const img of side.shell.node.querySelectorAll(`[data-file="${x.id}"]`))
        img.replaceChildren(face(x))
      drawFiles()
    })
  }
  /** WHY: a picture that comes back with a kept draft has no small one yet; nothing else asks for those of a box. */
  function loadThumbs(s) {
    for (const x of s.files) if (x.id && side.draft.isPicture(x) && !thumbOf(x)) loadThumb(x, '')
  }
  const inSight =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((all) => {
          for (const { isIntersecting, target } of all) {
            if (!isIntersecting) continue
            inSight.unobserve(target)
            target._load()
          }
        })
      : null
  /** ADR-0165: a file of the project is named by its path; there is room for its last part, and the tip says it whole. */
  const shortName = (x) => x.name.split('/').at(-1)
  const thumbOf = (x) => x.thumb || thumbs.get(x.id)
  function face(x) {
    const src = thumbOf(x)
    return src
      ? el('img', { class: 'c-file-img', key: 'img', src, alt: shortName(x), draggable: 'false' })
      : el(
          'span',
          { class: 'c-file-name', key: 'name' },
          icon(side.draft.isPicture(x) ? 'image' : 'file', 13),
          el('span', null, shortName(x)),
        )
  }
  /** ADR-0161: a file of a question that was sent. */
  function sentFile(x, s) {
    const box = el('span', { class: 'c-file', 'data-file': x.id, title: x.name }, face(x))
    if (side.draft.isPicture(x) && !thumbOf(x)) {
      box._load = () => loadThumb(x, isDraft(s.id) ? '' : s.id)
      if (inSight) inSight.observe(box)
      else box._load()
    }
    return box
  }
  const fileChip = (s, x, i) =>
    el(
      'div',
      { class: `c-file own${x.busy ? ' busy' : ''}`, key: x.key, role: 'listitem', title: x.name },
      face(x),
      x.busy &&
        el(
          'span',
          {
            class: 'c-file-part',
            key: 'part',
            'data-part': x.key,
            role: 'progressbar',
            'aria-label': fill(t.fileReading, { name: x.name }),
          },
          el('span', { style: `width:${Math.round(x.part * 100)}%` }),
        ),
      el(
        'button',
        {
          class: 'c-file-x',
          key: 'x',
          type: 'button',
          title: fill(t.fileDrop, { name: x.name }),
          'aria-label': fill(t.fileDrop, { name: x.name }),
          onclick: () => {
            dropFile(s, x)
            side.composer.drawComposer()
            ;(fileBox.querySelectorAll('.c-file-x')[i] ?? side.composer.input).focus({ preventScroll: true })
          },
        },
        icon('clear', 12),
      ),
    )
  /** WHY: 90 pieces of a big file change one bar, not the row. */
  function drawPart(x) {
    const bar = fileBox.querySelector(`[data-part="${x.key}"]`)
    if (!bar) return
    bar.setAttribute('aria-valuenow', String(Math.round(x.part * 100)))
    bar.firstChild.style.width = `${Math.round(x.part * 100)}%`
  }
  function sayBad(bad, s) {
    const why = `${bad.name ? `${bad.name}: ` : ''}${side.problems.sayWhy(bad)}`
    if (bad.code !== 'file-too-big') return why
    const who = side.answerer.answerer(s)
    // WHY: ADR-0163: with tools the answer can open a file of any size by itself.
    return `${why}${t.fullStop.slice(1)}${who?.tools ? t.tooBigAsk : who?.images === false ? t.tooBigCut : t.tooBigPart}`
  }
  /** WHY: it is about a file that was not added; once the user went on writing or elsewhere it is no news any more. */
  const forget = (s) => {
    if (!s?.fileError) return
    s.fileError = null
    drawFiles()
  }
  let front = null
  side.on('typed', forget)
  side.on('tab', (s) => {
    if (front !== s) forget(front)
    front = s
  })
  function drawFiles() {
    const s = current()
    if (!s) return
    const { fileError: bad } = s
    const said = bad && sayBad(bad, s)
    const key = JSON.stringify([
      s.uid,
      s.files.map((x) => [x.key, x.type, x.busy, Boolean(thumbOf(x))]),
      said,
    ])
    if (fileBox._key === key) return
    const moves = fileBox._of === s
    fileBox._key = key
    fileBox._of = s
    const next = el(
      'div',
      { class: 'c-files' },
      s.files.length > 0 &&
        el(
          'div',
          { class: 'c-file-row', key: 'row', role: 'list', 'aria-label': t.files },
          s.files.map((x, i) => fileChip(s, x, i)),
        ),
      said && el('p', { class: 'c-note warn', key: 'bad', role: 'alert' }, said),
    )
    const chips = () => [...fileBox.querySelectorAll('.c-file')]
    const placeOf = (x) => [x.offsetLeft, x.offsetTop]
    const was = new Map(moves && !calm() ? chips().map((x) => [x._key, placeOf(x)]) : [])
    grow(fileBox, moves, () => (moves ? morph(fileBox, next) : fileBox.replaceChildren(...next.childNodes)))
    for (const x of chips()) {
      const to = placeOf(x)
      const [left, top] = (was.get(x._key) ?? to).map((n, i) => n - to[i])
      if (left || top)
        x.animate([{ translate: `${left}px ${top}px` }, { translate: '0 0' }], {
          duration: MOVE_MS,
          easing: 'ease-out',
        })
    }
  }

  const canTake = (at) =>
    side.now.shown && Boolean(current()) && !side.now.trouble && !side.composer.otherField(at)
  const brings = (ev) => [...(ev.dataTransfer?.types ?? [])].includes('Files')
  const dropping = (on) => side.shell.node.classList.toggle('dropping', on)
  function openAdd() {
    const rows = side
      .all('attach')
      .map((x) =>
        el(
          'button',
          { class: 'c-item', type: 'button', disabled: Boolean(x.off?.(current())), onclick: () => x.run() },
          icon(x.icon, 14),
          el('span', { class: 'c-item-title' }, x.label),
        ),
      )
    side.menus.openPop('add', rows, t.add, true)
    side.composer.plus.setAttribute('aria-expanded', 'true')
    rows[0].focus({ preventScroll: true })
  }
  side.add('item', {
    id: 'files',
    order: 20,
    limit: MAX_FILES,
    over: { fileError: { code: 'too-many-files' } },
    placeholder: t.filePlaceholder,
    fresh: { fileError: null },
    fromAsk: (files) => files.map((x) => ({ ...x, key: x.key ?? x.id })),
    // WHY: a file on its way has no id of sideby's yet, and must not look like none.
    idsOf: (files) => files.map((x) => x.id ?? x.key),
    toWire: (files) => files.map(({ id, name }) => ({ id, name })),
    back: filesBack,
    waits: (s) => s.files.some((x) => x.busy) || Boolean(s.shooting),
    dropped: dropFile,
    still: (files, s) => files.filter((x) => !s.out?.includes(x.id)),
    sent: (files, s) =>
      el(
        'div',
        { class: 'c-sent' },
        files.map((x) => sentFile(x, s)),
      ),
  })
  side.add('tray', { id: 'files', order: 30, node: fileBox, draw: drawFiles })
  side.add('attach', {
    id: 'file',
    order: 10,
    icon: 'image',
    label: t.addFile,
    run() {
      side.menus.closePop()
      chooseFiles()
    },
  })
  if (MAC)
    side.add('attach', {
      id: 'shot',
      order: 20,
      icon: 'camera',
      label: t.addShot,
      off: (s) => s.shooting,
      run: () => void shoot(),
    })
  function wire() {
    // WHY: on the document: after a click beside the box nothing in this view has the focus, and the paste goes to the page.
    document.addEventListener('paste', (ev) => {
      if (!canTake(ev.target) || (ev.target !== document.body && !side.shell.node.contains(ev.target))) return
      const files = pastedFiles(ev.clipboardData)
      if (!files.length) return
      ev.preventDefault()
      addFiles(current(), files)
    })
    // WHY: a file dropped on a page that does not take it opens there in place of the panel.
    for (const type of ['dragenter', 'dragover'])
      side.shell.node.addEventListener(type, (ev) => {
        if (!brings(ev)) return
        ev.preventDefault()
        const takes = canTake(ev.target)
        ev.dataTransfer.dropEffect = takes ? 'copy' : 'none'
        dropping(takes)
      })
    side.shell.node.addEventListener('dragleave', (ev) => {
      if (!side.shell.node.contains(ev.relatedTarget)) dropping(false)
    })
    side.shell.node.addEventListener('drop', (ev) => {
      dropping(false)
      if (!brings(ev)) return
      ev.preventDefault()
      if (canTake(ev.target)) addFiles(current(), [...ev.dataTransfer.files])
    })
  }
  return { openAdd, chooseFiles, chooser, addPath, loadThumbs, wire }
}
