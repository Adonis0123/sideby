// Pending Decisions (spec §3.37): one file each (folder 700, files 600), kept until marked done, deleted 30 days after.
import assert from 'node:assert/strict'
import { chmod, readdir, readFile, stat, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { pendingSummaryPath, readPendingSummary, summarize, writePendingSummary } from './pending-summary.ts'
import {
  addPendingDecision,
  deferPendingDecision,
  findPendingDecision,
  listPendingDecisions,
  markPendingDone,
  markPendingSeen,
  PENDING_TEXT_MAX,
  type PendingDecision,
  pendingCards,
  pendingDir,
  reopenPendingDecisions,
} from './unattended-pending.ts'

const at = (day: number, hour: number) => new Date(2026, 9, day, hour)

describe('Pending Decisions', () => {
  it('keeps each one in a file of the user, with only the fields given, text trimmed and cut at 4000 characters', async () => {
    await withFakeHome(async (h) => {
      const dir = h.path('state')
      const d = await addPendingDecision(
        dir,
        { kind: 'deferred', family: 'claude', text: '  deploy left  ' },
        at(26, 2),
      )
      assert.deepEqual(Object.keys(d).sort(), ['at', 'family', 'id', 'kind', 'text'])
      assert.equal(d.text, 'deploy left')
      assert.equal((await stat(pendingDir(dir))).mode & 0o777, 0o700)
      assert.equal((await stat(join(dir, 'unattended'))).mode & 0o777, 0o700)
      assert.equal((await stat(join(pendingDir(dir), `${d.id}.json`))).mode & 0o777, 0o600)
      const q = await addPendingDecision(
        dir,
        {
          kind: 'question',
          family: 'codex',
          account: 'codex:team',
          sessionId: 's1',
          cwd: '/tmp/p',
          text: 'Which?',
        },
        at(26, 3),
      )
      assert.deepEqual(await listPendingDecisions(dir, { now: at(26, 4) }), [d, q])
    })
    await withFakeHome(async (h) => {
      const d = await addPendingDecision(h.path('state'), {
        kind: 'deferred',
        family: 'claude',
        text: '字'.repeat(5000),
      })
      assert.equal([...d.text].length, PENDING_TEXT_MAX, 'long text')
      assert.ok(d.text.endsWith('…'), 'long text')
    })
  })

  it('keeps one copy of a question asked twice in a session, with dedupe', async () => {
    await withFakeHome(async (h) => {
      const dir = h.path('state')
      const input = { kind: 'question' as const, family: 'claude', sessionId: 's1', text: 'Which?' }
      const a = await addPendingDecision(dir, input, at(26, 2), { dedupe: true })
      const b = await addPendingDecision(dir, input, at(26, 3), { dedupe: true })
      assert.equal(a.id, b.id)
      await addPendingDecision(dir, { ...input, sessionId: 's2' }, at(26, 3), { dedupe: true })
      assert.equal((await listPendingDecisions(dir)).length, 2)
    })
  })

  it('attaches a defer to the newest open one of its session kept in the last 15 minutes, and changes no other (ADR-0126)', async () => {
    await withFakeHome(async (h) => {
      const dir = h.path('state')
      const where = { family: 'claude', account: 'claude:work', sessionId: 's1' }
      const q = await addPendingDecision(dir, { kind: 'question', ...where, text: 'Ship?' }, at(26, 2))
      const newer = new Date(at(26, 2).getTime() + 3000)
      const done = await addPendingDecision(dir, { kind: 'question', ...where, text: 'Old' }, newer)
      await markPendingDone(dir, done.id, newer)
      await addPendingDecision(dir, { kind: 'question', ...where, sessionId: 's2', text: 'Other' }, at(26, 2))
      const file = join(pendingDir(dir), `${q.id}.json`)
      const before = await readFile(file, 'utf8')
      const soon = new Date(at(26, 2).getTime() + 7000)
      const d = await deferPendingDecision(dir, { kind: 'deferred', ...where, text: 'Shipping left' }, soon)
      assert.equal(d.attachTo, q.id)
      assert.equal(await readFile(file, 'utf8'), before, 'the question is not changed')
      const late = new Date(at(26, 2).getTime() + 16 * 60_000)
      const alone = await deferPendingDecision(dir, { kind: 'deferred', family: 'claude', text: 'x' }, late)
      assert.equal(alone.attachTo, undefined, 'no session')
      const far = await deferPendingDecision(
        dir,
        { kind: 'deferred', ...where, sessionId: 's3', text: 'y' },
        late,
      )
      assert.equal(far.attachTo, undefined, 'nothing kept in its session')
      const stale = await deferPendingDecision(
        dir,
        { kind: 'deferred', ...where, sessionId: 's2', text: 'z' },
        late,
      )
      assert.equal(stale.attachTo, undefined, 'more than 15 minutes ago')
    })
  })

  it('puts open ones of a session in one card while each is within 15 minutes of the one before, across midnight, or linked by attachTo (ADR-0126)', () => {
    let n = 0
    const rec = (iso: string, more: Partial<PendingDecision> = {}): PendingDecision => ({
      id: `m${(n++).toString().padStart(5, '0')}-abcdef`,
      at: iso,
      kind: 'question',
      family: 'claude',
      sessionId: 's1',
      text: 't',
      ...more,
    })
    // WHY: local times, so the chain crosses the user's own midnight.
    const local = (day: number, h: number, m: number) => new Date(2026, 9, day, h, m).toISOString()
    const a = rec(local(26, 23, 50))
    const b = rec(local(27, 0, 4), { kind: 'deferred' })
    const c = rec(local(27, 0, 18))
    const gap = rec(local(27, 1, 0))
    const linked = rec(local(27, 2, 0), { kind: 'deferred', attachTo: gap.id })
    const other = rec(local(27, 0, 5), { sessionId: 's2' })
    const done = rec(local(27, 3, 0), { doneAt: local(27, 3, 1) })
    const late = rec(local(27, 3, 10))
    const { sessionId: _a, ...none1 } = rec(local(27, 4, 0))
    const { sessionId: _b, ...none2 } = rec(local(27, 4, 1))
    const stray = rec(local(27, 5, 0), { sessionId: 's3', attachTo: a.id })
    const cards = pendingCards([late, c, none2, b, linked, other, gap, a, done, none1, stray])
    assert.deepEqual(Object.fromEntries(cards), {
      [a.id]: a.id,
      [b.id]: a.id,
      [c.id]: a.id,
      [gap.id]: gap.id,
      [linked.id]: gap.id,
    })
  })

  it('marks one or all done, lists done ones with all, and deletes them 30 days later', async () => {
    await withFakeHome(async (h) => {
      const dir = h.path('state')
      const a = await addPendingDecision(dir, { kind: 'deferred', family: 'claude', text: 'a' }, at(1, 1))
      const b = await addPendingDecision(dir, { kind: 'deferred', family: 'claude', text: 'b' }, at(1, 2))
      const c = await addPendingDecision(dir, { kind: 'deferred', family: 'claude', text: 'c' }, at(1, 3))
      const [doneA] = await markPendingDone(dir, a.id.slice(0, 10), at(2, 0))
      assert.equal(doneA?.doneAt, at(2, 0).toISOString())
      // One done already is not marked again, so an Undo of this call would not open it.
      assert.deepEqual(await markPendingDone(dir, a.id, at(2, 0)), [])
      assert.deepEqual(
        (await listPendingDecisions(dir, { now: at(2, 1) })).map((d) => d.id),
        [b.id, c.id],
      )
      assert.equal((await markPendingDone(dir, 'all', at(3, 0))).length, 2)
      assert.equal((await listPendingDecisions(dir, { now: at(3, 1) })).length, 0)
      assert.equal((await listPendingDecisions(dir, { all: true, now: at(3, 1) })).length, 3)
      // a was marked on the 2nd: gone after 30 days; b and c (the 3rd) stay one more day.
      const later = new Date(at(2, 0).getTime() + 30 * 24 * 60 * 60 * 1000 + 1000)
      assert.deepEqual(
        (await listPendingDecisions(dir, { all: true, now: later })).map((d) => d.id),
        [b.id, c.id],
      )
      assert.equal((await readdir(pendingDir(dir))).length, 2)
      await assert.rejects(markPendingDone(dir, 'nope'), /pending --all/)
      assert.equal(await findPendingDecision(dir, 'mv'), undefined)
    })
  })

  it('marks and reopens a list of ids, returning only the ones this call changed (ADR-0078)', async () => {
    await withFakeHome(async (h) => {
      const dir = h.path('state')
      const [a, b, c] = await Promise.all(
        ['a', 'b', 'c'].map((text, i) =>
          addPendingDecision(dir, { kind: 'deferred', family: 'claude', text }, at(1, i + 1)),
        ),
      )
      await markPendingDone(dir, a!.id, at(2, 0))
      // a is done already: the list marks b only, and a keeps the time it was marked.
      const marked = await markPendingDone(dir, [a!.id, b!.id, 'not-there'], at(3, 0))
      assert.deepEqual(
        marked.map((d) => d.id),
        [b!.id],
      )
      const all = await listPendingDecisions(dir, { all: true, now: at(3, 1) })
      assert.equal(all.find((d) => d.id === a!.id)?.doneAt, at(2, 0).toISOString())
      assert.deepEqual(await markPendingDone(dir, [a!.id, b!.id], at(4, 0)), [])
      await assert.rejects(markPendingDone(dir, ['nope']), /pending --all/)
      // Reopening: c is open already, so only a and b come back.
      const reopened = await reopenPendingDecisions(dir, [a!.id, b!.id, c!.id])
      assert.deepEqual(reopened.map((d) => d.id).sort(), [a!.id, b!.id].sort())
      assert.ok(reopened.every((d) => d.doneAt === undefined))
      assert.deepEqual(await reopenPendingDecisions(dir, [c!.id]), [])
      assert.equal((await listPendingDecisions(dir, { now: at(4, 1) })).length, 3)
      await assert.rejects(reopenPendingDecisions(dir, ['nope']), /pending --all/)
    })
  })

  it('marks urgent ones seen without closing them, and keeps the Pending Summary in step (ADR-0125)', async () => {
    await withFakeHome(async (h) => {
      const dir = h.path('state')
      const ask = await addPendingDecision(
        dir,
        { kind: 'question', family: 'claude', text: 'Should I deploy the site now?' },
        at(1, 1),
      )
      // No summary yet: keeping one writes none, as only a full listing knows every state.
      assert.equal(await readPendingSummary(dir), undefined)
      const rows = (await listPendingDecisions(dir, { now: at(1, 2) })).map((d) => ({
        ...d,
        state: 'open' as const,
      }))
      await writePendingSummary(dir, summarize(rows, at(1, 2)))
      assert.equal((await stat(pendingSummaryPath(dir))).mode & 0o777, 0o600)
      const note = await addPendingDecision(
        dir,
        { kind: 'deferred', family: 'claude', text: 'notes' },
        at(1, 3),
      )
      const send = await addPendingDecision(
        dir,
        { kind: 'question', family: 'claude', text: '要不要把正文发给 Alex？' },
        at(1, 4),
      )
      let sum = await readPendingSummary(dir)
      assert.deepEqual([sum?.open, sum?.urgent, sum?.unseen], [3, 2, 2])
      assert.equal(sum?.at, at(1, 2).toISOString())

      const seen = await markPendingSeen(dir, [ask.id, note.id], true, at(2, 0))
      assert.deepEqual(
        seen.map((d) => d.seenAt),
        [at(2, 0).toISOString(), at(2, 0).toISOString()],
      )
      assert.deepEqual(await markPendingSeen(dir, [ask.id], true, at(2, 1)), [])
      sum = await readPendingSummary(dir)
      assert.deepEqual([sum?.open, sum?.urgent, sum?.unseen], [3, 2, 1])
      // Seen stays open, and a done one keeps its seen mark through done and reopen.
      assert.equal((await listPendingDecisions(dir, { now: at(2, 2) })).length, 3)
      await markPendingDone(dir, [ask.id], at(3, 0))
      sum = await readPendingSummary(dir)
      assert.deepEqual([sum?.open, sum?.urgent, sum?.unseen], [2, 1, 1])
      await reopenPendingDecisions(dir, [ask.id])
      const back = (await listPendingDecisions(dir, { now: at(3, 1) })).find((d) => d.id === ask.id)
      assert.equal(back?.seenAt, at(2, 0).toISOString())
      assert.equal((await readPendingSummary(dir))?.open, 3)
      // Undo: counts again; a done one cannot be marked seen.
      assert.equal((await markPendingSeen(dir, [ask.id], false))[0]?.seenAt, undefined)
      await markPendingDone(dir, [send.id], at(4, 0))
      await assert.rejects(markPendingSeen(dir, [send.id], true), /pending --urgent/)
    })
  })

  it('reads and writes only real records in a folder of the user alone, narrowing one others can read to 700', async () => {
    await withFakeHome(async (h) => {
      const dir = h.path('state')
      const input = { kind: 'deferred' as const, family: 'claude', text: 'x' }
      // `<state>/unattended` is a link to a folder elsewhere.
      const outside = await h.mkdir('elsewhere')
      await h.mkdir('state')
      await symlink(outside, join(dir, 'unattended'))
      await assert.rejects(addPendingDecision(dir, input), /real folder you own/)
      assert.deepEqual(await readdir(outside), [])
      // `pending` is the link, and the folder it points to holds a valid record: nothing is read from it.
      await h.write(
        'elsewhere2/abcdefgh-123456.json',
        JSON.stringify({
          id: 'abcdefgh-123456',
          at: '2026-10-26T00:00:00.000Z',
          kind: 'deferred',
          family: 'claude',
          text: 'planted',
        }),
      )
      await h.mkdir('state2/unattended')
      await symlink(h.path('elsewhere2'), h.path('state2/unattended/pending'))
      assert.deepEqual(await listPendingDecisions(h.path('state2'), { all: true }), [])
      await assert.rejects(addPendingDecision(h.path('state2'), input), /real folder you own/)
      assert.deepEqual(await readdir(h.path('elsewhere2')), ['abcdefgh-123456.json'])
      // A folder group members can write to is refused too.
      await h.mkdir('state3/unattended')
      await chmod(h.path('state3/unattended'), 0o770)
      await assert.rejects(addPendingDecision(h.path('state3'), input), /real folder you own/)
    })
    await withFakeHome(async (h) => {
      const dir = h.path('state')
      await h.write('state/unattended/pending/abcdefgh-123456.json', '{"id":"abcdefgh-123456"}')
      await h.write('state/unattended/pending/notes.txt', 'x')
      assert.deepEqual(await listPendingDecisions(dir, { all: true }), [], 'not a record')
    })
    await withFakeHome(async (h) => {
      const dir = h.path('state')
      await h.mkdir('state/unattended/pending')
      await chmod(h.path('state/unattended'), 0o755)
      await chmod(h.path('state/unattended/pending'), 0o755)
      const d = await addPendingDecision(dir, { kind: 'deferred', family: 'claude', text: 'kept' }, at(26, 2))
      assert.equal((await stat(h.path('state/unattended'))).mode & 0o777, 0o700)
      assert.equal((await stat(pendingDir(dir))).mode & 0o777, 0o700)
      const planted = await h.write(
        'elsewhere/x.json',
        JSON.stringify({
          id: 'abcdefgh-654321',
          at: '2026-10-26T00:00:00.000Z',
          kind: 'deferred',
          family: 'claude',
          text: 'planted',
        }),
      )
      await symlink(planted, join(pendingDir(dir), 'abcdefgh-654321.json'))
      assert.deepEqual(await listPendingDecisions(dir, { now: at(26, 3) }), [d], 'linked record')
    })
  })
})
