import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type ReleaseEntry, withRelease } from './orca-catalog.ts'

const entry = (version: string, minimumOrca: string): ReleaseEntry => ({
  version,
  minimumOrca,
  commit: 'a'.repeat(40),
  contentHash: 'b'.repeat(64),
})

test('a release replaces the one before it, and an older one stays only for an older Orca (ADR-0152)', () => {
  const catalog = {
    name: 'demo',
    plugins: [{ id: 'x', description: 'old', releases: [entry('1.1.0', '2.0.0'), entry('1.0.0', '1.0.0')] }],
  }
  const next = withRelease(catalog, entry('1.2.0', '2.0.0'), 'new')
  assert.deepEqual(
    next.plugins[0]?.releases.map((r) => r.version),
    ['1.2.0', '1.0.0'],
  )
  assert.equal(next.plugins[0]?.description, 'new')
  assert.equal(catalog.plugins[0]?.releases.length, 2)
})
