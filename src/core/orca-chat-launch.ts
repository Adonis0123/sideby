// WHY: ADR-0098 one-shot prompt-hash launch intents and `orca agent launch --surface chat` launcher for `agy`
// AI Tasks and historical session continuations. Never stores raw prompt text on disk; enforces fail-closed
// account isolation before launching Orca Chat.
import { randomBytes } from 'node:crypto'
import { lstat, readdir, realpath, rename, unlink } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import type { Runtime } from '../runtime.ts'
import type { Account } from '../types.ts'
import { depsFor } from './desktop-app.ts'
import { ownedFolder, readRegularFile, sha256, writeFileAtomic } from './fs-safe.ts'
import { findOrcaBin, normalizeOrcaSessionId } from './orca-chat.ts'
import { accountGeneration, bindOrcaChatIfAbsent, readOrcaChatBinding } from './orca-chat-bindings.ts'
import {
  dropOrcaChatChoice,
  type OrcaChatChoice,
  readOrcaChatChoice,
  writeOrcaChatChoice,
} from './orca-chat-choice.ts'
import {
  type InstalledTerminal,
  installedTerminals,
  parseOrcaWorktreeList,
  pickLocalPosixWorktree,
  resolveOrcaWslWorktree,
  TERMINALS,
  wslDistro,
} from './terminal.ts'

const ORCA_CHAT_DIR = 'orca-chat'
const INTENTS_DIR = 'intents'
export const ORCA_INTENT_TTL_MS = 60_000
const INTENT_PREFIX_LEN = 120
const INTENT_PREFIXES = 12
const INTENT_FILE = /^[a-f0-9]{64}(-[a-f0-9]{8})?\.json$/
const MAX_INTENT_BYTES = 4 * 1024
const ACCOUNT_REF = /^agy:[a-z0-9][a-z0-9-]*$/

export interface OrcaChatIntent {
  version: 1
  account: string
  family: 'agy'
  promptHash: string
  /** ADR-0166: hashes of the prompt's first 120, 240, 480… characters, for a prompt Orca gives back shortened. */
  prefixes: string[]
  aiTask: boolean
  createdAt: string
  expiresAt: string
}

export interface OrcaBlankLaunchIntent {
  version: 1
  kind: 'blank'
  account: string
  family: 'agy'
  cwd?: string
  createdAt: string
  expiresAt: string
}

async function normalizeIntentCwd(raw: string | undefined): Promise<string | undefined> {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const canonical = await realpath(trimmed).catch(() => resolve(trimmed))
  return canonical.length > 1 ? canonical.replace(/\/+$/, '') : canonical
}

function parseBlankIntent(raw: string): OrcaBlankLaunchIntent | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const o = parsed as Record<string, unknown>
  if (o.version !== 1 || o.kind !== 'blank' || o.family !== 'agy') return null
  if (typeof o.account !== 'string' || !ACCOUNT_REF.test(o.account)) return null
  if (typeof o.createdAt !== 'string' || Number.isNaN(Date.parse(o.createdAt))) return null
  if (typeof o.expiresAt !== 'string' || Number.isNaN(Date.parse(o.expiresAt))) return null
  const cwd = typeof o.cwd === 'string' && o.cwd.trim() ? o.cwd.trim() : undefined
  return {
    version: 1,
    kind: 'blank',
    account: o.account,
    family: 'agy',
    ...(cwd ? { cwd } : {}),
    createdAt: o.createdAt,
    expiresAt: o.expiresAt,
  }
}

async function readPrivateBlankIntent(file: string): Promise<OrcaBlankLaunchIntent | null> {
  const res = await readRegularFile(file, {
    maxBytes: MAX_INTENT_BYTES,
    checkOwner: true,
    privateMode: true,
    encoding: 'utf8',
  })
  return res.ok ? parseBlankIntent(res.data) : null
}

async function tryClaimBlankIntentFile(file: string, nowMs: number): Promise<OrcaBlankLaunchIntent | null> {
  const st = await lstat(file).catch(() => null)
  const uid = process.getuid?.()
  if (!st?.isFile() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o077) !== 0) return null
  const claimed = `${file}.claimed.${process.pid}.${randomBytes(4).toString('hex')}`
  try {
    await rename(file, claimed)
  } catch {
    return null
  }
  try {
    const intent = await readPrivateBlankIntent(claimed)
    if (!intent) return null
    if (nowMs > Date.parse(intent.expiresAt)) return null
    return intent
  } finally {
    await unlink(claimed).catch(() => {})
  }
}

/**
 * WHY: writes a short-TTL one-shot blank-Chat launch intent scoped by workspace `cwd` so Orca's shared ACP
 * proxy (`session/new`) routes a one-off single-account Chat launch without changing `config.orca.target`.
 */
export async function writeOrcaBlankLaunchIntent(
  stateDir: string,
  opts: { account: string; cwd?: string; now?: Date },
): Promise<{ path: string }> {
  if (!ACCOUNT_REF.test(opts.account)) {
    throw new Error('Invalid Orca blank Chat launch intent')
  }
  const dir = await ownedFolder(stateDir, [ORCA_CHAT_DIR, INTENTS_DIR], { create: true, private: true })
  if (!dir) throw new Error('Cannot open private Orca Chat intent directory')
  const now = opts.now ?? new Date()
  await pruneExpiredIntents(dir, now.getTime())
  const cwd = await normalizeIntentCwd(opts.cwd)
  const intent: OrcaBlankLaunchIntent = {
    version: 1,
    kind: 'blank',
    account: opts.account,
    family: 'agy',
    ...(cwd ? { cwd } : {}),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ORCA_INTENT_TTL_MS).toISOString(),
  }
  const stamp = String(now.getTime()).padStart(14, '0')
  const path = join(dir, `blank-${stamp}-${randomBytes(4).toString('hex')}.json`)
  await writeFileAtomic(path, `${JSON.stringify(intent)}\n`, 0o600)
  return { path }
}

export async function claimOrcaBlankLaunchIntent(
  stateDir: string,
  opts: { cwd?: string; now?: Date } = {},
): Promise<OrcaBlankLaunchIntent | null> {
  const dir = await ownedFolder(stateDir, [ORCA_CHAT_DIR, INTENTS_DIR], {
    create: false,
    private: true,
  }).catch(() => null)
  if (!dir) return null
  const nowMs = (opts.now ?? new Date()).getTime()
  const wantedCwd = await normalizeIntentCwd(opts.cwd)
  const names = (await readdir(dir).catch(() => [] as string[]))
    .filter((n) => /^blank-\d+-[a-f0-9]+\.json$/.test(n))
    .sort()
  const wildcardMatches: string[] = []
  for (const name of names) {
    const file = join(dir, name)
    const peek = await readPrivateBlankIntent(file)
    if (!peek) continue
    if (nowMs > Date.parse(peek.expiresAt)) {
      await unlink(file).catch(() => {})
      continue
    }
    if (wantedCwd) {
      if (peek.cwd === wantedCwd) {
        const claimed = await tryClaimBlankIntentFile(file, nowMs)
        if (claimed) return claimed
      } else if (!peek.cwd) {
        wildcardMatches.push(file)
      }
    } else {
      const claimed = await tryClaimBlankIntentFile(file, nowMs)
      if (claimed) return claimed
    }
  }
  for (const file of wildcardMatches) {
    const claimed = await tryClaimBlankIntentFile(file, nowMs)
    if (claimed) return claimed
  }
  return null
}

export function normalizeIntentPrompt(prompt: string): string {
  return prompt.replace(/\r\n/g, '\n').trim()
}

function prefixHashes(normalized: string): string[] {
  const out: string[] = []
  for (let len = INTENT_PREFIX_LEN; len <= normalized.length && out.length < INTENT_PREFIXES; len *= 2)
    out.push(sha256(normalized.slice(0, len)))
  return out
}

async function pruneExpiredIntents(dir: string, nowMs: number): Promise<void> {
  const names = await readdir(dir).catch(() => [] as string[])
  const uid = process.getuid?.()
  for (const name of names) {
    if (!name.endsWith('.json') && !name.includes('.claimed.')) continue
    const file = join(dir, name)
    try {
      const st = await lstat(file)
      if (!st.isFile() || (uid !== undefined && st.uid !== uid)) continue
      if (nowMs - st.mtimeMs > ORCA_INTENT_TTL_MS * 2) await unlink(file).catch(() => {})
    } catch {
      // WHY: another process may have claimed or unlinked the file concurrently (ADR-0098).
    }
  }
}

export async function writeOrcaChatIntent(
  stateDir: string,
  opts: { account: string; prompt: string; aiTask?: boolean; now?: Date },
): Promise<{ path: string; hash: string }> {
  const normalized = normalizeIntentPrompt(opts.prompt)
  if (!normalized || !ACCOUNT_REF.test(opts.account)) {
    throw new Error('Invalid Orca Chat launch intent')
  }
  const dir = await ownedFolder(stateDir, [ORCA_CHAT_DIR, INTENTS_DIR], { create: true, private: true })
  if (!dir) throw new Error('Cannot open private Orca Chat intent directory')
  const now = opts.now ?? new Date()
  await pruneExpiredIntents(dir, now.getTime())
  const promptHash = sha256(normalized)
  const intent: OrcaChatIntent = {
    version: 1,
    account: opts.account,
    family: 'agy',
    promptHash,
    prefixes: prefixHashes(normalized),
    aiTask: Boolean(opts.aiTask),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ORCA_INTENT_TTL_MS).toISOString(),
  }
  // WHY: two tasks may have the same words, and each keeps its own Account.
  const path = join(dir, `${promptHash}-${randomBytes(4).toString('hex')}.json`)
  await writeFileAtomic(path, `${JSON.stringify(intent)}\n`, 0o600)
  return { path, hash: promptHash }
}

export async function removeOrcaChatIntent(intentPath: string | undefined): Promise<void> {
  if (!intentPath) return
  await unlink(intentPath).catch(() => {})
}

function parseIntent(raw: string): OrcaChatIntent | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const o = parsed as Record<string, unknown>
  if (o.version !== 1 || o.family !== 'agy') return null
  if (typeof o.account !== 'string' || !ACCOUNT_REF.test(o.account)) return null
  if (typeof o.promptHash !== 'string' || !/^[a-f0-9]{64}$/.test(o.promptHash)) return null
  if (typeof o.createdAt !== 'string' || Number.isNaN(Date.parse(o.createdAt))) return null
  if (typeof o.expiresAt !== 'string' || Number.isNaN(Date.parse(o.expiresAt))) return null
  return {
    version: 1,
    account: o.account,
    family: 'agy',
    promptHash: o.promptHash,
    prefixes: Array.isArray(o.prefixes) ? o.prefixes.filter((p) => typeof p === 'string') : [],
    aiTask: o.aiTask === true,
    createdAt: o.createdAt,
    expiresAt: o.expiresAt,
  }
}

async function readPrivateIntent(file: string): Promise<OrcaChatIntent | null> {
  const res = await readRegularFile(file, {
    maxBytes: MAX_INTENT_BYTES,
    checkOwner: true,
    privateMode: true,
    encoding: 'utf8',
  })
  return res.ok ? parseIntent(res.data) : null
}

/** WHY: when Orca cannot tell a Chat's prompt, an AI Task still waiting for its Chat may be this one (ADR-0166). */
export async function aiTaskIntentWaits(stateDir: string, now: Date): Promise<boolean> {
  const dir = await ownedFolder(stateDir, [ORCA_CHAT_DIR, INTENTS_DIR], {
    create: false,
    private: true,
  }).catch(() => null)
  const names = dir ? await readdir(dir).catch(() => [] as string[]) : []
  for (const name of names) {
    if (!INTENT_FILE.test(name)) continue
    const intent = await readPrivateIntent(join(dir!, name))
    if (intent?.aiTask && now.getTime() <= Date.parse(intent.expiresAt)) return true
  }
  return false
}

async function tryClaimIntentFile(file: string, nowMs: number): Promise<OrcaChatIntent | null> {
  const st = await lstat(file).catch(() => null)
  const uid = process.getuid?.()
  if (!st?.isFile() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o077) !== 0) return null
  const claimed = `${file}.claimed.${process.pid}.${randomBytes(4).toString('hex')}`
  try {
    await rename(file, claimed)
  } catch {
    return null
  }
  try {
    const intent = await readPrivateIntent(claimed)
    if (!intent) return null
    if (nowMs > Date.parse(intent.expiresAt)) return null
    return intent
  } finally {
    await unlink(claimed).catch(() => {})
  }
}

/**
 * WHY: atomically claims a one-shot prompt-hash launch intent in `agy-shim` so concurrent manual `+ New Chat`
 * clicks cannot steal the account selected by `sideby ask` or `sideby history open` (ADR-0098). `keep` runs before the
 * intent is taken, so nothing is lost when it cannot be saved, and `lost` when another Chat was faster. Where several launches fit the prompt equally well none is
 * taken (`shared`), or another Chat would find its own gone (ADR-0166).
 */
export async function claimOrcaChatIntent(
  stateDir: string,
  promptText: string,
  opts: {
    shortened?: boolean
    now?: Date
    keep?: (choice: OrcaChatChoice) => Promise<boolean>
    lost?: () => Promise<void>
  } = {},
): Promise<(OrcaChatChoice & { shared?: true }) | null> {
  const normalized = normalizeIntentPrompt(promptText)
  if (!normalized) return null
  const dir = await ownedFolder(stateDir, [ORCA_CHAT_DIR, INTENTS_DIR], {
    create: false,
    private: true,
  }).catch(() => null)
  if (!dir) return null
  const nowMs = (opts.now ?? new Date()).getTime()
  const waiting: { file: string; intent: OrcaChatIntent }[] = []
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (!INTENT_FILE.test(name)) continue
    const file = join(dir, name)
    const intent = await readPrivateIntent(file)
    if (intent && nowMs <= Date.parse(intent.expiresAt)) waiting.push({ file, intent })
  }
  const exactHash = sha256(normalized)
  let fits = opts.shortened ? [] : waiting.filter((w) => w.intent.promptHash === exactHash)
  // WHY: Orca cuts the middle out of a long prompt, so only what stands before its mark is the prompt's own beginning,
  // and the longest beginning that still fits tells the tasks apart.
  const seen = opts.shortened ? prefixHashes(uncutBeginning(normalized)) : []
  for (let i = seen.length - 1; i >= 0 && !fits.length; i--)
    fits = waiting.filter((w) => w.intent.prefixes[i] === seen[i])
  const first = fits[0]
  if (!first) return null
  if (fits.length > 1) {
    const same = fits.every((w) => w.intent.account === first.intent.account)
    return {
      ...(same ? { account: first.intent.account } : {}),
      aiTask: fits.some((w) => w.intent.aiTask),
      shared: true,
    }
  }
  const { account, aiTask } = first.intent
  if (opts.keep && !(await opts.keep({ account, aiTask }))) return null
  if (await tryClaimIntentFile(first.file, nowMs)) return { account, aiTask }
  // WHY: an intent that is still there was not taken by another Chat: it could not be moved, and may be an AI Task.
  if (await lstat(first.file).catch(() => null))
    throw new Error(`cannot take the launch intent ${first.file}`)
  await opts.lost?.()
  return null
}

const CUT_MARK = '[Orca: middle omitted]'

function uncutBeginning(shown: string): string {
  const at = shown.indexOf(CUT_MARK)
  return at < 0 ? shown.slice(0, INTENT_PREFIX_LEN) : shown.slice(0, at).trimEnd()
}

export async function resolveOrcaWorktree(
  orcaBin: string,
  exec: ReturnType<typeof depsFor>['exec'],
  opts: {
    cwd?: string
    preferCwd?: boolean
    exact?: boolean
    folder?: boolean
    platform: NodeJS.Platform
    wslDistro?: string
  },
): Promise<{
  selector: string
  environment?: string
  fallback: boolean
  path?: string
  displayName?: string
} | null> {
  if (opts.platform === 'linux') {
    const resolved = await resolveOrcaWslWorktree(orcaBin, exec, {
      ...(opts.wslDistro ? { wslDistro: opts.wslDistro } : {}),
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
      ...(opts.preferCwd !== undefined ? { preferCwd: opts.preferCwd } : {}),
      ...(opts.exact ? { exact: true } : {}),
      ...(opts.folder ? { folder: true } : {}),
    })
    return resolved
      ? {
          selector: resolved.selector,
          ...(resolved.environment ? { environment: resolved.environment } : {}),
          fallback: resolved.fallback,
          ...(opts.cwd && resolved.path && !resolved.fallback ? { path: resolved.path } : {}),
        }
      : null
  }
  try {
    const r = await exec(orcaBin, ['worktree', 'list', '--json'])
    const parsed = r.code === 0 ? parseOrcaWorktreeList(r.stdout) : null
    // WHY: background services (launchd, detached Panel) run with cwd outside any Orca workspace, where
    // `--worktree active` fails with `selector_not_found`; picking the most recently active worktree works everywhere.
    const picked = parsed ? await pickLocalPosixWorktree(parsed.worktrees, opts) : null
    return picked ?? { selector: 'active', fallback: Boolean(opts.cwd && opts.preferCwd) }
  } catch {
    return { selector: 'active', fallback: Boolean(opts.cwd && opts.preferCwd) }
  }
}

export type OrcaChatLaunchFailureReason =
  'unsupported-platform' | 'not-installed' | 'orca-managed-conflict' | 'orca-shim-inactive' | 'failed'

export type OrcaChatLaunchResult =
  | { ok: true; orcaSessionId?: string; worktree: string; worktreeFallback: boolean }
  | { ok: false; reason: OrcaChatLaunchFailureReason; detail: string }

function parseLaunchOutcome(
  stdout: string,
  exitCode: number,
): {
  ok: boolean
  kind?: string
  orcaSessionId?: string
  errorCode?: string
  errorMessage?: string
} {
  try {
    const parsed = JSON.parse(stdout) as {
      ok?: unknown
      error?: { code?: unknown; message?: unknown }
      result?: {
        outcome?: { kind?: unknown; handle?: unknown; sessionId?: unknown }
        receipt?: { detail?: unknown }
        launch?: {
          outcome?: { kind?: unknown; handle?: unknown; sessionId?: unknown }
          receipt?: { detail?: unknown }
        }
      }
    }
    if (exitCode !== 0 || parsed?.ok !== true) {
      const code = typeof parsed?.error?.code === 'string' ? parsed.error.code : undefined
      const msg = typeof parsed?.error?.message === 'string' ? parsed.error.message : undefined
      return { ok: false, ...(code ? { errorCode: code } : {}), ...(msg ? { errorMessage: msg } : {}) }
    }
    // WHY: `orca agent launch --json` puts `outcome` directly on `result`, whereas `worktree create --agent` nests it under `result.launch`.
    const outcome = parsed.result?.outcome ?? parsed.result?.launch?.outcome
    const kind = typeof outcome?.kind === 'string' ? outcome.kind : undefined
    const rawId =
      typeof outcome?.sessionId === 'string'
        ? outcome.sessionId
        : typeof outcome?.handle === 'string'
          ? outcome.handle
          : undefined
    const orcaSessionId = normalizeOrcaSessionId(rawId)
    return { ok: true, ...(kind ? { kind } : {}), ...(orcaSessionId ? { orcaSessionId } : {}) }
  } catch {
    return { ok: false }
  }
}

/** WHY: once Orca names the Chat, its id says which launch it is for certain; the prompt's hash is only needed before. */
export async function keepChoiceForChat(
  stateDir: string,
  orcaSessionId: string,
  intentPath: string,
  choice: OrcaChatChoice,
): Promise<void> {
  const bound = () => readOrcaChatBinding(stateDir, orcaSessionId, 'agy').catch(() => null)
  // WHY: the shim drops its guess once a session is accepted. A Chat with an Account and a guess was given that Account by
  // the user before any start went through, and is still an AI Task.
  const before = await bound()
  if (before && !(await readOrcaChatChoice(stateDir, orcaSessionId))) return removeOrcaChatIntent(intentPath)
  try {
    await writeOrcaChatChoice(stateDir, orcaSessionId, choice)
  } catch {
    return
  }
  await removeOrcaChatIntent(intentPath)
  if (!before && (await bound())) await dropOrcaChatChoice(stateDir, orcaSessionId)
}

export async function launchAgyInOrcaChat(
  rt: Runtime,
  opts: {
    account: Pick<Account, 'ref' | 'family' | 'isMain'>
    prompt: string
    cwd?: string
    preferCwd?: boolean
    aiTask?: boolean
    installed: readonly InstalledTerminal[]
  },
): Promise<OrcaChatLaunchResult> {
  const deps = depsFor(rt)
  const platform = deps.platform
  if (platform !== 'darwin' && !(platform === 'linux' && deps.wslMount)) {
    return {
      ok: false,
      reason: 'unsupported-platform',
      detail: 'Orca Chat launch is available on macOS and WSL only; use terminal mode instead.',
    }
  }
  const orcaInstalled = opts.installed.find((t) => t.id === 'orca')
  if (!orcaInstalled) {
    return {
      ok: false,
      reason: 'not-installed',
      detail: 'Install Orca or choose another terminal in Settings.',
    }
  }
  const status = await rt.orcaStatus()
  if (status.orca.managedActive) {
    return {
      ok: false,
      reason: 'orca-managed-conflict',
      detail:
        'Orca native Antigravity account switching is active; turn it off in Orca Settings > AI Provider Accounts, or switch to Terminal mode (`sideby orca surface terminal --yes`).',
    }
  }
  if (!opts.account.isMain && !status.shim.active) {
    return {
      ok: false,
      reason: 'orca-shim-inactive',
      detail: `To open ${opts.account.ref} in Orca Chat, run \`sideby orca setup --yes\` and restart Orca; or switch to Terminal mode (\`--surface terminal\`).`,
    }
  }

  const orcaBin =
    orcaInstalled.executable ?? (await findOrcaBin(rt.env)) ?? (platform === 'linux' ? 'orca.exe' : 'orca')
  const distro = platform === 'linux' ? await wslDistro(rt.env, deps.exec) : undefined
  const wt = await resolveOrcaWorktree(orcaBin, deps.exec, {
    ...(opts.cwd ? { cwd: opts.cwd } : {}),
    ...(opts.preferCwd !== undefined ? { preferCwd: opts.preferCwd } : {}),
    platform,
    ...(distro ? { wslDistro: distro } : {}),
  })
  if (!wt) {
    return {
      ok: false,
      reason: 'failed',
      detail:
        'Orca has no project open from this WSL distribution; open one in Orca, or switch to Terminal mode.',
    }
  }

  // WHY: write a one-shot prompt-hash intent whenever the shim is active (including `agy:main` so a pinned
  // `config.orca.target` cannot hijack a requested `agy:main` launch, ADR-0098).
  let intentPath: string | undefined
  const folder = (await rt.accounts()).find((a) => a.ref === opts.account.ref)?.dir
  const gen = folder && (await accountGeneration(folder))
  if (status.shim.active) {
    const written = await writeOrcaChatIntent(rt.paths.stateDir, {
      account: opts.account.ref,
      prompt: opts.prompt,
      aiTask: Boolean(opts.aiTask),
      now: rt.readContext().now,
    })
    intentPath = written.path
  }

  try {
    const args = [
      'agent',
      'launch',
      ...(wt.environment ? ['--environment', wt.environment] : []),
      '--agent',
      'antigravity',
      '--surface',
      'chat',
      '--worktree',
      wt.selector,
      `--prompt=${opts.prompt}`,
      '--focus',
      '--json',
    ]
    const res = await deps.exec(orcaBin, args)
    const parsed = parseLaunchOutcome(res.stdout, res.code)
    if (!parsed.ok) {
      await removeOrcaChatIntent(intentPath)
      return {
        ok: false,
        reason: 'failed',
        detail:
          'Could not open an Antigravity Chat in Orca; make sure Orca is running with an open workspace, or switch to Terminal mode.',
      }
    }
    if (parsed.kind && parsed.kind !== 'structured') {
      await removeOrcaChatIntent(intentPath)
      return {
        ok: false,
        reason: 'failed',
        detail:
          'Orca could not open Antigravity in Chat mode here and fell back to a terminal; check Orca Chat settings or use Terminal mode.',
      }
    }
    if (intentPath && parsed.orcaSessionId)
      await keepChoiceForChat(rt.paths.stateDir, parsed.orcaSessionId, intentPath, {
        account: opts.account.ref,
        aiTask: Boolean(opts.aiTask),
        ...(gen ? { accountGen: gen } : {}),
      })
    const bundleId = TERMINALS.find((t) => t.id === 'orca')?.bundleId
    if (platform === 'darwin' && bundleId) {
      await deps.exec('/usr/bin/open', ['-b', bundleId]).catch(() => undefined)
    }
    return {
      ok: true,
      ...(parsed.orcaSessionId ? { orcaSessionId: parsed.orcaSessionId } : {}),
      worktree: wt.selector,
      worktreeFallback: wt.fallback,
    }
  } catch {
    await removeOrcaChatIntent(intentPath)
    return {
      ok: false,
      reason: 'failed',
      detail: 'Could not reach Orca to open Antigravity Chat; open Orca and try again, or use Terminal mode.',
    }
  }
}

export type OrcaBlankChatLaunchFailureReason =
  | OrcaChatLaunchFailureReason
  | 'account-not-found'
  | 'account-disabled'
  | 'account-signed-out'
  | 'no-eligible-account'
  | 'no-workspace'
  | 'chat-unavailable'
  | 'binding-failed'

export type OrcaBlankChatLaunchResult =
  | {
      ok: true
      account: string
      accountLabel: string
      defaultMode: 'auto' | 'pinned'
      defaultLabel: string
      worktree: string
      worktreeName?: string
      workspaceLabel?: string
      worktreeFallback: boolean
      orcaSessionId?: string
    }
  | {
      ok: false
      reason: OrcaBlankChatLaunchFailureReason
      detail: string
    }

const NO_WORKSPACE_CODES = new Set(['selector_not_found', 'no_workspace', 'worktree_not_found', 'not_found'])

export async function launchBlankAgyInOrcaChat(
  rt: Runtime,
  opts: {
    account?: string
    cwd?: string
    worktree?: string
    workspaceName?: string
    installed?: readonly InstalledTerminal[]
    /** ADR-0153: only in the workspace of `cwd`, never in the one used last. */
    exact?: boolean
    /** ADR-0153: with `exact`, `cwd` is itself a folder workspace, also when a listed worktree holds it. */
    folder?: boolean
    signal?: AbortSignal
  } = {},
): Promise<OrcaBlankChatLaunchResult> {
  const deps = depsFor(rt)
  const platform = deps.platform
  if (platform !== 'darwin' && !(platform === 'linux' && deps.wslMount)) {
    return {
      ok: false,
      reason: 'unsupported-platform',
      detail: 'Orca Chat launch is available on macOS and WSL only.',
    }
  }
  const installed =
    opts.installed ?? (await installedTerminals({ ...deps, home: rt.paths.home, env: rt.env }))
  const orcaInstalled = installed.find((t) => t.id === 'orca')
  if (!orcaInstalled) {
    return {
      ok: false,
      reason: 'not-installed',
      detail: 'Orca is not installed on this machine.',
    }
  }

  const [chats, allAccounts, status] = await Promise.all([
    rt.orcaResolveChats([]),
    rt.accounts(),
    rt.orcaStatus(),
  ])
  const agyAccounts = allAccounts.filter((a) => a.family === 'agy')
  const defaultMode = chats.target.mode
  const defaultLabel = chats.target.resolvedLabel ?? chats.target.account ?? 'Auto'

  const requested = opts.account?.trim()
  let chosen: Account | undefined
  if (requested && requested !== 'auto') {
    try {
      const resolved = await rt.resolve(requested)
      if (resolved.family !== 'agy') {
        return {
          ok: false,
          reason: 'account-not-found',
          detail: `${requested} is not an Antigravity account.`,
        }
      }
      chosen = resolved
    } catch {
      return {
        ok: false,
        reason: 'account-not-found',
        detail: `Antigravity account ${requested} was not found.`,
      }
    }
    const opt = chats.options.find((o) => o.ref === chosen!.ref)
    if (opt?.disabled || opt?.state === 'disabled') {
      return {
        ok: false,
        reason: 'account-disabled',
        detail: `${chosen.ref} is disabled; enable it with \`sideby enable ${chosen.ref}\` first.`,
      }
    }
    if (opt?.state === 'signed-out') {
      return {
        ok: false,
        reason: 'account-signed-out',
        detail: `${chosen.ref} is signed out; sign in with \`sideby login ${chosen.ref}\` first.`,
      }
    }
  } else {
    const main = agyAccounts.find((a) => a.isMain)?.ref
    const fallback = chats.target.resolvedAccount
    const pickedRef =
      requested !== 'auto'
        ? fallback
        : (chats.options.find((o) => o.autoPicked)?.ref ??
          // ADR-0166: a pinned `agy:main` that Orca found signed out is no answer to Auto.
          (chats.chatAgySignedOut === true && fallback === main
            ? chats.options.find((o) => o.ref && o.ref !== main && !o.disabled && o.state !== 'signed-out')
                ?.ref
            : fallback))
    chosen = pickedRef ? agyAccounts.find((a) => a.ref === pickedRef) : undefined
    const opt = chosen ? chats.options.find((o) => o.ref === chosen!.ref) : undefined
    if (!chosen || opt?.disabled || opt?.state === 'disabled' || opt?.state === 'signed-out') {
      return {
        ok: false,
        reason: 'no-eligible-account',
        detail: 'No signed-in Antigravity account is available; sign in with `sideby login agy:main` first.',
      }
    }
  }

  if (status.orca.managedActive) {
    return {
      ok: false,
      reason: 'orca-managed-conflict',
      detail:
        'Orca native Antigravity account switching is active; turn it off in Orca Settings > AI Provider Accounts so sideby can route this Chat.',
    }
  }
  if (!chosen.isMain && !status.shim.active) {
    return {
      ok: false,
      reason: 'orca-shim-inactive',
      detail: `Run \`sideby orca setup --yes\` and restart Orca before opening ${chosen.ref} in Orca Chat.`,
    }
  }

  const orcaBin =
    orcaInstalled.executable ?? (await findOrcaBin(rt.env)) ?? (platform === 'linux' ? 'orca.exe' : 'orca')
  const distro = platform === 'linux' ? await wslDistro(rt.env, deps.exec) : undefined
  const explicitWorktree = opts.worktree?.trim()
  const explicitCwd = opts.cwd?.trim()
  let selector: string
  let environment: string | undefined
  let worktreeFallback = false
  let intentCwd: string | undefined = explicitCwd
  let worktreeName: string | undefined = opts.workspaceName?.trim() || undefined

  if (explicitWorktree && !explicitWorktree.startsWith('-')) {
    selector = explicitWorktree
    worktreeName ??= explicitCwd ? basename(explicitCwd) : undefined
  } else {
    const wt = await resolveOrcaWorktree(orcaBin, deps.exec, {
      ...(explicitCwd ? { cwd: explicitCwd, preferCwd: true } : {}),
      ...(opts.exact ? { exact: true } : {}),
      ...(opts.exact && opts.folder ? { folder: true } : {}),
      platform,
      ...(distro ? { wslDistro: distro } : {}),
    })
    if (!wt) {
      return {
        ok: false,
        reason: 'no-workspace',
        detail: opts.exact
          ? 'Orca has no workspace open for this folder; open it in Orca first, then try again.'
          : 'No Orca workspace is open; open a repository or folder workspace in Orca first.',
      }
    }
    if (explicitCwd && (wt.fallback || opts.folder) && platform !== 'linux') {
      // WHY: Folder Workspaces do not appear in `orca worktree list`; target them directly via `path:<cwd>`
      // instead of silently launching in a different repository's worktree.
      selector = `path:${explicitCwd}`
      worktreeFallback = false
      intentCwd = explicitCwd
      worktreeName ??= basename(explicitCwd)
    } else {
      selector = wt.selector
      environment = wt.environment
      worktreeFallback = wt.fallback
      intentCwd = wt.path ?? explicitCwd
      worktreeName ??= wt.displayName ?? (intentCwd ? basename(intentCwd) : undefined)
    }
  }

  const cancelled = {
    ok: false,
    reason: 'failed',
    detail: 'Cancelled before anything opened; try again.',
  } as const
  if (opts.signal?.aborted) return cancelled
  let intentPath: string | undefined
  if (status.shim.active) {
    const written = await writeOrcaBlankLaunchIntent(rt.paths.stateDir, {
      account: chosen.ref,
      ...(intentCwd ? { cwd: intentCwd } : {}),
      now: rt.readContext().now,
    })
    intentPath = written.path
    if (opts.signal?.aborted) {
      await removeOrcaChatIntent(intentPath)
      return cancelled
    }
  }

  const labelOf = (ref: string) => chats.options.find((o) => o.ref === ref)?.label ?? ref

  try {
    const args = [
      'agent',
      'launch',
      ...(environment ? ['--environment', environment] : []),
      '--agent',
      'antigravity',
      '--surface',
      'chat',
      '--worktree',
      selector,
      '--focus',
      '--json',
    ]
    const res = await deps.exec(orcaBin, args)
    const parsed = parseLaunchOutcome(res.stdout, res.code)
    if (!parsed.ok) {
      await removeOrcaChatIntent(intentPath)
      const isNoWs =
        (parsed.errorCode && NO_WORKSPACE_CODES.has(parsed.errorCode)) ||
        /no.*workspace|selector_not_found|worktree.*not found/i.test(parsed.errorMessage ?? '')
      if (isNoWs) {
        return {
          ok: false,
          reason: 'no-workspace',
          detail:
            parsed.errorMessage ||
            'No active workspace or folder is open in Orca; open one first and try again.',
        }
      }
      return {
        ok: false,
        reason: 'failed',
        detail:
          parsed.errorMessage ||
          'Could not open an Antigravity Chat in Orca; make sure Orca is running with an open workspace.',
      }
    }
    if (parsed.kind && parsed.kind !== 'structured') {
      await removeOrcaChatIntent(intentPath)
      return {
        ok: false,
        reason: 'chat-unavailable',
        detail:
          'Orca could not open Antigravity in Chat mode for this workspace and fell back to a terminal.',
      }
    }
    // WHY: another new Chat may have taken the intent first, and then this one is already bound to the default account:
    // the answer names the account that Chat really has.
    let account = chosen.ref
    if (parsed.orcaSessionId) {
      const bound = await bindOrcaChatIfAbsent(
        rt.paths.stateDir,
        parsed.orcaSessionId,
        chosen,
        'agy',
        rt.readContext().now,
        {
          origin: 'shim',
          replaceIfMissingFor: agyAccounts,
        },
      ).catch(() => undefined)
      account = bound?.ok
        ? bound.binding.account
        : ((await readOrcaChatBinding(rt.paths.stateDir, parsed.orcaSessionId, 'agy').catch(() => null)) ??
          account)
    }
    return {
      ok: true,
      account,
      accountLabel: labelOf(account),
      defaultMode,
      defaultLabel,
      worktree: selector,
      ...(worktreeName ? { worktreeName, workspaceLabel: worktreeName } : {}),
      worktreeFallback,
      ...(parsed.orcaSessionId ? { orcaSessionId: parsed.orcaSessionId } : {}),
    }
  } catch {
    await removeOrcaChatIntent(intentPath)
    return {
      ok: false,
      reason: 'failed',
      detail: 'Could not reach Orca to open Antigravity Chat; open Orca and try again.',
    }
  }
}
