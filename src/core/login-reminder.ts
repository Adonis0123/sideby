// One desktop notification when an Account needs a new sign-in (ADR-0158). It may fail without a word (the system can
// hold notifications back), so the Panel, the Menu Bar Item and `sideby list` stay the places that always say it.
import { spawn } from 'node:child_process'
import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Env } from '../types.ts'
import { ownedFolder } from './fs-safe.ts'

const TEXT = {
  en: (ref: string) => ({
    title: `${ref} needs you to sign in again`,
    body: `Its sign-in expired. Use “Sign in again” in sideby, or run: sideby login ${ref}`,
  }),
  zh: (ref: string) => ({
    title: `${ref} 需要重新登录`,
    body: `登录已过期。在 sideby 里点「重新登录」，或在终端运行：sideby login ${ref}`,
  }),
}

/** ADR-0158: the command that shows a notification here, the text as arguments of its own; null where there is none. */
export function notifyCommand(
  platform: NodeJS.Platform,
  title: string,
  body: string,
): { file: string; args: string[] } | null {
  if (platform === 'darwin')
    return {
      file: '/usr/bin/osascript',
      args: [
        ...[
          'on run argv',
          'display notification (item 1 of argv) with title (item 2 of argv)',
          'end run',
        ].flatMap((l) => ['-e', l]),
        '--',
        body,
        title,
      ],
    }
  return platform === 'linux' ? { file: 'notify-send', args: ['--', title, body] } : null
}

/** ADR-0158: resolves false when nothing could be started, such as a missing program. */
export type Notify = (title: string, body: string) => boolean | Promise<boolean>

const systemNotify: Notify = (title, body) => {
  const c = notifyCommand(process.platform, title, body)
  if (!c) return true
  return new Promise((resolve) => {
    const child = spawn(c.file, c.args, { detached: true, stdio: 'ignore' })
    child.once('error', () => resolve(false))
    child.once('spawn', () => resolve(true))
    child.unref()
  })
}

const RETRY_MS = 60 * 60_000

/**
 * ADR-0158: reminds once for each time the sign-in ended. `workedAt` is when it last worked, which stays the same until it works
 * again, so it names this one ending; whoever creates the file first shows the notification. A reader that knows only an
 * older time finds the newer file and stays quiet. Where no notification could be started, one more is tried an hour on.
 */
export async function remindLogin(o: {
  env: Env
  stateDir: string
  ref: string
  lang?: 'en' | 'zh'
  workedAt?: string
  notify?: Notify
  now?: number
}): Promise<boolean> {
  if (o.env.CI || o.env.SIDEBY_NO_LOGIN_REMINDER) return false
  const dir = (await ownedFolder(o.stateDir, ['login-reminded'], { create: true }))!
  const prefix = `${o.ref.replace(/[^A-Za-z0-9._-]/g, '-')}@`
  const stamp = Date.parse(o.workedAt ?? '') || 0
  const now = o.now ?? Date.now()
  const mine = join(dir, `${prefix}${stamp}`)
  const others = (await readdir(dir)).filter(
    (f) => f.startsWith(prefix) && /^\d+$/.test(f.slice(prefix.length)),
  )
  if (others.some((f) => Number(f.slice(prefix.length)) > stamp)) return false
  const failed = await readFile(mine, 'utf8').catch(() => '')
  if (failed && now - Number(failed) >= RETRY_MS) await rm(mine, { force: true })
  try {
    await writeFile(mine, '', { flag: 'wx', mode: 0o600 })
  } catch {
    return false
  }
  for (const f of others) if (Number(f.slice(prefix.length)) < stamp) await rm(join(dir, f), { force: true })
  const text = TEXT[o.lang ?? 'en'](o.ref)
  const shown = await (o.notify ?? systemNotify)(text.title, text.body)
  if (!shown) await writeFile(mine, String(now))
  return shown
}
