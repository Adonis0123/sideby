// WHY: pure formatting helpers for Live Sessions labels and references, kept dependency-free so leaf modules such as
// `session-handoffs.ts` can update labels/references without pulling in family readers (ADR-0039, ADR-0121).

export const shortId = (id: string): string => id.slice(0, 8)

export const sessionLabel = (accountLabel: string, title: string, id: string): string =>
  [accountLabel, title, shortId(id)].filter(Boolean).join(' · ')

export interface ReferenceFields {
  accountLabel: string
  sessionId: string
  title: string
  cwd?: string
  transcript?: string
  guessed: boolean
  resumeCommand: string
}

export function referenceText(s: ReferenceFields, lang: 'en' | 'zh'): string {
  const id = shortId(s.sessionId)
  if (lang === 'zh') {
    const parts = [
      `${s.accountLabel} 的会话 ${id}${s.title ? `（${s.title}）` : ''}${s.guessed ? '（最新会话，推测）' : ''}`,
    ]
    if (s.cwd) parts.push(`工作目录 ${s.cwd}`)
    if (s.transcript) parts.push(`记录在 ${s.transcript}`)
    const tail = s.transcript ? '去读它的记录了解上下文。' : `用 \`${s.resumeCommand}\` 恢复它。`
    return `${parts.join('，')}。${tail}`
  }
  const parts = [
    `${s.accountLabel}'s session ${id}${s.title ? ` (${s.title})` : ''}${s.guessed ? ' (its newest session, a guess)' : ''}`,
  ]
  if (s.cwd) parts.push(`working directory ${s.cwd}`)
  if (s.transcript) parts.push(`record at ${s.transcript}`)
  const tail = s.transcript ? 'Read its record for the context.' : `Resume it with \`${s.resumeCommand}\`.`
  return `${parts.join(', ')}. ${tail}`
}
