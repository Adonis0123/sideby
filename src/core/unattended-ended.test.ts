import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { resolvePaths } from './paths.ts'
import { checkUnattendedEnded } from './unattended-ended.ts'

const at = (day: number, hour: number, minute = 0) => new Date(2026, 9, day, hour, minute)

describe('unattended.ended', () => {
  it('does nothing and writes nothing when the feature was never used', async () => {
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      let called = 0
      await checkUnattendedEnded(paths, () => void called++, at(26, 12))
      assert.equal(called, 0)
      await assert.rejects(readFile(`${paths.stateDir}/unattended/ended.json`))
    })
  })
})
