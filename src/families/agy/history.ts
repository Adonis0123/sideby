// WHY: Antigravity CLI's Session History (spec §3.33, ADR-0082, ADR-0088): lists top-level titled conversations
// from `conversation_summaries.db` (read-only) and reads user/assistant messages and tool output from
// `brain/<id>/.system_generated/logs/transcript.jsonl` when present as a regular file, never opening binary
// `conversations/<id>.db`.
import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { loadSqlite } from '../../core/history-index.ts'
import { mapLimit } from '../../core/live-sessions-procs.ts'
import type { HistoryFile, HistoryMessage, HistoryReader, ParsedSession } from '../history.ts'
import {
  fileLines,
  isoTime,
  parseRecord,
  SessionText,
  scanLines,
  str,
  titleFromText,
  typedText,
} from '../shared/history-text.ts'
import { agyTranscriptPath } from './live-sessions.ts'

const DB = 'conversation_summaries.db'

interface Row {
  conversation_id: string
  title: string
  step_count: number
  last_modified_time: string
  workspace_uris: string
}

const COLUMNS = 'conversation_id, title, step_count, last_modified_time, workspace_uris'
const TOP_LEVEL = "parent_conversation_id = '' AND nesting_depth = 0 AND title <> ''"

/** The rows `list` read last per Account, so `parse` does not open the database once per Session. */
const lastRowsByAccount = new Map<string, Map<string, Row>>()
const LAST_ROWS_MAX_ACCOUNTS = 64

const AGY_USER_BUF = Buffer.from('USER_INPUT')
const AGY_PLANNER_BUF = Buffer.from('PLANNER_RESPONSE')
const AGY_GENERIC_BUF = Buffer.from('GENERIC')
const keepAgyDialog = (b: Buffer): boolean =>
  b.indexOf(AGY_USER_BUF) !== -1 || b.indexOf(AGY_PLANNER_BUF) !== -1
const keepAgyTool = (b: Buffer): boolean => b.indexOf(AGY_GENERIC_BUF) !== -1

/** Rows of agy's summary database, opened read-only; empty when the file is not there. */
async function readRows(dir: string, where: string, args: string[] = []): Promise<Row[]> {
  const file = join(dir, DB)
  try {
    // WHY: use lstat so symlinked conversation_summaries.db cannot redirect read-only SQLite reads outside the folder (ADR-0088).
    const st = await lstat(file)
    if (!st.isFile() || st.isSymbolicLink()) return []
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }
  const sqlite = await loadSqlite()
  if (!sqlite) return []
  // A read-only open of a WAL database creates its `-wal` and `-shm` files when they are missing, which would write
  // into agy's folder. While agy has them (it is running), they are read as agy left them, to see its newest rows;
  // otherwise the file is opened as `immutable`, which creates nothing (tried with Node 22.23 on 2026-11-23).
  const live = (
    await Promise.all(
      ['-wal', '-shm'].map((x) =>
        lstat(file + x).then(
          (st) => st.isFile() && !st.isSymbolicLink(),
          () => false,
        ),
      ),
    )
  ).every(Boolean)
  let target: string | URL = file
  if (!live) {
    target = pathToFileURL(file)
    target.searchParams.set('immutable', '1')
  }
  const db = new sqlite.DatabaseSync(target, { readOnly: true })
  try {
    return db
      .prepare(`SELECT ${COLUMNS} FROM conversation_summaries WHERE ${where}`)
      .all(...args) as unknown as Row[]
  } finally {
    db.close()
  }
}

/** The key a Session is indexed by: its record file, which is never opened. */
const recordPath = (dir: string, id: string) => join(dir, 'conversations', `${id}.db`)

const USER_REQ_RE = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/
const EXTRA_META_RE = /<(ADDITIONAL_METADATA|CONTEXT_SUMMARY)>[\s\S]*?<\/\1>/g

export function transcriptForRecord(filePath: string): string | undefined {
  const id = basename(filePath, '.db')
  if (!plainId(id)) return undefined
  return agyTranscriptPath(dirname(dirname(filePath)), id)
}

async function regularTranscriptStat(filePath: string) {
  const tp = transcriptForRecord(filePath)
  if (!tp) return undefined
  try {
    const st = await lstat(tp)
    return st.isFile() ? { path: tp, size: st.size, mtimeMs: st.mtimeMs } : undefined
  } catch {
    return undefined
  }
}

export function userPromptFrom(content: unknown): string {
  const raw = str(content)
  if (!raw) return ''
  const matched = USER_REQ_RE.exec(raw)
  const inner = matched ? matched[1]! : raw.replace(EXTRA_META_RE, '')
  return typedText(inner)
}

/** The first local folder of the conversation's workspaces. */
function firstFolder(uris: string): string | undefined {
  try {
    const list: unknown = JSON.parse(uris)
    if (!Array.isArray(list)) return undefined
    for (const u of list) if (typeof u === 'string' && u.startsWith('file://')) return fileURLToPath(u)
  } catch {
    return undefined
  }
  return undefined
}

const plainId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id)

export interface AgySummaryRow {
  conversationId: string
  title: string
  cwd?: string
  updatedAt?: string
}

/**
 * WHY: ADR-0088 Live Session candidate resolution batches all open conversation ids into one read-only
 * `conversation_summaries.db` query under ADR-0082's WAL/immutable rule, keeping untitled top-level sessions.
 */
export async function readAgySummaries(
  dir: string,
  ids: readonly string[],
): Promise<Map<string, AgySummaryRow>> {
  const valid = [...new Set(ids)].filter(plainId)
  const out = new Map<string, AgySummaryRow>()
  if (!valid.length) return out
  const placeholders = valid.map(() => '?').join(', ')
  const rows = await readRows(
    dir,
    `conversation_id IN (${placeholders}) AND parent_conversation_id = '' AND nesting_depth = 0`,
    valid,
  )
  for (const r of rows) {
    if (!plainId(r.conversation_id)) continue
    const cwd = firstFolder(r.workspace_uris)
    const updatedAt = isoTime(r.last_modified_time)
    out.set(r.conversation_id, {
      conversationId: r.conversation_id,
      title: r.title ? titleFromText(r.title) : '',
      ...(cwd ? { cwd } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    })
  }
  return out
}

export const agyHistory: HistoryReader = {
  family: 'agy',

  async list(account) {
    const rows = await readRows(account.dir, `${TOP_LEVEL} ORDER BY last_modified_time DESC`)
    const valid = rows.filter((r) => plainId(r.conversation_id))
    // WHY: bound concurrent lstat calls and replace the per-account row cache each pass so deleted entries do not leak.
    const stats = await mapLimit(valid, 32, (r) =>
      regularTranscriptStat(recordPath(account.dir, r.conversation_id)),
    )
    const accRows = new Map<string, Row>()
    const out: HistoryFile[] = []
    for (let i = 0; i < valid.length; i++) {
      const r = valid[i]!
      const path = recordPath(account.dir, r.conversation_id)
      const at = Date.parse(r.last_modified_time)
      const tst = stats[i]
      accRows.set(path, r)
      const sigParts: unknown[] = [r.title, r.step_count, r.last_modified_time, r.workspace_uris]
      if (tst) sigParts.push(tst.size, Math.floor(tst.mtimeMs))
      out.push({
        path,
        sig: createHash('sha256').update(JSON.stringify(sigParts)).digest('hex').slice(0, 32),
        mtimeMs: Math.max(Number.isFinite(at) ? at : 0, tst ? tst.mtimeMs : 0),
      })
    }
    if (lastRowsByAccount.size >= LAST_ROWS_MAX_ACCOUNTS && !lastRowsByAccount.has(account.dir)) {
      const oldest = lastRowsByAccount.keys().next().value
      if (oldest !== undefined) lastRowsByAccount.delete(oldest)
    }
    lastRowsByAccount.set(account.dir, accRows)
    return out
  },

  async parse(file, account) {
    const id = basename(file.path, '.db')
    let row = lastRowsByAccount.get(account.dir)?.get(file.path)
    if (!row) [row] = await readRows(account.dir, `conversation_id = ? AND ${TOP_LEVEL}`, [id])
    if (!row || row.conversation_id !== id) return undefined
    const text = new SessionText()
    let startedAt: string | undefined
    let lastAt: string | undefined
    let model: string | undefined
    const tst = await regularTranscriptStat(file.path)
    if (tst) {
      await scanLines(
        tst.path,
        (line) => {
          const rec = parseRecord(line)
          if (!rec) return
          const at = isoTime(rec.created_at)
          if (at) {
            startedAt ??= at
            lastAt = at
          }
          if (rec.type === 'USER_INPUT') {
            const prompt = userPromptFrom(rec.content)
            if (prompt) text.prompt(prompt)
          } else if (rec.type === 'PLANNER_RESPONSE') {
            const m = str(rec.model)
            if (m) model = m
            const reply = str(rec.content)?.trim()
            if (reply) text.reply(reply)
          }
        },
        keepAgyDialog,
      )
    }
    const summaryUpdated = isoTime(row.last_modified_time)
    const updatedAt =
      summaryUpdated && lastAt
        ? Date.parse(lastAt) > Date.parse(summaryUpdated)
          ? lastAt
          : summaryUpdated
        : (summaryUpdated ?? lastAt)
    const s: ParsedSession = {
      sessionId: id,
      title: titleFromText(row.title),
      titleFrom: 'host',
      messages: text.count,
      script: false,
      prompts: text.prompts,
      replies: text.replies,
      ...(text.cut ? { cut: true } : {}),
    }
    const cwd = firstFolder(row.workspace_uris)
    if (cwd) s.cwd = cwd
    if (model) s.model = model
    if (startedAt) s.startedAt = startedAt
    if (updatedAt) s.updatedAt = updatedAt
    return s
  },

  async *messages(filePath: string, start?: number): AsyncGenerator<HistoryMessage> {
    const tst = await regularTranscriptStat(filePath)
    if (!tst) return
    for await (const line of fileLines(tst.path, keepAgyDialog, start)) {
      const rec = parseRecord(line)
      if (!rec) continue
      const at = isoTime(rec.created_at)
      if (rec.type === 'USER_INPUT') {
        const text = userPromptFrom(rec.content)
        if (text) yield { role: 'user', text, ...(at ? { at } : {}) }
      } else if (rec.type === 'PLANNER_RESPONSE') {
        const text = str(rec.content)?.trim()
        if (text) yield { role: 'assistant', text, ...(at ? { at } : {}) }
      }
    }
  },

  async *toolText(filePath: string): AsyncGenerator<string> {
    const tst = await regularTranscriptStat(filePath)
    if (!tst) return
    for await (const line of fileLines(tst.path, keepAgyTool)) {
      const rec = parseRecord(line)
      if (rec?.type !== 'GENERIC') continue
      const text = str(rec.content)?.trim()
      if (text) yield text
    }
  },
}
