// ADR-0139, ADR-0140, ADR-0168, ADR-0169, spec §3.61: find a skill, click it, and its call is where the user types. One
// search box and one list; the worker looks what is in front and says in one word what happened, shown in the clicked row.
import { findSkills } from './shared.js'

/** WHY: "copied" is read at a glance; a reason takes longer. */
const SAID_MS = { copied: 3_000, paste: 3_000 }
const REASON_MS = 6_000
/** WHY: macOS takes two presses this close for one double click, and one press is one call. */
const DOUBLE_MS = 500
const FRONT_MS = 2_000
const RETRY_QUIET_MS = 200
const PROGRESS_MS = 160
/** ADR-0168: this Orca lets the plugin put nothing in, so it is not asked again. */
const REFUSED = ['not_permitted', 'capability_denied', 'unknown_method']
// WHY: over 30 days of one user's calls, 8 rows ordered by earlier use held 58% of them, and 14 steps held 42% (ADR-0141).
const MOST_USED = 8
const FEW_USED = 3
const FEW_MANUAL = 8
/** WHY: as long as the CSS takes to fold a row away. */
const MOVE_MS = 160
const UNDO_MS = 8_000
// ADR-0143: the AIs a choice of the user hides a skill from, for a sideby whose preview does not say it.
const CAN_HIDE = ['claude']
const AI = {
  claude: 'Claude Code',
  codex: 'Codex',
  grok: 'Grok Build',
  pi: 'pi',
  agy: 'Antigravity CLI',
}
const TEXT = {
  en: {
    search: 'Search skills',
    paste: () => 'Copied',
    first: () => 'Copied. Paste at start of message.',
    limited: () => 'Orca rate limit. Try again shortly.',
    copying: () => 'Copying…',
    inserting: () => 'Inserting…',
    pick: () => 'Select the skill in Chat.',
    copied: (_, call) => `Copied ${call}`.trim(),
    'no-host': () => 'Copied. No AI found. Paste into an AI.',
    'waits-for-you': () => 'Copied. The AI is waiting. Answer first.',
    'screen-unreadable': () => 'Copied. No place to type. Paste later.',
    'in-progress': () => 'Copied. Terminal is busy. Click again.',
    'no-skill': () => "Copied. The AI doesn't have this skill.",
    'no-answer': () => 'Might be in the input. Check it first.',
    'not-copied': () => "Couldn't copy. Click again.",
    otherForm: (call) => `Copy ${call} for another AI`,
    mostUsed: 'Most used',
    recent: 'Recently installed',
    workflow: 'Workflow',
    workflowFailed: 'Could not switch. Try again.',
    words: {},
    manual: {
      title: 'Only when you call it',
      hint: 'The AI does not see these, so they take no room and are not picked by mistake.',
      front: (ai) => `${ai} still sees these. You can call them all the same.`,
      still: (ai) => `${ai} still sees it`,
      own: 'Set by the skill itself',
      make: 'Use only when I call it',
      makeTip: 'Use only when I call it: the AI stops seeing this skill, and you can still click it.',
      back: 'Let the AI use it too',
      backTip: 'Only when you call it. Click to let the AI use it too.',
      ownMark: 'Only when you call it, set by the skill itself',
      more: (n) => `Show ${n} more`,
      and: ' and ',
      preview: (ais, name) =>
        `From the next session you open with sideby on, ${ais} no longer sees ${name}. You can still call it.`,
      previewStill: (ais, many) => `${ais} still ${many ? 'see' : 'sees'} it.`,
      previewNone: (ais, many) =>
        `${ais} still ${many ? 'see' : 'sees'} it, so this only marks it in your list.`,
      previewBack: (ais, name) =>
        `From the next session you open with sideby on, ${ais} sees ${name} again and may use it by itself.`,
      previewBackNone: 'This only takes the mark off in your list.',
      cancel: 'Cancel',
      saving: 'Saving…',
      moved: 'Added to “Only when you call it”.',
      movedBack: 'Taken out of “Only when you call it”.',
      undo: 'Undo',
      failed: (name) => `Could not save, so nothing changed for ${name}. Try again.`,
      undoFailed: 'Could not undo. Try again.',
      lookFailed: 'sideby did not respond, so nothing changed. Try again.',
      gone: (name) => `${name} is no longer here, so nothing changed.`,
      aiOnly: (name) => `${name} is only for the AI, and you cannot call it, so nothing changed.`,
      old: 'Your version of sideby is too old for this. Run this in a terminal, then try again:',
    },
    less: 'Show less',
    auto: 'Auto',
    cutOff: 'Cannot tell which tab is active here, so clicking a skill only copies it.',
    anywhere: {
      offer: 'In this chat, skills run only at the start of a message.',
      turnOn: 'Let skills run anywhere',
      ask: 'To let skills run anywhere, sideby will add one setting to ~/.gemini/config/hooks.json. It works in every Antigravity session on this computer. Your messages are not changed.',
      change: 'See the change',
      add: 'Add setting',
      notNow: 'Not now',
      busy: 'Saving…',
      on: 'On. Skills now run anywhere in a message, also in chats already open.',
      off: 'Setting removed. Skills run only at the start of a message again.',
      undo: 'Undo',
      failed: 'Could not update the setting. Nothing was changed.',
      again: 'Try again',
    },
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
    paste: () => '已复制',
    first: () => '已复制，请粘贴到消息最开头',
    limited: () => 'Orca 已限制连点，稍后再试',
    copying: () => '正在复制…',
    inserting: () => '正在填入…',
    pick: () => '请在 Chat 的列表中选中技能',
    copied: (_, call) => `已复制 ${call}`.trim(),
    'no-host': () => '已复制，没找到 AI，请粘贴到 AI 里',
    'waits-for-you': () => '已复制，AI 在等你，先回复它',
    'screen-unreadable': () => '已复制，没找到输入框，请稍后粘贴',
    'in-progress': () => '已复制，终端正在输入，再点一次',
    'no-skill': () => '已复制，当前 AI 没有这个技能',
    'no-answer': () => '可能已填入，先看一下输入框',
    'not-copied': () => '复制失败，再点一次',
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
    manual: {
      title: '只在你点的时候用',
      hint: 'AI 看不到这些技能，不占位置，也不会误用。',
      front: (ai) => `${ai} 仍会看到这些技能，你照样能点。`,
      still: (ai) => `${ai} 仍会看到它`,
      own: '技能自己设定的',
      make: '只在我点的时候用',
      makeTip: '只在我点的时候用：AI 不再看到这个技能，你照样能点它。',
      back: '让 AI 也能用',
      backTip: '只在你点的时候用。点一下，让 AI 也能用。',
      ownMark: '只在你点的时候用，技能自己设定的',
      more: (n) => `显示其余 ${n} 个`,
      and: '、',
      preview: (ais, name) => `从 sideby 下次打开的会话起，${ais} 看不到 ${name}，你照样能点它。`,
      previewStill: (ais) => `${ais} 仍会看到它。`,
      previewNone: (ais) => `${ais} 仍会看到它，这只是在列表里做个标记。`,
      previewBack: (ais, name) => `从 sideby 下次打开的会话起，${ais} 又能看到 ${name}，也可能自己用它。`,
      previewBackNone: '这只是去掉列表里的标记。',
      cancel: '取消',
      saving: '正在保存…',
      moved: '已加到「只在你点的时候用」。',
      movedBack: '已从「只在你点的时候用」移出。',
      undo: '撤销',
      failed: (name) => `没保存成功，${name} 没有变。再试一次。`,
      undoFailed: '没能撤销，再试一次。',
      lookFailed: 'sideby 没有响应，什么都没有改。再试一次。',
      gone: (name) => `${name} 已经不在了，什么都没有改。`,
      aiOnly: (name) => `${name} 只给 AI 用，你不能直接点它，所以什么都没有改。`,
      old: '已安装的 sideby 版本太旧，还不能这样做。在终端里运行下面的命令，再试一次：',
    },
    less: '收起',
    auto: '自动',
    cutOff: '无法识别当前所在的标签页，点击技能只会复制。',
    anywhere: {
      offer: '在这个聊天里，技能只在消息开头生效。',
      turnOn: '让技能在任意位置生效',
      ask: '为了让技能在任意位置生效，sideby 会在 ~/.gemini/config/hooks.json 里添加一条设置，对本机所有 Antigravity 会话有效，不会改动你的消息。',
      change: '查看改动',
      add: '添加设置',
      notNow: '暂不',
      busy: '正在保存…',
      on: '已开启，技能写在消息任意位置都能生效，已打开的聊天也一样。',
      off: '已移除这条设置，技能又只在消息开头生效。',
      undo: '撤销',
      failed: '没能更新设置，没有改动任何内容。',
      again: '重试',
    },
    emptyTitle: '还没有技能',
    emptyText: '让 AI 写一个技能，或运行这条命令添加：',
    noMatchTitle: (q) => `没有找到「${q}」`,
    noMatchText: '换个词试试。',
    clear: '清空搜索',
    errorTitle: '无法加载技能',
    errorText: 'sideby 没有响应。请稍后再点击「重试」。',
    'error old': '已安装的 sideby 版本太旧了。请在终端里运行下面的命令更新，再点击「重试」。',
    'error missing': '没找到 sideby。请在终端里运行下面的命令安装，再点击「重试」。',
    retry: '重试',
  },
}
const FIX = { old: 'sideby update', missing: 'npm install -g sideby' }
const CJK = /[\u3400-\u9fff]/

const pending = (say) => say === 'copying' || say === 'inserting'
const copyHint = (say) => !pending(say) && !['no-answer', 'not-copied', 'pick'].includes(say)

export function createSkillsView({ el, svgIcon, morph, request, insertSkill, zh, opened, mostUsed }) {
  const t = TEXT[zh ? 'zh' : 'en']
  const dayForm = new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-US', { month: 'short', day: 'numeric' })
  const dayOf = (iso) => {
    const [y, m, d] = (iso ?? '').slice(0, 10).split('-').map(Number)
    return d ? dayForm.format(new Date(y, m - 1, d)) : ''
  }

  let list = null
  let tries = 0
  let canInsert = typeof insertSkill === 'function'
  // WHY: `fresh` is seen since the view was opened (an older look only draws rows); undefined chatKey means unread.
  let front = { family: '', chat: false, terminal: false, chatKey: undefined, cutOff: false, fresh: false }
  /** WHY: counts what is one stay in this view, so an answer to a question from the stay before says nothing about now. */
  let stay = 0
  let heard = { worker: '', seq: 0, list: 0 }
  const ended = new Set()
  function isRunning(worker) {
    if (!worker || worker === heard.worker) return true
    if (ended.has(worker)) return false
    if (heard.worker) ended.add(heard.worker)
    heard = { worker, seq: 0, list: 0 }
    return true
  }
  function isNewest({ workerId, frontSeq }) {
    if (!isRunning(workerId)) return false
    if (!frontSeq) return true
    if (frontSeq < heard.seq) return false
    heard.seq = frontSeq
    return true
  }
  window.addEventListener('blur', () => {
    last.left = true
  })
  let shown = false
  let picked = 0
  let timer = null
  const open = new Set()
  /** What rows say, each for a moment. */
  const said = new Map()
  const hush = new Map()
  const hints = new Map()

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
        const query = input.value
        const choice = chooseSkill(s, `find ${s.name}`, 0, `search ${s.name}`)
        const mine = last
        void choice.then((got) => {
          if (
            got?.say === null &&
            last === mine &&
            mine.stay === stay &&
            mine.place === list?.place &&
            input.value === query
          )
            search('')
        })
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
  // WHY: it folds, so nothing above it moves, and the text stays while its fold shuts.
  const foot = el(
    'div',
    { class: 'k-foot' },
    el('div', { class: 'k-fold-in' }, el('div', { class: 'k-foot-line' }, t.cutOff)),
  )
  // ADR-0177: '' offers, then 'ask' (with `diff`), 'on', 'off', 'failed' (with `why`) or 'later'.
  let anywhere = { at: '' }
  let footSays = ''
  let footHeld = false
  async function setAnywhere(params) {
    // WHY: the words stay while it is saved, so the line does not fold to one word and open again.
    const buttons = [...foot.querySelectorAll('button')]
    footHeld = foot.contains(document.activeElement)
    for (const b of buttons) b.disabled = true
    if (buttons[0]) buttons[0].textContent = t.anywhere.busy
    footSays = ''
    const got = await request('skills.anywhere', params).catch(() => null)
    anywhere = got?.ok
      ? { at: params.undo ? 'off' : 'on', undo: got.changed === true }
      : { at: 'failed', why: got?.why, params }
    if (got?.list) take(got.list)
    drawFoot()
  }
  // WHY: the change is known before the user is asked for it, so a file sideby cannot change says so here.
  async function askAnywhere() {
    const got = await request('skills.anywhere', {}).catch(() => null)
    if (got?.list) take(got.list)
    anywhere = !got?.ok
      ? { at: 'failed', why: got?.why }
      : got.diff
        ? { at: 'ask', diff: got.diff }
        : { at: 'on' }
    drawFoot()
  }
  function anywhereLine() {
    const a = t.anywhere
    const go = (at) => () => {
      anywhere = { at }
      drawFoot()
    }
    const row = (text, ...buttons) => [
      el('p', { class: 'k-foot-text' }, text),
      el(
        'div',
        { class: 'k-acts' },
        buttons.map(([label, run]) => el('button', { class: 'k-btn', type: 'button', onclick: run }, label)),
      ),
    ]
    if (anywhere.at === 'ask') {
      const [text, acts] = row(a.ask, [a.add, () => setAnywhere({ apply: true })], [a.notNow, go('later')])
      const change = el(
        'details',
        { class: 'k-foot-diff' },
        el('summary', {}, a.change),
        el('pre', {}, anywhere.diff),
      )
      return [text, change, acts]
    }
    if (anywhere.at === 'on')
      return row(a.on, ...(anywhere.undo ? [[a.undo, () => setAnywhere({ undo: true })]] : []))
    if (anywhere.at === 'off') return row(a.off, [a.turnOn, askAnywhere])
    if (anywhere.at === 'failed') {
      const { params } = anywhere
      return row(anywhere.why || a.failed, [a.again, params ? () => setAnywhere(params) : askAnywhere])
    }
    return row(a.offer, [a.turnOn, askAnywhere])
  }
  function drawFoot() {
    const some = list?.ok && list.skills.length > 0
    const cannotTell = front.cutOff && !canInsert && some
    const inChat = some && front.chat && front.family === 'agy'
    // WHY: it can be changed elsewhere, and the list read since is right.
    if (list?.anywhere && anywhere.at === (list.anywhere.agy ? 'off' : 'on')) anywhere = { at: '' }
    const offer = inChat && (list.anywhere?.agy === false ? anywhere.at !== 'later' : anywhere.at !== '')
    const wasOpen = foot.classList.contains('open')
    foot.className = cannotTell || offer ? 'k-foot open' : 'k-foot'
    // WHY: the text stays while its fold shuts, and the same text is not drawn again under the pointer.
    const says = cannotTell ? 'cutOff' : offer ? JSON.stringify(anywhere) : footSays
    if (says === footSays) return
    footSays = says
    const line = foot.querySelector('.k-foot-line')
    const fold = line.parentElement
    const was = line.offsetHeight
    const held = footHeld || line.contains(document.activeElement)
    footHeld = false
    line.replaceChildren(...(cannotTell ? [t.cutOff] : anywhereLine()))
    if (held) line.querySelector('button')?.focus({ preventScroll: true })
    const to = line.offsetHeight
    if (wasOpen && was !== to && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      fold.animate?.([{ height: `${was}px` }, { height: `${to}px` }], { duration: 160, easing: 'ease-out' })
  }
  // WHY: a status inside a button is read by nobody, not even a screen reader.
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

  let spoken = ''
  function announce() {
    const now = said.get(spoken)
    const word = now && list?.ok ? sayOf(now) : moveWord()
    if (live.textContent !== word) live.textContent = word
  }

  function tell(at, say, { quiet, ...more } = {}) {
    clearTimeout(hush.get(at))
    hush.delete(at)
    if (!say && !said.has(at)) return
    if (say) {
      if (!quiet) spoken = at
      said.set(at, { say, ...more })
      if (!pending(say))
        hush.set(
          at,
          setTimeout(() => tell(at), SAID_MS[say] ?? REASON_MS),
        )
    } else said.delete(at)
    // ADR-0173: rebuilding all the folded rows here can cost an entire frame.
    const hint = hints.get(at)
    if (hint?.node) {
      const word = say ? sayOf(said.get(at)) : ''
      hint.node.className = word ? 'k-say said' : 'k-say'
      hint.node.textContent = word || hint.normal
      if (word) hint.node.setAttribute('title', word)
      else hint.node.removeAttribute('title')
    }
    announce()
  }

  // WHY: the double-click window starts at the press itself, as Orca can take a second to answer.
  let last = { id: '', row: '', at: 0 }
  let presses = 0
  function pressed(id, row, action) {
    const { terminal, chatKey, fresh } = front
    const seen = { stay, place: list?.place, terminal, chatKey, family: fresh ? front.family : '' }
    last = { id, row, n: ++presses, at: Date.now(), ...seen }
    waitFor(last, action)
    return last
  }
  function waitFor(mine, action) {
    mine.timer = setTimeout(() => {
      if (last === mine && mine.stay === stay && mine.place === list?.place)
        tell(mine.row, action, { n: mine.n })
    }, PROGRESS_MS)
  }
  const sameTarget = () =>
    last.stay === stay &&
    last.place === list?.place &&
    last.terminal === front.terminal &&
    (front.chatKey === undefined || last.chatKey === front.chatKey) &&
    (!last.family || !front.family || last.family === front.family)
  const isRecent = (id) => last.id === id && !last.failed && Date.now() - last.at < DOUBLE_MS

  const hasNewer = (at, n) => said.get(at)?.n > n

  let clip = 0
  /** WHY: only a copy that worked takes the one before off the clipboard, so only then the other rows change their word. */
  function copied(n, at) {
    if (n < clip) return
    clip = n
    for (const [row, { say }] of said) {
      if (row !== at && copyHint(say)) tell(row)
    }
  }

  function stampSeen(mine, got, asked) {
    if (asked === stay && mine.chatKey === undefined && got?.chatKey !== undefined) {
      mine.chatKey = got.chatKey
      mine.terminal = got.terminal === true
      mine.family = got.family ?? mine.family
    }
  }

  async function ask(id, method, params, at, call = '') {
    // WHY: typing gives the keyboard back to the terminal between the two presses of a double click, and what the panel
    // saw in front can be 2 s old at the first and new at the second. The worker looked at both, so it decides.
    const withinWindow = last.stay === stay && isRecent(id)
    if (withinWindow && !last.left && sameTarget()) {
      last.at = Date.now()
      return undefined
    }
    const typing = method === 'skills.use' && front.terminal
    return send(
      pressed(id, at, typing ? 'inserting' : 'copying'),
      method,
      withinWindow ? { ...params, again: true } : params,
      call,
    )
  }
  async function send(mine, method, params, call = '') {
    const { row: at, n } = mine
    const got = (await request(method, params).catch((err) =>
      err?.code === 'rate_limited' ? { say: 'limited', copied: false } : null,
    )) ?? { say: 'no-answer' }
    clearTimeout(mine.timer)
    mine.failed = got.say === 'not-copied' || got.say === 'limited'
    stampSeen(mine, got, mine.stay)
    if (last === mine && mine.stay === stay && got.family !== undefined && isNewest(got)) {
      if (got.family !== front.family) {
        front.family = got.family
        draw()
      }
    }
    if (got.copied ?? !['not-copied', 'replaced', 'no-answer'].includes(got.say)) copied(n, at)
    // WHY: a later press of the same row has its own word.
    if (
      mine.stay === stay &&
      mine.place === list?.place &&
      (last === mine || last.row !== at) &&
      !hasNewer(at, n)
    ) {
      const say = mine.limited && got.say === 'paste' ? 'limited' : got.say
      // WHY: "Not now" is for now: who meets the limit again gets the offer again, and a click ends the word of success.
      if (anywhere.at === (say === 'first' ? 'later' : 'on')) {
        anywhere = { at: '' }
        drawFoot()
      }
      const gone = say === 'replaced' || (n < clip && copyHint(say))
      tell(at, gone ? null : say, { call, n, quiet: last !== mine })
    }
    return got
  }

  // ADR-0173: a second terminal check can finish before the first, but a Chat needs its gesture now.
  let routed = Promise.resolve()
  function terminalAtClick() {
    const target = request('skills.front', { atClick: true }).catch(() => null)
    const end = Promise.withResolvers()
    const timer = setTimeout(end.resolve, RETRY_QUIET_MS)
    const before = routed
    routed = Promise.all([before, end.promise]).then(() => {})
    return {
      ready: Promise.race([Promise.all([before, target]), end.promise]),
      release() {
        clearTimeout(timer)
        end.resolve()
      },
    }
  }

  // ADR-0170: a Chat or launch card can cover an active terminal.
  async function chooseSkill(s, at, detail, id = `use ${at}`) {
    // WHY: the user can be in another Chat or workspace by the time Orca or the worker has looked, and the worker has to
    // know which skill was clicked and for whom.
    const origin = {
      originPlace: list.place ?? '',
      originChat: front.chatKey ?? '',
      originFamily: front.fresh ? front.family : '',
    }
    if (!canInsert) return ask(id, 'skills.use', { name: s.name, ...origin }, at)
    const withinWindow = last.stay === stay && isRecent(id)
    // The last poll can still name the previous split. Only the host knows the current composer.
    const newPress = last.left && (front.terminal || detail === 1)
    if (withinWindow && !last.coalesces && !newPress && sameTarget()) {
      last.at = Date.now()
      return undefined
    }
    // ADR-0173: only Orca can order two insertions. Waiting here would lose the second gesture.
    const mine = pressed(id, at, 'inserting')
    const asked = stay
    const turn = front.fresh ? terminalAtClick() : null
    let res
    try {
      const reply = await insertSkill(s.name)
      mine.coalesces = reply?.coalescesSkillClicks === true
      res = { got: reply?.inserted }
    } catch (err) {
      res = { code: err?.code }
      mine.limited = res.code === 'rate_limited'
    }
    const refusedHost = REFUSED.includes(res.code)
    const check = turn && (res.code === 'unavailable' || refusedHost) && Date.now() - mine.at < RETRY_QUIET_MS
    const target = check ? (await turn.ready)?.[1]?.terminalKey : ''
    turn?.release()
    clearTimeout(mine.timer)
    const latest = last === mine
    if (res.got === 'skill' || res.got === 'text') {
      if (
        asked === stay &&
        mine.place === list?.place &&
        !hasNewer(at, mine.n) &&
        (latest || last.row !== at)
      )
        tell(at, res.got === 'text' ? 'pick' : null, { n: mine.n, quiet: !latest })
      void request('skills.use', { name: s.name, inserted: true, mirror: latest, ...origin }).then(
        (got) => {
          stampSeen(mine, got, asked)
          if (got?.copied) copied(mine.n, at)
        },
        () => {},
      )
      return { say: res.got === 'text' ? 'pick' : null }
    }
    if (refusedHost) {
      canInsert = false
      draw()
    }
    const forTerminal =
      target && asked === stay && mine.place === list?.place && Date.now() - mine.at < RETRY_QUIET_MS
    if (!latest && !forTerminal) {
      if (said.get(at)?.n === mine.n) tell(at)
      return { say: 'replaced' }
    }
    waitFor(mine, forTerminal ? 'inserting' : 'copying')
    return send(mine, 'skills.use', {
      name: s.name,
      ...(forTerminal ? { terminalKey: target } : { copyOnly: true }),
      ...(forTerminal && withinWindow ? { again: true } : {}),
      ...(!latest ? { mirror: false } : {}),
      ...origin,
    })
  }

  // WHY: a press with the mouse gives the keyboard back to the terminal; someone who came by keyboard stays here.
  const press = (run) => (ev) => {
    run()
    if (ev.detail) void request('skills.back').catch(() => {})
  }

  function formsOf(s) {
    const all = Object.entries(s.calls)
    const short = all.filter(([, c]) => !c.startsWith('/skill:'))
    const forms = short.length ? short : all
    const main = all.find(([id]) => id === front.family) ?? forms.find(([, c]) => c[0] === '/') ?? forms[0]
    return { call: main[1], other: forms.find(([, c]) => c[0] !== main[1][0]) }
  }

  const sayOf = ({ say, call }) => (t[say] ?? t['no-answer'])(list.paste, call ?? '')

  function row(s, at, { label, aside, day, more, sel, tag, mark, line = s.hint } = {}) {
    const { call, other } = formsOf(s)
    const now = said.get(at)
    const word = now ? sayOf(now) : ''
    const about = !zh && CJK.test(line ?? '') ? (s.description ?? line) : line
    const note = s.manualBy && !mark ? (tag ?? markOf(s)) : ''
    // WHY: what a click answered says what to do next; where the row is too narrow for it, its tooltip has the rest.
    const normal = label && !aside ? call : about || '\u00a0'
    hints.set(at, { normal })
    const say = el(
      'span',
      { class: word ? 'k-say said' : 'k-say', key: at, title: word || null },
      word || normal,
    )
    return el(
      'div',
      { class: `k-row${sel ? ' sel' : ''}`, key: at },
      el(
        'button',
        {
          class: label ? 'k-go one' : 'k-go',
          type: 'button',
          title: label ? (about ?? '') : null,
          onclick: (ev) => {
            const sel = window.getSelection?.()
            // WHY: Chromium forces layout for isCollapsed even with no selection.
            if (sel?.type === 'Range' && String(sel).trim()) return
            void chooseSkill(s, at, ev.detail)
          },
        },
        label
          ? [el('span', { class: 'k-name' }, label), say]
          : [
              el(
                'span',
                { class: 'k-top' },
                el('span', { class: 'k-name' }, call),
                s.auto ? el('span', { class: 'k-tag' }, t.auto) : null,
                note ? el('span', { class: 'k-tag' }, note) : null,
                day ? el('span', { class: 'k-day' }, day) : null,
              ),
              say,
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
                ask(
                  `other ${at}`,
                  'skills.copy',
                  { name: s.name, family: other[0], originPlace: list.place ?? '' },
                  at,
                  other[1],
                ),
            },
            other[1].startsWith('/skill:') ? '/skill:' : other[1][0],
          )
        : null,
      eye(s, at, mark),
    )
  }

  // ADR-0143: a skill the user only ever calls. The eye of a row opens what will change under it, and once that is saved
  // the row says so there, with its Undo. The row stays in every part but the one for these skills, which gains or loses
  // it. `move` is the row that was asked (`stage`: look, ask, busy, done or failed; `view`: which text it shows, `past`
  // the one that folds away for it; `closed` while all of it does; `was`: manual before), `going` a skill on its way into
  // that part or out of it.
  const m = t.manual
  let move = null
  let moveTimer = null
  let going = null
  const inPart = (at) => at.startsWith('manual ')
  const stateOf = (s) => (going?.name !== s.name ? '' : going.out ? ' gone' : ' came')
  function travel(name, out) {
    const trip = { name, out }
    going = trip
    setTimeout(() => {
      if (going !== trip) return
      going = null
      draw()
    }, MOVE_MS)
  }
  const aisOf = (ids) => ids.map((id) => AI[id] ?? id).join(m.and)
  const stillSeen = (s) => s.hides?.[front.family] === false
  const markOf = (s) =>
    stillSeen(s) ? m.still(aisOf([front.family])) : s.manualBy === 'own' ? m.own : m.title

  const item = (key, state, ...kids) =>
    el('div', { class: `k-item${state}`, key }, el('div', { class: 'k-item-in' }, kids))
  const line = (s, at, opts, state = '') =>
    item(`item ${at}`, state, row(s, at, opts), askOf(s, at, state === ' gone'))

  function eyeIcon(crossed) {
    const svg = svgIcon('eye', 13)
    if (crossed) {
      const slash = document.createElementNS(svg.namespaceURI, 'path')
      slash.setAttribute('d', 'M4 3l16 18')
      svg.append(slash)
    }
    return svg
  }
  function eye(s, at, mark) {
    const cls = mark && s.manualBy ? 'k-eye on' : 'k-eye'
    const own = mark ? m.ownMark : m.own
    if (s.manualBy === 'own')
      return el('span', { class: cls, key: 'own', role: 'img', title: own, 'aria-label': own }, eyeIcon(true))
    const manual = Boolean(s.manualBy)
    const label = manual ? m.back : m.make
    const asks = move?.at === at && !move.closed
    return el(
      'button',
      {
        class: cls,
        key: 'eye',
        type: 'button',
        title: manual ? m.backTip : m.makeTip,
        'aria-label': `${label}: ${s.name}`,
        'aria-expanded': String(asks),
        'aria-busy': asks && move.stage === 'look' ? 'true' : null,
        onclick: press(() => {
          if (!asks) void startMove(s, at)
          else if (Date.now() - move.opened > DOUBLE_MS) endMove()
        }),
      },
      eyeIcon(manual),
    )
  }

  // WHY: what a move would change is read before the row opens, so it opens at its full height.
  async function startMove(s, at, again) {
    if (move?.stage === 'busy') return
    if (move && !again) endMove(true)
    clearTimeout(moveTimer)
    const mine = again
      ? { ...move, stage: 'look' }
      : { name: s.name, at, was: Boolean(s.manualBy), stage: 'look', opened: Date.now(), id: 0, hid: s.hides }
    move = mine
    draw()
    const got = await request('skills.manual', { name: s.name, off: mine.was, look: true }).catch(() => null)
    if (move !== mine) return
    if (got?.ok) turn('ask', { hides: got.hides ?? null, looked: true })
    else turn('failed', { why: got?.why, looked: false })
    draw()
  }
  /** WHY: a text of another height would make the rows below jump, so the last one folds away as this one opens. */
  function turn(view, what) {
    const { past, ...now } = move
    move = { ...now, ...what, stage: view, view, ...(now.view ? { id: now.id + 1, past: now } : {}) }
  }
  /** WHY: the text stays while its fold shuts, or the row would jump before the eye can follow. */
  function endMove(atOnce) {
    if (!move || move.closed || move.stage === 'busy') return
    clearTimeout(moveTimer)
    const shut = { ...move, closed: true }
    const now = list?.skills?.find((s) => s.name === shut.name)
    if (now && !now.manualBy && inPart(shut.at)) travel(shut.name, true)
    move = atOnce ? null : shut
    setTimeout(() => {
      if (move !== shut) return
      move = null
      draw()
    }, MOVE_MS)
    draw()
  }
  /** WHY: an Undo under the mouse or the keyboard must not go away. */
  function endLater(of) {
    moveTimer = setTimeout(() => {
      if (move !== of) return
      if (box.querySelector('.k-ask:hover, .k-ask:focus-within')) endLater(of)
      else endMove()
    }, UNDO_MS)
  }

  async function save(undo) {
    // WHY: the second press of a double click on the button before it is no Undo.
    if (!move || move.stage === 'busy' || Date.now() - (move.since ?? 0) < DOUBLE_MS) return
    clearTimeout(moveTimer)
    const from = move
    const off = from.was !== undo
    const hadKeys = box.querySelector('.k-ask')?.contains(document.activeElement)
    move = { ...from, stage: 'busy', undo }
    draw()
    const asked = stay
    const got = await request('skills.manual', { name: from.name, off, undo }).catch(() => null)
    if (got?.ok && asked !== stay) {
      // WHY: the choice holds everywhere, so its answer still shows, but that list is of the visit before, and the one on
      // the screen may have been read before the choice was kept.
      if (shown) void load()
    } else if (got?.ok) {
      const manual = () => Boolean(list?.skills?.find((s) => s.name === from.name)?.manualBy)
      const before = manual()
      // WHY: the new list may be refused by `take` while the use is not counted, and the move must show all the same.
      const fresh = new Map((got.list?.skills ?? []).map((s) => [s.name, s]))
      const now = (s) => {
        const { manualBy, hides, auto } = fresh.get(s.name) ?? { ...s, manualBy: off ? undefined : 'user' }
        return { ...s, manualBy, hides, auto }
      }
      const patched = list?.ok && (got.list?.place === undefined || got.list.place === list.place)
      if (patched) list = { ...list, skills: list.skills.map((s) => (s.name === from.name ? now(s) : s)) }
      if (got.list?.ok) take(got.list, asked)
      // WHY: a row in the part itself stays for its Undo and leaves with it.
      if (manual() !== before && !inPart(from.at)) travel(from.name, before)
    }
    // WHY: with nothing changed there is nothing to undo.
    if (got?.ok && (undo || got.changed === false)) {
      move = { ...move, stage: 'done' }
      endMove()
    } else {
      turn(got?.ok ? 'done' : 'failed', { undo, why: got?.why, since: Date.now() })
      if (got?.ok) endLater(move)
      draw()
    }
    if (hadKeys) box.querySelector('.k-ask .k-btn:enabled')?.focus({ preventScroll: true })
  }

  const failWord = ({ why, name, undo, looked }) =>
    why === 'old'
      ? m.old
      : why === 'gone' || why === 'aiOnly'
        ? m[why](name)
        : undo
          ? m.undoFailed
          : looked === false
            ? m.lookFailed
            : m.failed(name)
  const wordOf = (mv) => (mv.view === 'failed' ? failWord(mv) : mv.was ? m.movedBack : m.moved)
  const moveWord = () => (move && ['done', 'failed'].includes(move.stage) ? wordOf(move) : '')

  function textOf(s, at, mv) {
    const { view, was, undo, why } = mv
    const busy = mv.stage === 'busy' || mv.stage === 'look'
    const act = (key, text, main, run) =>
      el(
        'button',
        { class: main ? 'k-btn main' : 'k-btn', key, type: 'button', disabled: busy, onclick: press(run) },
        text,
      )
    const p = (text, cls = 'k-p') => el('p', { class: cls }, text)
    const cancel = act('no', m.cancel, false, () => endMove())
    const acts = (...kids) => el('div', { class: 'k-acts' }, kids)
    if (view === 'done')
      return el(
        'div',
        { class: 'k-done' },
        el('span', null, wordOf(mv)),
        act('undo', busy ? m.saving : m.undo, false, () => save(true)),
      )
    if (view === 'failed') {
      const retry = () => (mv.looked === false ? startMove(s, at, true) : save(undo))
      return [
        p(wordOf(mv), 'k-bad'),
        why === 'old' ? el('code', { class: 'k-code' }, FIX.old) : null,
        acts(
          why === 'gone' || why === 'aiOnly'
            ? null
            : act('go', mv.stage === 'busy' ? m.saving : t.retry, true, retry),
          cancel,
        ),
      ]
    }
    const loads = Object.keys(s.calls)
    // WHY: a scope, the repository or the skill itself can go on hiding a skill the user takes out.
    const hid = loads.filter((id) =>
      was ? mv.hid?.[id] && !mv.hides?.[id] : (mv.hides?.[id] ?? CAN_HIDE.includes(id)),
    )
    const rest = loads.filter((id) => !hid.includes(id))
    const many = rest.length > 1
    const text = was
      ? [hid.length ? m.previewBack(aisOf(hid), s.name) : m.previewBackNone]
      : hid.length
        ? [m.preview(aisOf(hid), s.name), rest.length ? m.previewStill(aisOf(rest), many) : null]
        : [m.previewNone(aisOf(rest), many)]
    return [
      text.filter(Boolean).map((x) => p(x)),
      acts(
        act('go', busy ? m.saving : was ? m.back : m.make, true, () => save(false)),
        cancel,
      ),
    ]
  }

  function askOf(s, at, leaves) {
    const mine = move?.at === at && move.name === s.name && move.view ? move : null
    if (s.manualBy === 'own' && !mine) return null
    const texts = mine && [
      item(`text ${mine.id}`, mine.past ? ' came' : '', textOf(s, at, mine)),
      mine.past ? item(`text ${mine.past.id}`, ' gone', textOf(s, at, mine.past)) : null,
    ]
    return fold(
      `ask ${at}`,
      Boolean(mine) && (!mine.closed || leaves),
      mine ? el('div', { class: 'k-ask' }, texts) : null,
    )
  }
  node.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229 || ev.key !== 'Escape') return
    if (move && move.stage !== 'busy') {
      ev.preventDefault()
      ev.stopPropagation()
      const at = document.activeElement?.closest?.('.k-item:has(> .k-item-in > .k-row)')
      endMove()
      at?.querySelector('.k-eye')?.focus({ preventScroll: true })
    } else if (input.value) {
      ev.preventDefault()
      ev.stopPropagation()
      search('')
      input.focus({ preventScroll: true })
    }
  })

  // WHY: a part that is long would push the workflow away. Asked once for a folder, so that it never folds by itself.
  let startsOpen = null
  function manualPart() {
    const held = (s) => move?.name === s.name && inPart(move.at)
    const here = list.skills.filter((s) => s.manualBy || held(s) || going?.name === s.name)
    const chosen = (s) => s.manualBy !== 'own'
    const all = [...here.filter(chosen), ...here.filter((s) => !chosen(s))]
    const count = all.filter((s) => s.manualBy).length
    if (startsOpen?.place !== list.place) startsOpen = { place: list.place, open: count <= FEW_MANUAL }
    if (!all.length) return null
    const still = all.every(stillSeen)
    const isOpen = open.has('manual')
    // WHY: a skill that leaves makes room for the next one, and one that comes takes it.
    const extra =
      !isOpen && all.length > FEW_MANUAL && all.slice(0, FEW_MANUAL).some((s) => s.name === going?.name)
        ? 1
        : 0
    const draws = (s, i) => {
      const tag = s.manualBy === 'own' ? m.own : ''
      const state = stateOf(s) || (extra && i === FEW_MANUAL ? (going.out ? ' came' : ' gone') : '')
      return line(s, `manual ${s.name}`, { tag: still || !stillSeen(s) ? tag : markOf(s) }, state)
    }
    const rest = count - FEW_MANUAL
    const node = part(
      'manual',
      m.title,
      count,
      startsOpen.open,
      [
        still ? el('p', { class: 'k-hint', key: 'front' }, m.front(aisOf([front.family]))) : null,
        all.slice(0, FEW_MANUAL + extra).map(draws),
        all.length > FEW_MANUAL
          ? item(
              'more',
              rest < 1 ? ' gone' : rest === 1 && going && !going.out ? ' came' : '',
              el(
                'button',
                {
                  class: 'k-more all',
                  type: 'button',
                  'aria-expanded': String(isOpen),
                  onclick: press(() => {
                    if (!open.delete('manual')) open.add('manual')
                    draw()
                  }),
                },
                isOpen ? t.less : m.more(Math.max(1, rest)),
              ),
              fold('manual rest', isOpen, all.slice(FEW_MANUAL + extra).map(draws)),
            )
          : null,
      ],
      m.hint,
    )
    // WHY: the part comes and goes with its only skill.
    return item('part manual', all.length === 1 ? stateOf(all[0]) : '', node)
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
    const about = (s) => (own(s) && all.some((x) => x !== s && x.hint === s.hint) ? s.description : s.hint)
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
      line(first, `${at} ${first.name}`, { label: n.label, more, mark: true }),
      rest.length
        ? fold(
            at,
            isOpen,
            rest.map((s) => line(s, `${at} ${s.name}`, { line: about(s), mark: true })),
          )
        : null,
    ]
  }

  // WHY: what comes with sideby is named in English; what the user wrote stays as it is.
  const mine = () => list.workflows?.find((w) => w.id === list.workflow)?.own !== false
  const said1 = (text, own) => (own ? text : (t.words[text] ?? text))

  /** ADR-0141: one part of the list under a heading that folds it; how it was left is kept. */
  function part(key, title, count, dflt, body, tip) {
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
            title: tip,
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
    const asked = stay
    const got = await request('skills.workflow', { id }).catch(() => null)
    if (asked !== stay) {
      // WHY: that list is of the visit before, and the one on the screen may have been read before the choice was kept.
      if (got?.ok && shown) void load()
      return
    }
    choosing = ''
    if (got?.ok) take(got, asked)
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
      return [
        el(
          'section',
          { class: 'k-sec', key: 'all' },
          card(list.skills.map((s) => line(s, `all ${s.name}`, { mark: true }))),
        ),
        manualPart(),
      ]
    const recent = list.recent.map((k) => names.get(k)).filter(Boolean)
    return [
      used.length >= FEW_USED || !list.flow.length
        ? part(
            'used',
            t.mostUsed,
            used.length,
            true,
            used.map((s) => line(s, `used ${s.name}`, { label: formsOf(s).call, aside: true, mark: true })),
          )
        : null,
      manualPart(),
      list.flow.length ? [chooser(), flow(names)] : null,
      recent.length
        ? part(
            'recent',
            t.recent,
            recent.length,
            !list.flow.length,
            recent.map((s) => line(s, `recent ${s.name}`, { day: dayOf(s.installedAt), mark: true })),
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
        found.map((s, i) => line(s, `find ${s.name}`, { sel: i === picked })),
      ),
    )
  }

  function draw() {
    wipe.hidden = !input.value
    if (!shown) return
    hints.clear()
    morph(box, el('div', { class: 'k-list' }, content()))
    // WHY: morph keeps the mounted nodes, including the one under the pointer.
    for (const node of box.querySelectorAll('.k-say')) hints.get(node._key).node = node
    announce()
    drawFoot()
  }

  function clearFeedback() {
    for (const timer of hush.values()) clearTimeout(timer)
    hush.clear()
    said.clear()
    spoken = ''
  }

  function see(got) {
    if (!got || !isNewest(got)) return
    const next = {
      family: got.family ?? front.family,
      chat: got.chat === true,
      terminal: got.terminal === true,
      chatKey: got.chatKey,
      cutOff: got.cutOff === true,
      fresh: true,
    }
    if (JSON.stringify(next) === JSON.stringify(front)) return
    front = next
    draw()
  }
  // WHY: `opening` marks the first list of this visit, whose look was taken when the view opened before any press.
  function take(
    { family, chat, terminal, chatKey, workerId, frontSeq, cutOff, ...got },
    asked = stay,
    opening = false,
  ) {
    if (asked !== stay || !isRunning(workerId)) return
    // WHY: only against another list. A look at the front alone is quick, and must not turn away a list that took longer.
    if (frontSeq && frontSeq < heard.list) return
    heard.list = frontSeq || heard.list
    if (opening && !front.fresh && last.stay === stay && last.chatKey === undefined)
      Object.assign(last, { chatKey, terminal: terminal === true, family: family ?? '' })
    // WHY: no answer says nothing about the tab in front, nor does a list the worker sends once its uses are counted.
    if (!got.lost && family !== undefined)
      see({ family, chat, terminal, chatKey, workerId, frontSeq, cutOff })
    if (got.ok) tries = 0
    // WHY: a list on the screen stays when a later read fails or could not count the use, and the same list draws
    // nothing again.
    const same = got.place === undefined || got.place === list?.place
    const uncounted = list?.ranked && !got.ranked && got.workflow === list.workflow
    if (list?.ok && same && (!got.ok || uncounted)) return
    if (JSON.stringify(got) === JSON.stringify(list)) return
    if (!same) clearFeedback()
    list = got
    draw()
  }
  const load = (params, opening) => {
    const asked = stay
    return request('skills.list', params)
      .catch(() => ({ ok: false, lost: true }))
      .then((got) => take(got, asked, opening))
  }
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
    refresh: () => load(),
    focusSearch: () => {
      input.focus()
      input.select()
    },
    show() {
      shown = true
      node.hidden = false
      stay++
      // WHY: another tab may have come to the front since; the family stays, so that the rows do not change twice.
      front = { ...front, terminal: false, chatKey: undefined, fresh: false }
      choosing = ''
      chooseSay = ''
      // WHY: a failed answer may be long mended.
      if (list?.ok === false) list = null
      draw()
      void load(undefined, true)
      // WHY: Orca tells a plugin nothing when another tab comes to the front, and the row shows that AI's form of the call.
      timer ??= setInterval(() => {
        if (document.visibilityState === 'hidden') return
        const asked = stay
        void request('skills.front').then(
          (got) => asked === stay && poll(got),
          () => {},
        )
      }, FRONT_MS)
    },
    hide() {
      shown = false
      node.hidden = true
      clearFeedback()
      stay++
      clearInterval(timer)
      timer = null
    },
  }
}
