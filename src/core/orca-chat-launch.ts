// WHY: ADR-0098 one-shot prompt-hash launch intents and `orca agent launch --surface chat` launcher for `agy`
// AI Tasks and historical session continuations. Never stores raw prompt text on disk; enforces fail-closed
// account isolation before launching Orca Chat.
import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readdir, realpath, rename, unlink } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import type { Runtime } from '../runtime.ts'
import type { Account } from '../types.ts'
import { depsFor } from './desktop-app.ts'
import { ownedFolder, sha256, writeFileAtomic } from './fs-safe.ts'
import { findOrcaBin, normalizeOrcaSessionId } from './orca-chat.ts'
import { type InstalledTerminal, TERMINALS, wslDistro } from './terminal.ts'

const ORCA_CHAT_DIR = 'orca-chat'
const INTENTS_DIR = 'intents'
export const ORCA_INTENT_TTL_MS = 60_000
const INTENT_PREFIX_LEN = 120
const MAX_INTENT_BYTES = 4 * 1024
const ACCOUNT_REF = /^agy:[a-z0-9][a-z0-9-]*$/

export interface OrcaChatIntent {
  version: 1
  account: string
  family: 'agy'
  promptHash: string
  prefixHash?: string
  prefixLen?: number
  aiTask: boolean
  createdAt: string
  expiresAt: string
}

export function normalizeIntentPrompt(prompt: string): string {
  return prompt.replace(/\r\n/g, '\n').trim()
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
  const prefixLen = Math.min(INTENT_PREFIX_LEN, normalized.length)
  const intent: OrcaChatIntent = {
    version: 1,
    account: opts.account,
    family: 'agy',
    promptHash,
    ...(prefixLen >= INTENT_PREFIX_LEN
      ? { prefixHash: sha256(normalized.slice(0, INTENT_PREFIX_LEN)), prefixLen }
      : {}),
    aiTask: Boolean(opts.aiTask),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ORCA_INTENT_TTL_MS).toISOString(),
  }
  const path = join(dir, `${promptHash}.json`)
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
  const prefixHash =
    typeof o.prefixHash === 'string' && /^[a-f0-9]{64}$/.test(o.prefixHash) ? o.prefixHash : undefined
  const prefixLen =
    typeof o.prefixLen === 'number' && Number.isInteger(o.prefixLen) && o.prefixLen > 0
      ? o.prefixLen
      : undefined
  return {
    version: 1,
    account: o.account,
    family: 'agy',
    promptHash: o.promptHash,
    ...(prefixHash && prefixLen ? { prefixHash, prefixLen } : {}),
    aiTask: o.aiTask === true,
    createdAt: o.createdAt,
    expiresAt: o.expiresAt,
  }
}

async function readPrivateIntent(file: string): Promise<OrcaChatIntent | null> {
  let fh: Awaited<ReturnType<typeof open>> | undefined
  try {
    fh = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const st = await fh.stat()
    const uid = process.getuid?.()
    if (!st.isFile() || st.size > MAX_INTENT_BYTES) return null
    if (uid !== undefined && st.uid !== uid) return null
    if ((st.mode & 0o077) !== 0) return null
    return parseIntent(await fh.readFile('utf8'))
  } catch {
    return null
  } finally {
    await fh?.close().catch(() => {})
  }
}

async function tryClaimIntentFile(file: string, nowMs: number): Promise<OrcaChatIntent | null> {
  const st = await lstat(file).catch(() => null)
  const uid = process.getuid?.()
  if (!st || !st.isFile() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o077) !== 0) return null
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
 * clicks cannot steal the account selected by `sideby ask` or `sideby history open` (ADR-0098).
 */
export async function claimOrcaChatIntent(
  stateDir: string,
  promptText: string,
  opts: { shortened?: boolean; now?: Date } = {},
): Promise<OrcaChatIntent | null> {
  const normalized = normalizeIntentPrompt(promptText)
  if (!normalized) return null
  const dir = await ownedFolder(stateDir, [ORCA_CHAT_DIR, INTENTS_DIR], {
    create: false,
    private: true,
  }).catch(() => null)
  if (!dir) return null
  const nowMs = (opts.now ?? new Date()).getTime()
  const exactHash = sha256(normalized)
  const exact = await tryClaimIntentFile(join(dir, `${exactHash}.json`), nowMs)
  if (exact) return exact
  if (!opts.shortened || normalized.length < INTENT_PREFIX_LEN) return null
  const wantedPrefix = sha256(normalized.slice(0, INTENT_PREFIX_LEN))
  const names = await readdir(dir).catch(() => [] as string[])
  for (const name of names) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue
    const file = join(dir, name)
    const peek = await readPrivateIntent(file)
    if (!peek || nowMs > Date.parse(peek.expiresAt)) continue
    if (peek.prefixHash === wantedPrefix && peek.prefixLen === INTENT_PREFIX_LEN) {
      const claimed = await tryClaimIntentFile(file, nowMs)
      if (claimed) return claimed
    }
  }
  return null
}

function normPath(p: string): string {
  const r = resolve(p)
  return r.length > 1 ? r.replace(/\/+$/, '') : r
}

async function safeRealPath(p: string): Promise<string> {
  return normPath(await realpath(p).catch(() => p))
}

interface OrcaWorktreeEntry {
  id: string
  path: string
  lastActivityAt: number
}

async function listOrcaWorktrees(
  orcaBin: string,
  exec: ReturnType<typeof depsFor>['exec'],
): Promise<OrcaWorktreeEntry[]> {
  try {
    const r = await exec(orcaBin, ['worktree', 'list', '--json'])
    if (r.code !== 0) return []
    const parsed = JSON.parse(r.stdout) as { ok?: unknown; result?: { worktrees?: unknown } }
    if (parsed?.ok !== true || !Array.isArray(parsed.result?.worktrees)) return []
    const out: OrcaWorktreeEntry[] = []
    for (const w of parsed.result.worktrees) {
      if (!w || typeof w !== 'object') continue
      const o = w as { id?: unknown; path?: unknown; lastActivityAt?: unknown; isArchived?: unknown }
      if (o.isArchived === true) continue
      if (typeof o.id !== 'string' || !o.id || typeof o.path !== 'string' || !o.path) continue
      out.push({
        id: o.id,
        path: o.path,
        lastActivityAt: typeof o.lastActivityAt === 'number' ? o.lastActivityAt : 0,
      })
    }
    return out
  } catch {
    return []
  }
}

export async function resolveOrcaWorktree(
  orcaBin: string,
  exec: ReturnType<typeof depsFor>['exec'],
  opts: { cwd?: string; preferCwd?: boolean; platform: NodeJS.Platform; wslDistro?: string },
): Promise<{ selector: string; fallback: boolean } | null> {
  const worktrees = await listOrcaWorktrees(orcaBin, exec)
  if (opts.platform === 'linux') {
    if (!opts.wslDistro) return null
    const prefixes = [`\\\\wsl.localhost\\${opts.wslDistro}\\`, `\\\\wsl$\\${opts.wslDistro}\\`].map((p) =>
      p.toLowerCase(),
    )
    let best: OrcaWorktreeEntry | undefined
    for (const w of worktrees) {
      const lp = w.path.toLowerCase()
      if (!prefixes.some((p) => lp.startsWith(p))) continue
      if (!best || w.lastActivityAt > best.lastActivityAt) best = w
    }
    return best ? { selector: `id:${best.id}`, fallback: Boolean(opts.cwd && opts.preferCwd) } : null
  }
  const posixWorktrees = worktrees.filter((w) => w.path.startsWith('/'))
  if (opts.cwd && opts.preferCwd) {
    const target = await safeRealPath(opts.cwd)
    let best: { id: string; len: number } | undefined
    for (const w of posixWorktrees) {
      const wp = await safeRealPath(w.path)
      if (target === wp || target.startsWith(`${wp}${sep}`)) {
        if (!best || wp.length > best.len) best = { id: w.id, len: wp.length }
      }
    }
    if (best) return { selector: `id:${best.id}`, fallback: false }
  }
  // WHY: background services (launchd, detached Panel) run with cwd outside any Orca workspace, where
  // `--worktree active` fails with `selector_not_found`; picking the most recently active worktree works everywhere.
  let newest: OrcaWorktreeEntry | undefined
  for (const w of posixWorktrees) {
    if (!newest || w.lastActivityAt > newest.lastActivityAt) newest = w
  }
  if (newest) return { selector: `id:${newest.id}`, fallback: Boolean(opts.cwd && opts.preferCwd) }
  return { selector: 'active', fallback: Boolean(opts.cwd && opts.preferCwd) }
}

export type OrcaChatLaunchFailureReason =
  | 'unsupported-platform'
  | 'not-installed'
  | 'orca-managed-conflict'
  | 'orca-shim-inactive'
  | 'failed'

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
  errorMessage?: string
} {
  try {
    const parsed = JSON.parse(stdout) as {
      ok?: unknown
      error?: { message?: unknown }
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
      const msg = typeof parsed?.error?.message === 'string' ? parsed.error.message : undefined
      return { ok: false, ...(msg ? { errorMessage: msg } : {}) }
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
