// When a sign-in that sideby started last finished (exit 0) for an Account (ADR-0071): one small file per Account in
// sideby's state directory, holding only that time. It never says the login works; it lets the Panel say "Sign-in
// finished, waiting for confirmation" until a successful turn or Quota answer clears the Expired Login.
import { lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { UnsafeFolderError, writeFileAtomic } from './fs-safe.ts'

export function loginMarkFile(stateDir: string, family: string, name: string): string {
  return join(stateDir, 'login', family, `${name}.json`)
}

export async function readLoginMark(file: string): Promise<string | undefined> {
  try {
    const v = (JSON.parse(await readFile(file, 'utf8')) as { signedInAt?: unknown } | null)?.signedInAt
    return typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : undefined
  } catch {
    return undefined
  }
}

export async function writeLoginMark(file: string, at: Date): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  await writeFileAtomic(file, `${JSON.stringify({ signedInAt: at.toISOString() })}\n`, 0o600)
}

const lostTimes = (names: readonly string[], name: string): number[] =>
  names
    .filter((f) => f.startsWith(`${name}@`) && /^\d+$/.test(f.slice(name.length + 1)))
    .map((f) => Number(f.slice(name.length + 1)))
    .filter((t) => t <= 8.64e15)

/** ADR-0158: when a session sideby started was last told that this Account's sign-in is gone. */
export async function readLoginLost(
  stateDir: string,
  family: string,
  name: string,
): Promise<string | undefined> {
  const times = lostTimes(await readdir(join(stateDir, 'login-lost', family)).catch(() => []), name)
  return times.length ? new Date(Math.max(...times)).toISOString() : undefined
}

/**
 * ADR-0158: written at once, before the caller goes on: Orca starts a Chat again a moment after the Host said it has no
 * sign-in, and that start must find it. The time is the file's name and the newest one counts, so writers never undo each
 * other; an exclusive create never follows a link.
 */
export function writeLoginLost(stateDir: string, family: string, name: string, at: Date): void {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 })
  let dir = stateDir
  for (const part of ['login-lost', family]) {
    dir = join(dir, part)
    if (!lstatSync(dir, { throwIfNoEntry: false })) mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (!lstatSync(dir).isDirectory()) throw new UnsafeFolderError(dir)
  }
  try {
    writeFileSync(join(dir, `${name}@${at.getTime()}`), '', { flag: 'wx', mode: 0o600 })
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
  }
  const times = lostTimes(readdirSync(dir), name)
  const newest = Math.max(...times)
  for (const t of times) if (t < newest) rmSync(join(dir, `${name}@${t}`), { force: true })
}
