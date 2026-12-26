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
const MAX_LIST_READS = 4
// WHY: someone who clicks skill after skill takes the keyboard back during each try; the draft is checked every time.
const MAX_TYPE_TRIES = 3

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
 * ADR-0142: whether the entry that Tab would take in the list under the Chat's input is `call`; undefined while no
 * entry is there. Only that list counts: a tab or a row elsewhere in the window can be marked as chosen too.
 */
export function listedCall(state, call) {
  const lines = String(state?.snapshot?.treeText ?? '').split('\n')
  const depth = (l) => l.length - l.trimStart().length
  const input = lines.findIndex((l) => /^\s*\d+ text entry area\b/.test(l))
  if (input < 0) return undefined
  const after = lines.slice(input + 1)
  const box = after.findIndex((l) => /^\s*\d+ list box\s*$/.test(l) && depth(l) <= depth(lines[input]))
  if (box < 0) return undefined
  const rest = after.slice(box + 1)
  const end = rest.findIndex((l) => depth(l) <= depth(after[box]))
  const at = rest
    .slice(0, end < 0 ? rest.length : end)
    // WHY: a description may name another skill, so only the first word of the entry counts.
    .flatMap((l) => /\(selected\) (\S+)/.exec(l)?.[1] ?? [])
  return at.length ? at.includes(call) : undefined
}

/** ADR-0142: what a click needs to know of the window, which the panel asks for while the mouse is still on its way. */
export async function lookAhead({ ask, pid }) {
  const app = { app: `pid:${pid}`, noScreenshot: true }
  const [state, all] = await Promise.all([
    ask('computer.getAppState', app),
    ask('computer.listWindows', { app: app.app }),
  ])
  return all?.windows?.length === 1 ? chatInput(state) : null
}

/**
 * ADR-0140, ADR-0142: puts `call` where the caret of the Chat `front` is and takes it from the list Orca opens, so it is
 * a skill there and not only text; never with Enter, and again (three times at most) only when the keys before are known to be lost. `ask` is
 * `askOrca`, `look` says what is in front now, `on` whether the switch still is, `ahead` is an earlier `lookAhead`,
 * `tail` is the input's text as the last fill left it (which ends in a space the window does not show) and `keep` takes the next one, `clicks` counts the clicks in the panel, `tick` changes a word there. The answer is the word for the row: null once
 * the call is seen there, `chat` when nothing was typed and the keyboard is still in the panel, `paste` when the Chat
 * has it.
 */
export async function fillChat({ ask, look, on, pid, front, call, ahead, tail, keep, clicks, tick }) {
  const app = { app: `pid:${pid}`, noScreenshot: true }
  const here = async () => {
    const now = await look()
    // WHY: asked last, so nothing is waited for between this answer and the next step.
    return now.kind === 'chat' && now.session === front.session && (await on())
  }
  const read = () => ask('computer.getAppState', app)
  // WHY: Orca's helper answers a step with the window after it, and reading it again takes 100 ms.
  const after = async (did) => (did?.snapshot?.treeText ? did : read())
  // WHY: the numbers of a window's parts change with it, so each click needs a fresh look; the helper refuses a number
  // whose part is gone. A Chat in a second window is not the one `session.tabs.list` names.
  const find = async (seen) => {
    const input = seen ?? ((await on()) ? await lookAhead({ ask, pid }) : null)
    return input && (await here()) ? input : null
  }
  /** The Chat's input with the keyboard in it, as it is then; a word when there is none. */
  const enter = async (seen) => {
    const input = await find(seen)
    if (!input) return 'chat'
    tick()
    const did = await ask('computer.click', { ...app, elementIndex: input.index })
    if (!did) return seen ? enter() : 'chat'
    if (!(await here())) return 'paste'
    const now = chatInput(await after(did))
    // WHY: a place read ahead may belong to an input that is gone; the one there now must be the one clicked.
    if (seen && now?.index !== input.index) return enter()
    return now ?? 'paste'
  }
  const times = (text) => text.split(call).length
  // WHY: the space after the call is there only once the list is gone; a wrong tail would glue the next call on.
  const kept = (state) => keep?.(listedCall(state, call) === undefined ? chatInput(state)?.text : undefined)
  if (!front.session) return 'chat'
  for (let first = null, rounds = 0; ; rounds++) {
    const again = first !== null
    let input
    let seen = -1
    // WHY: a click on the next skill takes the keyboard back to the panel, and the text would be lost there.
    for (let tries = 0; seen !== clicks(); tries++) {
      if (tries === MAX_FOCUS_TRIES) return 'chat'
      seen = clicks()
      input = await enter(tries || again ? null : ahead)
      if (typeof input === 'string') return input
    }
    // WHY: the first keys may have come late, even while the input got the keyboard back; then the call is there by now.
    if (again && input.text !== first.text) return 'no-answer'
    first = input
    let clear = false
    const did = await ask(
      'computer.typeText',
      { ...app, text: (input.draft && input.text !== tail ? ' ' : '') + call },
      (e) => {
        clear = e.clear
      },
    )
    const taken = seen !== clicks()
    if (!did) return clear ? 'paste' : 'no-answer'
    if (!(await here())) return 'no-answer'
    const state = await after(did)
    const now = chatInput(state)
    if (!now) return 'no-answer'
    if (times(now.text) > times(input.text)) return choose(state, seen)
    // WHY: the one case known to have typed nothing: such a click came during the keys, the draft is as it was, and the
    // call is nowhere in it, which it would be after replacing a selected one.
    if (rounds === MAX_TYPE_TRIES || !taken || now.text !== input.text || times(now.text) > 1)
      return 'no-answer'
  }

  /** ADR-0142: Tab takes the entry only where it is this skill; else the call stays as text, which works as well. */
  async function choose(state, held) {
    for (let tries = 0; tries < MAX_FOCUS_TRIES; tries++) {
      // WHY: a click on the next skill took the keyboard to the panel, where Tab would be lost.
      if (held !== clicks()) {
        held = clicks()
        if (typeof (await enter(null)) === 'string') return null
        state = await read()
        if (held !== clicks()) continue
      }
      let listed = listedCall(state, call)
      // WHY: Orca reads the skills of a Chat when its list opens for the first time.
      for (let waits = 0; listed === undefined && waits < MAX_LIST_READS; waits++) {
        state = await read()
        listed = listedCall(state, call)
      }
      if (!(await here())) return null
      if (held !== clicks()) continue
      // WHY: with another entry chosen, Enter would take that one; a space closes the list.
      if (!listed) {
        if (listed === undefined && call.startsWith('$')) return null
        kept(await ask('computer.typeText', { ...app, text: ' ' }))
        return null
      }
      const done = await ask('computer.pressKey', { ...app, key: 'Tab' })
      if (held === clicks()) {
        kept(done)
        return null
      }
      // WHY: a click during the key may have taken the key with it; an open list on this call says so.
      state = await read()
      if (listedCall(state, call) === undefined) return null
    }
    return null
  }
}
