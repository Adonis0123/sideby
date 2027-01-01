import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { lstatOrNull, readRegularFile, realpathOrNull } from '../../core/fs-safe.ts'
import { isInside } from '../../core/live-sessions-procs.ts'
import type { Account } from '../../types.ts'
import { DigestBuilder } from '../shared/brief.ts'
import { blockText, parseRecord } from '../shared/history-text.ts'
import { ENTRIES } from '../sidechat.ts'

const MAX_BRIEF_TRANSCRIPT_BYTES = 64 * 1024 * 1024
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
// WHY: Claude Code 2.1.358 writes the file of a pasted picture as a meta record of its own, right after the prompt.
const PICTURE = /^\[Image: source: (\/.+)\]$/

type Block = {
  type?: unknown
  name?: unknown
  input?: { file_path?: unknown; notebook_path?: unknown }
}

async function findSession(dir: string, id: string): Promise<string | undefined> {
  if (!id || /[/\\]/.test(id) || id === '.' || id === '..') return undefined
  try {
    for (const d of await readdir(join(dir, 'projects'), { withFileTypes: true })) {
      if (!d.isDirectory()) continue
      const p = join(dir, 'projects', d.name, `${id}.jsonl`)
      const st = await lstatOrNull(p)
      if (st?.isFile() && !st.isSymbolicLink()) return p
    }
  } catch {}
  return undefined
}

export async function claudeBrief(
  account: Account,
  session: { id?: string; transcriptPath?: string },
): Promise<string | undefined> {
  const file = session.transcriptPath ?? (session.id ? await findSession(account.dir, session.id) : undefined)
  if (!file) return undefined
  // WHY: open via O_NOFOLLOW inside `<account.dir>/projects` so a symlinked or outside transcriptPath is never read (ADR-0121).
  const [realRoot, realFile] = await Promise.all([
    realpathOrNull(join(account.dir, 'projects')),
    realpathOrNull(file),
  ])
  if (!realRoot || !realFile || !isInside(realRoot, realFile)) return undefined
  const read = await readRegularFile(file, { encoding: 'utf8', maxBytes: MAX_BRIEF_TRANSCRIPT_BYTES })
  if (!read.ok) return undefined
  const b = new DigestBuilder()
  for (const line of read.data.split('\n')) {
    const rec = parseRecord(line)
    if (!rec || rec.isSidechain === true) continue
    b.record(ENTRIES.claude!, rec)
    const content = (rec.message as { content?: unknown } | undefined)?.content
    if (rec.type === 'user') {
      if (rec.isCompactSummary === true) b.summary(blockText(content))
      const picture = rec.isMeta === true ? PICTURE.exec(blockText(content).trim())?.[1] : undefined
      if (picture) b.picture(picture)
    } else if (rec.type === 'assistant' && Array.isArray(content))
      for (const blk of content as Block[])
        if (blk?.type === 'tool_use' && typeof blk.name === 'string' && EDITS.has(blk.name))
          b.file(blk.input?.file_path ?? blk.input?.notebook_path)
  }
  return b.text()
}
