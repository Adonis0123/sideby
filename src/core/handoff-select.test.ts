import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { QuotaResult } from '../types.ts'
import { handoffSettings } from './config.ts'
import { handoffChoices, type SelectCandidate, sameOrganization, selectNext } from './handoff-select.ts'

const NOW = new Date('2026-10-09T12:00:00Z')
const inMinutes = (m: number) => new Date(NOW.getTime() + m * 60_000).toISOString()
const quota = (used: number, resetsInMinutes = 120): Extract<QuotaResult, { status: 'ok' }> => ({
  status: 'ok',
  windows: [{ label: '5h', windowMinutes: 300, usedPercent: used, resetsAt: inMinutes(resetsInMinutes) }],
  observedAt: NOW.toISOString(),
  source: 'test',
})

function acct(ref: string, over: Partial<SelectCandidate> = {}): SelectCandidate {
  const [family, name] = ref.split(':') as [string, string]
  return {
    ref,
    family,
    name,
    isMain: name === 'main',
    kind: 'subscription',
    login: 'logged-in',
    quota: quota(10),
    installed: true,
    receive: true,
    ...over,
  }
}

const origin = acct('claude:001', { quota: quota(96, 120) })
const settings = (h: Parameters<typeof handoffSettings>[0]['handoff']) => handoffSettings({ handoff: h })
const pick = (ref: string) => ({ kind: 'pick', ref })

describe('selectNext', () => {
  it('waits for the origin’s fullest window only when it resets in time and the session resumes by itself', () => {
    const base = { candidates: [acct('claude:002')], aliases: {}, used: [], now: NOW }
    const s = settings({ auto: true, sameFamily: true })
    assert.deepEqual(
      selectNext({
        ...base,
        origin: acct('claude:001', { quota: quota(96, 30), resumesAtReset: true }),
        settings: s,
      }),
      {
        kind: 'wait',
        until: inMinutes(30),
      },
      'resets within the configured minutes: wait',
    )
    assert.deepEqual(
      selectNext({
        ...base,
        origin: acct('claude:001', { quota: quota(96, 31), resumesAtReset: true }),
        settings: s,
      }),
      pick('claude:002'),
      'one minute later: pick',
    )
    // ADR-0145: another model's used-up week neither stops the wait nor a pick; the named one's does both.
    const fable = (q: Extract<QuotaResult, { status: 'ok' }>) => ({
      ...q,
      windows: [
        ...q.windows,
        {
          ...q.windows[0]!,
          label: '7d',
          windowMinutes: 10080,
          name: 'Fable',
          usedPercent: 100,
          resetsAt: inMinutes(4000),
        },
      ],
    })
    const named = (model: string) =>
      selectNext({
        ...base,
        candidates: [acct('claude:002', { quota: fable(quota(10)), model })],
        origin: acct('claude:001', { quota: fable(quota(96, 5)), resumesAtReset: true, model }),
        settings: s,
      })
    assert.deepEqual(named('opus'), { kind: 'wait', until: inMinutes(5) })
    const none = named('fable')
    const direct = selectNext({
      ...base,
      candidates: [acct('claude:002', { quota: fable(quota(30)), model: 'fable' })],
      origin: acct('claude:001', { quota: quota(96, 5), model: 'fable' }),
      settings: s,
      to: 'claude:002',
    })
    assert.match(direct.kind === 'none' ? direct.reason : '', /quota for fable is full; another model/)
    assert.equal(none.kind, 'none')
    assert.match(none.kind === 'none' ? none.reason : '', /for fable; another model still has room/)

    const full = (resumesAtReset?: boolean) =>
      acct('claude:001', {
        quota: quota(96, 10),
        ...(resumesAtReset === undefined ? {} : { resumesAtReset }),
      })
    assert.deepEqual(
      selectNext({ ...base, origin: full(false), settings: s }),
      pick('claude:002'),
      'cannot resume: no wait',
    )
    assert.deepEqual(
      selectNext({ ...base, origin: full(), settings: s }),
      pick('claude:002'),
      'resume unknown: no wait',
    )
    assert.deepEqual(
      selectNext({ ...base, origin: full(true), settings: s, manual: true }),
      pick('claude:002'),
      'user asked to move on: no wait',
    )
    assert.equal(selectNext({ ...base, origin: full(true), settings: s }).kind, 'wait', 'resumes: wait')

    const at = (used: number) => acct('claude:001', { quota: quota(used, 20), resumesAtReset: true })
    assert.deepEqual(
      selectNext({ ...base, origin: at(90), settings: s }),
      pick('claude:002'),
      'past prepareAt, not ahead: pick',
    )
    assert.deepEqual(
      selectNext({ ...base, origin: at(90), settings: s, ahead: true }),
      { kind: 'wait', until: inMinutes(20) },
      'ahead, past prepareAt counts as full: wait',
    )
    assert.deepEqual(
      selectNext({ ...base, origin: at(70), settings: s, ahead: true }),
      pick('claude:002'),
      'ahead, below prepareAt is too early: pick',
    )

    const two = (weekly: number): QuotaResult => ({
      status: 'ok',
      windows: [
        { label: '5h', windowMinutes: 300, usedPercent: 90, resetsAt: inMinutes(20) },
        { label: '7d', windowMinutes: 10_080, usedPercent: weekly, resetsAt: inMinutes(3 * 1440) },
      ],
      observedAt: NOW.toISOString(),
      source: 'test',
    })
    const weeklyOrigin = (weekly: number) => acct('claude:001', { quota: two(weekly), resumesAtReset: true })
    assert.deepEqual(
      selectNext({ ...base, origin: weeklyOrigin(94), settings: s, ahead: true }),
      pick('claude:002'),
      'ahead, fullest window resets in days: pick',
    )
    assert.deepEqual(
      selectNext({ ...base, origin: weeklyOrigin(50), settings: s, ahead: true }),
      { kind: 'wait', until: inMinutes(20) },
      'ahead, fullest window is the 5h one: wait',
    )
  })

  it('ranks by a written order list with short commands, else by pressure, ready or unknown before API', () => {
    const r = selectNext({
      origin,
      candidates: [acct('claude:002', { quota: quota(5) }), acct('codex:main', { quota: quota(50) })],
      settings: settings({
        auto: true,
        sameFamily: true,
        families: { claude: { policy: 'order', order: ['codex001', 'cc002'] } },
      }),
      aliases: { codex001: 'codex:main', cc002: 'claude:002' },
      used: [],
      now: NOW,
    })
    assert.deepEqual(r, pick('codex:main'), 'order list with short commands')
    const byPressure = selectNext({
      origin,
      candidates: [acct('claude:002', { quota: quota(50) }), acct('claude:003', { quota: quota(20) })],
      settings: settings({ auto: true, sameFamily: true }),
      aliases: {},
      used: [],
      now: NOW,
    })
    assert.deepEqual(byPressure, pick('claude:003'), 'no order: by pressure')
    const unknownFirst = selectNext({
      origin,
      candidates: [
        acct('claude:api', { kind: 'api' }),
        acct('codex:main', { quota: { status: 'unavailable', reason: 'no-session' } }),
      ],
      settings: settings({
        auto: true,
        families: { claude: { policy: 'order', order: ['claude:api', 'codex:main'] } },
      }),
      aliases: {},
      used: [],
      now: NOW,
    })
    assert.deepEqual(unknownFirst, pick('codex:main'), 'unknown Quota before an API account in an order list')
  })

  it('skips used, full, signed-out, missing-host and non-receiving Accounts, full meaning the Takeover Limit', () => {
    const r = selectNext({
      origin,
      candidates: [
        acct('claude:002'),
        acct('claude:003', { quota: quota(90) }),
        acct('claude:004', { login: 'logged-out' }),
        acct('claude:005', { installed: false }),
        acct('claude:006', { receive: false }),
        acct('claude:007', { quota: quota(40) }),
      ],
      settings: settings({ auto: true, sameFamily: true }),
      aliases: {},
      used: ['claude:002'],
      now: NOW,
    })
    assert.deepEqual(r, pick('claude:007'), 'skips each kind')
    const candidates = [acct('claude:002', { quota: quota(86) }), acct('claude:003', { quota: quota(60) })]
    const base = { origin, candidates, aliases: {}, used: [], now: NOW }
    assert.deepEqual(
      selectNext({ ...base, settings: settings({ auto: true, sameFamily: true }) }),
      pick('claude:003'),
      'threshold 95: the limit is 85, so 86% is full',
    )
    const low = selectNext({
      ...base,
      settings: settings({ auto: true, sameFamily: true, prepareAt: 50, threshold: 70 }),
    })
    assert.equal(low.kind, 'none', 'threshold 70: the limit is 60, so 60% is full too')
  })

  it('gates Families by sameFamily, otherFamilies and familyOrder, naming a setting only when it would help', () => {
    const blocked = [
      acct('claude:002', { installed: false }),
      acct('claude:003', { receive: false }),
      acct('codex:work', { kind: 'api', installed: false }),
    ]
    assert.deepEqual(
      selectNext({
        origin,
        candidates: blocked,
        settings: settings({ auto: true }),
        aliases: {},
        used: [],
        now: NOW,
      }),
      { kind: 'none', reason: 'no account may take over' },
      'no setting would bring in an account',
    )

    const mixed = [acct('claude:002'), acct('codex:work', { kind: 'api' })]
    const mixedBase = { origin, candidates: mixed, aliases: {}, used: [], now: NOW }
    assert.deepEqual(
      selectNext({ ...mixedBase, settings: settings({ auto: true }) }),
      {
        kind: 'none',
        reason:
          'no account may take over; not allowed now: accounts of the same AI (`handoff.sameFamily`), API accounts (`handoff.api`)',
      },
      'names both settings',
    )
    assert.deepEqual(
      selectNext({ ...mixedBase, settings: settings({ auto: true, api: true }) }),
      pick('codex:work'),
      'api on',
    )
    assert.deepEqual(
      selectNext({ ...mixedBase, settings: settings({ auto: true, sameFamily: true }) }),
      pick('claude:002'),
      'sameFamily on',
    )

    const candidates = [acct('codex:main', { quota: quota(20) }), acct('grok:main', { quota: quota(5) })]
    const base = { origin, candidates, aliases: {}, used: [], now: NOW }
    assert.equal(
      selectNext({ ...base, settings: settings({ auto: true }) }).kind,
      'none',
      'other Families need otherFamilies',
    )
    assert.deepEqual(
      selectNext({ ...base, settings: settings({ auto: true, otherFamilies: true }) }),
      pick('codex:main'),
      'no familyOrder: Families as the candidates come, own ranking inside',
    )
    assert.deepEqual(
      selectNext({ ...base, settings: settings({ auto: true, otherFamilies: true, familyOrder: ['grok'] }) }),
      pick('grok:main'),
      'familyOrder',
    )
    assert.deepEqual(
      selectNext({
        ...base,
        candidates: [...candidates, acct('claude:002', { quota: quota(50) })],
        settings: settings({ auto: true, sameFamily: true, otherFamilies: true, familyOrder: ['grok'] }),
      }),
      pick('claude:002'),
      'own Family first when sameFamily is on',
    )
  })

  it('takes API accounts only with api, after every subscription, the own Family’s first (ADR-0046)', () => {
    const sameFamilyApi = selectNext({
      origin,
      candidates: [acct('claude:002'), acct('claude:deepseek', { kind: 'api' })],
      settings: settings({ auto: true, api: true }),
      aliases: {},
      used: [],
      now: NOW,
    })
    assert.deepEqual(sameFamilyApi, pick('claude:deepseek'), 'same-Family API account without sameFamily')

    const r = selectNext({
      origin,
      candidates: [
        acct('codex:api', { kind: 'api' }),
        acct('claude:deepseek', { kind: 'api' }),
        acct('claude:002', { quota: quota(90) }),
        acct('codex:main', { quota: quota(30) }),
      ],
      settings: settings({ auto: true, sameFamily: true, otherFamilies: true, api: true }),
      aliases: {},
      used: [],
      now: NOW,
    })
    assert.deepEqual(r, pick('codex:main'), 'a subscription with room first')
    const none = selectNext({
      origin,
      candidates: [
        acct('codex:api', { kind: 'api' }),
        acct('claude:deepseek', { kind: 'api' }),
        acct('codex:main', { quota: quota(90) }),
      ],
      settings: settings({ auto: true, otherFamilies: true, api: true }),
      aliases: {},
      used: [],
      now: NOW,
    })
    assert.deepEqual(none, pick('claude:deepseek'), 'own Family’s API account first')

    const s = {
      auto: true,
      families: { claude: { policy: 'order' as const, order: ['codex:api', 'codex:main'] } },
    }
    const base = {
      origin,
      candidates: [acct('codex:api', { kind: 'api' }), acct('codex:main', { quota: quota(30) })],
      aliases: {},
      used: [],
      now: NOW,
    }
    const full = {
      ...base,
      candidates: [acct('codex:api', { kind: 'api' }), acct('codex:main', { quota: quota(90) })],
    }
    assert.equal(selectNext({ ...full, settings: settings(s) }).kind, 'none', 'written order, api off')
    assert.deepEqual(
      selectNext({ ...full, settings: settings({ ...s, api: true }) }),
      pick('codex:api'),
      'written order, api on',
    )
    assert.deepEqual(
      selectNext({ ...base, settings: settings({ ...s, api: true }) }),
      pick('codex:main'),
      'written order names the API account first, a subscription with room still wins',
    )
  })

  it('skips another organization unless the Account is allowed in crossOrganization', () => {
    const work = acct('claude:001', { quota: quota(96), identity: { email: 'me@work.dev', org: 'Work' } })
    const candidates = [acct('codex:main', { identity: { email: 'me@gmail.com' } })]
    const base = { origin: work, candidates, aliases: { codex001: 'codex:main' }, used: [], now: NOW }
    const order = { claude: { policy: 'order' as const, order: ['codex001'] } }
    assert.equal(selectNext({ ...base, settings: settings({ auto: true, families: order }) }).kind, 'none')
    assert.deepEqual(
      selectNext({
        ...base,
        settings: settings({ auto: true, families: order, crossOrganization: ['codex001'] }),
      }),
      pick('codex:main'),
    )
  })

  describe('an Account the chain already used (ADR-0060)', () => {
    const s = settings({ auto: true, sameFamily: true })
    const left = (ref: string, resetsInMinutes?: number) => ({
      ref,
      ...(resetsInMinutes === undefined
        ? {}
        : { window: { label: '5h', usedPercent: 96, resetsAt: inMinutes(resetsInMinutes) } }),
    })
    const base = { origin, aliases: {}, now: NOW, settings: s }
    const back = acct('claude:008', { quota: quota(20) })

    it('with a recorded window, comes back only once it reset and has room, and the origin never does', () => {
      const used = [left('claude:008', -1), left('claude:001')]
      assert.deepEqual(selectNext({ ...base, candidates: [back], used }), pick('claude:008'), 'window reset')
      const atReset = [left('claude:008', 0), left('claude:001')]
      assert.deepEqual(
        selectNext({ ...base, candidates: [back], used: atReset }),
        pick('claude:008'),
        'exactly at the reset time counts as reset',
      )
      const notYet = [left('claude:008', 30), left('claude:001')]
      assert.equal(selectNext({ ...base, candidates: [back], used: notYet }).kind, 'none', 'window not reset')
      const full = acct('claude:008', { quota: quota(90, 200) })
      const r = selectNext({ ...base, candidates: [full], used })
      assert.equal(r.kind, 'none', 'reset but full again')
      assert.deepEqual(
        r.kind === 'none' && r.earliestReset,
        { ref: 'claude:008', at: inMinutes(200) },
        'reset but full again: its reset',
      )
      const self = acct('claude:001', { quota: quota(10) })
      const selfUsed = [left('claude:001', -60), left('claude:002', -1), left('claude:001')]
      assert.equal(
        selectNext({ ...base, origin: self, candidates: [self], used: selfUsed }).kind,
        'none',
        'origin with a reset window',
      )
    })

    it('with no recorded window, comes back only when its own Quota shows it ready', () => {
      const used = [left('claude:008', -300), left('claude:003'), left('claude:001')]
      const back3 = acct('claude:003', { quota: quota(20) })
      assert.deepEqual(
        selectNext({ ...base, candidates: [back3], used }),
        pick('claude:003'),
        'left by hand, Quota ready',
      )
      const again = [left('claude:003', -60), left('claude:002', -1), left('claude:003'), left('claude:001')]
      assert.deepEqual(
        selectNext({ ...base, candidates: [back3], used: again }),
        pick('claude:003'),
        'its latest hop decides',
      )

      const unknown = acct('claude:008', { quota: { status: 'unavailable', reason: 'no-source' } })
      const usedNoWindow = [left('claude:008'), left('claude:001')]
      const r = selectNext({ ...base, candidates: [unknown], used: usedNoWindow })
      assert.equal(r.kind, 'none', 'unknown Quota')
      assert.equal(r.kind === 'none' && r.reason, 'no account may take over', 'unknown Quota: reason')
      assert.deepEqual(
        r.kind === 'none' && r.skipped?.map((x) => x.ref),
        ['claude:008'],
        'unknown Quota: named as skipped',
      )
      const fresh = acct('claude:002', { quota: { status: 'unavailable', reason: 'no-source' } })
      const r2 = selectNext({ ...base, candidates: [unknown, fresh], used: usedNoWindow })
      assert.equal(r2.kind === 'pick' && r2.ref, 'claude:002', 'a fresh Account with unknown Quota is picked')
      const api = acct('claude:008', { kind: 'api', login: 'not-needed' })
      const withApi = { ...base, settings: settings({ auto: true, sameFamily: true, api: true }) }
      assert.equal(
        selectNext({ ...withApi, candidates: [api], used: usedNoWindow }).kind,
        'none',
        'an API account is not Quota data',
      )

      const full = acct('claude:008', { quota: quota(90, 200) })
      const rf = selectNext({ ...base, candidates: [full], used: usedNoWindow })
      assert.equal(rf.kind, 'none', 'full')
      assert.deepEqual(
        rf.kind === 'none' && rf.earliestReset,
        { ref: 'claude:008', at: inMinutes(200) },
        'full: its reset',
      )
      assert.equal(
        selectNext({ ...base, candidates: [back], used: ['claude:008', 'claude:001'] }).kind,
        'none',
        'only its ref is known',
      )
    })
  })

  it('with to, picks only that Account, also one the chain already used, and says why it cannot', () => {
    const s = settings({ auto: true, sameFamily: true })
    const base = {
      origin,
      aliases: { cc008: 'claude:008' },
      used: ['claude:008', 'claude:001'],
      now: NOW,
      settings: s,
    }
    const back = acct('claude:008', { quota: quota(20) })
    const candidates = [acct('claude:002'), back]
    assert.deepEqual(
      selectNext({ ...base, candidates }),
      pick('claude:002'),
      'without to, a used Account is left out',
    )
    assert.deepEqual(selectNext({ ...base, candidates, to: 'cc008' }), pick('claude:008'))
    const resetting = acct('claude:001', { quota: quota(96, 10) })
    assert.deepEqual(
      selectNext({ ...base, origin: resetting, candidates, to: 'claude:008' }),
      pick('claude:008'),
    )

    const full = acct('claude:008', { quota: quota(97, 60) })
    assert.deepEqual(selectNext({ ...base, candidates: [full], to: 'claude:008' }), {
      kind: 'none',
      reason: 'claude:008 cannot take over now: its quota is full',
      earliestReset: { ref: 'claude:008', at: inMinutes(60) },
    })
    const self = selectNext({ ...base, candidates: [origin], to: 'claude:001' })
    assert.equal(self.kind, 'none')
    const off = selectNext({ ...base, settings: settings({ auto: true }), candidates, to: 'claude:008' })
    assert.match(off.kind === 'none' ? off.reason : '', /sameFamily/)
    assert.deepEqual(selectNext({ ...base, candidates, to: 'claude:009' }), {
      kind: 'none',
      reason: 'claude:009 is not an account sideby can find',
    })
  })
})

describe('sameOrganization', () => {
  it('compares organizations, then email domains, and treats missing data as the same', () => {
    assert.equal(sameOrganization({ org: 'Work' }, { org: 'work' }), true)
    assert.equal(sameOrganization({ org: 'Work' }, { org: 'Home' }), false)
    assert.equal(sameOrganization({ email: 'a@work.dev', org: 'Work' }, { email: 'b@work.dev' }), true)
    assert.equal(sameOrganization({ email: 'a@work.dev' }, { email: 'b@gmail.com' }), false)
    assert.equal(sameOrganization({ email: 'a@work.dev' }, undefined), true)
    assert.equal(sameOrganization(undefined, undefined), true)
  })

  it('never hands over to the same login, and says so when the Handoff Order names it (spec §3.21)', () => {
    const from = acct('claude:001', { quota: quota(96, 300), sameLogin: ['claude:main'] })
    const main = acct('claude:main', { quota: quota(96, 300), sameLogin: ['claude:001'] })
    const s = settings({
      auto: true,
      sameFamily: true,
      families: { claude: { policy: 'order', order: ['claude:main', 'claude:002'] } },
    })
    const d = selectNext({
      origin: from,
      candidates: [from, main, acct('claude:002')],
      settings: s,
      aliases: {},
      used: [],
      now: NOW,
    })
    assert.equal(d.kind, 'pick')
    assert.equal(d.kind === 'pick' && d.ref, 'claude:002')
    assert.deepEqual(d.kind === 'pick' && d.skipped, [
      { ref: 'claude:main', reason: 'same login as claude:001, so it shares the same quota' },
    ])
    const only = selectNext({
      origin: from,
      candidates: [from, { ...main, quota: quota(10) }],
      settings: settings({
        auto: true,
        sameFamily: true,
        families: { claude: { policy: 'order', order: ['claude:main'] } },
      }),
      aliases: {},
      used: [],
      now: NOW,
    })
    assert.equal(only.kind, 'none')
    assert.equal(only.kind === 'none' && only.skipped?.[0]?.ref, 'claude:main')
    const byPressure = selectNext({
      origin: from,
      candidates: [from, { ...main, quota: quota(10) }, acct('claude:002', { quota: quota(40) })],
      settings: settings({ auto: true, sameFamily: true }),
      aliases: {},
      used: [],
      now: NOW,
    })
    assert.equal(byPressure.kind === 'pick' && byPressure.ref, 'claude:002')
  })
})

describe('selectNext and an Expired Login (ADR-0071)', () => {
  const expired = { kind: 'expired' as const, message: 'sign-in expired' }
  it('skips it with the command that fixes it, and refuses a handoff named to it', () => {
    const r = selectNext({
      origin,
      candidates: [
        origin,
        acct('claude:002', { quota: quota(1), loginProblem: expired }),
        acct('claude:003', { quota: quota(30) }),
      ],
      settings: settings({ auto: true, sameFamily: true }),
      aliases: {},
      used: [],
      now: NOW,
    })
    assert.equal(r.kind, 'pick', 'skipped: a pick')
    assert.equal(r.kind === 'pick' && r.ref, 'claude:003', 'skipped: the next one')
    assert.match(
      JSON.stringify(r.kind === 'pick' ? r.skipped : []),
      /sideby login claude:002/,
      'skipped: with the fixing command',
    )
    const named = selectNext({
      origin,
      candidates: [origin, acct('claude:002', { loginProblem: expired })],
      settings: settings({ auto: true, sameFamily: true }),
      aliases: {},
      used: [],
      now: NOW,
      to: 'claude:002',
    })
    assert.equal(named.kind, 'none', 'named: none')
    assert.match(
      named.kind === 'none' ? named.reason : '',
      /expired.*sideby login claude:002/,
      'named: reason',
    )
  })

  it('takes an Account left for a full window back after a confirmed Limit Reset, only once its Quota shows room', () => {
    // ADR-0072, amending ADR-0060: the window has not reset by itself, so without a spend it stays out.
    const s = settings({ auto: true, sameFamily: true })
    const hop = { ref: 'claude:002', window: { resetsAt: inMinutes(180) }, startedAt: inMinutes(-60) }
    const base = { origin, aliases: {}, settings: s, now: NOW }
    const room = [acct('claude:002', { quota: quota(4, 180) })]
    assert.equal(selectNext({ ...base, candidates: room, used: [hop] }).kind, 'none')
    assert.deepEqual(
      selectNext({ ...base, candidates: room, used: [{ ...hop, resetUsed: true }] }),
      pick('claude:002'),
    )
    const full = [acct('claude:002', { quota: quota(97, 180) })]
    assert.equal(selectNext({ ...base, candidates: full, used: [{ ...hop, resetUsed: true }] }).kind, 'none')
    const blind = [acct('claude:002', { quota: { status: 'unavailable', reason: 'no-session' } })]
    assert.equal(selectNext({ ...base, candidates: blind, used: [{ ...hop, resetUsed: true }] }).kind, 'none')
    assert.equal(
      selectNext({
        ...base,
        candidates: [],
        used: [{ ref: origin.ref, window: { resetsAt: inMinutes(180) }, resetUsed: true }],
      }).kind,
      'none',
    )
  })
})

describe('selectNext spreads by Room per Session (ADR-0083)', () => {
  const s = settings({ auto: true, sameFamily: true })
  const base = { origin, aliases: {}, used: [], now: NOW, settings: s }

  it('passes over the emptiest Account when its login runs more sessions per room, counting fresh Pick Records', () => {
    const busy = acct('claude:002', { quota: quota(10), sameLogin: ['claude:004'] })
    const partner = acct('claude:004', { quota: quota(10), sameLogin: ['claude:002'], liveSessions: 3 })
    const free = acct('claude:003', { quota: quota(40) })
    assert.deepEqual(
      selectNext({ ...base, candidates: [origin, busy, partner, free] }),
      pick('claude:003'),
      'partner runs 3 sessions',
    )
    assert.deepEqual(
      selectNext({ ...base, candidates: [origin, busy, { ...partner, liveSessions: 0 }, free] }),
      pick('claude:002'),
      'no live sessions',
    )
    const a = acct('claude:002', { quota: quota(10) })
    const b = acct('claude:003', { quota: quota(40) })
    const picks = [{ ref: 'claude:002', at: inMinutes(-1), liveAtPick: 0 }]
    assert.deepEqual(
      selectNext({ ...base, candidates: [origin, a, b] }),
      pick('claude:002'),
      'no Pick Record',
    )
    assert.deepEqual(
      selectNext({ ...base, candidates: [origin, a, b], picks }),
      pick('claude:003'),
      'a Pick Record a minute ago',
    )
  })
})

describe('an Account the user picked by hand (ADR-0174)', () => {
  const from = acct('claude:001', { identity: { email: 'me@work.dev' }, sameLogin: ['claude:003'] })
  const candidates = [
    acct('claude:002', { identity: { email: 'me@work.dev' } }),
    acct('claude:003'),
    acct('codex:main', { identity: { email: 'me@example.com' } }),
    acct('codex:002', { loginProblem: { kind: 'expired' } as never }),
    acct('grok:main', { quota: quota(100) }),
    acct('grok:002', { login: 'logged-out' }),
  ]
  const ask = (to: string, byUser: boolean) =>
    selectNext({
      origin: from,
      candidates: [from, ...candidates],
      settings: settings({ auto: true }),
      aliases: {},
      used: [],
      now: NOW,
      manual: true,
      to,
      ...(byUser ? { byUser } : {}),
    }).kind

  it('may be of the same AI or another organization, and nothing else is relaxed', () => {
    for (const ref of ['claude:002', 'codex:main']) {
      assert.equal(ask(ref, false), 'none', `${ref}: a request that is not the user's keeps the rule`)
      assert.equal(ask(ref, true), 'pick', ref)
    }
    for (const ref of ['claude:001', 'claude:003', 'codex:002', 'grok:main', 'grok:002'])
      assert.equal(ask(ref, true), 'none', ref)
  })

  it('has to be one Auto Handoff itself could pick when an AI named it from outside', () => {
    const unknown = acct('claude:006', { quota: { status: 'unavailable', reason: 'no-source' } })
    const at = (
      to: string,
      o: Partial<Parameters<typeof settings>[0]>,
      used: Parameters<typeof selectNext>[0]['used'] = [],
      byUser = false,
    ) =>
      selectNext({
        origin: from,
        candidates: [
          from,
          acct('claude:api', { kind: 'api' }),
          acct('codex:main'),
          acct('claude:005'),
          unknown,
        ],
        settings: settings({ auto: true, sameFamily: true, ...o }),
        aliases: {},
        used,
        now: NOW,
        manual: true,
        to,
        byAi: true,
        byUser,
      }).kind
    assert.deepEqual([at('claude:api', { api: false }), at('claude:api', { api: true })], ['none', 'pick'])
    assert.deepEqual(
      [at('codex:main', { otherFamilies: false }), at('codex:main', { otherFamilies: true })],
      ['none', 'pick'],
    )
    assert.deepEqual([at('claude:005', {}, ['claude:005']), at('claude:005', {})], ['none', 'pick'])
    // ADR-0174: from `/handover` only the rule about the same AI, and the one about organizations, is left out.
    assert.deepEqual(
      [at('claude:005', { sameFamily: false }), at('claude:005', { sameFamily: false }, [], true)],
      ['none', 'pick'],
    )
    assert.deepEqual(
      [
        at('claude:api', { api: false }, [], true),
        at('codex:main', { otherFamilies: false }, [], true),
        at('claude:005', {}, ['claude:005'], true),
      ],
      ['none', 'none', 'none'],
    )
    assert.deepEqual([at(unknown.ref, {}, [{ ref: unknown.ref }]), at(unknown.ref, {})], ['none', 'pick'])
  })

  it('is listed with what the user should know, and with the reason where it cannot take over', () => {
    const list = handoffChoices({
      origin: from,
      candidates: [from, ...candidates],
      settings: settings({ auto: true }),
      now: NOW,
    })
    const of = (ref: string) => list.find((c) => c.ref === ref)
    assert.equal(of('claude:001'), undefined)
    assert.deepEqual(of('claude:002')?.warnings, ['same-ai'])
    assert.deepEqual(of('codex:main')?.warnings, ['other-organization'])
    assert.equal(of('codex:main')?.organization, 'example.com')
    assert.deepEqual(
      ['claude:003', 'codex:002', 'grok:main', 'grok:002'].map((r) => of(r)?.reason),
      ['same-login', 'expired', 'full', 'signed-out'],
    )
    assert.deepEqual(
      list.map((c) => c.ok),
      [true, true, false, false, false, false],
    )
  })
})
