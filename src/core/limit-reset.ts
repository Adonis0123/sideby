// Spending a Limit Reset (spec §3.40, ADR-0072): the record of each attempt and the lock that makes the Panel, the CLI
// and the menu take turns. Each confirmation is one operation with one idempotency key, kept in
// `<state>/quota/limit-reset/<operation>.json` before the request is sent, so a retry, also from another process,
// reuses the key until the Host gives a final outcome. The Runtime owns the flow; a Family only sends the request.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { chmod, mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { LimitResetOutcome, LimitResets, QuotaResult } from '../types.ts'
import { UserError } from './errors.ts'
import { writeFileAtomic } from './fs-safe.ts'
import { type ReleaseLock, takeFileLock } from './lock.ts'

export type LimitResetState = 'planned' | 'pending' | LimitResetOutcome | 'not-sent' | 'stopped'

export interface LoginDigest {
  salt: string
  digest: string
}

export interface LimitResetRecord {
  version: 1
  operationId: string
  accounts: string[]
  login?: LoginDigest
  idempotencyKey: string
  state: LimitResetState
  createdAt: string
  attempts: string[]
  finishedAt?: string
  quotaReadAt?: string
}

/** What a user is shown before confirming one spend (ADR-0072). It promises nothing about which windows refill. */
export interface LimitResetPlan {
  account: string
  via: string
  sameLogin: string[]
  operationId?: string
  unresolved?: true
  quota: QuotaResult
  limitResets?: LimitResets
  expectedAfter?: number
  canUse: boolean
  blocked?: string
  message: string
}

export interface LimitResetResult {
  account: string
  via: string
  sameLogin: string[]
  operationId: string
  outcome: LimitResetOutcome
  resumed?: true
  replayed?: true
  quota?: QuotaResult
  quotaPending?: true
  message: string
}

export class LimitResetError extends UserError {
  readonly operationId?: string
  constructor(message: string, opts: { code: string; operationId?: string }) {
    super(message, { code: opts.code })
    if (opts.operationId) this.operationId = opts.operationId
  }
}

export const LIMIT_RESET_OUTCOMES: readonly LimitResetOutcome[] = [
  'reset',
  'nothing-to-reset',
  'none-left',
  'already-done',
]
const STATES: readonly LimitResetState[] = [
  'planned',
  'pending',
  ...LIMIT_RESET_OUTCOMES,
  'not-sent',
  'stopped',
]
export const RECORD_KEEP_MS = 24 * 3600_000
const ID_RE = /^lr-[a-z0-9]{6,12}-[a-f0-9]{8}$/
const HEX_RE = /^[a-f0-9]{32,64}$/
const REF_RE = /^[a-z][a-z0-9-]{0,31}:[a-z0-9][a-z0-9-]{0,31}$/

export const limitResetDir = (stateDir: string): string => join(stateDir, 'quota', 'limit-reset')

export const isOperationId = (id: unknown): id is string => typeof id === 'string' && ID_RE.test(id)

export function newOperationId(): string {
  return `lr-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
}

export const isOutcome = (s: LimitResetState): s is LimitResetOutcome =>
  (LIMIT_RESET_OUTCOMES as readonly string[]).includes(s)

export const spent = (s: LimitResetState): boolean => s === 'reset' || s === 'already-done'

async function ensureDir(stateDir: string): Promise<string> {
  const dir = limitResetDir(stateDir)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  // WHY: mkdir's mode is cut by the umask and does not apply to a folder that exists.
  await chmod(dir, 0o700)
  return dir
}

const isTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v))

const saltedDigest = (salt: string, key: string): string =>
  createHash('sha256')
    .update(salt + key)
    .digest('hex')

export function newLoginDigest(key: string): LoginDigest {
  const salt = randomBytes(16).toString('hex')
  return { salt, digest: saltedDigest(salt, key) }
}

// WHY: false also when either login is unknown: a request must never spend another login's reset.
export function loginUnchanged(record: LimitResetRecord, key: string | undefined): boolean {
  return Boolean(key && record.login && saltedDigest(record.login.salt, key) === record.login.digest)
}

function parseRecord(text: string): LimitResetRecord | null {
  let v: Partial<LimitResetRecord> | null
  try {
    v = JSON.parse(text) as Partial<LimitResetRecord> | null
  } catch {
    return null
  }
  if (typeof v !== 'object' || v === null || v.version !== 1) return null
  if (!isOperationId(v.operationId) || typeof v.idempotencyKey !== 'string' || !v.idempotencyKey) return null
  if (!Array.isArray(v.accounts) || !v.accounts.length || !v.accounts.every((r) => REF_RE.test(String(r))))
    return null
  if (!STATES.includes(v.state as LimitResetState) || !isTime(v.createdAt)) return null
  const m = v.login as Partial<LoginDigest> | undefined
  const login =
    typeof m === 'object' && m !== null && HEX_RE.test(String(m.salt)) && HEX_RE.test(String(m.digest))
      ? { salt: String(m.salt), digest: String(m.digest) }
      : undefined
  return {
    version: 1,
    operationId: v.operationId,
    accounts: [...v.accounts].sort(),
    ...(login ? { login } : {}),
    idempotencyKey: v.idempotencyKey,
    state: v.state as LimitResetState,
    createdAt: v.createdAt,
    attempts: Array.isArray(v.attempts) ? v.attempts.filter(isTime) : [],
    ...(isTime(v.finishedAt) ? { finishedAt: v.finishedAt } : {}),
    ...(isTime(v.quotaReadAt) ? { quotaReadAt: v.quotaReadAt } : {}),
  }
}

export const limitResetFile = (stateDir: string, operationId: string): string =>
  join(limitResetDir(stateDir), `${operationId}.json`)

const errorCode = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | null)?.code

// WHY: unreadable is never "missing": it may be an unresolved spend, and a new key would spend twice.
async function loadRecord(
  stateDir: string,
  operationId: string,
): Promise<LimitResetRecord | 'missing' | 'unreadable'> {
  let text: string
  try {
    text = await readFile(limitResetFile(stateDir, operationId), 'utf8')
  } catch (err) {
    return errorCode(err) === 'ENOENT' ? 'missing' : 'unreadable'
  }
  const r = parseRecord(text)
  return r && r.operationId === operationId ? r : 'unreadable'
}

export function unreadableRecordsMessage(stateDir: string, paths: readonly string[]): string {
  const [first, ...more] = paths
  const why =
    'so it cannot tell whether an earlier attempt is still unresolved and will not use a limit reset'
  if (first === limitResetDir(stateDir))
    return `sideby cannot read the folder ${first}, where it keeps its limit reset operations, ${why}. Make it readable again (\`chmod 700 ${first}\`), then try again`
  return `sideby cannot read ${first}${more.length ? ` (and ${more.length} more beside it)` : ''}, the record of an earlier limit reset operation, ${why}. Make it readable again (\`chmod 600 ${first}\`); if the file is damaged, check the count on the vendor's own usage page first, then move the file away`
}

export async function readLimitResetRecord(
  stateDir: string,
  operationId: string,
): Promise<LimitResetRecord | null> {
  if (!isOperationId(operationId)) return null
  const r = await loadRecord(stateDir, operationId)
  if (r === 'unreadable')
    throw new LimitResetError(
      `${unreadableRecordsMessage(stateDir, [limitResetFile(stateDir, operationId)])}. Nothing was sent`,
      { code: 'records-unreadable' },
    )
  return r === 'missing' ? null : r
}

export async function writeLimitResetRecord(stateDir: string, record: LimitResetRecord): Promise<void> {
  const dir = await ensureDir(stateDir)
  await writeFileAtomic(
    join(dir, `${record.operationId}.json`),
    `${JSON.stringify(record, null, 2)}\n`,
    0o600,
  )
}

export function newLimitResetRecord(
  accounts: readonly string[],
  now: Date,
  loginKey: string,
): LimitResetRecord {
  return {
    version: 1,
    operationId: newOperationId(),
    accounts: [...accounts].sort(),
    login: newLoginDigest(loginKey),
    idempotencyKey: randomUUID(),
    state: 'planned',
    createdAt: now.toISOString(),
    attempts: [],
  }
}

export interface LimitResetScan {
  records: LimitResetRecord[]
  unreadable: string[]
}

export async function scanLimitResetRecords(stateDir: string): Promise<LimitResetScan> {
  const dir = limitResetDir(stateDir)
  let names: string[]
  try {
    names = await readdir(dir)
  } catch (err) {
    return { records: [], unreadable: errorCode(err) === 'ENOENT' ? [] : [dir] }
  }
  const records: LimitResetRecord[] = []
  const unreadable: string[] = []
  for (const n of names.sort()) {
    if (!n.endsWith('.json') || !isOperationId(n.slice(0, -5))) continue
    const r = await loadRecord(stateDir, n.slice(0, -5))
    if (r === 'unreadable') unreadable.push(join(dir, n))
    else if (r !== 'missing') records.push(r)
  }
  records.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
  return { records, unreadable }
}

export async function listLimitResetRecords(stateDir: string): Promise<LimitResetRecord[]> {
  return (await scanLimitResetRecords(stateDir)).records
}

export const planExpired = (record: LimitResetRecord, now: Date): boolean =>
  now.getTime() - Date.parse(record.createdAt) >= RECORD_KEEP_MS

const removable = (r: LimitResetRecord, now: Date): boolean =>
  r.state === 'planned'
    ? planExpired(r, now)
    : r.state !== 'pending' && now.getTime() - Date.parse(r.finishedAt ?? r.createdAt) >= RECORD_KEEP_MS

// WHY: removes only under the spend lock and after a second read: a plan may have been confirmed since, and
// an unresolved operation's key must stay.
export async function pruneLimitResetRecords(
  stateDir: string,
  now: Date,
  seam?: { afterRead?: (record: LimitResetRecord) => Promise<void> },
): Promise<void> {
  for (const seen of await listLimitResetRecords(stateDir)) {
    if (!removable(seen, now)) continue
    await seam?.afterRead?.(seen)
    const release = await takeLimitResetLock(stateDir, seen.accounts, 0)
    if (!release) continue
    try {
      const r = await loadRecord(stateDir, seen.operationId)
      if (typeof r === 'object' && removable(r, now) && sameAccounts(r, seen.accounts))
        await rm(limitResetFile(stateDir, r.operationId), { force: true }).catch(() => {})
    } finally {
      await release()
    }
  }
}

export function unresolvedFor(
  records: readonly LimitResetRecord[],
  accounts: readonly string[],
  loginKey?: string,
): LimitResetRecord | undefined {
  const open = records.filter((r) => r.state === 'pending')
  return (
    open.find((r) => loginUnchanged(r, loginKey)) ??
    open.find((r) => r.accounts.some((a) => accounts.includes(a)))
  )
}

export function sameAccounts(record: LimitResetRecord, accounts: readonly string[]): boolean {
  const now = [...accounts].sort()
  return record.accounts.length === now.length && record.accounts.every((r, i) => r === now[i])
}

/**
 * Spends that went through and whose following Quota read is kept (ADR-0072, amending ADR-0060): the Accounts they
 * were for and when that read landed. Auto Handoff may take such an Account back before its window's old reset time.
 */
export async function confirmedSpends(
  stateDir: string,
): Promise<{ accounts: string[]; quotaReadAt: string }[]> {
  return (await listLimitResetRecords(stateDir)).flatMap((r) =>
    spent(r.state) && r.quotaReadAt ? [{ accounts: r.accounts, quotaReadAt: r.quotaReadAt }] : [],
  )
}

const LOCK = { staleMs: 30_000, beatMs: 5_000, maxMs: 180_000 }

export async function takeLimitResetLock(
  stateDir: string,
  accounts: readonly string[],
  waitMs: number,
): Promise<ReleaseLock | null> {
  const dir = join(await ensureDir(stateDir), 'locks')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const held: ReleaseLock[] = []
  const release = async () => {
    for (const r of held.reverse()) await r()
  }
  const deadline = Date.now() + waitMs
  // WHY: always in sorted order, so two takers never wait on each other.
  for (const ref of [...new Set(accounts)].sort()) {
    const lock = await takeFileLock(join(dir, `${ref.replace(':', '.')}.lock`), {
      ...LOCK,
      wait: { timeoutMs: Math.max(0, deadline - Date.now()), pollMs: 100 },
    }).catch(() => null)
    if (!lock) {
      await release()
      return null
    }
    held.push(lock)
  }
  return release
}

export function outcomeMessage(outcome: LimitResetOutcome, ref: string): string {
  switch (outcome) {
    case 'reset':
      return `A limit reset was used for ${ref}.`
    case 'already-done':
      return `This limit reset was already used for ${ref}; nothing more was spent.`
    case 'nothing-to-reset':
      return `Nothing was spent: no limit of ${ref} can be reset right now.`
    case 'none-left':
      return `Nothing was spent: ${ref} holds no limit reset.`
  }
}
