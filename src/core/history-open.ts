// WHY: ADR-0098 opens a historical session in Orca Chat (for `agy`, launching a new Chat on the owning account
// with a continuation prompt pointing to its transcript) or in-place in a terminal (`sideby history open`).
import { join } from 'node:path'
import { agyTranscriptPath } from '../families/agy/live-sessions.ts'
import type { Runtime } from '../runtime.ts'
import { type AiTaskReason, openResumeInTerminal, taskLang, terminals } from './ask.ts'
import { botChatsOf, reopenBotChat } from './bot-chat.ts'
import { type OrcaSurface, orcaSurfaceOf } from './config.ts'
import { depsFor } from './desktop-app.ts'
import { disabledLaunchError, isAccountDisabled } from './disabled.ts'
import { UserError } from './errors.ts'
import { lstatOrNull } from './fs-safe.ts'
import { type HistorySession, historyShow, SAFE_ID } from './history.ts'
import { launchAgyInOrcaChat } from './orca-chat-launch.ts'
import { orcaWorkspaceOf } from './session-open.ts'

export interface HistoryOpenOptions {
  id: string
  account?: string
  terminal?: string
  surface?: OrcaSurface
  lang?: string
}

export interface HistoryOpenResult {
  schemaVersion: 1
  sessionId: string
  account: string
  family: string
  terminal: string
  surface: OrcaSurface
  opened: boolean
  continueCommand: string
  command?: string | null
  orcaSessionId?: string
  /** The handle of the new Orca terminal, for a caller that switches back to it (ADR-0116 amendment). */
  orcaTerminal?: string
  worktreeFallback?: boolean
  /** ADR-0175: the Orca bot whose own chat was opened again. Nothing new was started. */
  bot?: string
  reason?: AiTaskReason
  detail?: string
}

/** ADR-0134: English, since the model reads it; `lang` decides only the language it answers in. */
export function historyContinuationPrompt(
  session: Pick<HistorySession, 'sessionId' | 'title' | 'accountLabel' | 'cwd' | 'cwdGone' | 'resumeCommand'>,
  opts: { transcriptPath?: string; transcriptExists: boolean; fullTranscriptPath?: string; lang: string },
): string {
  const title = session.title || session.sessionId.slice(0, 8)
  const lines = [
    `Continue the previous Antigravity conversation "${title}" (conversation ID: ${session.sessionId}, account: ${session.accountLabel}).`,
  ]
  if (session.cwd) {
    lines.push(
      `Original working directory: ${session.cwd}${session.cwdGone ? ' (folder no longer exists)' : ''}`,
    )
  }
  if (opts.transcriptPath && opts.transcriptExists) {
    lines.push(`Transcript file: ${opts.transcriptPath}`)
    if (opts.fullTranscriptPath)
      lines.push(`Full transcript (for truncated entries if needed): ${opts.fullTranscriptPath}`)
    lines.push(
      'Read the transcript.jsonl file first to recover the context and where we left off, give a brief summary of the current state, and wait for my next instruction before editing any files.',
    )
  } else {
    lines.push(
      'No readable transcript.jsonl file was found for this conversation. Let me know no text transcript is available and wait for context, or remind me of the terminal resume command:',
    )
    if (session.resumeCommand) lines.push(session.resumeCommand)
  }
  lines.push(`Talk to me in ${opts.lang === 'zh' ? 'Chinese' : 'English'}.`)
  return lines.join('\n')
}

/**
 * ADR-0116 amendment: the Orca worktree a resumed session's tab belongs in, by its folder, else its Project (a removed
 * worktree's repository). Undefined off macOS (WSL picks its own) or when Orca knows neither.
 */
async function sessionWorktree(
  rt: Runtime,
  session: Pick<HistorySession, 'cwd' | 'project'>,
  installed: Awaited<ReturnType<typeof terminals>>['installed'],
): Promise<string | undefined> {
  const deps = depsFor(rt)
  if (deps.platform !== 'darwin') return undefined
  const orca = installed.find((t) => t.id === 'orca')?.executable ?? 'orca'
  const run = async (args: string[]) => {
    const r = await deps.exec(orca, args)
    return { exitCode: r.code ?? 1, stdout: r.stdout }
  }
  for (const dir of new Set([session.cwd, session.project])) {
    const path = dir ? await orcaWorkspaceOf({ run }, dir, { skipArchived: true }) : undefined
    if (path) return `path:${path}`
  }
  return undefined
}

export async function openHistorySession(rt: Runtime, opts: HistoryOpenOptions): Promise<HistoryOpenResult> {
  const shown = await historyShow(rt, opts.id, {
    ...(opts.account ? { account: opts.account } : {}),
    limit: 1,
  })
  const session = shown.session
  if (!SAFE_ID.test(session.sessionId)) {
    throw new UserError(
      `Session id "${session.sessionId}" cannot be resumed automatically; copy the command instead.`,
      {
        code: 'unsafe-session-id',
      },
    )
  }
  const choices = await terminals(rt)
  // WHY: ADR-0175: Orca may have opened the chat and only its answer was lost, or the session runs in it. So a refusal
  // never starts anything else by itself; the user asks for a terminal when they want one.
  const chat =
    opts.surface !== 'terminal' && (opts.terminal ?? 'orca') === 'orca'
      ? (await botChatsOf(rt.paths.stateDir, [session])).get(session)
      : undefined
  if (chat) {
    const deps = depsFor(rt)
    const orca = choices.installed.find((t) => t.id === 'orca')?.executable ?? 'orca'
    const bot = await reopenBotChat(
      async (args) => {
        const r = await deps.exec(orca, args)
        return { exitCode: r.code ?? 1, stdout: r.stdout }
      },
      chat,
      session.cwd,
    )
    if (!bot)
      throw new UserError(
        'Orca did not open this bot chat. Make sure Orca is open and try again, or resume the session in a terminal: add `--surface terminal`.',
        { code: 'orca-refused' },
      )
    return {
      schemaVersion: 1,
      sessionId: session.sessionId,
      account: session.account,
      family: session.family,
      terminal: 'orca',
      surface: 'chat',
      opened: true,
      continueCommand: session.continueCommand,
      orcaSessionId: chat,
      bot,
    }
  }
  const acct = await rt.resolve(session.account)
  const dis = rt.disabled()
  if (isAccountDisabled(acct, dis)) throw disabledLaunchError(acct, dis)
  if (acct.kind !== 'api' && (await rt.status(acct)).login === 'logged-out') {
    throw new UserError(`${acct.ref} is not signed in; run \`sideby login ${acct.ref}\` first.`, {
      code: 'logged-out',
    })
  }

  let terminal = opts.terminal ?? choices.guess.id
  if (opts.surface === 'chat') {
    if (acct.family !== 'agy') {
      throw new UserError(
        'Orca Chat continuation is currently supported for Antigravity CLI (agy) sessions only; use --surface terminal or omit --surface.',
        { code: 'unsupported-surface' },
      )
    }
    if (opts.terminal && opts.terminal !== 'orca') {
      throw new UserError('Orca Chat mode requires --terminal orca.', { code: 'unsupported-surface' })
    }
    terminal = 'orca'
  }
  const surface: OrcaSurface =
    opts.surface ?? (acct.family === 'agy' && terminal === 'orca' ? orcaSurfaceOf(rt.config) : 'terminal')

  if (surface === 'chat') {
    const transcriptPath = agyTranscriptPath(acct.dir, session.sessionId)
    const fullPath = join(
      acct.dir,
      'brain',
      session.sessionId,
      '.system_generated',
      'logs',
      'transcript_full.jsonl',
    )
    const [tStat, fStat] = await Promise.all([lstatOrNull(transcriptPath), lstatOrNull(fullPath)])
    const transcriptExists = Boolean(tStat?.isFile() && !tStat.isSymbolicLink())
    const fullExists = Boolean(fStat?.isFile() && !fStat.isSymbolicLink())
    const prompt = historyContinuationPrompt(session, {
      transcriptPath,
      transcriptExists,
      ...(fullExists ? { fullTranscriptPath: fullPath } : {}),
      lang: taskLang(rt, opts.lang),
    })
    const res = await launchAgyInOrcaChat(rt, {
      account: acct,
      prompt,
      ...(session.cwd && !session.cwdGone ? { cwd: session.cwd, preferCwd: true } : { preferCwd: false }),
      aiTask: false,
      installed: choices.installed,
    })
    return {
      schemaVersion: 1,
      sessionId: session.sessionId,
      account: acct.ref,
      family: acct.family,
      terminal: 'orca',
      surface: 'chat',
      opened: res.ok,
      continueCommand: session.continueCommand,
      ...(res.ok
        ? {
            ...(res.orcaSessionId ? { orcaSessionId: res.orcaSessionId } : {}),
            worktreeFallback: res.worktreeFallback,
          }
        : { reason: res.reason, detail: res.detail }),
    }
  }

  const cwd = session.cwd && !session.cwdGone ? session.cwd : rt.paths.home
  const orcaWorktree = terminal === 'orca' ? await sessionWorktree(rt, session, choices.installed) : undefined
  const opened = await openResumeInTerminal(rt, {
    account: acct.ref,
    sessionId: session.sessionId,
    cwd,
    terminal,
    ...(orcaWorktree ? { orcaWorktree } : {}),
  })
  return {
    schemaVersion: 1,
    sessionId: session.sessionId,
    account: acct.ref,
    family: acct.family,
    terminal: opened.terminal,
    surface: 'terminal',
    opened: opened.opened,
    continueCommand: session.continueCommand,
    command: opened.command,
    ...(opened.orcaTerminal ? { orcaTerminal: opened.orcaTerminal } : {}),
    ...(!opened.opened ? { reason: opened.reason, detail: opened.detail } : {}),
  }
}
