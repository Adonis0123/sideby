// ADR-0174: handing a running session over to an account the user picks, from its row in the sidebar. sideby decides
// who may take over and says how far it got; this only shows it.

export const HANDOVER_TEXT = {
  zh: {
    item: '交给另一个 AI…',
    itemChat: '换个账号继续…',
    cannot: (ai) => `${ai} 的会话还不能交接`,
    title: '交给另一个 AI',
    titleChat: '换个账号继续',
    loading: '正在看哪些账号能接手…',
    retry: '重试',
    failed: '没能读到账号，请重试',
    old: '请先更新 sideby，再重启 Orca',
    auto: '自动选',
    autoNow: (label) => `现在选 ${label}`,
    left: (n) => `剩 ${n}%`,
    used: '已用完',
    back: (when) => `${when} 后恢复`,
    paid: '按次付费',
    otherOrg: '另一个组织',
    reason: {
      'same-login': '和当前账号是同一个登录，共用额度',
      expired: '登录已过期，请先重新登录',
      'signed-out': '还没登录',
      'not-installed': '没有安装',
      'cannot-take-over': '不能接手任务',
    },
    warn: {
      'same-ai': '同一家 AI 之间换号，供应商可能当作绕过限额，风险由你承担。',
      'other-organization': (org) => `它登录的是另一个组织${org ? `（${org}）` : ''}，交接说明会带到那边。`,
      paid: '按次付费，sideby 不限制花费。',
      conversation: (label) => `这个聊天之前的内容会一起带给 ${label}。它自己在后台跑着的命令会停掉。`,
    },
    sameChat: '还在这个聊天里继续，只能换其他 Claude 账号。',
    goesOn: '换好后它会自己接着做。',
    nextMessage: '换好后，你的下一条消息由新账号回答。如果它是额度用完才停的，会自己接着做。',
    turnEnd: '它正在工作，会在这一轮结束后交接。',
    apiFold: (n) => `显示按次付费的 API 账号（${n}）`,
    go: (label) => `交给 ${label}`,
    goChat: (label) => `换到 ${label}`,
    cancel: '取消',
    close: '关闭',
    problem: {
      'auto-handoff-off': '要先打开自动接力。打开后新启动的会话才能交接。',
      'not-started-by-sideby': '这个会话不是由 sideby 带着自动接力启动的，换不了。下次用 sideby 启动就可以。',
      'run-ended': '带着这个会话的 `sideby run` 已经退出，没法交接了。先结束会话，再用复制的命令恢复它。',
      'older-sideby': '这个会话是旧版 sideby 启动的，重启一次就能交接。',
      'cannot-hand-over': '这种会话还不能由 sideby 交接。可以用 Orca 聊天里的「Hand off to agent」。',
      'waiting-for-answer': '它在等你回答。先回答，再交接。',
      'no-account': '还没有别的账号能接手。',
      'no-account-chat': '还没有别的账号能接着这个聊天。',
      'all-full': '现在没有账号能接手，原会话不会动。',
      working: '它正在工作。等这一轮结束，再换账号。',
      'cannot-tell': '暂时看不出它是不是在工作，请稍后再试。',
      'chat-setup': '要先让 sideby 管理 Orca 里的 Antigravity 聊天账号，然后重启 Orca。',
      'orca-chooses': '现在由 Orca 自己选 Antigravity 账号，请在 Orca 的账号设置里换。',
    },
    firstBack: (label, when) => `最早是 ${label}，${when} 后恢复。`,
    act: {
      'waiting-for-answer': '去回答',
      'older-sideby': '重启会话',
      'no-account': '添加账号',
      'auto-handoff-off': '复制开启命令',
      'not-started-by-sideby': '复制启动命令',
      'run-ended': '复制恢复命令',
      'chat-setup': '复制设置命令',
      working: '再看一次',
      'cannot-tell': '再看一次',
    },
    state: {
      requested: (to) => `这一轮结束后交给 ${to}`,
      nextTurn: (to) => `下一轮结束后交给 ${to}。它停着的话，随便发一句就行。`,
      asks: '它有件事要你确认，确认后就继续交接。',
      writing: (to) => `正在写交接说明，然后交给 ${to}`,
      starting: (to) => `正在启动 ${to}`,
      done: (from) => `从 ${from} 接过来`,
      refused: (to) => `没有交给 ${to}`,
      failed: (to) => `${to} 没能接手，任务没丢`,
      cancelled: '已取消，留在原账号',
    },
    why: {
      'ended-early': '它一打开就退出了。',
      'cannot-start': '它没能启动。',
      'did-not-exit': '原会话没有退出，所以没有交接。',
      'send-message': '在聊天里发任意一条消息，它就会接着做。',
      'next-message': '你的下一条消息由它回答。',
      refused: '它现在不能接手了，请选别的账号。',
      'session-ended': '会话先结束了，没有交接。',
      'session-changed': '那个终端已经换成别的会话，没有交接。',
      again: '在聊天里发任意一条消息，会再试一次。',
    },
    changed: '这个会话刚刚有变化，请再看一次。',
    undo: '取消',
    skip: '不等了，用简短说明',
    backCommand: '复制回到原会话的命令',
    hide: '知道了',
  },
  en: {
    item: 'Hand over to…',
    itemChat: 'Use another account…',
    cannot: (ai) => `${ai} sessions can't be handed over yet`,
    title: 'Hand over to another AI',
    titleChat: 'Go on with another account',
    loading: 'Checking which accounts can take over…',
    retry: 'Try again',
    failed: "Couldn't load the accounts. Try again.",
    old: 'Update sideby first, then restart Orca',
    auto: 'Automatic',
    autoNow: (label) => `now ${label}`,
    left: (n) => `${n}% left`,
    used: 'Used up',
    back: (when) => `back in ${when}`,
    paid: 'Pay per request',
    otherOrg: 'another organization',
    reason: {
      'same-login': 'Same login as this account, so the same quota',
      expired: 'Sign-in expired, sign in again first',
      'signed-out': 'Not signed in',
      'not-installed': 'Not installed',
      'cannot-take-over': "Can't take over a task",
    },
    warn: {
      'same-ai':
        'Moving between accounts of one AI can look like getting around a limit. That risk is yours.',
      'other-organization': (org) =>
        `It is signed in to another organization${org ? ` (${org})` : ''}. The handoff brief goes there.`,
      paid: 'You pay per request. sideby does not limit the cost.',
      conversation: (label) =>
        `${label} gets what was said in this chat so far. Commands the chat still runs in the background stop.`,
    },
    sameChat: 'It goes on in this chat, so only other Claude accounts can take over.',
    goesOn: 'It goes on by itself once it is moved.',
    nextMessage:
      'The new account answers your next message. If a used-up quota stopped this chat, it goes on by itself.',
    turnEnd: 'It is working now and hands over when this turn ends.',
    apiFold: (n) => `Show pay-per-request API accounts (${n})`,
    go: (label) => `Hand over to ${label}`,
    goChat: (label) => `Switch to ${label}`,
    cancel: 'Cancel',
    close: 'Close',
    problem: {
      'auto-handoff-off': 'Turn on Auto Handoff first. Sessions you start after that can be handed over.',
      'not-started-by-sideby':
        "sideby didn't start this session with Auto Handoff, so it can't be handed over. The next one you start with sideby can.",
      'run-ended':
        'The `sideby run` beside this session has ended, so nothing can hand it over. End the session, then resume it with the copied command.',
      'older-sideby': 'An older sideby started this session. Restart it once, then hand it over.',
      'cannot-hand-over':
        'sideby can\'t hand over this kind of session yet. In the chat, use Orca\'s own "Hand off to agent".',
      'waiting-for-answer': 'It waits for your answer. Answer first, then hand it over.',
      'no-account': 'There is no other account that can take over.',
      'no-account-chat': 'There is no other account this chat can go on with.',
      'all-full': 'No account can take over now. This session stays as it is.',
      working: 'It is working now. Change its account when this turn ends.',
      'cannot-tell': "sideby can't tell whether it is working right now. Try again in a moment.",
      'chat-setup': 'Let sideby choose the account of Antigravity chats in Orca first, then restart Orca.',
      'orca-chooses':
        "Orca chooses the Antigravity account itself now. Change it in Orca's account settings.",
    },
    firstBack: (label, when) => `${label} is back first, in ${when}.`,
    act: {
      'waiting-for-answer': 'Answer it',
      'older-sideby': 'Restart session',
      'no-account': 'Add an account',
      'auto-handoff-off': 'Copy the command',
      'chat-setup': 'Copy the command',
      working: 'Check again',
      'cannot-tell': 'Check again',
      'not-started-by-sideby': 'Copy the command',
      'run-ended': 'Copy the command',
    },
    state: {
      requested: (to) => `Goes to ${to} when this turn ends`,
      nextTurn: (to) => `Goes to ${to} after its next turn. If it is idle, write anything there.`,
      asks: 'It asks you something first. Answer it and the hand-over goes on.',
      writing: (to) => `Writing the brief, then ${to} takes over`,
      starting: (to) => `Starting ${to}`,
      done: (from) => `Taken over from ${from}`,
      refused: (to) => `Not handed over to ${to}`,
      failed: (to) => `${to} did not take over. Your task is safe.`,
      cancelled: 'Cancelled. It stays in its account.',
    },
    why: {
      'ended-early': 'It ended right after it started.',
      'cannot-start': 'It could not be started.',
      'did-not-exit': 'The session did not exit, so nothing was handed over.',
      'send-message': 'Send any message in this chat and it goes on.',
      'next-message': 'It answers your next message.',
      refused: "It can't take over any more. Pick another account.",
      'session-ended': 'The session ended first, so nothing was handed over.',
      'session-changed': 'That terminal is in another session now, so nothing was handed over.',
      again: 'Send any message in this chat to try again.',
    },
    changed: 'This session just changed. Check again.',
    undo: 'Cancel',
    skip: "Don't wait, use a short brief",
    backCommand: 'Copy the command that goes back',
    hide: 'Got it',
  },
}

const OPEN = new Set(['requested', 'writing', 'starting'])
const STARTS = new Set(['claude', 'codex', 'grok'])
const LOOK_MS = 1_500
const LATER_MS = 5_000
const SOON_MS = 60_000
/** WHY: a turn can run for hours; the list's own refresh finds the end of it then. */
const LOOK_FOR_MS = 30 * 60_000
/** WHY: a new account that ends right after it started is told up to 15 s later. */
const STARTED_MS = 20_000

export function handoverItem(text, row, family, name) {
  if (family === 'agy' && row.chat) return { text: text.itemChat }
  if (String(row.sessionId || '').startsWith('sleeping:')) return null
  if (!STARTS.has(family)) return { text: text.item, off: text.cannot(name) }
  return { text: family === 'claude' && row.chat ? text.itemChat : text.item }
}

export function handoverNotes(text, plan, picked) {
  const notes = []
  const c = plan.choices.find((x) => x.ref === (picked === 'auto' ? plan.auto : picked))
  if (plan.place === 'agy-chat' && c) notes.push({ warn: true, text: text.warn.conversation(c.label) })
  // WHY: "Automatic" follows rules the user made, and still may cost money.
  if (c)
    for (const w of c.warnings ?? []) {
      if (picked === 'auto' && plan.place !== 'agy-chat' && w !== 'paid') continue
      const say = text.warn[w]
      if (say) notes.push({ warn: true, text: typeof say === 'function' ? say(c.organization) : say })
    }
  if (plan.place === 'chat') notes.push({ text: text.sameChat })
  if (plan.place === 'agy-chat') notes.push({ text: plan.continues ? text.goesOn : text.nextMessage })
  if (plan.when === 'turn-end') notes.push({ text: text.turnEnd })
  return notes
}

export function outcomeFor(outcomes, row, hidden = new Set()) {
  const own = outcomes.find((o) => o.sessionId === row.sessionId && !hidden.has(o.id))
  if (own) return own
  const from = new Set(row.handedOverFrom ?? [])
  return outcomes.find((o) => o.state === 'done' && from.has(o.sessionId) && !hidden.has(o.id))
}

export function createHandoverView(o) {
  const { el, text: T, request } = o
  let row = null
  let plan = null
  let error = ''
  let picked = ''
  let showApi = false
  let busy = false
  let asked = 0
  let outcomes = []
  let timer = 0
  let since = 0
  let looked = 0
  const hidden = new Set()

  const label = (ref) => plan?.choices.find((c) => c.ref === ref)?.label ?? ref
  const when = (iso) => o.until(iso)
  const young = (x) => x.state === 'done' && Date.now() - Date.parse(x.at) < STARTED_MS
  /** WHY: sideby's own sentences are English; the ones a click can run into have words here. */
  const problemOf = (res) =>
    res?.old
      ? T.old
      : res?.code === 'changed'
        ? T.changed
        : res?.code === 'no-pick'
          ? T.why.refused
          : (T.why[res?.code === 'did-not-exit' ? res.code : ''] ??
            T.problem[res?.code] ??
            (res?.error || T.failed))

  async function load() {
    const mine = ++asked
    plan = null
    error = ''
    o.redraw()
    const res = await request('handoff.plan', { sessionId: row.sessionId }).catch(() => null)
    if (mine !== asked || !row) return
    if (!res?.ok) error = problemOf(res)
    else {
      plan = res.plan
      // WHY: the Handoff Rules may pick nobody where the user still may; the warnings of the first one then show at once.
      const first = plan.choices.find((c) => c.ok && c.kind !== 'api')?.ref ?? ''
      picked = plan.auto && plan.place !== 'agy-chat' ? 'auto' : (plan.auto ?? first)
      if (plan.pending) void look()
    }
    o.redraw()
  }

  function open(next) {
    row = next
    showApi = false
    busy = false
    o.open()
    void load()
  }

  function closed() {
    asked++
    row = null
    plan = null
  }

  async function send(params) {
    busy = true
    o.redraw()
    const target = row
    const seen = { ...(plan.from ? { from: plan.from } : {}), ...(plan.run ? { run: plan.run } : {}) }
    const res = await request('handoff.request', { sessionId: target.sessionId, ...seen, ...params }).catch(
      () => null,
    )
    busy = false
    if (!res?.ok) {
      if (res?.code === 'already-asked' && row) return load()
      error = problemOf(res)
      plan = null
      return o.redraw()
    }
    o.close()
    since = Date.now()
    await look()
  }

  /** WHY: looks often only while a hand-over the user asked for is under way. */
  async function look() {
    clearTimeout(timer)
    timer = 0
    looked = Date.now()
    const res = await request('handoff.outcomes').catch(() => null)
    if (res?.ok) {
      const next = Array.isArray(res.outcomes) ? res.outcomes : []
      const moved = JSON.stringify(next) !== JSON.stringify(outcomes)
      outcomes = next
      if (moved) o.changed()
    }
    if (!outcomes.some((x) => OPEN.has(x.state) || young(x))) {
      // WHY: a row or a card can stand only for these seconds, and no other list may come.
      if (since) o.changed()
      since = 0
      return
    }
    since ||= Date.now()
    const age = Date.now() - since
    if (age < LOOK_FOR_MS) timer = setTimeout(() => void look(), age < SOON_MS ? LOOK_MS : LATER_MS)
  }

  async function act(name, x) {
    const res = await request(name, {
      sessionId: x.sessionId,
      ask: x.id,
      ...(name === 'handoff.request' ? { now: true } : {}),
    }).catch(() => null)
    if (!res?.ok) o.popup(problemOf(res))
    await look()
  }

  const button = (words, onclick, kind = '') =>
    el('button', {
      class: `btn btn-sm${kind}`,
      type: 'button',
      text: words,
      disabled: busy,
      onclick: (ev) => {
        ev.stopPropagation()
        onclick()
      },
    })

  const head = () =>
    el(
      'div',
      { class: 'pop-h' },
      el('span', { text: (plan ? plan.place !== 'terminal' : row.chat) ? T.titleChat : T.title }),
    )
  const about = () =>
    el('div', {
      class: 'hand-about',
      text: [row.title || row.shortId, row.accountLabel || row.account].join(' · '),
    })
  const foot = (...kids) => footWith([], ...kids)
  const footWith = (notes, ...kids) =>
    el(
      'div',
      { class: 'hand-foot' },
      ...notes,
      button(T.cancel, () => o.close()),
      ...kids,
    )

  function choice(value, c, first) {
    const auto = value === 'auto'
    const under = auto
      ? T.autoNow(c.label)
      : c.reason === 'full'
        ? c.resetsAt
          ? T.back(when(c.resetsAt))
          : ''
        : c.reason
          ? T.reason[c.reason]
          : [o.name(c.family), c.warnings?.includes('other-organization') && T.otherOrg]
              .filter(Boolean)
              .join(' · ')
    const left = c.usedPercent === undefined || c.kind === 'api' ? null : Math.max(0, 100 - c.usedPercent)
    return el(
      'label',
      { class: `hand-opt${c.ok ? '' : ' off'}`, 'data-to': value },
      el('input', {
        type: 'radio',
        name: 'hand-to',
        checked: picked === value,
        disabled: !c.ok || busy,
        ...(first ? { 'data-first': '' } : {}),
        onchange: () => {
          picked = value
          o.redraw()
        },
      }),
      o.badge(c.family),
      el(
        'span',
        { class: 'hand-who' },
        el('b', { text: auto ? T.auto : c.label }),
        under ? el('span', { text: under }) : null,
      ),
      c.kind === 'api'
        ? el('span', { class: 'hand-room', text: c.ok ? T.paid : '' })
        : left === null
          ? null
          : el(
              'span',
              { class: `hand-room${left < 30 ? ' low' : ''}` },
              el('span', { text: c.reason === 'full' ? T.used : T.left(left) }),
              el('i', {}, el('i', { style: { width: `${c.reason === 'full' ? 0 : left}%` } })),
            ),
    )
  }

  function problemAction(p) {
    const words = T.act[p.code]
    if (!words) return null
    const copies = ['auto-handoff-off', 'not-started-by-sideby', 'run-ended', 'chat-setup'].includes(p.code)
    if (p.code === 'working' || p.code === 'cannot-tell')
      return button(words, () => void load(), ' btn-primary')
    return button(
      words,
      () => {
        const target = row
        o.close()
        if (copies) o.copy(p.command)
        else if (p.code === 'no-account') o.addAccount()
        else if (p.code === 'older-sideby') o.restart(target)
        else o.jump(target)
      },
      ' btn-primary',
    )
  }

  function view() {
    if (!row) return []
    if (error)
      return [
        head(),
        about(),
        el('div', { class: 'hand-note warn', role: 'alert', text: error }),
        foot(button(T.retry, () => void load(), ' btn-primary')),
      ]
    if (!plan)
      return [head(), about(), el('div', { class: 'hand-note', role: 'status', text: T.loading }), foot()]
    if (plan.pending)
      return [
        head(),
        about(),
        el('div', {
          class: 'hand-note',
          text: stateWords(plan.pending, plan.asks),
        }),
        el(
          'div',
          { class: 'hand-foot' },
          button(T.close, () => o.close()),
        ),
      ]
    const p = plan.problem
    const api = plan.choices.filter((c) => c.kind === 'api')
    const subs = plan.choices.filter((c) => c.kind !== 'api')
    const say =
      p &&
      (T.problem[p.code === 'no-account' && plan.place !== 'terminal' ? 'no-account-chat' : p.code] ??
        p.detail)
    const auto = plan.place !== 'agy-chat' && plan.choices.find((c) => c.ref === plan.auto)
    const notes = p ? [] : handoverNotes(T, plan, picked)
    const to = plan.choices.find((c) => c.ref === (picked === 'auto' ? plan.auto : picked) && c.ok)
    // WHY: beside the button, which stays in view: nobody may press it past a cost or a risk they never saw.
    const said = [true, false].map((warn) => {
      const lines = notes.filter((n) => Boolean(n.warn) === warn).map((n) => el('div', { text: n.text }))
      return lines.length ? el('div', { class: `hand-note${warn ? ' warn' : ''}` }, ...lines) : null
    })
    return [
      head(),
      about(),
      say
        ? el('div', {
            class: 'hand-note warn',
            role: 'status',
            text: [say, p.resetsAt && T.firstBack(label(p.ref), when(p.resetsAt))]
              .filter(Boolean)
              .join(o.gap),
          })
        : null,
      plan.choices.length
        ? el(
            'div',
            { class: 'hand-list', role: 'radiogroup', 'aria-label': T.title },
            auto ? choice('auto', auto, true) : null,
            ...subs.map((c, i) => choice(c.ref, c, !auto && i === 0)),
            ...(showApi ? api.map((c) => choice(c.ref, c, false)) : []),
          )
        : null,
      api.length && !showApi
        ? el('button', {
            class: 'hand-more',
            type: 'button',
            text: T.apiFold(api.length),
            onclick: () => {
              showApi = true
              o.redraw()
            },
          })
        : null,
      footWith(
        said,
        p && !to
          ? problemAction(p)
          : el('button', {
              class: 'btn btn-sm btn-primary',
              type: 'button',
              disabled: !to || busy,
              text: to ? (plan.place === 'terminal' ? T.go : T.goChat)(to.label) : T.title,
              onclick: () => void send({ to: picked === 'auto' ? 'auto' : to.ref }),
            }),
      ),
    ]
  }

  function stateWords(x, asks) {
    if (x.state === 'cancelled') return T.state.cancelled
    if (asks && x.state === 'writing') return T.state.asks
    const key = x.state === 'requested' && x.waits === 'next-turn' ? 'nextTurn' : x.state
    return T.state[key](x.state === 'done' ? (x.fromLabel ?? x.from) : (x.toLabel ?? x.to ?? ''))
  }

  function line(x, inList, r) {
    const words = stateWords(x, r?.status === 'needs-you')
    const done = !OPEN.has(x.state)
    return el(
      'div',
      {
        class: `s-hand ${x.state}${inList ? ' in-list' : ''}`,
        key: `hand-${x.id}`,
        role: x.state === 'failed' || x.state === 'refused' ? 'alert' : 'status',
        onclick: (ev) => ev.stopPropagation(),
      },
      OPEN.has(x.state) ? el('i', { class: 'hand-spin', 'aria-hidden': 'true' }) : null,
      el(
        'span',
        { class: 'hand-say' },
        inList && x.title ? el('b', { text: x.title }) : null,
        el('span', { text: words }),
        x.state === 'done' && x.next === 'message' ? el('span', { text: T.why['next-message'] }) : null,
        x.state === 'failed' || x.state === 'refused'
          ? el('span', {
              title: x.detail,
              text: T.why[x.reason ?? (x.state === 'refused' ? 'refused' : '')] ?? x.detail,
            })
          : null,
        x.state === 'failed' && x.next === 'message' ? el('span', { text: T.why.again }) : null,
      ),
      el(
        'span',
        { class: 'hand-acts' },
        x.state === 'requested' || x.state === 'writing'
          ? button(T.undo, () => void act('handoff.cancel', x))
          : null,
        x.state === 'writing' ? button(T.skip, () => void act('handoff.request', x)) : null,
        x.state === 'failed' && x.command
          ? button(T.backCommand, () => o.copy(x.command), ' btn-primary')
          : null,
        done && x.state !== 'done'
          ? button(T.hide, () => {
              hidden.add(x.id)
              o.changed()
            })
          : null,
      ),
    )
  }

  return {
    open,
    closed,
    view,
    look,
    /** WHY: a hand-over can begin or go on without this sidebar, so each new list is a moment to look, at most one in 5 s. */
    follow() {
      const left = LATER_MS - (Date.now() - looked)
      if (left <= 0) void look()
      else if (!timer) timer = setTimeout(() => void look(), left)
    },
    focus: (pop) => pop.querySelector('input:checked, input[data-first], .btn-primary, .btn')?.focus(),
    rowLine(r) {
      const x = outcomeFor(outcomes, r, hidden)
      return x ? line(x, false, r) : null
    },
    key: () =>
      outcomes
        .map((x) => `${x.id} ${x.sessionId} ${x.state} ${x.waits} ${hidden.has(x.id)} ${young(x)}`)
        .join(),
    /** WHY: an Antigravity Chat stays in its row while it moves, so a finished move needs no card of its own. */
    notices(rows) {
      const shown = new Set(rows.flatMap((r) => [r.sessionId, ...(r.handedOverFrom ?? [])]))
      return outcomes
        .filter((x) => !hidden.has(x.id) && !shown.has(x.sessionId))
        .filter(
          (x) =>
            x.state === 'failed' ||
            (x.state === 'starting' && !x.ofChat) ||
            (young(x) && !x.next && !x.ofChat),
        )
        .map((x) => line(x.state === 'done' ? { ...x, state: 'starting' } : x, true))
    },
  }
}
