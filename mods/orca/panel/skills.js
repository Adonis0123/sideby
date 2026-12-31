// ADR-0139, ADR-0140, ADR-0162, ADR-0168, spec §3.61: find a skill, click it, and its call is where the user types. One
// search box and one list; the worker looks what is in front and says in one word what happened, shown in the clicked row.
import { findSkills } from './shared.js'

/** WHY: "copied" or "removed" is read at a glance; a reason takes longer. */
const SAID_MS = { copied: 3_000, paste: 3_000, chat: 3_000, removed: 2_000 }
const REASON_MS = 6_000
/** WHY: macOS takes two presses this close for one double click, and one press is one call. */
const DOUBLE_MS = 500
const FRONT_MS = 2_000
const RETRY_QUIET_MS = 200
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
    paste: (key) => `Copied. Press ${key}.`,
    chat: () => 'Copied',
    removed: () => 'Removed',
    'chat-busy': () => 'Inserting the previous skill. Click again.',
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
    inChat: {
      before: ['Click to copy. Click more to combine, click again to remove.'],
      single: ['Click a skill to copy it.'],
      one: ['1 skill picked — paste in the Chat.', 'If text is already there, paste at the very start.'],
      many: ['{n} skills picked — paste in the Chat.', 'If text is already there, paste at the very start.'],
      apart: 'In click order. Click a picked row to remove it.',
    },
    recopy: 'Copy',
    recopyDone: 'Copied',
    recopyTip: 'Copy the picked skills again.',
    startOver: 'Clear',
    startOverTip: 'Clear picked skills.',
    nth: (n) => `Picked, number ${n} in click order`,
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
    paste: (key) => `已复制，按 ${key} 粘贴`,
    chat: () => '已复制',
    removed: () => '已取消',
    'chat-busy': () => '正在填入前一个，再点一次',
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
      moved: '已加到“只在你点的时候用”。',
      movedBack: '已从“只在你点的时候用”移出。',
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
    inChat: {
      before: ['点击即复制，可连点多选，再点取消'],
      single: ['点击技能即可复制'],
      one: ['已选 1 个，直接去输入框粘贴', '输入框已有字时，请粘贴在最开头'],
      many: ['已选 {n} 个，直接去输入框粘贴', '输入框已有字时，请粘贴在最开头'],
      apart: '按点击顺序排好，再点已选项可取消',
    },
    recopy: '复制',
    recopyDone: '已复制',
    recopyTip: '重新复制这组已选技能',
    startOver: '清空',
    startOverTip: '清空已选技能',
    nth: (n) => `已选，排在第 ${n} 个`,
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
const STAYS = ['no-answer', 'not-copied', 'replaced']
const outdated = (say, since) =>
  !say || STAYS.includes(say) ? say : Date.now() - since < DOUBLE_MS ? 'replaced' : null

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
  let inserting = false
  /** The AI in front, whether it is a Chat, and whether Orca kept from us which tab that is. */
  let front = { family: '', chat: false, chatKey: '', cutOff: false }
  let newestFrontSeq = 0
  // ADR-0162, ADR-0168: skills clicked in a Chat stay picked across focus changes until cleared, sent, or replaced.
  let stays = 0
  let actionSeq = 0
  let recopySeq = 0
  const newStay = () => `${Date.now()} ${++stays}`
  let stay = newStay()
  let taken = []
  const NONE = { taken: [], apart: false }
  let clip = NONE
  /** WHY: a number that fades away still shows which one it was. */
  let lastTaken = []
  let recopied = false
  let recopyFailed = false
  let recopySay = ''
  let recopyTimer = null
  let startedOver = 0
  function clearRecopyState() {
    ++recopySeq
    if (!recopied && !recopyFailed && !recopySay) return false
    clearTimeout(recopyTimer)
    recopied = false
    recopyFailed = false
    recopySay = ''
    return true
  }
  function hold(names = []) {
    if (names.join() === taken.join()) return
    if (names.length) lastTaken = names
    taken = names
    if (!names.length) clearRecopyState()
    draw()
  }
  function onBlur() {
    last.left = true
  }
  /** `here`: whether this is still the set it was asked in. */
  function know(got, here) {
    if (!got.taken) return
    if (got.taken.length) {
      const was = clip
      clip = { taken: got.taken, apart: got.apart === true }
      if (here) hold(got.taken)
      if (was.apart !== clip.apart) draw()
    } else {
      // WHY: what failed or came too late changed nothing on the clipboard.
      if (got.say !== undefined && ['not-copied', 'replaced', 'no-answer'].includes(got.say)) return
      if (here) hold()
      clip = NONE
    }
  }
  window.addEventListener('blur', onBlur)
  let shown = false
  let picked = 0
  let timer = null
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
        void chooseSkill(s, `find ${s.name}`, `search ${s.name}`).then((got) => {
          if (got?.say === null) search('')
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
  const foot = el('div', { class: 'k-foot' })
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

  function tell(at, say, more) {
    clearTimeout(hush.get(at))
    if (!say && !said.has(at)) return
    if (say) said.set(at, { say, ...more, since: Date.now() })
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
    // WHY: after "Click again" the next click counts everywhere; in a Chat, a focus bounce within 500 ms must not toggle
    // the row back off, while in a terminal `again` tells the worker the panel lost focus between presses (ADR-0162, ADR-0168).
    const twice = last.id === id && !last.failed && (last.busy || Date.now() - last.at < DOUBLE_MS)
    const again = twice && last.left === true
    if (twice && !again) {
      last.at = Date.now()
      return undefined
    }
    ++actionSeq
    clearRecopyState()
    // WHY: in a Chat the call of the row before is still on the clipboard, beside this one (ADR-0162).
    const settle = () => {
      for (const [row, { say, since, name }] of [...said]) {
        const now = clip.taken.includes(name) && !STAYS.includes(say) ? null : outdated(say, since)
        if (row !== at && now !== say) tell(row, now)
      }
    }
    if (!front.chat) settle()
    const mine = { id, row: at, chatKey: front.chatKey, at: Date.now(), busy: true }
    last = mine
    const here = stay
    const asks = { ...params, stay, ...(again ? { again } : {}) }
    const got = (await request(method, asks).catch(() => null)) ?? { say: 'no-answer' }
    mine.busy = false
    if (startedOver > mine.at || here !== stay) return got
    mine.failed = got.say === 'not-copied'
    if (!got.frontSeq || got.frontSeq >= newestFrontSeq) {
      if (got.frontSeq) newestFrontSeq = got.frontSeq
      if (got.chatKey !== undefined) front.chatKey = got.chatKey
    }
    know(got, true)
    if (front.chat) settle()
    const more = { call, name: params.name }
    if (
      last === mine &&
      (!got.frontSeq || got.frontSeq >= newestFrontSeq) &&
      got.family !== undefined &&
      got.family !== front.family
    ) {
      front.family = got.family
      draw()
    }
    if (last === mine) tell(at, got.say, more)
    else if (last.row !== at)
      tell(at, clip.taken.includes(params.name) ? null : outdated(got.say, Date.now()), more)
    return got
  }
  // ADR-0168: when Orca offers `chat.insertInput`, call it synchronously inside the user gesture; while a cold first pick
  // awaits Orca's list, hold off overlapping clicks so a warm second pick never commits ahead of it.
  async function chooseSkill(s, at, id = `use ${at}`) {
    if (front.chat && canInsert) {
      const sameDest = !front.chatKey || !last.chatKey || front.chatKey === last.chatKey
      const twice =
        last.id === id && sameDest && !last.failed && (inserting || Date.now() - last.at < DOUBLE_MS)
      if (twice) {
        last.at = Date.now()
        return undefined
      }
      if (inserting) {
        tell(at, 'chat-busy', { name: s.name })
        return { say: 'chat-busy' }
      }
      const seq = ++actionSeq
      clearRecopyState()
      const originChat = front.chatKey
      const originFamily = front.family
      let p
      try {
        p = insertSkill(s.name)
      } catch (err) {
        p = Promise.reject(err)
      }
      inserting = true
      const res = await p.then(
        (v) => ({ ok: true, v }),
        (err) => ({ ok: false, code: err?.code ?? '' }),
      )
      inserting = false
      if (res.ok && (res.v?.inserted === 'skill' || res.v?.inserted === 'text')) {
        const latest = seq === actionSeq
        last = { id, row: at, chatKey: originChat, at: Date.now(), busy: false, failed: false }
        if (latest) for (const [r] of [...said]) tell(r)
        clip = NONE
        hold([])
        void request('skills.use', {
          name: s.name,
          stay,
          inserted: true,
          mirror: latest,
          originFamily,
        }).catch(() => {})
        return { say: null }
      }
      if (['not_permitted', 'capability_denied', 'unknown_method'].includes(res.code)) {
        canInsert = false
        draw()
      }
      if (seq !== actionSeq) return { say: 'replaced' }
      return ask(id, 'skills.use', { name: s.name, copyOnly: true, originChat, originFamily }, at)
    }
    return ask(id, 'skills.use', { name: s.name }, at)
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
    const say = (text) =>
      el('span', { class: word ? 'k-say said' : 'k-say', key: 'say', title: word || null }, text)
    const nth = taken.indexOf(s.name) + 1
    const number = nth || lastTaken.indexOf(s.name) + 1 || ''
    const badge = el(
      'span',
      nth
        ? { class: 'k-nth', key: 'nth', role: 'img', 'aria-label': t.nth(nth) }
        : { class: 'k-nth', key: 'nth', 'aria-hidden': 'true' },
      number ? svgIcon('check', 10) : null,
      String(number),
    )
    return el(
      'div',
      { class: `k-row${sel ? ' sel' : ''}${nth ? ' taken' : ''}`, key: at },
      el(
        'button',
        {
          class: label ? 'k-go one' : 'k-go',
          type: 'button',
          title: label ? (about ?? '') : null,
          onclick: () => {
            const sel = window.getSelection?.()
            if (sel && sel.isCollapsed === false && String(sel).trim()) return
            void chooseSkill(s, at)
          },
        },
        label
          ? [el('span', { class: 'k-name' }, label), say(word || (aside ? about : call)), badge]
          : [
              el(
                'span',
                { class: 'k-top' },
                el('span', { class: 'k-name' }, call),
                s.auto ? el('span', { class: 'k-tag' }, t.auto) : null,
                note ? el('span', { class: 'k-tag' }, note) : null,
                day ? el('span', { class: 'k-day' }, day) : null,
              ),
              say(word || about || '\u00a0'),
              badge,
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
    const got = await request('skills.manual', { name: from.name, off, undo }).catch(() => null)
    if (got?.ok) {
      const manual = () => Boolean(list?.skills?.find((s) => s.name === from.name)?.manualBy)
      const before = manual()
      // WHY: the new list may be refused by `take` while the use is not counted, and the move must show all the same.
      const fresh = new Map((got.list?.skills ?? []).map((s) => [s.name, s]))
      const now = (s) => {
        const { manualBy, hides, auto } = fresh.get(s.name) ?? { ...s, manualBy: off ? undefined : 'user' }
        return { ...s, manualBy, hides, auto }
      }
      const patched = list?.ok && (!got.list?.place || got.list.place === list.place)
      if (patched) list = { ...list, skills: list.skills.map((s) => (s.name === from.name ? now(s) : s)) }
      if (got.list?.ok) take(got.list)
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
    } else if (taken.length) {
      ev.preventDefault()
      ev.stopPropagation()
      startOver(ev)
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
      line(first, at, { label: n.label, more, mark: true }),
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

  function startOver(ev) {
    ++actionSeq
    clearRecopyState()
    startedOver = Date.now()
    stay = newStay()
    last = { id: '', row: '', chatKey: '', at: 0, busy: false }
    for (const row of [...said.keys()]) tell(row)
    clip = NONE
    hold([])
    void request('skills.clear').catch(() => {})
    // WHY: the button goes away, and someone who came by keyboard would be nowhere.
    if (ev && !ev.detail) input.focus()
  }

  async function recopyPicked() {
    if (!taken.length) return
    ++actionSeq
    const had = clearRecopyState()
    const seq = recopySeq
    const here = stay
    if (had) draw()
    const got = (await request('skills.recopy', { stay }).catch(() => null)) ?? { say: 'no-answer' }
    if (here !== stay || seq !== recopySeq) return
    if (!got.frontSeq || got.frontSeq >= newestFrontSeq) {
      if (got.frontSeq) newestFrontSeq = got.frontSeq
      if (got.chatKey !== undefined) front.chatKey = got.chatKey
    }
    if (got.say === 'chat') {
      know(got, true)
      recopied = true
      recopySay = ''
      recopyTimer = setTimeout(() => {
        if (seq !== recopySeq) return
        recopied = false
        draw()
      }, SAID_MS.removed)
      draw()
      return
    }
    if (got.say === null && Array.isArray(got.taken) && !got.taken.length) {
      know(got, true)
      return
    }
    recopyFailed = true
    recopySay = got.say || 'not-copied'
    recopyTimer = setTimeout(() => {
      if (seq !== recopySeq) return
      recopyFailed = false
      recopySay = ''
      draw()
    }, REASON_MS)
    draw()
  }

  // ADR-0162, ADR-0168: what a click does here, said before it when copying is used. It folds, so nothing above it moves.
  function drawFoot() {
    const n = taken.length
    const says =
      !list?.ok || !list.skills.length
        ? ''
        : front.cutOff
          ? 'cutOff'
          : front.chat && (!canInsert || n > 0)
            ? n
              ? n > 1
                ? 'many'
                : 'one'
              : !canInsert && !(input.value.trim() && !hits().length)
                ? 'before'
                : ''
            : ''
    const cls = says ? 'k-foot open' : 'k-foot'
    // WHY: the text stays while its fold shuts.
    if (!says) {
      foot.className = cls
      return
    }
    const words = says === 'before' ? (front.family ? t.inChat.before : t.inChat.single) : t.inChat[says]
    const lines =
      says === 'cutOff'
        ? [t.cutOff]
        : recopyFailed && n
          ? [words[0].replace('{n}', n), t['not-copied']()]
          : words.map((x, i) => (i === 1 && clip.apart ? t.inChat.apart : x.replace('{n}', n)))
    const say = el(
      'div',
      { class: 'k-foot-say', key: n ? 'n' : says },
      lines.map((x) => el('span', null, x)),
    )
    const acts = n
      ? el(
          'div',
          { class: 'k-foot-acts', key: 'acts' },
          el(
            'button',
            {
              class: 'k-btn k-recopy',
              key: 'recopy',
              type: 'button',
              title: t.recopyTip,
              onclick: recopyPicked,
            },
            recopied ? t.recopyDone : recopyFailed ? t.retry : t.recopy,
          ),
          el(
            'button',
            {
              class: 'k-btn k-over',
              key: 'over',
              type: 'button',
              title: t.startOverTip,
              onclick: startOver,
            },
            t.startOver,
          ),
        )
      : null
    const line = el('div', { class: 'k-foot-line' }, say, acts)
    morph(foot, el('div', { class: cls }, el('div', { class: 'k-fold-in' }, line)))
  }

  function draw() {
    wipe.hidden = !input.value
    if (!shown) return
    morph(box, el('div', { class: 'k-list' }, content()))
    const recopyWord =
      recopied && list?.ok
        ? t.recopyDone
        : recopyFailed && list?.ok
          ? sayOf({ say: recopySay || 'not-copied' })
          : ''
    const now = said.get(last.row)
    const word = recopyWord || (now && list?.ok ? sayOf(now) : moveWord())
    if (live.textContent !== word) live.textContent = word
    drawFoot()
  }

  function see(got) {
    if (!got) return
    if (got.frontSeq && got.frontSeq < newestFrontSeq) return
    if (got.frontSeq) newestFrontSeq = got.frontSeq
    const chat = got.chat === true
    const next = {
      family: got.family ?? front.family,
      chat,
      chatKey: chat ? (got.chatKey ?? front.chatKey) : '',
      cutOff: got.cutOff === true,
    }
    if (JSON.stringify(next) === JSON.stringify(front)) return
    front = next
    draw()
  }
  function take({ family, chat, chatKey, frontSeq, cutOff, ...got }) {
    // WHY: no answer says nothing about the tab in front.
    if (!got.lost) see({ family, chat, chatKey, frontSeq, cutOff })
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
  function poll(got, asked) {
    see(got)
    if (got && asked === stay && !last.busy) know(got, true)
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
    syncTaken(got) {
      const next = got?.taken ?? []
      if (!next.length) {
        ++recopySeq
        stay = newStay()
      }
      clip = next.length ? { taken: next, apart: got?.apart === true } : NONE
      for (const [r, v] of [...said]) if (!STAYS.includes(v.say)) tell(r)
      hold(next)
    },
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
        if (document.visibilityState === 'hidden') return
        const asked = stay
        void request('skills.front', { stay }).then(
          (got) => poll(got, asked),
          () => {},
        )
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
