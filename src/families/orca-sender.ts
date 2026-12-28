// The Orca sender of a `sideby send` (ADR-0088, ADR-0103): Orca delivers only with a real sender identity, and without
// one it borrows an unrelated terminal, so a delivery through Orca runs only when the caller is a Chat or terminal Orca
// still lists. Panel sends, plain terminals and contradicting sender signals get a paste instead.
import {
  normalizeOrcaSessionId,
  ORCA_AGENT_SESSION_VAR,
  ORCA_SESSION_PREFIX,
  ORCA_STRUCTURED_VAR,
  orcaAgents,
} from '../core/orca-chat.ts'
import { ORCA_HANDLE_VAR, orcaHandles, systemOrca } from '../panel/orca.ts'
import { isCodexDaemon } from './codex/live-sessions.ts'
import type { DeliveryRequest } from './messaging.ts'

/**
 * WHY: ADR-0127. A shared Codex daemon runs the tools of every TUI attached to it with the environment of the TUI that
 * started it, so `ORCA_TERMINAL_HANDLE` under it may name another TUI's terminal.
 */
async function underCodexDaemon(req: DeliveryRequest): Promise<boolean> {
  const procs = await req.procs.list().catch(() => [])
  const byPid = new Map(procs.map((p) => [p.pid, p]))
  const seen = new Set<number>()
  let cur = byPid.get(req.deps.selfPid ?? process.pid)?.ppid
  while (cur !== undefined && cur > 1 && !seen.has(cur)) {
    seen.add(cur)
    const p = byPid.get(cur)
    if (p && isCodexDaemon(p.command)) return true
    if (cur === req.from?.pid) return false
    cur = p?.ppid
  }
  return false
}

export type OrcaSender = { from: string } | { from?: undefined; note: string }

/** `tab` names where the user pastes instead: `its chat tab` for an Orca Chat, `its terminal tab` for a terminal. */
export async function verifyOrcaSender(req: DeliveryRequest, tab: string): Promise<OrcaSender> {
  if (req.fromUser) {
    return { note: `Messages sent from the Panel cannot go through Orca yet; paste the line into ${tab}` }
  }
  if (req.senderConflict) {
    return { note: `sideby could not verify which session sent this message; paste the line into ${tab}` }
  }
  const { rt, deps } = req
  if (await underCodexDaemon(req)) {
    const codexThread = rt.env.CODEX_THREAD_ID?.trim()
    if (codexThread && req.from?.sessionId === codexThread && req.from.pid !== undefined) {
      // WHY: ADR-0128. A Codex sender under the daemon is known by its thread, so its Orca terminal is the one its own
      // TUI runs in, not whatever the shared daemon inherited.
      const own = (await req.procs.envVar(req.from.pid, ORCA_HANDLE_VAR).catch(() => undefined))?.trim()
      const live = own
        ? deps.orcaHandles
          ? await deps.orcaHandles().catch(() => new Set<string>())
          : await orcaHandles(systemOrca(rt.env))
        : new Set<string>()
      if (own && live.has(own)) return { from: own }
    }
    return {
      note: `sideby cannot tell which Codex session this message comes from; paste the line into ${tab}`,
    }
  }
  const callerAgentId = normalizeOrcaSessionId(rt.env[ORCA_AGENT_SESSION_VAR])
  if (callerAgentId) {
    // WHY: ADR-0130. The agy reader checked its id with Orca; a Claude Code one is only what its process was started with.
    if (req.from?.family === 'agy' && !req.from.guessed && req.from.orcaSessionId === callerAgentId) {
      return { from: `${ORCA_SESSION_PREFIX}${callerAgentId}` }
    }
    const agents = await orcaAgents(rt.env, {
      ...(deps.orcaAgents ? { run: deps.orcaAgents } : {}),
      bypassCache: true,
    })
    if (agents?.has(callerAgentId)) return { from: `${ORCA_SESSION_PREFIX}${callerAgentId}` }
    return { note: `sideby could not verify this Orca Chat sender; paste the line into ${tab}` }
  }
  const callerTerminal = rt.env[ORCA_HANDLE_VAR]?.trim()
  if (callerTerminal && rt.env[ORCA_STRUCTURED_VAR] !== '1') {
    const handles = deps.orcaHandles
      ? await deps.orcaHandles().catch(() => new Set<string>())
      : await orcaHandles(systemOrca(rt.env))
    if (handles.has(callerTerminal)) return { from: callerTerminal }
    return { note: `sideby could not verify this Orca terminal sender; paste the line into ${tab}` }
  }
  return {
    note: `Delivery through Orca needs sideby send to run inside a verified Orca terminal or Chat; paste the line into ${tab}`,
  }
}
