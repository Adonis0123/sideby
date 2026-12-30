import { spawn } from 'node:child_process'
import { userInfo } from 'node:os'
import { delimiter, isAbsolute } from 'node:path'
import type { Env } from '../types.ts'

const BEGIN = '__SIDEBY_PATH_BEGIN__'
const END = '__SIDEBY_PATH_END__'
export const LOGIN_PATH_TIMEOUT_MS = 5000

export interface LoginPathOptions {
  shell?: string
  timeoutMs?: number
}

export interface LoginPathResult {
  path: string
  source: 'login-shell' | 'fallback'
  reason?: string
}

export function mergePaths(...lists: (string | undefined)[]): string {
  const seen = new Set<string>()
  for (const list of lists)
    for (const dir of (list ?? '').split(delimiter))
      if (dir && isAbsolute(dir) && !seen.has(dir)) seen.add(dir)
  return [...seen].join(delimiter)
}

export function parseMarkedPath(stdout: string): string | undefined {
  const end = stdout.lastIndexOf(END)
  if (end === -1) return undefined
  const begin = stdout.lastIndexOf(BEGIN, end)
  if (begin === -1) return undefined
  const value = stdout.slice(begin + BEGIN.length, end).trim()
  if (!value || /[\r\n]/.test(value)) return undefined
  const dirs = value.split(delimiter).filter((d) => d && isAbsolute(d))
  return dirs.length ? dirs.join(delimiter) : undefined
}

function defaultShell(env: Env): string {
  if (env.SHELL && isAbsolute(env.SHELL)) return env.SHELL
  try {
    const s = userInfo().shell
    if (s && isAbsolute(s)) return s
  } catch {}
  return '/bin/sh'
}

export function loginShellPath(env: Env, opts: LoginPathOptions = {}): Promise<LoginPathResult> {
  const current = env.PATH ?? ''
  const shell = opts.shell ?? defaultShell(env)
  const timeoutMs = opts.timeoutMs ?? LOGIN_PATH_TIMEOUT_MS
  // WHY: `printenv`, because $PATH is a list in fish.
  const script = `echo ${BEGIN}; printenv PATH; echo ${END}`
  return new Promise((resolve) => {
    let done = false
    let out = ''
    const finish = (reason?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      const found = parseMarkedPath(out)
      if (found) resolve({ path: mergePaths(found, current), source: 'login-shell' })
      else resolve({ path: current, source: 'fallback', reason: reason ?? 'no PATH in the shell output' })
    }
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(shell, ['-ilc', script], {
        env: env as NodeJS.ProcessEnv,
        stdio: ['ignore', 'pipe', 'ignore'],
        // WHY: its own process group, so a timeout also stops whatever the rc files started.
        detached: true,
      })
    } catch (err) {
      resolve({ path: current, source: 'fallback', reason: err instanceof Error ? err.message : String(err) })
      return
    }
    const timer = setTimeout(() => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL')
      } catch {}
      finish(`${shell} did not answer within ${timeoutMs} ms`)
    }, timeoutMs)
    child.stdout?.on('data', (d: Buffer) => {
      if (out.length < 1_000_000) out += d
    })
    child.once('error', (err) => finish(err.message))
    child.once('close', () => finish())
  })
}
