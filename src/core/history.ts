// Session History (spec §3.33, ADR-0042): every Session of every Account, grouped by Project and searchable. The
// History Index keeps what the Family readers parse; this module keeps it in step with the Hosts' files and answers
// listings, searches, one Session's messages and the tool-output scan. Read-only towards every Host directory.
import { lstatSync, statSync } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { type HistoryFile, type HistoryReader, historyReader } from '../families/history.ts'
import { cutText, SESSION_TEXT_MAX } from '../families/shared/history-text.ts'
import type { Runtime } from '../runtime.ts'
import type { Account } from '../types.ts'
import { UserError } from './errors.ts'
import { isHandoffBoilerplatePrompt } from './handoff-title.ts'
import {
  DAY_GROUPS,
  dayGroup,
  GROUP_BYS,
  type GroupBy,
  type GroupItem,
  orderGroups,
} from './history-group.ts'
import {
  type Filters,
  HistoryIndex,
  isSqliteBusy,
  type Outline,
  type PutItem,
  type SessionInput,
  type SessionRow,
} from './history-index.ts'
import { livingProjects, ProjectResolver, projectNames, projectsNamed } from './history-project.ts'
import {
  accountLabels,
  hostResumeArgs,
  type LiveSessionsResult,
  liveKey,
  referenceText,
} from './live-sessions.ts'
import type { ProjectCategories } from './project-categories.ts'
import { closedAsOf, closedKey, sleeps } from './session-closed.ts'
import { readHandoffChains } from './session-handoffs.ts'
import { callWeight, type RankedSkill, rankFollowUps } from './skill-follow-ups.ts'

// The Project helpers live in history-project.ts; `projectsNamed` stays importable from here.
export { projectsNamed }

export type IndexState = 'building' | 'ready' | 'off' | 'unavailable'

export interface HistorySource {
  account: string
  accountLabel: string
  family: string
  /** Sessions stored for the Account. */
  sessions: number
  /** Record files found. */
  files: number
  /** Record files that could not be read. */
  failed: number
  /** Why the Account has no Sessions or could not be listed, in plain words. */
  note?: string
  /** The same reason as a code: no record files, records without a conversation, a folder that could not be read,
   * or a Family sideby reads no history for. */
  reason?: 'empty' | 'no-conversation' | 'unreadable' | 'unsupported'
}

export interface HistorySession {
  account: string
  accountLabel: string
  family: string
  sessionId: string
  title: string
  titleFrom: string
  project: string
  projectName: string
  cwd: string
  cwdGone?: boolean
  branch?: string
  model?: string
  startedAt: string
  updatedAt: string
  /** ADR-0133: when it was closed, as far as sideby saw it; only with `closed`. */
  closedAt?: string
  messages: number
  script: boolean
  parent?: string
  children: number
  /** The first prompt on one line, when it says more than the title. */
  preview?: string
  snippet?: string
  live: boolean
  transcript: string
  resumeCommand: string
  continueCommand: string
  reference: string
  /** The key of the group the Session is listed under, when the list is grouped. */
  group?: string
  /** `tools` when the words were found only in its tool output (`sideby history --tools`). */
  foundIn?: 'tools'
}

export interface IndexProgress {
  state: IndexState
  /** Files read in the current build, and how many it has to read. */
  progress: { done: number; total: number }
}

export interface HistoryGroup {
  /** The Project path, Category name, Account ref, Family id or day (`today`, `yesterday`, `week`, `month`,
   * `older`); '' for Sessions without one, listed last. */
  key: string
  label: string
  /** Sessions in the group, collapsed or not. */
  sessions: number
  updatedAt: string
  collapsed?: boolean
}

export interface HistoryResult extends IndexProgress {
  sessions: HistorySession[]
  /** Sessions in the paged list: the matches, without those in collapsed groups. */
  total: number
  /** The groups of every match, in order, when `group` is set and not `none`. */
  groups?: HistoryGroup[]
  /** Set when a Plugin sorts Projects into categories: what they are called and which Plugin. */
  categories?: { label: string; from: string }
  sources: HistorySource[]
  problems: string[]
}

export type Since = 'today' | '7d' | '30d' | 'all'

export interface HistoryQuery {
  /** Words, split on white space; every word must match. */
  q?: string
  /** A Project path, or a Project name as `history projects` shows it. */
  project?: string
  family?: string
  /** An Account ref or Alias. */
  account?: string
  since?: Since
  /** ADR-0133: only Sessions that ended, by when they were closed; `since` then counts from there. */
  closed?: boolean
  scripts?: boolean
  /** A Project Category: only Sessions in its Projects. */
  category?: string
  /** List the Sessions under group headers; `none` (the default) lists them as one. */
  group?: GroupBy
  /** Group keys whose Sessions are counted but left out of the page. */
  collapsed?: string[]
  /** List only this many Sessions of each group, except of those in `expanded`. */
  perGroup?: number
  expanded?: string[]
  limit?: number
  offset?: number
}

const DAY = 86_400_000
// WHY: a closing time can be up to a minute early (session-closed.ts), and a host still writes its record while it ends.
const CLOSED_SLACK_MS = 2 * 60_000
/** How old a Session is when its age has halved its search score; older ones go on falling, more slowly. */
const RECENCY = 30 * DAY
const SYNC_EVERY_MS = 10_000
const PLACES_CHECK_EVERY_MS = 60_000
const SYMLINK_CACHE_TTL_MS = 60_000
const SYMLINK_CACHE_MAX = 4096
const GONE_CHECK_BATCH = 256
// WHY: a new rule for removed folders must reach every stored one once; raise this when ProjectResolver changes.
const PLACES_RULE = '2'
const PARSE_AT_ONCE = 8
const FIRST_FLUSH_SIZE = 8
const WRITE_BATCH_SIZE = 32
const SHORT_BACKFILL_BATCH = 25
// WHY: built-in readers only descend non-symlink subdirectories under these roots, so resolving the root once per Account avoids thousands of per-subdirectory realpath calls.
const BUILTIN_RECORD_ROOT: Readonly<Record<string, string>> = {
  claude: 'projects',
  codex: 'sessions',
  grok: 'sessions',
  pi: 'sessions',
  agy: 'conversations',
}

interface State {
  key: string
  enabled: boolean
  index?: HistoryIndex
  opening?: Promise<HistoryIndex | undefined>
  syncing?: Promise<void>
  syncScope?: string
  scopedSync: Map<string, number>
  /** Set once the State is replaced: its sync stops and its index closes when the work in flight ends. */
  retired?: boolean
  /** The previous State's close, which this State's index waits for before it opens or deletes the file. */
  after?: Promise<void>
  /** Reads in flight on this State's index; a retired State closes its index only after they end. */
  reads: Set<Promise<unknown>>
  lastSync: number
  placesCheckedAt: number
  goneCursor: number
  built: boolean
  state: IndexState
  done: number
  total: number
  /** Per Account: why it could not be listed, or that it has no Session folder. */
  notes: Map<string, string>
  problems: string[]
  /** Set when the index file could not be opened and an in-memory one is used instead. */
  fallback?: string
  /** The device and inode of the index file this State opened, to notice another process deleting or replacing it. */
  fileId?: string
  dirSymlinkFree: Map<string, boolean>
  dirSymlinkAt: number
  lastHandoffKey?: string
  lastHandoffIds?: ReadonlySet<string>
  backfilling?: Promise<void>
  /** ADR-0135: the names each Session's prompts call, by row id; memory only. */
  calls?: Map<number, { sig: string; names: Map<string, number>; later: Map<string, number> }>
}

const STATES = new Map<string, State>()
/** Per index file: the last close or delete in flight. A new State opens nothing before it ends. */
const BARRIER = new Map<string, Promise<void>>()

/** Makes `work` the barrier of `key` until it ends. */
function fence(key: string, work: Promise<unknown>): Promise<void> {
  const done = work.then(
    () => {},
    () => {},
  )
  BARRIER.set(key, done)
  void done.then(() => {
    if (BARRIER.get(key) === done) BARRIER.delete(key)
  })
  return done
}

/** What a Session id may look like: the Hosts use UUIDs and similar plain names. */
export const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

export const historyIndexPath = (rt: Pick<Runtime, 'paths'>): string =>
  join(rt.paths.stateDir, 'history', 'index.sqlite')

const enabled = (rt: Pick<Runtime, 'config'>): boolean => rt.config.history?.index !== false

/** `dev:ino` of the file at `path`, or '' when there is none. */
function fileIdOf(path: string): string {
  try {
    const st = statSync(path)
    return `${st.dev}:${st.ino}`
  } catch {
    return ''
  }
}

function stateOf(rt: Runtime): State {
  const key = historyIndexPath(rt)
  let s = STATES.get(key)
  // Another sideby process (the Panel, a second command) may have cleared or rebuilt the file: this one then closes
  // its handle on the old file instead of writing into a deleted one, and opens the current file.
  if (s && ((s.fileId && fileIdOf(key) !== s.fileId) || s.enabled !== enabled(rt))) {
    retire(s)
    s = undefined
  }
  if (!s) {
    const after = BARRIER.get(key)
    s = {
      key,
      ...(after ? { after } : {}),
      reads: new Set(),
      scopedSync: new Map(),
      enabled: enabled(rt),
      lastSync: 0,
      placesCheckedAt: 0,
      goneCursor: 0,
      built: false,
      state: 'building',
      done: 0,
      total: 0,
      notes: new Map(),
      problems: [],
      dirSymlinkFree: new Map(),
      dirSymlinkAt: 0,
    }
    STATES.set(key, s)
  }
  return s
}

/**
 * Retires `s`: new calls get a new State, and its index closes once the open, sync and reads in flight on it end;
 * `then` (deleting the file) runs after that, before any new State opens the file.
 */
function retire(s: State, then?: () => Promise<unknown>): Promise<void> {
  s.retired = true
  if (STATES.get(s.key) === s) STATES.delete(s.key)
  return fence(
    s.key,
    (async () => {
      await s.after
      while (s.opening || s.syncing || s.backfilling || s.reads.size)
        await Promise.allSettled([s.opening, s.syncing, s.backfilling, ...s.reads])
      s.index?.close()
      s.index = undefined
      await then?.()
    })(),
  )
}

/** Runs `fn` on the current State, counted as a read so a retire waits for it before it closes the index. */
async function reading<T>(rt: Runtime, fn: (s: State) => Promise<T>): Promise<T> {
  const s = stateOf(rt)
  const p = fn(s)
  s.reads.add(p)
  try {
    return await p
  } finally {
    s.reads.delete(p)
  }
}

async function indexOf(_rt: Runtime, s: State): Promise<HistoryIndex | undefined> {
  if (s.index) return s.index
  s.opening ??= (async () => {
    await s.after
    // A retired State never opens (or deletes) the file again; it only finishes the call that is already waiting.
    if (s.retired) return HistoryIndex.open(':memory:', false)
    if (!s.enabled) {
      await HistoryIndex.remove(s.key).catch((err: Error) => {
        s.fallback = err.message
      })
      return HistoryIndex.open(':memory:', false)
    }
    let why: string | undefined
    let busyLock = false
    const idx = await HistoryIndex.open(s.key, true).catch((err: Error) => {
      if (isSqliteBusy(err)) busyLock = true
      why = err.message
      return undefined
    })
    if (idx) {
      try {
        s.fileId = fileIdOf(s.key) || undefined
        // WHY: an existing on-disk index already has searchable sessions, so start in ready state until a sync finds work.
        if (idx.hasRows()) s.state = 'ready'
        return idx
      } catch (err) {
        idx.close()
        if (isSqliteBusy(err)) busyLock = true
        why = (err as Error).message
      }
    }
    // WHY: do not pin an empty :memory: DB forever on a transient SQLITE_BUSY; leave s.index unset so the next call retries disk.
    if (busyLock) return undefined
    s.fallback = why
      ? `${why}; searching only titles and folders this time`
      : `could not open the History Index at ${s.key}; searching only titles and folders this time. Run \`sideby history index --clear\` to start it again`
    return HistoryIndex.open(':memory:', false)
  })()
  const opening = s.opening
  let idx: HistoryIndex | undefined
  try {
    idx = await opening
  } finally {
    // WHY: always clear s.opening even on unexpected rejection so subsequent calls and retire() never stall on a dead promise.
    if (s.opening === opening) s.opening = undefined
  }
  if (!idx) {
    // WHY: keep state retryable on transient busy lock; mark unavailable only when node:sqlite itself is absent.
    const mod = await import('./history-index.ts').then((m) => m.loadSqlite())
    if (!mod) s.state = 'unavailable'
    return undefined
  }
  s.index = idx
  return idx
}

function scheduleShortBackfill(s: State, idx: HistoryIndex): void {
  if (s.retired || s.backfilling || idx.shortReady) return
  s.backfilling = (async () => {
    // WHY: yield before the first SQLite backfill batch so the initial /api/history response returns immediately.
    await new Promise<void>((r) => setTimeout(r, 250).unref())
    while (!s.retired && s.index === idx && !idx.shortReady) {
      try {
        const step = idx.backfillShortStep(SHORT_BACKFILL_BATCH)
        if (step.done) break
      } catch (err) {
        if (isSqliteBusy(err)) break
        break
      }
      await new Promise<void>((r) => setTimeout(r, 25).unref())
    }
  })()
    .catch(() => {})
    .finally(() => {
      s.backfilling = undefined
    })
}

function kickBackgroundSync(rt: Runtime, s: State, scope: { family?: string } = {}): void {
  if (s.retired) return
  // WHY: defer background sync to the next turn so SWR reads never contend with syncHistory on the response path.
  const handle = setImmediate(() => {
    if (!s.retired)
      syncHistory(rt, scope).catch(() => {
        // WHY: background sync failures are reported on the next listing.
      })
  })
  handle.unref?.()
}

const UNAVAILABLE = `Session History needs Node ${'>='}22.18 with node:sqlite (this is Node ${process.versions.node}); update Node and run the command again`

const SHOW_CACHE_MAX = 6
const SHOW_CACHE_TTL_MS = 120_000
const SHOW_CACHE_MAX_CHARS = 8 * 1024 * 1024
const SHOW_CACHE_FAMILIES = new Set(['claude', 'codex', 'grok', 'pi'])

interface ShowCacheEntry {
  sig: string
  at: number
  messages: ShownMessage[]
}

const SHOW_CACHE = new Map<string, ShowCacheEntry>()

export function clearShowCache(): void {
  SHOW_CACHE.clear()
}
/** Closes the History Index of `rt` (tests), after the open, sync and reads in flight end. */
export function closeHistory(rt: Runtime): Promise<void> {
  SHOW_CACHE.clear()
  const s = STATES.get(historyIndexPath(rt))
  return s ? retire(s) : (BARRIER.get(historyIndexPath(rt)) ?? Promise.resolve())
}

/** Closes the History Index like closeHistory, then deletes its files before any new State opens them. */
async function clearHistory(rt: Runtime): Promise<boolean> {
  const key = historyIndexPath(rt)
  let removed = false
  let failed: unknown
  const remove = async () => {
    removed = await HistoryIndex.remove(key).catch((err: unknown) => {
      failed = err
      return false
    })
  }
  const s = STATES.get(key)
  await (s ? retire(s, remove) : fence(key, (BARRIER.get(key) ?? Promise.resolve()).then(remove)))
  if (failed) throw failed
  return removed
}

async function mapLimit<T>(items: T[], n: number, fn: (t: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]!)
    }),
  )
}

/**
 * Brings the History Index in step with the Hosts' files: lists every Account's record files, forgets the ones that
 * are gone, and reads the new or changed ones, newest first. One sync runs at a time; a call while one runs waits for
 * it. An Account that cannot be listed keeps the Sessions already stored for it.
 */
export async function syncHistory(
  rt: Runtime,
  opts: { force?: boolean; family?: string } = {},
): Promise<void> {
  const s = stateOf(rt)
  const scopeFamily = opts.family && rt.families.has(opts.family) ? opts.family : undefined
  while (s.syncing) {
    if (s.syncScope === undefined || s.syncScope === scopeFamily) return s.syncing
    await s.syncing.catch(() => {})
  }
  const now = Date.now()
  if (!opts.force) {
    if (s.built && now - s.lastSync < SYNC_EVERY_MS) return
    if (scopeFamily && now - (s.scopedSync.get(scopeFamily) ?? 0) < SYNC_EVERY_MS) return
  }
  s.syncScope = scopeFamily
  s.syncing = (async () => {
    const idx = await indexOf(rt, s)
    if (!idx) return
    const allAccounts = (await rt.accounts()).filter((a) => historyReader(a.family, rt.families))
    const accounts = scopeFamily ? allAccounts.filter((a) => a.family === scopeFamily) : allAccounts
    const labels = accountLabels(rt, allAccounts)
    const notes = new Map<string, string>()
    const problems: string[] = []
    const listed = new Map<string, HistoryFile[]>()
    const titleResults = new Map<
      string,
      { ok: true; map: Map<string, string> } | { ok: false; err: unknown }
    >()
    const rootReals = new Map<string, { rootDir: string; prefix: string; real: string }>()
    // WHY: launch list(), host titles() and canonical root realpath concurrently, overlapping SQLite fileSigs() with async filesystem I/O.
    const listWork = Promise.all(
      accounts.map(async (a) => {
        const reader = historyReader(a.family, rt.families)!
        const rootSub = Object.hasOwn(BUILTIN_RECORD_ROOT, a.family)
          ? BUILTIN_RECORD_ROOT[a.family]
          : undefined
        const rootDir = rootSub ? join(a.dir, rootSub) : undefined
        const titleWork = reader.titles
          ? reader.titles(a).then(
              (map) => {
                titleResults.set(a.ref, { ok: true, map })
              },
              (err: unknown) => {
                titleResults.set(a.ref, { ok: false, err })
              },
            )
          : undefined
        const rootWork = rootDir
          ? realpath(rootDir)
              .catch(() => rootDir)
              .then((real) => {
                rootReals.set(a.ref, { rootDir, prefix: rootDir + sep, real })
              })
          : undefined
        try {
          const files = await reader.list(a, problems)
          listed.set(a.ref, files)
          if (!files.length) notes.set(a.ref, 'no session records yet')
        } catch (err) {
          const why = (err as NodeJS.ErrnoException).code ?? (err as Error).message
          notes.set(a.ref, `could not be read (${why})`)
          problems.push(`${a.ref}: could not list its sessions (${why}); check that ${a.dir} is readable`)
        }
        await Promise.all([titleWork, rootWork])
      }),
    )
    const known = idx.fileSigs()
    await listWork
    const refs = new Set(allAccounts.map((a) => a.ref))
    const seen = new Set<string>()
    const todo: { account: Account; file: HistoryFile }[] = []
    // Two Accounts whose record folders (or nested folders such as `subagents`) are links to one folder list the
    // same files: each is kept once, for the first Account that lists it, so a Session is not listed twice.
    // WHY: verify via cached lstat that no ancestor between rootDir and dirname(f.path) is a symlink before using
    // the rootReal shortcut; expire cache periodically so newly added symlinks are still caught.
    if (now - s.dirSymlinkAt > SYMLINK_CACHE_TTL_MS || s.dirSymlinkFree.size > SYMLINK_CACHE_MAX) {
      s.dirSymlinkFree.clear()
      s.dirSymlinkAt = now
    }
    const dirSymlinkFree = s.dirSymlinkFree
    const isSymlinkFreeUnder = (dir: string, rootDir: string): boolean => {
      if (dir === rootDir) return true
      const cached = dirSymlinkFree.get(dir)
      if (cached !== undefined) return cached
      let st: import('node:fs').Stats | undefined
      try {
        st = lstatSync(dir, { throwIfNoEntry: false })
      } catch {
        // WHY: treat unreadable/EACCES dirs as unverified so they fall back to per-dir realpath instead of aborting sync.
        st = undefined
      }
      if (!st || st.isSymbolicLink() || !st.isDirectory()) {
        dirSymlinkFree.set(dir, false)
        return false
      }
      const parent = dirname(dir)
      const ok = parent !== dir && isSymlinkFreeUnder(parent, rootDir)
      dirSymlinkFree.set(dir, ok)
      return ok
    }
    const fallbackDirs = new Set<string>()
    for (const a of accounts) {
      const rootInfo = rootReals.get(a.ref)
      for (const f of listed.get(a.ref) ?? []) {
        const d = dirname(f.path)
        if (!rootInfo || !f.path.startsWith(rootInfo.prefix) || !isSymlinkFreeUnder(d, rootInfo.rootDir))
          fallbackDirs.add(d)
      }
    }
    const resolvedDirs = new Map<string, string>()
    if (fallbackDirs.size) {
      await mapLimit([...fallbackDirs], 32, async (d) => {
        resolvedDirs.set(d, await realpath(d).catch(() => d))
      })
    }
    const owners = new Set<string>()
    for (const a of accounts) {
      const rootInfo = rootReals.get(a.ref)
      for (const f of listed.get(a.ref) ?? []) {
        const d = dirname(f.path)
        const real =
          rootInfo && f.path.startsWith(rootInfo.prefix) && !fallbackDirs.has(d)
            ? join(rootInfo.real, f.path.slice(rootInfo.prefix.length))
            : join(resolvedDirs.get(d) ?? d, basename(f.path))
        if (owners.has(real)) continue
        owners.add(real)
        seen.add(f.path)
        if (known.get(f.path)?.sig !== f.sig) todo.push({ account: a, file: f })
      }
    }
    // A file is forgotten when its Account was listed and no longer has it, or the Account is gone.
    const gonePaths = [...known]
      .filter(([path, k]) => !seen.has(path) && (!refs.has(k.account) || listed.has(k.account)))
      .map(([path]) => path)
    let busy = 0
    if (gonePaths.length) {
      try {
        idx.remove(gonePaths)
      } catch (err) {
        if (isSqliteBusy(err)) busy += gonePaths.length
        else throw err
      }
    }
    todo.sort((x, y) => y.file.mtimeMs - x.file.mtimeMs)
    s.done = 0
    s.total = todo.length
    if (todo.length && !known.size) s.state = 'building'
    const projects = new ProjectResolver()
    const touchedCwds = new Set<string>()
    let failed = 0
    let cut = 0
    let flushedOnce = known.size > 0
    const pendingWrites: PutItem[] = []
    const flushWrites = () => {
      if (!pendingWrites.length || s.retired) return
      const batch = pendingWrites.splice(0, pendingWrites.length)
      try {
        idx.putBatch(batch)
        flushedOnce = true
      } catch (err) {
        // WHY: on SQLITE_BUSY do not retry N times serially (which would freeze the event loop); skip and retry next sync.
        if (isSqliteBusy(err)) {
          busy += batch.length
          return
        }
        for (const item of batch) {
          try {
            idx.put(item.account, item.path, item.sig, item.input)
          } catch {
            busy++
          }
        }
        flushedOnce = true
      }
    }
    await mapLimit(todo, PARSE_AT_ONCE, async ({ account, file }) => {
      if (s.retired) return
      const reader = historyReader(account.family, rt.families)!
      try {
        const parsed = await reader.parse(file, account)
        if (s.retired) return
        let input: SessionInput | undefined
        if (parsed) parsed.parent ??= file.parent
        // A Session id goes into a resume command the user may run, so only plain ids are kept.
        if (parsed && SAFE_ID.test(parsed.sessionId) && (!parsed.parent || SAFE_ID.test(parsed.parent))) {
          let p = await projects.resolve(parsed.cwd, parsed.gitRoot)
          if (p.gone && !(parsed.gitRoot && livingProjects([parsed.gitRoot]).size)) {
            // WHY: a record of a removed worktree still changes, and only the index knows whose worktree it was.
            const known = idx.projectOf(file.path)
            if (known && known !== parsed.cwd) p = await projects.resolve(parsed.cwd, known)
          }
          if (parsed.cwd && !p.gone) touchedCwds.add(parsed.cwd)
          input = {
            account: account.ref,
            accountLabel: labels.get(account.ref) ?? account.ref,
            family: account.family,
            path: file.path,
            sig: file.sig,
            project: p.path,
            cwdGone: p.gone,
            session: parsed,
          }
        }
        if (input && parsed?.cut) cut++
        pendingWrites.push({
          account: account.ref,
          path: file.path,
          sig: file.sig,
          ...(input ? { input } : {}),
        })
        if (pendingWrites.length >= (flushedOnce ? WRITE_BATCH_SIZE : FIRST_FLUSH_SIZE)) flushWrites()
      } catch (err) {
        // A file that vanished mid-read is picked up (or forgotten) by the next sync.
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
          failed++
          try {
            idx.putFailed(account.ref, file.path, file.sig)
          } catch (e) {
            if (isSqliteBusy(e)) busy++
            else throw e
          }
        }
      }
      s.done++
    })
    flushWrites()
    if (s.retired) return
    // An Account given a new name or short command is found by it, also in Sessions read before.
    try {
      idx.relabel(labels)
    } catch (err) {
      if (isSqliteBusy(err)) busy++
      else throw err
    }
    // A folder removed, or made a repository, after its Sessions were read moves them without reading them again.
    // WHY: check live folders (plus newly active cwds) every sync and rotate through already-gone folders in bounded
    // batches so restored workspaces still update on normal refreshes without re-statting thousands of gone paths at once.
    const checkNow = Date.now()
    if (opts.force || !s.placesCheckedAt || checkNow - s.placesCheckedAt >= PLACES_CHECK_EVERY_MS) {
      const allPlaces = idx.places()
      let places = allPlaces
      const newRule = idx.placesRule() !== PLACES_RULE
      if (!opts.force && !newRule && allPlaces.length > 256) {
        const liveOrTouched = allPlaces.filter((pl) => !pl.gone || touchedCwds.has(pl.cwd))
        const gone = allPlaces.filter((pl) => pl.gone && !touchedCwds.has(pl.cwd))
        const goneSlice: typeof allPlaces = []
        if (gone.length) {
          const start = s.goneCursor % gone.length
          const take = Math.min(GONE_CHECK_BATCH, gone.length)
          for (let j = 0; j < take; j++) goneSlice.push(gone[(start + j) % gone.length]!)
          s.goneCursor = (start + take) % gone.length
        }
        places = [...liveOrTouched, ...goneSlice]
      }
      const moves: { cwd: string; from: string; to: string; gone: boolean }[] = []
      for (let i = 0; i < places.length; i++) {
        const place = places[i]!
        // WHY: a worktree's repository is known only while it is there, so the stored one stays after it is removed.
        const p = await projects.resolve(place.cwd, place.project)
        if (p.path && (p.path !== place.project || p.gone !== place.gone))
          moves.push({ cwd: place.cwd, from: place.project, to: p.path, gone: p.gone })
        if ((i & 511) === 511) await new Promise<void>((r) => setImmediate(r))
      }
      try {
        for (const m of moves) {
          idx.moveProject(m.cwd, m.from, m.to, m.gone)
          await new Promise<void>((r) => setImmediate(r))
        }
        if (newRule) idx.setPlacesRule(PLACES_RULE)
      } catch (err) {
        if (!isSqliteBusy(err)) throw err
        busy++
      }
      s.placesCheckedAt = Date.now()
    }
    if (cut)
      problems.push(
        `${cut} session${cut === 1 ? ' has' : 's have'} more than ${SESSION_TEXT_MAX / 1024 / 1024} MB of text; only the start of each is searchable`,
      )
    if (busy)
      problems.push(
        `${busy} session${busy === 1 ? '' : 's'} could not be saved to the search index (another sideby may be updating it); they are added on the next refresh`,
      )
    if (failed)
      problems.push(
        `${failed} session file${failed === 1 ? '' : 's'} could not be read; they are tried again once they change`,
      )
    // ADR-0121: compute the Handoff title plan once so setHostTitles skips only resolvable hops and applyHandoffTitlePlan reuses it.
    const handoffChains = await readHandoffChains(rt.paths.stateDir).catch(() => [])
    const hostTitleMaps = handoffChains.length
      ? [...titleResults.values()].flatMap((tr) => (tr.ok ? [tr.map] : []))
      : undefined
    const chainsSig = handoffChains
      .map(
        (c) =>
          `${c.dirName ?? ''}:${c.length}:${c.title ?? ''}:${c.map((h) => `${h.sessionId}:${h.injectedTitle ?? ''}`).join(',')}`,
      )
      .join('|')
    const titlesSig = [...titleResults.entries()]
      .map(([ref, tr]) => `${ref}:${tr.ok ? tr.map.size : 'e'}`)
      .join('|')
    const handoffKey = `${idx.version}\0${chainsSig}\0${titlesSig}`
    const needHandoffPlan = handoffChains.length > 0 && (opts.force || handoffKey !== s.lastHandoffKey)
    let handoffPlan = needHandoffPlan ? idx.planHandoffTitles(handoffChains, hostTitleMaps) : undefined
    const skipIds = handoffPlan ? handoffPlan.ids : handoffChains.length ? s.lastHandoffIds : undefined
    const verBeforeHostTitles = idx.version
    for (const a of accounts) {
      if (!listed.has(a.ref)) continue
      const tr = titleResults.get(a.ref)
      if (!tr) continue
      if (tr.ok) {
        try {
          idx.setHostTitles(a.ref, tr.map, skipIds)
        } catch (err) {
          if (isSqliteBusy(err)) busy++
          else throw err
        }
      } else
        problems.push(
          `${a.ref}: could not read its session titles (${(tr.err as NodeJS.ErrnoException).code ?? (tr.err as Error).message}); titles fall back to the first prompt`,
        )
    }
    if (!handoffPlan && handoffChains.length > 0 && idx.version !== verBeforeHostTitles)
      handoffPlan = idx.planHandoffTitles(handoffChains, hostTitleMaps)
    if (handoffPlan) {
      try {
        idx.applyHandoffTitlePlan(handoffPlan)
        s.lastHandoffIds = handoffPlan.ids
        s.lastHandoffKey = `${idx.version}\0${chainsSig}\0${titlesSig}`
      } catch (err) {
        if (isSqliteBusy(err)) busy++
        else throw err
      }
    } else if (!handoffChains.length) {
      s.lastHandoffIds = undefined
      s.lastHandoffKey = handoffKey
    }
    if (!idx.shortReady) scheduleShortBackfill(s, idx)
    if (s.fallback) problems.push(s.fallback)
    if (scopeFamily) {
      for (const a of accounts) s.notes.delete(a.ref)
      for (const [k, v] of notes) s.notes.set(k, v)
      s.scopedSync.set(scopeFamily, Date.now())
    } else {
      s.notes = notes
      s.built = true
      s.lastSync = Date.now()
    }
    s.problems = [...new Set(problems)]
    s.state = s.enabled && !s.fallback ? 'ready' : 'off'
  })().finally(() => {
    s.syncing = undefined
    s.syncScope = undefined
  })
  return s.syncing
}

/** How long a listing waits for a first build before it answers with what is built so far. */
export const FIRST_ANSWER_MS = 2_500

/** Waits for `sync` with `wait`; else for at most FIRST_ANSWER_MS while nothing was built yet, then not at all. */
async function settle(s: State, sync: Promise<void>, wait?: boolean): Promise<void> {
  if (wait) return sync
  sync.catch(() => {})
  if (s.built) return
  let timer: NodeJS.Timeout | undefined
  await Promise.race([
    sync.catch(() => {}),
    new Promise<void>((r) => (timer = setTimeout(r, FIRST_ANSWER_MS))),
  ])
  clearTimeout(timer)
}

/** Starts a sync without waiting for it; what is already built answers at once. */
export function syncHistoryInBackground(rt: Runtime): void {
  kickBackgroundSync(rt, stateOf(rt))
}

function progressOf(s: State): IndexProgress {
  return { state: s.state, progress: { done: s.done, total: s.total } }
}

/** ADR-0135: `known: false` when there is no text to look in, so nothing may be called unused. */
export interface SkillCalls {
  known: boolean
  /** By name, only called skills: how often, when their last Session was last active (ms), and `callWeight` summed. */
  calls: Record<string, { count: number; last: number; score: number }>
}

// WHY: a call added to a draft stands mid-line, so any place counts; a path (`src/review`, `/review/x`) and a name in
// quotes do not, and a sentence may end right after one.
const CALL =
  /(?<![\w/.~:$-])(?:\/skill:|[/$])([A-Za-z0-9](?:[\w.:-]{0,126}[\w-])?)(?=[.:]?(?:[\s,;)!?，。、；：）！？]|$))/g
const CODE_BLOCK = /```[\s\S]*?```/g
const SLICE_MS = 8

/** ADR-0136: the same calls, only those after each Session's first prompt, ranked. */
export interface FollowUps {
  known: boolean
  ranked: RankedSkill[]
}

/** What each Session a person started called, in slices, so it never holds up another answer for long. */
async function calledIn(idx: HistoryIndex, s: State) {
  const had = s.calls ?? new Map()
  const next: NonNullable<State['calls']> = new Map()
  const out: { at: number; names: Map<string, number>; later: Map<string, number> }[] = []
  let since = performance.now()
  for (const { id, sig, at } of idx.own()) {
    let one = had.get(id)
    if (one?.sig !== sig) {
      if (performance.now() - since > SLICE_MS) {
        await new Promise((r) => setImmediate(r))
        since = performance.now()
      }
      const names = new Map<string, number>()
      const later = new Map<string, number>()
      const { prompts: said, first } = idx.called(id)
      const prompts = said.replace(CODE_BLOCK, (b) => ' '.repeat(b.length))
      const start = said.startsWith(first) ? said.indexOf('\n', first.length) : said.indexOf('\n')
      for (const m of prompts.matchAll(CALL)) {
        names.set(m[1]!, (names.get(m[1]!) ?? 0) + 1)
        // WHY: spec §3.62 ranks follow-ups by calls that start a line.
        if (start >= 0 && m.index > start && prompts[m.index - 1] === '\n')
          later.set(m[1]!, (later.get(m[1]!) ?? 0) + 1)
      }
      one = { sig, names, later }
    }
    next.set(id, one)
    out.push({ at, ...one })
  }
  s.calls = next
  return out
}

const withCalls = <T>(
  rt: Runtime,
  opts: { sync?: boolean },
  none: T,
  use: (all: Awaited<ReturnType<typeof calledIn>>) => T,
): Promise<T> =>
  reading(rt, async (s) => {
    if (opts.sync) await settle(s, syncHistory(rt))
    const idx = s.enabled ? await indexOf(rt, s) : undefined
    if (!idx?.keepText || !idx.hasRows() || s.state !== 'ready') return none
    return use(await calledIn(idx, s))
  })

/**
 * ADR-0135, ADR-0139: how often a prompt calls each of `names` as `/name`, `$name` or `/skill:name`, in Sessions a
 * person started. From the History Index alone; what each Session held is remembered while the process runs, so a
 * second call reads only the Sessions that changed.
 */
export function skillCalls(
  rt: Runtime,
  names: readonly string[],
  opts: { sync?: boolean; now?: number } = {},
): Promise<SkillCalls> {
  const now = opts.now ?? Date.now()
  return withCalls<SkillCalls>(rt, opts, { known: false, calls: {} }, (all) => {
    const want = new Set(names)
    const calls = new Map<string, { count: number; last: number; score: number }>()
    for (const { at, names: called } of all)
      for (const [name, n] of called) {
        if (!want.has(name)) continue
        const c = calls.get(name)
        calls.set(name, {
          count: (c?.count ?? 0) + n,
          last: Math.max(c?.last ?? 0, at),
          score: (c?.score ?? 0) + n * callWeight(at, now),
        })
      }
    return { known: true, calls: Object.fromEntries(calls) }
  })
}

export const skillFollowUps = (
  rt: Runtime,
  names: readonly string[],
  opts: { sync?: boolean; now?: number } = {},
): Promise<FollowUps> =>
  withCalls<FollowUps>(rt, opts, { known: false, ranked: [] }, (all) => ({
    known: true,
    ranked: rankFollowUps(all, new Set(names), opts.now ?? Date.now()),
  }))

/** True once a first build finished (the Panel then answers without waiting). */
export const historyBuilt = (rt: Runtime): boolean => stateOf(rt).built

async function sourcesOf(
  rt: Runtime,
  s: State,
  idx: HistoryIndex,
  preAccounts?: readonly Account[],
  preLabels?: Map<string, string>,
): Promise<HistorySource[]> {
  const accounts = preAccounts ?? (await rt.accounts())
  const labels = preLabels ?? accountLabels(rt, accounts)
  const counts = idx.counts()
  return accounts.map((a) => {
    const c = counts.get(a.ref) ?? { files: 0, sessions: 0, failed: 0 }
    const out: HistorySource = {
      account: a.ref,
      accountLabel: labels.get(a.ref) ?? a.ref,
      family: a.family,
      sessions: c.sessions,
      files: c.files,
      failed: c.failed,
    }
    const note = s.notes.get(a.ref)
    if (!historyReader(a.family, rt.families)) {
      out.note =
        'sideby cannot read past sessions of this tool yet: its plugin gives no session reader (FamilyDef `history`, see docs/guide/plugins.md)'
      out.reason = 'unsupported'
    } else if (note) {
      out.note = note
      out.reason = note.startsWith('could not') ? 'unreadable' : 'empty'
    } else if (!c.sessions && c.files > c.failed) {
      out.note = 'its records hold no conversation yet'
      out.reason = 'no-conversation'
    }
    return out
  })
}

function sinceMs(since: Since | undefined, now = Date.now()): number | undefined {
  if (!since || since === 'all') return undefined
  if (since === 'today') {
    const d = new Date(now)
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }
  return now - (since === '7d' ? 7 : 30) * DAY
}

const SINCE = new Set(['today', '7d', '30d', 'all'])

/**
 * The query with its time checked and a `~` project made a path, before anything is read, so a bad query fails the
 * same way whether the index is there or not.
 */
function checkQuery<Q extends Pick<HistoryQuery, 'since' | 'project' | 'group'>>(rt: Runtime, q: Q): Q {
  if (q.since !== undefined && !SINCE.has(q.since))
    throw new UserError(`unknown time "${q.since}"; use today, 7d, 30d or all`)
  if (q.group !== undefined && !GROUP_BYS.includes(q.group))
    throw new UserError(`unknown grouping "${q.group}"; use ${GROUP_BYS.join(', ')}`)
  const p = q.project
  if (p === '~' || p?.startsWith('~/')) return { ...q, project: rt.paths.home + p.slice(1) }
  return q
}

async function filtersOf(
  rt: Runtime,
  idx: HistoryIndex,
  q: HistoryQuery,
  cats?: ProjectCategories,
): Promise<Filters> {
  const f: Filters = {}
  if (q.category !== undefined) {
    cats ??= await categoriesOf(rt, namesOf(idx), true)
    if (!cats)
      throw new UserError(
        'no plugin sorts projects into categories; add one (see docs/guide/plugins.md) or filter with --project',
      )
    const name = q.category
    f.projects = [...cats.of].filter(([, c]) => c === name).map(([p]) => p)
    if (!f.projects.length && !cats.problem)
      throw new UserError(`no category named "${name}"; run \`sideby history projects\` to see them`)
  }
  if (q.family) {
    if (!rt.families.has(q.family))
      throw new UserError(`unknown AI "${q.family}"; use one of ${[...rt.families.keys()].join(', ')}`)
    f.family = q.family
  }
  if (q.account) f.account = (await rt.resolve(q.account)).ref
  if (q.project !== undefined) f.project = await resolveProject(idx, q.project, rt.paths.home)
  const since = sinceMs(q.since)
  if (since) f.since = since
  if (q.scripts) f.scripts = true
  return f
}

/**
 * A Project path from a path or a name; an unknown name throws with the names that exist. A path (absolute, or
 * starting with `.` or `~`) is resolved from the current folder and moved up to the Project it is in, so a subfolder,
 * `.` or a worktree finds its repository's Sessions.
 */
async function resolveProject(idx: HistoryIndex, p: string, home: string): Promise<string> {
  if (p === '') return p
  const names = namesOf(idx)
  if (isAbsolute(p) || p === '.' || p === '..' || /^\.{1,2}\//.test(p) || p === '~' || p.startsWith('~/')) {
    const abs = resolve(p === '~' || p.startsWith('~/') ? join(home, p.slice(1)) : p)
    if (names.has(abs)) return abs
    const found = (await new ProjectResolver().resolve(abs)).path
    if (names.has(found)) return found
    for (let dir = abs; dirname(dir) !== dir; dir = dirname(dir)) if (names.has(dir)) return dir
    return abs
  }
  const hit = projectsNamed(names, p)
  if (hit.length === 1) return hit[0]!
  if (hit.length > 1)
    throw new UserError(`"${p}" names ${hit.length} projects (${hit.join(', ')}); give the full path`)
  throw new UserError(`no project named "${p}"; run \`sideby history projects\` to see them`)
}

const SAFE = /^[\w@%+=:,./-]+$/
const shq = (v: string) => (SAFE.test(v) ? v : `'${v.replaceAll("'", "'\\''")}'`)

const SNIPPET_SPAN = 80
/** Occurrences looked at per word: enough to find a place where the words meet, bounded for a long text. */
const SNIPPET_SEEK = 40

/**
 * A snippet of `text`, about 40 characters each side of what was searched: the first place where the most of
 * `words` stand within 80 characters of each other, so two words show together when the text has them together.
 */
export function snippetOf(text: string, words: string[]): string | undefined {
  if (!text || !words.length) return undefined
  // Matched in the text itself: lowercasing can change its length and move every position after it.
  const found = words.map((w) => {
    const re = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
    const at: { index: number; end: number }[] = []
    // One word needs only its first place.
    const seek = words.length > 1 ? SNIPPET_SEEK : 1
    for (let m = re.exec(text); m && at.length < seek; m = re.exec(text)) {
      at.push({ index: m.index, end: m.index + m[0].length })
      if (!m[0].length) re.lastIndex++
    }
    return at
  })
  let best: { at: number; end: number; words: number } | undefined
  for (const start of found.flat().sort((x, y) => x.index - y.index)) {
    let n = 0
    let end = start.end
    for (const at of found) {
      const near = at.find((o) => o.index >= start.index && o.end <= start.index + SNIPPET_SPAN)
      if (!near) continue
      n++
      end = Math.max(end, near.end)
    }
    if (!best || n > best.words) best = { at: start.index, end, words: n }
    if (n === words.length) break
  }
  if (!best) return undefined
  let start = Math.max(0, best.at - 40)
  if (start > 0 && /[\uDC00-\uDFFF]/.test(text[start]!)) start--
  const end = start + cutText(text.slice(start), best.end - start + 40).length
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim()
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`
}

/**
 * How much a match in the title lifts a Session: the whole query in the title most, then every word, then a share
 * of the words. A title is what people remember a Session by, and bm25 over trigrams hardly tells it from a mention.
 */
export function titleBoost(title: string, words: string[], query: string): number {
  const t = title.toLowerCase()
  const n = words.filter((w) => t.includes(w.toLowerCase())).length
  if (!n) return 1
  if (t.includes(query.trim().toLowerCase())) return 8
  return n === words.length ? 5 : 1 + (2 * n) / words.length
}

/** The share of a search score a Session keeps at its age: half at 30 days, a third at 60, never nothing. */
export const recency = (ageMs: number): number => 1 / (1 + Math.max(0, ageMs) / RECENCY)

const NAMES = new WeakMap<HistoryIndex, { version: number; names: Map<string, string> }>()

/** Project names, worked out again only after the index changed. */
function namesOf(idx: HistoryIndex): Map<string, string> {
  const before = idx.version
  const kept = NAMES.get(idx)
  if (kept?.version === before) return kept.names
  const names = projectNames(idx.distinctProjects())
  // WHY: only cache when no cross-process commit intervened while reading distinctProjects().
  if (idx.version === before) NAMES.set(idx, { version: before, names })
  return names
}

/** The command that resumes Session `id` in `account` itself. */
function accountResumeCommand(rt: Runtime, family: string, account: string, id: string): string {
  const custom = historyReader(family, rt.families)?.resumeArgs?.(id)
  const args = custom ? custom.map(shq).join(' ') : hostResumeArgs(family, id)
  return `sideby run ${shq(account)} -- ${args}`
}

const iso = (ms: number) => (ms ? new Date(ms).toISOString() : '')

/** ADR-0132: goes to the session's folder, then resumes it in the Account that holds it; '' for an id no shell may see. */
export function continueCommands(
  rt: Runtime,
  s: { family: string; account: string; sessionId: string; cwd?: string },
  own?: string,
): { resumeCommand: string; continueCommand: string } {
  if (!SAFE_ID.test(s.sessionId)) return { resumeCommand: '', continueCommand: '' }
  const resumeCommand = own ?? accountResumeCommand(rt, s.family, s.account, s.sessionId)
  return {
    resumeCommand,
    continueCommand: s.cwd ? `cd ${shq(s.cwd)} && ${resumeCommand}` : resumeCommand,
  }
}

function toSession(
  rt: Runtime,
  r: SessionRow,
  labels: Map<string, string>,
  names: Map<string, string>,
  extra: { children?: number; snippet?: string; live?: boolean },
): HistorySession {
  const accountLabel = labels.get(r.account) ?? r.accountLabel
  // The Account of this row, not Resume Routing's pick: the same Session may be kept by another Account too.
  const { resumeCommand, continueCommand } = continueCommands(rt, {
    ...r,
    cwd: r.cwdGone ? undefined : r.cwd,
  })
  const out: HistorySession = {
    account: r.account,
    accountLabel,
    family: r.family,
    sessionId: r.sessionId,
    title: r.title,
    titleFrom: r.titleFrom,
    project: r.project,
    projectName: r.project ? (names.get(r.project) ?? r.project) : '',
    cwd: r.cwd,
    startedAt: iso(r.startedAt),
    updatedAt: iso(r.updatedAt),
    messages: r.messages,
    script: r.script,
    children: extra.children ?? 0,
    live: extra.live ?? false,
    transcript: r.path,
    resumeCommand,
    continueCommand,
    reference: referenceText({
      accountLabel,
      sessionId: r.sessionId,
      title: r.title,
      cwd: r.cwd,
      transcript: r.path,
      guessed: false,
      resumeCommand,
    }),
  }
  if (r.cwdGone) out.cwdGone = true
  if (r.branch) out.branch = r.branch
  if (r.model) out.model = r.model
  if (r.parent) out.parent = r.parent
  const first = r.firstPrompt.replace(/\s+/g, ' ').trim()
  if (
    first &&
    !isHandoffBoilerplatePrompt(first) &&
    first !== r.title &&
    !(r.titleFrom === 'prompt' && first.length <= r.title.length)
  )
    out.preview = first.length > 240 ? `${cutText(first, 239)}…` : first
  if (extra.snippet) out.snippet = extra.snippet
  return out
}

/** The words of a search; `"two words"` in double quotes is one phrase, matched as written. */
export const splitWords = (q: string | undefined): string[] =>
  [...(q ?? '').matchAll(/"([^"]*)"?|(\S+)/g)].map((m) => (m[1] ?? m[2] ?? '').trim()).filter(Boolean)

/**
 * Sessions matching `q`, best first (relevance times a recency boost that is half at 30 days), or newest first
 * without words. Answers from what is built; `wait` waits for the current sync first (the CLI's first run).
 * `live` names Sessions running now, as `<account>\0<sessionId>`.
 */
export type CategoriesLookup = (projects: string[]) => Promise<ProjectCategories | undefined>

export async function searchHistory(
  rt: Runtime,
  q: HistoryQuery,
  opts: {
    wait?: boolean
    live?: ReadonlySet<string>
    listed?: EndedFrom
    categories?: CategoriesLookup
  } = {},
): Promise<HistoryResult> {
  const checked = checkQuery(rt, q)
  return reading(rt, (s) => search(rt, s, checked, opts))
}

async function syncScopeFor(
  rt: Runtime,
  q: Pick<HistoryQuery, 'family' | 'account'>,
): Promise<{ family?: string }> {
  if (q.family && rt.families.has(q.family)) return { family: q.family }
  if (q.account) {
    const family = await rt.resolve(q.account).then(
      (a) => a.family,
      () => undefined,
    )
    if (family) return { family }
  }
  return {}
}

/** What `closed` needs to know of the Sessions running now (ADR-0133); without `read`, all Accounts were read. */
export type EndedFrom = Pick<LiveSessionsResult, 'sessions' | 'read' | 'unread' | 'startedAt' | 'chats'>

interface Ended {
  problems: string[]
  /** ADR-0133: when a Session was closed, or its last activity when no listing saw that; undefined while it may still run. */
  when(s: {
    account: string
    sessionId: string
    updatedAt: number
  }): { at: number; known: boolean } | undefined
  /** WHY: looks the Sessions up by the rows of this moment; a row gets another number when its file changes. */
  keep<T extends Outline>(rows: T[]): T[]
}

/**
 * ADR-0133: which Sessions ended, and when. A listing that read a Session's Account decides; for an Account it could
 * not read, a Session last seen running is left out, and the answer says so.
 */
async function endedOf(
  rt: Runtime,
  idx: HistoryIndex,
  f: Filters,
  listed: EndedFrom | undefined,
): Promise<Ended> {
  const { since } = f
  delete f.since
  const startedAt = listed?.startedAt ?? Date.now()
  const kept = await closedAsOf(rt.paths.stateDir, listed, startedAt, listed?.chats)
  const running = new Set(listed?.sessions.map(closedKey))
  const now = Date.now()
  const unread = new Set(listed?.unread ?? [])
  const when: Ended['when'] = (s) => {
    const key = closedKey(s)
    const open = kept.open.get(key)
    const gone = kept.closed.get(key)
    // WHY: another listing may have begun later than this one; what it saw counts.
    if (open && open.at > startedAt) return undefined
    if (
      (running.has(key) && !(gone && (gone.by ?? gone.at) > startedAt)) ||
      (open && (!listed || unread.has(s.account) || sleeps(open, now)))
    )
      return undefined
    const seen = gone?.at
    const known = seen !== undefined && seen >= s.updatedAt - CLOSED_SLACK_MS
    const at = known ? seen : s.updatedAt
    return since && at < since ? undefined : { at, known }
  }
  return {
    problems: [
      ...(kept.problem ? [kept.problem] : []),
      ...(unread.size
        ? [
            `could not check which sessions of ${[...unread].join(', ')} still run, so this list may be wrong for them; run \`sideby sessions\` to see why`,
          ]
        : []),
    ],
    when,
    keep(rows) {
      const keys = idx.keysOf(rows.map((o) => o.id))
      return rows.flatMap((o) => {
        const key = keys.get(o.id)
        const end = key && when({ ...key, updatedAt: o.updatedAt })
        return end ? [{ ...o, updatedAt: end.at }] : []
      })
    },
  }
}

async function search(
  rt: Runtime,
  s: State,
  q: HistoryQuery,
  opts: { wait?: boolean; live?: ReadonlySet<string>; listed?: EndedFrom; categories?: CategoriesLookup },
): Promise<HistoryResult> {
  const scope = await syncScopeFor(rt, q)
  const idx = await indexOf(rt, s)
  if (!idx) {
    const busy = s.state !== 'unavailable'
    if (busy && opts.wait)
      throw new UserError(
        'the History Index is busy in another sideby process; run the command again in a moment',
        {
          code: 'history-busy',
        },
      )
    return {
      sessions: [],
      total: 0,
      sources: [],
      problems: [
        busy ? 'the History Index is busy in another sideby process; refresh in a moment' : UNAVAILABLE,
      ],
      state: busy ? 'building' : 'unavailable',
      progress: { done: 0, total: 0 },
    }
  }
  // WHY: when an on-disk SQLite index already holds rows, answer immediately (SWR) instead of blocking cold starts up to 2.5s.
  if (opts.wait || !idx.hasRows()) await settle(s, syncHistory(rt, scope), opts.wait)
  else {
    kickBackgroundSync(rt, s, scope)
    if (!idx.shortReady) scheduleShortBackfill(s, idx)
  }
  const group = q.group ?? 'none'
  const names = namesOf(idx)
  const cats = await categoriesOf(
    rt,
    names,
    q.category !== undefined || group === 'category',
    opts.categories,
  )
  const f = await filtersOf(rt, idx, q, cats)
  const ended = q.closed ? await endedOf(rt, idx, f, opts.listed) : undefined
  const words = splitWords(q.q)
  const limit = Math.max(1, Math.min(q.limit ?? 50, 500))
  const offset = Math.max(0, q.offset ?? 0)
  const accounts = await rt.accounts()
  const labels = accountLabels(rt, accounts)
  let rows: SessionRow[]
  let total: number
  let groups: HistoryGroup[] | undefined
  const groupOf = new Map<number, string>()
  const pageOf = (ids: number[]) => {
    const byId = new Map(idx.rows(ids).map((r) => [r.id, r]))
    return ids.map((id) => byId.get(id)!).filter(Boolean)
  }
  if (words.length || group !== 'none' || ended) {
    let items: GroupItem[]
    if (words.length) {
      const now = Date.now()
      const hits = ended ? ended.keep(idx.match(words, f)) : idx.match(words, f)
      // WHY: match() already returns Outline fields from its sessions join, eliminating a second outlineOf() SQL round-trip.
      items = hits.map((h) => ({
        id: h.id,
        updatedAt: h.updatedAt,
        project: h.project,
        account: h.account,
        family: h.family,
        // ADR-0133: closed Sessions stay in the order they were closed; the words only choose among them.
        score: ended
          ? h.updatedAt
          : h.relevance * titleBoost(h.title, words, q.q ?? '') * recency(now - h.updatedAt),
      }))
    } else
      items = (ended ? ended.keep(idx.outline(f)) : idx.outline(f)).map((o) => ({ ...o, score: o.updatedAt }))
    if (group === 'none') {
      items.sort((a, b) => b.score - a.score || b.id - a.id)
      total = items.length
      rows = pageOf(items.slice(offset, offset + limit).map((h) => h.id))
    } else {
      const collapsed = new Set(q.collapsed ?? [])
      const now = new Date()
      const living = group === 'project' ? livingProjects(items.map((o) => o.project)) : new Set<string>()
      const keyOf = (o: Outline): string =>
        group === 'project'
          ? living.has(o.project)
            ? o.project
            : ''
          : group === 'category'
            ? (cats?.of.get(o.project) ?? '')
            : group === 'account'
              ? o.account
              : group === 'family'
                ? o.family
                : dayGroup(o.updatedAt, now)
      const ordered = orderGroups(items, keyOf, collapsed, group === 'day' ? DAY_GROUPS : undefined, {
        per: q.perGroup,
        expanded: new Set(q.expanded ?? []),
      })
      total = ordered.items.length
      const page = ordered.items.slice(offset, offset + limit)
      for (const it of page) groupOf.set(it.id, it.group)
      rows = pageOf(page.map((it) => it.id))
      groups = ordered.groups.map((g) => {
        const out: HistoryGroup = {
          key: g.key,
          label: groupLabel(rt, group, g.key, names, labels),
          sessions: g.sessions,
          updatedAt: iso(g.updatedAt),
        }
        if (collapsed.has(g.key)) out.collapsed = true
        return out
      })
    }
  } else {
    ;({ rows, total } = idx.recent(f, limit, offset))
  }
  if (ended) rows = rows.filter((r) => ended.when(r))
  const children = idx.children(rows)
  const sessions = rows.map((r) => {
    let snippet: string | undefined
    if (words.length && idx.keepText) {
      const of = (id: number) => {
        const t = idx.text(id)
        return snippetOf(t.prompts, words) ?? snippetOf(t.replies, words)
      }
      snippet = of(r.id)
      // Matched by a subagent Session only: show what that one said, so the row says why it is listed.
      if (!snippet && (children.get(r.id) ?? 0) > 0) {
        const child = idx.childMatch(r, words)
        if (child !== undefined) snippet = of(child)
      }
    }
    const out = toSession(rt, r, labels, names, {
      children: children.get(r.id) ?? 0,
      ...(snippet ? { snippet } : {}),
      live: !ended && (opts.live?.has(liveKey(r.account, r.sessionId)) ?? false),
    })
    const g = groupOf.get(r.id)
    if (g !== undefined) out.group = g
    const end = ended?.when(r)
    if (end?.known) out.closedAt = iso(end.at)
    return out
  })
  const result: HistoryResult = {
    sessions,
    total,
    sources: await sourcesOf(rt, s, idx, accounts, labels),
    problems: [...s.problems, ...(cats?.problem ? [cats.problem] : []), ...(ended?.problems ?? [])],
    ...progressOf(s),
  }
  if (groups) result.groups = groups
  if (rt.projectCategoriesFrom)
    result.categories = { label: cats?.label ?? '', from: rt.projectCategoriesFrom }
  return result
}

/** The Project Categories of every Project in the index, asked of the Plugin only when `need` is set. */
async function categoriesOf(
  rt: Runtime,
  names: Map<string, string>,
  need: boolean,
  lookup?: CategoriesLookup,
): Promise<ProjectCategories | undefined> {
  if (!need || !rt.projectCategoriesFrom) return undefined
  const list = [...names.keys()].filter(Boolean)
  return lookup ? lookup(list) : rt.projectCategories(list)
}

const DAY_LABELS: Record<string, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  week: 'Last 7 days',
  month: 'Last 30 days',
  older: 'Older',
}

/** The English label of a group; the Panel shows its own words for days and for the group without a key. */
function groupLabel(
  rt: Runtime,
  group: GroupBy,
  key: string,
  names: Map<string, string>,
  labels: Map<string, string>,
): string {
  if (group === 'day') return DAY_LABELS[key] ?? key
  if (key === '')
    return group === 'category' ? 'No category' : group === 'project' ? 'Other folders' : 'Other'
  if (group === 'project') return names.get(key) ?? key
  if (group === 'account') return labels.get(key) ?? key
  if (group === 'family') return rt.families.get(key)?.title ?? key
  return key
}

export interface ProjectEntry {
  project: string
  name: string
  sessions: number
  updatedAt: string
  gone?: boolean
  /** Its Project Category, when a Plugin sorts Projects into categories. */
  category?: string
}

/** ADR-0133: the Projects of these Sessions only, the one with the last closed first. */
function projectsIn<P extends { project: string; sessions: number; updatedAt: number }>(
  rows: Outline[],
  all: P[],
): P[] {
  const counts = new Map<string, { sessions: number; updatedAt: number }>()
  for (const o of rows) {
    const c = counts.get(o.project) ?? { sessions: 0, updatedAt: 0 }
    counts.set(o.project, { sessions: c.sessions + 1, updatedAt: Math.max(c.updatedAt, o.updatedAt) })
  }
  return all
    .flatMap((p) => (counts.has(p.project) ? [{ ...p, ...counts.get(p.project)! }] : []))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

/** Every Project with its number of Sessions, most recent first. */
export async function historyProjects(
  rt: Runtime,
  q: Pick<HistoryQuery, 'family' | 'account' | 'since' | 'scripts' | 'closed'> = {},
  opts: { wait?: boolean; listed?: EndedFrom; categories?: CategoriesLookup } = {},
): Promise<
  {
    projects: ProjectEntry[]
    categories?: { label: string; from: string }
    problems?: string[]
  } & IndexProgress
> {
  q = checkQuery(rt, q)
  return reading(rt, async (s) => {
    const scope = await syncScopeFor(rt, q)
    const idx = await indexOf(rt, s)
    if (!idx) {
      if (s.state !== 'unavailable') {
        if (opts.wait)
          throw new UserError(
            'the History Index is busy in another sideby process; run the command again in a moment',
            { code: 'history-busy' },
          )
        return {
          projects: [],
          problems: ['the History Index is busy in another sideby process; refresh in a moment'],
          ...progressOf(s),
        }
      }
      throw new UserError(UNAVAILABLE, { code: 'history-unavailable' })
    }
    if (opts.wait || !idx.hasRows()) await settle(s, syncHistory(rt, scope), opts.wait)
    else kickBackgroundSync(rt, s, scope)
    const f = await filtersOf(rt, idx, q)
    const ended = q.closed ? await endedOf(rt, idx, f, opts.listed) : undefined
    const list = ended ? projectsIn(ended.keep(idx.outline(f)), idx.projects(f)) : idx.projects(f)
    const names = namesOf(idx)
    const cats = await categoriesOf(rt, names, true, opts.categories)
    const allProblems = [...s.problems, ...(cats?.problem ? [cats.problem] : []), ...(ended?.problems ?? [])]
    // WHY: wait-mode CLI callers must see a retryable busy error rather than an empty exit-0 list when writes failed on SQLITE_BUSY.
    if (
      opts.wait &&
      !list.length &&
      s.problems.some((p) => p.includes('could not be saved to the search index'))
    )
      throw new UserError(
        'the History Index is busy in another sideby process; run the command again in a moment',
        { code: 'history-busy' },
      )
    return {
      ...(cats ? { categories: { label: cats.label, from: cats.owner } } : {}),
      ...(allProblems.length ? { problems: allProblems } : {}),
      projects: list.map((p) => {
        const e: ProjectEntry = {
          project: p.project,
          name: p.project ? (names.get(p.project) ?? p.project) : '',
          sessions: p.sessions,
          updatedAt: iso(p.updatedAt),
        }
        if (p.gone) e.gone = true
        const c = cats?.of.get(p.project)
        if (c) e.category = c
        return e
      }),
      ...progressOf(s),
    }
  })
}

export interface ShownMessage {
  n: number
  role: 'user' | 'assistant' | 'tool'
  text: string
  at?: string
  tool?: string
}

export interface HistoryShow {
  session: HistorySession
  messages: ShownMessage[]
  /** Pass as `before` for the messages before these; absent when these start at the first one. */
  before?: number
}

/** ADR-0150: what the History Index says of `id` as it stands: nothing is created, brought up to date or read of a record. */
export async function historyRows(rt: Runtime, id: string): Promise<SessionRow[]> {
  return reading(rt, async (s) => {
    if (!s.index && !(await stat(s.key).catch(() => undefined))) return []
    return (await indexOf(rt, s))?.find(id) ?? []
  })
}

/**
 * One Session's messages, oldest first: the newest `limit` (default 200) before message `before`. `id` is the
 * Session id or its first eight characters or more.
 */
export async function historyShow(
  rt: Runtime,
  id: string,
  opts: { before?: number; limit?: number; account?: string } = {},
): Promise<HistoryShow> {
  return reading(rt, (s) => show(rt, s, id, opts))
}

async function show(
  rt: Runtime,
  s: State,
  id: string,
  opts: { before?: number; limit?: number; account?: string },
): Promise<HistoryShow> {
  const idx = await indexOf(rt, s)
  if (!idx) throw new UserError(UNAVAILABLE, { code: 'history-unavailable' })
  const account = opts.account ? (await rt.resolve(opts.account)).ref : undefined
  const lookup = () => idx.find(id).filter((r) => !account || r.account === account)
  let found = lookup()
  if (!found.length) {
    await syncHistory(rt, { force: true })
    found = lookup()
  }
  if (!found.length)
    throw new UserError(
      `no session "${id}"${account ? ` in ${account}` : ''}; run \`sideby history\` to find its id`,
    )
  const ids = new Set(found.map((r) => `${r.account} ${r.sessionId}`))
  if (ids.size > 1) {
    const accounts = new Set(found.map((r) => r.account))
    throw new UserError(
      `"${id}" matches ${ids.size} sessions (${[...ids].slice(0, 5).join(', ')}); ${accounts.size > 1 && new Set(found.map((r) => r.sessionId)).size === 1 ? 'add --account <account> to pick one' : 'give more of the id'}`,
    )
  }
  // The same Session kept by two Accounts (a shared folder) reads the same file; take the newest.
  const r = found.sort((a, b) => b.updatedAt - a.updatedAt)[0]!
  const reader = historyReader(r.family, rt.families)
  if (!reader)
    throw new UserError(
      `sideby cannot read ${r.family} sessions: its plugin gives no session reader (FamilyDef \`history\`, see docs/guide/plugins.md)`,
    )
  const limit = Math.max(1, Math.min(opts.limit ?? 200, 2000))
  let window: ShownMessage[] | undefined
  let fileSig: string | undefined
  if (SHOW_CACHE_FAMILIES.has(r.family)) {
    const st = await stat(r.path).catch(() => undefined)
    if (st?.isFile()) {
      fileSig = `${st.size}:${st.mtimeMs}:${st.ino}`
      const hit = SHOW_CACHE.get(r.path)
      if (hit && hit.sig === fileSig && Date.now() - hit.at < SHOW_CACHE_TTL_MS) {
        const end =
          opts.before !== undefined
            ? Math.min(hit.messages.length, Math.max(0, opts.before - 1))
            : hit.messages.length
        window = hit.messages.slice(Math.max(0, end - limit), end)
      }
    }
  }
  if (!window) {
    // WHY: ring buffer keeps the last `limit` messages in O(N), while caching full message list on initial open makes "Load earlier" instant.
    const ring: ShownMessage[] = new Array(limit)
    let ringLen = 0
    let ringPos = 0
    let n = 0
    const collectAll = fileSig !== undefined && opts.before === undefined
    let allMsgs: ShownMessage[] | undefined = collectAll ? [] : undefined
    let allChars = 0
    const onMsg = (raw: {
      origin?: string
      role: 'user' | 'assistant' | 'tool'
      text: string
      at?: string
      tool?: string
    }) => {
      const { origin: _, ...m } = raw
      n++
      if (opts.before !== undefined && n >= opts.before) return false
      const item: ShownMessage = { n, ...m }
      ring[ringPos] = item
      ringPos = (ringPos + 1) % limit
      if (ringLen < limit) ringLen++
      if (allMsgs) {
        allChars += item.text.length + 32
        if (allChars > SHOW_CACHE_MAX_CHARS) allMsgs = undefined
        else allMsgs.push(item)
      }
    }
    try {
      if (reader.scanMessages) {
        await reader.scanMessages(r.path, onMsg)
      } else {
        for await (const m of reader.messages(r.path)) {
          if (onMsg(m) === false) break
        }
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      // Forget the gone file now, so the list refreshed after this error no longer shows it.
      if (code === 'ENOENT') {
        SHOW_CACHE.delete(r.path)
        try {
          idx.remove([r.path])
        } catch {}
      }
      throw new UserError(
        `could not read ${r.path} (${code ?? (err as Error).message}); the Host may have removed it, run \`sideby history\` again`,
        code === 'ENOENT' ? { code: 'session-gone' } : {},
      )
    }
    if (allMsgs && fileSig) {
      if (SHOW_CACHE.size >= SHOW_CACHE_MAX && !SHOW_CACHE.has(r.path)) {
        const oldest = SHOW_CACHE.keys().next().value
        if (oldest !== undefined) SHOW_CACHE.delete(oldest)
      }
      SHOW_CACHE.set(r.path, { sig: fileSig, at: Date.now(), messages: allMsgs })
    }
    window = ringLen < limit ? ring.slice(0, ringLen) : [...ring.slice(ringPos), ...ring.slice(0, ringPos)]
  }
  const labels = accountLabels(rt, await rt.accounts())
  const names = namesOf(idx)
  const out: HistoryShow = {
    session: toSession(rt, r, labels, names, { children: idx.children([r]).get(r.id) ?? 0 }),
    messages: window,
  }
  if (window[0] && window[0].n > 1) out.before = window[0].n
  return out
}

export interface IndexInfo extends IndexProgress {
  enabled: boolean
  path: string
  files: number
  sessions: number
  bytes: number
  sources: HistorySource[]
  cleared?: boolean
}

async function sizeOf(path: string): Promise<number> {
  let n = 0
  for (const p of [path, `${path}-wal`])
    n += await stat(p).then(
      (st) => st.size,
      () => 0,
    )
  return n
}

/** The History Index's state; with `clear` it is deleted first (and rebuilt by the next listing when on). */
export async function historyIndexInfo(
  rt: Runtime,
  opts: { clear?: boolean; wait?: boolean; rebuild?: boolean } = {},
): Promise<IndexInfo> {
  const cleared = opts.clear ? await clearHistory(rt) : undefined
  // Cleared without a rebuild (the CLI): nothing is opened again, so the command ends and the file stays deleted
  // until the next listing builds it.
  if (opts.clear && opts.rebuild === false)
    return {
      enabled: enabled(rt),
      path: historyIndexPath(rt),
      state: enabled(rt) ? 'building' : 'off',
      progress: { done: 0, total: 0 },
      files: 0,
      sessions: 0,
      bytes: 0,
      sources: [],
      cleared: cleared ?? false,
    }
  return reading(rt, async (s) => {
    const sync = syncHistory(rt)
    if (opts.wait) await sync
    else sync.catch(() => {})
    const idx = await indexOf(rt, s)
    const sources = idx ? await sourcesOf(rt, s, idx) : []
    const out: IndexInfo = {
      enabled: s.enabled,
      path: historyIndexPath(rt),
      ...progressOf(s),
      files: sources.reduce((n, x) => n + x.files, 0),
      sessions: sources.reduce((n, x) => n + x.sessions, 0),
      bytes: s.enabled ? await sizeOf(historyIndexPath(rt)) : 0,
      sources,
    }
    if (cleared !== undefined) out.cleared = cleared
    return out
  })
}

/**
 * A snippet when every word appears, case-insensitively, in the Session's tool calls and tool results, else
 * undefined. Only the reader's tool text is searched, never the record's other fields; nothing read is kept.
 */
async function findWords(
  reader: HistoryReader,
  path: string,
  words: string[],
  signal?: AbortSignal,
): Promise<string | undefined> {
  const missing = new Set(words.map((w) => w.toLowerCase()))
  let snippet: string | undefined
  try {
    for await (const text of reader.toolText(path)) {
      if (signal?.aborted) return undefined
      if (!text) continue
      const low = text.toLowerCase()
      for (const w of missing) {
        if (!low.includes(w)) continue
        missing.delete(w)
        snippet ??= snippetOf(text, [w]) ?? w
      }
      if (!missing.size) return snippet ?? ''
    }
  } catch {
    // A file that went away or cannot be read is skipped.
  }
  return undefined
}

export interface ToolHit {
  session: HistorySession
  snippet: string
}

/**
 * Reads the record files of the Sessions in scope, newest first, for `words` anywhere in them (tool output included),
 * and yields each Session in which every word appears. Nothing read is kept. Stops when `signal` aborts.
 */
export async function* scanToolOutput(
  rt: Runtime,
  q: HistoryQuery,
  opts: {
    signal?: AbortSignal
    skip?: ReadonlySet<string>
    live?: ReadonlySet<string>
    listed?: EndedFrom
    onProgress?: (done: number, total: number) => void | Promise<void>
  } = {},
): AsyncGenerator<ToolHit> {
  q = checkQuery(rt, q)
  const words = splitWords(q.q)
  if (!words.length) return
  const s = stateOf(rt)
  // Counted as a read for as long as the scan runs, so the index stays open under it.
  let end!: () => void
  const running = new Promise<void>((r) => (end = r))
  s.reads.add(running)
  try {
    yield* scan(rt, s, q, words, opts)
  } finally {
    s.reads.delete(running)
    end()
  }
}

async function* scan(
  rt: Runtime,
  s: State,
  q: HistoryQuery,
  words: string[],
  opts: {
    signal?: AbortSignal
    skip?: ReadonlySet<string>
    live?: ReadonlySet<string>
    listed?: EndedFrom
    onProgress?: (done: number, total: number) => void | Promise<void>
  },
): AsyncGenerator<ToolHit> {
  if (!s.built) await syncHistory(rt)
  const idx = await indexOf(rt, s)
  if (!idx) throw new UserError(UNAVAILABLE, { code: 'history-unavailable' })
  const f = await filtersOf(rt, idx, q)
  const ended = q.closed ? await endedOf(rt, idx, f, opts.listed) : undefined
  const ends = ended && new Map<string, number>()
  if (ended) {
    const tops = ended.keep(idx.outline(f))
    const keys = idx.keysOf(tops.map((o) => o.id))
    for (const o of tops) ends!.set(liveKey(o.account, keys.get(o.id)?.sessionId ?? ''), o.updatedAt)
  }
  const endOf = (x: {
    account: string
    parent: string
    sessionId: string
    updatedAt: number
    script: number
  }) =>
    x.parent && idx.parentOf(x.account, x.parent) === undefined
      ? x.script && !q.scripts
        ? undefined
        : ended?.when(x)?.at
      : ends?.get(liveKey(x.account, x.parent || x.sessionId))
  const all = idx.paths({ ...f, scripts: true })
  const files = ended
    ? all
        .flatMap((x) => {
          const at = endOf(x)
          return at === undefined ? [] : [{ ...x, at }]
        })
        .sort((a, b) => b.at - a.at)
    : all
  const labels = accountLabels(rt, await rt.accounts())
  const names = namesOf(idx)
  // Sessions are known by Account and id: a row is written again (with a new number) when its file changes mid-scan.
  const yielded = new Set<string>()
  let done = 0
  for (const file of files) {
    if (opts.signal?.aborted) return
    if (yielded.has(liveKey(file.account, file.parent || file.sessionId))) {
      opts.onProgress?.(++done, files.length)
      continue
    }
    const reader = historyReader(file.family, rt.families)
    const found = reader ? await findWords(reader, file.path, words, opts.signal) : undefined
    if (opts.signal?.aborted) return
    await opts.onProgress?.(++done, files.length)
    if (found === undefined) continue
    const target = (file.parent && idx.parentOf(file.account, file.parent)) || idx.idOf(file.path)
    const row = target === undefined ? undefined : idx.rows([target])[0]
    if (!row || (row.script && !q.scripts)) continue
    const end = ended?.when(row)
    if (ended && !end) continue
    const key = liveKey(row.account, row.sessionId)
    if (opts.skip?.has(key)) continue
    yielded.add(key)
    yield {
      session: {
        ...toSession(rt, row, labels, names, {
          snippet: found,
          live: !ended && (opts.live?.has(key) ?? false),
        }),
        ...(end?.known ? { closedAt: iso(end.at) } : {}),
      },
      snippet: found,
    }
  }
}
