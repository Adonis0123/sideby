import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Compaction, ModelRecords, Turn } from './tuning.ts'
import { MIN_CALLS, replay, summarizeModel, tuningResult } from './tuning.ts'

const WINDOW = 200_000

/** One session whose context grows by 900 a turn from 10K: cache reads dominate, so a lower threshold is cheaper. */
function steady(turns: number): Turn[] {
  return Array.from({ length: turns }, (_, i) => ({
    ts: 1_000 + i,
    ctx: 10_000 + i * 900,
    out: 200,
    write5m: 1_000,
    write1h: 0,
  }))
}

const auto = (pre: number, post = 20_000): Compaction => ({ ts: 5, trigger: 'auto', pre, post })

function records(over: Partial<ModelRecords> = {}): ModelRecords {
  return {
    model: 'claude-opus-5-5',
    sessions: [steady(300).map((t) => ({ ...t, ctx: 10_000 + (t.ctx % 170_000) }))],
    compactions: [auto(190_000)],
    contextWindow: WINDOW,
    ...over,
  }
}

const opts = { configured: null, known: true, mayRecommend: true }

describe('summarizeModel', () => {
  it('picks the threshold to suggest from what long contexts and compactions cost, never below what Claude Code accepts', () => {
    const keep = [auto(190_000, 100_000)]
    const interior = summarizeModel(records({ sessions: [steady(210)] }), { ...opts, configured: 190_000 })
    assert.equal(interior.reason, 'suggested', 'interior')
    assert.equal(interior.suggestion?.threshold, 120_000, 'interior')
    assert.ok((interior.suggestion?.savedPercent ?? 0) > 1, 'interior')
    assert.equal(interior.effective, 190_000, 'interior')

    const tiny = records({ sessions: [steady(210)], compactions: [auto(190_000, 100)] })
    const lowest = summarizeModel(tiny, { ...opts, configured: 190_000 })
    assert.equal(lowest.reason, 'suggested', 'lowest')
    assert.equal(lowest.suggestion?.threshold, 100_000, 'lowest')

    const higher = summarizeModel(records({ sessions: [steady(210)], compactions: keep }), {
      ...opts,
      configured: 190_000,
    })
    assert.equal(higher.reason, 'suggested', 'higher')
    assert.equal(higher.suggestion?.threshold, 160_000, 'higher')

    const best = summarizeModel(records({ sessions: [steady(210)], compactions: keep }), {
      ...opts,
      configured: 150_000,
    })
    assert.equal(best.reason, 'already-best', 'already-best')
    assert.equal(best.suggestion, null, 'already-best')
  })

  it('compares against the configured size, capped at the window, else the median auto compaction, else the Host default', () => {
    const manual: Compaction = { ts: 5, trigger: 'manual', pre: 150_000, post: 100_000 }
    const byDefault = summarizeModel(
      records({ sessions: [steady(210)], compactions: [manual], defaultThreshold: 190_000 }),
      opts,
    )
    assert.equal(byDefault.effective, 190_000, 'default')
    assert.notEqual(byDefault.suggestion?.savedPercent, null, 'default')

    const base = records({ sessions: [steady(210)], defaultThreshold: 190_000 })
    for (const bad of [80_000, 2_000_000]) {
      const m = summarizeModel(base, { ...opts, configured: bad })
      assert.equal(m.configured, bad, `outside range ${bad}`)
      assert.equal(m.effective, 190_000, `outside range ${bad}`)
    }

    const idle: Compaction = { ts: 5, trigger: 'auto', pre: 300_000, post: 20_000, idle: true }
    const idleOnly = summarizeModel(
      records({ sessions: [steady(210)], compactions: [idle, idle], defaultThreshold: 967_000 }),
      { ...opts, configured: null },
    )
    assert.equal(idleOnly.compactions.idle, 2, 'idle')
    assert.equal(idleOnly.compactions.auto, 2, 'idle')
    assert.equal(idleOnly.effective, 967_000, 'idle compactions are not the baseline')

    const capped = summarizeModel(records({ sessions: [steady(210)] }), { ...opts, configured: 500_000 })
    assert.equal(capped.effective, WINDOW, 'capped')

    const none = summarizeModel(records({ sessions: [steady(210)], compactions: [manual] }), opts)
    assert.equal(none.reason, 'suggested', 'no baseline')
    assert.equal(none.suggestion?.savedPercent, null, 'no baseline')
    assert.equal(none.suggestion?.savedWeighted, null, 'no baseline')
    assert.equal(none.effective, null, 'no baseline')

    const median = summarizeModel(
      records({ sessions: [steady(210)], compactions: [auto(180_000), auto(190_000), auto(170_000)] }),
      opts,
    )
    assert.equal(median.effective, 180_000, 'median')
    assert.equal(median.compactions.auto, 3, 'median')
    assert.equal(median.compactions.preTokensMax, 190_000, 'median')
  })

  it('models the idle compaction too: a long silence with a big context compacts whatever the threshold', () => {
    // 215 turns growing to about 203K, an hour of silence, then 5 more turns; the threshold is never reached first.
    const quiet = (): Turn[] => {
      const t = steady(215)
      const last = t[t.length - 1] as Turn
      const after = Array.from({ length: 5 }, (_, i) => ({
        ...last,
        ctx: last.ctx + 5_000 + i * 900,
        ts: last.ts + 60 * 60_000 + i,
      }))
      return [...t, ...after]
    }
    // The same sessions at a threshold that is never reached: only the idle compaction can change the cost.
    const off = replay([quiet()], 900_000, 20_000, false)
    const on = replay([quiet()], 900_000, 20_000, true)
    assert.notEqual(on, off)
    // No long silence, no idle compaction: switching it on changes nothing.
    assert.equal(replay([steady(215)], 900_000, 20_000, true), replay([steady(215)], 900_000, 20_000, false))
  })

  it('gives a reason instead of a suggestion when it cannot or may not recommend', () => {
    const small = summarizeModel(records({ contextWindow: 90_000 }), opts)
    assert.equal(small.reason, 'no-optimum', 'window below lowest size')
    assert.equal(small.suggestion, null, 'window below lowest size')
    const few = summarizeModel(records({ sessions: [steady(MIN_CALLS - 1)] }), opts)
    assert.deepEqual([few.reason, few.suggestion], ['insufficient-calls', null], 'few calls')
    const unknown = summarizeModel(records({ sessions: [steady(250)] }), { ...opts, known: false })
    assert.equal(unknown.reason, 'unknown-model', 'unknown model')
    const none = summarizeModel(records({ sessions: [steady(250)], compactions: [] }), opts)
    assert.equal(none.reason, 'no-compactions', 'no compactions')
    const observe = summarizeModel(records({ sessions: [steady(250)] }), { ...opts, mayRecommend: false })
    assert.equal(observe.reason, 'observe-only', 'observe only')
    assert.equal(observe.suggestion, null, 'observe only')
    assert.equal(observe.compactions.auto, 1, 'observe only')
    const empty = summarizeModel(records({ sessions: [[]] }), opts)
    assert.equal(empty.calls, 0, 'empty sessions')
    assert.equal(empty.reason, 'insufficient-calls', 'empty sessions')
  })
})

describe('tuningResult', () => {
  it('summarizes every model, busiest first, marks the result as an estimate and gives an unknown model no suggestion', () => {
    const quiet = records({ model: 'claude-haiku', sessions: [steady(5)] })
    const busy = records({
      model: 'claude-opus-5-5',
      sessions: [steady(210)],
      compactions: [auto(190_000, 100_000)],
    })
    const r = tuningResult(7, [quiet, busy], {
      configured: 190_000,
      known: (m) => m.startsWith('claude-'),
      mayRecommend: true,
    })
    assert.equal(r.status, 'ok')
    if (r.status !== 'ok') return
    assert.equal(r.estimate, true)
    assert.equal(r.days, 7)
    assert.deepEqual(
      r.models.map((m) => m.model),
      ['claude-opus-5-5', 'claude-haiku'],
    )
    assert.equal(r.models[0]?.reason, 'suggested')

    const other = tuningResult(7, [records({ model: 'other-model', sessions: [steady(210)] })], {
      configured: null,
      known: (m) => m.startsWith('claude-'),
      mayRecommend: true,
    })
    assert.equal(other.status === 'ok' && other.models[0]?.reason, 'unknown-model', 'unknown model')
  })
})
