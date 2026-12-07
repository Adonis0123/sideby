// When Unattended Mode is on (spec §3.37): the Schedule in local time, the manual state, the session flag.
import assert from 'node:assert/strict'
import { readdir, stat, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import type { DesktopPresence } from './desktop-presence.ts'
import {
  clearUnattendedOverride,
  daysText,
  effectiveUnattended,
  parseAnswerWait,
  parseClock,
  parseDays,
  parseSchedule,
  readUnattendedConfig,
  readUnattendedOverride,
  scheduleStretchAt,
  slotEnd,
  type UnattendedOverride,
  type UnattendedSlot,
  unattendedState,
  unattendedTimeline,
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

describe('the Schedule', () => {
  it('is on inside a Slot until its stretch ends: past midnight, Sunday into Monday, a whole day, joined Slots', () => {
    const s = state([weeknights], at(27, 2))
    assert.equal(s.on, true, 'past midnight')
    assert.equal(s.reason, 'slot', 'past midnight')
    assert.equal(s.slot, 'Weeknights', 'past midnight')
    assert.equal(s.until, iso(at(27, 8)), 'past midnight')
    // Sunday 23:00 is not a weeknight, so Monday 02:00 is off; Saturday 02:00 still belongs to Friday night.
    assert.equal(state([weeknights], at(26, 2)).on, false, 'Monday 02:00')
    assert.equal(state([weeknights], at(31, 2)).on, true, 'Saturday 02:00')
    assert.equal(state([weeknights], at(31, 9)).on, false, 'Saturday 09:00')

    const sunday: UnattendedSlot = { days: ['sun'], start: '22:00', end: '06:00' }
    const w = state([sunday], at(26, 5))
    assert.equal(w.on, true, 'Sunday into Monday')
    assert.equal(w.until, iso(at(26, 6)), 'Sunday into Monday')
    assert.equal(w.slot, 'sun 22:00-06:00', 'Sunday into Monday')
    assert.equal(state([sunday], at(25, 21)).next?.at, iso(at(25, 22)), 'Sunday into Monday')

    const allSaturday: UnattendedSlot = { days: ['sat'], start: '00:00', end: '00:00' }
    assert.equal(state([allSaturday], at(31, 0)).on, true, 'whole day')
    assert.equal(state([allSaturday], at(31, 23, 59)).until, iso(new Date(2026, 10, 1, 0, 0)), 'whole day')
    assert.equal(state([allSaturday], at(30, 23, 59)).on, false, 'whole day')

    const a: UnattendedSlot = { days: ['mon'], start: '20:00', end: '23:00' }
    const b: UnattendedSlot = { days: ['mon'], start: '22:00', end: '01:00' }
    const c: UnattendedSlot = { days: ['tue'], start: '01:00', end: '03:00' }
    assert.equal(state([a, b, c], at(26, 21)).until, iso(at(27, 3)), 'joined Slots')
    const t = unattendedTimeline([a, b, c], undefined, at(26, 0).getTime(), at(28, 0).getTime())
    assert.deepEqual(
      t.map((x) => [new Date(x.start).toISOString(), new Date(x.end).toISOString()]),
      [[iso(at(26, 20)), iso(at(27, 3))]],
      'joined Slots',
    )
  })

  it('says when a Slot turns it on next, after the current stretch, and when `--slot-end` ends', () => {
    const off = state([weeknights], at(26, 12))
    assert.deepEqual(off, {
      on: false,
      reason: 'off',
      next: { at: iso(at(26, 23)), slot: 'Weeknights', slotNumber: 1 },
    })
    // In a Slot: its label and its number in the Schedule.
    const second = state([{ ...weeknights, days: ['sat'] }, weeknights], at(26, 23, 30))
    assert.equal(second.slot, 'Weeknights')
    assert.equal(second.slotNumber, 2)
    // Friday night is the last one: the next is Monday.
    assert.equal(state([weeknights], at(31, 2)).next?.at, iso(new Date(2026, 10, 2, 23)))
    assert.deepEqual(state([], at(26, 12)), { on: false, reason: 'off' })
    assert.equal(slotEnd([weeknights], at(26, 12)), at(27, 8).getTime(), 'slot-end before the Slot')
    assert.equal(slotEnd([weeknights], at(27, 2)), at(27, 8).getTime(), 'slot-end in the Slot')
    assert.equal(slotEnd([], at(26, 12)), undefined, 'slot-end without a Schedule')
  })
})

describe('the manual state', () => {
  const manual = (from: Date, until: Date): UnattendedOverride => ({
    mode: 'on',
    at: iso(from),
    until: iso(until),
  })

  it('is on until the chosen time, at most 72 hours, or the later end of an overlapping Slot', () => {
    const o = manual(at(26, 12), at(26, 16))
    assert.deepEqual(
      { ...state([], at(26, 13), o) },
      { on: true, reason: 'manual', until: iso(at(26, 16)) },
      'chosen time',
    )
    assert.equal(state([], at(26, 16), o).on, false, 'chosen time')
    const long = manual(at(26, 0), at(31, 0))
    assert.equal(state([], at(28, 23), long).on, true, '72 hours')
    assert.equal(state([], at(29, 0), long).on, false, '72 hours')
    assert.equal(state([], at(28, 0), long).until, iso(at(29, 0)), '72 hours')
    // Manual ends inside the Slot: the Slot's end wins.
    assert.equal(
      state([weeknights], at(26, 22), manual(at(26, 21), at(27, 1))).until,
      iso(at(27, 8)),
      'ends in a Slot',
    )
    // Manual goes past the Slot: it stays on after 08:00.
    const longer = manual(at(26, 21), at(27, 11))
    assert.equal(state([weeknights], at(27, 2), longer).until, iso(at(27, 11)), 'goes past a Slot')
    const after = state([weeknights], at(27, 9), longer)
    assert.equal(after.on, true, 'goes past a Slot')
    assert.equal(after.reason, 'manual', 'goes past a Slot')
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

  it('a session started with --unattended is on whatever the rest says', () => {
    assert.deepEqual(state([], at(26, 12), undefined, true), { on: true, reason: 'session' })
    const pause: UnattendedOverride = { mode: 'pause', at: iso(at(27, 1)), until: iso(at(27, 8)) }
    assert.equal(state([weeknights], at(27, 2), pause, true).on, true)
    assert.equal(state([weeknights], at(27, 2), undefined, true).reason, 'slot')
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

describe('reading the config by hand', () => {
  it('reads the section leniently: a malformed Slot or Answer Wait is left out, a broken file is none', async () => {
    assert.deepEqual(
      parseSchedule([
        weeknights,
        { days: ['mon'], start: '25:00', end: '08:00' },
        { days: [], start: '23:00', end: '08:00' },
        { days: ['mon', 'mon'], start: '23:00', end: '08:00' },
        'x',
        { days: ['sat', 'xyz', 'sun'], start: '01:00', end: '02:00' },
      ]),
      [weeknights],
      'malformed Slots',
    )
    assert.deepEqual(parseSchedule({}), [], 'not a list')
    assert.equal(parseAnswerWait(undefined), 10, 'Answer Wait unset')
    assert.equal(parseAnswerWait(false), null, 'Answer Wait never')
    for (const ok of [1, 30, 120]) assert.equal(parseAnswerWait(ok), ok, String(ok))
    for (const bad of [0, 121, 2.5, '10', true, null, -5]) assert.equal(parseAnswerWait(bad), 10, String(bad))
    await withFakeHome(async (h) => {
      const file = h.path('.config/sideby/config.json')
      const none = { configured: false, schedule: [], answerWait: 10 }
      assert.deepEqual(await readUnattendedConfig(file), none, 'no file')
      await h.write('.config/sideby/config.json', '{"unattended":{}}')
      assert.deepEqual(
        await readUnattendedConfig(file),
        { configured: true, schedule: [], answerWait: 10 },
        'empty section',
      )
      await h.write('.config/sideby/config.json', JSON.stringify({ unattended: { schedule: [weeknights] } }))
      assert.deepEqual(
        await readUnattendedConfig(file),
        { configured: true, schedule: [weeknights], answerWait: 10 },
        'a Schedule',
      )
      await h.write('.config/sideby/config.json', '{not json')
      assert.deepEqual(await readUnattendedConfig(file), none, 'broken file')
    })
  })
})

describe('days and times as the CLI takes them', () => {
  it('reads ranges (also past Sunday), lists, words and 24-hour times, and writes days back the short way', () => {
    assert.deepEqual(parseDays('mon-fri'), ['mon', 'tue', 'wed', 'thu', 'fri'])
    assert.deepEqual(parseDays('fri-mon'), ['mon', 'fri', 'sat', 'sun'])
    assert.deepEqual(parseDays('Sat,Sunday'), ['sat', 'sun'])
    assert.deepEqual(parseDays('weekdays,sat'), ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'])
    assert.equal(parseDays('daily')?.length, 7)
    for (const bad of ['bad', 'mo', 'mon-', 'mon-tue-wed', '', 'mon,,tue'])
      assert.equal(parseDays(bad), undefined, bad)
    assert.equal(daysText(['mon', 'tue', 'wed', 'thu', 'fri']), 'mon-fri')
    assert.equal(daysText(['mon', 'fri', 'sat', 'sun']), 'fri-mon')
    assert.equal(daysText(['sat', 'sun']), 'sat,sun')
    assert.equal(daysText(['mon', 'wed']), 'mon,wed')
    assert.equal(daysText(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']), 'daily')
    assert.equal(parseClock('8:05'), '08:05')
    assert.equal(parseClock('23:59'), '23:59')
    for (const bad of ['24:00', '7', '07:60', 'x']) assert.equal(parseClock(bad), undefined, bad)
  })
})

describe('a Schedule that covers every hour', () => {
  const always: UnattendedSlot = {
    days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
    start: '00:00',
    end: '00:00',
  }
  const evenings: UnattendedSlot = { ...always, start: '18:00', end: '18:00' }

  it('is on with no end, and has no Slot end to stop at', () => {
    const schedules: UnattendedSlot[][] = [
      [always],
      [evenings],
      [weeknights, { ...always, end: '23:00' }, { ...always, days: ['sat', 'sun'] }],
    ]
    for (const schedule of schedules) {
      const s = state(schedule, at(26, 12))
      assert.equal(s.on, true)
      assert.equal(s.reason, 'slot')
      assert.equal(s.until, undefined, JSON.stringify(schedule))
      assert.equal(slotEnd(schedule, at(26, 12)), undefined)
      assert.equal(scheduleStretchAt(schedule, at(26, 12).getTime())?.endless, true)
    }
    // One minute free a week is enough for an end.
    const gap = [
      { ...always, days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] },
      { days: ['sun'], start: '00:00', end: '23:59' },
    ] as UnattendedSlot[]
    assert.equal(state(gap, at(26, 12)).until, iso(new Date(2026, 10, 1, 23, 59)))
  })
})

describe('effectiveUnattended precedence (ADR-0094)', () => {
  const checkedAt = iso(at(26, 23, 30))
  const p = (
    st: DesktopPresence['state'],
    reason: DesktopPresence['reason'],
    extra: Partial<DesktopPresence> = {},
  ): DesktopPresence => ({
    state: st,
    reason,
    source: st === 'unknown' ? 'none' : 'macos',
    checkedAt,
    ...extra,
  })

  it('orders manual/session > pause > slot+askWhileHere > whenAway > off and isolates manual until', () => {
    const manualEnd = iso(at(27, 2))
    const manual: UnattendedOverride = { mode: 'on', at: iso(at(26, 22, 30)), until: manualEnd }
    const policy = state([weeknights], at(26, 23, 30), manual)
    assert.equal(policy.until, iso(at(27, 8)))
    const effManual = effectiveUnattended({
      policy,
      override: manual,
      askWhileHere: true,
      whenAway: true,
      presence: p('here', 'active'),
    })
    assert.deepEqual(effManual, {
      state: 'unattended',
      askNormally: false,
      reason: 'manual',
      until: manualEnd,
    })

    const sess = effectiveUnattended({
      policy: state([], at(26, 12), undefined, true),
      askWhileHere: true,
      whenAway: true,
      presence: p('here', 'active'),
    })
    assert.deepEqual(sess, { state: 'unattended', askNormally: false, reason: 'session' })

    const sessInSlot = effectiveUnattended({
      policy: state([weeknights], at(26, 23, 30), undefined, true),
      askWhileHere: true,
      whenAway: false,
      presence: p('here', 'active'),
      session: true,
    })
    assert.deepEqual(sessInSlot, { state: 'unattended', askNormally: false, reason: 'session' })

    const paused = effectiveUnattended({
      policy: state([weeknights], at(26, 23, 30), {
        mode: 'pause',
        at: iso(at(26, 22, 45)),
        until: iso(at(27, 1)),
      }),
      askWhileHere: false,
      whenAway: true,
      presence: p('away', 'locked', { locked: true }),
    })
    assert.deepEqual(paused, { state: 'paused', askNormally: true, reason: 'paused', until: iso(at(27, 1)) })

    const inSlot = state([weeknights], at(26, 23, 30))
    assert.equal(
      effectiveUnattended({
        policy: inSlot,
        askWhileHere: true,
        whenAway: false,
        presence: p('here', 'active'),
      }).reason,
      'here-in-slot',
    )
    assert.equal(
      effectiveUnattended({
        policy: inSlot,
        askWhileHere: true,
        whenAway: false,
        presence: p('unknown', 'probe-failed', { locked: false }),
      }).reason,
      'probe-failed',
    )
    assert.equal(
      effectiveUnattended({
        policy: inSlot,
        askWhileHere: true,
        whenAway: false,
        presence: p('unknown', 'probe-failed'),
      }).reason,
      'slot',
    )
    assert.equal(
      effectiveUnattended({
        policy: inSlot,
        askWhileHere: true,
        whenAway: false,
        presence: p('away', 'locked', { locked: true }),
      }).reason,
      'slot-locked',
    )
    assert.equal(
      effectiveUnattended({
        policy: inSlot,
        askWhileHere: true,
        whenAway: false,
        presence: p('away', 'idle', { idleSeconds: 700 }),
      }).reason,
      'slot-idle',
    )
    assert.equal(
      effectiveUnattended({
        policy: inSlot,
        askWhileHere: true,
        whenAway: false,
        presence: p('unknown', 'not-local'),
      }).reason,
      'slot',
    )
    assert.equal(
      effectiveUnattended({
        policy: inSlot,
        askWhileHere: true,
        whenAway: false,
        presence: p('unknown', 'probe-blocked'),
      }).reason,
      'slot',
    )

    const off = state([weeknights], at(26, 12))
    assert.equal(
      effectiveUnattended({
        policy: off,
        askWhileHere: true,
        whenAway: true,
        presence: p('away', 'locked', { locked: true }),
      }).reason,
      'away-locked',
    )
    assert.equal(
      effectiveUnattended({ policy: off, askWhileHere: true, whenAway: true, presence: p('here', 'active') })
        .reason,
      'off',
    )
  })
})
