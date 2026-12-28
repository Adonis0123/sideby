// Shared Project Memory (spec §3.44, ADR-0081). Claude Code keeps auto memory per config directory, at
// `<config dir>/projects/<project>/memory/`, so every Claude Account holds its own copy for the same Project. With
// config `claude.shareMemory` on, a Launch names the Main Account's real folder for the Project as
// `autoMemoryDirectory` (through sideby's own `--settings` file, `memoryHookPart`), and Doctor folds what an Account
// wrote on its own (sessions sideby did not start) into the Main Account.
//
// Nothing here follows a link out of an Account folder or into the Main Account: a link anywhere on the way is
// reported and left alone. Nothing is deleted: a folder that was emptied goes to the system trash, or into sideby's
// state folder when there is no trash sideby may use.

import { randomBytes } from 'node:crypto'
import type { Stats } from 'node:fs'
import {
  type FileHandle,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  utimes,
} from 'node:fs/promises'
import { basename, dirname, join, posix } from 'node:path'
import { claudeProjectDirName } from '../families/claude/layout.ts'
import { claudeSessionTitle } from '../families/claude/live-sessions.ts'
import { readSessionRecord, recordRunsOn, recordStart } from '../families/claude/session-files.ts'
import type { Account, CheckResult, Env, Finding, FixResult } from '../types.ts'
import { trustRoot } from './claude-trust.ts'
import { altName, moveNoClobber, realFolder } from './fold-files.ts'
import {
  assertInside,
  lstatOrNull,
  openRegularFile,
  openWriteNoFollow,
  ownedFolder,
  readRegularFile,
  readSmallFile,
  sha256,
  writeFileAtomic,
} from './fs-safe.ts'
import { prefersChinese } from './leaf-util.ts'
import type { ProcessView } from './live-sessions-procs.ts'
import type { SessionHookPart } from './session-hooks.ts'
import {
  keepInState as keepInTrashFolder,
  systemTrash as systemTrashIn,
  type Trash,
  type TrashResult,
} from './trash.ts'

/** The index Claude Code keeps in each memory folder. */
export const MEMORY_INDEX = 'MEMORY.md'

/** An index larger than this is not read or merged. */
const MAX_INDEX_BYTES = 1024 * 1024

/** Folders sideby looks into for the name check, at most; each is one small read. */
const NAME_CHECK_FOLDERS = 40

export async function mapConcurrent<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return []
  const out = new Array<R>(items.length)
  let next = 0
  const workers = Math.min(limit, items.length)
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (;;) {
        const i = next++
        if (i >= items.length) return
        out[i] = await fn(items[i]!, i)
      }
    }),
  )
  return out
}

export type MemoryTarget =
  /** `root` is the Project's key, `name` its folder under `projects/`, `dir` the Main Account's memory folder. */
  { status: 'ok'; root: string; name: string; dir: string } | { status: 'skip'; why: string }

/**
 * Where Claude Code keeps auto memory for `cwd`, by its own rule (ADR-0081): the git repository's main checkout root
 * (a linked worktree and every subfolder use it), elsewhere the folder itself; real paths; named with
 * `claudeProjectDirName`. Read from files only, never by running `git` (`trustRoot`). `skip` when sideby cannot tell
 * (a submodule, a separate git folder), when the Main Account has no folder yet, or when a folder on the way under
 * the Main Account is a link (Claude Code refuses memory writes through one, anthropics/claude-code#108770).
 */
export async function memoryTarget(mainDir: string, cwd: string): Promise<MemoryTarget> {
  const root = await trustRoot(cwd)
  if (root.kind === 'unclear') return { status: 'skip', why: root.why }
  let main: string
  try {
    main = await realpath(mainDir)
  } catch {
    return { status: 'skip', why: `${mainDir} does not exist yet (start the main account once)` }
  }
  const name = claudeProjectDirName(root.path)
  const dir = join(main, 'projects', name, 'memory')
  for (const p of [join(main, 'projects'), join(main, 'projects', name), dir])
    if ((await realFolder(p)) === false) return { status: 'skip', why: `${p} is a link or not a folder` }
  return { status: 'ok', root: root.path, name, dir }
}

/** The session settings part that sends a Claude session's auto memory to `dir` (one file per folder, ADR-0081). */
export function memoryHookPart(dir: string): SessionHookPart {
  return {
    id: 'memory',
    claude: {},
    codex: {},
    settings: { autoMemoryDirectory: dir },
    fileKey: sha256(dir).slice(0, 12),
  }
}

/** The line a Claude Launch prints when the user's own `--settings` leaves no room for the memory folder. */
export function memorySettingsLine(env: Env): string {
  return prefersChinese(env)
    ? 'sideby：已经给了 `--settings`，这个会话不用共享记忆，用这个账号自己的记忆（`sideby doctor --fix` 之后会把它移进主账号）。'
    : "sideby: `--settings` is already given, so this session uses this account's own memory instead of the shared one (`sideby doctor --fix` moves it into the main account later)."
}

/** The line a Claude Launch prints when sideby cannot tell where the Project's memory belongs. */
export function memorySkipLine(env: Env, why: string): string {
  return prefersChinese(env)
    ? `sideby：这个会话不用共享记忆（${why}），用这个账号自己的记忆。`
    : `sideby: this session uses this account's own memory instead of the shared one (${why}).`
}

/** One Project folder of an Account that holds memory files. */
export interface AccountMemory {
  /** The folder name under `projects/`. */
  project: string
  dir: string
  files: number
}

/**
 * An Account's own memory: every `projects/<project>/memory` folder with at least one entry. A link anywhere on the
 * way (`projects`, the Project folder, `memory`) is not followed: it is named in `links`.
 */
export async function accountMemories(
  accountDir: string,
): Promise<{ list: AccountMemory[]; links: string[] }> {
  const projects = join(accountDir, 'projects')
  const links: string[] = []
  const st = await lstatOrNull(projects)
  if (!st) return { list: [], links }
  if (st.isSymbolicLink()) {
    links.push(projects)
    return { list: [], links }
  }
  if (!st.isDirectory()) return { list: [], links }
  const entries = (await readdir(projects, { withFileTypes: true }).catch(() => [])).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )
  // WHY: inspect project memory folders concurrently while avoiding extra lstat calls when readdir already gives d_type.
  const checked = await mapConcurrent(entries, 16, async (entry) => {
    const project = entry.name
    const folder = join(projects, project)
    if (entry.isFile() || entry.isSymbolicLink()) return null
    if (!entry.isDirectory() && !(await lstatOrNull(folder))?.isDirectory()) return null
    const dir = join(folder, 'memory')
    const [staged, mem] = await Promise.all([stagedFiles(join(folder, FOLD_STAGE)), lstatOrNull(dir)])
    if (!mem) return staged ? { kind: 'mem' as const, mem: { project, dir, files: staged } } : null
    if (mem.isSymbolicLink()) return { kind: 'link' as const, link: dir }
    if (!mem.isDirectory()) return null
    const files =
      (await readdir(dir).catch(() => [] as string[])).filter((n) => n !== '.DS_Store').length + staged
    return files ? { kind: 'mem' as const, mem: { project, dir, files } } : null
  })
  const list: AccountMemory[] = []
  for (const item of checked) {
    if (!item) continue
    if (item.kind === 'link') links.push(item.link)
    else list.push(item.mem)
  }
  return { list, links }
}

/** How many entries a fold's stage still holds (a stage that is a link or not a folder counts as one, for Fix to report). */
async function stagedFiles(stage: string): Promise<number> {
  const st = await lstatOrNull(stage)
  if (!st) return 0
  if (!st.isDirectory() || st.isSymbolicLink()) return 1
  return (await readdir(stage).catch(() => [] as string[])).filter((n) => n !== '.DS_Store').length
}

export type { Trash, TrashResult }

export function systemTrash(env: Env, stateDir: string, now: () => Date): Trash {
  return systemTrashIn(env, stateDir, now, ['memory', 'trash'])
}

export function keepInState(path: string, stateDir: string, at: Date): Promise<TrashResult> {
  return keepInTrashFolder(path, stateDir, at, ['memory', 'trash'])
}

/** One Live Session of an Account: where it works, and what sideby shows for it. */
export interface LiveRun {
  cwd: string
  sessionId: string
  /** The session's title as `sideby sessions` shows it (`claudeSessionTitle`). */
  title?: string
}

/** An Account's Live Sessions, or why sideby cannot tell which run. */
export type LiveRuns = { runs: LiveRun[] } | { unknown: string }

const PID_FILE = /^(\d+)\.json$/

/**
 * A Claude Account's Live Sessions (working folder, session id, title), from Claude Code's `sessions/<pid>.json` files
 * and the process list. It fails closed: a record of a running process that cannot be read (one Claude Code is rewriting),
 * lacks its session id, working folder or start time, or a process list that cannot be read, means sideby cannot
 * tell which Projects are in use, so the Fix moves nothing of that Account. Only a record whose process is gone, or
 * whose pid now belongs to another process (its start time differs), counts as ended.
 */
export async function claudeLiveRuns(account: Account, procs: ProcessView): Promise<LiveRuns> {
  const root = join(account.dir, 'sessions')
  let names: string[]
  try {
    names = await readdir(root)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { runs: [] }
    return { unknown: `${root} cannot be read` }
  }
  const files = names.filter((n) => PID_FILE.test(n)).sort()
  if (!files.length) return { runs: [] }
  try {
    await procs.list()
  } catch (err) {
    return { unknown: `the running programs cannot be listed (${(err as Error).message})` }
  }
  const results = await Promise.all(
    files.map(async (name): Promise<{ run: LiveRun } | { unknown: string } | null> => {
      const proc = await procs.get(Number(PID_FILE.exec(name)![1]))
      if (!proc) return null
      const file = join(root, name)
      const rec = await readSessionRecord(file)
      if (!rec) return { unknown: `${file} cannot be read right now (Claude Code rewrites it as it runs)` }
      if (Number.isNaN(recordStart(rec))) return { unknown: `${file} has no start time sideby can read` }
      // The pid belongs to another process now: that session ended.
      if (!recordRunsOn(rec, proc)) return null
      const cwd = typeof rec.cwd === 'string' && rec.cwd ? rec.cwd : undefined
      const id = typeof rec.sessionId === 'string' && rec.sessionId ? rec.sessionId : undefined
      if (!cwd || !id) return { unknown: `${file} does not say which ${cwd ? 'session' : 'folder'} it runs` }
      // Only for showing which session holds a Project: a title that cannot be read is left out.
      const { title } = await claudeSessionTitle(account.dir, rec, id).catch(() => ({ title: undefined }))
      return { run: { cwd, sessionId: id, ...(title ? { title } : {}) } }
    }),
  )
  const runs: LiveRun[] = []
  for (const r of results) {
    if (!r) continue
    if ('unknown' in r) return r
    runs.push(r.run)
  }
  return { runs }
}

/**
 * The session folders each Live Session uses for memory (its Project, its own folder and that folder's real path),
 * each with the sessions that work there.
 */
export async function liveProjects(runs: readonly LiveRun[]): Promise<Map<string, LiveRun[]>> {
  const out = new Map<string, LiveRun[]>()
  const add = (name: string, run: LiveRun) => {
    const list = out.get(name) ?? []
    if (!list.includes(run)) list.push(run)
    out.set(name, list)
  }
  // WHY: trustRoot already resolves realpath(run.cwd) into root.folder, so avoid a duplicate realpath per run and resolve runs concurrently.
  const roots = await Promise.all(runs.map((run) => trustRoot(run.cwd)))
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i]!
    const root = roots[i]!
    add(claudeProjectDirName(run.cwd), run)
    if (root.kind !== 'unclear' || root.why !== 'the folder cannot be found')
      add(claudeProjectDirName(root.folder), run)
    if (root.kind !== 'unclear') add(claudeProjectDirName(root.path), run)
  }
  return out
}

/** What folding one Project did. */
export interface FoldOutcome {
  project: string
  /** `partial`: what was read is in the Main Account, but something written meanwhile stays in the Account. */
  status: 'moved' | 'merged' | 'partial' | 'skipped' | 'failed'
  /** Files that reached the Main Account under their own name. */
  moved: string[]
  /** Files kept beside a different file of the same name in the Main Account. */
  renamed: { from: string; to: string }[]
  /** Files the Main Account already held with the same content. */
  same: string[]
  /** Lines added to the Main Account's `MEMORY.md`. */
  indexLines: number
  /** Where the emptied Account folder went. */
  trashed?: string
  why?: string
}

/**
 * The memory file a link in `MEMORY.md` points at, with its `#fragment`: the target resolved against the memory
 * folder (`a.md`, `./a.md`, `../memory/a.md` and `a.md#section` all name `a.md`). Null for a link with a scheme, an
 * absolute path, or a file outside the memory folder; also for one in a folder inside it, unless `nested`.
 */
export function memoryLink(target: string, nested = false): { file: string; fragment: string } | null {
  const at = target.indexOf('#')
  const path = at < 0 ? target : target.slice(0, at)
  const fragment = at < 0 ? '' : target.slice(at)
  if (!path || path.startsWith('/') || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) return null
  const resolved = posix.normalize(posix.join('project/memory', path))
  if (posix.dirname(resolved) === 'project/memory') return { file: posix.basename(resolved), fragment }
  return nested && resolved.startsWith('project/memory/')
    ? { file: resolved.slice('project/memory/'.length), fragment }
    : null
}

/**
 * ADR-0144: a Markdown link from its `](` on: the target (`<...>`, or without spaces and with paired parentheses, or a
 * file name with spaces as people write it), then its title.
 */
const LINK =
  /\]\(\s*(<[^<>\n]*>|(?:\\.|[^\s()\\]|\((?:\\.|[^\s()\\])*\))+|[^\n()<>"']+\.md(?:#[^\s()]*)?)(\s+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?\s*\)/g

/** ADR-0144: a link target as the file name it stands for: no angle brackets, no escapes. */
function plainTarget(target: string): string {
  const bare = target.replace(/^<(.*)>$/, '$1').replace(/\\([!-/:-@[-`{-~])/g, '$1')
  const at = bare.indexOf('#')
  const [path, fragment] = at < 0 ? [bare, ''] : [bare.slice(0, at), bare.slice(at)]
  try {
    return decodeURIComponent(path).replaceAll('#', '%23') + fragment
  } catch {
    return bare
  }
}

const linkTarget = (file: string, fragment: string): string =>
  /[\s()<>\\%#]/.test(file)
    ? `<${file.replace(/[<>\\%#]/g, (c) => encodeURIComponent(c))}${fragment}>`
    : `${file}${fragment}`

/**
 * An index with every link to a renamed file pointing at its new name (its `#fragment` kept), in one pass over the
 * links, each resolved against the memory folder, so one rename never feeds another.
 */
export function rewriteLinks(text: string, renamed: ReadonlyMap<string, string>): string {
  if (!renamed.size) return text
  return text.replace(LINK, (all, target: string, title = '') => {
    for (const read of [target, plainTarget(target)]) {
      const link = memoryLink(read, true)
      const to = link && renamed.get(link.file.replaceAll('%23', '#'))
      // WHY: a link to a file that keeps its name stays as written; another spelling would be one more line.
      if (to === link?.file.replaceAll('%23', '#')) return all
      if (to) return `](${linkTarget(to, link!.fragment)}${title})`
    }
    return all
  })
}

/** A memory file as read once: what a fold copies, and what it checks the folder against before it goes. */
interface NoteRead {
  data: Buffer
  hash: string
  atime: Date
  mtime: Date
}

/** A memory note larger than this is not moved (Claude Code keeps them to a few KB). */
const MAX_NOTE_BYTES = 4 * 1024 * 1024

/** Every entry of a memory folder, read once without following a link; or why sideby leaves the folder alone. */
async function readFolder(
  dir: string,
): Promise<{ names: string[]; files: Map<string, NoteRead> } | { why: string }> {
  const names = (await readdir(dir)).filter((n) => n !== '.DS_Store').sort()
  const files = new Map<string, NoteRead>()
  for (const n of names) {
    const p = join(dir, n)
    const st = await lstat(p)
    if (!st.isFile())
      return {
        why: `${p} is ${st.isSymbolicLink() ? 'a link' : 'not a file'}; sideby moves only folders of plain files and left this one as it is`,
      }
    if (st.size > MAX_NOTE_BYTES) return { why: `${p} is too large to move` }
    const data = await readNoFollow(p)
    if (!data) return { why: `${p} cannot be read` }
    files.set(n, { data, hash: sha256(data), atime: st.atime, mtime: st.mtime })
  }
  return { names, files }
}

/** The bytes of a regular file, opened without following a link; null when that fails. */
async function readNoFollow(p: string): Promise<Buffer | null> {
  const res = await readRegularFile(p, { maxBytes: MAX_NOTE_BYTES })
  return res.ok ? res.data : null
}

/**
 * Writes a new file at `path` and never over one: the bytes go to a temp file beside it (fsynced, times set), which is
 * then hard-linked to `path` (that fails when the name is taken) and removed. A write that fails partway leaves only
 * the temp file, which is removed, so a retry finds the name free.
 */
async function writeNew(
  path: string,
  note: NoteRead,
  write: (fh: FileHandle, data: Buffer) => Promise<void>,
): Promise<void> {
  const tmp = join(dirname(path), `.${basename(path)}.sideby-${randomBytes(6).toString('hex')}.tmp`)
  const fh = await open(tmp, 'wx', 0o644)
  try {
    try {
      await write(fh, note.data)
      await fh.sync()
    } finally {
      await fh.close()
    }
    await utimes(tmp, note.atime, note.mtime)
    await link(tmp, path)
  } finally {
    await rm(tmp, { force: true })
  }
}

const hashOf = async (p: string) => {
  const data = await readNoFollow(p)
  return data ? sha256(data) : null
}

/** `into` with every line of `from` it does not hold yet (trailing spaces ignored), in order; and how many. */
export function mergeIndex(into: string, from: string): { text: string; added: number } {
  const have = new Set(into.split('\n').map((l) => l.trimEnd()))
  const add: string[] = []
  for (const line of from.split('\n')) {
    const l = line.trimEnd()
    if (!l.trim() || have.has(l)) continue
    have.add(l)
    add.push(l)
  }
  if (!add.length) return { text: into, added: 0 }
  const base = into.length && !into.endsWith('\n') ? `${into}\n` : into
  return { text: `${base}${add.join('\n')}\n`, added: add.length }
}

/**
 * ADR-0144: what adding the lines of `from` that the index at `path` lacks would write at its end, and how many lines
 * that is; or why sideby leaves the index alone: a link, too large with them, or one file with a second name (a hard
 * link), which would change too. `planned` is what the index will hold by then, for a merge that only looks.
 */
export async function indexAddition(
  path: string,
  from: string,
  planned?: string,
): Promise<{ st: Stats | null; ours: string; data: string; added: number } | { why: string }> {
  const st = await lstatOrNull(path)
  if (st && !st.isFile()) return { why: `${path} is a link or not a file; sideby left the index as it is` }
  const ours = planned ?? (st ? await readSmallFile(path, MAX_INDEX_BYTES) : '')
  if (ours === undefined) return { why: `${path} cannot be read or is too large` }
  const merged = mergeIndex(ours, from)
  if (!merged.added) return { st, ours, data: '', added: 0 }
  if (st && st.nlink > 1)
    return {
      why: `${path} shares its file with another name (a hard link), which would change too; make it a file of its own (copy it, then put the copy in its place)`,
    }
  const data = st || ours ? merged.text.slice(ours.length) : from
  if (Buffer.byteLength(ours) + Buffer.byteLength(data) > MAX_INDEX_BYTES)
    return { why: `${path} would grow past 1 MB; shorten it first` }
  return { st, ours, data, added: merged.added }
}

/**
 * ADR-0081, ADR-0144: puts the lines of `from` that the index at `path` lacks at its end, and never writes over what is
 * there: a missing index is made whole under a free name (`writeNew`), an existing one is only appended to, so what
 * another session writes meanwhile stays. It reads the index again after each try, because a session that rewrites the
 * whole file at that moment drops the added lines. Answers how many lines were added, or why it could not.
 * `adding` is internal, for tests: it runs after a read and before the write.
 */
export async function addToIndex(
  path: string,
  from: string,
  adding?: () => Promise<void>,
): Promise<{ added: number; why?: string }> {
  let added = 0
  for (let i = 0; ; i++) {
    const add = await indexAddition(path, from)
    if ('why' in add) return { added, why: add.why }
    if (!add.added) return { added }
    if (i === 4) return { added, why: `${path} keeps changing while sideby adds to it; run it again` }
    const data = Buffer.from(add.data)
    await adding?.()
    try {
      if (!add.st) {
        const at = new Date()
        await writeNew(path, { data, hash: '', atime: at, mtime: at }, (fh, d) => fh.writeFile(d))
      } else {
        const fh = await openWriteNoFollow(path, { append: true, mode: 0o644 })
        try {
          const now = await fh.stat()
          if (!now.isFile() || now.nlink > 1) continue
          // WHY: a session may just have left a last line without its line break, or added these very lines.
          if ((await readSmallFile(path, MAX_INDEX_BYTES)) !== add.ours) continue
          // WHY: `write` may take only part of it; `writeFile` goes on until all of it is there.
          await fh.writeFile(data)
          await fh.sync()
        } finally {
          await fh.close()
        }
      }
      added = Math.max(added, add.added)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code !== 'EEXIST' && code !== 'ENOENT')
        return { added, why: `${path} could not be written (${code})` }
    }
  }
}

export interface FoldInput {
  /** The Main Account's folder (`~/.claude`). */
  mainDir: string
  account: Account
  project: string
  trash: Trash
  /** Internal, for tests: runs after every copy is checked and before the Account's files are taken out. */
  afterCopy?: () => Promise<void>
  /** Internal, for tests: writes a copy's bytes into its temp file (default: all of them). */
  write?: (fh: FileHandle, data: Buffer) => Promise<void>
  /** Internal, for tests: runs after a file is renamed into the stage and before it is hashed there. */
  staged?: (name: string) => Promise<void>
}

/** The folder beside an Account's `memory` that holds the files being taken out, until they go to the trash. */
export const FOLD_STAGE = 'memory-folded-by-sideby'

/**
 * A stage left by a fold that stopped halfway: each plain file goes back into the memory folder where its name is
 * free (never over a file there); the stage is removed once empty, else the Project is left for the user.
 */
async function recoverStage(src: string, stage: string): Promise<string | null> {
  const st = await lstatOrNull(stage)
  if (!st) return null
  if (!st.isDirectory() || st.isSymbolicLink())
    return `${stage} is a link or not a folder; sideby left it as it is`
  for (const n of await readdir(stage)) {
    if ((await lstatOrNull(join(stage, n)))?.isFile()) await moveNoClobber(join(stage, n), join(src, n))
  }
  return rmdir(stage).then(
    () => null,
    () => `${stage} still holds files whose names are taken in ${src}; move them by hand`,
  )
}

const fail = (project: string, why: string, part: Partial<FoldOutcome> = {}): FoldOutcome => ({
  project,
  status: 'failed',
  moved: [],
  renamed: [],
  same: [],
  indexLines: 0,
  ...part,
  why,
})

/**
 * Folds one Project's memory of `account` into the Main Account (ADR-0081). When the Main Account has no memory for
 * it, the folder moves whole. Otherwise every file is read once, and copied in from that read (temp file, fsync, then
 * a hard link to its name, so never over another file and never half-written; times kept): a file the Main Account
 * holds with the same content counts as there, one with other content is kept as `<name>.<account>.md` (a name
 * neither folder uses), and `MEMORY.md` gets the Account's lines it lacks, with links to renamed files rewritten in
 * one pass. Then each file read is taken out on its own: renamed into a stage beside the memory folder, hashed there,
 * and kept out only when it still holds what was copied (else renamed back). The stage goes to the trash, and the
 * memory folder is removed only when empty, so a file written meanwhile is never trashed: it stays for the next fold.
 */
export async function foldProject(input: FoldInput): Promise<FoldOutcome> {
  const { account, project } = input
  const accountDir = account.dir
  const srcParent = join(accountDir, 'projects', project)
  const src = join(srcParent, 'memory')
  const stage = join(srcParent, FOLD_STAGE)
  // A fold that stopped after its last file left `memory/` gone or empty: recreate it so the stage can be put back.
  if ((await realFolder(srcParent)) === true && !(await lstatOrNull(src)) && (await lstatOrNull(stage)))
    await mkdir(src).catch(() => {})
  for (const p of [join(accountDir, 'projects'), srcParent, src])
    if ((await realFolder(p)) !== true)
      return fail(project, `${p} is a link or not a folder; sideby left it as it is`)
  await assertInside(accountDir, src)
  await assertInside(accountDir, join(stage, 'x'))
  const leftover = await recoverStage(src, stage)
  if (leftover) return fail(project, leftover)
  let main: string
  try {
    main = await realpath(input.mainDir)
  } catch {
    return fail(project, `${input.mainDir} does not exist`)
  }
  const dstParent = join(main, 'projects', project)
  const dst = join(dstParent, 'memory')
  for (const p of [join(main, 'projects'), dstParent, dst])
    if ((await realFolder(p)) === false)
      return fail(project, `${p} is a link or not a folder; sideby left it as it is`)
  const read = await readFolder(src)
  if ('why' in read) return fail(project, read.why)
  const { names, files } = read
  const accountName = account.name.replace(/[^A-Za-z0-9._-]/g, '-')

  // The Main Account has no memory for this Project: the folder moves whole (one rename takes whatever it holds).
  if ((await realFolder(dst)) === null) {
    await mkdir(dstParent, { recursive: true, mode: 0o700 })
    if ((await realFolder(dstParent)) !== true) return fail(project, `${dstParent} is a link or not a folder`)
    await assertInside(main, dst)
    try {
      await rename(src, dst)
      return { project, status: 'moved', moved: names, renamed: [], same: [], indexLines: 0 }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EXDEV')
        return fail(project, `${src} could not be moved (${(err as NodeJS.ErrnoException).code ?? 'error'})`)
      await mkdir(dst, { mode: 0o700 })
    }
  }

  await assertInside(main, join(dst, MEMORY_INDEX))
  // Where each file goes, decided before anything is written: a kept name is free in both folders and among the
  // names this fold already gave out.
  const plan: { from: string; to: string; copy: boolean }[] = []
  const taken = new Set<string>()
  for (const n of names) {
    if (n === MEMORY_INDEX) continue
    const note = files.get(n)!
    let pick: { to: string; copy: boolean } | null = null
    for (let i = 0; i <= 50 && !pick; i++) {
      const to = i === 0 ? n : altName(n, accountName, i)
      if (taken.has(to) || (i > 0 && files.has(to))) continue
      const there = await lstatOrNull(join(dst, to))
      if (!there) pick = { to, copy: true }
      else if (there.isFile() && (await hashOf(join(dst, to))) === note.hash) pick = { to, copy: false }
    }
    if (!pick) return fail(project, `no free name for ${n} in ${dst}`)
    taken.add(pick.to)
    plan.push({ from: n, ...pick })
  }
  const moved = plan.filter((x) => x.to === x.from && x.copy).map((x) => x.from)
  const same = plan.filter((x) => x.to === x.from && !x.copy).map((x) => x.from)
  const renamed = plan.filter((x) => x.to !== x.from).map(({ from, to }) => ({ from, to }))
  const sofar = { moved, renamed, same }
  const write = input.write ?? ((fh: FileHandle, data: Buffer) => fh.writeFile(data))
  for (const x of plan) {
    if (!x.copy) continue
    try {
      await writeNew(join(dst, x.to), files.get(x.from)!, write)
    } catch (err) {
      return fail(
        project,
        `${join(dst, x.to)} could not be written (${(err as NodeJS.ErrnoException).code ?? 'error'}); nothing was left under that name`,
        sofar,
      )
    }
  }

  let indexLines = 0
  const index = files.get(MEMORY_INDEX)
  if (index) {
    if (index.data.length > MAX_INDEX_BYTES)
      return fail(project, `${join(src, MEMORY_INDEX)} is too large`, sofar)
    const text = rewriteLinks(index.data.toString('utf8'), new Map(renamed.map((r) => [r.from, r.to])))
    const wrote = await addToIndex(join(dst, MEMORY_INDEX), text)
    if (wrote.why) return fail(project, wrote.why, { ...sofar, indexLines: wrote.added })
    indexLines = wrote.added
  }

  for (const x of plan)
    if ((await hashOf(join(dst, x.to))) !== files.get(x.from)!.hash)
      return fail(project, `${join(dst, x.to)} does not match ${join(src, x.from)} after copying`, {
        ...sofar,
        indexLines,
      })
  await input.afterCopy?.()

  // Each file read is taken out on its own: renamed into the stage (one atomic step, so a write by its name after it
  // makes a new file in the memory folder), then kept out only when it still holds what was copied or merged.
  try {
    await mkdir(stage, { mode: 0o700 })
  } catch (err) {
    return fail(project, `${stage} could not be made (${(err as NodeJS.ErrnoException).code ?? 'error'})`, {
      ...sofar,
      indexLines,
    })
  }
  const back: string[] = []
  const stuck: string[] = []
  for (const n of names) {
    try {
      await rename(join(src, n), join(stage, n))
    } catch {
      continue // gone meanwhile: its copy is in the Main Account
    }
    await input.staged?.(n)
    if ((await hashOf(join(stage, n))) === files.get(n)!.hash) continue
    // Changed after the read: back into the memory folder, never over a file there. When a new file took its name, it
    // goes back as `<name>.changed.md` (the next free one), so the stage keeps only files that match their copies.
    let to: string | null = null
    for (let i = 0; i <= 50 && to === null; i++) {
      const name = i === 0 ? n : altName(n, 'changed', i)
      const how = await moveNoClobber(join(stage, n), join(src, name))
      if (how === 'moved') to = name
      else if (how === 'error') break
    }
    if (to === null) stuck.push(n)
    else back.push(to === n ? n : `${n} (as ${to})`)
  }
  if (stuck.length) {
    // An unchecked file cannot go back: nothing goes to the trash, the verified files go back too.
    await recoverStage(src, stage)
    return fail(
      project,
      `${stuck.join(', ')} changed while sideby moved ${stuck.length === 1 ? 'it' : 'them'} and could not be put back in ${src}; ${stuck.length === 1 ? 'it is' : 'they are'} in ${stage}, move ${stuck.length === 1 ? 'it' : 'them'} back by hand`,
      { ...sofar, indexLines },
    )
  }
  const leftInStage = (await readdir(stage).catch(() => [] as string[])).length
  let trashed: string | undefined
  if (leftInStage) {
    const gone = await input.trash(stage)
    if (!gone.ok) {
      await recoverStage(src, stage)
      return fail(
        project,
        `the files are in the main account, but ${gone.why}; they stay in ${account.ref} too`,
        {
          ...sofar,
          indexLines,
        },
      )
    }
    trashed = gone.to
  } else await rmdir(stage).catch(() => {})
  const emptied = await rmdir(src).then(
    () => true,
    () => false,
  )
  const result = { project, moved, renamed, same, indexLines, ...(trashed ? { trashed } : {}) }
  if (emptied && !back.length) return { ...result, status: 'merged' }
  return {
    ...result,
    status: 'partial',
    why: back.length
      ? `${back.join(', ')} changed while sideby moved ${back.length === 1 ? 'it' : 'them'}, so ${back.length === 1 ? 'it stays' : 'they stay'} in ${account.ref}; the next fix moves ${back.length === 1 ? 'it' : 'them'}`
      : `new memory appeared in ${src} while sideby moved the rest; the next fix moves it`,
  }
}

/** One fold sideby recorded (its state folder; names and counts only, never a file's text). */
export interface FoldRecord {
  account: string
  project: string
  /** Memory files that reached the Main Account, `MEMORY.md` not counted. */
  files: number
  at: string
}

const RECORDS = 'folded.json'
const MAX_RECORDS = 500

/** Every fold sideby recorded, oldest first; a file that cannot be read gives none. */
export async function readFolds(stateDir: string): Promise<FoldRecord[]> {
  const dir = await ownedFolder(stateDir, ['memory'], { create: false }).catch(() => null)
  if (!dir) return []
  const text = await readSmallFile(join(dir, RECORDS), 4 * 1024 * 1024)
  if (text === undefined) return []
  try {
    const v = JSON.parse(text) as { folds?: unknown }
    if (!Array.isArray(v.folds)) return []
    return v.folds.filter(
      (f): f is FoldRecord =>
        !!f &&
        typeof f === 'object' &&
        typeof (f as FoldRecord).account === 'string' &&
        typeof (f as FoldRecord).project === 'string' &&
        typeof (f as FoldRecord).files === 'number' &&
        typeof (f as FoldRecord).at === 'string',
    )
  } catch {
    return []
  }
}

async function recordFolds(stateDir: string, add: readonly FoldRecord[]): Promise<void> {
  if (!add.length) return
  const dir = await ownedFolder(stateDir, ['memory'], { create: true, private: true })
  if (!dir) return
  const folds = [...(await readFolds(stateDir)), ...add].slice(-MAX_RECORDS)
  await writeFileAtomic(join(dir, RECORDS), `${JSON.stringify({ version: 1, folds }, null, 2)}\n`, 0o600)
}

export interface MemoryDoctorContext {
  mainDir: string
  stateDir: string
  /** The Account's Live Sessions, or why sideby cannot tell (`claudeLiveRuns`). Pass `{ fresh: true }` before destructive writes. */
  liveRuns: (account: Account, opts?: { fresh?: boolean }) => Promise<LiveRuns>
  /** The Session Label of one of them (`cc002 · knip cleanup · 61230c3d`). */
  label: (account: Account, run: LiveRun) => string
  trash: Trash
  now: () => Date
  /** Shortens a path for a message (`~/…`). */
  show: (p: string) => string
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
/** The first three of a list, then `…`. */
const firstOf = (xs: readonly string[]) => `${xs.slice(0, 3).join(', ')}${xs.length > 3 ? ', …' : ''}`

/** Which of `projects` wait for a Live Session of `account`, each as `<project> (<Session Label>, …)`; or why unknown. */
async function waitingProjects(
  ctx: MemoryDoctorContext,
  account: Account,
  projects: readonly string[],
  fresh = false,
): Promise<{ waiting: Map<string, string> } | { unknown: string }> {
  const running = await ctx
    .liveRuns(account, fresh ? { fresh: true } : undefined)
    .catch((err): LiveRuns => ({ unknown: (err as Error).message || 'an error' }))
  if ('unknown' in running) return running
  const live = await liveProjects(running.runs)
  const waiting = new Map<string, string>()
  for (const p of projects) {
    const runs = live.get(p)
    if (runs) waiting.set(p, `${p} (${runs.map((r) => ctx.label(account, r)).join(', ')})`)
  }
  return { waiting }
}

/** Every Project of `account` with memory of its own, folded unless a Live Session of the Account works in it. */
export async function foldAccount(ctx: MemoryDoctorContext, account: Account): Promise<FixResult> {
  const { list } = await accountMemories(account.dir)
  if (!list.length) return { ok: true, message: `${account.ref} keeps no memory of its own now` }
  // Read again here, never taken from the check: a session may have started or ended since.
  const live = await waitingProjects(
    ctx,
    account,
    list.map((m) => m.project),
    true,
  )
  if ('unknown' in live)
    return {
      ok: false,
      message: `sideby cannot tell which sessions of ${account.ref} are running (${ctx.show(live.unknown)}), so it moved nothing of ${account.ref}; run the fix again in a moment`,
      params: { form: 'unknown' },
    }
  const outcomes: FoldOutcome[] = []
  for (const m of list) {
    if (live.waiting.has(m.project)) {
      outcomes.push({
        project: m.project,
        status: 'skipped',
        moved: [],
        renamed: [],
        same: [],
        indexLines: 0,
      })
      continue
    }
    outcomes.push(
      await foldProject({ mainDir: ctx.mainDir, account, project: m.project, trash: ctx.trash }).catch(
        (err) => fail(m.project, (err as Error).message),
      ),
    )
  }
  const done = outcomes.filter((o) => o.status === 'moved' || o.status === 'merged' || o.status === 'partial')
  await recordFolds(
    ctx.stateDir,
    done.map((o) => ({
      account: account.ref,
      project: o.project,
      files: [...o.moved, ...o.renamed.map((r) => r.from), ...o.same].filter((n) => n !== MEMORY_INDEX)
        .length,
      at: ctx.now().toISOString(),
    })),
  ).catch(() => {})
  const parts: string[] = []
  if (done.length)
    parts.push(`moved ${account.ref}'s memory of ${count(done.length, 'project')} into the main account`)
  const kept = outcomes.flatMap((o) => o.renamed)
  if (kept.length)
    parts.push(
      `kept ${count(kept.length, 'file')} that differed under a new name (${firstOf(kept.map((r) => r.to))})`,
    )
  const where = [...new Set(done.map((o) => o.trashed).filter((t): t is string => !!t))]
  if (where.length) parts.push(`the moved files went to ${where.map((w) => ctx.show(w)).join(', ')}`)
  const waits = [...live.waiting.values()]
  if (waits.length)
    parts.push(
      `left ${count(waits.length, 'project')} while a session of ${account.ref} works there: ${waits.join(', ')}; run the fix again once it ends`,
    )
  const failed = outcomes.filter((o) => o.status === 'failed' || o.status === 'partial')
  for (const f of failed) parts.push(`${f.project}: ${ctx.show(f.why ?? 'not moved')}`)
  const message = parts.join('; ') || `nothing to move for ${account.ref}`
  if (failed.length)
    return {
      ok: false,
      message,
      params: {
        form: 'some',
        n: list.length,
        moved: done.length - failed.filter((f) => f.status === 'partial').length,
        left: firstOf(
          outcomes.filter((o) => o.status !== 'moved' && o.status !== 'merged').map((o) => o.project),
        ),
      },
    }
  // Every Project waits for a session: nothing was fixed, and the Panel says which sessions to wait for.
  if (!done.length && waits.length)
    return { ok: false, message, params: { form: 'waiting', waiting: waits.join(', ') } }
  return { ok: true, message }
}

/**
 * Doctor's check of one Claude Account that is not the Main Account (only while config `claude.shareMemory` is on).
 * It reads the Account's Live Sessions to say which Projects wait for one, and offers no Fix when every Project waits
 * or when it cannot tell which sessions run: the Fix would move nothing then.
 */
export async function memoryFindings(ctx: MemoryDoctorContext, account: Account): Promise<CheckResult[]> {
  if (account.family !== 'claude' || account.isMain) return []
  const { list, links } = await accountMemories(account.dir)
  const out: CheckResult[] = []
  if (list.length) {
    const files = list.reduce((n, m) => n + m.files, 0)
    const names = list.map((m) => m.project)
    const n = list.length
    const base = `${account.ref} keeps its own memory for ${count(n, 'project')} (${count(files, 'file')}) that your other Claude accounts do not see`
    const finding = { level: 'warn' as const, item: 'projects/*/memory', code: 'memory.unfolded' }
    const live = await waitingProjects(ctx, account, names)
    if ('unknown' in live)
      out.push({
        ...finding,
        message: `${base}: ${firstOf(names)}; sideby cannot tell which sessions of ${account.ref} are running right now (${ctx.show(live.unknown)}), so it offers no fix yet`,
        hint: `check again in a moment (\`sideby doctor ${account.ref}\`); sideby moves the memory once it can tell which sessions run. Do not move memory files by hand`,
        params: { form: 'unknown', n, projects: firstOf(names) },
        fixable: false,
      })
    else if (live.waiting.size === n) {
      const waits = [...live.waiting.values()].join(', ')
      out.push({
        ...finding,
        message: `${base}, but a session of ${account.ref} works in ${n === 1 ? 'it' : 'each of them'}: ${waits}; it moves once ${n === 1 ? 'that session ends' : 'those sessions end'}`,
        hint: `wait until ${n === 1 ? 'that session ends' : 'those sessions end'}, then run \`sideby doctor ${account.ref} --fix\` (or Fix all in the Panel); do not move memory files by hand`,
        params: { form: 'waiting', n, waiting: waits },
        fixable: false,
      })
    } else {
      const ready = n - live.waiting.size
      const waits = [...live.waiting.values()].join(', ')
      out.push({
        ...finding,
        message: live.waiting.size
          ? `${base}: ${firstOf(names)}; the fix moves ${count(ready, 'project')} now, and these wait until their session ends: ${waits}`
          : `${base}: ${firstOf(names)}`,
        hint: `\`sideby doctor ${account.ref} --fix\` moves it into the main account (shared memory is on); a file that differs is kept beside the main one under a new name, and the moved files go to the trash${live.waiting.size ? '; run it again for the projects that wait once their session ends' : ''}`,
        params: live.waiting.size
          ? { form: 'some', n, ready, waiting: waits }
          : { n, projects: firstOf(names) },
        fixable: true,
        fix: () => foldAccount(ctx, account),
      })
    }
  }
  for (const l of links)
    out.push({
      level: 'warn',
      item: 'projects/*/memory',
      code: 'memory.link',
      message: `${ctx.show(l)} is a link; Claude Code refuses memory writes through a link, and sideby does not follow it`,
      hint: 'replace the link with a real folder (move its files into the main account first), then run `sideby doctor --fix`',
      params: { path: ctx.show(l) },
      fixable: false,
    })
  return out
}

/** The memory files an index links to (`memoryLink`); links to anything else are left out. */
export function indexTargets(text: string): string[] {
  const out = new Set<string>()
  for (const m of text.matchAll(LINK)) {
    const link = memoryLink(plainTarget(m[1]!))
    if (link) out.add(link.file.replaceAll('%23', '#'))
  }
  return [...out]
}

/** One memory folder whose index does not match its files. */
export interface IndexProblem {
  project: string
  /** Files the index links to that are not there. */
  missing: string[]
  /** Memory files the index does not list. */
  unlisted: string[]
}

async function indexProblemsFromList(list: readonly AccountMemory[]): Promise<IndexProblem[]> {
  const results = await mapConcurrent(list, 16, async (m): Promise<IndexProblem | null> => {
    const entries = await readdir(m.dir, { withFileTypes: true }).catch(() => [])
    const files: string[] = []
    for (const e of entries) {
      if (e.isFile()) files.push(e.name)
      else if (!e.isDirectory() && !e.isSymbolicLink() && (await lstatOrNull(join(m.dir, e.name)))?.isFile())
        files.push(e.name)
    }
    const fileSet = new Set(files)
    const notes = files.filter((n) => n !== MEMORY_INDEX && n.endsWith('.md'))
    const text = fileSet.has(MEMORY_INDEX)
      ? await readSmallFile(join(m.dir, MEMORY_INDEX), MAX_INDEX_BYTES)
      : ''
    if (text === undefined) return null
    const targets = indexTargets(text)
    const targetSet = new Set(targets)
    const missing = targets.filter((t) => !fileSet.has(t)).sort()
    const unlisted = notes.filter((n) => !targetSet.has(n)).sort()
    return missing.length || unlisted.length ? { project: m.project, missing, unlisted } : null
  })
  return results.filter((r): r is IndexProblem => r !== null)
}

/** Every memory folder of the Main Account whose `MEMORY.md` lists a missing file or misses a file that is there. */
export async function indexProblems(mainDir: string): Promise<IndexProblem[]> {
  const { list } = await accountMemories(mainDir)
  return indexProblemsFromList(list)
}

function extractLineCwds(lines: readonly string[], out: Set<string>): void {
  for (const line of lines) {
    if (!line.includes('"cwd"')) continue
    try {
      const v = JSON.parse(line) as { cwd?: unknown }
      if (typeof v.cwd === 'string' && v.cwd.startsWith('/')) out.add(v.cwd)
    } catch {
      // a line cut at the 64 KB edge
    }
  }
}

async function hasMatchingExistingCwd(
  candidates: Iterable<string>,
  project: string,
  dirExists: (p: string) => Promise<boolean>,
): Promise<boolean> {
  for (const c of candidates) {
    if (claudeProjectDirName(c) === project && (await dirExists(c))) return true
  }
  return false
}

/**
 * WHY: check whether a session file's first or last 64 KB already confirms the expected project name before reading
 * the rest of the file; falls back to the full 64 KB head+tail scan so mismatches collect the exact same cwd set.
 */
async function checkTranscriptForProject(
  file: string,
  project: string,
  dirExists: (p: string) => Promise<boolean>,
): Promise<{ matched: true } | { matched: false; cwds: string[] }> {
  const out = new Set<string>()
  const opened = await openRegularFile(file)
  if (!opened.ok) return { matched: false, cwds: [] }
  const { handle: fh, stat: st } = opened
  try {
    const size = Math.min(st.size, 64 * 1024)
    if (size === 0) return { matched: false, cwds: [] }
    // WHY: the first 8 KB of a Claude transcript nearly always holds the opening cwd, avoiding a 64 KB + 64 KB read on agreement.
    const probeSize = Math.min(size, 8 * 1024)
    const probeBuf = Buffer.allocUnsafe(probeSize)
    const { bytesRead: probeRead } = await fh.read(probeBuf, 0, probeSize, 0)
    const probeLines = probeBuf.subarray(0, probeRead).toString('utf8').split('\n')
    const headChunk = new Set<string>()
    extractLineCwds(probeLines.slice(0, 40), headChunk)
    if (await hasMatchingExistingCwd(headChunk, project, dirExists)) return { matched: true }

    if (st.size <= size) {
      let allLines = probeLines
      if (probeRead < st.size) {
        const full = Buffer.allocUnsafe(st.size)
        probeBuf.copy(full, 0, 0, probeRead)
        const { bytesRead: restRead } = await fh.read(full, probeRead, st.size - probeRead, probeRead)
        allLines = full
          .subarray(0, probeRead + restRead)
          .toString('utf8')
          .split('\n')
      }
      if (probeRead < st.size && probeLines.length <= 40) {
        extractLineCwds(allLines.slice(0, 40), out)
        if (await hasMatchingExistingCwd(out, project, dirExists)) return { matched: true }
      } else {
        for (const c of headChunk) out.add(c)
      }
      if (allLines.length > 40) {
        const tailCwds = new Set<string>()
        extractLineCwds(allLines.slice(-40), tailCwds)
        if (await hasMatchingExistingCwd(tailCwds, project, dirExists)) return { matched: true }
        for (const c of tailCwds) out.add(c)
      }
      return { matched: false, cwds: [...out] }
    }

    if (probeLines.length <= 40) {
      const fullHead = Buffer.allocUnsafe(size)
      probeBuf.copy(fullHead, 0, 0, probeRead)
      const { bytesRead: restRead } = await fh.read(fullHead, probeRead, size - probeRead, probeRead)
      const headLines = fullHead
        .subarray(0, probeRead + restRead)
        .toString('utf8')
        .split('\n')
      extractLineCwds(headLines.slice(0, 40), out)
      if (await hasMatchingExistingCwd(out, project, dirExists)) return { matched: true }
    } else {
      for (const c of headChunk) out.add(c)
    }

    const tailBuf = Buffer.allocUnsafe(size)
    const { bytesRead: tailRead } = await fh.read(tailBuf, 0, size, st.size - size)
    const tailLines = tailBuf.subarray(0, tailRead).toString('utf8').split('\n')
    const tailCwds = new Set<string>()
    extractLineCwds(tailLines.slice(-40), tailCwds)
    if (await hasMatchingExistingCwd(tailCwds, project, dirExists)) return { matched: true }
    for (const c of tailCwds) out.add(c)
    return { matched: false, cwds: [...out] }
  } catch {
    return { matched: false, cwds: [...out] }
  } finally {
    await fh.close().catch(() => {})
  }
}

/** A Project folder Claude Code named differently from the name sideby gives the same path. */
export interface NameMismatch {
  account: string
  folder: string
  cwd: string
  derived: string
}

async function nameMismatchesFromMemories(
  accounts: readonly Account[],
  memByDir: ReadonlyMap<string, AccountMemory[]>,
): Promise<NameMismatch[]> {
  const candidates: { account: Account; project: string; folder: string }[] = []
  for (const a of accounts) {
    if (a.family !== 'claude') continue
    for (const m of memByDir.get(a.dir) ?? [])
      candidates.push({ account: a, project: m.project, folder: join(a.dir, 'projects', m.project) })
  }
  const targets: { account: Account; project: string; folder: string; named: string[] }[] = []
  // WHY: scan candidate project dirs in bounded concurrent batches and stop once NAME_CHECK_FOLDERS have sessions.
  for (let offset = 0; offset < candidates.length && targets.length < NAME_CHECK_FOLDERS; offset += 16) {
    const slice = candidates.slice(offset, offset + 16)
    const listings = await Promise.all(
      slice.map((c) =>
        readdir(c.folder).then(
          (ns) => ns.filter((n) => n.endsWith('.jsonl')),
          () => [] as string[],
        ),
      ),
    )
    for (let i = 0; i < slice.length && targets.length < NAME_CHECK_FOLDERS; i++) {
      const named = listings[i]!
      if (named.length) targets.push({ ...slice[i]!, named })
    }
  }
  const dirCache = new Map<string, Promise<boolean>>()
  const dirExists = (p: string): Promise<boolean> => {
    let hit = dirCache.get(p)
    if (!hit) {
      hit = lstatOrNull(p).then((st) => Boolean(st?.isDirectory()))
      dirCache.set(p, hit)
    }
    return hit
  }
  const results = await mapConcurrent(targets, 8, async (t): Promise<NameMismatch | null> => {
    const timed = await mapConcurrent(t.named, 32, async (n) => ({
      n,
      at: (await lstatOrNull(join(t.folder, n)))?.mtimeMs ?? 0,
    }))
    const sessions = timed
      .sort((x, y) => y.at - x.at)
      .slice(0, 3)
      .map((x) => x.n)
    // WHY: a folder agrees if any of its 3 newest sessions agrees, so check the newest session first and skip the rest on match.
    const first = await checkTranscriptForProject(join(t.folder, sessions[0]!), t.project, dirExists)
    if (first.matched) return null
    const rest =
      sessions.length > 1
        ? await Promise.all(
            sessions.slice(1).map((s) => checkTranscriptForProject(join(t.folder, s), t.project, dirExists)),
          )
        : []
    if (rest.some((r) => r.matched)) return null
    const seen = new Set<string>(first.cwds)
    for (const r of rest) if (!r.matched) for (const c of r.cwds) seen.add(c)
    for (const c of seen) {
      if (await dirExists(c)) {
        return { account: t.account.ref, folder: t.project, cwd: c, derived: claudeProjectDirName(c) }
      }
    }
    return null
  })
  return results.filter((r): r is NameMismatch => r !== null)
}

/**
 * Whether Claude Code still names Project folders the way sideby does (ADR-0081). Claude Code names a session's
 * folder after the session's working folder, by the same rule as its memory folder; a folder that holds memory and
 * session files none of whose `cwd`s (first and last records, folders that still exist) names it means the rule
 * changed. The three newest session files of up to 40 folders are looked at, and a folder counts only when none of
 * them agrees.
 */
export async function nameMismatches(accounts: readonly Account[]): Promise<NameMismatch[]> {
  const dirs = [...new Set(accounts.filter((a) => a.family === 'claude').map((a) => a.dir))]
  const entries = await Promise.all(
    dirs.map(async (dir) => [dir, (await accountMemories(dir)).list] as const),
  )
  return nameMismatchesFromMemories(accounts, new Map(entries))
}

/** Doctor's warnings about the Main Account's memory (only while config `claude.shareMemory` is on); never `fail`. */
export async function mainMemoryFindings(
  ctx: Pick<MemoryDoctorContext, 'mainDir' | 'show'>,
  accounts: readonly Account[],
): Promise<Finding[]> {
  const out: Finding[] = []
  // WHY: scan each Claude account's memory folders once and run index + name-mismatch checks in parallel.
  const dirs = [...new Set([ctx.mainDir, ...accounts.filter((a) => a.family === 'claude').map((a) => a.dir)])]
  const memByDir = new Map(
    await Promise.all(dirs.map(async (dir) => [dir, (await accountMemories(dir)).list] as const)),
  )
  const [bad, odd] = await Promise.all([
    indexProblemsFromList(memByDir.get(ctx.mainDir) ?? []),
    nameMismatchesFromMemories(accounts, memByDir),
  ])
  if (bad.length) {
    const say = (p: IndexProblem) =>
      `${p.project} (${[
        p.missing.length
          ? `lists missing ${p.missing.slice(0, 2).join(', ')}${p.missing.length > 2 ? ', …' : ''}`
          : '',
        p.unlisted.length
          ? `does not list ${p.unlisted.slice(0, 2).join(', ')}${p.unlisted.length > 2 ? ', …' : ''}`
          : '',
      ]
        .filter(Boolean)
        .join('; ')})`
    out.push({
      level: 'warn',
      account: 'claude:main',
      item: 'memory',
      code: 'memory.index',
      message: `the memory index (MEMORY.md) of ${bad.length} ${bad.length === 1 ? 'project' : 'projects'} in the main account does not match its files: ${bad.slice(0, 3).map(say).join(', ')}${bad.length > 3 ? ', …' : ''}`,
      hint: 'Claude reads only what MEMORY.md lists. Ask Claude in that project to tidy its memory index, or edit MEMORY.md in that folder; two accounts writing at the same moment can overwrite it',
      params: { n: bad.length, projects: firstOf(bad.map((p) => p.project)) },
      source: 'core',
      fixable: false,
    })
  }
  if (odd.length) {
    const first = odd[0]!
    out.push({
      level: 'warn',
      account: 'claude:main',
      item: 'memory',
      code: 'memory.name-mismatch',
      message: `Claude Code named the folder of ${ctx.show(first.cwd)} "${first.folder}" (${first.account}), but sideby would name it "${first.derived}"${odd.length > 1 ? ` (and ${odd.length - 1} more)` : ''}: Claude Code may have changed how it names project folders, so shared memory may land in another folder than Claude Code's own`,
      hint: 'turn shared memory off with `sideby memory off --yes` until sideby is updated (`sideby update`); the memory already in the main account stays',
      params: { path: ctx.show(first.cwd), folder: first.folder, derived: first.derived },
      source: 'core',
      fixable: false,
    })
  }
  return out
}

/** What `sideby memory` and the Panel show (spec §3.44). */
export interface MemoryStatus {
  /** Config `claude.shareMemory`. */
  on: boolean
  /** The Main Account's folder that holds every Project's memory (`~/.claude/projects`). */
  main: string
  /** Folds Doctor recorded, newest last. */
  folded: FoldRecord[]
  /** The folder asked about and where its memory goes; only while on. */
  dir?: { path: string; name?: string; memory?: string; why?: string }
  /** Each Project with memory in the Main Account or of an Account's own; only while on. */
  projects?: {
    name: string
    /** Files in the Main Account's memory folder. */
    main: number
    /** Accounts that keep memory of their own for it: files Doctor would fold. */
    pending: { account: string; files: number }[]
    /** Files Doctor folded into the Main Account, per Account. */
    folded: { account: string; files: number }[]
  }[]
}

/** `sideby memory` (spec §3.44): reads no Account folder while the setting is off. */
export async function memoryStatus(
  opts: {
    mainDir: string
    stateDir: string
    /** Asked only while on: finding the Accounts reads the Host folders. */
    accounts: () => Promise<readonly Account[]>
  },
  on: boolean,
  cwd?: string,
): Promise<MemoryStatus> {
  const folded = await readFolds(opts.stateDir)
  const main = join(opts.mainDir, 'projects')
  if (!on) return { on, main, folded }
  const projects = new Map<string, NonNullable<MemoryStatus['projects']>[number]>()
  const entry = (name: string) => {
    let e = projects.get(name)
    if (!e) {
      e = { name, main: 0, pending: [], folded: [] }
      projects.set(name, e)
    }
    return e
  }
  const [mainMem, nonMainMems, dirInfo] = await Promise.all([
    accountMemories(opts.mainDir),
    opts.accounts().then((all) => {
      const others = all.filter((a) => a.family === 'claude' && !a.isMain)
      return Promise.all(others.map(async (a) => ({ a, mem: await accountMemories(a.dir) })))
    }),
    cwd !== undefined
      ? Promise.all([memoryTarget(opts.mainDir, cwd), realpath(cwd).catch(() => cwd)])
      : Promise.resolve(null),
  ])
  for (const m of mainMem.list) entry(m.project).main = m.files
  for (const { a, mem } of nonMainMems) {
    for (const m of mem.list) entry(m.project).pending.push({ account: a.ref, files: m.files })
  }
  for (const f of folded) {
    if (!projects.has(f.project)) continue
    const e = entry(f.project)
    const had = e.folded.find((x) => x.account === f.account)
    if (had) had.files += f.files
    else e.folded.push({ account: f.account, files: f.files })
  }
  let dir: MemoryStatus['dir']
  if (dirInfo) {
    const [t, real] = dirInfo
    dir = t.status === 'ok' ? { path: real, name: t.name, memory: t.dir } : { path: real, why: t.why }
  }
  return {
    on,
    main,
    folded,
    ...(dir ? { dir } : {}),
    projects: [...projects.values()].sort((a, b) => a.name.localeCompare(b.name)),
  }
}
