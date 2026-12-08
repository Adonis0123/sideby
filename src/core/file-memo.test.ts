import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import {
  decodeKeys,
  decodeVarints,
  encodeKeys,
  encodeVarints,
  FileMemo,
  type FileStats,
  fastDailyAdder,
  fileSignature,
  scanJsonlFile,
} from './file-memo.ts'
import { dailyBuckets } from './usage-days.ts'

const st = (size: number, mtimeMs = 1000, ctimeMs = 1000, ino = 7): FileStats => ({
  size,
  mtimeMs,
  ctimeMs,
  ino,
})

describe('FileMemo', () => {
  it('reuses a parse while the file is unchanged and parses again after it changed', async () => {
    const memo = new FileMemo<string>()
    let parses = 0
    const parse = (v: string) => async () => {
      parses++
      return v
    }
    let p = memo.pass('acct')
    assert.equal(await p.get('/a', st(10), parse('a1')), 'a1')
    p.done()
    p = memo.pass('acct')
    assert.equal(await p.get('/a', st(10), parse('a2')), 'a1')
    p.done()
    assert.equal(parses, 1)
    assert.deepEqual(memo.stats, { hits: 1, misses: 1 })
    // Size, mtime, ctime and inode each count as a change.
    for (const changed of [st(11), st(10, 2000), st(10, 1000, 2000), st(10, 1000, 1000, 8)]) {
      p = memo.pass('acct')
      assert.equal(await p.get('/a', changed, parse('new')), 'new')
      p.done()
    }
    assert.equal(parses, 5)
  })

  it('parses a file version once when two passes ask for it at the same time', async () => {
    const memo = new FileMemo<string>()
    let parses = 0
    let release = () => {}
    const gate = new Promise<void>((r) => {
      release = r
    })
    const parse = async () => {
      parses++
      await gate
      return 'v'
    }
    const a = memo.pass('/login').get('/login', st(10), parse)
    const b = memo.pass('/login').get('/login', st(10), parse)
    release()
    assert.deepEqual(await Promise.all([a, b]), ['v', 'v'])
    assert.equal(parses, 1)
    assert.deepEqual(memo.stats, { hits: 1, misses: 1 })
    // A failed parse is not kept running: the next reader parses again.
    const failing = memo.pass('/x').get('/x', st(1), async () => {
      throw new Error('unreadable')
    })
    await assert.rejects(failing)
    assert.equal(await memo.pass('/x').get('/x', st(1), async () => 'ok'), 'ok')
  })

  it('forgets files a pass did not ask for, keeps scopes apart and skips values `keep` refuses', async () => {
    const memo = new FileMemo<string>()
    let p = memo.pass('one')
    await p.get('/a', st(1), async () => 'a')
    await p.get('/b', st(1), async () => 'b')
    p.done()
    assert.equal(memo.size('one'), 2)
    p = memo.pass('one')
    await p.get('/a', st(1), async () => 'a again')
    p.done()
    assert.equal(memo.size('one'), 1)

    p = memo.pass('two')
    assert.equal(await p.get('/a', st(1), async () => 'two a'), 'two a')
    assert.equal(
      await p.get(
        '/c',
        st(1),
        async () => 'partial',
        (v) => v !== 'partial',
      ),
      'partial',
    )
    p.done()
    assert.equal(memo.size('two'), 1)
    assert.equal(memo.size('one'), 1)
  })
})

describe('FileMemo dump and restore', () => {
  it('dumps what a pass kept, restores it into a fresh memo without overwriting a scope already read, skipping malformed entries, and marks only real changes dirty', async () => {
    {
      const memo = new FileMemo<string>()
      let p = memo.pass('acct')
      await p.get('/a', st(1), async () => 'a')
      p.done()
      assert.equal(memo.dirty, true)
      const dump = memo.dump()
      assert.deepEqual(dump, { acct: { '/a': ['1:1000:1000:7', 'a'] } })
      assert.equal(fileSignature(st(3, 4, 5, 6)), '3:4:5:6', 'size, mtime, ctime and inode')
      assert.equal(memo.dirty, false)
      p = memo.pass('acct')
      await p.get('/a', st(1), async () => 'never')
      p.done()
      assert.equal(memo.dirty, false, 'a pass that reused everything changes nothing')

      const fresh = new FileMemo<string>()
      fresh.restore(dump)
      let parses = 0
      p = fresh.pass('acct')
      assert.equal(
        await p.get('/a', st(1), async () => {
          parses++
          return 'b'
        }),
        'a',
      )
      assert.equal(
        await p.get('/a', st(2), async () => {
          parses++
          return 'b'
        }),
        'b',
        'a changed file is parsed again',
      )
      assert.equal(parses, 1)
    }
    {
      const memo = new FileMemo<string>()
      const p = memo.pass('acct')
      await p.get('/a', st(1), async () => 'live')
      p.done()
      memo.restore({
        acct: { '/a': ['1:1000:1000:7', 'old'] },
        other: { '/b': [7 as never, 'x'], '/c': ['s', 'c'] },
      })
      assert.equal(memo.dump().acct?.['/a']?.[1], 'live')
      assert.equal(memo.size('other'), 1)
    }
    {
      // WHY: verify compact varint/key codecs, fast daily bucketing and chunked JSONL skipping preserve exact semantics.
      const nums = [0, 1, -1, 127, -128, 100_000, -500_000, 1_796_266_579_806, -1_796_266_579_806]
      assert.deepEqual(decodeVarints(encodeVarints(nums)), nums)
      assert.deepEqual(decodeVarints(encodeVarints([])), [])

      const keys = ['m1Che3HYBcZSn', 'm1Che3HYBcZSo', '', 'iother', 'm1Che3HZ00001']
      assert.deepEqual(decodeKeys(encodeKeys(keys)), keys)
      const withNl = ['a\nb', 'c']
      assert.deepEqual(decodeKeys(encodeKeys(withNl)), withNl)
      assert.deepEqual(decodeKeys(encodeKeys([])), [])

      const now = new Date(2026, 9, 5, 15, 0, 0)
      const expected = dailyBuckets(now, 7)
      const actual = dailyBuckets(now, 7)
      const fastAdd = fastDailyAdder(actual, now)
      for (const offsetMs of [-9 * 86_400_000, -6 * 86_400_000, -86_400_000, -1, 0, 3_600_000, 86_400_000]) {
        const ts = now.getTime() + offsetMs
        expected.add(ts, 17)
        fastAdd(ts, 17)
      }
      assert.deepEqual(actual.daily, expected.daily)

      await withFakeHome(async (h) => {
        const f = join(h.home, 'sample.jsonl')
        const longSkip = `{"type":"skip","pad":"${'x'.repeat(5000)}"}`
        const longKeep = `{"type":"keep","pad":"${'y'.repeat(5000)}"}`
        const content = `{"a":1}\r\n   \r\n${longSkip}\n${longKeep}\n{"b":2}`
        await writeFile(f, content)
        const seen: [number, string][] = []
        const skipped: [number, number, number][] = []
        const res = await scanJsonlFile(f, (line, lineNo) => seen.push([lineNo, line.toString('utf8')]), {
          skipLongLine: (head) => head.toString('latin1').startsWith('{"type":"skip"'),
          onSkippedLongLine: (_head, lineNo, offset, byteLen) => skipped.push([lineNo, offset, byteLen]),
        })
        assert.deepEqual(res, { lines: 4, failed: false })
        assert.deepEqual(seen, [
          [1, '{"a":1}'],
          [3, longKeep],
          [4, '{"b":2}'],
        ])
        assert.equal(skipped.length, 1)
        assert.equal(skipped[0]![0], 2)
        assert.equal(
          Buffer.from(content, 'utf8')
            .subarray(skipped[0]![1], skipped[0]![1] + skipped[0]![2])
            .toString('utf8'),
          longSkip,
        )
      })
    }
  })
})
