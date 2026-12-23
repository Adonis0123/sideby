// pi's Session History (spec §3.33): one `sessions/<cwd>/<time>_<id>.jsonl` per Session under the Account's agent
// folder (tried with pi 1.3.0 on 2026-10-20). The first line is a `session` header with `id`, `cwd` and
// `timestamp`; `message` records hold the conversation and `session_info` records hold `--name` / `/name` titles.
import { join } from 'node:path'
import { mapLimit } from '../../core/live-sessions-procs.ts'
import type { HistoryFile, HistoryMessage, HistoryReader, ParsedSession } from '../history.ts'
import {
  blockText,
  dirEntries,
  fileLines,
  historyFile,
  isoTime,
  jsonText,
  parseRecord,
  SessionText,
  scanLines,
  str,
  titleFromText,
  typedText,
} from '../shared/history-text.ts'

const PI_HEAD_TYPE = /^\s*\{\s*"type"\s*:\s*"([^"\\]+)"/
const PI_TOOL_RESULT_HEAD =
  /^\s*\{\s*"type"\s*:\s*"message"(?:\s*,\s*"[a-zA-Z0-9_]+"\s*:\s*(?:"[^"\\]*"|\d+(?:\.\d+)?|true|false|null))*\s*,\s*"message"\s*:\s*\{\s*"role"\s*:\s*"toolResult"\s*[,}]/
const PI_TOOL_RESULT_STR = Buffer.from('"toolResult"')
const PI_TOOL_CALL_STR = Buffer.from('"toolCall"')
const PI_UNICODE_ESC = Buffer.from('\\u')
const PI_TS_NAME = Buffer.from('"timestamp"')

function topLevelPiType(b: Buffer): string | undefined {
  const m = PI_HEAD_TYPE.exec(b.subarray(0, Math.min(b.length, 64)).toString('latin1'))
  return m?.[1]
}

function isPiToolResultHead(b: Buffer): boolean {
  return PI_TOOL_RESULT_HEAD.test(b.subarray(0, Math.min(b.length, 512)).toString('latin1'))
}

function extractTimestamp(b: Buffer): string | undefined {
  const pos = b.indexOf(PI_TS_NAME)
  if (pos === -1) return undefined
  let p = pos + PI_TS_NAME.length
  while (p < b.length && (b[p] === 32 || b[p] === 9)) p++
  if (p >= b.length || b[p] !== 58) return undefined
  p++
  while (p < b.length && (b[p] === 32 || b[p] === 9)) p++
  if (p >= b.length) return undefined
  if (b[p] === 34) {
    const end = b.indexOf(34, p + 1)
    if (end === -1 || end - p > 64) return undefined
    return isoTime(b.subarray(p + 1, end).toString('utf8'))
  }
  let end = p
  while (end < b.length && end - p < 32) {
    const c = b[end]!
    if ((c >= 48 && c <= 57) || c === 46) end++
    else break
  }
  return end > p ? isoTime(Number(b.subarray(p, end).toString('utf8'))) : undefined
}

// WHY: skip only lines whose anchored top-level JSON header proves non-match; spaced/mixed/reordered lines fall back to JSON.parse.
const keepPiMessages = (b: Buffer): boolean => {
  const t = topLevelPiType(b)
  if (t !== undefined && t !== 'message') return false
  if (t === 'message' && isPiToolResultHead(b)) return false
  return true
}
const keepPiTool = (b: Buffer): boolean =>
  b.indexOf(PI_TOOL_RESULT_STR) !== -1 ||
  b.indexOf(PI_TOOL_CALL_STR) !== -1 ||
  b.indexOf(PI_UNICODE_ESC) !== -1

type Msg = { role?: unknown; content?: unknown; model?: unknown }

function toolNames(m: Msg): string[] {
  if (!Array.isArray(m.content)) return []
  return m.content
    .filter((b) => b && typeof b === 'object' && (b as { type?: unknown }).type === 'toolCall')
    .map((b) => str((b as { name?: unknown }).name) ?? 'tool')
}

export const piHistory: HistoryReader = {
  family: 'pi',

  async list(account) {
    const root = join(account.dir, 'sessions')
    const cwdDirs = (await dirEntries(root)).filter((c) => c.isDirectory())
    // WHY: parallelize session directory walks and file stats with bounded concurrency instead of serial awaits.
    const paths = (
      await mapLimit(cwdDirs, 16, async (c) => {
        const cdir = join(root, c.name)
        return (await dirEntries(cdir))
          .filter((e) => e.isFile() && e.name.endsWith('.jsonl'))
          .map((e) => join(cdir, e.name))
      })
    ).flat()
    const files = await mapLimit(paths, 32, (p) => historyFile(p))
    return files.filter((f): f is HistoryFile => f !== undefined)
  },

  async parse(file) {
    let sessionId: string | undefined
    let cwd: string | undefined
    let sessionName: string | undefined
    let model: string | undefined
    let startedAt: string | undefined
    let updatedAt: string | undefined
    const text = new SessionText()
    // WHY: skip UTF-8 decoding and JSON.parse on huge toolResult lines while still tracking their timestamps in bytes.
    await scanLines(
      file.path,
      (line) => {
        const rec = parseRecord(line)
        if (!rec) return
        const at = isoTime(rec.timestamp)
        if (at) {
          startedAt ??= at
          updatedAt = at
        }
        if (rec.type === 'session') {
          sessionId ??= str(rec.id)
          cwd ??= str(rec.cwd)
        } else if (rec.type === 'session_info') {
          // WHY: pi `--name` and `/name` append `session_info`; an empty name clears the title (pi 1.8 session-manager).
          sessionName = typeof rec.name === 'string' ? rec.name.trim() || undefined : undefined
        } else if (rec.type === 'message') {
          const m = (rec.message ?? {}) as Msg
          if (m.role === 'user') {
            const t = typedText(blockText(m.content))
            if (t) text.prompt(t)
          } else if (m.role === 'assistant') {
            model = str(m.model) ?? model
            const t = blockText(m.content).trim()
            if (t) text.reply(t)
          }
        }
      },
      (b) => {
        const t = topLevelPiType(b)
        if (t === undefined || t === 'session' || t === 'session_info') return true
        if (t === 'message' && !isPiToolResultHead(b)) return true
        const at = extractTimestamp(b)
        if (at) {
          startedAt ??= at
          updatedAt = at
        } else if (b.indexOf(PI_TS_NAME) !== -1) {
          return true
        }
        return false
      },
    )
    if (!sessionId || !text.count) return undefined
    const namedTitle = sessionName ? titleFromText(sessionName) : ''
    const promptTitle = text.first ? titleFromText(text.first) : ''
    const s: ParsedSession = {
      sessionId,
      titleFrom: namedTitle ? 'user' : promptTitle ? 'prompt' : 'none',
      messages: text.count,
      script: false,
      prompts: text.prompts,
      replies: text.replies,
      ...(text.cut ? { cut: true } : {}),
    }
    const chosenTitle = namedTitle || promptTitle
    if (chosenTitle) s.title = chosenTitle
    if (cwd) s.cwd = cwd
    if (model) s.model = model
    if (startedAt) s.startedAt = startedAt
    if (updatedAt) s.updatedAt = updatedAt
    return s
  },

  async *messages(path, start) {
    for await (const line of fileLines(path, keepPiMessages, start)) {
      const rec = parseRecord(line)
      const m = (rec?.message ?? {}) as Msg
      const at = isoTime(rec?.timestamp)
      const when = at ? { at } : {}
      if (m.role === 'user') {
        const text = typedText(blockText(m.content))
        if (text) yield { role: 'user', text, ...when } satisfies HistoryMessage
      } else if (m.role === 'assistant') {
        const text = blockText(m.content).trim()
        if (text) yield { role: 'assistant', text, ...when }
        for (const tool of toolNames(m)) yield { role: 'tool', text: tool, tool, ...when }
      }
    }
  },

  async scanMessages(path, onMsg) {
    await scanLines(
      path,
      (line) => {
        const rec = parseRecord(line)
        const m = (rec?.message ?? {}) as Msg
        const at = isoTime(rec?.timestamp)
        const when = at ? { at } : {}
        if (m.role === 'user') {
          const text = typedText(blockText(m.content))
          if (text && onMsg({ role: 'user', text, ...when }) === false) return false
        } else if (m.role === 'assistant') {
          const text = blockText(m.content).trim()
          if (text && onMsg({ role: 'assistant', text, ...when }) === false) return false
          for (const tool of toolNames(m)) {
            if (onMsg({ role: 'tool', text: tool, tool, ...when }) === false) return false
          }
        }
      },
      keepPiMessages,
    )
  },

  async *toolText(path) {
    for await (const line of fileLines(path, keepPiTool)) {
      const m = (parseRecord(line)?.message ?? {}) as Msg
      if (m.role === 'toolResult') yield jsonText(m.content)
      else if (m.role === 'assistant' && Array.isArray(m.content))
        for (const b of m.content as { type?: unknown; arguments?: unknown }[])
          if (b?.type === 'toolCall') yield jsonText(b.arguments)
    }
  },
}
