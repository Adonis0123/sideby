// ADR-0088: unit tests for the Orca worker (run via `orca plugin test mods/orca`).
import { EventEmitter } from 'node:events'
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import { chatInput, fillChat, frontOf, listedCall, resourcesOf } from './front.mjs'
import { createWinFillHelper, skillPillLabel } from './win-fill.mjs'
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
    'family',
    'guessed',
    'inWorkspace',
    'isCurrent',
    'label',
    'project',
    'projectName',
    'reference',
    'seenRef',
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
  assert.match(lastUpdate.tooltip, /open sideby Sessions/i)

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
  assert.equal(idleUpdate.text, 'sideby · 2 sessions', 'a chat asleep with nothing new does not run')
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
  assert.match(bar.tooltip, /open sideby Sessions/i)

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
          {
            value: 'auto',
            label: 'Auto → agy002',
            quotaSummary: '95% left',
            remainingPercent: 95,
            resetsAt: '2026-12-21T16:00:00.000Z',
            quotaObservedAt: '2026-12-21T11:50:00.000Z',
            state: 'ok',
          },
          {
            value: 'agy:main',
            label: 'agy:main',
            ref: 'agy:main',
            quotaSummary: '70% left',
            remainingPercent: 70,
            resetsAt: '2026-12-22T00:00:00.000Z',
            quotaObservedAt: '2026-12-21T11:45:00.000Z',
            state: 'ok',
          },
          {
            value: 'agy:002',
            label: 'agy002',
            ref: 'agy:002',
            quotaSummary: '95% left',
            remainingPercent: 95,
            resetsAt: '2026-12-21T16:00:00.000Z',
            quotaObservedAt: '2026-12-21T11:50:00.000Z',
            state: 'ok',
            autoPicked: true,
          },
        ],
        autoTag,
        shimActive: true,
        orcaManagedConflict: false,
        chatAgySignedOut: false,
        agyAccountCount,
        quotaUpdatedAt: '2026-12-21T11:50:00.000Z',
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
  assert.equal(targetUpdate.text, 'Auto → agy002 95%')
  assert.equal(targetUpdate.tone, 'neutral')

  const setRes = await activeWorker.request('orca.setTarget', { value: 'agy:002' })
  assert.equal(setRes.ok, true)
  assert.deepEqual(targetWrites, ['agy:002'])
  const updatedTargetBar = host
    .callsOf('statusBar.update')
    .filter((u) => u.id === 'chat-target')
    .at(-1)
  assert.equal(updatedTargetBar.text, 'agy002 (Pinned) 95%')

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
  const singleTargetBar = host
    .callsOf('statusBar.update')
    .filter((u) => u.id === 'chat-target')
    .at(-1)
  assert.equal(singleTargetBar.visible, true)
  assert.equal(singleTargetBar.text, 'agy:main 70%')

  agyAccountCount = 0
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
  assert.equal(statusBar.text, 'sideby · 1 needs you')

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

test('serves bootstrap, paged history.list, privacy-stripped history.show, and panel.openFull (ADR-0129)', async () => {
  const startCalls = []
  const asked = []
  const copied = []
  let openedUrl = ''
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    readMeta: async () => ({
      ok: true,
      data: {
        families: [{ id: 'claude', title: 'Claude Code' }],
        accounts: [{ ref: 'claude:work', family: 'claude', label: 'claude:work' }],
      },
    }),
    listHistory: async (q) => {
      if (q.offset) return { ok: false, error: 'busy' }
      const one = {
        ok: true,
        data: {
          sessions: [
            {
              account: 'claude:work',
              accountLabel: 'claude:work',
              family: 'claude',
              sessionId: 'sess-hist-1',
              title: 'Build HTML panel',
              project: '~/demo-repo',
              projectName: 'demo-repo',
              cwd: '~/demo-repo',
              branch: 'main',
              messages: 12,
              updatedAt: '2026-12-21T00:00:00.000Z',
              snippet: 'Upgrade sidebar panel to ui: html',
              transcript: '/secret/home/transcript.jsonl',
              resumeCommand: 'sideby run claude:work -- --resume sess-hist-1',
              continueCommand: 'cd ~/demo-repo && sideby run claude:work -- --resume sess-hist-1',
              reference: 'claude:work session sess-hist-1',
              live: false,
            },
          ],
          total: 1,
          state: 'ready',
          sources: [],
          problems: [],
        },
      }
      if (q.limit !== 500) return one
      const row = one.data.sessions[0]
      const many = Array.from({ length: 1200 }, (_, n) => ({ ...row, sessionId: `other-${n}` }))
      return { ok: true, data: { ...one.data, sessions: many, total: 1300 } }
    },
    showHistory: async (q) => ({
      asked: asked.push(q.account),
      ok: true,
      data: {
        session: {
          account: 'claude:work',
          accountLabel: 'claude:work',
          family: 'claude',
          sessionId: 'sess-hist-1',
          title: 'Build HTML panel',
          projectName: 'demo-repo',
          cwd: '~/demo-repo',
          updatedAt: '2026-12-21T00:00:00.000Z',
          transcript: '/secret/home/transcript.jsonl',
          continueCommand: 'cd ~/demo-repo && sideby run claude:work -- --resume sess-hist-1',
          reference: 'claude:work session sess-hist-1',
        },
        messages: [
          { n: 0, role: 'user', text: 'Upgrade Orca panel' },
          { n: 1, role: 'assistant', text: 'Done.' },
        ],
        total: 2,
      },
    }),
    start: async (call, params) => {
      startCalls.push([call, params])
      return { ok: true }
    },
    ensurePanelUrl: async () => ({ ok: true, data: { url: 'http://127.0.0.1:17420/#sessions' } }),
    openUrlInOrca: async (url) => {
      openedUrl = url
      return true
    },
    copyText: async (text) => {
      copied.push(text)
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

  const boot = await activeWorker.request('bootstrap')
  assert.equal(boot.meta.families.length, 1)
  assert.equal(boot.workspacePath, '/work/demo-repo')

  await activeWorker.request('start.open', { target: 'claude', cwd: '/work/left-since' })
  assert.deepEqual(
    startCalls,
    [['open', { target: 'claude', cwd: '/work/demo-repo' }]],
    'the one in front now',
  )

  const list = await activeWorker.request('history.list', { limit: 40, since: '30d', group: 'project' })
  assert.equal(list.ok, true)
  assert.equal(list.rows.length, 1)
  assert.equal('transcript' in list.rows[0], false)
  assert.equal('continueCommand' in list.rows[0], false)

  const shown = await activeWorker.request('history.show', { key: list.rows[0].key })
  await activeWorker.request('history.show', { sessionId: 'x', account: 'moved', ref: list.rows[0].seenRef })
  assert.deepEqual(asked, ['claude:work', 'claude:work'], 'the ref wins over an alias that moved')
  assert.equal(shown.ok, true)
  assert.equal(shown.messages.length, 2)
  assert.equal('transcript' in shown.session, false)
  assert.equal('continueCommand' in shown.session, false)

  const long = await activeWorker.request('history.list', { limit: 500, since: '30d', group: 'project' })
  const page2 = await activeWorker.request('history.list', { limit: 500, offset: 1200, append: true })
  assert.equal(page2.ok, false)
  for (const row of [long.rows[0], long.rows.at(-1)])
    assert.equal((await activeWorker.request('history.copy', { key: row.key, as: 'reference' })).ok, true)
  copied.length = 0
  const copiedCmd = await activeWorker.request('history.copy', { key: list.rows[0].key, as: 'continue' })
  assert.equal(copiedCmd.ok, true)
  assert.equal(copiedCmd.copied, true)
  assert.match(copied[0], /--resume sess-hist-1/)

  const opened = await activeWorker.request('panel.openFull')
  assert.equal(opened.ok, true)
  assert.equal(opened.openedIn, 'orca-tab')
  assert.equal(openedUrl, 'http://127.0.0.1:17420/#sessions')

  // WHY: verify ADR-0129 family normalization for all 5 Hosts and real-title preference over bare directory names.
  for (const [agent, want] of [
    ['claude', 'claude'],
    ['codex', 'codex'],
    ['antigravity', 'agy'],
    ['grok', 'grok'],
    ['pi', 'pi'],
  ]) {
    const entry = main.sleepingChatToPanelEntry({
      orcaSessionId: `chat-${agent}-1234`,
      agent,
      state: 'done',
      title: `Demo ${agent}`,
    })
    assert.equal(entry.panelSession.family, want)
  }
  const titled = main.toPanelSession(
    {
      ...SAMPLE_RAW[1],
      cwd: '/work/demo-repo/lane-feature-browse',
      title: 'Implement feature panel',
    },
    { agentTitle: 'lane-feature-browse', workspaceName: 'demo-repo' },
  )
  assert.equal(titled.title, 'Implement feature panel')
})

test('associates History rows with live Orca tabs/worktrees even when cold bridge omits live or workspace.list truncates', async () => {
  const opened = []
  const closedTabs = new Set()
  let resumes = 0
  let copied = ''
  let problems = []
  let gate = null
  const liveRaw = [
    {
      account: 'claude:002',
      accountLabel: 'cc002',
      family: 'claude',
      sessionId: 'f86a4759-1111-4111-8111-111111111111',
      title: 'ChatCut gap audit',
      status: 'needs-you',
      cwd: '/work/demo-repo',
      orcaTerminal: 'term_live-1111',
      continueCommand: "cd '/work/demo-repo' && sideby resume claude -- --resume f86a4759",
      startedFrom: 'orca',
      guessed: false,
    },
    {
      account: 'claude:011',
      accountLabel: 'cc011',
      family: 'claude',
      sessionId: 'b1486a63-2222-4222-8222-222222222222',
      title: 'Oxlint evaluation',
      status: 'busy',
      cwd: '/work/truncated-wt',
      startedFrom: 'orca',
      guessed: false,
    },
  ]
  const histRaw = [
    {
      account: 'claude:002',
      accountLabel: 'cc002',
      family: 'claude',
      sessionId: liveRaw[0].sessionId,
      title: liveRaw[0].title,
      cwd: '~/demo-repo',
      updatedAt: '2026-12-21T00:00:00.000Z',
      live: false,
    },
    {
      account: 'claude:011',
      accountLabel: 'cc011',
      family: 'claude',
      sessionId: liveRaw[1].sessionId,
      title: liveRaw[1].title,
      cwd: '~/truncated-wt',
      updatedAt: '2026-12-21T00:00:00.000Z',
      live: false,
    },
    {
      account: 'claude:006',
      accountLabel: 'cc006',
      family: 'claude',
      sessionId: 'ended-3333-4333-8333-333333333333',
      title: 'Ended session',
      cwd: '~/demo-repo',
      updatedAt: '2026-12-20T00:00:00.000Z',
      live: false,
    },
  ]

  main.setWorkerDepsForTest({
    readSessions: async () => {
      const sessions = [...liveRaw]
      await gate
      return { sessions, error: null, problems }
    },
    // WHY: simulate `workspace.list` truncation where only `orca agent list` reports `/work/truncated-wt` (ADR-0129).
    readOrcaCliAgents: async () => [
      {
        orcaSessionId: 'orca-oxlint-1',
        kind: 'chat',
        agent: 'claude',
        state: 'working',
        hostId: 'local',
        worktreeId: 'repo-1::/work/truncated-wt',
        workspace: 'Try the new linter',
        title: 'Oxlint evaluation',
      },
    ],
    readOrcaChats: async () => null,
    listHistory: async () => ({
      ok: true,
      data: { sessions: histRaw, total: histRaw.length, state: 'ready', sources: [], problems: [] },
    }),
    openInOrca: async (target) => {
      opened.push(target)
      return closedTabs.has(target.handle) ? { ok: false, gone: true } : { ok: true }
    },
    resumeHistory: async () => ({
      ok: true,
      data: { opened: true, surface: 'terminal', orcaTerminal: `term_resumed-${++resumes}` },
    }),
    copyText: async (text) => {
      copied = text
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
        truncated: true,
      },
      'agents.list': { agents: [] },
    },
  })

  activeWorker = await mountWorker(main, { host })
  const snap = await activeWorker.request('sessions.list')
  assert.equal(snap.sessions.find((s) => s.sessionId === liveRaw[0].sessionId)?.openKind, 'tab')
  assert.equal(snap.sessions.find((s) => s.sessionId === liveRaw[1].sessionId)?.openKind, 'workspace')
  assert.equal(snap.sessions.find((s) => s.sessionId === liveRaw[1].sessionId)?.place, 'Try the new linter')
  assert.equal(snap.sessions.find((s) => s.sessionId === liveRaw[0].sessionId)?.place, undefined)

  const list = await activeWorker.request('history.list', { limit: 40, since: '30d' })
  assert.equal(list.ok, true)
  const rTab = list.rows.find((r) => r.sessionId === liveRaw[0].sessionId)
  const rWs = list.rows.find((r) => r.sessionId === liveRaw[1].sessionId)
  const rEnd = list.rows.find((r) => r.sessionId === histRaw[2].sessionId)
  assert.equal(rTab.live, true)
  assert.equal(rTab.liveStatus, 'needs-you')
  assert.equal(rTab.openKind, 'tab')
  assert.equal(rTab.action, 'open')
  assert.equal(rWs.live, true)
  assert.equal(rWs.liveStatus, 'busy')
  assert.equal(rWs.openKind, 'workspace')
  assert.equal(rWs.action, 'open')
  assert.equal(rEnd.live, false)
  assert.equal(rEnd.action, 'resume')

  const openTab = await activeWorker.request('history.open', { key: rTab.key })
  assert.deepEqual(openTab, { ok: true, kind: 'tab' })
  const openWs = await activeWorker.request('history.open', { key: rWs.key })
  assert.deepEqual(openWs, { ok: true, kind: 'workspace' })
  assert.deepEqual(opened, [
    { kind: 'tab', handle: 'term_live-1111' },
    { kind: 'workspace', path: '/work/truncated-wt' },
  ])

  // ADR-0116: a second press goes back to the tab the first one opened; once that tab is closed it starts again.
  const resume = () => activeWorker.request('history.resume', { key: rEnd.key })
  assert.deepEqual(await resume(), { ok: true, surface: 'terminal', hasTab: true })
  assert.deepEqual(await resume(), { ok: true, switched: true })
  assert.deepEqual(opened.at(-1), { kind: 'tab', handle: 'term_resumed-1' })
  assert.equal(resumes, 1)
  closedTabs.add('term_resumed-1')
  assert.deepEqual(await resume(), { ok: true, surface: 'terminal', hasTab: true })
  assert.equal(resumes, 2)

  // ADR-0132: a running session's resume command is copied, never shown; once it ended, its own row resumes it.
  const id = liveRaw[0].sessionId
  assert.equal(snap.sessions.find((s) => s.sessionId === id).canResume, true)
  assert.ok(!JSON.stringify(snap).includes('sideby resume'))
  const ref = snap.sessions.find((s) => s.sessionId === id).seenRef
  const copyResume = () => activeWorker.request('sessions.copy', { sessionId: id, ref, as: 'resume' })
  const copy = await copyResume()
  assert.equal(copy.text, '')
  assert.equal(copied, liveRaw[0].continueCommand)
  closedTabs.add('term_live-1111')
  const jump = () => activeWorker.request('sessions.open', { sessionId: id, ref })
  assert.equal((await jump()).code, undefined, 'its tab is closed but it still runs')
  const rawFirst = liveRaw.shift()
  problems = ['claude:002: could not be read']
  assert.equal((await jump()).code, undefined, 'a listing that missed its Account proves nothing')
  problems = ['could not read the environment of process 42']
  assert.equal((await jump()).code, undefined, 'a problem without an Account may hide any session')
  problems = ['stopped looking after 8 s; claude:002, pi:x may run sessions that are not shown']
  assert.equal((await jump()).code, undefined, 'its Account was not read in time')
  problems = [
    'could not read sent messages (EACCES)',
    'claude:099: could not be read',
    'stopped looking after 8 s; claude:0022, pi:x may run sessions that are not shown',
  ]
  const other = { ...rawFirst, account: 'claude:099', accountLabel: 'cc099', continueCommand: 'other' }
  liveRaw.push(other)
  await activeWorker.request('sessions.refresh')
  copied = ''
  await copyResume()
  assert.equal(
    copied,
    rawFirst.continueCommand,
    'an open menu copies its own Account, not the one listed now',
  )
  const ended = await jump()
  assert.deepEqual([ended.ok, ended.code, ended.key], [false, 'ended', rTab.key])
  assert.equal(resumes, 2, 'nothing starts without a click')
  const resume3 = () => activeWorker.request('history.resume', { key: ended.key })
  assert.equal((await resume3()).ok, true)
  assert.equal(resumes, 3)
  // ADR-0132: the same id in two Accounts is one row, yet both count as running.
  closedTabs.add('term_resumed-3')
  let open
  gate = new Promise((resolve) => {
    open = resolve
  })
  const scans = [activeWorker.request('sessions.refresh'), activeWorker.request('sessions.refresh')]
  const late = resume3()
  liveRaw.push(rawFirst)
  open()
  await Promise.all(scans)
  assert.equal((await late).ok, false, 'an overlapping scan that began before it started is not trusted')
  assert.equal(resumes, 3)
  assert.equal((await resume3()).ok, false)
  assert.equal(resumes, 3)
})

test('forwards structured quota fields, handles orca.launchChat and orca.refreshQuota without leaking orcaSessionId, and opens picker from status bar', async () => {
  const launchCalls = []
  let launchMode = 'ok'
  let refreshMode = 'fresh'
  let openPanelCalls = 0
  let chatsPayload = {
    schemaVersion: 1,
    bindings: [],
    target: {
      mode: 'auto',
      value: 'auto',
      resolvedAccount: 'agy:002',
      resolvedLabel: 'agy002',
    },
    options: [
      {
        value: 'auto',
        label: 'Auto → agy002',
        remainingPercent: 92,
        resetsAt: '2026-12-21T14:21:15.000Z',
        quotaObservedAt: '2026-12-21T11:54:35.000Z',
        state: 'ok',
        orcaSessionId: 'secret-oid-auto',
      },
      {
        value: 'agy:main',
        label: 'agy001',
        ref: 'agy:main',
        remainingPercent: 14,
        resetsAt: '2026-12-21T14:00:00.000Z',
        quotaObservedAt: '2026-12-21T11:50:00.000Z',
        state: 'low',
        token: 'secret-token-never',
      },
      {
        value: 'agy:002',
        label: 'agy002',
        ref: 'agy:002',
        remainingPercent: 92,
        resetsAt: '2026-12-21T14:21:15.000Z',
        quotaObservedAt: '2026-12-21T11:54:35.000Z',
        state: 'ok',
        autoPicked: true,
      },
    ],
    autoTag: false,
    shimActive: true,
    orcaManagedConflict: false,
    chatAgySignedOut: false,
    agyAccountCount: 2,
    quotaUpdatedAt: '2026-12-21T11:54:35.000Z',
    orcaSessionId: 'secret-top-oid',
  }

  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => chatsPayload,
    launchOrcaChat: async (params) => {
      launchCalls.push(params)
      if (launchMode === 'ok') {
        return {
          ok: true,
          data: {
            ok: true,
            account: 'agy:main',
            accountLabel: 'agy001',
            defaultMode: 'auto',
            defaultLabel: 'agy002',
            worktree: 'path:/work/demo-repo',
            worktreeName: 'demo-repo',
            workspaceLabel: 'demo-repo',
            worktreeFallback: false,
            orcaSessionId: 'secret-launch-session-id',
          },
        }
      }
      if (launchMode === 'biz-fail') {
        return {
          ok: true,
          data: {
            ok: false,
            reason: 'no-workspace',
            detail: 'No Orca workspace is open; open one first.',
            orcaSessionId: 'secret-fail-id',
          },
        }
      }
      return {
        ok: false,
        unsupported: true,
        error: 'Installed sideby bridge does not support direct Chat launch yet.',
      }
    },
    refreshOrcaQuota: async () => {
      if (refreshMode === 'cooldown') {
        return {
          ok: true,
          data: {
            ok: true,
            orcaChat: chatsPayload,
            refreshedAt: '2026-12-21T11:55:00.000Z',
            cooledDown: true,
            retryAfterMs: 24_000,
          },
        }
      }
      const next = {
        ...chatsPayload,
        quotaUpdatedAt: '2026-12-21T12:00:00.000Z',
        options: chatsPayload.options.map((o) =>
          o.value === 'agy:002' || o.value === 'auto' ? { ...o, remainingPercent: 96 } : o,
        ),
      }
      chatsPayload = next
      return {
        ok: true,
        data: {
          ok: true,
          orcaChat: next,
          refreshedAt: '2026-12-21T12:00:00.000Z',
          cooledDown: false,
        },
      }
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
  const snap = await activeWorker.request('sessions.list')
  assert.equal(snap.orcaChat.quotaUpdatedAt, '2026-12-21T11:54:35.000Z')
  assert.equal('orcaSessionId' in snap.orcaChat, false)
  const autoOpt = snap.orcaChat.options.find((o) => o.value === 'auto')
  const a1 = snap.orcaChat.options.find((o) => o.value === 'agy:main')
  const a2 = snap.orcaChat.options.find((o) => o.value === 'agy:002')
  assert.equal(autoOpt.remainingPercent, 92)
  assert.equal(autoOpt.state, 'ok')
  assert.equal('orcaSessionId' in autoOpt, false)
  assert.equal(a1.remainingPercent, 14)
  assert.equal(a1.state, 'low')
  assert.equal('token' in a1, false)
  assert.equal(a2.autoPicked, true)

  const launchOk = await activeWorker.request('orca.launchChat', { account: 'agy:main' })
  assert.equal(launchOk.ok, true)
  assert.equal(launchOk.account, 'agy:main')
  assert.equal(launchOk.accountLabel, 'agy001')
  assert.equal(launchOk.defaultMode, 'auto')
  assert.equal('orcaSessionId' in launchOk, false)
  assert.equal(launchCalls[0].cwd, '/work/demo-repo')
  assert.equal(launchCalls[0].workspaceName, 'demo-repo')

  launchMode = 'biz-fail'
  const launchBizFail = await activeWorker.request('orca.launchChat', { account: 'agy:main' })
  assert.deepEqual(launchBizFail, {
    ok: false,
    reason: 'no-workspace',
    detail: 'No Orca workspace is open; open one first.',
  })

  launchMode = 'unsupported'
  const launchUnsupported = await activeWorker.request('orca.launchChat', { account: 'auto' })
  assert.equal(launchUnsupported.ok, false)
  assert.equal(launchUnsupported.reason, 'failed')
  assert.match(launchUnsupported.detail, /does not support direct Chat launch/i)

  const refFresh = await activeWorker.request('orca.refreshQuota')
  assert.equal(refFresh.ok, true)
  assert.equal(refFresh.cooledDown, false)
  assert.equal(refFresh.orcaChat.quotaUpdatedAt, '2026-12-21T12:00:00.000Z')
  const afterFreshBar = host
    .callsOf('statusBar.update')
    .filter((u) => u.id === 'chat-target')
    .at(-1)
  assert.equal(afterFreshBar.text, 'Auto → agy002 96%')

  refreshMode = 'cooldown'
  const refCool = await activeWorker.request('orca.refreshQuota')
  assert.equal(refCool.ok, true)
  assert.equal(refCool.cooledDown, true)
  assert.equal(refCool.retryAfterMs, 24_000)

  const pinnedLowBar = main.buildTargetBarUpdate({
    error: null,
    orcaChat: {
      ...snap.orcaChat,
      target: {
        mode: 'pinned',
        value: 'agy:main',
        account: 'agy:main',
        resolvedAccount: 'agy:main',
        resolvedLabel: 'agy001',
      },
    },
  })
  assert.equal(pinnedLowBar.text, 'agy001 (Pinned) 14%')
  assert.equal(pinnedLowBar.tone, 'warning')
  assert.equal(pinnedLowBar.text.includes('·'), false)

  const conflictBar = main.buildTargetBarUpdate({
    error: null,
    orcaChat: { ...snap.orcaChat, orcaManagedConflict: true },
  })
  assert.equal(conflictBar.text, 'Antigravity conflict')
  assert.equal(conflictBar.tone, 'warning')

  const limitedBar = main.buildTargetBarUpdate({
    error: null,
    orcaChat: {
      ...snap.orcaChat,
      options: [
        { value: 'auto', label: 'Auto', remainingPercent: 0, state: 'limited' },
        { value: 'agy:main', label: 'agy001', ref: 'agy:main', remainingPercent: 0, state: 'limited' },
        { value: 'agy:002', label: 'agy002', ref: 'agy:002', remainingPercent: 0, state: 'limited' },
      ],
    },
  })
  assert.equal(limitedBar.text, 'Antigravity limited')
  assert.equal(limitedBar.tone, 'danger')

  await activeWorker.command('sideby-sessions.open-panel')
  assert.equal(openPanelCalls, 1)
  assert.ok(activeWorker.posts.some((p) => p.event === 'agy.openPicker'))
  const boot1 = await activeWorker.request('bootstrap')
  assert.equal(boot1.openAgyPicker, true)
  const boot2 = await activeWorker.request('bootstrap')
  assert.equal(boot2.openAgyPicker, undefined)
})

test('passes what a session asks and says to the panel, and marks replies read by account ref (ADR-0130)', async () => {
  const at = new Date().toISOString()
  const marked = []
  let fail = false
  const raw = (sessionId, extra) => ({
    sessionId,
    account: 'claude:work',
    accountLabel: 'cc002',
    family: 'claude',
    title: `Task ${sessionId}`,
    label: `cc002 · Task ${sessionId}`,
    guessed: false,
    ...extra,
  })
  main.setWorkerDepsForTest({
    readSessions: async () => ({
      sessions: [
        raw('ask-1', {
          status: 'needs-you',
          reason: 'pending-decision',
          waitingFor: {
            id: 'secret-id',
            kind: 'question',
            text: 'Publish now?',
            at,
            urgent: 'deploy',
            more: 2,
          },
        }),
        raw('new-1', { status: 'idle', unread: true, lastReply: { text: 'All done.', at } }),
      ],
      problems: [],
      error: null,
    }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    markSeen: async (items, undo) => {
      if (fail) throw new Error('timeout')
      marked.push({ items, undo })
    },
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': { workspaceId: 'ws-1', branch: 'main', displayName: 'demo', terminals: [] },
      'agents.list': { agents: [] },
      'workspace.list': { workspaces: [] },
      'statusBar.update': {},
    },
  })
  activeWorker = await mountWorker(main, { host })
  const snap = await activeWorker.request('sessions.list')
  const ask = snap.sessions.find((s) => s.sessionId === 'ask-1')
  assert.deepEqual(ask.waitingFor, { text: 'Publish now?', kind: 'question', at, urgent: true, more: 2 })
  assert.equal(ask.reason, 'pending-decision')
  assert.equal(snap.sessions.find((s) => s.sessionId === 'new-1').unread, true)
  assert.equal(host.callsOf('statusBar.update')[0].text, 'sideby · 1 needs you · 1 new')

  const seen = (items) => activeWorker.request('sessions.seen', { items })
  const ref = snap.sessions.find((s) => s.sessionId === 'new-1').seenRef
  assert.ok(ref && !JSON.stringify(snap).includes('claude:work'))
  assert.equal((await seen([{ ref: 'cc002', sessionId: 'new-1', at }])).ok, false, 'an alias is not enough')
  assert.deepEqual(marked, [])
  assert.equal((await seen([{ ref, sessionId: 'new-1', at }])).ok, true)
  assert.deepEqual(marked, [{ items: [{ account: 'claude:work', sessionId: 'new-1', at }], undo: false }])
  fail = true
  assert.equal((await seen([{ ref, sessionId: 'new-1', at }])).ok, false)
})

test('bot chats: a reply stays new after Orca puts the chat to sleep, opens its own chat and is read under the chat id', async () => {
  const [live, asleep, group] = ['1111aaaa-live', '2222bbbb-asleep', 'bot-group-member-3333cccc']
  const at = Date.now() - 60_000
  const agent = (orcaSessionId, x = {}) => ({
    orcaSessionId,
    kind: 'chat',
    agent: 'antigravity',
    state: 'done',
    hostId: 'local',
    worktreeId: 'folder:f1',
    workspace: 'ranger',
    title: 'ranger',
    updatedAt: at,
    lastAssistantMessage: `**Done** ${orcaSessionId}`,
    ...x,
  })
  const [opened, marked, undone] = [[], [], []]
  let gone = false
  let botsKnown = false
  let withTurn = false
  let record = true
  let run = false
  let opens = true
  let agents = [agent(live), agent(asleep), agent(group), agent('4444dddd-notes', { workspace: 'Notes' })]
  main.setWorkerDepsForTest({
    readSessions: async () => ({
      sessions: gone
        ? []
        : [
            {
              ...SAMPLE_RAW[1],
              account: 'agy:work',
              family: 'agy',
              orcaSessionId: live,
              cwd: '/work/.orca/bots/ranger',
              status: 'idle',
              ...(run ? { run: { title: 'r' } } : {}),
              ...(record
                ? {
                    transcript: '/none',
                    lastReply: { text: `Done ${live}`, at: new Date(at).toISOString() },
                    unread: !marked.some((m) => m.account === 'agy:work'),
                  }
                : {}),
            },
          ],
      error: null,
    }),
    readOrcaCliAgents: async () => agents,
    readOrcaChats: async () => null,
    readOrcaBots: async () => (botsKnown ? ['ranger'] : null),
    chatReplies: async (items) =>
      items.map((i) => ({
        sessionId: i.sessionId,
        text: i.text.replaceAll('*', ''),
        unread: !marked.some((m) => m.account === 'orca' && m.sessionId === i.sessionId && m.at >= i.at),
        ...(withTurn ? { turn: true } : {}),
      })),
    openInOrca: async (target) => {
      opened.push(target)
      return { ok: opens }
    },
    markSeen: async (items, undo) => {
      ;(undo ? undone : marked).push(...items)
    },
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': { workspaceId: 'ws-1', branch: 'main', displayName: 'x', terminals: [] },
        'workspace.list': { workspaces: [], truncated: false },
        'agents.list': { agents: [] },
      },
    }),
  })
  assert.ok(!(await activeWorker.request('sessions.list')).sessions.some((s) => s.bot))
  botsKnown = true
  record = false
  const unread = (await activeWorker.request('sessions.refresh')).sessions.find((s) => s.status === 'idle')
  assert.deepEqual(
    [unread.lastReply.text, unread.unread],
    [`Done ${live}`, true],
    'no record: as Orca tells it',
  )
  const read = { ref: unread.seenRef, sessionId: unread.sessionId, at: unread.lastReply.at }
  await activeWorker.request('sessions.seen', { items: [read] })
  assert.deepEqual(
    marked.splice(0).map((m) => m.account),
    ['orca'],
    "Orca's time marks only the chat",
  )
  await activeWorker.request('sessions.seen', { items: [read], undo: true })
  undone.length = 0
  run = true
  const worked = (await activeWorker.request('sessions.refresh')).sessions.find((s) => s.status === 'idle')
  assert.equal(worked.unread, undefined, 'an orchestrator reads it')
  run = false
  record = true
  const { sessions } = await activeWorker.request('sessions.refresh')
  assert.equal(sessions.length, 4)
  assert.equal(sessions.find((s) => s.title === 'ranger' && !s.bot)?.openKind, undefined, 'not a bot')
  const awake = sessions.find((s) => s.status === 'idle')
  const slept = sessions.find((s) => s.openKind === 'tab' && s !== awake)
  const inGroup = sessions.find((s) => s.bot && s.openKind !== 'tab')
  assert.deepEqual([awake.unread, slept.unread, inGroup.unread], [true, true, undefined])
  assert.equal(slept.lastReply.text, `Done ${asleep}`)
  for (const s of [awake, slept])
    assert.deepEqual(await activeWorker.request('sessions.open', { sessionId: s.sessionId }), {
      ok: true,
      kind: 'tab',
    })
  assert.deepEqual(opened, [
    { kind: 'chat', chat: live, bot: 'ranger' },
    { kind: 'chat', chat: asleep, bot: 'ranger' },
  ])
  assert.equal((await activeWorker.request('sessions.open', { sessionId: inGroup.sessionId })).code, 'group')
  const items = [awake, slept].map((s) => ({
    ref: s.seenRef,
    sessionId: s.sessionId,
    at: s.lastReply.at,
  }))
  assert.deepEqual(
    marked.map((m) => `${m.account} ${m.sessionId}`),
    [`agy:work ${awake.sessionId}`, `orca ${live}`, `orca ${asleep}`],
    'opening one reads it',
  )

  const liveRow = async () =>
    (await activeWorker.request('sessions.refresh')).sessions.find((s) => s.lastReply?.text.includes('live'))
  gone = true
  agents = [agent(live, { updatedAt: at + 30_000 })]
  const jump = () => activeWorker.request('sessions.open', { sessionId: awake.sessionId, ref: awake.seenRef })
  assert.deepEqual(await jump(), { ok: true, kind: 'tab' }, 'its chat only went to sleep')
  marked.length = 0
  const late = { ref: awake.seenRef, sessionId: awake.sessionId, at: awake.lastReply.at }
  assert.equal((await activeWorker.request('sessions.seen', { items: [late] })).ok, true, 'slept since')
  assert.deepEqual(
    marked.map((m) => m.account),
    ['agy:work', 'orca'],
  )
  opens = false
  assert.equal((await jump()).code, 'chat', 'a chat that does not open never offers a new session')
  opens = true
  assert.equal((await liveRow()).unread, false, 'the reply already read stays read when its chat sleeps')
  const undo = items.slice(0, 1)
  assert.equal((await activeWorker.request('sessions.seen', { items: undo, undo: true })).ok, true)
  assert.equal(undone.length, 3, 'the row it was marked on is gone, and its mark had moved')
  marked.length = 0
  const again = await liveRow()
  assert.equal(again.unread, true)
  undone.length = 0
  const slept2 = { ref: again.seenRef, sessionId: again.sessionId, at: again.lastReply.at }
  assert.equal((await activeWorker.request('sessions.seen', { items: [slept2], undo: true })).ok, true)
  assert.ok(
    undone.some((m) => m.account === 'agy:work'),
    'the mark made while it ran is undone too',
  )
  agents = [agent(live, { updatedAt: at + 50_000, lastAssistantMessage: 'Another from live' })]
  const another = await liveRow()
  assert.equal(another.unread, true, 'a different reply is new at once')
  marked.length = 0
  assert.equal((await jump()).ok, true)
  assert.deepEqual(
    marked,
    [{ account: 'orca', sessionId: live, at: another.lastReply.at }],
    'a row from before the chat slept reads what the chat shows',
  )
  const said = (sec, turn) => ({ text: 'Done', at: new Date(at + sec * 1000).toISOString(), ...turn })
  const turnAt = (sec) => ({ turnAt: new Date(at + sec * 1000).toISOString() })
  assert.equal(main.sameReply(said(0, turnAt(1)), said(1, turnAt(1))), true)
  assert.equal(main.sameReply(said(0), said(30, turnAt(30))), false, 'the same words, 30 seconds later')
  assert.equal(main.sameReply(said(0), said(30)), true, 'without a turn the words are all there is')
  assert.equal(main.sameReply(said(0), { ...said(0), text: 'More' }), false)
  assert.equal(main.sameReply(undefined, said(0)), false)
  withTurn = true
  marked.length = 0
  agents = [agent(live, { updatedAt: at + 52_000, lastAssistantMessage: 'Another from live' })]
  assert.equal((await liveRow()).unread, true, 'the same words in a later turn are new too (ADR-0159)')
  assert.deepEqual(marked, [])
  agents = [
    agent(live, { updatedAt: at + 55_000, lastAssistantMessage: 'Another from live', state: 'waiting' }),
  ]
  const waits = (await activeWorker.request('sessions.refresh')).sessions.find(
    (s) => s.status === 'needs-you',
  )
  assert.deepEqual([waits.unread, waits.updatedAt], [undefined, new Date(at + 55_000).toISOString()])
})

test('Next goes to what needs the user, then to new replies, bots last, and reads each one it opens (ADR-0159)', async () => {
  const at = (min) => new Date(Date.now() - min * 60_000).toISOString()
  const row = (id, x) => ({
    ...SAMPLE_RAW[1],
    sessionId: `${id}-2222-4222-8222-222222222222`,
    title: id,
    status: 'idle',
    orcaTerminal: `term_${id}`,
    lastReply: { text: 'Done', at: at(5) },
    unread: false,
    ...x,
  })
  const chat = 'c0c0c0c0-chat'
  const turnAt = at(3)
  const raw = [
    row('new-old', { unread: true, lastReply: { text: 'Done', at: at(90) } }),
    row('bot-chat', {
      unread: true,
      orcaTerminal: undefined,
      orcaSessionId: chat,
      orcaTurnAt: turnAt,
      cwd: '/work/.orca/bots/ranger',
    }),
    row('read'),
    row('asks', { status: 'needs-you', reason: 'host-waits', unread: undefined }),
    row('elsewhere', { status: 'needs-you', reason: 'host-waits', orcaTerminal: undefined, cwd: '/other' }),
    row('new', { unread: true }),
  ]
  const [opened, marked, panels] = [[], [], []]
  let during = async () => {}
  main.setWorkerDepsForTest({
    readSessions: async () => ({
      sessions: raw.map((s) => ({
        ...s,
        ...(marked.some((m) => m.sessionId === s.sessionId) ? { unread: false } : {}),
      })),
      error: null,
    }),
    readOrcaCliAgents: async () => [
      {
        orcaSessionId: chat,
        kind: 'chat',
        agent: 'claude',
        state: 'done',
        hostId: 'local',
        worktreeId: 'folder:f1',
        workspace: 'ranger',
        title: 'ranger',
        updatedAt: Date.parse(at(5)),
        lastAssistantMessage: 'Done',
      },
    ],
    readOrcaChats: async () => null,
    readOrcaBots: async () => ['ranger'],
    chatReplies: async () => [],
    openInOrca: async (target) => {
      opened.push(target.handle ?? target.chat)
      await during()
      return { ok: target.handle !== 'term_new' }
    },
    openPanel: async () => {
      panels.push(1)
      return true
    },
    markSeen: async (items) => void marked.push(...items),
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': { workspaceId: 'ws-1', branch: 'main', displayName: 'x', terminals: [] },
      'workspace.list': { workspaces: [], truncated: false },
      'agents.list': { agents: [] },
    },
  })
  activeWorker = await mountWorker(main, { host })
  const next = () => activeWorker.command('sideby-sessions.next')
  const listed = await activeWorker.request('sessions.list')
  assert.equal(listed.sessions.find((s) => s.sessionId === listed.next.sessionId).title, 'asks')
  const bar = host.callsOf('statusBar.update').findLast((u) => u.id === 'current-session')
  assert.match(bar.tooltip, /Click to go to: asks/)

  assert.equal(await next(), 'Needs you: asks')
  assert.deepEqual(marked, [], 'going there answers nothing')
  assert.match(await next(), /elsewhere does not run in Orca/)
  assert.equal(panels.length, 1)
  assert.equal(await next(), 'New reply: new-old', 'one that does not open is passed over')
  assert.equal(await next(), 'New reply: bot-chat')
  assert.deepEqual(opened, ['term_asks', 'term_new', 'term_new-old', chat])
  assert.deepEqual(
    marked.map((m) => [m.account, m.sessionId, m.at]),
    [
      ['claude:work', raw[0].sessionId, raw[0].lastReply.at],
      ['claude:work', raw[1].sessionId, raw[1].lastReply.at],
      ['orca', chat, turnAt],
    ],
    "a chat is read at Orca's time of the turn, the one it keeps when it sleeps",
  )
  await activeWorker.request('sessions.refresh')
  assert.equal(await next(), 'Needs you: asks', 'what still asks comes round again')

  await activeWorker.deactivate()
  activeWorker = await mountWorker(main, { host })
  const before = (i) => ({
    sessionId: raw[i].sessionId,
    ref: listed.sessions.find((s) => s.sessionId === raw[i].sessionId).seenRef,
  })
  assert.equal(
    (await activeWorker.request('sessions.open', before(2))).ok,
    true,
    'a row from before a restart',
  )
  const other = { ...before(2), ref: 'of-another-account' }
  assert.equal((await activeWorker.request('sessions.open', other)).ok, false)

  marked.length = 0
  await activeWorker.request('sessions.refresh')
  const clicked = raw[0].lastReply.at
  during = async () => {
    raw[0] = { ...raw[0], lastReply: { text: 'Newer', at: at(0) } }
    await activeWorker.request('sessions.refresh')
  }
  await activeWorker.request('sessions.open', before(0))
  assert.deepEqual(
    marked.map((m) => m.at),
    [clicked],
    'a reply that came while Orca switched stays new',
  )
})

/** WHY: Orca refuses a panel answer that holds `undefined`, and the panel then shows an error instead of the answer. */
function strictJson(v, at = 'answer') {
  assert.ok(
    v === null || ['string', 'boolean', 'object', 'number'].includes(typeof v),
    `${at} is ${typeof v}`,
  )
  if (typeof v === 'number') assert.ok(Number.isFinite(v), at)
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strictJson(x, `${at}.${k}`)
  return v
}
const ask = async (name, input) => strictJson(await activeWorker.request(name, input))

test('followUpMoment tells a reply that waited from one just seen, and says nothing while a session works or asks (ADR-0136)', () => {
  const now = Date.parse('2026-12-25T12:00:00Z')
  const at = (min, more) => ({
    status: 'idle',
    orcaTerminal: 'term',
    lastReply: { at: new Date(now - min * 60_000).toISOString() },
    ...more,
  })
  const of = (s, state = '') => main.followUpMoment(s, state, now)
  assert.equal(of(at(2)), 'turn-finished')
  assert.equal(of(at(40)), 'returned')
  assert.equal(of(at(2, { family: 'codex', lastReply: undefined })), 'turn-finished')
  for (const more of [
    { status: 'busy' },
    { status: 'needs-you', hostStatus: 'idle' },
    { status: 'unknown' },
    { guessed: true },
    { orcaTerminal: undefined },
    { lastReply: undefined },
  ])
    assert.equal(of(at(2, more)), null, JSON.stringify(more))
  assert.equal(of(at(2, { status: 'unknown' }), 'working'), null)
  assert.equal(of(at(2, { status: 'unknown' }), 'done'), 'turn-finished')
  assert.equal(of(at(2, { status: 'unknown', lastReply: undefined }), 'done'), 'turn-finished')
})

test('a waiting row offers its follow-up skills after the list is out, and a click sends one name to one session (ADR-0136)', async (t) => {
  const reply = { text: 'Done.', at: '2026-01-02T03:04:05.000Z' }
  const wait = { ...SAMPLE_RAW[1], orcaTerminal: 'term-secret', orcaPane: 't:l', lastReply: reply }
  const codex = { ...wait, sessionId: 'c', family: 'codex', status: 'unknown', orcaTerminal: 'term-2' }
  const places = []
  const sends = []
  let answer = { ok: true, data: { sessions: [{ outcome: 'sent', text: '/ship' }] } }
  let agent = 'working'
  let known = false
  main.setWorkerDepsForTest({
    readSessions: async () => ({
      sessions: [wait, { ...SAMPLE_RAW[0], orcaTerminal: 'term-3' }, { ...codex, orcaPane: 't:2' }],
      error: null,
    }),
    readOrcaCliAgents: async () => [{ kind: 'terminal', paneKey: 't:2', state: agent }],
    readOrcaChats: async () => null,
    skillChips: async (list) => {
      if (!known) return { ok: true, data: { known, chips: list.map((p) => ({ ...p, skills: [] })) } }
      places.push(list)
      const skills = [{ name: 'ship', call: '/ship', hint: undefined, count: 3 }]
      return { ok: true, data: { known: true, chips: list.map((p) => ({ ...p, skills })) } }
    },
    sendSkill: async (params) => {
      sends.push(params)
      return answer
    },
    cliAgentsCacheMs: 0,
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, { host: mockHost({ results: {} }) })
  const first = await ask('sessions.list')
  const row = (snap, id) => snap.sessions.find((x) => x.sessionId === id)
  assert.equal(row(first, wait.sessionId).waits, 'returned')
  assert.equal('skills' in row(first, wait.sessionId), false, 'the list never waits for them')
  assert.equal(row(first, SAMPLE_RAW[0].sessionId).waits, undefined, 'it works')
  assert.equal(row(first, 'c').waits, undefined, 'Orca says it works')
  for (let i = 0; i < 20; i++) await Promise.resolve()
  assert.equal(
    'skills' in row(await ask('sessions.refresh'), wait.sessionId),
    false,
    'not known yet is not none',
  )
  known = true
  const now = Date.now
  Date.now = () => now() + 16_000
  t.after(() => {
    Date.now = now
  })
  await ask('sessions.refresh')
  for (let i = 0; i < 20; i++) await Promise.resolve()
  agent = 'done'
  const next = await ask('sessions.refresh')
  assert.deepEqual(row(next, wait.sessionId).skills, [{ name: 'ship', call: '/ship', count: 3 }])
  assert.equal(row(next, 'c').waits, 'returned')
  assert.deepEqual(places, [[{ account: 'claude:work', cwd: '/work/demo-repo' }]], 'read once per place')
  assert.doesNotMatch(JSON.stringify(next), /term-secret|t:l/)
  const pushed = activeWorker.posts.filter((p) => p.event === 'sessions.updated')
  assert.ok(pushed.some((p) => strictJson(p).payload?.sessions.some((x) => x.skills?.length)))

  const click = (more) =>
    ask('skills.send', {
      name: 'ship',
      sessionId: wait.sessionId,
      ref: row(next, wait.sessionId).seenRef,
      since: reply.at,
      ...more,
    })
  assert.equal((await click({ text: 'typed by the panel' })).outcome, 'sent')
  assert.deepEqual(sends.splice(0), [
    {
      name: 'ship',
      targets: [{ sessionId: wait.sessionId, account: 'claude:work', since: reply.at }],
      apply: true,
    },
  ])
  assert.equal((await click({ ref: 'other' })).reason, 'ended')
  assert.deepEqual(sends, [])
  answer = { ok: false, begun: true, error: 'x' }
  assert.equal((await click()).outcome, 'unconfirmed', 'the keys may have gone in')
  answer = { ok: false, begun: false, error: 'x' }
  assert.equal((await click()).outcome, 'failed')
  answer = { ok: false, unsupported: true, begun: false }
  assert.equal((await click()).reason, 'old')
})

// ADR-0139: `session.tabs.list` as Orca 1.4.322 answers it. `f` is a terminal drawn as a Chat, which still takes
// keys into an input the user cannot see.
const orcaTab = (more) => ({
  type: 'terminal',
  id: 'tab_a::leaf_a',
  terminal: 'term_a',
  isActive: true,
  viewMode: 'terminal',
  parentLayout: { activeLeafId: 'leaf_a' },
  agentStatus: { agentType: 'claude', state: 'done' },
  ...more,
})
const inFront = (tab, more) => ({
  worktree: 'repo::/repo/one',
  activeTabId: tab.id,
  activeTabType: tab.type,
  tabs: [orcaTab({ id: 'tab_z::leaf_z', terminal: 'term_z', isActive: false }), tab],
  ...more,
})

test('only a terminal the user sees as one is typed into (ADR-0139)', () => {
  const chat = { type: 'agent-session', id: 'chat_a', agent: 'codex' }
  const typed = { kind: 'terminal', terminal: 'term_a', agent: 'claude', asks: false }
  const other = { kind: 'other' }
  const cases = [
    ['a terminal', inFront(orcaTab()), typed],
    ['no view named is the terminal', inFront(orcaTab({ viewMode: undefined })), typed],
    [
      'the AI waits',
      inFront(orcaTab({ agentStatus: { agentType: 'claude', state: 'waiting' } })),
      { ...typed, asks: true },
    ],
    ['the AI ended', inFront(orcaTab({ agentStatus: { state: 'done' } })), { ...typed, agent: '' }],
    ['no status', inFront(orcaTab({ agentStatus: undefined })), { ...typed, agent: undefined }],
    [
      'f: drawn as a Chat',
      inFront(orcaTab({ viewMode: 'chat' })),
      { kind: 'chat', agent: 'claude', pane: 'term_a' },
    ],
    [
      'f: a Chat pane',
      inFront(orcaTab({ parentLayout: { chatLeafId: 'leaf_a' } })),
      { kind: 'chat', agent: 'claude', pane: 'term_a' },
    ],
    ['an Orca Chat', inFront(chat), { kind: 'chat', agent: 'codex' }],
    [
      'an Orca Chat with its session',
      inFront({ ...chat, isActive: true, sessionId: 's1' }),
      { kind: 'chat', agent: 'codex', session: 's1' },
    ],
    ['a view of tomorrow', inFront(orcaTab({ viewMode: 'split' })), other],
    ['no layout', inFront(orcaTab({ parentLayout: undefined })), other],
    ['not the active pane', inFront(orcaTab({ isActive: undefined })), other],
    ['a terminal the public API does not list', inFront(orcaTab({ terminal: 'term_x' })), other],
    ['no handle', inFront(orcaTab({ terminal: undefined })), other],
    ['a browser', inFront({ type: 'browser', id: 'web' }), other],
    ['the types disagree', inFront(orcaTab(), { activeTabType: 'editor' }), other],
    ['two tabs with the id', inFront(orcaTab(), { tabs: [orcaTab(), orcaTab()] }), other],
    ['nothing in front', inFront(orcaTab(), { activeTabId: null }), other],
    ['no tabs', { activeTabId: undefined, tabs: [{}] }, other],
    ['no answer', null, other],
  ]
  for (const [what, snap, want] of cases) assert.deepEqual(frontOf(snap, ['term_a', 'term_z']), want, what)
})

test('a click types the call of the AI in front and copies it after; anywhere else it only copies (ADR-0139)', async () => {
  const done = []
  let snap = inFront(orcaTab())
  let hold = { text: '/deploy ' }
  let send = { send: { accepted: true } }
  let clear = false
  let allowed = 'denied'
  let fillOn = false
  let whileAsking = () => {}
  const sessions = []
  const manual = new Set()
  const asked = []
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions, error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    copyText: async (t) => done.push(`copy ${t}`) > 0,
    skillUsage: async () => ({ ok: true, data: { calls: {} } }),
    setManual: async (p) => {
      asked.push(p)
      if (p.names[0] === 'odd') return { ok: false, code: 'not-found' }
      if (p.names[0] === 'old') return { ok: false, unsupported: true }
      if (!p.apply) return { ok: true, data: { changesInfo: [{ name: 'deploy', hides: { claude: true } }] } }
      p.off ? manual.delete(p.names[0]) : manual.add(p.names[0])
      return { ok: true, data: { changed: true } }
    },
    listSkills: async () => ({
      ok: true,
      data: {
        skills: [
          {
            name: 'deploy',
            ...(manual.has('deploy') ? { manualBy: 'user' } : {}),
            families: {
              claude: { state: 'listed', invocation: '/deploy', hides: true },
              codex: { state: 'listed', invocation: '$deploy', hides: false },
            },
          },
          { name: 'ship', families: { claude: { state: 'listed', invocation: '/ship' } } },
          { name: 'odd', families: { claude: { state: 'listed', invocation: 'rm -rf x' } } },
          { name: 'hidden', families: { claude: { state: 'off', invocation: '/hidden' } } },
        ],
      },
    }),
    askOrca: async (method, params, onError) => {
      if (method === 'session.tabs.list') return snap
      if (method === 'terminal.read') return { terminal: { tail: [] } }
      if (method === 'terminal.focus') return done.push(`focus ${params.terminal}`)
      if (method === 'computer.permissionsStatus')
        return allowed ? { permissions: [{ status: allowed }] } : null
      if (method.startsWith('computer.')) return done.push(method) && null
      done.push(`type ${params.terminal} ${params.text}${params.enter || params.interrupt ? '!' : ''}`)
      if (!send) onError({ clear })
      return send
    },
    addSkill: async (p) => {
      done.push(`ask ${p.family} ${p.name}`)
      whileAsking()
      return { ok: true, data: hold }
    },
    skillTyped: async ({ typed }) => void done.push(`typed ${typed}`),
    readMeta: async () => ({ ok: true, data: { fillChat: false } }),
    readFillChat: async () => (fillOn === null ? { ok: false } : { ok: true, data: { fillChat: fillOn } }),
    setFillChat: async (on) => {
      fillOn = on
      return { ok: true, data: { fillChat: on } }
    },
    platform: 'darwin',
    pollIntervalMs: 0,
  })
  const terminals = [{ id: 'term_a' }, { id: 'term_b' }]
  const host = mockHost({
    results: {
      'workspace.readContext': { workspaceId: 'ws-1', branch: 'main', displayName: 'app', terminals },
      'agents.list': { agents: [] },
    },
  })
  activeWorker = await mountWorker(main, { host })
  assert.equal(
    (await ask('skills.copy', { name: 'deploy', family: 'codex' })).say,
    'copied',
    'before any list',
  )
  assert.deepEqual(
    (await ask('skills.list')).skills.map((s) => s.name),
    ['deploy', 'ship'],
  )
  const deployOf = (got) => got.list.skills.find((s) => s.name === 'deploy')
  assert.deepEqual(await ask('skills.manual', { name: 'deploy', look: true }), {
    ok: true,
    hides: { claude: true },
  })
  assert.equal(manual.size, 0, 'a look changes nothing')
  const moved = await ask('skills.manual', { name: 'deploy' })
  assert.deepEqual(
    [moved.changed, deployOf(moved).manualBy, deployOf(moved).hides, deployOf(moved).auto],
    [true, 'user', { claude: true, codex: false }, false],
    'ADR-0143: the answer brings the new list',
  )
  assert.equal(
    'manualBy' in deployOf(await ask('skills.manual', { name: 'deploy', off: true, undo: true })),
    false,
  )
  assert.deepEqual(
    asked.map(({ cwd, ...p }) => p),
    [
      { names: ['deploy'], off: false, apply: false },
      { names: ['deploy'], off: false, apply: true },
      { names: ['deploy'], off: true, apply: true, restore: true },
    ],
  )
  assert.equal((await ask('skills.manual', { name: 'odd' })).why, 'gone')
  assert.equal((await ask('skills.manual', { name: 'old' })).why, 'old')
  assert.equal((await ask('skills.manual', {})).ok, false)
  const click = async (input = { name: 'deploy' }, method = 'skills.use') => {
    done.length = 0
    const { say } = await ask(method, input)
    return [say, ...done]
  }
  const ok = ['ask claude deploy', 'type term_a /deploy ', 'typed true', 'focus term_a', 'copy /deploy ']
  assert.deepEqual(await click({ name: 'deploy', text: 'rm -rf x', terminal: 'term_z' }), [null, ...ok])

  const tried = ['ask claude deploy', 'type term_a /deploy ', 'typed false', 'focus term_a', 'copy /deploy ']
  send = null
  assert.deepEqual(await click(), ['no-answer', ...tried], 'it may be there, so no second try')
  clear = true
  assert.deepEqual(await click(), ['paste', ...tried])
  hold = { reason: 'screen-unreadable' }
  assert.deepEqual(await click(), ['screen-unreadable', 'ask claude deploy', 'focus term_a', 'copy /deploy '])

  // WHY: between the look and the keys the user may go on; a terminal nobody looks at any more gets none.
  hold = { text: '/deploy ' }
  send = { send: { accepted: true } }
  const left = ['ask claude deploy', 'typed false']
  const moves = [
    [
      { agentStatus: { agentType: 'claude', state: 'waiting' } },
      'waits-for-you',
      'focus term_a',
      'copy /deploy ',
    ],
    [{ agentStatus: { state: 'done' } }, 'no-host', 'focus term_a', 'copy /deploy '],
    [{ agentStatus: { agentType: 'codex', state: 'done' } }, 'copied', 'focus term_a', 'copy $deploy'],
    [{ terminal: 'term_b' }, 'copied', 'focus term_b', 'copy /deploy '],
    [{ viewMode: 'chat' }, 'chat', 'copy /deploy '],
  ]
  for (const [more, say, ...then] of moves) {
    snap = inFront(orcaTab())
    whileAsking = () => {
      snap = inFront(orcaTab(more))
    }
    assert.deepEqual(await click(), [say, ...left, ...then], JSON.stringify(more))
  }
  whileAsking = () => {}
  snap = inFront(orcaTab())
  done.length = 0
  await Promise.all(['deploy', 'ship', 'deploy'].map((name) => ask('skills.use', { name })))
  assert.deepEqual(
    done.filter((d) => /^(ask|typed)/.test(d)),
    ['deploy', 'ship', 'deploy'].flatMap((name) => [`ask claude ${name}`, 'typed true']),
    'quick clicks land one after another',
  )

  assert.deepEqual(
    await click({ name: 'deploy', family: 'codex' }, 'skills.copy'),
    ['copied', 'focus term_a', 'copy $deploy'],
    'the other form is never typed',
  )

  const only = async (tab, want) => {
    snap = tab && inFront(tab)
    assert.deepEqual(await click(), want)
  }
  const waits = { agentStatus: { agentType: 'claude', state: 'waiting' } }
  await only(orcaTab(waits), ['waits-for-you', 'focus term_a', 'copy /deploy '])
  const ended = ['no-host', 'focus term_a', 'copy /deploy ']
  await only(orcaTab({ agentStatus: { state: 'done' } }), ended)
  for (const [pid, want] of [
    [process.pid, [null, ...ok]],
    [2 ** 30, ended],
  ]) {
    sessions.splice(0, 1, {
      account: 'claude',
      family: 'claude',
      orcaTerminal: 'term_a',
      status: 'idle',
      pid,
    })
    await ask('sessions.refresh')
    await only(orcaTab({ agentStatus: undefined }), want)
  }
  await only(orcaTab({ viewMode: 'chat' }), ['chat', 'copy /deploy '])
  const chat = { type: 'agent-session', id: 'chat_a', agent: 'codex', isActive: true, sessionId: 's1' }
  await only(chat, ['chat', 'copy $deploy'])
  allowed = undefined
  assert.equal(
    (await ask('skills.fill', { on: true })).fill.ready,
    null,
    'no answer is not a missing permission',
  )
  allowed = 'denied'
  assert.deepEqual((await ask('skills.fill', { on: true })).fill, { on: true, ready: false })
  await only(chat, ['chat', 'copy $deploy'])
  allowed = 'granted'
  fillOn = false
  done.length = 0
  snap = inFront(chat)
  await ask('skills.front')
  await new Promise((r) => setImmediate(r))
  assert.ok(!done.includes('computer.getAppState'), 'turned off elsewhere, the window is not looked at')
  fillOn = true
  await only(chat, ['chat', 'computer.getAppState', 'computer.listWindows', 'copy $deploy'])
  snap = { ...inFront(chat), worktree: 'folder:unknown' }
  assert.deepEqual(await click(), ['chat', 'copy $deploy'], 'the folder of the project is not known yet')
  await only(orcaTab({ viewMode: 'chat' }), ['chat', 'copy /deploy '])
  for (const off of [false, null]) {
    fillOn = off
    await only(chat, ['chat', 'copy $deploy'])
  }
  assert.deepEqual((await ask('skills.fill', { on: false })).fill, { on: false, ready: false })
  await only(chat, ['chat', 'copy $deploy'])
  await only({ type: 'browser', id: 'web' }, ['copied', 'copy /deploy '])
  assert.equal((await ask('skills.front')).cutOff, false)
  await only(null, ['copied', 'copy /deploy '])
  assert.equal((await ask('skills.front')).cutOff, true, 'Orca does not say its tabs')

  assert.deepEqual(await click({ name: 'deploy', family: 'codex' }, 'skills.copy'), [
    'copied',
    'copy $deploy',
  ])
  for (const name of ['odd', 'hidden', 'absent', 7]) {
    assert.deepEqual(await click({ name }), ['not-copied'])
    assert.deepEqual(await click({ name, family: 'claude' }, 'skills.copy'), ['not-copied'])
  }
})

test('Orca is found in both of its plugin runtimes (ADR-0139)', () => {
  const env = { ORCA_APP_RESOURCES_PATH: '/Orca/Resources' }
  assert.equal(resourcesOf({ resourcesPath: '/Electron/Resources', env: {} }), '/Electron/Resources')
  assert.equal(resourcesOf({ resourcesPath: undefined, env }), '/Orca/Resources')
})

test('a click fills the Chat in front, takes its skill from the list Orca opens, and types again only when the first is known to be lost (ADR-0140, ADR-0142)', async () => {
  const HINT = 'Ask anything'
  const tree = (draft, { inputs = 1, number = 7, list, chooser } = {}) =>
    [
      '\t1 window Orca',
      '\t\t2 search text field (settable) Search',
      '\t\t3 tab (selected) /deploy',
      '\t\t4 list box Worktrees',
      '\t\t\t5 text (selected) $deploy',
      ...(chooser ? ['\t\t6 combo box (expanded, settable) Search agents and files'] : []),
      ...Array(inputs)
        .fill([
          `\t\t${number} text entry area (settable) ${HINT}${draft && ` ${draft}`}`,
          `\t\t\t8 text ${draft || HINT}`,
        ])
        .flat(),
      ...(list ? ['\t\t20 list box', ...list.map((l, n) => `\t\t\t${21 + n} text ${l}`)] : []),
      '\t\t9 button Attach file',
    ].join('\n')
  const picker = (list, extra) => ({
    snapshot: { treeText: tree('$deploy', { list }), focusedElementId: 21, ...extra },
  })
  const named = ['(selected) Release app $deploy Ships the app. Personal']
  assert.equal(listedCall(picker(named), '$deploy'), true, 'a display name can precede the call')
  const option = picker(named)
  option.snapshot.treeText = option.snapshot.treeText.replace('21 text', '21 option')
  assert.equal(listedCall(option, '$deploy'), true)
  assert.equal(listedCall(picker(['(selected) Other $deploy-all Also calls $deploy']), '$deploy'), false)
  assert.equal(listedCall(picker(named, { disabledElementIndexes: [21] }), '$deploy'), false)
  assert.notEqual(listedCall(picker([...named, '(selected) $other']), '$deploy'), true)
  assert.notEqual(listedCall(picker(named, { truncation: { truncated: true } }), '$deploy'), true)
  assert.equal(chatInput(picker(named, { disabledElementIndexes: [7] })), null)
  assert.ok(chatInput({ snapshot: { treeText: tree('explain text entry area (disabled)') } }))
  const run = async (over = {}) => {
    const did = []
    let draft = over.draft ?? ''
    let session = 'a'
    let count = 0
    let asked = 0
    let reads = 0
    let listed = false
    let focused = over.focused
    const call = over.call ?? '/deploy'
    // WHY: Orca lists a skill with its description, which may name another one.
    const entries = () =>
      over.list === 'longer'
        ? [`(selected) ${call}, and more. Runs ${call} too. Personal`]
        : over.list === 'other'
          ? [`(selected) ${call}-all Runs ${call} everywhere. Personal`, `${call} Ships it. Personal`]
          : over.list === 'late' && reads < 5
            ? []
            : [`(selected) ${call} After /build, ships it. Personal`]
    const state = (shift = 0) => {
      const list = listed && over.list !== 'none' ? entries() : null
      const treeText = tree(draft.trim(), {
        inputs: over.inputs,
        number: 7 + shift,
        list,
        chooser: over.chooser,
      })
      const focusedElementId = !focused ? 2 : listed && list?.length ? (over.pickerFocus ?? 21) : 7 + shift
      return {
        snapshot: { treeText, focusedElementId, window: { id: 10 }, truncation: { truncated: false } },
      }
    }
    const seen = over.ahead
      ? { index: over.ahead, text: HINT, draft: false, focused: over.aheadFocused, windowId: 10 }
      : null
    const say = await fillChat({
      pid: 42,
      front: { session: 'session' in over ? over.session : 'a', family: 'claude', place: 'project' },
      call,
      ahead: seen,
      tail: over.tail,
      keep: over.keep,
      clicks: () => count,
      tick: () => {},
      on: async () => {
        asked++
        return over.off === undefined ? asked !== over.offAt : did.length < over.off
      },
      look: async () => ({
        kind: 'chat',
        session,
        family: over.familyMoved && did.length ? 'codex' : 'claude',
        place: over.placeMoved && did.length ? 'other' : 'project',
      }),
      ask: async (method, params, onError) => {
        assert.ok(params.app === 'pid:42')
        if (method === 'computer.listWindows')
          return { windows: Array(over.windows ?? 1).fill({ id: over.windowMoves && did.length ? 11 : 10 }) }
        assert.equal(params.session, 'sideby-skills')
        if (method !== 'computer.getAppState') assert.equal(params.windowId, 10)
        if (method === 'computer.getAppState') {
          if (over.refused) return null
          reads++
          if (reads === over.lateAt) draft += `${call} `
          return state(over.shifts ? did.length : 0)
        }
        if (method === 'computer.click') {
          did.push(`click ${params.elementIndex}`)
          if (over.moves) session = 'b'
          if (over.again && did.length <= over.again) count++
          if (over.noClick || params.elementIndex === over.gone) return null
          focused =
            !over.noFocus &&
            params.elementIndex === 7 + (over.shifts ? did.length - 1 : 0) &&
            !(over.again && did.length <= over.again)
          if (over.focusLate) {
            const r = state()
            r.snapshot.focusedElementId = 2
            return r
          }
          return over.answers ? state() : {}
        }
        if (method === 'computer.pressKey') {
          did.push(`key ${params.key}`)
          if (over.tabLost && !did.includes('lost')) {
            did.push('lost')
            count++
            focused = false
            return {}
          }
          if (over.tabMissing) return null
          if (over.tabIgnored) return state()
          if (over.tabMoves) session = 'b'
          const label = over.wrongPill ? 'Deploy All' : skillPillLabel(call)
          const at = draft.indexOf(call, over.caret ?? draft.length - call.length)
          assert.ok(at >= 0)
          draft = `${draft.slice(0, at)}${over.prefix ?? 'Skill: '}${label} ${draft.slice(at + call.length)}`
          listed = false
          return state()
        }
        assert.equal(method, 'computer.typeText')
        did.push(`type ${params.text}`)
        if (over.fails) {
          onError({ clear: over.fails === 'clear' })
          return null
        }
        if (over.during) {
          count++
          focused = false
        }
        if (params.text === ' ') listed = false
        else listed = !over.lost && !(over.during && did.length === 2)
        if (over.selected) draft = params.text
        else if (!over.lost && !(over.during && did.length === 2)) {
          const at = over.caret ?? draft.length
          draft = draft.slice(0, at) + params.text + draft.slice(at)
        }
        return over.answers ? state(params.text === ' ' && over.shiftClosed ? 1 : 0) : {}
      },
    })
    return [say, ...did.filter((d) => d !== 'lost'), ...(over.reads ? [`reads ${reads}`] : [])]
  }
  const TAB = 'key Tab'
  const cases = [
    ['an empty input', {}, [null, 'click 7', 'type /deploy', TAB]],
    ['already focused', { focused: true }, [null, 'type /deploy', TAB]],
    [
      'focus arrives just after the click response',
      { focusLate: true, reads: true, answers: true },
      [null, 'click 7', 'type /deploy', TAB, 'reads 2'],
    ],
    [
      'focus changed after hovering',
      { ahead: 7, aheadFocused: true },
      [null, 'click 7', 'type /deploy', TAB],
    ],
    ['window changed while typing', { focused: true, windowMoves: true }, ['no-answer', 'type /deploy']],
    ['family changed while typing', { focused: true, familyMoved: true }, ['no-answer', 'type /deploy']],
    ['folder changed while typing', { focused: true, placeMoved: true }, ['no-answer', 'type /deploy']],
    ['a French label', { prefix: 'Skill\u00a0: ' }, [null, 'click 7', 'type /deploy', TAB]],
    ['a file with the same name', { prefix: 'File: ' }, ['no-answer', 'click 7', 'type /deploy', TAB]],
    ['focus did not move to the input', { noFocus: true }, ['chat', 'click 7']],
    ['focus left the picker', { pickerFocus: 2 }, ['no-answer', 'click 7', 'type /deploy']],
    [
      'a missing Tab reply is not a confirmed skill',
      { tabMissing: true },
      ['no-answer', 'click 7', 'type /deploy', TAB],
    ],
    ['a lost Tab without another press', { tabIgnored: true }, ['no-answer', 'click 7', 'type /deploy', TAB]],
    ['a different label', { wrongPill: true }, ['no-answer', 'click 7', 'type /deploy', TAB]],
    ['switched during Tab', { tabMoves: true }, ['no-answer', 'click 7', 'type /deploy', TAB]],
    [
      'a second copy with a translated label',
      { draft: '技能：Deploy', prefix: '技能：' },
      [null, 'click 7', 'type  /deploy', TAB],
    ],
    ['a draft', { draft: 'see' }, [null, 'click 7', 'type  /deploy', TAB]],
    [
      'right after its own skill',
      { draft: '[/ship] ', tail: 'Ask anything [/ship]' },
      [null, 'click 7', 'type /deploy', TAB],
    ],
    ['Codex', { call: '$deploy' }, [null, 'click 7', 'type $deploy', TAB]],
    [
      'answers that show the window are not read again',
      { answers: true, reads: true },
      [null, 'click 7', 'type /deploy', TAB, 'reads 1'],
    ],
    [
      'the window read ahead',
      { ahead: 7, answers: true, reads: true },
      [null, 'click 7', 'type /deploy', TAB, 'reads 0'],
    ],
    [
      'read ahead, for an input that is gone',
      { ahead: 5 },
      [null, 'click 5', 'click 7', 'type /deploy', TAB],
    ],
    [
      'read ahead, and changed since',
      { ahead: 5, gone: 5 },
      [null, 'click 5', 'click 7', 'type /deploy', TAB],
    ],
    [
      'a list that comes late',
      { list: 'late', reads: true },
      [null, 'click 7', 'type /deploy', TAB, 'reads 5'],
    ],
    ['a longer name first in the list', { list: 'longer' }, ['text', 'click 7', 'type /deploy', 'type  ']],
    ['another skill first in the list', { list: 'other' }, ['text', 'click 7', 'type /deploy', 'type  ']],
    [
      'the input number changes as the list closes',
      { list: 'other', shiftClosed: true, answers: true },
      ['text', 'click 7', 'type /deploy', 'type  '],
    ],
    ['no list', { list: 'none' }, ['text', 'click 7', 'type /deploy', 'type  ']],
    [
      'no list in Codex, whose own list a space would close',
      { call: '$deploy', list: 'none' },
      ['text', 'click 7', 'type $deploy'],
    ],
    ['a click during Tab', { tabLost: true }, [null, 'click 7', 'type /deploy', TAB, 'click 7', TAB]],
    ['a click on the next skill', { again: 1 }, [null, 'click 7', 'click 7', 'type /deploy', TAB]],
    ['clicks without end', { again: 9 }, ['chat', 'click 7', 'click 7', 'click 7', 'click 7']],
    [
      'new numbers after a click',
      { again: 1, shifts: true },
      [null, 'click 7', 'click 8', 'type /deploy', TAB],
    ],
    [
      'the same call selected, and a click during the keys',
      { draft: '/deploy', selected: true, during: true },
      ['no-answer', 'click 7', 'type  /deploy'],
    ],
    [
      'the first keys come late',
      { during: true, lateAt: 4 },
      ['no-answer', 'click 7', 'type /deploy', 'click 7'],
    ],
    ['turned off while the window is read', { offAt: 2 }, ['chat']],
    ['turned off before', { off: 0 }, ['chat']],
    ['turned off after the click', { off: 1 }, ['paste', 'click 7']],
    ['turned off during the keys', { off: 2 }, ['no-answer', 'click 7', 'type /deploy']],
    ['no session', { session: undefined }, ['chat']],
    ['no permission', { refused: true }, ['chat']],
    ['a dialog over it', { inputs: 0 }, ['chat']],
    ['two Chats side by side', { inputs: 2 }, ['chat']],
    ['another pane is choosing an agent', { chooser: true }, ['chat']],
    ['a new pane since the hover', { chooser: true, ahead: 7 }, ['chat', 'click 7']],
    ['a second window', { windows: 2 }, ['chat']],
    ['a click that fails', { noClick: true }, ['chat', 'click 7']],
    ['another Chat by now', { moves: true }, ['paste', 'click 7']],
    ['typing refused', { fails: 'clear' }, ['paste', 'click 7', 'type /deploy']],
    ['typing without an answer', { fails: 'late' }, ['no-answer', 'click 7', 'type /deploy']],
    [
      'a click during the keys',
      { during: true },
      [null, 'click 7', 'type /deploy', 'click 7', 'type /deploy', 'click 7', TAB],
    ],
    [
      'and again, three times at most',
      { during: true, lost: true },
      ['no-answer', ...Array(4).fill(['click 7', 'type /deploy']).flat()],
    ],
    ['not seen there', { lost: true, draft: '/deploy' }, ['no-answer', 'click 7', 'type  /deploy']],
  ]
  for (const [what, over, want] of cases) assert.deepEqual(await run(over), want, what)

  let tail
  const keep = (text) => {
    tail = text
  }
  await run({ keep })
  assert.equal(tail, 'Ask anything Skill: Deploy')
  assert.deepEqual(await run({ draft: 'edit this', caret: 4, keep }), [null, 'click 7', 'type  /deploy', TAB])
  assert.deepEqual(
    await run({ draft: 'edit Skill: Deploy  this', tail, call: '$ship' }),
    [null, 'click 7', 'type  $ship', TAB],
    'moving to the end of unchanged prose must not join the next call to the last word',
  )

  const winTree = (draft = '', opts = {}) => {
    const role = opts.role ?? '编辑'
    const textRole = opts.textRole ?? '文本'
    const hint = opts.hint ?? '有问题尽管问，@ 或 /'
    const searchLabel = opts.searchLabel ?? '搜索技能'
    const disabled = opts.disabled ? ' (disabled)' : ''
    const val = draft ? (role === 'edit' ? ` ${draft}` : `, Value: ${draft}`) : ''
    const kids = opts.noKids
      ? []
      : draft
        ? [`\t\t\t398 ${textRole} ${draft}`]
        : [`\t\t\t398 ${textRole} ${hint}`, `\t\t\t399 ${textRole}`]
    return {
      snapshot: {
        truncation: { truncated: false },
        treeText: [
          '0 window Orca',
          '\t12 文档 Orca, Value: file:///app/index.html, Secondary Actions: SetValue, Scroll',
          ...Array(opts.inputs ?? 1)
            .fill([`\t\t397 ${role}${disabled} ${hint}${val}, Secondary Actions: SetValue`, ...kids])
            .flat(),
          '\t420 文档 sideby Sessions, Value: orca-plugin-frame://abc/panel/index.html, Secondary Actions: SetValue, Scroll',
          `\t\t431 ${role} ${searchLabel}, Secondary Actions: SetValue`,
        ].join('\n'),
      },
    }
  }
  assert.deepEqual(chatInput(winTree('')), { index: 397, text: '有问题尽管问，@ 或 /', draft: false })
  assert.deepEqual(chatInput(winTree('hello')), {
    index: 397,
    text: '有问题尽管问，@ 或 /, Value: hello',
    draft: true,
  })
  assert.deepEqual(
    chatInput(
      winTree('', {
        role: 'edit',
        textRole: 'text',
        hint: 'Ask anything, @ or /',
        searchLabel: 'Search skills',
      }),
    ),
    {
      index: 397,
      text: 'Ask anything, @ or /',
      draft: false,
    },
  )
  assert.deepEqual(
    chatInput(
      winTree('hello', {
        role: 'edit',
        textRole: 'text',
        hint: 'Ask anything, @ or /',
        searchLabel: 'Search skills',
      }),
    ),
    {
      index: 397,
      text: 'Ask anything, @ or / hello',
      draft: true,
    },
  )
  assert.deepEqual(
    chatInput(
      winTree('', { role: 'champ texte', textRole: 'texte', hint: 'Demander', searchLabel: 'Search skills' }),
    ),
    {
      index: 397,
      text: 'Demander',
      draft: false,
    },
  )
  assert.equal(chatInput(winTree('', { inputs: 2 })), null)
  assert.equal(chatInput(winTree('', { disabled: true })), null)
  assert.equal(chatInput(winTree('', { noKids: true })), null)

  const winRun = async (over = {}) => {
    const did = []
    let draft = over.draft ?? ''
    let count = 0
    const say = await fillChat({
      pid: 42,
      platform: 'win32',
      front: { session: 'a' },
      call: over.call ?? '/deploy',
      before: over.before ?? '',
      clicks: () => count,
      tick: () => did.push('tick'),
      on: async () => true,
      look: async () => ({ kind: 'chat', session: 'a' }),
      ask: async (method, params) => {
        if (method === 'computer.listWindows')
          return { windows: [{ id: over.moves && did.some((s) => s.startsWith('type ')) ? 9 : 8 }] }
        const snapshot = () => {
          const state = winTree(draft.trim())
          state.snapshot.window = { id: 8 }
          return state
        }
        if (method === 'computer.getAppState') {
          did.push('state')
          return snapshot()
        }
        assert.equal(method, 'computer.typeText')
        assert.equal(params.windowId, 8)
        assert.equal(params.elementIndex, 397)
        assert.equal(params.restoreWindow, true)
        did.push(`type ${params.text}`)
        if (over.during && did.filter((d) => d.startsWith('type ')).length === 1) count++
        else draft += params.text
        return snapshot()
      },
    })
    return [say, ...did]
  }
  assert.deepEqual(await winRun(), ['text', 'tick', 'state', 'type /deploy '])
  assert.deepEqual(await winRun({ draft: 'see' }), ['text', 'tick', 'state', 'type  /deploy '])
  assert.deepEqual(await winRun({ draft: 'see /ship ', before: '/ship' }), [
    'text',
    'tick',
    'state',
    'type /deploy ',
  ])
  assert.deepEqual(await winRun({ during: true }), [
    'text',
    'tick',
    'state',
    'type /deploy ',
    'tick',
    'state',
    'type /deploy ',
  ])

  assert.deepEqual(await winRun({ moves: true }), ['no-answer', 'tick', 'state', 'type /deploy '])

  assert.equal(skillPillLabel('/workflow-gate'), 'Workflow Gate')
  assert.equal(skillPillLabel('$goal-gate'), 'Goal Gate')
  assert.equal(skillPillLabel('/skill:deploy_prod'), 'Deploy Prod')
  assert.equal(skillPillLabel('/my-plugin:foo-bar'), 'Foo Bar (My Plugin)')

  const fastRun = async (over = {}) => {
    const calls = []
    let session = 'a'
    let count = 0
    let onCalls = 0
    const say = await fillChat({
      pid: 42,
      platform: 'win32',
      front: { session: 'a' },
      call: over.call ?? '/workflow-gate',
      before: '',
      clicks: () => count,
      tick: () => calls.push('tick'),
      on: async () => {
        onCalls++
        return over.offAt ? onCalls !== over.offAt : true
      },
      look: async () => ({ kind: 'chat', session }),
      ask: async (method) => {
        calls.push(`ask:${method}`)
        return null
      },
      winFill: async ({ pid, call }) => {
        calls.push(`winFill:${pid}:${call}`)
        if (over.moves) session = 'b'
        if (over.during && calls.filter((c) => c.startsWith('winFill:')).length === 1) {
          count++
          return {
            ok: false,
            verified: false,
            formatted: false,
            clear: false,
            unchanged: true,
            code: 'unverified',
            ms: 12,
          }
        }
        if (over.result) return over.result
        return {
          ok: true,
          verified: true,
          formatted: true,
          clear: false,
          unchanged: false,
          code: 'ok',
          ms: 42,
        }
      },
    })
    return [say, ...calls]
  }
  assert.deepEqual(await fastRun(), [null, 'tick', 'winFill:42:/workflow-gate'])
  assert.deepEqual(await fastRun({ result: { ok: true, verified: true, formatted: false } }), [
    'text',
    'tick',
    'winFill:42:/workflow-gate',
  ])
  assert.deepEqual(await fastRun({ offAt: 1 }), ['chat'])
  assert.deepEqual(
    await fastRun({
      result: {
        ok: false,
        verified: false,
        formatted: false,
        clear: true,
        unchanged: true,
        code: 'not_focused',
        ms: 2,
      },
    }),
    ['chat', 'tick', 'winFill:42:/workflow-gate'],
  )
  assert.deepEqual(await fastRun({ moves: true }), ['no-answer', 'tick', 'winFill:42:/workflow-gate'])
  assert.deepEqual(await fastRun({ during: true }), [
    null,
    'tick',
    'winFill:42:/workflow-gate',
    'winFill:42:/workflow-gate',
  ])
  assert.deepEqual(
    await fastRun({
      result: {
        ok: false,
        verified: false,
        formatted: false,
        clear: false,
        unchanged: false,
        code: 'unverified',
        ms: 50,
      },
    }),
    ['no-answer', 'tick', 'winFill:42:/workflow-gate'],
  )

  const nonWin = createWinFillHelper({ platform: 'darwin' })
  assert.equal(await nonWin.warm(), false)
  assert.equal((await nonWin.fill({ pid: 42, call: '/deploy' })).code, 'unsupported')

  let killed = false
  const written = []
  const fakeProc = new EventEmitter()
  fakeProc.stdout = new EventEmitter()
  fakeProc.stdin = {
    write: (chunk) => {
      written.push(chunk)
      if (written.length === 1)
        queueMicrotask(() => fakeProc.stdout.emit('data', Buffer.from('{"ready":true}\n')))
      else {
        queueMicrotask(() =>
          fakeProc.stdout.emit(
            'data',
            Buffer.from(
              '{"ok":true,"verified":true,"formatted":true,"clear":false,"unchanged":false,"code":"ok","ms":31}\n',
            ),
          ),
        )
      }
    },
    end: () => {},
  }
  fakeProc.kill = () => {
    killed = true
  }
  const helper = createWinFillHelper({ platform: 'win32', spawn: () => fakeProc })
  assert.equal(await helper.warm(), true)
  const csSource = Buffer.from(written[0].trim(), 'base64').toString('utf8')
  assert.ok(csSource.includes('native-chat-appearance'), 'captures Orca picker portal host')
  assert.ok(csSource.includes('FindPickerInTail(w, portalHost)'), 'checks portal host tail directly')
  assert.ok(csSource.includes('pickerSeen || (pollCount % 3) == 0'), 'never false-nulls a seen picker')
  assert.ok(csSource.includes('IsPickerLoading(picker)'), 'waits while Orca loads cold skills')
  assert.ok(csSource.includes('IsPickerLoadingNode('), 'walks nested non-ListItem loading descendants')
  assert.ok(
    csSource.includes('aid.IndexOf("-option-", StringComparison.Ordinal) < 0'),
    'never treats picker option descriptions as loading ellipsis',
  )
  assert.ok(
    csSource.includes('IsComposerOrPickerFocused(edit)') &&
      csSource.includes('AutomationElement.FocusedElement') &&
      csSource.includes('aid.StartsWith("native-chat-picker-", StringComparison.Ordinal)'),
    'accepts aria-activedescendant UIA focus on native-chat-picker-* options so Tab confirms pills',
  )
  assert.ok(
    csSource.includes('EnsureComposerFocus(edit, hwnd, 10)') && !csSource.includes('EnsureEditFocus('),
    'replaces edit-only focus check with composer-or-picker focus check without disturbing activedescendant',
  )
  assert.ok(
    csSource.includes('FindPicker(portalHost, mainDoc, true) == null'),
    'post-Tab checks deep fallback',
  )
  const filled = await helper.fill({ pid: 99, call: '/workflow-gate' })
  assert.equal(filled.ok, true)
  assert.equal(filled.formatted, true)
  assert.equal(written[1], '99\t/workflow-gate\tWorkflow Gate\n')
  helper.dispose()
  assert.equal(killed, true)
})

test('the clipboard keeps the last click, and a skill of another workspace is not used (ADR-0140)', async () => {
  const copied = []
  let release
  const held = new Promise((done) => {
    release = done
  })
  let folder = 'a'
  let fails = false
  let named = false
  const tabs = () => ({
    ...inFront({ type: 'agent-session', id: 'chat', agent: 'codex', isActive: true, sessionId: folder }),
    worktree: named ? `folder:${folder}` : `repo::/work/${folder}`,
  })
  const skillsIn = (cwd) => {
    const names = cwd === '/work/a' ? ['both', 'mine'] : ['both']
    return names.map((name) => ({
      name,
      families: { codex: { state: 'listed', invocation: `$${name}-${cwd?.at(-1)}` } },
    }))
  }
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaChats: async () => null,
    readOrcaCliAgents: async () => [],
    readMeta: async () => ({ ok: true, data: { fillChat: true } }),
    readFillChat: async () => {
      await held
      return { ok: true, data: { fillChat: false } }
    },
    platform: 'darwin',
    copyText: async (t) => copied.push(t) > 0,
    skillUsage: async () => ({ ok: true, data: { calls: {} } }),
    listSkills: async ({ cwd }) => (fails ? { ok: false } : { ok: true, data: { skills: skillsIn(cwd) } }),
    askOrca: async (method) => (method === 'session.tabs.list' ? tabs() : null),
    pollIntervalMs: 0,
  })
  const context = { branch: 'main', displayName: 'app', terminals: [] }
  const host = mockHost({
    results: {
      'workspace.readContext': { ...context, workspaceId: 'ws' },
      'workspace.list': {
        workspaces: [{ id: 'ws', kind: 'folder', name: 'app', branch: '', path: '/work/a', hostId: 'local' }],
        truncated: false,
      },
      'agents.list': { agents: [] },
    },
  })
  activeWorker = await mountWorker(main, { host })
  assert.equal((await ask('skills.list')).place, '/work/a')
  const slow = ask('skills.use', { name: 'both' })
  assert.equal((await ask('skills.copy', { name: 'mine', family: 'codex' })).say, 'copied')
  release()
  assert.equal((await slow).say, 'replaced')
  assert.deepEqual(copied, ['$mine-a'])

  folder = 'b'
  assert.equal((await ask('skills.use', { name: 'mine' })).say, 'not-copied')
  assert.equal((await ask('skills.use', { name: 'both' })).say, 'chat')
  assert.deepEqual(copied, ['$mine-a', '$both-b'])
  folder = 'c'
  fails = true
  assert.equal((await ask('skills.use', { name: 'both' })).say, 'not-copied')
  assert.equal((await ask('skills.list')).place, '/work/c', 'a failed list says which workspace it is for')
  fails = false
  named = true
  await ask('sessions.refresh')
  assert.equal((await ask('skills.list')).place, '/work/a')
  host.respond('workspace.readContext', { ...context, workspaceId: 'ws-2' })
  assert.equal((await ask('skills.list')).place, 'ws-2', 'not the folder of the workspace before it')
})

test('a slow count or a slow folder never takes the place of the list in front (ADR-0139)', async () => {
  const count = []
  const later = () => new Promise((done) => count.push(done))
  let go
  const slow = new Promise((done) => {
    go = done
  })
  let folder = '/repo/one'
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    askOrca: async () => ({ worktree: `repo::${folder}`, tabs: [] }),
    skillUsage: later,
    listSkills: async ({ cwd }) => {
      if (cwd === '/repo/slow') await slow
      const names = cwd === '/repo/two' ? ['two'] : ['one', 'most']
      const claude = (name) => ({ state: 'listed', invocation: `/${name}` })
      return {
        ok: true,
        data: { skills: names.map((name) => ({ name, families: { claude: claude(name) } })) },
      }
    },
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': { workspaceId: 'ws-1', branch: 'main', displayName: 'app', terminals: [] },
      'agents.list': { agents: [] },
    },
  })
  activeWorker = await mountWorker(main, { host })
  const names = (list) => list.skills.map((s) => s.name)
  const settle = () => new Promise((done) => setImmediate(done))
  const posts = () => activeWorker.posts.filter((p) => p.event === 'skills.list').map((p) => names(p.payload))
  const used = { ok: true, data: { calls: { most: { score: 2 } } } }

  const first = ask('skills.list')
  while (!count.length) await settle()
  count.shift()(used)
  assert.deepEqual(names(await first), ['most', 'one'])
  assert.deepEqual(names(await ask('skills.list')), ['most', 'one'], 'kept in its order while the count runs')
  count.shift()({ ok: false })
  await settle()
  await ask('skills.list')
  while (!count.length) await settle()
  count.shift()({ ok: true, data: { known: false, calls: {} } })
  await settle()
  assert.deepEqual(posts(), [], 'and after a count that failed or was not ready')

  await ask('skills.list')
  while (!count.length) await settle()
  const late = count.shift()
  folder = '/repo/slow'
  const old = ask('skills.list')
  await settle()
  folder = '/repo/two'
  const two = ask('skills.list')
  while (!count.length) await settle()
  count.shift()({ ok: true, data: { calls: {} } })
  assert.deepEqual(names(await two), ['two'])
  go()
  assert.deepEqual(names(await old), ['two'], 'an older request answers with the newest list')
  late({ ok: true, data: { calls: { one: { score: 9 } } } })
  await settle()
  assert.deepEqual(posts(), [], 'the folder the user left says nothing')
})

test('normalizes WSL UNC and Windows paths, host ids, WSL PATH, and Orca CLI candidates (ADR-0119)', async () => {
  assert.deepEqual(main.parseWslUnc('\\\\wsl.localhost\\Ubuntu\\work\\demo-repo'), {
    distro: 'Ubuntu',
    linuxPath: '/work/demo-repo',
  })
  assert.deepEqual(main.parseWslUnc('\\\\wsl$\\Debian\\opt\\app\\'), {
    distro: 'Debian',
    linuxPath: '/opt/app/',
  })
  assert.equal(main.parseWslUnc('/work/demo-repo'), null)
  assert.equal(main.normalizePath('\\\\wsl.localhost\\Ubuntu\\work\\demo-repo\\'), '/work/demo-repo')
  assert.equal(main.normalizePath('C:\\work\\demo-repo\\'), 'C:/work/demo-repo')
  assert.equal(
    main.deepestWorkspace('/work/demo-repo/sub', [
      '\\\\wsl.localhost\\Ubuntu\\work',
      '\\\\wsl.localhost\\Ubuntu\\work\\demo-repo',
    ]),
    '/work/demo-repo',
  )
  assert.equal(main.deepestWorkspace('c:\\work\\demo\\sub', ['C:\\Work\\Demo']), 'C:/Work/Demo')
  assert.equal(main.isMatchingHost('local', 'Ubuntu'), true)
  assert.equal(main.isMatchingHost('wsl:ubuntu', 'Ubuntu'), true)
  assert.equal(main.isMatchingHost('runtime:wsl%3Aubuntu', 'Ubuntu'), true)
  assert.equal(main.isMatchingHost('wsl:debian', 'Ubuntu'), false)
  assert.equal(main.isMatchingHost('remote-host', 'Ubuntu'), false)
  assert.deepEqual(main.parseWslDistroList('U\0b\0u\0n\0t\0u\0\r\0\n\0docker-desktop\r\nDebian\n'), [
    'Ubuntu',
    'Debian',
  ])
  assert.equal(
    main.sanitizeWslPath('/mnt/c/Windows:/usr/bin:/opt/node/bin:/usr/bin', '/opt/node/bin'),
    '/opt/node/bin:/usr/bin:/mnt/c/Windows',
  )
  const winBins = main.orcaBins('win32', { LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local' })
  assert.equal(winBins[0], 'orca.exe')
  assert.ok(winBins.some((b) => /Programs[\\/]orca[\\/]resources[\\/]bin[\\/]orca\.exe$/i.test(b)))

  const copiedTexts = []
  const orcaCalls = []
  let wslTabMode = 'chat'
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [SAMPLE_RAW[0]], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    resolveWslEnv: async () => 'Ubuntu (WSL)',
    askOrca: async (method, params, _onError, env) => {
      orcaCalls.push({ method, params, env: env ?? null })
      if (method === 'session.tabs.list' && env === 'Ubuntu (WSL)') {
        if (wslTabMode === 'terminal') {
          return {
            worktree: params.worktree,
            activeTabId: 'tab-term',
            activeTabType: 'terminal',
            tabs: [
              {
                id: 'tab-term',
                type: 'terminal',
                terminal: 'term_wsl_1',
                isActive: true,
                parentLayout: {},
                agentStatus: { agentType: 'codex', state: 'done' },
              },
            ],
          }
        }
        return {
          worktree: params.worktree,
          activeTabId: 'tab-1',
          activeTabType: 'agent-session',
          tabs: [{ id: 'tab-1', type: 'agent-session', agent: 'claude' }],
        }
      }
      if (method === 'terminal.list' && env === 'Ubuntu (WSL)') {
        return { terminals: [{ handle: 'term_wsl_1' }] }
      }
      return null
    },
    copyText: async (text) => {
      copiedTexts.push(text)
      return true
    },
    openInOrca: async () => ({ ok: true }),
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-wsl::\\\\wsl.localhost\\Ubuntu\\work\\demo-repo',
        branch: 'main',
        displayName: 'demo-repo',
        terminals: [],
      },
      'workspace.list': {
        workspaces: [
          {
            id: 'ws-wsl::\\\\wsl.localhost\\Ubuntu\\work\\demo-repo',
            kind: 'worktree',
            name: 'demo-repo',
            path: '\\\\wsl.localhost\\Ubuntu\\work\\demo-repo',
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
  assert.equal(snapshot.workspacePath, '/work/demo-repo')
  assert.equal(snapshot.sessions[0].inWorkspace, true)
  assert.equal(snapshot.sessions[0].openKind, 'workspace')
  const front = await activeWorker.request('skills.front')
  assert.equal(front.family, 'claude')
  assert.equal(front.cutOff, false)
  assert.deepEqual(
    orcaCalls.map((c) => [c.method, c.params?.worktree, c.env]),
    [['session.tabs.list', 'ws-wsl::/work/demo-repo', 'Ubuntu (WSL)']],
  )
  wslTabMode = 'terminal'
  orcaCalls.length = 0
  const termFront = await activeWorker.request('skills.front')
  assert.deepEqual([termFront.family, termFront.chat, termFront.cutOff], ['codex', false, false])
  assert.deepEqual(
    orcaCalls.map((c) => [c.method, c.params?.worktree, c.env]),
    [
      ['session.tabs.list', 'ws-wsl::/work/demo-repo', 'Ubuntu (WSL)'],
      ['terminal.list', 'ws-wsl::/work/demo-repo', 'Ubuntu (WSL)'],
    ],
  )
  assert.deepEqual(main.parsePaneKey('structured-agent-session-abc:leaf-1'), {
    tabId: 'structured-agent-session-abc',
    leafId: 'leaf-1',
  })
  assert.equal(main.parsePaneKey('no-colon'), null)
  assert.equal(main.runtimeExecutionHostId('wsl:ubuntu'), 'runtime:wsl%3Aubuntu')

  const revealedCalls = []
  const fakeAsk = async (method, params, _onError, env) => {
    revealedCalls.push({ method, params, env: env ?? null })
    if (method === 'terminal.reveal') return { reveal: { navigated: true } }
    if (method === 'agent.list' && env === 'Ubuntu (WSL)') {
      return {
        agents: [
          {
            orcaSessionId: 'chat-1',
            worktreeId: 'repo::/work/demo-repo',
            paneKey: 'structured-agent-session-chat-1:leaf-9',
          },
        ],
      }
    }
    if (method === 'terminal.show' && env === 'Ubuntu (WSL)') {
      return { terminal: { worktreeId: 'repo::/work/demo-repo', tabId: 'tab-7', leafId: 'leaf-7' } }
    }
    return null
  }
  const wslInfo = { name: 'Ubuntu (WSL)', id: 'wsl:ubuntu' }
  assert.equal(
    await main.revealWslTarget(
      { kind: 'chat', chat: 'bot-1', bot: 'helper' },
      { worktreeId: 'folder:bot-1', tabId: 'structured-agent-session-bot-1', leafId: 'leaf-2' },
      wslInfo,
      fakeAsk,
    ),
    true,
  )
  assert.equal(
    await main.revealWslTarget({ kind: 'workspace', path: '/work/demo-repo' }, null, wslInfo, fakeAsk),
    true,
  )
  assert.equal(await main.revealWslTarget({ kind: 'tab', handle: 'term_7' }, null, wslInfo, fakeAsk), true)
  assert.deepEqual(
    revealedCalls
      .filter((c) => c.method === 'terminal.reveal')
      .map((c) => [c.params.worktreeId, c.params.tabId, c.params.leafId, c.params.executionHostId, c.env]),
    [
      ['folder:bot-1', 'structured-agent-session-bot-1', 'leaf-2', 'runtime:wsl%3Aubuntu', null],
      ['repo::/work/demo-repo', 'structured-agent-session-chat-1', 'leaf-9', 'runtime:wsl%3Aubuntu', null],
      ['repo::/work/demo-repo', 'tab-7', 'leaf-7', 'runtime:wsl%3Aubuntu', null],
    ],
  )

  orcaCalls.length = 0
  const jumped = await activeWorker.request('sessions.open', { sessionId: snapshot.sessions[0].sessionId })
  assert.deepEqual(jumped, { ok: true, kind: 'workspace' })
  assert.deepEqual(
    orcaCalls.map((c) => [c.method, c.params?.panelId]),
    [['plugins.open', 'sessions']],
  )

  const clip = await activeWorker.request('clipboard.copy', { text: 'sideby orca setup --yes' })
  assert.deepEqual(clip, { ok: true, copied: true })
  assert.deepEqual(copiedTexts, ['sideby orca setup --yes'])

  await activeWorker.deactivate()
  activeWorker = undefined
  const winActions = []
  let winDraft = ''
  const winSnap = (draft) => ({
    snapshot: {
      truncation: { truncated: false },
      treeText: [
        '0 window Orca',
        `\t10 编辑 有问题尽管问，@ 或 /${draft ? `, Value: ${draft}` : ''}, Secondary Actions: SetValue`,
        ...(draft ? [`\t\t11 文本 ${draft}`] : ['\t\t11 文本 有问题尽管问，@ 或 /', '\t\t12 文本']),
        '\t20 文档 sideby Sessions, Value: orca-plugin-frame://x/panel/index.html, Secondary Actions: SetValue, Scroll',
        '\t\t21 编辑 搜索技能, Secondary Actions: SetValue',
      ].join('\n'),
    },
  })
  main.setWorkerDepsForTest({
    platform: 'win32',
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    resolveWslEnv: async () => 'Ubuntu (WSL)',
    readMeta: async () => ({ ok: true, data: { fillChat: true } }),
    readFillChat: async () => ({ ok: true, data: { fillChat: true } }),
    listSkills: async () => ({
      ok: true,
      data: { skills: [{ name: 'deploy', families: { agy: { state: 'listed', invocation: '/deploy' } } }] },
    }),
    skillUsage: async () => ({ ok: true, data: { calls: {} } }),
    copyText: async () => true,
    askOrca: async (method, params, _onError, env) => {
      winActions.push({
        method,
        env: env ?? null,
        elementIndex: params?.elementIndex,
        restoreWindow: params?.restoreWindow,
      })
      if (method === 'session.tabs.list' && env === 'Ubuntu (WSL)') {
        return {
          worktree: 'folder:bot-demo',
          activeTabId: 'agent-session:s1',
          activeTabType: 'agent-session',
          tabs: [
            {
              id: 'agent-session:s1',
              type: 'agent-session',
              agent: 'antigravity',
              sessionId: 's1',
              isActive: true,
            },
          ],
        }
      }
      if (method === 'worktree.show' && env === 'Ubuntu (WSL)' && params?.worktree === 'folder:bot-demo') {
        return { worktree: { id: 'folder:bot-demo', path: '/work/demo-bot' } }
      }
      if (method === 'computer.permissionsStatus') {
        return {
          platform: 'win32',
          helperUnavailableReason: null,
          permissions: [
            { id: 'accessibility', status: 'unsupported' },
            { id: 'screenshots', status: 'unsupported' },
          ],
        }
      }
      if (method === 'computer.listWindows') return { windows: [{}] }
      if (method === 'computer.getAppState') return winSnap(winDraft)
      if (method === 'computer.typeText') {
        winDraft = (winDraft + (params?.text ?? '')).trim()
        return winSnap(winDraft)
      }
      return null
    },
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, { host })
  const winFront = await activeWorker.request('skills.front')
  assert.deepEqual(winFront.fill, { on: true, ready: true })
  assert.equal(winFront.family, 'agy')
  assert.equal(winFront.chat, true)
  const used = await activeWorker.request('skills.use', { name: 'deploy' })
  assert.deepEqual(used, { say: 'text', family: 'agy' })
  assert.equal(winDraft, '/deploy')
  assert.ok(
    winActions.some(
      (a) => a.method === 'computer.typeText' && a.elementIndex === 10 && a.restoreWindow === true,
    ),
  )

  await activeWorker.deactivate()
  activeWorker = undefined
  const wslLocalCalls = []
  let warmedFast = 0
  const fastCalls = []
  const wslHost = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'folder:bot-demo',
        branch: 'main',
        displayName: 'demo-bot',
        terminals: [],
      },
      'workspace.list': { workspaces: [], truncated: false },
      'agents.list': { agents: [] },
    },
  })
  main.setWorkerDepsForTest({
    platform: 'win32',
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    resolveWslEnv: async () => 'Ubuntu (WSL)',
    readMeta: async () => ({ ok: true, data: { fillChat: true } }),
    readFillChat: async () => ({ ok: true, data: { fillChat: true } }),
    listSkills: async () => ({
      ok: true,
      data: {
        skills: [
          { name: 'workflow-gate', families: { agy: { state: 'listed', invocation: '/workflow-gate' } } },
        ],
      },
    }),
    skillUsage: async () => ({ ok: true, data: { calls: {} } }),
    copyText: async () => true,
    winFill: {
      warm: async () => {
        warmedFast++
        return true
      },
      fill: async (req) => {
        fastCalls.push(req)
        return {
          ok: true,
          verified: true,
          formatted: true,
          clear: false,
          unchanged: false,
          code: 'ok',
          ms: 38,
        }
      },
      dispose: () => {},
    },
    askOrca: async (method, _params, _onError, env) => {
      if (method === 'session.tabs.list') wslLocalCalls.push(env ?? 'local')
      if (method === 'session.tabs.list' && env === 'Ubuntu (WSL)') {
        return {
          worktree: 'folder:bot-demo',
          activeTabId: 'agent-session:s2',
          activeTabType: 'agent-session',
          tabs: [
            {
              id: 'agent-session:s2',
              type: 'agent-session',
              agent: 'antigravity',
              sessionId: 's2',
              isActive: true,
            },
          ],
        }
      }
      if (method === 'worktree.show' && env === 'Ubuntu (WSL)') {
        return { worktree: { id: 'folder:bot-demo', path: '/work/demo-bot' } }
      }
      if (method === 'computer.permissionsStatus') {
        return {
          platform: 'win32',
          helperUnavailableReason: null,
          permissions: [{ id: 'accessibility', status: 'unsupported' }],
        }
      }
      return null
    },
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, { host: wslHost })
  const fastFront = await activeWorker.request('skills.front')
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(warmedFast, 1, JSON.stringify({ fastFront, wslLocalCalls }))
  await activeWorker.request('skills.ahead')
  assert.equal(warmedFast, 2)
  const fastUsed = await activeWorker.request('skills.use', { name: 'workflow-gate' })
  assert.deepEqual(fastUsed, { say: null, family: 'agy' })
  assert.equal(fastCalls.length, 1)
  assert.equal(fastCalls[0].call, '/workflow-gate')
  // WHY: after the first WSL discovery for `folder:bot-demo`, subsequent `lookFront()` calls route straight to WSL without a wasted local round-trip.
  assert.deepEqual(wslLocalCalls, ['local', 'Ubuntu (WSL)', 'Ubuntu (WSL)', 'Ubuntu (WSL)'])
})

test('without sideby the snapshot says so, and one refresh after the install finds it again (ADR-0152)', async () => {
  let installed = false
  let retries = 0
  const missing = main.noSidebyResult()
  main.setWorkerDepsForTest({
    readSessions: async () => (installed ? { sessions: SAMPLE_RAW, error: null } : missing),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    retryBridge: () => {
      retries++
    },
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, { host: mockHost({}) })
  const first = await activeWorker.request('sessions.refresh')
  assert.equal(first.missing, true)
  assert.match(first.error, /npm install -g sideby/)
  installed = true
  const next = await activeWorker.request('sessions.refresh')
  assert.equal(next.missing, undefined)
  assert.equal(next.sessions.length, 2)
  assert.ok(retries >= 1)
})

test('of two copies the folder copy is switched off when Orca stops them, never beside a catalog copy the user switched off (ADR-0152)', async () => {
  const run = async ({ pluginKey, other, atStart, status }) => {
    let here = atStart
    const calls = []
    main.setWorkerDepsForTest({
      readSessions: async () => ({ sessions: [], error: null }),
      readOrcaCliAgents: async () => [],
      readOrcaChats: async () => null,
      pluginKey,
      otherCopy: () => (here ? other : null),
      askOrca: async (method, params) => {
        if (method === 'plugins.list') return [{ pluginKey: other, status }]
        if (method === 'plugins.setEnabled') calls.push(params)
        return null
      },
      pollIntervalMs: 0,
    })
    const w = await mountWorker(main, { host: mockHost({}) })
    await new Promise((r) => setTimeout(r, 5))
    const whileRunning = calls.length
    here = true
    await w.deactivate()
    return [whileRunning, calls.length - whileRunning, calls[0]]
  }
  const local = 'local.sideby-sessions'
  const listed = 'adonis0123.sideby-sessions'
  const off = { pluginKey: local, enabled: false }
  assert.deepEqual(await run({ pluginKey: local, other: listed, atStart: false }), [0, 1, off])
  assert.deepEqual(await run({ pluginKey: listed, other: local, atStart: false }), [0, 1, off])
  assert.deepEqual(await run({ pluginKey: local, other: listed, atStart: true, status: 'disabled' }), [
    0,
    0,
    undefined,
  ])
  assert.equal((await run({ pluginKey: local, other: listed, atStart: true, status: 'running' }))[0], 1)
})

test('view choices are kept outside Orca, and nothing else is (ADR-0152)', async () => {
  const written = []
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    readPrefs: async () => ({ days: 7 }),
    writePrefs: async (text) => {
      written.push(text)
      return true
    },
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, { host: mockHost({}) })
  assert.deepEqual(await activeWorker.request('prefs.load'), { prefs: { days: 7 } })
  assert.deepEqual(await activeWorker.request('prefs.save', { prefs: { days: 30 } }), { ok: true })
  assert.deepEqual(await activeWorker.request('prefs.save', { prefs: 'x' }), { ok: false })
  assert.deepEqual(await activeWorker.request('prefs.save', { prefs: { a: 'x'.repeat(70_000) } }), {
    ok: false,
  })
  assert.deepEqual(written, ['{"days":30}'])
  assert.deepEqual(
    main.installedAs('file:///p/plugins/adonis0123.sideby-sessions/abc/src/worker.mjs').key,
    'adonis0123.sideby-sessions',
  )
  assert.equal(main.installedAs('file:///work/sideby/mods/orca/src/worker.mjs').key, 'local.sideby-sessions')
})

test('every row says its project, an answer that did not come changes no name, and without one Orca names them (ADR-0154)', async () => {
  const row = (sessionId, cwd) => ({ ...SAMPLE_RAW[1], sessionId, cwd })
  const orcaRow = (path, project, projectId) => ({
    id: `${projectId}::${path}`,
    kind: 'worktree',
    name: path.split('/').at(-1),
    project,
    projectId,
    path,
    branch: null,
    hostId: 'local',
  })
  let sessions = [row('s1', '/work/shop'), row('s2', '/trees/shop/pay'), row('s3', '/bots/.orca/bots/helper')]
  let answers = true
  const asked = []
  const mount = async () => {
    main.setWorkerDepsForTest({
      readSessions: async () => ({ sessions, error: null }),
      readOrcaCliAgents: async () => [],
      projectsOf: async (folders) => {
        asked.push(folders)
        if (!answers) return null
        return new Map(
          folders.map((f) => [
            f,
            f.includes('/bots/')
              ? { project: f, projectName: 'helper', bot: 'helper' }
              : { project: '/work/shop', projectName: 'shop' },
          ]),
        )
      },
      pollIntervalMs: 0,
    })
    const host = mockHost({
      results: {
        'workspace.readContext': {
          workspaceId: 'p1::/trees/shop/pay',
          branch: '',
          displayName: 'pay',
          terminals: [],
        },
        'workspace.list': {
          workspaces: [
            orcaRow('/work/shop', 'Shop front', 'p1'),
            orcaRow('/trees/shop/pay', 'Shop front', 'p1'),
            orcaRow('/trees/shop/new', 'Shop front', 'p1'),
          ],
          truncated: false,
        },
        'agents.list': { agents: [] },
      },
    })
    activeWorker = await mountWorker(main, { host })
  }
  const read = async (method = 'sessions.refresh') => {
    const snap = await activeWorker.request(method)
    return [
      snap.project,
      ...snap.sessions
        .map((s) => `${s.sessionId} ${s.project} ${s.projectName} ${s.bot ?? ''}`.trim())
        .sort(),
    ]
  }
  await mount()
  const first = [
    '/work/shop',
    's1 /work/shop Shop front',
    's2 /work/shop Shop front',
    's3 /bots/.orca/bots/helper helper true',
  ]
  assert.deepEqual(await read(), first)
  assert.deepEqual(await read(), first)
  assert.equal(asked.length, 1, 'the same folders are asked about once')
  answers = false
  sessions = [...sessions, row('s4', '/trees/shop/new')]
  assert.deepEqual(await read(), [...first, 's4 /work/shop Shop front'])
  await activeWorker.deactivate()
  sessions = sessions.slice(1, 2)
  await mount()
  assert.deepEqual(await read(), ['orca:p1', 's2 orca:p1 Shop front'], 'an older sideby cannot say')
})

test('a project keeps its Orca name, a remote workspace is not here, and only a bot is a bot (ADR-0154)', async () => {
  const read = async ({ cwds, workspaces, front, known, raw = {}, agents = [], bots = [] }) => {
    let answers = true
    let sessions = cwds.map((cwd, i) => ({ ...SAMPLE_RAW[1], ...raw, sessionId: `s${i + 1}`, cwd }))
    main.setWorkerDepsForTest({
      readSessions: async () => ({ sessions, error: null }),
      readOrcaCliAgents: async () => agents,
      readOrcaBots: async () => bots,
      projectsOf: async (folders) =>
        answers
          ? new Map(folders.map((f) => [f, known[f] ?? { project: f, projectName: f.split('/').at(-1) }]))
          : null,
      pollIntervalMs: 0,
    })
    const host = mockHost({
      results: {
        'workspace.readContext': { workspaceId: front, branch: '', displayName: 'x', terminals: [] },
        'workspace.list': {
          workspaces: workspaces.map(([id, path, project, more]) => ({
            id,
            kind: 'worktree',
            name: path.split('/').at(-1),
            project,
            projectId: id.split('::')[0],
            path,
            branch: null,
            hostId: 'local',
            ...more,
          })),
          truncated: false,
        },
        'agents.list': { agents: [] },
      },
    })
    activeWorker = await mountWorker(main, { host })
    const rows = async () => {
      const snap = await activeWorker.request('sessions.refresh')
      return [
        snap.project ?? '',
        ...snap.sessions.map((s) => `${s.sessionId} ${s.projectName}${s.bot ? ' bot' : ''}`).sort(),
      ]
    }
    const later = async (cwd) => {
      answers = false
      sessions = [...sessions, { ...SAMPLE_RAW[1], sessionId: 'late', cwd }]
      return rows()
    }
    return { rows, later }
  }
  const shop = { project: '/work/shop', projectName: 'shop' }

  const renamed = await read({
    cwds: ['/tree/pay', '/work/shop'],
    workspaces: [['p1::a', '/tree/pay', 'Shop Front']],
    front: 'p1::a',
    known: { '/tree/pay': shop, '/work/shop': shop },
  })
  assert.deepEqual(await renamed.rows(), ['/work/shop', 's1 Shop Front', 's2 Shop Front'])
  await activeWorker.deactivate()

  const remote = await read({
    cwds: ['/work/shop'],
    workspaces: [['p1::a', '/work/shop', 'shop', { hostId: 'ssh:box' }]],
    front: 'p1::a',
    known: {},
  })
  assert.deepEqual(await remote.rows(), ['', 's1 shop'])
  await activeWorker.deactivate()

  const home = await read({
    cwds: ['/me/.orca/bots/helper'],
    workspaces: [['p0::a', '/me', 'home', { kind: 'folder' }]],
    front: 'p0::a',
    known: {
      '/me/.orca/bots/helper': { project: '/me/.orca/bots/helper', projectName: 'helper', bot: 'helper' },
    },
  })
  assert.deepEqual((await home.rows()).slice(1), ['s1 helper bot'])
  assert.deepEqual((await home.later('/me/code/new')).slice(1), ['late new', 's1 helper bot'])
  await activeWorker.deactivate()

  const tab = await read({
    cwds: ['/docs/notes'],
    workspaces: [],
    front: 'p0::a',
    known: {},
    raw: { orcaSessionId: 'chat-1', orcaTerminal: 'term_a' },
    agents: [
      {
        kind: 'chat',
        orcaSessionId: 'chat-1',
        workspace: 'helper',
        worktreeId: 'folder:helper',
        agent: 'claude',
      },
    ],
    bots: ['helper'],
  })
  assert.deepEqual((await tab.rows()).slice(1), ['s1 notes bot'], 'also when it has a terminal of its own')
})
