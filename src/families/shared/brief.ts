// WHY: spec §3.17 "Handoff Brief": what sideby puts together itself when the session could not write its Brief. Imported
// only when that happens, so a launch never pays for it.
import { oneLine, withoutKeys } from '../../core/sidechat-excerpt.ts'
import type { RecordEntry } from '../sidechat.ts'
import { cutText } from './history-text.ts'

export const DIGEST = {
  first: 8_000,
  message: 4_000,
  conversation: 24_000,
  summary: 10_000,
  calls: 8,
  call: 300,
} as const

const LEFT_OUT = '\n… [middle left out] …\n'

// WHY: an orchestrated worker needs its own terminal handle to report back (ADR-0010), and it has the shape of a key.
const HANDLE = /((?<![\w/-])term_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![\w@-]|:\S))/i
const keysOut = (s: string): string =>
  s
    .split(HANDLE)
    .map((part, i) => (i % 2 ? part : withoutKeys(part)))
    .join('')

// WHY: a key or an address with a password, split by the first, rough cut, has no shape left to know it by.
function withoutSplitWord(s: string, from: 'start' | 'end', most: number): string {
  let n = 0
  while (n < most && n < s.length && /\S/.test(from === 'end' ? s[s.length - 1 - n]! : s[n]!)) n++
  return from === 'end' ? s.slice(0, s.length - n) : s.slice(n)
}

/** WHY: a question or a conclusion stands at the end of a long message, so both ends stay. Keys go before the cut. */
export function shorten(text: string, max: number): string {
  const all = text.trim()
  const rough =
    all.length > max * 4
      ? [
          withoutSplitWord(all.slice(0, max * 2), 'end', max),
          withoutSplitWord(all.slice(-max * 2), 'start', max),
        ].join(LEFT_OUT)
      : all
  const clean = keysOut(rough)
  if (clean.length <= max) return clean
  const room = max - LEFT_OUT.length
  const head = cutText(clean, Math.ceil(room * 0.6))
  const tail = clean.slice(clean.length - (room - head.length)).replace(/^[\uDC00-\uDFFF]/, '')
  return `${head.trimEnd()}${LEFT_OUT}${tail.trimStart()}`
}

interface Said {
  role: 'user' | 'assistant' | 'message'
  text: string
}

interface Call {
  tool: string
  input: string
  id?: string
  ended: boolean
}

export class DigestBuilder {
  private said: Said[] = []
  private calls: Call[] = []
  private files = new Set<string>()
  private kept = ''

  /** WHY: one record a Host wrote in a shape nobody knows must not cost the whole Brief. */
  record(
    read: (rec: Record<string, unknown>, when: { at?: string }) => Iterable<RecordEntry>,
    rec: Record<string, unknown>,
  ) {
    try {
      for (const e of read(rec, {})) this.entry(e)
    } catch {}
  }
  entry(e: RecordEntry) {
    if (e.kind === 'call') {
      this.calls.push({
        tool: e.tool,
        input: e.input,
        ...(e.id ? { id: e.id } : {}),
        ended: false,
      })
      if (this.calls.length > DIGEST.calls) this.calls.shift()
    } else if (e.kind === 'result') {
      const call = this.calls.find((c) => c.id === e.id && !c.ended)
      if (call) call.ended = true
    } else if (e.text.trim()) this.said.push({ role: e.kind, text: e.text })
  }
  file(path: unknown) {
    if (typeof path === 'string' && path) this.files.add(path)
  }
  /** WHY: what the session wrote for itself when its context ran full; the newest one covers the others. */
  summary(text: string) {
    this.kept = text
  }
  picture(path: string) {
    const last = this.said.at(-1)
    if (last?.role === 'user') last.text += `\n(picture: ${path})`
    else this.said.push({ role: 'user', text: `(picture: ${path})` })
  }

  /**
   * WHY: The messages that fit, in order: the latest exchange first, then every request of the user with the reply it
   * answers, then the rest from the newest on. A plain "go ahead" means nothing without the proposal before it.
   */
  private conversation(skip: Said | undefined): string[] {
    const all = this.said.filter((m) => m !== skip)
    const rank = new Map<Said, number>()
    this.said.forEach((m, i) => {
      if (m.role !== 'user') return
      rank.set(m, 1)
      const before = this.said[i - 1]
      if (before?.role === 'assistant') rank.set(before, 1)
    })
    for (const role of ['user', 'assistant'] as const) {
      const last = this.said.findLast((m) => m.role === role)
      if (last) rank.set(last, 0)
    }
    const at = new Map(all.map((m, i) => [m, i]))
    const order = [...all].sort((a, b) => (rank.get(a) ?? 2) - (rank.get(b) ?? 2) || at.get(b)! - at.get(a)!)
    const kept = new Map<Said, string>()
    let room: number = DIGEST.conversation
    for (const m of order) {
      const line = `**${m.role === 'message' ? 'message from another session or program' : m.role}:** ${shorten(m.text, DIGEST.message)}`
      if (line.length > room) continue
      room -= line.length
      kept.set(m, line)
    }
    // WHY: each gap is marked where it is, or a "yes" would read as the answer to an older question before the gap.
    const out: string[] = []
    let gap = 0
    const mark = () => {
      if (gap) out.push(`(${gap} ${gap === 1 ? 'message' : 'messages'} left out here.)`)
      gap = 0
    }
    for (const m of all) {
      const line = kept.get(m)
      if (line === undefined) gap++
      else {
        mark()
        out.push(line)
      }
    }
    mark()
    return out
  }

  text(): string | undefined {
    if (!this.said.length && !this.files.size && !this.kept && !this.calls.length) return undefined
    const first = this.said.find((m) => m.role === 'user')
    const out = ['## Task (first request)', '', first ? shorten(first.text, DIGEST.first) : '(not found)', '']
    if (this.kept)
      out.push(
        '## Summary the previous session wrote for itself when its context ran full',
        '',
        shorten(this.kept, DIGEST.summary),
        '',
      )
    out.push('## Conversation, oldest first', '')
    for (const line of this.conversation(first)) out.push(line, '')
    if (this.calls.length) {
      out.push('## Last tool calls, oldest first', '')
      for (const c of this.calls)
        out.push(
          `- ${`${c.tool} ${shorten(oneLine(c.input), DIGEST.call)}`.trimEnd()}${c.id && !c.ended ? ' (no result in the record: it may have stopped midway)' : ''}`,
        )
      out.push('')
    }
    out.push('## Files changed with the editing tools', '')
    out.push(
      ...(this.files.size
        ? [...this.files].map((f) => `- ${keysOut(f)}`)
        : ['(none; a command may have changed files, so look at the repository)']),
      '',
    )
    return out.join('\n')
  }
}
