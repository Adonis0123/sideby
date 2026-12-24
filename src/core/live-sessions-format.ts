// WHY: pure formatting helpers for Live Sessions labels and references, importing only `leaf-util.ts`, so leaf modules such as
// `session-handoffs.ts` can update labels/references without pulling in family readers (ADR-0039, ADR-0121).

import { ANSWER_IN_USERS_LANGUAGE } from './leaf-util.ts'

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

/** ADR-0134: English, whatever the Panel's language, since another AI reads it; the title stays as it is. */
export function referenceText(s: ReferenceFields): string {
  const id = shortId(s.sessionId)
  const parts = [
    `${s.accountLabel}'s session ${id}${s.title ? ` (${s.title})` : ''}${s.guessed ? ' (its newest session, a guess)' : ''}`,
  ]
  if (s.cwd) parts.push(`working directory ${s.cwd}`)
  if (s.transcript) parts.push(`record at ${s.transcript}`)
  const tail = s.transcript ? 'Read its record for the context.' : `Resume it with \`${s.resumeCommand}\`.`
  return `${parts.join(', ')}. ${tail} ${ANSWER_IN_USERS_LANGUAGE}`
}
