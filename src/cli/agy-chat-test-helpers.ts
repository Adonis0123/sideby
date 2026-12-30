// ADR-0166: Orca's side of a Chat for tests: `runAgyShim` with a fake `agy acp` and the requests Orca sends one after another.
import { PassThrough } from 'node:stream'
import type { Env } from '../types.ts'
import { type AgyShimDeps, runAgyShim } from './agy-shim.ts'

export interface FakeRequest {
  method: string
  params?: object
}
type Answer = { result?: object; error?: object }

export interface FakeChatDeps extends AgyShimDeps {
  requests?: readonly FakeRequest[]
  answer?: (req: FakeRequest, env: Env) => Answer
  onClientLine?: (line: string) => void
}

/** WHY: the unbound path spawns through `spawnHost` too, so a test sees every start. */
export async function runOrcaChat(
  rawArgs: readonly string[],
  io: { err: (s: string) => void },
  deps: FakeChatDeps = {},
): Promise<number> {
  if (deps.acpProxy) return runAgyShim(rawArgs, io, deps)
  const {
    requests = [{ method: 'session/new', params: { cwd: '/tmp' } }],
    answer,
    onClientLine,
    ...rest
  } = deps
  const clientIn = new PassThrough()
  const clientOut = new PassThrough()
  const queue: FakeRequest[] = [{ method: 'initialize', params: {} }, ...requests]
  let id = 0
  const next = () => {
    const req = queue.shift()
    if (!req) return void clientIn.end()
    clientIn.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++id, ...req })}\n`)
  }
  onLines(clientOut, (line) => {
    onClientLine?.(line)
    if (JSON.parse(line).id === id) next()
  })
  const done = runAgyShim(rawArgs, io, {
    ...rest,
    acpProxy: {
      clientIn,
      clientOut,
      spawnBackend: (bin, args, env) => {
        void deps.spawnHost?.(bin, args, env)
        const stdin = new PassThrough()
        const stdout = new PassThrough()
        let exit: (code: number | null, signal: NodeJS.Signals | null) => void = () => {}
        let gone = false
        const leave = (signal: NodeJS.Signals | null) => {
          if (gone) return
          gone = true
          stdout.end()
          setImmediate(() => exit(signal ? null : 0, signal))
        }
        onLines(stdin, (line) => {
          const req = JSON.parse(line) as FakeRequest & { id: number }
          const res = answer?.(req, env) ?? { result: { sessionId: 'conv-new' } }
          stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: req.id, ...res })}\n`)
        })
        stdin.once('end', () => leave(null))
        return { stdin, stdout, kill: (sig) => leave(sig ?? 'SIGTERM'), onExit: (cb) => (exit = cb) }
      },
    },
  })
  next()
  return done
}

function onLines(stream: PassThrough, onLine: (line: string) => void): void {
  let held = ''
  stream.on('data', (chunk: Buffer) => {
    const lines = (held + chunk.toString('utf8')).split('\n')
    held = lines.pop() ?? ''
    for (const line of lines) if (line.trim()) onLine(line)
  })
}
