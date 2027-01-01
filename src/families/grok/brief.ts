import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { lstatOrNull, readRegularFile, realpathOrNull } from '../../core/fs-safe.ts'
import { isInside } from '../../core/live-sessions-procs.ts'
import type { Account } from '../../types.ts'
import { DigestBuilder } from '../shared/brief.ts'
import { parseRecord } from '../shared/history-text.ts'
import { ENTRIES } from '../sidechat.ts'

const MAX_BRIEF_TRANSCRIPT_BYTES = 64 * 1024 * 1024
const EDIT_TOOL = /edit|write|replace|patch/i

async function findSession(dir: string, id: string): Promise<string | undefined> {
  if (!id || /[/\\]/.test(id) || id === '.' || id === '..') return undefined
  try {
    for (const d of await readdir(join(dir, 'sessions'), { withFileTypes: true })) {
      if (!d.isDirectory()) continue
      const p = join(dir, 'sessions', d.name, id, 'chat_history.jsonl')
      const st = await lstatOrNull(p)
      if (st?.isFile() && !st.isSymbolicLink()) return p
    }
  } catch {}
  return undefined
}

export async function grokBrief(
  account: Account,
  session: { id?: string; transcriptPath?: string },
): Promise<string | undefined> {
  const file = session.transcriptPath ?? (session.id ? await findSession(account.dir, session.id) : undefined)
  if (!file) return undefined
  const [realRoot, realFile] = await Promise.all([
    realpathOrNull(join(account.dir, 'sessions')),
    realpathOrNull(file),
  ])
  if (!realRoot || !realFile || !isInside(realRoot, realFile)) return undefined
  const read = await readRegularFile(file, { encoding: 'utf8', maxBytes: MAX_BRIEF_TRANSCRIPT_BYTES })
  if (!read.ok) return undefined
  const b = new DigestBuilder()
  for (const line of read.data.split('\n')) {
    const rec = parseRecord(line)
    if (!rec) continue
    b.record(ENTRIES.grok!, rec)
    if (rec.type !== 'assistant' || !Array.isArray(rec.tool_calls)) continue
    for (const c of rec.tool_calls as ({ function?: unknown } | undefined)[]) {
      const call = (c?.function ?? c) as { name?: unknown; arguments?: unknown } | undefined
      if (typeof call?.name !== 'string' || !EDIT_TOOL.test(call.name) || typeof call.arguments !== 'string')
        continue
      const args = parseRecord(call.arguments)
      b.file(args?.path ?? args?.file_path ?? args?.target_file)
    }
  }
  return b.text()
}
