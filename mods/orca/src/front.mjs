// ADR-0139, ADR-0140, spec §3.61: which tab the user has in front in Orca, asked at the click, and filling a Chat.
// Orca's public answers name it only by its last click and never say that a terminal is drawn as a Chat, so this asks through the client Orca's own CLI
// uses, kept open: a call takes a few ms and starts no program. The client keeps Orca's token to itself.
import { createRequire } from 'node:module'
import { join } from 'node:path'

const CLIENT = 'app.asar.unpacked/out/cli/runtime/client.js'
const ENV_STORE =
  'app.asar.unpacked/out/shared/remote-runtime/host-store/runtime-environment-store-execution.js'
const ANSWER_MS = 2_000
const MAX_FOCUS_TRIES = 4

// WHY: Orca runs plugins in Electron or in a runtime of its own (1.4.323), which names this folder only in its environment.
export const resourcesOf = ({ resourcesPath, env }) => resourcesPath || env.ORCA_APP_RESOURCES_PATH || ''

// WHY: Codex shows a skill, and lets Enter pick it, only while the cursor touches its `$name` (ADR-0139).
export const callText = (call) => (call.startsWith('$') ? call : `${call} `)

const clients = new Map()
let envStoreInlined = false
export async function askOrca(method, params, onError, env = null) {
  const key = env || ''
  try {
    let client = clients.get(key)
    if (!client) {
      const resources = resourcesOf(process)
      const req = createRequire(import.meta.url)
      if (env && !envStoreInlined && resources) {
        // WHY: Orca's Bun AOT plugin runtime lacks the external worker-thread entry, so mirror Orca's own CLI inline mode.
        try {
          req(join(resources, ENV_STORE)).useInlineEnvironmentStoreForCli?.()
          envStoreInlined = true
        } catch {}
      }
      const { RuntimeClient } = req(join(resources, CLIENT))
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
  if (tab.type === 'agent-session')
    return { kind: 'chat', agent: tab.agent, ...(tab.isActive === true ? { session: tab.sessionId } : {}) }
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

/**
 * ADR-0140: the one input a Chat shows, as Orca's helper lists it: `text` is the hint and then the draft, `draft`
 * whether there is one. A dialog hides the input and a split shows two: then null.
 */
export function chatInput(state) {
  const lines = String(state?.snapshot?.treeText ?? '').split('\n')
  const at = lines.flatMap((l, i) => (/^\s*\d+ text entry area\b/.test(l) ? [i] : []))
  if (at.length !== 1 || state.snapshot.truncation?.truncated) return null
  const depth = (l) => l.length - l.trimStart().length
  const [line, ...after] = lines.slice(at[0])
  const end = after.findIndex((l) => depth(l) <= depth(line))
  const inside = after.slice(0, end < 0 ? after.length : end)
  const text = line.replace(/^\s*\d+ text entry area(?: \([a-z ]+\))?\s*/, '').trimEnd()
  const only = inside.length === 1 ? inside[0].replace(/^\s*\d+ text\s*/, '').trimEnd() : ''
  return { index: Number.parseInt(line, 10), text, draft: text !== only }
}

/**
 * ADR-0140: puts `call` where the caret of the Chat `front` is, never with Enter, and once more only when the first is
 * known to be lost. `ask` is `askOrca`, `look` says what is in front now, `on` whether the switch still is, `before` is
 * the call filled there last, `clicks` counts the clicks in the panel, `tick` changes a word there. The answer is the
 * word for the row: null once the call is seen there, `chat` when nothing was typed and the keyboard is still in the
 * panel, `paste` when the Chat has it.
 */
export async function fillChat({ ask, look, on, pid, front, call, before, clicks, tick }) {
  const app = { app: `pid:${pid}`, noScreenshot: true }
  const here = async () => {
    const now = await look()
    // WHY: asked last, so nothing is waited for between this answer and the next step.
    return now.kind === 'chat' && now.session === front.session && (await on())
  }
  // WHY: the numbers of a window's parts change with it, so each click needs a fresh look. A Chat in a second window is
  // not the one `session.tabs.list` names.
  const find = async () => {
    if (!(await on())) return null
    const [state, all] = await Promise.all([
      ask('computer.getAppState', app),
      ask('computer.listWindows', { app: app.app }),
    ])
    const input = all?.windows?.length === 1 ? chatInput(state) : null
    return input && (await here()) ? input : null
  }
  const times = (text) => text.split(call).length
  if (!front.session) return 'chat'
  for (let first = null; ; ) {
    const again = first !== null
    let input
    let seen = -1
    // WHY: a click on the next skill takes the keyboard back to the panel, and the text would be lost there.
    for (let tries = 0; seen !== clicks(); tries++) {
      if (tries === MAX_FOCUS_TRIES) return 'chat'
      seen = clicks()
      input = await find()
      if (!input) return 'chat'
      tick()
      if (!(await ask('computer.click', { ...app, elementIndex: input.index }))) return 'chat'
      if (!(await here())) return 'paste'
    }
    // WHY: the first keys may have come late, even while the input got the keyboard back; then the call is there by now.
    if (again) {
      const still = chatInput(await ask('computer.getAppState', app))
      if (still?.text !== first.text || !(await here())) return 'no-answer'
    }
    first = input
    // WHY: the helper leaves out a space at the end of the draft; after sideby's own call there is one.
    const spaced = before && callText(before) !== before && input.text.endsWith(before)
    const gap = input.draft && !spaced ? ' ' : ''
    let clear = false
    const typed = await ask('computer.typeText', { ...app, text: gap + callText(call) }, (e) => {
      clear = e.clear
    })
    const taken = seen !== clicks()
    if (!typed) return clear ? 'paste' : 'no-answer'
    if (!(await here())) return 'no-answer'
    const now = chatInput(await ask('computer.getAppState', app))
    if (!now || !(await here())) return 'no-answer'
    if (times(now.text) > times(input.text)) return null
    // WHY: the one case known to have typed nothing: such a click came during the keys, the draft is as it was, and the
    // call is nowhere in it, which it would be after replacing a selected one.
    if (again || !taken || now.text !== input.text || times(now.text) > 1) return 'no-answer'
  }
}
