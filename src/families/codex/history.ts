// Codex's Session History (spec §3.33): one `sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl` per Session (tried with
// Codex CLI 0.163.0 on 2026-10-20). The first line, `session_meta`, gives the id, working directory, branch and how the
// Session was started; only those fields are read from it, never its account ids or instructions. Titles live apart,
// in `session_index.jsonl` (`thread_name`).
import { statSync } from 'node:fs'
import { stat } from 'node:fs/promises'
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

const ROLLOUT_PREFIX = 'rollout-'
const JSONL_EXT = '.jsonl'
const TYPE_KEY = Buffer.from('"type":"')
const T_SESSION_META = Buffer.from('session_meta"')
const T_TURN_CONTEXT = Buffer.from('turn_context"')
const T_RESPONSE_ITEM = Buffer.from('response_item"')
// Tool output and reasoning items, never read: their (often huge) lines are not parsed.
const S_FUNC_OUT = Buffer.from('function_call_output"')
const S_CUSTOM_OUT = Buffer.from('custom_tool_call_output"')
const S_SHELL_OUT = Buffer.from('local_shell_call_output"')
const S_REASONING = Buffer.from('reasoning"')
const TOOL_FUNC = Buffer.from('"function_call')
const TOOL_CUSTOM = Buffer.from('"custom_tool_call')
const TOOL_SHELL = Buffer.from('"local_shell_call')

function matchAt(b: Buffer, off: number, tok: Buffer): boolean {
  const len = tok.length
  if (off + len > b.length) return false
  for (let i = 0; i < len; i++) if (b[off + i] !== tok[i]) return false
  return true
}

function keepCodexLine(b: Buffer, responseOnly: boolean): boolean {
  let pos = b.indexOf(TYPE_KEY)
  let want = false
  while (pos !== -1) {
    const p = pos + 8
    const c = b[p]
    if (
      (c === 102 && matchAt(b, p, S_FUNC_OUT)) ||
      (c === 99 && matchAt(b, p, S_CUSTOM_OUT)) ||
      (c === 108 && matchAt(b, p, S_SHELL_OUT)) ||
      (c === 114 && matchAt(b, p, S_REASONING))
    )
      return false
    if (!want) {
      if (c === 114 && matchAt(b, p, T_RESPONSE_ITEM)) want = true
      else if (!responseOnly) {
        if (c === 115 && matchAt(b, p, T_SESSION_META)) want = true
        else if (c === 116 && matchAt(b, p, T_TURN_CONTEXT)) want = true
      }
    }
    pos = b.indexOf(TYPE_KEY, p)
  }
  return want
}

const keepCodexParse = (b: Buffer): boolean => keepCodexLine(b, false)
const keepCodexMessages = (b: Buffer): boolean => keepCodexLine(b, true)
const RESP_ITEM_BUF = Buffer.from('"type":"response_item"')
const keepCodexTool = (b: Buffer): boolean =>
  b.indexOf(RESP_ITEM_BUF) !== -1 &&
  (b.indexOf(TOOL_FUNC) !== -1 || b.indexOf(TOOL_CUSTOM) !== -1 || b.indexOf(TOOL_SHELL) !== -1)

// WHY: bounded in-memory memo avoids re-parsing session_index.jsonl and re-reading unchanged date folders on repeated syncs.
const titlesMemo = new Map<string, { sig: string; map: Map<string, string> }>()
const TITLES_MEMO_MAX = 64
const codexDirCache = new Map<string, { sig: string; files: string[]; subDirs: string[] }>()
const CODEX_DIR_CACHE_MAX = 4096

function codexDirSig(dir: string): string | undefined {
  try {
    const st = statSync(dir, { throwIfNoEntry: false })
    return st?.isDirectory() ? `${st.mtimeMs}:${st.ctimeMs}:${st.ino}` : undefined
  } catch {
    return undefined
  }
}

/**
 * A person started the Session in Codex itself (the TUI, the desktop app or an editor), not `codex exec`, an
 * automation or another agent driving Codex's app server.
 */
export function codexInteractive(meta: Record<string, unknown>): boolean {
  const source = meta.source
  if (source !== 'cli' && source !== 'vscode') return false
  if (meta.thread_source === 'automation') return false
  const originator = str(meta.originator)
  return !originator || /codex/i.test(originator)
}

async function listRolloutPaths(dir: string): Promise<string[]> {
  const sig = codexDirSig(dir)
  const cached = sig ? codexDirCache.get(dir) : undefined
  let files: string[]
  let subDirs: string[]
  if (cached && cached.sig === sig) {
    files = cached.files
    subDirs = cached.subDirs
  } else {
    const entries = await dirEntries(dir)
    files = []
    subDirs = []
    for (const e of entries) {
      const p = join(dir, e.name)
      if (e.isDirectory()) subDirs.push(p)
      else if (
        e.isFile() &&
        e.name.startsWith(ROLLOUT_PREFIX) &&
        e.name.endsWith(JSONL_EXT) &&
        e.name.length > ROLLOUT_PREFIX.length + JSONL_EXT.length
      )
        files.push(p)
    }
    if (sig) {
      if (codexDirCache.size >= CODEX_DIR_CACHE_MAX && !codexDirCache.has(dir)) {
        const oldest = codexDirCache.keys().next().value
        if (oldest !== undefined) codexDirCache.delete(oldest)
      }
      codexDirCache.set(dir, { sig, files, subDirs })
    }
  }
  if (!subDirs.length) return files
  const nested = await mapLimit(subDirs, 16, listRolloutPaths)
  return files.concat(nested.flat())
}

type Item = { type?: unknown; role?: unknown; content?: unknown; name?: unknown; channel?: unknown }

// A reply the model wrote for the person (`phase` commentary or final_answer). A message on another `channel` than
// `final` (a reasoning channel) is not one, so it never reaches the History Index.
const isReply = (m: { channel?: unknown }): boolean => m.channel === undefined || m.channel === 'final'

export const codexHistory: HistoryReader = {
  family: 'codex',

  async list(account) {
    const paths = await listRolloutPaths(join(account.dir, 'sessions'))
    // WHY: stat rollout files with bounded concurrency instead of serializing thousands of stats.
    const files = await mapLimit(paths, 32, (p) => historyFile(p))
    return files.filter((f): f is HistoryFile => f !== undefined)
  },

  async parse(file) {
    let sessionId: string | undefined
    let cwd: string | undefined
    let branch: string | undefined
    let model: string | undefined
    let startedAt: string | undefined
    let updatedAt: string | undefined
    let interactive = false
    const text = new SessionText()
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
        const p = (rec.payload ?? {}) as Record<string, unknown>
        if (rec.type === 'session_meta') {
          sessionId ??= str(p.id) ?? str(p.session_id)
          cwd ??= str(p.cwd)
          branch ??= str((p.git as { branch?: unknown } | undefined)?.branch)
          interactive = codexInteractive(p)
        } else if (rec.type === 'turn_context') {
          model = str(p.model) ?? model
        } else if (p.type === 'message') {
          const item = p as Item
          if (item.role === 'user') {
            const t = typedText(blockText(item.content, ['input_text']))
            if (t) text.prompt(t)
          } else if (item.role === 'assistant' && isReply(item)) {
            const t = blockText(item.content, ['output_text']).trim()
            if (t) text.reply(t)
          }
        }
      },
      keepCodexParse,
    )
    if (!sessionId || !text.count) return undefined
    const s: ParsedSession = {
      sessionId,
      titleFrom: text.first ? 'prompt' : 'none',
      messages: text.count,
      script: !interactive,
      prompts: text.prompts,
      replies: text.replies,
      ...(text.cut ? { cut: true } : {}),
    }
    if (text.first) s.title = titleFromText(text.first)
    if (cwd) s.cwd = cwd
    if (branch) s.branch = branch
    if (model) s.model = model
    if (startedAt) s.startedAt = startedAt
    if (updatedAt) s.updatedAt = updatedAt
    return s
  },

  async *messages(path, start) {
    for await (const line of fileLines(path, keepCodexMessages, start)) {
      const rec = parseRecord(line)
      const p = (rec?.payload ?? {}) as Item
      const at = isoTime(rec?.timestamp)
      const when = at ? { at } : {}
      if (p.type === 'message' && p.role === 'user') {
        const text = typedText(blockText(p.content, ['input_text']))
        if (text) yield { role: 'user', text, ...when } satisfies HistoryMessage
      } else if (p.type === 'message' && p.role === 'assistant' && isReply(p)) {
        const text = blockText(p.content, ['output_text']).trim()
        if (text) yield { role: 'assistant', text, ...when }
      } else if (
        p.type === 'function_call' ||
        p.type === 'custom_tool_call' ||
        p.type === 'local_shell_call'
      ) {
        const tool = str(p.name) ?? 'shell'
        yield { role: 'tool', text: tool, tool, ...when }
      }
    }
  },

  async scanMessages(path, onMsg) {
    await scanLines(
      path,
      (line) => {
        const rec = parseRecord(line)
        const p = (rec?.payload ?? {}) as Item
        const at = isoTime(rec?.timestamp)
        const when = at ? { at } : {}
        if (p.type === 'message' && p.role === 'user') {
          const text = typedText(blockText(p.content, ['input_text']))
          if (text && onMsg({ role: 'user', text, ...when }) === false) return false
        } else if (p.type === 'message' && p.role === 'assistant' && isReply(p)) {
          const text = blockText(p.content, ['output_text']).trim()
          if (text && onMsg({ role: 'assistant', text, ...when }) === false) return false
        } else if (
          p.type === 'function_call' ||
          p.type === 'custom_tool_call' ||
          p.type === 'local_shell_call'
        ) {
          const tool = str(p.name) ?? 'shell'
          if (onMsg({ role: 'tool', text: tool, tool, ...when }) === false) return false
        }
      },
      keepCodexMessages,
    )
  },

  async *toolText(path) {
    for await (const line of fileLines(path, keepCodexTool)) {
      const p = (parseRecord(line)?.payload ?? {}) as Record<string, unknown>
      if (p.type === 'function_call') yield jsonText(p.arguments)
      else if (p.type === 'custom_tool_call') yield jsonText(p.input)
      else if (p.type === 'local_shell_call') yield jsonText(p.action)
      else if (/^(function_call|custom_tool_call|local_shell_call)_output$/.test(String(p.type)))
        yield jsonText(p.output)
    }
  },

  async titles(account) {
    const file = join(account.dir, 'session_index.jsonl')
    let st: Awaited<ReturnType<typeof stat>>
    try {
      st = await stat(file)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        titlesMemo.delete(file)
        return new Map()
      }
      throw err
    }
    const sig = `${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`
    const cached = titlesMemo.get(file)
    if (cached?.sig === sig) return cached.map
    const out = new Map<string, string>()
    try {
      await scanLines(file, (line) => {
        const rec = parseRecord(line)
        const id = str(rec?.id)
        const name = str(rec?.thread_name)?.trim()
        if (id && name) out.set(id, titleFromText(name))
      })
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
    if (titlesMemo.size >= TITLES_MEMO_MAX && !titlesMemo.has(file)) {
      const oldest = titlesMemo.keys().next().value
      if (oldest !== undefined) titlesMemo.delete(oldest)
    }
    titlesMemo.set(file, { sig, map: out })
    return out
  },
}
