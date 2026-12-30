import { createHash, randomBytes } from 'node:crypto'
import { constants, type Stats } from 'node:fs'
import {
  chmod,
  cp,
  type FileHandle,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  stat,
} from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export async function lstatOrNull(p: string): Promise<Stats | null> {
  try {
    return await lstat(p)
  } catch {
    return null
  }
}

export async function statOrNull(p: string): Promise<Stats | null> {
  try {
    return await stat(p)
  } catch {
    return null
  }
}

export async function realpathOrNull(p: string): Promise<string | null> {
  try {
    return await realpath(p)
  } catch {
    return null
  }
}

/** True when `link` is a symlink whose resolved target is the same file as `target`. */
export async function linksTo(link: string, target: string): Promise<boolean> {
  const st = await lstatOrNull(link)
  if (!st?.isSymbolicLink()) return false
  const [a, b] = await Promise.all([realpathOrNull(link), realpathOrNull(target)])
  return a !== null && a === b
}

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

export async function fileHash(p: string): Promise<string | null> {
  try {
    return sha256(await readFile(p))
  } catch {
    return null
  }
}

/**
 * Writes via a temp file in the same directory, fsyncs, then renames over `path`.
 * Refuses to write when `path` is a symlink so a write can never pass through a link into another directory.
 */
export async function writeFileAtomic(
  path: string,
  data: string | Uint8Array,
  mode = 0o600,
  /** Checked after the temp file is complete, right before the rename; false aborts and keeps `path`. */
  beforeRename?: () => Promise<boolean>,
): Promise<boolean> {
  const existing = await lstatOrNull(path)
  if (existing?.isSymbolicLink()) throw new Error(`refusing to write through a symlink: ${path}`)
  const tmp = join(dirname(path), `.${basename(path)}.sideby-${randomBytes(6).toString('hex')}.tmp`)
  const fh = await open(tmp, 'wx', mode)
  try {
    await fh.writeFile(data)
    // Set the final mode before the rename (open's mode is reduced by the umask), so nothing can fail
    // after the target has been replaced.
    await fh.chmod(mode)
    await fh.sync()
  } catch (err) {
    await fh.close()
    await rm(tmp, { force: true })
    throw err
  }
  await fh.close()
  try {
    if (beforeRename && !(await beforeRename())) {
      await rm(tmp, { force: true })
      return false
    }
    await rename(tmp, path)
    return true
  } catch (err) {
    await rm(tmp, { force: true })
    throw err
  }
}

/**
 * Writes only if the file still has `expectedHash` (null = must not exist), checking both before writing and
 * again right before the rename. This narrows, but cannot close, the window in which another program (for
 * example the Host saving the same file) could write in between: plain files offer no compare-and-swap.
 */
export async function writeIfUnchanged(
  path: string,
  expectedHash: string | null,
  data: string | Uint8Array,
  mode = 0o600,
): Promise<boolean> {
  if ((await fileHash(path)) !== expectedHash) return false
  return writeFileAtomic(path, data, mode, async () => (await fileHash(path)) === expectedHash)
}

/**
 * Throws unless `target` stays inside `root` both by name (no `..`) and on disk (no parent directory that is a
 * symlink leading elsewhere), so a repair can never write into another Account or the Main Account.
 */
export async function assertInside(root: string, target: string): Promise<void> {
  const rel = relative(root, target)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel))
    throw new Error(`refusing to write outside the account directory: ${target}`)
  const rootReal = (await realpathOrNull(root)) ?? root
  let dir = dirname(target)
  while (!(await lstatOrNull(dir))) {
    const up = dirname(dir)
    if (up === dir) break
    dir = up
  }
  const real = (await realpathOrNull(dir)) ?? dir
  if (real !== rootReal && !real.startsWith(`${rootReal}${sep}`))
    throw new Error(
      `refusing to write outside the account directory: ${target} (a parent directory is a link)`,
    )
}

/** A folder sideby would read or write through that is a link, belongs to someone else, or others can write to. */
export class UnsafeFolderError extends Error {
  readonly path: string
  constructor(path: string) {
    super(
      `sideby will not use ${path}: it must be a real folder you own that nobody else can write to. Move or delete ${path}, then try again`,
    )
    this.path = path
  }
}

/**
 * `<root>/<parts…>`, checked one folder at a time: each must be a real folder (not a link) of the current user that
 * group and others cannot write, else `UnsafeFolderError`. `root` itself is made when missing (with `create`) but not
 * checked. A missing level is made (mode 700) with `create`, else the answer is null. With `private`, an existing
 * level others can still read or enter is narrowed to 700; otherwise only a folder made here gets its mode set.
 * `sideby send` (`<state>/messages`) and Unattended Mode (`<state>/unattended`) put every path through this first.
 */
export async function ownedFolder(
  root: string,
  parts: readonly string[],
  opts: { create: boolean; private?: boolean },
): Promise<string | null> {
  if (opts.create) await mkdir(root, { recursive: true, mode: 0o700 })
  const uid = process.getuid?.()
  let dir = root
  for (const part of parts) {
    dir = join(dir, part)
    let st = await lstat(dir).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null
      throw err
    })
    let made = false
    if (!st) {
      if (!opts.create) return null
      made = true
      await mkdir(dir, { mode: 0o700 }).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'EEXIST') throw err
        made = false
      })
      st = await lstat(dir)
    }
    if (!st.isDirectory() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o022) !== 0)
      throw new UnsafeFolderError(dir)
    if ((made || opts.private) && (st.mode & 0o777) !== 0o700) await chmod(dir, 0o700)
  }
  return dir
}

export type RegularFileFailReason =
  'missing' | 'symlink' | 'not-file' | 'too-large' | 'not-owned' | 'bad-mode' | 'error'

export interface OpenRegularFileOptions {
  maxBytes?: number
  checkOwner?: boolean
  privateMode?: boolean
  exactMode?: number
}

export type OpenRegularFileResult =
  | { ok: true; handle: FileHandle; stat: Stats }
  | { ok: false; reason: RegularFileFailReason; code?: string; error?: Error }

export interface ReadRegularFileOptions extends OpenRegularFileOptions {
  maxBytes: number
  /** WHY: ADR-0165: the file must lie in this folder with no link on the way, as `openRegularFileUnder` checks it. */
  under?: string
}

export type ReadRegularFileResult<T> =
  | { ok: true; data: T; stat: Stats }
  | { ok: false; reason: RegularFileFailReason; code?: string; error?: Error }

const READ_NOFOLLOW_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)

/** WHY: single no-follow/non-blocking regular-file opener so callers never omit O_NONBLOCK (FIFO hang) or st.isFile(). */
export async function openRegularFile(
  path: string,
  opts: OpenRegularFileOptions = {},
): Promise<OpenRegularFileResult> {
  let fh: FileHandle | undefined
  try {
    fh = await open(path, READ_NOFOLLOW_FLAGS)
  } catch (err) {
    const e = err as NodeJS.ErrnoException
    const code = e.code
    if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: false, reason: 'missing', code, error: e }
    if (code === 'ELOOP' || code === 'EMLINK') return { ok: false, reason: 'symlink', code, error: e }
    if (code === 'EISDIR') return { ok: false, reason: 'not-file', code, error: e }
    return { ok: false, reason: 'error', code, error: e }
  }
  try {
    const st = await fh.stat()
    if (!st.isFile()) {
      await fh.close().catch(() => {})
      return { ok: false, reason: 'not-file' }
    }
    if (opts.maxBytes !== undefined && st.size > opts.maxBytes) {
      await fh.close().catch(() => {})
      return { ok: false, reason: 'too-large' }
    }
    if (opts.checkOwner) {
      const uid = process.getuid?.()
      if (uid !== undefined && st.uid !== uid) {
        await fh.close().catch(() => {})
        return { ok: false, reason: 'not-owned' }
      }
    }
    if (opts.exactMode !== undefined && (st.mode & 0o7777) !== opts.exactMode) {
      await fh.close().catch(() => {})
      return { ok: false, reason: 'bad-mode' }
    }
    if (opts.privateMode && (st.mode & 0o077) !== 0) {
      await fh.close().catch(() => {})
      return { ok: false, reason: 'bad-mode' }
    }
    return { ok: true, handle: fh, stat: st }
  } catch (err) {
    await fh.close().catch(() => {})
    const e = err as NodeJS.ErrnoException
    return { ok: false, reason: 'error', code: e.code, error: e }
  }
}

/** WHY: opens a regular file under `root` while rejecting symlinks on every path component below `root` and re-verifying the opened inode (ADR-0088). */
export async function openRegularFileUnder(
  root: string,
  file: string,
  opts: OpenRegularFileOptions = {},
): Promise<OpenRegularFileResult> {
  const base = resolve(root)
  const target = resolve(file)
  const rel = relative(base, target)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return { ok: false, reason: 'error' }
  let cur = base
  for (const part of rel.split(/[\\/]+/).filter(Boolean)) {
    cur = join(cur, part)
    const st = await lstatOrNull(cur)
    if (!st) return { ok: false, reason: 'missing' }
    if (st.isSymbolicLink()) return { ok: false, reason: 'symlink' }
  }
  const opened = await openRegularFile(target, opts)
  if (!opened.ok) return opened
  const [realBase, realParent, afterSt] = await Promise.all([
    realpathOrNull(base),
    realpathOrNull(dirname(target)),
    lstatOrNull(target),
  ])
  const relAfter = realBase && realParent ? relative(realBase, realParent) : '..'
  const inside = relAfter === '' || (!relAfter.startsWith('..') && !isAbsolute(relAfter))
  if (
    !inside ||
    !afterSt ||
    afterSt.isSymbolicLink() ||
    afterSt.dev !== opened.stat.dev ||
    afterSt.ino !== opened.stat.ino
  ) {
    await opened.handle.close().catch(() => {})
    return { ok: false, reason: 'symlink' }
  }
  return opened
}

export async function readRegularFile(
  path: string,
  opts: ReadRegularFileOptions & { encoding: 'utf8' },
): Promise<ReadRegularFileResult<string>>
export async function readRegularFile(
  path: string,
  opts: ReadRegularFileOptions & { encoding?: undefined },
): Promise<ReadRegularFileResult<Buffer>>
export async function readRegularFile(
  path: string,
  opts: ReadRegularFileOptions & { encoding?: 'utf8' },
): Promise<ReadRegularFileResult<string | Buffer>> {
  const opened = await (opts.under === undefined
    ? openRegularFile(path, opts)
    : openRegularFileUnder(opts.under, path, opts))
  if (!opened.ok) return opened
  const { handle, stat: st } = opened
  try {
    const chunks: Buffer[] = []
    let total = 0
    const chunkSize = Math.min(Math.max(st.size + 1, 4096), 1024 * 1024, opts.maxBytes + 1)
    for (;;) {
      const remaining = opts.maxBytes + 1 - total
      const buf = Buffer.alloc(Math.min(chunkSize, remaining))
      const { bytesRead } = await handle.read(buf, 0, buf.length, total)
      if (bytesRead === 0) break
      total += bytesRead
      if (total > opts.maxBytes) return { ok: false, reason: 'too-large' }
      chunks.push(buf.subarray(0, bytesRead))
    }
    const data = chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, total)
    return { ok: true, data: opts.encoding === 'utf8' ? data.toString('utf8') : data, stat: st }
  } catch (err) {
    const e = err as NodeJS.ErrnoException
    return { ok: false, reason: 'error', code: e.code, error: e }
  } finally {
    await handle.close().catch(() => {})
  }
}

export async function openWriteNoFollow(
  path: string,
  opts: { mode?: number; exclusive?: boolean; append?: boolean } = {},
): Promise<FileHandle> {
  const flags =
    constants.O_WRONLY |
    constants.O_CREAT |
    (opts.exclusive ? constants.O_EXCL : 0) |
    (opts.append ? constants.O_APPEND : 0) |
    (constants.O_NOFOLLOW ?? 0)
  return open(path, flags, opts.mode ?? 0o600)
}

/**
 * The text of a small regular file, opened without following a link (so a link put in its place is never read);
 * undefined when it is missing, a link, not a regular file, or larger than `max` bytes.
 */
export async function readSmallFile(path: string, max: number): Promise<string | undefined> {
  const res = await readRegularFile(path, { maxBytes: max, encoding: 'utf8' })
  return res.ok ? res.data : undefined
}

/** JSON.parse whose error never quotes the input: parse errors from Node include a slice of the text. */
export function parseJsonSafely(text: string, label: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`${label} is not valid JSON`)
  }
}

/** Recursive comparison of files, directories and symlink targets. Modes and times are ignored. */
export async function sameContent(a: string, b: string): Promise<boolean> {
  const [sa, sb] = await Promise.all([lstatOrNull(a), lstatOrNull(b)])
  if (!sa || !sb) return false
  if (sa.isSymbolicLink() || sb.isSymbolicLink()) {
    if (!(sa.isSymbolicLink() && sb.isSymbolicLink())) return false
    return (await readlink(a)) === (await readlink(b))
  }
  if (sa.isFile() && sb.isFile()) {
    if (sa.size !== sb.size) return false
    const [ba, bb] = await Promise.all([readFile(a), readFile(b)])
    return ba.equals(bb)
  }
  if (sa.isDirectory() && sb.isDirectory()) {
    const [ea, eb] = await Promise.all([readdir(a), readdir(b)])
    if (ea.length !== eb.length) return false
    ea.sort()
    eb.sort()
    for (let i = 0; i < ea.length; i++) {
      if (ea[i] !== eb[i]) return false
      if (!(await sameContent(join(a, ea[i]!), join(b, eb[i]!)))) return false
    }
    return true
  }
  return false
}

/**
 * Copies `src` (resolving it if it is a symlink) to `dst`, keeping modes, hidden files and nested symlinks.
 * Builds the copy beside `dst` and swaps it in, so a failure leaves the old `dst` untouched.
 * Refuses when `dst` is a symlink: callers must remove links explicitly.
 */
export async function replaceWithCopy(src: string, dst: string): Promise<void> {
  const existing = await lstatOrNull(dst)
  if (existing?.isSymbolicLink()) throw new Error(`refusing to copy over a symlink: ${dst}`)
  const source = (await realpathOrNull(src)) ?? src
  const tmp = join(dirname(dst), `.${basename(dst)}.sideby-${randomBytes(6).toString('hex')}.tmp`)
  try {
    await cp(source, tmp, {
      recursive: true,
      verbatimSymlinks: true,
      preserveTimestamps: true,
      errorOnExist: true,
    })
  } catch (err) {
    await rm(tmp, { recursive: true, force: true })
    throw err
  }
  if (!existing) {
    await rename(tmp, dst)
    return
  }
  const old = `${tmp}.old`
  await rename(dst, old)
  try {
    await rename(tmp, dst)
  } catch (err) {
    await rename(old, dst)
    await rm(tmp, { recursive: true, force: true })
    throw err
  }
  await rm(old, { recursive: true, force: true })
}

export async function isEmptyDir(p: string): Promise<boolean> {
  try {
    return (await readdir(p)).length === 0
  } catch {
    return false
  }
}

export function permBits(st: Stats): number {
  return st.mode & 0o777
}
