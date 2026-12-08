import assert from 'node:assert/strict'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { inCase } from '../case-test-helpers.ts'
import { FileMemo, type FileStats } from './file-memo.ts'
import { memoCachePath, memoStore, resetMemoStores } from './memo-store.ts'

const st: FileStats = { size: 1, mtimeMs: 1000, ctimeMs: 1000, ino: 7 }
const memo = new FileMemo<{ n: number }>({ name: 'memo-store-test', version: 3 })
const shardA = new FileMemo<{ n: number }>({ name: 'memo-store-shard-a', version: 2, shard: true })
const shardB = new FileMemo<{ n: number }>({ name: 'memo-store-shard-b', version: 2, shard: true })

async function fill(value: number) {
  memo.clear()
  const p = memo.pass('acct')
  await p.get('/log', st, async () => ({ n: value }))
  p.done()
}

describe('memoStore', () => {
  it('a new process starts from the persisted memos, written with mode 600, and ignores a cache of another memo version, another format or broken JSON', async () => {
    await inCase('writes the persisted memos with mode 600 and a new process starts from them', async () => {
      await withFakeHome(async (h) => {
        const dir = join(h.home, 'state')
        resetMemoStores()
        await fill(42)
        await memoStore(dir).save()
        assert.equal((await stat(memoCachePath(dir))).mode & 0o777, 0o600)

        // A new process: nothing in memory, the cache file on disk.
        memo.clear()
        resetMemoStores()
        await memoStore(dir).ready()
        const p = memo.pass('acct')
        assert.deepEqual(await p.get('/log', st, async () => ({ n: -1 })), { n: 42 })
      })
    })
    await inCase('ignores a cache of another memo version, another format or broken JSON', async () => {
      await withFakeHome(async (h) => {
        const dir = join(h.home, 'state')
        resetMemoStores()
        await fill(42)
        await memoStore(dir).save()
        const file = memoCachePath(dir)
        const saved = JSON.parse(await readFile(file, 'utf8'))
        const variants = [
          { ...saved, memos: { 'memo-store-test': { ...saved.memos['memo-store-test'], version: 2 } } },
          { ...saved, format: 99 },
          'not json',
        ]
        for (const v of variants) {
          await writeFile(file, typeof v === 'string' ? v : JSON.stringify(v))
          memo.clear()
          resetMemoStores()
          await memoStore(dir).ready()
          assert.equal(memo.size('acct'), 0)
        }
      })
    })
    await inCase(
      'shards per memo name with mode 600, loads lazily by name and drops bad shards',
      async () => {
        await withFakeHome(async (h) => {
          const dir = join(h.home, 'state')
          resetMemoStores()
          memo.clear()
          shardA.clear()
          shardB.clear()
          const pa = shardA.pass('acct')
          await pa.get('/a', st, async () => ({ n: 10 }))
          pa.done()
          const pb = shardB.pass('acct')
          await pb.get('/b', st, async () => ({ n: 20 }))
          pb.done()
          await memoStore(dir).save()
          const fileA = memoCachePath(dir, 'memo-store-shard-a')
          const fileB = memoCachePath(dir, 'memo-store-shard-b')
          assert.equal((await stat(fileA)).mode & 0o777, 0o600)
          assert.equal((await stat(fileB)).mode & 0o777, 0o600)
          // WHY: saving sharded memos must not create the shared non-sharded cache file.
          assert.equal(await stat(memoCachePath(dir)).catch(() => null), null)

          // WHY: ready(['memo-store-shard-a']) loads only shard A and leaves shard B unloaded.
          shardA.clear()
          shardB.clear()
          resetMemoStores()
          await memoStore(dir).ready(['memo-store-shard-a'])
          assert.equal(shardA.size('acct'), 1)
          assert.equal(shardB.size('acct'), 0)

          // WHY: a subsequent ready(['memo-store-shard-b']) loads shard B independently.
          await memoStore(dir).ready(['memo-store-shard-b'])
          assert.equal(shardB.size('acct'), 1)

          // WHY: version mismatch or broken JSON on shard A drops only shard A, keeping shard B intact.
          const savedA = JSON.parse(await readFile(fileA, 'utf8'))
          for (const v of [{ ...savedA, version: 1 }, { ...savedA, format: 99 }, 'not json']) {
            await writeFile(fileA, typeof v === 'string' ? v : JSON.stringify(v))
            shardA.clear()
            shardB.clear()
            resetMemoStores()
            await memoStore(dir).ready(['memo-store-shard-a', 'memo-store-shard-b'])
            assert.equal(shardA.size('acct'), 0)
            assert.equal(shardB.size('acct'), 1)
          }
          shardA.clear()
          shardB.clear()
        })
      },
    )
  })

  it('keeps the newer parses another process wrote for scopes this one did not read again', async () => {
    await withFakeHome(async (h) => {
      const dir = join(h.home, 'state')
      const at = (n: number): FileStats => ({ ...st, mtimeMs: n })
      const refresh = async (scope: string, n: number) => {
        const p = memo.pass(scope)
        await p.get('/log', at(n), async () => ({ n }))
        p.done()
      }
      const newProcess = async () => {
        memo.clear()
        resetMemoStores()
        await memoStore(dir).ready()
      }
      // The file as process 1 will leave it later: scope x at its newer version 2.
      await newProcess()
      await refresh('x', 2)
      await memoStore(dir).save()
      const newer = await readFile(memoCachePath(dir), 'utf8')
      // Process 2 starts while the file still holds x at version 1.
      await newProcess()
      await refresh('x', 1)
      await memoStore(dir).save()
      await newProcess()
      assert.equal(memo.size('x'), 1)
      // Process 1 writes x = 2 meanwhile; process 2 then reads only y and writes.
      await writeFile(memoCachePath(dir), newer)
      await refresh('y', 5)
      await memoStore(dir).save()

      await newProcess()
      const x = memo.pass('x')
      assert.deepEqual(await x.get('/log', at(2), async () => ({ n: -1 })), { n: 2 }, 'process 1 kept its x')
      const y = memo.pass('y')
      assert.deepEqual(await y.get('/log', at(5), async () => ({ n: -1 })), { n: 5 })

      // WHY: multi-process per-scope merge also holds for sharded memos without rewriting sibling shards.
      shardA.clear()
      shardB.clear()
      resetMemoStores()
      const refreshA = async (scope: string, n: number) => {
        const p = shardA.pass(scope)
        await p.get('/log', at(n), async () => ({ n }))
        p.done()
      }
      await memoStore(dir).ready(['memo-store-shard-a'])
      await refreshA('x', 2)
      await memoStore(dir).save()
      const newerA = await readFile(memoCachePath(dir, 'memo-store-shard-a'), 'utf8')
      shardA.clear()
      resetMemoStores()
      await memoStore(dir).ready(['memo-store-shard-a'])
      await refreshA('x', 1)
      await memoStore(dir).save()
      shardA.clear()
      resetMemoStores()
      await memoStore(dir).ready(['memo-store-shard-a'])
      await writeFile(memoCachePath(dir, 'memo-store-shard-a'), newerA)
      await refreshA('y', 5)
      await memoStore(dir).save()
      shardA.clear()
      resetMemoStores()
      await memoStore(dir).ready(['memo-store-shard-a'])
      assert.deepEqual(await shardA.pass('x').get('/log', at(2), async () => ({ n: -1 })), { n: 2 })
      assert.deepEqual(await shardA.pass('y').get('/log', at(5), async () => ({ n: -1 })), { n: 5 })
      shardA.clear()
      shardB.clear()
    })
  })

  it('writes once after the reads stop, and not again within the interval', async () => {
    await withFakeHome(async (h) => {
      const dir = join(h.home, 'state')
      resetMemoStores()
      let t = 0
      const store = memoStore(dir, () => t, 5)
      await fill(1)
      store.saveSoon()
      store.saveSoon()
      // The write happens 5 ms later, or later still on a busy machine: wait for the file instead of a fixed time.
      for (let i = 0; i < 200 && !(await stat(memoCachePath(dir)).catch(() => null)); i++)
        await new Promise((r) => setTimeout(r, 10))
      assert.deepEqual(JSON.parse(await readFile(memoCachePath(dir), 'utf8')).memos['memo-store-test'].data, {
        acct: { '/log': ['1:1000:1000:7', { n: 1 }] },
      })
      await fill(2)
      t = 1000
      store.saveSoon()
      await new Promise((r) => setTimeout(r, 40))
      assert.equal(
        JSON.parse(await readFile(memoCachePath(dir), 'utf8')).memos['memo-store-test'].data.acct['/log'][1]
          .n,
        1,
        'the second write waits for the 60 s interval',
      )
    })
  })
})
