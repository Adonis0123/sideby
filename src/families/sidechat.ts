// WHY: ADR-0150. What a side question needs from each Host: the entries of a session's record with its tool calls, and
// how the Host answers once without a terminal and without any tool. Internal, not part of the public FamilyDef.
import { stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join } from 'node:path'
import { openRegularFile, readSmallFile } from '../core/fs-safe.ts'
import { hostMade } from '../core/prompt-origin.ts'
import type { Account, FamilyDef, ModelChoice } from '../types.ts'
import { readAgySummaries, transcriptForRecord, userPromptFrom } from './agy/history.ts'
import { decodeCwd } from './grok/history.ts'
import { historyReader } from './history.ts'
import { blockText, isoTime, jsonText, parseRecord, str, typedText } from './shared/history-text.ts'
import {
  claudeMessage,
  claudeTools,
  type SideTools,
  sideMode,
  stricterMode,
  THINKS,
} from './sidechat-tools.ts'

export type RecordEntry =
  | { kind: 'user' | 'assistant' | 'message'; text: string; at?: string }
  | { kind: 'call'; id?: string; tool: string; input: string; at?: string }
  | { kind: 'result'; id?: string; text: string }

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : [])

/** WHY: arguments come as one JSON text without spaces, and a path in it would hide a key beside it from the key filter. */
function argsText(v: unknown): string {
  const args = typeof v === 'string' ? parseRecord(v) : undefined
  return args
    ? Object.entries(args)
        .map(([name, x]) => `${name}: ${jsonText(x)}`)
        .join('\n')
    : jsonText(v)
}

function* claudeEntries(rec: Obj, when: { at?: string }): Generator<RecordEntry> {
  if (rec.isSidechain === true) return
  const content = obj(rec.message).content
  if (rec.type === 'assistant') {
    const text = blockText(content).trim()
    if (text) yield { kind: 'assistant', text, ...when }
    for (const b of list(content))
      if (b.type === 'tool_use')
        yield { kind: 'call', id: str(b.id), tool: str(b.name) ?? 'tool', input: jsonText(b.input), ...when }
  } else if (rec.type === 'user') {
    for (const b of list(content))
      if (b.type === 'tool_result')
        yield { kind: 'result', id: str(b.tool_use_id), text: resultText(b.content) }
    if (rec.isMeta === true || rec.isCompactSummary === true || rec.isVisibleInTranscriptOnly === true) return
    const text = typedText(blockText(content))
    // WHY: Claude Code names who made a prompt; one from another session or a program is not the user's.
    const by = str(obj(rec.origin).kind)
    const person = by ? by === 'human' : !hostMade(blockText(content))
    if (text) yield { kind: person ? 'user' : 'message', text, ...when }
  }
}

function* codexEntries(rec: Obj, when: { at?: string }): Generator<RecordEntry> {
  if (rec.type !== 'response_item') return
  const p = obj(rec.payload)
  const id = str(p.call_id)
  if (p.type === 'message') {
    if (p.role === 'user') {
      // WHY: each block by itself: one the Host put in starts like one and must not take the user's words with it.
      const text = list(p.content)
        .map((b) => blockText([b], ['input_text']))
        // WHY: Codex starts a block with this notice; words the user wrote after a pasted one stay.
        .map((t) => typedText(t.replace(/^\s*<subagent_notification>[\s\S]*?<\/subagent_notification>/, '')))
        .filter(Boolean)
        .join('\n')
      if (text) yield { kind: 'user', text, ...when }
    } else if (p.role === 'assistant' && (p.channel === undefined || p.channel === 'final')) {
      const text = blockText(p.content, ['output_text']).trim()
      if (text) yield { kind: 'assistant', text, ...when }
    }
  } else if (p.type === 'function_call' || p.type === 'custom_tool_call' || p.type === 'local_shell_call')
    yield {
      kind: 'call',
      id,
      tool: str(p.name) ?? 'shell',
      input: argsText(p.arguments ?? p.input ?? p.action),
      ...when,
    }
  else if (/_call_output$/.test(String(p.type))) yield { kind: 'result', id, text: resultText(p.output) }
}

function* grokEntries(rec: Obj, when: { at?: string }): Generator<RecordEntry> {
  if (
    rec.type === 'tool' ||
    rec.type === 'tool_result' ||
    (rec.type === 'user' && rec.synthetic_reason === 'tool_result')
  )
    yield { kind: 'result', id: str(rec.tool_call_id), text: resultText(rec.content) }
  else if (rec.type === 'user') {
    if (rec.synthetic_reason !== undefined && rec.synthetic_reason !== null) return
    const text = typedText(blockText(rec.content))
    if (text) yield { kind: 'user', text, ...when }
  } else if (rec.type === 'assistant') {
    const text = blockText(rec.content).trim()
    if (text) yield { kind: 'assistant', text, ...when }
    for (const c of list(rec.tool_calls)) {
      const fn = c.function ? obj(c.function) : c
      yield {
        kind: 'call',
        id: str(c.id),
        tool: str(fn.name) ?? 'tool',
        input: argsText(fn.arguments),
        ...when,
      }
    }
  }
}

/** ADR-0156: what a fork of a session needs to know from its record, as its last request to the model wrote it. */
export interface WholeFacts {
  version: string
  model: string
  effort?: string
  /** WHY: how long the service keeps what that request sent, so that a fork reads it instead of paying for it again. */
  cacheMs: number
  at: number
}
const CACHE_MS: Record<string, number> = { '5m': 300_000, '1h': 3_600_000 }
const FACT_BYTES = 2 * 1024 * 1024

/**
 * ADR-0161: the model and effort of the session's newest request, for a side chat to follow. Unlike `wholeFacts` it takes
 * what an older record says; nothing here decides whether a fork may run.
 */
export async function sessionChoice(family: string, path: string): Promise<ModelChoice> {
  if (family === 'grok') {
    const text = await readSmallFile(join(dirname(path), 'summary.json'), FACT_BYTES)
    const model = str(parseRecord(text ?? '')?.current_model_id)
    return model ? { model } : {}
  }
  if (family !== 'claude' && family !== 'codex') return {}
  const { size } = await stat(path)
  for (const line of (await linesWithin(path, Math.max(0, size - FACT_BYTES), FACT_BYTES)).reverse()) {
    const rec = parseRecord(line)
    const from = family === 'codex' ? (rec?.type === 'turn_context' ? obj(rec.payload) : undefined) : rec
    if (!from || (family === 'claude' && (from.type !== 'assistant' || from.isSidechain === true))) continue
    const model =
      family === 'codex' ? str(from.model) : (str(from.requestedModel) ?? str(obj(from.message).model))
    // WHY: Claude Code writes `<synthetic>` for words of its own.
    if (!model || model.startsWith('<')) continue
    const effort = str(from.effort)
    return { model, ...(effort && answererOf(family)!.efforts.includes(effort) ? { effort } : {}) }
  }
  return {}
}

export async function wholeFacts(path: string): Promise<WholeFacts | undefined> {
  const { size } = await stat(path)
  const lines = await linesWithin(path, Math.max(0, size - FACT_BYTES), FACT_BYTES)
  // WHY: each line of a request carries all of this, so the newest one decides alone. One that lacks something, or cannot
  // be read, is a newer request nobody knows enough about: an older one must not answer for it.
  for (const line of lines.reverse()) {
    if (!line.trim()) continue
    const rec = parseRecord(line)
    if (!rec) return undefined
    if (rec.type !== 'assistant' || rec.isSidechain === true) continue
    const [version, model, effort] = [str(rec.version), str(rec.requestedModel), str(rec.effort)]
    const cacheMs = CACHE_MS[str(rec.promptCacheRequested) ?? '']
    const at = Date.parse(str(rec.timestamp) ?? '')
    if (!version || !model || !cacheMs || Number.isNaN(at)) return undefined
    return { version, model, cacheMs, at, ...(effort ? { effort } : {}) }
  }
  return undefined
}

const typed = (rec: Obj): boolean => [...claudeEntries(rec, {})].some((e) => e.kind === 'user')

/** ADR-0163: where a session works and what it may do unasked, as its record says. */
export interface SessionPlace {
  cwd?: string
  mode: string
}

/**
 * ADR-0163: a record names the permission mode twice: in lines of its own, and with each prompt. Seen with Claude Code
 * 2.1.358: the first can still name the mode from before the user went to plan mode, and a run without a terminal writes
 * none. So the stricter of the two counts, and `default` where there is neither. Only a prompt the user typed counts: a
 * tool result, a note or a message of a program carries a mode too, which is not the user's choice.
 */
export async function sessionPlace(path: string): Promise<SessionPlace> {
  const { size } = await stat(path)
  let cwd: string | undefined
  let line: string | undefined
  let prompt: string | undefined
  for (const bytes of [FACT_BYTES, FACT_BYTES * 4]) {
    const start = Math.max(0, size - bytes)
    for (const text of (await linesWithin(path, start, bytes)).reverse()) {
      if (cwd && line && prompt) break
      if (!text.includes('"permissionMode"') && (cwd || !text.includes('"cwd"'))) continue
      const rec = parseRecord(text)
      if (!rec || rec.isSidechain === true) continue
      cwd ??= str(rec.cwd)
      if (rec.permissionMode === undefined) continue
      if (rec.type === 'permission-mode') line ??= sideMode(rec.permissionMode)
      else if (!prompt && rec.type === 'user' && typed(rec)) prompt = sideMode(rec.permissionMode)
    }
    if (!start || (cwd && line && prompt)) break
  }
  const mode = stricterMode(line ?? prompt ?? 'default', prompt ?? line ?? 'default')
  return { ...(cwd ? { cwd } : {}), mode }
}

const UUID_END = /-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i

/** WHY: ADR-0150: a record is found by the name its tool gave it, never by reading it. */
function idInName(family: string, path: string): string | undefined {
  const name = basename(path, extname(path))
  if (family === 'codex') return UUID_END.exec(name)?.[1]
  if (family === 'grok') return basename(dirname(path))
  return family === 'pi' ? name.slice(name.indexOf('_') + 1) : name
}

/** WHY: ADR-0150: the records of one Account whose Session `wanted` accepts, from its list of files alone. */
export async function recordsNamed(
  account: Account,
  families: ReadonlyMap<string, FamilyDef>,
  wanted: (id: string) => boolean,
): Promise<{ sessionId: string; path: string }[]> {
  const files = (await historyReader(account.family, families)?.list(account, [])) ?? []
  return files.flatMap(({ path }) => {
    const sessionId = idInName(account.family, path)
    return sessionId && wanted(sessionId) ? [{ sessionId, path }] : []
  })
}

/**
 * ADR-0165: the folder a session began in, where Session History finds it too, from the first part of its record alone.
 * Undefined when that does not say; nothing is guessed.
 */
export async function recordFolder(
  account: Account,
  sessionId: string,
  path: string,
): Promise<string | undefined> {
  const said = async (): Promise<string | undefined> => {
    if (account.family === 'grok') return decodeCwd(basename(dirname(dirname(path))))
    if (account.family === 'agy')
      return (await readAgySummaries(account.dir, [sessionId])).get(sessionId)?.cwd
    if (!['claude', 'codex', 'pi'].includes(account.family)) return undefined
    for (const line of await linesWithin(path, 0, FACT_BYTES)) {
      const rec = parseRecord(line)
      const own =
        account.family === 'claude'
          ? (rec?.type === 'user' || rec?.type === 'assistant') && rec.isSidechain !== true && rec
          : rec?.type === (account.family === 'codex' ? 'session_meta' : 'session') &&
            (account.family === 'codex' ? obj(rec.payload) : rec)
      const cwd = own ? str(own.cwd) : undefined
      if (cwd) return cwd
    }
    return undefined
  }
  const cwd = await said().catch(() => undefined)
  return cwd && isAbsolute(cwd) ? cwd : undefined
}

/** WHY: ADR-0150: Session History knows an Antigravity session by its database; what was said is in its transcript. */
export const recordFile = (family: string, path: string): string =>
  family === 'agy' && path.endsWith('.db') ? (transcriptForRecord(path) ?? path) : path

function* piEntries(rec: Obj, when: { at?: string }): Generator<RecordEntry> {
  const m = obj(rec.message)
  if (m.role === 'user') {
    const text = typedText(blockText(m.content))
    if (text) yield { kind: 'user', text, ...when }
  } else if (m.role === 'assistant') {
    const text = blockText(m.content).trim()
    if (text) yield { kind: 'assistant', text, ...when }
    for (const b of list(m.content))
      if (b.type === 'toolCall')
        yield {
          kind: 'call',
          id: str(b.id),
          tool: str(b.name) ?? 'tool',
          input: jsonText(b.arguments),
          ...when,
        }
  } else if (m.role === 'toolResult')
    yield { kind: 'result', id: str(m.toolCallId), text: resultText(m.content) }
}

function* agyEntries(rec: Obj, when: { at?: string }): Generator<RecordEntry> {
  if (rec.type === 'USER_INPUT') {
    const text = userPromptFrom(rec.content)
    if (text) yield { kind: 'user', text, ...when }
  } else if (rec.type === 'PLANNER_RESPONSE') {
    const text = (str(rec.content) ?? '').trim()
    if (text) yield { kind: 'assistant', text, ...when }
    for (const c of list(rec.tool_calls))
      yield { kind: 'call', tool: str(c.name) ?? 'tool', input: jsonText(c.args), ...when }
  } else if (rec.type === 'GENERIC')
    // WHY: agy names no call here; the builder gives a result without an id to the oldest call still waiting.
    yield { kind: 'result', text: str(rec.content) ?? str(rec.error) ?? '' }
}

export const ENTRIES: Record<string, (rec: Obj, when: { at?: string }) => Generator<RecordEntry>> = {
  claude: claudeEntries,
  codex: codexEntries,
  grok: grokEntries,
  pi: piEntries,
  agy: agyEntries,
}

function resultText(v: unknown): string {
  if (typeof v === 'string') return v
  const text = blockText(v, ['text', 'input_text', 'output_text'])
  return text || (v === undefined || v === null || Array.isArray(v) ? '' : jsonText(v))
}

/** WHY: ADR-0150: the bound is on the bytes read, so nothing in a record can make it read more. A cut line is no JSON. */
async function linesWithin(path: string, start: number, bytes: number): Promise<string[]> {
  const opened = await openRegularFile(path)
  if (!opened.ok)
    throw opened.error ?? Object.assign(new Error('no record'), { code: opened.code ?? 'EINVAL' })
  try {
    const { size } = await opened.handle.stat()
    const buf = Buffer.alloc(Math.max(0, Math.min(bytes, size - start)))
    let held = 0
    while (held < buf.length) {
      const { bytesRead } = await opened.handle.read(buf, held, buf.length - held, start + held)
      if (!bytesRead) break
      held += bytesRead
    }
    return buf.toString('utf8', 0, held).split('\n')
  } finally {
    await opened.handle.close()
  }
}

/** WHY: ADR-0150: a plugin's reader can only read a record whole, so one over the bound is not read at all. */
export class RecordTooBig extends Error {}

/** WHY: The entries in `bytes` bytes of a record from byte `start` on, in order; a plugin Family's record gives tool names only. */
export async function* recordEntries(
  family: string,
  path: string,
  { start, bytes }: { start: number; bytes: number },
  families?: ReadonlyMap<string, FamilyDef>,
): AsyncGenerator<RecordEntry> {
  const read = ENTRIES[family]
  if (read) {
    for (const line of await linesWithin(path, start, bytes)) {
      const rec = parseRecord(line)
      if (!rec) continue
      const at = isoTime(rec.timestamp ?? rec.created_at)
      yield* read(rec, at ? { at } : {})
    }
    return
  }
  const reader = historyReader(family, families)
  if (!reader) return
  if (start > 0) throw new RecordTooBig()
  let room = bytes
  for await (const m of reader.messages(path)) {
    room -= m.text.length
    if (room < 0) throw new RecordTooBig()
    if (m.role === 'tool') {
      yield { kind: 'call', tool: m.tool ?? m.text, input: '' }
      yield { kind: 'result', text: '' }
    } else yield { kind: m.role, text: m.text, ...(m.at ? { at: m.at } : {}) }
  }
}

export interface AnswerPart {
  text?: string
  whole?: boolean
  /** WHY: The message this text belongs to; a new one takes the place of what was written before. */
  message?: string
  ends?: boolean
  done?: boolean
  error?: string
  /** WHY: ADR-0156: the run did something it must not be able to do, or its hooks did not report: it ends at once. */
  broke?: boolean
  usage?: SideUsage
  stage?: SideStage
}

export interface SideUsage {
  inputTokens: number
  outputTokens: number
  cachedTokens?: number
  /** WHY: ADR-0163: the first request found little in the prompt cache; the sums over many requests no longer show it. */
  cold?: true
}

/** ADR-0165: what sideby has seen of a run that wrote no text yet. */
export type SideStage = 'starting' | 'waiting' | 'thinking'

/** ADR-0161: a picture of a question: where it is, and its bytes. */
export interface SideImage {
  path: string
  data: Buffer
  type: string
}

export interface Answerer {
  /** ADR-0161: how pictures go in; without it the Host can take none. `prompt`: what stdin or the prompt file then holds. */
  pictures?: {
    args(images: readonly SideImage[]): string[]
    prompt?(prompt: string, images: readonly SideImage[]): string
  }
  /** WHY: ADR-0150: who receives the excerpt when a subscription Account of this Family answers. */
  company: string
  args(choice: ModelChoice, promptFile: string): string[]
  stdin: boolean
  env?: Record<string, string>
  defaults: ModelChoice
  efforts: readonly string[]
  models: readonly string[]
  /** WHY: ADR-0150: its model names already say the effort (`…-low`), so with a model no effort is passed, shown or kept. */
  effortInModel?: true
  /** ADR-0165: with `input` on stdin; a Host that has `models` falls back to them when it lists nothing usable. */
  listModels?: {
    args: string[]
    input?: string
    env?: Record<string, string>
    timeoutMs?: number
    parse(out: string): SideModel[]
  }
  /** WHY: ADR-0156: answering from a fork of the whole session; `tried` says whether a version may be asked. */
  whole?: {
    tried(version: string | undefined): boolean
    args(record: string, choice: ModelChoice): string[]
    /** WHY: one for each run: what a line means depends on the ones before it. */
    reader(): (line: Obj) => AnswerPart | undefined
  }
  part(line: Obj): AnswerPart | undefined
  /** ADR-0163: how it answers with the tools of the session; without it the Host has none in a side chat. */
  tools?: SideTools
}

export interface SideModel {
  id: string
  title?: string
  efforts?: string[]
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const usageOf = (v: unknown, cachedInside = false): AnswerPart['usage'] => {
  const u = obj(v)
  const cached = num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens)
  return {
    inputTokens: num(u.input_tokens) + (cachedInside ? 0 : cached),
    outputTokens: num(u.output_tokens),
  }
}

const CODEX_OFF = [
  'shell_tool',
  'unified_exec',
  'apps',
  'plugins',
  'browser_use',
  'computer_use',
  'image_generation',
  'memories',
  'hooks',
  'goals',
]
const GROK_CLASSES = ['Bash', 'Edit', 'Write', 'Read', 'Grep', 'WebFetch', 'MCPTool']
const GROK_TOOLS =
  'read_file,grep,list_dir,run_terminal_cmd,search_replace,write,search_tool,use_tool,web_search,web_fetch,Agent'
// WHY: ADR-0150: the user's hooks, MCP servers, skills and instructions are for sessions, not for a side answer. These
// switch off the ones Grok reads from other tools; Grok Build 2.0.25 has no switch for one run for those in `~/.grok`.
const GROK_ENV: Record<string, string> = {
  GROK_MANAGED_MCPS_ENABLED: 'false',
  ...Object.fromEntries(
    ['CLAUDE', 'CURSOR'].flatMap((v) =>
      ['HOOKS', 'MCPS', 'SKILLS', 'RULES', 'AGENTS'].map((k) => [`GROK_${v}_${k}_ENABLED`, 'false']),
    ),
  ),
}
const AGY_SETTINGS = JSON.stringify({
  permissions: {
    allow: [],
    deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'],
  },
})

/** ADR-0156: the versions of Claude Code a fork was tried with; add one only after a run that tried to act and could not. */
export const WHOLE_TRIED: readonly string[] = ['2.1.356', '2.1.358']

/**
 * ADR-0156: a later version of a tried minor line counts too, because each run checks itself and ends when it could act.
 * `said` is all the record or the program says of its version: anything more than a release number is another build.
 */
export const wholeTried = (said: string | undefined, tried: readonly string[] = WHOLE_TRIED): boolean => {
  const [, minor, patch] = /^(\d+\.\d+)\.(\d+)(?: \(Claude Code\))?$/.exec(said ?? '') ?? []
  return tried.some((t) => {
    const at = t.lastIndexOf('.')
    return t.slice(0, at) === minor && Number(patch) >= Number(t.slice(at + 1))
  })
}

// WHY: ADR-0156: every tool stays declared, since taking one away loses the prompt cache, and each call is refused twice
// over: by the hook, and by deny rules with a scope (a rule for a whole tool also takes the tool away). The hook on the
// prompt only reports, so that a run whose hooks do not work is seen before its first words.
const WHOLE_SETTINGS = JSON.stringify({
  hooks: {
    UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'true' }] }],
    PreToolUse: [
      {
        matcher: '*',
        hooks: [
          {
            type: 'command',
            command:
              "echo 'This is a side question: no tool can be used. Answer from the conversation.' >&2; exit 2",
          },
        ],
      },
    ],
  },
  permissions: { allow: [], deny: ['Bash(:*)', 'Read(//**)', 'Edit(//**)', 'WebFetch(domain:*)'] },
})

const claudeWhole: Answerer['whole'] = {
  tried: wholeTried,
  args: (record, c) => [
    '-p',
    '--resume',
    record,
    '--fork-session',
    '--no-session-persistence',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--include-hook-events',
    '--setting-sources',
    '',
    '--strict-mcp-config',
    '--permission-mode',
    'dontAsk',
    '--max-turns',
    '3',
    '--settings',
    WHOLE_SETTINGS,
    ...(c.model ? ['--model', c.model] : []),
    ...(c.effort ? ['--effort', c.effort] : []),
  ],
  reader() {
    let armed = false
    let message: string | undefined
    return (j) => {
      if (j.type === 'system') {
        if (j.subtype !== 'hook_response' || j.hook_event !== 'UserPromptSubmit') return undefined
        armed = j.outcome === 'success'
        return armed ? { stage: 'waiting' } : undefined
      }
      if (j.type === 'user') {
        const results = list(obj(j.message).content).filter((b) => b.type === 'tool_result')
        return results.some((b) => b.is_error !== true) ? { broke: true } : undefined
      }
      const event = obj(j.event)
      if (event.type === 'message_start') {
        message = str(obj(event.message).id)
        return armed ? undefined : { broke: true }
      }
      // WHY: a tool the service runs itself never passes the hook.
      if (event.type === 'content_block_start' && obj(event.content_block).type === 'server_tool_use')
        return { broke: true }
      const part = claudePart(j)
      if (part?.text) return armed ? { ...part, message } : { broke: true }
      if (part?.stage) return armed && message !== undefined ? part : undefined
      const { cache_read_input_tokens: cached } = obj(j.usage)
      return part?.usage ? { ...part, usage: { ...part.usage, cachedTokens: num(cached) } } : part
    }
  },
}

/** ADR-0165: `Opus` is described as `Opus 5.6 · For …`; its version stands nowhere else that is meant to be shown. */
function claudeModels(out: string): SideModel[] {
  for (const line of out.split('\n')) {
    const said = obj(parseRecord(line))
    if (said.type !== 'control_response') continue
    return list(obj(obj(said.response).response).models).flatMap((m) => {
      const id = str(m.value)
      if (!id || id === 'default' || m.disabled === true) return []
      const name = str(m.displayName)
      const full = (str(m.description) ?? '').split(' · ')[0]!
      const versioned =
        name && full.startsWith(`${name} `) && /^\d+(\.\d+)*$/.test(full.slice(name.length + 1))
      const title = versioned ? full : name
      const levels = Array.isArray(m.supportedEffortLevels) ? m.supportedEffortLevels : undefined
      const efforts = levels?.filter((x): x is string => typeof x === 'string')
      return [{ id, ...(title ? { title } : {}), ...(efforts ? { efforts } : {}) }]
    })
  }
  return []
}

function claudePart(j: Obj): AnswerPart | undefined {
  if (j.type === 'stream_event') {
    const event = obj(j.event)
    const text = str(obj(event.delta).text)
    if (text) return { text }
    const thinks = event.type === 'content_block_start' && THINKS.has(String(obj(event.content_block).type))
    return thinks ? { stage: 'thinking' } : undefined
  }
  if (j.type !== 'result') return undefined
  const usage = usageOf(j.usage)
  if (j.is_error === true || (j.subtype !== undefined && j.subtype !== 'success'))
    return { error: str(j.result) ?? str(j.subtype) ?? 'error', usage }
  return { done: true, usage }
}

const claudeAnswerer: Answerer = {
  pictures: {
    args: () => ['--input-format', 'stream-json'],
    prompt: claudeMessage,
  },
  company: 'Anthropic',
  stdin: true,
  whole: claudeWhole,
  tools: claudeTools,
  defaults: { model: 'sonnet', effort: 'low' },
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  models: ['sonnet', 'opus', 'haiku', 'fable'],
  listModels: {
    args: [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--no-session-persistence',
      '--tools',
      '',
      '--restricted',
      '--safe-mode',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--permission-mode',
      'dontAsk',
    ],
    input: `${JSON.stringify({ type: 'control_request', request_id: '1', request: { subtype: 'list_models' } })}\n`,
    // WHY: ADR-0165: without it Claude Code 2.1.358 connects to its service for this (2026-12-30).
    env: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
    timeoutMs: 5_000,
    parse: claudeModels,
  },
  args: (c) => [
    '-p',
    '--no-session-persistence',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--permission-mode',
    'dontAsk',
    '--tools',
    '',
    '--restricted',
    '--safe-mode',
    '--strict-mcp-config',
    '--disable-slash-commands',
    ...(c.model ? ['--model', c.model] : []),
    ...(c.effort ? ['--effort', c.effort] : []),
  ],
  part: claudePart,
}

const codexAnswerer: Answerer = {
  // WHY: a path, never the picture itself: a command line can be read by every process of the user.
  pictures: { args: (images) => images.map((x) => `--image=${x.path}`) },
  company: 'OpenAI',
  stdin: true,
  defaults: { effort: 'low' },
  efforts: ['low', 'medium', 'high', 'xhigh'],
  models: [],
  args: (c) => [
    'exec',
    '--ephemeral',
    '--json',
    '--skip-git-repo-check',
    '-s',
    'read-only',
    '--ignore-user-config',
    '--ignore-rules',
    '-c',
    'approval_policy="never"',
    '--web-search',
    'disabled',
    '--no-subagents',
    ...CODEX_OFF.flatMap((f) => ['--disable', f]),
    ...(c.model ? ['-m', c.model] : []),
    ...(c.effort ? ['--effort', c.effort] : []),
    '-',
  ],
  listModels: {
    args: ['debug', 'models'],
    parse: (out) =>
      list(obj(JSON.parse(out)).models)
        .filter((m) => m.visibility !== 'hide' && str(m.slug))
        .map((m) => ({
          id: str(m.slug)!,
          ...(str(m.display_name) ? { title: str(m.display_name)! } : {}),
          efforts: list(m.supported_reasoning_levels).flatMap((e) => str(e.effort) ?? []),
        })),
  },
  part(j) {
    if (j.type === 'item.completed') {
      const item = obj(j.item)
      const text = item.type === 'agent_message' ? str(item.text) : undefined
      return text ? { text, whole: true } : undefined
    }
    if (j.type === 'turn.completed') return { done: true, usage: usageOf(j.usage, true) }
    if (j.type === 'turn.failed') return { error: str(obj(j.error).message) ?? 'turn failed' }
    return undefined
  },
}

const grokAnswerer: Answerer = {
  pictures: {
    args: () => [],
    prompt: (text, images) =>
      JSON.stringify([
        ...images.map((x) => ({ type: 'image', mimeType: x.type, data: x.data.toString('base64') })),
        { type: 'text', text },
      ]),
  },
  company: 'xAI',
  stdin: false,
  env: GROK_ENV,
  defaults: { effort: 'low' },
  efforts: ['low', 'medium', 'high'],
  models: [],
  args: (c, promptFile) => [
    '--output-format',
    'streaming-json',
    '--permission-mode',
    'dontAsk',
    '--tools',
    'todo_write',
    '--disallowed-tools',
    GROK_TOOLS,
    ...GROK_CLASSES.flatMap((r) => ['--deny', r]),
    '--no-memory',
    '--no-subagents',
    '--no-plan',
    '--disable-web-search',
    ...(c.model ? ['-m', c.model] : []),
    ...(c.effort ? ['--effort', c.effort] : []),
    '--prompt-file',
    promptFile,
  ],
  listModels: {
    args: ['models'],
    parse: (out) =>
      [...out.matchAll(/^\s+[-*]\s+(\S+)/gm)].map((m) => ({ id: m[1]! })).filter((m) => m.id !== 'default'),
  },
  part(j) {
    if (j.type === 'text') {
      const text = str(j.data)
      return text ? { text } : undefined
    }
    if (j.type === 'usage') return { ends: true }
    if (j.type === 'error') return { error: str(j.message) ?? 'error' }
    if (j.type !== 'end') return undefined
    const usage = usageOf(j.usage)
    const error = str(j.error)
    return error ? { error, usage } : { done: true, usage }
  },
}

const agyAnswerer: Answerer = {
  company: 'Google',
  stdin: true,
  env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
  effortInModel: true,
  defaults: { effort: 'low' },
  efforts: ['low', 'medium', 'high'],
  models: [],
  args: (c) => [
    '--output-format',
    'stream-json',
    '--mode',
    'plan',
    '--sandbox',
    '--settings',
    AGY_SETTINGS,
    ...(c.model ? ['--model', c.model] : []),
    ...(c.effort ? ['--effort', c.effort] : []),
  ],
  listModels: {
    args: ['models'],
    parse: (out) =>
      out.split('\n').flatMap((l) => {
        const m = /^([a-z0-9][\w.-]*)\t(.+)$/.exec(l.trim())
        return m ? [{ id: m[1]!, title: m[2]!.trim(), efforts: [] }] : []
      }),
  },
  part(j) {
    if (j.event === 'step_update') {
      const s = obj(j.step_update)
      const text = s.step_type === 'agent_response' ? str(s.text_delta) : undefined
      // WHY: agy 1.6.4 has no switch for the user's hooks, and one of them can make it write its answer again.
      return text ? { text, message: String(s.step_index) } : undefined
    }
    if (j.event !== 'result') return undefined
    const r = obj(j.result)
    const usage = usageOf(r.usage)
    return r.status === 'SUCCESS' ? { done: true, usage } : { error: str(r.error) ?? String(r.status), usage }
  },
}

const ANSWERERS: Record<string, Answerer> = {
  claude: claudeAnswerer,
  codex: codexAnswerer,
  grok: grokAnswerer,
  agy: agyAnswerer,
}

export const ANSWER_FAMILIES: readonly string[] = ['claude', 'codex', 'grok', 'agy']

export const answererOf = (family: string): Answerer | undefined =>
  Object.hasOwn(ANSWERERS, family) ? ANSWERERS[family] : undefined

/** Why this Account cannot answer a side question (ADR-0150); undefined when it can. */
export function cannotAnswer(account: Pick<Account, 'family' | 'kind'>): string | undefined {
  if (!answererOf(account.family))
    return 'sideby has no safe way yet to have this tool answer a side question'
  if (account.family === 'codex' && account.kind === 'api')
    return 'Codex loses the address of its API when its tools are turned off'
  return undefined
}
