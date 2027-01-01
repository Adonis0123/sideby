// ADR-0088: generic Orca trusted-worker for sideby Live Sessions. Runs `sideby sessions --json`
// without a shell, enriches workspace membership, Orca Chat titles, and sleeping local Orca Chats
// using read-only host/CLI APIs, updates the status bar, opens the sidebar panel on click, and
// forwards only minimal display/copy fields (never `orcaSessionId`, `pid`, or `transcript`).
import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { access, constants as fsConstants, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { newSkills, nextUp, runningCount, turnKey } from '../panel/shared.js'
import { callText, frontOf, readTabs } from './front.mjs'

const STATUS_BAR_ID = 'current-session'
const CHAT_TARGET_BAR_ID = 'chat-target'
const MAX_CHAT_BATCH = 100
const FOLDER_KEY = 'local.sideby-sessions'
const COPY_KEY = /^[a-z0-9][a-z0-9._-]*\.sideby-sessions$/
const { key: PLUGIN_KEY, root: PLUGINS_ROOT } = installedAs(import.meta.url)
const MAX_PREFS_BYTES = 64 * 1024
const PANEL_ID = 'sessions'
const COMMAND_TIMEOUT_MS = 12_000
const ORCA_LIST_TIMEOUT_MS = 4_500
const CLIPBOARD_TIMEOUT_MS = process.platform === 'win32' ? 5_000 : 3_000
const OPEN_PANEL_TIMEOUT_MS = 4_000
const OPEN_SESSION_TIMEOUT_MS = 6_000
const HISTORY_LIMIT = 40
const MAX_HISTORY_TARGETS = 10_000
const BRIDGE_MAX_RESTARTS = 3
// WHY: `sideby history --json` answers only after a cold History Index is built, which can take about a minute.
const HISTORY_SEARCH_TIMEOUT_MS = 120_000
const RESUME_GUARD_MS = 120_000
const HISTORY_RESUME_TIMEOUT_MS = 30_000
// ADR-0113: Orca's error codes when the tab or worktree a jump names is gone (Orca 1.4.290, 2026-12-05).
const GONE_CODES = new Set(['terminal_handle_stale', 'terminal_not_found', 'selector_not_found'])
const DEFAULT_POLL_MS = 30_000
const DEFAULT_EVENT_DEBOUNCE_MS = 3_000
const DEFAULT_EVENT_MIN_GAP_MS = 15_000
// WHY: exceed DEFAULT_POLL_MS so steady-state 30s background polls reuse cached Orca CLI/Chat metadata instead of spawning every tick (ADR-0088, ADR-0096).
const DEFAULT_CLI_AGENTS_CACHE_MS = 60_000
const DEFAULT_ORCA_CHATS_CACHE_MS = 60_000
const DEFAULT_SESSIONS_REUSE_MS = 15_000
// WHY: a turn that ended or stopped to ask is what the user waits to hear about, so it skips the long gap that
// batches the many `working` events of a running turn (ADR-0130).
const DEFAULT_ALERT_DEBOUNCE_MS = 700
const DEFAULT_ALERT_MIN_GAP_MS = 3_000
const MAX_TRANSCRIPT_CACHE = 256
const MAX_SEEN_CHAT_ORDER = 512
const MAX_POLL_BACKOFF_STEPS = 4
const FRESH_SNAPSHOT_MS = 2_500
const MAX_NOBODY_TABS = 50
const MAX_LABEL_LEN = 64
const VALID_STATUSES = new Set(['needs-you', 'busy', 'idle', 'sleeping', 'unknown'])
const VALID_QUOTA_STATES = new Set(['ok', 'low', 'limited', 'signed-out', 'disabled', 'unknown'])
const OPEN_PICKER_TTL_MS = 5_000
const GENERIC_ORCA_TITLE = /^antigravity\s+chat$/i
const ORCA_SESSION_PREFIX = 'orca_session_id:'

const NO_SIDEBY_MSG =
  'sideby is not installed. Run `npm install -g sideby` in a terminal, then press Refresh in the sideby Sessions panel.'
const TIMEOUT_MSG = 'sideby sessions timed out. Check `sideby sessions` in a terminal, then press Refresh.'
const BAD_OUTPUT_MSG = 'sideby did not return a valid session list. Check `sideby sessions` in a terminal.'

const NO_PANEL_MSG =
  'Orca shows the sideby Sessions panel only beside a workspace. Open a workspace, then try again.'
const PANEL_FAILED_MSG = 'Could not open the sideby Sessions panel.'
const BAR_SAYS_MS = 5_000
// WHY: Orca refuses a `statusBar.update` whose text or tooltip is longer (host API 1.10), and the item then keeps
// what it showed before.
const BAR_TEXT_MAX = 64
const BAR_TIP_MAX = 256
// WHY: the Chat item shows what `orca-plugin.json` gives it until the worker writes it, which it never does without
// an Antigravity account, and Orca has no call that puts that back after the item said something else. A test keeps
// this the same as the manifest.
const CHAT_BAR_OWN = {
  text: 'New Chat: Auto',
  icon: 'agent',
  tone: 'neutral',
  tooltip: 'Default agy account for new Antigravity Chats — click to choose in sideby Sessions',
}
const NO_FRONT_MSG = 'Orca did not say which workspace is in front; try again.'
const NO_WORKSPACE_MSG = 'Open a workspace in Orca first, then try again.'
const NOT_LISTED_MSG = 'Orca has no workspace open for this folder; open it in Orca first, then try again.'
const OTHER_FRONT_MSG =
  'Orca has another workspace in front than the one asked for; open it there, then try again.'
const OLD_FOR_WSL_MSG =
  'This sideby is too old to start a Chat in a workspace that runs inside WSL. Update sideby, restart Orca, then try again.'
const ELSEWHERE_MSG =
  'This workspace is on another machine or WSL distribution than sideby; open one that is on the same one.'

const WSL_UNC_RE = /^\\\\wsl(?:\.localhost|\$)\\([^\\]+)\\(.*)$/i
const WIN_DRIVE_RE = /^[a-zA-Z]:[\\/]/

export function parseWslUnc(p) {
  if (typeof p !== 'string') return null
  const m = WSL_UNC_RE.exec(p.trim())
  if (!m) return null
  const rest = m[2].replace(/\\+/g, '/').replace(/^\/+/, '')
  return { distro: m[1], linuxPath: `/${rest}` }
}

export function normalizePath(p) {
  if (typeof p !== 'string') return ''
  let trimmed = p.trim()
  if (!trimmed) return ''
  const unc = parseWslUnc(trimmed)
  if (unc)
    trimmed = runsInWindows() ? `//wsl.localhost/${unc.distro.toLowerCase()}${unc.linuxPath}` : unc.linuxPath
  else if (WIN_DRIVE_RE.test(trimmed)) trimmed = trimmed.replace(/\\+/g, '/')
  return trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed
}

function isInWorkspacePath(cwd, workspacePath) {
  const c = normalizePath(cwd)
  const w = normalizePath(workspacePath)
  if (!c || !w) return false
  if (WIN_DRIVE_RE.test(c) && WIN_DRIVE_RE.test(w)) {
    const cl = c.toLowerCase()
    const wl = w.toLowerCase()
    return cl === wl || cl.startsWith(`${wl}/`)
  }
  return c === w || c.startsWith(`${w}/`)
}

function stripOrcaPrefix(id) {
  if (typeof id !== 'string') return ''
  return id.startsWith(ORCA_SESSION_PREFIX) ? id.slice(ORCA_SESSION_PREFIX.length) : id
}

// WHY: with config accountTitle sideby names the tab `[<account> · <title> · <id>]`; the row already shows the account,
// so only the middle is the title (ADR-0113). Verify the leading account token and trailing short session id so nested
// bracketed titles (`[cc002 · [WIP] Fix · 61230c3d]`) unwrap cleanly while unrelated bracketed titles (`[WIP] a · b`,
// `[BUG-123]`, `[Stage · rollout]`, `[agy002] Sleep chat`) stay intact.
const SIDEBY_BARE_ACCOUNT = /^(?:(?:claude|codex|grok|agy|pi):[a-z0-9][a-z0-9._-]*|[a-z]{2,}\d+[a-z0-9]*)$/
const HEX_SHORT_ID = /^[0-9a-f]{8}$/i

function isSidebyAccount(part, accountHints) {
  if (Array.isArray(accountHints) && accountHints.length > 0) return accountHints.includes(part)
  return SIDEBY_BARE_ACCOUNT.test(part)
}

function isMatchingShortId(part, shortId) {
  return shortId ? part === shortId : HEX_SHORT_ID.test(part)
}

function isShortIdPrefix(part, shortId) {
  return shortId ? part === '' || shortId.startsWith(part) : /^[0-9a-f]{4,8}$/i.test(part)
}

function cleanTitle(raw, accountHints, shortId) {
  if (typeof raw !== 'string') return ''
  let s = raw.replace(/\s+/g, ' ').trim()
  const closed = /^\[(.+)\](?:…)?$/.exec(s)
  const truncated = !closed ? /^\[(.+)…$/.exec(s) : null
  const inner = closed?.[1] ?? truncated?.[1]
  if (inner !== undefined) {
    const parts = inner.split(' · ')
    if (parts.length >= 3 && isSidebyAccount(parts[0], accountHints)) {
      const tail = parts[parts.length - 1]
      if (isMatchingShortId(tail, shortId) || (truncated && isShortIdPrefix(tail, shortId))) {
        s = parts.slice(1, -1).join(' · ').trim()
      } else if (truncated) {
        s = parts.slice(1).join(' · ').replace(/…$/, '').trim()
      }
    } else if (parts.length === 2 && isSidebyAccount(parts[0], accountHints)) {
      if (!truncated && isMatchingShortId(parts[1], shortId)) s = ''
      else s = parts[1].replace(/…$/, '').trim()
    } else if (parts.length === 1 && isSidebyAccount(parts[0], accountHints)) {
      s = ''
    }
  }
  if (!s || GENERIC_ORCA_TITLE.test(s)) return ''
  return s
}

function extractShortId(sessionId) {
  const bare = stripOrcaPrefix(sessionId)
  return bare.length > 0 ? bare.slice(0, 8) : ''
}

function parseAccountFromLabel(label) {
  if (typeof label !== 'string') return ''
  const parts = label.split(' · ')
  return parts.length >= 2 ? parts[0].trim() : ''
}

function parseTitleFromLabel(label) {
  if (typeof label !== 'string') return ''
  const parts = label.split(' · ')
  if (parts.length >= 3) return parts.slice(1, -1).join(' · ').trim()
  return parts.length === 2 ? '' : label.trim()
}

function cwdFromWorktreeId(worktreeId, distro = activeWslDistro) {
  if (typeof worktreeId !== 'string' || !isHere(null, worktreeId, distro)) return ''
  const sep = worktreeId.indexOf('::')
  if (sep < 0) return ''
  const candidate = worktreeId.slice(sep + 2).trim()
  if (candidate.startsWith('/')) return candidate
  const unc = parseWslUnc(candidate)
  if (unc) return runsInWindows() ? candidate : unc.linuxPath
  if (WIN_DRIVE_RE.test(candidate)) return candidate
  return ''
}

export function parsePaneKey(paneKey) {
  if (typeof paneKey !== 'string') return null
  const i = paneKey.lastIndexOf(':')
  if (i <= 0 || i === paneKey.length - 1) return null
  const tabId = paneKey.slice(0, i).trim()
  const leafId = paneKey.slice(i + 1).trim()
  return tabId && leafId ? { tabId, leafId } : null
}

function revealTargetFor(agent) {
  if (typeof agent?.worktreeId !== 'string' || !agent.worktreeId) return null
  return { worktreeId: agent.worktreeId, ...parsePaneKey(agent.paneKey) }
}

function findMatchedAgentTitle(raw, agents) {
  if (!Array.isArray(agents) || !agents.length) return ''
  const sid = typeof raw?.sessionId === 'string' ? raw.sessionId : ''
  const oid = stripOrcaPrefix(raw?.orcaSessionId)
  if (!sid && !oid) return ''
  const matched = agents.filter((a) => {
    const aid = stripOrcaPrefix(a?.sessionId)
    return aid.length > 0 && (aid === sid || (oid.length > 0 && aid === oid))
  })
  if (matched.length !== 1) return ''
  return typeof matched[0]?.title === 'string' ? matched[0].title : ''
}

function sleepingAgentLabel(agentName) {
  if (agentName === 'antigravity') return 'agy'
  if (typeof agentName === 'string' && agentName.trim()) return agentName.trim()
  return 'orca'
}

function normalizeFamily(raw, accountHint = '') {
  const f = String(raw ?? '')
    .trim()
    .toLowerCase()
  if (f === 'agy' || f === 'antigravity' || f.includes('antigravity')) return 'agy'
  if (f === 'claude' || f.includes('claude')) return 'claude'
  if (f === 'codex' || f.includes('codex') || f === 'openai') return 'codex'
  if (f === 'grok' || f.includes('grok')) return 'grok'
  if (f === 'pi' || f.startsWith('pi-')) return 'pi'
  const a = String(accountHint ?? '')
    .trim()
    .toLowerCase()
  if (/^(?:claude:|cc\d)/.test(a)) return 'claude'
  if (/^(?:codex:|codex\d)/.test(a)) return 'codex'
  if (/^(?:agy:|agy\d)/.test(a)) return 'agy'
  if (/^(?:grok:|grok\d)/.test(a)) return 'grok'
  if (/^pi:/.test(a)) return 'pi'
  return ''
}

function isBareDirTitle(title, cwd, workspaceName, shortId) {
  const t = typeof title === 'string' ? title.trim() : ''
  if (!t) return true
  if (shortId && t === shortId) return true
  if (t.startsWith('~/') || t.startsWith('/')) return true
  const normCwd = normalizePath(cwd)
  if (normCwd && t.toLowerCase() === basename(normCwd).toLowerCase()) return true
  if (typeof workspaceName === 'string' && workspaceName.trim()) {
    if (t.toLowerCase() === workspaceName.trim().toLowerCase()) return true
  }
  return false
}

const seenKey = (ref, sessionId) => `${ref} ${sessionId}`

// ADR-0130: read marks of a chat are kept under its Orca id too, so a reply read while its program ran stays read
// once Orca puts the chat to sleep.
const ORCA_CHATS = 'orca'
const BOTS_CACHE_MS = 60_000
const BOTS_RETRY_MS = 15_000
const MAX_RAN_HERE = 500
const MAX_VISITED = 200
const MAX_NEXT_TRIES = 5
const NAMES_ACCOUNT = /^[\w-]+:[^\s:]+: /
// WHY: these hide no session, or name the Accounts they may hide.
const ABOUT_STATUS =
  /Pending Decisions|sent messages|you answered|waiting on a decision|may run sessions that/
const GROUP_CHAT = /^bot-group-/
const marksOf = (seen, at) => [
  ...(seen.account ? [{ account: seen.account, sessionId: seen.sessionId, at }] : []),
  // WHY: ADR-0159: once the chat sleeps, Orca's time of that turn is all there is to compare with.
  ...(seen.chat
    ? [{ account: ORCA_CHATS, sessionId: seen.chat, at: (at === seen.at && seen.turnAt) || at }]
    : []),
]

/** ADR-0130: the bot chat a row opens: `orca bot chats open` takes the chat's id and its bot's name (Orca 1.4.318). */
function botChatTarget(agent, chat, bots) {
  const bot = typeof agent?.workspace === 'string' ? agent.workspace.trim() : ''
  if (!String(agent?.worktreeId ?? '').startsWith('folder:') || !chat || !bots.has(bot)) return null
  if (chat.startsWith('-') || bot.startsWith('-')) return null
  if (GROUP_CHAT.test(chat)) return { kind: 'workspace', path: '', isFolder: true, group: true }
  return { kind: 'chat', chat, bot }
}
/** ADR-0159: the words tell, and Orca's time of the turn where both have it: a bot can say the same again. */
export function sameReply(before, now) {
  if (!before?.text || before.text !== now?.text) return false
  const [a, b] = [Date.parse(before.turnAt ?? before.at), Date.parse(now.turnAt ?? '')]
  return !(b > a + 2_000)
}

const panelKind = (target) => (target?.kind === 'chat' ? 'tab' : target?.kind)

function openFailure(target, res) {
  if (target.group)
    return {
      ok: false,
      code: 'group',
      error: 'This bot spoke in a group chat. Open the group from the Orca sidebar.',
    }
  if (target.isFolder || res?.folderUnsupported)
    return { ok: false, code: 'folder', error: 'Orca opens this folder only from its own sidebar.' }
  if (target.kind === 'chat')
    return {
      ok: false,
      code: 'chat',
      error: 'Orca could not open this bot chat. Open it from the Orca sidebar.',
    }
  return null
}
const NEEDS_REASONS = new Set(['host-waits', 'pending-decision', 'message-to-approve', 'message-to-paste'])
const shortText = (v) => (typeof v === 'string' ? v.slice(0, 400) : '')
const isoText = (v) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : '')

/** ADR-0130: what a session asks or last said. An older sideby sends none of it, and the row shows without it. */
function attentionFields(raw, status) {
  const out = {}
  if (status === 'needs-you' && NEEDS_REASONS.has(raw?.reason)) out.reason = raw.reason
  const w = raw?.waitingFor
  // WHY: a dialog has no time of its own; Next puts the newest one first.
  if (status === 'needs-you' && !w && isoText(raw?.updatedAt)) out.updatedAt = raw.updatedAt
  if (status === 'needs-you' && shortText(w?.text)) {
    out.waitingFor = {
      text: shortText(w.text),
      kind: shortText(w.kind),
      ...(isoText(w.at) ? { at: w.at } : {}),
      ...(typeof w.urgent === 'string' ? { urgent: true } : {}),
      ...(Number.isInteger(w.more) && w.more > 0 ? { more: w.more } : {}),
    }
  }
  const r = raw?.lastReply
  if (shortText(r?.text)) {
    out.lastReply = { text: shortText(r.text), ...(isoText(r.at) ? { at: r.at } : {}) }
    if (typeof raw.unread === 'boolean' && out.lastReply.at) out.unread = raw.unread
  }
  return out
}

// WHY: strict field allowlist so internal ids (including orcaSessionId), pids, transcripts, and
// account metadata never cross from the worker to the UI panel (ADR-0088).
export function toPanelSession(raw, opts = {}) {
  const isCurrent = typeof opts === 'boolean' ? opts : Boolean(opts?.isCurrent)
  const inWorkspace = typeof opts === 'object' ? Boolean(opts?.inWorkspace) : false
  const status = typeof raw?.status === 'string' && VALID_STATUSES.has(raw.status) ? raw.status : 'unknown'
  const sessionId = typeof raw?.sessionId === 'string' ? raw.sessionId : ''
  const shortId = extractShortId(sessionId)
  const rawLabel = typeof raw?.label === 'string' ? raw.label : ''
  const account =
    (typeof raw?.accountLabel === 'string' && raw.accountLabel.trim()) ||
    (typeof raw?.account === 'string' && raw.account.trim()) ||
    parseAccountFromLabel(rawLabel)
  const family = normalizeFamily(raw?.family, raw?.account || account)
  const accountHints = [account, raw?.accountLabel, raw?.account].filter(Boolean)
  const agentTitle = typeof opts === 'object' ? cleanTitle(opts?.agentTitle, accountHints, shortId) : ''
  const rawTitle = (typeof raw?.title === 'string' && raw.title.trim()) || parseTitleFromLabel(rawLabel)
  const handedOver = Array.isArray(raw?.handedOverFrom) && raw.handedOverFrom.length > 0
  const wsName = typeof opts === 'object' ? opts?.workspaceName : ''
  // WHY: prefer a real conversation title over a bare worktree/folder tab title so list and reader stay consistent (ADR-0129).
  const preferRaw =
    handedOver ||
    (Boolean(rawTitle) &&
      !isBareDirTitle(rawTitle, raw?.cwd, wsName, shortId) &&
      isBareDirTitle(agentTitle, raw?.cwd, wsName, shortId))
  const title = (preferRaw ? rawTitle || agentTitle : agentTitle || rawTitle) || shortId
  const usedAgentTitle = Boolean(agentTitle && (!preferRaw || !rawTitle))
  const label =
    usedAgentTitle && account && shortId
      ? `${account} · ${agentTitle} · ${shortId}`
      : rawLabel || (account && shortId ? `${account} · ${title} · ${shortId}` : title)

  const accountBadge =
    typeof opts === 'object' && typeof opts?.accountBadge === 'string' ? opts.accountBadge : ''
  const bindingState =
    typeof opts === 'object' && typeof opts?.bindingState === 'string' ? opts.bindingState : ''
  const canTag = typeof opts === 'object' ? Boolean(opts?.canTag) : false
  const tagKey = typeof opts === 'object' && typeof opts?.tagKey === 'string' ? opts.tagKey : ''
  const openKind =
    typeof opts === 'object' && (opts?.openKind === 'tab' || opts?.openKind === 'workspace')
      ? opts.openKind
      : ''

  return {
    label,
    account,
    ...(family ? { family } : {}),
    title,
    shortId,
    sessionId,
    // WHY: keep raw `reference` (which embeds local transcript paths) in worker `copyTargets` instead of the panel snapshot (ADR-0088).
    reference: '',
    status,
    ...(typeof raw?.cwd === 'string' && raw.cwd ? { cwd: raw.cwd } : {}),
    ...(typeof raw?.startedFrom === 'string' && raw.startedFrom ? { startedFrom: raw.startedFrom } : {}),
    guessed: Boolean(raw?.guessed),
    isCurrent,
    inWorkspace,
    ...(accountBadge ? { accountBadge } : {}),
    ...(bindingState ? { bindingState } : {}),
    ...(canTag ? { canTag: true } : {}),
    ...(tagKey ? { tagKey } : {}),
    ...(openKind ? { openKind } : {}),
    // ADR-0174: the newest earlier hops, so that the row can say where its task came from.
    ...(handedOver ? { handedOverFrom: raw.handedOverFrom.slice(-5) } : {}),
    ...attentionFields(raw, status),
  }
}

/** ADR-0113: the deepest workspace path containing `cwd`, or '' (`orca worktree activate` needs the exact path). */
export function deepestWorkspace(cwd, paths) {
  const dir = normalizePath(cwd)
  let best = ''
  if (!dir) return best
  const winDir = WIN_DRIVE_RE.test(dir)
  const dirCmp = winDir ? dir.toLowerCase() : dir
  for (const p of paths) {
    const w = normalizePath(p)
    if (!w) continue
    const wCmp = winDir && WIN_DRIVE_RE.test(w) ? w.toLowerCase() : w
    if ((dirCmp === wCmp || dirCmp.startsWith(`${wCmp}/`)) && w.length > best.length) best = w
  }
  return best
}

export function openTargetFor(raw, workspacePaths) {
  const handle = typeof raw?.orcaTerminal === 'string' ? raw.orcaTerminal.trim() : ''
  if (handle) return { kind: 'tab', handle }
  const path = deepestWorkspace(raw?.cwd, workspacePaths)
  return path ? { kind: 'workspace', path } : null
}

/**
 * ADR-0116: one `sideby history --json` row as the panel sees it, with the action its main button takes: `open`
 * (running in Orca, same path as ADR-0113), `elsewhere` (running outside Orca: resuming would start a second copy) or
 * `resume` (`sideby history open --terminal orca`). Transcript paths and resume commands stay in the worker.
 */
export function toPanelHistoryRow(raw, openTargets, openAccounts, liveInfo) {
  const sessionId = typeof raw?.sessionId === 'string' ? raw.sessionId : ''
  if (!sessionId) return null
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '')
  const account = str(raw?.account)
  const key = historyKey({ account, sessionId })
  const liveMeta = liveInfo?.liveStatusByKey?.get(key)
  const live = raw?.live === true || Boolean(liveInfo?.liveKeys?.has(key)) || Boolean(liveMeta)
  const owner = openAccounts?.get(sessionId)
  const openTarget = openTargets?.get(sessionId)
  const inOrca = Boolean(openTarget) && (!owner || !account || owner === account)
  const action = live ? (inOrca ? 'open' : 'elsewhere') : 'resume'
  const title = str(raw?.title) || extractShortId(sessionId)
  const snippet = str(raw?.snippet) || str(raw?.preview)
  const preview = str(raw?.preview)
  return {
    key,
    sessionId,
    account,
    title,
    accountLabel: str(raw?.accountLabel) || account,
    family: normalizeFamily(str(raw?.family), account || str(raw?.accountLabel)),
    ...(str(raw?.project) ? { project: str(raw.project) } : {}),
    ...(str(raw?.projectName) ? { projectName: str(raw.projectName) } : {}),
    ...(str(raw?.cwd) ? { cwd: str(raw.cwd) } : {}),
    ...(raw?.cwdGone === true ? { cwdGone: true } : {}),
    ...(str(raw?.branch) ? { branch: str(raw.branch) } : {}),
    ...(str(raw?.model) ? { model: str(raw.model) } : {}),
    ...(Number.isInteger(raw?.messages) && raw.messages > 0 ? { messages: raw.messages } : {}),
    ...(Number.isInteger(raw?.children) && raw.children > 0 ? { children: raw.children } : {}),
    ...(raw?.script === true ? { script: true } : {}),
    ...(str(raw?.group) ? { group: str(raw.group) } : {}),
    ...(str(raw?.foundIn) ? { foundIn: str(raw.foundIn) } : {}),
    ...(str(raw?.updatedAt) ? { updatedAt: str(raw.updatedAt) } : {}),
    ...(str(raw?.closedAt) ? { closedAt: str(raw.closedAt) } : {}),
    ...(raw?.botChat === true ? { botChat: true } : {}),
    ...(snippet ? { snippet: snippet.replace(/\s+/g, ' ').slice(0, 240) } : {}),
    ...(preview && preview !== snippet ? { preview: preview.replace(/\s+/g, ' ').slice(0, 240) } : {}),
    live,
    ...(live && liveMeta?.status ? { liveStatus: liveMeta.status } : {}),
    ...(action === 'open' && (openTarget?.kind === 'tab' || openTarget?.kind === 'workspace')
      ? { openKind: openTarget.kind }
      : {}),
    action,
  }
}

/** Splits the search box into `sideby history` words; quotes stay in the words, so a "quoted phrase" still matches as one. */
export function historyWords(query) {
  return String(query ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

/** The key of one past-session row: the same id can exist in two Accounts (a copied or linked record), ADR-0116. */
export function historyKey(row) {
  return `${row?.account ?? ''}\u0000${row?.sessionId ?? ''}`
}

/** As in sideby's own references (ADR-0134): the text is English, the answer to the user need not be. */
const ANSWER_IN_USERS_LANGUAGE = 'Answer the user in the language they write in.'

/** What the panel may show when the clipboard is unavailable: no transcript path, no command (ADR-0116). */
export function safeHistoryReference(row) {
  const short = extractShortId(row.sessionId) || row.sessionId
  const where = row.cwd ? `, working directory ${row.cwd}` : ''
  return `${row.accountLabel}'s session ${short} (${row.title})${where}. Find it with: sideby history show ${row.sessionId}. ${ANSWER_IN_USERS_LANGUAGE}`
}

function mapOrcaChatStatus(state) {
  if (state === 'working') return 'busy'
  if (state === 'waiting' || state === 'blocked') return 'needs-you'
  return 'sleeping'
}

function sleepingAgentFamily(agent) {
  return normalizeFamily(agent || 'agy')
}

export function sleepingChatToPanelEntry(agent, opts = {}) {
  const bareId = stripOrcaPrefix(agent?.orcaSessionId)
  if (!bareId) return null
  const title =
    cleanTitle(agent?.title) ||
    (typeof agent?.workspace === 'string' ? agent.workspace.trim() : '') ||
    bareId.slice(0, 8)
  const cwd =
    cwdFromWorktreeId(agent?.worktreeId) || (typeof opts.workspacePath === 'string' ? opts.workspacePath : '')
  const account =
    (typeof opts.accountOverride === 'string' && opts.accountOverride.trim()) ||
    sleepingAgentLabel(agent?.agent)
  const family = sleepingAgentFamily(agent?.agent)
  const shortId = bareId.slice(0, 8)
  const addressableId = `${ORCA_SESSION_PREFIX}${bareId}`
  const label = `${account} · ${title} · ${shortId}`
  const status = mapOrcaChatStatus(opts.stateOverride ?? agent?.state)
  const actionHint =
    status === 'sleeping'
      ? `Wake and message it with \`orca orchestration send --to ${addressableId} --type question --subject "<subject>" --body "<text>"\`.`
      : `Message it with \`orca orchestration send --to ${addressableId} --type question --subject "<subject>" --body "<text>"\`.`
  const reference = cwd
    ? `Orca ${account} chat ${addressableId} (${title}), working directory ${cwd}. ${actionHint} ${ANSWER_IN_USERS_LANGUAGE}`
    : `Orca ${account} chat ${addressableId} (${title}). ${actionHint} ${ANSWER_IN_USERS_LANGUAGE}`
  const sessionId = `sleeping:${shortId}:${bareId.slice(-4)}`
  const accountBadge = typeof opts.accountBadge === 'string' ? opts.accountBadge : ''
  const bindingState = typeof opts.bindingState === 'string' ? opts.bindingState : ''
  const canTag = Boolean(opts.canTag)
  const tagKey = canTag ? sessionId : ''
  const panelSession = {
    label,
    account,
    ...(family ? { family } : {}),
    title,
    shortId,
    sessionId,
    reference: '',
    status,
    ...(cwd ? { cwd } : {}),
    startedFrom: 'orca',
    guessed: false,
    isCurrent: Boolean(opts.isCurrent),
    inWorkspace: Boolean(opts.inWorkspace),
    ...(accountBadge ? { accountBadge } : {}),
    ...(bindingState ? { bindingState } : {}),
    ...(canTag ? { canTag: true } : {}),
    ...(tagKey ? { tagKey } : {}),
    ...(cwd ? { openKind: 'workspace' } : {}),
  }
  return {
    panelSession,
    bareId,
    copyTarget: {
      idText: addressableId,
      referenceText: reference,
      label,
    },
  }
}

export function truncateLabel(label, maxLen = MAX_LABEL_LEN) {
  if (label.length <= maxLen) return label
  const parts = label.split(' · ')
  if (parts.length >= 3) {
    const prefix = parts[0]
    const suffix = parts[parts.length - 1]
    const budget = maxLen - prefix.length - suffix.length - 7
    if (budget >= 4) {
      const middle = parts.slice(1, -1).join(' · ')
      return `${prefix} · ${middle.slice(0, budget)}… · ${suffix}`
    }
  }
  return `${label.slice(0, Math.max(1, maxLen - 1))}…`
}

// WHY: Orca 1.4.299's `agents.list` omits focus and can return a partial subset of Chats.
// Only mark current when the host explicitly confirms a single focused agent; otherwise show the
// count and open the sidebar panel on click so clicks never copy the wrong Chat (ADR-0088).
/**
 * One row per session id, keeping a row sideby is sure of over a guessed one. The panel keys its rows by session id,
 * and two rows with one id (two processes that both claim a session) would stop it from drawing at all.
 */
export function uniqueSessions(rawSessions) {
  const byId = new Map()
  for (const s of rawSessions) {
    const id = s?.sessionId
    if (typeof id !== 'string' || !id) continue
    const prev = byId.get(id)
    if (!prev || (prev.guessed && !s.guessed)) byId.set(id, s)
  }
  return [...byId.values()]
}

export function findFocusedAgentSessionId(agents) {
  if (!Array.isArray(agents)) return null
  const focused = agents.filter((a) => a?.focused === true)
  if (focused.length !== 1) return null
  return stripOrcaPrefix(focused[0]?.sessionId) || null
}

export function findCurrentSessionId(rawSessions, agents) {
  if (!Array.isArray(rawSessions)) return null

  const agentSessionId = findFocusedAgentSessionId(agents)
  if (!agentSessionId) return null

  const matched = rawSessions.filter(
    (s) =>
      typeof s?.sessionId === 'string' &&
      s.sessionId.length > 0 &&
      !s.guessed &&
      (s.sessionId === agentSessionId ||
        (typeof s?.orcaSessionId === 'string' &&
          s.orcaSessionId.length > 0 &&
          stripOrcaPrefix(s.orcaSessionId) === agentSessionId)),
  )
  return matched.length === 1 ? matched[0].sessionId : null
}

function sortSessions(sessions, orderById) {
  return [...sessions].sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1
    if (a.inWorkspace !== b.inWorkspace) return a.inWorkspace ? -1 : 1
    const aSleep = a.status === 'sleeping'
    const bSleep = b.status === 'sleeping'
    if (aSleep !== bSleep) return aSleep ? 1 : -1
    const aAt = orderById.get(a.sessionId) ?? Number.MAX_SAFE_INTEGER
    const bAt = orderById.get(b.sessionId) ?? Number.MAX_SAFE_INTEGER
    if (aAt !== bAt) return aAt - bAt
    return a.sessionId.localeCompare(b.sessionId)
  })
}

const transcriptCreatedCache = new Map()

async function readFileCreatedMs(filePath) {
  if (typeof filePath !== 'string' || !filePath) return 0
  const cached = transcriptCreatedCache.get(filePath)
  if (cached !== undefined) return cached
  try {
    const st = await stat(filePath)
    const ms = Number.isFinite(st.birthtimeMs) && st.birthtimeMs > 0 ? st.birthtimeMs : st.ctimeMs || 0
    if (ms > 0) {
      if (transcriptCreatedCache.size >= MAX_TRANSCRIPT_CACHE) {
        const oldest = transcriptCreatedCache.keys().next().value
        if (oldest !== undefined) transcriptCreatedCache.delete(oldest)
      }
      transcriptCreatedCache.set(filePath, ms)
    }
    return ms
  } catch {
    return 0
  }
}

/** `2 need you · 3 new`, leaving out the session on screen: the user already sees that one (ADR-0130). */
export function attentionText(sessions) {
  const others = sessions.filter((s) => !s.isCurrent)
  const needs = others.filter((s) => s.status === 'needs-you').length
  const fresh = others.filter((s) => s.unread).length
  return [needs ? `${needs} need${needs === 1 ? 's' : ''} you` : '', fresh ? `${fresh} new` : '']
    .filter(Boolean)
    .join(' · ')
}

// WHY: a string cut between the two halves of one character is not text any more, and Orca may refuse it.
function clipText(text, max) {
  if (text.length <= max) return text
  return `${text.slice(0, Math.max(0, max - 1)).replace(/[\uD800-\uDBFF]$/, '')}…`
}

// WHY: titles, labels and errors of any length go into an item's text and tooltip.
function fitBar(update) {
  return {
    ...update,
    ...(typeof update.text === 'string' ? { text: clipText(update.text, BAR_TEXT_MAX) } : {}),
    ...(typeof update.tooltip === 'string' ? { tooltip: clipText(update.tooltip, BAR_TIP_MAX) } : {}),
  }
}

// WHY: after a click that could open no panel the tooltip holds what the command answers, and what to do must not be
// the part that is cut: of `said`, `[before, name, after]` or one string, only the name (a title, an error) gives way.
function barTip(said) {
  const [before, name, after] = Array.isArray(said) ? said : ['', said ?? '', '']
  const room = BAR_TIP_MAX - NO_PANEL_MSG.length - 1 - before.length - after.length
  if (!name && !before && !after) return NO_PANEL_MSG
  return room > 0 ? `${before}${clipText(name, room)}${after} ${NO_PANEL_MSG}` : NO_PANEL_MSG
}

export function buildStatusBarUpdate(snapshot) {
  const current = snapshot.sessions.find((s) => s.isCurrent)
  const attention = attentionText(snapshot.sessions)
  const next = snapshot.next && snapshot.sessions.find((s) => s.sessionId === snapshot.next.sessionId)
  const goes = next ? `Click to go to: ${truncateLabel(next.title || next.label, 120)}` : ''
  const needsYou = snapshot.sessions.some((s) => s.status === 'needs-you')
  if (current) {
    const tone = needsYou ? 'warning' : current.status === 'busy' ? 'accent' : 'neutral'
    const room = attention ? MAX_LABEL_LEN - attention.length - 3 : MAX_LABEL_LEN
    return {
      id: STATUS_BAR_ID,
      text: `${attention ? `${attention} · ` : ''}${truncateLabel(current.label, room)}`,
      icon: 'layers',
      tone,
      tooltip: `${attention ? `Other sessions: ${attention}. ${goes}. ` : ''}Now: ${current.label}`,
      visible: true,
    }
  }
  if (snapshot.error) {
    return {
      id: STATUS_BAR_ID,
      text: snapshot.missing ? 'sideby · set up' : 'sideby · unavailable',
      icon: 'layers',
      tone: 'warning',
      tooltip: snapshot.error,
      visible: true,
    }
  }
  const count = runningCount(snapshot.sessions)
  const label = attention
    ? `sideby · ${attention}`
    : count === 1
      ? 'sideby · 1 session'
      : `sideby · ${count} sessions`
  return {
    id: STATUS_BAR_ID,
    text: label,
    icon: 'layers',
    tone: needsYou ? 'warning' : 'neutral',
    tooltip:
      goes || (count > 0 ? 'Nothing needs you. Click to open sideby Sessions' : 'No running sideby sessions'),
    visible: true,
  }
}

function projectOrcaTargetOption(raw) {
  if (!raw || typeof raw !== 'object') return null
  const value = typeof raw.value === 'string' ? raw.value : ''
  const label = typeof raw.label === 'string' ? raw.label : value
  if (!value) return null
  const state = typeof raw.state === 'string' && VALID_QUOTA_STATES.has(raw.state) ? raw.state : undefined
  return {
    value,
    label,
    ...(typeof raw.ref === 'string' && raw.ref ? { ref: raw.ref } : {}),
    ...(raw.disabled === true ? { disabled: true } : {}),
    ...(typeof raw.quotaSummary === 'string' && raw.quotaSummary ? { quotaSummary: raw.quotaSummary } : {}),
    ...(typeof raw.remainingPercent === 'number' && Number.isFinite(raw.remainingPercent)
      ? { remainingPercent: raw.remainingPercent }
      : {}),
    ...(typeof raw.resetsAt === 'string' && raw.resetsAt ? { resetsAt: raw.resetsAt } : {}),
    ...(typeof raw.quotaObservedAt === 'string' && raw.quotaObservedAt
      ? { quotaObservedAt: raw.quotaObservedAt }
      : {}),
    ...(state ? { state } : {}),
    ...(raw.autoPicked === true ? { autoPicked: true } : {}),
  }
}

export function projectOrcaChat(chatsInfo) {
  if (!chatsInfo || typeof chatsInfo !== 'object') return { supported: false, agyAccountCount: 0 }
  const t = chatsInfo.target && typeof chatsInfo.target === 'object' ? chatsInfo.target : null
  const target = t
    ? {
        mode: t.mode === 'pinned' ? 'pinned' : 'auto',
        value: typeof t.value === 'string' ? t.value : 'auto',
        ...(typeof t.account === 'string' && t.account ? { account: t.account } : {}),
        ...(typeof t.resolvedAccount === 'string' && t.resolvedAccount
          ? { resolvedAccount: t.resolvedAccount }
          : {}),
        ...(typeof t.resolvedLabel === 'string' && t.resolvedLabel ? { resolvedLabel: t.resolvedLabel } : {}),
      }
    : undefined
  const options = Array.isArray(chatsInfo.options)
    ? chatsInfo.options.map(projectOrcaTargetOption).filter(Boolean)
    : []
  return {
    supported: true,
    ...(target ? { target } : {}),
    options,
    autoTag: Boolean(chatsInfo.autoTag),
    shimActive: Boolean(chatsInfo.shimActive),
    orcaManagedConflict: chatsInfo.orcaManagedConflict ?? null,
    chatAgySignedOut: chatsInfo.chatAgySignedOut ?? null,
    agyAccountCount: Number(chatsInfo.agyAccountCount) || 0,
    ...(typeof chatsInfo.quotaUpdatedAt === 'string' && chatsInfo.quotaUpdatedAt
      ? { quotaUpdatedAt: chatsInfo.quotaUpdatedAt }
      : {}),
  }
}

export function buildTargetBarUpdate(snapshot) {
  const oc = snapshot?.orcaChat
  if (!oc?.supported || (oc.agyAccountCount ?? 0) < 1 || snapshot?.error) {
    return {
      id: CHAT_TARGET_BAR_ID,
      text: 'Auto',
      icon: 'agent',
      tone: 'neutral',
      tooltip: 'Antigravity Chat routing',
      visible: false,
    }
  }
  const target = oc.target
  const opts = Array.isArray(oc.options) ? oc.options : []
  const accountOpts = opts.filter((o) => o && o.value !== 'auto')
  const allSignedOut =
    accountOpts.length > 0 &&
    accountOpts.every((o) => o.state === 'signed-out' || o.disabled || o.state === 'disabled') &&
    accountOpts.some((o) => o.state === 'signed-out')
  const allLimited =
    accountOpts.length > 0 &&
    accountOpts.every(
      (o) =>
        o.state === 'limited' ||
        o.remainingPercent === 0 ||
        o.disabled ||
        o.state === 'disabled' ||
        o.state === 'signed-out',
    ) &&
    accountOpts.some((o) => o.state === 'limited' || o.remainingPercent === 0)

  if (oc.orcaManagedConflict) {
    return {
      id: CHAT_TARGET_BAR_ID,
      text: 'Antigravity conflict',
      icon: 'agent',
      tone: 'warning',
      tooltip: 'Orca native Antigravity account is active - click to inspect in sideby Sessions',
      visible: true,
    }
  }
  if (!oc.shimActive && (oc.agyAccountCount ?? 0) > 1) {
    return {
      id: CHAT_TARGET_BAR_ID,
      text: 'Antigravity setup needed',
      icon: 'agent',
      tone: 'warning',
      tooltip:
        'Run sideby orca setup --yes before new Chats use this account - click to open sideby Sessions',
      visible: true,
    }
  }
  if (oc.chatAgySignedOut === true || allSignedOut) {
    return {
      id: CHAT_TARGET_BAR_ID,
      text: 'Antigravity signed out',
      icon: 'agent',
      tone: 'danger',
      tooltip: 'Antigravity account is signed out - click to inspect in sideby Sessions',
      visible: true,
    }
  }
  if (allLimited) {
    return {
      id: CHAT_TARGET_BAR_ID,
      text: 'Antigravity limited',
      icon: 'agent',
      tone: 'danger',
      tooltip: 'All Antigravity accounts are out of quota - click to inspect in sideby Sessions',
      visible: true,
    }
  }

  const single = (oc.agyAccountCount ?? 0) === 1
  const isPinned = !single && target?.mode === 'pinned'
  const chosenOpt = single
    ? accountOpts[0]
    : isPinned
      ? accountOpts.find(
          (o) =>
            o.ref === target?.account ||
            o.value === target?.value ||
            o.ref === target?.resolvedAccount ||
            o.value === target?.resolvedAccount,
        )
      : accountOpts.find((o) => o.autoPicked) ||
        accountOpts.find((o) => o.ref === target?.resolvedAccount || o.value === target?.resolvedAccount) ||
        opts.find((o) => o.value === 'auto')

  const chosen =
    (single ? chosenOpt?.label : target?.resolvedLabel || chosenOpt?.label) ||
    target?.resolvedAccount ||
    target?.account ||
    'Auto'
  const pct =
    typeof chosenOpt?.remainingPercent === 'number' && Number.isFinite(chosenOpt.remainingPercent)
      ? `${Math.round(chosenOpt.remainingPercent)}%`
      : ''
  const isZero = chosenOpt?.state === 'limited' || chosenOpt?.remainingPercent === 0
  const isLow =
    chosenOpt?.state === 'low' ||
    isZero ||
    (typeof chosenOpt?.remainingPercent === 'number' &&
      Number.isFinite(chosenOpt.remainingPercent) &&
      chosenOpt.remainingPercent < 20)

  const text = single
    ? pct
      ? `${chosen} ${pct}`
      : chosen
    : isPinned
      ? pct
        ? `${chosen} (Pinned) ${pct}`
        : `${chosen} (Pinned)`
      : chosen === 'Auto'
        ? 'Auto'
        : pct
          ? `Auto → ${chosen} ${pct}`
          : `Auto → ${chosen}`

  const tone = isZero ? 'danger' : isLow ? 'warning' : 'neutral'
  const tooltip = single
    ? `${chosen}${pct ? ` (${pct} left)` : ''} - click to open Antigravity routing`
    : isPinned
      ? `Pinned to ${chosen}${pct ? ` (${pct} left)` : ''} - click to switch account`
      : `Auto routing to ${chosen}${pct ? ` (${pct} left)` : ''} - click to switch account`

  return {
    id: CHAT_TARGET_BAR_ID,
    text,
    icon: 'agent',
    tone,
    tooltip,
    visible: true,
  }
}

let preferredOrcaBin = null
let cachedSidebyExec = null
let sidebyExecInFlight = null
let activeWslDistro = ''
const cachedWslOrcaEnv = new Map()
const WSL_PROBE_TIMEOUT_MS = 10_000
const WSL_ENV_MISS_TTL_MS = 60_000
const MAX_WSL_PATH_LEN = 6_144
const SKIP_WSL_DISTROS = /^docker-desktop(?:-data)?$/i

export function orcaBins(platform = process.platform, env = process.env) {
  const winFallback =
    platform === 'win32' && typeof env?.LOCALAPPDATA === 'string' && env.LOCALAPPDATA
      ? join(env.LOCALAPPDATA, 'Programs', 'orca', 'resources', 'bin', 'orca.exe')
      : ''
  const raw = [
    preferredOrcaBin,
    env?.ORCA_CLI_COMMAND,
    ...(platform === 'win32' ? ['orca.exe', 'orca', winFallback] : ['orca']),
    ...(platform === 'darwin' ? ['/Applications/Orca.app/Contents/Resources/bin/orca'] : []),
    ...(platform === 'linux' ? ['orca-ide'] : []),
  ].filter((b) => typeof b === 'string' && b.length > 0)
  return [...new Set(raw)]
}

export function isMatchingHost(hostId, wslDistro = activeWslDistro) {
  if (hostId === 'local' || hostId === null || hostId === undefined || hostId === '') return true
  if (!wslDistro || typeof hostId !== 'string') return false
  const norm = hostId.toLowerCase()
  const d = wslDistro.toLowerCase()
  return norm === `wsl:${d}` || norm === `runtime:wsl%3a${encodeURIComponent(d)}`
}

// WHY: on Windows sideby runs there or in one WSL distribution, and which one is known only once it was found (ADR-0160).
// A sideby in Windows itself knows a WSL folder by its full name only, so the distribution stays in the path.
const runsInWindows = () => deps.platform === 'win32' && !activeWslDistro
const sideKnown = () =>
  deps.platform !== 'win32' || Boolean(process.env.SIDEBY_BIN || activeWslDistro || cachedSidebyExec)
async function knowSide() {
  const found = await deps.findSideby().catch(() => null)
  if (found) cachedSidebyExec ??= found
  if (found?.kind === 'wsl' && found.distro) activeWslDistro = found.distro
}

/**
 * ADR-0160: whether a row of Orca's, by its host and its path or worktree id, can be on the side sideby runs on. Two WSL
 * distributions can hold the same path, and `normalizePath` drops the name, so this is asked first.
 */
export function isHere(hostId, place, wslDistro = activeWslDistro) {
  const named = parseWslUnc(String(place ?? '').replace(/^[^\\]*?::/, ''))?.distro
  if (named && !wslDistro && !sideKnown()) return false
  if (named && wslDistro && named.toLowerCase() !== wslDistro.toLowerCase()) return false
  return isMatchingHost(hostId, wslDistro)
}

// WHY: a folder of another distribution keeps its full name, so it matches nothing here (ADR-0160).
const toSidebyPath = (p) => (!runsInWindows() && isHere(null, p) && parseWslUnc(p)?.linuxPath) || p

export function sanitizeWslPath(rawPath, binDir = '') {
  const entries = [binDir, ...String(rawPath ?? '').split(':')].map((s) => s.trim()).filter(Boolean)
  const seen = new Set()
  const linux = []
  const mnt = []
  for (const dir of entries) {
    if (seen.has(dir)) continue
    seen.add(dir)
    if (dir.startsWith('/mnt/')) mnt.push(dir)
    else linux.push(dir)
  }
  const ordered = [...linux, ...mnt]
  let out = ''
  for (const dir of ordered) {
    const next = out ? `${out}:${dir}` : dir
    if (out && next.length > MAX_WSL_PATH_LEN) break
    out = next
  }
  return out
}

export function parseWslDistroList(raw) {
  return String(raw ?? '')
    .replace(/\0/g, '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !SKIP_WSL_DISTROS.test(s))
}

const WSL_PROBE_SCRIPT = [
  `pkg_dir="\${1:-}"`,
  'sh_path=""',
  'sh_bin=""',
  `case "\${SHELL:-}" in`,
  '  */bash|*/zsh)',
  '    if command -v timeout >/dev/null 2>&1; then',
  '      out=$(timeout 4 "$SHELL" -ilc \'printf "\\037SIDEBY_PROBE:%s\\037%s\\037" "$PATH" "$(command -v sideby 2>/dev/null)"\' </dev/null 2>/dev/null || true)',
  '    else',
  '      out=$("$SHELL" -ilc \'printf "\\037SIDEBY_PROBE:%s\\037%s\\037" "$PATH" "$(command -v sideby 2>/dev/null)"\' </dev/null 2>/dev/null || true)',
  '    fi',
  '    case "$out" in',
  '      *"$(printf "\\037SIDEBY_PROBE:")"*)',
  `        tail=\${out#*"$(printf "\\037SIDEBY_PROBE:")"}`,
  `        sh_path=\${tail%%"$(printf "\\037")"*}`,
  `        rest=\${tail#*"$(printf "\\037")"}`,
  `        sh_bin=\${rest%%"$(printf "\\037")"*}`,
  '        ;;',
  '    esac',
  '    ;;',
  'esac',
  'if [ -n "$sh_path" ]; then PATH="$sh_path:$PATH"; fi',
  'if [ -z "$sh_bin" ] || [ ! -x "$sh_bin" ]; then sh_bin=$(command -v sideby 2>/dev/null || true); fi',
  'if [ -z "$sh_bin" ] || [ ! -x "$sh_bin" ]; then',
  '  for cand in \\',
  `    "\${pkg_dir:+$pkg_dir/../../../bin/sideby}" \\`,
  `    "\${pkg_dir:+$pkg_dir/../../bin/sideby}" \\`,
  '    "$HOME/.volta/bin/sideby" \\',
  '    "$HOME/.fnm/aliases/default/bin/sideby" \\',
  '    "$HOME/.local/share/fnm/aliases/default/bin/sideby" \\',
  '    "$HOME/.local/share/mise/shims/sideby" \\',
  '    "$HOME/.asdf/shims/sideby" \\',
  '    "$HOME/.local/share/pnpm/sideby" \\',
  '    "$HOME/.npm-global/bin/sideby" \\',
  '    "$HOME/.bun/bin/sideby" \\',
  '    "$HOME/.local/bin/sideby" \\',
  '    "/usr/local/bin/sideby" \\',
  `    "\${HOMEBREW_PREFIX:+$HOMEBREW_PREFIX/bin/sideby}"; do`,
  '    if [ -n "$cand" ] && [ -x "$cand" ]; then sh_bin="$cand"; break; fi',
  '  done',
  'fi',
  'if [ -z "$sh_bin" ] || [ ! -x "$sh_bin" ]; then',
  '  for cand in "$HOME"/.nvm/versions/node/*/bin/sideby; do',
  '    if [ -x "$cand" ]; then sh_bin="$cand"; fi',
  '  done',
  'fi',
  'printf "%s\\n%s\\n" "$sh_bin" "$PATH"',
].join('\n')

function pkgDirFromModsOrca(linuxModsDir) {
  if (typeof linuxModsDir !== 'string' || !linuxModsDir) return ''
  const norm = linuxModsDir.replace(/\/+$/, '')
  return /\/mods\/orca$/i.test(norm) ? norm.slice(0, -'/mods/orca'.length) : ''
}

async function detectWslPluginSource(workerFileUrl = import.meta.url, env = process.env) {
  let workerPath = ''
  try {
    workerPath = fileURLToPath(workerFileUrl)
  } catch {}
  const fromSelf = parseWslUnc(workerPath)
  if (fromSelf) {
    const modsDir = dirname(dirname(fromSelf.linuxPath))
    return { distro: fromSelf.distro, pkgDir: pkgDirFromModsOrca(modsDir) }
  }
  const lockCandidates = [
    workerPath ? resolve(dirname(workerPath), '..', '..', '..', 'plugins.lock.json') : '',
    env?.ORCA_USER_DATA_PATH ? join(env.ORCA_USER_DATA_PATH, 'plugins', 'plugins.lock.json') : '',
    env?.APPDATA ? join(env.APPDATA, 'orca', 'plugins', 'plugins.lock.json') : '',
  ].filter(Boolean)
  for (const lockPath of [...new Set(lockCandidates)]) {
    try {
      const lock = JSON.parse(await readFile(lockPath, 'utf8'))
      const srcPath = lock?.plugins?.[FOLDER_KEY]?.source?.path
      const unc = parseWslUnc(srcPath)
      if (unc) return { distro: unc.distro, pkgDir: pkgDirFromModsOrca(unc.linuxPath) }
    } catch {}
  }
  return null
}

function probeWslSideby(distro, pkgDir = '') {
  return new Promise((resolveProbe) => {
    const args = [
      ...(distro ? ['-d', distro] : []),
      '--exec',
      '/bin/sh',
      '-lc',
      WSL_PROBE_SCRIPT,
      '_',
      pkgDir,
    ]
    execFile('wsl.exe', args, { timeout: WSL_PROBE_TIMEOUT_MS, maxBuffer: 256 * 1024 }, (err, stdout) => {
      if (err) {
        resolveProbe(null)
        return
      }
      const [rawBin = '', rawPath = ''] = String(stdout ?? '')
        .replace(/\r/g, '')
        .split('\n')
      const bin = rawBin.trim()
      if (!bin?.startsWith('/')) {
        resolveProbe(null)
        return
      }
      const binDir = dirname(bin)
      const cleanPath = sanitizeWslPath(rawPath, binDir)
      resolveProbe({
        kind: 'wsl',
        distro,
        file: 'wsl.exe',
        prefixArgs: [
          ...(distro ? ['-d', distro] : []),
          '--exec',
          '/usr/bin/env',
          ...(cleanPath ? [`PATH=${cleanPath}`] : []),
          bin,
        ],
      })
    })
  })
}

async function fileExists(p) {
  try {
    await access(p, fsConstants.F_OK)
    return true
  } catch {
    return false
  }
}

async function findOnWinPath(names, env) {
  const rawPath = env?.PATH || env?.Path || ''
  const dirs = rawPath.split(delimiter).filter(Boolean)
  if (env?.APPDATA) dirs.push(join(env.APPDATA, 'npm'))
  for (const dir of [...new Set(dirs)]) {
    for (const name of names) {
      const full = join(dir, name)
      if (await fileExists(full)) return full
    }
  }
  return null
}

async function findWindowsNativeSideby(env = process.env) {
  const exe = await findOnWinPath(['sideby.exe'], env)
  if (exe) return { kind: 'native', file: exe, prefixArgs: [] }
  const cmd = await findOnWinPath(['sideby.cmd'], env)
  if (cmd) {
    const mainJs = join(dirname(cmd), 'node_modules', 'sideby', 'dist', 'src', 'cli', 'main.js')
    if (await fileExists(mainJs)) {
      const nodeExe = (await findOnWinPath(['node.exe'], env)) || 'node.exe'
      return { kind: 'native', file: nodeExe, prefixArgs: [mainJs] }
    }
  }
  return null
}

function listWslDistros() {
  return new Promise((resolveList) => {
    execFile('wsl.exe', ['-l', '-q'], { timeout: 3_000, maxBuffer: 64 * 1024 }, (err, stdout) => {
      resolveList(err ? [] : parseWslDistroList(stdout))
    })
  })
}

// WHY: Windows Orca runs this worker in Windows Node.js; when sideby lives in WSL (or as a Windows npm `.cmd` shim),
// resolve the exact executable once so `orca-bridge` and one-shot commands run without a shell (ADR-0119).
async function resolveSidebyExec() {
  const explicit = process.env.SIDEBY_BIN
  if (explicit) return { kind: 'native', file: explicit, prefixArgs: [] }
  if (process.platform !== 'win32') return { kind: 'native', file: 'sideby', prefixArgs: [] }
  if (cachedSidebyExec) return cachedSidebyExec
  if (sidebyExecInFlight) return sidebyExecInFlight
  sidebyExecInFlight = (async () => {
    const wslSrc = await detectWslPluginSource()
    if (wslSrc) {
      activeWslDistro = wslSrc.distro
      const probed = await probeWslSideby(wslSrc.distro, wslSrc.pkgDir)
      if (probed) {
        cachedSidebyExec = probed
        return probed
      }
      return null
    }
    const winNative = await findWindowsNativeSideby()
    if (winNative) {
      cachedSidebyExec = winNative
      return winNative
    }
    for (const distro of await listWslDistros()) {
      const probed = await probeWslSideby(distro)
      if (probed) {
        activeWslDistro = distro
        cachedSidebyExec = probed
        return probed
      }
    }
    return null
  })().finally(() => {
    sidebyExecInFlight = null
  })
  return sidebyExecInFlight
}

async function resolveWslOrcaInfo(signal) {
  if (process.platform !== 'win32' || process.env.SIDEBY_BIN) return null
  let distro = activeWslDistro
  if (!distro) {
    const src = await detectWslPluginSource()
    if (src) {
      distro = src.distro
      activeWslDistro = distro
    } else {
      const exec = await resolveSidebyExec()
      distro = exec?.kind === 'wsl' ? exec.distro : ''
    }
  }
  if (!distro) return null
  const key = distro.toLowerCase()
  const hit = cachedWslOrcaEnv.get(key)
  if (hit && (hit.confirmed || Date.now() - hit.at < WSL_ENV_MISS_TTL_MS)) return hit
  const hosts = await orcaList(['host', 'list', '--include-wsl'], 'hosts', signal)
  const targetId = `wsl:${key}`
  const found = Array.isArray(hosts)
    ? hosts.find((h) => typeof h?.id === 'string' && h.id.toLowerCase() === targetId)
    : null
  const entry = {
    name: typeof found?.name === 'string' && found.name.trim() ? found.name.trim() : `${distro} (WSL)`,
    id: typeof found?.id === 'string' && found.id.trim() ? found.id.trim() : targetId,
    confirmed: Boolean(found),
    at: Date.now(),
  }
  cachedWslOrcaEnv.set(key, entry)
  return entry
}

async function resolveWslOrcaEnv(signal) {
  return (await resolveWslOrcaInfo(signal))?.name ?? ''
}

async function defaultReadSessions(signal) {
  const spec = await resolveSidebyExec()
  if (!spec) return { sessions: [], error: NO_SIDEBY_MSG }
  return new Promise((resolve) => {
    execFile(
      spec.file,
      [...spec.prefixArgs, 'sessions', '--json'],
      { timeout: COMMAND_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, signal },
      (err, stdout) => {
        if (err) {
          if (err.code === 'ABORT_ERR' || err.name === 'AbortError') {
            resolve({ sessions: [], error: null, aborted: true })
            return
          }
          if (err.code === 'ENOENT' || err.code === 127) {
            cachedSidebyExec = null
            resolve({ sessions: [], error: NO_SIDEBY_MSG })
            return
          }
          if (err.killed && err.signal === 'SIGTERM') {
            resolve({ sessions: [], error: TIMEOUT_MSG })
            return
          }
          try {
            const parsed = JSON.parse(String(stdout ?? ''))
            if (typeof parsed?.error === 'string' && parsed.error) {
              resolve({ sessions: [], error: parsed.error })
              return
            }
          } catch {
            // WHY: non-JSON stderr/stdout from a failed CLI call falls through to a plain message.
          }
          resolve({ sessions: [], error: BAD_OUTPUT_MSG })
          return
        }
        try {
          const parsed = JSON.parse(String(stdout ?? ''))
          if (!Array.isArray(parsed?.sessions)) {
            resolve({ sessions: [], error: BAD_OUTPUT_MSG })
            return
          }
          const problems = Array.isArray(parsed.problems)
            ? parsed.problems.filter((p) => typeof p === 'string')
            : []
          resolve({ sessions: parsed.sessions, error: null, problems })
        } catch {
          resolve({ sessions: [], error: BAD_OUTPUT_MSG })
        }
      },
    )
  })
}

// ADR-0160, ADR-0173: on hosts without terminal.readScreen only the CLI can read the current frame.
const defaultReadScreen = (terminal, signal) =>
  orcaResult(['terminal', 'read', '--terminal', terminal, '--screen'], 'terminal', signal)

const defaultListPlugins = (signal) => orcaList(['plugin', 'list'], 'plugins', signal)

// WHY: null when Orca did not answer; an empty list says that no chat is open (ADR-0133).
async function defaultReadOrcaCliAgents(signal) {
  const wslEnv = await resolveWslOrcaEnv(signal)
  const args = wslEnv ? ['agent', 'list', '--environment', wslEnv] : ['agent', 'list']
  return orcaList(args, 'agents', signal)
}

const orcaList = async (args, key, signal) => {
  const list = await orcaResult(args, key, signal)
  return Array.isArray(list) ? list : null
}

/** One field of what an Orca CLI command answers; null when it gives none. */
function orcaResult(args, key, signal) {
  const bins = orcaBins()
  const tryBin = (idx) => {
    if (idx >= bins.length) return Promise.resolve(null)
    return new Promise((resolve) => {
      execFile(
        bins[idx],
        [...args, '--json'],
        { timeout: ORCA_LIST_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, signal },
        (err, stdout) => {
          if (err) {
            if (err.code === 'ABORT_ERR' || err.name === 'AbortError') {
              resolve(null)
              return
            }
            if (err.code === 'ENOENT' && preferredOrcaBin === bins[idx]) preferredOrcaBin = null
            resolve(tryBin(idx + 1))
            return
          }
          preferredOrcaBin = bins[idx]
          try {
            const parsed = JSON.parse(String(stdout ?? ''))
            resolve(parsed?.result?.[key] ?? null)
          } catch {
            resolve(null)
          }
        },
      )
    })
  }
  return tryBin(0)
}

async function defaultReadOrcaChats(ids, signal, titles) {
  const spec = await resolveSidebyExec()
  if (!spec) return null
  return new Promise((resolve) => {
    let done = false
    let stdout = ''
    let child
    const finish = (val) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(val)
    }
    try {
      child = spawn(spec.file, [...spec.prefixArgs, 'orca', 'chats', '--ids-stdin', '--json'], {
        stdio: ['pipe', 'pipe', 'ignore'],
        signal,
      })
    } catch {
      resolve(null)
      return
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM')
      } catch {}
      finish(null)
    }, COMMAND_TIMEOUT_MS)
    timer.unref?.()
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk) => {
      if (stdout.length < 1024 * 1024) stdout += chunk
    })
    child.once('error', () => finish(null))
    child.stdin?.once('error', () => {})
    child.once('close', (code) => {
      if (code === 127) cachedSidebyExec = null
      if (code !== 0) {
        finish(null)
        return
      }
      try {
        const parsed = JSON.parse(stdout)
        if (parsed?.schemaVersion !== 1 || !Array.isArray(parsed?.bindings)) {
          finish(null)
          return
        }
        finish(parsed)
      } catch {
        finish(null)
      }
    })
    const payload = titles && Object.keys(titles).length > 0 ? { ids, titles } : { ids }
    child.stdin?.end(JSON.stringify(payload))
  })
}

async function runSidebyJsonCommand(args, signal, timeout = COMMAND_TIMEOUT_MS) {
  const spec = await resolveSidebyExec()
  if (!spec) return { ok: false, error: NO_SIDEBY_MSG }
  return new Promise((resolve) => {
    execFile(
      spec.file,
      [...spec.prefixArgs, ...args],
      { timeout, maxBuffer: 2 * 1024 * 1024, signal },
      (err, stdout, stderr) => {
        if (!err) {
          try {
            resolve({ ok: true, data: JSON.parse(String(stdout ?? '')) })
          } catch {
            resolve({ ok: true, data: {} })
          }
          return
        }
        if (err.code === 'ABORT_ERR' || err.name === 'AbortError') {
          resolve({ ok: false, error: 'Request cancelled.' })
          return
        }
        if (err.code === 'ENOENT' || err.code === 127) {
          cachedSidebyExec = null
          resolve({ ok: false, error: NO_SIDEBY_MSG })
          return
        }
        try {
          const parsed = JSON.parse(String(stdout ?? ''))
          if (typeof parsed?.error === 'string' && parsed.error) {
            resolve({
              ok: false,
              error: parsed.error,
              ...(typeof parsed.code === 'string' ? { code: parsed.code } : {}),
            })
            return
          }
          if (parsed && typeof parsed === 'object') {
            const why = [parsed.detail, parsed.reason].find((v) => typeof v === 'string' && v)
            resolve({ ok: false, error: why || String(stderr ?? '').trim() || err.message, data: parsed })
            return
          }
        } catch {
          // WHY: fall back to stderr or generic message when non-JSON failure occurs.
        }
        resolve({ ok: false, error: String(stderr ?? '').trim() || err.message || 'sideby command failed.' })
      },
    )
  })
}

const NO_BRIDGE = 'bridge unavailable'

// WHY: ADR-0129 persistent NDJSON bridge to one warm `sideby orca-bridge` process, with crash backoff and
// transparent fallback to one-shot CLI calls when an older `sideby` binary lacks `orca-bridge`.
function createBridgeClient() {
  let child = null
  let starting = null
  let gen = 0
  let bridges = 0
  let nextId = 0
  let restarts = 0
  let unsupported = false
  let missing = false
  const pending = new Map()
  const eventListeners = new Set()

  function failAll(reason, proc) {
    for (const [id, entry] of pending) {
      if (proc && entry.proc !== proc) continue
      pending.delete(id)
      clearTimeout(entry.timer)
      entry.cleanup?.()
      entry.resolve({ ok: false, bridgeError: true, unsupported, missing, error: reason })
    }
  }

  async function ensureStarted() {
    if (unsupported) return null
    if (child && child.exitCode === null && !child.killed) return child
    if (restarts >= BRIDGE_MAX_RESTARTS) return null
    if (starting) return starting
    const myGen = gen
    starting = (async () => {
      const spec = await resolveSidebyExec()
      if (myGen !== gen) return null
      if (!spec) {
        unsupported = missing = true
        return null
      }
      if (unsupported || restarts >= BRIDGE_MAX_RESTARTS) return null
      let stderrBuf = ''
      let proc
      try {
        proc = spawn(spec.file, [...spec.prefixArgs, 'orca-bridge'], { stdio: ['pipe', 'pipe', 'pipe'] })
      } catch (err) {
        if (err?.code === 'ENOENT') unsupported = missing = true
        return null
      }
      child = proc
      const bridge = ++bridges
      let buf = ''
      proc.stdout?.setEncoding('utf8')
      proc.stderr?.setEncoding('utf8')
      proc.stderr?.on('data', (chunk) => {
        if (stderrBuf.length < 4096) stderrBuf += chunk
      })
      proc.stdout?.on('data', (chunk) => {
        buf += chunk
        for (let nl = buf.indexOf('\n'); nl !== -1; nl = buf.indexOf('\n')) {
          const line = buf.slice(0, nl)
          buf = buf.slice(nl + 1)
          if (!line.trim()) continue
          let msg
          try {
            msg = JSON.parse(line)
          } catch {
            continue
          }
          if (typeof msg?.event === 'string') {
            for (const fn of eventListeners) {
              try {
                fn({ ...msg, bridge })
              } catch {}
            }
            continue
          }
          const entry = pending.get(msg?.id)
          if (!entry) continue
          pending.delete(msg.id)
          clearTimeout(entry.timer)
          entry.cleanup?.()
          restarts = 0
          if (msg.ok) entry.resolve({ ok: true, data: msg.result, bridge })
          else
            entry.resolve({
              ok: false,
              error: msg.error || 'sideby bridge error',
              code: msg.code,
              command: msg.command,
              request: msg.request,
              choice: msg.choice,
            })
        }
      })
      proc.once('error', (err) => {
        if (child === proc) {
          child = null
          if (err?.code === 'ENOENT') {
            cachedSidebyExec = null
            unsupported = missing = true
          } else {
            restarts++
          }
        }
        failAll(err?.code === 'ENOENT' ? NO_SIDEBY_MSG : err?.message || 'bridge failed', proc)
      })
      proc.stdin?.once('error', () => {})
      proc.once('close', (code) => {
        if (child === proc) {
          child = null
          if (code === 127) {
            cachedSidebyExec = null
            unsupported = missing = true
          } else if (/unknown command\s+"orca-bridge"/i.test(stderrBuf)) {
            unsupported = true
          } else if (code !== 0) {
            restarts++
          }
        }
        failAll(stderrBuf.trim() || `sideby orca-bridge exited (${code ?? 'signal'})`, proc)
        for (const fn of eventListeners) fn({ event: 'bridge.ended', bridge })
      })
      return proc
    })().finally(() => {
      if (myGen === gen) starting = null
    })
    return starting
  }

  async function call(method, params, opts = {}) {
    const signal = opts.signal
    const timeoutMs = opts.timeoutMs ?? COMMAND_TIMEOUT_MS
    if (signal?.aborted) return { ok: false, aborted: true, error: 'Request cancelled.' }
    const proc = await ensureStarted()
    if (signal?.aborted) return { ok: false, aborted: true, error: 'Request cancelled.' }
    if (!proc?.stdin || proc.stdin.destroyed) {
      return { ok: false, bridgeError: true, unsupported, missing, error: NO_BRIDGE }
    }
    const id = ++nextId
    return new Promise((resolve) => {
      let settled = false
      const done = (val) => {
        if (settled) return
        settled = true
        pending.delete(id)
        clearTimeout(timer)
        cleanup?.()
        resolve(val)
      }
      const onAbort = () => {
        try {
          if (proc.stdin && !proc.stdin.destroyed)
            proc.stdin.write(`${JSON.stringify({ id, cancel: true })}\n`)
        } catch {}
        done({ ok: false, aborted: true, error: 'Request cancelled.' })
      }
      const cleanup = signal
        ? () => {
            signal.removeEventListener('abort', onAbort)
          }
        : undefined
      signal?.addEventListener('abort', onAbort, { once: true })
      const timer = setTimeout(() => {
        try {
          if (proc.stdin && !proc.stdin.destroyed)
            proc.stdin.write(`${JSON.stringify({ id, cancel: true })}\n`)
        } catch {}
        done({ ok: false, timeout: true, error: TIMEOUT_MSG })
      }, timeoutMs)
      timer.unref?.()
      pending.set(id, { proc, resolve: done, timer, cleanup })
      try {
        proc.stdin.write(`${JSON.stringify({ id, method, params })}\n`)
      } catch {
        done({ ok: false, bridgeError: true, unsupported, missing, error: 'bridge write failed' })
      }
    })
  }

  function onEvent(fn) {
    eventListeners.add(fn)
    return () => eventListeners.delete(fn)
  }

  function end() {
    gen++
    const proc = child
    child = null
    starting = null
    cachedSidebyExec = null
    restarts = 0
    unsupported = missing = false
    if (!proc) return
    try {
      proc.stdin?.end()
    } catch {}
    setTimeout(() => {
      if (proc.exitCode === null && proc.signalCode === null) {
        try {
          proc.kill('SIGTERM')
        } catch {}
      }
    }, 1500).unref?.()
  }

  /** WHY: someone who updated sideby and presses "Try again" must not have to restart Orca; what runs now goes on. */
  function again() {
    if (!pending.size) end()
  }

  function close() {
    failAll('worker closed')
    eventListeners.clear()
    end()
  }

  return { call, onEvent, close, again, isUnsupported: () => unsupported }
}

const bridgeClient = createBridgeClient()

async function bridgeReadSessions(signal, openChats) {
  const b = await bridgeClient.call('sessions.list', { openChats }, { signal, timeoutMs: COMMAND_TIMEOUT_MS })
  if (b.aborted) return { sessions: [], error: null, aborted: true }
  if (b.ok && Array.isArray(b.data?.sessions)) {
    return {
      sessions: b.data.sessions,
      error: null,
      problems: Array.isArray(b.data.problems) ? b.data.problems : [],
    }
  }
  if (!b.bridgeError && !b.unsupported) return { sessions: [], error: b.error || BAD_OUTPUT_MSG }
  return defaultReadSessions(signal)
}

async function bridgeReadOrcaChats(ids, signal, titles) {
  const b = await bridgeClient.call('orca.chats', { ids, ...(titles ? { titles } : {}) }, { signal })
  if (b.ok && Array.isArray(b.data?.bindings)) return b.data
  if (!b.bridgeError && !b.unsupported) return null
  return defaultReadOrcaChats(ids, signal, titles)
}

async function bridgeSetOrcaTarget(value, signal) {
  const b = await bridgeClient.call('orca.target', { value: String(value) }, { signal })
  if (b.ok || (!b.bridgeError && !b.unsupported)) return b
  return defaultSetOrcaTarget(value, signal)
}

const bridgeSetWorkflow = (params, signal) => bridgeSkills('skills.workflow', params, signal, 5_000)
const bridgeSetManual = (params, signal) => bridgeSkills('skills.manual', params, signal, 5_000)
async function bridgeSetOrcaAutoTag(enabled, signal) {
  const b = await bridgeClient.call('orca.autoTag', { enabled: Boolean(enabled) }, { signal })
  if (b.ok || (!b.bridgeError && !b.unsupported)) return b
  return defaultSetOrcaAutoTag(enabled, signal)
}

async function bridgeTagOrcaChat(orcaSessionId, signal) {
  const b = await bridgeClient.call('orca.tag', { id: String(orcaSessionId) }, { signal })
  if (b.ok || (!b.bridgeError && !b.unsupported)) return b
  return defaultTagOrcaChat(orcaSessionId, signal)
}

async function bridgeLaunchOrcaChat(params, signal) {
  const b = await bridgeClient.call('orca.launchChat', params, {
    signal,
    timeoutMs: HISTORY_RESUME_TIMEOUT_MS,
  })
  if (b.ok) return b
  if (b.bridgeError || b.unsupported || /unknown bridge method/i.test(String(b.error ?? ''))) {
    return {
      ok: false,
      unsupported: true,
      error:
        'Installed sideby bridge does not support direct Chat launch yet. Update sideby and restart Orca.',
    }
  }
  return b
}

/** ADR-0153: the New session menu. An older sideby has none of it, and the panel then shows Antigravity alone. */
const START_CALLS = {
  choices: ['start.choices', 15_000],
  open: ['start.open', HISTORY_RESUME_TIMEOUT_MS],
  signIn: ['start.signIn', HISTORY_RESUME_TIMEOUT_MS],
  refresh: ['start.refresh', 60_000],
}
async function bridgeStart(call, params, signal) {
  const [method, timeoutMs] = START_CALLS[call]
  const b = await bridgeClient.call(method, params, { signal, timeoutMs })
  if (b.ok) return b.data
  if (b.unsupported || /unknown bridge method/i.test(String(b.error ?? '')))
    return { ok: false, unsupported: true, error: 'Update sideby to start sessions here, then restart Orca.' }
  if (call === 'open' && b.timeout)
    return {
      ok: false,
      error: 'Orca is slow to answer. Look for a new tab first; if there is none, try again.',
    }
  return { ok: false, error: b.error || 'sideby did not answer; try again.' }
}

async function bridgeRefreshOrcaQuota(signal) {
  const b = await bridgeClient.call('orca.refreshQuota', {}, { signal, timeoutMs: 30_000 })
  if (b.ok) return b
  if (b.bridgeError || b.unsupported || /unknown bridge method/i.test(String(b.error ?? ''))) {
    return {
      ok: false,
      unsupported: true,
      error: 'Installed sideby bridge does not support quota refresh yet. Update sideby and restart Orca.',
    }
  }
  return b
}

function cliHistoryArgs(query) {
  const args = ['history', '--json', '--limit', String(query.limit ?? HISTORY_LIMIT)]
  if (query.offset) args.push('--offset', String(query.offset))
  if (query.since) args.push('--since', String(query.since))
  if (query.family) args.push('--family', String(query.family))
  if (query.account) args.push('--account', String(query.account))
  if (query.project) args.push('--project', String(query.project))
  if (query.category) args.push('--category', String(query.category))
  if (query.group) args.push('--group', String(query.group))
  if (query.closed) args.push('--closed')
  if (query.scripts) args.push('--scripts')
  const words = historyWords(query.q)
  if (words.length) args.push('--', ...words)
  return args
}

async function bridgeListHistory(query, signal) {
  const b = await bridgeClient.call('history.list', query, { signal, timeoutMs: HISTORY_SEARCH_TIMEOUT_MS })
  if (b.aborted) return { ok: false, cancelled: true }
  // ADR-0133: an older sideby answers with every session, so its list is not shown as the closed ones.
  if (b.ok && query.closed && b.data?.closed !== true)
    return {
      ok: false,
      error: 'Update sideby to see closed sessions: run `sideby update`, then restart Orca.',
    }
  if (b.ok || (!b.bridgeError && !b.unsupported)) return b
  return runSidebyJsonCommand(cliHistoryArgs(query), signal, HISTORY_SEARCH_TIMEOUT_MS)
}

async function bridgeListHistoryProjects(query, signal) {
  const b = await bridgeClient.call('history.projects', query, {
    signal,
    timeoutMs: HISTORY_SEARCH_TIMEOUT_MS,
  })
  if (b.ok || (!b.bridgeError && !b.unsupported)) return b
  const args = ['history', 'projects', '--json']
  if (query.since) args.push('--since', String(query.since))
  if (query.family) args.push('--family', String(query.family))
  if (query.account) args.push('--account', String(query.account))
  if (query.closed) args.push('--closed')
  if (query.scripts) args.push('--scripts')
  return runSidebyJsonCommand(args, signal, HISTORY_SEARCH_TIMEOUT_MS)
}

async function bridgeShowHistory(params, signal) {
  const b = await bridgeClient.call('history.show', params, { signal, timeoutMs: COMMAND_TIMEOUT_MS })
  if (b.ok || (!b.bridgeError && !b.unsupported)) return b
  const args = ['history', 'show', String(params.id), '--json']
  if (params.account) args.push('--account', String(params.account))
  if (Number.isInteger(params.before)) args.push('--before', String(params.before))
  if (Number.isInteger(params.limit)) args.push('--limit', String(params.limit))
  return runSidebyJsonCommand(args, signal, COMMAND_TIMEOUT_MS)
}

async function bridgeResumeHistory(sessionId, account, signal, surface, lang) {
  const b = await bridgeClient.call(
    'history.open',
    {
      id: sessionId,
      ...(account ? { account } : {}),
      ...(surface === 'chat' || surface === 'terminal' ? { surface } : {}),
      ...(lang ? { lang } : {}),
    },
    { signal, timeoutMs: HISTORY_RESUME_TIMEOUT_MS },
  )
  if (b.ok || (!b.bridgeError && !b.unsupported)) return b
  return runSidebyJsonCommand(
    [
      'history',
      'open',
      sessionId,
      ...(account ? ['--account', account] : []),
      '--terminal',
      'orca',
      ...(surface === 'chat' || surface === 'terminal' ? ['--surface', surface] : []),
      '--json',
    ],
    signal,
    HISTORY_RESUME_TIMEOUT_MS,
  )
}

const bridgeReadMeta = (signal) => bridgeClient.call('meta', {}, { signal, timeoutMs: COMMAND_TIMEOUT_MS })
const bridgeStartToolScan = (params, signal) =>
  bridgeClient.call('history.tools.start', params, { signal, timeoutMs: COMMAND_TIMEOUT_MS })
const bridgeCancelToolScan = (job, signal) =>
  bridgeClient.call('history.tools.cancel', { ...(job ? { job } : {}) }, { signal, timeoutMs: 4_000 })
const bridgeClearHistoryIndex = (signal) =>
  bridgeClient.call('history.index.clear', {}, { signal, timeoutMs: COMMAND_TIMEOUT_MS })
const bridgeRestartSession = (params, signal) =>
  bridgeClient.call('sessions.restart', params, { signal, timeoutMs: 30_000 })
/** ADR-0174. */
const bridgeHandoff = (action, params, signal) =>
  bridgeClient.call(`handoff.${action}`, params, {
    signal,
    timeoutMs: action === 'outcomes' ? 5_000 : 45_000,
  })
const bridgeSendSessionMessage = (params, signal) =>
  bridgeClient.call('sessions.send', params, { signal, timeoutMs: 20_000 })
/** ADR-0130: `[{ sessionId, text, unread }]` for chats Orca put to sleep; none from a sideby that does not know it. */
async function bridgeChatReplies(items, signal) {
  const out = []
  // WHY: one request to the bridge holds at most 256 KB.
  for (let i = 0; i < items.length; i += 40) {
    const part = items.slice(i, i + 40)
    const res = await bridgeClient.call('sessions.chatReplies', { items: part }, { signal, timeoutMs: 6_000 })
    if (!res?.ok || !Array.isArray(res.data?.replies)) break
    out.push(...res.data.replies)
  }
  return out
}

/** ADR-0154: folder to its Project, as sideby names it everywhere; null from an older sideby, which cannot say. */
async function bridgeProjectsOf(folders, signal, timeoutMs = 2_000) {
  const res = await bridgeClient.call('sessions.projects', { folders }, { signal, timeoutMs })
  if (!res?.ok || !Array.isArray(res.data?.projects)) return null
  return new Map(res.data.projects.map(({ folder, ...p }) => [folder, p]))
}

/** ADR-0130: names of the user's Orca bots, or null when Orca did not say. */
async function defaultReadOrcaBots(signal) {
  const bots = await orcaList(['bot', 'list'], 'bots', signal)
  return Array.isArray(bots) ? bots.map((b) => b?.name).filter((n) => typeof n === 'string' && n) : null
}

async function bridgeMarkSeen(items, undo, signal) {
  const res = await bridgeClient.call('sessions.seen', { items, undo }, { signal, timeoutMs: 6_000 })
  // WHY: the bridge answers a failure or a timeout with `ok: false` and never rejects.
  if (!res?.ok || res.data?.marked !== items.length) throw new Error(res?.error || 'not saved')
}
const bridgeEnsurePanelUrl = (signal) =>
  bridgeClient.call('panel.ensureUrl', {}, { signal, timeoutMs: 25_000 })

function defaultOpenUrlInOrca(url) {
  const bins = orcaBins()
  const tryBin = (idx) => {
    if (idx >= bins.length) return Promise.resolve(false)
    return new Promise((resolve) => {
      execFile(
        bins[idx],
        ['tab', 'create', '--url', url, '--focus', '--json'],
        { timeout: OPEN_SESSION_TIMEOUT_MS, maxBuffer: 256 * 1024 },
        (err, stdout) => {
          let parsed = null
          try {
            parsed = JSON.parse(String(stdout ?? ''))
          } catch {}
          if (parsed?.ok === true && !err) {
            preferredOrcaBin = bins[idx]
            resolve(true)
            return
          }
          if (err?.code === 'ENOENT') {
            if (preferredOrcaBin === bins[idx]) preferredOrcaBin = null
            resolve(tryBin(idx + 1))
            return
          }
          resolve(false)
        },
      )
    })
  }
  return tryBin(0)
}

const defaultSetOrcaTarget = (value, signal) =>
  runSidebyJsonCommand(['orca', 'target', String(value), '--yes', '--json'], signal)

const defaultSetOrcaAutoTag = (enabled, signal) =>
  runSidebyJsonCommand(['orca', 'auto-tag', enabled ? 'on' : 'off', '--yes', '--json'], signal)

const defaultTagOrcaChat = (orcaSessionId, signal) =>
  runSidebyJsonCommand(['orca', 'tag', String(orcaSessionId), '--yes', '--json'], signal)

const defaultRebindOrcaChat = (orcaSessionId, signal) =>
  runSidebyJsonCommand(['orca', 'rebind', String(orcaSessionId), 'auto', '--yes', '--json'], signal)

const defaultSearchHistory = (words, signal) =>
  bridgeListHistory({ q: words.join(' '), limit: HISTORY_LIMIT }, signal)

const defaultResumeHistory = (sessionId, account, signal, surface, lang) =>
  bridgeResumeHistory(sessionId, account, signal, surface, lang)

function clipboardPrograms() {
  if (process.platform === 'darwin') return [['pbcopy', []]]
  if (process.platform === 'win32') {
    return [
      [
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '[Console]::InputEncoding=[System.Text.Encoding]::UTF8; $t=[Console]::In.ReadToEnd(); if ($t.Length -gt 0) { Set-Clipboard -Value $t }',
        ],
      ],
      ['clip', []],
    ]
  }
  const wayland = ['wl-copy', []]
  const x11 = ['xclip', ['-selection', 'clipboard']]
  return process.env.WAYLAND_DISPLAY ? [wayland, x11] : [x11, wayland]
}

const UTF8_LOCALE = /utf-?8/i

// WHY: macOS `pbcopy` decodes stdin as MacRoman under GUI/Electron processes lacking a UTF-8 locale,
// garbling non-ASCII titles (e.g. Chinese) copied from the Orca sidebar.
export function clipboardEnv(bin, env = process.env) {
  const out = { ...env }
  if (basename(bin) !== 'pbcopy') return out
  const effective = out.LC_ALL || out.LC_CTYPE || out.LANG || ''
  if (UTF8_LOCALE.test(effective)) return out
  if (out.LC_ALL && !UTF8_LOCALE.test(out.LC_ALL)) out.LC_ALL = 'en_US.UTF-8'
  out.LC_CTYPE = 'UTF-8'
  if (!out.LANG || !UTF8_LOCALE.test(out.LANG)) out.LANG = 'en_US.UTF-8'
  return out
}

function writeWithProgram(bin, args, text) {
  return new Promise((resolve) => {
    let done = false
    let child
    try {
      child = spawn(bin, args, {
        stdio: ['pipe', 'ignore', 'ignore'],
        env: clipboardEnv(bin, process.env),
      })
    } catch {
      resolve(false)
      return
    }
    const finish = (ok) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (!ok && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      resolve(ok)
    }
    const timer = setTimeout(() => finish(false), CLIPBOARD_TIMEOUT_MS)
    timer.unref?.()
    child.once('error', () => finish(false))
    child.stdin.once('error', () => finish(false))
    child.once('exit', (code) => finish(code === 0))
    child.stdin.end(text)
  })
}

async function defaultCopyText(text) {
  for (const [bin, args] of clipboardPrograms()) {
    if (await writeWithProgram(bin, args, text)) return true
  }
  return false
}

async function defaultOpenPanel() {
  const bins = orcaBins()
  const tryBin = (idx) => {
    if (idx >= bins.length) return Promise.resolve(false)
    return new Promise((resolve) => {
      execFile(
        bins[idx],
        ['plugin', 'open', PLUGIN_KEY, '--panel', PANEL_ID, '--json'],
        { timeout: OPEN_PANEL_TIMEOUT_MS, maxBuffer: 256 * 1024 },
        (err, stdout) => {
          if (!err) {
            preferredOrcaBin = bins[idx]
            resolve(true)
            return
          }
          if (err.code === 'ENOENT' && preferredOrcaBin === bins[idx]) preferredOrcaBin = null
          let refused = null
          try {
            refused = JSON.parse(String(stdout ?? ''))?.error
          } catch {}
          // WHY: Orca answers so when no workspace is showing to put the panel beside, as on its Tasks page (seen with
          // Orca 1.4.323 on 2026-12-29); its other program would answer the same.
          const none = refused?.code === 'invalid_argument' && /workspace/i.test(String(refused.message))
          resolve(none ? 'no-workspace' : tryBin(idx + 1))
        },
      )
    })
  }
  return tryBin(0)
}

/** Orca's plugin API as the running worker holds it; null for a call that was refused or got no answer. */
let hostCall = async () => null

/** ADR-0160: whether a row of Orca's list is a folder workspace; its id says so where the row does not. */
const isFolderRow = (w) => w?.kind === 'folder' || String(w?.id ?? '').startsWith('folder:')
// WHY: Orca's plugin API lists a worktree as `identity:<key>`, which names no repository; its CLI as `<repository>::<path>`.
const repoOf = (id) =>
  id.startsWith('identity:') || !id.includes('::') ? null : id.slice(0, id.indexOf('::'))

/**
 * ADR-0160: whether a listed row can be the workspace the id `own` names, where Orca lists none under that id: its CLI
 * and its plugin API can write one workspace's id in two ways. Another workspace can stand in the same folder, so the
 * folder alone does not say it: the row has to be a worktree in the folder the id itself names, and its own id must
 * not name another repository. A folder workspace has no name but its id, and stands for no other.
 */
function standsFor(own, w, distro) {
  if (own.startsWith('folder:') || isFolderRow(w)) return false
  const theirs = repoOf(String(w.id))
  if (theirs !== null && theirs !== repoOf(own)) return false
  const path = normalizePath(cwdFromWorktreeId(own, distro))
  return Boolean(path) && normalizePath(w.path) === path
}

/**
 * ADR-0160: shows the workspace of a session that runs in WSL. Orca's own CLI cannot: it asks the Orca inside WSL, which
 * has no window. The workspace Orca itself names for the session wins, and where Orca lists it under no id, only a row
 * that `standsFor` it. Only a session without one is looked for by folder, and then never among the folder workspaces.
 * A folder listed for both sides is opened on the WSL one, and never one of another distribution.
 */
export async function showWslWorkspace(target, reveal, call, distro = activeWslDistro) {
  const own = typeof reveal?.worktreeId === 'string' ? reveal.worktreeId : ''
  if (!isHere(null, target.path, distro) || !isHere(null, own, distro)) return false
  const answer = (await call('workspace.list', { includeStatus: false }))?.workspaces
  const listed = (Array.isArray(answer) ? answer : []).filter((w) => w?.id)
  const path = normalizePath(target.path)
  const named = listed.filter((w) => w.id === own)
  const found = named.length
    ? named
    : own
      ? listed.filter((w) => standsFor(own, w, distro))
      : listed.filter((w) => path && !isFolderRow(w) && normalizePath(w.path) === path)
  const here = found.filter((w) => isHere(w.hostId, w.path, distro))
  const inWsl = here.filter((w) => w.hostId && w.hostId !== 'local')
  const side = inWsl.length ? inWsl : here
  // WHY: two rows that could both be the workspace Orca named leave it open which one is.
  const at = own && !named.length && side.length > 1 ? undefined : side[0]
  return at ? (await call('workspace.open', { workspaceId: at.id }))?.opened === true : false
}

async function defaultOpenInOrca(target, reveal) {
  const wslInfo = await resolveWslOrcaInfo()
  if (!wslInfo) return openWithCli(target)
  const showWorkspace = () => showWslWorkspace(target, reveal, hostCall)
  if (target.kind === 'workspace')
    return (await showWorkspace()) ? { ok: true } : openWithCli(target, wslInfo)
  if (target.kind === 'tab' && (await hostCall('terminal.focus', { terminalId: target.handle }))?.focused)
    return { ok: true }
  const res = await openWithCli(target, wslInfo)
  if (res.ok || res.gone) return res
  // WHY: the kind says that only the workspace is in front, so the panel does not say that the tab is.
  return (await showWorkspace()) ? { ok: true, kind: 'workspace' } : res
}

// WHY: the worker runs the Orca CLI with the handle it already holds instead of `sideby sessions open`, so a click
// does not wait for sideby to list every session again; the result is the same command the CLI runs (ADR-0113).
function openWithCli(target, wslInfo) {
  const wslEnv = wslInfo?.name ?? ''
  const envArgs = wslEnv ? ['--environment', wslEnv] : []
  const args =
    target.kind === 'tab'
      ? ['terminal', 'switch', '--terminal', target.handle, ...envArgs, '--json']
      : target.kind === 'chat'
        ? ['bot', 'chats', 'open', target.chat, '--bot', target.bot, '--focus', ...envArgs, '--json']
        : ['worktree', 'activate', '--worktree', `path:${target.path}`, ...envArgs, '--json']
  const bins = orcaBins()
  const tryBin = (idx) => {
    if (idx >= bins.length) return Promise.resolve({ ok: false, gone: false })
    return new Promise((resolve) => {
      execFile(
        bins[idx],
        args,
        { timeout: OPEN_SESSION_TIMEOUT_MS, maxBuffer: 256 * 1024 },
        (err, stdout) => {
          let parsed = null
          try {
            parsed = JSON.parse(String(stdout ?? ''))
          } catch {}
          if (parsed?.ok === true && !err) {
            preferredOrcaBin = bins[idx]
            if (wslInfo && target.kind === 'chat') {
              resolve({ ok: parsed?.result?.focused === true, gone: false })
              return
            }
            if (target.kind === 'workspace' && ['none', 'unavailable'].includes(parsed?.result?.hostWindow)) {
              resolve({ ok: false, gone: false })
              return
            }
            if (target.kind === 'tab' && parsed?.result?.focus?.navigated === false) {
              resolve({ ok: false, gone: false })
              return
            }
            resolve({ ok: true })
            return
          }
          const code = parsed?.error?.code
          const errMsg = typeof parsed?.error?.message === 'string' ? parsed.error.message : ''
          if (typeof code === 'string') {
            preferredOrcaBin = bins[idx]
            const folderUnsupported = target.kind === 'workspace' && /folder\s+workspace/i.test(errMsg)
            resolve({
              ok: false,
              gone: GONE_CODES.has(code),
              ...(folderUnsupported ? { folderUnsupported: true } : {}),
            })
            return
          }
          if (err?.code === 'ENOENT') {
            if (preferredOrcaBin === bins[idx]) preferredOrcaBin = null
            resolve(tryBin(idx + 1))
            return
          }
          resolve({ ok: false, gone: false })
        },
      )
    })
  }
  return tryBin(0)
}

// ADR-0135: only text sideby built from a skill's name.
const SKILL_CALL = /^(?:\/skill:|[/$])[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
/** WHY: with nothing kept to show, a short wait beats rows that change places when the first count is in. */
const USAGE_WAIT_MS = 1_000
/** WHY: what the user sees and types moves on, so a call that takes longer is only copied. */
const LATE_MS = 2_000
const MAX_SKILL_FOLDERS = 20
const RECENT_SKILLS = 6
async function isRunning(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  if (deps.readSessions === bridgeReadSessions && cachedSidebyExec?.kind === 'wsl') {
    return stat(`\\\\wsl.localhost\\${cachedSidebyExec.distro}\\proc\\${pid}`).then(
      () => true,
      (err) => err?.code === 'EPERM' || err?.code === 'EACCES',
    )
  }
  try {
    return process.kill(pid, 0)
  } catch (err) {
    return err?.code === 'EPERM'
  }
}
/** The call a skill is shown with where no AI in front decides: `/name`, else `$name`, else pi's long one. */
const callOf = (calls) => {
  const all = Object.values(calls)
  return all.find((c) => /^\/(?!skill:)/.test(c)) ?? all.find((c) => c[0] === '$') ?? all[0]
}
const RETURNED_AFTER_MS = 15 * 60_000
// WHY: ADR-0159: these Hosts give no state of their own, so `idle` is Orca's word that their turn ended.
const STATE_FROM_ORCA = new Set(['codex', 'grok', 'pi'])
const CHIPS_TTL_MS = 5 * 60_000
const CHIPS_RETRY_MS = 15_000
const PROJECTS_RETRY_MS = 30_000
const MAX_CHIP_PLACES = 200

/** ADR-0169: whether this AI does not see the skill by itself. Each AI can load a copy of its own, so its own word counts. */
function hidesSkill(s, family) {
  const at = s.families?.[family]
  if (!at) return false
  if (typeof at.hides === 'boolean') return at.hides
  if (at.manual === true || at.state === 'on-demand') return true
  // WHY: a sideby from before `hides` says only who keeps the skill for the user; Antigravity CLI reads just the skill's
  // own word for it, not the user's choice.
  return family === 'claude' ? Boolean(s.manual || s.manualBy) : s.manual === true
}
const skillFile = (origin) => (/[\\/]SKILL\.md$/.test(origin) ? origin : `${origin}/SKILL.md`)
const folderOf = (path) => path.replace(/[\\/]SKILL\.md$/, '').replace(/[\\/][^\\/]+$/, '')
const lookedInBy = (data, family) => data?.families?.find?.((f) => f.id === family)?.lookedIn
/** ADR-0173: only a tie within this AI's folders needs its own load order. */
function ownFile(origins, reads, ordered = false) {
  if (!Array.isArray(origins) || !Array.isArray(reads)) return undefined
  const own = origins.filter((path) => typeof path === 'string' && path && reads.includes(folderOf(path)))
  if (!ordered && own.length > 1) return ''
  return own.length ? skillFile(own[0]) : undefined
}
const SKILL_FILE_MS = 2_000

const NEEDS_NEWER = 'The installed sideby does not list skills yet. Update sideby, then restart Orca.'
async function bridgeSkills(method, params, signal, timeoutMs) {
  const b = await bridgeClient.call(method, params, { signal, timeoutMs })
  if (b.ok) return b
  const old = (b.unsupported && !b.missing) || /unknown bridge method/i.test(String(b.error ?? ''))
  return old ? { ok: false, unsupported: true, error: NEEDS_NEWER } : { ...b, unsupported: false }
}
const bridgeListSkills = (params, signal) => bridgeSkills('skills.list', params, signal, 10_000)
const bridgeSkillChips = (places, signal) => bridgeSkills('skills.chips', { places }, signal, 20_000)
async function bridgeTypeSkill(method, params, signal, timeoutMs) {
  const b = await bridgeClient.call(method, params, { signal, timeoutMs })
  if (b.ok) return b
  // WHY: a bridge that ends in the middle is not an old one: what it was typing may have gone in.
  const old = b.unsupported || /unknown bridge method/i.test(String(b.error ?? ''))
  return {
    ...b,
    unsupported: old,
    begun: Boolean(b.timeout || b.aborted || b.bridgeError) && b.error !== NO_BRIDGE,
  }
}
const bridgeSendSkill = (params, signal) => bridgeTypeSkill('skills.send', params, signal, 60_000)
const bridgeAddSkill = (params, signal) => bridgeSkills('skills.add', params, signal, 5_000)
const bridgeSkillTyped = (params) => bridgeSkills('skills.typed', params, undefined, 5_000)
const bridgeSkillUsage = (names, signal) => bridgeSkills('skills.usage', { names }, signal, 20_000)

const SIDE_MAX_CHARS = 200_000
const SIDE_MS = { ask: 90_000, models: 25_000, accounts: 20_000, capture: 125_000 }
const bridgeSide = (what, params, signal) =>
  bridgeSkills(`sidechat.${what}`, params, signal, SIDE_MS[what] ?? COMMAND_TIMEOUT_MS)

/**
 * ADR-0136: `returned` (its reply waited over 15 minutes) or `turn-finished` for a session that waits for its next prompt
 * after a turn, else null. `agentState` is Orca's word, asked only for a Host that gives no state of its own.
 */
export function followUpMoment(s, agentState, now = Date.now()) {
  const own = s?.status === 'idle' && !STATE_FROM_ORCA.has(s.family)
  const done = s?.status === 'idle' || (s?.status === 'unknown' && agentState === 'done')
  if (!done) return null
  if (s.guessed || !s.orcaTerminal) return null
  const at = Date.parse(s.lastReply?.at ?? '')
  if (!Number.isFinite(at)) return own ? null : 'turn-finished'
  return now - at >= RETURNED_AFTER_MS ? 'returned' : 'turn-finished'
}

let deps = {
  readSessions: bridgeReadSessions,
  listSkills: bridgeListSkills,
  skillUsage: bridgeSkillUsage,
  skillChips: bridgeSkillChips,
  sendSkill: bridgeSendSkill,
  addSkill: bridgeAddSkill,
  readTabs,
  readScreen: defaultReadScreen,
  listPlugins: defaultListPlugins,
  skillTyped: bridgeSkillTyped,
  side: bridgeSide,
  readOrcaCliAgents: defaultReadOrcaCliAgents,
  readOrcaChats: bridgeReadOrcaChats,
  setOrcaTarget: bridgeSetOrcaTarget,
  setOrcaAutoTag: bridgeSetOrcaAutoTag,
  setWorkflow: bridgeSetWorkflow,
  setManual: bridgeSetManual,
  platform: process.platform,
  findSideby: resolveSidebyExec,
  tagOrcaChat: bridgeTagOrcaChat,
  rebindOrcaChat: defaultRebindOrcaChat,
  launchOrcaChat: bridgeLaunchOrcaChat,
  refreshOrcaQuota: bridgeRefreshOrcaQuota,
  start: bridgeStart,
  copyText: defaultCopyText,
  openPanel: defaultOpenPanel,
  openInOrca: defaultOpenInOrca,
  openUrlInOrca: defaultOpenUrlInOrca,
  searchHistory: defaultSearchHistory,
  listHistory: bridgeListHistory,
  listHistoryProjects: bridgeListHistoryProjects,
  showHistory: bridgeShowHistory,
  resumeHistory: defaultResumeHistory,
  readMeta: bridgeReadMeta,
  startToolScan: bridgeStartToolScan,
  cancelToolScan: bridgeCancelToolScan,
  clearHistoryIndex: bridgeClearHistoryIndex,
  restartSession: bridgeRestartSession,
  handoff: bridgeHandoff,
  sendSessionMessage: bridgeSendSessionMessage,
  markSeen: bridgeMarkSeen,
  chatReplies: bridgeChatReplies,
  readOrcaBots: defaultReadOrcaBots,
  projectsOf: bridgeProjectsOf,
  ensurePanelUrl: bridgeEnsurePanelUrl,
  onBridgeEvent: bridgeClient.onEvent,
  closeBridge: bridgeClient.close,
  retryBridge: bridgeClient.again,
  otherCopy,
  readPrefs: defaultReadPrefs,
  writePrefs: defaultWritePrefs,
  pollIntervalMs: DEFAULT_POLL_MS,
  eventDebounceMs: DEFAULT_EVENT_DEBOUNCE_MS,
  eventMinGapMs: DEFAULT_EVENT_MIN_GAP_MS,
  alertDebounceMs: DEFAULT_ALERT_DEBOUNCE_MS,
  alertMinGapMs: DEFAULT_ALERT_MIN_GAP_MS,
  cliAgentsCacheMs: DEFAULT_CLI_AGENTS_CACHE_MS,
  orcaChatsCacheMs: DEFAULT_ORCA_CHATS_CACHE_MS,
  sessionsReuseMs: DEFAULT_SESSIONS_REUSE_MS,
  barSaysMs: BAR_SAYS_MS,
}

export const noSidebyResult = () => ({ sessions: [], error: NO_SIDEBY_MSG })

/**
 * ADR-0152: the key Orca installed this copy under, from `<plugins>/<key>/<hash>/src/worker.mjs`. The catalog copy is
 * `<owner>.sideby-sessions`; a folder install and a development folder are `local.sideby-sessions`.
 */
export function installedAs(url) {
  try {
    const parts = fileURLToPath(url).split(/[\\/]/)
    const key = parts.at(-4) ?? ''
    if (COPY_KEY.test(key)) return { key, root: resolve(fileURLToPath(url), '..', '..', '..', '..') }
  } catch {}
  return { key: FOLDER_KEY, root: '' }
}

function otherCopy(key = PLUGIN_KEY, root = PLUGINS_ROOT) {
  if (!root) return null
  try {
    return (
      readdirSync(root).find(
        (k) =>
          k !== key &&
          COPY_KEY.test(k) &&
          (key === FOLDER_KEY || k === FOLDER_KEY) &&
          existsSync(join(root, k, 'current')),
      ) ?? null
    )
  } catch {
    return null
  }
}

// ADR-0152, ADR-0160: whether the other copy is switched on too. The plugin changes no plugin's state; the panel says
// which copy to switch off.
const COPIES_AGAIN_MS = 5 * 60_000
// WHY: sooner while the panel says so, so the words leave soon after the user switched one off.
const COPIES_GONE_MS = 25_000
async function bothCopiesOn(signal) {
  const other = deps.otherCopy()
  const list = other ? await deps.listPlugins(signal).catch(() => null) : null
  const status = list?.find((p) => p?.pluginKey === other)?.status
  return status === 'running' || status === 'idle'
}

// ADR-0152: Orca keeps a panel's storage per copy and deletes it with the copy, so the view choices also stay here.
const prefsFile = () => join(homedir(), '.local', 'state', 'sideby', 'orca-panel.json')
async function defaultReadPrefs() {
  try {
    const kept = JSON.parse(await readFile(prefsFile(), 'utf8'))
    return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : null
  } catch {
    return null
  }
}
let prefsWrite = Promise.resolve()
function defaultWritePrefs(text) {
  prefsWrite = prefsWrite
    .then(async () => {
      const file = prefsFile()
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      const temp = `${file}.${randomUUID()}.tmp`
      await writeFile(temp, text, { mode: 0o600, flag: 'wx' })
      await rename(temp, file)
      return true
    })
    .catch(() => false)
  return prefsWrite
}

// WHY: injectable seams let worker unit tests verify matching, projection, and copy paths without
// spawning real `sideby`, `orca`, or clipboard subprocesses.
export function setWorkerDepsForTest(overrides) {
  preferredOrcaBin = null
  cachedSidebyExec = null
  sidebyExecInFlight = null
  activeWslDistro = overrides?.wslDistro ?? ''
  cachedWslOrcaEnv.clear()
  if (!overrides) bridgeClient.close()
  deps = {
    readSessions: overrides?.readSessions ?? bridgeReadSessions,
    listSkills: overrides?.listSkills ?? bridgeListSkills,
    skillUsage: overrides?.skillUsage ?? bridgeSkillUsage,
    skillChips: overrides?.skillChips ?? (overrides ? async () => ({ ok: false }) : bridgeSkillChips),
    sendSkill: overrides?.sendSkill ?? bridgeSendSkill,
    addSkill: overrides?.addSkill ?? bridgeAddSkill,
    readTabs: overrides?.readTabs ?? (overrides ? async () => null : readTabs),
    readScreen: overrides?.readScreen ?? (overrides ? async () => null : defaultReadScreen),
    listPlugins: overrides?.listPlugins ?? (overrides ? async () => null : defaultListPlugins),
    skillTyped: overrides?.skillTyped ?? (overrides ? async () => null : bridgeSkillTyped),
    side: overrides?.side ?? bridgeSide,
    readOrcaCliAgents: overrides?.readOrcaCliAgents ?? defaultReadOrcaCliAgents,
    readOrcaChats: overrides?.readOrcaChats ?? bridgeReadOrcaChats,
    setOrcaTarget: overrides?.setOrcaTarget ?? bridgeSetOrcaTarget,
    setOrcaAutoTag: overrides?.setOrcaAutoTag ?? bridgeSetOrcaAutoTag,
    setWorkflow: overrides?.setWorkflow ?? bridgeSetWorkflow,
    setManual: overrides?.setManual ?? bridgeSetManual,
    platform: overrides?.platform ?? process.platform,
    findSideby: overrides?.findSideby ?? (overrides ? async () => null : resolveSidebyExec),
    tagOrcaChat: overrides?.tagOrcaChat ?? bridgeTagOrcaChat,
    rebindOrcaChat: overrides?.rebindOrcaChat ?? defaultRebindOrcaChat,
    launchOrcaChat: overrides?.launchOrcaChat ?? bridgeLaunchOrcaChat,
    refreshOrcaQuota: overrides?.refreshOrcaQuota ?? bridgeRefreshOrcaQuota,
    start: overrides?.start ?? (overrides ? async () => ({ ok: false, unsupported: true }) : bridgeStart),
    copyText: overrides?.copyText ?? defaultCopyText,
    openPanel: overrides?.openPanel ?? (overrides ? async () => true : defaultOpenPanel),
    openInOrca: overrides?.openInOrca ?? defaultOpenInOrca,
    openUrlInOrca: overrides?.openUrlInOrca ?? defaultOpenUrlInOrca,
    searchHistory: overrides?.searchHistory ?? defaultSearchHistory,
    listHistory: overrides?.listHistory ?? bridgeListHistory,
    listHistoryProjects: overrides?.listHistoryProjects ?? bridgeListHistoryProjects,
    showHistory: overrides?.showHistory ?? bridgeShowHistory,
    resumeHistory: overrides?.resumeHistory ?? defaultResumeHistory,
    readMeta: overrides?.readMeta ?? (overrides ? async () => ({}) : bridgeReadMeta),
    startToolScan: overrides?.startToolScan ?? bridgeStartToolScan,
    cancelToolScan: overrides?.cancelToolScan ?? bridgeCancelToolScan,
    clearHistoryIndex: overrides?.clearHistoryIndex ?? bridgeClearHistoryIndex,
    restartSession: overrides?.restartSession ?? bridgeRestartSession,
    handoff: overrides?.handoff ?? bridgeHandoff,
    sendSessionMessage: overrides?.sendSessionMessage ?? bridgeSendSessionMessage,
    markSeen: overrides?.markSeen ?? bridgeMarkSeen,
    readOrcaBots: overrides?.readOrcaBots ?? (overrides ? async () => [] : defaultReadOrcaBots),
    projectsOf: overrides?.projectsOf ?? (overrides ? async () => null : bridgeProjectsOf),
    chatReplies: overrides?.chatReplies ?? (overrides ? async () => [] : bridgeChatReplies),
    ensurePanelUrl: overrides?.ensurePanelUrl ?? bridgeEnsurePanelUrl,
    onBridgeEvent: overrides?.onBridgeEvent ?? bridgeClient.onEvent,
    closeBridge: overrides?.closeBridge ?? bridgeClient.close,
    retryBridge: overrides?.retryBridge ?? bridgeClient.again,
    otherCopy: overrides?.otherCopy ?? (overrides ? () => null : otherCopy),
    readPrefs: overrides?.readPrefs ?? (overrides ? async () => null : defaultReadPrefs),
    writePrefs: overrides?.writePrefs ?? (overrides ? async () => true : defaultWritePrefs),
    pollIntervalMs: overrides?.pollIntervalMs ?? DEFAULT_POLL_MS,
    eventDebounceMs: overrides?.eventDebounceMs ?? DEFAULT_EVENT_DEBOUNCE_MS,
    eventMinGapMs: overrides?.eventMinGapMs ?? DEFAULT_EVENT_MIN_GAP_MS,
    alertDebounceMs: overrides?.alertDebounceMs ?? overrides?.eventDebounceMs ?? DEFAULT_ALERT_DEBOUNCE_MS,
    alertMinGapMs: overrides?.alertMinGapMs ?? overrides?.eventMinGapMs ?? DEFAULT_ALERT_MIN_GAP_MS,
    cliAgentsCacheMs: overrides?.cliAgentsCacheMs ?? DEFAULT_CLI_AGENTS_CACHE_MS,
    orcaChatsCacheMs: overrides?.orcaChatsCacheMs ?? DEFAULT_ORCA_CHATS_CACHE_MS,
    sessionsReuseMs: overrides?.sessionsReuseMs ?? DEFAULT_SESSIONS_REUSE_MS,
    barSaysMs: overrides?.barSaysMs ?? BAR_SAYS_MS,
  }
}

let activeCleanup = null

export default function activate(orca) {
  activeCleanup?.()

  const controller = new AbortController()
  hostCall = (method, params) =>
    orca.host.call(method, params, { signal: controller.signal }).catch(() => null)
  const disposables = []
  let lastWorkspaceId = null
  let lastWorkspaceName = null
  let lastWorkspacePath = null
  let lastElsewhere = false
  let lastPathOf = null
  let lastSnapshot = null
  let lastSnapshotJson = ''
  let lastStatusBarJson = ''
  let lastTargetBarJson = ''
  let targetBarShown = false
  let targetBarHidden = false
  let copyTargets = new Map()
  let tagTargets = new Map()
  let rebindTargets = new Map()
  let agyChats = new Map()
  let openTargets = new Map()
  let revealTargets = new Map()
  const historyTargets = new Map()
  let openAccounts = new Map()
  let liveKeys = new Set()
  let liveStatusByKey = new Map()
  let sessionProblems = []
  const resuming = new Map()
  let historySearch = null
  let inFlight = null
  let inFlightShouldPost = false
  let pendingPost = false
  let pendingRefresh = false
  let pendingForceCli = false
  let pendingForceChats = false
  let pendingNeedFullSessions = false
  let pendingHasContext = false
  let pendingContext
  let lastRawResult = null
  let lastRawResultAt = 0
  let lastRawResultFrom = 0
  let consecutiveErrors = 0
  let pollSkipRemaining = 0
  let lastRefreshEndMs = 0
  let lastCliAgents = []
  let lastCliAgentsAt = 0
  let cliAgentsReadAt = 0
  let bots = new Set()
  let botsAt = 0
  // ADR-0130: by chat id, the reply the user read, as shown. Orca stamps a chat again when it puts it to sleep, so
  // the time alone cannot tell a new reply from one already read.
  const readText = new Map()
  const markedAt = new Map()
  const lastLive = new Map()
  // ADR-0159: what Next went to, oldest first.
  let visited = []
  // WHY: a listing read before the mark was saved would show the reply the user just opened as new again.
  const openedReply = new Map()
  // ADR-0132: sessions seen running, so one that ended since its row was drawn can be resumed from that row.
  const ranHere = new Map()
  // ADR-0133: Orca ends an idle chat's program and keeps the chat open, so its session was not closed.
  let openChats
  let agentsKnown = false
  let chatTargets = new Map()
  // ADR-0172: by chat id, the row of a chat that sleeps; that row has an id of its own.
  let asleepRows = new Map()
  let chatReveals = new Map()
  // WHY: Undo names rows as they were when marked; a chat that went to sleep since has another row id.
  let lastMarked = new Map()
  let cliAgentsInvalidationGen = 0
  let lastOrcaChats = null
  let lastOrcaChatsById = null
  let lastOrcaChatsAt = 0
  let pendingOpenAgyPickerUntil = 0
  let pendingOpenSkillsUntil = 0
  let eventTimer = null
  let eventDueAt = 0
  let seenAccounts = new Map()
  const seenRefs = new Map()
  // WHY: an alias can move to another account, so the panel names an account by an id of its own. The same id after the
  // worker restarts, so a click on a row from before never goes to another account's session.
  const refOf = (account) => {
    if (!seenRefs.has(account))
      seenRefs.set(account, createHash('sha256').update(`row ${account}`).digest('hex').slice(0, 24))
    return seenRefs.get(account)
  }
  let currentSeenAt = ''
  let twoCopies = false
  let copiesAt = 0
  async function lookForCopies() {
    copiesAt = Date.now()
    const now = await bothCopiesOn(controller.signal)
    if (disposed || now === twoCopies) return
    twoCopies = now
    if (!lastSnapshot) return
    lastSnapshot = { ...lastSnapshot, twoCopies }
    orca.panels.post('sessions.updated', lastSnapshot)
  }
  // ADR-0139, ADR-0169: by place, its folder and what was last listed there: each skill's calls by Family, and the
  // copies an AI hides. What is copied comes from here, never from the panel's text.
  const skillsAt = new Map()
  // ADR-0136: follow-up skills by account and folder, read beside the list and never on its way to the panel.
  const chipsAt = new Map()
  let chipsBusy = false
  const agentStates = new Map()
  // ADR-0139: the listed sessions by their terminal, for one Orca gives no agent for; the list last shown, by folder.
  let inTerminal = new Map()
  let listedRows = []
  const shownSkills = new Map()
  let disposed = false
  const seenChatOrder = new Map()
  const eventStateById = new Map()
  // WHY: a panel drops an answer older than the one it has, and it can outlive this worker. The id tells the next worker
  // apart, whose count starts anew; a clock would not do, as it can be set back.
  const workerId = randomUUID().slice(0, 8)
  let frontReads = 0
  const inputKeys = new Map()
  let inputsSeen = 0

  function stableOrderFor(key, fallbackMs) {
    const prev = seenChatOrder.get(key)
    if (prev !== undefined) return prev
    const value = Number.isFinite(fallbackMs) ? fallbackMs : Number.MAX_SAFE_INTEGER
    seenChatOrder.set(key, value)
    return value
  }

  // WHY: evict only closed/absent Chats when bounding `seenChatOrder` so large lists (>512 visible Chats) never lose active row order (ADR-0088).
  function pruneSeenChatOrder(activeOrderById) {
    if (seenChatOrder.size <= MAX_SEEN_CHAT_ORDER) return
    for (const key of seenChatOrder.keys()) {
      if (seenChatOrder.size <= MAX_SEEN_CHAT_ORDER) break
      if (!activeOrderById.has(key)) seenChatOrder.delete(key)
    }
  }

  const askHost = (method, params) =>
    orca.host.call(method, params, { signal: controller.signal }).catch(() => null)

  /**
   * ADR-0160: a row of Orca's list as the workspace to act in. Its id and whether a WSL runtime hosts it go along, so
   * nothing later has to find it again by its folder, where another workspace can stand.
   */
  const placeOf = (w, name) => ({
    cwd: toSidebyPath(w.path),
    ...(w.kind === 'folder' ? { folder: true } : {}),
    id: w.id,
    ...(w.hostId && w.hostId !== 'local' ? { hosted: true } : {}),
    ...(typeof name === 'string' && name.trim() ? { name: name.trim() } : {}),
  })

  // WHY: the panel's copy, and the one kept from the last refresh, can be of a workspace closed or left since; a session
  // starts in the one in front at the click, or not at all.
  async function workspaceInFront() {
    if (!sideKnown()) await knowSide()
    // WHY: Orca answers null when no workspace is in front, which asking again does not change; a call that failed
    // says nothing about it.
    const ctx = await orca.host
      .call('workspace.readContext', {}, { signal: controller.signal })
      .catch(() => undefined)
    if (ctx === null) return { error: NO_WORKSPACE_MSG, none: true }
    const listed = ctx?.workspaceId
      ? await askHost('workspace.list', { includeStatus: false })
      : { workspaces: [] }
    if (!ctx || !Array.isArray(listed?.workspaces)) return { error: NO_FRONT_MSG }
    const w = listed.workspaces.find((x) => x?.id === ctx.workspaceId)
    if (typeof w?.path !== 'string' || !w.path) return {}
    if (!isHere(w.hostId, w.path)) return { error: ELSEWHERE_MSG, away: true }
    return placeOf(
      w,
      [ctx.displayName, w.name].find((n) => typeof n === 'string' && n.trim()),
    )
  }

  /** ADR-0160: the workspace a folder was named for: the only one Orca lists in it on this side, at the click. */
  async function workspaceNamed(folder) {
    if (!sideKnown()) await knowSide()
    if (!isHere(null, folder)) return { error: ELSEWHERE_MSG }
    const at = toSidebyPath(folder)
    const listed = (await askHost('workspace.list', { includeStatus: false }))?.workspaces
    const rows = (Array.isArray(listed) ? listed : []).filter(
      (w) => typeof w?.id === 'string' && isHere(w.hostId, w.path) && toSidebyPath(w.path) === at,
    )
    return rows.length === 1 ? placeOf(rows[0], rows[0].name) : { error: NOT_LISTED_MSG }
  }

  /** ADR-0160: as `workspaceInFront`, for what is sent nowhere without a folder: a workspace Orca did not list is an error. */
  async function folderInFront() {
    const at = await workspaceInFront()
    return at.error || at.cwd ? at : { error: NO_FRONT_MSG }
  }

  async function readOrcaContext(overrideContext, sessionsRead) {
    let workspaceId =
      overrideContext !== undefined
        ? typeof overrideContext?.workspaceId === 'string'
          ? overrideContext.workspaceId
          : null
        : lastWorkspaceId
    let workspaceName =
      overrideContext !== undefined
        ? typeof overrideContext?.displayName === 'string' && overrideContext.displayName.trim()
          ? overrideContext.displayName.trim()
          : null
        : lastWorkspaceName

    if (overrideContext === undefined) {
      try {
        const ctx = await orca.host.call('workspace.readContext', {}, { signal: controller.signal })
        workspaceId = typeof ctx?.workspaceId === 'string' ? ctx.workspaceId : null
        workspaceName =
          typeof ctx?.displayName === 'string' && ctx.displayName.trim() ? ctx.displayName.trim() : null
        lastWorkspaceId = workspaceId
        lastWorkspaceName = workspaceName
      } catch {
        // WHY: Orca may have no focused workspace yet; session listing still works without it.
      }
    } else {
      lastWorkspaceId = workspaceId
      lastWorkspaceName = workspaceName
    }

    let workspacePath = null
    let workspaceLocal = true
    const workspaceById = new Map()
    const workspacePaths = []
    const workspaceNames = new Map()
    const workspaceProjects = new Map()
    const folderWorkspacePaths = new Set()
    let agents = []

    const [wsListRes, agentsRes] = await Promise.all([
      orca.host
        .call('workspace.list', { includeStatus: false }, { signal: controller.signal })
        .catch(() => null),
      workspaceId
        ? orca.host.call('agents.list', { workspaceId }, { signal: controller.signal }).catch(() => null)
        : Promise.resolve(null),
    ])

    // WHY: reading the sessions finds sideby; before that a folder of any distribution would pass for one of ours. Without
    // sideby there is nothing to compare, and looking again on every poll would start programs for nothing.
    if (!sideKnown()) {
      const read = await sessionsRead.catch(() => null)
      if (read && !read.error && !sideKnown()) await knowSide()
    }

    if (Array.isArray(wsListRes?.workspaces)) {
      for (const w of wsListRes.workspaces) {
        if (typeof w?.id === 'string' && typeof w?.path === 'string' && w.path) {
          const mappedPath = toSidebyPath(w.path)
          workspaceById.set(w.id, mappedPath)
          if (isHere(w.hostId, w.path)) {
            workspacePaths.push(mappedPath)
            if (typeof w.name === 'string') workspaceNames.set(normalizePath(mappedPath), w.name.trim())
            if (typeof w.project === 'string' && w.project.trim())
              workspaceProjects.set(normalizePath(mappedPath), {
                project: `orca:${w.projectId || w.project}`,
                projectName: w.project.trim(),
              })
            if (w.kind === 'folder') folderWorkspacePaths.add(normalizePath(mappedPath))
          }
        }
      }
      const ws = wsListRes.workspaces.find((w) => w?.id === workspaceId)
      if (typeof ws?.path === 'string' && ws.path) workspacePath = toSidebyPath(ws.path)
      workspaceLocal = isHere(ws?.hostId, ws?.path)
      if (!workspaceName && typeof ws?.name === 'string' && ws.name.trim()) workspaceName = ws.name.trim()
    }
    if (Array.isArray(agentsRes?.agents)) {
      agents = agentsRes.agents
    }

    return {
      workspaceId,
      workspaceName,
      workspacePath,
      workspaceLocal,
      workspaceById,
      workspacePaths,
      workspaceNames,
      workspaceProjects,
      folderWorkspacePaths,
      agents,
    }
  }

  // ADR-0154: asked again only when a folder is new, since a folder keeps its Project and names depend on the whole set.
  // An answer that did not come leaves the ones before it, so a slow machine never renames a group on screen.
  let projectsKey = ''
  let projectsKnown = new Map()
  let projectsMissed = 0
  async function projectLookup(cwds, orcaCtx, paths) {
    const homeOf = (cwd) => deepestWorkspace(cwd, paths)
    // WHY: sideby answers for 1,000 folders at most, so the ones the sessions run in come first.
    const folders = [...new Set([...cwds.toSorted(), ...cwds.map(homeOf).sort()])]
      .filter(Boolean)
      .slice(0, 1_000)
    const key = JSON.stringify(folders)
    const retry = projectsMissed && Date.now() - projectsMissed > PROJECTS_RETRY_MS
    if (folders.length && (key !== projectsKey || retry)) {
      projectsKey = key
      // WHY: the first answer is worth a longer wait: the groups get their final names before they are shown.
      const got = await deps
        .projectsOf(folders, controller.signal, projectsKnown.size ? 2_000 : 6_000)
        .catch(() => null)
      if (got) projectsKnown = got
      projectsMissed = got ? 0 : Date.now()
    }
    // WHY: a folder workspace, such as the home folder, can hold many repositories, so it speaks only for itself.
    const inFolder = (cwd) =>
      orcaCtx.folderWorkspacePaths.has(homeOf(cwd)) && homeOf(cwd) !== normalizePath(cwd)
    const orcaProject = (cwd) => (inFolder(cwd) ? undefined : orcaCtx.workspaceProjects.get(homeOf(cwd)))
    // WHY: a sideby that runs in WSL cannot read a Windows path, and answers with the path itself.
    const unreadable = (cwd) => Boolean(activeWslDistro) && WIN_DRIVE_RE.test(normalizePath(cwd))
    const byOrca = new Map()
    const names = new Map()
    for (const [folder, p] of projectsKnown) {
      const theirs = homeOf(folder) === normalizePath(folder) ? orcaProject(folder) : undefined
      if (!theirs || p.bot || unreadable(folder)) continue
      byOrca.set(theirs.project, p)
      names.set(p.project, theirs.projectName)
    }
    return (cwd) => {
      const theirs = orcaProject(cwd)
      const own = projectsKnown.get(cwd)
      const known = own && (own.bot || !unreadable(cwd)) ? own : byOrca.get(theirs?.project)
      const folder = (!inFolder(cwd) && homeOf(cwd)) || normalizePath(cwd)
      if (!known) return theirs ?? (folder ? { project: folder, projectName: basename(folder) } : undefined)
      // WHY: a project renamed in Orca is looked for by the name its sidebar shows.
      const shown =
        names.get(known.project) ?? orcaCtx.workspaceProjects.get(normalizePath(known.project))?.projectName
      return { ...known, ...(shown ? { projectName: shown } : {}) }
    }
  }

  function agentStateOf(s, agents, cliAgents) {
    const near = agents.find((a) => a?.terminalId === s.orcaTerminal)?.state
    const told = agentStates.get(s.orcaTerminal)
    if (typeof near === 'string') return near
    if (told && told.at >= cliAgentsReadAt) return told.state
    const far = s.orcaPane && cliAgents?.find((a) => a?.paneKey === s.orcaPane)?.state
    return typeof far === 'string' ? far : (told?.state ?? '')
  }

  const placeKey = (s) => `${s.account} ${s.cwd}`
  const chipRows = (s) =>
    (chipsAt.get(placeKey(s))?.skills ?? []).map((c) => ({
      name: c.name,
      call: c.call,
      ...(c.hint ? { hint: c.hint } : {}),
      ...(c.moments ? { moments: c.moments } : {}),
      count: c.count,
      ...(Number.isInteger(c.rank) ? { rank: c.rank } : {}),
    }))

  /** WHY: after the snapshot is out; the rows get their skills in a second one, only when they changed. */
  async function readChips(waiting) {
    const due = new Map()
    for (const s of waiting) {
      const had = chipsAt.get(placeKey(s))
      if (!had || Date.now() - had.at > CHIPS_TTL_MS) due.set(placeKey(s), { account: s.account, cwd: s.cwd })
    }
    if (!due.size || chipsBusy || disposed) return
    chipsBusy = true
    const places = [...due]
    const res = await deps
      .skillChips(
        places.map(([, p]) => p),
        controller.signal,
      )
      .catch(() => null)
    chipsBusy = false
    if (disposed) return
    places.forEach(([key], i) => {
      const had = chipsAt.get(key)?.skills
      // WHY: null while it cannot be told yet, so an early empty answer is not taken for "this row has none".
      const read = res?.ok && (res.data?.known || res.data?.chips?.[i]?.skills?.length)
      const skills = read ? (res.data.chips?.[i]?.skills ?? []) : (had ?? (res?.unsupported ? [] : null))
      chipsAt.delete(key)
      // WHY: Session History may still be read after a start; ask again soon then, not in five minutes.
      const soon = res?.ok && res.data?.known ? 0 : CHIPS_TTL_MS - CHIPS_RETRY_MS
      chipsAt.set(key, { at: Date.now() - soon, skills })
    })
    while (chipsAt.size > MAX_CHIP_PLACES) chipsAt.delete(chipsAt.keys().next().value)
    if (!lastSnapshot) return
    const byRow = new Map(waiting.map((s) => [`${refOf(s.account)} ${s.sessionId}`, s]))
    let changed = false
    const sessions = lastSnapshot.sessions.map((row) => {
      const s = row.waits && byRow.get(`${row.seenRef} ${row.sessionId}`)
      if (!s || !chipsAt.get(placeKey(s))?.skills) return row
      const skills = chipRows(s)
      if (JSON.stringify(skills) === JSON.stringify(row.skills)) return row
      changed = true
      return { ...row, skills }
    })
    if (!changed) return
    lastSnapshot = { ...lastSnapshot, sessions }
    orca.panels.post('sessions.updated', lastSnapshot)
  }

  // WHY: the reply of the tab in front of the user is on their screen already (ADR-0130). `unread` is dropped from the
  // snapshot at once, and saved once per reply.
  function markCurrentSeen(sessions) {
    const cur = sessions.find((s) => s.isCurrent && s.unread)
    if (!cur) return
    cur.unread = false
    const seen = seenAccounts.get(seenKey(cur.seenRef, cur.sessionId))
    const mark = `${cur.seenRef} ${cur.sessionId} ${cur.lastReply.at}`
    if (!seen || mark === currentSeenAt) return
    currentSeenAt = mark
    if (seen.chat) readText.set(seen.chat, seen.text)
    void Promise.resolve(deps.markSeen(marksOf(seen, cur.lastReply.at), false, controller.signal)).catch(
      () => {
        currentSeenAt = ''
      },
    )
  }

  // WHY: the one place a status bar item is written, so that none of it is ever longer than Orca takes.
  const sendBar = (update) =>
    orca.host.call('statusBar.update', fitBar(update), { signal: controller.signal })

  // WHY: Orca shows nothing of what a command answers when a status bar item ran it, so the item says it itself for
  // a moment, and then its own words again. Each item has its own time, and the other one goes on as usual.
  const barHints = new Map()
  let barSeq = 0
  let chatOwnDue = false
  // WHY: Orca may fail this write too; until it took one, the words are still owed, and each list tries again.
  const putChatOwn = async () => {
    chatOwnDue = true
    try {
      await sendBar({ id: CHAT_TARGET_BAR_ID, ...CHAT_BAR_OWN, visible: true })
      chatOwnDue = false
    } catch {}
  }
  const barBack = (id) => {
    clearTimeout(barHints.get(id)?.timer)
    barHints.delete(id)
    if (id === STATUS_BAR_ID) lastStatusBarJson = ''
    else lastTargetBarJson = ''
    if (id === CHAT_TARGET_BAR_ID && !targetBarShown) void putChatOwn()
    else if (lastSnapshot) void updateStatusBar(lastSnapshot)
  }
  async function sayOnBar(id, tooltip) {
    // WHY: an item the worker hid is not on screen; one it has not written yet is, with the manifest's words.
    if (disposed || (id === CHAT_TARGET_BAR_ID && targetBarHidden)) return
    // WHY: Orca may answer a write late, or fail it. Only the hint that is still the item's own, within its time,
    // may write once more or end itself; one whose time is over, or that a later click replaced, changes nothing.
    const seq = ++barSeq
    const mine = () => !disposed && barHints.get(id)?.seq === seq
    clearTimeout(barHints.get(id)?.timer)
    const timer = setTimeout(() => mine() && barBack(id), deps.barSaysMs)
    timer.unref?.()
    barHints.set(id, { seq, timer })
    const icon = id === STATUS_BAR_ID ? 'layers' : 'agent'
    const says = { id, text: 'Open a workspace first', icon, tone: 'warning', visible: true }
    const write = (tip) =>
      sendBar({ ...says, tooltip: tip }).then(
        () => true,
        () => false,
      )
    let took = await write(tooltip)
    // WHY: Orca may count a name's characters another way than this does; the sentence alone always fits.
    if (!took && mine()) took = await write(NO_PANEL_MSG)
    if (mine()) {
      if (!took) barBack(id)
    } else if (took && !disposed && !barHints.has(id)) barBack(id)
  }

  // WHY: every way to the panel goes through here, so a click on a status bar item (`click`) learns what Orca
  // answered whichever way its command took: true, `'no-workspace'` or false.
  const showPanel = async (click) => {
    const shown = await deps.openPanel().catch(() => false)
    if (click) click.shown = shown
    return shown
  }

  // WHY: a command of a status bar item can end in many places, with the panel asked for or not on its way. Where
  // Orca had no workspace to show the panel beside, this is the one place that says so, after whatever else the
  // command has to say. `run` gets the click, which it hands on to whatever may open the panel, and answers a string
  // or `[before, name, after]`.
  const barCommand = (id, run) => async () => {
    const click = {}
    let said
    try {
      said = await run(click)
    } finally {
      if (click.shown === 'no-workspace') await sayOnBar(id, barTip(said))
    }
    const whole = Array.isArray(said) ? said.join('') : said
    if (click.shown !== 'no-workspace') return whole
    return whole ? `${whole} ${NO_PANEL_MSG}` : NO_PANEL_MSG
  }

  async function updateStatusBar(snapshot) {
    if (disposed) return
    const next = buildStatusBarUpdate(snapshot)
    const serialized = JSON.stringify(next)
    if (serialized !== lastStatusBarJson && !barHints.has(STATUS_BAR_ID)) {
      lastStatusBarJson = serialized
      try {
        await sendBar(next)
      } catch (err) {
        lastStatusBarJson = ''
        orca.log(`statusBar.update failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    const nextTarget = buildTargetBarUpdate(snapshot)
    if (barHints.has(CHAT_TARGET_BAR_ID)) return
    if (!nextTarget.visible && !targetBarShown) {
      if (chatOwnDue) await putChatOwn()
      return
    }
    const serializedTarget = JSON.stringify(nextTarget)
    if (serializedTarget === lastTargetBarJson) return
    lastTargetBarJson = serializedTarget
    try {
      await sendBar(nextTarget)
      targetBarShown = nextTarget.visible
      targetBarHidden = !nextTarget.visible
      chatOwnDue = false
    } catch (err) {
      lastTargetBarJson = ''
      orca.log(`statusBar.update failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  async function readCliAgentsCached(force) {
    const cacheMs = deps.cliAgentsCacheMs
    if (!force && cacheMs > 0 && lastCliAgentsAt > 0 && Date.now() - lastCliAgentsAt < cacheMs) {
      return lastCliAgents
    }
    const fetchedAt = Date.now()
    const startGen = cliAgentsInvalidationGen
    try {
      const list = await deps.readOrcaCliAgents(controller.signal)
      if (!disposed && !controller.signal.aborted) {
        agentsKnown = Array.isArray(list)
        lastCliAgents = agentsKnown ? list : []
        // WHY: keep cache invalidated if a sessionId-less status event arrived while this CLI query was in flight (ADR-0088).
        const stale = cliAgentsInvalidationGen !== startGen
        lastCliAgentsAt = stale ? 0 : Date.now()
        cliAgentsReadAt = fetchedAt
        if (!stale) {
          for (const [id, entry] of eventStateById) {
            if (entry.at <= fetchedAt) eventStateById.delete(id)
          }
        }
      }
      return Array.isArray(list) ? list : []
    } catch {
      agentsKnown = false
      return []
    }
  }

  async function readOrcaChatsCached(ids, titles, force) {
    const cacheMs = deps.orcaChatsCacheMs
    // WHY: match cached bindings per chat id+title so reordering sessions or closing a tab reuses the batch cache (ADR-0096).
    if (
      !force &&
      cacheMs > 0 &&
      lastOrcaChats !== null &&
      lastOrcaChatsById !== null &&
      lastOrcaChatsAt > 0 &&
      Date.now() - lastOrcaChatsAt < cacheMs
    ) {
      let allCached = true
      const bindings = new Array(ids.length)
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i]
        const hit = lastOrcaChatsById.get(id)
        if (!hit || hit.title !== (titles?.[id] ?? '')) {
          allCached = false
          break
        }
        bindings[i] = hit.binding
      }
      if (allCached) return { ...lastOrcaChats, bindings }
    }
    const res = await deps.readOrcaChats(ids, controller.signal, titles).catch(() => null)
    if (!disposed && !controller.signal.aborted && res !== null) {
      const byId = new Map()
      if (Array.isArray(res.bindings)) {
        for (let i = 0; i < ids.length; i++) {
          byId.set(ids[i], { binding: res.bindings[i], title: titles?.[ids[i]] ?? '' })
        }
      }
      lastOrcaChats = res
      lastOrcaChatsById = byId
      lastOrcaChatsAt = Date.now()
    }
    return res
  }

  async function runRefresh(postToPanels, overrideContext, forceCliAgents = false, opts = {}) {
    const forceChats = Boolean(opts.forceChats ?? forceCliAgents)
    // WHY: switching workspaces only changes workspace context/sorting, so reuse a recent session scan without spawning `sideby`.
    const canReuseSessions =
      Boolean(opts.reuseSessions) &&
      !forceCliAgents &&
      !forceChats &&
      lastRawResult !== null &&
      !lastRawResult.error &&
      deps.sessionsReuseMs > 0 &&
      Date.now() - lastRawResultAt < deps.sessionsReuseMs
    const from = canReuseSessions ? lastRawResultFrom : Date.now()
    const sessionsRead = canReuseSessions
      ? Promise.resolve(lastRawResult)
      : deps.readSessions(controller.signal, openChats)
    const [rawResult, orcaCtx, cliAgents] = await Promise.all([
      sessionsRead,
      readOrcaContext(overrideContext, sessionsRead),
      readCliAgentsCached(forceCliAgents),
    ])
    if (!disposed && !rawResult?.aborted) {
      sessionProblems = Array.isArray(rawResult?.problems) ? rawResult.problems : []
      if (!canReuseSessions) {
        lastRawResult = rawResult
        lastRawResultAt = Date.now()
        lastRawResultFrom = from
        if (rawResult?.error) {
          consecutiveErrors = Math.min(consecutiveErrors + 1, MAX_POLL_BACKOFF_STEPS)
        } else {
          consecutiveErrors = 0
          pollSkipRemaining = 0
        }
      }
    }
    if (disposed || rawResult?.aborted) {
      return (
        lastSnapshot ?? {
          sessions: [],
          workspaceName: orcaCtx.workspaceName,
          error: null,
          updatedAt: Date.now(),
        }
      )
    }
    const listed = Array.isArray(rawResult?.sessions) ? rawResult.sessions : []
    listedRows = listed.filter((x) => x && !x.guessed)
    inTerminal = new Map(listedRows.flatMap((x) => (x.orcaTerminal ? [[x.orcaTerminal, x]] : [])))
    const rawSessions = uniqueSessions(listed)
    const focusedAgentId = findFocusedAgentSessionId(orcaCtx.agents)
    const currentId = findCurrentSessionId(rawSessions, orcaCtx.agents)
    // WHY: merge fresh host `agents.list` states so Orca-only Chats reflect `agent.status.changed` immediately instead of waiting for the 60s CLI cache (ADR-0088).
    const hostAgentStateById = new Map()
    const hostAgentStateDupes = new Set()
    for (const a of orcaCtx.agents) {
      const id = stripOrcaPrefix(a?.sessionId)
      const st = typeof a?.state === 'string' ? a.state : ''
      if (!id || !st) continue
      if (hostAgentStateById.has(id)) hostAgentStateDupes.add(id)
      else hostAgentStateById.set(id, st)
    }
    for (const id of hostAgentStateDupes) hostAgentStateById.delete(id)
    const nextCopyTargets = new Map()
    const nextTagTargets = new Map()
    const nextRebindTargets = new Map()
    const nextAgyChats = new Map()
    const nextOpenTargets = new Map()
    const nextRevealTargets = new Map()
    const nextOpenAccounts = new Map()
    const nextSeenAccounts = new Map()
    const nextChatTargets = new Map()
    const nextAsleepRows = new Map()
    const nextChatReveals = new Map()
    // WHY: two Accounts may run the same session id; the list shows one row, both are running.
    const nextLiveKeys = new Set(listed.filter((s) => s?.account && s.sessionId).map(historyKey))
    const nextLiveStatusByKey = new Map()
    const liveOrcaIds = new Set()
    const orderById = new Map()
    // WHY: merge local worktree paths from `orca agent list` so active Orca worktrees still resolve even when `workspace.list` truncates (ADR-0129).
    const allWorkspacePaths = [...orcaCtx.workspacePaths]
    const seenWorkspacePaths = new Set(allWorkspacePaths.map(normalizePath).filter(Boolean))
    const allFolderPaths = new Set(orcaCtx.folderWorkspacePaths)
    const workspaceNames = new Map(orcaCtx.workspaceNames)
    if (Array.isArray(cliAgents)) {
      for (const a of cliAgents) {
        if (!isHere(a?.hostId, a?.worktreeId)) continue
        const wtPath = cwdFromWorktreeId(a?.worktreeId)
        const norm = normalizePath(wtPath)
        if (!norm) continue
        if (typeof a.workspace === 'string' && !workspaceNames.has(norm))
          workspaceNames.set(norm, a.workspace.trim())
        if (String(a?.worktreeId ?? '').startsWith('folder:')) allFolderPaths.add(norm)
        if (!seenWorkspacePaths.has(norm)) {
          seenWorkspacePaths.add(norm)
          allWorkspacePaths.push(wtPath)
        }
      }
    }

    const validRaw = rawSessions.filter((s) => typeof s?.sessionId === 'string' && s.sessionId.length > 0)
    const transcriptTimes = await Promise.all(validRaw.map((s) => readFileCreatedMs(s.transcript)))

    // WHY: collect Antigravity Chat IDs only from live `agy` sessions and local sleeping Antigravity Chats for one batch lookup (ADR-0096).
    const chatIds = []
    const chatIdSet = new Set()
    for (const s of validRaw) {
      const oid = stripOrcaPrefix(s.orcaSessionId)
      if (!oid) continue
      liveOrcaIds.add(oid)
      if (s.family === 'agy' && !chatIdSet.has(oid)) {
        chatIdSet.add(oid)
        chatIds.push(oid)
      }
    }
    const sleepingCandidates = []
    const seenSleepingIds = new Set()
    if (!rawResult?.error && Array.isArray(cliAgents)) {
      for (const a of cliAgents) {
        if (a?.kind !== 'chat' || !isHere(a.hostId, a.worktreeId)) continue
        const bareId = stripOrcaPrefix(a?.orcaSessionId)
        if (!bareId || liveOrcaIds.has(bareId) || seenSleepingIds.has(bareId)) continue
        seenSleepingIds.add(bareId)
        const isAgyChat = !a?.agent || a.agent === 'antigravity'
        sleepingCandidates.push({ agent: a, bareId, isAgyChat })
        if (isAgyChat && !chatIdSet.has(bareId)) {
          chatIdSet.add(bareId)
          chatIds.push(bareId)
        }
      }
    }

    const queriedIds = chatIds.slice(0, MAX_CHAT_BATCH)
    // WHY: forward raw titles already fetched from Orca so `sideby orca chats` skips a redundant `orca agent list` spawn (ADR-0096).
    const chatTitles = {}
    if (queriedIds.length > 0) {
      const queriedSet = new Set(queriedIds)
      if (Array.isArray(cliAgents)) {
        for (const a of cliAgents) {
          const id = stripOrcaPrefix(a?.orcaSessionId)
          if (!id || !queriedSet.has(id)) continue
          const rawTitle =
            typeof a?.title === 'string' ? a.title.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
          chatTitles[id] = rawTitle && !GENERIC_ORCA_TITLE.test(rawTitle) ? rawTitle : ''
        }
      }
      if (Array.isArray(orcaCtx.agents)) {
        for (const a of orcaCtx.agents) {
          const id = stripOrcaPrefix(a?.sessionId)
          if (!id || !queriedSet.has(id) || Object.hasOwn(chatTitles, id)) continue
          const rawTitle =
            typeof a?.title === 'string' ? a.title.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
          chatTitles[id] = rawTitle && !GENERIC_ORCA_TITLE.test(rawTitle) ? rawTitle : ''
        }
      }
    }
    const chatsInfo = !rawResult?.error ? await readOrcaChatsCached(queriedIds, chatTitles, forceChats) : null
    const bindingByOid = new Map()
    if (chatsInfo && Array.isArray(chatsInfo.bindings)) {
      for (let i = 0; i < queriedIds.length; i++) {
        if (chatsInfo.bindings[i]) bindingByOid.set(queriedIds[i], chatsInfo.bindings[i])
      }
    }

    const signedOut = new Set(
      (Array.isArray(chatsInfo?.options) ? chatsInfo.options : [])
        .filter((o) => o?.state === 'signed-out' && o.ref)
        .map((o) => o.ref),
    )
    const spare = (Array.isArray(chatsInfo?.options) ? chatsInfo.options : []).some(
      (o) => o?.ref && o.ref !== 'agy:main' && o.state !== 'signed-out' && o.state !== 'disabled',
    )
    if (chatsInfo?.chatAgySignedOut === true && spare) signedOut.add('agy:main')

    const agentByChat = new Map()
    for (const a of Array.isArray(cliAgents) ? cliAgents : [])
      if (a?.kind === 'chat' && isHere(a.hostId, a.worktreeId))
        agentByChat.set(stripOrcaPrefix(a.orcaSessionId), a)
    openChats = agentsKnown ? [...agentByChat.keys()].filter(Boolean).slice(0, 500) : undefined
    const unknownBot = [...agentByChat.values()].some(
      (a) =>
        String(a?.worktreeId ?? '').startsWith('folder:') && !bots.has(String(a?.workspace ?? '').trim()),
    )
    const botsAge = Date.now() - botsAt
    if (
      (unknownBot && (forceCliAgents || botsAge > BOTS_CACHE_MS)) ||
      (bots.size && botsAge > 10 * BOTS_CACHE_MS)
    ) {
      const names = await deps.readOrcaBots(controller.signal).catch(() => null)
      // WHY: without an answer the known bots stay, and it is asked again soon: their chats open only by name.
      botsAt = names ? Date.now() : Date.now() - BOTS_CACHE_MS + BOTS_RETRY_MS
      if (names) bots = new Set(names)
    }
    const told = [...agentByChat].flatMap(([bareId, a]) => {
      const text = typeof a?.lastAssistantMessage === 'string' ? a.lastAssistantMessage.slice(0, 1_000) : ''
      return text && Number.isFinite(a.updatedAt) && a.state === 'done'
        ? [
            {
              sessionId: bareId,
              at: new Date(a.updatedAt).toISOString(),
              text,
              ...(lastLive.has(bareId) ? { was: lastLive.get(bareId) } : {}),
            },
          ]
        : []
    })
    const replies = told.length
      ? await deps
          .chatReplies(
            told.sort((a, b) => b.at.localeCompare(a.at)),
            controller.signal,
          )
          .catch(() => [])
      : []
    const replyOf = new Map(replies.map((r) => [r.sessionId, r]))
    const toldAt = new Map([...told, ...replies.filter((r) => isoText(r.at))].map((t) => [t.sessionId, t.at]))
    const settled = []
    /** ADR-0130: whether the chat's last reply is one the user read; its mark then moves to the time Orca gives it now. */
    const wasRead = (chat, reply) => {
      // WHY: ADR-0159: with Orca's turn sideby knows which reply it is; a bot can say the same words again.
      if (!reply || reply.turn || readText.get(chat) !== reply.text) return false
      if (reply.unread) settled.push({ account: ORCA_CHATS, sessionId: chat, at: toldAt.get(chat) })
      return true
    }

    const waiting = []
    const mapped = validRaw.map((s, idx) => {
      const oid = stripOrcaPrefix(s.orcaSessionId)
      const rawAccount =
        (typeof s?.accountLabel === 'string' && s.accountLabel.trim()) ||
        (typeof s?.account === 'string' && s.account.trim()) ||
        ''
      const b = s.family === 'agy' && oid ? bindingByOid.get(oid) : undefined
      let accountBadge = ''
      let bindingState = ''
      let canTag = false
      let tagKey = ''
      if (s.family === 'agy') {
        if (b?.state === 'bound') {
          // WHY: a Chat given another Account still runs in the old one until it starts again.
          const moved = b.account && s.account && b.account !== s.account
          accountBadge = (!moved && b.accountLabel) || rawAccount
          bindingState = 'bound'
          canTag = !moved && Boolean(b.canTag)
        } else if (b?.state === 'bound-disabled') {
          accountBadge = `${b.accountLabel || b.account || rawAccount} (disabled)`
          bindingState = 'bound-disabled'
        } else if (b?.state === 'bound-missing') {
          accountBadge = `${b.account || 'Missing'} (${b.missingReason || 'missing'})`
          bindingState = 'bound-missing'
        } else if (b?.state === 'pre-existing') {
          accountBadge = rawAccount || 'Pre-existing'
          bindingState = 'pre-existing'
        } else if (rawAccount) {
          accountBadge = rawAccount
          bindingState = 'bound'
        }
      }
      const near = openTargetFor(s, allWorkspacePaths)
      const matchedAgent = oid ? agentByChat.get(oid) : undefined
      const botChat = botChatTarget(matchedAgent, oid, bots)
      const openTarget = near?.kind === 'tab' ? near : botChat || near
      // WHY: a terminal can stand in a folder of another workspace than its own, and Orca says whose pane it is. Once
      // it does, the folder says nothing: a pane of a workspace elsewhere opens none here (ADR-0160).
      const panes =
        openTarget?.kind === 'tab' && s.orcaPane && Array.isArray(cliAgents)
          ? cliAgents.filter((a) => a?.paneKey === s.orcaPane && a.worktreeId)
          : []
      const paneAgent = panes.find((a) => isHere(a.hostId, a.worktreeId))
      const own = paneAgent?.worktreeId
      const reveal = revealTargetFor(panes.length ? paneAgent : matchedAgent)
      if (openTarget) {
        const at =
          openTarget.kind !== 'tab'
            ? ''
            : panes.length
              ? normalizePath(cwdFromWorktreeId(own) || orcaCtx.workspaceById.get(own))
              : deepestWorkspace(s.cwd, allWorkspacePaths)
        // WHY: a workspace Orca named is a folder by its id; a path can be that of another one.
        const inFolder = own ? String(own).startsWith('folder:') : allFolderPaths.has(at)
        if (at && !inFolder) {
          // WHY: a tab Orca does not show leaves the workspace it is in, which is then opened by its folder.
          nextOpenTargets.set(s.sessionId, { ...openTarget, path: at })
        } else if (openTarget.kind === 'workspace' && allFolderPaths.has(normalizePath(openTarget.path))) {
          nextOpenTargets.set(s.sessionId, { ...openTarget, isFolder: true })
        } else {
          nextOpenTargets.set(s.sessionId, openTarget)
        }
        if (reveal && !(own && inFolder)) nextRevealTargets.set(s.sessionId, reveal)
      }
      const spokeInGroup = GROUP_CHAT.test(oid)
      const panelSession = toPanelSession(spokeInGroup ? { ...s, unread: undefined } : s, {
        openKind: panelKind(openTarget),
        isCurrent: currentId !== null && s.sessionId === currentId,
        inWorkspace: isInWorkspacePath(s.cwd, orcaCtx.workspaceLocal && orcaCtx.workspacePath),
        workspaceName: orcaCtx.workspaceName,
        agentTitle: findMatchedAgentTitle(s, orcaCtx.agents),
        accountBadge,
        bindingState,
        canTag,
        ...(canTag && oid ? { tagKey: s.sessionId } : {}),
      })
      if (botChat) {
        panelSession.bot = true
        panelSession.place = String(matchedAgent?.workspace ?? '').trim()
      }
      if (oid) panelSession.chat = true
      if (oid && s.family === 'agy') nextAgyChats.set(s.sessionId, oid)
      const sole = s.orcaTerminal && listed.filter((x) => x?.orcaTerminal === s.orcaTerminal).length === 1
      const moment =
        sole && s.account && s.cwd
          ? followUpMoment(s, agentStateOf(s, orcaCtx.agents, cliAgents ?? undefined))
          : null
      if (moment) {
        panelSession.waits = moment
        // WHY: absent until they were read once, so the row keeps a line for them.
        if (chipsAt.get(placeKey(s))?.skills) panelSession.skills = chipRows(s)
        waiting.push(s)
      }
      // WHY: Orca's sidebar shows the workspace by this name, so the user looks for it here; a folder's own name adds nothing.
      const home = normalizePath(deepestWorkspace(s.cwd, allWorkspacePaths))
      const place = workspaceNames.get(home)
      if (place && place !== basename(home)) panelSession.place = place
      // WHY: a session whose record cannot be read has no reply of its own; Orca still tells the chat's.
      const told = s.transcript || panelSession.status !== 'idle' ? undefined : replyOf.get(oid)
      if (told)
        Object.assign(
          panelSession,
          attentionFields(
            {
              lastReply: { text: told.text, at: toldAt.get(oid) },
              ...(spokeInGroup || s.run ? {} : { unread: !wasRead(oid, told) && told.unread }),
            },
            panelSession.status,
          ),
        )
      if (oid && panelSession.unread === false) {
        readText.set(oid, panelSession.lastReply.text)
        wasRead(oid, replyOf.get(oid))
      } else if (oid && panelSession.unread) readText.delete(oid)
      if (typeof s.account === 'string' && s.account) {
        panelSession.seenRef = refOf(s.account)
        nextSeenAccounts.set(seenKey(panelSession.seenRef, s.sessionId), {
          // WHY: `told` has Orca's time, later than the record's, so it is marked under the chat only.
          ...(told ? {} : { account: s.account }),
          sessionId: s.sessionId,
          chat: oid,
          text: panelSession.lastReply?.text,
          at: panelSession.lastReply?.at,
          ...(isoText(s.orcaTurnAt) ? { turnAt: s.orcaTurnAt } : {}),
        })
        if (oid && !told && panelSession.lastReply?.at)
          lastLive.set(oid, {
            account: s.account,
            sessionId: s.sessionId,
            at: panelSession.lastReply.at,
            text: panelSession.lastReply.text,
          })
        const hk = historyKey(s)
        if (openTarget) nextOpenAccounts.set(s.sessionId, s.account)
        nextLiveKeys.add(hk)
        nextLiveStatusByKey.set(hk, { status: panelSession.status, openKind: panelKind(openTarget) ?? '' })
      }
      if (canTag && oid) {
        tagKey = panelSession.sessionId
        nextTagTargets.set(tagKey, {
          orcaSessionId: oid,
          accountLabel: b?.accountLabel || rawAccount,
        })
      }
      // WHY: sort by conversation creation time ascending (matching left-to-right tab opening order)
      // so rows never jump around while background chats produce output (ADR-0088).
      const fixedMs = transcriptTimes[idx] || Date.parse(s.startedAt ?? '')
      const createdMs = fixedMs || stableOrderFor(panelSession.sessionId, Date.parse(s.updatedAt ?? ''))
      orderById.set(panelSession.sessionId, createdMs)
      nextCopyTargets.set(panelSession.sessionId, {
        idText: panelSession.sessionId,
        referenceText: typeof s?.reference === 'string' ? s.reference : '',
        label: panelSession.label,
      })
      if (s.continueCommand) panelSession.canResume = true
      if (typeof s.account === 'string' && s.account) {
        const ranKey = seenKey(refOf(s.account), s.sessionId)
        const twice =
          ranHere.get(ranKey)?.twice || listed.filter((x) => x?.sessionId === s.sessionId).length > 1
        ranHere.delete(ranKey)
        ranHere.set(ranKey, {
          raw: s,
          chat: oid,
          twice,
          row: {
            key: historyKey(s),
            sessionId: s.sessionId,
            title: panelSession.title,
            ...(panelSession.family ? { family: panelSession.family } : {}),
          },
        })
        if (ranHere.size > MAX_RAN_HERE) ranHere.delete(ranHere.keys().next().value)
      }
      return panelSession
    })

    // WHY: Orca sleeps idle Antigravity Chat `agy acp` processes while keeping the tab open in `orca agent list`.
    // Include local sleeping Chats so open tabs stay visible and copyable even before sending a wake-up message (ADR-0088).
    for (const { agent: a, bareId, isAgyChat } of sleepingCandidates) {
      const wsPath =
        cwdFromWorktreeId(a?.worktreeId) ||
        (typeof a?.worktreeId === 'string' ? (orcaCtx.workspaceById.get(a.worktreeId) ?? '') : '')
      const inWs =
        (typeof a?.worktreeId === 'string' &&
          orcaCtx.workspaceId !== null &&
          a.worktreeId === orcaCtx.workspaceId) ||
        isInWorkspacePath(wsPath, orcaCtx.workspaceLocal && orcaCtx.workspacePath)
      const b = isAgyChat ? bindingByOid.get(bareId) : undefined
      let accountOverride = ''
      let accountBadge = ''
      let bindingState = ''
      let canTag = false
      if (b?.state === 'bound') {
        accountOverride = b.accountLabel || b.account || ''
        accountBadge = accountOverride
        bindingState = 'bound'
        canTag = Boolean(b.canTag)
      } else if (b?.state === 'bound-disabled') {
        accountOverride = b.accountLabel || b.account || ''
        accountBadge = `${accountOverride || 'Disabled'} (disabled)`
        bindingState = 'bound-disabled'
      } else if (b?.state === 'bound-missing') {
        accountBadge = `${b.account || 'Account'} (${b.missingReason || 'missing'})`
        bindingState = 'bound-missing'
      } else if (b?.state === 'pre-existing') {
        accountBadge = 'Pre-existing'
        bindingState = 'pre-existing'
      } else if (isAgyChat && chatsInfo && (Number(chatsInfo.agyAccountCount) || 0) > 1) {
        accountBadge = 'Unbound'
        bindingState = 'unbound'
      }
      const entry = sleepingChatToPanelEntry(a, {
        workspacePath: wsPath,
        inWorkspace: inWs,
        isCurrent: currentId === null && focusedAgentId !== null && bareId === focusedAgentId,
        stateOverride: hostAgentStateById.get(bareId) ?? eventStateById.get(bareId)?.state,
        accountOverride,
        accountBadge,
        bindingState,
        canTag,
      })
      if (!entry) continue
      const row = entry.panelSession
      const reply = replyOf.get(bareId)
      if (reply)
        Object.assign(
          row,
          attentionFields(
            {
              lastReply: { text: reply.text, at: toldAt.get(bareId) },
              ...(GROUP_CHAT.test(bareId) || row.status !== 'sleeping'
                ? {}
                : { unread: !wasRead(bareId, reply) && reply.unread }),
            },
            row.status,
          ),
        )
      row.seenRef = refOf(ORCA_CHATS)
      nextSeenAccounts.set(seenKey(row.seenRef, row.sessionId), {
        chat: bareId,
        text: row.lastReply?.text,
        at: row.lastReply?.at,
        ...(reply?.turn && row.lastReply?.at ? { turnAt: row.lastReply.at } : {}),
      })
      if (row.status === 'needs-you' && a.updatedAt > 0 && a.updatedAt < 8e15)
        row.updatedAt = new Date(a.updatedAt).toISOString()
      mapped.push(row)
      nextAsleepRows.set(bareId, row.sessionId)
      const botChat = botChatTarget(a, bareId, bots)
      const reveal = revealTargetFor(a)
      if (botChat) {
        row.bot = true
        row.place = String(a.workspace).trim()
        row.openKind = panelKind(botChat)
        nextOpenTargets.set(row.sessionId, botChat)
        nextChatTargets.set(bareId, botChat)
        if (reveal) {
          nextRevealTargets.set(row.sessionId, reveal)
          nextChatReveals.set(bareId, reveal)
        }
      } else if (row.cwd) {
        const wsTargetPath =
          deepestWorkspace(entry.panelSession.cwd, allWorkspacePaths) || entry.panelSession.cwd
        const isFolder =
          String(a?.worktreeId ?? '').startsWith('folder:') || allFolderPaths.has(normalizePath(wsTargetPath))
        nextOpenTargets.set(entry.panelSession.sessionId, {
          kind: 'workspace',
          path: wsTargetPath,
          ...(isFolder ? { isFolder: true } : {}),
        })
        if (reveal) nextRevealTargets.set(entry.panelSession.sessionId, reveal)
      }
      // WHY: freeze each Orca-only Chat's initial sort key across refreshes so background `updatedAt` ticks never shift rows under the cursor (ADR-0088).
      const sleepCreated = stableOrderFor(
        entry.panelSession.sessionId,
        typeof a?.updatedAt === 'number' && Number.isFinite(a.updatedAt)
          ? a.updatedAt
          : Number.MAX_SAFE_INTEGER,
      )
      orderById.set(entry.panelSession.sessionId, sleepCreated)
      nextCopyTargets.set(entry.panelSession.sessionId, entry.copyTarget)
      if (entry.panelSession.family === 'agy') {
        entry.panelSession.chat = true
        nextAgyChats.set(entry.panelSession.sessionId, bareId)
      }
      // ADR-0166: only a Chat whose Account is off or gone cannot start; this is its way out.
      if (
        bindingState === 'bound-disabled' ||
        bindingState === 'bound-missing' ||
        signedOut.has(bindingState === 'pre-existing' ? 'agy:main' : b?.account)
      ) {
        entry.panelSession.canRebind = true
        nextRebindTargets.set(entry.panelSession.sessionId, bareId)
      }
      if (canTag) {
        nextTagTargets.set(entry.panelSession.sessionId, {
          orcaSessionId: bareId,
          accountLabel: accountBadge,
        })
      }
    }

    const lookup = await projectLookup(
      [...mapped.map((s) => s.cwd), orcaCtx.workspaceLocal && orcaCtx.workspacePath].filter(Boolean),
      orcaCtx,
      allWorkspacePaths,
    )
    for (const row of mapped) {
      const at = orderById.get(row.sessionId)
      if (at > 0 && at < 8e15) row.startedAt = new Date(at).toISOString()
      const p = lookup(row.cwd)
      if (!p) continue
      row.project = p.project
      row.projectName = p.projectName
      if (p.bot) {
        row.bot = true
        row.place ||= p.bot
      }
    }
    const here = orcaCtx.workspacePath && orcaCtx.workspaceLocal ? lookup(orcaCtx.workspacePath) : undefined

    pruneSeenChatOrder(orderById)
    const sessions = sortSessions(mapped, orderById)
    copyTargets = nextCopyTargets
    tagTargets = nextTagTargets
    rebindTargets = nextRebindTargets
    agyChats = nextAgyChats
    openTargets = nextOpenTargets
    revealTargets = nextRevealTargets
    openAccounts = nextOpenAccounts
    seenAccounts = nextSeenAccounts
    chatTargets = nextChatTargets
    asleepRows = nextAsleepRows
    chatReveals = nextChatReveals
    if (settled.length) {
      for (const m of settled) markedAt.set(m.sessionId, m.at)
      void Promise.resolve(deps.markSeen(settled, false, controller.signal)).catch(() => {})
    }
    markCurrentSeen(sessions)
    liveKeys = nextLiveKeys
    liveStatusByKey = nextLiveStatusByKey
    // WHY: one lookup that failed must not take the Antigravity list away; the last answer stays.
    const chatsKnown = chatsInfo ?? lastOrcaChats
    const orcaChat =
      chatsKnown && !rawResult?.error ? projectOrcaChat(chatsKnown) : { supported: false, agyAccountCount: 0 }
    // WHY: a listing begun after the mark was saved says it all, also that the user made the reply new again elsewhere.
    for (const [k, o] of openedReply) if (o.saved && o.saved <= from) openedReply.delete(k)
    const workspaceElsewhere = Boolean(orcaCtx.workspacePath) && !orcaCtx.workspaceLocal
    const snapshot = withNext({
      sessions,
      workspaceName: orcaCtx.workspaceName,
      workspacePath: orcaCtx.workspacePath ?? null,
      workspaceId: orcaCtx.workspaceId ?? null,
      ...(workspaceElsewhere ? { workspaceElsewhere } : {}),
      ...(here ? { project: here.project } : {}),
      orcaChat,
      error: typeof rawResult?.error === 'string' ? rawResult.error : null,
      ...(rawResult?.error === NO_SIDEBY_MSG ? { missing: true } : {}),
      ...(twoCopies ? { twoCopies } : {}),
      updatedAt: Date.now(),
    })
    // WHY: the bridge stops trying once sideby is missing; the user has installed it since.
    if (lastSnapshot?.missing && !snapshot.missing) deps.retryBridge()
    lastWorkspacePath = orcaCtx.workspacePath ?? null
    lastElsewhere = workspaceElsewhere
    lastPathOf = orcaCtx.workspaceId ?? null
    const contentKey = JSON.stringify({
      sessions: snapshot.sessions,
      workspaceName: snapshot.workspaceName,
      workspacePath: snapshot.workspacePath ?? null,
      workspaceId: snapshot.workspaceId,
      workspaceElsewhere,
      project: snapshot.project ?? null,
      orcaChat: snapshot.orcaChat,
      next: snapshot.next ?? null,
      error: snapshot.error,
      twoCopies,
    })
    const changed = contentKey !== lastSnapshotJson
    lastSnapshot = snapshot
    lastSnapshotJson = contentKey
    await updateStatusBar(snapshot)
    if ((postToPanels || inFlightShouldPost) && changed && !disposed) {
      orca.panels.post('sessions.updated', snapshot)
    }
    void readChips(waiting)
    return snapshot
  }

  function consumeEventTimer() {
    if (!eventTimer) return false
    clearTimeout(eventTimer)
    eventTimer = null
    return true
  }

  async function refresh(postToPanels, overrideContext, forceCliAgents = false, opts = {}) {
    const forceChats = Boolean(opts.forceChats ?? forceCliAgents)
    const fullScan = !opts.reuseSessions || forceCliAgents || forceChats
    if (inFlight) {
      // WHY: non-forced callers (e.g. startup `sessions.list`) join the active refresh without clearing a pending status event timer.
      if (opts.joinInFlight && !forceCliAgents && !forceChats && overrideContext === undefined) {
        if (postToPanels) inFlightShouldPost = true
        return inFlight
      }
      const hadEvent = fullScan && consumeEventTimer()
      if (!pendingRefresh) {
        pendingNeedFullSessions = false
        pendingHasContext = false
        pendingContext = undefined
      }
      pendingRefresh = true
      pendingPost = pendingPost || postToPanels || hadEvent
      pendingForceCli = pendingForceCli || forceCliAgents
      pendingForceChats = pendingForceChats || forceChats
      if (fullScan) pendingNeedFullSessions = true
      if (overrideContext !== undefined) {
        pendingHasContext = true
        pendingContext = overrideContext
      }
      await inFlight
      if (disposed) {
        return (
          lastSnapshot ?? {
            sessions: [],
            workspaceName: lastWorkspaceName,
            error: null,
            updatedAt: Date.now(),
          }
        )
      }
      // WHY: another waiter already started the scan asked for here; the last snapshot is older than the request.
      if (!pendingRefresh && inFlight) return inFlight
      if (!pendingRefresh) {
        return (
          lastSnapshot ?? {
            sessions: [],
            workspaceName: lastWorkspaceName,
            error: null,
            updatedAt: Date.now(),
          }
        )
      }
      const nextPost = pendingPost
      const nextForceCli = pendingForceCli
      const nextForceChats = pendingForceChats
      const nextReuseSessions = !pendingNeedFullSessions && !nextForceCli && !nextForceChats
      const nextContext = pendingHasContext ? pendingContext : undefined
      pendingRefresh = false
      pendingPost = false
      pendingForceCli = false
      pendingForceChats = false
      pendingNeedFullSessions = false
      pendingHasContext = false
      pendingContext = undefined
      return refresh(nextPost, nextContext, nextForceCli, {
        forceChats: nextForceChats,
        reuseSessions: nextReuseSessions,
      })
    }
    // WHY: consume a pending debounced status event only when this refresh actually re-reads session state.
    const effectivePost = postToPanels || (fullScan && consumeEventTimer())
    if (forceCliAgents) {
      consecutiveErrors = 0
      pollSkipRemaining = 0
    }
    inFlightShouldPost = effectivePost
    inFlight = runRefresh(effectivePost, overrideContext, forceCliAgents, {
      forceChats,
      reuseSessions: Boolean(opts.reuseSessions),
    }).finally(() => {
      lastRefreshEndMs = Date.now()
      inFlight = null
      inFlightShouldPost = false
    })
    return inFlight
  }

  // WHY: `agent.status.changed` fires rapidly across concurrent Chats; debounce and enforce a minimum gap so
  // background status churn never turns 15 s polling into a back-to-back subprocess loop (ADR-0088). Do NOT pass
  // `joinInFlight` so an event arriving after an active refresh already read sessions queues one coalesced follow-up.
  function scheduleEventRefresh(alert = false) {
    if (disposed) return
    const gapMs = alert ? deps.alertMinGapMs : deps.eventMinGapMs
    const elapsed = lastRefreshEndMs > 0 ? Date.now() - lastRefreshEndMs : gapMs
    const waitMs = Math.max(alert ? deps.alertDebounceMs : deps.eventDebounceMs, gapMs - elapsed, 0)
    if (eventTimer) {
      if (Date.now() + waitMs >= eventDueAt) return
      clearTimeout(eventTimer)
      eventTimer = null
    }
    eventDueAt = Date.now() + waitMs
    if (waitMs === 0) {
      void refresh(true, undefined, false)
      return
    }
    eventTimer = setTimeout(() => {
      eventTimer = null
      if (!disposed) void refresh(true, undefined, false)
    }, waitMs)
    eventTimer.unref?.()
  }

  // WHY: rows of an earlier answer can still be on screen, so the oldest leave only at the cap, never on a new list.
  function recordHistoryTarget(raw, row) {
    historyTargets.delete(row.key)
    if (historyTargets.size >= MAX_HISTORY_TARGETS) {
      const oldest = historyTargets.keys().next().value
      if (oldest !== undefined) historyTargets.delete(oldest)
    }
    historyTargets.set(row.key, {
      row,
      account: typeof raw?.account === 'string' ? raw.account : '',
      reference: typeof raw?.reference === 'string' ? raw.reference : '',
      continueCommand: typeof raw?.continueCommand === 'string' ? raw.continueCommand : '',
    })
  }

  // ADR-0133: `ended` rows come from a listing newer than `liveKeys`, which can be 30 s old.
  function projectHistoryRows(rawList, ended = false) {
    const rows = []
    const liveInfo = ended ? {} : { liveKeys, liveStatusByKey }
    for (const r of rawList) {
      const row = toPanelHistoryRow(r, openTargets, openAccounts, liveInfo)
      if (!row) continue
      if (
        row.action === 'resume' &&
        !row.botChat &&
        Date.now() - (resuming.get(row.key)?.at ?? 0) < RESUME_GUARD_MS
      )
        Object.assign(row, { action: 'started', hasTab: Boolean(resuming.get(row.key)?.handle) })
      if (r.account) row.seenRef = refOf(r.account)
      recordHistoryTarget(r, row)
      rows.push(row)
    }
    return rows
  }

  let historyListAbort = null
  let cachedMeta = null
  let cachedMetaAt = 0
  async function readMetaCached() {
    if (cachedMeta && Date.now() - cachedMetaAt < 60_000) return cachedMeta
    const res = await deps.readMeta(controller.signal).catch(() => null)
    if (res?.ok && res.data) {
      cachedMeta = {
        families: Array.isArray(res.data.families) ? res.data.families : [],
        accounts: Array.isArray(res.data.accounts) ? res.data.accounts : [],
        // WHY: absent, it is not known, and what the panels kept stays.
        language: typeof res.data.language === 'string' ? res.data.language : '',
      }
      cachedMetaAt = Date.now()
      return cachedMeta
    }
    return cachedMeta ?? { families: [], accounts: [] }
  }

  // ADR-0150: the side answers this worker's bridge writes, by chat; an answer started elsewhere sends no events here.
  const sideAnswers = new Map()
  const sideEnded = new Set()
  let sideAsks = 0
  const retryBridge = () => {
    // WHY: the bridge runs the answers, so ending it to look for a newer sideby would cut them off.
    if (!sideAnswers.size && !sideAsks) deps.retryBridge()
  }
  function onSideEvent(ev) {
    if (ev.event === 'bridge.ended') {
      // WHY: an old bridge can end after its successor took over, whose answers go on.
      const lost = [...sideAnswers].flatMap(([chat, a]) => (a.bridge === ev.bridge ? [chat] : []))
      for (const chat of lost) sideAnswers.delete(chat)
      if (lost.length) orca.panels.post('sidechat.lost', { chats: lost })
      return
    }
    const { chat, turn, n, at, text, stage, end, type, step, oldest, stepsLeftOut, ask } = ev
    // ADR-0163: what the answer did, or what it waits for; an ask of null is news too.
    if (type)
      return orca.panels.post('sidechat.progress', {
        type,
        chat,
        turn,
        n,
        ...(type === 'ask' ? { ask } : {}),
        ...(step ? { step } : {}),
        // WHY: steps can also go without a new one; an older sideby says nothing of it.
        ...(oldest ? { oldest } : {}),
        ...(stepsLeftOut === undefined ? {} : { stepsLeftOut }),
      })
    if (end) {
      if (sideAnswers.get(chat)?.turn === turn) sideAnswers.delete(chat)
      // WHY: a short answer can end before the reply that names its turn is handled.
      else sideEnded.add(turn)
      if (sideEnded.size > 50) sideEnded.delete(sideEnded.values().next().value)
    }
    const more = { ...(stage ? { stage } : {}), ...(end ? { end } : {}) }
    orca.panels.post('sidechat.progress', { chat, turn, n, at, text, ...more })
  }

  const unsubBridge = deps.onBridgeEvent((ev) => {
    if (disposed) return
    if (ev?.event === 'sidechat.progress' || ev?.event === 'bridge.ended') return onSideEvent(ev)
    if (ev?.event !== 'tools.progress') return
    const rawHits = Array.isArray(ev.hits) ? ev.hits : []
    const hits = projectHistoryRows(rawHits, ev.closed === true)
    orca.panels.post('history.tools', {
      job: typeof ev.job === 'string' ? ev.job : '',
      ...(Number.isInteger(ev.tag) ? { tag: ev.tag } : {}),
      done: Number(ev.done) || 0,
      total: Number(ev.total) || 0,
      hits,
      finished: Boolean(ev.finished),
      cancelled: Boolean(ev.cancelled),
      ...(typeof ev.error === 'string' ? { error: ev.error } : {}),
    })
  })
  disposables.push({ dispose: unsubBridge })

  orca.panels.handle('bootstrap', async () => {
    const [snapshot, meta] = await Promise.all([
      lastSnapshot && Date.now() - lastSnapshot.updatedAt < FRESH_SNAPSHOT_MS
        ? Promise.resolve(lastSnapshot)
        : refresh(false, undefined, false, { joinInFlight: true }),
      readMetaCached(),
    ])
    const openAgyPicker = pendingOpenAgyPickerUntil > Date.now()
    if (openAgyPicker) pendingOpenAgyPickerUntil = 0
    const openSkills = pendingOpenSkillsUntil > Date.now()
    pendingOpenSkillsUntil = 0
    return {
      snapshot,
      meta,
      ...(lastWorkspacePath ? { workspacePath: lastWorkspacePath } : {}),
      ...(openAgyPicker ? { openAgyPicker: true } : {}),
      ...(openSkills ? { openSkills: true } : {}),
    }
  })

  /** ADR-0160: whether a workspace the last refresh did not see yet is elsewhere; one Orca does not list counts as that. */
  async function isAway(id) {
    const listed = await orca.host
      .call('workspace.list', { includeStatus: false }, { signal: controller.signal })
      .catch(() => null)
    const w = listed?.workspaces?.find?.((x) => x?.id === id)
    return !w || !isHere(w.hostId, w.path)
  }

  /** ADR-0139: what is in front right now, the AI in it, and the folder of the workspace in front. */
  async function lookFront(forSkill = false) {
    const readSeq = ++frontReads
    if (!sideKnown()) await knowSide()
    const ctx = await orca.host
      .call('workspace.readContext', {}, { signal: controller.signal })
      .catch(() => null)
    const wsId = ctx?.workspaceId
    // WHY: Orca does not answer this for a workspace that lives in WSL; a click there copies (ADR-0160).
    const tabs = wsId ? await deps.readTabs(wsId) : null
    const front = frontOf(
      tabs,
      (ctx?.terminals ?? []).map((t) => t?.id),
    )
    // WHY: the listing can be 30 s old, and where its program has ended a shell would get the keys.
    const found = inTerminal.get(front.terminal)
    const listed = found && (await isRunning(found.pid)) ? found : undefined
    // WHY: the last path is of the workspace before this one until the next refresh is through.
    const same = lastPathOf === (ctx?.workspaceId ?? null)
    // WHY: a folder elsewhere can have the same path as one here, whose skills are not its own (ADR-0160).
    const away = same ? lastElsewhere || !lastWorkspacePath : await isAway(wsId)
    const folder = away ? '' : cwdFromWorktreeId(tabs?.worktree) || (same && lastWorkspacePath) || ''
    // WHY: a restored Codex tab can have no status. A launch or title outlives the process and cannot authorize keys.
    const restored =
      forSkill &&
      !away &&
      front.codexRun &&
      front.agent === undefined &&
      !listed &&
      orca.host.has?.('terminal.confirmCodex') &&
      (
        await hostCall('terminal.confirmCodex', {
          terminalId: front.terminal,
          incarnationId: front.codexRun,
        })
      )?.confirmed === true
    const family = normalizeFamily(restored ? 'codex' : (front.agent ?? listed?.family))
    const own = normalizeFamily(listed?.family) === family ? listed : undefined
    return {
      ...front,
      // WHY: Orca shows a workspace but does not say its tabs; the panel says so, or every click would quietly only copy.
      cutOff: Boolean(wsId) && !tabs,
      family,
      account: own?.account,
      asks: front.agent === undefined ? own?.status === 'needs-you' : front.asks,
      cwd: own?.cwd || folder,
      folder,
      place: folder || wsId || '',
      tabId: tabs?.activeTabId,
      lost: !ctx,
      workspace: typeof ctx?.displayName === 'string' ? ctx.displayName.trim() : '',
      readSeq,
    }
  }
  /** WHY: the panel only needs to know whether this is still the same input. Orca's ids stay here. */
  function inputKey(parts) {
    const key = JSON.stringify(parts)
    if (!inputKeys.has(key)) {
      inputKeys.set(key, `${workerId}-${++inputsSeen}`)
      if (inputKeys.size > MAX_SEEN_CHAT_ORDER) inputKeys.delete(inputKeys.keys().next().value)
    }
    return inputKeys.get(key)
  }
  const chatKeyOf = ({ kind, place, tabId, pane }) =>
    kind === 'chat' ? inputKey([kind, place, tabId, pane]) : ''
  const terminalKeyOf = ({ kind, place, tabId, terminal, family, codexRun }) =>
    kind === 'terminal' && terminal ? inputKey([kind, place, tabId, terminal, family, codexRun]) : ''
  /** What the panel hears about the place in front. */
  const inFrontOf = (at) => ({
    family: at.family,
    chat: at.kind === 'chat',
    terminal: at.kind === 'terminal',
    chatKey: chatKeyOf(at),
    cutOff: at.cutOff,
    workerId,
    frontSeq: at.readSeq,
  })

  /** ADR-0139: the skills a session in this folder can use, and `rank`, which orders them by use once that is counted. */
  async function readSkills(cwd) {
    const res = await deps
      .listSkills({ ...(cwd ? { cwd } : {}), all: true }, controller.signal)
      .catch(() => null)
    if (!res?.ok)
      return { failed: { ok: false, why: res?.unsupported ? 'old' : res?.missing ? 'missing' : '' } }
    const { skills = [], flow = [], scenes = [], flowIntro = '', workflow, workflows } = res.data ?? {}
    const tags = new Map(skills.map((s) => [s.name, []]))
    const steps = flow.flatMap((b) => b.steps.flatMap((x) => x.nodes))
    for (const at of [...scenes, ...steps])
      for (const name of at.skills) tags.get(name)?.push(at.name ?? at.label)
    const able = (f) => f.state !== 'off' && f.state !== 'missing' && SKILL_CALL.test(f.invocation ?? '')
    const hidden = new Map()
    const rows = skills.flatMap((s) => {
      const hosts = Object.entries(s.families ?? {}).filter(([, f]) => able(f))
      if (!hosts.length) return []
      const { name, hint, hintFrom, description, note, scene, installedAt, installedFrom } = s
      const fileFor = (id) => ownFile(s.origins, lookedInBy(res.data, id))
      hidden.set(
        name,
        new Map(['claude', 'agy'].filter((id) => hidesSkill(s, id)).map((id) => [id, fileFor(id)])),
      )
      return {
        name,
        calls: Object.fromEntries(hosts.map(([id, f]) => [id, f.invocation])),
        hint,
        hintFrom,
        description,
        note,
        scene,
        tags: tags.get(name),
        installedAt,
        installedFrom,
        manualBy: s.manualBy,
        hides: s.manualBy && Object.fromEntries(hosts.map(([id, f]) => [id, f.hides === true])),
        auto:
          !s.manual && !s.manualBy && hosts.some(([, f]) => f.state === 'listed' || f.state === 'name-only'),
      }
    })
    const known = new Set(rows.map((s) => s.name))
    const recent = newSkills(rows, Date.now())
      .slice(0, RECENT_SKILLS)
      .map((s) => s.name)
    const rank = (used) => {
      const score = (name) => used?.[name]?.score ?? 0
      const byUse = (names) => names.toSorted((a, b) => score(b) - score(a))
      const list = {
        ok: true,
        ranked: Boolean(used),
        skills: rows
          .map((s) => ({ ...s, used: score(s.name) > 0 }))
          .toSorted((a, b) => score(b.name) - score(a.name)),
        recent,
        flowIntro,
        workflow,
        workflows,
        flow: flow.map((b) => ({
          branch: b.branch,
          steps: b.steps.map((x) =>
            x.nodes.map((n) => ({ label: n.label, skills: byUse(n.skills.filter((k) => known.has(k))) })),
          ),
        })),
      }
      // WHY: Orca refuses an answer that holds an undefined.
      return JSON.parse(JSON.stringify(list))
    }
    return {
      rank,
      names: [...known],
      known: { folder: cwd, calls: new Map(rows.map((s) => [s.name, s.calls])), hidden },
    }
  }

  // ADR-0139: the list last shown for this folder comes at once and is read again behind it; the panel hears of a
  // change. Only the last request counts, so a slow folder never shows in the workspace the user went on to, and an
  // order without the use counts never takes the place of one with them.
  let skillsAsked = 0
  // WHY: a history index that cannot count for a while must not hold back a list that changed.
  const usedAt = new Map()
  let newestSkills = null
  const skillsNow = () => {
    newestSkills = answerSkills(++skillsAsked)
    return newestSkills
  }
  async function answerSkills(n) {
    const at = await lookFront(true)
    const { folder, place } = at
    const paste = deps.platform === 'darwin' ? '⌘V' : 'Ctrl+V'
    const say = (list) => ({ paste, place, ...list })
    const had = shownSkills.get(place)
    const counted = readSkills(folder).then(async ({ failed, rank, names, known }) => {
      if (failed) return { first: failed }
      if (n !== skillsAsked) return {}
      skillsAt.delete(place)
      skillsAt.set(place, known)
      if (skillsAt.size > MAX_SKILL_FOLDERS) skillsAt.delete(skillsAt.keys().next().value)
      const used = deps
        .skillUsage(names, controller.signal)
        // WHY: a history index that is not ready answers at once, and has counted nothing.
        .then((res) => (res?.ok && res.data?.known !== false ? (res.data?.calls ?? {}) : null))
        .catch(() => null)
      const last = used.then((u) => {
        const list = rank(u ?? usedAt.get(place) ?? null)
        if (!list.ranked || n !== skillsAsked) return list
        for (const [kept, value] of [
          [shownSkills, list],
          [usedAt, u ?? usedAt.get(place)],
        ]) {
          kept.delete(place)
          kept.set(place, value)
          if (kept.size > MAX_SKILL_FOLDERS) kept.delete(kept.keys().next().value)
        }
        return list
      })
      const wait = new Promise((done) => setTimeout(done, USAGE_WAIT_MS).unref?.())
      return { first: had ?? (await Promise.race([last, wait])) ?? rank(null), last }
    })
    const shown = had ?? (await counted).first
    if (n !== skillsAsked) return newestSkills
    void counted
      .then(({ last }) => last)
      .then((list) => {
        if (!disposed && n === skillsAsked && list?.ranked && JSON.stringify(list) !== JSON.stringify(shown))
          // WHY: it can be seconds since the look, so this says nothing about what is in front, but carries its count
          // so it never overwrites a newer workspace's list.
          orca.panels.post('skills.list', { workerId, frontSeq: at.readSeq, ...say(list) })
      })
    return { ...say(shown), ...inFrontOf(at) }
  }

  orca.panels.handle('skills.list', (input) => {
    if (input?.again) retryBridge()
    return skillsNow()
  })
  // ADR-0141: the choice is sideby's, so the lists kept for every folder are of the workflow before it.
  orca.panels.handle('skills.workflow', async (input) => {
    const id = typeof input?.id === 'string' ? input.id : ''
    const { folder } = await lookFront()
    const res = await deps
      .setWorkflow({ id, ...(folder ? { cwd: folder } : {}) }, controller.signal)
      .catch(() => null)
    if (!res?.ok) return { ok: false }
    shownSkills.clear()
    return skillsNow()
  })
  const WHY_NOT = { 'not-found': 'gone', 'ai-only': 'aiOnly' }
  // ADR-0143: the user's own choice for one skill; `look` only says which AIs it would hide it from, `undo` takes the
  // last one back, also where the skill is gone since.
  orca.panels.handle('skills.manual', async (input) => {
    const name = typeof input?.name === 'string' ? input.name : ''
    if (!name) return { ok: false, why: '' }
    const { folder } = await lookFront()
    const what = { names: [name], off: input.off === true, apply: input.look !== true }
    const res = await deps
      .setManual(
        { ...what, ...(folder ? { cwd: folder } : {}), ...(input.undo === true ? { restore: true } : {}) },
        controller.signal,
      )
      .catch(() => null)
    if (!res?.ok) return { ok: false, why: res?.unsupported ? 'old' : (WHY_NOT[res?.code] ?? '') }
    if (input.look === true) {
      const hides = res.data?.changesInfo?.find((s) => s.name === name)?.hides
      return { ok: true, ...(hides ? { hides } : {}) }
    }
    shownSkills.clear()
    return { ok: true, changed: res.data?.changed !== false, list: await skillsNow() }
  })
  let keyboardTurn = 0
  orca.panels.handle('skills.front', async (input) => {
    if (input?.atClick === true) keyboardTurn++
    const at = await lookFront(true)
    return input?.atClick === true ? { terminalKey: terminalKeyOf(at) } : inFrontOf(at)
  })
  /** ADR-0139: why this place gets no keys, as the word the row shows; undefined where the call can be typed. */
  const noKeysIn = ({ kind, family, asks }) => {
    if (kind !== 'terminal') return kind === 'chat' ? 'paste' : 'copied'
    return family ? (asks ? 'waits-for-you' : undefined) : 'no-host'
  }

  // WHY: Orca answers these before it touches a terminal; after any other failure the call may be there.
  const NOTHING_TYPED = new Set([
    'invalid_request',
    'invalid_params',
    'unknown_method',
    'capability_denied',
    'consent_required',
    'not_permitted',
    'rate_limited',
  ])
  let unheld = Promise.resolve()
  /** ADR-0139: puts the call into the input of the AI in `front`; `say` is null once it is in. */
  async function typeSkill(name, front, since) {
    const { terminal, family, account, cwd } = front
    const screen = orca.host.has?.('terminal.readScreen')
      ? await hostCall('terminal.readScreen', { terminalId: terminal })
      : await deps.readScreen(terminal, controller.signal).catch(() => null)
    // WHY: the user may be in another terminal by now, and the keyboard stays where they are.
    if (screen?.source !== 'screen' || !Array.isArray(screen.tail))
      return { say: 'paste', front: await lookFront() }
    const place = { family, account, cwd, screen }
    const got = await deps.addSkill({ name, terminal, ...place }, controller.signal).catch(() => null)
    const text = got?.data?.text
    if (!text) return { say: got?.data?.reason ?? 'paste', front: await lookFront() }
    // WHY: the user may have gone to another tab or to the Chat view while sideby looked, and nobody sees keys there.
    const now = await lookFront(true)
    const same = now.terminal === terminal && now.family === family && now.codexRun === front.codexRun
    const no = noKeysIn(now) ?? (!same ? 'copied' : performance.now() - since > LATE_MS ? 'paste' : undefined)
    if (no) {
      unheld = deps.skillTyped({ terminal, typed: false }).catch(() => {})
      return { say: no, front: now }
    }
    let refused = false
    const said = await orca.host
      .call('terminal.sendText', { terminalId: terminal, text, enter: false })
      .catch((err) => {
        refused = NOTHING_TYPED.has(err?.code)
        return null
      })
    const typed = said?.accepted === true
    unheld = deps.skillTyped({ terminal, typed }).catch(() => {})
    // WHY: Orca can take seconds to answer, and the keyboard stays with the terminal the user went to meanwhile. `front`
    // still says whose call was typed, which is the one to copy.
    return { say: typed ? null : refused ? 'paste' : 'no-answer', front, back: await lookFront() }
  }

  const backToTerminal = async ({ kind, terminal }) =>
    kind === 'terminal' && hostCall('terminal.focus', { terminalId: terminal })

  /** What is listed in a place. WHY: a worker that started again has listed nothing yet, while the panel shows its rows. */
  const knownIn = async (place, at) =>
    skillsAt.get(place) ?? (place === at.place ? (await readSkills(at.folder)).known : undefined)

  // WHY: a click that types takes a while, and the clipboard must hold what the user clicked last.
  let copies = 0
  let newestCopy = 0
  let copying = Promise.resolve()
  function copyAs(n, text) {
    const done = copying.then(async () => {
      if (n < newestCopy) return 'replaced'
      if (!(await deps.copyText(text))) return 'not-copied'
      newestCopy = n
      return 'copied'
    })
    copying = done.catch(() => {})
    return done
  }
  const copyLast = async (text) => (await copyAs(++copies, text)) === 'copied'

  /**
   * ADR-0169: the SKILL.md of the copy this AI loads, or '' where it sees the skill by itself or nobody says which file
   * that is. A path of another AI's copy could be another text, so it is never given instead.
   */
  async function hiddenFileOf(name, family, { folder, hidden }) {
    const file = hidden.get(name)?.get(family)
    if (file !== '') return file ?? ''
    // WHY: asked about one AI, sideby puts the copy that AI loads first. That reads the folders again, well under 200 ms.
    const own = deps
      .listSkills({ ...(folder ? { cwd: folder } : {}), family, all: true }, controller.signal)
      .then((res) => {
        const from = res?.data?.skills?.find((s) => s.name === name)?.origins
        return ownFile(from, lookedInBy(res?.data, family), true) ?? ''
      })
      .catch(() => '')
    let timer
    const late = new Promise((done) => {
      timer = setTimeout(() => done(''), SKILL_FILE_MS)
      timer.unref?.()
    })
    return Promise.race([own, late]).finally(() => clearTimeout(timer))
  }
  /**
   * ADR-0169, ADR-0173: Codex finds `$name` once a space parts it from the word before.
   * Claude Code and Antigravity CLI run `/name` only at the start, so a hidden skill brings its file along.
   */
  async function chatTextOf(name, family, known) {
    const calls = known.calls.get(name)
    const own = Object.hasOwn(calls, family) ? calls[family] : undefined
    const file = own ? await hiddenFileOf(name, family, known) : ''
    return `${callText(own ?? callOf(calls))}${file ? `(${file}) ` : ''}`
  }

  // ADR-0139, ADR-0169: one click is one skill. The call goes to the AI's input in the terminal in front, or the panel
  // has already tried to put it into a Chat: it went in (`inserted`) or Orca refused (`copyOnly`). It goes to the
  // clipboard every time, without holding the terminal queue while a slow clipboard finishes.
  async function useSkill(name, at, since, n, opts) {
    /** Copies for a Chat, with `now` in front. WHY: looks and answers take time, and the user may have gone on meanwhile. */
    async function copyForChat(now) {
      // WHY: another workspace can have another skill of this name, so the one that was on the screen counts.
      const place = opts.originPlace ?? now.place
      const left = place !== now.place || (opts.inserted && now.kind === 'terminal')
      const sameChat = Boolean(opts.originChat) && opts.originChat === chatKeyOf(now)
      // WHY: what is in front now is a fresh look; what the panel saw before the click may be the Chat before this one.
      const family = left ? opts.originFamily : now.family || (sameChat ? opts.originFamily : '')
      const known = await knownIn(place, now)
      const calls = known?.calls.get(name)
      return async () => {
        const text = calls ? await chatTextOf(name, family, known) : ''
        const got = text ? await copyAs(n, text) : 'not-copied'
        const say = got !== 'copied' ? got : family && !calls[family] ? 'no-skill' : 'paste'
        return { say, family: now.family, copied: got === 'copied' }
      }
    }
    if (opts.inserted) {
      const finish = opts.mirror ? await copyForChat(at) : null
      return async () => ({ say: null, family: at.family, copied: Boolean((await finish?.())?.copied) })
    }
    const left =
      (opts.originPlace !== undefined && opts.originPlace !== at.place) ||
      (opts.terminalKey && opts.terminalKey !== terminalKeyOf(at))
    // WHY: what the panel tried to put in was meant for a Chat, and a click from another workspace must not type here.
    if (left || at.kind === 'chat' || opts.copyOnly)
      return opts.mirror ? copyForChat(at) : async () => ({ say: 'replaced', copied: false })
    const calls = (await knownIn(at.place, at))?.calls.get(name)
    if (!calls) return async () => ({ say: 'not-copied', copied: false })
    const no = noKeysIn(at)
    const { say, front, back = front } = no ? { say: no, front: at } : await typeSkill(name, at, since)
    if (!opts.mirror)
      return async () => ({
        say: say === 'no-answer' ? say : 'replaced',
        family: front.family,
        copied: false,
      })
    if (front.kind === 'chat') return copyForChat(front)
    await opts.focus(back)
    const { family } = front
    const write = copyAs(n, callText(calls[family] ?? callOf(calls)))
    return async () => {
      const got = await write
      const copied = got === 'copied'
      if (!say || say === 'no-answer') return { say, family, copied }
      if (!copied) return { say: got, family, copied }
      return { say: !family || calls[family] || say === 'no-host' ? say : 'no-skill', family, copied }
    }
  }
  /** The click before: the skill, the place in front at that moment, and its answer. */
  let lastClick = null
  /**
   * One click, where the user was when they clicked. WHY: with `again` the panel lost the keyboard since the same row was
   * pressed, or saw another tab since, and cannot tell a double click from a new one. Both looks here are of the moment of
   * a press, so they can: one terminal twice is one double click, as typing gives the keyboard back there by itself. A
   * Chat only gets the same copy once more, and a Chat insert/fallback never counts as having typed into a terminal.
   */
  function clicked(input, run) {
    const chatOnly = input?.inserted === true || input?.copyOnly === true
    const before = lastClick
    const name = typeof input?.name === 'string' ? input.name : ''
    const at = lookFront(!chatOnly)
    at.catch(() => {})
    const mine = { name, at, chatOnly, typed: null, done: null }
    lastClick = mine
    const turn = ++keyboardTurn
    const focus = (target) => turn === keyboardTurn && backToTerminal(target)
    const pair = run({ name, at, n: ++copies, focus }, async () => {
      if (input?.again !== true || chatOnly) return null
      const [now, prev, prevTyped] = await Promise.all([
        at.catch(() => null),
        before?.at.catch(() => null),
        before?.typed?.catch(() => null),
      ])
      if (now?.kind !== 'terminal') return null
      // WHY: a click that never got here may still have been typed by the worker before this one.
      if (!before) return async () => ({ say: 'no-answer', copied: false })
      if (
        before.chatOnly ||
        prevTyped?.failed ||
        prev?.kind !== 'terminal' ||
        now.terminal !== prev.terminal ||
        now.place !== prev.place
      )
        return null
      if (before.name !== name || !before.done) return async () => ({ say: 'no-answer', copied: false })
      if (turn === keyboardTurn) await focus(await lookFront())
      return () => before.done
    })
    mine.typed = pair.typed
    mine.done = pair.done
    return mine.done
  }

  // WHY: quick clicks land one after another, while slow clipboard helpers do not block the next terminal keystroke.
  let using = Promise.resolve()
  orca.panels.handle('skills.use', (input) =>
    clicked(input, ({ name, at, n, focus }, sameClick) => {
      const word = (key, most) => (typeof input?.[key] === 'string' ? input[key].slice(0, most) : '')
      const opts = {
        focus,
        inserted: input?.inserted === true,
        mirror: input?.mirror !== false,
        copyOnly: input?.copyOnly === true,
        originFamily: word('originFamily', 40),
        originChat: word('originChat', 40),
        terminalKey: word('terminalKey', 40),
        // WHY: only looked up among the places listed before, never read as a folder. '' is a place too: no workspace.
        originPlace: typeof input?.originPlace === 'string' ? word('originPlace', 4_096) : undefined,
      }
      const since = performance.now()
      // WHY: a Chat copy needs the current target, but never the screen or the lock of a previous terminal.
      const previous = using
      const typed = at.then(async (now) => {
        if (now.kind === 'terminal' && !opts.inserted && !opts.copyOnly) {
          await previous
          const same = await sameClick()
          if (same) return { failed: false, finish: same }
        }
        const finish = await useSkill(name, now, since, n, opts)
        return {
          failed: false,
          finish: async () => ({
            workerId,
            frontSeq: now.readSeq,
            chatKey: chatKeyOf(now),
            terminal: now.kind === 'terminal',
            ...(await finish()),
          }),
        }
      })
      using = Promise.all([previous, typed.catch(() => {})]).then(() => unheld)
      const done = typed.then(async (step) => {
        const res = await step.finish()
        if (res?.say === 'not-copied') step.failed = true
        return res
      })
      return { typed, done }
    }),
  )

  // ADR-0139: the other AI's form of the call, only copied; the keyboard goes back as after any click.
  // WHY: it waits for no slow terminal before it, and does not hold the terminal queue on clipboard writes.
  orca.panels.handle('skills.copy', (input) =>
    clicked(input, ({ name, at: look, n, focus }, sameClick) => {
      const typed = (async () => {
        const same = await sameClick()
        if (same) return { failed: false, finish: same }
        const at = await look
        const place = typeof input?.originPlace === 'string' ? input.originPlace : at.place
        const calls = (await knownIn(place, at))?.calls.get(name)
        const family = input?.family
        const call = typeof family === 'string' && calls && Object.hasOwn(calls, family) && calls[family]
        if (!call) return { failed: true, finish: async () => ({ say: 'not-copied', copied: false }) }
        const write = copyAs(n, callText(call))
        if (place === at.place) await focus(at)
        return {
          failed: false,
          finish: async () => {
            const say = await write
            return { say, copied: say === 'copied' }
          },
        }
      })()
      using = Promise.all([using, typed.catch(() => {})])
      const done = typed.then(async (step) => {
        const res = await step.finish()
        if (res?.say === 'not-copied') step.failed = true
        return res
      })
      return { typed, done }
    }),
  )
  orca.panels.handle('skills.back', async () => {
    await backToTerminal(await lookFront())
    return {}
  })

  // ADR-0136: one click, one call, in the session the row names. The panel sends the skill's name; sideby builds the
  // text, checks the session again and types it. An unclear answer is said to be unclear and never sent again.
  orca.panels.handle('skills.send', async (input) => {
    const name = typeof input?.name === 'string' ? input.name : ''
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId : ''
    const seen = seenAccounts.get(seenKey(input?.ref, sessionId))
    const since = typeof input?.since === 'string' ? input.since : ''
    if (!name || !seen?.account) return { ok: true, outcome: 'skipped', reason: 'ended', text: '' }
    const res = await deps
      .sendSkill(
        { name, targets: [{ sessionId, account: seen.account, ...(since ? { since } : {}) }], apply: true },
        controller.signal,
      )
      .catch(() => null)
    scheduleEventRefresh(true)
    const one = res?.ok ? res.data?.sessions?.[0] : null
    if (one) return { ok: true, outcome: one.outcome, reason: one.reason ?? '', text: one.text ?? '' }
    if (res?.unsupported) return { ok: true, outcome: 'failed', reason: 'old', text: '' }
    // WHY: with no answer the keys may have gone in; only an error sideby itself gives comes before them.
    return res && !res.begun
      ? { ok: true, outcome: 'failed', reason: 'send-failed', text: '' }
      : { ok: true, outcome: 'unconfirmed', reason: 'no-answer', text: '' }
  })

  // ADR-0150, spec §3.64: side chats. sideby keeps them and runs the answers; here they only pass through, with the
  // row's session named by the account sideby knows it under.
  const sideText = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '')
  async function side(what, params) {
    const res = await deps.side(what, params, controller.signal).catch(() => null)
    if (res?.ok) return { ok: true, ...res.data, bridge: res.bridge }
    const code = res?.unsupported ? 'old' : res?.missing ? 'missing' : res?.timeout ? 'no-answer' : res?.code
    const command = sideText(res?.command, 500)
    return {
      ok: false,
      code: code || 'lost',
      error: sideText(res?.error, 2_000),
      ...(command ? { command } : {}),
      ...(res?.choice ? { choice: res.choice } : {}),
    }
  }
  const sideSession = (raw, row) => ({
    account: raw.account,
    accountLabel: raw.accountLabel || raw.account,
    family: normalizeFamily(raw.family, raw.account),
    sessionId: raw.sessionId,
    title: row?.title || sideText(raw.title) || extractShortId(raw.sessionId),
  })
  const shownRow = (raw) =>
    lastSnapshot?.sessions.find((s) => s.sessionId === raw.sessionId && s.seenRef === refOf(raw.account))
  /** ADR-0150: the running session the tab in front stands for, as side chats name it; null when it is not certain. */
  function runningSide(match) {
    const raws = (lastSnapshot?.sessions ?? [])
      .map((row) => ranHere.get(seenKey(row.seenRef, row.sessionId))?.raw)
      .filter((r) => r && match(r))
    return raws.length === 1 ? sideSession(raws[0], shownRow(raws[0])) : null
  }
  /** ADR-0150: the listed sessions the front names, by its terminal or its Chat, whose program still runs, of the AI Orca names there if it does. */
  async function inFront({ kind, terminal, pane, session, agent }) {
    const own = stripOrcaPrefix(session)
    const place = kind === 'chat' ? pane : terminal
    const listed = listedRows.filter((x) =>
      own
        ? x.sessionId === own || (x.orcaSessionId && stripOrcaPrefix(x.orcaSessionId) === own)
        : x.orcaTerminal === place,
    )
    const runs = await Promise.all(listed.map((x) => isRunning(x.pid)))
    const rows = listed.filter(
      (x, i) => runs[i] && (agent === undefined || normalizeFamily(x.family) === normalizeFamily(agent)),
    )
    return {
      rows,
      none: !listed.length,
      stale: agent ? rows.length !== 1 : listed.length > rows.length,
    }
  }
  /**
   * ADR-0172: the row of the tab in front, an Orca bot's and a sleeping chat's too, or null unless it is certain. It says
   * only where the user is: `isCurrent` would also mark the reply read, which nobody may be there to read.
   */
  async function frontRow(front) {
    const { kind, terminal, pane, session, last, agent } = front
    const rowsNow = lastSnapshot?.sessions ?? []
    if (!(terminal || pane || session)) return null
    // WHY: Orca does not name every AI, so another one can run where the one it knew has ended.
    let { rows } = await inFront({ kind, terminal, pane, session, agent: agent || undefined })
    if (!rows.length && agent && last) {
      // WHY: Orca can keep naming a session here that goes on in another terminal, in a Chat or with another AI.
      const named = listedRows.filter(
        (x) =>
          x.sessionId === last &&
          normalizeFamily(x.family) === normalizeFamily(agent) &&
          !x.orcaSessionId &&
          (!x.orcaTerminal || x.orcaTerminal === (terminal ?? pane)),
      )
      const runs = await Promise.all(named.map((x) => isRunning(x.pid)))
      rows = named.filter((_, i) => runs[i])
    }
    if (rows.length) return (rows.length === 1 && shownRow(rows[0])) || null
    const asleep = asleepRows.get(stripOrcaPrefix(session))
    // WHY: a sleeping row's id is short, so two chats can have the same one.
    const found = asleep ? rowsNow.filter((s) => s.sessionId === asleep) : []
    return found.length === 1 ? found[0] : null
  }
  orca.panels.handle('sessions.front', async () => {
    const front = await lookFront()
    const row = await frontRow(front)
    return {
      row: row ? { sessionId: row.sessionId, ref: row.seenRef } : null,
      kind: front.kind,
      ai: Boolean(front.agent),
      workspace: front.workspace,
      cutOff: front.cutOff || front.lost,
    }
  })
  /** ADR-0150: the session the front names by its id, seen running before and ended since; null unless it is, and always was, the only one. */
  function endedSide({ session, last, agent }) {
    const id = stripOrcaPrefix(session ?? last)
    const found = [...ranHere.values()].filter(
      ({ raw, chat }) =>
        id &&
        (raw.sessionId === id || (session && chat === id)) &&
        (!agent || normalizeFamily(raw.family) === normalizeFamily(agent)),
    )
    const [own] = found
    return found.length === 1 && !own.raw.guessed && !own.twice ? sideSession(own.raw, own.row) : null
  }
  /** ADR-0129: the tabs whose AI no session stood for, also once all of them were read again. */
  const nobodyIn = new Set()
  async function frontSide(soon) {
    if (!lastSnapshot) await refresh(false, undefined, false, { joinInFlight: true })
    const front = await lookFront()
    const { kind, terminal, pane, session, agent } = front
    let joined = false
    /** ADR-0150: no running session: the ended one, or `unsure` where the tab is an AI's and nothing says which. */
    const notRunning = (unsure = kind === 'chat' || Boolean(agent)) => {
      const ended = joined || lastRawResult?.error ? null : endedSide(front)
      return { session: ended, ...(!ended && unsure ? { unsure } : {}) }
    }
    if (!(terminal || pane || session)) return notRunning()
    if (agent === '') {
      // WHY: Orca does not name every AI, so another one can run where the one it knew has ended.
      const { rows } = await inFront({ ...front, agent: undefined })
      return rows.length ? { session: null, unsure: true } : notRunning()
    }
    const tab = JSON.stringify([kind, terminal, pane, session, agent])
    let here = await inFront(front)
    if (here.stale) {
      // WHY: reading them all takes 110 ms more, and at every open for an AI that sideby does not list.
      // An ended one is named only from a listing begun after this look: it may run again, also in another Account.
      if (soon && here.none && nobodyIn.has(tab) && !endedSide(front)) return { ...notRunning(), again: true }
      // WHY: the listing can be older than the program that took over this place.
      const known = Boolean(endedSide(front))
      joined = Boolean(inFlight) && !known
      await refresh(true, undefined, false, { joinInFlight: !known })
      here = await inFront(front)
    }
    nobodyIn.delete(tab)
    if (here.rows.length !== 1) {
      if (nobodyIn.size >= MAX_NOBODY_TABS) nobodyIn.delete(nobodyIn.values().next().value)
      nobodyIn.add(tab)
      return here.rows.length ? { session: null, unsure: true } : notRunning()
    }
    const [own] = here.rows
    const found = runningSide((raw) => raw.sessionId === own.sessionId && raw.account === own.account)
    return found ? { session: found } : { session: null, unsure: true }
  }
  orca.panels.handle('sidechat.front', async (input) => frontSide(input?.soon === true))
  orca.panels.handle('sidechat.session', async (input) => {
    // WHY: a session that ended since its row was drawn can still be asked about; its record is there.
    const raw = ranHere.get(seenKey(input?.ref, input?.sessionId))?.raw
    return { session: raw ? sideSession(raw, shownRow(raw)) : null }
  })
  orca.panels.handle('sidechat.list', async (input) => {
    if (input?.again) retryBridge()
    const [account, sessionId] = [sideText(input?.account), sideText(input?.sessionId)]
    return side('list', account && sessionId ? { account, sessionId } : {})
  })
  orca.panels.handle('sidechat.show', async (input) => {
    const res = await side('show', { chat: sideText(input?.chat) })
    const last = res.chat?.turns?.at(-1)
    return res.ok ? { ...res, events: sideAnswers.get(res.chat.id)?.turn === last?.id } : res
  })
  /** WHY: ADR-0150: no message to sideby carries megabytes; what is far over every limit is refused here, never cut. */
  const sideHuge = (...texts) =>
    texts.flat().reduce((n, x) => n + (typeof x === 'string' ? x.length : 0), 0) > SIDE_MAX_CHARS
  orca.panels.handle('sidechat.ask', async (input) => {
    if (sideHuge(input?.question, input?.quotes)) return { ok: false, code: 'too-long' }
    const pick = (keys) =>
      Object.fromEntries(keys.flatMap((k) => (sideText(input?.[k]) ? [[k, sideText(input[k])]] : [])))
    sideAsks++
    const res = await side('ask', {
      // WHY: ADR-0150: as it came, quotes too: sideby holds the limits and says them; a text cut here would pass for whole.
      question: input?.question,
      ...pick(input?.chat ? ['chat'] : ['session', 'sessionAccount']),
      ...pick(['account', 'model', 'effort', 'read']),
      ...(input?.effort === '' ? { effort: '' } : {}),
      ...(input?.follow === true ? { follow: true } : {}),
      ...(input?.remember === false ? { remember: false } : {}),
      ...(typeof input?.rememberRead === 'boolean' ? { rememberRead: input.rememberRead } : {}),
      ...(input?.expect ? { expect: input.expect } : {}),
      ...(input?.quotes === undefined ? {} : { quotes: input.quotes }),
      ...(input?.files === undefined ? {} : { files: input.files }),
      ...(input?.skills === undefined ? {} : { skills: input.skills }),
      ...(input?.draft === undefined ? {} : { draft: input.draft }),
      // ADR-0171: the id sideby keeps the question under, when its user pressed Send on the card above the box.
      ...(input?.queued === undefined ? {} : { queued: input.queued }),
    }).finally(() => sideAsks--)
    if (res.ok && !sideEnded.delete(res.turn.id))
      sideAnswers.set(res.chat.id, { turn: res.turn.id, bridge: res.bridge })
    return res
  })
  // ADR-0161: sideby judges what comes; here it only passes through.
  orca.panels.handle('sidechat.choose', async (input) => {
    const { for: about, follow, account, model, effort, read } = input ?? {}
    return side('choose', { for: about, follow, account, model, effort, read })
  })
  orca.panels.handle('sidechat.attach', async (input) => {
    const { id, at, data, name, last, drop, path, session, sessionAccount } = input ?? {}
    // ADR-0165: a file of the project by its path; an older sideby answers `old` to the list, so none gets here then.
    const given = path === undefined ? { id, at, data, name, last, drop } : { path, session, sessionAccount }
    return side('attach', given)
  })
  orca.panels.handle('sidechat.skills', async (input) => {
    const { session, sessionAccount } = input ?? {}
    return side('skills', { session, sessionAccount })
  })
  orca.panels.handle('sidechat.files', async (input) => {
    const { session, sessionAccount, q } = input ?? {}
    return side('files', { session, sessionAccount, q })
  })
  orca.panels.handle('sidechat.draft', async (input) => {
    if (sideHuge(input?.question, input?.quotes)) return { ok: false, code: 'draft-too-long' }
    const { id, chat, session, sessionAccount, question, quotes, files, skills } = input ?? {}
    // ADR-0171: without `next` it would be kept as the box's own draft, over what the user is typing.
    const { queued, replaces } = input ?? {}
    const next = input?.next === true ? { next: true, queued, replaces } : {}
    const yields = input?.yields === true ? { yields: true } : {}
    return side('draft', {
      id,
      chat,
      session,
      sessionAccount,
      question,
      quotes,
      files,
      skills,
      ...next,
      ...yields,
    })
  })
  orca.panels.handle('sidechat.file', async (input) => {
    const { id, chat, at } = input ?? {}
    return side('file', { id, chat, at })
  })
  orca.panels.handle('sidechat.capture', async () => side('capture', {}))
  // ADR-0163: sideby gives it to the answer that waits, once.
  orca.panels.handle('sidechat.reply', async (input) => {
    const { chat, turn, ask, allow, answers } = input ?? {}
    return side('reply', { chat, turn, ask, allow, answers })
  })
  orca.panels.handle('sidechat.stop', async (input) => {
    const turn = sideText(input?.turn)
    return side('stop', { chat: sideText(input?.chat), ...(turn ? { turn } : {}) })
  })
  /** ADR-0155: the conclusion the user saw; without it sideby replaces and deletes none. */
  const revOf = (input) => (typeof input?.rev === 'number' ? { rev: input.rev } : {})
  orca.panels.handle('sidechat.remove', async (input) =>
    side('remove', { chat: sideText(input?.chat), ...revOf(input) }),
  )
  orca.panels.handle('sidechat.keep', async (input) => {
    if (sideHuge(input?.text)) return { ok: false, code: 'kept-too-long' }
    return side('keep', {
      chat: sideText(input?.chat),
      ...(input?.clear === true
        ? { clear: true }
        : {
            // WHY: ADR-0155: a longer one is refused by sideby, never cut here.
            text: input?.text,
            turns: input?.turns,
          }),
      ...revOf(input),
    })
  })
  orca.panels.handle('sidechat.accounts', async (input) =>
    side('accounts', {
      family: sideText(input?.family),
      for: sideText(input?.for),
      ...(input?.session ? { session: sideText(input.session) } : {}),
    }),
  )
  orca.panels.handle('sidechat.models', async (input) =>
    side('models', { account: sideText(input?.account) }),
  )
  // WHY: an answer can be longer than what a panel may send, so the panel names it and the text comes from sideby.
  orca.panels.handle('sidechat.copy', async (input) => {
    const res = await side('show', { chat: sideText(input?.chat) })
    const text = res.chat?.turns?.find((t) => t.id === input?.turn)?.answer
    return { copied: Boolean(text) && Boolean(await copyLast(text)) }
  })

  orca.panels.handle('sessions.list', async () => {
    if (lastSnapshot && Date.now() - lastSnapshot.updatedAt < FRESH_SNAPSHOT_MS) {
      return lastSnapshot
    }
    return refresh(false, undefined, false, { joinInFlight: true })
  })
  orca.panels.handle('sessions.refresh', async () => {
    cachedMetaAt = 0
    if (lastSnapshot?.missing) retryBridge()
    return refresh(true, undefined, true)
  })
  orca.panels.handle('prefs.load', async () => ({ prefs: await deps.readPrefs() }))
  orca.panels.handle('prefs.save', async (input) => {
    const prefs = input?.prefs
    if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return { ok: false }
    const text = JSON.stringify(prefs)
    return { ok: Buffer.byteLength(text) <= MAX_PREFS_BYTES && (await deps.writePrefs(text)) }
  })
  orca.panels.handle('clipboard.copy', async (input) => {
    const text = typeof input?.text === 'string' ? input.text : ''
    if (!text || text.length > 64 * 1024) return { ok: false, copied: false }
    const copied = Boolean(await copyLast(text))
    return { ok: true, copied }
  })

  orca.panels.handle('sessions.copy', async (input) => {
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId : ''
    const as = input?.as === 'id' || input?.as === 'resume' ? input.as : 'reference'
    if (!sessionId) {
      return { ok: false, copied: false, text: '', as, error: 'Missing session id.' }
    }
    if (as === 'resume') {
      const ran = ranHere.get(seenKey(input?.ref, sessionId))
      const command = ran?.raw.continueCommand
      if (!command)
        return { ok: false, copied: false, text: '', as, error: 'No resume command for this session.' }
      const copied = await copyLast(command)
      return { ok: true, copied, text: copied ? '' : command, label: ran.row.title, as }
    }
    const snapshot = lastSnapshot ?? (await refresh(false))
    const target = copyTargets.get(sessionId)
    const found = snapshot.sessions.find((s) => s.sessionId === sessionId)
    if (!found && !target) {
      return {
        ok: false,
        copied: false,
        text: '',
        as,
        error: 'Session is no longer available. Press Refresh to update the list.',
      }
    }
    const text = target
      ? as === 'id'
        ? target.idText
        : target.referenceText
      : as === 'id'
        ? found.sessionId
        : found.reference
    const label = target?.label ?? found?.label ?? sessionId
    const copied = await copyLast(text)
    return { ok: true, copied, text, label, as }
  })

  // WHY: `sideby sessions` names an Account it could not finish reading, or says it could not list processes; its
  // running sessions may then be missing from the list (ADR-0116).
  const unsureOf = (account) =>
    sessionProblems.find(
      (p) =>
        p.split(/[\s,;]+/).some((w) => account && (w === account || w === `${account}:`)) ||
        !(NAMES_ACCOUNT.test(p) || ABOUT_STATUS.test(p)),
    )

  const keepPanelOpen = async (target, click) => {
    if (
      target?.kind === 'chat' ||
      target?.kind === 'workspace' ||
      String(lastWorkspaceId ?? '').startsWith('folder:')
    ) {
      await showPanel(click)
    }
  }

  /** ADR-0159: the session "Next" goes to, as the row's own key; the panel and the status bar both show it. */
  const upNext = (sessions) =>
    nextUp(
      sessions.filter((s) => !s.isCurrent),
      visited,
    )

  function visit(row) {
    const key = turnKey(row)
    visited = [...visited.filter((k) => k !== key), key].slice(-MAX_VISITED)
  }

  function showSnapshot() {
    lastSnapshot = withNext(lastSnapshot)
    // WHY: a listing equal to the one before this change must still reach the panel.
    lastSnapshotJson = ''
    orca.panels.post('sessions.updated', lastSnapshot)
    void updateStatusBar(lastSnapshot)
  }

  const withNext = (snapshot) => {
    const { next: _was, ...rest } = snapshot
    rest.sessions = rest.sessions.map((s) =>
      s.unread && openedReply.get(seenKey(s.seenRef, s.sessionId))?.at === s.lastReply?.at
        ? { ...s, unread: false }
        : s,
    )
    const s = upNext(rest.sessions)
    if (!s) return rest
    return { ...rest, next: { sessionId: s.sessionId, ...(s.seenRef ? { ref: s.seenRef } : {}) } }
  }

  /** WHY: taken when the user clicks; a reply that comes while Orca switches is one the click was not about. */
  function shownNow(sessionId, ref) {
    const row = rowOf(sessionId, ref)
    if (!row) return null
    const key = seenKey(row.seenRef, sessionId)
    return { row, key, seen: row.unread ? seenAccounts.get(key) : undefined }
  }

  /** ADR-0159: the user was brought to this session, so the reply its row showed is read. */
  async function markOpened(was) {
    if (!was) return
    const { row, key, seen } = was
    visit(row)
    const opened = { at: row.lastReply?.at }
    if (seen) openedReply.set(key, opened)
    showSnapshot()
    if (!seen) return
    if (openedReply.size > MAX_VISITED) openedReply.delete(openedReply.keys().next().value)
    try {
      await deps.markSeen(marksOf(seen, opened.at), false, controller.signal)
      if (seen.chat) readText.set(seen.chat, seen.text)
      opened.saved = Date.now()
    } catch {
      // WHY: going there is what was asked for; a mark that cannot be saved leaves the reply new in the next listing.
      openedReply.delete(key)
    }
  }

  const bring = (target, reveal) => {
    if (target.isFolder) return null
    return reveal ? deps.openInOrca(target, reveal) : deps.openInOrca(target)
  }

  const rowOf = (sessionId, ref) =>
    lastSnapshot?.sessions.find((s) => s.sessionId === sessionId && (!ref || s.seenRef === ref))

  /** WHY: one that cannot be shown counts as visited too, or Next would stay on it. */
  function pass(sessionId, ref) {
    const row = rowOf(sessionId, ref)
    if (!row) return
    visit(row)
    showSnapshot()
  }

  async function openSession(sessionId, ref, click) {
    // WHY: the panel still shows the rows of a worker that stopped; this one does not know them yet.
    if (!lastSnapshot) await refresh(false, undefined, false, { joinInFlight: true })
    const res = await showInOrca(sessionId, ref, click)
    if (!res.ok) pass(sessionId, ref)
    return res
  }

  async function showInOrca(sessionId, ref, click) {
    const owner = openAccounts.get(sessionId)
    const target = ref && owner && refOf(owner) !== ref ? null : openTargets.get(sessionId)
    if (!target) {
      const ended = await afterEnd(ref, sessionId, undefined, click)
      if (ended) return ended
      return { ok: false, error: 'This session does not run in Orca. Switch to the app it runs in.' }
    }
    const reveal = revealTargets.get(sessionId)
    const was = shownNow(sessionId, ref)
    const res = await bring(target, reveal)
    if (res?.ok) {
      await markOpened(was)
      await keepPanelOpen(target, click)
      return { ok: true, kind: res.kind ?? panelKind(target) }
    }
    const failure = openFailure(target, res)
    if (failure) return failure
    const ended = await afterEnd(ref, sessionId, was, click)
    if (ended) return ended
    return {
      ok: false,
      gone: Boolean(res?.gone),
      error: res?.gone
        ? target.kind === 'tab'
          ? 'That tab is closed. List refreshed.'
          : 'That workspace is gone from Orca. List refreshed.'
        : 'Orca did not switch. Make sure Orca is open, then try again.',
    }
  }

  /**
   * ADR-0132: what to do for a session that ended: its bot's chat, asleep now, or `ended` with the row to resume. `was` is
   * the row as the user saw it (`shownNow`).
   */
  async function afterEnd(ref, sessionId, was, click) {
    if ((await refresh(true, undefined, true)).error) return null
    const ran = ranHere.get(seenKey(ref, sessionId))
    if (!ran || liveKeys.has(ran.row.key) || unsureOf(ran.raw.account)) return null
    const chat = chatTargets.get(ran.chat)
    if (chat) {
      const reveal = chatReveals.get(ran.chat)
      const [asleep, now] = [...seenAccounts].find(([, v]) => !v.account && v.chat === ran.chat) ?? []
      const row = lastSnapshot?.sessions.find((s) => seenKey(s.seenRef, s.sessionId) === asleep)
      // WHY: the chat may have said more while Orca tried; only the reply the user clicked on is read by the click.
      const opened = row && (!was || sameReply(was.seen, now)) ? shownNow(row.sessionId, row.seenRef) : was
      const res = chat.isFolder
        ? null
        : await (reveal ? deps.openInOrca(chat, reveal) : deps.openInOrca(chat))
      if (res?.ok) {
        await markOpened(opened)
        await keepPanelOpen(chat, click)
        return { ok: true, kind: res.kind ?? 'tab' }
      }
      return openFailure(chat, res)
    }
    if (!historyTargets.has(ran.row.key)) recordHistoryTarget(ran.raw, { ...ran.row, action: 'resume' })
    return { ok: false, code: 'ended', key: ran.row.key, error: 'This session has ended.' }
  }

  orca.panels.handle('sessions.open', (input) =>
    openSession(typeof input?.sessionId === 'string' ? input.sessionId : '', input?.ref),
  )
  orca.panels.handle('sessions.pass', async (input) => {
    pass(typeof input?.sessionId === 'string' ? input.sessionId : '', input?.ref)
    return { ok: true }
  })

  // ADR-0130: `items` are `{ ref, sessionId, at }` of the replies that were on screen; a newer reply stays new.
  orca.panels.handle('sessions.seen', async (input) => {
    const undo = input?.undo === true
    // WHY: a chat can fall asleep between the click and this mark; its row then has another key.
    const sleptSince = (key) => {
      const chat = ranHere.get(key)?.chat
      const was = chat && lastLive.get(chat)
      return was ? { ...was, chat } : undefined
    }
    const items = (Array.isArray(input?.items) ? input.items : []).slice(0, 500).flatMap((x) => {
      const key = seenKey(x?.ref, x?.sessionId)
      const seen = (undo && lastMarked.get(key)) || seenAccounts.get(key) || sleptSince(key)
      if (!seen || !isoText(x?.at)) return []
      const same = seen.at === x.at
      const moved =
        undo && same && seen.chat && readText.get(seen.chat) === seen.text
          ? markedAt.get(seen.chat)
          : undefined
      // WHY: read while its program ran, the reply was marked under that session too.
      const ran = undo && !seen.account && seen.chat ? lastLive.get(seen.chat) : undefined
      return [
        {
          key,
          seen,
          same,
          marks: [
            ...marksOf(seen, x.at),
            ...(ran && ran.text === seen.text && ran.at <= x.at
              ? [{ account: ran.account, sessionId: ran.sessionId, at: ran.at }]
              : []),
            ...(moved && moved !== x.at ? [{ account: ORCA_CHATS, sessionId: seen.chat, at: moved }] : []),
          ],
        },
      ]
    })
    if (!items.length || items.length !== input.items.length)
      return { ok: false, error: 'That session changed. The list is up to date now; try again.' }
    try {
      await deps.markSeen(
        items.flatMap((i) => i.marks),
        undo,
        controller.signal,
      )
      if (!undo) lastMarked = new Map(items.map((i) => [i.key, i.seen]))
      else for (const i of items) openedReply.delete(i.key)
      for (const { seen, same } of items) {
        if (!seen.chat || !same) continue
        if (!undo) readText.set(seen.chat, seen.text)
        else if (readText.get(seen.chat) === seen.text) readText.delete(seen.chat)
      }
    } catch {
      return { ok: false, error: 'Could not save that. Run `sideby update`, then try again.' }
    }
    void refresh(true)
    return { ok: true }
  })

  orca.panels.handle('sessions.restart', async (input) => {
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId : ''
    const account = typeof input?.account === 'string' ? input.account : ''
    if (!sessionId || !account) return { ok: false, error: 'Missing session id or account.' }
    const res = await deps.restartSession(
      { sessionId, account, apply: input?.apply === true },
      controller.signal,
    )
    if (!res?.ok) return { ok: false, error: res?.error || 'Could not restart session.' }
    if (input?.apply === true) void refresh(true, undefined, true)
    return { ok: true, ...(res.data ?? {}) }
  })

  let outcomesSeen = ''
  for (const action of ['plan', 'request', 'cancel', 'outcomes'])
    orca.panels.handle(`handoff.${action}`, async (input) => {
      const sessionId = typeof input?.sessionId === 'string' ? input.sessionId : ''
      if (action !== 'outcomes' && !sessionId) return { ok: false, error: 'Missing session id.' }
      // ADR-0174: an Antigravity Chat is named by Orca's id, which the panel never gets.
      const chat = agyChats.get(sessionId)
      const to = action === 'request' && typeof input?.to === 'string' ? input.to : ''
      const seen = Object.fromEntries(
        ['from', 'run', 'ask'].flatMap((k) =>
          action !== 'plan' && typeof input?.[k] === 'string' && input[k] ? [[k, input[k]]] : [],
        ),
      )
      const res = await deps.handoff(
        action,
        {
          ...(chat ? { chat } : sessionId ? { sessionId } : {}),
          ...(to ? { to } : {}),
          ...(action === 'request' && input?.now === true ? { now: true } : {}),
          ...seen,
        },
        controller.signal,
      )
      if (!res?.ok)
        return /unknown bridge method/i.test(String(res?.error ?? '')) || res?.unsupported
          ? { ok: false, old: true }
          : { ok: false, error: res?.error || '', ...(res?.code ? { code: res.code } : {}) }
      if (action === 'plan') return { ok: true, plan: { ...res.data, ...(chat ? { sessionId } : {}) } }
      if (action === 'outcomes') {
        const outcomes = Array.isArray(res.data?.outcomes) ? res.data.outcomes : []
        // WHY: a session ends and another begins with every step, and the list's own refresh can be half a minute away.
        const now = outcomes.map((x) => `${x.id} ${x.state}`).join()
        const moved = now !== outcomesSeen
        outcomesSeen = now
        // WHY: a Chat that moved gets another row, and its line is put on the row by that list.
        if (moved && outcomes.some((x) => x.chat))
          await refresh(true, undefined, false, { forceChats: true }).catch(() => {})
        else if (moved) void refresh(true)
        const rows = new Map([...agyChats].map(([row, id]) => [id, row]))
        return {
          ok: true,
          outcomes: outcomes.map(({ chat: of, ...x }) =>
            of ? { ...x, sessionId: rows.get(of) ?? '', ofChat: true } : x,
          ),
        }
      }
      if (chat && action === 'request') void refresh(true, undefined, false, { forceChats: true })
      return { ok: true, ...(res.data ?? {}), ...(chat ? { sessionId } : {}) }
    })

  orca.panels.handle('sessions.send', async (input) => {
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId : ''
    const text = typeof input?.text === 'string' ? input.text.trim() : ''
    if (!sessionId || !text) return { ok: false, error: 'Write a message first.' }
    const res = await deps.sendSessionMessage({ sessionId, text }, controller.signal)
    if (!res?.ok) return { ok: false, error: res?.error || 'Could not send message.' }
    const pasteLine = typeof res.data?.pasteLine === 'string' ? res.data.pasteLine : ''
    const copied = pasteLine ? await copyLast(pasteLine) : false
    return {
      ok: true,
      status: res.data?.status ?? 'delivered',
      ...(typeof res.data?.note === 'string' ? { note: res.data.note } : {}),
      ...(pasteLine ? { pasteLine, copied } : {}),
    }
  })

  /**
   * ADR-0160: the folder "Here" stands for, asked of Orca at the click: the last list can be of the workspace before this
   * one, and a folder elsewhere can have the same path as one here. `error` when Orca named no workspace or listed none
   * for it, so "Here" is never everywhere. sideby lists the sessions of its own side only.
   */
  async function hereProject(input) {
    if (input?.here !== true) return { project: input?.project, elsewhere: !isHere(null, input?.project) }
    if (!lastSnapshot) await refresh(false, undefined, false, { joinInFlight: true })
    const at = await folderInFront()
    return at.cwd ? { project: at.cwd } : at.away ? { elsewhere: true } : { error: at.error }
  }

  orca.panels.handle('history.list', async (input) => {
    const append = input?.append === true
    if (!append) historyListAbort?.abort()
    const reqCtrl = new AbortController()
    if (!append) historyListAbort = reqCtrl
    const onStop = () => reqCtrl.abort()
    controller.signal.addEventListener('abort', onStop, { once: true })
    try {
      const at = await hereProject(input)
      if (reqCtrl.signal.aborted) return { ok: false, cancelled: true }
      if (at.error) return { ok: false, error: at.error }
      if (at.elsewhere)
        return { ok: true, rows: [], total: 0, state: 'ready', sources: [], problems: [], elsewhere: true }
      const q = {
        ...(typeof input?.q === 'string' && input.q.trim() ? { q: input.q.trim() } : {}),
        ...(typeof input?.since === 'string' && input.since ? { since: input.since } : {}),
        ...(typeof input?.family === 'string' && input.family ? { family: input.family } : {}),
        ...(typeof input?.account === 'string' && input.account ? { account: input.account } : {}),
        ...(typeof at.project === 'string' && at.project ? { project: toSidebyPath(at.project) } : {}),
        ...(typeof input?.category === 'string' && input.category ? { category: input.category } : {}),
        ...(typeof input?.group === 'string' && input.group ? { group: input.group } : {}),
        ...(Array.isArray(input?.collapsed) ? { collapsed: input.collapsed } : {}),
        ...(Array.isArray(input?.expanded) ? { expanded: input.expanded } : {}),
        ...(Number.isInteger(input?.perGroup) && input.perGroup > 0 ? { perGroup: input.perGroup } : {}),
        ...(input?.scripts === true ? { scripts: true } : {}),
        ...(input?.closed === true ? { closed: true, openChats } : {}),
        limit: Number.isInteger(input?.limit) && input.limit > 0 ? Math.min(input.limit, 500) : HISTORY_LIMIT,
        ...(Number.isInteger(input?.offset) && input.offset > 0 ? { offset: input.offset } : {}),
      }
      const res = await deps.listHistory(q, reqCtrl.signal)
      if (reqCtrl.signal.aborted || res?.cancelled) return { ok: false, cancelled: true }
      if (!res?.ok) return { ok: false, error: res?.error || 'sideby history failed.' }
      const raw = Array.isArray(res.data?.sessions) ? res.data.sessions : []
      const rows = projectHistoryRows(raw, q.closed === true)
      if (q.closed && rows.some((r) => liveKeys.has(r.key))) void refresh(true, undefined, true)
      const stateStr =
        typeof res.data?.state === 'string' ? res.data.state : (res.data?.index?.state ?? 'ready')
      const progress = res.data?.progress ?? res.data?.index?.progress
      const sources = Array.isArray(res.data?.sources)
        ? res.data.sources.map((s) => ({
            accountLabel: s.accountLabel ?? s.account ?? '',
            family: s.family ?? '',
            sessions: Number(s.sessions) || 0,
            ...(s.failed ? { failed: Number(s.failed) } : {}),
            ...(typeof s.reason === 'string' ? { reason: s.reason } : {}),
            ...(typeof s.note === 'string' ? { note: s.note } : {}),
          }))
        : []
      return {
        ok: true,
        rows,
        total: Number.isFinite(res.data?.total) ? res.data.total : rows.length,
        ...(Array.isArray(res.data?.groups) ? { groups: res.data.groups } : {}),
        state: stateStr,
        ...(progress ? { progress } : {}),
        sources,
        problems: Array.isArray(res.data?.problems) ? res.data.problems : [],
      }
    } finally {
      controller.signal.removeEventListener('abort', onStop)
      if (historyListAbort === reqCtrl) historyListAbort = null
    }
  })

  orca.panels.handle('history.projects', async (input) => {
    const q = {
      ...(typeof input?.since === 'string' && input.since ? { since: input.since } : {}),
      ...(typeof input?.family === 'string' && input.family ? { family: input.family } : {}),
      ...(typeof input?.account === 'string' && input.account ? { account: input.account } : {}),
      ...(input?.scripts === true ? { scripts: true } : {}),
      ...(input?.closed === true ? { closed: true, openChats } : {}),
    }
    const res = await deps.listHistoryProjects(q, controller.signal)
    if (!res?.ok) return { ok: false, error: res?.error || 'Could not load projects.' }
    return {
      ok: true,
      projects: Array.isArray(res.data?.projects) ? res.data.projects : [],
      ...(res.data?.categories ? { categories: res.data.categories } : {}),
      problems: Array.isArray(res.data?.problems) ? res.data.problems : [],
    }
  })

  orca.panels.handle('history.show', async (input) => {
    const key = typeof input?.key === 'string' ? input.key : ''
    const target = key ? historyTargets.get(key) : null
    const id = target?.row.sessionId || (typeof input?.sessionId === 'string' ? input.sessionId : '')
    const named =
      typeof input?.ref === 'string' ? [...seenRefs].find(([, ref]) => ref === input.ref)?.[0] : ''
    const account = named || target?.account || (typeof input?.account === 'string' ? input.account : '')
    if (!id) return { ok: false, error: 'Missing session id.' }
    const params = {
      id,
      ...(account ? { account } : {}),
      ...(Number.isInteger(input?.before) && input.before >= 0 ? { before: input.before } : {}),
      ...(Number.isInteger(input?.limit) && input.limit > 0 ? { limit: Math.min(input.limit, 200) } : {}),
    }
    const res = await deps.showHistory(params, controller.signal)
    if (!res?.ok) return { ok: false, error: res?.error || 'Could not read conversation.', code: res?.code }
    const rawSession = res.data?.session
    const owner = rawSession?.sessionId ? openAccounts.get(rawSession.sessionId) : undefined
    const isLiveKnown =
      Boolean(rawSession?.live) ||
      Boolean(target?.row?.live) ||
      (Boolean(rawSession?.sessionId) &&
        (openTargets.has(rawSession.sessionId) || copyTargets.has(rawSession.sessionId)) &&
        (!owner || !rawSession?.account || owner === rawSession.account))
    const enrichedSession =
      rawSession && isLiveKnown && !rawSession.live ? { ...rawSession, live: true } : rawSession
    const row = enrichedSession
      ? toPanelHistoryRow(enrichedSession, openTargets, openAccounts, { liveKeys, liveStatusByKey })
      : target?.row
    if (enrichedSession && row) recordHistoryTarget(enrichedSession, row)
    // WHY: strip transcript paths and commands before sending the session metadata to the frame (ADR-0129).
    const messages = Array.isArray(res.data?.messages)
      ? res.data.messages.map((m) => ({
          n: m.n,
          role: m.role,
          text: typeof m.text === 'string' ? m.text : '',
          ...(typeof m.at === 'string' ? { at: m.at } : {}),
          ...(typeof m.tool === 'string' && m.tool ? { tool: m.tool } : {}),
          ...(Array.isArray(m.tools) ? { tools: m.tools } : {}),
        }))
      : []
    return {
      ok: true,
      session: row,
      messages,
      total: Number(res.data?.session?.messages ?? res.data?.total) || messages.length,
      ...(res.data?.before !== undefined ? { before: res.data.before } : {}),
    }
  })

  orca.panels.handle('history.tools.start', async (input) => {
    const { project, error, elsewhere } = await hereProject(input)
    if (error || elsewhere) return { ok: false, error: error || ELSEWHERE_MSG }
    const { here: _here, project: _project, ...rest } = input ?? {}
    const q = {
      ...rest,
      ...(typeof project === 'string' && project ? { project: toSidebyPath(project) } : {}),
      ...(input?.closed === true ? { openChats } : {}),
    }
    const res = await deps.startToolScan(q, controller.signal)
    if (!res?.ok) return { ok: false, error: res?.error || 'Could not start tool-output search.' }
    return { ok: true, job: res.data?.job ?? '' }
  })

  orca.panels.handle('history.tools.cancel', async (input) => {
    const res = await deps.cancelToolScan(typeof input?.job === 'string' ? input.job : '', controller.signal)
    return { ok: Boolean(res?.ok), stopped: Boolean(res?.data?.stopped) }
  })

  orca.panels.handle('history.index.clear', async () => {
    const res = await deps.clearHistoryIndex(controller.signal)
    if (!res?.ok) return { ok: false, error: res?.error || 'Could not clear history index.' }
    return { ok: true, state: res.data?.state ?? 'building' }
  })

  orca.panels.handle('panel.openFull', async () => {
    const res = await deps.ensurePanelUrl(controller.signal)
    const url = typeof res?.data?.url === 'string' ? res.data.url : ''
    if (!res?.ok || !url) {
      return { ok: false, error: res?.error || 'Could not start the local sideby panel.' }
    }
    const openedInOrca = await deps.openUrlInOrca(url)
    return { ok: true, openedIn: openedInOrca ? 'orca-tab' : 'external-needed', url }
  })

  orca.panels.handle('history.search', async (input) => {
    const words = historyWords(input?.query)
    historySearch?.abort()
    if (words.length === 0) return { ok: true, rows: [], total: 0 }
    const search = new AbortController()
    historySearch = search
    const onStop = () => search.abort()
    controller.signal.addEventListener('abort', onStop, { once: true })
    try {
      const res = await deps.searchHistory(words, search.signal)
      if (search.signal.aborted) return { ok: false, cancelled: true }
      if (!res?.ok) return { ok: false, error: res?.error || 'sideby history failed.' }
      const raw = Array.isArray(res.data?.sessions) ? res.data.sessions : []
      const rows = projectHistoryRows(raw)
      const state = typeof res.data?.index?.state === 'string' ? res.data.index.state : ''
      const p = res.data?.index?.progress
      const progress =
        state && state !== 'ready' && Number(p?.total) > 0
          ? Math.min(100, Math.round((Number(p.done) / Number(p.total)) * 100))
          : undefined
      return {
        ok: true,
        rows,
        total: Number.isFinite(res.data?.total) ? res.data.total : rows.length,
        ...(progress !== undefined ? { indexProgress: progress } : {}),
      }
    } finally {
      controller.signal.removeEventListener('abort', onStop)
      if (historySearch === search) historySearch = null
    }
  })

  orca.panels.handle('history.copy', async (input) => {
    const target = historyTargets.get(typeof input?.key === 'string' ? input.key : '')
    if (!target)
      return { ok: false, copied: false, text: '', error: 'Search again: this result is no longer known.' }
    const as = input?.as === 'continue' ? 'continue' : input?.as === 'id' ? 'id' : 'reference'
    const value =
      as === 'continue'
        ? target.continueCommand
        : as === 'id'
          ? target.row.sessionId
          : target.reference || safeHistoryReference(target.row)
    if (!value) return { ok: false, copied: false, text: '', error: 'No command available for this session.' }
    const copied = await copyLast(value)
    const fallback = as === 'reference' ? safeHistoryReference(target.row) : value
    return { ok: true, copied, text: copied ? '' : fallback, label: target.row.title, as }
  })

  orca.panels.handle('history.open', async (input) => {
    const target = historyTargets.get(typeof input?.key === 'string' ? input.key : '')
    const sessionId =
      target?.row.sessionId || (typeof input?.sessionId === 'string' ? input.sessionId.trim() : '')
    const account = target?.account || (typeof input?.account === 'string' ? input.account.trim() : '')
    if (!sessionId) return { ok: false, error: 'Search again: this result is no longer known.' }
    if (!lastSnapshot) {
      await refresh(false, undefined, false, { joinInFlight: true })
    }
    const open = openTargets.get(sessionId)
    const owner = openAccounts.get(sessionId)
    if (!open || (owner && account && owner !== account)) {
      const ended = await afterEnd(refOf(account), sessionId)
      if (ended) return ended
      return { ok: false, error: 'This session does not run in Orca now. Search again.' }
    }
    const reveal = revealTargets.get(sessionId)
    const was = shownNow(sessionId, owner && refOf(owner))
    const res = await bring(open, reveal)
    if (res?.ok) {
      await markOpened(was)
      await keepPanelOpen(open)
      return { ok: true, kind: res.kind ?? panelKind(open) }
    }
    const failure = openFailure(open, res)
    if (failure) return failure
    const ended = await afterEnd(refOf(account), sessionId, was)
    if (ended) return ended
    return {
      ok: false,
      error: res?.gone
        ? 'That tab is closed. Search again.'
        : 'Orca did not switch. Make sure Orca is open, then try again.',
    }
  })

  orca.panels.handle('history.resume', async (input) => {
    const key = typeof input?.key === 'string' ? input.key : ''
    const target = historyTargets.get(key)
    if (!target) return { ok: false, error: 'Search again: this result is no longer known.' }
    const { sessionId } = target.row
    const since = resuming.get(key)
    // WHY: a started row brings its own tab forward; only a tab Orca says is gone may start again (ADR-0116).
    if (since && Date.now() - since.at < RESUME_GUARD_MS) {
      const tab = since.handle
        ? await deps.openInOrca({ kind: 'tab', handle: since.handle })
        : { ok: false, gone: false }
      if (tab?.ok) return { ok: true, switched: true, kind: tab.kind ?? 'tab' }
      if (!tab?.gone) {
        return { ok: false, started: true, error: 'It was just started. Find its tab in Orca.' }
      }
    }
    resuming.set(key, { at: Date.now() })
    // WHY: a session started after the search ran would be started a second time (ADR-0116).
    const fresh = await refresh(true, undefined, true)
    if (fresh.error) {
      resuming.delete(key)
      return { ok: false, error: `Could not check whether it is running already: ${fresh.error}` }
    }
    const unsure = unsureOf(target.account)
    if (unsure) {
      resuming.delete(key)
      return { ok: false, error: `Could not tell whether it is running already: ${unsure}` }
    }
    if (liveKeys.has(key)) {
      resuming.delete(key)
      const open = openTargets.get(sessionId)
      const owner = openAccounts.get(sessionId)
      if (open && !open.isFolder && (!owner || owner === target.account)) {
        const reveal = revealTargets.get(sessionId)
        const shown = await (reveal ? deps.openInOrca(open, reveal) : deps.openInOrca(open))
        if (shown?.ok) {
          await keepPanelOpen(open)
          return { ok: true, switched: true, kind: shown.kind ?? panelKind(open) }
        }
      }
      return { ok: false, started: true, error: 'It is running already. Search again to get Open.' }
    }
    const surface = input?.surface === 'chat' || input?.surface === 'terminal' ? input.surface : undefined
    const lang = input?.lang === 'zh' ? 'zh' : 'en'
    const res = await deps.resumeHistory(sessionId, target.account, controller.signal, surface, lang)
    if (res?.ok && res.data?.opened === true) {
      // WHY: ADR-0175: its own chat is open again and nothing started, so the row can open it once more at any time.
      if (typeof res.data.bot === 'string' && res.data.bot) {
        resuming.delete(key)
        void refresh(true, undefined, true)
        return { ok: true, surface: 'chat', hasTab: false, bot: res.data.bot }
      }
      target.row.action = 'started'
      if (typeof res.data.orcaTerminal === 'string' && res.data.orcaTerminal)
        resuming.set(key, { at: Date.now(), handle: res.data.orcaTerminal })
      void refresh(true, undefined, true)
      return {
        ok: true,
        surface: res.data.surface === 'chat' ? 'chat' : 'terminal',
        hasTab: Boolean(resuming.get(key)?.handle),
      }
    }
    resuming.delete(key)
    if (res?.code === 'orca-refused') return { ok: false, code: res.code, error: String(res.error) }
    const why =
      (res?.ok ? res.data?.detail || res.data?.reason : res?.error) || 'Orca did not open the session.'
    const continueCommand =
      typeof res?.data?.continueCommand === 'string' && res.data.continueCommand
        ? res.data.continueCommand
        : target.continueCommand
    return { ok: false, error: String(why), continueCommand }
  })

  orca.panels.handle('orca.setTarget', async (input) => {
    const value = typeof input?.value === 'string' ? input.value.trim() : ''
    if (!value) return { ok: false, error: 'Missing account target.' }
    const res = await deps.setOrcaTarget(value, controller.signal)
    if (!res?.ok) {
      return { ok: false, error: res?.error || 'Could not save default Orca Chat account.' }
    }
    lastOrcaChatsAt = 0
    lastOrcaChatsById = null
    await refresh(true, undefined, false, { forceChats: true })
    return { ok: true, target: res.data?.label ?? res.data?.target ?? value }
  })

  orca.panels.handle('orca.setAutoTag', async (input) => {
    if (typeof input?.enabled !== 'boolean') return { ok: false, error: 'Missing auto-tag state.' }
    const res = await deps.setOrcaAutoTag(input.enabled, controller.signal)
    if (!res?.ok) {
      return { ok: false, error: res?.error || 'Could not update auto-tag setting.' }
    }
    lastOrcaChatsAt = 0
    lastOrcaChatsById = null
    await refresh(true, undefined, false, { forceChats: true })
    return { ok: true, autoTag: Boolean(res.data?.autoTag ?? input.enabled) }
  })

  orca.panels.handle('orca.tagChat', async (input) => {
    const tagKey = typeof input?.tagKey === 'string' ? input.tagKey : ''
    const target = tagTargets.get(tagKey)
    if (!target) {
      return {
        ok: false,
        error: 'Chat can no longer be tagged automatically. Give it a custom title first, or press Refresh.',
      }
    }
    const res = await deps.tagOrcaChat(target.orcaSessionId, controller.signal)
    if (!res?.ok) {
      return { ok: false, error: res?.error || 'Could not tag Orca Chat title.' }
    }
    lastOrcaChatsAt = 0
    lastOrcaChatsById = null
    await refresh(true, undefined, true)
    return {
      ok: true,
      accountLabel: res.data?.accountLabel ?? target.accountLabel,
      title: res.data?.title ?? '',
    }
  })

  orca.panels.handle('orca.rebindChat', async (input) => {
    const chat = rebindTargets.get(input?.sessionId)
    if (!chat) return { ok: false, gone: true }
    const res = await deps.rebindOrcaChat(chat, controller.signal)
    // WHY: the panel never gets Orca's id, also not inside an error.
    if (!res?.ok) return { ok: false, error: String(res?.error || '').replaceAll(chat, 'this Chat') }
    lastOrcaChatsAt = 0
    lastOrcaChatsById = null
    await refresh(true, undefined, true)
    // WHY: no other Account could be used, so the Chat still has the one that does not start.
    if (res.data?.changed === false) return { ok: false }
    return { ok: true, accountLabel: res.data?.accountLabel ?? '' }
  })

  orca.panels.handle('orca.launchChat', async (input) => {
    const account =
      typeof input?.account === 'string' && input.account.trim() ? input.account.trim() : undefined
    const refused = (detail, none) => ({
      ok: false,
      reason: 'failed',
      detail,
      ...(none ? { none: true } : {}),
    })
    // ADR-0160: an older sideby finds the workspace again by its folder alone: it takes a repository that holds the
    // folder for it, or the workspace used last. So the workspace Orca lists at the click goes along by its id, which
    // that sideby hands to Orca as it is, and a folder alone is never sent. `here` marks the folder the panel shows:
    // a copy of some earlier list, never a choice. A folder named without it is one the caller chose.
    const named = input?.here !== true && typeof input?.cwd === 'string' ? input.cwd.trim() : ''
    const at = named ? await workspaceNamed(named) : await folderInFront()
    if (!at.cwd) return refused(at.error, at.none)
    // WHY: Orca needs the environment named too for a workspace inside WSL, and that sideby names it only for a
    // workspace it found itself.
    if (at.hosted) return refused(OLD_FOR_WSL_MSG)
    // WHY: Orca turns a listed id into a selector this way itself: `identity:<key>` is one already, any other id takes `id:`.
    const worktree = String(at.id).startsWith('identity:') ? at.id : `id:${at.id}`
    const asked = typeof input?.worktree === 'string' ? input.worktree.trim() : ''
    if (asked && asked !== worktree) return refused(OTHER_FRONT_MSG)
    const params = {
      ...(account ? { account } : {}),
      cwd: at.cwd,
      worktree,
      ...(at.name ? { workspaceName: at.name } : {}),
    }
    const res = await deps.launchOrcaChat(params, controller.signal)
    if (!res?.ok) {
      return {
        ok: false,
        reason: 'failed',
        detail: res?.error || 'Could not open Antigravity Chat in Orca.',
      }
    }
    const data = res.data
    if (!data || typeof data !== 'object' || data.ok !== true) {
      return {
        ok: false,
        reason: typeof data?.reason === 'string' && data.reason ? data.reason : 'failed',
        detail:
          typeof data?.detail === 'string' && data.detail
            ? data.detail
            : typeof data?.error === 'string' && data.error
              ? data.error
              : 'Could not open Antigravity Chat in Orca.',
      }
    }
    void refresh(true, undefined, true)
    return {
      ok: true,
      ...(typeof data.account === 'string' ? { account: data.account } : {}),
      ...(typeof data.accountLabel === 'string' ? { accountLabel: data.accountLabel } : {}),
      ...(data.defaultMode === 'auto' || data.defaultMode === 'pinned'
        ? { defaultMode: data.defaultMode }
        : {}),
      ...(typeof data.defaultLabel === 'string' ? { defaultLabel: data.defaultLabel } : {}),
      ...(typeof data.worktree === 'string' ? { worktree: data.worktree } : {}),
      ...(typeof data.worktreeName === 'string' ? { worktreeName: data.worktreeName } : {}),
      ...(typeof data.workspaceLabel === 'string' ? { workspaceLabel: data.workspaceLabel } : {}),
      worktreeFallback: Boolean(data.worktreeFallback),
    }
  })

  const startText = (v) => (typeof v === 'string' ? v.trim() : '')
  /** ADR-0164: newer Antigravity numbers go to the kept snapshot, the status bar and every open panel at once. */
  async function takeOrcaChat(rawChat) {
    const orcaChat = projectOrcaChat(rawChat)
    lastOrcaChats = rawChat
    lastOrcaChatsAt = Date.now()
    if (lastSnapshot && !disposed) {
      lastSnapshot = { ...lastSnapshot, orcaChat, updatedAt: Date.now() }
      lastSnapshotJson = JSON.stringify({
        sessions: lastSnapshot.sessions,
        workspaceName: lastSnapshot.workspaceName,
        workspacePath: lastSnapshot.workspacePath ?? null,
        orcaChat: lastSnapshot.orcaChat,
        error: lastSnapshot.error,
      })
      await updateStatusBar(lastSnapshot)
      orca.panels.post('sessions.updated', lastSnapshot)
    }
    return orcaChat
  }
  async function withOrcaChat(res) {
    if (!res?.orcaChat) return res
    const { orcaChat: rawChat, ...rest } = res
    const same = JSON.stringify(projectOrcaChat(rawChat)) === JSON.stringify(lastSnapshot?.orcaChat)
    return { ...rest, orcaChat: same ? lastSnapshot.orcaChat : await takeOrcaChat(rawChat) }
  }

  orca.panels.handle('start.choices', async (input) =>
    withOrcaChat(
      await deps.start('choices', input?.looking === true ? { looking: true } : {}, controller.signal),
    ),
  )
  orca.panels.handle('start.refresh', async (input) =>
    withOrcaChat(await deps.start('refresh', { family: startText(input?.family) }, controller.signal)),
  )
  orca.panels.handle('start.signIn', (input) =>
    deps.start('signIn', { account: startText(input?.account) }, controller.signal),
  )
  orca.panels.handle('start.open', async (input) => {
    const at = await workspaceInFront()
    if (at.error)
      return { ok: false, reason: 'no-workspace', detail: at.error, ...(at.none ? { none: true } : {}) }
    const where = { ...(at.cwd ? { cwd: at.cwd } : {}), ...(at.folder ? { folder: true } : {}) }
    const res = await deps.start('open', { target: startText(input?.target), ...where }, controller.signal)
    if (res?.ok) void refresh(true, undefined, true)
    else {
      // WHY: Orca goes on naming a workspace for a moment after it was removed (about 0.3 s, Orca 1.4.323 on
      // 2026-12-29). The start then fails for a reason that reads as another one; by now Orca may say what it is.
      const now = await workspaceInFront()
      if (now.none) return { ok: false, reason: 'no-workspace', detail: now.error, none: true }
    }
    return res
  })

  orca.panels.handle('orca.refreshQuota', async () => {
    const res = await deps.refreshOrcaQuota(controller.signal)
    if (!res?.ok || !res.data || res.data.ok === false) {
      return {
        ok: false,
        error: res?.data?.detail || res?.data?.error || res?.error || 'Could not refresh Antigravity quota.',
      }
    }
    const rawChat = res.data.orcaChat
    const orcaChat = rawChat
      ? await takeOrcaChat(rawChat)
      : (lastSnapshot?.orcaChat ?? { supported: false, agyAccountCount: 0 })
    return {
      ok: true,
      orcaChat,
      refreshedAt:
        typeof res.data.refreshedAt === 'string' && res.data.refreshedAt
          ? res.data.refreshedAt
          : (orcaChat.quotaUpdatedAt ?? new Date().toISOString()),
      cooledDown: Boolean(res.data.cooledDown),
      ...(typeof res.data.retryAfterMs === 'number' && Number.isFinite(res.data.retryAfterMs)
        ? { retryAfterMs: res.data.retryAfterMs }
        : {}),
    }
  })

  orca.commands.register('sideby-sessions.copy-current', async () => {
    const snapshot = await refresh(true, undefined, true)
    const current = snapshot.sessions.find((s) => s.isCurrent)
    if (current) {
      const target = copyTargets.get(current.sessionId)
      const text = target?.referenceText ?? current.reference
      const copied = await copyLast(text)
      return copied ? `Copied for AI: ${current.label}` : `Clipboard unavailable. Copy manually:\n${text}`
    }
    if (snapshot.error && !snapshot.missing) return snapshot.error
    const opened = (await showPanel()) === true
    if (snapshot.missing) return opened ? 'Opened sideby Sessions: install sideby to start.' : snapshot.error
    const count = snapshot.sessions.length
    if (opened) {
      return count > 0
        ? `Opened sideby Sessions (${count} sessions). Pick a session there to copy.`
        : 'Opened sideby Sessions (no sessions).'
    }
    return count > 0
      ? `No single active Chat identified here (${count} sessions). Open the sideby Sessions right sidebar panel to pick and copy one.`
      : 'No running sideby sessions.'
  })

  // ADR-0159: what the status bar and its command do: one press goes to what waits for the user.
  const goNext = async (click) => {
    // WHY: the listing on screen says where it goes; a new one would take a second and might say another.
    const snapshot = lastSnapshot ?? (await refresh(true, undefined, false, { joinInFlight: true }))
    const tried = new Set()
    let failed
    while (tried.size < MAX_NEXT_TRIES) {
      const rowKey = (s) => seenKey(s.seenRef, s.sessionId)
      const next = upNext((lastSnapshot?.sessions ?? []).filter((s) => !tried.has(rowKey(s))))
      if (!next) break
      tried.add(rowKey(next))
      if (!openTargets.has(next.sessionId)) {
        // WHY: it is the one that waits, so the user learns where it is instead of landing in another one.
        pass(next.sessionId, next.seenRef)
        await showPanel(click)
        return ['', next.title || next.label, ' does not run in Orca. Switch to the app it runs in.']
      }
      const res = await openSession(next.sessionId, next.seenRef, click)
      if (res?.ok)
        return [next.status === 'needs-you' ? 'Needs you: ' : 'New reply: ', next.title || next.label, '']
      failed = res?.error
    }
    const shown = await showPanel(click)
    if (failed) return failed
    if (snapshot.error) return snapshot.error
    if (shown !== true) return shown === 'no-workspace' ? undefined : PANEL_FAILED_MSG
    return attentionText(snapshot.sessions) ? undefined : 'Nothing needs you now, and no reply is new.'
  }
  orca.commands.register('sideby-sessions.next', barCommand(STATUS_BAR_ID, goNext))

  orca.commands.register('sideby-sessions.refresh', async () => {
    const snapshot = await refresh(true, undefined, true)
    if (snapshot.error) return snapshot.error
    const count = snapshot.sessions.length
    return count === 1 ? 'Refreshed: 1 session.' : `Refreshed: ${count} sessions.`
  })

  const openPicker = async (click) => {
    pendingOpenAgyPickerUntil = Date.now() + OPEN_PICKER_TTL_MS
    const shown = await showPanel(click)
    if (!disposed) orca.panels.post('agy.openPicker', { at: Date.now() })
    return shown === true
      ? 'Opened sideby Sessions.'
      : shown === 'no-workspace'
        ? undefined
        : PANEL_FAILED_MSG
  }
  orca.commands.register('sideby-sessions.open-panel', barCommand(CHAT_TARGET_BAR_ID, openPicker))

  orca.commands.register('sideby-sessions.find-skill', async () => {
    pendingOpenSkillsUntil = Date.now() + OPEN_PICKER_TTL_MS
    const shown = await showPanel()
    if (!disposed) orca.panels.post('skills.open', { at: Date.now() })
    return shown === true
      ? undefined
      : shown === 'no-workspace'
        ? NO_PANEL_MSG
        : 'Could not open the sideby panel.'
  })

  disposables.push(
    orca.events.on('agent.status.changed', (event) => {
      // WHY: keep live status for background-workspace Orca-only Chats fresh inside the 60s CLI cache window (ADR-0088).
      const sid = stripOrcaPrefix(event?.sessionId)
      const st = typeof event?.state === 'string' ? event.state : ''
      if (st && typeof event.terminalId === 'string') {
        agentStates.delete(event.terminalId)
        agentStates.set(event.terminalId, { state: st, at: Date.now() })
        if (agentStates.size > MAX_SEEN_CHAT_ORDER) agentStates.delete(agentStates.keys().next().value)
      }
      if (sid && st) {
        if (eventStateById.size >= MAX_SEEN_CHAT_ORDER && !eventStateById.has(sid)) {
          const oldest = eventStateById.keys().next().value
          if (oldest !== undefined) eventStateById.delete(oldest)
        }
        eventStateById.set(sid, { state: st, at: Date.now() })
      } else {
        cliAgentsInvalidationGen++
        lastCliAgentsAt = 0
      }
      scheduleEventRefresh(st === 'done' || st === 'waiting' || st === 'blocked')
    }),
  )

  disposables.push(
    orca.events.on('workspace.changed', async (event) => {
      // ADR-0139: a project has skills of its own.
      const show = async () => {
        const list = await skillsNow()
        if (!disposed) orca.panels.post('skills.list', list)
        return list.place
      }
      const shown = skillsAsked ? show().catch(() => null) : null
      await refresh(true, event.context ?? null, false, { reuseSessions: true })
      // WHY: ADR-0159: Orca has a reply as read a moment after the user is at its tab, and no event says so.
      if (!disposed && lastSnapshot?.sessions.some((s) => s.unread)) scheduleEventRefresh(true)
      // WHY: the folder of some workspaces is known only now.
      if (shown && !disposed && (await shown) !== (await lookFront()).place) await show().catch(() => {})
    }),
  )

  let timer = null
  if (deps.pollIntervalMs > 0) {
    timer = setInterval(() => {
      if (Date.now() - copiesAt > (twoCopies ? COPIES_GONE_MS : COPIES_AGAIN_MS)) void lookForCopies()
      // WHY: skip overlapping ticks, ticks immediately after a recent refresh, and back off on repeated CLI failures.
      if (inFlight) return
      if (lastRefreshEndMs > 0 && Date.now() - lastRefreshEndMs < deps.pollIntervalMs * 0.5) return
      if (pollSkipRemaining > 0) {
        pollSkipRemaining--
        return
      }
      if (consecutiveErrors > 0) pollSkipRemaining = Math.min(consecutiveErrors, MAX_POLL_BACKOFF_STEPS) - 1
      void refresh(true, undefined, false, { joinInFlight: true })
    }, deps.pollIntervalMs)
    timer.unref?.()
  }

  activeCleanup = () => {
    disposed = true
    controller.abort()
    historyListAbort?.abort()
    if (timer) clearInterval(timer)
    for (const hint of barHints.values()) clearTimeout(hint.timer)
    if (eventTimer) {
      clearTimeout(eventTimer)
      eventTimer = null
    }
    for (const d of disposables) d?.dispose?.()
    deps.closeBridge?.()
    hostCall = async () => null
    activeCleanup = null
  }

  void lookForCopies()

  // WHY: a panel left open across a worker restart is waiting for a push, not asking again (ADR-0113).
  void refresh(true, undefined, false, { joinInFlight: true })
}

export async function deactivate() {
  activeCleanup?.()
}
