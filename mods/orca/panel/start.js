// ADR-0153: the "New session" picker, one menu for every AI: which account Auto would start and why, each account with
// its room, and a + that opens it in the workspace in front. The rows here also draw Antigravity's own list.

export const START_TEXT = {
  zh: {
    title: '新建 AI 会话',
    whyExpiring: (when) => `额度 ${when} 后重置，先用掉`,
    whyRoom: '每个会话额度最宽裕',
    whyTight: '额度都快用完，这个剩最多',
    whyUnknown: '暂无额度信息',
    allUsed: (label, when) => `额度都用完了，${when} 后 ${label} 先恢复`,
    noneSignedIn: '暂无已登录账号',
    running: (n) => `${n} 个运行中`,
    shared: (labels) => `和 ${labels} 登录的是同一账号，共用一份额度`,
    modelSpent: (model) => `这个账号的 ${model} 额度用完了，其他模型还能用`,
    apiFold: (n) => `按量付费 API (${n})`,
    openTip: (label) => `用 ${label} 新建会话`,
    opened: (label) => `已用 ${label} 新建会话`,
    hint: '点击 + 在当前工作区打开新标签页',
    noWorkspace: '请先打开工作区，再新建会话',
    failed: '读取账号失败',
    loading: '正在读取账号…',
    retry: '重试',
    refreshTip: (ai) => `刷新 ${ai} 额度`,
    signIn: '登录',
    resetsIn: (when) => `${when} 后重置`,
  },
  en: {
    title: 'New AI session',
    whyExpiring: (when) => `resets in ${when}, use first`,
    whyRoom: 'most quota per session',
    whyTight: 'all low, most quota left',
    whyUnknown: 'no quota info yet',
    allUsed: (label, when) => `All used up, ${label} back in ${when}`,
    noneSignedIn: 'No accounts signed in',
    running: (n) => `${n} running`,
    shared: (labels) => `Shares one quota with ${labels} (same login)`,
    modelSpent: (model) => `No ${model} quota left on this account, but other models still work`,
    apiFold: (n) => `Pay-per-use API (${n})`,
    openTip: (label) => `Open a new session with ${label}`,
    opened: (label) => `Opened session with ${label}`,
    hint: '+ opens a new tab in the current workspace',
    noWorkspace: 'Open a workspace first to start a session',
    failed: "Couldn't load accounts",
    loading: 'Loading accounts…',
    retry: 'Retry',
    refreshTip: (ai) => `Refresh ${ai} quota`,
    signIn: 'Sign in',
    resetsIn: (when) => `Resets in ${when}`,
  },
}

export const START_FRESH_MS = 20_000
const START_STALE_MS = 5 * 60_000
const FIRST_WAIT_MS = 2_000
const LOOK_MS = 2_000
const LOOKS = 30

// WHY: an older sideby answers Antigravity's Chat routing alone, and that must still show. Without the routing its Chats
// have no list here: a click on a row would mean something else than it does in that list.
export function startTabs(families, agyChat) {
  const ids = families.filter((f) => agyChat || f.opens !== 'chat').map((f) => f.family)
  return agyChat && !ids.includes('agy') ? [...ids, 'agy'] : ids
}

export function startTab(tabs, families, kept) {
  if (tabs.includes(kept)) return kept
  return families.find((f) => f.auto && tabs.includes(f.family))?.family ?? tabs[0] ?? ''
}

export function autoLine(text, family, until) {
  const { auto, back, accounts } = family
  if (auto) {
    if (auto.why === 'expiring') return text.whyExpiring(until(auto.resetsAt))
    if (auto.why === 'tight') return text.whyTight
    return auto.why === 'most-room' ? text.whyRoom : text.whyUnknown
  }
  if (back) return text.allUsed(back.label, until(back.at))
  return accounts.some((a) => a.state === 'signed-out') ? text.noneSignedIn : ''
}

export function startRow(el, svgIcon, r) {
  const pct = r.pct ?? null
  return el(
    'div',
    {
      class: `agy-row${r.auto ? ' agy-auto-row' : ''}${r.active ? ' active' : ''}${r.kb ? ' kb-focus' : ''}${r.unusable ? ' is-disabled' : ''}${r.limited && !r.unusable ? ' is-limited' : ''}`,
      role: 'option',
      'aria-selected': String(Boolean(r.active)),
      'aria-disabled': r.unusable ? 'true' : null,
      'data-agy-idx': r.idx >= 0 ? String(r.idx) : null,
      'data-agy-val': r.value,
      'data-agy-label': r.label,
      title: r.tip || null,
      onmouseenter: () => r.idx >= 0 && r.onHover(r.idx),
      onclick: (ev) => {
        // WHY: picking redraws the menu, and the page would take a click on a row that is gone for one outside it.
        ev.stopPropagation()
        r.onPick()
      },
    },
    el(
      'div',
      { class: 'agy-row-main' },
      el('span', { class: 'agy-name', text: r.label }),
      r.tag ? el('span', { class: 'agy-next-tag', text: r.tag }) : null,
      r.sub ? el('span', { class: 'agy-auto-sub', text: r.sub, title: r.sub }) : null,
    ),
    r.auto
      ? null
      : el(
          'div',
          { class: 'agy-row-data' },
          r.reset ? el('span', { class: `agy-reset${r.limited ? ' danger' : ''}`, text: r.reset }) : null,
          r.word
            ? el('span', { class: 'agy-state-word', text: r.word })
            : [
                pct !== null
                  ? el(
                      'span',
                      { class: 'agy-bar', 'aria-hidden': 'true' },
                      el('span', { class: `agy-bar-fill ${r.tone}`, style: { width: `${pct}%` } }),
                    )
                  : el('span', { class: 'agy-bar is-empty', 'aria-hidden': 'true' }),
                el('span', {
                  class: `agy-pct${r.tone === 'ok' ? '' : ` ${r.tone}`}`,
                  text: pct !== null ? `${pct}%` : '—',
                }),
              ],
        ),
    el(
      'div',
      { class: 'agy-row-ops' },
      r.check
        ? el(
            'span',
            { class: 'agy-check-slot', 'aria-hidden': 'true' },
            r.active ? svgIcon('check', 12.5) : null,
          )
        : null,
      r.action
        ? el('button', {
            class: 'btn btn-sm start-act',
            type: 'button',
            text: r.action.text,
            disabled: r.busy,
            onclick: (ev) => {
              ev.stopPropagation()
              r.action.run()
            },
          })
        : el(
            'button',
            {
              class: `agy-plus-btn${r.launching ? ' spinning' : ''}`,
              type: 'button',
              disabled: r.busy || !r.canLaunch,
              title: r.plusTip,
              'aria-label': r.plusTip,
              onclick: (ev) => {
                ev.stopPropagation()
                r.onPlus()
              },
            },
            svgIcon(r.launching ? 'loader' : 'plus', 13),
          ),
    ),
  )
}

// WHY: a reason that comes or goes folds, so the rows under it never jump; the menu is drawn anew each time, so
// `memo` holds what the last drawing showed. A note that is gone is drawn once more, to fold away.
export function foldedNote(el, memo, text, build) {
  const was = memo.text
  memo.text = text
  if (!text && !was) return null
  const fold = el(
    'div',
    { class: was ? 'sb-fold open' : 'sb-fold' },
    el('div', { class: 'sb-fold-in' }, build(text || was, Boolean(text))),
  )
  if (Boolean(text) !== Boolean(was))
    requestAnimationFrame(() => {
      void fold.offsetHeight
      fold.classList.toggle('open', Boolean(text))
    })
  return fold
}

export function createStartView({
  el,
  svgIcon,
  logo,
  request,
  text,
  until,
  popup,
  redraw,
  close,
  isOpen,
  busyElsewhere,
  where,
  kept,
  keep,
  takeChat,
}) {
  let families = []
  let readAt = 0
  let reading = null
  let failed = ''
  let unsupported = false
  let tab = ''
  let launching = ''
  let refreshing = ''
  let problem = null
  const problemShown = { text: '' }
  let apiOpen = false
  let shown = ''
  let answers = 0
  let triedAt = 0
  let checking = []
  let looks = 0
  let lookTimer = null

  // WHY: an answer to a start is about the workspace and the opening of the menu it was asked in (ADR-0160). Each
  // change of the workspace in front and each opening of the menu is one more step, and what was asked in an earlier
  // step says nothing of this one, also when the same workspace is in front again by then.
  let step = 0
  let front = where().cwd ?? ''
  let frontIs = where().id || front
  let toldAt = -1
  // WHY: two workspaces may show one folder, so the workspace is told by Orca's id for it where the list gives one.
  function moved(cwd, id) {
    const now = cwd || ''
    const is = id || now
    if (is === frontIs && now === front) return false
    // WHY: the panel's own copy then says what Orca said a moment before, so that stands until a workspace is in front.
    const stands = toldAt === step && !now
    front = now
    frontIs = is
    step++
    if (stands) toldAt = step
    // WHY: why a start failed was said of a step before this workspace came to the front.
    if (now) problem = null
    return Boolean(now)
  }
  function asking() {
    const at = where()
    moved(at.cwd, at.id)
    return step
  }
  // WHY: Orca said at a click that no workspace is in front, and the panel's own copy of it can be a second behind.
  function answered(asked, res) {
    if (!res?.none) return false
    if (asked === asking()) toldAt = step
    return true
  }
  // WHY: the one state every start control goes by. `none` shuts them all; `told` is Orca's own word for it.
  function workspace() {
    const told = toldAt === asking()
    return { none: told || !front, told }
  }

  const tabs = (agyChat) => startTabs(families, agyChat)
  const current = (agyChat) => {
    const all = tabs(agyChat)
    if (tab && all.includes(tab)) return tab
    return isOpen() && all.includes(shown) ? shown : startTab(all, families, kept())
  }
  const take = (res) => {
    if (!Array.isArray(res?.families)) return false
    const newer = Boolean(res.orcaChat) && takeChat(res.orcaChat)
    const before = JSON.stringify([families, checking])
    families = res.families
    follow(Array.isArray(res.checking) ? res.checking : [])
    const same = !newer && JSON.stringify([families, checking]) === before
    readAt = Date.now()
    answers++
    const was = failed
    failed = ''
    unsupported = false
    return !same || Boolean(was)
  }

  // WHY: ADR-0164 sideby is asking for newer numbers, so the menu shows them as they come, for a minute at most.
  function follow(asked) {
    clearTimeout(lookTimer)
    looks = asked.length ? looks + 1 : 0
    checking = looks <= LOOKS ? asked : []
    if (checking.length) lookTimer = setTimeout(() => void read(true), LOOK_MS)
  }

  // `looking`: the user just opened the menu, so sideby also asks for idle accounts (ADR-0167).
  function read(force = false, looking = false) {
    // WHY: a read already on its way may have started before what the caller wants to see.
    if (reading) return force ? reading.then(() => read(true, looking)) : reading
    if (force) unsupported = false
    if (unsupported || (!force && Date.now() - readAt < START_FRESH_MS)) return Promise.resolve()
    clearTimeout(lookTimer)
    const before = answers
    triedAt = Date.now()
    if (!readAt) setTimeout(() => reading && !readAt && redraw(), FIRST_WAIT_MS + 50)
    reading = request('start.choices', looking ? { looking: true } : {})
      .catch((err) => ({ error: err instanceof Error ? err.message : '' }))
      .then((res) => {
        reading = null
        // WHY: a refresh that answered meanwhile is newer than what this read found.
        if (answers !== before) return
        const first = !readAt
        if (!Array.isArray(res?.families)) follow([])
        if (res?.unsupported) {
          unsupported = true
          failed = ''
        } else if (Array.isArray(res?.families)) {
          if (!take(res) && !first) return
        } else failed = res?.error || text.failed
        redraw()
      })
    return reading
  }

  async function open(target, label) {
    if (launching || busyElsewhere() || workspace().none) return
    launching = target
    problem = null
    redraw()
    const asked = asking()
    const res = await request('start.open', { target }).catch((err) => ({
      ok: false,
      detail: err instanceof Error ? err.message : '',
    }))
    launching = ''
    if (res?.ok) {
      close()
      popup(text.opened(res.accountLabel || label))
      void read(true)
    } else if (!answered(asked, res)) problem = { text: res?.detail || res?.error || text.failed }
    redraw()
  }

  async function signIn(account) {
    if (launching || busyElsewhere()) return
    launching = account
    problem = null
    redraw()
    const res = await request('start.signIn', { account }).catch(() => null)
    launching = ''
    if (res?.ok) close()
    else problem = { text: res?.detail || res?.error || text.failed }
    redraw()
  }

  async function refresh(family) {
    if (refreshing) return
    refreshing = family
    redraw()
    const res = await request('start.refresh', { family }).catch(() => null)
    refreshing = ''
    if (!Array.isArray(res?.families)) popup(res?.error || text.failed)
    else take(res)
    redraw()
  }

  function strip(agyChat) {
    const all = tabs(agyChat)
    const on = current(agyChat)
    shown = on
    if (all.length < 2) return null
    return el(
      'div',
      { class: 'start-tabs', role: 'tablist' },
      ...all.map((id) =>
        el(
          'button',
          {
            class: `start-tab${id === on ? ' on' : ''}`,
            type: 'button',
            role: 'tab',
            'aria-selected': String(id === on),
            'data-start-tab': id,
            title: logo.title(id),
            'aria-label': logo.title(id),
            onclick: (ev) => {
              ev.stopPropagation()
              if (id === current(agyChat)) return
              tab = id
              problem = null
              keep(id)
              redraw({ moved: true })
            },
          },
          logo.mark(id),
        ),
      ),
    )
  }

  const problemNote = () =>
    foldedNote(el, problemShown, problem?.text ?? '', (said, live) =>
      el(
        'div',
        { class: 'agy-banner danger agy-err-banner', role: live ? 'alert' : null },
        el('div', { class: 'agy-banner-msg', text: said }),
      ),
    )

  function failNote() {
    return el(
      'div',
      { class: 'start-note', role: 'alert' },
      el('span', { text: failed || (reading ? text.loading : text.failed) }),
      el('button', {
        class: 'btn btn-sm',
        type: 'button',
        text: text.retry,
        disabled: Boolean(reading),
        onclick: (ev) => {
          ev.stopPropagation()
          void read(true)
          redraw()
        },
      }),
    )
  }

  function body(id, { kb, onHover }) {
    const f = families.find((x) => x.family === id)
    if (!f) return [failNote()]
    let idx = 0
    const busy = Boolean(launching) || busyElsewhere()
    const { none, told } = workspace()
    const folder = !none
    const row = (a) => {
      const out = a.state === 'signed-out'
      const full = a.state === 'full'
      const can = !out && !full && folder
      const at = can ? idx++ : -1
      const reset = a.resetsAt ? until(a.resetsAt) : ''
      const tone = full ? 'danger' : a.state === 'low' || (a.leftPercent ?? 100) < 20 ? 'warn' : 'ok'
      const go = () => can && void open(a.ref, a.label)
      return startRow(el, svgIcon, {
        idx: at,
        kb: at >= 0 && at === kb,
        value: a.ref,
        label: a.label,
        sub: a.running ? text.running(a.running) : '',
        unusable: out,
        limited: full,
        pct: a.leftPercent,
        tone,
        word: a.state === 'api' ? 'API' : '',
        reset: tone !== 'ok' && reset ? text.resetsIn(reset) : '',
        tip: [
          a.sharedWith ? text.shared(a.sharedWith.join(', ')) : '',
          a.modelSpent ? text.modelSpent(a.modelSpent) : '',
          reset ? text.resetsIn(reset) : '',
        ]
          .filter(Boolean)
          .join(' · '),
        busy,
        canLaunch: can,
        launching: launching === a.ref,
        plusTip: text.openTip(a.label),
        action: out ? { text: text.signIn, run: () => void signIn(a.ref) } : null,
        onHover,
        onPick: go,
        onPlus: go,
      })
    }
    const own = f.accounts.filter((a) => a.state !== 'api')
    const api = f.accounts.filter((a) => a.state === 'api')
    const autoAt = f.auto && folder ? idx++ : -1
    const goAuto = () => autoAt >= 0 && void open(id, f.auto.label)
    const line = autoLine(text, f, until)
    const auto = own.length
      ? startRow(el, svgIcon, {
          auto: true,
          idx: autoAt,
          kb: autoAt >= 0 && autoAt === kb,
          value: id,
          label: f.auto ? `Auto → ${f.auto.label}` : 'Auto',
          sub: line,
          tip: line,
          active: Boolean(f.auto),
          unusable: !f.auto,
          busy,
          canLaunch: autoAt >= 0,
          launching: launching === id,
          plusTip: text.openTip(f.auto?.label ?? 'Auto'),
          onHover,
          onPick: goAuto,
          onPlus: goAuto,
        })
      : null
    const apiShown = apiOpen || !own.length
    return [
      failed ? failNote() : null,
      problemNote(),
      el(
        'div',
        { class: 'agy-kb-box', tabindex: '-1', role: 'listbox', 'aria-label': text.title },
        auto,
        auto ? el('div', { class: 'agy-sep' }) : null,
        el(
          'div',
          { class: 'agy-list' },
          ...own.map(row),
          api.length && own.length
            ? el(
                'button',
                {
                  class: `start-api${apiShown ? ' open' : ''}`,
                  type: 'button',
                  'aria-expanded': String(apiShown),
                  onclick: (ev) => {
                    ev.stopPropagation()
                    apiOpen = !apiOpen
                    redraw({ moved: true })
                  },
                },
                el('span', { class: 'start-api-mark', 'aria-hidden': 'true' }, svgIcon('chevDown', 11)),
                el('span', { text: text.apiFold(api.length) }),
              )
            : null,
          ...(apiShown ? api.map(row) : []),
        ),
      ),
      el('div', {
        class: told ? 'agy-hint told' : 'agy-hint',
        role: told ? 'alert' : null,
        text: folder ? text.hint : text.noWorkspace,
      }),
    ].filter(Boolean)
  }

  return {
    read,
    refresh,
    strip,
    body,
    tabs,
    current,
    show(id) {
      tab = id
    },
    /** ADR-0153: the button names the next account, so its answer is read again once it is five minutes old. */
    keepFresh() {
      if (Date.now() - Math.max(triedAt, readAt) > START_STALE_MS) void read()
    },
    open,
    signIn,
    launching: () => launching,
    problemNote,
    workspace,
    moved,
    asking,
    answered,
    opened() {
      step++
      problem = null
      problemShown.text = ''
      shown = ''
      looks = 0
      void read(!unsupported, true)
    },
    family: (id) => families.find((x) => x.family === id),
    refreshing: () => refreshing,
    checking: (id) => checking.includes(id),
    // WHY: opened before its first answer the menu would hold one AI and then grow; a slow answer holds it up this long at most.
    settled: () =>
      Boolean(readAt || failed || unsupported || (triedAt && Date.now() - triedAt > FIRST_WAIT_MS)),
    failed: () => Boolean(failed),
    reading: () => Boolean(reading),
    legacy: () => unsupported,
    failNote,
  }
}
