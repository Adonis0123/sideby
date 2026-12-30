// `unattended.ended` (spec §3.37): each stretch is reported, by the first process that notices, with the open
// Pending Decisions kept during it and a stable id; a stretch nobody saw is still found, however long ago, and one
// noticed late says so. Delivery is at least once: an event whose plugins did not finish is delivered again.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { resolvePaths } from './paths.ts'
import { checkUnattendedEnded } from './unattended-ended.ts'

// 2026-10-26 is a Monday, in this computer's own time zone.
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
