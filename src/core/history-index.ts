// The History Index (spec §3.33, ADR-0042): a SQLite database in sideby's state folder, through `node:sqlite`, with
// one row per record file and one per Session, and an FTS5 `trigram` table over each Session's title, place, prompts
// and replies. It holds no tool output, injected context or credential; it is rebuilt from the Hosts' files.
import { chmod, lstat, mkdir, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { DatabaseSync, StatementSync } from 'node:sqlite'
import type { ParsedSession, TitleSource } from '../families/history.ts'
import { cutText, titleFromText } from '../families/shared/history-text.ts'
import { UserError } from './errors.ts'
import { openWriteNoFollow } from './fs-safe.ts'
import { isHandoffBoilerplatePrompt, safeArgTitle } from './handoff-title.ts'
import type { HandoffChain } from './session-handoffs.ts'

/** Bumped whenever the tables or what a reader stores changes; an older database is dropped and rebuilt. */
const SCHEMA = 5
const OPEN_BUSY_RETRIES = 3

// WHY: sessions triggers bump meta.sess_gen even when an older schema-5 sideby writes without touching text_short,
// letting newer processes detect skew immediately and fall back + re-backfill instead of serving stale short-word hits.
const SHORT_OBJECTS_DDL = [
  'CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  "CREATE VIRTUAL TABLE IF NOT EXISTS text_short USING fts5(tokens, tokenize = 'unicode61 remove_diacritics 0', detail = 'none', content = '', contentless_delete = 1)",
  "CREATE TRIGGER IF NOT EXISTS sessions_ai AFTER INSERT ON sessions BEGIN INSERT INTO meta(key, value) VALUES('sess_gen', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT); END",
  "CREATE TRIGGER IF NOT EXISTS sessions_au AFTER UPDATE ON sessions BEGIN INSERT INTO meta(key, value) VALUES('sess_gen', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT); END",
  "CREATE TRIGGER IF NOT EXISTS sessions_ad AFTER DELETE ON sessions BEGIN INSERT INTO meta(key, value) VALUES('sess_gen', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT); END",
] as const
const SHORT_REQUIRED_TRIGGERS = ['sessions_ai', 'sessions_au', 'sessions_ad'] as const

function isShortCode(c: number): boolean {
  return (
    (c >= 48 && c <= 57) ||
    (c >= 97 && c <= 122) ||
    (c >= 65 && c <= 90) ||
    (c >= 0x4e00 && c <= 0x9fff) ||
    (c >= 0x3400 && c <= 0x4dbf) ||
    (c >= 0x3041 && c <= 0x3096) ||
    (c >= 0x309d && c <= 0x309f) ||
    (c >= 0x30a1 && c <= 0x30fa) ||
    (c >= 0x30fc && c <= 0x30ff) ||
    (c >= 0xac00 && c <= 0xd7af) ||
    (c >= 0xf900 && c <= 0xfaff)
  )
}

function isShortIndexable(w: string): boolean {
  if (w.length < 1 || w.length > 2) return false
  for (let i = 0; i < w.length; i++) if (!isShortCode(w.charCodeAt(i))) return false
  return true
}

// WHY: integer-keyed dedup avoids per-character string allocations while emitting every unique 1-char and 2-char
// lowercased ASCII/CJK token once per session for millisecond-level short-word queries.
export function shortTokens(parts: readonly string[]): string {
  const seen = new Set<number>()
  for (let p = 0; p < parts.length; p++) {
    const text = parts[p]
    if (!text) continue
    let prev = 0
    for (let i = 0; i < text.length; i++) {
      let c = text.charCodeAt(i)
      if (!isShortCode(c)) {
        prev = 0
        continue
      }
      if (c >= 65 && c <= 90) c += 32
      seen.add(c)
      if (prev) seen.add(prev * 65536 + c)
      prev = c
    }
  }
  if (!seen.size) return ''
  const out: string[] = []
  for (const k of seen) {
    if (k < 65536) out.push(String.fromCharCode(k))
    else out.push(String.fromCharCode(Math.floor(k / 65536), k & 0xffff))
  }
  return out.join(' ')
}

export function isSqliteBusy(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  const code = (err as { errcode?: number; code?: string } | undefined)?.errcode
  return code === 5 || code === 6 || /database is locked|SQLITE_BUSY|SQLITE_LOCKED/i.test(msg)
}

type Sqlite = typeof import('node:sqlite')
let sqlite: Promise<Sqlite | undefined> | undefined

/** `node:sqlite` without its experimental warning (ADR-0042); undefined when this Node has none. */
export function loadSqlite(): Promise<Sqlite | undefined> {
  sqlite ??= (async () => {
    const emit = process.emitWarning
    process.emitWarning = ((w: string | Error, ...rest: unknown[]) => {
      const text = typeof w === 'string' ? w : w.message
      if (/SQLite/i.test(text)) return
      ;(emit as (...a: unknown[]) => void).call(process, w, ...rest)
    }) as typeof process.emitWarning
    try {
      return await import('node:sqlite')
    } catch {
      return undefined
    } finally {
      process.emitWarning = emit
    }
  })()
  return sqlite
}

export interface SessionRow {
  id: number
  account: string
  accountLabel: string
  family: string
  sessionId: string
  path: string
  cwd: string
  project: string
  cwdGone: boolean
  title: string
  titleFrom: TitleSource
  firstPrompt: string
  branch: string
  model: string
  startedAt: number
  updatedAt: number
  messages: number
  script: boolean
  parent: string
}

export interface SessionInput {
  account: string
  accountLabel: string
  family: string
  path: string
  sig: string
  project: string
  cwdGone: boolean
  session: ParsedSession
}

export interface PutItem {
  account: string
  path: string
  sig: string
  input?: SessionInput
}

export interface Filters {
  project?: string
  /** Any of these Projects (a Project Category). */
  projects?: string[]
  family?: string
  account?: string
  /** Last activity at or after this time, ms. */
  since?: number
  scripts?: boolean
}

export interface Outline {
  id: number
  updatedAt: number
  project: string
  account: string
  family: string
}

interface RecordPath {
  path: string
  sessionId: string
  parent: string
  account: string
  family: string
  updatedAt: number
  script: number
}

interface TopOutline extends Outline {
  script: boolean
  cwdGone: boolean
}

export interface Match extends Outline {
  /** Higher is better; 1 for a match that has no FTS rank (short words only). */
  relevance: number
  /** The title of the Session the match stands for (the parent's, for a match in a subagent Session). */
  title: string
}

const COLS = `id, account, account_label AS accountLabel, family, session_id AS sessionId, path, cwd, project,
  cwd_gone AS cwdGone, title, title_from AS titleFrom, first_prompt AS firstPrompt, branch, model,
  started_at AS startedAt, updated_at AS updatedAt, messages, script, parent`

function toRow(r: Record<string, unknown>): SessionRow {
  return { ...(r as unknown as SessionRow), cwdGone: Boolean(r.cwdGone), script: Boolean(r.script) }
}

/** `"word"` for FTS5, with quotes doubled. */
const phrase = (w: string) => `"${w.replaceAll('"', '""')}"`
/** `%word%` for LIKE, with the escape character and wildcards escaped. */
const like = (w: string) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
/** Words a trigram can hold: three characters or more. */
const long = (w: string) => [...w].length >= 3

/** The searchable place of a Session: its Project, folder, branch and Account. */
const placeText = (project: string, cwd: string, branch: string, label: string, account: string) =>
  [project, cwd, branch, label, account].filter(Boolean).join('\n')

const JOURNALS = ['', '-wal', '-shm', '-journal']

/**
 * Why the index folder of `path` may not be used: it is a link, not a folder, or not the current user's. The
 * index never writes or deletes through a link (the folder or the files in it), so it cannot change someone's files.
 */
async function unsafeFolder(path: string): Promise<string | undefined> {
  const dir = dirname(path)
  const st = await lstat(dir).catch(() => undefined)
  if (!st) return undefined
  if (st.isSymbolicLink() || !st.isDirectory() || (process.getuid && st.uid !== process.getuid()))
    return `${dir} is a link or not a folder of yours, so sideby does not keep the History Index there; remove it and run the command again`
  return undefined
}

/** Creates `path` at mode 600 if it is missing, refusing a link or anything but a plain file. */
async function plainFile(path: string): Promise<void> {
  for (const suffix of JOURNALS) {
    const st = await lstat(path + suffix).catch(() => undefined)
    if (st && (st.isSymbolicLink() || !st.isFile()))
      throw new Error(
        `${path + suffix} is a link or not a plain file, so sideby leaves it alone; run \`sideby history index --clear\` to remove it`,
      )
  }
  const fh = await openWriteNoFollow(path, { append: true, mode: 0o600 })
  try {
    await fh.chmod(0o600)
  } finally {
    await fh.close()
  }
}

export class HistoryIndex {
  readonly path: string
  readonly keepText: boolean
  readonly db: DatabaseSync
  #version = 0
  #dataVersion = 0
  #hasShortTable: boolean
  #shortReady: boolean
  #stmts = new Map<string, StatementSync>()
  #cacheVer = -1
  #topOutlines?: readonly TopOutline[]
  #distinctProjects?: string[]
  #counts?: Map<string, { files: number; sessions: number; failed: number }>
  #hasRowsCache?: boolean

  private constructor(
    db: DatabaseSync,
    path: string,
    keepText: boolean,
    hasShortTable: boolean,
    shortReady: boolean,
  ) {
    this.db = db
    this.path = path
    this.keepText = keepText
    this.#hasShortTable = hasShortTable
    if (path !== ':memory:') {
      this.#dataVersion =
        (db.prepare('PRAGMA data_version').get() as { data_version?: number } | undefined)?.data_version ?? 0
      // WHY: compute shortReady AFTER reading PRAGMA data_version so a concurrent commit before constructor cannot hide under the newer data_version.
      this.#shortReady = this.#computeShortReady()
    } else {
      this.#shortReady = shortReady
    }
  }

  /** Goes up on every local or cross-process write, so callers can keep derived caches in sync. */
  get version(): number {
    this.#syncCache()
    return this.#version
  }

  get shortReady(): boolean {
    this.#syncCache()
    return this.#shortReady
  }

  #bumpVersion(): void {
    this.#version++
  }

  #readMeta(key: string): string | undefined {
    const row = this.#q('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
    return row?.value
  }

  #readGen(key: string): number {
    return Number(this.#readMeta(key) ?? '0') || 0
  }

  #computeShortReady(): boolean {
    if (!this.#hasShortTable) return false
    return (
      this.#readMeta('short_ready') === '1' && this.#readGen('short_sync_gen') === this.#readGen('sess_gen')
    )
  }

  #syncCache(): void {
    // WHY: detect commits made by other sideby processes via PRAGMA data_version so caches never stay stale across connections.
    if (this.path !== ':memory:') {
      const dv =
        (this.#q('PRAGMA data_version').get() as { data_version?: number } | undefined)?.data_version ?? 0
      if (dv !== this.#dataVersion) {
        this.#dataVersion = dv
        this.#version++
        if (!this.#hasShortTable) {
          const objs = this.#q(
            "SELECT type, name FROM sqlite_master WHERE (type = 'table' AND name IN ('meta', 'text_short')) OR (type = 'trigger' AND name IN ('sessions_ai', 'sessions_au', 'sessions_ad'))",
          ).all() as { type: string; name: string }[]
          if (objs.length === 5) this.#hasShortTable = true
        }
        if (this.#hasShortTable) this.#shortReady = this.#computeShortReady()
      }
    }
    if (this.#cacheVer === this.#version) return
    this.#cacheVer = this.#version
    this.#topOutlines = undefined
    this.#distinctProjects = undefined
    this.#counts = undefined
    this.#hasRowsCache = undefined
  }

  #ensureWritableShort(): void {
    if (this.#hasShortTable) return
    // WHY: refuse writes when additive text_short migration previously hit SQLITE_BUSY until tables and triggers exist, keeping text and text_short consistent.
    this.db.exec(SHORT_OBJECTS_DDL.join('; '))
    this.#hasShortTable = true
    this.#shortReady = this.#computeShortReady()
  }

  #withShortTx<T>(fn: () => T): T {
    this.#ensureWritableShort()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const syncedBefore = this.#readGen('short_sync_gen') === this.#readGen('sess_gen')
      const out = fn()
      if (syncedBefore) {
        const afterSess = this.#readGen('sess_gen')
        this.#q("INSERT OR REPLACE INTO meta(key, value) VALUES ('short_sync_gen', ?)").run(String(afterSess))
      }
      this.db.exec('COMMIT')
      this.#shortReady = this.#computeShortReady()
      return out
    } catch (err) {
      try {
        this.db.exec('ROLLBACK')
      } catch {}
      throw err
    }
  }

  /**
   * Opens (and creates or upgrades) the database at `path`, or one in memory for `':memory:'`. With `keepText`
   * false the prompts and replies are not stored. Undefined when this Node has no `node:sqlite` with FTS5.
   */
  static async open(path: string, keepText: boolean): Promise<HistoryIndex | undefined> {
    const mod = await loadSqlite()
    if (!mod) return undefined
    if (path !== ':memory:') {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 }).catch(() => undefined)
      const why = await unsafeFolder(path)
      if (why) throw new Error(why)
      await chmod(dirname(path), 0o700)
      // Create the file at mode 600 before SQLite opens it: SQLite gives its journal files the same mode.
      await plainFile(path)
    }
    let db: DatabaseSync | undefined
    let hasShortTable = false
    let shortReady = false
    for (let attempt = 0; ; attempt++) {
      try {
        db = new mod.DatabaseSync(path)
        // WHY: cap busy_timeout at 2s so DatabaseSync never freezes the Panel event loop for long lock storms.
        db.exec('PRAGMA busy_timeout = 2000')
        let v = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
        if (v !== SCHEMA && v !== 0 && path !== ':memory:') {
          // An older database is deleted, not emptied: dropped tables leave their old text in the file's free pages.
          db.close()
          db = undefined
          await HistoryIndex.remove(path)
          await plainFile(path)
          db = new mod.DatabaseSync(path)
          db.exec('PRAGMA busy_timeout = 2000')
          v = 0
        }
        if (path !== ':memory:') {
          if (v !== SCHEMA) db.exec('PRAGMA auto_vacuum = INCREMENTAL')
          db.exec('PRAGMA journal_mode = WAL')
          // WHY: WAL + NORMAL avoids per-commit fsync; 64MB cache and 256MB mmap eliminate syscall copies on reads.
          db.exec(
            'PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -64000; PRAGMA mmap_size = 268435456',
          )
        }
        if (v !== SCHEMA) {
          db.exec(
            `DROP TABLE IF EXISTS files; DROP TABLE IF EXISTS sessions; DROP TABLE IF EXISTS text; DROP TABLE IF EXISTS text_short; DROP TABLE IF EXISTS meta;`,
          )
          db.exec(`
            CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE files(path TEXT PRIMARY KEY, account TEXT NOT NULL, sig TEXT NOT NULL, state TEXT NOT NULL);
            CREATE TABLE sessions(
              id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, account TEXT NOT NULL, account_label TEXT NOT NULL,
              family TEXT NOT NULL, session_id TEXT NOT NULL, cwd TEXT NOT NULL, project TEXT NOT NULL,
              cwd_gone INTEGER NOT NULL, title TEXT NOT NULL, title_from TEXT NOT NULL, first_prompt TEXT NOT NULL,
              branch TEXT NOT NULL, model TEXT NOT NULL, started_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
              messages INTEGER NOT NULL, script INTEGER NOT NULL, parent TEXT NOT NULL);
            CREATE INDEX sessions_updated ON sessions(updated_at);
            CREATE INDEX sessions_sid ON sessions(session_id);
            CREATE INDEX sessions_list ON sessions(parent, script, project, updated_at, cwd_gone, family, account);
            CREATE INDEX sessions_places ON sessions(cwd, project, cwd_gone) WHERE cwd != '';
            CREATE INDEX sessions_recent ON sessions(parent, script, updated_at DESC, id DESC, project, account, family);
            CREATE INDEX sessions_account_label ON sessions(account, account_label);
            CREATE INDEX sessions_account_titles ON sessions(account, title_from, session_id, title);
            CREATE INDEX sessions_parent_account ON sessions(parent, account) WHERE parent != '';
            CREATE INDEX files_account ON files(account, state);
            CREATE VIRTUAL TABLE text USING fts5(title, place, prompts, replies, tokenize = 'trigram');
            ${SHORT_OBJECTS_DDL.join(';\n            ')};
            INSERT INTO meta(key, value) VALUES ('short_ready', '1'), ('sess_gen', '0'), ('short_sync_gen', '0');
            PRAGMA user_version = ${SCHEMA};`)
          hasShortTable = true
          shortReady = true
        } else {
          // WHY: upgrade existing databases idempotently without rebuilding so places(), relabel(), recent(), setHostTitles(), counts(), children() and short-word queries avoid full table scans.
          const objects = db
            .prepare("SELECT type, name FROM sqlite_master WHERE type IN ('index', 'table', 'trigger')")
            .all() as {
            type: string
            name: string
          }[]
          const existingIdx = new Set(objects.filter((r) => r.type === 'index').map((r) => r.name))
          const existingTbl = new Set(objects.filter((r) => r.type === 'table').map((r) => r.name))
          const existingTrg = new Set(objects.filter((r) => r.type === 'trigger').map((r) => r.name))
          const extraIndexes: [string, string][] = [
            [
              'sessions_places',
              "CREATE INDEX IF NOT EXISTS sessions_places ON sessions(cwd, project, cwd_gone) WHERE cwd != ''",
            ],
            [
              'sessions_recent',
              'CREATE INDEX IF NOT EXISTS sessions_recent ON sessions(parent, script, updated_at DESC, id DESC, project, account, family)',
            ],
            [
              'sessions_account_label',
              'CREATE INDEX IF NOT EXISTS sessions_account_label ON sessions(account, account_label)',
            ],
            [
              'sessions_account_titles',
              'CREATE INDEX IF NOT EXISTS sessions_account_titles ON sessions(account, title_from, session_id, title)',
            ],
            [
              'sessions_parent_account',
              "CREATE INDEX IF NOT EXISTS sessions_parent_account ON sessions(parent, account) WHERE parent != ''",
            ],
            ['files_account', 'CREATE INDEX IF NOT EXISTS files_account ON files(account, state)'],
          ]
          const missing = extraIndexes.filter(([name]) => !existingIdx.has(name)).map(([, sql]) => sql)
          const needShort =
            !existingTbl.has('meta') ||
            !existingTbl.has('text_short') ||
            SHORT_REQUIRED_TRIGGERS.some((name) => !existingTrg.has(name))
          if (needShort) missing.push(...SHORT_OBJECTS_DDL)
          if (missing.length) {
            try {
              db.exec(missing.join('; '))
              existingTbl.add('meta')
              existingTbl.add('text_short')
              for (const name of SHORT_REQUIRED_TRIGGERS) existingTrg.add(name)
            } catch {
              // WHY: if another sideby holds a write lock during additive index upgrade, keep the open DB usable; next open retries.
            }
          }
          hasShortTable =
            existingTbl.has('text_short') &&
            existingTbl.has('meta') &&
            SHORT_REQUIRED_TRIGGERS.every((name) => existingTrg.has(name))
          if (hasShortTable) {
            const readVal = (k: string) =>
              (db!.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined)
                ?.value
            const ready = readVal('short_ready') === '1'
            const sessGen = Number(readVal('sess_gen') ?? '0') || 0
            const syncGen = Number(readVal('short_sync_gen') ?? '0') || 0
            if (ready && sessGen === syncGen) {
              shortReady = true
            } else if (!ready) {
              const anySession = db.prepare('SELECT 1 FROM sessions LIMIT 1').get()
              if (!anySession) {
                try {
                  db.prepare(
                    "INSERT OR REPLACE INTO meta(key, value) VALUES ('short_ready', '1'), ('short_sync_gen', ?)",
                  ).run(String(sessGen))
                  shortReady = true
                } catch {}
              }
            }
          }
        }
        break
      } catch (err) {
        try {
          db?.close()
        } catch {}
        db = undefined
        if (isSqliteBusy(err) && attempt < OPEN_BUSY_RETRIES) {
          await new Promise((r) => setTimeout(r, 100 * 2 ** attempt))
          continue
        }
        if (isSqliteBusy(err)) throw err
        return undefined
      }
    }
    return new HistoryIndex(db!, path, keepText, hasShortTable, shortReady)
  }

  /** Deletes the database file and its journal files (a link among them is removed, never what it points to). */
  static async remove(path: string): Promise<boolean> {
    const why = await unsafeFolder(path)
    if (why) throw new UserError(why)
    let removed = false
    for (const p of JOURNALS.map((suffix) => path + suffix)) {
      try {
        await rm(p)
        removed = true
      } catch {
        // not there
      }
    }
    return removed
  }

  close(): void {
    try {
      this.db.close()
    } catch {
      // already closed
    }
  }

  #q(sql: string): StatementSync {
    let s = this.#stmts.get(sql)
    if (!s) {
      s = this.db.prepare(sql)
      this.#stmts.set(sql, s)
    }
    return s
  }

  /** True when the database already holds at least one indexed record file. */
  hasRows(): boolean {
    this.#syncCache()
    if (this.#hasRowsCache === undefined)
      this.#hasRowsCache = this.#q('SELECT 1 FROM files LIMIT 1').get() !== undefined
    return this.#hasRowsCache
  }

  /** WHY: backfill text_short on existing DBs in small atomic batches with zero lock wait so upgrades never stall or race concurrent writers. */
  backfillShortStep(limit = 200): { done: boolean; processed: number } {
    this.#syncCache()
    if (this.#hasShortTable && this.#shortReady) return { done: true, processed: 0 }
    this.db.exec('PRAGMA busy_timeout = 0')
    try {
      // WHY: retry additive table/trigger creation with zero lock wait when initial open hit SQLITE_BUSY on a quiet DB.
      if (!this.#hasShortTable) this.#ensureWritableShort()
      this.db.exec('BEGIN IMMEDIATE')
      try {
        const sessGen = this.#readGen('sess_gen')
        const syncGen = this.#readGen('short_sync_gen')
        const ready = this.#readMeta('short_ready') === '1'
        if (ready && syncGen === sessGen) {
          this.db.exec('COMMIT')
          this.#shortReady = true
          return { done: true, processed: 0 }
        }
        let cursor = Number(this.#readMeta('short_cursor') ?? '0') || 0
        if (syncGen !== sessGen) {
          // WHY: an older schema-5 process modified sessions without updating text_short; wipe and restart cleanly from rowid 0.
          this.#q("INSERT INTO text_short(text_short) VALUES ('delete-all')").run()
          this.#q("INSERT OR REPLACE INTO meta(key, value) VALUES ('short_cursor', '0')").run()
          this.#q("INSERT OR REPLACE INTO meta(key, value) VALUES ('short_ready', '0')").run()
          this.#q("INSERT OR REPLACE INTO meta(key, value) VALUES ('short_sync_gen', ?)").run(String(sessGen))
          cursor = 0
        }
        const rows = this.#q(
          'SELECT rowid, title, place, prompts, replies FROM text WHERE rowid > ? ORDER BY rowid ASC LIMIT ?',
        ).all(cursor, limit) as {
          rowid: number
          title: string
          place: string
          prompts: string
          replies: string
        }[]
        let last = cursor
        for (const r of rows) {
          this.#q('DELETE FROM text_short WHERE rowid = ?').run(r.rowid)
          this.#q('INSERT INTO text_short(rowid, tokens) VALUES (?, ?)').run(
            r.rowid,
            shortTokens([r.title, r.place, r.prompts, r.replies]),
          )
          last = r.rowid
        }
        const done = rows.length < limit
        if (rows.length)
          this.#q("INSERT OR REPLACE INTO meta(key, value) VALUES ('short_cursor', ?)").run(String(last))
        if (done) {
          this.#q("INSERT OR REPLACE INTO meta(key, value) VALUES ('short_ready', '1')").run()
          this.#q("INSERT OR REPLACE INTO meta(key, value) VALUES ('short_sync_gen', ?)").run(String(sessGen))
        }
        this.db.exec('COMMIT')
        if (done) this.#shortReady = true
        return { done, processed: rows.length }
      } catch (err) {
        try {
          this.db.exec('ROLLBACK')
        } catch {}
        throw err
      }
    } finally {
      try {
        this.db.exec('PRAGMA busy_timeout = 2000')
      } catch {}
    }
  }

  /** WHY: merge fragmented FTS5 segments and incrementally reclaim freelist pages once after heavy write churn. */
  maintain(force = false): boolean {
    if (!this.#hasShortTable || this.path === ':memory:') return false
    if (!force) {
      const done = this.#q("SELECT value FROM meta WHERE key = 'opt_v1'").get() as
        | { value: string }
        | undefined
      if (done?.value === '1') return false
    }
    this.db.exec("INSERT INTO text(text) VALUES ('optimize')")
    this.db.exec("INSERT INTO text_short(text_short) VALUES ('optimize')")
    this.#q("INSERT OR REPLACE INTO meta(key, value) VALUES ('opt_v1', '1')").run()
    this.db.exec('PRAGMA incremental_vacuum(2000)')
    return true
  }

  #refreshShort(rowid: number): void {
    if (!this.#hasShortTable) return
    const t = this.#q('SELECT title, place, prompts, replies FROM text WHERE rowid = ?').get(rowid) as
      | { title: string; place: string; prompts: string; replies: string }
      | undefined
    if (!t) return
    this.#q('DELETE FROM text_short WHERE rowid = ?').run(rowid)
    this.#q('INSERT INTO text_short(rowid, tokens) VALUES (?, ?)').run(
      rowid,
      shortTokens([t.title, t.place, t.prompts, t.replies]),
    )
  }

  /** The signature each known record file was read at, with its Account. */
  fileSigs(): Map<string, { sig: string; account: string }> {
    const out = new Map<string, { sig: string; account: string }>()
    for (const r of this.#q('SELECT path, sig, account FROM files').all() as {
      path: string
      sig: string
      account: string
    }[])
      out.set(r.path, { sig: r.sig, account: r.account })
    return out
  }

  #dropSession(path: string): void {
    const old = this.#q('SELECT id FROM sessions WHERE path = ?').get(path) as { id: number } | undefined
    if (!old) return
    this.#q('DELETE FROM text WHERE rowid = ?').run(old.id)
    if (this.#hasShortTable) this.#q('DELETE FROM text_short WHERE rowid = ?').run(old.id)
    this.#q('DELETE FROM sessions WHERE id = ?').run(old.id)
  }

  #writeOne({ account, path, sig, input }: PutItem): void {
    this.#dropSession(path)
    this.#q('INSERT OR REPLACE INTO files(path, account, sig, state) VALUES (?, ?, ?, ?)').run(
      path,
      account,
      sig,
      input ? 'ok' : 'empty',
    )
    if (!input) return
    const s = input.session
    const time = (iso?: string) => (iso ? Date.parse(iso) || 0 : 0)
    const r = this.#q(
      `INSERT INTO sessions(path, account, account_label, family, session_id, cwd, project, cwd_gone, title,
        title_from, first_prompt, branch, model, started_at, updated_at, messages, script, parent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      path,
      account,
      input.accountLabel,
      input.family,
      s.sessionId,
      s.cwd ?? '',
      input.project,
      input.cwdGone ? 1 : 0,
      s.title ?? '',
      s.titleFrom,
      cutText(s.prompts[0] ?? '', 2000),
      s.branch ?? '',
      s.model ?? '',
      time(s.startedAt),
      time(s.updatedAt) || time(s.startedAt),
      s.messages,
      s.script ? 1 : 0,
      s.parent ?? '',
    )
    const rowId = Number(r.lastInsertRowid)
    const title = s.title ?? ''
    const place = placeText(input.project, s.cwd ?? '', s.branch ?? '', input.accountLabel, input.account)
    const prompts = this.keepText ? s.prompts.join('\n') : ''
    const replies = this.keepText ? s.replies.join('\n') : ''
    this.#q('INSERT INTO text(rowid, title, place, prompts, replies) VALUES (?, ?, ?, ?, ?)').run(
      rowId,
      title,
      place,
      prompts,
      replies,
    )
    if (this.#hasShortTable)
      this.#q('INSERT INTO text_short(rowid, tokens) VALUES (?, ?)').run(
        rowId,
        shortTokens([title, place, prompts, replies]),
      )
  }

  /** Stores one record file: its Session, or that it holds none (`session` undefined). */
  put(account: string, path: string, sig: string, input?: SessionInput): void {
    this.putBatch([{ account, path, sig, ...(input ? { input } : {}) }])
  }

  /** WHY: commit multiple parsed record files in one SQLite transaction to avoid per-file WAL/FTS5 sync overhead. */
  putBatch(items: readonly PutItem[]): void {
    if (!items.length) return
    this.#withShortTx(() => {
      for (const item of items) this.#writeOne(item)
    })
    this.#bumpVersion()
  }

  /** Gives each Account's Sessions its current label, in the rows and in the searchable place, where it changed. */
  relabel(labels: ReadonlyMap<string, string>): void {
    const stale = (
      this.#q('SELECT DISTINCT account, account_label AS label FROM sessions').all() as {
        account: string
        label: string
      }[]
    ).filter((r) => labels.has(r.account) && labels.get(r.account) !== r.label)
    if (!stale.length) return
    this.#withShortTx(() => {
      for (const { account } of stale) {
        const label = labels.get(account)!
        const rows = this.#q('SELECT id, project, cwd, branch FROM sessions WHERE account = ?').all(
          account,
        ) as {
          id: number
          project: string
          cwd: string
          branch: string
        }[]
        this.#q('UPDATE sessions SET account_label = ? WHERE account = ?').run(label, account)
        for (const r of rows) {
          this.#q('UPDATE text SET place = ? WHERE rowid = ?').run(
            placeText(r.project, r.cwd, r.branch, label, account),
            r.id,
          )
          this.#refreshShort(r.id)
        }
      }
    })
    this.#bumpVersion()
  }

  projectOf(path: string): string | undefined {
    return (
      this.#q('SELECT project FROM sessions WHERE path = ?').get(path) as { project: string } | undefined
    )?.project
  }

  placesRule(): string | undefined {
    return (
      this.#q("SELECT value FROM meta WHERE key = 'places_rule'").get() as { value: string } | undefined
    )?.value
  }

  setPlacesRule(rule: string): void {
    this.#withShortTx(() =>
      this.#q("INSERT OR REPLACE INTO meta(key, value) VALUES ('places_rule', ?)").run(rule),
    )
  }

  /** Every working directory Sessions were recorded in, with the Project and folder state stored for it. */
  places(): { cwd: string; project: string; gone: boolean }[] {
    return (
      this.#q("SELECT DISTINCT cwd, project, cwd_gone AS gone FROM sessions WHERE cwd != ''").all() as {
        cwd: string
        project: string
        gone: number
      }[]
    ).map((r) => ({ cwd: r.cwd, project: r.project, gone: r.gone === 1 }))
  }

  /** Moves the Sessions recorded in `cwd` under `from` to Project `to`, with the folder state `gone`. */
  moveProject(cwd: string, from: string, to: string, gone: boolean): void {
    this.#withShortTx(() => {
      const rows = this.#q(
        // WHY: `cwd != ''` is the condition of the partial index; without it each move scans every session.
        "SELECT id, branch, account_label AS label, account FROM sessions WHERE cwd = ? AND project = ? AND cwd != ''",
      ).all(cwd, from) as { id: number; branch: string; label: string; account: string }[]
      this.#q(
        "UPDATE sessions SET project = ?, cwd_gone = ? WHERE cwd = ? AND project = ? AND cwd != ''",
      ).run(to, gone ? 1 : 0, cwd, from)
      for (const r of rows) {
        this.#q('UPDATE text SET place = ? WHERE rowid = ?').run(
          placeText(to, cwd, r.branch, r.label, r.account),
          r.id,
        )
        this.#refreshShort(r.id)
      }
    })
    this.#bumpVersion()
  }

  /** Stores that a record file could not be read, so it is tried again only once it changes. */
  putFailed(account: string, path: string, sig: string): void {
    this.#q('INSERT OR REPLACE INTO files(path, account, sig, state) VALUES (?, ?, ?, ?)').run(
      path,
      account,
      sig,
      'fail',
    )
    this.#bumpVersion()
  }

  /** Forgets record files that are gone. */
  remove(paths: Iterable<string>): void {
    const list = [...paths]
    if (!list.length) return
    this.#withShortTx(() => {
      for (const p of list) {
        this.#dropSession(p)
        this.#q('DELETE FROM files WHERE path = ?').run(p)
      }
    })
    this.#bumpVersion()
  }

  /** Sets the Host's own title of an Account's Sessions kept apart from the record (Codex), unless the user named one. */
  setHostTitles(account: string, titles: Map<string, string>, skipHandedOver?: ReadonlySet<string>): void {
    if (!titles.size) return
    const rows = this.#q(
      "SELECT id, session_id AS sid, title FROM sessions WHERE account = ? AND title_from != 'user'",
    ).all(account) as { id: number; sid: string; title: string }[]
    const changed = rows.filter((r) => {
      if (skipHandedOver?.has(r.sid)) return false
      const t = titles.get(r.sid)
      return t && t !== r.title
    })
    if (!changed.length) return
    const applied = this.#withShortTx(() => {
      let n = 0
      for (const r of changed) {
        const t = titles.get(r.sid)!
        // WHY: re-match account, session_id and title_from under the write lock so concurrent rowid reuse cannot misapply a title.
        const res = this.#q(
          "UPDATE sessions SET title = ?, title_from = 'host' WHERE id = ? AND account = ? AND session_id = ? AND title_from != 'user'",
        ).run(t, r.id, account, r.sid)
        if (Number(res.changes) > 0) {
          this.#q('UPDATE text SET title = ? WHERE rowid = ?').run(t, r.id)
          this.#refreshShort(r.id)
          n++
        }
      }
      return n
    })
    if (applied > 0) this.#bumpVersion()
  }

  /**
   * Computes once per sync which handed-over Sessions have a safe canonical chain title (or hop-0 title for pre-ADR-0121
   * chains) and which rows need updating, staying linear across long or linked chains and avoiding Codex ping-pong (ADR-0121).
   */
  planHandoffTitles(
    chains: readonly HandoffChain[],
    hostTitles?: readonly ReadonlyMap<string, string>[],
  ): {
    ids: Set<string>
    updates: { id: number; sid: string; prevTitle: string; prevFrom: TitleSource; title: string }[]
  } {
    if (!chains.length) return { ids: new Set(), updates: [] }
    const allIds = new Set<string>()
    const handedOverIds = new Set<string>()
    const injectedBySid = new Map<string, { title: string; at: number }>()
    const incoming = new Map<string, { ci: number; index: number }[]>()
    const meta = chains.map((chain, ci) => {
      const lastIdx = new Map<string, number>()
      let hasDup = false
      for (let i = 0; i < chain.length; i++) {
        const hop = chain[i]!
        allIds.add(hop.sessionId)
        if (i >= 1) handedOverIds.add(hop.sessionId)
        if (lastIdx.has(hop.sessionId)) hasDup = true
        lastIdx.set(hop.sessionId, i)
        if (hop.injectedTitle) {
          const prev = injectedBySid.get(hop.sessionId)
          if (!prev || hop.at >= prev.at)
            injectedBySid.set(hop.sessionId, { title: hop.injectedTitle, at: hop.at })
        }
      }
      // WHY: only hops at index >= 1 were led to by this chain; index === 0 is a later fork starting from that session (R10-03).
      for (const [sid, index] of lastIdx) {
        if (index <= 0) continue
        let list = incoming.get(sid)
        if (!list) {
          list = []
          incoming.set(sid, list)
        }
        list.push({ ci, index })
      }
      return { chain, safeTitle: safeArgTitle(chain.title).title, hasDup }
    })
    if (!handedOverIds.size) return { ids: new Set(), updates: [] }
    // WHY: unary `+parent` steers SQLite to look up session_id via sessions_sid instead of scanning all top-level rows in sessions_recent.
    const rows = this.#q(
      `SELECT id, session_id AS sid, title, title_from AS titleFrom, first_prompt AS firstPrompt FROM sessions
       WHERE +parent = '' AND session_id IN (SELECT value FROM json_each(?))`,
    ).all(JSON.stringify([...allIds])) as {
      id: number
      sid: string
      title: string
      titleFrom: TitleSource
      firstPrompt: string
    }[]
    const hop0Title = new Map<string, string>()
    for (const r of rows) {
      let title = r.title
      let from: TitleSource = r.titleFrom
      if (from !== 'user' && hostTitles?.length) {
        for (const map of hostTitles) {
          const ht = map.get(r.sid)
          if (ht) {
            title = ht
            from = 'host'
            break
          }
        }
      }
      if (!title || (from === 'prompt' && isHandoffBoilerplatePrompt(r.firstPrompt || title))) continue
      if (!hop0Title.has(r.sid) || from === 'user' || from === 'host') hop0Title.set(r.sid, title)
    }
    // Memoized linear resolution for acyclic non-branching ancestor paths (O(N) for both long single and chained short chains).
    type AncestorInfo = {
      topAt: number
      bestChain?: { title: string; at: number }
      earliest?: { sid: string; at: number }
    }
    const linearMemo = new Map<string, AncestorInfo>()
    const tryLinear = (startSid: string): AncestorInfo | undefined => {
      const hit = linearMemo.get(startSid)
      if (hit) return hit
      const path: {
        sid: string
        at: number
        stepChain?: { title: string; at: number }
        prevHop: { sid: string; at: number }
      }[] = []
      const onPath = new Set<string>()
      let cur = startSid
      let maxAt = Number.POSITIVE_INFINITY
      let base: AncestorInfo = { topAt: 0 }
      for (;;) {
        const cached = linearMemo.get(cur)
        if (cached) {
          if (cached.topAt > 0 && cached.topAt > maxAt) return undefined
          base = cached
          break
        }
        if (onPath.has(cur)) return undefined
        const edges = incoming.get(cur)
        if (!edges || edges.length === 0) break
        if (edges.length > 1) return undefined
        const edge = edges[0]!
        const m = meta[edge.ci]!
        if (m.hasDup) return undefined
        const at = m.chain[edge.index]?.at ?? 0
        if (at > 0 && at > maxAt) return undefined
        onPath.add(cur)
        const prev = m.chain[edge.index - 1]!
        path.push({
          sid: cur,
          at,
          ...(m.safeTitle ? { stepChain: { title: m.safeTitle, at } } : {}),
          prevHop: { sid: prev.sessionId, at: prev.at },
        })
        if (at > 0) maxAt = Math.min(maxAt, at)
        cur = prev.sessionId
      }
      let acc = base
      for (let k = path.length - 1; k >= 0; k--) {
        const step = path[k]!
        const bestChain =
          step.stepChain && (!acc.bestChain || step.stepChain.at >= acc.bestChain.at)
            ? step.stepChain
            : acc.bestChain
        const earliest = !acc.earliest || step.prevHop.at < acc.earliest.at ? step.prevHop : acc.earliest
        acc = {
          topAt: step.at || acc.topAt,
          ...(bestChain ? { bestChain } : {}),
          ...(earliest ? { earliest } : {}),
        }
        linearMemo.set(step.sid, acc)
      }
      return linearMemo.get(startSid)
    }
    const resolvedBySid = new Map<string, string>()
    for (const sid of handedOverIds) {
      let bestChain: { title: string; at: number } | undefined
      let earliestSid: string | undefined
      const linear = tryLinear(sid)
      if (linear) {
        bestChain = linear.bestChain
        earliestSid = linear.earliest?.sid
      } else {
        const seen = new Map<string, number>([[sid, Number.POSITIVE_INFINITY]])
        const todo: { id: string; maxAt: number }[] = [{ id: sid, maxAt: Number.POSITIVE_INFINITY }]
        const earlierAt = new Map<string, number>()
        for (let cur = todo.pop(); cur !== undefined; cur = todo.pop()) {
          for (const { ci, index } of incoming.get(cur.id) ?? []) {
            const m = meta[ci]!
            const at = m.chain[index]?.at ?? 0
            if (at > 0 && at > cur.maxAt) continue
            if (m.safeTitle && (!bestChain || at >= bestChain.at)) bestChain = { title: m.safeTitle, at }
            const nextMax = at > 0 ? Math.min(cur.maxAt, at) : cur.maxAt
            for (let j = 0; j < index; j++) {
              const hop = m.chain[j]!
              if (hop.sessionId !== sid) {
                const prevAt = earlierAt.get(hop.sessionId)
                if (prevAt === undefined || hop.at > prevAt) earlierAt.set(hop.sessionId, hop.at)
              }
              const prevMax = seen.get(hop.sessionId)
              if (prevMax === undefined || nextMax > prevMax) {
                seen.set(hop.sessionId, nextMax)
                todo.push({ id: hop.sessionId, maxAt: nextMax })
              }
            }
          }
        }
        let earliestAt = Number.POSITIVE_INFINITY
        for (const [id, at] of earlierAt) {
          if (at < earliestAt) {
            earliestAt = at
            earliestSid = id
          }
        }
      }
      // WHY: pass both chain.title and legacy hop-0 titles through safeArgTitle so credential-prefixed prompts never spread.
      const raw =
        bestChain?.title ?? (earliestSid ? safeArgTitle(hop0Title.get(earliestSid)).title : undefined)
      const nextTitle = raw ? titleFromText(raw) : undefined
      if (nextTitle) resolvedBySid.set(sid, nextTitle)
    }
    const updates: { id: number; sid: string; prevTitle: string; prevFrom: TitleSource; title: string }[] = []
    for (const r of rows) {
      const nextTitle = resolvedBySid.get(r.sid)
      if (!nextTitle || nextTitle === r.title) continue
      if (r.titleFrom === 'user') {
        const injected = injectedBySid.get(r.sid)?.title
        if (!injected || r.title !== titleFromText(injected)) continue
      }
      updates.push({ id: r.id, sid: r.sid, prevTitle: r.title, prevFrom: r.titleFrom, title: nextTitle })
    }
    return { ids: new Set(resolvedBySid.keys()), updates }
  }

  /**
   * Applies the updates computed by `planHandoffTitles` inside a CAS-guarded transaction so concurrent re-indexing
   * never loses a newer user rename (ADR-0121).
   */
  applyHandoffTitlePlan(plan: {
    updates: readonly { id: number; sid: string; prevTitle: string; prevFrom: TitleSource; title: string }[]
  }): void {
    if (!plan.updates.length) return
    const applied = this.#withShortTx(() => {
      let n = 0
      for (const u of plan.updates) {
        const res = this.#q(
          "UPDATE sessions SET title = ?, title_from = 'host' WHERE id = ? AND session_id = ? AND title = ? AND title_from = ?",
        ).run(u.title, u.id, u.sid, u.prevTitle, u.prevFrom)
        if (Number(res.changes) > 0) {
          this.#q('UPDATE text SET title = ? WHERE rowid = ?').run(u.title, u.id)
          this.#refreshShort(u.id)
          n++
        }
      }
      return n
    })
    if (applied > 0) this.#bumpVersion()
  }

  /** SQL for the filters, over the columns `col` names (a table alias, or the parent-or-self of a match). */
  #where(
    f: Filters,
    col: (name: string) => string = (n) => `s.${n}`,
  ): { sql: string; args: (string | number)[] } {
    const parts: string[] = []
    const args: (string | number)[] = []
    if (f.project !== undefined) {
      parts.push(`${col('project')} = ?`)
      args.push(f.project)
    }
    if (f.projects) {
      parts.push(`${col('project')} IN (SELECT value FROM json_each(?))`)
      args.push(JSON.stringify(f.projects))
    }
    if (f.family) {
      parts.push(`${col('family')} = ?`)
      args.push(f.family)
    }
    if (f.account) {
      parts.push(`${col('account')} = ?`)
      args.push(f.account)
    }
    if (f.since) {
      parts.push(`${col('updated_at')} >= ?`)
      args.push(f.since)
    }
    if (!f.scripts) parts.push(`${col('script')} = 0`)
    return { sql: parts.length ? parts.join(' AND ') : '1', args }
  }

  /** The conditions on `text` that make a row match every word, and the expression that ranks it. */
  #textConds(words: string[]): { conds: string[]; args: string[]; rank: string } {
    const longs = words.filter(long)
    const args: string[] = []
    const conds: string[] = []
    let rank = '1.0'
    if (longs.length) {
      conds.push('text MATCH ?')
      args.push(longs.map(phrase).join(' '))
      rank = '-bm25(text, 6.0, 4.0, 2.0, 1.0)'
    }
    for (const w of words.filter((x) => !long(x))) {
      // LIKE ignores case for ASCII letters only, so a word without one matches the same rows through instr(),
      // which reads the text about twice as fast.
      if (/[a-z]/i.test(w)) {
        conds.push(
          "(text.title LIKE ? ESCAPE '\\' OR text.place LIKE ? ESCAPE '\\' OR text.prompts LIKE ? ESCAPE '\\' OR text.replies LIKE ? ESCAPE '\\')",
        )
        const l = like(w)
        args.push(l, l, l, l)
      } else {
        conds.push(
          '(instr(text.title, ?) OR instr(text.place, ?) OR instr(text.prompts, ?) OR instr(text.replies, ?))',
        )
        args.push(w, w, w, w)
      }
    }
    return { conds, args, rank }
  }

  /**
   * Sessions that match every word (in title, place, prompts or replies) and the filters. Words of three characters
   * or more go through the trigram index and are ranked by bm25 (title and place before prompts before replies);
   * shorter ones are matched with LIKE. Subagent Sessions count for their parent (filters then apply to the parent).
   */
  match(words: string[], f: Filters): Match[] {
    this.#syncCache()
    // Lift a matching subagent Session to its parent, and apply the filters to whichever row stands for it.
    const where = this.#where(f, (n) => `coalesce(p.${n}, s.${n})`)
    const lift = `LEFT JOIN sessions p ON s.parent != '' AND p.account = s.account AND p.session_id = s.parent AND p.parent = ''`
    const longs = words.filter(long)
    const shorts = words.filter((x) => !long(x))
    const indexedShorts = this.#shortReady ? shorts.filter(isShortIndexable) : []
    const fallbackShorts = this.#shortReady ? shorts.filter((w) => !isShortIndexable(w)) : shorts
    const shortQuery = indexedShorts.length
      ? indexedShorts.map((w) => phrase(w.toLowerCase())).join(' ')
      : undefined
    // WHY: short-word-only queries routed through text_short FTS5 answer in <1ms instead of scanning text_content blobs.
    if (shortQuery && !longs.length && !fallbackShorts.length) {
      return this.#q(
        `WITH hits(id) AS MATERIALIZED (SELECT rowid FROM text_short WHERE text_short MATCH ?)
         SELECT coalesce(p.id, s.id) AS id, 1.0 AS relevance, coalesce(p.title, s.title) AS title,
                coalesce(p.updated_at, s.updated_at) AS updatedAt, coalesce(p.project, s.project) AS project,
                coalesce(p.account, s.account) AS account, coalesce(p.family, s.family) AS family
         FROM hits h JOIN sessions s ON s.id = h.id
         ${lift}
         WHERE ${where.sql} GROUP BY 1`,
      )
        .all(shortQuery, ...where.args)
        .map((r) => {
          const m = r as {
            id: number
            relevance: number
            title: string
            updatedAt: number
            project: string
            account: string
            family: string
          }
          return {
            id: m.id,
            relevance: 1,
            title: m.title,
            updatedAt: m.updatedAt,
            project: m.project,
            account: m.account,
            family: m.family,
          }
        })
    }
    const { conds, args, rank } = this.#textConds(longs.concat(fallbackShorts))
    const hasLong = longs.length > 0
    if (shortQuery) {
      conds.unshift('text.rowid IN (SELECT rowid FROM text_short WHERE text_short MATCH ?)')
      args.unshift(shortQuery)
    }
    // WHY: for short-word-only fallback queries without text_short, check lightweight sessions metadata first
    // so rows already matching title/place skip reading multi-MB FTS5 text blobs from disk.
    if (conds.length > 0 && !hasLong && !shortQuery && words.every((w) => !/\s/.test(w))) {
      const metaConds: string[] = []
      const metaArgs: string[] = []
      for (const w of words) {
        if (/[a-z]/i.test(w)) {
          metaConds.push(
            "(s.title LIKE ? ESCAPE '\\' OR s.project LIKE ? ESCAPE '\\' OR s.cwd LIKE ? ESCAPE '\\' OR s.branch LIKE ? ESCAPE '\\' OR s.account_label LIKE ? ESCAPE '\\' OR s.account LIKE ? ESCAPE '\\')",
          )
          const l = like(w)
          metaArgs.push(l, l, l, l, l, l)
        } else {
          metaConds.push(
            '(instr(s.title, ?) OR instr(s.project, ?) OR instr(s.cwd, ?) OR instr(s.branch, ?) OR instr(s.account_label, ?) OR instr(s.account, ?))',
          )
          metaArgs.push(w, w, w, w, w, w)
        }
      }
      const metaRows = this.#q(
        `SELECT coalesce(p.id, s.id) AS id, coalesce(p.title, s.title) AS title,
                coalesce(p.updated_at, s.updated_at) AS updatedAt, coalesce(p.project, s.project) AS project,
                coalesce(p.account, s.account) AS account, coalesce(p.family, s.family) AS family
         FROM sessions s ${lift}
         WHERE (${metaConds.join(' AND ')}) AND ${where.sql}
         GROUP BY 1`,
      ).all(...metaArgs, ...where.args) as {
        id: number
        title: string
        updatedAt: number
        project: string
        account: string
        family: string
      }[]
      const byId = new Map<number, Match>()
      for (const m of metaRows) {
        byId.set(m.id, {
          id: m.id,
          relevance: 1,
          title: m.title,
          updatedAt: m.updatedAt,
          project: m.project,
          account: m.account,
          family: m.family,
        })
      }
      if (!this.keepText) return [...byId.values()]
      const matchedIds = [...byId.keys()]
      const exclude = matchedIds.length
        ? ` AND coalesce(p.id, s.id) NOT IN (SELECT value FROM json_each(?))`
        : ''
      const excludeArgs = matchedIds.length ? [JSON.stringify(matchedIds)] : []
      const textRows = this.#q(
        `WITH hits(id, rel) AS MATERIALIZED (
           SELECT text.rowid, 1.0 FROM text
           WHERE text.rowid IN (SELECT s.id FROM sessions s ${lift} WHERE ${where.sql}${exclude})
             AND ${conds.join(' AND ')}
         )
         SELECT coalesce(p.id, s.id) AS id, max(h.rel) AS relevance, coalesce(p.title, s.title) AS title,
                coalesce(p.updated_at, s.updated_at) AS updatedAt, coalesce(p.project, s.project) AS project,
                coalesce(p.account, s.account) AS account, coalesce(p.family, s.family) AS family
         FROM hits h JOIN sessions s ON s.id = h.id
         ${lift}
         WHERE ${where.sql} GROUP BY 1`,
      ).all(...where.args, ...excludeArgs, ...args, ...where.args) as {
        id: number
        relevance: number
        title: string
        updatedAt: number
        project: string
        account: string
        family: string
      }[]
      for (const m of textRows) {
        if (!byId.has(m.id)) {
          byId.set(m.id, {
            id: m.id,
            relevance: Math.max(m.relevance, 1e-6),
            title: m.title,
            updatedAt: m.updatedAt,
            project: m.project,
            account: m.account,
            family: m.family,
          })
        }
      }
      return [...byId.values()]
    }
    // With short words only there is no index to ask, and LIKE reads every row's text: read only the rows the
    // filters keep.
    const scoped = conds.length > 0 && !hasLong && !shortQuery && where.sql !== '1'
    const scope = scoped ? `text.rowid IN (SELECT s.id FROM sessions s ${lift} WHERE ${where.sql}) AND ` : ''
    return this.#q(
      `WITH hits(id, rel) AS MATERIALIZED (SELECT text.rowid, ${rank} FROM text WHERE ${scope}${conds.join(' AND ') || '1'})
       SELECT coalesce(p.id, s.id) AS id, max(h.rel) AS relevance, coalesce(p.title, s.title) AS title,
              coalesce(p.updated_at, s.updated_at) AS updatedAt, coalesce(p.project, s.project) AS project,
              coalesce(p.account, s.account) AS account, coalesce(p.family, s.family) AS family
       FROM hits h JOIN sessions s ON s.id = h.id
       ${lift}
       WHERE ${where.sql} GROUP BY 1`,
    )
      .all(...(scoped ? where.args : []), ...args, ...where.args)
      .map((r) => {
        const m = r as {
          id: number
          relevance: number
          title: string
          updatedAt: number
          project: string
          account: string
          family: string
        }
        return {
          id: m.id,
          relevance: Math.max(m.relevance, 1e-6),
          title: m.title,
          updatedAt: m.updatedAt,
          project: m.project,
          account: m.account,
          family: m.family,
        }
      })
  }

  /** The newest subagent Session of `parent` whose own text matches every word: where a snippet comes from then. */
  childMatch(parent: Pick<SessionRow, 'account' | 'sessionId'>, words: string[]): number | undefined {
    const { conds, args } = this.#textConds(words)
    if (!conds.length) return undefined
    const r = this.#q(
      // CROSS JOIN keeps this order: the few subagent Sessions first, then the text of each.
      `SELECT c.id FROM sessions c CROSS JOIN text
       WHERE c.parent = ? AND c.account = ? AND c.parent != '' AND text.rowid = c.id AND ${conds.join(' AND ')}
       ORDER BY c.updated_at DESC LIMIT 1`,
    ).get(parent.sessionId, parent.account, ...args) as { id: number } | undefined
    return r?.id
  }

  #getTopOutlines(): readonly TopOutline[] {
    this.#syncCache()
    if (!this.#topOutlines) {
      const raw = this.#q(
        `SELECT id, updated_at AS updatedAt, project, account, family, script, cwd_gone AS cwdGone
         FROM sessions WHERE parent = '' ORDER BY updated_at DESC, id DESC`,
      ).all() as {
        id: number
        updatedAt: number
        project: string
        account: string
        family: string
        script: number
        cwdGone: number
      }[]
      this.#topOutlines = raw.map((r) => ({
        id: r.id,
        updatedAt: r.updatedAt,
        project: r.project,
        account: r.account,
        family: r.family,
        script: r.script === 1,
        cwdGone: r.cwdGone === 1,
      }))
    }
    return this.#topOutlines
  }

  #filterTop(f: Filters): TopOutline[] {
    const all = this.#getTopOutlines()
    const projSet = f.projects ? new Set(f.projects) : undefined
    const out: TopOutline[] = []
    for (let i = 0; i < all.length; i++) {
      const o = all[i]!
      if (!f.scripts && o.script) continue
      if (f.project !== undefined && o.project !== f.project) continue
      if (projSet && !projSet.has(o.project)) continue
      if (f.family && o.family !== f.family) continue
      if (f.account && o.account !== f.account) continue
      if (f.since && o.updatedAt < f.since) continue
      out.push(o)
    }
    return out
  }

  /** Top-level Sessions matching the filters, newest first. */
  recent(f: Filters, limit: number, offset: number): { rows: SessionRow[]; total: number } {
    const matched = this.#filterTop(f)
    const ids = matched.slice(offset, offset + limit).map((o) => o.id)
    if (!ids.length) return { rows: [], total: matched.length }
    const byId = new Map(this.rows(ids).map((r) => [r.id, r]))
    const rows = ids.map((id) => byId.get(id)!).filter(Boolean)
    return { rows, total: matched.length }
  }

  /** What grouping needs of every top-level Session matching the filters, newest first. */
  outline(f: Filters): Outline[] {
    return this.#filterTop(f)
  }

  /** The same for the given Session ids. */
  outlineOf(ids: number[]): Map<number, Outline> {
    const out = new Map<number, Outline>()
    if (!ids.length) return out
    for (const r of this.#q(
      `SELECT id, updated_at AS updatedAt, project, account, family FROM sessions
       WHERE id IN (SELECT value FROM json_each(?))`,
    ).all(JSON.stringify(ids)) as unknown as Outline[])
      out.set(r.id, r)
    return out
  }

  keysOf(ids: number[]): Map<number, { account: string; sessionId: string }> {
    const rows = this.#q(
      `SELECT id, account, session_id AS sessionId FROM sessions
       WHERE id IN (SELECT value FROM json_each(?))`,
    ).all(JSON.stringify(ids)) as unknown as { id: number; account: string; sessionId: string }[]
    return new Map(rows.map((r) => [r.id, r]))
  }

  rows(ids: number[]): SessionRow[] {
    if (!ids.length) return []
    return (
      this.#q(`SELECT ${COLS} FROM sessions WHERE id IN (SELECT value FROM json_each(?))`).all(
        JSON.stringify(ids),
      ) as Record<string, unknown>[]
    ).map(toRow)
  }

  /** The stored prompts and replies of a Session, for a snippet. */
  text(id: number): { prompts: string; replies: string } {
    const r = this.#q('SELECT prompts, replies FROM text WHERE rowid = ?').get(id) as
      | { prompts: string; replies: string }
      | undefined
    return r ?? { prompts: '', replies: '' }
  }

  /** ADR-0136: a Session's prompts, and the first of them as far as it is stored. */
  called(id: number): { prompts: string; first: string } {
    const r = this.#q(
      'SELECT text.prompts AS prompts, sessions.first_prompt AS first FROM text JOIN sessions ON sessions.id = text.rowid WHERE text.rowid = ?',
    ).get(id) as { prompts: string; first: string } | undefined
    return r ?? { prompts: '', first: '' }
  }

  /** ADR-0135: the Sessions a person started, each with a mark that changes when its text does. */
  own(): { id: number; sig: string; at: number }[] {
    const rows = this.#q(
      "SELECT id, updated_at, messages FROM sessions WHERE script = 0 AND parent = ''",
    ).all() as { id: number; updated_at: number; messages: number }[]
    return rows.map((r) => ({ id: r.id, sig: `${r.updated_at}:${r.messages}`, at: r.updated_at }))
  }

  /** How many subagent Sessions each Session (by account and id) started. */
  children(rows: SessionRow[]): Map<number, number> {
    const out = new Map<number, number>()
    if (!rows.length) return out
    if (rows.length === 1) {
      const r = rows[0]!
      const n = (
        this.#q("SELECT count(*) AS n FROM sessions WHERE parent = ? AND account = ? AND parent != ''").get(
          r.sessionId,
          r.account,
        ) as { n: number }
      ).n
      if (n) out.set(r.id, n)
      return out
    }
    // WHY: batch all page rows into one grouped index query instead of N per-row count queries.
    const byKey = new Map<string, number[]>()
    const sids = new Set<string>()
    for (const r of rows) {
      sids.add(r.sessionId)
      const k = `${r.account}\0${r.sessionId}`
      const list = byKey.get(k)
      if (list) list.push(r.id)
      else byKey.set(k, [r.id])
    }
    for (const c of this.#q(
      `SELECT parent, account, count(*) AS n FROM sessions
       WHERE parent != '' AND parent IN (SELECT value FROM json_each(?))
       GROUP BY parent, account`,
    ).all(JSON.stringify([...sids])) as { parent: string; account: string; n: number }[]) {
      const ids = byKey.get(`${c.account}\0${c.parent}`)
      if (ids) for (const id of ids) out.set(id, c.n)
    }
    return out
  }

  /** Sessions whose id is `id` or starts with it (eight characters or more). */
  find(id: string): SessionRow[] {
    const exact = this.#q(`SELECT ${COLS} FROM sessions WHERE session_id = ?`).all(id) as Record<
      string,
      unknown
    >[]
    if (exact.length || [...id].length < 8) return exact.map(toRow)
    return (
      this.#q(`SELECT ${COLS} FROM sessions WHERE session_id LIKE ? ESCAPE '\\' LIMIT 20`).all(
        `${id.replace(/[\\%_]/g, (c) => `\\${c}`)}%`,
      ) as Record<string, unknown>[]
    ).map(toRow)
  }

  /** Record paths of Sessions matching the filters (subagents included), newest first: what a tool-output scan reads. */
  paths(f: Filters): RecordPath[] {
    const w = this.#where({ ...f, scripts: true })
    return this.#q(
      `SELECT s.path, s.session_id AS sessionId, s.parent, s.account, s.family, s.updated_at AS updatedAt, s.script
       FROM sessions s WHERE ${w.sql}
       ORDER BY s.updated_at DESC`,
    ).all(...w.args) as unknown as RecordPath[]
  }

  /** The row of the Session read from `path`, which stays the same while the row is written again. */
  idOf(path: string): number | undefined {
    return (this.#q('SELECT id FROM sessions WHERE path = ?').get(path) as { id: number } | undefined)?.id
  }

  /** The Session that started `child`, by Account and id. */
  parentOf(account: string, sessionId: string): number | undefined {
    return (
      this.#q('SELECT id FROM sessions WHERE account = ? AND session_id = ?').get(account, sessionId) as
        | { id: number }
        | undefined
    )?.id
  }

  /** WHY: distinct top-level projects for short-name resolution without projects()'s GROUP BY + ORDER BY sort. */
  distinctProjects(): string[] {
    this.#syncCache()
    if (!this.#distinctProjects) {
      const seen = new Set<string>()
      for (const o of this.#getTopOutlines()) seen.add(o.project)
      this.#distinctProjects = [...seen]
    }
    return this.#distinctProjects
  }

  /** Every Project with how many top-level Sessions it has and their last activity. */
  projects(f: Filters): { project: string; sessions: number; updatedAt: number; gone: boolean }[] {
    const matched = this.#filterTop({ ...f, project: undefined })
    const byProj = new Map<string, { project: string; sessions: number; updatedAt: number; gone: boolean }>()
    for (let i = 0; i < matched.length; i++) {
      const o = matched[i]!
      const cur = byProj.get(o.project)
      if (cur) {
        cur.sessions++
        if (o.updatedAt > cur.updatedAt) cur.updatedAt = o.updatedAt
        if (!o.cwdGone) cur.gone = false
      } else {
        byProj.set(o.project, {
          project: o.project,
          sessions: 1,
          updatedAt: o.updatedAt,
          gone: o.cwdGone,
        })
      }
    }
    return [...byProj.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  }

  /** Per Account: record files known, Sessions stored, files that could not be read. */
  counts(): Map<string, { files: number; sessions: number; failed: number }> {
    this.#syncCache()
    if (!this.#counts) {
      const out = new Map<string, { files: number; sessions: number; failed: number }>()
      for (const r of this.#q(
        `SELECT account, count(*) AS files, sum(state = 'ok') AS sessions, sum(state = 'fail') AS failed
         FROM files GROUP BY account`,
      ).all() as { account: string; files: number; sessions: number; failed: number }[])
        out.set(r.account, { files: r.files, sessions: r.sessions ?? 0, failed: r.failed ?? 0 })
      this.#counts = out
    }
    return this.#counts
  }
}
