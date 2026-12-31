import type { LiveSessionStatus } from './live-sessions.ts'
import type { MessageReceipt } from './messages.ts'
import { listPendingDecisions, type PendingDecision } from './unattended-pending.ts'

export type NeedsYouReason = 'host-waits' | 'pending-decision' | 'message-to-approve' | 'message-to-paste'

export interface StatusSignals {
  host: LiveSessionStatus
  pendingDecisions: number
  /** Messages delivered to it that it shows only once the user approves them in its terminal (ADR-0045). */
  messagesToApprove: number
  messagesToPaste: number
}

export interface StatusRule {
  status: LiveSessionStatus
  reason?: NeedsYouReason
  when: (s: StatusSignals) => boolean
}

export const STATUS_RULES: readonly StatusRule[] = [
  { status: 'needs-you', reason: 'host-waits', when: (s) => s.host === 'needs-you' },
  { status: 'needs-you', reason: 'pending-decision', when: (s) => s.pendingDecisions > 0 },
  { status: 'needs-you', reason: 'message-to-approve', when: (s) => s.messagesToApprove > 0 },
  { status: 'needs-you', reason: 'message-to-paste', when: (s) => s.messagesToPaste > 0 },
  { status: 'busy', when: (s) => s.host === 'busy' },
  { status: 'idle', when: (s) => s.host === 'idle' },
  { status: 'unknown', when: () => true },
]

export function sessionStatus(s: StatusSignals): { status: LiveSessionStatus; reason?: NeedsYouReason } {
  const row = STATUS_RULES.find((r) => r.when(s))!
  return row.reason ? { status: row.status, reason: row.reason } : { status: row.status }
}

export interface StatusTarget {
  account: string
  family: string
  sessionId: string
  status: LiveSessionStatus
  transcript?: string
}

export interface SessionAttention {
  decisions: readonly PendingDecision[]
  receipts: readonly MessageReceipt[]
}

export function signalsOf(s: StatusTarget, kept: SessionAttention): StatusSignals {
  const pendingDecisions = kept.decisions.filter(
    (d) =>
      !d.doneAt &&
      d.sessionId === s.sessionId &&
      d.family === s.family &&
      (!d.account || d.account === s.account),
  ).length
  const mine = kept.receipts.filter((r) => r.toSessionId === s.sessionId && r.toAccount === s.account)
  return {
    host: s.status,
    pendingDecisions,
    messagesToApprove: mine.filter((r) => r.status === 'delivered' && r.needsApproval).length,
    // WHY: a paste is only seen in the Session's record; without one the row would never clear.
    messagesToPaste: s.transcript ? mine.filter((r) => r.status === 'paste-needed').length : 0,
  }
}

/**
 * Each Session with the status the table gives it; `reason` is set only on `needs-you`, and dropped otherwise.
 * `hostStatus` keeps the Host's own word where a record of sideby's changed it (ADR-0112).
 */
export function withStatus<
  T extends StatusTarget & { reason?: NeedsYouReason; hostStatus?: LiveSessionStatus },
>(sessions: readonly T[], kept: SessionAttention): T[] {
  return sessions.map((s) => {
    const { reason: _old, hostStatus: _host, ...rest } = s
    const host = s.hostStatus ?? s.status
    const r = sessionStatus(signalsOf({ ...s, status: host }, kept))
    return {
      ...rest,
      status: r.status,
      ...(r.reason ? { reason: r.reason } : {}),
      ...(r.status !== host ? { hostStatus: host } : {}),
    } as T
  })
}

export const MESSAGES_LOOKED_AT = 50

export async function readAttention(
  stateDir: string,
  messages: () => Promise<readonly MessageReceipt[]>,
  problems: string[],
): Promise<SessionAttention> {
  const [decisions, receipts] = await Promise.all([
    listPendingDecisions(stateDir, { prune: false }).catch((err: Error) => {
      problems.push(
        `could not read Pending Decisions (${(err as NodeJS.ErrnoException).code ?? err.message}); sessions waiting on one are not marked; run \`sideby unattended pending\` to see why`,
      )
      return [] as PendingDecision[]
    }),
    messages().catch((err: Error) => {
      problems.push(
        `could not read sent messages (${(err as NodeJS.ErrnoException).code ?? err.message}); sessions with a message to paste are not marked; run \`sideby messages\` to see why`,
      )
      return [] as MessageReceipt[]
    }),
  ])
  return { decisions, receipts }
}
