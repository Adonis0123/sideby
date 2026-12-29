import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { openRegularFile, readRegularFile } from './fs-safe.ts'

describe('fs-safe regular-file readers', () => {
  it('reads regular files and rejects symlinks, directories, FIFOs, oversized files, and bad modes', async () => {
    await withFakeHome(async (h) => {
      const dir = h.path('box')
      await mkdir(dir, { recursive: true })
      const okFile = join(dir, 'ok.txt')
      await writeFile(okFile, 'hello', { mode: 0o600 })
      await chmod(okFile, 0o600)

      const ok = await readRegularFile(okFile, {
        maxBytes: 16,
        encoding: 'utf8',
        checkOwner: true,
        privateMode: true,
        exactMode: 0o600,
      })
      assert.equal(ok.ok, true)
      if (ok.ok) assert.equal(ok.data, 'hello')

      const miss = await readRegularFile(join(dir, 'nope.txt'), { maxBytes: 16, encoding: 'utf8' })
      assert.equal(miss.ok, false)
      if (!miss.ok) assert.equal(miss.reason, 'missing')

      const linkPath = join(dir, 'link.txt')
      await symlink(okFile, linkPath)
      const sym = await readRegularFile(linkPath, { maxBytes: 16, encoding: 'utf8' })
      assert.equal(sym.ok, false)
      if (!sym.ok) assert.equal(sym.reason, 'symlink')

      const asDir = await readRegularFile(dir, { maxBytes: 16, encoding: 'utf8' })
      assert.equal(asDir.ok, false)
      if (!asDir.ok) assert.equal(asDir.reason, 'not-file')

      const big = await readRegularFile(okFile, { maxBytes: 3, encoding: 'utf8' })
      assert.equal(big.ok, false)
      if (!big.ok) assert.equal(big.reason, 'too-large')

      const wideFile = join(dir, 'wide.txt')
      await writeFile(wideFile, 'x')
      await chmod(wideFile, 0o644)
      const badPrivate = await readRegularFile(wideFile, {
        maxBytes: 16,
        privateMode: true,
        encoding: 'utf8',
      })
      assert.equal(badPrivate.ok, false)
      if (!badPrivate.ok) assert.equal(badPrivate.reason, 'bad-mode')

      const badExact = await openRegularFile(wideFile, { exactMode: 0o600 })
      assert.equal(badExact.ok, false)
      if (!badExact.ok) assert.equal(badExact.reason, 'bad-mode')

      if (process.platform !== 'win32') {
        const fifo = join(dir, 'pipe.fifo')
        execFileSync('mkfifo', [fifo])
        const fifoRes = await readRegularFile(fifo, { maxBytes: 16, encoding: 'utf8' })
        assert.equal(fifoRes.ok, false)
        if (!fifoRes.ok) assert.equal(fifoRes.reason, 'not-file')
      }
    })
  })
})
