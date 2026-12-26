// ADR-0136: what must hold before sideby types a skill's call into a session, and that it types once at most.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { skillHostOf } from '../families/skill-hosts.ts'
import type { LiveSession } from './live-sessions.ts'
import type { ProcessInfo } from './live-sessions-procs.ts'
import type { ScreenState } from './orca-type.ts'
import { chipsFor, rankFollowUps } from './skill-follow-ups.ts'
import { holdSkill, type SkillSendDeps, sendSkill, typedSkill } from './skill-send.ts'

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

  it('gives the text for the terminal in front, and none where a letter could answer a question (ADR-0139)', async (t) => {
    t.mock.timers.enable({ apis: ['Date'] })
    let free = true
    const lockTerminal = async () => {
      if (!free) return null
      free = false
      return async () => {
        free = true
      }
    }
    const { invocation } = fake().deps
    const hold = (screen: string[], draft?: string, more = {}) => {
      const seen = { source: 'screen', tail: screen, draft }
      const at = { name: 'review', terminal: 'term_a', family: 'claude', screen: seen, ...more }
      return holdSkill({ invocation, lockTerminal }, at)
    }
    const typed = (yes: boolean) => typedSkill({ terminal: 'term_a', typed: yes })
    const busy = ['✻ Thinking… (esc to interrupt)', ...claude()]
    const texts: [string, string[], string?, object?][] = [
      ['/review ', busy],
      [' /review ', claude(), 'fix the header'],
      [' /review', codex('›'), 'fix the header', { family: 'codex' }],
      ['/review', codex(), undefined, { family: 'codex' }],
    ]
    for (const [text, screen, draft, more] of texts) {
      assert.deepEqual(await hold(screen, draft, more), { text })
      assert.deepEqual(await hold(claude()), { reason: 'in-progress' }, 'the lock is held until it is typed')
      await typed(false)
    }
    await hold(claude())
    await typed(true)
    assert.deepEqual(await hold(claude('❯ fix the')), { text: '/review ' }, 'the screen does not show it yet')
    await typed(false)
    assert.deepEqual(await hold(codex(), undefined, { family: 'codex' }), { text: ' /review' })
    await typed(false)
    t.mock.timers.tick(250)
    const inCodex = { family: 'codex' }
    const own: [string, string[], string?, object?][] = [
      ['/review ', claude(), 'fix /review'],
      ['/review ', claude('❯ fix /review')],
      [' /review', codex('› fix /review'), undefined, inCodex],
      [' /review ', ['❯ fix /review', ...claude('❯ now this')]],
      [' /review ', claude(), '/review\nabc'],
      ['/review ', claude(), 'abc\n/review'],
      [' /review ', [RULE, '❯ /review', '  a · b', RULE, '  manual mode on']],
      ['/review ', [RULE, '❯ abc', '  /review', RULE, '  manual mode on']],
      [' /review', ['› /review', '  abc', '  model · ~/app'], undefined, inCodex],
      [' /review', ['› /review', '  abc or a line of its own'], undefined, inCodex],
    ]
    for (const [text, screen, draft, more] of own) {
      const why = `the last line decides: ${screen.join(' | ')} ${draft}`
      assert.deepEqual(await hold(screen, draft, more), { text }, why)
      await typed(false)
    }

    const cases: [string, string[], object?][] = [
      ['screen-unreadable', ['Do you want to proceed?', '❯ 1. Yes']],
      ['screen-unreadable', claude(), { screen: { source: 'stream', tail: claude() } }],
      ['no-skill', claude(), { name: 'review; rm x' }],
      ['no-skill', claude(), { name: 'unknown' }],
      ['not-supported', claude(), { family: 'pi' }],
    ]
    for (const [reason, screen, more] of cases) {
      assert.deepEqual(await hold(screen, undefined, more), { reason })
      assert.equal(free, true, 'nothing stays locked')
    }
  })

  it('knows an empty input on each Host’s own screen, and takes anything else for typed or unknown', () => {
    const grokTop = `  ╭${'─'.repeat(30)}╮`
    const grokEnd = `  ╰${'─'.repeat(20)} model ─╯`
    const cases: [string, ScreenState, string[]][] = [
      ['claude', 'empty', ['⏺ ok', `${RULE} My name ─`, '❯', RULE]],
      ['codex', 'empty', codex()],
      ['codex', 'unreadable', codex('›')],
      ['codex', 'empty', [RULE, '› Ask Codex to do anything', RULE, '  model · ~/app']],
      ['codex', 'typed', [RULE, '› Ask Codex to do anything', '', '  a draft', RULE, '  model · ~/app']],
      ['codex', 'typed', ['› Ask Codex to do anything', '  a draft', '', '  model · ~/app']],
      ['codex', 'typed', [RULE, '› Ask Codex to do anything', '  a · b', '  c', RULE, '  model · ~/app']],
      ['codex', 'typed', ['› Ask Codex to do anything', '  a · b', '  model · ~/app']],
      ['codex', 'typed', [RULE, '› Ask Codex to do anything', '  ⠓⠑⠇⠇⠕', RULE, '  model · ~/app']],
      ['codex', 'typed', ['› Ask Codex to do anything', '  ⠓⠑⠇⠇⠕', '  model · ~/app']],
      [
        'codex',
        'typed',
        ['› tdd  [Skill] Test first', '  enter insert · esc close', RULE, '› $tdd', RULE, '  model'],
      ],
      ['codex', 'empty', ['⠁  ⠈', '›⠁Ask Codex to do anything   ⠈  ⠂', '   ⢀⠐    ⠄', '  model · ~/app']],
      ['codex', 'typed', codex('› fix it')],
      ['codex', 'unreadable', codex('› 1. Yes, proceed')],
      ['codex', 'unreadable', ['› latte (current)', '', '  enter select · esc back']],
      ['codex', 'unreadable', ['› fix it', '• ok', '  No sessions yet', ' enter resume', ' esc exit']],
      ['codex', 'unreadable', ['› permit', '• ok', '  Limits:  none', '  ←/→ tabs · c copy all · esc close']],
      ['codex', 'unreadable', [...codex(), '  Find: ship', '  No matches · full transcript · esc cancel']],
      ['codex', 'unreadable', ['› fix it', '  model · ~/app', 'zsh: killed     codex', '➜  app']],
      ['codex', 'unreadable', [...codex('› fix it'), '  reverse-i-search:']],
      ['codex', 'empty', [...codex(), '  esc again to edit previous message']],
      ['claude', 'typed', [RULE, '❯ 1. first', '  2. then', RULE]],
      ['claude', 'unreadable', [RULE, '❯ 1. Yes', '  2. No', '  esc to cancel']],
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
