// ADR-0139, spec §3.61: which tab the user has in front in Orca, asked at the click. Orca's public answers name it only
// by its last click and never say that a terminal is drawn as a Chat, so this asks through the client Orca's own CLI
// uses, kept open: a call takes a few ms and starts no program. The client keeps Orca's token to itself.
import { createRequire } from 'node:module'
import { join } from 'node:path'

const CLIENT = 'app.asar.unpacked/out/cli/runtime/client.js'
const ANSWER_MS = 2_000

const clients = new Map()
export async function askOrca(method, params, onError, env = null) {
  const key = env || ''
  try {
    let client = clients.get(key)
    if (!client) {
      const { RuntimeClient } = createRequire(import.meta.url)(join(process.resourcesPath, CLIENT))
      // WHY: the nulls keep it to the Orca this worker runs in (or its named WSL environment), ignoring ambient env vars.
      client = new RuntimeClient(undefined, ANSWER_MS, null, env || null)
      clients.set(key, client)
    }
    return (await client.call(method, params))?.result ?? null
  } catch (err) {
    // WHY: only this answer says that nothing was typed; any other failure may have typed it.
    onError?.({ clear: err?.data?.effectsApplied === false })
    return null
  }
}

/**
 * ADR-0139: what `session.tabs.list` says is in front. `terminal` only for the one pane that shows a terminal and that the public
 * API lists too (`terminals`); `chat` for an Orca Chat and for a terminal drawn as one, whose hidden input must not be
 * typed into; anything missing, changed or unclear is `other`, where nothing is typed.
 */
export function frontOf(snap, terminals) {
  const tabs = Array.isArray(snap?.tabs) ? snap.tabs.filter((t) => t && t.id === snap.activeTabId) : []
  const tab = tabs[0]
  if (tabs.length !== 1 || !tab.id || tab.type !== snap.activeTabType) return { kind: 'other' }
  if (tab.type === 'agent-session') return { kind: 'chat', agent: tab.agent }
  if (tab.type !== 'terminal') return { kind: 'other' }
  // WHY: a status that names no agent is one that has ended; no status at all leaves it to sideby's own listing.
  const agent = tab.agentStatus ? (tab.agentStatus.agentType ?? '') : undefined
  const state = tab.agentStatus?.state
  if (tab.viewMode === 'chat' || tab.parentLayout?.chatLeafId) return { kind: 'chat', agent }
  const shown = tab.parentLayout && tab.isActive === true && (tab.viewMode ?? 'terminal') === 'terminal'
  if (!shown || typeof tab.terminal !== 'string' || !terminals.includes(tab.terminal))
    return { kind: 'other' }
  return { kind: 'terminal', terminal: tab.terminal, agent, asks: state === 'waiting' || state === 'blocked' }
}
