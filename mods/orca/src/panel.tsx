// ADR-0088, ADR-0113, ADR-0116: Orca TSX components sidebar panel for sideby Live Sessions and past-session search. Uses a compact,
// hairline-separated two-line list that matches Orca's native sidebar density, persists the last
// snapshot to avoid blank reloads, supports workspace/attention tabs and live search, jumps to a
// session's Orca tab (or its workspace), and confirms actions in-place without layout shift.
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Code,
  EmptyState,
  Heading,
  IconButton,
  Input,
  type PanelContext,
  plugin,
  RelativeTime,
  Row,
  read,
  Select,
  Separator,
  Skeleton,
  Stack,
  set,
  Tab,
  Tabs,
  Text,
} from 'orca'

type SessionStatus = 'needs-you' | 'busy' | 'idle' | 'sleeping' | 'unknown'
type FilterTab = 'workspace' | 'all' | 'needs-you'
type BindingState = 'bound' | 'pre-existing' | 'unbound' | 'bound-disabled' | 'bound-missing' | 'unreadable'

interface PanelSession {
  label: string
  account?: string
  title?: string
  shortId?: string
  sessionId: string
  reference: string
  status: SessionStatus
  cwd?: string
  startedFrom?: string
  guessed: boolean
  isCurrent: boolean
  inWorkspace?: boolean
  accountBadge?: string
  bindingState?: BindingState
  canTag?: boolean
  tagKey?: string
  openKind?: 'tab' | 'workspace'
}

interface OrcaTargetOption {
  value: string
  label: string
  ref?: string
  disabled?: boolean
  quotaSummary?: string
}

interface OrcaTargetSummary {
  mode: 'auto' | 'pinned'
  value: string
  account?: string
  resolvedAccount?: string
  resolvedLabel?: string
}

interface OrcaChatSummary {
  supported: boolean
  target?: OrcaTargetSummary
  options?: OrcaTargetOption[]
  autoTag?: boolean
  shimActive?: boolean
  orcaManagedConflict?: boolean | null
  chatAgySignedOut?: boolean | null
  agyAccountCount: number
}

type PastAction = 'open' | 'elsewhere' | 'resume' | 'started'

interface PastSession {
  key: string
  sessionId: string
  title: string
  accountLabel: string
  family: string
  projectName?: string
  cwd?: string
  updatedAt?: string
  snippet?: string
  live: boolean
  action: PastAction
}

interface PastResults {
  query: string
  rows: PastSession[]
  total: number
  indexProgress?: number
  error?: string
}

interface HistorySearchResult {
  ok: boolean
  rows?: PastSession[]
  total?: number
  indexProgress?: number
  cancelled?: boolean
  error?: string
}

interface SessionsSnapshot {
  sessions: PanelSession[]
  workspaceName?: string | null
  orcaChat?: OrcaChatSummary
  error: string | null
  updatedAt: number | null
}

interface CopyResult {
  ok: boolean
  copied: boolean
  text: string
  label?: string
  as?: 'reference' | 'id'
  error?: string
}

interface ActionNotice {
  tone: 'warning' | 'danger'
  title: string
  detail?: string
  fallbackText?: string
}

declare module 'orca' {
  interface PluginRequests {
    'sessions.list': { output: SessionsSnapshot }
    'sessions.refresh': { output: SessionsSnapshot }
    'sessions.copy': { input: { sessionId: string; as: 'reference' | 'id' }; output: CopyResult }
    'sessions.open': {
      input: { sessionId: string }
      output: { ok: boolean; kind?: 'tab' | 'workspace'; gone?: boolean; error?: string }
    }
    'history.search': { input: { query: string }; output: HistorySearchResult }
    'history.resume': {
      input: { key: string }
      output: {
        ok: boolean
        started?: boolean
        surface?: 'chat' | 'terminal'
        error?: string
        continueCommand?: string
      }
    }
    'history.copy': { input: { key: string }; output: CopyResult }
    'history.open': {
      input: { key: string }
      output: { ok: boolean; kind?: 'tab' | 'workspace'; error?: string }
    }
    'orca.setTarget': { input: { value: string }; output: { ok: boolean; target?: string; error?: string } }
    'orca.setAutoTag': {
      input: { enabled: boolean }
      output: { ok: boolean; autoTag?: boolean; error?: string }
    }
    'orca.tagChat': {
      input: { tagKey: string }
      output: { ok: boolean; accountLabel?: string; title?: string; error?: string }
    }
  }
  interface PluginPanelEvents {
    'sessions.updated': SessionsSnapshot
  }
}

const sessionsAtom = atom<PanelSession[]>('sessions', [], { persist: 'plugin' })
const workspaceNameAtom = atom<string | null>('workspaceName', null, { persist: 'plugin' })
const orcaChatAtom = atom<OrcaChatSummary | null>('orcaChat', null, { persist: 'plugin' })
const loadedAtom = atom(false)
const loadingAtom = atom(false)
const errorAtom = atom<string | null>(null)
const updatedAtAtom = atom<number | null>(null)
const queryAtom = atom('')
const activeTabAtom = atom<FilterTab | null>(null)
const copiedKeyAtom = atom<string | null>(null)
const copyNoticeAtom = atom<ActionNotice | null>(null)
const targetSavingAtom = atom(false)
const autoTagSavingAtom = atom(false)
const taggingKeyAtom = atom<string | null>(null)
const openingIdAtom = atom<string | null>(null)
const openedIdAtom = atom<string | null>(null)
const OPENED_MS = 1500
// WHY: search results hold excerpts of the user's prompts and replies, so they live only in memory (ADR-0116).
const pastAtom = atom<PastResults | null>(null)
const pastLoadingAtom = atom(false)
const resumingIdAtom = atom<string | null>(null)
const resumedIdAtom = atom<string | null>(null)
const startedKeysAtom = atom<string[]>([])
const pastSlowAtom = atom(false)
const SLOW_SEARCH_MS = 4000
const SEARCH_DEBOUNCE_MS = 300
let searchTimer: ReturnType<typeof setTimeout> | null = null
let searchSeq = 0

function statusMeta(status: SessionStatus): { text: string; tone?: 'warning' | 'accent'; muted?: boolean } {
  if (status === 'needs-you') return { text: '● Needs you', tone: 'warning' }
  if (status === 'busy') return { text: '● Working', tone: 'accent' }
  if (status === 'idle') return { text: '○ Idle', muted: true }
  if (status === 'sleeping') return { text: '○ Sleeping', muted: true }
  return { text: '○ Running', muted: true }
}

function displayTitle(s: PanelSession): string {
  if (s.title?.trim()) return s.title.trim()
  const parts = s.label.split(' · ')
  return parts.length >= 3 ? parts.slice(1, -1).join(' · ') : s.label
}

function displayAccount(s: PanelSession): string {
  if (s.account?.trim()) return s.account.trim()
  const parts = s.label.split(' · ')
  return parts.length >= 2 ? parts[0].trim() : ''
}

/** The last folder of a path, or `repo / leaf` for a worktree under `.worktrees`; the full path stays searchable. */
function shortFolder(cwd: string): string {
  const parts = cwd.replace(/\/+$/, '').split('/').filter(Boolean)
  const wt = parts.lastIndexOf('.worktrees')
  if (wt > 0 && parts.length > wt + 1) return `${parts[wt - 1]} / ${parts[parts.length - 1]}`
  return parts[parts.length - 1] ?? cwd
}

function matchesQuery(s: PanelSession, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return true
  const haystack = [s.title, s.account, s.accountBadge, s.label, s.shortId, s.sessionId, s.cwd]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .join('\n')
    .toLowerCase()
  return q.split(/\s+/).every((word) => haystack.includes(word))
}

function applySnapshot(snapshot: SessionsSnapshot): void {
  const nextSessions = Array.isArray(snapshot?.sessions) ? snapshot.sessions : []
  const nextWorkspaceName =
    typeof snapshot?.workspaceName === 'string' && snapshot.workspaceName.trim()
      ? snapshot.workspaceName.trim()
      : null
  const nextOrcaChat = snapshot?.orcaChat ?? null
  const nextError = typeof snapshot?.error === 'string' ? snapshot.error : null
  const nextUpdatedAt = typeof snapshot?.updatedAt === 'number' ? snapshot.updatedAt : null

  if (JSON.stringify(read(sessionsAtom)) !== JSON.stringify(nextSessions)) {
    set(sessionsAtom, nextSessions)
  }
  if (read(workspaceNameAtom) !== nextWorkspaceName) set(workspaceNameAtom, nextWorkspaceName)
  if (JSON.stringify(read(orcaChatAtom)) !== JSON.stringify(nextOrcaChat)) {
    set(orcaChatAtom, nextOrcaChat)
  }
  if (read(errorAtom) !== nextError) set(errorAtom, nextError)
  if (read(updatedAtAtom) !== nextUpdatedAt) set(updatedAtAtom, nextUpdatedAt)
  if (!read(loadedAtom)) set(loadedAtom, true)
}

const LOAD_RETRIES = 3
const LOAD_RETRY_MS = 1500

async function loadSessions(method: 'sessions.list' | 'sessions.refresh', attempt = 0): Promise<void> {
  if (read(loadingAtom)) return
  set(loadingAtom, true)
  let retry = false
  try {
    const snapshot = await plugin.request(method)
    applySnapshot(snapshot)
  } catch (err) {
    // WHY: a worker that is restarting (plugin update, Orca reload) drops the first request, and the worker only
    // posts again when its data changes, so retry quietly before showing an error (ADR-0113).
    if (attempt < LOAD_RETRIES) retry = true
    else {
      set(errorAtom, err instanceof Error ? err.message : 'Could not reach the sideby worker.')
      set(loadedAtom, true)
    }
  } finally {
    set(loadingAtom, false)
  }
  if (retry) setTimeout(() => void loadSessions(method, attempt + 1), LOAD_RETRY_MS)
}

async function copySession(sessionId: string, as: 'reference' | 'id'): Promise<void> {
  const key = `${as}:${sessionId}`
  try {
    const res = await plugin.request('sessions.copy', { sessionId, as })
    if (!res.ok) {
      set(copiedKeyAtom, null)
      set(copyNoticeAtom, {
        tone: 'danger',
        title: 'Could not copy session',
        detail: res.error ?? 'Refresh the list and try again.',
      })
      return
    }
    if (res.copied) {
      set(copyNoticeAtom, null)
      set(copiedKeyAtom, key)
      return
    }
    set(copiedKeyAtom, null)
    set(copyNoticeAtom, {
      tone: 'warning',
      title: 'Copy manually (no clipboard tool found)',
      fallbackText: res.text,
    })
  } catch (err) {
    set(copiedKeyAtom, null)
    set(copyNoticeAtom, {
      tone: 'danger',
      title: 'Could not copy session',
      detail: err instanceof Error ? err.message : 'Unexpected worker error.',
    })
  }
}

async function openSession(sessionId: string): Promise<void> {
  if (read(openingIdAtom)) return
  set(openingIdAtom, sessionId)
  try {
    const res = await plugin.request('sessions.open', { sessionId })
    if (!res.ok) {
      set(openedIdAtom, null)
      set(copyNoticeAtom, {
        tone: 'warning',
        title: res.error ?? 'Orca did not switch. Make sure Orca is open, then try again.',
      })
      return
    }
    set(copyNoticeAtom, null)
    set(openedIdAtom, sessionId)
    setTimeout(() => {
      if (read(openedIdAtom) === sessionId) set(openedIdAtom, null)
    }, OPENED_MS)
  } catch (err) {
    set(copyNoticeAtom, {
      tone: 'danger',
      title: 'Could not open the session',
      detail: err instanceof Error ? err.message : 'Unexpected worker error.',
    })
  } finally {
    set(openingIdAtom, null)
  }
}

function changeQuery(value: string): void {
  set(queryAtom, value)
  if (searchTimer) clearTimeout(searchTimer)
  const q = value.trim()
  const seq = ++searchSeq
  if (!q) {
    set(pastLoadingAtom, false)
    if (read(pastAtom)) set(pastAtom, null)
    return
  }
  set(pastLoadingAtom, true)
  if (read(pastSlowAtom)) set(pastSlowAtom, false)
  searchTimer = setTimeout(() => void searchPast(q, seq), SEARCH_DEBOUNCE_MS)
  setTimeout(() => {
    if (seq === searchSeq && read(pastLoadingAtom)) set(pastSlowAtom, true)
  }, SLOW_SEARCH_MS)
}

async function searchPast(query: string, seq: number): Promise<void> {
  let next: PastResults
  try {
    const res = await plugin.request('history.search', { query })
    if (seq !== searchSeq || res.cancelled) return
    next = res.ok
      ? {
          query,
          rows: res.rows ?? [],
          total: res.total ?? 0,
          ...(res.indexProgress !== undefined ? { indexProgress: res.indexProgress } : {}),
        }
      : { query, rows: [], total: 0, error: res.error ?? 'sideby history failed.' }
  } catch (err) {
    if (seq !== searchSeq) return
    next = {
      query,
      rows: [],
      total: 0,
      error: err instanceof Error ? err.message : 'Could not reach the sideby worker.',
    }
  }
  if (JSON.stringify(read(pastAtom)) !== JSON.stringify(next)) set(pastAtom, next)
  // WHY: the worker keeps its own guard window and answers `started` inside it; a row it calls `resume` again has ended.
  const ended = new Set(next.rows.filter((r) => r.action === 'resume').map((r) => r.key))
  const keys = read(startedKeysAtom)
  if (keys.some((k) => ended.has(k)))
    set(
      startedKeysAtom,
      keys.filter((k) => !ended.has(k)),
    )
  set(pastLoadingAtom, false)
  if (read(pastSlowAtom)) set(pastSlowAtom, false)
}

function markStarted(key: string): void {
  const keys = read(startedKeysAtom)
  if (!keys.includes(key)) set(startedKeysAtom, [...keys, key])
}

async function resumePast(row: PastSession): Promise<void> {
  if (read(resumingIdAtom)) return
  set(resumingIdAtom, row.key)
  try {
    const res = await plugin.request('history.resume', { key: row.key })
    if (!res.ok) {
      set(resumedIdAtom, null)
      if (res.started) {
        markStarted(row.key)
        set(copyNoticeAtom, { tone: 'warning', title: res.error ?? 'It is running already.' })
        return
      }
      set(copyNoticeAtom, {
        tone: 'warning',
        title: `Could not resume "${row.title}" in Orca`,
        detail: res.continueCommand
          ? `${res.error ?? 'Orca did not open it.'} Paste this into a terminal instead:`
          : (res.error ?? 'Search again and retry.'),
        ...(res.continueCommand ? { fallbackText: res.continueCommand } : {}),
      })
      return
    }
    set(copyNoticeAtom, null)
    markStarted(row.key)
    set(resumedIdAtom, row.key)
    setTimeout(() => {
      if (read(resumedIdAtom) === row.key) set(resumedIdAtom, null)
    }, OPENED_MS)
  } catch (err) {
    set(copyNoticeAtom, {
      tone: 'danger',
      title: 'Could not resume the session',
      detail: err instanceof Error ? err.message : 'Unexpected worker error.',
    })
  } finally {
    set(resumingIdAtom, null)
  }
}

async function openPast(row: PastSession): Promise<void> {
  if (read(resumingIdAtom)) return
  set(resumingIdAtom, row.key)
  try {
    const res = await plugin.request('history.open', { key: row.key })
    if (!res.ok) {
      set(copyNoticeAtom, { tone: 'warning', title: res.error ?? 'Orca did not switch.' })
      return
    }
    set(copyNoticeAtom, null)
    set(resumedIdAtom, row.key)
    setTimeout(() => {
      if (read(resumedIdAtom) === row.key) set(resumedIdAtom, null)
    }, OPENED_MS)
  } catch (err) {
    set(copyNoticeAtom, {
      tone: 'danger',
      title: 'Could not open the session',
      detail: err instanceof Error ? err.message : 'Unexpected worker error.',
    })
  } finally {
    set(resumingIdAtom, null)
  }
}

async function copyPast(row: PastSession): Promise<void> {
  const key = `past:${row.key}`
  try {
    const res = await plugin.request('history.copy', { key: row.key })
    if (res.ok && res.copied) {
      set(copyNoticeAtom, null)
      set(copiedKeyAtom, key)
      return
    }
    set(copiedKeyAtom, null)
    set(
      copyNoticeAtom,
      res.ok
        ? { tone: 'warning', title: 'Copy manually (no clipboard tool found)', fallbackText: res.text }
        : { tone: 'danger', title: 'Could not copy session', detail: res.error ?? 'Search again and retry.' },
    )
  } catch (err) {
    set(copiedKeyAtom, null)
    set(copyNoticeAtom, {
      tone: 'danger',
      title: 'Could not copy session',
      detail: err instanceof Error ? err.message : 'Unexpected worker error.',
    })
  }
}

async function changeOrcaTarget(value: string): Promise<void> {
  if (read(targetSavingAtom)) return
  set(targetSavingAtom, true)
  try {
    const res = await plugin.request('orca.setTarget', { value })
    if (!res.ok) {
      set(copyNoticeAtom, {
        tone: 'danger',
        title: 'Could not update new Chat account',
        detail: res.error ?? 'Check your agy accounts in sideby and try again.',
      })
      return
    }
    set(copyNoticeAtom, null)
  } catch (err) {
    set(copyNoticeAtom, {
      tone: 'danger',
      title: 'Could not update new Chat account',
      detail: err instanceof Error ? err.message : 'Unexpected worker error.',
    })
  } finally {
    set(targetSavingAtom, false)
  }
}

async function toggleOrcaAutoTag(enabled: boolean): Promise<void> {
  if (read(autoTagSavingAtom)) return
  set(autoTagSavingAtom, true)
  try {
    const res = await plugin.request('orca.setAutoTag', { enabled })
    if (!res.ok) {
      set(copyNoticeAtom, {
        tone: 'danger',
        title: 'Could not update auto-tag setting',
        detail: res.error ?? 'Check your sideby setup and try again.',
      })
      return
    }
    set(copyNoticeAtom, null)
  } catch (err) {
    set(copyNoticeAtom, {
      tone: 'danger',
      title: 'Could not update auto-tag setting',
      detail: err instanceof Error ? err.message : 'Unexpected worker error.',
    })
  } finally {
    set(autoTagSavingAtom, false)
  }
}

async function tagChatTitle(tagKey: string): Promise<void> {
  if (read(taggingKeyAtom)) return
  set(taggingKeyAtom, tagKey)
  try {
    const res = await plugin.request('orca.tagChat', { tagKey })
    if (!res.ok) {
      set(copyNoticeAtom, {
        tone: 'warning',
        title: 'Could not tag Chat tab',
        detail: res.error ?? 'Give the Chat a custom title first, then try again.',
      })
      return
    }
    set(copyNoticeAtom, null)
  } catch (err) {
    set(copyNoticeAtom, {
      tone: 'danger',
      title: 'Could not tag Chat tab',
      detail: err instanceof Error ? err.message : 'Unexpected worker error.',
    })
  } finally {
    set(taggingKeyAtom, null)
  }
}

export function setup(ctx: PanelContext): void {
  set(loadedAtom, false)
  set(loadingAtom, false)
  set(errorAtom, null)
  set(copiedKeyAtom, null)
  set(copyNoticeAtom, null)
  set(targetSavingAtom, false)
  set(autoTagSavingAtom, false)
  set(taggingKeyAtom, null)
  set(openingIdAtom, null)
  set(openedIdAtom, null)
  set(resumingIdAtom, null)
  set(resumedIdAtom, null)
  if (read(queryAtom).trim()) changeQuery(read(queryAtom))
  ctx.subscriptions.push(plugin.on('sessions.updated', (snapshot) => applySnapshot(snapshot)))
  void loadSessions('sessions.list')
}

function accountBadgeTone(state?: BindingState): 'accent' | 'neutral' | 'warning' | 'danger' {
  if (state === 'bound') return 'neutral'
  if (state === 'bound-disabled') return 'warning'
  if (state === 'bound-missing') return 'danger'
  return 'neutral'
}

function renderOrcaPicker(orcaChat: OrcaChatSummary | null, targetSaving: boolean, autoTagSaving: boolean) {
  if (!orcaChat?.supported || orcaChat.agyAccountCount <= 1) return null
  const opts = (orcaChat.options ?? []).map((o) => ({
    value: o.value,
    label: o.quotaSummary ? `${o.label} (${o.quotaSummary})` : o.label,
    disabled: Boolean(o.disabled),
  }))
  const target = orcaChat.target
  const currentValue = target?.value || 'auto'
  const resolved = target?.resolvedLabel || target?.resolvedAccount || target?.account
  const statusTone = orcaChat.orcaManagedConflict ? 'warning' : orcaChat.shimActive ? 'success' : 'warning'
  const statusText = orcaChat.orcaManagedConflict
    ? 'Orca account active'
    : orcaChat.shimActive
      ? 'Ready'
      : 'Setup needed'
  const hint =
    target?.mode === 'auto'
      ? resolved
        ? `Auto currently picks ${resolved} (by cached Gemini quota).`
        : 'Auto picks the enabled agy account with the most quota.'
      : resolved
        ? `New Antigravity Chats open on ${resolved}.`
        : 'Applies to your next new Antigravity Chat.'

  return (
    <Box border radius="md" background="card" paddingX="sm" paddingY="sm" gap="xs">
      <Row justify="between" align="center" gap="xs" wrap>
        <Text size="xs" weight="medium">
          New Antigravity Chat
        </Text>
        <Badge tone={statusTone}>{statusText}</Badge>
      </Row>

      {opts.length > 0 ? (
        <Select
          label="Default account for new Antigravity Chats"
          labelHidden
          value={currentValue}
          options={opts}
          disabled={targetSaving || Boolean(orcaChat.orcaManagedConflict)}
          onChange={(next) => void changeOrcaTarget(next)}
        />
      ) : null}

      <Text muted size="xs">
        {hint}
      </Text>

      <Row justify="between" align="center" gap="xs">
        <Text muted size="xs">
          Add [agy00x] to new tab titles
        </Text>
        <Button
          size="xs"
          variant={orcaChat.autoTag ? 'solid' : 'outline'}
          icon="edit"
          disabled={autoTagSaving}
          onPress={() => void toggleOrcaAutoTag(!orcaChat.autoTag)}
        >
          {autoTagSaving ? 'Saving…' : orcaChat.autoTag ? 'On' : 'Off'}
        </Button>
      </Row>

      {orcaChat.orcaManagedConflict ? (
        <Callout tone="warning" icon="warning" title="Orca account switching is active">
          <Text size="xs">
            Turn off Orca&apos;s built-in Antigravity account in Settings → Accounts so sideby controls new
            Chats.
          </Text>
        </Callout>
      ) : !orcaChat.shimActive ? (
        <Callout tone="warning" icon="warning" title="Shim setup needed for new Chats">
          <Text size="xs">
            Run <Code>sideby orca setup --yes</Code> (or set it up in the sideby web panel), then restart Orca
            once.
          </Text>
        </Callout>
      ) : orcaChat.chatAgySignedOut === true ? (
        <Callout tone="warning" icon="warning" title="Main agy:main appears signed out in Orca">
          <Text size="xs">
            Run <Code>sideby login agy:main</Code> so Antigravity Chat startup checks pass.
          </Text>
        </Callout>
      ) : null}
    </Box>
  )
}

function renderSessionList(
  list: readonly PanelSession[],
  copiedKey: string | null,
  taggingKey: string | null,
  showFolder: boolean,
  emptyTitle: string,
  emptyDescription: string,
  hasQuery: boolean,
) {
  if (list.length === 0) {
    // WHY: with words typed, past sessions are listed below, so a full empty state here would push them away (ADR-0116).
    if (hasQuery) {
      return (
        <Row justify="between" align="center" gap="xs">
          <Text size="xs" muted>
            No running session matches.
          </Text>
          <Button size="xs" variant="ghost" onPress={() => changeQuery('')}>
            Clear search
          </Button>
        </Row>
      )
    }
    return <EmptyState icon="layers" title={emptyTitle} description={emptyDescription} />
  }

  const openingId = read(openingIdAtom)
  const openedId = read(openedIdAtom)
  return (
    <Box border radius="md" background="card" gap="none">
      {list.map((s, idx) => {
        const refCopied = copiedKey === `reference:${s.sessionId}`
        const account = displayAccount(s)
        const title = displayTitle(s)
        const st = statusMeta(s.status)
        const showAccountInSub = !s.accountBadge || s.bindingState === 'unbound'
        const opening = openingId === s.sessionId
        const opened = openedId === s.sessionId
        // WHY: Orca's Row does not shrink a truncated Text, so anything long gets a line of its own and the status
        // line holds only short words (ADR-0113).
        const details = [
          showAccountInSub ? account : '',
          showFolder && s.cwd ? shortFolder(s.cwd) : '',
          s.guessed ? 'guessed' : '',
          !s.openKind && s.status !== 'sleeping' ? 'not in Orca' : '',
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <Stack key={s.sessionId} gap="none">
            {idx > 0 ? <Separator /> : null}
            <Box paddingX="sm" paddingY="xs" gap="xs" background={s.isCurrent ? 'accent' : 'none'}>
              <Text weight="medium" size="sm" truncate>
                {title}
              </Text>
              {details ? (
                <Text muted size="xs" truncate>
                  {details}
                </Text>
              ) : null}

              <Row justify="between" align="center" gap="xs">
                <Row gap="xs" align="center">
                  <Text size="xs" weight="medium" tone={st.tone} muted={st.muted}>
                    {st.text}
                  </Text>
                  {s.isCurrent ? <Badge tone="accent">Current</Badge> : null}
                  {s.accountBadge ? (
                    <Badge tone={accountBadgeTone(s.bindingState)}>{s.accountBadge}</Badge>
                  ) : null}
                </Row>
                <Row gap="none" align="center">
                  {s.canTag && s.tagKey && s.accountBadge ? (
                    <IconButton
                      icon="edit"
                      label={`Add [${s.accountBadge}] to this Chat tab title`}
                      size="xs"
                      variant="ghost"
                      disabled={taggingKey === s.tagKey}
                      onPress={() => void tagChatTitle(s.tagKey!)}
                    />
                  ) : null}
                  {s.openKind && !s.isCurrent ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      tone={opened ? 'success' : undefined}
                      icon={opened ? 'check' : s.openKind === 'tab' ? 'terminal' : 'folder'}
                      tooltip={
                        s.openKind === 'tab'
                          ? 'Switch to this terminal tab in Orca'
                          : "Open this worktree in Orca (its tab can't be focused directly)"
                      }
                      disabled={opening}
                      onPress={() => void openSession(s.sessionId)}
                    >
                      {s.openKind === 'tab' ? 'Open' : 'Workspace'}
                    </Button>
                  ) : null}
                  <IconButton
                    icon={refCopied ? 'check' : 'copy'}
                    label="Copy session summary and ID"
                    tooltip={refCopied ? 'Copied' : 'Copy session summary and ID for another AI'}
                    size="xs"
                    variant="ghost"
                    tone={refCopied ? 'success' : undefined}
                    onPress={() => void copySession(s.sessionId, 'reference')}
                  />
                </Row>
              </Row>
            </Box>
          </Stack>
        )
      })}
    </Box>
  )
}

function familyName(family: string): string {
  const names: Record<string, string> = {
    claude: 'Claude Code',
    codex: 'Codex',
    grok: 'Grok',
    agy: 'Antigravity',
    pi: 'pi',
  }
  return names[family] ?? family
}

function renderPastSessions(
  past: PastResults | null,
  loading: boolean,
  shownLive: ReadonlySet<string>,
  copiedKey: string | null,
  slow: boolean,
) {
  if (!past && !loading) return null
  const started = new Set(read(startedKeysAtom))
  const rows = (past?.rows ?? [])
    .filter((r) => !shownLive.has(`${r.accountLabel}\u0000${r.sessionId}`))
    .map((r) => (r.action === 'resume' && started.has(r.key) ? { ...r, action: 'started' as const } : r))
  const count =
    past && !past.error
      ? past.total > past.rows.length
        ? `${past.rows.length} of ${past.total.toLocaleString()}`
        : String(past.total)
      : ''
  const resumingId = read(resumingIdAtom)
  const resumedId = read(resumedIdAtom)
  const openingId = read(openingIdAtom)
  const openedId = read(openedIdAtom)
  return (
    <Stack gap="xs">
      <Row justify="between" align="center" gap="xs">
        <Row gap="xs" align="center">
          <Text size="xs" weight="medium" muted>
            Past sessions
          </Text>
          {count ? (
            <Text size="xs" muted>
              {count}
            </Text>
          ) : null}
        </Row>
        {loading ? (
          <Text size="xs" muted>
            {slow ? 'Building the search index…' : 'Searching…'}
          </Text>
        ) : past?.indexProgress !== undefined ? (
          <Text size="xs" muted>
            {`Indexing ${past.indexProgress}%`}
          </Text>
        ) : null}
      </Row>
      {past?.error ? (
        <Callout tone="danger" icon="warning" title="Could not search past sessions">
          <Stack gap="xs">
            <Text size="xs">{past.error}</Text>
            <Row gap="xs">
              <Button size="xs" variant="outline" icon="refresh" onPress={() => changeQuery(read(queryAtom))}>
                Try again
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : !past && loading ? (
        <Skeleton shape="block" lines={2} label="Searching past sessions" />
      ) : past && rows.length === 0 ? (
        <Text size="xs" muted>
          {past.rows.length > 0
            ? 'Every match is already listed above.'
            : 'No past sessions match. Try another word, or widen the time range on the History page of the sideby panel.'}
        </Text>
      ) : rows.length > 0 ? (
        <Box border radius="md" background="card" gap="none">
          {rows.map((r, idx) => {
            const copied = copiedKey === `past:${r.key}`
            const where = [
              r.accountLabel,
              r.cwd ? shortFolder(r.cwd) : (r.projectName ?? ''),
              r.action === 'elsewhere' ? 'running outside Orca' : '',
            ]
              .filter(Boolean)
              .join(' · ')
            const updatedMs = r.updatedAt ? Date.parse(r.updatedAt) : Number.NaN
            const busy = resumingId === r.key || openingId === r.sessionId
            const done = resumedId === r.key || openedId === r.sessionId
            return (
              <Stack key={r.key} gap="none">
                {idx > 0 ? <Separator /> : null}
                <Box paddingX="sm" paddingY="xs" gap="xs">
                  <Text weight="medium" size="sm" truncate>
                    {r.title}
                  </Text>
                  {where ? (
                    <Text muted size="xs" truncate>
                      {where}
                    </Text>
                  ) : null}
                  {r.snippet ? (
                    <Text muted size="xs" truncate>
                      {r.snippet}
                    </Text>
                  ) : null}
                  <Row justify="between" align="center" gap="xs">
                    <Row gap="xs" align="center">
                      <Text size="xs" muted>
                        {familyName(r.family)}
                      </Text>
                      {r.live ? (
                        <Text size="xs" weight="medium" tone="accent">
                          ● Running
                        </Text>
                      ) : null}
                      {Number.isFinite(updatedMs) ? <RelativeTime at={updatedMs} muted /> : null}
                    </Row>
                    <Row gap="none" align="center">
                      {r.action === 'open' ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          tone={done ? 'success' : undefined}
                          icon={done ? 'check' : 'terminal'}
                          tooltip="Switch to this session in Orca"
                          disabled={busy}
                          onPress={() => void openPast(r)}
                        >
                          Open
                        </Button>
                      ) : r.action === 'resume' || (r.action === 'started' && done) ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          tone={done ? 'success' : undefined}
                          icon={done ? 'check' : 'play'}
                          tooltip="Continue this session in Orca, in its folder and account"
                          disabled={busy || done || Boolean(resumingId)}
                          onPress={() => void resumePast(r)}
                        >
                          {busy ? 'Opening…' : 'Resume'}
                        </Button>
                      ) : r.action === 'started' ? (
                        <Text size="xs" muted>
                          Started
                        </Text>
                      ) : null}
                      <IconButton
                        icon={copied ? 'check' : 'copy'}
                        label="Copy session summary and ID"
                        tooltip={copied ? 'Copied' : 'Copy session summary and ID for another AI'}
                        size="xs"
                        variant="ghost"
                        tone={copied ? 'success' : undefined}
                        onPress={() => void copyPast(r)}
                      />
                    </Row>
                  </Row>
                </Box>
              </Stack>
            )
          })}
        </Box>
      ) : null}
    </Stack>
  )
}

export default function SidebySessionsPanel() {
  const sessions = read(sessionsAtom)
  const workspaceName = read(workspaceNameAtom)
  const orcaChat = read(orcaChatAtom)
  const loaded = read(loadedAtom)
  const loading = read(loadingAtom)
  const error = read(errorAtom)
  const updatedAt = read(updatedAtAtom)
  const query = read(queryAtom)
  const chosenTab = read(activeTabAtom)
  const copiedKey = read(copiedKeyAtom)
  const copyNotice = read(copyNoticeAtom)
  const targetSaving = read(targetSavingAtom)
  const autoTagSaving = read(autoTagSavingAtom)
  const taggingKey = read(taggingKeyAtom)
  const past = read(pastAtom)
  const pastLoading = read(pastLoadingAtom)

  const workspaceSessions = sessions.filter((s) => s.inWorkspace)
  const needsYouSessions = sessions.filter((s) => s.status === 'needs-you')

  const hasWorkspaceGroup = workspaceSessions.length > 0
  const hasNeedsYouGroup = needsYouSessions.length > 0
  const effectiveTab: FilterTab =
    chosenTab === 'workspace' && hasWorkspaceGroup
      ? 'workspace'
      : chosenTab === 'needs-you' && hasNeedsYouGroup
        ? 'needs-you'
        : chosenTab === 'all'
          ? 'all'
          : hasWorkspaceGroup
            ? 'workspace'
            : 'all'

  const filteredAll = sessions.filter((s) => matchesQuery(s, query))
  const filteredWorkspace = workspaceSessions.filter((s) => matchesQuery(s, query))
  const filteredNeedsYou = needsYouSessions.filter((s) => matchesQuery(s, query))
  const hasQuery = query.trim().length > 0
  const visibleLive =
    effectiveTab === 'workspace'
      ? filteredWorkspace
      : effectiveTab === 'needs-you'
        ? filteredNeedsYou
        : filteredAll
  const shownLive = new Set(visibleLive.map((s) => `${displayAccount(s)}\u0000${s.sessionId}`))
  const shortWorkspace =
    workspaceName && workspaceName.length > 10 ? `${workspaceName.slice(0, 9)}…` : workspaceName
  const workspaceTabLabel = shortWorkspace
    ? `${shortWorkspace} (${workspaceSessions.length})`
    : `Here (${workspaceSessions.length})`

  return (
    <Stack gap="sm">
      <Row justify="between" align="center" gap="xs">
        <Row gap="xs" align="center">
          <Heading level={3}>sideby Sessions</Heading>
          {loaded || sessions.length > 0 ? (
            <Text muted size="xs">
              {String(sessions.length)}
            </Text>
          ) : null}
        </Row>
        <IconButton
          icon="refresh"
          label="Refresh sessions"
          tooltip="Refresh sessions"
          size="xs"
          variant="ghost"
          disabled={loading}
          onPress={() => void loadSessions('sessions.refresh')}
        />
      </Row>

      {renderOrcaPicker(orcaChat, targetSaving, autoTagSaving)}

      {copyNotice ? (
        <Callout tone={copyNotice.tone} icon="warning" title={copyNotice.title}>
          {copyNotice.detail ? (
            <Text size="xs" muted>
              {copyNotice.detail}
            </Text>
          ) : null}
          {copyNotice.fallbackText ? <Code block>{copyNotice.fallbackText}</Code> : null}
        </Callout>
      ) : null}

      {error ? (
        <Callout tone="danger" icon="warning" title="Could not read sideby sessions">
          <Stack gap="xs">
            <Text size="xs">{error}</Text>
            <Row gap="xs">
              <Button
                size="xs"
                variant="outline"
                icon="refresh"
                disabled={loading}
                onPress={() => void loadSessions('sessions.refresh')}
              >
                Try again
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : null}

      {!loaded && sessions.length === 0 ? (
        <Stack gap="sm">
          <Skeleton shape="block" lines={2} label="Loading sessions" />
          <Skeleton shape="block" lines={2} label="Loading sessions" />
        </Stack>
      ) : null}

      {loaded || sessions.length > 0 ? (
        <Input
          type="search"
          label="Search sessions"
          labelHidden
          value={query}
          placeholder="Search all sessions: what you asked, title, folder…"
          onChange={changeQuery}
        />
      ) : null}

      {loaded && !error && sessions.length === 0 && !hasQuery ? (
        <EmptyState
          icon="terminal"
          title="No running sessions"
          description="Start an AI with sideby run, or open a Chat in Orca, and it will show up here."
        >
          <Button
            size="xs"
            variant="outline"
            icon="refresh"
            onPress={() => void loadSessions('sessions.refresh')}
          >
            Refresh
          </Button>
        </EmptyState>
      ) : null}

      {sessions.length > 0 ? (
        <Stack gap="sm">
          {hasWorkspaceGroup || hasNeedsYouGroup ? (
            <Tabs
              label="Session groups"
              value={effectiveTab}
              onChange={(next) => set(activeTabAtom, next as FilterTab)}
            >
              {hasWorkspaceGroup ? (
                <Tab value="workspace" label={workspaceTabLabel}>
                  {renderSessionList(
                    filteredWorkspace,
                    copiedKey,
                    taggingKey,
                    false,
                    'No matching sessions here',
                    'Try another keyword or switch to All.',
                    hasQuery,
                  )}
                </Tab>
              ) : null}
              {hasNeedsYouGroup ? (
                <Tab value="needs-you" label={`Needs you (${needsYouSessions.length})`}>
                  {renderSessionList(
                    filteredNeedsYou,
                    copiedKey,
                    taggingKey,
                    true,
                    'Nothing needs your attention',
                    'Sessions waiting for input appear here.',
                    hasQuery,
                  )}
                </Tab>
              ) : null}
              <Tab value="all" label={`All (${sessions.length})`}>
                {renderSessionList(
                  filteredAll,
                  copiedKey,
                  taggingKey,
                  true,
                  'No matching sessions',
                  'Try a different keyword or clear the search box.',
                  hasQuery,
                )}
              </Tab>
            </Tabs>
          ) : (
            renderSessionList(
              filteredAll,
              copiedKey,
              taggingKey,
              true,
              'No matching sessions',
              'Try a different keyword or clear the search box.',
              hasQuery,
            )
          )}
        </Stack>
      ) : null}

      {renderPastSessions(past, pastLoading, shownLive, copiedKey, read(pastSlowAtom))}

      {sessions.length > 0 && updatedAt ? (
        <Row justify="end" align="center">
          <RelativeTime at={Math.min(updatedAt, Date.now() - 1000)} muted />
        </Row>
      ) : null}
    </Stack>
  )
}
