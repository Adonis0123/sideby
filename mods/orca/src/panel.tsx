// ADR-0088: Orca TSX components sidebar panel for sideby Live Sessions. Uses a compact,
// hairline-separated list that matches Orca's native sidebar density, persists the last
// snapshot to avoid blank reloads, supports workspace/attention tabs and live search, and
// confirms copy actions in-place without layout shift.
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

function statusMeta(status: SessionStatus): { text: string; tone?: 'warning' | 'accent'; muted?: boolean } {
  if (status === 'needs-you') return { text: '● Needs you', tone: 'warning' }
  if (status === 'busy') return { text: '● Working', tone: 'accent' }
  if (status === 'idle') return { text: '○ Idle', muted: true }
  if (status === 'sleeping') return { text: '○ Sleeping', muted: true }
  return { text: '○ Running', muted: true }
}

function shortPath(cwd: string): string {
  return cwd.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~')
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

function displayShortId(s: PanelSession): string {
  return s.shortId?.trim() || s.sessionId.slice(0, 8)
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

async function loadSessions(method: 'sessions.list' | 'sessions.refresh'): Promise<void> {
  if (read(loadingAtom)) return
  set(loadingAtom, true)
  try {
    const snapshot = await plugin.request(method)
    applySnapshot(snapshot)
  } catch (err) {
    set(errorAtom, err instanceof Error ? err.message : 'Could not reach the sideby worker.')
    set(loadedAtom, true)
  } finally {
    set(loadingAtom, false)
  }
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
  ctx.subscriptions.push(plugin.on('sessions.updated', (snapshot) => applySnapshot(snapshot)))
  void loadSessions('sessions.list')
}

function accountBadgeTone(state?: BindingState): 'accent' | 'neutral' | 'warning' | 'danger' {
  if (state === 'bound') return 'accent'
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
      ? 'Shim active'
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
          Auto-tag new tabs with [agy00x]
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
    return (
      <EmptyState icon={hasQuery ? 'search' : 'layers'} title={emptyTitle} description={emptyDescription}>
        {hasQuery ? (
          <Button size="xs" variant="outline" onPress={() => set(queryAtom, '')}>
            Clear search
          </Button>
        ) : null}
      </EmptyState>
    )
  }

  return (
    <Box border radius="md" background="card" gap="none">
      {list.map((s, idx) => {
        const refKey = `reference:${s.sessionId}`
        const idKey = `id:${s.sessionId}`
        const refCopied = copiedKey === refKey
        const idCopied = copiedKey === idKey
        const account = displayAccount(s)
        const shortId = displayShortId(s)
        const title = displayTitle(s)
        const st = statusMeta(s.status)
        const showAccountInSub = !s.accountBadge || s.bindingState === 'unbound'
        const subtitle = [shortId, showAccountInSub ? account : '', s.guessed ? 'guessed' : '']
          .filter(Boolean)
          .join(' · ')
        return (
          <Stack key={s.sessionId} gap="none">
            {idx > 0 ? <Separator /> : null}
            <Box paddingX="sm" paddingY="sm" gap="xs" background={s.isCurrent ? 'accent' : 'none'}>
              <Row justify="between" align="center" gap="xs" wrap>
                <Text weight="medium" size="sm">
                  {title}
                </Text>
                {s.accountBadge ? (
                  <Badge tone={accountBadgeTone(s.bindingState)}>{s.accountBadge}</Badge>
                ) : null}
              </Row>

              {showFolder && s.cwd ? (
                <Text muted size="xs" truncate>
                  {shortPath(s.cwd)}
                </Text>
              ) : null}

              <Row justify="between" align="center" gap="xs" wrap>
                <Row gap="xs" align="center" wrap>
                  <Text size="xs" weight="medium" tone={st.tone} muted={st.muted}>
                    {st.text}
                  </Text>
                  {s.isCurrent ? <Badge tone="accent">This chat</Badge> : null}
                  <Text muted size="xs">
                    {subtitle}
                  </Text>
                </Row>

                <Row gap="xs" align="center" wrap>
                  {s.canTag && s.tagKey && s.accountBadge ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      icon="edit"
                      tooltip={`Add [${s.accountBadge}] prefix to this Chat tab title`}
                      disabled={taggingKey === s.tagKey}
                      onPress={() => void tagChatTitle(s.tagKey!)}
                    >
                      {taggingKey === s.tagKey ? 'Tagging…' : `Tag [${s.accountBadge}]`}
                    </Button>
                  ) : null}
                  <Button
                    size="xs"
                    variant={refCopied ? 'solid' : 'outline'}
                    tone={refCopied ? 'success' : undefined}
                    icon={refCopied ? 'check' : 'copy'}
                    tooltip="Copy for AI — paste into another chat to reference or message this session"
                    onPress={() => void copySession(s.sessionId, 'reference')}
                  >
                    {refCopied ? 'Copied' : 'Copy'}
                  </Button>
                  <Button
                    size="xs"
                    variant={idCopied ? 'outline' : 'ghost'}
                    tone={idCopied ? 'success' : undefined}
                    icon={idCopied ? 'check' : undefined}
                    tooltip="Copy bare session ID"
                    onPress={() => void copySession(s.sessionId, 'id')}
                  >
                    {idCopied ? 'Copied' : 'ID'}
                  </Button>
                </Row>
              </Row>
            </Box>
          </Stack>
        )
      })}
    </Box>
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

      {loaded && !error && sessions.length === 0 ? (
        <EmptyState
          icon="terminal"
          title="No running sessions"
          description="Start an account with sideby run, or open a local Agent Chat in Orca, and it will appear here."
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
          <Input
            type="search"
            label="Filter sessions"
            labelHidden
            value={query}
            placeholder="Search title, folder, or id…"
            onChange={(value) => set(queryAtom, value)}
          />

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

      {(loaded || sessions.length > 0) && sessions.length > 0 ? (
        <Row justify="between" align="center" gap="xs" wrap>
          <Text muted size="xs">
            Paste Copy into another chat, or type /id inside any chat.
          </Text>
          {updatedAt ? <RelativeTime at={updatedAt} muted /> : null}
        </Row>
      ) : null}
    </Stack>
  )
}
