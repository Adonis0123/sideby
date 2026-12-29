// The Auto Handoff hint after a session (spec §3.17 "交给 AI 开启"): only when it would have helped, once a day.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { claudePlugin } from '../families/claude/index.ts'
import { writeQuotaCache } from '../families/claude/quota-cache.ts'
import { createRuntime } from '../runtime.ts'
import type { Account } from '../types.ts'
import { checkHandoffRefs, handoffHint, handoffUndo } from './handoff-status.ts'
import { orcaClaudeAccounts } from './orca-claude-accounts.ts'

const builtins = [claudePlugin].map((plugin) => ({
  plugin,
  version: '0.1.0',
  description: '',
  defaultEnabled: true,
}))

async function setup(h: FakeHome, used: number, handoff: object = {}) {
  await h.write('.claude-001/projects/.keep', '')
  await h.write('.config/sideby/config.json', JSON.stringify({ handoff }))
  await writeQuotaCache(join(h.path('.local/state'), 'sideby'), '001', {
    version: 1,
    observedAt: new Date().toISOString(),
    windows: [
      {
        label: '5h',
        windowMinutes: 300,
        usedPercent: used,
        resetsAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    ],
  })
  return createRuntime({ env: h.env, builtins })
}

describe('handoffHint', () => {
  it('points at Auto Handoff once a day past the threshold, never below it or when already on', async () => {
    await withFakeHome(async (h) => {
      const rt = await setup(h, 96)
      assert.match((await handoffHint(rt, 'claude:001'))!, /claude:001 is at 96%.*sideby handoff status/)
      assert.equal(await handoffHint(rt, 'claude:001'), null)
    })
    await withFakeHome(async (h) => {
      assert.equal(await handoffHint(await setup(h, 60), 'claude:001'), null)
      assert.equal(await handoffHint(await setup(h, 99, { auto: true }), 'claude:001'), null)
    })
  })
})

describe('lineDiff', () => {
  it('marks only the lines that changed', async () => {
    const { lineDiff } = await import('./handoff-status.ts')
    assert.equal(
      lineDiff('{\n  "auto": false,\n  "threshold": 95\n}', '{\n  "auto": true,\n  "threshold": 95\n}'),
      '  {\n-   "auto": false,\n+   "auto": true,\n    "threshold": 95\n  }',
    )
    assert.equal(lineDiff('{}', '{\n  "auto": true\n}'), '- {}\n+ {\n+   "auto": true\n+ }')
  })
})

describe('handoffUndo', () => {
  it('puts back the values a change replaced, and removes a setting that was not there', () => {
    // An absent `api` means the question is still open (ADR-0046); undoing an answer must reopen it.
    assert.deepEqual(handoffUndo({ auto: true }, { api: false }), { api: null })
    assert.deepEqual(handoffUndo(undefined, { threshold: 90, familyOrder: ['codex'] }), {
      threshold: null,
      familyOrder: [],
    })
    const before = {
      api: true,
      familyOrder: ['codex'],
      families: { claude: { policy: 'order' as const, order: ['cc002'] } },
    }
    assert.deepEqual(handoffUndo(before, { api: false, familyOrder: ['grok', 'codex'] }), {
      api: true,
      familyOrder: ['codex'],
    })
    assert.deepEqual(
      handoffUndo(before, {
        orders: [
          { family: 'claude', order: [] },
          { family: 'codex', order: ['codex:team'] },
        ],
      }),
      {
        orders: [
          { family: 'claude', order: ['cc002'] },
          { family: 'codex', order: [] },
        ],
      },
    )
  })
})

describe('checkHandoffRefs', () => {
  const refs = {
    families: ['claude'],
    accounts: [{ ref: 'claude:main', name: 'main', family: 'claude' } as Account],
    aliases: { cc: 'claude:main' },
  }

  it('accepts Accounts and short commands, refuses unknown names and Families, but not ones an unrelated change keeps', () => {
    checkHandoffRefs(refs, {}, { crossOrganization: ['cc', 'claude:main'] })
    assert.throws(
      () => checkHandoffRefs(refs, {}, { crossOrganization: ['ghost'] }),
      /ghost is not an account/,
    )
    assert.throws(() => checkHandoffRefs(refs, {}, { familyOrder: ['nope'] }), /unknown family "nope"/)
    assert.throws(
      () => checkHandoffRefs(refs, {}, { families: { nope: { policy: 'order', order: ['claude:main'] } } }),
      /unknown family "nope"/,
    )
    const before = {
      crossOrganization: ['ghost'],
      families: { claude: { policy: 'order' as const, order: ['gone'] } },
    }
    checkHandoffRefs(refs, before, { ...before, threshold: 90 })
  })
})

describe('Claude accounts Orca keeps itself (ADR-0157)', () => {
  it('counts them only while sideby may move Orca chats, for each Orca profile, and looks again after a failure', async () => {
    const on = { auto: true, sameFamily: true }
    const two = '{"ok":true,"result":{"accounts":[{"id":"a"},{"id":"b"}]}}'
    const none = '{"ok":true,"result":{"accounts":[]}}'
    const count = (handoff: object, usedOrca: boolean, answers: string[] = [], profile = 'XDG_CONFIG_HOME') =>
      withFakeHome(async (h) => {
        const rt = await setup(h, 10, handoff)
        if (usedOrca) await h.write('.orca/agent-hooks/.keep', '')
        await writeFile(join(h.bin, 'orca'), '#!/bin/sh\n', { mode: 0o755 })
        const seen: number[] = []
        let asked = 0
        const run = async () => ({ exitCode: 0, stdout: answers[asked++]! })
        for (const [dir, now] of [
          ['/one', 0],
          ['/two', 0],
          ['/one', 59_000],
          ['/one', 61_000],
        ] as const) {
          seen.push(await orcaClaudeAccounts({ ...rt, env: { ...rt.env, [profile]: dir } }, { now, run }))
        }
        return [...seen, asked]
      })
    for (const profile of ['XDG_CONFIG_HOME', 'ORCA_USER_DATA_PATH'])
      assert.deepEqual(await count(on, true, [two, none], profile), [2, 0, 2, 2, 2])
    assert.deepEqual(await count({ auto: true }, true), [0, 0, 0, 0, 0])
    assert.deepEqual(await count(on, false), [0, 0, 0, 0, 0])
    for (const bad of [
      'no answer',
      two.replace('true', 'false'),
      '{"ok":true,"result":{"accounts":[null,0]}}',
    ])
      assert.deepEqual(await count(on, true, [bad, none, two]), [0, 0, 0, 2, 3])
  })
})
