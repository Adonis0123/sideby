// WHY: ADR-0163. A side answer that may use tools: how Claude Code is started for it, what its lines mean and how a request
// for a yes is answered. Tried with Claude Code 2.1.358 on 2026-12-29. Internal, not part of the public FamilyDef.
import type { ModelChoice } from '../types.ts'
import { blockText, str } from './shared/history-text.ts'
import type { AnswerPart, SideImage, SideUsage } from './sidechat.ts'

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : [])

/** ADR-0163: the permission modes a record can name, the one that lets least through first. */
const MODES = ['plan', 'dontAsk', 'default', 'acceptEdits', 'auto', 'bypassPermissions']

/** WHY: ADR-0163: a mode sideby does not know counts as the one that asks. */
export const sideMode = (v: unknown): string => (MODES.includes(v as string) ? (v as string) : 'default')
export const stricterMode = (a: string, b: string): string =>
  MODES.indexOf(sideMode(a)) <= MODES.indexOf(sideMode(b)) ? sideMode(a) : sideMode(b)

/** ADR-0163: one thing the answerer did, as the Host says it; texts are whole and not cleaned yet. */
export interface ToolStep {
  id: string
  tool?: string
  title?: string
  input?: string
  result?: string
  status: 'running' | 'done' | 'failed' | 'denied'
}

/** ADR-0163: what the Host wants a yes or an answer for. `input` is as it came: a yes gives back exactly this. */
export interface HostAsk {
  id: string
  step?: string
  tool: string
  title: string
  shown: string
  reason?: string
  input: Obj
  questions?: {
    question: string
    header?: string
    multiSelect?: boolean
    options: { label: string; description?: string }[]
  }[]
}

export interface HostReply {
  allow: boolean
  answers?: Record<string, string>
  /** WHY: what the answerer is told with a no. */
  why?: string
}

export interface ToolPart extends AnswerPart {
  steps?: ToolStep[]
  /** WHY: a helper works beside the answer, so what it does ends no words of it. */
  helper?: true
  ask?: HostAsk
  withdrawn?: string
  /** ADR-0163: the reply to `hello`; `mode` as the Host says it, absent where it does not. */
  hello?: { mode?: string }
  /** ADR-0163: what the Host says it runs as, at the start of each of its turns and before a model is asked. */
  init?: { session?: string; mode: string }
  /** WHY: the answer of a turn is there, but a helper it started still works and the Host will go on with it. */
  goesOn?: boolean
  /**
   * WHY: a fork of a session with something left over, such as a helper that was still working, first runs a turn of its own
   * for that, which asks no model; the question comes after it. Holds what the Host said with it, if anything.
   */
  early?: string
  /** WHY: a request nobody here can serve is answered at once, or the Host waits for it. */
  send?: string
}

export interface SideTools {
  args(o: { record?: string; choice: ModelChoice; mode: string; id: string }): string[]
  /** WHY: ADR-0163: all text of the question goes through here, so this is where nothing in it may make the Host act by itself. */
  prompt(text: string, images: readonly SideImage[]): string
  /** WHY: asked before the question goes: Claude Code answers it at once and says with which permissions it runs. */
  hello: string
  interrupt: string
  reply(ask: HostAsk, r: HostReply): string
  /** WHY: one for each run: what a line means depends on the ones before it. */
  reader(): (line: Obj) => ToolPart | undefined
}

/** ADR-0161: a question with its pictures, as a line for `--input-format stream-json`. */
export const claudeMessage = (text: string, images: readonly SideImage[]): string =>
  `${JSON.stringify({
    type: 'user',
    message: {
      role: 'user',
      content: [
        ...images.map((x) => ({
          type: 'image',
          source: { type: 'base64', media_type: x.type, data: x.data.toString('base64') },
        })),
        { type: 'text', text },
      ],
    },
  })}\n`

const MENTION_NOTE =
  'In this message `\\@` stands for `@`: leave the backslash out when you quote it or use it in a name, a path or a command.'

/**
 * WHY: ADR-0163: what is written as `@name` in a message, Claude Code opens by itself: any file of the user, a folder or
 * something of an MCP server, with no request for a yes and no step to show. It cannot tell the user's words from a page in the
 * record or an attached file. So no `@` of a whole prompt may begin one; what is needed is opened with a tool, as a step.
 * Tried with 2.1.358 on 2026-12-30: none is found after a letter, a digit or one of the signs left out here.
 */
export function withoutMentions(text: string): string {
  const said = text.replace(/(?<![\w.%+\-/"'`\\])@(?=\S)/g, '\\@')
  return said === text ? text : `${MENTION_NOTE}\n\n${said}`
}

const TITLES = [
  'description',
  'command',
  'file_path',
  'notebook_path',
  'path',
  'pattern',
  'query',
  'url',
  'skill',
  'prompt',
]
function titleOf(tool: string, input: Obj): string {
  const asked = str(list(input.questions)[0]?.question)
  const own = TITLES.map((k) => str(input[k])).find(Boolean)
  return asked ?? own ?? Object.values(input).map(str).find(Boolean) ?? tool
}

// WHY: a text that reads like a number, a switch or a list stands in quotes, and one of more lines is set in below its name.
function shownField(name: string, v: unknown): string {
  const key = /^[\w.-]+$/.test(name) ? name : JSON.stringify(name)
  if (typeof v !== 'string') return `${key}: ${JSON.stringify(v)}`
  if (v.includes('\n')) return [`${key}:`, ...v.split('\n').map((x) => `  ${x}`)].join('\n')
  return `${key}: ${/^(?:(?:true|false|null)?$|-?\d|["[{\s])|\s$/.test(v) ? JSON.stringify(v) : v}`
}

/**
 * WHY: what stands here is what a user says yes to, so nothing of the input is left out, and two different calls never
 * look the same. A command that is all there is stands as it is typed, unless it could be taken for named fields.
 */
function shownInput(tool: string, { command, description, ...rest }: Obj): string {
  const typed = tool === 'Bash' ? str(command) : undefined
  if (typed && !Object.keys(rest).length && !/^[\w.-]+:(?:\s|$)|^"/.test(typed)) return typed
  const others = {
    ...(description !== undefined && !typed ? { description } : {}),
    ...(command !== undefined ? { command } : {}),
    ...rest,
  }
  return Object.entries(others)
    .map(([k, v]) => shownField(k, v))
    .join('\n')
}

const resultOf = (content: unknown): string => {
  const text = typeof content === 'string' ? content : blockText(content)
  const pictures = list(content).filter((b) => b.type === 'image').length
  return `${text}${pictures ? `\n[${pictures} picture(s)]` : ''}`.replace(/<\/?tool_use_error>/g, '').trim()
}

const control = (id: string, response: Obj) =>
  JSON.stringify({ type: 'control_response', response: { request_id: id, ...response } })

function askOf(id: string, r: Obj): HostAsk {
  const tool = str(r.tool_name) ?? 'tool'
  const input = obj(r.input)
  const step = str(r.tool_use_id)
  const reason = str(r.decision_reason)
  const ask = { id, ...(step ? { step } : {}), tool, title: titleOf(tool, input), input }
  // WHY: ADR-0163: one without words stays, so that the whole ask is refused and no question goes unseen.
  const questions = list(input.questions).map((q) => {
    const header = str(q.header)
    return {
      question: str(q.question) ?? '',
      ...(header ? { header } : {}),
      ...(q.multiSelect === true ? { multiSelect: true } : {}),
      options: list(q.options).map((o) => {
        const description = str(o.description)
        return { label: str(o.label) ?? '', ...(description ? { description } : {}) }
      }),
    }
  })
  return {
    ...ask,
    shown: shownInput(tool, input),
    ...(reason ? { reason } : {}),
    ...(tool === 'AskUserQuestion' ? { questions } : {}),
  }
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const tokens = (v: unknown) => {
  const u = obj(v)
  const cachedTokens = num(u.cache_read_input_tokens)
  const inputTokens = num(u.input_tokens) + num(u.cache_creation_input_tokens) + cachedTokens
  return { inputTokens, outputTokens: num(u.output_tokens), cachedTokens }
}

function ending(j: Obj, usage: SideUsage, goesOn: boolean): ToolPart {
  const steps = list(j.permission_denials).flatMap((d): ToolStep[] => {
    const id = str(d.tool_use_id)
    return id ? [{ id, status: 'denied' }] : []
  })
  // WHY: Claude Code calls a turn that ended as it should an error too when a call could not be checked in auto mode.
  const bad = j.subtype !== 'success' || (j.is_error === true && j.terminal_reason !== 'completed')
  const said = Array.isArray(j.errors) ? str(j.errors.map(str).filter(Boolean).join(' ')) : undefined
  if (bad) return { error: str(j.result) ?? said ?? str(j.subtype) ?? 'error', usage, steps }
  if (j.num_turns === 0) return { early: str(j.result) ?? '' }
  return { done: true, usage, steps, ...(goesOn ? { goesOn } : {}) }
}

/** ADR-0165: the kinds of block that say the model thinks; what it thinks is never read. */
export const THINKS = new Set(['thinking', 'redacted_thinking'])

function claudeReader(): (j: Obj) => ToolPart | undefined {
  let message: string | undefined
  let cold: boolean | undefined
  let helpers = false
  const used = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }
  return (j) => {
    // WHY: what a helper (a subagent) says is not the answer; what it does is a step like any other.
    const own = typeof j.parent_tool_use_id !== 'string'
    const blocks = list(obj(j.message).content)
    switch (j.type) {
      case 'system':
        if (j.subtype === 'init') {
          const session = str(j.session_id)
          return { init: { ...(session ? { session } : {}), mode: str(j.permissionMode) ?? '' } }
        }
        if (j.subtype === 'background_tasks_changed')
          helpers = list(j.tasks).some(
            (t) => t.task_type === 'local_agent' || t.task_type === 'local_workflow',
          )
        // WHY: a request on its way shows that the question was taken up after an early turn.
        return j.subtype === 'status' ? {} : undefined
      case 'control_request': {
        const id = str(j.request_id)
        const request = obj(j.request)
        if (!id) return undefined
        if (request.subtype === 'can_use_tool')
          return { ask: askOf(id, request), ...(str(request.agent_id) ? { helper: true } : {}) }
        return { send: control(id, { subtype: 'error', error: 'Not available in a side question.' }) }
      }
      case 'control_response': {
        const r = obj(j.response)
        if (r.request_id !== 'hello') return undefined
        // WHY: an answer that is an error, or names no mode, says nothing of what the run may do.
        const mode = r.subtype === 'success' ? str(obj(r.response).current_permission_mode) : undefined
        return { hello: mode ? { mode } : {} }
      }
      case 'control_cancel_request': {
        const withdrawn = str(j.request_id)
        return withdrawn ? { withdrawn } : undefined
      }
      case 'assistant':
        return {
          ...(own ? {} : { helper: true }),
          steps: blocks.flatMap((b): ToolStep[] => {
            const [id, tool, input] = [str(b.id), str(b.name) ?? 'tool', obj(b.input)]
            if (b.type !== 'tool_use' || !id) return []
            return [
              { id, tool, title: titleOf(tool, input), input: shownInput(tool, input), status: 'running' },
            ]
          }),
        }
      case 'user':
        return {
          ...(own ? {} : { helper: true }),
          steps: blocks.flatMap((b): ToolStep[] => {
            const id = str(b.tool_use_id)
            if (b.type !== 'tool_result' || !id) return []
            return [{ id, result: resultOf(b.content), status: b.is_error === true ? 'failed' : 'done' }]
          }),
        }
      case 'stream_event': {
        if (!own) return undefined
        const event = obj(j.event)
        if (event.type === 'message_start') {
          const said = obj(event.message)
          message = str(said.id)
          const { inputTokens, cachedTokens } = tokens(said.usage)
          cold ??= cachedTokens * 2 < inputTokens
          return {}
        }
        const block = obj(event.content_block)
        const id = str(block.id)
        if (event.type === 'content_block_start' && THINKS.has(String(block.type)))
          return { stage: 'thinking' }
        if (event.type === 'content_block_start' && block.type === 'tool_use' && id) {
          const tool = str(block.name) ?? 'tool'
          return { steps: [{ id, tool, title: tool, status: 'running' }] }
        }
        const text = str(obj(event.delta).text)
        return text ? { text, ...(message ? { message } : {}) } : undefined
      }
      case 'result': {
        // WHY: a run whose helper ends later gives one result for each of its turns, each with that turn's use only.
        const now = tokens(j.usage)
        for (const k of ['inputTokens', 'outputTokens', 'cachedTokens'] as const) used[k] += now[k]
        return ending(j, { ...used, ...(cold ? { cold } : {}) }, helpers)
      }
      default:
        return undefined
    }
  }
}

export const claudeTools: SideTools = {
  args: ({ record, choice, mode, id }) => [
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--permission-prompt-tool',
    'stdio',
    ...(record ? ['--resume', record, '--fork-session'] : []),
    '--no-session-persistence',
    '--session-id',
    id,
    '--permission-mode',
    mode,
    ...(choice.model ? ['--model', choice.model] : []),
    ...(choice.effort ? ['--effort', choice.effort] : []),
  ],
  prompt: (text, images) => claudeMessage(withoutMentions(text), images),
  hello: JSON.stringify({
    type: 'control_request',
    request_id: 'hello',
    request: { subtype: 'initialize' },
  }),
  interrupt: JSON.stringify({
    type: 'control_request',
    request_id: 'stop',
    request: { subtype: 'interrupt' },
  }),
  reply(ask, { allow, answers, why }) {
    // WHY: only the call itself is allowed. The rules Claude Code offers with it would outlive this question, some in the
    // user's repository.
    const response = allow
      ? { behavior: 'allow', updatedInput: { ...ask.input, ...(answers ? { answers } : {}) } }
      : { behavior: 'deny', message: why ?? 'The user said no.' }
    return control(ask.id, { subtype: 'success', response })
  },
  reader: claudeReader,
}
