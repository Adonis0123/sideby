// WHY: on-demand persistent Host title lookup for pre-ADR-0121 chains without `chain.json.title` and for
// resumed handed-over sessions, kept separate from `session-handoffs.ts` so the pure chain-query module pulls
// in no family readers (ADR-0121).
import type { Dirent } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { claudeTranscript, claudeTranscriptTitle } from '../families/claude/live-sessions.ts'
import { codexSessionTitle } from '../families/codex/live-sessions.ts'
import { grokSessionTitle } from '../families/grok/live-sessions.ts'
import { optionValue } from '../families/shared/handoff-args.ts'
import type { Account } from '../types.ts'
import { lstatOrNull, realpathOrNull } from './fs-safe.ts'
import { isHandoffBoilerplatePrompt, type LiveTitleSource, safeArgTitle } from './handoff-title.ts'
import { isInside } from './live-sessions-procs.ts'
import {
  chainTitleFor,
  earliestAncestorHop,
  type HandoffChain,
  type HandoffHop,
  injectedTitleFor,
  readHandoffChains,
  withHandoffs,
} from './session-handoffs.ts'

export type AccountsSource = readonly Account[] | (() => Promise<readonly Account[]>)

const SAFE_SESSION_ID = /^[A-Za-z0-9._-]+$/
const SUPPORTED_FAMILIES = new Set(['claude', 'codex', 'grok'])

/** WHY: session ids read from chain files must never inject path separators or dot segments (ADR-0121). */
export function safeSessionId(id: string | undefined): id is string {
  return typeof id === 'string' && SAFE_SESSION_ID.test(id) && id !== '.' && id !== '..'
}

/**
 * WHY: verifies a transcript path before reading it — must be a real regular file (never a symlink) inside the
 * owning Account's own session directory, so a writable chain folder cannot redirect the parent process (ADR-0121).
 */
export async function safeAccountTranscript(
  account: Account,
  candidate: string | undefined,
): Promise<string | undefined> {
  if (!candidate) return undefined
  const st = await lstatOrNull(candidate)
  if (!st || st.isSymbolicLink() || !st.isFile()) return undefined
  const root =
    account.family === 'claude'
      ? join(account.dir, 'projects')
      : account.family === 'codex' || account.family === 'grok' || account.family === 'pi'
        ? join(account.dir, 'sessions')
        : account.dir
  const [realRoot, realFile] = await Promise.all([realpathOrNull(root), realpathOrNull(candidate)])
  if (!realRoot || !realFile || !isInside(realRoot, realFile)) return undefined
  return realFile
}

function sanitizeHopTitle(raw: string | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined
  // WHY: check boilerplate before `safeArgTitle` clips to 80 chars, since full handoff prompts exceed 80 chars (ADR-0121).
  const one = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!one || isHandoffBoilerplatePrompt(one)) return undefined
  return safeArgTitle(raw).title
}

function orderedAccounts(accounts: readonly Account[], ref: string | undefined): Account[] {
  const supported = accounts.filter((a) => SUPPORTED_FAMILIES.has(a.family))
  if (!ref) return supported
  const exact = supported.find((a) => a.ref === ref)
  const colon = ref.indexOf(':')
  const family = colon > 0 ? ref.slice(0, colon) : ''
  const sameFamily = SUPPORTED_FAMILIES.has(family)
    ? supported.filter((a) => a.family === family && a.ref !== ref)
    : []
  // WHY: keep other supported families as a last fallback so a cross-family chain whose hop 0 missed writing
  // `run-*.json` still matches its real owning Account under `safeAccountTranscript` (ADR-0121).
  const rest = supported.filter((a) => a.ref !== ref && a.family !== family)
  return [...(exact ? [exact] : []), ...sameFamily, ...rest]
}

async function loadAccounts(source: AccountsSource): Promise<readonly Account[]> {
  return typeof source === 'function' ? await source() : source
}

async function findClaudeTranscriptById(
  account: Account,
  sessionId: string,
  cwd?: string,
): Promise<string | undefined> {
  if (cwd) {
    const direct = await safeAccountTranscript(account, claudeTranscript(account.dir, cwd, sessionId))
    if (direct) return direct
  }
  const projectsDir = join(account.dir, 'projects')
  let dirs: Dirent[]
  try {
    dirs = await readdir(projectsDir, { withFileTypes: true })
  } catch {
    return undefined
  }
  for (const entry of dirs) {
    // WHY: Dirent.isDirectory() returns false for symlinks, keeping traversal inside real project buckets (ADR-0121).
    if (!entry.isDirectory()) continue
    const found = await safeAccountTranscript(account, join(projectsDir, entry.name, `${sessionId}.jsonl`))
    if (found) return found
  }
  return undefined
}

async function readTitleForAccount(
  account: Account,
  sessionId: string,
  cwd?: string,
  verifiedTranscript?: string,
): Promise<string | undefined> {
  if (account.family === 'claude') {
    const transcript = verifiedTranscript ?? (await findClaudeTranscriptById(account, sessionId, cwd))
    if (!transcript) return undefined
    const t = await claudeTranscriptTitle(transcript, undefined, { raw: true }).catch(
      (): { title?: string; fromUser: boolean } => ({ fromUser: false }),
    )
    return sanitizeHopTitle(t.title)
  }
  if (account.family === 'codex') {
    const raw = await codexSessionTitle(account.dir, sessionId).catch(() => undefined)
    return sanitizeHopTitle(raw)
  }
  if (account.family === 'grok') {
    const g = await grokSessionTitle(account.dir, cwd ?? '', sessionId, { raw: true }).catch(
      (): { title?: string } => ({}),
    )
    return sanitizeHopTitle(g.title)
  }
  return undefined
}

/**
 * WHY: reads the earliest ancestor hop's persistent Host title for pre-ADR-0121 chains without `chain.json.title`,
 * enforcing `safeAccountTranscript` no-symlink/containment checks and `safeArgTitle` filtering (never reading Briefs, ADR-0121).
 */
export async function readLegacyHopTitle(
  hop: HandoffHop,
  accounts: readonly Account[],
  cwd?: string,
): Promise<string | undefined> {
  const candidates = orderedAccounts(accounts, hop.accountRef)
  if (!candidates.length) return undefined
  if (hop.transcriptPath) {
    for (const account of candidates) {
      const verified = await safeAccountTranscript(account, hop.transcriptPath)
      if (!verified) continue
      const title = await readTitleForAccount(
        account,
        hop.sessionId,
        cwd,
        account.family === 'claude' ? verified : undefined,
      )
      if (title) return title
      // WHY: once the recorded transcript path matched its owning Account, do not probe unrelated Accounts (ADR-0121).
      return undefined
    }
    // WHY: if `transcriptPath` exists on disk but failed containment/symlink checks for every Account, refuse ID fallback (ADR-0121).
    if (await lstatOrNull(hop.transcriptPath)) return undefined
  }
  if (!safeSessionId(hop.sessionId)) return undefined
  for (const account of candidates) {
    const title = await readTitleForAccount(account, hop.sessionId, cwd)
    if (title) return title
  }
  return undefined
}

/**
 * WHY: resolves hop-0 persistent Host titles only for live handed-over sessions whose chains lack `chain.json.title`,
 * avoiding any extra disk I/O or `accounts()` scan for non-handed-over sessions or post-ADR-0121 chains (ADR-0121).
 */
export async function resolveLegacyChainTitles<
  T extends { sessionId: string; title?: string; titleFrom?: LiveTitleSource; cwd?: string },
>(
  chains: readonly HandoffChain[],
  sessions: readonly T[],
  accounts: AccountsSource,
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!chains.length || !sessions.length) return out
  const need: { sessionId: string; root: HandoffHop; cwd?: string }[] = []
  for (const s of sessions) {
    if (s.titleFrom === 'user') {
      const injected = injectedTitleFor(chains, s.sessionId)
      if (!injected || s.title !== injected) continue
    }
    if (chainTitleFor(chains, s.sessionId)) continue
    const root = earliestAncestorHop(chains, s.sessionId)
    if (root) need.push({ sessionId: s.sessionId, root, ...(s.cwd ? { cwd: s.cwd } : {}) })
  }
  if (!need.length) return out
  const list = await loadAccounts(accounts).catch(() => [] as readonly Account[])
  if (!list.length) return out
  const byRoot = new Map<string, Promise<string | undefined>>()
  await Promise.all(
    need.map(async ({ sessionId, root, cwd }) => {
      const key = `${root.sessionId}\0${root.transcriptPath ?? ''}\0${root.accountRef ?? ''}\0${cwd ?? ''}`
      let task = byRoot.get(key)
      if (!task) {
        task = readLegacyHopTitle(root, list, cwd).catch(() => undefined)
        byRoot.set(key, task)
      }
      const title = await task
      if (title) out.set(sessionId, title)
    }),
  )
  return out
}

/** WHY: applies `withHandoffs` with on-demand legacy hop-0 title resolution for pre-ADR-0121 chains (ADR-0121). */
export async function withResolvedHandoffs<T extends { sessionId: string }>(
  chains: readonly HandoffChain[],
  sessions: readonly T[],
  accounts: AccountsSource,
): Promise<(T & { handedOverFrom?: string[] })[]> {
  const fallback = await resolveLegacyChainTitles(
    chains,
    sessions as readonly (T & { title?: string; titleFrom?: LiveTitleSource; cwd?: string })[],
    accounts,
  )
  return withHandoffs(chains, sessions, fallback.size ? fallback : undefined)
}

export interface ResumedHandoffInfo {
  handedOver: boolean
  title?: string
  injectedTitle?: string
}

/**
 * WHY: tells `prepareLaunch`, `resumeLaunch` and `runWithHandoff` whether `sessionId` came from an earlier
 * Auto Handoff chain, returning its inherited canonical title (or legacy hop-0 title) and prior `injectedTitle`
 * so resumed tabs keep the task title and re-handoffs treat it as non-first-hop (ADR-0121).
 */
export async function resolveResumedHandoff(
  stateDir: string,
  sessionId: string | undefined,
  accounts: AccountsSource,
  cwd?: string,
  opts?: { excludeChainDir?: string; chains?: readonly HandoffChain[] },
): Promise<ResumedHandoffInfo> {
  if (!sessionId) return { handedOver: false }
  const allChains = opts?.chains ?? (await readHandoffChains(stateDir))
  const excludeName = opts?.excludeChainDir ? basename(opts.excludeChainDir) : undefined
  const chains = excludeName ? allChains.filter((c) => c.dirName !== excludeName) : allChains
  const root = earliestAncestorHop(chains, sessionId)
  const directChainTitle = chainTitleFor(chains, sessionId)
  if (!root && !directChainTitle) return { handedOver: false }
  const injectedTitle = injectedTitleFor(chains, sessionId)
  let title = directChainTitle
  if (!title && root) {
    const list = await loadAccounts(accounts).catch(() => [] as readonly Account[])
    if (list.length) title = await readLegacyHopTitle(root, list, cwd).catch(() => undefined)
  }
  return {
    handedOver: true,
    ...(title ? { title } : {}),
    ...(injectedTitle ? { injectedTitle } : {}),
  }
}

/** WHY: resolves the initial tab `handoffTitle` when launching a resumed session without an explicit `--name` (ADR-0121). */
export async function resumedLaunchTitle(
  stateDir: string,
  family: { id: string; resumedSession?: (args: readonly string[]) => string | undefined },
  args: readonly string[],
  accounts: AccountsSource,
  cwd = process.cwd(),
): Promise<string | undefined> {
  const resumedId = family.resumedSession?.(args)
  if (!resumedId) return undefined
  if ((family.id === 'claude' || family.id === 'pi') && optionValue(args, ['-n', '--name'])) return undefined
  const prior = await resolveResumedHandoff(stateDir, resumedId, accounts, cwd).catch(() => undefined)
  return prior?.title
}
