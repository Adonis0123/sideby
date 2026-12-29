// WHY: ADR-0150, ADR-0163: the one Host process that answers a side question: its lines, its input and its end.
import { spawn } from 'node:child_process'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Env } from '../types.ts'
import { SideRunProcesses } from './sidechat-end.ts'

const KILL_GRACE_MS = 3_000
/** ADR-0163: how long a run may take to end by itself: after it was asked to stop, and after its answer. */
const STOP_MS = 2_000
const LEAVE_MS = 3_000
const GUARD_MS = 10_000

export interface HostRun {
  bin: string
  args: readonly string[]
  env: Env
  cwd: string
  input?: string
  /** ADR-0163: a run with tools: it is spoken to through `HostTalk`, not `input`, and ends with everything it started. */
  tools?: {
    /** WHY: also in its environment (`SIDE_RUN_ENV`): how what it started is recognised. */
    mark: string
    interrupt: string
  }
}

/** ADR-0163: how a run with tools is spoken to. */
export interface HostTalk {
  send(line: string): void
  /** ADR-0163: the answer is there: the Host may go, and with it what it left running. */
  close(): void
}

export type HostSpawn = (
  run: HostRun,
  on: { line: (line: string) => void; signal: AbortSignal; open?: (talk: HostTalk) => void },
) => Promise<{ code: number | null; stderr: string; missing?: boolean; cut?: boolean }>

const GUARD = fileURLToPath(
  new URL(`./sidechat-guard${extname(fileURLToPath(import.meta.url))}`, import.meta.url),
)

/** ADR-0163: `ready` is false when it could not start; `gone` is called when it ends before `done`. */
function startGuard(root: number, mark: string, gone: () => void): { ready: Promise<boolean>; done(): void } {
  const { PATH, HOME } = process.env
  const child = spawn(process.execPath, [GUARD, String(root), mark], {
    env: { PATH, HOME } as unknown as NodeJS.ProcessEnv,
    stdio: ['pipe', 'pipe', 'ignore'],
    detached: true,
  })
  let over = false
  const ready = new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), GUARD_MS)
    const say = (ok: boolean) => {
      clearTimeout(timer)
      resolve(ok)
    }
    child.stdout.once('data', () => say(true))
    child.once('error', () => say(false))
    child.once('exit', () => {
      say(false)
      if (!over) gone()
    })
  })
  child.stdin.on('error', () => {})
  return {
    ready,
    done() {
      over = true
      child.stdin.end('done\n')
    },
  }
}

/** ADR-0150: `maxLine`: a longer line is not kept, and the answer is then cut. */
export const spawnHost =
  (maxLine: number): HostSpawn =>
  (run, on) =>
    new Promise((resolve) => {
      if (on.signal.aborted) return resolve({ code: null, stderr: '' })
      const child = spawn(run.bin, [...run.args], {
        cwd: run.cwd,
        env: run.env as NodeJS.ProcessEnv,
        stdio: [run.input === undefined && !run.tools ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        detached: true,
      })
      const { tools } = run
      // WHY: ADR-0163: a picture a tool read comes back in one line.
      const most = tools ? maxLine * 20 : maxLine
      let buf = ''
      let stderr = ''
      let missing = false
      let cut = false
      let killer: NodeJS.Timeout | undefined
      const kill = (sig: NodeJS.Signals) => {
        try {
          if (child.pid) process.kill(-child.pid, sig)
        } catch {
          child.kill(sig)
        }
      }
      const letGo = () => {
        child.stdout?.destroy()
        child.stderr?.destroy()
      }
      const mine = tools && child.pid ? new SideRunProcesses(child.pid, tools.mark) : undefined
      const endAll = () => void mine!.end(KILL_GRACE_MS).finally(letGo)
      const stop = () => {
        // WHY: ADR-0163: one that may do more than it should gets no time to go on.
        if (mine && on.signal.reason === 'broke') return endAll()
        if (mine) {
          child.stdin!.end(`${tools!.interrupt}\n`)
          clearTimeout(killer)
          killer = setTimeout(endAll, STOP_MS)
          return
        }
        kill('SIGTERM')
        killer = setTimeout(() => {
          kill('SIGKILL')
          letGo()
        }, KILL_GRACE_MS)
      }
      on.signal.addEventListener('abort', stop, { once: true })
      child.stdout!.setEncoding('utf8').on('data', (d: string) => {
        buf += d
        const lines = buf.split('\n')
        buf = lines.pop()!
        for (const l of lines) on.line(l)
        if (buf.length > most) {
          buf = ''
          cut = true
        }
      })
      child.stderr!.setEncoding('utf8').on('data', (d: string) => {
        stderr = (stderr + d).slice(-8_000)
      })
      child.on('error', (err: NodeJS.ErrnoException) => {
        missing = err.code === 'ENOENT'
        if (child.pid === undefined) done(null)
      })
      child.stdin?.on('error', () => {})
      const guard = mine && startGuard(child.pid!, tools!.mark, endAll)
      if (!guard) child.stdin?.end(run.input)
      else
        void guard.ready.then((ok) => {
          if (on.signal.aborted || ended) return
          if (!ok) {
            stderr = 'sideby could not make sure that what this run starts ends with it'
            return endAll()
          }
          void mine!.look()
          on.open?.({
            send: (line) => void (child.stdin!.writable && child.stdin!.write(`${line}\n`)),
            close() {
              // WHY: looked at while the Host still holds what it started.
              void mine!.look()
              child.stdin!.end()
              // WHY: a command left in the background keeps Claude Code from leaving by itself.
              killer ??= setTimeout(endAll, LEAVE_MS)
            },
          })
        })
      let ended = false
      const done = async (code: number | null) => {
        if (ended) return
        ended = true
        clearTimeout(killer)
        on.signal.removeEventListener('abort', stop)
        if (buf.trim()) on.line(buf)
        // WHY: what left the Host's tree lives on after it, and nothing of a run goes on after its answer.
        await mine?.end(KILL_GRACE_MS)
        guard?.done()
        resolve({ code, stderr, ...(missing ? { missing } : {}), ...(cut ? { cut } : {}) })
      }
      child.on('close', (code) => void done(code))
    })
