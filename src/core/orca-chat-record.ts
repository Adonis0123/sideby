// WHY: ADR-0096 (amended 2026-12-30) the one read of Orca's own Chat record. `orca agent read` shows the replies of
// every AI a Chat has used without saying whose they are, so a Chat switched to Antigravity looks like an old one.
import { createHash } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { lstatOrNull } from './fs-safe.ts'
import { loadSqlite } from './history-index.ts'

const ORCA_CHAT_DB = 'agent-session-domain.db'
const ORCA_RECORD_SCHEMA = 2
const BUSY_TIMEOUT_MS = 300

/**
 * True only when Orca's record says the Chat came from another AI and never held an Antigravity conversation, and its
 * own slot is empty. Anything missing, busy or unknown is false.
 *
 * WHY: the empty slot alone proves nothing: a Chat whose conversation lives in an extra Account's folder has one too.
 * Only single fields are selected, because the whole record also holds the last prompt and lease tokens.
 * The database is read only while Orca has it open: SQLite would otherwise create its `-wal` and `-shm` files.
 */
export async function isOrcaChatSwitchedToAgy(slotDir: string, sessionId: string): Promise<boolean> {
  const ownSlot = createHash('sha256').update(sessionId).digest('hex').slice(0, 32)
  if (basename(slotDir) !== ownSlot || !(await lstatOrNull(slotDir))?.isDirectory()) return false
  const conversations = join(slotDir, 'conversations')
  if (!(await lstatOrNull(conversations))?.isDirectory()) return false
  const held = await readdir(conversations).catch(() => null)
  if (held?.length !== 0) return false
  const file = join(dirname(dirname(slotDir)), ORCA_CHAT_DB)
  for (const part of [file, `${file}-wal`, `${file}-shm`])
    if (!(await lstatOrNull(part))?.isFile()) return false
  const sqlite = await loadSqlite()
  if (!sqlite) return false
  let db: InstanceType<typeof sqlite.DatabaseSync> | undefined
  try {
    db = new sqlite.DatabaseSync(file, { readOnly: true })
    db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`)
    const row = db
      .prepare(
        `SELECT json_extract(record_json, '$.providerHandoff.fromProvider') AS cameFrom
           FROM agent_session_records
          WHERE session_id = ?1
            AND json_extract(record_json, '$.schemaVersion') = ${ORCA_RECORD_SCHEMA}
            AND json_extract(record_json, '$.provider') = 'antigravity'
            AND json_type(record_json, '$.providerHandoff.fromProvider') = 'text'
            AND json_type(record_json, '$.providerHandleChain') = 'array'
            AND json_array_length(record_json, '$.providerHandleChain') = 0
            AND NOT EXISTS (SELECT 1 FROM agent_session_past_conversations
                             WHERE session_id = ?1 AND provider = 'antigravity')`,
      )
      .get(sessionId)
    const from = typeof row?.cameFrom === 'string' ? row.cameFrom.trim() : ''
    return from !== '' && from !== 'antigravity'
  } catch {
    return false
  } finally {
    db?.close()
  }
}
