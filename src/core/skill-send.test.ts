// ADR-0136: what must hold before sideby types a skill's call into a session, and that it types once at most.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { skillHostOf } from '../families/skill-hosts.ts'
import type { LiveSession } from './live-sessions.ts'
import type { ProcessInfo } from './live-sessions-procs.ts'
import type { ScreenState } from './orca-type.ts'
import { chipsFor, rankFollowUps } from './skill-follow-ups.ts'
import { addSkill, type SkillSendDeps, sendSkill } from './skill-send.ts'

const RULE = '─'.repeat(40)
const AT = '2026-01-02T03:04:05.000Z'
const claude = (input = '❯') => ['⏺ ok', RULE, input, RULE, '  ⏵⏵ auto mode on']
const codex = (input = '› Ask Codex to do anything') => ['• ok', input, '  model · ~/app']

const proc = (pid: number): ProcessInfo => ({ pid, ppid: 1, startMs: pid * 1000, command: 'host' })
const session = (over: Partial<LiveSession> = {}): LiveSession => ({
  account: 'claude:work',
  accountLabel: 'claude:work',
  family: 'claude',
  sessionId: 'a',
  title: 'Coupon field',
  label: 'claude:work · Coupon field · a',
  status: 'idle',
  lastReply: { text: 'Done.', at: AT },
  cwd: '/work/app',
  pid: 11,
  guessed: false,
  resumeCommand: '',
  reference: '',
  ...over,
})

interface World {
  sessions: LiveSession[]
  procs: ProcessInfo[]
  handles: Record<number, string>
  listed: string[]
  screen: string[]
  draft?: string
  agent?: string
  held?: boolean
}
const STARTED = { ok: true, result: { send: { accepted: true, prompt: { stages: ['turn_started'] } } } }

/** `later` changes the world once sideby holds the lock, so it is what the second look finds. */
function fake(
  over: Partial<World> = {},
  o: { later?: Partial<World>; answer?: unknown; after?: string[] } = {},
) {
  const w: World = {
    sessions: [session()],
    procs: [proc(11), proc(12)],
    handles: { 11: 'term_a' },
    listed: ['term_a'],
    screen: claude(),
    ...over,
  }
  const sent: string[][] = []
  const ok = (result: unknown) => ({ exitCode: 0, stdout: JSON.stringify({ ok: true, result }) })
  const deps: SkillSendDeps = {
    orca: {
      envVar: async (pid) => w.handles[pid],
      run: async (args) => {
        const verb = `${args[0]} ${args[1]}`
        if (verb === 'terminal list')
          return ok({ terminals: w.listed.map((handle) => ({ handle, tabId: 't', leafId: handle })) })
        if (verb === 'agent list') return ok({ agents: [{ paneKey: 't:term_a', state: w.agent }] })
        if (verb === 'terminal read')
          return ok({ terminal: { source: 'screen', tail: w.screen, draft: w.draft } })
        if (verb === 'terminal switch') return ok({})
        assert.equal(verb, 'terminal send')
        sent.push(args)
        if (o.after) w.screen = o.after
        if (o.answer === undefined) return { exitCode: 0, stdout: JSON.stringify(STARTED) }
        if (o.answer instanceof Error) throw o.answer
        const ended = (o.answer as { ok?: unknown }).ok === true ? 0 : 1
        return { exitCode: ended, stdout: JSON.stringify(o.answer) }
      },
    },
    sessions: async () => ({ listed: { sessions: w.sessions, problems: [] }, procs: w.procs }),
    invocation: async (_, name) => (name === 'review' ? '/review' : name === 'plan' ? '/plan' : undefined),
    lockTerminal: async () => {
      Object.assign(w, o.later)
      return w.held ? null : async () => {}
    },
    caller: { pid: 12, handle: 'term_caller' },
  }
  return { deps, sent }
}
const target = { sessionId: 'a', account: 'claude:work', since: AT }
const send = async (f: ReturnType<typeof fake>, apply = true, name = 'review') => {
  const [r] = await sendSkill(f.deps, { name, targets: [target], apply })
  return [r!.outcome, r!.reason, f.sent.length]
}

describe('sendSkill (ADR-0136)', () => {
  it('types the call and Enter once, in the session’s own terminal, and only with apply', async () => {
    const f = fake()
    assert.deepEqual(await send(f, false), ['planned', undefined, 0])
    assert.deepEqual(await send(f), ['sent', undefined, 1])
    assert.deepEqual(f.sent[0]!.slice(0, 7), [
      'terminal',
      'send',
      '--terminal',
      'term_a',
      '--text',
      '/review ',
      '--enter',
    ])
  })

  it('types nothing when a check fails, also one that fails only under the lock', async () => {
    const other = session({ sessionId: 'b', pid: 12 })
    const cases: [string, Partial<World>][] = [
      ['input-not-empty', { draft: 'half a thought' }],
      ['input-not-empty', { screen: claude('❯ half a thought') }],
      ['screen-unreadable', { screen: ['Do you want to proceed?', '❯ 1. Yes'] }],
      ['busy', { screen: ['✻ Thinking… (esc to interrupt)', ...claude()] }],
      ['busy', { sessions: [session({ status: 'busy' })] }],
      ['waits-for-you', { sessions: [session({ status: 'needs-you' })] }],
      ['guessed', { sessions: [session({ guessed: true })] }],
      ['not-in-orca', { listed: [] }],
      ['this-session', { handles: { 11: 'term_caller' }, listed: ['term_caller'] }],
      ['shared-terminal', { sessions: [session(), other], handles: { 11: 'term_a', 12: 'term_a' } }],
      ['changed', { sessions: [session({ lastReply: { text: 'New.', at: '2026-01-02T04:00:00.000Z' } })] }],
    ]
    for (const [reason, over] of cases) {
      assert.deepEqual(await send(fake(over), false), ['skipped', reason, 0], `plan: ${reason}`)
      const [outcome, why, n] = await send(fake({}, { later: over }))
      assert.deepEqual([outcome, n], ['skipped', 0], `under the lock: ${reason}`)
      if (reason !== 'this-session') assert.equal(why, reason)
    }
    const restarted = { procs: [{ ...proc(11), startMs: 5 }] }
    assert.deepEqual(await send(fake({}, { later: restarted })), ['skipped', 'changed', 0])
    assert.deepEqual(await send(fake({ held: true })), ['skipped', 'in-progress', 0])
    assert.deepEqual(await send(fake({ sessions: [] })), ['skipped', 'ended', 0])
    assert.deepEqual(await send(fake(), true, 'unknown-skill'), ['skipped', 'no-skill', 0])
    assert.deepEqual(await send(fake(), true, 'review; rm x'), ['skipped', 'no-skill', 0])
    const pi = fake({ sessions: [session({ family: 'pi' })] })
    assert.deepEqual(await send(pi), ['skipped', 'not-supported', 0])
  })

  it('asks Orca about a Host that gives no state, and sends only when it says the turn is done', async () => {
    const quiet = { sessions: [session({ family: 'codex', status: 'unknown' as const })], screen: codex() }
    assert.deepEqual(await send(fake({ ...quiet, agent: 'done' })), ['sent', undefined, 1])
    assert.deepEqual(await send(fake({ ...quiet, agent: 'working' })), ['skipped', 'busy', 0])
    assert.deepEqual(await send(fake({ ...quiet, agent: 'waiting' })), ['skipped', 'waits-for-you', 0])
    assert.deepEqual(await send(fake(quiet)), ['skipped', 'state-unknown', 0])
  })

  it('never sends twice: an unclear answer is reported, a refusal only when Orca says nothing was typed', async () => {
    const accepted = {
      ok: true,
      result: { send: { accepted: true, prompt: { stages: ['input_accepted'] } } },
    }
    const no = (code: string, more = {}) => ({ ok: false, error: { code, ...more } })
    const nothing = { data: { effectsApplied: false } }
    const cases: [unknown, string[] | undefined, unknown[]][] = [
      [new Error('timed out'), undefined, ['unconfirmed', 'no-answer', 1]],
      [no('internal_error'), undefined, ['unconfirmed', 'no-answer', 1]],
      [no('terminal_handle_stale', nothing), undefined, ['failed', 'send-failed', 1]],
      [no('agent_prompt_blocked', nothing), undefined, ['failed', 'waits-for-you', 1]],
      [accepted, claude(), ['sent', undefined, 1]],
      [accepted, claude('❯ /review'), ['unconfirmed', 'not-started', 1]],
      [accepted, ['nothing to see'], ['unconfirmed', 'no-answer', 1]],
    ]
    for (const [answer, after, want] of cases)
      assert.deepEqual(await send(fake({}, { answer, ...(after ? { after } : {}) })), want)
  })

  it('adds the call without Enter, also while it works or holds a draft, but never where it asks (ADR-0135)', async () => {
    const add = async (f: ReturnType<typeof fake>, name = 'review') => {
      const r = await addSkill(f.deps, { name, target: { sessionId: 'a', account: 'claude:work' } })
      return [r.outcome, r.reason ?? r.after, ...f.sent.map((a) => a[5])]
    }
    const f = fake()
    assert.deepEqual(await add(f), ['added', undefined, '/review '])
    assert.equal(f.sent[0]!.includes('--enter'), false)
    assert.deepEqual(await add(fake({ draft: 'half a thought' })), ['added', true, ' /review '])
    const busy = { sessions: [session({ status: 'busy' })], agent: 'working' }
    assert.deepEqual(await add(fake(busy)), ['added', undefined, '/review '])
    const working = (...screen: string[]) =>
      fake({ ...busy, screen: ['✻ Thinking… (esc to interrupt)', ...screen] })
    assert.deepEqual(await add(working(...claude('❯ hello'))), ['added', true, ' /review '])
    assert.deepEqual(await add(working(...claude())), ['added', undefined, '/review '])
    const moved: [string, Partial<World>][] = [
      ['changed', { procs: [{ ...proc(11), startMs: 5 }, proc(12)] }],
      ['changed', { sessions: [] }],
      ['not-in-orca', { handles: {} }],
      ['waits-for-you', { sessions: [session({ status: 'needs-you' })] }],
    ]
    for (const [reason, later] of moved) assert.deepEqual(await add(fake({}, { later })), ['skipped', reason])
    const cases: [string, Partial<World>][] = [
      ['waits-for-you', { sessions: [session({ status: 'needs-you' })] }],
      ['waits-for-you', { agent: 'waiting' }],
      ['screen-unreadable', { screen: ['Do you want to proceed?', '❯ 1. Yes'] }],
      ['not-in-orca', { listed: [] }],
      ['in-progress', { held: true }],
      ['ended', { sessions: [] }],
    ]
    for (const [reason, over] of cases) assert.deepEqual(await add(fake(over)), ['skipped', reason])
    assert.deepEqual(await add(fake(), 'review; rm x'), ['skipped', 'no-skill'])
    const stacked = fake()
    const stackedRes = await addSkill(stacked.deps, {
      names: ['plan', 'review', 'plan'],
      target: { sessionId: 'a', account: 'claude:work' },
    })
    assert.deepEqual(
      [stackedRes.outcome, stackedRes.text, stacked.sent[0]?.[5]],
      ['added', '/plan /review', '/plan /review '],
    )
    const stackedAfter = fake({ draft: 'half a thought' })
    const stackedAfterRes = await addSkill(stackedAfter.deps, {
      names: ['plan', 'review'],
      target: { sessionId: 'a', account: 'claude:work' },
    })
    assert.deepEqual(
      [stackedAfterRes.outcome, stackedAfterRes.after, stackedAfter.sent[0]?.[5]],
      ['added', true, ' /plan /review '],
    )
    for (const names of [
      ['plan', 'unknown-skill'],
      ['plan', 'review; rm x'],
      [],
      ['s1', 's2', 's3', 's4', 's5', 's6', 's7'],
    ]) {
      const bad = fake()
      const badRes = await addSkill(bad.deps, { names, target: { sessionId: 'a', account: 'claude:work' } })
      assert.deepEqual([badRes.outcome, badRes.reason, bad.sent.length], ['skipped', 'no-skill', 0])
    }
    assert.deepEqual(await add(fake({}, { answer: new Error('timed out') })), [
      'unconfirmed',
      'no-answer',
      '/review ',
    ])
  })

  it('knows an empty input on each Host’s own screen, and takes anything else for typed or unknown', () => {
    const grokTop = `  ╭${'─'.repeat(30)}╮`
    const grokEnd = `  ╰${'─'.repeat(20)} model ─╯`
    const cases: [string, ScreenState, string[]][] = [
      ['claude', 'empty', ['⏺ ok', `${RULE} My name ─`, '❯', RULE]],
      ['codex', 'empty', codex()],
      ['codex', 'unreadable', codex('›')],
      ['codex', 'unreadable', codex('› 1. Yes, proceed')],
      ['codex', 'busy', ['• Working (1s • esc to interrupt)', ...codex()]],
      ['grok', 'empty', [grokTop, '  │ ❯          │', grokEnd]],
      ['grok', 'typed', [grokTop, '  │ ❯          │', '  │   line two │', grokEnd]],
      ['grok', 'typed', [grokTop, '  │ ❯ half     │', grokEnd]],
      ['grok', 'busy', [grokTop, '  │ ❯          │', grokEnd, '  Shift+Tab:mode  │  Ctrl+c:cancel']],
      ['agy', 'empty', ['> /review', '  ok', RULE, '>', RULE, '? for shortcuts']],
      ['agy', 'empty', [RULE, '> Auto mode: edits auto-approved (shift+tab to cycle)', RULE]],
      ['agy', 'typed', [RULE, '>', '  line two', RULE]],
      ['agy', 'busy', ['⣽ Generating...', RULE, '>', RULE, 'esc to cancel']],
      ['agy', 'unreadable', ['Do you trust this project?', '> Yes', '  No']],
    ]
    for (const [family, want, lines] of cases)
      assert.equal(skillHostOf(family)!.box!(lines), want, `${family}: ${lines.join(' | ')}`)
  })
})

it('ranks follow-ups by count and age, and offers a session only what its AI can call (ADR-0136)', () => {
  const now = Date.parse('2026-02-01T00:00:00Z')
  const days = (n: number) => now - n * 86_400_000
  const ranked = rankFollowUps(
    [
      { at: days(0), later: new Map([['review', 2]]) },
      { at: days(30), later: new Map([['ship', 3]]) },
      {
        at: days(60),
        later: new Map([
          ['ship', 1],
          ['other', 9],
        ]),
      },
    ],
    new Set(['review', 'ship', 'plan']),
    now,
  )
  assert.deepEqual(
    ranked.map((r) => [r.name, r.count, r.score]),
    [
      ['review', 2, 2],
      ['ship', 4, 1.75],
    ],
  )
  const skill = (name: string, more = {}) => ({
    name,
    manual: false,
    aiOnly: false,
    inProject: false,
    origins: [],
    families: { claude: { state: 'listed' as const, invocation: `/${name}` } },
    ...more,
  })
  const list = [
    skill('ship'),
    skill('plan', { moments: ['returned'] }),
    skill('idle'),
    skill('review', { families: { claude: { state: 'off', why: 'scope', invocation: '/review' } } }),
  ]
  assert.deepEqual(
    chipsFor(list, 'claude', ranked).map((x) => [x.call, x.count]),
    [
      ['/ship', 4],
      ['/plan', 0],
    ],
  )
  assert.deepEqual(chipsFor(list, 'codex', ranked), [])
  assert.deepEqual(chipsFor([skill('idle')], 'claude', []), [], 'nothing is made up')
})
