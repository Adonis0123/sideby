// Keeps the Pending Summary (ADR-0125) true while nobody opens the Panel: a decision stops being urgent once the user
// types in its session, which no hook sees, so only working out every state again notices it. The background Panel
// does that once the summary is 5 minutes old (`SUMMARY_EVERY_MS`), looking every minute; a listing that wrote it
// in between starts the 5 minutes again. One round reads the decision files (memoized by file version) and, for the open ones, the times typed in
// their sessions' records (memoized the same way, ADR-0078); it writes one small file and nothing else. It stops with
// the process, and writes nothing for a user with no Pending Decision and no summary yet.

import type { Account } from '../types.ts'
import { pendingSummaryPath, readPendingSummary, summarize, writePendingSummary } from './pending-summary.ts'
import { pendingOverview } from './unattended-followup.ts'
import { canListPendingDecisions, listPendingDecisions } from './unattended-pending.ts'

export const SUMMARY_EVERY_MS = 5 * 60_000

export async function refreshPendingSummary(
  stateDir: string,
  accounts: readonly Account[],
  now: Date = new Date(),
): Promise<void> {
  const decisions = await listPendingDecisions(stateDir, { prune: false, now })
  if (!decisions.length && !(await readPendingSummary(stateDir))) return
  if (!decisions.length && !(await canListPendingDecisions(stateDir)))
    throw new Error('cannot list the Pending Decision folder; the last summary is kept')
  const o = await pendingOverview({ decisions, accounts, stateDir })
  await writePendingSummary(stateDir, summarize(o.rows, now))
}

/**
 * ADR-0125: refreshes the summary once it is `everyMs` old (first look after 10 seconds, then every minute). Returns
 * the stop function. A round still running is never started twice.
 */
export function watchPendingSummary(
  stateDir: string,
  accounts: () => Promise<readonly Account[]>,
  log: (line: string) => void,
  everyMs: number = SUMMARY_EVERY_MS,
): () => void {
  let running = false
  const look = () => {
    if (running) return
    running = true
    void (async () => {
      const sum = await readPendingSummary(stateDir)
      if (sum && Date.now() - Date.parse(sum.at) < everyMs) return
      await refreshPendingSummary(stateDir, await accounts())
    })()
      .catch((err: Error) =>
        log(
          `[${new Date().toISOString()}] pending summary (${pendingSummaryPath(stateDir)}): ${err.message}`,
        ),
      )
      .finally(() => {
        running = false
      })
  }
  const first = setTimeout(look, 10_000)
  first.unref()
  // WHY: look every minute and refresh once the summary is `everyMs` old, so a listing in between never doubles the wait.
  const timer = setInterval(look, Math.min(everyMs, 60_000))
  timer.unref()
  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
