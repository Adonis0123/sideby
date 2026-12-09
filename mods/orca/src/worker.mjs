// ADR-0088: generic Orca trusted-worker for sideby Live Sessions. Runs `sideby sessions --json`
// without a shell, enriches workspace membership, Orca Chat titles, and sleeping local Orca Chats
// using read-only host/CLI APIs, updates the status bar, opens the sidebar panel on click, and
// forwards only minimal display/copy fields (never `orcaSessionId`, `pid`, or `transcript`).
import { execFile, spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'

const STATUS_BAR_ID = 'current-session'
const CHAT_TARGET_BAR_ID = 'chat-target'
const MAX_CHAT_BATCH = 100
const PLUGIN_KEY = 'local.sideby-sessions'
const PANEL_ID = 'sessions'
const COMMAND_TIMEOUT_MS = 12_000
const ORCA_LIST_TIMEOUT_MS = 4_500
const CLIPBOARD_TIMEOUT_MS = 3_000
const OPEN_PANEL_TIMEOUT_MS = 4_000
const OPEN_SESSION_TIMEOUT_MS = 6_000
const HISTORY_LIMIT = 20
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
const MAX_TRANSCRIPT_CACHE = 256
const MAX_SEEN_CHAT_ORDER = 512
const MAX_POLL_BACKOFF_STEPS = 4
const FRESH_SNAPSHOT_MS = 2_500
const MAX_LABEL_LEN = 64
const VALID_STATUSES = new Set(['needs-you', 'busy', 'idle', 'sleeping', 'unknown'])
const GENERIC_ORCA_TITLE = /^antigravity\s+chat$/i
const ORCA_SESSION_PREFIX = 'orca_session_id:'

const NO_SIDEBY_MSG = 'Could not run sideby. Make sure sideby is installed and on PATH, then press Refresh.'
const TIMEOUT_MSG = 'sideby sessions timed out. Check `sideby sessions` in a terminal, then press Refresh.'
const BAD_OUTPUT_MSG = 'sideby did not return a valid session list. Check `sideby sessions` in a terminal.'

function normalizePath(p) {
  if (typeof p !== 'string') return ''
  const trimmed = p.trim()
  if (!trimmed) return ''
  return trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed
}

function isInWorkspacePath(cwd, workspacePath) {
  const c = normalizePath(cwd)
  const w = normalizePath(workspacePath)
  if (!c || !w) return false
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

function cwdFromWorktreeId(worktreeId) {
  if (typeof worktreeId !== 'string') return ''
  const sep = worktreeId.indexOf('::')
  if (sep < 0) return ''
  const candidate = worktreeId.slice(sep + 2).trim()
  return candidate.startsWith('/') ? candidate : ''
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
  const accountHints = [account, raw?.accountLabel, raw?.account].filter(Boolean)
  const agentTitle = typeof opts === 'object' ? cleanTitle(opts?.agentTitle, accountHints, shortId) : ''
  const rawTitle = (typeof raw?.title === 'string' && raw.title.trim()) || parseTitleFromLabel(rawLabel)
  const handedOver = Array.isArray(raw?.handedOverFrom) && raw.handedOverFrom.length > 0
  const title = (handedOver ? rawTitle || agentTitle : agentTitle || rawTitle) || shortId
  const usedAgentTitle = Boolean(agentTitle && (!handedOver || !rawTitle))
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
  }
}

/** ADR-0113: the deepest workspace path containing `cwd`, or '' (`orca worktree activate` needs the exact path). */
export function deepestWorkspace(cwd, paths) {
  const dir = normalizePath(cwd)
  let best = ''
  if (!dir) return best
  for (const p of paths) {
    const w = normalizePath(p)
    if (w && (dir === w || dir.startsWith(`${w}/`)) && w.length > best.length) best = w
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
export function toPanelHistoryRow(raw, openTargets, openAccounts) {
  const sessionId = typeof raw?.sessionId === 'string' ? raw.sessionId : ''
  if (!sessionId) return null
  const live = raw?.live === true
  const owner = openAccounts?.get(sessionId)
  const inOrca = openTargets?.has(sessionId) && (!owner || owner === raw?.account)
  const action = live ? (inOrca ? 'open' : 'elsewhere') : 'resume'
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '')
  const title = str(raw?.title) || extractShortId(sessionId)
  const snippet = str(raw?.snippet) || str(raw?.preview)
  return {
    key: historyKey({ account: str(raw?.account), sessionId }),
    sessionId,
    title,
    accountLabel: str(raw?.accountLabel) || str(raw?.account),
    family: str(raw?.family),
    ...(str(raw?.projectName) ? { projectName: str(raw.projectName) } : {}),
    ...(str(raw?.cwd) ? { cwd: str(raw.cwd) } : {}),
    ...(str(raw?.updatedAt) ? { updatedAt: str(raw.updatedAt) } : {}),
    ...(snippet ? { snippet: snippet.replace(/\s+/g, ' ').slice(0, 240) } : {}),
    live,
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

/** What the panel may show when the clipboard is unavailable: no transcript path, no command (ADR-0116). */
export function safeHistoryReference(row) {
  const short = extractShortId(row.sessionId) || row.sessionId
  const where = row.cwd ? `, working directory ${row.cwd}` : ''
  return `${row.accountLabel}'s session ${short} (${row.title})${where}. Find it with: sideby history show ${row.sessionId}`
}

function mapOrcaChatStatus(state) {
  if (state === 'working') return 'busy'
  if (state === 'waiting' || state === 'blocked') return 'needs-you'
  return 'sleeping'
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
  const shortId = bareId.slice(0, 8)
  const addressableId = `${ORCA_SESSION_PREFIX}${bareId}`
  const label = `${account} · ${title} · ${shortId}`
  const status = mapOrcaChatStatus(opts.stateOverride ?? agent?.state)
  const actionHint =
    status === 'sleeping'
      ? `Wake and message it with \`orca orchestration send --to ${addressableId} --type question --subject "<subject>" --body "<text>"\`.`
      : `Message it with \`orca orchestration send --to ${addressableId} --type question --subject "<subject>" --body "<text>"\`.`
  const reference = cwd
    ? `Orca ${account} chat ${addressableId} (${title}), working directory ${cwd}. ${actionHint}`
    : `Orca ${account} chat ${addressableId} (${title}). ${actionHint}`
  const sessionId = `sleeping:${shortId}:${bareId.slice(-4)}`
  const accountBadge = typeof opts.accountBadge === 'string' ? opts.accountBadge : ''
  const bindingState = typeof opts.bindingState === 'string' ? opts.bindingState : ''
  const canTag = Boolean(opts.canTag)
  const tagKey = canTag ? sessionId : ''
  const panelSession = {
    label,
    account,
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

export function buildStatusBarUpdate(snapshot) {
  const current = snapshot.sessions.find((s) => s.isCurrent)
  if (current) {
    const tone = current.status === 'needs-you' ? 'warning' : current.status === 'busy' ? 'accent' : 'neutral'
    return {
      id: STATUS_BAR_ID,
      text: truncateLabel(current.label),
      icon: 'layers',
      tone,
      tooltip: `${current.label} — click to copy for AI`,
      visible: true,
    }
  }
  if (snapshot.error) {
    return {
      id: STATUS_BAR_ID,
      text: 'sideby · unavailable',
      icon: 'layers',
      tone: 'warning',
      tooltip: snapshot.error,
      visible: true,
    }
  }
  const count = snapshot.sessions.length
  const label = count === 1 ? 'sideby · 1 session' : `sideby · ${count} sessions`
  const needsAttention = snapshot.sessions.some((s) => s.status === 'needs-you')
  return {
    id: STATUS_BAR_ID,
    text: label,
    icon: 'layers',
    tone: needsAttention ? 'warning' : 'neutral',
    tooltip: count > 0 ? 'Click to open the sideby Sessions panel' : 'No running sideby sessions',
    visible: true,
  }
}

export function buildTargetBarUpdate(snapshot) {
  const oc = snapshot?.orcaChat
  if (!oc?.supported || (oc.agyAccountCount ?? 0) <= 1 || snapshot?.error) {
    return {
      id: CHAT_TARGET_BAR_ID,
      text: 'New Chat: Auto',
      icon: 'agent',
      tone: 'neutral',
      tooltip: 'Default agy account for new Antigravity Chats',
      visible: false,
    }
  }
  const target = oc.target
  const chosen = target?.resolvedLabel || target?.resolvedAccount || target?.account || 'Auto'
  const text = target?.mode === 'auto' ? `New Chat: Auto → ${chosen}` : `New Chat: ${chosen}`
  const needsSetup = oc.orcaManagedConflict || !oc.shimActive || oc.chatAgySignedOut === true
  const tooltip = oc.orcaManagedConflict
    ? 'Orca native Antigravity account is active — click to open sideby Sessions'
    : !oc.shimActive
      ? 'Setup needed (`sideby orca setup --yes`) before new Chats use this account — click to open sideby Sessions'
      : oc.chatAgySignedOut === true
        ? 'Main agy:main is signed out in Orca — click to open sideby Sessions'
        : `New Antigravity Chats open on ${chosen} — click to change in sideby Sessions`
  return {
    id: CHAT_TARGET_BAR_ID,
    text,
    icon: 'agent',
    tone: needsSetup ? 'warning' : 'neutral',
    tooltip,
    visible: true,
  }
}

let preferredOrcaBin = null

function orcaBins() {
  const raw = [
    preferredOrcaBin,
    process.env.ORCA_CLI_COMMAND,
    'orca',
    '/Applications/Orca.app/Contents/Resources/bin/orca',
  ].filter((b) => typeof b === 'string' && b.length > 0)
  return [...new Set(raw)]
}

function defaultReadSessions(signal) {
  const bin = process.env.SIDEBY_BIN || 'sideby'
  return new Promise((resolve) => {
    execFile(
      bin,
      ['sessions', '--json'],
      { timeout: COMMAND_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, signal },
      (err, stdout) => {
        if (err) {
          if (err.code === 'ABORT_ERR' || err.name === 'AbortError') {
            resolve({ sessions: [], error: null, aborted: true })
            return
          }
          if (err.code === 'ENOENT') {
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

function defaultReadOrcaCliAgents(signal) {
  const bins = orcaBins()
  const tryBin = (idx) => {
    if (idx >= bins.length) return Promise.resolve([])
    return new Promise((resolve) => {
      execFile(
        bins[idx],
        ['agent', 'list', '--json'],
        { timeout: ORCA_LIST_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, signal },
        (err, stdout) => {
          if (err) {
            if (err.code === 'ABORT_ERR' || err.name === 'AbortError') {
              resolve([])
              return
            }
            if (err.code === 'ENOENT' && preferredOrcaBin === bins[idx]) preferredOrcaBin = null
            resolve(tryBin(idx + 1))
            return
          }
          preferredOrcaBin = bins[idx]
          try {
            const parsed = JSON.parse(String(stdout ?? ''))
            const list = Array.isArray(parsed?.result?.agents) ? parsed.result.agents : []
            resolve(list)
          } catch {
            resolve([])
          }
        },
      )
    })
  }
  return tryBin(0)
}

function defaultReadOrcaChats(ids, signal, titles) {
  const bin = process.env.SIDEBY_BIN || 'sideby'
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
      child = spawn(bin, ['orca', 'chats', '--ids-stdin', '--json'], {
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

function runSidebyJsonCommand(args, signal, timeout = COMMAND_TIMEOUT_MS) {
  const bin = process.env.SIDEBY_BIN || 'sideby'
  return new Promise((resolve) => {
    execFile(bin, args, { timeout, maxBuffer: 2 * 1024 * 1024, signal }, (err, stdout, stderr) => {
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
      if (err.code === 'ENOENT') {
        resolve({ ok: false, error: NO_SIDEBY_MSG })
        return
      }
      try {
        const parsed = JSON.parse(String(stdout ?? ''))
        if (typeof parsed?.error === 'string' && parsed.error) {
          resolve({ ok: false, error: parsed.error })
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
    })
  })
}

const defaultSetOrcaTarget = (value, signal) =>
  runSidebyJsonCommand(['orca', 'target', String(value), '--yes', '--json'], signal)

const defaultSetOrcaAutoTag = (enabled, signal) =>
  runSidebyJsonCommand(['orca', 'auto-tag', enabled ? 'on' : 'off', '--yes', '--json'], signal)

const defaultTagOrcaChat = (orcaSessionId, signal) =>
  runSidebyJsonCommand(['orca', 'tag', String(orcaSessionId), '--yes', '--json'], signal)

const defaultSearchHistory = (words, signal) =>
  runSidebyJsonCommand(
    ['history', '--limit', String(HISTORY_LIMIT), '--json', '--', ...words],
    signal,
    HISTORY_SEARCH_TIMEOUT_MS,
  )

const defaultResumeHistory = (sessionId, account, signal) =>
  runSidebyJsonCommand(
    [
      'history',
      'open',
      sessionId,
      ...(account ? ['--account', account] : []),
      '--terminal',
      'orca',
      '--json',
    ],
    signal,
    HISTORY_RESUME_TIMEOUT_MS,
  )

function clipboardPrograms() {
  if (process.platform === 'darwin') return [['pbcopy', []]]
  if (process.platform === 'win32') return [['clip', []]]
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

function defaultOpenPanel() {
  const bins = orcaBins()
  const tryBin = (idx) => {
    if (idx >= bins.length) return Promise.resolve(false)
    return new Promise((resolve) => {
      execFile(
        bins[idx],
        ['plugin', 'open', PLUGIN_KEY, '--panel', PANEL_ID, '--json'],
        { timeout: OPEN_PANEL_TIMEOUT_MS, maxBuffer: 256 * 1024 },
        (err) => {
          if (!err) {
            preferredOrcaBin = bins[idx]
            resolve(true)
            return
          }
          if (err.code === 'ENOENT' && preferredOrcaBin === bins[idx]) preferredOrcaBin = null
          resolve(tryBin(idx + 1))
        },
      )
    })
  }
  return tryBin(0)
}

// WHY: the worker runs the Orca CLI with the handle it already holds instead of `sideby sessions open`, so a click
// does not wait for sideby to list every session again; the result is the same command the CLI runs (ADR-0113).
function defaultOpenInOrca(target) {
  const args =
    target.kind === 'tab'
      ? ['terminal', 'switch', '--terminal', target.handle, '--json']
      : ['worktree', 'activate', '--worktree', `path:${target.path}`, '--json']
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
            resolve({ ok: true })
            return
          }
          const code = parsed?.error?.code
          if (typeof code === 'string') {
            preferredOrcaBin = bins[idx]
            resolve({ ok: false, gone: GONE_CODES.has(code) })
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

let deps = {
  readSessions: defaultReadSessions,
  readOrcaCliAgents: defaultReadOrcaCliAgents,
  readOrcaChats: defaultReadOrcaChats,
  setOrcaTarget: defaultSetOrcaTarget,
  setOrcaAutoTag: defaultSetOrcaAutoTag,
  tagOrcaChat: defaultTagOrcaChat,
  copyText: defaultCopyText,
  openPanel: defaultOpenPanel,
  openInOrca: defaultOpenInOrca,
  searchHistory: defaultSearchHistory,
  resumeHistory: defaultResumeHistory,
  pollIntervalMs: DEFAULT_POLL_MS,
  eventDebounceMs: DEFAULT_EVENT_DEBOUNCE_MS,
  eventMinGapMs: DEFAULT_EVENT_MIN_GAP_MS,
  cliAgentsCacheMs: DEFAULT_CLI_AGENTS_CACHE_MS,
  orcaChatsCacheMs: DEFAULT_ORCA_CHATS_CACHE_MS,
  sessionsReuseMs: DEFAULT_SESSIONS_REUSE_MS,
}

// WHY: injectable seams let worker unit tests verify matching, projection, and copy paths without
// spawning real `sideby`, `orca`, or clipboard subprocesses.
export function setWorkerDepsForTest(overrides) {
  preferredOrcaBin = null
  deps = {
    readSessions: overrides?.readSessions ?? defaultReadSessions,
    readOrcaCliAgents: overrides?.readOrcaCliAgents ?? defaultReadOrcaCliAgents,
    readOrcaChats: overrides?.readOrcaChats ?? defaultReadOrcaChats,
    setOrcaTarget: overrides?.setOrcaTarget ?? defaultSetOrcaTarget,
    setOrcaAutoTag: overrides?.setOrcaAutoTag ?? defaultSetOrcaAutoTag,
    tagOrcaChat: overrides?.tagOrcaChat ?? defaultTagOrcaChat,
    copyText: overrides?.copyText ?? defaultCopyText,
    openPanel: overrides?.openPanel ?? defaultOpenPanel,
    openInOrca: overrides?.openInOrca ?? defaultOpenInOrca,
    searchHistory: overrides?.searchHistory ?? defaultSearchHistory,
    resumeHistory: overrides?.resumeHistory ?? defaultResumeHistory,
    pollIntervalMs: overrides?.pollIntervalMs ?? DEFAULT_POLL_MS,
    eventDebounceMs: overrides?.eventDebounceMs ?? DEFAULT_EVENT_DEBOUNCE_MS,
    eventMinGapMs: overrides?.eventMinGapMs ?? DEFAULT_EVENT_MIN_GAP_MS,
    cliAgentsCacheMs: overrides?.cliAgentsCacheMs ?? DEFAULT_CLI_AGENTS_CACHE_MS,
    orcaChatsCacheMs: overrides?.orcaChatsCacheMs ?? DEFAULT_ORCA_CHATS_CACHE_MS,
    sessionsReuseMs: overrides?.sessionsReuseMs ?? DEFAULT_SESSIONS_REUSE_MS,
  }
}

let activeCleanup = null

export default function activate(orca) {
  activeCleanup?.()

  const controller = new AbortController()
  const disposables = []
  let lastWorkspaceId = null
  let lastWorkspaceName = null
  let lastSnapshot = null
  let lastSnapshotJson = ''
  let lastStatusBarJson = ''
  let lastTargetBarJson = ''
  let targetBarShown = false
  let copyTargets = new Map()
  let tagTargets = new Map()
  let openTargets = new Map()
  let historyTargets = new Map()
  let openAccounts = new Map()
  let liveKeys = new Set()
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
  let consecutiveErrors = 0
  let pollSkipRemaining = 0
  let lastRefreshEndMs = 0
  let lastCliAgents = []
  let lastCliAgentsAt = 0
  let cliAgentsInvalidationGen = 0
  let lastOrcaChats = null
  let lastOrcaChatsById = null
  let lastOrcaChatsAt = 0
  let eventTimer = null
  let disposed = false
  const seenChatOrder = new Map()
  const eventStateById = new Map()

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

  async function readOrcaContext(overrideContext) {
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
    const workspaceById = new Map()
    const workspacePaths = []
    let agents = []

    const [wsListRes, agentsRes] = await Promise.all([
      orca.host
        .call('workspace.list', { includeStatus: false }, { signal: controller.signal })
        .catch(() => null),
      workspaceId
        ? orca.host.call('agents.list', { workspaceId }, { signal: controller.signal }).catch(() => null)
        : Promise.resolve(null),
    ])

    if (Array.isArray(wsListRes?.workspaces)) {
      for (const w of wsListRes.workspaces) {
        if (typeof w?.id === 'string' && typeof w?.path === 'string' && w.path) {
          workspaceById.set(w.id, w.path)
          if (w.hostId === 'local' || w.hostId === null || w.hostId === undefined) workspacePaths.push(w.path)
        }
      }
      const ws = wsListRes.workspaces.find((w) => w?.id === workspaceId)
      if (typeof ws?.path === 'string' && ws.path) workspacePath = ws.path
      if (!workspaceName && typeof ws?.name === 'string' && ws.name.trim()) workspaceName = ws.name.trim()
    }
    if (Array.isArray(agentsRes?.agents)) {
      agents = agentsRes.agents
    }

    return { workspaceId, workspaceName, workspacePath, workspaceById, workspacePaths, agents }
  }

  async function updateStatusBar(snapshot) {
    if (disposed) return
    const next = buildStatusBarUpdate(snapshot)
    const serialized = JSON.stringify(next)
    if (serialized !== lastStatusBarJson) {
      lastStatusBarJson = serialized
      try {
        await orca.host.call('statusBar.update', next, { signal: controller.signal })
      } catch (err) {
        lastStatusBarJson = ''
        orca.log(`statusBar.update failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    const nextTarget = buildTargetBarUpdate(snapshot)
    if (!nextTarget.visible && !targetBarShown) return
    const serializedTarget = JSON.stringify(nextTarget)
    if (serializedTarget === lastTargetBarJson) return
    lastTargetBarJson = serializedTarget
    try {
      await orca.host.call('statusBar.update', nextTarget, { signal: controller.signal })
      targetBarShown = nextTarget.visible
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
        lastCliAgents = Array.isArray(list) ? list : []
        // WHY: keep cache invalidated if a sessionId-less status event arrived while this CLI query was in flight (ADR-0088).
        const stale = cliAgentsInvalidationGen !== startGen
        lastCliAgentsAt = stale ? 0 : Date.now()
        if (!stale) {
          for (const [id, entry] of eventStateById) {
            if (entry.at <= fetchedAt) eventStateById.delete(id)
          }
        }
      }
      return Array.isArray(list) ? list : []
    } catch {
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
    const [rawResult, orcaCtx, cliAgents] = await Promise.all([
      canReuseSessions ? Promise.resolve(lastRawResult) : deps.readSessions(controller.signal),
      readOrcaContext(overrideContext),
      readCliAgentsCached(forceCliAgents),
    ])
    if (!disposed && !rawResult?.aborted) {
      sessionProblems = Array.isArray(rawResult?.problems) ? rawResult.problems : []
      if (!canReuseSessions) {
        lastRawResult = rawResult
        lastRawResultAt = Date.now()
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
    const rawSessions = uniqueSessions(Array.isArray(rawResult?.sessions) ? rawResult.sessions : [])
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
    const nextOpenTargets = new Map()
    const nextOpenAccounts = new Map()
    const nextLiveKeys = new Set()
    const liveOrcaIds = new Set()
    const orderById = new Map()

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
        if (a?.kind !== 'chat' || a?.hostId !== 'local') continue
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
          accountBadge = b.accountLabel || rawAccount
          bindingState = 'bound'
          canTag = Boolean(b.canTag)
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
      const openTarget = openTargetFor(s, orcaCtx.workspacePaths)
      if (openTarget) nextOpenTargets.set(s.sessionId, openTarget)
      if (typeof s.account === 'string' && s.account) {
        if (openTarget) nextOpenAccounts.set(s.sessionId, s.account)
        nextLiveKeys.add(historyKey(s))
      }
      const panelSession = toPanelSession(s, {
        openKind: openTarget?.kind,
        isCurrent: currentId !== null && s.sessionId === currentId,
        inWorkspace: isInWorkspacePath(s.cwd, orcaCtx.workspacePath),
        agentTitle: findMatchedAgentTitle(s, orcaCtx.agents),
        accountBadge,
        bindingState,
        canTag,
        ...(canTag && oid ? { tagKey: s.sessionId } : {}),
      })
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
        isInWorkspacePath(wsPath, orcaCtx.workspacePath)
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
      mapped.push(entry.panelSession)
      if (entry.panelSession.cwd) {
        nextOpenTargets.set(entry.panelSession.sessionId, {
          kind: 'workspace',
          path: deepestWorkspace(entry.panelSession.cwd, orcaCtx.workspacePaths) || entry.panelSession.cwd,
        })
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
      if (canTag) {
        nextTagTargets.set(entry.panelSession.sessionId, {
          orcaSessionId: bareId,
          accountLabel: accountBadge,
        })
      }
    }

    pruneSeenChatOrder(orderById)
    const sessions = sortSessions(mapped, orderById)
    copyTargets = nextCopyTargets
    tagTargets = nextTagTargets
    openTargets = nextOpenTargets
    openAccounts = nextOpenAccounts
    liveKeys = nextLiveKeys
    const orcaChat =
      chatsInfo && !rawResult?.error
        ? {
            supported: true,
            target: chatsInfo.target,
            options: Array.isArray(chatsInfo.options) ? chatsInfo.options : [],
            autoTag: Boolean(chatsInfo.autoTag),
            shimActive: Boolean(chatsInfo.shimActive),
            orcaManagedConflict: chatsInfo.orcaManagedConflict ?? null,
            chatAgySignedOut: chatsInfo.chatAgySignedOut ?? null,
            agyAccountCount: Number(chatsInfo.agyAccountCount) || 0,
          }
        : { supported: false, agyAccountCount: 0 }
    const snapshot = {
      sessions,
      workspaceName: orcaCtx.workspaceName,
      orcaChat,
      error: typeof rawResult?.error === 'string' ? rawResult.error : null,
      updatedAt: Date.now(),
    }
    const contentKey = JSON.stringify({
      sessions: snapshot.sessions,
      workspaceName: snapshot.workspaceName,
      orcaChat: snapshot.orcaChat,
      error: snapshot.error,
    })
    const changed = contentKey !== lastSnapshotJson
    lastSnapshot = snapshot
    lastSnapshotJson = contentKey
    await updateStatusBar(snapshot)
    if ((postToPanels || inFlightShouldPost) && changed && !disposed) {
      orca.panels.post('sessions.updated', snapshot)
    }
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
  function scheduleEventRefresh() {
    if (disposed || eventTimer) return
    const elapsed = lastRefreshEndMs > 0 ? Date.now() - lastRefreshEndMs : deps.eventMinGapMs
    const waitMs = Math.max(deps.eventDebounceMs, deps.eventMinGapMs - elapsed, 0)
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

  orca.panels.handle('sessions.list', async () => {
    if (lastSnapshot && Date.now() - lastSnapshot.updatedAt < FRESH_SNAPSHOT_MS) {
      return lastSnapshot
    }
    return refresh(false, undefined, false, { joinInFlight: true })
  })
  orca.panels.handle('sessions.refresh', async () => refresh(true, undefined, true))
  orca.panels.handle('sessions.copy', async (input) => {
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId : ''
    const as = input?.as === 'id' ? 'id' : 'reference'
    if (!sessionId) {
      return { ok: false, copied: false, text: '', as, error: 'Missing session id.' }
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
    const copied = await deps.copyText(text)
    return { ok: true, copied, text, label, as }
  })

  orca.panels.handle('sessions.open', async (input) => {
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId : ''
    const target = openTargets.get(sessionId)
    if (!target) {
      return { ok: false, error: 'This session does not run in Orca. Switch to the app it runs in.' }
    }
    const res = await deps.openInOrca(target)
    if (res?.ok) return { ok: true, kind: target.kind }
    void refresh(true, undefined, true)
    return {
      ok: false,
      gone: Boolean(res?.gone),
      error: res?.gone
        ? target.kind === 'tab'
          ? 'That tab is closed. List refreshed.'
          : 'That workspace is gone from Orca. List refreshed.'
        : 'Orca did not switch. Make sure Orca is open, then try again.',
    }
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
      const rows = []
      const targets = new Map()
      for (const r of raw) {
        const row = toPanelHistoryRow(r, openTargets, openAccounts)
        if (!row) continue
        if (row.action === 'resume' && Date.now() - (resuming.get(row.key) ?? 0) < RESUME_GUARD_MS)
          row.action = 'started'
        targets.set(row.key, {
          row,
          account: typeof r.account === 'string' ? r.account : '',
          reference: typeof r.reference === 'string' ? r.reference : '',
          continueCommand: typeof r.continueCommand === 'string' ? r.continueCommand : '',
        })
        rows.push(row)
      }
      // WHY: the panel shows only the newest page, so only its rows need a target.
      historyTargets = targets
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
    const copied = await deps.copyText(target.reference || safeHistoryReference(target.row))
    return { ok: true, copied, text: copied ? '' : safeHistoryReference(target.row), label: target.row.title }
  })

  orca.panels.handle('history.open', async (input) => {
    const target = historyTargets.get(typeof input?.key === 'string' ? input.key : '')
    if (!target) return { ok: false, error: 'Search again: this result is no longer known.' }
    const { sessionId } = target.row
    const open = openTargets.get(sessionId)
    const owner = openAccounts.get(sessionId)
    if (!open || (owner && owner !== target.account)) {
      return { ok: false, error: 'This session does not run in Orca now. Search again.' }
    }
    const res = await deps.openInOrca(open)
    if (res?.ok) return { ok: true, kind: open.kind }
    void refresh(true, undefined, true)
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
    if (since && Date.now() - since < RESUME_GUARD_MS) {
      return { ok: false, started: true, error: 'It was just started. Find its tab in Orca.' }
    }
    resuming.set(key, Date.now())
    // WHY: a session started after the search ran would be started a second time (ADR-0116).
    const fresh = await refresh(true, undefined, true)
    if (fresh.error) {
      resuming.delete(key)
      return { ok: false, error: `Could not check whether it is running already: ${fresh.error}` }
    }
    // WHY: `sideby sessions` names an Account it could not finish reading, or says it could not list processes; its
    // running sessions may then be missing from the list (ADR-0116).
    const unsure = sessionProblems.find(
      (p) => p.includes('running programs') || (target.account && p.includes(target.account)),
    )
    if (unsure) {
      resuming.delete(key)
      return { ok: false, error: `Could not tell whether it is running already: ${unsure}` }
    }
    if (liveKeys.has(key)) {
      resuming.delete(key)
      return { ok: false, started: true, error: 'It is running already. Search again to get Open.' }
    }
    const res = await deps.resumeHistory(sessionId, target.account, controller.signal)
    if (res?.ok && res.data?.opened === true) {
      target.row.action = 'started'
      void refresh(true, undefined, true)
      return { ok: true, surface: res.data.surface === 'chat' ? 'chat' : 'terminal' }
    }
    resuming.delete(key)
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

  orca.commands.register('sideby-sessions.copy-current', async () => {
    const snapshot = await refresh(true, undefined, true)
    const current = snapshot.sessions.find((s) => s.isCurrent)
    if (current) {
      const target = copyTargets.get(current.sessionId)
      const text = target?.referenceText ?? current.reference
      const copied = await deps.copyText(text)
      return copied ? `Copied for AI: ${current.label}` : `Clipboard unavailable. Copy manually:\n${text}`
    }
    if (snapshot.error) return snapshot.error
    const opened = await deps.openPanel()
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

  orca.commands.register('sideby-sessions.refresh', async () => {
    const snapshot = await refresh(true, undefined, true)
    if (snapshot.error) return snapshot.error
    const count = snapshot.sessions.length
    return count === 1 ? 'Refreshed: 1 session.' : `Refreshed: ${count} sessions.`
  })

  orca.commands.register('sideby-sessions.open-panel', async () => {
    const opened = await deps.openPanel()
    return opened ? 'Opened sideby Sessions.' : 'Could not open the sideby Sessions panel.'
  })

  disposables.push(
    orca.events.on('agent.status.changed', (event) => {
      // WHY: keep live status for background-workspace Orca-only Chats fresh inside the 60s CLI cache window (ADR-0088).
      const sid = stripOrcaPrefix(event?.sessionId)
      const st = typeof event?.state === 'string' ? event.state : ''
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
      scheduleEventRefresh()
    }),
  )

  disposables.push(
    orca.events.on('workspace.changed', async (event) => {
      await refresh(true, event.context ?? null, false, { reuseSessions: true })
    }),
  )

  let timer = null
  if (deps.pollIntervalMs > 0) {
    timer = setInterval(() => {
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
    if (timer) clearInterval(timer)
    if (eventTimer) {
      clearTimeout(eventTimer)
      eventTimer = null
    }
    for (const d of disposables) d?.dispose?.()
    activeCleanup = null
  }

  // WHY: a panel left open across a worker restart is waiting for a push, not asking again (ADR-0113).
  void refresh(true, undefined, false, { joinInFlight: true })
}

export function deactivate() {
  activeCleanup?.()
}
