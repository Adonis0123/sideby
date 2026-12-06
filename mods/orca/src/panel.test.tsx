// ADR-0088: component tests for the sideby Sessions Orca panel (run via `orca plugin test mods/orca`).
import { afterEach, assert, mockHost, mount, type TestPanel, test } from 'orca/testing'
import * as panelModule from './panel'

let panel: TestPanel | undefined

afterEach(async () => {
  await panel?.unmount()
  panel = undefined
})

const SESSIONS = [
  {
    label: 'agy:main · Fix login · 61230c3d',
    account: 'agy:main',
    title: 'Fix login',
    shortId: '61230c3d',
    sessionId: '61230c3d-1111-4111-8111-111111111111',
    reference: "agy:main's session 61230c3d (Fix login), working directory /work/demo-repo.",
    status: 'busy',
    cwd: '/work/demo-repo',
    startedFrom: 'orca',
    guessed: false,
    isCurrent: true,
    inWorkspace: true,
    accountBadge: 'agy:main',
    bindingState: 'bound',
    canTag: true,
    tagKey: '61230c3d-1111-4111-8111-111111111111',
    openKind: 'tab',
  },
  {
    label: 'codex:main · Lint pass · 99887766',
    account: 'codex:main',
    title: 'Lint pass',
    shortId: '99887766',
    sessionId: '99887766-3333-4333-8333-333333333333',
    reference: "codex:main's session 99887766 (Lint pass) (its newest session, a guess).",
    status: 'needs-you',
    cwd: '/work/other-repo',
    guessed: true,
    isCurrent: false,
    inWorkspace: false,
    openKind: 'workspace',
  },
]

test('shows empty state cleanly when no sessions are running', async () => {
  const host = mockHost({
    requests: {
      'sessions.list': () => ({
        sessions: [],
        workspaceName: 'demo-repo',
        error: null,
        updatedAt: 1_700_000_000_000,
      }),
    },
  })
  panel = await mount(panelModule, { host })

  assert.equal(panel.find({ type: 'EmptyState' })?.props.title, 'No running sessions')
  assert.deepEqual(panel.errors, [])
  assert.deepEqual(panel.warnings, [])
  assert.deepEqual(panel.refusals, [])
})

test('renders workspace tabs, opens sessions in Orca, copies in-place, and falls back without a clipboard', async () => {
  const calls: Array<{ sessionId: string; as: string }> = []
  const opened: string[] = []
  let copiedOnce = false
  const host = mockHost({
    requests: {
      'sessions.list': () => ({
        sessions: SESSIONS,
        workspaceName: 'demo-repo',
        error: null,
        updatedAt: 1_700_000_000_000,
      }),
      'sessions.open': (input) => {
        const { sessionId } = input as { sessionId: string }
        opened.push(sessionId)
        return sessionId === SESSIONS[1].sessionId
          ? { ok: true, kind: 'workspace' }
          : { ok: false, gone: true, error: 'That tab is closed. List refreshed.' }
      },
      'sessions.copy': (input) => {
        const req = input as { sessionId: string; as: 'reference' | 'id' }
        calls.push(req)
        if (!copiedOnce) {
          copiedOnce = true
          return {
            ok: true,
            copied: true,
            text: SESSIONS[0].reference,
            label: SESSIONS[0].label,
            as: 'reference',
          }
        }
        return {
          ok: true,
          copied: false,
          text: SESSIONS[0].sessionId,
          label: SESSIONS[0].label,
          as: 'reference',
        }
      },
    },
  })

  panel = await mount(panelModule, { host })

  assert.ok(panel.find({ text: 'Fix login' }))
  assert.ok(panel.find({ type: 'Badge', text: 'agy:main' }))
  assert.ok(panel.find({ text: 'Current' }))
  // WHY: the current session needs no jump button; a session elsewhere gets one (ADR-0113).
  assert.equal(panel.find({ role: 'button', text: 'Open' }), null)

  await panel.select({ type: 'Tabs' }, 'all')
  await panel.press(panel.find({ role: 'button', text: 'Workspace' })!)
  assert.deepEqual(opened, [SESSIONS[1].sessionId])
  assert.equal(panel.find({ type: 'Callout' }), null)

  const copyButtons = panel.findAll({ role: 'button', label: 'Copy session summary and ID' })
  assert.ok(copyButtons.length >= 1)
  await panel.press(copyButtons[0])
  assert.deepEqual(calls[0], { sessionId: SESSIONS[0].sessionId, as: 'reference' })
  // WHY: successful copy updates the button in-place without inserting a top Callout that shifts layout.
  assert.equal(panel.find({ type: 'Callout' }), null)

  await panel.press(panel.findAll({ role: 'button', label: 'Copy session summary and ID' })[0])
  assert.equal(panel.find({ type: 'Callout' })?.props.title, 'Copy manually (no clipboard tool found)')

  assert.deepEqual(panel.errors, [])
  assert.deepEqual(panel.warnings, [])
  assert.deepEqual(panel.refusals, [])
})

test('renders error callout with retry and updates when worker posts sessions.updated', async () => {
  const host = mockHost({
    requests: {
      'sessions.list': () => ({
        sessions: [],
        workspaceName: 'demo-repo',
        error: 'Could not run sideby.',
        updatedAt: 1_700_000_000_000,
      }),
    },
  })

  panel = await mount(panelModule, { host })
  assert.equal(panel.find({ type: 'Callout' })?.props.title, 'Could not read sideby sessions')
  assert.ok(panel.find({ text: 'Could not run sideby.' }))
  assert.ok(panel.find({ role: 'button', text: 'Try again' }))

  await panel.post('sessions.updated', {
    sessions: [SESSIONS[0]],
    workspaceName: 'demo-repo',
    error: null,
    updatedAt: 1_700_000_005_000,
  })
  assert.equal(panel.find({ type: 'Callout' }), null)
  assert.ok(panel.find({ text: 'Fix login' }))
  assert.deepEqual(panel.errors, [])
  assert.deepEqual(panel.warnings, [])
  assert.deepEqual(panel.refusals, [])
})

test('lets user pick default new Antigravity Chat account, tag Chats, and shows shim warning', async () => {
  const targetUpdates: string[] = []
  const autoTagUpdates: boolean[] = []
  const taggedKeys: string[] = []
  const host = mockHost({
    requests: {
      'sessions.list': () => ({
        sessions: SESSIONS,
        workspaceName: 'demo-repo',
        orcaChat: {
          supported: true,
          target: {
            mode: 'auto',
            value: 'auto',
            resolvedAccount: 'agy:002',
            resolvedLabel: 'agy002',
          },
          options: [
            { value: 'auto', label: 'Auto (highest quota)' },
            { value: 'agy:main', label: 'agy:main', ref: 'agy:main', quotaSummary: '60% left' },
            { value: 'agy:002', label: 'agy002', ref: 'agy:002', quotaSummary: '95% left' },
          ],
          autoTag: false,
          shimActive: false,
          orcaManagedConflict: false,
          chatAgySignedOut: false,
          agyAccountCount: 2,
        },
        error: null,
        updatedAt: 1_700_000_000_000,
      }),
      'orca.setTarget': (input) => {
        const val = (input as { value: string }).value
        targetUpdates.push(val)
        return { ok: true, target: val }
      },
      'orca.setAutoTag': (input) => {
        const enabled = (input as { enabled: boolean }).enabled
        autoTagUpdates.push(enabled)
        return { ok: true, autoTag: enabled }
      },
      'orca.tagChat': (input) => {
        const key = (input as { tagKey: string }).tagKey
        taggedKeys.push(key)
        return { ok: true, accountLabel: 'agy:main', title: '[agy:main] Fix login' }
      },
    },
  })

  panel = await mount(panelModule, { host })
  assert.ok(panel.find({ type: 'Badge', text: 'Setup needed' }))
  assert.equal(panel.find({ type: 'Callout' })?.props.title, 'Shim setup needed for new Chats')

  await panel.select({ type: 'Select', label: 'Default account for new Antigravity Chats' }, 'agy:002')
  assert.deepEqual(targetUpdates, ['agy:002'])

  await panel.press({ role: 'button', text: 'Off' })
  assert.deepEqual(autoTagUpdates, [true])

  await panel.press({ role: 'button', label: 'Add [agy:main] to this Chat tab title' })
  assert.deepEqual(taggedKeys, [SESSIONS[0].tagKey])

  assert.deepEqual(panel.errors, [])
  assert.deepEqual(panel.warnings, [])
  assert.deepEqual(panel.refusals, [])
})
