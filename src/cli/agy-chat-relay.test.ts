import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { type AgyChatRelayOpts, type RelayLaunch, runAgyChatRelay } from './agy-chat-relay.ts'

const tick = () => new Promise((r) => setTimeout(r, 5))
const launchOf = (key: string): RelayLaunch => ({ key, args: [], env: {} })

function rig(over: Partial<AgyChatRelayOpts<RelayLaunch>> = {}) {
  const clientIn = new PassThrough()
  const clientOut = new PassThrough()
  const agy: Array<{ out: PassThrough; got: string[]; signals: string[]; leave: (code: number) => void }> = []
  const seen: string[] = []
  const bound: string[] = []
  clientOut.on('data', (c) => seen.push(...String(c).split('\n').filter(Boolean)))
  const done = runAgyChatRelay<RelayLaunch>({
    realAgy: 'agy',
    io: { err: () => {} },
    clientIn,
    clientOut,
    first: launchOf('agy:main'),
    choose: async (r) => ({ ok: true, launch: launchOf(r.kind === 'new' ? 'agy:002' : 'agy:main') }),
    settled: async (l) => {
      bound.push(l.key)
      return { ok: true }
    },
    graceMs: 20,
    eofMs: 20,
    spawnBackend: () => {
      const stdin = new PassThrough()
      const out = new PassThrough()
      let exit: (code: number | null, signal: NodeJS.Signals | null) => void = () => {}
      const one = {
        out,
        got: [] as string[],
        signals: [] as string[],
        leave: (code: number) => exit(code, null),
      }
      stdin.on('data', (c) => one.got.push(...String(c).split('\n').filter(Boolean)))
      agy.push(one)
      return {
        stdin,
        stdout: out,
        kill: (sig) => {
          one.signals.push(sig ?? 'SIGTERM')
          if (sig === 'SIGKILL') exit(null, sig)
        },
        onExit: (cb) => (exit = cb),
      }
    },
    ...over,
  })
  const ask = (id: number, method: string) =>
    clientIn.write(`${JSON.stringify({ id, method, params: {} })}\n`)
  const answer = (n: number, id: number, body: object = { result: {} }) =>
    agy[n]!.out.write(`${JSON.stringify({ id, ...body })}\n`)
  const ids = (lines: string[]) => lines.map((l) => JSON.parse(l).id)
  return { clientIn, clientOut, agy, seen, bound, done, ask, answer, ids }
}

test('a second session request waits for the first, and a replaced agy can neither speak nor end the Chat', async () => {
  const r = rig()
  r.ask(1, 'initialize')
  r.ask(2, 'session/resume')
  r.ask(3, 'session/new')
  r.ask(4, 'other')
  await tick()
  assert.deepEqual(r.ids(r.agy[0]!.got), [1, 2, 4])
  // WHY: the handshake was not answered before the restart, so Orca gets its answer from the second process.
  r.answer(0, 2, { error: { code: 1 } })
  await new Promise((res) => setTimeout(res, 40))
  assert.deepEqual(r.agy[0]!.signals, ['SIGTERM', 'SIGKILL'])
  r.answer(0, 99)
  r.answer(1, 1)
  await tick()
  assert.deepEqual(r.ids(r.agy[1]!.got), [1, 3])
  r.answer(1, 3)
  await tick()
  r.answer(0, 98)
  await new Promise((res) => setTimeout(res, 40))
  assert.deepEqual(r.bound, ['agy:002'])
  assert.deepEqual(r.ids(r.seen), [2, 1, 3])
  r.ask(5, 'session/prompt')
  await tick()
  assert.deepEqual(r.ids(r.agy[1]!.got), [1, 3, 5])
  r.agy[1]!.leave(0)
  assert.equal(await r.done, 0)
})

test('agy never outlives Orca, also when it ignores the end of input or the pipe breaks', async () => {
  const eof = rig()
  eof.clientIn.end()
  assert.equal(await eof.done, 143)
  assert.deepEqual(eof.agy[0]!.signals, ['SIGTERM', 'SIGKILL'])
  const broken = rig()
  broken.clientOut.destroy(new Error('EPIPE'))
  assert.equal(await broken.done, 1)
  assert.deepEqual(broken.agy[0]!.signals, ['SIGTERM', 'SIGKILL'])
  const refused = rig({ choose: async () => ({ ok: false, error: 'off' }) })
  refused.ask(1, 'session/new')
  assert.equal(await refused.done, 1)
  assert.deepEqual(refused.agy[0]!.signals, ['SIGTERM', 'SIGKILL'])
})
