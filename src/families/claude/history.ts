// Claude Code's Session History (spec §3.33): one `projects/<encoded cwd>/<id>.jsonl` per Session, written by Claude
// Code itself (tried with Claude Code 2.1.304 on 2026-10-20), and `<id>/subagents/agent-*.jsonl` for the subagents
// that Session started. The folder name is only an encoding of the working directory and may be cut, so the
// directory is taken from the records' `cwd`, never decoded from the name.
import { statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { mapLimit } from '../../core/live-sessions-procs.ts'
import type { HistoryFile, HistoryReader, ParsedSession, ReadMessage, TitleSource } from '../history.ts'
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

const JSONL_EXT = '.jsonl'
const SUBAGENT_PREFIX = 'agent-'
const SMALL_PROJ_LIMIT = 32
const DIR_CACHE_MAX = 4096

interface CachedProjectDir {
  sig: string
  sessionFiles: string[]
  subDirs: string[]
}

interface CachedSubDir {
  sig: string
  files: string[]
}

// WHY: bounded dir-mtime cache skips redundant readdir calls on large accounts during repeated Panel syncs.
const projDirCache = new Map<string, CachedProjectDir>()
const subDirCache = new Map<string, CachedSubDir>()

function dirSig(dir: string): string | undefined {
  try {
    const st = statSync(dir, { throwIfNoEntry: false })
    return st?.isDirectory() ? `${st.mtimeMs}:${st.ctimeMs}:${st.ino}` : undefined
  } catch {
    return undefined
  }
}

function setBounded<K, V>(map: Map<K, V>, key: K, val: V, max: number): void {
  if (map.size >= max && !map.has(key)) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  map.set(key, val)
}

// Record types that carry something Session History reads; every other line is skipped before it is parsed.
const TYPE_KEY = Buffer.from('"type":"')
const TYPE_USER = Buffer.from('user"')
const TYPE_ASSISTANT = Buffer.from('assistant"')
const TYPE_AI_TITLE = Buffer.from('ai-title"')
const TYPE_CUSTOM_TITLE = Buffer.from('custom-title"')
const TYPE_SUMMARY = Buffer.from('summary"')
// A tool's result comes back as a `user` record with this key; it is never read, so its (often huge) line is not
// parsed. Inside a message's text the key would be escaped and does not match.
const TOOL_RESULT_BUF = Buffer.from('"toolUseResult"')
const TOOL_USE_BUF = Buffer.from('"tool_use"')
const TOOL_RESULT_BLOCK_BUF = Buffer.from('"tool_result"')

function matchAt(b: Buffer, off: number, tok: Buffer): boolean {
  const len = tok.length
  if (off + len > b.length) return false
  for (let i = 0; i < len; i++) if (b[off + i] !== tok[i]) return false
  return true
}

function hasClaudeType(b: Buffer, includeTitles: boolean): boolean {
  let pos = b.indexOf(TYPE_KEY)
  while (pos !== -1) {
    const p = pos + 8
    const c = b[p]
    if (c === 117 && matchAt(b, p, TYPE_USER)) return true
    if (c === 97 && (matchAt(b, p, TYPE_ASSISTANT) || (includeTitles && matchAt(b, p, TYPE_AI_TITLE))))
      return true
    if (includeTitles) {
      if (c === 99 && matchAt(b, p, TYPE_CUSTOM_TITLE)) return true
      if (c === 115 && matchAt(b, p, TYPE_SUMMARY)) return true
    }
    pos = b.indexOf(TYPE_KEY, p)
  }
  return false
}

const keepClaudeParse = (b: Buffer): boolean => hasClaudeType(b, true) && b.indexOf(TOOL_RESULT_BUF) === -1
const keepClaudeMessages = (b: Buffer): boolean =>
  hasClaudeType(b, false) && b.indexOf(TOOL_RESULT_BUF) === -1
const keepClaudeTool = (b: Buffer): boolean =>
  hasClaudeType(b, false) && (b.indexOf(TOOL_USE_BUF) !== -1 || b.indexOf(TOOL_RESULT_BLOCK_BUF) !== -1)

/** The text a person typed in a `user` record, or '' for tool results, meta and injected turns. */
function userText(rec: Record<string, unknown>): string {
  if (rec.isMeta === true || rec.isCompactSummary === true || rec.isVisibleInTranscriptOnly === true)
    return ''
  const msg = rec.message as { content?: unknown } | undefined
  return typedText(blockText(msg?.content))
}

function assistantText(rec: Record<string, unknown>): string {
  const msg = rec.message as { content?: unknown } | undefined
  return blockText(msg?.content).trim()
}

function toolNames(rec: Record<string, unknown>): string[] {
  const content = (rec.message as { content?: unknown } | undefined)?.content
  if (!Array.isArray(content)) return []
  return content
    .filter((b) => b && typeof b === 'object' && (b as { type?: unknown }).type === 'tool_use')
    .map((b) => str((b as { name?: unknown }).name) ?? 'tool')
}

export const claudeHistory: HistoryReader = {
  family: 'claude',

  async list(account) {
    const projects = join(account.dir, 'projects')
    const projDirs = (await dirEntries(projects)).filter((p) => p.isDirectory())
    const useCache = projDirs.length > SMALL_PROJ_LIMIT
    // WHY: read project folders and stat session logs with bounded concurrency tuned to libuv's threadpool without probing memory dirs.
    const perProject = await mapLimit(projDirs, 8, async (p) => {
      const dir = join(projects, p.name)
      let sessionFiles: string[]
      let subDirs: string[]
      const pSig = useCache ? dirSig(dir) : undefined
      const cachedProj = pSig ? projDirCache.get(dir) : undefined
      if (cachedProj && cachedProj.sig === pSig) {
        sessionFiles = cachedProj.sessionFiles
        subDirs = cachedProj.subDirs
      } else {
        sessionFiles = []
        subDirs = []
        for (const e of await dirEntries(dir)) {
          if (e.isFile() && e.name.endsWith(JSONL_EXT) && e.name.length > JSONL_EXT.length)
            sessionFiles.push(join(dir, e.name))
          else if (e.isDirectory() && e.name !== 'memory') subDirs.push(e.name)
        }
        if (pSig) setBounded(projDirCache, dir, { sig: pSig, sessionFiles, subDirs }, DIR_CACHE_MAX)
      }
      const candidates: { path: string; parent?: string }[] = sessionFiles.map((path) => ({ path }))
      if (subDirs.length) {
        const subEntries = await mapLimit(subDirs, 8, async (name) => {
          const sub = join(dir, name, 'subagents')
          if (useCache) {
            const sSig = dirSig(sub)
            if (!sSig) return { name, files: [] as string[] }
            const cachedSub = subDirCache.get(sub)
            if (cachedSub && cachedSub.sig === sSig) return { name, files: cachedSub.files }
            const files: string[] = []
            for (const s of await dirEntries(sub)) {
              if (
                s.isFile() &&
                s.name.startsWith(SUBAGENT_PREFIX) &&
                s.name.endsWith(JSONL_EXT) &&
                s.name.length > SUBAGENT_PREFIX.length + JSONL_EXT.length
              )
                files.push(join(sub, s.name))
            }
            setBounded(subDirCache, sub, { sig: sSig, files }, DIR_CACHE_MAX)
            return { name, files }
          }
          const files: string[] = []
          for (const s of await dirEntries(sub)) {
            if (
              s.isFile() &&
              s.name.startsWith(SUBAGENT_PREFIX) &&
              s.name.endsWith(JSONL_EXT) &&
              s.name.length > SUBAGENT_PREFIX.length + JSONL_EXT.length
            )
              files.push(join(sub, s.name))
          }
          return { name, files }
        })
        for (const { name, files } of subEntries) {
          for (const path of files) candidates.push({ path, parent: name })
        }
      }
      const resolved = await mapLimit(candidates, 16, (c) =>
        historyFile(c.path, c.parent ? { parent: c.parent } : undefined),
      )
      return resolved.filter((f): f is HistoryFile => f !== undefined)
    })
    return perProject.flat()
  },

  async parse(file) {
    const sub = Boolean(file.parent)
    const base = basename(file.path)
    let sessionId = base.endsWith(JSONL_EXT) && base.length > JSONL_EXT.length ? base.slice(0, -6) : undefined
    let cwd: string | undefined
    let branch: string | undefined
    let model: string | undefined
    let entrypoint: string | undefined
    let startedAt: string | undefined
    let updatedAt: string | undefined
    let custom: string | undefined
    let aiTitle: string | undefined
    let summary: string | undefined
    const text = new SessionText()
    await scanLines(
      file.path,
      (line) => {
        const rec = parseRecord(line)
        if (!rec) return
        const type = rec.type
        if (type === 'custom-title') custom = str(rec.customTitle) ?? custom
        else if (type === 'ai-title') aiTitle = str(rec.aiTitle) ?? aiTitle
        else if (type === 'summary') summary = str(rec.summary) ?? summary
        if (type !== 'user' && type !== 'assistant') return
        // A subagent's own file is all sidechain; in the main file a sidechain line belongs to a subagent.
        if (!sub && rec.isSidechain === true) return
        if (!sub && !sessionId) sessionId = str(rec.sessionId)
        cwd ??= str(rec.cwd)
        entrypoint ??= str(rec.entrypoint)
        branch = str(rec.gitBranch) ?? branch
        const at = isoTime(rec.timestamp)
        if (at) {
          startedAt ??= at
          updatedAt = at
        }
        if (type === 'user') {
          const t = userText(rec)
          if (t) text.prompt(t)
        } else {
          const m = str((rec.message as { model?: unknown } | undefined)?.model)
          if (m && m !== '<synthetic>') model = m
          const t = assistantText(rec)
          if (t) text.reply(t)
        }
      },
      keepClaudeParse,
    )
    if (!sessionId || !text.count) return undefined
    const [title, titleFrom]: [string | undefined, TitleSource] = custom
      ? [titleFromText(custom), 'user']
      : aiTitle
        ? [titleFromText(aiTitle), 'host']
        : summary
          ? [titleFromText(summary), 'host']
          : text.first
            ? [titleFromText(text.first), 'prompt']
            : [undefined, 'none']
    const s: ParsedSession = {
      sessionId,
      titleFrom,
      messages: text.count,
      script: sub || /^sdk/i.test(entrypoint ?? ''),
      prompts: text.prompts,
      replies: text.replies,
      ...(text.cut ? { cut: true } : {}),
    }
    if (title) s.title = title
    if (cwd) s.cwd = cwd
    if (branch && branch !== 'HEAD') s.branch = branch
    if (model) s.model = model
    if (startedAt) s.startedAt = startedAt
    if (updatedAt) s.updatedAt = updatedAt
    if (file.parent) s.parent = file.parent
    return s
  },

  async *messages(path, start) {
    // As in parse(): a subagent's own file is all sidechain, and in the main file a sidechain line is a subagent's.
    const sub = basename(dirname(path)) === 'subagents'
    for await (const line of fileLines(path, keepClaudeMessages, start)) {
      const rec = parseRecord(line)
      if (!rec || (!sub && rec.isSidechain === true)) continue
      const at = isoTime(rec.timestamp)
      if (rec.type === 'user') {
        const text = userText(rec)
        // Who made it, as Claude Code records it (seen in 2.1.312 to 2.1.325): `human` for a person, else a notification
        // or a peer's message.
        const origin = str((rec.origin as { kind?: unknown } | undefined)?.kind)
        if (text)
          yield {
            role: 'user',
            text,
            ...(at ? { at } : {}),
            ...(origin ? { origin } : {}),
          } satisfies ReadMessage
      } else if (rec.type === 'assistant') {
        const text = assistantText(rec)
        if (text) yield { role: 'assistant', text, ...(at ? { at } : {}) }
        for (const tool of toolNames(rec)) yield { role: 'tool', text: tool, tool, ...(at ? { at } : {}) }
      }
    }
  },

  async scanMessages(path, onMsg) {
    const sub = basename(dirname(path)) === 'subagents'
    await scanLines(
      path,
      (line) => {
        const rec = parseRecord(line)
        if (!rec || (!sub && rec.isSidechain === true)) return
        const at = isoTime(rec.timestamp)
        if (rec.type === 'user') {
          const text = userText(rec)
          const origin = str((rec.origin as { kind?: unknown } | undefined)?.kind)
          if (text) {
            if (
              onMsg({
                role: 'user',
                text,
                ...(at ? { at } : {}),
                ...(origin ? { origin } : {}),
              }) === false
            )
              return false
          }
        } else if (rec.type === 'assistant') {
          const text = assistantText(rec)
          if (text && onMsg({ role: 'assistant', text, ...(at ? { at } : {}) }) === false) return false
          for (const tool of toolNames(rec)) {
            if (onMsg({ role: 'tool', text: tool, tool, ...(at ? { at } : {}) }) === false) return false
          }
        }
      },
      keepClaudeMessages,
    )
  },

  async *toolText(path) {
    for await (const line of fileLines(path, keepClaudeTool)) {
      const content = (parseRecord(line)?.message as { content?: unknown } | undefined)?.content
      if (!Array.isArray(content)) continue
      for (const b of content as { type?: unknown; input?: unknown; content?: unknown }[]) {
        if (b?.type === 'tool_use') yield jsonText(b.input)
        else if (b?.type === 'tool_result') yield jsonText(b.content)
      }
    }
  },
}
