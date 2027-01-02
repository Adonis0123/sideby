import { expect, test } from 'claude-code/testing'

const ID = '61230c3d-0000-4000-8000-000000000000'
const OTHER = '9a8b7c6d-0000-4000-8000-000000000000'
const SESSIONS = {
  schemaVersion: 1,
  sessions: [
    {
      account: 'claude:work',
      family: 'claude',
      sessionId: ID,
      label: 'work · knip cleanup · 61230c3d',
      status: 'busy',
      cwd: '/demo/me/app',
      startedAt: '2026-10-20T09:00:00.000Z',
      updatedAt: '2026-10-20T09:00:00.000Z',
      guessed: false,
      reference: "work's session 61230c3d (knip cleanup)",
    },
    {
      account: 'claude:main',
      family: 'claude',
      sessionId: OTHER,
      label: 'main · docs · 9a8b7c6d',
      status: 'needs-you',
      cwd: '/demo/me/docs',
      startedAt: '2026-10-20T09:00:00.000Z',
      updatedAt: '2026-10-20T09:00:00.000Z',
      guessed: false,
      reference: "main's session 9a8b7c6d (docs)",
      run: {
        title: 'Docs pass',
        board: '/demo/state/boards/docs.html',
        url: 'file:///demo/state/boards/docs.html',
      },
    },
  ],
  problems: [],
}

const PLAN = {
  schemaVersion: 1,
  state: 'planned',
  sessionId: ID,
  from: 'claude:work',
  place: 'terminal',
  when: 'now',
  auto: 'codex:main',
  choices: [
    { ref: 'codex:main', label: 'cx', family: 'codex', kind: 'subscription', ok: true, usedPercent: 36 },
    { ref: 'claude:lab', label: 'ccl', family: 'claude', kind: 'subscription', ok: true, usedPercent: 40 },
    { ref: 'claude:deepseek', label: 'ccd', family: 'claude', kind: 'api', ok: true },
    { ref: 'grok:main', label: 'gk', family: 'grok', kind: 'subscription', ok: false, reason: 'expired' },
  ].map((c) => ({
    ...c,
    warnings: c.kind === 'api' ? ['paid'] : c.family === 'claude' ? ['same-ai'] : [],
  })),
}

const BAND = {
  plugin: 'sideby',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 4 },
} as const
const PANE = {
  plugin: 'sideby',
  component: 'Pane',
  requestId: 'sideby-sessions',
  props: {
    title: 'Sessions',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const HAND = { ...PANE, requestId: 'sideby-handover', props: { ...PANE.props, title: 'Hand over' } } as const

type On = Parameters<Parameters<typeof test>[1]>[1]

function engine(
  on: On,
  env: Record<string, string>,
  sideby:
    | { exitCode: number; stdout: string }
    | 'missing'
    | ((argv: readonly string[]) => { exitCode: number; stdout: string }),
) {
  const seen = {
    toasts: [] as string[],
    copied: [] as string[],
    runs: [] as string[][],
    open: false,
    now: Date.parse('2026-10-20T09:05:00.000Z'),
  }
  on('env.get', (_, e) => ({ value: env[e.name] }))
  on('session.id', () => ({ value: ID }))
  on('command.register', () => ({ value: { command: 'sessions' } }))
  on('ui.open', () => {
    seen.open = true
    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({
    value: seen.open
      ? [{ id: 'sideby-sessions', title: 'Sessions', isShown: true, isFocused: false, isPlaced: true }]
      : [],
  }))
  on('ui.toast', (_, e) => {
    seen.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.copy', (_, e) => {
    seen.copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('process.run', (_, e) => {
    seen.runs.push([...e.argv])
    if (sideby === 'missing') throw new Error('spawn sideby ENOENT')
    const answer = typeof sideby === 'function' ? sideby(e.argv) : sideby
    return { value: { ...answer, stderr: '' } }
  })
  on('clock.now', () => ({ value: seen.now }))
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  return seen
}

const SIDEBY_ENV = {
  SIDEBY_ACCOUNT: 'claude:work',
  SIDEBY_LABEL: 'work',
  HOME: '/demo/me',
  LANG: 'en_US.UTF-8',
}
const ANSWER = { exitCode: 0, stdout: JSON.stringify(SESSIONS) }
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))
const TURN = { answer: 'done', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' } as const

test('the band shows the Session Label of a session sideby started', async ($, on) => {
  const seen = engine(on, SIDEBY_ENV, ANSWER)
  await $.session.start({ cwd: '/demo/me/app', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /work/ }))?.text).toBe('work · knip cleanup · 61230c3d')
    await ui.unmount()
  }
  expect(seen.runs[0]).toEqual(['sideby', 'sessions', 'claude:work', '--json'])

  const asked = seen.runs.length
  const turnAfter = async (ms: number) => {
    seen.now += ms
    await $.turn.complete(TURN)
    await settle()
  }
  await turnAfter(60_000)
  expect(seen.runs.length).toBe(asked + 1)
  await turnAfter(60_000)
  await turnAfter(60_000)
  expect(seen.runs.length).toBe(asked + 1)
  await turnAfter(5 * 60_000)
  expect(seen.runs.length).toBe(asked + 2)
})

test('the band keeps looking every 30 s while the label still changes', async ($, on) => {
  const answers = ['work · app · 61230c3d', 'work · knip cleanup · 61230c3d']
  const seen = engine(on, SIDEBY_ENV, () => {
    const row = { ...SESSIONS.sessions[0], label: answers.shift() ?? 'work · knip cleanup · 61230c3d' }
    return { exitCode: 0, stdout: JSON.stringify({ ...SESSIONS, sessions: [row] }) }
  })
  await $.session.start({ cwd: '/demo/me/app', surface: 'terminal', isInteractive: true })
  await settle()
  for (let i = 0; i < 3; i++) {
    seen.now += 31_000
    await $.turn.complete(TURN)
    await settle()
  }
  expect(seen.runs.length).toBe(3)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /work/ }))?.text).toBe('work · knip cleanup · 61230c3d')
  await ui.unmount()
})

test("the band keeps the short label when sideby does not answer, adds the turn's output speed and passes every piece of the response on unchanged", async ($, on) => {
  const seen = engine(on, SIDEBY_ENV, 'missing')
  const usage = (output_tokens: number) => ({
    input_tokens: 10,
    output_tokens,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    model: 'claude-demo',
  })
  const steps: { tokens: number; ms: number; agentId?: string; serverMs?: number }[] = []
  on('turn.step', async function* (_, e) {
    const step = steps.shift()!
    yield { kind: 'text', index: 0, text: 'hello' } as const
    const startedAt = seen.now
    seen.now += step.ms
    const serverToolUses = step.serverMs
      ? [
          { id: 's1', name: 'advisor', input: {}, startedAt, endedAt: startedAt + step.serverMs },
          { id: 's2', name: 'advisor', input: {}, startedAt: startedAt + 500, endedAt: startedAt + 1500 },
        ]
      : []
    yield { kind: 'stop', stopReason: 'end_turn', usage: usage(step.tokens) } as const
    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'hello',
      toolUses: [],
      stopReason: 'end_turn',
      usage: usage(step.tokens),
      serverToolUses,
    }
  })
  await $.session.start({ cwd: '/demo/me/app', surface: 'terminal', isInteractive: true })

  const run = async (turnId: string, step: (typeof steps)[number]) => {
    steps.push(step)
    const chunks: unknown[] = []
    const stream = $.turn.step({
      turnId,
      index: 0,
      model: 'claude-demo',
      messageCount: 1,
      agentId: step.agentId,
    })
    let done: { usage: unknown } | undefined
    for (;;) {
      const r = await stream.next()
      if (r.done) {
        done = r.value
        break
      }
      chunks.push(r.value)
    }
    expect(chunks).toEqual([
      { kind: 'text', index: 0, text: 'hello' },
      { kind: 'stop', stopReason: 'end_turn', usage: usage(step.tokens) },
    ])
    expect(done?.usage).toEqual(usage(step.tokens))
  }
  const band = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const found = (await ui.find({ type: 'Text', text: /work/ }))?.text
    await ui.unmount()
    return found
  }

  expect(await band()).toBe('work · 61230c3d')
  await run('t1', { tokens: 20, ms: 100 })
  expect(await band()).toBe('work · 61230c3d')
  await run('t1', { tokens: 280, ms: 1900 })
  expect(await band()).toBe('work · 61230c3d · 150 tokens/s')
  await run('t1', { tokens: 5000, ms: 1000, agentId: 'a1' })
  await run('t2', { tokens: 600, ms: 10_000 })
  expect(await band()).toBe('work · 61230c3d · 60 tokens/s')
  await run('t3', { tokens: 300, ms: 5000, serverMs: 2000 })
  expect(await band()).toBe('work · 61230c3d · 100 tokens/s')
})

test('a session sideby did not start gets no band', async ($, on) => {
  engine(on, { HOME: '/demo/me' }, ANSWER)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return h(Text, null, 'engine')
  })
  await $.session.start({ cwd: '/demo/me/app', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  expect(await ui.find({ type: 'Text', text: /work/ })).toBeUndefined()
  await ui.unmount()
})

test('an arriving sideby Message raises a toast and goes on unchanged', async ($, on) => {
  const seen = engine(on, { ...SIDEBY_ENV, LANG: 'zh_CN.UTF-8' }, ANSWER)
  const delivered: string[] = []
  on('session.receive', (_, e) => {
    delivered.push(e.text)
    return { text: e.text }
  })
  await $.session.start({ cwd: '/demo/me/app', surface: 'terminal', isInteractive: true })

  const text = 'sideby message m1 from main · docs · 9a8b7c6d\nPlease review the plan.'
  await $.session.receive({ origin: { kind: 'peer' }, text })
  await $.session.receive({ origin: { kind: 'peer' }, text: 'an ordinary note' })
  await $.session.receive({ origin: { kind: 'unclassified' }, text })

  expect(seen.toasts).toEqual(['main · docs · 9a8b7c6d 发来一条消息'])
  expect(delivered).toEqual([text, 'an ordinary note', text])
})

test('/sessions opens a pane that copies a session for another AI', async ($, on) => {
  const seen = engine(on, SIDEBY_ENV, ANSWER)
  await $.session.start({ cwd: '/demo/me/app', surface: 'terminal', isInteractive: true })
  const ran = await $.command.run({ command: 'sessions' })
  expect(ran.text).toBe('Sessions pane opened.')
  expect(seen.open).toBe(true)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /knip/ }))?.text).toBe(
      '● work · knip cleanup · 61230c3d (this session)',
    )
    expect((await ui.find({ type: 'Text', text: /needs you/ }))?.text).toMatch(
      /^ {2}needs you · ~\/docs · .* · task: Docs pass$/,
    )
    await ui.press({ key: `ref-${OTHER}` })
    await ui.unmount()
  }
  expect(seen.copied).toEqual(["main's session 9a8b7c6d (docs)", "main's session 9a8b7c6d (docs)"])
})

test('/handover lists the accounts with their risk, runs the picked one, and leaves to the user what sideby keeps from an AI', async ($, on) => {
  let plan: object = PLAN
  const seen = engine(on, SIDEBY_ENV, (argv) => {
    const say = (exitCode: number, out: object) => ({ exitCode, stdout: JSON.stringify(out) })
    if (argv[2] !== 'handoff') return ANSWER
    if (argv.includes('--cancel')) return say(0, { state: 'cancelled', sessionId: ID })
    const to = argv[argv.indexOf('--to') + 1]
    if (!argv.includes('--to')) return say('problem' in plan ? 1 : 0, plan)
    if (to === 'claude:lab') return say(1, { error: 'the user can still pick it', code: 'ask-the-user' })
    return say(0, { state: 'requested', sessionId: ID, to, when: 'turn-end' })
  })
  await $.session.start({ cwd: '/demo/me/app', surface: 'terminal', isInteractive: true })
  const show = async (args?: string) => {
    const ran = await $.command.run({ command: 'handover', ...(args ? { args } : {}) })
    await settle()
    return { ran, ui: await $.ui.mount({ ...HAND, surface: 'terminal' }) }
  }

  const { ui } = await show()
  expect((await ui.find({ type: 'Text', text: /64% left/ }))?.text).toBe('Codex · 64% left')
  expect(await ui.find({ type: 'Text', text: /That risk is yours/ })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /Sign-in expired/ }))?.text).toBe(
    'Grok Build · Sign-in expired, sign in again first',
  )
  expect(await ui.find({ type: 'Text', text: /pay per request/ })).toBeUndefined()
  await ui.press({ key: 'api' })
  expect(await ui.find({ type: 'Text', text: /pay per request/ })).toBeDefined()
  await ui.press({ key: 'to-claude:lab' })
  await settle()
  expect(await ui.find({ type: 'Text', text: /run this in another terminal/ })).toBeDefined()
  await ui.press({ key: 'copy' })
  expect(seen.copied).toEqual([`sideby sessions handoff ${ID} --to claude:lab`])
  await ui.unmount()

  const direct = await show('codex:main')
  expect(seen.runs.at(-1)).toEqual([
    'sideby',
    'sessions',
    'handoff',
    ID,
    '--to',
    'codex:main',
    '--own-session',
    '--json',
  ])
  expect(await direct.ui.find({ type: 'Text', text: /Goes to codex:main when this turn ends/ })).toBeDefined()
  await direct.ui.press({ key: 'cancel' })
  await settle()
  expect(await direct.ui.find({ type: 'Text', text: /stays in its account/ })).toBeDefined()
  await direct.ui.unmount()

  // WHY: a plan with a problem exits 1, which is an answer and no failure.
  plan = {
    ...PLAN,
    choices: [],
    problem: { code: 'older-sideby', detail: 'd', command: `sideby sessions restart ${ID}` },
  }
  const stuck = await show()
  expect(await stuck.ui.find({ type: 'Text', text: /Restart it once/ })).toBeDefined()
  expect(await stuck.ui.find({ type: 'Text', text: /sessions restart/ })).toBeDefined()
  await stuck.ui.unmount()
})

test('the pane says what to do when sideby fails', async ($, on) => {
  engine(on, SIDEBY_ENV, {
    exitCode: 1,
    stdout: JSON.stringify({ schemaVersion: 1, error: 'Config is broken: fix it' }),
  })
  await $.session.start({ cwd: '/demo/me/app', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'sessions' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /broken/ }))?.text).toBe('Config is broken: fix it')
  await ui.unmount()
})

test('a skill named behind other text in a Chat comes with a note the user does not see', async ($, on) => {
  engine(on, { ...SIDEBY_ENV, CLAUDE_CONFIG_DIR: '/demo/me/.claude-work' }, ANSWER)
  const entered: { text: string; context: readonly string[] }[] = []
  on('command.list', () => ({
    value: [
      { name: 'review', description: '', source: 'user' },
      { name: 'ship', description: '', source: 'plugin' },
      { name: 'clear', description: '', source: 'builtin' },
    ],
  }))
  on('fs.exists', (_, e) => ({ value: e.path === '/demo/me/.claude-work/skills/ship/SKILL.md' }))
  on('prompt.submit', (_, e) => {
    entered.push({ text: e.text, context: e.context ?? [] })
    return { text: e.text }
  })
  const notes = async (text: string, more = {}) => {
    await $.prompt.submit({ text, origin: { kind: 'sdk' }, wait: false, ...more } as never)
    const got = entered.pop()!
    expect(got.text).toBe(text)
    return got.context.map((c) => `${/\/([\w:-]+)/.exec(c)?.[1]}${c.includes('/SKILL.md') ? ' by file' : ''}`)
  }
  expect(await notes('fix this /review ')).toEqual(['review'])
  expect(await notes('fix this /review /ship and /review')).toEqual(['review', 'ship'])
  expect(await notes('see /tmp, /clear and /unknown')).toEqual([])
  expect(await notes('看一下/review。再看 /usr/review')).toEqual(['review'])
  expect(await notes('用/ship。')).toEqual(['ship by file'])
  expect(await notes('/ship it', { command: { name: 'ship', args: 'it' } })).toEqual([])
  expect(await notes('/review /ship', { command: { name: 'review', args: '/ship' } })).toEqual([
    'ship by file',
  ])
  expect(await notes('fix this /review', { origin: { kind: 'composer' } })).toEqual([])
})
