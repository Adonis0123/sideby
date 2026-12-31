// WHY: ADR-0166 one Orca Chat's `agy acp`, for a Chat not bound to an Account yet. Orca says only over ACP whether it
// starts a conversation or goes back to one, so the Account is settled at that request instead of guessed before it.
import type { Readable, Writable } from 'node:stream'
import type { AcpBackendProcess, AcpBackendSpawner } from './agy-acp-proxy.ts'
import type { Io } from './commands.ts'

export interface RelayLaunch {
  /** ADR-0166: two launches with one key are the same process (the Account, and what else changes its arguments). */
  key: string
  args: readonly string[]
  env: Parameters<AcpBackendSpawner>[2]
}

export type RelayAnswer<T> = ({ ok: true } & T) | { ok: false; error: string }

export type SessionRequest = { kind: 'new'; cwd?: string } | { kind: 'existing'; conversationId?: string }

export interface AgyChatRelayOpts<L extends RelayLaunch> {
  realAgy: string
  io: Pick<Io, 'err'>
  clientIn: Readable
  clientOut: Writable
  spawnBackend: AcpBackendSpawner
  /** WHY: `initialize` needs an answer before the session request, and is the same for every Account. */
  first: L
  choose: (request: SessionRequest, current: L) => Promise<RelayAnswer<{ launch: L }>>
  /** ADR-0166: called once, after the Host accepted a session and before Orca hears so. */
  settled: (launch: L, request: SessionRequest) => Promise<RelayAnswer<object>>
  graceMs?: number
  eofMs?: number
}

const REPLAY_MS = 60_000
const END_GRACE_MS = 2_000
const EOF_MS = 10_000
const NEWLINE = 10
const EXISTING = new Set(['session/load', 'session/resume', 'session/fork'])
const HANDSHAKE = new Set(['initialize', 'authenticate'])

interface Frame {
  id?: unknown
  method?: unknown
  params?: unknown
  error?: unknown
}

function parseFrame(line: Buffer): Frame | null {
  try {
    const v: unknown = JSON.parse(line.toString('utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Frame) : null
  } catch {
    return null
  }
}

function sessionRequest(frame: Frame): SessionRequest | null {
  const params = (frame.params ?? {}) as { cwd?: unknown; sessionId?: unknown }
  if (frame.id === undefined || typeof frame.method !== 'string') return null
  if (frame.method === 'session/new')
    return { kind: 'new', ...(typeof params.cwd === 'string' ? { cwd: params.cwd } : {}) }
  if (!EXISTING.has(frame.method)) return null
  return {
    kind: 'existing',
    ...(typeof params.sessionId === 'string' ? { conversationId: params.sessionId } : {}),
  }
}

async function send(to: Writable, data: Buffer): Promise<void> {
  if (to.destroyed || to.writableEnded || to.write(data)) return
  await new Promise<void>((resolve) => {
    const done = () => {
      for (const e of ['drain', 'close', 'error']) to.off(e, done)
      resolve()
    }
    for (const e of ['drain', 'close', 'error']) to.once(e, done)
  })
}

async function pump(
  from: Readable,
  direct: () => boolean,
  onLine: (line: Buffer) => Promise<void>,
  pass: (data: Buffer) => Promise<void>,
): Promise<void> {
  let held: Buffer[] = []
  for await (const chunk of from) {
    let data: Buffer = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer)
    while (data.length && !direct()) {
      const end = data.indexOf(NEWLINE) + 1 || data.length
      const whole = data[end - 1] === NEWLINE
      held.push(data.subarray(0, end))
      data = data.subarray(end)
      if (!whole) continue
      const line = Buffer.concat(held)
      held = []
      await onLine(line)
    }
    if (!direct()) continue
    const rest = Buffer.concat([...held, data])
    held = []
    if (rest.length) await pass(rest)
  }
  if (held.length) await (direct() ? pass : onLine)(Buffer.concat(held))
}

interface Backend {
  proc: AcpBackendProcess
  exited: Promise<number>
  replay?: { sent: Handshake; done: (failed: boolean) => void }
}

interface Handshake {
  id: string
  line: Buffer
  answered: boolean
}

/**
 * ADR-0166: relays Orca's ACP connection to `agy acp`, restarting it under another Account until a session is accepted.
 * Lines go through unchanged; only a request's method, id, `sessionId` and `cwd` are read, and none is kept or logged
 * except the handshake lines, which are sent again after a restart.
 */
export async function runAgyChatRelay<L extends RelayLaunch>(opts: AgyChatRelayOpts<L>): Promise<number> {
  const { clientIn, clientOut, io, graceMs = END_GRACE_MS } = opts
  const handshake: Handshake[] = []
  const queued: Buffer[] = []
  let waiting: { id: string; request: SessionRequest } | null = null
  let settled = false
  let stopping = false
  let launch = opts.first
  let finish!: (code: number) => void
  const finished = new Promise<number>((resolve) => {
    finish = resolve
  })

  const end = async (b: Backend, sig: NodeJS.Signals = 'SIGTERM'): Promise<number> => {
    b.proc.kill(sig)
    const force = setTimeout(() => b.proc.kill('SIGKILL'), graceMs)
    const code = await b.exited
    clearTimeout(force)
    return code
  }
  const stop = (code?: number, sig?: NodeJS.Signals): void => {
    if (stopping) return
    stopping = true
    void end(backend, sig).then((left) => finish(code ?? left))
  }
  const fail = (message: string): void => {
    if (!stopping) io.err(message)
    stop(1)
  }

  // WHY: one line at a time, so a session request held back for another keeps its place before what Orca sends later.
  let turn: Promise<void> = Promise.resolve()
  const inTurn = (work: () => Promise<void>): Promise<void> => {
    turn = turn.then(work).catch((err: unknown) => {
      fail(`sideby: ${err instanceof Error ? err.message : String(err)}`)
    })
    return turn
  }

  const onBackendLine = async (from: Backend, line: Buffer): Promise<void> => {
    if (from !== backend || stopping) return
    const frame = parseFrame(line)
    const answers = frame && frame.id !== undefined && frame.method === undefined
    const id = answers ? JSON.stringify(frame.id) : null
    if (from.replay) {
      const { sent, done } = from.replay
      if (id !== sent.id) return
      const known = sent.answered
      sent.answered = true
      if (!known) await send(clientOut, line)
      return done(false)
    }
    const hello = handshake.find((h) => h.id === id)
    if (hello) hello.answered = true
    if (waiting && id === waiting.id) {
      const { request } = waiting
      if (frame?.error === undefined) {
        const kept = await opts.settled(launch, request)
        if (!kept.ok) return fail(kept.error)
        settled = true
      }
      waiting = null
      void inTurn(async () => {
        while (queued.length && !waiting) await onClientLine(queued.shift()!)
      })
    }
    await send(clientOut, line)
  }

  const start = (l: L): Backend => {
    const proc = opts.spawnBackend(opts.realAgy, l.args, l.env)
    let left!: (code: number) => void
    const b: Backend = {
      proc,
      exited: new Promise((resolve) => {
        left = resolve
      }),
    }
    proc.stdin.on('error', () => {})
    proc.stderr?.on('data', (chunk: Buffer | string) => {
      const text = String(chunk).replace(/\n$/, '')
      if (text && b === backend) io.err(text)
    })
    // WHY: a process that was replaced may still have output to drain, and Orca must not see any of it.
    const read = pump(
      proc.stdout,
      () => settled && b === backend,
      (line) => onBackendLine(b, line),
      (data) => (b === backend ? send(clientOut, data) : Promise.resolve()),
    ).catch(() => {})
    proc.onExit((code, signal) => {
      left(signal ? (signal === 'SIGINT' ? 130 : 143) : (code ?? 1))
    })
    void b.exited.then(async (code) => {
      b.replay?.done(true)
      if (b !== backend) return
      let timer: NodeJS.Timeout | undefined
      await Promise.race([read, new Promise((r) => (timer = setTimeout(r, graceMs)))])
      clearTimeout(timer)
      if (b === backend && !stopping) finish(code)
    })
    return b
  }

  let backend: Backend = start(launch)

  /** WHY: the old process ends first, because `agy:main`'s two launches share the Chat's slot folder. */
  const restart = async (next: L): Promise<string | null> => {
    const old = backend
    backend = { ...old }
    old.proc.stdin.end()
    await end(old)
    if (stopping) return null
    launch = next
    const fresh = start(next)
    backend = fresh
    for (const sent of handshake) {
      let timer: NodeJS.Timeout | undefined
      const failed = await new Promise<boolean>((resolve) => {
        fresh.replay = { sent, done: resolve }
        timer = setTimeout(() => resolve(true), REPLAY_MS)
        void send(fresh.proc.stdin, sent.line)
      })
      clearTimeout(timer)
      if (failed) return `sideby: agy did not start for ${next.key}; send your message again.`
    }
    delete fresh.replay
    return null
  }

  const onClientLine = async (line: Buffer): Promise<void> => {
    if (stopping) return
    const frame = settled ? null : parseFrame(line)
    const request = frame && sessionRequest(frame)
    if (request && waiting) return void queued.push(line)
    if (frame && request) {
      const chosen = await opts.choose(request, launch)
      if (stopping) return
      if (!chosen.ok) return fail(chosen.error)
      if (chosen.launch.key !== launch.key) {
        const problem = await restart(chosen.launch)
        if (problem) return fail(problem)
      }
      waiting = { id: JSON.stringify(frame.id), request }
    } else if (frame && typeof frame.method === 'string' && HANDSHAKE.has(frame.method)) {
      handshake.push({ id: JSON.stringify(frame.id), line, answered: false })
    }
    if (!stopping) await send(backend.proc.stdin, line)
  }

  const onSigint = () => stop(undefined, 'SIGINT')
  const onSigterm = () => stop(undefined, 'SIGTERM')
  process.on('SIGINT', onSigint)
  process.on('SIGTERM', onSigterm)
  // WHY: Orca can close its end after a write went through; without a listener that ends sideby and orphans agy.
  clientOut.on('error', () => stop(1))
  let eof: NodeJS.Timeout | undefined
  void pump(
    clientIn,
    () => settled,
    (line) => inTurn(() => onClientLine(line)),
    (data) => inTurn(() => send(backend.proc.stdin, data)),
  )
    .catch(() => {})
    .finally(() => {
      backend.proc.stdin.end()
      if (!stopping) eof = setTimeout(() => stop(), opts.eofMs ?? EOF_MS)
    })
  try {
    return await finished
  } finally {
    stopping = true
    clearTimeout(eof)
    process.off('SIGINT', onSigint)
    process.off('SIGTERM', onSigterm)
    clientIn.destroy()
  }
}
