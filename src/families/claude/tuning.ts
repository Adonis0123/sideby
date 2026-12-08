// Context tuning for a Claude Code Account (spec §3.18): replays its recent session logs against candidate
// Compaction Thresholds. Read-only and local. The one Host config value read is `autoCompactWindow` from the
// Account's `settings.json`; no other key of that file is returned, logged or cached.
import { open, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  decodeKeys,
  decodeVarints,
  encodeKeys,
  encodeVarints,
  FileMemo,
  scanJsonlFile,
} from '../../core/file-memo.ts'
import { mapLimit } from '../../core/live-sessions-procs.ts'
import { USAGE_DAYS } from '../../core/quota-levels.ts'
import {
  type Compaction,
  getOrCreate,
  IDLE_OBSERVED_MS,
  type ModelRecords,
  type Turn,
  tuningResult,
} from '../../core/tuning.ts'
import type { Account, ReadContext, TuningResult } from '../../types.ts'
import { listJsonl } from './usage.ts'

const DAY_MS = 86_400_000
const SETTINGS_MAX_BYTES = 1_000_000
const B_COMPACT_BOUNDARY = Buffer.from('compact_boundary')
const B_ASSISTANT = Buffer.from('"assistant"')
const B_USAGE = Buffer.from('"usage"')
const B_USER = Buffer.from('"user"')
const CLAUDE_TOP_TYPE = /^\{"type":"([^"\\]+)"/
const CLAUDE_SIDECHAIN_HEAD = /^\{"parentUuid":(?:null|"[^"\\]+"),"isSidechain":true[,}]/
const CLAUDE_PARENT_HEAD =
  /^\{"parentUuid":(?:null|"[^"\\]+"),"isSidechain":false(?:,"[a-zA-Z0-9_]+":(?:"[^"\\]*"|\d+|true|false|null))*?(?:,"attachment":\{|,"type":"([^"\\]+)")/

function classifyClaudeHead(head: Buffer): 'skip' | 'user' | 'keep' {
  const s = head.toString('latin1')
  if (CLAUDE_SIDECHAIN_HEAD.test(s)) return 'skip'
  const m1 = CLAUDE_TOP_TYPE.exec(s)
  if (m1) {
    const t = m1[1]!
    if (t === 'assistant' || t === 'system') return 'keep'
    return t === 'user' ? 'user' : 'skip'
  }
  const m2 = CLAUDE_PARENT_HEAD.exec(s)
  if (m2) {
    const t = m2[1]
    if (t === 'assistant' || t === 'system') return 'keep'
    return t === 'user' ? 'user' : 'skip'
  }
  return 'keep'
}

export const isKnownClaudeModel = (id: string) => id.startsWith('claude-')
/** Context window of a model, from the table or the records: a context that grew past 200K is a 1M window. */
const windowOf = (maxCtx: number) => (maxCtx > 200_000 ? 1_000_000 : 200_000)

/**
 * Models with a native 1M window, which compact at about 967K when nothing is set: the Fable models, Sonnet 5 and
 * later, Haiku 5.5 and Opus 4.7 and later (https://code.claude.com/docs/en/model-config).
 */
const NATIVE_1M = /^claude-(fable|sonnet-[5-9]|haiku-[5-9]|opus-(4-[7-9]|[5-9]))/
const NATIVE_DEFAULT_THRESHOLD = 967_000

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

/** `[key, ts, session, model, ctx, out, write5m, write1h]` */
type TurnRow = [string, number, string, string, number, number, number, number]
/** `[ts, session, model, trigger, pre, post, silentMs]`; `silentMs` is how long the session was quiet before it (-1 unknown). */
type CompactionRow = [number, string, string, string, number, number, number]
type CompactCompaction = [number, number, number, 0 | 1 | 2, number, number, number]

const TRIGGERS: readonly Compaction['trigger'][] = ['auto', 'manual', 'unknown']

/** WHY: compact per-file summary (interned session/model strings, front-coded ids, delta varint turns) cuts cache size and parse time. */
type PackedTuning =
  | [hasLines: 0 | 1, hasParsed: 0 | 1]
  | [
      hasLines: 0 | 1,
      hasParsed: 0 | 1,
      t0: number,
      sessions: string[],
      models: string[],
      packedKeys: string,
      packedTurns: string | number[],
      compactions: CompactCompaction[],
      singleSM: 0 | 1,
    ]

interface DecodedTuning {
  hasLines: boolean
  hasParsed: boolean
  count: number
  sessions: string[]
  models: string[]
  keys: string[]
  ts: Float64Array
  sIdx: Int32Array | null
  mIdx: Int32Array | null
  ctx: Float64Array
  out: Float64Array
  w5: Float64Array
  w1: Float64Array
  compactions: CompactionRow[]
}

const failedParses = new WeakSet<PackedTuning>()
const decodedCache = new WeakMap<PackedTuning, DecodedTuning>()

interface Row {
  type?: unknown
  subtype?: unknown
  timestamp?: unknown
  sessionId?: unknown
  requestId?: unknown
  isSidechain?: unknown
  compactMetadata?: { trigger?: unknown; preTokens?: unknown; postTokens?: unknown } | null
  message?: { id?: unknown; model?: unknown; usage?: Record<string, unknown> | null } | null
}

function intern(arr: string[], map: Map<string, number>, val: string): number {
  let idx = map.get(val)
  if (idx === undefined) {
    idx = arr.length
    arr.push(val)
    map.set(val, idx)
  }
  return idx
}

function packSummary(
  hasLines: 0 | 1,
  hasParsed: 0 | 1,
  turns: readonly TurnRow[],
  compactions: readonly CompactionRow[],
): PackedTuning {
  if (turns.length === 0 && compactions.length === 0) return [hasLines, hasParsed]
  const sessions: string[] = []
  const sMap = new Map<string, number>()
  const models: string[] = []
  const mMap = new Map<string, number>()
  for (const t of turns) {
    intern(sessions, sMap, t[2])
    intern(models, mMap, t[3])
  }
  for (const c of compactions) {
    intern(sessions, sMap, c[1])
    if (c[2]) intern(models, mMap, c[2])
  }
  const singleSM: 0 | 1 = sessions.length <= 1 && models.length <= 1 ? 1 : 0
  const keys: string[] = []
  const nums: number[] = []
  let allInt = true
  let hasT0 = false
  let t0 = 0
  let prevT = 0
  for (const t of turns) {
    keys.push(t[0])
    const ts = Math.trunc(t[1])
    if (!hasT0) {
      hasT0 = true
      t0 = ts
      prevT = ts
    }
    const dt = ts - prevT
    prevT = ts
    if (
      allInt &&
      (!Number.isSafeInteger(t[4]) ||
        !Number.isSafeInteger(t[5]) ||
        !Number.isSafeInteger(t[6]) ||
        !Number.isSafeInteger(t[7]))
    )
      allInt = false
    if (singleSM) nums.push(dt, t[4], t[5], t[6], t[7])
    else nums.push(dt, sMap.get(t[2])!, mMap.get(t[3])!, t[4], t[5], t[6], t[7])
  }
  const compactComps: CompactCompaction[] = compactions.map((c) => [
    c[0],
    sMap.get(c[1])!,
    c[2] ? mMap.get(c[2])! : -1,
    c[3] === 'auto' ? 0 : c[3] === 'manual' ? 1 : 2,
    c[4],
    c[5],
    c[6],
  ])
  return [
    hasLines,
    hasParsed,
    t0,
    sessions,
    models,
    encodeKeys(keys),
    allInt ? encodeVarints(nums) : nums,
    compactComps,
    singleSM,
  ]
}

function decodeTuning(packed: PackedTuning): DecodedTuning {
  const cached = decodedCache.get(packed)
  if (cached) return cached
  const hasLines = packed[0] === 1
  const hasParsed = packed[1] === 1
  if (packed.length === 2) {
    const empty: DecodedTuning = {
      hasLines,
      hasParsed,
      count: 0,
      sessions: [],
      models: [],
      keys: [],
      ts: new Float64Array(0),
      sIdx: null,
      mIdx: null,
      ctx: new Float64Array(0),
      out: new Float64Array(0),
      w5: new Float64Array(0),
      w1: new Float64Array(0),
      compactions: [],
    }
    decodedCache.set(packed, empty)
    return empty
  }
  const [, , t0, sessions, models, packedKeys, packedTurns, compactComps, singleSM] = packed
  const keys = decodeKeys(packedKeys)
  const nums = typeof packedTurns === 'string' ? decodeVarints(packedTurns) : packedTurns
  const n = keys.length
  const ts = new Float64Array(n)
  const sIdx = singleSM ? null : new Int32Array(n)
  const mIdx = singleSM ? null : new Int32Array(n)
  const ctx = new Float64Array(n)
  const out = new Float64Array(n)
  const w5 = new Float64Array(n)
  const w1 = new Float64Array(n)
  let curT = t0
  let p = 0
  for (let i = 0; i < n; i++) {
    curT += nums[p++]!
    ts[i] = curT
    if (!singleSM) {
      sIdx![i] = nums[p++]!
      mIdx![i] = nums[p++]!
    }
    ctx[i] = nums[p++]!
    out[i] = nums[p++]!
    w5[i] = nums[p++]!
    w1[i] = nums[p++]!
  }
  const compactions: CompactionRow[] = compactComps.map((c) => [
    c[0],
    sessions[c[1]] ?? '',
    c[2] >= 0 ? (models[c[2]] ?? '') : '',
    TRIGGERS[c[3]] ?? 'unknown',
    c[4],
    c[5],
    c[6],
  ])
  const decoded: DecodedTuning = {
    hasLines,
    hasParsed,
    count: n,
    sessions,
    models,
    keys,
    ts,
    sIdx,
    mIdx,
    ctx,
    out,
    w5,
    w1,
    compactions,
  }
  decodedCache.set(packed, decoded)
  return decoded
}

interface PendingSpokeLine {
  lineNo: number
  offset: number
  len: number
}

interface PendingCompaction {
  lineNo: number
  entry: CompactionRow
  minSpokeLine: number
  spokeEndIdx: number
}

async function parseFile(file: string, since: number): Promise<PackedTuning> {
  const byKey = new Map<string, TurnRow>()
  const compactions: CompactionRow[] = []
  const lastModel = new Map<string, string>()
  // Compactions logged before the first assistant row of their session in this file: they take that row's model.
  const orphans = new Map<string, CompactionRow[]>()
  // When each session last spoke, to tell a compaction that came after a long silence from one a size triggered.
  const lastSpoke = new Map<string, number>()
  const lastSpokeLine = new Map<string, number>()
  const pendingSpoke: PendingSpokeLine[] = []
  const pendingComps: PendingCompaction[] = []
  let hasParsed: 0 | 1 = 0

  const res = await scanJsonlFile(
    file,
    (line, lineNo, offset, byteLen) => {
      if (hasParsed) {
        const hasAsst = line.includes(B_ASSISTANT)
        const hasComp = line.includes(B_COMPACT_BOUNDARY)
        if (!hasAsst && !hasComp) {
          // WHY: defer parsing `user` lines until a `compact_boundary` actually needs the last silent gap.
          if (line.includes(B_USER)) pendingSpoke.push({ lineNo, offset, len: byteLen })
          return
        }
        if (hasAsst && !hasComp && !line.includes(B_USAGE)) {
          pendingSpoke.push({ lineNo, offset, len: byteLen })
          return
        }
      }
      let row: Row
      try {
        row = JSON.parse(line.toString('utf8')) as Row
      } catch {
        return
      }
      hasParsed = 1
      const ts = typeof row?.timestamp === 'string' ? Date.parse(row.timestamp) : Number.NaN
      const session = typeof row?.sessionId === 'string' ? row.sessionId : file
      if (row?.type === 'system' && row.subtype === 'compact_boundary') {
        const m = row.compactMetadata
        const pre = num(m?.preTokens)
        const post = num(m?.postTokens)
        if (!Number.isFinite(ts) || ts < since || !pre || !post) return
        const t = m?.trigger
        const before = lastSpoke.get(session)
        const minSpokeLine = lastSpokeLine.get(session) ?? 0
        const entry: CompactionRow = [
          ts,
          session,
          lastModel.get(session) ?? '',
          t === 'auto' || t === 'manual' ? t : 'unknown',
          pre,
          post,
          before === undefined ? -1 : ts - before,
        ]
        compactions.push(entry)
        if (pendingSpoke.length > 0 && pendingSpoke[pendingSpoke.length - 1]!.lineNo > minSpokeLine) {
          pendingComps.push({ lineNo, entry, minSpokeLine, spokeEndIdx: pendingSpoke.length })
        }
        // The compaction itself is activity: a second one right after it did not follow a silence of its own.
        lastSpoke.set(session, ts)
        lastSpokeLine.set(session, lineNo)
        if (!entry[2]) orphans.set(session, [...(orphans.get(session) ?? []), entry])
        return
      }
      if (
        (row?.type === 'assistant' || row?.type === 'user') &&
        row.isSidechain !== true &&
        Number.isFinite(ts)
      ) {
        lastSpoke.set(session, ts)
        lastSpokeLine.set(session, lineNo)
      }
      if (row?.type !== 'assistant' || row.isSidechain === true) return
      const usage = row.message?.usage
      const model = row.message?.model
      if (
        typeof usage !== 'object' ||
        usage === null ||
        typeof model !== 'string' ||
        !model ||
        model === '<synthetic>'
      )
        return
      lastModel.set(session, model)
      if (orphans.size > 0) {
        for (const o of orphans.get(session) ?? []) o[2] = model
        orphans.delete(session)
      }
      if (!Number.isFinite(ts) || ts < since) return
      const id = row.message?.id
      const key =
        typeof id === 'string'
          ? id.startsWith('msg_01')
            ? `m${id.slice(6)}`
            : `i${id}`
          : typeof row.requestId === 'string'
            ? `r${row.requestId}`
            : ''
      const mapKey = key || `\0${lineNo}`
      const cc = usage.cache_creation as
        | { ephemeral_5m_input_tokens?: unknown; ephemeral_1h_input_tokens?: unknown }
        | undefined
      const cacheWrite = num(usage.cache_creation_input_tokens)
      const w1h = Math.min(num(cc?.ephemeral_1h_input_tokens), cacheWrite)
      const ctx = num(usage.input_tokens) + num(usage.cache_read_input_tokens) + cacheWrite
      // Re-insert so the last line of a message wins, as in the usage reader.
      if (key) byKey.delete(mapKey)
      byKey.set(mapKey, [key, ts, session, model, ctx, num(usage.output_tokens), cacheWrite - w1h, w1h])
    },
    {
      skipLongLine: (head) => {
        if (hasParsed !== 1) return false
        const kind = classifyClaudeHead(head)
        return kind === 'skip' || kind === 'user'
      },
      onSkippedLongLine: (head, lineNo, offset, byteLen) => {
        if (classifyClaudeHead(head) === 'user') pendingSpoke.push({ lineNo, offset, len: byteLen })
      },
    },
  )
  let failed = res.failed

  // WHY: resolve each compaction's silent gap by parsing backwards from the immediately preceding deferred line only.
  if (pendingComps.length > 0 && pendingSpoke.length > 0) {
    const parsedSpoke = new Map<number, { session: string; ts: number } | null>()
    let fh: import('node:fs/promises').FileHandle | undefined
    try {
      fh = await open(file, 'r')
      for (const pc of pendingComps) {
        const targetSession = pc.entry[1]
        for (let i = pc.spokeEndIdx - 1; i >= 0; i--) {
          const u = pendingSpoke[i]!
          if (u.lineNo <= pc.minSpokeLine) break
          let info = parsedSpoke.get(u.lineNo)
          if (info === undefined) {
            const tmp = Buffer.allocUnsafe(u.len)
            const { bytesRead } = await fh.read(tmp, 0, u.len, u.offset)
            info = null
            try {
              const row = JSON.parse(tmp.subarray(0, bytesRead).toString('utf8')) as Row
              if ((row?.type === 'user' || row?.type === 'assistant') && row.isSidechain !== true) {
                const uts = typeof row.timestamp === 'string' ? Date.parse(row.timestamp) : Number.NaN
                if (Number.isFinite(uts))
                  info = { session: typeof row.sessionId === 'string' ? row.sessionId : file, ts: uts }
              }
            } catch {
              // WHY: malformed deferred line is ignored just as in the forward scan.
            }
            parsedSpoke.set(u.lineNo, info)
          }
          if (info && info.session === targetSession) {
            pc.entry[6] = pc.entry[0] - info.ts
            break
          }
        }
      }
    } catch {
      failed = true
    } finally {
      await fh?.close().catch(() => {})
    }
  }

  const packed = packSummary(res.lines > 0 ? 1 : 0, hasParsed, [...byKey.values()], compactions)
  if (failed) failedParses.add(packed)
  return packed
}

/** Per-file summaries per Account directory; a file is parsed again only after it changed. */
export const claudeTuningMemo = new FileMemo<PackedTuning>({ name: 'claude-tuning', version: 4, shard: true })

/** The Account's configured Compaction Threshold, or null for the Host default. Reads exactly one key. */
export async function readAutoCompactWindow(dir: string): Promise<number | null> {
  try {
    const file = join(dir, 'settings.json')
    const st = await stat(file)
    if (!st.isFile() || st.size > SETTINGS_MAX_BYTES) return null
    const json = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown> | null
    const v = json && typeof json === 'object' ? json.autoCompactWindow : undefined
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : null
  } catch {
    return null
  }
}

export async function readClaudeTuning(account: Account, ctx: ReadContext): Promise<TuningResult> {
  const configuredPromise = readAutoCompactWindow(account.dir)
  const files = await listJsonl(join(account.dir, 'projects'))
  if (!files.length) {
    await configuredPromise
    return {
      status: 'unavailable',
      reason: 'no-session',
      detail: 'no Claude Code sessions recorded for this account yet',
    }
  }
  const now = ctx.now.getTime()
  const since = now - USAGE_DAYS * DAY_MS
  const memo = claudeTuningMemo.pass(account.dir)

  // WHY: stat session logs concurrently while preserving file order for deterministic last-line-wins deduplication.
  const recent = (
    await mapLimit(files, 64, async (file) => {
      const st = await stat(file).catch(() => null)
      return st && st.mtimeMs >= since ? { file, st } : null
    })
  ).filter((x): x is { file: string; st: import('node:fs').Stats } => x !== null)

  // WHY: parse cache misses concurrently while preserving `recent` order for deterministic cross-file dedupe.
  const parsedFiles = await mapLimit(recent, 8, ({ file, st }) =>
    memo.get(
      file,
      st,
      () => parseFile(file, since),
      (v) => !failedParses.has(v),
    ),
  )
  memo.done()

  let anyLines = false
  let anyParsed = false
  const decoded: DecodedTuning[] = []
  const compactions: CompactionRow[] = []
  const compactionKeys = new Set<string>()
  for (const p of parsedFiles) {
    const d = decodeTuning(p)
    if (d.hasLines) anyLines = true
    if (d.hasParsed) anyParsed = true
    if (d.count > 0) decoded.push(d)
    // A resumed session can repeat its history in a new file; one compaction counts once.
    for (const c of d.compactions) {
      const ck = `${c[1]}:${c[0]}:${c[4]}`
      if (!compactionKeys.has(ck)) {
        compactionKeys.add(ck)
        compactions.push(c)
      }
    }
  }
  if (anyLines && !anyParsed) {
    await configuredPromise
    return {
      status: 'unavailable',
      reason: 'unrecognized',
      detail: `session logs in the last ${USAGE_DAYS} days could not be parsed as JSON lines`,
    }
  }

  // WHY: mark cross-file overwritten turns in one pass so grouping skips them without Map.delete churn.
  let overwritten: Set<number> | null = null
  if (decoded.length > 1) {
    const seen = new Map<string, number>()
    let gid = 0
    for (let f = 0; f < decoded.length; f++) {
      const keys = decoded[f]!.keys
      for (let i = 0; i < keys.length; i++, gid++) {
        const k = keys[i]!
        if (!k) continue
        const prev = seen.get(k)
        if (prev !== undefined) {
          if (!overwritten) overwritten = new Set()
          overwritten.add(prev)
        }
        seen.set(k, gid)
      }
    }
  }

  // A compaction whose own file never named a model takes the model its session used in another file. The rows
  // belong to the cache, so a resolved copy is made instead of editing them.
  const needSessionModel = compactions.some((c) => !c[2])
  const sessionModel = needSessionModel ? new Map<string, string>() : null
  const sessionMaxTs = needSessionModel ? new Map<string, number>() : null

  // Group per model, then per session; a session that switched models is replayed once per model.
  const byModel = new Map<string, { sessions: Map<string, Turn[]>; maxCtx: number }>()
  let gid = 0
  for (let f = 0; f < decoded.length; f++) {
    const d = decoded[f]!
    const { ts, sIdx, mIdx, ctx: ctxArr, out: outArr, w5, w1 } = d
    const uniSession = sIdx === null ? d.sessions[0]! : ''
    const uniModel = mIdx === null ? d.models[0]! : ''
    for (let i = 0; i < d.count; i++, gid++) {
      if (overwritten?.has(gid)) continue
      const t = ts[i]!
      const session = sIdx === null ? uniSession : d.sessions[sIdx[i]!]!
      const model = mIdx === null ? uniModel : d.models[mIdx[i]!]!
      if (sessionModel && sessionMaxTs) {
        const prev = sessionMaxTs.get(session)
        if (prev === undefined || t >= prev) {
          sessionMaxTs.set(session, t)
          sessionModel.set(session, model)
        }
      }
      if (t > now || t < since) continue
      const c = ctxArr[i]!
      const bucket = getOrCreate(byModel, model, () => ({ sessions: new Map<string, Turn[]>(), maxCtx: 0 }))
      if (c > bucket.maxCtx) bucket.maxCtx = c
      const list = getOrCreate(bucket.sessions, session, () => [] as Turn[])
      list.push({ ts: t, ctx: c, out: outArr[i]!, write5m: w5[i]!, write1h: w1[i]! })
    }
  }
  if (!byModel.size) {
    await configuredPromise
    return {
      status: 'unavailable',
      reason: 'no-session',
      detail: `no Claude Code turns in the last ${USAGE_DAYS} days`,
    }
  }

  const resolved = sessionModel
    ? compactions.map(
        (c): CompactionRow => (c[2] ? c : [c[0], c[1], sessionModel.get(c[1]) ?? '', c[3], c[4], c[5], c[6]]),
      )
    : compactions

  const compsByModel = new Map<string, { list: Compaction[]; maxPre: number }>()
  for (const c of resolved) {
    if (c[0] < since || c[0] > now || !c[2]) continue
    const bucket = getOrCreate(compsByModel, c[2], () => ({ list: [] as Compaction[], maxPre: 0 }))
    if (c[4] > bucket.maxPre) bucket.maxPre = c[4]
    bucket.list.push({
      ts: c[0],
      trigger: c[3] as Compaction['trigger'],
      pre: c[4],
      post: c[5],
      idle: c[3] === 'auto' && c[6] >= IDLE_OBSERVED_MS,
    })
  }

  const configured = await configuredPromise
  const records: ModelRecords[] = []
  for (const [model, bucket] of byModel) {
    const list: Turn[][] = []
    for (const turns of bucket.sessions.values()) {
      let sorted = true
      for (let i = 1; i < turns.length; i++) {
        if (turns[i]!.ts < turns[i - 1]!.ts) {
          sorted = false
          break
        }
      }
      if (!sorted) turns.sort((a, b) => a.ts - b.ts)
      list.push(turns)
    }
    const compBucket = compsByModel.get(model)
    const comps = compBucket?.list ?? []
    const native = NATIVE_1M.test(model)
    // Elsewhere the window comes from the records: a context past 200K means the model runs with 1M.
    const window = native ? 1_000_000 : Math.max(windowOf(bucket.maxCtx), windowOf(compBucket?.maxPre ?? 0))
    records.push({
      model,
      sessions: list,
      compactions: comps,
      contextWindow: window,
      defaultThreshold: native ? NATIVE_DEFAULT_THRESHOLD : window,
    })
  }
  return tuningResult(USAGE_DAYS, records, { configured, known: isKnownClaudeModel, mayRecommend: true })
}
