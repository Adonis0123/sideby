const BOOT = JSON.parse(document.getElementById('sideby-boot').textContent)
const MESSAGES = JSON.parse(document.getElementById('sideby-i18n').textContent)
const WARN = BOOT.warn
const FAIL = BOOT.fail
// A Long Window's levels (weekly, a billing period): it warns later than a 5-hour one (spec §3.26).
const LONG = { warn: BOOT.longWarn, fail: BOOT.longFail }
// Findings listed before the rest fold behind a button.
const FINDINGS_SHOWN = 5
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,31}$/
const SVG_NS = 'http://www.w3.org/2000/svg'
// Follows the system setting live, so turning on "Reduce motion" with the page open stops the scripted motion too.
const REDUCED_MQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
let REDUCED = Boolean(REDUCED_MQ?.matches)
if (REDUCED_MQ?.addEventListener)
  REDUCED_MQ.addEventListener('change', (e) => {
    REDUCED = e.matches
  })
// Auto refresh: the state reloads every AUTO_MS while the page is visible, and every FAST_MS for FAST_FOR_MS after
// quota is turned on, so the first numbers show up soon after a status line reports them.
const AUTO_MS = 20000
const FAST_MS = 5000
const PENDING_MS = 1500
const ASKING_MS = 2000
const FAST_FOR_MS = 3 * 60000
// After the layout follows a width into another band, how long the width must hold still before a later crossing
// in the same gesture is applied (page-logic.ts, widthFollower).
const WIDTH_SETTLE_MS = 90
const S = {
  state: null,
  loadError: null,
  loading: false,
  loadedAt: 0,
  history: null,
  report: null,
  checking: false,
  fixing: false,
  checkError: null,
  checkRetry: null,
  fixes: null,
  // silent: the running load is a background one (no spinner); lastTry: when the last load started;
  // pending: a background load finished while the viewer was busy, so its render waits; fastUntil/fastFamily:
  // the quick polling after quota was turned on.
  silent: false,
  lastTry: 0,
  pending: false,
  fastUntil: 0,
  fastFamily: null,
  firstAt: 0,
  newBuild: false,
  pendingSince: 0,
  askingSince: 0,
}
// View state that is not saved: the search text, the attention filter, the Health check filter.
const ui = {
  query: '',
  attention: false,
  allFindings: false,
  showHidden: false,
  healthRef: null,
  checkingRef: null,
  desktopRef: null,
  browserRef: null,
  appBusy: null,
  appRemove: null,
  copied: null,
  copiedTimer: null,
  resetRef: null,
  refreshRef: null,
  appNew: null,
  highlight: null,
  fade: true,
  loginRefs: new Map(),
  order: { families: [], units: {} },
  drag: null,
  arrange: null,
}
const $ = (id) => document.getElementById(id)
// The change feed (spec §3.45, ADR-0084): seq, the server's count of Quota file changes this page has seen; ctl, the
// held request; watching, whether the server watches any file; retryAt, when to ask again after a failure or while
// nothing is watched; off, an older server without the feed.
const chg = { seq: null, ctl: null, watching: false, retryAt: 0, off: false }

// Kept in localStorage, which can be missing or throw (private windows, blocked storage): every access is guarded
// and the defaults apply.
const PREFS_KEY = 'sideby.panel.v2'
const HIST_GROUPS = ['project', 'category', 'day', 'account', 'family', 'none']
const HIST_FOLD_MAX = 200
const CHOICES = {
  view: ['list', 'cards'],
  sort: ['pressure', 'name', 'recent', 'manual'],
  quota: ['used', 'left'],
  theme: ['system', 'light', 'dark'],
  lang: ['en', 'zh'],
}
const prefs = loadPrefs()
function loadPrefs() {
  let raw = JSON.parse('{}')
  try {
    raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}
  } catch {}
  const p = {
    view: 'list',
    sort: 'pressure',
    quota: 'used',
    theme: 'system',
    lang: '',
    family: '',
    collapsed: {},
    open: {},
    hideEmail: false,
    ahHintAt: undefined,
    rcHide: undefined,
    inbHide: undefined,
    mbHintDone: undefined,
    orcaPluginHintDone: undefined,
    cfgDone: undefined,
    setSec: undefined,
    histGroup: undefined,
    histFold: {},
    histCatOrder: [],
    histCatFold: {},
  }
  for (const k of Object.keys(CHOICES)) if (CHOICES[k].includes(raw[k])) p[k] = raw[k]
  if (raw.hideEmail === true) p.hideEmail = true
  if (typeof raw.ahHintAt === 'number') p.ahHintAt = raw.ahHintAt
  if (raw.rcHide === true) p.rcHide = true
  if (raw.inbHide === true) p.inbHide = true
  if (raw.mbHintDone === true) p.mbHintDone = true
  if (raw.orcaPluginHintDone === true) p.orcaPluginHintDone = true
  if (raw.cfgDone === true) p.cfgDone = true
  if (typeof raw.setSec === 'string') p.setSec = raw.setSec
  if (typeof raw.family === 'string') p.family = raw.family
  if (raw.collapsed && typeof raw.collapsed === 'object')
    for (const k of Object.keys(raw.collapsed)) if (raw.collapsed[k] === true) p.collapsed[k] = true
  if (raw.open && typeof raw.open === 'object')
    for (const k of Object.keys(raw.open)) if (raw.open[k] === true) p.open[k] = true
  // History: how the list is grouped, and per grouping the groups the user folded.
  if (HIST_GROUPS.includes(raw.histGroup)) p.histGroup = raw.histGroup
  p.histFold = {}
  if (raw.histFold && typeof raw.histFold === 'object')
    for (const g of HIST_GROUPS) {
      const keys =
        raw.histFold[g] && typeof raw.histFold[g] === 'object'
          ? Object.keys(raw.histFold[g])
              .filter((k) => raw.histFold[g][k] === true)
              .slice(0, HIST_FOLD_MAX)
          : []
      if (keys.length) {
        p.histFold[g] = {}
        for (const k of keys) p.histFold[g][k] = true
      }
    }
  // The categories of the side list, in the order the user dragged them to.
  p.histCatOrder = Array.isArray(raw.histCatOrder)
    ? raw.histCatOrder.filter((c) => typeof c === 'string' && c).slice(0, HIST_FOLD_MAX)
    : []
  p.histCatFold = {}
  if (raw.histCatFold && typeof raw.histCatFold === 'object')
    for (const k of Object.keys(raw.histCatFold)
      .filter((k) => raw.histCatFold[k] === true)
      .slice(0, HIST_FOLD_MAX))
      p.histCatFold[k] = true
  return p
}
function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {}
}
// A host lang other than auto wins over the saved choice (which stays saved) and hides the switch.
const LANG_FIXED = BOOT.lang === 'en' || BOOT.lang === 'zh'
// Theme and language live in config panel.* (spec §3.29), so the CLI and an AI assistant can change them too. A
// choice this browser saved before is written there once (cfgDone), then config is the only source. A read-only
// Panel cannot write config and keeps the browser's choice.
const CFG = !BOOT.readOnly
let cfgPanel = Object.assign({}, BOOT.panel || {})
let cfgSaving = 0
const cfgMigrate =
  CFG && !prefs.cfgDone ? panelMigration(cfgPanel, { theme: prefs.theme, lang: prefs.lang }) : null
if (cfgMigrate) Object.assign(cfgPanel, cfgMigrate)
function viewPrefs() {
  return panelPrefs(cfgPanel, { theme: prefs.theme, lang: prefs.lang }, CFG)
}
let lang = panelLang(BOOT.lang, viewPrefs().language, navigator.language)

function t(key, vars = undefined) {
  const table = MESSAGES[lang] || {}
  let s = Object.hasOwn(table, key) ? table[key] : Object.hasOwn(MESSAGES.en, key) ? MESSAGES.en[key] : key
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m))
  return s
}
function colon() {
  return t('punct.colon')
}
function tn(key, n, vars = undefined) {
  return t(key + (n === 1 ? '.one' : '.other'), Object.assign({ n }, vars))
}
// A message whose placeholders are nodes, such as a code span inside a sentence.
function tx(key, vars) {
  const s = t(key)
  const out = []
  let last = 0
  s.replace(/\{(\w+)\}/g, (m, k, i) => {
    out.push(s.slice(last, i), vars && Object.hasOwn(vars, k) ? vars[k] : m)
    last = i + m.length
    return m
  })
  out.push(s.slice(last))
  return out.filter((x) => x !== '')
}
const locale = () => (lang === 'zh' ? 'zh-CN' : 'en-US')
// A date in the page's language, as toLocaleDateString(locale(), options) would write it (page-logic.ts, dateFormatter),
// which also says "Invalid Date" where a formatter would throw.
const formatDate = dateFormatter()
function dateIn(d, options) {
  return Number.isFinite(d.getTime()) ? formatDate(d, locale(), options) : 'Invalid Date'
}

function h(tag, props = undefined, ...kids) {
  const el = document.createElement(tag)
  if (props)
    for (const k of Object.keys(props)) {
      const v = props[k]
      if (v === null || v === undefined || v === false) continue
      if (k === 'class') el.className = v
      else if (k === 'css') for (const p of Object.keys(v)) el.style.setProperty(p, v[p])
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v)
      else el.setAttribute(k, v === true ? '' : String(v))
    }
  add(el, kids)
  // Every button gets an explicit accessible name; one without aria-label is named by its visible text.
  if (tag === 'button' && !el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby'))
    labelFromText(el)
  return el
}
function visibleText(node) {
  const parts = []
  for (const k of node.childNodes) {
    if (k.nodeType === 3) parts.push(k.data)
    else if (k.nodeType === 1 && k.getAttribute('aria-hidden') !== 'true') parts.push(visibleText(k))
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}
function labelFromText(el) {
  const text = visibleText(el)
  if (text) el.setAttribute('aria-label', text)
  else el.removeAttribute('aria-label')
}
// replaceChildren() would render null as the text "null"; route children through add(), which skips it.
// The toast stack (raiseToasts) may live in the open dialog; redrawing the dialog leaves it where it is.
const keepsToasts = (n) => n.nodeType === 1 && n.id === 'toasts'
function setKids(el, kids) {
  for (const n of [...el.childNodes]) if (!keepsToasts(n)) el.removeChild(n)
  const stack = el.lastChild
  if (!stack) return add(el, kids)
  // New content goes before the stack, so a later patch finds it in place and moves nothing (moving loses focus).
  const box = document.createDocumentFragment()
  add(box, kids)
  el.insertBefore(box, stack)
}
// Re-renders el without the jolt of a rebuild: the focused control keeps focus (matched by data-key), and an element
// marked data-enter that was not there before grows in, so a row that appears does not snap the layout open.
// A first render (el empty) animates nothing; the container itself has its own entrance.
function swapKids(el, kids) {
  const before = new Set([...el.querySelectorAll('[data-enter]')].map((x) => x.getAttribute('data-enter')))
  const shown = Array.from(el.childNodes).some((n) => !keepsToasts(n))
  const active = document.activeElement
  const focusKey = active && el.contains(active) ? active.getAttribute('data-key') : null
  setKids(el, kids)
  if (shown && !REDUCED)
    for (const x of el.querySelectorAll('[data-enter]'))
      if (!before.has(x.getAttribute('data-enter'))) x.classList.add('enter')
  if (focusKey) {
    const again = el.querySelector('[data-key="' + CSS.escape(focusKey) + '"]')
    if (again) again.focus()
  }
}
// swapKids for a view that refreshes while open: unchanged elements stay (see patch), so a refresh that brings the
// same answer redraws nothing; new data-enter elements still grow in.
function patchEnter(el, kids) {
  const before = new Set([...el.querySelectorAll('[data-enter]')].map((x) => x.getAttribute('data-enter')))
  const shown = Array.from(el.childNodes).some((n) => !keepsToasts(n))
  patch(el, kids)
  if (shown && !REDUCED)
    for (const x of el.querySelectorAll('[data-enter]'))
      if (!before.has(x.getAttribute('data-enter'))) {
        x.classList.add('enter')
        // Gone once it has grown in, so the next refresh sees the same markup and keeps the element.
        x.addEventListener('animationend', () => x.classList.remove('enter'), { once: true })
      }
}
function add(el, kid) {
  if (kid === null || kid === undefined || kid === false) return
  if (Array.isArray(kid)) {
    for (const k of kid) add(el, k)
    return
  }
  el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)))
}
// A picker in place of a native select: a field-like button that opens the component library's single-choice menu
// (menuItem; menuScript moves focus with Up, Down, Home and End, and puts the checked item in view; Enter picks, Esc
// closes). It keeps the select interface the page uses: h('option') children (also through replaceChildren), .value,
// a 'change' event (or an onchange prop), hidden, disabled and focus(). id, data-key and aria-label go on the button,
// so a <label for> still names and opens it. Beyond a select: an h('optgroup', { label }) puts a heading over its
// options, an h('hr') a line between items, data-meta grey words at an option's end and data-button shorter or longer
// words on the button than in the menu. An option with data-action (and data-icon) is an action, not a choice: it
// never holds the check or changes .value, and fires an 'action' event (or the onaction prop) with its value. An
// option with data-placeholder ("Add account…") is not a choice either: its words show, greyed, on the button while
// nothing is picked (.value ''), and it is not in the menu, so nothing there is checked.
let selectSeq = 0
function selectMenu(props, ...kids) {
  const p = Object.assign({}, props)
  const id = 'select-menu-' + ++selectSeq
  const onchange = p.onchange
  const onaction = p.onaction
  delete p.onchange
  delete p.onaction
  const text = h('span', { class: 'select-text' })
  const btn = h(
    'button',
    Object.assign(p, {
      type: 'button',
      class: 'select-btn' + (p.class ? ' ' + p.class : ''),
      popovertarget: id,
      'aria-haspopup': 'menu',
    }),
    text,
  )
  const list = h('div', {
    popover: 'auto',
    id,
    role: 'menu',
    class: 'ui-menu',
    'aria-label': p['aria-label'] || null,
  })
  const wrap = h('span', { class: 'select-wrap' }, btn, list)
  let opts = []
  let cur = ''
  let drawn = ''
  let placeholder = ''
  // Only the choices carry aria-checked: a heading, a line or an action never shows the check.
  const mark = () => {
    for (const it of list.querySelectorAll('[role="menuitemradio"]'))
      it.setAttribute('aria-checked', String(it.getAttribute('data-value') === cur))
    const on = opts.find((o) => o.value === cur)
    text.textContent = on ? on.button : placeholder
    btn.classList.toggle('is-placeholder', !on && Boolean(placeholder))
  }
  const setOptions = (nodes) => {
    opts = []
    placeholder = ''
    const parts = []
    const walk = (n) => {
      if (Array.isArray(n)) n.forEach(walk)
      else if (!n?.tagName) return
      else if (n.tagName === 'OPTGROUP') {
        parts.push('<div class="ui-menu-label" role="presentation">' + esc(n.label) + '</div>')
        walk(Array.from(n.children))
      } else if (n.tagName === 'OPTION' && n.hasAttribute('data-placeholder')) placeholder = n.textContent
      else if (n.tagName === 'HR') parts.push('<hr class="ui-menu-separator" role="separator">')
      else if (n.tagName === 'OPTION' && n.hasAttribute('data-action')) {
        const ic = n.getAttribute('data-icon')
        parts.push(
          menuItem(
            {
              label: n.textContent,
              icon: ic ? icon(ic).outerHTML : undefined,
              attrs: 'data-action="' + esc(n.value) + '"',
            },
            id,
          ),
        )
      } else if (n.tagName === 'OPTION') {
        const o = {
          value: n.value,
          label: n.textContent,
          button: n.getAttribute('data-button') || n.textContent,
          selected: n.hasAttribute('selected'),
        }
        opts.push(o)
        parts.push(
          menuItem(
            {
              label: o.label,
              meta: n.getAttribute('data-meta') || undefined,
              radio: true,
              checked: false,
              attrs: 'data-value="' + esc(o.value) + '"',
            },
            id,
          ),
        )
      }
    }
    walk(nodes)
    const pre = opts.find((o) => o.selected) || (placeholder ? null : opts[0])
    cur = pre ? pre.value : ''
    // Same items, same markup: the open menu keeps its elements (and its focus) when a refresh brings the same options.
    const html = parts.join('')
    if (html !== drawn) {
      list.innerHTML = html
      drawn = html
    }
    mark()
  }
  // As in a select, a value no option has selects nothing.
  Object.defineProperty(wrap, 'value', {
    get: () => cur,
    set: (v) => {
      const s = String(v)
      cur = opts.some((o) => o.value === s) ? s : ''
      mark()
    },
  })
  Object.defineProperty(wrap, 'disabled', {
    get: () => btn.disabled,
    set: (v) => {
      btn.disabled = Boolean(v)
    },
  })
  wrap.replaceChildren = (...nodes) => setOptions(nodes)
  wrap.focus = (o) => btn.focus(o)
  if (onchange) wrap.addEventListener('change', onchange)
  if (onaction) wrap.addEventListener('action', onaction)
  // Picking an item closes the menu (its popovertargetaction); a new value fires 'change' on the wrapper, as a select
  // does. The click stops here: the library's own radio script would otherwise check the clicked item after a
  // 'change' handler has set another value (2026-11-02: "Arrange order…" kept the check while the sort read "My order").
  list.addEventListener('click', (e) => {
    const act = e.target.closest('[data-action]')
    if (act && !act.disabled) {
      wrap.dispatchEvent(new CustomEvent('action', { detail: act.getAttribute('data-action') }))
      return
    }
    const it = e.target.closest('[role="menuitemradio"]')
    if (!it || it.disabled) return
    e.stopPropagation()
    if (it.getAttribute('data-value') === cur) return
    cur = it.getAttribute('data-value')
    mark()
    wrap.dispatchEvent(new Event('change', { bubbles: true }))
    mark()
  })
  setOptions(kids)
  return wrap
}
function dots(parts) {
  const out = []
  for (const p of parts) {
    if (p === null || p === undefined || p === false || p === '') continue
    if (out.length) out.push(h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'))
    out.push(p)
  }
  return out
}

// A refresh rebuilds the markup, then keeps every existing element whose markup did not change, so focus, hover,
// text selection and scroll stay put and only changed rows are swapped. Children match by data-key, else by
// position; a data-patch container that changed is updated child by child instead of being replaced. Rows carry
// a data-sig of their account, so equal markup also means their click handlers see the same data.
function markup(el) {
  return el.outerHTML.replace(/tip-[0-9]+/g, 'tip')
}
function syncAttrs(from, to) {
  for (const a of [...from.attributes]) if (!to.hasAttribute(a.name)) from.removeAttribute(a.name)
  for (const a of [...to.attributes])
    if (from.getAttribute(a.name) !== a.value) from.setAttribute(a.name, a.value)
}
function flat(kids, out = undefined) {
  out = out || []
  if (kids === null || kids === undefined || kids === false) return out
  if (Array.isArray(kids)) {
    for (const k of kids) flat(k, out)
    return out
  }
  out.push(kids instanceof Node ? kids : document.createTextNode(String(kids)))
  return out
}
function patchKids(box, kids) {
  const next = flat(kids)
  const old = [...box.childNodes].filter((n) => !keepsToasts(n))
  const byKey = new Map()
  for (const o of old) if (o.nodeType === 1 && o.dataset.key) byKey.set(o.dataset.key, o)
  const used = new Set()
  const result = next.map((n, i) => {
    const key = n.nodeType === 1 ? n.dataset.key : ''
    const o = key ? byKey.get(key) : old[i] && !(old[i].nodeType === 1 && old[i].dataset.key) ? old[i] : null
    if (!o || used.has(o) || o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) return n
    if (n.nodeType === 3) {
      if (o.data !== n.data) o.data = n.data
      used.add(o)
      return o
    }
    if (n.nodeType !== 1) return n
    if (n._make) {
      if (o._sig === n._sig) {
        used.add(o)
        return o
      }
      n = made(n)
    }
    const both = o.hasAttribute('data-patch') && n.hasAttribute('data-patch')
    // A container holding stand-ins never has the same markup: it goes child by child without being compared whole.
    if (!(both && n.querySelector('[data-stand]')) && markup(o) === markup(n)) {
      used.add(o)
      return o
    }
    if (both) {
      syncAttrs(o, n)
      patchKids(o, Array.from(n.childNodes))
      used.add(o)
      return o
    }
    return n
  })
  for (const o of old) if (!used.has(o)) o.remove()
  result.forEach((n, i) => {
    if (box.childNodes[i] !== n) box.insertBefore(n, box.childNodes[i] || null)
  })
}
// A stand-in for an element of a long list that make() builds (a div with this data-key): patch keeps the element
// drawn before when it was made with the same sig, so a row that did not change is neither built nor compared, and
// never leaves the page (focus, hover and a text selection in it stay); make() runs only for a new or changed one.
function standIn(key, sig, make) {
  const el = h('div', { 'data-key': key, 'data-stand': '' })
  el._sig = sig
  el._make = make
  return el
}
function made(stand) {
  const el = stand._make()
  el._sig = stand._sig
  return el
}
function pathOf(el, root) {
  const p = []
  while (el && el !== root) {
    const up = el.parentElement
    if (!up) return null
    p.unshift(Array.prototype.indexOf.call(up.children, el))
    el = up
  }
  return el === root ? p : null
}
// Replaces box's children like setKids, keeping unchanged elements. Focus inside a swapped element moves to the
// element at the same place in its replacement, found through its keyed ancestors (rows can change order).
function patch(box, kids) {
  const active = document.activeElement
  const keys = []
  let anchor = box
  if (active && active !== document.body && box.contains(active)) {
    for (let el = active.parentElement; el && el !== box; el = el.parentElement)
      if (el.hasAttribute('data-key')) keys.unshift(el)
    if (keys.length) anchor = keys[keys.length - 1]
  }
  const path =
    anchor !== box || (active && box.contains(active) && active !== box) ? pathOf(active, anchor) : null
  const chain = keys.map((el) => el.getAttribute('data-key'))
  patchKids(box, kids)
  // Stand-ins that came in with a new container (a first draw, a new group) are built in place.
  for (const x of box.querySelectorAll('[data-stand]')) x.replaceWith(made(x))
  if (path && !active.isConnected) {
    let el = box
    for (const k of chain)
      el = el && [...el.querySelectorAll('[data-key]')].find((x) => x.getAttribute('data-key') === k)
    for (const i of path) el = el?.children[i]
    if (el && typeof el.focus === 'function') el.focus({ preventScroll: true })
  }
}
// A short stable fingerprint of a value.
function sig(value) {
  const s = JSON.stringify(value) || ''
  let x = 5381
  for (let i = 0; i < s.length; i++) x = ((x * 33) ^ s.charCodeAt(i)) >>> 0
  return x.toString(36) + s.length.toString(36)
}
// Whether the viewer is in the middle of something a background render would disturb: an open menu, dialog or
// tooltip, a focused field, or a text selection in the account list.
function uiBusy() {
  // A row or group in the middle of folding; a render now would cut the motion short.
  for (const el of folding) if (el instanceof Node && el.isConnected) return true
  // A row or group being dragged into a new place (spec §3.25).
  if (ui.drag) return true
  if (menu.el || dlg.el?.open || document.querySelector('.tip.is-open')) return true
  // A plan on the Auto Handoff page, and the change a person opened to read, stay as they are.
  if (
    !$('handoff-page').hidden &&
    (hp.preview || hp.askSame || document.querySelector('#handoff-page details[open]'))
  )
    return true
  const el = document.activeElement
  if (
    el instanceof HTMLElement &&
    (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
  )
    return true
  const sel = window.getSelection?.()
  return Boolean(sel && !sel.isCollapsed && sel.anchorNode && $('accounts').contains(sel.anchorNode))
}

const ICONS = {
  // Lucide "users-round", "messages-square", "gauge", "route" and "wand-sparkles" for the page tabs (ISC license)
  tabAccounts:
    'M18 21a8 8 0 0 0-16 0M5 8a5 5 0 1 0 10 0 5 5 0 1 0-10 0M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3',
  tabSessions:
    'M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2zM20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1',
  tabTuning: 'm12 14 4-4M3.34 19a10 10 0 1 1 17.32 0',
  tabHandoff:
    'M3 19a3 3 0 1 0 6 0 3 3 0 1 0-6 0M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15M15 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  tabSkills:
    'm21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72M14 7l3 3M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4.2-4.2',
  chevron: 'M9 6l6 6-6 6',
  chevronLeft: 'M15 6l-6 6 6 6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  grip: 'M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01',
  plus: 'M12 5v14M5 12h14',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
  monitor: 'M3 5h18v11H3zM8 20h8M12 16v4',
  // Lucide "settings" (ISC license)
  gear: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  terminal: 'M4 17l6-5-6-5M12 19h8',
  key: 'M15 9a3 3 0 1 0-.01 0M12.9 11.1L4 20M7 17l2 2M9.5 14.5l2 2',
  folder: 'M3 6h6l2 2h10v11H3z',
  file: 'M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6',
  check: 'M9 12l2 2 4-4M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  tick: 'M5 12.5l4.5 4.5L19 7.5',
  userPlus: 'M15 19a6 6 0 0 0-12 0M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M16 11h6',
  x: 'M6 6l12 12M18 6L6 18',
  arrowUp: 'M12 19V5M5 12l7-7 7 7',
  arrowDown: 'M12 5v14M5 12l7 7 7-7',
  swap: 'M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  // Lucide "pin" (ISC license)
  pin: 'M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
  // Lucide "link" (ISC license)
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  bot: 'M6 9h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM12 5v4M9.5 13.5v1M14.5 13.5v1',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  sliders: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  // Lucide "users" and "message-square" (ISC license)
  users:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  messages: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  globe:
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z',
  image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15 9h.01',
  // Lucide "send" (ISC license)
  send: 'M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11zM21.854 2.147l-10.94 10.939',
  film: 'M3 5h18v14H3zM7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  alert: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5M12 16h.01',
  eyeOff:
    'M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6A17.4 17.4 0 0 0 2 12s3.5 7 10 7a10.4 10.4 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  pause: 'M10 4H6v16h4V4zM18 4h-4v16h4V4z',
  play: 'M6 4l14 8-14 8V4z',
  trash: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6',
}
function icon(name, cls = undefined) {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''))
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  const path = document.createElementNS(SVG_NS, 'path')
  path.setAttribute('d', ICONS[name])
  svg.append(path)
  return svg
}

// The token is per server process: after sideby ui restarts, the first write gets 403 "bad-token". The page then
// fetches the new token from api/session and sends that same request once more; the server refused it before
// running it, so the retry cannot apply anything twice. A request that got no answer is never replayed.
let token = BOOT.token
function failure(
  message,
  retryable = undefined,
  network = undefined,
  status = undefined,
  code = undefined,
  operationId = undefined,
) {
  const e = new Error(message)
  e.code = code || ''
  // A Limit Reset that got no final answer names its operation, so "Check again" retries that one (ADR-0072).
  e.operationId = operationId || ''
  e.retryable = retryable
  e.network = Boolean(network)
  e.status = status || 0
  return e
}
async function send(path, init = undefined) {
  let res = null
  try {
    res = await fetch(BOOT.basePath + path, Object.assign({ cache: 'no-store' }, init))
  } catch {
    connectionLost()
    throw failure(t('err.noAnswer'), true, true)
  }
  let data = null
  try {
    data = await res.json()
  } catch {}
  return { res, data }
}
async function refreshToken() {
  const { res, data } = await send('/api/session')
  if (!res.ok || !data || typeof data.token !== 'string') throw failure(t('err.session'), false)
  token = data.token
}
async function api(path, body = undefined) {
  for (let attempt = 0; ; attempt++) {
    const init =
      body === undefined
        ? {}
        : {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-sideby-token': token },
            body: JSON.stringify(body),
          }
    const { res, data } = await send(path, init)
    if (res.ok) return data
    if (res.status === 403 && data && data.code === 'bad-token') {
      if (attempt === 0) {
        await refreshToken()
        continue
      }
      throw failure(t('err.expired'), false)
    }
    const msg = data?.error || 'request failed (' + res.status + ')'
    // 4xx messages are written for people (what is wrong, what to do); 5xx ones are internal, so they get a lead-in.
    if (res.status >= 500) throw failure(t('err.server', { msg }), true, false, res.status)
    const refused = failure(
      msg.charAt(0).toUpperCase() + msg.slice(1),
      false,
      false,
      res.status,
      data && typeof data.code === 'string' ? data.code : '',
      data && typeof data.operationId === 'string' ? data.operationId : '',
    )
    throw Object.assign(refused, {
      command: typeof data?.command === 'string' ? data.command : '',
      // ADR-0150: the message that has to be settled first, and what would answer now.
      request: typeof data?.request === 'string' ? data.request : '',
      choice: data?.choice || null,
    })
  }
}

// A request that cannot reach the server shows a small notice and polls api/health, waiting 1 s and then up to 5 s
// between tries. Once it answers, the page renews its token and reloads the state; writes are left for the user.
const conn = { lost: false, timer: 0, delay: 1000 }
function connectionLost() {
  if (conn.lost) return
  conn.lost = true
  conn.delay = 1000
  renderConnection()
  conn.timer = setTimeout(ping, conn.delay)
}
async function ping() {
  try {
    const res = await fetch(BOOT.basePath + '/api/health', { cache: 'no-store' })
    const data = await res.json()
    if (!res.ok || !data || data.app !== 'sideby') throw new Error('not sideby')
    const s = await fetch(BOOT.basePath + '/api/session', { cache: 'no-store' }).then((r) => r.json())
    if (typeof s.token !== 'string') throw new Error('no session')
    token = s.token
  } catch {
    conn.delay = Math.min(5000, Math.round(conn.delay * 1.6))
    conn.timer = setTimeout(ping, conn.delay)
    return
  }
  conn.lost = false
  renderConnection()
  toast(t('toast.reconnected'))
  load()
  sideRewait()
  // WHY: recover Sessions/History automatically after reconnect instead of staying stuck on a pre-reconnect error.
  if (curPage === 'sessions') {
    if (hs.mode === 'history') {
      if (hs.error || !hs.data) {
        hs.error = null
        loadHistory()
      }
      if (hs.projError || !hs.projects) {
        hs.projError = null
        loadProjects()
      }
    } else if (sp.error || !sp.data) {
      loadSessions()
    }
  }
}
function renderConnection() {
  $('conn').replaceChildren(...(conn.lost ? [spinner(), t('conn.lost')] : []))
  $('conn').hidden = !conn.lost
}

// Bottom center, newest last, at most three. The same text again restarts its timer instead of stacking.
// Hovering a toast pauses it, so an Undo stays reachable.
const toasts = []
// The toast stack is a manual popover so it sits in the top layer; raising it again after a modal dialog
// opens keeps toasts above that dialog's backdrop. A modal dialog makes everything outside it inert, a popover
// above it included, so while one is open the stack moves into it and an Undo stays clickable; it moves back
// when the dialog closes. Without popover support it stays a fixed element.
function raiseToasts() {
  const el = $('toasts')
  const home = dlg.el?.open ? dlg.el : document.body
  if (el.parentNode !== home) home.append(el)
  if (typeof el.showPopover !== 'function') return
  try {
    if (el.matches(':popover-open')) el.hidePopover()
    el.showPopover()
  } catch {}
}
function toast(text, opts = undefined) {
  opts = opts || {}
  const kind = opts.kind || 'ok'
  const ms =
    opts.duration ||
    Math.max(
      2000,
      Math.min(8000, 1800 + text.length * 40 + (opts.action ? 4000 : 0) + (kind === 'fail' ? 2000 : 0)),
    )
  // A keyed toast (such as the theme) replaces the earlier one with that key; the same text merges into one toast,
  // unless they carry different keys (two Undos stay two).
  const where = toastMerge(toasts, text, opts.key)
  if (where.replaces) dismiss(where.replaces)
  let item = where.merges
  if (item) {
    clearTimeout(item.timer)
    item.el.classList.remove('bump')
    void item.el.offsetWidth
    item.el.classList.add('bump')
  } else {
    // "keep": a toast that asks the user to act; three newer ones push out the others first.
    item = { text, ms, key: opts.key || null, keep: Boolean(opts.keep) }
    const action = opts.action
      ? h(
          'button',
          {
            class: 'toast-action',
            type: 'button',
            onclick: () => {
              dismiss(item)
              opts.action.run()
            },
          },
          opts.action.label,
        )
      : null
    item.el = h(
      'div',
      { class: 'toast toast-' + kind, role: kind === 'fail' ? 'alert' : null },
      h('span', { class: 'toast-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'toast-text' }, text),
      action,
      h(
        'button',
        { class: 'toast-x', type: 'button', 'aria-label': t('toast.dismiss'), onclick: () => dismiss(item) },
        icon('x'),
      ),
    )
    // Hovering holds the toast; leaving gives back the time it had left, and at least 2.5 s to move away.
    item.el.addEventListener('mouseenter', () => {
      clearTimeout(item.timer)
      item.left = Math.max(0, item.until - Date.now())
    })
    item.el.addEventListener('mouseleave', () => {
      if (!item.gone) {
        item.until = Date.now() + Math.max(2500, item.left || 0)
        item.timer = setTimeout(() => dismiss(item), item.until - Date.now())
      }
    })
    toasts.push(item)
    $('toasts').append(item.el)
    if (dlg.el?.open) raiseToasts()
    while (toasts.length > 3) dismiss(toasts.find((x) => !x.keep && x !== item) || toasts[0])
  }
  item.until = Date.now() + ms
  item.timer = setTimeout(() => dismiss(item), ms)
}
function dismiss(item) {
  if (item.gone) return
  item.gone = true
  clearTimeout(item.timer)
  const i = toasts.indexOf(item)
  if (i >= 0) toasts.splice(i, 1)
  if (REDUCED || document.hidden) {
    item.el.remove()
    return
  }
  // It folds away as it fades, so the toasts beside it slide into place instead of jumping.
  item.el.style.height = item.el.getBoundingClientRect().height + 'px'
  item.el.classList.add('toast-out')
  item.el.style.setProperty('pointer-events', 'none')
  // Removed once the fold has played, even when the browser starts it late; the timer covers one that never ends.
  const done = () => item.el.remove()
  item.el.addEventListener('animationend', (e) => {
    if (e.animationName === 'toast-out') done()
  })
  setTimeout(done, 1000)
}

function ago(iso) {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const s = Math.max(0, (Date.now() - ts) / 1000)
  if (s < 45) return t('time.justNow')
  const m = Math.round(s / 60)
  if (m < 60) return t('time.minAgo', { n: m })
  const hr = Math.round(m / 60)
  if (hr < 24) return t('time.hAgo', { n: hr })
  return t('time.dAgo', { n: Math.round(hr / 24) })
}
// The header's "Updated …" age (see updatedAge).
function agoShort(ms) {
  const a = updatedAge(ms)
  return t(a.key, { n: a.n })
}
function clock(iso) {
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return '?'
  const time = dateIn(d, { hour: '2-digit', minute: '2-digit' })
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return time
  if (Math.abs(d.getTime() - now.getTime()) < 6 * 864e5) return dateIn(d, { weekday: 'short' }) + ' ' + time
  return dateIn(d, { month: 'short', day: 'numeric' }) + ' ' + time
}
function day(iso) {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? dateIn(d, { month: 'short', day: 'numeric' }) : '?'
}
function tokens(n) {
  if (!Number.isFinite(n)) return '0'
  const units = [
    { v: 1e9, u: 'B' },
    { v: 1e6, u: 'M' },
    { v: 1e3, u: 'K' },
  ]
  for (const { v, u } of units)
    if (n >= v) return (n / v).toFixed(n / v >= 100 ? 0 : 1).replace(/\.0$/, '') + u
  return String(Math.round(n))
}

function family(id) {
  return (
    S.state?.families.find((f) => f.id === id) || {
      id,
      title: id,
      bin: id,
      installUrl: '',
      installed: false,
    }
  )
}
function famTitle(a) {
  return a.familyTitle || family(a.family).title
}
// The email as the page shows it: masked everywhere while "Hide emails" is on (copying still gives the real one).
function emailText(email) {
  return prefs.hideEmail ? maskEmail(email) : email
}
let logoWashes = 0
// A Family's mark: the logo its FamilyDef sets (checked by the loader), or its initials on a color derived from the id.
// size: '' (cards), 'sm' (rows, groups, dialogs) or 'xs' (inside a chip; no initials fallback there).
function badge(id, size) {
  const logo = family(id).logo
  const cls = 'badge' + (size ? ' badge-' + size : '')
  if (logo) {
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('focusable', 'false')
    const shape = (fill) => {
      const path = document.createElementNS(SVG_NS, 'path')
      path.setAttribute('d', logo.path)
      if (logo.fillRule) path.setAttribute('fill-rule', logo.fillRule)
      if (fill) path.setAttribute('fill', fill)
      return path
    }
    svg.append(shape(null))
    // A multicoloured mark: each wash is the shape again, filled with a gradient that fades out (ids unique per page).
    if (Array.isArray(logo.gradients) && logo.gradients.length) {
      const defs = document.createElementNS(SVG_NS, 'defs')
      svg.prepend(defs)
      for (const g of logo.gradients) {
        const id = 'logo-wash-' + ++logoWashes
        const lg = document.createElementNS(SVG_NS, 'linearGradient')
        lg.setAttribute('id', id)
        lg.setAttribute('gradientUnits', 'userSpaceOnUse')
        lg.setAttribute('x1', String(g.from[0]))
        lg.setAttribute('y1', String(g.from[1]))
        lg.setAttribute('x2', String(g.to[0]))
        lg.setAttribute('y2', String(g.to[1]))
        for (const [offset, opacity] of [
          ['0', '1'],
          ['1', '0'],
        ]) {
          const stop = document.createElementNS(SVG_NS, 'stop')
          stop.setAttribute('offset', offset)
          stop.setAttribute('stop-color', g.color)
          stop.setAttribute('stop-opacity', opacity)
          lg.append(stop)
        }
        defs.append(lg)
        svg.append(shape('url(#' + id + ')'))
      }
    }
    return h(
      'span',
      {
        class: cls + ' badge-logo',
        css: logo.color ? { color: logo.color } : null,
        title: logo.title || family(id).title,
        'aria-hidden': 'true',
      },
      svg,
    )
  }
  if (size === 'xs') return null
  let x = 0
  for (const c of id) x = (x * 31 + c.charCodeAt(0)) % 360
  return h(
    'span',
    { class: cls, css: { background: 'hsl(' + x + ' 55% 46%)' }, 'aria-hidden': 'true' },
    id.slice(0, 2).toUpperCase(),
  )
}
function spinner() {
  return h('span', { class: 'spin', 'aria-hidden': 'true' })
}
function link(text, url, cls = undefined) {
  let ok = false
  try {
    const u = new URL(url)
    ok = u.protocol === 'https:' || u.protocol === 'http:'
  } catch {}
  return ok ? h('a', { class: cls, href: url, target: '_blank', rel: 'noopener noreferrer' }, text) : null
}
async function copyText(text, shown = undefined) {
  let ok = true
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = h('textarea', { css: { position: 'fixed', opacity: '0' } })
    ta.value = text
    document.body.append(ta)
    ta.select()
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    ta.remove()
  }
  if (ok)
    toast(
      t('toast.copied', { text: shown || (prefs.hideEmail && text.includes('@') ? maskEmail(text) : text) }),
    )
  else toast(t('toast.copyFailed'), { kind: 'fail' })
}
function codeCopy(text) {
  return h(
    'span',
    { class: 'copy' },
    h('code', null, text),
    h(
      'button',
      {
        class: 'btn btn-sm',
        type: 'button',
        'aria-label': t('btn.copyText', { text }),
        onclick: () => copyText(text),
      },
      icon('copy'),
      t('btn.copy'),
    ),
  )
}

// A "?" next to a term; the explanation shows on hover and on keyboard focus.
let tipSeq = 0
function tipRaw(term, body) {
  const id = 'tip-' + ++tipSeq
  return h(
    'span',
    { class: 'tip' },
    h(
      'button',
      { class: 'tip-btn', type: 'button', 'aria-label': t('tip.label', { term }), 'aria-describedby': id },
      '?',
    ),
    h('span', { class: 'tip-body', role: 'tooltip', id }, body),
  )
}
function tip(key) {
  return tipRaw(t('tip.' + key + '.term'), t('tip.' + key + '.body'))
}
function showTip(btn) {
  const body = btn.nextElementSibling
  if (!body) return
  body.parentElement.classList.add('is-open')
  placeTip(body, btn.getBoundingClientRect())
}
function hideTip(btn) {
  if (btn.parentElement) btn.parentElement.classList.remove('is-open')
}
document.addEventListener('pointerover', (e) => {
  const b = e.target instanceof Element ? e.target.closest('.tip-btn') : null
  if (b) showTip(b)
})
document.addEventListener('pointerout', (e) => {
  const b = e.target instanceof Element ? e.target.closest('.tip-btn') : null
  if (b && !(e.relatedTarget instanceof Node && b.contains(e.relatedTarget))) hideTip(b)
})
document.addEventListener('focusin', (e) => {
  if (e.target instanceof Element && e.target.classList.contains('tip-btn')) showTip(e.target)
})
document.addEventListener('focusout', (e) => {
  if (e.target instanceof Element && e.target.classList.contains('tip-btn')) hideTip(e.target)
})
// An icon button with data-tip shows its text at once on hover and keyboard focus, in the same bubble as a "?"
// (a title shows only after a delay, and not on focus). One bubble serves all of them; it never takes a click.
let hoverTip = null
function placeTip(body, r, below = false) {
  const w = body.offsetWidth
  const hgt = body.offsetHeight
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))
  const top = !below && r.top - hgt - 8 >= 8 ? r.top - hgt - 8 : r.bottom + 8
  body.style.setProperty('left', left + 'px')
  body.style.setProperty('top', top + 'px')
}
function showDataTip(el) {
  const text = el.getAttribute('data-tip')
  if (!text || el === menu.anchor) return
  if (!hoverTip) {
    hoverTip = h('span', { class: 'tip-body tip-float', role: 'tooltip', 'aria-hidden': 'true' })
  }
  const at = el.closest('dialog') || document.body
  if (hoverTip.parentNode !== at) at.append(hoverTip)
  hoverTip.textContent = text
  hoverTip.classList.add('is-shown')
  // WHY: above the side chat's buttons is the one that closes the window.
  placeTip(hoverTip, el.getBoundingClientRect(), Boolean(el.closest('.sc-head')))
}
function hideDataTip() {
  if (hoverTip) hoverTip.classList.remove('is-shown')
}
// Any other target hides it, also after a refresh replaced the button under the pointer.
document.addEventListener('pointerover', (e) => {
  const b = e.target instanceof Element ? e.target.closest('[data-tip]') : null
  if (b) showDataTip(b)
  else hideDataTip()
})
document.addEventListener('pointerout', (e) => {
  const b = e.target instanceof Element ? e.target.closest('[data-tip]') : null
  if (b && !(e.relatedTarget instanceof Node && b.contains(e.relatedTarget))) hideDataTip()
})
document.addEventListener('focusin', (e) => {
  if (e.target instanceof Element && e.target.matches('[data-tip]:focus-visible')) showDataTip(e.target)
})
document.addEventListener('focusout', (e) => {
  if (e.target instanceof Element && e.target.matches('[data-tip]')) hideDataTip()
})
document.addEventListener('pointerdown', hideDataTip, true)
window.addEventListener('scroll', hideDataTip, true)

// One shared base for everything that floats next to a button: it is placed under (or above) its anchor, kept
// inside the window, closed by a click outside, Escape or a resize, and only one is open at a time. One taller than
// the room it gets scrolls inside itself (menuPlacement), and that scroll never closes it; a scroll of the page
// moves it along with its anchor and closes it only when the anchor leaves the window.
// openMenu() fills it with menu items; openPopover() with any content that render() returns (re-run by refreshPopover()).
// returnTo: where focus goes back on close when that is not the anchor (a right-click menu's point).
const menu = { el: null, anchor: null, kind: null, render: null, align: 'end', returnTo: null }
function placeFloat() {
  const el = menu.el
  const r = menu.anchor.getBoundingClientRect()
  if (r.bottom < 0 || r.top > window.innerHeight) {
    closeMenu()
    return
  }
  // Its full height, not the capped one: a menu that got more room grows back.
  const height = el.scrollHeight + el.offsetHeight - el.clientHeight
  const p = menuPlacement(
    r,
    { width: el.offsetWidth, height },
    { width: window.innerWidth, height: window.innerHeight },
    menu.align,
  )
  el.style.setProperty('left', p.left + 'px')
  el.style.setProperty('top', p.top + 'px')
  el.style.setProperty('max-height', p.maxHeight + 'px')
}
function openFloat(anchor, el, kind, align) {
  closeMenu()
  // WHY: A modal dialog makes everything outside it inert, so what floats next to a button in it goes inside.
  ;(anchor.closest('dialog') || document.body).append(el)
  anchor.setAttribute('aria-expanded', 'true')
  menu.el = el
  menu.anchor = anchor
  menu.kind = kind
  menu.align = align
  placeFloat()
  // The wheel over it never scrolls the page behind: overscroll-behavior covers a menu that scrolls, this one that
  // does not or has reached its end.
  el.addEventListener(
    'wheel',
    (e) => {
      const end = e.deltaY < 0 ? el.scrollTop <= 0 : el.scrollTop + el.clientHeight >= el.scrollHeight - 1
      if (end) e.preventDefault()
    },
    { passive: false },
  )
}
// An item with sub (a list of items) shows that list in the same menu, with a way back, so a long group such as
// the copy commands takes one line until it is wanted.
function menuKids(el, items, from) {
  return items.filter(Boolean).map((it) =>
    it === '-'
      ? h('div', { class: 'menu-sep', role: 'separator' })
      : it.header
        ? h('div', { class: 'menu-head', role: 'presentation' }, it.header)
        : h(
            'button',
            {
              class:
                'menu-item' +
                (it.back ? ' menu-back' : it.sub ? ' menu-sub' : '') +
                (it.danger ? ' menu-item-danger' : ''),
              type: 'button',
              role: 'menuitem',
              tabindex: '-1',
              disabled: it.disabled,
              title: it.title || null,
              'aria-haspopup': it.sub && !it.back ? 'true' : null,
              'data-from': it === from ? '' : null,
              onclick: () => {
                if (it.sub) {
                  // Back lands on the item that opened the list; a list opens on its first item.
                  swapKids(el, menuKids(el, it.sub, it.back ? it.from : null))
                  el.scrollTop = 0
                  placeFloat()
                  menuScrollHint(el)
                  const next =
                    el.querySelector('[data-from]') || el.querySelector('.menu-item:not(:disabled)')
                  if (next) next.focus()
                  return
                }
                closeMenu(true)
                it.run()
              },
            },
            icon(it.icon),
            h('span', { class: 'menu-label' }, it.label),
            it.hint
              ? h(
                  'code',
                  { class: 'menu-hint', title: it.hint },
                  it.hint.length > 24 ? '…' + it.hint.slice(-23) : it.hint,
                )
              : null,
            it.sub && !it.back ? icon('chevron') : null,
          ),
  )
}
// A menu taller than its room fades at the edge that has more, so it is plain that it scrolls.
function menuScrollHint(el) {
  const set = () => {
    el.classList.toggle('more-below', el.scrollTop + el.clientHeight < el.scrollHeight - 1)
    el.classList.toggle('more-above', el.scrollTop > 1)
  }
  set()
  if (!el._hint) {
    el._hint = true
    el.addEventListener('scroll', set, { passive: true })
  }
}
function openMenu(anchor, items, label) {
  const el = h('div', { class: 'menu', role: 'menu', 'aria-label': label })
  setKids(el, menuKids(el, items, null))
  el.addEventListener('keydown', menuKeys)
  openFloat(anchor, el, 'menu', 'end')
  menuScrollHint(el)
  const first = el.querySelector('.menu-item:not(:disabled)')
  if (first) first.focus()
}
// A popover: a small panel of text and buttons, lighter than a dialog. A second click on its anchor closes it.
function openPopover(anchor, kind, label, render, align = 'start') {
  if (menu.anchor === anchor) {
    closeMenu(true)
    return
  }
  const el = h('div', { class: 'menu popover pop-' + kind, role: 'dialog', 'aria-label': label })
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeMenu(true)
    }
  })
  setKids(el, render())
  openFloat(anchor, el, kind, align)
  menu.render = render
  // A list of choices opens on the one in use, as a native menu does.
  const first =
    el.querySelector('button[aria-pressed="true"]:not(:disabled)') ||
    el.querySelector('button:not(:disabled), a[href]')
  if (first) first.focus()
}
function refreshPopover(kind) {
  if (menu.el && menu.kind === kind && menu.render) {
    swapKids(menu.el, menu.render())
    placeFloat()
  }
}
function closeMenu(restore = undefined) {
  if (!menu.el) return
  // It fades out rather than vanishing; it takes no clicks meanwhile, and the next menu does not wait for it.
  const gone = menu.el
  if (REDUCED) gone.remove()
  else {
    gone.classList.add('float-out')
    gone.style.setProperty('pointer-events', 'none')
    setTimeout(() => gone.remove(), 120)
  }
  menu.anchor.setAttribute('aria-expanded', 'false')
  const back = menu.returnTo || menu.anchor
  if (restore && back.isConnected) back.focus()
  if (menu.anchor.classList.contains('ctx-anchor')) menu.anchor.remove()
  menu.el = null
  menu.anchor = null
  menu.kind = null
  menu.render = null
  menu.returnTo = null
}
// Right-click on an account row or card, or a Session row (spec §3.27) opens the row's "…" menu at the pointer; the ContextMenu key
// and Shift+F10 open it at the focused element in the row. Inputs, links, buttons and selected text keep the
// browser's own menu. Each row carries its opener as el.sidebyMenu(anchor).
let kbMenuAt = 0
function menuTarget(node) {
  const rows = '.row, .card, .login-dir, .hist-row, .sess-row'
  let el = node?.closest ? node.closest(rows) : null
  while (el && !el.sidebyMenu) el = el.parentElement ? el.parentElement.closest(rows) : null
  return el && ($('accounts').contains(el) || $('sessions-page').contains(el)) ? el : null
}
function openContextMenu(target, x, y, back) {
  const pt = h('span', { class: 'ctx-anchor', 'aria-hidden': 'true', css: { left: x + 'px', top: y + 'px' } })
  document.body.append(pt)
  target.sidebyMenu(pt)
  if (menu.anchor !== pt) {
    pt.remove()
    return
  }
  // Opens to the right of the point, or to its left where the right edge is too near, as system menus do.
  menu.align = x + menu.el.offsetWidth + 8 > window.innerWidth ? 'end' : 'start'
  menu.returnTo =
    back && back !== document.body && target.contains(back) ? back : target.querySelector('.more')
  placeFloat()
}
function onContextMenu(e) {
  if (Date.now() - kbMenuAt < 600) {
    e.preventDefault()
    return
  }
  if (
    ui.arrange ||
    !e.target.closest ||
    e.target.closest('input, textarea, select, a, button, [contenteditable], .tip')
  )
    return
  if (window.getSelection && String(window.getSelection())) return
  const target = menuTarget(e.target)
  if (!target) return
  e.preventDefault()
  openContextMenu(target, e.clientX, e.clientY, document.activeElement)
}
function onMenuKey(e) {
  if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return
  if (menu.el || dlg.el?.open || ui.arrange) return
  const at = document.activeElement
  // Text fields and links keep the browser's own menu, as with the mouse; the row's own buttons open the row menu.
  if (at?.closest?.('input, textarea, select, a, [contenteditable]')) return
  const target = menuTarget(at)
  if (!target) return
  e.preventDefault()
  kbMenuAt = Date.now()
  const r = (at && at !== document.body ? at : target).getBoundingClientRect()
  openContextMenu(target, r.left, r.bottom, at)
}
function menuKeys(e) {
  const items = Array.from(menu.el.querySelectorAll('.menu-item:not(:disabled)'))
  const i = items.indexOf(document.activeElement)
  // A menu that scrolls inside keeps the focused item in sight; focus() alone does not always scroll it there.
  const go = (it) => {
    it.focus({ preventScroll: true })
    it.scrollIntoView({ block: 'nearest' })
  }
  if (e.key === 'ArrowDown') go(items[(i + 1) % items.length])
  else if (e.key === 'ArrowUp') go(items[(i - 1 + items.length) % items.length])
  else if (e.key === 'Home') go(items[0])
  else if (e.key === 'End') go(items[items.length - 1])
  // In a sub list, Left and Escape go back; on an item that opens one, Right opens it.
  else if ((e.key === 'ArrowLeft' || e.key === 'Escape') && menu.el.querySelector('.menu-back'))
    menu.el.querySelector('.menu-back').click()
  else if (
    e.key === 'ArrowRight' &&
    document.activeElement instanceof HTMLElement &&
    document.activeElement.classList.contains('menu-sub')
  )
    document.activeElement.click()
  else if (e.key === 'Escape') closeMenu(true)
  else if (e.key === 'Tab') {
    closeMenu(true)
    return
  } else return
  e.preventDefault()
}
document.addEventListener('pointerdown', (e) => {
  if (menu.el && !menu.el.contains(e.target) && !menu.anchor.contains(e.target)) closeMenu()
})
window.addEventListener('resize', () => closeMenu())
// Layout bands: the page's narrow-screen rules hang on the root's data-width (set before the first paint by the
// head script), not on media queries, so a width that slides across a breakpoint (a dragged window, a Portal's
// sidebar opening around this frame) changes the layout as it crosses, as one short cross-fade, not once per frame.
function applyWidthTier(tier) {
  const root = document.documentElement
  const set = () => {
    root.dataset.width = tier
  }
  if (REDUCED || document.hidden || !document.startViewTransition) return set()
  root.classList.add('vt-width')
  document.startViewTransition(set).finished.finally(() => root.classList.remove('vt-width'))
}
let widthFollow = null
function followWidth(width) {
  if (!widthFollow) {
    const timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) }
    const shown = document.documentElement.dataset.width || widthTier(window.innerWidth)
    widthFollow = widthFollower(shown, widthTier, applyWidthTier, WIDTH_SETTLE_MS, timers)
  }
  widthFollow(width)
}
window.addEventListener('resize', () => followWidth(window.innerWidth))
// Capture also sees the scroll of an inner scroller (a dialog, a list); the menu's own scroll is left alone.
window.addEventListener(
  'scroll',
  (e) => {
    if (menu.el && !menu.el.contains(e.target)) placeFloat()
  },
  { passive: true, capture: true },
)

// What one directory does: start it, its short commands, its desktop app, its folder, model, tuning, Health.
function dirCopies(a) {
  const run = 'sideby run ' + a.ref
  return [
    { icon: 'terminal', label: t('menu.copyRun'), hint: run, run: () => copyText(run) },
    ...(a.aliases || [])
      .slice(0, 2)
      .map((x) => ({ icon: 'terminal', label: t('menu.copyAlias'), hint: x, run: () => copyText(x) })),
    a.dir ? { icon: 'folder', label: t('menu.copyDir'), hint: a.dir, run: () => copyText(a.dir) } : null,
  ]
}
function deskItem(a) {
  return a.desktopApp?.installed && a.kind !== 'api' && !BOOT.readOnly
    ? {
        icon: 'monitor',
        label: t(a.desktopApp.running ? 'desk.show' : 'desk.open', { app: a.desktopApp.app }),
        disabled: Boolean(ui.desktopRef),
        run: () => openDesktop(a),
      }
    : null
}
function dirItems(a) {
  return [...dirCopies(a), deskItem(a)]
}
function dirTools(a) {
  return [
    a.modelInfo?.settable ? { icon: 'terminal', label: t('menu.model'), run: () => openModel(a) } : null,
    family(a.family).tuning ? { icon: 'check', label: t('menu.tune'), run: () => openTune(a) } : null,
    settingsItem(a),
    {
      icon: 'check',
      label: t('menu.check'),
      disabled: S.checking || S.fixing || Boolean(ui.checkingRef),
      run: () => checkAccount(a.ref),
    },
  ]
}
// The directory's own Host settings file, opened in the user's editor (spec §3.30); it starts a program, so a
// read-only Panel has no such item.
function settingsItem(a) {
  const file = family(a.family).settingsFile
  if (!file || !a.dir || BOOT.readOnly) return null
  return {
    icon: 'file',
    label: t('menu.editSettings', { file }),
    hint: a.dir + '/' + file,
    run: () => editSettings(a, file),
  }
}
// In a Portal that opens files itself (createPanelHandler's open bridge), the server only says where the real file
// is and the Portal opens it with the app chosen there, and says so; otherwise the server opens it (config editor).
async function editSettings(a, file) {
  try {
    const bridged = openBridged(BOOT, window)
    const r = await api(
      '/api/account/edit-settings',
      bridged ? { account: a.ref, open: false } : { account: a.ref },
    )
    if (bridged) {
      if (!openBridge(BOOT, r.realPath, window)) throw new Error(t('edit.noPath'))
    } else
      toast(
        t(r.editor && r.editor !== 'system' ? 'edit.openedWith' : 'edit.opened', {
          ref: a.ref,
          file,
          app: editorName(r.editor),
        }),
      )
    if (r.sharedWith?.length)
      toast(t('edit.shared', { names: r.sharedWith.map(refName).join(', ') }), {
        kind: 'info',
        duration: 8000,
      })
  } catch (e) {
    toast(t('edit.failed', { ref: a.ref, file, msg: e.message }), { kind: 'fail' })
  }
}
// config editor (spec §3.30): the choices of the Settings row, in the order of EDITORS.
const EDITOR_CHOICES = [
  ['system', ''],
  ['cursor', 'Cursor'],
  ['vscode', 'VS Code'],
  ['windsurf', 'Windsurf'],
  ['zed', 'Zed'],
]
function editorName(id) {
  const c = EDITOR_CHOICES.find((x) => x[0] === id)
  return c?.[1] ? c[1] : t('set.editor.system')
}
let editorSaving = null
function editorNow() {
  return editorSaving || S.state?.editor || 'system'
}
async function setEditor(v) {
  if (v === editorNow()) return
  editorSaving = v
  refreshSettings()
  try {
    const r = await api('/api/editor', { editor: v })
    if (S.state) S.state.editor = r.editor
    toast(t('set.editor.saved', { app: editorName(r.editor) }))
  } catch (e) {
    toast(t('set.saveFailed', { msg: e.message }), { kind: 'fail' })
  }
  editorSaving = null
  refreshSettings()
}
// The Settings row. In a Portal that opens files itself, the Portal's own choice opens them here, so the row says so.
function editorRow() {
  const label = t('set.editor')
  const cur = editorNow()
  return h(
    'div',
    { class: 'set-row set-stack' },
    h(
      'div',
      { class: 'set-text' },
      h('span', { class: 'set-label' }, label),
      h(
        'span',
        { class: 'set-hint' },
        t(openBridged(BOOT, window) ? 'set.editor.portal' : 'set.editor.hint'),
      ),
    ),
    h(
      'div',
      { class: 'seg', role: 'group', 'aria-label': label },
      EDITOR_CHOICES.map(([v, text]) =>
        h(
          'button',
          {
            class: 'seg-btn',
            type: 'button',
            'aria-pressed': String(v === cur),
            disabled: Boolean(editorSaving),
            onclick: () => setEditor(v),
          },
          text || t('set.editor.system'),
        ),
      ),
    ),
  )
}
// What the login does, whichever directory: the browser, signing in, the email, a new account like it.
function loginItems(a) {
  return [
    browserFor(a)
      ? {
          icon: 'globe',
          label: t('br.open'),
          disabled: Boolean(ui.browserRef),
          run: () => openBrowserDialog(a),
        }
      : null,
    a.kind !== 'api' && !BOOT.readOnly
      ? {
          icon: 'terminal',
          label: t(a.login === 'logged-in' ? 'menu.signInAgain' : 'menu.signIn'),
          run: () => signIn(a),
        }
      : null,
    a.kind !== 'api'
      ? {
          icon: 'key',
          label: t('menu.copyLogin'),
          hint: 'sideby login ' + a.ref,
          run: () => copyText('sideby login ' + a.ref),
        }
      : null,
    keyable(a) ? { icon: 'key', label: t('menu.enterKey'), run: () => openKey(a) } : null,
    a.identity?.email
      ? {
          icon: 'mail',
          label: t('menu.copyEmail'),
          hint: emailText(a.identity.email),
          run: () => copyText(a.identity.email),
        }
      : null,
  ]
}
// A Main-only Family (ADR-0047) has no other Account to create.
function aliasItem(a) {
  return BOOT.readOnly
    ? null
    : { icon: 'terminal', label: t('menu.setAlias'), hint: (a.aliases || [])[0], run: () => openAlias(a) }
}
function likeItem(a) {
  return BOOT.readOnly || family(a.family).mainOnly
    ? null
    : {
        icon: 'userPlus',
        label: t('menu.like'),
        run: () => openCreate({ family: a.family, api: a.kind === 'api' }),
      }
}
// Grouped by what the user wants to do: open, copy, manage. A Same Login row (ADR-0026) passes its other
// directories: the menu is the one of the directory the row is named after, and each other directory is one item
// that opens its own actions in the same menu, so the shared actions appear once.
function accountMenu(a, anchor, others = undefined) {
  const [browser, signInItem, login, key, email] = loginItems(a)
  const opens = [deskItem(a), browser].filter(Boolean)
  // Up to six copy commands: past two they fold into "Copy…", which opens them in the same menu, with "Back".
  // The start command stays one click away (a phone has it only here); the other copies fold when there are many.
  const [run, ...more] = [...dirCopies(a), login, email].filter(Boolean)
  const back = { icon: 'chevronLeft', label: t('menu.back'), back: true, sub: null, from: null }
  const fold =
    more.length > 2
      ? {
          icon: 'copy',
          label: t('menu.copyMore'),
          hint: String(more.length),
          sub: [back, '-', { header: t('menu.groupCopy') }, ...more],
        }
      : null
  back.from = fold
  const dirs = (others || []).map((m) => {
    const up = { icon: 'chevronLeft', label: t('menu.back'), back: true, sub: null, from: null }
    const rm = removeItem(m)
    const item = {
      icon: 'folder',
      label: m.name,
      hint: (m.aliases || [])[0],
      sub: [
        up,
        '-',
        { header: m.name + ((m.aliases || []).length ? ' · ' + m.aliases[0] : '') },
        ...dirItems(m),
        ...dirTools(m),
        rm ? '-' : null,
        mergeItem(m),
        rm,
      ],
    }
    up.from = item
    return { up, item }
  })
  const rm = removeItem(a)
  const items = [
    pinItem(a),
    ...hideItems(a),
    ...disableItems(a),
    opens.length ? '-' : null,
    opens.length ? { header: t('menu.groupOpen') } : null,
    ...opens,
    '-',
    { header: t('menu.groupCopy') },
    run,
    ...(fold ? [fold] : more),
    '-',
    { header: t('menu.groupManage') },
    refreshQuotaItem(a),
    resetItem(a),
    signInItem,
    key,
    aliasItem(a),
    ...dirTools(a),
    likeItem(a),
    rm ? '-' : null,
    mergeItem(a),
    rm,
    ...(dirs.length ? ['-', { header: t('menu.groupOtherDirs') }, ...dirs.map((d) => d.item)] : []),
  ]
  back.sub = items
  for (const d of dirs) d.up.sub = items
  openMenu(
    anchor,
    items,
    others
      ? t('login.label', { names: [a, ...others].map((m) => m.name).join(', ') })
      : t('menu.label', { ref: a.ref }),
  )
}
function loginMenu(ms, anchor) {
  accountMenu(ms[0], anchor, ms.slice(1))
}
function loginMoreButton(ms) {
  const b = h(
    'button',
    {
      class: 'icon-btn more',
      type: 'button',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      'aria-label': t('login.label', { names: ms.map((m) => m.name).join(', ') }),
      'data-tip': t('menu.title'),
    },
    icon('more'),
  )
  b.addEventListener('click', () => {
    if (menu.anchor === b) closeMenu()
    else loginMenu(ms, b)
  })
  return b
}
// Next to the terminal button: open this account's desktop app (spec §3.20), or bring it to the front when it runs.
// A Same Login row is one login, so one click is enough: it brings forward a window that already runs, or opens the
// directory the row is named after.
function deskButton(a, ms = undefined) {
  const can = (ms || [a]).filter((m) => deskItem(m))
  if (!can.length) return null
  const m = can.find((x) => x.desktopApp.running) || can[0]
  const d = m.desktopApp
  const text = t(d.running ? 'desk.showHint' : 'desk.openHint', { app: d.app, ref: m.ref })
  return h(
    'button',
    {
      class: 'icon-btn row-run row-desk' + (d.running ? ' is-open' : ''),
      type: 'button',
      disabled: Boolean(ui.desktopRef),
      'aria-label': text,
      'data-tip': text,
      onclick: (e) => {
        e.stopPropagation()
        openDesktop(m)
      },
    },
    can.some((x) => ui.desktopRef === x.ref) ? spinner() : icon('monitor'),
  )
}
// The most used action, on the row itself: copy the command that starts this account (its short command when it
// has one, which is shorter to type).
function runButton(a) {
  const cmd = (a.aliases || [])[0] || 'sideby run ' + a.ref
  // Without its tool the command would not start: the button says so and points at installing it instead.
  if (a.hostInstalled === false) {
    const why = t('row.installFirst', { host: famTitle(a) })
    return h(
      'button',
      {
        class: 'icon-btn row-run is-off',
        type: 'button',
        'aria-disabled': 'true',
        'aria-label': why,
        'data-tip': why,
        onclick: (e) => {
          e.stopPropagation()
          toast(why, { kind: 'info' })
        },
      },
      icon('terminal'),
    )
  }
  const text = t('row.copyRun', { cmd })
  const done = ui.copied === a.ref
  // A copy shows a tick on the button for a moment, where the eye already is; it lives in ui, so a refresh keeps it.
  return h(
    'button',
    {
      class: 'icon-btn row-run' + (done ? ' is-done' : ''),
      type: 'button',
      'aria-label': text,
      'data-tip': text,
      onclick: (e) => {
        e.stopPropagation()
        copyText(cmd)
        clearTimeout(ui.copiedTimer)
        ui.copied = a.ref
        renderAccounts()
        ui.copiedTimer = setTimeout(() => {
          ui.copied = null
          renderAccounts()
        }, 1200)
      },
    },
    icon(done ? 'tick' : 'terminal'),
  )
}

// A pinned row (spec §3.25, §3.27) says so with a small muted pin right before its name, and nothing at its end;
// pinning and unpinning are in the row's menu and in the arrange mode.
function pinMark(a) {
  return isPinned(a)
    ? h(
        'span',
        { class: 'pin-mark', role: 'img', title: t('pin.mark'), 'aria-label': t('pin.mark') },
        icon('pin'),
      )
    : null
}
// Before the name (spec §3.27, 2026-10-18): a pinned row always shows its pin, and a click unpins it; any other
// row shows a fainter pin in the same place on hover or keyboard focus, and a click pins it. The slot keeps its
// width when empty, so the name never moves. A read-only Panel shows only the mark.
function pinSlot(a) {
  if (BOOT.readOnly) return pinMark(a)
  const on = isPinned(a)
  const label = t(on ? 'pin.unpin' : 'pin.pin')
  return h(
    'button',
    {
      class: 'pin-slot' + (on ? ' is-on' : ''),
      type: 'button',
      'aria-label': label,
      title: label,
      onclick: (e) => {
        e.stopPropagation()
        togglePin(a)
      },
    },
    icon('pin'),
  )
}
function pinItem(a) {
  if (BOOT.readOnly) return null
  const on = isPinned(a)
  const full = !on && pinnedUnits(a.family) >= PIN_MAX
  return {
    icon: 'pin',
    label: full ? t('pin.full', { n: PIN_MAX }) : t(on ? 'pin.unpin' : 'pin.pin'),
    disabled: full,
    run: () => togglePin(a),
  }
}
function moreButton(a) {
  const b = h(
    'button',
    {
      class: 'icon-btn more',
      type: 'button',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      'aria-label': t('menu.label', { ref: a.ref }),
      'data-tip': t('menu.title'),
    },
    icon('more'),
  )
  b.addEventListener('click', () => {
    if (menu.anchor === b) closeMenu()
    else accountMenu(a, b)
  })
  return b
}

// Health comes from the Doctor history, which keeps the latest result per Account: an Account that was
// never checked shows "Not checked", never "Healthy".
function entries() {
  const hist = S.history
  return hist
    ? Object.keys(hist.general)
        .map((k) => hist.general[k])
        .concat(Object.keys(hist.accounts).map((k) => hist.accounts[k]))
    : []
}
function findingsNow() {
  const list = entries()
  return list.length ? [].concat(...list.map((e) => e.findings)) : null
}
function lastCheckAt() {
  const times = entries()
    .map((e) => e.at)
    .sort()
  return times.length ? times[times.length - 1] : null
}
function healthOf(ref) {
  const e = S.history?.accounts[ref]
  if (!e) return null
  let fail = 0,
    warn = 0
  for (const f of e.findings) {
    if (f.level === 'fail') fail++
    else if (f.level === 'warn') warn++
  }
  return { fail, warn }
}
function reasonsOf(a, now) {
  return attentionReasons(a, healthOf(a.ref), now, WARN, LONG.warn)
}
// One line on why an Account needs a look, such as "7d at 62% (warns from 60%)".
function whyOf(a, now) {
  const m = attentionWhy(a, healthOf(a.ref), now, WARN, LONG.warn)
  if (m && m.key === 'why.not-installed' && family(a.family).brokenBin) return t('why.broken')
  return m
    ? t(m.key, m.vars?.label ? Object.assign({}, m.vars, { label: winTitle(m.vars.label) }) : m.vars)
    : ''
}
function setupFor(fam) {
  return S.state?.quotaSetups.find((s) => s.family === fam)
}

function renderUpdated() {
  const busy = S.loading && !S.silent
  const every = Math.round((S.fastUntil > Date.now() ? FAST_MS : AUTO_MS) / 1000)
  // While Quota files are watched (spec §3.45), new numbers come as they land, not on the next round.
  const live = chg.watching && every === AUTO_MS / 1000
  const text =
    S.loading && !S.state
      ? t('top.loading')
      : busy
        ? t('top.refreshing')
        : S.loadedAt
          ? t(live ? 'top.updatedLive' : 'top.updated', { ago: agoShort(Date.now() - S.loadedAt), s: every })
          : ''
  const el = $('updated')
  if (el.textContent !== text) el.textContent = text
  // A dot says whether the numbers are live: green while they refresh on their own, amber when they stopped.
  const stale = conn.lost || Boolean(S.loadError)
  el.classList.toggle('is-live', Boolean(S.loadedAt) && !stale)
  el.classList.toggle('is-stale', Boolean(S.loadedAt) && stale)
  el.title = !S.loadedAt
    ? ''
    : (stale ? t('top.stale') + ' ' : '') +
      t(live ? 'top.updatedTitleLive' : 'top.updatedTitle', {
        at: clock(new Date(S.loadedAt).toISOString()),
        s: every,
      })
}
function renderTop() {
  renderUpdated()
  renderSettingsButton()
  renderUpdateButton()
  renderUaBadge()
  const u = updState()
  $('foot-text').textContent = t(u && !u.checksOff ? 'foot.textChecks' : 'foot.text')
  // A background refresh keeps the button still; only one the viewer asked for spins it.
  const busy = S.loading && !S.silent
  const refresh = $('refresh')
  if (refresh instanceof HTMLButtonElement) refresh.disabled = busy
  refresh.classList.toggle('is-spinning', busy)
  if (busy) refresh.setAttribute('aria-busy', 'true')
  else refresh.removeAttribute('aria-busy')
}
function renderStatic() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.getAttribute('data-i18n'))
  $('refresh').setAttribute('aria-label', t('top.refresh'))
  $('ask-ai').setAttribute('aria-label', t('ask.button'))
  $('search-btn').setAttribute('aria-label', t('pal.button') + ' (' + palKey() + ')')
  $('search-kbd').textContent = palKey()
  $('cmds-btn').setAttribute('aria-label', t('cmds.button') + ' (?)')
  const repo = $('repo')
  for (const k of ['aria-label', 'title']) repo.setAttribute(k, t('top.repo'))
  if (/^https:\/\/github\.com\//.test(BOOT.repoUrl || '') && repo instanceof HTMLAnchorElement) {
    repo.href = BOOT.repoUrl
    repo.hidden = false
  }
  renderSettingsButton()
}
function applyTheme() {
  if (BOOT.colorScheme !== 'auto') return
  const theme = viewPrefs().theme
  if (theme === 'system') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.setAttribute('data-theme', theme)
}
function stat(label, value, sub, extra = undefined, opts = undefined) {
  const kids = [
    h(
      'div',
      { class: 'stat-text' },
      h('div', { class: 'stat-label' }, label),
      h('div', { class: 'stat-value' }, value),
      h('div', { class: 'stat-sub' }, sub),
    ),
    extra,
  ]
  if (opts?.onclick)
    return h(
      'button',
      {
        class: 'stat stat-btn' + (opts.cls ? ' ' + opts.cls : ''),
        type: 'button',
        'aria-pressed': opts.pressed === undefined ? null : String(Boolean(opts.pressed)),
        'aria-label': t('stat.btnLabel', { label, value, sub, action: opts.title || '' }),
        title: opts.title,
        onclick: opts.onclick,
      },
      kids,
    )
  return h('div', { class: 'stat' + (opts?.cls ? ' ' + opts.cls : ''), title: opts?.title || null }, kids)
}
function spark(daily, cls = undefined) {
  if (!Array.isArray(daily) || !daily.length) return null
  const max = Math.max(0, ...daily.map((d) => Number(d.totalTokens) || 0))
  return h(
    'span',
    {
      class: 'spark' + (cls ? ' ' + cls : ''),
      role: 'img',
      'aria-label': t('usage.sparkLabel', { n: daily.length }),
    },
    daily.map((d, i) => {
      const v = Number(d.totalTokens) || 0
      const date = new Date(d.date + 'T12:00:00')
      const day = Number.isFinite(date.getTime())
        ? dateIn(date, { weekday: 'short', month: 'numeric', day: 'numeric' })
        : d.date
      // Every day keeps its slot; an empty day shows only a short stub on the baseline, so it reads as a gap in time.
      return h(
        'i',
        {
          class: (i === daily.length - 1 ? 'today' : '') + (v ? '' : ' zero') || null,
          title: day + colon() + tokens(v),
        },
        h('b', { css: { height: v && max ? Math.max(10, Math.round((v / max) * 100)) + '%' : null } }),
      )
    }),
  )
}
function renderSummary() {
  const box = $('summary')
  if (!S.state) {
    if (S.loadError) box.hidden = true
    return
  }
  // Hidden Accounts (spec §3.25) stay out of the counts and the attention card; the list's last line counts them.
  const list = visibleAccounts()
  // Another page keeps it hidden: a refresh while there must not push that page down (renderPageChrome shows it).
  box.hidden = !list.length || curPage !== 'accounts'
  box.removeAttribute('aria-busy')
  if (!list.length) return
  const now = Date.now()
  const famCount = new Set(list.map((a) => a.family)).size
  const apiCount = list.filter((a) => a.kind === 'api').length
  const counts = {}
  let need = 0
  for (const a of list) {
    const rs = reasonsOf(a, now)
    if (rs.length) need++
    for (const r of rs) counts[r] = (counts[r] || 0) + 1
  }
  const order = [
    'error',
    'health-fail',
    'signed-out',
    'login-expired',
    'not-installed',
    'quota-high',
    'health-warn',
  ]
  // Who needs a look, by name: counting reasons beside a count of accounts made numbers that did not add up. One name
  // and a count, as two names did not fit the card.
  const needing = list.filter((a) => reasonsOf(a, now).length)
  const needSub = need
    ? t(needing.length > 1 ? 'stat.needWhoMore' : 'stat.needWho', {
        names: needing[0].ref,
        n: needing.length - 1,
      })
    : t('stat.allClear')
  const needTitle = need
    ? order
        .filter((r) => counts[r])
        .map((r) => tn('need.' + r, counts[r]))
        .join(' · ')
    : null
  const usages = list.filter((a) => a.usage && a.usage.status === 'ok')
  const total = usages.reduce((s, a) => s + (Number(a.usage.totalTokens) || 0), 0)
  const sessions = usages.reduce((s, a) => s + (Number(a.usage.sessions) || 0), 0)
  const daily = mergeDaily(usages.map((a) => a.usage.daily)).slice(-BOOT.usageDays)
  const nr = nextReset(list, now)
  patch(box, [
    pickNowStat(list, now),
    stat(
      t('stat.accounts'),
      String(list.length),
      dots([tn('stat.families', famCount), apiCount ? tn('stat.api', apiCount) : null]),
    ),
    need
      ? stat(
          t('stat.attention'),
          String(need),
          needSub,
          h('span', { class: 'stat-act' }, t(ui.attention ? 'stat.attentionOff' : 'stat.attentionOn')),
          {
            cls: 'stat-warn',
            pressed: ui.attention,
            title: [needTitle, t(ui.attention ? 'stat.attentionOff' : 'stat.attentionOn')].join('\n'),
            onclick: () => {
              ui.attention = !ui.attention
              renderSummary()
              renderAccounts()
            },
          },
        )
      : stat(t('stat.attention'), '0', needSub, null, { cls: 'stat-ok' }),
    stat(
      t('stat.tokens', { n: BOOT.usageDays }),
      tokens(total),
      tn('stat.sessions', sessions),
      spark(daily, 'spark-lg'),
    ),
    stat(
      h('span', { class: 'label-tip' }, t('stat.nextReset'), tip('age')),
      nr ? t('time.in', { d: formatDuration(nr.at - now, lang) }) : '—',
      nr
        ? dots([
            h('span', { class: 'mono' }, nr.ref),
            winTitle(nr.label),
            clock(new Date(nr.at).toISOString()),
          ])
        : t('stat.noQuota'),
    ),
  ])
}

// "Best to use now" (spec §3.45): the account sideby next would pick in one tool, the quota it has left, and one click
// that starts it. One value line and one line under it in every state, so the card keeps its size as answers change.
function pickNowStat(list, now) {
  const pn = S.state.pickNow || {}
  const shownFams = new Set(list.map((a) => a.family))
  const choice = pickNowChoice(
    pn,
    familyOrder().filter((f) => shownFams.has(f)),
    prefs.family || '',
  )
  const card = (label, value, sub, extra = undefined, opts = undefined) =>
    stat(
      label,
      value,
      sub,
      extra,
      Object.assign({ cls: 'stat-pick' }, opts, {
        cls: 'stat-pick' + (opts?.cls ? ' ' + opts.cls : ''),
      }),
    )
  if (!choice) {
    const reading = list.some((a) => a.kind === 'subscription' && (a.pending || a.usagePending))
    return card(
      t('stat.pickNow'),
      '—',
      t(reading ? 'stat.pickReading' : prefs.family ? 'stat.pickNoSourceOne' : 'stat.pickNoSource'),
    )
  }
  const fam = choice.family
  const e = pn[fam]
  const subs = list.filter((a) => a.family === fam && a.kind === 'subscription')
  const label =
    [...shownFams].filter((f) => typeof f === 'string' && pn[f]).length > 1
      ? t('stat.pickNowIn', { title: family(fam).title })
      : t('stat.pickNow')
  const shownName = (ref) => {
    const a = S.state.accounts.find((x) => x.ref === ref)
    return a?.aliases?.[0] || ref
  }
  // Why a tool has no pick, in a few words: "All used up · claude:main is back in 1h 35m".
  const noPick = (x) =>
    x.why === 'used-up'
      ? t('stat.pickUsedUp') +
        ' · ' +
        (x.earliestReset
          ? t('stat.pickBack', {
              ref: shownName(x.earliestReset.ref),
              when: t('time.in', {
                d: formatDuration(Math.max(0, Date.parse(x.earliestReset.at) - now), lang),
              }),
            })
          : t('stat.pickWait'))
      : t(x.why === 'no-quota' ? 'stat.pickNoQuota' : 'stat.pickSignIn')
  const others = choice.others.length
    ? t('stat.pickOthers', { list: '' }) +
      '\n' +
      choice.others
        .map((f) => family(f).title + colon() + (pn[f].pick ? shownName(pn[f].pick) : noPick(pn[f])))
        .join('\n')
    : null
  if (!e.pick) {
    if (e.why === 'used-up') {
      const back = e.earliestReset
        ? t('stat.pickBack', {
            ref: shownName(e.earliestReset.ref),
            when: t('time.in', {
              d: formatDuration(Math.max(0, Date.parse(e.earliestReset.at) - now), lang),
            }),
          })
        : t('stat.pickWait')
      return card(label, t('stat.pickUsedUp'), back, null, {
        cls: 'stat-warn',
        title:
          [e.earliestReset ? clock(e.earliestReset.at) : null, others].filter(Boolean).join('\n') || null,
      })
    }
    return card(label, '—', t(e.why === 'no-quota' ? 'stat.pickNoQuota' : 'stat.pickSignIn'), null, {
      title:
        [e.why === 'no-quota' ? t('stat.pickNoQuotaTip') : null, others].filter(Boolean).join('\n') || null,
    })
  }
  const a = S.state.accounts.find((x) => x.ref === e.pick)
  const left = pickLeft(a, now)
  const sub =
    e.reason === 'unknown'
      ? t('stat.pickNoData')
      : e.reason === 'tight'
        ? t('stat.pickTight') + ' · ' + left
        : left
  const keys = {
    expiring: 'acct.nextWhyExpiring',
    room: 'acct.nextWhyRoom',
    tight: 'acct.nextWhyTight',
    unknown: 'acct.nextWhyUnknown',
  }
  const why =
    subs.length > 1
      ? t(keys[e.reason] || 'acct.nextWhy', { title: family(fam).title })
      : t('stat.pickOnly', { title: family(fam).title })
  const act = BOOT.readOnly ? t('stat.pickCopyTip', { family: fam }) : t('stat.pickStartTip')
  // A short command on the card: the account's full name heads the hover text.
  const title = [
    shownName(e.pick) !== e.pick ? e.pick : null,
    why,
    e.running ? tn('acct.nextRunning', e.running) : null,
    others,
    act,
  ]
    .filter(Boolean)
    .join('\n')
  return card(
    label,
    shownName(e.pick),
    sub,
    h(
      'span',
      { class: 'stat-act' },
      icon(BOOT.readOnly ? 'copy' : 'terminal'),
      t(BOOT.readOnly ? 'stat.pickCopy' : 'stat.pickStart'),
    ),
    {
      cls: 'stat-acct' + (e.reason === 'tight' ? ' stat-warn' : ''),
      title,
      onclick: () => (BOOT.readOnly ? copyText('sideby next ' + fam) : startPick(null, fam)),
    },
  )
}
// The quota an account has left in each counted window, shortest first: "5-hour 72% left · Weekly 40% left".
function pickLeft(a, now) {
  const q = a?.quota
  if (q?.status !== 'ok') return t('stat.pickNoData')
  const grp = family(a.family).pickGroup
  const want = grp ? grp.trim().toLowerCase() : null
  const wins = (q.windows || [])
    .filter((w) =>
      want
        ? String(w.name || '')
            .trim()
            .toLowerCase() === want
        : !w.name,
    )
    .slice()
    .sort((x, y) => (Number(x.windowMinutes) || 0) - (Number(y.windowMinutes) || 0))
  if (!wins.length) return t('stat.pickNoData')
  return wins
    .map((w) =>
      passedWindow(w, q.observedAt, now)
        ? t('stat.pickReset', { w: winShort(w.label) })
        : t('stat.pickLeft', {
            w: winShort(w.label),
            n: String(Math.max(0, 100 - Math.round(Number(w.usedPercent) || 0))),
          }),
    )
    .join(' · ')
}

const tb = { search: null, family: null, sort: null }
function seg(label, options, value, onPick) {
  const btns = options.map((o) =>
    h(
      'button',
      {
        class: 'seg-btn',
        type: 'button',
        'aria-pressed': String(o[0] === value),
        title: o[2] || null,
        'aria-label': o[2] || t('tb.segLabel', { group: label, option: o[1] }),
        onclick: () => {
          for (const b of btns) b.setAttribute('aria-pressed', String(b === btn(o[0])))
          onPick(o[0])
        },
      },
      o[1],
    ),
  )
  const btn = (v) => btns[options.findIndex((o) => o[0] === v)]
  return h('div', { class: 'seg', role: 'group', 'aria-label': label }, btns)
}
function buildToolbar() {
  const hadFocus = tb.search && document.activeElement === tb.search
  tb.search = h('input', {
    type: 'search',
    id: 'q',
    class: 'search-input',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': t('tb.search'),
    placeholder: t('tb.searchPh'),
    'aria-keyshortcuts': '/ Meta+F Control+F',
  })
  tb.search.value = ui.query
  tb.search.addEventListener('input', () => {
    ui.query = tb.search.value
    renderAccounts()
  })
  tb.search.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    if (tb.search.value) {
      tb.search.value = ''
      ui.query = ''
      renderAccounts()
    } else tb.search.blur()
  })
  tb.family = selectMenu({ class: 'tb-select', 'aria-label': t('tb.family') })
  tb.family.addEventListener('change', () => {
    prefs.family = tb.family.value
    savePrefs()
    renderAccounts()
  })
  // "Arrange order and pins…" is an action under the sorts, not a sort: it opens the arrange mode (spec §3.25), and
  // the sort then reads "My order".
  tb.sort = selectMenu(
    { class: 'tb-select', 'aria-label': t('tb.sort'), onaction: startArrange },
    sortOptions(),
  )
  tb.sort.addEventListener('change', () => {
    const v = tb.sort.value
    // "My order" before any order of one's own would show nothing new: it opens the arrange mode instead.
    if (v === 'manual' && !ordered() && !BOOT.readOnly) {
      startArrange()
      return
    }
    if (ui.arrange) endArrange()
    prefs.sort = v
    savePrefs()
    renderAccounts()
  })
  const display = h(
    'button',
    {
      class: 'btn tb-display',
      type: 'button',
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      title: t('tb.display'),
    },
    icon('sliders'),
    h('span', null, t('tb.display')),
  )
  display.addEventListener('click', () =>
    openPopover(display, 'display', t('tb.display'), displayPanel, 'end'),
  )
  const create = BOOT.readOnly
    ? null
    : h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          'aria-label': t('tb.new'),
          title: t('tb.new'),
          onclick: () => openCreate(null),
        },
        icon('plus'),
        h('span', null, t('tb.new')),
      )
  setKids($('toolbar'), [
    h(
      'label',
      { class: 'search' },
      icon('search', 'search-ic'),
      tb.search,
      h('kbd', { class: 'kbd', 'aria-hidden': 'true' }, '/'),
    ),
    h('div', { class: 'tools' }, tb.family, tb.sort, display),
    create,
  ])
  renderFamilyFilter()
  if (hadFocus) tb.search.focus()
}
// The sort menu's items (page-logic.ts, sortMenu): redrawn with the list, so "Not set" follows the saved order.
function sortOptions() {
  const items = sortMenu(CHOICES.sort, prefs.sort, ordered(), BOOT.readOnly)
  const choices = items
    .filter((e) => e.kind === 'choice')
    .map((e) =>
      h(
        'option',
        {
          value: e.value,
          selected: e.checked ? '' : undefined,
          'data-meta': e.meta ? t(e.meta) : undefined,
          'data-button': t('sort.button', { choice: t(e.key) }),
        },
        t(e.key),
      ),
    )
  const label = items.find((e) => e.kind === 'label')
  const action = items.find((e) => e.kind === 'action')
  return [h('optgroup', { label: t(label.key) }, choices)].concat(
    action
      ? [h('hr'), h('option', { value: action.value, 'data-action': '', 'data-icon': 'grip' }, t(action.key))]
      : [],
  )
}
// "Display": the view settings people change rarely, one popover instead of three buttons in the toolbar.
// "Hide emails" shows once any account has one.
function displayPanel() {
  const redo = () => {
    savePrefs()
    renderAccounts()
    refreshPopover('display')
  }
  const emails = S.state?.accounts.some((a) => a.identity?.email)
  return h(
    'div',
    { class: 'display-panel' },
    fm(
      'quota',
      h(
        'div',
        { class: 'dp-row' },
        h('span', { class: 'dp-label' }, t('tb.quota')),
        seg(
          t('tb.quota'),
          [
            ['used', t('tb.used')],
            ['left', t('tb.left')],
          ],
          prefs.quota,
          (v) => {
            prefs.quota = v
            redo()
          },
        ),
      ),
    ),
    fm(
      'view',
      h(
        'div',
        { class: 'dp-row' },
        h('span', { class: 'dp-label' }, t('tb.view')),
        seg(
          t('tb.view'),
          [
            ['list', [icon('list'), h('span', null, t('tb.list'))], t('tb.list')],
            ['cards', [icon('grid'), h('span', null, t('tb.cards'))], t('tb.cards')],
          ],
          prefs.view,
          (v) => {
            prefs.view = v
            ui.fade = true
            redo()
          },
        ),
      ),
    ),
    emails
      ? fm(
          'emails',
          h(
            'label',
            { class: 'dp-row dp-check' },
            h('input', {
              type: 'checkbox',
              checked: prefs.hideEmail,
              onchange: (e) => {
                prefs.hideEmail = e.target.checked
                redo()
              },
            }),
            h('span', null, t('tb.hideEmails')),
          ),
        )
      : null,
    hiddenCount()
      ? fm(
          'hidden',
          h(
            'label',
            { class: 'dp-row dp-check' },
            h('input', {
              type: 'checkbox',
              checked: Boolean(ui.showHidden),
              onchange: (e) => {
                ui.showHidden = e.target.checked
                renderFamilyFilter()
                renderAccounts()
                refreshPopover('display')
              },
            }),
            h('span', null, t('hide.showInView', { n: hiddenCount() })),
          ),
        )
      : null,
  )
}
function hiddenCount() {
  return S.state ? S.state.accounts.filter((a) => !isDisabled(a) && isHidden(a)).length : 0
}
function renderFamilyFilter() {
  if (!tb.family) return
  const list = S.state ? listedAccounts() : []
  const fams = S.state ? S.state.families.filter((f) => list.some((a) => a.family === f.id)) : []
  tb.family.replaceChildren(
    h('option', { value: '' }, t('tb.allFamilies')),
    ...fams.map((f) =>
      h('option', { value: f.id }, f.title + ' (' + list.filter((a) => a.family === f.id).length + ')'),
    ),
  )
  if (prefs.family && S.state && !fams.some((f) => f.id === prefs.family)) prefs.family = ''
  tb.family.value = prefs.family
  tb.family.hidden = fams.length < 2 && !prefs.family
}
document.addEventListener('keydown', (e) => {
  if (dlg.el?.open) return
  const el = e.target
  const typing =
    el instanceof HTMLElement &&
    (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
  const find = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === 'f' || e.key === 'F')
  if (
    (find || (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey)) &&
    tb.search &&
    S.state?.accounts.length
  ) {
    e.preventDefault()
    tb.search.focus()
    tb.search.select()
  }
})

// One column per Quota window label. 5h and 7d always have one, so rows of every group line up under the same
// header; a label only some account reports (such as 60m) adds a column, at most three in all.
const KNOWN_WINDOWS = { '5h': 300, '7d': 10080 }
// A window's column: the models it covers when it covers only some (Cursor's "Other models"), else its length.
function winKey(w) {
  return w.name || w.label
}
// The words for a window in labels (5-hour, weekly) instead of 5h and 7d; other labels as they are.
function winTitle(k) {
  return k === '5h' || k === '7d' ? t('win.' + k) : k
}
function winShort(k) {
  return k === '5h' || k === '7d' ? t('win.' + k + '.short') : k
}
// One group's columns: the windows its accounts report, shortest first; 5h and 7d when none reports any yet.
function quotaColumns(list) {
  const mins = {}
  for (const a of list)
    if (a.quota && a.quota.status === 'ok')
      for (const w of a.quota.windows || [])
        if (!Object.hasOwn(mins, winKey(w)))
          mins[winKey(w)] = (Number(w.windowMinutes) || 0) + (w.name ? -0.5 : 0)
  if (!Object.keys(mins).length) Object.assign(mins, KNOWN_WINDOWS)
  return Object.keys(mins)
    .sort((x, y) => mins[x] - mins[y])
    .slice(0, 4)
}
// A window's cell: percent and countdown on one line, the bar under them. The label shows where no column
// header does (cards, narrow screens).
// age: this window's own read time and whether its number is old (windowAge, ADR-0073).
function meter(w, now, age, stacked) {
  const stale = age.stale
  const observedAt = age.observedAt
  const st = windowState(w, now, WARN, FAIL, LONG)
  const passed = passedWindow(w, observedAt, now)
  const resetAt = Date.parse(w.resetsAt)
  const unstarted = Number.isFinite(resetAt) && resetAt <= 0
  const left = prefs.quota === 'left'
  const shown = left ? 100 - st.pct : st.pct
  const asOf = [
    Number.isFinite(Date.parse(observedAt))
      ? t('quota.readAt', { at: clock(observedAt), ago: ago(observedAt) })
      : t('quota.readUnknown'),
    age.source ? t('quota.source', { source: age.source }) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  let reset = '?'
  if (passed) reset = t('quota.resetShort')
  else if (unstarted) reset = '—'
  else if (Number.isFinite(resetAt)) reset = t('quota.resetsIn', { d: resetWhen(w.resetsAt, now, lang) })
  let resetTip = t('quota.resetsAt', { at: clock(w.resetsAt) })
  if (passed) resetTip = t('quota.resetNoData', { date: day(passed.since) })
  else if (unstarted) resetTip = t('quota.notStarted')
  const title = [stacked ? winTitle(w.label) : '', resetTip, asOf].filter(Boolean).join(' · ')
  const ariaLabel = t(left ? 'quota.meterLeft' : 'quota.meterUsed', {
    label: winTitle(winKey(w)) + (stacked ? ' · ' + winTitle(w.label) : ''),
  })
  return h(
    'div',
    {
      class: 'meter lvl-' + st.level + (stale || passed ? ' lvl-stale' : '') + (stacked ? ' meter-sub' : ''),
      title,
    },
    h(
      'div',
      { class: 'm-top' },
      stacked
        ? h('span', { class: 'm-win' }, w.label)
        : h(
            'span',
            { class: 'm-label' },
            h('span', { class: 'm-full' }, winTitle(winKey(w))),
            h('span', { class: 'm-short' }, winShort(winKey(w))),
          ),
      h(
        'span',
        { class: 'm-pct' },
        shown + '%',
        h('span', { class: 'm-unit' }, ' ' + t(left ? 'quota.unitLeft' : 'quota.unitUsed')),
        null,
      ),
      h('span', { class: 'm-reset' + (passed ? ' m-passed' : '') }, reset),
    ),
    h(
      'div',
      {
        class: 'bar',
        role: 'meter',
        'aria-label': ariaLabel,
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-valuenow': String(shown),
        'aria-valuetext': t(left ? 'quota.pctLeft' : 'quota.pctUsed', { n: shown }),
      },
      h('span', { css: { width: shown + '%' } }),
    ),
  )
}
// A column whose window this account does not report right now, such as a 5h window that has not started.
function noMeter(label, short) {
  return h(
    'div',
    { class: 'meter meter-none', title: t('quota.missing', { label }) },
    h(
      'div',
      { class: 'm-top' },
      h(
        'span',
        { class: 'm-label' },
        h('span', { class: 'm-full' }, label),
        h('span', { class: 'm-short' }, short || label),
      ),
      h('span', { class: 'm-none', 'aria-label': t('quota.missing', { label }) }, '—'),
    ),
  )
}
function quotaNote(a, q) {
  const setup = setupFor(a.family)
  // One setup turns quota on for every account of the Family, so the switch lives in the group header only.
  // A check that asks the Host (Grok) and is turned off, or failed (spec §3.26): say why and what to do.
  if (q.reason === 'fetch-failed')
    return h(
      'div',
      { class: 'q-note q-off' },
      h('span', { class: 'muted' }, t('quota.fetchFailed')),
      tipRaw(t('quota.fetchFailed'), q.detail || ''),
      askWhy(a, q),
    )
  if (q.reason === 'not-enabled' && checkOf(a.family))
    return h(
      'div',
      { class: 'q-note q-off' },
      h('span', { class: 'muted' }, t('quota.checkOff')),
      tipRaw(t('quota.checkOff'), q.detail || t('quota.checkOffHint')),
    )
  if (q.reason === 'not-enabled') {
    const host = famTitle(a)
    const body =
      setup && setup.plan.status === 'ready' && !BOOT.readOnly
        ? t('tip.quotaOff.body', { host })
        : setup && setup.plan.status === 'blocked'
          ? setup.plan.message
          : t('tip.quotaOff.cli', { host, family: a.family })
    return h(
      'div',
      { class: 'q-note q-off' },
      h('span', { class: 'muted' }, t('quota.off')),
      tipRaw(t('tip.quotaOff.term'), body),
    )
  }
  if (q.reason === 'api-account') return h('div', { class: 'q-note' }, t('quota.api'), tip('api'))
  const text = {
    'no-session': 'quota.noSession',
    'no-source': 'quota.noSource',
    unrecognized: 'quota.unrecognized',
  }[q.reason]
  return h(
    'div',
    { class: 'q-note', title: q.reason === 'no-session' ? t('quota.noSessionHint') : q.detail || null },
    text ? t(text) : t('quota.unavailable', { reason: q.reason }),
    askWhy(a, q),
  )
}
// "Ask AI why" in a quota cell with no data or an error (spec §3.28).
function askWhy(a, q) {
  if (!quotaAskable(q.reason)) return null
  return h(
    'button',
    {
      class: 'link-btn small q-ask',
      type: 'button',
      onclick: (e) => {
        e.stopPropagation()
        openAsk({
          task: 'quota',
          context: {
            account: a.ref,
            family: a.family,
            quotaReason: q.reason + (q.detail ? ': ' + q.detail : ''),
            version: BOOT.version,
          },
        })
      },
    },
    t('ask.quotaWhy'),
  )
}
// The newest session of this login on this computer: the Account's own and its Same Login's (spec §3.31).
function lastUseOf(a) {
  const refs = [a.ref, ...(a.sameLogin || [])]
  const times = (S.state ? S.state.accounts : [])
    .filter((x) => refs.includes(x.ref) && x.usage && x.usage.status === 'ok' && x.usage.lastActivityAt)
    .map((x) => Date.parse(x.usage.lastActivityAt))
    .filter(Number.isFinite)
  return times.length ? new Date(Math.max(...times)).toISOString() : null
}
// A note under the bars that was not there at the last render fades in once; the first paint draws all at rest.
const noteSeen = new Set()
function noteClass(key, cls, present) {
  if (!present) {
    noteSeen.delete(key)
    return cls
  }
  const fresh = !noteSeen.has(key) && S.firstAt && Date.now() - S.firstAt > 1000
  noteSeen.add(key)
  return cls + (fresh ? ' q-new' : '')
}
function quotaBlock(a, now, cols) {
  // Still reading (a slow plugin or Host): say so where its numbers will appear; the page asks again soon.
  if (a.pending)
    return h(
      'div',
      { class: 'quota' },
      h('div', { class: 'q-note' }, spinner(), t('acct.reading', { host: famTitle(a) })),
    )
  const q = a.quota
  if (!q) return h('div', { class: 'quota' }, h('div', { class: 'q-note' }, '—'))
  if (q.status !== 'ok') return h('div', { class: 'quota' }, quotaNote(a, q))
  // Each window by its own read time (ADR-0073); the row says the oldest once, under the bars.
  const lastUse = lastUseOf(a)
  const every = family(a.family).quotaEvery
  const age = quotaAge(q, now, lastUse, every)
  const stale = age.stale
  // Over an hour old but unused here since: the numbers stand, and the hover text says what it cannot see.
  const quiet = !stale && age.quiet
  // Old numbers of a Host that cannot be asked (Claude Code) change only when a session runs in the account.
  const waits = stale && !q.fetchError && !family(a.family).quotaRefresh ? t('quota.staleSession') : null
  const wins = q.windows || []
  // A reading borrowed from another Account of the same login says where it came from (spec §3.21).
  const from = q.from ? t('quota.sharedFrom', { name: refName(q.from), ago: ago(q.observedAt) }) : null
  // Where the numbers came from when the Host was asked (spec §3.26), and why the latest ask failed.
  const via = q.fetched ? t('quota.fetchedFrom', { host: famTitle(a), ago: ago(q.observedAt) }) : null
  const failed = q.fetchError ? t('quota.lastCheckFailed', { why: q.fetchError }) : null
  const title =
    [
      from || via || (stale ? null : t('quota.dataFrom', { ago: ago(q.observedAt) })),
      quiet ? t('quota.quiet') : null,
      failed,
      waits,
    ]
      .filter(Boolean)
      .join('\n') || null
  // The age next to the numbers only once they are older than the Family asks (or old); failed and undated at once.
  const showAge = Boolean(age.showAge && wins.length)
  const asOf = showAge
    ? h(
        'span',
        {
          class: noteClass(a.ref + ':asof', 'q-asof', true),
          title: failed || [t('quota.asOf', { ago: ago(age.observedAt) }), waits].filter(Boolean).join('\n'),
        },
        icon('clock'),
        q.fetchError ? t('quota.fetchFailed') + ' · ' : '',
        t('quota.staleShort', { ago: agoShort(now - Date.parse(age.observedAt)) }),
      )
    : null
  if (!showAge) noteClass(a.ref + ':asof', '', false)
  const resets = limitResetsNote(a, q)
  const resetBtn = resetButton(a, q, now)
  // --qr: this row's own number of windows, so a narrow list can split the width between them alone (--qn is the
  // widest Family's, for the wide list's shared columns).
  return h(
    'div',
    {
      class:
        'quota' +
        (stale ? ' is-stale' : '') +
        (ui.resetRef === a.ref || ui.refreshRef === a.ref ? ' is-resetting' : ''),
      title,
      css: wins.length ? { '--qr': String(cols.length) } : null,
    },
    wins.length
      ? cols.map((c) => {
          // WHY: a model group with both 5-hour and weekly limits stacks every window in its column, shortest first (spec §3.26).
          const same = columnWindows(wins, c)
          if (!same.length) return noMeter(winTitle(c), winShort(c))
          if (same.length === 1) return meter(same[0], now, windowAge(q, same[0], now, lastUse, every), false)
          const head = winTitle(c)
          return h(
            'div',
            { class: 'meter-stack' },
            h('div', { class: 'ms-head', title: head }, head),
            same.map((w) => meter(w, now, windowAge(q, w, now, lastUse, every), true)),
          )
        })
      : h('div', { class: 'q-note' }, t('quota.noWindows')),
    // Old numbers keep their colours and say their age once, under the bars, next to the Limit Resets the account holds.
    asOf || resets || resetBtn ? h('div', { class: 'q-foot' }, asOf, resets, resetBtn) : null,
  )
}
// The Limit Resets an account holds (ADR-0072), where its Host tells: a quiet count under the bars, with when it
// was read and when the next one expires in the hover text. A Same Login is one row, so it shows once.
function limitResetsNote(a, q) {
  const r = q.limitResets
  if (!r || !(r.available > 0)) {
    noteClass(a.ref + ':resets', '', false)
    return null
  }
  const tipText = [
    t('reset.tip', { host: famTitle(a), ago: ago(r.observedAt) }),
    r.nextExpiresAt
      ? t('reset.expires', { at: clock(r.nextExpiresAt) })
      : t('reset.noExpiry', { host: famTitle(a) }),
  ].join('\n')
  return h(
    'span',
    { class: noteClass(a.ref + ':resets', 'q-resets', true), title: tipText },
    icon('refresh'),
    tn('reset.count', r.available),
  )
}
// ---------- using a Limit Reset (spec §3.40, ADR-0072) ----------
// Codex spends one through its own CLI, after a dialog that shows the numbers read just now; Claude Code can only
// be sent to the vendor's page. A button shows on the row when it matters (limitResetOffer); otherwise the action is
// in the row's menu and the command palette. Nothing here spends by itself.
function resetKind(a) {
  return a.kind === 'api' || BOOT.readOnly ? null : family(a.family).limitReset || null
}
function resetSite(a) {
  return String(family(a.family).limitResetPage || '')
    .replace(/^https:\/\//, '')
    .split('/')[0]
}
function resetWindowName(w) {
  return (w.name ? w.name + ' · ' : '') + winTitle(w.label)
}
// What the link is for: the tight windows, who the account is, and what sideby cannot see.
function resetPageHint(a, q, offer) {
  const tight = offer
    ? offer.tight.map((i) => resetWindowName(q.windows[i]) + ' ' + Math.round(q.windows[i].usedPercent) + '%')
    : []
  const who = a.identity?.email ? emailText(a.identity.email) : a.ref
  return [
    tight.length ? t('reset.page.tight', { list: tight.join(', ') }) : '',
    t('reset.page.who', { who, site: resetSite(a) }),
    t('reset.page.blind', { host: famTitle(a) }),
  ]
    .filter(Boolean)
    .join('\n')
}
function resetButton(a, q, now) {
  const kind = resetKind(a)
  const offer = kind ? limitResetOffer(q, kind, now, { short: WARN, long: LONG.warn }) : null
  if (!offer) {
    noteClass(a.ref + ':resetbtn', '', false)
    return null
  }
  const busy = ui.resetRef === a.ref
  const cls = noteClass(a.ref + ':resetbtn', kind === 'page' ? 'q-reset' : 'btn btn-sm q-reset-btn', true)
  if (kind === 'page') {
    // One quiet line: the link that opens the page, then the browser user it opens in, which is also where to change it.
    const where = resetWhere(a)
    return h(
      'span',
      { class: cls },
      h(
        'button',
        {
          class: 'link-btn q-reset-go',
          type: 'button',
          disabled: busy,
          'aria-busy': busy ? 'true' : null,
          title: resetPageHint(a, q, offer),
          onclick: (e) => {
            e.stopPropagation()
            openResetPage(a)
          },
        },
        busy ? spinner() : icon('refresh'),
        t('reset.usePage', { site: resetSite(a) }),
      ),
      where
        ? h(
            'button',
            {
              class: 'email-btn br-btn q-reset-in',
              type: 'button',
              title: where.hint,
              'aria-label': where.hint,
              onclick: (e) => {
                e.stopPropagation()
                openBrowserDialog(a, 'reset')
              },
            },
            icon('globe', 'br-ico'),
            h('span', { class: 'br-name' }, where.label),
            icon('chevron', 'br-ico'),
          )
        : null,
    )
  }
  const why = [
    offer.tight.length
      ? t('reset.page.tight', {
          list: offer.tight
            .map((i) => resetWindowName(q.windows[i]) + ' ' + Math.round(q.windows[i].usedPercent) + '%')
            .join(', '),
        })
      : '',
    offer.expiring && q.limitResets.nextExpiresAt
      ? t('reset.expires', { at: clock(q.limitResets.nextExpiresAt) })
      : '',
    t('reset.useHint'),
  ]
    .filter(Boolean)
    .join('\n')
  return h(
    'button',
    {
      class: cls,
      type: 'button',
      disabled: busy,
      title: why,
      onclick: (e) => {
        e.stopPropagation()
        openReset(a)
      },
    },
    t('reset.use'),
  )
}
function refreshQuotaItem(a) {
  if (BOOT.readOnly || a.kind === 'api' || a.login === 'logged-out' || !family(a.family).quotaRefresh)
    return null
  const chk = checkOf(a.family)
  if (chk && (!chk.on || chk.blocked)) return null
  return {
    icon: 'refresh',
    label: t('menu.refreshQuota'),
    disabled: ui.refreshRef === a.ref,
    run: () => refreshAccountQuota(a),
  }
}
async function refreshAccountQuota(a) {
  if (ui.refreshRef === a.ref) return
  ui.refreshRef = a.ref
  renderAccounts()
  try {
    await api('/api/quota/refresh', { account: a.ref })
    await load({ silent: true })
    toast(t('toast.quotaRefreshed', { ref: a.ref }))
  } catch (e) {
    toast(t('quota.refreshFailed', { msg: e.message }), { kind: 'fail' })
  }
  ui.refreshRef = null
  renderAccounts()
}
// The same action in the row's menu, also when the row shows no button. A Host that says an account holds none has
// no item; one that cannot tell (Claude Code) always has the link.
function resetItem(a) {
  const kind = resetKind(a)
  if (!kind) return null
  const q = a.quota && a.quota.status === 'ok' ? a.quota : null
  if (kind === 'page')
    return {
      icon: 'globe',
      label: t('reset.usePage', { site: resetSite(a) }),
      hint: resetSite(a),
      disabled: ui.resetRef === a.ref,
      run: () => openResetPage(a),
    }
  if (q?.limitResets && !(q.limitResets.available > 0)) return null
  return {
    icon: 'refresh',
    label: t('reset.useMenu'),
    hint: q?.limitResets ? tn('reset.count', q.limitResets.available) : '',
    run: () => openReset(a),
  }
}
// The browser user the vendor's page opens in when nobody is asked: the one chosen for the account, else the only
// one found signed in to it. Null: not known (the default browser, or the user picks).
function resetBrowser(a) {
  const info = browserFor(a)
  if (!info) return null
  const chosen = browserChosen(a)
  if (chosen) return info.b.profiles.find((p) => p.dir === chosen) || { dir: chosen, name: chosen }
  return info.found.length === 1 ? info.found[0] : null
}
// Whether a click asks which browser user first: Chrome's are known here, and none of them is this account's for sure.
function resetAsks(a) {
  const info = browserFor(a)
  return Boolean(info?.b.enabled && info.b.found && info.b.profiles.length && !resetBrowser(a))
}
// Next to the link: where the page will open, and the way to change it. Nothing where sideby cannot pick a browser user.
function resetWhere(a) {
  if (!browserFor(a)) return null
  const p = resetBrowser(a)
  if (p)
    return { label: profileLabel(p), hint: t('reset.in.hint', { name: profileLabel(p), site: resetSite(a) }) }
  return resetAsks(a)
    ? { label: t('reset.in.pick'), hint: t('reset.in.pickHint', { site: resetSite(a) }) }
    : { label: t('reset.in.default'), hint: t('reset.in.defaultHint', { site: resetSite(a) }) }
}
// After the jump to the vendor's page: when the user is back on this page, that account's quota is asked once.
const resetJump = { ref: null, away: false }
// p: the browser user picked in the dialog. direct: do not ask, open where sideby would by itself.
async function openResetPage(a, p = undefined, direct = undefined) {
  if (ui.resetRef) return
  if (!p && !direct && resetAsks(a)) {
    openBrowserDialog(a, 'reset')
    return
  }
  const inDialog = Boolean(dlg.el?.open)
  ui.resetRef = a.ref
  renderAccounts()
  if (dlg.kind === 'browser') renderBrowser()
  try {
    const r = await api('/api/quota/reset/open', { account: a.ref, ...(p ? { profile: p.dir } : {}) })
    if (inDialog && dlg.el.open) dlg.el.close()
    resetJump.ref = a.ref
    resetJump.away = document.visibilityState !== 'visible' || !document.hasFocus()
    const who = a.identity?.email ? emailText(a.identity.email) : a.ref
    toast(
      t(r.profile ? 'reset.page.openedIn' : 'reset.page.opened', {
        site: resetSite(a),
        name: r.profile ? profileLabel(r.profile) : '',
        who,
      }),
      { kind: 'info', duration: 9000 },
    )
  } catch (e) {
    toast(t('reset.page.failed', { url: family(a.family).limitResetPage || '', msg: e.message }), {
      kind: 'fail',
    })
  }
  ui.resetRef = null
  renderAccounts()
  if (dlg.kind === 'browser') renderBrowser()
}
function resetLeft() {
  if (resetJump.ref) resetJump.away = true
}
async function resetReturned() {
  if (!resetJump.ref || !resetJump.away || document.visibilityState !== 'visible') return
  const ref = resetJump.ref
  resetJump.ref = null
  resetJump.away = false
  ui.resetRef = ref
  renderAccounts()
  try {
    await api('/api/quota/refresh', { account: ref })
  } catch {}
  ui.resetRef = null
  await load({ silent: true })
  renderAccounts()
}
// The accounts the palette's "Use a limit reset" offers: one row per login, those a Host says hold none left out.
function resetCandidates() {
  if (!S.state) return []
  return S.state.accounts.filter((a) => {
    const kind = resetKind(a)
    if (!kind || a.login === 'logged-out' || (loginLead(a) && loginLead(a) !== a.ref)) return false
    const q = a.quota && a.quota.status === 'ok' ? a.quota : null
    return kind === 'page' || !(q?.limitResets && !(q.limitResets.available > 0))
  })
}
let rs = null
// "#reset=<account>": where the Menu Bar Item sends the user for a Codex account. It only opens the confirmation;
// the address is cleaned at once, so a reload does not open it again.
function resetFromHash() {
  const m = /^#reset=(.+)$/.exec(location.hash)
  if (!m || !S.state) return
  let ref = ''
  try {
    ref = decodeURIComponent(m[1])
  } catch {}
  try {
    history.replaceState(null, '', location.pathname + location.search)
  } catch {}
  const a = S.state.accounts.find((x) => x.ref === ref)
  if (!a || dlg.el?.open) return
  const lead = loginLead(a)
  const head = (lead && S.state.accounts.find((x) => x.ref === lead)) || a
  // Only the confirmation opens from an address: a link never starts a browser or uses anything by itself.
  if (resetKind(head) === 'use') openReset(head)
}
function openResetPick() {
  const list = resetCandidates()
  if (list.length === 1 && resetKind(list[0]) === 'use') {
    openReset(list[0])
    return
  }
  rs = { step: 'pick', ref: null, plan: null, result: null, error: null, operationId: '' }
  showDialog('reset')
  dlg.onClose = () => {
    rs = null
    renderAccounts()
  }
  renderReset()
}
function openReset(a) {
  closeMenu()
  rs = { step: 'loading', ref: a.ref, plan: null, result: null, error: null, operationId: '' }
  showDialog('reset')
  dlg.onClose = () => {
    rs = null
    renderAccounts()
  }
  renderReset()
  resetPlan()
}
// The plan: the count and the quota read from the Host now, never the numbers the row happened to show.
async function resetPlan() {
  const mine = rs
  try {
    const r = await api('/api/quota/reset', { account: mine.ref })
    if (rs !== mine) return
    rs.plan = r.plan
    rs.operationId = r.plan.operationId || ''
    rs.step = 'plan'
  } catch (e) {
    if (rs !== mine) return
    rs.error = e
    rs.step = 'error'
  }
  renderReset()
  load({ silent: true })
}
async function resetConfirm() {
  if (!rs?.operationId || dlg.busy) return
  const mine = rs
  rs.step = 'busy'
  rs.error = null
  dlg.busy = true
  ui.resetRef = rs.ref
  renderReset()
  try {
    const r = await api('/api/quota/reset', {
      account: mine.ref,
      operationId: mine.operationId,
      confirm: true,
    })
    rs.result = r.result
    rs.step = r.result.outcome === 'reset' || r.result.outcome === 'already-done' ? 'done' : 'nothing'
  } catch (e) {
    rs.error = e
    if (e.operationId) rs.operationId = e.operationId
    // A confirmation that got no answer the page can read (the connection dropped, a server error, a reply that is
    // not a result) may have been carried out: it is as unknown as a Host that did not answer, and "Check again"
    // asks about that same operation. Only an answer that says so (4xx, an expired page) is a plain error.
    rs.lost =
      e.code !== 'outcome-unknown' && Boolean(e.network || e.status >= 500 || e.retryable === undefined)
    rs.step = e.code === 'outcome-unknown' || rs.lost ? 'unknown' : 'error'
  }
  dlg.busy = false
  ui.resetRef = null
  if (rs === mine && dlg.kind === 'reset') renderReset()
  await load({ silent: true })
  if (rs === mine && dlg.kind === 'reset') renderReset()
}
// One window in the dialog: its name, used percent, own reset time and bar. The same element stays through the
// steps, so the bar eases from the old number to the real one the Host reports afterwards.
function resetWindowRow(w, now, busy) {
  const st = windowState(w, now, WARN, FAIL, LONG)
  const key = (w.name || '') + '|' + w.label
  return h(
    'div',
    { class: 'rs-win lvl-' + st.level + (busy ? ' is-busy' : ''), 'data-key': 'rs-' + key, 'data-patch': '' },
    h('span', { class: 'rs-win-name' }, resetWindowName(w)),
    h(
      'span',
      { class: 'rs-win-pct' },
      st.pct + '%',
      h('span', { class: 'm-unit' }, ' ' + t('quota.unitUsed')),
    ),
    h(
      'span',
      { class: 'rs-win-reset' },
      st.passed ? t('quota.resetShort') : t('quota.resetsIn', { d: resetWhen(w.resetsAt, now, lang) }),
    ),
    h(
      'div',
      {
        class: 'bar',
        'data-patch': '',
        role: 'meter',
        'aria-label': resetWindowName(w),
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-valuenow': String(st.pct),
      },
      h('span', { css: { width: st.pct + '%' } }),
    ),
  )
}
function renderReset() {
  if (!rs || dlg.kind !== 'reset') return
  const now = Date.now()
  const close = h(
    'button',
    {
      class: 'btn',
      type: 'button',
      'data-key': 'rs-close',
      disabled: dlg.busy,
      onclick: () => dlg.el.close(),
    },
    t(
      rs.step === 'done' || rs.step === 'nothing'
        ? 'btn.done'
        : rs.step === 'pick' || rs.step === 'error' || rs.step === 'unknown'
          ? 'btn.close'
          : 'btn.cancel',
    ),
  )
  const frame = (fam, body, foot) => [
    h(
      'div',
      { class: 'dlg-head', 'data-patch': '' },
      h(
        'h2',
        { id: 'dlg-title', class: 'title-logo', 'data-patch': '' },
        fam ? badge(fam, 'sm') : null,
        t('reset.title'),
      ),
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': t('btn.close'),
          disabled: dlg.busy,
          onclick: () => dlg.el.close(),
        },
        icon('x'),
      ),
    ),
    h('div', { class: 'dlg-body rs-body', 'data-patch': '' }, body),
    h('div', { class: 'dlg-foot', 'data-patch': '' }, foot),
  ]
  if (rs.step === 'pick') {
    const list = resetCandidates()
    const body = [h('p', { class: 'muted small', 'data-key': 'rs-intro' }, t('reset.pick.intro'))]
    if (!list.length) body.push(h('p', { class: 'note', 'data-key': 'rs-none' }, t('reset.pick.none')))
    else
      body.push(
        h(
          'ul',
          { class: 'rs-pick', 'data-key': 'rs-pick' },
          list.map((a) => {
            const q = a.quota && a.quota.status === 'ok' ? a.quota : null
            const page = resetKind(a) === 'page'
            const peers = (a.sameLogin || []).map(refName)
            return h(
              'li',
              null,
              h(
                'button',
                {
                  class: 'rs-pick-btn',
                  type: 'button',
                  onclick: () => {
                    if (page) openResetPage(a)
                    else openReset(a)
                  },
                },
                badge(a.family, 'sm'),
                h(
                  'span',
                  { class: 'rs-pick-main' },
                  h('b', null, a.ref),
                  peers.length ? h('span', { class: 'muted small' }, ' = ' + peers.join(', ')) : null,
                  h(
                    'span',
                    { class: 'rs-pick-sub' },
                    page
                      ? t('reset.usePage', { site: resetSite(a) })
                      : q?.limitResets
                        ? tn('reset.count', q.limitResets.available)
                        : t('reset.pick.unknown'),
                  ),
                ),
                icon(page ? 'globe' : 'chevron', 'rs-pick-go'),
              ),
            )
          }),
        ),
      )
    patch(dlg.el, frame(null, body, [close]))
    return
  }
  const a = S.state?.accounts.find((x) => x.ref === rs.ref)
  if (!a) {
    dlg.el.close()
    return
  }
  const plan = rs.plan
  // While the plan is being read, the row's kept numbers hold the place of the fresh ones, so the dialog opens at
  // the size it will have.
  const shown =
    rs.result?.quota && rs.result.quota.status === 'ok'
      ? rs.result.quota
      : plan && plan.quota.status === 'ok'
        ? plan.quota
        : a.quota && a.quota.status === 'ok'
          ? a.quota
          : null
  const stock =
    rs.result?.quota && rs.result.quota.status === 'ok'
      ? rs.result.quota.limitResets
      : plan
        ? plan.limitResets
        : shown
          ? shown.limitResets
          : null
  const peers = plan ? plan.sameLogin : a.sameLogin || []
  const who = a.identity?.email ? emailText(a.identity.email) : ''
  const body = []
  body.push(
    h(
      'div',
      { class: 'rs-acct', 'data-key': 'rs-acct', 'data-patch': '' },
      h('b', { class: 'mono' }, a.ref),
      who ? h('span', { class: 'muted' }, ' · ' + who) : null,
      peers.length ? h('div', { class: 'rs-peers' }, t('reset.peers', { names: peers.join(', ') })) : null,
    ),
  )
  const wins = shown ? shown.windows.filter((w) => !w.name) : []
  const reading = rs.step === 'loading'
  body.push(
    h(
      'div',
      { class: 'rs-wins' + (reading ? ' is-reading' : ''), 'data-key': 'rs-wins', 'data-patch': '' },
      wins.length
        ? wins.map((w) => resetWindowRow(w, now, rs.step === 'busy'))
        : h('p', { class: 'muted small' }, t('quota.noWindows')),
    ),
  )
  const after = plan && plan.expectedAfter !== undefined ? plan.expectedAfter : null
  const stockLine = reading
    ? [spinner(), t('reset.reading', { host: famTitle(a) })]
    : rs.step === 'done' || rs.step === 'nothing'
      ? [stock ? tn('reset.left', stock.available) : t('reset.stockUnknown')]
      : stock
        ? [
            tn('reset.count', stock.available),
            after !== null ? ' → ' + t('reset.after', { n: after }) : '',
            ' · ',
            stock.nextExpiresAt
              ? t('reset.expires', { at: clock(stock.nextExpiresAt) })
              : t('reset.expiryUnknown'),
          ]
        : [t('reset.stockUnknown')]
  body.push(
    h(
      'div',
      { class: 'rs-stock', 'data-key': 'rs-stock', 'data-patch': '' },
      icon('refresh'),
      h('span', { 'data-patch': '' }, stockLine),
    ),
  )
  // One message slot, the same height through the steps: what confirming does, then what happened.
  let msg = null
  if (rs.step === 'busy')
    msg = h('p', { class: 'note rs-msg', role: 'status' }, spinner(), t('reset.busy', { host: famTitle(a) }))
  else if (rs.step === 'done')
    msg = h(
      'p',
      { class: 'note note-ok rs-msg', role: 'status' },
      t(rs.result.outcome === 'already-done' ? 'reset.done.already' : 'reset.done', { ref: a.ref }),
      rs.result.quotaPending
        ? ' ' + t('reset.done.pending')
        : ' ' + t('reset.done.real', { host: famTitle(a) }),
    )
  else if (rs.step === 'nothing')
    msg = h(
      'p',
      { class: 'note rs-msg', role: 'status' },
      t(rs.result.outcome === 'none-left' ? 'reset.nothing.none' : 'reset.nothing.window', { ref: a.ref }),
    )
  else if (rs.step === 'unknown')
    msg = h(
      'p',
      { class: 'note note-warn rs-msg', role: 'alert' },
      t(rs.lost ? 'reset.noAnswer' : 'reset.unknown', { host: famTitle(a) }),
    )
  else if (rs.step === 'error')
    msg = h('p', { class: 'note note-fail rs-msg', role: 'alert' }, rs.error.message)
  else if (plan && !plan.canUse)
    msg = h(
      'p',
      { class: 'note note-warn rs-msg' },
      plan.blocked ? plan.blocked.charAt(0).toUpperCase() + plan.blocked.slice(1) + '.' : t('reset.blocked'),
    )
  else
    msg = h(
      'p',
      { class: 'note note-warn rs-msg' },
      t(
        plan?.unresolved
          ? 'reset.confirm.unresolved'
          : peers.length
            ? 'reset.confirm.warnAll'
            : 'reset.confirm.warn',
        { host: famTitle(a), ref: a.ref },
      ),
    )
  body.push(h('div', { class: 'rs-slot', 'data-key': 'rs-slot', 'data-patch': '' }, msg))
  const foot = [close]
  if (rs.step === 'loading' || rs.step === 'plan' || rs.step === 'busy') {
    const can = rs.step === 'plan' && plan && plan.canUse && rs.operationId
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          'data-key': 'rs-go',
          disabled: !can,
          'aria-busy': rs.step === 'busy' ? 'true' : null,
          onclick: resetConfirm,
        },
        rs.step === 'busy' ? spinner() : null,
        t(plan?.unresolved ? 'reset.confirm.check' : 'reset.confirm.go'),
      ),
    )
  } else if (
    (rs.step === 'unknown' || (rs.step === 'error' && rs.error.code === 'outcome-not-saved')) &&
    rs.operationId
  ) {
    foot.push(
      h(
        'button',
        { class: 'btn btn-primary', type: 'button', 'data-key': 'rs-go', onclick: resetConfirm },
        t('reset.confirm.check'),
      ),
    )
  }
  patch(dlg.el, frame(a.family, body, foot))
}
function usageBlock(a) {
  const u = a.usage
  // Its usage is still being parsed while the rest is in: two lines, as the numbers take, so the row keeps its height.
  if (!u && a.usagePending) {
    return h(
      'div',
      { class: 'usage', 'aria-busy': 'true' },
      h(
        'div',
        { class: 'u-text' },
        h('span', { class: 'u-num faint' }, '—'),
        h('div', { class: 'u-sub' }, t('acct.reading', { host: famTitle(a) })),
      ),
    )
  }
  if (!u) return h('div', { class: 'usage' })
  if (u.status !== 'ok') {
    const key =
      u.reason === 'no-session'
        ? 'usage.none'
        : u.reason === 'no-source'
          ? 'usage.noSource'
          : 'usage.unreadable'
    return h(
      'div',
      { class: 'usage' },
      h('span', { class: 'u-note', title: u.detail || null }, t(key, { n: BOOT.usageDays })),
    )
  }
  const rate = cacheHitRate(u)
  // A tool whose records name sessions but not tokens (Cursor CLI): say how many, not "0 tokens".
  if (!u.totalTokens && u.sessions > 0) {
    return h(
      'div',
      { class: 'usage', title: t('usage.noTokens', { days: u.days, sessions: u.sessions }) },
      h(
        'div',
        { class: 'u-text' },
        h('span', { class: 'u-num' }, tn('usage.sessions', u.sessions)),
        h('div', { class: 'u-sub' }, t('usage.noTokenCounts')),
      ),
    )
  }
  const detail = t('usage.detail', {
    days: u.days,
    sessions: u.sessions,
    input: tokens(u.inputTokens),
    output: tokens(u.outputTokens),
    cache: tokens(u.cacheReadTokens + u.cacheWriteTokens),
  })
  return h(
    'div',
    { class: 'usage', title: detail },
    h(
      'div',
      { class: 'u-text' },
      h(
        'span',
        { class: 'u-num' },
        tokens(u.totalTokens),
        h('span', { class: 'u-unit' }, ' ' + t('usage.tokens')),
      ),
      h(
        'div',
        { class: 'u-sub' },
        rate === null ? tn('usage.sessions', u.sessions) : t('usage.cache', { n: Math.round(rate * 100) }),
      ),
    ),
    u.totalTokens ? spark(u.daily) : null,
  )
}
function lastUsed(a, cls = 'last') {
  const at = a.usage && a.usage.status === 'ok' && a.usage.lastActivityAt
  return h(
    'div',
    { class: cls, title: at ? t('last.title', { at: clock(at) }) : t('last.unknown') },
    at ? ago(at) : h('span', { class: 'faint' }, '—'),
  )
}
// The line under a row's name, with a copy of the last use at its end: the medium-width list shows that copy
// instead of the column (the styles show one of the two), so the time stays next to the account it belongs to.
function metaLine(line, a) {
  return h('div', { class: 'ident-meta' }, line, lastUsed(a, 'last-inline'))
}
function healthChip(a) {
  const hs = healthOf(a.ref)
  let lvl = ''
  let text = ''
  if (ui.checkingRef === a.ref || (S.checking && !hs)) text = t('health.checking')
  else if (a.error) {
    lvl = 'fail'
    text = t('health.error')
  } else if (!hs) text = t('health.notChecked')
  else if (hs.fail) {
    lvl = 'fail'
    text = tn('health.issues', hs.fail)
  } else if (hs.warn) {
    lvl = 'warn'
    text = tn('health.warnings', hs.warn)
  } else {
    lvl = 'ok'
    text = t('health.ok')
  }
  return h(
    'button',
    {
      class: 'chip chip-btn health' + (lvl ? ' chip-' + lvl : ''),
      type: 'button',
      title: t('health.filterHint'),
      'aria-label': t('health.chipLabel', { ref: a.ref, status: text }),
      onclick: () => filterHealth(a.ref),
    },
    h('span', { class: 'dot' + (lvl ? ' dot-' + lvl : ''), 'aria-hidden': 'true' }),
    text,
  )
}
// Who the attention words speak about. Inside a login group the quota warning is the first row's, so another
// row's word is only about the row itself.
function attentionSubject(a) {
  const lead = loginLead(a)
  return !lead
    ? a
    : lead !== a.ref
      ? Object.assign({}, a, { quota: undefined })
      : Object.assign({}, a, { quota: a.quota && Object.assign({}, a.quota, { from: undefined }) })
}
// A word, not only a colour (spec §3.8): what kind of look the account needs; the reason is on hover.
function attentionWord(subject, reason) {
  const lvl =
    reason === 'health-fail'
      ? 'fail'
      : reason === 'quota-high'
        ? quotaHighLevel(subject, Date.now(), FAIL, LONG.fail)
        : 'warn'
  const why = whyOf(subject, Date.now())
  const word =
    reason === 'health-fail' ? t('att.fix') : reason === 'quota-high' ? t('att.quota') : t('att.check')
  const dot = h('span', { class: 'dot dot-' + lvl, 'aria-hidden': 'true' })
  // A health label opens the account's findings, as the health chip of the details does.
  if (reason !== 'quota-high')
    return h(
      'button',
      {
        class: 'tag tag-' + lvl + ' tag-btn att-tag',
        type: 'button',
        title: why + '\n' + t('health.filterHint'),
        'aria-label': why,
        onclick: (e) => {
          e.stopPropagation()
          filterHealth(subject.ref)
        },
      },
      dot,
      word,
    )
  return h('span', { class: 'tag tag-' + lvl + ' att-tag', title: why, 'aria-label': why }, dot, word)
}
// The word a directory inside a Same Login's details shows when it needs a fix or a look.
function attentionDot(a) {
  const subject = attentionSubject(a)
  const r = reasonsOf(subject, Date.now())
  const reason = ['health-fail', 'quota-high', 'health-warn'].find((x) => r.includes(x))
  return reason ? attentionWord(subject, reason) : null
}
// The one status badge after the name (spec §3.27): needs a fix, running low, the other attention words, then
// recommended, then API. The rest is in the details or on hover.
function statusBadge(a, members) {
  const subject = attentionSubject(a)
  const next = members ? members.some(isNext) : isNext(a)
  // A Same Login row speaks for every directory in it: an expired one is named (ADR-0071).
  const expired = expiredLogins(members || [a])
  const reasons = reasonsOf(subject, Date.now())
  if (expired.length && !reasons.includes('login-expired')) reasons.push('login-expired')
  const k = rowBadge(reasons, { next, api: a.kind === 'api' })
  if (k === 'login-expired') return expiredBadge(expired, Boolean(members && members.length > 1), a.ref)
  const now =
    k === 'health-fail' || k === 'quota-high' || k === 'health-warn'
      ? attentionWord(subject, k)
      : otherBadge(a, k)
  const leaving = expiredBadgeLeaving(a.ref)
  return leaving ? [leaving, now] : now
}
function otherBadge(a, k) {
  if (k === 'signed-out')
    return h(
      'button',
      {
        class: 'tag tag-fail tag-btn',
        type: 'button',
        title: t('acct.signInHint'),
        'aria-label': t('acct.signedOutLabel', { ref: a.ref }),
        onclick: (e) => {
          e.stopPropagation()
          signIn(a)
        },
      },
      h('span', { class: 'dot dot-fail', 'aria-hidden': 'true' }),
      t('acct.signedOut'),
    )
  if (k === 'not-installed')
    return h(
      'span',
      { class: 'tag tag-warn' },
      t(family(a.family).brokenBin ? 'acct.broken' : 'acct.notInstalled'),
    )
  if (k === 'next') return nextTag(a)
  if (k === 'api') return h('span', { class: 'tag tag-warn', title: t('tip.api.body') }, t('acct.api'))
  return null
}
// An Expired Login (ADR-0071): a word, and "Sign in again" beside it, which opens the sign-in in the terminal. In a
// Same Login row the word names every expired directory, each with its own button. After a sign-in sideby started it
// says it waits for confirmation. row is the ref of the row it sits in, so it can shrink away when it goes.
function expiredBadge(list, named, row) {
  const waiting = list.every((m) => m.loginProblem?.signedInAt)
  const why = list
    .map((m) => {
      const p = m.loginProblem || {}
      const since = p.since ? t('acct.expiredSince', { time: clock(p.since) }) : ''
      return p.signedInAt
        ? t('acct.expiredWaitingHint', { ref: m.ref })
        : t('acct.expiredHint', { ref: m.ref, since })
    })
    .join('\n')
  const word = waiting
    ? t('acct.expiredWaiting')
    : named
      ? t('acct.expiredIn', { name: list.map((m) => m.name).join(', ') })
      : t('acct.expired')
  const todo = BOOT.readOnly ? [] : list.filter((m) => !m.loginProblem?.signedInAt)
  const btn = (m) =>
    h(
      'button',
      {
        class: 'link-btn small',
        type: 'button',
        title: t('exp.signInRef', { ref: m.ref }),
        onclick: (e) => {
          e.stopPropagation()
          signIn(m)
        },
      },
      todo.length > 1 ? t('acct.signInName', { name: m.name }) : t('acct.signInAgain'),
    )
  // It grows in once; the class goes after that, so a refresh with the same answer keeps this element.
  return h(
    'span',
    {
      class: 'exp-badge',
      'data-row': row,
      'data-enter': 'exp-' + list.map((m) => m.ref).join(','),
      onanimationend: (e) => e.currentTarget.classList.remove('enter'),
    },
    h(
      'span',
      { class: 'tag tag-warn', title: why, 'aria-label': why },
      h('span', { class: 'dot dot-warn', 'aria-hidden': 'true' }),
      word,
    ),
    todo.map(btn),
  )
}
// The badge a row showed before its sign-in works again: kept for one more render while it fades and narrows to
// nothing (180 ms, none under reduced motion), then the next render drops it.
function expiredBadgeLeaving(row) {
  if (REDUCED) return null
  const old = document.querySelector('.exp-badge[data-row="' + CSS.escape(row) + '"]')
  if (!(old instanceof HTMLElement) || old.dataset.gone) return null
  if (old.dataset.leaving) return old
  old.dataset.leaving = '1'
  old.removeAttribute('data-enter')
  old.classList.remove('enter')
  old.style.pointerEvents = 'none'
  old.style.overflow = 'hidden'
  old.style.whiteSpace = 'nowrap'
  const w = old.offsetWidth
  setTimeout(() => {
    if (!old.isConnected) return
    old.animate(
      [
        { opacity: 1, maxWidth: w + 'px', marginLeft: '0px' },
        { opacity: 0, maxWidth: '0px', marginLeft: '-8px' },
      ],
      { duration: 180, easing: 'ease-in-out', fill: 'forwards' },
    )
    setTimeout(() => {
      old.dataset.gone = '1'
      renderAccounts()
    }, 190)
  }, 0)
  return old
}
// An Account's short commands, as quiet text after its title: those that only start it first, then those with Host
// arguments; each says on hover what it adds. A card too narrow for all of them ends in an ellipsis.
function aliasText(a, list) {
  if (!list.length) return null
  const line = (x) => {
    const args = aliasArgsOf(a, x)
    return x + ' · ' + (args ? t('acct.aliasArgs', { args: args.join(' ') }) : t('acct.alias'))
  }
  return h(
    'span',
    { class: 'aliases', title: list.map(line).join('\n') },
    list.map((x) => h('span', { class: 'alias', title: line(x) }, x)),
  )
}
// A Same Login row (spec §3.21) gets a link mark after the name; what it means is on hover.
function loginMark(members) {
  if (!members || members.length < 2) return null
  const text = t('login.label', { names: members.map((m) => m.name).join(', ') }) + '\n' + t('login.explain')
  return h('span', { class: 'login-mark', role: 'img', title: text, 'aria-label': text }, icon('link'))
}
function statusLine(el) {
  return el ? h('div', { class: 'ident-status' }, el) : null
}
// members: the directories of a Same Login shown as this one row (spec §3.21).
// opts.linked: the directories a card marks as one login without speaking for them (its badge stays its own).
function nameLine(a, members = undefined, opts = undefined) {
  const o = opts || {}
  // An API Account with a short command is named by it (cc-kimi); its ref is in the line under it.
  const named = accountTitle(a)
  return h(
    'div',
    { class: 'ident-name' },
    pinSlot(a),
    h(
      'span',
      {
        class: 'name',
        title: named.byAlias ? t('acct.titleAlias', { alias: named.title, ref: a.ref }) : a.name,
      },
      named.title,
    ),
    loginMark(o.linked || members),
    aliasText(a, named.aliases),
    hiddenMark(isHidden(a) && !famHidden(a.family)),
    statusLine(statusBadge(a, members)),
  )
}
// An organization name as the vendor wrote it, without a trailing comma or full stop it sometimes carries.
function orgText(org) {
  return org ? String(org).replace(/[\s,，;；、。]+$/u, '') : ''
}
// The name part of a ref (claude:001 gives 001), as rows show other Accounts of the same Family.
function refName(ref) {
  return String(ref).slice(String(ref).indexOf(':') + 1)
}
// Who the account is signed in as, under its name, in full unless the cell is too narrow; masked while "Hide
// emails" is on. The Browser Sign-in is in the details (spec §3.27).
function emailLine(a) {
  const id = a.identity
  if (!id?.email) return null
  const email = emailText(id.email)
  const full = [email, orgText(id.org)].filter(Boolean).join(' · ')
  return h(
    'div',
    { class: 'ident-email', title: full },
    h(
      'button',
      {
        class: 'email email-btn',
        type: 'button',
        title: full + '\n' + t('menu.copyEmail'),
        'aria-label': t('menu.copyEmail') + ' ' + email,
        onclick: (e) => {
          e.stopPropagation()
          copyText(id.email)
        },
      },
      email,
    ),
  )
}
// The Browser Sign-in as a line of the details: which Chrome browser user signed in to the account's website.
function browserItem(a) {
  const b = browserButton(a)
  if (!b) return null
  const chosen = browserChosen(a)
  return h(
    'div',
    { class: 'rd-item rd-browser' },
    h('span', { class: 'rd-label' }, t('row.browser')),
    h(
      'div',
      { class: 'br-line' },
      b,
      chosen ? h('span', { class: 'tag', title: t('br.chosenHint') }, t('br.chosen')) : null,
      h(
        'button',
        {
          class: 'link-btn small',
          type: 'button',
          title: t('br.changeHint', { ref: a.ref }),
          onclick: (e) => {
            e.stopPropagation()
            openBrowserDialog(a)
          },
        },
        t('br.change'),
      ),
    ),
  )
}
// The browser user the person chose for this account themselves (config browser.choices), if any.
function browserChosen(a) {
  const b = browserInfo()
  return b?.choices?.[a.ref] || null
}
function subLine(a) {
  const plan = a.quota && a.quota.status === 'ok' && a.quota.plan
  return h(
    'div',
    { class: 'ident-sub' },
    dots([
      h('span', { class: 'mono' }, a.ref),
      a.kind === 'api' && a.model ? h('span', { class: 'mono', title: t('acct.model') }, a.model) : null,
      a.kind !== 'api' ? modelChip(a) : null,
      a.kind !== 'api' && plan ? h('span', { class: 'plan' }, plan) : null,
    ]),
  )
}
async function openDesktop(a) {
  if (ui.desktopRef) return
  ui.desktopRef = a.ref
  renderAccounts()
  try {
    const r = await api('/api/account/desktop', { account: a.ref })
    const text =
      r.action === 'started'
        ? t('desk.started', { app: r.app, ref: r.ref })
        : r.action === 'focused'
          ? t('desk.focused', { app: r.app, ref: r.ref })
          : ''
    if (text) toast(text)
    // Notices say what to do next (sign in, close other windows while signing in); they stay a little longer.
    for (const n of r.notices || []) toast(n, { kind: 'info', duration: 12000 })
  } catch (e) {
    toast(t('desk.failed', { ref: a.ref, msg: e.message }), { kind: 'fail' })
  }
  ui.desktopRef = null
  renderAccounts()
  load({ silent: true })
}
// Browser Sign-ins (spec §3.24): which Chrome browser user signed in to the account's website, read on this
// computer only. Off: the button explains what turning it on reads. On: it names the browser user, and opens it.
const siteOf = (b, family) =>
  String(b.sites?.[family] || '')
    .replace(/^https:\/\//, '')
    .replace(/\/$/, '')
function browserInfo() {
  return S.state?.browser
}
function browserFor(a) {
  const b = browserInfo()
  if (!b || a.kind === 'api' || BOOT.readOnly) return null
  if (!b.families.matched.includes(a.family) && !b.families.openOnly.includes(a.family)) return null
  return { b, found: b.enabled ? b.profiles.filter((p) => p.signIns.includes(a.ref)) : [] }
}
// A browser user's name may be an email; it hides with the others.
function profileName(name) {
  return String(name).includes('@') ? emailText(name) : name
}
// A browser user shows as the Google account it uses in Chrome, else its name. Two that would show the same get
// their folder after it.
function profileLabel(p) {
  const b = browserInfo()
  const full = b?.profiles.find((o) => o.dir === p.dir) || p
  const key = (x) => x.email || x.name
  const twin = b?.profiles.some((o) => o.dir !== full.dir && key(o) === key(full))
  return (full.email ? emailText(full.email) : profileName(full.name)) + (twin ? ' (' + full.dir + ')' : '')
}
function browserButton(a) {
  const info = browserFor(a)
  if (!info) return null
  const busy = ui.browserRef === a.ref
  const first = info.found[0]
  if (!first) return null
  const label = t(info.found.length > 1 ? 'br.signedInMore' : 'br.signedIn', {
    name: profileLabel(first),
    n: info.found.length,
  })
  return h(
    'button',
    {
      class: 'email-btn br-btn',
      type: 'button',
      disabled: busy,
      title: t('br.hint', { url: siteOf(info.b, a.family), ref: a.ref }),
      'aria-label': 'Chrome ' + label + ' (' + a.ref + ')',
      onclick: (e) => {
        e.stopPropagation()
        if (info.found.length === 1) openBrowser(a, first)
        else openBrowserDialog(a)
      },
    },
    busy ? spinner() : icon('globe', 'br-ico'),
    h('span', { class: 'br-name' }, label),
  )
}
async function openBrowser(a, p) {
  if (ui.browserRef) return
  ui.browserRef = a.ref
  renderAccounts()
  if (dlg.kind === 'browser') renderBrowser()
  try {
    const r = await api('/api/browser/open', { account: a.ref, profile: p.dir })
    toast(t('br.opened', { url: r.url.replace(/^https:\/\//, ''), name: profileLabel(r.profile) }))
    if (dlg.kind === 'browser') dlg.el.close()
  } catch (e) {
    toast(t('br.failed', { ref: a.ref, msg: e.message }), { kind: 'fail' })
  }
  ui.browserRef = null
  renderAccounts()
  if (dlg.kind === 'browser') renderBrowser()
}
let br = null
// mode 'reset': the same choice, for the page where a Limit Reset is used; "Open" opens that page.
function openBrowserDialog(a, mode = undefined) {
  br = { ref: a.ref, busy: false, error: null, mode: mode || null }
  showDialog('browser')
  // Rows skip background renders while a dialog is open; turning the finding on changes what they show.
  dlg.onClose = () => renderAccounts()
  renderBrowser()
}
async function brSwitch(on) {
  br.busy = true
  dlg.busy = true
  br.error = null
  renderBrowser()
  try {
    await api('/api/browser/settings', { enabled: on, confirm: true })
    toast(t(on ? 'br.enabled' : 'br.disabled'))
    await load({ silent: true })
  } catch (e) {
    br.error = e
  }
  br.busy = false
  dlg.busy = false
  if (!on && !br.error) {
    dlg.el.close()
    return
  }
  renderBrowser()
}
function brProfileRow(a, p) {
  const reset = br.mode === 'reset'
  const busy = (reset ? ui.resetRef : ui.browserRef) === a.ref
  const chosen = browserChosen(a) === p.dir
  return h(
    'li',
    { class: 'br-row' },
    h(
      'span',
      null,
      h('b', null, profileName(p.name)),
      p.email ? h('span', { class: 'muted small' }, ' · ' + emailText(p.email)) : null,
      ' ',
      h('span', { class: 'muted small mono' }, p.dir),
      p.changedAt
        ? h('span', { class: 'muted small' }, ' · ' + t('br.changed', { when: ago(p.changedAt) }))
        : null,
    ),
    h(
      'span',
      { class: 'br-acts' },
      h(
        'button',
        {
          class: 'btn btn-sm',
          type: 'button',
          disabled: Boolean(ui.browserRef || ui.resetRef),
          'aria-busy': busy ? 'true' : null,
          onclick: () => (reset ? openResetPage(a, p) : openBrowser(a, p)),
        },
        t('br.openIt'),
      ),
      chosen
        ? h('span', { class: 'tag', title: t('br.chosenHint') }, t('br.chosen'))
        : h(
            'button',
            {
              class: 'link-btn small',
              type: 'button',
              disabled: br.busy,
              title: t('br.chooseHint', { ref: a.ref }),
              onclick: () => brChoose(a, p.dir),
            },
            t('br.choose'),
          ),
    ),
  )
}
// Remembers the person's own choice for this account, or with null lets sideby find it again; sideby's config only.
async function brChoose(a, dir) {
  br.busy = true
  br.error = null
  renderBrowser()
  try {
    await api('/api/browser/choose', { account: a.ref, profile: dir })
    await load({ silent: true })
    toast(
      dir
        ? t('br.chosenDone', { ref: a.ref, name: profileLabel({ dir, name: dir }) })
        : t('br.autoDone', { ref: a.ref }),
    )
  } catch (e) {
    br.error = e
  }
  br.busy = false
  renderBrowser()
}
async function brAccess() {
  br.error = null
  try {
    await api('/api/browser/access', {})
  } catch (e) {
    br.error = e
  }
  renderBrowser()
}
async function brRetry() {
  br.busy = true
  renderBrowser()
  await load({ silent: true })
  br.busy = false
  renderBrowser()
}
function renderBrowser() {
  if (!br || dlg.kind !== 'browser') return
  const a = S.state?.accounts.find((x) => x.ref === br.ref)
  const info = a && browserFor(a)
  if (!info) {
    dlg.el.close()
    return
  }
  const url = siteOf(info.b, a.family)
  const reset = br.mode === 'reset'
  const body = []
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: br.busy, onclick: () => dlg.el.close() },
      t('btn.close'),
    ),
  ]
  if (reset) {
    // A reset belongs to the login of the page, so the dialog says who to look for, and keeps the plain way open.
    const who = a.identity?.email ? emailText(a.identity.email) : a.ref
    body.push(h('p', null, t('reset.in.intro', { site: resetSite(a), who })))
    if (!resetBrowser(a))
      foot.push(
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            disabled: br.busy || Boolean(ui.resetRef),
            onclick: () => openResetPage(a, null, true),
          },
          t('reset.in.useDefault'),
        ),
      )
  }
  if (!info.b.enabled) {
    body.push(h('p', null, t('br.offIntro', { ref: a.ref, url })))
    body.push(
      h('p', { class: 'small' }, t('br.reads')),
      h(
        'ul',
        { class: 'small' },
        ['br.read1', 'br.read2', 'br.read3'].map((k) => h('li', null, t(k))),
      ),
    )
    body.push(h('p', { class: 'muted small' }, t('br.never')))
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          disabled: br.busy,
          'aria-busy': br.busy ? 'true' : null,
          onclick: () => brSwitch(true),
        },
        br.busy ? spinner() : null,
        t('br.enable'),
      ),
    )
  } else if (!info.b.found) {
    body.push(h('p', { class: 'note' }, t('br.noChrome')))
  } else if (info.b.unreadable) {
    const program = info.b.allowProgram
    body.push(h('p', { class: 'note note-warn' }, t(program ? 'br.denied' : 'br.unreadable', { ref: a.ref })))
    if (program) {
      body.push(
        h(
          'ol',
          { class: 'steps' },
          h('li', null, h('span', null, t('br.allow1'))),
          h('li', null, h('span', null, t('br.allow2')), codeCopy(program)),
          h('li', null, h('span', null, t('br.allow3'))),
        ),
        h('p', { class: 'muted small' }, t('br.allowNote')),
      )
      foot.push(
        h(
          'button',
          { class: 'btn', type: 'button', disabled: br.busy, onclick: brAccess },
          t('br.openAccess'),
        ),
      )
    }
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          disabled: br.busy,
          'aria-busy': br.busy ? 'true' : null,
          onclick: brRetry,
        },
        br.busy ? spinner() : null,
        t('br.retry'),
      ),
    )
  } else {
    const others = info.b.profiles.filter((p) => !info.found.includes(p))
    const chosen = browserChosen(a)
    body.push(
      h('p', { class: 'muted small' }, t(chosen ? 'br.chosenIntro' : 'br.chooseIntro', { ref: a.ref })),
    )
    if (chosen)
      body.push(
        h(
          'p',
          null,
          h(
            'button',
            { class: 'btn btn-sm', type: 'button', disabled: br.busy, onclick: () => brChoose(a, null) },
            t('br.auto'),
          ),
        ),
      )
    if (info.found.length)
      body.push(
        h('p', { class: 'small' }, t(chosen ? 'br.foundChosen' : 'br.found', { ref: a.ref })),
        h(
          'ul',
          { class: 'br-list' },
          info.found.map((p) => brProfileRow(a, p)),
        ),
      )
    else
      body.push(
        h(
          'p',
          { class: 'muted small' },
          t(info.b.families.matched.includes(a.family) ? 'br.none' : 'br.noMatch', { ref: a.ref, url }),
        ),
      )
    if (others.length)
      body.push(
        h('p', { class: 'small' }, t(info.found.length ? 'br.others' : 'br.all')),
        h(
          'ul',
          { class: 'br-list' },
          others.map((p) => brProfileRow(a, p)),
        ),
      )
    body.push(h('p', { class: 'muted small' }, t('br.local')))
    foot.unshift(
      h(
        'button',
        { class: 'btn', type: 'button', disabled: br.busy, onclick: () => brSwitch(false) },
        t('br.disable'),
      ),
    )
  }
  if (br.error) body.push(errorNote(br.error, null))
  setKids(dlg.el, dialogFrame(t(reset ? 'reset.in.title' : 'br.title') + ' · ' + a.ref, a.family, body, foot))
}
// How to get a Host that cannot run: the sentence, then on its own line the install command to copy (with the
// install page next to it) when the Family has one; without a command the sentence ends with the page's link.
function hostNote(fam) {
  const cmdLine = () =>
    h(
      'div',
      { class: 'note-line note-cmd' },
      codeCopy(fam.installCommand),
      link(t('acct.installDocs'), fam.installUrl),
    )
  if (fam.brokenBin) {
    const text = tx('acct.brokenHost', { host: fam.title, path: h('code', null, fam.brokenBin) })
    return fam.installCommand
      ? [h('div', { class: 'note-line' }, text), cmdLine()]
      : [h('div', { class: 'note-line' }, text, ' ', link(t('acct.installIt'), fam.installUrl) || '')]
  }
  if (fam.installCommand)
    return [h('div', { class: 'note-line' }, tx('acct.installHostCmd', { host: fam.title })), cmdLine()]
  return tx('acct.installHost', { host: fam.title, link: link(t('acct.installIt'), fam.installUrl) || '' })
}
function notes(a) {
  const fam = family(a.family)
  const out = []
  // A read error says why and what to do next: its reason is on screen, the settings file opens from here when the
  // reason names it, and an AI can fix it.
  if (a.error) {
    const item = settingsItem(a)
    const file = item && a.error.includes(family(a.family).settingsFile) ? item : null
    out.push(
      h(
        'div',
        { class: 'note note-fail note-read' },
        h('b', null, t('acct.readError')),
        h('span', { class: 'mono small read-why' }, a.error),
        h('span', null, t('acct.readErrorNext')),
        file
          ? h(
              'button',
              {
                class: 'link-btn small',
                type: 'button',
                title: file.hint,
                onclick: (e) => {
                  e.stopPropagation()
                  file.run()
                },
              },
              file.label,
            )
          : null,
        BOOT.readOnly
          ? null
          : h(
              'button',
              {
                class: 'link-btn small',
                type: 'button',
                onclick: (e) => {
                  e.stopPropagation()
                  openAsk({ text: t('acct.readErrorAsk', { ref: a.ref, error: a.error }) })
                },
              },
              t('acct.readErrorAi'),
            ),
      ),
    )
  }
  if (a.hostInstalled === false) out.push(h('div', { class: 'note note-warn' }, hostNote(fam)))
  return out.length ? h('div', { class: 'row-notes' }, out) : null
}
// What a row or card shows depends on more than the account (health, view preferences, language); the
// fingerprint covers what its click handlers use.
function rowSig(a) {
  return sig([
    a,
    healthOf(a.ref),
    isNext(a),
    ui.desktopRef === a.ref,
    ui.browserRef === a.ref,
    ui.resetRef === a.ref,
    ui.refreshRef === a.ref,
    ui.copied === a.ref,
    browserFor(a),
    prefs.hideEmail,
    isOpen(a),
    loginLead(a),
    isPinned(a),
    isHidden(a),
    famHidden(a.family),
  ])
}
// Whether the row sits in a login group (spec §3.21): its first row then shows the quota for all of them.
function inLogin(a) {
  return ui.loginRefs.has(a.ref)
}
// The group's first row, which shows the quota for all of them.
function loginLead(a) {
  return ui.loginRefs.get(a.ref) || null
}
// A row shows who the account is, its quota and its last use; a click opens the details under it (model, tokens,
// Health) and closes them again. The choice is kept in this browser's preferences.
function isOpen(a) {
  return prefs.open[a.ref] === true
}
function rowToggle(a) {
  const open = isOpen(a)
  const label = t(open ? 'row.collapse' : 'row.expand', { name: a.name })
  return h(
    'button',
    {
      class: 'icon-btn row-toggle',
      type: 'button',
      'aria-expanded': String(open),
      'aria-label': label,
      title: label,
      onclick: (e) => {
        e.stopPropagation()
        toggleRow(a)
      },
    },
    icon('chevron', 'chev'),
  )
}
// The whole account cell (and a folded row anywhere) folds and opens it, not only the arrow; the buttons and links
// inside keep their own action, and a click that ends a text selection does nothing.
// A click folds the row unless it ended a drag that selects text; a selection left from before does not block it.
let downAt = null
document.addEventListener(
  'pointerdown',
  (e) => {
    downAt = { x: e.clientX, y: e.clientY }
  },
  true,
)
// A double click would select a word under the pointer as well as fold the row twice; keep the word unselected.
document.addEventListener('mousedown', (e) => {
  if (
    e.detail > 1 &&
    e.target instanceof Element &&
    e.target.closest('.fold-hit') &&
    !e.target.closest('input, select, textarea')
  )
    e.preventDefault()
})
function foldClick(a) {
  return foldHit(() => toggleRow(a))
}
function foldHit(run) {
  return (e) => {
    if (foldSkips(e.target)) return
    const dragged = downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4
    if (dragged && window.getSelection && String(window.getSelection())) return
    run()
  }
}
// Folding animates: the height eases while the details fade and the arrow turns. A click during the motion turns
// it around from where it is. Reduced motion just switches.
const EASE = 'cubic-bezier(.2, 0, 0, 1)'
const FOLD_MS = 220
const folding = new Set()
function rowDetails(el) {
  return [...el.querySelectorAll(':scope > .row-detail')]
}
function moving() {
  return !(REDUCED || document.hidden || !Element.prototype.animate)
}
// Eases el's height from 'from' to its current height (measured with the 'hide' parts out of the layout),
// fading 'parts' toward 'opacity'; 'done' runs at the end unless a newer fold took over.
function ease(el, from, hide, parts, opacity, done) {
  const run = el._fold
  const fades = parts.map((p) => +getComputedStyle(p).opacity)
  if (run) run.cancel()
  for (const p of hide) p.style.display = 'none'
  const to = el.getBoundingClientRect().height
  for (const p of hide) p.style.display = ''
  el.style.overflow = 'hidden'
  const anims = [
    el.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: FOLD_MS, easing: EASE }),
  ]
  parts.forEach((p, i) => {
    anims.push(
      p.animate([{ opacity: fades[i] }, { opacity }], {
        duration: FOLD_MS,
        easing: 'ease-out',
        fill: 'forwards',
      }),
    )
  })
  const me = {
    cancel: () => {
      for (const x of anims) x.cancel()
    },
  }
  el._fold = me
  folding.add(el)
  anims[0].finished.then(
    () => {
      if (el._fold !== me) return
      el._fold = null
      folding.delete(el)
      el.style.overflow = ''
      me.cancel()
      done()
    },
    () => {},
  )
}
// A row folds in place: only its arrow, class and details change, so the rest of the list is left alone.
function toggleRow(a) {
  const open = !isOpen(a)
  if (open) prefs.open[a.ref] = true
  else delete prefs.open[a.ref]
  savePrefs()
  const el = document.querySelector('#accounts [data-ref="' + CSS.escape(a.ref) + '"]')
  if (!(el instanceof HTMLElement)) {
    renderAccounts()
    return
  }
  const from = el.getBoundingClientRect().height
  const btn = el.querySelector('.row-toggle')
  if (btn) syncAttrs(btn, rowToggle(a))
  el.classList.toggle('row-open', open)
  // A Same Login row (ADR-0026) opens onto its directories.
  const ms = el.classList.contains('row-login')
    ? loginMembers(S.state.accounts.filter((x) => ui.loginRefs.get(x.ref) === a.ref))
    : null
  el.dataset.sig = ms ? sig(ms.map(rowSig)) : rowSig(a)
  let detail = rowDetails(el)[0]
  if (open && !detail) {
    detail = ms ? loginDetail(ms) : rowDetail(a)
    const more = el.querySelector(':scope > .row-end')
    el.insertBefore(detail, more ? more.nextSibling : null)
    detail.style.opacity = '0'
  }
  if (!detail) return
  if (!moving()) {
    if (!open) detail.remove()
    return
  }
  ease(el, from, open ? [] : [detail], [detail], open ? 1 : 0, () => {
    if (!open) detail.remove()
  })
  detail.style.opacity = ''
}
function groupParts(el) {
  return [...el.querySelectorAll(':scope > :not(.group-head)')].filter((x) => x instanceof HTMLElement)
}
// A group closes on the page as it is and renders when the motion ends; it opens by rendering its body first.
function toggleGroup(key, domKey) {
  const find = () => document.querySelector('#accounts > [data-key="' + CSS.escape(domKey) + '"]')
  const el = find()
  const btn = el?.querySelector('.group-head .group-toggle')
  const open = btn ? btn.getAttribute('aria-expanded') !== 'true' : prefs.collapsed[key] === true
  if (open) delete prefs.collapsed[key]
  else prefs.collapsed[key] = true
  savePrefs()
  if (!el || !moving()) {
    renderAccounts()
    return
  }
  const from = el.getBoundingClientRect().height
  if (!open) {
    btn.setAttribute('aria-expanded', 'false')
    const parts = groupParts(el)
    ease(el, from, parts, parts, 0, renderAccounts)
    return
  }
  // Turned around while closing: the body is still there.
  if (el._fold) {
    btn.setAttribute('aria-expanded', 'true')
    ease(el, from, [], groupParts(el), 1, renderAccounts)
    return
  }
  renderAccounts()
  const now = find()
  if (!now) return
  const parts = groupParts(now)
  for (const p of parts) p.style.opacity = '0'
  const chev = now.querySelector('.group-head .chev')
  if (chev)
    chev.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(90deg)' }], {
      duration: FOLD_MS,
      easing: EASE,
    })
  ease(now, from, [], parts, 1, () => {})
  for (const p of parts) p.style.opacity = ''
}
// The Account 'sideby next <family>' would pick; the server ranks it with the CLI's rule (spec §3.13).
// "Suggested": a click says what it means and offers the command, instead of copying without a word.
function nextTag(a) {
  const b = h(
    'button',
    {
      class: 'tag tag-ok tag-btn',
      type: 'button',
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      title: t(nextWhyKey(a), { title: famTitle(a) }),
    },
    t('acct.next'),
  )
  b.addEventListener('click', (e) => {
    e.stopPropagation()
    openPopover(b, 'next', t('acct.next'), () => [
      h('p', { class: 'next-why' }, t(nextWhyKey(a), { title: famTitle(a) })),
      nextRunning(a) ? h('p', { class: 'next-why' }, tn('acct.nextRunning', nextRunning(a))) : null,
      h(
        'button',
        {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => {
            closeMenu(true)
            copyText('sideby next ' + a.family)
          },
        },
        icon('copy'),
        t('acct.nextCopy'),
      ),
      h('code', { class: 'next-cmd' }, 'sideby next ' + a.family),
    ])
  })
  return b
}
function isNext(a) {
  return Boolean(S.state?.handoff && S.state.handoff[a.family] === a.ref)
}
// Sessions already running on the Next pick's login (ADR-0083); 0 when none or not known.
function nextRunning(a) {
  return S.state?.handoffRunning?.[a.family] || 0
}
// Why the pick goes first, as the Panel state says (ADR-0083); the general line when it says nothing.
function nextWhyKey(a) {
  const why = S.state?.handoffReason?.[a.family]
  const keys = {
    expiring: 'acct.nextWhyExpiring',
    room: 'acct.nextWhyRoom',
    tight: 'acct.nextWhyTight',
    unknown: 'acct.nextWhyUnknown',
  }
  return keys[why] || 'acct.nextWhy'
}
function row(a, now, cols) {
  if (ui.arrange) return arrangeRow(a, [a])
  const open = isOpen(a)
  const email = emailLine(a)
  return withMenu(
    h(
      'div',
      {
        class: 'row fold-hit' + (open ? ' row-open' : '') + (a.error ? ' row-error' : ''),
        role: 'listitem',
        'data-ref': a.ref,
        'data-key': a.ref,
        'data-sig': rowSig(a),
        onclick: foldClick(a),
      },
      h(
        'div',
        { class: 'ident' },
        rowToggle(a),
        badge(a.family, 'sm'),
        h('div', { class: 'ident-text' }, nameLine(a), metaLine(email || subLine(a), a)),
      ),
      quotaBlock(a, now, cols),
      lastUsed(a),
      h('div', { class: 'row-end' }, deskButton(a), runButton(a), moreButton(a)),
      open ? rowDetail(a) : null,
      notes(a),
    ),
    (anchor) => accountMenu(a, anchor),
  )
}
// What a right-click on el opens (see openContextMenu).
function withMenu(el, open) {
  el.sidebyMenu = open
  return el
}
// Directories signed in as one login (spec §3.21, ADR-0026) are one row: the vendor counts one quota, so the row
// shows it once, with the email and the newest use; opening it lists each directory with its own short command,
// last use, tokens, Health, a button that copies its start command and its own menu.
// The directory that names a Same Login row: the one the user put first (Display Order), else the main one, else
// the first by name.
function loginMembers(members) {
  const order = accountOrder(members[0].family) || []
  const at = (m) => {
    const i = order.indexOf(m.name)
    return i < 0 ? Infinity : i
  }
  return members
    .slice()
    .sort(
      (x, y) =>
        at(x) - at(y) ||
        Number(Boolean(y.isMain)) - Number(Boolean(x.isMain)) ||
        x.name.localeCompare(y.name, undefined, { numeric: true }),
    )
}
// Names the row after another directory: puts it just before the current one in the Display Order.
function showLoginAs(ms, m) {
  const before = displayOf()
  const next = copyDisplay(before)
  const names = allNames(m.family).filter((n) => n !== m.name)
  names.splice(Math.max(0, names.indexOf(ms[0].name)), 0, m.name)
  next.accounts[m.family] = names
  saveDisplay(before, next)
}
function newestOf(members) {
  const at = (m) => {
    const v = Date.parse((m.usage && m.usage.status === 'ok' && m.usage.lastActivityAt) || '')
    return Number.isFinite(v) ? v : -1
  }
  return members.reduce((x, y) => (at(y) > at(x) ? y : x))
}
function loginRow(members, now, cols) {
  const ms = loginMembers(members)
  const a = ms[0]
  if (ui.arrange) return arrangeRow(a, ms)
  const open = isOpen(a)
  const email = emailLine(a)
  return withMenu(
    h(
      'div',
      {
        class: 'row row-login fold-hit' + (open ? ' row-open' : '') + (a.error ? ' row-error' : ''),
        role: 'listitem',
        'aria-label': t('login.label', { names: ms.map((m) => m.name).join(', ') }),
        'data-ref': a.ref,
        'data-key': loginKey(ms.map((m) => m.ref)),
        'data-sig': sig(ms.map(rowSig)),
        onclick: foldClick(a),
      },
      h(
        'div',
        { class: 'ident' },
        rowToggle(a),
        badge(a.family, 'sm'),
        h('div', { class: 'ident-text' }, nameLine(a, ms), metaLine(email || subLine(a), newestOf(ms))),
      ),
      quotaBlock(a, now, cols),
      lastUsed(newestOf(ms)),
      h('div', { class: 'row-end' }, deskButton(a, ms), runButton(a), loginMoreButton(ms)),
      open ? loginDetail(ms) : null,
      notes(a),
    ),
    (anchor) => loginMenu(ms, anchor),
  )
}
function loginDetail(ms) {
  return h(
    'div',
    { class: 'row-detail login-detail' },
    h('p', { class: 'rd-note' }, t('login.explain')),
    browserItem(ms[0]),
    h(
      'div',
      { class: 'login-dirs', role: 'list' },
      ms.map((m) => {
        const run = 'sideby run ' + m.ref
        return withMenu(
          h(
            'div',
            { class: 'login-dir', role: 'listitem', 'data-ref': m.ref },
            h(
              'div',
              { class: 'ld-name' },
              h('span', { class: 'name' }, m.name),
              m.ref !== ms[0].ref ? attentionDot(m) : null,
              (m.aliases || []).slice(0, 3).map((x) => h('span', { class: 'tag tag-alias' }, x)),
            ),
            m.ref === ms[0].ref
              ? h('span', { class: 'tag ld-shown', title: t('login.shownHint') }, t('login.shown'))
              : BOOT.readOnly
                ? h('span')
                : h(
                    'button',
                    {
                      class: 'link-btn small',
                      type: 'button',
                      title: t('login.showAsHint', { name: m.name }),
                      onclick: () => showLoginAs(ms, m),
                    },
                    t('login.showAs'),
                  ),
            lastUsed(m),
            usageBlock(m),
            healthChip(m),
            h(
              'button',
              { class: 'btn btn-sm', type: 'button', title: run, onclick: () => copyText(run) },
              icon('terminal'),
              t('login.copyRun'),
            ),
            canMerge(m)
              ? h('span', { class: 'ld-other ld-links' }, useOtherButton(m), mergeButton(m))
              : useOtherButton(m),
            moreButton(m),
          ),
          (anchor) => accountMenu(m, anchor),
        )
      }),
    ),
  )
}
function sameLoginNote(a) {
  if (!a.sameLogin?.length || inLogin(a)) return null
  const names = a.sameLogin.map(refName).join(', ')
  return h(
    'div',
    { class: 'rd-note', title: t('acct.sameLoginHint', { names }) },
    t('acct.sameLogin', { names }),
    ' ',
    useOtherButton(a),
    ' ',
    mergeButton(a),
  )
}
// Gives one directory of a Same Login a login of its own (spec §3.21 "换个账号登录"): its sign-in, in a terminal.
function useOtherButton(a) {
  return h(
    'button',
    {
      class: 'link-btn small ld-other',
      type: 'button',
      title: t('login.useOtherHint', { name: a.name }),
      onclick: (e) => {
        e.stopPropagation()
        signIn(a)
      },
    },
    t('login.useOther'),
  )
}
function rowDetail(a) {
  const same = sameLoginNote(a)
  const b = browserInfo()
  const signIns = Boolean(b?.enabled && !BOOT.readOnly)
  // One panel of four cells: how it runs, its Chrome sign-in, tokens, health. Every row has every cell, so the
  // cells line up down the list; an account without a Chrome sign-in says so with a dash.
  return h(
    'div',
    { class: 'row-detail' + (signIns ? '' : ' rd-nobr') },
    h(
      'div',
      { class: 'rd-item rd-run' },
      h('span', { class: 'rd-label' }, t('row.runs')),
      h('div', { class: 'rd-val' }, subLine(a)),
      same,
    ),
    signIns
      ? browserItem(a) ||
          h(
            'div',
            { class: 'rd-item rd-browser' },
            h('span', { class: 'rd-label' }, t('row.browser')),
            h(
              'div',
              { class: 'br-line' },
              h('span', { class: 'rd-none' }, '—'),
              browserFor(a)
                ? h(
                    'button',
                    {
                      class: 'link-btn small',
                      type: 'button',
                      title: t('br.changeHint', { ref: a.ref }),
                      onclick: (e) => {
                        e.stopPropagation()
                        openBrowserDialog(a)
                      },
                    },
                    t('br.pick'),
                  )
                : null,
            ),
          )
      : null,
    h(
      'div',
      { class: 'rd-item rd-usage' },
      h('span', { class: 'rd-label' }, t('col.tokens', { n: BOOT.usageDays })),
      h('div', { class: 'rd-val' }, usageBlock(a)),
    ),
    h(
      'div',
      { class: 'rd-item rd-health' },
      h('span', { class: 'rd-label' }, t('col.health')),
      h('div', { class: 'rd-val' }, healthChip(a)),
    ),
  )
}
// A card shows everything at once; it has room for it.
function card(a, now, cols) {
  // A Same Login shows as a link mark after the name (its note and "Use another account" are in the menu).
  const peers = a.sameLogin?.length ? [a, ...a.sameLogin.map((r) => ({ name: refName(r) }))] : null
  return withMenu(
    h(
      'article',
      {
        class: 'card' + (a.error ? ' card-error' : ''),
        'data-ref': a.ref,
        'data-key': a.ref,
        'data-sig': rowSig(a),
        'aria-label': a.ref,
      },
      h(
        'header',
        { class: 'card-head' },
        badge(a.family, 'sm'),
        nameLine(a, null, { linked: peers }),
        h('div', { class: 'row-end' }, moreButton(a)),
      ),
      // The last use follows who it is, as in the medium list; a card without one shows nothing there.
      h(
        'div',
        { class: 'card-id' },
        h(
          'div',
          { class: 'ident-meta' },
          emailLine(a) || subLine(a),
          a.usage && a.usage.status === 'ok' && a.usage.lastActivityAt ? lastUsed(a, 'last-inline') : null,
        ),
        emailLine(a) ? subLine(a) : null,
      ),
      notes(a),
      quotaBlock(a, now, cols),
      cardBrowser(a),
      // Tokens on the left, the row's own buttons on the right. A health problem shows in the label after the name
      // (it opens the same filter), so the foot does not say it again.
      h(
        'footer',
        { class: 'card-foot' },
        usageBlock(a),
        h('div', { class: 'card-side' }, deskButton(a), runButton(a)),
      ),
    ),
    (anchor) => accountMenu(a, anchor),
  )
}
// A Same Login as one card (spec §3.21), as the list shows it as one row: named after its first directory, the
// other directories listed under who it is, one quota, the tokens of all of them, one menu for all of them.
function loginCard(members, now, cols) {
  const ms = loginMembers(members)
  const a = ms[0]
  const newest = newestOf(ms)
  const email = emailLine(a)
  const usage = Object.assign({}, a, { usage: mergeUsage(ms.map((m) => m.usage)) })
  return withMenu(
    h(
      'article',
      {
        class: 'card card-login' + (a.error ? ' card-error' : ''),
        'data-ref': a.ref,
        'data-key': loginKey(ms.map((m) => m.ref)),
        'data-sig': sig(ms.map(rowSig)),
        'aria-label': t('login.label', { names: ms.map((m) => m.name).join(', ') }),
      },
      h(
        'header',
        { class: 'card-head' },
        badge(a.family, 'sm'),
        nameLine(a, ms),
        h('div', { class: 'row-end' }, loginMoreButton(ms)),
      ),
      h(
        'div',
        { class: 'card-id' },
        h(
          'div',
          { class: 'ident-meta' },
          email || subLine(a),
          newest.usage && newest.usage.status === 'ok' && newest.usage.lastActivityAt
            ? lastUsed(newest, 'last-inline')
            : null,
        ),
        email ? subLine(a) : null,
        h(
          'div',
          { class: 'card-dirs', title: t('login.explain') },
          h('span', { class: 'cd-label' }, t('login.also')),
          ms
            .slice(1)
            .map((m) =>
              h(
                'span',
                { class: 'tag tag-dir', title: 'sideby run ' + m.ref },
                m.name,
                (m.aliases || [])[0] ? h('span', { class: 'alias' }, (m.aliases || [])[0]) : null,
              ),
            ),
        ),
      ),
      notes(a),
      quotaBlock(a, now, cols),
      cardBrowser(a),
      h(
        'footer',
        { class: 'card-foot' },
        usageBlock(usage),
        h('div', { class: 'card-side' }, deskButton(a, ms), runButton(a)),
      ),
    ),
    (anchor) => loginMenu(ms, anchor),
  )
}
// A card's Chrome sign-in: one line, the browser user as a link that opens the website, then Change.
function cardBrowser(a) {
  const b = browserInfo()
  if (!b?.enabled || BOOT.readOnly || !browserFor(a)) return null
  const btn = browserButton(a)
  const chosen = browserChosen(a)
  return h(
    'div',
    { class: 'card-br', title: t('row.browser') },
    btn || h('span', { class: 'br-none' }, icon('globe', 'br-ico'), h('span', null, '—')),
    chosen ? h('span', { class: 'tag', title: t('br.chosenHint') }, t('br.chosen')) : null,
    h(
      'button',
      {
        class: 'link-btn small',
        type: 'button',
        title: t('br.changeHint', { ref: a.ref }),
        onclick: (e) => {
          e.stopPropagation()
          openBrowserDialog(a)
        },
      },
      t(btn ? 'br.change' : 'br.pick'),
    ),
  )
}
// The list's column titles, once per group under its header. Screen readers get each cell's own label instead.
function colHead(cols, list) {
  const left = prefs.quota === 'left'
  // A group where no account reports windows (no public source, quota off) keeps the columns but not their titles.
  const titled = list.some((a) => a.quota && a.quota.status === 'ok')
  return h(
    'div',
    { class: 'col-head', 'aria-hidden': 'true', 'data-key': 'cols' },
    h('span', { class: 'ch-id' }, t('col.account')),
    h(
      'span',
      { class: 'quota' },
      titled
        ? cols.map((c) => h('span', null, t(left ? 'col.left' : 'col.used', { label: winTitle(c) })))
        : null,
    ),
    h('span', { class: 'ch-last' }, t('col.last')),
    h('span', { class: 'ch-more' }),
  )
}
// Quota is on but no account of the Family has numbers yet: say what brings the first ones.
function waitingForQuota(fam) {
  const setup = setupFor(fam)
  // A plan that only adds the refresh (ADR-0056) means quota is already on.
  if (!setup || !(setup.plan.status === 'enabled' || setup.plan.upgrade)) return false
  const all = S.state.accounts.filter((a) => a.family === fam && a.kind !== 'api')
  const waiting = all.some(
    (a) => a.quota && a.quota.status === 'unavailable' && a.quota.reason === 'no-session',
  )
  const any = all.some((a) => a.quota && a.quota.status === 'ok')
  return waiting && !any
}
// The group's attention tag says who and why: with one Account its name and reason, and a click shows its row;
// with more, the count, each one's reason on hover, and a click shows only them (as the summary card does).
function attentionTag(needing, now) {
  // Red when one of them needs a fix or has a red quota bar, so the tag matches what the rows show.
  const lvl = needing.some(
    (a) => reasonsOf(a, now).includes('health-fail') || quotaHighLevel(a, now, FAIL, LONG.fail) === 'fail',
  )
    ? 'fail'
    : 'warn'
  if (needing.length === 1) {
    const a = needing[0]
    const label = a.name + ' · ' + whyOf(a, now)
    return h(
      'button',
      {
        class: 'tag tag-' + lvl + ' tag-btn',
        type: 'button',
        title: t('group.attentionShow', { name: a.name }),
        onclick: () => flashRow(a.ref),
      },
      label,
    )
  }
  const list = needing.map((a) => a.name + colon() + whyOf(a, now)).join('\n')
  return h(
    'button',
    {
      class: 'tag tag-' + lvl + ' tag-btn',
      type: 'button',
      title: list,
      'aria-pressed': String(ui.attention),
      onclick: () => {
        ui.attention = !ui.attention
        renderSummary()
        renderAccounts()
      },
    },
    tn('group.attention', needing.length),
  )
}
// ---------- Grok Bot windows (ADR-0019) ----------
// Windows of an app that signs in apart from every account, so they get a group of their own after the accounts.
// A new window gets the next free three-digit name; removing one asks inside its row first.
const APP_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/
// A plain bot glyph, not the grok mark: these windows are not grok (Grok Build) accounts.
function appBadge() {
  return h('span', { class: 'badge badge-sm badge-logo', 'aria-hidden': 'true' }, icon('bot'))
}
function appProfiles() {
  return S.state?.appProfiles || []
}
function appId(ref) {
  return String(ref).slice(0, String(ref).indexOf(':'))
}
function nextAppName(list) {
  const taken = new Set(list.map((p) => p.name))
  for (let i = 1; i < 1000; i++) {
    const n = String(i).padStart(3, '0')
    if (!taken.has(n)) return n
  }
  return ''
}
function appNameProblem(name) {
  if (!name) return t('app.nameEmpty')
  return APP_NAME.test(name) ? '' : t('app.nameBad')
}
function appRow(p) {
  const busy = ui.appBusy === p.ref
  const asking = ui.appRemove === p.ref
  const can = !BOOT.readOnly && p.installed
  const actions = !can
    ? null
    : asking
      ? h(
          'div',
          {
            class: 'row-actions app-actions',
            role: 'group',
            'aria-label': t('app.removeAsk', { ref: p.ref }),
          },
          h('span', { class: 'small' }, t('app.removeAsk', { ref: p.ref })),
          h(
            'button',
            { class: 'btn btn-sm btn-danger', type: 'button', disabled: busy, onclick: () => removeApp(p) },
            t(busy ? 'app.removing' : 'app.removeYes'),
          ),
          h(
            'button',
            {
              class: 'btn btn-sm btn-ghost',
              type: 'button',
              disabled: busy,
              onclick: () => {
                ui.appRemove = null
                renderAccounts()
              },
            },
            t('btn.cancel'),
          ),
        )
      : h(
          'div',
          { class: 'row-actions app-actions' },
          // The same screen button as an account's row end: open the window, or bring it to the front.
          h(
            'button',
            {
              class: 'icon-btn row-run row-desk' + (p.running ? ' is-open' : ''),
              type: 'button',
              disabled: Boolean(ui.appBusy),
              'data-tip': t(p.running ? 'app.showHint' : 'app.openHint', { app: p.app, ref: p.ref }),
              'aria-label':
                (busy ? t('desk.opening', { app: p.app }) : t(p.running ? 'app.show' : 'app.openBtn')) +
                ' (' +
                p.ref +
                ')',
              'aria-busy': busy ? 'true' : null,
              onclick: () => openApp(p.ref),
            },
            busy ? spinner() : icon('monitor'),
          ),
          p.isMain
            ? null
            : h(
                'button',
                {
                  class: 'btn btn-sm btn-ghost',
                  type: 'button',
                  disabled: p.running || Boolean(ui.appBusy),
                  title: t(p.running ? 'app.removeRunning' : 'app.removeHint', { app: p.app }),
                  'aria-label': t('app.remove') + ' (' + p.ref + ')',
                  onclick: () => {
                    ui.appRemove = p.ref
                    renderAccounts()
                  },
                },
                t('app.remove'),
              ),
        )
  return h(
    'div',
    {
      class: 'app-row',
      role: 'listitem',
      'data-ref': p.ref,
      'data-key': p.ref,
      'data-sig': sig([p, busy, asking, Boolean(ui.appBusy)]),
    },
    // A gap where an account row has its open arrow, so the marks and names line up with the accounts above.
    h(
      'div',
      { class: 'ident' },
      h('span', { class: 'app-gap', 'aria-hidden': 'true' }),
      appBadge(),
      h(
        'div',
        { class: 'ident-text' },
        h(
          'div',
          { class: 'ident-name' },
          h('span', { class: 'name' }, p.isMain ? t('app.mainName') : p.name),
          p.running
            ? h(
                'span',
                { class: 'tag tag-ok' },
                h('span', { class: 'dot dot-ok', 'aria-hidden': 'true' }),
                t('app.isOpen'),
              )
            : null,
          p.signedIn === true
            ? h('span', { class: 'tag', title: t('app.signedInHint') }, t('app.signedIn'))
            : p.signedIn === false
              ? h('span', { class: 'tag tag-warn', title: t('app.signedInHint') }, t('app.signedOut'))
              : null,
        ),
        h(
          'div',
          { class: 'ident-sub' },
          dots([
            h('span', { class: 'mono' }, p.ref),
            h('span', { class: 'muted' }, p.isMain ? t('app.mainData') : p.appData),
          ]),
        ),
      ),
    ),
    actions,
  )
}
function appFoot(list) {
  if (BOOT.readOnly || !list[0].installed) return null
  const n = ui.appNew
  if (!n)
    return h(
      'div',
      { class: 'app-foot', 'data-key': 'foot' },
      h(
        'button',
        {
          class: 'btn btn-sm',
          type: 'button',
          disabled: Boolean(ui.appBusy),
          onclick: () => {
            ui.appNew = { name: nextAppName(list) }
            renderAccounts()
            const el = $('app-new-name')
            if (el instanceof HTMLInputElement) {
              el.focus()
              el.select()
            }
          },
        },
        icon('plus'),
        t('app.another', { app: list[0].app }),
      ),
      h('span', { class: 'muted small' }, t('app.anotherHint')),
    )
  const input = h('input', {
    id: 'app-new-name',
    type: 'text',
    class: 'mono',
    value: n.name,
    maxlength: '32',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    'aria-label': t('app.nameLabel'),
    'aria-describedby': 'app-new-err',
  })
  const err = h('span', { id: 'app-new-err', class: 'field-error', role: 'status' })
  const go = h(
    'button',
    {
      class: 'btn btn-sm btn-primary',
      type: 'button',
      disabled: Boolean(appNameProblem(n.name)) || Boolean(ui.appBusy),
      onclick: () => createApp(list),
    },
    t('app.create'),
  )
  const sync = () => {
    n.name = input.value.trim()
    const problem = appNameProblem(n.name)
    const exists = list.some((p) => p.name === n.name)
    err.textContent =
      problem && input.value
        ? problem
        : exists
          ? t('app.exists', { ref: appId(list[0].ref) + ':' + n.name })
          : ''
    err.classList.toggle('field-note', !problem && exists)
    input.classList.toggle('invalid', Boolean(problem && input.value))
    go.disabled = Boolean(problem) || Boolean(ui.appBusy)
  }
  input.addEventListener('input', sync)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !appNameProblem(n.name)) {
      e.preventDefault()
      createApp(list)
    }
    if (e.key === 'Escape') {
      ui.appNew = null
      renderAccounts()
    }
  })
  return h(
    'div',
    { class: 'app-foot', 'data-key': 'foot-new' },
    h('label', { for: 'app-new-name', class: 'small' }, t('app.nameLabel')),
    h(
      'div',
      { class: 'app-new' },
      input,
      go,
      h(
        'button',
        {
          class: 'btn btn-sm btn-ghost',
          type: 'button',
          onclick: () => {
            ui.appNew = null
            renderAccounts()
          },
        },
        t('btn.cancel'),
      ),
    ),
    err,
    h('span', { class: 'muted small' }, t('app.newHint', { app: list[0].app })),
  )
}
function appGroup(list) {
  const app = list[0].app
  const id = appId(list[0].ref)
  ui.order.units[id] = list.map((p) => [p.name])
  const collapsed = prefs.collapsed['app:' + app] === true && !ui.arrange
  const bodyId = 'grp-app-' + app.replace(/[^a-zA-Z0-9_-]/g, '_')
  const head = h(
    'div',
    { class: 'group-head', 'data-key': ui.arrange ? 'head-arrange' : 'head' },
    dragHandle('family', id, id, app),
    h(
      'button',
      {
        class: 'group-toggle',
        type: 'button',
        disabled: ui.arrange ? true : undefined,
        'aria-expanded': String(!collapsed),
        'aria-controls': bodyId,
        title: t(collapsed ? 'group.expand' : 'group.collapse'),
        'aria-label': t('group.toggle', {
          title: app,
          count: String(list.length),
          action: t(collapsed ? 'group.expand' : 'group.collapse'),
        }),
        onclick: () => toggleGroup('app:' + app, 'app:' + app),
      },
      icon('chevron', 'chev'),
      appBadge(),
      h('span', { class: 'group-title' }, app),
      h('span', { class: 'group-count' }, String(list.length)),
    ),
    h(
      'div',
      { class: 'group-meta' },
      h('span', { class: 'muted small label-tip' }, t('app.apart'), tipRaw(app, t('app.apartTip', { app }))),
    ),
    list[0].installed
      ? null
      : h('div', { class: 'group-meta' }, h('span', { class: 'tag tag-warn' }, t('acct.notInstalled'))),
  )
  const body = collapsed
    ? null
    : h(
        'div',
        {
          class: 'rows',
          id: bodyId,
          role: 'list',
          'data-key': ui.arrange ? 'rows-arrange' : 'rows',
          'data-patch': '',
        },
        list.map((p) => (ui.arrange ? appArrangeRow(p, id) : appRow(p))),
      )
  return h(
    'section',
    {
      class: 'group group-list' + (collapsed ? ' is-collapsed' : '') + (ui.arrange ? ' is-arranging' : ''),
      'aria-label': app,
      'data-key': 'app:' + app,
      'data-fam': id,
      'data-patch': '',
    },
    head,
    body,
    collapsed || ui.arrange ? null : appFoot(list),
  )
}
// A desktop app window in the arrange mode: grip, mark, name, up and down.
function appArrangeRow(p, id) {
  const units = ui.order.units[id] || []
  const at = units.findIndex((u) => u[0] === p.name)
  const name = p.isMain ? t('app.mainName') : p.name
  return h(
    'div',
    {
      class: 'row row-arrange',
      role: 'listitem',
      'data-ref': p.ref,
      'data-key': 'arr:' + p.ref,
      'data-sig': sig([p.ref, at, units.length]),
    },
    h(
      'div',
      { class: 'ident' },
      dragHandle('account', id, p.name, name),
      appBadge(),
      h(
        'div',
        { class: 'ident-text' },
        h(
          'div',
          { class: 'ident-name' },
          h('span', { class: 'name' }, name),
          h('span', { class: 'muted small mono' }, p.ref),
        ),
      ),
    ),
    h(
      'div',
      { class: 'arrange-tools' },
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': t('order.up', { name }),
          title: t('order.up', { name }),
          disabled: at <= 0 ? true : undefined,
          onclick: () => moveUnit('account', id, at, at - 1, { focus: p.name, label: name, button: 'up' }),
        },
        icon('arrowUp'),
      ),
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': t('order.down', { name }),
          title: t('order.down', { name }),
          disabled: at >= units.length - 1 ? true : undefined,
          onclick: () => moveUnit('account', id, at, at + 1, { focus: p.name, label: name, button: 'down' }),
        },
        icon('arrowDown'),
      ),
    ),
  )
}
// Shown with the account groups unless a family filter or the attention filter is on; the search matches names.
function appGroups() {
  return appIds().map(appGroupFor).filter(Boolean)
}
// A desktop app's group, its windows in the Display Order (spec §3.25); none under a family or attention filter.
function appGroupFor(id) {
  if (prefs.family || ui.attention) return null
  const q = ui.query.trim().toLowerCase()
  const all = inDisplayOrder(
    appProfiles().filter((p) => appId(p.ref) === id),
    (p) => p.name,
    accountOrder(id),
  )
  const app = all.length ? all[0].app : ''
  const list = q && !app.toLowerCase().includes(q) ? all.filter((p) => p.ref.toLowerCase().includes(q)) : all
  return list.length ? appGroup(list) : null
}
async function openApp(ref) {
  if (ui.appBusy) return
  ui.appBusy = ref
  renderAccounts()
  let ok = false
  try {
    const r = await api('/api/app-profile/open', { ref })
    const text =
      r.action === 'started'
        ? t('app.started', { app: r.app, ref: r.ref })
        : r.action === 'focused'
          ? t('desk.focused', { app: r.app, ref: r.ref })
          : ''
    if (text) toast(text)
    for (const m of r.notices || []) toast(m, { kind: 'info', duration: 12000 })
    ok = true
  } catch (e) {
    toast(t('app.failed', { ref, msg: e.message }), { kind: 'fail' })
  }
  ui.appBusy = null
  if (ok) ui.appNew = null
  renderAccounts()
  load({ silent: true })
}
function createApp(list) {
  const n = ui.appNew
  if (!n || appNameProblem(n.name)) return
  openApp(appId(list[0].ref) + ':' + n.name)
}
async function removeApp(p) {
  if (ui.appBusy) return
  ui.appBusy = p.ref
  renderAccounts()
  try {
    await api('/api/app-profile/remove', { ref: p.ref })
    toast(t('app.removed', { ref: p.ref }))
  } catch (e) {
    toast(t('app.removeFailed', { ref: p.ref, msg: e.message }), { kind: 'fail' })
  }
  ui.appBusy = null
  ui.appRemove = null
  renderAccounts()
  load({ silent: true })
}
function group(fam, list, total, now, cols) {
  const info = family(fam)
  const filtering = Boolean(ui.query.trim()) || ui.attention
  const collapsed = !filtering && prefs.collapsed[fam] === true
  const needing = list.filter((a) => reasonsOf(a, now).length)
  const need = needing.length
  const setup = setupFor(fam)
  const off = list.some(
    (a) => a.quota && a.quota.status === 'unavailable' && a.quota.reason === 'not-enabled',
  )
  const bodyId = 'grp-' + fam.replace(/[^a-zA-Z0-9_-]/g, '_')
  // The arrange mode shows every group open, as a short list, in either view (spec §3.25).
  const cards = prefs.view === 'cards' && !ui.arrange
  const collapsedNow = collapsed && !ui.arrange
  ui.order.units[fam] = loginClusters(list).map((x) => (Array.isArray(x) ? x.map((a) => a.name) : [x.name]))
  const head = h(
    'div',
    { class: 'group-head', 'data-key': ui.arrange ? 'head-arrange' : 'head' },
    dragHandle('family', fam, fam, info.title),
    h(
      'button',
      {
        class: 'group-toggle',
        type: 'button',
        disabled: ui.arrange ? true : undefined,
        'aria-expanded': String(!collapsedNow),
        'aria-controls': bodyId,
        title: t(collapsed ? 'group.expand' : 'group.collapse'),
        'aria-label': t('group.toggle', {
          title: info.title,
          count: list.length === total ? String(total) : list.length + ' / ' + total,
          action: t(collapsed ? 'group.expand' : 'group.collapse'),
        }),
        onclick: () => toggleGroup(fam, 'g:' + fam),
      },
      icon('chevron', 'chev'),
      badge(fam, 'sm'),
      h('span', { class: 'group-title' }, info.title),
      h(
        'span',
        { class: 'group-count' },
        list.length === total ? String(total) : list.length + ' / ' + total,
      ),
    ),
    h(
      'div',
      { class: 'group-meta' },
      waitingForQuota(fam)
        ? h(
            'span',
            { class: 'group-wait', role: 'status' },
            h('span', { class: 'pulse', 'aria-hidden': 'true' }),
            t('quota.waiting', { host: info.title }),
          )
        : null,
      need ? attentionTag(needing, now) : null,
      off && setup && setup.plan.status === 'ready' && !BOOT.readOnly
        ? h(
            'span',
            { class: 'group-quota' },
            h('span', { class: 'muted small' }, t('quota.turnOnFamilyNote', { host: info.title })),
            h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                title: setup.summary,
                'aria-label': t('quota.turnOnFamilyLabel', { host: info.title }),
                onclick: () => openSetup(fam),
              },
              t('quota.turnOnFamily'),
            ),
          )
        : null,
      off && setup && setup.plan.status === 'blocked'
        ? h(
            'span',
            { class: 'muted small label-tip' },
            t('quota.blocked'),
            tipRaw(t('quota.blocked'), setup.plan.message),
          )
        : null,
      hiddenMark(famHidden(fam)),
      ui.arrange && !BOOT.readOnly
        ? hideToggle(info.title, famHidden(fam), () => toggleHideFamily(fam))
        : null,
      ui.arrange ? null : pickHead(fam),
    ),
  )
  const body = collapsedNow
    ? null
    : cards
      ? h(
          'div',
          { class: 'grid', id: bodyId, 'data-key': 'cards', 'data-patch': '' },
          loginClusters(list).map((x) => (Array.isArray(x) ? loginCard(x, now, cols) : card(x, now, cols))),
        )
      : h(
          'div',
          {
            class: 'rows',
            id: bodyId,
            role: 'list',
            'data-key': ui.arrange ? 'rows-arrange' : 'rows',
            'data-patch': '',
          },
          loginClusters(list).map((x) => (Array.isArray(x) ? loginRow(x, now, cols) : row(x, now, cols))),
        )
  return h(
    'section',
    {
      class:
        'group' +
        (cards ? ' group-cards' : ' group-list') +
        (collapsedNow ? ' is-collapsed' : '') +
        (ui.arrange ? ' is-arranging' : '') +
        (famHidden(fam) ? ' is-hidden' : ''),
      'aria-label': info.title,
      'data-key': 'g:' + fam,
      'data-fam': fam,
      'data-patch': '',
    },
    head,
    collapsedNow || cards || ui.arrange ? null : colHead(cols, list),
    body,
  )
}
function emptyState() {
  const fams = S.state.families.slice().sort((x, y) => Number(y.installed) - Number(x.installed))
  return h(
    'div',
    { class: 'empty' },
    // The header's mark, cloned (page.ts takes it from core/brand-mark.ts).
    h(
      'span',
      { class: 'logo', 'aria-hidden': 'true' },
      document.querySelector('.brand .logo img')?.cloneNode(true) ?? null,
    ),
    h('h3', null, t('empty.title')),
    h('p', { class: 'muted' }, t('empty.body')),
    fams.length
      ? h(
          'ul',
          { class: 'host-list' },
          fams.map((f) =>
            h(
              'li',
              null,
              badge(f.id, 'sm'),
              h('span', null, f.title),
              f.installed
                ? h('span', { class: 'muted small' }, tx('empty.runOnce', { bin: h('code', null, f.bin) }))
                : f.installCommand
                  ? codeCopy(f.installCommand)
                  : link(t('empty.install'), f.installUrl, 'btn btn-sm'),
            ),
          ),
        )
      : h('p', { class: 'muted small' }, t('empty.noFamilies')),
    BOOT.readOnly
      ? null
      : h(
          'button',
          { class: 'btn btn-primary', type: 'button', onclick: () => openCreate(null) },
          icon('plus'),
          t('empty.create'),
        ),
    BOOT.readOnly
      ? null
      : h(
          'p',
          { class: 'muted small' },
          t('ai.emptyHint'),
          ' ',
          h(
            'button',
            {
              class: 'link-btn',
              type: 'button',
              onclick: () => openAsk({ task: 'account', context: { version: BOOT.version } }),
            },
            t('ask.title.account'),
          ),
        ),
  )
}
function clearFilters() {
  ui.query = ''
  ui.attention = false
  prefs.family = ''
  savePrefs()
  if (tb.search) tb.search.value = ''
  if (tb.family) tb.family.value = ''
  renderSummary()
  renderAccounts()
}
function noMatch() {
  return h(
    'div',
    { class: 'empty empty-sm' },
    h('h3', null, t('filter.none')),
    h(
      'p',
      { class: 'muted' },
      ui.query.trim() ? t('filter.noneQuery', { q: ui.query.trim() }) : t('filter.noneBody'),
    ),
    h('button', { class: 'btn', type: 'button', onclick: clearFilters }, t('filter.clear')),
  )
}
function loadErrorBlock() {
  return h(
    'div',
    { class: 'empty empty-sm empty-fail', role: 'alert' },
    h('h3', null, t('load.failed')),
    h('p', null, S.loadError.message),
    h(
      'button',
      { class: 'btn', type: 'button', onclick: () => load({ check: !S.report }) },
      icon('refresh'),
      t('btn.retry'),
    ),
  )
}
// ---------- Display Order and Pinned Accounts (spec §3.25) ----------
const PIN_MAX = 3
function displayOf() {
  return S.state?.display || {}
}
// Every Family id in the Display Order, the ones only accounts name (a plugin that failed) last.
function familyOrder() {
  const ids = S.state.families.map((f) => f.id)
  for (const a of S.state.accounts) if (!ids.includes(a.family)) ids.push(a.family)
  // Desktop apps with windows of their own (Grok Bot) take a place in the same order, after the tools by default.
  for (const id of appIds()) if (!ids.includes(id)) ids.push(id)
  return inDisplayOrder(ids, (x) => x, displayOf().families)
}
function appIds() {
  return [...new Set(appProfiles().map((p) => appId(p.ref)))]
}
function isAppGroup(id) {
  return appIds().includes(id) && !S.state.families.some((f) => f.id === id)
}
function accountOrder(fam) {
  return displayOf().accounts?.[fam]
}
function pinnedOf(fam) {
  return displayOf().pinned?.[fam] || []
}
function isPinned(a) {
  return pinnedIn(a, pinnedOf(a.family))
}
// Whether a shown unit (an account, or the directories of one login) is pinned.
function unitPinned(fam, unit) {
  const pins = pinnedOf(fam)
  return unit.some((n) => {
    const a = S.state.accounts.find((x) => x.family === fam && x.name === n)
    return a ? pinnedIn(a, pins) : pins.includes(n)
  })
}
// Pinned places taken in a Family: a Same Login pinned together counts once.
function pinnedUnits(fam) {
  const names = pinnedOf(fam)
  return loginClusters(S.state.accounts.filter((a) => a.family === fam && names.includes(a.name))).length
}
// Every account name of a Family, hidden ones too, in the Display Order.
function allNames(fam) {
  if (isAppGroup(fam))
    return inDisplayOrder(
      appProfiles()
        .filter((p) => appId(p.ref) === fam)
        .map((p) => p.name),
      (x) => x,
      accountOrder(fam),
    )
  return sortAccounts(
    S.state.accounts.filter((a) => a.family === fam),
    'manual',
    Date.now(),
    accountOrder(fam),
  ).map((a) => a.name)
}
function ordered() {
  const d = displayOf()
  return Boolean(d.families?.length || (d.accounts && Object.keys(d.accounts).length))
}
function copyDisplay(d) {
  return {
    families: d.families ? d.families.slice() : [],
    accounts: Object.assign({}, d.accounts || {}),
    pinned: Object.assign({}, d.pinned || {}),
    hiddenFamilies: d.hiddenFamilies ? d.hiddenFamilies.slice() : [],
    hidden: Object.assign({}, d.hidden || {}),
  }
}
// Shows next at once and writes it to the config. Writes go one at a time; a failed one puts back what the config
// last confirmed, never another write's unsaved state.
const displaySaves = { chain: Promise.resolve(), pending: 0, confirmed: null }
function saveDisplay(before, next, failKey = undefined) {
  if (!displaySaves.pending) displaySaves.confirmed = before
  displaySaves.pending++
  S.state.display = next
  renderDisplayed()
  const run = displaySaves.chain.then(async () => {
    try {
      const r = await api('/api/display-order', { display: next })
      displaySaves.confirmed = r.display
      if (S.state.display === next) S.state.display = r.display
      return true
    } catch (e) {
      // A newer write already on its way settles the screen; only the latest one puts things back.
      if (S.state.display === next) {
        S.state.display = displaySaves.confirmed
        renderDisplayed()
      }
      toast(t(failKey || 'order.failed', { msg: e.message }), { kind: 'fail' })
      return false
    } finally {
      displaySaves.pending--
    }
  })
  displaySaves.chain = run.then(
    () => {},
    () => {},
  )
  return run
}
// Pins or unpins an Account, with the other directories of its Same Login. A new pin goes last among the pinned.
function togglePin(a) {
  const before = displayOf()
  const next = copyDisplay(before)
  const names = [a.name].concat((a.sameLogin || []).map(refName))
  // Names of accounts that are gone are dropped on the way (spec §3.25).
  const list = pinnedOf(a.family).filter(
    (n) => !names.includes(n) && S.state.accounts.some((x) => x.family === a.family && x.name === n),
  )
  if (!isPinned(a)) {
    if (pinnedUnits(a.family) >= PIN_MAX) {
      toast(t('pin.full', { n: PIN_MAX }), { kind: 'fail' })
      return
    }
    list.push(...names.filter((n) => S.state.accounts.some((x) => x.family === a.family && x.name === n)))
  }
  next.pinned[a.family] = list
  saveDisplay(before, next, 'pin.failed')
}
// What the Display Order changes on screen: the accounts, and the counts and tool filter that leave Hidden ones out.
function renderDisplayed() {
  renderAccounts()
  renderSummary()
  renderFamilyFilter()
  renderPageChrome()
}

// ---------- Disabled Families and Accounts (ADR-0095) ----------
function disabledOf() {
  return S.state?.disabled || {}
}
function famDisabled(fam) {
  return (disabledOf().families || []).includes(fam)
}
function isDisabled(a) {
  return disabledIn(a, disabledOf())
}
async function undoDisable(undo) {
  if (BOOT.readOnly || !undo) return
  try {
    const r = await api('/api/disabled', { undo })
    S.state.disabled = r.disabled || {}
    renderDisplayed()
    toast(t('hp.undone'), { kind: 'ok' })
    load({ silent: true })
  } catch (e) {
    toast(t('disable.failed', { msg: e.message }), { kind: 'fail' })
  }
}
async function toggleDisable(target, disable, label) {
  if (BOOT.readOnly) return
  try {
    const r = await api('/api/disabled', { target, disable })
    S.state.disabled = r.disabled || {}
    renderDisplayed()
    toast(t(disable ? 'disable.pausedToast' : 'disable.resumedToast', { target: label }), {
      action: r.undo ? { label: t('order.undo'), run: () => undoDisable(r.undo) } : null,
    })
    load({ silent: true })
  } catch (e) {
    toast(t('disable.failed', { msg: e.message }), { kind: 'fail' })
  }
}
function disableItems(a) {
  if (BOOT.readOnly) return []
  const title = family(a.family).title
  if (famDisabled(a.family)) {
    return [
      {
        icon: 'play',
        label: t('disable.resumeFamily', { title }),
        run: () => toggleDisable(a.family, false, title),
      },
      { icon: 'pause', label: t('disable.account'), run: () => toggleDisable(a.ref, true, a.ref) },
    ]
  }
  return [
    { icon: 'pause', label: t('disable.account'), run: () => toggleDisable(a.ref, true, a.ref) },
    a.kind === 'api'
      ? null
      : {
          icon: 'pause',
          label: t('disable.family', { title }),
          run: () => toggleDisable(a.family, true, title),
        },
  ].filter(Boolean)
}
function disabledBar() {
  const d = disabledOf()
  const fams = d.families || []
  const accEntries = Object.keys(d.accounts || {}).flatMap((fam) =>
    (d.accounts[fam] || []).map((name) => ({ fam, name, ref: fam + ':' + name })),
  )
  if (!fams.length && !accEntries.length) return null
  const apiActiveCounts = {}
  const chips = fams
    .map((fam) => {
      const title = family(fam).title
      const kept = d.keep?.[fam] ? d.keep[fam].length : 0
      const apiCount = (S.state?.accounts || []).filter(
        (a) => a.family === fam && a.kind === 'api' && !isDisabled(a),
      ).length
      apiActiveCounts[fam] = apiCount
      const meta = kept
        ? tn('disable.keptCount', kept)
        : apiCount
          ? tn('disable.apiActive', apiCount)
          : t('disable.subsOnly')
      return h(
        'span',
        { class: 'disabled-item', 'data-key': 'dis-fam:' + fam },
        h('span', { class: 'mono' }, title),
        h('span', { class: 'disabled-item-meta' }, meta),
        BOOT.readOnly
          ? null
          : h(
              'button',
              { class: 'btn btn-sm', type: 'button', onclick: () => toggleDisable(fam, false, title) },
              icon('play'),
              t('disable.resumeBtn'),
            ),
      )
    })
    .concat(
      accEntries.map((item) =>
        h(
          'span',
          { class: 'disabled-item', 'data-key': 'dis-acc:' + item.ref },
          h('span', { class: 'mono' }, item.ref),
          BOOT.readOnly
            ? null
            : h(
                'button',
                {
                  class: 'btn btn-sm',
                  type: 'button',
                  onclick: () => toggleDisable(item.ref, false, item.ref),
                },
                icon('play'),
                t('disable.resumeBtn'),
              ),
        ),
      ),
    )
  return h(
    'div',
    {
      class: 'disabled-bar',
      'data-key': 'disabled-bar',
      'data-sig': sig([
        fams.join(','),
        accEntries.map((x) => x.ref).join(','),
        JSON.stringify(d.keep || {}),
        JSON.stringify(apiActiveCounts),
        BOOT.readOnly,
        lang,
      ]),
    },
    h('span', { class: 'disabled-bar-title' }, icon('pause'), t('disable.barTitle')),
    h('div', { class: 'disabled-bar-items' }, chips),
  )
}
function allDisabledState() {
  return h(
    'div',
    { class: 'empty empty-sm', 'data-key': 'all-disabled' },
    h('h3', null, t('disable.allTitle')),
    h('p', { class: 'muted' }, t('disable.allBody')),
  )
}

// ---------- Hidden Families and Accounts (spec §3.25) ----------
// Display only: a hidden Account still starts, shows in History and can be picked by a Handoff.
function isHidden(a) {
  return hiddenIn(a, displayOf())
}
function famHidden(fam) {
  return (displayOf().hiddenFamilies || []).includes(fam)
}
function hiddenOf(fam) {
  return displayOf().hidden?.[fam] || []
}
function visibleAccounts() {
  return S.state.accounts.filter((a) => !isDisabled(a) && !isHidden(a))
}
// The accounts the list shows: the arrange mode and "Show hidden" bring the hidden ones back, marked.
function listedAccounts() {
  const active = S.state.accounts.filter((a) => !isDisabled(a))
  return ui.arrange || ui.showHidden ? active : visibleAccounts()
}
function afterHide(hide, name, undo) {
  // Hiding from the list itself makes the row go away; the toast says where it went and offers it back.
  if (hide && !ui.arrange && !ui.showHidden)
    toast(t('hide.done', { name }), { action: { label: t('order.undo'), run: undo } })
}
// Hides or shows an Account, with the other directories of its Same Login.
function toggleHide(a) {
  const before = displayOf()
  const next = copyDisplay(before)
  const names = [a.name].concat((a.sameLogin || []).map(refName))
  const exists = (n) => S.state.accounts.some((x) => x.family === a.family && x.name === n)
  const list = hiddenOf(a.family).filter((n) => !names.includes(n) && exists(n))
  const hide = !hiddenIn(a, { hidden: displayOf().hidden })
  if (hide) {
    list.push(...names.filter(exists))
    if (!ui.arrange) ui.showHidden = false
  }
  next.hidden[a.family] = list
  saveDisplay(before, next, 'hide.failed').then((ok) => {
    if (ok) afterHide(hide, a.ref, () => toggleHide(a))
  })
}
function toggleHideFamily(fam) {
  const before = displayOf()
  const next = copyDisplay(before)
  const hide = !famHidden(fam)
  if (hide && !ui.arrange) ui.showHidden = false
  next.hiddenFamilies = hide ? next.hiddenFamilies.concat(fam) : next.hiddenFamilies.filter((x) => x !== fam)
  saveDisplay(before, next, 'hide.failed').then((ok) => {
    if (ok) afterHide(hide, family(fam).title, () => toggleHideFamily(fam))
  })
}
// The row menu's items: hide this account, or all of its tool; on a hidden row, show it again.
function hideItems(a) {
  if (BOOT.readOnly) return []
  const title = family(a.family).title
  if (famHidden(a.family))
    return [{ icon: 'eye', label: t('hide.showFamily', { title }), run: () => toggleHideFamily(a.family) }]
  if (isHidden(a)) return [{ icon: 'eye', label: t('hide.showAccount'), run: () => toggleHide(a) }]
  return [
    { icon: 'eyeOff', label: t('hide.account'), run: () => toggleHide(a) },
    { icon: 'eyeOff', label: t('hide.family', { title }), run: () => toggleHideFamily(a.family) },
  ]
}
// A hidden row or group says so while "Show hidden" or the arrange mode brings it back.
function hiddenMark(on) {
  return on ? h('span', { class: 'chip chip-sm hidden-chip' }, icon('eyeOff'), t('hide.mark')) : null
}
// The eye in the arrange mode: one click hides or shows the Family or the Account (with its Same Login).
function hideToggle(label, hidden, run) {
  const text = t(hidden ? 'hide.showName' : 'hide.hideName', { name: label })
  return h(
    'button',
    {
      class: 'icon-btn hide-btn' + (hidden ? ' is-on' : ''),
      type: 'button',
      'aria-pressed': String(hidden),
      'aria-label': text,
      title: text,
      onclick: (e) => {
        e.stopPropagation()
        run()
      },
    },
    icon(hidden ? 'eyeOff' : 'eye'),
  )
}
function toggleShowHidden() {
  ui.showHidden = !ui.showHidden
  renderFamilyFilter()
  renderAccounts()
}
// Everything is hidden: say so, instead of the first-run screen that would suggest the accounts are gone.
function allHiddenState() {
  return h(
    'div',
    { class: 'empty empty-sm', 'data-key': 'all-hidden' },
    h('h3', null, t('hide.allTitle')),
    h('p', { class: 'muted' }, t('hide.allBody')),
    h(
      'button',
      { class: 'btn', type: 'button', onclick: BOOT.readOnly ? toggleShowHidden : startArrange },
      icon('eye'),
      t('hide.show'),
    ),
  )
}
function removeItem(a) {
  if (BOOT.readOnly) return null
  if (a.isMain) return { icon: 'trash', label: t('remove.menu'), disabled: true, title: t('remove.mainHint') }
  return { icon: 'trash', label: t('remove.menu'), danger: true, run: () => openRemoveAccount(a) }
}
const rmState = { account: null, loading: false, busy: false, plan: null, error: null }
async function openRemoveAccount(a) {
  rmState.account = a
  rmState.loading = true
  rmState.busy = false
  rmState.plan = null
  rmState.error = null
  showDialog('remove')
  dlg.onClose = () => {
    rmState.account = null
    rmState.plan = null
    rmState.error = null
    rmState.loading = false
    rmState.busy = false
  }
  renderRemoveAccount()
  try {
    const r = await api('/api/accounts/remove', { ref: a.ref, confirm: false })
    if (rmState.account && rmState.account.ref === a.ref) rmState.plan = r.plan
  } catch (e) {
    if (rmState.account && rmState.account.ref === a.ref) rmState.error = e.message
  } finally {
    if (rmState.account && rmState.account.ref === a.ref) {
      rmState.loading = false
      renderRemoveAccount()
    }
  }
}
async function confirmRemoveAccount() {
  const a = rmState.account
  if (!a || rmState.busy || rmState.loading || rmState.plan?.blocked) return
  rmState.busy = true
  dlg.busy = true
  renderRemoveAccount()
  try {
    const r = await api('/api/accounts/remove', { ref: a.ref, confirm: true })
    dlg.busy = false
    dlg.el.close()
    toast(t('remove.done', { ref: r.removed.ref, to: r.removed.trashedTo }))
    load({ silent: true })
  } catch (e) {
    rmState.busy = false
    dlg.busy = false
    rmState.error = e.message
    renderRemoveAccount()
  }
}
function renderRemoveAccount() {
  const a = rmState.account
  if (!a) return
  const p = rmState.plan
  const body = []
  if (rmState.loading) {
    body.push(h('p', { class: 'muted' }, spinner(), ' ', t('remove.loading')))
  } else if (rmState.error) {
    body.push(h('p', { class: 'note-fail-text' }, rmState.error))
  } else if (p) {
    body.push(h('p', { class: 'muted' }, t('remove.intro')))
    if (p.blocked) body.push(h('p', { class: 'note-fail-text' }, p.blocked.message))
    const rows = [
      h(
        'div',
        { class: 'rm-row' },
        h('span', { class: 'rm-k' }, t('remove.dir')),
        h('code', { class: 'mono' }, p.dir),
      ),
    ]
    if (p.appData)
      rows.push(
        h(
          'div',
          { class: 'rm-row' },
          h('span', { class: 'rm-k' }, t('remove.appData')),
          h('code', { class: 'mono' }, p.appData),
        ),
      )
    if (p.configCleanup?.length)
      rows.push(
        h(
          'div',
          { class: 'rm-row' },
          h('span', { class: 'rm-k' }, t('remove.cleanup')),
          h('span', null, p.configCleanup.join(', ')),
        ),
      )
    body.push(h('div', { class: 'rm-list' }, rows))
    if (p.sameLogin?.length)
      body.push(
        h(
          'p',
          { class: 'muted small' },
          t('remove.sameLogin', { ref: p.ref, others: p.sameLogin.join(', ') }),
        ),
      )
  }
  const disabled = rmState.loading || rmState.busy || Boolean(rmState.error) || !p || Boolean(p.blocked)
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: rmState.busy, onclick: () => dlg.el.close() },
      t('btn.cancel'),
    ),
    h(
      'button',
      { class: 'btn btn-danger', type: 'button', disabled, onclick: confirmRemoveAccount },
      t(rmState.busy ? 'remove.busy' : 'remove.yes'),
    ),
  ]
  setKids(dlg.el, dialogFrame(t('remove.title', { ref: a.ref }), a.family, body, foot))
}

// ADR-0144 (spec §3.66): a Claude folder signed in as the same login as main can be folded into main. The dialog
// shows the plan before anything moves, the reason when it cannot be done, and what happened afterwards.
function canMerge(a) {
  return (
    !BOOT.readOnly && a.family === 'claude' && !a.isMain && (a.sameLogin || []).includes(a.family + ':main')
  )
}
function mergeItem(a) {
  if (!canMerge(a)) return null
  return { icon: 'swap', label: t('merge.menu'), title: t('merge.menuHint'), run: () => openMergeAccount(a) }
}
function mergeButton(a) {
  if (!canMerge(a)) return null
  return h(
    'button',
    {
      class: 'link-btn small',
      type: 'button',
      'data-key': 'merge-' + a.ref,
      title: t('merge.menuHint'),
      onclick: (e) => {
        e.stopPropagation()
        openMergeAccount(a)
      },
    },
    t('merge.menu'),
  )
}
const mgState = {
  account: null,
  loading: false,
  busy: false,
  plan: null,
  error: null,
  detail: null,
  done: null,
  changed: false,
  asked: 0,
}
function openMergeAccount(a) {
  Object.assign(mgState, {
    account: a,
    loading: true,
    changed: false,
    busy: false,
    plan: null,
    error: null,
    detail: null,
    done: null,
  })
  showDialog('merge')
  dlg.onClose = () => {
    const into = mgState.done?.into
    const row = () =>
      into ? document.querySelector('#accounts [data-ref="' + CSS.escape(into) + '"]') : null
    const from = row()?.getBoundingClientRect().height
    Object.assign(mgState, {
      account: null,
      loading: false,
      busy: false,
      plan: null,
      error: null,
      detail: null,
      done: null,
    })
    // WHY: rows skip background renders while a dialog is open; a merged folder leaves the list as the dialog closes,
    // and the row it was under eases to its new height instead of jumping.
    renderAccounts()
    const el = row()
    if (from && el instanceof HTMLElement && moving()) ease(el, from, [], [], 1, () => {})
  }
  renderMergeAccount()
  loadMergePlan()
}
async function loadMergePlan() {
  const a = mgState.account
  if (!a) return
  mgState.loading = true
  mgState.error = null
  mgState.detail = null
  renderMergeAccount()
  // WHY: the dialog may be closed and opened again for the same folder while an older answer is on its way.
  const asked = ++mgState.asked
  const mine = () => mgState.account === a && mgState.asked === asked
  try {
    const r = await api('/api/accounts/merge', { ref: a.ref, confirm: false })
    if (mine()) mgState.plan = r.plan
  } catch (e) {
    if (mine()) mgState.error = e.message
  } finally {
    if (mine()) {
      mgState.loading = false
      renderMergeAccount()
    }
  }
}
async function confirmMergeAccount() {
  const a = mgState.account
  if (!a || mgState.busy || mgState.loading || !mgState.plan || mgState.plan.blocked) return
  mgState.busy = true
  dlg.busy = true
  renderMergeAccount()
  mgState.changed = false
  let refused = false
  let changed = false
  try {
    const r = await api('/api/accounts/merge', {
      ref: a.ref,
      confirm: true,
      fingerprint: mgState.plan.fingerprint,
    })
    mgState.done = r.merged
  } catch (e) {
    const stopped = Boolean(e.code?.startsWith('merge-incomplete'))
    const said = stopped || e.code === 'merge-busy'
    mgState.error = said ? t('merge.why.' + e.code, { name: a.name }) : e.message
    mgState.detail = stopped ? e.message : null
    refused = Boolean(e.code) && !said
    changed = e.code === 'merge-changed'
  }
  mgState.busy = false
  dlg.busy = false
  // WHY: a refusal met only at the merge (a session started since the plan) is shown as the plan shows it, in the
  // page's language; the server's sentence is the CLI's and stays only when the new plan no longer says why.
  if (refused) {
    const why = mgState.error
    await loadMergePlan()
    if (changed) mgState.changed = mgState.account === a
    else if (mgState.account === a && mgState.plan && !mgState.plan.blocked && !mgState.error)
      mgState.error = why
  }
  renderMergeAccount()
  load({ silent: true })
}
// ADR-0144: the config entries the plan names, in words; one this page does not know is shown as sideby names it.
function mergeCleaned(entry) {
  if (entry === 'display') return t('merge.clean.display')
  if (entry === 'quota cache') return t('merge.clean.quota')
  return entry.startsWith('accounts.') ? t('merge.clean.args') : entry
}
// ADR-0144: the system trash has no path, so sideby answers with these words; the page says them in its language.
function mergePlace(to) {
  return to === 'the trash' ? t('merge.inTrash') : to
}
function mergeAlso(r) {
  const keys = ['ask', 'pinned', 'handoff', 'crossOrganization'].filter((k) => r[k])
  return keys.map((k) => t('merge.also.' + k)).join(t('merge.sep'))
}
function mergeRow(key, value) {
  return h('div', { class: 'rm-row' }, h('span', { class: 'rm-k' }, key), h('span', null, value))
}
function renderMergeAccount() {
  const a = mgState.account
  if (!a) return
  const p = mgState.plan
  const d = mgState.done
  const body = []
  if (d) {
    body.push(
      h(
        'p',
        null,
        d.resumed ? t('merge.done.resumed', { name: a.name }) : tn('merge.done.sessions', d.sessions),
      ),
    )
    const notes = []
    if (d.sessionsThere) notes.push(tn('merge.done.there', d.sessionsThere))
    if (d.memory.files) notes.push(tn('merge.done.memory', d.memory.projects))
    if (d.renamed.length)
      notes.push(
        tn('merge.done.renamed', d.renamed.length, {
          names:
            d.renamed
              .slice(0, 2)
              .map((x) => x.to)
              .join(t('merge.sep')) + (d.renamed.length > 2 ? t('merge.sep') + '…' : ''),
        }),
      )
    if (d.repointed.aliases.length)
      notes.push(t('merge.done.aliases', { names: d.repointed.aliases.join(t('merge.sep')) }))
    const also = mergeAlso(d.repointed)
    if (also) notes.push(t('merge.done.also', { what: also }))
    const left = (d.notCleaned || []).filter((x) => x !== 'record')
    if (left.length)
      notes.push(
        t('merge.done.notCleaned', { what: left.map(mergeCleaned).join(t('merge.sep')), name: a.name }),
      )
    const shells = (d.shellInitFiles || []).filter((f) => !f.ok)
    if (shells.length)
      notes.push(t('merge.done.shell', { why: shells.map((f) => f.message).join(t('merge.sep')) }))
    notes.push(t('merge.done.trash', { to: mergePlace(d.trashedTo) }))
    if (d.appDataTrashedTo) notes.push(t('merge.done.appData', { to: mergePlace(d.appDataTrashedTo) }))
    notes.push(
      t(d.notCleaned?.includes('record') ? 'merge.done.recordCut' : 'merge.done.record', { file: d.record }),
    )
    if (d.ownSettings) notes.push(t('merge.done.own', { names: d.ownSettings.join(t('merge.sep')) }))
    notes.push(t('merge.done.undo'))
    body.push(
      h(
        'ul',
        { class: 'pr-notes' },
        notes.map((n) => h('li', null, n)),
      ),
    )
  } else if (mgState.loading) {
    body.push(h('p', { class: 'muted' }, spinner(), ' ', t('merge.loading')))
  } else if (mgState.error) {
    body.push(h('p', { class: 'note-fail-text', role: 'alert' }, mgState.error))
    if (mgState.detail) body.push(h('p', { class: 'muted' }, t('merge.stoppedAt', { why: mgState.detail })))
  } else if (p) {
    if (mgState.changed && !p.blocked)
      body.push(h('p', { class: 'note-fail-text', role: 'alert' }, t('merge.changed')))
    if (!p.blocked) body.push(h('p', { class: 'muted' }, t('merge.intro', { name: a.name })))
    else {
      const key = 'merge.why.' + p.blocked.code
      const vars = { name: a.name, path: p.blocked.path || '', n: p.blocked.count || 1 }
      const why = key === 'merge.why.live-sessions' ? tn(key, vars.n, vars) : t(key, vars)
      body.push(h('p', { class: 'note-fail-text', role: 'alert' }, why === key ? p.blocked.message : why))
    }
  }
  // WHY: a plan refused before the folder was read carries no counts; its rows would say there is nothing to move.
  if (p && !p.blocked && !d && !mgState.loading && !mgState.error) {
    const moves = [
      p.sessions ? tn('merge.sessions', p.sessions) : '',
      p.memory.files ? tn('merge.memory', p.memory.projects) : '',
      p.otherFiles ? tn('merge.files', p.otherFiles) : '',
    ].filter(Boolean)
    const also = mergeAlso(p.repoint)
    const rows = [mergeRow(t('merge.moves'), moves.length ? moves.join(t('merge.sep')) : t('merge.nothing'))]
    if (p.repoint.aliases.length)
      rows.push(
        mergeRow(
          t('merge.aliases'),
          t('merge.aliasesNote', { names: p.repoint.aliases.join(t('merge.sep')) }),
        ),
      )
    if (also) rows.push(mergeRow(t('merge.also'), also))
    rows.push(mergeRow(t('merge.trash'), tx('merge.trashNote', { dir: h('code', { class: 'mono' }, p.dir) })))
    if (p.ownSettings)
      rows.push(mergeRow(t('merge.own'), t('merge.ownNote', { names: p.ownSettings.join(t('merge.sep')) })))
    if (p.appData)
      rows.push(
        mergeRow(
          t('merge.appData'),
          tx('merge.appDataNote', { dir: h('code', { class: 'mono' }, p.appData) }),
        ),
      )
    if (p.configCleanup?.length)
      rows.push(mergeRow(t('merge.cleanup'), p.configCleanup.map(mergeCleaned).join(t('merge.sep'))))
    body.push(h('div', { class: 'rm-list' }, rows))
    body.push(h('p', { class: 'muted small' }, t('merge.safe')))
    body.push(h('p', { class: 'muted small' }, t('merge.undo')))
  }
  const foot = d
    ? [
        h(
          'button',
          { class: 'btn btn-primary', type: 'button', onclick: () => dlg.el.close() },
          t('merge.close'),
        ),
      ]
    : [
        h(
          'button',
          { class: 'btn', type: 'button', disabled: mgState.busy, onclick: () => dlg.el.close() },
          t('btn.cancel'),
        ),
        mgState.error || p?.blocked
          ? h('button', { class: 'btn', type: 'button', onclick: loadMergePlan }, t('merge.retry'))
          : h(
              'button',
              {
                class: 'btn btn-primary',
                type: 'button',
                disabled: mgState.loading || mgState.busy || !p,
                onclick: confirmMergeAccount,
              },
              mgState.busy ? spinner() : null,
              t(mgState.busy ? 'merge.busy' : 'merge.yes'),
            ),
      ]
  const was = dlg.el.querySelector('.mg-body')?.offsetHeight
  setKids(
    dlg.el,
    dialogFrame(
      d ? t('merge.doneTitle') : t('merge.title', { name: a.name }),
      a.family,
      h('div', { class: 'mg-body' }, body),
      foot,
    ),
  )
  // ADR-0144: how much there is to show is known only once the folder was read, so the dialog grows to it.
  const now = dlg.el.querySelector('.mg-body')
  if (was && now && was !== now.offsetHeight && moving())
    now.animate(
      [
        { height: was + 'px', overflow: 'hidden' },
        { height: now.offsetHeight + 'px', overflow: 'hidden' },
      ],
      { duration: 180, easing: 'ease-in-out' },
    )
}
// ADR-0144: every folder that is a second copy of a login, where the user can merge it or read why not; and the
// place that says there is none.
function duplicateFolders() {
  return (S.state?.accounts || []).filter((a) => !a.isMain && (a.sameLogin || []).length)
}
// WHY: Settings draws from the state, and a folder that was merged or removed is no longer in it. Its row stays for
// one more draw, built again from what was drawn, while it shrinks away as the Sessions banner does (180 ms, none
// under reduced motion); a row that is new while the section is open grows in the same way.
const mgRows = { drawn: new Map(), leaving: new Set(), live: false, hooked: false }
function mergeRowView(a) {
  const names = a.sameLogin.map(refName).join(', ')
  const can = canMerge(a)
  let why = null
  if (a.family !== 'claude') why = t('mg.otherHost', { host: famTitle(a) })
  else if (!can && !BOOT.readOnly) why = t('mg.notMain', { names })
  return { a, ref: a.ref, names, can, why }
}
function mergeRowsShown() {
  const views = duplicateFolders().map(mergeRowView)
  const open = dlg.kind === 'settings' && Boolean(dlg.el?.open)
  const live = mgRows.live && open && moving()
  mgRows.live = open && prefs.setSec === 'merge'
  if (mgRows.live && !mgRows.hooked) {
    mgRows.hooked = true
    dlg.el.addEventListener(
      'close',
      () => {
        mgRows.live = false
        mgRows.hooked = false
      },
      { once: true },
    )
  }
  const pane = live ? dlg.el.querySelector('#set-pane') : null
  const refOf = (el) => el.getAttribute('data-ref')
  const shown = pane ? [...pane.querySelectorAll('.mg-dup[data-ref]')] : []
  if (!pane) {
    mgRows.leaving.clear()
    mgRows.drawn = new Map(views.map((v) => [v.ref, v]))
    return views
  }
  const now = new Map(views.map((v) => [v.ref, v]))
  const had = shown.map(refOf)
  const going = shown.filter((el) => !now.has(refOf(el)) && mgRows.drawn.has(refOf(el)))
  const fresh = going.filter((el) => !mgRows.leaving.has(refOf(el)))
  if (fresh.length) {
    const refs = fresh.map(refOf)
    for (const r of refs) mgRows.leaving.add(r)
    // WHY: the list itself folds away only when nothing takes the place of its rows; it is kept across draws.
    const all = going.length === shown.length && !views.length
    const out = all
      ? [shown[0].closest('.mg-list'), pane.querySelector('[data-key="mg-ask"]')?.parentElement].filter(
          Boolean,
        )
      : fresh
    for (const el of out)
      el.animate(bannerFrames(el).reverse(), { duration: 180, easing: 'ease-in-out', fill: 'forwards' })
    setTimeout(() => {
      for (const r of refs) {
        mgRows.leaving.delete(r)
        mgRows.drawn.delete(r)
      }
      refreshSettings()
      const none = all && mgRows.live ? dlg.el.querySelector('#set-pane [data-key="mg-none"]') : null
      if (!none) return
      none.classList.add('fade-in')
      none.addEventListener('animationend', () => none.classList.remove('fade-in'), { once: true })
    }, 180)
  }
  if (views.length)
    for (const el of [
      shown[0]?.closest('.mg-list'),
      pane.querySelector('[data-key="mg-ask"]')?.parentElement,
    ])
      for (const anim of el?.getAnimations() || [])
        if (anim.effect?.getTiming().fill === 'forwards') anim.cancel()
  const kept = had
    .map((r) => now.get(r) || (mgRows.leaving.has(r) ? mgRows.drawn.get(r) : null))
    .filter(Boolean)
  const coming = views.filter((v) => !had.includes(v.ref))
  if (coming.length)
    setTimeout(() => {
      if (!mgRows.live) return
      const rows = coming
        .map((v) => dlg.el.querySelector('#set-pane .mg-dup[data-ref="' + CSS.escape(v.ref) + '"]'))
        .filter(Boolean)
      const els = had.length ? rows : [rows[0]?.closest('.mg-list')].filter(Boolean)
      for (const el of els) el.animate(bannerFrames(el), { duration: 180, easing: 'ease-out' })
    }, 0)
  for (const v of views) mgRows.drawn.set(v.ref, v)
  return [...kept, ...coming]
}
function mergeItems() {
  const rows = mergeRowsShown()
  const out = []
  if (!rows.length) out.push(fm('merge', h('p', { class: 'muted', 'data-key': 'mg-none' }, t('mg.none'))))
  else
    out.push(
      fm(
        'merge',
        h(
          'div',
          { class: 'mg-list', role: 'list', 'data-patch': '' },
          rows.map(({ a, names, can, why }) =>
            h(
              'div',
              {
                class: 'mg-dup',
                role: 'listitem',
                'data-ref': a.ref,
                'data-key': 'mg-' + a.ref,
                'data-patch': '',
              },
              h(
                'div',
                { class: 'mg-dup-head', 'data-patch': '' },
                badge(a.family, 'sm'),
                h('span', { class: 'name' }, a.name),
                (a.aliases || []).slice(0, 2).map((x) => h('span', { class: 'tag tag-alias' }, x)),
                h('span', { class: 'muted small' }, t('mg.same', { names })),
                can
                  ? h(
                      'button',
                      {
                        class: 'btn btn-sm mg-go',
                        type: 'button',
                        onclick: () => {
                          if (!mgRows.leaving.has(a.ref)) openMergeAccount(a)
                        },
                      },
                      t('merge.menu'),
                    )
                  : null,
              ),
              why ? h('p', { class: 'muted small' }, why) : null,
            ),
          ),
        ),
      ),
    )
  if (!BOOT.readOnly && !askBridged(BOOT, window) && rows.some((v) => v.can))
    out.push(
      h(
        'p',
        { class: 'small' },
        h(
          'button',
          {
            class: 'link-btn small',
            type: 'button',
            'data-key': 'mg-ask',
            onclick: () => openAsk({ text: t('ai.ask.merge') }),
          },
          t('adv.ask'),
        ),
      ),
    )
  return out
}

// The arrange mode: the only place to drag (spec §3.25). It starts from the order on screen, saves each move at
// once, and "Done" offers to put back the order it started from.
function sortAfter(start) {
  return start.sortBefore === 'manual' ? 'pressure' : start.sortBefore
}
function startArrange() {
  if (BOOT.readOnly) return
  closeMenu()
  if (!ui.arrange) ui.arrange = { before: copyDisplay(displayOf()), sortBefore: prefs.sort }
  prefs.sort = 'manual'
  savePrefs()
  if (tb.sort) tb.sort.value = 'manual'
  renderAccounts()
  const first = document.querySelector('#accounts .drag-handle')
  if (first instanceof HTMLElement) first.focus({ preventScroll: true })
}
function endArrange() {
  const start = ui.arrange
  if (!start) return
  ui.arrange = null
  // With no order of one's own left, "my order" is the default order: go back to the usual sort.
  if (!ordered()) {
    prefs.sort = sortAfter(start)
    savePrefs()
  }
  if (tb.sort) tb.sort.value = prefs.sort
  renderAccounts()
  if (JSON.stringify(copyDisplay(displayOf())) === JSON.stringify(start.before)) return
  toast(t('order.saved'), {
    action: {
      label: t('order.undo'),
      run: async () => {
        if (!(await saveDisplay(displayOf(), start.before))) return
        if (!ordered() && prefs.sort === 'manual') {
          prefs.sort = sortAfter(start)
          savePrefs()
          if (tb.sort) tb.sort.value = prefs.sort
          renderAccounts()
        }
        toast(t('order.undone'))
      },
    },
  })
}
function arrangeBar() {
  return h(
    'div',
    {
      class: 'arrange-bar',
      role: 'region',
      'aria-label': t('sort.arrange'),
      'data-key': 'arrange-bar',
      'data-sig': sig([ordered(), lang]),
    },
    h(
      'span',
      { class: 'arrange-text' },
      icon('grip'),
      h('span', null, t('order.bar')),
      h('button', { class: 'link-btn small', type: 'button', onclick: () => openAsk() }, t('ai.orderHint')),
    ),
    h(
      'div',
      { class: 'arrange-actions' },
      h(
        'button',
        {
          class: 'link-btn',
          type: 'button',
          title: t('order.resetHint'),
          disabled: ordered() ? undefined : true,
          onclick: resetOrder,
        },
        t('order.resetButton'),
      ),
      h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: endArrange }, t('order.done')),
    ),
  )
}
// An account row in the arrange mode: grip, mark, name and short commands, then up, down and pin. Nothing else.
function arrangeRow(a, ms) {
  const fam = a.family
  const units = ui.order.units[fam] || []
  const at = units.findIndex((u) => u.includes(a.name))
  const nPinned = units.filter((u) => unitPinned(fam, u)).length
  const pinned = isPinned(a)
  const lo = pinned ? 0 : nPinned
  const hi = pinned ? nPinned - 1 : units.length - 1
  const label = ms.map((m) => m.name).join(', ')
  const full = !pinned && pinnedUnits(fam) >= PIN_MAX
  const pinLabel = full
    ? t('pin.full', { n: PIN_MAX })
    : t(pinned ? 'pin.unpinName' : 'pin.pinName', { name: label, title: family(fam).title })
  const hidden = isHidden(a)
  return h(
    'div',
    {
      class: 'row row-arrange' + (pinned ? ' is-pinned' : '') + (hidden ? ' is-hidden' : ''),
      role: 'listitem',
      'data-ref': a.ref,
      'data-key': 'arr:' + loginKey(ms.map((m) => m.ref)),
      'data-sig': sig([ms.map(rowSig), at, lo, hi, full, hidden, famHidden(fam)]),
    },
    h(
      'div',
      { class: 'ident' },
      dragHandle('account', fam, a.name, label),
      badge(fam, 'sm'),
      h(
        'div',
        { class: 'ident-text' },
        h(
          'div',
          { class: 'ident-name' },
          pinMark(a),
          h('span', { class: 'name', title: a.name }, a.name),
          loginMark(ms),
          aliasText(a, accountTitle(a).aliases),
          hiddenMark(hidden && !famHidden(fam)),
        ),
      ),
    ),
    h(
      'div',
      { class: 'arrange-tools' },
      // In a hidden Family the row keeps its eye, greyed, so the columns stay in line; the group's eye shows it again.
      famHidden(fam)
        ? h(
            'button',
            {
              class: 'icon-btn hide-btn is-on',
              type: 'button',
              disabled: true,
              title: t('hide.inFamily', { title: family(fam).title }),
              'aria-label': t('hide.inFamily', { title: family(fam).title }),
            },
            icon('eyeOff'),
          )
        : hideToggle(label, isHidden(a), () => toggleHide(a)),
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': t('order.up', { name: label }),
          title: t('order.up', { name: label }),
          disabled: at <= lo ? true : undefined,
          onclick: () => moveUnit('account', fam, at, at - 1, { focus: a.name, label, button: 'up' }),
        },
        icon('arrowUp'),
      ),
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': t('order.down', { name: label }),
          title: t('order.down', { name: label }),
          disabled: at >= hi ? true : undefined,
          onclick: () => moveUnit('account', fam, at, at + 1, { focus: a.name, label, button: 'down' }),
        },
        icon('arrowDown'),
      ),
      // Words, not a lone pin icon at the end of the row: the arrange mode is where the order and the pins are set.
      h(
        'button',
        {
          class: 'btn btn-sm pin-btn',
          type: 'button',
          'aria-pressed': String(pinned),
          'aria-label': pinLabel,
          title: pinLabel,
          'aria-disabled': full ? 'true' : null,
          onclick: () => {
            if (full) toast(t('pin.full', { n: PIN_MAX }))
            else togglePin(a)
          },
        },
        t(pinned ? 'pin.unpin' : 'pin.pin'),
      ),
    ),
  )
}
// A grip to drag a Family group or an account (a Same Login moves as one) into a new place, or to move it with
// the arrow keys. Only in the arrange mode.
function dragHandle(kind, fam, key, name) {
  if (BOOT.readOnly || !ui.arrange) return null
  const label = t(kind === 'family' ? 'order.moveFamily' : 'order.moveAccount', { name })
  return h(
    'button',
    {
      class: 'icon-btn drag-handle',
      type: 'button',
      draggable: 'true',
      'data-move': kind,
      'data-fam': fam,
      'data-name': key,
      'aria-label': label,
      title: t('order.handle'),
      onclick: (e) => e.stopPropagation(),
      onkeydown: (e) => {
        const keys = { ArrowUp: -1, ArrowDown: 1, Home: -Infinity, End: Infinity }
        if (!Object.hasOwn(keys, e.key)) return
        e.preventDefault()
        e.stopPropagation()
        const units = unitsOf(kind, fam)
        const from = units.findIndex((u) => u.includes(key))
        const step = keys[e.key]
        const to = Math.max(
          0,
          Math.min(units.length - 1, Number.isFinite(step) ? from + step : step < 0 ? 0 : units.length - 1),
        )
        moveUnit(kind, fam, from, to, { focus: key, label: name })
      },
      ondragstart: (e) => {
        const units = unitsOf(kind, fam)
        ui.drag = {
          kind,
          fam,
          from: units.findIndex((u) => u.includes(key)),
          to: null,
          other: null,
          dropped: false,
        }
        e.dataTransfer.effectAllowed = 'move'
        try {
          e.dataTransfer.setData('text/plain', name)
        } catch {}
        const el = unitElement(kind, fam, key)
        if (el) {
          e.dataTransfer.setDragImage(el, 16, 16)
          requestAnimationFrame(() => el.classList.add('is-dragging'))
        }
      },
      ondragend: () => endDrag(),
    },
    icon('grip'),
  )
}
function unitsOf(kind, fam) {
  return kind === 'family' ? ui.order.families.map((f) => [f]) : ui.order.units[fam] || []
}
// The element that moves: a Family's group, or an account's row (a Same Login is one row).
function unitElement(kind, fam, key) {
  if (kind === 'family')
    return document.querySelector('#accounts > section[data-fam="' + CSS.escape(fam) + '"]')
  return document.querySelector('#accounts .row[data-ref="' + CSS.escape(fam + ':' + key) + '"]')
}
// Where a drop at the pointer lands: the list of places it can go and the index among them, or null outside.
function dropTarget(e) {
  const d = ui.drag
  if (!d) return null
  if (d.kind === 'family') {
    const els = [...document.querySelectorAll('#accounts > section[data-fam]')]
    return els.length ? { els, at: slotAt(els, e.clientY) } : null
  }
  const sec = e.target.closest?.('#accounts > section[data-fam]')
  // Over another Family: remembered, so letting go there can say why nothing moved.
  d.other = sec && sec.getAttribute('data-fam') !== d.fam ? sec.getAttribute('data-fam') : null
  if (!sec || d.other) return null
  const box = sec.querySelector('.rows')
  if (!box) return null
  const els = [...box.children]
  return { els, at: slotAt(els, e.clientY) }
}
function slotAt(els, y) {
  for (let i = 0; i < els.length; i++) {
    const r = els[i].getBoundingClientRect()
    if (y < r.top + r.height / 2) return i
  }
  return els.length
}
function clearDropMarks() {
  for (const el of document.querySelectorAll('.drop-before, .drop-after'))
    el.classList.remove('drop-before', 'drop-after')
}
function endDrag() {
  const d = ui.drag
  clearDropMarks()
  for (const el of document.querySelectorAll('.is-dragging')) el.classList.remove('is-dragging')
  ui.drag = null
  if (d?.other && !d.dropped) toast(t('order.sameFamily', { title: family(d.fam).title }))
  if (S.pending) {
    S.pending = false
    renderAll()
  }
}
function onDragOver(e) {
  const tgt = dropTarget(e)
  if (!tgt) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
  clearDropMarks()
  if (tgt.at < tgt.els.length) tgt.els[tgt.at].classList.add('drop-before')
  else tgt.els[tgt.els.length - 1].classList.add('drop-after')
  // Dropped after itself means one place earlier once it is taken out.
  ui.drag.to = tgt.at > ui.drag.from ? tgt.at - 1 : tgt.at
}
function onDrop(e) {
  const d = ui.drag
  if (!d || !dropTarget(e)) return
  e.preventDefault()
  d.dropped = true
  const to = d.to
  endDrag()
  if (to !== null && to !== d.from) moveUnit(d.kind, d.fam, d.from, to)
}
// Records a move: Families anywhere; pinned accounts only among the pinned (their pin order), the others only
// below them (the Display Order). A move past the edge of its part stops at the edge.
function moveUnit(kind, fam, from, to, opts = undefined) {
  opts = opts || {}
  const units = unitsOf(kind, fam)
  if (from < 0 || to < 0 || from >= units.length || to >= units.length) return
  const before = displayOf()
  const next = copyDisplay(before)
  let place = to
  let first = 0
  let total = units.length
  if (kind === 'family') next.families = reorder(familyOrder(), units, from, to)
  else {
    // Names of accounts that are gone are dropped on the way (spec §3.25).
    const pins = pinnedOf(fam).filter((n) => S.state.accounts.some((x) => x.family === fam && x.name === n))
    const nPinned = units.filter((u) => unitPinned(fam, u)).length
    const pinned = from < nPinned
    place = pinned ? Math.min(to, nPinned - 1) : Math.max(to, nPinned)
    first = pinned ? 0 : nPinned
    total = pinned ? nPinned : units.length - nPinned
    if (place !== from) {
      if (pinned) next.pinned[fam] = reorder(pins, units.slice(0, nPinned), from, place)
      else next.accounts[fam] = reorder(allNames(fam), units, from, place)
    }
  }
  const where = () => {
    if (opts.label) say(t('order.position', { name: opts.label, n: place - first + 1, total }))
  }
  if (place === from) {
    where()
    return
  }
  saveDisplay(before, next)
  if (opts.focus) {
    const grip =
      '#accounts .drag-handle[data-move="' +
      kind +
      '"][data-fam="' +
      CSS.escape(fam) +
      '"][data-name="' +
      CSS.escape(opts.focus) +
      '"]'
    let btn = opts.button
      ? document.querySelector(
          '#accounts .row[data-ref="' +
            CSS.escape(fam + ':' + opts.focus) +
            '"] .arrange-tools button:nth-child(' +
            (opts.button === 'up' ? 1 : 2) +
            ')',
        )
      : null
    // At the edge the arrow it used is off now: the grip keeps the focus.
    if (!(btn instanceof HTMLButtonElement) || btn.disabled) btn = document.querySelector(grip)
    if (btn instanceof HTMLElement) btn.focus({ preventScroll: false })
    where()
  }
}
// Forgets the order of Families and accounts; pins stay.
async function resetOrder() {
  const before = displayOf()
  const keep = Object.create(null)
  for (const k of ['pinned', 'hidden']) if (before[k] && Object.keys(before[k]).length) keep[k] = before[k]
  if (before.hiddenFamilies?.length) keep.hiddenFamilies = before.hiddenFamilies
  if (await saveDisplay(before, keep)) toast(t('order.reset'))
}
// Words for screen readers only, such as the new place of something moved with the keyboard.
let live = null
function say(text) {
  if (!live) {
    live = h('div', { class: 'sr-only', 'aria-live': 'polite' })
    document.body.append(live)
  }
  live.textContent = ''
  setTimeout(() => {
    live.textContent = text
  }, 30)
}
function renderAccounts() {
  closeMenu()
  if (tb.sort) tb.sort.replaceChildren(...sortOptions())
  const box = $('accounts')
  const count = $('acct-count')
  if (!S.state) {
    if (S.loadError) {
      box.removeAttribute('aria-busy')
      patch(box, loadErrorBlock())
      setKids(count, null)
    }
    return
  }
  box.removeAttribute('aria-busy')
  const all = S.state.accounts
  const now = Date.now()
  $('toolbar').hidden = !all.length
  if (!all.length) {
    setKids(count, null)
    patch(box, [emptyState()].concat(appGroups()))
    return
  }
  const hiddenN = hiddenCount()
  if (!hiddenN && ui.showHidden) ui.showHidden = false
  const disBar = disabledBar()
  const listed = listedAccounts()
  if (!listed.length) {
    setKids(count, null)
    patch(
      box,
      (disBar ? [disBar] : []).concat([hiddenN ? allHiddenState() : allDisabledState()], appGroups()),
    )
    return
  }
  const shown = listed.filter(
    (a) =>
      (!prefs.family || a.family === prefs.family) &&
      matchesQuery(a, ui.query, famTitle(a)) &&
      (!ui.attention || reasonsOf(a, now).length),
  )
  const filtered = shown.length !== listed.length
  patch(
    count,
    filtered
      ? [
          t('count.filtered', { n: shown.length, total: listed.length }),
          ' ',
          h('button', { class: 'link-btn', type: 'button', onclick: clearFilters }, t('filter.clear')),
        ]
      : tn('count.accounts', listed.length),
  )
  const apps = appGroups()
  const tail = []
  if (!shown.length && !apps.length) {
    patch(box, [noMatch()].concat(tail))
    return
  }
  ui.loginRefs = new Map()
  for (const x of loginClusters(shown))
    if (Array.isArray(x)) for (const a of x) ui.loginRefs.set(a.ref, loginMembers(x)[0].ref)
  // Families in the Display Order (spec §3.25) whatever the sort; each group gets the quota columns it uses.
  // Every group is as wide as the one with the most windows, so the columns after them line up.
  ui.order = { families: [], units: {} }
  const groups = []
  let width = 1
  for (const fam of familyOrder()) {
    if (isAppGroup(fam)) {
      const g = appGroupFor(fam)
      if (g) {
        ui.order.families.push(fam)
        groups.push(g)
      }
      continue
    }
    const list = shown.filter((a) => a.family === fam)
    if (!list.length) continue
    ui.order.families.push(fam)
    const sorted = withPinned(sortAccounts(list, prefs.sort, now, accountOrder(fam)), pinnedOf(fam))
    const cols = quotaColumns(sorted)
    width = Math.max(width, cols.length)
    groups.push(group(fam, sorted, listed.filter((a) => a.family === fam).length, now, cols))
  }
  box.style.setProperty('--qn', String(width))
  patch(box, (disBar ? [disBar] : []).concat(ui.arrange ? [arrangeBar()] : [], groups, tail))
  if (ui.fade && !REDUCED) {
    box.classList.add('view-in')
    setTimeout(() => box.classList.remove('view-in'), 400)
  }
  ui.fade = false
  // A new account is highlighted once its dialog is closed, so the flash is not spent behind it.
  if (ui.highlight && !dlg.el?.open) flashRow(ui.highlight)
}
function flashRow(ref) {
  const el = document.querySelector('[data-ref="' + CSS.escape(ref) + '"]')
  if (!el) return
  ui.highlight = null
  el.classList.add('flash')
  el.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' })
  setTimeout(() => el.classList.remove('flash'), 2600)
}

async function runCheck() {
  if (S.checking || S.fixing) return
  S.checking = true
  S.checkError = null
  renderCheckup()
  renderAccounts()
  try {
    const r = await api('/api/doctor', {})
    S.report = r.report
    S.history = r.history
  } catch (e) {
    S.checkError = e
    S.checkRetry = runCheck
  }
  S.checking = false
  renderCheckup()
  renderAccounts()
  renderSummary()
  // A check can follow a change made outside the Panel; pick up the rest of the state too.
  load({ silent: true })
}
async function checkAccount(ref) {
  if (S.checking || S.fixing || ui.checkingRef) return
  ui.checkingRef = ref
  renderAccounts()
  renderCheckup()
  try {
    const r = await api('/api/doctor', { target: ref })
    S.history = r.history
    const hs = healthOf(ref)
    if (!hs || (!hs.fail && !hs.warn)) toast(t('toast.checkOk', { ref }))
    else
      toast(
        t('toast.checkFound', {
          ref,
          what: hs.fail ? tn('health.issues', hs.fail) : tn('health.warnings', hs.warn),
        }),
        { kind: hs.fail ? 'fail' : 'info', action: { label: t('toast.show'), run: () => filterHealth(ref) } },
      )
  } catch (e) {
    toast(t('toast.checkFailed', { ref, msg: e.message }), { kind: 'fail' })
  }
  ui.checkingRef = null
  renderAccounts()
  renderCheckup()
  renderSummary()
  load({ silent: true })
}
async function runFix() {
  if (S.checking || S.fixing) return
  S.fixing = true
  S.checkError = null
  S.fixes = null
  renderCheckup()
  try {
    const r = await api('/api/fix', {})
    S.report = r.report
    S.history = r.history
    S.fixes = r.report.fixes
    const failed = S.fixes.filter((f) => !f.ok).length
    toast(
      S.fixes.length ? t('fix.result', { ok: S.fixes.length - failed, n: S.fixes.length }) : t('fix.nothing'),
      { kind: failed ? 'fail' : 'ok' },
    )
  } catch (e) {
    S.checkError = e
    S.checkRetry = runFix
  }
  S.fixing = false
  renderCheckup()
  load()
}
function filterHealth(ref) {
  ui.healthRef = ref
  renderCheckup()
  $('checkup').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' })
}
// The Panel updates an outdated sideby skill itself when the Update plan allows it (spec §3.16, §3.23).
function skillFixable() {
  const u = updState()
  return (
    !BOOT.readOnly && !!(u && u.method.kind !== 'local' && u.skillUpdate?.outdated && u.skillUpdate.canRun)
  )
}
// A Finding in plain words (its code's sentence); the check's own text goes under "Details".
function findingRow(f) {
  const own = panelFixes(f, skillFixable())
  const plain = findingSentence(f, MESSAGES[lang] || {}, MESSAGES.en)
  // A finding whose sentence says some of it waits (Shared Project Memory) already says what Fix all does now.
  const fixHere = plain && f.fixable && !BOOT.readOnly && !own && !f.params?.waiting
  return h(
    'li',
    { class: 'finding lvl-' + f.level },
    h('span', { class: 'dot', title: f.level }),
    h(
      'div',
      { class: 'finding-body' },
      h(
        'div',
        { class: 'finding-top' },
        ui.healthRef
          ? null
          : h(
              'button',
              {
                class: 'chip chip-btn mono',
                type: 'button',
                title: t('health.only', { ref: f.account }),
                'aria-label': t('health.only', { ref: f.account }),
                onclick: () => filterHealth(f.account),
              },
              badge(f.account.split(':')[0], 'xs'),
              f.account,
            ),
        h('span', { class: 'muted small mono' }, f.item),
        f.fixable ? h('span', { class: 'chip chip-sm chip-accent' }, t('health.autoFix')) : null,
        f.source && f.source !== 'core'
          ? h('span', { class: 'muted small' }, t('health.from', { source: f.source }))
          : null,
        own
          ? h(
              'button',
              { class: 'btn btn-sm btn-primary', type: 'button', onclick: openUpdate },
              icon('arrowUp'),
              t('upd.skillLabel'),
            )
          : null,
      ),
      h('p', null, plain || f.message),
      own
        ? null
        : fixHere
          ? h('p', { class: 'hint' }, t('finding.fixHint'))
          : f.hint && !plain
            ? h('p', { class: 'hint' }, panelHint(f.hint, f.fixable && !BOOT.readOnly, t('fix.hintAction')))
            : null,
      // The check's own words (and any command to run) stay one click away.
      plain
        ? h(
            'details',
            { class: 'finding-raw' },
            h('summary', null, t('finding.raw')),
            h('p', { class: 'mono small' }, f.message),
            f.hint ? h('p', { class: 'mono small' }, f.hint) : null,
          )
        : null,
    ),
  )
}
// A Fix that did not fix: its plain sentence when the check gave one, the check's own words one click away.
function fixLine(f) {
  const plain = findingSentence(f, MESSAGES[lang] || {}, MESSAGES.en, 'fixres.')
  return h(
    'li',
    null,
    h('b', null, f.account + ' · ' + f.item + colon()),
    plain || f.message,
    plain
      ? h(
          'details',
          { class: 'finding-raw' },
          h('summary', null, t('finding.raw')),
          h('p', { class: 'mono small' }, f.message),
        )
      : null,
  )
}
function renderCheckup() {
  const box = $('checkup')
  // With no account there is nothing to check: the empty state is the only thing to do.
  box.hidden = Boolean(S.state && !S.state.accounts.length)
  if (box.hidden) return
  if (curPage !== 'accounts') box.hidden = true
  const all = findingsNow()
  const ref = ui.healthRef
  const findings = all && ref ? all.filter((f) => f.account === ref) : all
  const at = lastCheckAt()
  const busy = S.checking || S.fixing
  const fixable = all ? all.filter((f) => f.fixable).length : 0
  // Say why Fix all is off, unless a running check or fix already explains it.
  const skillFix = skillFixable()
  const forAi = (list) => list.filter((f) => !panelFixes(f, skillFix))
  const fixWhy =
    busy || fixable
      ? null
      : !all
        ? t('fix.whyNoCheck')
        : !all.length
          ? t('fix.whyNothing')
          : forAi(all).length
            ? t('fix.whyManual')
            : t('fix.whyButton')
  const prompt = findings && !busy ? fixPrompt(forAi(findings), lang) : ''
  const status = S.checking
    ? t('health.running')
    : S.fixing
      ? t('health.fixing')
      : at
        ? t('health.last', { ago: ago(at) })
        : t('health.never')
  const out = [
    h(
      'div',
      { class: 'section-head' },
      h(
        'div',
        null,
        h('h2', { id: 'h-checkup' }, t('health.title')),
        h(
          'p',
          { class: 'muted small' },
          status,
          h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'),
          tx('health.lead', {
            shared: h('span', { class: 'label-tip' }, t('health.sharedTerm'), tip('shared')),
          }),
        ),
      ),
      h(
        'div',
        { class: 'actions' },
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            disabled: busy || !S.state,
            'aria-busy': S.checking ? 'true' : null,
            title: !S.state && !busy ? t('health.waiting') : null,
            onclick: runCheck,
          },
          S.checking ? spinner() : null,
          S.checking ? t('health.running') : t('health.run'),
        ),
        prompt && BOOT.readOnly
          ? h(
              'button',
              {
                class: 'btn',
                type: 'button',
                title: t('fix.copyAiTitle'),
                onclick: () => copyText(prompt, t('fix.promptShown')),
              },
              icon('copy'),
              t('fix.copyAi'),
            )
          : null,
        prompt && !BOOT.readOnly
          ? h(
              'button',
              {
                class: 'btn',
                type: 'button',
                title: t('ask.fixTitle'),
                onclick: () =>
                  openAsk({
                    task: 'fix',
                    context: { findings: taskFindings(forAi(findings)), version: BOOT.version },
                  }),
              },
              icon('bot'),
              t('ask.title.fix'),
            )
          : null,
        BOOT.readOnly
          ? null
          : h(
              'button',
              {
                class: 'btn btn-primary',
                type: 'button',
                disabled: busy || !fixable,
                'aria-busy': S.fixing ? 'true' : null,
                title: fixWhy,
                onclick: runFix,
              },
              S.fixing ? spinner() : null,
              S.fixing ? t('health.fixing') : t('fix.all') + (fixable ? ' (' + fixable + ')' : ''),
            ),
      ),
    ),
  ]
  if (ref)
    out.push(
      h(
        'div',
        { class: 'filter-bar' },
        h('span', { class: 'chip chip-accent mono' }, badge(ref.split(':')[0], 'xs'), ref),
        h('span', { class: 'muted small' }, t('health.filtered')),
        ui.checkingRef === ref
          ? h('span', { class: 'muted small' }, spinner(), ' ', t('health.checking'))
          : h(
              'button',
              {
                class: 'link-btn',
                type: 'button',
                disabled: busy || Boolean(ui.checkingRef),
                onclick: () => checkAccount(ref),
              },
              t('health.checkThis'),
            ),
        h(
          'button',
          {
            class: 'link-btn',
            type: 'button',
            onclick: () => {
              ui.healthRef = null
              renderCheckup()
            },
          },
          t('health.showAll'),
        ),
      ),
    )
  if (S.checkError) out.push(errorNote(S.checkError, S.checkRetry))
  if (!BOOT.readOnly && all && all.length && fixWhy && !ref)
    out.push(h('p', { class: 'disabled-why' }, t('fix.off', { why: fixWhy })))
  if (S.fixes) {
    const failed = S.fixes.filter((f) => !f.ok)
    out.push(
      h(
        'div',
        { class: 'fix-result ' + (failed.length ? 'is-warn' : 'is-ok'), role: 'status' },
        S.fixes.length
          ? t('fix.result', { ok: S.fixes.length - failed.length, n: S.fixes.length })
          : t('fix.nothing'),
        failed.length ? h('ul', null, failed.map(fixLine)) : null,
      ),
    )
  }
  if (!findings) {
    if (busy || !S.state)
      out.push(h('span', { class: 'sk sk-line w70' }), h('span', { class: 'sk sk-line w50' }))
    else out.push(h('p', { class: 'muted' }, t('health.intro')))
  } else if (ref && !healthOf(ref) && !findings.length) {
    out.push(h('p', { class: 'muted' }, t('health.refNever', { ref })))
  } else if (!findings.length) {
    out.push(
      h(
        'div',
        { class: 'all-good' },
        h('span', { class: 'check-icon', 'aria-hidden': 'true' }, '✓'),
        h(
          'div',
          null,
          h('b', null, ref ? t('health.refGood', { ref }) : t('health.allGood')),
          h('p', { class: 'muted small' }, t('health.allGoodSub')),
        ),
      ),
    )
  } else {
    // Long lists show the most serious first and fold the rest behind one button.
    const rank = { fail: 0, warn: 1, ok: 2 }
    const sorted = findings.slice().sort((x, y) => rank[x.level] - rank[y.level])
    const cut = ui.allFindings || sorted.length <= FINDINGS_SHOWN + 1 ? sorted.length : FINDINGS_SHOWN
    out.push(h('ul', { class: 'findings' }, sorted.slice(0, cut).map(findingRow)))
    if (cut < sorted.length)
      out.push(
        h(
          'button',
          {
            class: 'btn btn-sm more-findings',
            type: 'button',
            onclick: () => {
              ui.allFindings = true
              renderCheckup()
            },
          },
          tn('health.more', sorted.length - cut),
        ),
      )
  }
  patch(box, out)
}
// An error from a server call, with a Retry button when trying again can help.
function errorNote(err, retry, extra = undefined) {
  return h(
    'div',
    { class: 'note note-fail error-note', role: 'alert' },
    h('span', null, err.message),
    err.retryable && retry
      ? h('button', { class: 'btn btn-sm', type: 'button', onclick: retry }, t('btn.retry'))
      : null,
    extra ? h('span', { class: 'note-sub' }, extra) : null,
  )
}

const dlg = { el: null, kind: null, busy: false, onClose: null }
function ensureDialog() {
  if (dlg.el) return dlg.el
  dlg.el = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-title' })
  dlg.el.addEventListener('cancel', (e) => {
    if (dlg.busy) e.preventDefault()
    else if (menu.el && dlg.el.contains(menu.el)) {
      // WHY: Escape closes what is in front first, wherever the focus is.
      e.preventDefault()
      closeMenu(true)
    }
  })
  dlg.el.addEventListener('click', (e) => {
    if (e.target === dlg.el && !dlg.busy) dlg.el.close()
  })
  dlg.el.addEventListener('close', () => {
    const after = dlg.onClose
    dlg.kind = null
    dlg.onClose = null
    raiseToasts()
    if (after) after()
  })
  document.body.append(dlg.el)
  return dlg.el
}
function dialogFrame(title, fam, body, foot = undefined) {
  return [
    h(
      'div',
      { class: 'dlg-head' },
      h('h2', { id: 'dlg-title', class: 'title-logo' }, fam ? badge(fam, 'sm') : null, title),
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          'aria-label': t('btn.close'),
          disabled: dlg.busy,
          onclick: () => dlg.el.close(),
        },
        icon('x'),
      ),
    ),
    h('div', { class: 'dlg-body' }, body),
    foot ? h('div', { class: 'dlg-foot' }, foot) : null,
  ]
}
function showDialog(kind) {
  const el = ensureDialog()
  dlg.kind = kind
  // A wide dialog is wide before it opens, so it does not open narrow and then stretch.
  el.classList.toggle(
    'dialog-wide',
    kind === 'settings' ? el.classList.contains('dialog-wide') : kind === 'history',
  )
  // The reader with a side chat beside the conversation (ADR-0150).
  el.classList.toggle('dialog-split', kind === 'history' && Boolean(sc.cur))
  el.classList.toggle('side-on', kind === 'history' && Boolean(sc.cur))
  el.classList.remove('dialog-beside', 'is-over')
  // A dialog that grows as the user adds to it (screenshots, its result) keeps its top edge and grows downward.
  el.classList.toggle('dialog-top', kind === 'send' || kind === 'palette' || kind === 'commands')
  el.classList.toggle('dialog-pal', kind === 'palette')
  el.classList.toggle('dialog-cmds', kind === 'commands')
  if (!el.open) {
    el.showModal()
    raiseToasts()
  }
}

// Context tuning (spec §3.18, ADR-0012). The setting lives in one settings file, which Accounts often share, so
// there is one card per file: what is suggested, one button that does it (after saying what it changes), one size
// menu, and the way back. Each account's own numbers sit behind a click.
const tuneState = { ref: null, family: null, loading: false, data: null, error: null }
// The one change being made right now: step is asking (fetching the plan), confirm, busy, done or undone.
let useUi = null
// What each card's size menu shows while the user is choosing, by group id; dropped once a change is made.
const tuneSel = {}
const tp = { data: null, loading: false, error: null, at: 0 }
function pageFromHash() {
  return location.hash === '#tuning'
    ? 'tuning'
    : location.hash === '#handoff'
      ? 'handoff'
      : location.hash === '#unattended' || location.hash === '#urgent'
        ? 'unattended'
        : location.hash === '#skills'
          ? 'skills'
          : location.hash === '#sessions' || location.hash === '#history' || location.hash === '#live'
            ? 'sessions'
            : 'accounts'
}
let curPage = pageFromHash()
function tuneSize(n) {
  return n === null || n === undefined ? t('tune.hostDefault') : tokens(n)
}
// "Default" with the size it means, only where that size is documented: Claude models with a native 1M window
// compact at about 967K (families/claude/tuning.ts cites the model documentation), which is below their window.
// Elsewhere the effective size is the window itself, an estimate, or what was observed, so it stays "Default".
function defaultSize(models) {
  const sizes = [
    ...new Set(
      models
        .filter((m) => m.configured === null && m.effective && m.effective < m.contextWindow)
        .map((m) => Number(m.effective)),
    ),
  ].sort((x, y) => Number(x) - Number(y))
  if (!sizes.length) return t('tune.hostDefault')
  return sizes.length === 1
    ? t('tune.hostDefaultIs', { size: tokens(sizes[0]) })
    : t('tune.hostDefaultRange', { lo: tokens(sizes[0]), hi: tokens(sizes[sizes.length - 1]) })
}
function claudeModels(entries) {
  return entries
    .filter((e) => e.tuning.status === 'ok' && e.ref.startsWith('claude:'))
    .flatMap((e) => e.tuning.models)
}
function tuneRedraw() {
  if (dlg.kind === 'tune') renderTune()
  if (curPage === 'tuning') renderTuningPage()
}
async function tuneReload() {
  if (curPage === 'tuning') await loadTuningPage()
  if (dlg.kind === 'tune' && tuneState.ref) await loadTuneDialog()
}
async function useAsk(g, value) {
  useUi = { gid: g.id, target: g.target, value, step: 'asking', plan: null, error: null, message: '' }
  tuneRedraw()
  try {
    const r = await api('/api/tuning/apply', { account: g.target, value })
    useUi = { ...useUi, step: 'confirm', plan: r.plan }
  } catch (e) {
    useUi = { ...useUi, step: 'confirm', error: e }
  }
  tuneRedraw()
}
async function useConfirm() {
  const cur = useUi
  useUi = { ...cur, step: 'busy' }
  tuneRedraw()
  try {
    const r = await api('/api/tuning/apply', { account: cur.target, value: cur.value, confirm: true })
    useUi = {
      ...cur,
      step: 'done',
      plan: r.plan,
      error: null,
      message: r.applied ? '' : r.message,
      ok: r.applied,
    }
    delete tuneSel[cur.gid]
  } catch (e) {
    useUi = { ...cur, step: 'confirm', error: e }
  }
  tuneRedraw()
  await tuneReload()
}
async function useUndo(g) {
  useUi = { gid: g.id, target: g.target, step: 'busy', plan: null, error: null, message: '' }
  tuneRedraw()
  try {
    const r = await api('/api/tuning/undo', { account: g.target })
    useUi = { ...useUi, step: 'undone', message: r.undone ? '' : r.message, ok: r.undone }
    delete tuneSel[g.id]
  } catch (e) {
    useUi = { ...useUi, step: 'undone', error: e, ok: false }
  }
  tuneRedraw()
  await tuneReload()
}
// What the change will do, in words a person can check before saying yes. ending picks the result of a finished
// change; the rest (asking, the question, an error) is the part before it.
function useBox(g, ending) {
  const u = useUi
  if (!u || u.gid !== g.id) return null
  const finished = u.step === 'done' || u.step === 'undone'
  if (finished !== Boolean(ending)) return null
  if (u.step === 'asking' || u.step === 'busy')
    return h('p', { class: 'muted small' }, spinner(), ' ', t('tune.working'))
  if (finished) {
    if (u.error) return errorNote(u.error, null)
    if (u.ok === false) return h('p', { class: 'note note-warn' }, u.message)
    return h(
      'p',
      { class: 'note' },
      u.step === 'done' ? t('tune.done', { size: tuneSize(u.value) }) : t('tune.undone'),
      ' ',
      u.step === 'done' && !BOOT.readOnly
        ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => useUndo(g) }, t('tune.undo'))
        : null,
    )
  }
  if (u.error) return errorNote(u.error, null)
  const plan = u.plan
  if (plan.status === 'blocked') return h('p', { class: 'note note-warn' }, plan.reason)
  if (plan.status === 'unchanged')
    return h('p', { class: 'note' }, t('tune.already', { size: tuneSize(u.value) }))
  return h(
    'div',
    { class: 'tune-confirm' },
    h('p', { class: 'small' }, h('b', null, t('tune.confirmTitle'))),
    h(
      'ul',
      { class: 'small' },
      h('li', null, t('tune.change') + colon() + tuneSize(plan.current) + ' → ' + tuneSize(plan.next)),
      h(
        'li',
        null,
        t('tune.file') + colon(),
        h('code', null, plan.file + (plan.creates ? ' ' + t('tune.willCreate') : '')),
      ),
    ),
    plan.affected.length > 1
      ? h('p', { class: 'note note-warn' }, t('tune.shared', { list: plan.affected.join(', ') }))
      : null,
    plan.overrides?.length
      ? h(
          'p',
          { class: 'note note-warn' },
          t('tune.overrides', {
            list: plan.overrides.map((o) => o.model + ' (' + tokens(o.value) + ')').join(', '),
          }),
        )
      : null,
    h('p', { class: 'muted small' }, t('tune.newSessions')),
    h(
      'div',
      { class: 'row-actions' },
      h(
        'button',
        { class: 'btn btn-primary btn-sm', type: 'button', onclick: useConfirm },
        t('tune.confirm'),
      ),
      h(
        'button',
        {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => {
            useUi = null
            tuneRedraw()
          },
        },
        t('btn.cancel'),
      ),
    ),
  )
}
// The card for one settings file.
function tuneGroupCard(g, entries) {
  const pick = g.pick
  const sizes = new Set([100000, 150000, 200000, 300000, 500000, 800000, 1000000])
  let top = 200000
  for (const e of entries)
    if (e.tuning.status === 'ok') for (const m of e.tuning.models) top = Math.max(top, m.contextWindow)
  for (const v of [...sizes]) if (v > top) sizes.delete(v)
  if (pick) sizes.add(pick.threshold)
  if (g.current && !g.outOfRange) sizes.add(g.current)
  const key = (v) => (v === null ? 'default' : String(v))
  const chosen = tuneSel[g.id] !== undefined ? tuneSel[g.id] : key(g.current)
  const sel = selectMenu(
    { 'aria-label': t('tune.setting') },
    h('option', { value: 'default' }, t('tune.hostDefaultLong')),
    [...sizes]
      .sort((x, y) => x - y)
      .map((v) =>
        h(
          'option',
          { value: String(v) },
          tokens(v) + (pick && v === pick.threshold ? ' (' + t('tune.suggestedTag') + ')' : ''),
        ),
      ),
  )
  sel.value = chosen
  sel.addEventListener('change', () => {
    tuneSel[g.id] = sel.value
    tuneRedraw()
  })
  const value = chosen === 'default' ? null : Number(chosen)
  const mine = useUi && useUi.gid === g.id
  const busy = mine && (useUi.step === 'asking' || useUi.step === 'busy')
  const asking = mine && (useUi.step === 'confirm' || busy)
  const rows = [
    h(
      'div',
      { class: 'tg-head' },
      badge(entries[0] ? entries[0].family : 'claude', 'sm'),
      h(
        'p',
        { class: 'small' },
        g.members.length > 1
          ? t('tune.groupShared', { list: g.members.join(', ') })
          : h('b', { class: 'mono' }, g.members[0]),
      ),
    ),
  ]
  // Now, the suggestion and what it saves read as one strip, like the Accounts summary.
  const saved = pick && pick.savedPercent !== null ? Math.round(pick.savedPercent) : null
  rows.push(
    h(
      'div',
      { class: 'tg-stats' },
      h(
        'div',
        { class: 'tg-stat' },
        h('span', { class: 'stat-label' }, t('tune.now')),
        h(
          'div',
          { class: 'tune-num' },
          g.current === null ? defaultSize(claudeModels(entries)) : tuneSize(g.current),
        ),
      ),
      pick
        ? h(
            'div',
            { class: 'tg-stat' },
            h('span', { class: 'stat-label' }, t('tune.best')),
            h('div', { class: 'tune-num tune-best' }, tokens(pick.threshold)),
          )
        : null,
      saved !== null
        ? h(
            'div',
            { class: 'tg-stat', title: t('tune.saved', { n: saved }) },
            h('span', { class: 'stat-label' }, t('tune.savedLabel')),
            h('div', { class: 'tune-num' }, t('tune.savedValue', { n: saved })),
          )
        : null,
    ),
  )
  if (pick) rows.push(h('p', { class: 'muted small' }, t('tune.basis', { model: pick.model, ref: pick.ref })))
  if (pick) {
    const seen = entries.find((e) => e.ref === pick.ref)
    const stats =
      seen && seen.tuning.status === 'ok' ? seen.tuning.models.find((m) => m.model === pick.model) : null
    if (stats && stats.compactions.idle > 0)
      rows.push(
        h(
          'p',
          { class: 'muted small' },
          t('tune.idle', { n: stats.compactions.idle, total: stats.compactions.total }),
        ),
      )
  } else {
    // Say why there is no suggestion: when a model is already at its cheapest, that is the news, not "not enough use".
    const why = entries
      .flatMap((e) => (e.tuning.status === 'ok' ? e.tuning.models : []))
      .some((m) => m.reason === 'already-best')
      ? t('tune.reason.already-best')
      : t('tune.groupNone')
    rows.push(h('p', { class: 'note' }, why))
  }
  if (g.overrides?.length)
    rows.push(
      h(
        'p',
        { class: 'note note-warn' },
        t('tune.overrides', {
          list: g.overrides.map((o) => o.model + ' (' + tokens(o.value) + ')').join(', '),
        }),
      ),
    )
  if (g.outOfRange)
    rows.push(h('p', { class: 'note note-warn' }, t('tune.outOfRange', { size: tokens(g.current) })))
  if (!BOOT.readOnly) {
    if (pick && !asking)
      rows.push(
        h(
          'div',
          { class: 'row-actions' },
          h(
            'button',
            { class: 'btn btn-primary', type: 'button', onclick: () => useAsk(g, pick.threshold) },
            t('tune.use', { size: tokens(pick.threshold) }),
          ),
        ),
      )
    // With a suggestion there is one main button; choosing a size by hand waits behind a click.
    const custom = h(
      'div',
      { class: 'tune-setting' },
      h('b', { class: 'small' }, t('tune.setting')),
      h(
        'div',
        { class: 'row-actions' },
        sel,
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            disabled: Boolean(busy) || value === g.current,
            onclick: () => useAsk(g, value),
          },
          t('tune.useThis'),
        ),
      ),
    )
    rows.push(
      pick
        ? h(
            'details',
            {
              class: 'tune-custom',
              open: value !== (pick ? pick.threshold : null) && value !== g.current ? true : undefined,
            },
            h('summary', null, t('tune.custom')),
            custom,
          )
        : custom,
    )
    rows.push(useBox(g, false))
    if (g.undo && !(mine && (useUi.step === 'done' || useUi.step === 'undone')))
      rows.push(
        h(
          'p',
          { class: 'small tune-undo' },
          t('tune.applied', { prev: tuneSize(g.undo.previous) }),
          ' ',
          h('button', { class: 'btn btn-sm', type: 'button', onclick: () => useUndo(g) }, t('tune.undo')),
        ),
      )
    rows.push(useBox(g, true))
  }
  return h('div', { class: 'tune-model tune-group' }, rows)
}
// What was seen for one model: information only, behind a click.
function tuneModel(m, minCalls, claude) {
  const rows = [
    h(
      'div',
      { class: 'tune-head' },
      h('b', { class: 'mono' }, m.model),
      h('span', { class: 'muted small' }, t('tune.calls', { n: m.calls })),
    ),
  ]
  rows.push(
    h(
      'div',
      { class: 'tune-vals' },
      h(
        'div',
        null,
        h('span', { class: 'muted small' }, t('tune.now')),
        h(
          'div',
          { class: 'small' },
          m.configured === null && claude ? defaultSize([m]) : tuneSize(m.configured),
        ),
      ),
      m.suggestion
        ? h(
            'div',
            null,
            h('span', { class: 'muted small' }, t('tune.best')),
            h('div', { class: 'small' }, tokens(m.suggestion.threshold)),
          )
        : null,
    ),
  )
  if (!m.suggestion)
    rows.push(h('p', { class: 'muted small' }, t('tune.reason.' + m.reason, { min: minCalls })))
  rows.push(
    h(
      'p',
      { class: 'muted small' },
      m.compactions.total
        ? tn('tune.compactions', m.compactions.total, { size: tokens(m.compactions.preTokensP50 || 0) })
        : t('tune.noCompactions'),
    ),
  )
  if (m.compactions.idle > 0)
    rows.push(
      h('p', { class: 'muted small' }, t('tune.idle', { n: m.compactions.idle, total: m.compactions.total })),
    )
  return h('div', { class: 'tune-detail' }, rows)
}
function tuneDetails(entries, minCalls, label) {
  const kids = []
  for (const e of entries) {
    if (e.tuning.status !== 'ok' || !e.tuning.models.length) continue
    kids.push(
      h(
        'div',
        { class: 'tune-acct-head title-logo' },
        badge(e.family, 'sm'),
        h('b', { class: 'mono' }, e.ref),
      ),
    )
    for (const m of e.tuning.models) kids.push(tuneModel(m, minCalls, e.ref.startsWith('claude:')))
  }
  return kids.length ? h('details', { class: 'tune-details' }, h('summary', null, label), kids) : null
}
// Everything for a response: a card per settings file, then what Codex accounts show (it only observes).
function tuneBody(data) {
  const out = []
  const byRef = {}
  for (const e of data.accounts) byRef[e.ref] = e
  for (const g of data.groups) {
    const entries = g.members.map((r) => byRef[r]).filter(Boolean)
    out.push(
      h(
        'div',
        { class: 'tune-acct' },
        tuneGroupCard(g, entries),
        tuneDetails(entries, data.minCalls, t('tune.details')),
      ),
    )
  }
  const rest = data.accounts.filter((e) => !data.groups.some((g) => g.members.includes(e.ref)))
  const seen = rest.filter((e) => e.tuning.status === 'ok' && e.tuning.models.length)
  if (seen.length)
    out.push(h('div', { class: 'tune-acct' }, tuneDetails(seen, data.minCalls, t('tune.detailsObserved'))))
  return out
}
async function openTune(a) {
  tuneState.ref = a.ref
  tuneState.family = a.family
  tuneState.data = null
  tuneState.error = null
  // A finished change is not shown again when the dialog opens next time.
  if (useUi && (useUi.step === 'done' || useUi.step === 'undone')) useUi = null
  showDialog('tune')
  await loadTuneDialog()
}
async function loadTuneDialog() {
  const ref = tuneState.ref
  tuneState.loading = true
  renderTune()
  try {
    const r = await api('/api/tuning', { account: ref })
    if (tuneState.ref === ref) {
      tuneState.data = r
      tuneState.error = null
    }
  } catch (e) {
    if (tuneState.ref === ref) tuneState.error = e
  }
  tuneState.loading = false
  if (dlg.kind === 'tune' && tuneState.ref === ref) renderTune()
}
function renderTune() {
  if (!tuneState.ref) return
  const body = [h('p', { class: 'muted small' }, t('tune.intro', { days: BOOT.usageDays }))]
  const d = tuneState.data
  const one = d?.accounts[0]
  if (tuneState.loading && !d) body.push(h('p', { class: 'muted' }, spinner(), ' ', t('tune.loading')))
  else if (tuneState.error) body.push(errorNote(tuneState.error, loadTuneDialog))
  else if (d?.groups.length) body.push(tuneBody(d))
  else if (one && one.tuning.status === 'ok') body.push(tuneBody(d))
  else if (one)
    body.push(
      h(
        'p',
        { class: 'note', title: one.tuning.detail || null },
        t(
          one.tuning.reason === 'no-session'
            ? 'tune.none'
            : one.tuning.reason === 'no-source'
              ? 'tune.noSource'
              : 'tune.unreadable',
        ),
      ),
    )
  const foot = [h('button', { class: 'btn', type: 'button', onclick: () => dlg.el.close() }, t('btn.close'))]
  setKids(dlg.el, dialogFrame(t('tune.title') + ' · ' + tuneState.ref, tuneState.family, body, foot))
}

// The page: every account that can tune, on a page of its own. The address ending in #tuning opens it.
function tuningAvailable() {
  return Boolean(S.state?.families.some((f) => f.tuning))
}
// Every move to a page counts, so an answer that comes in late never takes the viewer back to a page they left.
let navSeq = 0
function setPage(next, ready = undefined) {
  const seq = ++navSeq
  // The Sessions page opens once its first answer is in, at its final size (one read at start usually has it);
  // meanwhile its tab spins.
  const first = hs.mode === 'history' ? !hs.data && !hs.error : !sp.data && !sp.error
  if (next === 'sessions' && first && !sp.opening && !ready) {
    sp.opening = true
    renderPageChrome()
    const read = Promise.all([
      hs.mode === 'history' ? Promise.all([loadHistory(), loadProjects()]) : loadSessions(),
      loadOrcaStatus(),
    ])
    read.finally(() => {
      sp.opening = false
      if (seq === navSeq) setPage('sessions', true)
      else renderPageChrome()
    })
    return
  }
  // The Unattended page also opens once its Pending Decisions are in, at its final size.
  if (next === 'unattended' && !ua.data && !ua.error && !ua.opening && !ready) {
    ua.opening = true
    renderPageChrome()
    loadUa().finally(() => {
      ua.opening = false
      if (seq === navSeq) setPage('unattended', true)
      else renderPageChrome()
    })
    return
  }
  if (next !== 'sessions') leaveHistory()
  else orderAnew()
  curPage = next
  try {
    history.replaceState(
      null,
      '',
      next === 'accounts'
        ? location.pathname + location.search
        : '#' + (next === 'sessions' && hs.mode === 'live' ? 'live' : next),
    )
  } catch {}
  renderPageChrome()
  renderBanners()
  if (next === 'sessions' && Date.now() - ib.at >= INB_MS) loadInbound()
}
// The page tabs, and which sections show; runs with every render, so a reload or a language switch keeps them.
function renderPageChrome() {
  const nav = $('pages')
  const canTune = tuningAvailable()
  const canHandoff = Boolean(ahState())
  // Always offered, so the tabs do not change when the last account goes; the page has its own empty state.
  // WHY: allow #sessions to show immediately on direct load without waiting for /api/state.
  const canSessions = Boolean(S.state) || curPage === 'sessions'
  const prevPage = curPage
  if (
    S.state &&
    ((curPage === 'tuning' && !canTune) ||
      (curPage === 'handoff' && !canHandoff) ||
      ((curPage === 'sessions' || curPage === 'unattended' || curPage === 'skills') && !canSessions))
  )
    curPage = 'accounts'
  if (curPage !== prevPage) renderBanners()
  const tabs = [['accounts', t('page.accounts')]]
  if (canSessions) tabs.push(['sessions', t('page.sessions')])
  if (canTune) tabs.push(['tuning', t('page.tuning')])
  if (canHandoff) tabs.push(['handoff', t('page.handoff')])
  if (S.state) tabs.push(['skills', t('page.skills')], ['unattended', t('page.unattended')])
  nav.hidden = tabs.length < 2
  // Underline tabs: each page has its mark, the Accounts tab its count and Auto Handoff a dot while it is on.
  const tabIcon = {
    accounts: 'tabAccounts',
    sessions: 'tabSessions',
    tuning: 'tabTuning',
    handoff: 'tabHandoff',
    skills: 'tabSkills',
    unattended: 'moon',
  }
  // The tab counts what the list shows: Hidden Accounts (spec §3.25) are counted on the line under it.
  const nAccounts = S.state ? visibleAccounts().length : 0
  const handoffOn = Boolean(ahState()?.settings.auto)
  // Redrawn only when something on it changes, so a refresh never replays the underline.
  // Unattended Mode: a dot while effectively unattended, and how many Pending Decisions wait.
  const uaNow = S.state?.unattended
    ? uaEffectiveParts(S.state.unattended).effectiveState === 'unattended'
    : false
  const uaWait = uaPendingCount()
  const navShape = JSON.stringify([
    lang,
    curPage,
    tabs,
    nAccounts,
    handoffOn,
    sp.opening,
    pasteCount(),
    uaNow,
    uaWait,
    ua.opening,
  ])
  if (nav._drawn !== navShape) {
    nav._drawn = navShape
    swapKids(nav, [
      h(
        'div',
        { class: 'tabs', role: 'presentation' },
        tabs.map(([id, label]) =>
          h(
            'button',
            {
              class: 'tab',
              type: 'button',
              role: 'tab',
              'data-key': 'tab:' + id,
              'aria-selected': curPage === id ? 'true' : 'false',
              'aria-busy': id === 'sessions' && sp.opening ? 'true' : null,
              onclick: () => setPage(id),
            },
            (id === 'sessions' && sp.opening) || (id === 'unattended' && ua.opening)
              ? spinner()
              : icon(tabIcon[id]),
            h('span', { class: 'tab-label', 'data-label': label }, label),
            id === 'accounts' && nAccounts ? h('span', { class: 'tab-count' }, String(nAccounts)) : null,
            id === 'handoff' && handoffOn ? h('span', { class: 'tab-dot', 'aria-label': t('ah.on') }) : null,
            id === 'unattended' && uaNow ? h('span', { class: 'tab-dot', 'aria-label': t('ua.on') }) : null,
            id === 'unattended' && uaWait
              ? h(
                  'span',
                  {
                    class: 'seg-badge',
                    'data-tip': tn('ua.waiting', uaWait),
                    'aria-label': tn('ua.waiting', uaWait),
                  },
                  String(uaWait),
                )
              : null,
            id === 'sessions' && pasteCount()
              ? h(
                  'span',
                  {
                    class: 'seg-badge',
                    'data-tip': t('msgn.badge', { n: pasteCount() }),
                    'aria-label': t('msgn.badge', { n: pasteCount() }),
                  },
                  String(pasteCount()),
                )
              : null,
          ),
        ),
      ),
    ])
    // In a narrow window the tabs scroll sideways: the one shown is brought into view, never the page moved.
    const row = nav.firstChild
    const sel = row instanceof HTMLElement ? row.querySelector('.tab[aria-selected=true]') : null
    if (row instanceof HTMLElement && sel instanceof HTMLElement && row.scrollWidth > row.clientWidth) {
      const left = sel.offsetLeft - row.offsetLeft
      if (left < row.scrollLeft) row.scrollLeft = left
      else if (left + sel.offsetWidth > row.scrollLeft + row.clientWidth)
        row.scrollLeft = left + sel.offsetWidth - row.clientWidth
    }
  }
  const away = curPage !== 'accounts' && tabs.some(([id]) => id === curPage)
  // With no account yet the empty state is the whole page: no summary, no health check.
  const none = Boolean(S.state && !S.state.accounts.length)
  for (const id of ['summary', 'accounts-page', 'checkup'])
    $(id).hidden = away || (none && id !== 'accounts-page')
  const onTune = away && curPage === 'tuning'
  const onHandoff = away && curPage === 'handoff'
  const onSessions = away && curPage === 'sessions'
  const onUa = away && curPage === 'unattended'
  $('tuning-page').hidden = !onTune
  $('handoff-page').hidden = !onHandoff
  $('sessions-page').hidden = !onSessions
  $('unattended-page').hidden = !onUa
  const onSkills = away && curPage === 'skills'
  $('skills-page').hidden = !onSkills
  if (onSkills) {
    if (!sl.data && !sl.loading && !sl.error) loadSkills()
    else renderSkillsPage()
  }
  if (onUa) {
    // Read again when the list may have changed (a new Pending Decision) or a while after the last read; never
    // before ua.nextAt, which a failed read puts a full refresh round away, so a failing read is not repeated at once.
    const st = S.state?.unattended
    if (
      uaShouldRead({
        now: Date.now(),
        at: ua.at,
        nextAt: ua.nextAt,
        everyMs: UA_MS,
        loading: Boolean(ua.loading),
        hasData: Boolean(ua.data),
        failed: Boolean(ua.error),
        statusCount: st ? st.pending : undefined,
        listCount: ua.data ? ua.data.pending.length : undefined,
      })
    )
      loadUa()
    renderUaPage()
  }
  if (onSessions) {
    if (hs.mode === 'live' && !sp.data && !sp.error) loadSessions()
    renderSessionsPage()
  }
  if (onTune) {
    if (!tp.data && !tp.loading && !tp.error) loadTuningPage()
    else renderTuningPage()
  }
  if (onHandoff) {
    // A change made elsewhere (Advanced settings, the CLI) makes what the page loaded out of date.
    const stale =
      hp.data &&
      (hp.data.settings.auto !== ahState().settings.auto ||
        hp.data.settings.sameFamily !== ahState().settings.sameFamily)
    if ((!hp.data || stale) && !hp.loading && !hp.error) loadHandoffPage()
    else renderHandoffPage()
  }
}
async function loadTuningPage() {
  // One read at a time: a second refresh while one runs would end its spinner early.
  if (tp.loading) return
  tp.loading = true
  tp.error = null
  renderTuningPage()
  try {
    tp.data = await api('/api/tuning', {})
    tp.at = Date.now()
  } catch (e) {
    tp.error = e
  }
  tp.loading = false
  renderTuningPage()
}
function renderTuningPage() {
  const box = $('tuning-page')
  if (box.hidden) return
  const kids = [
    h(
      'div',
      { class: 'section-head' },
      h('h2', { id: 'h-tuning' }, t('tpage.title')),
      tp.loading ? spinner() : null,
    ),
  ]
  kids.push(h('p', { class: 'muted small' }, t('tune.intro', { days: BOOT.usageDays })))
  const d = tp.data
  if (tp.loading && !d) kids.push(h('p', { class: 'muted' }, spinner(), ' ', t('tune.loading')))
  if (tp.error) kids.push(errorNote(tp.error, loadTuningPage))
  if (d) {
    const seen = d.accounts.filter((a) => a.tuning.status === 'ok' && a.tuning.models.length)
    const idle = d.accounts
      .filter(
        (a) => !seen.includes(a) && a.tuning.status === 'unavailable' && a.tuning.reason !== 'unrecognized',
      )
      .map((a) => a.ref)
    const broken = d.accounts.filter(
      (a) => a.tuning.status === 'unavailable' && a.tuning.reason === 'unrecognized',
    )
    if (!seen.length && !d.groups.length) kids.push(h('p', { class: 'small' }, t('tpage.none')))
    kids.push(tuneBody(d))
    for (const a of broken)
      kids.push(
        h(
          'p',
          { class: 'note note-fail' },
          h('b', { class: 'mono' }, a.ref),
          ' ',
          a.tuning.detail || t('tune.unreadable'),
        ),
      )
    if (idle.length) kids.push(h('p', { class: 'muted small' }, t('tpage.idle', { list: idle.join(', ') })))
  }
  setKids(box, kids)
}

// ---------- skills (spec §3.61, ADR-0135) ----------
// Every skill the user has, when to use it and what to type in each AI. Read when the page opens and on Refresh; what
// was read stays on screen meanwhile, and how often each was called comes a moment later and moves no row.
const SKILL_HITS = 30
const SKILL_CALLED = 8
const SKILL_FOLD_KEY = 'sideby.panel.skillFold'
const sl = {
  data: null,
  error: null,
  loading: false,
  used: null,
  order: null,
  q: '',
  filter: 'all',
  family: '',
  allHits: false,
  allCalled: false,
  els: null,
  rows: new Map(),
  mores: new Map(),
  groups: new Map(),
  folds: {},
  tip: null,
  ask: null,
  moves: 0,
  turn: 0,
  easing: false,
}
try {
  sl.folds = JSON.parse(localStorage.getItem(SKILL_FOLD_KEY) || '{}') || {}
} catch {}
async function loadSkills() {
  if (sl.loading) return
  sl.loading = true
  sl.error = null
  renderSkillsPage()
  try {
    const { moves } = sl
    const d = await api('/api/skills', {})
    // WHY: a list read before a move that is now done would put the skill back for a moment.
    if (moves === sl.moves) sl.data = d
  } catch (e) {
    sl.error = e
  }
  sl.loading = false
  renderSkillsPage()
  if (sl.error || !sl.data.skills.length) return
  try {
    sl.used = await api('/api/skills/usage', {})
    renderSkillsPage()
  } catch {}
}
function skillWords() {
  return sl.q.trim().split(/\s+/).filter(Boolean)
}
function skillToolbar() {
  const q = h('input', {
    type: 'search',
    class: 'search-input',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': t('skp.searchPh'),
    placeholder: t('skp.searchPh'),
    value: sl.q || null,
  })
  q.addEventListener('input', () => {
    sl.q = q.value
    sl.allHits = false
    renderSkillsPage()
  })
  q.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !q.value) return
    e.preventDefault()
    q.value = ''
    sl.q = ''
    renderSkillsPage()
  })
  const fam = selectMenu({ class: 'tb-select', 'aria-label': t('skp.family') })
  fam.replaceChildren(
    h('option', { value: '' }, t('skp.allAi')),
    ...sl.data.families.filter((f) => f.known).map((f) => h('option', { value: f.id }, f.title)),
  )
  fam.value = sl.family
  fam.addEventListener('change', () => {
    sl.family = fam.value
    renderSkillsPage()
  })
  const chips = h('div', { class: 'skp-chips' })
  const list = h('div', { class: 'skp-list' })
  const flow = h('span', { class: 'skp-flow-slot' })
  sl.els = {
    lang,
    q,
    chips,
    list,
    error: h('div', { class: 'skp-error' }),
    shownError: null,
    problems: h('div', { class: 'skp-error' }),
    bar: h(
      'div',
      { class: 'toolbar' },
      h('label', { class: 'search' }, icon('search', 'search-ic'), q),
      fam,
      flow,
    ),
    flow,
    flowSig: '',
  }
}
// ADR-0141: the choice is one for every list; this page has no steps itself, so it says where they show.
const SKILL_FLOW_NAMES = { 'My workflow': 'skp.workflowMine', 'Idea to ship': 'skp.workflowCommon' }
const skillFlowName = (w) =>
  SKILL_FLOW_NAMES[w.name] && (!w.own || w.id === 'mine') ? t(SKILL_FLOW_NAMES[w.name]) : w.name
function skillFlowPick() {
  const all = sl.data.workflows ?? []
  if (all.length < 2 || BOOT.readOnly) return null
  const pick = selectMenu({ class: 'tb-select', 'aria-label': t('skp.workflow') })
  pick.replaceChildren(...all.map((w) => h('option', { value: w.id }, skillFlowName(w))))
  pick.value = sl.data.workflow
  pick.addEventListener('change', () => saveSkillFlow(pick.value))
  return h('label', { class: 'skp-flow small muted', title: t('skp.workflowTip') }, t('skp.workflow'), pick)
}
async function saveSkillFlow(id, undo = false) {
  const nameOf = (x) => {
    const w = sl.data.workflows.find((y) => y.id === x)
    return w ? skillFlowName(w) : x
  }
  try {
    const r = await api('/api/skills/workflow', { id, undo })
    sl.data = { ...sl.data, workflow: r.current, workflows: r.workflows }
    toast(t('skp.workflowOn', { name: nameOf(sl.data.workflow) }), {
      kind: 'ok',
      key: 'skill-flow',
      ...(!undo && r.applied
        ? { duration: 10000, action: { label: t('toast.undo'), run: () => saveSkillFlow(r.previous, true) } }
        : {}),
    })
  } catch (e) {
    toast(t('skp.workflowFailed', { msg: e.message }), { kind: 'fail', key: 'skill-flow' })
  }
  if (sl.els) sl.els.flowSig = ''
  renderSkillsPage()
}
function skillCallsOf(s) {
  const by = new Map()
  for (const f of sl.data.families) {
    const x = s.families[f.id]
    if (!x?.invocation || x.state === 'off' || x.state === 'missing' || (sl.family && f.id !== sl.family))
      continue
    if (!by.has(x.invocation)) by.set(x.invocation, { call: x.invocation, of: [] })
    by.get(x.invocation).of.push(f)
  }
  return [...by.values()]
}
function skillRow(item) {
  const { s } = item
  const words = skillWords().map((w) => w.replace(/^[/$](?=.)/, ''))
  // ADR-0143: among the others a skill only the user calls has the crossed eye and no more; its own part says the rest.
  const told = item.manual && (item.common || words.length > 0)
  const still = told ? skillSight(s).see.filter((id) => !item.common?.includes(id)) : []
  const sig = JSON.stringify([s, item.usable, still, !item.common, item.untried, words, sl.family, lang])
  // WHY: rows without marks are kept apart, so clearing the search puts them back instead of building them again.
  const at = (words.length ? ' ' : item.common ? '\n' : '') + s.name
  const had = sl.rows.get(at)
  if (had?.sig === sig) return had.node
  const mark = (text) =>
    words.length ? highlightParts(text, words).map((p) => (p.hit ? h('mark', null, p.text) : p.text)) : text
  const calls = skillCallsOf(s)
  const fam = sl.family && family(sl.family).title
  const why = sl.family ? s.families[sl.family]?.why : undefined
  const node = h(
    'li',
    {
      class: 'skp-row' + (item.usable ? '' : ' off'),
      'data-skill': s.name,
      'data-part': item.common ? 'called' : 'list',
    },
    h(
      'div',
      { class: 'skp-main' },
      h(
        'div',
        { class: 'skp-name' },
        h('b', { class: 'mono' }, mark(s.name)),
        told && !item.common
          ? h('span', { class: 'tag', title: t('skp.calledHint') }, t('skp.called'))
          : null,
        item.common && s.manualBy === 'own' ? h('span', { class: 'tag' }, t('skp.callOwn')) : null,
        item.untried
          ? h('span', { class: 'tag skp-new', title: t('skp.untriedTip') }, t('skp.untried'))
          : null,
      ),
      h(
        'p',
        { class: 'skp-hint', title: s.hint || null },
        item.usable
          ? s.hint
            ? mark(s.hint)
            : t('skp.noHint')
          : t('skp.off.' + (fam ? why || 'ai' : 'none'), { ai: fam }),
      ),
      s.note ? h('p', { class: 'skp-say' }, s.note) : null,
      still.length ? h('p', { class: 'skp-say' }, skillAisSay('skp.callRow', still)) : null,
    ),
    h(
      'div',
      { class: 'skp-calls' },
      calls.map((c) =>
        h(
          'button',
          {
            class: 'chip chip-btn mono',
            type: 'button',
            'aria-label': t('skp.copyFor', { text: c.call, ai: c.of.map((f) => f.title).join(', ') }),
            title: t('skp.copyFor', { text: c.call, ai: c.of.map((f) => f.title).join(', ') }),
            onclick: () => copyText(c.call),
          },
          c.of.map((f) => badge(f.id, 'xs')),
          h('span', { class: 'skp-call' }, c.call),
          icon('copy'),
        ),
      ),
    ),
    skillEye(s),
  )
  sl.rows.set(at, { sig, node })
  return node
}
// ---------- only when you call it (spec §3.63, ADR-0143) ----------
// The eye at the end of a row says first what moving the skill changes, in the row itself; its button writes, and the
// toast carries the undo.
const SKILL_MS = 180
function skillAis(ids) {
  const names = ids.map((id) => sl.data.families.find((f) => f.id === id)?.title ?? id)
  if (names.length < 2) return names.join('')
  return names.slice(0, -1).join(t('skp.andSep')) + t('skp.andLast') + names[names.length - 1]
}
const skillAisSay = (key, ids) => tn(key, ids.length, { ais: skillAis(ids) })
function skillEye(s) {
  if (s.manualBy === 'own' || (s.manualBy && BOOT.readOnly)) {
    const says = t(s.manualBy === 'own' ? 'skp.callOwn' : 'skp.called')
    return h('span', { class: 'skp-eye', role: 'img', title: says, 'aria-label': says }, icon('eyeOff'))
  }
  if (BOOT.readOnly) return null
  const off = s.manualBy === 'user'
  // WHY: hidden from the AI too, one only the AI can use would be of use to nobody.
  if (
    !off &&
    (s.aiOnly ||
      !Object.keys(s.families).some((id) => s.families[id].invocation && s.families[id].state !== 'off'))
  )
    return null
  const label = t(off ? 'skp.callToo' : 'skp.callOnly')
  return h(
    'button',
    {
      class: 'icon-btn skp-eye',
      type: 'button',
      'data-key': 'ske:' + s.name,
      title: label,
      'aria-label': label + ': ' + s.name,
      'aria-expanded': 'false',
      onclick: (e) =>
        sl.ask?.el.parentNode?.contains(e.currentTarget)
          ? closeSkillAsk()
          : askSkill(s, off, e.currentTarget),
    },
    icon(off ? 'eyeOff' : 'eye'),
  )
}
const skillRowOf = (name, part) =>
  [...(sl.els?.list.querySelectorAll('.skp-row[data-skill="' + CSS.escape(name) + '"]') ?? [])].find(
    (x) => x.dataset.part === part && !x.closest('[inert]'),
  )
async function askSkill(s, off, eye) {
  if (sl.ask?.busy) return
  closeSkillAsk()
  const { name } = s
  const { part } = eye.closest('.skp-row').dataset
  const turn = ++sl.turn
  const wait = setTimeout(() => eye.replaceChildren(spinner()), 250)
  let r = null
  try {
    r = await api('/api/skills/manual', { names: [name], off })
  } catch (e) {
    if (e.code === 'not-found') skillGone(name)
    else toast(e.message, { kind: 'fail', key: 'skill-manual:' + name })
    return
  } finally {
    clearTimeout(wait)
    if (eye.querySelector('.spin')) eye.replaceChildren(icon(off ? 'eyeOff' : 'eye'))
  }
  if (turn !== sl.turn || sl.ask?.busy) return
  // WHY: moved from somewhere else since the list was read: show it where it is now.
  if (!r.changed) {
    loadSkills()
    return
  }
  const after = r.changesInfo.find((x) => x.name === name)?.hides ?? {}
  const see = Object.keys(after).filter((id) => !after[id])
  const hide = off
    ? skillSight(s).hide.filter((id) => see.includes(id))
    : Object.keys(after).filter((id) => after[id])
  const said = off
    ? [hide.length ? t('skp.callBack', { ais: skillAis(hide), name }) : t('skp.callBackOnly')]
    : hide.length
      ? [
          t('skp.callHides', { ais: skillAis(hide), name }),
          see.length ? skillAisSay('skp.callSees', see) : null,
        ]
      : [skillAisSay('skp.callSeesOnly', see)]
  const bad = h('div', { class: 'reveal-in note-fail-text', role: 'alert' })
  const badBox = h('div', { class: 'reveal' }, bad)
  const go = h(
    'button',
    {
      class: 'btn btn-sm btn-primary',
      type: 'button',
      'data-key': 'skg:' + name,
      onclick: () => moveSkill(name, off),
    },
    t(off ? 'skp.callToo' : 'skp.callOnly'),
  )
  const cancel = h(
    'button',
    { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => closeSkillAsk(true) },
    t('btn.cancel'),
  )
  const el = h(
    'div',
    { class: 'reveal skp-ask' },
    h(
      'div',
      { class: 'reveal-in' },
      h(
        'div',
        { class: 'skp-ask-box' },
        said.map((x) => x && h('p', null, x)),
        badBox,
        h('div', { class: 'btn-row' }, go, cancel),
      ),
    ),
  )
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    closeSkillAsk(true)
  })
  sl.ask = { name, part, el, bad, badBox, go, busy: false }
  placeSkillAsk()
  void el.offsetHeight
  el.classList.add('is-open')
}
// WHY: the words and buttons are one element that goes with the skill, so a redraw of the list never closes them.
function placeSkillAsk() {
  const a = sl.ask
  if (!a) return
  const row = skillRowOf(a.name, a.part)
  if (!row) {
    if (a.busy) return
    sl.ask = null
    // WHY: a row that folds away takes its words along; any other may come back, and then without them.
    if (!a.el.closest('[inert]')) dropSkillAsk(a.el.closest('.skp-row'))
    return
  }
  if (a.el.parentNode !== row) row.append(a.el)
  const eye = row.querySelector('.skp-eye')
  if (eye?.getAttribute('aria-expanded') === 'false') eye.setAttribute('aria-expanded', 'true')
}
function dropSkillAsk(row) {
  row?.querySelector('.skp-ask')?.remove()
  row?.querySelector('button.skp-eye')?.setAttribute('aria-expanded', 'false')
}
function closeSkillAsk(focus = false) {
  const a = sl.ask
  if (!a || a.busy) return
  sl.ask = null
  const eye = a.el.parentNode?.querySelector('.skp-eye')
  eye?.setAttribute('aria-expanded', 'false')
  if (focus) eye?.focus({ preventScroll: true })
  void a.el.offsetHeight
  a.el.classList.remove('is-open')
  a.el.inert = true
  setTimeout(() => a.el.remove(), REDUCED ? 0 : 300)
}
function skillGone(name) {
  toast(t('skp.callGone', { name }), { kind: 'fail', key: 'skill-manual:' + name })
  loadSkills()
}
async function moveSkill(name, off) {
  const a = sl.ask
  if (!a || a.busy) return
  a.busy = true
  a.go.style.minWidth = a.go.offsetWidth + 'px'
  a.go.textContent = t('skp.callSaving')
  a.go.setAttribute('aria-busy', 'true')
  a.badBox.classList.remove('is-open')
  try {
    const r = await api('/api/skills/manual', { names: [name], off, confirm: true })
    skillMoved(r)
    toast(t(off ? 'skp.callMovedBack' : 'skp.callMoved', { name }), {
      key: 'skill-manual:' + name,
      ...(r.applied
        ? {
            duration: 10000,
            action: { label: t('toast.undo'), run: () => undoSkillMove(name, r.changes, !off) },
          }
        : {}),
    })
  } catch (e) {
    a.busy = false
    a.go.removeAttribute('aria-busy')
    a.go.textContent = t('btn.retry')
    if (e.code === 'not-found') {
      sl.ask = null
      skillGone(name)
      return
    }
    a.bad.textContent = t('skp.callFailed', {
      name,
      msg: e.message.replace(/[.。]$/, ''),
      cmd: 'sideby skills manual ' + name + (off ? ' --off' : ''),
    })
    a.badBox.classList.add('is-open')
  }
}
async function undoSkillMove(name, names, off) {
  try {
    skillMoved(await api('/api/skills/manual', { names, off, undo: true, confirm: true }))
  } catch (e) {
    toast(t('skp.callUndoFailed', { msg: e.message }), {
      kind: 'fail',
      key: 'skill-manual:' + name,
      duration: 10000,
      action: { label: t('btn.retry'), run: () => undoSkillMove(name, names, off) },
    })
  }
}
function skillMoved(r) {
  const a = sl.ask?.busy ? sl.ask : null
  const focused = a?.el.contains(document.activeElement)
  if (a) a.busy = false
  sl.moves++
  sl.data = r.list
  sl.easing = true
  try {
    renderSkillsPage()
  } finally {
    sl.easing = false
  }
  if (a && sl.ask === a) closeSkillAsk(focused)
  else if (focused) sl.els?.list.querySelector('summary')?.focus({ preventScroll: true })
}
function settleSkill(node) {
  if (node._going)
    for (const row of node.matches('.skp-row') ? [node] : node.querySelectorAll('.skp-row')) dropSkillAsk(row)
  node._move?.cancel()
  node._move = null
  node._going = false
  node.inert = false
  node.style.overflow = ''
}
function easeSkill(node, out) {
  const css = getComputedStyle(node)
  const gap = parseFloat(getComputedStyle(node.parentNode).rowGap) || 0
  const full = {
    height: css.height,
    paddingTop: css.paddingTop,
    paddingBottom: css.paddingBottom,
    borderTopWidth: css.borderTopWidth,
    borderBottomWidth: css.borderBottomWidth,
    marginBottom: '0px',
    opacity: 1,
  }
  const flat = Object.fromEntries(Object.keys(full).map((k) => [k, k === 'opacity' ? 0 : '0px']))
  flat.marginBottom = -gap + 'px'
  node.style.overflow = 'hidden'
  const move = node.animate(out ? [full, flat] : [flat, full], {
    duration: SKILL_MS,
    easing: EASE,
    fill: out ? 'forwards' : 'none',
  })
  node._move = move
  move.finished.then(
    () => {
      if (node._move !== move) return
      if (out) node.remove()
      settleSkill(node)
    },
    () => {},
  )
}
// WHY: nodes already in place are not touched, so an open group and the focus stay.
function placeKids(box, nodes) {
  const ease = sl.easing && box.isConnected && moving()
  const keep = new Set(nodes)
  const next = new Map()
  for (const n of nodes) next.set(n.dataset.skill, n)
  for (const old of [...box.children]) {
    if (keep.has(old) || old._going) continue
    const to = old.dataset.skill && next.get(old.dataset.skill)
    if (to && to.parentNode !== box) {
      const key = old.contains(document.activeElement) && document.activeElement.getAttribute('data-key')
      old.replaceWith(to)
      if (key) to.querySelector('[data-key="' + CSS.escape(key) + '"]')?.focus({ preventScroll: true })
    } else if (ease) {
      old._going = true
      old.inert = true
      easeSkill(old, true)
    } else old.remove()
  }
  const here = (n) => {
    while (n?._going && !keep.has(n)) n = n.nextElementSibling
    return n
  }
  let at = here(box.firstElementChild)
  for (const n of nodes) {
    const back = n._going
    if (back) settleSkill(n)
    if (n === at) {
      at = here(at.nextElementSibling)
      continue
    }
    const enters = n.parentNode !== box
    box.insertBefore(n, at)
    if (ease && enters) easeSkill(n, false)
  }
}
// WHY: one node for each, so a refresh with the same answer draws nothing.
function skillMore(key, text, run) {
  let m = sl.mores.get(key)
  if (!m) {
    const btn = h('button', { class: 'link-btn', type: 'button', onclick: () => m.run() })
    m = { btn, node: h('li', { class: 'skp-row' }, btn), run }
    sl.mores.set(key, m)
  }
  m.run = run
  if (m.btn.textContent !== text) m.btn.textContent = text
  return m.node
}
function moreCalled(list) {
  const from = list.getBoundingClientRect().height
  sl.allCalled = true
  renderSkillsPage()
  list.children[SKILL_CALLED]?.querySelector('button')?.focus({ preventScroll: true })
  if (!moving()) return
  list.style.overflow = 'hidden'
  const to = list.getBoundingClientRect().height
  const a = list.animate([{ height: from + 'px' }, { height: to + 'px' }], {
    duration: SKILL_MS,
    easing: EASE,
  })
  a.onfinish = () => {
    list.style.overflow = ''
  }
}
function skillGroup(key, title, items, open, { total = items.length, tip = null, more = null } = {}) {
  let g = sl.groups.get(key)
  if (!g) {
    const name = h('span', { class: 'skp-title' })
    const count = h('span', { class: 'muted small' })
    const names = h('span', { class: 'skp-names muted small' })
    const list = h('ul', { class: 'skp-rows' })
    const box = h('details', { class: 'group-list skp-group' })
    box.append(h('summary', null, icon('chevron'), name, names, count), ...(tip ? [tip] : []), list)
    box.open = open
    box.firstElementChild.addEventListener('click', () => {
      if (!box.open) g.fill()
    })
    box.addEventListener('toggle', () => {
      if (box.open === g.open) return
      g.open = box.open
      sl.folds[key] = !box.open
      try {
        localStorage.setItem(SKILL_FOLD_KEY, JSON.stringify(sl.folds))
      } catch {}
    })
    g = { box, name, count, names, list, open }
    sl.groups.set(key, g)
  }
  const said = [title, String(total), items.map((i) => i.s.name).join(', ')]
  for (const [el, text] of [
    [g.name, said[0]],
    [g.count, said[1]],
    [g.names, said[2]],
  ])
    if (el.textContent !== text) el.textContent = text
  // WHY: a folded group builds its rows when it opens (ADR-0135: a keystroke stays under 8 ms at 200 skills).
  g.fill = () => placeKids(g.list, items.map(skillRow).concat(more ? [more] : []))
  if (g.box.open) g.fill()
  return g.box
}
// ADR-0143: the skills only the user calls, once more: always there while the whole list shows, so an empty part says how
// to fill it; folded from the start when it would push the others down.
function skillCalled(items) {
  if (!items.length && (BOOT.readOnly || sl.filter !== 'all')) return null
  const sight = items.map((i) => skillSight(i.s))
  const common = items.length
    ? sl.data.families.map((f) => f.id).filter((id) => sight.every((x) => x.see.includes(id)))
    : []
  const sees = [...new Set(sight.flatMap((x) => x.see))]
  const sig = JSON.stringify([items.length > 0, common, sight.some((x) => x.hide.length), sees, lang])
  if (sl.tip?._sig !== sig) {
    sl.tip ??= h('p', { class: 'skp-tip' })
    sl.tip._sig = sig
    setKids(
      sl.tip,
      !items.length
        ? [
            tx('skp.calledNone', { eye: icon('eye') }),
            ' ',
            h(
              'button',
              {
                class: 'link-btn',
                type: 'button',
                onclick: () => openAsk({ text: t('ai.ask.skillsManual') }),
              },
              t('skp.calledAsk'),
            ),
          ]
        : sight.some((x) => x.hide.length)
          ? [
              t('skp.calledHint'),
              common.length ? (lang === 'zh' ? '' : ' ') + skillAisSay('skp.calledExcept', common) : null,
            ]
          : [skillAisSay('skp.calledAll', sees)],
    )
  }
  // WHY: one part for every filter: its hint is one element, and a second part would take it from the first.
  const key = 'called'
  const all = sl.allCalled || items.length <= SKILL_CALLED
  const rows = (all ? items : items.slice(0, SKILL_CALLED)).map((i) => ({ ...i, common }))
  const more = all
    ? null
    : skillMore(key, t('skp.moreCalled', { n: items.length - SKILL_CALLED }), () =>
        moreCalled(sl.groups.get(key).list),
      )
  return skillGroup(key, t('skp.called'), rows, !(sl.folds[key] ?? items.length > SKILL_CALLED), {
    total: items.length,
    tip: sl.tip,
    more,
  })
}
function renderSkillsPage() {
  const box = $('skills-page')
  if (box.hidden) return
  const d = sl.data
  const asked = sl.ask?.el.querySelector(':focus')
  const kids = [
    h('div', { class: 'section-head' }, h('h2', { id: 'h-skills' }, t('page.skills'))),
    h('p', { class: 'muted small' }, t('skp.desc')),
  ]
  if (sl.error && !d?.skills.length) kids.push(errorNote(sl.error, loadSkills))
  if (!d) {
    if (sl.loading) kids.push(h('p', { class: 'muted' }, spinner(), ' ', t('skp.loading')))
    setKids(box, kids)
    sl.els = null
    return
  }
  if (!d.skills.length) {
    kids.push(
      h(
        'div',
        { class: 'panel skp-empty' },
        h('b', null, t('skp.emptyTitle')),
        h('p', { class: 'muted' }, t('skp.emptyDesc')),
        h(
          'div',
          { class: 'btn-row' },
          h(
            'button',
            {
              class: 'btn btn-primary',
              type: 'button',
              onclick: () => openAsk({ text: t('ai.ask.skillsNew') }),
            },
            t('skp.askAi'),
          ),
        ),
      ),
    )
    setKids(box, kids)
    sl.els = null
    return
  }
  const fresh = !sl.els || sl.els.lang !== lang || !box.contains(sl.els.q)
  if (fresh) {
    skillToolbar()
    if (!sl.ask?.busy) sl.ask = null
    sl.order = sl.used?.known ? sl.used : null
  }
  const view = skillView(d.skills, {
    family: sl.family,
    words: skillWords(),
    filter: sl.filter,
    used: sl.used,
    order: sl.order,
    now: Date.now(),
  })
  const flowSig = JSON.stringify([d.workflow, d.workflows ?? []])
  if (sl.els.flowSig !== flowSig) {
    sl.els.flowSig = flowSig
    const pick = skillFlowPick()
    setKids(sl.els.flow, pick ? [pick] : [])
  }
  const { chips, list, bar } = sl.els
  const shown = ['all', 'usable', 'recent', 'untried'].filter(
    (f) =>
      f === 'all' ||
      f === sl.filter ||
      (f === 'recent' || f === 'untried' ? !sl.used || (sl.used.known && view.counts[f]) : view.counts[f]),
  )
  const chipSig = JSON.stringify([shown, view.counts, sl.filter, Boolean(sl.used)])
  if (chips._sig !== chipSig) {
    chips._sig = chipSig
    swapKids(
      chips,
      shown.map((f) =>
        h(
          'button',
          {
            class: 'chip chip-btn' + (sl.filter === f ? ' chip-accent' : ''),
            type: 'button',
            'data-key': 'skf:' + f,
            title: f === 'all' || f === 'usable' ? null : t('skp.' + f + 'Tip'),
            'aria-pressed': sl.filter === f ? 'true' : 'false',
            onclick: () => {
              sl.filter = sl.filter === f ? 'all' : f
              renderSkillsPage()
            },
          },
          t('skp.' + f),
          h('b', null, (f === 'recent' || f === 'untried') && !sl.used ? '…' : String(view.counts[f])),
        ),
      ),
    )
  }
  const many = view.counts.all > 30
  const plain = view.groups.length === 1 && !view.groups[0].scene
  const items = plain ? view.groups[0].items : []
  const capped = skillWords().length > 0 && !sl.allHits && items.length > SKILL_HITS
  const nodes = plain
    ? [
        skillGroup(
          ' list',
          skillWords().length ? t('skp.found') : t('page.skills'),
          capped ? items.slice(0, SKILL_HITS) : items,
          true,
          {
            total: items.length,
            more: capped
              ? skillMore(' list', t('skp.more', { n: items.length }), () => {
                  sl.allHits = true
                  renderSkillsPage()
                })
              : null,
          },
        ),
      ]
    : view.groups.map((g) => {
        const key = sl.filter + ' ' + g.scene
        return skillGroup(
          key,
          g.scene || t('skp.other'),
          g.items,
          !(sl.folds[key] ?? (many && sl.filter === 'all')),
        )
      })
  const called = skillWords().length ? null : skillCalled(view.called)
  if (called) nodes.unshift(called)
  if (!view.shown)
    nodes.push(
      h(
        'div',
        { class: 'panel skp-empty' },
        h('b', null, t('skp.noMatch')),
        h(
          'div',
          { class: 'btn-row' },
          h(
            'button',
            {
              class: 'btn',
              type: 'button',
              onclick: () => {
                sl.filter = 'all'
                sl.q = ''
                sl.els.q.value = ''
                renderSkillsPage()
                sl.els.q.focus()
              },
            },
            t('skp.clear'),
          ),
        ),
      ),
    )
  placeKids(list, nodes)
  placeSkillAsk()
  if (asked && document.activeElement !== asked) asked.focus({ preventScroll: true })
  if (sl.els.shownError !== sl.error) {
    sl.els.shownError = sl.error
    swapKids(sl.els.error, sl.error ? [errorNote(sl.error, loadSkills)] : [])
  }
  const said = JSON.stringify(d.problems)
  if (sl.els.said !== said) {
    sl.els.said = said
    swapKids(
      sl.els.problems,
      d.problems.length
        ? [
            h(
              'details',
              { class: 'note' },
              h('summary', null, t('skp.problems', { n: d.problems.length })),
              d.problems.map((p) => h('p', { class: 'mono small' }, p)),
            ),
          ]
        : [],
    )
  }
  if (!fresh) return
  setKids(box, [
    ...kids,
    sl.els.error,
    bar,
    chips,
    sl.els.problems,
    list,
    h(
      'p',
      { class: 'muted small' },
      t('skp.orca'),
      ' ',
      h(
        'button',
        { class: 'link-btn', type: 'button', onclick: () => openAsk({ text: t('ai.ask.skillsUntried') }) },
        t('skp.askUntried'),
      ),
    ),
  ])
}

window.addEventListener('hashchange', () => {
  if (/^#reset=/.test(location.hash)) {
    resetFromHash()
    return
  }
  navSeq++
  curPage = pageFromHash()
  if (location.hash === '#urgent') ua.toUrgent = true
  if (curPage === 'sessions') {
    const m = location.hash === '#live' ? 'live' : 'history'
    if (m !== hs.mode) {
      hs.mode = m
      sp.drawn = ''
    }
  }
  renderPageChrome()
  renderBanners()
  if (curPage === 'sessions' && Date.now() - ib.at >= INB_MS) loadInbound()
  if (curPage === 'sessions' && !oc.loading && (!oc.data || Date.now() - oc.at >= SESS_MS)) loadOrcaStatus()
})

// ---------- sessions (spec §3.32, ADR-0039) ----------
// What every Account is running now, one row per Live Session, with "Copy for AI" and a menu for the id and the resume
// command. Read once at start so the page opens at its final size, then every SESS_MS while it shows. An answer
// that draws the same rows draws nothing; a new one waits while a menu or popover of the page is open, and the
// focused button keeps focus (swapKids). The "x min ago" texts change in place every second.
const SESS_MS = 5000
const sp = {
  data: null,
  loading: null,
  error: null,
  at: 0,
  drawn: '',
  pending: false,
  copied: {},
  opening: false,
  msgs: {},
  order: [],
  touchedAt: 0,
  anew: false,
  visited: [],
}
// ADR-0154: the order holds while the list is in use; a new visit, Refresh or five quiet minutes order it anew.
const SESS_HOLD_MS = 5 * 60_000
for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown'])
  $('sessions-page').addEventListener(type, () => (sp.touchedAt = performance.now()), { passive: true })
function orderAnew() {
  sp.order = []
  // WHY: the list kept from before is drawn first, and the answer on its way may put another project on top.
  sp.anew = true
}
function loadSessions() {
  if (sp.loading) return sp.loading
  sp.loading = readSessions()
  return sp.loading
}
async function readSessions() {
  try {
    // The chips of the latest Messages come with the list; when they cannot be read the rows keep the last ones.
    const seq = ++mn.asked
    const [data, msgs] = await Promise.all([
      api('/api/sessions', {}),
      api('/api/sessions/messages', {}).catch(() => null),
    ])
    sp.data = data
    sp.error = null
    if (sp.anew) sp.order = []
    sp.anew = false
    if (msgs?.latest) noteMessages(msgs.latest, seq)
    if (Date.now() - ib.at >= INB_MS) loadInbound()
    if (!oc.loading && (!oc.data || Date.now() - oc.at >= SESS_MS)) loadOrcaStatus()
  } catch (e) {
    sp.error = e
  }
  sp.at = Date.now()
  sp.loading = null
  void sideKeptLook()
  renderSessionsPage()
}
// ---------- receiving Messages (ADR-0045) ----------
// Whether each Claude settings file lets its sessions show a Message from another session at once, or holds it for
// approval in that terminal (dropped after about 5 minutes). Read with the Sessions list every INB_MS and after a
// change. The dialog lists each file, its value now and the change, and only its button writes; the toast carries
// the undo.
const INB_MS = 60000
const ib = { data: null, error: null, loading: null, busy: false, at: 0, bannerEl: undefined }
function loadInbound() {
  if (ib.loading) return ib.loading
  ib.loading = (async () => {
    try {
      ib.data = await api('/api/messages/inbound', {})
      ib.error = null
    } catch (e) {
      ib.error = e
    }
    ib.at = Date.now()
    ib.loading = null
    renderBanners()
    renderSessionsPage()
    if (dlg.kind === 'inbound' && dlg.el && dlg.el.open) renderInbound()
  })()
  return ib.loading
}
function inboundGroups() {
  return ib.data?.groups || []
}
function inboundTodo() {
  return groupsToAccept(inboundGroups())
}
function inboundWaiting() {
  return inboundGroups()
    .filter((g) => g.waits)
    .flatMap((g) => g.accounts)
    .map(shortRef)
}
function inboundShape() {
  return inboundGroups().length > 0
}
const refList = (refs) => refs.join(lang === 'zh' ? '、' : ', ')
// Shown above the Sessions page, in both its views. It grows from nothing to its own height when it first
// appears and shrinks back when it goes (inboundBannerKept keeps the old one on screen while it leaves).
function inboundBanner() {
  const refs = inboundWaiting()
  if (curPage !== 'sessions' || !refs.length || prefs.inbHide) return inboundBannerKept()
  const text = h('div', null, t('inb.banner', { refs: refList(refs) }))
  const attrs = { class: 'banner banner-warn', role: 'status', 'data-key': 'inb-banner' }
  if (BOOT.readOnly) return h('div', attrs, text)
  return h(
    'div',
    attrs,
    text,
    h(
      'div',
      { class: 'banner-actions' },
      h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: openInbound }, t('inb.go')),
      h(
        'button',
        {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => {
            prefs.inbHide = true
            savePrefs()
            renderBanners()
            toast(t('inb.hidden'))
          },
        },
        t('inb.keep'),
      ),
    ),
  )
}
function inboundBannerKept() {
  const old = $('banners').querySelector('[data-key="inb-banner"]')
  if (
    !(old instanceof HTMLElement) ||
    old.dataset.leaving ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return null
  old.dataset.leaving = '1'
  old.style.pointerEvents = 'none'
  old.animate(bannerFrames(old).reverse(), { duration: 180, easing: 'ease-in-out', fill: 'forwards' })
  setTimeout(renderBanners, 180)
  return old
}
// From nothing to the banner's measured height, padding, border and margin, so nothing below it jumps.
function bannerFrames(el) {
  const cs = getComputedStyle(el)
  const full = {
    height: el.offsetHeight + 'px',
    paddingTop: cs.paddingTop,
    paddingBottom: cs.paddingBottom,
    marginTop: cs.marginTop,
    marginBottom: cs.marginBottom,
    borderTopWidth: cs.borderTopWidth,
    borderBottomWidth: cs.borderBottomWidth,
    opacity: 1,
    boxSizing: 'border-box',
    overflow: 'hidden',
  }
  const none = {
    ...full,
    height: '0px',
    paddingTop: '0px',
    paddingBottom: '0px',
    marginTop: '0px',
    marginBottom: '0px',
    borderTopWidth: '0px',
    borderBottomWidth: '0px',
    opacity: 0,
  }
  return [none, full]
}
function growInboundBanner() {
  const el = $('banners').querySelector('[data-key="inb-banner"]:not([data-leaving])')
  if (el === ib.bannerEl) return
  // A banner already there when the page opened just shows; one that arrives later grows in.
  if (el && ib.bannerEl !== undefined && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    el.animate(bannerFrames(el), { duration: 180, easing: 'ease-out' })
  ib.bannerEl = el
}
// Opens at its final size: the files are read first when they are not in yet.
async function openInbound() {
  if (!ib.data) await loadInbound()
  showDialog('inbound')
  renderInbound()
  if (Date.now() - ib.at >= 5000) loadInbound()
}
function inboundChip(g) {
  if (g.state === 'accept') return ['ok', 'inb.state.accept']
  if (g.state === 'hold') return ['warn', 'inb.state.hold']
  if (g.state === 'default') return g.waits ? ['warn', 'inb.state.defaultWaits'] : ['', 'inb.state.default']
  if (g.state === 'refuse') return ['', 'inb.state.refuse']
  return ['fail', 'inb.state.cannot']
}
function renderInbound() {
  const groups = inboundGroups()
  const todo = inboundTodo()
  const body = [h('p', { class: 'small' }, t('inb.explain'))]
  if (!ib.data) body.push(errorNote(ib.error || new Error(t('inb.none')), () => loadInbound()))
  else if (!groups.length) body.push(h('p', { class: 'muted small' }, t('inb.none')))
  else {
    body.push(
      h(
        'ul',
        { class: 'rc-list' },
        groups.map((g) => {
          const [tone, key] = inboundChip(g)
          return h(
            'li',
            { class: 'rc-row' },
            h(
              'div',
              null,
              h('code', null, g.file),
              ' ',
              h('span', { class: 'chip chip-sm' + (tone ? ' chip-' + tone : '') }, t(key)),
            ),
            h('div', { class: 'muted small' }, t('rc.usedBy', { refs: refList(g.accounts.map(shortRef)) })),
            g.reason
              ? h('div', { class: 'muted small' }, g.why ? t('settings.why.' + g.why) : g.reason)
              : null,
            !BOOT.readOnly && todo.includes(g)
              ? h(
                  'div',
                  { class: 'small rc-change' },
                  keyChange('crossSessionInbound', g.state === 'hold' ? '"hold"' : null, '"accept"'),
                )
              : null,
          )
        }),
      ),
    )
    if (BOOT.readOnly) body.push(h('p', { class: 'small' }, t('inb.readOnly')))
    else if (todo.length) body.push(h('p', { class: 'small muted' }, t('inb.confirmNote')))
    else if (groups.every((g) => g.state === 'accept'))
      body.push(h('p', { class: 'small muted' }, t('inb.allSet')))
  }
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: ib.busy, onclick: () => dlg.el.close() },
      t('btn.close'),
    ),
  ]
  if (!BOOT.readOnly && groups.some((g) => g.undo))
    foot.push(
      h('button', { class: 'btn', type: 'button', disabled: ib.busy, onclick: inboundUndo }, t('inb.undo')),
    )
  if (!BOOT.readOnly && todo.length)
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          disabled: ib.busy,
          'aria-busy': ib.busy ? 'true' : null,
          onclick: inboundAccept,
        },
        ib.busy ? spinner() : null,
        t('inb.accept'),
      ),
    )
  setKids(dlg.el, dialogFrame(t('inb.title'), null, body, foot))
}
function inboundBusy(v) {
  ib.busy = v
  if (dlg.kind === 'inbound' && dlg.el && dlg.el.open) renderInbound()
}
async function inboundAccept() {
  inboundBusy(true)
  try {
    const r = await api('/api/messages/inbound/accept', {
      confirm: true,
      files: inboundTodo().map((g) => g.file),
    })
    if (r.changedSince) toast(t('as.changedSince'), { kind: 'fail' })
    else if (r.ok) {
      if (dlg.kind === 'inbound' && dlg.el.open) dlg.el.close()
      toast(t('inb.done'), {
        kind: 'ok',
        key: 'inb',
        action: { label: t('toast.undo'), run: inboundUndo },
        duration: 12000,
      })
    } else toast(t('inb.failed', { msg: r.message }), { kind: 'fail' })
  } catch (e) {
    toast(t('inb.failed', { msg: e.message }), { kind: 'fail' })
  }
  inboundBusy(false)
  await loadInbound()
}
async function inboundUndo() {
  inboundBusy(true)
  try {
    const r = await api('/api/messages/inbound/undo', { confirm: true })
    if (r.ok && dlg.kind === 'inbound' && dlg.el.open) dlg.el.close()
    toast(r.ok ? t('inb.undone') : r.message, { kind: r.ok ? 'ok' : 'fail', key: 'inb' })
  } catch (e) {
    toast(t('toast.undoFailed', { msg: e.message }), { kind: 'fail' })
  }
  inboundBusy(false)
  await loadInbound()
}
// ---------- message notices (spec §3.32) ----------
// A Message that reaches a Session, is read there, or waits for a paste shows as a toast on every page, with "Show"
// leading to the Sessions page. The Sessions list reads the Messages with every refresh; any other page reads them
// every MSG_MS while it shows. The first answer is only the baseline, so opening the Panel announces nothing old.
const MSG_MS = 10000
// "asked" numbers each reading and "applied" is the newest one used, so an answer that comes back late never
// replaces a newer one; "own" holds the ids this Panel sent, never announced.
const mn = { base: null, at: 0, loading: false, asked: 0, applied: 0, own: new Set(), show: null }
// Running Sessions whose latest Message waits for a paste or could not be confirmed, for the count on the Sessions tab.
function pasteCount() {
  if (!sp.data) return 0
  return sp.data.sessions.filter((s) => sp.msgs[s.sessionId] && messageToCheck(sp.msgs[s.sessionId].status))
    .length
}
function noteMessages(latest, seq) {
  if (seq < mn.applied) return
  mn.applied = seq
  const news = messageNews(mn.base, latest)
  const count = pasteCount()
  mn.base = latest
  mn.at = Date.now()
  sp.msgs = latest
  if (pasteCount() !== count) renderPageChrome()
  sendSeen()
  // The send dialog already says what happened to the Message it shows.
  const shown = sd?.result && dlg.kind === 'send' && dlg.el?.open ? sd.result.message.id : null
  for (const n of news) {
    if (n.id === shown || (n.kind === 'new' && mn.own.has(n.id))) continue
    if (n.kind === 'approve') {
      // Held until the user approves it in that terminal; the way out is to receive directly from now on.
      toast(t('msgn.approve', { to: n.to || t('msgn.aSession') }), {
        kind: 'info',
        key: 'msg-' + n.sessionId,
        keep: true,
        duration: 12000,
        action: BOOT.readOnly ? null : { label: t('inb.go'), run: openInbound },
      })
      continue
    }
    if (n.kind === 'unknown') {
      // It may still arrive, so nothing is copied and nothing waits: "View" opens the row's chip with the reason (ADR-0065).
      toast(t('msgn.unknown', { to: n.to || t('msgn.aSession') }), {
        kind: 'info',
        key: 'msg-' + n.sessionId,
        action: { label: t('msgn.show'), run: () => showSession(n.sessionId, true) },
      })
      continue
    }
    const key =
      n.kind === 'read'
        ? 'msgn.read'
        : n.kind === 'paste'
          ? 'msgn.paste'
          : n.from
            ? 'msgn.newFrom'
            : 'msgn.new'
    const there = curPage === 'sessions' && hs.mode !== 'history'
    const line = n.kind === 'paste' ? latest[n.sessionId].pasteText : null
    toast(t(key, { to: n.to || t('msgn.aSession'), from: n.from }), {
      kind: n.kind === 'read' ? 'ok' : n.kind === 'paste' ? 'info' : 'accent',
      key: 'msg-' + n.sessionId,
      keep: n.kind === 'paste',
      // Long enough to reach the button; hovering holds it. A paste waits for the user on every page.
      duration: there && !line ? 0 : 12000,
      action: line
        ? { label: t('send.copyLine'), run: () => copyPasteLine(n.sessionId, line) }
        : there
          ? null
          : { label: t('msgn.show'), run: () => showSession(n.sessionId) },
    })
  }
}
// A browser that refuses the clipboard gets the Session's row instead, with the line selected in its popover.
function copyPasteLine(sessionId, line) {
  navigator.clipboard.writeText(line).then(
    () => toast(t('toast.copied', { text: line })),
    () => showSession(sessionId, true),
  )
}
// "Show": the Sessions page, scrolled to the Session's row, which lights up once. A list still loading is
// waited for; "paste" also opens the row's paste popover.
function showSession(sessionId, paste = undefined) {
  mn.show = { sessionId, paste: Boolean(paste) }
  if (curPage === 'sessions') setSessMode('live')
  else {
    hs.mode = 'live'
    setPage('sessions')
  }
  revealSession()
}
function revealSession() {
  const want = mn.show
  if (!want || curPage !== 'sessions' || hs.mode === 'history') return
  const s = sp.data?.sessions.find((x) => x.sessionId === want.sessionId)
  const fold = s && 'live:' + (s.bot ? 'bots' : 'project:' + (s.project || ''))
  if (fold && prefs.collapsed[fold]) {
    delete prefs.collapsed[fold]
    savePrefs()
    renderSessionsPage()
    return
  }
  const row = $('sessions-page').querySelector('[data-session="' + CSS.escape(want.sessionId) + '"]')
  if (!(row instanceof HTMLElement)) {
    if (sp.data && !sp.loading) mn.show = null
    return
  }
  mn.show = null
  row.scrollIntoView({ block: 'center', behavior: REDUCED ? 'auto' : 'smooth' })
  row.classList.remove('flash')
  void row.offsetWidth
  row.classList.add('flash')
  const chip = want.paste ? row.querySelector('.sess-msg-paste') : null
  if (chip instanceof HTMLElement) chip.click()
}
// A Message this Panel sent is known before the next reading, so it is not announced as a new one.
function ownMessage(sessionId, m) {
  mn.own.add(m.id)
  const count = pasteCount()
  sp.msgs = Object.assign({}, sp.msgs, { [sessionId]: m })
  if (pasteCount() !== count) renderPageChrome()
  if (mn.base) mn.base = Object.assign({}, mn.base, { [sessionId]: m })
}
function messagesTick() {
  if (
    document.visibilityState !== 'visible' ||
    !S.state ||
    conn.lost ||
    mn.loading ||
    Date.now() - mn.at < MSG_MS
  )
    return
  // The Sessions list reads them itself.
  if (curPage === 'sessions' && hs.mode !== 'history' && !$('sessions-page').hidden) return
  mn.loading = true
  const seq = ++mn.asked
  api('/api/sessions/messages', {})
    .then((r) => {
      if (r?.latest) noteMessages(r.latest, seq)
    })
    .catch(() => {})
    .finally(() => {
      mn.loading = false
      mn.at = Date.now()
    })
}
// ---------- Orca Antigravity Chat routing (ADR-0096) ----------
const oc = {
  data: null,
  loading: null,
  queued: false,
  error: null,
  at: 0,
  busy: false,
  drawn: '',
  dlgBusy: false,
  dlgMode: null,
  plan: null,
  planErr: null,
  el: null,
}
function orcaCardEl() {
  if (!oc.el) oc.el = h('div', { class: 'orca-card-slot', 'data-key': 'orca-card-slot' })
  return oc.el
}
function loadOrcaStatus(force = false) {
  if (oc.loading) {
    if (force) oc.queued = true
    return oc.loading
  }
  oc.loading = (async () => {
    do {
      oc.queued = false
      try {
        oc.data = await api('/api/orca/status', {})
        oc.error = null
      } catch (e) {
        oc.error = e
      }
      oc.at = Date.now()
    } while (oc.queued)
    oc.loading = null
    renderOrcaCard()
    renderBanners()
  })()
  return oc.loading
}
function orcaStatusMeta(d) {
  if (d.orca?.orcaManagedConflict) return ['warn', 'orca.state.conflict']
  if (d.shim.active) return ['ok', 'orca.state.active']
  if (d.shim.profileModified) return ['warn', 'orca.state.modified']
  if (d.shim.shadowed) return ['warn', 'orca.state.shadowed']
  if (d.shim.installed && d.shim.profileLoaded && d.shim.probeStatus === 'probe-failed') {
    return ['warn', 'orca.state.unverified']
  }
  if (d.shim.installed && d.shim.profileLoaded && d.shim.probeStatus === 'missing-from-path') {
    return ['warn', 'orca.state.missingPath']
  }
  if (d.shim.installed && !d.shim.profileLoaded) return ['warn', 'orca.state.restart']
  if (d.shim.installed) return ['warn', 'orca.state.restart']
  return ['', 'orca.state.off']
}
async function saveOrcaTarget(value, undo) {
  if (oc.busy || !value) return
  oc.busy = true
  renderOrcaCard()
  try {
    const r = await api('/api/orca/target', { value })
    await loadOrcaStatus(true)
    if (r.changed && !undo) {
      toast(t('orca.targetSaved', { name: r.label || r.target }), {
        kind: 'ok',
        key: 'orca-target',
        duration: 10000,
        action: r.previous ? { label: t('toast.undo'), run: () => saveOrcaTarget(r.previous, true) } : null,
      })
    } else if (undo) {
      toast(t('hp.undone'), { kind: 'ok', key: 'orca-target' })
    }
  } catch (e) {
    toast(t('orca.targetFailed', { msg: e.message }), { kind: 'fail', key: 'orca-target' })
  }
  oc.busy = false
  renderOrcaCard()
}
async function saveOrcaAutoTag(enabled, undo) {
  if (oc.busy) return
  oc.busy = true
  renderOrcaCard()
  try {
    const r = await api('/api/orca/auto-tag', { enabled: Boolean(enabled) })
    await loadOrcaStatus(true)
    if (r.changed && !undo) {
      toast(t(r.autoTag ? 'orca.autoTagOn' : 'orca.autoTagOff'), {
        kind: 'ok',
        key: 'orca-auto-tag',
        duration: 10000,
        action: { label: t('toast.undo'), run: () => saveOrcaAutoTag(r.previous, true) },
      })
    } else if (undo) {
      toast(t('hp.undone'), { kind: 'ok', key: 'orca-auto-tag' })
    }
  } catch (e) {
    toast(t('orca.autoTagFailed', { msg: e.message }), { kind: 'fail', key: 'orca-auto-tag' })
  }
  oc.busy = false
  renderOrcaCard()
}
async function saveOrcaSurface(surface, undo) {
  if (oc.busy || (surface !== 'chat' && surface !== 'terminal')) return
  oc.busy = true
  renderOrcaCard()
  try {
    const r = await api('/api/orca/surface', { surface })
    await loadOrcaStatus(true)
    if (r.changed && !undo) {
      toast(t('orca.surfaceSaved', { mode: t('orca.surface.' + r.surface) }), {
        kind: 'ok',
        key: 'orca-surface',
        duration: 10000,
        action: r.previous ? { label: t('toast.undo'), run: () => saveOrcaSurface(r.previous, true) } : null,
      })
    } else if (undo) {
      toast(t('hp.undone'), { kind: 'ok', key: 'orca-surface' })
    }
  } catch (e) {
    toast(t('orca.surfaceFailed', { msg: e.message }), { kind: 'fail', key: 'orca-surface' })
  }
  oc.busy = false
  renderOrcaCard()
}
async function openOrcaDialog(mode) {
  oc.dlgMode = mode
  oc.dlgBusy = false
  oc.plan = null
  oc.planErr = null
  try {
    oc.plan = await api(mode === 'setup' ? '/api/orca/setup' : '/api/orca/teardown', { apply: false })
  } catch (e) {
    oc.planErr = e
  }
  showDialog('orca-setup')
  renderOrcaDialog()
}
async function applyOrcaDialog() {
  if (oc.dlgBusy || !oc.dlgMode) return
  oc.dlgBusy = true
  renderOrcaDialog()
  const mode = oc.dlgMode
  try {
    await api(mode === 'setup' ? '/api/orca/setup' : '/api/orca/teardown', { apply: true })
    if (dlg.kind === 'orca-setup' && dlg.el && dlg.el.open) dlg.el.close()
    toast(t(mode === 'setup' ? 'orca.setupDone' : 'orca.teardownDone'), {
      kind: 'ok',
      key: 'orca-shim',
      duration: 9000,
    })
    await loadOrcaStatus(true)
  } catch (e) {
    toast(t('orca.actionFailed', { msg: e.message }), { kind: 'fail', key: 'orca-shim' })
  }
  oc.dlgBusy = false
  if (dlg.kind === 'orca-setup' && dlg.el && dlg.el.open) renderOrcaDialog()
}
function renderOrcaDialog() {
  const mode = oc.dlgMode
  const p = oc.plan
  const body = [
    h('p', { class: 'small' }, t(mode === 'setup' ? 'orca.dlg.setupExplain' : 'orca.dlg.teardownExplain')),
  ]
  if (oc.planErr) body.push(errorNote(oc.planErr, () => openOrcaDialog(mode)))
  else if (p) {
    body.push(
      h(
        'div',
        { class: 'orca-meta small' },
        h('span', { class: 'muted' }, t('orca.dlg.shimFile') + t('punct.colon')),
        h('code', null, p.shimPath),
      ),
    )
    body.push(
      h(
        'div',
        { class: 'orca-meta small' },
        h(
          'span',
          { class: 'muted' },
          t('orca.dlg.profileFile', { shell: p.profileShell || 'zsh' }) + t('punct.colon'),
        ),
        h('code', null, p.profileFile),
      ),
    )
    if (mode === 'setup' && p.block) {
      body.push(
        h('p', { class: 'muted small' }, t('orca.dlg.blockLabel') + t('punct.colon')),
        h('pre', { class: 'orca-pre' }, p.block.trimEnd()),
      )
    }
    if (!p.changed) {
      body.push(
        h(
          'p',
          { class: 'muted small' },
          t(mode === 'setup' ? 'orca.dlg.noChange' : 'orca.dlg.nothingToRemove'),
        ),
      )
    } else if (mode === 'setup') {
      body.push(h('p', { class: 'muted small' }, t('orca.dlg.restartNote')))
    } else if (p.nonMainBoundCount > 0) {
      body.push(
        h(
          'p',
          { class: 'note note-warn small' },
          icon('alert'),
          h('span', null, t('orca.dlg.teardownWarn', { n: String(p.nonMainBoundCount) })),
        ),
      )
    }
  }
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: oc.dlgBusy, onclick: () => dlg.el.close() },
      t('btn.close'),
    ),
  ]
  if (p?.changed && !BOOT.readOnly) {
    foot.push(
      h(
        'button',
        {
          class: mode === 'setup' ? 'btn btn-primary' : 'btn btn-danger',
          type: 'button',
          disabled: oc.dlgBusy,
          'aria-busy': oc.dlgBusy ? 'true' : null,
          onclick: applyOrcaDialog,
        },
        oc.dlgBusy ? spinner() : null,
        t(mode === 'setup' ? 'orca.dlg.applySetup' : 'orca.dlg.applyTeardown'),
      ),
    )
  }
  setKids(
    dlg.el,
    dialogFrame(t(mode === 'setup' ? 'orca.dlg.setupTitle' : 'orca.dlg.teardownTitle'), null, body, foot),
  )
}
const opDlg = {
  mode: null,
  reconnect: false,
  loading: false,
  busy: false,
  res: null,
  err: null,
  staleMsg: null,
  seq: 0,
}
async function openOrcaPluginDialog(mode, preloaded = null) {
  const seq = ++opDlg.seq
  opDlg.mode = mode
  opDlg.reconnect =
    mode === 'install' &&
    Boolean(oc.data?.plugin?.sourceMoved || S.state?.update?.orcaPluginUpdate?.sourceMoved)
  opDlg.busy = false
  opDlg.err = null
  opDlg.staleMsg = null
  opDlg.res = preloaded || null
  opDlg.loading = !preloaded && (mode === 'install' || mode === 'uninstall')
  showDialog('orca-plugin')
  renderOrcaPluginDialog()
  if (!opDlg.loading) return
  try {
    const res = await api('/api/orca/plugin', {
      action: mode === 'uninstall' ? 'uninstall' : 'install',
      apply: false,
    })
    if (seq !== opDlg.seq) return
    opDlg.res = res
  } catch (e) {
    if (seq !== opDlg.seq) return
    opDlg.err = e
  }
  opDlg.loading = false
  if (dlg.kind === 'orca-plugin' && dlg.el && dlg.el.open) renderOrcaPluginDialog()
}
async function openOrcaPluginInApp() {
  try {
    const r = await api('/api/orca/plugin', { action: 'open' })
    if (r.opened) toast(t('orca.plugin.openedToast'), { kind: 'ok', key: 'orca-plugin' })
    else toast(t('orca.plugin.openFailed', { msg: r.message || '' }), { kind: 'warn', key: 'orca-plugin' })
  } catch (e) {
    toast(t('orca.plugin.openFailed', { msg: e.message }), { kind: 'fail', key: 'orca-plugin' })
  }
}
async function runOrcaPluginUpdateClick() {
  if (oc.busy) return
  oc.busy = true
  renderOrcaCard()
  try {
    const r = await api('/api/orca/plugin', { action: 'update', apply: true })
    if (r.status === 'updated' || r.status === 'up-to-date') {
      toast(t('orca.plugin.updatedToast'), { kind: 'ok', key: 'orca-plugin' })
      await Promise.all([loadOrcaStatus(true), load({ silent: true })])
    } else if (r.status === 'approval-required') {
      openOrcaPluginDialog('update-approve', r)
    } else if (r.status === 'source-moved') {
      openOrcaPluginDialog('install')
    } else {
      toast(t('orca.plugin.failed', { msg: r.message || '' }), { kind: 'fail', key: 'orca-plugin' })
    }
  } catch (e) {
    toast(t('orca.plugin.failed', { msg: e.message }), { kind: 'fail', key: 'orca-plugin' })
  }
  oc.busy = false
  renderOrcaCard()
}
async function applyOrcaPluginDialog() {
  if (opDlg.busy || !opDlg.mode) return
  const seq = opDlg.seq
  const mode = opDlg.mode
  const fp = opDlg.res?.approval?.approvalFingerprint
  const oldCopy = mode === 'install' && opDlg.res?.status === 'old-copy'
  if ((mode === 'install' || mode === 'update-approve') && !fp && !oldCopy) return
  opDlg.busy = true
  opDlg.err = null
  opDlg.staleMsg = null
  renderOrcaPluginDialog()
  try {
    const body =
      mode === 'uninstall'
        ? { action: 'uninstall', apply: true }
        : mode === 'update-approve'
          ? { action: 'update', apply: true, fingerprint: fp }
          : { action: 'install', apply: true, ...(fp ? { fingerprint: fp } : {}) }
    const r = await api('/api/orca/plugin', body)
    if (seq !== opDlg.seq) return
    if (r.status === 'installed' || r.status === 'already-installed') {
      if (dlg.kind === 'orca-plugin' && dlg.el && dlg.el.open) dlg.el.close()
      toast(t(oldCopy ? 'orca.plugin.oldRemovedToast' : 'orca.plugin.installedToast'), {
        kind: 'ok',
        key: 'orca-plugin',
        duration: 10000,
        action: { label: t('orca.plugin.open'), run: openOrcaPluginInApp },
      })
      await Promise.all([loadOrcaStatus(true), load({ silent: true })])
    } else if (r.status === 'updated' || r.status === 'up-to-date') {
      if (dlg.kind === 'orca-plugin' && dlg.el && dlg.el.open) dlg.el.close()
      toast(t('orca.plugin.updatedToast'), { kind: 'ok', key: 'orca-plugin' })
      await Promise.all([loadOrcaStatus(true), load({ silent: true })])
    } else if (r.status === 'uninstalled') {
      if (dlg.kind === 'orca-plugin' && dlg.el && dlg.el.open) dlg.el.close()
      toast(t('orca.plugin.uninstalledToast'), { kind: 'ok', key: 'orca-plugin' })
      await Promise.all([loadOrcaStatus(true), load({ silent: true })])
    } else if (r.status === 'approval-required') {
      opDlg.res = r
      opDlg.staleMsg = r.message || null
    } else {
      opDlg.res = r
      opDlg.err = new Error(r.message || 'Orca plugin action failed')
    }
  } catch (e) {
    if (seq !== opDlg.seq) return
    opDlg.err = e
  }
  if (seq !== opDlg.seq) return
  opDlg.busy = false
  if (dlg.kind === 'orca-plugin' && dlg.el && dlg.el.open) renderOrcaPluginDialog()
}
function renderOrcaPluginDialog() {
  const mode = opDlg.mode
  const r = opDlg.res
  const titleKey =
    mode === 'uninstall'
      ? 'orca.plugin.dlg.uninstallTitle'
      : mode === 'update-approve'
        ? 'orca.plugin.dlg.approveUpdateTitle'
        : opDlg.reconnect && !r?.catalog
          ? 'orca.plugin.dlg.reconnectTitle'
          : r?.status === 'old-copy'
            ? 'orca.plugin.dlg.oldTitle'
            : 'orca.plugin.dlg.installTitle'
  const body = []
  if (opDlg.loading) {
    body.push(h('p', { class: 'muted small' }, spinner(), ' ', t('orca.plugin.dlg.loading')))
  } else if (mode === 'uninstall') {
    body.push(h('p', { class: 'small' }, t('orca.plugin.dlg.uninstallExplain')))
    if (opDlg.err) body.push(errorNote(opDlg.err, null))
  } else if (opDlg.err && (!r || r.status === 'failed')) {
    body.push(errorNote(opDlg.err, mode === 'install' ? () => openOrcaPluginDialog('install') : null))
    if (r?.command) body.push(codeCopy(r.command))
  } else if (r?.status === 'already-installed') {
    body.push(
      h(
        'p',
        { class: 'note small' },
        t('orca.plugin.dlg.alreadyInstalled', { ver: r.version || BOOT.version }),
      ),
    )
  } else if (r?.status === 'failed') {
    body.push(
      errorNote(
        new Error(r.message || 'Orca plugin action failed'),
        mode === 'install' ? () => openOrcaPluginDialog('install') : null,
      ),
    )
    if (r.command) body.push(codeCopy(r.command))
  } else if (r?.status === 'old-copy') {
    body.push(
      h(
        'p',
        { class: 'small' },
        t('orca.plugin.dlg.oldExplain', { ver: r.replaces?.version || t('upd.orcaNoVer') }),
      ),
    )
    if (opDlg.err) body.push(errorNote(opDlg.err, null))
  } else if (r?.status === 'approval-required') {
    if (r.catalogNoAnswer) body.push(h('p', { class: 'note small' }, t('orca.plugin.dlg.noCatalog')))
    if (r.replaces) {
      body.push(
        h(
          'p',
          { class: 'small' },
          t('orca.plugin.dlg.replaces', { ver: r.replaces.version || t('upd.orcaNoVer') }),
          ' ',
          t(r.replaces.keepsView ? 'orca.plugin.dlg.viewKept' : 'orca.plugin.dlg.viewReset'),
        ),
      )
    }
    body.push(
      h(
        'p',
        { class: 'small' },
        t(mode === 'update-approve' ? 'orca.plugin.dlg.updateExplain' : 'orca.plugin.dlg.installExplain'),
      ),
    )
    if (opDlg.staleMsg) {
      body.push(
        h(
          'div',
          { class: 'note note-warn small' },
          icon('alert'),
          h('span', { class: 'orca-note-text' }, opDlg.staleMsg),
        ),
      )
    }
    if (opDlg.err) body.push(errorNote(opDlg.err, null))
    const ap = r.approval || {}
    const rows = []
    if (ap.repositoryMoved) {
      rows.push(
        h(
          'div',
          { class: 'orca-grant-row' },
          h('div', { class: 'orca-grant-head' }, h('b', null, t('orca.plugin.dlg.changes'))),
          h('div', { class: 'orca-grant-desc' }, `${ap.repositoryMoved.from} → ${ap.repositoryMoved.to}`),
        ),
      )
    }
    if (ap.growth) {
      const bits = []
      if (ap.growth.execution) bits.push(ap.growth.execution)
      if (ap.growth.capabilities?.length) bits.push(...ap.growth.capabilities)
      if (ap.growth.contributions?.length) bits.push(...ap.growth.contributions)
      if (bits.length) {
        rows.push(
          h(
            'div',
            { class: 'orca-grant-row' },
            h('div', { class: 'orca-grant-head' }, h('b', null, t('orca.plugin.dlg.changes'))),
            h('div', { class: 'orca-grant-desc' }, bits.join(', ')),
          ),
        )
      }
    }
    if (ap.grants?.execution) {
      rows.push(
        h(
          'div',
          { class: 'orca-grant-row' },
          h(
            'div',
            { class: 'orca-grant-head' },
            h('b', null, t('orca.plugin.dlg.execution')),
            h('code', null, ap.grants.execution),
          ),
          ap.grants.executionDescription
            ? h('div', { class: 'orca-grant-desc' }, ap.grants.executionDescription)
            : null,
        ),
      )
    }
    if (ap.grants?.capabilities?.length) {
      rows.push(h('div', { class: 'orca-grant-head' }, h('b', null, t('orca.plugin.dlg.capabilities'))))
      for (const cap of ap.grants.capabilities) {
        rows.push(
          h(
            'div',
            { class: 'orca-grant-row' },
            h('div', { class: 'orca-grant-head' }, h('code', null, cap.kind)),
            cap.description ? h('div', { class: 'orca-grant-desc' }, cap.description) : null,
          ),
        )
      }
    }
    if (ap.sourcePath) {
      rows.push(
        h(
          'div',
          { class: 'orca-grant-row' },
          h('div', { class: 'orca-grant-head' }, h('b', null, t('orca.plugin.dlg.source'))),
          h('div', { class: 'orca-grant-desc' }, h('code', null, ap.sourcePath)),
        ),
      )
    }
    if (rows.length) body.push(h('div', { class: 'orca-grants' }, rows))
    else if (r.details) body.push(h('p', { class: 'small muted orca-grant-desc' }, r.details))
    if (mode === 'install') {
      const note = r.catalog ? 'orca.plugin.catalogHint' : 'orca.plugin.dlg.autoSyncNote'
      body.push(h('p', { class: 'muted small' }, t(note)))
    }
    if (r.approveCommand) {
      body.push(
        h(
          'details',
          { class: 'orca-manual' },
          h('summary', null, t('orca.plugin.manual')),
          codeCopy(r.approveCommand),
        ),
      )
    }
  }
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: opDlg.busy, onclick: () => dlg.el.close() },
      t('btn.close'),
    ),
  ]
  if (!BOOT.readOnly && !opDlg.loading) {
    if (mode === 'uninstall' && r?.status !== 'not-installed') {
      foot.push(
        h(
          'button',
          {
            class: 'btn btn-danger',
            type: 'button',
            disabled: opDlg.busy,
            'aria-busy': opDlg.busy ? 'true' : null,
            onclick: applyOrcaPluginDialog,
          },
          opDlg.busy ? spinner() : null,
          t('orca.plugin.dlg.confirmUninstall'),
        ),
      )
    } else if (
      r?.status === 'old-copy' ||
      (r?.status === 'approval-required' && r.approval?.approvalFingerprint)
    ) {
      const btnKey =
        r.status === 'old-copy'
          ? 'orca.plugin.oldRemove'
          : mode === 'update-approve'
            ? 'orca.plugin.dlg.approveUpdate'
            : opDlg.reconnect && !r.catalog
              ? 'orca.plugin.dlg.approveReconnect'
              : 'orca.plugin.dlg.approveInstall'
      foot.push(
        h(
          'button',
          {
            class: 'btn btn-primary',
            type: 'button',
            'data-key': 'orca-plugin-approve-btn',
            disabled: opDlg.busy,
            'aria-busy': opDlg.busy ? 'true' : null,
            onclick: applyOrcaPluginDialog,
          },
          opDlg.busy ? spinner() : null,
          t(btnKey),
        ),
      )
    }
  }
  setKids(dlg.el, dialogFrame(t(titleKey), null, body, foot))
}
function orcaPluginManualEl(cmd) {
  if (!cmd) return null
  if (BOOT.readOnly) return h('div', { class: 'orca-meta' }, codeCopy(cmd))
  return h('details', { class: 'orca-manual' }, h('summary', null, t('orca.plugin.manual')), codeCopy(cmd))
}
function orcaPluginHeadMeta(p) {
  if (!p.installed) return ['', t('orca.plugin.notInstalled')]
  if (p.sourceMoved) return ['warn', t('orca.plugin.moved')]
  if (p.outdated) return ['warn', t('orca.plugin.outdated', { ver: p.version || t('upd.orcaNoVer') })]
  return ['ok', t('orca.plugin.ready', { ver: p.version || '' }).trim()]
}
function renderOrcaCard() {
  const slot = orcaCardEl()
  if (curPage !== 'sessions' || $('sessions-page').hidden || !slot.isConnected) return
  if (sessionsMenuOpen()) return
  const d = oc.data
  const hasAgy = Boolean(d && (d.agyAccountCount > 0 || d.shim.installed || d.shim.profileAdded))
  const hasPlugin = Boolean(
    d?.plugin &&
      (d.plugin.installed || ((d.plugin.orcaAvailable ?? d.orca?.orcaInstalled) && d.plugin.installCommand)),
  )
  const show = Boolean(d && (hasAgy || hasPlugin))
  const key = JSON.stringify([
    lang,
    BOOT.readOnly,
    oc.busy,
    oc.error ? oc.error.message : '',
    show ? d : null,
  ])
  if (key === oc.drawn) return
  oc.drawn = key
  if (!d && oc.error) {
    setKids(slot, [errorNote(oc.error, loadOrcaStatus)])
    return
  }
  if (!show) {
    setKids(slot, [])
    return
  }
  const kids = []
  if (hasAgy) {
    const [tone, statusKey] = orcaStatusMeta(d)
    const actions = []
    if (!BOOT.readOnly) {
      if (!d.shim.active) {
        actions.push(
          h(
            'button',
            {
              class: 'btn btn-sm btn-primary',
              type: 'button',
              'data-key': 'orca-setup-btn',
              disabled: oc.busy,
              onclick: () => openOrcaDialog('setup'),
            },
            t(d.shim.installed ? 'orca.btn.fix' : 'orca.btn.setup'),
          ),
        )
      }
      if (d.shim.installed || d.shim.profileAdded) {
        actions.push(
          h(
            'button',
            {
              class: 'btn btn-sm',
              type: 'button',
              'data-key': 'orca-teardown-btn',
              disabled: oc.busy,
              onclick: () => openOrcaDialog('teardown'),
            },
            t('orca.btn.teardown'),
          ),
        )
      }
    }
    kids.push(
      h(
        'div',
        { class: 'orca-head' },
        h('h3', { id: 'h-orca-chat' }, t('orca.title')),
        h('span', { class: 'chip chip-sm' + (tone ? ' chip-' + tone : '') }, t(statusKey)),
        actions.length ? h('div', { class: 'orca-head-actions' }, actions) : null,
      ),
    )
  } else {
    const [pTone, pChip] = orcaPluginHeadMeta(d.plugin)
    kids.push(
      h(
        'div',
        { class: 'orca-head' },
        h('h3', { id: 'h-orca-chat' }, t('orca.plugin.title')),
        h('span', { class: 'chip chip-sm' + (pTone ? ' chip-' + pTone : '') }, pChip),
      ),
    )
  }
  if (d.agyAccountCount > 1 && d.options && d.options.length) {
    const sel = BOOT.readOnly
      ? h('span', { class: 'chip chip-sm' }, d.target.resolvedLabel || d.target.value)
      : selectMenu(
          {
            class: 'orca-select',
            'data-key': 'orca-target-select',
            'aria-label': t('orca.targetLabel'),
            disabled: oc.busy,
            onchange: (ev) => saveOrcaTarget(ev.target.value, false),
          },
          d.options.map((o) =>
            h(
              'option',
              { value: o.value, selected: o.value === d.target.value, disabled: o.disabled ? true : null },
              o.quotaSummary ? o.label + ' (' + o.quotaSummary + ')' : o.label,
            ),
          ),
        )
    const hint =
      d.target.mode === 'auto'
        ? d.target.resolvedLabel
          ? t('orca.hint.autoIs', { name: d.target.resolvedLabel })
          : t('orca.hint.auto')
        : t('orca.hint.pinned', { name: d.target.resolvedLabel || d.target.account || d.target.value })
    kids.push(
      h(
        'div',
        { class: 'orca-row' },
        h(
          'div',
          { class: 'orca-select-wrap' },
          h('span', { class: 'small muted' }, t('orca.targetLabel') + t('punct.colon')),
          sel,
        ),
        h('span', { class: 'small muted' }, hint),
      ),
    )
    const autoTagOn = Boolean(d.autoTag)
    const autoTagCtrl = BOOT.readOnly
      ? h('span', { class: 'chip chip-sm' }, t(autoTagOn ? 'ah.on' : 'ah.off'))
      : h(
          'div',
          { class: 'seg', role: 'group', 'aria-label': t('orca.autoTagLabel') },
          [
            [true, t('ah.on')],
            [false, t('ah.off')],
          ].map(([v, text]) =>
            h(
              'button',
              {
                class: 'seg-btn',
                type: 'button',
                'data-key': 'orca-autotag-' + v,
                disabled: oc.busy,
                'aria-pressed': String(autoTagOn === v),
                onclick: () => {
                  if (autoTagOn !== v) saveOrcaAutoTag(v, false)
                },
              },
              text,
            ),
          ),
        )
    kids.push(
      h(
        'div',
        { class: 'orca-row' },
        h(
          'div',
          { class: 'orca-select-wrap' },
          h('span', { class: 'small muted' }, t('orca.autoTagLabel') + t('punct.colon')),
          autoTagCtrl,
        ),
        h('span', { class: 'small muted' }, t('orca.autoTagHint')),
      ),
    )
  } else if (d.agyAccountCount === 1) {
    kids.push(h('p', { class: 'small muted' }, t('orca.hint.single')))
  }
  if (d.agyAccountCount > 0) {
    const surface = d.surface === 'terminal' ? 'terminal' : 'chat'
    const surfaceCtrl = BOOT.readOnly
      ? h('span', { class: 'chip chip-sm' }, t('orca.surface.' + surface))
      : h(
          'div',
          { class: 'seg', role: 'group', 'aria-label': t('orca.surfaceLabel') },
          [
            ['chat', t('orca.surface.chat')],
            ['terminal', t('orca.surface.terminal')],
          ].map(([v, text]) =>
            h(
              'button',
              {
                class: 'seg-btn',
                type: 'button',
                'data-key': 'orca-surface-' + v,
                disabled: oc.busy,
                'aria-pressed': String(surface === v),
                onclick: () => {
                  if (surface !== v) saveOrcaSurface(v, false)
                },
              },
              text,
            ),
          ),
        )
    kids.push(
      h(
        'div',
        { class: 'orca-row' },
        h(
          'div',
          { class: 'orca-select-wrap' },
          h('span', { class: 'small muted' }, t('orca.surfaceLabel') + t('punct.colon')),
          surfaceCtrl,
        ),
        h('span', { class: 'small muted' }, t('orca.surfaceHint')),
      ),
    )
  }
  if (d.nonMainBoundCount > 0) {
    kids.push(
      h(
        'div',
        { class: 'orca-meta' },
        h('span', { class: 'chip chip-sm' }, t('orca.boundCount', { n: String(d.nonMainBoundCount) })),
      ),
    )
  }
  const warnNote = (msg) =>
    h('div', { class: 'note note-warn small' }, icon('alert'), h('span', { class: 'orca-note-text' }, msg))
  if (hasAgy) {
    if (d.orca?.orcaManagedConflict) {
      kids.push(warnNote(t('orca.warn.conflict')))
    } else if (d.shim.profileModified) {
      kids.push(warnNote(t('orca.warn.modified', { file: d.shim.profileFile || 'profile' })))
    } else if (d.shim.shadowed) {
      kids.push(warnNote(t('orca.warn.shadowed', { by: d.shim.shadowedBy || 'agy' })))
    } else if (d.shim.installed && d.shim.profileLoaded && d.shim.probeStatus === 'probe-failed') {
      kids.push(warnNote(t('orca.warn.probeFailed', { shell: d.shim.profileShell || 'zsh' })))
    } else if (d.shim.installed && d.shim.profileLoaded && d.shim.probeStatus === 'missing-from-path') {
      kids.push(
        warnNote(
          t('orca.warn.missingPath', { dir: d.shim.shimDir || 'shims', shell: d.shim.profileShell || 'zsh' }),
        ),
      )
    } else if (d.agyAccountCount > 1 && !d.shim.active) {
      kids.push(warnNote(t('orca.warn.setup')))
    }
    if (d.agyAccountCount > 1 && d.orca && d.orca.chatAgySignedOut === true) {
      kids.push(warnNote(t('orca.warn.signedOut')))
    }
  }
  if (hasPlugin) {
    const p = d.plugin
    if (p.installed && p.sourceMoved && p.installCommand) {
      kids.push(warnNote(t('orca.plugin.movedHint')))
      if (!BOOT.readOnly) {
        kids.push(
          h(
            'div',
            { class: 'orca-plugin-actions' },
            h(
              'button',
              {
                class: 'btn btn-sm btn-primary',
                type: 'button',
                'data-key': 'orca-plugin-reconnect-btn',
                disabled: oc.busy,
                onclick: () => openOrcaPluginDialog('install'),
              },
              t('orca.plugin.reconnect'),
            ),
            h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                'data-key': 'orca-plugin-uninstall-btn',
                disabled: oc.busy,
                onclick: () => openOrcaPluginDialog('uninstall'),
              },
              t('orca.plugin.uninstall'),
            ),
          ),
        )
      }
      kids.push(orcaPluginManualEl(p.installCommand))
    } else if (p.installed && p.outdated) {
      kids.push(
        h(
          'div',
          { class: 'orca-row' },
          h(
            'div',
            { class: 'orca-select-wrap' },
            hasAgy ? h('span', { class: 'small muted' }, t('orca.plugin.label') + t('punct.colon')) : null,
            h(
              'span',
              { class: 'chip chip-sm chip-warn' },
              t('orca.plugin.outdated', { ver: p.version || t('upd.orcaNoVer') }),
            ),
            !BOOT.readOnly
              ? h(
                  'button',
                  {
                    class: 'btn btn-sm btn-primary',
                    type: 'button',
                    'data-key': 'orca-plugin-update-btn',
                    disabled: oc.busy,
                    'aria-busy': oc.busy ? 'true' : null,
                    onclick: runOrcaPluginUpdateClick,
                  },
                  oc.busy ? spinner() : null,
                  t('orca.plugin.update'),
                )
              : null,
            !BOOT.readOnly
              ? h(
                  'button',
                  {
                    class: 'btn btn-sm',
                    type: 'button',
                    'data-key': 'orca-plugin-uninstall-btn',
                    disabled: oc.busy,
                    onclick: () => openOrcaPluginDialog('uninstall'),
                  },
                  t('orca.plugin.uninstall'),
                )
              : null,
          ),
        ),
      )
      kids.push(orcaPluginManualEl(p.updateCommand))
    } else if (p.installed) {
      kids.push(
        h(
          'div',
          { class: 'orca-row' },
          h(
            'div',
            { class: 'orca-select-wrap' },
            hasAgy ? h('span', { class: 'small muted' }, t('orca.plugin.label') + t('punct.colon')) : null,
            hasAgy
              ? h(
                  'span',
                  { class: 'chip chip-sm chip-ok' },
                  t('orca.plugin.ready', { ver: p.version || '' }).trim(),
                )
              : null,
            h(
              'span',
              { class: 'small muted' },
              t(p.catalog ? 'orca.plugin.catalogHint' : 'orca.plugin.syncedHint'),
            ),
          ),
          !BOOT.readOnly
            ? h(
                'div',
                { class: 'orca-plugin-actions' },
                h(
                  'button',
                  {
                    class: 'btn btn-sm',
                    type: 'button',
                    'data-key': 'orca-plugin-open-btn',
                    disabled: oc.busy,
                    onclick: openOrcaPluginInApp,
                  },
                  t('orca.plugin.open'),
                ),
                p.oldCopy
                  ? h(
                      'button',
                      {
                        class: 'btn btn-sm',
                        type: 'button',
                        'data-key': 'orca-plugin-old-btn',
                        disabled: oc.busy,
                        onclick: () => openOrcaPluginDialog('install'),
                      },
                      t('orca.plugin.oldRemove'),
                    )
                  : null,
                h(
                  'button',
                  {
                    class: 'btn btn-sm',
                    type: 'button',
                    'data-key': 'orca-plugin-uninstall-btn',
                    disabled: oc.busy,
                    onclick: () => openOrcaPluginDialog('uninstall'),
                  },
                  t('orca.plugin.uninstall'),
                ),
              )
            : null,
        ),
      )
    } else if (p.installCommand) {
      kids.push(
        h(
          'div',
          { class: 'orca-row' },
          h(
            'div',
            { class: 'orca-select-wrap' },
            hasAgy ? h('span', { class: 'small muted' }, t('orca.plugin.label') + t('punct.colon')) : null,
            hasAgy ? h('span', { class: 'chip chip-sm' }, t('orca.plugin.notInstalled')) : null,
            h('span', { class: 'small muted' }, t('orca.plugin.installHint')),
          ),
        ),
      )
      if (!BOOT.readOnly) {
        kids.push(
          h(
            'div',
            { class: 'orca-plugin-actions' },
            h(
              'button',
              {
                class: 'btn btn-sm btn-primary',
                type: 'button',
                'data-key': 'orca-plugin-install-btn',
                disabled: oc.busy,
                onclick: () => openOrcaPluginDialog('install'),
              },
              t('orca.plugin.install'),
            ),
          ),
        )
      }
      kids.push(orcaPluginManualEl(p.installCommand))
    }
  }
  setKids(slot, [h('section', { class: 'card orca-card', 'aria-labelledby': 'h-orca-chat' }, kids)])
}

function sessionsMenuOpen() {
  const page = $('sessions-page')
  return Boolean(
    (menu.el && menu.anchor && page.contains(menu.returnTo || menu.anchor)) ||
      page.querySelector('.ui-menu:popover-open'),
  )
}
function sessAgeText(s) {
  const a = sessionAge(s, Date.now())
  return a ? t(a.key, { n: a.n }) : ''
}
function renderSessionAges() {
  if (!sp.data || $('sessions-page').hidden) return
  const byId = {}
  for (const s of sp.data.sessions) byId[s.sessionId] = s
  for (const el of $('sessions-page').querySelectorAll('[data-age]')) {
    const s = byId[el.getAttribute('data-age')]
    const text = s ? sessAgeText(s) : ''
    if (el.textContent !== text) el.textContent = text
  }
}
// Copies, then says so where the click was; a browser that refuses gets the text selected in a popover to copy by hand.
async function sessCopy(anchor, text, done) {
  let ok = true
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = h('textarea', { css: { position: 'fixed', opacity: '0' } })
    ta.value = text
    document.body.append(ta)
    ta.select()
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    ta.remove()
  }
  if (ok) {
    done()
    return
  }
  const keys = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘C' : 'Ctrl+C'
  openPopover(anchor, 'sess-copy', t('spage.copyFailTitle'), () => {
    const area = h('textarea', {
      class: 'sess-copy-text mono',
      readonly: true,
      rows: '4',
      'aria-label': t('spage.copyFailTitle'),
    })
    area.value = text
    setTimeout(() => {
      if (area.isConnected) {
        area.focus()
        area.select()
      }
    }, 0)
    return [h('p', { class: 'small' }, t('spage.copyFail', { keys })), area]
  })
}
function copyForAi(btn, s) {
  sessCopy(btn, s.copy.reference, () => {
    sp.copied[s.sessionId] = Date.now() + 2000
    btn.classList.add('is-copied')
    btn.replaceChildren(icon('check'), h('span', null, t('spage.copied')))
    toast(t('spage.copiedToast'), { key: 'sess-copy' })
    // The row may have been drawn again meanwhile: put back whichever button stands for this Session now.
    setTimeout(() => {
      delete sp.copied[s.sessionId]
      const now = document.querySelector('[data-key="sess-copy-' + s.sessionId + '"]')
      if (!now) return
      now.classList.remove('is-copied')
      now.replaceChildren(icon('copy'), h('span', null, t('spage.copyAi')))
    }, 2000)
  })
}
// Orca brings the tab forward itself; only a refusal needs words here.
async function jumpToOrca(s) {
  const shown = { ...s }
  // ADR-0159: also when Orca refuses, or Next would stay on a session that cannot be shown.
  sp.visited = [...sp.visited.filter((k) => k !== turnKey(s)), turnKey(s)].slice(-200)
  try {
    await api('/api/sessions/orca', { sessionId: s.sessionId, account: s.account })
    if (shown.unread) void markReplies([shown], false, true)
    else renderSessionsPage()
  } catch (e) {
    toast(e.message, { kind: 'fail' })
    loadSessions()
  }
}
// The Run an orchestrator ties the Session to (spec §3.32 step 2b). A page cannot open a file:// board, so the
// server opens it: the page sends only the Session id. Opening starts a program, so a read-only Panel hides it.
async function openRunBoard(s) {
  try {
    await api('/api/sessions/run', { sessionId: s.sessionId })
  } catch (e) {
    toast(e.message, { kind: 'fail' })
    loadSessions()
  }
}
// Restart one idle Claude Code session in its Orca tab (spec §3.54, ADR-0112): the server plans, the dialog says what
// happens or why it cannot, and only a confirmed second call types /exit and the resume line into the tab.
const restartUi = { s: null, plan: null, err: null, busy: false }
async function openRestart(s) {
  restartUi.s = s
  restartUi.plan = null
  restartUi.err = null
  restartUi.busy = false
  try {
    restartUi.plan = await api('/api/sessions/restart', { sessionId: s.sessionId, account: s.account })
  } catch (e) {
    restartUi.err = e
  }
  showDialog('restart')
  renderRestart()
}
async function applyRestart() {
  if (restartUi.busy || !restartUi.s) return
  restartUi.busy = true
  renderRestart()
  const s = restartUi.s
  try {
    const r = await api('/api/sessions/restart', { sessionId: s.sessionId, account: s.account, apply: true })
    // The session ended but did not start again: the dialog stays, with the line to run in its tab.
    if (r.command) {
      restartUi.plan = r
      restartUi.busy = false
      if (dlg.kind === 'restart' && dlg.el.open) renderRestart()
      loadSessions()
      return
    }
    if (dlg.kind === 'restart' && dlg.el.open) {
      restartUi.busy = false
      dlg.el.close()
    }
    const ok = r.outcome === 'restarted'
    toast(
      ok
        ? t('restart.done', { label: s.label })
        : r.outcome === 'unconfirmed'
          ? t('restart.unconfirmed')
          : restartWhy(r),
      { kind: ok ? 'ok' : 'fail', key: 'sess-restart', duration: 9000 },
    )
  } catch (e) {
    toast(e.message, { kind: 'fail', key: 'sess-restart' })
  }
  restartUi.busy = false
  if (dlg.kind === 'restart' && dlg.el.open) renderRestart()
  loadSessions()
}
function restartWhy(r) {
  return t('restart.why.' + (r.reason || ''))
}
function renderRestart() {
  const p = restartUi.plan
  const body = []
  if (restartUi.err) body.push(errorNote(restartUi.err, () => openRestart(restartUi.s)))
  else if (p && p.outcome === 'planned') {
    body.push(h('p', { class: 'small' }, t('restart.explain')))
    body.push(h('p', { class: 'muted small' }, t('restart.keeps')))
    // The line is there from the start, so the dialog keeps its size when the restart begins.
    body.push(
      h(
        'p',
        { class: 'muted small', css: { visibility: restartUi.busy ? 'visible' : 'hidden' } },
        spinner(),
        ' ',
        t('restart.busy'),
      ),
    )
  } else {
    body.push(h('p', { class: 'note note-warn small' }, icon('alert'), h('span', null, restartWhy(p))))
    if (p?.command) body.push(h('pre', { class: 'orca-pre mono' }, p.command))
  }
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: restartUi.busy, onclick: () => dlg.el.close() },
      t(p && p.outcome === 'planned' ? 'btn.cancel' : 'btn.close'),
    ),
  ]
  if (p && p.outcome === 'planned')
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          'data-key': 'restart-apply',
          disabled: restartUi.busy,
          'aria-busy': restartUi.busy ? 'true' : null,
          onclick: applyRestart,
        },
        restartUi.busy ? spinner() : null,
        t('restart.apply'),
      ),
    )
  dlg.busy = restartUi.busy
  setKids(
    dlg.el,
    dialogFrame(t('restart.title', { label: restartUi.s.label }), restartUi.s.family, body, foot),
  )
}
function runChip(s) {
  const run = s.run
  if (!run?.title || BOOT.readOnly) return null
  const others = run.others || []
  const tip = [run.laneTitle ? t('spage.runTipLane', { lane: run.laneTitle }) : t('spage.runTip')]
  if (others.length)
    tip.push(
      t('spage.runOthers', {
        runs: others.map((o) => o.title + (o.laneTitle ? ' · ' + o.laneTitle : '')).join('; '),
      }),
    )
  return h(
    'button',
    {
      class: 'chip chip-btn chip-accent sess-run',
      type: 'button',
      'data-key': 'sess-run-' + s.sessionId,
      'data-tip': tip.join(' '),
      onclick: () => openRunBoard(s),
    },
    h('span', { class: 'sess-run-title' }, t('spage.run', { title: run.title })),
    others.length ? h('span', { class: 'sess-run-more' }, '+' + others.length) : null,
  )
}
// Where the Session was started from (Started From, spec §3.32), as text only. An Orca Session says why it may run
// in an Account the user did not pick: Orca chooses it for its Chat panes.
function startedFromChip(s) {
  const v = startedFromView(s.startedFrom)
  if (!v) return null
  return h(
    'span',
    {
      class: 'chip sess-from',
      tabindex: '0',
      'data-tip': v.orca ? t('spage.fromOrcaTip') : t('spage.fromTip'),
    },
    v.key ? t(v.key) : t('spage.from', { app: v.name }),
  )
}
const SEEN_BATCH = 200
async function markReplies(list, undo = false, quiet = false) {
  const items = list
    .filter((s) => s.lastReply?.at && s.unread === !undo)
    .map((s) => ({ account: s.account, sessionId: s.sessionId, at: s.lastReply.at }))
  if (!items.length || BOOT.readOnly) return
  let done = 0
  try {
    for (; done < items.length; done += SEEN_BATCH) {
      const part = items.slice(done, done + SEEN_BATCH)
      await api('/api/sessions/seen', undo ? { items: part, undo: true } : { items: part })
    }
  } catch (e) {
    toast(e.message, { kind: 'fail' })
  }
  const saved = items.slice(0, done)
  if (!saved.length) return
  const keyOf = (account, id, at) => account + ' ' + id + ' ' + at
  const keys = new Set(saved.map((x) => keyOf(x.account, x.sessionId, x.at)))
  for (const s of sp.data?.sessions || [])
    if (keys.has(keyOf(s.account, s.sessionId, s.lastReply?.at))) s.unread = undo
  renderSessionsPage()
  const back = list.filter((s) => keys.has(keyOf(s.account, s.sessionId, s.lastReply?.at)))
  const read = back.map((s) => ({ ...s, unread: false }))
  if (!undo && !quiet)
    toast(t('spage.markedRead', { n: saved.length }), {
      key: 'sess-seen',
      action: { label: t('toast.undo'), run: () => markReplies(read, true) },
    })
}
function sessionRow(s) {
  const p = sessionLabelParts(s)
  const copied = (sp.copied[s.sessionId] || 0) > Date.now()
  const status = ['needs-you', 'busy', 'idle'].includes(s.status) ? s.status : 'unknown'
  const more = h(
    'button',
    {
      class: 'icon-btn more' + (!BOOT.readOnly && sideMark(s.side, sideKept.seen) ? ' has-side' : ''),
      type: 'button',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      'data-key': 'sess-more-' + s.sessionId,
      'aria-label': t('spage.more', { label: s.label || p.account }),
      'data-tip': t('menu.title'),
    },
    icon('more'),
  )
  const liveMenu = (a) =>
    openMenu(
      a,
      [
        s.orca && !BOOT.readOnly ? { icon: 'link', label: t('spage.jump'), run: () => jumpToOrca(s) } : null,
        s.orca && s.family === 'claude' && !BOOT.readOnly
          ? { icon: 'refresh', label: t('spage.restart'), run: () => openRestart(s) }
          : null,
        s.orca && !BOOT.readOnly ? '-' : null,
        typeof s.unread === 'boolean' && !BOOT.readOnly
          ? {
              icon: 'check',
              label: t(s.unread ? 'spage.markRead' : 'spage.markUnread'),
              run: () => markReplies([s], !s.unread),
            }
          : null,
        { icon: 'copy', label: t('spage.copyAi'), run: () => copyForAi(copyBtn, s) },
        BOOT.readOnly
          ? null
          : {
              icon: 'messages',
              label: t('sc.ask'),
              hint: sideHint(s),
              run: () => openSideAsk(s),
            },
        BOOT.readOnly ? null : { icon: 'send', label: t('spage.send'), run: () => openSend(s) },
        '-',
        {
          icon: 'copy',
          label: t('spage.copyId'),
          hint: p.id,
          run: () => sessCopy(more, s.copy.id, () => toast(t('toast.copied', { text: p.id }))),
        },
        {
          icon: 'terminal',
          label: t('spage.copyResume'),
          run: () => sessCopy(more, s.copy.resume, () => toast(t('toast.copied', { text: s.copy.resume }))),
        },
      ],
      t('spage.more', { label: s.label || p.account }),
    )
  more.addEventListener('click', () => liveMenu(more))
  const copyBtn = h(
    'button',
    {
      class: 'btn btn-sm btn-primary sess-copy' + (copied ? ' is-copied' : ''),
      type: 'button',
      'data-key': 'sess-copy-' + s.sessionId,
    },
    icon(copied ? 'check' : 'copy'),
    h('span', null, t(copied ? 'spage.copied' : 'spage.copyAi')),
  )
  copyBtn.addEventListener('click', () => copyForAi(copyBtn, s))
  const sendBtn = BOOT.readOnly
    ? null
    : h(
        'button',
        {
          class: 'btn btn-sm sess-send',
          type: 'button',
          'data-key': 'sess-send-' + s.sessionId,
          'aria-label': t('spage.sendTo', { label: s.label || p.account }),
          onclick: () => openSend(s),
        },
        icon('send'),
        h('span', null, t('spage.send')),
      )
  const askBtn = BOOT.readOnly ? null : askButton(s, 'sess-ask-btn')
  const msg = sp.msgs[s.sessionId]
  const chip = messageChip(msg?.status, msg?.needsApproval)
  const cwd = shortCwd(s.cwd)
  const said = sessionSaid(s)
  return withMenu(
    h(
      'div',
      {
        class: 'sess-row sess-' + status + (s.unread ? ' sess-unread' : ''),
        'data-enter': s.sessionId,
        'data-session': s.sessionId,
      },
      badge(s.family, 'sm'),
      h(
        'div',
        { class: 'sess-main' },
        h(
          'div',
          { class: 'sess-label' },
          h('b', null, p.account),
          p.title ? h('span', { class: 'sess-title' }, p.title) : null,
          h('span', { class: 'mono sess-id' }, p.id),
          s.unread ? h('span', { class: 'chip chip-sm chip-accent' }, t('spage.newReply')) : null,
        ),
        said ? h('p', { class: 'sess-said small', title: said.text }, said.text) : null,
        h(
          'div',
          { class: 'sess-sub muted small' },
          sessStatus(s, status),
          s.reason === 'pending-decision' && status === 'needs-you'
            ? h(
                'button',
                {
                  class: 'chip chip-sm chip-warn chip-btn sess-decision',
                  type: 'button',
                  'data-key': 'sess-decision-' + s.sessionId,
                  'data-tip': t('spage.decisionTip'),
                  onclick: () => setPage('unattended'),
                },
                t('spage.decision'),
                s.waitingFor?.more ? ' +' + s.waitingFor.more : null,
                icon('chevron'),
              )
            : null,
          chip ? msgChip(chip, msg, s) : null,
          s.guessed
            ? h(
                'span',
                { class: 'chip sess-guessed', tabindex: '0', 'data-tip': t('spage.guessedTip') },
                t('spage.guessed'),
              )
            : null,
          startedFromChip(s),
          runChip(s),
          h(
            'span',
            { class: 'sess-cwd' + (cwd ? ' mono' : ''), title: s.cwd && cwd !== s.cwd ? s.cwd : null },
            cwd || t('spage.noCwd'),
          ),
          h('span', { class: 'sess-age', 'data-age': s.sessionId }, sessAgeText(s)),
        ),
      ),
      h('div', { class: 'sess-actions' }, copyBtn, askBtn, sendBtn, more),
    ),
    liveMenu,
  )
}
// The status, and why a Session needs the user when sideby knows (spec §3.32 step 1's table).
function sessStatus(s, status) {
  const why =
    status === 'needs-you' &&
    ['host-waits', 'pending-decision', 'message-to-approve', 'message-to-paste'].includes(s.reason)
      ? t('spage.why.' + s.reason)
      : null
  return h(
    'span',
    { class: 'sess-status', tabindex: why ? '0' : null, 'data-tip': why },
    h('span', { class: 'dot sess-dot', 'aria-hidden': 'true' }),
    t('spage.status.' + status),
  )
}
// The latest Message's state on a row. One that waits for a paste opens what to paste and why, so the line is never
// only in the dialog that sent it.
function msgChip(chip, msg, s) {
  const cls = 'chip chip-sm chip-' + chip.tone + ' sess-msg'
  // Waiting for approval: why, and the way to receive the next ones directly (ADR-0045).
  if (chip.key === 'send.chip.approve') {
    const btn = h(
      'button',
      {
        class: cls + ' sess-msg-paste',
        type: 'button',
        'aria-haspopup': 'dialog',
        'data-key': 'sess-msg-' + s.sessionId,
      },
      t(chip.key),
      icon('chevron'),
    )
    btn.addEventListener('click', () =>
      openPopover(btn, 'sess-paste', t(chip.key), () => {
        const go = h(
          'button',
          { class: 'btn btn-sm btn-primary', type: 'button', disabled: BOOT.readOnly },
          t('inb.go'),
        )
        go.addEventListener('click', () => {
          closeMenu(false)
          openInbound()
        })
        return [
          msg.note ? h('p', { class: 'small muted' }, msg.note) : null,
          h('div', { class: 'pop-actions' }, go),
        ]
      }),
    )
    return btn
  }
  // Not confirmed (ADR-0065): why, and the line only with the warning that a paste may deliver it twice.
  if (chip.key === 'send.chip.unknown') {
    const btn = h(
      'button',
      {
        class: cls + ' sess-msg-paste',
        type: 'button',
        'aria-haspopup': 'dialog',
        'data-key': 'sess-msg-' + s.sessionId,
      },
      t(chip.key),
      icon('chevron'),
    )
    btn.addEventListener('click', () =>
      openPopover(btn, 'sess-paste', t(chip.key), () => {
        const out = [msg.note ? h('p', { class: 'small muted' }, msg.note) : null]
        if (msg.pasteText) {
          const area = h('textarea', {
            class: 'sess-copy-text mono',
            readonly: true,
            rows: '3',
            'aria-label': t('send.copyLine'),
          })
          area.value = msg.pasteText
          const copy = h(
            'button',
            { class: 'btn btn-sm', type: 'button' },
            icon('copy'),
            h('span', null, t('send.copyLine')),
          )
          copy.addEventListener('click', () =>
            sessCopy(copy, msg.pasteText, () => {
              closeMenu(true)
              toast(t('toast.copied', { text: msg.pasteText }))
            }),
          )
          out.push(
            h('p', { class: 'small' }, t('send.unknownCaution')),
            area,
            h('div', { class: 'pop-actions' }, copy),
          )
        }
        return out
      }),
    )
    return btn
  }
  if (chip.tone !== 'warn' || !msg.pasteText)
    return h('span', { class: cls, tabindex: '0', 'data-tip': t('send.chipTip') }, t(chip.key))
  const btn = h(
    'button',
    {
      class: cls + ' sess-msg-paste',
      type: 'button',
      'aria-haspopup': 'dialog',
      'data-key': 'sess-msg-' + s.sessionId,
    },
    t(chip.key),
    icon('chevron'),
  )
  btn.addEventListener('click', () =>
    openPopover(btn, 'sess-paste', t('send.chip.paste'), () => {
      const area = h('textarea', {
        class: 'sess-copy-text mono',
        readonly: true,
        rows: '3',
        'aria-label': t('send.copyLine'),
      })
      area.value = msg.pasteText
      const copy = h(
        'button',
        { class: 'btn btn-sm btn-primary', type: 'button' },
        icon('copy'),
        h('span', null, t('send.copyLine')),
      )
      copy.addEventListener('click', () =>
        sessCopy(copy, msg.pasteText, () => {
          closeMenu(true)
          toast(t('toast.copied', { text: msg.pasteText }))
        }),
      )
      return [
        msg.note ? h('p', { class: 'small muted' }, msg.note) : null,
        area,
        h('div', { class: 'pop-actions' }, copy),
      ]
    }),
  )
  return btn
}
// ADR-0154: one Project and its running Sessions. The heading says what is inside, so a folded one still tells.
function liveGroup(g) {
  const { name, marks } = groupWords(g, lang)
  const open = prefs.collapsed['live:' + g.key] !== true
  const btn = h(
    'button',
    {
      class: 'group-toggle hist-gtoggle',
      type: 'button',
      'data-key': 'live-g-' + g.key,
      'aria-expanded': String(open),
      'aria-label': t('group.toggle', {
        title: name,
        count: marks.map((m) => m.text).join(', '),
        action: t(open ? 'hist.fold' : 'hist.unfoldOne'),
      }),
      title: g.kind === 'project' ? g.key.slice('project:'.length) : null,
    },
    icon('chevron', 'chev'),
    h('span', { class: 'hist-gtitle' }, name),
    marks.map((m) => h('span', { class: 'live-mark is-' + m.kind }, m.text)),
  )
  const sec = h(
    'section',
    { class: 'hist-group' + (open ? '' : ' is-folded'), 'aria-label': name, 'data-live': g.key },
    h('div', { class: 'hist-ghead' }, btn),
    open
      ? h(
          'div',
          { class: 'group-list sess-list hist-rows', role: 'list' },
          g.rows.map((s) => {
            const r = sessionRow(s)
            r.setAttribute('role', 'listitem')
            return r
          }),
        )
      : null,
  )
  btn.addEventListener('click', () => {
    if (open) {
      prefs.collapsed['live:' + g.key] = true
      savePrefs()
      foldSection(sec, btn, renderSessionsPage)
      return
    }
    delete prefs.collapsed['live:' + g.key]
    savePrefs()
    renderSessionsPage()
    growSection($('sessions-page').querySelector('[data-live="' + CSS.escape(g.key) + '"]'))
  })
  return sec
}
// ADR-0159: the one Session the user is needed in next, of those Orca can show.
const sessNext = () =>
  nextUp(
    (sp.data?.sessions || []).filter((s) => s.orca),
    sp.visited,
  )
function nextButton(s) {
  const p = sessionLabelParts(s)
  const needs = s.status === 'needs-you'
  const why = needs ? (s.reason ? t('spage.why.' + s.reason) : '') : t('spage.newReply')
  return h(
    'button',
    {
      class: 'btn btn-sm sess-next' + (needs ? ' is-needs' : ''),
      type: 'button',
      'data-key': 'sess-next',
      'data-tip': [why, t('spage.nextTip')].filter(Boolean).join(' · '),
      onclick: () => jumpToOrca(s),
    },
    h('span', { class: 'sess-next-name' }, t('spage.next', { name: p.title || p.account })),
    h('kbd', { class: 'kbd-inline', 'aria-hidden': 'true' }, 'N'),
  )
}
function renderSessionsPage() {
  const box = $('sessions-page')
  if (box.hidden) return
  if (hs.mode === 'history') {
    renderHistoryPage()
    return
  }
  const d = sp.data
  if (performance.now() - sp.touchedAt > SESS_HOLD_MS) sp.order = []
  const groups = d ? projectGroups(sortSessions(d.sessions), { shown: sp.order }) : []
  const list = groups.flatMap((g) => g.rows)
  sp.order = groups.flatMap((g) => [g.key, ...g.rows.map(groupRowId)])
  // Everything a row shows except its age, which renderSessionAges keeps current in place.
  const shape = JSON.stringify([
    lang,
    hs.opening,
    !d && !sp.error,
    sp.error ? sp.error.message : '',
    d ? d.problems : [],
    list.map((s) => sessionRowShape(s, sp.msgs[s.sessionId])),
    list.map((s) => sideMark(s.side, sideKept.seen)),
    groups.map((g) => [g.key, groupWords(g, lang), prefs.collapsed['live:' + g.key] === true]),
    sessNext()?.sessionId || '',
    inboundShape(),
  ])
  if (shape === sp.drawn) {
    sp.pending = false
    renderSessionAges()
    revealSession()
    return
  }
  if (sessionsMenuOpen()) {
    sp.pending = true
    return
  }
  sp.pending = false
  sp.drawn = shape
  // No Refresh of its own: the list renews itself every few seconds, and the header's Refresh reads it too.
  const kids = [
    h('div', { class: 'section-head' }, h('h2', { id: 'h-sessions' }, t('spage.title')), modeSeg()),
  ]
  kids.push(h('p', { class: 'muted small' }, t('spage.intro')))
  kids.push(orcaCardEl())
  if (sp.error) kids.push(errorNote(sp.error, () => loadSessions()))
  if (!d && !sp.error)
    kids.push(
      h(
        'div',
        { class: 'group-list sess-list', 'aria-busy': 'true' },
        [0, 1, 2].map(() =>
          h(
            'div',
            { class: 'sk-row' },
            h('span', { class: 'sk sk-badge' }),
            h('span', { class: 'sk sk-title' }),
            h('span', { class: 'sk sk-bar' }),
          ),
        ),
      ),
    )
  // With no account yet the way to a session is to add one first.
  if (d && !list.length && !sp.error)
    kids.push(
      h(
        'div',
        { class: 'empty empty-sm sess-empty' },
        S.state && !S.state.accounts.length
          ? [
              h('p', null, t('spage.emptyNoAccounts')),
              BOOT.readOnly
                ? null
                : h(
                    'button',
                    { class: 'btn btn-primary', type: 'button', onclick: () => openCreate(null) },
                    icon('plus'),
                    t('empty.create'),
                  ),
            ]
          : h('p', null, t('spage.empty')),
      ),
    )
  const fresh = list.filter((s) => s.unread)
  const next = sessNext()
  if ((fresh.length || next) && !BOOT.readOnly)
    kids.push(
      h(
        'div',
        { class: 'small sess-fresh' },
        next ? nextButton(next) : null,
        fresh.length
          ? h(
              'span',
              null,
              t(fresh.length === 1 ? 'spage.freshOne' : 'spage.fresh', { n: fresh.length }),
              ' ',
              h(
                'button',
                {
                  class: 'link-btn small',
                  type: 'button',
                  'data-key': 'sess-read-all',
                  onclick: () => markReplies(fresh),
                },
                t('spage.markAllRead'),
              ),
            )
          : null,
      ),
    )
  for (const g of groups) kids.push(liveGroup(g))
  if (d)
    for (const problem of d.problems)
      kids.push(h('p', { class: 'note note-warn small' }, t('spage.problem', { problem })))
  // The example names an Account that is on the list, the one at the top; with none, it asks in general.
  const example = list.length
    ? t('spage.askOne', { name: sessionLabelParts(list[0]).account })
    : t('spage.askAny')
  kids.push(
    h(
      'p',
      { class: 'muted small sess-ask' },
      t('spage.askHint', { example }),
      inboundGroups().length
        ? [' ', h('button', { class: 'link-btn small', type: 'button', onclick: openInbound }, t('inb.link'))]
        : null,
    ),
  )
  swapKids(box, kids)
  renderOrcaCard()
  revealSession()
}
// While the page shows: a new answer every SESS_MS, a held one once its menu closed, and the ages every second.
function sessionsTick() {
  if (curPage !== 'sessions' || $('sessions-page').hidden || document.visibilityState !== 'visible') return
  if (hs.mode === 'history') {
    historyTick()
    return
  }
  if (sp.pending && !sessionsMenuOpen()) renderSessionsPage()
  else renderSessionAges()
  if (!sp.loading && !conn.lost && Date.now() - sp.at >= SESS_MS) loadSessions()
}

// ---------- session history (spec §3.33, ADR-0042) ----------
// Every past Session of every Account, from the History Index the server builds in the background; read the first
// time "History" is picked, which waits on its tab until the first answer is in so the view opens at its final
// size. The search box and filters are made once and kept, so typing (and an input method) is never interrupted;
// each part under them is drawn again only when what it shows changed. A newer request makes older answers be
// ignored. While the index is still being built the list renews every HIST_TICK_MS, then every HIST_IDLE_MS.
const HIST_PAGE = 50
const HIST_TICK_MS = 2000
const HIST_IDLE_MS = 30000
const HIST_CLIP = 3000
const HIST_KEEP = 500
// The filters live in this tab's session storage, so a reload keeps them and a new tab starts clean.
const HIST_FILTERS_KEY = 'sideby.historyFilters'
function savedHistFilters() {
  try {
    return histFilters(JSON.parse(sessionStorage.getItem(HIST_FILTERS_KEY) || 'null'))
  } catch {
    return histFilters(null)
  }
}
function saveHistFilters() {
  try {
    sessionStorage.setItem(
      HIST_FILTERS_KEY,
      JSON.stringify({
        q: hs.q,
        since: hs.since,
        family: hs.family,
        account: hs.account,
        project: hs.project,
        category: hs.category,
        closed: hs.closed,
        scripts: hs.scripts,
      }),
    )
  } catch {}
}
const hs = Object.assign(
  {
    mode: location.hash === '#live' ? 'live' : 'history',
    opening: false,
    group: prefs.histGroup || 'project',
    cats: null,
    tools: false,
    data: null,
    error: null,
    loading: false,
    more: false,
    moreFailed: false,
    seq: 0,
    at: 0,
    projects: null,
    projError: null,
    projSeq: 0,
    tool: null,
    els: null,
    srcOpen: false,
    debounce: 0,
    clearing: false,
  },
  savedHistFilters(),
)
function histWords() {
  return hs.q.split(/\s+/).filter(Boolean)
}
function histParams(extra) {
  return Object.assign(
    {
      q: hs.q,
      since: hs.since,
      family: hs.family,
      account: hs.account || undefined,
      project: hs.project,
      category: hs.category || undefined,
      closed: hs.closed || undefined,
      scripts: hs.scripts,
    },
    extra || {},
  )
}
function histKey() {
  return JSON.stringify([
    hs.q,
    hs.since,
    hs.family,
    hs.account,
    hs.project,
    hs.category,
    hs.scripts,
    hs.closed,
  ])
}
// The grouping the list is asked for: one picked Project needs no project headers, and the categories only
// group when a plugin gives them (a category picked on the side is grouped by its Projects).
function histGroupNow() {
  // ADR-0133: closed Sessions have one order, by when they were closed.
  if (hs.closed) return 'day'
  const g = hs.group
  if (g === 'category') return hs.category || !hs.cats ? 'project' : 'category'
  if (g === 'project' && hs.project) return 'none'
  if (
    S.state &&
    ((g === 'family' && histFamilies().length < 2) || (g === 'account' && histAccounts().length < 2))
  )
    return 'project'
  return g
}
function histFamilies() {
  return S.state ? S.state.families.filter((f) => S.state.accounts.some((a) => a.family === f.id)) : []
}
function histAccounts() {
  return S.state ? S.state.accounts.filter((a) => !hs.family || a.family === hs.family) : []
}
function histFold(by) {
  if (!prefs.histFold[by]) prefs.histFold[by] = {}
  return prefs.histFold[by]
}
function fullWhen(iso) {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? dateIn(d, { dateStyle: 'medium', timeStyle: 'short' }) : ''
}
function whenText(iso) {
  const w = historyWhen(iso, Date.now())
  if (!w) return ''
  if (w.key !== 'time.on') return t(w.key, { n: w.n })
  const d = new Date(iso)
  const date = dateIn(
    d,
    d.getFullYear() === new Date().getFullYear()
      ? { month: 'short', day: 'numeric' }
      : { dateStyle: 'medium' },
  )
  return t(w.key, { date })
}
// A snippet that only repeats the title (ellipses and spacing aside) adds nothing under it.
function sameText(a, b) {
  const norm = (x) =>
    String(x || '')
      .replace(/…/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  return norm(a) === norm(b) || (norm(b).length > 0 && norm(b).startsWith(norm(a)))
}
function highlighted(text, words) {
  return words.length
    ? highlightParts(text, words).map((p) => (p.hit ? h('mark', null, p.text) : p.text))
    : text
}
// quiet: a renewal the user did not ask for: the list stays as it is (not dimmed, not busy) until the answer.
// after: the rows already loaded past an unfolded group, kept when the answer stops short of them (a page has at
// most HIST_KEEP rows), so folding or opening a group never drops the groups below it back behind "Show more".
// With a key, only once the answer holds all of that group's rows; the rest then follow in the same order.
async function loadHistory(more = undefined, keep = undefined, quiet = undefined, after = undefined) {
  if (more && (hs.more || hs.loading || !hs.data)) return
  const seq = ++hs.seq
  if (more) hs.more = true
  else if (quiet) hs.bg = true
  else hs.loading = true
  if (!quiet) renderHistoryParts()
  const offset = more ? hs.data.sessions.length : 0
  const limit = more ? HIST_PAGE : Math.max(HIST_PAGE, Math.min(HIST_KEEP, keep || 0))
  try {
    const by = more ? hs.data._by : histGroupNow()
    const folded = Object.keys(histFold(by))
    const reqBody = histParams({
      offset,
      limit,
      group: by,
      collapsed: by === 'none' || !folded.length ? undefined : folded,
    })
    let r = null
    try {
      r = await api('/api/history', reqBody)
    } catch (firstErr) {
      // WHY: a restarting host/portal worker briefly returns 502/503; retry once before showing a sticky error.
      if (firstErr?.status !== 502 && firstErr?.status !== 503) throw firstErr
      await new Promise((ok) => setTimeout(ok, 300))
      if (seq !== hs.seq) return
      r = await api('/api/history', reqBody)
    }
    if (seq !== hs.seq) return
    r._by = by
    // Sessions that moved up while paging (one was updated) are not shown twice.
    if (more) {
      const seen = new Set(hs.data.sessions.map((x) => x.account + '\0' + x.sessionId))
      r.sessions = hs.data.sessions.concat(
        r.sessions.filter((x) => !seen.has(x.account + '\0' + x.sessionId)),
      )
    }
    if (after && r.groups) {
      const g = after.key === undefined ? null : r.groups.find((x) => x.key === after.key)
      if (!g || r.sessions.filter((x) => (x.group || '') === after.key).length >= g.sessions) {
        const seen = new Set(r.sessions.map((x) => x.account + '\0' + x.sessionId))
        r.sessions = r.sessions.concat(after.rows.filter((x) => !seen.has(x.account + '\0' + x.sessionId)))
      }
    }
    hs.data = r
    hs.error = null
    hs.moreFailed = false
    // WHY: if /api/state arrived while the initial History request was in flight and changed the effective grouping, re-fetch now.
    if (S.state && !more && !quiet && r._by !== histGroupNow()) {
      hs.loading = false
      hs.bg = false
      hs.at = Date.now()
      loadHistory(false, keep)
      return
    }
  } catch (e) {
    if (seq !== hs.seq) return
    // A renewal that failed keeps what is shown; the next one tries again.
    if (quiet) {
      hs.bg = false
      hs.at = Date.now()
      // A group that was opening stays folded, and says why.
      const opening = hs.data?.groups ? hs.data.groups.filter((g) => g.opening) : []
      if (opening.length) {
        for (const g of opening) {
          g.opening = false
          g.collapsed = true
          histFold(hs.data._by)[g.key] = true
        }
        savePrefs()
        toast(e.message, { kind: 'fail' })
        renderHistoryParts()
      }
      return
    }
    // A page that failed is not asked again by itself: the button at the end tries again.
    if (more) {
      hs.moreFailed = true
      toast(e.message, { kind: 'fail' })
    } else hs.error = e
  }
  hs.loading = false
  hs.more = false
  hs.bg = false
  hs.at = Date.now()
  renderHistoryParts()
  const grow = hs.growing
  if (
    grow &&
    hs.data &&
    hs.data._by === grow.by &&
    !(hs.data.groups || []).some((x) => x.key === grow.key && (x.collapsed || x.opening))
  ) {
    hs.growing = null
    growOpened(grow.by, grow.key)
  }
  if (!more && !quiet && hs.tools && hs.q && curPage === 'sessions' && hs.mode === 'history') startToolScan()
  moreIfTailShows()
}
async function loadProjects() {
  const seq = ++hs.projSeq
  const reqBody = {
    since: hs.since,
    family: hs.family,
    account: hs.account || undefined,
    closed: hs.closed || undefined,
    scripts: hs.scripts,
  }
  try {
    let r = null
    try {
      r = await api('/api/history/projects', reqBody)
    } catch (firstErr) {
      // WHY: mirror /api/history's transient 502/503 retry so the sidebar projects never get stuck empty after a worker restart.
      if (firstErr?.status !== 502 && firstErr?.status !== 503) throw firstErr
      await new Promise((ok) => setTimeout(ok, 300))
      if (seq !== hs.projSeq) return
      r = await api('/api/history/projects', reqBody)
    }
    if (seq !== hs.projSeq) return
    hs.projects = r.projects.filter((p) => p.project)
    const had = Boolean(hs.cats)
    hs.cats = r.categories || null
    hs.projError = null
    // A grouping that waited for the categories asks again once it knows whether there are any.
    if (had !== Boolean(hs.cats) && hs.group === 'category' && hs.data && hs.data._by !== histGroupNow())
      historyChanged(false)
  } catch (e) {
    if (seq === hs.projSeq) hs.projError = e
  }
  renderHistorySide()
}
// A filter changed: the list starts again from the top; the projects only follow the filters they depend on.
function historyChanged(projectsToo) {
  stopToolScan()
  // The next answer replaces the whole list: it fades in at its own height instead of each row growing in.
  hs.swap = true
  saveHistFilters()
  loadHistory()
  if (projectsToo) loadProjects()
  if (hs.els) hs.els.main.scrollTop = 0
}

// "Also search tool output" (ADR-0042): the server reads the session files at that moment and keeps nothing.
// One scan at a time; a change of words or filters stops it, and so does leaving History.
async function startToolScan() {
  const key = histKey()
  if (hs.tool && hs.tool.key === key) return
  stopToolScan()
  if (!hs.tools || !hs.q) {
    renderHistoryParts()
    return
  }
  const skip = hs.data ? hs.data.sessions.map((s) => s.account + '\u0000' + s.sessionId) : []
  const tool = { key, job: null, hits: [], done: 0, total: 0, finished: false, error: null, timer: 0 }
  hs.tool = tool
  renderHistoryParts()
  try {
    const r = await api('/api/history/tools', histParams({ skip }))
    if (hs.tool !== tool) {
      api('/api/history/tools', { job: r.job, cancel: true }).catch(() => {})
      return
    }
    tool.job = r.job
    pollToolScan(tool)
  } catch (e) {
    if (hs.tool !== tool) return
    tool.error = e
    tool.finished = true
    renderHistoryParts()
  }
}
async function pollToolScan(tool) {
  if (hs.tool !== tool) return
  try {
    const r = await api('/api/history/tools', { job: tool.job })
    if (hs.tool !== tool) return
    tool.hits = r.hits
    tool.done = r.done
    tool.total = r.total
    tool.finished = r.finished
    if (r.error) tool.error = { message: r.error }
  } catch (e) {
    if (hs.tool !== tool) return
    tool.error = e
    tool.finished = true
  }
  renderHistoryParts()
  if (curPage !== 'sessions' || hs.mode !== 'history') {
    stopToolScan()
    return
  }
  if (!tool.finished) tool.timer = setTimeout(() => pollToolScan(tool), 600)
}
// Leaving History: answers still on their way are dropped, a typed search waiting to start does not start.
function leaveHistory() {
  stopToolScan()
  clearTimeout(hs.debounce)
  if (hs.loading || hs.more || hs.bg) {
    hs.seq++
    hs.loading = false
    hs.more = false
    hs.bg = false
  }
  hs.projSeq++
}
function stopToolScan() {
  const tool = hs.tool
  hs.tool = null
  if (!tool) return
  clearTimeout(tool.timer)
  if (tool.job && !tool.finished) api('/api/history/tools', { job: tool.job, cancel: true }).catch(() => {})
}

// History / Running, at the head of the Sessions page; History is the one it opens on.
function modeSeg() {
  return h(
    'div',
    { class: 'seg sess-mode', role: 'tablist', 'aria-label': t('hist.modeLabel') },
    [
      ['history', t('hist.mode.history')],
      ['live', t('hist.mode.live')],
    ].map(([id, label]) =>
      h(
        'button',
        {
          class: 'seg-btn',
          type: 'button',
          role: 'tab',
          'data-key': 'sess-mode-' + id,
          'aria-selected': hs.mode === id ? 'true' : 'false',
          'aria-busy': id === 'history' && hs.opening ? 'true' : null,
          onclick: () => setSessMode(id),
        },
        id === 'history' && hs.opening ? [spinner(), ' '] : null,
        label,
      ),
    ),
  )
}
function setSessMode(m, ready = undefined) {
  if (hs.mode === m || hs.opening) return
  if (m === 'history' && !hs.data && !ready) {
    hs.error = null
    hs.projError = null
    hs.opening = true
    sp.drawn = ''
    renderSessionsPage()
    Promise.all([loadHistory(), loadProjects()]).finally(() => {
      hs.opening = false
      sp.drawn = ''
      // WHY: pass ready=true so a failed load shows its error instead of looping setSessMode('history') forever.
      if (curPage === 'sessions') setSessMode('history', true)
      else renderSessionsPage()
    })
    return
  }
  hs.mode = m
  sp.drawn = ''
  try {
    history.replaceState(null, '', '#' + (m === 'live' ? 'live' : 'sessions'))
  } catch {}
  if (m === 'live') {
    orderAnew()
    leaveHistory()
    loadSessions()
  }
  renderSessionsPage()
  if (m === 'history' && hs.els) hs.els.q.focus()
}

// The parts made once: the toolbar, the project list and the places the lists are drawn into.
function historyEls() {
  if (hs.els) return hs.els
  const e = {
    q: null,
    since: null,
    family: null,
    account: null,
    tools: null,
    scripts: null,
    closed: null,
    closedText: null,
    closedLabel: null,
    toolsText: null,
    scriptsText: null,
    displayText: null,
    display: null,
    toolsLabel: null,
    scriptsLabel: null,
    search: null,
    head: null,
    intro: null,
    side: null,
    status: null,
    list: null,
    tail: null,
    toolBox: null,
    sources: null,
    ask: null,
    main: null,
    root: null,
  }
  e.q = h('input', {
    type: 'search',
    class: 'search-input',
    autocomplete: 'off',
    spellcheck: 'false',
    'data-key': 'hist-q',
    value: hs.q || null,
  })
  e.q.addEventListener('input', () => {
    clearTimeout(hs.debounce)
    hs.debounce = setTimeout(() => {
      const q = e.q.value.trim()
      if (q === hs.q) return
      hs.q = q
      historyChanged(false)
    }, 150)
  })
  e.q.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return
    ev.preventDefault()
    if (e.q.value) {
      e.q.value = ''
      clearTimeout(hs.debounce)
      hs.q = ''
      historyChanged(false)
    } else e.q.blur()
  })
  e.since = selectMenu({ class: 'tb-select' })
  e.since.addEventListener('change', () => {
    hs.since = e.since.value
    historyChanged(true)
  })
  e.family = selectMenu({ class: 'tb-select' })
  e.family.addEventListener('change', () => {
    hs.family = e.family.value
    // An Account of another AI would match nothing: it is dropped before the lists are asked for again.
    if (
      hs.account &&
      S.state &&
      !S.state.accounts.some((a) => a.ref === hs.account && (!hs.family || a.family === hs.family))
    )
      hs.account = ''
    relabelHistory(e)
    historyChanged(true)
  })
  e.account = selectMenu({ class: 'tb-select' })
  e.account.addEventListener('change', () => {
    hs.account = e.account.value
    historyChanged(true)
  })
  e.tools = h('input', { type: 'checkbox' })
  e.tools.addEventListener('change', () => {
    hs.tools = e.tools.checked
    if (hs.tools) startToolScan()
    else {
      stopToolScan()
      renderHistoryParts()
    }
  })
  e.scripts = h('input', { type: 'checkbox' })
  e.scripts.addEventListener('change', () => {
    hs.scripts = e.scripts.checked
    historyChanged(true)
  })
  e.closed = h('input', { type: 'checkbox', 'data-key': 'hist-closed' })
  e.closed.addEventListener('change', () => {
    hs.closed = e.closed.checked
    relabelHistory(e)
    historyChanged(true)
  })
  e.closedText = h('span')
  e.closedLabel = h('label', { class: 'hist-check' }, e.closed, e.closedText)
  e.toolsText = h('span')
  e.scriptsText = h('span')
  e.displayText = h('span')
  e.display = h(
    'button',
    {
      class: 'btn btn-sm hist-display',
      type: 'button',
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      'data-key': 'hist-display',
    },
    icon('sliders'),
    e.displayText,
  )
  e.display.addEventListener('click', () =>
    openPopover(e.display, 'hist-display', t('hist.display'), displayKids, 'end'),
  )
  e.toolsLabel = h('label', { class: 'hist-check', tabindex: null }, e.tools, e.toolsText)
  e.scriptsLabel = h('label', { class: 'hist-check' }, e.scripts, e.scriptsText)
  e.search = h('label', { class: 'search hist-search' }, icon('search', 'search-ic'), e.q)
  e.head = h('div', { class: 'section-head' })
  e.intro = h('p', { class: 'muted small' })
  e.side = h('nav', { class: 'hist-side', ondragover: onCatDragOver, ondrop: onCatDrop })
  e.status = h('div', { class: 'hist-status' })
  e.list = h('div', { class: 'hist-list' })
  e.tail = h('div', { class: 'hist-tail' })
  e.toolBox = h('div', { class: 'hist-toolbox' })
  e.sources = h('div', { class: 'hist-sources-box' })
  e.ask = h('p', { class: 'muted small sess-ask' })
  e.main = h('div', { class: 'hist-main' }, e.status, e.list, e.tail, e.toolBox)
  e.root = h(
    'div',
    { class: 'hist' },
    h(
      'div',
      { class: 'toolbar hist-bar' },
      e.search,
      h('div', { class: 'tools' }, e.since, e.family, e.account),
      h('div', { class: 'hist-checks' }, e.closedLabel, e.toolsLabel, e.scriptsLabel, e.display),
    ),
    h('div', { class: 'hist-grid' }, e.side, e.main),
  )
  // The list loads its next page when its end scrolls into view; the button is there for keyboards.
  if ('IntersectionObserver' in window)
    new IntersectionObserver(
      (xs) => {
        if (xs.some((x) => x.isIntersecting)) moreIfTailShows()
      },
      { rootMargin: '200px' },
    ).observe(e.tail)
  hs.els = e
  return e
}
function hasMore() {
  return Boolean(hs.data && hs.data.sessions.length < hs.data.total)
}
function moreIfTailShows() {
  const e = hs.els
  if (!e || !hasMore() || hs.loading || hs.more || hs.moreFailed || !e.tail.isConnected) return
  const box = e.main.getBoundingClientRect()
  const at = e.tail.getBoundingClientRect()
  if (tailInView(at.top, box.bottom, window.innerHeight || document.documentElement.clientHeight))
    loadHistory(true)
}
// Texts and choices that follow the Panel's language and the accounts there are; set only when they changed.
function relabelHistory(e) {
  const set = (el, k, v) => {
    if (el.getAttribute(k) !== v) el.setAttribute(k, v)
  }
  set(e.q, 'placeholder', t('hist.searchPh'))
  set(e.q, 'aria-label', t('hist.search'))
  set(e.since, 'aria-label', t('hist.since'))
  set(e.family, 'aria-label', t('hist.family'))
  set(e.closedLabel, 'data-tip', t('hist.closedTip'))
  if (e.closedText.textContent !== t('hist.closed')) e.closedText.textContent = t('hist.closed')
  e.closed.checked = Boolean(hs.closed)
  // WHY: it keeps its place, or the toolbar would wrap again and move the list.
  e.display.style.visibility = hs.closed ? 'hidden' : ''
  set(e.toolsLabel, 'data-tip', t('hist.toolsTip'))
  set(e.scriptsLabel, 'data-tip', t('hist.scriptsTip'))
  if (e.toolsText.textContent !== t('hist.tools')) e.toolsText.textContent = t('hist.tools')
  if (e.scriptsText.textContent !== t('hist.scripts')) e.scriptsText.textContent = t('hist.scripts')
  const shown = t('hist.display') + (hs.group === 'none' ? '' : colon() + groupName(hs.group))
  if (e.displayText.textContent !== shown) e.displayText.textContent = shown
  const sinceKey = lang + hs.since
  if (e.since._k !== sinceKey) {
    e.since._k = sinceKey
    e.since.replaceChildren(
      ...['today', '7d', '30d', 'all'].map((v) =>
        h('option', { value: v }, t('hist.since.' + v, { n: parseInt(v, 10) })),
      ),
    )
    e.since.value = hs.since
  }
  if (S.state) {
    let filterReset = false
    const fams = S.state.families.filter((f) => S.state.accounts.some((a) => a.family === f.id))
    const famKey = lang + fams.map((f) => f.id).join(',')
    if (e.family._k !== famKey) {
      e.family._k = famKey
      e.family.replaceChildren(
        h('option', { value: '' }, t('hist.allFamilies')),
        ...fams.map((f) => h('option', { value: f.id }, f.title)),
      )
      if (hs.family && !fams.some((f) => f.id === hs.family)) {
        hs.family = ''
        filterReset = true
      }
      e.family.value = hs.family
    }
    e.family.hidden = fams.length < 2 && !hs.family
    set(e.account, 'aria-label', t('hist.account'))
    const accts = S.state.accounts.filter((a) => !hs.family || a.family === hs.family)
    const acctKey = lang + accts.map((a) => a.ref + ' ' + (a.aliases || [])[0]).join(',')
    if (e.account._k !== acctKey) {
      e.account._k = acctKey
      e.account.replaceChildren(
        h('option', { value: '' }, t('hist.allAccounts')),
        ...accts.map((a) =>
          h('option', { value: a.ref }, (a.aliases || [])[0] ? a.aliases[0] + ' · ' + a.ref : a.ref),
        ),
      )
      if (hs.account && !accts.some((a) => a.ref === hs.account)) {
        hs.account = ''
        filterReset = true
      }
      e.account.value = hs.account
    }
    e.account.hidden = accts.length < 2 && !hs.account
    // WHY: if direct #sessions loaded with a deleted saved family/account filter before /api/state arrived, re-fetch cleanly.
    if (filterReset) {
      hs.error = null
      hs.projError = null
      saveHistFilters()
      loadHistory()
      loadProjects()
    } else if (hs.data && hs.data._by !== histGroupNow()) {
      loadHistory()
    }
  } else {
    e.family.hidden = true
    e.account.hidden = true
  }
  e.tools.checked = hs.tools
  e.scripts.checked = hs.scripts
}
// Draws el again only when what it shows changed, so a renewal with the same answer redraws nothing.
function drawIf(el, key, kids) {
  if (el._drawn === key) return
  el._drawn = key
  swapKids(el, kids())
}
// drawIf for a long list: groups and rows that did not change stay the same elements, so folding one group or a
// quiet renewal does not rebuild thousands of rows; a row that was not there before grows in.
function patchIf(el, key, kids) {
  if (el._drawn === key) return
  el._drawn = key
  const shown = el.childNodes.length > 0
  const before = new Set([...el.querySelectorAll('[data-enter]')].map((x) => x.getAttribute('data-enter')))
  for (const x of el.querySelectorAll('.enter')) x.classList.remove('enter')
  for (const x of el.querySelectorAll('.fade-in')) x.classList.remove('fade-in')
  patch(el, kids())
  if (!shown || REDUCED) return
  const fresh = [...el.querySelectorAll('[data-enter]')].filter(
    (x) => !before.has(x.getAttribute('data-enter')),
  )
  // A few new rows grow in; a batch fades in at once, since many small motions in a row stutter.
  for (const x of fresh) x.classList.add(fresh.length > 6 ? 'fade-in' : 'enter')
}
function renderHistoryPage() {
  const box = $('sessions-page')
  const e = historyEls()
  relabelHistory(e)
  if (!box.contains(e.root)) {
    setKids(box, [e.head, e.intro, orcaCardEl(), e.root, e.sources, e.ask])
    e.head._drawn = null
  }
  drawIf(e.head, JSON.stringify([lang, hs.mode, hs.opening]), () => [
    h('h2', { id: 'h-sessions' }, t('spage.title')),
    modeSeg(),
  ])
  if (e.intro.textContent !== t('hist.intro')) e.intro.textContent = t('hist.intro')
  renderOrcaCard()
  const ask = t('spage.askHint', { example: t('hist.askEx') })
  if (e.ask.textContent !== ask) e.ask.textContent = ask
  // With no Account there is nothing to search or filter: only the note saying how to start is shown.
  const none = Boolean(S.state && !S.state.accounts.length)
  e.root.classList.toggle('hist-none', none)
  e.ask.hidden = none
  if (!hs.data && !hs.loading && !hs.error) {
    hs.swap = true
    loadHistory()
    loadProjects()
  }
  renderHistorySide()
  renderHistoryParts()
}
function renderHistorySide() {
  const e = hs.els
  if (!e?.root.isConnected) return
  const list = hs.projects
  const shown = list?.map((p) => [p.project, p.name, p.sessions, p.gone, p.category])
  drawIf(
    e.side,
    JSON.stringify([
      lang,
      hs.project,
      hs.category,
      shown,
      hs.cats,
      prefs.histCatOrder,
      hs.projError ? hs.projError.message : '',
    ]),
    () => {
      const total = list ? list.reduce((n, p) => n + p.sessions, 0) : 0
      const item = (project, name, count, gone = undefined, tip = undefined) =>
        h(
          'button',
          {
            class: 'hist-proj',
            type: 'button',
            'data-key': 'hist-p-' + project,
            'aria-pressed': hs.project === project && !(project === '' && hs.category) ? 'true' : 'false',
            title: tip || null,
            onclick: () => pickProject(project),
          },
          h('span', { class: 'hist-proj-name' }, name),
          gone
            ? h(
                'span',
                { class: 'hist-proj-gone', 'aria-label': t('hist.gone'), title: t('hist.goneTip') },
                icon('folder'),
              )
            : null,
          h('span', { class: 'hist-proj-n' }, count === null ? '' : String(count)),
        )
      if (hs.projError)
        return [h('h3', { class: 'hist-side-h' }, t('hist.projects')), errorNote(hs.projError, loadProjects)]
      if (!list)
        return [
          h('h3', { class: 'hist-side-h' }, t('hist.projects')),
          [0, 1, 2, 3].map(() => h('span', { class: 'sk sk-title hist-sk' })),
        ]
      const proj = (p) =>
        item(p.project, p.name, p.sessions, p.gone, p.project + (p.gone ? ' · ' + t('hist.gone') : ''))
      const all = item('', t('hist.allProjects'), total)
      if (!hs.cats)
        return [
          h('h3', { class: 'hist-side-h' }, t('hist.projects')),
          h('div', { class: 'hist-projs' }, all, list.map(proj)),
        ]
      // With a plugin's categories: each category heads its Projects, in the order the user dragged them to, else
      // of their latest Session; a category heading folds them. Projects without one come last.
      const cats = new Map()
      for (const p of list) {
        const c = p.category || ''
        if (!cats.has(c)) cats.set(c, [])
        cats.get(c).push(p)
      }
      const order = categoryOrder([...cats.keys()], prefs.histCatOrder)
      hs.catNames = order.filter(Boolean)
      return [
        h('h3', { class: 'hist-side-h' }, groupName('category')),
        h(
          'div',
          { class: 'hist-projs' },
          all,
          order.map((c) => {
            const ps = cats.get(c)
            const n = ps.reduce((x, p) => x + p.sessions, 0)
            const name = c || t('hist.noCategory')
            const folded = Boolean(prefs.histCatFold[c])
            const bodyId = 'hcat-' + order.indexOf(c)
            // The whole heading folds the category, so a click anywhere on it opens or closes its Projects.
            // A named category also moves: dragged, or with Alt and the arrow keys. Projects without one stay last.
            const head = h(
              'button',
              {
                class: 'hist-proj hist-cat',
                type: 'button',
                'data-key': 'hist-cf-' + c,
                'aria-expanded': String(!folded),
                'aria-controls': bodyId,
                'aria-label': t('group.toggle', {
                  title: name,
                  count: String(n),
                  action: t(folded ? 'hist.unfoldOne' : 'hist.fold'),
                }),
                draggable: c ? 'true' : null,
                title: c ? t('hist.catMove') : null,
                ondragstart: c
                  ? (ev) => {
                      hs.catDrag = { from: hs.catNames.indexOf(c), to: null }
                      ev.dataTransfer.effectAllowed = 'move'
                      try {
                        ev.dataTransfer.setData('text/plain', c)
                      } catch {}
                      requestAnimationFrame(() => grp.classList.add('is-dragging'))
                    }
                  : null,
                ondragend: c ? () => endCatDrag() : null,
                onkeydown: c
                  ? (ev) => {
                      const step = { ArrowUp: -1, ArrowDown: 1 }[ev.key]
                      if (!ev.altKey || !step) return
                      ev.preventDefault()
                      const from = hs.catNames.indexOf(c)
                      moveCategory(from, Math.max(0, Math.min(hs.catNames.length - 1, from + step)), c)
                    }
                  : null,
              },
              icon('chevron', 'chev'),
              h('span', { class: 'hist-proj-name' }, name),
              h('span', { class: 'hist-proj-n' }, String(n)),
            )
            const grp = h(
              'div',
              {
                class: 'hist-catgrp' + (folded ? ' is-folded' : ''),
                role: 'group',
                'aria-label': name,
                'data-cat': c,
              },
              h('div', { class: 'hist-cathead' }, head),
              h(
                'div',
                { class: 'hist-catbody', id: bodyId },
                h('div', { class: 'hist-catps' }, ps.map(proj)),
              ),
            )
            head.addEventListener('click', () => foldCategory(c, grp, head, name, n))
            return grp
          }),
        ),
      ]
    },
  )
}
// Dragging a category over the side list marks where it would land: before the category under the pointer, or after
// it past its middle. Projects without a category stay last, so nothing lands after them.
function onCatDragOver(ev) {
  const d = hs.catDrag
  const grp = d && ev.target.closest?.('.hist-catgrp[data-cat]')
  if (!grp) return
  ev.preventDefault()
  ev.dataTransfer.dropEffect = 'move'
  const c = grp.getAttribute('data-cat')
  const r = grp.getBoundingClientRect()
  const after = c !== '' && ev.clientY > r.top + r.height / 2
  const at = (c === '' ? hs.catNames.length : hs.catNames.indexOf(c)) + (after ? 1 : 0)
  clearDropMarks()
  grp.classList.add(after ? 'drop-after' : 'drop-before')
  // Dropped after itself means one place earlier once it is taken out.
  d.to = Math.min(hs.catNames.length - 1, at > d.from ? at - 1 : at)
}
function onCatDrop(ev) {
  const d = hs.catDrag
  if (!d || d.to === null) return
  ev.preventDefault()
  endCatDrag()
  moveCategory(d.from, d.to)
}
function endCatDrag() {
  hs.catDrag = null
  clearDropMarks()
  for (const el of document.querySelectorAll('.hist-catgrp.is-dragging')) el.classList.remove('is-dragging')
}
// The new order is kept in this browser, with the other preferences; the focus follows a category moved by keys.
function moveCategory(from, to, focus = undefined) {
  if (from < 0 || from === to) return
  prefs.histCatOrder = reorder(
    hs.catNames,
    hs.catNames.map((c) => [c]),
    from,
    to,
  ).slice(0, HIST_FOLD_MAX)
  savePrefs()
  renderHistorySide()
  const el = focus && hs.els?.side.querySelector('[data-key="' + CSS.escape('hist-cf-' + focus) + '"]')
  if (el) el.focus()
}
// A category in the side list folds in place (CSS eases its height); the list is not drawn again for it.
function foldCategory(c, grp, chev, name, n) {
  const folded = !prefs.histCatFold[c]
  if (folded) {
    if (Object.keys(prefs.histCatFold).length >= HIST_FOLD_MAX)
      delete prefs.histCatFold[Object.keys(prefs.histCatFold)[0]]
    prefs.histCatFold[c] = true
  } else delete prefs.histCatFold[c]
  savePrefs()
  grp.classList.toggle('is-folded', folded)
  chev.setAttribute('aria-expanded', String(!folded))
  chev.setAttribute(
    'aria-label',
    t('group.toggle', { title: name, count: String(n), action: t(folded ? 'hist.unfoldOne' : 'hist.fold') }),
  )
}
function pickProject(p) {
  if (hs.project === p && !hs.category) return
  hs.project = p
  hs.category = ''
  renderHistorySide()
  historyChanged(false)
}
// A "Display" popover by the filters picks how the list is grouped; a group folds from its header and stays
// folded in this browser. The server pages through the groups in order and counts folded ones without their rows.
function groupName(by) {
  return by === 'category' && hs.cats && hs.cats.label ? hs.cats.label : t('hist.by.' + by)
}
function groupChoices() {
  return HIST_GROUPS.filter(
    (g) =>
      (g !== 'category' || hs.cats) &&
      (g !== 'family' || histFamilies().length > 1) &&
      (g !== 'account' || histAccounts().length > 1),
  )
}
function displayKids() {
  const fold = histFold(histGroupNow())
  const folded = Object.keys(fold).length
  return [
    h('b', null, t('hist.groupBy')),
    h(
      'div',
      { class: 'hist-opts', role: 'group', 'aria-label': t('hist.groupBy') },
      groupChoices().map((g) =>
        h(
          'button',
          {
            class: 'hist-opt',
            type: 'button',
            'aria-pressed': String(hs.group === g),
            'data-key': 'hist-by-' + g,
            onclick: () => setHistGroup(g),
          },
          h('span', { class: 'hist-opt-ck', 'aria-hidden': 'true' }, hs.group === g ? icon('check') : null),
          h('span', null, groupName(g)),
        ),
      ),
    ),
    hs.cats
      ? h(
          'p',
          { class: 'muted small' },
          t('hist.catsFrom', { label: groupName('category'), plugin: hs.cats.from }),
        )
      : null,
    folded && histGroupNow() !== 'none'
      ? h(
          'div',
          { class: 'popover-actions' },
          h(
            'button',
            { class: 'btn btn-sm', type: 'button', onclick: unfoldAll },
            t('hist.unfold', { n: folded }),
          ),
        )
      : null,
  ]
}
function setHistGroup(g) {
  if (hs.group === g) return
  hs.group = g
  prefs.histGroup = g
  savePrefs()
  refreshPopover('hist-display')
  if (hs.els) relabelHistory(hs.els)
  historyChanged(false)
}
function unfoldAll() {
  prefs.histFold[histGroupNow()] = {}
  savePrefs()
  refreshPopover('hist-display')
  historyChanged(false)
}
function groupTitle(by, g) {
  if (by === 'day') return t('hist.day.' + g.key, { n: g.key === 'week' ? 7 : 30 })
  if (!g.key)
    return t(by === 'project' ? 'hist.noProject' : by === 'category' ? 'hist.noCategory' : 'hist.other')
  return g.label
}
// The groups as headers over their rows. A group shows once a row of it is loaded; a folded one shows in its
// place among them (or at the end once everything is loaded), so paging never shuffles the headers.
function historyGroups(d, words) {
  const by = d._by
  const rows = new Map()
  for (const s of d.sessions) {
    const k = s.group || ''
    if (!rows.has(k)) rows.set(k, [])
    rows.get(k).push(s)
  }
  let last = -1
  d.groups.forEach((g, i) => {
    if (rows.has(g.key)) last = i
  })
  const all = !hasMore()
  return d.groups
    .filter((g, i) => rows.has(g.key) || g.opening || (g.collapsed && (all || i < last)))
    .map((g, i) => {
      const open = !g.collapsed
      const title = groupTitle(by, g)
      const bodyId = 'hg-' + i
      const list = rows.get(g.key) || []
      const btn = h(
        'button',
        {
          class: 'group-toggle hist-gtoggle',
          type: 'button',
          'data-key': 'hist-g-' + by + '-' + g.key,
          'aria-expanded': String(open),
          'aria-controls': open && list.length ? bodyId : null,
          'aria-label': t('group.toggle', {
            title,
            count: String(g.sessions),
            action: t(open ? 'hist.fold' : 'hist.unfoldOne'),
          }),
          title: by === 'project' && g.key ? g.key : null,
        },
        icon('chevron', 'chev'),
        by === 'family' && g.key ? badge(g.key, 'sm') : null,
        h('span', { class: 'hist-gtitle' }, title),
        g.opening ? spinner() : h('span', { class: 'group-count' }, String(g.sessions)),
      )
      // patch keeps this button across redraws, so the group is looked up when clicked, never kept from this draw.
      btn.addEventListener('click', () => {
        const cur = hs.data && hs.data._by === by && hs.data.groups.find((x) => x.key === g.key)
        if (cur) toggleHistGroup(by, cur, btn)
      })
      return h(
        'section',
        {
          class: 'hist-group' + (open ? '' : ' is-folded'),
          'data-key': 'hg-' + by + '-' + g.key,
          'aria-label': title,
          'data-patch': '',
        },
        h('div', { class: 'hist-ghead', 'data-key': 'hgh' }, btn),
        open && list.length
          ? h(
              'div',
              {
                class: 'group-list hist-rows',
                role: 'list',
                id: bodyId,
                'data-key': 'hgr',
                'data-patch': '',
              },
              list.map((s) =>
                listedHistoryRow(s, words, (by === 'project' && Boolean(g.key)) || Boolean(hs.project)),
              ),
            )
          : null,
      )
    })
}
// Folding eases the group's rows away and drops them from the list at once; the list is then asked again quietly,
// so the next page starts at the right place. Unfolding asks for the group's rows, with a spinner in its header.
function toggleHistGroup(by, g, btn) {
  const d = hs.data
  if (!d || d._by !== by) return
  const fold = histFold(by)
  if (g.collapsed) {
    delete fold[g.key]
    savePrefs()
    g.collapsed = false
    g.opening = true
    hs.growing = { by, key: g.key }
    renderHistoryParts()
    loadHistory(false, d.sessions.length + g.sessions, true, { key: g.key, rows: d.sessions })
    return
  }
  if (Object.keys(fold).length >= HIST_FOLD_MAX) delete fold[Object.keys(fold)[0]]
  fold[g.key] = true
  savePrefs()
  const done = () => {
    if (hs.data !== d) return
    d.sessions = d.sessions.filter((s) => (s.group || '') !== g.key)
    d.total = Math.max(0, d.total - g.sessions)
    g.collapsed = true
    renderHistoryParts()
    loadHistory(false, d.sessions.length, true, { rows: d.sessions })
  }
  foldSection(btn.closest('.hist-group'), btn, done)
}
function foldSection(sec, btn, done) {
  const body = sec?.querySelector('.hist-rows')
  const head = sec?.querySelector('.hist-ghead')
  if (!body || !head || !moving()) {
    done()
    return
  }
  btn.setAttribute('aria-expanded', 'false')
  const from = sec.getBoundingClientRect().height
  const to = head.getBoundingClientRect().height
  sec.style.overflow = 'hidden'
  const a = sec.animate([{ height: from + 'px' }, { height: to + 'px' }], {
    duration: FOLD_MS,
    easing: EASE,
    fill: 'forwards',
  })
  body.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: FOLD_MS * 0.7,
    easing: 'ease-out',
    fill: 'forwards',
  })
  a.finished.then(
    () => {
      body.remove()
      a.cancel()
      sec.style.overflow = ''
      done()
    },
    () => {},
  )
}
// An opened group grows from its header to its rows once they are drawn, as one motion; its rows do not grow
// in one by one (125 small motions stutter).
function growOpened(by, key) {
  growSection(
    hs.els?.list.querySelector('.hist-group[data-key="' + CSS.escape('hg-' + by + '-' + key) + '"]'),
  )
}
function growSection(sec) {
  const body = sec?.querySelector('.hist-rows')
  const head = sec?.querySelector('.hist-ghead')
  if (!body || !head || !moving()) return
  for (const x of body.querySelectorAll('.enter')) x.classList.remove('enter')
  const from = head.getBoundingClientRect().height
  const to = sec.getBoundingClientRect().height
  sec.style.overflow = 'hidden'
  const a = sec.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: FOLD_MS, easing: EASE })
  body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FOLD_MS, easing: 'ease-out' })
  a.finished.then(
    () => {
      sec.style.overflow = ''
    },
    () => {},
  )
}
// One list for the row's "…" button and its right-click menu (spec §3.27), in the order of how often each is used.
// at is the row's own "…" button: a right-click menu opens at a point that is gone once the menu closes.
function historyItems(at, s) {
  const out = [].concat(
    [{ icon: 'eye', label: t('hist.open'), run: () => openHistoryView(s, at) }],
    BOOT.readOnly ? [] : [{ icon: 'messages', label: t('sc.ask'), run: () => openSideAsk(s) }],
  )
  if (!BOOT.readOnly && s.family === 'agy') {
    out.push({ icon: 'tabSessions', label: t('hist.openChat'), run: () => openHistoryIn(s, 'chat', at) })
  }
  if (!BOOT.readOnly) {
    out.push({ icon: 'terminal', label: t('hist.openTerm'), run: () => openHistoryIn(s, 'terminal', at) })
  }
  out.push(
    {
      icon: 'copy',
      label: t('hist.continue'),
      run: () => sessCopy(at, s.continueCommand, () => toast(t('hist.copiedContinue'), { key: 'hist-copy' })),
    },
    '-',
    {
      icon: 'copy',
      label: t('spage.copyAi'),
      run: () => sessCopy(at, s.reference, () => toast(t('spage.copiedToast'))),
    },
    {
      icon: 'copy',
      label: t('spage.copyId'),
      hint: s.sessionId.slice(0, 8),
      run: () => sessCopy(at, s.sessionId, () => toast(t('toast.copied', { text: s.sessionId.slice(0, 8) }))),
    },
  )
  return out
}
function historyMenu(anchor, s, at = undefined) {
  openMenu(anchor, historyItems(at || anchor, s), t('hist.more', { title: s.title || t('hist.untitled') }))
}
async function openHistoryIn(s, surface, btn) {
  if (BOOT.readOnly) return
  if (btn && btn.getAttribute('aria-busy') === 'true') return
  if (btn) {
    btn.setAttribute('aria-busy', 'true')
    btn.disabled = true
    btn.prepend(spinner())
  }
  try {
    const r = await api('/api/history/open', { id: s.sessionId, account: s.account, surface, lang })
    if (r.opened) {
      if (r.surface === 'chat') {
        toast(t('hist.openedChat', { ref: r.account }), { kind: 'ok', key: 'hist-open' })
        if (r.worktreeFallback) toast(t('hist.openedChatFallback'), { kind: 'info', key: 'hist-open-wt' })
      } else {
        toast(t('hist.openedTerm', { terminal: termName(r.terminal), ref: r.account }), {
          kind: 'ok',
          key: 'hist-open',
        })
      }
      return
    }
    const cmd = r.continueCommand || s.continueCommand
    if (cmd) copyText(cmd, t('hist.copiedContinue')).catch(() => {})
    toast(r.detail || t('hist.openFailed'), { kind: 'fail', key: 'hist-open', duration: 9000 })
  } catch (e) {
    if (s.continueCommand) copyText(s.continueCommand, t('hist.copiedContinue')).catch(() => {})
    toast(e.message || t('hist.openFailed'), { kind: 'fail', key: 'hist-open', duration: 9000 })
  } finally {
    if (btn) {
      btn.removeAttribute('aria-busy')
      btn.disabled = false
      const sp = btn.querySelector('.spin')
      if (sp) sp.remove()
    }
  }
}
// The button itself says it copied; a toast would only repeat it far from where the user looks.
function copyContinue(btn, s) {
  sessCopy(btn, s.continueCommand, () => {
    toast(t('hist.copiedContinue'), { key: 'hist-copy' })
    btn.classList.add('is-copied')
    setKids(btn, [icon('check'), h('span', null, t('spage.copied'))])
    setTimeout(() => {
      btn.classList.remove('is-copied')
      setKids(btn, [icon('terminal'), h('span', null, t('hist.continueShort'))])
    }, 1500)
  })
}
// The project name is left out where the group heading or the picked project already says it (noProject).
function historyRow(s, words, noProject = undefined) {
  const title = s.title || t('hist.untitled')
  const k = s.account + '-' + s.sessionId
  const open = h(
    'button',
    {
      class: 'hist-open',
      type: 'button',
      tabindex: '-1',
      'data-key': 'hist-open-' + k,
      'aria-label': t('hist.openLabel', { title }),
    },
    highlighted(title, words),
  )
  open.addEventListener('click', () => openHistoryView(s, open))
  const more = h(
    'button',
    {
      class: 'icon-btn more',
      type: 'button',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      'data-key': 'hist-more-' + k,
      'aria-label': t('hist.more', { title }),
      'data-tip': t('menu.title'),
    },
    icon('more'),
  )
  more.addEventListener('click', () => historyMenu(more, s))
  const view = h(
    'button',
    {
      class: 'icon-btn hist-view',
      type: 'button',
      'data-key': 'hist-view-' + k,
      'aria-label': t('hist.openLabel', { title }),
      'data-tip': t('hist.viewShort'),
    },
    icon('eye'),
  )
  view.addEventListener('click', () => openHistoryView(s, view))
  const openChat =
    !BOOT.readOnly && s.family === 'agy'
      ? h(
          'button',
          {
            class: 'btn btn-sm hist-chat',
            type: 'button',
            'data-key': 'hist-chat-' + k,
            'aria-label': t('hist.openChatFor', { title }),
            'data-tip': t('hist.openChatTip'),
          },
          icon('tabSessions'),
          h('span', null, t('hist.openChatShort')),
        )
      : null
  if (openChat) openChat.addEventListener('click', () => openHistoryIn(s, 'chat', openChat))
  const cont = h(
    'button',
    {
      class: 'btn btn-sm hist-cont',
      type: 'button',
      'data-key': 'hist-cont-' + k,
      'aria-label': t('hist.continueFor', { title }),
      'data-tip': t(s.cwdGone ? 'hist.continueGoneTip' : 'hist.continueTip'),
    },
    icon('terminal'),
    h('span', null, t('hist.continueShort')),
  )
  cont.addEventListener('click', () => copyContinue(cont, s))
  const row = h(
    'div',
    {
      class: 'hist-row' + (s.live ? ' is-live' : ''),
      role: 'listitem',
      'data-key': 'hr-' + k,
      'data-sig': sig([s.continueCommand, s.reference, s.cwd, s.updatedAt, s.closedAt, Boolean(noProject)]),
      'data-enter': 'h-' + k,
    },
    badge(s.family, 'sm'),
    h(
      'div',
      { class: 'hist-body' },
      h(
        'div',
        { class: 'hist-line' },
        open,
        s.live
          ? h(
              'span',
              { class: 'hist-live', tabindex: '0', 'data-tip': t('hist.liveTip') },
              h('span', { class: 'hist-dot', 'aria-hidden': 'true' }),
              t('hist.live'),
            )
          : null,
      ),
      h(
        'div',
        { class: 'hist-meta muted small' },
        h(
          'div',
          { class: 'hist-mi-wrap' },
          metaItems([
            h('b', null, s.accountLabel),
            s.projectName && !noProject
              ? h('span', { class: 'hist-pname', title: s.cwd || s.project }, s.projectName)
              : null,
            s.cwdGone
              ? h(
                  'span',
                  { class: 'chip chip-sm hist-gone', tabindex: '0', 'data-tip': t('hist.goneTip') },
                  t('hist.gone'),
                )
              : null,
            s.branch ? h('span', { class: 'mono hist-branch' }, s.branch) : null,
            s.messages ? tn('hist.msgs', s.messages) : null,
            s.children
              ? h(
                  'span',
                  { class: 'chip chip-sm', tabindex: '0', 'data-tip': t('hist.kidsTip') },
                  tn('hist.kids', s.children),
                )
              : null,
            s.script ? h('span', { class: 'chip chip-sm' }, t('hist.script')) : null,
            h(
              'span',
              {
                class: 'hist-age',
                'data-hage': s.closedAt || s.updatedAt,
                'data-closed': s.closedAt ? '' : null,
                title:
                  hs.closed && !s.closedAt ? t('hist.closedUnknown') : fullWhen(s.closedAt || s.updatedAt),
              },
              s.closedAt ? t('hist.closedAt', { when: whenText(s.closedAt) }) : whenText(s.updatedAt),
            ),
          ]),
        ),
      ),
      s.snippet && !sameText(s.snippet, s.title)
        ? h('div', { class: 'hist-snip' }, highlighted(s.snippet, words))
        : s.preview
          ? h('div', { class: 'hist-snip' }, s.preview)
          : null,
    ),
    h('div', { class: 'sess-actions' }, view, openChat, cont, more),
  )
  // A click on the row's empty space reads the conversation too; text being selected stays a selection.
  row.addEventListener('click', (ev) => {
    if (
      ev.target.closest('button, a, input, .chip, .hist-live') ||
      String(window.getSelection ? window.getSelection() : '')
    )
      return
    openHistoryView(s, open)
  })
  return withMenu(row, (a) => historyMenu(a, s, more))
}
// A row of the list itself (patchIf): a stand-in that keeps the row already drawn from the same session, words and
// language, so folding a group or loading more builds only the rows that are new. The buttons of a kept row act on
// the session it was drawn from, which the same sig means has not changed.
function listedHistoryRow(s, words, noProject) {
  // WHY: include logo availability so rows rendered before /api/state arrives upgrade from initials to the family SVG mark.
  const rowSig = historyRowSig(s, words, noProject, lang) + (family(s.family).logo ? '\0L' : '')
  return standIn('hr-' + s.account + '-' + s.sessionId, rowSig, () => historyRow(s, words, noProject))
}
// Each item carries its own leading dot; the dots of items that start a line fall outside the box and are clipped.
function metaItems(parts) {
  return parts
    .filter((p) => p !== null && p !== undefined && p !== false && p !== '')
    .map((p) => h('span', { class: 'hist-mi' }, p))
}
function rowsShape(list) {
  return list.map((s) => [
    s.account,
    s.sessionId,
    s.title,
    s.updatedAt,
    s.closedAt,
    s.messages,
    s.children,
    s.live,
    s.snippet,
    s.preview,
    s.projectName,
    s.cwdGone,
    s.branch,
    s.script,
  ])
}
// Everything under the toolbar: the count and index state, the rows, the end of the list, tool output and sources.
function renderHistoryParts() {
  const e = hs.els
  if (!e?.root.isConnected) return
  // A row's menu stays open: the redraw waits until it closes (historyTick draws it then).
  if (
    menu.el &&
    menu.anchor &&
    menu.kind !== 'hist-display' &&
    e.root.contains(menu.returnTo || menu.anchor)
  ) {
    hs.pending = true
    return
  }
  hs.pending = false
  const d = hs.data
  if (d && d.state !== 'building') hs.indexed = true
  const words = histWords()
  e.list.classList.toggle('is-loading', Boolean(hs.loading && d))
  e.list.classList.toggle('is-long', Boolean(d && d.sessions.length > 60))
  if (hs.loading && d) {
    if (!e.list.style.minHeight) e.list.style.minHeight = e.list.offsetHeight + 'px'
  } else e.list.style.minHeight = ''
  e.list.setAttribute('aria-busy', hs.loading ? 'true' : 'false')
  drawIf(
    e.status,
    JSON.stringify([
      lang,
      d ? [d.sessions.length, d.total, d.state, d.progress, d.problems] : null,
      hs.error ? hs.error.message : '',
    ]),
    () => {
      const out = []
      if (hs.error) out.push(errorNote(hs.error, () => loadHistory()))
      if (!d) return out
      if (d.total)
        out.push(
          h(
            'p',
            { class: 'muted small hist-count' },
            tn('hist.shown', d.total, { shown: d.sessions.length }),
          ),
        )
      // Only the first build gets the note: a later renewal that reads a few changed files would make the list jump.
      if (d.state === 'building' && !hs.indexed)
        out.push(
          h(
            'p',
            { class: 'note small hist-building' },
            spinner(),
            ' ',
            d.progress.total
              ? t('hist.building', { done: d.progress.done, total: d.progress.total })
              : t('hist.buildingStart'),
          ),
        )
      if (d.state === 'off') out.push(h('p', { class: 'note small' }, t('hist.indexOff')))
      for (const p of d.problems) out.push(h('p', { class: 'note note-warn small' }, p))
      return out
    },
  )
  patchIf(
    e.list,
    JSON.stringify([
      lang,
      words,
      d ? rowsShape(d.sessions) : null,
      d
        ? [
            d.total,
            d.state,
            d.sources.length,
            d.sources.reduce((n, x) => n + x.sessions, 0),
            d._by,
            d.groups || null,
            hasMore(),
          ]
        : null,
      hs.since,
      hs.closed,
      hs.tools,
      hs.project,
      hs.category,
      Boolean(hs.error),
      Boolean(S.state),
    ]),
    () => {
      if (!d)
        return hs.error
          ? []
          : h(
              'div',
              { class: 'group-list', 'aria-busy': 'true' },
              [0, 1, 2, 3, 4].map(() =>
                h(
                  'div',
                  { class: 'sk-row' },
                  h('span', { class: 'sk sk-badge' }),
                  h('span', { class: 'sk sk-title' }),
                  h('span', { class: 'sk sk-bar' }),
                ),
              ),
            )
      const empty = historyEmpty({
        q: hs.q,
        since: hs.since,
        state: d.state,
        total: d.total,
        tools: hs.tools,
        project: hs.project || hs.category,
        accounts: d.sources.length,
        stored: d.sources.reduce((n, x) => n + x.sessions, 0),
        unreadable:
          !!hs.family &&
          d.sources.some((x) => x.family === hs.family) &&
          d.sources.filter((x) => x.family === hs.family).every((x) => x.reason === 'unsupported'),
      })
      // Every match in a folded group: the folded headers are the list.
      if (empty && !d.groups?.length)
        return h(
          'div',
          { class: 'empty empty-sm hist-empty' },
          h(
            'p',
            null,
            t(hs.closed && empty.key === 'hist.emptySince' ? 'hist.emptyClosed' : empty.key, { q: hs.q }),
          ),
          empty.widen || empty.tools || empty.accounts || empty.everywhere
            ? h(
                'div',
                { class: 'hist-ways' },
                empty.everywhere
                  ? h(
                      'button',
                      { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => pickProject('') },
                      t('hist.everywhere'),
                    )
                  : null,
                empty.accounts
                  ? h(
                      'button',
                      {
                        class: 'btn btn-sm btn-primary',
                        type: 'button',
                        onclick: () => {
                          location.hash = ''
                        },
                      },
                      t('hist.goAccounts'),
                    )
                  : null,
                empty.widen
                  ? h(
                      'button',
                      {
                        class: 'btn btn-sm',
                        type: 'button',
                        onclick: () => {
                          hs.since = 'all'
                          e.since.value = 'all'
                          historyChanged(true)
                        },
                      },
                      t('hist.widen'),
                    )
                  : null,
                empty.tools
                  ? h(
                      'button',
                      {
                        class: 'btn btn-sm',
                        type: 'button',
                        onclick: () => {
                          hs.tools = true
                          e.tools.checked = true
                          startToolScan()
                        },
                      },
                      t('hist.tools'),
                    )
                  : null,
              )
            : null,
        )
      if (d.groups?.length) return historyGroups(d, words)
      return h(
        'div',
        { class: 'group-list hist-rows', role: 'list', 'data-key': 'hrows', 'data-patch': '' },
        d.sessions.map((s) => listedHistoryRow(s, words, Boolean(hs.project))),
      )
    },
  )
  if (hs.swap && !hs.loading) {
    hs.swap = false
    for (const x of e.list.querySelectorAll('.enter')) x.classList.remove('enter')
    if (!REDUCED) {
      e.list.classList.remove('swap-in')
      void e.list.offsetWidth
      e.list.classList.add('swap-in')
    }
  }
  drawIf(e.tail, JSON.stringify([lang, hasMore(), hs.more, hs.moreFailed, d ? d.total : 0, hs.since]), () => {
    if (!d?.total) return []
    if (hasMore())
      return h(
        'button',
        {
          class: 'btn btn-sm hist-more',
          type: 'button',
          'data-key': 'hist-more-page',
          disabled: hs.more,
          onclick: () => {
            hs.moreFailed = false
            loadHistory(true)
          },
        },
        hs.more ? [spinner(), ' '] : null,
        t(hs.moreFailed ? 'hist.retryMore' : 'hist.loadMore'),
      )
    const older =
      hs.since !== 'all'
        ? h(
            'button',
            {
              class: 'btn btn-sm hist-more',
              type: 'button',
              onclick: () => {
                hs.since = 'all'
                e.since.value = 'all'
                historyChanged(true)
              },
            },
            t('hist.older'),
          )
        : null
    return [d.total > HIST_PAGE ? h('p', { class: 'muted small' }, t('hist.end')) : null, older].filter(
      Boolean,
    )
  })
  const tool = hs.tool
  const runs = new Set((hs.closed && d?.running) || [])
  const hits = tool ? tool.hits.filter((s) => !runs.has(s.account + '\0' + s.sessionId)) : []
  drawIf(
    e.toolBox,
    JSON.stringify([
      lang,
      words,
      tool
        ? [
            tool.key,
            rowsShape(hits),
            tool.done,
            tool.total,
            tool.finished,
            tool.error ? tool.error.message : '',
          ]
        : null,
      hs.tools,
      Boolean(hs.q),
    ]),
    () => {
      if (!hs.tools) return []
      if (!hs.q) return h('p', { class: 'muted small' }, t('hist.toolsNeedWords'))
      if (!tool) return []
      const head = h(
        'div',
        { class: 'hist-tool-head' },
        h('h3', null, t('hist.toolsHead')),
        tool.finished
          ? h('span', { class: 'muted small' }, tool.total ? tn('hist.toolsDone', tool.total) : '')
          : h(
              'span',
              { class: 'muted small hist-tool-prog' },
              spinner(),
              ' ',
              tool.total
                ? t('hist.toolsProgress', { done: tool.done, total: tool.total })
                : t('hist.toolsStarting'),
            ),
        tool.finished
          ? null
          : h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                onclick: () => {
                  stopToolScan()
                  renderHistoryParts()
                },
              },
              t('hist.toolsStop'),
            ),
      )
      if (tool.finished && !tool.error && !hits.length)
        return h('p', { class: 'muted small' }, t('hist.toolsNone'))
      const out = [head]
      if (tool.error)
        out.push(
          errorNote(tool.error, () => {
            hs.tool = null
            startToolScan()
          }),
        )
      if (hits.length)
        out.push(
          h(
            'div',
            { class: 'group-list hist-rows', role: 'list' },
            hits.map((s) => historyRow(s, words)),
          ),
        )
      else if (tool.finished && !tool.error) out.push(h('p', { class: 'muted small' }, t('hist.toolsNone')))
      return out
    },
  )
  drawIf(e.sources, JSON.stringify([lang, d ? d.sources : null, hs.clearing, Boolean(S.state)]), () => {
    if (!d?.sources.length) return []
    const sessions = d.sources.reduce((n, x) => n + x.sessions, 0)
    const details = h(
      'details',
      { class: 'hist-sources', open: hs.srcOpen },
      h(
        'summary',
        null,
        t('hist.sources'),
        h('span', { class: 'muted' }, ' · ' + t('hist.sourcesSum', { accounts: d.sources.length, sessions })),
      ),
      h(
        'table',
        { class: 'hist-src' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', null, t('hist.src.account')),
            h('th', { class: 'num' }, t('hist.src.sessions')),
            h('th', null, t('hist.src.note')),
          ),
        ),
        h(
          'tbody',
          null,
          d.sources.map((x) =>
            h(
              'tr',
              null,
              h('td', null, h('span', { class: 'title-logo' }, badge(x.family, 'sm'), x.accountLabel)),
              h('td', { class: 'num' }, String(x.sessions)),
              h('td', { class: 'muted' }, [
                x.failed ? tn('hist.src.failed', x.failed) : null,
                x.note
                  ? (x.failed ? ' · ' : '') +
                    (x.reason && x.reason !== 'unreadable' ? t('hist.src.' + x.reason) : x.note)
                  : null,
              ]),
            ),
          ),
        ),
      ),
      BOOT.readOnly
        ? null
        : h(
            'p',
            { class: 'hist-clear' },
            h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                disabled: hs.clearing,
                'data-tip': t('hist.clearTip'),
                onclick: clearHistoryIndex,
              },
              hs.clearing ? [spinner(), ' '] : null,
              t('hist.clear'),
            ),
          ),
    )
    details.addEventListener('toggle', () => {
      hs.srcOpen = details.open
    })
    return details
  })
}
async function clearHistoryIndex() {
  hs.clearing = true
  renderHistoryParts()
  try {
    await api('/api/history/index', { clear: true })
    toast(t('hist.cleared'))
    historyChanged(true)
  } catch (e) {
    toast(e.message, { kind: 'fail' })
  }
  hs.clearing = false
  renderHistoryParts()
}
// While History shows: the ages every second, and a renewal while the index is built, then now and then.
function historyTick() {
  const e = hs.els
  if (!e?.root.isConnected) return
  // Each age is worked out again only once its words change (historyWhenNext), or when the clock was set back.
  const now = Date.now()
  for (const el of e.root.querySelectorAll('[data-hage]')) {
    const due = el._hage
    if (due && now < due.at && now >= due.from) continue
    const iso = el.getAttribute('data-hage')
    const text = el.hasAttribute('data-closed') ? t('hist.closedAt', { when: whenText(iso) }) : whenText(iso)
    if (el.textContent !== text) el.textContent = text
    el._hage = { at: historyWhenNext(iso, now), from: now }
  }
  if (hs.pending) renderHistoryParts()
  const d = hs.data
  if (!d) {
    // WHY: auto-recover from transient server/network failures on History instead of staying blank until manual reload.
    if (hs.error?.retryable && !hs.loading && !conn.lost && Date.now() - hs.at >= 10_000) {
      hs.error = null
      loadHistory()
      if (hs.projError?.retryable) {
        hs.projError = null
        loadProjects()
      }
    }
    return
  }
  if (hs.loading || hs.more || hs.bg || conn.lost) return
  const every = d.state === 'building' ? HIST_TICK_MS : HIST_IDLE_MS
  // Deep in a long list, a renewal would cut what is loaded; the filters and the search still start it again.
  if (Date.now() - hs.at < every || d.sessions.length > HIST_KEEP) return
  // The project list follows every renewal: a Session coming back into the time range changes its counts
  // without changing the total. It redraws only when what it shows changed.
  Promise.resolve(loadHistory(false, d.sessions.length, true)).then(loadProjects)
}

// Read only. The newest 200 messages first, older ones on request; a run of tool calls is one line. The dialog
// opens once the messages are in, at its final size, scrolled to the end.
// WHY: `n` numbers what the reader was last opened for; an answer to an earlier number changes nothing.
const hv = { n: 0, s: null, data: null, error: null, open: {}, loading: false, parts: null }
async function openHistoryView(s, btn) {
  if (hv.loading) return
  hv.loading = true
  const n = ++hv.n
  let data = null
  if (btn) {
    btn.setAttribute('aria-busy', 'true')
    btn.prepend(spinner())
  }
  try {
    data = await api('/api/history/show', { id: s.sessionId, account: s.account })
  } catch (e) {
    if (n !== hv.n) return
    // A record removed since the list was read: say so plainly and drop it from the list.
    if (e.code === 'session-gone') {
      toast(t('hist.gonefile'), { kind: 'fail' })
      loadHistory(false, hs.data ? hs.data.sessions.length : 0, true)
    } else toast(e.message, { kind: 'fail' })
    return
  } finally {
    if (n === hv.n) hv.loading = false
    if (btn) {
      btn.removeAttribute('aria-busy')
      const sp = btn.querySelector('.spin')
      if (sp) sp.remove()
    }
  }
  if (n !== hv.n) return
  hv.s = s
  hv.data = data
  hv.error = null
  hv.open = {}
  hv.parts = null
  ensureDialog()
  renderHistoryView()
  showDialog('history')
  const box = dlg.el.querySelector('.hv-msgs')
  if (box) box.scrollTop = box.scrollHeight
}
async function readerLoad() {
  const s = hv.s
  const n = ++hv.n
  hv.loading = false
  hv.error = null
  try {
    const r = await api('/api/history/show', { id: s.sessionId, account: s.account })
    if (hv.n !== n) return
    hv.data = r
  } catch (e) {
    if (hv.n !== n) return
    hv.error = e
  }
  if (dlg.kind !== 'history') return
  renderHistoryView()
  const box = dlg.el.querySelector('.hv-msgs')
  if (box) box.scrollTop = box.scrollHeight
}
// WHY: A question is answered from the record as it is then, so the conversation beside it catches up, in its place.
async function readerRefresh(ss) {
  const s = hv.s
  const d = hv.data
  if (!d || hv.loading || sc.cur !== ss || d.messages.length > d.shown) return
  const r = await api('/api/history/show', { id: s.sessionId, account: s.account }).catch(() => null)
  if (!r || hv.s !== s || hv.data !== d || dlg.kind !== 'history') return
  if (JSON.stringify(r.messages) === JSON.stringify(d.messages)) return
  const box = dlg.el.querySelector('.hv-msgs')
  const top = box ? box.scrollTop : 0
  const end = !box || box.scrollHeight - top - box.clientHeight < 40
  hv.data = r
  renderHistoryView()
  const again = dlg.el.querySelector('.hv-msgs')
  if (again) again.scrollTop = end ? again.scrollHeight : top
}
async function historyEarlier(btn) {
  const d = hv.data
  if (!d || d.before === undefined || hv.loading) return
  hv.loading = true
  btn.disabled = true
  const n = hv.n
  const late = () => hv.n !== n || hv.data !== d || dlg.kind !== 'history'
  try {
    const r = await api('/api/history/show', {
      id: d.session.sessionId,
      account: d.session.account,
      before: d.before,
    })
    if (late()) return
    const box = dlg.el.querySelector('.hv-msgs')
    const fromEnd = box ? box.scrollHeight - box.scrollTop : 0
    hv.data = Object.assign({}, r, { messages: r.messages.concat(d.messages), shown: d.shown })
    if (r.before === undefined) delete hv.data.before
    renderHistoryView()
    const again = dlg.el.querySelector('.hv-msgs')
    if (again) again.scrollTop = again.scrollHeight - fromEnd
  } catch (e) {
    if (late()) return
    toast(e.message, { kind: 'fail' })
    btn.disabled = false
  } finally {
    if (hv.n === n) hv.loading = false
  }
}
// Markdown in a reply, built as nodes (never as HTML), so a transcript cannot add markup or scripts to the page.
function mdSpans(text) {
  return mdInline(text).map((x) =>
    x.t === 'text'
      ? x.text
      : x.t === 'code'
        ? h('code', null, x.text)
        : x.t === 'b'
          ? h('strong', null, mdSpans(x.text))
          : x.t === 'i'
            ? h('em', null, mdSpans(x.text))
            : h('a', { href: x.href, target: '_blank', rel: 'noopener noreferrer' }, x.text),
  )
}
function mdNodes(text) {
  return mdBlocks(text).map(mdNode)
}
function mdNode(b) {
  const cell = (tag, c, align) => h(tag, { css: align ? { 'text-align': align } : null }, mdSpans(c))
  if (b.type === 'code') return h('pre', { class: 'hv-code' }, h('code', null, b.text))
  if (b.type === 'h') return h('p', { class: 'hv-h' }, mdSpans(b.text))
  if (b.type === 'quote') return h('blockquote', null, mdSpans(b.text))
  if (b.type === 'list')
    return h(
      b.ordered ? 'ol' : 'ul',
      null,
      b.items.map((it) => h('li', null, mdSpans(it))),
    )
  if (b.type === 'hr') return h('hr', null)
  if (b.type === 'table')
    return h(
      'div',
      { class: 'hv-table' },
      h(
        'table',
        null,
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            b.head.map((c, k) => cell('th', c, b.align[k])),
          ),
        ),
        h(
          'tbody',
          null,
          b.rows.map((r) =>
            h(
              'tr',
              null,
              r.map((c, k) => cell('td', c, b.align[k])),
            ),
          ),
        ),
      ),
    )
  return h('p', null, mdSpans(b.text))
}
function messageBlock(m) {
  if (m.role === 'tools') {
    const names = [...new Set(m.tools)]
    const shown = names.slice(0, 6).join(', ') + (names.length > 6 ? ', …' : '')
    return h(
      'div',
      { class: 'hv-tools muted small' },
      icon('terminal'),
      h('span', null, t('hv.tools', { tools: shown })),
    )
  }
  const long = m.text.length > HIST_CLIP && !hv.open[m.n]
  const show = long ? m.text.slice(0, HIST_CLIP) + '…' : m.text
  return h(
    'div',
    { class: 'hv-msg hv-' + m.role },
    h(
      'div',
      { class: 'hv-who small' },
      h('b', null, m.role === 'user' ? t('hv.you') : t('hv.ai')),
      m.at ? h('span', { class: 'muted', title: fullWhen(m.at) }, whenText(m.at)) : null,
    ),
    m.role === 'user'
      ? h('div', { class: 'hv-text' }, show)
      : h('div', { class: 'hv-text hv-md' }, mdNodes(show)),
    long
      ? h(
          'button',
          {
            class: 'btn btn-sm btn-ghost hv-all',
            type: 'button',
            onclick: () => {
              hv.open[m.n] = true
              const box = dlg.el.querySelector('.hv-msgs')
              const top = box ? box.scrollTop : 0
              renderHistoryView()
              const again = dlg.el.querySelector('.hv-msgs')
              if (again) again.scrollTop = top
            },
          },
          t('hv.showAll'),
        )
      : null,
  )
}
// WHY: Each part is replaced on its own, so the side chat beside them keeps its focus and place.
function readerParts(title, family, body, foot) {
  const [head, conv, bar] = dialogFrame(title, family, body, foot)
  conv.classList.add('hv-conv')
  const next = { head, conv, bar }
  const was = hv.parts
  hv.parts = next
  if (was?.conv.isConnected) for (const k of Object.keys(next)) was[k].replaceWith(next[k])
  else setKids(dlg.el, [head, conv, bar, sc.cur?.els ? sc.cur.els.root : null])
}
function renderHistoryView() {
  const d = hv.data
  if (!d) {
    readerParts(
      hv.s.title || t('hist.untitled'),
      hv.s.family,
      hv.error
        ? errorNote(hv.error, () => {
            hv.error = null
            renderHistoryView()
            void readerLoad()
          })
        : h(
            'div',
            { class: 'hv-msgs', 'aria-busy': 'true', 'aria-label': t('sc.conv') },
            ['w50', 'w70', 'w70', 'w50'].map((w) => h('span', { class: 'sk sk-line ' + w })),
          ),
      [askHereButton()],
    )
    return
  }
  if (d.shown === undefined) d.shown = d.messages.length
  sideOfferOn()
  const s = d.session
  const msgs = foldToolCalls(d.messages)
  const earlier =
    d.before !== undefined
      ? h('button', { class: 'btn btn-sm hv-earlier', type: 'button' }, t('hv.earlier'))
      : null
  if (earlier) earlier.addEventListener('click', () => historyEarlier(earlier))
  const body = [
    h(
      'p',
      { class: 'muted small hv-meta' },
      dots([
        h('b', null, s.accountLabel),
        s.projectName ? h('span', { title: s.cwd || s.project }, s.projectName) : null,
        s.cwdGone ? t('hist.gone') : null,
        s.branch ? h('span', { class: 'mono' }, s.branch) : null,
        s.model ? h('span', { class: 'mono' }, s.model) : null,
        s.messages ? tn('hist.msgs', s.messages) : null,
        h('span', { title: fullWhen(s.updatedAt) }, whenText(s.updatedAt)),
      ]),
    ),
    h(
      'div',
      { class: 'hv-msgs', tabindex: '0', 'aria-label': t('hv.messages') },
      earlier || h('p', { class: 'muted small hv-start' }, t('hv.firstShown')),
      msgs.length ? msgs.map(messageBlock) : h('p', { class: 'muted' }, t('hv.empty')),
    ),
    h('p', { class: 'muted small' }, t('hv.readOnly')),
  ]
  const ai = h('button', { class: 'btn', type: 'button' }, icon('copy'), h('span', null, t('spage.copyAi')))
  ai.addEventListener('click', () => sessCopy(ai, s.reference, () => toast(t('spage.copiedToast'))))
  const isAgyChat = !BOOT.readOnly && s.family === 'agy'
  const cont = h(
    'button',
    {
      class: isAgyChat ? 'btn' : 'btn btn-primary',
      type: 'button',
      'data-tip': t(s.cwdGone ? 'hist.continueGoneTip' : 'hist.continueTip'),
    },
    icon('terminal'),
    h('span', null, t('hist.continue')),
  )
  cont.addEventListener('click', () => copyContinue(cont, s))
  const openChat = isAgyChat
    ? h(
        'button',
        { class: 'btn btn-primary', type: 'button', 'data-tip': t('hist.openChatTip') },
        icon('tabSessions'),
        h('span', null, t('hist.openChat')),
      )
    : null
  if (openChat) openChat.addEventListener('click', () => openHistoryIn(s, 'chat', openChat))
  readerParts(
    hv.s.title || s.title || t('hist.untitled'),
    s.family,
    body,
    [askHereButton(), ai, cont, openChat].filter(Boolean),
  )
}
function askHereButton() {
  return BOOT.readOnly
    ? null
    : h(
        'button',
        { class: 'btn hv-ask', type: 'button', onclick: openAskHere },
        icon('messages'),
        h('span', null, t('sc.ask')),
      )
}

// ---------- side chats (spec §3.64, ADR-0150) ----------
// Questions about a session, answered beside its conversation by another run while the session works on. WHY: several
// chats answer at once, so everything belongs to its tab, never to "the chat in front", and every way to ask (Enter,
// a retry, a follow-up) goes through sideAsk(). Nothing is asked of the server while no open chat is answering.
const SIDE_KEY = 'sideby.sidechats'
const SIDE_OPEN_KEY = 'sideby.sidechat.open'
const SIDE_SLOW_MS = 15000
const SIDE_GAP_MS = 120
const SIDE_MODELS_MS = 600000
const SIDE_OLD_MS = 600000
const sideKept = loadSideKept()
const sc = {
  cur: null,
  sessions: new Map(),
  // ADR-0161: by the service of the session asked about (sideCompany): what the user chose just now, until sideby has kept
  // it: `{ pin, read, kept, by }`, `pin: null` follows the session; `by`: the side chats it was chosen in. `whos` is by the session.
  mine: new Map(),
  whos: new Map(),
  kept: 0,
  // ADR-0161: small pictures of attached files, by the id of the file, each a promise.
  thumbs: new Map(),
  thumbing: Promise.resolve(),
  models: new Map(),
  asked: new Set(),
  ctl: null,
  timer: null,
  seq: 0,
}
function loadSideKept() {
  let raw = JSON.parse('{}')
  try {
    raw = JSON.parse(localStorage.getItem(SIDE_KEY) || '{}') || {}
  } catch {}
  const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
  return { tabs: plain(raw.tabs), seen: plain(raw.seen) }
}
function saveSideKept() {
  const last = (o, n) => Object.fromEntries(Object.entries(o).slice(-n))
  sideKept.tabs = last(sideKept.tabs, 60)
  sideKept.seen = last(sideKept.seen, 300)
  try {
    localStorage.setItem(SIDE_KEY, JSON.stringify(sideKept))
  } catch {}
}
function sideOf(s) {
  const key = s.account + '\n' + s.sessionId
  let ss = sc.sessions.get(key)
  if (!ss) {
    ss = { key, s, chats: [], tabs: [], front: null, loaded: false, error: null, els: null, n: 0 }
    Object.assign(ss, { closed: [], removed: [] })
    sc.sessions.set(key, ss)
  }
  ss.s = s
  return ss
}
function sideTab(ss, chat) {
  const tab = {
    ss,
    n: 'sc' + ++sc.seq,
    id: chat ? chat.id : null,
    title: chat ? chat.title : '',
    turns: chat ? chat.turns : [],
    cursor: '',
    low: 0,
    text: '',
    // ADR-0150, §3.64 item 19: what the question being typed quotes: `{ text, cut, range }`; `full`: one more did not fit.
    quotes: [],
    full: false,
    // ADR-0161: the files of the question being typed, see `sideFileOf`; `fileNote`: why the last one was not taken;
    // `shooting`: the user is selecting an area of the screen.
    files: [],
    fileNote: null,
    shooting: false,
    asking: null,
    // WHY: Moves on with everything this page does to the chat; an answer asked for at an earlier number is too old.
    rev: 0,
    stopping: '',
    strange: '',
    error: null,
    running: null,
    tried: false,
    stick: true,
    top: 0,
    els: null,
    // ADR-0156: the question that stood last when the user chose who answers: see `sideFailed`.
    chose: '',
    // ADR-0161: the turn that failed in the side chat this question comes from: who answered there is asked here too.
    stay: null,
    kept: chat?.kept || null,
    keptRev: chat?.keptRev ?? -1,
    // WHY: ADR-0155: the conclusion being written: `{ turns, put, text, rev, now, busy, error }`; `rev`: the kept one the user saw; `drop`: asked whether to delete it.
    keep: null,
    drop: false,
  }
  ss.tabs.push(tab)
  return tab
}
const sideLast = (tab) => tab.turns[tab.turns.length - 1]
const sideAnswering = (tab) => Boolean(tab.asking || sideLast(tab)?.status === 'answering')
function sideUnread(tab) {
  const last = sideLast(tab)
  return Boolean(last && last.status !== 'answering' && sideKept.seen[tab.id] !== last.id)
}
const sideShown = (tab) => Boolean(sc.cur && sc.cur === tab.ss && tab.ss.front === tab && tab.els)
function sideSee(tab) {
  // WHY: on a phone the way back hides the pane and leaves it drawn; an answer nobody could see stays new.
  if (!tab.id || !sideShown(tab) || !sideUnread(tab)) return
  if (document.visibilityState !== 'visible' || !tab.els.view.getClientRects().length) return
  delete sideKept.seen[tab.id]
  sideKept.seen[tab.id] = sideLast(tab).id
  saveSideKept()
}
function sideKeepTabs(ss) {
  delete sideKept.tabs[ss.key]
  sideKept.tabs[ss.key] = { open: ss.tabs.filter((x) => x.id).map((x) => x.id), front: ss.front?.id || '' }
  saveSideKept()
}
async function sideLoad(ss) {
  const kept = sideKept.tabs[ss.key]
  const n = ++ss.n
  const then = Object.fromEntries(ss.tabs.filter((x) => x.id && !x.asking).map((x) => [x.id, x.rev]))
  ss.error = null
  ss.closed = []
  try {
    const r = await api('/api/sidechat/list', {
      account: ss.s.account,
      sessionId: ss.s.sessionId,
      show: kept?.open || [],
    })
    const there = () => r.chats.filter((c) => !ss.removed.includes(c.id))
    // WHY: A kept tab the list leaves out was removed, or cannot be read just now; only the first is gone.
    const lost = (kept?.open || []).filter((id) => !r.chats.some((c) => c.id === id))
    const unread = (
      await Promise.all(
        lost.map((id) =>
          api('/api/sidechat/show', { chat: id }).then(
            (x) => ({ id, chat: x.chat, error: null }),
            (error) => (error.code === 'no-chat' ? null : { id, chat: null, error }),
          ),
        ),
      )
    ).filter(Boolean)
    if (n !== ss.n) return
    // WHY: ADR-0150: looked at only now: a chat can be removed while the list or a kept tab is still being read.
    const chats = there()
    const open = sideTabs(chats, kept?.open)
    const own = ss.chats.filter((c) => c.isNew && !chats.some((x) => x.id === c.id))
    ss.chats = own.concat(chats)
    const got = [...new Set(open.concat(unread.map((x) => x.id)))].filter((id) => !ss.removed.includes(id))
    const now = ss.tabs.filter((x) => x.id && !x.asking).map((x) => ({ id: x.id, rev: x.rev }))
    const asking = ss.tabs.filter((x) => x.id && x.asking).map((x) => x.id)
    const m = sideMerge(now, then, got, ss.closed.concat(asking))
    const left = ss.tabs.filter((x) => m.drop.includes(x.id))
    ss.tabs = ss.tabs.filter((x) => !left.includes(x))
    left.forEach(sideRescue)
    for (const id of m.take.concat(m.add)) {
      const x = unread.find((y) => y.id === id)
      const chat = x ? x.chat : r.open.find((c) => c.id === id)
      const error = x?.error
      if (!chat && !error) continue
      const tab = ss.tabs.find((x) => x.id === id) || sideTab(ss, chat)
      tab.id = id
      if (chat) sideTake(tab, chat)
      tab.error = error ? { error, question: '' } : null
    }
    if (!ss.loaded)
      ss.front = ss.tabs.find((x) => x.id && x.id === kept?.front) || ss.front || ss.tabs[0] || null
    ss.loaded = true
  } catch (e) {
    if (n !== ss.n) return
    ss.error = e
  }
  if (!ss.tabs.length && !ss.error) sideTab(ss, null)
  if (!ss.tabs.includes(ss.front)) ss.front = ss.tabs[ss.tabs.length - 1] || null
  if (sc.cur !== ss) return
  sideRender()
  sideRewait()
}
function sideTake(tab, chat) {
  tab.rev++
  tab.title = chat.title
  tab.turns = chat.turns
  sideKeptTake(tab, chat)
  tab.cursor = ''
  tab.low = 0
  if (tab.stopping !== sideLast(tab)?.id || !sideAnswering(tab)) tab.stopping = ''
}
// ADR-0155: every answer that brings a side chat goes through here, so none brings back an older conclusion.
function sideKeptTake(tab, chat) {
  Object.assign(tab, keptNewer(tab, chat))
  const row = tab.ss.chats.find((c) => c.id === tab.id)
  if (row) Object.assign(row, keptNewer(row, chat))
}
async function sideKeptRead(tab) {
  const r = await api('/api/sidechat/show', { chat: tab.id, brief: true })
  sideKeptTake(tab, r.chat)
}
async function sideReload(tab, keep = null) {
  const rev = ++tab.rev
  const late = () => tab.rev !== rev || !tab.ss.tabs.includes(tab)
  try {
    const r = await api('/api/sidechat/show', { chat: tab.id })
    if (late()) return
    sideTake(tab, r.chat)
    tab.error = keep
  } catch (e) {
    if (late()) return
    if (e.code === 'no-chat') return sideGone(tab)
    tab.error = { error: e, question: '' }
  }
  sideDraw(tab)
  sideRewait()
}
// WHY: ADR-0150: whatever was asked about this chat before it was removed must not bring it back.
function sideForget(ss, id) {
  ss.removed.push(id)
  ss.chats = ss.chats.filter((x) => x.id !== id)
  if (ss.want === id) ss.want = ''
}
// WHY: §3.64 item 19: what was typed for a side chat that is gone is still the user's, and belongs to no other one.
function sideRescue(tab) {
  const { ss, asking } = tab
  const { text, quotes, files } = sideBoxWith(tab, asking && (asking.typed || sideDraftOf(asking)))
  if (!text.trim() && !quotes.length && !files.length) return
  const to = sideTab(ss, null)
  sideType(to, text, quotes, files)
  sideHeir(tab, to)
  tab.files = []
  if (ss.front === tab) ss.front = to
}
function sideGone(tab) {
  if (!tab.ss.tabs.includes(tab)) return
  toast(t('sc.gone'), { kind: 'info', key: 'sc-gone' })
  sideForget(tab.ss, tab.id)
  sideRescue(tab)
  sideDrop(tab)
}

// WHY: what is quoted is not a question by itself.
const sideAskTyped = (tab) =>
  tab.text.trim() && !sideHeld(tab) ? sideAsk(tab, tab.text, sideQuotesOf(tab), tab.files) : undefined
// WHY: ADR-0150: a question and what it quotes go side by side all the way, so words that look like a quote stay words.
async function sideAsk(tab, question, quotes = [], attached = []) {
  const q = question.trim()
  // WHY: ADR-0161: the area being selected belongs to what stands in the box; nothing goes before it is there.
  if (!q || sideAnswering(tab) || tab.shooting) return
  const files = attached.map((x) => sideFileOf(x, tab.id))
  const typed = sideInBox(tab, { question: q, quotes, files })
    ? { text: tab.text, quotes: tab.quotes, files: tab.files }
    : null
  const shown = sideShownChoice(tab)
  const tried = tab.tried
  const mine = {
    id: 'asking',
    question: q,
    quotes,
    files,
    typed,
    askedAt: new Date().toISOString(),
    status: 'answering',
    answer: '',
    sent: false,
    stop: false,
  }
  tab.asking = mine
  tab.rev++
  tab.error = null
  tab.running = null
  tab.tried = false
  tab.stick = true
  if (typed) sideType(tab, '', [], [])
  sideDraw(tab)
  const back = (error) => {
    tab.asking = null
    tab.stopping = ''
    tab.error = error && { error, question: q, quotes, files }
    if (typed) sideBack(tab, typed)
  }
  // WHY: ADR-0150: what goes is what stood on the screen at the click, so that must be true now: when it could not be read
  // it is read first, and when that fails, or says something else, nothing goes. Also after a sign-in, or with nobody
  // to answer: what was read before that is old. The core looks once more, by `expect`.
  let c = shown
  // ADR-0161: a choice made just now is kept first, so that what goes is what sideby holds too.
  let looked = false
  for (let x = sideMine(tab.ss); x; x = sideMine(tab.ss)) {
    looked = true
    await x.kept
    if (tab.asking !== mine) return
  }
  const w = sideWho(tab.ss)
  if ((w.error || tried || !shown) && !w.loading) sideWho(tab.ss, true)
  if (w.loading) {
    looked = true
    await w.loading
    if (tab.asking !== mine) return
  }
  if (looked) {
    c = w.error ? null : sideChoice(tab)
    if (c && !sideSame(shown, c)) {
      back(failure('', false, false, 0, 'who-changed'))
      return sideDraw(tab)
    }
  }
  if (!c) {
    const none = w.error || (w.data?.accounts.some((x) => x.canAnswer) ? null : w.data?.reason)
    back(none || null)
    sideDraw(tab)
    if (!none && sideShown(tab)) sideWhoOpen(tab)
    return
  }
  mine.sent = true
  let turn = ''
  let missed = false
  const at = tab.id ? { chat: tab.id } : { session: tab.ss.s.sessionId, sessionAccount: tab.ss.s.account }
  try {
    const r = await api(
      '/api/sidechat/ask',
      Object.assign(
        { question: q },
        quotes.length ? { quotes } : {},
        files.length ? { files: files.map(({ id, name }) => ({ id, name })) } : {},
        at,
        sideSent(c),
      ),
    )
    turn = r.turn.id
    const { ss } = tab
    const { twin, ...j } = sideJoin(ss.tabs, tab, r.chat.id, Object.assign({}, r.turn, { answer: '' }))
    ss.tabs = j.tabs
    Object.assign(tab, {
      id: r.chat.id,
      title: r.chat.title,
      turns: j.turns,
      cursor: j.cursor,
      low: 0,
      stay: null,
    })
    if (twin) Object.assign(tab, keptNewer(tab, twin))
    sideKeptTake(tab, r.chat)
    missed = r.chat.questions > tab.turns.length
    tab.els?.turns.rename('asking', r.turn.id)
    tab.asking = null
    if (twin && ss.tabs.includes(tab)) {
      if (!tab.text && !tab.quotes.length && !tab.files.length)
        sideType(tab, twin.text, twin.quotes, twin.files)
      if (ss.front === twin) {
        ss.front = tab
        if (sc.cur === ss) sideFront(tab)
      }
    }
    // WHY: ADR-0150: the list brought this chat and it was removed there before its first question was answered for.
    if (ss.removed.includes(r.chat.id)) {
      sideBack(tab, typed || sideDraftOf({ question: q, quotes, files }))
      sideRescue(tab)
      sideDrop(tab)
    }
    if (ss.tabs.includes(tab)) sideKeepTabs(ss)
    else sidePut(tab)
    readerRefresh(tab.ss)
    // WHY: ADR-0156: the whole conversation could be read when this was shown, and no more when it was asked.
    if (r.turn.read && r.turn.read !== c.read) sideWho(tab.ss, true)
  } catch (e) {
    back(e.choice ? failure('', false, false, 0, 'who-changed') : sideTooBig(e, 'too-long'))
    if (e.code === 'no-chat' && tab.id) {
      sideBack(tab, sideDraftOf({ question: q, quotes, files }))
      return sideGone(tab)
    }
    if (e.code === 'too-many') sideRunning(tab)
    // WHY: Asked from somewhere else meanwhile: that question comes on the screen, with its Stop.
    if (e.code === 'busy' && tab.id) return void sideReload(tab, tab.error)
    if (SIDE_WHO_CODES.includes(e.code)) sideWho(tab.ss, true)
  }
  tab.rev++
  // WHY: ADR-0150: Stop was pressed while the question was on its way: now it has a name to be stopped by. The chat may
  // have gone on to another one by then, which nobody asked to stop.
  if (tab.stopping === 'asking') {
    tab.stopping = ''
    if (mine.stop && sideLast(tab)?.id === turn && sideAnswering(tab)) void sideStop(tab)
  }
  sideDraw(tab)
  sideRewait()
  // WHY: ADR-0150: another question of this chat was answered elsewhere while this one was on its way.
  if (missed && tab.ss.tabs.includes(tab)) void sideReload(tab)
}
// WHY: ADR-0150: not sent yet, so nothing is stopped: the question goes back where it was typed.
function sideUnask(tab) {
  const { typed, question, quotes, files } = tab.asking
  tab.asking = null
  tab.rev++
  sideBack(tab, typed || sideDraftOf({ question, quotes, files }))
}
const SIDE_WHO_CODES = [
  'quota-reached',
  'login-needed',
  'cannot-answer',
  'disabled',
  'no-accounts',
  'none-signed-in',
  'all-full',
]
async function sideRunning(tab) {
  const error = tab.error
  const r = await api('/api/sidechat/running', {}).catch(() => null)
  if (tab.error !== error || !r) return
  tab.running = r.running
  sideDraw(tab)
}
async function sideEnd(tab, x, btn) {
  btn.disabled = true
  try {
    const r = await api('/api/sidechat/stop', { chat: x.chat, turn: x.turn })
    // WHY: ADR-0150: that question had ended already; another one of the chat goes on, so the list is read again.
    if (!r.stopped) return void sideRunning(tab)
  } catch (e) {
    toast(e.message, { kind: 'fail' })
  }
  if (tab.running) tab.running = tab.running.filter((y) => y !== x)
  sideDraw(tab)
}
async function sideStop(tab) {
  if (tab.asking) {
    if (!tab.asking.sent) sideUnask(tab)
    else {
      tab.asking.stop = true
      tab.stopping = 'asking'
    }
    return sideDraw(tab)
  }
  const turn = sideLast(tab)?.id
  if (!tab.id || !turn || tab.stopping === turn) return
  tab.stopping = turn
  sideDraw(tab)
  const over = () => {
    if (tab.stopping === turn) tab.stopping = ''
  }
  const { rev } = tab
  try {
    const r = await api('/api/sidechat/stop', { chat: tab.id, turn })
    if (r.stopped) return
    over()
    // WHY: ADR-0150: nothing was stopped: what was shown is not being answered any more, and this is the chat as it is.
    if (tab.rev === rev && tab.ss.tabs.includes(tab)) {
      sideTake(tab, r.chat)
      sideRewait()
    }
  } catch (e) {
    toast(e.message, { kind: 'fail' })
    over()
  }
  sideDraw(tab)
}
function sideRest() {
  if (sc.ctl) sc.ctl.abort()
  sc.ctl = null
  clearTimeout(sc.timer)
}
function sideRewait() {
  sideRest()
  void sideWait()
}
// WHY: One held request for every open chat that is answering: a browser gives a site only a few connections. Not through
// api(): a request this page stops is not a lost connection.
async function sideWait() {
  if (sc.ctl || !sc.cur || conn.lost || document.visibilityState !== 'visible') return
  const want = sc.cur.tabs.filter(
    (x) => x.id && (!x.error || x.error.question) && sideLast(x)?.status === 'answering',
  )
  if (!want.length) return
  const ctl = new AbortController()
  sc.ctl = ctl
  const held = want.map((x) => ({ id: x.id, tab: x, rev: x.rev, cursor: x.cursor }))
  let data = null
  let gap = SIDE_GAP_MS
  try {
    const res = await fetch(BOOT.basePath + '/api/sidechat/wait', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', 'x-sideby-token': token },
      body: JSON.stringify({ chats: Object.fromEntries(want.map((x) => [x.id, x.cursor])) }),
      signal: ctl.signal,
    })
    if (res.ok) data = await res.json()
    else {
      gap = 2000
      if (res.status === 403) await refreshToken()
    }
  } catch {
    if (ctl.signal.aborted) return
    connectionLost()
  }
  if (sc.ctl !== ctl) return
  sc.ctl = null
  for (const p of data?.pieces || []) {
    const x = held.find((y) => y.id === p.chat)
    if (x && x.tab.rev === x.rev && x.tab.cursor === x.cursor && x.tab.ss.tabs.includes(x.tab))
      sidePiece(x.tab, p)
  }
  sc.timer = setTimeout(sideWait, gap)
}
function sidePiece(tab, p) {
  if (p.gone) return sideGone(tab)
  if (p.problem) {
    tab.error = { error: p.problem, question: '' }
    sideDraw(tab)
    return
  }
  const turn = sideLast(tab)
  if (!turn || turn.id !== p.turn) {
    // WHY: Read again once. If the chat still does not hold the turn that is being written, asking on would never end.
    if (tab.strange === p.turn) {
      tab.error = { error: failure(t('sc.err.unreadable'), true, false, 0, 'unreadable'), question: '' }
      sideDraw(tab)
      return
    }
    tab.strange = p.turn
    void sideReload(tab)
    return
  }
  tab.strange = ''
  const r = applySideProgress(turn.answer || '', p.at, p.text)
  tab.cursor = r.missed ? '' : p.cursor
  if (r.missed) return
  turn.answer = r.answer
  tab.low = Math.min(tab.low, p.at)
  if (p.end) {
    Object.assign(turn, p.end)
    tab.rev++
    tab.stopping = ''
    if (tab.error?.error.code === 'busy') tab.error = null
    // WHY: ADR-0156: a fork that failed is not tried again, which the other side chats of this session must show too.
    if (p.end.error?.choice || p.end.error?.code === 'whole-failed') sideWho(tab.ss, true)
    if (sideShown(tab)) tab.els.said.textContent = t(turn.status === 'done' ? 'sc.ready' : 'sc.failed')
  }
  sideDraw(tab)
}

// ADR-0155: what a session should know. The user saves it here and gives the session one line; sideby sends nothing.
const sideDone = (tab) => tab.turns.filter((x) => x.status === 'done' && x.answer.trim())
// WHY: ADR-0155: the field the user edits is the one draft and the one text that is saved. While it is open another
// answer is added to what stands in it, and the same one changes nothing.
function sideGive(tab, turn = null) {
  if (tab.keep?.busy) return
  const open = tab.keep || (tab.kept && !tab.kept.taken ? tab.kept : null)
  const draft = open || { text: '', turns: [] }
  const ids = !turn || draft.turns.includes(turn.id) ? draft.turns : draft.turns.concat(turn.id)
  if (turn || !tab.keep) {
    const next = turn ? keptPick(draft, tab.turns, ids) : { text: tab.kept.text, turns: tab.kept.turns }
    tab.keep = Object.assign(tab.keep || { rev: tab.keptRev, now: '', busy: false, error: null }, next)
  }
  tab.drop = false
  sideDraw(tab)
  tab.els.give.querySelector('textarea')?.focus()
}
async function sideKeep(tab, clear = false) {
  const mine = tab.keep
  if (mine) Object.assign(mine, { busy: true, error: null })
  sideDraw(tab)
  try {
    const r = await api(
      '/api/sidechat/keep',
      clear
        ? { chat: tab.id, clear, rev: tab.dropRev }
        : { chat: tab.id, text: mine.text, turns: mine.turns, rev: mine.rev },
    )
    sideKeptTake(tab, r.chat)
    if (tab.keep !== mine) return sideDraw(tab)
    tab.keep = null
    tab.drop = false
    if (tab.els) tab.els.said.textContent = clear ? '' : t('sc.giveSaved')
  } catch (e) {
    let error = sideTooBig(e, 'kept-too-long')
    if (e.code === 'kept-changed') {
      // WHY: ADR-0155: the user may replace it only after it stands on the screen; unread, the next try is refused too.
      await sideKeptRead(tab).then(
        () => mine && Object.assign(mine, { rev: tab.keptRev, now: tab.kept?.text || '' }),
        (x) => (error = x),
      )
      if (clear) tab.drop = false
    }
    if (error.code === 'no-chat') return sideGone(tab)
    if (tab.keep !== mine) return
    if (mine) Object.assign(mine, { busy: false, error })
    else toast(error.code === 'kept-changed' ? t('sc.giveChanged') : error.message, { kind: 'fail' })
  }
  sideDraw(tab)
}
// WHY: ADR-0155: nothing tells the page that a session took it, and the terminal may stand beside this page: one small
// read when the sessions are read anyway, and every 5 seconds while a conclusion waits there.
const SIDE_KEPT_MS = 5000
async function sideKeptLook() {
  sc.kept = Date.now()
  const tab = sc.cur?.front
  const was = tab?.kept
  if (!was || was.taken || tab.keep) return
  const rev = tab.keptRev
  await sideKeptRead(tab).catch(() => {})
  if (tab.keptRev !== rev) sideDraw(tab)
}
const sideGiveLine = (tab) => t('sc.giveLine', { cmd: 'sideby sidechat take ' + tab.id })
function sideTakenLine(tab) {
  const by = tab.kept.taken
  const at = whenText(by.at)
  if (by.sessionId === tab.ss.s.sessionId) return t('sc.giveTaken', { when: at })
  return by.accountLabel
    ? t('sc.giveTakenBy', { who: by.accountLabel, when: at })
    : t('sc.giveTakenAny', { when: at })
}
// WHY: the box changes its height while an answer stands above it, so the change is one short move, which starts where
// the last one stood. `card`: the box holds one card, which is what moves, so no bare band opens under it; with
// `empties`, what the box held stays until it has closed, since an empty box takes no room at all.
function sideFold(el, draw, card = null) {
  const empties = Boolean(card?.empties)
  if (empties && el._closing) return
  const from = REDUCED ? 0 : el.getBoundingClientRect().height
  if (el._move) el._move.cancel()
  el._closing = false
  el.inert = false
  const size = (n) => ({ height: n + 'px', overflow: 'clip' })
  if (empties && from) {
    const move = el.animate([size(from), { ...size(0), opacity: 0 }], {
      duration: 160,
      easing: 'ease-out',
      fill: 'forwards',
    })
    el._move = move
    el._closing = true
    el.inert = true
    // WHY: what the box shows is on its way out, so the same content asked for again meanwhile is drawn again.
    el._drawn = null
    const end = () => {
      if (el._move !== move) return
      el._closing = false
      draw()
      move.cancel()
      el.inert = false
    }
    move.finished.then(end, () => {})
    return
  }
  draw()
  const to = REDUCED ? 0 : el.getBoundingClientRect().height
  if (from === to) return
  const one = card && from && to ? el.firstElementChild : null
  const under = one ? to - one.getBoundingClientRect().height : 0
  el._move = (one || el).animate([size(from - under), size(to - under)], {
    duration: 160,
    easing: 'ease-out',
  })
}
// WHY: where the focus goes when the button it stood on is not there after its press.
const SIDE_GIVE_NEXT = {
  'sc-give-save': 'sc-give-copy',
  'sc-give-drop': 'sc-give-no',
  'sc-give-no': 'sc-give-drop',
  'sc-give-yes': 'sc-give-drop',
}
function sideDrawGive(tab) {
  const el = tab.els.give
  const { keep, kept } = tab
  const done = sideDone(tab).map((x) => x.id)
  const key = [lang, kept, keep && [keep.turns, keep.busy, keep.error?.message, keep.now, done], tab.drop]
  const text = JSON.stringify(key)
  const area = keep && el.querySelector('textarea')
  if (el._drawn === text) {
    if (area && area.value !== keep.text) area.value = keep.text
    return
  }
  const at = area === document.activeElement && area ? [area.selectionStart, area.selectionEnd] : null
  const active = document.activeElement
  // WHY: a button that goes grey while its request runs gives the focus up; it comes back to what stands there after.
  const lost = active === document.body ? el._lost : null
  const held = active && el.contains(active) ? active.getAttribute('data-key') : lost
  const empties = !keep && !kept
  el._lost = null
  sideFold(el, () => drawIf(el, text, () => (keep ? sideGiveEdit(tab) : kept ? sideGiveKept(tab) : [])), {
    empties,
  })
  if (empties) {
    // WHY: never the question field: a second Enter after the one on Delete would ask what stands there.
    const gives = tab.els.view.querySelectorAll('[data-key^="sc-give-turn-"]')
    if (held && gives.length) gives[gives.length - 1].focus()
    return
  }
  const again = at && el.querySelector('textarea')
  if (again) {
    again.focus()
    again.setSelectionRange(at[0], at[1])
    return
  }
  const find = (key) => (key ? el.querySelector('[data-key="' + key + '"]:not(:disabled)') : null)
  const back = find(held) || find(SIDE_GIVE_NEXT[held])
  if (back) back.focus()
  else if (keep?.busy) el._lost = held
}
function sideGiveEdit(tab) {
  const { keep } = tab
  const all = sideDone(tab)
  const area = h('textarea', {
    class: 'sc-give-text',
    rows: '5',
    'aria-label': t('sc.giveText'),
    'aria-describedby': 'sc-give-hint',
    disabled: keep.busy,
  })
  area.value = keep.text
  const save = h(
    'button',
    {
      class: 'btn btn-sm btn-primary',
      type: 'button',
      'data-key': 'sc-give-save',
      disabled: keep.busy || !keep.text.trim(),
    },
    t('sc.giveSave'),
  )
  save.addEventListener('click', () => {
    keep.text = area.value
    void sideKeep(tab)
  })
  const hint = h('p', { class: 'small muted', id: 'sc-give-hint' })
  // WHY: ADR-0155: once the words are the user's, a tick says only where the conclusion came from.
  const say = () => {
    const theirs = all.length > 1 && (keep.edited || keptEdited(keep.text, tab.turns, keep.turns))
    hint.textContent = t(theirs ? 'sc.giveYours' : 'sc.giveHint')
  }
  say()
  area.addEventListener('input', () => {
    keep.text = area.value
    save.disabled = !area.value.trim()
    say()
  })
  const pick = (x) => {
    const on = keep.turns.includes(x.id)
    const box = h('input', { type: 'checkbox', disabled: keep.busy, 'data-key': 'sc-give-' + x.id })
    box.checked = on
    box.addEventListener('change', () => {
      const next = tab.turns.map((y) => y.id).filter((id) => (id === x.id ? !on : keep.turns.includes(id)))
      Object.assign(keep, keptPick(keep, tab.turns, next))
      sideDraw(tab)
    })
    return h(
      'label',
      { class: 'sc-give-pick', title: x.question.trim() },
      box,
      h('span', { class: 'sc-tab-t' }, x.question.trim()),
    )
  }
  return [
    h(
      'div',
      { class: 'sc-give' },
      h('b', null, t('sc.giveTitle')),
      all.length > 1
        ? h('div', { class: 'sc-give-picks', role: 'group', 'aria-label': t('sc.givePick') }, all.map(pick))
        : null,
      area,
      hint,
      keep.error
        ? h(
            'div',
            { class: 'note note-warn sc-why', role: 'alert' },
            sideWhy(tab, keep.error, null),
            keep.now ? h('div', { class: 'sc-quoted', title: keep.now }, keep.now) : null,
          )
        : null,
      h(
        'span',
        { class: 'sc-acts' },
        save,
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            disabled: keep.busy,
            onclick: () => {
              tab.keep = null
              sideDraw(tab)
              tab.els.input.focus()
            },
          },
          t('btn.cancel'),
        ),
      ),
    ),
  ]
}
function sideGiveKept(tab) {
  const { taken } = tab.kept
  const small = (key, label, run, cls = '') =>
    h('button', { class: 'btn btn-sm' + cls, type: 'button', 'data-key': 'sc-' + key, onclick: run }, label)
  const ask = (drop) => () => {
    tab.drop = drop
    // WHY: ADR-0155: a yes deletes the conclusion this question was asked about, never one that came while it waited.
    tab.dropRev = tab.keptRev
    sideDraw(tab)
  }
  const edit = small('give-edit', t('sc.giveEdit'), () => sideGive(tab), ' btn-ghost')
  const drop = small('give-drop', t('sc.giveDrop'), ask(true), ' btn-ghost')
  if (tab.drop)
    return [
      h(
        'div',
        { class: 'sc-give' },
        h('span', null, t('sc.giveDropAsk')),
        h(
          'span',
          { class: 'sc-acts' },
          small('give-yes', t('sc.giveDrop'), () => sideKeep(tab, true), ' btn-danger'),
          small('give-no', t('btn.cancel'), ask(false)),
        ),
      ),
    ]
  if (taken)
    return [
      h(
        'div',
        { class: 'sc-give is-taken' },
        h('span', { class: 'sc-give-said', title: fullWhen(taken.at) }, icon('check'), sideTakenLine(tab)),
        h('span', { class: 'sc-acts' }, edit, drop),
      ),
    ]
  const line = sideGiveLine(tab)
  const face = (ic) => [icon(ic), h('span', null, t('sc.giveCopy'))]
  const copy = h(
    'button',
    { class: 'btn btn-sm btn-primary', type: 'button', 'data-key': 'sc-give-copy' },
    face('copy'),
  )
  copy.addEventListener('click', () =>
    sessCopy(copy, line, () => {
      setKids(copy, face('check'))
      setTimeout(() => setKids(copy, face('copy')), 1600)
    }),
  )
  return [
    h(
      'div',
      { class: 'sc-give' },
      h('span', null, t('sc.giveSaved')),
      h('code', { class: 'sc-give-line' }, line),
      h('span', { class: 'sc-acts' }, copy, edit, drop),
    ),
  ]
}

// WHY: Built once per opening and kept: the answer grows inside it and the box a user types in is never made again.
function sideBuild(ss) {
  const tabs = h('div', { class: 'sc-tabs', role: 'tablist', 'aria-label': t('sc.past') })
  tabs.addEventListener('keydown', (e) => {
    const i = ss.tabs.indexOf(ss.front) + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0)
    if ((e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') || !ss.tabs[i]) return
    e.preventDefault()
    ss.want = ''
    sideFront(ss.tabs[i])
    tabs.querySelector('[aria-selected="true"]')?.focus()
  })
  const add = h(
    'button',
    {
      class: 'icon-btn',
      type: 'button',
      'aria-label': t('sc.new'),
      'data-tip': t('sc.new'),
      onclick: () => sideNew(ss),
    },
    icon('plus'),
  )
  const past = h(
    'button',
    {
      class: 'icon-btn',
      type: 'button',
      'aria-label': t('sc.past'),
      'data-tip': t('sc.past'),
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
    },
    icon('clock'),
  )
  past.addEventListener('click', () => {
    ss.removing = ''
    ss.leaving = null
    openPopover(past, 'sc-past', t('sc.past'), () => sidePast(ss), 'end')
  })
  const back = h(
    'button',
    {
      class: 'icon-btn sc-back',
      type: 'button',
      'aria-label': t('sc.back'),
      onclick: () => {
        dlg.el.classList.remove('side-on')
        dlg.el.querySelector('.hv-ask')?.focus()
      },
    },
    icon('chevron'),
  )
  const body = h('div', { class: 'sc-body' })
  sideDropsOn()
  ss.els = {
    root: h(
      'section',
      { class: 'sc', 'aria-label': t('sc.title') },
      h('div', { class: 'sc-head' }, back, h('h3', null, t('sc.title')), add, past),
      tabs,
      body,
      h('div', { class: 'sc-drop', 'aria-hidden': 'true' }, icon('image'), h('span', null, t('sc.drop'))),
    ),
    tabs,
    past,
    body,
  }
  for (const x of ss.tabs) x.els = null
}
function sideRender() {
  const ss = sc.cur
  if (!ss?.els) return
  if (ss.error && !ss.tabs.length) {
    setKids(ss.els.body, [
      h(
        'div',
        { class: 'sc-pad' },
        errorNote(ss.error, () => sideLoad(ss)),
      ),
    ])
    return
  }
  if (!ss.loaded) {
    setKids(ss.els.body, [
      h(
        'div',
        { class: 'sc-pad', 'aria-busy': 'true' },
        h('span', { class: 'sk sk-line w70' }),
        h('span', { class: 'sk sk-line w50' }),
      ),
    ])
    return
  }
  if (!ss.front) return
  sideFront(ss.front)
  const { quote } = ss
  ss.quote = null
  if (quote) sideQuoteIn(ss, quote)
}
function sideStrip(ss) {
  if (!ss.els) return
  const state = (x) =>
    sideAnswering(x) ? 'busy' : sideLast(x)?.status === 'failed' ? 'failed' : sideUnread(x) ? 'new' : ''
  const named = ss.tabs.map((x) => x.title || x.asking?.question.trim() || t('sc.newTab'))
  const numbers = sideNumbers(named)
  drawIf(
    ss.els.tabs,
    JSON.stringify([lang, ss.front?.n, ss.tabs.map((x, i) => [x.n, named[i], numbers[i], state(x)])]),
    () =>
      ss.tabs.map((x, i) => {
        const title = named[i] + (numbers[i] ? ' · ' + numbers[i] : '')
        const on = x === ss.front
        const st = state(x)
        const say = st ? t({ busy: 'sc.answering', failed: 'sc.failed', new: 'sc.ready' }[st]) : ''
        return h(
          'div',
          { class: 'sc-tab' + (on ? ' is-on' : ''), 'data-enter': x.n },
          h(
            'button',
            {
              type: 'button',
              role: 'tab',
              class: 'sc-tab-go',
              'aria-selected': String(on),
              tabindex: on ? '0' : '-1',
              'data-key': 'sc-tab-' + x.n,
              title,
              'aria-label': say ? title + ', ' + say : title,
              onclick: () => {
                ss.want = ''
                sideFront(x)
              },
            },
            st === 'busy'
              ? spinner()
              : st
                ? h('span', { class: 'sc-dot' + (st === 'failed' ? ' is-failed' : ''), 'data-tip': say })
                : null,
            h('span', { class: 'sc-tab-t' }, named[i]),
            numbers[i] ? h('span', { class: 'sc-tab-n' }, '· ' + numbers[i]) : null,
          ),
          ss.tabs.length > 1 || x.id
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'icon-btn sc-x',
                  'data-key': 'sc-x-' + x.n,
                  'aria-label': t('sc.closeTab', { title }),
                  onclick: () => sideDrop(x),
                },
                icon('x'),
              )
            : null,
        )
      }),
  )
  const on = ss.els.tabs.querySelector('.is-on')
  const shown = ss.front?.n + ' ' + on?.offsetWidth
  if (on && ss.shownTab !== shown) {
    ss.shownTab = shown
    on.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
}
function sideFront(tab) {
  const ss = tab.ss
  const was = ss.front
  if (was !== tab && menu.kind === 'sc-who') closeMenu()
  ss.front = tab
  if (was && was !== tab && was.els) was.top = was.els.log.scrollTop
  if (!tab.els) sideView(tab)
  if (tab.els.view.parentNode !== ss.els.body) setKids(ss.els.body, [tab.els.view])
  sideDraw(tab)
  tab.els.log.scrollTop = tab.stick ? tab.els.log.scrollHeight : tab.top
  sideKeepTabs(ss)
}
function sideNew(ss) {
  ss.want = ''
  // WHY: Only a tab with nothing in it is used again: words typed and not sent yet are the user's.
  const tab =
    ss.tabs.find(
      (x) => !x.id && !x.asking && !x.text.trim() && !x.quotes.length && !x.files.length && !x.shooting,
    ) || sideTab(ss, null)
  tab.stay = null
  sideFront(tab)
  tab.els.input.focus()
  return tab
}
function sidePut(tab) {
  const { ss } = tab
  if (!tab.id || ss.removed.includes(tab.id) || ss.chats.some((c) => c.id === tab.id)) return
  const updatedAt = sideLast(tab)?.askedAt
  const { id, title, kept, keptRev } = tab
  ss.chats.unshift({ id, title, kept, keptRev, questions: tab.turns.length, updatedAt, isNew: true })
}
// WHY: The chat stays; only its tab goes. An answer still being written goes on.
function sideDrop(tab) {
  const ss = tab.ss
  const i = ss.tabs.indexOf(tab)
  if (i < 0) return
  if (tab.asking && !tab.asking.sent) sideUnask(tab)
  ss.tabs.splice(i, 1)
  for (const f of tab.files) sideFileGone(f)
  tab.files = []
  if (tab.id) ss.closed.push(tab.id)
  sidePut(tab)
  if (!ss.tabs.length) sideTab(ss, null)
  if (ss.front === tab) ss.front = ss.tabs[Math.min(i, ss.tabs.length - 1)]
  if (sc.cur === ss) {
    sideFront(ss.front)
    ss.els.tabs.querySelector('[aria-selected="true"]')?.focus()
  }
  sideRewait()
}
// WHY: a row that asks or stops asking is made again, and changes its height in one short move.
function sidePastDraw(id) {
  if (!menu.el || menu.kind !== 'sc-past') return
  const row = () =>
    menu.el.querySelector('[data-key="sc-rm-' + CSS.escape(id) + '"]')?.closest('.sc-past-row')
  const from = REDUCED ? 0 : row()?.getBoundingClientRect().height
  refreshPopover('sc-past')
  const now = row()
  const to = now?.getBoundingClientRect().height
  if (!from || !to || from === to) return
  const size = (n) => ({ height: n + 'px', overflow: 'clip' })
  now.animate([size(from), size(to)], { duration: 160, easing: 'ease-out' })
}
// WHY: a removed side chat folds away in its place: its row stays as it stood, takes no clicks and leaves by itself.
// `had`: its Delete button had the focus at the click, and has lost it to the page since, being disabled.
function sidePastLeave(ss, asked, had) {
  if (!menu.el || menu.kind !== 'sc-past') return
  const row = asked.closest('.sc-past-row')
  const rows = [...menu.el.querySelectorAll('.sc-past-row')]
  const place = rows.indexOf(row)
  const active = document.activeElement
  // WHY: the answer may come late: a focus the user has moved to another row since stays where it is.
  const held = row.contains(active) || (had && active === document.body)
  if (place >= 0 && !REDUCED) {
    const trip = { row, place }
    ss.leaving = trip
    row.style.minHeight = '0'
    void uaShrink(row).then(() => {
      if (ss.leaving !== trip) return
      ss.leaving = null
      // WHY: the last row leaves the box of the rows behind, which a list without rows does not have.
      const box = menu.kind === 'sc-past' && menu.el?.querySelector('.sc-past')
      if (box && !box.children.length) refreshPopover('sc-past')
    })
  }
  refreshPopover('sc-past')
  // WHY: the last row takes the box of the rows with it, so the gap above that box closes in the same move.
  const box = ss.leaving?.row === row ? row.parentNode : null
  if (box?.children.length === 1)
    box.animate([{ marginTop: '0px' }, { marginTop: '-' + getComputedStyle(menu.el).rowGap }], {
      duration: 160,
      easing: EASE,
      fill: 'forwards',
    })
  if (!held || place < 0) return
  const left = [...menu.el.querySelectorAll('.sc-past-row')].filter((x) => x !== row)
  const near = left[place] || left[place - 1]
  ;(near?.querySelector('.sc-past-go') || menu.anchor).focus()
}
function sidePast(ss) {
  const kids = sidePastRows(ss)
  const ghost = ss.leaving && folding.has(ss.leaving.row) ? ss.leaving : null
  if (!ghost) return kids
  const box = kids[1] || h('div', { class: 'sc-past' })
  box.insertBefore(ghost.row, box.children[ghost.place] || null)
  return [kids[0], box]
}
function sidePastRows(ss) {
  const list = ss.chats.filter((c) => !ss.tabs.some((x) => x.id === c.id))
  if (!list.length) return [h('p', { class: 'small muted' }, t('sc.pastNone'))]
  return [
    h('p', { class: 'small muted' }, t('sc.past')),
    h(
      'div',
      { class: 'sc-past' },
      list.map((c) => {
        if (ss.removing === c.id) {
          const yes = h('button', { class: 'btn btn-sm btn-danger', type: 'button' }, t('sc.removeYes'))
          yes.addEventListener('click', async () => {
            const had = document.activeElement === yes
            yes.disabled = true
            // WHY: ADR-0150: an answer to an older click on this chat may come while it is being removed.
            if (ss.want === c.id) ss.want = ''
            try {
              await api('/api/sidechat/remove', { chat: c.id, rev: ss.removingRev })
            } catch (e) {
              if (e.code !== 'no-chat') {
                const stale = e.code === 'kept-changed'
                const r =
                  stale && (await api('/api/sidechat/show', { chat: c.id, brief: true }).catch(() => null))
                if (r) Object.assign(c, keptNewer(c, r.chat))
                toast(stale ? t('sc.giveChanged') : e.message, { kind: 'fail' })
                yes.disabled = false
                const lost = document.activeElement === document.body
                if (lost) yes.focus()
                // WHY: ADR-0155: a yes is about the conclusion that stood there when the user was asked; a changed one is asked about again.
                if (stale && ss.removing === c.id) {
                  ss.removing = ''
                  sidePastDraw(c.id)
                  if (lost) menu.el?.querySelector('[data-key="sc-rm-' + CSS.escape(c.id) + '"]')?.focus()
                }
                return
              }
            }
            sideForget(ss, c.id)
            if (ss.removing === c.id) ss.removing = ''
            const tab = ss.tabs.find((x) => x.id === c.id)
            if (tab) {
              sideRescue(tab)
              sideDrop(tab)
            }
            sideKeepTabs(ss)
            sidePastLeave(ss, yes, had)
          })
          return h(
            'div',
            { class: 'sc-past-row is-asking' },
            h('span', { class: 'small' }, t('sc.removeAsk')),
            yes,
            h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                'data-key': 'sc-rm-' + c.id,
                onclick: () => {
                  ss.removing = ''
                  sidePastDraw(c.id)
                },
              },
              t('btn.cancel'),
            ),
          )
        }
        return h(
          'div',
          { class: 'sc-past-row' },
          h(
            'button',
            {
              class: 'menu-item sc-past-go',
              type: 'button',
              title: c.title,
              'data-key': 'sc-go-' + c.id,
              onclick: () => sideReopen(ss, c),
            },
            h('span', { class: 'sc-tab-t' }, c.title),
            h(
              'span',
              { class: 'small muted' },
              c.kept && !c.kept.taken ? t('sc.giveMark') : c.updatedAt ? whenText(c.updatedAt) : '',
            ),
          ),
          h(
            'button',
            {
              class: 'icon-btn',
              type: 'button',
              'aria-label': t('sc.remove', { title: c.title }),
              'data-key': 'sc-rm-' + c.id,
              onclick: () => {
                ss.removing = c.id
                ss.removingRev = c.keptRev
                sidePastDraw(c.id)
              },
            },
            icon('trash'),
          ),
        )
      }),
    ),
  ]
}
async function sideReopen(ss, c) {
  ss.want = c.id
  try {
    const { chat } = await api('/api/sidechat/show', { chat: c.id })
    if (ss.want !== c.id || sc.cur !== ss) return
    if (menu.kind === 'sc-past') closeMenu()
    const tab = ss.tabs.find((x) => x.id === c.id) || sideTab(ss, chat)
    sideFront(tab)
    tab.els.input.focus()
    sideRewait()
  } catch (e) {
    if (ss.want !== c.id || sc.cur !== ss) return
    toast(e.message, { kind: 'fail' })
    if (e.code !== 'no-chat') return
    sideForget(ss, c.id)
    refreshPopover('sc-past')
  }
}
// WHY: One element per question, by its id, so an answer that grows touches nothing else.
function sideTurns(box) {
  const els = new Map()
  return {
    get: (id) => els.get(id),
    rename(from, to) {
      const el = els.get(from)
      if (!el) return
      els.delete(from)
      els.set(to, el)
    },
    make(id) {
      const el = {
        root: h('div', { class: 'sc-turn' }),
        q: h('div', { class: 'hv-msg hv-user sc-q' }),
        now: h('div', { class: 'sc-now' }),
        md: h('div', { class: 'hv-text hv-md sc-md' }),
        foot: h('div', { class: 'sc-foot small muted' }),
        stable: 0,
        count: 0,
        keys: [],
      }
      add(el.root, [el.q, el.now, el.md, el.foot])
      box.append(el.root)
      els.set(id, el)
      return el
    },
    keep(ids) {
      for (const [id, el] of els)
        if (!ids.includes(id)) {
          el.root.remove()
          els.delete(id)
        }
    },
  }
}
function sideView(tab) {
  const list = h('div', { class: 'sc-list' })
  const empty = h('div', { class: 'sc-empty' })
  const log = h('div', { class: 'sc-log', tabindex: '0', 'aria-label': t('sc.title') }, empty, list)
  const jump = h(
    'button',
    { class: 'btn btn-sm sc-jump', type: 'button', hidden: true },
    icon('chevron'),
    h('span', null, t('sc.newest')),
  )
  const input = h('textarea', {
    class: 'sc-input',
    rows: '2',
    'aria-label': t('sc.ph'),
    'aria-describedby': 'sc-keys',
  })
  const who = h('button', { class: 'btn btn-sm btn-ghost sc-who', type: 'button', 'aria-haspopup': 'dialog' })
  const plus = h(
    'button',
    {
      class: 'icon-btn sc-plus',
      type: 'button',
      'aria-label': t('sc.attach'),
      'data-tip': t('sc.attachTip'),
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
    },
    icon('plus'),
  )
  const pick = h('input', {
    type: 'file',
    multiple: true,
    class: 'sr-only',
    tabindex: '-1',
    'aria-hidden': 'true',
  })
  pick.addEventListener('change', () => {
    sideAttach(tab, [...(pick.files || [])])
    pick.value = ''
    input.focus()
  })
  plus.addEventListener('click', () => {
    if (menu.anchor === plus) return closeMenu(true)
    openMenu(
      plus,
      [
        { icon: 'file', label: t('sc.attach'), run: () => pick.click() },
        // ADR-0161: the screen of the computer the Panel runs on, whatever this browser runs on.
        li.menubar?.status?.supported
          ? { icon: 'image', label: t('sc.shoot'), run: () => sideShoot(tab) }
          : null,
      ],
      t('sc.attachMenu'),
    )
    menu.align = 'start'
    placeFloat()
  })
  const go = h('button', { class: 'btn btn-sm btn-primary sc-go', type: 'button' })
  const note = h('div', { class: 'sc-note' })
  const give = h('div', { class: 'sc-give-box' })
  const quotes = h('div', { class: 'sc-quotes' })
  const files = h('div', { class: 'sc-files-box' })
  const pics = h('div', { class: 'sc-pics' })
  sideOfferOn()
  const said = h('p', { class: 'sr-only', role: 'status' })
  const sees = h('div', { class: 'sc-seen' })
  const view = h(
    'div',
    { class: 'sc-view' },
    h('div', { class: 'sc-scroll' }, log, jump),
    h(
      'div',
      { class: 'sc-compose' },
      give,
      note,
      pics,
      h('div', { class: 'sc-box' }, quotes, files, input, h('div', { class: 'sc-bar' }, plus, who, go), pick),
      sees,
      h('p', { class: 'small muted sc-keys', id: 'sc-keys' }, t('sc.keys')),
    ),
    said,
  )
  tab.els = {
    view,
    log,
    list,
    empty,
    jump,
    input,
    who,
    go,
    note,
    give,
    quotes,
    files,
    pics,
    plus,
    said,
    sees,
    turns: sideTurns(list),
  }
  input.value = tab.text
  input.addEventListener('input', () => {
    tab.text = input.value
    sideGo(tab)
  })
  input.addEventListener('keydown', (e) => {
    // WHY: Enter that ends an input method's composition picks a word; Safari reports it after the composition as 229.
    if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing || e.keyCode === 229) return
    e.preventDefault()
    void sideAskTyped(tab)
  })
  go.addEventListener('click', () => {
    if (sideAnswering(tab)) void sideStop(tab)
    else {
      void sideAskTyped(tab)
      input.focus()
    }
  })
  who.addEventListener('click', () => sideWhoOpen(tab))
  log.addEventListener(
    'scroll',
    () => {
      // WHY: A hidden view reports 0; what it was at is kept by sideFront.
      if (!log.clientHeight) return
      tab.stick = log.scrollHeight - log.scrollTop - log.clientHeight < 40
      if (tab.stick) jump.hidden = true
    },
    { passive: true },
  )
  // WHY: what is below the answer grows and shrinks; the end of the answer stays in sight while it does.
  new ResizeObserver(() => {
    if (tab.stick) log.scrollTop = log.scrollHeight
  }).observe(log)
  jump.addEventListener('click', () => {
    tab.stick = true
    jump.hidden = true
    log.scrollTo({ top: log.scrollHeight, behavior: REDUCED ? 'auto' : 'smooth' })
  })
}
function sideType(tab, text, quotes = tab.quotes, files = tab.files) {
  tab.text = text
  tab.quotes = quotes
  tab.full = false
  tab.files = files
  tab.fileNote = null
  if (tab.els) tab.els.input.value = text
}
const sideQuotesOf = (tab) => tab.quotes.map((x) => x.text)
// WHY: a file on its way has no id yet, and a draft with one is another than a draft without.
const sideIds = (x) => JSON.stringify((x.files || []).map((f) => f.id || f.key))
const sideSameAsk = (a, b) =>
  a.question.trim() === b.question.trim() &&
  JSON.stringify(a.quotes || []) === JSON.stringify(b.quotes || []) &&
  sideIds(a) === sideIds(b)
const sideInBox = (tab, asked) =>
  sideSameAsk(asked, { question: tab.text, quotes: sideQuotesOf(tab), files: tab.files })
const sideDraftOf = ({ question, quotes = [], files = [] }, chat = '') => ({
  text: question,
  quotes: quotes.map((x) => ({ text: x, cut: false, range: null })),
  files: files.map((x) => sideFileOf(x, chat)),
})
// WHY: ADR-0161: files go where the quotes of their question go. More than four can come together here; they all stay, and the
// user takes out what is too much.
function sideBoxWith(tab, back) {
  const { text, quotes } = sideBackIn(tab, back)
  const own = !back || tab.text.trim()
  const since = own ? tab.files : tab.files.filter((x) => !back.files.some((y) => y.id && y.id === x.id))
  return { text, quotes, files: own ? since : back.files.concat(since) }
}
function sideBack(tab, asked) {
  if (tab.text.trim()) return
  const { text, quotes, files } = sideBoxWith(tab, asked)
  sideType(tab, text, quotes, files)
}
const sideQuestion = ({ question, quotes = [], files = [] }, chat) =>
  quotes
    .map((x) => h('div', { class: 'sc-quoted', title: x }, x))
    .concat(files.length ? sideSentFiles(files, chat) : [], h('div', null, question.trim()))

// ---------- files of a question (spec §3.64 item 21, ADR-0161) ----------
const SIDE_FILES = 4
const SIDE_BIG = 4 * 1024 * 1024
const SIDE_FILE_CODES = [
  'file-type',
  'file-too-big',
  'too-many-files',
  'file-gone',
  'no-capture',
  'capture-failed',
]
const sideIsPic = (f) => /^image\//.test(f.type)
/** ADR-0161: a file as the page holds it. `ready`: sideby has all of it; `gone`: the user took it out; `chat`: whose it is. */
const sideFileOf = (x, chat = '') =>
  x.key
    ? x
    : {
        key: 'f' + ++sc.seq,
        id: x.id || '',
        name: x.name,
        type: x.type || '',
        ready: Boolean(x.id),
        part: 0,
        thumb: '',
        gone: false,
        chat: chat || '',
        els: null,
      }
const sidePics = (tab) => tab.files.some(sideIsPic)
// ADR-0161: earlier questions' pictures, which whoever answers now cannot see: said before it is sent, and no reason not to.
const sideOldPics = (tab) =>
  tab.turns.some((x) => x.status === 'done' && x.files?.some(sideIsPic)) &&
  sideShownChoice(tab)?.a.images === false
const sideNoPics = (tab) => sidePics(tab) && sideShownChoice(tab)?.a.images === false
// ADR-0161: why the question cannot go yet, whichever way it is sent.
const sideHeld = (tab) =>
  tab.shooting || tab.files.length > SIDE_FILES || tab.files.some((f) => !f.ready) || sideNoPics(tab)
function sideFileGone(f) {
  f.gone = true
  // WHY: a question asked again in a new side chat stands in both, with the same files.
  const held = (tab) =>
    [tab.files, tab.error?.files, tab.asking?.files, tab.asking?.typed?.files].some((all) =>
      all?.some((x) => x.id === f.id),
    )
  if (f.id && ![...sc.sessions.values()].some((ss) => ss.tabs.some(held)))
    void api('/api/sidechat/attach', { id: f.id, drop: true }).catch(() => {})
}
function sideAttach(tab, list) {
  if (!list.length || !tab.ss.tabs.includes(tab)) return
  const room = Math.max(0, SIDE_FILES - tab.files.length)
  tab.fileNote = list.length > room ? { code: 'too-many-files', name: '' } : null
  for (const file of list.slice(0, room)) {
    const f = sideFileOf({ name: file.name || 'image.png', type: file.type })
    tab.files = tab.files.concat(f)
    void sideTakeIn(tab.ss, f, file)
  }
  sideDraw(tab)
}
async function sideTakeIn(ss, f, file) {
  // WHY: a question that went wrong can move its files to another tab while one is still being read.
  const holder = () => ss.tabs.find((x) => x.files.includes(f))
  let bad = null
  try {
    const { blob, thumb } = await sideShrink(file)
    f.thumb = thumb
    // WHY: a file can come without a type; one that can be drawn is a picture.
    if (thumb && !sideIsPic(f)) f.type = 'image/png'
    if (!f.gone && holder()) sideDraw(holder())
    // WHY: what a file is, only its bytes say, and sideby reads them (ADR-0161); past this size it takes none.
    if (blob.size > SIDE_BIG) throw failure('', false, false, 0, 'file-too-big')
    const got = await sideUpload(
      blob,
      f.name,
      (piece) => api('/api/sidechat/attach', piece),
      (part) => {
        f.part = part
        sidePaint(f)
      },
      () => f.gone,
    )
    if (!got) return
    Object.assign(f, { id: got.id, name: got.name, type: got.type, ready: true })
    if (f.gone) return sideFileGone(f)
    if (thumb) sideThumbKeep(f.id, Promise.resolve(thumb))
  } catch (e) {
    bad = e
  }
  const tab = holder()
  if (f.gone) return
  // WHY: its question is gone, and it belongs to no other one.
  if (!tab) return sideFileGone(f)
  if (bad) {
    tab.files = tab.files.filter((x) => x !== f)
    tab.fileNote = { code: SIDE_FILE_CODES.includes(bad.code) ? bad.code : 'failed', name: f.name }
  } else if (tab.els) tab.els.said.textContent = t('sc.fileReady', { name: f.name })
  sidePaint(f)
  sideDraw(tab)
}
// ADR-0161: only for a click. The user selects the area with the system's own tool, or presses Esc, which changes nothing.
async function sideShoot(tab) {
  if (tab.shooting) return
  if (tab.files.length >= SIDE_FILES) {
    tab.fileNote = { code: 'too-many-files', name: '' }
    return sideDraw(tab)
  }
  Object.assign(tab, { shooting: true, fileNote: null })
  sideDraw(tab)
  let note = null
  try {
    const { file } = await api('/api/sidechat/capture', {})
    const f = file && sideFileOf(file)
    if (f && !tab.ss.tabs.includes(tab)) return sideFileGone(f)
    // WHY: other files can come in while the user selects the area.
    if (f && tab.files.length >= SIDE_FILES) {
      sideFileGone(f)
      note = { code: 'too-many-files', name: '' }
    } else if (f) tab.files = tab.files.concat(f)
  } catch (e) {
    note = { code: SIDE_FILE_CODES.includes(e.code) ? e.code : 'failed', name: t('sc.shot') }
  }
  Object.assign(tab, { shooting: false, fileNote: note })
  sideDraw(tab)
  if (sideShown(tab)) tab.els.input.focus()
}
function sideThumbKeep(id, thumb) {
  sc.thumbs.set(id, thumb)
  if (sc.thumbs.size > 80) sc.thumbs.delete(sc.thumbs.keys().next().value)
}
// ADR-0161: the small picture of a file only sideby holds, one after the other: '' when it cannot be had.
function sideThumb(f, chat) {
  const held = sc.thumbs.get(f.id)
  if (held) return held
  const read = async () => {
    const parts = []
    for (let at = 0; ; ) {
      const r = await api('/api/sidechat/file', Object.assign({ id: f.id, at }, chat ? { chat } : {}))
      const bytes = Uint8Array.from(atob(r.data), (x) => x.charCodeAt(0))
      parts.push(bytes)
      at += bytes.length
      if (!bytes.length || at >= r.size) break
    }
    return (await sideShrink(new Blob(parts, { type: f.type }))).thumb
  }
  const got = sc.thumbing.then(read).catch(() => {
    sc.thumbs.delete(f.id)
    return ''
  })
  sc.thumbing = got
  sideThumbKeep(f.id, got)
  return got
}
let sideEye = null
const sideSoon = new WeakMap()
function sideWhenSeen(el, run) {
  sideEye ||= new IntersectionObserver(
    (all) => {
      for (const x of all)
        if (x.isIntersecting) {
          sideEye.unobserve(x.target)
          sideSoon.get(x.target)?.()
        }
    },
    { rootMargin: '200px' },
  )
  sideSoon.set(el, run)
  sideEye.observe(el)
}
const sideFace = (f) =>
  f.thumb
    ? h('img', { class: 'sc-file-img', src: f.thumb, alt: '', draggable: 'false' })
    : icon(sideIsPic(f) ? 'image' : 'file')
function sideSentFiles(files, chat) {
  return h(
    'ul',
    { class: 'sc-files', 'aria-label': t('sc.files') },
    files.map((f) => {
      const face = h('span', { class: 'sc-file-face', 'aria-hidden': 'true' }, sideFace(f))
      if (sideIsPic(f) && !f.thumb)
        sideWhenSeen(face, () =>
          sideThumb(f, f.chat || chat()).then((thumb) => {
            if (!thumb) return
            const img = sideFace({ thumb })
            if (!REDUCED) img.classList.add('fade-in')
            setKids(face, [img])
          }),
        )
      return h('li', { class: 'sc-file', title: f.name }, face, h('span', { class: 'sc-tab-t' }, f.name))
    }),
  )
}
// WHY: what changes while a file is read changes in place: the row is not drawn again, so nothing in it flickers.
function sidePaint(f) {
  const e = f.els
  if (!e) return
  const face = (f.thumb ? 'thumb' : 'icon') + (f.ready ? '' : ' wait')
  if (e.face._drawn !== face) {
    e.face._drawn = face
    setKids(e.face, [f.thumb || f.ready ? sideFace(f) : null, f.ready ? null : spinner()])
  }
  e.root.classList.toggle('is-reading', !f.ready)
  e.bar.style.setProperty('width', Math.round((f.ready ? 1 : Math.max(0.06, f.part)) * 100) + '%')
  e.state.textContent = f.ready ? '' : t('sc.fileReading')
}
function sideFileTile(tab, f) {
  const pic = sideIsPic(f)
  if (f.els?.lang === lang && f.els.pic === pic) {
    f.els.root.classList.remove('enter')
    return f.els.root
  }
  const face = h('span', { class: 'sc-file-face', 'aria-hidden': 'true' })
  const bar = h('span', { class: 'sc-file-bar', 'aria-hidden': 'true' })
  const state = h('span', { class: 'sr-only' })
  const x = h(
    'button',
    {
      class: 'icon-btn sc-x',
      type: 'button',
      'aria-label': t('sc.fileDrop', { name: f.name }),
      onclick: () => {
        const now = tab.ss.tabs.find((y) => y.files.includes(f))
        if (!now) return
        const i = now.files.indexOf(f)
        now.files = now.files.filter((y) => y !== f)
        now.fileNote = null
        // WHY: asked again, a question that was refused goes without what the user took out since.
        if (now.error?.files) now.error.files = now.error.files.filter((y) => y !== f && y.id !== f.id)
        sideFileGone(f)
        sideDraw(now)
        ;(now.els.files.querySelectorAll('.sc-x')[i] || now.els.input).focus()
      },
    },
    icon('x'),
  )
  const root = h(
    'li',
    { class: 'sc-file' + (pic ? ' is-pic' : ''), title: f.name, 'data-enter': f.key },
    face,
    h('span', { class: pic ? 'sr-only' : 'sc-tab-t' }, f.name),
    state,
    x,
    bar,
  )
  f.els = { lang, pic, root, face, bar, state }
  sidePaint(f)
  if (pic && !f.thumb && f.ready)
    void sideThumb(f, f.chat).then((thumb) => {
      f.thumb = thumb
      sidePaint(f)
    })
  return root
}
function sideDrawFiles(tab) {
  const { files, pics, plus } = tab.els
  const many = tab.files.length > SIDE_FILES
  const note = tab.fileNote || (many ? { code: 'too-many-files', name: '' } : null)
  const key = JSON.stringify([lang, tab.files.map((f) => [f.key, sideIsPic(f)]), note, tab.shooting])
  if (files._drawn !== key)
    sideFold(files, () =>
      drawIf(files, key, () => [
        tab.files.length
          ? h(
              'ul',
              { class: 'sc-files', 'aria-label': t('sc.files') },
              tab.files.map((f) => sideFileTile(tab, f)),
            )
          : null,
        tab.shooting
          ? h('p', { class: 'sc-wait small muted', role: 'status' }, spinner(), t('sc.shooting'))
          : null,
        note
          ? h(
              'p',
              { class: 'small sc-file-note', role: 'alert' },
              t('sc.file.' + note.code, { name: note.name }),
            )
          : null,
      ]),
    )
  plus.disabled = tab.shooting
  const stop = sideNoPics(tab)
  const blind = stop || sideOldPics(tab) ? sideShownChoice(tab).a.familyTitle : ''
  const why = JSON.stringify([lang, blind, stop])
  if (pics._drawn !== why)
    sideFold(pics, () =>
      drawIf(pics, why, () =>
        blind
          ? h(
              'div',
              { class: 'note sc-why' + (stop ? ' note-warn' : ''), role: stop ? 'alert' : 'status' },
              h('span', null, t(stop ? 'sc.noPicsNow' : 'sc.noPicsOld', { tool: blind })),
              h(
                'button',
                {
                  class: 'btn btn-sm' + (stop ? ' btn-primary' : ''),
                  type: 'button',
                  'data-key': 'sc-pics',
                  onclick: () => sideWhoOpen(tab),
                },
                t('sc.noPicsPick'),
              ),
            )
          : [],
      ),
    )
}
// WHY: one set of listeners for the dialog: a file dropped beside the side chat would make the browser leave the page, and
// everything typed in it.
let sideDropsHeard = false
function sideDropsOn() {
  if (sideDropsHeard) return
  sideDropsHeard = true
  const el = dlg.el
  const has = (e) => Boolean(sc.cur) && [...(e.dataTransfer?.types || [])].includes('Files')
  const front = () => {
    const tab = sc.cur?.loaded ? sc.cur.front : null
    return tab?.els?.view.getClientRects().length ? tab : null
  }
  const over = (on) => sc.cur?.els?.root.classList.toggle('is-drop', on)
  const at = (e) => (e.target.closest?.('.sc') ? front() : null)
  el.addEventListener('dragover', (e) => {
    if (!has(e)) return
    e.preventDefault()
    const tab = at(e)
    e.dataTransfer.dropEffect = tab ? 'copy' : 'none'
    over(Boolean(tab))
  })
  el.addEventListener('dragleave', (e) => {
    if (!el.contains(e.relatedTarget)) over(false)
  })
  el.addEventListener('drop', (e) => {
    over(false)
    if (!has(e)) return
    e.preventDefault()
    const tab = at(e)
    if (!tab) return
    sideAttach(tab, [...e.dataTransfer.files])
    tab.els.input.focus()
  })
  el.addEventListener('paste', (e) => {
    const tab = e.target.closest?.('.sc-give, .menu') ? null : front()
    const c = e.clipboardData
    if (!tab || !c) return
    const files = c.files.length
      ? [...c.files]
      : [...c.items].flatMap((x) => (x.kind === 'file' ? (x.getAsFile() ?? []) : []))
    // WHY: cells copied from a table or a document bring a picture of themselves too; their text is what is wanted. A file
    // copied in Finder brings its name as plain text only.
    if (!files.length || (c.types.includes('text/plain') && c.types.includes('text/html'))) return
    e.preventDefault()
    sideAttach(tab, files)
    tab.els.input.focus()
  })
}

// ---------- asking from selected text (spec §3.64 item 19, ADR-0150) ----------
let sideOffer = null
function sideOfferOn() {
  if (sideOffer || BOOT.readOnly) return
  const one = (ic, key) => h('button', { class: 'btn btn-sm btn-ghost', type: 'button' }, icon(ic), t(key))
  const bar = h(
    'div',
    { class: 'sc-offer', role: 'toolbar', 'aria-label': t('sc.offer') },
    one('messages', 'sc.quote'),
    one('plus', 'sc.quoteNew'),
  )
  sideOffer = selectOffer({ bar, place: sidePlace, pick: sideQuotePick })
}
function sidePlace(node) {
  const el = node.nodeType === 1 ? node : node.parentElement
  if (dlg.kind !== 'history') return null
  const box = el?.closest('.sc-turn')
  if (box)
    return box.classList.contains('is-growing')
      ? null
      : { box, host: box.closest('.sc-scroll'), view: box.closest('.sc-log') }
  const conv = hv.data && el?.closest('.hv-msgs')
  return conv ? { box: conv, host: conv.closest('.hv-conv'), view: conv } : null
}
function sideQuotePick(which, text, range) {
  const x = { ...sideQuote(text), range, fresh: which === 1 }
  if (!range.startContainer.parentElement?.closest('.sc')) openAskHere()
  const ss = sc.cur
  // WHY: the pane may only just have opened; its tabs come with the list.
  if (ss.loaded && ss.front) sideQuoteIn(ss, x)
  else ss.quote = x
}
function sideQuoteIn(ss, { fresh, ...x }) {
  const tab = fresh ? sideNew(ss) : ss.front
  const known = tab.quotes.some((y) => y.text === x.text)
  tab.full = !known && tab.quotes.length >= 4
  if (!known && !tab.full) tab.quotes = tab.quotes.concat(x)
  sideDraw(tab)
  tab.els.input.focus()
}
function sideDrawQuotes(tab) {
  const { quotes, input } = tab.els
  const key = JSON.stringify([lang, tab.quotes.map((x) => [x.text, x.cut]), tab.full])
  if (quotes._drawn !== key)
    sideFold(quotes, () =>
      drawIf(quotes, key, () =>
        tab.quotes
          .map((x, i) =>
            h(
              'div',
              { class: 'sc-quote' },
              h('span', { class: 'sc-tab-t', title: x.text }, x.text.replace(/\s+/g, ' ')),
              x.cut ? h('span', { class: 'small muted' }, t('sc.quoteCut')) : null,
              h(
                'button',
                {
                  class: 'icon-btn sc-x',
                  type: 'button',
                  'aria-label': t('sc.quoteDrop', { text: x.text.slice(0, 60) }),
                  onclick: () => {
                    tab.quotes = tab.quotes.filter((y) => y !== x)
                    tab.full = false
                    sideDraw(tab)
                    ;(quotes.querySelectorAll('.sc-x')[i] || input).focus()
                  },
                },
                icon('x'),
              ),
            ),
          )
          .concat(tab.full ? h('p', { class: 'small muted', role: 'status' }, t('sc.quoteFull')) : []),
      ),
    )
  sideLight()
}
// WHY: a highlight changes nothing in the page, so what was quoted stays marked while the user types elsewhere.
function sideLight() {
  if (!CSS.highlights) return
  const ranges = (sc.cur?.front?.quotes || []).flatMap((x) =>
    x.range?.startContainer.isConnected && !x.range.collapsed ? [x.range] : [],
  )
  if (ranges.length) CSS.highlights.set('sc-quote', new Highlight(...ranges))
  else CSS.highlights.delete('sc-quote')
}
function sideDraw(tab) {
  if (sc.cur !== tab.ss) return
  if (sideShown(tab)) {
    const e = tab.els
    const all = tab.asking ? tab.turns.concat(tab.asking) : tab.turns
    e.turns.keep(all.map((x) => x.id))
    let grew = false
    all.forEach((turn, i) => {
      grew = sideDrawTurn(tab, turn, i === all.length - 1) || grew
    })
    tab.low = Number.POSITIVE_INFINITY
    drawIf(e.empty, JSON.stringify([lang, !all.length]), () => (all.length ? [] : sideEmpty(tab)))
    e.empty.hidden = all.length > 0
    const ph = t(tab.quotes.length ? 'sc.phQuote' : all.length ? 'sc.phMore' : 'sc.ph')
    if (e.input.placeholder !== ph) e.input.placeholder = ph
    sideDrawGive(tab)
    sideDrawQuotes(tab)
    sideDrawFiles(tab)
    sideNote(tab)
    sideGo(tab)
    sideWhoChip(tab)
    if (tab.stick) e.log.scrollTop = e.log.scrollHeight
    else if (grew) e.jump.hidden = false
    sideSee(tab)
  }
  sideStrip(tab.ss)
}
function sideGo(tab) {
  const { go, input } = tab.els
  const busy = sideAnswering(tab)
  drawIf(go, JSON.stringify([lang, busy]), () => [
    busy ? h('span', { class: 'sc-square', 'aria-hidden': 'true' }) : icon('send'),
    h('span', null, t(busy ? 'sc.stop' : 'sc.send')),
  ])
  labelFromText(go)
  go.classList.toggle('btn-primary', !busy)
  tab.els.view.classList.toggle('is-answering', busy)
  go.disabled = busy
    ? tab.stopping === (tab.asking || sideLast(tab))?.id
    : !input.value.trim() || sideHeld(tab)
  tab.els.egs?.(input.value.trim())
}
function sideEmpty(tab) {
  const egs = ['sc.eg1', 'sc.eg2', 'sc.eg3'].map((k) => t(k))
  // WHY: an example takes the place of what is typed, so it can be chosen only while no words of the user's stand there.
  const chips = egs.map((eg) =>
    h(
      'button',
      {
        class: 'chip chip-btn',
        type: 'button',
        onclick: () => {
          sideType(tab, eg)
          sideDraw(tab)
          tab.els.input.focus()
        },
      },
      eg,
    ),
  )
  tab.els.egs = (text) => {
    for (const x of chips) x.disabled = Boolean(text) && !egs.includes(text)
  }
  const example = t('ai.ask.side').replace('cc002', () => tab.ss.s.accountLabel || 'cc002')
  return [
    h('h3', null, t('sc.emptyTitle')),
    h('p', { class: 'muted' }, t('sc.emptyText')),
    h('p', { class: 'muted' }, t('sc.emptySent')),
    h('div', { class: 'ask-chips' }, chips),
    h('p', { class: 'small muted' }, t('spage.askHint', { example })),
  ]
}
function sideDrawTurn(tab, turn, last) {
  let el = tab.els.turns.get(turn.id)
  if (!el) {
    el = tab.els.turns.make(turn.id)
    setKids(
      el.q,
      sideQuestion(turn, () => tab.id),
    )
    if (last && turn.id === 'asking' && !REDUCED) el.root.classList.add('fade-in')
  }
  const run = turn.excerpt?.running || []
  drawIf(el.now, JSON.stringify([lang, run]), () =>
    run.length
      ? [
          icon('terminal'),
          h(
            'span',
            null,
            t(run.some((x) => /bash|shell|exec|terminal/i.test(x)) ? 'sc.runningCmd' : 'sc.runningTool'),
          ),
        ]
      : [],
  )
  const grew = sideMd(el, turn.answer || '', last ? tab.low : Number.POSITIVE_INFINITY)
  const phase = sidePhase(turn, Date.now())
  const live = phase === 'reading' || phase === 'slow' || phase === 'streaming'
  el.root.classList.toggle('is-growing', live)
  if (last) {
    clearTimeout(tab.slow)
    if (phase === 'reading')
      tab.slow = setTimeout(
        () => sideDraw(tab),
        Math.max(50, Date.parse(turn.askedAt) + SIDE_SLOW_MS - Date.now() + 20),
      )
  }
  drawIf(
    el.foot,
    JSON.stringify(
      [
        lang,
        phase,
        last,
        live && tab.stopping === turn.id,
        turn.error?.message,
        turn.account,
        turn.unseen,
        turn.cut,
      ].concat(
        phase === 'failed'
          ? [sideChoice(tab)?.a.ref, sideTool(tab, turn), tab.tried, sideNamed(tab, turn)?.fullUntil]
          : [],
      ),
    ),
    () => sideFoot(tab, turn, phase, last),
  )
  return grew
}
function sideTool(tab, turn) {
  const a = sideAccounts(tab.ss).find((x) => x.ref === turn.account)
  return a ? a.familyTitle : turn.accountLabel || t('hv.ai')
}
function sideFail(tab, error, turn) {
  return h('div', { class: 'note note-warn sc-why' }, sideWhy(tab, error, turn), sideCommandRow(error))
}
function sideFoot(tab, turn, phase, last) {
  if (phase === 'reading' || phase === 'slow' || phase === 'streaming')
    return [
      h(
        'span',
        { class: 'sc-wait' },
        spinner(),
        t(tab.stopping === turn.id ? 'sc.stopping' : phase === 'streaming' ? 'sc.answering' : 'sc.reading'),
      ),
      phase === 'slow' && tab.stopping !== turn.id
        ? h('p', { class: 'sc-slow enter' }, t('sc.slow', { tool: sideTool(tab, turn) }))
        : null,
    ]
  const out = []
  const lost = turn.error?.code === 'not-saved'
  if (phase !== 'done' && turn.answer && !lost)
    out.push(h('p', { class: 'small muted sc-part' }, t('sc.part')))
  if (phase === 'failed') out.push(sideFail(tab, turn.error, turn))
  if (phase === 'stopped') out.push(h('span', { class: 'sc-meta' }, t('sc.stopped')))
  for (const [key, names] of [
    ['sc.cut', turn.cut],
    ['sc.unseen', turn.unseen],
  ])
    if (names?.length)
      out.push(
        h('p', { class: 'small muted sc-part' }, t(key, { names: names.join(lang === 'zh' ? '、' : ', ') })),
      )
  if (phase === 'done') {
    const took = turn.totalMs ? t('sc.took', { s: Math.max(1, Math.round(turn.totalMs / 1000)) }) : null
    out.push(
      h(
        'span',
        { class: 'sc-meta' },
        dots(
          [turn.accountLabel, turn.model, took, turn.read && t('sc.from.' + turn.read)]
            .filter(Boolean)
            .map((x) => h('span', null, x)),
        ),
      ),
    )
  }
  const ways = last && phase !== 'done' ? sideWays(tab, turn, turn.error, turn) : []
  if (ways.length) out.push(h('span', { class: 'sc-acts' }, ways))
  const acts = []
  if (turn.answer) {
    const face = (ic) => [icon(ic), lost ? h('span', null, t('sc.copy')) : null]
    const copy = h(
      'button',
      {
        class: lost ? 'btn btn-sm btn-primary' : 'icon-btn',
        type: 'button',
        'data-key': 'sc-copy-' + turn.id,
        'aria-label': t('sc.copy'),
        'data-tip': lost ? null : t('sc.copy'),
      },
      face('copy'),
    )
    copy.addEventListener('click', () =>
      sessCopy(copy, turn.answer, () => {
        setKids(copy, face('check'))
        setTimeout(() => setKids(copy, face('copy')), 1600)
      }),
    )
    acts.push(copy)
    if (phase === 'done')
      acts.push(
        h(
          'button',
          {
            class: 'btn btn-sm btn-ghost',
            type: 'button',
            'data-key': 'sc-give-turn-' + turn.id,
            'data-tip': t('sc.giveTip'),
            onclick: () => sideGive(tab, turn),
          },
          t('sc.give'),
        ),
      )
  }
  if (acts.length) out.push(h('span', { class: 'sc-acts' }, acts))
  return out
}
// WHY: ADR-0150: a refusal that carries a choice says that who answers changed after the click, also when it came late.
// WHY: far over a limit, the Panel refuses the request before the core can say which limit it was.
const sideTooBig = (e, code) => (e.status === 413 ? failure(e.message, false, false, 413, code) : e)
const sideCode = (error) => (error?.choice ? 'who-changed' : error?.code || '')
// WHY: the core's messages are English and name commands. Known codes get the reader's language; the core's own words
// are the text only of a code this page does not know.
function sideWhy(tab, error, turn) {
  const code = sideCode(error)
  const key = 'sc.err.' + (code === 'not-installed' && !error.command ? 'install-page' : code)
  // WHY: A code of a newer core: the page says so in its own words and gives the core's as what they are.
  if (!Object.hasOwn(MESSAGES.en, key))
    return h(
      'span',
      { class: 'sc-said' },
      t('sc.err.other'),
      h('span', { class: 'small', lang: 'en' }, mdSpans(error?.message || t('sc.failed'))),
    )
  const a = sideNamed(tab, turn)
  const files = (turn || tab.error)?.files
  const out = [
    t(key, {
      who: a?.label || turn?.accountLabel || t('sc.thisAccount'),
      tool: a?.familyTitle || t('hv.ai'),
      name: files?.length === 1 ? files[0].name : t('sc.oneFile'),
    }),
  ]
  const back = code === 'quota-reached' ? a?.fullUntil : code === 'all-full' ? sideNextFree(tab) : ''
  if (Date.parse(back) > Date.now())
    out.push(t(code === 'all-full' ? 'sc.firstBack' : 'sc.backIn', { d: resetWhen(back, Date.now(), lang) }))
  if (code === 'cannot-answer' && a && !a.canAnswer) out.push(sideCannot(a) + (lang === 'zh' ? '。' : '.'))
  if (code === 'too-many') out.push(t(tab.running?.length ? 'sc.tooStop' : 'sc.tooWait'))
  return h('span', null, out.join(lang === 'zh' ? '' : ' '))
}
const sideNextFree = (tab) =>
  sideAccounts(tab.ss)
    .map((x) => x.fullUntil)
    .filter(Boolean)
    .sort()[0]
// WHY: a question refused at once has no account of its own yet: it is the one the picker shows.
function sideNamed(tab, turn) {
  if (turn?.account) return sideAccounts(tab.ss).find((x) => x.ref === turn.account) || null
  return sideChoice(tab)?.a || null
}
// WHY: Every button here must be able to work as things are now, and the first is what helps most. "Ask again" is left
// out while nothing has changed since the refusal, and while the question stands in the box, where Ask sends it.
function sideWays(tab, asked, error, turn = null) {
  const code = sideCode(error)
  const small = (key, label, run, ic = '') =>
    h(
      'button',
      { class: 'btn btn-sm', type: 'button', 'data-key': 'sc-' + key, onclick: run },
      ic ? icon(ic) : null,
      h('span', null, label),
    )
  const inBox = sideInBox(tab, asked)
  const send = () => sideAsk(tab, asked.question, asked.quotes, asked.files)
  const again = () => (inBox ? null : small('again', t('sc.again'), send, 'refresh'))
  const other = () => small('other', t('sc.other'), () => sideWhoOpen(tab))
  const now = sideChoice(tab)?.a
  const old = turn && Date.now() - Date.parse(turn.askedAt) > SIDE_OLD_MS
  const changed = tab.tried || old || Boolean(turn && now && now.ref !== turn.account)
  const ifChanged = () => (changed ? again() : null)
  const fresh = () =>
    small('fresh', t('sc.freshAsk'), () => {
      const { text, quotes, files } = sideDraftOf(asked, tab.id)
      // WHY: looked at now: words changed since this button was drawn are the user's, and stay.
      if (sideInBox(tab, asked)) sideType(tab, '', [], [])
      tab.error = null
      const to = sideNew(tab.ss)
      sideHeir(tab, to)
      // WHY: the box here can hold the same files still, and each side chat takes out its own.
      sideType(
        to,
        text,
        quotes,
        files.map((f) => Object.assign({}, f, { key: 'f' + ++sc.seq, els: null })),
      )
      sideDraw(tab.ss.front)
    })
  const page = () => {
    const a = link(t('sc.openPage'), error.url, 'btn btn-sm')
    a?.addEventListener('click', () => {
      // WHY: the user comes back with the tool installed, and can then ask again.
      tab.tried = true
      sideDraw(tab)
    })
    return a
  }
  const accounts = (words) =>
    small('accounts', t(words), () => {
      dlg.el.close()
      setPage('accounts')
    })
  const signTo = (a) =>
    a
      ? small('login', t('sc.signIn', { who: a.label || a.ref }), () => {
          tab.tried = true
          sideDraw(tab)
          signIn(a)
        })
      : null
  const acts = () => {
    if (code === 'bad-value' || code === 'cannot-answer' || code === 'disabled') return [ifChanged(), other()]
    if (code === 'quota-reached') return [ifChanged(), other()]
    if (code === 'not-installed') return [error.command ? null : page(), ifChanged(), other()]
    if (code === 'login-needed')
      return [
        changed && !tab.tried ? again() : null,
        signTo(
          sideNamed(tab, turn) || (turn?.account ? { ref: turn.account, label: turn.accountLabel } : null),
        ),
        tab.tried ? again() : null,
        other(),
      ]
    if (code === 'none-signed-in')
      return [
        signTo(sideAccounts(tab.ss).find((x) => x.code === 'not-signed-in')) || accounts('sc.toAccounts'),
      ]
    if (code === 'no-accounts')
      return [BOOT.readOnly ? null : small('add', t('sc.add'), () => openCreate(null), 'plus')]
    if (code === 'all-full') return [accounts('sc.resets')]
    if (code === 'too-many') return tab.running?.length ? [] : [again()]
    if (code === 'chat-full') return [fresh()]
    if (code === 'busy')
      return [
        tab.id && sideAnswering(tab) ? small('stop', t('sc.stop'), () => sideStop(tab)) : again(),
        fresh(),
      ]
    if (code === 'no-session' || code === 'several-sessions')
      return [small('page', t('loc.reload'), () => location.reload(), 'refresh')]
    if (code === 'not-saved' || code === 'too-long' || SIDE_FILE_CODES.includes(code)) return []
    if (code === 'no-images') return [now?.images === false ? null : again(), other()]
    if (code === 'answer-cut') return [again()]
    if (code === 'whole-failed') return [lastPart()]
    if (code === 'record-too-big') return [small('close', t('btn.close'), () => dlg.el.close())]
    if (code === 'record-unreadable') return [small('close', t('btn.close'), () => dlg.el.close()), again()]
    if (code === 'record-empty' || code === 'unreadable' || code === 'interrupted') return [again()]
    return [again(), other()]
  }
  const lastPart = () =>
    small('part', t('sc.askPart'), () => {
      // WHY: ADR-0156: what the button beside the box says goes: who failed, or whom the user chose since. When who
      // failed cannot answer now, the user says who does.
      if (sideChoice(tab)) void send()
      else sideWhoOpen(tab)
    })
  const list = acts().filter(Boolean)
  if (list[0] && !sideCommand(error)) list[0].classList.add('btn-primary')
  return list
}
// WHY: shown to copy, but for a sign-in, which has a button of its own here.
function sideCommand(error) {
  if (error?.code === 'login-needed') return undefined
  if (error?.command) return error.command
  if (error?.code && !Object.hasOwn(MESSAGES.en, 'sc.err.' + error.code))
    return error.message.match(/`(sideby [^`<]+)`/)?.[1]
  return undefined
}
function sideCommandRow(error) {
  const text = sideCommand(error)
  if (!text) return null
  const copy = h(
    'button',
    {
      class: 'btn btn-sm btn-primary',
      type: 'button',
      'data-key': 'sc-cmd',
      'aria-label': t('btn.copyText', { text }),
    },
    icon('copy'),
    h('span', null, t('btn.copy')),
  )
  copy.addEventListener('click', () => copyText(text))
  return h('div', { class: 'sc-cmd' }, h('code', { translate: 'no' }, text), copy)
}
function sideRunningRows(tab) {
  if (tab.error?.error.code !== 'too-many' || !tab.running?.length) return null
  return h(
    'ul',
    { class: 'sc-runs' },
    tab.running.map((x) =>
      h(
        'li',
        null,
        h(
          'span',
          { class: 'sc-tab-t', title: x.question.trim() },
          dots([x.session.title, x.question.trim()].filter(Boolean)),
        ),
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            'data-key': 'sc-end-' + x.chat,
            'aria-label': t('sc.stopOne', { name: x.question.trim() }),
            onclick: (e) => sideEnd(tab, x, e.currentTarget),
          },
          t('sc.stop'),
        ),
      ),
    ),
  )
}
function sideNote(tab) {
  const x = tab.error
  const key = [
    lang,
    x?.error.message,
    x?.error.code,
    x?.question,
    x?.quotes,
    x && sideIds(x),
    tab.running,
    tab.tried,
    sideAnswering(tab),
  ]
  drawIf(
    tab.els.note,
    JSON.stringify(key.concat(x ? [sideChoice(tab)?.a.ref, sideNextFree(tab)] : [])),
    () =>
      x
        ? [
            h(
              'div',
              { class: 'note note-warn sc-why', role: 'alert', 'data-enter': 'sc-err' },
              sideWhy(tab, x.error, null),
              sideCommandRow(x.error),
              sideRunningRows(tab),
              h(
                'span',
                { class: 'sc-acts' },
                x.question
                  ? sideWays(tab, x, x.error)
                  : h(
                      'button',
                      { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => sideReload(tab) },
                      icon('refresh'),
                      h('span', null, t('btn.retry')),
                    ),
              ),
            ),
          ]
        : [],
  )
}
// WHY: a long answer is drawn from its last blank line on: what stands before it never changes again, and a code block
// that only grows gets the new text instead of a new element.
function sideMd(el, text, low) {
  if (low < el.stable) {
    el.stable = 0
    el.count = 0
    el.keys = []
    el.md.replaceChildren()
  }
  const tail = text.slice(el.stable)
  if (el.tail === tail && el.keys.length) return false
  el.tail = tail
  const blocks = mdBlocks(tail)
  const keys = blocks.map((b) => JSON.stringify(b))
  blocks.forEach((b, i) => {
    if (el.keys[i] === keys[i]) return
    const old = el.md.children[el.count + i]
    const code = old?.tagName === 'PRE' && b.type === 'code' ? old.firstChild.firstChild : null
    if (code && b.text.startsWith(code.data)) code.appendData(b.text.slice(code.data.length))
    else if (old) old.replaceWith(mdNode(b))
    else el.md.append(mdNode(b))
  })
  while (el.md.children.length > el.count + blocks.length) el.md.lastChild.remove()
  el.keys = keys
  const cut = sideCut(text, el.stable)
  if (cut > el.stable) {
    const done = mdBlocks(text.slice(el.stable, cut)).length
    el.stable = cut
    el.count += done
    el.keys = keys.slice(done)
    el.tail = text.slice(cut)
  }
  return true
}

const sideWhos = (ss) => sc.whos.get(ss.key)
// WHY: ADR-0150: one record per session asked about, filled by the request that was made for it.
function sideWho(ss, again = false) {
  const { family, account, sessionId } = ss.s
  let w = sideWhos(ss)
  if (!w) {
    w = { data: null, error: null, loading: null }
    sc.whos.set(ss.key, w)
  }
  if (w.loading || (w.data && !again)) return w
  w.loading = api('/api/sidechat/accounts', { family, for: account, session: sessionId })
    .then(
      (r) => {
        w.data = r
        w.error = null
      },
      (e) => {
        w.error = e
      },
    )
    .then(() => {
      w.loading = null
      if (sc.cur !== ss) return
      if (menu.kind === 'sc-who') sideModelsLoad(sc.cur)
      if (sc.cur.front) sideDraw(sc.cur.front)
      sideWhoRefresh()
    })
  return w
}
const sideAccounts = (ss) => sideWhos(ss)?.data?.accounts || []
// ADR-0161: what the user chose for this service just now and sideby has not kept yet.
const sideMine = (ss) => {
  const d = sideWhos(ss)?.data
  return d && sc.mine.get(sideCompany(d.source))
}
// ADR-0156, ADR-0161: whom a retry stays with, until sideby has kept another choice; one on its way counts already.
const sideLockedBy = (tab) => sideFailed(tab.turns, tab.chose) || tab.stay
const sideStays = (tab) => (sideMine(tab.ss)?.by.has(tab) ? null : sideLockedBy(tab))
// WHY: a draft can move while a choice is on its way: when that is not kept, the retry stays with who failed there too.
function sideHeir(tab, to) {
  to.stay = sideLockedBy(tab)
  tab.heirs = (tab.heirs || []).concat(to)
  const by = sideMine(tab.ss)?.by
  if (by?.has(tab)) by.add(to)
}
// WHY: ADR-0150: the one place that says who answers: the chip shows it and sideAsk() sends it.
function sideChoice(tab) {
  const d = sideWhos(tab.ss)?.data
  const c = sideNext(d, sideMine(tab.ss), sideStays(tab))
  // WHY: ADR-0161: as sideby says it, not fitted to the list of models: sideby works out the same again when it is asked.
  return c && Object.assign(c, { service: sideCompany(c.a), source: sideCompany(d.source) })
}
const sidePinned = (tab) => {
  const mine = sideMine(tab.ss)?.pin
  return mine === undefined ? sideWhos(tab.ss)?.data?.pin : mine
}
// ADR-0161: a choice is kept when it is made, for every session of the service. It stands on the screen at once; choices go
// to sideby one after the other, and the last one stands until the accounts were read after it.
function sideChoose(tab, what) {
  const { ss } = tab
  const { account } = ss.s
  const service = sideCompany(sideWhos(ss).data.source)
  const was = sc.mine.get(service)
  const { read, follow, ...pin } = what
  const mine = Object.assign({}, was, read ? { read } : { pin: follow ? null : pin })
  mine.by = new Set(was?.by).add(tab)
  const over = () => sc.mine.get(service) === mine && sc.mine.delete(service)
  const last = sideLast(tab)?.id || ''
  const key = 'sc-keep-' + service
  sc.mine.set(service, mine)
  const keep = async () => {
    await was?.kept
    try {
      const r = await api('/api/sidechat/choose', Object.assign({ for: account }, what))
      for (const { data } of sc.whos.values())
        if (data && sideCompany(data.source) === service) {
          data.pin = r.pin
          if (data.whole?.can) data.read = r.read || 'whole'
        }
      Object.assign(tab, { chose: last, stay: null })
      for (const x of tab.heirs || []) if (mine.by.has(x)) x.stay = null
      const old = toasts.find((x) => x.key === key)
      if (old) dismiss(old)
    } catch (e) {
      over()
      toast(t('sc.notKept', { msg: e.message }), { kind: 'fail', key })
      sideChosen(ss)
    }
    if (sc.mine.has(service) && sc.mine.get(service) !== mine) return
    // WHY: a read that was under way may say who was chosen before.
    await sideWho(ss).loading
    await sideWho(ss, true).loading
    if (over()) sideChosen(ss)
  }
  mine.kept = keep()
  sideChosen(ss)
}
// ADR-0156: what stands there already, said once more: only this side chat hears that the user chose it.
function sideChoseAgain(tab, what) {
  // WHY: one still on its way may not be kept.
  if (sideMine(tab.ss)) return sideChoose(tab, what)
  Object.assign(tab, { chose: sideLast(tab)?.id || '', stay: null })
  sideChosen(tab.ss)
}
function sideChosen(ss) {
  if (sc.cur !== ss || !ss.front) return
  sideDraw(ss.front)
  sideWhoRefresh()
  void sideModelsLoad(ss)
}
// WHY: ADR-0150: the efforts a model can be asked with: none where its name already says one.
const sideEfforts = (m, model) =>
  m.models.find((x) => x.id === model)?.efforts || (m.effortInModel && model ? [] : m.efforts)
// WHY: ADR-0150: what the button beside the box says, which is what a click sends: after a refusal that nobody can
// answer it says so until the accounts were read again.
const sideShownChoice = (tab) =>
  ['no-accounts', 'none-signed-in', 'all-full'].includes(tab.error?.error.code) ? null : sideChoice(tab)
// ADR-0161: sideby works out who answers from the session and the pin as they are when it is asked, and refuses when that
// is not what was shown (`expect`); naming them here would hold on to an old model. Only what is `fixed` is named.
const sideSent = (c) =>
  Object.assign(
    {
      remember: false,
      read: c.read,
      rememberRead: false,
      expect: {
        account: c.a.ref,
        service: c.service,
        source: c.source,
        model: c.model,
        effort: c.a.api ? '' : c.effort,
        read: c.read,
      },
    },
    c.fixed
      ? Object.assign(
          { account: c.a.ref },
          c.a.api ? null : { effort: c.effort },
          c.a.api || !c.model ? null : { model: c.model },
        )
      : c.pinned
        ? null
        : { follow: true },
  )
const sideEffortName = (x) => (Object.hasOwn(MESSAGES.en, 'sc.effort.' + x) ? t('sc.effort.' + x) : x)
const SIDE_COMPANY = {
  claude: 'Claude Code (Anthropic)',
  codex: 'Codex (OpenAI)',
  grok: 'Grok Build (xAI)',
  agy: 'Antigravity CLI (Google)',
}
// WHY: ADR-0150: what an Account can be asked with belongs to its service, so a list of the old one is not looked at.
const sideKey = (a) => sideCompany(a) + ' ' + a.ref
// WHY: What the session's own company does not see yet is said before it is sent, beside the button that sends it.
function sideSees({ a, service, source }) {
  if (service === source) return ''
  if (a.api) return t('sc.whoApi', { who: a.label })
  return t('sc.whoOther', { company: SIDE_COMPANY[a.family] || a.familyTitle })
}
const sideModelText = (c) =>
  [c.model || t('sc.modelDefault'), c.effort && sideEffortName(c.effort)].filter(Boolean).join(' · ')
function sideWhoChip(tab) {
  const w = sideWhos(tab.ss)
  const c = sideShownChoice(tab)
  const none = !c && Boolean(sideChoice(tab))
  const how = c
    ? [
        t(c.fixed ? 'sc.fixed' : c.pinned ? 'sc.pinned' : 'sc.follows'),
        t(c.read === 'whole' ? 'sc.readsAll' : 'sc.readsPart'),
      ].join(' · ')
    : ''
  const text = c
    ? [c.a.label, sideModelText(c)].join(' · ')
    : t(
        !none && w?.data?.accounts.some((x) => x.canAnswer)
          ? 'sc.whoPick'
          : none || w?.data || w?.error
            ? 'sc.whoNone'
            : 'sc.whoLoading',
      )
  drawIf(tab.els.who, JSON.stringify([lang, text, how, Boolean(S.state)]), () => [
    c ? badge(c.a.family, 'xs') : null,
    h(
      'span',
      { class: 'sc-who-t' },
      h('span', { class: 'sc-tab-t' }, text),
      how ? h('span', { class: 'sc-tab-t sc-how' }, how) : null,
    ),
    icon('chevron'),
  ])
  tab.els.who.setAttribute('aria-label', t('sc.whoLabel', { who: how ? text + ', ' + how : text }))
  const sees = c ? sideSees(c) : ''
  const line = tab.els.sees
  if ((line._drawn || '') !== sees)
    sideFold(line, () => drawIf(line, sees, () => (sees ? [h('p', { class: 'small sc-sees' }, sees)] : [])))
}
function sideWhoOpen(tab) {
  const w = sideWho(tab.ss)
  const old = w.data && (!sideChoice(tab) || (w.data.whole && !w.data.whole.can))
  if ((w.error || tab.tried || old) && !w.loading) sideWho(tab.ss, true)
  openPopover(tab.els.who, 'sc-who', t('sc.whoTitle'), () => sideWhoKids(tab))
  if (menu.el) menu.el._drawn = sideWhoKey(tab)
  sideModelsLoad(tab.ss)
}
function sideWhoAgain(tab) {
  sideWho(tab.ss, true)
  sideWhoRefresh()
}
function sideWhoKey(tab) {
  const w = sideWhos(tab.ss)
  const c = sideChoice(tab)
  const now = [c && [c.a.ref, c.pinned, c.fixed, c.model, c.effort, c.read], sidePinned(tab)]
  const shown = [w?.data, w?.error?.message, Boolean(w?.loading && (w.error || !w.data)), sidePics(tab)]
  return JSON.stringify([lang, now, shown, c && sc.models.get(sideKey(c.a))])
}
// WHY: a choice is read back while the user goes on to the next: the same answer draws nothing, and a list the user has
// open stays open; what is new is drawn once it is closed.
function sideWhoRefresh() {
  if (menu.kind !== 'sc-who') return
  const { el } = menu
  const tab = sc.cur?.front
  if (el && tab) {
    const key = sideWhoKey(tab)
    if (el._drawn === key) return
    const list = el.querySelector('.ui-menu:popover-open')
    if (list) return list.addEventListener('toggle', sideWhoRefresh, { once: true })
    el._drawn = key
  }
  const top = el?.querySelector('.sc-accts')?.scrollTop
  refreshPopover('sc-who')
  const again = top && el.querySelector('.sc-accts')
  if (again) again.scrollTop = top
}
async function sideModelsLoad(ss) {
  const c = ss.front && sideChoice(ss.front)
  if (!c) return
  const key = sideKey(c.a)
  const held = sc.models.get(key)
  const fresh = held?.models.length && Date.now() - held.at < SIDE_MODELS_MS
  if (sc.asked.has(key) || fresh) return
  sc.asked.add(key)
  const m = await api('/api/sidechat/models', { account: c.a.ref }).catch((e) => ({
    models: [],
    efforts: [],
    problem: e.message,
  }))
  sc.asked.delete(key)
  // WHY: a list that could not be read again is still better than none.
  if (m.models.length || !held?.models.length) sc.models.set(key, Object.assign({ at: Date.now() }, m))
  const now = sc.cur?.front && sideChoice(sc.cur.front)
  if (!now || sideKey(now.a) !== key) return
  sideWhoRefresh()
  // WHY: ADR-0150: a model may not have the effort in use; what is sent then is another one, and must stand here first.
  if (sc.cur.front) sideDraw(sc.cur.front)
}
function sideCannot(x) {
  if (x.code === 'not-signed-in') return t('sc.whyLogin')
  return t(x.code === 'api-unsupported' ? 'sc.whyCodexApi' : 'sc.whyNone')
}
const sideUsed = (x) =>
  x.api
    ? t('sc.ownKey')
    : x.usedPercent === undefined
      ? t('sc.useUnknown')
      : t('sc.used', { n: x.usedPercent })
// WHY: ADR-0150: drawing only reads what is held. A draw that asked would be drawn again by the answer, without an end.
function sideWhoKids(tab) {
  const w = sideWhos(tab.ss)
  const d = w?.data
  if (w?.error && !w.loading) return [errorNote(w.error, () => sideWhoAgain(tab))]
  if (!d || (w.error && w.loading))
    return [h('p', { class: 'sc-wait small muted' }, spinner(), t('sc.whoLoading'))]
  const c = sideChoice(tab)
  const own = tab.ss.s.family
  const fams = [...new Set(d.accounts.map((x) => x.family))].sort(
    (x, y) => Number(y === own) - Number(x === own),
  )
  const out = [h('p', { class: 'small muted' }, t('sc.whoTitle'))]
  if (d.reason && !c)
    out.push(
      h(
        'p',
        { class: 'note note-warn small' },
        d.reason.code === 'cannot-answer' ? t('sc.whoChoose') : sideWhy(tab, d.reason, null),
      ),
    )
  // WHY: "nobody can answer" is over once the user has said who does; the button then says who.
  const choose = (what) => {
    if (!sideShownChoice(tab)) tab.error = null
    sideChoose(tab, what)
  }
  const { follow } = d
  const led = follow && d.accounts.find((x) => x.ref === follow.account)
  const on = Boolean(c && !c.pinned && !c.fixed)
  const pin = sidePinned(tab)
  const old = tab.turns.some((x) => x.status === 'done' && x.files?.some(sideIsPic))
  out.push(
    h(
      'button',
      {
        class: 'menu-item sc-acct sc-follow',
        type: 'button',
        'aria-pressed': String(on),
        // ADR-0161: a pin can be taken back also while nobody of the session's own service can answer.
        disabled: !led && !pin,
        'data-key': 'sc-follow',
        onclick: () => choose({ follow: true }),
      },
      badge(led?.family || own, 'xs'),
      h(
        'span',
        { class: 'sc-who-t' },
        h('span', { class: 'sc-tab-t' }, t('sc.follow')),
        led
          ? h(
              'span',
              { class: 'sc-tab-t sc-how' },
              [led.ref === d.source.ref ? '' : led.label, sideModelText(led.api ? led : follow)]
                .filter(Boolean)
                .join(' · '),
            )
          : null,
      ),
      on ? icon('check') : null,
    ),
    h(
      'p',
      { class: 'small muted sc-or' },
      t(d.source.api ? 'sc.pinHintOne' : 'sc.pinHint', { tool: d.source.familyTitle }),
    ),
    h(
      'div',
      { class: 'sc-accts' },
      fams.map((f) => {
        const list = d.accounts.filter((x) => x.family === f)
        return [
          list.every((x) => !x.canAnswer || x.api || sideCompany(x) === sideCompany(d.source))
            ? null
            : h(
                'p',
                { class: 'small muted sc-vendor' },
                t('sc.whoOther', { company: SIDE_COMPANY[String(f)] || list[0].familyTitle }),
              ),
          list.map((x) =>
            h(
              'button',
              {
                class: 'menu-item sc-acct',
                type: 'button',
                'aria-pressed': String(Boolean(c?.pinned && c.a === x)),
                disabled: !x.canAnswer,
                'data-key': 'sc-acct-' + x.ref,
                // WHY: chosen again, it would lose the model picked with it.
                onclick: () =>
                  pin?.account === x.ref ? sideChoseAgain(tab, pin) : choose({ account: x.ref }),
              },
              badge(x.family, 'xs'),
              h('span', { class: 'sc-tab-t' }, x.label),
              h(
                'span',
                { class: 'small muted sc-acct-why' },
                !x.canAnswer
                  ? sideCannot(x)
                  : x.images === false && (sidePics(tab) || old)
                    ? t('sc.noPics')
                    : sideUsed(x),
              ),
              c?.pinned && c.a === x ? icon('check') : null,
            ),
          ),
        ]
      }),
    ),
  )
  if (c) out.push(h('div', { class: 'sc-models' }, sideModelKids(tab, c)))
  if (c && d.whole) out.push(sideReadKids(tab, c, d.whole))
  return out
}
function sideReadKids(tab, c, whole) {
  const can = whole.can && !c.fixed && whole.account === c.a.ref && whole.model === c.model
  const pick = (read) =>
    h(
      'button',
      {
        class: 'seg-btn',
        type: 'button',
        'aria-pressed': String(c.read === read),
        disabled: read === 'whole' && !can,
        'data-key': 'sc-read-' + read,
        onclick: () =>
          c.read === read ? c.fixed || sideChoseAgain(tab, { read }) : sideChoose(tab, { read }),
      },
      t(read === 'whole' ? 'sc.readWhole' : 'sc.readPart'),
    )
  return h(
    'div',
    { class: 'sc-read' },
    h(
      'div',
      { class: 'sc-field' },
      h('span', { class: 'small muted' }, t('sc.read')),
      h('div', { class: 'seg', role: 'group', 'aria-label': t('sc.read') }, pick('whole'), pick('part')),
    ),
    h(
      'p',
      { class: 'small muted' },
      t(
        !whole.can
          ? 'sc.noWhole.' + whole.why
          : !can
            ? c.fixed
              ? 'sc.noWhole.failed'
              : 'sc.noWhole.other'
            : c.read === 'whole'
              ? 'sc.readWholeNote'
              : 'sc.readPartNote',
      ),
    ),
  )
}
function sideModelKids(tab, c) {
  const m = sc.models.get(sideKey(c.a))
  if (!m) return h('p', { class: 'sc-wait small muted' }, spinner(), h('span', null, t('sc.model')))
  const has = (model) => sideEfforts(m, model)
  const change = (k) => (e) => {
    const value = e.target.value.trim()
    const model = k === 'model' ? value : c.model
    const effort = k === 'model' ? sideEffort(has(value), c.effort) : value
    sideChoose(tab, Object.assign({ account: c.a.ref, effort }, model ? { model } : {}))
  }
  const field = (label, ctl) =>
    h('div', { class: 'sc-field' }, h('span', { class: 'small muted' }, label), ctl)
  // WHY: An API account has one model, its own; the core refuses any other.
  if (!m.efforts.length && m.models.length <= 1 && !m.problem)
    return [
      c.model ? field(t('sc.model'), h('code', { class: 'small' }, c.model)) : null,
      h('p', { class: 'small muted' }, t('sc.apiNote')),
    ]
  const now = m.models.find((x) => x.id === c.model)
  const efforts = has(c.model)
  const name = h('input', { type: 'text', class: 'sc-name', 'aria-label': t('sc.modelName'), value: c.model })
  name.addEventListener('change', change('model'))
  const models = c.model && !now ? [{ id: c.model }].concat(m.models) : m.models
  return [
    m.problem ? h('p', { class: 'small muted' }, t('sc.modelsNone', { tool: c.a.familyTitle })) : null,
    field(
      t('sc.model'),
      m.models.length
        ? selectMenu(
            {
              class: 'tb-select',
              'aria-label': t('sc.model'),
              'data-key': 'sc-model',
              onchange: change('model'),
            },
            c.model ? null : h('option', { value: '', selected: true }, t('sc.default')),
            models.map((x) => h('option', { value: x.id, selected: x.id === c.model }, x.title || x.id)),
          )
        : name,
    ),
    efforts.length
      ? field(
          t('sc.effort'),
          selectMenu(
            {
              class: 'tb-select',
              'aria-label': t('sc.effort'),
              'data-key': 'sc-effort',
              onchange: change('effort'),
            },
            efforts.includes(c.effort) ? null : h('option', { value: '', selected: true }, t('sc.default')),
            efforts.map((x) => h('option', { value: x, selected: x === c.effort }, sideEffortName(x))),
          ),
        )
      : null,
  ]
}

// ADR-0150: Beside the conversation where there is room, over it where there is not (page-styles.ts, .dialog-split). From a
// session's row the reader opens with it at once, at its final size, and both sides fill in.
function openSideAsk(s) {
  if (BOOT.readOnly || dlg.el?.open) return
  closeMenu()
  const now = { sessionId: s.sessionId, account: s.account, family: s.family }
  hv.s = Object.assign({ accountLabel: s.accountLabel, title: s.title }, now)
  hv.data = null
  hv.error = null
  hv.open = {}
  hv.parts = null
  ensureDialog()
  sideOpen(hv.s)
  renderHistoryView()
  showDialog('history')
  void readerLoad()
  sideReady()
}
function sideOpen(s) {
  sc.cur = sideOf(s)
  sideBuild(sc.cur)
  sideRender()
  sideStrip(sc.cur)
  sideWho(sc.cur, true)
  try {
    sessionStorage.setItem(SIDE_OPEN_KEY, JSON.stringify(s))
  } catch {}
  dlg.onClose = () => {
    const ss = sc.cur
    sc.cur = null
    sideLight()
    if (ss) {
      ss.want = ''
      ss.quote = null
    }
    sideRest()
    try {
      sessionStorage.removeItem(SIDE_OPEN_KEY)
    } catch {}
    if (ss) {
      for (const x of ss.tabs) clearTimeout(x.slow)
      ss.els = null
    }
    renderSessionsPage()
  }
}
function sideReady() {
  const ss = sc.cur
  const mac = li.menubar
  if (!mac.status && !mac.loading && !mac.error) void loadLoginItem('menubar')
  void sideLoad(ss).then(() => {
    if (sc.cur === ss && document.documentElement.dataset.width !== 'phone') ss.front?.els?.input.focus()
  })
}
// WHY: From the reader already open, the conversation being read stays exactly where it is. The side chat goes into the
// free room on its right; where there is too little, it lies over the reader and has a way back.
const SIDE_MIN = 300
function openAskHere() {
  const el = dlg.el
  if (sc.cur) {
    el.classList.add('side-on')
    if (sc.cur.front) sideDraw(sc.cur.front)
    sc.cur.front?.els?.input.focus()
    return
  }
  const box = el.querySelector('.hv-msgs')
  const top = box?.scrollTop
  const at = el.getBoundingClientRect()
  const s = hv.data.session
  sideOpen({
    sessionId: s.sessionId,
    account: s.account,
    family: s.family,
    accountLabel: s.accountLabel,
    title: s.title,
  })
  const room = Math.min(480, innerWidth - at.right - 24)
  el.classList.add('dialog-beside', 'side-on')
  el.classList.toggle('is-over', room < SIDE_MIN)
  el.style.setProperty('--at-left', at.left + 'px')
  el.style.setProperty('--at-top', at.top + 'px')
  el.style.setProperty('--at-width', at.width + 'px')
  el.style.setProperty('--at-height', at.height + 'px')
  el.style.setProperty('--sc-room', Math.max(0, room) + 'px')
  el.append(sc.cur.els.root)
  if (box) box.scrollTop = top
  if (!REDUCED) sc.cur.els.root.classList.add('sc-in')
  sideReady()
}
// WHY: The kept place belongs to the window size it was measured in.
addEventListener('resize', () => {
  if (!dlg.el?.classList.contains('dialog-beside')) return
  dlg.el.classList.remove('dialog-beside', 'is-over')
  dlg.el.classList.add('dialog-split')
})
// WHY: After a reload the side chat that was open opens again, so an answer on its way goes on where it was.
function sideAfterReload() {
  if (BOOT.readOnly || curPage !== 'sessions') return
  let s = null
  try {
    s = JSON.parse(sessionStorage.getItem(SIDE_OPEN_KEY) || 'null')
  } catch {}
  if (s && typeof s.sessionId === 'string' && typeof s.account === 'string') openSideAsk(s)
}
function sideHint(s) {
  const mark = sideMark(s.side, sideKept.seen)
  return mark ? t(mark === 'busy' ? 'sc.answering' : 'sc.ready') : ''
}
function askButton(s, cls) {
  const mark = sideMark(s.side, sideKept.seen)
  const label = t('sc.askLabel', { label: s.label || s.title || s.accountLabel })
  return h(
    'button',
    {
      class: 'btn btn-sm ' + cls + (mark ? ' is-' + mark : ''),
      type: 'button',
      'data-key': 'sess-ask-' + s.sessionId,
      'aria-label': mark ? label + '. ' + t(mark === 'busy' ? 'sc.askBusy' : 'sc.askNew') : label,
      'data-tip': mark ? t(mark === 'busy' ? 'sc.askBusy' : 'sc.askNew') : null,
      onclick: () => openSideAsk(s),
    },
    mark === 'busy' ? spinner() : icon('messages'),
    h('span', null, t('sc.ask')),
    mark === 'new' ? h('span', { class: 'sc-dot', 'aria-hidden': 'true' }) : null,
  )
}

// ---------- send to a session (spec §3.32 step 2) ----------
// "Send to it": a few words and up to 5 screenshots for one Live Session. The text box is made once per opening and
// kept across every redraw of the dialog, so a language switch keeps what is typed; the Sessions list renewing behind
// it never touches the dialog. Screenshots upload at once, images only, so a refusal is named right away.
let sd = null
const MOD_KEY = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+'
function sendName(s) {
  const p = sessionLabelParts(s)
  return p.title ? p.account + ' · ' + p.title : p.account
}
function openSend(s) {
  if (BOOT.readOnly) return
  closeMenu()
  const text = h('textarea', {
    id: 'sd-text',
    class: 'ask-text',
    rows: '4',
    maxlength: '8000',
    placeholder: t('send.ph'),
    'aria-label': t('send.textLabel'),
    'aria-describedby': 'sd-keys',
  })
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      sendNow()
    }
  })
  text.addEventListener('input', () => {
    if (sd?.empty) {
      sd.empty = false
      renderSend()
    }
  })
  sd = {
    s,
    files: [],
    notes: [],
    busy: false,
    empty: false,
    result: null,
    error: null,
    els: { text, files: h('div', { class: 'ask-files-wrap' }) },
  }
  showDialog('send')
  hookDrops()
  const mine = sd
  dlg.onClose = () => {
    mine.files.forEach((f) => {
      if (f.xhr) f.xhr.abort()
    })
    // Screenshots never sent are freed now; the server clears any that are left after a day anyway.
    const ids = mine.files.filter((f) => f.id && !f.sent).map((f) => f.id)
    if (ids.length) api('/api/ask/attach/remove', { ids }).catch(() => {})
    if (sd === mine) sd = null
  }
  renderSend()
  text.focus()
}
function renderSend() {
  if (!sd || dlg.kind !== 'send') return
  const el = dlg.el
  const name = sendName(sd.s)
  const focused = document.activeElement === sd.els.text
  const body = []
  const foot = []
  if (sd.result) {
    body.push(sendResult(name))
    foot.push(h('button', { class: 'btn', type: 'button', onclick: sendAgain }, t('send.again')))
    // When a line waits to be pasted, "Copy this line" is the one primary action.
    const v = sendResultView(sd.result.message, Boolean(sd.result.orca))
    const paste =
      ((v.kind === 'paste' || v.kind === 'stored') && v.pasteText) || (v.kind === 'approve' && !BOOT.readOnly)
    foot.push(
      h(
        'button',
        { class: paste ? 'btn' : 'btn btn-primary', type: 'button', onclick: () => el.close() },
        t('btn.close'),
      ),
    )
  } else {
    const uploading = sd.files.some((f) => f.status === 'uploading')
    body.push(h('p', { class: 'muted small' }, t('send.intro')))
    body.push(
      h(
        'div',
        { class: 'field' },
        sd.els.text,
        sd.empty
          ? h('p', { class: 'field-error', role: 'status' }, t('send.empty'))
          : h('p', { class: 'small muted', id: 'sd-keys' }, t('send.keys', { keys: MOD_KEY + 'Enter' })),
      ),
    )
    body.push(sendAttachField())
    if (sd.error) body.push(errorNote(sd.error, sd.error.retryable ? sendNow : null))
    foot.push(
      h(
        'button',
        { class: 'btn', type: 'button', disabled: sd.busy, onclick: () => el.close() },
        t('btn.cancel'),
      ),
    )
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary send-go',
          type: 'button',
          disabled: sd.busy,
          'aria-busy': sd.busy ? 'true' : null,
          onclick: sendNow,
        },
        sd.busy ? spinner() : icon('send'),
        t(sd.busy ? (uploading ? 'send.waiting' : 'send.sending') : 'send.send'),
      ),
    )
  }
  setKids(el, dialogFrame(t('send.title', { name }), sd.s.family, body, foot))
  if (focused) sd.els.text.focus()
}
function sendAttachField() {
  const input = h('input', {
    type: 'file',
    multiple: true,
    accept: 'image/png,image/jpeg,image/gif,image/webp',
    class: 'sr-only',
    tabindex: '-1',
    'aria-hidden': 'true',
  })
  input.addEventListener('change', () => {
    sendAddFiles(Array.from(input.files || []))
    input.value = ''
  })
  renderSendFiles()
  return h(
    'div',
    { class: 'field ask-attach' },
    h(
      'div',
      { class: 'ask-attach-row' },
      h(
        'button',
        { class: 'btn btn-sm', type: 'button', disabled: sd.busy, onclick: () => input.click() },
        icon('image'),
        t('send.attach'),
      ),
      h('span', { class: 'small muted' }, t('send.attachHint', { keys: MOD_KEY + 'V' })),
      input,
    ),
    sd.els.files,
  )
}
function renderSendFiles() {
  const box = sd?.els.files
  if (!box) return
  const tiles = sd.files.map((f) => {
    let face = null
    if (f.status === 'uploading') face = h('div', { class: 'ask-file-face' }, spinner())
    else if (f.status === 'error') face = h('div', { class: 'ask-file-face' }, icon('alert'))
    else if (f.thumb) face = h('img', { class: 'ask-file-img', src: f.thumb, alt: f.name })
    else face = h('div', { class: 'ask-file-face' }, icon('image'))
    return h(
      'li',
      { class: 'ask-file' + (f.status === 'error' ? ' is-error' : ''), 'data-enter': 'sd-' + f.key },
      face,
      h('span', { class: 'ask-file-name small', title: f.name }, f.name),
      h('span', { class: 'small muted' }, fileSize(f.bytes || f.size)),
      f.status === 'error' && f.file
        ? h(
            'button',
            {
              class: 'icon-btn ask-file-retry',
              type: 'button',
              disabled: sd.busy,
              'aria-label': t('send.retry', { name: f.name }),
              'data-tip': t('send.retry', { name: f.name }),
              onclick: () => sendRetryFile(f),
            },
            icon('refresh'),
          )
        : null,
      h(
        'button',
        {
          class: 'icon-btn ask-file-x',
          type: 'button',
          disabled: sd.busy,
          'aria-label': t('send.remove', { name: f.name }),
          onclick: () => sendRemoveFile(f),
        },
        icon('x'),
      ),
    )
  })
  swapKids(box, [
    tiles.length ? h('ul', { class: 'ask-files', 'aria-label': t('send.attach') }, tiles) : null,
    sd.files.filter((f) => f.status === 'error').map((f) => h('p', { class: 'field-error' }, f.error)),
    sd.notes.map((n) => h('p', { class: 'field-error' }, n)),
  ])
}
function sendAddFiles(list) {
  if (!sd || sd.result || sd.busy || !list.length) return
  sd.notes = []
  for (const file of list) {
    const name = file.name || 'image'
    // A screenshot whose upload broke still holds its place, as it can go up again.
    const why = sendFileProblem(file, sd.files.filter((f) => f.status !== 'error' || f.file).length)
    if (why === 'send.max') {
      sd.notes.push(t(why, { name }))
      continue
    }
    const f = {
      key: Math.random().toString(36).slice(2),
      name,
      size: file.size,
      bytes: 0,
      status: why ? 'error' : 'uploading',
      id: null,
      thumb: null,
      error: why ? t(why, { name }) : '',
      xhr: null,
      done: null,
      sent: false,
    }
    sd.files.push(f)
    if (!why) f.done = sendUpload(f, file, sd)
  }
  renderSendFiles()
}
// A screenshot whose upload broke (not one refused for its type or size) can go up again as it is.
function sendRetryFile(f) {
  if (!sd || sd.busy || !f.file) return
  const file = f.file
  Object.assign(f, { status: 'uploading', error: '', file: null })
  if (sd.error?.blocked) sd.error = null
  f.done = sendUpload(f, file, sd)
  renderSend()
}
function sendRemoveFile(f) {
  if (f.xhr) f.xhr.abort()
  if (f.id) api('/api/ask/attach/remove', { ids: [f.id] }).catch(() => {})
  sd.files = sd.files.filter((x) => x !== f)
  sd.notes = []
  // The note that held the send back goes once nothing failed is left.
  if (sd.error?.blocked && !sendBlock(sd.files)) {
    sd.error = null
    renderSend()
  } else renderSendFiles()
}
async function sendUpload(f, file, mine) {
  const path = '/api/sessions/attach'
  let r = await askPost(
    file,
    () => {},
    (x) => {
      f.xhr = x
    },
    path,
  )
  if (r.status === 403 && r.data && r.data.code === 'bad-token') {
    try {
      await refreshToken()
      r = await askPost(
        file,
        () => {},
        (x) => {
          f.xhr = x
        },
        path,
      )
    } catch {}
  }
  f.xhr = null
  if (r.status === -1 || sd !== mine) return
  if (r.status === 200 && r.data && r.data.id) {
    f.id = r.data.id
    f.bytes = r.data.bytes
    f.thumb = await thumbnail(file)
    f.status = 'ready'
  } else {
    f.status = 'error'
    f.error = t(
      r.status === 413
        ? 'send.tooBig'
        : r.status === 415
          ? 'send.notImage'
          : r.status === 507
            ? 'send.full'
            : 'send.failed',
      { name: f.name },
    )
    // Kept for "try again" only when sending the same file again can work.
    if (r.status !== 413 && r.status !== 415) f.file = file
  }
  if (sd === mine && dlg.kind === 'send') renderSendFiles()
}
async function sendNow() {
  if (!sd || sd.busy || sd.result) return
  const mine = sd
  const text = sd.els.text.value.trim()
  if (!text && !sd.files.length) {
    sd.empty = true
    renderSend()
    sd.els.text.focus()
    return
  }
  sd.busy = true
  sd.error = null
  dlg.busy = true
  renderSend()
  try {
    // A screenshot that already failed stops the send at once; then it waits for the ones still uploading, so the
    // message carries every one the person added, and checks again.
    const early = sendBlock(mine.files)
    if (early) throw Object.assign(new Error(t(early.key, { names: early.names })), { blocked: true })
    const pending = sd.files.filter((f) => f.status === 'uploading' && f.done).map((f) => f.done)
    if (pending.length) {
      await Promise.all(pending)
      if (sd === mine) renderSend()
    }
    // A screenshot that failed stops the send: the text and the failed tiles stay for a retry or a removal.
    const block = sendBlock(mine.files)
    if (block) throw Object.assign(new Error(t(block.key, { names: block.names })), { blocked: true })
    const ready = mine.files.filter((f) => f.status === 'ready')
    if (!text && !ready.length) throw new Error(t('send.empty'))
    const r = await api('/api/sessions/send', {
      sessionId: mine.s.sessionId,
      text,
      attachments: ready.map((f) => f.id),
    })
    ready.forEach((f) => {
      f.sent = true
    })
    mine.result = r
    ownMessage(mine.s.sessionId, {
      id: r.message.id,
      status: r.message.status,
      sentAt: r.message.sentAt,
      to: r.message.to,
      ...(messageToCheck(r.message.status) ? { pasteText: r.message.pasteText } : {}),
      ...(r.message.note ? { note: r.message.note } : {}),
    })
    renderSessionsPage()
  } catch (e) {
    mine.error = e
  }
  dlg.busy = false
  mine.busy = false
  if (sd === mine) renderSend()
}
// A newer answer about the Message the dialog shows (it was read) shows there too.
function sendSeen() {
  if (!sd?.result || dlg.kind !== 'send') return
  const m = sd.result.message
  const now = sp.msgs[sd.s.sessionId]
  if (
    now &&
    now.id === m.id &&
    (now.status !== m.status || Boolean(now.needsApproval) !== Boolean(m.needsApproval))
  ) {
    m.status = now.status
    m.needsApproval = now.needsApproval
    m.note = now.note
    renderSend()
  }
}
function sendResult(name) {
  const r = sd.result
  const v = sendResultView(r.message, Boolean(r.orca))
  const out = []
  if (v.kind === 'done')
    out.push(
      h('div', { class: 'note note-ok', role: 'status' }, icon('tick'), h('span', null, t(v.key, { name }))),
    )
  else
    out.push(
      h(
        'div',
        {
          class:
            'note' + (v.kind === 'paste' || v.kind === 'approve' || v.kind === 'unknown' ? ' note-warn' : ''),
          role: 'status',
        },
        h('b', null, t(v.key, { name })),
        v.reason ? h('span', { class: 'note-line' }, v.reason) : null,
      ),
    )
  if (v.hint) out.push(h('p', { class: 'note note-warn small' }, v.hint))
  if (v.kind === 'approve' && !BOOT.readOnly)
    out.push(
      h(
        'div',
        { class: 'pop-actions' },
        h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: openInbound }, t('inb.go')),
      ),
    )
  if ((v.kind === 'paste' || v.kind === 'stored') && v.pasteText) {
    const copy = h(
      'button',
      { class: 'btn btn-sm btn-primary', type: 'button' },
      icon('copy'),
      t('send.copyLine'),
    )
    copy.addEventListener('click', () => sessCopy(copy, v.pasteText, () => toast(t('send.copied', { name }))))
    out.push(
      h(
        'div',
        { class: 'send-line' },
        h('code', { class: 'send-line-text' }, v.pasteText),
        h(
          'div',
          { class: 'send-line-actions' },
          copy,
          v.jump
            ? h(
                'button',
                { class: 'btn btn-sm', type: 'button', onclick: () => jumpToOrca(sd.s) },
                icon('link'),
                t('send.jump'),
              )
            : null,
        ),
      ),
    )
  }
  // Not confirmed: the line is there for when it never shows up, never the next step, and never copied by itself.
  if (v.kind === 'unknown' && v.pasteText) {
    const copy = h('button', { class: 'btn btn-sm', type: 'button' }, icon('copy'), t('send.copyLine'))
    copy.addEventListener('click', () =>
      sessCopy(copy, v.pasteText, () => toast(t('send.copiedUnknown', { name }))),
    )
    out.push(
      h('p', { class: 'small muted' }, t('send.unknownCaution')),
      h(
        'div',
        { class: 'send-line' },
        h('code', { class: 'send-line-text' }, v.pasteText),
        h('div', { class: 'send-line-actions' }, copy),
      ),
    )
  }
  return out
}
function sendAgain() {
  if (!sd) return
  sd.result = null
  sd.error = null
  sd.files = []
  sd.notes = []
  sd.els.text.value = ''
  renderSend()
  sd.els.text.focus()
}

// New account. The form is built once per opening so typing keeps focus; only its derived parts re-render.
let nf = null
function familyStatus(f) {
  if (f.mainOnly) return 'main-only'
  const hasMain = S.state?.accounts.some((a) => a.family === f.id && a.isMain)
  if (hasMain) return 'ready'
  return f.installed ? 'no-main' : 'missing'
}
function openCreate(prefill) {
  if (BOOT.readOnly || !S.state) return
  const fams = S.state.families.slice().sort((x, y) => {
    const rank = (f) => ({ ready: 0, 'no-main': 1, missing: 2, 'main-only': 3 })[familyStatus(f)]
    return rank(x) - rank(y)
  })
  const ready = fams.filter((f) => familyStatus(f) === 'ready')
  const pick =
    prefill && ready.some((f) => f.id === prefill.family)
      ? prefill.family
      : prefs.family && ready.some((f) => f.id === prefs.family)
        ? prefs.family
        : ready.length
          ? ready[0].id
          : ''
  const pickFam = fams.find((f) => f.id === pick)
  // name / alias: what the user typed, or null while the field shows the suggestion (an emptied alias stays empty).
  nf = {
    fams,
    family: pick,
    api: Boolean(prefill?.api && !pickFam?.noApi),
    vendor: '',
    name: null,
    alias: null,
    creating: false,
    result: null,
    error: null,
    els: {},
  }
  showDialog('create')
  renderCreate()
  if (nf.els.name) {
    nf.els.name.focus()
    nf.els.name.select()
  }
}
function suggestionFor(fam) {
  return fam && S.state
    ? suggestName(S.state.accounts.filter((a) => a.family === fam).map((a) => a.name))
    : ''
}
function nameProblem() {
  const name = nf.els.name.value.trim()
  if (!name) return ''
  if (name === 'main') return t('nf.mainTaken')
  if (!NAME_RE.test(name)) return t('nf.badName')
  if (S.state?.accounts.some((a) => a.ref === nf.family + ':' + name))
    return t('nf.exists', { ref: nf.family + ':' + name })
  return ''
}
// The short command offered for the typed name: for an API account the Family's prefix and the Vendor (cc-ds), shown
// even when it cannot be used so the error under it says why; otherwise the Family's alias pattern (cc001… gives
// cc008), if it is usable. An API account never gets a numbered one.
function aliasSuggestion() {
  const name = nf.els.name.value.trim()
  if (!nf.family || !name || nameProblem()) return ''
  if (nf.api) return vendorAlias(S.state.accounts, nf.family, nf.vendor)
  const sug = suggestAlias(S.state.accounts, nf.family, name)
  return sug &&
    !aliasIssue(sug, BOOT.aliasPattern, BOOT.reservedAliases, S.state.configAliases, nf.family + ':' + name)
    ? sug
    : ''
}
function followAlias() {
  if (nf.alias !== null) return
  nf.els.alias.value = aliasSuggestion()
}
function aliasProblem() {
  const alias = nf.els.alias.value.trim()
  const ref = nf.family + ':' + nf.els.name.value.trim()
  const issue = aliasIssue(alias, BOOT.aliasPattern, BOOT.reservedAliases, S.state.configAliases, ref)
  if (issue === 'pattern') return t('nf.aliasBad')
  if (issue === 'reserved') return t('nf.aliasReserved', { alias })
  if (issue === 'taken') return t('nf.aliasTaken', { alias, ref: S.state.configAliases[alias] })
  return ''
}
function renderCreate() {
  const el = dlg.el
  if (nf.result) {
    setKids(el, createdView())
    return
  }
  const e = nf.els
  const sug = suggestionFor(nf.family)
  e.name = h('input', {
    id: 'nf-name',
    name: 'name',
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    placeholder: sug || 'work',
    maxlength: '32',
    'aria-label': t('nf.name'),
    'aria-describedby': 'nf-sug nf-err',
    'aria-invalid': 'false',
  })
  e.name.value = nf.name === null ? sug : nf.name
  e.alias = h('input', {
    id: 'nf-alias',
    name: 'alias',
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    placeholder: t('nf.aliasPh'),
    maxlength: '64',
    'aria-describedby': 'nf-alias-hint nf-alias-err',
    'aria-invalid': 'false',
  })
  e.aliasHint = h('p', { class: 'field-hint', id: 'nf-alias-hint' })
  e.aliasErr = h('p', { class: 'field-error', id: 'nf-alias-err', role: 'alert' })
  e.api = h('input', {
    id: 'nf-api',
    type: 'checkbox',
    'aria-label': t('nf.api'),
    'aria-controls': 'nf-vendor-field',
  })
  const noApi = Boolean(nf.family && family(nf.family).noApi)
  if (noApi) nf.api = false
  e.api.checked = nf.api
  e.api.disabled = noApi
  e.apiHint = h('span', { class: 'muted small' }, noApi ? t('nf.noApi') : t('nf.apiHint'))
  e.vendor = h('input', {
    id: 'nf-vendor',
    name: 'vendor',
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    placeholder: t('nf.vendorPh'),
    maxlength: '32',
    'aria-describedby': 'nf-vendor-hint',
  })
  e.vendor.value = nf.vendor
  // Grows in under "API key" when it is ticked; inert while folded, so Tab skips it.
  e.vendorField = h(
    'div',
    { class: 'reveal' + (nf.api ? ' is-open' : ''), id: 'nf-vendor-field', inert: nf.api ? undefined : true },
    h(
      'div',
      { class: 'reveal-in' },
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field', for: 'nf-vendor' }, h('span', null, t('nf.vendor')), e.vendor),
        h('p', { class: 'field-hint', id: 'nf-vendor-hint' }, t('nf.vendorHint')),
      ),
    ),
  )
  e.suggest = h('p', { class: 'field-hint', id: 'nf-sug' })
  e.error = h('p', { class: 'field-error', id: 'nf-err', role: 'alert' })
  e.preview = h('dl', { class: 'preview' })
  e.submit = h(
    'button',
    { class: 'btn btn-primary', type: 'submit', form: 'nf-form', 'aria-label': t('nf.create') },
    t('nf.create'),
  )
  e.name.addEventListener('input', () => {
    nf.name = e.name.value
    followAlias()
    validateCreate()
    renderPreview()
  })
  e.alias.addEventListener('input', () => {
    nf.alias = e.alias.value
    validateCreate()
    renderPreview()
  })
  e.vendor.addEventListener('input', () => {
    nf.vendor = e.vendor.value
    followAlias()
    validateCreate()
    renderPreview()
  })
  e.api.addEventListener('change', () => {
    nf.api = e.api.checked
    e.vendorField.classList.toggle('is-open', nf.api)
    e.vendorField.inert = !nf.api
    // A refusal was about the old choice; the hint under it no longer applies.
    if (e.errNote) {
      e.errNote.remove()
      e.errNote = null
      nf.error = null
    }
    followAlias()
    validateCreate()
    renderPreview()
  })
  const cards = nf.fams.map((f) => {
    const st = familyStatus(f)
    const input = h('input', {
      type: 'radio',
      name: 'nf-family',
      value: f.id,
      class: 'sr-only',
      disabled: st !== 'ready',
      'aria-label': f.title,
    })
    input.checked = f.id === nf.family
    input.addEventListener('change', () => {
      // A name the user has not changed follows the Family: Claude's next free name differs from Cursor's.
      const typed = e.name.value.trim()
      const untouched = nf.name === null || !typed || typed === suggestionFor(nf.family)
      nf.family = f.id
      const famNoApi = Boolean(f.noApi)
      e.api.disabled = famNoApi
      if (famNoApi && nf.api) {
        nf.api = false
        e.api.checked = false
        e.vendorField.classList.remove('is-open')
        e.vendorField.inert = true
      }
      e.apiHint.textContent = famNoApi ? t('nf.noApi') : t('nf.apiHint')
      if (untouched) {
        nf.name = null
        e.name.value = suggestionFor(f.id)
        e.name.placeholder = e.name.value || 'work'
      }
      followAlias()
      validateCreate()
      renderPreview()
    })
    const n = S.state.accounts.filter((a) => a.family === f.id).length
    const sub =
      st === 'ready'
        ? tn('nf.accounts', n)
        : st === 'main-only'
          ? t('nf.mainOnly')
          : st === 'no-main'
            ? tx('nf.runOnce', { bin: h('code', null, f.bin) })
            : t(f.brokenBin ? 'nf.broken' : 'nf.notInstalled')
    return h(
      'label',
      { class: 'fam-card' + (st === 'ready' ? '' : ' is-off') },
      input,
      badge(f.id, 'sm'),
      h(
        'span',
        { class: 'fam-text' },
        h('span', { class: 'fam-title' }, f.title),
        h('span', { class: 'fam-sub' }, sub),
      ),
    )
  })
  e.errNote = nf.error
    ? errorNote(nf.error, create, nf.error.code === 'create-refused' && !nf.api ? t('nf.refusedApi') : null)
    : null
  const body = h(
    'form',
    {
      id: 'nf-form',
      class: 'form',
      novalidate: true,
      onsubmit: (ev) => {
        ev.preventDefault()
        create()
      },
    },
    h('p', { class: 'muted small' }, t('nf.intro')),
    h(
      'fieldset',
      { class: 'field fam-field' },
      h('legend', null, t('nf.tool')),
      h(
        'div',
        { class: 'fam-grid' },
        cards,
        h(
          'button',
          {
            class: 'fam-card fam-other',
            type: 'button',
            onclick: () => openAsk({ task: 'host', context: { version: BOOT.version } }),
          },
          h('span', { class: 'badge badge-sm badge-logo', 'aria-hidden': 'true' }, icon('plus')),
          h(
            'span',
            { class: 'fam-text' },
            h('span', { class: 'fam-title' }, t('ask.otherTool')),
            h('span', { class: 'fam-sub' }, t('ask.otherToolSub')),
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'field' },
      h('label', { class: 'field', for: 'nf-name' }, h('span', null, t('nf.name')), e.name),
      e.suggest,
    ),
    // The first screen asks only for the tool and a name; the rest waits behind "More options".
    // "API key" comes before the short command: its Vendor names the short command (cc-ds).
    h(
      'details',
      { class: 'more-opts', open: nf.api || Boolean(nf.alias) || Boolean(nf.error) || undefined },
      h('summary', null, t('nf.more')),
      h(
        'div',
        null,
        h(
          'div',
          { class: 'check-row' },
          h('label', { class: 'check' }, e.api, h('span', null, h('b', null, t('nf.api')), e.apiHint)),
          tip('api'),
        ),
        e.vendorField,
      ),
      h(
        'div',
        { class: 'field' },
        h(
          'label',
          { class: 'field', for: 'nf-alias' },
          h('span', null, t('nf.alias'), ' ', h('span', { class: 'muted small' }, t('nf.optional'))),
          e.alias,
        ),
        e.aliasHint,
        e.aliasErr,
      ),
      e.preview,
    ),
    e.error,
    e.errNote,
    h(
      'p',
      { class: 'small ask-setup' },
      h(
        'button',
        {
          class: 'link-btn',
          type: 'button',
          onclick: () =>
            openAsk({
              task: 'account',
              context: nf.family ? { family: nf.family, version: BOOT.version } : { version: BOOT.version },
            }),
        },
        icon('bot'),
        t('ask.setUp'),
      ),
    ),
  )
  setKids(
    el,
    dialogFrame(t('nf.title'), null, body, [
      h('button', { class: 'btn', type: 'button', onclick: () => el.close() }, t('btn.cancel')),
      e.submit,
    ]),
  )
  if (nf.alias === null) followAlias()
  else e.alias.value = nf.alias
  validateCreate()
  if (!nf.family) e.error.textContent = t('nf.noReady')
  renderPreview()
}
// Create stays off until the name is usable; the message under the field says why.
function validateCreate() {
  const e = nf.els
  const msg = nameProblem()
  const name = e.name.value.trim()
  e.name.classList.toggle('invalid', Boolean(msg))
  e.name.setAttribute('aria-invalid', String(Boolean(msg)))
  e.error.textContent = msg
  const sug = suggestionFor(nf.family)
  e.suggest.textContent = sug && name === sug ? t('nf.suggested') : ''
  const aliasMsg = aliasProblem()
  const alias = e.alias.value.trim()
  e.alias.classList.toggle('invalid', Boolean(aliasMsg))
  e.alias.setAttribute('aria-invalid', String(Boolean(aliasMsg)))
  e.aliasErr.textContent = aliasMsg
  e.aliasHint.textContent = aliasHintText(alias)
  if (!nf.creating) e.submit.disabled = Boolean(msg) || Boolean(aliasMsg) || !name || !nf.family
  return msg || aliasMsg
}
// What the line under the short command says: where a suggestion came from, or, for an API account without a
// Vendor yet, that typing one gives cc-<vendor>.
function aliasHintText(alias) {
  const host = nf.family ? family(nf.family).title : ''
  if (alias && alias === aliasSuggestion())
    return t(nf.api ? 'nf.aliasVendor' : 'nf.aliasSuggested', { host })
  const example =
    nf.api && nf.family ? vendorAlias(S.state.accounts, nf.family, '<' + t('nf.vendorWord') + '>') : ''
  if (example && !alias && !nf.vendor.trim()) return t('nf.aliasVendorTip', { example })
  return t('nf.aliasHint')
}
function renderPreview() {
  const name = nf.els.name.value.trim()
  const ok = name && !nameProblem() && nf.family
  const shown = ok ? name : '<' + t('nf.namePh') + '>'
  const dir = nf.family ? newAccountDir(S.state.accounts, nf.family, shown, family(nf.family)?.layout) : null
  const alias = nf.els.alias.value.trim()
  const run = nf.family ? 'sideby run ' + nf.family + ':' + shown : '—'
  setKids(nf.els.preview, [
    dir ? [h('dt', null, t('nf.dir')), h('dd', { class: 'mono' }, dir)] : null,
    h('dt', null, t('nf.launch')),
    alias && !aliasProblem() && nf.family
      ? h(
          'dd',
          null,
          h('span', { class: 'mono' }, alias),
          h('span', { class: 'muted small' }, ' ' + t('nf.or') + ' '),
          h('span', { class: 'mono' }, run),
        )
      : h('dd', { class: 'mono' }, run),
  ])
  nf.els.preview.classList.toggle('is-draft', !ok)
}
async function create() {
  if (nf.creating) return
  const name = nf.els.name.value.trim()
  const alias = nf.els.alias.value.trim()
  const aliasMsg = aliasProblem()
  const msg = nameProblem() || (nf.family ? '' : t('nf.noReady')) || (name ? '' : t('nf.enterName'))
  validateCreate()
  if (msg) {
    nf.els.error.textContent = msg
    nf.els.name.focus()
    return
  }
  if (aliasMsg) {
    nf.els.alias.focus()
    return
  }
  nf.creating = true
  nf.error = null
  dlg.busy = true
  nf.els.submit.disabled = true
  nf.els.submit.setAttribute('aria-busy', 'true')
  nf.els.submit.replaceChildren(spinner(), t('nf.creating'))
  labelFromText(nf.els.submit)
  try {
    nf.result = await api(
      '/api/accounts',
      alias
        ? { family: nf.family, name, api: nf.els.api.checked, alias }
        : { family: nf.family, name, api: nf.els.api.checked },
    )
    toast(t(nf.result.ok ? 'toast.created' : 'toast.createdProblems', { ref: nf.result.account.ref }), {
      kind: nf.result.ok ? 'ok' : 'info',
    })
    ui.highlight = nf.result.account.ref
    dlg.onClose = () => {
      if (ui.highlight) flashRow(ui.highlight)
    }
    load({ check: true })
  } catch (e) {
    nf.error = e
  }
  nf.creating = false
  dlg.busy = false
  renderCreate()
  if (!nf.result && nf.els.name) {
    nf.els.name.value = name
    nf.alias = alias
    nf.els.alias.value = alias
    validateCreate()
    renderPreview()
    // A refused subscription account is usually fixed by turning on "API key account".
    if (nf.error && nf.error.code === 'create-refused' && !nf.api) nf.els.api.focus()
    else if (nf.error && nf.error.code === 'alias-invalid') nf.els.alias.focus()
    else nf.els.name.focus()
  }
}
function stepRow(s) {
  const fill = /^fill in (.+)$/.exec(s)
  if (fill) return h('li', null, h('span', null, t('nf.fillIn')), codeCopy(fill[1]))
  if (s.startsWith('sideby ')) return h('li', null, codeCopy(s))
  return h('li', null, s)
}
function createdView() {
  const r = nf.result
  const failed = r.steps.filter((s) => !s.ok)
  // An incomplete account creation is not shown as a success.
  const body = h(
    'div',
    { class: 'created', role: 'status' },
    r.ok
      ? h(
          'div',
          { class: 'created-head' },
          h('span', { class: 'check-icon', 'aria-hidden': 'true' }, '✓'),
          h('span', null, tx('nf.created', { ref: h('b', { class: 'mono' }, r.account.ref) })),
        )
      : h(
          'div',
          { class: 'created-head' },
          h('span', { class: 'warn-icon', 'aria-hidden': 'true' }, '!'),
          h('span', null, tx('nf.createdProblems', { ref: h('b', { class: 'mono' }, r.account.ref) })),
        ),
    failed.length || r.hookErrors.length
      ? h(
          'div',
          { class: 'note note-warn' },
          failed.map((s) => h('span', { class: 'small' }, s.item + colon() + (s.message || 'failed'))),
          r.hookErrors.map((e) => h('span', { class: 'small' }, 'plugin ' + e.plugin + colon() + e.message)),
        )
      : null,
    r.account.dir
      ? h(
          'p',
          { class: 'small' },
          h('span', { class: 'muted' }, t('nf.dir') + ' '),
          h('code', null, r.account.dir),
        )
      : null,
    r.alias?.added
      ? h(
          'div',
          { class: 'small created-alias' },
          h('span', { class: 'muted' }, t('nf.alias') + ' '),
          codeCopy(r.alias.name),
          h('span', { class: 'muted' }, ' ' + t('nf.aliasNewShell')),
        )
      : null,
    r.alias?.added ? shellSetupNote() : null,
    r.alias && !r.alias.added
      ? h(
          'div',
          { class: 'note note-warn' },
          h('b', null, t('nf.aliasNotAdded')),
          ' ',
          h('span', { class: 'small' }, r.alias.message || ''),
        )
      : null,
    (r.shellInitFiles || []).map((f) =>
      f.ok
        ? h(
            'p',
            { class: 'muted small' },
            t(f.action === 'unchanged' ? 'nf.shellFileSame' : 'nf.shellFileUpdated', { file: f.path }),
          )
        : h('div', { class: 'note note-warn' }, h('span', { class: 'small' }, f.message)),
    ),
    h('p', { class: 'muted small' }, t('nf.next')),
    h('ol', { class: 'steps' }, r.nextSteps.map(stepRow)),
  )
  const made = S.state?.accounts.find((x) => x.ref === r.account.ref)
  const keyNow =
    r.account.kind === 'api' || (made && keyable(made))
      ? { ref: r.account.ref, family: r.account.family, kind: r.account.kind }
      : null
  return dialogFrame(t('nf.title'), r.account.family, body, [
    h(
      'button',
      { class: 'btn', type: 'button', onclick: () => openCreate({ family: r.account.family, api: nf.api }) },
      t('nf.another'),
    ),
    keyNow
      ? h(
          'button',
          { class: 'btn', type: 'button', onclick: () => openKey(keyNow) },
          icon('key'),
          t('menu.enterKey'),
        )
      : null,
    h('button', { class: 'btn btn-primary', type: 'button', onclick: () => dlg.el.close() }, t('btn.done')),
  ])
}

// Quota setup: preview the diff, apply, then offer Undo (teardown) in the toast.
let qs = null
function diffView(diff, cls = undefined) {
  return h(
    'pre',
    { class: 'diff' + (cls ? ' ' + cls : '') },
    diff.split('\n').map((l) =>
      h(
        'span',
        {
          class: l.startsWith('@@')
            ? 'hunk'
            : l.startsWith('+') && !l.startsWith('+++')
              ? 'add'
              : l.startsWith('-') && !l.startsWith('---')
                ? 'del'
                : null,
        },
        l || ' ',
      ),
    ),
  )
}
async function openSetup(fam) {
  if (BOOT.readOnly) return
  qs = { family: fam, loading: true }
  showDialog('setup')
  renderSetup()
  try {
    const r = await api('/api/quota/setup', { family: fam })
    if (qs && qs.family === fam) qs = { family: fam, plan: r.plan, summary: r.summary }
  } catch (e) {
    if (qs && qs.family === fam) qs = { family: fam, error: e }
  }
  if (dlg.kind === 'setup') renderSetup()
}
function renderSetup() {
  const fam = family(qs.family)
  const body = []
  const foot = []
  if (qs.loading) body.push(h('p', { class: 'muted' }, spinner(), ' ', t('qs.preparing')))
  // With a plan on screen, its Apply button is the retry.
  if (qs.error) body.push(errorNote(qs.error, qs.plan ? null : () => openSetup(qs.family)))
  if (qs.plan) {
    const p = qs.plan
    if (p.status === 'enabled') body.push(h('p', null, p.message || t('qs.alreadyOn', { host: fam.title })))
    else if (p.status === 'blocked') body.push(h('p', { class: 'note note-warn' }, p.message))
    else {
      // An update adds one key to a setup that is already on; its own message says what that key does.
      body.push(h('p', { class: 'muted' }, p.upgrade ? p.message : qs.summary || p.message))
      if (p.file) body.push(h('p', { class: 'small' }, tx('qs.changes', { file: h('code', null, p.file) })))
      if (p.diff) body.push(diffView(p.diff))
      body.push(h('p', { class: 'muted small' }, t('qs.undoHint')))
      foot.push(
        h(
          'button',
          { class: 'btn', type: 'button', disabled: qs.applying, onclick: () => dlg.el.close() },
          t('btn.cancel'),
        ),
        h(
          'button',
          {
            class: 'btn btn-primary',
            type: 'button',
            disabled: qs.applying,
            'aria-busy': qs.applying ? 'true' : null,
            onclick: applySetup,
          },
          qs.applying ? spinner() : null,
          qs.applying ? t('qs.applying') : t('qs.apply'),
        ),
      )
    }
  }
  if (!foot.length)
    foot.push(h('button', { class: 'btn', type: 'button', onclick: () => dlg.el.close() }, t('btn.close')))
  setKids(
    dlg.el,
    dialogFrame(
      t(qs.plan?.upgrade ? 'qs.titleUpdate' : 'qs.title', { host: fam.title }),
      qs.family,
      body,
      foot,
    ),
  )
}
async function applySetup() {
  const st = qs
  st.applying = true
  st.error = null
  dlg.busy = true
  renderSetup()
  try {
    const r = await api('/api/quota/setup', { family: st.family, confirm: true })
    dlg.busy = false
    if (r.plan.status === 'enabled') {
      const fam = st.family
      dlg.el.close()
      // Teardown undoes the whole setup, not just an update's one key, so an update gets no undo here.
      if (st.plan?.upgrade) toast(t('toast.quotaUpdated', { host: family(fam).title }))
      else
        toast(t('toast.quotaOn', { host: family(fam).title }), {
          action: { label: t('toast.undo'), run: () => undoSetup(fam) },
          duration: 10000,
        })
      // The first numbers arrive with the next status line refresh; poll quickly for a while to show them soon.
      S.fastUntil = Date.now() + FAST_FOR_MS
      S.fastFamily = fam
      load()
      return
    }
    qs = { family: st.family, plan: r.plan, summary: r.summary }
  } catch (e) {
    st.applying = false
    st.error = e
    dlg.busy = false
  }
  renderSetup()
}
async function undoSetup(fam) {
  S.fastUntil = 0
  S.fastFamily = null
  try {
    const r = await api('/api/quota/teardown', { family: fam })
    if (r && r.ok === false) toast(r.message || t('toast.undoFailed', { msg: '' }), { kind: 'fail' })
    else toast(t('toast.quotaOff', { host: family(fam).title }))
  } catch (e) {
    toast(e.status === 404 ? t('toast.undoMissing') : t('toast.undoFailed', { msg: e.message }), {
      kind: 'fail',
    })
  }
  load()
}

// Settings come with /api/state; readiness (which runs a check of the sideby on PATH) only when the dialog opens.
let ah = null
const HINT_QUIET_MS = 24 * 3600000
function ahState() {
  return S.state?.autoHandoff
}
function handoffHint() {
  const st = ahState()
  if (!st || BOOT.readOnly) return null
  if (prefs.ahHintAt && Date.now() - prefs.ahHintAt < HINT_QUIET_MS) return null
  return handoffHintAccount(S.state.accounts, st.settings, st.starters, Date.now())
}
function handoffForm() {
  const st = ahState()
  const s = st.settings
  const orders = {}
  for (const f of st.starters) {
    const cur = s.families[f]
    orders[f] = {
      policy: cur && cur.policy === 'order' ? 'order' : 'pressure',
      order: cur ? cur.order.slice() : [],
    }
  }
  return {
    auto: s.auto,
    sameFamily: s.sameFamily,
    prepareAt: s.prepareAt,
    threshold: s.threshold,
    wait: s.waitIfResetWithinMinutes,
    countdown: s.countdownSeconds,
    orders,
    crossOrganization: s.crossOrganization.slice(),
  }
}
// "Let AI tune it" (spec §3.29): the AI gets the facts of sideby handoff status --json, as far as the page has them.
function askHandoff() {
  const st = ahState()
  if (!st) return
  const status = ah?.status ? ah.status : null
  openAsk({
    task: 'handoff',
    context: {
      handoff: handoffTaskFacts(st.settings, st.starters, S.state.accounts, Date.now(), status),
      version: BOOT.version,
    },
  })
}
// focus: the field a rule's "Change…" is about, so the dialog opens at it.
async function openHandoff(focus = undefined) {
  if (!ahState()) return
  ah = { form: handoffForm(), loading: true }
  showDialog('handoff')
  renderHandoff()
  const field = typeof focus === 'string' ? document.getElementById('ah-' + focus) : null
  if (field) field.focus()
  await loadHandoffStatus()
}
async function loadHandoffStatus() {
  const mine = ah
  try {
    const st = await api('/api/handoff/status', {})
    if (ah === mine) {
      ah.status = st
      ah.loading = false
      ah.error = null
    }
  } catch (e) {
    if (ah === mine) {
      ah.error = e
      ah.loading = false
    }
  }
  if (dlg.kind === 'handoff') renderHandoff()
}
function ahEdit(fn) {
  fn(ah.form)
  ah.preview = null
  ah.nothing = false
  ah.saved = null
  renderHandoff()
}
function ahNumber(key, label, min, max) {
  const id = 'ah-' + key
  const input = h('input', {
    id,
    type: 'number',
    min: String(min),
    max: String(max),
    step: '1',
    value: String(ah.form[key]),
    disabled: BOOT.readOnly,
  })
  input.addEventListener('change', () => {
    const n = Math.round(Number(input.value))
    if (Number.isFinite(n))
      ahEdit((f) => {
        f[key] = Math.min(max, Math.max(min, n))
      })
  })
  return h('label', { class: 'field', for: id }, h('span', null, label), input)
}
function ahCheck(key, label, hintText) {
  const input = h('input', { type: 'checkbox', disabled: BOOT.readOnly })
  input.checked = Boolean(ah.form[key])
  input.addEventListener('change', () =>
    ahEdit((f) => {
      f[key] = input.checked
    }),
  )
  return h(
    'div',
    { class: 'check-row' },
    h(
      'label',
      { class: 'check' },
      input,
      h('span', null, h('b', null, label), hintText ? h('span', { class: 'muted small' }, hintText) : null),
    ),
  )
}
function accountLabel(ref) {
  const a = S.state.accounts.find((x) => x.ref === ref || (x.aliases || []).includes(ref))
  const alias = a?.aliases?.[0]
  return a ? (alias && alias !== ref ? ref + ' (' + alias + ')' : a.ref) : ref
}
function ahFamily(fam) {
  const o = ah.form.orders[fam]
  const f = family(fam)
  const policy = selectMenu(
    { 'aria-label': t('ah.order', { host: f.title }), disabled: BOOT.readOnly },
    h('option', { value: 'pressure' }, t('ah.byQuota')),
    h('option', { value: 'order' }, t('ah.myOrder')),
  )
  policy.value = o.policy
  policy.addEventListener('change', () =>
    ahEdit((form) => {
      form.orders[fam].policy = policy.value
    }),
  )
  const kids = [
    h(
      'div',
      { class: 'ah-fam-head' },
      h('b', { class: 'title-logo' }, badge(fam, 'sm'), t('ah.order', { host: f.title })),
      h('span', null, policy),
    ),
  ]
  if (o.policy === 'order') {
    const move = (i, d) =>
      ahEdit((form) => {
        const l = form.orders[fam].order
        const x = l[i]
        l[i] = l[i + d]
        l[i + d] = x
      })
    kids.push(
      h(
        'ol',
        { class: 'ah-order' },
        o.order.map((ref, i) =>
          h(
            'li',
            null,
            h('span', { class: 'mono' }, i + 1 + '. ' + accountLabel(ref)),
            h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                disabled: BOOT.readOnly || i === 0,
                'aria-label': t('ah.up'),
                onclick: () => move(i, -1),
              },
              '↑',
            ),
            h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                disabled: BOOT.readOnly || i === o.order.length - 1,
                'aria-label': t('ah.down'),
                onclick: () => move(i, 1),
              },
              '↓',
            ),
            h(
              'button',
              {
                class: 'icon-btn',
                type: 'button',
                disabled: BOOT.readOnly,
                'aria-label': t('ah.remove'),
                onclick: () =>
                  ahEdit((form) => {
                    form.orders[fam].order.splice(i, 1)
                  }),
              },
              icon('x'),
            ),
          ),
        ),
      ),
    )
    const taken = new Set(o.order)
    const free = S.state.accounts.filter(
      (a) => !taken.has(a.ref) && !(a.aliases || []).some((n) => taken.has(n)),
    )
    if (!o.order.length) kids.push(h('p', { class: 'note note-warn' }, t('ah.emptyOrder')))
    if (free.length && !BOOT.readOnly) {
      const pick = selectMenu(
        { 'aria-label': t('ah.add') },
        h('option', { value: '', 'data-placeholder': '' }, t('ah.add') + '…'),
        free.map((a) => h('option', { value: a.ref }, accountLabel(a.ref))),
      )
      pick.addEventListener('change', () => {
        if (pick.value)
          ahEdit((form) => {
            form.orders[fam].order.push(pick.value)
          })
      })
      kids.push(h('div', { class: 'ah-add' }, pick))
    }
  } else kids.push(h('p', { class: 'muted small' }, t('ah.byQuotaHint')))
  return h('div', { class: 'ah-fam' }, kids)
}
// Accounts that may take over although signed in to another organization (config handoff.crossOrganization).
function ahCrossOrganization() {
  const list = ah.form.crossOrganization
  const accounts = S.state.accounts.filter((a) => a.kind !== 'api')
  if (!accounts.length) return null
  return h(
    'details',
    { class: 'ah-fam', open: list.length > 0 },
    h('summary', null, h('b', null, t('ah.crossOrg'))),
    h('p', { class: 'muted small' }, t('ah.crossOrgHint')),
    h(
      'div',
      { class: 'ah-cross' },
      accounts.map((a) => {
        const input = h('input', { type: 'checkbox', disabled: BOOT.readOnly })
        input.checked = list.includes(a.ref) || (a.aliases || []).some((n) => list.includes(n))
        input.addEventListener('change', () =>
          ahEdit((f) => {
            f.crossOrganization = f.crossOrganization.filter(
              (r) => r !== a.ref && !(a.aliases || []).includes(r),
            )
            if (input.checked) f.crossOrganization.push(a.ref)
          }),
        )
        return h(
          'label',
          { class: 'check' },
          input,
          h(
            'span',
            { class: 'title-logo' },
            badge(a.family, 'sm'),
            h('span', { class: 'mono' }, accountLabel(a.ref)),
          ),
        )
      }),
    ),
  )
}
function ahReadiness() {
  if (ah.loading) return h('p', { class: 'muted' }, spinner(), ' ', t('ah.checking'))
  if (ah.error) return errorNote(ah.error, loadHandoffStatus)
  const st = ah.status
  if (!st) return null
  const rows = []
  if (st.sideby.problem) rows.push(h('p', { class: 'note note-fail' }, st.sideby.problem))
  for (const f of st.families) {
    const state = f.starts.length
      ? f.ready
        ? h('span', { class: 'chip chip-sm chip-ok' }, t('ah.ready'))
        : h('span', { class: 'chip chip-sm chip-warn' }, t('ah.notYet'))
      : h('span', { class: 'chip chip-sm' }, t('ah.takesOver'))
    rows.push(
      h(
        'div',
        { class: 'ah-fam' },
        h(
          'div',
          { class: 'ah-fam-head' },
          h('b', { class: 'title-logo' }, badge(f.family, 'sm'), family(f.family).title),
          state,
        ),
        f.problems.map((p) => h('p', { class: 'note note-warn' }, p)),
        f.notes.map((n) => h('p', { class: 'muted small' }, n)),
      ),
    )
  }
  if (st.nextSteps.length)
    rows.push(
      h('p', { class: 'small' }, h('b', null, t('ah.steps'))),
      h(
        'ol',
        { class: 'ah-steps' },
        st.nextSteps.map((s) => h('li', null, codeCopy(s))),
      ),
    )
  return rows
}
function renderHandoff() {
  const st = ahState()
  if (!st || !ah) return
  const f = ah.form
  const body = [
    h(
      'p',
      { class: 'muted small' },
      t('ah.intro'),
      ' ',
      h(
        'button',
        { class: 'link-btn', type: 'button', onclick: askHandoff },
        icon('bot'),
        t('ask.title.handoff'),
      ),
    ),
  ]
  if (BOOT.readOnly) body.push(h('p', { class: 'note' }, t('banner.readOnly')))
  body.push(ahCheck('auto', t('ah.auto'), null))
  body.push(ahCheck('sameFamily', t('ah.sameFamily'), t('ah.sameFamilyWarn')))
  body.push(
    h(
      'div',
      { class: 'ah-grid' },
      ahNumber('prepareAt', t('ah.prepareAt'), 1, 99),
      ahNumber('threshold', t('ah.threshold'), 2, 100),
      ahNumber('wait', t('ah.wait'), 0, 300),
      ahNumber('countdown', t('ah.countdown'), 0, 60),
    ),
  )
  if (f.prepareAt >= f.threshold) body.push(h('p', { class: 'note note-warn' }, t('ah.badLevels')))
  for (const fam of st.starters) body.push(ahFamily(fam))
  body.push(ahCrossOrganization())
  // The result of Review or Apply sits right under the form, where the button that made it is.
  if (ah.applyError) body.push(errorNote(ah.applyError, null))
  if (ah.saved) body.push(h('p', { class: 'note' }, t('ah.saved', { file: ah.saved })))
  if (ah.nothing) body.push(h('p', { class: 'muted small' }, t('ah.nothing')))
  if (ah.preview)
    body.push(
      h('p', { class: 'small' }, tx('ah.changes', { file: h('code', null, ah.preview.file) })),
      diffView(ah.preview.diff),
    )
  body.push(h('h3', { class: 'small' }, t('ah.readiness')))
  body.push(ahReadiness())
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: ah.applying, onclick: () => dlg.el.close() },
      t('btn.close'),
    ),
  ]
  if (!BOOT.readOnly) {
    const bad = f.prepareAt >= f.threshold
    if (ah.preview)
      foot.push(
        h(
          'button',
          {
            class: 'btn btn-primary',
            type: 'button',
            disabled: ah.applying,
            'aria-busy': ah.applying ? 'true' : null,
            onclick: applyHandoff,
          },
          ah.applying ? spinner() : null,
          ah.applying ? t('ah.applying') : t('ah.apply'),
        ),
      )
    else
      foot.push(
        h(
          'button',
          { class: 'btn btn-primary', type: 'button', disabled: bad || ah.reviewing, onclick: reviewHandoff },
          ah.reviewing ? spinner() : null,
          t('ah.review'),
        ),
      )
  }
  setKids(dlg.el, dialogFrame(t('ah.title'), null, body, foot))
}
async function reviewHandoff() {
  const change = handoffChangeOf(ahState().settings, ah.form)
  if (!Object.keys(change).length) {
    ah.nothing = true
    renderHandoff()
    return
  }
  ah.reviewing = true
  ah.applyError = null
  renderHandoff()
  try {
    const r = await api('/api/handoff/configure', { change })
    ah.preview = r.changed ? { change, file: r.file, diff: r.diff } : null
    ah.nothing = !r.changed
  } catch (e) {
    ah.applyError = e
  }
  ah.reviewing = false
  renderHandoff()
}
async function applyHandoff() {
  ah.applying = true
  dlg.busy = true
  renderHandoff()
  try {
    const r = await api('/api/handoff/configure', { change: ah.preview.change, confirm: true })
    ah.saved = r.file
    ah.preview = null
    toast(r.settings.auto ? t('toast.ahOn') : t('toast.ahOff'))
    await load({ silent: true })
    // The Handoff Rules behind the dialog show the new settings too.
    if (curPage === 'handoff') loadHandoffPage()
    if (ahState()) ah.form = handoffForm()
    ah.loading = true
    ah.status = null
  } catch (e) {
    ah.applyError = e
  }
  ah.applying = false
  dlg.busy = false
  renderHandoff()
  if (ah.loading) loadHandoffStatus()
}

// ---------- model and effort (spec §3.19) ----------
// Shown under the account name; the dialog changes what sideby starts this account with, never the Host's files.
let md = null
function modelFrom(a, from) {
  return t('md.from.' + from, { host: family(a.family).title })
}
function modelChip(a) {
  const mi = a.modelInfo
  if (!mi || (!mi.model && !mi.effort)) return null
  // The row has little room; the hover text keeps the full model id.
  const text = [mi.model?.value.replace(/^claude-/, ''), mi.effort?.value].filter(Boolean).join(' · ')
  // A value from the last session may differ from what a new session starts with; say both.
  const line = (label, v, key) => {
    if (!v) return null
    const out = label + colon() + v.value + ' (' + modelFrom(a, v.from) + ')'
    const host = mi.host?.[key]
    // 'opus' and 'claude-opus-5-5' name the same model: only a real difference is worth a line.
    return v.from === 'last' && host && !v.value.includes(host)
      ? out + '; ' + t('md.newDefault', { value: host, from: modelFrom(a, 'host') })
      : out
  }
  const title = [
    line(t('md.model'), mi.model, 'model'),
    line(t('md.effort'), mi.effort, 'effort'),
    mi.settable ? t('md.click') : null,
  ]
    .filter(Boolean)
    .join('\n')
  if (!mi.settable) return h('span', { class: 'mono', title }, text)
  return h(
    'button',
    {
      class: 'mono model-btn' + (mi.model && mi.model.from === 'sideby' ? ' model-set' : ''),
      type: 'button',
      title,
      'aria-label': t('menu.model') + ' ' + a.ref + colon() + text,
      onclick: (e) => {
        e.stopPropagation()
        openModel(a)
      },
    },
    text,
  )
}
function mdAccount() {
  return S.state?.accounts.find((x) => x.ref === md.ref)
}
function openModel(a) {
  md = { ref: a.ref, family: a.family, preview: null, busy: false, error: null, form: null }
  showDialog('model')
  renderModel()
}
// The inputs are built once per opening, so typing keeps focus; everything else re-renders around them.
function mdForm(a) {
  if (md.form) return md.form
  const mi = a.modelInfo
  const host = family(a.family).title
  const list = h(
    'datalist',
    { id: 'md-models' },
    mi.models.map((m) => h('option', { value: m })),
  )
  const model = h('input', {
    type: 'text',
    list: 'md-models',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: t('md.default') + ' (' + t('md.decides', { host }) + ')',
    disabled: BOOT.readOnly,
  })
  model.value = mi.sideby.model || ''
  const effort = selectMenu(
    { disabled: BOOT.readOnly },
    h('option', { value: '' }, t('md.default') + ' (' + t('md.decides', { host }) + ')'),
    mi.efforts.map((e) => h('option', { value: e }, e)),
  )
  effort.value = mi.sideby.effort || ''
  const changed = () => {
    md.preview = null
    md.error = null
    renderModel()
  }
  model.addEventListener('input', () => {
    if (md.preview) changed()
  })
  effort.addEventListener('change', changed)
  md.form = { model, effort, list }
  return md.form
}
function mdChange(a, reset) {
  const mi = a.modelInfo
  if (reset) return { model: mi.sideby.model ? null : undefined, effort: mi.sideby.effort ? null : undefined }
  const f = md.form
  const m = f.model.value.trim()
  const ch = Object.create(null)
  if (m !== (mi.sideby.model || '')) ch.model = m || null
  if (f.effort.value !== (mi.sideby.effort || '')) ch.effort = f.effort.value || null
  return ch
}
async function mdReview(reset) {
  const a = mdAccount()
  if (!a) return
  const change = mdChange(a, reset)
  for (const k of Object.keys(change)) if (change[k] === undefined) delete change[k]
  md.error = null
  if (!Object.keys(change).length) {
    md.preview = { nothing: true }
    renderModel()
    return
  }
  md.busy = true
  renderModel()
  try {
    const r = await api('/api/account/model', Object.assign({ account: a.ref }, change))
    md.preview = r.changed ? { change, diff: r.diff } : { nothing: true }
  } catch (e) {
    md.error = e
  }
  md.busy = false
  renderModel()
}
async function mdApply() {
  const a = mdAccount()
  if (!a || !md.preview?.change) return
  md.busy = true
  dlg.busy = true
  renderModel()
  try {
    await api('/api/account/model', Object.assign({ account: a.ref, confirm: true }, md.preview.change))
    dlg.busy = false
    toast(t('md.saved', { ref: a.ref }))
    dlg.el.close()
    await load({ silent: true })
    return
  } catch (e) {
    md.error = e
  }
  md.busy = false
  dlg.busy = false
  renderModel()
}
function renderModel() {
  if (!md || dlg.kind !== 'model') return
  const a = mdAccount()
  if (!a?.modelInfo) {
    dlg.el.close()
    return
  }
  const mi = a.modelInfo
  const host = family(a.family).title
  const f = mdForm(a)
  const now = (key) =>
    mi[key]
      ? h(
          'span',
          null,
          h('b', { class: 'mono' }, mi[key].value),
          ' ',
          h('span', { class: 'muted small' }, '(' + modelFrom(a, mi[key].from) + ')'),
        )
      : h('span', { class: 'muted' }, t('md.none'))
  const body = [h('p', { class: 'muted small' }, t('md.intro', { ref: a.ref, host }))]
  if (BOOT.readOnly) body.push(h('p', { class: 'note' }, t('banner.readOnly')))
  body.push(
    h(
      'div',
      { class: 'md-now' },
      h('div', null, h('span', { class: 'muted' }, t('md.model') + colon()), now('model')),
      h('div', null, h('span', { class: 'muted' }, t('md.effort') + colon()), now('effort')),
    ),
  )
  body.push(
    h(
      'div',
      { class: 'ah-grid' },
      h('label', { class: 'field' }, h('span', null, t('md.model')), f.model, f.list),
      h('label', { class: 'field' }, h('span', null, t('md.effort')), f.effort),
    ),
  )
  if (a.family === 'claude') body.push(h('p', { class: 'muted small' }, t('md.envNote')))
  if (md.error) body.push(errorNote(md.error, null))
  if (md.preview?.nothing) body.push(h('p', { class: 'muted small' }, t('md.nothing')))
  if (md.preview?.diff) body.push(h('p', { class: 'small' }, t('md.changes')), diffView(md.preview.diff))
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: md.busy, onclick: () => dlg.el.close() },
      t('btn.close'),
    ),
  ]
  if (!BOOT.readOnly) {
    if (mi.sideby.model || mi.sideby.effort)
      foot.push(
        h(
          'button',
          { class: 'btn', type: 'button', disabled: md.busy, onclick: () => mdReview(true) },
          t('md.reset'),
        ),
      )
    if (md.preview?.change)
      foot.push(
        h(
          'button',
          {
            class: 'btn btn-primary',
            type: 'button',
            disabled: md.busy,
            'aria-busy': md.busy ? 'true' : null,
            onclick: mdApply,
          },
          md.busy ? spinner() : null,
          t('md.apply'),
        ),
      )
    else
      foot.push(
        h(
          'button',
          { class: 'btn btn-primary', type: 'button', disabled: md.busy, onclick: () => mdReview(false) },
          md.busy ? spinner() : null,
          t('md.review'),
        ),
      )
  }
  setKids(dlg.el, dialogFrame(t('md.title') + ' · ' + a.ref, a.family, body, foot))
}

// Off: one sentence and one button. On: where each account's work would go next, the last hand-overs and what is
// still missing. Turning on is one plan shown first (hp.preview) and one confirmation; no commands to copy.
const hp = {
  data: null,
  at: 0,
  plan: null,
  loading: false,
  error: null,
  preview: null,
  previewing: false,
  applying: false,
  failed: null,
  changed: false,
  busyOff: false,
  askSame: false,
  askApi: false,
}
// WHY: while the page is open, and when it is opened again, a Chat that stops or goes on shows without a refresh. A look that
// brings the same answer redraws nothing.
const HP_LOOK_MS = 30_000
async function hpLook() {
  const busy = hp.loading || hp.preview || hp.previewing || hp.applying || hp.askSame || hp.askApi || uiBusy()
  if (curPage !== 'handoff' || !hp.data || busy || conn.lost || Date.now() - hp.at < HP_LOOK_MS) return
  hp.at = Date.now()
  const data = await api('/api/handoff/overview', {}).catch(() => null)
  if (!data || hp.loading || uiBusy() || JSON.stringify(data) === JSON.stringify(hp.data)) return
  hp.data = data
  renderHandoffPage()
}
async function loadHandoffPage() {
  // One read at a time: a second refresh while one runs would end its spinner early.
  if (hp.loading) return
  hp.loading = true
  hp.error = null
  renderHandoffPage()
  try {
    // What is missing is only worth the check once it is on; while off the button shows the whole plan.
    const [data, plan] = await Promise.all([
      api('/api/handoff/overview', {}),
      ahState().settings.auto ? api('/api/handoff/enable', {}) : Promise.resolve(null),
    ])
    hp.data = data
    hp.plan = plan
    hp.at = Date.now()
  } catch (e) {
    hp.error = e
  }
  hp.loading = false
  renderHandoffPage()
}
// The Handoff Rules on this page write each setting as it is switched, so turning on keeps whatever is set.
function hpBody() {
  return {}
}
async function hpPreview() {
  hp.previewing = true
  hp.failed = null
  hp.changed = false
  renderHandoffPage()
  try {
    hp.preview = await api('/api/handoff/enable', hpBody())
  } catch (e) {
    hp.failed = { error: e }
  }
  hp.previewing = false
  renderHandoffPage()
}
async function hpApply() {
  hp.applying = true
  hp.failed = null
  renderHandoffPage()
  try {
    const r = await api(
      '/api/handoff/enable',
      Object.assign(hpBody(), { confirm: true, expect: hp.preview?.key }),
    )
    const out = enableOutcome(r)
    hp.changed = out.kind === 'changed'
    if (out.kind === 'changed' || out.kind === 'blocked') hp.preview = out.plan
    else if (out.kind === 'failed') hp.failed = { step: out.step, plan: out.plan }
    else {
      hp.preview = null
      toast(t('toast.ahOn'))
    }
    await load({ silent: true })
    await loadHandoffPage()
  } catch (e) {
    hp.failed = { error: e }
  }
  hp.applying = false
  renderHandoffPage()
}
// Every change on this page applies at once and its toast carries the undo (spec §3.17 "接力规则").
async function hpChange(change, message, opts = undefined) {
  hp.busyOff = true
  renderHandoffPage()
  try {
    const { undo } = await saveHandoffChange(api, change, opts)
    hp.preview = null
    hp.askSame = false
    hp.askApi = false
    toast(
      message,
      undo
        ? {
            action: { label: t('toast.undo'), run: () => hpChange(undo, t('hp.undone'), { noUndo: true }) },
            duration: 12000,
          }
        : undefined,
    )
    await load({ silent: true })
    await loadHandoffPage()
  } catch (e) {
    hp.failed = { error: e }
  }
  hp.busyOff = false
  renderHandoffPage()
}
function hpStepTitle(step) {
  const host = step.family ? family(step.family).title : ''
  const id = step.id === 'quota' && step.upgrade ? 'quotaRefresh' : step.id
  return t('hp.step.' + id, { host, accounts: (step.accounts || []).join(', ') })
}
function hpSteps(plan) {
  return h(
    'ul',
    { class: 'hp-steps' },
    plan.steps.map((step) =>
      h(
        'li',
        null,
        h(
          'div',
          null,
          h('div', null, hpStepTitle(step)),
          step.diff
            ? h(
                'details',
                { class: 'small' },
                h('summary', null, t('hp.showChange')),
                h('p', { class: 'muted small' }, tx('ah.changes', { file: h('code', null, step.file) })),
                diffView(step.diff),
              )
            : null,
        ),
      ),
    ),
  )
}
function hpManual(plan) {
  return plan.manual.map((m) =>
    h(
      'p',
      { class: 'note' },
      m.id === 'codex-trust'
        ? t('hp.manual.codexTrust')
        : family(m.family).title + colon() + (m.message || ''),
    ),
  )
}
function hpPreviewCard() {
  const p = hp.preview
  const kids = [h('h3', { class: 'small' }, t('hp.willDo'))]
  if (hp.changed) kids.push(h('p', { class: 'note note-warn', role: 'status' }, t('hp.planChanged')))
  if (p.blocked)
    kids.push(
      h('p', { class: 'note note-fail' }, t('hp.blocked', { why: p.blocked })),
      codeCopy('npm i -g sideby'),
    )
  else {
    kids.push(hpSteps(p), ...hpManual(p))
    kids.push(
      p.sameFamily
        ? h('p', { class: 'note note-warn' }, t('ah.sameFamilyWarn'))
        : h('p', { class: 'muted small' }, t('hp.sameFamilyOffNote')),
    )
  }
  const foot = [
    h(
      'button',
      {
        class: 'btn',
        type: 'button',
        disabled: hp.applying,
        onclick: () => {
          hp.preview = null
          hp.failed = null
          hp.changed = false
          renderHandoffPage()
        },
      },
      t('btn.cancel'),
    ),
  ]
  if (!p.blocked)
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          disabled: hp.applying,
          'aria-busy': hp.applying ? 'true' : null,
          onclick: hpApply,
        },
        hp.applying ? spinner() : null,
        hp.applying ? t('hp.applying') : t('hp.confirmOn'),
      ),
    )
  kids.push(h('div', { class: 'row-actions' }, foot))
  return h('div', { class: 'ah-fam' }, kids)
}
function hpFailed() {
  const f = hp.failed
  if (!f) return null
  if (f.error) return errorNote(f.error, null)
  return h(
    'p',
    { class: 'note note-fail', role: 'alert' },
    t('hp.stepFailed', { step: hpStepTitle(f.step), why: f.step.message || '' }) + ' ' + t('hp.tryAgain'),
  )
}
function hpDecision(d, starts) {
  if (d.kind === 'pick')
    return starts.includes('quota')
      ? t('hp.goesTo', { to: accountLabel(d.ref) })
      : t('hp.goesToLimit', { to: accountLabel(d.ref) })
  if (d.kind === 'wait') return t('hp.waits', { at: clock(d.until) })
  return d.earliestReset
    ? t('hp.noneBack', { ref: accountLabel(d.earliestReset.ref), at: clock(d.earliestReset.at) })
    : t('hp.none')
}
function hpRows(d) {
  if (!d.takeover.length) return h('p', { class: 'muted small' }, t('hp.noAccounts'))
  return h(
    'ul',
    { class: 'hp-rows' },
    d.takeover.map((r) => {
      const a = S.state.accounts.find((x) => x.ref === r.ref)
      const p = a ? quotaPressure(a, Date.now()) : -1
      return h(
        'li',
        null,
        // A hidden Account can still take over (spec §3.25): the mark says why it is here though the list leaves it out.
        h(
          'span',
          { class: 'title-logo' },
          badge(r.family, 'sm'),
          h('span', { class: 'mono' }, accountLabel(r.ref)),
          hiddenMark(Boolean(a && isHidden(a))),
        ),
        h('span', { class: 'muted num' }, p >= 0 ? t('hp.used', { p: Math.round(p) }) : t('hp.noQuota')),
        h('span', { class: r.decision.kind === 'none' ? 'muted' : null }, hpDecision(r.decision, r.starts)),
      )
    }),
  )
}
function hpRecent(d) {
  if (!d.recent.length) return h('p', { class: 'muted small' }, t('hp.noneYet'))
  return h(
    'ul',
    { class: 'hp-rows hp-recent' },
    d.recent.map((r) =>
      h(
        'li',
        null,
        h('span', { class: 'mono' }, accountLabel(r.from) + ' → ' + accountLabel(r.to)),
        h('span', { class: 'muted num' }, clock(r.at) + ' · ' + ago(r.at)),
        h('span', { class: 'muted' }, r.trigger ? t('hp.why.' + r.trigger) : ''),
      ),
    ),
  )
}
// ---- Handoff Rules (spec §3.17 "接力规则"): every rule in effect, each next to the switch that changes it ----
function hpRuleText(r) {
  const p = r.params
  const thr = ahState().settings.threshold
  switch (r.id) {
    case 'when':
      return p.adaptive
        ? t('hp.rule.whenAdaptive', { prepare: p.prepareAt, p: p.threshold, max: p.max })
        : t('hp.rule.when', { prepare: p.prepareAt, p: p.threshold })
    case 'windows':
      return t('hp.rule.windows')
    case 'takeover':
      return t('hp.rule.takeover', { limit: p.limit, long: p.longLimit ?? thr, p: thr })
    case 'wait':
      return p.minutes > 0 ? t('hp.rule.wait', { w: p.minutes }) : t('hp.rule.noWait')
    case 'sameFamily':
      return t(p.on ? 'hp.rule.sameOn' : 'hp.rule.sameOff')
    case 'otherFamilies':
      return p.on ? t('hp.rule.otherOn') : t('hp.rule.otherOff')
    case 'api':
      return t(p.on ? 'hp.rule.apiOn' : 'hp.rule.apiOff')
    case 'organization':
      return p.allowed.length
        ? t('hp.rule.orgExcept', { refs: p.allowed.map(accountLabel).join(', ') })
        : t('hp.rule.org')
    case 'order':
      return t('hp.rule.order', {
        host: family(p.family).title,
        order: p.order.map(accountLabel).join(' → '),
      })
    case 'countdown':
      return p.seconds > 0 ? t('hp.rule.countdown', { s: p.seconds }) : t('hp.rule.noCountdown')
  }
  return r.text
}
// An on/off pair like Remote Control's; onPick(true|false) runs only when the side changes.
function hpSwitch(key, label, on, onPick) {
  return h(
    'div',
    { class: 'seg', role: 'group', 'aria-label': label },
    [true, false].map((v) =>
      h(
        'button',
        {
          class: 'seg-btn',
          type: 'button',
          'data-key': key + ':' + v,
          disabled: BOOT.readOnly || hp.busyOff,
          'aria-pressed': String(on === v),
          onclick: () => {
            if (on !== v) onPick(v)
          },
        },
        t(v ? 'hp.on' : 'hp.off'),
      ),
    ),
  )
}
function hpEditBtn(key) {
  const field = { when: 'prepareAt', wait: 'wait', countdown: 'countdown' }[key]
  return h(
    'button',
    { class: 'link-btn', type: 'button', 'data-key': 'edit:' + key, onclick: () => openHandoff(field) },
    t('hp.edit'),
  )
}
function hpConfirm(key, warn, cancel, confirmLabel, run) {
  return h(
    'div',
    { class: 'ah-fam hp-confirm', 'data-enter': key },
    h('p', { class: 'note note-warn' }, warn),
    h(
      'div',
      { class: 'row-actions' },
      h(
        'button',
        { class: 'btn btn-sm', type: 'button', disabled: hp.busyOff, onclick: cancel },
        t('btn.cancel'),
      ),
      h(
        'button',
        {
          class: 'btn btn-sm btn-primary',
          type: 'button',
          'data-key': 'confirm:' + key,
          disabled: BOOT.readOnly || hp.busyOff,
          onclick: run,
        },
        confirmLabel,
      ),
    ),
  )
}
// The AIs in the order they take over; ↑↓ write familyOrder at once.
function hpAiOrder(order) {
  const move = (i, d) => {
    const l = order.slice()
    const x = l[i]
    l[i] = l[i + d]
    l[i + d] = x
    hpChange({ familyOrder: l }, t('hp.aiOrderSaved'))
  }
  return h(
    'ol',
    { class: 'ah-order hp-ai-order' },
    order.map((f, i) =>
      h(
        'li',
        null,
        h('span', { class: 'title-logo' }, badge(f, 'sm'), i + 1 + '. ' + family(f).title),
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            'data-key': 'up:' + f,
            disabled: BOOT.readOnly || hp.busyOff || i === 0,
            'aria-label': t('ah.up'),
            onclick: () => move(i, -1),
          },
          '↑',
        ),
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            'data-key': 'down:' + f,
            disabled: BOOT.readOnly || hp.busyOff || i === order.length - 1,
            'aria-label': t('ah.down'),
            onclick: () => move(i, 1),
          },
          '↓',
        ),
      ),
    ),
  )
}
// ctl sits right of the rule's text; below takes the full width under it (a sub-switch, a confirmation, the AI order).
function hpRuleControls(r) {
  const p = r.params
  switch (r.id) {
    case 'when':
      return {
        ctl: [hpEditBtn('when')],
        below: [
          h(
            'div',
            { class: 'hp-rule-sub' },
            h('span', { class: 'muted small' }, t('hp.adaptive')),
            hpSwitch('adaptive', t('hp.adaptive'), p.adaptive, (v) =>
              hpChange({ adaptive: v }, t(v ? 'hp.adaptiveOn' : 'hp.adaptiveOff')),
            ),
          ),
        ],
      }
    case 'wait':
    case 'countdown':
    case 'order':
    case 'organization':
      return { ctl: [hpEditBtn(r.id)], below: [] }
    case 'sameFamily':
      return {
        ctl: [
          hpSwitch('same', t('hp.sameFamily'), p.on, (v) => {
            if (v) {
              hp.askSame = true
              renderHandoffPage()
            } else hpChange({ sameFamily: false }, t('hp.sameOff'))
          }),
        ],
        below: [
          hp.askSame && !p.on
            ? hpConfirm(
                'same',
                t('ah.sameFamilyWarn'),
                () => {
                  hp.askSame = false
                  renderHandoffPage()
                },
                t('hp.sameConfirm'),
                () => hpChange({ sameFamily: true }, t('hp.sameOn')),
              )
            : null,
        ],
      }
    case 'otherFamilies':
      return {
        ctl: [
          hpSwitch('other', t('hp.otherFamilies'), p.on, (v) =>
            hpChange({ otherFamilies: v }, t(v ? 'hp.otherOn' : 'hp.otherOff')),
          ),
        ],
        below: [p.on && p.order.length > 1 ? hpAiOrder(p.order) : null],
      }
    case 'api':
      return {
        ctl: [
          hpSwitch('api', t('hp.api'), p.on, (v) => {
            if (v) {
              hp.askApi = true
              renderHandoffPage()
            } else hpChange({ api: false }, t('hp.apiOff'))
          }),
        ],
        below: [
          !p.accounts ? h('p', { class: 'muted small' }, t('hp.noApi')) : null,
          hp.askApi && !p.on
            ? hpConfirm(
                'api',
                t('hp.apiWarn'),
                () => {
                  hp.askApi = false
                  renderHandoffPage()
                },
                t('hp.apiConfirm'),
                () => hpChange({ api: true }, t('hp.apiOn')),
              )
            : null,
        ],
      }
  }
  return { ctl: [], below: [] }
}
function hpRules(d) {
  if (!d?.rules) return null
  return [
    h(
      'div',
      { class: 'page-sec-head' },
      h('h3', { class: 'page-sec' }, t('hp.rules')),
      h('p', { class: 'muted small' }, t('hp.rulesNote')),
    ),
    h(
      'ol',
      { class: 'hp-rules' },
      d.rules.map((r) => {
        const c = hpRuleControls(r)
        return h(
          'li',
          { 'data-rule': r.id },
          h('div', { class: 'hp-rule-text' }, hpRuleText(r)),
          h('div', { class: 'hp-rule-ctl' }, c.ctl),
          ...c.below.filter(Boolean).map((el) => h('div', { class: 'hp-rule-below' }, el)),
        )
      }),
    ),
  ]
}
// When no account could take over anywhere, say which switch opens the way instead of leaving a dead end.
function hpNoneHint(d) {
  if (!d.takeover.length || d.takeover.some((r) => r.decision.kind !== 'none')) return null
  const st = ahState().settings
  return st.sameFamily && st.otherFamilies
    ? null
    : h('p', { class: 'note', 'data-enter': 'none-hint' }, t('hp.noneAll'))
}
// A user who turned Auto Handoff on before API accounts needed their own switch has not chosen yet (ADR-0046);
// this asks once, and either answer ends the question.
function hpApiBanner() {
  const st = ahState()
  if (!st?.apiUndecided || BOOT.readOnly) return null
  return h(
    'div',
    { class: 'banner banner-warn', role: 'status', 'data-enter': 'api-banner' },
    h('div', null, h('b', null, t('hp.apiAskTitle') + ' '), t('hp.apiAskBody')),
    h(
      'div',
      { class: 'banner-actions' },
      h(
        'button',
        {
          class: 'btn btn-sm btn-primary',
          type: 'button',
          disabled: hp.busyOff,
          onclick: () => hpChange({ api: false }, t('hp.apiKeptOff')),
        },
        t('hp.apiKeepOff'),
      ),
      h(
        'button',
        {
          class: 'btn btn-sm',
          type: 'button',
          disabled: hp.busyOff,
          onclick: () => hpChange({ api: true }, t('hp.apiOn')),
        },
        t('hp.apiKeepOn'),
      ),
    ),
  )
}
function renderHandoffPage() {
  const box = $('handoff-page')
  if (box.hidden || !S.state) return
  const st = ahState()
  if (!st) return
  const kids = [
    h(
      'div',
      { class: 'section-head' },
      h('h2', { id: 'h-handoff' }, t('hp.title')),
      h(
        'div',
        { class: 'row-actions' },
        h(
          'button',
          { class: 'btn btn-sm', type: 'button', onclick: askHandoff },
          icon('bot'),
          t('ask.title.handoff'),
        ),
        h(
          'button',
          { class: 'link-btn small', type: 'button', onclick: () => openHandoff() },
          t('hp.advanced'),
        ),
        hp.loading ? spinner() : null,
      ),
    ),
  ]
  const on = st.settings.auto
  if (hp.loading && !hp.data) kids.push(h('p', { class: 'muted' }, spinner(), ' ', t('hp.loading')))
  if (hp.error) kids.push(errorNote(hp.error, loadHandoffPage))
  if (BOOT.readOnly) kids.push(h('p', { class: 'note' }, t('banner.readOnly')))
  const d = hp.data
  // One status card on top: whether it is on, what that means, and the one action that changes it.
  const status = (text, action) =>
    h(
      'div',
      { class: 'hp-status' + (on ? ' is-on' : '') },
      h('span', { class: 'hp-status-ic' }, icon('swap')),
      h(
        'div',
        { class: 'hp-status-text' },
        h('b', null, on ? t('hp.statusOn') : t('hp.statusOff')),
        h('p', { class: 'muted' }, text),
      ),
      action,
    )
  if (!on) {
    const starters = S.state.accounts.some((a) => a.kind !== 'api' && st.starters.includes(a.family))
    kids.push(
      status(
        t('hp.intro'),
        starters && !hp.preview
          ? h(
              'button',
              {
                class: 'btn btn-primary',
                type: 'button',
                'data-key': 'turn-on',
                disabled: BOOT.readOnly || hp.previewing,
                'aria-busy': hp.previewing ? 'true' : null,
                onclick: hpPreview,
              },
              hp.previewing ? spinner() : null,
              t('hp.turnOn'),
            )
          : null,
      ),
    )
    if (!starters) kids.push(h('p', { class: 'note' }, t('hp.noStarters')))
    else if (hp.preview) kids.push(hpPreviewCard())
    kids.push(hpRules(d))
    if (d?.takeover.length)
      kids.push(h('h3', { class: 'page-sec' }, t('hp.takeoverIf')), hpRows(d), hpNoneHint(d))
  } else {
    kids.push(
      status(
        t('hp.onNote'),
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            'data-key': 'turn-off',
            disabled: BOOT.readOnly || hp.busyOff,
            onclick: () => hpChange({ auto: false }, t('toast.ahOff')),
          },
          t('hp.turnOff'),
        ),
      ),
    )
    for (const c of d?.chats || [])
      kids.push(
        h(
          'p',
          {
            class: c.state === 'waiting' && c.reason !== 'login' ? 'note' : 'note note-warn',
            'data-enter': 'chat-' + c.sessionId,
          },
          t(
            c.reason === 'login'
              ? 'hp.chatSignedOut'
              : c.state === 'waiting'
                ? 'hp.chatWaiting'
                : 'hp.chatNotStarted',
            {
              chat: (c.project ? c.project + ' · ' : '') + c.sessionId.slice(0, 8),
              account: accountLabel(c.account),
              from: c.from ? accountLabel(c.from) : '',
            },
          ),
        ),
      )
    if (d?.orcaClaudeAccounts)
      kids.push(h('p', { class: 'note', 'data-enter': 'orca-accounts' }, t('hp.orcaAccounts')))
    if (d) {
      kids.push(h('h3', { class: 'page-sec' }, t('hp.takeover')), hpRows(d), hpNoneHint(d))
      kids.push(...(hpRules(d) || []))
      kids.push(h('h3', { class: 'page-sec' }, t('hp.recent')), hpRecent(d))
    }
    const plan = hp.plan
    if (plan && (plan.blocked || plan.steps.length)) {
      kids.push(h('h3', { class: 'page-sec' }, t('hp.missing')))
      if (!hp.preview) {
        if (plan.blocked)
          kids.push(
            h('p', { class: 'note note-fail' }, t('hp.blocked', { why: plan.blocked })),
            codeCopy('npm i -g sideby'),
          )
        else {
          kids.push(hpSteps(plan))
          kids.push(
            h(
              'div',
              { class: 'row-actions' },
              h(
                'button',
                {
                  class: 'btn btn-primary',
                  type: 'button',
                  disabled: BOOT.readOnly || hp.previewing,
                  onclick: hpPreview,
                },
                hp.previewing ? spinner() : null,
                t('hp.complete'),
              ),
            ),
          )
        }
      } else kids.push(hpPreviewCard())
    } else if (plan) kids.push(...hpManual(plan))
    kids.push(h('p', { class: 'muted small' }, t('hp.onlySideby')))
  }
  kids.push(hpFailed())
  swapKids(box, kids)
}

// ---------- the Unattended page (spec §3.37, ADR-0058) ----------
// The status in one sentence (as Android's Do Not Disturb says it) with the one action that changes it, the Schedule
// edited in place (each change is written at once and its toast carries the undo), what sessions left for the user,
// and where it works. The status comes with the Panel state; the Pending Decisions are read when the page opens, so
// it opens at its final size. Parts that appear grow in and parts that go away shrink out (uaPatch).
const UA_MS = 15000
const UA_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const UA_PRESET = {
  name: 'Weeknights',
  days: ['mon', 'tue', 'wed', 'thu', 'fri'],
  start: '23:00',
  end: '08:00',
}
const ua = {
  data: null,
  error: null,
  loading: null,
  at: 0,
  nextAt: 0,
  inflight: new Map(),
  opening: false,
  choosing: false,
  choice: null,
  time: '08:00',
  timeInit: '08:00',
  busy: false,
  local: null,
  saves: 0,
  writeSeq: 0,
  rows: [],
  seq: 0,
  gone: {},
  open: {},
  batch: 0,
  showReplied: {},
  showDone: false,
  firstUse: false,
  focus: null,
  wait: undefined,
  waitSaves: 0,
  setupPlan: {},
  setupBusy: {},
  // ADR-0125: ids marked seen (true) or not (false) here, shown before the answer comes back.
  seen: {},
  seenBusy: {},
  // Opened at #urgent (a Portal's badge, the Menu Bar Item): the list is scrolled to once it is drawn.
  toUrgent: location.hash === '#urgent',
}
let uaSaving = Promise.resolve()
function uaStatusNow() {
  return S.state?.unattended || null
}
// The latest status's count, less the ones being marked done right now (the page shows them gone already).
function uaPendingCount() {
  return uaWaitingCount(
    uaStatusNow(),
    [...ua.inflight].map(([id, on]) => ({ id, on })),
  )
}
function loadUa() {
  if (ua.loading) return ua.loading
  const wseq = ua.writeSeq
  ua.loading = (async () => {
    try {
      const d = await api('/api/unattended', {})
      ua.data = d
      ua.error = null
      ua.at = Date.now()
      ua.nextAt = ua.at + 1000
      // WHY: ADR-0094 only keep status from read when no user write started meanwhile.
      if (ua.writeSeq === wseq) uaKeepStatus(d.status)
      for (const id of Object.keys(ua.gone)) if (!d.pending.some((x) => x.id === id)) delete ua.gone[id]
    } catch (e) {
      // The next try waits a full refresh round, whatever the counts say meanwhile.
      ua.error = e
      ua.at = Date.now()
      ua.nextAt = ua.at + AUTO_MS
    }
    ua.loading = null
    uaRedraw()
  })()
  return ua.loading
}
function uaKeepStatus(st) {
  if (!st) return
  if (S.state) S.state.unattended = st
  if (ua.data) ua.data.status = st
}
// Everything that shows the status: the header badge, the tab and the page.
function uaRedraw() {
  renderUaBadge()
  // Draws the page too while it shows.
  renderPageChrome()
}

// A moment relative to now: "08:00" today, else "tomorrow 08:00", "Mon 08:00" or "Nov 3 08:00".
function uaDayWord(ms, now) {
  const w = uaWhen(ms, now)
  if (w.day === 'today') return ''
  if (w.day === 'tomorrow') return t('ua.tomorrow')
  return dateIn(new Date(ms), w.day === 'week' ? { weekday: 'short' } : { month: 'short', day: 'numeric' })
}
// kind: until ("until 08:00"), back ("back on at 08:00") or next ("next: Mon 23:00"; today is said too).
function uaAt(kind, ms) {
  const now = Date.now()
  const time = uaWhen(ms, now).hhmm
  const day = uaDayWord(ms, now) || (kind === 'next' ? t('ua.today') : '')
  return day ? t('ua.' + kind + 'Day', { day, time }) : t('ua.' + kind + 'Today', { time })
}
// A Slot as the page calls it: its name (the preset in the page's language), else its number.
function uaSlotName(slot, i) {
  if (slot?.name) return slot.name === UA_PRESET.name ? t('ua.presetName') : slot.name
  return t('ua.slotN', { n: i + 1 })
}
// In the status sentence: "Slot “Weeknights”", or "Slot 2" for one without a name.
function uaSlotWord(slot, i) {
  return slot.name ? t('ua.slotQuoted', { name: uaSlotName(slot, i) }) : t('ua.slotN', { n: i + 1 })
}
function uaDayNames(style) {
  // 2024-01-01 was a Monday.
  return UA_DAYS.map((_d, i) => dateIn(new Date(2024, 0, 1 + i), { weekday: style }))
}
// WHY: ADR-0094 effective three-state summary parts for card, badge and Portal ("Unattended · screen locked · Slot ...").
function uaSentence(st) {
  const p = uaStatusParts(st)
  const ep = uaEffectiveParts(st)
  const schedule = st.schedule || []
  const slotWord = p.slot !== null && schedule[p.slot] ? uaSlotWord(schedule[p.slot], p.slot) : null
  if (ep.effectiveState === 'unattended') {
    const untilPart = ep.effectiveNoEnd
      ? t('ua.noEnd')
      : ep.effectiveUntil
        ? uaAt('until', ep.effectiveUntil)
        : null
    if (ep.effectiveReason === 'manual') return [t('ua.stateUnattended'), untilPart, t('ua.byHand')]
    if (ep.effectiveReason === 'away-locked') return [t('ua.stateUnattended'), t('ua.whyAwayLocked')]
    if (ep.effectiveReason === 'away-idle') return [t('ua.stateUnattended'), t('ua.whyAwayIdle')]
    if (ep.effectiveReason === 'slot-locked')
      return [
        t('ua.stateUnattended'),
        untilPart,
        slotWord ? t('ua.whySlotLocked', { slot: slotWord }) : t('ua.whyAwayLocked'),
      ]
    if (ep.effectiveReason === 'slot-idle')
      return [
        t('ua.stateUnattended'),
        untilPart,
        slotWord ? t('ua.whySlotIdle', { slot: slotWord }) : t('ua.whyAwayIdle'),
      ]
    return [t('ua.stateUnattended'), untilPart, slotWord]
  }
  if (ep.effectiveState === 'paused')
    return [
      t('ua.paused'),
      ep.effectiveNoEnd || !ep.effectiveUntil ? t('ua.pausedOpen') : uaAt('back', ep.effectiveUntil),
    ]
  if (ep.askingHere)
    return [
      t('ua.stateAsking'),
      ep.effectiveReason === 'probe-failed' ? t('ua.whyProbeFailed') : t('ua.whyHereSlot'),
      ep.effectiveUntil ? uaAt('until', ep.effectiveUntil) : null,
    ]
  return [t('ua.stateAsking'), p.next ? uaAt('next', p.next.at) : null]
}

// WHY: ADR-0094 header badge reflects effective unattended, calm armed slot, or amber pause.
function renderUaBadge() {
  const b = $('ua-badge')
  const st = uaStatusNow()
  const ep = st && uaEffectiveParts(st)
  const show = Boolean(
    ep && (ep.effectiveState === 'unattended' || ep.effectiveState === 'paused' || ep.askingHere),
  )
  if (!show) {
    if (b.hidden || b._leaving) return
    b._drawn = ''
    if (!moving()) {
      b.hidden = true
      return
    }
    const a = b.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 150,
      easing: 'ease-in',
      fill: 'forwards',
    })
    b._leaving = a
    a.finished.then(
      () => {
        if (b._leaving === a) {
          b.hidden = true
          b._leaving = null
          a.cancel()
        }
      },
      () => {},
    )
    return
  }
  if (b._leaving) {
    b._leaving.cancel()
    b._leaving = null
  }
  const kind = ep.effectiveState === 'paused' ? 'paused' : ep.askingHere ? 'calm' : 'on'
  b.classList.toggle('is-calm', kind === 'calm')
  b.classList.toggle('is-paused', kind === 'paused')
  const text =
    kind === 'paused'
      ? ep.effectiveNoEnd || !ep.effectiveUntil
        ? t('ua.badgePaused')
        : t('ua.badgePausedUntil', { back: uaAt('back', ep.effectiveUntil) })
      : kind === 'calm'
        ? t('ua.badgeArmed')
        : ep.effectiveReason === 'away-locked'
          ? t('ua.badgeLocked')
          : ep.effectiveReason === 'away-idle'
            ? t('ua.badgeIdle')
            : ep.effectiveNoEnd || !ep.effectiveUntil
              ? t('ua.badgeOn')
              : t('ua.badge', { until: uaAt('until', ep.effectiveUntil) })
  const tip = kind === 'calm' ? t('ua.badgeArmedTitle') : t('ua.badgeTitle')
  const icName = kind === 'calm' ? 'clock' : 'moon'
  const shape = lang + '|' + kind + '|' + text
  if (b._drawn !== shape) {
    b._drawn = shape
    setKids(b, [icon(icName), h('span', null, text)])
    b.setAttribute('aria-label', text + ' · ' + tip)
    b.title = tip
  }
  if (b.hidden) {
    b.hidden = false
    if (moving())
      b.animate(
        [
          { opacity: 0, transform: 'translateY(-2px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 180, easing: 'ease-out' },
      )
  }
}

// Like patch, and a [data-ua] part that was not there grows in while one that went away shrinks out where it was.
// A first draw animates nothing; reduced motion only switches.
function uaPatch(box, kids) {
  // Parts still shrinking out sit outside the redraw and go back where they were, so a second draw right after
  // the first (the answer to a change) does not cut their motion short.
  const ghosts = [...box.querySelectorAll('[data-ua-ghost]')].map((el) => ({
    el,
    parent: el.parentElement,
    next: el.nextElementSibling,
  }))
  for (const g of ghosts) g.el.remove()
  const shown = Array.from(box.childNodes).some((n) => !keepsToasts(n))
  const old =
    shown && moving()
      ? [...box.querySelectorAll('[data-ua]')].map((el) => ({
          el,
          key: el.getAttribute('data-ua'),
          parent: el.parentElement,
          next: el.nextElementSibling,
        }))
      : []
  const before = new Set(old.map((o) => o.key))
  patch(box, kids)
  for (const g of ghosts.reverse()) {
    if (!g.parent.isConnected) continue
    if (g.next && g.next.parentElement === g.parent) g.parent.insertBefore(g.el, g.next)
    else g.parent.append(g.el)
  }
  if (!old.length) return
  const here = new Set([...box.querySelectorAll('[data-ua]')].map((x) => x.getAttribute('data-ua')))
  for (const x of box.querySelectorAll('[data-ua]')) if (!before.has(x.getAttribute('data-ua'))) uaGrow(x)
  // Last first, so a part that went away with the one after it goes back before that one.
  for (const o of old.reverse()) {
    if (here.has(o.key) || o.el.isConnected || !o.parent.isConnected) continue
    if (o.next && o.next.parentElement === o.parent) o.parent.insertBefore(o.el, o.next)
    else o.parent.append(o.el)
    uaShrink(o.el)
  }
}
function uaBox(el) {
  const cs = getComputedStyle(el)
  return {
    height: el.getBoundingClientRect().height + 'px',
    opacity: 1,
    marginTop: cs.marginTop,
    marginBottom: cs.marginBottom,
    paddingTop: cs.paddingTop,
    paddingBottom: cs.paddingBottom,
    overflow: 'hidden',
  }
}
const UA_FLAT = {
  height: '0px',
  opacity: 0,
  marginTop: '0px',
  marginBottom: '0px',
  paddingTop: '0px',
  paddingBottom: '0px',
  overflow: 'hidden',
}
function uaGrow(el) {
  if (!el.getBoundingClientRect().height) return
  el.animate([UA_FLAT, uaBox(el)], { duration: 180, easing: EASE })
}
function uaShrink(el) {
  // A part on its way out takes no clicks and is not read out.
  el.setAttribute('inert', '')
  el.setAttribute('aria-hidden', 'true')
  el.setAttribute('data-ua-ghost', '')
  el.removeAttribute('data-key')
  folding.add(el)
  const a = el.animate([uaBox(el), UA_FLAT], { duration: 160, easing: EASE, fill: 'forwards' })
  const end = () => {
    folding.delete(el)
    el.remove()
  }
  return a.finished.then(end, end)
}

function uaOpenChooser() {
  const st = uaStatusNow()
  if (!st) return
  if (ua.choosing) {
    uaCloseChooser()
    return
  }
  ua.choosing = true
  ua.choice = uaOnChoices(st.slotEnd, Date.now()).chosen
  ua.time = ua.timeInit = '08:00'
  ua.focus = 'ua-opt-' + ua.choice
  renderUaPage()
}
function uaCloseChooser() {
  ua.choosing = false
  ua.focus = 'ua-main'
  renderUaPage()
}
function uaPick(id, keepFocus = undefined) {
  if (ua.choice === id) return
  ua.choice = id
  if (!keepFocus) ua.focus = 'ua-opt-' + id
  renderUaPage()
}
function uaRadioKeys(e) {
  if (e.key === 'Enter') {
    e.preventDefault()
    uaTurnOn()
    return
  }
  const radios = [...document.querySelectorAll('#unattended-page .ua-radio')]
  const i = radioStep(radios.length, radios.indexOf(e.currentTarget), e.key)
  if (i < 0) return
  e.preventDefault()
  uaPick(radios[i].getAttribute('data-key').slice('ua-opt-'.length))
}
function uaChoiceBody() {
  if (ua.choice === 'slot') return { slotEnd: true }
  if (ua.choice === '4h' || ua.choice === '12h') return { for: ua.choice }
  return { until: uaParseClock(ua.time) }
}
function uaPicked(now) {
  const clock = uaParseClock(ua.time)
  return clock ? uaPickTime(clock, now) : null
}
function uaToastFor(r, resumed) {
  const ep = uaEffectiveParts(r.status)
  const text =
    ep.effectiveState === 'unattended'
      ? ep.effectiveNoEnd || !ep.effectiveUntil
        ? t('ua.toastOnAlways')
        : t('ua.toastOn', { until: uaAt('until', ep.effectiveUntil) })
      : ep.effectiveState === 'paused'
        ? ep.effectiveNoEnd || !ep.effectiveUntil
          ? t('ua.toastPausedOpen')
          : t('ua.toastPaused', { back: uaAt('back', ep.effectiveUntil) })
        : resumed
          ? t('ua.toastResumed')
          : t('ua.toastOff')
  toast(
    text,
    r.undo
      ? { key: 'ua', action: { label: t('toast.undo'), run: () => uaUndo(r.undo) }, duration: 10000 }
      : { key: 'ua' },
  )
}
async function uaChange(route, body, after) {
  if (ua.busy) return
  const first = !uaStatusNow()?.configured
  ua.writeSeq++
  ua.busy = true
  renderUaPage()
  try {
    const r = await api(route, body)
    if (first) ua.firstUse = true
    if (after) after()
    uaKeepStatus(r.status)
    ua.focus = 'ua-main'
    uaToastFor(r, route === '/api/unattended/pause' && body && body.off === true)
  } catch (e) {
    toast(e.message, { kind: 'fail' })
  }
  ua.busy = false
  uaRedraw()
}
function uaTurnOn() {
  if (ua.choice === 'time' && !uaPicked(Date.now())) return
  uaChange('/api/unattended/on', uaChoiceBody(), () => {
    ua.choosing = false
  })
}
function uaTurnOff() {
  uaChange('/api/unattended/off', {}, () => {
    ua.choosing = false
  })
}
function uaPauseNow() {
  uaChange('/api/unattended/pause', {}, () => {
    ua.choosing = false
  })
}
function uaResumePause() {
  uaChange('/api/unattended/pause', { off: true }, () => {
    ua.choosing = false
  })
}
// WHY: ADR-0094 optimistic switches for whenAway and askWhileHere with Undo toast.
async function uaSetWhenAway(enabled) {
  const cur = uaStatusNow()
  if (!cur || ua.busy) return
  ua.writeSeq++
  const prev = Object.assign({}, cur.whenAway || { enabled: false, idleMinutes: 10 })
  cur.whenAway = Object.assign({}, prev, { enabled })
  uaRedraw()
  try {
    const r = await api('/api/unattended/when-away', { enabled })
    uaKeepStatus(r.status)
    toast(
      t(enabled ? 'ua.whenAwayOnToast' : 'ua.whenAwayOffToast'),
      r.changed
        ? {
            key: 'ua-when-away',
            action: { label: t('toast.undo'), run: () => uaSetWhenAway(r.before) },
            duration: 10000,
          }
        : { key: 'ua-when-away' },
    )
  } catch (e) {
    if (uaStatusNow() === cur) cur.whenAway = prev
    toast(e.message, { kind: 'fail' })
  }
  uaRedraw()
}
async function uaSetAskWhileHere(enabled) {
  const cur = uaStatusNow()
  if (!cur || ua.busy) return
  ua.writeSeq++
  const prevAsk = cur.askWhileHere
  const prevPrompt = cur.askWhileHerePrompt
  cur.askWhileHere = enabled
  cur.askWhileHerePrompt = false
  uaRedraw()
  try {
    const r = await api('/api/unattended/ask-while-here', { enabled })
    uaKeepStatus(r.status)
    toast(
      t(enabled ? 'ua.askWhileHereOnToast' : 'ua.askWhileHereOffToast'),
      r.changed
        ? {
            key: 'ua-ask-here',
            action: { label: t('toast.undo'), run: () => uaSetAskWhileHere(r.before) },
            duration: 10000,
          }
        : { key: 'ua-ask-here' },
    )
  } catch (e) {
    if (uaStatusNow() === cur) {
      cur.askWhileHere = prevAsk
      cur.askWhileHerePrompt = prevPrompt
    }
    toast(e.message, { kind: 'fail' })
  }
  uaRedraw()
}
async function uaUndo(undo) {
  try {
    const r = await api(undo.route, undo.body)
    uaKeepStatus(r.status)
    toast(t('ua.undone'), { key: 'ua' })
  } catch (e) {
    toast(e.message, { kind: 'fail' })
  }
  uaRedraw()
}

// Each row keeps an id while the page shows it, so a removed Slot is the row that leaves and an edited one stays the
// same element (focus stays in its time field). A Schedule changed elsewhere matches rows by what they cover.
function uaSchedule() {
  const st = uaStatusNow()
  return ua.local || st?.schedule || []
}
function uaRowsFor(list) {
  const prev = ua.rows
  let rows = []
  if (prev.length === list.length) rows = list.map((slot, i) => ({ id: prev[i].id, slot }))
  else {
    const used = new Set()
    rows = list.map((slot) => {
      const same = prev.find(
        (r) => !used.has(r.id) && uaSameSlot(r.slot, slot) && (r.slot.name || '') === (slot.name || ''),
      )
      const id = same ? same.id : 'n' + ++ua.seq
      used.add(id)
      return { id, slot }
    })
  }
  ua.rows = rows
  return rows
}
function uaSaveSchedule(next, message, opts = undefined) {
  opts = opts || {}
  ua.local = next.map((s) => Object.assign({}, s, { days: [...s.days] }))
  ua.saves++
  if (!uaStatusNow()?.configured) ua.firstUse = true
  renderUaPage()
  uaSaving = uaSaving.then(async () => {
    try {
      const r = await api('/api/unattended/schedule', { schedule: next })
      uaKeepStatus(r.status)
      if (r.changed)
        toast(
          opts.undone ? t('ua.undone') : message,
          opts.undone
            ? { key: 'ua-schedule' }
            : {
                key: 'ua-schedule',
                action: {
                  label: t('toast.undo'),
                  run: () => uaSaveSchedule(r.previous, '', { undone: true }),
                },
                duration: 10000,
              },
        )
    } catch (e) {
      toast(e.message, { kind: 'fail' })
    }
    // The page shows what the config holds once every change is written; a failed one goes back.
    if (!--ua.saves) ua.local = null
    uaRedraw()
  })
}
function uaEdit(id, change, message) {
  const rows = uaRowsFor(uaSchedule())
  const i = rows.findIndex((r) => r.id === id)
  if (i < 0) return
  const next = rows.map((r) => r.slot)
  const slot = change(Object.assign({}, next[i], { days: [...next[i].days] }))
  if (!slot) return
  next[i] = slot
  uaSaveSchedule(next, message)
}
function uaTimeSave(input, id, which) {
  const rows = uaRowsFor(uaSchedule())
  const row = rows.find((r) => r.id === id)
  if (!row) return
  // A field emptied or half typed goes back to what is saved; 730 or 7:30 is written as 07:30.
  const v = uaParseClock(input.value)
  input.value = v || row.slot[which]
  if (!v || v === row.slot[which]) return
  uaEdit(
    id,
    (s) => {
      s[which] = v
      return s
    },
    t('ua.saved'),
  )
}
// The page's own 24-hour field (the browser's time field follows its language: 11:00 PM on a Chinese page). HH:MM
// typed (730, 7:30 and 07:30 all work), the arrow keys step the hour or the minute the caret is in, Enter commits.
// What it accepts is its pattern, so a value it cannot take is marked while typing, without a redraw.
const UA_CLOCK = ' *([01]?[0-9]|2[0-3])([:：.]?[0-5][0-9])? *'
function uaClockField(value, props, commit) {
  return h(
    'input',
    Object.assign(
      {
        type: 'text',
        class: 'ua-time',
        value,
        inputmode: 'numeric',
        maxlength: '5',
        autocomplete: 'off',
        spellcheck: 'false',
        placeholder: 'HH:MM',
        pattern: UA_CLOCK,
        onkeydown: (e) => uaClockKeys(e, commit),
      },
      props,
    ),
  )
}
function uaClockKeys(e, commit) {
  const el = e.currentTarget
  if (e.key === 'Enter') {
    e.preventDefault()
    commit(el)
    return
  }
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  e.preventDefault()
  const part = (el.selectionStart || 0) <= 2 ? 'h' : 'm'
  const step = e.key === 'ArrowUp' ? 1 : -1
  el.value = uaStepClock(el.value, part, step) || uaStepClock(el.getAttribute('value') || '00:00', part, step)
  el.setSelectionRange(part === 'h' ? 0 : 3, part === 'h' ? 2 : 5)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
function uaRemove(id) {
  const rows = uaRowsFor(uaSchedule())
  const i = rows.findIndex((r) => r.id === id)
  if (i < 0) return
  ua.rows = rows.filter((r) => r.id !== id)
  const after = ua.rows[i] || ua.rows[i - 1]
  ua.focus = after ? 'ua-del-' + after.id : 'ua-add'
  uaSaveSchedule(
    ua.rows.map((r) => r.slot),
    t('ua.slotRemoved'),
  )
}
function uaAdd(slot, message) {
  const rows = uaRowsFor(uaSchedule())
  const id = 'n' + ++ua.seq
  ua.rows = rows.concat([{ id, slot }])
  uaSaveSchedule(
    ua.rows.map((r) => r.slot),
    message,
  )
}
// A new Slot covers the days no Slot has yet (all of them when none is left), overnight.
function uaNewSlot() {
  const taken = new Set(uaSchedule().flatMap((s) => s.days))
  const free = UA_DAYS.filter((d) => !taken.has(d))
  return { days: free.length ? free : [...UA_DAYS], start: '23:00', end: '08:00' }
}
function uaSlotRow(r, i, names, short) {
  const s = r.slot
  const label = uaSlotName(s, i)
  const off = BOOT.readOnly
  const night = uaSlotNight(s)
  const time = (which) =>
    uaClockField(
      s[which],
      {
        disabled: off,
        'data-key': 'ua-' + which + '-' + r.id,
        'aria-label': t(which === 'start' ? 'ua.startOf' : 'ua.endOf', { slot: label }),
        onblur: (e) => uaTimeSave(e.target, r.id, which),
      },
      (el) => uaTimeSave(el, r.id, which),
    )
  return h(
    'li',
    { class: 'ua-slot', 'data-key': 'ua-slot-' + r.id, 'data-ua': 'slot-' + r.id, 'data-patch': '' },
    h('span', { class: 'ua-slot-name' }, label),
    h(
      'div',
      { class: 'ua-days', role: 'group', 'aria-label': t('ua.daysOf', { slot: label }), 'data-patch': '' },
      UA_DAYS.map((d, k) => {
        const on = s.days.includes(d)
        const last = on && s.days.length === 1
        return h(
          'button',
          {
            class: 'ua-day',
            type: 'button',
            'data-key': 'ua-day-' + r.id + '-' + d,
            'aria-pressed': String(on),
            'aria-label': names[k],
            'data-tip': last ? t('ua.keepDay') : names[k],
            disabled: off || last,
            onclick: () =>
              uaEdit(
                r.id,
                (x) => {
                  const days = uaToggleDay(x.days, d)
                  return days ? Object.assign(x, { days }) : null
                },
                t('ua.saved'),
              ),
          },
          short[k],
        )
      }),
    ),
    h(
      'div',
      { class: 'ua-times', 'data-patch': '' },
      time('start'),
      h('span', { class: 'ua-dash', 'aria-hidden': 'true' }, '–'),
      time('end'),
      night
        ? h('span', { class: 'ua-night chip chip-sm' }, t(night === 'next' ? 'ua.overnight' : 'ua.allDay'))
        : null,
    ),
    h(
      'button',
      {
        class: 'icon-btn ua-del',
        type: 'button',
        'data-key': 'ua-del-' + r.id,
        'aria-label': t('ua.remove', { slot: label }),
        'data-tip': t('ua.remove', { slot: label }),
        disabled: off,
        onclick: () => uaRemove(r.id),
      },
      icon('x'),
    ),
  )
}
function uaSeg(name, cur, onPick, ro) {
  if (ro) return h('span', { class: 'chip chip-sm' + (cur ? ' chip-ok' : '') }, t(cur ? 'ah.on' : 'ah.off'))
  return h(
    'div',
    { class: 'seg', role: 'group', 'aria-label': name, 'data-patch': '' },
    [
      [true, t('ah.on')],
      [false, t('ah.off')],
    ].map(([v, text]) =>
      h(
        'button',
        {
          class: 'seg-btn',
          type: 'button',
          'aria-pressed': String(v === cur),
          onclick: () => {
            if (v !== cur) onPick(v)
          },
        },
        text,
      ),
    ),
  )
}
function uaWhenAwayBlock(st, ep) {
  const ro = BOOT.readOnly || Boolean(st.problem)
  const label = t('ua.whenAway')
  return fm(
    'ua-when-away',
    h(
      'div',
      { class: 'ua-toggle-card', 'data-key': 'ua-when-away', 'data-ua': 'when-away', 'data-patch': '' },
      h(
        'div',
        { class: 'ua-toggle-copy' },
        h('b', null, label),
        h('p', { class: 'muted small' }, t('ua.whenAwayNote')),
      ),
      uaSeg(label, ep.whenAwayOn, uaSetWhenAway, ro),
    ),
  )
}
function uaScheduleBlock(st, ep) {
  const list = uaSchedule()
  const rows = uaRowsFor(list)
  const names = uaDayNames('long')
  const short = t('ua.days').split(',')
  const hasPreset = list.some((s) => uaSameSlot(s, UA_PRESET))
  const off = BOOT.readOnly
  const out = [
    h(
      'div',
      { class: 'page-sec-head' },
      h('h3', { class: 'page-sec' }, t('ua.schedule')),
      h('p', { class: 'muted small' }, t('ua.scheduleNote')),
    ),
  ]
  if (ep?.askWhileHerePrompt && !off && !st.problem) {
    out.push(
      h(
        'div',
        { class: 'ua-ask-prompt', 'data-key': 'ua-ask-prompt', 'data-ua': 'ask-prompt', 'data-patch': '' },
        h('span', null, t('ua.askWhileHerePrompt')),
        h(
          'button',
          {
            class: 'btn btn-primary btn-sm',
            type: 'button',
            'data-key': 'ua-ask-prompt-btn',
            onclick: () => uaSetAskWhileHere(true),
          },
          t('ua.askWhileHereEnable'),
        ),
      ),
    )
  }
  if (ep && (rows.length || ep.askWhileHereOn)) {
    const askLabel = t('ua.askWhileHere')
    out.push(
      h(
        'div',
        {
          class: 'ua-toggle-card',
          'data-key': 'ua-ask-while-here',
          'data-ua': 'ask-while-here',
          'data-patch': '',
        },
        h(
          'div',
          { class: 'ua-toggle-copy' },
          h('b', null, askLabel),
          h('p', { class: 'muted small' }, t('ua.askWhileHereNote')),
        ),
        uaSeg(askLabel, ep.askWhileHereOn, uaSetAskWhileHere, off || Boolean(st?.problem)),
      ),
    )
  }
  out.push(
    rows.length
      ? h(
          'ul',
          { class: 'ua-slots', 'data-key': 'ua-slots', 'data-ua': 'slots', 'data-patch': '' },
          rows.map((r, i) => uaSlotRow(r, i, names, short)),
        )
      : h(
          'p',
          { class: 'note ua-empty', 'data-key': 'ua-slots-none', 'data-ua': 'slots-none' },
          t('ua.scheduleEmpty'),
        ),
  )
  out.push(
    h(
      'div',
      { class: 'row-actions ua-add-row', 'data-key': 'ua-add-row', 'data-patch': '' },
      fm(
        'ua-add',
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            'data-key': 'ua-add',
            disabled: off,
            onclick: () => uaAdd(uaNewSlot(), t('ua.slotAdded')),
          },
          icon('plus'),
          t('ua.addSlot'),
        ),
      ),
      hasPreset
        ? null
        : h(
            'button',
            {
              class: 'btn btn-sm',
              type: 'button',
              'data-key': 'ua-preset',
              disabled: off,
              onclick: () =>
                uaAdd(Object.assign({}, UA_PRESET, { days: [...UA_PRESET.days] }), t('ua.presetAdded')),
            },
            icon('moon'),
            t('ua.preset'),
          ),
    ),
  )
  return out
}

function uaWhenShort(iso) {
  const ms = Date.parse(iso)
  const now = Date.now()
  const w = uaWhen(ms, now)
  return w.day === 'today' ? w.hhmm : dateIn(new Date(ms), { month: 'short', day: 'numeric' }) + ' ' + w.hhmm
}
async function uaDone(ids, all = undefined) {
  const before = uaStatusNow()
  for (const id of ids) {
    ua.gone[id] = true
    ua.inflight.set(id, before)
  }
  uaRedraw()
  try {
    const r = await api(
      '/api/unattended/pending',
      all ? { all: true } : ids.length > 1 ? { ids } : { id: ids[0] },
    )
    const done = r.ids
    // A status read meanwhile already counts without them; only the one from before is lowered.
    if (before && uaStatusNow() === before) {
      before.pending = Math.max(0, before.pending - done.length)
      if (Array.isArray(before.pendingIds))
        before.pendingIds = before.pendingIds.filter((id) => !done.includes(id))
    }
    for (const id of ids) ua.inflight.delete(id)
    // Each mark has its own toast and Undo: a second mark does not take the first one's away.
    // Done elsewhere meanwhile (another tab, the CLI): nothing was marked here, so there is nothing to undo.
    if (!done.length) toast(t('ua.doneAlready'))
    else
      toast(done.length > 1 ? tn('ua.doneMany', done.length) : t('ua.doneOne'), {
        key: 'ua-done-' + ++ua.batch,
        duration: 10000,
        action: BOOT.readOnly ? undefined : { label: t('toast.undo'), run: () => uaReopen(done) },
      })
  } catch (e) {
    for (const id of ids) {
      delete ua.gone[id]
      ua.inflight.delete(id)
    }
    // ADR-0126: a toast of its own per failed mark, so two cards failing alike never merge into one.
    toast(e.message, { kind: 'fail', key: 'ua-done-fail-' + ++ua.batch })
  }
  uaRedraw()
}
// "Seen" on an urgent one (ADR-0125): it stays open, only the badge stops counting it; the toast carries the undo.
async function uaSeen(id, seen) {
  ua.seen[id] = seen
  ua.seenBusy[id] = true
  uaRedraw()
  try {
    const r = await api('/api/unattended/pending/seen', { ids: [id], seen })
    if (seen && r.ids.length)
      toast(t('ua.seenOne'), {
        key: 'ua-seen-' + ++ua.batch,
        duration: 10000,
        action: BOOT.readOnly ? undefined : { label: t('toast.undo'), run: () => uaSeen(id, false) },
      })
    else if (!seen) toast(t('ua.unseenOne'))
    await loadUa()
  } catch (e) {
    delete ua.seen[id]
    toast(e.message, { kind: 'fail' })
  }
  // WHY: the local mark stays after success, so a read that started before the write cannot count it again.
  delete ua.seenBusy[id]
  uaRedraw()
}
const uaIsSeen = (x) => (ua.seen[x.id] !== undefined ? ua.seen[x.id] : Boolean(x.seenAt))
// "Waiting for your OK" (ADR-0125): the open ones nobody touched that ask to deploy, send, merge, delete, change
// production or pay, on top of the page, oldest first. A seen one stays in its place, quieter, until it is marked done,
// so a click never moves the row under the pointer.
// A Portal that frames the Panel (same origin only) hears the urgent counts as they change, so its badge follows a
// Seen or Done here without a reload (ADR-0125): `{ source: 'sideby', type: 'pending-urgent', urgent, unseen }`.
let uaPosted = ''
function uaPostUrgent(urgent, unseen) {
  const said = urgent + ':' + unseen
  if (said === uaPosted || window.parent === window) return
  uaPosted = said
  try {
    window.parent.postMessage({ source: 'sideby', type: 'pending-urgent', urgent, unseen }, location.origin)
  } catch {}
}
function uaUrgentBlock(st) {
  if (!ua.data || st.problem) return []
  const off = BOOT.readOnly
  const list = ua.data.pending
    .filter((x) => x.urgent && !ua.gone[x.id])
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  uaPostUrgent(list.length, list.filter((x) => !uaIsSeen(x)).length)
  // Opened at #urgent: say that nothing waits, for as long as the address asks for this list.
  if (!list.length)
    return ua.toUrgent || location.hash === '#urgent'
      ? [
          h(
            'p',
            { class: 'note ua-empty ua-urgent', 'data-key': 'ua-urgent', 'data-find': 'ua-urgent' },
            icon('check'),
            t('ua.urgentEmpty'),
          ),
        ]
      : []
  const unseen = list.filter((x) => !uaIsSeen(x)).length
  return [
    h(
      'section',
      {
        class: 'ua-urgent',
        'data-key': 'ua-urgent',
        'data-ua': 'urgent',
        'data-find': 'ua-urgent',
        'data-patch': '',
        'aria-labelledby': 'h-ua-urgent',
      },
      h(
        'div',
        { class: 'page-sec-head', 'data-patch': '' },
        h(
          'h3',
          { class: 'page-sec', id: 'h-ua-urgent' },
          t('ua.urgent'),
          ' ',
          h('span', { class: 'tab-count' }, String(list.length)),
        ),
        h(
          'p',
          { class: 'muted small' },
          unseen < list.length ? t('ua.urgentNoteSeen', { n: unseen }) : t('ua.urgentNote'),
        ),
      ),
      h(
        'ul',
        { class: 'ua-items ua-urgent-list', 'data-patch': '' },
        list.map((x) => {
          const seen = uaIsSeen(x)
          const long = x.text.length > 280 || x.text.split('\n').length > 5
          const open = Boolean(ua.open[x.id])
          return h(
            'li',
            {
              class: 'ua-item ua-urgent-item' + (seen ? ' is-seen' : ''),
              'data-key': 'ua-u-' + x.id,
              'data-ua': 'u-' + x.id,
              'data-patch': '',
            },
            h(
              'div',
              { class: 'ua-item-meta' },
              h('span', { class: 'chip chip-sm chip-warn' }, t('ua.urgentCat.' + x.urgent)),
              h('span', { class: 'chip chip-sm' }, x.project ? x.projectName : t('ua.projOther')),
              h('time', { class: 'muted small', datetime: x.at }, uaWhenShort(x.at)),
              x.accountLabel || x.account
                ? h('span', { class: 'muted small' }, x.accountLabel || x.account)
                : null,
              seen ? h('span', { class: 'muted small' }, t('ua.seenMark')) : null,
            ),
            h('p', { class: 'ua-text' + (long && !open ? ' is-clamped' : '') }, x.text),
            h(
              'div',
              { class: 'ua-item-actions' },
              long
                ? h(
                    'button',
                    {
                      class: 'link-btn small',
                      type: 'button',
                      'data-key': 'ua-umore-' + x.id,
                      'aria-expanded': String(open),
                      onclick: () => {
                        ua.open[x.id] = !open
                        renderUaPage()
                      },
                    },
                    t(open ? 'ua.less' : 'ua.more'),
                  )
                : null,
              x.sessionId && (x.live || x.resume)
                ? h(
                    'button',
                    {
                      class: 'btn btn-sm',
                      type: 'button',
                      'data-key': 'ua-uback-' + x.id,
                      'data-tip': x.live ? t('ua.backLive') : x.resume,
                      onclick: () => uaBack(x),
                    },
                    icon(x.live ? 'messages' : 'copy'),
                    t('ua.back'),
                  )
                : null,
              // Stays in place once pressed, so focus never lands on Done by itself.
              h(
                'button',
                {
                  class: 'btn btn-sm',
                  type: 'button',
                  'data-key': 'ua-seen-' + x.id,
                  'aria-pressed': String(seen),
                  'data-tip': t(seen ? 'ua.unseenTip' : 'ua.seenTip'),
                  disabled: off || Boolean(ua.seenBusy[x.id]),
                  onclick: () => uaSeen(x.id, !seen),
                },
                icon('eye'),
                t('ua.seen'),
              ),
              h(
                'button',
                {
                  class: 'btn btn-sm',
                  type: 'button',
                  'data-key': 'ua-udone-' + x.id,
                  disabled: off,
                  onclick: () => uaDone([x.id]),
                },
                icon('check'),
                t('ua.done'),
              ),
            ),
          )
        }),
      ),
    ),
  ]
}
// Undo after "Done", and "Reopen" in the done list (said: what the toast says then).
async function uaReopen(ids, said = undefined) {
  try {
    await api('/api/unattended/pending', { ids, done: false })
    for (const id of ids) delete ua.gone[id]
    toast(said || t('ua.undone'))
  } catch (e) {
    toast(e.message, { kind: 'fail' })
  }
  await load({ silent: true })
  await loadUa()
  // The done list hid them while they were reopened; it shows what the answer says now.
  for (const id of ids) delete ua.gone['re:' + id]
  uaRedraw()
}
// "Back to the session": a running one is on the Sessions page; an ended one resumes with the copied command.
function uaBack(d) {
  if (d.live) {
    hs.mode = 'live'
    sp.drawn = ''
    setPage('sessions')
    const find = () => {
      const row = document.querySelector('#sessions-page [data-session="' + CSS.escape(d.sessionId) + '"]')
      if (!row) return false
      row.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' })
      palFlash(row)
      return true
    }
    // The Sessions page may still be reading its first answer.
    let tries = 0
    const look = () => {
      if (!find() && ++tries < 20) setTimeout(look, 150)
    }
    requestAnimationFrame(look)
    return
  }
  if (d.resume) copyText(d.resume, t('ua.resumeWhat'))
}
// ADR-0126: the rows of one card (same session, kept close together) under a line with their count. Its Done marks
// exactly the rows drawn in it, through the same path as each row's Done, so its Undo reopens exactly those. Past
// UA_CARD_MAX rows one request could pass the Panel's 64 KiB body limit, so such a card has no Done of its own.
const UA_CARD_MAX = 500
function uaCardBlock(c, row, off) {
  if (c.items.length < 2) return c.items.map(row)
  const ids = c.items.map((x) => x.id)
  const key = ids[0]
  // WHY: the patcher keeps a node whose key and markup did not change, onclick and all; a key naming every member
  // gives a card whose rows changed a new button.
  return [
    h(
      'li',
      { class: 'ua-card', 'data-key': 'ua-c-' + key, 'data-ua': 'c-' + key, 'data-patch': '' },
      h(
        'div',
        { class: 'ua-card-head', 'data-patch': '' },
        h('span', { class: 'muted small' }, tn('ua.cardCount', ids.length)),
        ids.length > UA_CARD_MAX
          ? null
          : h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                'data-key': 'ua-cdone-' + ids.join(','),
                disabled: off,
                onclick: () => uaDone(ids),
              },
              icon('check'),
              tn('ua.cardDone', ids.length),
            ),
      ),
      h('ul', { class: 'ua-items ua-card-items', 'data-patch': '' }, c.items.map(row)),
    ),
  ]
}
function uaPendingBlock(st) {
  const off = BOOT.readOnly || Boolean(st.problem)
  const head = h(
    'div',
    { class: 'page-sec-head ua-pending-head' },
    h('h3', { class: 'page-sec' }, t('ua.pending')),
    h('p', { class: 'muted small' }, t('ua.pendingNote')),
  )
  if (ua.error && !ua.data)
    return [
      head,
      errorNote(ua.error, () => {
        ua.error = null
        loadUa()
      }),
    ]
  if (!ua.data) return [head, h('p', { class: 'muted' }, spinner(), ' ', t('ua.loading'))]
  // Until the folder is fixed nothing is read; "nothing waits" would not be true.
  if (st.problem) return [head, h('p', { class: 'note', 'data-key': 'ua-blocked' }, t('ua.pendingBlocked'))]
  const list = ua.data.pending.filter((d) => !ua.gone[d.id])
  // Marked done in the last 30 days, folded at the end: one marked by mistake is reopened there.
  const doneList = (ua.data.done || []).filter((d) => !ua.gone['re:' + d.id])
  const doneFold = doneList.length
    ? h(
        'div',
        {
          class: 'ua-fold ua-done-fold',
          'data-key': 'ua-df',
          'data-ua': 'df',
          'data-find': 'ua-done',
          'data-patch': '',
        },
        h(
          'button',
          {
            class: 'group-toggle ua-fold-btn',
            type: 'button',
            'data-key': 'ua-df-btn',
            'aria-expanded': String(ua.showDone),
            'aria-controls': 'ua-df-body',
            onclick: () => {
              ua.showDone = !ua.showDone
              renderUaPage()
            },
          },
          icon('chevron', 'chev'),
          h('span', null, tn('ua.doneShow', doneList.length)),
        ),
        ua.showDone
          ? h(
              'div',
              { class: 'ua-fold-body', id: 'ua-df-body', 'data-key': 'ua-df-body', 'data-patch': '' },
              h('p', { class: 'muted small ua-fold-note' }, t('ua.doneListNote')),
              h(
                'ul',
                { class: 'ua-items ua-done-list', 'data-patch': '' },
                doneList.map((x) =>
                  h(
                    'li',
                    {
                      class: 'ua-item',
                      'data-key': 'ua-d-' + x.id,
                      'data-ua': 'd-' + x.id,
                      'data-patch': '',
                    },
                    h(
                      'div',
                      { class: 'ua-item-meta' },
                      h('span', { class: 'chip chip-sm' }, x.project ? x.projectName : t('ua.projOther')),
                      h('span', { class: 'muted small' }, t('ua.doneWhen', { when: uaWhenShort(x.doneAt) })),
                    ),
                    h('p', { class: 'ua-text is-clamped' }, x.text),
                    h(
                      'div',
                      { class: 'ua-item-actions' },
                      h(
                        'button',
                        {
                          class: 'btn btn-sm',
                          type: 'button',
                          'data-key': 'ua-reopen-' + x.id,
                          disabled: BOOT.readOnly,
                          onclick: () => {
                            ua.gone['re:' + x.id] = true
                            uaRedraw()
                            uaReopen([x.id], t('ua.reopenedOne'))
                          },
                        },
                        icon('refresh'),
                        t('ua.reopen'),
                      ),
                    ),
                  ),
                ),
              ),
            )
          : null,
      )
    : null
  if (!list.length)
    return [
      head,
      h(
        'p',
        { class: 'note ua-empty', 'data-key': 'ua-none', 'data-ua': 'none' },
        icon('check'),
        t('ua.pendingEmpty'),
      ),
      doneFold,
    ]
  const row = (x) => {
    const long = x.text.length > 280 || x.text.split('\n').length > 5
    const open = Boolean(ua.open[x.id])
    const replied = x.state === 'replied' && x.repliedAt
    return h(
      'li',
      {
        class: 'ua-item' + (replied ? ' is-replied' : ''),
        'data-key': 'ua-i-' + x.id,
        'data-ua': 'i-' + x.id,
        'data-patch': '',
      },
      h(
        'div',
        { class: 'ua-item-meta' },
        h(
          'span',
          {
            class:
              'chip chip-sm' +
              (x.kind === 'question' ? ' chip-accent' : x.kind === 'permission' ? ' chip-warn' : ''),
          },
          t('ua.kind.' + x.kind),
        ),
        h('time', { class: 'muted small', datetime: x.at }, uaWhenShort(x.at)),
        x.waited ? h('span', { class: 'muted small' }, t('ua.waited', { n: x.waited })) : null,
        x.agentType ? h('span', { class: 'muted small' }, t('ua.agent', { type: x.agentType })) : null,
        replied
          ? h(
              'span',
              {
                class: 'chip chip-sm ua-replied',
                'data-tip': t('ua.repliedTip', { when: uaWhenShort(x.repliedAt) }),
              },
              t('ua.replied', { ago: ago(x.repliedAt) }),
            )
          : null,
        x.replyCheck === 'no-record' ? h('span', { class: 'muted small' }, t('ua.noRecord')) : null,
      ),
      h('p', { class: 'ua-text' + (long && !open ? ' is-clamped' : '') }, x.text),
      h(
        'div',
        { class: 'ua-item-actions' },
        long
          ? h(
              'button',
              {
                class: 'link-btn small',
                type: 'button',
                'data-key': 'ua-more-' + x.id,
                'aria-expanded': String(open),
                onclick: () => {
                  ua.open[x.id] = !open
                  renderUaPage()
                },
              },
              t(open ? 'ua.less' : 'ua.more'),
            )
          : null,
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            'data-key': 'ua-done-' + x.id,
            disabled: off,
            onclick: () => uaDone([x.id]),
          },
          icon('check'),
          t('ua.done'),
        ),
      ),
    )
  }
  // By Project (ADR-0078), then by the session that left them; what nobody touched first at every level.
  const session = (g) => {
    const d = g.first
    // Kept outside a session (a defer typed in a terminal): no account or tool to name.
    const known = d.account || (d.family && d.family !== 'unknown')
    const who = d.accountLabel || d.account || (known ? family(d.family).title : t('ua.noSession'))
    const where = d.cwd ? h('code', { class: 'ua-cwd' }, d.cwd) : null
    const state = !d.sessionId
      ? known
        ? t('ua.noSession')
        : null
      : d.live
        ? t('ua.liveIn', { account: d.live.accountLabel || who })
        : t('ua.ended')
    const back =
      d.sessionId && (d.live || d.resume)
        ? h(
            'button',
            {
              class: 'btn btn-sm',
              type: 'button',
              'data-key': 'ua-back-' + g.key,
              'data-tip': d.live ? t('ua.backLive') : d.resume,
              onclick: () => uaBack(d),
            },
            icon(d.live ? 'messages' : 'copy'),
            t('ua.back'),
          )
        : null
    return h(
      'section',
      {
        class: 'ua-group',
        'data-key': 'ua-g-' + g.key,
        'data-ua': 'g-' + g.key,
        'data-patch': '',
        'aria-label': who,
      },
      h(
        'div',
        { class: 'ua-group-head', 'data-patch': '' },
        h(
          'div',
          { class: 'ua-group-who' },
          h('b', null, who),
          where,
          state ? h('span', { class: 'muted small' }, state) : null,
        ),
        back,
      ),
      h(
        'ul',
        { class: 'ua-items', 'data-patch': '' },
        uaCards(g.items, ua.data.pending, ua.gone).flatMap((c) => uaCardBlock(c, row, off)),
      ),
    )
  }
  // In each Project the untouched ones show; the ones written in afterwards fold under them (writing there does not
  // mean it was finished), each with its own Done, and a counted mark for all of them with a caution.
  const box = h(
    'div',
    { class: 'ua-groups', 'data-key': 'ua-groups', 'data-ua': 'groups', 'data-patch': '' },
    uaGroupByProject(list).map((p, i) => {
      const counts = [
        p.open ? tn('ua.projOpen', p.open) : null,
        p.replied ? tn('ua.projReplied', p.replied) : null,
      ]
        .filter(Boolean)
        .join(' · ')
      const openBlocks = p.sessions.filter((g) => g.first.state !== 'replied')
      const repliedBlocks = p.sessions.filter((g) => g.first.state === 'replied')
      const repliedIds = repliedBlocks.flatMap((g) => g.items).map((x) => x.id)
      const shown = Boolean(ua.showReplied[p.key])
      const name = p.project ? p.name : t('ua.projOther')
      return h(
        'section',
        {
          class: 'ua-proj',
          'data-key': 'ua-p-' + p.key,
          'data-ua': 'p-' + p.key,
          'data-patch': '',
          'aria-label': name,
        },
        h(
          'div',
          { class: 'ua-proj-head', 'data-patch': '' },
          h(
            'div',
            { class: 'ua-proj-who' },
            h(
              'h4',
              { class: 'ua-proj-name', 'data-tip': p.project || null },
              icon('folder'),
              h('span', null, name),
            ),
            h('span', { class: 'muted small' }, counts),
          ),
        ),
        openBlocks.length
          ? h(
              'div',
              { class: 'ua-proj-sessions', 'data-key': 'ua-po-' + p.key, 'data-patch': '' },
              openBlocks.map(session),
            )
          : null,
        repliedIds.length
          ? h(
              'div',
              { class: 'ua-fold', 'data-key': 'ua-rf-' + p.key, 'data-ua': 'rf-' + p.key, 'data-patch': '' },
              h(
                'button',
                {
                  class: 'group-toggle ua-fold-btn',
                  type: 'button',
                  'data-key': 'ua-rf-btn-' + p.key,
                  'aria-expanded': String(shown),
                  'aria-controls': 'ua-rf-' + i,
                  onclick: () => {
                    ua.showReplied[p.key] = !shown
                    renderUaPage()
                  },
                },
                icon('chevron', 'chev'),
                h('span', null, tn('ua.repliedShow', repliedIds.length)),
              ),
              shown
                ? h(
                    'div',
                    {
                      class: 'ua-fold-body',
                      id: 'ua-rf-' + i,
                      'data-key': 'ua-rb-' + p.key,
                      'data-patch': '',
                    },
                    h(
                      'div',
                      { class: 'ua-fold-note', 'data-patch': '' },
                      h('p', { class: 'muted small' }, t('ua.repliedCaution')),
                      h(
                        'button',
                        {
                          class: 'btn btn-sm',
                          type: 'button',
                          'data-key': 'ua-rdone-' + p.key,
                          disabled: off,
                          onclick: () => uaDone(repliedIds),
                        },
                        icon('check'),
                        tn('ua.repliedBatch', repliedIds.length),
                      ),
                    ),
                    h('div', { class: 'ua-proj-sessions', 'data-patch': '' }, repliedBlocks.map(session)),
                  )
                : null,
            )
          : null,
      )
    }),
  )
  const all =
    list.length > 1
      ? h(
          'button',
          {
            class: 'link-btn small',
            type: 'button',
            'data-key': 'ua-all',
            disabled: off,
            onclick: () =>
              uaDone(
                list.map((x) => x.id),
                true,
              ),
          },
          tn('ua.allDoneN', list.length),
        )
      : null
  return [
    h(
      'div',
      { class: 'page-sec-head ua-pending-head', 'data-find': 'ua-pending' },
      h(
        'div',
        { class: 'ua-sec-row' },
        h(
          'h3',
          { class: 'page-sec' },
          t('ua.pending'),
          ' ',
          h('span', { class: 'tab-count' }, String(list.length)),
        ),
        all,
      ),
      h('p', { class: 'muted small' }, t('ua.pendingNote')),
    ),
    box,
    doneFold,
  ]
}

// ---------- Answer Wait (ADR-0077) ----------
// How long a question shown in a session waits for you before, with the mode on, the session goes on. One row of
// choices that writes at once (the toast carries the undo); the choice moves before the answer comes back, stays on
// the latest click while earlier ones are still being written, and a failure puts it back. A wait set elsewhere (the CLI takes any 1 to 120) shows as one more choice.
const UA_WAITS = [5, 10, 15, 30, 60]
function uaWaitNow(st) {
  return ua.wait !== undefined ? ua.wait : st.answerWait === undefined ? 10 : st.answerWait
}
async function uaSetWait(minutes, opts = undefined) {
  opts = opts || {}
  const st = uaStatusNow()
  if (!st) return
  const was = uaWaitNow(st)
  if (minutes === was) return
  ua.wait = minutes
  ua.waitSaves++
  if (!st.configured) ua.firstUse = true
  renderUaPage()
  uaSaving = uaSaving.then(async () => {
    try {
      const r = await api('/api/unattended/wait', { minutes })
      uaKeepStatus(r.status)
      if (r.changed) {
        const text = opts.undone
          ? t('ua.undone')
          : minutes === null
            ? t('ua.waitNeverToast')
            : t('ua.waitToast', { n: minutes })
        toast(
          text,
          opts.undone
            ? { key: 'ua-wait' }
            : {
                key: 'ua-wait',
                action: { label: t('toast.undo'), run: () => uaSetWait(r.before, { undone: true }) },
                duration: 10000,
              },
        )
      }
    } catch (e) {
      toast(t('ua.waitFailed', { msg: e.message }), { kind: 'fail' })
    }
    // The latest choice stays shown until every change is written; then the page shows what the config holds.
    if (!--ua.waitSaves) ua.wait = undefined
    uaRedraw()
  })
}
function uaWaitBlock(st) {
  const cur = uaWaitNow(st)
  const opts = UA_WAITS.slice()
  if (cur !== null && !opts.includes(cur)) {
    opts.push(cur)
    opts.sort((a, b) => a - b)
  }
  const label = t('ua.waitLabel')
  const choices = [...opts.map((n) => [n, t('ua.waitMin', { n })]), [null, t('ua.waitNever')]]
  const control =
    BOOT.readOnly || st.problem
      ? h('span', { class: 'chip chip-sm' }, cur === null ? t('ua.waitNever') : t('ua.waitMin', { n: cur }))
      : h(
          'div',
          { class: 'seg ua-wait-seg', role: 'group', 'aria-label': label, 'data-patch': '' },
          choices.map(([v, text]) =>
            h(
              'button',
              {
                class: 'seg-btn',
                type: 'button',
                'data-key': 'ua-wait-' + (v === null ? 'never' : v),
                'aria-pressed': String(v === cur),
                onclick: () => uaSetWait(v),
              },
              text,
            ),
          ),
        )
  return [
    h(
      'div',
      { class: 'page-sec-head', 'data-key': 'ua-wait-head' },
      h('h3', { class: 'page-sec' }, t('ua.wait')),
      h('p', { class: 'muted small' }, t('ua.waitNote')),
    ),
    fm(
      'ua-wait',
      h(
        'div',
        { class: 'set-row ua-wait', 'data-key': 'ua-wait', 'data-patch': '' },
        h('span', { class: 'set-label' }, label),
        control,
      ),
    ),
  ]
}

// ---------- Attended Sessions (ADR-0075) ----------
// While it is on: the sessions someone typed into within the last 30 minutes, which ask as usual, each with until
// when; with none, one line that says typing in a session is all it takes. Only shown: nothing here sets it.
function uaHereBlock(st) {
  if (uaEffectiveParts(st).effectiveState !== 'unattended' || st.problem) return []
  const now = Date.now()
  const list = (st.attended || []).filter((x) => Date.parse(x.until) > now)
  if (!list.length)
    return [
      h(
        'p',
        { class: 'note ua-here-hint', 'data-key': 'ua-here-hint', 'data-ua': 'here-hint' },
        icon('messages'),
        t('ua.hereHint'),
      ),
    ]
  return [
    h(
      'div',
      { class: 'ua-here', 'data-key': 'ua-here', 'data-ua': 'here', 'data-patch': '' },
      h(
        'div',
        { class: 'page-sec-head' },
        h(
          'h3',
          { class: 'page-sec' },
          t('ua.here'),
          ' ',
          h('span', { class: 'tab-count' }, String(list.length)),
        ),
        h('p', { class: 'muted small' }, t('ua.hereNote')),
      ),
      h(
        'ul',
        { class: 'ua-here-list', 'data-patch': '' },
        list.map((x) => {
          const folder = x.cwd ? x.cwd.split(/[\\/]/).filter(Boolean).pop() : null
          return h(
            'li',
            {
              class: 'ua-here-row',
              'data-key': 'ua-here-' + x.sessionId,
              'data-ua': 'here-' + x.sessionId,
              'data-patch': '',
              'data-tip': t('ua.hereSession', { id: x.sessionId.slice(0, 8) }),
            },
            badge(x.family, 'sm'),
            h('b', null, x.account ? accountLabel(x.account) : family(x.family).title),
            folder ? h('code', { class: 'ua-cwd' }, folder) : null,
            h('span', { class: 'ua-when muted' }, uaAt('until', Date.parse(x.until))),
          )
        }),
      ),
    ),
  ]
}

// ADR-0089, ADR-0104: Hosts whose Unattended Mode hook is a file sideby adds once the user confirms it.
const UA_SETUP_HOSTS = ['agy', 'grok']
async function uaSetupPreview(f) {
  if (ua.setupBusy[f]) return
  if (ua.setupPlan[f]) {
    ua.setupPlan[f] = null
    renderUaPage()
    return
  }
  ua.setupBusy[f] = true
  renderUaPage()
  try {
    const r = await api('/api/unattended/setup', { family: f })
    if (r.plan?.status === 'ready') ua.setupPlan[f] = r.plan
    else
      toast(r.plan?.message || t('ua.' + f + 'SetupFailed', { msg: 'blocked' }), {
        kind: r.plan?.status === 'enabled' ? 'ok' : 'fail',
      })
  } catch (e) {
    toast(t('ua.' + f + 'SetupFailed', { msg: e.message }), { kind: 'fail' })
  }
  ua.setupBusy[f] = false
  renderUaPage()
}
async function uaSetupApply(f, undone) {
  if (ua.setupBusy[f]) return
  ua.setupBusy[f] = true
  renderUaPage()
  try {
    const r = await api('/api/unattended/setup', { family: f, confirm: true })
    if (r.status) uaKeepStatus(r.status)
    if (r.applied) {
      ua.setupPlan[f] = null
      const canUndo = !undone && r.changed !== false
      toast(
        undone ? t('ua.undone') : t('ua.' + f + 'EnabledToast'),
        canUndo
          ? {
              key: 'ua-' + f,
              action: { label: t('toast.undo'), run: () => uaSetupTeardown(f, true) },
              duration: 10000,
            }
          : { key: 'ua-' + f },
      )
    } else toast(r.plan?.message || t('ua.' + f + 'SetupFailed', { msg: 'blocked' }), { kind: 'fail' })
  } catch (e) {
    toast(t('ua.' + f + 'SetupFailed', { msg: e.message }), { kind: 'fail' })
  }
  ua.setupBusy[f] = false
  uaRedraw()
}
async function uaSetupTeardown(f, undone) {
  if (ua.setupBusy[f]) return
  ua.setupBusy[f] = true
  renderUaPage()
  try {
    const r = await api('/api/unattended/teardown', { family: f })
    if (r.status) uaKeepStatus(r.status)
    if (r.result?.ok) {
      ua.setupPlan[f] = null
      const canUndo = !undone && r.changed !== false
      toast(
        undone ? t('ua.undone') : t('ua.' + f + 'RemovedToast'),
        canUndo
          ? {
              key: 'ua-' + f,
              action: { label: t('toast.undo'), run: () => uaSetupApply(f, true) },
              duration: 10000,
            }
          : { key: 'ua-' + f },
      )
    } else toast(r.result?.message || t('ua.' + f + 'SetupFailed', { msg: 'failed' }), { kind: 'fail' })
  } catch (e) {
    toast(t('ua.' + f + 'SetupFailed', { msg: e.message }), { kind: 'fail' })
  }
  ua.setupBusy[f] = false
  uaRedraw()
}
function uaCoverage(st) {
  const have = new Set(S.state.accounts.map((a) => a.family))
  const lines = [h('li', null, t('ua.coverLine'))]
  if (have.has('codex') && st.coverage.codex !== 'covered')
    lines.push(
      h('li', { 'data-key': 'ua-cov-codex' }, tx('ua.codexTrust', { cmd: h('code', null, '/hooks') })),
    )
  const canEdit = !BOOT.readOnly
  const previews = []
  for (const f of UA_SETUP_HOSTS) {
    const s = st[f + 'Setup']
    if (!have.has(f) || !s) continue
    const busy = ua.setupBusy[f]
    if (s.status === 'enabled') {
      lines.push(
        h(
          'li',
          { class: 'ua-cover-row', 'data-key': 'ua-cov-' + f, 'data-patch': '' },
          h('span', null, tx('ua.' + f + 'Covered', { file: h('code', null, s.file) })),
          canEdit
            ? h(
                'button',
                {
                  class: 'btn btn-sm',
                  type: 'button',
                  'data-key': 'ua-' + f + '-remove',
                  disabled: busy,
                  onclick: () => uaSetupTeardown(f, false),
                },
                t('ua.agyRemove'),
              )
            : null,
        ),
      )
    } else if (s.status === 'ready') {
      lines.push(
        h(
          'li',
          { class: 'ua-cover-row', 'data-key': 'ua-cov-' + f, 'data-patch': '' },
          h('span', null, t('ua.' + f + 'Ready')),
          canEdit
            ? h(
                'button',
                {
                  class: 'btn btn-sm',
                  type: 'button',
                  'data-key': 'ua-' + f + '-setup',
                  disabled: busy,
                  onclick: () => uaSetupPreview(f),
                },
                busy ? spinner() : null,
                t('ua.agySetup'),
              )
            : null,
        ),
      )
    } else {
      lines.push(h('li', { 'data-key': 'ua-cov-' + f }, t('ua.' + f + 'Blocked', { msg: s.message })))
    }
    const plan = ua.setupPlan[f]
    if (plan)
      previews.push(
        h(
          'div',
          {
            class: 'ua-agy-preview',
            'data-key': 'ua-' + f + '-preview',
            'data-ua': f + '-preview',
            'data-patch': '',
          },
          h('p', { class: 'small' }, tx('ua.' + f + 'PreviewNote', { file: h('code', null, s.file) })),
          h('pre', { class: 'diff' }, plan.diff),
          h(
            'div',
            { class: 'row-actions' },
            h(
              'button',
              {
                class: 'btn btn-primary btn-sm',
                type: 'button',
                'data-key': 'ua-' + f + '-confirm',
                disabled: busy,
                onclick: () => uaSetupApply(f, false),
              },
              busy ? spinner() : null,
              t('ua.agyConfirm'),
            ),
            h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                'data-key': 'ua-' + f + '-cancel',
                disabled: busy,
                onclick: () => {
                  ua.setupPlan[f] = null
                  renderUaPage()
                },
              },
              t('btn.cancel'),
            ),
          ),
        ),
      )
  }
  const other = [...have]
    .filter((f) => typeof f === 'string' && f !== 'claude' && f !== 'codex' && !UA_SETUP_HOSTS.includes(f))
    .map((f) => family(f).title)
  if (other.length)
    lines.push(
      h('li', { 'data-key': 'ua-cov-other' }, t('ua.notSupported', { hosts: other.join(t('ua.listSep')) })),
    )
  return [
    h('h3', { class: 'page-sec' }, t('ua.cover')),
    h('ul', { class: 'ua-cover', 'data-patch': '' }, lines),
    ...previews,
  ]
}
function uaChooser(st) {
  const now = Date.now()
  const { options } = uaOnChoices(st.slotEnd, now)
  const picked = uaPicked(now)
  const rows = options.map((o) => {
    const on = ua.choice === o.id
    const label =
      o.id === 'slot' ? t(st.slotNumber ? 'ua.choice.slotNow' : 'ua.choice.slotNext') : t('ua.choice.' + o.id)
    const until = o.id === 'time' ? (picked ? picked.until : null) : o.until
    return h(
      'div',
      {
        class: 'ua-opt' + (on ? ' is-on' : ''),
        'data-key': 'ua-row-' + o.id,
        'data-patch': '',
        onclick: (e) => {
          if (!e.target.closest('input, button')) {
            uaPick(o.id)
          }
        },
      },
      h(
        'button',
        {
          class: 'ua-radio',
          type: 'button',
          role: 'radio',
          'aria-checked': String(on),
          tabindex: on ? '0' : '-1',
          'data-key': 'ua-opt-' + o.id,
          onclick: () => uaPick(o.id),
          onkeydown: uaRadioKeys,
        },
        h('span', { class: 'ua-dot', 'aria-hidden': 'true' }),
        label,
      ),
      o.id === 'time'
        ? uaClockField(
            ua.timeInit,
            {
              'data-key': 'ua-pick',
              'aria-label': t('ua.pickTime'),
              onfocus: () => uaPick('time', true),
              oninput: (e) => {
                ua.time = e.target.value
                ua.choice = 'time'
                renderUaPage()
              },
            },
            () => uaTurnOn(),
          )
        : null,
      h(
        'span',
        { class: 'ua-when muted' },
        until ? uaAt('until', until) : o.id === 'time' ? t('ua.pickHint') : '',
      ),
    )
  })
  const ok = !(ua.choice === 'time' && !picked)
  return h(
    'div',
    {
      class: 'ua-chooser',
      id: 'ua-chooser',
      'data-key': 'ua-chooser',
      'data-ua': 'chooser',
      'data-patch': '',
      onkeydown: (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          uaCloseChooser()
        }
      },
    },
    h('div', { class: 'ua-chooser-title', id: 'ua-for' }, t('ua.for')),
    h('div', { class: 'ua-opts', role: 'radiogroup', 'aria-labelledby': 'ua-for', 'data-patch': '' }, rows),
    h(
      'div',
      { class: 'row-actions', 'data-patch': '' },
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          'data-key': 'ua-go',
          disabled: ua.busy || !ok,
          'aria-busy': ua.busy ? 'true' : null,
          onclick: uaTurnOn,
        },
        ua.busy ? spinner() : null,
        t('ua.turnOnGo'),
      ),
      h(
        'button',
        { class: 'btn', type: 'button', 'data-key': 'ua-cancel', disabled: ua.busy, onclick: uaCloseChooser },
        t('btn.cancel'),
      ),
    ),
  )
}
// The Search Catalog's actions: to the page, then the chooser open, or the "Add a Slot" button shown.
function uaGo(what) {
  if (what === 'done' && !ua.showDone) {
    ua.showDone = true
    renderUaPage()
  }
  setPage('unattended')
  let tries = 0
  const look = () => {
    const box = $('unattended-page')
    if (box.hidden || (!ua.data && !ua.error)) {
      if (++tries < 40) setTimeout(look, 100)
      return
    }
    const st = uaStatusNow()
    if (
      what === 'on' &&
      st &&
      uaEffectiveParts(st).effectiveState !== 'unattended' &&
      !BOOT.readOnly &&
      !st.problem
    ) {
      if (!ua.choosing) uaOpenChooser()
      return
    }
    const el =
      box.querySelector(
        what === 'on'
          ? '[data-key="ua-main"]'
          : what === 'when-away'
            ? '[data-find="ua-when-away"]'
            : what === 'wait'
              ? '[data-find="ua-wait"]'
              : what === 'pending'
                ? '.ua-pending-head'
                : what === 'done'
                  ? '[data-find="ua-done"]'
                  : '[data-find="ua-add"]',
      ) || (what === 'done' ? box.querySelector('.ua-pending-head') : null)
    if (!el) return
    el.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' })
    palFlash(el)
    if (el instanceof HTMLElement && !el.hasAttribute('disabled')) el.focus({ preventScroll: true })
  }
  requestAnimationFrame(look)
}
function renderUaPage() {
  const box = $('unattended-page')
  if (box.hidden || !S.state) return
  const st = uaStatusNow()
  const kids = [
    h(
      'div',
      { class: 'section-head', 'data-key': 'ua-head' },
      h('h2', { id: 'h-unattended' }, t('ua.title')),
      h(
        'div',
        { class: 'row-actions' },
        // No spinner for the background reread: a refresh with the same answer redraws nothing.
        askBridged(BOOT, window)
          ? null
          : h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                'data-key': 'ua-ask',
                onclick: () => openAsk({ text: t('ai.ask.unattended') }),
              },
              icon('bot'),
              t('ua.ask'),
            ),
      ),
    ),
    h('p', { 'data-key': 'ua-intro' }, t('ua.intro')),
  ]
  if (!st) {
    kids.push(
      h(
        'div',
        { class: 'note note-fail', role: 'alert', 'data-key': 'ua-unread' },
        t('ua.unreadable'),
        h(
          'button',
          { class: 'btn btn-sm', type: 'button', onclick: () => load({ announce: true }) },
          t('btn.retry'),
        ),
      ),
    )
    uaPatch(box, kids)
    return
  }
  if (BOOT.readOnly) kids.push(h('p', { class: 'note', 'data-key': 'ua-ro' }, t('ua.readOnly')))
  if (st.problem)
    kids.push(
      h(
        'div',
        { class: 'note note-fail', role: 'alert', 'data-key': 'ua-problem', 'data-ua': 'problem' },
        t('ua.problem', { msg: st.problem }),
      ),
    )
  const ep = uaEffectiveParts(st)
  const parts = uaSentence(st).filter(Boolean)
  const noWrite = BOOT.readOnly || Boolean(st.problem) || ua.busy
  let actions = null
  if (ep.effectiveState === 'paused') {
    actions = h(
      'div',
      { class: 'ua-status-actions', 'data-patch': '' },
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          'data-key': 'ua-main',
          disabled: noWrite,
          'aria-busy': ua.busy ? 'true' : null,
          onclick: uaResumePause,
        },
        ua.busy ? spinner() : null,
        t('ua.resumeAuto'),
      ),
      h(
        'button',
        {
          class: 'btn',
          type: 'button',
          'data-key': 'ua-turn-on',
          disabled: BOOT.readOnly || Boolean(st.problem),
          'aria-expanded': String(ua.choosing),
          'aria-controls': 'ua-chooser',
          onclick: uaOpenChooser,
        },
        t('ua.turnOn'),
      ),
    )
  } else if (ep.effectiveState === 'unattended') {
    const offLabel =
      ep.effectiveReason === 'manual'
        ? 'ua.turnOffManual'
        : ep.effectiveReason === 'away-locked' || ep.effectiveReason === 'away-idle'
          ? 'ua.pause1h'
          : ep.effectiveNoEnd
            ? 'ua.pause'
            : 'ua.pauseSlot'
    actions = h(
      'button',
      {
        class: 'btn',
        type: 'button',
        'data-key': 'ua-main',
        disabled: noWrite,
        'aria-busy': ua.busy ? 'true' : null,
        onclick: uaTurnOff,
      },
      ua.busy ? spinner() : null,
      t(offLabel),
    )
  } else {
    const onBtn = h(
      'button',
      {
        class: 'btn btn-primary',
        type: 'button',
        'data-key': 'ua-main',
        disabled: BOOT.readOnly || Boolean(st.problem),
        'aria-expanded': String(ua.choosing),
        'aria-controls': 'ua-chooser',
        onclick: uaOpenChooser,
      },
      t('ua.turnOn'),
    )
    actions =
      ep.askingHere || ep.whenAwayOn
        ? h(
            'div',
            { class: 'ua-status-actions', 'data-patch': '' },
            onBtn,
            h(
              'button',
              {
                class: 'btn',
                type: 'button',
                'data-key': 'ua-pause-btn',
                disabled: noWrite,
                'aria-busy': ua.busy ? 'true' : null,
                onclick: uaPauseNow,
              },
              ua.busy ? spinner() : null,
              t(ep.askingHere ? 'ua.pauseSlot' : 'ua.pause1h'),
            ),
          )
        : onBtn
  }
  const statusNote =
    ep.effectiveState === 'unattended'
      ? 'ua.onNote'
      : ep.effectiveState === 'paused'
        ? 'ua.pausedNote'
        : ep.askingHere
          ? 'ua.askingHereNote'
          : 'ua.askingOffNote'
  kids.push(
    h(
      'div',
      {
        class:
          'hp-status ua-status' +
          (ep.effectiveState === 'unattended'
            ? ' is-on'
            : ep.effectiveState === 'paused'
              ? ' is-paused'
              : ' is-asking'),
        'data-key': 'ua-status',
        'data-patch': '',
        role: 'status',
      },
      h('span', { class: 'hp-status-ic' }, icon(ep.askingHere ? 'clock' : 'moon')),
      h(
        'div',
        { class: 'hp-status-text' },
        h(
          'b',
          null,
          parts[0],
          parts.length > 1
            ? h('span', { class: 'ua-status-rest' }, ' · ' + parts.slice(1).join(' · '))
            : null,
        ),
        h('p', { class: 'muted' }, t(statusNote)),
      ),
      actions,
    ),
  )
  if (ua.choosing && ep.effectiveState !== 'unattended') kids.push(uaChooser(st))
  kids.push(...uaUrgentBlock(st))
  kids.push(uaWhenAwayBlock(st, ep))
  if (!st.configured || ua.firstUse)
    kids.push(
      h(
        'p',
        { class: 'note ua-first', 'data-key': 'ua-first', 'data-ua': 'first' },
        icon('clock'),
        t('ua.firstUse'),
      ),
    )
  kids.push(...uaHereBlock(st))
  kids.push(...uaScheduleBlock(st, ep))
  kids.push(...uaWaitBlock(st))
  kids.push(...uaPendingBlock(st))
  kids.push(...uaCoverage(st))
  uaPatch(box, kids)
  if (ua.toUrgent && ua.data) {
    ua.toUrgent = false
    const el = box.querySelector('[data-find="ua-urgent"]')
    if (el)
      requestAnimationFrame(() => {
        el.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' })
        palFlash(el)
      })
  }
  if (ua.focus) {
    const el = box.querySelector('[data-key="' + CSS.escape(ua.focus) + '"]')
    ua.focus = null
    if (el instanceof HTMLElement && !el.hasAttribute('disabled')) el.focus({ preventScroll: true })
  }
}

// ---------- Remote Control (spec §3.22) ----------
// Shown while some Claude settings file turns Remote Control on. "Turn all off" first lists each file, the change
// and the accounts it reaches, in the banner itself; the toast after it carries the undo.
// target: the side the dialog's switch was moved to, waiting for its confirmation; null while nothing is chosen.
const rc = { confirm: false, busy: false, target: null }
const shortRef = (ref) => ref.replace(/^claude:/, '')
// One settings key's change: the key and literal values in the code font, "not set" in words.
function keyChange(key, from, to) {
  const val = (v) => (v === null ? t('rc.notSet') : h('code', null, v))
  return h('span', { class: 'key-change' }, h('code', null, key), ' ', val(from), ' → ', val(to))
}
function remoteControlBanner() {
  const groups = S.state.remoteControl || []
  // API Accounts never sign in to claude.ai, so Remote Control cannot reach their sessions.
  const api = new Set(S.state.accounts.filter((a) => a.kind === 'api').map((a) => a.ref))
  const refs = groups
    .filter((g) => g.state === 'on')
    .flatMap((g) => g.accounts)
    .filter((r) => !api.has(r))
    .map(shortRef)
  if (!refs.length || prefs.rcHide) return null
  const todo = remoteControlTodo(groups, 'off')
  const text = h(
    'div',
    null,
    h('b', null, t('rc.title') + ' '),
    tn('rc.body', refs.length, { refs: refs.join(', ') }),
  )
  if (BOOT.readOnly)
    return h(
      'div',
      { class: 'banner banner-warn', role: 'status' },
      h('div', null, text, ' ', t('rc.readOnly')),
    )
  if (!rc.confirm)
    return h(
      'div',
      { class: 'banner banner-warn', role: 'status' },
      text,
      h(
        'div',
        { class: 'banner-actions' },
        h(
          'button',
          {
            class: 'btn btn-sm btn-primary',
            type: 'button',
            onclick: () => {
              rc.confirm = true
              renderBanners()
            },
          },
          t('rc.turnOff'),
        ),
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () => {
              prefs.rcHide = true
              savePrefs()
              renderBanners()
              toast(t('rc.hidden'))
            },
          },
          t('rc.keep'),
        ),
      ),
    )
  const lines = todo.map((g) =>
    h(
      'li',
      null,
      h('code', null, g.file),
      ' ',
      keyChange('remoteControlAtStartup', g.state === 'on' ? 'true' : null, 'false'),
      ' ',
      h('span', { class: 'muted' }, t('rc.usedBy', { refs: g.accounts.map(shortRef).join(', ') })),
    ),
  )
  // Files sideby cannot change stay listed, as in the dialog, so "all" never hides one.
  for (const g of groups.filter((g) => g.state === 'blocked' || g.state === 'missing'))
    lines.push(
      h(
        'li',
        null,
        h('code', null, g.file),
        ' ',
        h(
          'span',
          { class: 'chip chip-sm' + (g.state === 'blocked' ? ' chip-fail' : '') },
          t('rc.state.' + g.state),
        ),
        ' ',
        h('span', { class: 'muted' }, t('rc.usedBy', { refs: g.accounts.map(shortRef).join(', ') })),
        g.reason
          ? h(
              'div',
              { class: 'muted small' },
              t('rc.skipped') + (g.why ? t('settings.why.' + g.why) : g.reason),
            )
          : null,
      ),
    )
  return h(
    'div',
    { class: 'banner banner-warn', role: 'status' },
    h(
      'div',
      null,
      h('b', null, t('rc.confirmTitle')),
      h('ul', null, lines),
      h('div', { class: 'small' }, t('rc.confirmNote')),
    ),
    h(
      'div',
      { class: 'banner-actions' },
      h(
        'button',
        {
          class: 'btn btn-sm btn-primary',
          type: 'button',
          disabled: rc.busy,
          onclick: () => setRemoteControl('off'),
        },
        rc.busy ? spinner() : null,
        t('rc.confirm'),
      ),
      h(
        'button',
        {
          class: 'btn btn-sm',
          type: 'button',
          disabled: rc.busy,
          onclick: () => {
            rc.confirm = false
            renderBanners()
          },
        },
        t('btn.cancel'),
      ),
    ),
  )
}
async function setRemoteControl(to) {
  rc.busy = true
  renderBanners()
  if (dlg.kind === 'rc') renderRc()
  const fail = to === 'on' ? 'rc.failedOn' : 'rc.failed'
  try {
    const files = remoteControlTodo(S.state.remoteControl || [], to).map((g) => g.file)
    const r = await api('/api/remote-control/' + to, { confirm: true, files })
    if (r.changedSince) toast(t('as.changedSince'), { kind: 'fail' })
    else if (r.ok) {
      // Show the new state now; the reload that follows confirms it.
      const changed = new Set(remoteControlTodo(S.state.remoteControl || [], to).map((g) => g.file))
      S.state.remoteControl = (S.state.remoteControl || []).map((g) =>
        changed.has(g.file) ? { ...g, state: to, undo: true } : g,
      )
      toast(t(to === 'on' ? 'rc.doneOn' : 'rc.done'), {
        action: { label: t('toast.undo'), run: remoteControlUndo },
        duration: 12000,
      })
    } else toast(t(fail, { msg: r.message }), { kind: 'fail' })
  } catch (e) {
    toast(t(fail, { msg: e.message }), { kind: 'fail' })
  }
  rc.busy = false
  rc.confirm = false
  rc.target = null
  renderBanners()
  if (dlg.kind === 'rc') renderRc()
  await load({ silent: true })
}
async function remoteControlUndo() {
  try {
    const r = await api('/api/remote-control/undo', { confirm: true })
    toast(r.ok ? t('rc.undone') : r.message, { kind: r.ok ? 'ok' : 'fail' })
  } catch (e) {
    toast(t('toast.undoFailed', { msg: e.message }), { kind: 'fail' })
  }
  await load({ silent: true })
}
// The header button keeps the setting in reach after the banner is gone (turned off, or "Keep it on").
function rcSummary() {
  const api = S.state.accounts.filter((a) => a.kind === 'api').map((a) => a.ref)
  return remoteControlSummary(S.state.remoteControl || [], api)
}
// The refresh button reads everything again; Families that ask their Host for Quota (Grok, spec §3.26) are asked
// again first, so the numbers are new and not the kept ones.
function asking() {
  return !BOOT.readOnly && S.state && (S.state.quotaChecks || []).some((c) => c.on && !c.blocked)
}
async function refreshAll() {
  if (asking()) {
    const btn = $('refresh')
    if (btn instanceof HTMLButtonElement) btn.disabled = true
    btn.classList.add('is-spinning')
    try {
      await api('/api/quota/refresh', {})
    } catch (e) {
      toast(t('quota.refreshFailed', { msg: e.message }), { kind: 'fail' })
    }
    btn.classList.remove('is-spinning')
    if (btn instanceof HTMLButtonElement) btn.disabled = false
  }
  load({ check: true, announce: true })
  // The page in view reads again too, so the pages need no refresh button of their own.
  if (curPage === 'sessions') {
    if (hs.mode === 'history') {
      hs.error = null
      hs.projError = null
      loadHistory(false, hs.data ? hs.data.sessions.length : 0)
      loadProjects()
    } else {
      orderAnew()
      loadSessions()
    }
    loadOrcaStatus(true)
  } else if (curPage === 'tuning') loadTuningPage()
  else if (curPage === 'skills') loadSkills()
  else if (curPage === 'handoff') loadHandoffPage()
}
function checkOf(fam) {
  return S.state && (S.state.quotaChecks || []).find((c) => c.family === fam)
}
async function setCheck(fam, on) {
  try {
    await api('/api/quota/check', { family: fam, on })
    toast(t(on ? 'quota.checkOnToast' : 'quota.checkOffToast', { host: famTitleOf(fam) }))
  } catch (e) {
    toast(t('quota.checkFailed', { msg: e.message }), { kind: 'fail' })
  }
  load({ silent: true })
}
// Progress Reminders (spec §3.42): on with every minutes, or off with null. The switch moves at once (the state
// here first), so the interval row grows in or folds away without waiting for the server; a failure puts it back.
async function setProgressEvery(every) {
  const p = S.state?.progress
  if (!p) return
  const was = { on: p.on, every: p.every }
  S.state.progress = Object.assign(
    {},
    p,
    every === null ? { on: false, every: undefined } : { on: true, every },
  )
  refreshSettings()
  try {
    await api('/api/progress', { every })
    toast(
      every === null
        ? t('pr.offToast')
        : was.on
          ? t('pr.everyToast', { n: every })
          : t('pr.onToast', { n: every }),
    )
  } catch (e) {
    S.state.progress = Object.assign({}, S.state.progress, was)
    refreshSettings()
    toast(t('pr.failed', { msg: e.message }), { kind: 'fail' })
  }
  load({ silent: true })
}
// The section's rows: the switch, the interval (it grows in under the switch while on), and three short notes.
function progressItems() {
  const p = S.state.progress
  const every = p.every || p.defaultEvery
  const label = t('pr.switch')
  const seg = (name, opts, cur, pick) =>
    h(
      'div',
      { class: 'seg', role: 'group', 'aria-label': name, 'data-patch': '' },
      opts.map(([v, text]) =>
        h(
          'button',
          {
            class: 'seg-btn',
            type: 'button',
            'aria-pressed': String(v === cur),
            onclick: () => {
              if (v !== cur) pick(v)
            },
          },
          text,
        ),
      ),
    )
  const out = [
    fm(
      'progress',
      h(
        'div',
        { class: 'set-row', 'data-patch': '' },
        h('span', { class: 'set-label' }, label),
        BOOT.readOnly
          ? h(
              'span',
              { class: 'chip chip-sm' + (p.on ? ' chip-ok' : '') },
              p.on ? t('pr.everyLong', { n: every }) : t('ah.off'),
            )
          : seg(
              label,
              [
                [true, t('ah.on')],
                [false, t('ah.off')],
              ],
              p.on,
              (v) => setProgressEvery(v ? every : null),
            ),
      ),
    ),
  ]
  if (!BOOT.readOnly)
    out.push(
      h(
        'div',
        {
          class: 'reveal' + (p.on ? ' is-open' : ''),
          'data-patch': '',
          'data-key': 'pr-every',
          inert: p.on ? undefined : true,
        },
        h(
          'div',
          { class: 'reveal-in', 'data-patch': '' },
          h(
            'div',
            { class: 'set-row pr-every', 'data-patch': '' },
            h('span', { class: 'set-label' }, t('pr.every')),
            seg(
              t('pr.every'),
              p.choices.map((n) => [n, t('pr.minutes', { n })]),
              p.on ? every : null,
              (n) => setProgressEvery(n),
            ),
          ),
        ),
      ),
    )
  out.push(
    h(
      'ul',
      { class: 'pr-notes' },
      h('li', null, t('pr.cost')),
      h('li', null, t('pr.scope')),
      h('li', null, t('pr.codex')),
    ),
  )
  if (!BOOT.readOnly && !askBridged(BOOT, window))
    out.push(
      h(
        'p',
        { class: 'small' },
        h(
          'button',
          {
            class: 'link-btn small',
            type: 'button',
            'data-key': 'pr-ask',
            onclick: () => openAsk({ text: t('ai.ask.progress') }),
          },
          t('adv.ask'),
        ),
      ),
    )
  return out
}
// Carried trust (spec §3.43, ADR-0078): the switch writes config claude.carryTrust at once (the words beside it say
// what it does) and the toast offers the way back. The trust sideby copied is listed behind Review, read from
// sideby's own records, and goes only after the list is shown and Remove is pressed.
const tu = { open: false, busy: false, items: null, error: null }
async function setTrust(on) {
  const tr = S.state?.trust
  if (!tr) return
  const was = tr.on
  S.state.trust = Object.assign({}, tr, { on })
  refreshSettings()
  try {
    await api('/api/trust/settings', { on, confirm: true })
    toast(t(on ? 'tr.onToast' : 'tr.offToast'), {
      kind: 'ok',
      action: { label: t('toast.undo'), run: () => setTrust(was) },
      duration: 8000,
    })
  } catch (e) {
    S.state.trust = Object.assign({}, S.state.trust, { on: was })
    refreshSettings()
    toast(t('tr.failed', { msg: e.message }), { kind: 'fail' })
  }
  load({ silent: true })
}
// The list is read before it opens, so it opens at its full size.
async function trustReview() {
  if (tu.open) {
    tu.open = false
    refreshSettings()
    return
  }
  if (tu.busy) return
  Object.assign(tu, { busy: true, items: null, error: null })
  refreshSettings()
  try {
    tu.items = (await api('/api/trust/undo', {})).items
  } catch (e) {
    tu.error = e.message
  }
  Object.assign(tu, { busy: false, open: true })
  refreshSettings()
}
async function trustRemove() {
  tu.busy = true
  refreshSettings()
  try {
    const shown = (tu.items || []).map((x) => ({ id: x.id, at: x.at }))
    const items = (await api('/api/trust/undo', { confirm: true, items: shown })).items
    const done = items.filter((x) => x.status === 'undone').length
    const stuck = items.filter((x) => x.status === 'blocked' || x.status === 'busy')
    if (stuck.length)
      toast(t('tr.notRemoved', { msg: stuck.map((x) => x.why || x.path).join('; ') }), { kind: 'fail' })
    else toast(tn('tr.removed', done))
    tu.open = false
  } catch (e) {
    toast(t('tr.notRemoved', { msg: e.message }), { kind: 'fail' })
  }
  tu.busy = false
  refreshSettings()
  load({ silent: true })
}
function trustItems() {
  const tr = S.state.trust
  const label = t('tr.switch')
  const out = [
    fm(
      'trust',
      h(
        'div',
        { class: 'set-row', 'data-patch': '' },
        h('span', { class: 'set-label' }, label),
        BOOT.readOnly
          ? h('span', { class: 'chip chip-sm' + (tr.on ? ' chip-ok' : '') }, tr.on ? t('ah.on') : t('ah.off'))
          : h(
              'div',
              { class: 'seg', role: 'group', 'aria-label': label, 'data-patch': '' },
              [
                [true, t('ah.on')],
                [false, t('ah.off')],
              ].map(([v, text]) =>
                h(
                  'button',
                  {
                    class: 'seg-btn',
                    type: 'button',
                    'aria-pressed': String(v === tr.on),
                    onclick: () => {
                      if (v !== tr.on) setTrust(v)
                    },
                  },
                  text,
                ),
              ),
            ),
      ),
    ),
  ]
  out.push(
    h(
      'ul',
      { class: 'pr-notes' },
      h('li', null, t('tr.what')),
      h('li', null, t('tr.only')),
      h('li', null, t('tr.offKeeps')),
    ),
  )
  if (tr.carried.length) {
    out.push(
      h(
        'div',
        { class: 'set-row', 'data-patch': '' },
        h('span', { class: 'set-label' }, tn('tr.carried', tr.carried.length)),
        BOOT.readOnly
          ? null
          : h(
              'button',
              {
                class: 'link-btn small',
                type: 'button',
                'aria-expanded': String(tu.open),
                'aria-busy': tu.busy && !tu.open ? 'true' : null,
                'data-key': 'tr-review',
                onclick: trustReview,
              },
              t('tr.review'),
            ),
      ),
    )
    const items = tu.items || []
    const todo = items.filter((x) => x.status === 'undo')
    const body = tu.error
      ? [h('p', { class: 'small' }, t('tr.notRemoved', { msg: tu.error }))]
      : [
          h('p', { class: 'small' }, todo.length ? t('tr.undoIntro') : t('tr.nothing')),
          h(
            'ul',
            { class: 'pr-notes' },
            items.map((x) =>
              h(
                'li',
                null,
                t('tr.undoRow', { account: x.account, path: x.path, from: x.from }),
                x.status === 'undo'
                  ? null
                  : h(
                      'span',
                      { class: 'muted' },
                      ' · ',
                      t(
                        x.status === 'gone'
                          ? 'tr.gone'
                          : x.status === 'changed'
                            ? 'tr.changed'
                            : 'tr.notRemoved',
                        { msg: x.why || '' },
                      ),
                    ),
              ),
            ),
          ),
          h(
            'div',
            { class: 'row-actions', 'data-patch': '' },
            h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                disabled: tu.busy || !todo.length,
                'aria-busy': tu.busy ? 'true' : null,
                onclick: trustRemove,
              },
              t('tr.remove'),
            ),
            h(
              'button',
              { class: 'link-btn small', type: 'button', disabled: tu.busy, onclick: trustReview },
              t('btn.cancel'),
            ),
          ),
        ]
    if (!BOOT.readOnly)
      out.push(
        h(
          'div',
          {
            class: 'reveal' + (tu.open ? ' is-open' : ''),
            'data-patch': '',
            'data-key': 'tr-undo',
            inert: tu.open ? undefined : true,
          },
          h('div', { class: 'reveal-in', 'data-patch': '' }, body),
        ),
      )
  }
  if (!BOOT.readOnly && !askBridged(BOOT, window))
    out.push(
      h(
        'p',
        { class: 'small' },
        h(
          'button',
          {
            class: 'link-btn small',
            type: 'button',
            'data-key': 'tr-ask',
            onclick: () => openAsk({ text: t('ai.ask.trust') }),
          },
          t('adv.ask'),
        ),
      ),
    )
  return out
}
// Output speed (spec §3.52, ADR-0109): one row per Host the user has. Grok's row sets up its status line: the plan is
// read before it opens, applied after Add, and the toast's Undo reverses only the Accounts that step changed.
// open is kept apart from plan so the preview keeps its content while it eases shut.
const spd = { busy: false, open: false, plan: null, exact: false }
function speedChanged(r) {
  if (r?.speed && S.state) S.state.speed = r.speed
  refreshSettings()
  load({ silent: true })
}
async function speedPreview() {
  if (spd.busy) return
  if (spd.open) {
    spd.open = false
    refreshSettings()
    return
  }
  spd.busy = true
  refreshSettings()
  try {
    const r = await api('/api/speed/setup', { family: 'grok' })
    if (r.plan && r.plan.status === 'ready') Object.assign(spd, { plan: r.plan, open: true, exact: false })
    else
      toast(
        r.plan && r.plan.status === 'enabled'
          ? t('sp.already')
          : t('sp.failed', { msg: r.plan?.message || 'blocked' }),
        { kind: r.plan && r.plan.status === 'enabled' ? 'ok' : 'fail' },
      )
  } catch (e) {
    toast(t('sp.failed', { msg: e.message }), { kind: 'fail' })
  }
  spd.busy = false
  refreshSettings()
}
// accounts: only these refs (an Undo); without it, every Grok account.
async function speedWrite(path, undone, accounts = undefined) {
  if (spd.busy) return
  spd.busy = true
  refreshSettings()
  const add = path === '/api/speed/setup'
  try {
    const r = await api(
      path,
      accounts ? { family: 'grok', confirm: true, accounts } : { family: 'grok', confirm: true },
    )
    spd.open = false
    const done = r.accountsChanged || []
    if (r.applied)
      toast(
        undone ? t('sp.undone') : t(add ? 'sp.added' : 'sp.removed'),
        !undone && done.length
          ? {
              key: 'sp',
              action: {
                label: t('toast.undo'),
                run: () => speedWrite(add ? '/api/speed/teardown' : '/api/speed/setup', true, done),
              },
              duration: 10000,
            }
          : { key: 'sp' },
      )
    else toast(t('sp.failed', { msg: r.plan?.message || 'blocked' }), { kind: 'fail' })
    spd.busy = false
    speedChanged(r)
  } catch (e) {
    spd.busy = false
    toast(t('sp.failed', { msg: e.message }), { kind: 'fail' })
    refreshSettings()
  }
}
// The words come from here, by Host and state; only a reason sideby could not foresee is the server's own text.
function speedHow(x) {
  if (x.status === 'unsupported') return t('sp.no.' + x.family)
  if (x.family === 'grok') {
    const accts = x.accounts || []
    if (x.status === 'on') return t(accts.every((a) => a.status === 'on') ? 'sp.grokOn' : 'sp.grokOnSome')
    return t(
      x.status === 'partly'
        ? 'sp.grokPartly'
        : accts.some((a) => a.status === 'off')
          ? 'sp.grokOff'
          : 'sp.grokNone',
    )
  }
  return t(x.status === 'on' ? 'sp.modOn.' + x.family : 'sp.modOff', {
    cmd: 'sideby config set ' + (x.family === 'claude' ? 'claudeMod' : 'piMod') + ' true --yes',
  })
}
function speedAccountLine(a) {
  const file = h('code', null, a.file)
  const wrap = a.kind === 'wrap' ? 'Wrap' : ''
  if (a.status === 'off') return tx('sp.acc.off' + wrap, { account: h('b', null, a.account), file })
  if (a.status === 'on') return tx('sp.acc.on' + wrap, { account: h('b', null, a.account), file })
  if (a.status === 'taken')
    return tx(a.reason ? 'sp.acc.taken.' + a.reason : 'sp.acc.taken', {
      account: h('b', null, a.account),
      file,
    })
  return [h('b', null, a.account), ' · ', a.message]
}
function speedItems() {
  const hosts = S.state.speed.hosts
  const out = []
  hosts.forEach((x, i) => {
    const chip =
      x.status === 'on'
        ? ['chip-ok', t('ah.on')]
        : x.status === 'partly'
          ? ['chip-warn', t('sp.partly')]
          : x.status === 'off'
            ? ['', t('ah.off')]
            : ['', t('sp.unsupported')]
    const row = h(
      'div',
      { class: 'set-row', 'data-patch': '', 'data-key': 'sp-' + x.family },
      h(
        'div',
        { class: 'set-text' },
        h('span', { class: 'set-label' }, x.title),
        h('span', { class: 'set-hint' }, speedHow(x)),
      ),
      h('span', { class: 'chip chip-sm ' + chip[0] }, chip[1]),
    )
    out.push(i ? row : fm('speed', row))
    if (x.family !== 'grok') return
    const accts = x.accounts || []
    const canAdd = accts.some((a) => a.status === 'off')
    const canRemove = accts.some((a) => a.status === 'on')
    if (accts.length > 1 || accts.some((a) => a.status === 'taken' || a.status === 'blocked'))
      out.push(
        h(
          'ul',
          { class: 'pr-notes', 'data-patch': '' },
          accts.map((a) => h('li', { 'data-key': 'sp-acc-' + a.account }, speedAccountLine(a))),
        ),
      )
    if (x.problem) out.push(h('p', { class: 'small' }, t('sp.failed', { msg: x.problem })))
    if (!BOOT.readOnly && (canAdd || canRemove))
      out.push(
        h(
          'div',
          { class: 'row-actions', 'data-patch': '' },
          canAdd
            ? h(
                'button',
                {
                  class: 'btn btn-sm',
                  type: 'button',
                  'data-key': 'sp-setup',
                  'aria-expanded': String(spd.open),
                  'aria-busy': spd.busy && !spd.open ? 'true' : null,
                  disabled: spd.busy || Boolean(x.problem),
                  onclick: speedPreview,
                },
                spd.busy && !spd.open ? spinner() : null,
                t('sp.setup'),
              )
            : null,
          canRemove
            ? h(
                'button',
                {
                  class: 'link-btn small',
                  type: 'button',
                  'data-key': 'sp-remove',
                  disabled: spd.busy,
                  onclick: () => speedWrite('/api/speed/teardown', false),
                },
                t('sp.remove'),
              )
            : null,
        ),
      )
    const plan = spd.plan
    // A wrapped account's diff shows its own line as removed; the plain words come first so it does not read as lost.
    const wraps = Boolean(plan) && plan.accounts.some((a) => a.status === 'off' && a.kind === 'wrap')
    const diff = plan ? diffView(plan.diff.replace(/\n$/, ''), 'diff-wrap') : null
    const body = plan
      ? [
          wraps
            ? h(
                'ul',
                { class: 'pr-notes' },
                plan.accounts
                  .filter((a) => a.status === 'off')
                  .map((a) =>
                    h(
                      'li',
                      { 'data-key': 'sp-prev-' + a.account },
                      a.kind === 'wrap'
                        ? tx('sp.prev.wrap', {
                            account: h('b', null, a.account),
                            command: h('code', null, a.command || ''),
                          })
                        : tx('sp.prev.add', {
                            account: h('b', null, a.account),
                            file: h('code', null, a.file),
                          }),
                    ),
                  ),
              )
            : diff,
          wraps
            ? h(
                'p',
                { class: 'small' },
                h(
                  'button',
                  {
                    class: 'link-btn small',
                    type: 'button',
                    'data-key': 'sp-exact',
                    'aria-expanded': String(spd.exact),
                    disabled: !spd.open,
                    onclick: () => {
                      spd.exact = !spd.exact
                      refreshSettings()
                    },
                  },
                  t(spd.exact ? 'sp.hideChange' : 'sp.showChange'),
                ),
              )
            : null,
          wraps
            ? h(
                'div',
                {
                  class: 'reveal' + (spd.exact ? ' is-open' : ''),
                  'data-patch': '',
                  'data-key': 'sp-exact-diff',
                  inert: spd.exact ? undefined : true,
                },
                h('div', { class: 'reveal-in', 'data-patch': '' }, diff),
              )
            : null,
          h(
            'div',
            { class: 'row-actions', 'data-patch': '' },
            h(
              'button',
              {
                class: 'btn btn-primary btn-sm',
                type: 'button',
                'data-key': 'sp-confirm',
                disabled: spd.busy || !spd.open,
                onclick: () => speedWrite('/api/speed/setup', false),
              },
              spd.busy && spd.open ? spinner() : null,
              t('sp.add'),
            ),
            h(
              'button',
              {
                class: 'link-btn small',
                type: 'button',
                disabled: spd.busy || !spd.open,
                onclick: () => {
                  spd.open = false
                  refreshSettings()
                },
              },
              t('btn.cancel'),
            ),
          ),
        ]
      : []
    if (!BOOT.readOnly)
      out.push(
        h(
          'div',
          {
            class: 'reveal' + (spd.open ? ' is-open' : ''),
            'data-patch': '',
            'data-key': 'sp-plan',
            inert: spd.open ? undefined : true,
          },
          h('div', { class: 'reveal-in', 'data-patch': '' }, body),
        ),
      )
  })
  if (!BOOT.readOnly && !askBridged(BOOT, window))
    out.push(
      h(
        'p',
        { class: 'small' },
        h(
          'button',
          {
            class: 'link-btn small',
            type: 'button',
            'data-key': 'sp-ask',
            onclick: () => openAsk({ text: t('ai.ask.speed') }),
          },
          t('adv.ask'),
        ),
      ),
    )
  return out
}
// Shared Project Memory (spec §3.44, ADR-0081): the switch writes config claude.shareMemory at once (the words beside
// it say what it does and what Fix all moves) and the toast offers the way back. Its state reads no account folder.
async function setMemory(on) {
  const mm = S.state?.memory
  if (!mm) return
  const was = mm.on
  S.state.memory = Object.assign({}, mm, { on })
  refreshSettings()
  try {
    await api('/api/memory/settings', { on, confirm: true })
    toast(t(on ? 'mm.onToast' : 'mm.offToast'), {
      kind: 'ok',
      action: { label: t('toast.undo'), run: () => setMemory(was) },
      duration: 8000,
    })
  } catch (e) {
    S.state.memory = Object.assign({}, S.state.memory, { on: was })
    refreshSettings()
    toast(t('mm.failed', { msg: e.message }), { kind: 'fail' })
  }
  load({ silent: true })
}
function memoryItems() {
  const mm = S.state.memory
  const label = t('mm.switch')
  const out = [
    fm(
      'memory',
      h(
        'div',
        { class: 'set-row', 'data-patch': '' },
        h('span', { class: 'set-label' }, label),
        BOOT.readOnly
          ? h('span', { class: 'chip chip-sm' + (mm.on ? ' chip-ok' : '') }, mm.on ? t('ah.on') : t('ah.off'))
          : h(
              'div',
              { class: 'seg', role: 'group', 'aria-label': label, 'data-patch': '' },
              [
                [true, t('ah.on')],
                [false, t('ah.off')],
              ].map(([v, text]) =>
                h(
                  'button',
                  {
                    class: 'seg-btn',
                    type: 'button',
                    'aria-pressed': String(v === mm.on),
                    onclick: () => {
                      if (v !== mm.on) setMemory(v)
                    },
                  },
                  text,
                ),
              ),
            ),
      ),
    ),
  ]
  out.push(
    h(
      'ul',
      { class: 'pr-notes' },
      h('li', null, t('mm.what')),
      h('li', null, t('mm.doctor')),
      h('li', null, t('mm.offKeeps')),
    ),
  )
  if (mm.folded) out.push(h('p', { class: 'small muted mm-folded' }, tn('mm.folded', mm.folded)))
  if (!BOOT.readOnly && !askBridged(BOOT, window))
    out.push(
      h(
        'p',
        { class: 'small' },
        h(
          'button',
          {
            class: 'link-btn small',
            type: 'button',
            'data-key': 'mm-ask',
            onclick: () => openAsk({ text: t('ai.ask.memory') }),
          },
          t('adv.ask'),
        ),
      ),
    )
  return out
}
// ADR-0106: Skill Scopes (spec §3.49), read-only here: each scope from config skillScopes, what it does, what it
// leaves alone, and the AI (or sideby config set skillScopes) to change them. ADR-0107: each repoSkills root (spec
// §3.50) with how many of its skills stay listed and how many wait until needed. ADR-0108: and how many its
// collapse list names (spec §3.51).
function scopesItems() {
  const list = S.state.skillScopes.scopes
  const repos = S.state.skillScopes.repoSkills || []
  const colCount = (r) => Object.keys(r.collapse || {}).length
  const out = []
  const put = (el) => out.push(out.length ? el : fm('scopes', el))
  if (!list.length && !repos.length) put(h('p', { class: 'small' }, t('sk.none')))
  list.forEach((sc) => {
    put(
      h(
        'div',
        { class: 'set-row' },
        h(
          'div',
          { class: 'set-text' },
          h('span', { class: 'set-label' }, sc.name),
          h('span', { class: 'set-hint' }, sc.paths.join(', ')),
        ),
        h('span', { class: 'chip chip-sm' }, tn('sk.count', sc.skills.length)),
      ),
    )
    if (sc.skills.length) out.push(h('p', { class: 'small muted' }, sc.skills.join(', ')))
  })
  if (repos.length) put(h('p', { class: 'small' }, t('sk.repo.title')))
  repos.forEach((r) => {
    out.push(
      h(
        'div',
        { class: 'set-row' },
        h(
          'div',
          { class: 'set-text' },
          h(
            'span',
            { class: 'set-label', css: { 'white-space': 'normal', 'overflow-wrap': 'anywhere' } },
            r.root,
          ),
          h('span', { class: 'set-hint' }, r.why ? t('sk.repo.unread') : t('sk.repo.mode.' + r.others)),
        ),
        r.why
          ? null
          : h(
              'span',
              { class: 'chip chip-sm' },
              colCount(r)
                ? t('sk.repo.countCollapsed', {
                    kept: r.kept - (r.keptCollapsed || 0),
                    on: r.onDemand.length,
                    col: colCount(r),
                  })
                : t('sk.repo.count', { kept: r.kept, on: r.onDemand.length }),
            ),
      ),
    )
    for (const f of r.files || []) out.push(...repoFileItems(r.root, f))
  })
  out.push(
    h(
      'ul',
      { class: 'pr-notes' },
      h('li', null, t('sk.what')),
      repos.length ? h('li', null, t('sk.repo.what')) : null,
      repos.some(colCount) ? h('li', null, t('sk.repo.collapse')) : null,
      h('li', null, t('sk.left')),
    ),
  )
  if (!BOOT.readOnly && !askBridged(BOOT, window))
    out.push(
      h(
        'p',
        { class: 'small' },
        h(
          'button',
          {
            class: 'link-btn small',
            type: 'button',
            'data-key': 'sk-ask',
            onclick: () => openAsk({ text: t('ai.ask.scopes') }),
          },
          t('adv.ask'),
        ),
        ' · ',
        h(
          'button',
          {
            class: 'link-btn small',
            type: 'button',
            'data-key': 'sk-advice',
            onclick: () => openAsk({ text: t('ai.ask.skillsAdvice') }),
          },
          t('sk.adviceAsk'),
        ),
      ),
    )
  return out
}
// ADR-0120, spec §3.57: a Host that reads a skill file from the checkouts (Antigravity CLI), per repoSkills root: how
// many checkouts hold sideby's current file, one button to write or update them (shown first, then confirmed, with
// Undo), and a link to remove them.
// undoable: the toast offers Undo only for a first set up or a removal (an update has no earlier state to go back to).
const skf = { busy: false, open: null, off: false, plan: null, undoable: false }
function repoFileItems(root, f) {
  const key = root + '|' + f.family
  const open = skf.open === key
  const title = famTitleOf(f.family)
  const status = !f.applied
    ? t('sk.file.off', { host: title })
    : f.due
      ? t('sk.file.due', { host: title, n: f.due, all: f.checkouts })
      : t('sk.file.on', { host: title, all: f.checkouts })
  const out = [
    h(
      'div',
      { class: 'set-row', 'data-key': 'skf-' + key },
      h(
        'div',
        { class: 'set-text' },
        h('span', { class: 'set-hint' }, status),
        f.left ? h('span', { class: 'set-hint' }, t('sk.file.left', { n: f.left, file: f.file })) : null,
      ),
      BOOT.readOnly || (f.applied && !f.due)
        ? null
        : h(
            'button',
            {
              class: 'btn btn-sm',
              type: 'button',
              'data-key': 'skf-apply-' + key,
              'aria-expanded': String(open && !skf.off),
              'aria-busy': skf.busy && !open ? 'true' : null,
              disabled: skf.busy,
              onclick: () => repoFilePreview(root, f, false, !f.applied),
            },
            skf.busy && !open && !skf.off ? spinner() : null,
            t(f.applied ? 'sk.file.update' : 'sk.file.apply'),
          ),
    ),
  ]
  if (!BOOT.readOnly && f.applied)
    out.push(
      h(
        'p',
        { class: 'small' },
        h(
          'button',
          {
            class: 'link-btn small',
            type: 'button',
            'data-key': 'skf-off-' + key,
            disabled: skf.busy,
            onclick: () => repoFilePreview(root, f, true, true),
          },
          t('sk.file.remove'),
        ),
      ),
    )
  const plan = open ? skf.plan : null
  const body = plan
    ? [
        h(
          'p',
          { class: 'small' },
          skf.off
            ? t('sk.file.prev.off', { n: plan.due, file: f.file })
            : t('sk.file.prev.on', { n: plan.due, file: f.file, host: title }),
        ),
        plan.left
          ? h('p', { class: 'small muted' }, t('sk.file.left', { n: plan.left, file: f.file }))
          : null,
        h(
          'div',
          { class: 'row-actions', 'data-patch': '' },
          h(
            'button',
            {
              class: 'btn btn-primary btn-sm',
              type: 'button',
              'data-key': 'skf-confirm',
              disabled: skf.busy,
              onclick: () => repoFileWrite(root, skf.off, false, skf.undoable),
            },
            skf.busy ? spinner() : null,
            t(skf.off ? 'sk.file.confirmOff' : 'sk.file.confirm'),
          ),
          h(
            'button',
            {
              class: 'link-btn small',
              type: 'button',
              disabled: skf.busy,
              onclick: () => {
                skf.open = null
                refreshSettings()
              },
            },
            t('btn.cancel'),
          ),
        ),
      ]
    : []
  if (!BOOT.readOnly)
    out.push(
      h(
        'div',
        {
          class: 'reveal' + (open ? ' is-open' : ''),
          'data-patch': '',
          'data-key': 'skf-plan-' + key,
          inert: open ? undefined : true,
        },
        h('div', { class: 'reveal-in', 'data-patch': '' }, body),
      ),
    )
  return out
}
async function repoFilePreview(root, f, off, undoable) {
  const key = root + '|' + f.family
  if (skf.busy) return
  if (skf.open === key && skf.off === off) {
    skf.open = null
    refreshSettings()
    return
  }
  skf.busy = true
  refreshSettings()
  try {
    const r = await api('/api/skills/apply', { root, off })
    const plan = (r.plans || []).find((p) => p.family === f.family)
    const due = plan ? plan.due + (plan.applied === off ? 1 : 0) : 0
    if (plan && due) Object.assign(skf, { open: key, off, plan, undoable })
    else toast(t('sk.file.nothing'), { kind: 'ok' })
  } catch (e) {
    toast(t('sk.file.failed', { msg: e.message }), { kind: 'fail' })
  }
  skf.busy = false
  refreshSettings()
}
async function repoFileWrite(root, off, undone, undoable = false) {
  if (skf.busy) return
  skf.busy = true
  refreshSettings()
  try {
    const r = await api('/api/skills/apply', { root, off, confirm: true })
    skf.open = null
    toast(
      undone ? t('sk.file.undone') : off ? t('sk.file.removed') : tn('sk.file.written', r.written),
      undone || !r.applied || !undoable
        ? { key: 'skf' }
        : {
            key: 'skf',
            action: { label: t('toast.undo'), run: () => repoFileWrite(root, !off, true) },
            duration: 10000,
          },
    )
  } catch (e) {
    toast(t('sk.file.failed', { msg: e.message }), { kind: 'fail' })
  }
  skf.busy = false
  refreshSettings()
  load({ silent: true })
}
function famTitleOf(fam) {
  const f = S.state?.families.find((x) => x.id === fam)
  return f ? f.title : fam
}
// One header button opens the settings; settingsSections() lists the sections that have something to show
// right now, and the button hides when none do. A dot on it says Remote Control starts by itself, so that state stays visible after its banner is gone.
// ADR-0144: the section has something to say once a tool that can hold duplicates has two folders.
function mergeSectionShown() {
  const list = S.state?.accounts || []
  // WHY: the section stays while the user looks at it, so the last folder can leave and the page says there is none.
  if (mgRows.live) return true
  return ['claude', 'codex', 'grok'].some((f) => list.filter((a) => a.family === f).length > 1)
}
function settingsSections() {
  const out = []
  if (!LANG_FIXED) out.push('lang')
  if (BOOT.colorScheme === 'auto') out.push('theme')
  out.push('startup')
  if (S.state?.accounts.length && !BOOT.readOnly) out.push('order')
  out.push('ai')
  if (S.state && rcSummary()) out.push('rc')
  if (advSummary()) out.push('advisor')
  if (S.state && ahState()) out.push('ah')
  if (S.state && (S.state.quotaChecks || []).length) out.push('checks')
  if (S.state?.network) out.push('net')
  if (S.state?.progress) out.push('progress')
  if (S.state?.speed?.hosts.length) out.push('speed')
  if (S.state?.trust) out.push('trust')
  if (S.state?.memory) out.push('memory')
  if (S.state?.skillScopes) out.push('scopes')
  if (mergeSectionShown()) out.push('merge')
  return out
}
function renderSettingsButton() {
  const b = $('settings')
  const secs = settingsSections()
  b.hidden = !secs.length
  const warn = secs.includes('rc') && rcSummary() === 'on'
  setKids(b, [
    icon('gear'),
    h('span', { class: 'hide-sm' }, t('set.button')),
    warn ? h('span', { class: 'dot set-dot', 'aria-hidden': 'true' }) : null,
  ])
  b.setAttribute('aria-label', t('set.button') + (warn ? colon() + t('set.rcOn') : ''))
  refreshSettings()
  if (dlg.kind === 'rc') renderRc()
  if (dlg.kind === 'advisor') renderAdvisor()
  if (dlg.kind === 'net' && net) renderNet()
}
// The settings live in two places (spec §3.29, 2026-10-20). The header popover holds only what people change
// often, one click each and no explanations: language, theme, Auto Handoff, asking an AI, and "All settings…".
// Everything else is in the settings dialog, one section at a time, picked in a list at its side; each section
// explains itself once. leave() closes whichever holds them before a link goes elsewhere; a link that opens a
// dialog keeps the dialog element open (opens: true), since one dialog element is shared.
function setSeg(label, opts, cur, pick) {
  return h(
    'div',
    { class: 'set-row' },
    h('span', { class: 'set-label' }, label),
    h(
      'div',
      { class: 'seg', role: 'group', 'aria-label': label },
      opts.map(([v, text]) =>
        h(
          'button',
          { class: 'seg-btn', type: 'button', 'aria-pressed': String(v === cur), onclick: () => pick(v) },
          text,
        ),
      ),
    ),
  )
}
function setLink(leave, label, state, cls, run, opens = undefined, key = undefined) {
  return h(
    'button',
    {
      class: 'menu-item set-link',
      type: 'button',
      'data-enter': key || null,
      onclick: () => {
        leave(opens)
        run()
      },
    },
    h('span', { class: 'menu-label' }, label),
    state ? h('span', { class: 'chip chip-sm ' + cls }, state) : null,
    icon('chevron'),
  )
}
function lookRows() {
  const secs = settingsSections()
  const out = []
  if (secs.includes('lang'))
    out.push(
      fm(
        'lang',
        setSeg(
          t('set.lang'),
          [
            ['en', 'English'],
            ['zh', '中文'],
          ],
          lang,
          setLang,
        ),
      ),
    )
  if (secs.includes('theme'))
    out.push(
      fm(
        'theme',
        setSeg(
          t('set.theme'),
          CHOICES.theme.map((v) => [v, t('set.theme.' + v)]),
          viewPrefs().theme,
          setTheme,
        ),
      ),
    )
  return out
}
function ahLink(leave) {
  if (!settingsSections().includes('ah')) return null
  const on = ahState().settings.auto
  return setLink(leave, t('ah.button'), on ? t('ah.on') : t('ah.off'), on ? 'chip-ok' : '', () =>
    setPage('handoff'),
  )
}
function rcLink(leave) {
  const sum = rcSummary()
  return setLink(
    leave,
    t('rc.button'),
    t('rc.state.' + sum),
    sum === 'on' ? 'chip-warn' : sum === 'off' ? 'chip-ok' : '',
    openRc,
    true,
  )
}
function aiLink(leave) {
  return setLink(
    leave,
    t('ai.title'),
    t(skillInstalled() ? 'ai.installed' : 'ai.notInstalled'),
    skillInstalled() ? 'chip-ok' : '',
    () => openAsk(),
    true,
  )
}
// The dialog's sections, in order: General, Menu bar, Accounts, Quota checks, Auto Handoff, Progress updates,
// Output speed (ADR-0109), Folder trust, Shared memory, Skill scopes (ADR-0106), Network check, Let AI help. Each is
// { id, title, items, foot }: foot is the one line that explains the whole section.
function settingsGroups(leave) {
  const secs = settingsSections()
  const link = (label, state, cls, run, opens = undefined, key = undefined) =>
    setLink(leave, label, state, cls, run, opens, key)
  const general = [
    ...lookRows(),
    fm('themes', link(t('th.title'), themeLabel(), '', openThemes, true)),
    fm('autostart', autostartRow('autostart')),
  ]
  if (!BOOT.readOnly) general.push(fm('terminal', link(t('term.title'), '', '', openTerminals, true)))
  if (!BOOT.readOnly && S.state) general.push(fm('editor', editorRow()))
  // The menu bar switch shows only where it works (macOS); while its state loads it waits, unseen.
  const bar = []
  if (li.menubar.status?.supported) {
    bar.push(fm('menubar', autostartRow('menubar')))
    const mbs = li.menubar.status
    if ((mbs.state === 'on' || mbs.state === 'stale') && mbs.hotkey)
      bar.push(
        fm(
          'hotkey',
          link(
            t('mb.settings'),
            mbs.hotkey.enabled ? mbs.hotkey.label : t('hk.unset'),
            mbs.hotkey.registered === false ? 'chip-warn' : '',
            openMenubarSettings,
            true,
            'mbset',
          ),
        ),
      )
  }
  const acct = []
  // The arrange mode (spec §3.25) has a place here too, where people look for "how do I change this".
  if (secs.includes('order')) {
    const d = displayOf()
    const pins =
      [d.pinned, d.hidden].some((r) => Object.keys(r || {}).some((k) => r[k]?.length)) ||
      Boolean(d.hiddenFamilies?.length)
    acct.push(
      fm(
        'order',
        link(t('set.order'), t(ordered() || pins ? 'set.orderMine' : 'set.orderDefault'), '', () => {
          setPage('accounts')
          startArrange()
          const bar = document.querySelector('#accounts .arrange-bar')
          if (bar) bar.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' })
        }),
      ),
    )
  }
  if (pickFamilies().length) {
    const names = Object.keys(S.state.pickCommands || {})
    acct.push(
      fm(
        'pick',
        link(
          t('pk.title'),
          names.length ? names.join(', ') : t('pk.noneYet'),
          names.length ? 'chip-ok' : '',
          () => openPick(null),
          true,
        ),
      ),
    )
  }
  if (S.state && (S.state.families || []).length) {
    const setCount = S.state.families.filter((f) => f.defaultArgs?.length).length
    acct.push(
      fm(
        'fargs',
        link(
          t('fargs.title'),
          setCount ? t('fargs.count', { n: String(setCount) }) : t('fargs.noneYet'),
          setCount ? 'chip-ok' : '',
          openFamilyArgs,
          true,
        ),
      ),
    )
  }
  if (secs.includes('rc')) acct.push(fm('rc', rcLink(leave)))
  if (secs.includes('advisor')) acct.push(fm('advisor', advLink(leave)))
  // Quota checks that ask the Host (spec §3.26): one switch per Family under one shared explanation.
  const checks = []
  let every = 15
  if (secs.includes('checks')) {
    const mins = S.state.quotaChecks.map((c) => c.everyMinutes).filter((n) => Number.isFinite(n) && n > 0)
    if (mins.length) every = Math.min(...mins)
    for (const c of S.state.quotaChecks) {
      const label = t('set.quotaCheck', { host: c.title })
      // The first row is where the palette takes the user.
      const mark = checks.length ? (el) => el : (el) => fm('checks', el)
      const note =
        c.blocked ||
        (c.onlyWhenActive
          ? t('set.quotaCheckActive', { min: c.everyMinutes, max: c.everyMinutes + (c.jitterMinutes || 0) })
          : '')
      checks.push(
        mark(
          h(
            'div',
            { class: 'set-row' + (c.blocked ? ' set-check' : '') },
            h(
              'div',
              { class: 'set-text' },
              h('span', { class: 'set-label' }, c.title),
              note ? h('span', { class: 'set-hint' }, note) : null,
            ),
            BOOT.readOnly
              ? h(
                  'span',
                  { class: 'chip chip-sm' + (c.on ? ' chip-ok' : '') },
                  c.on ? t('ah.on') : t('ah.off'),
                )
              : h(
                  'div',
                  { class: 'seg', role: 'group', 'aria-label': label },
                  [
                    [true, t('ah.on')],
                    [false, t('ah.off')],
                  ].map(([v, text]) =>
                    h(
                      'button',
                      {
                        class: 'seg-btn',
                        type: 'button',
                        'aria-pressed': String(v === c.on),
                        onclick: () => {
                          if (v !== c.on) {
                            leave(false)
                            setCheck(c.family, v)
                          }
                        },
                      },
                      text,
                    ),
                  ),
                ),
          ),
        ),
      )
    }
  }
  // Network Guard (spec §3.35): its own dialog, with the state on the link.
  const netItems = []
  if (secs.includes('net')) {
    const n = S.state.network
    const bad = netProblem()
    netItems.push(
      fm(
        'net',
        link(
          t('net.title'),
          bad ? t('net.blocked') : n.guard ? t('ah.on') : t('ah.off'),
          bad ? 'chip-fail' : n.guard ? 'chip-ok' : '',
          openNet,
          true,
        ),
      ),
    )
  }
  // Everything here can also be asked of an AI assistant through the sideby skill (spec §3.8).
  const ai = [
    fm('skill', aiLink(leave)),
    link(
      t('ask.plugin'),
      '',
      '',
      () => openAsk({ task: 'plugin', context: { version: BOOT.version } }),
      true,
    ),
  ]
  return [
    { id: 'general', title: t('set.g.general'), items: general },
    { id: 'menubar', title: t('set.g.menubar'), items: bar },
    { id: 'accounts', title: t('set.g.accounts'), items: acct },
    { id: 'quota', title: t('set.g.quota'), items: checks, foot: t('set.quotaChecksHint', { n: every }) },
    { id: 'handoff', title: t('ah.button'), items: [ahLink(leave)].filter(Boolean), foot: t('set.ahHint') },
    {
      id: 'progress',
      title: t('pr.title'),
      items: secs.includes('progress') ? progressItems() : [],
      foot: t('pr.hint'),
    },
    {
      id: 'speed',
      title: t('sp.title'),
      items: secs.includes('speed') ? speedItems() : [],
      foot: t('sp.hint'),
    },
    {
      id: 'trust',
      title: t('tr.title'),
      items: secs.includes('trust') ? trustItems() : [],
      foot: t('tr.hint'),
    },
    {
      id: 'memory',
      title: t('mm.title'),
      items: secs.includes('memory') ? memoryItems() : [],
      foot: t('mm.hint'),
    },
    {
      id: 'scopes',
      title: t('sk.title'),
      items: secs.includes('scopes') ? scopesItems() : [],
      foot: t('sk.hint'),
    },
    {
      id: 'merge',
      title: t('mg.title'),
      items: secs.includes('merge') ? mergeItems() : [],
      foot: t('mg.hint'),
    },
    { id: 'network', title: t('net.title'), items: netItems, foot: t('net.hint') },
    { id: 'ai', title: t('set.g.ai'), items: ai, foot: t('set.aiHint') },
  ].filter((g) => g.items.length)
}
// The popover: a few things, no scrolling, then the way to everything else.
function settingsPop() {
  loadAutostart()
  const leave = () => closeMenu()
  const look = lookRows()
  const quick = [ahLink(leave), rcSummary() === 'on' ? rcLink(leave) : null, aiLink(leave)].filter(Boolean)
  return [
    look.length ? h('div', { class: 'set-group' }, look) : null,
    look.length ? h('div', { class: 'menu-sep set-sep', role: 'separator' }) : null,
    h('div', { class: 'set-group' }, quick),
    h(
      'button',
      {
        class: 'menu-item set-more',
        type: 'button',
        onclick: () => {
          closeMenu()
          openSettingsDialog()
        },
      },
      h('span', { class: 'menu-label' }, t('set.more')),
      icon('chevron'),
    ),
  ]
}
function openSettingsDialog(sec = undefined) {
  loadAutostart()
  if (sec) {
    prefs.setSec = sec
    savePrefs()
  }
  showDialog('settings')
  renderSettingsDialog()
}
// The dialog opens on the section last looked at; a list at its side (a row of tabs on a narrow screen) picks another.
// switched: the user picked another section, so the new one slides in; a refresh redraws it in place.
function renderSettingsDialog(switched = undefined) {
  const leave = (opens) => {
    if (!opens && dlg.kind === 'settings') dlg.el.close()
  }
  const groups = settingsGroups(leave)
  const cur = groups.find((g) => g.id === prefs.setSec) || groups[0]
  const nav = h(
    'div',
    { class: 'set-nav', role: 'tablist', 'aria-label': t('set.title'), 'data-patch': '' },
    groups.map((g) =>
      h(
        'button',
        {
          class: 'set-tab',
          type: 'button',
          role: 'tab',
          id: 'set-tab-' + g.id,
          'aria-selected': String(g === cur),
          'aria-controls': 'set-pane',
          onclick: () => {
            if (prefs.setSec === g.id || g === cur) return
            prefs.setSec = g.id
            savePrefs()
            renderSettingsDialog(true)
          },
        },
        g.title,
      ),
    ),
  )
  const pane = h(
    'div',
    {
      class: 'set-pane' + (switched ? ' view-in' : ''),
      id: 'set-pane',
      role: 'tabpanel',
      'aria-labelledby': 'set-tab-' + cur.id,
      'data-patch': '',
    },
    h('h3', { class: 'set-pane-title' }, cur.title),
    cur.foot ? h('p', { class: 'set-foot' }, cur.foot) : null,
    h('div', { class: 'set-group', 'data-patch': '' }, cur.items),
  )
  // Gone once it has slid in, so the next refresh sees the same markup.
  if (switched) pane.addEventListener('animationend', () => pane.classList.remove('view-in'), { once: true })
  // It stays wide while it fades out; showDialog drops the width when another dialog takes the element.
  dlg.el.classList.add('dialog-wide')
  // Patched in place: the refresh every few seconds redraws only what changed, and a list the user has open stays.
  const frame = dialogFrame(
    t('set.title'),
    null,
    h('div', { class: 'set-dialog', 'data-patch': '' }, nav, pane),
  )
  frame[1].setAttribute('data-patch', '')
  if (switched) setKids(dlg.el, frame)
  else patch(dlg.el, frame)
  // A redraw replaced the list; a section picked from it keeps the focus on its tab.
  if (switched) {
    const tab = document.getElementById('set-tab-' + cur.id)
    if (tab) tab.focus()
  }
}
function refreshSettings() {
  refreshPopover('settings')
  if (dlg.kind === 'settings') renderSettingsDialog()
}

// ---------- Command Palette (spec §3.36, ADR-0054) ----------
// The Search button and Cmd/Ctrl+K open one list of pages, settings and actions from the Search Catalog that
// sideby commands searches too. It finds features, never Sessions: the last row hands the words to Session History.
// A setting opens where it lives and lights up; an action only opens its own preview or confirmation.
const CATALOG = JSON.parse(document.getElementById('sideby-catalog').textContent)
const PAL_RECENT_KEY = 'sideby.palette.recent'
const PAL_SHOWN = 8
const pal = { q: '', sel: 0, all: false, els: null, opts: [], found: null }
function palKey() {
  return /Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘K' : 'Ctrl K'
}
// Marks a row the palette can take the user to; the Search Catalog names it by this id.
function fm(id, el) {
  if (id && el?.setAttribute) el.setAttribute('data-find', id)
  return el
}
// The actions the catalog names. ok: whether this Panel has it now; nav: it goes to a page instead of a dialog.
const PALETTE_ACTIONS = {
  'new-account': { run: () => openCreate(null), ok: () => Boolean(S.state) },
  'remote-control': { run: openRc, ok: () => Boolean(S.state && rcSummary()) },
  'handoff-on': { run: () => setPage('handoff'), ok: () => Boolean(ahState()), nav: true },
  network: { run: openNet, ok: () => Boolean(netState()) },
  themes: { run: openThemes, ok: () => true },
  commands: { run: () => openCommands(), ok: () => true },
  update: { run: openUpdate, ok: () => Boolean(BOOT.updates) },
  ask: { run: () => openAsk(), ok: () => !askBridged(BOOT, window) },
  health: { run: palHealth, ok: () => Boolean(S.state?.accounts.length), nav: true },
  inbound: { run: openInbound, ok: () => Boolean(S.state) },
  'unattended-on': { run: () => uaGo('on'), ok: () => Boolean(uaStatusNow()), nav: true },
  'unattended-add-slot': { run: () => uaGo('add'), ok: () => Boolean(uaStatusNow()), nav: true },
  'unattended-wait': { run: () => uaGo('wait'), ok: () => Boolean(uaStatusNow()), nav: true },
  'unattended-pending': { run: () => uaGo('pending'), ok: () => Boolean(uaStatusNow()), nav: true },
  'unattended-pending-done': { run: () => uaGo('done'), ok: () => Boolean(uaStatusNow()), nav: true },
  'unattended-when-away': { run: () => uaGo('when-away'), ok: () => Boolean(uaStatusNow()), nav: true },
  'limit-reset': { run: openResetPick, ok: () => resetCandidates().length > 0 },
}
function palHealth() {
  setPage('accounts')
  const box = $('checkup')
  if (!box) return
  box.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' })
  palFlash(box)
}
function palRecent() {
  try {
    const v = JSON.parse(localStorage.getItem(PAL_RECENT_KEY) || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 5) : []
  } catch {
    return []
  }
}
function palRemember(id) {
  try {
    localStorage.setItem(
      PAL_RECENT_KEY,
      JSON.stringify([id].concat(palRecent().filter((x) => x !== id)).slice(0, 5)),
    )
  } catch {}
}
// Which settings rows this Panel shows now (some depend on the machine, the accounts or a read-only Panel).
function palFindable() {
  const found = new Set()
  for (const g of settingsGroups(() => {}))
    for (const it of g.items) {
      const f = it?.getAttribute?.('data-find')
      if (f) found.add('s:' + g.id + ':' + f)
    }
  if (document.querySelector('#toolbar:not([hidden]) .tb-display'))
    for (const el of displayPanel().querySelectorAll('[data-find]'))
      found.add('d:' + el.getAttribute('data-find'))
  return found
}
function palAvailable(e, found) {
  const g = e.target
  if (g.page)
    return g.page === 'accounts'
      ? true
      : g.page === 'tuning'
        ? tuningAvailable()
        : g.page === 'handoff'
          ? Boolean(ahState())
          : Boolean(S.state)
  if (g.settings) return found.has('s:' + g.settings + ':' + g.find)
  if (g.display) return found.has('d:' + g.display)
  const a = PALETTE_ACTIONS[g.action]
  return Boolean(a?.ok())
}
function palWhyOff(e) {
  return e.target.action && e.target.write && BOOT.readOnly ? t('pal.readOnly') : ''
}
function openPalette(q = undefined) {
  // The Commands dialog hands its dialog over (its "Search Panel features" row); any other open dialog stays.
  if (dlg.el?.open && dlg.kind !== 'commands') return
  closeMenu()
  cmd.els = null
  pal.q = typeof q === 'string' ? q : ''
  pal.sel = 0
  pal.all = false
  pal.found = palFindable()
  showDialog('palette')
  const input = h('input', {
    type: 'search',
    class: 'pal-input',
    role: 'combobox',
    'aria-expanded': 'true',
    'aria-controls': 'pal-list',
    'aria-autocomplete': 'list',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: t('pal.placeholder'),
    'aria-label': t('pal.title'),
  })
  input.value = pal.q
  input.addEventListener('input', () => {
    pal.q = input.value
    pal.sel = 0
    pal.all = false
    drawPalette()
  })
  input.addEventListener('keydown', palKeys)
  const list = h('div', { id: 'pal-list', class: 'pal-list', role: 'listbox', 'aria-label': t('pal.title') })
  pal.els = { input, list }
  setKids(dlg.el, [
    h('h2', { id: 'dlg-title', class: 'sr-only' }, t('pal.title')),
    h(
      'div',
      { class: 'pal-head' },
      icon('search', 'pal-ic'),
      input,
      h('kbd', { class: 'kbd-inline', 'aria-hidden': 'true' }, 'Esc'),
    ),
    list,
    h('div', { class: 'pal-foot muted small', 'aria-hidden': 'true' }, t('pal.keys')),
  ])
  drawPalette()
  input.focus()
}
// The title with the words the user typed marked; a match in the other language or a synonym is named under it.
function palText(text, raw) {
  const q = raw ? catalogNorm(raw) : ''
  const i = q ? text.toLowerCase().indexOf(q) : -1
  if (i < 0) return [text]
  return [text.slice(0, i), h('mark', null, text.slice(i, i + q.length)), text.slice(i + q.length)].filter(
    (x) => x !== '',
  )
}
function palAlso(e, raw) {
  const q = raw ? catalogNorm(raw) : ''
  if (!q) return null
  const shown = e.title[lang] || e.title.en
  if (catalogNorm(shown).includes(q)) return null
  const w = [e.title.en, e.title.zh].concat(e.synonyms).find((x) => catalogNorm(x).includes(q))
  return w ? h('span', { class: 'pal-also' }, tx('pal.also', { w: h('mark', null, w) })) : null
}
function palRows() {
  const found = pal.found
  const ok = (e) => palAvailable(e, found)
  const byId = (id) => CATALOG.entries.find((e) => e.id === id)
  const q = pal.q.trim()
  if (!q) {
    const recent = palRecent()
      .map(byId)
      .filter((e) => e && ok(e))
    const common = CATALOG.common
      .map(byId)
      .filter((e) => e && ok(e) && !recent.includes(e))
      .slice(0, 4)
    return {
      q,
      groups: [
        ['recent', recent],
        ['common', common],
      ].filter((g) => g[1].length),
      more: 0,
    }
  }
  const hits = searchCatalog(q, CATALOG.entries)
    .map((x) => x.entry)
    .filter(ok)
  const shown = pal.all ? hits : hits.slice(0, PAL_SHOWN)
  return { q, groups: shown.length ? [['results', shown]] : [], more: hits.length - shown.length }
}
function drawPalette() {
  if (!pal.els) return
  const r = palRows()
  const opts = []
  const kids = []
  const option = (cls, body, run, disabled = undefined) => {
    const i = opts.length
    const el = h('div', {
      class: 'pal-opt ' + cls,
      role: 'option',
      id: 'pal-opt-' + i,
      'aria-selected': 'false',
      'aria-disabled': disabled ? 'true' : null,
    })
    setKids(el, body)
    el.addEventListener('mousemove', () => {
      if (pal.sel !== i) {
        pal.sel = i
        palMark()
      }
    })
    el.addEventListener('click', () => {
      if (!disabled) run()
    })
    opts.push({ el, run, disabled })
    return el
  }
  for (const [g, list] of r.groups) {
    kids.push(h('div', { class: 'pal-group', role: 'presentation' }, t('pal.' + g)))
    for (const e of list) {
      const why = palWhyOff(e)
      kids.push(
        option(
          '',
          [
            h(
              'span',
              { class: 'pal-kind' },
              t('pal.kind.' + e.kind) === 'pal.kind.' + e.kind ? e.kind : t('pal.kind.' + e.kind),
            ),
            h(
              'span',
              { class: 'pal-main' },
              h('span', { class: 'pal-title' }, palText(e.title[lang] || e.title.en, r.q)),
              palAlso(e, r.q),
            ),
            h('span', { class: 'pal-where' }, why || e.panel[lang] || e.panel.en),
          ],
          () => palGo(e),
          Boolean(why),
        ),
      )
    }
  }
  if (r.more > 0)
    kids.push(
      option('pal-more', [h('span', { class: 'pal-main' }, tn('pal.more', r.more))], () => {
        pal.all = true
        drawPalette()
        pal.els.input.focus()
      }),
    )
  if (r.q && !r.groups.length) kids.push(h('p', { class: 'pal-none muted' }, t('pal.none')))
  if (r.q) {
    kids.push(
      option(
        'pal-hist',
        [
          icon('search', 'pal-ic'),
          h('span', { class: 'pal-main' }, h('span', { class: 'pal-title' }, t('pal.history', { q: r.q }))),
          h('span', { class: 'pal-where' }, t('pal.historyHint')),
        ],
        () => palHistory(r.q),
      ),
    )
    if (!r.groups.length && !BOOT.readOnly && PALETTE_ACTIONS.ask.ok())
      kids.push(
        option(
          'pal-ai',
          [
            icon('bot', 'pal-ic'),
            h('span', { class: 'pal-main' }, h('span', { class: 'pal-title' }, t('pal.askAi', { q: r.q }))),
          ],
          () => openAsk({ text: t('pal.askText', { q: r.q }) }),
        ),
      )
  }
  pal.opts = opts
  if (pal.sel >= opts.length) pal.sel = Math.max(0, opts.length - 1)
  pal.els.list.replaceChildren(...kids)
  palMark()
}
function palMark() {
  pal.opts.forEach((o, i) => {
    o.el.setAttribute('aria-selected', String(i === pal.sel))
  })
  const cur = pal.opts[pal.sel]
  if (cur) {
    pal.els.input.setAttribute('aria-activedescendant', cur.el.id)
    cur.el.scrollIntoView({ block: 'nearest' })
  } else pal.els.input.removeAttribute('aria-activedescendant')
}
function palKeys(e) {
  const n = pal.opts.length
  if (e.key === 'ArrowDown' && n) {
    e.preventDefault()
    pal.sel = (pal.sel + 1) % n
    palMark()
  } else if (e.key === 'ArrowUp' && n) {
    e.preventDefault()
    pal.sel = (pal.sel - 1 + n) % n
    palMark()
  } else if (e.key === 'Home' && n && !pal.q) {
    e.preventDefault()
    pal.sel = 0
    palMark()
  } else if (e.key === 'End' && n && !pal.q) {
    e.preventDefault()
    pal.sel = n - 1
    palMark()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const cur = pal.opts[pal.sel]
    if (cur && !cur.disabled) cur.run()
  } else if (e.key === 'Escape') {
    // Escape first empties the box, as the account search does; a second one closes.
    if (pal.q) {
      e.preventDefault()
      pal.els.input.value = ''
      pal.q = ''
      pal.sel = 0
      drawPalette()
    }
  }
}
// Closes the palette, or the Commands dialog when its "Open in Panel" goes somewhere (both use palGo).
function palClose() {
  pal.els = null
  if (dlg.kind === 'palette' || dlg.kind === 'commands') dlg.el.close()
}
// Lights a row up once it is in view, so the eye finds it; none under reduced motion.
function palFlash(el) {
  if (REDUCED || !el) return
  el.classList.remove('find-flash')
  void el.offsetWidth
  el.classList.add('find-flash')
  setTimeout(() => el.classList.remove('find-flash'), 1300)
}
function palReveal(root, id) {
  const el = root?.querySelector('[data-find="' + id + '"]')
  if (!el) return
  el.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' })
  const f = el.matches('button, input, select')
    ? el
    : el.querySelector(
        'button[aria-pressed="true"]:not(:disabled), button:not(:disabled), input:not(:disabled), select:not(:disabled)',
      )
  if (f) f.focus({ preventScroll: true })
  palFlash(el)
}
function palGo(e) {
  palRemember(e.id)
  const from = dlg.kind
  const g = e.target
  pal.els = null
  if (g.page) {
    palClose()
    setPage(g.page)
    window.scrollTo({ top: 0, behavior: REDUCED ? 'auto' : 'smooth' })
    return
  }
  if (g.settings) {
    // The settings dialog takes the same dialog element, so it opens in place of the palette.
    openSettingsDialog(g.settings)
    requestAnimationFrame(() => palReveal(dlg.el, g.find))
    return
  }
  if (g.display) {
    palClose()
    setPage('accounts')
    requestAnimationFrame(() => {
      const b = document.querySelector('#toolbar .tb-display')
      if (!b) return
      if (menu.anchor !== b && b instanceof HTMLElement) b.click()
      palReveal(menu.el, g.display)
    })
    return
  }
  const a = PALETTE_ACTIONS[g.action]
  if (a.nav) palClose()
  a.run()
  // An action that opened nothing (such as a task handed to the Portal) leaves no palette or Commands dialog behind;
  // one that opened its own dialog in their place (the palette's Commands action too) keeps it.
  if (dlg.kind === from && (from === 'palette' || from === 'commands')) palClose()
}
// The words go to Session History's search box, which reads them as it does typed ones.
function palHistory(q) {
  palClose()
  hs.q = q.trim()
  hs.mode = 'history'
  sp.drawn = ''
  if (hs.els) hs.els.q.value = hs.q
  if (hs.data || hs.error) historyChanged(false)
  else saveHistFilters()
  setPage('sessions')
}

// ---------- Command List (spec §3.38, ADR-0061) ----------
// The Commands button, ? and the palette open every sideby command by task, from the Command List that
// sideby --help and sideby commands print too. Each row copies its command (the example when there is one, so it runs
// as it is); a command with a place in the Panel also goes there, through the palette's own navigation.
const CMDS = JSON.parse(document.getElementById('sideby-commands').textContent)
const cmd = { q: '', els: null, found: null }
function openCommands() {
  // The palette hands its dialog over (its Commands action); any other open dialog stays.
  if (dlg.el?.open && dlg.kind !== 'palette') return
  closeMenu()
  pal.els = null
  cmd.q = ''
  cmd.found = palFindable()
  showDialog('commands')
  const input = h('input', {
    type: 'search',
    class: 'pal-input',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: t('cmds.placeholder'),
    'aria-label': t('cmds.placeholder'),
    'aria-controls': 'cmd-list',
  })
  input.addEventListener('input', () => {
    cmd.q = input.value
    drawCommands()
  })
  input.addEventListener('keydown', (e) => {
    // Escape first empties the box, as in the palette; a second one closes.
    if (e.key === 'Escape' && cmd.q) {
      e.preventDefault()
      input.value = ''
      cmd.q = ''
      drawCommands()
    } else if (e.key === 'ArrowDown') {
      const b = cmd.els?.list.querySelector('button')
      if (b) {
        e.preventDefault()
        b.focus()
      }
    }
  })
  const list = h('div', { id: 'cmd-list', class: 'cmd-list' })
  cmd.els = { input, list }
  setKids(dlg.el, [
    h('h2', { id: 'dlg-title', class: 'sr-only' }, t('cmds.title')),
    h(
      'div',
      { class: 'pal-head' },
      icon('terminal', 'pal-ic'),
      input,
      h('kbd', { class: 'kbd-inline', 'aria-hidden': 'true' }, 'Esc'),
    ),
    list,
    h('div', { class: 'pal-foot muted small', 'aria-hidden': 'true' }, t('cmds.foot')),
  ])
  drawCommands()
  input.focus()
}
function drawCommands() {
  if (!cmd.els) return
  const q = cmd.q.trim()
  const kids = []
  if (!q) {
    kids.push(h('p', { class: 'cmd-intro muted small' }, t('cmds.intro')))
    kids.push(
      cmdGroup(
        t('cmds.common'),
        CMDS.commands.filter((c) => c.common).sort((a, b) => a.common - b.common),
      ),
    )
  }
  const hits = filterCommands(q, CMDS.commands, CMDS.groups)
  for (const g of CMDS.groups) {
    const list = hits.filter((c) => c.group === g.id)
    if (list.length) kids.push(cmdGroup(g.title[lang] || g.title.en, list))
  }
  if (q && !hits.length)
    kids.push(
      h(
        'div',
        { class: 'cmd-none' },
        h('p', { class: 'muted' }, t('cmds.none', { q })),
        h(
          'button',
          { class: 'link-btn', type: 'button', onclick: () => openPalette(q) },
          icon('search'),
          ' ',
          t('cmds.feature', { q }),
        ),
      ),
    )
  cmd.els.list.replaceChildren(...kids)
  cmd.els.list.scrollTop = 0
}
function cmdGroup(title, list) {
  return h(
    'section',
    { class: 'cmd-group', 'aria-label': title },
    h('h3', { class: 'pal-group' }, title),
    h('ul', { class: 'cmd-rows' }, list.map(cmdRow)),
  )
}
// The copy button sits next to what it copies: the example when there is one, else the command itself.
function cmdCopyBtn(text) {
  const b = h('button', {
    class: 'icon-btn cmd-copy',
    type: 'button',
    'aria-label': t('cmds.copy', { text }),
    'data-tip': t('btn.copy'),
  })
  b.append(icon('copy'))
  b.addEventListener('click', async () => {
    await copyText(text)
    b.replaceChildren(icon('tick'))
    b.classList.add('is-done')
    b.setAttribute('data-tip', t('cmds.copied'))
    setTimeout(() => {
      b.replaceChildren(icon('copy'))
      b.classList.remove('is-done')
      b.setAttribute('data-tip', t('btn.copy'))
    }, 1400)
  })
  return b
}
function cmdRow(c) {
  const e = c.feature ? CATALOG.entries.find((x) => x.id === c.feature) : null
  // "Open in Panel" only where this Panel has the place now, never for this list itself.
  const go = e && !(e.target.action === 'commands') && palAvailable(e, cmd.found) && !palWhyOff(e) ? e : null
  const what = go ? go.title[lang] || go.title.en : ''
  return h(
    'li',
    { class: 'cmd-row' },
    h(
      'div',
      { class: 'cmd-line' },
      h('code', { class: 'cmd-usage' }, c.usage),
      go
        ? h(
            'button',
            {
              class: 'link-btn cmd-open',
              type: 'button',
              'aria-label': t('cmds.openLabel', { what }),
              onclick: () => palGo(go),
            },
            t('cmds.open'),
          )
        : null,
      c.example ? null : cmdCopyBtn(c.usage),
    ),
    h('div', { class: 'cmd-desc' }, c.summary[lang] || c.summary.en),
    c.example
      ? h(
          'div',
          { class: 'cmd-ex' },
          h('span', { class: 'cmd-ex-label' }, t('cmds.example')),
          h('code', null, c.example),
          cmdCopyBtn(c.example),
        )
      : null,
  )
}

// ---------- start at login (spec §3.29, ADR-0029) and the Menu Bar Item (spec §3.31, ADR-0034) ----------
// Each switch reads its state when the settings open; moving it shows the file and what will run, and only the
// confirmation writes. A read-only Panel shows the state only. mb.* words override as.* for the menu bar.
const liState = () => ({
  status: null,
  loading: false,
  error: null,
  want: null,
  plan: null,
  planning: false,
  planError: null,
  busy: false,
})
const li = { autostart: liState(), menubar: liState() }
let liKind = 'autostart'
function lt(k, key, vars = undefined) {
  const own = (k === 'menubar' ? 'mb.' : 'as.') + key
  return t(Object.hasOwn(MESSAGES.en, own) ? own : 'as.' + key, vars)
}
function loadAutostart() {
  // A failed read is not retried here: the settings re-render after every read, so a retry would loop.
  for (const k of Object.keys(li)) if (!li[k].status && !li[k].loading && !li[k].error) loadLoginItem(k)
}
async function loadLoginItem(k) {
  const st = li[k]
  st.loading = true
  const was = JSON.stringify([st.status, st.error?.message])
  try {
    st.status = await api('/api/' + k)
    st.error = null
  } catch (e) {
    st.error = e
  }
  st.loading = false
  // The same answer again (each open of a dialog reads it anew) redraws nothing: a redraw would close an open list.
  if (JSON.stringify([st.status, st.error?.message]) === was) return
  refreshSettings()
  if (k === 'menubar') {
    renderAll()
    if (!hk.recording && !hk.busy) refreshHotkey()
  }
}
function autostartRow(k) {
  const st = li[k]
  const s = st.status
  const n = autostartNote(s, BOOT.readOnly)
  const mech = k === 'autostart' && s ? s.mechanism : undefined
  const label = lt(k, mech === 'wsl-startup' ? 'labelWsl' : 'label')
  const hint = [
    st.error
      ? lt(k, 'failed', { msg: st.error.message })
      : lt(k, n.key === 'as.hint' && mech === 'xdg' ? 'hintXdg' : n.key.slice(3)),
  ]
  // The menu bar item: how to bring it back once hidden, and why a running one may not show (Rectangle, Stats).
  if (k === 'menubar' && s && s.supported && !st.error && n.key === 'as.hint') {
    if (!n.on) hint.push(' ', lt(k, 'hintOff'))
  }
  if (n.action === 'fix')
    hint.push(
      ' ',
      h(
        'button',
        { class: 'link-btn small', type: 'button', onclick: () => autostartAsk(true, k) },
        lt(k, n.key === 'as.notRunning' ? 'restart' : 'fix'),
      ),
    )
  if (s && s.state === 'foreign')
    hint.push(
      ' ',
      h(
        'button',
        { class: 'link-btn small', type: 'button', title: s.path, onclick: () => copyText(s.path) },
        lt(k, 'copyPath'),
      ),
    )
  // Running, but macOS tucked the icon behind « (a full menu bar): say where it went, whatever else the row says.
  if (k === 'menubar' && s && n.on && s.loaded !== false && s.icon && s.icon.visible === false)
    hint.push(
      h(
        'span',
        { class: 'note-warn-line' },
        t('mb.iconHidden'),
        ' ',
        BOOT.readOnly
          ? null
          : h(
              'button',
              { class: 'link-btn small', type: 'button', onclick: openMenuBarSettings },
              t('mb.openSettings'),
            ),
      ),
    )
  let ctl = null
  if (!s) ctl = st.loading ? spinner() : null
  else if (n.toggle)
    ctl = h(
      'div',
      { class: 'seg', role: 'group', 'aria-label': label },
      [
        [true, t('ah.on')],
        [false, t('ah.off')],
      ].map(([v, text]) =>
        h(
          'button',
          {
            class: 'seg-btn',
            type: 'button',
            'aria-pressed': String(v === n.on),
            onclick: () => {
              if (v !== n.on) autostartAsk(v, k)
            },
          },
          text,
        ),
      ),
    )
  else if (s.supported && s.state !== 'foreign')
    ctl = h('span', { class: 'chip chip-sm' + (n.on ? ' chip-ok' : '') }, n.on ? t('ah.on') : t('ah.off'))
  return h(
    'div',
    { class: 'set-row set-check', 'data-enter': 'li-' + k },
    h(
      'div',
      { class: 'set-text' },
      h('span', { class: 'set-label' }, label),
      h('span', { class: 'set-hint' }, hint),
    ),
    ctl,
  )
}
async function openMenuBarSettings() {
  try {
    await api('/api/menubar/settings', {})
  } catch (e) {
    toast(e.message, { kind: 'fail' })
  }
}

// The menu bar item's own dialog (spec §3.31): its shortcut, what hides its icon, and the AI Task that checks it.
// The settings popover keeps one row for it, like Preferred terminal, so the popover stays one line per setting.
function openMenubarSettings() {
  hk.recording = false
  hk.error = ''
  showDialog('mbset')
  dlg.onClose = () => {
    hk.recording = false
    hk.error = ''
    hk.live = ''
    hk.undo = ''
    hk.mods = false
    hk.custom = false
  }
  renderMenubarSettings()
  // What the page read earlier may be old (the CLI, another tab, an update changed it): read it again now.
  loadLoginItem('menubar')
}
function renderMenubarSettings() {
  const s = li.menubar.status
  const v = s?.hotkey
  const body = []
  if (v) {
    body.push(
      h(
        'div',
        { class: 'set-row set-check' },
        h(
          'div',
          { class: 'set-text' },
          h('span', { class: 'set-label' }, t('hk.label')),
          h(
            'span',
            { class: 'set-hint' },
            hk.error
              ? h('span', { class: 'note-fail-text' }, hk.error)
              : hk.custom
                ? t('hk.customHint')
                : v.registered === false
                  ? h('span', { class: 'note-fail-text' }, t('hk.taken', { key: v.label }))
                  : v.problem
                    ? t('hk.problem', { key: v.label })
                    : v.enabled
                      ? t('hk.hint', { key: v.label })
                      : hk.undo
                        ? [
                            t('hk.savedOff'),
                            ' ',
                            h(
                              'button',
                              {
                                class: 'link-btn small',
                                type: 'button',
                                disabled: hk.busy,
                                onclick: () => saveHotkey(hk.undo),
                              },
                              t('hk.undo'),
                            ),
                          ]
                        : t('hk.hintOff'),
          ),
        ),
        hotkeyPicker(v),
      ),
    )
    if (hk.custom) body.push(h('div', { class: 'hk-custom', 'data-enter': 'hk-custom' }, hotkeyField(v)))
    if (!BOOT.readOnly && !hk.custom)
      body.push(
        h(
          'p',
          { class: 'small', 'data-enter': 'hk-ai' },
          h(
            'button',
            {
              class: 'link-btn small',
              type: 'button',
              onclick: () => {
                dlg.el.close()
                openAsk({ task: 'hotkey', context: { version: BOOT.version } })
              },
            },
            icon('bot'),
            ' ',
            t('hk.askAi'),
          ),
        ),
      )
  }
  // How each tool lists its accounts in the menu (config menubar.sort, spec §3.31).
  if (s?.sort) {
    const sort = s.sort === 'room' ? 'room' : 'order'
    body.push(
      h(
        'div',
        { class: 'set-row set-check' },
        h(
          'div',
          { class: 'set-text' },
          h('span', { class: 'set-label' }, t('mbs.label')),
          h('span', { class: 'set-hint' }, t(sort === 'room' ? 'mbs.hintRoom' : 'mbs.hintOrder')),
        ),
        BOOT.readOnly
          ? h('span', { class: 'chip chip-sm' }, t('mbs.' + sort))
          : selectMenu(
              {
                class: 'hk-select',
                'data-key': 'mbs-select',
                'aria-label': t('mbs.label'),
                disabled: mbSort.busy,
                onchange: (e) => saveMenubarSort(e.target.value),
              },
              ['order', 'room'].map((val) =>
                h('option', { value: val, selected: val === sort }, t('mbs.' + val)),
              ),
            ),
      ),
    )
  }
  const key = v?.enabled ? v.label : ''
  body.push(
    h('h3', { class: 'mb-help-title' }, t('mb.cantSee')),
    h(
      'ol',
      { class: 'set-help' },
      h('li', null, t('mb.cantSeeOverflow')),
      h(
        'li',
        null,
        t('mb.cantSeeAllow'),
        ' ',
        BOOT.readOnly
          ? null
          : h(
              'button',
              { class: 'link-btn small', type: 'button', onclick: openMenuBarSettings },
              t('mb.openSettings'),
            ),
      ),
      h('li', null, t('mb.cantSeeOrganizer')),
    ),
  )
  if (key) body.push(h('p', { class: 'muted small' }, t('mb.cantSeeKey', { key })))
  const foot = [h('button', { class: 'btn', type: 'button', onclick: () => dlg.el.close() }, t('btn.close'))]
  if (!BOOT.readOnly)
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          onclick: () => {
            dlg.el.close()
            openAsk({ task: 'menubar', context: { version: BOOT.version } })
          },
        },
        icon('bot'),
        t('mb.askAi'),
      ),
    )
  swapKids(dlg.el, dialogFrame(t('mb.settings'), null, body, foot))
  if (hk.recording) focusRecorder()
}

// The shortcut as a choice, not a recording (spec §3.31): a few checked combinations that work, Off, and Custom…,
// which opens the recorder. A browser never sees keys another app holds, so recording stays the exception.
const HOTKEY_PRESETS = ['opt+x', 'opt+z', 'opt+cmd+s', 'ctrl+opt+s']
const HOTKEY_SIGNS = { ctrl: '⌃', opt: '⌥', shift: '⇧', cmd: '⌘' }
function hotkeyLabel(keys) {
  const parts = keys.split('+')
  const key = parts.pop()
  return parts.map((p) => HOTKEY_SIGNS[p] || '').join('') + key.toUpperCase()
}
function hotkeyPicker(v) {
  const now = hk.custom ? 'custom' : v.enabled ? v.keys : 'off'
  if (BOOT.readOnly) return h('span', { class: 'chip chip-sm' }, v.enabled ? v.label : t('hk.unset'))
  const opts = HOTKEY_PRESETS.map((k) => [
    k,
    hotkeyLabel(k) + (k === HOTKEY_PRESETS[0] ? t('hk.isDefault') : ''),
  ])
  if (v.enabled && HOTKEY_PRESETS.indexOf(v.keys) < 0) opts.unshift([v.keys, v.label])
  opts.push(['off', t('hk.offOption')], ['custom', t('hk.custom')])
  return selectMenu(
    {
      class: 'hk-select',
      'data-key': 'hk-select',
      'aria-label': t('hk.label'),
      disabled: hk.busy,
      onchange: (e) => {
        const val = e.target.value
        hk.error = ''
        if (val === 'custom') {
          hk.custom = true
          hk.recording = true
          hk.live = ''
          refreshHotkey()
          return
        }
        hk.custom = false
        saveHotkey(val)
      },
    },
    opts.map(([val, text]) => h('option', { value: val, selected: val === now }, text)),
  )
}

// The shortcut recorder (spec §3.31), one field as in macOS Keyboard Shortcuts and KeyboardShortcuts: click it and
// press the keys, saved at once; Esc cancels, Delete or its ✕ turns the shortcut off (with Undo). Nothing else
// appears around it while recording; a refusal is one red line, gone at the next key.
// undo: the shortcut before it was turned off, offered in the row itself (a toast is out of reach behind the modal).
// mods: modifiers were held while recording and no letter came yet (see recordUp).
// custom: the picker's Custom… is open, showing the recorder below it.
const hk = { recording: false, busy: false, error: '', live: '', undo: '', mods: false, custom: false }
function hotkeyField(v) {
  const shown = hk.recording ? hk.live || t('hk.recording') : v.enabled ? v.label : t('hk.unset')
  if (BOOT.readOnly) return h('span', { class: 'chip chip-sm' }, shown)
  const field = h(
    'button',
    {
      class:
        'hk-rec' +
        (hk.recording ? ' recording' : '') +
        (v.registered === false && !hk.recording ? ' taken' : '') +
        (!v.enabled && !hk.recording ? ' unset' : ''),
      type: 'button',
      'aria-label': t('hk.label') + colon() + shown,
      'aria-pressed': String(hk.recording),
      disabled: hk.busy,
      onclick: () => {
        if (!hk.recording) {
          hk.recording = true
          hk.error = ''
          hk.live = ''
          refreshHotkey()
        }
      },
      onkeydown: recordKey,
      onkeyup: recordUp,
      onblur: () => {
        if (hk.recording)
          setTimeout(() => {
            if (hk.recording && !document.querySelector('.hk-rec:focus')) stopRecording()
          }, 150)
      },
    },
    shown,
  )
  const cancel = h(
    'button',
    {
      class: 'link-btn small',
      type: 'button',
      onclick: () => {
        hk.custom = false
        stopRecording()
      },
    },
    t('btn.cancel'),
  )
  return h('div', { class: 'hk-field' }, field, cancel)
}
function refreshHotkey() {
  if (dlg.kind === 'mbset' && dlg.el && dlg.el.open) renderMenubarSettings()
}
function focusRecorder() {
  const b = document.querySelector('.hk-rec')
  if (b instanceof HTMLElement) b.focus()
}
function stopRecording() {
  hk.recording = false
  hk.live = ''
  hk.error = ''
  refreshHotkey()
  focusRecorder()
}
// The modifiers held now, as macOS writes them, while the letter is still to come.
function hotkeyLive(e) {
  return (e.ctrlKey ? '⌃' : '') + (e.altKey ? '⌥' : '') + (e.shiftKey ? '⇧' : '') + (e.metaKey ? '⌘' : '')
}
function recordKey(e) {
  if (!hk.recording) return
  const mods = e.ctrlKey || e.altKey || e.shiftKey || e.metaKey
  // Tab is how a keyboard user leaves: recording stops and focus moves on as usual.
  if (e.key === 'Tab' && !mods) {
    hk.recording = false
    hk.live = ''
    hk.error = ''
    refreshHotkey()
    return
  }
  e.preventDefault()
  // Esc stops recording only; the next Esc closes the dialog.
  e.stopPropagation()
  if (e.key === 'Escape' && !mods) {
    hk.custom = false
    return stopRecording()
  }
  if ((e.key === 'Backspace' || e.key === 'Delete') && !mods) return saveHotkey('off')
  hk.error = ''
  const keys = hotkeyFromKey(e)
  // An arrow, an F-key or Space: say at once that only a letter or digit works, rather than seem not to react.
  if (!keys && hotkeyPressKind(e.code) === 'unsupported') {
    hk.error = t('hk.err.key')
    hk.live = ''
    hk.mods = false
    refreshHotkey()
    return
  }
  if (!keys) {
    hk.live = hotkeyLive(e)
    hk.mods = Boolean(hk.live)
    refreshHotkey()
    return
  }
  hk.mods = false
  saveHotkey(keys)
}
// The modifiers came up and no letter reached the page: either none was pressed, or macOS handed the keys to the
// app that holds them as its own shortcut (sideby's own included) before the browser saw them. Say both.
function recordUp(e) {
  if (!hk.recording) return
  hk.live = hotkeyLive(e)
  if (hk.mods && !hk.live) {
    hk.mods = false
    hk.error = t('hk.err.noKey')
  }
  refreshHotkey()
}
async function saveHotkey(keys) {
  const before = li.menubar.status?.hotkey
  hk.busy = true
  hk.error = ''
  refreshHotkey()
  try {
    const r = await api('/api/menubar/hotkey', { keys })
    hk.recording = false
    hk.custom = false
    hk.live = ''
    if (li.menubar.status) li.menubar.status = { ...li.menubar.status, hotkey: r.hotkey }
    // Off is one click with no question, so the row offers to undo it until something else changes.
    hk.undo = r.changed && !r.hotkey.enabled && before?.enabled ? before.keys : ''
    if (r.changed && r.hotkey.enabled) toast(t('hk.saved', { key: r.hotkey.label }))
  } catch (e) {
    const own = 'hk.err.' + (e.code || '')
    hk.error = Object.hasOwn(MESSAGES.en, own) ? t(own) : e.message
    hk.live = ''
  }
  hk.busy = false
  refreshHotkey()
  refreshSettings()
  if (hk.recording) focusRecorder()
}

const mbSort = { busy: false }
async function saveMenubarSort(sort) {
  mbSort.busy = true
  refreshHotkey()
  try {
    const r = await api('/api/menubar/sort', { sort })
    if (li.menubar.status) li.menubar.status = { ...li.menubar.status, sort: r.sort }
    if (r.changed) toast(t('mbs.saved', { order: t('mbs.' + r.sort) }))
  } catch (e) {
    toast(e.message, { kind: 'fail' })
  }
  mbSort.busy = false
  refreshHotkey()
}

async function autostartAsk(on, k) {
  if (menu.kind === 'settings') closeMenu()
  liKind = k
  const st = li[k]
  st.want = on
  st.plan = null
  st.planError = null
  st.planning = true
  showDialog('autostart')
  renderAutostart()
  try {
    st.plan = (await api('/api/' + k, { on })).plan
  } catch (e) {
    st.planError = e
  }
  st.planning = false
  if (dlg.kind === 'autostart' && liKind === k) renderAutostart()
}
function renderAutostart() {
  const k = liKind
  const st = li[k]
  const p = st.plan
  const on = st.want
  const body = []
  if (st.planning) body.push(h('p', { class: 'muted' }, spinner(), ' ', lt(k, 'planning')))
  else if (st.planError) body.push(errorNote(st.planError, () => autostartAsk(on, k)))
  else if (p?.blocked) {
    const own = 'as.block.' + p.blocked.code
    body.push(
      h('p', { class: 'note note-fail' }, Object.hasOwn(MESSAGES.en, own) ? t(own) : p.blocked.message),
    )
    if (['npx-cache', 'temp-dir', 'unsafe-path'].includes(p.blocked.code))
      body.push(codeCopy('npm i -g sideby'))
    if (p.blocked.code === 'foreign') body.push(codeCopy(p.path))
  } else if (p && !p.changed) body.push(h('p', null, lt(k, on ? 'alreadyOn' : 'alreadyOff')))
  else if (p && on && p.restartOnly) body.push(h('p', null, lt(k, 'restartBody')))
  // What happens, in one sentence; the file and the command it runs sit behind Details, for whoever wants them.
  else if (p && on) {
    body.push(h('p', null, lt(k, 'noWindow')))
    body.push(
      h(
        'details',
        { class: 'as-details' },
        h('summary', null, t('as.details')),
        h('p', null, lt(k, 'writes')),
        h('code', { class: 'as-code' }, p.path),
        h('p', null, lt(k, 'runs')),
        h('code', { class: 'as-code' }, (p.programArguments || []).join(' ')),
      ),
    )
  } else if (p) {
    body.push(h('p', null, lt(k, 'offNote')))
    body.push(
      h(
        'details',
        { class: 'as-details' },
        h('summary', null, t('as.details')),
        h('p', null, lt(k, 'removes')),
        h('code', { class: 'as-code' }, p.path),
      ),
    )
  }
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: st.busy, onclick: () => dlg.el.close() },
      t(p?.changed && !p.blocked ? 'btn.cancel' : 'btn.close'),
    ),
  ]
  if (p?.changed && !p.blocked)
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          disabled: st.busy,
          'aria-busy': st.busy ? 'true' : null,
          onclick: autostartApply,
        },
        st.busy ? spinner() : null,
        lt(k, p.restartOnly ? 'restart' : on ? 'turnOn' : 'turnOff'),
      ),
    )
  setKids(
    dlg.el,
    dialogFrame(lt(k, p?.restartOnly ? 'restartTitle' : on ? 'onTitle' : 'offTitle'), null, body, foot),
  )
}
async function autostartApply() {
  const k = liKind
  const st = li[k]
  const on = st.want
  st.busy = true
  dlg.busy = true
  renderAutostart()
  let r = null
  try {
    r = await api('/api/' + k, { on, confirm: true, programArguments: st.plan.programArguments || [] })
  } catch (e) {
    st.planError = e
  }
  st.busy = false
  dlg.busy = false
  if (r?.applied) {
    const restarted = st.plan?.restartOnly
    st.status = r.status
    if (dlg.kind === 'autostart') dlg.el.close()
    if (restarted)
      toast(lt(k, r.loaded ? 'doneRestart' : 'restartFailed'), r.loaded ? undefined : { kind: 'fail' })
    else toast(lt(k, on ? 'doneOn' : 'doneOff') + (on && !r.loaded ? ' ' + lt(k, 'nextLogin') : ''))
    refreshSettings()
    if (k === 'menubar') renderAll()
    return
  }
  if (r) {
    st.plan = r.plan
    if (r.changedSince) toast(lt(k, 'changedSince'))
  }
  if (dlg.kind === 'autostart') renderAutostart()
}
function setLang(v) {
  if (LANG_FIXED || v === lang) return
  if (CFG) {
    cfgPanel.language = v
    saveCfg({ language: v })
  } else {
    prefs.lang = v
    savePrefs()
  }
  showLang(v)
}
// Writes config panel.* (spec §3.29). A failure says so; the next state read then shows what config holds.
async function saveCfg(patch, quiet = undefined) {
  cfgSaving++
  try {
    await api('/api/panel/settings', patch)
    return true
  } catch (e) {
    if (!quiet) toast(t('set.saveFailed', { msg: e.message }), { kind: 'fail' })
    return false
  } finally {
    cfgSaving--
  }
}
// A theme or language changed elsewhere (the CLI, an AI assistant) shows at the next state read.
function adoptPanel(next) {
  if (!CFG || cfgSaving) return
  next = next || {}
  if ((next.colorTheme || 'default') !== themeChosen) refreshThemeCss()
  if (next.theme === cfgPanel.theme && next.language === cfgPanel.language) return
  cfgPanel = Object.assign({}, next)
  applyTheme()
  const l = panelLang(BOOT.lang, viewPrefs().language, navigator.language)
  if (l !== lang) showLang(l)
  else refreshSettings()
}
function showLang(v) {
  lang = v
  renderStatic()
  buildToolbar()
  renderAll()
  if (dlg.kind === 'create' && nf && !nf.creating) renderCreate()
  else if (dlg.kind === 'setup' && qs) renderSetup()
  else if (dlg.kind === 'tune' && tuneState) renderTune()
  else if (dlg.kind === 'model' && md) {
    md.form = null
    renderModel()
  } else if (dlg.kind === 'alias' && al) renderAlias()
  else if (dlg.kind === 'browser') renderBrowser()
  else if (dlg.kind === 'reset' && rs) renderReset()
  else if (dlg.kind === 'update' && up) renderUpdate()
  else if (dlg.kind === 'rc') renderRc()
  else if (dlg.kind === 'advisor') renderAdvisor()
  else if (dlg.kind === 'inbound') renderInbound()
  else if (dlg.kind === 'ask' && ak) {
    if (ak.els.text) ak.text = ak.els.text.value
    renderAsk()
  } else if (dlg.kind === 'key' && ky && ky.step !== 'enter') renderKey()
  else if (dlg.kind === 'terminal' && tm) renderTerminals()
  else if (dlg.kind === 'theme' && th) renderThemes()
  else if (dlg.kind === 'autostart') renderAutostart()
  else if (dlg.kind === 'mbset') renderMenubarSettings()
  else if (dlg.kind === 'pick' && pk) renderPick()
  else if (dlg.kind === 'fargs' && fa) renderFamilyArgs()
  else if (dlg.kind === 'send' && sd) renderSend()
}
function setTheme(v) {
  if (CFG) {
    cfgPanel.theme = v
    saveCfg({ theme: v })
  } else {
    prefs.theme = v
    savePrefs()
  }
  applyTheme()
  refreshSettings()
}
// The sideby Agent Skill: what to say to an AI assistant instead of clicking, and how to install it when needed.
function skillInstalled() {
  const u = S.state?.update
  return Boolean(u?.skillUpdate?.installed?.length)
}
// Example phrases: a click puts one in the Let AI do it box (spec §3.28).
const AI_ASKS = [
  'ai.ask.quota',
  'ai.ask.reset',
  'ai.ask.pick',
  'ai.ask.new',
  'ai.ask.api',
  'ai.ask.pin',
  'ai.ask.hide',
  'ai.ask.relogin',
  'ai.ask.expired',
  'ai.ask.fix',
  'ai.ask.next',
  'ai.ask.handoff',
  'ai.ask.handoffRules',
  'ai.ask.session',
  'ai.ask.byProject',
  'ai.ask.restart',
  'ai.ask.history',
  'ai.ask.side',
  'ai.ask.sideTake',
  'ai.ask.send',
  'ai.ask.inbound',
  'ai.ask.menubar',
  'ai.ask.rc',
  'ai.ask.advisor',
  'ai.ask.trust',
  'ai.ask.speed',
  'ai.ask.memory',
  'ai.ask.merge',
  'ai.ask.skillsAdvice',
  'ai.ask.skillsManual',
  'ai.ask.skillsUntried',
  'ai.ask.network',
  'ai.ask.unattended',
  'ai.ask.pending',
  'ai.ask.urgent',
  'ai.ask.progress',
  'ai.ask.theme',
  'ai.ask.find',
  'ai.ask.commands',
  'ai.ask.tool',
]
// Network Guard (spec §3.35): one dialog with the switch, the allowed countries and the newest result per address.
// Countries are never ticked for the user, the current one included: a wrong network would allow itself.
const NET_COMMON = ['US', 'JP', 'SG', 'GB', 'DE', 'FR', 'NL', 'CA', 'AU', 'KR', 'TW', 'HK']
let net = null
function netState() {
  return S.state?.network
}
// A settings file sideby cannot use stops sessions too (ADR-0099), so it shows where a wrong exit would.
function netProblem() {
  const n = netState()
  if (n?.problem && !n.ci) return { status: 'settings' }
  return n?.active ? n.targets.find((x) => x.status === 'blocked' || x.status === 'unknown') || null : null
}
function netSettingsText(n) {
  return t(n.problem.state === 'newer' ? 'net.problemNewer' : 'net.problemUnreadable', {
    file: n.file,
    why: n.problem.reason,
  })
}
function netCountry(code) {
  const name = t('net.cty.' + code)
  if (name === 'net.cty.' + code) return code
  return lang === 'zh' ? name + '（' + code + '）' : name + ' (' + code + ')'
}
// "A, B or C" in English, "A、B、C" in Chinese.
function netList(items) {
  if (items.length < 2) return items.join('')
  return items.slice(0, -1).join(t('net.listSep')) + t('net.listLast') + items[items.length - 1]
}
function openNet() {
  const n = netState()
  if (!n) return
  net = {
    guard: n.guard,
    allow: [...n.allow],
    allowIp: [...(n.allowIp || [])],
    checking: false,
    diagnosing: false,
    diagnosis: null,
    exits: null,
    exitsLoading: false,
  }
  showDialog('net')
  renderNet()
  // Opening it answers "where am I now" at once, unless a result is fresh.
  if (!n.targets.some((x) => x.checkedAt && Date.now() - Date.parse(x.checkedAt) < 60000)) netCheck()
  netExits()
}
// ADR-0099 amendment: the current exit address in clear, asked when the dialog opens, kept in the dialog only.
async function netExits() {
  const mine = net
  if (!mine) return
  mine.exitsLoading = true
  if (dlg.kind === 'net') renderNet()
  try {
    const r = await api('/api/network/ip', {})
    if (net !== mine) return
    mine.exits = r.exits
  } catch (e) {
    if (net !== mine) return
    toast(t('net.checkFailed', { msg: e.message }), { kind: 'fail' })
  }
  mine.exitsLoading = false
  if (dlg.kind === 'net') renderNet()
}
async function netCheck() {
  if (!net) net = { guard: false, allow: [], checking: false }
  net.checking = true
  if (dlg.kind === 'net') renderNet()
  renderBanners()
  try {
    S.state.network = await api('/api/network/check', {})
  } catch (e) {
    toast(t('net.checkFailed', { msg: e.message }), { kind: 'fail' })
  }
  net.checking = false
  if (dlg.kind === 'net') renderNet()
  renderBanners()
}
async function netDiagnose() {
  const mine = net
  if (!mine) return
  mine.diagnosing = true
  if (dlg.kind === 'net') renderNet()
  try {
    const diagnosis = await api('/api/network/diagnose', {})
    if (net !== mine) return
    mine.diagnosis = diagnosis
  } catch (e) {
    if (net !== mine) return
    toast(t('net.checkFailed', { msg: e.message }), { kind: 'fail' })
  }
  mine.diagnosing = false
  if (dlg.kind === 'net') renderNet()
}
// Every change in the dialog applies at once, like a system setting, and its toast carries the undo. Changes are
// saved one after another in the order clicked; a failed one puts the dialog back to what the config holds.
let netSaving = Promise.resolve()
function netApply(next, opts = undefined) {
  opts = opts || {}
  const prev = { guard: net.guard, allow: [...net.allow] }
  net.guard = next.guard
  net.allow = [...next.allow]
  renderNet()
  netSaving = netSaving.then(async () => {
    try {
      await api('/api/network/settings', { guard: next.guard, allow: next.allow, confirm: true })
      await load({ silent: true })
      const text = opts.undone
        ? t('net.undone')
        : next.guard !== prev.guard
          ? t(next.guard ? 'net.savedOn' : 'net.savedOff')
          : t('net.savedAllow', {
              list: next.allow.length ? netList(next.allow.map(netCountry)) : t('net.none'),
            })
      toast(
        text,
        opts.undone
          ? { key: 'net' }
          : {
              key: 'net',
              action: { label: t('toast.undo'), run: () => netApply(prev, { undone: true }) },
              duration: 10000,
            },
      )
    } catch (e) {
      toast(e.message, { kind: 'fail' })
      const n = netState()
      if (n && net) {
        net.guard = n.guard
        net.allow = [...n.allow]
      }
    }
    if (dlg.kind === 'net') renderNet()
  })
}
// ADR-0099 amendment: the allowed exit addresses change at once, in click order, shown before the write. Each write
// says what to add or take out (or to add the current address) and the server merges it into the file as it is now,
// so an address removed elsewhere since the dialog opened never comes back; undo reverses only what that write did.
let netIpPending = 0
function netIpApply(change, opts = undefined) {
  opts = opts || {}
  const body = change.lock
    ? { allowIpLock: true }
    : change.add
      ? { allowIpAdd: change.add }
      : { allowIpRemove: change.remove }
  const adding = change.lock ? netCurrentIps() : change.add || []
  net.allowIp = change.remove
    ? net.allowIp.filter((x) => !change.remove.includes(x))
    : [...net.allowIp, ...adding.filter((x) => !net.allowIp.includes(x))]
  netIpPending++
  renderNet()
  netSaving = netSaving.then(async () => {
    try {
      const r = await api('/api/network/settings', Object.assign({ confirm: true }, body))
      await load({ silent: true })
      if (r.exits && net) net.exits = r.exits
      const added = r.after.allowIp.filter((x) => !r.before.allowIp.includes(x))
      const removed = r.before.allowIp.filter((x) => !r.after.allowIp.includes(x))
      const undo = added.length ? { remove: added } : removed.length ? { add: removed } : null
      const text = opts.undone
        ? t('net.undone')
        : r.after.allowIp.length
          ? t('net.savedIp', { n: r.after.allowIp.length })
          : t('net.savedIpNone')
      toast(
        text,
        opts.undone || !undo
          ? { key: 'net' }
          : {
              key: 'net',
              action: { label: t('toast.undo'), run: () => netIpApply(undo, { undone: true }) },
              duration: 10000,
            },
      )
      if (opts.done) opts.done()
    } catch (e) {
      toast(e.message, { kind: 'fail' })
    }
    const n = netState()
    if (--netIpPending === 0 && n && net) net.allowIp = [...(n.allowIp || [])]
    if (dlg.kind === 'net') renderNet()
  })
}
function netCurrentIps() {
  return net?.exits ? [...new Set(net.exits.map((x) => x.ip).filter(Boolean))] : []
}
// A typo is caught here, before it shows as a chip; the server still decides (and spells IPv6 its one way).
function netLooksLikeIp(v) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v)
  if (m) return m.slice(1).every((x) => Number(x) <= 255)
  return v.includes(':') && /^[0-9a-fA-F:.]+$/.test(v)
}
function netIpAdd(e) {
  e.preventDefault()
  const input = e.currentTarget.elements.ip
  const v = input.value.trim()
  if (!v) return
  if (!netLooksLikeIp(v)) {
    toast(t('net.ipBad', { ip: v }), { kind: 'fail' })
    return
  }
  if (net.allowIp.includes(v)) {
    input.value = ''
    return
  }
  netIpApply(
    { add: [v] },
    {
      done: () => {
        input.value = ''
      },
    },
  )
}
function netIpRows() {
  const ips = net.allowIp
  const current = netCurrentIps()
  const missing = current.filter((ip) => !ips.includes(ip))
  const chips = h(
    'div',
    { class: 'net-countries', role: 'group', 'aria-label': t('net.ip'), 'data-patch': '' },
    ips.length
      ? ips.map((ip) =>
          h(
            'button',
            {
              class: 'net-cty mono',
              type: 'button',
              'data-key': 'net-ip-' + ip,
              disabled: BOOT.readOnly,
              'aria-label': t('net.ipRemove', { ip }),
              title: t('net.ipRemove', { ip }),
              onclick: () => netIpApply({ remove: [ip] }),
            },
            ip,
            current.includes(ip) ? h('span', { class: 'chip chip-sm' }, t('net.current')) : null,
            icon('x'),
          ),
        )
      : [h('span', { class: 'small muted' }, t('net.ipNone'))],
  )
  const now = net.exits
    ? net.exits
        .map(
          (x) =>
            new URL(x.url).hostname +
            ': ' +
            (x.ip || t('net.unknown') + (x.error ? ' (' + x.error + ')' : '')),
        )
        .join(' · ')
    : net.exitsLoading
      ? t('net.ipAsking')
      : t('net.ipNotAsked')
  return [
    h('div', { class: 'set-label' }, t('net.ip')),
    h('p', { class: 'small muted' }, t('net.ipHint')),
    chips,
    h(
      'div',
      { class: 'set-row' },
      h('span', { class: 'set-label' }, t('net.ipNow')),
      h(
        'div',
        { class: 'row-actions' },
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            'data-key': 'net-ip-refresh',
            disabled: net.exitsLoading,
            'aria-busy': net.exitsLoading ? 'true' : null,
            onclick: netExits,
          },
          net.exitsLoading ? spinner() : icon('refresh'),
          t('net.recheck'),
        ),
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            'data-key': 'net-ip-lock',
            disabled: BOOT.readOnly || !missing.length,
            onclick: () => netIpApply({ lock: true }),
          },
          icon('plus'),
          t('net.ipLock'),
        ),
      ),
    ),
    h('p', { class: 'small muted mono', 'data-key': 'net-ip-now' }, now),
    h(
      'form',
      { class: 'row-actions', 'data-key': 'net-ip-form', novalidate: true, onsubmit: netIpAdd },
      h('input', {
        name: 'ip',
        type: 'text',
        class: 'mono',
        css: { flex: '1 1 12rem', width: 'auto', 'min-width': '0' },
        autocomplete: 'off',
        autocapitalize: 'none',
        spellcheck: 'false',
        maxlength: '45',
        placeholder: t('net.ipPlaceholder'),
        'aria-label': t('net.ipAddLabel'),
        disabled: BOOT.readOnly,
      }),
      h(
        'button',
        { class: 'btn btn-sm', type: 'submit', disabled: BOOT.readOnly },
        icon('plus'),
        t('net.ipAdd'),
      ),
    ),
  ]
}
function renderNet() {
  const n = netState()
  if (!n || !net) return
  const here = new Set(n.targets.map((x) => x.loc).filter(Boolean))
  const list = [...new Set([...NET_COMMON, ...net.allow, ...here])]
  const toggle = (c) =>
    netApply({
      guard: net.guard,
      allow: net.allow.includes(c) ? net.allow.filter((x) => x !== c) : [...net.allow, c],
    })
  // While it is on, the last country stays: taking it away would leave nothing allowed.
  const lastOne = (c) => net.guard && net.allow.length === 1 && net.allow[0] === c
  const sw = h(
    'div',
    { class: 'set-row', 'data-patch': '' },
    h('span', { class: 'set-label' }, t('net.switch')),
    h(
      'div',
      { class: 'seg', role: 'group', 'aria-label': t('net.switch'), 'data-patch': '' },
      [
        [true, t('ah.on')],
        [false, t('ah.off')],
      ].map(([v, text]) =>
        h(
          'button',
          {
            class: 'seg-btn',
            type: 'button',
            'data-key': 'net-sw-' + v,
            disabled: BOOT.readOnly || (v && !net.allow.length),
            'aria-pressed': String(net.guard === v),
            onclick: () => {
              if (net.guard !== v) netApply({ guard: v, allow: net.allow })
            },
          },
          text,
        ),
      ),
    ),
  )
  const countries = h(
    'div',
    { class: 'net-countries', role: 'group', 'aria-label': t('net.allow'), 'data-patch': '' },
    list.map((c) =>
      h(
        'button',
        {
          class: 'net-cty',
          type: 'button',
          'data-key': 'net-cty-' + c,
          disabled: BOOT.readOnly || lastOne(c),
          title: lastOne(c) ? t('net.keepOne') : null,
          'aria-pressed': String(net.allow.includes(c)),
          onclick: () => toggle(c),
        },
        netCountry(c),
        here.has(c) ? h('span', { class: 'chip chip-sm' }, t('net.current')) : null,
      ),
    ),
  )
  const status = (x) =>
    x.status === 'ok'
      ? ['chip-ok', t('net.ok')]
      : x.status === 'blocked'
        ? ['chip-fail', t('net.blocked')]
        : x.status === 'unknown'
          ? ['chip-fail', t('net.unknown')]
          : ['', t('net.notChecked')]
  const rows = n.targets.map((x) => {
    const [cls, label] = n.allow.length || x.status === 'not-checked' ? status(x) : ['', t('net.seen')]
    return h(
      'li',
      { class: 'rc-row', 'data-key': 'net-row-' + x.url },
      h(
        'div',
        null,
        h('code', null, new URL(x.url).hostname),
        ' ',
        x.loc ? h('b', null, netCountry(x.loc)) : null,
        ' ',
        h('span', { class: 'chip chip-sm ' + cls }, label),
      ),
      h(
        'div',
        { class: 'muted small' },
        [
          x.checkedAt ? t('net.checked', { when: ago(x.checkedAt) }) : null,
          x.blockedByIp ? t('net.ipBlocked') : null,
          x.error || null,
          x.accounts.join(', '),
        ]
          .filter(Boolean)
          .join(' · '),
      ),
      x.ipChanged ? h('div', { class: 'muted small' }, t('net.ipChanged')) : null,
    )
  })
  const skipped = n.accounts.filter(
    (a) => a.skip === 'third-party' || a.skip === 'at-launch' || a.skip === 'api',
  )
  const diagnosis = net.diagnosis
  const diagnosisRows = diagnosis
    ? diagnosis.targets.map((x) => {
        const listener = x.listener
        return h(
          'li',
          { class: 'rc-row', 'data-key': 'net-diagnosis-' + x.url },
          h(
            'div',
            null,
            h('code', null, new URL(x.url).hostname),
            ' ',
            h('b', null, t('net.diagnoseRoute', { proxy: x.proxy })),
          ),
          h(
            'div',
            { class: 'muted small' },
            listener
              ? t(listener.reachable ? 'net.diagnoseListenerUp' : 'net.diagnoseListenerDown', {
                  host: listener.host,
                  port: listener.port,
                  error: listener.error || 'failed',
                })
              : t(x.guardSupport === 'direct' ? 'net.diagnoseDirect' : 'net.diagnoseNoLocalProbe'),
          ),
          h(
            'div',
            { class: 'muted small' },
            [
              x.guard.status,
              x.guard.loc || null,
              x.guard.checkedAt ? t('net.checked', { when: ago(x.guard.checkedAt) }) : t('net.notChecked'),
              x.guard.error || null,
            ]
              .filter(Boolean)
              .join(' · '),
          ),
          x.guardSupport === 'unsupported'
            ? h('div', { class: 'small warn' }, t('net.diagnoseUnsupported'))
            : null,
          x.guardSupport === 'invalid' ? h('div', { class: 'small warn' }, t('net.diagnoseInvalid')) : null,
        )
      })
    : []
  const body = [
    n.problem ? h('p', { class: 'small warn', 'data-enter': 'net-problem' }, netSettingsText(n)) : null,
    h('p', { class: 'small' }, t('net.explain')),
    h(
      'div',
      { class: 'row-actions' },
      h(
        'button',
        { class: 'btn btn-sm', type: 'button', 'data-key': 'net-ask', onclick: askNetwork },
        icon('bot'),
        t('ask.title.network'),
      ),
    ),
    sw,
    h('div', { class: 'set-label' }, t('net.allow')),
    countries,
    !net.allow.length ? h('p', { class: 'small muted', 'data-enter': 'net-pick' }, t('net.pickFirst')) : null,
    netIpRows(),
    h(
      'div',
      { class: 'set-row' },
      h('span', { class: 'set-label' }, t('net.now')),
      h(
        'button',
        {
          class: 'btn btn-sm',
          type: 'button',
          'data-key': 'net-check',
          disabled: net.checking,
          'aria-busy': net.checking ? 'true' : null,
          onclick: netCheck,
        },
        net.checking ? spinner() : icon('refresh'),
        t('net.recheck'),
      ),
    ),
    rows.length
      ? h('ul', { class: 'rc-list', 'data-patch': '' }, rows)
      : h('p', { class: 'small muted' }, t('net.noTargets')),
    h(
      'div',
      { class: 'set-row' },
      h('span', { class: 'set-label' }, t('net.diagnose')),
      h(
        'div',
        { class: 'row-actions' },
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            'data-key': 'net-diagnose',
            disabled: net.diagnosing,
            'aria-busy': net.diagnosing ? 'true' : null,
            onclick: netDiagnose,
          },
          net.diagnosing ? spinner() : icon('refresh'),
          t(diagnosis ? 'net.diagnoseRefresh' : 'net.diagnose'),
        ),
        diagnosis
          ? h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                'data-key': 'net-diagnose-ask',
                onclick: askNetworkDiagnose,
              },
              icon('bot'),
              t('ask.title.network-diagnose'),
            )
          : null,
      ),
    ),
    h('p', { class: 'small muted' }, t('net.diagnoseOffline')),
    diagnosis
      ? h('p', { class: 'small muted' }, t('net.diagnoseChecked', { when: ago(diagnosis.checkedAt) }))
      : null,
    diagnosisRows.length ? h('ul', { class: 'rc-list', 'data-patch': '' }, diagnosisRows) : null,
    diagnosis ? h('p', { class: 'small muted' }, t('net.diagnoseTcpLimit')) : null,
    skipped.length
      ? h('p', { class: 'small muted' }, t('net.skipped', { refs: skipped.map((a) => a.ref).join(', ') }))
      : null,
    h('p', { class: 'small muted' }, t('net.notCovered')),
    BOOT.readOnly ? h('p', { class: 'small' }, t('rc.readOnlyBoth')) : null,
  ]
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', 'data-key': 'net-close', onclick: () => dlg.el.close() },
      t('btn.close'),
    ),
  ]
  const frame = dialogFrame(t('net.title'), null, body, foot)
  // Patched in place, so the state refreshing every few seconds redraws only what changed (a row's "checked … ago").
  frame[1].setAttribute('data-patch', '')
  patchEnter(dlg.el, frame)
}
// Let AI do it (spec §3.28): the AI asks which countries, shows the change and writes it after the user agrees.
function askNetwork() {
  const n = netState()
  if (!n) return
  openAsk({ task: 'network', context: { network: networkTaskFacts(n), version: BOOT.version } })
}
function askNetworkDiagnose() {
  if (!net?.diagnosis) return
  openAsk({
    task: 'network-diagnose',
    context: { networkDiagnose: networkDiagnoseTaskFacts(net.diagnosis), version: BOOT.version },
  })
}
// Where the problem shows: a banner on every page while the guard is on and the exit is wrong or unknown.
function netBanner() {
  const x = netProblem()
  if (!x) return null
  const n = netState()
  const text =
    x.status === 'settings'
      ? netSettingsText(n)
      : x.status === 'blocked' && x.blockedByIp
        ? t('net.bannerBlockedIp')
        : x.status === 'blocked'
          ? t('net.bannerBlocked', { cty: netCountry(x.loc), allow: netList(n.allow.map(netCountry)) })
          : t('net.bannerUnknown', { why: x.error || '' })
  return h(
    'div',
    { class: 'banner banner-warn', role: 'status', 'data-enter': 'net-banner' },
    h('div', null, h('b', null, t('net.bannerTitle') + (lang === 'zh' ? '' : ' ')), text),
    h(
      'div',
      { class: 'banner-actions' },
      h(
        'button',
        {
          class: 'btn btn-sm btn-primary',
          type: 'button',
          'data-key': 'net-banner-check',
          disabled: Boolean(net?.checking),
          'aria-busy': net?.checking ? 'true' : null,
          onclick: netCheck,
        },
        net?.checking ? spinner() : null,
        t('net.recheck'),
      ),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: openNet }, t('net.title')),
      h(
        'button',
        { class: 'btn btn-sm', type: 'button', onclick: askNetwork },
        icon('bot'),
        t('ask.title.network'),
      ),
    ),
  )
}
function openRc() {
  if (!S.state || !rcSummary()) return
  rc.target = null
  showDialog('rc')
  renderRc()
}
// One switch for every Claude settings file: moving it lists what changes, and only the confirmation writes.
function renderRc() {
  const groups = S.state.remoteControl || []
  const sum = rcSummary()
  const to = rc.target
  const todo = to ? remoteControlTodo(groups, to) : []
  const changing = new Set(todo.map((g) => g.file))
  const undo = groups.some((g) => g.undo)
  const pick = (v) => {
    rc.target = v === sum ? null : v
    renderRc()
  }
  const sw = h(
    'div',
    { class: 'set-row rc-switch' },
    h('span', null, t('rc.switch')),
    h(
      'div',
      { class: 'seg', role: 'group', 'aria-label': t('rc.switch') },
      ['on', 'off'].map((v) =>
        h(
          'button',
          {
            class: 'seg-btn',
            type: 'button',
            disabled: BOOT.readOnly || rc.busy,
            'aria-pressed': String((to || sum) === v),
            onclick: () => pick(v),
          },
          t('rc.state.' + v),
        ),
      ),
    ),
  )
  const fromOf = (g) => (g.state === 'on' ? 'true' : g.state === 'off' ? 'false' : null)
  const rows = groups.map((g) =>
    h(
      'li',
      { class: 'rc-row' },
      h(
        'div',
        null,
        h('code', null, g.file),
        ' ',
        h(
          'span',
          {
            class:
              'chip chip-sm ' +
              (g.state === 'on'
                ? 'chip-warn'
                : g.state === 'off'
                  ? 'chip-ok'
                  : g.state === 'blocked'
                    ? 'chip-fail'
                    : ''),
          },
          t('rc.state.' + g.state),
        ),
      ),
      h('div', { class: 'muted small' }, t('rc.usedBy', { refs: g.accounts.map(shortRef).join(', ') })),
      g.reason ? h('div', { class: 'muted small' }, g.why ? t('settings.why.' + g.why) : g.reason) : null,
      changing.has(g.file)
        ? h(
            'div',
            { class: 'small rc-change' },
            keyChange('remoteControlAtStartup', fromOf(g), to === 'on' ? 'true' : 'false'),
          )
        : null,
    ),
  )
  const body = [h('p', { class: 'small' }, t('rc.explain')), sw, h('ul', { class: 'rc-list' }, rows)]
  if (to === 'on') body.push(h('div', { class: 'note note-warn small' }, t('rc.onWarn')))
  else if (to === 'off') body.push(h('p', { class: 'small muted' }, t('rc.confirmNote')))
  else if (sum === 'off') body.push(h('p', { class: 'small muted' }, t('rc.allOff')))
  if (BOOT.readOnly) body.push(h('p', { class: 'small' }, t('rc.readOnlyBoth')))
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: rc.busy, onclick: () => (to ? pick(sum) : dlg.el.close()) },
      t(to ? 'btn.cancel' : 'btn.close'),
    ),
  ]
  if (!BOOT.readOnly && !to && undo)
    foot.push(
      h(
        'button',
        {
          class: 'btn',
          type: 'button',
          disabled: rc.busy,
          onclick: async () => {
            rc.busy = true
            renderRc()
            await remoteControlUndo()
            rc.busy = false
            if (dlg.kind === 'rc') renderRc()
          },
        },
        t('rc.undo'),
      ),
    )
  if (!BOOT.readOnly && to)
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          disabled: rc.busy || !todo.length,
          'aria-busy': rc.busy ? 'true' : null,
          onclick: () => setRemoteControl(to),
        },
        rc.busy ? spinner() : null,
        t(to === 'on' ? 'rc.confirmOn' : 'rc.confirm'),
      ),
    )
  setKids(dlg.el, dialogFrame(t('rc.dialogTitle'), null, body, foot))
}

// ---------- Advisor (spec §3.41, ADR-0074) ----------
// Claude Code's advisor: one choice for every Claude settings file. Picking a model lists each file that changes, from
// what to what, and that sideby will unlock /advisor at launch; only the confirmation writes, and its toast carries
// the undo. The unlock switch is sideby's own setting, so it writes at once, also with an undo.
// target: the choice waiting for its confirmation; null while nothing is chosen.
const adv = { busy: false, target: null }
const ADV_CHOICES = ['fable', 'opus', 'sonnet', 'off']
function advState() {
  return S.state?.advisor
}
function advSummary() {
  const a = advState()
  return a ? advisorSummary(a.groups) : null
}
function advName(v) {
  return t('adv.state.' + v)
}
function advLink(leave) {
  const sum = advSummary()
  // A settings file that turns experimental features off hides the advisor whatever it names, so the row says that.
  if (advState().groups.some((g) => g.betasOff))
    return setLink(leave, t('adv.button'), t('adv.state.betas'), 'chip-warn', openAdvisor, true)
  return setLink(
    leave,
    t('adv.button'),
    advName(sum),
    sum === 'off' || sum === 'mixed' ? '' : 'chip-ok',
    openAdvisor,
    true,
  )
}
function openAdvisor() {
  if (!advState()) return
  adv.target = null
  showDialog('advisor')
  // Empty first, so the first render draws the dialog at its size instead of growing rows in.
  setKids(dlg.el, [])
  renderAdvisor()
}
// What advisorModel holds, as keyChange shows it: null is "not set".
function advValue(g) {
  return g.state === 'off'
    ? null
    : g.state === 'other'
      ? g.model
        ? '"' + g.model + '"'
        : t('adv.otherValue')
      : '"' + g.state + '"'
}
// The server's own rule (core/advisor.ts), so the page offers exactly the change the server would make.
function advPlan(st, to) {
  return to ? advisorPending(st.groups, to, st) : { todo: [], unlocks: false, apiBetas: false }
}
function renderAdvisor() {
  const st = advState()
  if (!st) {
    if (dlg.el?.open) dlg.el.close()
    return
  }
  const groups = st.groups
  const sum = advisorSummary(groups)
  const to = adv.target
  const { todo, unlocks, apiBetas } = advPlan(st, to)
  const changing = new Set(todo.map((g) => g.file))
  // API accounts on a file that loses the variable: sideby gives it to them at launch instead.
  const apiRefs = to && to !== 'off' ? todo.filter((g) => g.betasOff).flatMap((g) => g.apiAccounts || []) : []
  const ro = BOOT.readOnly
  const pick = (v) => {
    adv.target = advisorPick(v, sum, advPlan(st, v))
    renderAdvisor()
  }
  const choose = h(
    'div',
    { class: 'set-row rc-switch' },
    h('span', null, t('adv.pick')),
    h(
      'div',
      { class: 'seg', role: 'group', 'aria-label': t('adv.pick') },
      ADV_CHOICES.map((v) =>
        h(
          'button',
          {
            class: 'seg-btn',
            type: 'button',
            'data-key': 'adv:' + v,
            disabled: ro || adv.busy,
            'aria-pressed': String((to || sum) === v),
            onclick: () => pick(v),
          },
          advName(v),
        ),
      ),
    ),
  )
  const chip = (g) =>
    g.state === 'blocked'
      ? 'chip-fail'
      : g.state === 'missing' || g.state === 'off' || g.state === 'other'
        ? ''
        : 'chip-ok'
  const rows = groups.map((g) =>
    h(
      'li',
      { class: 'rc-row', 'data-key': 'adv-row:' + g.file },
      h(
        'div',
        null,
        h('code', null, g.file),
        ' ',
        h(
          'span',
          { class: 'chip chip-sm ' + chip(g) },
          g.state === 'other' && g.model ? g.model : advName(g.state),
        ),
      ),
      h('div', { class: 'muted small' }, t('rc.usedBy', { refs: g.accounts.map(shortRef).join(', ') })),
      g.reason ? h('div', { class: 'muted small' }, g.why ? t('settings.why.' + g.why) : g.reason) : null,
      g.betasOff && g.apiAccounts
        ? h(
            'div',
            { class: 'muted small' },
            t('adv.apiUsedBy', { refs: g.apiAccounts.map(shortRef).join(', ') }),
          )
        : null,
      g.betasOff
        ? h(
            'div',
            { class: 'note note-warn small' },
            t('adv.betasWarn', { v: 'CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS' }),
          )
        : null,
      changing.has(g.file) && g.state !== to
        ? h(
            'div',
            { class: 'small rc-change', 'data-enter': 'adv-change:' + to + ':' + g.file },
            keyChange('advisorModel', advValue(g), to === 'off' ? null : '"' + to + '"'),
          )
        : null,
      changing.has(g.file) && to !== 'off' && g.betasOff
        ? h(
            'div',
            { class: 'small rc-change', 'data-enter': 'adv-betas:' + g.file },
            h(
              'span',
              { class: 'key-change' },
              h('code', null, 'env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS'),
              ' ',
              h('code', null, g.betasValue),
              ' → ',
              t('adv.removed'),
            ),
          )
        : null,
    ),
  )
  const body = [h('p', { class: 'small' }, t('adv.explain')), choose, h('ul', { class: 'rc-list' }, rows)]
  if (to && to !== 'off' && todo.some((g) => g.betasOff))
    body.push(h('div', { class: 'note note-warn small', 'data-enter': 'adv-betas-note' }, t('adv.betasNote')))
  if (apiRefs.length) {
    const refs = apiRefs.map(shortRef).join(', ')
    body.push(
      apiBetas
        ? h(
            'div',
            { class: 'note small', 'data-enter': 'adv-api-note' },
            t('adv.apiNote', { refs }),
            ' ',
            h('code', null, 'CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1'),
          )
        : h('div', { class: 'note small', 'data-enter': 'adv-api-already' }, t('adv.apiAlready', { refs })),
    )
  }
  if (to && (todo.length || unlocks)) {
    if (unlocks)
      body.push(
        h(
          'div',
          { class: 'note small', 'data-enter': 'adv-unlocks' },
          t('adv.unlockNote'),
          ' ',
          h('code', null, 'CLAUDE_CODE_ENABLE_EXPERIMENTAL_ADVISOR_TOOL=1'),
        ),
      )
    body.push(
      h(
        'p',
        { class: 'small muted', 'data-enter': 'adv-note:' + (to === 'off' ? 'off' : 'on') },
        t(to === 'off' ? 'adv.offNote' : 'adv.onNote'),
      ),
    )
  } else if (to) body.push(h('p', { class: 'small muted', 'data-enter': 'adv-nothing' }, t('adv.nothing')))
  // sideby's own switch: whether the sessions it starts get the variable that shows /advisor.
  body.push(
    h(
      'div',
      { class: 'set-row rc-switch adv-unlock' },
      h(
        'div',
        { class: 'set-text' },
        h('span', { class: 'set-label' }, t('adv.unlockSwitch')),
        h('span', { class: 'set-hint' }, t('adv.unlockHint')),
      ),
      h(
        'div',
        { class: 'seg', role: 'group', 'aria-label': t('adv.unlockSwitch') },
        [
          [true, t('ah.on')],
          [false, t('ah.off')],
        ].map(([v, text]) =>
          h(
            'button',
            {
              class: 'seg-btn',
              type: 'button',
              'data-key': 'adv-unlock:' + v,
              disabled: ro || adv.busy,
              'aria-pressed': String(st.unlock === v),
              onclick: () => {
                if (st.unlock !== v) setAdvisorUnlock(v)
              },
            },
            text,
          ),
        ),
      ),
    ),
  )
  // sideby's other setting here: whether API accounts get the variable at launch (config claude.apiBetasOff).
  // While the chosen change turns it on, the note above already says so; the current "no" would read as a contradiction.
  if ((st.apiBetasOff || groups.some((g) => g.apiAccounts)) && !apiBetas)
    body.push(
      h(
        'p',
        { class: 'small muted', 'data-enter': 'adv-api-state' },
        t(st.apiBetasOff ? 'adv.apiOn' : 'adv.apiOff', { v: 'CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS' }),
      ),
    )
  if (st.envOff) body.push(h('div', { class: 'note note-warn small' }, t('adv.envOff', { v: st.envOff })))
  body.push(h('p', { class: 'small muted' }, t('adv.unavailable')))
  if (ro) body.push(h('p', { class: 'small' }, t('adv.readOnly')))
  if (!askBridged(BOOT, window))
    body.push(
      h(
        'p',
        { class: 'small' },
        h(
          'button',
          {
            class: 'link-btn small',
            type: 'button',
            'data-key': 'adv-ask',
            onclick: () => openAsk({ text: t('ai.ask.advisor') }),
          },
          t('adv.ask'),
        ),
      ),
    )
  const foot = [
    h(
      'button',
      {
        class: 'btn',
        type: 'button',
        'data-key': 'adv-close',
        disabled: adv.busy,
        onclick: () => {
          if (!to) dlg.el.close()
          else {
            adv.target = null
            renderAdvisor()
          }
        },
      },
      t(to ? 'btn.cancel' : 'btn.close'),
    ),
  ]
  if (!ro && !to && groups.some((g) => g.undo))
    foot.push(
      h(
        'button',
        { class: 'btn', type: 'button', 'data-key': 'adv-undo', disabled: adv.busy, onclick: advisorUndo },
        t('adv.undo'),
      ),
    )
  if (!ro && to)
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          'data-key': 'adv-confirm',
          disabled: adv.busy || !(todo.length || unlocks),
          'aria-busy': adv.busy ? 'true' : null,
          onclick: () => setAdvisorModel(to),
        },
        adv.busy ? spinner() : null,
        to === 'off' ? t('adv.confirmOff') : t('adv.confirmUse', { m: advName(to) }),
      ),
    )
  patchEnter(dlg.el, dialogFrame(t('adv.title'), null, body, foot))
}
function advBusy(v) {
  adv.busy = v
  if (dlg.kind === 'advisor') renderAdvisor()
}
async function setAdvisorModel(to) {
  const st = advState()
  if (!st) return
  const groups = advPlan(st, to).todo
  const files = groups.map((g) => g.file)
  advBusy(true)
  try {
    // The groups as shown, so the server refuses when a file now holds something the preview did not show.
    const r = await api('/api/advisor/set', { confirm: true, to, files, groups })
    if (r.changedSince) toast(t('as.changedSince'), { kind: 'fail' })
    else if (r.ok) {
      // Show the new state now; the reload that follows confirms it.
      const changed = new Set(files)
      // A model also removed the variable that turned experimental features off; off leaves it.
      const base = (g) =>
        g.apiAccounts
          ? { file: g.file, accounts: g.accounts, apiAccounts: g.apiAccounts }
          : { file: g.file, accounts: g.accounts }
      const after = (g) =>
        to === 'off' && g.betasOff
          ? { ...base(g), state: to, betasOff: true, betasValue: g.betasValue, undo: true }
          : { ...base(g), state: to, undo: true }
      S.state.advisor = {
        ...st,
        unlock: st.unlock || Boolean(r.unlocked),
        apiBetasOff: st.apiBetasOff || r.apiBetas === true,
        groups: st.groups.map((g) => (changed.has(g.file) ? after(g) : g)),
      }
      adv.target = null
      toast(to === 'off' ? t('adv.doneOff') : t('adv.done', { m: advName(to) }), {
        kind: 'ok',
        action: { label: t('toast.undo'), run: advisorUndo },
        duration: 12000,
      })
    } else toast(t('adv.failed', { msg: r.message }), { kind: 'fail' })
  } catch (e) {
    toast(t('adv.failed', { msg: e.message }), { kind: 'fail' })
  }
  advBusy(false)
  refreshSettings()
  await load({ silent: true })
}
async function advisorUndo() {
  advBusy(true)
  try {
    const r = await api('/api/advisor/undo', { confirm: true })
    toast(r.ok ? t('adv.undone') : r.message, { kind: r.ok ? 'ok' : 'fail' })
  } catch (e) {
    toast(t('toast.undoFailed', { msg: e.message }), { kind: 'fail' })
  }
  advBusy(false)
  await load({ silent: true })
}
async function setAdvisorUnlock(on) {
  advBusy(true)
  try {
    const r = await api('/api/advisor/unlock', { on })
    if (r.unlock === on) {
      if (advState()) S.state.advisor = { ...advState(), unlock: on }
      toast(t(on ? 'adv.unlockOn' : 'adv.unlockOff'), {
        kind: 'ok',
        action: { label: t('toast.undo'), run: () => setAdvisorUnlock(!on) },
        duration: 8000,
      })
    } else toast(t('adv.failed', { msg: r.message }), { kind: 'fail' })
  } catch (e) {
    toast(t('adv.failed', { msg: e.message }), { kind: 'fail' })
  }
  advBusy(false)
  await load({ silent: true })
}

// ---------- AI Tasks (spec §3.28) ----------
// One dialog for every "let AI do it" entry: what to do, then the account and the terminal it will use, then one
// button. When nothing can run it, or the panel is read-only, it copies the prompt instead.
let ak = null
const TERM_NAMES = {
  terminal: 'Terminal',
  iterm2: 'iTerm2',
  ghostty: 'Ghostty',
  orca: 'Orca',
  wezterm: 'WezTerm',
  kitty: 'kitty',
  alacritty: 'Alacritty',
  'windows-terminal': 'Windows Terminal',
  custom: 'Custom',
}
function termName(id) {
  const list = ak?.terms ? ak.terms.terminals : []
  const f = list.find((x) => x.id === id)
  return f ? f.name : TERM_NAMES[id] || id
}
function askIsOrcaAgy() {
  if (ak?.terminal !== 'orca' || !ak.account) return false
  const acct = S.state?.accounts.find((x) => x.ref === ak.account)
  return acct ? acct.family === 'agy' : ak.account.startsWith('agy:')
}
function askTargetName(terminalId, surface) {
  if (terminalId === 'orca' && surface === 'chat') return t('ask.surface.chat')
  return termName(terminalId || 'terminal')
}
function askBody() {
  const body = Object.assign(Object.create(null), { task: ak.task, lang })
  const fixed = ak.task === 'network-diagnose'
  const text = ak.els?.text ? ak.els.text.value.trim() : ak.text
  if (!fixed && text) body.text = text
  if (ak.context) body.context = ak.context
  if (ak.account && ak.accountChanged) body.account = ak.account
  if (ak.terminal && ak.terminalChanged) body.terminal = ak.terminal
  if (askIsOrcaAgy() && ak.surface) body.surface = ak.surface
  const ids = ak.files.filter((f) => f.status === 'ready').map((f) => f.id)
  if (!fixed && ids.length) body.attachments = ids
  return body
}
function openAsk(opts = undefined) {
  opts = opts || {}
  closeMenu()
  // In a Portal that offers AI Tasks itself (createPanelHandler's ask bridge), the task goes to its dialog.
  if (askBridge(BOOT, opts, window)) return
  ak = {
    task: opts.task || 'free',
    text: opts.text || '',
    context: opts.context || null,
    account: null,
    accountChanged: false,
    terminal: null,
    terminalChanged: false,
    surface: null,
    surfaceChanged: false,
    pick: null,
    reason: null,
    terms: null,
    loading: true,
    busy: false,
    result: null,
    error: null,
    removed: false,
    files: [],
    els: {},
    prompt: null,
    promptChanged: false,
  }
  showDialog('ask')
  hookDrops()
  const mine = ak
  // Uploads still running when the dialog closes are stopped; the server drops staged files it never received.
  dlg.onClose = () => {
    mine.files.forEach((f) => {
      if (f.xhr) f.xhr.abort()
    })
  }
  renderAsk()
  if (ak.els.text) ak.els.text.focus()
  askLoad()
}
async function askLoad() {
  const mine = ak
  const body = askBody()
  delete body.account
  try {
    const [pick, terms] = await Promise.all([
      api('/api/ask/prompt', body),
      BOOT.readOnly ? Promise.resolve(null) : api('/api/terminals').catch(() => null),
    ])
    if (ak !== mine) return
    ak.pick = pick.account
    ak.reason = pick.reason || null
    if (ak.task === 'network-diagnose') ak.prompt = pick.prompt
    if (!ak.accountChanged) ak.account = pick.account
    ak.terms = terms
    if (terms && !ak.terminalChanged) ak.terminal = terms.guess.id
    if (terms && !ak.surfaceChanged) ak.surface = terms.orcaSurface || 'chat'
  } catch (e) {
    if (ak === mine) ak.error = e
  }
  if (ak !== mine) return
  ak.loading = false
  if (dlg.kind === 'ask') renderAsk()
}
// Title, placeholder and examples of the dialog for its task (spec §3.28 "每个入口的提示").
function askStrings() {
  return askCopy(ak.task, (k) => Object.hasOwn(MESSAGES.en, k), AI_ASKS)
}
function askChoices() {
  return aiTaskAccounts(S.state?.accounts || [])
}
function askTaskLine() {
  if (ak.task === 'free') return null
  const ctx = ak.context || {}
  return h(
    'p',
    { class: 'note' },
    t('ask.task.' + ak.task, { n: (ctx.findings || []).length, ref: ctx.account || '' }),
  )
}
function askTextField() {
  const e = ak.els
  const copy = askStrings()
  e.text = h('textarea', {
    id: 'ak-text',
    class: 'ask-text',
    rows: ak.task === 'free' ? '3' : '2',
    maxlength: '8000',
    placeholder: t(copy.placeholder),
    'aria-describedby': 'ak-warn',
  })
  e.text.value = ak.text
  e.warn = h('p', { class: 'field-error field-note', id: 'ak-warn', role: 'status' })
  const warnNow = () => {
    e.warn.textContent = stripSecrets(e.text.value).removed ? t('ask.keyWarn') : ''
  }
  e.text.addEventListener('input', () => {
    ak.text = e.text.value
    warnNow()
  })
  warnNow()
  const label = h(
    'label',
    { class: 'field', for: 'ak-text' },
    h('span', null, t(ak.task === 'free' ? 'ask.what' : 'ask.whatMore')),
    e.text,
  )
  const chips = h(
    'div',
    { class: 'field' },
    h('p', { class: 'small muted' }, t('ask.examples')),
    h(
      'div',
      { class: 'ask-chips' },
      copy.chips.map((k) =>
        h(
          'button',
          {
            class: 'chip chip-btn',
            type: 'button',
            onclick: () => {
              e.text.value = t(k)
              ak.text = e.text.value
              warnNow()
              e.text.focus()
            },
          },
          t(k),
        ),
      ),
    ),
  )
  return [h('div', { class: 'field' }, label, e.warn), askAttachField(), chips]
}
function askFixedPrompt() {
  return h(
    'div',
    { class: 'field' },
    h('span', null, t('ask.actualPrompt')),
    ak.promptChanged ? h('p', { class: 'note note-warn', role: 'status' }, t('ask.promptChanged')) : null,
    h('pre', { class: 'ask-prompt', id: 'ak-prompt' }, ak.prompt || ''),
  )
}

// Attachments (spec §3.28 "附件"): pasted, dropped or picked files upload at once, one request each, so a wrong
// type or a file that is too big is named right away. The page shows image thumbnails from the file itself as a
// data: URL (the CSP allows no blob:); the server decides the type from the first bytes.
const ATTACH_MAX = 5
const ATTACH_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,video/mp4,video/quicktime,video/webm'
let dropsHooked = false
// Which open dialog takes pasted or dropped files now: the AI Task's or "Send to it"'s, until it shows its result.
function fileDropTarget() {
  if (BOOT.readOnly) return null
  if (dlg.kind === 'ask' && ak && ak.task !== 'network-diagnose' && !ak.result) return askAddFiles
  if (dlg.kind === 'send' && sd && !sd.result) return sendAddFiles
  return null
}
function hookDrops() {
  if (dropsHooked) return
  dropsHooked = true
  const el = dlg.el
  const active = () => Boolean(fileDropTarget())
  const hasFiles = (e) =>
    e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0
  el.addEventListener('paste', (e) => {
    const cd = e.clipboardData
    let files = cd ? Array.from(cd.files || []) : []
    // Some browsers put a copied screenshot only among the items.
    if (cd && !files.length)
      files = [...(cd.items || [])]
        .filter((i) => i.kind === 'file')
        .map((i) => i.getAsFile())
        .filter(Boolean)
    if (!active() || !files.length) return
    // A file copied in Finder also carries its name as text; only the file is wanted.
    e.preventDefault()
    fileDropTarget()(files)
  })
  el.addEventListener('dragover', (e) => {
    if (!active() || !hasFiles(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    el.classList.add('drop-on')
  })
  el.addEventListener('dragleave', (e) => {
    if (e.target === el || !el.contains(e.relatedTarget)) el.classList.remove('drop-on')
  })
  el.addEventListener('drop', (e) => {
    el.classList.remove('drop-on')
    if (!active() || !hasFiles(e)) return
    e.preventDefault()
    fileDropTarget()(Array.from(e.dataTransfer.files || []))
  })
}
function askAttachField() {
  if (BOOT.readOnly) return null
  const input = h('input', {
    type: 'file',
    multiple: true,
    accept: ATTACH_ACCEPT,
    class: 'sr-only',
    tabindex: '-1',
    'aria-hidden': 'true',
  })
  input.addEventListener('change', () => {
    askAddFiles(Array.from(input.files || []))
    input.value = ''
  })
  ak.els.files = h('div', { class: 'ask-files-wrap' })
  renderAskFiles()
  return h(
    'div',
    { class: 'field ask-attach' },
    h(
      'div',
      { class: 'ask-attach-row' },
      h(
        'button',
        { class: 'btn btn-sm', type: 'button', onclick: () => input.click() },
        icon('image'),
        t('ask.attach'),
      ),
      h('span', { class: 'small muted' }, t('ask.attachHint')),
      input,
    ),
    ak.els.files,
  )
}
function renderAskFiles() {
  const box = ak?.els.files
  if (!box) return
  const files = ak.files
  const tiles = files.map((f) => {
    const remove = h(
      'button',
      {
        class: 'icon-btn ask-file-x',
        type: 'button',
        'aria-label': t('ask.attachRemove', { name: f.name }),
        onclick: () => askRemoveFile(f),
      },
      icon('x'),
    )
    let face = null
    if (f.status === 'uploading') {
      f.pctEl = h('span', { class: 'small' }, t('ask.attachUploading', { pct: Math.round(f.progress * 100) }))
      face = h('div', { class: 'ask-file-face' }, spinner(), f.pctEl)
    } else if (f.status === 'error') face = h('div', { class: 'ask-file-face' }, icon('x'))
    else if (f.thumb) face = h('img', { class: 'ask-file-img', src: f.thumb, alt: f.name })
    else
      face = h(
        'div',
        { class: 'ask-file-face' },
        icon(f.kind === 'video' ? 'film' : 'image'),
        f.kind === 'video' ? h('span', { class: 'small' }, t('ask.attachVideo')) : null,
      )
    return h(
      'li',
      { class: 'ask-file' + (f.status === 'error' ? ' is-error' : '') },
      face,
      h('span', { class: 'ask-file-name small', title: f.name }, f.name),
      h('span', { class: 'small muted' }, fileSize(f.bytes || f.size)),
      remove,
    )
  })
  const errors = files
    .filter((f) => f.status === 'error')
    .map((f) => h('p', { class: 'field-error' }, f.error))
  const live = files.some((f) => f.status !== 'error')
  setKids(box, [
    tiles.length ? h('ul', { class: 'ask-files', 'aria-label': t('ask.attach') }, tiles) : null,
    errors,
    ak.attachFull ? h('p', { class: 'field-error' }, t('ask.attachMax')) : null,
    live ? h('p', { class: 'note note-warn small' }, t('ask.attachWarn')) : null,
  ])
}
function askAddFiles(list) {
  if (!ak || ak.task === 'network-diagnose' || !list.length) return
  ak.attachFull = false
  for (const file of list) {
    if (ak.files.filter((f) => f.status !== 'error').length >= ATTACH_MAX) {
      ak.attachFull = true
      break
    }
    const f = {
      key: Math.random(),
      name: file.name || 'file',
      size: file.size,
      bytes: 0,
      kind: '',
      status: 'uploading',
      progress: 0,
      id: null,
      thumb: null,
      error: '',
      xhr: null,
      done: null,
    }
    ak.files.push(f)
    // Over the largest limit there is no point uploading: the server would refuse it.
    if (file.size > 200 * 1024 * 1024) {
      f.status = 'error'
      f.error = t('ask.attachTooBig', { name: f.name })
      continue
    }
    f.done = askUpload(f, file, ak)
  }
  renderAskFiles()
}
function askRemoveFile(f) {
  if (f.xhr) f.xhr.abort()
  // Free the staged copy now; if this fails the server clears it after a day anyway.
  if (f.id) api('/api/ask/attach/remove', { ids: [f.id] }).catch(() => {})
  ak.files = ak.files.filter((x) => x !== f)
  ak.attachFull = false
  renderAskFiles()
}
async function askPost(file, onProgress, xhrOut, path = undefined) {
  let out = { status: 0, data: null }
  await new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhrOut(xhr)
    xhr.open('POST', BOOT.basePath + (path || '/api/ask/attach'))
    xhr.setRequestHeader('x-sideby-token', token)
    xhr.setRequestHeader('content-type', file.type || 'application/octet-stream')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      let data = null
      try {
        data = JSON.parse(xhr.responseText)
      } catch {}
      out = { status: xhr.status, data }
      resolve(undefined)
    }
    xhr.onerror = () => {
      out = { status: 0, data: null }
      resolve(undefined)
    }
    xhr.onabort = () => {
      out = { status: -1, data: null }
      resolve(undefined)
    }
    xhr.send(file)
  })
  return out
}
async function askUpload(f, file, mine) {
  const progress = (p) => {
    f.progress = p
    if (f.pctEl) f.pctEl.textContent = t('ask.attachUploading', { pct: Math.round(p * 100) })
  }
  let r = await askPost(file, progress, (x) => {
    f.xhr = x
  })
  if (r.status === 403 && r.data && r.data.code === 'bad-token') {
    try {
      await refreshToken()
      r = await askPost(file, progress, (x) => {
        f.xhr = x
      })
    } catch {}
  }
  f.xhr = null
  if (r.status === -1 || ak !== mine) return
  if (r.status === 200 && r.data && r.data.id) {
    f.id = r.data.id
    f.kind = r.data.kind
    f.bytes = r.data.bytes
    if (f.kind === 'image') f.thumb = await thumbnail(file)
    f.status = 'ready'
  } else {
    f.status = 'error'
    f.error = t(
      r.status === 413
        ? 'ask.attachTooBig'
        : r.status === 415
          ? 'ask.attachType'
          : r.status === 507
            ? 'ask.attachFull'
            : 'ask.attachFailed',
      { name: f.name },
    )
  }
  if (ak === mine && dlg.kind === 'ask') renderAskFiles()
}
// A small JPEG data: URL of an image, drawn on a canvas so a 20 MB screenshot is not kept in the page.
function thumbnail(file) {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onerror = () => resolve(null)
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => resolve(null)
      img.onload = () => {
        try {
          const scale = Math.min(1, 192 / Math.max(img.width, img.height))
          const c = document.createElement('canvas')
          c.width = Math.max(1, Math.round(img.width * scale))
          c.height = Math.max(1, Math.round(img.height * scale))
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
          resolve(c.toDataURL('image/jpeg', 0.8))
        } catch {
          resolve(null)
        }
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}
// Open and Copy prompt wait for uploads still running, so the task carries every file the person added.
async function askUploadsDone() {
  const pending = ak.files.filter((f) => f.status === 'uploading' && f.done).map((f) => f.done)
  if (pending.length) await Promise.all(pending)
}
function askConfirm() {
  if (BOOT.readOnly) return h('p', { class: 'note' }, t('ask.readOnly'))
  if (ak.loading) return h('p', { class: 'muted small' }, spinner(), ' ', t('ask.loading'))
  if (ak.error)
    return errorNote(ak.error, () => {
      ak.error = null
      ak.loading = true
      renderAsk()
      askLoad()
    })
  const choices = askChoices()
  const out = []
  if (!ak.account) {
    out.push(
      h(
        'div',
        { class: 'note note-warn' },
        h('span', null, t('ask.noAccount.' + (ak.reason || 'no-accounts'))),
        h('span', { class: 'note-line' }, t('ask.noAccountHint')),
      ),
    )
    const main =
      ak.reason === 'none-signed-in' && S.state
        ? S.state.accounts.find((a) => a.isMain && a.kind !== 'api')
        : null
    if (main)
      out.push(
        h(
          'div',
          null,
          h(
            'button',
            { class: 'btn btn-sm', type: 'button', onclick: () => signIn(main) },
            icon('key'),
            t('ask.signInMain', { ref: main.ref }),
          ),
        ),
      )
  }
  const rows = []
  if (choices.length) {
    const sel = selectMenu(
      { id: 'ak-account', 'aria-label': t('ask.account') },
      ak.account ? null : h('option', { value: '', 'data-placeholder': '' }, t('ask.chooseAccount')),
      choices.map((a) => h('option', { value: a.ref }, a.ref + (a.kind === 'api' ? ' · API' : ''))),
    )
    sel.value = ak.account || ''
    sel.addEventListener('change', () => {
      ak.account = sel.value || null
      ak.accountChanged = Boolean(sel.value)
      renderAsk()
    })
    rows.push(h('label', { class: 'field', for: 'ak-account' }, h('span', null, t('ask.account')), sel))
  }
  const installed = ak.terms ? ak.terms.installed : []
  if (installed.length && ak.account) {
    const sel = selectMenu(
      { id: 'ak-term', 'aria-label': t('ask.terminal') },
      installed.map((id) => h('option', { value: id }, termName(id))),
    )
    sel.value = ak.terminal || installed[0]
    sel.addEventListener('change', () => {
      ak.terminal = sel.value
      ak.terminalChanged = true
      renderAsk()
    })
    rows.push(h('label', { class: 'field', for: 'ak-term' }, h('span', null, t('ask.terminal')), sel))
  }
  if (askIsOrcaAgy()) {
    const sel = selectMenu({ id: 'ak-surface', 'aria-label': t('ask.surface') }, [
      h('option', { value: 'chat' }, t('ask.surface.chat')),
      h('option', { value: 'terminal' }, t('ask.surface.terminal')),
    ])
    sel.value = ak.surface || 'chat'
    sel.addEventListener('change', () => {
      ak.surface = sel.value
      ak.surfaceChanged = true
      renderAsk()
    })
    rows.push(h('label', { class: 'field', for: 'ak-surface' }, h('span', null, t('ask.surface')), sel))
  }
  if (rows.length) out.push(h('div', { class: 'ask-pick' }, rows))
  if (ak.account) {
    // After the confirm line: the checks stay on (ADR-0031), or the Account's own arguments are used (ADR-0070).
    const acct = S.state?.accounts.find((x) => x.ref === ak.account)
    const note = acct ? askPermissionNote(S.state, acct.family) : null
    const target = askTargetName(
      ak.terminal || 'terminal',
      askIsOrcaAgy() ? ak.surface || 'chat' : 'terminal',
    )
    out.push(
      h(
        'p',
        { class: 'small' },
        t('ask.confirm', { terminal: target, ref: ak.account }) + (note ? ' ' + t(note) : ''),
      ),
    )
  }
  return out
}
function askResult() {
  const r = ak.result
  const term = askTargetName(r.terminal || ak.terminal || 'terminal', r.surface)
  return [
    h(
      'div',
      { class: 'note note-warn' },
      h('b', null, t('ask.failed', { terminal: term })),
      h('span', { class: 'note-line' }, t('ask.paste')),
    ),
    codeCopy(r.command),
    r.automation ? h('p', { class: 'small' }, t('ask.automation', { terminal: term })) : null,
    r.reason === 'not-installed' ? h('p', { class: 'small muted' }, t('ask.notInstalled')) : null,
    !r.automation && r.reason !== 'not-installed' && r.detail
      ? h('p', { class: 'small muted' }, r.detail)
      : null,
  ]
}
function askYourself() {
  return h(
    'details',
    { class: 'more-opts' },
    h('summary', null, t('ask.yourself')),
    h('p', { class: 'small' }, t('ai.intro')),
    skillInstalled()
      ? h('p', { class: 'note' }, t('ai.ready'))
      : h(
          'div',
          { class: 'field' },
          h('p', { class: 'small' }, t('ai.install')),
          codeCopy(BOOT.skillInstall),
        ),
  )
}
function renderAsk() {
  if (!ak) return
  const el = dlg.el
  const body = [h('p', { class: 'muted small' }, t('ask.intro')), askTaskLine()]
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: ak.busy, onclick: () => el.close() },
      t(ak.result ? 'btn.close' : 'btn.cancel'),
    ),
  ]
  if (ak.result) {
    body.push(askResult())
    if (ak.result.removedSecrets) body.push(h('p', { class: 'small muted' }, t('ask.keyRemoved')))
  } else {
    body.push(ak.task === 'network-diagnose' ? askFixedPrompt() : askTextField(), askConfirm(), askYourself())
    const canOpen = !BOOT.readOnly && !ak.loading && !ak.error && ak.account
    if (canOpen) {
      const isChat = askIsOrcaAgy() && (ak.surface || 'chat') === 'chat'
      const term = askTargetName(ak.terminal || 'terminal', isChat ? 'chat' : 'terminal')
      foot.push(
        h(
          'button',
          {
            class: 'btn btn-primary',
            type: 'button',
            disabled: ak.busy,
            'aria-busy': ak.busy ? 'true' : null,
            onclick: askOpen,
          },
          ak.busy ? spinner() : icon(isChat ? 'tabSessions' : 'terminal'),
          ak.busy
            ? t(ak.files.some((f) => f.status === 'uploading') ? 'ask.attachWaiting' : 'ask.opening')
            : t('ask.open', { terminal: term }),
        ),
      )
    } else if (!ak.loading || BOOT.readOnly) {
      foot.push(
        h(
          'button',
          { class: 'btn btn-primary', type: 'button', disabled: ak.busy, onclick: askCopyPrompt },
          icon('copy'),
          t('ask.copyPrompt'),
        ),
      )
    }
  }
  setKids(el, dialogFrame(t(askStrings().title), null, body, foot))
}
async function askCopyPrompt() {
  const mine = ak
  ak.busy = true
  renderAsk()
  try {
    await askUploadsDone()
    const r = await api('/api/ask/prompt', askBody())
    await copyText(r.prompt, t('ask.promptShown'))
    if (r.removedSecrets) toast(t('ask.keyRemoved'), { kind: 'info' })
  } catch (e) {
    toast(e.message, { kind: 'fail' })
  }
  if (ak !== mine) return
  ak.busy = false
  if (dlg.kind === 'ask') renderAsk()
}
async function askOpen() {
  const mine = ak
  ak.busy = true
  renderAsk()
  try {
    await askUploadsDone()
    if (ak !== mine || dlg.kind !== 'ask') return
    renderAsk()
    const body = askBody()
    if (ak.task === 'network-diagnose') {
      const check = await api('/api/ask/prompt', body)
      if (ak !== mine || dlg.kind !== 'ask') return
      if (check.prompt !== ak.prompt) {
        ak.prompt = check.prompt
        ak.promptChanged = true
        ak.busy = false
        renderAsk()
        return
      }
      ak.promptChanged = false
    }
    const r = await api('/api/ask', body)
    if (ak !== mine || dlg.kind !== 'ask') return
    ak.busy = false
    if (r.opened) {
      toast(t('ask.opened', { terminal: askTargetName(r.terminal, r.surface), ref: r.account }))
      if (r.removedSecrets) toast(t('ask.keyRemoved'), { kind: 'info' })
      dlg.el.close()
      return
    }
    if (!r.command) {
      // No account can run it after all: the dialog turns into Copy prompt.
      ak.account = null
      ak.reason = r.reason || null
      renderAsk()
      return
    }
    ak.result = r
    renderAsk()
    copyText(r.command, t('ask.copiedCmd'))
  } catch (e) {
    if (ak !== mine || dlg.kind !== 'ask') return
    ak.busy = false
    toast(e.message, { kind: 'fail' })
    renderAsk()
  }
}

// Sign in: "sideby login <ref>" in the person's terminal, no AI involved; the command is copied when it cannot open.
async function signIn(a) {
  const cmd = 'sideby login ' + a.ref
  if (BOOT.readOnly) {
    copyText(cmd)
    return
  }
  try {
    const r = await api('/api/login', { account: a.ref })
    if (r.opened) {
      toast(t('login.opened', { terminal: TERM_NAMES[r.terminal] || r.terminal, ref: a.ref }))
      return
    }
    await copyText(cmd, cmd)
    toast(
      r.automation
        ? t('login.automation', { terminal: TERM_NAMES[r.terminal] || r.terminal })
        : t('login.failed'),
      { kind: 'info' },
    )
  } catch (e) {
    await copyText(cmd, cmd)
    toast(e.message, { kind: 'fail' })
  }
}
function keyable(a) {
  return !BOOT.readOnly && (a.kind === 'api' || Boolean(family(a.family).keyAlways))
}

// Enter key (spec §3.28): a password field, saved into the account's proxy.env; then an optional "Try it" that says
// what it runs and that it spends a few tokens before it runs.
let ky = null
function openKey(a) {
  if (!keyable(a)) return
  const fam = family(a.family)
  ky = {
    ref: a.ref,
    family: a.family,
    var: fam.keyVar || '',
    step: 'enter',
    busy: false,
    error: null,
    saved: null,
    tried: null,
    els: {},
  }
  showDialog('key')
  renderKey()
  if (ky.els.value) ky.els.value.focus()
}
function renderKey() {
  if (!ky) return
  const el = dlg.el
  const fam = family(ky.family)
  const body = []
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: ky.busy, onclick: () => el.close() },
      t(ky.step === 'enter' ? 'btn.cancel' : 'btn.close'),
    ),
  ]
  if (ky.step === 'enter') {
    const e = ky.els
    e.value = h('input', {
      id: 'ky-value',
      type: 'password',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-describedby': 'ky-err',
    })
    e.varInput = h('input', {
      id: 'ky-var',
      type: 'text',
      autocomplete: 'off',
      autocapitalize: 'characters',
      spellcheck: 'false',
      maxlength: '64',
    })
    e.varInput.value = ky.var
    e.err = h('p', { class: 'field-error', id: 'ky-err', role: 'alert' }, ky.error ? ky.error.message : '')
    e.varInput.addEventListener('input', () => {
      ky.var = e.varInput.value.trim()
      e.label.textContent = t('key.label', { var: ky.var || '?' })
    })
    e.label = h('span', null, t('key.label', { var: ky.var || '?' }))
    body.push(
      h('p', { class: 'muted small' }, t('key.intro')),
      h(
        'form',
        {
          id: 'ky-form',
          class: 'form',
          novalidate: true,
          onsubmit: (ev) => {
            ev.preventDefault()
            keySave()
          },
        },
        h('label', { class: 'field', for: 'ky-value' }, e.label, e.value),
        fam.keyVar
          ? h(
              'details',
              { class: 'more-opts' },
              h('summary', null, t('key.otherVar')),
              h('label', { class: 'field', for: 'ky-var' }, h('span', null, t('key.varLabel')), e.varInput),
              h('p', { class: 'field-hint' }, t('key.varHint')),
            )
          : h(
              'div',
              { class: 'field' },
              h('p', { class: 'field-hint' }, t('key.noVar')),
              h('label', { class: 'field', for: 'ky-var' }, h('span', null, t('key.varLabel')), e.varInput),
            ),
        e.err,
      ),
    )
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'submit',
          form: 'ky-form',
          disabled: ky.busy,
          'aria-busy': ky.busy ? 'true' : null,
        },
        ky.busy ? spinner() : null,
        ky.busy ? t('key.saving') : t('key.save'),
      ),
    )
  } else {
    body.push(
      h(
        'div',
        { class: 'created-head', role: 'status' },
        h('span', { class: 'check-icon', 'aria-hidden': 'true' }, '✓'),
        h('span', null, t('key.saved', { var: ky.saved.var, file: ky.saved.path })),
      ),
    )
    const cmd = fam.tryCommand
    if (!cmd)
      body.push(
        h(
          'p',
          { class: 'small muted' },
          tx('key.cannotTry', { cmd: h('code', null, 'sideby run ' + ky.ref) }),
        ),
      )
    else if (ky.step === 'saved') {
      body.push(h('p', { class: 'small' }, t('key.tryLead')))
      foot.push(
        h(
          'button',
          {
            class: 'btn btn-primary',
            type: 'button',
            onclick: () => {
              ky.step = 'confirm'
              renderKey()
            },
          },
          t('key.try'),
        ),
      )
    } else if (ky.step === 'confirm' || ky.step === 'trying') {
      body.push(
        h('p', { class: 'small' }, t('key.tryCost')),
        h(
          'pre',
          { class: 'diff' },
          cmd.map((v) => (/^[A-Za-z0-9_./:=-]+$/.test(v) ? v : JSON.stringify(v))).join(' '),
        ),
      )
      if (ky.step === 'trying') body.push(h('p', { class: 'muted small' }, spinner(), ' ', t('key.trying')))
      foot.push(
        h(
          'button',
          {
            class: 'btn btn-primary',
            type: 'button',
            disabled: ky.step === 'trying',
            'aria-busy': ky.step === 'trying' ? 'true' : null,
            onclick: keyTry,
          },
          ky.step === 'trying' ? spinner() : null,
          t('key.tryRun'),
        ),
      )
    } else if (ky.step === 'tried') {
      const r = ky.tried
      if (r.ok) body.push(h('div', { class: 'note' }, t('key.tryOk', { ref: ky.ref })))
      else {
        body.push(
          h('div', { class: 'note note-fail' }, t(r.timedOut ? 'key.tryTimeout' : 'key.tryFail')),
          h('p', { class: 'small muted' }, t('key.output')),
          h('pre', { class: 'diff' }, r.output || t('key.noOutput')),
        )
        foot.push(
          h(
            'button',
            {
              class: 'btn btn-primary',
              type: 'button',
              onclick: () => {
                const ref = ky.ref
                const fam = ky.family
                openAsk({
                  task: 'account',
                  context: { account: ref, family: fam },
                  text: t('key.explainText', { ref, output: r.output || t('key.noOutput') }),
                })
              },
            },
            icon('bot'),
            t('key.explain'),
          ),
        )
      }
    }
    if (ky.error) body.push(errorNote(ky.error, null))
  }
  setKids(el, dialogFrame(t('key.title', { ref: ky.ref }), ky.family, body, foot))
}
async function keySave() {
  const value = ky.els.value.value
  const name = ky.var.trim()
  if (!value.trim()) {
    ky.els.err.textContent = t('key.empty')
    ky.els.value.focus()
    return
  }
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) {
    ky.els.err.textContent = t('key.badVar')
    return
  }
  const mine = ky
  ky.busy = true
  dlg.busy = true
  ky.error = null
  renderKey()
  try {
    ky.saved = await api('/api/key', { account: ky.ref, var: name, value })
    ky.step = 'saved'
  } catch (e) {
    ky.error = e
  }
  dlg.busy = false
  if (ky !== mine) return
  ky.busy = false
  renderKey()
  if (ky.step === 'enter' && ky.els.value) ky.els.value.focus()
}
async function keyTry() {
  const mine = ky
  ky.step = 'trying'
  ky.error = null
  renderKey()
  try {
    ky.tried = await api('/api/try', { account: ky.ref })
    ky.step = 'tried'
  } catch (e) {
    ky.error = e
    ky.step = 'confirm'
  }
  if (ky !== mine || dlg.kind !== 'key') return
  renderKey()
}

// Preferred terminal and the custom command (spec §3.28): the installed list, "Guess for me" with where the guess
// comes from, and a template for any other terminal.
let tm = null
function openTerminals() {
  closeMenu()
  tm = { data: null, busy: false, error: null, draft: null, customOpen: false }
  showDialog('terminal')
  renderTerminals()
  api('/api/terminals').then(
    (d) => {
      if (tm) {
        tm.data = d
        renderTerminals()
      }
    },
    (e) => {
      if (tm) {
        tm.error = e
        renderTerminals()
      }
    },
  )
}
async function termSave(body) {
  tm.busy = true
  tm.error = null
  renderTerminals()
  try {
    tm.data = await api('/api/terminal', body)
    tm.draft = null
    toast(t('term.saved'))
  } catch (e) {
    tm.error = e
  }
  tm.busy = false
  if (dlg.kind === 'terminal') renderTerminals()
}
// "Not sure how?": AI writes the custom command, starting from what is typed or saved and what is installed.
function termAskAi(d) {
  const name = (id) => {
    const f = d.terminals.find((x) => x.id === id)
    return f ? f.name : id
  }
  const typed = tm.draft !== null ? tm.draft.trim() : ''
  const custom = typed || d.custom || ''
  const context = Object.assign(
    { terminals: d.installed.filter((id) => id !== 'custom').map(name), version: BOOT.version },
    custom ? { terminalCustom: custom } : {},
  )
  openAsk({ task: 'terminal', context })
}
function renderTerminals() {
  if (!tm) return
  const body = [h('p', { class: 'muted small' }, t('term.intro'))]
  const d = tm.data
  if (!d && !tm.error) body.push(h('p', { class: 'muted small' }, spinner(), ' ', t('term.loading')))
  if (d) {
    const name = (id) => {
      const f = d.terminals.find((x) => x.id === id)
      return f ? f.name : id
    }
    if (!d.installed.length) body.push(h('p', { class: 'note' }, t('term.none')))
    else {
      const sel = selectMenu(
        { id: 'tm-pick', disabled: tm.busy, 'aria-label': t('term.pick') },
        h('option', { value: '' }, t('term.auto')),
        d.installed.map((id) => h('option', { value: id }, name(id))),
      )
      sel.value = d.preferred && d.installed.includes(d.preferred) ? d.preferred : ''
      sel.addEventListener('change', () => termSave(sel.value ? { id: sel.value } : {}))
      body.push(
        h('label', { class: 'field', for: 'tm-pick' }, h('span', null, t('term.pick')), sel),
        h('p', { class: 'field-hint' }, t('term.guess.' + d.guess.source, { name: name(d.guess.id) })),
      )
    }
    const input = h('input', {
      id: 'tm-custom',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'myterm --cwd {cwd} -e {cmd}',
      disabled: tm.busy,
    })
    // What was typed stays after a refusal, and so does the open section.
    input.value = tm.draft !== null ? tm.draft : d.custom || ''
    input.addEventListener('input', () => {
      tm.draft = input.value
    })
    const more = h(
      'details',
      { class: 'more-opts', open: tm.customOpen || d.custom ? true : undefined },
      h('summary', null, t('term.custom')),
      h('label', { class: 'field', for: 'tm-custom' }, h('span', null, t('term.custom')), input),
      h('p', { class: 'field-hint' }, t('term.customHint')),
      BOOT.readOnly
        ? null
        : h(
            'p',
            { class: 'small' },
            h(
              'button',
              { class: 'link-btn', type: 'button', onclick: () => termAskAi(d) },
              icon('bot'),
              t('term.askAi'),
            ),
          ),
      h(
        'div',
        { class: 'actions' },
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            disabled: tm.busy,
            onclick: () => termSave({ custom: input.value.trim() }),
          },
          t('term.customSave'),
        ),
        d.custom
          ? h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                disabled: tm.busy,
                onclick: () => termSave({ custom: '' }),
              },
              t('term.customClear'),
            )
          : null,
      ),
    )
    more.addEventListener('toggle', () => {
      tm.customOpen = more.open
    })
    body.push(more)
  }
  if (tm.error) body.push(errorNote(tm.error, null))
  setKids(
    dlg.el,
    dialogFrame(t('term.title'), null, body, [
      h('button', { class: 'btn', type: 'button', onclick: () => dlg.el.close() }, t('btn.close')),
    ]),
  )
}

// ---------- Themes (spec §3.34, ADR-0050) ----------
// The Theme dialog: Built-in Themes and Theme Files as cards, the user's own color, and "Let AI pick my colors".
// A switch swaps the page's token rules in place (a constructed sheet after the page's own), so the colors ease over
// instead of the page reloading.
let th = null
let themeFetching = false
// The Theme config names ('default' when none) and the one the page shows (inside a Portal, 'default' is its colors).
let themeChosen = BOOT.panel?.colorTheme || 'default'
let themeNow = themeChosen === 'default' ? BOOT.themes.default : themeChosen
function themeName(x) {
  return x.source === 'portal'
    ? t('th.page')
    : x.id === 'custom' && x.source === 'file'
      ? t('th.custom')
      : lang === 'zh' && x.nameZh
        ? x.nameZh
        : x.name
}
function themeLabel() {
  const x = th?.data?.themes.find((y) => y.id === themeNow)
  if (x) return themeName(x)
  if (themeNow === 'default') return t('th.page')
  const b = BOOT.themes.names[themeNow]
  return b ? b[lang === 'zh' ? 'zh' : 'en'] : themeNow
}
function applyThemeCss(css) {
  if (!css || typeof CSSStyleSheet !== 'function' || !('adoptedStyleSheets' in document)) {
    location.reload()
    return
  }
  const root = document.documentElement
  if (!REDUCED) {
    root.classList.add('theme-fade')
    setTimeout(() => root.classList.remove('theme-fade'), 220)
  }
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  document.adoptedStyleSheets = [sheet]
}
function refreshThemeCss() {
  if (themeFetching) return
  themeFetching = true
  api('/api/themes').then(
    (d) => {
      themeFetching = false
      themeData(d)
    },
    () => {
      themeFetching = false
    },
  )
}
function themeData(d) {
  themeNow = d.active
  themeChosen = d.chosen
  applyThemeCss(d.css)
  if (th) {
    th.data = d
    if (dlg.kind === 'theme') renderThemes()
  }
  refreshSettings()
}
function openThemes() {
  closeMenu()
  th = { data: null, busy: false, error: null, accent: null, ai: '', armed: null, status: null }
  showDialog('theme')
  renderThemes()
  api('/api/themes').then(
    (d) => {
      if (th) {
        th.data = d
        themeNow = d.active
        themeChosen = d.chosen
        renderThemes()
      }
    },
    (e) => {
      if (th) {
        th.error = e
        renderThemes()
      }
    },
  )
}
async function themeSend(body) {
  if (th) {
    th.busy = true
    th.error = null
    renderThemes()
  }
  let d = null
  try {
    d = await api('/api/theme', body)
  } catch (e) {
    if (th) th.error = e
    else toast(e.message, { kind: 'fail' })
  }
  if (th) th.busy = false
  if (d) themeData(d)
  else if (th && dlg.kind === 'theme') renderThemes()
  return d
}
async function useThemeBy(body) {
  const d = await themeSend(body)
  if (!d || !th) return
  const x = d.themes.find((y) => y.id === d.active)
  th.status = { text: t('th.switched', { name: x ? themeName(x) : d.active }), undo: true }
  renderThemes()
}
async function undoThemeSwitch() {
  const back = await themeSend({ undo: true })
  if (!back || !th) return
  const y = back.themes.find((z) => z.id === back.active)
  th.status = { text: t('th.undone', { name: y ? themeName(y) : back.active }), undo: false }
  renderThemes()
}
function renderThemes() {
  if (!th) return
  // Keyboard use of the dots ends once focus sits on another control (Tab to Remove, a field), so this render
  // leaves it there instead of pulling it back to the dot in use.
  const was = document.activeElement
  const at =
    !was || was === document.body || was === dlg.el
      ? 'none'
      : was.classList.contains('theme-dot')
        ? 'dot'
        : 'other'
  if (th.keyed && !dotsKeepKeyboard(at)) th.keyed = false
  const d = th.data
  const body = [h('p', { class: 'muted small' }, t('th.intro'))]
  // What changed, with undo, sits in the footer beside Close, so the dialog never grows when it appears.
  const st = th.status
  const status = h(
    'p',
    { class: 'theme-status small', role: 'status' },
    st
      ? [
          st.text,
          st.undo
            ? h(
                'button',
                { class: 'link-btn', type: 'button', disabled: th.busy, onclick: undoThemeSwitch },
                t('th.undo'),
              )
            : null,
        ]
      : null,
  )
  if (!d && !th.error) body.push(h('p', { class: 'muted small' }, spinner(), ' ', t('th.loading')))
  if (d) {
    if (d.fallback) body.push(h('p', { class: 'note note-warn' }, d.fallback))
    else if (d.adjusted) body.push(h('p', { class: 'note' }, t('th.adjusted', { n: d.adjusted })))
    // One row of color dots, a radio group: the arrows move the choice (and switch the Theme), the dot in use has a
    // ring in its own color and a check; the name is in its tooltip.
    const dots = h(
      'div',
      {
        class: 'theme-dots',
        role: 'radiogroup',
        'aria-labelledby': 'th-dots-head',
        onkeydown: (e) => {
          const all = [...dots.querySelectorAll('.theme-dot')]
          const next = radioStep(all.length, all.indexOf(document.activeElement), e.key)
          if (next < 0 || all[next].disabled) return
          e.preventDefault()
          th.keyed = true
          all[next].focus()
          all[next].click()
        },
      },
      d.themes
        .filter((x) => x.source === 'builtin' || !x.problems.length)
        .map((x) => {
          const on = x.id === d.active
          return h('button', {
            class: 'theme-dot',
            type: 'button',
            role: 'radio',
            'aria-checked': String(on),
            tabindex: on ? '0' : '-1',
            'aria-label': themeName(x),
            title: themeName(x),
            css: { '--dot': x.swatches[2] || x.swatches[0] },
            disabled: th.busy || (BOOT.readOnly && !on),
            onclick: (e) => {
              // A pointer click (detail > 0) ends keyboard use; the arrows click with detail 0.
              if (e.detail > 0) th.keyed = false
              if (!on && !BOOT.readOnly) useThemeBy({ use: x.id })
            },
          })
        }),
    )
    body.push(h('p', { class: 'theme-head', id: 'th-dots-head' }, t('th.title')), dots)
    if (!BOOT.readOnly) {
      const cur = d.themes.find((y) => y.id === d.active)
      const pick = h('input', {
        id: 'th-accent',
        type: 'color',
        value: th.accent || cur?.swatches[2] || '#3f8fc4',
        disabled: th.busy,
        'aria-label': t('th.accent'),
      }) // design-system-ignore: a color input needs a hex start value when no Theme has one
      pick.addEventListener('input', () => {
        th.accent = pick.value
      })
      body.push(
        h(
          'div',
          { class: 'theme-row' },
          h('label', { class: 'theme-label', for: 'th-accent' }, t('th.accent')),
          pick,
          h(
            'button',
            {
              class: 'btn btn-sm',
              type: 'button',
              disabled: th.busy,
              onclick: () => useThemeBy({ accent: pick.value }),
            },
            t('th.accentUse'),
          ),
        ),
        h('p', { class: 'field-hint' }, t('th.accentHint')),
      )
      const ai = h('input', {
        id: 'th-ai',
        type: 'text',
        autocomplete: 'off',
        placeholder: t('th.aiPh'),
        'aria-label': t('th.ai'),
      })
      ai.value = th.ai
      ai.addEventListener('input', () => {
        th.ai = ai.value
      })
      const go = () => {
        openAsk({
          task: 'theme',
          text: th.ai.trim(),
          context: { theme: cur ? cur.name + ' (' + cur.id + ')' : d.active, version: BOOT.version },
        })
      }
      ai.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault()
          go()
        }
      })
      body.push(
        h('label', { class: 'field', for: 'th-ai' }, h('span', null, t('th.ai')), ai),
        h(
          'div',
          { class: 'theme-row' },
          h('button', { class: 'btn btn-sm', type: 'button', onclick: go }, icon('bot'), t('th.aiGo')),
          h('span', { class: 'field-hint' }, t('th.aiHint')),
        ),
      )
      const files = d.themes.filter((x) => x.source === 'file')
      if (files.length)
        body.push(
          h(
            'div',
            { class: 'theme-files' },
            h('p', { class: 'set-label' }, t('th.files')),
            files.map((x) => {
              const sure = th.armed === x.id
              return h(
                'div',
                { class: 'theme-file' },
                h(
                  'span',
                  { class: 'theme-file-name' },
                  themeName(x),
                  x.problems.length ? h('span', { class: 'theme-bad small' }, x.problems[0]) : null,
                ),
                h(
                  'button',
                  {
                    class: 'btn btn-sm' + (sure ? ' btn-danger' : ''),
                    type: 'button',
                    disabled: th.busy,
                    onclick: async () => {
                      if (!sure) {
                        th.armed = x.id
                        renderThemes()
                        return
                      }
                      th.armed = null
                      if (await themeSend({ remove: x.id })) toast(t('th.removed', { name: themeName(x) }))
                    },
                  },
                  t(sure ? 'th.removeSure' : 'th.remove'),
                ),
              )
            }),
          ),
        )
    }
  }
  if (th.error) body.push(errorNote(th.error, null))
  setKids(
    dlg.el,
    dialogFrame(t('th.title'), null, body, [
      status,
      h('button', { class: 'btn', type: 'button', onclick: () => dlg.el.close() }, t('btn.close')),
    ]),
  )
  // A switch made with the arrows re-renders the dialog (more than once): keep the keyboard on the dot now in use.
  if (th.keyed && !th.busy) {
    const on = dlg.el.querySelector('.theme-dot[aria-checked="true"]')
    if (on) on.focus()
  }
}

// ---------- pick commands (spec §3.13, ADR-0035) ----------
// A short command per tool that starts, each time, the account with the most quota left. The dialog lists every
// tool that has one or could have one; adding shows what the name would hide in the shell before it writes.
let pk = null
function pickOf(fam) {
  const e = Object.entries(S.state.pickCommands || {}).find(([, f]) => f === fam)
  return e ? e[0] : null
}
function pickFamilies() {
  return S.state.families.map((f) => f.id).filter((id) => pickOf(id) || S.state.pickOffers?.[id])
}
function openPick(fam) {
  closeMenu()
  pk = { focus: fam || null, busy: false, drafts: {}, confirm: {}, renaming: {}, error: null }
  showDialog('pick')
  renderPick()
  const input = fam && document.getElementById('pk-name-' + fam)
  if (input) input.focus()
}
// By the Pick Command's name, or by tool (the "Best to use now" card, spec §3.45).
async function startPick(name, fam = undefined) {
  if (BOOT.readOnly) {
    copyText(name, name)
    return
  }
  try {
    const r = await api('/api/pick/start', name ? { name } : { family: fam })
    const why =
      r.reason === 'most-room'
        ? t(r.expiring ? 'pk.why.expiring' : r.running ? 'pk.why.roomRunning' : 'pk.why.room', {
            n: String(r.pressure),
            w: r.window ? winTitle(r.window) + ' ' : '',
            running: String(r.running || 0),
          })
        : r.reason === 'tight'
          ? t('pk.why.tight', {
              n: String(r.pressure),
              w: r.window ? winTitle(r.window) + ' ' : '',
              limit: String(r.limit),
              longLimit: String(r.longLimit),
            })
          : t(r.reason === 'others-full' ? 'pk.why.othersFull' : 'pk.why.noData')
    // The start counts for the next pick (ADR-0083): the card and the Next mark move on at once.
    if (r.opened) {
      toast(t('pk.started', { terminal: TERM_NAMES[r.terminal] || r.terminal, ref: r.picked, why }))
      load({ silent: true })
      return
    }
    const cmd = name || 'sideby run ' + r.picked
    await copyText(cmd, cmd)
    toast(
      r.automation
        ? t('login.automation', { terminal: TERM_NAMES[r.terminal] || r.terminal })
        : t('login.failed'),
      { kind: 'info' },
    )
  } catch (e) {
    toast(e.message, { kind: 'fail' })
  }
}
// The dialog is the preview: a name that hides nothing is added at once; one that hides a command on PATH shows
// that first and needs a second click. A rename adds the new name, then removes the old one.
async function pickAdd(fam, name, shown, replaces) {
  pk.busy = true
  pk.error = null
  renderPick()
  try {
    let r = await api('/api/pick/add', { name, family: fam, confirm: Boolean(shown) })
    if (r.status === 'confirm' && !r.shadows)
      r = await api('/api/pick/add', { name, family: fam, confirm: true })
    if (r.status === 'confirm') pk.confirm[fam] = { name, shadows: r.shadows }
    else {
      const old = replaces && replaces !== name ? await api('/api/pick/remove', { name: replaces }) : null
      delete pk.renaming[fam]
      delete pk.drafts[fam]
      const later = S.state.shellSetup && !S.state.shellSetup.loaded
      pickToast(
        [r, old],
        t((old ? 'pk.renamed' : 'pk.added') + (later ? 'Setup' : ''), { name, old: replaces }),
      )
      await load({ silent: true })
    }
  } catch (e) {
    pk.error = e
  }
  if (!pk) return
  pk.busy = false
  if (dlg.kind === 'pick') renderPick()
}
async function pickRemove(name) {
  pk.busy = true
  pk.error = null
  renderPick()
  try {
    pickToast([await api('/api/pick/remove', { name })], t('pk.removed', { name }))
    await load({ silent: true })
  } catch (e) {
    pk.error = e
  }
  if (!pk) return
  pk.busy = false
  if (dlg.kind === 'pick') renderPick()
}
// The config is written first; a shell-init file sideby could not rewrite is said, not hidden behind "added".
function pickToast(results, done) {
  const failed = results
    .filter(Boolean)
    .flatMap((r) => (r.shellInitFiles || []).filter((f) => !f.ok).map((f) => f.message))
  if (failed.length) toast(t('pk.fileFailed', { msg: failed.join('; ') }), { kind: 'fail', duration: 12000 })
  else toast(done)
}
// A name field with what it would hide and its button; typing updates them in place, so the caret stays put.
function nameEditor(fam, info, initial, replaces) {
  const id = 'pk-name-' + fam
  const input = h('input', {
    id,
    type: 'text',
    class: 'mono',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    maxlength: '64',
    placeholder: t('pk.namePh'),
    disabled: pk.busy,
    'aria-describedby': id + '-hint',
  })
  input.value = pk.drafts[fam] !== undefined ? pk.drafts[fam] : initial || ''
  const offer = S.state.pickOffers?.[fam]
  const note = h('p', { class: 'note' })
  const go = h('button', { class: 'btn btn-sm btn-primary', type: 'button' })
  const shadowsOf = (n) => {
    const asked = pk.confirm[fam]
    return asked && asked.name === n ? asked.shadows : offer && n && n === offer.name ? offer.shadows : null
  }
  const sync = () => {
    const n = input.value.trim()
    const shadows = shadowsOf(n)
    note.hidden = !shadows
    note.textContent = shadows ? t('pk.shadows', { name: n, path: shadows, host: info.title }) : ''
    go.textContent = t(shadows ? 'pk.addAnyway' : replaces ? 'pk.save' : 'pk.add')
    go.disabled = pk.busy || !n || n === replaces
  }
  const add = () => {
    const n = input.value.trim()
    if (n && n !== replaces) pickAdd(fam, n, shadowsOf(n), replaces)
  }
  input.addEventListener('input', () => {
    pk.drafts[fam] = input.value
    sync()
  })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      add()
    }
  })
  go.addEventListener('click', add)
  sync()
  return [
    h('label', { class: 'field', for: id }, h('span', null, t('pk.nameLabel', { host: info.title })), input),
    h('p', { class: 'field-hint', id: id + '-hint' }, t('pk.hint', { host: info.title })),
    note,
    h(
      'div',
      { class: 'actions' },
      go,
      replaces
        ? h(
            'button',
            {
              class: 'btn btn-sm btn-ghost',
              type: 'button',
              disabled: pk.busy,
              onclick: () => {
                delete pk.renaming[fam]
                delete pk.drafts[fam]
                renderPick()
              },
            },
            t('btn.cancel'),
          )
        : null,
    ),
  ]
}
async function agyPickGroupSave(group) {
  pk.busy = true
  pk.error = null
  renderPick()
  try {
    await api('/api/agy/pick-group', { group })
    toast(t('pk.groupSaved', { group }))
    await load({ silent: true })
  } catch (e) {
    pk.error = e
  }
  if (!pk) return
  pk.busy = false
  if (dlg.kind === 'pick') renderPick()
}
function agyGroupEditor(fam, info) {
  if (fam !== 'agy' || !info.pickGroup) return null
  const seen = new Set(['Gemini Models', 'Claude and GPT models', info.pickGroup])
  for (const a of S.state.accounts || []) {
    if (a.family !== fam || a.quota?.status !== 'ok') continue
    for (const w of a.quota.windows || []) if (w.name) seen.add(w.name)
  }
  const groups = [...seen]
  if (BOOT.readOnly) return h('p', { class: 'muted small' }, t('pk.groupLabel') + colon() + info.pickGroup)
  const id = 'pk-group-' + fam
  const sel = selectMenu(
    { id, disabled: pk.busy, 'aria-label': t('pk.groupLabel') },
    groups.map((g) => h('option', { value: g, selected: g === info.pickGroup ? '' : null }, g)),
  )
  sel.value = info.pickGroup
  sel.addEventListener('change', () => {
    if (sel.value && sel.value !== info.pickGroup) agyPickGroupSave(sel.value)
  })
  return h(
    'div',
    { class: 'pk-group' },
    h('label', { class: 'field', for: id }, h('span', null, t('pk.groupLabel')), sel),
    h('p', { class: 'field-hint' }, t('pk.groupHint')),
  )
}
function renderPick() {
  if (!pk) return
  const body = [h('p', { class: 'muted small' }, t('pk.intro'))]
  const fams = pickFamilies()
  // Once a pick command exists, the line that makes terminals load it is the next step: first, not below the fold.
  const setupFirst = Object.keys(S.state.pickCommands || {}).length ? shellSetupNote() : null
  if (setupFirst) body.push(setupFirst)
  if (!fams.length) body.push(h('p', { class: 'note' }, t('pk.none')))
  for (const fam of fams) {
    const info = family(fam)
    const name = pickOf(fam)
    const head = h('div', { class: 'title-logo' }, badge(fam, 'sm'), h('b', null, info.title))
    const groupPick = agyGroupEditor(fam, info)
    if (name && pk.renaming[fam] && !BOOT.readOnly) {
      body.push(h('div', { class: 'pk-row' }, head, nameEditor(fam, info, name, name), groupPick))
      continue
    }
    if (name) {
      body.push(
        h(
          'div',
          { class: 'pk-row' },
          head,
          h(
            'p',
            { class: 'small' },
            h('code', { class: 'mono' }, name),
            ' ',
            t('pk.exists', { host: info.title }),
          ),
          h(
            'div',
            { class: 'actions' },
            h(
              'button',
              { class: 'btn btn-sm', type: 'button', disabled: pk.busy, onclick: () => startPick(name) },
              icon('terminal'),
              pickStartLabel(),
              h('code', { class: 'mono' }, name),
            ),
            BOOT.readOnly
              ? null
              : h(
                  'button',
                  {
                    class: 'btn btn-sm btn-ghost',
                    type: 'button',
                    disabled: pk.busy,
                    onclick: () => {
                      pk.renaming[fam] = true
                      renderPick()
                      const el = document.getElementById('pk-name-' + fam)
                      if (el) el.focus()
                    },
                  },
                  t('pk.rename'),
                ),
            BOOT.readOnly
              ? null
              : h(
                  'button',
                  {
                    class: 'btn btn-sm btn-ghost',
                    type: 'button',
                    disabled: pk.busy,
                    onclick: () => pickRemove(name),
                  },
                  t('pk.remove'),
                ),
          ),
          groupPick,
        ),
      )
      continue
    }
    if (BOOT.readOnly) continue
    body.push(
      h(
        'div',
        { class: 'pk-row' },
        head,
        nameEditor(fam, info, S.state.pickOffers[fam].name, null),
        groupPick,
      ),
    )
  }
  if (fams.length && !setupFirst)
    body.push(shellSetupNote() || h('p', { class: 'muted small' }, t('pk.newShell')))
  if (pk.error) body.push(errorNote(pk.error, null))
  setKids(
    dlg.el,
    dialogFrame(t('pk.title'), null, body, [
      h('button', { class: 'btn', type: 'button', onclick: () => dlg.el.close() }, t('btn.close')),
    ]),
  )
}
// Default launch arguments per Family (families.<id>.args, ADR-0097).
let fa = null
function openFamilyArgs() {
  closeMenu()
  fa = { busy: false, drafts: {}, error: null }
  showDialog('fargs')
  renderFamilyArgs()
}
async function saveFamilyArgs(fam, args, fromUndo = undefined) {
  if (!fa) return
  fa.busy = true
  fa.error = null
  renderFamilyArgs()
  try {
    const r = await api('/api/family/args', { family: fam, args })
    delete fa.drafts[fam]
    await load({ silent: true })
    if (r.changed) {
      const msg = r.after?.length
        ? t('fargs.saved', { host: r.title })
        : t('fargs.cleared', { host: r.title })
      toast(
        msg,
        fromUndo
          ? {}
          : { action: { label: t('toast.undo'), run: () => saveFamilyArgs(fam, r.before || [], true) } },
      )
    }
  } catch (e) {
    fa.error = e
  }
  if (!fa) return
  fa.busy = false
  if (dlg.kind === 'fargs') renderFamilyArgs()
}
function renderFamilyArgs() {
  if (!fa) return
  const body = [h('p', { class: 'muted small' }, t('fargs.intro'))]
  const fams = S.state?.families || []
  if (!fams.length) body.push(h('p', { class: 'note' }, t('fargs.none')))
  for (const info of fams) {
    const fam = info.id
    const cur = info.defaultArgs || []
    const curText = formatLaunchArgs(cur)
    const head = h('div', { class: 'title-logo' }, badge(fam, 'sm'), h('b', null, info.title))
    if (BOOT.readOnly) {
      body.push(
        h(
          'div',
          { class: 'pk-row' },
          head,
          h(
            'p',
            { class: 'small' },
            cur.length
              ? h('code', { class: 'mono' }, curText)
              : h('span', { class: 'muted' }, t('fargs.noneYet')),
          ),
        ),
      )
      continue
    }
    const id = 'fargs-in-' + fam
    const errId = id + '-err'
    const input = h('input', {
      id,
      type: 'text',
      class: 'mono',
      autocomplete: 'off',
      autocapitalize: 'none',
      spellcheck: 'false',
      placeholder: t('fargs.ph'),
      disabled: fa.busy,
      'aria-describedby': errId,
      'aria-invalid': 'false',
    })
    input.value = fa.drafts[fam] !== undefined ? fa.drafts[fam] : curText
    const errEl = h('p', { class: 'field-error', id: errId, role: 'alert' })
    const saveBtn = h('button', { class: 'btn btn-sm btn-primary', type: 'button' }, t('fargs.save'))
    const clearBtn = cur.length
      ? h(
          'button',
          {
            class: 'btn btn-sm btn-ghost',
            type: 'button',
            disabled: fa.busy,
            onclick: () => saveFamilyArgs(fam, []),
          },
          t('fargs.clear'),
        )
      : null
    const sync = () => {
      const parsed = parseLaunchArgs(input.value)
      if (!parsed.ok) {
        errEl.textContent = t(
          parsed.error === 'unclosed-quote' ? 'fargs.err.unclosedQuote' : 'fargs.err.trailingEscape',
        )
        input.setAttribute('aria-invalid', 'true')
        saveBtn.disabled = true
        return
      }
      errEl.textContent = ''
      input.setAttribute('aria-invalid', 'false')
      const same = JSON.stringify(parsed.args) === JSON.stringify(cur)
      saveBtn.disabled = fa.busy || same
    }
    const submit = () => {
      const parsed = parseLaunchArgs(input.value)
      if (!parsed.ok) {
        sync()
        return
      }
      if (JSON.stringify(parsed.args) !== JSON.stringify(cur)) saveFamilyArgs(fam, parsed.args)
    }
    input.addEventListener('input', () => {
      fa.drafts[fam] = input.value
      sync()
    })
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        submit()
      }
    })
    saveBtn.addEventListener('click', submit)
    sync()
    body.push(
      h(
        'div',
        { class: 'pk-row' },
        head,
        h(
          'label',
          { class: 'field', for: id },
          h('span', null, t('fargs.label', { host: info.title })),
          input,
        ),
        errEl,
        h('div', { class: 'actions' }, saveBtn, clearBtn),
      ),
    )
  }
  if (fa.error) body.push(errorNote(fa.error, null))
  setKids(
    dlg.el,
    dialogFrame(t('fargs.title'), null, body, [
      h('button', { class: 'btn', type: 'button', onclick: () => dlg.el.close() }, t('btn.close')),
    ]),
  )
}
// Short commands of one Account (spec §3.13): add one, rename or remove it. A terminal that loads shell-init picks
// the change up at its next prompt, so the page says that instead of "open a new terminal".
let al = null
function openAlias(a) {
  al = {
    ref: a.ref,
    family: a.family,
    editing: (a.aliases || []).length ? null : '',
    draft: null,
    busy: false,
    error: null,
  }
  showDialog('alias')
  renderAlias()
  const el = document.getElementById('al-name')
  if (el) el.focus()
}
function alAccount() {
  return S.state?.accounts.find((x) => x.ref === al.ref)
}
async function alSave(name, replaces) {
  al.busy = true
  al.error = null
  renderAlias()
  try {
    const r = await api(
      '/api/alias/set',
      replaces ? { account: al.ref, name, replaces } : { account: al.ref, name },
    )
    al.editing = null
    al.draft = null
    const later = S.state.shellSetup && !S.state.shellSetup.loaded
    pickToast(
      [r],
      t((replaces ? 'al.renamed' : 'al.added') + (later ? 'Setup' : ''), { name, old: replaces }),
    )
    await load({ silent: true })
  } catch (e) {
    al.error = e
  }
  if (!al) return
  al.busy = false
  if (dlg.kind === 'alias') renderAlias()
}
async function alRemove(name) {
  al.busy = true
  al.error = null
  renderAlias()
  try {
    const r = await api('/api/alias/remove', { name })
    const back = r.account
      ? Object.assign({ account: r.account, name }, r.args ? { args: r.args } : {})
      : null
    toast(
      t('al.removed', { name }),
      back
        ? {
            action: {
              label: t('ss.undo'),
              run: async () => {
                try {
                  await api('/api/alias/set', back)
                  await load({ silent: true })
                  if (dlg.kind === 'alias') renderAlias()
                } catch (e) {
                  toast(e.message, { kind: 'fail' })
                }
              },
            },
          }
        : undefined,
    )
    await load({ silent: true })
  } catch (e) {
    al.error = e
  }
  if (!al) return
  al.busy = false
  if (dlg.kind === 'alias') renderAlias()
}
// The field is built per render, but keeps what was typed in al.draft; Enter saves.
function alEditor(replaces) {
  const input = h('input', {
    id: 'al-name',
    type: 'text',
    class: 'mono',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    maxlength: '64',
    placeholder: t('al.namePh'),
    disabled: al.busy,
    'aria-describedby': 'al-name-hint',
  })
  input.value = al.draft !== null ? al.draft : replaces || ''
  const go = h(
    'button',
    { class: 'btn btn-sm btn-primary', type: 'button' },
    t(replaces ? 'pk.save' : 'pk.add'),
  )
  const hint = h('p', { class: 'field-hint', id: 'al-name-hint' }, t('al.hint'))
  // The same rule as the config (ALIAS_NAME), said in words while typing, so a bad name never reaches the server.
  const ok = (n) => /^[A-Za-z_][A-Za-z0-9_-]*$/.test(n)
  const sync = () => {
    const n = input.value.trim()
    const bad = Boolean(n) && !ok(n)
    hint.textContent = t(bad ? 'al.badName' : 'al.hint')
    hint.className = bad ? 'field-error' : 'field-hint'
    input.classList.toggle('invalid', bad)
    input.setAttribute('aria-invalid', bad ? 'true' : 'false')
    go.disabled = al.busy || !n || bad || n === replaces
  }
  const save = () => {
    const n = input.value.trim()
    if (n && ok(n) && n !== replaces) alSave(n, replaces)
  }
  input.addEventListener('input', () => {
    al.draft = input.value
    sync()
  })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      save()
    }
  })
  go.addEventListener('click', save)
  sync()
  return [
    h('label', { class: 'field', for: 'al-name' }, h('span', null, t('al.nameLabel')), input),
    hint,
    h(
      'div',
      { class: 'actions' },
      go,
      replaces || (alAccount() && (alAccount().aliases || []).length)
        ? h(
            'button',
            {
              class: 'btn btn-sm btn-ghost',
              type: 'button',
              disabled: al.busy,
              onclick: () => {
                al.editing = null
                al.draft = null
                renderAlias()
              },
            },
            t('btn.cancel'),
          )
        : null,
    ),
  ]
}
function renderAlias() {
  if (!al || dlg.kind !== 'alias') return
  const a = alAccount()
  if (!a) {
    dlg.el.close()
    return
  }
  const names = a.aliases || []
  const body = [h('p', { class: 'muted small' }, t('al.intro', { ref: a.ref }))]
  for (const n of names) {
    if (al.editing === n) {
      body.push(h('div', { class: 'pk-row' }, alEditor(n)))
      continue
    }
    const args = a.aliasArgs?.[n]
    body.push(
      h(
        'div',
        { class: 'pk-row' },
        h('p', { class: 'small' }, h('code', { class: 'mono' }, n + (args ? ' → ' + args.join(' ') : ''))),
        h(
          'div',
          { class: 'actions' },
          h(
            'button',
            { class: 'btn btn-sm', type: 'button', disabled: al.busy, onclick: () => copyText(n) },
            icon('copy'),
            t('al.copy'),
          ),
          h(
            'button',
            {
              class: 'btn btn-sm btn-ghost',
              type: 'button',
              disabled: al.busy || al.editing !== null,
              onclick: () => {
                al.editing = n
                al.draft = null
                renderAlias()
                const el = document.getElementById('al-name')
                if (el) el.focus()
              },
            },
            t('pk.rename'),
          ),
          h(
            'button',
            { class: 'btn btn-sm btn-ghost', type: 'button', disabled: al.busy, onclick: () => alRemove(n) },
            t('pk.remove'),
          ),
        ),
      ),
    )
  }
  if (al.editing === '') body.push(h('div', { class: 'pk-row' }, alEditor(null)))
  else if (al.editing === null)
    body.push(
      h(
        'div',
        { class: 'actions' },
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            disabled: al.busy,
            onclick: () => {
              al.editing = ''
              al.draft = null
              renderAlias()
              const el = document.getElementById('al-name')
              if (el) el.focus()
            },
          },
          t(names.length ? 'al.addAnother' : 'pk.add'),
        ),
      ),
    )
  body.push(shellSetupNote() || h('p', { class: 'muted small' }, t('al.live')))
  if (al.error) body.push(errorNote(al.error, null))
  setKids(
    dlg.el,
    dialogFrame(t('al.title', { ref: a.ref }), a.family, body, [
      h('button', { class: 'btn', type: 'button', onclick: () => dlg.el.close() }, t('btn.close')),
    ]),
  )
}
// New terminals load short commands only through one line in the shell's rc file (ADR-0036). Where a short command
// is added and that line is missing, say so and offer to add it: the line and the file shown are the preview.
let ssBusy = false
async function shellSetup(undo) {
  if (ssBusy) return
  ssBusy = true
  renderShellSetupHosts()
  try {
    const r = await api('/api/shell-init/setup', undo ? { undo: true } : {})
    if (r.status === 'added')
      toast(t('ss.added', { rc: r.rc }), { action: { label: t('ss.undo'), run: () => shellSetup(true) } })
    else if (r.status === 'removed') toast(t('ss.removed', { rc: r.rc }))
    await load({ silent: true })
  } catch (e) {
    toast(e.message, { kind: 'fail' })
  }
  ssBusy = false
  renderShellSetupHosts()
}
function renderShellSetupHosts() {
  if (dlg.kind === 'alias' && al) renderAlias()
  else if (dlg.kind === 'pick' && pk) renderPick()
  else if (dlg.kind === 'fargs' && fa) renderFamilyArgs()
  else if (dlg.kind === 'create' && nf && nf.result) renderCreate()
}
function shellSetupNote() {
  const ss = S.state.shellSetup
  if (!ss || ss.loaded || BOOT.readOnly) return null
  const line = ss.block.split('\n').find((l) => l.startsWith('eval '))
  return h(
    'div',
    { class: 'note note-warn ss-note', role: 'status' },
    h('div', { class: 'note-line' }, h('b', null, t('ss.title')), ' ', t('ss.body', { rc: ss.rc })),
    h('code', { class: 'mono note-line' }, line),
    h(
      'button',
      { class: 'btn btn-sm btn-primary', type: 'button', disabled: ssBusy, onclick: () => shellSetup(false) },
      ssBusy ? t('ss.adding') : t('ss.add', { rc: ss.rc }),
    ),
  )
}
// The label ends in a colon and the command name follows: a space after an English colon, none after a Chinese one.
function pickStartLabel() {
  const l = t('pk.start')
  return /[:：]$/.test(l) && lang !== 'zh' ? l + ' ' : l
}
// In a tool's group head: the button that starts the account with the most room, or the offer to add one.
function pickHead(fam) {
  if (famDisabled(fam)) return null
  const name = pickOf(fam)
  // On a narrow screen only the icon and the name stay; the words are in the hover text and the label.
  if (name)
    return h(
      'button',
      {
        class: 'btn btn-sm pick-btn',
        type: 'button',
        title: t('pk.startTip', { name, host: family(fam).title }),
        'aria-label': t('pk.startTip', { name, host: family(fam).title }),
        onclick: () => startPick(name),
      },
      icon('terminal'),
      h('span', { class: 'hide-sm pick-label' }, pickStartLabel()),
      h('code', { class: 'mono pick-cmd' }, name),
    )
  const offer = S.state.pickOffers?.[fam]
  if (!offer || BOOT.readOnly) return null
  // Short in the head ("Add cc"); what it does is in its hover text, so several groups do not repeat a sentence.
  const full = offer.name ? t('pk.offerShort', { name: offer.name }) + t('pk.offerMore') : t('pk.offerNoName')
  return h(
    'button',
    {
      class: 'link-btn small',
      type: 'button',
      'aria-label': full,
      'data-tip': full,
      onclick: () => openPick(fam),
    },
    offer.name ? t('pk.offerShort', { name: offer.name }) : t('pk.offerNoNameShort'),
  )
}

// Offered once on macOS (spec §3.31), when quota shows and the menu bar item is off; "No thanks" is for good.
function menubarHint() {
  if (BOOT.readOnly || prefs.mbHintDone) return null
  const st = li.menubar
  if (!st.status) {
    if (!st.loading && !st.error) loadLoginItem('menubar')
    return null
  }
  if (!st.status.supported || st.status.state !== 'off') return null
  if (!S.state.accounts.some((a) => a.quota && a.quota.status === 'ok')) return null
  const done = () => {
    prefs.mbHintDone = true
    savePrefs()
    renderBanners()
  }
  return h(
    'div',
    { class: 'banner', role: 'status' },
    h('div', null, h('b', null, t('mb.hintTitle') + ' '), t('mb.hintBody')),
    h(
      'div',
      { class: 'banner-actions' },
      h(
        'button',
        {
          class: 'btn btn-sm btn-primary',
          type: 'button',
          onclick: () => {
            done()
            autostartAsk(true, 'menubar')
          },
        },
        t('mb.hintYes'),
      ),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: done }, t('mb.hintNo')),
    ),
  )
}
function orcaPluginHint() {
  if (curPage !== 'accounts' || BOOT.readOnly || prefs.orcaPluginHintDone) return null
  if (!oc.data) {
    if (!oc.loading && !oc.error) loadOrcaStatus()
    return null
  }
  const p = oc.data.plugin
  if (!p || p.installed || !(p.orcaAvailable ?? oc.data.orca?.orcaInstalled) || !p.installCommand) return null
  const done = () => {
    prefs.orcaPluginHintDone = true
    savePrefs()
    renderBanners()
  }
  return h(
    'div',
    { class: 'banner', role: 'status', 'data-key': 'orca-plugin-banner' },
    h('div', null, h('b', null, t('orca.plugin.hintTitle') + ' '), t('orca.plugin.hintBody')),
    h(
      'div',
      { class: 'banner-actions' },
      h(
        'button',
        {
          class: 'btn btn-sm btn-primary',
          type: 'button',
          'data-key': 'orca-banner-install-btn',
          onclick: () => openOrcaPluginDialog('install'),
        },
        t('orca.plugin.install'),
      ),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: done }, t('orca.plugin.hintNo')),
    ),
  )
}
function renderBanners() {
  const out = []
  if (S.loadError && S.state)
    out.push(
      h(
        'div',
        { class: 'banner banner-fail', role: 'alert' },
        h('div', null, h('b', null, t('load.failedShort') + ' '), S.loadError.message),
        h(
          'button',
          { class: 'btn btn-sm', type: 'button', onclick: () => load({ check: !S.report }) },
          t('btn.retry'),
        ),
      ),
    )
  if (S.state) {
    if (BOOT.readOnly)
      out.push(
        h('div', { class: 'banner banner-quiet' }, h('div', { class: 'muted small' }, t('banner.readOnly'))),
      )
    const hint = handoffHint()
    if (hint)
      out.push(
        h(
          'div',
          { class: 'banner', role: 'status' },
          h('div', null, t('ah.hint', { ref: hint.ref, p: hint.pressure })),
          h(
            'div',
            { class: 'banner-actions' },
            h(
              'button',
              { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => setPage('handoff') },
              t('ah.setUp'),
            ),
            h(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                onclick: () => {
                  prefs.ahHintAt = Date.now()
                  savePrefs()
                  renderBanners()
                },
              },
              t('ah.dismiss'),
            ),
          ),
        ),
      )
    else {
      // About the accounts' quota, so it shows on the Accounts page only.
      const mb = curPage === 'accounts' ? menubarHint() : null
      if (mb) out.push(mb)
      else if (curPage === 'accounts') {
        const op = orcaPluginHint()
        if (op) out.push(op)
      }
    }
    // On every page until answered: whether API accounts may still take over (ADR-0046).
    const apiBanner = hpApiBanner()
    if (apiBanner) out.push(apiBanner)
    const rcBanner = remoteControlBanner()
    if (rcBanner) out.push(rcBanner)
    const inbBanner = inboundBanner()
    if (inbBanner) out.push(inbBanner)
    const nb = netBanner()
    if (nb) out.push(nb)
    const eb = expiredBanner()
    if (eb) out.push(eb)
    const errs = S.state.pluginErrors
    if (errs.length)
      out.push(
        h(
          'div',
          { class: 'banner banner-warn', role: 'status' },
          h(
            'div',
            null,
            h('b', null, tn('banner.plugins', errs.length) + ' '),
            t('banner.pluginsHint'),
            h(
              'ul',
              null,
              errs.map((e) => h('li', null, h('code', null, e.where), colon(), e.message)),
            ),
          ),
        ),
      )
  }
  patch($('banners'), out)
  growInboundBanner()
  growExpiredBanner()
}
// One banner while any Account's sign-in has expired (ADR-0071), on the Accounts page. Its text and button change
// only when the list of expired Accounts does, so a refresh with the same answer redraws nothing. It grows in when it
// appears and shrinks away when the last one is signed in again.
const exb = { el: undefined }
function expiredBanner() {
  const list = S.state ? expiredLogins(visibleAccounts()).filter((a) => !a.loginProblem?.signedInAt) : []
  if (curPage !== 'accounts' || !list.length) return expiredBannerKept()
  const refs = list.map((a) => a.ref)
  const attrs = { class: 'banner banner-warn', role: 'status', 'data-key': 'exp-banner' }
  const text = h('div', null, tn('exp.banner', refs.length, { refs: refList(refs) }))
  if (BOOT.readOnly) return h('div', attrs, text)
  return h(
    'div',
    attrs,
    text,
    h(
      'div',
      { class: 'banner-actions' },
      list.slice(0, 3).map((a, i) =>
        h(
          'button',
          {
            class: 'btn btn-sm' + (i === 0 ? ' btn-primary' : ''),
            type: 'button',
            onclick: () => signIn(a),
          },
          list.length > 1 ? t('exp.signInRef', { ref: a.ref }) : t('exp.signIn'),
        ),
      ),
    ),
  )
}
function expiredBannerKept() {
  const old = $('banners').querySelector('[data-key="exp-banner"]')
  if (!(old instanceof HTMLElement) || old.dataset.gone || REDUCED) return null
  // Another render while it shrinks keeps it, so it is not cut short.
  if (old.dataset.leaving) return old
  old.dataset.leaving = '1'
  old.style.pointerEvents = 'none'
  old.animate(bannerFrames(old).reverse(), { duration: 180, easing: 'ease-in-out', fill: 'forwards' })
  setTimeout(() => {
    old.dataset.gone = '1'
    renderBanners()
  }, 180)
  return old
}
function growExpiredBanner() {
  const el = $('banners').querySelector('[data-key="exp-banner"]:not([data-leaving])')
  if (el === exb.el) return
  if (el && exb.el !== undefined && !REDUCED)
    el.animate(bannerFrames(el), { duration: 180, easing: 'ease-out' })
  exb.el = el
}

function renderAll() {
  renderTop()
  renderBanners()
  renderSummary()
  renderFamilyFilter()
  renderAccounts()
  renderCheckup()
  renderPageChrome()
}
// A load that starts while another runs is queued, never dropped, so a change made meanwhile (a new
// account, a fix) always ends up on screen; and only the newest response is ever rendered. A silent load is a
// background refresh: no spinner, and its render waits while the viewer is busy (see uiBusy).
let loadSeq = 0
let queued = null
async function load(opts = undefined) {
  opts = opts || {}
  if (S.loading) {
    queued = {
      check: Boolean(queued?.check || opts.check),
      announce: Boolean(queued?.announce || opts.announce),
      silent: Boolean((queued ? queued.silent : true) && opts.silent),
    }
    return
  }
  const seq = ++loadSeq
  S.loading = true
  S.silent = Boolean(opts.silent)
  S.lastTry = Date.now()
  renderTop()
  let state = null
  let error = null
  try {
    state = await api('/api/state')
  } catch (e) {
    error = e
  }
  if (seq === loadSeq) {
    if (state) {
      if (!S.state) {
        ui.fade = true
        S.firstAt = Date.now()
      }
      S.state = state
      S.loadError = null
      S.loadedAt = Date.now()
      // The server now runs another build (sideby was reinstalled and restarted): this page's script is old.
      if (state.build && BOOT.build && state.build !== BOOT.build && !S.newBuild) {
        S.newBuild = true
        if (uiBusy()) toast(t('toast.updated'))
      }
      // A read-only Panel never records checks, so keep the result of its own last check over the disk.
      if (!BOOT.readOnly || !S.history) S.history = state.history || null
      adoptPanel(state.panel)
    } else if (!error.network) S.loadError = error // a lost connection has its own notice
  }
  S.loading = false
  S.silent = false
  const next = queued
  queued = null
  if (next) return load(next)
  if (opts.silent && uiBusy()) {
    S.pending = true
    renderTop()
  } else {
    S.pending = false
    renderAll()
  }
  if (opts.announce) {
    if (state) toast(t('toast.refreshed'))
    else toast(t('toast.refreshFailed', { msg: error.message }), { kind: 'fail' })
  }
  if (S.state && opts.check) runCheck()
  resetFromHash()
  reloadForNewBuild()
}
// Reloads into the new build once the viewer is not in the middle of something (a dialog, a form, a selection).
// The update dialog and the version popover describe the old build, so they do not hold the reload back.
function reloadForNewBuild() {
  if (!S.newBuild) return
  const updateView = (dlg.kind === 'update' && Boolean(dlg.el?.open)) || menu.kind === 'version'
  if (
    reloadForBuild({
      newBuild: true,
      busy: uiBusy(),
      working: Boolean(S.fixing || S.checking || dlg.busy || up?.autoBusy),
      updateView,
    })
  )
    location.reload()
}
// Once a second: the "Updated" age ticks, a deferred render lands once the viewer is done, and the state
// reloads on schedule while the page is visible.
function tick() {
  renderUpdated()
  reloadForNewBuild()
  sessionsTick()
  messagesTick()
  if (document.visibilityState !== 'visible' || !S.state) return
  watchChanges()
  if (Date.now() - sc.kept >= SIDE_KEPT_MS) void sideKeptLook()
  void hpLook()
  if (S.pending && !S.loading && !uiBusy()) {
    S.pending = false
    renderAll()
  }
  const now = Date.now()
  // An Account still being read is asked for again soon, so it fills in without waiting for the next round.
  // For half a minute: the server says "took too long" after a minute, which the normal round then shows.
  const pending = S.state.accounts.some((a) => a.pending || a.usagePending || a.refreshing)
  if (!pending) S.pendingSince = 0
  else if (!S.pendingSince) S.pendingSince = now
  // A Host being asked for its Quota behind the kept answer (spec §3.26): its row takes the new numbers as soon as
  // they land, without waiting for the next round. For half a minute, as above: an ask ends after 20 s.
  const asking = (S.state.quotaAsking || []).length > 0
  if (!asking) S.askingSince = 0
  else if (!S.askingSince) S.askingSince = now
  const every =
    pending && now - S.pendingSince < 30_000
      ? PENDING_MS
      : asking && now - S.askingSince < 30_000
        ? ASKING_MS
        : now < S.fastUntil
          ? FAST_MS
          : AUTO_MS
  if (!S.loading && !conn.lost && !S.fixing && !S.checking && !dlg.busy && now - S.lastTry >= every)
    load({ silent: true })
}
// One request held open while the page is visible: the server answers it when a Quota file changes, and the page
// reads its state at once. Not through api(): a request this page stops when hidden is not a lost connection.
async function watchChanges() {
  if (chg.ctl || chg.off || conn.lost || document.visibilityState !== 'visible' || Date.now() < chg.retryAt)
    return
  const ctl = new AbortController()
  chg.ctl = ctl
  let res = null
  let data = null
  try {
    res = await fetch(BOOT.basePath + '/api/changes' + (chg.seq === null ? '' : '?since=' + chg.seq), {
      cache: 'no-store',
      signal: ctl.signal,
    })
    if (res.ok) data = await res.json()
  } catch {}
  chg.ctl = null
  if (res && res.status === 404) {
    chg.off = true
    chg.watching = false
    renderUpdated()
    return
  }
  if (!data || typeof data.seq !== 'number') {
    if (!ctl.signal.aborted) chg.retryAt = Date.now() + 5000
    return
  }
  chg.seq = data.seq
  if (chg.watching !== Boolean(data.watching)) {
    chg.watching = Boolean(data.watching)
    renderUpdated()
  }
  if (!data.watching) chg.retryAt = Date.now() + 60000
  if (data.changed) quotaChanged()
  watchChanges()
}
// A Quota file changed: read now, or, while a check, a fix or a dialog's work runs, at the first tick after it.
function quotaChanged() {
  if (!conn.lost && !S.fixing && !S.checking && !dlg.busy) load({ silent: true })
  else S.lastTry = 0
}
// Coming back to the page refreshes at once.
function wake() {
  // Back from the vendor's page a Limit Reset is used on: that account's quota is asked once (ADR-0072).
  if (resetJump.ref && resetJump.away) {
    resetReturned()
    return
  }
  if (document.visibilityState !== 'visible' || !S.state || S.loading || conn.lost) return
  if (Date.now() - S.lastTry > 3000) load({ silent: true })
}

// ---------- updates (spec §3.23, ADR-0021) ----------
// A label in the header only when a newer sideby exists; the footer version opens the same dialog any time, with
// the Auto Update switch. Updating is one plan shown first and one click; afterwards the page waits for the new
// build and reloads (a background Panel restarts itself, a Portal loads the new code by itself).
let up = null
function updState() {
  return BOOT.updates && S.state ? S.state.update || null : null
}
// The skill agents read is part of the version (spec §3.23): behind a current CLI it is the one thing to update.
const isLocal = (u) => u.method.kind === 'local'
// A Local Build the Panel can leave for npm itself (ADR-0024): then that switch is the update, not a command.
const leavesLocal = (u) => canLeaveLocal(u, BOOT.readOnly)
const skillOld = (u) => !!(u && !u.available && !isLocal(u) && u.skillUpdate?.outdated)
const skillDue = (u) => skillOld(u) && u.skillUpdate.canRun
const orcaOld = (u) =>
  !!(u && !u.available && !isLocal(u) && (u.orcaPluginUpdate?.outdated || u.orcaPluginUpdate?.sourceMoved))
const orcaDue = (u) => !!(orcaOld(u) && u.orcaPluginUpdate.outdated && u.orcaPluginUpdate.canRun)
const orcaFor = (u) => u.orcaPluginUpdate?.installed || t('upd.orcaNoVer')
function skillFor(u) {
  // Only a skill for an older sideby is behind; one for a newer sideby means the CLI is the one to update.
  const older = (a, b) => {
    const p = (x) => String(x).split(/[.+-]/).slice(0, 3).map(Number)
    const x = p(a),
      y = p(b)
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]
    return false
  }
  const v = u.skillUpdate.installed.find((x) => x !== u.current && (x === null || older(x, u.current)))
  return v ? v : t('upd.skillNoVer')
}
// Why sideby cannot do something itself, in the viewer's language; the English reason when the code is unknown.
const why = (o) => (o?.reasonCode ? t('why.' + o.reasonCode, { at: o.reasonAt || '' }) : o?.reason || '')
const offText = (u) =>
  u.checksOffCode
    ? t('off.' + u.checksOffCode, { why: u.checksOff })
    : t('upd.checksOff', { why: u.checksOff })
function renderUpdateButton() {
  const b = $('update')
  const u = updState()
  // The version the page runs, a pill after the name; it opens the same dialog (with "Check for updates"), and
  // takes a dot while a newer version waits.
  const v = $('ver-top')
  v.hidden = !BOOT.version
  if (!v.hidden) {
    const newer = !!(u && (u.available || skillDue(u) || orcaDue(u)))
    v.textContent = verLabel()
    v.classList.toggle('has-update', newer)
    if (v instanceof HTMLButtonElement) v.disabled = !BOOT.updates
    let tip = ''
    if (BOOT.updates) {
      if (u?.available) tip = t('upd.labelLong', { v: u.latest, cur: u.current })
      else if (skillDue(u)) tip = t('upd.skillLabelLong', { s: skillFor(u), cur: u.current })
      else if (orcaDue(u)) tip = t('upd.orcaLabelLong', { s: orcaFor(u), cur: u.current })
      else tip = t('upd.verTitle', { v: BOOT.version })
    }
    v.title = tip
    if (tip) v.setAttribute('aria-label', tip)
    else v.removeAttribute('aria-label')
  }
  b.hidden = !(u && (u.available || skillDue(u) || orcaDue(u)))
  if (!b.hidden) {
    let long = t('upd.orcaLabelLong', { s: orcaFor(u), cur: u.current })
    let label = t('upd.orcaLabel')
    if (u.available) {
      long = t('upd.labelLong', { v: u.latest, cur: u.current })
      label = t('upd.label', { v: u.latest })
    } else if (skillDue(u)) {
      long = t('upd.skillLabelLong', { s: skillFor(u), cur: u.current })
      label = t('upd.skillLabel')
    }
    setKids(b, [icon('arrowUp'), h('span', null, label)])
    b.setAttribute('aria-label', long)
    b.title = long
  }
  if (dlg.kind === 'update' && up && !up.busy) renderUpdate()
  if (!vp.checking) renderVerPop()
}
function openUpdate() {
  if (!BOOT.updates) return
  up = {
    busy: false,
    error: null,
    done: null,
    confirming: null,
    unknown: null,
    changed: false,
    skillDone: false,
    skillChanged: false,
    orcaDone: false,
    orcaChanged: false,
    orcaResult: null,
    autoPlan: null,
    autoBusy: false,
    waitUntil: 0,
    checking: false,
    checked: false,
  }
  showDialog('update')
  renderUpdate()
}
async function updRun() {
  const u = updState()
  if (!u) return
  up.busy = true
  dlg.busy = true
  up.error = null
  up.unknown = null
  renderUpdate()
  const target = u.latest
  const free = () => {
    up.busy = false
    dlg.busy = false
  }
  await codeSwap({
    send: () => api('/api/update', { confirm: true, version: target }),
    landed: () => {
      const now = updState()
      return now ? now.current === target : null
    },
    // The answer was cut: say only that it is being confirmed, never "updated", until the state shows it.
    confirming: () => {
      free()
      up.confirming = target
      renderUpdate()
    },
    done: (r) => {
      free()
      up.confirming = null
      if (r && !r.updated) {
        // The registry names another version than the dialog showed: show the new plan and let the person look again.
        Object.assign(S.state.update, {
          latest: r.latest,
          available: r.available,
          command: r.command,
          canRun: r.canRun,
          releaseNotes: r.releaseNotes,
          method: r.method,
        })
        up.changed = true
        renderUpdate()
        return false
      }
      up.done = r || { updated: true, latest: target }
      up.waitUntil = Date.now() + 20000
      renderUpdate()
      return true
    },
    stuck: () => {
      up.waitUntil = 0
      renderUpdate()
    },
    fail: (e) => {
      free()
      up.confirming = null
      up.error = e
      renderUpdate()
    },
    unknown: () => {
      free()
      up.confirming = null
      up.unknown = target
      renderUpdate()
    },
  })
}
// The CLI is current and the skill is behind: update the skill alone, as sideby update --skill --yes does.
async function updSkillRun() {
  up.busy = true
  dlg.busy = true
  up.error = null
  up.skillChanged = false
  renderUpdate()
  try {
    const r = await api('/api/update', { confirm: true, skill: true })
    if (r.skillUpdated) {
      up.skillDone = true
      toast(t('upd.skillDoneOnly'))
      // The health check still lists the old skill: check again so its Findings go.
      if ((findingsNow() || []).some((f) => f.code === 'skill.outdated')) runCheck()
    } else up.skillChanged = true
    await load({ silent: true })
  } catch (e) {
    up.error = e
  }
  up.busy = false
  dlg.busy = false
  renderUpdate()
}
// WHY: standalone Orca plugin catch-up when the CLI is already current (ADR-0119).
async function updOrcaRun() {
  up.busy = true
  dlg.busy = true
  up.error = null
  up.orcaChanged = false
  up.orcaResult = null
  renderUpdate()
  try {
    const r = await api('/api/update', { confirm: true, orcaPlugin: true })
    if (r.changed) up.orcaChanged = true
    else if (r.orcaPluginUpdated === true || r.orcaPluginStatus === 'up-to-date') {
      up.orcaDone = true
      toast(t('upd.orcaDoneOnly'))
    } else up.orcaResult = r
    await load({ silent: true })
  } catch (e) {
    up.error = e
  }
  up.busy = false
  dlg.busy = false
  renderUpdate()
}
// The version pill opens a small popover, not the dialog: the version, whether it is the newest, "Check for
// updates" in place, and the way into the dialog when there is something to do (update, Auto Update).
const vp = { checking: false, checked: false, error: null }
function openVerPop(anchor) {
  if (!BOOT.updates) return
  vp.checked = false
  vp.error = null
  openPopover(anchor, 'version', t('upd.title'), verPopKids)
}
function renderVerPop() {
  refreshPopover('version')
}
// Where an update fails (spec §3.28): the AI checks the network, the proxy and the install method, and fixes them.
function updAskKids(err) {
  if (BOOT.readOnly) return []
  const go = () => {
    closeMenu()
    if (dlg.el?.open) dlg.el.close()
    openAsk({ task: 'update', context: { updateError: err.message, version: BOOT.version } })
  }
  return [
    h(
      'p',
      { class: 'small', 'data-enter': 'upd-ai' },
      h('button', { class: 'link-btn small', type: 'button', onclick: go }, icon('bot'), ' ', t('upd.askAi')),
    ),
  ]
}
// A Local Build (ADR-0024) names its commit, with + when the working tree had changes, so the viewer can tell
// which code they are looking at.
function verLabel() {
  const l = BOOT.local
  return 'v' + BOOT.version + (l ? '-dev' + (l.commit ? ' · ' + l.commit + (l.dirty ? '+' : '') : '') : '')
}
function verPopKids() {
  const u = updState()
  const toDialog = () => {
    closeMenu()
    openUpdate()
  }
  const kids = [h('b', null, 'sideby ' + verLabel())]
  if (BOOT.local)
    kids.push(
      h(
        'p',
        { class: 'muted small' },
        t(BOOT.local.dirty ? 'upd.localDirty' : 'upd.local', {
          at: BOOT.local.builtAt ? clock(BOOT.local.builtAt) : '',
        }),
      ),
    )
  let status = null
  if (!u) status = t('upd.loading')
  else if (u.available || skillOld(u) || orcaOld(u)) status = null
  else if (vp.checked && u.latest) status = t('upd.latestNow')
  else if (u.checksOff) status = offText(u)
  else if (u.latest)
    status = t('upd.latest') + (u.checkedAt ? ' · ' + t('upd.checked', { ago: ago(u.checkedAt) }) : '')
  else status = t('upd.notYet')
  if (status) kids.push(h('p', { class: 'muted small' }, status))
  if (u?.available) {
    kids.push(
      h(
        'p',
        { class: 'small' },
        t('upd.available', { v: u.latest }),
        ' ',
        h('a', { href: u.releaseNotes, target: '_blank', rel: 'noopener noreferrer' }, t('upd.notes')),
      ),
    )
    if (!(isLocal(u) && leavesLocal(u)))
      kids.push(
        h(
          'div',
          { class: 'popover-actions' },
          h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: toDialog }, t('upd.open')),
        ),
      )
  } else if (skillOld(u) || orcaOld(u)) {
    if (skillOld(u)) kids.push(h('p', { class: 'small' }, t('upd.skillBehind', { s: skillFor(u) })))
    if (orcaOld(u)) kids.push(h('p', { class: 'small' }, t('upd.orcaBehind', { s: orcaFor(u) })))
    kids.push(
      h(
        'div',
        { class: 'popover-actions' },
        h(
          'button',
          {
            class: 'btn btn-sm' + (skillDue(u) || orcaDue(u) ? ' btn-primary' : ''),
            type: 'button',
            onclick: toDialog,
          },
          t('upd.open'),
        ),
      ),
    )
  } else if (!BOOT.readOnly) {
    kids.push(
      h(
        'div',
        { class: 'popover-actions' },
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            disabled: vp.checking,
            'aria-busy': vp.checking ? 'true' : null,
            onclick: verPopCheck,
          },
          vp.checking ? spinner() : icon('refresh'),
          vp.checking ? t('upd.checking') : t('upd.check'),
        ),
      ),
    )
  }
  if (vp.error) kids.push(errorNote(vp.error, null), ...updAskKids(vp.error))
  if (u?.orcaPluginNotice) {
    kids.push(h('p', { class: 'note note-warn small' }, u.orcaPluginNotice.message))
    if (u.orcaPluginNotice.command) kids.push(codeCopy(u.orcaPluginNotice.command))
  }
  const sw = localSwitchKids(u)
  if (sw) kids.push(sw)
  if (u && !BOOT.readOnly && !isLocal(u))
    kids.push(
      h(
        'p',
        { class: 'muted small popover-foot' },
        t(u.auto ? 'upd.autoIsOn' : 'upd.autoIsOff'),
        ' · ',
        h('button', { class: 'link-btn', type: 'button', onclick: toDialog }, t('upd.settings')),
      ),
    )
  return kids
}
// The switch between a Local Build and the npm package (ADR-0024), only where the state offers it: the other side,
// one button. After the switch the page waits for the server to run the new build and reloads into it.
const vs = { busy: false, to: null, stuck: false, unknown: false, error: null }
function localSwitchKids(u) {
  const ls = u?.localSwitch
  if (!ls || BOOT.readOnly) return null
  // While it switches the state already shows the other side; keep the words of the side clicked.
  const toNpm = vs.busy ? vs.to === 'npm' : ls.running === 'local'
  if (!toNpm && !ls.local) return null
  const l = ls.local
  const build = l ? l.version + '-dev · ' + (l.commit || '?') + (l.dirty ? '+' : '') : ''
  const kids = [
    h(
      'p',
      { class: 'muted small' },
      toNpm ? t('loc.toNpmHint') : t('loc.toLocalHint', { b: build, at: l.builtAt ? clock(l.builtAt) : '' }),
    ),
  ]
  if (vs.stuck || vs.unknown) {
    kids.push(h('p', { class: 'small' }, t(vs.stuck ? 'loc.stuck' : 'loc.unconfirmed')))
    kids.push(
      h(
        'div',
        { class: 'popover-actions' },
        h(
          'button',
          { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => location.reload() },
          icon('refresh'),
          t('loc.reload'),
        ),
      ),
    )
  } else {
    const newer = toNpm && u.available && u.latest
    kids.push(
      h(
        'div',
        { class: 'popover-actions' },
        h(
          'button',
          {
            class: 'btn btn-sm' + (newer ? ' btn-primary' : ''),
            type: 'button',
            disabled: vs.busy,
            'aria-busy': vs.busy ? 'true' : null,
            onclick: () => localSwitchTo(toNpm ? 'npm' : 'local'),
          },
          vs.busy ? spinner() : icon('swap'),
          vs.busy
            ? t('loc.switching')
            : newer
              ? t('loc.toNpmV', { v: u.latest })
              : t(toNpm ? 'loc.toNpm' : 'loc.toLocal'),
        ),
      ),
    )
  }
  if (vs.error) kids.push(errorNote(vs.error, null))
  return h('div', { class: 'popover-foot' }, kids)
}
function renderSwitch() {
  renderVerPop()
  if (dlg.kind === 'update' && up) renderUpdate()
}
async function localSwitchTo(to) {
  vs.busy = true
  vs.to = to
  vs.error = null
  vs.stuck = false
  vs.unknown = false
  renderSwitch()
  await codeSwap({
    send: () => api('/api/local', { to, confirm: true }),
    landed: () => {
      const now = updState()
      return now?.localSwitch ? now.localSwitch.running === to : null
    },
    confirming: () => {},
    done: () => true,
    stuck: () => {
      vs.busy = false
      vs.stuck = true
      renderSwitch()
    },
    fail: (e) => {
      vs.busy = false
      vs.error = e
      renderSwitch()
    },
    unknown: () => {
      vs.busy = false
      vs.unknown = true
      renderSwitch()
    },
  })
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// Reads the state; true when this read answered (a cut connection or a load already running leaves the old state).
async function readState() {
  const before = S.loadedAt
  try {
    await load({ silent: true })
  } catch {}
  return S.loadedAt !== before
}
// A request that may swap the server's code (runCodeSwap): each wait is 20 s, read every 1.5 s.
function codeSwap(o) {
  return runCodeSwap(
    Object.assign(
      {
        readState,
        newBuild: () => !!S.newBuild,
        reload: () => location.reload(),
        now: () => Date.now(),
        pause,
        windowMs: 20000,
        pollMs: 1500,
      },
      o,
    ),
  )
}
async function verPopCheck() {
  vp.checking = true
  vp.error = null
  renderVerPop()
  try {
    await api('/api/update', {})
    await load({ silent: true })
    vp.checked = true
  } catch (e) {
    vp.error = e
  }
  vp.checking = false
  renderVerPop()
  const b = menu.el?.querySelector('.popover-actions button')
  if (b) b.focus()
}
// "Check for updates": asks the registry now (the daily check only runs once a day), then shows the answer.
async function updCheck() {
  up.checking = true
  up.error = null
  renderUpdate()
  try {
    await api('/api/update', {})
    await load({ silent: true })
    up.checked = true
  } catch (e) {
    up.error = e
  }
  up.checking = false
  renderUpdate()
}
async function updAuto(on) {
  up.autoBusy = true
  up.error = null
  renderUpdate()
  try {
    const r = await api('/api/update/settings', { auto: on })
    up.autoPlan = r.changed ? { auto: on, file: r.file } : null
  } catch (e) {
    up.error = e
  }
  up.autoBusy = false
  renderUpdate()
}
async function updAutoSave() {
  if (!up.autoPlan) return
  up.autoBusy = true
  renderUpdate()
  try {
    await api('/api/update/settings', { auto: up.autoPlan.auto, confirm: true })
    toast(t(up.autoPlan.auto ? 'upd.autoOnSaved' : 'upd.autoOffSaved'))
    up.autoPlan = null
    await load({ silent: true })
  } catch (e) {
    up.error = e
  }
  up.autoBusy = false
  renderUpdate()
}
// The installed sideby skill follows the CLI (spec §3.23): one quiet line when the Update brings it along, the
// reason and the command only when sideby may not.
function updSkill(u) {
  const s = u.skillUpdate
  if (!s?.outdated) return []
  if (s.canRun) return [h('p', { class: 'muted small' }, t('upd.skillToo'))]
  return [h('p', { class: 'small' }, t('upd.skillManaged', { why: why(s) })), codeCopy(s.command)]
}
function updOrca(u) {
  const o = u.orcaPluginUpdate
  if (!o) return []
  if (o.canRun) return [h('p', { class: 'muted small' }, t('upd.orcaToo'))]
  return [h('p', { class: 'small' }, t('upd.orcaMoved')), codeCopy(o.command)]
}
// What a person runs by hand, behind a click: the default path is the button.
function updManual(cmds) {
  return h('details', { class: 'tune-details' }, h('summary', null, t('upd.manual')), cmds)
}
function renderUpdate() {
  if (!up || dlg.kind !== 'update') return
  const u = updState()
  const body = []
  if (!u) {
    body.push(h('p', { class: 'muted' }, spinner(), ' ', t('upd.loading')))
    setKids(dlg.el, dialogFrame(t('upd.title'), null, body, null))
    return
  }
  body.push(h('p', null, t('upd.current', { v: u.current })))
  // While an Update runs, is being confirmed or could not be, the dialog offers nothing else to start.
  const swapping = Boolean(up.done || up.confirming || up.unknown)
  if (up.confirming) {
    body.push(h('p', { class: 'muted small' }, spinner(), ' ', t('upd.confirming', { v: up.confirming })))
  } else if (up.unknown) {
    body.push(h('p', { class: 'note note-warn' }, t('upd.unconfirmed', { v: up.unknown })))
  } else if (up.done) {
    body.push(h('p', { class: 'note' }, t('upd.done', { v: up.done.latest })))
    body.push(
      h(
        'p',
        { class: 'muted small' },
        Date.now() > up.waitUntil ? t('upd.restartHint') : [spinner(), ' ', t('upd.reloading')],
      ),
    )
    if (up.done.skillUpdated) body.push(h('p', { class: 'small' }, t('upd.skillDone')))
    else if (up.done.skillSyncStarted) body.push(h('p', { class: 'muted small' }, t('upd.skillSyncing')))
    else body.push(...updSkill(u))
    if (up.done.orcaPluginUpdated)
      body.push(
        h('p', { class: 'small' }, up.done.orcaPluginMessage || 'Orca sideby-sessions plugin updated.'),
      )
    else if (up.done.orcaPluginUpdated === false && up.done.orcaPluginMessage) {
      body.push(h('p', { class: 'note note-warn small' }, up.done.orcaPluginMessage))
      if (
        !BOOT.readOnly &&
        (up.done.orcaPluginStatus === 'approval-required' || up.done.orcaPluginStatus === 'source-moved')
      ) {
        body.push(
          h(
            'p',
            null,
            h(
              'button',
              {
                class: 'btn btn-sm btn-primary',
                type: 'button',
                onclick: () =>
                  up.done.orcaPluginStatus === 'source-moved'
                    ? openOrcaPluginDialog('install')
                    : runOrcaPluginUpdateClick(),
              },
              t(
                up.done.orcaPluginStatus === 'source-moved'
                  ? 'orca.plugin.reconnect'
                  : 'orca.plugin.reviewApprove',
              ),
            ),
          ),
        )
      }
      if (up.done.orcaPluginApprovalCommand) body.push(codeCopy(up.done.orcaPluginApprovalCommand))
    }
  } else if (up.skillDone && !skillOld(u) && !orcaOld(u)) {
    body.push(h('p', { class: 'note' }, t('upd.skillDoneOnly')))
  } else if (up.orcaDone && !orcaOld(u) && !skillOld(u)) {
    body.push(h('p', { class: 'note' }, t('upd.orcaDoneOnly')))
  } else if (u.available && isLocal(u) && (leavesLocal(u) || vs.busy || vs.stuck || vs.unknown)) {
    // A Local Build the Panel can leave (ADR-0024): switching to the release is the update, and brings the skill.
    body.push(
      h(
        'p',
        null,
        t('upd.localSwitch', { v: u.latest }),
        ' ',
        h('a', { href: u.releaseNotes, target: '_blank', rel: 'noopener noreferrer' }, t('upd.notes')),
      ),
    )
    if (vs.busy) body.push(h('p', { class: 'muted small' }, spinner(), ' ', t('upd.reloading')))
    if (vs.stuck) body.push(h('p', { class: 'note' }, t('loc.stuck')))
    if (vs.unknown) body.push(h('p', { class: 'note note-warn' }, t('loc.unconfirmed')))
    if (vs.error) body.push(errorNote(vs.error, null))
    body.push(updManual([h('p', { class: 'small' }, t('upd.localManual')), codeCopy(u.command)]))
  } else if (u.available && isLocal(u)) {
    // A Local Build (ADR-0024): one way back to npm, which brings the skill along.
    body.push(
      h(
        'p',
        null,
        t('upd.localAvail', { v: u.latest }),
        ' ',
        h('a', { href: u.releaseNotes, target: '_blank', rel: 'noopener noreferrer' }, t('upd.notes')),
      ),
    )
    body.push(codeCopy(u.command))
  } else if (u.available) {
    if (up.changed) body.push(h('p', { class: 'note note-warn' }, t('upd.changed', { v: u.latest })))
    body.push(
      h(
        'p',
        null,
        h('b', null, t('upd.available', { v: u.latest })),
        ' ',
        h('a', { href: u.releaseNotes, target: '_blank', rel: 'noopener noreferrer' }, t('upd.notes')),
      ),
    )
    if (u.canRun) {
      body.push(...updSkill(u), ...updOrca(u))
      body.push(h('p', { class: 'muted small' }, t('upd.after')))
      body.push(updManual([h('p', { class: 'small' }, t('upd.runs')), codeCopy(u.command)]))
    } else {
      body.push(h('p', { class: 'note note-warn' }, t('upd.cannot', { why: why(u.method) || u.method.kind })))
      body.push(codeCopy(u.command))
      // An install by hand leaves the skill behind; sideby update (or Auto Update) brings it along afterwards.
      const s = u.skillUpdate
      if (s?.outdated && s.canRun) body.push(h('p', { class: 'muted small' }, t('upd.skillLater')))
      else body.push(...updSkill(u))
    }
  } else if (skillOld(u) || orcaOld(u)) {
    if (skillOld(u)) {
      if (up.skillChanged) body.push(h('p', { class: 'note note-warn' }, t('upd.skillChanged')))
      const s = u.skillUpdate
      body.push(h('p', null, h('b', null, t('upd.skillBehind', { s: skillFor(u) }))))
      if (s.canRun) {
        body.push(h('p', { class: 'muted small' }, t('upd.skillWhat', { cur: u.current })))
        body.push(updManual([codeCopy(s.command)]))
      } else
        body.push(h('p', { class: 'small' }, t('upd.skillManaged', { why: why(s) })), codeCopy(s.command))
    }
    if (orcaOld(u)) {
      if (up.orcaChanged) body.push(h('p', { class: 'note note-warn' }, t('upd.orcaChanged')))
      const o = u.orcaPluginUpdate
      body.push(h('p', null, h('b', null, t('upd.orcaBehind', { s: orcaFor(u) }))))
      if (o.canRun) {
        body.push(h('p', { class: 'muted small' }, t('upd.orcaWhat', { cur: u.current })))
        body.push(updManual([codeCopy(o.command)]))
      } else {
        body.push(h('p', { class: 'small' }, t('upd.orcaMoved')))
        if (!BOOT.readOnly) {
          body.push(
            h(
              'p',
              null,
              h(
                'button',
                {
                  class: 'btn btn-sm btn-primary',
                  type: 'button',
                  onclick: () => openOrcaPluginDialog('install'),
                },
                t('orca.plugin.reconnect'),
              ),
            ),
          )
        }
        body.push(codeCopy(o.command))
      }
    }
  } else if (up.checked && u.latest) {
    body.push(h('p', { class: 'note' }, t('upd.latestNow')))
  } else if (u.checksOff) {
    body.push(h('p', { class: 'muted small' }, offText(u)))
  } else if (u.latest) {
    body.push(
      h(
        'p',
        { class: 'muted small' },
        t('upd.latest') + (u.checkedAt ? ' · ' + t('upd.checked', { ago: ago(u.checkedAt) }) : ''),
      ),
    )
  } else body.push(h('p', { class: 'muted small' }, t('upd.notYet')))
  // A read-only Panel sends no request and writes nothing, so it cannot check (spec §3.23).
  if (!BOOT.readOnly && !swapping && !u.available && !skillDue(u) && !orcaDue(u))
    body.push(
      h(
        'p',
        null,
        h(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            disabled: up.checking || up.busy,
            'aria-busy': up.checking ? 'true' : null,
            onclick: updCheck,
          },
          up.checking ? spinner() : icon('refresh'),
          up.checking ? t('upd.checking') : t('upd.check'),
        ),
      ),
    )
  if (!BOOT.readOnly && !swapping && isLocal(u))
    body.push(h('p', { class: 'muted small' }, t('upd.autoLocal')))
  else if (!BOOT.readOnly && !swapping) {
    const box = h('input', { type: 'checkbox', disabled: up.autoBusy || !u.method.canUpdate })
    box.checked = up.autoPlan ? up.autoPlan.auto : u.auto
    box.addEventListener('change', () => updAuto(box.checked))
    body.push(
      h(
        'div',
        { class: 'check-row' },
        h(
          'label',
          { class: 'check' },
          box,
          h(
            'span',
            null,
            h('b', null, t('upd.auto')),
            h('span', { class: 'muted small' }, u.method.canUpdate ? t('upd.autoHint') : t('upd.autoNo')),
          ),
        ),
      ),
    )
    if (up.autoPlan)
      body.push(
        h(
          'p',
          { class: 'small' },
          t('upd.autoChange', { file: up.autoPlan.file, value: String(up.autoPlan.auto) }),
          ' ',
          h(
            'button',
            { class: 'btn btn-sm btn-primary', type: 'button', disabled: up.autoBusy, onclick: updAutoSave },
            t('upd.save'),
          ),
        ),
      )
  }
  if (up.orcaResult && up.orcaResult.orcaPluginUpdated === false && up.orcaResult.orcaPluginMessage) {
    body.push(h('p', { class: 'note note-warn small' }, up.orcaResult.orcaPluginMessage))
    if (
      !BOOT.readOnly &&
      (up.orcaResult.orcaPluginStatus === 'approval-required' ||
        up.orcaResult.orcaPluginStatus === 'source-moved')
    ) {
      body.push(
        h(
          'p',
          null,
          h(
            'button',
            {
              class: 'btn btn-sm btn-primary',
              type: 'button',
              onclick: () =>
                up.orcaResult.orcaPluginStatus === 'source-moved'
                  ? openOrcaPluginDialog('install')
                  : runOrcaPluginUpdateClick(),
            },
            t(
              up.orcaResult.orcaPluginStatus === 'source-moved'
                ? 'orca.plugin.reconnect'
                : 'orca.plugin.reviewApprove',
            ),
          ),
        ),
      )
    }
    if (up.orcaResult.orcaPluginApprovalCommand) body.push(codeCopy(up.orcaResult.orcaPluginApprovalCommand))
  } else if (!up.done && u.orcaPluginNotice) {
    body.push(h('p', { class: 'note note-warn small' }, u.orcaPluginNotice.message))
    if (
      !BOOT.readOnly &&
      (u.orcaPluginNotice.status === 'approval-required' || u.orcaPluginNotice.status === 'source-moved')
    ) {
      body.push(
        h(
          'p',
          null,
          h(
            'button',
            {
              class: 'btn btn-sm btn-primary',
              type: 'button',
              onclick: () =>
                u.orcaPluginNotice.status === 'source-moved'
                  ? openOrcaPluginDialog('install')
                  : runOrcaPluginUpdateClick(),
            },
            t(
              u.orcaPluginNotice.status === 'source-moved'
                ? 'orca.plugin.reconnect'
                : 'orca.plugin.reviewApprove',
            ),
          ),
        ),
      )
    }
    if (u.orcaPluginNotice.command) body.push(codeCopy(u.orcaPluginNotice.command))
  }
  if (BOOT.readOnly) body.push(h('p', { class: 'note' }, t('banner.readOnly')))
  if (up.error) body.push(errorNote(up.error, null), ...updAskKids(up.error))
  const foot = [
    h(
      'button',
      { class: 'btn', type: 'button', disabled: up.busy, onclick: () => dlg.el.close() },
      t('btn.close'),
    ),
  ]
  const primary = (label, run) =>
    h(
      'button',
      {
        class: 'btn btn-primary',
        type: 'button',
        disabled: up.busy,
        'aria-busy': up.busy ? 'true' : null,
        onclick: run,
      },
      up.busy ? spinner() : null,
      up.busy ? t('upd.updating') : label,
    )
  if (up.unknown || (u.available && isLocal(u) && (vs.stuck || vs.unknown)))
    foot.push(
      h(
        'button',
        { class: 'btn btn-primary', type: 'button', onclick: () => location.reload() },
        icon('refresh'),
        t('loc.reload'),
      ),
    )
  else if (u.available && isLocal(u) && (leavesLocal(u) || vs.busy))
    foot.push(
      h(
        'button',
        {
          class: 'btn btn-primary',
          type: 'button',
          disabled: vs.busy,
          'aria-busy': vs.busy ? 'true' : null,
          onclick: () => localSwitchTo('npm'),
        },
        vs.busy ? spinner() : icon('swap'),
        vs.busy ? t('loc.switching') : t('loc.toNpmV', { v: u.latest }),
      ),
    )
  else if (u.available && u.canRun && !BOOT.readOnly && !swapping)
    foot.push(primary(t('upd.now', { v: u.latest }), updRun))
  else if (skillDue(u) && !BOOT.readOnly && !swapping) {
    if (orcaDue(u))
      foot.push(
        h(
          'button',
          { class: 'btn', type: 'button', disabled: up.busy, onclick: updOrcaRun },
          t('upd.orcaNow'),
        ),
      )
    foot.push(primary(t('upd.skillNow'), updSkillRun))
  } else if (orcaDue(u) && !BOOT.readOnly && !swapping) foot.push(primary(t('upd.orcaNow'), updOrcaRun))
  setKids(dlg.el, dialogFrame(t('upd.title'), null, body, foot))
}

$('ver').textContent = BOOT.version ? 'sideby v' + BOOT.version : 'sideby'
const verBtn = $('ver')
if (verBtn instanceof HTMLButtonElement) verBtn.disabled = !BOOT.updates
$('ver').addEventListener('click', () => openVerPop($('ver')))
$('update').addEventListener('click', openUpdate)
$('ua-badge').addEventListener('click', () => setPage('unattended'))
$('ver-top').addEventListener('click', () => openVerPop($('ver-top')))
$('refresh').addEventListener('click', refreshAll)
$('ask-ai').addEventListener('click', () => openAsk())
$('search-btn').addEventListener('click', () => openPalette())
$('cmds-btn').addEventListener('click', () => openCommands())
// Cmd/Ctrl+K opens the Command Palette from anywhere and closes it again; / and Cmd/Ctrl+F stay on the account search.
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || (e.key !== 'k' && e.key !== 'K')) return
  if (dlg.el?.open) {
    if (dlg.kind === 'palette') {
      e.preventDefault()
      palClose()
    }
    return
  }
  e.preventDefault()
  openPalette()
})
// ? opens the Command List (as GitHub and Linear open their shortcut lists), and closes it again; typing a ? in a
// field stays typing.
document.addEventListener('keydown', (e) => {
  if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
  const el = e.target
  if (
    el instanceof HTMLElement &&
    (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
  )
    return
  if (dlg.el?.open) {
    if (dlg.kind === 'commands') {
      e.preventDefault()
      dlg.el.close()
    }
    return
  }
  if (menu.el) return
  e.preventDefault()
  openCommands()
})
// N goes to the session that needs the user, as in the Orca plugin (ADR-0159).
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'n' && e.key !== 'N') || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
  if (e.target instanceof Element && e.target.closest('input, select, textarea, [contenteditable]')) return
  if (curPage !== 'sessions' || hs.mode === 'history' || BOOT.readOnly || menu.el || dlg.el?.open) return
  const next = sessNext()
  if (!next) return
  e.preventDefault()
  void jumpToOrca(next)
})
// In a Portal that offers AI Tasks itself the Portal has the button; opened on its own, the Panel keeps it.
$('ask-ai').hidden = askBridged(BOOT, window)
$('accounts').addEventListener('dragover', onDragOver)
$('accounts').addEventListener('drop', onDrop)
// Escape leaves the arrange mode, as "Done" does, unless a menu or dialog takes it first.
document.addEventListener('keydown', (e) => {
  if (
    e.key !== 'Escape' ||
    e.defaultPrevented ||
    !ui.arrange ||
    menu.el ||
    dlg.el?.open ||
    (e.target instanceof Element && e.target.closest('input, select, textarea, .ui-menu'))
  )
    return
  endArrange()
})
$('settings').addEventListener('click', () =>
  openPopover($('settings'), 'settings', t('set.button'), settingsPop, 'end'),
)
document.addEventListener('contextmenu', onContextMenu)
document.addEventListener('keydown', onMenuKey)
// The first load of this version writes this browser's earlier theme and language into config, once (spec §3.29).
if (CFG && !prefs.cfgDone) {
  if (!cfgMigrate) {
    prefs.cfgDone = true
    savePrefs()
  } else
    saveCfg(cfgMigrate, true).then((ok) => {
      if (ok) {
        prefs.cfgDone = true
        savePrefs()
      }
    })
}
applyTheme()
renderStatic()
buildToolbar()
raiseToasts()
load({ check: true }).then(() => {
  // WHY: A reader that a reload opened before the state was read gets its tool's mark.
  if (dlg.kind !== 'history' || !sc.cur) return
  renderHistoryView()
  if (sc.cur.front?.els) sideWhoChip(sc.cur.front)
})
// The switches' state is read now, not when Settings opens, so the popover opens at its final size.
loadAutostart()
if (curPage === 'sessions' && hs.mode === 'history') {
  // WHY: paint #sessions and fetch /api/history + /api/history/projects immediately without blocking on /api/state or /api/sessions.
  renderPageChrome()
  loadOrcaStatus()
} else {
  // The sessions too, so the Sessions page opens with its rows already there.
  loadSessions()
}
setInterval(tick, 1000)
sideAfterReload()
document.addEventListener('visibilitychange', () => {
  // A hidden page holds no request: browsers give a site only a few connections.
  if (document.visibilityState !== 'visible') {
    resetLeft()
    if (chg.ctl) chg.ctl.abort()
    sideRest()
  } else {
    sideRewait()
    if (sc.cur?.front) sideDraw(sc.cur.front)
    void sideKeptLook()
  }
  wake()
})
window.addEventListener('blur', resetLeft)
window.addEventListener('focus', wake)
// A Portal that changed something the Panel shows says so (ADR-0006): read the state now instead of at the next
// round, and the Unattended page its list too, so the Portal's switch and this page never disagree for long.
window.addEventListener('message', (e) => {
  if (!portalRefresh(e, window)) return
  ua.nextAt = 0
  ua.at = 0
  if (S.state && !conn.lost) load({ silent: true })
})
