import { mkdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  Account,
  Env,
  LoginEvents,
  LoginProblem,
  QuotaFetch,
  QuotaResult,
  QuotaWindow,
  ReadContext,
} from '../types.ts'
import { writeFileAtomic } from './fs-safe.ts'
import { takeFileLock } from './lock.ts'
import { windowLevel } from './quota-levels.ts'
import {
  keptQuota,
  type QuotaStoreEntry,
  quotaStoreFile,
  readQuotaStore,
  writeQuotaStore,
} from './quota-store.ts'
import { inCi } from './update.ts'

/**
 * `wait`: ask when the kept answer is old, and wait for it (the CLI). `background`: ask when old, but show the kept
 * answer now (the Panel; with nothing kept it waits a few seconds). `force`: ask now, and wait (a refresh). `never`:
 * the kept answer only. `look` and `look-background`: as `wait` and `background`, for a user who just opened a view of
 * the Quota; that counts as use of the login, so an idle Account is asked too (ADR-0167).
 */
export type QuotaFetchMode = 'wait' | 'background' | 'look' | 'look-background' | 'force' | 'never'

export interface QuotaAskHint {
  pinned?: boolean
  hidden?: boolean
  usedAt?: number
  local?: QuotaResult | null
  /**
   * WHY: ADR-0072. Real ms, compared with when an ask began, never with when its answer was kept: an ask that began
   * before a change (a Limit Reset just spent) can be kept after it.
   */
  notBefore?: number
  /** WHY: a Same Login gets one extra ask per reset instant, whichever of its Accounts asks (ADR-0073). */
  peers?: () => Promise<readonly (QuotaStoreEntry | null)[]>
  /**
   * WHY: ADR-0072. Real ms of the login's last Limit Reset: an answer whose ask began before it may hold the old
   * numbers, however late it arrives, so it is not kept and the Account stays due.
   */
  changedAt?: () => Promise<number | undefined>
  lastActive?: () => Promise<number | undefined>
  hostArgs?: readonly string[]
  kept?: QuotaStoreEntry | null
}

export const IN_USE_MS = 5 * 60_000
/** WHY: recent-activity grace window for `onlyWhenActive` so an ongoing turn started just before a check still refreshes (ADR-0092). */
export const ACTIVE_GRACE_MS = 10 * 60_000

/** WHY: hashed, not random: the Panel's repeated polls would soon draw a zero and collapse the spread (ADR-0092). */
export function fetchJitterMs(ref: string, attemptedAt: string | undefined, jitterMinutes?: number): number {
  if (
    !attemptedAt ||
    !(typeof jitterMinutes === 'number' && Number.isFinite(jitterMinutes) && jitterMinutes > 0)
  )
    return 0
  const maxMs = Math.round(jitterMinutes * 60_000)
  if (maxMs <= 0) return 0
  const input = `${ref}\0${attemptedAt}`
  let h = 2166136261
  for (let i = 0; i < input.length; i++) h = Math.imul(h ^ input.charCodeAt(i), 16777619)
  return (h >>> 0) % (maxMs + 1)
}

export async function activeForFetch(
  fq: Pick<QuotaFetch, 'onlyWhenActive'>,
  kept: QuotaStoreEntry | null,
  hint: QuotaAskHint,
  now: Date,
): Promise<boolean> {
  if (!fq.onlyWhenActive || !kept) return true
  if (!hint.lastActive) return false
  const used = await hint.lastActive().catch(() => undefined)
  if (used === undefined || !Number.isFinite(used)) return false
  const keptAt = Date.parse(kept.attemptedAt)
  if (Number.isFinite(keptAt) && used > keptAt) return true
  const since = now.getTime() - used
  return since >= -60_000 && since <= ACTIVE_GRACE_MS
}

export async function pacedFetch(
  fq: QuotaFetch,
  kept: QuotaStoreEntry | null,
  local: QuotaResult | null | undefined,
  hint: QuotaAskHint,
  now: Date,
): Promise<QuotaFetch> {
  const short = fq.activeEveryMinutes
  if (!hint.lastActive || !(typeof short === 'number' && short > 0 && short < fq.everyMinutes)) return fq
  // WHY: ADR-0164 the long interval ends only after its jitter, so a login that comes into use inside it is paced too.
  const longest = fq.everyMinutes + (fq.jitterMinutes ?? 0)
  const between = (at: number) => {
    const age = now.getTime() - at
    return age >= short * 60_000 && age < longest * 60_000
  }
  const keptAt = Date.parse(kept?.attemptedAt ?? '')
  const localAt = local?.status === 'ok' ? Date.parse(local.observedAt) : Number.NaN
  if (!between(keptAt) && !between(localAt)) return fq
  const used = await hint.lastActive().catch(() => undefined)
  const since = used === undefined ? Number.NaN : now.getTime() - used
  if (!(since < IN_USE_MS && since >= -60_000)) return fq
  // A view of `fq`, not a copy: a plugin's `fetch` may live on a prototype and use `this`.
  return Object.create(fq, {
    everyMinutes: { value: short, enumerable: true },
    // WHY: ADR-0164 the spread shrinks with the interval, or 5 minutes could still become 10.
    ...(fq.jitterMinutes
      ? { jitterMinutes: { value: (fq.jitterMinutes * short) / fq.everyMinutes, enumerable: true } }
      : {}),
  }) as QuotaFetch
}

/** How far apart two reset times of one window may be: `/usage` gives minutes, the status line seconds (ADR-0085). */
const SAME_RESET_MS = 5 * 60_000

const sameWindow = (a: QuotaWindow, b: QuotaWindow): boolean =>
  (a.name ?? '') === (b.name ?? '') &&
  a.label === b.label &&
  Math.abs(Date.parse(a.resetsAt) - Date.parse(b.resetsAt)) <= SAME_RESET_MS

const lowerThan = (local: QuotaWindow, fetched: QuotaWindow): boolean =>
  sameWindow(local, fetched) && fetched.usedPercent - local.usedPercent >= 1

const beganAfter = (entry: QuotaStoreEntry | null, notBefore: number): boolean =>
  Date.parse(entry?.startedAt ?? '') >= notBefore

/**
 * WHY: ADR-0085. Claude Code's status line sees only the plan-wide windows, so a kept model-group window or count of
 * Limit Resets still needs the Host; Codex's local records can replay old numbers (`localFallbackOnly`).
 */
export function localCovers(
  fq: Pick<QuotaFetch, 'everyMinutes' | 'localFallbackOnly'>,
  local: QuotaResult | null | undefined,
  kept: QuotaStoreEntry | null,
  now: Date,
): boolean {
  if (fq.localFallbackOnly || local?.status !== 'ok' || !kept?.quota) return false
  const every = fq.everyMinutes * 60_000
  const fresh = (at: number) =>
    Number.isFinite(at) && now.getTime() - at >= -60_000 && now.getTime() - at < every
  if (!fresh(Date.parse(local.observedAt))) return false
  if (kept.quota.limitResets && !local.limitResets) return false
  const mine = new Map(local.windows.map((w) => [`${w.name ?? ''}\0${w.label}`, w]))
  const keptAt = kept.quota.observedAt
  return kept.quota.windows.every((w) => {
    const own = mine.get(`${w.name ?? ''}\0${w.label}`)
    if (!own) return false
    // Lower than the kept reading of the same window: shown, the kept number wins (`shownQuota`), so only the Host
    // can move it (ADR-0085).
    if (lowerThan(own, w)) return false
    const at = Date.parse(own.observedAt ?? local.observedAt)
    if (!fresh(at)) return false
    const before = Date.parse(w.observedAt ?? keptAt)
    if (Number.isFinite(before) && at < before) return false
    const reset = Date.parse(w.resetsAt)
    return !(Number.isFinite(reset) && reset <= now.getTime() && reset > at)
  })
}

export const FETCH_TIMEOUT_MS = 20_000
const FIRST_WAIT_MS = 4_000
export const MAX_ASKS = 4
const GATHER_MS = 25
const SLOT_WAIT_MS = 60_000
const LOCK = { staleMs: 30_000, beatMs: 5_000, maxMs: 120_000 }

const inFlight = new Map<string, Promise<QuotaStoreEntry | null>>()

/**
 * Why the extra ask after a passed reset time (ADR-0073) was not sent for an Account file: its mark could not be
 * saved. Shown with the kept answer until a write to that file works again.
 */
const unmarked = new Map<string, string>()

const noted = (file: string, kept: QuotaStoreEntry | null): QuotaStoreEntry | null => {
  const why = unmarked.get(file)
  return kept && why && !kept.error ? { ...kept, error: why } : kept
}

export function quotaAsking(stateDir: string, family: string, name: string): boolean {
  return inFlight.has(quotaStoreFile(stateDir, family, name))
}

interface Job {
  rank: number
  usedAt: number
  seq: number
  start: () => void
}
const waiting: Job[] = []
let running = 0
let seq = 0
let gathering = false

function pump(): void {
  waiting.sort((a, b) => a.rank - b.rank || b.usedAt - a.usedAt || a.seq - b.seq)
  while (running < MAX_ASKS && waiting.length) {
    running++
    waiting.shift()!.start()
  }
}

function queued<T>(rank: number, usedAt: number, fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    waiting.push({
      rank,
      usedAt,
      seq: seq++,
      start: () =>
        // WHY: wrap fn() in Promise.resolve().then so synchronous throws (e.g. from lazy hostEnv/selectEnv) reject cleanly and release the queue slot.
        void Promise.resolve()
          .then(fn)
          .then(resolve, reject)
          .finally(() => {
            running--
            pump()
          }),
    })
    if (gathering) return
    gathering = true
    setTimeout(() => {
      gathering = false
      pump()
    }, GATHER_MS)
  })
}

/**
 * WHY: serialize fetches within one Family across processes and space consecutive Accounts by `gapMs` plus a small
 * deterministic spread so multi-account queries never hit the vendor concurrently (ADR-0092).
 */
async function takeFamilyTurn(
  stateDir: string,
  family: string,
  gapMs: number,
  ref: string,
): Promise<(() => Promise<void>) | null> {
  const dir = join(stateDir, 'quota', 'asking')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const lock = await takeFileLock(join(dir, `family-${family}.lock`), {
    ...LOCK,
    wait: { timeoutMs: SLOT_WAIT_MS, pollMs: 100 },
  }).catch(() => null)
  if (!lock) return null
  const stampFile = join(dir, `family-${family}.last`)
  const lastMs = await stat(stampFile).then(
    (s) => s.mtimeMs,
    () => Number.NaN,
  )
  if (Number.isFinite(lastMs)) {
    const spreadMs = fetchJitterMs(ref, String(Math.floor(lastMs)), Math.min(gapMs, 2_000) / 60_000)
    const waitMs = gapMs + spreadMs - (Date.now() - lastMs)
    if (waitMs > 0) await new Promise<void>((r) => setTimeout(r, waitMs))
  }
  return async () => {
    await writeFileAtomic(stampFile, `${Date.now()}\n`, 0o600).catch(() => {})
    await lock()
  }
}

async function takeSlot(stateDir: string, waitMs: number): Promise<(() => Promise<void>) | null> {
  const dir = join(stateDir, 'quota', 'asking')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const deadline = Date.now() + waitMs
  for (;;) {
    for (let i = 0; i < MAX_ASKS; i++) {
      const release = await takeFileLock(join(dir, `${i}.lock`), LOCK).catch(() => null)
      if (release) return release
    }
    if (Date.now() >= deadline) return null
    // WHY: not unref'd: a CLI that waits for a place must stay alive meanwhile.
    await new Promise((r) => setTimeout(r, 150))
  }
}

export function quotaCheckOff(
  family: string,
  config: { quota?: { check?: Record<string, boolean> } },
  env: Env,
): string | null {
  if (config.quota?.check?.[family] === false)
    return `Quota checks are turned off for this tool (config quota.check.${family}); turn them on in the Panel's settings`
  if (inCi(env)) return 'Quota checks are off in CI'
  return null
}

const sleep = (ms: number) =>
  new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), ms).unref()
  })

async function runFetch(
  fq: QuotaFetch,
  account: Account,
  ctx: ReadContext,
  hostEnv: Env,
  file: string,
  hint: QuotaAskHint = {},
): Promise<QuotaStoreEntry | null> {
  const kept = await readQuotaStore(file)
  const startedAt = new Date().toISOString()
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS)
  const aborted = new Promise<never>((_, reject) => {
    ac.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
  })
  aborted.catch(() => {})
  let answer: QuotaResult | undefined
  let error: string | undefined
  // ADR-0071: only two times of what is kept reach the Family, never the numbers. A good answer from before the
  // Host said the Account is billed through an API key (`noSubscriptionAt`) no longer counts as one.
  const goodAt = kept?.quota?.windows.length && !kept.noSubscriptionAt ? kept.quota.observedAt : undefined
  const earlier = {
    ...(goodAt && Number.isFinite(Date.parse(goodAt)) ? { observedAt: goodAt } : {}),
    ...(kept?.loginExpiredAt ? { loginExpiredAt: kept.loginExpiredAt } : {}),
  }
  try {
    answer = await Promise.race([
      fq.fetch(account, {
        ...ctx,
        signal: ac.signal,
        hostEnv,
        hostArgs: hint.hostArgs ?? [],
        ...(Object.keys(earlier).length ? { kept: earlier } : {}),
      }),
      aborted,
    ])
  } catch (err) {
    error = ac.signal.aborted
      ? `no answer within ${FETCH_TIMEOUT_MS / 1000} seconds; sideby asks again in ${fq.everyMinutes} minutes`
      : ((err as Error)?.message ?? String(err))
  } finally {
    clearTimeout(timer)
    if (!ac.signal.aborted) ac.abort()
  }
  if (answer?.status === 'unavailable') error = answer.detail ?? answer.reason
  if (answer?.status === 'ok' && hint.changedAt) {
    const changed = await hint.changedAt().catch(() => undefined)
    if (changed !== undefined && Date.parse(startedAt) < changed) return kept
  }
  const quota = answer?.status === 'ok' ? keptQuota(answer) : kept?.quota
  const attemptedAt = new Date().toISOString()
  // An answer that asks for a new sign-in marks the login expired; a good answer clears it; any other failure keeps
  // what was known (ADR-0071).
  const since = (now: boolean, before?: string): string | undefined => {
    if (answer?.status === 'ok') return undefined
    return now ? attemptedAt : before
  }
  const said = answer?.status === 'unavailable' ? answer : undefined
  const loginExpiredAt = since(said?.loginExpired === true, kept?.loginExpiredAt)
  const noSubscriptionAt = since(said?.reason === 'api-account', kept?.noSubscriptionAt)
  // Marks of reset instants already asked for (ADR-0073) stay only while the kept answer still has that instant.
  const instants = new Set((quota?.windows ?? []).map((w) => Date.parse(w.resetsAt)))
  const resetAsked = (kept?.resetAsked ?? []).filter((t) => instants.has(Date.parse(t)))
  const entry: QuotaStoreEntry = {
    version: 1,
    attemptedAt,
    startedAt,
    ...(quota ? { quota } : {}),
    ...(error ? { error } : {}),
    ...(loginExpiredAt ? { loginExpiredAt } : {}),
    ...(noSubscriptionAt ? { noSubscriptionAt } : {}),
    ...(resetAsked.length ? { resetAsked } : {}),
  }
  await writeQuotaStore(file, entry).then(
    () => unmarked.delete(file),
    () => {},
  )
  return entry
}

const peersOf = (hint: QuotaAskHint): Promise<readonly (QuotaStoreEntry | null)[]> =>
  hint.peers ? hint.peers().catch(() => []) : Promise.resolve([])

export function passedResets(
  kept: QuotaStoreEntry | null,
  now: Date,
  peers: readonly (QuotaStoreEntry | null)[] = [],
): string[] {
  const q = kept?.quota
  if (!q) return []
  const asked = new Set((kept.resetAsked ?? []).map((t) => Date.parse(t)))
  const out = new Map<number, string>()
  for (const w of q.windows) {
    const at = Date.parse(w.resetsAt)
    const taken = Date.parse(w.observedAt ?? q.observedAt)
    if (!Number.isFinite(at) || !Number.isFinite(taken)) continue
    if (at > taken && at <= now.getTime() && !asked.has(at)) out.set(at, new Date(at).toISOString())
  }
  for (const p of peers) {
    for (const t of p?.resetAsked ?? []) out.delete(Date.parse(t))
    const answered = !p?.quota
      ? Number.NaN
      : Date.parse(p.error ? p.quota.observedAt : (p.startedAt ?? p.quota.observedAt))
    if (Number.isFinite(answered)) for (const at of [...out.keys()]) if (answered >= at) out.delete(at)
  }
  return [...out.values()]
}

/** WHY: an `extra` ask goes out only once its mark is on disk, or a failed one would repeat on every read (ADR-0073). */
async function askOnce(
  fq: QuotaFetch,
  account: Account,
  ctx: ReadContext,
  hostEnv: Env,
  file: string,
  judged: QuotaStoreEntry | null,
  extra: boolean,
  notBefore?: number,
  hint: QuotaAskHint = {},
): Promise<QuotaStoreEntry | null> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const lock = await takeFileLock(`${file}.lock`, {
    ...LOCK,
    wait: { timeoutMs: FETCH_TIMEOUT_MS + 10_000, pollMs: 100 },
  }).catch(() => null)
  if (!lock) return readQuotaStore(file)
  try {
    const kept = await readQuotaStore(file)
    const early = notBefore !== undefined && !beganAfter(kept, notBefore)
    if (kept && kept.attemptedAt !== judged?.attemptedAt && !early) return kept
    const due = passedResets(kept, ctx.now, await peersOf(hint))
    // WHY: judged again under the lock: another process may have asked for this reset while this one waited.
    if (extra && kept && !due.length && !olderThanInterval(fq, kept, ctx.now, account.ref)) return kept
    if (kept && due.length) {
      const marked = await writeQuotaStore(file, {
        ...kept,
        resetAsked: [...(kept.resetAsked ?? []), ...due],
      }).then(
        () => true,
        () => false,
      )
      if (marked) unmarked.delete(file)
      else if (extra) {
        const why = `a window's reset time has passed, but sideby could not write ${file} to note that it asks again, so it did not ask; it will once that file can be written, or at the next regular check`
        unmarked.set(file, why)
        return noted(file, kept)
      }
    }
    const familyTurn =
      fq.serialGapMs && fq.serialGapMs > 0
        ? await takeFamilyTurn(ctx.stateDir, account.family, fq.serialGapMs, account.ref)
        : async () => {}
    if (!familyTurn) return readQuotaStore(file)
    try {
      const slot = await takeSlot(ctx.stateDir, SLOT_WAIT_MS)
      if (!slot) return readQuotaStore(file)
      try {
        return await runFetch(fq, account, ctx, hostEnv, file, hint)
      } finally {
        await slot()
      }
    } finally {
      await familyTurn()
    }
  } finally {
    await lock()
  }
}

function olderThanInterval(
  fq: Pick<QuotaFetch, 'everyMinutes' | 'jitterMinutes'>,
  kept: QuotaStoreEntry | null,
  now: Date,
  ref = '',
): boolean {
  const at = kept ? Date.parse(kept.attemptedAt) : Number.NaN
  const age = now.getTime() - at
  const intervalMs = fq.everyMinutes * 60_000 + fetchJitterMs(ref, kept?.attemptedAt, fq.jitterMinutes)
  return !kept || !Number.isFinite(at) || age < -60_000 || age >= intervalMs
}

const tight = (kept: QuotaStoreEntry | null): boolean =>
  (kept?.quota?.windows ?? []).some((w: QuotaWindow) => !w.name && windowLevel(w) !== 'ok')

export async function fetchedQuota(
  family: QuotaFetch,
  account: Account,
  ctx: ReadContext,
  hostEnv: Env | (() => Env),
  mode: QuotaFetchMode,
  hint: QuotaAskHint = {},
): Promise<QuotaStoreEntry | null> {
  const file = quotaStoreFile(ctx.stateDir, account.family, account.name)
  const kept = hint.kept !== undefined ? hint.kept : await readQuotaStore(file)
  if (mode === 'never') return kept
  let lastActiveMemo: Promise<number | undefined> | undefined
  const looking = !hint.hidden && (mode === 'look' || mode === 'look-background')
  const effectiveHint: QuotaAskHint = looking
    ? { ...hint, lastActive: async () => ctx.now.getTime() }
    : hint.lastActive
      ? { ...hint, lastActive: () => (lastActiveMemo ??= hint.lastActive!()) }
      : hint
  const fq =
    mode === 'force' ? family : await pacedFetch(family, kept, effectiveHint.local, effectiveHint, ctx.now)
  if (mode !== 'force' && localCovers(fq, effectiveHint.local, kept, ctx.now)) return kept
  if (mode !== 'force' && !(await activeForFetch(fq, kept, effectiveHint, ctx.now))) {
    unmarked.delete(file)
    return kept
  }
  const stale = olderThanInterval(fq, kept, ctx.now, account.ref)
  const ownPassed = mode !== 'force' && !stale ? passedResets(kept, ctx.now) : null
  if (
    mode !== 'force' &&
    !stale &&
    (ownPassed!.length === 0 || passedResets(kept, ctx.now, await peersOf(effectiveHint)).length === 0)
  ) {
    unmarked.delete(file)
    return kept
  }
  const notBefore = mode === 'force' ? effectiveHint.notBefore : undefined
  let run = inFlight.get(file)
  while (run && notBefore !== undefined) {
    const joined = await run.catch(() => null)
    if (beganAfter(joined, notBefore)) return joined
    run = inFlight.get(file)
  }
  if (!run) {
    const rank = effectiveHint.hidden ? 3 : effectiveHint.pinned ? 0 : tight(kept) ? 1 : 2
    const extra = mode !== 'force' && !stale
    run = queued(rank, effectiveHint.usedAt ?? 0, () =>
      askOnce(
        fq,
        account,
        ctx,
        typeof hostEnv === 'function' ? hostEnv() : hostEnv,
        file,
        kept,
        extra,
        notBefore,
        effectiveHint,
      ),
    ).finally(() => inFlight.delete(file))
    inFlight.set(file, run)
  }
  if (mode !== 'background' && mode !== 'look-background') return run
  run.catch(() => {})
  if (kept) return noted(file, kept)
  return Promise.race([run, sleep(FIRST_WAIT_MS)]).then((e) => e ?? kept)
}

/**
 * The Expired Login of a signed-in Subscription Account (ADR-0071), from what its Host wrote (`events`) and the kept
 * Quota answer: expired when the newest sign that the login expired is newer than every sign that it works (a
 * successful turn, a good Quota answer). `signedInAt` is when a sign-in sideby started last finished.
 */
export function loginProblemOf(
  ref: string,
  events: LoginEvents | undefined,
  kept: QuotaStoreEntry | null,
  signedInAt?: string,
  /** ADR-0158: when a session sideby started was told the sign-in is gone. */
  lostAt?: string,
): LoginProblem | undefined {
  const t = (s: string | undefined) => (s ? Date.parse(s) : Number.NaN)
  const newest = (...xs: (string | undefined)[]) => {
    let best: string | undefined
    for (const x of xs) if (Number.isFinite(t(x)) && (!best || t(x) > t(best))) best = x
    return best
  }
  const expired = newest(events?.expiredAt, kept?.loginExpiredAt, lostAt)
  if (!expired) return undefined
  const working = newest(events?.workingAt, kept?.quota?.observedAt)
  if (working && t(working) >= t(expired)) return undefined
  const since = new Date(t(expired)).toISOString()
  return {
    kind: 'expired',
    since,
    message: `sign-in expired; run \`sideby login ${ref}\` to sign in again`,
    ...(signedInAt && t(signedInAt) > t(expired) ? { signedInAt } : {}),
  }
}

export function shownQuota(
  local: QuotaResult | null,
  kept: QuotaStoreEntry | null,
  off: string | null,
  localFallbackOnly = false,
): QuotaResult {
  const fetched: QuotaResult | null = kept?.quota
    ? { ...kept.quota, fetched: true, ...(kept.error ? { fetchError: kept.error } : {}) }
    : null
  const own = local?.status === 'ok' ? local : null
  if (fetched && own) {
    if (localFallbackOnly || Date.parse(own.observedAt) <= Date.parse(fetched.observedAt)) return fetched
    // WHY: a failed ask after the local reading says why that reading is old; an earlier one no longer matters.
    const failure =
      kept?.error && Date.parse(kept.attemptedAt) > Date.parse(own.observedAt)
        ? { fetchError: kept.error }
        : {}
    // A fetched window shown under the newer local reading keeps the time and source it was read at: that reading did
    // not cover it (ADR-0073).
    const stamped = (w: QuotaWindow): QuotaWindow => {
      const observedAt = w.observedAt ?? fetched.observedAt
      const source = w.source ?? fetched.source
      return {
        ...w,
        ...(observedAt !== own.observedAt ? { observedAt } : {}),
        ...(source !== own.source ? { source } : {}),
      }
    }
    // Within one window the use only grows: a local window lower than the fetched one of the same window repeats
    // older numbers, and the fetched one shows (ADR-0085). Only this way round: a newer fetched answer that fell may
    // follow a Limit Reset, which sideby cannot see for Claude Code.
    let lowered = false
    const windows = own.windows.map((w) => {
      const higher = fetched.windows.find((f) => lowerThan(w, f))
      if (!higher) return w
      lowered = true
      return stamped(higher)
    })
    const seen = new Set(own.windows.map((w) => `${w.name ?? ''}\0${w.label}`))
    const groups = fetched.windows.filter((w) => w.name && !seen.has(`${w.name}\0${w.label}`)).map(stamped)
    const limitResets = own.limitResets ?? fetched.limitResets
    if (!lowered && !groups.length && !limitResets) return { ...own, ...failure }
    return { ...own, windows: [...windows, ...groups], ...(limitResets ? { limitResets } : {}), ...failure }
  }
  if (fetched) return fetched
  if (own) return kept?.error ? { ...own, fetchError: kept.error } : own
  if (off) return { status: 'unavailable', reason: 'not-enabled', detail: off }
  if (kept?.error) return { status: 'unavailable', reason: 'fetch-failed', detail: kept.error }
  return local ?? { status: 'unavailable', reason: 'no-session' }
}
