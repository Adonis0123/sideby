// WHY: ADR-0109, spec §3.52. Entry for `sideby speed-line grok`, the status line command `sideby speed setup grok`
// writes into each Grok Account's config.toml. Grok runs it on every status line refresh, about three times a second
// while a turn runs (Grok Build 2.0.9), so it imports only Node built-ins and leaf modules, never the Runtime or a
// Family index. It prints one line and exits 0: a silent non-zero exit paints `[status line: exit N]`. With
// `--orig-b64` (ADR-0110) it runs the Account's own status line command first and prints its output before the speed.
import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { open, readdir, rm, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { ownedFolder, readSmallFile, writeFileAtomic } from '../core/fs-safe.ts'
import { resolvePaths } from '../core/paths.ts'
import type { Env } from '../types.ts'

const MAX_STDIN = 256 * 1024
const MAX_STATE = 4 * 1024
const MAX_LOG = 4 * 1024 * 1024
const CHUNK = 256 * 1024
const KEEP_MS = 7 * 24 * 3_600_000
// WHY: a turn this short streams in one burst, so its time says nothing about the model's speed (as Claude and pi).
const MIN_TOKENS = 50
const MIN_MS = 500
const SESSION_ID = /^[A-Za-z0-9._-]{1,128}$/
const START_SLACK_MS = 2000
const STREAMING = new Set(['thinking', 'responding', 'writing_tool_call'])
// WHY: phases seen in Grok Build 1.0.34 to 2.0.9 logs; a turn with any other is not timed. `waiting_subagent` and
// `waiting_task_output` are left out on purpose: a subagent's output tokens land in the parent session's count while
// the parent waits in them (Grok Build 2.0.9, ADR-0109), so such a turn would show a speed far too high.
const KNOWN = new Set([...STREAMING, 'waiting_model', 'tool_running', 'waiting_hooks', 'retrying', 'idle'])

export interface SpeedState {
  /** `turn.started_at_ms` of the turn being timed. */
  turn?: number
  base?: number
  speed?: number
  /** When an input last showed the turn running, kept at most a second old: the latest the turn can have ended. */
  seen?: number
  /** A turn that ended before Grok logged the end of its last writing phase; read again on the next runs. */
  pending?: EndedTurn & { since: number }
}

export interface EndedTurn {
  turn: number
  tokens: number
  /** When the next turn began: the read stops there. */
  before?: number
  seen?: number
}

export interface SpeedInput {
  sessionId: string
  turn?: number
  out?: number
}

export interface PhaseLine {
  at: number
  kind: 'transition' | 'complete' | 'failure'
  from?: string
  to?: string
  elapsedMs?: number
}

const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined

export function parseInput(text: string): SpeedInput | null {
  let j: unknown
  try {
    j = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof j !== 'object' || j === null) return null
  const r = j as Record<string, Record<string, unknown> | undefined>
  const sessionId = r.session_id as unknown
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return null
  const cw = r.context_window
  const usage = cw?.session_usage as Record<string, unknown> | undefined
  const out = num(cw?.session_output_tokens) ?? num(usage?.output_tokens)
  const turn = num(r.turn?.started_at_ms)
  return { sessionId, ...(turn !== undefined ? { turn } : {}), ...(out !== undefined ? { out } : {}) }
}

/**
 * ADR-0109: the next state for one status line input, and the turn to time when one just ended: its id disappeared
 * or a new one replaced it. The baseline is the count in the first input carrying a turn's id, never the previous
 * turn's last count, since compaction and memory calls bill output tokens between turns.
 */
export function step(prev: SpeedState, input: SpeedInput): { next: SpeedState; ended?: EndedTurn } {
  const next: SpeedState = prev.speed !== undefined ? { speed: prev.speed } : {}
  let ended: EndedTurn | undefined
  if (
    prev.turn !== undefined &&
    input.turn !== prev.turn &&
    prev.base !== undefined &&
    input.out !== undefined
  )
    ended = {
      turn: prev.turn,
      tokens: input.out - prev.base,
      ...(input.turn ? { before: input.turn } : {}),
      ...(prev.seen !== undefined ? { seen: prev.seen } : {}),
    }
  if (input.turn !== undefined) {
    if (input.turn === prev.turn && prev.base !== undefined)
      return { next: { ...next, turn: prev.turn, base: prev.base } }
    if (input.out !== undefined)
      return { next: { ...next, turn: input.turn, base: input.out }, ...(ended ? { ended } : {}) }
  }
  return { next, ...(ended ? { ended } : {}) }
}

/**
 * ADR-0109: milliseconds the model spent producing output in one turn: the `thinking`, `responding` and
 * `writing_tool_call` phases, without waiting for the first token, hooks or tools. A phase still open at the end runs
 * until `turn.complete`; before that line reaches the log, until `endBy` (never later than the turn was last seen
 * running). Null when the turn cannot be timed honestly: its first line does not leave `waiting_model` or did not
 * begin within 2 s of `start`, a phase is unknown, the turn failed, a number is missing, or a writing phase has no end.
 */
export function streamingMs(lines: readonly PhaseLine[], start?: number, endBy?: number): number | null {
  if (lines.some((l) => l.kind === 'failure')) return null
  const moves = lines.filter((l) => l.kind === 'transition')
  const first = moves[0]
  if (first?.from !== 'waiting_model') return null
  // WHY: every reply after a tool also leaves `waiting_model`; only a first phase that began when the turn did
  // shows the read reached the turn's start (a rotated log would otherwise time part of a turn, too high).
  if (
    start !== undefined &&
    !(Math.abs(first.at - (first.elapsedMs ?? Number.NaN) - start) <= START_SLACK_MS)
  )
    return null
  let ms = 0
  for (const m of moves) {
    if (!KNOWN.has(m.from ?? '') || !KNOWN.has(m.to ?? '')) return null
    if (!STREAMING.has(m.from!)) continue
    if (m.elapsedMs === undefined) return null
    ms += m.elapsedMs
  }
  const last = moves.at(-1)!
  if (STREAMING.has(last.to!)) {
    const done = lines.find((l) => l.kind === 'complete' && l.at >= last.at)?.at ?? endBy
    if (done === undefined) return null
    ms += Math.max(0, done - last.at)
  }
  return ms
}

/**
 * ADR-0109: the turn's last writing phase has no `turn.complete` after it yet. Grok Build 2.0.9 writes its log about
 * every 2 s, so the line is often still on its way when the turn ends: the caller shows an estimate and reads again
 * on its next runs.
 */
export function endNotLogged(lines: readonly PhaseLine[]): boolean {
  const last = lines.filter((l) => l.kind === 'transition').at(-1)
  return (
    last !== undefined &&
    STREAMING.has(last.to ?? '') &&
    !lines.some((l) => l.kind !== 'transition' && l.at >= last.at)
  )
}

export function turnSpeed(tokens: number, ms: number | null): number | undefined {
  if (ms === null || !(tokens >= MIN_TOKENS) || !(ms >= MIN_MS)) return undefined
  return Math.round((tokens * 1000) / ms)
}

const MSG = /"msg":"(turn\.phase_transition|turn\.complete|turn\.terminal_failure)"/
const LEADING_TS = /^\{"ts":"([0-9T:.+Z-]{10,40})"/

/** ADR-0109: one phase line of the session, or null. Only its time, phase names and elapsed milliseconds are kept. */
function phaseLine(line: string, sid: string): PhaseLine | null {
  const kind = MSG.exec(line)?.[1]
  if (!kind || !line.includes(sid)) return null
  let j: { ts?: unknown; sid?: unknown; ctx?: Record<string, unknown> }
  try {
    j = JSON.parse(line)
  } catch {
    return null
  }
  const at = typeof j.ts === 'string' ? Date.parse(j.ts) : Number.NaN
  if (j.sid !== sid || !Number.isFinite(at)) return null
  if (kind === 'turn.complete') return { at, kind: 'complete' }
  if (kind === 'turn.terminal_failure') return { at, kind: 'failure' }
  const ctx = j.ctx ?? {}
  const elapsedMs = num(ctx.phase_elapsed_ms)
  return {
    at,
    kind: 'transition',
    ...(typeof ctx.from === 'string' ? { from: ctx.from } : {}),
    ...(typeof ctx.to === 'string' ? { to: ctx.to } : {}),
    ...(elapsedMs !== undefined ? { elapsedMs } : {}),
  }
}

/**
 * ADR-0109: the session's phase lines from `from` (inclusive) to `until` (exclusive), read from the end of Grok's log
 * at most `MAX_LOG` bytes back. Of other lines only the leading timestamp is looked at, to know where to stop. Null
 * when the read stopped before reaching `from`.
 */
export async function readPhaseLines(
  logFile: string,
  sid: string,
  from: number,
  until = Number.POSITIVE_INFINITY,
): Promise<PhaseLine[] | null> {
  let fh: Awaited<ReturnType<typeof open>> | undefined
  try {
    fh = await open(logFile, 'r')
    const size = (await fh.stat()).size
    let pos = size
    let tail = Buffer.alloc(0)
    const found: PhaseLine[] = []
    while (pos > 0 && size - pos < MAX_LOG) {
      const len = Math.min(CHUNK, pos)
      pos -= len
      const buf = Buffer.alloc(len)
      await fh.read(buf, 0, len, pos)
      let data = Buffer.concat([buf, tail])
      // WHY: the bytes before the first newline may be the end of a line that starts in the chunk before; kept as
      // bytes so a character split between chunks is joined whole.
      const cut = pos > 0 ? data.indexOf(0x0a) : -1
      tail = cut >= 0 ? data.subarray(0, cut) : pos > 0 ? data : Buffer.alloc(0)
      if (pos > 0 && cut < 0) continue
      data = cut >= 0 ? data.subarray(cut + 1) : data
      const lines = data.toString('utf8').split('\n')
      let passed = false
      for (let k = lines.length - 1; k >= 0; k--) {
        const ln = lines[k]!
        const ts = LEADING_TS.exec(ln)?.[1]
        const at = ts ? Date.parse(ts) : Number.NaN
        if (Number.isFinite(at) && at < from) {
          passed = true
          break
        }
        if (Number.isFinite(at) && at >= until) continue
        const p = phaseLine(ln, sid)
        if (p) found.push(p)
      }
      if (passed) return found.reverse()
    }
    return pos === 0 ? found.reverse() : null
  } catch {
    return null
  } finally {
    await fh?.close().catch(() => {})
  }
}

export function speedText(speed: number | undefined, env: Env): string {
  const lang = env.LC_ALL || env.LC_MESSAGES || env.LANG || ''
  const n = speed === undefined ? '–' : String(speed)
  return /^zh/i.test(lang) ? `${n} token/秒` : `${n} tokens/s`
}

async function readState(file: string): Promise<SpeedState | null> {
  const text = await readSmallFile(file, MAX_STATE)
  if (text === undefined) return null
  try {
    const j = JSON.parse(text) as Record<string, unknown>
    const turn = num(j.turn)
    const base = num(j.base)
    const speed = num(j.speed)
    const p = j.pending as Record<string, unknown> | undefined
    const pt = num(p?.turn)
    const tokens = num(p?.tokens)
    const since = num(p?.since)
    const before = num(p?.before)
    const seen = num(j.seen)
    return {
      ...(turn !== undefined ? { turn } : {}),
      ...(base !== undefined ? { base } : {}),
      ...(speed !== undefined ? { speed } : {}),
      ...(seen !== undefined ? { seen } : {}),
      ...(pt !== undefined && tokens !== undefined && since !== undefined
        ? { pending: { turn: pt, tokens, since, ...(before !== undefined ? { before } : {}) } }
        : {}),
    }
  } catch {
    return {}
  }
}

async function prune(dir: string, now: number): Promise<void> {
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (!name.endsWith('.json')) continue
    const p = join(dir, name)
    const st = await stat(p).catch(() => null)
    if (st?.isFile() && now - st.mtimeMs > KEEP_MS) await rm(p, { force: true }).catch(() => {})
  }
}

async function readStdin(stdin: AsyncIterable<Uint8Array | string>): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of stdin) {
    const b = typeof c === 'string' ? Buffer.from(c) : Buffer.from(c)
    size += b.length
    if (size > MAX_STDIN) break
    chunks.push(b)
  }
  return Buffer.concat(chunks).toString('utf8')
}

const same = (a: SpeedState, b: SpeedState) =>
  a.turn === b.turn &&
  a.base === b.base &&
  a.speed === b.speed &&
  a.seen === b.seen &&
  JSON.stringify(a.pending) === JSON.stringify(b.pending)

/** How long a turn whose end is not logged yet is read again before it is left untimed. */
const PENDING_MS = 10_000
// WHY: `seen` is written at most once a second while a turn runs, and Grok sends an input about every 0.4 s, so a turn
// ended at most this long after `seen`; a first input after the turn that comes late never stretches its time.
const SEEN_EVERY_MS = 1000
const SEEN_SLACK_MS = 1500

// WHY: ADR-0110. Grok stops a status line run after 10 s; the user's own command gets 8 s, so Node's start and the
// speed read fit in the rest and the row never reads `[status line: timed out]` because of sideby.
const ORIG_TIMEOUT_MS = 8000
// WHY: Grok truncates a status line's stdout past 64 KiB and stops the script; so does the wrapper.
const ORIG_MAX = 64 * 1024
const MAX_ROWS = 5
const EXIT_DRAIN_MS = 150

/** ADR-0110: the user's own status line command carried in `--orig-b64`, or null when it cannot be read. */
export function origCommand(b64: string | undefined): string | null {
  try {
    const j = JSON.parse(Buffer.from(b64 ?? '', 'base64').toString('utf8')) as { command?: unknown }
    return typeof j.command === 'string' && j.command.trim() ? j.command : null
  } catch {
    return null
  }
}

export interface OriginalRun {
  out: Buffer
  code: number | null
  signal: string | null
  timedOut: boolean
  failed?: string
}

/**
 * ADR-0110: runs the user's own status line command as Grok runs one: a shell command line under `sh -c`, the same
 * stdin, environment and working directory, its stderr passed through (Grok never paints it). Whatever it leaves
 * running is killed when it exits, as Grok does; after `timeoutMs` it is stopped and what it printed so far is kept.
 */
export function runOriginal(
  command: string,
  input: string,
  env: Env,
  timeoutMs: number,
): Promise<OriginalRun> {
  // WHY: Grok runs a command that names an executable file directly, spaces and all, and anything else under `sh -c`;
  // `"$0"` runs the file without splitting it, and the shell still runs a script whose `#!` line is missing.
  const exe = executable(command, env)
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    let timedOut = false
    let settled = false
    let child: ReturnType<typeof spawn> | undefined
    const kill = () => {
      try {
        if (child?.pid) process.kill(-child.pid, 'SIGKILL')
      } catch {
        // already gone
      }
    }
    // WHY: the command runs in a process group of its own, so a wrapper stopped by Grok or a terminal takes it along.
    const onSignal = (signal: NodeJS.Signals) => {
      kill()
      process.removeListener(signal, onSignal)
      process.kill(process.pid, signal)
    }
    const SIGNALS: NodeJS.Signals[] = ['SIGTERM', 'SIGINT', 'SIGHUP']
    for (const sig of SIGNALS) process.on(sig, onSignal)
    process.on('exit', kill)
    const finish = (r: Omit<OriginalRun, 'out' | 'timedOut'>) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(drain)
      for (const sig of SIGNALS) process.removeListener(sig, onSignal)
      process.removeListener('exit', kill)
      kill()
      child?.stdout?.destroy()
      resolve({ out: Buffer.concat(chunks), timedOut, ...r })
    }
    try {
      const args = exe ? ['-c', '"$0"', exe] : ['-c', command]
      child = spawn('/bin/sh', args, { env, stdio: ['pipe', 'pipe', 'inherit'], detached: true })
    } catch (err) {
      finish({ code: null, signal: null, failed: (err as Error).message })
      return
    }
    const timer = setTimeout(() => {
      timedOut = true
      finish({ code: null, signal: 'SIGKILL' })
    }, timeoutMs)
    let drain: ReturnType<typeof setTimeout> | undefined
    child.stdout?.on('data', (b: Buffer) => {
      if (size < ORIG_MAX) chunks.push(b.subarray(0, ORIG_MAX - size))
      size += b.length
      if (size >= ORIG_MAX) kill()
    })
    // WHY: the run ends when the command exits, as in Grok; output still in the pipe is read for a moment, and a job
    // it left behind holding stdout open does not keep the row waiting.
    child.on('exit', (code, signal) => {
      drain = setTimeout(() => finish({ code, signal }), EXIT_DRAIN_MS)
    })
    child.on('error', (err) => finish({ code: null, signal: null, failed: err.message }))
    child.on('close', (code, signal) => finish({ code, signal }))
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}

/**
 * The file a command names when it is an executable file, read as Grok reads `command`: a `~/` prefix is the home
 * folder and `$NAME` or `${NAME}` is filled from the environment (a name that is not set stays as written). Null
 * otherwise, and the command goes to the shell as written.
 */
function executable(command: string, env: Env): string | null {
  const filled = command.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
    (all, a, b) => {
      const v = env[(a ?? b) as string]
      return v === undefined ? all : v
    },
  )
  const path = filled.startsWith('~/') && env.HOME ? join(env.HOME, filled.slice(2)) : filled
  if (!path.includes('/')) return null
  try {
    accessSync(path, constants.X_OK)
    return statSync(path).isFile() ? path : null
  } catch {
    return null
  }
}

const dim = (text: string) => `\x1b[2m${text}\x1b[0m`

/**
 * ADR-0110: the row for a wrapped status line: the user's output byte for byte, then the speed on a line of its own.
 * Grok shows at most five lines, so from five on the speed goes at the end of the last line Grok shows instead. With no output,
 * Grok's own words for what happened stand in for it, as the row would have shown them without sideby.
 */
export function withOriginal(r: OriginalRun, speed: string): Buffer {
  if (!r.out.length) {
    const note = r.failed
      ? `[status line: could not start the script: ${r.failed}]`
      : r.timedOut
        ? '[status line: timed out]'
        : r.signal
          ? '[status line: killed by signal]'
          : r.code
            ? `[status line: exit ${r.code}]`
            : ''
    return Buffer.from(`${note ? `${note}\n` : ''}${dim(speed)}\n`)
  }
  const body = r.out.at(-1) === 0x0a ? r.out.subarray(0, -1) : r.out
  const rows = body.toString('utf8').split('\n').length
  if (rows < MAX_ROWS) return Buffer.concat([body, Buffer.from(`\n${dim(speed)}\n`)])
  // WHY: of more than five lines Grok shows four and `… N more`, so the speed goes at the end of the last line shown.
  const last = rows === MAX_ROWS ? MAX_ROWS : MAX_ROWS - 1
  let at = -1
  for (let i = 0; i < last; i++) at = body.indexOf(0x0a, at + 1)
  const cut = at < 0 ? body.length : at
  return Buffer.concat([
    body.subarray(0, cut),
    Buffer.from(` ${dim(`· ${speed}`)}`),
    body.subarray(cut),
    Buffer.from('\n'),
  ])
}

export async function runSpeedLine(
  argv: readonly string[],
  env: Env,
  stdin: AsyncIterable<Uint8Array | string> & { isTTY?: boolean },
  stdout: NodeJS.WritableStream,
  now: () => number = Date.now,
  origTimeoutMs = ORIG_TIMEOUT_MS,
): Promise<number> {
  let shown: number | undefined
  let text = ''
  try {
    if (!stdin.isTTY) text = await readStdin(stdin)
  } catch {
    // WHY: without input the speed stays as it was; a wrapped command still runs.
  }
  const wraps = argv[0] === 'grok' && argv[1] === '--orig-b64'
  const command = wraps ? origCommand(argv[2]) : null
  const ran = command === null ? null : runOriginal(command, text, env, origTimeoutMs)
  try {
    if (argv[0] === 'grok' && text) {
      const input = parseInput(text)
      if (input) {
        const dir = await ownedFolder(resolvePaths(env).stateDir, ['speed', 'grok'], { create: true })
        const file = join(dir!, `${input.sessionId}.json`)
        const prev = await readState(file)
        shown = prev?.speed
        const { next, ended } = step(prev ?? {}, input)
        if (input.turn !== undefined && next.turn === input.turn) {
          const t = now()
          const kept = prev?.turn === input.turn ? prev.seen : undefined
          next.seen = kept !== undefined && t - kept < SEEN_EVERY_MS ? kept : t
        }
        const held = prev?.pending
        const todo: (EndedTurn & { since?: number }) | undefined =
          ended ??
          (held && {
            ...held,
            // WHY: once another turn began, the read must stop there or it would time that turn's phases too.
            ...(held.before === undefined && input.turn !== undefined && input.turn !== held.turn
              ? { before: input.turn }
              : {}),
          })
        if (todo) {
          const home =
            env.GROK_HOME && isAbsolute(env.GROK_HOME) ? env.GROK_HOME : join(resolvePaths(env).home, '.grok')
          const lines = await readPhaseLines(
            join(home, 'logs', 'unified.jsonl'),
            input.sessionId,
            todo.turn,
            todo.before,
          )
          const since = todo.since ?? now()
          // WHY: once the next turn began, a `turn.complete` for this one can no longer fall before it; stop reading.
          if (lines && endNotLogged(lines) && todo.before === undefined && now() - since < PENDING_MS)
            next.pending = { ...todo, since }
          // WHY: only the run that sees the turn end may estimate its end; a retry shows the exact value or nothing new.
          const endBy = todo === ended ? Math.min(now(), (ended.seen ?? now()) + SEEN_SLACK_MS) : undefined
          const speed = turnSpeed(todo.tokens, lines ? streamingMs(lines, todo.turn, endBy) : null)
          if (speed !== undefined) next.speed = speed
        }
        shown = next.speed
        if (!prev || !same(prev, next)) {
          await writeFileAtomic(file, `${JSON.stringify(next)}\n`, 0o600)
          if (!prev) await prune(dir!, now())
        }
      }
    }
  } catch {
    // WHY: the row must never show an error for this; the last known value (or the placeholder) is printed below.
  }
  const speed = speedText(shown, env)
  if (ran) {
    const r = await ran
    // WHY: Grok keeps the last row when a `refresh_interval` run fails; a failure of the user's command on such a run
    // is passed on as one, printing nothing, instead of painting the failure over their row.
    if (
      !r.out.length &&
      (r.code || r.signal || r.timedOut || r.failed) &&
      /"trigger"\s*:\s*"refresh_interval"/.test(text)
    )
      return 1
    stdout.write(withOriginal(r, speed))
  } else if (wraps) stdout.write(`[status line: sideby could not read the command it runs]\n${dim(speed)}\n`)
  else stdout.write(`${dim(speed)}\n`)
  return 0
}
