// Live Sessions across Accounts (spec §3.32, ADR-0039): which Session each Account is running now, its Session
// Label, and the Session Reference a copy button copies. Read-only: built from the Hosts' own non-credential files;
// nothing here copies, edits or ends a Session.
import { liveSessionReader, type RawLiveSession } from '../families/live-sessions.ts'
import type { Runtime } from '../runtime.ts'
import type { Account } from '../types.ts'
import { aliasesByAccount } from './accounts.ts'
import { aliasArgs, aliasRefs } from './config.ts'
import type { LiveTitleSource } from './handoff-title.ts'
import { type ReferenceFields, referenceText, sessionLabel, shortId } from './live-sessions-format.ts'
import { type LiveSessionDeps, type ProcessInfo, processView, systemDeps } from './live-sessions-procs.ts'
import type { SessionRun } from './run-link.ts'
import type { LastReply, WaitingFor } from './session-attention.ts'
import { recordListing } from './session-closed.ts'
import {
  MESSAGES_LOOKED_AT,
  type NeedsYouReason,
  readAttention,
  type SessionAttention,
  withStatus,
} from './session-status.ts'

export type LiveSessionStatus = 'needs-you' | 'busy' | 'idle' | 'unknown'

export interface LiveSession {
  /** The Account ref, for example `claude:002`. */
  account: string
  /** The short name shown for the Account (its Alias when it has one, for example `cc002`). */
  accountLabel: string
  family: string
  sessionId: string
  /** The Host's own title for the Session, or the working directory name when the Host has none. */
  title: string
  /** Where `title` came from (`user`, `host`, or `fallback`), when the reader knows (ADR-0121). */
  titleFrom?: LiveTitleSource
  /** `<accountLabel> · <title> · <first 8 of sessionId>`. */
  label: string
  /** The first matching row of the status table (spec §3.32 step 1, `STATUS_RULES` in session-status.ts). */
  status: LiveSessionStatus
  /** Why the Session needs the user; only with status `needs-you`. */
  reason?: NeedsYouReason
  /** The open Pending Decision it waits on, with reason `pending-decision` (ADR-0130). */
  waitingFor?: WaitingFor
  /** The end of its last reply as plain text; set by `withReplies`, not the readers (ADR-0130). */
  lastReply?: LastReply
  /** WHY: set by `withReplies` only on a finished reply that is the user's to read: true new, false read (ADR-0130). */
  unread?: boolean
  /** The Host's own status, set only where something sideby keeps (a decision, a Message) changed `status` (ADR-0112). */
  hostStatus?: LiveSessionStatus
  cwd?: string
  /** The Project it works in, its short name, and the Orca bot whose folder that is; set by `withProjects` (ADR-0154). */
  project?: string
  projectName?: string
  bot?: string
  pid?: number
  startedAt?: string
  updatedAt?: string
  /** True when sideby could not tie a running process to the Session and took the Account's newest one. */
  guessed: boolean
  /** Path of the Session's record (transcript), when known. */
  transcript?: string
  /**
   * The app the Session was started from (Started From, spec §3.32), as a stable id: `orca`, `claude-desktop`,
   * `script`, or the Host's own value cleaned. Left out for a plain terminal.
   */
  startedFrom?: string
  /** Session id of the local Orca Chat (agy, Claude Code) it runs in; CLI `--json` only, omitted by Panel (ADR-0088, ADR-0130). */
  orcaSessionId?: string
  /** The command that resumes the Session in the Account that holds it. */
  resumeCommand: string
  /** The Session Reference in English, as `sessionCopyText(s, 'reference')` gives it. */
  reference: string
  /** The Run of a local orchestrator the Session works for (spec §3.32 step 2b); set by `withRuns`, not the readers. */
  run?: SessionRun
  /** Earlier hops' session ids, oldest first, when an Auto Handoff chain led to this Session (ADR-0057); set by `withHandoffs`. */
  handedOverFrom?: string[]
}

export interface LiveSessionsResult {
  sessions: LiveSession[]
  /** One line per Account or Family that could not be read; never aborts the listing. */
  problems: string[]
  /**
   * Set when the running programs could not be listed or the deadline left Accounts unread: a count from it may be
   * short. A problem with one Account's files alone does not set it.
   */
  partial?: boolean
  /** ADR-0133: the Accounts read to the end without a problem: a Session of theirs that is not listed has ended. */
  read?: string[]
  /** ADR-0133: the Accounts that were not: a Session of theirs may run unseen. */
  unread?: string[]
  /** ADR-0133: when the listing began, and the Orca chats that were open then, where the caller knew them. */
  startedAt?: number
  chats?: ReadonlySet<string>
}

export type SessionCopyAs = 'reference' | 'id' | 'resume'

export { type ReferenceFields, referenceText, sessionLabel, shortId }

/** Display names of the Started From ids sideby knows; any other id is shown as it is. */
const STARTED_FROM_NAMES: Readonly<Record<string, string>> = {
  orca: 'Orca',
  'claude-desktop': 'Claude Desktop',
  'claude-vscode': 'VS Code',
  script: 'Script',
}

/** The name a Started From id is shown by in English text output. */
export const startedFromName = (id: string): string =>
  Object.hasOwn(STARTED_FROM_NAMES, id) ? STARTED_FROM_NAMES[id]! : id

/** The key that names a Session across Accounts: the same id in two Accounts is two Sessions. */
export const liveKey = (account: string, sessionId: string): string => `${account}\0${sessionId}`

/** The Host arguments that resume Session `id` of a Family. */
export function hostResumeArgs(family: string, id: string): string {
  if (family === 'codex') return `resume ${id}`
  if (family === 'claude' || family === 'grok') return `--resume ${id}`
  // agy 1.5.14 `--help`: `--conversation` resumes a previous conversation by id (2026-11-23).
  if (family === 'agy') return `--conversation ${id}`
  return `--session ${id}`
}

/** The command that resumes `id` (Resume Routing, spec §3.15, starts the Account that holds it). */
export function resumeCommandFor(family: string, account: string, id: string): string {
  if (family === 'codex' || family === 'claude' || family === 'grok')
    return `sideby resume ${family} -- ${hostResumeArgs(family, id)}`
  // pi has no Resume Routing: start the Account itself on that session.
  return `sideby run ${account} -- ${hostResumeArgs(family, id)}`
}

/** The short name an Account is shown by: its first Alias without Host arguments, else its first Alias, else its ref. */
export function accountLabels(
  rt: Pick<Runtime, 'config'>,
  accounts: readonly Account[],
): Map<string, string> {
  const aliases = rt.config.aliases
  const byAccount = aliasesByAccount(aliasRefs(aliases), accounts)
  const out = new Map<string, string>()
  for (const a of accounts) {
    const names = byAccount.get(a.ref) ?? []
    const plain = names.filter((n) => aliasArgs(aliases?.[n]).length === 0)
    out.set(a.ref, plain[0] ?? names[0] ?? a.ref)
  }
  return out
}

/** A Family reader's record as a Live Session of `account`. */
export function toLiveSession(account: Account, accountLabel: string, raw: RawLiveSession): LiveSession {
  const title = raw.title ?? ''
  const s: Omit<LiveSession, 'reference'> = {
    account: account.ref,
    accountLabel,
    family: account.family,
    sessionId: raw.sessionId,
    title,
    ...(raw.titleFrom ? { titleFrom: raw.titleFrom } : {}),
    label: sessionLabel(accountLabel, title, raw.sessionId),
    status: raw.status,
    ...(raw.cwd ? { cwd: raw.cwd } : {}),
    ...(raw.pid !== undefined ? { pid: raw.pid } : {}),
    ...(raw.startedAt ? { startedAt: raw.startedAt } : {}),
    ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
    guessed: raw.guessed,
    ...(raw.transcript ? { transcript: raw.transcript } : {}),
    ...(raw.startedFrom ? { startedFrom: raw.startedFrom } : {}),
    ...(raw.orcaSessionId ? { orcaSessionId: raw.orcaSessionId } : {}),
    resumeCommand: raw.resumeCommand ?? resumeCommandFor(account.family, account.ref, raw.sessionId),
  }
  return { ...s, reference: referenceText(s) }
}

const time = (s: LiveSession) => Date.parse(s.updatedAt ?? s.startedAt ?? '') || 0

/** `needs-you` first, then the most recent activity. */
export function sortSessions(list: LiveSession[]): LiveSession[] {
  if (list.length <= 1) return list
  const times = new Map<LiveSession, number>()
  for (const s of list) times.set(s, time(s))
  return list.sort(
    (a, b) =>
      Number(b.status === 'needs-you') - Number(a.status === 'needs-you') ||
      (times.get(b) ?? 0) - (times.get(a) ?? 0) ||
      a.label.localeCompare(b.label),
  )
}

/** How long one listing may take before it returns what it has. */
export const LIST_DEADLINE_MS = 8_000

/**
 * Lists Live Sessions of every Account, `needs-you` first, then by most recent activity. After `deadlineMs` it stops
 * the programs it still waits for and returns what it has, with a problem line naming the Accounts left out.
 */
export async function listLiveSessions(
  rt: Runtime,
  opts: { only?: string; deadlineMs?: number; onProcesses?: (procs: readonly ProcessInfo[]) => void } = {},
  deps?: LiveSessionDeps,
): Promise<LiveSessionsResult> {
  const all = await rt.accounts()
  let accounts = all
  if (opts.only) {
    if (rt.families.has(opts.only)) accounts = all.filter((a) => a.family === opts.only)
    else {
      const one = await rt.resolve(opts.only)
      accounts = all.filter((a) => a.ref === one.ref)
    }
  }
  const problems: string[] = []
  const readable = accounts.filter((a) => liveSessionReader(a.family))
  if (!readable.length) return { sessions: [], problems }
  const labels = accountLabels(rt, all)
  // What sideby keeps for Sessions (Pending Decisions, Messages) is read beside the Hosts' files. The Messages module
  // reaches back here to pick a target, so it is loaded only when needed.
  const kept = readAttention(
    rt.readContext().stateDir,
    async () =>
      (await import('./messages.ts')).listMessages(rt, { limit: MESSAGES_LOOKED_AT, persist: false }),
    problems,
  )
  let keptNow: SessionAttention | undefined
  const keptRead = kept.then((k) => {
    keptNow = k
  })
  const ctl = new AbortController()
  const procs = processView(deps ?? systemDeps(rt.env), ctl.signal)
  const found: LiveSession[] = []
  const pending = new Set(readable.map((a) => a.ref))
  let partial = false
  const read: string[] = []
  const deadlineMs = opts.deadlineMs ?? LIST_DEADLINE_MS
  const deadlineAtMs = Date.now() + deadlineMs
  const work = (async () => {
    try {
      const scanned = await procs.list()
      opts.onProcesses?.(scanned)
    } catch (err) {
      if (ctl.signal.aborted) return
      problems.push(
        `could not list running programs (${(err as Error).message}); sideby needs \`ps\` on PATH to tell which sessions still run`,
      )
      pending.clear()
      partial = true
      return
    }
    const readCtx = {
      stateDir: rt.readContext().stateDir,
      env: rt.env,
      now: rt.readContext().now,
      deadlineAtMs,
      ...(deps?.orcaAgents ? { orcaAgents: deps.orcaAgents } : {}),
    }
    await Promise.all(
      readable.map(async (account) => {
        const own: string[] = []
        try {
          const raw = await liveSessionReader(account.family)!.read(account, procs, own, readCtx)
          problems.push(...own)
          if (ctl.signal.aborted) return
          found.push(...raw.map((r) => toLiveSession(account, labels.get(account.ref) ?? account.ref, r)))
          if (!own.length) read.push(account.ref)
        } catch (err) {
          problems.push(...own)
          if (ctl.signal.aborted) return
          problems.push(
            `${account.ref}: could not read its sessions (${(err as NodeJS.ErrnoException).code ?? (err as Error).message}); check that ${account.dir} is readable`,
          )
        }
        pending.delete(account.ref)
      }),
    )
  })()
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), deadlineMs)
  })
  const done = Promise.all([work, keptRead]).then(() => 'done' as const)
  if ((await Promise.race([done, late])) === 'late') {
    ctl.abort()
    if (pending.size) partial = true
    if (pending.size || !keptNow)
      problems.push(
        pending.size
          ? `stopped looking after ${deadlineMs / 1000} s; ${[...pending].join(', ')} may run sessions that are not shown; run \`sideby sessions\` again`
          : `stopped looking after ${deadlineMs / 1000} s; a session waiting on a decision or a message may not show as needing you; run \`sideby sessions\` again`,
      )
  }
  clearTimeout(timer)
  // Past the deadline, what sideby keeps counts only if it was read in time.
  const now = keptNow ?? { decisions: [], receipts: [] }
  let sessions = withStatus(found, now)
  if (sessions.some((s) => now.decisions.some((d) => d.sessionId === s.sessionId))) {
    // WHY: loaded only when a decision names a listed Session, so other listings read no record.
    const { decides, openDecisions, waitingFor, within } = await import('./session-attention.ts')
    const left = await within(deadlineAtMs - Date.now(), openDecisions(found, now.decisions))
    if (!left)
      problems.push(
        `could not check within ${deadlineMs / 1000} s whether you answered some sessions; they still show as needing you; run \`sideby sessions\` again`,
      )
    sessions = found.flatMap((s) => {
      const decisions = left ? left(s) : now.decisions.filter(decides(s))
      return withStatus([s], { ...now, decisions }).map((x) => {
        const w = x.reason === 'pending-decision' ? waitingFor(decisions) : undefined
        return w ? { ...x, waitingFor: w } : x
      })
    })
  }
  // One unreadable process is met by every Account of its Family: say it once.
  return {
    sessions: sortSessions(sessions),
    problems: [...new Set(problems)],
    ...(partial ? { partial: true } : {}),
    read,
    unread: readable.map((a) => a.ref).filter((ref) => !read.includes(ref)),
  }
}

/** ADR-0133: the same list, and keeps which Sessions run and when the others were closed. */
export async function listAndRecordSessions(
  rt: Runtime,
  opts: Parameters<typeof listLiveSessions>[1] = {},
  chats?: ReadonlySet<string>,
): Promise<LiveSessionsResult> {
  const startedAt = Date.now()
  const listed = { ...(await listLiveSessions(rt, opts)), startedAt, ...(chats ? { chats } : {}) }
  await recordListing(rt.paths.stateDir, listed, startedAt, chats)
  return listed
}

/** The text a copy button copies: the Session Reference (default), the bare id, or the resume command. */
export function sessionCopyText(s: LiveSession, as: SessionCopyAs): string {
  if (as === 'id') return s.sessionId
  if (as === 'resume') return s.resumeCommand
  return referenceText(s)
}
