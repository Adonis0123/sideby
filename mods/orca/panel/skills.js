// ADR-0135: the Skills view. It starts from what the user is doing (the flow and the cheat sheet of their hint file) and
// copies a skill's call on a click. The list logic is shared with the web Panel (shared.js).
import { highlightParts, newSkills, skillRows } from './shared.js'

const ALT = /mac/i.test(globalThis.navigator?.platform ?? '') ? '⌥' : 'Alt'

const TEXT = {
  en: {
    searchPh: 'Search what you are doing, or a skill',
    clearSearch: 'Clear search',
    all: 'All',
    flow: 'Flow',
    sheet: 'Cheat sheet',
    fresh: (n) => `New ${n}`,
    views: 'What to show',
    recent: 'Recently installed',
    recentSub: (n) => `Latest ${n}`,
    seeNew: (n) => `See all ${n}`,
    hide: 'Hide',
    show: 'Show',
    front: 'Click any skill to add it to',
    frontTip: (t) => `Go to “${t}”`,
    frontCopy: 'Click a skill to copy it for',
    pickFront: 'Which one are you in?',
    pickNone: 'Choose…',
    pickTip: 'Orca does not say which chat you are looking at. Choose it here.',
    pickTerminal: 'Terminal',
    pickChat: 'Chat',
    pickFirst: 'Choose the chat at the top first. The skill goes there.',
    writeTip: (call, t) => `Write to “${t}” with ${call} (${ALT}-click copies it)`,
    writePh: 'Add what you want, then press Enter',
    writeTo: 'To',
    writeKeys: 'Enter sends · Shift+Enter for a new line',
    send: 'Send',
    sending: 'Sending…',
    cancel: 'Close',
    sent: (t) => `Sent to “${t}”.`,
    queued: (t) => `“${t}” is working. It gets your message when this turn ends.`,
    sayWhy: {
      ended: 'This chat is closed. Your text is still here.',
      'waits-for-you': 'This chat asks you something first. Answer it in the chat.',
      'in-progress': 'Your last message is still on its way.',
    },
    sayFailed: 'Orca did not take it, and nothing was sent. Try again.',
    sayUnclear: 'It may have been sent. Look at the chat before you send it again.',
    noFront: 'No chat open. Click a skill to copy it.',
    noFrontTip: 'Open a chat in an Orca terminal, and a click adds the skill to it.',
    addTip: (call, t) => `Add ${call} to “${t}” (${ALT}-click copies it)`,
    added: (call, t) => `Added ${call} to “${t}”. Go on typing, or press Enter.`,
    addedAfter: (call, t) => `Added ${call} after the text in “${t}”.`,
    addUnclear: 'It may have been added. Look at the input before you click again.',
    whyCopied: (why, call) => `${why} Copied ${call} instead.`,
    why: {
      'no-chat': 'No chat is open.',
      'orca-silent': 'Orca did not answer.',
      'waits-for-you': 'This chat asks you something first.',
      'no-skill': 'This chat cannot use this skill.',
      'screen-unreadable': 'sideby cannot see the input of this chat.',
      'this-session': 'sideby cannot type into this chat.',
      'shared-terminal': 'Two chats share this terminal.',
      old: 'Update sideby and restart Orca to add skills.',
    },
    whyElse: 'Could not add it.',
    more: (n) => `${n} more for this`,
    less: 'Show fewer',
    sheetSub: 'Click a skill to use it. A dot means it runs only when you call it.',
    newTitle: 'New skills',
    newSub: 'Newest first. Auto ones can also start by themselves.',
    about: 'Notes',
    locale: 'en-US',
    today: 'Today',
    yesterday: 'Yesterday',
    others: 'Other skills',
    list: 'All skills',
    listSub: 'The ones you use most come first.',
    hits: 'Skills',
    hitsSub: 'Enter uses the marked one',
    seeAll: (n) => `Show all ${n}`,
    manual: 'Manual',
    auto: 'Auto',
    manualTip: 'Runs only when you call it',
    autoTip: 'The AI starts it by itself; you can also call it',
    copyTip: (call, ais) => `Copy ${call} (${ais})`,
    copied: (t) => `Copied ${t}`,
    copyFailed: (t) => `Could not copy. The text is: ${t}`,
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
    sheet: '速查表',
    fresh: (n) => `新增 ${n}`,
    views: '显示哪些',
    recent: '最近安装',
    recentSub: (n) => `最新 ${n} 个`,
    seeNew: (n) => `看全部 ${n} 个`,
    hide: '收起',
    show: '展开',
    front: '点任意 skill，加到',
    frontTip: (t) => `跳到「${t}」`,
    frontCopy: '点 skill 复制，用在',
    pickFront: '你现在在哪个对话？',
    pickNone: '请选择…',
    pickTip: 'Orca 不会告诉插件你正看着哪个对话，请在这里选。',
    pickTerminal: '终端',
    pickChat: 'Chat',
    pickFirst: '先在顶部选好对话，skill 会加到那里。',
    writeTip: (call, t) => `用 ${call} 给「${t}」写一条（按住 ${ALT} 再点是复制）`,
    writePh: '接着写你要做什么，按回车发送',
    writeTo: '发给',
    writeKeys: '回车发送 · Shift+回车换行',
    send: '发送',
    sending: '正在发送…',
    cancel: '关闭',
    sent: (t) => `已发给「${t}」`,
    queued: (t) => `「${t}」正在工作，这一轮结束后会收到`,
    sayWhy: {
      ended: '这个对话已经关闭，你写的字还在。',
      'waits-for-you': '这个对话正在问你问题，请先去回答。',
      'in-progress': '上一条还在发送。',
    },
    sayFailed: 'Orca 没有收下，什么都没发出去，请再试一次。',
    sayUnclear: '可能已经发出去了，先看一眼对话再决定要不要重发。',
    noFront: '没有打开的对话，点 skill 就是复制。',
    noFrontTip: '在 Orca 终端里打开一个对话，点一下就能加进去。',
    addTip: (call, t) => `把 ${call} 加到「${t}」（按住 ${ALT} 再点是复制）`,
    added: (call, t) => `已把 ${call} 加到「${t}」，接着打字或按回车`,
    addedAfter: (call, t) => `已把 ${call} 加在「${t}」已有文字的后面`,
    addUnclear: '可能已经加入，先看一眼输入框再点。',
    whyCopied: (why, call) => `${why}已改为复制 ${call}。`,
    why: {
      'no-chat': '没有打开的对话。',
      'orca-silent': 'Orca 没有回答。',
      'waits-for-you': '这个对话正在问你问题。',
      'no-skill': '这个对话用不了这个 skill。',
      'screen-unreadable': '看不到这个对话的输入框。',
      'this-session': 'sideby 不能往这个对话里输入。',
      'shared-terminal': '同一个终端里有两个对话。',
      old: '更新 sideby 并重启 Orca 后才能加入。',
    },
    whyElse: '没能加入。',
    more: (n) => `这一步还有 ${n} 个`,
    less: '收起',
    sheetSub: '点 skill 名就能用。带点的要你自己叫才会用。',
    newTitle: '新增 skill',
    newSub: '最新的在前。标「自动」的，AI 也会自己用。',
    about: '注意事项',
    locale: 'zh-CN',
    today: '今天',
    yesterday: '昨天',
    others: '其他 skill',
    list: '全部 skill',
    listSub: '用得最多的在前。',
    hits: 'Skill',
    hitsSub: '按回车用选中的',
    seeAll: (n) => `显示全部 ${n} 个`,
    manual: '手动',
    auto: '自动',
    manualTip: '你叫它才会用',
    autoTip: 'AI 会自己用，你也可以叫它',
    copyTip: (call, ais) => `复制 ${call}（${ais}）`,
    copied: (t) => `已复制 ${t}`,
    copyFailed: (t) => `复制失败，文字在这里：${t}`,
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
 * `h` gives what app.js already has: `el`, `svgIcon`, `morph`, `toast`, `request`, `zh`, `copyUpdate`, and `recentShut`,
 * which reads and, given a value, saves whether Recently installed is collapsed.
 */
export function createSkillsView(h) {
  const { el, svgIcon, morph } = h
  const T = h.zh ? TEXT.zh : TEXT.en
  const st = {
    open: false,
    query: '',
    seg: 'all',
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
    othersOpen: false,
    copied: '',
    /** ADR-0135: the chat in front of the user: undefined until known, null when there is none to type into. */
    front: undefined,
    /** ADR-0137: every place a click could go, when there are several. */
    targets: [],
    /** ADR-0137: the Chat the draft is for; it stays the same when the user moves to another workspace. */
    draft: null,
  }
  let loading = null
  let readAt = 0
  let doneTimer = null
  let looking = null
  let adding = false
  let sending = false
  let pending = null
  let marks = []

  const input = el('input', {
    class: 'sb-search-input',
    type: 'search',
    placeholder: T.searchPh,
    'aria-label': T.searchPh,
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
      title: T.clearSearch,
      'aria-label': T.clearSearch,
      onclick: clearSearch,
    },
    svgIcon('clear', 12),
  )
  clearBtn.hidden = true
  const seg = el('div', { class: 'k-seg', role: 'group', 'aria-label': T.views })
  const list = el('div', { class: 'k-list', id: 'sb-skill-list' })
  const where = el('div', { class: 'k-front', role: 'status' })
  const draftBox = el('textarea', {
    class: 'k-words',
    rows: '1',
    placeholder: T.writePh,
    'aria-label': T.writePh,
    spellcheck: 'false',
    onkeydown: (ev) => onWriteKey(ev),
  })
  const to = el('span', { class: 'k-to' })
  const sendBtn = el('button', {
    class: 'btn btn-primary',
    type: 'button',
    text: T.send,
    onclick: () => void say(),
  })
  const problem = el('p', { class: 'k-problem', role: 'alert' })
  problem.hidden = true
  const write = el(
    'div',
    { class: 'k-fold k-write', inert: '' },
    el(
      'div',
      { class: 'k-fold-in' },
      el(
        'div',
        { class: 'k-draft' },
        draftBox,
        problem,
        el(
          'div',
          { class: 'k-draft-foot' },
          to,
          el('button', { class: 'btn', type: 'button', text: T.cancel, onclick: () => closeDraft() }),
          sendBtn,
        ),
      ),
    ),
  )
  const node = el(
    'section',
    { class: 'sb-skills', 'aria-label': 'Skills' },
    el(
      'div',
      { class: 'k-top' },
      el(
        'div',
        { class: 'sb-search-box' },
        svgIcon('search', 13.5),
        input,
        clearBtn,
        el('span', { class: 'kbd-hint', text: '/' }),
      ),
      seg,
      where,
      write,
    ),
    list,
  )
  node.hidden = true
  // WHY: Orca tells nobody that another tab of the workspace came to the front; the pointer comes here before a click.
  node.addEventListener('pointerenter', () => void lookFront())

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
    const next = res?.ok ? res.front : null
    const targets = (res?.ok && res.targets) || []
    if (JSON.stringify([next, targets]) === JSON.stringify([st.front, st.targets])) return
    const switched = st.front && next && next.key !== st.front.key
    st.front = next
    st.targets = targets
    draw()
    if (switched && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      where.animate?.([{ background: 'var(--sb-brand-soft-strong)' }, { background: 'transparent' }], {
        duration: 600,
        easing: 'ease-out',
      })
  }

  async function pick(key) {
    const next = pending
    pending = null
    setFront(await h.request('skills.pick', { key }).catch(() => null))
    if (st.draft && st.front?.sends && st.front.key !== st.draft.key) aim(st.front)
    if (next && st.front) void use(next.key, next.s)
  }

  function load(force = false) {
    if (loading) return loading
    if (!force && Date.now() - readAt < REVALIDATE_GAP_MS) return Promise.resolve()
    readAt = Date.now()
    const slow = setTimeout(() => {
      st.slow = true
      if (!st.data) draw()
    }, SLOW_MS)
    loading = h
      .request('skills.list')
      .catch((err) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }))
      .then(async (res) => {
        // WHY: the counts decide the order and the skill a flow line copies, so the first list waits a moment for them.
        if (res?.ok && !st.order)
          await Promise.race([count(), new Promise((r) => setTimeout(r, COUNT_WAIT_MS))])
        clearTimeout(slow)
        loading = null
        st.slow = false
        st.unsupported = Boolean(res?.unsupported)
        if (!res?.ok) {
          st.error = res?.error || T.errTitle
          draw()
          return
        }
        st.error = null
        const sig = JSON.stringify(res)
        if (st.data?.sig !== sig) st.data = shape(res, sig)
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
    const mapped = new Set([...nodes, ...scenes].flatMap((x) => x.skills))
    return {
      sig,
      skills: res.skills,
      families: res.families,
      by,
      flow,
      flowIntro: res.flowIntro,
      nodes,
      scenes,
      hintsBroken: res.hintsBroken,
      fresh: newSkills(res.skills, Date.now()),
      guided: flow.length > 0 || scenes.length > 0,
      others: res.skills.filter((s) => !mapped.has(s.name)),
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
    draw()
    list.scrollTop = 0
  }

  function show(name) {
    st.seg = name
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

  const callOf = (s, forms = formsOf(s)) =>
    (st.front && forms.find((f) => f.call === s.families[st.front.family]?.invocation)) || null
  const mainForm = (s, forms = formsOf(s)) => callOf(s, forms) ?? forms[0]
  const mainTip = (s, forms) => {
    const form = mainForm(s, forms)
    if (!callOf(s, forms) || (st.front.kind === 'chat' && !st.front.sends))
      return T.copyTip(form.call, form.ais.join(', '))
    return (st.front.kind === 'chat' ? T.writeTip : T.addTip)(form.call, st.front.title)
  }

  async function use(key, s, ev, again = false) {
    if (ev?.altKey) return copy(key, s, mainForm(s))
    if (!st.front && st.targets.length) {
      pending = { key, s }
      where.querySelector('.k-pick')?.focus()
      return h.toast(T.pickFirst)
    }
    if (!callOf(s) || (st.front.kind === 'chat' && !st.front.sends)) return copy(key, s, mainForm(s))
    if (st.front.kind === 'chat') return startDraft(s)
    // WHY: a second click before Orca answers would put the call in twice.
    if (adding) return
    adding = true
    const res = await h.request('skills.add', { name: s.name }).catch(() => null)
    adding = false
    const { outcome = 'unconfirmed', reason = '' } = res ?? {}
    // WHY: the user may have changed chats since the bar was drawn; it went to the one in front, so the bar follows.
    if (res?.key !== st.front?.key) await lookFront()
    if (outcome === 'added') {
      h.toast((res.after ? T.addedAfter : T.added)(res.text, res.title))
      return done(key)
    }
    if (outcome === 'unconfirmed') return h.toast(T.addUnclear)
    // WHY: the workspace changed after the bar was drawn, and the bar shows it now.
    if (!again && (reason === 'chat' || reason === 'pick')) return use(key, s, null, true)
    await copy(key, s, mainForm(s), T.why[reason] ?? T.whyElse)
  }

  /** ADR-0137: Orca lets nobody fill a Chat's input, so the user writes here and sends with their own Enter. */
  function startDraft(s) {
    const { call } = callOf(s)
    const rest = draftBox.value.replace(/^\s*[/$][^\s]+\s*/, '')
    st.draft = { skill: s }
    draftBox.value = `${call} ${rest}`
    aim(st.front)
    write.classList.add('open')
    write.removeAttribute('inert')
    draftBox.focus()
    draftBox.setSelectionRange?.(draftBox.value.length, draftBox.value.length)
  }

  function aim(f) {
    const { skill } = st.draft
    const was = st.draft.family && skill.families[st.draft.family]?.invocation
    const now = skill.families[f.family]?.invocation
    if (was && now && was !== now && draftBox.value.startsWith(was))
      draftBox.value = now + draftBox.value.slice(was.length)
    st.draft = { skill, key: f.key, family: f.family, title: f.title }
    const name = st.targets.length > 1 ? targetName(f) : f.title
    to.replaceChildren(el('span', { text: T.writeTo }), el('b', { title: name, text: name }))
    to.setAttribute('title', T.writeKeys)
    tell('')
  }

  function tell(text) {
    problem.textContent = text
    problem.hidden = !text
  }

  function closeDraft() {
    st.draft = null
    draftBox.value = ''
    tell('')
    write.classList.remove('open')
    write.setAttribute('inert', '')
  }

  function onWriteKey(ev) {
    // WHY: Enter that ends a Chinese or Japanese composition must not send.
    if (ev.isComposing || ev.keyCode === 229) return
    if (ev.key === 'Escape') closeDraft()
    else if (ev.key === 'Enter' && !ev.shiftKey) void say()
    else return
    ev.preventDefault()
    ev.stopPropagation()
  }

  async function say() {
    const { draft } = st
    const text = draftBox.value.trim()
    if (!draft || !text || sending) return
    sending = true
    sendBtn.disabled = true
    sendBtn.textContent = T.sending
    draftBox.readOnly = true
    tell('')
    const res = await h.request('skills.say', { key: draft.key, text }).catch(() => null)
    sending = false
    sendBtn.disabled = false
    sendBtn.textContent = T.send
    draftBox.readOnly = false
    const { outcome = 'unconfirmed', reason = '' } = res ?? {}
    if (outcome === 'sent' || outcome === 'queued') {
      h.toast(T[outcome](draft.title))
      return closeDraft()
    }
    tell(outcome === 'unconfirmed' ? T.sayUnclear : (T.sayWhy[reason] ?? T.sayFailed))
    draftBox.focus()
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

  function offWhy(s) {
    if (s.aiOnly) return T.ai
    const why = Object.values(s.families).find((f) => f.why && f.why !== 'folders')?.why
    return T[why] ?? T.none
  }

  async function copy(key, s, form, why = '') {
    const res = await h
      .request('skills.copy', { name: s.name, family: form.family })
      .catch((err) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }))
    if (!res?.ok) return h.toast(res?.error || T.gone)
    if (!res.copied) return h.toast(T.copyFailed(res.text))
    h.toast(why ? T.whyCopied(why, res.text) : T.copied(res.text))
    done(key)
  }

  /** WHY: the sign and the check share one cell, so a copied button keeps its width. */
  const sign = (text, key) =>
    el(
      'span',
      { class: `k-sign${st.copied === key ? ' done' : ''}`, 'aria-hidden': 'true' },
      el('span', { text }),
      el('span', { class: 'k-check', text: '✓' }),
    )

  /** ADR-0135: with a chat in front the row itself is the button; without one, the other forms can be copied. */
  const extras = (key, s, forms) =>
    (callOf(s, forms) ? [] : forms.slice(1)).map((f) => {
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
          onclick: () => void copy(at, s, f),
        },
        sign(f.sign, at),
      )
    })

  const isManual = (s) =>
    s.manual || Object.values(s.families).every((f) => f.state !== 'listed' && f.state !== 'name-only')

  /** WHY: most skills run only when called, so only the others are marked. */
  const tag = (s) => (isManual(s) ? null : el('span', { class: 'k-tag', title: T.autoTip, text: T.auto }))

  function nameBtn(place, s, forms) {
    const text = marked(s.name)
    if (!forms.length) return el('span', { class: 'k-name', title: s.name }, ...text)
    return el(
      'button',
      {
        class: 'k-name',
        type: 'button',
        title: mainTip(s, forms),
        onclick: (ev) => void use(place, s, ev),
      },
      ...text,
    )
  }

  const itemAttrs = (at, place, s, forms, more = '') => ({
    key: at,
    class: `k-item${forms.length ? '' : ' off'}${more}${st.copied === at ? ' done' : ''}${st.sel === s.name && marks.includes(s) && /^(hit|new)$/.test(place) ? ' sel' : ''}`,
    onclick: (ev) => {
      if (forms.length && !ev.target.closest?.('button, .k-fold')) void use(at, s, ev)
    },
  })
  const hintLine = (s, forms, full) =>
    el(
      'div',
      { class: 'k-hint', title: full ? null : (s.hint ?? '') },
      ...(forms.length ? marked(s.hint || T.noHint) : [offWhy(s)]),
    )

  function item(place, s, { date = false } = {}) {
    const forms = formsOf(s)
    const at = `${place} ${s.name}`
    const day = date && s.installedAt ? dayName(s.installedAt.slice(0, 10)) : ''
    return el(
      'div',
      itemAttrs(at, place, s, forms),
      el(
        'div',
        { class: 'k-what' },
        el(
          'div',
          { class: 'k-l1' },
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
    const forms = formsOf(s)
    const at = `new ${s.name}`
    // WHY: a search that matched only the note must show where.
    const found = words().some((w) => matches([w], [s.note]) && !matches([w], [s.name, s.hint]))
    const open = found || st.more.has(at)
    return el(
      'div',
      itemAttrs(at, 'new', s, forms, ' full'),
      el(
        'div',
        { class: 'k-l1' },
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
    const days = Map.groupBy(rows, (s) => (s.installedAt ?? '').slice(0, 10))
    return el(
      'section',
      { key: 'new', class: 'k-sec k-new', 'aria-label': T.newTitle },
      el('p', { class: 'k-sub', text: T.newSub }),
      ...[...days].map(([day, list]) =>
        el(
          'div',
          { key: day, class: 'k-day' },
          el('h4', {}, el('span', { text: dayName(day) }), el('span', { text: String(list.length) })),
          card(...list.map(newItem)),
        ),
      ),
    )
  }

  const link = (text, onclick, more = {}) =>
    el('button', { class: 'k-link', type: 'button', text, onclick, ...more })

  const section = (key, title, sub, ...body) =>
    el(
      'section',
      { key, class: `k-sec k-${key}` },
      el('h3', { text: title }),
      sub ? el('p', { class: 'k-sub', text: sub }) : null,
      ...body,
    )

  const card = (...rows) => el('div', { class: 'k-card' }, ...rows)

  function recent({ fresh }) {
    const shut = h.recentShut()
    return el(
      'section',
      { key: 'recent', class: 'k-sec k-recent' },
      ...[
        el(
          'div',
          { class: 'k-head' },
          el('h3', { text: T.recent }),
          el('span', { class: 'k-sub', text: T.recentSub(Math.min(RECENT, fresh.length)) }),
          fresh.length > RECENT ? link(T.seeNew(fresh.length), () => show('new')) : null,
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
              ...fresh.slice(0, RECENT).map((s) => item('recent', s, { date: true })),
            ),
          ),
        ),
      ],
    )
  }

  const nodeTexts = (n) => [n.label, n.scene, ...n.skills, n.note]

  function line(place, s, { label, scene, more = null }) {
    const forms = formsOf(s)
    const key = `${place} ${s.name}`
    const first = mainForm(s, forms)
    const hint = label ? '' : first ? (s.hint === scene ? '' : s.hint) : offWhy(s)
    const about = [s.hint, s.note]
    return el(
      'div',
      { class: `k-line${label ? '' : ' sub'}${st.copied === key ? ' done' : ''}`, key },
      el(
        'button',
        {
          class: 'k-go',
          type: 'button',
          disabled: first ? null : '',
          title: first ? [mainTip(s, forms), ...about].filter(Boolean).join('\n') : offWhy(s),
          onclick: (ev) => void use(key, s, ev),
        },
        label ? el('b', {}, ...marked(label)) : null,
        el('span', { class: 'k-call' }, sign(first?.sign ?? '–', key), el('span', {}, ...marked(s.name))),
        hint ? el('span', { class: 'k-hint' }, ...marked(hint)) : null,
      ),
      ...extras(key, s, forms),
      more,
    )
  }

  /** ADR-0135: a step with several skills copies the one the user calls most; the rest are one click away. */
  function step(n) {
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
              ...rest.map((s) => line(n.key, s, { scene: n.scene })),
              n.note ? el('div', { class: 'k-note' }, ...marked(n.note)) : null,
            ),
          )
        : null,
    ]
  }

  function flow(q) {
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
    return section('flow', T.flow, st.data.flowIntro, el('div', { class: 'k-branches' }, ...cards))
  }

  function chip(place, s) {
    const forms = formsOf(s)
    const key = `${place} ${s.name}`
    const manual = isManual(s)
    return el(
      'button',
      {
        key,
        class: `k-chip${manual ? ' manual' : ''}${st.copied === key ? ' done' : ''}`,
        type: 'button',
        disabled: forms.length ? null : '',
        title: forms.length ? `${mainTip(s, forms)} · ${manual ? T.manualTip : T.autoTip}` : offWhy(s),
        'aria-label': `${s.name}, ${forms.length ? (manual ? T.manual : T.auto) : offWhy(s)}`,
        onclick: (ev) => void use(key, s, ev),
      },
      sign(mainForm(s, forms)?.sign[0] ?? '–', key),
      el('span', {}, ...marked(s.name)),
    )
  }

  function sheet(q) {
    const rows = st.data.scenes.filter((x) => matches(q, [x.name, ...x.skills, x.note]))
    if (!rows.length) return null
    return section(
      'sheet',
      T.sheet,
      T.sheetSub,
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
    const found = ordered(st.data.skills, q)
    if (!found.length) return null
    const rows = st.allHits ? found : found.slice(0, HITS)
    marks = rows
    if (!rows.some((s) => s.name === st.sel)) st.sel = rows[0].name
    return section(
      'hits',
      T.hits,
      T.hitsSub,
      card(...rows.map((s) => item('hit', s))),
      found.length > rows.length
        ? link(T.seeAll(found.length), () => {
            st.allHits = true
            draw()
          })
        : null,
    )
  }

  function others({ others: rest }) {
    const open = st.othersOpen
    return el(
      'section',
      { key: 'others', class: 'k-sec k-others' },
      ...[
        el(
          'button',
          {
            class: 'k-head k-toggle',
            type: 'button',
            'aria-expanded': String(open),
            onclick: () => {
              st.othersOpen = !open
              draw()
            },
          },
          el('b', { text: T.others }),
          el('span', { class: 'k-sub', text: String(rest.length) }),
          svgIcon('chevDown', 12),
        ),
        el(
          'div',
          { class: `k-fold${open ? ' open' : ''}`, inert: open ? null : '' },
          el('div', { class: 'k-fold-in' }, card(...ordered(rest).map((s) => item('other', s)))),
        ),
      ],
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
  const again = (text = T.retry) => button(text, () => void load(true))

  function drawSeg(segs) {
    morph(
      seg,
      el(
        'div',
        {
          class: 'k-seg',
          role: 'group',
          'aria-label': T.views,
          hidden: segs.length < 2,
          style: `--n:${segs.length};--at:${segs.findIndex(([id]) => id === st.seg)}`,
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

  const targetName = (t) => {
    const twin = st.targets.some((x) => x !== t && x.title === t.title)
    const said = (t.said ?? '').replace(/[*_`#>\s]+/g, ' ').trim()
    const more = twin && said ? ` · ${said.length > 32 ? `${said.slice(0, 32)}…` : said}` : ''
    return `${t.kind === 'chat' ? T.pickChat : T.pickTerminal} · ${t.title}${more}`
  }

  function drawFront(on) {
    const f = st.front
    const many = st.targets.length > 1
    const family = f && st.data?.families.find((x) => x.id === f.family)
    const go = () => st.front && h.openChat(st.front)
    const lead = f ? (f.kind === 'chat' && !f.sends ? T.frontCopy : T.front) : T.pickFront
    const which = many
      ? el(
          'select',
          {
            class: 'k-pick',
            title: T.pickTip,
            'aria-label': T.pickFront,
            onchange: (ev) => void pick(ev.target.value),
          },
          f ? null : el('option', { value: '', key: 'none', text: T.pickNone }),
          ...st.targets.map((t) => el('option', { value: t.key, key: t.key, text: targetName(t) })),
        )
      : f &&
        el('button', {
          type: 'button',
          class: 'k-chat',
          title: T.frontTip(f.title),
          text: f.title || family?.title || f.family,
          onclick: go,
        })
    morph(
      where,
      el(
        'div',
        {
          class: `k-front${f ? '' : many ? ' ask' : ' none'}`,
          role: 'status',
          hidden: !on || f === undefined,
        },
        el('span', { class: 'k-dot', 'aria-hidden': 'true' }),
        ...(f || many
          ? [
              el('span', { class: many && f ? 'k-lead' : null, text: lead }),
              which,
              many && f
                ? el(
                    'button',
                    {
                      type: 'button',
                      class: 'k-go-chat',
                      title: T.frontTip(f.title),
                      'aria-label': T.frontTip(f.title),
                      onclick: go,
                    },
                    svgIcon('ext', 12),
                  )
                : null,
              family && !many ? el('span', { class: 'k-ai', text: family.title }) : null,
            ]
          : [el('span', { title: T.noFrontTip, text: T.noFront })]),
      ),
    )
    const select = where.querySelector('.k-pick')
    if (select && select.value !== (f?.key ?? '')) select.value = f?.key ?? ''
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
    if (st.seg === 'flow') return [flow(q)]
    if (st.seg === 'sheet') return [sheet(q)]
    if (st.seg === 'new') {
      const rows = skillRows(d.fresh, { words: q }).length
        ? d.fresh.filter((s) => matches(q, [s.name, s.scene, s.hint, s.note]))
        : []
      if (q.length) marks = rows
      if (q.length && !rows.some((s) => s.name === st.sel)) st.sel = rows[0]?.name ?? null
      return [rows.length ? newDays(rows) : null]
    }
    if (q.length) return [hits(q), flow(q), sheet(q)]
    return [
      d.nodes.length ? flow(q) : null,
      d.fresh.length && d.skills.length > Math.min(RECENT, d.fresh.length) ? recent(d) : null,
      d.scenes.length ? sheet(q) : null,
      d.guided
        ? d.others.length
          ? others(d)
          : null
        : section('list', T.list, T.listSub, card(...ordered(d.skills).map((s) => item('list', s)))),
    ]
  }

  function draw() {
    if (!st.open) return
    const d = st.data
    marks = []
    const segs = d?.skills.length
      ? [
          ['all', T.all],
          ...(d.nodes.length ? [['flow', T.flow]] : []),
          ...(d.scenes.length ? [['sheet', T.sheet]] : []),
          ...(d.fresh.length ? [['new', T.fresh(d.fresh.length)]] : []),
        ]
      : []
    if (!segs.some(([id]) => id === st.seg)) st.seg = 'all'
    drawSeg(segs)
    drawFront(segs.length > 0)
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

  function onKey(ev) {
    if (ev.isComposing) return
    const by = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0
    const at = marks.findIndex((s) => s.name === st.sel)
    if (by && marks.length) {
      st.sel = marks[Math.min(marks.length - 1, Math.max(0, at + by))].name
      draw()
      list.querySelector('.k-item.sel')?.scrollIntoView?.({ block: 'nearest' })
    } else if (ev.key === 'Enter' && marks[at]) {
      const s = marks[at]
      const form = mainForm(s)
      if (form) void use(`${st.seg === 'new' ? 'new' : 'hit'} ${s.name}`, s)
    } else if (ev.key === 'Escape' && st.query) clearSearch()
    else return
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
    revalidate() {
      if (!st.open) return
      void lookFront()
      void load()
    },
    lookFront: () => void lookFront(),
    refresh: () => load(true),
  }
}
