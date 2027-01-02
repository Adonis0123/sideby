// One desktop notification when an Account needs a new sign-in (ADR-0158). It may fail without a word (the system can
// hold notifications back), so the Panel, the Menu Bar Item and `sideby list` stay the places that always say it.
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Env } from '../types.ts'
import { ownedFolder, writeFileAtomic } from './fs-safe.ts'
import { takeFileLock } from './lock.ts'

const TEXT = {
  en: (ref: string) => ({
    title: `${ref} needs you to sign in again`,
    body: `Its sign-in expired. Use “Sign in again” in sideby, or run: sideby login ${ref}`,
    click: `Its sign-in expired. Click here to sign in again in sideby, or run: sideby login ${ref}`,
  }),
  zh: (ref: string) => ({
    title: `${ref} 需要重新登录`,
    body: `登录已过期。在 sideby 里点「重新登录」，或在终端运行：sideby login ${ref}`,
    click: `登录已过期。点这里打开 sideby 重新登录，或在终端运行：sideby login ${ref}`,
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

/** ADR-0176: on macOS a click on sideby's own notification opens the Panel, one from `osascript` opens Script Editor. */
async function fromApp(o: { env: Env; stateDir: string }, title: string, body: string): Promise<boolean> {
  if (process.platform !== 'darwin') return false
  const { notifyFromApp } = await import('../desktop/notifier.ts')
  return notifyFromApp({ env: o.env, stateDir: o.stateDir, title, body })
}

const RETRY_MS = 60 * 60_000

/** ADR-0158: `workedAt`: which ending was told; `at`: when; `failed`: no notification could be started then. */
interface Told {
  workedAt: number
  at: number
  failed?: true
}

/**
 * ADR-0158: reminds once for each time the sign-in ended. `workedAt` is when it last worked, which stays the same until it
 * works again, so it names this one ending. Processes may know different times for the same ending, so nothing is said
 * within an hour of the last notification, and an older time stays quiet. One that could not be started is tried again
 * after that hour.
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
  const file = join(dir, `${o.ref.replace(/[^A-Za-z0-9._-]/g, '-')}.json`)
  // WHY: whoever holds the lock is reminding right now, so there is nothing to wait for.
  const release = await takeFileLock(`${file}.lock`, { staleMs: 30_000, beatMs: 5000 })
  if (!release) return false
  try {
    const now = o.now ?? Date.now()
    const workedAt = Date.parse(o.workedAt ?? '') || 0
    const told = await readFile(file, 'utf8')
      .then((t) => JSON.parse(t) as Told)
      .catch(() => null)
    if (told && (now - told.at < RETRY_MS || (!told.failed && workedAt <= told.workedAt))) return false
    const text = TEXT[o.lang ?? 'en'](o.ref)
    const shown = o.notify
      ? await o.notify(text.title, text.body)
      : (await fromApp(o, text.title, text.click)) || (await systemNotify(text.title, text.body))
    const next: Told = { workedAt, at: now, ...(shown ? {} : { failed: true }) }
    await writeFileAtomic(file, `${JSON.stringify(next)}\n`, 0o600)
    return shown
  } finally {
    await release()
  }
}
