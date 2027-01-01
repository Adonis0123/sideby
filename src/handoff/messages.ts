// Text the handoff hook puts in front of the model, and the first prompt of the next session (spec §3.17).
// English, since Hosts and models read it (ADR-0134); complete in itself, so it works without any skill installed.
import { BRIEF_DONE, type WindowReading } from '../core/handoff-chain.ts'
import { ANSWER_IN_BRIEF_LANGUAGE, ANSWER_IN_USERS_LANGUAGE } from '../core/leaf-util.ts'

const TEMPLATE = [
  "start with a short `# <task title>` line naming the task in the user's language",
  'the goal of the task',
  'what is done',
  'the remaining steps',
  'key decisions and why',
  'the files that matter',
].join('; ')

const RULES = `Write the rest of the brief in English, quote the user's own words in their original language, and name the language the user writes in, so the next agent answers in it. Reference specs, ADRs, commits and diffs by path instead of repeating them, list the skills the next agent should use, and never include keys, passwords or personal data. Copy any standing permission or limit the user gave word for word, untranslated, saying where it comes from (a file's path, or the user's message), and add no limit the user did not give. When the session's first message is an orchestrator's dispatch (such as an Orca worker preamble with a Task ID, a Dispatch ID and \`orca orchestration\` commands), copy its task and dispatch ids, its terminal handle and the commands it gives for asking and reporting word for word: they are not keys or personal data, and the next account needs them to report back. End the brief with the line ${BRIEF_DONE} once it covers all of this.`

const WINDOW_NAMES: Record<string, string> = { '5h': '5-hour', '7d': 'weekly' }

const when = (iso: string) => {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return 'an unknown time'
  return t.toLocaleString('en-US', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
}

/** Which window, how full and when it resets, so nobody mistakes the weekly window for the 5-hour one (ADR-0032). */
export function windowText(w: WindowReading): string {
  const name = WINDOW_NAMES[w.label] ? `${WINDOW_NAMES[w.label]} (${w.label})` : w.label
  return `${name} quota is at ${Math.round(w.usedPercent)}%, back at ${when(w.resetsAt)}`
}

export function prepareMessage(brief: string, window: WindowReading): string {
  return `sideby: this account's ${windowText(window)}. Write a handoff brief to ${brief} now (${TEMPLATE}). ${RULES} Keep it current after each step, then go on with the task. Do not tell the user that the work will move to another account: sideby decides that and tells them itself. ${ANSWER_IN_USERS_LANGUAGE}`
}

export function thresholdMessage(brief: string, window: WindowReading): string {
  return `sideby: this account's ${windowText(window)}. Finish the current step, update the handoff brief at ${brief} (${TEMPLATE}; ${RULES}), then end your turn. sideby will start the next account from that brief. ${ANSWER_IN_USERS_LANGUAGE}`
}

/** WHY: sideby woke this session, so the text says who is speaking (ADR-0056). */
export function idleThresholdMessage(brief: string, window: WindowReading): string {
  return `sideby: this is sideby Auto Handoff, set up when this session started. While you wait on background work, this account's ${windowText(window)}. Update the handoff brief at ${brief} (${TEMPLATE}; also name each background task still running, what it is doing and where its work lives: they stop when sideby ends this session, so the next account has to pick them up; ${RULES}). Start no new background work, then end your turn. sideby will start the next account from that brief. ${ANSWER_IN_USERS_LANGUAGE}`
}

export function endTurnMessage(window: WindowReading): string {
  return `sideby: this account's ${windowText(window)}. Finish the current step and end your turn; sideby will start the next account and tell it what you did. ${ANSWER_IN_USERS_LANGUAGE}`
}

export function stopMessage(brief: string): string {
  return `sideby: before you stop, update the handoff brief at ${brief} (${TEMPLATE}; ${RULES}), then end your turn. ${ANSWER_IN_USERS_LANGUAGE}`
}

/** ADR-0174: the user asked, outside the conversation, for this session to go on in another Account. */
export function askedMessage(brief: string): string {
  return `sideby: the user picked another account for this task in sideby, so this session ends after this turn. Write the handoff brief to ${brief} now (${TEMPLATE}; also name each background task still running: they stop with this session; ${RULES}), then end your turn. Do nothing else: start no new work. sideby will start the next account from that brief. ${ANSWER_IN_USERS_LANGUAGE}`
}

/** ADR-0174: as `askedMessage`, where sideby puts the Brief together; it only brings a turn about that ends. */
export function askedToEndMessage(): string {
  return `sideby: the user picked another account for this task in sideby, so this session ends after this turn. sideby tells the next account what you did. End your turn now: write no file, start no new work. ${ANSWER_IN_USERS_LANGUAGE}`
}

export function sessionStartMessage(ref: string, brief: string, chat = false): string {
  return `sideby: this session runs in ${ref} under sideby with Auto Handoff. If the user wants this task to go on in another account ("continue in cc008", "hand it back to cc008"), do not ask them to start that account: write a handoff brief to ${brief} (${TEMPLATE}; ${RULES}), run \`sideby handoff ready --to <account>\` (an account or short command), tell the user the account it prints, and end your turn. sideby then ends this session and starts that account in this ${chat ? 'chat' : 'terminal'}. ${ANSWER_IN_USERS_LANGUAGE}`
}

const WHY = {
  threshold: 'its quota ran low',
  limit: 'its quota ran out',
  login: 'its sign-in expired',
  manual: 'the user asked to hand over',
} as const

export const signInNote = (refs: readonly string[]) =>
  `Tell the user once to sign in again: ${refs.map((r) => `\`sideby login ${r}\``).join(', ')}. It opens a browser, so do not run it yourself.`

/**
 * WHY: the Brief's path only, never its text, which would show in a process list. `taskTitle` comes first so that a
 * Host without a naming flag titles the session after the real task (ADR-0121).
 */
export function firstPrompt(
  fromRef: string,
  brief: string,
  trigger: keyof typeof WHY,
  opts?: { taskTitle?: string; signIn?: readonly string[] },
): string {
  const prefix = opts?.taskTitle ? `Task: ${opts.taskTitle}. ` : ''
  const signIn = opts?.signIn?.length ? ` ${signInNote(opts.signIn)}` : ''
  return `${prefix}This task was handed over from ${fromRef} by sideby because ${WHY[trigger]}. Read ${brief} first, then continue the task it describes. The previous session may have stopped mid-step: check the working tree, git history and any remote state before you repeat an outside action such as a push, a message or a pull request, and do not repeat one that already happened.${signIn} If the user asks to move the task to another account (back to ${fromRef}, say), run \`sideby handoff ready --to <account>\` and end your turn. ${ANSWER_IN_BRIEF_LANGUAGE}`
}

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

/** For the user, not the model (ADR-0018): this session will wait for the reset, and how to move on now instead. */
export function waitNotice(ref: string, until: string, pressure?: number): string {
  const now = pressure === undefined ? 'hit its limit' : `is at ${Math.round(pressure)}%`
  const then = pressure === undefined ? 'this session waits' : 'when it runs out this session waits'
  return `sideby: ${ref} ${now}; its quota is back at ${clock(until)}, so ${then} and goes on by itself instead of moving to another account. To move on now, type: ! sideby handoff ready`
}

export function notifySequence(text: string): string {
  const safe = [...text].map((ch) => (ch < ' ' || ch === '\u007f' ? ' ' : ch)).join('')
  return `\u001b]9;${safe}\u0007\u001b]777;notify;sideby;${safe}\u0007`
}
