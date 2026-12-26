// ADR-0135, ADR-0138: the Skills view. It starts from what the user is doing, stacks 1 to 6 skills into one floating
// bottom pill, copies them at once without guessing an Orca Chat, and offers a quiet terminal insert only when a sole
// terminal is the only session in the workspace.
import { highlightParts, newSkills, skillRows } from './shared.js'

const ALT = /mac/i.test(globalThis.navigator?.platform ?? '') ? '⌥' : 'Alt'
const MAX_STACK = 6
const FRESH_LEAVE_MS = 1_500

const TEXT = {
  en: {
    searchPh: 'Search what you are doing, or a skill',
    clearSearch: 'Clear search',
    all: 'All',
    flow: 'Flow',
    sheet: 'Cheat sheet',
    fresh: 'New',
    views: 'What to show',
    recent: 'Recently installed',
    seeNew: 'See all',
    hide: 'Hide',
    show: 'Show',
    recopyTip: (t) => `Copy ${t}`,
    insertTerm: (t) => `Insert in ${t}`,
    insertTermTip: (call, t) => `Insert ${call} into “${t}”`,
    clearBtn: 'Clear',
    maxStack: (n) => `At most ${n} skills at once`,
    added: (call, t) => `Added ${call} to “${t}”. Go on typing, or press Enter.`,
    addedAfter: (call, t) => `Added ${call} after the text in “${t}”.`,
    addUnclear: 'It may have been added. Look at the input before you click again.',
    whyKeptCopy: (why, call) => `${why} ${call} is still copied.`,
    why: {
      'no-chat': 'No terminal is open.',
      'has-chat': 'A chat is open in this workspace.',
      changed: 'The open terminal changed.',
      'orca-silent': 'Orca did not answer.',
      'waits-for-you': 'This chat asks you something first.',
      'no-skill': 'This chat cannot use this skill.',
      'screen-unreadable': 'sideby cannot see the input of this chat.',
      'this-session': 'sideby cannot type into this chat.',
      'shared-terminal': 'Several terminal chats are open here.',
      old: 'Update sideby and restart Orca to add skills.',
    },
    whyElse: 'Could not add it.',
    more: (n) => `${n} more for this`,
    less: 'Show fewer',
    newTitle: 'New skills',
    about: 'Notes',
    locale: 'en-US',
    today: 'Today',
    yesterday: 'Yesterday',
    hits: 'Skills',
    seeAll: (n) => `Show all ${n}`,
    auto: 'Auto',
    autoTip: 'The AI starts it by itself; you can also call it',
    toggleTip: (call, on) =>
      on ? `Remove ${call} (${ALT}-click copies alone)` : `Copy ${call} (${ALT}-click copies alone)`,
    copyTip: (call, ais) => `Copy ${call} (${ais})`,
    copied: (t) => `Copied ${t}`,
    copyFailed: (t) => (t ? `Could not copy. The text is: ${t}` : 'Could not copy.'),
    gone: 'This skill is not in the list any more. Press Refresh.',
    scope: 'Your skill scopes keep it to other folders',
    repo: 'Turned off for this project in your settings',
    excluded: 'Turned off in the skills.json of your AI',
    header: 'Its SKILL.md lacks the header your AI needs',
    ai: 'Only the AI starts this one',
    none: 'No AI here loads it',
    noHint: 'No description',
    hintsBroken:
      'Your skill-hints.json could not be read, so your flow is missing. Run sideby skills list to see why.',
    emptyTitle: 'No skills found',
    emptyDesc:
      'A skill is a folder with a SKILL.md in it. Ask your AI to write or install one, then refresh.',
    noMatchTitle: 'Nothing matches',
    noMatchDesc: (q) => `Nothing here matches “${q}”. Try other words.`,
    searchAll: 'Search everything',
    errTitle: 'Could not read your skills',
    retry: 'Retry',
    refresh: 'Refresh',
    updateTitle: 'Update sideby',
    updateDesc: 'This sideby is too old to list skills. Update it, then restart Orca.',
    copyUpdate: 'Copy sideby update',
  },
  zh: {
    searchPh: '搜你在做的事，或 skill 名',
    clearSearch: '清空搜索',
    all: '全部',
    flow: '流程',
    sheet: '速查',
    fresh: '新增',
    views: '显示哪些',
    recent: '最近安装',
    seeNew: '看全部',
    hide: '收起',
    show: '展开',
    recopyTip: (t) => `复制 ${t}`,
    insertTerm: (t) => `填入 ${t}`,
    insertTermTip: (call, t) => `把 ${call} 填入「${t}」`,
    clearBtn: '清空',
    maxStack: (n) => `最多同时组合 ${n} 个 skill`,
    added: (call, t) => `已把 ${call} 加到「${t}」，接着打字或按回车`,
    addedAfter: (call, t) => `已把 ${call} 加在「${t}」已有文字的后面`,
    addUnclear: '可能已经加入，先看一眼输入框再点。',
    whyKeptCopy: (why, call) => `${why}${call} 仍在剪贴板。`,
    why: {
      'no-chat': '没有打开的终端。',
      'has-chat': '当前工作区开着 Chat 对话。',
      changed: '当前终端已变化。',
      'orca-silent': 'Orca 没有回答。',
      'waits-for-you': '这个对话正在问你问题。',
      'no-skill': '这个对话用不了这个 skill。',
      'screen-unreadable': '看不到这个对话的输入框。',
      'this-session': 'sideby 不能往这个对话里输入。',
      'shared-terminal': '当前工作区开着多个终端对话。',
      old: '更新 sideby 并重启 Orca 后才能加入。',
    },
    whyElse: '没能加入。',
    more: (n) => `这一步还有 ${n} 个`,
    less: '收起',
    newTitle: '新增 skill',
    about: '注意事项',
    locale: 'zh-CN',
    today: '今天',
    yesterday: '昨天',
    hits: '匹配结果',
    seeAll: (n) => `显示全部 ${n} 个`,
    auto: '自动',
    autoTip: 'AI 会自己用，你也可以叫它',
    toggleTip: (call, on) =>
      on ? `移除 ${call}（${ALT}+点击单独复制）` : `复制 ${call}（${ALT}+点击单独复制）`,
    copyTip: (call, ais) => `复制 ${call}（${ais}）`,
    copied: (t) => `已复制 ${t}`,
    copyFailed: (t) => (t ? `复制失败，文字在这里：${t}` : '复制失败'),
    gone: '这个 skill 已经不在列表里了，点刷新再试。',
    scope: '你的 skill 范围只让它在别的文件夹里用',
    repo: '你在设置里为这个项目关掉了它',
    excluded: '你的 AI 的 skills.json 关掉了它',
    header: '它的 SKILL.md 缺少 AI 需要的开头信息',
    ai: '只能由 AI 自己启动',
    none: '这里没有 AI 能加载它',
    noHint: '没有说明',
    hintsBroken: '你的 skill-hints.json 读不了，所以没有流程。运行 sideby skills list 看原因。',
    emptyTitle: '还没有 skill',
    emptyDesc: '一个 skill 就是一个含 SKILL.md 的文件夹。让 AI 写一个或装一个，再点刷新。',
    noMatchTitle: '没有匹配的内容',
    noMatchDesc: (q) => `这里没有匹配「${q}」的内容，换个词试试。`,
    searchAll: '搜全部',
    errTitle: '没能读到你的 skill',
    retry: '重试',
    refresh: '刷新',
    updateTitle: '需要更新 sideby',
    updateDesc: '这个版本的 sideby 还不能列出 skill。更新后重启 Orca。',
    copyUpdate: '复制 sideby update',
  },
}

const REVALIDATE_GAP_MS = 2_000
const SLOW_MS = 200
const COUNT_WAIT_MS = 400
const DONE_MS = 1_400
const RECENT = 6
const HITS = 8

/**
 * WHY: `h` gives what app.js already has: `el`, `svgIcon`, `morph`, `toast`, `request`, `zh`, `copyUpdate`, and
 * `recentShut`, which reads and, given a value, saves whether Recently installed is collapsed.
 */
export function createSkillsView(h) {
  const { el, svgIcon, morph } = h
  const st = {
    open: false,
    query: '',
    seg: '',
    pickedSeg: false,
    data: null,
    error: null,
    unsupported: false,
    slow: false,
    /** ADR-0135: how often each skill was called, as known when the view opened, so later counts move no row. */
    order: null,
    used: null,
    more: new Set(),
    sel: null,
    allHits: false,
    copied: '',
    /** ADR-0138: ordered unique skill names staged in the floating bottom pill and copied to the clipboard. */
    stack: [],
    /** ADR-0138: armed after pasting away or inserting into a terminal so the next visit starts a fresh stack. */
    freshNext: false,
    front: null,
  }
  const curT = () => (h.zh || st.data?.cjk ? TEXT.zh : TEXT.en)

  let loading = null
  let reloadQueued = false
  let readAt = 0
  let doneTimer = null
  let looking = null
  let adding = false
  let copySeq = 0
  let leftAt = 0
  let downAt = null
  let marks = []

  const initT = curT()
  const input = el('input', {
    class: 'sb-search-input',
    type: 'search',
    placeholder: initT.searchPh,
    'aria-label': initT.searchPh,
    'aria-controls': 'sb-skill-list',
    autocomplete: 'off',
    spellcheck: 'false',
    oninput: () => search(input.value),
    onkeydown: (ev) => onKey(ev),
  })
  const clearSearch = () => {
    input.value = ''
    search('')
    input.focus()
  }
  const clearBtn = el(
    'button',
    {
      class: 'search-clear',
      type: 'button',
      title: initT.clearSearch,
      'aria-label': initT.clearSearch,
      onclick: clearSearch,
    },
    svgIcon('clear', 12),
  )
  clearBtn.hidden = true
  const kbdHint = el('span', { class: 'kbd-hint', text: '/' })
  const seg = el('div', { class: 'k-seg', role: 'group', 'aria-label': initT.views })
  const list = el('div', { class: 'k-list', id: 'sb-skill-list' })
  const pill = el('div', { class: 'k-pill', hidden: true })
  const node = el(
    'section',
    { class: 'sb-skills', 'aria-label': 'Skills' },
    el(
      'div',
      { class: 'k-top' },
      el('div', { class: 'sb-search-box' }, svgIcon('search', 13.5), input, clearBtn, kbdHint),
      seg,
    ),
    list,
    pill,
  )
  node.hidden = true

  function noteLeave() {
    if (st.open && st.stack.length && !leftAt) leftAt = Date.now()
  }

  function noteReturn() {
    if (!leftAt) return
    const away = Date.now() - leftAt
    leftAt = 0
    if (st.stack.length && away >= FRESH_LEAVE_MS && !st.freshNext) st.freshNext = true
  }

  // ADR-0138: track drag distance and window blur so text selection never fires a click and a new visit starts fresh.
  node.addEventListener('pointerdown', (ev) => {
    downAt = { x: ev?.clientX, y: ev?.clientY }
  })
  node.addEventListener('pointercancel', () => {
    downAt = null
  })
  node.addEventListener('click', () => {
    downAt = null
  })
  node.addEventListener('pointerenter', () => {
    noteReturn()
    void lookFront()
  })
  globalThis.window?.addEventListener?.('blur', noteLeave)
  globalThis.window?.addEventListener?.('focus', noteReturn)
  globalThis.document?.addEventListener?.('visibilitychange', () => {
    if (globalThis.document?.visibilityState === 'hidden') noteLeave()
    else noteReturn()
  })

  function blockedBySelection(ev) {
    const down = downAt
    downAt = null
    // WHY: keyboard Enter/Space on a focused button fires a synthesized click with detail === 0 and clientX/Y === 0.
    if (ev?.detail === 0) return false
    const sel = globalThis.getSelection?.() ?? globalThis.window?.getSelection?.()
    if (sel && typeof sel === 'object' && !sel.isCollapsed && String(sel).trim()) return true
    if (
      down &&
      typeof ev?.clientX === 'number' &&
      typeof ev?.clientY === 'number' &&
      typeof down.x === 'number' &&
      typeof down.y === 'number' &&
      Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 4
    )
      return true
    return false
  }

  function lookFront() {
    if (!st.open) return Promise.resolve()
    looking ??= h
      .request('skills.front')
      .catch(() => null)
      .then((res) => {
        looking = null
        setFront(res)
      })
    return looking
  }

  function setFront(res) {
    const next = res?.ok && res.front && res.front.kind !== 'chat' ? res.front : null
    if (JSON.stringify(next) === JSON.stringify(st.front)) return
    st.front = next
    draw()
  }

  function load(force = false) {
    if (loading) {
      if (force) reloadQueued = true
      return loading
    }
    if (!force && Date.now() - readAt < REVALIDATE_GAP_MS) return Promise.resolve()
    readAt = Date.now()
    const slow = setTimeout(() => {
      st.slow = true
      if (!st.data) draw()
    }, SLOW_MS)
    const takeReload = () => {
      if (!reloadQueued) return false
      reloadQueued = false
      clearTimeout(slow)
      loading = null
      st.slow = false
      return true
    }
    loading = h
      .request('skills.list')
      .catch((err) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }))
      .then(async (res) => {
        if (takeReload()) return load(true)
        // WHY: the counts decide the order and the skill a flow line copies, so the first list waits a moment for them.
        if (res?.ok && !st.order)
          await Promise.race([count(), new Promise((r) => setTimeout(r, COUNT_WAIT_MS))])
        if (takeReload()) return load(true)
        clearTimeout(slow)
        loading = null
        st.slow = false
        st.unsupported = Boolean(res?.unsupported)
        if (!res?.ok) {
          st.error = res?.error || curT().errTitle
          draw()
          return
        }
        st.error = null
        const sig = JSON.stringify(res)
        if (st.data?.sig !== sig) {
          st.data = shape(res, sig)
          st.stack = st.stack.filter((n) => {
            const s = st.data.by.get(n)
            return Boolean(s && formsOf(s).length)
          })
          if (!st.stack.length) st.freshNext = false
        }
        draw()
        void count()
      })
    return loading
  }

  function shape(res, sig) {
    const by = new Map(res.skills.map((s) => [s.name, s]))
    const scenes = res.scenes ?? []
    const scene = new Map(scenes.map((x) => [x.name, x]))
    const nodes = []
    const flow = (res.flow ?? []).map((b, bi) => ({
      name: b.branch,
      steps: b.steps.map((s, si) => ({
        key: `${bi} ${si}`,
        nodes: s.nodes.map((n) => {
          const x = { ...n, key: `${b.branch} ${si} ${n.label}`, note: scene.get(n.scene)?.note }
          nodes.push(x)
          return x
        }),
      })),
    }))
    // ADR-0138: CJK guide text in skill-hints.json keeps the chrome Chinese even under an English Electron locale.
    const sample = [
      res.flowIntro,
      res.flow?.[0]?.branch,
      res.flow?.[0]?.steps?.[0]?.nodes?.[0]?.label,
      res.scenes?.[0]?.name,
      res.skills?.[0]?.hint,
    ]
      .filter(Boolean)
      .join(' ')
    return {
      sig,
      cjk: /[\u4e00-\u9fff]/.test(sample),
      skills: res.skills,
      families: res.families,
      by,
      flow,
      flowIntro: res.flowIntro,
      nodes,
      scenes,
      hintsBroken: res.hintsBroken,
      fresh: newSkills(res.skills, Date.now()),
    }
  }

  async function count() {
    const used = await h.request('skills.usage').catch(() => null)
    if (!used?.known) return
    st.used = used
    st.order ??= st.data ? null : used
  }

  function search(q) {
    st.query = q
    st.allHits = false
    st.sel = null
    clearBtn.hidden = !q
    if (q) kbdHint.setAttribute('hidden', '')
    else kbdHint.removeAttribute('hidden')
    draw()
    list.scrollTop = 0
  }

  function show(name) {
    st.seg = name
    st.pickedSeg = true
    st.sel = null
    st.allHits = false
    draw()
    list.scrollTop = 0
  }

  const words = () =>
    st.query
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.replace(/^[/$](?=.)/, ''))
  const matches = (q, texts) => {
    const all = texts.filter(Boolean).join('\n').toLowerCase()
    return q.every((w) => all.includes(w.toLowerCase()))
  }
  const marked = (text) => {
    const w = words()
    return w.length
      ? highlightParts(text, w).map((p) => (p.hit ? el('mark', { text: p.text }) : p.text))
      : [text]
  }

  /** ADR-0135: the ways to call a skill here, each with the AIs that take it; pi's long form only where it is the only one. */
  function formsOf(s) {
    if (!st.data) return []
    const by = new Map()
    for (const f of st.data.families) {
      const x = s.families[f.id]
      if (!x?.invocation || x.state === 'off' || x.state === 'missing') continue
      const had = by.get(x.invocation)
      if (had) had.ais.push(f.title)
      else by.set(x.invocation, { call: x.invocation, family: f.id, ais: [f.title] })
    }
    const all = [...by.values()].map((f) => ({
      ...f,
      sign: f.call.startsWith('/skill:') ? '/skill:' : f.call[0],
    }))
    const short = all.filter((f) => f.sign !== '/skill:')
    return short.length ? short : all
  }

  function canCallIn(name, familyId) {
    const s = st.data?.by.get(name)
    const x = s?.families?.[familyId]
    return Boolean(x?.invocation && x.state !== 'off' && x.state !== 'missing')
  }

  const mainForm = (s, forms = formsOf(s)) => forms.find((f) => f.sign === '/') ?? forms[0] ?? null

  function stackFamily(names) {
    if (!st.data || !names.length) return undefined
    for (const f of st.data.families) {
      const ok = names.every((n) => {
        const s = st.data.by.get(n)
        const x = s?.families?.[f.id]
        return Boolean(x?.invocation && x.state !== 'off' && x.state !== 'missing' && x.invocation[0] === '/')
      })
      if (ok) return f.id
    }
    for (const f of st.data.families) {
      if (names.every((n) => canCallIn(n, f.id))) return f.id
    }
    return undefined
  }

  function stackText(names) {
    if (!st.data) return names.map((n) => `/${n}`).join(' ')
    const fam = stackFamily(names)
    return names
      .map((n) => {
        const s = st.data.by.get(n)
        if (!s) return `/${n}`
        if (fam && s.families[fam]?.invocation) return s.families[fam].invocation
        return mainForm(s)?.call ?? `/${n}`
      })
      .join(' ')
  }

  function termCalls(names, familyId) {
    return names.map((n) => st.data?.by.get(n)?.families?.[familyId]?.invocation ?? `/${n}`).join(' ')
  }

  function done(key) {
    st.copied = key
    clearTimeout(doneTimer)
    doneTimer = setTimeout(() => {
      st.copied = ''
      draw()
    }, DONE_MS)
    draw()
  }

  async function syncCopy(names, announce = false) {
    const seq = ++copySeq
    const family = stackFamily(names)
    const req = family ? { names: [...names], family } : { names: [...names] }
    const res = await h
      .request('skills.copy', req)
      .catch((err) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }))
    if (seq !== copySeq) return
    const T = curT()
    if (!res?.ok) return h.toast(res?.error || T.gone)
    if (!res.copied) return h.toast(T.copyFailed(res.text))
    if (announce) h.toast(T.copied(res.text))
  }

  async function copySingle(key, s, form) {
    const res = await h
      .request('skills.copy', { names: [s.name], family: form.family })
      .catch((err) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }))
    const T = curT()
    if (!res?.ok) return h.toast(res?.error || T.gone)
    if (!res.copied) return h.toast(T.copyFailed(res.text))
    h.toast(T.copied(res.text))
    done(key)
  }

  function toggle(key, s, ev) {
    if (ev && blockedBySelection(ev)) return
    const forms = formsOf(s)
    if (!forms.length) return
    if (ev?.altKey) {
      const termFam = st.front?.family
      const pick =
        (termFam && forms.find((f) => f.call === s.families[termFam]?.invocation)) ??
        mainForm(s, forms) ??
        forms[0]
      void copySingle(key, s, pick)
      return
    }
    const T = curT()
    const resetNow = st.freshNext && !ev?.shiftKey
    st.freshNext = false
    if (resetNow) {
      st.stack = [s.name]
    } else if (st.stack.includes(s.name)) {
      st.stack = st.stack.filter((x) => x !== s.name)
    } else if (st.stack.length >= MAX_STACK) {
      h.toast(T.maxStack(MAX_STACK))
      return
    } else {
      st.stack = [...st.stack, s.name]
    }
    if (!st.stack.length) {
      copySeq++
      draw()
      return
    }
    // ADR-0138: paint the floating pill synchronously before awaiting IPC so every click responds in <16ms.
    draw()
    void syncCopy(st.stack)
  }

  function clearStack() {
    copySeq++
    st.stack = []
    st.freshNext = false
    draw()
  }

  async function insertTerminal() {
    const term = st.front
    if (adding || !term || !st.stack.length) return
    adding = true
    draw()
    const names = [...st.stack]
    const res = await h.request('skills.add', { names, key: term.key }).catch(() => null)
    adding = false
    const T = curT()
    const { outcome = 'unconfirmed', reason = '' } = res ?? {}
    if (
      (res?.key && res.key !== term.key) ||
      reason === 'has-chat' ||
      reason === 'changed' ||
      reason === 'no-chat' ||
      reason === 'shared-terminal'
    )
      void lookFront()
    if (outcome === 'added') {
      st.freshNext = true
      draw()
      h.toast((res.after ? T.addedAfter : T.added)(res.text, res.title))
      return
    }
    draw()
    if (outcome === 'unconfirmed') {
      h.toast(T.addUnclear)
      return
    }
    h.toast(T.whyKeptCopy(T.why[reason] ?? T.whyElse, stackText(names)))
  }

  function offWhy(s) {
    const T = curT()
    if (s.aiOnly) return T.ai
    const why = Object.values(s.families).find((f) => f.why && f.why !== 'folders')?.why
    return T[why] ?? T.none
  }

  /** WHY: the sign and the check share one cell, so a selected skill row keeps its exact width. */
  const sign = (text, on) =>
    el(
      'span',
      { class: `k-sign${on ? ' done' : ''}`, 'aria-hidden': 'true' },
      el('span', { text }),
      el('span', { class: 'k-check', text: '✓' }),
    )

  function extras(key, s, forms) {
    const T = curT()
    const main = mainForm(s, forms)
    return forms
      .filter((f) => f.call !== main?.call)
      .map((f) => {
        const at = `${key} ${f.call}`
        const tip = T.copyTip(f.call, f.ais.join(', '))
        return el(
          'button',
          {
            key: at,
            class: `k-alt${st.copied === at ? ' done' : ''}`,
            type: 'button',
            title: tip,
            'aria-label': tip,
            onclick: (ev) => {
              ev?.stopPropagation?.()
              void copySingle(at, s, f)
            },
          },
          sign(f.sign, st.copied === at),
        )
      })
  }

  const isManual = (s) =>
    s.manual || Object.values(s.families).every((f) => f.state !== 'listed' && f.state !== 'name-only')

  /** ADR-0138: quiet plain muted text on catalog rows only; no colored dots or badge boxes. */
  const tag = (s) => {
    if (isManual(s)) return null
    const T = curT()
    return el('span', { class: 'k-tag', title: T.autoTip, text: T.auto })
  }

  function rememberMark(s, forms) {
    if (forms.length && !marks.includes(s)) marks.push(s)
  }

  function rowTip(s, forms) {
    const T = curT()
    const form = mainForm(s, forms) ?? forms[0]
    return T.toggleTip(form.call, st.stack.includes(s.name))
  }

  function nameBtn(place, s, forms) {
    const text = marked(s.name)
    if (!forms.length) return el('span', { class: 'k-name', title: s.name }, ...text)
    return el(
      'button',
      {
        class: 'k-name',
        type: 'button',
        title: rowTip(s, forms),
        onclick: (ev) => toggle(place, s, ev),
      },
      ...text,
    )
  }

  const itemAttrs = (at, s, forms, more = '') => {
    const on = st.stack.includes(s.name) || st.copied === at
    const sel = st.sel === s.name && marks.includes(s)
    return {
      key: at,
      class: `k-item${forms.length ? '' : ' off'}${more}${on ? ' done' : ''}${sel ? ' sel' : ''}`,
      onclick: (ev) => {
        if (forms.length && !ev?.target?.closest?.('button, .k-fold')) toggle(at, s, ev)
      },
    }
  }

  const hintLine = (s, forms, full) =>
    el(
      'div',
      { class: 'k-hint', title: full ? null : (s.hint ?? '') },
      ...(forms.length ? marked(s.hint || curT().noHint) : [offWhy(s)]),
    )

  function item(place, s, { date = false } = {}) {
    const forms = formsOf(s)
    rememberMark(s, forms)
    const at = `${place} ${s.name}`
    const on = st.stack.includes(s.name) || st.copied === at
    const day = date && s.installedAt ? dayName(s.installedAt.slice(0, 10)) : ''
    return el(
      'div',
      itemAttrs(at, s, forms),
      el(
        'div',
        { class: 'k-what' },
        el(
          'div',
          { class: 'k-l1' },
          sign(mainForm(s, forms)?.sign[0] ?? '–', on),
          nameBtn(at, s, forms),
          forms.length ? tag(s) : null,
          day ? el('span', { class: 'k-date', text: day }) : null,
        ),
        hintLine(s, forms),
      ),
      ...extras(at, s, forms),
    )
  }

  /** ADR-0135: a new skill shows its name and use; the caveat opens below it. */
  function newItem(s) {
    const T = curT()
    const forms = formsOf(s)
    rememberMark(s, forms)
    const at = `new ${s.name}`
    const on = st.stack.includes(s.name) || st.copied === at
    // WHY: a search that matched only the note must show where.
    const found = words().some((w) => matches([w], [s.note]) && !matches([w], [s.name, s.hint]))
    const open = found || st.more.has(at)
    return el(
      'div',
      itemAttrs(at, s, forms, ' full'),
      el(
        'div',
        { class: 'k-l1' },
        sign(mainForm(s, forms)?.sign[0] ?? '–', on),
        nameBtn(at, s, forms),
        forms.length ? tag(s) : null,
        el('span', { class: 'k-gap' }),
        ...extras(at, s, forms),
        s.note
          ? el(
              'button',
              {
                key: `${at} more`,
                class: 'k-more',
                type: 'button',
                title: T.about,
                'aria-label': `${s.name}: ${T.about}`,
                'aria-expanded': String(open),
                onclick: () => {
                  if (!st.more.delete(at)) st.more.add(at)
                  draw()
                },
              },
              svgIcon('chevDown', 12),
            )
          : null,
      ),
      hintLine(s, forms, true),
      s.note
        ? el(
            'div',
            { class: `k-fold${open ? ' open' : ''}`, inert: open ? null : '' },
            el('div', { class: 'k-fold-in' }, el('div', { class: 'k-note' }, ...marked(s.note))),
          )
        : null,
    )
  }

  function dayName(day) {
    const T = curT()
    const [y, m, d] = day.split('-').map(Number)
    const at = new Date(y, m - 1, d)
    const now = new Date()
    const ago = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - at) / 86_400_000)
    if (!Number.isFinite(ago)) return day
    if (ago === 0) return T.today
    if (ago === 1) return T.yesterday
    const year = y === now.getFullYear() ? {} : { year: 'numeric' }
    return at.toLocaleDateString(T.locale, { month: 'short', day: 'numeric', ...year })
  }

  function newDays(rows) {
    const T = curT()
    const days = Map.groupBy(rows, (s) => (s.installedAt ?? '').slice(0, 10))
    return el(
      'section',
      { key: 'new', class: 'k-sec k-new', 'aria-label': T.newTitle },
      ...[...days].map(([day, rowsInDay]) =>
        el(
          'div',
          { key: day, class: 'k-day' },
          el('h4', {}, el('span', { text: dayName(day) }), el('span', { text: String(rowsInDay.length) })),
          card(...rowsInDay.map(newItem)),
        ),
      ),
    )
  }

  const link = (text, onclick, more = {}) =>
    el('button', { class: 'k-link', type: 'button', text, onclick, ...more })

  const card = (...rows) => el('div', { class: 'k-card' }, ...rows)

  function recent({ fresh }) {
    const T = curT()
    const shut = h.recentShut()
    return el(
      'section',
      { key: 'recent', class: 'k-sec k-recent' },
      el(
        'div',
        { class: 'k-head' },
        el('h3', { text: T.recent }),
        el('span', { class: 'k-gap' }),
        fresh.length > RECENT ? link(T.seeNew, () => show('new')) : null,
        link(
          shut ? T.show : T.hide,
          () => {
            h.recentShut(!shut)
            draw()
          },
          { 'aria-expanded': String(!shut) },
        ),
      ),
      el(
        'div',
        { class: `k-fold${shut ? '' : ' open'}`, inert: shut ? '' : null },
        el(
          'div',
          { class: 'k-fold-in' },
          el(
            'div',
            { class: 'k-card k-grid' },
            ...(shut ? [] : fresh.slice(0, RECENT).map((s) => item('recent', s, { date: true }))),
          ),
        ),
      ),
    )
  }

  const nodeTexts = (n) => [n.label, n.scene, ...n.skills, n.note]

  function line(place, s, { label, scene, more = null, track = true }) {
    const forms = formsOf(s)
    if (track) rememberMark(s, forms)
    const key = `${place} ${s.name}`
    const first = mainForm(s, forms)
    const hint = label ? '' : first ? (s.hint === scene ? '' : s.hint) : offWhy(s)
    const about = [s.hint, s.note]
    const on = st.stack.includes(s.name) || st.copied === key
    const sel = track && st.sel === s.name && marks.includes(s)
    return el(
      'div',
      {
        class: `k-line${label ? '' : ' sub'}${on ? ' done' : ''}${sel ? ' sel' : ''}`,
        key,
      },
      el(
        'button',
        {
          class: 'k-go',
          type: 'button',
          disabled: first ? null : '',
          title: first ? [rowTip(s, forms), ...about].filter(Boolean).join('\n') : offWhy(s),
          onclick: (ev) => toggle(key, s, ev),
        },
        label ? el('b', {}, ...marked(label)) : null,
        el(
          'span',
          { class: 'k-call' },
          sign(first?.sign ?? '–', on),
          el('span', { class: 'k-call-name' }, ...marked(s.name)),
        ),
        hint ? el('span', { class: 'k-hint' }, ...marked(hint)) : null,
      ),
      ...extras(key, s, forms),
      more,
    )
  }

  /** ADR-0135: a step with several skills shows the one the user calls most; the rest are one click away. */
  function step(n) {
    const T = curT()
    const usable = n.skills.map((k) => st.data.by.get(k)).filter(Boolean)
    const calls = (s) => (formsOf(s).length ? (st.order?.calls?.[s.name]?.count ?? 0) : -1)
    const [first, ...rest] = usable.toSorted((a, b) => calls(b) - calls(a))
    if (!first) return []
    const open = st.more.has(n.key)
    const tip = open ? T.less : T.more(rest.length)
    const more = rest.length
      ? el(
          'button',
          {
            class: 'k-more',
            type: 'button',
            title: tip,
            'aria-label': `${n.label}: ${tip}`,
            'aria-expanded': String(open),
            onclick: () => {
              if (!st.more.delete(n.key)) st.more.add(n.key)
              draw()
            },
          },
          el('span', { text: `+${rest.length}` }),
          svgIcon('chevDown', 10),
        )
      : null
    return [
      line(n.key, first, { label: n.label, more }),
      rest.length
        ? el(
            'div',
            { class: `k-fold${open ? ' open' : ''}`, key: `${n.key} more`, inert: open ? null : '' },
            el(
              'div',
              { class: 'k-fold-in' },
              ...rest.map((s) => line(n.key, s, { scene: n.scene, track: open })),
              n.note ? el('div', { class: 'k-note' }, ...marked(n.note)) : null,
            ),
          )
        : null,
    ]
  }

  function flow(q) {
    const T = curT()
    const hits = new Set(st.data.nodes.filter((n) => matches(q, nodeTexts(n))))
    if (!hits.size) return null
    const cards = st.data.flow.map((b) => {
      const steps = b.steps.filter((s) => s.nodes.some((n) => hits.has(n)))
      if (!steps.length) return null
      const numbered = b.steps.length > 1
      return el(
        'div',
        { class: 'k-branch', key: b.name },
        el('h4', { text: b.name }),
        card(
          ...steps.map((s) =>
            el(
              'div',
              { class: `k-step${numbered ? '' : ' only'}`, key: s.key },
              numbered
                ? el('span', { class: 'k-no', 'aria-hidden': 'true', text: String(b.steps.indexOf(s) + 1) })
                : null,
              el('div', { class: 'k-lines' }, ...s.nodes.filter((n) => hits.has(n)).flatMap(step)),
            ),
          ),
        ),
      )
    })
    return el(
      'section',
      { key: 'flow', class: 'k-sec k-flow' },
      q.length ? el('h3', { text: T.flow }) : null,
      !q.length && st.data.flowIntro ? el('p', { class: 'k-sub', text: st.data.flowIntro }) : null,
      el('div', { class: 'k-branches' }, ...cards),
    )
  }

  function chip(place, s) {
    const forms = formsOf(s)
    rememberMark(s, forms)
    const key = `${place} ${s.name}`
    const on = st.stack.includes(s.name) || st.copied === key
    const sel = st.sel === s.name && marks.includes(s)
    return el(
      'button',
      {
        key,
        class: `k-chip${on ? ' done' : ''}${sel ? ' sel' : ''}`,
        type: 'button',
        disabled: forms.length ? null : '',
        title: forms.length ? rowTip(s, forms) : offWhy(s),
        'aria-label': `${s.name}${forms.length ? '' : `, ${offWhy(s)}`}`,
        onclick: (ev) => toggle(key, s, ev),
      },
      sign(mainForm(s, forms)?.sign[0] ?? '–', on),
      el('span', {}, ...marked(s.name)),
    )
  }

  function sheet(q) {
    const T = curT()
    const rows = st.data.scenes.filter((x) => matches(q, [x.name, ...x.skills, x.note]))
    if (!rows.length) return null
    return el(
      'section',
      { key: 'sheet', class: 'k-sec k-sheet' },
      q.length ? el('h3', { text: T.sheet }) : null,
      card(
        ...rows.map((x) =>
          el(
            'div',
            { class: 'k-scene', key: `scene ${x.name}` },
            el('h4', {}, ...marked(x.name)),
            el(
              'div',
              { class: 'k-chips' },
              ...x.skills
                .map((k) => st.data.by.get(k))
                .filter(Boolean)
                .map((s) => chip(`scene ${x.name}`, s)),
            ),
            x.note ? el('div', { class: 'k-note' }, ...marked(x.note)) : null,
          ),
        ),
      ),
    )
  }

  const ordered = (skills, q = []) => skillRows(skills, { words: q, order: st.order }).map((x) => x.s)

  function hits(q) {
    const T = curT()
    const found = ordered(st.data.skills, q)
    if (!found.length) return null
    const rows = st.allHits ? found : found.slice(0, HITS)
    const callable = rows.filter((s) => formsOf(s).length)
    if (callable.length && !callable.some((s) => s.name === st.sel)) st.sel = callable[0].name
    return el(
      'section',
      { key: 'hits', class: 'k-sec k-hits' },
      el('h3', { text: T.hits }),
      card(...rows.map((s) => item('hit', s))),
      found.length > rows.length
        ? link(T.seeAll(found.length), () => {
            st.allHits = true
            draw()
          })
        : null,
    )
  }

  const box = (title, desc, ...actions) =>
    el(
      'div',
      { class: 'state-box', key: `state ${title}` },
      el('div', { class: 'state-title', text: title }),
      el('div', { class: 'state-desc', text: desc }),
      actions.length ? el('div', { class: 'state-actions' }, ...actions) : null,
    )
  const button = (text, run) => el('button', { class: 'btn btn-primary', type: 'button', text, onclick: run })
  const again = (text = curT().retry) => button(text, () => void load(true))

  function drawSeg(segs, T) {
    morph(
      seg,
      el(
        'div',
        {
          class: 'k-seg',
          role: 'group',
          'aria-label': T.views,
          hidden: segs.length < 2,
          style: `--n:${segs.length};--at:${Math.max(
            0,
            segs.findIndex(([id]) => id === st.seg),
          )}`,
        },
        el('span', { key: 'thumb', class: 'k-seg-thumb', 'aria-hidden': 'true' }),
        ...segs.map(([id, text]) =>
          el('button', {
            key: id,
            class: `k-seg-b${st.seg === id ? ' on' : ''}`,
            type: 'button',
            'aria-pressed': String(st.seg === id),
            text,
            onclick: () => show(id),
          }),
        ),
      ),
    )
  }

  function drawPill(on, T) {
    const count = st.stack.length
    if (!on || !count) {
      morph(pill, el('div', { class: 'k-pill', hidden: true }))
      return
    }
    const text = stackText(st.stack)
    const term = st.front
    const canTerm = Boolean(term && st.stack.every((n) => canCallIn(n, term.family)))
    morph(
      pill,
      el(
        'div',
        { class: 'k-pill', role: 'status' },
        el(
          'button',
          {
            key: 'copy',
            type: 'button',
            class: 'k-pill-copy',
            title: T.recopyTip(text),
            onclick: () => void syncCopy(st.stack, true),
          },
          el('span', { class: 'k-pill-ok', 'aria-hidden': 'true', text: '✓' }),
          el('span', { class: 'k-pill-text', text }),
        ),
        canTerm
          ? el('button', {
              key: 'term',
              type: 'button',
              class: 'k-pill-term',
              disabled: adding ? '' : null,
              title: T.insertTermTip(termCalls(st.stack, term.family), term.title),
              text: T.insertTerm(term.title),
              onclick: () => void insertTerminal(),
            })
          : null,
        el(
          'button',
          {
            key: 'clear',
            type: 'button',
            class: 'k-pill-clear',
            title: T.clearBtn,
            'aria-label': T.clearBtn,
            onclick: clearStack,
          },
          svgIcon('clear', 12),
        ),
      ),
    )
  }

  const skeleton = () =>
    Array.from({ length: 5 }, () =>
      el(
        'div',
        { class: 'sk-row' },
        el('div', { class: 'sk-line', style: { width: '48%' } }),
        el('div', { class: 'sk-line', style: { width: '80%' } }),
      ),
    )

  function body(d, q) {
    if (st.seg === 'new') {
      const rows = skillRows(d.fresh, { words: q }).length
        ? d.fresh.filter((s) => matches(q, [s.name, s.scene, s.hint, s.note]))
        : []
      const callable = rows.filter((s) => formsOf(s).length)
      if (q.length && callable.length && !callable.some((s) => s.name === st.sel)) st.sel = callable[0].name
      return [rows.length ? newDays(rows) : null]
    }
    if (q.length) return [hits(q), flow(q), sheet(q)]
    if (st.seg === 'flow') {
      return [
        flow(q),
        d.fresh.length && d.skills.length > Math.min(RECENT, d.fresh.length) ? recent(d) : null,
      ]
    }
    if (st.seg === 'sheet') return [sheet(q)]
    // ADR-0138: `All` is one flat de-duplicated usage-ranked catalog without repeating tab titles or tutorials.
    return [
      el(
        'section',
        { key: 'list', class: 'k-sec k-list-sec' },
        card(...ordered(d.skills).map((s) => item('list', s))),
      ),
    ]
  }

  function draw() {
    if (!st.open) return
    const T = curT()
    if (input.getAttribute('placeholder') !== T.searchPh) input.setAttribute('placeholder', T.searchPh)
    if (input.getAttribute('aria-label') !== T.searchPh) input.setAttribute('aria-label', T.searchPh)
    if (clearBtn.getAttribute('title') !== T.clearSearch) clearBtn.setAttribute('title', T.clearSearch)
    if (clearBtn.getAttribute('aria-label') !== T.clearSearch)
      clearBtn.setAttribute('aria-label', T.clearSearch)
    const d = st.data
    marks = []
    const segs = d?.skills.length
      ? [
          ...(d.nodes.length ? [['flow', T.flow]] : []),
          ...(d.scenes.length ? [['sheet', T.sheet]] : []),
          ['all', T.all],
          ...(d.fresh.length ? [['new', T.fresh]] : []),
        ]
      : []
    if (segs.length && (!st.seg || !st.pickedSeg || !segs.some(([id]) => id === st.seg))) {
      st.seg = segs.some(([id]) => id === st.seg) && st.pickedSeg ? st.seg : segs[0][0]
    }
    drawSeg(segs, T)
    drawPill(segs.length > 0, T)
    let nodes
    if (!d) {
      if (st.unsupported)
        nodes = [
          box(
            T.updateTitle,
            T.updateDesc,
            button(T.copyUpdate, () => void h.copyUpdate()),
          ),
        ]
      else if (st.error) nodes = [box(T.errTitle, st.error, again())]
      else nodes = st.slow ? skeleton() : []
    } else if (!d.skills.length) nodes = [box(T.emptyTitle, T.emptyDesc, again(T.refresh))]
    else {
      const q = words()
      nodes = body(d, q).filter(Boolean)
      if (!nodes.length)
        nodes = [
          box(
            T.noMatchTitle,
            T.noMatchDesc(st.query.trim()),
            ...(st.seg === 'all' ? [] : [button(T.searchAll, () => show('all'))]),
            button(T.clearSearch, clearSearch),
          ),
        ]
      else if (d.hintsBroken && !q.length)
        nodes.unshift(el('div', { class: 'k-broken', key: 'broken', text: T.hintsBroken }))
    }
    morph(list, el('div', { class: 'k-list', id: 'sb-skill-list' }, ...nodes))
  }

  function onEscape() {
    if (!st.open) return false
    if (st.query) {
      clearSearch()
      return true
    }
    if (st.stack.length) {
      clearStack()
      return true
    }
    return false
  }

  function onKey(ev) {
    if (ev.isComposing || ev.keyCode === 229) return
    const by = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0
    const at = marks.findIndex((s) => s.name === st.sel)
    if (by && marks.length) {
      const next = at < 0 ? (by > 0 ? 0 : marks.length - 1) : Math.min(marks.length - 1, Math.max(0, at + by))
      st.sel = marks[next].name
      draw()
      list.querySelector('.sel')?.scrollIntoView?.({ block: 'nearest' })
    } else if (ev.key === 'Enter' && (marks[at] || (words().length && marks[0]))) {
      const s = marks[at] ?? marks[0]
      toggle(`${st.seg || 'hit'} ${s.name}`, s)
    } else if (ev.key === 'Escape') {
      if (!onEscape()) return
    } else return
    ev.preventDefault()
    ev.stopPropagation()
  }

  return {
    node,
    show() {
      if (st.open) return
      st.open = true
      st.order = st.used
      node.hidden = false
      draw()
      void lookFront()
      void load()
    },
    hide() {
      st.open = false
      node.hidden = true
    },
    focusSearch() {
      input.focus()
      input.select?.()
    },
    onEscape,
    revalidate() {
      if (!st.open) return
      noteReturn()
      void lookFront()
      void load()
    },
    onWorkspaceChanged() {
      readAt = 0
      if (!st.open) return
      void lookFront()
      void load(true)
    },
    lookFront: () => void lookFront(),
    refresh: () => load(true),
  }
}
