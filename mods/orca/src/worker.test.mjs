// ADR-0088: unit tests for the Orca worker (run via `orca plugin test mods/orca`).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
    'family',
    'guessed',
    'inWorkspace',
    'isCurrent',
    'label',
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
              lastReply: { text: `Done ${live}`, at: new Date(at).toISOString() },
              unread: !marked.some((m) => m.account === 'agy:work'),
            },
          ],
      error: null,
    }),
    readOrcaCliAgents: async () => agents,
    readOrcaChats: async () => null,
    readOrcaBots: async () => ['ranger'],
    chatReplies: async (items) =>
      items.map((i) => ({
        sessionId: i.sessionId,
        text: i.text.replaceAll('*', ''),
        unread: !marked.some((m) => m.account === 'orca' && m.sessionId === i.sessionId && m.at >= i.at),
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
  const { sessions } = await activeWorker.request('sessions.list')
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
  assert.equal((await activeWorker.request('sessions.seen', { items })).ok, true)
  assert.deepEqual(
    marked.map((m) => `${m.account} ${m.sessionId}`),
    [`agy:work ${awake.sessionId}`, `orca ${live}`, `orca ${asleep}`],
  )

  const liveRow = async () =>
    (await activeWorker.request('sessions.refresh')).sessions.find((s) => s.lastReply?.text.includes('live'))
  gone = true
  agents = [agent(live, { updatedAt: at + 30_000 })]
  const jump = () => activeWorker.request('sessions.open', { sessionId: awake.sessionId, ref: awake.seenRef })
  assert.deepEqual(await jump(), { ok: true, kind: 'tab' }, 'its chat only went to sleep')
  opens = false
  assert.equal((await jump()).code, 'chat', 'a chat that does not open never offers a new session')
  opens = true
  assert.equal((await liveRow()).unread, false, 'the reply already read stays read when its chat sleeps')
  const undo = items.slice(0, 1)
  assert.equal((await activeWorker.request('sessions.seen', { items: undo, undo: true })).ok, true)
  assert.equal(undone.length, 3, 'the row it was marked on is gone, and its mark had moved')
  marked.length = 0
  assert.equal((await liveRow()).unread, true)
  agents = [agent(live, { updatedAt: at + 50_000, lastAssistantMessage: 'Another from live' })]
  assert.equal((await liveRow()).unread, true, 'a different reply is new at once')
  agents = [
    agent(live, { updatedAt: at + 55_000, lastAssistantMessage: 'Another from live', state: 'waiting' }),
  ]
  assert.equal((await liveRow())?.unread, undefined)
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

test('skills.copy stacks validated Host calls with a trailing space, and skills.list tracks workspace switches (ADR-0135, ADR-0138)', async () => {
  const copied = []
  const listed = []
  const claude = (more) => ({ claude: { state: 'listed', ...more } })
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: [], error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => null,
    copyText: async (t) => copied.push(t) > 0,
    skillUsage: async (names) => ({
      ok: true,
      data: { known: true, calls: { [names[0]]: { count: 1, last: 2 } } },
    }),
    listSkills: async (params) => {
      listed.push(params)
      return {
        ok: true,
        data: {
          families: [
            { id: 'claude', title: 'Claude Code', known: true, lookedIn: ['~/.claude/skills'] },
            { id: 'codex', title: 'Codex', known: true, lookedIn: ['~/.codex/skills'] },
            { id: 'pi', title: 'pi', known: true, lookedIn: ['~/.pi/skills'] },
          ],
          skills: [
            {
              name: 'deploy',
              origins: ['~/.claude/skills/deploy'],
              families: {
                ...claude({ invocation: '/deploy' }),
                codex: { state: 'listed', invocation: '$deploy' },
              },
            },
            {
              name: 'plan',
              families: {
                pi: { state: 'listed', invocation: '/skill:plan' },
                ...claude({ invocation: '/plan' }),
              },
            },
            {
              name: 'pi-only',
              families: { pi: { state: 'listed', invocation: '/skill:pi-only' } },
            },
            { name: 'odd', families: claude({ invocation: 'rm -rf x' }) },
            { name: 'hidden', families: { claude: { state: 'off', why: 'scope', invocation: '/hidden' } } },
          ],
          flow: [{ branch: 'Code', steps: [{ step: 1, nodes: [{ label: 'Ship', skills: ['deploy'] }] }] }],
          problems: [],
        },
      }
    },
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'app',
        terminals: [],
      },
      'workspace.list': {
        workspaces: [
          { id: 'ws-1', kind: 'worktree', name: 'app', path: '/repo/one', branch: 'main', hostId: 'local' },
          { id: 'ws-2', kind: 'worktree', name: 'app', path: '/repo/two', branch: 'main', hostId: 'local' },
        ],
        truncated: false,
      },
      'agents.list': { agents: [] },
    },
  })
  activeWorker = await mountWorker(main, { host })
  const list = await ask('skills.list')
  assert.deepEqual(listed, [{ cwd: '/repo/one', all: true }])
  assert.doesNotMatch(JSON.stringify(list), /\.claude\/skills/)
  assert.deepEqual([list.flow.length, list.scenes, list.flowIntro, list.hintsBroken], [1, [], '', false])
  assert.deepEqual((await ask('skills.usage')).calls, { deploy: { count: 1, last: 2 } })

  const copy = (more) => ask('skills.copy', { name: 'deploy', family: 'claude', text: 'x', ...more })
  assert.deepEqual(await copy(), { ok: true, copied: true, text: '/deploy', clipText: '/deploy ' })
  assert.deepEqual(
    await ask('skills.copy', { names: ['plan', 'deploy', 'plan'], family: 'claude', text: 'ignored' }),
    { ok: true, copied: true, text: '/plan /deploy', clipText: '/plan /deploy ' },
  )
  assert.deepEqual(await ask('skills.copy', { names: ['plan', 'deploy'], family: 'codex' }), {
    ok: true,
    copied: true,
    text: '/plan $deploy',
    clipText: '/plan $deploy ',
  })
  assert.deepEqual(await ask('skills.copy', { names: ['pi-only'] }), {
    ok: true,
    copied: true,
    text: '/skill:pi-only',
    clipText: '/skill:pi-only ',
  })
  for (const more of [
    { name: 'odd' },
    { name: 'hidden' },
    { name: 'absent' },
    { names: ['deploy', 'hidden'] },
    { names: [] },
    { names: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
    { name: 7 },
  ])
    assert.equal((await copy(more)).ok, false)
  assert.deepEqual(copied, ['/deploy ', '/plan /deploy ', '/plan $deploy ', '/skill:pi-only '])

  // ADR-0138: switching between two workspaces with the same displayName still posts `sessions.updated` and reloads `cwd`.
  const postsBefore = activeWorker.posts.filter((p) => p.event === 'sessions.updated').length
  host.respond('workspace.readContext', {
    workspaceId: 'ws-2',
    branch: 'main',
    displayName: 'app',
    terminals: [],
  })
  await ask('skills.list')
  assert.deepEqual(listed.at(-1), { cwd: '/repo/two', all: true })
  const updatedPosts = activeWorker.posts.filter((p) => p.event === 'sessions.updated')
  assert.ok(updatedPosts.length > postsBefore)
  assert.equal(updatedPosts.at(-1).payload.workspacePath, '/repo/two')
})

test('skills.front scopes Chats to the focused workspace without guessing, and skills.add inserts stacked calls into the sole terminal (ADR-0135, ADR-0138)', async () => {
  const pane = (n) => ({ type: 'terminal', handle: `term_${n}`, leafId: `leaf_${n}` })
  const tab = (n, panes = pane(n)) => ({ tabId: `tab_${n}`, activeLeafId: `leaf_${n}`, panes })
  const group = (n, ...tabs) => ({ type: 'group', activeTabId: `tab_${n}`, tabs })
  const elsewhere = { worktreeId: 'repo::/other', root: group('c', tab('c')) }
  const layouts = (root) => [elsewhere, { worktreeId: 'repo::/work', root }]
  const ids = ['term_a', 'term_b']
  const split = { type: 'split', first: pane('a'), second: pane('b') }
  assert.deepEqual(main.frontTerminals(layouts(group('b', tab('a'), tab('b'))), ids), ['term_b'])
  assert.deepEqual(main.frontTerminals(layouts(group('a', tab('a', split))), ids), ['term_a'])
  assert.deepEqual(main.frontTerminals(null, ids), [])
  const two = { type: 'split', children: [group('a', tab('a')), group('b', tab('b'))] }

  let root = group('a', tab('a'), tab('b'))
  let sessionsList = [live('a')]
  let oldBridgeMode = false
  const added = []
  const shown = []
  let chats = []
  const chat = (id, agent, updatedAt) => ({
    orcaSessionId: id,
    kind: 'chat',
    hostId: 'local',
    agent,
    state: 'done',
    title: `Talk ${id}`,
    worktreeId: 'identity:ws',
    updatedAt,
  })
  function live(n) {
    return {
      sessionId: `s-${n}`,
      account: 'claude:work',
      family: 'claude',
      title: `Chat ${n}`,
      status: 'idle',
      cwd: '/work',
      orcaTerminal: `term_${n}`,
    }
  }
  main.setWorkerDepsForTest({
    readSessions: async () => ({ sessions: sessionsList, error: null }),
    readOrcaCliAgents: async () => chats,
    cliAgentsCacheMs: 0,
    sessionsReuseMs: 0,
    readOrcaChats: async () => null,
    readOrcaLayouts: async () => layouts(root),
    openInOrca: async (target) => {
      shown.push(target.handle)
      return { ok: true }
    },
    addSkill: async (params) => {
      if (oldBridgeMode && !params.name) {
        return { ok: false, begun: false, error: '"name", "sessionId" and "account" are required' }
      }
      added.push(params)
      const calls = (params.names ?? [params.name]).map((n) => `/${n}`).join(' ')
      return { ok: true, data: { session: { outcome: 'added', text: calls } } }
    },
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'identity:ws',
        branch: 'main',
        displayName: 'app',
        terminals: ids.map((id) => ({ id, title: '' })),
      },
      'agents.list': { agents: [] },
    },
  })
  activeWorker = await mountWorker(main, { host })
  const firstFront = await ask('skills.front')
  assert.deepEqual(
    [firstFront.front?.family, firstFront.front?.title, firstFront.terminal?.title, firstFront.chatCount],
    ['claude', 'Chat a', 'Chat a', 0],
  )
  assert.doesNotMatch(JSON.stringify(firstFront), /claude:work|term_a/)
  // ADR-0138: every `agents.list` call must scope strictly to `{ workspaceId }` so cross-workspace Chats never leak in.
  for (const arg of host.callsOf('agents.list')) {
    assert.deepEqual(arg, { workspaceId: 'identity:ws' })
  }

  const open = await ask('sessions.open', {
    sessionId: firstFront.terminal.sessionId,
    ref: firstFront.terminal.ref,
  })
  assert.deepEqual([open.ok, open.kind, shown.splice(0)], [true, 'tab', ['term_a']])

  const add = (input = { name: 'deploy' }) => ask('skills.add', input)
  assert.deepEqual(await add({ names: ['plan', 'deploy', 'plan'], key: firstFront.front.key }), {
    ok: true,
    key: firstFront.terminal.key,
    title: 'Chat a',
    outcome: 'added',
    reason: '',
    text: '/plan /deploy',
    after: false,
  })
  assert.equal((await add({ names: ['deploy'], key: 'stale-key' })).reason, 'changed')
  assert.equal((await add({ names: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })).reason, 'no-skill')

  // ADR-0138: an older bridge without `names` support rejects >1 stacked skill before typing anything (`reason: 'old'`).
  oldBridgeMode = true
  const oldMulti = await add({ names: ['plan', 'deploy'] })
  assert.deepEqual([oldMulti.outcome, oldMulti.reason], ['failed', 'old'])
  oldBridgeMode = false

  // ADR-0138: two live terminal sessions in one tab group hide `front` and skip `skills.add` (`shared-terminal`).
  sessionsList = [live('a'), live('b')]
  await ask('sessions.refresh')
  const twoTabsFront = await ask('skills.front')
  assert.deepEqual([twoTabsFront.front, twoTabsFront.terminal], [null, null])
  assert.equal((await add()).reason, 'shared-terminal')

  root = two
  assert.equal((await add()).reason, 'shared-terminal')
  const sides = await ask('skills.front')
  assert.deepEqual([sides.front, sides.terminal], [null, null], 'two side by side: neither is sole terminal')

  // ADR-0138: Chats in the same workspace clear `front` AND refuse `skills.add` (`has-chat`), while cross-workspace Chats do not.
  sessionsList = [live('a')]
  await ask('sessions.refresh')
  root = group('a', tab('a'))
  const only = chat('c0', 'claude', 1)
  chats = [{ ...only, worktreeId: 'repo::/other' }]
  const crossWs = await ask('skills.front')
  assert.deepEqual(
    [crossWs.front?.title, crossWs.terminal?.title, crossWs.chatCount],
    ['Chat a', 'Chat a', 0],
    'a Chat from another workspace never inflates chatCount',
  )

  chats = [
    { ...only, worktreeId: 'repo::/work' },
    chat('c1', 'antigravity', 5),
    chat('bot-group-member-1', 'claude', 20),
  ]
  const withChats = await ask('skills.front')
  assert.deepEqual(
    [withChats.front, withChats.terminal?.title, withChats.chatCount, withChats.silent],
    [null, 'Chat a', 2, false],
  )
  const blockedByChat = await add({ names: ['plan', 'deploy'] })
  assert.deepEqual([blockedByChat.outcome, blockedByChat.reason], ['skipped', 'has-chat'])

  chats = null
  const silentFront = await ask('skills.front')
  assert.deepEqual([silentFront.front, silentFront.silent], [null, true])
  assert.equal((await add()).reason, 'orca-silent')
  root = null
  chats = []
  assert.equal((await add()).reason, 'no-chat')

  assert.deepEqual(added, [{ names: ['plan', 'deploy'], sessionId: 's-a', account: 'claude:work' }])

  // ADR-0135: a bridge that ends after it took the call may have typed it, so the panel must not offer a copy.
  const dir = mkdtempSync(join(tmpdir(), 'sideby-bridge-'))
  const before = process.env.SIDEBY_BIN
  try {
    process.env.SIDEBY_BIN = join(dir, 'sideby')
    writeFileSync(process.env.SIDEBY_BIN, '#!/bin/sh\nread -r line\nexit 0\n', { mode: 0o755 })
    main.setWorkerDepsForTest({
      readSessions: async () => ({ sessions: [live('a')], error: null }),
      readOrcaCliAgents: async () => [],
      readOrcaChats: async () => null,
      readOrcaLayouts: async () => layouts(group('a', tab('a'))),
      pollIntervalMs: 0,
    })
    assert.equal((await add()).outcome, 'unconfirmed')
  } finally {
    if (before === undefined) delete process.env.SIDEBY_BIN
    else process.env.SIDEBY_BIN = before
    rmSync(dir, { recursive: true, force: true })
  }
})
