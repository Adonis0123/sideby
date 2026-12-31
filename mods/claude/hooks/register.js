// ADR-0039: this mod only shows things. It changes no prompt, response, tool call or file; responses pass through
// unchanged and only token counts and times are kept.

const PANE = 'sideby-sessions'
const MESSAGE_LINE = /^sideby message (\S+) from (.+)$/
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

async function sideby($, args) {
  let ran
  try {
    ran = await $.process.run(['sideby', ...args, '--json'], { timeoutMs: 20_000 })
  } catch {
    throw new Error(text.noSideby)
  }
  let out
  try {
    out = JSON.parse(ran.stdout)
  } catch {
    throw new Error(text.noSideby)
  }
  if (ran.exitCode !== 0) throw new Error(typeof out?.error === 'string' ? out.error : text.noSideby)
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

async function paneIsOpen($) {
  return (await $.ui.panes()).some((pane) => pane.id === PANE)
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
    if (await paneIsOpen($)) {
      void readSessions($)
      watchPane($)
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    void lookLabel($)
    return next(e)
  })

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
}
