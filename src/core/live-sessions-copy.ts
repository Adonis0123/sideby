import { spawn } from 'node:child_process'
import { basename } from 'node:path'
import type { Env } from '../types.ts'
import { which } from './launch.ts'

const UTF8_LOCALE = /utf-?8/i

/** WHY: macOS `pbcopy` falls back to MacRoman under GUI/launchd environments lacking a UTF-8 locale, garbling non-ASCII text. */
export function clipboardEnv(bin: string, env: Env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env }
  if (basename(bin) !== 'pbcopy') return out
  const effective = out.LC_ALL || out.LC_CTYPE || out.LANG || ''
  if (UTF8_LOCALE.test(effective)) return out
  if (out.LC_ALL && !UTF8_LOCALE.test(out.LC_ALL)) out.LC_ALL = 'en_US.UTF-8'
  out.LC_CTYPE = 'UTF-8'
  if (!out.LANG || !UTF8_LOCALE.test(out.LANG)) out.LANG = 'en_US.UTF-8'
  return out
}

export function clipboardPrograms(platform: NodeJS.Platform, env: Env): [string, string[]][] {
  if (platform === 'darwin') return [['pbcopy', []]]
  const wayland: [string, string[]] = ['wl-copy', []]
  const x11: [string, string[]] = ['xclip', ['-selection', 'clipboard']]
  return env.WAYLAND_DISPLAY ? [wayland, x11] : [x11, wayland]
}

export async function copyToClipboard(
  text: string,
  env: Env,
  platform: NodeJS.Platform = process.platform,
  timeoutMs = 3000,
): Promise<string | null> {
  for (const [name, args] of clipboardPrograms(platform, env)) {
    const bin = await which(name, env)
    if (!bin) continue
    if (await writeTo(bin, args, text, env, timeoutMs)) return name
  }
  return null
}

function writeTo(bin: string, args: string[], text: string, env: Env, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false
    const child = spawn(bin, args, {
      stdio: ['pipe', 'ignore', 'ignore'],
      env: clipboardEnv(bin, env),
    })
    const finish = (ok: boolean) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (!ok && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      resolve(ok)
    }
    const timer = setTimeout(() => finish(false), timeoutMs)
    child.once('error', () => finish(false))
    child.stdin.once('error', () => finish(false))
    child.once('exit', (code) => finish(code === 0))
    child.stdin.end(text)
  })
}
