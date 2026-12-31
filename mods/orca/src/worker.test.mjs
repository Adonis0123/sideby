// ADR-0088: unit tests for the Orca worker (run via `orca plugin test mods/orca`).
import { readFileSync } from 'node:fs'
import { afterEach, assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import { frontOf, resourcesOf } from './front.mjs'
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
  let stuck = ''
  let mainOut = false
  let spareState = 'ok'
  const rebinds = []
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
      ...(stuck
        ? [
            {
              orcaSessionId: 'stuck-agy-4444',
              kind: 'chat',
              agent: 'antigravity',
              state: 'done',
              hostId: 'local',
              worktreeId: 'ws-1::/work/demo-repo',
              title: 'Stuck chat',
            },
          ]
        : []),
    ],
    rebindOrcaChat: async (id) => {
      rebinds.push(id)
      stuck = 'fixed'
      return { ok: true, data: { accountLabel: 'agy002' } }
    },
    readOrcaChats: async (ids, _signal, titles) => {
      queriedBatches.push(ids)
      queriedTitles.push(titles)
      return {
        schemaVersion: 1,
        bindings: ids.map((id) =>
          id === 'orca-chat-1'
            ? { found: true, state: 'bound', account: 'agy:main', accountLabel: 'agy:main', canTag: true }
            : id === 'stuck-agy-4444'
              ? stuck === 'main'
                ? {
                    found: true,
                    state: 'bound',
                    account: 'agy:main',
                    accountLabel: 'agy:main',
                    canTag: false,
                  }
                : stuck === 'fixed'
                  ? { found: true, state: 'bound', account: 'agy:002', accountLabel: 'agy002', canTag: false }
                  : {
                      found: true,
                      state: 'bound-missing',
                      account: 'agy:003',
                      missingReason: 'removed',
                      canTag: false,
                    }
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
            state: spareState,
            autoPicked: true,
          },
        ],
        autoTag,
        shimActive: true,
        orcaManagedConflict: false,
        chatAgySignedOut: mainOut,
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

  // ADR-0166: only a Chat whose Account is off or gone offers another one, and the panel never gets Orca's id.
  assert.equal(taggedRow.canRebind, undefined)
  stuck = 'gone'
  await activeWorker.request('sessions.refresh')
  const row = async () =>
    (await activeWorker.request('sessions.list')).sessions.find((s) => s.title === 'Stuck chat')
  const stuckRow = await row()
  assert.equal(stuckRow.canRebind, true)
  const moved = await activeWorker.request('orca.rebindChat', { sessionId: stuckRow.sessionId })
  assert.deepEqual(moved, { ok: true, accountLabel: 'agy002' })
  assert.deepEqual(rebinds, ['stuck-agy-4444'])
  assert.equal((await row()).canRebind, undefined)
  assert.equal((await activeWorker.request('orca.rebindChat', { sessionId: 'other' })).ok, false)

  // ADR-0166: Orca saw agy:main signed out, so its Chats offer another Account, but only where one can start.
  stuck = 'main'
  const offers = []
  for (const [out, state] of [
    [false, 'ok'],
    [true, 'ok'],
    [true, 'disabled'],
  ]) {
    mainOut = out
    spareState = state
    await activeWorker.request('sessions.refresh')
    offers.push((await row()).canRebind)
  }
  assert.deepEqual(offers, [undefined, true, undefined])
  mainOut = false
  spareState = 'ok'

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
    { kind: 'tab', handle: 'term_fake-1111', path: '/work/demo-repo' },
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
  let startDoes = () => ({ ok: true })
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
      return startDoes()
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
  // WHY: Orca goes on naming a workspace for a moment after it was removed; the start then fails for a reason that
  // reads as another one, and by then Orca says that none is in front.
  const failed = { ok: false, detail: 'Could not open the terminal.' }
  startDoes = () => failed
  assert.deepEqual(await activeWorker.request('start.open', { target: 'claude' }), failed)
  startDoes = () => {
    host.respond('workspace.readContext', null)
    return failed
  }
  assert.deepEqual(await activeWorker.request('start.open', { target: 'claude' }), {
    ok: false,
    reason: 'no-workspace',
    detail: 'Open a workspace in Orca first, then try again.',
    none: true,
  })
  host.respond('workspace.readContext', { workspaceId: 'ws-1', branch: 'main', displayName: 'demo-repo' })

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
  let shownAs = ''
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
      return closedTabs.has(target.handle)
        ? { ok: false, gone: true }
        : { ok: true, ...(shownAs ? { kind: shownAs } : {}) }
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
    { kind: 'tab', handle: 'term_live-1111', path: '/work/demo-repo' },
    { kind: 'workspace', path: '/work/truncated-wt' },
  ])

  // ADR-0116: a second press goes back to the tab the first one opened; once that tab is closed it starts again.
  const resume = () => activeWorker.request('history.resume', { key: rEnd.key })
  assert.deepEqual(await resume(), { ok: true, surface: 'terminal', hasTab: true })
  assert.deepEqual(await resume(), { ok: true, switched: true, kind: 'tab' })
  assert.deepEqual(opened.at(-1), { kind: 'tab', handle: 'term_resumed-1' })
  shownAs = 'workspace'
  assert.deepEqual(await resume(), { ok: true, switched: true, kind: 'workspace' }, 'what was really opened')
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
  let panelShown = true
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

  let live = []
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: live, error: null }),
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
      return panelShown
    },
    barSaysMs: 400,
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

  // WHY: Orca shows nothing of what a command answers when a status bar item ran it, so the item says it itself,
  // each item for its own time, and the other one goes on as usual.
  const bar = (id) => {
    const { text, tone } = host.callsOf('statusBar.update').findLast((u) => u.id === id)
    return [text, tone]
  }
  const hint = ['Open a workspace first', 'warning']
  const pause = (ms) => new Promise((r) => setTimeout(r, ms))
  const own = bar('chat-target')
  panelShown = 'no-workspace'
  assert.match(await activeWorker.command('sideby-sessions.open-panel'), /Open a workspace, then try again/)
  assert.deepEqual(bar('chat-target'), hint)
  live = [SAMPLE_RAW[0]]
  await activeWorker.request('sessions.refresh')
  const count = bar('current-session')
  assert.match(count[0], /1 session/, 'the item that says nothing is kept up to date')
  await pause(200)
  await activeWorker.command('sideby-sessions.next')
  assert.deepEqual(bar('current-session'), hint)
  await pause(300)
  assert.deepEqual([bar('chat-target'), bar('current-session')], [own, hint], 'each for its own time')
  await pause(200)
  assert.deepEqual(bar('current-session'), count, 'and its own words are back')
  assert.deepEqual(host.refusals, [])

  // WHY: two clicks in a row: what becomes of the first hint's request says nothing of the second hint.
  const seen = {}
  let failFirst
  let hints = 0
  host.respond('statusBar.update', (u) => {
    if (u.id === 'chat-target' && u.text === hint[0]) {
      hints++
      if (hints === 1) return new Promise((_, no) => (failFirst = no))
      if (hints === 3) throw hostError('unavailable')
    }
    seen[u.id] = u.text
    return { ok: true }
  })
  const clicks = [1, 2].map(() => activeWorker.command('sideby-sessions.open-panel'))
  await pause(20)
  failFirst(hostError('unavailable'))
  await Promise.all(clicks)
  await pause(0)
  const second = seen['chat-target']
  await pause(450)
  assert.deepEqual([second, seen['chat-target']], [hint[0], own[0]], 'the second hint has its own time')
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
  let listing = null
  let panelShown = true
  main.setWorkerDepsForTest({
    readSessions: async () =>
      listing ?? {
        sessions: raw.map((s) => ({
          ...s,
          ...(marked.some((m) => m.sessionId === s.sessionId) ? { unread: false } : {}),
        })),
        error: null,
      },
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
      return panelShown
    },
    markSeen: async (items) => void marked.push(...items),
    barSaysMs: 20,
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

  // WHY: on a page of Orca without a workspace the panel cannot open, and Orca shows nothing of what the command
  // answers. Whatever else it has to say, the item that was clicked says what to do, within the 256 characters Orca
  // takes for a tooltip, and then its own words again.
  during = async () => {}
  panelShown = 'no-workspace'
  const sentence =
    'Orca shows the sideby Sessions panel only beside a workspace. Open a workspace, then try again.'
  const outside = ' does not run in Orca. Switch to the app it runs in.'
  const item = () => host.callsOf('statusBar.update').findLast((u) => u.id === 'current-session')
  const clickNext = async ([sessions, error, old, kept = '']) => {
    listing = { sessions, error }
    await activeWorker.request('sessions.refresh')
    const said = await next()
    const { text, tooltip } = item()
    await new Promise((r) => setTimeout(r, 60))
    const whole = `${old} ${sentence}`
    const fits = whole.length > 256 ? tooltip.length > 250 && tooltip.isWellFormed() : tooltip === whole
    return [
      said === whole || said,
      text,
      (fits && tooltip.length <= 256 && tooltip.endsWith(`${kept} ${sentence}`)) || tooltip,
      item().text.startsWith('sideby · '),
      host.refusals.length,
    ]
  }
  const elsewhere = (title, i) => [
    [
      row(`away${i}`, {
        title,
        status: 'needs-you',
        reason: 'host-waits',
        orcaTerminal: undefined,
        cwd: '/x',
      }),
    ],
    null,
    `${title}${outside}`,
    outside,
  ]
  const more = { ...raw[1], lastReply: { text: 'More', at: at(0) }, orcaTurnAt: at(0) }
  const cases = [
    [[], main.noSidebyResult().error, main.noSidebyResult().error],
    ...[160, 161, 300].map((n) => [[], 'e'.repeat(n), 'e'.repeat(n)]),
    ...['t'.repeat(108), 't'.repeat(109), 't'.repeat(120), '🙂'.repeat(60)].map(elsewhere),
    [[raw[5]], null, 'Orca did not switch. Make sure Orca is open, then try again.'],
    [[more], null, 'New reply: bot-chat'],
  ]
  const got = []
  for (const c of cases) got.push(await clickNext(c))
  assert.deepEqual(
    got,
    cases.map(() => [true, 'Open a workspace first', true, true, 0]),
  )

  // WHY: without an Antigravity account the worker never writes the Chat item, which then shows what the manifest
  // gives it and can be clicked all the same. Orca has no call that puts the manifest's words back.
  const chatItem = () => host.callsOf('statusBar.update').filter((u) => u.id === 'chat-target')
  const unwritten = chatItem().length
  const answer = await activeWorker.command('sideby-sessions.open-panel')
  const hinted = chatItem().at(-1)
  await new Promise((r) => setTimeout(r, 60))
  const {
    id: _,
    command,
    ...own
  } = JSON.parse(
    readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'),
  ).contributes.statusBarItems.find((i) => i.id === 'chat-target')
  assert.deepEqual(
    [unwritten, answer, hinted?.text, hinted?.tooltip, chatItem().at(-1), host.refusals.length],
    [0, sentence, 'Open a workspace first', sentence, { id: 'chat-target', ...own, visible: true }, 0],
  )
  assert.equal(command, 'sideby-sessions.open-panel')

  // WHY: Orca may fail any one update. Words that could not be put back are put back by the next list, and a hint
  // whose time is over does not come back when its own request fails late.
  const shows = {}
  const plan = { ownFails: 0, hintFailsIn: 0 }
  host.respond('statusBar.update', (u) => {
    if (u.text === own.text && plan.ownFails-- > 0) throw hostError('unavailable')
    if (u.text === 'Open a workspace first' && plan.hintFailsIn) {
      const ms = plan.hintFailsIn
      plan.hintFailsIn = 0
      return new Promise((_, no) => setTimeout(() => no(hostError('unavailable')), ms))
    }
    shows[u.id] = u.text
    return { ok: true }
  })
  const later = (ms) => new Promise((r) => setTimeout(r, ms))
  plan.ownFails = 1
  await activeWorker.command('sideby-sessions.open-panel')
  await later(60)
  const stuck = shows['chat-target']
  await activeWorker.request('sessions.refresh')
  listing = { sessions: [], error: null }
  await activeWorker.request('sessions.refresh')
  plan.hintFailsIn = 60
  await next()
  await later(60)
  assert.deepEqual(
    [stuck, shows['chat-target'], shows['current-session']],
    ['Open a workspace first', own.text, 'sideby · 0 sessions'],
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
  let refusal = ''
  let screen = { source: 'screen', tail: [] }
  let whileAsking = () => {}
  let whileReading = () => {}
  let whileTyping = () => {}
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
    readTabs: async () => snap,
    readScreen: async () => {
      whileReading()
      return screen
    },
    addSkill: async (p) => {
      done.push(`ask ${p.family} ${p.name}`)
      whileAsking()
      return { ok: true, data: hold }
    },
    skillTyped: async ({ typed }) => void done.push(`typed ${typed}`),
    platform: 'darwin',
    pollIntervalMs: 0,
  })
  const terminals = [{ id: 'term_a' }, { id: 'term_b' }]
  const host = mockHost({
    results: {
      'workspace.readContext': { workspaceId: 'ws-1', branch: 'main', displayName: 'app', terminals },
      'agents.list': { agents: [] },
      'terminal.focus': ({ terminalId }) => {
        done.push(`focus ${terminalId}`)
        return { focused: true }
      },
      'terminal.sendText': ({ terminalId, text, enter }) => {
        done.push(`type ${terminalId} ${text}${enter ? '!' : ''}`)
        whileTyping()
        if (refusal) throw hostError(refusal, 'injected')
        return { accepted: true }
      },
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
  for (const code of ['action_failed', 'unavailable', 'timeout']) {
    refusal = code
    assert.deepEqual(await click(), ['no-answer', ...tried], 'it may be there, so no second try')
  }
  refusal = 'capability_denied'
  assert.deepEqual(await click(), ['paste', ...tried])
  // WHY: Orca can take seconds to answer the keys; the keyboard stays with the terminal the user went to meanwhile.
  whileTyping = () => {
    snap = inFront(orcaTab({ terminal: 'term_b' }))
  }
  for (const [code, say, typed] of [
    ['', null, true],
    ['capability_denied', 'paste', false],
    ['timeout', 'no-answer', false],
  ]) {
    refusal = code
    snap = inFront(orcaTab())
    assert.deepEqual(
      await click(),
      [say, 'ask claude deploy', 'type term_a /deploy ', `typed ${typed}`, 'focus term_b', 'copy /deploy '],
      `the user left while Orca answered: ${code || 'accepted'}`,
    )
  }
  whileTyping = () => {}
  snap = inFront(orcaTab())
  refusal = ''
  screen = null
  assert.deepEqual(await click(), ['paste', 'focus term_a', 'copy /deploy '], 'no screen, no keys')
  whileReading = () => {
    snap = inFront(orcaTab({ terminal: 'term_b' }))
  }
  assert.deepEqual(
    await click(),
    ['paste', 'focus term_b', 'copy /deploy '],
    'the keyboard is not taken back',
  )
  whileReading = () => {}
  snap = inFront(orcaTab())
  screen = { source: 'screen', tail: [] }
  hold = { reason: 'screen-unreadable' }
  assert.deepEqual(await click(), ['screen-unreadable', 'ask claude deploy', 'focus term_a', 'copy /deploy '])

  // WHY: between the look and the keys the user may go on; a terminal nobody looks at any more gets none.
  hold = { text: '/deploy ' }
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
  // ADR-0162: typing gives the keyboard back to the terminal, so the second press comes with `again`.
  const twice = async (then = () => {}) => {
    done.length = 0
    const one = ask('skills.use', { name: 'deploy', stay: 'a' })
    await new Promise((free) => setTimeout(free, 5))
    then()
    const two = ask('skills.use', { name: 'deploy', stay: 'b', again: true })
    const three = ask('skills.use', { name: 'deploy', stay: 'c', again: true })
    return [
      (await one).say,
      (await two).say,
      (await three).say,
      ...done.filter((d) => /^(type |copy)/.test(d)),
    ]
  }
  const once = [null, null, null, 'type term_a /deploy ', 'copy /deploy ']
  assert.deepEqual(await twice(), once, 'one double click is one call')
  assert.deepEqual(
    await twice(() => {
      snap = inFront(orcaTab({ viewMode: 'chat' }))
    }),
    [null, 'chat', 'chat', 'type term_a /deploy ', 'copy /deploy ', 'copy /deploy ', 'copy /deploy '],
    'a Chat that came to the front since gets its own',
  )
  assert.deepEqual(
    await twice(() => {
      snap = inFront(orcaTab())
    }),
    ['chat', null, null, 'copy /deploy ', 'type term_a /deploy ', 'copy /deploy '],
    'nobody left a Chat but the user, so the first press in the terminal is a new click',
  )
  snap = inFront(orcaTab())
  done.length = 0
  const forms = [{}, { again: true }].map((more) =>
    ask('skills.copy', { name: 'deploy', family: 'codex', ...more }),
  )
  assert.deepEqual(
    [...(await Promise.all(forms)).map((got) => got.say), ...done],
    ['copied', 'copied', 'copy $deploy', 'focus term_a'],
  )
  await ask('skills.use', { name: 'ship' })
  assert.deepEqual(await click({ name: 'deploy', again: true }), ['no-answer'], 'the click before never came')

  assert.deepEqual(
    await click({ name: 'deploy', family: 'codex' }, 'skills.copy'),
    ['copied', 'copy $deploy', 'focus term_a'],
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
  await only(chat, ['chat', 'copy  $deploy '])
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
  assert.deepEqual(
    host.refusals.filter((r) => r.message !== 'injected'),
    [],
    'the manifest names every access the clicks need',
  )
})

test('skills clicked in a Chat stay picked, toggle on a second click, end with a space, and carry Claude manual paths (ADR-0162, ADR-0168)', async () => {
  let clip = 'nothing yet'
  const writes = []
  let works = true
  let pauseCopy = null
  let pauseTabs = null
  let pauseList = null
  let tabsGone = false
  let screenText = null
  let omitShip = false
  let currentWs = 'ws-1'
  let tab
  const chat = (agent, sessionId, id = `tab_${sessionId}`, extra = {}) => {
    tab = { type: 'agent-session', id, agent, isActive: true, sessionId, ...extra }
  }
  chat('claude', 's1')
  const call = (sign, name, more = {}) => ({ state: 'listed', invocation: `${sign}${name}`, ...more })
  const both = (name) => ({ name, families: { claude: call('/', name), codex: call('$', name) } })
  const manual = (name) => ({
    name,
    manual: true,
    manualBy: 'own',
    origins: [`~/.agents/skills/${name}`],
    families: { claude: call('/', name, { manual: true, hides: true }), codex: call('$', name) },
  })
  const skills = [
    both('draft'),
    both('plan'),
    both('deploy'),
    both('ship'),
    manual('first-m'),
    manual('second-m'),
    manual('third-m'),
    {
      name: 'visible-shared',
      manualBy: 'user',
      origins: ['~/.claude/skills/visible-shared'],
      families: {
        claude: call('/', 'visible-shared', { hides: false }),
        codex: call('$', 'visible-shared', { hides: false }),
      },
    },
    { name: 'sql', families: { codex: call('$', 'sql') } },
    { name: 'draft-grok', families: { claude: call('/', 'draft-grok'), grok: call('/', 'draft-grok') } },
  ]
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaChats: async () => null,
    readOrcaCliAgents: async () => [],
    platform: 'darwin',
    copyText: async (t) => {
      if (pauseCopy) await pauseCopy
      if (works) {
        clip = t
        writes.push(t)
      }
      return works
    },
    readScreen: async () => screenText,
    addSkill: async ({ name }) => ({ ok: true, data: { text: `/${name} ` } }),
    skillTyped: async () => ({ ok: true }),
    skillUsage: async () => ({ ok: true, data: { calls: {} } }),
    listSkills: async () => {
      if (pauseList) await pauseList
      return {
        ok: true,
        data: { skills: omitShip ? skills.filter((s) => s.name !== 'ship') : skills },
      }
    },
    readTabs: async () => {
      if (pauseTabs) await pauseTabs
      return tabsGone ? null : inFront(tab)
    },
    pollIntervalMs: 0,
  })
  const terminals = [{ id: 'term_a' }]
  const host = mockHost({
    results: {
      'workspace.readContext': () => ({
        workspaceId: currentWs,
        branch: 'main',
        displayName: 'app',
        terminals,
      }),
      'workspace.list': () => ({
        workspaces: [
          { id: 'ws-1', hostId: 'local', path: '/work/a' },
          { id: 'ws-2', hostId: 'local', path: '/work/b' },
        ],
      }),
      'agents.list': { agents: [] },
      'terminal.focus': { focused: true },
    },
  })
  activeWorker = await mountWorker(main, { host })
  const click = async (name, stay = 'one', more = {}) => {
    const { say, taken } = await ask('skills.use', { name, stay, ...more })
    return [say, clip, ...taken]
  }
  const three = await Promise.all(['ship', 'draft', 'deploy'].map((name) => click(name)))
  assert.equal(clip, '/ship /draft /deploy ', 'one text in click order, with a trailing space')
  assert.deepEqual(three[2], ['chat', clip, 'ship', 'draft', 'deploy'])
  assert.deepEqual(
    await click('draft'),
    ['removed', '/ship /deploy ', 'ship', 'deploy'],
    'a second click removes that skill and renumbers the rest',
  )
  assert.deepEqual((await ask('skills.front', { stay: 'one' })).taken, ['ship', 'deploy'])
  assert.deepEqual((await ask('skills.front', { stay: 'two' })).taken, [])

  clip = 'other copy'
  const recopied = await ask('skills.recopy', { stay: 'one' })
  assert.deepEqual([recopied.say, clip, recopied.taken], ['chat', '/ship /deploy ', ['ship', 'deploy']])

  await click('ship')
  const countBeforeEmpty = writes.length
  assert.deepEqual(
    await click('deploy'),
    ['removed', '/deploy ', ...[]],
    'last unpick does not write empty string',
  )
  assert.equal(writes.length, countBeforeEmpty)

  await click('first-m', 'm')
  await click('second-m', 'm')
  await click('third-m', 'm')
  assert.equal(
    clip,
    '/first-m /second-m (~/.agents/skills/second-m/SKILL.md) /third-m (~/.agents/skills/third-m/SKILL.md) ',
    '2..N hidden Claude skills carry their SKILL.md path',
  )
  await click('first-m', 'm')
  assert.equal(
    clip,
    '/second-m /third-m (~/.agents/skills/third-m/SKILL.md) ',
    'when #1 is removed, the new #1 becomes a bare leading call',
  )
  await ask('skills.clear')
  await click('draft', 'm')
  await click('visible-shared', 'm')
  assert.equal(
    clip,
    '/draft /visible-shared ',
    'explicit claude.hides === false never adds a SKILL.md path even when manualBy is set',
  )

  await ask('skills.clear')
  assert.deepEqual((await ask('skills.front', { stay: 'm' })).taken, [])

  assert.deepEqual(await click('draft', 'two'), ['chat', '/draft ', 'draft'])
  assert.deepEqual(
    await click('draft', 'two', { again: true }),
    ['chat', '/draft ', 'draft'],
    'same-Chat again:true bounce deduplicates instead of toggling off',
  )
  works = false
  assert.deepEqual(await click('ship', 'two'), ['not-copied', '/draft ', 'draft'], 'what failed is not taken')
  works = true
  assert.deepEqual(await click('deploy', 'two'), ['chat', '/draft /deploy ', 'draft', 'deploy'])

  const realUuid = '00000000-0000-4000-8000-000000000001'
  const realPane = `structured-agent-session-${realUuid}:11e594f4-8195-4c10-a301-5d0bf0447a22`
  chat('claude', realUuid, 'slot-1')
  await click('draft', 'two')
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: realPane,
    sessionId: 'native-7',
    state: 'working',
    receivedAt: 1,
  })
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: realPane,
    sessionId: 'native-7',
    state: 'done',
    receivedAt: 2,
  })
  assert.deepEqual(
    await click('ship', 'two'),
    ['chat', '/ship ', 'ship'],
    'structured-agent-session-<id>:<leaf> clears prior set despite provider sessionId mismatch',
  )
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: realPane,
    state: 'working',
    receivedAt: 3,
  })
  assert.deepEqual(
    (await ask('skills.front', { stay: 'two' })).taken,
    [],
    'structured-agent-session-<id>:<leaf> without sessionId also clears',
  )

  chat('claude', 's_cold', 'tab_cold', { chatStatus: { state: 'working', updatedAt: 10 } })
  await click('draft', 'two')
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'structured-agent-session-s_cold:leaf-1',
    sessionId: 'native-cold',
    state: 'working',
    receivedAt: 11,
  })
  assert.deepEqual(
    (await ask('skills.front', { stay: 'two' })).taken,
    ['draft'],
    'cold-cache working tab keeps pick across repeat working event',
  )
  chat('claude', 's_cold', 'tab_cold', { chatStatus: { state: 'done', updatedAt: 12 } })
  assert.deepEqual((await ask('skills.front', { stay: 'two' })).taken, ['draft'])
  chat('claude', 's_cold', 'tab_cold', { chatStatus: { state: 'working', updatedAt: 13 } })
  assert.deepEqual(
    (await ask('skills.front', { stay: 'two' })).taken,
    [],
    'newer main-agent chatStatus polls reconcile done -> working despite cached state',
  )
  await click('draft', 'two')
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'structured-agent-session-s_cold:leaf-1',
    state: 'working',
    mainAgent: { state: 'done', stateStartedAt: 14 },
    receivedAt: 14,
  })
  await click('ship', 'two')
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'structured-agent-session-s_cold:leaf-1',
    state: 'working',
    mainAgent: { state: 'working', stateStartedAt: 15 },
    receivedAt: 15,
  })
  assert.deepEqual(
    (await ask('skills.front', { stay: 'two' })).taken,
    [],
    'child-only activity does not block clearing on the next main turn',
  )

  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'structured-agent-session-s1:leaf-1',
    state: 'done',
    receivedAt: 19,
  })
  chat('claude', 's1')
  await click('draft', 'two')
  let releaseCopy
  pauseCopy = new Promise((r) => {
    releaseCopy = r
  })
  const pendingRecopy = ask('skills.recopy', { stay: 'two' })
  await new Promise((r) => setTimeout(r, 5))
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'structured-agent-session-s1:leaf-1',
    state: 'working',
    receivedAt: 20,
  })
  releaseCopy()
  pauseCopy = null
  await pendingRecopy
  assert.deepEqual(
    (await ask('skills.front', { stay: 'two' })).taken,
    [],
    'late recopy write does not undo turn clear',
  )
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'structured-agent-session-s1:leaf-1',
    state: 'done',
    receivedAt: 21,
  })
  pauseCopy = new Promise((r) => {
    releaseCopy = r
  })
  const pendingFirst = click('draft', 'two')
  const queuedSecond = click('ship', 'two')
  await new Promise((r) => setTimeout(r, 5))
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'structured-agent-session-s1:leaf-1',
    state: 'working',
    receivedAt: 22,
  })
  releaseCopy()
  pauseCopy = null
  assert.deepEqual((await pendingFirst).slice(2), [])
  assert.deepEqual((await queuedSecond).slice(2), [], 'queued second click before turn start is also dropped')
  assert.deepEqual(
    (await ask('skills.front', { stay: 'two' })).taken,
    [],
    'clicks queued before turn start are dropped',
  )
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'structured-agent-session-s1:leaf-1',
    state: 'done',
    receivedAt: 23,
  })
  let releaseTabs
  pauseTabs = new Promise((r) => {
    releaseTabs = r
  })
  const pendingTabRead = click('draft', 'two')
  await new Promise((r) => setTimeout(r, 5))
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'structured-agent-session-s1:leaf-1',
    state: 'working',
    receivedAt: 24,
  })
  releaseTabs()
  pauseTabs = null
  assert.deepEqual(
    (await pendingTabRead).slice(2),
    [],
    'click spanning initial tab read across turn start is dropped',
  )
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'structured-agent-session-s1:leaf-1',
    state: 'done',
    receivedAt: 25,
  })

  chat('claude', 's1')
  pauseCopy = new Promise((r) => {
    releaseCopy = r
  })
  const firstInA = click('draft', 'two')
  await new Promise((r) => setTimeout(r, 5))
  chat('claude', 's2')
  assert.deepEqual((await ask('skills.front', { stay: 'two' })).taken, [])
  releaseCopy()
  pauseCopy = null
  assert.deepEqual(
    (await firstInA).slice(2),
    [],
    'confirmed switch during first write suppresses reply selection',
  )
  chat('claude', 's1')
  assert.deepEqual(await click('ship', 'two'), ['chat', '/ship ', 'ship'])
  chat('claude', 's2')
  await ask('skills.list')
  chat('claude', 's1')
  assert.deepEqual(
    (await ask('skills.front', { stay: 'two' })).taken,
    [],
    'confirmed switch seen via skills.list also clears prior set',
  )

  chat('claude', 's1')
  await click('draft', 'two')
  pauseTabs = new Promise((r) => {
    releaseTabs = r
  })
  const heldRecopy = ask('skills.recopy', { stay: 'two' })
  await new Promise((r) => setTimeout(r, 5))
  const cleared = ask('skills.clear')
  pauseTabs = null
  const pickedAfterClear = click('ship', 'two')
  releaseTabs()
  await Promise.all([heldRecopy, cleared])
  assert.deepEqual((await pickedAfterClear).slice(2), ['ship'], 'first pick after Clear is preserved')
  assert.deepEqual(await click('deploy', 'two'), ['chat', '/ship /deploy ', 'ship', 'deploy'])
  await ask('skills.clear')

  let releaseList
  currentWs = 'ws-2'
  chat('claude', 's_ws2_a', 'tab_ws2_a')
  await ask('skills.list', { again: true })
  pauseTabs = new Promise((r) => {
    releaseTabs = r
  })
  const slowListFromA = ask('skills.list', { again: true })
  await new Promise((r) => setTimeout(r, 5))
  pauseList = new Promise((r) => {
    releaseList = r
  })
  pauseTabs = null
  chat('claude', 's_ws2_b', 'tab_ws2_b')
  assert.deepEqual((await click('ship', 'two')).slice(2), ['ship'])
  releaseTabs()
  await new Promise((r) => setTimeout(r, 5))
  releaseList()
  pauseList = null
  await slowListFromA
  assert.deepEqual(
    await click('deploy', 'two'),
    ['chat', '/ship /deploy ', 'ship', 'deploy'],
    'late list response from earlier Chat does not clear newer Chat selection',
  )
  currentWs = 'ws-1'
  await ask('skills.clear')

  chat('claude', 's_cold_first', 'tab_cold_first', {
    chatStatus: { state: 'working', mainAgent: { state: 'working', stateStartedAt: 1 }, updatedAt: 10 },
  })
  pauseCopy = new Promise((r) => {
    releaseCopy = r
  })
  const coldFirstPick = click('draft', 'two')
  await new Promise((r) => setTimeout(r, 5))
  await activeWorker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'structured-agent-session-s_cold_first:leaf-9',
    state: 'working',
    mainAgent: { state: 'working', stateStartedAt: 1 },
    receivedAt: 11,
  })
  releaseCopy()
  pauseCopy = null
  assert.deepEqual((await coldFirstPick).slice(2), ['draft'], 'already-running cold turn retains first pick')
  assert.deepEqual(await click('ship', 'two'), ['chat', '/draft /ship ', 'draft', 'ship'])

  chat('claude', 's_snap_turn', 'tab_snap_turn', { chatStatus: { state: 'done', updatedAt: 1 } })
  await click('draft', 'two')
  chat('claude', 's_snap_turn', 'tab_snap_turn', { chatStatus: { state: 'working', updatedAt: 2 } })
  assert.deepEqual(
    await click('ship', 'two'),
    ['chat', '/ship ', 'ship'],
    'click discovering snapshot transition drops pre-turn pick while keeping new pick',
  )
  assert.deepEqual(await click('deploy', 'two'), ['chat', '/ship /deploy ', 'ship', 'deploy'])
  await ask('skills.clear')

  chat('claude', 's1')
  await click('draft', 'two')
  tabsGone = true
  assert.equal((await ask('skills.front', { stay: 'two' })).cutOff, true)
  tabsGone = false
  assert.deepEqual(
    (await ask('skills.front', { stay: 'two' })).taken,
    ['draft'],
    'missing snapshot keeps set',
  )
  chat('claude', 's2')
  assert.deepEqual((await ask('skills.front', { stay: 'two' })).taken, [])
  chat('claude', 's1')
  assert.deepEqual(
    (await ask('skills.front', { stay: 'two' })).taken,
    [],
    'returning to Chat A does not revive old set',
  )
  assert.deepEqual(await click('ship', 'two'), ['chat', '/ship ', 'ship'])
  tab = {
    type: 'terminal',
    id: 't_term',
    terminal: 'term_a',
    isActive: true,
    viewMode: 'terminal',
    parentLayout: {},
    agentStatus: { agentType: 'claude', state: 'waiting' },
  }
  assert.deepEqual((await ask('skills.front', { stay: 'two' })).taken, [])
  chat('claude', 's1')
  assert.deepEqual(
    (await ask('skills.front', { stay: 'two' })).taken,
    [],
    'visiting terminal also discards old Chat set',
  )

  const originKey = (await ask('skills.front', { stay: 'two' })).chatKey
  const callsBeforeFallback = host.calls.length
  screenText = '❯ '
  tab = {
    type: 'terminal',
    id: 't_term',
    terminal: 'term_a',
    isActive: true,
    viewMode: 'terminal',
    parentLayout: {},
    agentStatus: { agentType: 'claude', state: 'idle' },
  }
  const termFallback = await ask('skills.use', {
    name: 'draft',
    stay: 'two',
    copyOnly: true,
    originChat: originKey,
    originFamily: 'claude',
  })
  screenText = null
  assert.deepEqual([termFallback.say, termFallback.taken, clip], ['paste', [], '/draft '])
  assert.equal(
    host.calls
      .slice(callsBeforeFallback)
      .some((c) => c.method === 'terminal.sendText' || c.method === 'terminal.focus'),
    false,
    'rejected Chat insertion never types into or focuses a terminal',
  )
  chat('claude', 's2')
  const chatBFallback = await ask('skills.use', {
    name: 'draft',
    stay: 'two',
    copyOnly: true,
    originChat: originKey,
    originFamily: 'claude',
  })
  assert.deepEqual([chatBFallback.say, chatBFallback.taken], ['paste', []])
  assert.deepEqual((await ask('skills.front', { stay: 'two' })).taken, [], 'does not merge into another Chat')

  // ADR-0168: an unsent `+ New Chat` gets its sessionId once its first message is sent, ending that set.
  chat('claude', undefined, 'tab_new')
  await click('draft', 'two')
  assert.deepEqual((await ask('skills.front', { stay: 'two' })).taken, ['draft'])
  chat('claude', 's_new', 'tab_new')
  assert.deepEqual((await ask('skills.front', { stay: 'two' })).taken, [])

  chat('codex', 's2')
  assert.deepEqual((await ask('skills.front', { stay: 'two' })).taken, [], 'another Chat')
  assert.deepEqual(await click('ship', 'two'), ['chat', ' $ship ', 'ship'], 'a space keeps it apart in Codex')
  assert.deepEqual(await click('draft', 'two'), ['chat', ' $ship $draft ', 'ship', 'draft'])
  const codexDirect = await ask('skills.use', { name: 'deploy', stay: 'two', inserted: true })
  await new Promise((done) => setTimeout(done, 5))
  assert.deepEqual(
    [codexDirect.say, codexDirect.taken, clip],
    [null, [], ' $deploy '],
    'Codex Chat mirror keeps spaces',
  )
  chat('claude', 's1')
  assert.deepEqual(await click('draft', 'two'), ['chat', '/draft ', 'draft'])
  assert.deepEqual(await click('sql', 'two'), ['no-skill', '$sql'], 'not an AI that has it: copied alone')
  assert.deepEqual(await click('draft', 'two'), ['chat', '/draft ', 'draft'])
  works = false
  const directFailCopy = await ask('skills.use', { name: 'ship', stay: 'two', inserted: true })
  await new Promise((done) => setTimeout(done, 5))
  assert.deepEqual([directFailCopy.say, directFailCopy.taken], [null, []])
  assert.deepEqual(
    (await ask('skills.front', { stay: 'two' })).taken,
    [],
    'inserted:true clears prior set even if clipboard mirror fails',
  )
  works = true
  await click('draft', 'two')
  omitShip = true
  await ask('skills.list', { again: true })
  await ask('skills.use', { name: 'ship', stay: 'two', inserted: true, mirror: false })
  omitShip = false
  await ask('skills.list', { again: true })
  assert.deepEqual(
    await click('plan', 'two'),
    ['chat', '/plan ', 'plan'],
    'inserted:true clears prior set even when inserted skill is no longer listed',
  )
  await ask('skills.use', { name: 'draft', stay: 'two', inserted: true, originFamily: 'codex' })
  await new Promise((done) => setTimeout(done, 5))
  assert.equal(clip, ' $draft ', 'inserted:true formats mirror for originFamily even after front moved')
  clip = '$kept'
  await click('draft', 'two')
  clip = '$kept'
  await ask('skills.use', { name: 'ship', stay: 'two', inserted: true, mirror: false })
  await new Promise((done) => setTimeout(done, 5))
  assert.equal(clip, '$kept', 'mirror:false skips stale clipboard mirror')
  assert.deepEqual((await ask('skills.front', { stay: 'two' })).taken, [])
  await click('draft', 'two')
  const direct = await ask('skills.use', { name: 'ship', stay: 'two', inserted: true })
  await new Promise((done) => setTimeout(done, 5))
  assert.deepEqual(
    [direct.say, direct.taken, clip],
    [null, [], '/ship '],
    'chat.insertInput mirrors single copy and clears set',
  )
  await click('draft', 'two')
  await ask('skills.copy', { name: 'ship', family: 'codex' })
  assert.deepEqual((await ask('skills.front', { stay: 'two' })).taken, [], 'no longer on the clipboard')
  assert.deepEqual(await click('deploy', null), ['chat', '/deploy '], 'an older panel gets one at a time')

  chat('grok', 's3')
  assert.deepEqual(
    await click('draft-grok', 'two'),
    ['chat', '/draft-grok ', 'draft-grok'],
    'trailing space everywhere in Chats',
  )
  tab = orcaTab()
  assert.deepEqual(await click('draft', 'two'), ['paste', '/draft '], 'a terminal takes one at a time')
})

test('what is taken is what the clipboard holds, whatever comes between the clicks (ADR-0162)', async () => {
  let clip = ''
  let held = null
  let works = true
  let names = ['draft', 'ship', 'plan']
  let reads = Number.POSITIVE_INFINITY
  let tab = { type: 'agent-session', id: 'chat_a', agent: 'claude' }
  const call = (sign, name) => ({ state: 'listed', invocation: `${sign}${name}` })
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaChats: async () => null,
    readOrcaCliAgents: async () => [],
    platform: 'darwin',
    copyText: async (t) => {
      if (t.startsWith('$')) await held
      if (works) clip = t
      return works
    },
    skillUsage: async () => ({ ok: true, data: { calls: {} } }),
    listSkills: async () =>
      reads-- > 0
        ? {
            ok: true,
            data: {
              skills: names.map((name) => ({
                name,
                families: { claude: call('/', name), codex: call('$', name) },
              })),
            },
          }
        : { ok: false },
    readTabs: async () => inFront(tab),
    pollIntervalMs: 0,
  })
  const context = { workspaceId: 'ws-1', branch: 'main', displayName: 'app', terminals: [] }
  const host = mockHost({ results: { 'workspace.readContext': context, 'agents.list': { agents: [] } } })
  const start = async () => {
    activeWorker = await mountWorker(main, { host })
  }
  const use = (name, stay) => ask('skills.use', { name, stay })

  await start()
  reads = 1
  const cold = await use('draft', 'a')
  assert.deepEqual([cold.say, clip, cold.taken], ['chat', '/draft ', ['draft']], 'one look for one click')
  const unread = await use('ship', 'a')
  assert.deepEqual([unread.say, clip, unread.taken], ['not-copied', '/draft ', ['draft']])
  reads = Number.POSITIVE_INFINITY
  await ask('skills.list')
  names = ['ship', 'plan']
  await ask('skills.list')
  const kept = await use('ship', 'a')
  assert.deepEqual([clip, kept.taken], ['/draft /ship ', ['draft', 'ship']], 'as many as the rows count')

  works = false
  const failed = await use('plan', 'a')
  assert.deepEqual([failed.say, clip, failed.taken], ['not-copied', '/draft /ship ', ['draft', 'ship']])
  works = true

  names = ['draft', 'ship', 'plan']
  await ask('skills.list')
  await use('ship', 'b')
  let release
  held = new Promise((done) => {
    release = done
  })
  const other = ask('skills.copy', { name: 'plan', family: 'codex', stay: 'b' })
  await new Promise((done) => setTimeout(done, 5))
  const next = use('draft', 'b')
  await new Promise((done) => setTimeout(done, 5))
  release()
  await other
  assert.deepEqual([(await next).taken, clip], [['draft'], '/draft '], 'the other form ended the set')

  tab = { type: 'agent-session', id: 'chat_b', agent: 'claude' }
  assert.deepEqual((await ask('skills.front', { stay: 'b' })).taken, [], 'a Chat that names no session')
  assert.deepEqual([(await use('ship', 'b')).taken, clip], [['ship'], '/ship '])
})

test('clicks in a Chat count in the order they were made, and a set holds one way to write a call (ADR-0162)', async () => {
  let clip = ''
  const copied = []
  let write = Promise.resolve()
  let look = null
  let tab = { type: 'agent-session', id: 'chat_a', agent: 'claude' }
  const call = (sign, name) => ({ state: 'listed', invocation: `${sign}${name}` })
  const both = (name) => ({ name, families: { claude: call('/', name), codex: call('$', name) } })
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaChats: async () => null,
    readOrcaCliAgents: async () => [],
    platform: 'darwin',
    copyText: async (t) => {
      await write
      clip = t
      copied.push(t)
      return true
    },
    skillUsage: async () => ({ ok: true, data: { calls: {} } }),
    listSkills: async () => ({
      ok: true,
      data: {
        skills: [
          ...['draft', 'plan', 'deploy'].map(both),
          { name: 'sql', families: { codex: call('$', 'sql') } },
        ],
      },
    }),
    readTabs: async () => {
      const mine = look
      look = null
      await mine
      return inFront(tab)
    },
    pollIntervalMs: 0,
  })
  const context = { workspaceId: 'ws-1', branch: 'main', displayName: 'app', terminals: [] }
  const host = mockHost({ results: { 'workspace.readContext': context, 'agents.list': { agents: [] } } })
  activeWorker = await mountWorker(main, { host })
  const use = (name, stay) => ask('skills.use', { name, stay })
  const tick = () => new Promise((done) => setTimeout(done, 5))

  await use('draft', 'a')
  let go
  look = new Promise((done) => {
    go = done
  })
  const other = ask('skills.copy', { name: 'plan', family: 'codex', stay: 'a' })
  await tick()
  const third = use('deploy', 'a')
  await tick()
  go()
  assert.equal((await other).say, 'copied')
  assert.deepEqual([(await third).taken, copied], [['deploy'], ['/draft ', '$plan', '/deploy ']])

  let done = false
  write = new Promise((free) => {
    go = free
  })
  const slow = use('draft', 'a').then((got) => {
    done = true
    return got
  })
  await tick()
  assert.equal(done, false, 'no word before the clipboard has it')
  assert.deepEqual((await ask('skills.front', { stay: 'a' })).taken, ['deploy'], 'and no number')
  go()
  assert.deepEqual((await slow).taken, ['deploy', 'draft'])

  // ADR-0162: the copy is still going when the user has been to the Chat and clicks the same row once more.
  const hold = () => {
    write = new Promise((free) => {
      go = free
    })
  }
  const again = (name, stay) => ask('skills.use', { name, stay, again: true })
  hold()
  const quick = [use('draft', 'c'), use('deploy', 'c'), again('deploy', 'd'), use('plan', 'd')]
  await tick()
  go()
  await Promise.all(quick)
  assert.equal(clip, '/deploy /plan ', 'the click after leaving starts the new set')
  hold()
  const first = use('plan', 'e')
  await tick()
  tab = { type: 'agent-session', id: 'chat_x', agent: 'codex' }
  const second = again('plan', 'f')
  await tick()
  go()
  await Promise.all([first, second])
  assert.equal(clip, ' $plan ', 'as the Chat now in front writes it')

  tab = { type: 'agent-session', id: 'chat_b' }
  const alone = await use('draft', 'b')
  assert.deepEqual([alone.say, alone.taken, clip], ['chat', [], '/draft '], 'an AI nobody names')
  await use('sql', 'b')
  assert.equal(clip, '$sql', 'never two ways in one text')
})

test('Orca is found in both of its plugin runtimes (ADR-0139)', () => {
  const env = { ORCA_APP_RESOURCES_PATH: '/Orca/Resources' }
  assert.equal(resourcesOf({ resourcesPath: '/Electron/Resources', env: {} }), '/Electron/Resources')
  assert.equal(resourcesOf({ resourcesPath: undefined, env }), '/Orca/Resources')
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
  let tab = orcaTab({ agentStatus: { agentType: 'codex', state: 'done' } })
  const tabs = () => ({
    ...inFront(tab),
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
    readScreen: async () => {
      await held
      return null
    },
    platform: 'darwin',
    copyText: async (t) => copied.push(t) > 0,
    skillUsage: async () => ({ ok: true, data: { calls: {} } }),
    listSkills: async ({ cwd }) => (fails ? { ok: false } : { ok: true, data: { skills: skillsIn(cwd) } }),
    readTabs: async () => tabs(),
    pollIntervalMs: 0,
  })
  const context = { branch: 'main', displayName: 'app', terminals: [{ id: 'term_a' }] }
  const host = mockHost({
    results: {
      'terminal.focus': { focused: true },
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

  tab = { type: 'agent-session', id: 'chat', agent: 'codex', isActive: true, sessionId: 's1' }
  folder = 'b'
  assert.equal((await ask('skills.use', { name: 'mine' })).say, 'not-copied')
  assert.equal((await ask('skills.use', { name: 'both' })).say, 'chat')
  assert.deepEqual(copied, ['$mine-a', ' $both-b '])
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
    readTabs: async () => ({ worktree: `repo::${folder}`, tabs: [] }),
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
      'workspace.list': {
        workspaces: [
          { id: 'ws-1', kind: 'worktree', name: 'app', path: '/repo/one', branch: 'main', hostId: 'local' },
        ],
        truncated: false,
      },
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
  let shownPanels = 0
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [SAMPLE_RAW[0]], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    copyText: async (text) => {
      copiedTexts.push(text)
      return true
    },
    openInOrca: async () => ({ ok: true }),
    openPanel: async () => ++shownPanels > 0,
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
  assert.equal(front.cutOff, true, 'Orca does not say the tabs of a workspace in WSL')
  assert.deepEqual(main.parsePaneKey('structured-agent-session-abc:leaf-1'), {
    tabId: 'structured-agent-session-abc',
    leafId: 'leaf-1',
  })
  assert.equal(main.parsePaneKey('no-colon'), null)

  const opened = []
  const rows = [
    { id: 'win', path: '\\\\wsl.localhost\\Ubuntu\\work\\demo-repo', hostId: 'local' },
    { id: 'wsl', path: '/work/demo-repo', hostId: 'runtime:wsl%3Aubuntu' },
    { id: 'folder:bot-1', path: '/work/bot', hostId: 'runtime:wsl%3Aubuntu' },
    { id: 'far', path: '/work/far', hostId: 'ssh:box' },
  ]
  const show = (target, reveal) =>
    main.showWslWorkspace(
      target,
      reveal,
      async (method, params) => {
        if (method === 'workspace.list') return { workspaces: rows }
        opened.push([method, params.workspaceId])
        return { opened: true }
      },
      'Ubuntu',
    )
  assert.equal(await show({ kind: 'workspace', path: '/work/demo-repo' }), true)
  assert.equal(await show({ kind: 'chat', chat: 'bot-1' }, { worktreeId: 'folder:bot-1' }), true)
  assert.equal(await show({ kind: 'tab', handle: 'term_7' }, { worktreeId: 'repo::/work/demo-repo' }), true)
  assert.equal(await show({ kind: 'workspace', path: '/work/far' }), false, 'another machine')
  assert.equal(await show({ kind: 'tab', handle: 'term_7' }), false, 'no place is known')
  assert.deepEqual(
    opened,
    ['wsl', 'folder:bot-1', 'wsl'].map((id) => ['workspace.open', id]),
  )

  const jumped = await activeWorker.request('sessions.open', { sessionId: snapshot.sessions[0].sessionId })
  assert.deepEqual(jumped, { ok: true, kind: 'workspace' })
  assert.equal(shownPanels, 1, 'the sidebar stays open')

  const clip = await activeWorker.request('clipboard.copy', { text: 'sideby orca setup --yes' })
  assert.deepEqual(clip, { ok: true, copied: true })
  assert.deepEqual(copiedTexts, ['sideby orca setup --yes'])
})

test('two WSL distributions with the same folder are never taken for one another (ADR-0160)', async () => {
  const unc = (distro) => `\\\\wsl.localhost\\${distro}\\work\\demo-repo`
  const row = (distro) => ({
    id: `repo::${unc(distro)}`,
    kind: 'worktree',
    name: distro,
    path: unc(distro),
    branch: 'main',
    hostId: 'local',
  })
  const far = { id: 'debian', path: '/work/demo-repo', hostId: 'runtime:wsl%3Adebian' }
  const near = { id: 'ubuntu', path: '/work/demo-repo', hostId: 'runtime:wsl%3Aubuntu' }
  const exact = { id: 'repo::/work/demo-repo', path: '/work/other', hostId: 'runtime:wsl%3Aubuntu' }
  const asked = []
  let revealed
  const show = async (workspaces, target, reveal) => {
    let opened = null
    const ok = await main.showWslWorkspace(
      target,
      reveal,
      async (method, params) => {
        if (method === 'workspace.list') return { workspaces }
        opened = params.workspaceId
        return { opened: true }
      },
      'Ubuntu',
    )
    assert.equal(ok, opened !== null)
    return opened
  }
  const here = { kind: 'workspace', path: '/work/demo-repo' }
  assert.equal(await show([row('Debian'), row('Ubuntu')], here), row('Ubuntu').id)
  assert.equal(await show([far, row('Debian'), near], here), 'ubuntu')
  assert.equal(await show([far, row('Debian')], here), null, 'Debian alone is no answer for Ubuntu')
  assert.equal(await show([near], { ...here, path: unc('Debian') }), null)
  assert.equal(await show([near], here, { worktreeId: row('Debian').id }), null, 'the session is in Debian')
  assert.equal(await show([near, exact], here, { worktreeId: exact.id }), exact.id, 'the exact id wins')
  const tab = { kind: 'tab', handle: 'term_7', path: '/work/demo-repo' }
  assert.equal(await show([far, near], tab), 'ubuntu', 'a tab Orca does not show leaves its folder')
  assert.equal(await show([{ ...exact, hostId: far.hostId }, near], here, { worktreeId: exact.id }), null)

  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [SAMPLE_RAW[0]], error: null }),
    readOrcaCliAgents: async () => [
      {
        kind: 'chat',
        orcaSessionId: 'chat-far',
        hostId: 'local',
        worktreeId: row('Debian').id,
        title: 'Far',
      },
      { kind: 'chat', orcaSessionId: 'orca-chat-1', hostId: 'local', worktreeId: row('Ubuntu').id },
    ],
    openInOrca: async (_target, reveal) => {
      revealed = reveal
      return { ok: true }
    },
    readOrcaChats: async () => null,
    listHistory: async (q) => {
      asked.push(q.project)
      return { sessions: [] }
    },
    launchOrcaChat: async (p) => {
      asked.push(p.cwd)
      return { ok: true, data: { ok: true } }
    },
    wslDistro: 'Ubuntu',
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': {
          workspaceId: row('Debian').id,
          branch: 'main',
          displayName: 'Debian',
          terminals: [],
        },
        'workspace.list': { workspaces: [row('Ubuntu'), row('Debian')], truncated: false },
        'agents.list': { agents: [] },
      },
    }),
  })
  const { sessions } = await activeWorker.request('sessions.list')
  assert.deepEqual(
    sessions.map((s) => [s.sessionId, s.inWorkspace, s.place]),
    [[SAMPLE_RAW[0].sessionId, false, 'Ubuntu']],
  )
  await activeWorker.request('sessions.open', { sessionId: SAMPLE_RAW[0].sessionId })
  assert.deepEqual(revealed, { worktreeId: row('Ubuntu').id }, 'the id is kept without a tab')
  for (const distro of ['Debian', 'Ubuntu']) {
    const listed = await activeWorker.request('history.list', { project: unc(distro) })
    assert.equal(listed.elsewhere === true, distro === 'Debian')
    const started = await activeWorker.request('orca.launchChat', { cwd: unc(distro) })
    assert.equal(started.ok, distro === 'Ubuntu')
  }
  assert.deepEqual(asked, ['/work/demo-repo', '/work/demo-repo'])
})

test('a workspace is placed only once it is known where sideby runs (ADR-0160)', async () => {
  const path = '\\\\wsl.localhost\\Debian\\work\\demo-repo'
  const id = `repo::${path}`
  let found
  const finding = new Promise((resolve) => {
    found = resolve
  })
  main.setWorkerDepsForTest({
    platform: 'win32',
    findSideby: () => finding,
    readSessions: async () => ({ sessions: [SAMPLE_RAW[0]], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': { workspaceId: id, branch: 'main', displayName: 'far', terminals: [] },
        'workspace.list': {
          workspaces: [{ id, kind: 'worktree', name: 'far', path, branch: 'main', hostId: 'local' }],
          truncated: false,
        },
        'agents.list': { agents: [] },
      },
    }),
  })
  const first = activeWorker.request('sessions.list')
  await new Promise((r) => setImmediate(r))
  found({ kind: 'wsl', distro: 'Ubuntu' })
  const { sessions, workspaceElsewhere } = await first
  assert.deepEqual(
    sessions.map((s) => [s.inWorkspace, s.place]),
    [[false, undefined]],
  )
  assert.equal(workspaceElsewhere, true)
})

test('"Here" never lists the sessions of a folder here for a workspace elsewhere (ADR-0160)', async () => {
  const inFront = async (hostId, path, listed = true) => {
    const asked = []
    let skillsOf
    let read
    const reading = new Promise((resolve) => {
      read = resolve
    })
    main.setWorkerDepsForTest({
      readSessions: () => reading,
      readTabs: async () => ({ worktree: `repo::${path}`, tabs: [] }),
      readOrcaCliAgents: async () => [],
      readOrcaChats: async () => null,
      listHistory: async (q) => {
        asked.push(q.project)
        return { ok: true, data: { sessions: [] } }
      },
      listSkills: async (q) => {
        skillsOf = q?.cwd ?? ''
        return { ok: true, data: { skills: [] } }
      },
      startToolScan: async (q) => {
        asked.push(q.project)
        return { ok: true, data: { job: 'j' } }
      },
      wslDistro: 'Ubuntu',
      pollIntervalMs: 0,
    })
    const w = await mountWorker(main, {
      host: mockHost({
        results: {
          'workspace.readContext': { workspaceId: 'w', branch: 'main', displayName: 'w', terminals: [] },
          'workspace.list': {
            workspaces: listed
              ? [{ id: 'w', kind: 'worktree', name: 'w', path, branch: 'main', hostId }]
              : [],
            truncated: !listed,
          },
          'agents.list': { agents: [] },
        },
      }),
    })
    await w.request('skills.list')
    const early = skillsOf
    read({ sessions: [SAMPLE_RAW[0]], error: null })
    const { workspacePath, workspaceElsewhere = false } = await w.request('sessions.list')
    const list = await w.request('history.list', { project: workspacePath, here: true })
    await w.request('history.tools.start', { q: 'x', project: workspacePath, here: true })
    assert.equal(list.ok, listed)
    assert.equal(list.elsewhere === true, workspaceElsewhere)
    // WHY: the same folder picked by its name is one of this side.
    await w.request('history.list', { project: '/work/demo-repo' })
    await w.request('skills.list')
    const own = listed && !workspaceElsewhere ? '/work/demo-repo' : ''
    assert.deepEqual([early, skillsOf], [own, own], 'before the first list as after it')
    await w.deactivate()
    return [workspaceElsewhere, asked.length]
  }
  const unc = (distro) => `\\\\wsl.localhost\\${distro}\\work\\demo-repo`
  assert.deepEqual(await inFront('ssh:box', '/work/demo-repo'), [true, 1])
  assert.deepEqual(await inFront('runtime:wsl%3Adebian', '/work/demo-repo'), [true, 1])
  assert.deepEqual(await inFront('local', unc('Debian')), [true, 1])
  assert.deepEqual(await inFront('runtime:wsl%3Aubuntu', '/work/demo-repo'), [false, 3])
  assert.deepEqual(await inFront('local', unc('Ubuntu')), [false, 3])
  assert.deepEqual(await inFront('ssh:box', '/work/demo-repo', false), [false, 1], 'Orca did not list it')
})

test('a terminal Orca does not show opens the workspace of its pane, never the one of its folder (ADR-0160)', async () => {
  const unc = (dir) => `\\\\wsl.localhost\\Ubuntu\\work\\${dir}`
  const ws = (dir) => ({
    id: `repo::${unc(dir)}`,
    kind: 'worktree',
    name: dir,
    path: unc(dir),
    branch: 'main',
    hostId: 'local',
  })
  const at = new Date().toISOString()
  const id = SAMPLE_RAW[1].sessionId
  let workspaces = [ws('b')]
  let agents = [{ kind: 'terminal', paneKey: 'tab_9:leaf_9', hostId: 'local', worktreeId: ws('a').id }]
  const opened = []
  const marked = []
  main.setWorkerDepsForTest({
    readSessions: async () => ({
      sessions: [
        {
          ...SAMPLE_RAW[1],
          cwd: '/work/b/src',
          orcaTerminal: 'term_9',
          orcaPane: 'tab_9:leaf_9',
          unread: !marked.length,
          lastReply: { text: 'Done.', at },
        },
      ],
      error: null,
    }),
    readOrcaCliAgents: async () => agents,
    readOrcaChats: async () => null,
    // WHY: what is left to Orca once the terminal could not be put in front, as in WSL (ADR-0160).
    openInOrca: async (target, reveal) => {
      const call = async (method, params) => {
        if (method === 'workspace.list') return { workspaces }
        opened.push(params.workspaceId)
        return { opened: true }
      }
      return (await main.showWslWorkspace(target, reveal, call, 'Ubuntu'))
        ? { ok: true, kind: 'workspace' }
        : { ok: false, gone: false }
    },
    openPanel: async () => true,
    markSeen: async (items) => void marked.push(...items.map((i) => i.sessionId)),
    wslDistro: 'Ubuntu',
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': { workspaceId: 'w', branch: 'main', displayName: 'w', terminals: [] },
        'workspace.list': () => ({ workspaces, truncated: false }),
        'agents.list': { agents: [] },
        'statusBar.update': {},
      },
    }),
  })
  const open = async () => {
    opened.length = 0
    await ask('sessions.refresh')
    const { ok } = await ask('sessions.open', { sessionId: id })
    const { sessions } = await ask('sessions.refresh')
    return [ok, sessions[0].unread, ...opened, ...marked]
  }
  assert.deepEqual(await open(), [false, true], 'Orca does not list the workspace of the pane')
  workspaces = [ws('b'), ws('a')]
  const [own] = agents
  agents = [{ ...own, hostId: 'ssh:box', worktreeId: 'repo::/work/a' }]
  assert.deepEqual(await open(), [false, true], 'the pane is of a workspace elsewhere')
  agents = [own]
  assert.deepEqual(await open(), [true, false, ws('a').id, id])
  marked.length = 0
  agents = []
  assert.deepEqual(
    await open(),
    [true, false, ws('b').id, id],
    'with no pane told, the folder is all there is',
  )
})

test('a workspace Orca named for a session is never replaced by another one in its folder (ADR-0160)', async () => {
  const host = 'runtime:wsl%3Aubuntu'
  const ws = (id, kind = 'worktree') => ({
    id,
    kind,
    name: id,
    path: '/work/a',
    branch: 'main',
    hostId: host,
  })
  const [own, folder, other] = [ws('repo-a::/work/a'), ws('folder:another', 'folder'), ws('repo-b::/work/a')]
  const at = new Date().toISOString()
  const id = SAMPLE_RAW[1].sessionId
  let workspaces = [own]
  let agents = [{ kind: 'terminal', paneKey: 'tab_9:leaf_9', hostId: host, worktreeId: own.id }]
  const opened = []
  const marked = []
  main.setWorkerDepsForTest({
    readSessions: async () => ({
      sessions: [
        {
          ...SAMPLE_RAW[1],
          cwd: '/work/a',
          orcaTerminal: 'term_9',
          orcaPane: 'tab_9:leaf_9',
          unread: !marked.length,
          lastReply: { text: 'Done.', at },
        },
      ],
      error: null,
    }),
    readOrcaCliAgents: async () => agents,
    readOrcaChats: async () => null,
    // WHY: what is left to Orca once the terminal could not be put in front, as in WSL (ADR-0160).
    openInOrca: async (target, reveal) => {
      const call = async (method, params) => {
        if (method === 'workspace.list') return { workspaces }
        opened.push(params.workspaceId)
        return { opened: true }
      }
      return (await main.showWslWorkspace(target, reveal, call, 'Ubuntu'))
        ? { ok: true, kind: 'workspace' }
        : { ok: false, gone: false }
    },
    openPanel: async () => true,
    markSeen: async (items) => void marked.push(...items.map((i) => i.sessionId)),
    wslDistro: 'Ubuntu',
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': { workspaceId: 'w', branch: 'main', displayName: 'w', terminals: [] },
        'workspace.list': () => ({ workspaces, truncated: false }),
        'agents.list': { agents: [] },
        'statusBar.update': {},
      },
    }),
  })
  // WHY: the workspace goes after the list the row came from, and before the click.
  const open = async (method, since) => {
    opened.length = 0
    workspaces = [own]
    await ask('sessions.refresh')
    workspaces = since
    const { ok } = await ask(method, { sessionId: id, account: 'claude:work' })
    const { sessions } = await ask('sessions.refresh')
    return [ok, sessions[0].unread, ...opened, ...marked]
  }
  for (const method of ['sessions.open', 'history.open']) {
    assert.deepEqual(await open(method, [folder]), [false, true], `${method}: a folder took its place`)
    assert.deepEqual(await open(method, [other]), [false, true], `${method}: another repository did`)
  }
  const again = { ...own, id: 'identity:wtx:7' }
  assert.deepEqual(
    await open('sessions.open', [again, { ...own, id: 'identity:wtx:8' }]),
    [false, true],
    'two worktrees in the folder, and nothing says which one Orca named',
  )
  assert.deepEqual(
    await open('sessions.open', [folder, again, other]),
    [true, false, again.id, id],
    'the same worktree, which the plugin API lists under an id of its own',
  )
  marked.length = 0
  agents = []
  assert.deepEqual(
    await open('sessions.open', [folder]),
    [false, true],
    'no pane told, and only a folder is there',
  )
  assert.deepEqual(
    await open('history.open', [other]),
    [true, false, other.id, id],
    'no pane told: the folder is all there is',
  )
})

test('a Chat of an older sideby starts only in a workspace Orca names at the click (ADR-0160)', async () => {
  const unc = (distro, dir) => `\\\\wsl.localhost\\${distro}\\work\\${dir}`
  const ws = (distro, dir, more) => ({
    id: `${dir}::${unc(distro, dir)}`,
    kind: 'worktree',
    name: dir,
    path: unc(distro, dir),
    branch: 'main',
    hostId: 'local',
    ...more,
  })
  const [a, b, far] = [ws('Ubuntu', 'a'), ws('Ubuntu', 'b'), ws('Debian', 'deb')]
  let front = a.id
  let workspaces = [a, b, far]
  const started = []
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    launchOrcaChat: async (p) => {
      started.push(p.cwd ?? 'no folder')
      return { ok: true, data: { ok: true } }
    },
    wslDistro: 'Ubuntu',
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': () => {
          if (front === 'down') throw hostError('unavailable')
          return front && { workspaceId: front, branch: 'main', displayName: 'w', terminals: [] }
        },
        'workspace.list': () => ({ workspaces, truncated: false }),
        'agents.list': { agents: [] },
        'statusBar.update': {},
      },
    }),
  })
  const start = async (input = {}) => {
    started.length = 0
    const { ok } = await ask('orca.launchChat', input)
    return [ok, ...started]
  }
  // WHY: the panel holds the folder of the last list it was sent, whatever the worker has read since.
  const shown = { cwd: '/work/a', here: true }
  assert.equal((await ask('sessions.list')).workspacePath, '/work/a')
  assert.deepEqual(await start(), [true, '/work/a'])
  assert.deepEqual(await start(shown), [true, '/work/a'], 'the folder the panel shows is in front: once')
  assert.deepEqual(await start({ cwd: '/work/b' }), [true, '/work/b'], 'named, and listed once on this side')
  assert.deepEqual(await start({ cwd: '/work/gone' }), [false], 'named, and Orca lists no such workspace')
  workspaces = [a, b, far, { ...b, id: 'folder:twin', kind: 'folder' }]
  assert.deepEqual(await start({ cwd: '/work/b' }), [false], 'named, and two workspaces are in that folder')
  workspaces = [a, b, far]

  front = b.id
  await ask('sessions.refresh')
  assert.deepEqual(await start(shown), [true, '/work/b'], 'the panel is behind: the workspace in front')
  front = far.id
  await ask('sessions.refresh')
  assert.deepEqual(await start(shown), [false], 'the panel is behind, and the other distribution is in front')
  front = 'ghost'
  await ask('sessions.refresh')
  assert.deepEqual(
    await start(shown),
    [false],
    'the panel is behind, and Orca does not list what is in front',
  )

  front = a.id
  workspaces = [b, far]
  await ask('sessions.refresh')
  assert.deepEqual(await start(), [false], 'Orca cut its list short')
  workspaces = [a, b, far]
  front = null
  await ask('sessions.refresh')
  assert.deepEqual(await start(), [false], 'no workspace in front')
  // WHY: Orca answers null when none is in front, which asking again does not change; only a call that failed may.
  const none = {
    ok: false,
    reason: 'no-workspace',
    detail: 'Open a workspace in Orca first, then try again.',
  }
  assert.deepEqual(await ask('start.open', { target: 'claude' }), { ...none, none: true })
  const old = await ask('orca.launchChat', {})
  assert.deepEqual(
    [old.detail, old.none],
    [none.detail, true],
    'the same word to the start of an older sideby',
  )
  front = 'down'
  assert.match((await ask('start.open', { target: 'claude' })).detail, /did not say which workspace/)
})

test('a Chat of an older sideby is started in the workspace itself, never only in its folder (ADR-0160)', async () => {
  const start = async (wslDistro, rows, front, input = {}) => {
    const started = []
    main.setWorkerDepsForTest({
      readSessions: async () => ({ sessions: [], error: null }),
      readOrcaCliAgents: async () => [],
      readOrcaChats: async () => null,
      launchOrcaChat: async (p) => {
        started.push(p)
        return { ok: true, data: { ok: true } }
      },
      ...(wslDistro ? { wslDistro } : {}),
      pollIntervalMs: 0,
    })
    const w = await mountWorker(main, {
      host: mockHost({
        results: {
          'workspace.readContext': { workspaceId: front, branch: 'main', displayName: 'w', terminals: [] },
          'workspace.list': { workspaces: rows, truncated: false },
          'agents.list': { agents: [] },
          'statusBar.update': {},
        },
      }),
    })
    const res = await w.request('orca.launchChat', input)
    await w.deactivate()
    return [res.ok ? 'started' : res.detail, ...started]
  }
  const row = (id, path, more) => ({
    id,
    kind: 'worktree',
    name: id,
    path,
    branch: 'main',
    hostId: 'local',
    ...more,
  })
  const folder = { kind: 'folder' }
  const mac = [
    row('b::/work/b', '/work/b'),
    row('folder:child', '/work/b/child', folder),
    row('identity:wtx:1', '/work/b/inner'),
  ]
  const child = { cwd: '/work/b/child', worktree: 'id:folder:child', workspaceName: 'w' }
  assert.deepEqual(await start('', mac, 'folder:child'), ['started', child], 'a folder inside a repository')
  assert.deepEqual(await start('', mac, 'b::/work/b'), [
    'started',
    { cwd: '/work/b', worktree: 'id:b::/work/b', workspaceName: 'w' },
  ])
  assert.deepEqual(
    await start('', mac, 'identity:wtx:1'),
    ['started', { cwd: '/work/b/inner', worktree: 'identity:wtx:1', workspaceName: 'w' }],
    'an id that is a selector already goes as it is',
  )
  assert.deepEqual(await start('', mac, 'folder:child', { worktree: 'id:folder:child' }), ['started', child])
  const other = await start('', mac, 'folder:child', { worktree: 'id:b::/work/b' })
  assert.deepEqual(other.slice(1), [], 'asked for another workspace than the one in front')
  assert.match(other[0], /open it there, then try again/)

  const unc = (dir) => `\\\\wsl.localhost\\Ubuntu\\work\\${dir}`
  const hosted = { hostId: 'runtime:wsl%3Aubuntu' }
  const wsl = [
    row(`b::${unc('b')}`, unc('b')),
    row('folder:child', unc('b\\child'), folder),
    row('folder:solo', unc('solo'), folder),
    row('b2::/work/b2', '/work/b2', hosted),
    row('folder:far', '/work/far', { ...folder, ...hosted }),
  ]
  assert.deepEqual(await start('Ubuntu', wsl, 'folder:child'), ['started', child], 'the same in WSL')
  assert.deepEqual(
    await start('Ubuntu', wsl, 'folder:solo'),
    ['started', { cwd: '/work/solo', worktree: 'id:folder:solo', workspaceName: 'w' }],
    'a folder of its own in WSL',
  )
  for (const id of ['folder:far', 'b2::/work/b2']) {
    const [why, ...sent] = await start('Ubuntu', wsl, id)
    assert.deepEqual(sent, [], `${id}: an older sideby cannot name a workspace that runs inside WSL`)
    assert.match(why, /Update sideby/)
  }
})

test('"Here" is the workspace in front at the click, not the one of the last list (ADR-0160)', async () => {
  const ws = (id, distro) => ({
    id,
    kind: 'worktree',
    name: id,
    path: '/work/repo',
    branch: 'main',
    hostId: `runtime:wsl%3A${distro}`,
  })
  let front = { workspaceId: 'near' }
  const asked = []
  const of = (q) => q.project ?? 'everywhere'
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    listHistory: async (q) => {
      asked.push(of(q))
      return { ok: true, data: { sessions: [] } }
    },
    startToolScan: async (q) => {
      asked.push(`tools of ${of(q)}`)
      return { ok: true, data: { job: 'j' } }
    },
    wslDistro: 'Ubuntu',
    pollIntervalMs: 0,
  })
  activeWorker = await mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': () => front && { ...front, branch: 'main', displayName: 'w', terminals: [] },
        'workspace.list': { workspaces: [ws('near', 'ubuntu'), ws('far', 'debian')], truncated: false },
        'agents.list': { agents: [] },
        'statusBar.update': {},
      },
    }),
  })
  const here = async (project) => {
    asked.length = 0
    const input = { here: true, ...(project ? { project } : {}) }
    const list = await ask('history.list', input)
    const tools = await ask('history.tools.start', { q: 'x', ...input })
    return [list.ok, list.elsewhere === true, tools.ok, ...asked]
  }
  const { workspacePath } = await ask('sessions.list')
  assert.deepEqual(await here(workspacePath), [true, false, true, '/work/repo', 'tools of /work/repo'])
  front = { workspaceId: 'far' }
  assert.deepEqual(await here(workspacePath), [true, true, false], 'the same path in the other distribution')
  front = null
  assert.deepEqual(await here(workspacePath), [false, false, false], 'no workspace in front since')
  front = {}
  await ask('sessions.refresh')
  assert.deepEqual(await here(), [false, false, false], 'never everywhere for "Here"')
  await ask('history.list', { project: '/work/repo' })
  assert.deepEqual(asked, ['/work/repo'], 'a folder picked by its name is still listed')
})

test('a sideby in Windows itself keeps the distribution in a WSL folder (ADR-0160)', async () => {
  const unc = (distro) => `\\\\wsl.localhost\\${distro}\\work\\demo-repo`
  for (const distro of ['Ubuntu', 'Debian']) {
    const asked = []
    const path = unc(distro)
    main.setWorkerDepsForTest({
      platform: 'win32',
      findSideby: async () => ({ kind: 'native', file: 'sideby', prefixArgs: [] }),
      readSessions: async () => ({ sessions: [{ ...SAMPLE_RAW[0], cwd: unc('Ubuntu') }], error: null }),
      readOrcaCliAgents: async () => [],
      readOrcaChats: async () => null,
      listHistory: async (q) => {
        asked.push(q.project)
        return { ok: true, data: { sessions: [] } }
      },
      pollIntervalMs: 0,
    })
    const w = await mountWorker(main, {
      host: mockHost({
        results: {
          'workspace.readContext': { workspaceId: 'w', branch: 'main', displayName: 'w', terminals: [] },
          'workspace.list': {
            workspaces: [{ id: 'w', kind: 'worktree', name: 'w', path, branch: 'main', hostId: 'local' }],
            truncated: false,
          },
          'agents.list': { agents: [] },
        },
      }),
    })
    const { sessions, workspacePath } = await w.request('sessions.list')
    assert.equal(sessions[0].inWorkspace, distro === 'Ubuntu')
    await w.request('history.list', { project: workspacePath, here: true })
    assert.deepEqual(asked, [path])
    await w.deactivate()
  }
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

test('with both copies on, the panel is told and Orca is asked to change nothing (ADR-0160)', async () => {
  const run = async (status) => {
    main.setWorkerDepsForTest({
      readSessions: async () => ({ sessions: [], error: null }),
      readOrcaCliAgents: async () => [],
      readOrcaChats: async () => null,
      otherCopy: () => 'local.sideby-sessions',
      listPlugins: async () => status && [{ pluginKey: 'local.sideby-sessions', status }],
      pollIntervalMs: 0,
    })
    const host = mockHost({})
    const w = await mountWorker(main, { host })
    const { twoCopies = false } = await w.request('sessions.refresh')
    await w.deactivate()
    const reads = ['workspace.readContext', 'workspace.list', 'agents.list', 'statusBar.update']
    assert.deepEqual(
      host.calls.map((c) => c.method).filter((m) => !reads.includes(m)),
      [],
    )
    return twoCopies
  }
  assert.equal(await run('running'), true)
  assert.equal(await run('idle'), true)
  assert.equal(await run('disabled'), false)
  assert.equal(await run(null), false, 'no answer is no reason to say so')
  // WHY: Orca stops every plugin that shares a shortcut with another, so a copy beside another one must claim none.
  const { contributes } = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
  assert.deepEqual(contributes.keybindings ?? [], [], 'copies up to 0.90.0 claim Mod+Alt+K')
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
