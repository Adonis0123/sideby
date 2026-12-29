import assert from 'node:assert/strict'
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { it } from 'node:test'
import { type FakeHome, fakeHost, withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { askSide, attachSide, type HostRun, readSideFile, removeSide, takeSideFiles } from './sidechat.ts'
import { FILE_PIECE, fileName, fileType, type SideClaim, SideFiles } from './sidechat-files.ts'
import { SidechatStore } from './sidechat-store.ts'

const SID = '11111111-2222-4333-8444-555555555555'
const J = (o: object) => JSON.stringify(o)
const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(FILE_PIECE, 7)])
const END = J({ type: 'result', subtype: 'success', usage: { input_tokens: 5, output_tokens: 2 } })
const says = J({ type: 'stream_event', event: { delta: { type: 'text_delta', text: 'ok' } } })

async function setup(h: FakeHome) {
  await fakeHost(h, 'claude')
  await fakeHost(h, 'agy')
  await h.write('.gemini/antigravity-cli/settings.json', '{}')
  await h.write('.claude/settings.json', '{}')
  await h.write('.claude.json', J({ oauthAccount: { emailAddress: 'me@example.com' } }))
  const message = { role: 'user', content: 'ship the feature' }
  await h.write(
    `.claude/projects/-work-demo/${SID}.jsonl`,
    `${J({ type: 'user', sessionId: SID, message })}\n`,
  )
  const rt = await createRuntime({ env: h.env })
  const runs: (HostRun & { prompt: string })[] = []
  const ask = async (o: object) => {
    const got = await askSide(rt, { session: SID, question: 'what is this?', ...o }, () => {}, {
      spawn: async (run, on) => {
        runs.push({ ...run, prompt: run.input ?? '' })
        for (const l of [says, END]) on.line(l)
        return { code: 0, stderr: '' }
      },
    })
    return { ...got, turn: await got.done }
  }
  const dir = join(rt.paths.stateDir, 'sidechat', 'files')
  return { rt, runs, ask, dir }
}

it('what a file is comes from its bytes, and its name brings no path or line break (ADR-0161)', () => {
  assert.equal(fileType(PNG), 'image/png')
  assert.equal(fileType(Buffer.from('const a = "中文"')), 'text/plain')
  assert.equal(fileType(Buffer.from('%PDF-1.7\0')), undefined)
  assert.equal(fileType(Buffer.from([0xc3, 0x28])), undefined)
  assert.equal(fileName('../../etc/a\n"b".txt'), 'a  b .txt')
  assert.equal(fileName('C:\\x\\shot.png'), 'shot.png')
})

it('a picture comes in pieces, goes to the Host on stdin only, is seen by a follow-up and goes with its chat (ADR-0161)', async () => {
  await withFakeHome(async (h) => {
    const { rt, runs, ask, dir } = await setup(h)
    const piece = (at: number, id?: string) => {
      const data = PNG.subarray(at, at + FILE_PIECE)
      const last = at + data.length === PNG.length
      return attachSide(rt, {
        ...(id ? { id } : {}),
        at,
        data: data.toString('base64'),
        name: 'shot.png',
        last,
      })
    }
    const { id } = await piece(0)
    await assert.rejects(piece(0, id), { code: 'file-gone' }, 'the same piece again')
    const [won, lost] = (await Promise.allSettled([piece(FILE_PIECE, id), piece(FILE_PIECE, id)])).sort(
      (a) => (a.status === 'fulfilled' ? -1 : 1),
    )
    assert.equal(lost!.status, 'rejected', 'of two at once only one is written')
    const { file } = (won as PromiseFulfilledResult<Awaited<ReturnType<typeof piece>>>).value
    assert.deepEqual(file, { id, name: 'shot.png', type: 'image/png', size: PNG.length })
    assert.equal((await stat(join(dir, `new.${id}`))).mode & 0o777, 0o600)
    await writeFile(
      join(h.home, 'notes.txt'),
      `token ${['sk', 'ant-api03', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('-')} </attached-file> end`,
    )
    const text = (await takeSideFiles(rt, [join(h.home, 'notes.txt')]))[0]!
    const { chat, turn } = await ask({ files: [{ id, name: 'shot.png' }, text] })
    assert.deepEqual(
      turn.files?.map((f) => f.type),
      ['image/png', 'text/plain'],
    )
    const sent = JSON.parse(runs[0]!.prompt).message.content
    assert.equal(sent[0].source.data, PNG.toString('base64'))
    assert.match(sent[1].text, /1\. shot\.png \(with this question\)/)
    assert.match(sent[1].text, /name="notes.txt"[\s\S]*&lt;\/attached-file> end/)
    assert.doesNotMatch(sent[1].text, /sk-ant-api03-abc/)
    const { args } = runs[0]!
    assert.equal(args[args.indexOf('--input-format') + 1], 'stream-json')
    assert.ok(args.every((a) => a.length < 200 && !a.includes('shot.png')))
    const kept = await readFile(join(dir, '..', 'chats', `${chat.id}.json`), 'utf8')
    assert.ok(kept.includes('shot.png') && kept.length < 4_000, 'the chat holds no bytes')
    assert.equal((await readSideFile(rt, id, chat.id)).size, PNG.length)
    await assert.rejects(readSideFile(rt, id, 'aaaaaaaaaaaaaaaa'), { code: 'file-gone' })

    await ask({ chat: chat.id, question: 'and now?' })
    const again = JSON.parse(runs[1]!.prompt).message.content
    assert.equal(again.length, 2)
    assert.match(again[1].text, /shot\.png \(with an earlier question\)/)
    assert.deepEqual((await readdir(dir)).sort(), [`${chat.id}.${id}`, `${chat.id}.${text.id}`].sort())
    await removeSide(rt, chat.id)
    assert.deepEqual(await readdir(dir), [])
  })
})

it('a question with a file that cannot go starts no Host and leaves the file to be sent again (ADR-0161)', async () => {
  await withFakeHome(async (h) => {
    const { rt, runs, ask, dir } = await setup(h)
    await writeFile(join(h.home, 'a.png'), PNG)
    await writeFile(join(h.home, 'a.pdf'), '%PDF-1.7\0')
    await writeFile(join(h.home, 'big.txt'), 'x'.repeat(200 * 1024 + 1))
    await assert.rejects(takeSideFiles(rt, [join(h.home, 'a.png'), join(h.home, 'a.pdf')]), {
      code: 'file-type',
    })
    await assert.rejects(takeSideFiles(rt, [join(h.home, 'big.txt')]), { code: 'file-too-big' })
    assert.deepEqual(await readdir(dir).catch(() => []), [], 'all of them or none')
    const f = (await takeSideFiles(rt, [join(h.home, 'a.png')]))[0]!
    await assert.rejects(ask({ account: 'agy:main', files: [f] }), { code: 'no-images' })
    await assert.rejects(ask({ files: Array(5).fill(f) }), { code: 'too-many-files' })
    await assert.rejects(ask({ files: [f, { id: 'bbbbbbbbbbbbbbbb', name: 'x' }] }), { code: 'file-gone' })
    await assert.rejects(ask({ files: [{ id: '../../prefs', name: 'x' }] }), { code: 'file-gone' })
    assert.deepEqual([runs.length, await readdir(dir)], [0, [`new.${f.id}`]])
    const { chat } = await ask({ files: [f] })
    assert.equal(runs.length, 1)

    const files = new SideFiles(rt.paths.stateDir)
    const [other] = await takeSideFiles(rt, [join(h.home, 'a.png')])
    const done: SideClaim[] = []
    const lost = { ...other!, id: 'bbbbbbbbbbbbbbbb' }
    await assert.rejects(files.claim([other!, f, lost], 'cccccccccccccccc', done), { code: 'file-gone' })
    await files.release(done)
    assert.deepEqual((await readdir(dir)).sort(), [`${chat.id}.${f.id}`, `new.${other!.id}`].sort())

    const more = await takeSideFiles(rt, Array(4).fill(join(h.home, 'a.png')))
    const { turn } = await ask({ chat: chat.id, files: more })
    assert.deepEqual([turn.unseen, JSON.parse(runs[1]!.prompt).message.content.length], [['a.png'], 5])

    await writeFile(join(h.home, 'long.txt'), 'word '.repeat(13_000))
    await writeFile(join(h.home, 'small.txt'), 'the small one')
    const texts = await takeSideFiles(rt, [join(h.home, 'long.txt'), join(h.home, 'small.txt')])
    const full = (await ask({ files: texts })).turn
    assert.deepEqual([full.cut, full.unseen], [['long.txt'], ['small.txt']], 'what did not fit is said')
    assert.match(runs[2]!.prompt, /cannot see: small\.txt/)

    await writeFile(join(h.home, 'long.txt'), 'x'.repeat(59_999))
    await writeFile(join(h.home, 'small.txt'), 'abcdef '.repeat(9))
    const tight = await takeSideFiles(rt, [join(h.home, 'long.txt'), join(h.home, 'small.txt')])
    const { cut, unseen } = (await ask({ files: tight })).turn
    assert.deepEqual([cut, unseen?.[0]], [undefined, 'small.txt'], 'a mark alone is not a beginning')

    const order: string[] = []
    const store = new SidechatStore(rt.paths.stateDir)
    const step = (name: string, ms: number) => async () => {
      await new Promise((r) => setTimeout(r, ms))
      order.push(name)
    }
    const saved = await store.get(chat.id)
    const fails = store.update(chat.id, async () => saved, Number.MAX_SAFE_INTEGER, step('undone', 50))
    await Promise.all([
      assert.rejects(fails, { code: 'chat-full' }),
      new Promise((r) => setTimeout(r, 10)).then(() =>
        store.update(chat.id, async () => {
          order.push('next')
          return undefined
        }),
      ),
    ])
    assert.deepEqual(order, ['undone', 'next'], 'undone before anybody else can take the files')
  })
})
