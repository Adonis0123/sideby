import type { Stats } from 'node:fs'
import { lstat, realpath, rename } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import type { Env } from '../types.ts'
import { ownedFolder } from './fs-safe.ts'

export type TrashResult = { ok: true; to: string } | { ok: false; why: string }

export type Trash = (path: string) => Promise<TrashResult>

export function systemTrash(
  env: Env,
  stateDir: string,
  now: () => Date,
  folder: readonly string[] = ['trash'],
): Trash {
  return async (path) => {
    const own = await Promise.all([
      realpath(env.HOME ?? '').catch(() => ''),
      realpath(userHome()).catch(() => ''),
    ])
    if (own[0] && own[0] === own[1]) {
      const { which } = await import('./launch.ts')
      const bin = await which('trash', env)
      if (bin) {
        const { execFile } = await import('node:child_process')
        const run = () =>
          new Promise<boolean>((resolve) =>
            execFile(bin, [path], { env: env as NodeJS.ProcessEnv, timeout: 30_000 }, (err) => resolve(!err)),
          )
        const moved = await movedBy(path, run)
        if (moved) return moved
      }
    }
    return keepInState(path, stateDir, now(), folder)
  }
}

/**
 * ADR-0144: what came of the system's own trash command (`run`) for `path`, or null when the very same thing is still
 * there and can be moved another way. A command that moved it and then failed, or ran out of time, did move it.
 */
export async function movedBy(
  path: string,
  run: () => Promise<boolean>,
  look: (p: string) => Promise<Stats> = lstat,
): Promise<TrashResult | null> {
  const at = () =>
    look(path).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null
      throw err
    })
  try {
    const was = await at()
    const ok = await run()
    // WHY: something else may be made under this name while the command runs; only what was asked for may be moved.
    const now = await at()
    if (was && now && now.dev === was.dev && now.ino === was.ino) return null
    return was || ok ? { ok: true, to: 'the trash' } : null
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? 'error'
    return {
      ok: false,
      why: `sideby cannot tell whether ${path} was moved (${code}); look for it in the trash`,
    }
  }
}

function userHome(): string {
  try {
    return userInfo().homedir
  } catch {
    return ''
  }
}

export async function keepInState(
  path: string,
  stateDir: string,
  at: Date,
  folder: readonly string[] = ['trash'],
): Promise<TrashResult> {
  try {
    const dir = await ownedFolder(stateDir, folder, { create: true, private: true })
    if (!dir) return { ok: false, why: "sideby's state folder cannot be used" }
    const stamp = at.toISOString().replace(/[:.]/g, '-')
    const parts = path.split(/[\\/]+/).filter(Boolean)
    const label = parts
      .slice(-4)
      .join('_')
      .replace(/[^A-Za-z0-9._-]/g, '-')
    const to = join(dir, `${stamp}-${label}`)
    await rename(path, to)
    return { ok: true, to }
  } catch (err) {
    return {
      ok: false,
      why: `${path} could not be moved (${(err as NodeJS.ErrnoException).code ?? 'error'})`,
    }
  }
}
