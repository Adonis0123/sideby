// When a sign-in that sideby started last finished (exit 0) for an Account (ADR-0071): one small file per Account in
// sideby's state directory, holding only that time. It never says the login works; it lets the Panel say "Sign-in
// finished, waiting for confirmation" until a successful turn or Quota answer clears the Expired Login.
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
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

/** ADR-0158: when a session sideby started was told that this Account's sign-in is gone. Only that time is kept. */
export function loginLostFile(stateDir: string, family: string, name: string): string {
  return join(stateDir, 'login-lost', family, `${name}.json`)
}

export async function readLoginLost(file: string): Promise<string | undefined> {
  const v = await readFile(file, 'utf8')
    .then((t) => (JSON.parse(t) as { at?: unknown } | null)?.at)
    .catch(() => undefined)
  return typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : undefined
}

/**
 * Written at once, before the caller goes on: Orca starts a Chat again a moment after the Host said it has no sign-in, and
 * that start must find it (ADR-0158). An older time never replaces a newer one, and nothing is written through a link.
 */
export function writeLoginLost(stateDir: string, family: string, name: string, at: Date): void {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 })
  let dir = stateDir
  for (const part of ['login-lost', family]) {
    dir = join(dir, part)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (!lstatSync(dir).isDirectory()) throw new UnsafeFolderError(dir)
  }
  const file = join(dir, `${name}.json`)
  try {
    if (Date.parse(JSON.parse(readFileSync(file, 'utf8')).at) >= at.getTime()) return
  } catch {
    // none yet
  }
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, `${JSON.stringify({ at: at.toISOString() })}\n`, { mode: 0o600 })
  renameSync(temp, file)
}
