// Grok Build's Session History (spec §3.33): one folder `sessions/<encodeURIComponent(cwd)>/<id>/` per Session (tried
// with Grok Build 1.0.62 on 2026-10-20). `summary.json` gives the title, repository root, branch, model and times;
// `chat_history.jsonl` the conversation. `session_kind` is empty for a Session a person started, and `headless` or
// `subagent…` for a Script Session.
import { statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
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

const CHAT = 'chat_history.jsonl'
const SMALL_CWD_LIMIT = 32
const GROK_DIR_CACHE_MAX = 4096
// WHY: bounded dir-mtime cache skips redundant cwd readdir calls on large Grok accounts during repeated Panel syncs.
const grokCwdCache = new Map<string, { sig: string; dirs: string[] }>()

function grokDirSig(dir: string): string | undefined {
  try {
    const st = statSync(dir, { throwIfNoEntry: false })
    return st?.isDirectory() ? `${st.mtimeMs}:${st.ctimeMs}:${st.ino}` : undefined
  } catch {
    return undefined
  }
}
const TYPE_USER = Buffer.from('"type":"user"')
const TYPE_ASSISTANT = Buffer.from('"type":"assistant"')
const TYPE_TOOL = Buffer.from('"type":"tool"')
const SYNTHETIC_KEY = Buffer.from('"synthetic_reason"')
const SYNTHETIC_STR = Buffer.from('"synthetic_reason":"')
const TIMESTAMP_KEY = Buffer.from('"timestamp"')
const TOOL_CALLS_KEY = Buffer.from('"tool_calls"')

const isGrokTurn = (b: Buffer): boolean => b.indexOf(TYPE_USER) !== -1 || b.indexOf(TYPE_ASSISTANT) !== -1
const keepGrokParse = (b: Buffer): boolean =>
  isGrokTurn(b) && (b.indexOf(SYNTHETIC_STR) === -1 || b.indexOf(TIMESTAMP_KEY) !== -1)
const keepGrokMessages = (b: Buffer): boolean => isGrokTurn(b) && b.indexOf(SYNTHETIC_STR) === -1
const keepGrokTool = (b: Buffer): boolean =>
  b.indexOf(TYPE_TOOL) !== -1 || b.indexOf(SYNTHETIC_KEY) !== -1 || b.indexOf(TOOL_CALLS_KEY) !== -1

export function decodeCwd(name: string): string | undefined {
  try {
    const d = decodeURIComponent(name)
    return d.startsWith('/') ? d : undefined
  } catch {
    return undefined
  }
}

type Rec = { type?: unknown; content?: unknown; synthetic_reason?: unknown; tool_calls?: unknown }

function promptOf(r: Rec): string {
  if (r.synthetic_reason !== undefined && r.synthetic_reason !== null) return ''
  return typedText(blockText(r.content))
}

const replyOf = (r: Rec): string => blockText(r.content).trim()

function toolNames(r: Rec): string[] {
  if (!Array.isArray(r.tool_calls)) return []
  return r.tool_calls.map((c) => {
    const fn = (c as { function?: { name?: unknown }; name?: unknown }) ?? {}
    return str(fn.function?.name) ?? str(fn.name) ?? 'tool'
  })
}

export const grokHistory: HistoryReader = {
  family: 'grok',

  async list(account) {
    const root = join(account.dir, 'sessions')
    const cwdDirs = (await dirEntries(root)).filter((c) => c.isDirectory())
    const useCache = cwdDirs.length > SMALL_CWD_LIMIT
    // WHY: parallelize nested cwd readdir and chat+summary stats with bounded concurrency instead of thousands of serial awaits.
    const sessionDirs = (
      await mapLimit(cwdDirs, 16, async (c) => {
        const cdir = join(root, c.name)
        const sig = useCache ? grokDirSig(cdir) : undefined
        const cached = sig ? grokCwdCache.get(cdir) : undefined
        if (cached && cached.sig === sig) return cached.dirs
        const dirs = (await dirEntries(cdir)).filter((s) => s.isDirectory()).map((s) => join(cdir, s.name))
        if (sig) {
          if (grokCwdCache.size >= GROK_DIR_CACHE_MAX && !grokCwdCache.has(cdir)) {
            const oldest = grokCwdCache.keys().next().value
            if (oldest !== undefined) grokCwdCache.delete(oldest)
          }
          grokCwdCache.set(cdir, { sig, dirs })
        }
        return dirs
      })
    ).flat()
    const files = await mapLimit(sessionDirs, 32, (dir) =>
      historyFile(join(dir, CHAT), { also: join(dir, 'summary.json') }),
    )
    return files.filter((f): f is HistoryFile => f !== undefined)
  },

  async parse(file) {
    const dir = dirname(file.path)
    const summaryWork = readFile(join(dir, 'summary.json'), 'utf8').then(
      (raw) => parseRecord(raw) ?? {},
      (err: unknown) => {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {} as Record<string, unknown>
        throw err
      },
    )
    const text = new SessionText()
    let first: string | undefined
    let last: string | undefined
    const scanWork = scanLines(
      file.path,
      (line) => {
        const rec = parseRecord(line) as Rec | undefined
        if (!rec || (rec.type !== 'user' && rec.type !== 'assistant')) return
        const at = isoTime((rec as Record<string, unknown>).timestamp)
        if (at) {
          first ??= at
          last = at
        }
        if (rec.type === 'user') {
          const t = promptOf(rec)
          if (t) text.prompt(t)
        } else {
          const t = replyOf(rec)
          if (t) text.reply(t)
        }
      },
      keepGrokParse,
    )
    const [summary] = await Promise.all([summaryWork, scanWork])
    if (!text.count) return undefined
    const kind = str(summary.session_kind)
    const generated = str(summary.generated_title)?.trim()
    const summaryTitle = str(summary.session_summary)?.trim()
    const hostTitle = generated || summaryTitle
    const manual = Boolean(generated && summary.title_is_manual === true)
    const s: ParsedSession = {
      sessionId: basename(dir),
      titleFrom: manual ? 'user' : hostTitle ? 'host' : text.first ? 'prompt' : 'none',
      messages: text.count,
      script: Boolean(kind),
      prompts: text.prompts,
      replies: text.replies,
      ...(text.cut ? { cut: true } : {}),
    }
    const title = hostTitle ? titleFromText(hostTitle) : text.first && titleFromText(text.first)
    if (title) s.title = title
    const cwd = decodeCwd(basename(dirname(dir)))
    if (cwd) s.cwd = cwd
    const root = str(summary.git_root_dir)
    if (root) s.gitRoot = root
    const branch = str(summary.head_branch)
    if (branch) s.branch = branch
    const model = str(summary.current_model_id)
    if (model) s.model = model
    const startedAt = isoTime(summary.created_at) ?? first
    const updatedAt = isoTime(summary.last_active_at) ?? isoTime(summary.updated_at) ?? last
    if (startedAt) s.startedAt = startedAt
    if (updatedAt) s.updatedAt = updatedAt
    return s
  },

  async *messages(path, start) {
    for await (const line of fileLines(path, keepGrokMessages, start)) {
      const rec = parseRecord(line) as Rec | undefined
      if (!rec || (rec.type !== 'user' && rec.type !== 'assistant')) continue
      const at = isoTime((rec as Record<string, unknown>).timestamp)
      const when = at ? { at } : {}
      if (rec.type === 'user') {
        const text = promptOf(rec)
        if (text) yield { role: 'user', text, ...when } satisfies HistoryMessage
      } else {
        const text = replyOf(rec)
        if (text) yield { role: 'assistant', text, ...when }
        for (const tool of toolNames(rec)) yield { role: 'tool', text: tool, tool, ...when }
      }
    }
  },

  async scanMessages(path, onMsg) {
    await scanLines(
      path,
      (line) => {
        const rec = parseRecord(line) as Rec | undefined
        if (!rec || (rec.type !== 'user' && rec.type !== 'assistant')) return
        const at = isoTime((rec as Record<string, unknown>).timestamp)
        const when = at ? { at } : {}
        if (rec.type === 'user') {
          const text = promptOf(rec)
          if (text && onMsg({ role: 'user', text, ...when }) === false) return false
        } else {
          const text = replyOf(rec)
          if (text && onMsg({ role: 'assistant', text, ...when }) === false) return false
          for (const tool of toolNames(rec)) {
            if (onMsg({ role: 'tool', text: tool, tool, ...when }) === false) return false
          }
        }
      },
      keepGrokMessages,
    )
  },

  async *toolText(path) {
    for await (const line of fileLines(path, keepGrokTool)) {
      const rec = parseRecord(line) as Rec | undefined
      if (!rec) continue
      if (rec.type === 'tool' || (rec.type === 'user' && rec.synthetic_reason === 'tool_result'))
        yield jsonText(rec.content)
      else if (rec.type === 'assistant' && Array.isArray(rec.tool_calls))
        for (const c of rec.tool_calls as { function?: { arguments?: unknown }; arguments?: unknown }[])
          yield jsonText(c?.function?.arguments ?? c?.arguments)
    }
  },
}
