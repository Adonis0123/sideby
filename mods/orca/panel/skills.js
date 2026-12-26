// ADR-0139, ADR-0140, spec §3.61: find a skill, click it, and its call is where the user types. One search box and one
// list; the worker looks what is in front and says in one word what happened, shown for a moment in the clicked row.
import { findSkills } from './shared.js'

/** WHY: "copied" is read at a glance; a reason takes longer. */
const SAID_MS = { copied: 3_000, paste: 3_000 }
const REASON_MS = 6_000
/** WHY: macOS takes two presses this close for one double click, and one press is one call. */
const DOUBLE_MS = 500
const FRONT_MS = 2_000
const AHEAD_MS = 1_500
const RETRY_QUIET_MS = 200
// WHY: over 30 days of one user's calls, 8 rows ordered by earlier use held 58% of them, and 14 steps held 42% (ADR-0141).
const MOST_USED = 8
const FEW_USED = 3
const TEXT = {
  en: {
    search: 'Search skills',
    filling: 'Filling in',
    paste: (key) => `Copied. Press ${key}.`,
    chat: () => 'Copied. Paste it in the Chat.',
    copied: (_, call) => `Copied ${call}`.trim(),
    'no-host': () => 'Copied. No AI found. Paste into an AI.',
    'waits-for-you': () => 'Copied. The AI is waiting. Answer first.',
    'screen-unreadable': () => 'Copied. No place to type. Paste later.',
    'in-progress': () => 'Copied. Terminal is busy. Click again.',
    'no-skill': () => "Copied. The AI doesn't have this skill.",
    'no-answer': () => 'Might be in the input. Check it first.',
    'not-copied': () => "Couldn't copy. Click again.",
    replaced: () => 'Replaced. Click to copy again.',
    otherForm: (call) => `Copy ${call} for another AI`,
    mostUsed: 'Most used',
    recent: 'Recently installed',
    workflow: 'Workflow',
    workflowFailed: 'Could not switch. Try again.',
    words: {},
    less: 'Show less',
    auto: 'Auto',
    fill: 'Click to fill in Chats too',
    fillTip: 'Uses Orca Computer Use to put the call into the Chat in front. It never sends.',
    fillFailed: 'Could not save. Try again.',
    allowText: 'One step left: let Orca Computer Use type.',
    allow: 'Allow',
    cutOff: "Can't reach Orca, so clicks only copy for now. Try updating sideby.",
    emptyTitle: 'No skills yet',
    emptyText: 'Ask your AI to write a skill, or add one with this command:',
    noMatchTitle: (q) => `No skills match “${q}”`,
    noMatchText: 'Try another word.',
    clear: 'Clear search',
    errorTitle: 'Could not load skills',
    errorText: 'sideby did not respond. Wait a moment, then click Try again.',
    'error old':
      'Your version of sideby is too old. Run the command below in a terminal to update it, then click Try again.',
    'error missing':
      'sideby was not found. Run the command below in a terminal to install it, then click Try again.',
    retry: 'Try again',
  },
  zh: {
    search: '搜索技能',
    filling: '正在填入',
    paste: (key) => `已复制，按 ${key} 粘贴`,
    chat: () => '已复制，去输入框粘贴',
    copied: (_, call) => `已复制 ${call}`.trim(),
    'no-host': () => '已复制，没找到 AI，请粘贴到 AI 里',
    'waits-for-you': () => '已复制，AI 在等你，先回复它',
    'screen-unreadable': () => '已复制，没找到输入框，请稍后粘贴',
    'in-progress': () => '已复制，终端正在输入，再点一次',
    'no-skill': () => '已复制，当前 AI 没有这个技能',
    'no-answer': () => '可能已填入，先看一下输入框',
    'not-copied': () => '复制失败，再点一次',
    replaced: () => '已被替换，点击重新复制',
    otherForm: (call) => `复制 ${call} 给其他 AI 用`,
    mostUsed: '最常用',
    recent: '最近安装',
    workflow: '流程',
    workflowFailed: '没切换成功，再试一次。',
    words: {
      'My workflow': '我的流程',
      'Idea to ship': '从想法到上线',
      Steps: '步骤',
      Clarify: '理清想法',
      'Write a spec': '写需求说明',
      Plan: '定计划',
      'Split into tasks': '拆任务',
      'Set up a worktree': '建工作目录',
      Build: '动手写',
      'Fix a bug': '修 bug',
      Review: '审查',
      'Check it works': '验证',
      Ship: '提交发布',
      'Look back': '回顾',
    },
    less: '收起',
    auto: '自动',
    fill: '点一下也直接填进 Chat',
    fillTip: '用 Orca Computer Use 把写法填进前面的 Chat，不会发送。',
    fillFailed: '没保存成功，再试一次。',
    allowText: '还差一步：允许 Orca Computer Use 输入文字。',
    allow: '去允许',
    cutOff: '暂时连不上 Orca，点击只会复制。更新 sideby 后再试。',
    emptyTitle: '还没有技能',
    emptyText: '让 AI 写一个技能，或运行这条命令添加：',
    noMatchTitle: (q) => `没有找到“${q}”`,
    noMatchText: '换个词试试。',
    clear: '清空搜索',
    errorTitle: '无法加载技能',
    errorText: 'sideby 没有响应。请稍后再点击“重试”。',
    'error old': '已安装的 sideby 版本太旧了。请在终端里运行下面的命令更新，再点击“重试”。',
    'error missing': '没找到 sideby。请在终端里运行下面的命令安装，再点击“重试”。',
    retry: '重试',
  },
}
const FIX = { old: 'sideby update', missing: 'npm install -g sideby' }
const CJK = /[\u3400-\u9fff]/

// WHY: every click copies, so after a later one a row must not say "copied" any more. It says that the call is gone when
// there was no time to paste it; a word that something went wrong stays.
const STAYS = ['filling', 'no-answer', 'not-copied', 'replaced']
const outdated = (say, since) =>
  !say || STAYS.includes(say) ? say : Date.now() - since < DOUBLE_MS ? 'replaced' : null

export function createSkillsView({ el, svgIcon, morph, request, zh, opened, mostUsed }) {
  const t = TEXT[zh ? 'zh' : 'en']
  const dayForm = new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-US', { month: 'short', day: 'numeric' })
  const dayOf = (iso) => {
    const [y, m, d] = (iso ?? '').slice(0, 10).split('-').map(Number)
    return d ? dayForm.format(new Date(y, m - 1, d)) : ''
  }

  let list = null
  let tries = 0
  /** The AI in front, whether it is in a Chat, and the switch with whether Orca's helper may act. */
  let front = { family: '', chat: false, fill: null, cutOff: false }
  let shown = false
  let picked = 0
  let timer = null
  let fillSay = ''
  const open = new Set()
  /** What rows say, each for a moment. */
  const said = new Map()
  const hush = new Map()

  const input = el('input', {
    class: 'sb-search-input',
    type: 'search',
    placeholder: t.search,
    'aria-label': t.search,
    autocomplete: 'off',
    spellcheck: 'false',
    oninput: () => {
      picked = 0
      draw()
      box.scrollTop = 0
    },
    onkeydown: (ev) => {
      if (ev.isComposing || ev.keyCode === 229) return
      const found = hits()
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        if (!found.length) return
        ev.preventDefault()
        picked = Math.max(0, Math.min(found.length - 1, picked + (ev.key === 'ArrowDown' ? 1 : -1)))
        draw()
        box.querySelector('.k-row.sel')?.scrollIntoView({ block: 'nearest' })
      } else if (ev.key === 'Enter' && found[picked]) {
        ev.preventDefault()
        const s = found[picked]
        void ask(`search ${s.name}`, 'skills.use', { name: s.name }, `find ${s.name}`).then((got) => {
          if (got?.say === null) search('')
        })
      } else if (ev.key === 'Escape' && input.value) {
        ev.preventDefault()
        search('')
      }
    },
  })
  const wipe = el(
    'button',
    {
      class: 'search-clear',
      type: 'button',
      hidden: true,
      title: t.clear,
      'aria-label': t.clear,
      onclick: () => {
        search('')
        input.focus()
      },
    },
    svgIcon('clear', 12),
  )
  const box = el('div', { class: 'k-list' })
  // WHY: set here, as a redraw keeps only the handlers of what it draws.
  box.addEventListener('pointermove', () => comes())
  const foot = el('div', { class: 'k-foot', hidden: true })
  // WHY: a status inside a button is read by nobody, neither a screen reader nor Orca's helper.
  const live = el('p', { class: 'k-live', role: 'status' })
  const node = el(
    'section',
    { class: 'sb-skills', hidden: true, 'aria-label': t.search },
    el(
      'div',
      { class: 'sb-search-area' },
      el('div', { class: 'sb-search-box' }, svgIcon('search', 13.5), input, wipe),
    ),
    box,
    foot,
    live,
  )

  const hits = () => {
    const q = input.value.trim()
    if (!list?.ok || !q) return []
    // WHY: a step is found by the name it is shown with, also where that is a translation.
    const as = (tag) => (t.words[tag] ? [tag, t.words[tag]] : [tag])
    const rows = mine() ? list.skills : list.skills.map((s) => ({ ...s, tags: (s.tags ?? []).flatMap(as) }))
    return findSkills(rows, q)
  }
  function search(q) {
    input.value = q
    picked = 0
    draw()
  }

  function tell(at, say, call = '') {
    clearTimeout(hush.get(at))
    if (!say && !said.has(at)) return
    if (say) said.set(at, { say, call, since: Date.now() })
    else said.delete(at)
    if (say)
      hush.set(
        at,
        setTimeout(() => tell(at), SAID_MS[say] ?? REASON_MS),
      )
    draw()
  }

  let last = { id: '', row: '', at: 0, busy: false }
  async function ask(id, method, params, at, call = '') {
    if (last.id === id && (last.busy || Date.now() - last.at < DOUBLE_MS)) {
      last.at = Date.now()
      tookKeys()
      return undefined
    }
    for (const [row, { say, since }] of [...said])
      if (row !== at && outdated(say, since) !== say) tell(row, outdated(say, since))
    const fills = method === 'skills.use' && front.chat && front.fill?.on && front.fill.ready
    const mine = { id, row: at, at: Date.now(), busy: true, fills }
    last = mine
    const got = await request(method, params).catch(() => ({ say: 'no-answer' }))
    mine.busy = false
    if (got.family !== undefined) front.family = got.family
    if (last === mine) tell(at, got.say, call)
    else if (last.row !== at) tell(at, outdated(got.say, Date.now()))
    draw()
    return got
  }
  let dots = 0
  /** ADR-0140: the change that tells Orca's helper that its click did something. */
  function tick() {
    dots = (dots + 1) % 3
    // WHY: the helper answers at once only for one change in the panel shortly after its click, so the word comes now.
    if (last.busy && last.fills && said.get(last.row)?.say !== 'filling') tell(last.row, 'filling')
    else draw()
  }

  // WHY: any press here while a Chat is filled takes the keyboard from it, also one that starts nothing (the second of
  // a double click). The worker must know, and the keys that still come here must not land in the search field.
  const filling = () => last.busy && last.fills
  const tookKeys = () => filling() && void request('skills.pressed').catch(() => {})
  // WHY: a press on a skill is counted by the worker when it starts a fill, and in `ask` when it starts none.
  window.addEventListener('pointerdown', (ev) => ev.target.closest?.('.k-go') || tookKeys(), true)
  window.addEventListener(
    'keydown',
    (ev) => {
      if (!filling() || ev.metaKey || ev.ctrlKey) return
      ev.preventDefault()
      ev.stopImmediatePropagation()
    },
    true,
  )

  // WHY: a press with the mouse gives the keyboard back to the terminal; someone who came by keyboard stays here.
  const press = (run) => (ev) => {
    run()
    if (ev.detail) void request('skills.back').catch(() => {})
  }

  // WHY: a click waits for the press and the release of the button; the press alone says which skill it is.
  let pressed = ''
  // ADR-0142: with the mouse on its way, the worker reads Orca's window, and the click need not wait for that.
  let aheadAt = 0
  function comes() {
    if (!front.chat || !front.fill?.on || !front.fill.ready || last.busy) return
    if (Date.now() - aheadAt < AHEAD_MS) return
    aheadAt = Date.now()
    void request('skills.ahead').catch(() => {})
  }

  function formsOf(s) {
    const all = Object.entries(s.calls)
    const short = all.filter(([, c]) => !c.startsWith('/skill:'))
    const forms = short.length ? short : all
    const main = all.find(([id]) => id === front.family) ?? forms.find(([, c]) => c[0] === '/') ?? forms[0]
    return { call: main[1], other: forms.find(([, c]) => c[0] !== main[1][0]) }
  }

  const sayOf = ({ say, call }) =>
    say === 'filling' ? t.filling + '.'.repeat(1 + dots) : (t[say] ?? t['no-answer'])(list.paste, call)

  function row(s, at, { label, aside, day, more, sel, line = s.hint } = {}) {
    const { call, other } = formsOf(s)
    const now = said.get(at)
    const word = now ? sayOf(now) : ''
    const about = !zh && CJK.test(line ?? '') ? (s.description ?? line) : line
    const say = (text) => el('span', { class: word ? 'k-say said' : 'k-say', key: 'say' }, text)
    return el(
      'div',
      { class: sel ? 'k-row sel' : 'k-row', key: at },
      el(
        'button',
        {
          class: label ? 'k-go one' : 'k-go',
          type: 'button',
          title: label ? (about ?? '') : null,
          onpointerdown: (ev) => {
            if (ev.button || ev.ctrlKey || ev.pointerType === 'touch') return
            pressed = at
            void ask(`use ${at}`, 'skills.use', { name: s.name }, at)
          },
          onclick: (ev) => {
            const done = ev.detail > 0 && pressed === at
            pressed = ''
            if (!done) void ask(`use ${at}`, 'skills.use', { name: s.name }, at)
          },
        },
        label
          ? [el('span', { class: 'k-name' }, label), say(word || (aside ? about : call))]
          : [
              el(
                'span',
                { class: 'k-top' },
                el('span', { class: 'k-name' }, call),
                s.auto ? el('span', { class: 'k-tag' }, t.auto) : null,
                day ? el('span', { class: 'k-day' }, day) : null,
              ),
              say(word || about || '\u00a0'),
            ],
      ),
      more ?? null,
      other
        ? el(
            'button',
            {
              class: 'k-alt',
              type: 'button',
              title: t.otherForm(other[1]),
              'aria-label': t.otherForm(other[1]),
              onclick: () =>
                ask(`other ${at}`, 'skills.copy', { name: s.name, family: other[0] }, at, other[1]),
            },
            other[1].startsWith('/skill:') ? '/skill:' : other[1][0],
          )
        : null,
    )
  }

  const fold = (key, isOpen, kids) =>
    el(
      'div',
      { class: isOpen ? 'k-fold open' : 'k-fold', key: `fold ${key}` },
      el('div', { class: 'k-fold-in' }, kids),
    )

  function step(names, n, at) {
    const all = n.skills.map((k) => names.get(k)).filter(Boolean)
    const [first, ...rest] = all
    if (!first) return []
    const isOpen = open.has(at)
    // WHY: skills of one step often share their short line, and then only the longer one tells them apart.
    const own = (s) => s.description && (!zh || CJK.test(s.description))
    const line = (s) => (own(s) && all.some((x) => x !== s && x.hint === s.hint) ? s.description : s.hint)
    const more = rest.length
      ? el(
          'button',
          {
            class: 'k-more',
            type: 'button',
            'aria-expanded': String(isOpen),
            onclick: press(() => {
              if (!open.delete(at)) open.add(at)
              draw()
            }),
          },
          isOpen ? t.less : `+${rest.length}`,
        )
      : null
    return [
      row(first, at, { label: n.label, more }),
      rest.length
        ? fold(
            at,
            isOpen,
            rest.map((s) => row(s, `${at} ${s.name}`, { line: line(s) })),
          )
        : null,
    ]
  }

  // WHY: what comes with sideby is named in English; what the user wrote stays as it is.
  const mine = () => list.workflows?.find((w) => w.id === list.workflow)?.own !== false
  const said1 = (text, own) => (own ? text : (t.words[text] ?? text))

  /** ADR-0141: one part of the list under a heading that folds it; how it was left is kept. */
  function part(key, title, count, dflt, body) {
    const isOpen = opened(key) ?? dflt
    return el(
      'section',
      { class: 'k-sec', key: `part ${key}` },
      el(
        'h3',
        null,
        el(
          'button',
          {
            class: isOpen ? 'k-part open' : 'k-part',
            type: 'button',
            'aria-expanded': String(isOpen),
            onclick: press(() => {
              opened(key, !isOpen)
              draw()
            }),
          },
          el('span', { class: 'k-chev' }, svgIcon('chevDown', 12)),
          el('span', { class: 'k-part-name' }, title),
          el('span', { class: 'k-count' }, String(count)),
        ),
      ),
      fold(key, isOpen, el('div', { class: 'k-card' }, body)),
    )
  }

  const flow = (names) =>
    list.flow.map((b, bi) =>
      part(
        JSON.stringify([list.workflow, b.branch]),
        b.branch ? said1(b.branch, mine()) : (t.words.Steps ?? 'Steps'),
        b.steps.reduce((n, nodes) => n + nodes.length, 0),
        bi === 0,
        b.steps.map((nodes, si) => {
          const lines = nodes.flatMap((n, ni) =>
            step(names, { ...n, label: said1(n.label, mine()) }, `${list.workflow} ${bi} ${si} ${ni}`),
          )
          return el(
            'div',
            { class: 'k-step', key: `${si}` },
            b.steps.length > 1 ? el('span', { class: 'k-no' }, String(si + 1)) : null,
            el('div', { class: 'k-nodes' }, lines),
          )
        }),
      ),
    )

  let choosing = ''
  let chooseSay = ''
  async function choose(id) {
    if (choosing || id === list.workflow) return
    choosing = id
    chooseSay = ''
    draw()
    const got = await request('skills.workflow', { id }).catch(() => null)
    choosing = ''
    if (got?.ok) take(got)
    else chooseSay = t.workflowFailed
    draw()
  }
  function chooser() {
    const all = list.workflows ?? []
    const intro = chooseSay || list.flowIntro
    if (all.length < 2 && !intro) return null
    const now = choosing || list.workflow
    return el(
      'div',
      { class: 'k-flow', key: 'workflow' },
      all.length > 1 &&
        el(
          'label',
          { class: 'k-pick' },
          el('span', null, t.workflow),
          el(
            'select',
            { onchange: (ev) => void choose(ev.target.value) },
            all.map((w) =>
              el('option', { value: w.id, selected: w.id === now }, said1(w.name, w.own && w.id !== 'mine')),
            ),
          ),
          el('span', { class: 'k-chev' }, svgIcon('chevDown', 12)),
        ),
      intro ? el('p', { class: 'k-intro' }, intro) : null,
    )
  }

  function idle() {
    const names = new Map(list.skills.map((s) => [s.name, s]))
    // WHY: the counts can come after the list, and a part that grows in above the others would push them down.
    if (list.ranked)
      mostUsed(
        list.skills
          .filter((s) => s.used)
          .slice(0, MOST_USED)
          .map((s) => s.name),
      )
    const used = mostUsed()
      .map((k) => names.get(k))
      .filter(Boolean)
    const card = (rows) => el('div', { class: 'k-card' }, rows)
    if (!list.flow.length && !used.length)
      return el(
        'section',
        { class: 'k-sec', key: 'all' },
        card(list.skills.map((s) => row(s, `all ${s.name}`))),
      )
    const recent = list.recent.map((k) => names.get(k)).filter(Boolean)
    return [
      used.length >= FEW_USED || !list.flow.length
        ? part(
            'used',
            t.mostUsed,
            used.length,
            true,
            used.map((s) => row(s, `used ${s.name}`, { label: formsOf(s).call, aside: true })),
          )
        : null,
      list.flow.length ? [chooser(), flow(names)] : null,
      recent.length
        ? part(
            'recent',
            t.recent,
            recent.length,
            !list.flow.length,
            recent.map((s) => row(s, `recent ${s.name}`, { day: dayOf(s.installedAt) })),
          )
        : null,
    ]
  }

  const empty = (key, title, text, code, action) =>
    el(
      'div',
      { class: 'k-empty', key },
      el('b', null, title),
      el('p', { class: 'k-text' }, text),
      code ? el('code', { class: 'k-code' }, code) : null,
      action ?? null,
    )
  const button = (text, run) => el('button', { class: 'k-btn', type: 'button', onclick: run }, text)

  function content() {
    if (!list)
      return el(
        'div',
        { class: 'k-bars', key: 'bars', 'aria-hidden': 'true' },
        Array.from({ length: 8 }, () => el('i')),
      )
    if (!list.ok)
      return empty(
        'error',
        t.errorTitle,
        t[`error ${list.why}`] ?? t.errorText,
        FIX[list.why],
        button(t.retry, retry),
      )
    if (!list.skills.length) return empty('none', t.emptyTitle, t.emptyText, 'npx skills add <owner/repo> -g')
    const q = input.value.trim()
    if (!q) return idle()
    const found = hits()
    if (!found.length)
      return empty(
        'no-match',
        t.noMatchTitle(q),
        t.noMatchText,
        null,
        button(t.clear, () => {
          search('')
          input.focus()
        }),
      )
    return el(
      'section',
      { class: 'k-sec', key: 'found' },
      el(
        'div',
        { class: 'k-card' },
        found.map((s, i) => row(s, `find ${s.name}`, { sel: i === picked })),
      ),
    )
  }

  function drawFoot() {
    const { fill, cutOff } = front
    foot.hidden = (!fill && !cutOff) || !list?.ok || !list.skills.length
    if (foot.hidden) return
    const waits = !cutOff && fill?.on && fill.ready === false
    const note = fillSay || (cutOff ? t.cutOff : '')
    const next = el(
      'div',
      { class: 'k-foot' },
      fill &&
        el(
          'button',
          {
            class: 'k-switch',
            type: 'button',
            role: 'switch',
            'aria-checked': String(fill.on),
            title: t.fillTip,
            onclick: () => setFill(!front.fill.on),
          },
          el('span', { class: 'k-switch-text' }, t.fill),
          el('span', { class: 'k-knob', 'aria-hidden': 'true' }),
        ),
      el(
        'div',
        { class: waits || note ? 'k-fold open' : 'k-fold' },
        el(
          'div',
          { class: 'k-fold-in k-allow' },
          el('span', null, note || t.allowText),
          waits && !note ? button(t.allow, () => void request('skills.allow').catch(() => {})) : null,
        ),
      ),
    )
    morph(foot, next)
  }

  function draw() {
    wipe.hidden = !input.value
    if (!shown) return
    morph(box, el('div', { class: 'k-list' }, content()))
    const now = said.get(last.row)
    const word = now && list?.ok ? sayOf(now) : ''
    if (live.textContent !== word) live.textContent = word
    drawFoot()
  }

  let saving = false
  async function setFill(on) {
    if (saving) return
    saving = true
    fillSay = ''
    const was = front.fill
    // WHY: whether the helper may act is known with the answer; until then nothing below the switch may flash.
    front.fill = { on, ready: true }
    draw()
    const got = await request('skills.fill', { on }).catch(() => null)
    saving = false
    front.fill = got?.ok && got.fill ? got.fill : was
    if (!got?.ok) fillSay = t.fillFailed
    draw()
  }

  function see(got) {
    if (saving || !got) return
    const next = {
      family: got.family ?? front.family,
      chat: got.chat === true,
      fill: got.fill ?? null,
      cutOff: got.cutOff === true,
    }
    if (JSON.stringify(next) === JSON.stringify(front)) return
    front = next
    draw()
  }
  function take({ family, chat, fill, cutOff, ...got }) {
    see({ family, chat, fill, cutOff })
    if (got.ok) tries = 0
    // WHY: a list on the screen stays when a later read fails or could not count the use, and the same list draws
    // nothing again.
    const same = got.place === undefined || got.place === list?.place
    const uncounted = list?.ranked && !got.ranked && got.workflow === list.workflow
    if (list?.ok && same && (!got.ok || uncounted)) return
    if (JSON.stringify(got) === JSON.stringify(list)) return
    list = got
    draw()
  }
  const load = (params) =>
    request('skills.list', params)
      .catch(() => ({ ok: false, lost: true }))
      .then(take)
  // WHY: a request made while Orca starts the plugin anew has no answer; the next one that has reads the list again.
  function poll(got) {
    see(got)
    // WHY: sideby may still be starting; a failure that stays is left to the user's own click.
    if (list?.lost) void load()
    else if (list?.ok === false && tries < 3) {
      tries++
      void load({ again: true })
    }
  }
  /** WHY: a retry that takes a moment shows the bars of a first load; one that fails at once must not flash them. */
  function retry() {
    const slow = setTimeout(() => {
      list = null
      draw()
    }, RETRY_QUIET_MS)
    void load({ again: true }).then(() => clearTimeout(slow))
  }

  return {
    node,
    take,
    tick,
    refresh: () => load(),
    focusSearch: () => {
      input.focus()
      input.select()
    },
    show() {
      shown = true
      node.hidden = false
      // WHY: a failed answer may be long mended.
      if (list?.ok === false) list = null
      draw()
      void load()
      // WHY: Orca tells a plugin nothing when another tab comes to the front, and the row shows that AI's form of the call.
      timer ??= setInterval(() => {
        if (document.visibilityState !== 'hidden') void request('skills.front').then(poll, () => {})
      }, FRONT_MS)
    },
    hide() {
      shown = false
      node.hidden = true
      clearInterval(timer)
      timer = null
    },
  }
}
