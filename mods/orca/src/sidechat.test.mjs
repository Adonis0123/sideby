// ADR-0150: who answers, which late results count, and which session is in front (`orca plugin test mods/orca`).
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import {
  followed,
  isRowOf,
  joinTurns,
  namedChoice,
  pastedFiles,
  reasonOf,
  SIDE_TEXT,
  sameAnswer,
  withStep,
} from '../panel/sidechat.js'
import * as main from './worker.mjs'

let worker
afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  main.setWorkerDepsForTest(null)
})

test('a question names what is on screen, keeps no choice, and goes only while that is still so', () => {
  const seen = { ref: 'claude:work', service: 'claude', source: 'claude', model: 'opus', effort: 'high' }
  assert.equal(sameAnswer(seen, { ...seen }), true)
  assert.equal(sameAnswer(null, seen), true)
  assert.equal(sameAnswer(null, { ...seen, service: 'grok' }), false)
  for (const other of [
    { ref: 'claude:main' },
    { service: 'api claude:work' },
    { source: 'api claude:work' },
    { model: 'sonnet' },
    { effort: 'low' },
    { tools: true },
  ])
    assert.equal(sameAnswer(seen, { ...seen, ...other }), false)
  const how = { model: 'opus', effort: 'high' }
  const expect = { account: 'claude:work', service: 'claude', source: 'claude', ...how }
  const none = { remember: false, rememberRead: false }
  assert.deepEqual(namedChoice(seen), { follow: true, ...none, expect })
  assert.deepEqual(namedChoice({ ...seen, pinned: true, read: 'part' }), {
    ...none,
    read: 'part',
    expect: { ...expect, read: 'part' },
  })
  // ADR-0163: a sideby that says nothing of tools is told nothing of them.
  assert.equal(namedChoice({ ...seen, tools: false }).expect.tools, false)
  const fixed = { ...seen, fixed: true }
  assert.deepEqual(namedChoice(fixed), { account: 'claude:work', ...how, ...none, expect })
  // WHY: sideby refuses a model for an account with its own key, and still compares the one that was shown.
  const own = namedChoice({ ...fixed, api: true, effort: '' })
  assert.deepEqual([own.model, own.effort, own.expect.model], [undefined, '', 'opus'])
})

test('a sideby from before a session was followed is taken at its own proposal (ADR-0161)', () => {
  const accounts = [{ ref: 'claude:main', model: 'sonnet' }]
  const whole = { can: true, account: 'claude:main', model: 'opus-x', effort: 'high' }
  const old = { accounts, next: 'claude:main', whole, read: 'whole' }
  assert.equal(followed(old).follow.model, 'opus-x')
  assert.equal(followed({ ...old, read: 'part' }).follow.model, 'sonnet')
  const pin = { account: 'grok:main' }
  assert.equal(followed({ accounts, next: 'grok:main', pin }).follow, undefined)
})

test('a paste with text stays text, also when a picture of it comes along (ADR-0161)', () => {
  const paste = (text, ...names) =>
    pastedFiles({ files: names.map((name) => ({ name })), getData: () => text }).length
  assert.equal(paste('', 'image.png'), 1)
  assert.equal(paste('a\tb', 'image.png'), 0)
  assert.equal(paste('notes.txt', 'notes.txt'), 1)
  assert.equal(paste('only words'), 0)
})

test('a late read takes back neither a newer question nor an end', () => {
  const t = (id, askedAt, status, answer = '') => ({ id, askedAt, status, answer })
  const old = t('a', '1', 'done', 'first')
  const next = t('b', '2', 'done', 'second')
  assert.deepEqual(joinTurns([old, next], [old]), [old, next])
  assert.deepEqual(joinTurns([next], [old]), [old, next])
  assert.deepEqual(joinTurns([old, next], [old, t('b', '2', 'answering', 'sec')]), [old, next])
  const longer = t('b', '2', 'answering', 'second and')
  assert.deepEqual(joinTurns([longer], [t('b', '2', 'answering', 'second')]), [longer])
  assert.deepEqual(joinTurns([longer], [next]), [next])
  // ADR-0163: words that became a step left the answer, and a step that ended is not running again.
  const step = (id, status) => ({ id, kind: 'tool', tool: 'Read', title: id, status })
  const acts = (answer, ...steps) => ({ ...t('b', '2', 'answering', answer), steps })
  const held = acts('', step('1', 'done'), step('2', 'running'))
  assert.deepEqual(joinTurns([held], [acts('Let me look', step('1', 'running'))]), [held])
  const [joined] = joinTurns([held], [acts('It', step('1', 'done'), step('2', 'done'), step('3', 'running'))])
  assert.deepEqual([joined.answer, joined.steps.map((x) => x.status)], ['It', ['done', 'done', 'running']])
  // ADR-0163: a read takes the place of the list held here, except one from before the last steps, or before some went.
  const now = acts('It', step('2', 'done'))
  assert.deepEqual(joinTurns([acts('Let', step('1', 'done'))], [now]), [now])
  const all = ['s1', 's2', 's3'].map((id) => step(id, 'done'))
  const some = { ...acts('', ...all.slice(1)), stepsLeftOut: 1 }
  assert.deepEqual(joinTurns([some], [acts('', ...all)]), [some])
  assert.deepEqual(joinTurns([acts('', ...all)], [some]), [some])
  // What goes is what sideby says, however few there are; an event that waited for a read brings back nothing it left out.
  const [s1, s2, s3] = all
  const held3 = { steps: all, stepsLeftOut: 0 }
  assert.deepEqual(withStep({ steps: [s1, s2] }, { step: s3, oldest: 's2', stepsLeftOut: 1 }), {
    steps: [s2, s3],
    stepsLeftOut: 1,
  })
  assert.deepEqual(withStep(held3, { oldest: 's3', stepsLeftOut: 2 }), { steps: [s3], stepsLeftOut: 2 })
  assert.deepEqual(withStep(held3, { stepsLeftOut: 3 }), { steps: [], stepsLeftOut: 3 })
  assert.deepEqual(withStep(held3, { oldest: 's9', stepsLeftOut: 8 }), { steps: [], stepsLeftOut: 8 })
  const late = { step: s1, oldest: 's1', stepsLeftOut: 0 }
  assert.deepEqual(withStep(some, late, true), { steps: [s2, s3], stepsLeftOut: 1 })
})

test('why an account cannot answer comes from its code, from the words only without one', () => {
  assert.equal(reasonOf({ code: 'no-safe-way', why: 'not signed in' }), 'no-safe-way')
  assert.equal(reasonOf({ why: 'not signed in' }), 'not-signed-in')
  assert.equal(reasonOf({ why: 'something else' }), undefined)
})

test('a row stands for a session only with its account', () => {
  const session = { account: 'claude:work', accountLabel: 'work', sessionId: 's' }
  assert.equal(isRowOf({ account: 'work', sessionId: 's' }, session), true)
  assert.equal(isRowOf({ account: 'studio', sessionId: 's' }, session), false)
})

test('every text and every problem is there in both languages', () => {
  const { en, zh } = SIDE_TEXT
  assert.deepEqual(Object.keys(en), Object.keys(zh))
  assert.deepEqual(Object.keys(en.errors), Object.keys(zh.errors))
})

const session = (id, family, more) => ({
  account: `${family}:main`,
  accountLabel: `${family}:main`,
  family,
  sessionId: id,
  title: id,
  label: id,
  status: 'busy',
  cwd: '/repo/one',
  pid: process.pid,
  orcaTerminal: 'term_a',
  guessed: false,
  ...more,
})
const GONE = 2 ** 30
async function mount({ sessions, agent, agents = [], tab, side, onBridgeEvent, retryBridge, chats }) {
  let list = sessions
  main.setWorkerDepsForTest({
    readSessions: async () => (typeof list === 'function' ? list() : { sessions: list, error: null }),
    readOrcaCliAgents: async () => [],
    readOrcaChats: async () => (await chats?.()) ?? null,
    readTabs: async () => ({
      worktree: 'repo::/repo/one',
      activeTabId: 't',
      activeTabType: tab?.type ?? 'terminal',
      tabs: [
        {
          type: 'terminal',
          id: 't',
          terminal: 'term_a',
          isActive: true,
          parentLayout: {},
          ...tab,
          ...(agent ? { agentStatus: { agentType: agent, state: 'working' } } : {}),
        },
      ],
    }),
    ...(side ? { side } : {}),
    ...(onBridgeEvent ? { onBridgeEvent } : {}),
    ...(retryBridge ? { retryBridge } : {}),
    pollIntervalMs: 0,
  })
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'repo::/repo/one',
        branch: 'main',
        displayName: 'app',
        terminals: [{ id: 'term_a' }],
      },
      'agents.list': { agents },
    },
  })
  worker = await mountWorker(main, { host })
  await worker.request('sessions.list')
  return {
    front: async () => (await worker.request('sidechat.front')).session?.sessionId,
    whole: () => worker.request('sidechat.front'),
    soon: () => worker.request('sidechat.front', { soon: true }),
    now: (l) => (list = l),
  }
}

test('the session in front runs there, is of the AI Orca names and is the only one', async () => {
  const claude = session('c', 'claude')
  const codex = session('x', 'codex')
  const { front } = await mount({ sessions: [claude, codex], agent: 'claude' })
  assert.equal(await front(), 'c')
  await worker.deactivate()
  const turned = await mount({ sessions: [codex, claude], agent: 'claude' })
  assert.equal(await turned.front(), 'c')
  await worker.deactivate()
  const ended = await mount({ sessions: [{ ...claude, pid: GONE }, codex], agent: 'codex' })
  assert.equal(await ended.front(), 'x')
  await worker.deactivate()
  const two = await mount({ sessions: [claude, session('d', 'claude')], agent: 'claude' })
  assert.equal(await two.front(), undefined)
  await worker.deactivate()
  const stale = await mount({ sessions: [{ ...claude, pid: GONE }], agent: 'codex' })
  stale.now([codex])
  assert.equal(await stale.front(), 'x')
})

test('only a tab whose AI was looked for in vain is answered at once, until a session stands for it (ADR-0129)', async () => {
  const claude = session('c', 'claude')
  const { soon, front, now } = await mount({ sessions: [], agent: 'claude' })
  const nobody = { session: null, unsure: true }
  assert.deepEqual(await soon(), nobody)
  now([claude])
  assert.deepEqual(await soon(), { ...nobody, again: true })
  assert.equal(await front(), 'c')
  assert.equal((await soon()).session.sessionId, 'c')
  // WHY: where a listed program has ended, another one may have begun: that is not the same as last time.
  now([])
  await worker.request('sessions.refresh')
  assert.deepEqual(await soon(), nobody)
  now([{ ...claude, pid: GONE }])
  await worker.request('sessions.refresh')
  now([session('d', 'claude')])
  assert.equal((await soon()).session.sessionId, 'd')
  await worker.deactivate()
  // WHY: going to a known session and back is no reason to search for the unknown one again.
  const tab = { viewMode: 'chat', terminal: 'term_x' }
  const known = session('k', 'claude', { orcaTerminal: 'term_k' })
  const both = await mount({ sessions: [known], agent: 'claude', tab })
  assert.deepEqual(await both.soon(), nobody)
  tab.terminal = 'term_k'
  assert.equal((await both.soon()).session.sessionId, 'k')
  tab.terminal = 'term_x'
  assert.deepEqual(await both.soon(), { ...nobody, again: true })
})

test('a Chat in front is a session that runs there, of the AI Orca names', async () => {
  const current = { agentSessionId: 'c' }
  const claude = session('c', 'claude', { orcaSessionId: 'c' })
  const codex = session('x', 'codex')
  const chat = { viewMode: 'chat' }
  // WHY: the listing still calls the Claude that has ended the current one.
  const gone = await mount({
    sessions: [{ ...claude, pid: GONE }],
    agent: 'codex',
    tab: chat,
    agents: [current],
  })
  assert.equal(await gone.front(), undefined)
  gone.now([{ ...claude, pid: GONE }, codex])
  assert.equal(await gone.front(), 'x')
  await worker.deactivate()
  const named = { type: 'agent-session', agent: 'claude', sessionId: 'c', terminal: undefined }
  const own = await mount({ sessions: [codex, claude], tab: named })
  assert.equal(await own.front(), 'c')
  await worker.deactivate()

  // ADR-0150: Orca ends the program of a Chat that sat idle and keeps the Chat open, under the id Orca gave it.
  const idle = session('host-id', 'claude', { orcaSessionId: 'c', title: 'Cart' })
  const ended = async (sessions, tab, later = []) => {
    await worker.deactivate()
    const side = await mount({ sessions, tab })
    side.now(later)
    await worker.request('sessions.refresh')
    const [first, again] = [await side.whole(), await side.soon()]
    assert.deepEqual(first.session, again.session, 'the quick answer names the same one')
    assert.equal(first.unsure, again.unsure)
    return [first.session?.sessionId, first.session?.title, first.unsure]
  }
  const unsure = [undefined, undefined, true]
  assert.deepEqual(await ended([codex, idle], named, [codex]), ['host-id', 'Cart', undefined])
  assert.deepEqual(await ended([idle], named, [{ ...idle, pid: GONE }]), ['host-id', 'Cart', undefined])
  assert.deepEqual(await ended([codex], named, [codex]), unsure, 'never seen running here')
  assert.deepEqual(await ended([idle], { ...named, agent: 'codex' }), unsure, 'another AI than Orca names')
  assert.deepEqual(await ended([idle, { ...idle, sessionId: 'cleared' }], named), unsure, 'two of one Chat')
  assert.deepEqual(await ended([idle, { ...idle, account: 'claude:work' }], named), unsure, 'two accounts')
  assert.deepEqual(await ended([{ ...idle, guessed: true }], named), unsure)

  // WHY: Orca still names the session of a terminal whose AI has ended, and no AI there any more.
  const was = (id) => ({ agentStatus: { state: 'done', providerSession: { key: 'session_id', id } } })
  const over = { ...idle, pid: GONE }
  const other = session('p', 'pi', { orcaTerminal: 'term_a' })
  assert.deepEqual(await ended([over], was('host-id')), ['host-id', 'Cart', undefined])
  assert.deepEqual(await ended([over], was('other')), [undefined, undefined, undefined])
  assert.deepEqual(await ended([over, other], was('host-id'), [other]), unsure, 'another AI runs there now')
  assert.deepEqual(await ended([over], {}), [undefined, undefined, undefined], 'a plain terminal')
  assert.deepEqual(
    await ended([over], was('c')),
    [undefined, undefined, undefined],
    'the id of a Chat of Orca',
  )
  const there = { ...idle, account: 'claude:work', orcaTerminal: 'term_b' }
  assert.deepEqual(
    await ended([there, { ...idle, orcaTerminal: 'term_a' }], was('host-id'), [there]),
    [undefined, undefined, undefined],
    'the same id still runs in another place, for another Account',
  )
  // WHY: the Chat runs again, for another Account, before the next listing: a quick answer does not name the one before.
  await worker.deactivate()
  const woke = await mount({ sessions: [idle], tab: named })
  woke.now([])
  await worker.request('sessions.refresh')
  assert.equal((await woke.whole()).session.account, 'claude:main')
  woke.now([{ ...idle, account: 'claude:work' }])
  assert.equal((await woke.soon()).session.account, 'claude:work')
  // WHY: neither a listing that failed nor one read before this look says that the Chat does not run by now.
  const listing = (sessions, error = null) => ({ sessions, error })
  await worker.deactivate()
  const late = await mount({ sessions: [idle], tab: named })
  late.now([])
  await worker.request('sessions.refresh')
  assert.equal((await late.whole()).session.account, 'claude:main')
  late.now(() => listing([], 'failed'))
  assert.deepEqual(await late.whole(), { session: null, unsure: true })
  let read
  late.now(() => new Promise((r) => (read = () => r(listing([])))))
  const before = worker.request('sessions.refresh')
  await new Promise((r) => setImmediate(r))
  const looked = late.soon()
  await new Promise((r) => setImmediate(r))
  late.now([{ ...idle, account: 'claude:work' }])
  read()
  await before
  assert.equal((await looked).session.account, 'claude:work')
  // WHY: the listing under way saw the Chat for the first time, and its program has ended since.
  await worker.deactivate()
  let hold
  const first = await mount({ sessions: [], tab: named, chats: () => hold?.promise })
  await first.whole()
  hold = Promise.withResolvers()
  first.now([{ ...idle, pid: GONE }])
  const seen = worker.request('sessions.refresh')
  await new Promise((r) => setImmediate(r))
  const asked = first.soon()
  await new Promise((r) => setImmediate(r))
  hold.resolve(null)
  await seen
  assert.deepEqual(await asked, { session: null, unsure: true })
  assert.equal((await first.whole()).session.account, 'claude:main')
  assert.deepEqual(await ended([idle], { type: 'editor' }), [undefined, undefined, undefined])
})

test('the end of an old bridge leaves the answers of the new one alone', async () => {
  let tell
  let retried = 0
  const turn = { id: 't1', status: 'answering' }
  await mount({
    sessions: [],
    side: async (what) => ({
      ok: true,
      bridge: 2,
      data: what === 'ask' ? { chat: { id: 'c1' }, turn } : { chats: [] },
    }),
    onBridgeEvent: (fn) => {
      tell = fn
      return () => {}
    },
    retryBridge: () => retried++,
  })
  await worker.request('sidechat.ask', { session: 's', question: 'why?' })
  const lost = () => worker.posts.filter((p) => p.event === 'sidechat.lost').map((p) => p.payload)
  tell({ event: 'bridge.ended', bridge: 1 })
  await worker.request('sidechat.list', { again: true })
  assert.deepEqual([lost(), retried], [[], 0])
  tell({ event: 'bridge.ended', bridge: 2 })
  await worker.request('sidechat.list', { again: true })
  assert.deepEqual([lost(), retried], [[{ chats: ['c1'] }], 1])
  // ADR-0163: a step and an ask go on to the panels as they came; an ask of null is news too.
  const at = { chat: 'c1', turn: 't1' }
  const news = [
    {
      type: 'step',
      ...at,
      n: 1,
      step: { id: 's1', title: 'x', status: 'done' },
      oldest: 's1',
      stepsLeftOut: 0,
    },
    { type: 'step', ...at, n: 2, oldest: 's2', stepsLeftOut: 1 },
    { type: 'ask', ...at, n: 3, ask: null },
  ]
  for (const x of news) tell({ event: 'sidechat.progress', bridge: 2, ...x })
  await worker.request('sidechat.list', {})
  assert.deepEqual(
    worker.posts
      .filter((p) => p.event === 'sidechat.progress')
      .map((p) => JSON.parse(JSON.stringify(p.payload))),
    news,
  )
  const stage = { ...at, n: 4, at: 0, text: '', stage: 'thinking' }
  tell({ event: 'sidechat.progress', ...stage })
  assert.deepEqual(worker.posts.findLast((p) => p.event === 'sidechat.progress').payload, stage)
})

test('what a question and a refusal carry goes through the worker whole', async () => {
  const calls = []
  await mount({
    sessions: [],
    side: async (_what, params) => {
      calls.push(params)
      return { ok: false, code: 'login-needed', error: 'x', command: 'sideby login claude:work' }
    },
  })
  const files = [{ id: 'f1', name: 'a.png' }]
  const choice = {
    account: 'claude:work',
    effort: '',
    follow: true,
    remember: false,
    expect: { service: 'claude' },
    files,
    skills: [{ name: 'plan' }],
    draft: '0123456789abcdef',
    // ADR-0171: without them sideby would take a question that waited as one asked just now, and not judge it.
    after: { turn: 't1' },
    queued: 'fedcba9876543210',
  }
  const got = await worker.request('sidechat.ask', { chat: 'c1', question: 'why?', ...choice })
  assert.equal(got.command, 'sideby login claude:work')
  const about = { family: 'claude', for: 'claude:api' }
  await worker.request('sidechat.accounts', about)
  await worker.request('sidechat.stop', { chat: 'c1', turn: 't1' })
  assert.deepEqual(calls, [{ chat: 'c1', question: 'why?', ...choice }, about, { chat: 'c1', turn: 't1' }])
  calls.length = 0
  // WHY: sideby holds the limits, so a text over one must reach it whole; the revision is what lets a user replace one.
  const long = `What?${' '.repeat(110_000)}and more`
  const sent = [
    ['ask', { chat: 'c1', question: long, quotes: ['q'.repeat(3_000), 1] }],
    ['keep', { chat: 'c1', text: long, turns: ['t1'], rev: 0 }],
    ['keep', { chat: 'c1', clear: true, rev: 3 }],
    ['remove', { chat: 'c1', rev: 3 }],
    ['choose', { for: 'claude:work', account: 'claude:main', model: 'opus', effort: '' }],
    ['choose', { for: 'claude:work', follow: true }],
    ['attach', { id: 'f1', at: 45_000, data: 'QQ==', name: 'a.png', last: true }],
    ['attach', { id: 'f1', drop: true }],
    ['attach', { path: 'src/a.ts', session: 's', sessionAccount: 'claude:work' }],
    ['skills', { session: 's', sessionAccount: 'claude:work' }],
    ['files', { session: 's', sessionAccount: 'claude:work', q: 'a' }],
    ['draft', { id: 'd1', session: 's', sessionAccount: 'claude:work', question: 'so', files, skills: [] }],
    [
      'draft',
      {
        ...{ chat: 'c1', session: 's', sessionAccount: 'claude:work', question: 'and then?' },
        // ADR-0171: its id, the one it takes the place of, and how an ask would say who answers, so that sideby reads that itself.
        ...{
          next: true,
          queued: 'fedcba9876543210',
          replaces: '0123456789abcdef',
          follow: true,
          expect: { account: 'claude:work', tools: true },
        },
      },
    ],
    ['reply', { chat: 'c1', turn: 't1', ask: 'a1', allow: true, answers: { q1: { options: ['o1'] } } }],
    ['reply', { chat: 'c1', turn: 't1', ask: 'a1', allow: false }],
  ]
  for (const [name, params] of sent) await worker.request(`sidechat.${name}`, params)
  assert.deepEqual(
    JSON.parse(JSON.stringify(calls)),
    sent.map(([, params]) => params),
  )
  const huge = 'x'.repeat(200_001)
  const refused = [
    await worker.request('sidechat.ask', { chat: 'c1', question: huge }),
    await worker.request('sidechat.ask', { chat: 'c1', question: 'why?', quotes: [huge] }),
    await worker.request('sidechat.keep', { chat: 'c1', text: huge, rev: 0 }),
  ]
  assert.deepEqual(
    [refused.map((x) => x.code), calls.length],
    [['too-long', 'too-long', 'kept-too-long'], sent.length],
  )
})
