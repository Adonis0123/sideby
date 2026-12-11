// Which Sessions an Auto Handoff chain passed a task through (spec §3.32 step 2, ADR-0057, ADR-0121): each hop of a
// chain writes `run-<runId>.json` under `<state>/handoffs/<chain>/`, and run ids start with the time, so sorting them
// sorts the hops. Read-only and best effort: reads only `sessionId` from run files and optional `title` from
// `chain.json` (never a Brief), skips unreadable files, and writes nothing.
import type { Dirent } from 'node:fs'
import { lstat, readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { cleanHandoffTitle, type LiveTitleSource, pickDisplayTitle, safeArgTitle } from './handoff-title.ts'
import { referenceText, sessionLabel } from './live-sessions-format.ts'

/** One hop of a chain: its session, when it started, and any initial `--name` title sideby injected (ADR-0121). */
export interface HandoffHop {
  sessionId: string
  /** Milliseconds since the epoch, from the run id's base36 time; 0 when it has none. */
  at: number
  /** Initial `--name` title sideby passed to this hop so unchanged injections are told apart from `/rename` (ADR-0121). */
  injectedTitle?: string
  /** Transcript path recorded in `run-<id>.json`, validated inside an Account root before reading (ADR-0121). */
  transcriptPath?: string
  /** Account ref of the opening hop (`hops[0].ref` in `chain.json`), when recorded (ADR-0121). */
  accountRef?: string
}

/** The hops of one chain, oldest first, plus its optional canonical task title and directory name (ADR-0121). */
export type HandoffChain = readonly HandoffHop[] & {
  readonly title?: string
  readonly dirName?: string
}

/** A run file bigger than this is not a hop sideby wrote; it is skipped. */
const RUN_MAX_BYTES = 256 * 1024
const RUN_FILE = /^run-.+\.json$/
const READ_CONCURRENCY = 16
const CHAIN_DIR_CACHE_MAX = 4096
const CHAIN_ROOT_CACHE_MAX = 8
const RECENT_CHAIN_WINDOW_MS = 60_000

interface CachedChainDir {
  sig: string
  chain: HandoffChain | undefined
}

// WHY: historical handoff chain directories are immutable after a session ends; caching older dirs by (mtimeMs, ctimeMs, ino)
// avoids re-reading thousands of JSON files on every Panel sync while always re-reading freshly modified dirs.
const chainCachesByRoot = new Map<string, Map<string, CachedChainDir>>()

function cacheForRoot(root: string): Map<string, CachedChainDir> {
  let m = chainCachesByRoot.get(root)
  if (!m) {
    if (chainCachesByRoot.size >= CHAIN_ROOT_CACHE_MAX) {
      const oldest = chainCachesByRoot.keys().next().value
      if (oldest !== undefined) chainCachesByRoot.delete(oldest)
    }
    m = new Map()
    chainCachesByRoot.set(root, m)
  }
  return m
}

async function entries(dir: string): Promise<Dirent[]> {
  try {
    return await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

async function hopSession(
  file: string,
): Promise<{ ok: boolean; value?: { sessionId: string; transcriptPath?: string } }> {
  try {
    const st = await lstat(file)
    if (!st.isFile() || st.size > RUN_MAX_BYTES) return { ok: true }
    const raw = JSON.parse(await readFile(file, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: true }
    const obj = raw as { sessionId?: unknown; transcriptPath?: unknown }
    if (typeof obj.sessionId !== 'string' || !obj.sessionId) return { ok: true }
    const tp = typeof obj.transcriptPath === 'string' && obj.transcriptPath ? obj.transcriptPath : undefined
    return { ok: true, value: { sessionId: obj.sessionId, ...(tp ? { transcriptPath: tp } : {}) } }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return { ok: code === 'ENOENT' }
  }
}

async function readChainMeta(
  file: string,
): Promise<{ ok: boolean; title?: string; firstRef?: string; injectedByRun: Map<string, string> }> {
  const injectedByRun = new Map<string, string>()
  try {
    const st = await lstat(file)
    if (!st.isFile() || st.size > RUN_MAX_BYTES) return { ok: true, injectedByRun }
    const raw = JSON.parse(await readFile(file, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: true, injectedByRun }
    const obj = raw as { title?: unknown; hops?: unknown }
    let firstRef: string | undefined
    if (Array.isArray(obj.hops)) {
      const first = obj.hops[0]
      if (first && typeof first === 'object') {
        const ref = (first as { ref?: unknown }).ref
        if (typeof ref === 'string' && ref) firstRef = ref
      }
      for (const hop of obj.hops) {
        if (!hop || typeof hop !== 'object') continue
        const { runId, injectedTitle } = hop as { runId?: unknown; injectedTitle?: unknown }
        const clean = typeof injectedTitle === 'string' ? cleanHandoffTitle(injectedTitle) : undefined
        if (typeof runId === 'string' && runId && clean) injectedByRun.set(runId, clean)
      }
    }
    const rawTitle = safeArgTitle(obj.title as string | undefined)
    const title = rawTitle.title
    return { ok: true, ...(title ? { title } : {}), ...(firstRef ? { firstRef } : {}), injectedByRun }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return { ok: code === 'ENOENT', injectedByRun }
  }
}

/** The time a run id starts with (`<base36 ms>-<hex>`, `newId` in handoff-chain.ts); 0 when it has none. */
function runTime(name: string): number {
  const t = Number.parseInt(name.slice('run-'.length).split('-')[0] ?? '', 36)
  return Number.isFinite(t) ? t : 0
}

/** Every Handoff chain under `<stateDir>/handoffs`, each its hops in run-id order; links are not followed. */
export async function readHandoffChains(stateDir: string): Promise<HandoffChain[]> {
  const root = join(stateDir, 'handoffs')
  // WHY: Dirent.isDirectory() returns false for symlinks, saving one lstat per chain dir while keeping no-follow safety.
  const dirNames = (await entries(root))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
  if (!dirNames.length) return []
  const cache = cacheForRoot(root)
  const activeSet = new Set(dirNames)
  for (const k of cache.keys()) if (!activeSet.has(k)) cache.delete(k)
  const now = Date.now()
  const perDir: (HandoffChain | undefined)[] = new Array(dirNames.length)
  let next = 0
  const worker = async () => {
    while (next < dirNames.length) {
      const idx = next++
      const name = dirNames[idx]!
      const dir = join(root, name)
      const dirSt = await stat(dir).catch(() => undefined)
      const sig = dirSt?.isDirectory() ? `${dirSt.mtimeMs}:${dirSt.ctimeMs}:${dirSt.ino}` : undefined
      const isOld = dirSt !== undefined && now - dirSt.mtimeMs > RECENT_CHAIN_WINDOW_MS
      if (sig && isOld) {
        const hit = cache.get(name)
        if (hit && hit.sig === sig) {
          perDir[idx] = hit.chain
          continue
        }
      }
      let listed: Dirent[]
      try {
        listed = await readdir(dir, { withFileTypes: true })
      } catch {
        continue
      }
      const runs = listed
        .filter((e) => e.isFile() && RUN_FILE.test(e.name))
        .map((e) => e.name)
        .sort()
      if (!runs.length) {
        if (sig && isOld) {
          if (cache.size >= CHAIN_DIR_CACHE_MAX && !cache.has(name)) {
            const oldest = cache.keys().next().value
            if (oldest !== undefined) cache.delete(oldest)
          }
          cache.set(name, { sig, chain: undefined })
        }
        continue
      }
      const hasChainFile = listed.some((e) => e.isFile() && e.name === 'chain.json')
      const [runResults, meta] = await Promise.all([
        Promise.all(runs.map((run) => hopSession(join(dir, run)))),
        hasChainFile
          ? readChainMeta(join(dir, 'chain.json'))
          : Promise.resolve({ ok: true, injectedByRun: new Map<string, string>() } as {
              ok: boolean
              title?: string
              firstRef?: string
              injectedByRun: Map<string, string>
            }),
      ])
      const complete = meta.ok && runResults.every((r) => r.ok)
      const hops: HandoffHop[] = []
      for (let i = 0; i < runs.length; i++) {
        const info = runResults[i]?.value
        if (!info) continue
        const runName = runs[i]!
        const runId = runName.slice('run-'.length, -'.json'.length)
        const injectedTitle = meta.injectedByRun.get(runId)
        const prev = hops[hops.length - 1]
        // A session that keeps its hop over two run files (a resumed wait) is one hop.
        if (info.sessionId !== prev?.sessionId) {
          hops.push({
            sessionId: info.sessionId,
            at: runTime(runName),
            ...(injectedTitle ? { injectedTitle } : {}),
            ...(info.transcriptPath ? { transcriptPath: info.transcriptPath } : {}),
            ...(i === 0 && meta.firstRef ? { accountRef: meta.firstRef } : {}),
          })
        } else if (prev && !prev.transcriptPath && info.transcriptPath) {
          prev.transcriptPath = info.transcriptPath
        }
      }
      const chain = hops.length
        ? Object.assign(hops, {
            dirName: name,
            ...(meta.title ? { title: meta.title } : {}),
          })
        : undefined
      perDir[idx] = chain
      // WHY: skip caching partial chain directories when any run file or chain.json hit a transient read failure.
      if (sig && isOld && complete) {
        if (cache.size >= CHAIN_DIR_CACHE_MAX && !cache.has(name)) {
          const oldest = cache.keys().next().value
          if (oldest !== undefined) cache.delete(oldest)
        }
        cache.set(name, { sig, chain })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, dirNames.length) }, worker))
  return perDir.filter((c): c is HandoffChain => c !== undefined)
}

/**
 * The hops on one side of `sessionId`, following every chain that holds it and, through them, the chains of those
 * hops (a session resumed and handed over again starts a new chain). Each session once, at its latest hop time.
 */
function reach(chains: readonly HandoffChain[], sessionId: string, side: 'before' | 'after'): HandoffHop[] {
  const found = new Map<string, number>()
  const todo = [sessionId]
  for (let id = todo.pop(); id !== undefined; id = todo.pop())
    for (const chain of chains) {
      const i = chain.map((h) => h.sessionId).lastIndexOf(id)
      if (i === -1) continue
      for (const hop of side === 'before' ? chain.slice(0, i) : chain.slice(i + 1)) {
        if (hop.sessionId === sessionId) continue
        const seen = found.get(hop.sessionId)
        if (seen === undefined) todo.push(hop.sessionId)
        if (seen === undefined || hop.at > seen) found.set(hop.sessionId, hop.at)
      }
    }
  return [...found].map(([id, at]) => ({ sessionId: id, at }))
}

/** The session ids the task passed through before `sessionId`, oldest first; undefined when no chain led to it. */
export function earlierHops(chains: readonly HandoffChain[], sessionId: string): string[] | undefined {
  const hops = reach(chains, sessionId, 'before').sort((a, b) => a.at - b.at)
  return hops.length ? hops.map((h) => h.sessionId) : undefined
}

/**
 * The latest canonical task title stored on any chain leading to `sessionId` (ADR-0121).
 * Walks backward through transitive chains so a resumed-and-handed-over session inherits the task title too.
 */
export function chainTitleFor(chains: readonly HandoffChain[], sessionId: string): string | undefined {
  const seen = new Map<string, number>([[sessionId, Number.POSITIVE_INFINITY]])
  const todo: { id: string; maxAt: number }[] = [{ id: sessionId, maxAt: Number.POSITIVE_INFINITY }]
  let best: { title: string; at: number } | undefined
  for (let cur = todo.pop(); cur !== undefined; cur = todo.pop()) {
    for (const chain of chains) {
      const i = chain.map((h) => h.sessionId).lastIndexOf(cur.id)
      // WHY: only chains where `cur.id` is a handed-over hop (i >= 1) and not later than cur.maxAt led to `sessionId`.
      if (i <= 0) continue
      const at = chain[i]?.at ?? 0
      if (at > 0 && at > cur.maxAt) continue
      const t = safeArgTitle(chain.title).title
      if (t && (!best || at >= best.at)) best = { title: t, at }
      const nextMax = at > 0 ? Math.min(cur.maxAt, at) : cur.maxAt
      for (const hop of chain.slice(0, i)) {
        const prevMax = seen.get(hop.sessionId)
        if (prevMax === undefined || nextMax > prevMax) {
          seen.set(hop.sessionId, nextMax)
          todo.push({ id: hop.sessionId, maxAt: nextMax })
        }
      }
    }
  }
  return best?.title
}

/** The initial `--name` title sideby injected for `sessionId`, when known (ADR-0121). */
export function injectedTitleFor(chains: readonly HandoffChain[], sessionId: string): string | undefined {
  let best: { title: string; at: number } | undefined
  for (const chain of chains) {
    for (const hop of chain) {
      if (hop.sessionId === sessionId && hop.injectedTitle && (!best || hop.at >= best.at))
        best = { title: hop.injectedTitle, at: hop.at }
    }
  }
  return best?.title
}

/**
 * Earliest ancestor hop on any monotonically valid chain path leading to `sessionId` (matching `chainTitleFor`),
 * used to fall back to hop 0's persistent Host title on pre-ADR-0121 chains without `chain.json.title` (ADR-0121).
 */
export function earliestAncestorHop(
  chains: readonly HandoffChain[],
  sessionId: string,
): HandoffHop | undefined {
  const seen = new Map<string, number>([[sessionId, Number.POSITIVE_INFINITY]])
  const todo: { id: string; maxAt: number }[] = [{ id: sessionId, maxAt: Number.POSITIVE_INFINITY }]
  const ancestors = new Map<string, HandoffHop>()
  for (let cur = todo.pop(); cur !== undefined; cur = todo.pop()) {
    for (const chain of chains) {
      const i = chain.map((h) => h.sessionId).lastIndexOf(cur.id)
      if (i <= 0) continue
      const at = chain[i]?.at ?? 0
      if (at > 0 && at > cur.maxAt) continue
      const nextMax = at > 0 ? Math.min(cur.maxAt, at) : cur.maxAt
      for (const hop of chain.slice(0, i)) {
        if (hop.sessionId !== sessionId) {
          const prev = ancestors.get(hop.sessionId)
          if (!prev || hop.at > prev.at) {
            const transcriptPath = hop.transcriptPath ?? prev?.transcriptPath
            const accountRef = hop.accountRef ?? prev?.accountRef
            ancestors.set(hop.sessionId, {
              sessionId: hop.sessionId,
              at: hop.at,
              ...(transcriptPath ? { transcriptPath } : {}),
              ...(accountRef ? { accountRef } : {}),
            })
          } else {
            if (!prev.transcriptPath && hop.transcriptPath) prev.transcriptPath = hop.transcriptPath
            if (!prev.accountRef && hop.accountRef) prev.accountRef = hop.accountRef
          }
        }
        const prevMax = seen.get(hop.sessionId)
        if (prevMax === undefined || nextMax > prevMax) {
          seen.set(hop.sessionId, nextMax)
          todo.push({ id: hop.sessionId, maxAt: nextMax })
        }
      }
    }
  }
  let earliest: HandoffHop | undefined
  for (const hop of ancestors.values()) {
    if (!earliest || hop.at < earliest.at) earliest = hop
  }
  return earliest
}

/**
 * The same Sessions, each with `handedOverFrom` where a Handoff chain led to it, and with its title/label/reference
 * showing the chain's canonical task title unless the user renamed this hop (ADR-0057, ADR-0121).
 */
export function withHandoffs<T extends { sessionId: string }>(
  chains: readonly HandoffChain[],
  sessions: readonly T[],
  fallbackTitles?: ReadonlyMap<string, string>,
): (T & { handedOverFrom?: string[] })[] {
  return sessions.map((s) => {
    const from = earlierHops(chains, s.sessionId)
    if (!from) return s
    const out: T & { handedOverFrom?: string[] } = { ...s, handedOverFrom: from }
    const maybe = out as {
      accountLabel?: unknown
      title?: unknown
      titleFrom?: unknown
      cwd?: unknown
      label?: unknown
      reference?: unknown
      transcript?: unknown
      guessed?: unknown
      resumeCommand?: unknown
    }
    if (typeof maybe.accountLabel === 'string' && typeof maybe.title === 'string') {
      const chainTitle =
        chainTitleFor(chains, s.sessionId) ?? safeArgTitle(fallbackTitles?.get(s.sessionId)).title
      const rawTitleFrom =
        maybe.titleFrom === 'user' || maybe.titleFrom === 'host' || maybe.titleFrom === 'fallback'
          ? (maybe.titleFrom as LiveTitleSource)
          : undefined
      const injected = injectedTitleFor(chains, s.sessionId)
      const isUnchangedInjected = Boolean(rawTitleFrom === 'user' && injected && maybe.title === injected)
      const effectiveFrom = isUnchangedInjected ? 'host' : rawTitleFrom
      const inherited = pickDisplayTitle({ title: maybe.title, titleFrom: effectiveFrom, chainTitle })
      if (isUnchangedInjected) delete maybe.titleFrom
      if (inherited && inherited !== maybe.title) {
        const cwd = typeof maybe.cwd === 'string' ? maybe.cwd : undefined
        maybe.title = inherited
        delete maybe.titleFrom
        maybe.label = sessionLabel(maybe.accountLabel, inherited, s.sessionId)
        if (typeof maybe.reference === 'string' && typeof maybe.resumeCommand === 'string') {
          maybe.reference = referenceText(
            {
              accountLabel: maybe.accountLabel,
              sessionId: s.sessionId,
              title: inherited,
              ...(cwd ? { cwd } : {}),
              ...(typeof maybe.transcript === 'string' ? { transcript: maybe.transcript } : {}),
              guessed: Boolean(maybe.guessed),
              resumeCommand: maybe.resumeCommand,
            },
            'en',
          )
        }
      }
    }
    return out
  })
}

/** The full session ids in any chain that `target` names: the id itself, or its first 8 or more characters. */
export function chainIdsMatching(chains: readonly HandoffChain[], target: string): string[] {
  const out = new Set<string>()
  for (const chain of chains)
    for (const { sessionId: id } of chain)
      if (id === target || (target.length >= 8 && id.startsWith(target))) out.add(id)
  return [...out]
}

/** The sessions the task passed to after `sessionId`, across every chain, the newest hop first. */
export function laterHops(chains: readonly HandoffChain[], sessionId: string): string[] {
  return reach(chains, sessionId, 'after')
    .sort((a, b) => b.at - a.at)
    .map((h) => h.sessionId)
}
