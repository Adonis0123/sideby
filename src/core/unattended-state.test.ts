// When Unattended Mode is on (spec §3.37): the Schedule in local time, the manual state, the session flag.
import assert from 'node:assert/strict'
import { readdir, stat, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import {
  clearUnattendedOverride,
  readUnattendedOverride,
  type UnattendedOverride,
  type UnattendedSlot,
  unattendedState,
  writeUnattendedOverride,
} from './unattended-state.ts'

// 2026-10-25 is a Sunday, 2026-10-26 a Monday; all in this computer's own time zone.
const at = (day: number, hour: number, minute = 0) => new Date(2026, 9, day, hour, minute)
const iso = (d: Date) => d.toISOString()
const weeknights: UnattendedSlot = {
  name: 'Weeknights',
  days: ['mon', 'tue', 'wed', 'thu', 'fri'],
  start: '23:00',
  end: '08:00',
}
const state = (schedule: UnattendedSlot[], now: Date, override?: UnattendedOverride, session = false) =>
  unattendedState({ schedule, override, now, session })

describe('the manual state', () => {
  const manual = (from: Date, until: Date): UnattendedOverride => ({
    mode: 'on',
    at: iso(from),
    until: iso(until),
  })

  it('pauses a Slot until it ends, and the next Slot turns it on again; in an endless Schedule until turned on', () => {
    const pause: UnattendedOverride = { mode: 'pause', at: iso(at(27, 1)), until: iso(at(27, 8)) }
    const s = state([weeknights], at(27, 2), pause)
    assert.equal(s.on, false)
    assert.equal(s.reason, 'paused')
    assert.equal(s.until, iso(at(27, 8)))
    assert.equal(s.slot, 'Weeknights')
    assert.equal(s.next?.at, iso(at(27, 23)))
    assert.equal(state([weeknights], at(27, 23, 30), pause).on, true)
    const always: UnattendedSlot = {
      days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
      start: '00:00',
      end: '00:00',
    }
    const open: UnattendedOverride = { mode: 'pause', at: iso(at(26, 12)) }
    for (const now of [at(26, 13), new Date(2026, 11, 26, 12)]) {
      const e = state([always], now, open)
      assert.equal(e.on, false, `endless at ${iso(now)}`)
      assert.equal(e.reason, 'paused', `endless at ${iso(now)}`)
      assert.equal(e.until, undefined, `endless at ${iso(now)}`)
    }
    assert.equal(state([always], at(26, 11), open).on, true, 'endless before the pause')
  })

  it('is kept in a real folder of the user only (600), read leniently', async () => {
    await withFakeHome(async (h) => {
      const dir = h.path('state')
      assert.equal(await readUnattendedOverride(dir), undefined)
      const o = manual(at(26, 12), at(26, 16))
      await writeUnattendedOverride(dir, o)
      assert.deepEqual(await readUnattendedOverride(dir), o)
      assert.equal((await stat(join(dir, 'unattended/override.json'))).mode & 0o777, 0o600)
      assert.equal((await stat(join(dir, 'unattended'))).mode & 0o777, 0o700)
      await h.write('state/unattended/override.json', '{"mode":"on","at":"x","until":"y"}')
      assert.equal(await readUnattendedOverride(dir), undefined)
      await clearUnattendedOverride(dir)
      assert.equal(await readUnattendedOverride(dir), undefined)
    })
    await withFakeHome(async (h) => {
      const dir = h.path('state')
      const outside = await h.write(
        'elsewhere/override.json',
        JSON.stringify({ mode: 'on', at: iso(at(26, 11)), until: iso(at(26, 13)) }),
      )
      await h.mkdir('state')
      await symlink(join(outside, '..'), join(dir, 'unattended'))
      assert.equal(await readUnattendedOverride(dir), undefined, 'linked folder')
      await assert.rejects(
        writeUnattendedOverride(dir, { mode: 'on', at: iso(at(26, 11)), until: iso(at(26, 14)) }),
        /real folder you own/,
      )
      await assert.rejects(clearUnattendedOverride(dir), /real folder you own/)
      assert.deepEqual(await readdir(h.path('elsewhere')), ['override.json'], 'linked folder')
    })
  })
})
