import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { it } from 'node:test'
import { diffSnapshots, type FakeHome, fakeHost, snapshot, withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { UserError } from './errors.ts'
import { getSide, keepSide, removeSide, type SideChat, takeSide } from './sidechat.ts'
import { MAX_CHATS_PER_SESSION, newId, SidechatStore } from './sidechat-store.ts'

const SID = '11111111-2222-4333-8444-555555555555'
const AT = '2026-12-28T00:00:00.000Z'
const chat = (id: string, more: Partial<SideChat> = {}): SideChat => ({
  id,
  session: {
    account: 'claude:main',
    accountLabel: 'claude',
    family: 'claude',
    sessionId: SID,
    title: 'ship it',
  },
  title: 'why?',
  createdAt: AT,
  updatedAt: AT,
  keptRev: 0,
  turns: [
    {
      id: 'aa',
      question: 'why?',
      askedAt: AT,
      account: 'claude:main',
      accountLabel: 'claude',
      status: 'done',
      answer: 'because',
    },
  ],
  ...more,
})

async function setup(h: FakeHome, more: Record<string, string> = {}) {
  await fakeHost(h, 'claude')
  await h.write('.claude/settings.json', '{}')
  await h.write(`.claude/projects/-work-demo/${SID}.jsonl`, '{"type":"user"}\n')
  const rt = await createRuntime({ env: { ...h.env, ...more } })
  const store = new SidechatStore(rt.paths.stateDir)
  const id = newId()
  await store.update(id, () => chat(id))
  return { rt, store, id }
}

it('a conclusion is given once: of two readers at once one gets the text, the next only when it was taken, and nothing outside sideby changes (ADR-0155)', async () => {
  await withFakeHome(async (h) => {
    const { rt, store, id } = await setup(h, {
      SIDEBY_ACCOUNT: 'claude:main',
      CLAUDE_CODE_SESSION_ID: SID,
      CODEX_THREAD_ID: 'inherited',
    })
    await assert.rejects(takeSide(rt, { chat: id }), { code: 'nothing-kept' })
    await assert.rejects(takeSide(rt), { code: 'nothing-kept' })
    const before = await snapshot(h.home)
    await keepSide(rt, id, { text: ' use the queue ', turns: ['aa', 'zz'] })
    assert.deepEqual((await getSide(rt, id)).kept?.turns, ['aa'])

    const both = await Promise.all([
      takeSide(rt),
      takeSide(await createRuntime({ env: rt.env }), { chat: id }),
    ])
    assert.deepEqual(both.flatMap((x) => x.conclusions.map((t) => t.text ?? '')).sort(), [
      '',
      'use the queue',
    ])
    const { taken } = (await getSide(rt, id)).kept!
    assert.deepEqual([taken?.sessionId, taken?.account], [SID, 'claude:main'])
    const [later] = (await takeSide(rt)).conclusions
    assert.deepEqual([later!.already, later!.text, later!.taken], [true, undefined, taken])
    const [again] = (await takeSide(rt, { chat: id, again: true })).conclusions
    assert.deepEqual([again!.text, again!.taken], ['use the queue', taken])

    const file = `.local/state/sideby/sidechat/chats/${id}.json`
    assert.deepEqual(
      diffSnapshots(before, await snapshot(h.home)).filter((x) => !JSON.stringify(x).includes(file)),
      [],
    )
    assert.equal((await stat(join(h.home, file))).mode & 0o777, 0o600)

    const { keptRev } = await getSide(rt, id)
    await keepSide(rt, id, { text: 'better: two queues' }, keptRev)
    assert.equal(
      (await takeSide(rt)).conclusions[0]!.text,
      'better: two queues',
      'saving again is a new conclusion',
    )
    await keepSide(rt, id, undefined, (await getSide(rt, id)).keptRev)
    assert.equal((await store.get(id))?.kept, undefined)
    await removeSide(rt, id)
    await assert.rejects(takeSide(rt, { chat: id }), { code: 'no-chat' })
    await assert.rejects(keepSide(rt, id, { text: 'x' }), { code: 'no-chat' })
  })
})

it('a session that is not the one asked about gets no conclusion unasked, and cleaning up spares one nobody took (ADR-0155)', async () => {
  await withFakeHome(async (h) => {
    const { rt, store, id } = await setup(h, { CLAUDE_CODE_SESSION_ID: 'another' })
    await keepSide(rt, id, { text: 'waits' })
    await assert.rejects(takeSide(rt), (err: Error & { code?: string }) => {
      assert.equal(err.code, 'which-chat')
      assert.match(err.message, new RegExp(`sideby sidechat take ${id}`))
      return true
    })
    assert.equal((await store.get(id))?.kept?.taken, undefined)

    const old = newId()
    await store.update(old, () => chat(old))
    for (let i = 0; i < MAX_CHATS_PER_SESSION; i++) {
      const next = newId()
      await store.update(next, () => chat(next, { updatedAt: '2026-12-28T01:00:00.000Z' }))
    }
    await store.prune((await store.get(id))!.session)
    assert.ok(await store.get(id))
    assert.equal(await store.get(old), undefined)
  })
})

it('a session takes what was kept about it in its own Account; without one to name, two of the same id are not guessed between (ADR-0155)', async () => {
  await withFakeHome(async (h) => {
    const { rt, store, id } = await setup(h, { SIDEBY_ACCOUNT: 'claude:main', CLAUDE_CODE_SESSION_ID: SID })
    const other = newId()
    const session = { ...chat(other).session, account: 'claude:work', accountLabel: 'work' }
    await store.update(other, () => chat(other, { session }))
    await keepSide(rt, id, { text: 'for main' })
    await keepSide(rt, other, { text: 'for work' })
    const nameless = await createRuntime({ env: { ...h.env, CLAUDE_CODE_SESSION_ID: SID } })
    await assert.rejects(takeSide(nameless), (err: Error & { code?: string }) => {
      assert.equal(err.code, 'which-chat')
      for (const x of [id, other]) assert.match(err.message, new RegExp(`sideby sidechat take ${x}`))
      return true
    })
    assert.deepEqual(
      (await takeSide(rt)).conclusions.map((x) => x.text),
      ['for main'],
    )
    assert.equal((await store.get(other))?.kept?.taken, undefined)
    await assert.rejects(takeSide(nameless), { code: 'which-chat' }, 'also when one of them was taken')
    assert.equal((await takeSide(rt, { chat: other })).conclusions[0]!.text, 'for work')
  })
})

it('a conclusion that was marked taken is always given, also when another one could not be read (ADR-0155)', async () => {
  await withFakeHome(async (h) => {
    const { rt, store, id } = await setup(h, { SIDEBY_ACCOUNT: 'claude:main', CLAUDE_CODE_SESSION_ID: SID })
    const held = newId()
    await store.update(held, () => chat(held))
    await keepSide(rt, id, { text: 'first' })
    await keepSide(rt, held, { text: 'second' })
    const { update } = SidechatStore.prototype
    SidechatStore.prototype.update = function (chatId, change, limit) {
      if (chatId === held) return Promise.reject(new UserError('held by another process', { code: 'busy' }))
      return update.call(this, chatId, change, limit)
    }
    try {
      const { conclusions, retry } = await takeSide(rt)
      assert.deepEqual(
        [conclusions.map((x) => x.text), retry.map((x) => [x.chat, x.code, x.command])],
        [['first'], [[held, 'busy', `sideby sidechat take ${held}`]]],
      )
      await assert.rejects(takeSide(rt), { code: 'busy' }, 'with nothing to give it is a plain error')
    } finally {
      SidechatStore.prototype.update = update
    }
    assert.deepEqual(
      (await takeSide(rt)).conclusions.map((x) => x.text),
      ['second'],
    )
  })
})

it('a conclusion is replaced, deleted or removed with its side chat only by who read the one kept now (ADR-0155)', async () => {
  await withFakeHome(async (h) => {
    const { rt, store, id } = await setup(h)
    const at = async () => (await getSide(rt, id)).keptRev
    assert.equal(await at(), 0)
    const first = await keepSide(rt, id, { text: 'first' }, 0)
    assert.equal(first.keptRev, 1)
    const stale = { code: 'kept-changed' }
    for (const rev of [undefined, 0, 2]) {
      await assert.rejects(keepSide(rt, id, { text: 'second' }, rev), stale)
      await assert.rejects(keepSide(rt, id, undefined, rev), stale)
      await assert.rejects(removeSide(rt, id, rev), stale)
    }
    assert.deepEqual((await store.get(id))?.kept, first.kept)

    const both = await Promise.allSettled([
      keepSide(rt, id, { text: 'one' }, 1),
      keepSide(await createRuntime({ env: rt.env }), id, { text: 'two' }, 1),
    ])
    assert.deepEqual(both.map((x) => x.status).sort(), ['fulfilled', 'rejected'])
    const won = both.find((x) => x.status === 'fulfilled')!
    assert.deepEqual((await store.get(id))?.kept, (won as PromiseFulfilledResult<SideChat>).value.kept)

    await takeSide(rt, { chat: id })
    assert.equal(await at(), 3, 'taking it is a change too')
    await takeSide(rt, { chat: id, again: true })
    assert.equal((await keepSide(rt, id, undefined, 3)).keptRev, 4)
    assert.equal(
      (await keepSide(rt, id, { text: 'new' })).keptRev,
      5,
      'with none kept there is nothing to lose',
    )
    await removeSide(rt, id, 5)
    assert.equal(await store.get(id), undefined)
  })
})
