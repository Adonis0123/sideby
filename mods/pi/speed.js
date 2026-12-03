// WHY: sideby's pi extension (spec §3.32 step 3b, ADR-0039's pattern). `sideby run` loads it with `-e` when it starts
// an interactive pi session, so nothing is written into the Account. It only shows the output speed of the current
// prompt's replies in pi's footer: it changes no message, tool or file and keeps only token counts and times.

const KEY = 'sideby-speed'
// WHY: a reply this short streams in one burst, so its time says nothing about the model's speed.
const MIN_TOKENS = 50
const MIN_MS = 500
const COUNTED = new Set(['stop', 'length', 'toolUse'])

function words() {
  const lang = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || ''
  return /^zh/i.test(lang) ? (n) => `${n} token/秒` : (n) => `${n} tokens/s`
}

// WHY: a monotonic clock, so a change of the wall clock cannot make a reply look instant or endless.
export default function sidebySpeed(pi, now = () => performance.now()) {
  const text = words()
  let speed
  let run = { tokens: 0, ms: 0 }
  let firstPieceAt
  let sawThinking = false

  const show = (ctx) => {
    if (!ctx.hasUI || typeof ctx.ui?.setStatus !== 'function') return
    if (speed === undefined) return ctx.ui.setStatus(KEY, undefined)
    const line = text(speed)
    const fg = ctx.ui.theme?.fg
    ctx.ui.setStatus(KEY, typeof fg === 'function' ? fg.call(ctx.ui.theme, 'dim', line) : line)
  }

  pi.on('session_start', async (_event, ctx) => {
    speed = undefined
    run = { tokens: 0, ms: 0 }
    firstPieceAt = undefined
    show(ctx)
  })
  pi.on('agent_start', async () => {
    run = { tokens: 0, ms: 0 }
  })
  pi.on('message_start', async (event) => {
    if (event.message?.role !== 'assistant') return
    firstPieceAt = undefined
    sawThinking = false
  })
  pi.on('message_update', async (event) => {
    const type = event.assistantMessageEvent?.type
    if (type === 'thinking_delta') sawThinking = true
    if (firstPieceAt === undefined && typeof type === 'string' && type.endsWith('_delta'))
      firstPieceAt = now()
  })
  // WHY: returns nothing, since a value returned from `message_end` replaces the message.
  pi.on('message_end', async (event, ctx) => {
    const message = event.message
    if (message?.role !== 'assistant') return
    const from = firstPieceAt
    firstPieceAt = undefined
    // WHY: reasoning a provider reports but never streams was not timed, so it is left out.
    const hidden = sawThinking ? 0 : message.usage?.reasoning
    const tokens = message.usage?.output - (Number.isFinite(hidden) && hidden > 0 ? hidden : 0)
    if (from === undefined || !COUNTED.has(message.stopReason)) return
    const ms = now() - from
    if (!(Number.isFinite(tokens) && tokens > 0 && ms > 0)) return
    run.tokens += tokens
    run.ms += ms
    if (run.tokens < MIN_TOKENS || run.ms < MIN_MS) return
    const next = Math.round((run.tokens * 1000) / run.ms)
    if (next === speed) return
    speed = next
    show(ctx)
  })
}
