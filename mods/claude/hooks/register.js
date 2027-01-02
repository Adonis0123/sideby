// ADR-0039: this mod changes no prompt, response, tool call or file; responses pass through unchanged and only token
// counts and times are kept. ADR-0177: in a Chat it adds one note the user does not see, beside a message that calls a
// skill by name, as Claude Code itself does in a terminal. ADR-0174: `/handover` asks sideby to hand this session over, and
// only when the user types an account or presses its button.

const PANE = 'sideby-sessions'
const HAND = 'sideby-handover'
const HOSTS = { claude: 'Claude Code', codex: 'Codex', grok: 'Grok Build', pi: 'pi', agy: 'Antigravity' }
const MESSAGE_LINE = /^sideby message (\S+) from (.+)$/
// WHY: the same rule as `src/skill-call/calls.ts`; a mod cannot import it.
const SKILL_CALL = /(?<![A-Za-z0-9_./:~$}\])<-])\/([A-Za-z0-9](?:[\w.:-]*[\w-])?)(?![\w/-]|[.:]\w)/g
const SKILL_SOURCES = new Set(['user', 'plugin'])
const LABEL_EVERY_MS = 30_000
const LABEL_SETTLED_MS = 5 * 60_000
const LABEL_SAME_LOOKS = 2
const PANE_EVERY_MS = 5_000
/** WHY: a reply this short streams in one burst, so its time says nothing about the model's speed. */
const SPEED_MIN_TOKENS = 50
const SPEED_MIN_MS = 500

const TEXT = {
  en: {
    command: 'Show your running sessions across accounts (sideby)',
    title: 'Sessions',
    opened: 'Sessions pane opened.',
    loading: 'Reading your sessions…',
    empty: 'No running sessions. Start an account with sideby and it shows here.',
    noSideby: 'sideby did not answer. Check that `sideby` runs in a terminal, then reopen /sessions.',
    arrived: (from) => `Message from ${from}`,
    copied: 'Copied',
    copyRef: 'Copy for AI',
    copyId: 'Copy session id',
    thisOne: ' (this session)',
    guessed: 'newest session (guessed)',
    run: 'task: ',
    status: { 'needs-you': 'needs you', busy: 'working', idle: 'idle', unknown: 'running' },
    ago: (m) => (m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`),
    hint: 'Click "Copy for AI" and paste it into another session, so that session can read this one.',
    speed: (n) => `${n} tokens/s`,
    hand: {
      command: 'Hand this session over to another AI account (sideby)',
      hint: '[account]',
      title: 'Hand over to another AI',
      opened: 'Pick an account in the pane.',
      asked: (to) => `Asking sideby to hand over to ${to}. The pane shows how it goes.`,
      how: 'This session writes a short brief, then the account you pick goes on in this terminal.',
      loading: 'Checking which accounts can take over…',
      sending: (to) => `Handing over to ${to}…`,
      noSideby: 'sideby did not answer. Check that `sideby` runs in a terminal, then try again.',
      old: 'The sideby on your PATH is too old for this. Update it, then restart this session.',
      auto: (to) => `Automatic: now ${to}`,
      left: (n) => `${n}% left`,
      back: (when) => `Used up, back ${when}`,
      used: 'Used up',
      paid: 'Pay per request',
      showApi: (n) => `Show pay-per-request API accounts (${n})`,
      again: 'Check again',
      turnEnd: 'It is working now and hands over when this turn ends.',
      sameChat: 'It goes on in this chat, so only other Claude accounts can take over.',
      reason: {
        'same-login': 'Same login as this account, so the same quota',
        expired: 'Sign-in expired, sign in again first',
        'signed-out': 'Not signed in',
        'not-installed': 'Not installed',
        'cannot-take-over': "Can't take over a task",
      },
      warn: {
        'same-ai': () =>
          'Moving between accounts of one AI can look like getting around a limit. That risk is yours.',
        'other-organization': (org) =>
          `It is signed in to another organization${org ? ` (${org})` : ''}. The handoff brief goes there.`,
        paid: () => 'You pay per request. sideby does not limit the cost.',
      },
      problem: {
        'auto-handoff-off': 'Turn on Auto Handoff first. Sessions you start after that can be handed over.',
        'not-started-by-sideby':
          "sideby didn't start this session with Auto Handoff, so it can't be handed over. The next one you start with sideby can.",
        'run-ended':
          'The `sideby run` beside this session has ended, so nothing can hand it over. End the session, then resume it with this command.',
        'older-sideby': 'An older sideby started this session. Restart it once, then hand it over.',
        'cannot-hand-over':
          'sideby can\'t hand over this kind of session yet. In the chat, use Orca\'s own "Hand off to agent".',
        'waiting-for-answer': 'It waits for your answer. Answer first, then hand it over.',
        'no-account': 'There is no other account that can take over.',
        'all-full': 'No account can take over now. This session stays as it is.',
      },
      first: (to, when) => `${to} is back first, ${when}.`,
      user: (to) =>
        `sideby can't tell your click here from one an AI made, and your Handoff Rules don't let an AI pick ${to}. To pick it yourself, run this in another terminal:`,
      inChat: (command) =>
        `Pick the account in the Orca sidebar: **Running**, the row of this chat, **Use another account…**. Or run this in a terminal:\n\n\`${command}\``,
      copy: 'Copy command',
      gone: "It can't take over any more. Pick another account.",
      when: {
        now: (to) => `Starting ${to}`,
        brief: (to) => `Writing the brief, then ${to} takes over`,
        'turn-end': (to) => `Goes to ${to} when this turn ends`,
        'next-turn': (to) => `Goes to ${to} after the next turn`,
      },
      cancel: 'Cancel',
      noWait: "Don't wait, use a short brief",
      cancelled: 'Cancelled. It stays in its account.',
      late: 'Too late to cancel here. Press Enter in the terminal during the countdown to stay.',
      in: (d, h, m) => (d ? `in ${d} d ${h} h` : h ? `in ${h} h ${m} min` : `in ${m} min`),
    },
  },
  zh: {
    command: '查看各账号正在运行的会话（sideby）',
    title: '会话',
    opened: '已打开会话面板。',
    loading: '正在读取会话…',
    empty: '还没有运行中的会话。用 sideby 启动账号后会显示在这里。',
    noSideby: '连不上 sideby。先在终端确认 `sideby` 能运行，再重开 /sessions。',
    arrived: (from) => `${from} 发来一条消息`,
    copied: '已复制',
    copyRef: '复制给 AI',
    copyId: '复制会话 id',
    thisOne: '（本会话）',
    guessed: '最新会话（推测）',
    run: '任务：',
    status: { 'needs-you': '需要你处理', busy: '运行中', idle: '空闲', unknown: '在运行' },
    ago: (m) => (m < 1 ? '刚刚' : m < 60 ? `${m} 分钟前` : `${Math.floor(m / 60)} 小时前`),
    hint: '点「复制给 AI」，贴到另一个会话，对方就能读到这个会话。',
    speed: (n) => `${n} token/秒`,
    hand: {
      command: '把这个会话交给另一个 AI 账号（sideby）',
      hint: '[账号]',
      title: '交给另一个 AI',
      opened: '在面板里选一个账号。',
      asked: (to) => `正在让 sideby 交给 ${to}，进度看面板。`,
      how: '这个会话先写一份交接说明，你选的账号再在这个终端里接着做。',
      loading: '正在看哪些账号能接手…',
      sending: (to) => `正在交给 ${to}…`,
      noSideby: '连不上 sideby。先在终端确认 `sideby` 能运行，再试一次。',
      old: '你 PATH 上的 sideby 太旧，还不支持交接。更新后重启这个会话。',
      auto: (to) => `自动选：现在选 ${to}`,
      left: (n) => `剩 ${n}%`,
      back: (when) => `已用完，${when}恢复`,
      used: '已用完',
      paid: '按次付费',
      showApi: (n) => `显示按次付费的 API 账号（${n}）`,
      again: '再看一次',
      turnEnd: '它正在工作，会在这一轮结束后交接。',
      sameChat: '还在这个聊天里继续，只能换其他 Claude 账号。',
      reason: {
        'same-login': '和当前账号是同一个登录，共用额度',
        expired: '登录已过期，请先重新登录',
        'signed-out': '还没登录',
        'not-installed': '没有安装',
        'cannot-take-over': '不能接手任务',
      },
      warn: {
        'same-ai': () => '同一家 AI 之间换号，供应商可能当作绕过限额，风险由你承担。',
        'other-organization': (org) => `它登录的是另一个组织${org ? `（${org}）` : ''}，交接说明会带到那边。`,
        paid: () => '按次付费，sideby 不限制花费。',
      },
      problem: {
        'auto-handoff-off': '要先打开自动接力。打开后新启动的会话才能交接。',
        'not-started-by-sideby':
          '这个会话不是由 sideby 带着自动接力启动的，换不了。下次用 sideby 启动就可以。',
        'run-ended': '带着这个会话的 `sideby run` 已经退出，没法交接了。先结束会话，再用这条命令恢复它。',
        'older-sideby': '这个会话是旧版 sideby 启动的，重启一次就能交接。',
        'cannot-hand-over': '这种会话还不能由 sideby 交接。可以用 Orca 聊天里的「Hand off to agent」。',
        'waiting-for-answer': '它在等你回答。先回答，再交接。',
        'no-account': '还没有别的账号能接手。',
        'all-full': '现在没有账号能接手，原会话不会动。',
      },
      first: (to, when) => `最早是 ${to}，${when}恢复。`,
      user: (to) =>
        `sideby 分不清这一下是你点的还是 AI 点的，而你的接力规则不让 AI 选 ${to}。要自己选它，请在另一个终端运行：`,
      inChat: (command) =>
        `在 Orca 侧栏里选账号：**运行中** → 这个聊天那一行的菜单 → **换个账号继续…**。也可以在终端里运行：\n\n\`${command}\``,
      copy: '复制命令',
      gone: '它现在不能接手了，请选别的账号。',
      when: {
        now: (to) => `正在启动 ${to}`,
        brief: (to) => `正在写交接说明，然后交给 ${to}`,
        'turn-end': (to) => `这一轮结束后交给 ${to}`,
        'next-turn': (to) => `下一轮结束后交给 ${to}`,
      },
      cancel: '取消',
      noWait: '不等了，用简短说明',
      cancelled: '已取消，留在原账号',
      late: '来不及在这里取消了。想留在原账号，倒计时时在终端里按 Enter。',
      in: (d, h, m) => (d ? `${d} 天 ${h} 小时后` : h ? `${h} 小时 ${m} 分后` : `${m} 分后`),
    },
  },
}
const DOT = { 'needs-you': '!', busy: '●', idle: '○', unknown: '·' }

let text = TEXT.en
let home = ''
let account
let label
let lastLook
let sameLooks = 0
let lastLabelLook = 0
let list = { loaded: false, sessions: [] }
let reading = false
let tick
let speed
let timing = { turnId: undefined, tokens: 0, ms: 0 }
let hand = {}
let handSeq = 0

async function ask($, args, timeoutMs, silent) {
  try {
    const ran = await $.process.run(['sideby', ...args, '--json'], { timeoutMs })
    return { ok: ran.exitCode === 0, out: JSON.parse(ran.stdout) ?? {} }
  } catch {
    throw new Error(silent)
  }
}

async function sideby($, args) {
  const { ok, out } = await ask($, args, 20_000, text.noSideby)
  if (!ok) throw new Error(typeof out.error === 'string' ? out.error : text.noSideby)
  return out
}

async function lookLabel($, force = false) {
  if (!account) return
  const now = await $.clock.now()
  const every = sameLooks >= LABEL_SAME_LOOKS ? LABEL_SETTLED_MS : LABEL_EVERY_MS
  if (!force && now - lastLabelLook < every) return
  lastLabelLook = now
  try {
    const id = await $.session.id()
    const out = await sideby($, ['sessions', account])
    const row = (out.sessions ?? []).find((s) => s.sessionId === id)
    if (row?.label) {
      sameLooks = row.label === lastLook ? sameLooks + 1 : 1
      lastLook = row.label
    }
    if (row?.label && row.label !== label) {
      label = row.label
      $.ui.invalidate('ui.render')
    }
  } catch {}
}

function serverMs(uses, from, to) {
  const spans = uses
    .map((t) => [Math.max(t.startedAt, from), Math.min(t.endedAt ?? to, to)])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0])
  let sum = 0
  let end = from
  for (const [a, b] of spans) {
    if (b <= end) continue
    sum += b - Math.max(a, end)
    end = b
  }
  return sum
}

function timed($, turnId, tokens, ms) {
  if (!(Number.isFinite(tokens) && tokens >= 0 && Number.isFinite(ms) && ms > 0)) return
  if (timing.turnId !== turnId) timing = { turnId, tokens: 0, ms: 0 }
  timing.tokens += tokens
  timing.ms += ms
  if (timing.tokens < SPEED_MIN_TOKENS || timing.ms < SPEED_MIN_MS) return
  const next = Math.round((timing.tokens * 1000) / timing.ms)
  if (next === speed) return
  speed = next
  $.ui.invalidate('ui.render')
}

async function paneIsOpen($, id = PANE) {
  return (await $.ui.panes()).some((pane) => pane.id === id)
}

function showHand($, next) {
  hand = next
  $.ui.invalidate('ui.render')
}

/** WHY: a plan with a problem exits 1 like a failure, so what it printed decides, not the exit code. */
async function handoff($, args, of) {
  const { out } = await ask(
    $,
    // WHY: a click is about the session its list was read for, also when the terminal shows another one by now.
    [
      'sessions',
      'handoff',
      of?.session ?? (await $.session.id()),
      ...args,
      ...(of?.run ? ['--run', of.run] : []),
    ],
    60_000,
    text.hand.noSideby,
  )
  if (typeof out.state === 'string') return out
  throw Object.assign(new Error(out.code === 'usage' ? text.hand.old : (out.error ?? text.hand.noSideby)), {
    code: out.code,
  })
}

async function readHand($, keep = {}) {
  const seq = ++handSeq
  let next
  try {
    next = { plan: await handoff($, []), ...keep }
  } catch (err) {
    next = { error: err.message }
  }
  if (seq === handSeq) showHand($, next)
}

const handLabel = (ref) => hand.plan?.choices?.find((c) => c.ref === ref)?.label ?? ref

async function sendHand($, to, as = to) {
  if (hand.sending) return
  const seq = ++handSeq
  const name = handLabel(to)
  const of = hand.plan && { session: hand.plan.sessionId, run: hand.plan.run }
  showHand($, { plan: hand.plan, sending: name })
  let next
  try {
    const r = await handoff($, ['--to', as, '--own-session'], of)
    next = { asked: { when: r.when, to: handLabel(r.to), id: r.id, of } }
  } catch (err) {
    next =
      err.code === 'ask-the-user'
        ? {
            user: {
              to: name,
              command: `sideby sessions handoff ${of?.session ?? (await $.session.id())} --to ${to}`,
            },
          }
        : { error: err.code === 'no-pick' ? text.hand.gone : err.message }
    // WHY: it is under way already, so the list shows that and its Cancel.
    if (err.code === 'already-asked') return readHand($)
  }
  if (seq === handSeq) showHand($, next)
}

async function changeHand($, flag, id) {
  if (hand.sending) return
  const was = hand
  const of = was.asked?.of ?? (was.plan && { session: was.plan.sessionId, run: was.plan.run })
  handSeq++
  showHand($, { ...was, sending: '' })
  try {
    const r = await handoff($, [flag, ...(id ? ['--request', id] : [])], of)
    if (flag === '--now') showHand($, { asked: { when: r.when, to: handLabel(r.to), id: r.id, of } })
    else showHand($, { note: r.state === 'cancelled' ? text.hand.cancelled : text.hand.late })
  } catch (err) {
    showHand($, { error: err.message })
  }
}

async function readSessions($) {
  if (reading) return
  reading = true
  try {
    let next
    try {
      const out = await sideby($, ['sessions'])
      next = { loaded: true, sessions: out.sessions ?? [] }
    } catch (err) {
      next = { loaded: true, sessions: list.sessions, error: err.message }
    }
    if (JSON.stringify(next) !== JSON.stringify(list)) {
      list = next
      $.ui.invalidate('ui.render')
    }
  } finally {
    reading = false
  }
}

function watchPane($) {
  if (tick) return
  tick = $.clock.every(PANE_EVERY_MS, () => {
    void paneIsOpen($).then((open) => {
      if (open) return readSessions($)
      tick?.cancel()
      tick = undefined
    })
  })
}

async function openPane($) {
  await $.ui.open({ id: PANE, title: text.title })
  void readSessions($)
  watchPane($)
}

function where(cwd) {
  return home && (cwd === home || cwd?.startsWith(`${home}/`)) ? `~${cwd.slice(home.length)}` : (cwd ?? '')
}

async function copy($, press, value) {
  await $.ui.copy({ text: value, surface: press?.surface })
  $.ui.toast(text.copied)
}

/** ADR-0177: the skills `text` calls behind its first word, which Claude Code starts by itself only in a terminal. */
async function calledSkills($, text) {
  const named = [...new Set([...text.matchAll(SKILL_CALL)].map((m) => m[1]))]
  if (!named.length) return []
  const mine = new Set((await $.command.list()).filter((c) => SKILL_SOURCES.has(c.source)).map((c) => c.name))
  return named.filter((name) => mine.has(name))
}

const skillNote = (name) =>
  `The user's message contains /${name}, which is the name of a skill. If they are asking you to run it, call the Skill tool with skill: "${name}", passing any arguments they gave as args. If they only mention it, do not run it.`

/**
 * WHY: one that only the user may call is refused by the Skill tool where the message starts with another skill, or where
 * no space stands around the name, as in Chinese. The user did call it, so the note names its file.
 */
async function skillFile($, name) {
  const config = (await $.env.get('CLAUDE_CONFIG_DIR')) || `${await $.env.get('HOME')}/.claude`
  for (const dir of [`${config}/skills`, '.claude/skills']) {
    const file = `${dir}/${name}/SKILL.md`
    if (await $.fs.exists(file).catch(() => false)) return file
  }
}

const fileNote = (name, file) =>
  `The user's message contains /${name}, which is the name of a skill. If they are asking you to run it, read ${file} and follow it for this message, without the Skill tool. If they only mention it, do not run it.`

async function noteOf($, e, name) {
  const byTool = !e.command && e.text.split(/\s+/).includes(`/${name}`)
  const file = byTool ? undefined : await skillFile($, name)
  return file ? fileNote(name, file) : e.command ? undefined : skillNote(name)
}

export function register(on) {
  on('session.start', async ($, e, next) => {
    const locale =
      (await $.env.get('LC_ALL')) || (await $.env.get('LC_MESSAGES')) || (await $.env.get('LANG')) || ''
    text = /^zh/i.test(locale) ? TEXT.zh : TEXT.en
    home = (await $.env.get('HOME')) ?? ''
    account = await $.env.get('SIDEBY_ACCOUNT')
    if (account) {
      const short = (await $.env.get('SIDEBY_LABEL')) || account
      label = `${short} · ${(await $.session.id()).slice(0, 8)}`
      void lookLabel($, true)
    }
    await $.command.register({ name: 'sessions', description: text.command })
    const spec = { name: 'handover', description: text.hand.command }
    try {
      await $.command.register({ ...spec, argumentHint: text.hand.hint, immediate: true })
    } catch {
      // WHY: an engine that knows neither field still gets the command; it then waits for the turn to end.
      await $.command.register(spec).catch(() => {})
    }
    if (await paneIsOpen($)) {
      void readSessions($)
      watchPane($)
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    void lookLabel($)
    if (hand.plan && !hand.sending)
      void paneIsOpen($, HAND).then((open) => open && readHand($, { api: hand.api }))
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    // WHY: typed in a terminal, Claude Code says this itself.
    if (e.origin.kind === 'composer' || e.isMeta) return next(e)
    const called = (await calledSkills($, e.text).catch(() => [])).filter((name) => name !== e.command?.name)
    const notes = (await Promise.all(called.map((name) => noteOf($, e, name)))).filter(Boolean)
    return next(notes.length ? { ...e, context: [...(e.context ?? []), ...notes] } : e)
  }).catch((_$, e, next) => next(e))

  on('session.receive', async ($, e, next) => {
    const first = e.origin?.kind === 'peer' ? MESSAGE_LINE.exec(e.text.split('\n', 1)[0] ?? '') : null
    if (first) {
      $.ui.toast(text.arrived(first[2].trim()))
      void paneIsOpen($).then((open) => open && readSessions($))
    }
    return next(e)
  }).catch((_$, e, next) => next(e))

  try {
    on('turn.step', async function* ($, e, next) {
      const stream = next(e)
      const main = e.agentId === undefined
      let first
      let stop
      let result
      // WHY: the result is the stream's return value, which `for await` drops.
      for (;;) {
        const piece = await stream.next()
        if (piece.done) {
          result = piece.value
          break
        }
        const c = piece.value
        if (main && c.kind === 'stop') {
          if (first && c.usage) stop = { at: $.clock.now(), tokens: c.usage.output_tokens }
        } else if (main && !first) first = $.clock.now()
        yield c
      }
      if (stop) {
        try {
          const [from, to] = await Promise.all([first, stop.at])
          timed($, e.turnId, stop.tokens, to - from - serverMs(result?.serverToolUses ?? [], from, to))
        } catch {}
      }
      return result
    })
  } catch {
    // WHY: an engine that does not know `turn.step` must still get the label and `/sessions`.
  }

  on('command.run', { command: 'sessions' }, async ($) => {
    await openPane($)
    return { text: text.opened }
  })

  on('command.run', { command: 'handover' }, async ($, e) => {
    const to = e.args?.trim()
    // WHY: a Chat has no terminal to open a list in, and Claude Code ends the Chat's process over it.
    if ((await $.env.get('ORCA_STRUCTURED_SESSION'))?.trim() === '1')
      return {
        text: text.hand.inChat(`sideby sessions handoff ${await $.session.id()} --to ${to || 'auto'}`),
      }
    hand = {}
    const pane = { id: HAND, title: text.hand.title }
    // WHY: an engine that does not know `focus` still opens the pane; it is then worked with the mouse.
    await $.ui.open({ ...pane, focus: true }).catch(() => $.ui.open(pane))
    if (!to) {
      void readHand($)
      return { text: text.hand.opened }
    }
    // WHY: not awaited, since sideby may ask this very session to write its Brief.
    void sendHand($, to)
    return { text: text.hand.asked(to) }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!label || e.props.hasSurvey) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const line = speed === undefined ? label : `${label} · ${text.speed(speed)}`
    return h(Box, null, h(Text, { dimColor: true }, line))
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    if (!list.loaded) return h(Text, { dimColor: true }, text.loading)
    const now = await $.clock.now()
    const self = account ? await $.session.id() : undefined
    const rows = list.sessions.map((s) => {
      const minutes = Math.max(0, Math.floor((now - Date.parse(s.updatedAt ?? s.startedAt)) / 60_000))
      const details = [
        text.status[s.status] ?? s.status,
        where(s.cwd),
        Number.isFinite(minutes) ? text.ago(minutes) : '',
        s.guessed ? text.guessed : '',
        s.run?.title ? `${text.run}${s.run.title}` : '',
      ].filter(Boolean)
      return h(
        Box,
        { key: s.sessionId, flexDirection: 'column' },
        h(
          Text,
          { bold: s.sessionId === self },
          `${DOT[s.status] ?? '·'} ${s.label}${s.sessionId === self ? text.thisOne : ''}`,
        ),
        h(Text, { dimColor: true }, `  ${details.join(' · ')}`),
        h(
          Box,
          { gap: 1 },
          h(Button, {
            key: `ref-${s.sessionId}`,
            label: text.copyRef,
            onPress: (p) => copy($, p, s.reference),
          }),
          h(Button, {
            key: `id-${s.sessionId}`,
            label: text.copyId,
            onPress: (p) => copy($, p, s.sessionId),
          }),
        ),
      )
    })
    return h(
      Box,
      { flexDirection: 'column', gap: 1 },
      list.error ? h(Text, { color: 'error' }, list.error) : null,
      rows.length === 0 && !list.error ? h(Text, { dimColor: true }, text.empty) : null,
      ...rows,
      rows.length ? h(Text, { dimColor: true }, text.hint) : null,
    )
  })

  on('ui.render', { component: 'Pane', requestId: HAND }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const T = text.hand
    const now = await $.clock.now()
    const until = (iso) => {
      const m = Math.max(1, Math.ceil((Date.parse(iso) - now) / 60_000))
      return T.in(Math.floor(m / 1440), Math.floor((m % 1440) / 60), m % 60)
    }
    const dim = (value) => h(Text, { dimColor: true }, value)
    const button = (key, label, onPress) => h(Button, { key, label, onPress })
    const command = (value) =>
      h(
        Box,
        { flexDirection: 'column' },
        h(Text, { bold: true }, value),
        button('copy', T.copy, (p) => copy($, p, value)),
      )
    const page = (...kids) => h(Box, { flexDirection: 'column', gap: 1 }, ...kids.filter(Boolean))
    const again = () =>
      button('again', T.again, () => {
        showHand($, {})
        void readHand($)
      })
    const underWay = (when, to, id) =>
      page(
        h(Text, null, T.when[when](to)),
        when === 'now'
          ? null
          : h(
              Box,
              { gap: 1 },
              button('cancel', T.cancel, () => void changeHand($, '--cancel', id)),
              when === 'brief' ? button('now', T.noWait, () => void changeHand($, '--now', id)) : null,
            ),
      )

    if (hand.sending !== undefined) return dim(hand.sending ? T.sending(hand.sending) : T.loading)
    if (hand.error) return page(h(Text, { color: 'error' }, hand.error), again())
    if (hand.note) return page(h(Text, null, hand.note), again())
    if (hand.user)
      return page(h(Text, { color: 'warning' }, T.user(hand.user.to)), command(hand.user.command), again())
    if (hand.asked) return underWay(hand.asked.when, hand.asked.to, hand.asked.id)
    const plan = hand.plan
    if (!plan) return dim(T.loading)
    if (plan.pending) {
      const when = { requested: plan.when === 'turn-end' ? 'turn-end' : 'brief', writing: 'brief' }
      return underWay(when[plan.pending.state] ?? 'now', plan.pending.to, plan.pending.id)
    }
    const p = plan.problem
    const choices = plan.choices ?? []
    const shown = choices.filter((c) => c.kind !== 'api' || hand.api)
    const api = choices.length - shown.length
    const room = (c) =>
      c.reason === 'full'
        ? c.resetsAt
          ? T.back(until(c.resetsAt))
          : T.used
        : c.reason
          ? (T.reason[c.reason] ?? c.detail)
          : c.kind === 'api'
            ? T.paid
            : c.usedPercent === undefined
              ? ''
              : T.left(100 - c.usedPercent)
    const auto = p ? undefined : choices.find((c) => c.ok && c.ref === plan.auto)
    return page(
      p
        ? h(
            Text,
            { color: 'warning' },
            [
              T.problem[p.code] ?? p.detail,
              p.resetsAt
                ? T.first(choices.find((c) => c.ref === p.ref)?.label ?? p.ref, until(p.resetsAt))
                : '',
            ]
              .filter(Boolean)
              .join(' '),
          )
        : dim(plan.place === 'chat' ? T.sameChat : T.how),
      p?.command && p.code !== 'waiting-for-answer' ? command(p.command) : null,
      !p && plan.when === 'turn-end' ? dim(T.turnEnd) : null,
      auto ? button('to-auto', T.auto(auto.label), () => void sendHand($, auto.ref, 'auto')) : null,
      ...shown.map((c) => {
        const about = [HOSTS[c.family] ?? c.family, room(c)].filter(Boolean).join(' · ')
        return h(
          Box,
          { key: c.ref, flexDirection: 'column' },
          h(
            Box,
            { gap: 1 },
            c.ok ? button(`to-${c.ref}`, c.label, () => void sendHand($, c.ref)) : dim(c.label),
            dim(about),
          ),
          ...c.warnings.map((w) =>
            T.warn[w] ? h(Text, { color: 'warning' }, `  ${T.warn[w](c.organization)}`) : null,
          ),
        )
      }),
      api ? button('api', T.showApi(api), () => showHand($, { ...hand, api: true })) : null,
      p ? again() : null,
    )
  })
}
