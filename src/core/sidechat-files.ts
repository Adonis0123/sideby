// WHY: ADR-0161, spec §3.64 item 21. The files of side questions, in `<state>/sidechat/files`: `new.<id>` until a question
// takes it, then `<chat>.<id>`. Only these names are ever read or removed.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmod, copyFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { SideImage } from '../families/sidechat.ts'
import { UserError } from './errors.ts'
import { openRegularFile, openWriteNoFollow, ownedFolder, readRegularFile, sha256 } from './fs-safe.ts'
import { takeFileLock } from './lock.ts'
import { SideDrafts } from './sidechat-drafts.ts'

export const MAX_FILES = 4
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024
export const MAX_TEXT_BYTES = 200 * 1024
export const FILE_PIECE = 48 * 1024
const STAGED_MS = 24 * 60 * 60_000
const FILE_ID = /^[a-f0-9]{16}$/
const OWN = /^(new|[a-f0-9]{16})\.([a-f0-9]{16})$/

export type SideFileType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'text/plain'
export interface SideFile {
  id: string
  name: string
  type: SideFileType
  size: number
}

const fail = (code: string, message: string): UserError => new UserError(message, { code })
const gone = (name: string) =>
  fail('file-gone', `${name || 'An attached file'} is not there any more; attach it again`)
const tooBig = (name: string) =>
  fail(
    'file-too-big',
    `${name} is too big: a picture has at most 4 MB, a text file 200 KB. Attach a smaller one`,
  )

/** ADR-0161: a file now at `path` in a chat; `back`: where it was moved from, else it is a copy. */
export interface SideClaim {
  path: string
  back?: string
}

export const isImage = (type: string): boolean => type.startsWith('image/')

/** ADR-0161: what the bytes say; a name can say anything. */
export function fileType(buf: Buffer): SideFileType | undefined {
  const ascii = (from: number, to: number) => buf.toString('latin1', from, to)
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (/^GIF8[79]a/.test(ascii(0, 6))) return 'image/gif'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (!buf.length || buf.includes(0)) return undefined
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf)
    return 'text/plain'
  } catch {
    return undefined
  }
}

export const MAX_NAME = 120
export const MAX_PATH = 1_024

const plainName = (given: string): string =>
  basename(given.replaceAll('\\', '/'))
    .replace(/[\p{Cc}\p{Cf}"<>]/gu, ' ')
    .trim()

/** WHY: a name is only shown and told to the model; no path, no line break and no control character gets that far. */
export const fileName = (given: string): string => [...plainName(given)].slice(0, MAX_NAME).join('') || 'file'

/**
 * ADR-0163: whether `given` is a path inside a folder with nothing in it that `fileName` takes out. It ends up in the
 * prompt and may come from a cloned repository.
 */
export const isPlainPath = (given: string): boolean =>
  !/^(?:~|[a-z]:)/i.test(given) &&
  given.split('/').every((p) => p !== '' && p !== '.' && p !== '..' && plainName(p) === p)

export const pathFits = (given: string): boolean =>
  [...basename(given)].length <= MAX_NAME && [...given].length <= MAX_PATH

const idFrom = (salt: string, path: string) => `${salt}${sha256(`${salt}\0${path}`).slice(0, 8)}`
/**
 * WHY: ADR-0163: only a file taken by its path keeps a path as its name. Half of its id is made from that path, so it is
 * known as one in a draft, in a later question and in another process, with nothing more to store.
 */
export const pathId = (path: string): string => idFrom(randomBytes(4).toString('hex'), path)

/** ADR-0163: the name a file goes by, whatever the caller says it is. */
export const attachedName = ({ id, name }: { id: string; name: string }): string =>
  isPlainPath(name) && pathFits(name) && idFrom(id.slice(0, 8), name) === id ? name : fileName(name)

export class SideFiles {
  readonly stateDir: string
  constructor(stateDir: string) {
    this.stateDir = stateDir
  }

  private folder(create: boolean): Promise<string | null> {
    return ownedFolder(this.stateDir, ['sidechat', 'files'], { create, private: create })
  }

  /** WHY: files that were never sent go when the next one comes, also where no side chat was ever started. */
  private async staging(first: boolean): Promise<string> {
    const dir = (await this.folder(true))!
    if (first) await this.sweep(async () => true).catch(() => {})
    return dir
  }

  private async bytes(path: string, name: string): Promise<Buffer> {
    const r = await readRegularFile(path, { maxBytes: MAX_IMAGE_BYTES })
    if (r.ok) return r.data as Buffer
    throw r.reason === 'too-large' ? tooBig(name) : gone(name)
  }

  private judge(buf: Buffer, id: string, name: string): SideFile {
    const type = fileType(buf)
    if (!type)
      throw fail(
        'file-type',
        `${name} is neither a picture (PNG, JPEG, GIF, WebP) nor plain text. Attach a screenshot of it, or its text`,
      )
    if (!isImage(type) && buf.length > MAX_TEXT_BYTES) throw tooBig(name)
    return { id, name, type, size: buf.length }
  }

  /** ADR-0161: one piece of a file. `at` is how much the caller believes is there, so a lost or doubled piece is refused. */
  async piece(
    id: string,
    at: number,
    data: Buffer,
    given: string,
    last: boolean,
  ): Promise<SideFile | undefined> {
    const name = fileName(given)
    if (!FILE_ID.test(id) || !Number.isInteger(at) || at < 0 || data.length > FILE_PIECE)
      throw fail('bad-value', 'This piece of a file cannot be used; attach the file again')
    const path = join(await this.staging(at === 0), `new.${id}`)
    // WHY: two pieces for the same place would both see the size they expect; only one may look and write.
    const free = await takeFileLock(`${path}.lock`, {
      staleMs: 10_000,
      beatMs: 2_000,
      wait: { timeoutMs: 5_000, pollMs: 20 },
    })
    if (!free) throw gone(name)
    try {
      return await this.append(path, { id, at, data, name, last })
    } finally {
      await free()
    }
  }

  private async append(
    path: string,
    { id, at, data, name, last }: { id: string; at: number; data: Buffer; name: string; last: boolean },
  ): Promise<SideFile | undefined> {
    const drop = () => rm(path, { force: true })
    if (at + data.length > MAX_IMAGE_BYTES) {
      await drop()
      throw tooBig(name)
    }
    const handle = await openWriteNoFollow(path, at ? { append: true } : { exclusive: true }).catch(() => {
      throw gone(name)
    })
    try {
      if ((await handle.stat()).size !== at) throw gone(name)
      await handle.writeFile(data)
    } finally {
      await handle.close()
    }
    if (!last) return undefined
    try {
      return this.judge(await this.bytes(path, name), id, name)
    } catch (err) {
      await drop()
      throw err
    }
  }

  /** ADR-0161: a file the user named, as the command line gives it; ADR-0163: with `under`, one inside that folder, known as `name`. */
  async take(
    id: string,
    source: string,
    name = fileName(source),
    under: { under?: string } = {},
  ): Promise<SideFile> {
    const r = await readRegularFile(source, { maxBytes: MAX_IMAGE_BYTES, ...under })
    if (!r.ok)
      throw r.reason === 'too-large'
        ? tooBig(name)
        : fail('file-gone', `sideby could not read ${name}; check that it is a file you can open`)
    const data = r.data as Buffer
    const file = this.judge(data, id, name)
    const handle = await openWriteNoFollow(join(await this.staging(true), `new.${id}`), {
      exclusive: true,
    })
    try {
      await handle.writeFile(data).finally(() => handle.close())
    } catch (err) {
      await this.drop({ id })
      throw err
    }
    return file
  }

  private async find(id: string, chat: string): Promise<{ path: string; of: string } | undefined> {
    const dir = FILE_ID.test(id) ? await this.folder(false) : null
    if (!dir) return undefined
    const all = (await readdir(dir)).flatMap((n) => {
      const m = OWN.exec(n)
      return m?.[2] === id ? [{ path: join(dir, n), of: m[1]! }] : []
    })
    return all.find((x) => x.of === chat) ?? all.find((x) => x.of === 'new') ?? all[0]
  }

  /** ADR-0161: what a question names, read as it is now; nothing the caller says of type or size is believed. */
  async look(given: readonly { id: string; name: string }[], chat = ''): Promise<SideFile[]> {
    return Promise.all(
      given.map(async (x) => {
        const name = attachedName(x)
        const at = await this.find(x.id, chat)
        if (!at) throw gone(name)
        return this.judge(await this.bytes(at.path, name), x.id, name)
      }),
    )
  }

  /**
   * ADR-0161: the files are the chat's from here on; one of another chat stays there too. Each step goes into `done` at
   * once, so `release` can undo what was done before one failed.
   */
  async claim(files: readonly SideFile[], chat: string, done: SideClaim[]): Promise<void> {
    if (!files.length) return
    const dir = (await this.folder(true))!
    for (const f of files) {
      const at = await this.find(f.id, chat)
      if (!at) throw gone(f.name)
      if (at.of === chat) continue
      const to = join(dir, `${chat}.${f.id}`)
      const moved = at.of === 'new'
      if (moved) await rename(at.path, to)
      done.push({ path: to, ...(moved ? { back: at.path } : {}) })
      if (!moved) await copyFile(at.path, to)
    }
  }

  /** WHY: a question that was not asked after all goes back to the box, with files that can be sent again. */
  async release(done: readonly SideClaim[]): Promise<void> {
    for (const { path, back } of done)
      await (back ? rename(path, back) : rm(path, { force: true })).catch(() => {})
  }

  /** WHY: one that is gone is left out here; whoever needs it says so. */
  async read(files: readonly SideFile[], chat: string): Promise<(SideImage & { file: SideFile })[]> {
    const dir = files.length ? await this.folder(false) : null
    if (!dir) return []
    const got = await Promise.all(
      files.map(async (file) => {
        const path = join(dir, `${chat}.${file.id}`)
        const data = await this.bytes(path, file.name).catch(() => undefined)
        return data ? [{ file, path, data, type: file.type }] : []
      }),
    )
    return got.flat()
  }

  /** ADR-0161: a piece of a file for a thumbnail. */
  async part(id: string, chat: string, at: number, bytes: number): Promise<{ data: string; size: number }> {
    const found = await this.find(id, chat)
    const mine = found && (found.of === chat || found.of === 'new')
    const opened = mine ? await openRegularFile(found.path) : undefined
    if (!opened?.ok) throw gone('')
    try {
      const buf = Buffer.alloc(bytes)
      const { bytesRead } = await opened.handle.read(buf, 0, bytes, Math.max(0, at))
      return { data: buf.subarray(0, bytesRead).toString('base64'), size: opened.stat.size }
    } finally {
      await opened.handle.close()
    }
  }

  async drop(of: { chat: string } | { id: string }): Promise<void> {
    const dir = await this.folder(false)
    if (!dir) return
    for (const n of await readdir(dir)) {
      const m = OWN.exec(n)
      if (m && ('chat' in of ? m[1] === of.chat : m[1] === 'new' && m[2] === of.id))
        await rm(join(dir, n), { force: true })
    }
  }

  /** WHY: `ctime`, since taking a file for a chat renames it: a file just taken must not look a day old. */
  async sweep(there: (chat: string) => Promise<boolean>): Promise<void> {
    const dir = await this.folder(false)
    if (!dir) return
    let waits: Promise<Set<string> | undefined> | undefined
    for (const n of await readdir(dir)) {
      const [, chat, id] = OWN.exec(n) ?? []
      const at = chat && (await stat(join(dir, n)).catch(() => undefined))
      if (!chat || !at || Date.now() - at.ctimeMs < STAGED_MS) continue
      // WHY: ADR-0163: a file in a draft waits as long as the draft; when drafts cannot be read, nobody knows which those are.
      waits ??= new SideDrafts(this.stateDir).files().catch(() => undefined)
      const drafted = chat === 'new' ? await waits : undefined
      const used = chat === 'new' ? !drafted || drafted.has(id!) : await there(chat)
      if (!used) await rm(join(dir, n), { force: true })
    }
  }

  /** ADR-0161: the user selects an area with the system's own tool; undefined when they changed their mind. */
  async capture(id: string): Promise<SideFile | undefined> {
    if (process.platform !== 'darwin')
      throw fail('no-capture', 'sideby takes screenshots on macOS only; take one yourself and paste it here')
    const path = join(await this.staging(true), `new.${id}`)
    const stderr = await new Promise<string>((resolve) =>
      execFile(
        '/usr/sbin/screencapture',
        ['-i', '-x', '-t', 'png', path],
        { timeout: 120_000 },
        (_e, _out, err) => resolve(String(err)),
      ),
    )
    if (!(await stat(path).catch(() => undefined))) {
      if (!stderr.trim()) return undefined
      throw fail(
        'capture-failed',
        'macOS did not allow the screenshot. Allow screen recording for the app you use in System Settings › Privacy & Security, or press ⌃⇧⌘4 and paste here',
      )
    }
    try {
      await chmod(path, 0o600)
      return this.judge(await this.bytes(path, 'screenshot.png'), id, 'screenshot.png')
    } catch (err) {
      await rm(path, { force: true })
      throw err
    }
  }
}
