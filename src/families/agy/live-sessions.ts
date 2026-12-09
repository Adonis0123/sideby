// WHY: ADR-0088 Antigravity CLI Live Session reader. Strictly read-only (never deletes or modifies files during
// listing). Prefers `<state>/agy-live/<pid>.json` for `sideby run agy`, resolves plain `agy` and local Orca
// `agy acp` via bounded-concurrency `openFiles` + one batched read-only `conversation_summaries.db` query, guards
// ambiguity/collisions with `guessed: true`, and enriches Orca Chat via a short-timeout cached `orca agent list`.
import { access, readdir, readlink, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { AGY_ACCOUNT_REF_RE, AGY_LIVE_DIR, type AgyLiveRecord, isPlainAgyId } from '../../agy/statusline.ts'
import { lstatOrNull, ownedFolder, readRegularFile } from '../../core/fs-safe.ts'
import { shellQuote } from '../../core/leaf-util.ts'
import type { LiveSessionStatus } from '../../core/live-sessions.ts'
import {
  hostArgs,
  hostProcesses,
  isoOf,
  mapLimit,
  type ProcessInfo,
  type ProcessView,
  sameStart,
} from '../../core/live-sessions-procs.ts'
import {
  normalizeOrcaSessionId,
  ORCA_AGENT_LIST_TIMEOUT_MS,
  ORCA_AGENT_SESSION_VAR,
  ORCA_STRUCTURED_VAR,
  type OrcaAgentEntry,
  type OrcaAgentListRunner,
  orcaAgents,
} from '../../core/orca-chat.ts'
import { ORCA_HANDLE_VAR } from '../../panel/orca.ts'
import type { Account, Env } from '../../types.ts'
import type { LiveSessionReader, RawLiveSession } from '../live-sessions.ts'
import { titleFromText } from '../shared/history-text.ts'
import { type AgySummaryRow, readAgySummaries } from './history.ts'
import { AGY_APP_DATA_DIR_FLAGS, AGY_GEMINI_DIR_FLAGS } from './layout.ts'
import { AGY_NON_INTERACTIVE_SUBCOMMANDS, AGY_SKIP_VALUE_FLAGS, classifyAgyArgs } from './mod.ts'

export const AGY_LIVE_FRESH_MS = 120_000
const LIVE_FILE_MAX_BYTES = 16 * 1024
const OPEN_FILES_CONCURRENCY = 32
const MAX_CANDIDATES_PER_PROC = 64
const CONV_DB = /^conversations\/([A-Za-z0-9_-]{1,128})\.db$/
const BRAIN_ENTRY = /^brain\/([A-Za-z0-9_-]{1,128})(?:\/|$)/
export const ORCA_SHARED_PROVIDER_VAR = 'ORCA_SHARED_TOOL_PROCESS_PROVIDER'
const ORCA_SESSIONS_DIR = 'orca-sessions'
const ORCA_SESSION_FILE = /^([A-Za-z0-9_-]{1,128})\.json$/
const ORCA_ISOLATED_SESSIONS_DIR = 'agy-sessions'
const ORCA_ISOLATED_PARENT_DIR = 'orca'
const ORCA_ISOLATED_OWNER_LINKS = ['mcp', 'plugin_data', 'skills'] as const
const SIDEBY_ACCOUNT_VAR = 'SIDEBY_ACCOUNT'
const AGY_COMMAND_DIR_FLAG_RE =
  /(?:^|\s)(--?(?:gemini[_-]dir|app[_-]data[_-]dir))(?:=|\s+)(?!-)(\S.*?)(?=\s+-|$)/g
const ORCA_ISOLATED_OPEN_FILE =
  /^(.*[/\\]orca[/\\]agy-sessions[/\\][A-Za-z0-9_-]{1,128})[/\\](?:conversations[/\\][A-Za-z0-9_-]{1,128}\.db|conversation_summaries\.db)$/
const EMPTY_SUMMARIES = new Map<string, AgySummaryRow>()

/**
 * WHY: ADR-0117. Orca 1.4.292 runs one `agy acp` process per Account for all its Chats and publishes each running
 * Chat as `orca-sessions/<conversation id>.json` under the Main Account's folder. Only the file names are read
 * (the files hold Orca's tokens); a name counts for this Account when its `conversations/<id>.db` is here.
 */
export async function agySharedChatIds(
  account: Pick<Account, 'dir' | 'isMain'>,
  preNames?: readonly string[],
): Promise<string[]> {
  const mainDir = account.isMain ? account.dir : join(dirname(account.dir), 'antigravity-cli')
  const names = preNames ?? (await readdir(join(mainDir, ORCA_SESSIONS_DIR)).catch(() => [] as string[]))
  const candidates: string[] = []
  for (const name of names) {
    const id = ORCA_SESSION_FILE.exec(name)?.[1]
    if (id && isPlainAgyId(id)) candidates.push(id)
  }
  if (!candidates.length) return []
  // WHY: check conversation DB ownership concurrently instead of serially across all Orca shared session files.
  const checked = await mapLimit(candidates, 32, async (id) =>
    (await access(join(account.dir, 'conversations', `${id}.db`)).then(
      () => true,
      () => false,
    ))
      ? id
      : null,
  )
  return checked
    .filter((id): id is string => id !== null)
    .slice(0, MAX_CANDIDATES_PER_PROC)
    .sort()
}

/** WHY: deterministic expected transcript path for verified non-guessed agy sessions, even before creation (ADR-0088). */
export const agyTranscriptPath = (accountDir: string, conversationId: string): string =>
  join(accountDir, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl')

function mapAgyAgentState(state: string | undefined): LiveSessionStatus {
  if (state === 'reviewing') return 'needs-you'
  if (state === 'working' || state === 'tool_use') return 'busy'
  if (state === 'idle') return 'idle'
  return 'unknown'
}

function mapOrcaAgentState(state: string | undefined): LiveSessionStatus {
  if (state === 'working') return 'busy'
  if (state === 'done') return 'idle'
  if (state === 'waiting' || state === 'blocked') return 'needs-you'
  return 'unknown'
}

function readFlagValue(
  a: string,
  argv: readonly string[],
  i: number,
  names: readonly string[],
): { value: string; step: number } | undefined {
  for (const name of names) {
    if (a === name && i + 1 < argv.length) return { value: argv[i + 1]!, step: 1 }
    if (a.startsWith(`${name}=`)) return { value: a.slice(name.length + 1), step: 0 }
  }
  return undefined
}

function parseAgyDirArgs(args: readonly string[]): { geminiDir?: string; appDataDir?: string } {
  let geminiDir: string | undefined
  let appDataDir: string | undefined
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--') break
    const g = readFlagValue(a, args, i, AGY_GEMINI_DIR_FLAGS)
    if (g) {
      geminiDir = g.value
      i += g.step
      continue
    }
    const d = readFlagValue(a, args, i, AGY_APP_DATA_DIR_FLAGS)
    if (d) {
      appDataDir = d.value
      i += d.step
      continue
    }
    if (AGY_SKIP_VALUE_FLAGS.has(a)) i++
  }
  return {
    ...(geminiDir !== undefined ? { geminiDir } : {}),
    ...(appDataDir !== undefined ? { appDataDir } : {}),
  }
}

function resolveAgyDirPair(
  pair: { geminiDir?: string; appDataDir?: string },
  accountDir: string,
  home?: string,
): string {
  if (pair.appDataDir && isAbsolute(pair.appDataDir)) return resolve(pair.appDataDir)
  const baseGemini = pair.geminiDir
    ? isAbsolute(pair.geminiDir)
      ? pair.geminiDir
      : join(home || dirname(dirname(accountDir)), pair.geminiDir)
    : dirname(accountDir)
  return resolve(baseGemini, pair.appDataDir || 'antigravity-cli')
}

function isInsideAnyRoot(dir: string, roots: readonly string[]): boolean {
  const target = resolve(dir)
  for (const root of roots) {
    const rel = relative(resolve(root), target)
    if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return true
  }
  return false
}

function isOrcaIsolatedAgyDir(dir: string, allowedRoots?: readonly string[]): boolean {
  const resolved = resolve(dir)
  const parent = dirname(resolved)
  const grand = dirname(parent)
  if (
    basename(parent) !== ORCA_ISOLATED_SESSIONS_DIR ||
    basename(grand) !== ORCA_ISOLATED_PARENT_DIR ||
    !isPlainAgyId(basename(resolved))
  ) {
    return false
  }
  return !allowedRoots?.length || isInsideAnyRoot(resolved, allowedRoots)
}

function allowedIsolatedRoots(geminiBase: string, env?: Env): string[] {
  const raw = [
    dirname(geminiBase),
    env?.HOME,
    env?.USERPROFILE,
    env?.XDG_CONFIG_HOME,
    env?.XDG_DATA_HOME,
    env?.APPDATA,
    env?.LOCALAPPDATA,
  ].filter((v): v is string => typeof v === 'string' && v.length > 0 && isAbsolute(v))
  return [...new Set(raw.map((r) => resolve(r)))]
}

function parseAgyDirFromCommand(command: string): { geminiDir?: string; appDataDir?: string } {
  const end = command.indexOf(' -- ')
  const scan = end >= 0 ? command.slice(0, end) : command
  let geminiDir: string | undefined
  let appDataDir: string | undefined
  for (const m of scan.matchAll(AGY_COMMAND_DIR_FLAG_RE)) {
    const flag = m[1]!
    const value = m[2]!.trim()
    if (!value) continue
    if (flag.includes('gemini')) geminiDir = value
    else appDataDir = value
  }
  return {
    ...(geminiDir !== undefined ? { geminiDir } : {}),
    ...(appDataDir !== undefined ? { appDataDir } : {}),
  }
}

function extractOrcaIsolatedDirFromFiles(files: readonly string[]): string | undefined {
  let found: string | undefined
  for (const f of files) {
    const raw = ORCA_ISOLATED_OPEN_FILE.exec(f)?.[1]
    if (!raw) continue
    const dir = resolve(raw)
    if (!isOrcaIsolatedAgyDir(dir)) continue
    if (found === undefined) found = dir
    else if (found !== dir) return undefined
  }
  return found
}

// WHY: reject symlinked path segments under an Orca isolated session folder so read-receipt checks cannot be redirected outside the folder (ADR-0088).
async function safeIsolatedTranscriptPath(dataDir: string, sessionId: string): Promise<string | undefined> {
  let cur = resolve(dataDir)
  for (const part of ['brain', sessionId, '.system_generated', 'logs', 'transcript.jsonl']) {
    cur = join(cur, part)
    const st = await lstatOrNull(cur)
    if (st?.isSymbolicLink()) return undefined
  }
  return cur
}

/**
 * WHY: ADR-0090 attribute each running `agy` process strictly to its target `--app_data_dir` / `--gemini_dir`
 * Account (defaulting to Main when absent) so concurrent `agy` Accounts never cross-list each other's PIDs.
 */
export function procMatchesAgyAccount(
  args: readonly string[],
  account: Pick<Account, 'dir' | 'isMain'>,
  home?: string,
): boolean {
  const pair = parseAgyDirArgs(args)
  if (!pair.geminiDir && !pair.appDataDir) return account.isMain
  const accountDir = resolve(account.dir)
  return resolveAgyDirPair(pair, accountDir, home) === accountDir
}

function isInteractiveOrAcp(argv: readonly string[]): { keep: boolean; isAcp: boolean } {
  const info = classifyAgyArgs(argv)
  if (info.headless || info.helpOrVersion) return { keep: false, isAcp: false }
  if (info.subcommand === 'acp') return { keep: true, isAcp: true }
  if (info.subcommand && AGY_NON_INTERACTIVE_SUBCOMMANDS.has(info.subcommand))
    return { keep: false, isAcp: false }
  return { keep: true, isAcp: false }
}

async function readLiveRecord(liveDir: string, proc: ProcessInfo): Promise<AgyLiveRecord | null> {
  const file = join(liveDir, `${proc.pid}.json`)
  const res = await readRegularFile(file, {
    maxBytes: LIVE_FILE_MAX_BYTES,
    checkOwner: true,
    privateMode: true,
    encoding: 'utf8',
  })
  if (!res.ok) return null
  try {
    const parsed = JSON.parse(res.data) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    if (parsed.version !== 1) return null
    if (parsed.pid !== proc.pid) return null
    if (typeof parsed.procStart !== 'number' || !sameStart(proc, parsed.procStart)) return null
    if (!isPlainAgyId(parsed.conversationId)) return null
    if (typeof parsed.updatedAt !== 'string' || Number.isNaN(Date.parse(parsed.updatedAt))) return null
    return {
      version: 1,
      pid: proc.pid,
      procStart: parsed.procStart,
      conversationId: parsed.conversationId,
      ...(typeof parsed.account === 'string' && AGY_ACCOUNT_REF_RE.test(parsed.account)
        ? { account: parsed.account }
        : {}),
      ...(typeof parsed.title === 'string' && parsed.title ? { title: parsed.title } : {}),
      ...(typeof parsed.agentState === 'string' && parsed.agentState
        ? { agentState: parsed.agentState }
        : {}),
      ...(typeof parsed.cwd === 'string' && isAbsolute(parsed.cwd) ? { cwd: parsed.cwd } : {}),
      updatedAt: parsed.updatedAt,
    }
  } catch {
    return null
  }
}

// WHY: active SQLite `conversations/<id>.db` handles identify the running conversation much more reliably than
// `brain/<id>` directory/file references (which stay open for older sessions whose artifacts were read, ADR-0088).
export function extractAgyCandidates(
  accountDir: string,
  files: readonly string[],
): { dbIds: string[]; brainIds: string[] } {
  const dbIds = new Set<string>()
  const brainIds = new Set<string>()
  const base = resolve(accountDir)
  for (const f of files) {
    const rel = relative(base, resolve(f)).replaceAll('\\', '/')
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue
    const dbId = CONV_DB.exec(rel)?.[1]
    if (dbId && isPlainAgyId(dbId)) {
      if (dbIds.size < MAX_CANDIDATES_PER_PROC) dbIds.add(dbId)
      if (dbIds.size >= MAX_CANDIDATES_PER_PROC && brainIds.size >= MAX_CANDIDATES_PER_PROC) break
      continue
    }
    const brainId = BRAIN_ENTRY.exec(rel)?.[1]
    if (brainId && isPlainAgyId(brainId)) {
      if (brainIds.size < MAX_CANDIDATES_PER_PROC) brainIds.add(brainId)
      if (dbIds.size >= MAX_CANDIDATES_PER_PROC && brainIds.size >= MAX_CANDIDATES_PER_PROC) break
    }
  }
  return { dbIds: [...dbIds], brainIds: [...brainIds] }
}

export function extractAgyCandidateIds(accountDir: string, files: readonly string[]): string[] {
  const { dbIds, brainIds } = extractAgyCandidates(accountDir, files)
  return [...new Set([...dbIds, ...brainIds])]
}

interface DiscoveredProc {
  proc: ProcessInfo
  isAcp: boolean
  dataDir: string
  isolated: boolean
  live?: AgyLiveRecord
  startedFrom?: 'orca'
  rawOrcaSessionId?: string
  sharedIds?: string[]
  dbCandidates: string[]
  brainCandidates: string[]
}

const ORCA_DEADLINE_MARGIN_MS = 400
const ORCA_MIN_BUDGET_MS = 50

function orcaEnrichBudgetMs(deadlineAtMs: number | undefined): number {
  if (deadlineAtMs === undefined) return ORCA_AGENT_LIST_TIMEOUT_MS
  const remaining = deadlineAtMs - Date.now()
  if (remaining <= ORCA_MIN_BUDGET_MS) return 0
  const margin = Math.min(ORCA_DEADLINE_MARGIN_MS, Math.floor(remaining / 2))
  return Math.min(ORCA_AGENT_LIST_TIMEOUT_MS, Math.max(ORCA_MIN_BUDGET_MS, remaining - margin))
}

async function readOrcaAgentsBounded(
  env: Env,
  opts: { run?: OrcaAgentListRunner; now: () => number },
  budgetMs: number,
): Promise<Map<string, OrcaAgentEntry> | null> {
  if (budgetMs <= 0) return null
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), budgetMs)
    timer.unref()
  })
  try {
    return await Promise.race([orcaAgents(env, { ...opts, timeoutMs: budgetMs }).catch(() => null), timeout])
  } finally {
    clearTimeout(timer)
  }
}

interface AgyScanCache {
  liveDirByState: Map<string, Promise<{ dir: string; pids: Set<number> } | null>>
  liveRecords: Map<string, Promise<AgyLiveRecord | null>>
  sharedNames: Map<string, Promise<string[]>>
  isolatedDirs: Map<string, Promise<string | null>>
  verifiedIsolatedDirs: Map<string, Promise<string | null>>
  isolatedOwners: Map<string, Promise<string | null>>
  realDirs: Map<string, Promise<string>>
}

const scanCacheByView = new WeakMap<ProcessView, AgyScanCache>()

function getScanCache(procs: ProcessView): AgyScanCache {
  let cache = scanCacheByView.get(procs)
  if (!cache) {
    cache = {
      liveDirByState: new Map(),
      liveRecords: new Map(),
      sharedNames: new Map(),
      isolatedDirs: new Map(),
      verifiedIsolatedDirs: new Map(),
      isolatedOwners: new Map(),
      realDirs: new Map(),
    }
    scanCacheByView.set(procs, cache)
  }
  return cache
}

function cachedRealDir(cache: AgyScanCache, dir: string): Promise<string> {
  const resolved = resolve(dir)
  let p = cache.realDirs.get(resolved)
  if (!p) {
    p = realpath(resolved).catch(() => resolved)
    cache.realDirs.set(resolved, p)
  }
  return p
}

async function sameDir(cache: AgyScanCache, a: string, b: string): Promise<boolean> {
  const ra = resolve(a)
  const rb = resolve(b)
  if (ra === rb) return true
  // WHY: keep basename identical when canonicalizing `/var` vs `/private/var` so a symlinked account folder cannot match two Accounts (ADR-0090).
  if (basename(ra) !== basename(rb)) return false
  const [pa, pb] = await Promise.all([cachedRealDir(cache, ra), cachedRealDir(cache, rb)])
  return pa === pb
}

function verifyIsolatedDir(
  cache: AgyScanCache,
  candidate: string,
  roots: readonly string[],
): Promise<string | null> {
  const resolved = resolve(candidate)
  const key = `${resolved}\0${roots.join('\0')}`
  let p = cache.verifiedIsolatedDirs.get(key)
  if (!p) {
    p = (async () => {
      if (!isOrcaIsolatedAgyDir(resolved, roots)) return null
      const parent = dirname(resolved)
      const grand = dirname(parent)
      const [stDir, stParent, stGrand] = await Promise.all([
        lstatOrNull(resolved),
        lstatOrNull(parent),
        lstatOrNull(grand),
      ])
      if (
        !stDir?.isDirectory() ||
        stDir.isSymbolicLink() ||
        !stParent?.isDirectory() ||
        stParent.isSymbolicLink() ||
        !stGrand?.isDirectory() ||
        stGrand.isSymbolicLink()
      ) {
        return null
      }
      const [realDir, ...realRoots] = await Promise.all([
        cachedRealDir(cache, resolved),
        ...roots.map((r) => cachedRealDir(cache, r)),
      ])
      return isOrcaIsolatedAgyDir(realDir, realRoots) ? resolved : null
    })()
    cache.verifiedIsolatedDirs.set(key, p)
  }
  return p
}

function cachedIsolatedOwnerDir(cache: AgyScanCache, isolatedDir: string): Promise<string | null> {
  const key = resolve(isolatedDir)
  let p = cache.isolatedOwners.get(key)
  if (!p) {
    p = (async () => {
      for (const name of ORCA_ISOLATED_OWNER_LINKS) {
        const link = await readlink(join(key, name)).catch(() => null)
        if (!link) continue
        // WHY: read only one symlink hop before taking dirname so an extra Account's shared `skills` symlink
        // into Main never collapses attribution back to agy:main (ADR-0090).
        return dirname(resolve(key, link))
      }
      return null
    })()
    cache.isolatedOwners.set(key, p)
  }
  return p
}

function cachedIsolatedDir(
  cache: AgyScanCache,
  proc: ProcessInfo,
  exact: readonly string[] | undefined,
  geminiBase: string,
  env: Env | undefined,
  procs: ProcessView,
): Promise<string | null> {
  const key = `${proc.pid}\0${geminiBase}`
  let p = cache.isolatedDirs.get(key)
  if (!p) {
    p = (async () => {
      const roots = allowedIsolatedRoots(geminiBase, env)
      if (exact) {
        const pair = parseAgyDirArgs(exact)
        if (pair.geminiDir || pair.appDataDir) {
          const dir = resolveAgyDirPair(pair, join(geminiBase, 'antigravity-cli'), env?.HOME)
          return verifyIsolatedDir(cache, dir, roots)
        }
        const fromFiles = extractOrcaIsolatedDirFromFiles(await procs.openFiles(proc.pid))
        return fromFiles ? verifyIsolatedDir(cache, fromFiles, roots) : null
      }
      // WHY: on macOS ps fallback, prefer unsplit/untruncated `lsof` openFiles before parsing flattened `ps` flags
      // so mid-hash truncation or spaces in paths never skip or misread the isolated directory (ADR-0088).
      const fromFiles = extractOrcaIsolatedDirFromFiles(await procs.openFiles(proc.pid))
      if (fromFiles) {
        const verified = await verifyIsolatedDir(cache, fromFiles, roots)
        if (verified) return verified
      }
      const pair = parseAgyDirFromCommand(proc.command)
      if (pair.geminiDir || pair.appDataDir) {
        const dir = resolveAgyDirPair(pair, join(geminiBase, 'antigravity-cli'), env?.HOME)
        return verifyIsolatedDir(cache, dir, roots)
      }
      return null
    })()
    cache.isolatedDirs.set(key, p)
  }
  return p
}

async function isolatedMatchesAccount(
  proc: ProcessInfo,
  isolatedDir: string,
  account: Pick<Account, 'ref' | 'dir' | 'isMain'>,
  procs: ProcessView,
  scanCache: AgyScanCache,
): Promise<boolean> {
  const envAccount = await procs.envVar(proc.pid, SIDEBY_ACCOUNT_VAR).catch(() => undefined)
  if (envAccount && AGY_ACCOUNT_REF_RE.test(envAccount)) {
    return envAccount === account.ref
  }
  const ownerDir = await cachedIsolatedOwnerDir(scanCache, isolatedDir)
  if (ownerDir) {
    return sameDir(scanCache, ownerDir, account.dir)
  }
  return account.isMain
}

/** WHY: deduplicates `ownedFolder` + `readdir` of `<state>/agy-live` once per listing across all `agy` accounts. */
function cachedLiveDir(
  cache: AgyScanCache,
  stateDir: string,
): Promise<{ dir: string; pids: Set<number> } | null> {
  let p = cache.liveDirByState.get(stateDir)
  if (!p) {
    p = (async () => {
      const dir = await ownedFolder(stateDir, [AGY_LIVE_DIR], { create: false }).catch(() => null)
      if (!dir) return null
      const names = await readdir(dir).catch(() => [] as string[])
      const pids = new Set<number>()
      for (const n of names) {
        if (!n.endsWith('.json')) continue
        const pid = Number(n.slice(0, -5))
        if (Number.isInteger(pid) && pid > 0) pids.add(pid)
      }
      return { dir, pids }
    })()
    cache.liveDirByState.set(stateDir, p)
  }
  return p
}

function cachedLiveRecord(
  cache: AgyScanCache,
  liveDir: string,
  proc: ProcessInfo,
): Promise<AgyLiveRecord | null> {
  const key = `${liveDir}\0${proc.pid}`
  let p = cache.liveRecords.get(key)
  if (!p) {
    p = readLiveRecord(liveDir, proc)
    cache.liveRecords.set(key, p)
  }
  return p
}

function cachedSharedNames(cache: AgyScanCache, mainDir: string): Promise<string[]> {
  let p = cache.sharedNames.get(mainDir)
  if (!p) {
    p = readdir(join(mainDir, ORCA_SESSIONS_DIR)).catch(() => [] as string[])
    cache.sharedNames.set(mainDir, p)
  }
  return p
}

export const agyLiveSessions: LiveSessionReader = {
  family: 'agy',
  async read(account, procs, problems, ctx) {
    const candidates = await hostProcesses(procs, 'agy')
    if (!candidates.length) return []
    const stateDir = ctx?.stateDir
    const nowMs = (ctx?.now ?? new Date()).getTime()
    const scanCache = getScanCache(procs)
    const liveInfo = stateDir ? await cachedLiveDir(scanCache, stateDir) : null

    const geminiBase = dirname(resolve(account.dir))
    const checked = await Promise.all(
      candidates.map(async (p) => {
        const exact = await procs.argv(p.pid)
        const args = exact ?? hostArgs(p.command)
        const { keep, isAcp } = isInteractiveOrAcp(args)
        if (!keep) return null
        const rawLive = liveInfo?.pids.has(p.pid)
          ? ((await cachedLiveRecord(scanCache, liveInfo.dir, p)) ?? undefined)
          : undefined
        if (rawLive?.account && rawLive.account !== account.ref) return null

        // WHY: detect Orca 1.4.299 isolated `orca/agy-sessions/<id>` processes before normal fallback matching
        // so truncated `ps` lines that still open a main `brain/` file never attribute one PID to two Accounts (ADR-0088, ADR-0090).
        if (isAcp) {
          const structured = await procs.envVar(p.pid, ORCA_STRUCTURED_VAR).catch(() => undefined)
          if (structured === '1') {
            const isolatedDir = await cachedIsolatedDir(scanCache, p, exact, geminiBase, ctx?.env, procs)
            if (isolatedDir) {
              if (!(await isolatedMatchesAccount(p, isolatedDir, account, procs, scanCache))) return null
              return {
                proc: p,
                isAcp,
                dataDir: isolatedDir,
                isolated: true,
                ...(rawLive ? { preLive: rawLive } : {}),
              }
            }
          }
        }

        // WHY: on ps fallback (`exact` undefined), verified live-record account beats space-split prompt text (ADR-0090).
        let normalMatch: boolean
        if (exact) normalMatch = procMatchesAgyAccount(exact, account, ctx?.env?.HOME)
        else if (rawLive?.account) normalMatch = rawLive.account === account.ref
        else normalMatch = procMatchesAgyAccount(args, account, ctx?.env?.HOME)
        if (!normalMatch) return null
        return {
          proc: p,
          isAcp,
          dataDir: account.dir,
          isolated: false,
          ...(rawLive ? { preLive: rawLive } : {}),
        }
      }),
    )
    const agyProcs = checked.filter(
      (
        x,
      ): x is {
        proc: ProcessInfo
        isAcp: boolean
        dataDir: string
        isolated: boolean
        preLive?: AgyLiveRecord
      } => x !== null,
    )
    if (!agyProcs.length) return []

    const mainDir = account.isMain ? account.dir : join(dirname(account.dir), 'antigravity-cli')
    const discovered: DiscoveredProc[] = await mapLimit(
      agyProcs,
      OPEN_FILES_CONCURRENCY,
      async ({ proc, isAcp, dataDir, isolated, preLive }) => {
        const live = preLive && (!preLive.account || preLive.account === account.ref) ? preLive : undefined
        const [structured, agentEnv, termHandle, sharedProvider] = await Promise.all([
          procs.envVar(proc.pid, ORCA_STRUCTURED_VAR).catch(() => undefined),
          procs.envVar(proc.pid, ORCA_AGENT_SESSION_VAR).catch(() => undefined),
          procs.envVar(proc.pid, ORCA_HANDLE_VAR).catch(() => undefined),
          procs.envVar(proc.pid, ORCA_SHARED_PROVIDER_VAR).catch(() => undefined),
        ])
        if (isAcp && structured === '1' && sharedProvider === 'antigravity') {
          const sharedIds = await agySharedChatIds(account, await cachedSharedNames(scanCache, mainDir))
          if (sharedIds.length)
            return {
              proc,
              isAcp,
              dataDir: account.dir,
              isolated: false,
              startedFrom: 'orca' as const,
              sharedIds,
              dbCandidates: sharedIds,
              brainCandidates: [],
            }
        }
        const rawOrcaSessionId = isAcp && structured === '1' ? normalizeOrcaSessionId(agentEnv) : undefined
        const startedFrom: 'orca' | undefined =
          rawOrcaSessionId || (structured !== '1' && Boolean(termHandle)) ? 'orca' : undefined
        const { dbIds, brainIds } = live
          ? { dbIds: [live.conversationId], brainIds: [] }
          : extractAgyCandidates(dataDir, await procs.openFiles(proc.pid))
        return {
          proc,
          isAcp,
          dataDir,
          isolated,
          ...(live ? { live } : {}),
          ...(startedFrom ? { startedFrom } : {}),
          ...(rawOrcaSessionId ? { rawOrcaSessionId } : {}),
          dbCandidates: dbIds,
          brainCandidates: brainIds,
        }
      },
    )

    const idsByDir = new Map<string, Set<string>>()
    for (const d of discovered) {
      if (!d.dbCandidates.length && !d.brainCandidates.length) continue
      let bucket = idsByDir.get(d.dataDir)
      if (!bucket) {
        bucket = new Set()
        idsByDir.set(d.dataDir, bucket)
      }
      for (const id of d.dbCandidates) bucket.add(id)
      for (const id of d.brainCandidates) bucket.add(id)
    }
    const needOrca = discovered.some((d) => Boolean(d.rawOrcaSessionId))
    const orcaBudgetMs = needOrca ? orcaEnrichBudgetMs(ctx?.deadlineAtMs) : 0
    const [summariesByDir, confirmedAgents] = await Promise.all([
      (async () => {
        const byDir = new Map<string, Map<string, AgySummaryRow>>()
        await mapLimit([...idsByDir.entries()], OPEN_FILES_CONCURRENCY, async ([dir, ids]) => {
          const rows = await readAgySummaries(dir, [...ids]).catch((err) => {
            problems.push(
              `${account.ref}: could not read conversation_summaries.db (${(err as NodeJS.ErrnoException).code ?? (err as Error).message})`,
            )
            return new Map<string, AgySummaryRow>()
          })
          byDir.set(dir, rows)
        })
        return byDir
      })(),
      needOrca
        ? readOrcaAgentsBounded(
            ctx?.env ?? process.env,
            {
              ...(ctx?.orcaAgents ? { run: ctx.orcaAgents } : {}),
              now: () => nowMs,
            },
            orcaBudgetMs,
          )
        : Promise.resolve(null),
    ])

    const resolved: {
      sessionId: string
      dataDir: string
      isolated: boolean
      title?: string
      status: LiveSessionStatus
      cwd?: string
      pid: number
      startedAt?: string
      updatedAt?: string
      guessed: boolean
      startedFrom?: string
      orcaSessionId?: string
    }[] = []

    // WHY: Orca can leave an older shared `agy acp` beside a new one for the same Account; both read the same
    // orca-sessions names, so each Chat is listed once, under the newest process (ADR-0117).
    const sharedListed = new Set<string>()
    const ordered = [
      ...discovered.filter((d) => d.sharedIds).sort((a, b) => (b.proc.startMs ?? 0) - (a.proc.startMs ?? 0)),
      ...discovered.filter((d) => !d.sharedIds),
    ]
    for (const d of ordered) {
      const summaries = summariesByDir.get(d.dataDir) ?? EMPTY_SUMMARIES
      if (d.sharedIds) {
        const startedAt = isoOf(d.proc.startMs)
        for (const id of d.sharedIds) {
          if (sharedListed.has(id)) continue
          sharedListed.add(id)
          const row = summaries.get(id)
          const title = row?.title || (row?.cwd ? basename(row.cwd) : undefined)
          resolved.push({
            sessionId: id,
            dataDir: d.dataDir,
            isolated: false,
            ...(title ? { title } : {}),
            status: 'unknown',
            ...(row?.cwd ? { cwd: row.cwd } : {}),
            pid: d.proc.pid,
            ...(startedAt ? { startedAt } : {}),
            ...(row?.updatedAt ? { updatedAt: row.updatedAt } : {}),
            guessed: false,
            startedFrom: 'orca',
          })
        }
        continue
      }
      let sessionId: string | undefined
      let guessed = false
      let dbRow: AgySummaryRow | undefined

      if (d.live) {
        sessionId = d.live.conversationId
        dbRow = summaries.get(sessionId)
      } else {
        const topDbRows = d.dbCandidates
          .map((id) => summaries.get(id))
          .filter((r): r is AgySummaryRow => Boolean(r))
        const topRows = topDbRows.length
          ? topDbRows
          : d.brainCandidates.map((id) => summaries.get(id)).filter((r): r is AgySummaryRow => Boolean(r))
        if (!topRows.length) continue
        if (topRows.length === 1) {
          dbRow = topRows[0]!
          sessionId = dbRow.conversationId
        } else {
          // WHY: multiple open top-level conversation handles without a stronger identity signal must be marked guessed (ADR-0088).
          topRows.sort(
            (a, b) =>
              (Date.parse(b.updatedAt ?? '') || 0) - (Date.parse(a.updatedAt ?? '') || 0) ||
              a.conversationId.localeCompare(b.conversationId),
          )
          dbRow = topRows[0]!
          sessionId = dbRow.conversationId
          guessed = true
        }
      }

      let status: LiveSessionStatus = 'unknown'
      if (d.live) {
        const ageMs = nowMs - Date.parse(d.live.updatedAt)
        status = ageMs <= AGY_LIVE_FRESH_MS ? mapAgyAgentState(d.live.agentState) : 'unknown'
      }

      const orcaEntry = d.rawOrcaSessionId ? confirmedAgents?.get(d.rawOrcaSessionId) : undefined
      if (status === 'unknown' && orcaEntry?.state) {
        status = mapOrcaAgentState(orcaEntry.state)
      }

      const cwd = d.live?.cwd ?? dbRow?.cwd
      // WHY: prefer Orca's own displayed Chat title when matched so Live Sessions match Orca's sidebar 1-to-1 (ADR-0088).
      const orcaTitle = orcaEntry?.title ? titleFromText(orcaEntry.title) : ''
      const title = d.live?.title || orcaTitle || dbRow?.title || (cwd ? basename(cwd) : undefined)
      const startedAt = isoOf(d.proc.startMs)
      const updatedAt = d.live?.updatedAt ?? dbRow?.updatedAt

      resolved.push({
        sessionId,
        dataDir: d.dataDir,
        isolated: d.isolated,
        ...(title ? { title } : {}),
        status,
        ...(cwd ? { cwd } : {}),
        pid: d.proc.pid,
        ...(startedAt ? { startedAt } : {}),
        ...(updatedAt ? { updatedAt } : {}),
        guessed,
        ...(d.startedFrom ? { startedFrom: d.startedFrom } : {}),
        ...(orcaEntry ? { orcaSessionId: orcaEntry.orcaSessionId } : {}),
      })
    }

    // WHY: collision guard — if two running processes resolve to the same conversation_id, mark all affected rows
    // guessed so neither claims an exact match (ADR-0088).
    const counts = new Map<string, number>()
    for (const r of resolved) counts.set(r.sessionId, (counts.get(r.sessionId) ?? 0) + 1)

    return Promise.all(
      resolved.map(async (r): Promise<RawLiveSession> => {
        const guessed = r.guessed || (counts.get(r.sessionId) ?? 0) > 1
        let transcript: string | undefined
        if (!guessed) {
          transcript = r.isolated
            ? await safeIsolatedTranscriptPath(r.dataDir, r.sessionId)
            : agyTranscriptPath(r.dataDir, r.sessionId)
        }
        let isolatedResume: string | undefined
        if (r.isolated) {
          // WHY: ADR-0120 records that Antigravity refuses an absolute `--app-data-dir`; pair `--gemini-dir` with a relative path.
          const relToGemini = relative(geminiBase, r.dataDir)
          const baseDir = !isAbsolute(relToGemini) ? geminiBase : dirname(r.dataDir)
          const relAppData = !isAbsolute(relToGemini) ? relToGemini : basename(r.dataDir)
          isolatedResume = `agy --gemini-dir ${shellQuote(baseDir)} --app-data-dir ${shellQuote(relAppData)} --conversation ${r.sessionId}`
        }
        return {
          sessionId: r.sessionId,
          ...(r.title ? { title: r.title } : {}),
          status: r.status,
          ...(r.cwd ? { cwd: r.cwd } : {}),
          pid: r.pid,
          ...(r.startedAt ? { startedAt: r.startedAt } : {}),
          ...(r.updatedAt ? { updatedAt: r.updatedAt } : {}),
          guessed,
          ...(transcript ? { transcript } : {}),
          ...(r.startedFrom ? { startedFrom: r.startedFrom } : {}),
          ...(r.orcaSessionId ? { orcaSessionId: r.orcaSessionId } : {}),
          ...(isolatedResume ? { resumeCommand: isolatedResume } : {}),
        }
      }),
    )
  },
}
