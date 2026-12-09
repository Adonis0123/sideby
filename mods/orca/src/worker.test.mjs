// ADR-0088: unit tests for the Orca worker (run via `orca plugin test mods/orca`).
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker.mjs'

let activeWorker

afterEach(async () => {
  if (activeWorker) {
    await activeWorker.deactivate()
    activeWorker = undefined
  }
  main.setWorkerDepsForTest(null)
})

const SAMPLE_RAW = [
  {
    account: 'agy:main',
    accountLabel: 'agy:main',
    family: 'agy',
    sessionId: '61230c3d-1111-4111-8111-111111111111',
    title: 'Fix login',
    label: 'agy:main · Fix login · 61230c3d',
    status: 'busy',
    cwd: '/work/demo-repo',
    pid: 4242,
    transcript: '/tmp/fake-transcript.jsonl',
    startedFrom: 'orca',
    orcaSessionId: 'orca-chat-1',
    guessed: false,
    reference: "agy:main's session 61230c3d (Fix login), working directory /work/demo-repo.",
    resumeCommand: 'sideby run agy:main -- --conversation 61230c3d-1111-4111-8111-111111111111',
  },
  {
    account: 'claude:work',
    accountLabel: 'claude:work',
    family: 'claude',
    sessionId: 'a4b5c6d7-2222-4222-8222-222222222222',
    title: 'Docs pass',
    label: 'claude:work · Docs pass · a4b5c6d7',
    status: 'idle',
    cwd: '/work/demo-repo',
    pid: 5151,
    startedFrom: 'orca',
    guessed: false,
    reference: "claude:work's session a4b5c6d7 (Docs pass), working directory /work/demo-repo.",
    resumeCommand: 'sideby resume claude -- --resume a4b5c6d7-2222-4222-8222-222222222222',
  },
]

test('projects only minimal panel fields and stays on session count without host focus confirmation', async () => {
  main.setWorkerDepsForTest({
    // WHY: two processes claiming one session (an older Orca shared agy acp left running) give one row, not two.
    readSessions: async () => ({
      sessions: [{ ...SAMPLE_RAW[0], guessed: true, pid: 4001 }, SAMPLE_RAW[0]],
      error: null,
    }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    copyText: async () => true,
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'demo-repo',
        terminals: [],
      },
      'agents.list': {
        agents: [
          {
            terminalId: null,
            title: 'Fix login',
            agent: 'antigravity',
            state: 'working',
            stateStartedAt: 100,
            sessionId: SAMPLE_RAW[0].sessionId,
          },
        ],
      },
    },
  })

  activeWorker = await mountWorker(main, { host })
  const snapshot = await activeWorker.request('sessions.list')

  assert.equal(snapshot.error, null)
  assert.equal(snapshot.orcaChat.supported, false)
  assert.equal(snapshot.sessions.length, 1)
  assert.equal(snapshot.sessions[0].guessed, false)
  assert.deepEqual(Object.keys(snapshot.sessions[0]).sort(), [
    'account',
    'accountBadge',
    'bindingState',
    'cwd',
    'guessed',
    'inWorkspace',
    'isCurrent',
    'label',
    'reference',
    'sessionId',
    'shortId',
    'startedFrom',
    'status',
    'title',
  ])
  assert.equal('orcaSessionId' in snapshot.sessions[0], false)
  assert.equal('transcript' in snapshot.sessions[0], false)
  assert.equal('pid' in snapshot.sessions[0], false)
  assert.equal(snapshot.sessions[0].reference, '')
  assert.equal(snapshot.sessions[0].isCurrent, false)
  assert.equal(snapshot.sessions[0].title, 'Fix login')
  assert.equal(snapshot.sessions[0].shortId, '61230c3d')

  const statusUpdates = host.callsOf('statusBar.update')
  assert.ok(statusUpdates.length >= 1)
  const lastUpdate = statusUpdates.at(-1)
  assert.equal(lastUpdate.id, 'current-session')
  assert.equal(lastUpdate.text, 'sideby · 1 session')
  assert.equal(lastUpdate.tone, 'neutral')
  assert.match(lastUpdate.tooltip, /open the sideby Sessions panel/i)

  const focusedBar = main.buildStatusBarUpdate({
    sessions: [{ ...snapshot.sessions[0], isCurrent: true }],
    error: null,
  })
  assert.equal(focusedBar.text, 'agy:main · Fix login · 61230c3d')
  assert.equal(focusedBar.tone, 'accent')
  assert.deepEqual(activeWorker.refusals, [])
})

test('falls back to session count when no Chat matches and handles sideby errors cleanly', async () => {
  let failing = false
  main.setWorkerDepsForTest({
    readSessions: async () =>
      failing ? { sessions: [], error: 'Could not run sideby.' } : { sessions: SAMPLE_RAW, error: null },
    readOrcaCliAgents: async () => [
      {
        orcaSessionId: 'sleep-chat-9999',
        kind: 'chat',
        agent: 'antigravity',
        state: 'done',
        hostId: 'local',
        worktreeId: 'ws-2::/work/other-repo',
        workspace: 'other-repo',
        title: 'Sleeping chat tab',
      },
    ],
    readOrcaChats: async () => null,
    copyText: async () => true,
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-2',
        branch: 'feat/other',
        displayName: 'other-repo',
        terminals: [],
      },
      'agents.list': { agents: [] },
    },
  })

  activeWorker = await mountWorker(main, { host })
  const snapshot = await activeWorker.request('sessions.list')
  assert.equal(
    snapshot.sessions.every((s) => !s.isCurrent),
    true,
  )
  const idleUpdate = host.callsOf('statusBar.update').at(-1)
  assert.equal(idleUpdate.text, 'sideby · 3 sessions')
  const sleeping = snapshot.sessions.find((s) => s.status === 'sleeping')
  assert.ok(sleeping)
  assert.equal(sleeping.title, 'Sleeping chat tab')
  assert.equal('orcaSessionId' in sleeping, false)
  const copySleeping = await activeWorker.request('sessions.copy', {
    sessionId: sleeping.sessionId,
    as: 'id',
  })
  assert.equal(copySleeping.ok, true)
  assert.equal(copySleeping.text, 'orca_session_id:sleep-chat-9999')

  failing = true
  const errSnapshot = await activeWorker.request('sessions.refresh')
  assert.equal(errSnapshot.error, 'Could not run sideby.')
  const errUpdate = host.callsOf('statusBar.update').at(-1)
  assert.equal(errUpdate.text, 'sideby · unavailable')
  assert.equal(errUpdate.tone, 'warning')
  assert.deepEqual(activeWorker.refusals, [])
})

test('copies reference or id through worker and opens panel when no single focused Chat is confirmed', async () => {
  const copiedValues = []
  let openPanelCalls = 0
  let clipboardAvailable = true
  let currentSessions = SAMPLE_RAW
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: currentSessions, error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    copyText: async (text) => {
      copiedValues.push(text)
      return clipboardAvailable
    },
    openPanel: async () => {
      openPanelCalls++
      return true
    },
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'demo-repo',
        terminals: [],
      },
      'agents.list': {
        agents: [
          {
            terminalId: null,
            title: 'Fix login',
            agent: 'antigravity',
            state: 'working',
            stateStartedAt: 200,
            sessionId: SAMPLE_RAW[0].sessionId,
          },
        ],
      },
    },
  })

  activeWorker = await mountWorker(main, { host })
  await activeWorker.request('sessions.list')

  const copyRef = await activeWorker.request('sessions.copy', {
    sessionId: SAMPLE_RAW[0].sessionId,
    as: 'reference',
  })
  assert.equal(copyRef.ok, true)
  assert.equal(copyRef.copied, true)
  assert.equal(copiedValues[0], SAMPLE_RAW[0].reference)

  clipboardAvailable = false
  const copyId = await activeWorker.request('sessions.copy', {
    sessionId: SAMPLE_RAW[1].sessionId,
    as: 'id',
  })
  assert.equal(copyId.ok, true)
  assert.equal(copyId.copied, false)
  assert.equal(copyId.text, SAMPLE_RAW[1].sessionId)

  clipboardAvailable = true
  currentSessions = [SAMPLE_RAW[0]]
  await activeWorker.request('sessions.refresh')
  const cmdOut = await activeWorker.command('sideby-sessions.copy-current')
  assert.match(String(cmdOut), /Opened sideby Sessions/i)
  assert.equal(openPanelCalls, 1)
  assert.equal(copiedValues.length, 2)
  assert.equal(
    main.findCurrentSessionId([SAMPLE_RAW[0]], [{ sessionId: 'orca-chat-1', state: 'done' }]),
    null,
  )
  assert.equal(
    main.findCurrentSessionId([SAMPLE_RAW[0]], [{ sessionId: 'orca-chat-1', state: 'done', focused: true }]),
    SAMPLE_RAW[0].sessionId,
  )
  assert.equal(
    main.findCurrentSessionId(SAMPLE_RAW, [{ sessionId: SAMPLE_RAW[0].sessionId, state: 'working' }]),
    null,
  )
  assert.equal(
    main.findCurrentSessionId(SAMPLE_RAW, [
      { sessionId: SAMPLE_RAW[0].sessionId, state: 'working', focused: true },
    ]),
    SAMPLE_RAW[0].sessionId,
  )
  assert.equal(
    main.findCurrentSessionId(SAMPLE_RAW, [
      { sessionId: SAMPLE_RAW[0].sessionId, state: 'working', focused: true },
      { sessionId: SAMPLE_RAW[1].sessionId, state: 'done', focused: true },
    ]),
    null,
  )
  assert.deepEqual(activeWorker.refusals, [])
})

test('does not guess current Chat when a workspace has both an active and an idle session', async () => {
  const copiedValues = []
  let openPanelCalls = 0
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: SAMPLE_RAW, error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    copyText: async (text) => {
      copiedValues.push(text)
      return true
    },
    openPanel: async () => {
      openPanelCalls++
      return true
    },
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'demo-repo',
        terminals: [],
      },
      'agents.list': {
        agents: [
          {
            terminalId: null,
            title: 'Fix login',
            agent: 'antigravity',
            state: 'working',
            stateStartedAt: 200,
            sessionId: SAMPLE_RAW[0].sessionId,
          },
          {
            terminalId: null,
            title: 'Docs pass',
            agent: 'claude',
            state: 'done',
            stateStartedAt: 100,
            sessionId: SAMPLE_RAW[1].sessionId,
          },
        ],
      },
    },
  })

  activeWorker = await mountWorker(main, { host })
  const snapshot = await activeWorker.request('sessions.list')
  assert.equal(
    snapshot.sessions.every((s) => !s.isCurrent),
    true,
  )
  const bar = host.callsOf('statusBar.update').at(-1)
  assert.equal(bar.text, 'sideby · 2 sessions')
  assert.match(bar.tooltip, /open the sideby Sessions panel/i)

  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'tab-1:pane-1',
    state: 'working',
    receivedAt: 1000,
    sessionId: SAMPLE_RAW[0].sessionId,
  })
  assert.equal(host.callsOf('statusBar.update').at(-1).text, 'sideby · 2 sessions')

  const cmdOut = await activeWorker.command('sideby-sessions.copy-current')
  assert.match(String(cmdOut), /Opened sideby Sessions/i)
  assert.equal(openPanelCalls, 1)
  assert.deepEqual(copiedValues, [])

  host.respond('workspace.readContext', {
    workspaceId: 'ws-9',
    branch: 'main',
    displayName: 'other',
    terminals: [],
  })
  host.respond('agents.list', {
    agents: [
      {
        terminalId: null,
        title: 'Fix login',
        agent: 'antigravity',
        state: 'working',
        stateStartedAt: 300,
        sessionId: SAMPLE_RAW[0].sessionId,
      },
    ],
  })
  await activeWorker.emit('workspace.changed', {
    context: {
      workspaceId: 'ws-9',
      branch: 'main',
      displayName: 'other',
      terminals: [],
    },
  })
  // WHY: even if agents.list reports only A while B is also live without host focus confirmation,
  // status bar stays at session count rather than risking copying A while the user views B (ADR-0088).
  assert.equal(host.callsOf('statusBar.update').at(-1).text, 'sideby · 2 sessions')
  const stillNoCopy = await activeWorker.command('sideby-sessions.copy-current')
  assert.match(String(stillNoCopy), /Opened sideby Sessions/i)
  assert.equal(openPanelCalls, 2)
  assert.deepEqual(copiedValues, [])
  assert.deepEqual(activeWorker.refusals, [])

  // WHY: GUI-launched Orca workers on macOS often have no LANG/LC_CTYPE; pbcopy needs UTF-8 to avoid MacRoman mojibake.
  const bare = main.clipboardEnv('pbcopy', { PATH: '/usr/bin' })
  assert.equal(bare.LC_CTYPE, 'UTF-8')
  assert.equal(bare.LANG, 'en_US.UTF-8')
  assert.equal(bare.LC_ALL, undefined)
  const cLocale = main.clipboardEnv('/usr/bin/pbcopy', { LC_ALL: 'C' })
  assert.equal(cLocale.LC_ALL, 'en_US.UTF-8')
  assert.equal(cLocale.LC_CTYPE, 'UTF-8')
  const alreadyUtf8 = main.clipboardEnv('pbcopy', { LANG: 'zh_CN.UTF-8' })
  assert.equal(alreadyUtf8.LANG, 'zh_CN.UTF-8')
  assert.equal(alreadyUtf8.LC_CTYPE, undefined)
  const linux = main.clipboardEnv('wl-copy', { PATH: '/usr/bin' })
  assert.equal(linux.LC_CTYPE, undefined)

  // WHY: verify bursty `agent.status.changed` events coalesce into one refresh and cliAgents cache is reused
  // between background refreshes while explicit `sessions.refresh` bypasses it (ADR-0088).
  await activeWorker.deactivate()
  activeWorker = undefined
  let readSessionCalls = 0
  let readCliAgentCalls = 0
  main.setWorkerDepsForTest({
    readSessions: async () => {
      readSessionCalls++
      return { sessions: SAMPLE_RAW, error: null }
    },
    readOrcaCliAgents: async () => {
      readCliAgentCalls++
      return []
    },
    readOrcaChats: async () => null,
    copyText: async () => true,
    pollIntervalMs: 0,
    eventDebounceMs: 25,
    eventMinGapMs: 40,
    cliAgentsCacheMs: 60_000,
  })
  activeWorker = await mountWorker(main, { host })
  await activeWorker.request('sessions.list')
  const baselineSessions = readSessionCalls
  const baselineCliAgents = readCliAgentCalls
  // WHY: startup refresh and immediate `sessions.list` coalesce instead of spawning two `sideby sessions` back-to-back.
  assert.equal(baselineSessions, 1)
  // WHY: rapid workspace switches reuse recent session scans without spawning `sideby sessions` again.
  await activeWorker.emit('workspace.changed', {
    context: { workspaceId: 'ws-2', branch: 'main', displayName: 'other', terminals: [] },
  })
  assert.equal(readSessionCalls, baselineSessions)
  for (let i = 0; i < 5; i++) {
    await activeWorker.emit('agent.status.changed', {
      workspaceId: 'ws-1',
      paneKey: 'tab-1:pane-1',
      state: 'working',
      receivedAt: 2000 + i,
      sessionId: SAMPLE_RAW[0].sessionId,
    })
  }
  await new Promise((r) => setTimeout(r, 80))
  assert.equal(readSessionCalls, baselineSessions + 1)
  assert.equal(readCliAgentCalls, baselineCliAgents)
  await activeWorker.request('sessions.refresh')
  assert.equal(readCliAgentCalls, baselineCliAgents + 1)
  await activeWorker.deactivate()
  activeWorker = undefined

  // WHY: verify ADR-0096 Antigravity Chat enrichment, status bar chat-target show/hide, target switch, and tagging without leaking orcaSessionId.
  const targetWrites = []
  const autoTagWrites = []
  const tagCalls = []
  const queriedBatches = []
  const queriedTitles = []
  let currentTarget = {
    mode: 'auto',
    value: 'auto',
    resolvedAccount: 'agy:002',
    resolvedLabel: 'agy002',
  }
  let autoTag = false
  let taggedTitle = 'Sleep chat'
  let agyAccountCount = 2
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: SAMPLE_RAW, error: null }),
    readOrcaCliAgents: async () => [
      {
        orcaSessionId: 'sleep-agy-2222',
        kind: 'chat',
        agent: 'antigravity',
        state: 'done',
        hostId: 'local',
        worktreeId: 'ws-1::/work/demo-repo',
        title: taggedTitle,
      },
      {
        orcaSessionId: 'sleep-claude-3333',
        kind: 'chat',
        agent: 'claude',
        state: 'done',
        hostId: 'local',
        worktreeId: 'ws-1::/work/demo-repo',
        title: 'Claude tab',
      },
    ],
    readOrcaChats: async (ids, _signal, titles) => {
      queriedBatches.push(ids)
      queriedTitles.push(titles)
      return {
        schemaVersion: 1,
        bindings: ids.map((id) =>
          id === 'orca-chat-1'
            ? { found: true, state: 'bound', account: 'agy:main', accountLabel: 'agy:main', canTag: true }
            : id === 'sleep-agy-2222'
              ? {
                  found: true,
                  state: 'bound',
                  account: 'agy:002',
                  accountLabel: 'agy002',
                  canTag: !taggedTitle.startsWith('[agy002]'),
                }
              : { found: false, state: 'unbound', canTag: false },
        ),
        target: currentTarget,
        options: [
          { value: 'auto', label: 'Auto (highest quota)' },
          { value: 'agy:main', label: 'agy:main', ref: 'agy:main', quotaSummary: '70% left' },
          { value: 'agy:002', label: 'agy002', ref: 'agy:002', quotaSummary: '95% left' },
        ],
        autoTag,
        shimActive: true,
        orcaManagedConflict: false,
        chatAgySignedOut: false,
        agyAccountCount,
      }
    },
    setOrcaTarget: async (val) => {
      targetWrites.push(val)
      currentTarget = {
        mode: 'pinned',
        value: val,
        account: val,
        resolvedAccount: val,
        resolvedLabel: 'agy002',
      }
      return { ok: true, data: { target: val, label: 'agy002' } }
    },
    setOrcaAutoTag: async (enabled) => {
      autoTagWrites.push(enabled)
      autoTag = enabled
      return { ok: true, data: { autoTag: enabled } }
    },
    tagOrcaChat: async (oid) => {
      tagCalls.push(oid)
      taggedTitle = `[agy002] ${taggedTitle}`
      return { ok: true, data: { accountLabel: 'agy002', title: taggedTitle } }
    },
    copyText: async () => true,
    openPanel: async () => true,
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, { host })
  const enriched = await activeWorker.request('sessions.list')
  assert.deepEqual(queriedBatches[0], ['orca-chat-1', 'sleep-agy-2222'])
  assert.deepEqual(queriedTitles[0], { 'sleep-agy-2222': 'Sleep chat' })
  // WHY: unchanged chat ids and titles reuse cached `readOrcaChats` across background workspace refreshes (ADR-0096).
  const batchCountBeforeBg = queriedBatches.length
  await activeWorker.emit('workspace.changed', {
    context: {
      workspaceId: 'ws-1',
      branch: 'main',
      displayName: 'demo-repo',
      terminals: [],
    },
  })
  assert.equal(queriedBatches.length, batchCountBeforeBg)
  assert.equal(enriched.orcaChat.supported, true)
  const sleepingBound = enriched.sessions.find((s) => s.status === 'sleeping' && s.title === 'Sleep chat')
  assert.equal(sleepingBound.accountBadge, 'agy002')
  assert.equal(sleepingBound.bindingState, 'bound')
  assert.equal(sleepingBound.canTag, true)
  assert.equal('orcaSessionId' in sleepingBound, false)
  const targetUpdate = host
    .callsOf('statusBar.update')
    .filter((u) => u.id === 'chat-target')
    .at(-1)
  assert.equal(targetUpdate.visible, true)
  assert.equal(targetUpdate.text, 'New Chat: Auto → agy002')

  const setRes = await activeWorker.request('orca.setTarget', { value: 'agy:002' })
  assert.equal(setRes.ok, true)
  assert.deepEqual(targetWrites, ['agy:002'])
  const updatedTargetBar = host
    .callsOf('statusBar.update')
    .filter((u) => u.id === 'chat-target')
    .at(-1)
  assert.equal(updatedTargetBar.text, 'New Chat: agy002')

  const autoTagRes = await activeWorker.request('orca.setAutoTag', { enabled: true })
  assert.equal(autoTagRes.ok, true)
  assert.equal(autoTagRes.autoTag, true)
  assert.deepEqual(autoTagWrites, [true])
  const afterAutoTag = await activeWorker.request('sessions.list')
  assert.equal(afterAutoTag.orcaChat.autoTag, true)

  const tagRes = await activeWorker.request('orca.tagChat', { tagKey: sleepingBound.tagKey })
  assert.equal(tagRes.ok, true)
  assert.deepEqual(tagCalls, ['sleep-agy-2222'])
  const afterTag = await activeWorker.request('sessions.list')
  const taggedRow = afterTag.sessions.find((s) => s.sessionId === sleepingBound.sessionId)
  assert.equal(taggedRow.title, '[agy002] Sleep chat')
  assert.equal(Boolean(taggedRow.canTag), false)

  agyAccountCount = 1
  await activeWorker.request('sessions.refresh')
  const hiddenTargetBar = host
    .callsOf('statusBar.update')
    .filter((u) => u.id === 'chat-target')
    .at(-1)
  assert.equal(hiddenTargetBar.visible, false)
})

test('opens a session in its Orca tab or workspace without sending the handle to the panel', async () => {
  const opened = []
  const raw = [
    { ...SAMPLE_RAW[1], orcaTerminal: 'term_fake-1111', cwd: '/work/demo-repo/src' },
    { ...SAMPLE_RAW[1], sessionId: 'b5c6d7e8-3333-4333-8333-333333333333', cwd: '/work/demo-repo/pkg' },
    { ...SAMPLE_RAW[1], sessionId: 'c6d7e8f9-4444-4444-8444-444444444444', cwd: '/elsewhere' },
  ]
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: raw, error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    openInOrca: async (target) => {
      opened.push(target)
      return target.kind === 'tab' ? { ok: false, gone: true } : { ok: true }
    },
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'demo-repo',
        terminals: [],
      },
      'workspace.list': {
        workspaces: [
          {
            id: 'ws-1',
            kind: 'worktree',
            name: 'demo-repo',
            path: '/work/demo-repo',
            branch: 'main',
            hostId: 'local',
          },
        ],
        truncated: false,
      },
      'agents.list': { agents: [] },
    },
  })
  activeWorker = await mountWorker(main, { host })
  const snapshot = await activeWorker.request('sessions.list')
  const kinds = Object.fromEntries(snapshot.sessions.map((s) => [s.sessionId, s.openKind ?? null]))
  assert.deepEqual(kinds, {
    [raw[0].sessionId]: 'tab',
    [raw[1].sessionId]: 'workspace',
    [raw[2].sessionId]: null,
  })
  assert.equal(JSON.stringify(snapshot).includes('term_fake-1111'), false)

  const gone = await activeWorker.request('sessions.open', { sessionId: raw[0].sessionId })
  assert.deepEqual(gone, { ok: false, gone: true, error: 'That tab is closed. List refreshed.' })
  const ws = await activeWorker.request('sessions.open', { sessionId: raw[1].sessionId })
  assert.deepEqual(ws, { ok: true, kind: 'workspace' })
  const none = await activeWorker.request('sessions.open', { sessionId: raw[2].sessionId })
  assert.equal(none.ok, false)
  assert.deepEqual(opened, [
    { kind: 'tab', handle: 'term_fake-1111' },
    { kind: 'workspace', path: '/work/demo-repo' },
  ])
})

test('maps a past session to the button it gets and keeps transcript paths and commands out (ADR-0116)', () => {
  const base = {
    sessionId: 'a4b5c6d7-2222-4222-8222-222222222222',
    account: 'claude:work',
    accountLabel: 'claude:work',
    family: 'claude',
    title: 'Release notes',
    cwd: '/work/demo-repo',
    transcript: '/fake/home/.claude-work/projects/x.jsonl',
    resumeCommand: 'sideby run claude:work -- --resume a4b5c6d7',
    snippet: 'write   the\nrelease notes',
  }
  const inOrca = new Map([[base.sessionId, { kind: 'tab', handle: 'term_1' }]])
  assert.equal(main.toPanelHistoryRow({ ...base, live: true }, inOrca).action, 'open')
  assert.equal(main.toPanelHistoryRow({ ...base, live: true }, new Map()).action, 'elsewhere')
  const owners = new Map([[base.sessionId, 'claude:main']])
  assert.equal(main.toPanelHistoryRow({ ...base, live: true }, inOrca, owners).action, 'elsewhere')
  const past = main.toPanelHistoryRow({ ...base, live: false }, inOrca)
  assert.equal(past.action, 'resume')
  assert.equal(past.snippet, 'write the release notes')
  assert.equal('transcript' in past || 'resumeCommand' in past || 'continueCommand' in past, false)
  assert.equal(main.toPanelHistoryRow({ live: false }, inOrca), null)
  assert.deepEqual(main.historyWords('  "fix login"  show '), ['"fix', 'login"', 'show'])
  const other = main.toPanelHistoryRow({ ...base, account: 'claude:main', live: false }, inOrca)
  assert.notEqual(other.key, past.key)
  const safe = main.safeHistoryReference(past)
  assert.equal(safe.includes('.jsonl') || safe.includes('--resume'), false)

  // cleanTitle unwraps sideby tab labels without corrupting user bracketed titles; handed-over rows prefer sideby's title (ADR-0121).
  const ccRaw = { ...SAMPLE_RAW[0], account: 'claude:002', accountLabel: 'cc002' }
  assert.equal(
    main.toPanelSession(ccRaw, { agentTitle: '[cc002 · Fix login · 61230c3d]' }).title,
    'Fix login',
  )
  assert.equal(
    main.toPanelSession(ccRaw, { agentTitle: '[cc002 · [WIP] Fix login · 61230c3d]' }).title,
    '[WIP] Fix login',
  )
  assert.equal(main.toPanelSession(ccRaw, { agentTitle: '[cc002 · Long title…' }).title, 'Long title')
  assert.equal(main.toPanelSession(ccRaw, { agentTitle: '[cc002 · Named task · 6123…' }).title, 'Named task')
  assert.equal(main.toPanelSession(ccRaw, { agentTitle: '[cc002 · Foo · bar…' }).title, 'Foo · bar')
  assert.equal(main.toPanelSession(ccRaw, { agentTitle: '[cc002]' }).title, 'Fix login')
  assert.equal(main.toPanelSession(ccRaw, { agentTitle: '[WIP] Fix a · b' }).title, '[WIP] Fix a · b')
  assert.equal(main.toPanelSession(ccRaw, { agentTitle: '[Stage · rollout]' }).title, '[Stage · rollout]')
  assert.equal(main.toPanelSession(ccRaw, { agentTitle: '[qa2026 · rollout]' }).title, '[qa2026 · rollout]')
  assert.equal(main.toPanelSession(ccRaw, { agentTitle: '[BUG-123]' }).title, '[BUG-123]')
  assert.equal(
    main.toPanelSession(
      { ...ccRaw, handedOverFrom: ['00000000-0000-4000-8000-000000000001'] },
      { agentTitle: 'Sideby handoff' },
    ).title,
    'Fix login',
  )
  const untitledHanded = main.toPanelSession(
    {
      ...ccRaw,
      title: '',
      label: 'cc002 · 61230c3d',
      handedOverFrom: ['00000000-0000-4000-8000-000000000001'],
    },
    { agentTitle: 'Actual release task' },
  )
  assert.equal(untitledHanded.title, 'Actual release task')
  assert.equal(untitledHanded.label, 'cc002 · Actual release task · 61230c3d')
})

test('keeps Orca-only Chat row order stable across updatedAt changes, maps real agent states and focus, and gives accurate wake-up hint', async () => {
  let chatAUpdatedAt = 1_000
  const copied = []
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaCliAgents: async () => [
      {
        orcaSessionId: 'orca-chat-a',
        kind: 'chat',
        agent: 'antigravity',
        state: 'done',
        hostId: 'local',
        worktreeId: 'ws-1::/work/demo-repo',
        title: 'Alpha sleeping chat',
        updatedAt: chatAUpdatedAt,
      },
      {
        orcaSessionId: 'orca-chat-b',
        kind: 'chat',
        agent: 'antigravity',
        state: 'done',
        hostId: 'local',
        worktreeId: 'ws-1::/work/demo-repo',
        title: 'Beta sleeping chat',
        updatedAt: 2_000,
      },
      {
        orcaSessionId: 'orca-work-1',
        kind: 'chat',
        agent: 'antigravity',
        state: 'working',
        hostId: 'local',
        worktreeId: 'ws-1::/work/demo-repo',
        title: 'Active unmatched chat',
        updatedAt: 3_000,
      },
      {
        orcaSessionId: 'orca-wait-2',
        kind: 'chat',
        agent: 'antigravity',
        state: 'waiting',
        hostId: 'local',
        worktreeId: 'ws-1::/work/demo-repo',
        title: 'Waiting unmatched chat',
        updatedAt: 4_000,
      },
      {
        orcaSessionId: 'orca-bg-3',
        kind: 'chat',
        agent: 'antigravity',
        state: 'working',
        hostId: 'local',
        worktreeId: 'ws-bg::/work/bg-repo',
        title: 'Background workspace chat',
        updatedAt: 5_000,
      },
    ],
    readOrcaChats: async () => null,
    copyText: async (text) => {
      copied.push(text)
      return true
    },
    pollIntervalMs: 0,
    eventDebounceMs: 15,
    eventMinGapMs: 15,
    cliAgentsCacheMs: 60_000,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'demo-repo',
        terminals: [],
      },
      'agents.list': {
        agents: [
          {
            terminalId: null,
            title: 'Active unmatched chat',
            agent: 'antigravity',
            state: 'working',
            stateStartedAt: 100,
            focused: true,
            sessionId: 'orca-work-1',
          },
        ],
      },
    },
  })

  activeWorker = await mountWorker(main, { host })
  const first = await activeWorker.request('sessions.list')
  const working = first.sessions.find((s) => s.title === 'Active unmatched chat')
  const waiting = first.sessions.find((s) => s.title === 'Waiting unmatched chat')
  const alpha = first.sessions.find((s) => s.title === 'Alpha sleeping chat')
  const beta = first.sessions.find((s) => s.title === 'Beta sleeping chat')
  assert.equal(working.status, 'busy')
  assert.equal(waiting.status, 'needs-you')
  assert.equal(alpha.status, 'sleeping')
  assert.equal(beta.status, 'sleeping')

  const statusBar = host.callsOf('statusBar.update').at(-1)
  assert.equal(statusBar.tone, 'warning')
  assert.equal(statusBar.text, 'sideby · 5 sessions')

  assert.equal(
    main.findFocusedAgentSessionId([
      { sessionId: 'orca_session_id:orca-work-1', state: 'working', focused: true },
    ]),
    'orca-work-1',
  )
  const focusedEntry = main.sleepingChatToPanelEntry(
    { orcaSessionId: 'orca-work-1', state: 'working', title: 'Active unmatched chat' },
    { isCurrent: true },
  )
  assert.equal(focusedEntry.panelSession.status, 'busy')
  assert.equal(focusedEntry.panelSession.isCurrent, true)
  const focusedBar = main.buildStatusBarUpdate({ sessions: [focusedEntry.panelSession], error: null })
  assert.equal(focusedBar.tone, 'accent')
  assert.match(focusedBar.text, /Active unmatched chat/)

  const sleepingOrder1 = first.sessions.filter((s) => s.status === 'sleeping').map((s) => s.title)
  assert.deepEqual(sleepingOrder1, ['Alpha sleeping chat', 'Beta sleeping chat'])

  // WHY: mutating a Chat's updatedAt on refresh must not reorder rows under the user's cursor (ADR-0088).
  chatAUpdatedAt = 9_000
  const second = await activeWorker.request('sessions.refresh')
  const sleepingOrder2 = second.sessions.filter((s) => s.status === 'sleeping').map((s) => s.title)
  assert.deepEqual(sleepingOrder2, ['Alpha sleeping chat', 'Beta sleeping chat'])

  const copyRef = await activeWorker.request('sessions.copy', {
    sessionId: alpha.sessionId,
    as: 'reference',
  })
  assert.equal(copyRef.ok, true)
  assert.match(copied[0], /orca orchestration send --to orca_session_id:orca-chat-a/)
  assert.equal(copied[0].includes('sideby send'), false)

  // WHY: fresh host `agents.list` states on `agent.status.changed` must override the 60s CLI cache immediately (ADR-0088).
  host.respond('agents.list', {
    agents: [
      {
        terminalId: null,
        title: 'Alpha sleeping chat',
        agent: 'antigravity',
        state: 'waiting',
        stateStartedAt: 200,
        sessionId: 'orca-chat-a',
      },
    ],
  })
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'tab-1:pane-1',
    state: 'waiting',
    receivedAt: 2000,
    sessionId: 'orca-chat-a',
  })
  // WHY: background-workspace Chats absent from focused `agents.list` must also update immediately from the event payload inside the 60s CLI cache window (ADR-0088).
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-bg',
    paneKey: 'tab-bg:pane-1',
    state: 'waiting',
    receivedAt: 2001,
    sessionId: 'orca-bg-3',
  })
  await new Promise((r) => setTimeout(r, 40))
  const afterEvent = await activeWorker.request('sessions.list')
  assert.equal(afterEvent.sessions.find((s) => s.title === 'Alpha sleeping chat')?.status, 'needs-you')
  assert.equal(afterEvent.sessions.find((s) => s.title === 'Background workspace chat')?.status, 'needs-you')

  // WHY: a sessionId-less status event arriving while `readOrcaCliAgents` is in flight must keep the cache invalidated for the next refresh (ADR-0088).
  await activeWorker.deactivate()
  activeWorker = undefined
  let cliFetchCount = 0
  let releaseFirstFetch
  const firstFetchStarted = new Promise((resolve) => {
    main.setWorkerDepsForTest({
      readSessions: async () => ({ sessions: [], error: null }),
      readOrcaCliAgents: async () => {
        cliFetchCount++
        if (cliFetchCount === 1) {
          resolve()
          await new Promise((r) => {
            releaseFirstFetch = r
          })
          return [
            {
              orcaSessionId: 'orca-race-1',
              kind: 'chat',
              agent: 'antigravity',
              state: 'working',
              hostId: 'local',
              worktreeId: 'ws-bg::/work/bg-repo',
              title: 'In-flight race chat',
              updatedAt: 1_000,
            },
          ]
        }
        return [
          {
            orcaSessionId: 'orca-race-1',
            kind: 'chat',
            agent: 'antigravity',
            state: 'waiting',
            hostId: 'local',
            worktreeId: 'ws-bg::/work/bg-repo',
            title: 'In-flight race chat',
            updatedAt: 2_000,
          },
        ]
      },
      readOrcaChats: async () => null,
      copyText: async () => true,
      pollIntervalMs: 0,
      eventDebounceMs: 15,
      eventMinGapMs: 15,
      cliAgentsCacheMs: 60_000,
    })
  })
  activeWorker = await mountWorker(main, { host })
  await firstFetchStarted
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-bg',
    paneKey: 'tab-bg:pane-1',
    state: 'waiting',
    receivedAt: 3000,
  })
  releaseFirstFetch()
  await new Promise((r) => setTimeout(r, 60))
  const afterRace = await activeWorker.request('sessions.list')
  assert.equal(cliFetchCount >= 2, true)
  assert.equal(afterRace.sessions.find((s) => s.title === 'In-flight race chat')?.status, 'needs-you')
  assert.deepEqual(activeWorker.refusals, [])
})
