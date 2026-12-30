import assert from 'node:assert/strict'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { diffSnapshots, type FakeHome, snapshot, withFakeHome } from '../../../testing/index.ts'
import type { Account, ReadContext } from '../../types.ts'
import { claudeTuningMemo, readAutoCompactWindow, readClaudeTuning } from './tuning.ts'

const NOW = new Date('2026-10-05T12:00:00.000Z')
const MARKER = 'not-a-secret-marker-only-for-this-test'

const account = (dir: string): Account => ({
  family: 'claude',
  name: 'work',
  ref: 'claude:work',
  dir,
  isMain: false,
  kind: 'subscription',
})

const ctx = (h: FakeHome): ReadContext => ({
  home: h.home,
  now: NOW,
  stateDir: h.path('.local/state/sideby'),
  env: h.env,
})

/** A session log: `turns` assistant rows growing 900 tokens each, one auto compaction in the middle. */
function session(model: string, turns: number, extra: object[] = []): string {
  const rows: object[] = []
  for (let i = 0; i < turns; i++) {
    const at = new Date(NOW.getTime() - 3_600_000 * 24 + i * 1000).toISOString()
    rows.push({
      type: 'assistant',
      timestamp: at,
      sessionId: 'sess-a',
      message: {
        id: `msg_${model}_${i}`,
        model,
        usage: {
          input_tokens: 10,
          cache_read_input_tokens: 10_000 + i * 900,
          cache_creation_input_tokens: 900,
          cache_creation: { ephemeral_5m_input_tokens: 900, ephemeral_1h_input_tokens: 0 },
          output_tokens: 200,
        },
      },
    })
  }
  rows.push(...extra)
  return `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`
}

const boundary = (trigger: string, pre = 190_000, post = 20_000) => ({
  type: 'system',
  subtype: 'compact_boundary',
  timestamp: new Date(NOW.getTime() - 3_600_000 * 23).toISOString(),
  sessionId: 'sess-a',
  compactMetadata: { trigger, preTokens: pre, postTokens: post },
})

async function put(h: FakeHome, body: string, settings?: string): Promise<Account> {
  const dir = h.path('.claude-work')
  await mkdir(join(dir, 'projects', 'p'), { recursive: true })
  // Written aside and renamed over, so a second put in one test is a new file (a new inode) to the reader's memo.
  // Overwriting in place could keep size, inode and, within the clock's few-ms grain, mtime and ctime: the memo
  // would then return the first parse (core/file-memo.ts).
  const file = join(dir, 'projects', 'p', 'sess-a.jsonl')
  await writeFile(`${file}.tmp`, body)
  await rename(`${file}.tmp`, file)
  if (settings !== undefined) await writeFile(join(dir, 'settings.json'), settings)
  return account(dir)
}

describe('claude tuning', () => {
  it('suggests a threshold only for a known Claude model with enough calls, writing nothing into the Account', async () => {
    await withFakeHome(async (h) => {
      const a = await put(
        h,
        session('claude-opus-5-5', 210, [boundary('auto'), boundary('manual', 120_000)]),
        '{"autoCompactWindow":190000}',
      )
      const before = await snapshot(a.dir)
      const r = await readClaudeTuning(a, ctx(h))
      assert.deepEqual(diffSnapshots(before, await snapshot(a.dir)), [], 'suggested: no writes')
      assert.equal(r.status, 'ok')
      if (r.status !== 'ok') return
      assert.equal(r.estimate, true)
      assert.equal(r.days, 7)
      const [m] = r.models
      assert.equal(m?.model, 'claude-opus-5-5')
      assert.equal(m?.calls, 210)
      assert.equal(m?.configured, 190_000)
      assert.equal(m?.compactions.total, 2)
      assert.equal(m?.compactions.auto, 1)
      assert.equal(m?.compactions.manual, 1)
      assert.equal(m?.reason, 'suggested')
      assert.ok((m?.suggestion?.threshold ?? 0) > 0)
    })
    await withFakeHome(async (h) => {
      const other = await readClaudeTuning(
        await put(h, session('deepseek-chat', 250, [boundary('auto')])),
        ctx(h),
      )
      assert.equal(other.status === 'ok' && other.models[0]?.reason, 'unknown-model', 'not a Claude model')
      const few = await readClaudeTuning(
        await put(h, session('claude-opus-5-5', 20, [boundary('auto')])),
        ctx(h),
      )
      assert.equal(few.status === 'ok' && few.models[0]?.reason, 'insufficient-calls', 'too few calls')
    })
  })

  it('reads only a valid autoCompactWindow from settings.json, else the Host default, and keeps every other value out', async () => {
    await withFakeHome(async (h) => {
      const settings = JSON.stringify({
        autoCompactWindow: 160_000,
        env: { SOME_SETTING: MARKER },
        model: MARKER,
      })
      const a = await put(h, session('claude-opus-5-5', 210, [boundary('auto')]), settings)
      const r = await readClaudeTuning(a, ctx(h))
      assert.equal(r.status === 'ok' && r.models[0]?.configured, 160_000)
      assert.ok(!JSON.stringify(r).includes(MARKER))
      assert.ok(!JSON.stringify(claudeTuningMemo.dump()).includes(MARKER))
    })
    await withFakeHome(async (h) => {
      const dir = h.path('.claude-work')
      assert.equal(await readAutoCompactWindow(dir), null, 'missing')
      for (const bad of [
        '{',
        '[]',
        '{"autoCompactWindow":"500K"}',
        '{"autoCompactWindow":-5}',
        '{"autoCompactWindow":0}',
      ]) {
        await mkdir(dir, { recursive: true })
        await writeFile(join(dir, 'settings.json'), bad)
        assert.equal(await readAutoCompactWindow(dir), null, bad)
      }
    })
  })
})
