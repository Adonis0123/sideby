// WHY: ADR-0091 & ADR-0096 Orca Chat sticky account bindings. Sharded v2 storage under `<stateDir>/orca-chat/accounts-v2/`
// avoids legacy 256 KB truncation on rollbacks while pinning `ORCA_AGENT_SESSION_ID` to its originating `agy` account.
import { createHash } from 'node:crypto'
import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isAgyAcpLaunch } from '../families/agy/mod.ts'
import type { Account, Env } from '../types.ts'
import type { DisabledConfig } from './config.ts'
import { isAccountDisabled } from './disabled.ts'
import { lstatOrNull, ownedFolder, readRegularFile, writeFileAtomic } from './fs-safe.ts'
import { mapLimit } from './live-sessions-procs.ts'
import { takeFileLock } from './lock.ts'
import { normalizeOrcaSessionId, ORCA_AGENT_SESSION_VAR, ORCA_STRUCTURED_VAR } from './orca-chat.ts'

const DIR = 'orca-chat'
const LEGACY_FILE = 'accounts.json'
const LEGACY_LOCK_FILE = 'accounts.lock'
const V2_DIR = 'accounts-v2'
const META_FILE = 'meta.json'
const BY_ID_DIR = 'by-id'
const LOCKS_DIR = 'locks'
const MAX_BINDINGS = 500
const MAX_LEGACY_BYTES = 256 * 1024
const MAX_SHARD_BYTES = 8 * 1024
const LOCK = { staleMs: 10_000, beatMs: 2_000, maxMs: 30_000 }
const WAIT_MS = 3_000
const ACCOUNT_REF = /^[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9-]*$/

// WHY: strictly in-flight deduplication coalesces concurrent batch lookups (up to 100 chat ids in Promise.all)
// without retaining cross-call state, so sequential permission/symlink mutations always see fresh disk checks.
function singleFlight<T>(map: Map<string, Promise<T>>, key: string, fn: () => Promise<T>): Promise<T> {
  const active = map.get(key)
  if (active) return active
  const p = fn()
  map.set(key, p)
  const clear = () => {
    if (map.get(key) === p) map.delete(key)
  }
  p.then(clear, clear)
  return p
}

const rootDirInFlight = new Map<string, Promise<string | null>>()
const v2DirInFlight = new Map<string, Promise<string | null>>()
const byIdDirInFlight = new Map<string, Promise<string | null>>()
const bucketDirInFlight = new Map<string, Promise<string | null>>()
const metaInFlight = new Map<string, Promise<OrcaStoreMeta | null>>()
const legacyInFlight = new Map<string, Promise<Record<string, OrcaChatBinding>>>()
const genInFlight = new Map<string, Promise<string | undefined>>()

export interface OrcaChatBinding {
  account: string
  family: string
  updatedAt: string
}

export type OrcaBindingOrigin = 'shim' | 'legacy' | 'pre-existing' | 'live'

export interface OrcaChatBindingV2 {
  version: 2
  id: string
  account: string
  family: string
  createdAt: string
  updatedAt: string
  origin?: OrcaBindingOrigin
  accountGen?: string
}

export interface OrcaStoreMeta {
  version: 2
  importedLegacy?: boolean
  setupAt?: string
  snapshotComplete?: boolean
}

export type OrcaBindingLookup =
  | { state: 'bound'; account: Account; binding: OrcaChatBindingV2; preExisting: boolean }
  | { state: 'bound-disabled'; accountRef: string; account: Account; binding: OrcaChatBindingV2 }
  | {
      state: 'bound-missing'
      accountRef: string
      reason: 'removed' | 'recreated'
      binding: OrcaChatBindingV2
    }
  | { state: 'unreadable'; reason: string }
  | { state: 'unbound' }

interface LegacyBindingStore {
  version: 1
  bindings: Record<string, OrcaChatBinding>
}

/**
 * WHY: only Orca's own structured `agy acp` launch binds an account; non-`acp` commands run from shells inside an
 * Orca Chat inherit `ORCA_AGENT_SESSION_ID` and must never read or overwrite the Chat's binding (ADR-0091).
 */
export function orcaChatSessionId(env: Env, familyId: string, args: readonly string[]): string | null {
  if (familyId !== 'agy') return null
  if (env[ORCA_STRUCTURED_VAR] !== '1') return null
  const id = normalizeOrcaSessionId(env[ORCA_AGENT_SESSION_VAR])
  if (!id) return null
  return isAgyAcpLaunch(args) ? id : null
}

/** WHY: detects removed-and-recreated same-named account directories via dev:ino:birthtimeNs generation hints (ADR-0096). */
export async function accountGeneration(dir: string): Promise<string | undefined> {
  try {
    const st = await stat(dir, { bigint: true })
    if (!st.isDirectory()) return undefined
    return st.birthtimeNs > 0n ? `${st.dev}:${st.ino}:${st.birthtimeNs}` : `${st.dev}:${st.ino}`
  } catch {
    return undefined
  }
}

export function sameAccountGeneration(stored: string, current: string): boolean {
  if (stored === current) return true
  const s = stored.split(':')
  const c = current.split(':')
  if (s.length === 2 && current.startsWith(`${stored}:`)) return true
  if (c.length === 2 && stored.startsWith(`${current}:`)) return true
  // WHY: macOS APFS reassigns `st_dev` across reboots while keeping `ino` and nanosecond `birthtimeNs` identical.
  if (s.length === 3 && c.length === 3 && s[1] && s[2] && s[2] !== '0' && s[1] === c[1] && s[2] === c[2]) {
    return true
  }
  return false
}

function hashChatId(id: string): string {
  return createHash('sha256').update(id).digest('hex')
}

function parseLegacyStore(raw: string): Record<string, OrcaChatBinding> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {}
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  const top = parsed as { version?: unknown; bindings?: unknown }
  if (top.version !== 1 || !top.bindings || typeof top.bindings !== 'object' || Array.isArray(top.bindings))
    return {}
  const out: Record<string, OrcaChatBinding> = {}
  for (const [k, v] of Object.entries(top.bindings as Record<string, unknown>)) {
    const id = normalizeOrcaSessionId(k)
    if (!id || !v || typeof v !== 'object' || Array.isArray(v)) continue
    const e = v as { account?: unknown; family?: unknown; updatedAt?: unknown }
    if (
      typeof e.account !== 'string' ||
      !ACCOUNT_REF.test(e.account) ||
      typeof e.family !== 'string' ||
      typeof e.updatedAt !== 'string' ||
      Number.isNaN(Date.parse(e.updatedAt))
    )
      continue
    out[id] = { account: e.account, family: e.family, updatedAt: e.updatedAt }
  }
  return out
}

async function readLegacyStoreFile(file: string): Promise<Record<string, OrcaChatBinding>> {
  const res = await readRegularFile(file, {
    maxBytes: MAX_LEGACY_BYTES,
    checkOwner: true,
    privateMode: true,
    encoding: 'utf8',
  })
  return res.ok ? parseLegacyStore(res.data) : {}
}

const VALID_ORIGINS = new Set<OrcaBindingOrigin>(['shim', 'legacy', 'pre-existing', 'live'])

function parseShard(raw: string, expectedId: string): OrcaChatBindingV2 | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const o = parsed as Record<string, unknown>
  const id = normalizeOrcaSessionId(typeof o.id === 'string' ? o.id : undefined)
  if (o.version !== 2 || id !== expectedId) return null
  if (typeof o.account !== 'string' || !ACCOUNT_REF.test(o.account)) return null
  if (typeof o.family !== 'string' || !o.family) return null
  if (typeof o.createdAt !== 'string' || Number.isNaN(Date.parse(o.createdAt))) return null
  if (typeof o.updatedAt !== 'string' || Number.isNaN(Date.parse(o.updatedAt))) return null
  const origin =
    typeof o.origin === 'string' && VALID_ORIGINS.has(o.origin as OrcaBindingOrigin)
      ? (o.origin as OrcaBindingOrigin)
      : undefined
  const accountGen = typeof o.accountGen === 'string' && o.accountGen ? o.accountGen : undefined
  return {
    version: 2,
    id,
    account: o.account,
    family: o.family,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    ...(origin ? { origin } : {}),
    ...(accountGen ? { accountGen } : {}),
  }
}

async function readPrivateJson(
  file: string,
  maxBytes: number,
): Promise<{ status: 'ok'; raw: string } | { status: 'missing' } | { status: 'unreadable'; reason: string }> {
  const res = await readRegularFile(file, {
    maxBytes,
    checkOwner: true,
    privateMode: true,
    encoding: 'utf8',
  })
  if (res.ok) return { status: 'ok', raw: res.data }
  if (res.reason === 'missing') return { status: 'missing' }
  if (res.reason === 'not-file')
    return { status: 'unreadable', reason: 'binding record is not a regular file' }
  if (res.reason === 'too-large')
    return { status: 'unreadable', reason: 'binding record is unexpectedly large' }
  if (res.reason === 'not-owned')
    return { status: 'unreadable', reason: 'binding record is not owned by this user' }
  if (res.reason === 'bad-mode')
    return { status: 'unreadable', reason: 'binding record permissions must be 600' }
  return { status: 'unreadable', reason: res.error?.message || 'cannot read binding record' }
}

async function readStoreMeta(v2Dir: string): Promise<OrcaStoreMeta | null> {
  const res = await readPrivateJson(join(v2Dir, META_FILE), MAX_SHARD_BYTES)
  if (res.status !== 'ok') return null
  try {
    const parsed = JSON.parse(res.raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 2) return null
    return {
      version: 2,
      ...(typeof parsed.importedLegacy === 'boolean' ? { importedLegacy: parsed.importedLegacy } : {}),
      ...(typeof parsed.setupAt === 'string' ? { setupAt: parsed.setupAt } : {}),
      ...(typeof parsed.snapshotComplete === 'boolean' ? { snapshotComplete: parsed.snapshotComplete } : {}),
    }
  } catch {
    return null
  }
}

async function writeStoreMeta(v2Dir: string, meta: OrcaStoreMeta): Promise<void> {
  await writeFileAtomic(join(v2Dir, META_FILE), `${JSON.stringify(meta, null, 2)}\n`, 0o600)
}

export async function readOrcaStoreMeta(stateDir: string): Promise<OrcaStoreMeta | null> {
  const v2Dir = await ownedFolder(stateDir, [DIR, V2_DIR], { create: false, private: true }).catch(() => null)
  if (!v2Dir) return null
  return readStoreMeta(v2Dir)
}

export async function writeOrcaSetupMeta(
  stateDir: string,
  opts: { setupAt: string; snapshotComplete: boolean },
): Promise<void> {
  const v2Dir = await ownedFolder(stateDir, [DIR, V2_DIR], { create: true, private: true }).catch(() => null)
  if (!v2Dir) return
  const existing = await readStoreMeta(v2Dir)
  await writeStoreMeta(v2Dir, {
    version: 2,
    ...(existing?.importedLegacy !== undefined ? { importedLegacy: existing.importedLegacy } : {}),
    setupAt: opts.setupAt,
    snapshotComplete: opts.snapshotComplete,
  })
}

async function readShardById(
  v2Dir: string,
  id: string,
): Promise<
  | { status: 'ok'; binding: OrcaChatBindingV2 }
  | { status: 'missing' }
  | { status: 'unreadable'; reason: string }
> {
  const h = hashChatId(id)
  const prefix = h.slice(0, 2)
  let byIdDir: string | null
  try {
    byIdDir = await singleFlight(byIdDirInFlight, v2Dir, () =>
      ownedFolder(v2Dir, [BY_ID_DIR], { create: false, private: true }),
    )
  } catch (err) {
    return { status: 'unreadable', reason: (err as Error).message }
  }
  if (!byIdDir) return { status: 'missing' }
  let bucketDir: string | null
  try {
    bucketDir = await singleFlight(bucketDirInFlight, `${byIdDir}\0${prefix}`, () =>
      ownedFolder(byIdDir!, [prefix], { create: false, private: true }),
    )
  } catch (err) {
    return { status: 'unreadable', reason: (err as Error).message }
  }
  if (!bucketDir) return { status: 'missing' }
  const res = await readPrivateJson(join(bucketDir, `${h}.json`), MAX_SHARD_BYTES)
  if (res.status === 'missing') return { status: 'missing' }
  if (res.status === 'unreadable') return res
  const binding = parseShard(res.raw, id)
  if (!binding) return { status: 'unreadable', reason: 'binding record is corrupted JSON' }
  return { status: 'ok', binding }
}

async function writeShard(v2Dir: string, binding: OrcaChatBindingV2): Promise<void> {
  const h = hashChatId(binding.id)
  const bucketDir = await ownedFolder(v2Dir, [BY_ID_DIR, h.slice(0, 2)], { create: true, private: true })
  if (!bucketDir) throw new Error('cannot open binding shard folder')
  await writeFileAtomic(join(bucketDir, `${h}.json`), `${JSON.stringify(binding, null, 2)}\n`, 0o600)
}

async function resolveBoundEntry(
  binding: OrcaChatBindingV2,
  opts: { accounts: readonly Account[]; disabled?: DisabledConfig; checkGen?: boolean },
): Promise<OrcaBindingLookup> {
  const account = opts.accounts.find((a) => a.family === binding.family && a.ref === binding.account)
  if (!account) {
    return { state: 'bound-missing', accountRef: binding.account, reason: 'removed', binding }
  }
  if (opts.checkGen && binding.accountGen) {
    const currentGen = await singleFlight(genInFlight, account.dir, () => accountGeneration(account.dir))
    if (currentGen && !sameAccountGeneration(binding.accountGen, currentGen)) {
      return { state: 'bound-missing', accountRef: binding.account, reason: 'recreated', binding }
    }
  }
  if (isAccountDisabled(account, opts.disabled)) {
    return { state: 'bound-disabled', accountRef: account.ref, account, binding }
  }
  return { state: 'bound', account, binding, preExisting: binding.origin === 'pre-existing' }
}

/**
 * WHY: lock-free direct shard lookup for waking bound Chats (with read-only fallback to legacy accounts.json prior to
 * import) returning discriminated bound/disabled/missing/unreadable/unbound states (ADR-0096).
 */
export async function lookupOrcaChatBinding(
  stateDir: string,
  orcaSessionId: string,
  familyId: string,
  opts: { accounts: readonly Account[]; disabled?: DisabledConfig; checkGen?: boolean },
): Promise<OrcaBindingLookup> {
  const id = normalizeOrcaSessionId(orcaSessionId)
  if (!id) return { state: 'unreadable', reason: 'invalid Orca session id' }
  let rootDir: string | null
  try {
    rootDir = await singleFlight(rootDirInFlight, stateDir, () =>
      ownedFolder(stateDir, [DIR], { create: false, private: true }),
    )
  } catch (err) {
    return { state: 'unreadable', reason: (err as Error).message }
  }
  if (!rootDir) return { state: 'unbound' }

  let v2Dir: string | null
  try {
    v2Dir = await singleFlight(v2DirInFlight, rootDir, () =>
      ownedFolder(rootDir!, [V2_DIR], { create: false, private: true }),
    )
  } catch (err) {
    return { state: 'unreadable', reason: (err as Error).message }
  }

  let importedLegacy = false
  if (v2Dir) {
    // WHY: read the v2 shard first so hits skip reading `meta.json` entirely (ADR-0096).
    const shard = await readShardById(v2Dir, id)
    if (shard.status === 'unreadable') return { state: 'unreadable', reason: shard.reason }
    if (shard.status === 'ok' && shard.binding.family === familyId) {
      return resolveBoundEntry(shard.binding, opts)
    }
    const meta = await singleFlight(metaInFlight, v2Dir, () => readStoreMeta(v2Dir!))
    importedLegacy = meta?.importedLegacy === true
  }

  if (!importedLegacy) {
    const legacyFile = join(rootDir, LEGACY_FILE)
    const legacy = await singleFlight(legacyInFlight, legacyFile, () => readLegacyStoreFile(legacyFile))
    const entry = legacy[id]
    if (entry && entry.family === familyId) {
      const migrated: OrcaChatBindingV2 = {
        version: 2,
        id,
        account: entry.account,
        family: entry.family,
        createdAt: entry.updatedAt,
        updatedAt: entry.updatedAt,
        origin: 'legacy',
      }
      return resolveBoundEntry(migrated, opts)
    }
  }
  return { state: 'unbound' }
}

/**
 * WHY: acquires a per-Chat lock on first bind so concurrent spawns cannot overwrite an existing valid binding while
 * replacing broken shards whose bound account no longer exists (ADR-0096).
 */
export async function bindOrcaChatIfAbsent(
  stateDir: string,
  orcaSessionId: string,
  account: Pick<Account, 'ref' | 'family' | 'dir'>,
  familyId: string,
  now: Date,
  opts: {
    origin?: OrcaBindingOrigin
    accountGen?: string
    replaceIfMissingFor?: readonly Account[]
    lockWaitMs?: number
  } = {},
): Promise<{ ok: true; created: boolean; binding: OrcaChatBindingV2 } | { ok: false; reason: string }> {
  const id = normalizeOrcaSessionId(orcaSessionId)
  if (!id || !ACCOUNT_REF.test(account.ref)) return { ok: false, reason: 'invalid Chat binding arguments' }
  let v2Dir: string | null
  try {
    v2Dir = await ownedFolder(stateDir, [DIR, V2_DIR], { create: true, private: true })
  } catch (err) {
    return { ok: false, reason: (err as Error).message }
  }
  if (!v2Dir) return { ok: false, reason: 'cannot open binding directory' }
  const locksDir = await ownedFolder(v2Dir, [LOCKS_DIR], { create: true, private: true }).catch(() => null)
  if (!locksDir) return { ok: false, reason: 'cannot open binding locks directory' }
  const h = hashChatId(id)
  const release = await takeFileLock(join(locksDir, `${h}.lock`), {
    ...LOCK,
    wait: { timeoutMs: opts.lockWaitMs ?? WAIT_MS, pollMs: 25 },
  }).catch(() => null)
  if (!release) return { ok: false, reason: 'binding lock timed out' }
  try {
    const existing = await readShardById(v2Dir, id)
    if (existing.status === 'unreadable') return { ok: false, reason: existing.reason }
    if (existing.status === 'ok' && existing.binding.family === familyId) {
      const stillExists =
        !opts.replaceIfMissingFor ||
        opts.replaceIfMissingFor.some((a) => a.family === familyId && a.ref === existing.binding.account)
      if (stillExists) return { ok: true, created: false, binding: existing.binding }
    }
    const gen = opts.accountGen ?? (await accountGeneration(account.dir))
    const ts = now.toISOString()
    const binding: OrcaChatBindingV2 = {
      version: 2,
      id,
      account: account.ref,
      family: familyId,
      createdAt: ts,
      updatedAt: ts,
      ...(opts.origin ? { origin: opts.origin } : { origin: 'shim' }),
      ...(gen ? { accountGen: gen } : {}),
    }
    await writeShard(v2Dir, binding)
    if (binding.origin !== 'pre-existing') {
      await mirrorLegacyBinding(stateDir, id, account.ref, familyId, now)
    }
    return { ok: true, created: true, binding }
  } catch (err) {
    return { ok: false, reason: (err as Error).message }
  } finally {
    await release().catch(() => {})
  }
}

/** ADR-0166: points a Chat at another Account because the user asked to; nothing else changes a binding. */
export async function rebindOrcaChat(
  stateDir: string,
  orcaSessionId: string,
  account: Pick<Account, 'ref' | 'family' | 'dir'>,
  previous: string | undefined,
  now: Date,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const id = normalizeOrcaSessionId(orcaSessionId)
  if (!id || !ACCOUNT_REF.test(account.ref)) return { ok: false, reason: 'invalid Chat binding arguments' }
  try {
    const v2Dir = await ownedFolder(stateDir, [DIR, V2_DIR], { create: true, private: true })
    const locksDir = v2Dir && (await ownedFolder(v2Dir, [LOCKS_DIR], { create: true, private: true }))
    if (!v2Dir || !locksDir) return { ok: false, reason: 'cannot open binding directory' }
    const release = await takeFileLock(join(locksDir, `${hashChatId(id)}.lock`), {
      ...LOCK,
      wait: { timeoutMs: WAIT_MS, pollMs: 25 },
    })
    if (!release) return { ok: false, reason: 'binding lock timed out' }
    try {
      const held = await readShardById(v2Dir, id)
      if (held.status === 'ok' && held.binding.account !== previous)
        return { ok: false, reason: `it was given ${held.binding.account} meanwhile` }
      const gen = await accountGeneration(account.dir)
      if (!gen) return { ok: false, reason: `the folder of ${account.ref} is gone` }
      const at = now.toISOString()
      await writeShard(v2Dir, {
        version: 2,
        id,
        account: account.ref,
        family: account.family,
        createdAt: at,
        updatedAt: at,
        origin: 'shim',
        accountGen: gen,
      })
      await mirrorLegacyBinding(stateDir, id, account.ref, account.family, now)
      return { ok: true }
    } finally {
      await release().catch(() => {})
    }
  } catch (err) {
    return { ok: false, reason: (err as Error).message }
  }
}

/** ADR-0174: the binding of a Chat as it was before a move, to put back exactly; both undefined when it had none. */
export interface OrcaChatBindingWas {
  shard?: OrcaChatBindingV2
  legacy?: OrcaChatBinding
}

const ownDirs = async (stateDir: string) => {
  const v2Dir = await ownedFolder(stateDir, [DIR, V2_DIR], { create: true, private: true })
  const locksDir = v2Dir && (await ownedFolder(v2Dir, [LOCKS_DIR], { create: true, private: true }))
  return v2Dir && locksDir ? { v2Dir, locksDir } : null
}

export async function orcaChatBindingWas(
  stateDir: string,
  orcaSessionId: string,
): Promise<OrcaChatBindingWas> {
  const id = normalizeOrcaSessionId(orcaSessionId)
  const dirs = id && (await ownDirs(stateDir))
  if (!id || !dirs) return {}
  const shard = await readShardById(dirs.v2Dir, id)
  const legacy = (await readLegacyStoreFile(join(stateDir, DIR, LEGACY_FILE)))[id]
  return {
    ...(shard.status === 'ok' ? { shard: shard.binding } : {}),
    ...(legacy ? { legacy } : {}),
  }
}

/**
 * ADR-0174: undoes a move to \`moved\` that did not work out. \`changed\`: the user has chosen another Account since,
 * and that one stays.
 */
export async function restoreOrcaChatBinding(
  stateDir: string,
  orcaSessionId: string,
  moved: string,
  was: OrcaChatBindingWas,
): Promise<'restored' | 'changed' | 'failed'> {
  const id = normalizeOrcaSessionId(orcaSessionId)
  if (!id) return 'failed'
  try {
    const dirs = await ownDirs(stateDir)
    const wait = { timeoutMs: WAIT_MS, pollMs: 25 }
    const release =
      dirs && (await takeFileLock(join(dirs.locksDir, `${hashChatId(id)}.lock`), { ...LOCK, wait }))
    if (!dirs || !release) return 'failed'
    try {
      const held = await readShardById(dirs.v2Dir, id)
      if (held.status === 'unreadable') return 'failed'
      if (held.status === 'missing' || held.binding.account !== moved) return 'changed'
      if (was.shard) await writeShard(dirs.v2Dir, was.shard)
      else {
        const h = hashChatId(id)
        await rm(join(dirs.v2Dir, BY_ID_DIR, h.slice(0, 2), `${h}.json`), { force: true })
      }
      const dir = join(stateDir, DIR)
      const legacyLock = await takeFileLock(join(dir, LEGACY_LOCK_FILE), { ...LOCK, wait })
      if (!legacyLock) return 'failed'
      try {
        const file = join(dir, LEGACY_FILE)
        if ((await lstatOrNull(file))?.isSymbolicLink() === true) return 'failed'
        const { [id]: _moved, ...rest } = await readLegacyStoreFile(file)
        const next: LegacyBindingStore = {
          version: 1,
          bindings: was.legacy ? { ...rest, [id]: was.legacy } : rest,
        }
        await writeFileAtomic(file, `${JSON.stringify(next, null, 2)}\n`, 0o600)
      } finally {
        await legacyLock().catch(() => {})
      }
      return 'restored'
    } finally {
      await release().catch(() => {})
    }
  } catch {
    return 'failed'
  }
}

export type EnsureOrcaBindingResult =
  | { ok: true; created: boolean; binding: OrcaChatBindingV2 }
  | { ok: false; code: 'disabled' | 'missing' | 'conflict' | 'unreadable' | 'lock-failed'; reason: string }

/**
 * WHY: unified fail-closed sticky-binding claim shared across `sideby run`, `sideby ag`, and ACP paths so
 * legacy launchers never overwrite existing bindings, ignore disabled accounts, or proceed without the v2 lock (ADR-0096).
 */
export async function ensureOrcaChatBinding(opts: {
  stateDir: string
  orcaSessionId: string
  account: Pick<Account, 'ref' | 'family' | 'dir'>
  accounts: readonly Account[]
  disabled?: DisabledConfig
  now: Date
  origin?: OrcaBindingOrigin
  replaceIfRemoved?: boolean
}): Promise<EnsureOrcaBindingResult> {
  const id = normalizeOrcaSessionId(opts.orcaSessionId)
  if (!id || !ACCOUNT_REF.test(opts.account.ref)) {
    return { ok: false, code: 'unreadable', reason: 'invalid Orca Chat binding arguments' }
  }
  const lookup = await lookupOrcaChatBinding(opts.stateDir, id, opts.account.family, {
    accounts: opts.accounts,
    disabled: opts.disabled,
    checkGen: true,
  })
  if (lookup.state === 'unreadable') {
    return { ok: false, code: 'unreadable', reason: lookup.reason }
  }
  if (lookup.state === 'bound-disabled') {
    return {
      ok: false,
      code: 'disabled',
      reason: `this Orca Chat is bound to disabled account ${lookup.accountRef}; run \`sideby enable ${lookup.accountRef}\` first`,
    }
  }
  if (lookup.state === 'bound-missing') {
    if (lookup.reason === 'recreated' || !opts.replaceIfRemoved) {
      const why = lookup.reason === 'recreated' ? 'was removed and recreated' : 'no longer exists'
      return {
        ok: false,
        code: 'missing',
        reason: `this Orca Chat is bound to ${lookup.accountRef}, which ${why}; run \`sideby orca status\` before reopening it`,
      }
    }
  }
  if (lookup.state === 'bound') {
    if (lookup.account.ref !== opts.account.ref) {
      return {
        ok: false,
        code: 'conflict',
        reason: `Orca Chat ${id} is already bound to ${lookup.account.ref}, not ${opts.account.ref}`,
      }
    }
    return { ok: true, created: false, binding: lookup.binding }
  }
  const res = await bindOrcaChatIfAbsent(opts.stateDir, id, opts.account, opts.account.family, opts.now, {
    origin: opts.origin ?? 'shim',
    ...(opts.replaceIfRemoved ? { replaceIfMissingFor: opts.accounts } : {}),
  })
  if (!res.ok) {
    return {
      ok: false,
      code: res.reason.includes('lock') ? 'lock-failed' : 'unreadable',
      reason: res.reason,
    }
  }
  if (!res.created && res.binding.account !== opts.account.ref) {
    return {
      ok: false,
      code: 'conflict',
      reason: `Orca Chat ${id} is already bound to ${res.binding.account}, not ${opts.account.ref}`,
    }
  }
  return { ok: true, created: res.created, binding: res.binding }
}

/** WHY: one-time read-only migration of legacy `accounts.json` entries into `accounts-v2/` without altering `accounts.json` (ADR-0096). */
export async function importLegacyOrcaBindings(
  stateDir: string,
  accounts: readonly Account[],
  _now: Date,
  opts: { setupAt?: string } = {},
): Promise<{ imported: number; skipped: number }> {
  const rootDir = await ownedFolder(stateDir, [DIR], { create: true, private: true })
  const v2Dir = await ownedFolder(stateDir, [DIR, V2_DIR], { create: true, private: true })
  if (!rootDir || !v2Dir) return { imported: 0, skipped: 0 }
  const meta = await readStoreMeta(v2Dir)
  let imported = 0
  let skipped = 0
  if (!meta?.importedLegacy) {
    const legacy = await readLegacyStoreFile(join(rootDir, LEGACY_FILE))
    for (const [id, entry] of Object.entries(legacy)) {
      const existing = await readShardById(v2Dir, id)
      if (existing.status === 'ok' || existing.status === 'unreadable') {
        skipped++
        continue
      }
      const matched = accounts.find((a) => a.family === entry.family && a.ref === entry.account)
      const gen = matched ? await accountGeneration(matched.dir) : undefined
      await writeShard(v2Dir, {
        version: 2,
        id,
        account: entry.account,
        family: entry.family,
        createdAt: entry.updatedAt,
        updatedAt: entry.updatedAt,
        origin: 'legacy',
        ...(gen ? { accountGen: gen } : {}),
      })
      imported++
    }
  }
  await writeStoreMeta(v2Dir, {
    version: 2,
    importedLegacy: true,
    ...(opts.setupAt ? { setupAt: opts.setupAt } : meta?.setupAt ? { setupAt: meta.setupAt } : {}),
  })
  return { imported, skipped }
}

/** WHY: snapshots open Antigravity Chats at `setup` so previously opened tabs stay on `agy:main` rather than drifting on wake (ADR-0096). */
export async function snapshotPreExistingChats(
  stateDir: string,
  entries: readonly {
    id: string
    account: Pick<Account, 'ref' | 'family' | 'dir'>
    origin: 'live' | 'pre-existing'
  }[],
  now: Date,
): Promise<number> {
  // WHY: pre-existing entries each take their own shard lock without touching legacy accounts.json, so bind in parallel.
  const results = await mapLimit(entries, 8, (e) =>
    bindOrcaChatIfAbsent(stateDir, e.id, e.account, e.account.family, now, { origin: e.origin }),
  )
  let bound = 0
  for (const res of results) if (res.ok && res.created) bound++
  return bound
}

async function readAllV2FromDir(v2Dir: string): Promise<Record<string, OrcaChatBindingV2>> {
  const byIdDir = await ownedFolder(v2Dir, [BY_ID_DIR], { create: false, private: true }).catch(() => null)
  if (!byIdDir) return {}
  const buckets = await readdir(byIdDir, { withFileTypes: true }).catch(() => [])
  const bucketDirs = buckets.filter((b) => b.isDirectory()).map((b) => join(byIdDir, b.name))
  // WHY: list shard buckets and read shard files in bounded parallel waves instead of serially (ADR-0096).
  const fileLists = await mapLimit(bucketDirs, 32, async (bDir) => {
    const files = await readdir(bDir, { withFileTypes: true }).catch(() => [])
    return files.filter((f) => f.isFile() && f.name.endsWith('.json')).map((f) => join(bDir, f.name))
  })
  const shardFiles = fileLists.flat()
  const out: Record<string, OrcaChatBindingV2> = {}
  await mapLimit(shardFiles, 32, async (file) => {
    const res = await readPrivateJson(file, MAX_SHARD_BYTES)
    if (res.status !== 'ok') return
    try {
      const parsed = JSON.parse(res.raw) as { id?: unknown }
      const id = normalizeOrcaSessionId(typeof parsed.id === 'string' ? parsed.id : undefined)
      if (!id) return
      const shard = parseShard(res.raw, id)
      if (shard) out[shard.id] = shard
    } catch {
      // WHY: skip malformed shard during aggregate read; per-ID lookup surfaces `unreadable`.
    }
  })
  return out
}

export async function readAllV2OrcaChatBindings(
  stateDir: string,
): Promise<Record<string, OrcaChatBindingV2>> {
  const v2Dir = await ownedFolder(stateDir, [DIR, V2_DIR], { create: false, private: true }).catch(() => null)
  if (!v2Dir) return {}
  return readAllV2FromDir(v2Dir)
}

/** WHY: counts restorable managed Chats bound to non-main `agy` accounts for `teardown` warning and `status` (ADR-0096). */
export async function countNonMainBindings(stateDir: string): Promise<number> {
  const all = new Map<string, { account: string; origin?: OrcaBindingOrigin }>()
  const v2Dir = await ownedFolder(stateDir, [DIR, V2_DIR], { create: false, private: true }).catch(() => null)
  const [v2, meta] = v2Dir
    ? await Promise.all([readAllV2FromDir(v2Dir), readStoreMeta(v2Dir)])
    : [{} as Record<string, OrcaChatBindingV2>, null]
  for (const [id, b] of Object.entries(v2)) {
    if (b.family === 'agy') all.set(id, { account: b.account, origin: b.origin })
  }
  if (!meta?.importedLegacy) {
    const legacy = await readAllOrcaChatBindings(stateDir)
    for (const [id, b] of Object.entries(legacy)) {
      if (b.family === 'agy' && !all.has(id)) all.set(id, { account: b.account, origin: 'legacy' })
    }
  }
  let count = 0
  for (const v of all.values()) {
    if (v.account !== 'agy:main' && v.origin !== 'pre-existing') count++
  }
  return count
}

export async function readOrcaChatBinding(
  stateDir: string,
  orcaSessionId: string,
  familyId: string,
): Promise<string | null> {
  const id = normalizeOrcaSessionId(orcaSessionId)
  if (!id) return null
  const v2Dir = await ownedFolder(stateDir, [DIR, V2_DIR], { create: false, private: true }).catch(() => null)
  let importedLegacy = false
  if (v2Dir) {
    const shard = await readShardById(v2Dir, id)
    if (shard.status === 'ok' && shard.binding.family === familyId) return shard.binding.account
    importedLegacy = (await readStoreMeta(v2Dir))?.importedLegacy === true
  }
  if (!importedLegacy) {
    const dir = await ownedFolder(stateDir, [DIR], { create: false, private: true }).catch(() => null)
    if (!dir) return null
    const bindings = await readLegacyStoreFile(join(dir, LEGACY_FILE))
    const entry = bindings[id]
    if (entry && entry.family === familyId) return entry.account
  }
  return null
}

function pruneBindings(bindings: Record<string, OrcaChatBinding>): Record<string, OrcaChatBinding> {
  const entries = Object.entries(bindings)
  if (entries.length <= MAX_BINDINGS) return bindings
  entries.sort((a, b) => Date.parse(b[1].updatedAt) - Date.parse(a[1].updatedAt))
  return Object.fromEntries(entries.slice(0, MAX_BINDINGS))
}

async function mirrorLegacyBinding(
  stateDir: string,
  id: string,
  accountRef: string,
  familyId: string,
  now: Date,
): Promise<boolean> {
  const dir = await ownedFolder(stateDir, [DIR], { create: true, private: true }).catch(() => null)
  if (!dir) return false
  const release = await takeFileLock(join(dir, LEGACY_LOCK_FILE), {
    ...LOCK,
    wait: { timeoutMs: WAIT_MS, pollMs: 50 },
  }).catch(() => null)
  if (!release) return false
  try {
    const file = join(dir, LEGACY_FILE)
    if ((await lstatOrNull(file))?.isSymbolicLink() === true) return false
    const current = await readLegacyStoreFile(file)
    const next: LegacyBindingStore = {
      version: 1,
      bindings: pruneBindings({
        ...current,
        [id]: { account: accountRef, family: familyId, updatedAt: now.toISOString() },
      }),
    }
    await writeFileAtomic(file, `${JSON.stringify(next, null, 2)}\n`, 0o600)
    return true
  } catch {
    return false
  } finally {
    await release().catch(() => {})
  }
}

export async function writeOrcaChatBinding(
  stateDir: string,
  orcaSessionId: string,
  accountRef: string,
  familyId: string,
  now: Date,
  opts: { lockWaitMs?: number } = {},
): Promise<boolean> {
  const id = normalizeOrcaSessionId(orcaSessionId)
  if (!id || !ACCOUNT_REF.test(accountRef)) return false
  const v2Dir = await ownedFolder(stateDir, [DIR, V2_DIR], { create: true, private: true }).catch(() => null)
  if (!v2Dir) return false
  const locksDir = await ownedFolder(v2Dir, [LOCKS_DIR], { create: true, private: true }).catch(() => null)
  if (!locksDir) return false
  const h = hashChatId(id)
  const release = await takeFileLock(join(locksDir, `${h}.lock`), {
    ...LOCK,
    wait: { timeoutMs: opts.lockWaitMs ?? WAIT_MS, pollMs: 25 },
  }).catch(() => null)
  if (!release) return false
  let ok = false
  try {
    const meta = await readStoreMeta(v2Dir)
    const existing = await readShardById(v2Dir, id)
    if (existing.status === 'unreadable') return false
    if (
      existing.status === 'ok' &&
      existing.binding.family === familyId &&
      existing.binding.account !== accountRef
    ) {
      return false
    }
    if (existing.status === 'missing' && !meta?.importedLegacy) {
      const legacy = await readLegacyStoreFile(join(stateDir, DIR, LEGACY_FILE))
      const entry = legacy[id]
      if (entry && entry.family === familyId && entry.account !== accountRef) return false
    }
    const ts = now.toISOString()
    await writeShard(v2Dir, {
      version: 2,
      id,
      account: accountRef,
      family: familyId,
      createdAt: existing.status === 'ok' ? existing.binding.createdAt : ts,
      updatedAt: ts,
      origin: existing.status === 'ok' && existing.binding.origin ? existing.binding.origin : 'shim',
      ...(existing.status === 'ok' && existing.binding.accountGen
        ? { accountGen: existing.binding.accountGen }
        : {}),
    })
    ok = true
  } catch {
    ok = false
  } finally {
    await release().catch(() => {})
  }
  if (!ok) return false
  // WHY: keep legacy v1 file mirrored only after lock-guarded v2 write succeeds, never overwriting on lock failure (ADR-0096).
  await mirrorLegacyBinding(stateDir, id, accountRef, familyId, now)
  return true
}

export async function readAllOrcaChatBindings(stateDir: string): Promise<Record<string, OrcaChatBinding>> {
  const dir = await ownedFolder(stateDir, [DIR], { create: false, private: true }).catch(() => null)
  if (!dir) return {}
  return readLegacyStoreFile(join(dir, LEGACY_FILE))
}

export const orcaChatBindingsFile = (stateDir: string): string => join(stateDir, DIR, LEGACY_FILE)
export const orcaChatBindingsV2Dir = (stateDir: string): string => join(stateDir, DIR, V2_DIR)
