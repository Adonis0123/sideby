// ADR-0139, ADR-0160, spec §3.61: which tab the user has in front in Orca. It is asked at a click in the Skills tab or on
// Refresh, when the Skills tab or the Side chat tab opens, about every 2 seconds while the Skills tab shows, when the
// pointer comes into the panel or the window gets the focus while the Side chat tab shows, and when the workspace in
// front changes once the Skills tab has been opened. ADR-0172: while Running shows, also about once a second, when the
// pointer comes into the panel, after a jump and after each new list.
// Orca's plugin API does not name the tab in front, nor say that a terminal is drawn as a Chat. This asks for that one
// thing, `session.tabs.list`, through the client Orca's own CLI uses, kept open: a call takes a few ms and starts no
// program. The client keeps Orca's token to itself. It reads only, and no other method can be called from here.
import { createRequire } from 'node:module'
import { join } from 'node:path'

const CLIENT = 'app.asar.unpacked/out/cli/runtime/client.js'
const ANSWER_MS = 2_000

// WHY: Orca runs plugins in Electron or in a runtime of its own (1.4.323), which names this folder only in its environment.
export const resourcesOf = ({ resourcesPath, env }) => resourcesPath || env.ORCA_APP_RESOURCES_PATH || ''

/**
 * The one form of a call on the clipboard (ADR-0178). WHY: Orca opens its list, with the skill chosen, only while the
 * cursor touches the name, so white space after it breaks every paste into a Chat. A space in front would stop Claude
 * Code from running a `/` call that starts the message; Codex needs one to keep `$name` off the word before it.
 */
export const callText = (call) => (call.startsWith('$') ? ` ${call}` : call)

let client = null
/** The tabs of one workspace on this computer's Orca, or null when it gives no answer. */
export async function readTabs(worktree) {
  try {
    if (!client) {
      const { RuntimeClient } = createRequire(import.meta.url)(join(resourcesOf(process), CLIENT))
      // WHY: the nulls keep it to the Orca this worker runs in, ignoring ambient env vars.
      client = new RuntimeClient(undefined, ANSWER_MS, null, null)
    }
    return (await client.call('session.tabs.list', { worktree }))?.result ?? null
  } catch {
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
  if (tab.type === 'agent-session') {
    const pane = tab.terminal ?? tab.paneKey
    return {
      kind: 'chat',
      agent: tab.agent,
      ...(tab.isActive === true ? { session: tab.sessionId } : {}),
      ...(tab.isActive === true && typeof pane === 'string' ? { pane } : {}),
    }
  }
  if (tab.type !== 'terminal') return { kind: 'other' }
  // WHY: a status that names no agent is one that has ended; no status at all leaves it to sideby's own listing.
  const agent = tab.agentStatus ? (tab.agentStatus.agentType ?? '') : undefined
  const state = tab.agentStatus?.state
  // WHY: Orca keeps naming the Host's own session here after its program has ended, also once `agentType` is gone.
  const own = tab.agentStatus?.providerSession?.id
  const last = typeof own === 'string' && own ? { last: own } : {}
  // WHY: `pane` says whose Chat this is; nothing is typed there.
  if (tab.viewMode === 'chat' || tab.parentLayout?.chatLeafId)
    return {
      kind: 'chat',
      agent,
      inTerminal: true,
      ...(tab.isActive === true && typeof tab.terminal === 'string' ? { pane: tab.terminal, ...last } : {}),
    }
  const shown = tab.parentLayout && tab.isActive === true && (tab.viewMode ?? 'terminal') === 'terminal'
  if (!shown || typeof tab.terminal !== 'string' || !terminals.includes(tab.terminal))
    return { kind: 'other' }
  const asks = state === 'waiting' || state === 'blocked'
  const codexRun = tab.launchAgent === 'codex' && typeof tab.incarnationId === 'string' && tab.incarnationId
  return { kind: 'terminal', terminal: tab.terminal, agent, asks, ...last, ...(codexRun ? { codexRun } : {}) }
}
