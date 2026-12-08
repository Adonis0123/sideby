// Context tuning for a Codex Account (spec §3.18): observation only. The default Compaction Threshold and its
// scope have no first-hand source, so this shows how large the context was when Codex compacted, never a
// suggestion. The one Host config value read is `model_auto_compact_token_limit` from the Account's `config.toml`.
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { decodeVarints, encodeVarints, FileMemo, scanJsonlFile } from '../../core/file-memo.ts'
import { isPlainObject as isObj } from '../../core/leaf-util.ts'
import { mapLimit } from '../../core/live-sessions-procs.ts'
import { USAGE_DAYS } from '../../core/quota-levels.ts'
import {
  type Compaction,
  getOrCreate,
  type ModelRecords,
  type Turn,
  tuningResult,
} from '../../core/tuning.ts'
import type { Account, ReadContext, TuningResult } from '../../types.ts'
import { listRollouts, skipCodexLongLine } from './rollout.ts'

const DAY_MS = 86_400_000
const CONFIG_MAX_BYTES = 1_000_000
const B_TOKEN_COUNT = Buffer.from('token_count')
const B_COMPACTED = Buffer.from('"compacted"')
const B_TURN_CONTEXT = Buffer.from('turn_context')

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

/** WHY: compact per-rollout tuning summary (interned model strings + delta varint tuples) cuts cache size and parse time. */
type PackedCodexTuning =
  | []
  | [
      t0: number,
      models: string[],
      packedTurns: string | number[],
      packedComps: string | number[],
      singleModel: 0 | 1,
    ]

interface DecodedCodexTuning {
  models: string[]
  turnCount: number
  tTs: Float64Array
  tModel: Int32Array | null
  tCtx: Float64Array
  tWindow: Float64Array
  compCount: number
  cTs: Float64Array
  cModel: Int32Array
  cPre: Float64Array
  cPost: Float64Array
}

const failedParses = new WeakSet<PackedCodexTuning>()
const decodedCache = new WeakMap<PackedCodexTuning, DecodedCodexTuning>()

function intern(arr: string[], map: Map<string, number>, val: string): number {
  let idx = map.get(val)
  if (idx === undefined) {
    idx = arr.length
    arr.push(val)
    map.set(val, idx)
  }
  return idx
}

function decodeCodexTuning(packed: PackedCodexTuning): DecodedCodexTuning {
  const hit = decodedCache.get(packed)
  if (hit) return hit
  if (packed.length === 0) {
    const empty: DecodedCodexTuning = {
      models: [],
      turnCount: 0,
      tTs: new Float64Array(0),
      tModel: null,
      tCtx: new Float64Array(0),
      tWindow: new Float64Array(0),
      compCount: 0,
      cTs: new Float64Array(0),
      cModel: new Int32Array(0),
      cPre: new Float64Array(0),
      cPost: new Float64Array(0),
    }
    decodedCache.set(packed, empty)
    return empty
  }
  const [t0, models, packedTurns, packedComps, singleModel] = packed
  const tNums = typeof packedTurns === 'string' ? decodeVarints(packedTurns) : packedTurns
  const cNums = typeof packedComps === 'string' ? decodeVarints(packedComps) : packedComps
  const stride = singleModel ? 3 : 4
  const turnCount = (tNums.length / stride) | 0
  const tTs = new Float64Array(turnCount)
  const tModel = singleModel ? null : new Int32Array(turnCount)
  const tCtx = new Float64Array(turnCount)
  const tWindow = new Float64Array(turnCount)
  let curT = t0
  let p = 0
  for (let i = 0; i < turnCount; i++) {
    curT += tNums[p++]!
    tTs[i] = curT
    if (!singleModel) tModel![i] = tNums[p++]!
    tCtx[i] = tNums[p++]!
    tWindow[i] = tNums[p++]!
  }
  const compCount = (cNums.length / 4) | 0
  const cTs = new Float64Array(compCount)
  const cModel = new Int32Array(compCount)
  const cPre = new Float64Array(compCount)
  const cPost = new Float64Array(compCount)
  p = 0
  for (let i = 0; i < compCount; i++) {
    cTs[i] = t0 + cNums[p++]!
    cModel[i] = cNums[p++]!
    cPre[i] = cNums[p++]!
    cPost[i] = cNums[p++]!
  }
  const decoded: DecodedCodexTuning = {
    models,
    turnCount,
    tTs,
    tModel,
    tCtx,
    tWindow,
    compCount,
    cTs,
    cModel,
    cPre,
    cPost,
  }
  decodedCache.set(packed, decoded)
  return decoded
}

async function parseFile(file: string, since: number): Promise<PackedCodexTuning> {
  const turns: [number, string, number, number][] = []
  const compactions: [number, string, number, number][] = []
  let model = ''
  let last = 0
  let pending: { ts: number; model: string; pre: number } | null = null
  const { failed } = await scanJsonlFile(
    file,
    (line) => {
      if (!line.includes(B_TOKEN_COUNT) && !line.includes(B_COMPACTED) && !line.includes(B_TURN_CONTEXT))
        return
      let row: unknown
      try {
        row = JSON.parse(line.toString('utf8'))
      } catch {
        return
      }
      if (!isObj(row)) return
      const payload = isObj(row.payload) ? row.payload : {}
      const ts = typeof row.timestamp === 'string' ? Date.parse(row.timestamp) : Number.NaN
      if (row.type === 'turn_context') {
        if (typeof payload.model === 'string' && payload.model) model = payload.model
      } else if (row.type === 'compacted') {
        if (Number.isFinite(ts) && last > 0) pending = { ts, model, pre: last }
      } else if (row.type === 'event_msg' && payload.type === 'token_count') {
        const info = isObj(payload.info) ? payload.info : null
        const usage = info && isObj(info.last_token_usage) ? info.last_token_usage : null
        const ctx = usage ? num(usage.input_tokens) : 0
        if (!ctx || !Number.isFinite(ts)) return
        last = ctx
        if (pending) {
          if (pending.ts >= since && pending.model)
            compactions.push([pending.ts, pending.model, pending.pre, ctx])
          pending = null
        }
        if (ts >= since && model) turns.push([ts, model, ctx, num(info?.model_context_window)])
      }
    },
    (head) => skipCodexLongLine(head, true, true),
  )
  let packed: PackedCodexTuning
  if (turns.length === 0 && compactions.length === 0) {
    packed = []
  } else {
    const models: string[] = []
    const mMap = new Map<string, number>()
    for (const t of turns) intern(models, mMap, t[1])
    for (const c of compactions) intern(models, mMap, c[1])
    const singleModel: 0 | 1 = models.length <= 1 ? 1 : 0
    const t0 = turns.length > 0 ? Math.trunc(turns[0]![0]) : Math.trunc(compactions[0]![0])
    let prevT = t0
    let allTurnInt = true
    const tNums: number[] = []
    for (const t of turns) {
      const ts = Math.trunc(t[0])
      const dt = ts - prevT
      prevT = ts
      if (allTurnInt && (!Number.isSafeInteger(t[2]) || !Number.isSafeInteger(t[3]))) allTurnInt = false
      if (singleModel) tNums.push(dt, t[2], t[3])
      else tNums.push(dt, mMap.get(t[1])!, t[2], t[3])
    }
    let allCompInt = true
    const cNums: number[] = []
    for (const c of compactions) {
      const ts = Math.trunc(c[0])
      if (allCompInt && (!Number.isSafeInteger(c[2]) || !Number.isSafeInteger(c[3]))) allCompInt = false
      cNums.push(ts - t0, mMap.get(c[1])!, c[2], c[3])
    }
    packed = [
      t0,
      models,
      allTurnInt ? encodeVarints(tNums) : tNums,
      allCompInt ? encodeVarints(cNums) : cNums,
      singleModel,
    ]
  }
  if (failed) failedParses.add(packed)
  return packed
}

/** Per-rollout summaries per Account directory; a rollout is parsed again only after it changed. */
export const codexTuningMemo = new FileMemo<PackedCodexTuning>({
  name: 'codex-tuning',
  version: 2,
  shard: true,
})

/** The Account's configured threshold, or null for the Host default. Takes one top-level key; nothing else is kept. */
export async function readCompactLimit(dir: string): Promise<number | null> {
  try {
    const file = join(dir, 'config.toml')
    const st = await stat(file)
    if (!st.isFile() || st.size > CONFIG_MAX_BYTES) return null
    for (const raw of (await readFile(file, 'utf8')).split('\n')) {
      const line = raw.trim()
      if (line.startsWith('[')) return null // a table starts: no top-level key is left
      const m = /^model_auto_compact_token_limit\s*=\s*([0-9_]+)\s*(#.*)?$/.exec(line)
      if (m) {
        const n = Number((m[1] ?? '').replaceAll('_', ''))
        return Number.isFinite(n) && n > 0 ? n : null
      }
    }
  } catch {
    // unreadable config: the Host default
  }
  return null
}

export async function readCodexTuning(account: Account, ctx: ReadContext): Promise<TuningResult> {
  const now = ctx.now.getTime()
  const since = now - USAGE_DAYS * DAY_MS
  const configuredPromise = readCompactLimit(account.dir)
  const files = (await listRollouts(account.dir)).filter((f) => f.mtimeMs >= since)
  if (!files.length) {
    await configuredPromise
    return {
      status: 'unavailable',
      reason: 'no-session',
      detail: `no Codex session in the last ${USAGE_DAYS} days`,
    }
  }
  const memo = codexTuningMemo.pass(account.dir)
  // WHY: parse cache misses concurrently while preserving rollout order when building per-model records.
  const parsedFiles = await mapLimit(files, 8, (f) =>
    memo.get(
      f.path,
      f.stats,
      () => parseFile(f.path, since),
      (v) => !failedParses.has(v),
    ),
  )
  memo.done()

  const byModel = new Map<
    string,
    { sessions: Turn[][]; compactions: Compaction[]; window: number; maxCtx: number }
  >()
  const entry = (model: string) =>
    getOrCreate(byModel, model, () => ({
      sessions: [] as Turn[][],
      compactions: [] as Compaction[],
      window: 0,
      maxCtx: 0,
    }))
  for (const packed of parsedFiles) {
    const d = decodeCodexTuning(packed)
    if (d.turnCount === 0 && d.compCount === 0) continue
    const perModel = new Map<string, Turn[]>()
    const uniModel = d.tModel === null ? (d.models[0] ?? '') : ''
    for (let i = 0; i < d.turnCount; i++) {
      const ts = d.tTs[i]!
      if (ts > now || ts < since) continue
      const model = d.tModel === null ? uniModel : d.models[d.tModel[i]!]!
      const c = d.tCtx[i]!
      const window = d.tWindow[i]!
      const e = entry(model)
      if (window > e.window) e.window = window
      if (c > e.maxCtx) e.maxCtx = c
      const list = getOrCreate(perModel, model, () => [] as Turn[])
      list.push({ ts, ctx: c, out: 0, write5m: 0, write1h: 0 })
    }
    for (const [model, turns] of perModel) entry(model).sessions.push(turns)
    for (let i = 0; i < d.compCount; i++) {
      const ts = d.cTs[i]!
      if (ts > now || ts < since) continue
      const model = d.models[d.cModel[i]!]!
      entry(model).compactions.push({ ts, trigger: 'unknown', pre: d.cPre[i]!, post: d.cPost[i]! })
    }
  }
  if (!byModel.size) {
    await configuredPromise
    return {
      status: 'unavailable',
      reason: 'no-session',
      detail: `no Codex token counts in the last ${USAGE_DAYS} days`,
    }
  }
  const configured = await configuredPromise
  const records = [...byModel].map(
    ([model, e]): ModelRecords => ({
      model,
      sessions: e.sessions,
      compactions: e.compactions,
      contextWindow: e.window || e.maxCtx,
    }),
  )
  return tuningResult(USAGE_DAYS, records, { configured, known: () => false, mayRecommend: false })
}
