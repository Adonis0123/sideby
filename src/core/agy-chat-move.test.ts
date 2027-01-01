import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { type FakeHome, fakeHost, withFakeHome } from '../../testing/index.ts'
import { createRuntime, type Runtime } from '../runtime.ts'
import { type AgyChatDeps, agyChatPlan, findAgyChat, moveAgyChat } from './agy-chat-move.ts'
import { orcaChatBindingWas, readOrcaChatBinding, rebindOrcaChat } from './orca-chat-bindings.ts'
import { readOutcomes } from './session-handoff.ts'

const CHAT = 'f8fc6efe-2222-4222-8222-222222222222'
const PID = 5101
const LIMITED = '\u26a0 Individual quota reached. Resets in 3h.'

interface World {
  state: string
  failed: boolean
  used: number
  /** ADR-0174: what Antigravity answers when it is asked now; the kept Quota can be older than the limit. */
  usedNow?: number
  says: string
  alive: boolean
  shared: boolean
  blind: boolean
  stays: boolean
  name: string
  failedAt: number
  /** ADR-0174: how much Orca's first list and the process say of themselves. */
  quiet?: boolean
  nameless?: boolean
  runsIn?: string
  /** ADR-0174: what Orca's first list says from the moment the old process has ended. */
  after?: string
  usedIn?: Record<string, number>
  more: { pid: number; ppid?: number; command: string; account?: string }[]
}

async function machine(h: FakeHome, o: Partial<World> = {}) {
  const w: World = {
    state: 'done',
    failed: false,
    used: 40,
    says: 'All done.',
    alive: true,
    shared: false,
    blind: false,
    stays: false,
    runsIn: 'agy:main',
    name: 'agy --add-dir /my work acp --help me acp',
    failedAt: Date.now() - 1000,
    more: [],
    ...o,
  }
  await fakeHost(h, 'agy')
  for (const dir of ['antigravity-cli', 'antigravity-cli-work', 'antigravity-cli-lab']) {
    await h.write(`.gemini/${dir}/settings.json`, '{}')
    await h.write(`.gemini/${dir}/antigravity-oauth-token`, 'fake')
  }
  const agents = async (args: readonly string[]) => {
    const result =
      args[0] === 'worktree'
        ? {
            worktrees: [
              {
                agents: [
                  {
                    orcaSessionId: CHAT,
                    state: w.state,
                    stateStartedAt: w.failedAt,
                    updatedAt: Date.now() - 1000,
                    mainAgent: { outcome: w.failed ? 'failure' : 'success' },
                  },
                ],
              },
            ],
          }
        : {
            agents: [
              {
                orcaSessionId: CHAT,
                kind: 'chat',
                agent: 'antigravity',
                ...(w.quiet ? {} : { state: w.alive ? w.state : (w.after ?? w.state) }),
                title: 'Release notes',
                lastAssistantMessage: w.failed ? null : w.says,
              },
            ],
          }
    return { exitCode: 0, stdout: JSON.stringify({ ok: true, result }) }
  }
  const rt: Runtime = await createRuntime({
    env: { ...h.env, HOME: h.home },
    orcaShim: { orcaAgents: agents },
  })
  rt.quota = async (account, opts) => ({
    status: 'ok',
    source: 'test',
    observedAt: new Date().toISOString(),
    windows: [
      {
        name: 'Gemini Models',
        label: '5h',
        windowMinutes: 300,
        usedPercent: w.usedIn?.[account.ref] ?? (opts?.fetch === 'never' ? w.used : (w.usedNow ?? w.used)),
        resetsAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    ],
  })
  const refs = (await rt.accounts()).filter((a) => a.family === 'agy').map((a) => a.ref)
  const status = await rt.orcaStatus()
  rt.orcaStatus = async () => ({
    ...status,
    shim: { ...status.shim, active: true },
    orca: { ...status.orca, orcaManagedConflict: false, chatAgySignedOut: false },
  })
  const ended: number[] = []
  const sent: string[] = []
  const deps: AgyChatDeps = {
    procs: {
      // WHY: as Orca does it: its launcher, and the Chat's program below it.
      processes: async () =>
        [
          { pid: 2, ppid: 1, command: '/Applications/Orca.app/Contents/MacOS/orca-provider-exec --fd 7' },
          ...(w.alive ? [{ pid: PID, ppid: 2, command: w.name }] : []),
          ...w.more.map((p) => ({ ppid: 2, ...p })),
        ].map((p) => ({ ...p, startMs: Date.now() - 60_000 })),
      envVar: async (pid, name) => {
        if (w.blind) throw new Error('not allowed')
        if (w.nameless) return undefined
        if (pid === PID && name === 'SIDEBY_ACCOUNT' && w.runsIn) return w.runsIn
        const env: Record<string, string> = {
          ORCA_AGENT_SESSION_ID: CHAT,
          ORCA_STRUCTURED_SESSION: '1',
          ...(w.more.find((p) => p.pid === pid)?.account
            ? { SIDEBY_ACCOUNT: w.more.find((p) => p.pid === pid)!.account! }
            : {}),
          ...(w.shared ? { ORCA_SHARED_TOOL_PROCESS_PROVIDER: 'antigravity' } : {}),
        }
        return env[name]
      },
      openFiles: async () => [],
      orcaAgents: agents,
    },
    end: (pid) => {
      ended.push(pid)
      if (!w.stays) w.alive = false
    },
    endMs: 400,
    sendChat: async (_chat, text) => {
      sent.push(text)
      return true
    },
  }
  const look = () => findAgyChat(rt, CHAT, deps)
  const move = async (byUser = true, to = refs[1]!) => moveAgyChat(rt, await look(), { to, byUser }, deps)
  const binding = () => readOrcaChatBinding(rt.paths.stateDir, CHAT, 'agy')
  const was = () => orcaChatBindingWas(rt.paths.stateDir, CHAT)
  // WHY: the move reads the accounts for seconds, and everything can change meanwhile.
  const meanwhile = (change: () => unknown) => {
    const real = rt.handoffChoices
    rt.handoffChoices = async (...args) => {
      const out = await real(...args)
      await change()
      return out
    }
  }
  return { rt, deps, w, refs, ended, sent, binding, was, look, move, meanwhile }
}

describe('moving an Antigravity Chat to another Account (ADR-0174)', () => {
  it('binds it, ends the old process, and goes on by itself only where the Quota stopped it', async () => {
    const cases: [Partial<World>, boolean][] = [
      [{ failed: true, used: 100 }, true],
      [{ failed: true, usedNow: 100 }, true],
      [{ used: 100 }, false],
      [{ says: 'All done.' }, false],
      [{ says: `The RESOURCE_EXHAUSTED test passes now: ${LIMITED}` }, false],
      [{ failed: true }, false],
    ]
    for (const [o, goesOn] of cases)
      await withFakeHome(async (h) => {
        const m = await machine(h, o)
        const plan = await agyChatPlan(m.rt, await m.look(), m.deps)
        assert.equal(plan.problem, undefined, JSON.stringify(plan.problem))
        assert.equal(Boolean(plan.continues), goesOn && o.used === 100, JSON.stringify(o))
        assert.ok(plan.choices.every((c) => c.family === 'agy' && c.ref !== plan.from))
        assert.ok(plan.choices.find((c) => c.ok)?.warnings.includes('same-ai'))
        const r = await m.move()
        assert.equal(await m.binding(), m.refs[1])
        assert.deepEqual(m.ended, [PID])
        assert.deepEqual(m.sent, goesOn ? ['Continue where you left off.'] : [])
        assert.equal(r.when, goesOn ? 'now' : 'next-message')
        const [out] = await readOutcomes(m.rt.paths.stateDir, new Date())
        assert.deepEqual([out?.state, out?.next], ['done', goesOn ? undefined : 'message'])
      })
  })

  it('sends nothing when the Chat answered, or failed at something else, while it was moved', async () => {
    for (const then of [{ failed: false }, { failedAt: Date.now() }])
      await withFakeHome(async (h) => {
        const m = await machine(h, { failed: true, used: 100 })
        const end = m.deps.end!
        m.deps.end = (pid) => {
          end(pid)
          Object.assign(m.w, then)
        }
        assert.equal((await m.move()).when, 'next-message')
        assert.deepEqual(m.sent, [])
      })
  })

  it('puts back exactly what was there when the old process does not end', async () => {
    for (const bound of [true, false])
      await withFakeHome(async (h) => {
        const m = await machine(h, { stays: true })
        const from = (await m.rt.accounts()).find((a) => a.ref === m.refs[0])!
        if (bound) await rebindOrcaChat(m.rt.paths.stateDir, CHAT, from, undefined, new Date())
        const was = await m.was()
        assert.equal(Boolean(was.shard), bound)
        await assert.rejects(m.move(), { code: 'did-not-exit' })
        assert.deepEqual(await m.was(), was)
        assert.deepEqual(m.sent, [])
      })
  })

  it('keeps an Account the user chose meanwhile, and its process', async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h)
      const third = (await m.rt.accounts()).find((a) => a.ref === m.refs[2])!
      m.meanwhile(() => rebindOrcaChat(m.rt.paths.stateDir, CHAT, third, undefined, new Date()))
      await assert.rejects(m.move(), { code: 'changed' })
      assert.deepEqual([m.ended, await m.binding()], [[], third.ref])
    })
    await withFakeHome(async (h) => {
      const m = await machine(h, { stays: true })
      const third = (await m.rt.accounts()).find((a) => a.ref === m.refs[2])!
      let chosen: Promise<unknown> | undefined
      m.deps.end = () => {
        chosen = rebindOrcaChat(m.rt.paths.stateDir, CHAT, third, m.refs[1], new Date()).then((r) => {
          m.w.alive = false
          m.w.more = [{ pid: 5202, command: 'agy acp', account: third.ref }]
          return r
        })
      }
      await assert.rejects(m.move(), { code: 'changed' })
      assert.equal((await readOutcomes(m.rt.paths.stateDir, new Date()))[0]?.state, 'failed')
      assert.deepEqual(await chosen, { ok: true })
      assert.equal(await m.binding(), third.ref)
    })
  })

  it("ends only Orca's own process of the Chat, and none that began to work meanwhile", async () => {
    const tasks = (ppid: number) => [
      { pid: 5203, ppid, command: 'agy --prompt build' },
      { pid: 5204, ppid, command: 'agy' },
    ]
    const asks = { pid: 5206, command: 'agy --prompt-interactive Explain acp setup' }
    for (const alive of [true, false])
      await withFakeHome(async (h) => {
        const m = await machine(h, { alive, more: alive ? [...tasks(1), { ...asks, ppid: PID }] : tasks(1) })
        await m.move()
        assert.deepEqual([m.ended, await m.binding()], [alive ? [PID] : [], m.refs[1]])
      })
    await withFakeHome(async (h) => {
      const m = await machine(h, { alive: false, more: [{ ...asks, ppid: 1 }] })
      await assert.rejects(m.move(), { code: 'cannot-tell' })
      assert.deepEqual([m.ended, await m.binding()], [[], null])
    })
    for (const gone of [false, true])
      await withFakeHome(async (h) => {
        const m = await machine(h)
        m.deps.end = (pid) => {
          m.ended.push(pid)
          Object.assign(m.w, { alive: false, state: 'working', more: [{ pid: 5205, command: 'agy acp' }] })
          if (gone)
            m.deps.procs!.orcaAgents = async () => {
              throw new Error('Orca was closed')
            }
        }
        await assert.rejects(m.move(), { code: 'did-not-exit' })
        assert.deepEqual([m.ended, await m.binding()], [[PID], null])
        assert.equal((await readOutcomes(m.rt.paths.stateDir, new Date()))[0]?.state, 'failed')
      })
  })

  it('changes nothing while it works, waits, shares its process or cannot be seen, nor for an AI', async () => {
    const cases: [string, Partial<World>, boolean][] = [
      ['working', { state: 'working' }, true],
      ['waiting-for-answer', { state: 'waiting' }, true],
      ['waiting-for-answer', { state: 'blocked' }, true],
      ['cannot-hand-over', { shared: true }, true],
      ['cannot-tell', { name: '/opt/other-name' }, true],
      ['ask-the-user', {}, false],
    ]
    for (const late of [false, true])
      for (const [code, change, byUser] of cases)
        await withFakeHome(async (h) => {
          if (late && !byUser) return
          const m = await machine(h, late ? {} : change)
          if (late) m.meanwhile(() => Object.assign(m.w, change))
          await assert.rejects(m.move(byUser), { code }, `${code} ${late}`)
          assert.deepEqual([m.ended, m.sent], [[], []])
          assert.equal(await m.binding(), null)
          assert.deepEqual(await readOutcomes(m.rt.paths.stateDir, new Date()), [])
        })
  })

  it('never says done while sideby cannot read the process that may still answer', async () => {
    for (const name of ['agy acp', '/opt/other-name acp'])
      await withFakeHome(async (h) => {
        const m = await machine(h)
        const pid = process.pid
        m.deps.procs!.processes = async () => [{ pid, ppid: 2, startMs: Date.now() - 60_000, command: name }]
        m.w.blind = true
        await assert.rejects(m.move(), { code: 'cannot-tell' })
        assert.equal(await m.binding(), null)
      })
  })

  it('believes the list that says it works, and counts the Quota of the Account it runs in', async () => {
    for (const state of ['working', 'blocked'])
      await withFakeHome(async (h) => {
        const m = await machine(h, { quiet: true })
        m.meanwhile(() => Object.assign(m.w, { state }))
        await assert.rejects(m.move())
        assert.deepEqual([m.ended, await m.binding()], [[], null])
      })
    for (const limited of [false, true])
      await withFakeHome(async (h) => {
        const m = await machine(h, { failed: true })
        const spare = (await m.rt.accounts()).find((a) => a.ref === m.refs[2])!
        await rebindOrcaChat(m.rt.paths.stateDir, CHAT, spare, undefined, new Date())
        const [runs, bound] = limited ? [100, 15] : [15, 100]
        Object.assign(m.w, { runsIn: m.refs[0], usedIn: { [m.refs[0]!]: runs, [spare.ref]: bound } })
        assert.equal((await m.move()).when, limited ? 'now' : 'next-message')
        assert.equal(m.sent.length, limited ? 1 : 0)
      })
  })

  it('does not tell a Chat to go on that began another turn, or whose Account it does not know', async () => {
    const own = { failed: true, used: 100 }
    for (const [o, goesOn] of [
      [own, true],
      [{ ...own, after: 'working' }, false],
      [{ ...own, after: 'waiting' }, false],
      [{ ...own, runsIn: '' }, false],
    ] as [Partial<World>, boolean][])
      await withFakeHome(async (h) => {
        const m = await machine(h, o)
        await m.move()
        assert.equal(m.sent.length, goesOn ? 1 : 0, JSON.stringify(o))
      })
  })

  it("keeps Orca's id of a Chat with no process out of its session id", async () => {
    await withFakeHome(async (h) => {
      const m = await machine(h, { alive: false })
      await m.move()
      const [out] = await readOutcomes(m.rt.paths.stateDir, new Date())
      assert.deepEqual([out?.state, out?.sessionId, out?.chat], ['done', undefined, CHAT])
      assert.deepEqual(m.ended, [])
    })
  })

  // WHY: everything here is read over seconds while the user and the Chat go on. So each kind of change is made at every
  // single look, and whatever comes out, nobody's work is ended and no choice of the user is lost.
  it('ends no work, keeps every choice and leaves nothing half done, whenever something changes', async () => {
    const kinds = ['works', 'asks', 'answers', 'fails-otherwise', 'third', 'closed'] as const
    const run = async (kind: (typeof kinds)[number] | 'nothing', at: number) => {
      let looks = 0
      await withFakeHome(async (h) => {
        const m = await machine(h, { failed: true, used: 100 })
        const third = (await m.rt.accounts()).find((a) => a.ref === m.refs[2])!
        let chosen = false
        let closed = false
        // WHY: kept, since the code under test may catch what is thrown inside it.
        const wrong: string[] = []
        m.deps.endMs = 160
        const change = async () => {
          if (kind === 'works') m.w.state = 'working'
          if (kind === 'asks') m.w.state = 'waiting'
          if (kind === 'answers') m.w.failed = false
          if (kind === 'fails-otherwise') Object.assign(m.w, { failedAt: Date.now() + 5, used: 10 })
          if (kind === 'closed') closed = true
          if (kind === 'third') {
            const held = (await m.binding()) ?? undefined
            const r = await rebindOrcaChat(m.rt.paths.stateDir, CHAT, third, held, new Date())
            chosen = r.ok
            if (chosen && !m.w.alive) m.w.more = [{ pid: 5301, command: 'agy acp', account: third.ref }]
          }
        }
        const look = async () => {
          if (++looks === at) await change()
        }
        const looked =
          <A extends unknown[], R>(real: (...a: A) => Promise<R>) =>
          async (...a: A): Promise<R> => {
            await look()
            return real(...a)
          }
        const { processes, orcaAgents } = m.deps.procs!
        m.deps.procs!.processes = looked(processes)
        m.deps.procs!.orcaAgents = async (...a) => {
          await look()
          if (closed) throw new Error('Orca was closed')
          return orcaAgents!(...a)
        }
        const { handoffChoices, quota, orcaRebindApply } = m.rt
        m.rt.handoffChoices = looked(handoffChoices)
        m.rt.quota = looked(quota)
        m.rt.orcaRebindApply = looked(orcaRebindApply)
        const end = m.deps.end!
        const why = `${kind} at ${at}`
        m.deps.end = (pid) => {
          if (['working', 'waiting'].includes(m.w.state)) wrong.push('ended a Chat at work')
          if (pid !== PID || chosen) wrong.push('ended what the user chose')
          end(pid)
        }
        const send = m.deps.sendChat!
        m.deps.sendChat = async (...a) => {
          if (!m.w.failed || m.w.used !== 100 || chosen) wrong.push('sent what nobody asked for')
          return send(...a)
        }
        // WHY: every surface says which Account its list showed, so a choice made before this is seen too.
        const seen = { from: m.refs[0]! }
        const move = async () =>
          moveAgyChat(m.rt, await m.look(), { to: m.refs[1]!, byUser: true, seen }, m.deps)
        const moved = await move().then(
          () => true,
          () => false,
        )
        assert.deepEqual(wrong, [], why)
        assert.equal(await m.binding(), chosen ? third.ref : moved ? m.refs[1] : null, why)
        for (const o of await readOutcomes(m.rt.paths.stateDir, new Date()))
          assert.equal(o.state, moved ? 'done' : 'failed', why)
      })
      return looks
    }
    const looks = await run('nothing', 0)
    assert.ok(looks > 8, `${looks} looks`)
    for (const kind of kinds) await Promise.all(Array.from({ length: looks }, (_, n) => run(kind, n + 1)))
  })
})
