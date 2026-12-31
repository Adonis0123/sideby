// What sideby can tell about who wrote a prompt from the prompt alone (spec §3.35, §3.37 "有人在的会话", ADR-0075): a
// prompt Claude Code made itself, a Message `sideby send` delivered, a prompt sideby passed on the Host's command
// line, and text Orca's orchestration typed into the terminal. A leaf module (Node built-ins only): `network-hook` and `unattended-hook` run it before every prompt.
import { createHash } from 'node:crypto'

export const HOST_MADE = '<task-notification>'

export const hostMade = (prompt: string): boolean => prompt.trimStart().startsWith(HOST_MADE)

const WAKE_UP = /^<task-notification>\s*<summary>Stop hook feedback<\/summary>/

export const hookWakeUp = (prompt: string): boolean => WAKE_UP.test(prompt.trimStart())

/** How every Progress Reminder starts (spec §3.42, ADR-0076); the model reads it, so it is plain words. */
export const PROGRESS_MARK = 'sideby progress reminder:'

export const HELD_OPEN = '<sideby-held-message>'
export const HELD_CLOSE = '</sideby-held-message>'

const oneWakeUp = (prompt: string): boolean =>
  hookWakeUp(prompt) &&
  prompt.split('Stop hook blocking error').length <= 2 &&
  prompt.split(HOST_MADE).length === 2

export function progressWakeUp(prompt: string): boolean {
  const from = prompt.indexOf(HELD_OPEN)
  const to = prompt.indexOf(HELD_CLOSE)
  if (from === -1 && to === -1) return oneWakeUp(prompt) && prompt.includes(PROGRESS_MARK)
  if (from === -1 || to < from) return false
  if (prompt.indexOf(HELD_OPEN, from + 1) !== -1 || prompt.indexOf(HELD_CLOSE, to + 1) !== -1) return false
  const held = prompt.slice(from + HELD_OPEN.length, to).trim()
  const outer = prompt.slice(0, from) + prompt.slice(to + HELD_CLOSE.length)
  return oneWakeUp(outer) && !outer.includes(PROGRESS_MARK) && oneWakeUp(held) && held.includes(PROGRESS_MARK)
}

const SIDEBY_MESSAGE = /\bsideby message [0-9a-f]{8}\b/

export const sidebyMessage = (prompt: string): boolean => SIDEBY_MESSAGE.test(prompt)

export const ORCA_HANDLE_ENV = 'ORCA_TERMINAL_HANDLE'
const ORCA_HANDLE = /^term_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ORCA_HANDLE_IN = /\bterm_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i
const ORCA_COMMAND = /\borca\s+orchestration\b/
const ORCA_DISPATCH = /--dispatch-id\s+ctx_[0-9a-z]+/i

export function orcaInjected(text: string, handle?: string): boolean {
  if (ORCA_COMMAND.test(text) && (ORCA_HANDLE_IN.test(text) || ORCA_DISPATCH.test(text))) return true
  return (
    handle !== undefined &&
    ORCA_HANDLE.test(handle) &&
    text.includes('orchestration') &&
    text.includes(handle)
  )
}

export const LAUNCH_PROMPTS_ENV = 'SIDEBY_LAUNCH_PROMPTS'
export const LAUNCH_PROMPTS_UNSET = '?'
const MARKS_MAX = 64
const MARK = /^[0-9a-f]{16}$/

const mark = (text: string): string =>
  createHash('sha256').update(text.trim().replace(/\s+/g, ' ')).digest('hex').slice(0, 16)

export function launchPromptMarks(args: readonly string[]): string {
  const out = new Set<string>()
  let dashes = false
  for (const a of args) {
    if (!dashes && a === '--') {
      dashes = true
      continue
    }
    const value = dashes || !a.startsWith('-') ? a : a.includes('=') ? a.slice(a.indexOf('=') + 1) : ''
    if (value.trim()) out.add(mark(value))
    if (out.size > MARKS_MAX) return LAUNCH_PROMPTS_UNSET
  }
  return [...out].join(',')
}

// WHY: when sideby cannot tell, the answer is yes, so a launch prompt never counts as typed by a person.
export function launchPrompt(prompt: string, env: Record<string, string | undefined>): boolean {
  const value = env[LAUNCH_PROMPTS_ENV]
  if (value === undefined) return true
  const marks = value === '' ? [] : value.split(',')
  if (marks.length > MARKS_MAX || !marks.every((m) => MARK.test(m))) return true
  return marks.includes(mark(prompt))
}
