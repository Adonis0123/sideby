import { readFile } from 'node:fs/promises'
import type { Account } from '../../types.ts'
import { DigestBuilder } from '../shared/brief.ts'
import { blockText, parseRecord } from '../shared/history-text.ts'
import { ENTRIES } from '../sidechat.ts'

const PATCH_FILE = /^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm

export async function codexBrief(
  _account: Account,
  session: { id?: string; transcriptPath?: string },
): Promise<string | undefined> {
  const file = session.transcriptPath
  if (!file) return undefined
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch {
    return undefined
  }
  const b = new DigestBuilder()
  for (const line of text.split('\n')) {
    if (!line.includes('"response_item"')) continue
    const rec = parseRecord(line)
    if (!rec) continue
    b.record(ENTRIES.codex!, rec)
    const p = rec.payload as Record<string, unknown> | undefined
    // WHY: a session that stops at its limit ends on commentary, which the side chat leaves out.
    if (p?.type === 'message' && p.role === 'assistant' && p.channel === 'commentary')
      b.entry({ kind: 'assistant', text: blockText(p.content, ['output_text']) })
    if (p?.type === 'custom_tool_call' && p.name === 'apply_patch' && typeof p.input === 'string')
      for (const m of p.input.matchAll(PATCH_FILE)) b.file(m[1]!.trim())
  }
  return b.text()
}
