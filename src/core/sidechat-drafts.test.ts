import assert from 'node:assert/strict'
import { readdir, readFile, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { it, mock } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { createOrcaBridgeHandler } from './orca-bridge.ts'
import {
  attachSide,
  detachSide,
  listSideDrafts,
  removeSide,
  saveSideDraft,
  sideDraftOf,
  takeSideFiles,
} from './sidechat.ts'
import { newId, SidechatStore } from './sidechat-store.ts'

const about = { session: 's1', sessionAccount: 'claude:main' }
const session = { account: 'claude:main', sessionId: 's1' }
const DAY = 24 * 60 * 60_000

it('a draft is kept as it stands, replaced, dropped when nothing is in it, and goes with its chat, which gets none once it is gone (ADR-0165)', async () => {
  await withFakeHome(async (h) => {
    const rt = await createRuntime({ env: h.env })
    const dir = join(rt.paths.stateDir, 'sidechat/drafts')
    assert.deepEqual(await saveSideDraft(rt, { ...about, question: ' \n' }), { kept: false })
    const { id } = await saveSideDraft(rt, { ...about, question: ' so far', skills: [{ name: 'x' }] })
    const file = join(dir, `${id}.json`)
    assert.deepEqual([(await stat(file)).mode & 0o777, (await stat(dir)).mode & 0o777], [0o600, 0o700])
    await saveSideDraft(rt, { ...about, id: id!, question: 'more', quotes: ['a'] })
    const [draft] = await listSideDrafts(rt, session)
    const { savedAt: _at, ...kept } = draft!
    assert.deepEqual(kept, { id, question: 'more', quotes: ['a'] })
    assert.deepEqual(await listSideDrafts(rt, { ...session, account: 'claude:work' }), [])
    await assert.rejects(saveSideDraft(rt, { ...about, id: id!, question: 'x'.repeat(12_001) }), {
      code: 'draft-too-long',
    })
    assert.match(await readFile(file, 'utf8'), /"more"/)
    await assert.rejects(saveSideDraft(rt, { ...about, id: '../../prefs', question: 'x' }), {
      code: 'bad-value',
    })
    assert.deepEqual(await saveSideDraft(rt, { ...about, id: id!, question: '' }), { id, kept: false })
    assert.deepEqual(await readdir(dir), [])

    const chat = newId()
    const at = new Date().toISOString()
    const names = { accountLabel: 'main', family: 'claude', title: 't' }
    const base = { title: 'q', createdAt: at, updatedAt: at, turns: [], keptRev: 0 }
    await new SidechatStore(rt.paths.stateDir).update(chat, () => ({
      ...base,
      id: chat,
      session: { ...session, ...names },
    }))
    await saveSideDraft(rt, { ...about, chat, question: 'and then?' })
    assert.equal((await sideDraftOf(rt, chat))?.question, 'and then?')
    assert.deepEqual(await listSideDrafts(rt, session), [], 'only of side chats not asked yet')
    await removeSide(rt, chat)
    assert.deepEqual(await readdir(dir), [])
    await assert.rejects(saveSideDraft(rt, { ...about, chat, question: 'late' }), { code: 'no-chat' })
    assert.deepEqual(await readdir(dir), [])

    for (let i = 0; i < 7; i++) await saveSideDraft(rt, { ...about, question: `q${i}` })
    assert.deepEqual(
      (await listSideDrafts(rt, session)).map((d) => d.question),
      ['q6', 'q5', 'q4', 'q3', 'q2'],
    )
    const old = (await listSideDrafts(rt, session))[0]!.id
    const past = new Date(Date.now() - 31 * DAY)
    await utimes(join(dir, `${old}.json`), past, past)
    await saveSideDraft(rt, { ...about, question: 'new' })
    assert.ok(!(await readdir(dir)).includes(`${old}.json`), 'after 30 days')
  })
})

it('a file waits as long as a draft names it, a day without one, and stays while drafts cannot be read (ADR-0165)', async () => {
  await withFakeHome(async (h) => {
    const rt = await createRuntime({ env: h.env })
    const dir = join(rt.paths.stateDir, 'sidechat/files')
    await writeFile(join(h.home, 'a.txt'), 'a')
    const [named, loose] = await takeSideFiles(rt, [join(h.home, 'a.txt'), join(h.home, 'a.txt')])
    const files = [{ id: named!.id, name: 'src/a.txt' }]
    const { id } = await saveSideDraft(rt, { ...about, question: '', files })
    const later = async (days: number) => {
      mock.timers.enable({ apis: ['Date'], now: Date.now() + days * DAY })
      try {
        await attachSide(rt, { data: 'eA==', name: 'x.txt', last: true }).then((x) => detachSide(rt, x.id))
      } finally {
        mock.timers.reset()
      }
      return (await readdir(dir)).sort()
    }
    const broken = join(rt.paths.stateDir, 'sidechat/drafts', `${newId()}.json`)
    await writeFile(broken, '{')
    assert.deepEqual(await later(2), [`new.${named!.id}`, `new.${loose!.id}`].sort())
    await assert.rejects(saveSideDraft(rt, { ...about, id: broken.slice(-21, -5), question: 'x' }), {
      code: 'unreadable',
    })
    assert.equal(await readFile(broken, 'utf8'), '{')
    await writeFile(
      broken,
      JSON.stringify({ id: broken.slice(-21, -5), session, question: 'q', savedAt: '2026-12-30T00:00:00Z' }),
    )
    assert.deepEqual(await later(2), [`new.${named!.id}`])
    const [draft] = (await listSideDrafts(rt, session)).filter((d) => d.id === id)
    assert.deepEqual([draft!.files?.[0]?.name, draft!.files?.[0]?.size, draft!.lost], ['a.txt', 1, undefined])
    await detachSide(rt, named!.id)
    const [after] = (await listSideDrafts(rt, session)).filter((d) => d.id === id)
    assert.deepEqual([after!.files, after!.lost], [undefined, ['a.txt']])
  })
})

it('what the user did last to a draft is what stays, and a question sent from it waits for that (ADR-0165)', async () => {
  await withFakeHome(async (h) => {
    const rt = await createRuntime({ env: h.env })
    let asked: string[] | undefined
    const bridge = createOrcaBridgeHandler({
      getRuntime: async () => rt,
      askSide: async () => {
        asked = (await listSideDrafts(rt, session)).map((d) => d.question)
        throw new Error('enough')
      },
    })
    const save = (id: string, question: string) => bridge.handle('sidechat.draft', { ...about, id, question })
    for (let i = 0; i < 8; i++) {
      const id = newId()
      await Promise.all([save(id, 'a'), save(id, 'b'), save(id, '')])
      assert.deepEqual(await listSideDrafts(rt, session), [], 'cleared right after it was typed')
    }
    const id = newId()
    const typed = Promise.allSettled([save(id, 'x'.repeat(12_001)), save(id, 'one'), save(id, 'two')])
    await assert.rejects(bridge.handle('sidechat.ask', { ...about, draft: id, question: 'two' }), /enough/)
    assert.deepEqual(asked, ['two'], 'one that was refused holds up nothing')
    assert.equal((await typed)[0].status, 'rejected')
  })
})

it('a question that waits is kept beside the box, never as the box, and goes with its chat; its file stays; the bridge passes it on (ADR-0171)', async () => {
  await withFakeHome(async (h) => {
    const rt = await createRuntime({ env: h.env })
    const dir = join(rt.paths.stateDir, 'sidechat/drafts')
    const chat = newId()
    const at = new Date().toISOString()
    await new SidechatStore(rt.paths.stateDir).update(chat, () => ({
      id: chat,
      session: { ...session, accountLabel: 'main', family: 'claude', title: 't' },
      title: 'q',
      createdAt: at,
      updatedAt: at,
      turns: [],
      keptRev: 0,
    }))
    await writeFile(join(h.home, 'a.txt'), 'a')
    const [file] = await takeSideFiles(rt, [join(h.home, 'a.txt')])
    const files = [{ id: file!.id, name: 'a.txt' }]
    const [one, two, three] = [newId(), newId(), newId()]
    const waits = (queued: string, question: string, more = {}) =>
      saveSideDraft(rt, { ...about, chat, next: true, queued, question, ...more })
    await assert.rejects(saveSideDraft(rt, { ...about, next: true, queued: one, question: 'x' }), {
      code: 'bad-value',
    })
    await assert.rejects(saveSideDraft(rt, { ...about, chat, next: true, question: 'x' }), {
      code: 'bad-value',
    })
    await saveSideDraft(rt, { ...about, chat, question: 'in the box' })
    // WHY: no answer is being written, so nothing it could wait behind was read: kept, and only its user sends it.
    assert.deepEqual(await waits(one, 'and then?', { files }), { id: chat, kept: true, armed: false })
    const names = [`${chat}.json`, `${chat}.next.json`]
    assert.deepEqual((await readdir(dir)).sort(), names)
    assert.equal((await stat(join(dir, names[1]!))).mode & 0o777, 0o600)
    const kept = async () => [
      (await sideDraftOf(rt, chat))?.question,
      (await sideDraftOf(rt, chat, true))?.question,
    ]
    assert.deepEqual(await kept(), ['in the box', 'and then?'])
    // WHY: two pages with the same side chat: the second question is refused, and the first stays as it is.
    await assert.rejects(waits(two, 'from another page'), { code: 'queue-full' })
    await waits(two, '')
    assert.deepEqual(
      await kept(),
      ['in the box', 'and then?'],
      'a page that does not have it removes nothing',
    )
    // WHY: the words of a card go back only into a box that is empty or holds the same: another page's words stay.
    const back = (question: string) =>
      createOrcaBridgeHandler({ getRuntime: async () => rt }).handle('sidechat.draft', {
        ...{ ...about, chat, question, yields: true },
      })
    assert.deepEqual(await back('and then?'), { id: chat, kept: false })
    assert.deepEqual(await back('in the box'), { id: chat, kept: true })
    assert.deepEqual(await kept(), ['in the box', 'and then?'])
    await saveSideDraft(rt, { ...about, chat, question: '' })
    assert.deepEqual(await kept(), [undefined, 'and then?'], 'an emptied box leaves it')
    assert.deepEqual(await back('and then?'), { id: chat, kept: true })
    await saveSideDraft(rt, { ...about, chat, question: '' })
    // WHY: a stop's mark is absent only when the disk says just that.
    const chats = join(rt.paths.stateDir, 'sidechat/chats')
    await writeFile(join(chats, `${chat}.t1.stop`), '')
    const st = new SidechatStore(rt.paths.stateDir)
    assert.deepEqual([await st.stopTaken(chat, 't1'), await st.stopTaken(chat, 't2')], [true, false])
    assert.equal(await st.stopTaken(chat, 't1.stop/x'), true, 'ENOTDIR says nothing of the mark')

    mock.timers.enable({ apis: ['Date'], now: Date.now() + 2 * DAY })
    try {
      await attachSide(rt, { data: 'eA==', name: 'x.txt', last: true }).then((x) => detachSide(rt, x.id))
    } finally {
      mock.timers.reset()
    }
    assert.deepEqual(await readdir(join(rt.paths.stateDir, 'sidechat/files')), [`new.${file!.id}`])

    let asked: { after?: unknown; queued?: unknown } = {}
    const bridge = createOrcaBridgeHandler({
      getRuntime: async () => rt,
      askSide: async (_rt, input) => {
        asked = input
        throw new Error('enough')
      },
    })
    const said = async (method: string, params: Record<string, unknown>) =>
      (await bridge.handle(method, params)) as { next?: { question: string }; draft?: object; can?: object }
    // WHY: a page says which answer and which kept question; a mode it sends is not passed on, and without the id
    // nothing is asked.
    const after = { turn: 't1', mode: 'bypassPermissions' }
    await assert.rejects(
      said('sidechat.ask', { chat, question: 'and then?', after }),
      /what sideby keeps of it/,
    )
    await assert.rejects(said('sidechat.ask', { chat, question: 'and then?', after, queued: one }), /enough/)
    assert.deepEqual([asked.after, asked.queued], [{ turn: 't1' }, one])
    await said('sidechat.draft', { ...about, chat, next: true, queued: one, question: 'changed' })
    const shown = (await said('sidechat.show', { chat })) as { next?: { question: string; queued: string } }
    assert.deepEqual(
      [shown.next?.question, shown.next?.queued, (shown as { draft?: object }).draft],
      ['changed', one, undefined],
      'not kept as the box',
    )
    assert.deepEqual((await said('sidechat.list', session)).can, { wait: true })
    assert.equal((await said('sidechat.list', {})).can, undefined)
    await said('sidechat.draft', { chat, next: true, queued: one, question: '' })
    assert.deepEqual(await readdir(dir), [])

    await waits(two, 'once more')
    // WHY: edited and given anew: it takes the place of the one it was edited from, and of no other one.
    await assert.rejects(waits(three, 'edited', { replaces: one }), { code: 'queue-full' })
    await waits(three, 'edited', { replaces: two })
    const now = await sideDraftOf(rt, chat, true)
    assert.deepEqual([now?.question, now?.queued], ['edited', three])
    await removeSide(rt, chat)
    assert.deepEqual(await readdir(dir), [])
    await assert.rejects(waits(three, 'late'), { code: 'no-chat' })
  })
})
