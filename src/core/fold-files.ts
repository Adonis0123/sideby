// ADR-0081, ADR-0144: how sideby puts an Account's own files into the Main Account. One rule for the memory fold
// (`claude-memory.ts`) and for `sideby merge` (`merge-fold.ts`): a name is given by a hard link, which fails when the
// name is taken, so nothing is ever written over another file; no link is followed on either side; nothing is deleted.

import { createHash } from 'node:crypto'
import type { Stats } from 'node:fs'
import { link, lstat, unlink } from 'node:fs/promises'
import { extname } from 'node:path'
import { lstatOrNull, openRegularFile } from './fs-safe.ts'

/** ADR-0081: the entry at `p` is a real folder (not a link), missing (`null`), or something else (`false`). */
export async function realFolder(p: string): Promise<boolean | null> {
  const st = await lstatOrNull(p)
  if (!st) return null
  return st.isDirectory() && !st.isSymbolicLink()
}

/** ADR-0081: `name` with `.<account>` before its extension, then `-2`, `-3`… (`notes.md` → `notes.work.md`). */
export function altName(name: string, account: string, n: number): string {
  const ext = extname(name)
  const stem = ext ? name.slice(0, -ext.length) : name
  return `${stem}.${account}${n > 1 ? `-${n}` : ''}${ext}`
}

/**
 * ADR-0081: moves a plain file to `to` without ever replacing one there: a hard link (which fails when the name is
 * taken), then the old name removed. `taken` when `to` exists, `error` when the move cannot be made at all.
 */
export async function moveNoClobber(from: string, to: string): Promise<'moved' | 'taken' | 'error'> {
  try {
    await link(from, to)
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EEXIST' ? 'taken' : 'error'
  }
  // WHY: should removing the old name fail, both names point at the same file: trashing the stage leaves `to` intact.
  await unlink(from).catch(() => {})
  return 'moved'
}

/**
 * ADR-0144: the SHA-256 of a regular file of any size (of its first `limit` bytes when given), opened without
 * following a link; null when that fails or the file is shorter than `limit`.
 */
export async function streamHash(p: string, limit?: number): Promise<string | null> {
  const opened = await openRegularFile(p)
  if (!opened.ok) return null
  const hash = createHash('sha256')
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024)
    for (let at = 0; limit === undefined || at < limit; ) {
      const want = limit === undefined ? buf.length : Math.min(buf.length, limit - at)
      const { bytesRead } = await opened.handle.read(buf, 0, want, at)
      if (!bytesRead) {
        if (limit !== undefined) return null
        break
      }
      hash.update(buf.subarray(0, bytesRead))
      at += bytesRead
    }
    return hash.digest('hex')
  } catch {
    return null
  } finally {
    await opened.handle.close().catch(() => {})
  }
}

/** ADR-0144: what is at `p`, or null when nothing is there; any other failure throws, so it is never taken for "gone". */
export async function entryAt(p: string): Promise<Stats | null> {
  try {
    return await lstat(p)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

/** ADR-0144: `realFolder` that throws where it cannot look. */
export async function folderAt(p: string): Promise<boolean | null> {
  const st = await entryAt(p)
  if (!st) return null
  return st.isDirectory()
}

/** ADR-0144: what a file system's own tools leave in a folder; it is never merged and never stops a merge. */
export const isMetadata = (name: string): boolean => name === '.DS_Store'

/** ADR-0144: changes whenever a file is written, replaced or renamed over. */
export const fileMark = (st: Stats): string => `${st.dev}:${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`

export const sameFile = (a: { dev: number; ino: number }, b: { dev: number; ino: number }): boolean =>
  a.dev === b.dev && a.ino === b.ino
