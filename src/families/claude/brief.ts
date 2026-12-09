// A Brief from a Claude Code session file (`projects/<dir>/<id>.jsonl`), for when the session could not write one.
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { lstatOrNull, readRegularFile, realpathOrNull } from '../../core/fs-safe.ts'
import { isInside } from '../../core/live-sessions-procs.ts'
import type { Account } from '../../types.ts'
import { DigestBuilder, formatDigest } from '../shared/brief.ts'

const MAX_BRIEF_TRANSCRIPT_BYTES = 64 * 1024 * 1024
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

type Block = {
  type?: unknown
  text?: unknown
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
  } catch {
    // no projects yet
  }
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
  const text = read.data
  const b = new DigestBuilder()
  for (const line of text.split('\n')) {
    let o: { type?: unknown; isMeta?: unknown; message?: { content?: unknown } }
    try {
      o = JSON.parse(line)
    } catch {
      continue
    }
    if ((o.type !== 'user' && o.type !== 'assistant') || o.isMeta === true) continue
    const content = o.message?.content
    const blocks: Block[] =
      typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : []
    for (const blk of blocks) {
      if (blk.type === 'text' && typeof blk.text === 'string') {
        if (o.type === 'user') b.user(blk.text)
        else b.assistant(blk.text)
      } else if (blk.type === 'tool_use' && typeof blk.name === 'string' && EDITS.has(blk.name))
        b.file(blk.input?.file_path ?? blk.input?.notebook_path)
    }
  }
  const d = b.result()
  return d ? formatDigest(d) : undefined
}
