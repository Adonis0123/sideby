// ADR-0144 (spec §3.66): one pass over a duplicate folder's session data, giving each file a name in the Main Account.
// Nothing in the duplicate is written, renamed or removed: it goes to the trash whole, still complete, once a pass
// finds that every file already has its place. So whatever goes wrong here leaves an extra name, never a lost file.

import type { Stats } from 'node:fs'
import { link, lstat, mkdir, readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import {
  addToIndex,
  FOLD_STAGE,
  indexAddition,
  MEMORY_INDEX,
  mapConcurrent,
  rewriteLinks,
} from './claude-memory.ts'
import { altName, entryAt, fileMark, folderAt, isMetadata, sameFile, streamHash } from './fold-files.ts'
import { assertInside, readSmallFile, realpathOrNull } from './fs-safe.ts'

/** ADR-0144: an index larger than this is not read (Claude Code keeps them to a few KB). */
const MAX_INDEX_BYTES = 1024 * 1024

export type Kept = { from: string; to: string }

/** ADR-0144: why a pass stopped: `link` (or an odd entry), `unreadable`, `memory-index` (one
 * sideby may not add to), or anything else (`failed`), and where. */
export class FoldStop extends Error {
  readonly code: 'link' | 'unreadable' | 'memory-index' | 'failed'
  readonly path: string
  constructor(code: FoldStop['code'], path: string, message: string) {
    super(message)
    this.code = code
    this.path = path
  }
}

/**
 * ADR-0144: where every file of the duplicate is in the Main Account; paths are relative to the two folders. `placed`:
 * under its own name, as the same file. `same`: the Main Account has a file of its own there with the same content (or
 * a `.jsonl` log that begins with all of it). `renamed`: at another path, because the Main Account has a different
 * file of that name. `indexes`: each memory index and how many lines this pass added to it. `created`: how many names
 * and index additions this pass made (would make, when it only looks). Paths are those in the Main Account; `staged`
 * tells which of them came from another place in the duplicate. `looks` is what the pass went by, for `holds`.
 */
export interface FoldPass {
  placed: string[]
  same: string[]
  renamed: Kept[]
  indexes: { path: string; lines: number }[]
  created: number
  staged: Kept[]
  looks: Look[]
}

/** ADR-0144: a file or folder of the duplicate as a pass saw it, and the file in the Main Account that stands for it. */
interface Look {
  path: string
  mark: string
  /** With a mark, a file of the Main Account's own; without, the same file under a second name. */
  target?: { path: string; mark?: string }
}

export const noPass = (): FoldPass => ({
  placed: [],
  same: [],
  renamed: [],
  indexes: [],
  created: 0,
  staged: [],
  looks: [],
})

/**
 * ADR-0144: a path that is no longer what a pass went by, or undefined. A pass takes a while, so what it saw first may
 * have changed by its end; this only asks for the state of each file, all at once, right before the folder goes to the
 * trash. A file that is one in both places may grow, and so may the Main Account's own longer log.
 */
export async function changedSincePass(pass: FoldPass): Promise<string | undefined> {
  const changed = await mapConcurrent(pass.looks, 64, async ({ path, mark, target }) => {
    const now = await entryAt(path)
    const there = target ? await entryAt(target.path) : null
    if (target && !target.mark) return now && there && sameFile(there, now) ? undefined : path
    if (!now || fileMark(now) !== mark) return path
    if (!target) return undefined
    if (!there) return target.path
    if (fileMark(there) === target.mark) return undefined
    const log = path.endsWith('.jsonl') && there.isFile() && there.size >= now.size
    const mine = log ? await streamHash(path, now.size) : null
    return mine !== null && mine === (await streamHash(target.path, now.size)) ? undefined : target.path
  })
  return changed.find((p) => p !== undefined)
}

/**
 * ADR-0144: `src` is the duplicate's folder, `dst` the Main Account's real folder, `entries` what to go through
 * (relative to both), `account` the duplicate's name. Without `apply` it only looks. `still` runs before each folder
 * and before anything is added, and throws once either folder or the login is no longer what the merge started with. `seen` holds the pairs already compared, by
 * the marks of both files and whether their content was the same, so a pair is read again only when one of them changed. `linked` is
 * internal, for tests.
 */
export interface FoldPassInput {
  src: string
  dst: string
  entries: readonly string[]
  account: string
  apply: boolean
  still: () => Promise<void>
  seen: Map<string, string>
  linked?: (rel: string) => Promise<void>
}

const code = (err: unknown) => (err as NodeJS.ErrnoException).code
const linkStop = (path: string) =>
  new FoldStop('link', path, `${path} is a link or something sideby does not expect there`)

/** ADR-0144: a file or stage file of a Project's memory: its Project and its name in the memory folder. */
export function memoryFile(rel: string): { project: string; name: string } | null {
  const [root, project, folder, ...rest] = rel.split('/')
  return root === 'projects' && rest.length && (folder === 'memory' || folder === FOLD_STAGE)
    ? { project: project!, name: rest.join('/') }
    : null
}

/**
 * ADR-0144: where a transcript is kept when the Main Account has another one of that name. In a Project folder a
 * file name is an id (a session's `<id>.jsonl`, a subagent's `agent-<id>.jsonl`), so `<id>.<account>.jsonl` beside it
 * would be read as one more session: it keeps its own name under `merged-from-<account>/` in that Project folder,
 * which Session History does not list and Usage still counts.
 */
function besideTranscript(account: string, rel: string): string | undefined {
  const parts = rel.split('/')
  if (parts[0] !== 'projects' || parts.length < 3 || !rel.endsWith('.jsonl') || memoryFile(rel))
    return undefined
  return [parts[0], parts[1], `merged-from-${account}`, ...parts.slice(2)].join('/')
}

/** ADR-0144: one pass. `out` fills as it goes, so what a pass did before it stopped is known too. */
export async function foldPass(input: FoldPassInput, out = noPass()): Promise<FoldPass> {
  const { src: srcRoot, dst: dstRoot, apply } = input
  const account = input.account.replace(/[^A-Za-z0-9._-]/g, '-')
  /** What each memory note of the Project being read is called in the Main Account, by the folder it came from. */
  const notes = new Map<string, Map<string, string>>()
  const folderOf = (rel: string) => rel.split('/')[2]!
  /** What an index will hold, when this pass only looks. */
  const planned = new Map<string, string>()
  /** Which file will have a name of the Main Account, when this pass only looks. */
  const reserved = new Map<string, string>()

  const settled = (list: string[] | null, rel: string, to: string): void => {
    if (list) list.push(to)
    else out.renamed.push({ from: rel, to })
    if (list && rel !== to) out.staged.push({ from: rel, to })
    const [was, is] = [memoryFile(rel), memoryFile(to)]
    if (!was || !is) return
    const of = notes.get(folderOf(rel)) ?? new Map<string, string>()
    notes.set(folderOf(rel), of.set(was.name, is.name))
  }

  /** What stands at a path of the Main Account, looking through no link on the way; null when nothing does. */
  const inMain = async (rel: string) => {
    let at = dstRoot
    for (const part of dirname(rel).split('/')) {
      at = join(at, part)
      const real = await folderAt(at)
      if (real === null) return null
      if (!real) throw linkStop(at)
    }
    return entryAt(join(dstRoot, rel))
  }

  const makeFolder = async (rel: string): Promise<void> => {
    let at = dstRoot
    for (const part of rel.split('/')) {
      const parent = at
      at = join(at, part)
      if ((await folderAt(at)) === null) {
        await assertInside(dstRoot, at)
        // WHY: the Main Account's own session may make the same folder at this moment.
        await mkdir(at, { mode: (await lstat(parent)).mode & 0o777 }).catch((err) => {
          if (code(err) !== 'EEXIST') throw err
        })
      }
      if (!(await folderAt(at))) throw linkStop(at)
    }
  }

  /** A link to the very place it has in the Main Account: already shared, nothing to bring over. */
  const shared = async (rel: string, to: string): Promise<boolean> => {
    const real = await realpathOrNull(join(srcRoot, rel))
    const own = await realpathOrNull(srcRoot)
    return Boolean(
      real && own && !real.startsWith(`${own}/`) && real === (await realpathOrNull(join(dstRoot, to))),
    )
  }

  const place = async (rel: string, to: string): Promise<void> => {
    const src = join(srcRoot, rel)
    const beside = besideTranscript(account, to)
    const nameAt = (i: number) => {
      if (i === 0) return to
      if (beside === undefined) return join(dirname(to), altName(basename(to), account, i))
      return i === 1 ? beside : join(dirname(beside), altName(basename(beside), account, i - 1))
    }
    for (let i = 0, races = 0; i <= 50 && races <= 50; ) {
      const relTo = nameAt(i)
      const held = reserved.get(relTo)
      const target = held ?? join(dstRoot, relTo)
      const from = await entryAt(src)
      if (!from) return
      if (!from.isFile()) throw linkStop(src)
      if (i > 0 && (await entryAt(join(srcRoot, relTo)))) {
        i++
        continue
      }
      const there = held ? await entryAt(held) : await inMain(relTo)
      if (!there) {
        out.created++
        if (!apply) reserved.set(relTo, src)
        if (apply) {
          await input.still()
          await makeFolder(dirname(relTo))
          try {
            await link(src, target)
          } catch (err) {
            out.created--
            races++
            if (code(err) === 'EEXIST' || (code(err) === 'ENOENT' && !(await entryAt(src)))) continue
            throw new FoldStop('failed', src, `${src} could not be added as ${target} (${code(err)})`)
          }
        }
      } else if (!there.isFile()) {
        if (i === 0) throw linkStop(target)
        i++
        continue
      } else if (!sameFile(there, from)) {
        const log = to.endsWith('.jsonl') && !memoryFile(to)
        if (log ? there.size < from.size : there.size !== from.size) {
          i++
          continue
        }
        const [pair, marks] = [`${rel}\n${relTo}`, `${fileMark(from)} ${fileMark(there)}`]
        const known = input.seen.get(pair)
        if (known !== `= ${marks}` && known !== `! ${marks}`) {
          // WHY: a session of the Main Account may append while its log is read; only the part both had counts.
          const limit = log ? from.size : undefined
          const mine = await streamHash(src, limit)
          if (mine === null) throw new FoldStop('unreadable', src, `${src} cannot be read`)
          const theirs = await streamHash(target, limit)
          if (theirs === null) throw new FoldStop('unreadable', target, `${target} cannot be read`)
          input.seen.set(pair, `${mine === theirs ? '=' : '!'} ${marks}`)
        }
        if (input.seen.get(pair) !== `= ${marks}`) {
          i++
          continue
        }
        out.looks.push({
          path: src,
          mark: fileMark(from),
          target: { path: target, mark: fileMark(there) },
        })
        settled(i === 0 ? out.same : null, rel, relTo)
        return
      }
      out.looks.push({ path: src, mark: fileMark(from), target: { path: target } })
      settled(i === 0 ? out.placed : null, rel, relTo)
      if (!there && apply) await input.linked?.(rel)
      return
    }
    throw new FoldStop('failed', src, `there is no free name for ${src} in ${dstRoot}`)
  }

  const index = async (rel: string, to: string): Promise<void> => {
    const [src, target] = [join(srcRoot, rel), join(dstRoot, to)]
    const from = await entryAt(src)
    const mine = await readSmallFile(src, MAX_INDEX_BYTES)
    if (mine === undefined) {
      if (!from || !(await entryAt(src))) return
      throw new FoldStop('unreadable', src, `${src} cannot be read, or is too large for a memory index`)
    }
    const there = await inMain(to)
    if (there && !there.isFile()) throw linkStop(target)
    if (there && (await readSmallFile(target, MAX_INDEX_BYTES)) === undefined)
      throw new FoldStop('unreadable', target, `${target} cannot be read, or is too large for a memory index`)
    // WHY: a cut-off fix of Doctor may have left the notes in another folder than their index; a note of the index's
    // own folder wins over one of that name in the other.
    const own = notes.get(folderOf(rel)) ?? []
    const names = new Map([...[...notes.values()].flatMap((m) => [...m]), ...own])
    const text = rewriteLinks(mine, names)
    const need = await indexAddition(target, text, planned.get(target))
    if ('why' in need) throw new FoldStop('memory-index', target, need.why)
    let lines = 0
    if (rel !== to) out.staged.push({ from: rel, to })
    if (!apply) planned.set(target, need.ours + need.data)
    if (from)
      out.looks.push({
        path: src,
        mark: fileMark(from),
        ...(need.st ? { target: { path: target, mark: fileMark(need.st) } } : {}),
      })
    if (apply && need.added) {
      await input.still()
      if (!there) await makeFolder(dirname(to))
      const r = await addToIndex(target, text)
      lines = r.added
      if (lines) out.created++
      out.indexes.push({ path: to, lines })
      if (r.why) throw new FoldStop('memory-index', target, r.why)
    } else out.indexes.push({ path: to, lines })
  }

  /** WHY: where names ignore case, `memory.md` is the file Claude Code opens as `MEMORY.md`. */
  const isIndex = async (rel: string, st: Stats): Promise<boolean> => {
    const name = memoryFile(rel)?.name
    if (name === MEMORY_INDEX) return true
    if (name?.toUpperCase() !== MEMORY_INDEX.toUpperCase()) return false
    const real = await entryAt(join(srcRoot, dirname(rel), MEMORY_INDEX))
    return Boolean(real && sameFile(real, st))
  }

  // ADR-0144: the indexes of a Project go last, once it is known which notes they name got another name.
  const indexes: { rel: string; to: string; here: () => Promise<void> }[] = []

  const walk = async (rel: string, to: string): Promise<void> => {
    await input.still()
    const src = join(srcRoot, rel)
    await inMain(`${to}/x`)
    const dir = await entryAt(src)
    if (!dir) {
      out.looks.push({ path: src, mark: 'gone' })
      return
    }
    // WHY: another folder may be put here while its files are being placed; none of its files may enter.
    const here = async () => {
      const now = await entryAt(src)
      if (!now?.isDirectory() || !sameFile(now, dir))
        throw new FoldStop('failed', src, `${src} was replaced by another folder meanwhile`)
    }
    if (!dir.isDirectory()) throw linkStop(src)
    out.looks.push({ path: src, mark: fileMark(dir) })
    let names: string[]
    try {
      names = (await readdir(src)).sort()
    } catch (err) {
      if (code(err) === 'ENOENT') return
      throw new FoldStop('unreadable', src, `${src} cannot be read`)
    }
    for (const n of names) {
      if (isMetadata(n)) continue
      const [child, childTo] = [`${rel}/${n}`, `${to}/${n}`]
      await here()
      const st = await entryAt(join(srcRoot, child))
      if (!st) continue
      if (st.isSymbolicLink() && (await shared(child, childTo))) continue
      if (st.isDirectory()) {
        // ADR-0081: a memory fold of Doctor that was cut off left notes in its stage; they are read from there.
        const stage = n === FOLD_STAGE && /^projects\/[^/]+$/.test(rel)
        await walk(child, stage ? `${to}/memory` : childTo)
      } else if (!st.isFile() || (memoryFile(`${child}/x`) && !memoryFile(child)))
        throw linkStop(join(srcRoot, child))
      else if (await isIndex(child, st))
        indexes.push({ rel: child, to: `${dirname(childTo)}/${MEMORY_INDEX}`, here })
      else await place(child, childTo)
    }
    if (/^projects\/[^/]+$/.test(rel)) {
      for (const x of indexes.splice(0)) {
        await x.here()
        await index(x.rel, x.to)
      }
      notes.clear()
    }
  }

  for (const entry of input.entries) {
    const src = join(srcRoot, entry)
    try {
      const st = await entryAt(src)
      if (st && !st.isDirectory()) throw linkStop(src)
      await walk(entry, entry)
    } catch (err) {
      // WHY: only a failed file call is put into words here; a stop of `still` or of this pass says its own.
      if (!(err as NodeJS.ErrnoException).syscall) throw err
      const at = (err as NodeJS.ErrnoException).path ?? src
      const denied = code(err) === 'EACCES' || code(err) === 'EPERM'
      throw new FoldStop(denied ? 'unreadable' : 'failed', at, (err as Error).message)
    }
  }
  return out
}
