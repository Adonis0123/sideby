// ADR-0174: whether the turn that runs now is the one that writes the Brief. Only that one may be cut when the user
// would rather not wait; every other turn is the user's own work.
import { open } from 'node:fs/promises'

const TAIL_BYTES = 2 * 1024 * 1024

type Rec = Record<string, unknown>
const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {})

function text(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((b) => rec(b))
    .filter((b) => b.type === 'text' || b.type === 'input_text')
    .map((b) => (typeof b.text === 'string' ? b.text : ''))
    .join('\n')
}

/**
 * ADR-0174: what began or joined a turn by this record of Claude Code or Codex; undefined when it is nothing of the kind.
 * What only waits in the queue, or came into a turn under way, is `null`: that turn is not only about the Brief.
 */
function told(line: string): string | null | undefined {
  let r: Rec
  try {
    r = rec(JSON.parse(line))
  } catch {
    return undefined
  }
  if (r.type === 'queue-operation' && r.operation === 'enqueue') return null
  if (r.type === 'attachment' && rec(r.attachment).type === 'queued_command') return null
  const p = rec(r.payload)
  const said =
    r.type === 'user'
      ? text(rec(r.message).content)
      : r.type === 'response_item' && p.type === 'message' && p.role === 'user'
        ? text(p.content)
        : ''
  return said || undefined
}

/**
 * ADR-0174: whether the session may have been told something since its record was `size` long, which is how long it was
 * when its last turn ended. What cannot be read counts as yes. WHY: a Host goes on writing after its hook, so a time
 * says nothing.
 */
export async function toldSince(transcript: string | undefined, size: number | undefined): Promise<boolean> {
  if (!transcript || size === undefined) return true
  try {
    const file = await open(transcript, 'r')
    try {
      const more = (await file.stat()).size - size
      if (more < 0 || more > TAIL_BYTES) return true
      const buf = Buffer.alloc(more)
      await file.read(buf, 0, more, size)
      return buf
        .toString('utf8')
        .split('\n')
        .some((line) => told(line) !== undefined || /"type":\s*"user"/.test(line))
    } finally {
      await file.close()
    }
  } catch {
    return true
  }
}

/** ADR-0174: true only when the last thing the session was told is to write `brief`. Not readable, or another Host's record: false. */
export async function writesBrief(transcript: string | undefined, brief: string): Promise<boolean> {
  if (!transcript) return false
  try {
    const file = await open(transcript, 'r')
    try {
      const { size } = await file.stat()
      const from = Math.max(0, size - TAIL_BYTES)
      const buf = Buffer.alloc(size - from)
      await file.read(buf, 0, buf.length, from)
      const lines = buf.toString('utf8').split('\n')
      if (from) lines.shift()
      for (const line of lines.reverse()) {
        const said = told(line)
        if (said !== undefined) return said?.includes(brief) === true
      }
      return false
    } finally {
      await file.close()
    }
  } catch {
    return false
  }
}
