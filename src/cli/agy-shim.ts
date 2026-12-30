// WHY: ADR-0096 internal ACP routing entrypoint invoked by `~/.local/share/sideby/shims/agy` for structured Orca
// `agy acp` Chats. Never reads stdin or runs blocking `/usage` probes; enforces fail-closed account isolation.
import { spawn } from 'node:child_process'
import { readdir, readlink } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import type { Io } from '../cli/commands.ts'
import { aliasesByAccount, discoverAccounts } from '../core/accounts.ts'
import {
  aiTaskPermissions,
  aliasArgs,
  aliasRefs,
  type Config,
  familyArgsOf,
  loadConfig,
} from '../core/config.ts'
import { isAccountDisabled, isFamilyDisabled } from '../core/disabled.ts'
import { lstatOrNull, realpathOrNull } from '../core/fs-safe.ts'
import { planHandoff } from '../core/handoff.ts'
import { accountEnv, launchCommand } from '../core/launch.ts'
import {
  findOrcaBin,
  normalizeOrcaSessionId,
  ORCA_AGENT_SESSION_VAR,
  ORCA_SHARED_SERVER_VAR,
  ORCA_STRUCTURED_VAR,
  parseOrcaAgentList,
  parseOrcaAgentRead,
  parseOrcaAgentShow,
} from '../core/orca-chat.ts'
import { bindOrcaChatIfAbsent, lookupOrcaChatBinding, readOrcaStoreMeta } from '../core/orca-chat-bindings.ts'
import { claimOrcaBlankLaunchIntent, claimOrcaChatIntent } from '../core/orca-chat-launch.ts'
import { isOrcaChatSwitchedToAgy } from '../core/orca-chat-record.ts'
import {
  findRealAgyBin,
  formatTaggedChatTitle,
  inspectOrcaAntigravity,
  type OrcaAntigravityState,
  type OrcaCommandRunner,
  tagOrcaChat,
} from '../core/orca-shim.ts'
import { resolvePaths } from '../core/paths.ts'
import { withPickRecords } from '../core/pick-records.ts'
import { takeoverLimits } from '../core/quota-levels.ts'
import { quotaStoreFile, readQuotaStore } from '../core/quota-store.ts'
import { agyFamily, agyLaunchDirProblem } from '../families/agy/index.ts'
import {
  AGY_FORCE_FILE_TOKEN_VAR,
  detectOrcaIsolatedSlotArgs,
  findAgyDirFlag,
  type OrcaIsolatedSlotArgs,
} from '../families/agy/layout.ts'
import { AGY_SKIP_VALUE_FLAGS, isAgyAcpLaunch } from '../families/agy/mod.ts'
import { AGY_DEFAULT_PICK_GROUP } from '../families/agy/quota.ts'
import { runBounded } from '../panel/orca.ts'
import type { Account, Env, QuotaResult } from '../types.ts'
import { type AcpBackendSpawner, runAgyAcpProxy } from './agy-acp-proxy.ts'

export type AgyShimSpawner = (bin: string, args: readonly string[], env: Env) => Promise<number>

export interface AgyShimDeps {
  env?: Env
  now?: () => Date
  spawnHost?: AgyShimSpawner
  inspectOrca?: { findBin?: (env: Env) => Promise<string | null>; run?: OrcaCommandRunner }
  liveSessions?: () => Promise<ReadonlyMap<string, number>>
  prepareLaunch?: (
    account: Account,
    rawArgs: readonly string[],
    opts: { aiTask?: boolean },
  ) => Promise<{ args: string[]; env: Env }>
  acpProxy?: {
    clientIn?: Readable
    clientOut?: Writable
    spawnBackend?: AcpBackendSpawner
  }
}

function defaultSpawnHost(bin: string, args: readonly string[], env: Env): Promise<number> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(bin, [...args], { env: env as NodeJS.ProcessEnv, stdio: 'inherit' })
    } catch {
      resolve(127)
      return
    }
    const forward = (sig: NodeJS.Signals) => {
      try {
        child.kill(sig)
      } catch {
        // ignore
      }
    }
    const onSigint = () => forward('SIGINT')
    const onSigterm = () => forward('SIGTERM')
    process.on('SIGINT', onSigint)
    process.on('SIGTERM', onSigterm)
    child.once('error', () => {
      process.off('SIGINT', onSigint)
      process.off('SIGTERM', onSigterm)
      resolve(127)
    })
    child.once('exit', (code, signal) => {
      process.off('SIGINT', onSigint)
      process.off('SIGTERM', onSigterm)
      if (signal) resolve(signal === 'SIGINT' ? 130 : 143)
      else resolve(code ?? 1)
    })
  })
}

async function cachedAgyState(
  stateDir: string,
  account: Account,
): Promise<{
  login: 'logged-in' | 'logged-out' | 'unknown'
  expired: boolean
  quota: QuotaResult
}> {
  const [login, store] = await Promise.all([
    agyFamily.loginState ? agyFamily.loginState(account) : Promise.resolve<'unknown'>('unknown'),
    readQuotaStore(quotaStoreFile(stateDir, 'agy', account.name)),
  ])
  const expiredAt = store?.loginExpiredAt ? Date.parse(store.loginExpiredAt) : Number.NaN
  const workingAt = store?.quota?.observedAt ? Date.parse(store.quota.observedAt) : Number.NaN
  const expired = Number.isFinite(expiredAt) && (!Number.isFinite(workingAt) || workingAt < expiredAt)
  const quota: QuotaResult = store?.quota
    ? { ...store.quota, fetched: true }
    : { status: 'unavailable', reason: 'no-session' }
  return { login, expired, quota }
}

const NEW_CHAT_TIMEOUT_MS = 2_500
const RESTORED_CHAT_STATES = new Set(['done', 'stopped', 'paused', 'error', 'failed'])

async function runOrcaInspectCmd(
  bin: string,
  args: readonly string[],
  env: Env,
  custom?: OrcaCommandRunner,
): Promise<{ exitCode: number; stdout: string } | null> {
  try {
    if (custom) return await custom(bin, args, NEW_CHAT_TIMEOUT_MS)
    return await runBounded(bin, [...args], env, { timeoutMs: NEW_CHAT_TIMEOUT_MS, graceMs: 250 })
  } catch {
    return null
  }
}

const MAX_AUTO_TAG_TITLE_CHARS = 60

function deriveInitialChatTitle(
  showTitle: string | undefined,
  entries: readonly { kind?: string; role?: string; text?: string }[],
): string | undefined {
  if (showTitle) return showTitle
  for (const e of entries) {
    if (e.kind !== 'message' || e.role !== 'user' || typeof e.text !== 'string') continue
    const clean = e.text.replace(/\s+/g, ' ').trim()
    if (!clean) continue
    return clean.length > MAX_AUTO_TAG_TITLE_CHARS
      ? `${clean.slice(0, MAX_AUTO_TAG_TITLE_CHARS).trimEnd()}…`
      : clean
  }
  return undefined
}

function resolveShimAccountLabel(account: Account, allAccounts: readonly Account[], config: Config): string {
  const byAccount = aliasesByAccount(aliasRefs(config.aliases), allAccounts)
  const names = byAccount.get(account.ref) ?? []
  const plain = names.filter((n) => aliasArgs(config.aliases?.[n]).length === 0)
  return plain[0] ?? names[0] ?? account.ref
}

const CONTEXT_CLEARED_TEXT = 'Context cleared'

function isContextClearedEntry(entry: { kind?: string; role?: string; text?: string }): boolean {
  return entry.kind === 'message' && entry.role === 'system' && entry.text?.trim() === CONTEXT_CLEARED_TEXT
}

/**
 * WHY: an unbound ID at `agy acp` time might be a restored historical Chat omitted from setup's snapshot.
 * Confirm positive evidence from Orca (`agent show`/`list`/`read` + `meta.setupAt`) before auto-picking (ADR-0096 F02).
 * Orca 1.4.282 records the user's first message in `entries` (and sets `title` to it) before spawning `agy acp`,
 * and may return `places: []` before the pane registers; after a context clear Orca starts `entries` with a
 * `system` `"Context cleared"` marker (`limited: false`, no prior turns to resume). Only assistant/tool turns,
 * other system entries, or `limited: true` prove prior history.
 */
async function confirmNewUnboundOrcaChat(
  stateDir: string,
  sessionId: string,
  rawArgs: readonly string[],
  env: Env,
  orcaDeps: AgyShimDeps['inspectOrca'],
): Promise<
  | { confirmed: true; initialTitle?: string; firstUserPrompt?: string; firstUserShortened?: boolean }
  | { confirmed: false; reason: string; priorHistory: boolean }
> {
  if (agyFamily.resumedSession?.(rawArgs)) {
    return { confirmed: false, reason: 'resume flag present in launch arguments', priorHistory: true }
  }
  const meta = await readOrcaStoreMeta(stateDir)
  if (meta && meta.snapshotComplete === false) {
    return { confirmed: false, reason: 'setup snapshot was incomplete', priorHistory: false }
  }
  const findBin = orcaDeps?.findBin ?? findOrcaBin
  const bin = await findBin(env).catch(() => null)
  if (!bin) {
    return { confirmed: false, reason: 'Orca CLI is unavailable to confirm Chat origin', priorHistory: false }
  }
  const showAns = await runOrcaInspectCmd(bin, ['agent', 'show', sessionId, '--json'], env, orcaDeps?.run)
  const showParsed = showAns
    ? parseOrcaAgentShow(showAns.stdout, showAns.exitCode, sessionId)
    : ({ status: 'unrecognized' } as const)
  let entry = showParsed.status === 'found' ? showParsed.entry : undefined
  if (!entry && showParsed.status === 'unrecognized') {
    const listAns = await runOrcaInspectCmd(bin, ['agent', 'list', '--json'], env, orcaDeps?.run)
    const listMap = listAns ? parseOrcaAgentList(listAns.stdout, listAns.exitCode) : null
    entry = listMap?.get(sessionId)
  }
  if (entry) {
    if ((entry.kind && entry.kind !== 'chat') || (entry.agent && entry.agent !== 'antigravity')) {
      return { confirmed: false, reason: 'session is not a new Antigravity Chat', priorHistory: false }
    }
    if (entry.lastAssistantMessage) {
      return { confirmed: false, reason: 'Chat already has assistant replies', priorHistory: true }
    }
    if (meta?.setupAt && entry.updatedAt !== undefined && entry.updatedAt < Date.parse(meta.setupAt)) {
      return { confirmed: false, reason: 'Chat predates sideby orca setup', priorHistory: true }
    }
  }
  const readAns = await runOrcaInspectCmd(
    bin,
    ['agent', 'read', sessionId, '--limit', '5', '--json'],
    env,
    orcaDeps?.run,
  )
  const readParsed = readAns ? parseOrcaAgentRead(readAns.stdout, readAns.exitCode) : null
  if (!readParsed) {
    return { confirmed: false, reason: 'cannot verify Chat history from Orca', priorHistory: false }
  }
  if (
    (readParsed.kind && readParsed.kind !== 'chat') ||
    (readParsed.agent && readParsed.agent !== 'antigravity')
  ) {
    return { confirmed: false, reason: 'session is not a new Antigravity Chat', priorHistory: false }
  }
  if (readParsed.limited === true) {
    return { confirmed: false, reason: 'Chat already has prior conversation turns', priorHistory: true }
  }
  const hasOnlyPreReplyEntries = readParsed.entries.every(
    (e) => (e.kind === 'message' && e.role === 'user') || e.kind === 'error' || isContextClearedEntry(e),
  )
  if (!hasOnlyPreReplyEntries) {
    return { confirmed: false, reason: 'Chat already has prior conversation turns', priorHistory: true }
  }
  const hasContextClear = readParsed.entries.some(isContextClearedEntry)
  const firstUser = readParsed.entries.find(
    (e) =>
      e.kind === 'message' && e.role === 'user' && typeof e.text === 'string' && e.text.trim().length > 0,
  )
  const hasUserPrompt = Boolean(firstUser)
  const initialTitle = hasContextClear ? undefined : deriveInitialChatTitle(entry?.title, readParsed.entries)
  const promptMeta = firstUser?.text
    ? {
        firstUserPrompt: firstUser.text,
        ...(firstUser.shortened ? { firstUserShortened: true } : {}),
      }
    : {}
  if (!entry) {
    if (
      readParsed.kind === 'chat' &&
      readParsed.agent === 'antigravity' &&
      (hasUserPrompt || hasContextClear)
    ) {
      return { confirmed: true, ...(initialTitle ? { initialTitle } : {}), ...promptMeta }
    }
    return {
      confirmed: false,
      reason: 'Orca did not confirm this Chat as newly created',
      priorHistory: false,
    }
  }
  if (entry.title && !hasUserPrompt && !hasContextClear) {
    return { confirmed: false, reason: 'Chat already carries a custom title', priorHistory: true }
  }
  const hasStartupError = readParsed.entries.some((e) => e.kind === 'error')
  if (
    entry.state &&
    RESTORED_CHAT_STATES.has(entry.state) &&
    !hasStartupError &&
    !hasUserPrompt &&
    !hasContextClear
  ) {
    return { confirmed: false, reason: `Chat is resuming from ${entry.state}`, priorHistory: true }
  }
  return { confirmed: true, ...(initialTitle ? { initialTitle } : {}), ...promptMeta }
}

const ISOLATED_CONV_DB_RE = /^[A-Za-z0-9_-]{1,128}\.db$/
const ISOLATED_OWNER_LINKS = ['mcp', 'plugin_data', 'skills'] as const

/**
 * WHY: an unbound Orca 1.4.299+ isolated slot created before upgrading the shim already holds `conversations/*.db`
 * on disk under Orca's `agy-sessions/<id>` (with symlinks into `agy:main`). Confirming a real `.db` file and no
 * non-main owner symlink lets those pre-existing main Chats wake cleanly without guessing for unknown Chats.
 */
async function isPreExistingMainIsolatedSlot(
  slotDir: string,
  mainAcc: Account,
  allAccounts: readonly Account[],
): Promise<boolean> {
  const slotSt = await lstatOrNull(slotDir)
  if (!slotSt?.isDirectory() || slotSt.isSymbolicLink()) return false
  const convDir = join(slotDir, 'conversations')
  const convSt = await lstatOrNull(convDir)
  if (!convSt?.isDirectory() || convSt.isSymbolicLink()) return false
  const entries = await readdir(convDir, { withFileTypes: true }).catch(() => [])
  const hasDb = entries.some((e) => e.isFile() && !e.isSymbolicLink() && ISOLATED_CONV_DB_RE.test(e.name))
  if (!hasDb) return false
  const mainReal = (await realpathOrNull(mainAcc.dir)) ?? resolve(mainAcc.dir)
  const otherReals = new Set(
    await Promise.all(
      allAccounts.filter((a) => !a.isMain).map(async (a) => (await realpathOrNull(a.dir)) ?? resolve(a.dir)),
    ),
  )
  for (const name of ISOLATED_OWNER_LINKS) {
    const link = await readlink(join(slotDir, name)).catch(() => null)
    if (!link) continue
    const ownerDir = dirname(resolve(slotDir, link))
    const ownerReal = (await realpathOrNull(ownerDir)) ?? ownerDir
    if (ownerReal !== mainReal && otherReals.has(ownerReal)) return false
  }
  return true
}

function buildSpawnArgsAndEnv(
  account: Account,
  baseEnv: Env,
  config: Config,
  rawArgs: readonly string[],
  opts: { aiTask?: boolean; isolatedSlot?: OrcaIsolatedSlotArgs | null } = {},
): { args: string[]; checkArgs: string[]; env: Env } {
  const cleaned = accountEnv(agyFamily, account, baseEnv)
  cleaned.SIDEBY_ACCOUNT = account.ref
  cleaned.SIDEBY_AGY_SHIM_ACTIVE = '1'
  const stripForAiTask = Boolean(
    opts.aiTask && aiTaskPermissions(config) !== 'account' && agyFamily.aiTaskArgs,
  )
  const famArgs = familyArgsOf(config, 'agy')
  const accArgs = config.accounts?.[account.ref]?.args ?? []
  const effFamArgs = stripForAiTask ? agyFamily.aiTaskArgs!(famArgs) : famArgs
  const effAccArgs = stripForAiTask ? agyFamily.aiTaskArgs!(accArgs) : accArgs
  // WHY: extra Accounts strip Orca's isolated slot flags to run in `--app_data_dir=antigravity-cli-<name>` with
  // their own OAuth token file; `agy:main` keeps Orca's isolated slot flags so migrated conversation DBs stay intact.
  const spawnUserArgs = opts.isolatedSlot && !account.isMain ? opts.isolatedSlot.strippedArgs : rawArgs
  const checkUserArgs = opts.isolatedSlot ? opts.isolatedSlot.strippedArgs : rawArgs
  const cmd = launchCommand({
    account,
    family: agyFamily,
    familyArgs: effFamArgs,
    accountArgs: effAccArgs,
    userArgs: spawnUserArgs,
    command: 'run',
  })
  const checkCmd =
    spawnUserArgs === checkUserArgs
      ? cmd
      : launchCommand({
          account,
          family: agyFamily,
          familyArgs: effFamArgs,
          accountArgs: effAccArgs,
          userArgs: checkUserArgs,
          command: 'run',
        })
  return { args: cmd.args, checkArgs: checkCmd.args, env: cleaned }
}

async function pickAgyAccountForChat(opts: {
  target: string
  fromIntent: boolean
  allAccounts: readonly Account[]
  config: Config
  stateDir: string
  now: () => Date
  liveSessions?: () => Promise<ReadonlyMap<string, number>>
  extraLive?: ReadonlyMap<string, number>
}): Promise<{ ok: true; account: Account } | { ok: false; error: string }> {
  const { target, fromIntent, allAccounts, config, stateDir, now } = opts
  if (target !== 'auto') {
    const mapped = aliasRefs(config.aliases)[target] ?? target
    const found = allAccounts.find((a) => a.ref === mapped || a.name === mapped)
    if (!found) {
      return {
        ok: false,
        error: fromIntent
          ? `sideby: requested Orca Chat account ${target} was not found; check \`sideby list\`.`
          : `sideby: default Orca Chat account ${target} was not found; pick another with \`sideby orca target auto --yes\`.`,
      }
    }
    if (isAccountDisabled(found, config.disabled)) {
      return {
        ok: false,
        error: fromIntent
          ? `sideby: requested Orca Chat account ${found.ref} is disabled; run \`sideby enable ${found.ref}\` first.`
          : `sideby: default Orca Chat account ${found.ref} is disabled; run \`sideby enable ${found.ref}\` or change it with \`sideby orca target auto --yes\`.`,
      }
    }
    const st = await cachedAgyState(stateDir, found)
    if (st.login === 'logged-out' || st.expired) {
      return {
        ok: false,
        error: `sideby: ${found.ref} is not signed in; run \`sideby login ${found.ref}\` or switch target.`,
      }
    }
    return { ok: true, account: found }
  }

  const states = await Promise.all(
    allAccounts.map(async (acc) => ({ acc, st: await cachedAgyState(stateDir, acc) })),
  )
  const eligible = states.filter(
    ({ acc, st }) => !isAccountDisabled(acc, config.disabled) && st.login !== 'logged-out' && !st.expired,
  )
  if (eligible.length === 0) {
    return {
      ok: false,
      error:
        'sideby: no enabled, signed-in agy account is available for a new Orca Chat; check `sideby list` or `sideby login`.',
    }
  }
  const group = config.agy?.pickGroup?.trim() || AGY_DEFAULT_PICK_GROUP
  const threshold = config.handoff?.threshold ?? 95
  const limits = takeoverLimits(threshold)
  const baseLive = opts.liveSessions
    ? await opts.liveSessions().catch(() => new Map<string, number>())
    : new Map<string, number>()
  const live = new Map<string, number>(baseLive)
  if (opts.extraLive) {
    for (const [ref, count] of opts.extraLive) {
      live.set(ref, Math.max(live.get(ref) ?? 0, count))
    }
  }
  const pickedRef = await withPickRecords(
    stateDir,
    now,
    true,
    async (picks) => {
      const plan = planHandoff(
        'agy',
        eligible.map(({ acc, st }) => ({
          ref: acc.ref,
          name: acc.name,
          isMain: acc.isMain,
          kind: acc.kind,
          login: st.login,
          quota: st.quota,
          liveSessions: live.get(acc.ref) ?? 0,
        })),
        now(),
        { limits, lastResort: true, quotaGroup: group, picks, live },
      )
      if (!plan.hasQuota) {
        return (eligible.find(({ acc }) => acc.isMain) ?? eligible[0])!.acc.ref
      }
      return plan.pick
    },
    (ref, picks) => {
      if (!ref) return null
      const liveAtPick = (live.get(ref) ?? 0) + picks.filter((r) => r.ref === ref).length
      return { ref, liveAtPick }
    },
  )
  if (!pickedRef) {
    return {
      ok: false,
      error:
        'sideby: all enabled agy accounts are at 100% cached quota; refresh with `sideby quota agy --refresh` or pick one with `sideby orca target`.',
    }
  }
  const chosen = eligible.find(({ acc }) => acc.ref === pickedRef)?.acc
  if (!chosen) {
    return { ok: false, error: 'sideby: could not pick an agy account for this new Orca Chat.' }
  }
  return { ok: true, account: chosen }
}

export async function runAgyShim(
  rawArgs: readonly string[],
  io: Pick<Io, 'err'>,
  deps: AgyShimDeps = {},
): Promise<number> {
  const env = deps.env ?? process.env
  const now = deps.now ?? (() => new Date())
  const paths = resolvePaths(env)
  const spawner = deps.spawnHost ?? defaultSpawnHost
  const realAgy = await findRealAgyBin(env, paths.home)
  if (!realAgy) {
    io.err('sideby: could not find real agy binary on PATH; check `agy --version` in your terminal')
    return 127
  }

  const dirFlag = findAgyDirFlag(rawArgs, AGY_SKIP_VALUE_FLAGS)
  const isolatedSlot = dirFlag
    ? await detectOrcaIsolatedSlotArgs(rawArgs, AGY_SKIP_VALUE_FLAGS, paths.home, env)
    : null
  // WHY: non-structured or non-ACP calls and explicit non-Orca-slot dir overrides pass straight to real `agy` (ADR-0096).
  if (env[ORCA_STRUCTURED_VAR] !== '1' || !isAgyAcpLaunch(rawArgs) || (dirFlag && !isolatedSlot)) {
    return spawner(realAgy, rawArgs, { ...env, SIDEBY_AGY_SHIM_ACTIVE: '1' })
  }

  const resolveLaunch = async (
    account: Account,
    cfg: Config,
    aiTask = false,
  ): Promise<{ ok: true; args: string[]; env: Env } | { ok: false; error: string }> => {
    if (deps.prepareLaunch) {
      try {
        const p = await deps.prepareLaunch(account, rawArgs, { ...(aiTask ? { aiTask: true } : {}) })
        return { ok: true, args: p.args, env: { ...p.env, SIDEBY_AGY_SHIM_ACTIVE: '1' } }
      } catch (err) {
        return { ok: false, error: `sideby: ${(err as Error)?.message ?? String(err)}` }
      }
    }
    const built = buildSpawnArgsAndEnv(account, env, cfg, rawArgs, { aiTask, isolatedSlot })
    const dirProblem = agyLaunchDirProblem(account, built.checkArgs)
    if (dirProblem) return { ok: false, error: `sideby: ${dirProblem}` }
    return { ok: true, args: built.args, env: built.env }
  }

  // WHY: Orca 1.4.290+ shared ACP server strips ORCA_AGENT_SESSION_ID and sets ORCA_SHARED_TOOL_PROCESS_PROVIDER.
  // Multiplex across per-account `agy acp` backends when extra agy accounts exist; pass straight through otherwise.
  if (env[ORCA_SHARED_SERVER_VAR]?.trim() === 'antigravity' && !env[ORCA_AGENT_SESSION_VAR]) {
    const config = await loadConfig(paths.configFile)
    const allAccounts = await discoverAccounts(agyFamily, paths.home, new Set(config.ignore ?? []))
    const orcaState: OrcaAntigravityState = await inspectOrcaAntigravity(env, deps.inspectOrca)
    if (orcaState.managedActive) {
      return spawner(realAgy, rawArgs, { ...env, SIDEBY_AGY_SHIM_ACTIVE: '1' })
    }
    if (allAccounts.length <= 1 && (!allAccounts[0] || allAccounts[0].isMain)) {
      const mainAcc = allAccounts[0]
      if (mainAcc && isAccountDisabled(mainAcc, config.disabled)) {
        io.err(`sideby: ${mainAcc.ref} is disabled; run \`sideby enable ${mainAcc.ref}\` to start Orca Chat.`)
        return 1
      }
      if (!mainAcc && isFamilyDisabled('agy', config.disabled)) {
        io.err('sideby: agy is disabled; run `sideby enable agy` to start Orca Chat.')
        return 1
      }
      if (mainAcc && deps.prepareLaunch) {
        const prepared = await resolveLaunch(mainAcc, config)
        if (!prepared.ok) {
          io.err(prepared.error)
          return 1
        }
        return spawner(realAgy, prepared.args, prepared.env)
      }
      const mainEnv = mainAcc
        ? accountEnv(agyFamily, mainAcc, env)
        : (() => {
            const { [AGY_FORCE_FILE_TOKEN_VAR]: _inherited, ...rest } = env
            return rest
          })()
      return spawner(realAgy, rawArgs, { ...mainEnv, SIDEBY_AGY_SHIM_ACTIVE: '1' })
    }
    return runAgyAcpProxy({
      realAgy,
      rawArgs,
      baseEnv: env,
      io,
      ...deps.acpProxy,
      loadContext: async () => {
        const cfg = await loadConfig(paths.configFile)
        const accs = await discoverAccounts(agyFamily, paths.home, new Set(cfg.ignore ?? []))
        return { config: cfg, accounts: accs }
      },
      buildLaunch: async (account, cfg) => {
        if (deps.prepareLaunch) {
          const p = await deps.prepareLaunch(account, rawArgs, {})
          return { args: p.args, env: { ...p.env, SIDEBY_AGY_SHIM_ACTIVE: '1' }, validated: true }
        }
        return buildSpawnArgsAndEnv(account, env, cfg, rawArgs, { isolatedSlot })
      },
      checkAccountReady: async (account, cfg) => {
        if (isAccountDisabled(account, cfg.disabled)) {
          return `sideby: ${account.ref} is disabled; run \`sideby enable ${account.ref}\` to resume this Chat.`
        }
        // WHY: only block existing/resuming Chats when the token file is actually absent; a transient `/usage`
        // probe setting `loginExpiredAt` must not kill a working session (real `agy acp` reports real auth errors).
        const st = await cachedAgyState(paths.stateDir, account)
        if (st.login === 'logged-out') {
          return `sideby: ${account.ref} is not signed in; run \`sideby login ${account.ref}\` and reopen this Chat.`
        }
        return null
      },
      pickAccountForNew: async (accs, cfg, extraLive, cwd) => {
        const blank = await claimOrcaBlankLaunchIntent(paths.stateDir, {
          ...(cwd ? { cwd } : {}),
          now: now(),
        })
        return pickAgyAccountForChat({
          target: blank ? blank.account : (cfg.orca?.target ?? 'auto'),
          fromIntent: Boolean(blank),
          allAccounts: accs,
          config: cfg,
          stateDir: paths.stateDir,
          now,
          liveSessions: deps.liveSessions,
          extraLive,
        })
      },
    })
  }

  const sessionId = normalizeOrcaSessionId(env[ORCA_AGENT_SESSION_VAR])
  if (!sessionId) {
    io.err(
      'sideby: Orca Antigravity Chat started without a valid ORCA_AGENT_SESSION_ID; cannot pick an agy account safely.',
    )
    return 1
  }

  const config = await loadConfig(paths.configFile)
  const allAccounts = await discoverAccounts(agyFamily, paths.home, new Set(config.ignore ?? []))
  const orcaState: OrcaAntigravityState = await inspectOrcaAntigravity(env, deps.inspectOrca)

  const lookup = await lookupOrcaChatBinding(paths.stateDir, sessionId, 'agy', {
    accounts: allAccounts,
    disabled: config.disabled,
    checkGen: true,
  })

  // WHY: enforce binding errors and disabled status before managedActive passthrough (ADR-0096 F03).
  if (lookup.state === 'unreadable') {
    io.err(`sideby: cannot read Orca Chat binding (${lookup.reason}); run \`sideby orca status\` to inspect.`)
    return 1
  }
  if (lookup.state === 'bound-disabled') {
    io.err(
      `sideby: this Orca Chat is bound to ${lookup.accountRef}, which is disabled; run \`sideby enable ${lookup.accountRef}\` to resume it.`,
    )
    return 1
  }
  if (lookup.state === 'bound-missing') {
    const why = lookup.reason === 'recreated' ? 'was removed and recreated' : 'no longer exists'
    io.err(
      `sideby: this Orca Chat is bound to ${lookup.accountRef}, which ${why}; run \`sideby orca status\` before reopening it.`,
    )
    return 1
  }

  if (orcaState.managedActive) {
    if (lookup.state === 'bound') {
      io.err(
        `sideby: Chat belongs to ${lookup.account.ref}, while Orca native account switching is active; turn off Orca managed Antigravity account in Orca before reopening this Chat.`,
      )
      return 1
    }
    io.err(
      'sideby: Orca native Antigravity account switching is active; letting Orca manage this launch untouched.',
    )
    return spawner(realAgy, rawArgs, { ...env, SIDEBY_AGY_SHIM_ACTIVE: '1' })
  }

  if (lookup.state === 'bound') {
    const acc = lookup.account
    const st = await cachedAgyState(paths.stateDir, acc)
    if (st.login === 'logged-out' || st.expired) {
      io.err(`sideby: ${acc.ref} is not signed in; run \`sideby login ${acc.ref}\` and reopen this Chat.`)
      return 1
    }
    const launch = await resolveLaunch(acc, config)
    if (!launch.ok) {
      io.err(launch.error)
      return 1
    }
    return spawner(realAgy, launch.args, launch.env)
  }

  // Unbound Chat: confirm it is newly created before applying target or writing a binding (ADR-0096 F02).
  const checkNew = await confirmNewUnboundOrcaChat(paths.stateDir, sessionId, rawArgs, env, deps.inspectOrca)
  // WHY: a Chat switched here from another AI has replies but no Antigravity conversation, so it is picked for like a
  // new one (ADR-0096). Its first prompt and title are older than this launch: no launch intent, no auto-tag.
  const switched =
    (checkNew.confirmed || checkNew.priorHistory) &&
    !agyFamily.resumedSession?.(rawArgs) &&
    isolatedSlot !== null &&
    (await isOrcaChatSwitchedToAgy(isolatedSlot.slotDir, sessionId))
  if (!checkNew.confirmed && !switched) {
    const mainAcc = allAccounts.find((a) => a.isMain)
    // WHY: recover only when Orca positively confirmed prior history (never on transient inspect failures or
    // incomplete snapshots) AND the isolated slot physically holds a conversation DB with no foreign owner links.
    if (
      checkNew.priorHistory &&
      isolatedSlot &&
      mainAcc &&
      (await isPreExistingMainIsolatedSlot(isolatedSlot.slotDir, mainAcc, allAccounts))
    ) {
      if (isAccountDisabled(mainAcc, config.disabled)) {
        io.err(
          `sideby: this Orca Chat belongs to ${mainAcc.ref}, which is disabled; run \`sideby enable ${mainAcc.ref}\` to resume it.`,
        )
        return 1
      }
      const mainState = await cachedAgyState(paths.stateDir, mainAcc)
      if (mainState.login === 'logged-out' || mainState.expired) {
        io.err(
          `sideby: ${mainAcc.ref} is not signed in; run \`sideby login ${mainAcc.ref}\` and reopen this Chat.`,
        )
        return 1
      }
      const mainLaunch = await resolveLaunch(mainAcc, config)
      if (!mainLaunch.ok) {
        io.err(mainLaunch.error)
        return 1
      }
      const preBind = await bindOrcaChatIfAbsent(paths.stateDir, sessionId, mainAcc, 'agy', now(), {
        origin: 'pre-existing',
      })
      if (!preBind.ok) {
        io.err(`sideby: failed to save Orca Chat binding (${preBind.reason}).`)
        return 1
      }
      if (!preBind.created && preBind.binding.account !== mainAcc.ref) {
        io.err(
          `sideby: Orca Chat ${sessionId} is already bound to ${preBind.binding.account}, not ${mainAcc.ref}.`,
        )
        return 1
      }
      return spawner(realAgy, mainLaunch.args, mainLaunch.env)
    }
    io.err(
      `sideby: Orca Chat ${sessionId} is unconfirmed (${checkNew.reason}); not applying default target or guessing an account. Start a new Chat in Orca to go on.`,
    )
    return 1
  }

  // WHY: check for a matching one-shot prompt-hash or blank-launch intent before falling back to `config.orca.target` or `auto` (ADR-0098).
  const fresh = checkNew.confirmed && !switched ? checkNew : null
  const intent = fresh?.firstUserPrompt
    ? await claimOrcaChatIntent(paths.stateDir, fresh.firstUserPrompt, {
        ...(fresh.firstUserShortened ? { shortened: true } : {}),
        now: now(),
      })
    : null
  const blankIntent =
    intent || !fresh
      ? null
      : await claimOrcaBlankLaunchIntent(paths.stateDir, {
          ...(env.PWD ? { cwd: env.PWD } : {}),
          now: now(),
        })
  const isAiTask = Boolean(intent?.aiTask)

  // WHY: resolve from claimed intent, pinned config.orca.target, or `auto` cached quota (zero stdin, zero blocking /usage).
  const target = intent ? intent.account : blankIntent ? blankIntent.account : (config.orca?.target ?? 'auto')
  const picked = await pickAgyAccountForChat({
    target,
    fromIntent: Boolean(intent || blankIntent),
    allAccounts,
    config,
    stateDir: paths.stateDir,
    now,
    liveSessions: deps.liveSessions,
  })
  if (!picked.ok) {
    io.err(picked.error)
    return 1
  }
  const chosen = picked.account

  // WHY: validate launch args before creating a permanent Chat binding so invalid default/config args never pin an account (ADR-0096 F13).
  const chosenLaunch = await resolveLaunch(chosen, config, isAiTask)
  if (!chosenLaunch.ok) {
    io.err(chosenLaunch.error)
    return 1
  }

  const bindRes = await bindOrcaChatIfAbsent(paths.stateDir, sessionId, chosen, 'agy', now(), {
    origin: 'shim',
  })
  if (!bindRes.ok) {
    io.err(`sideby: failed to save Orca Chat binding (${bindRes.reason}).`)
    return 1
  }
  let boundAccount = chosen
  let boundLaunch: { args: string[]; env: Env } = chosenLaunch
  if (!bindRes.created && bindRes.binding.account !== chosen.ref) {
    const winner = allAccounts.find((a) => a.ref === bindRes.binding.account)
    if (!winner) {
      io.err(`sideby: Chat binding won by ${bindRes.binding.account}, which no longer exists.`)
      return 1
    }
    if (isAccountDisabled(winner, config.disabled)) {
      io.err(
        `sideby: Chat binding won by ${winner.ref}, which is disabled; run \`sideby enable ${winner.ref}\` to resume it.`,
      )
      return 1
    }
    const winnerState = await cachedAgyState(paths.stateDir, winner)
    if (winnerState.login === 'logged-out' || winnerState.expired) {
      io.err(
        `sideby: Chat binding won by ${winner.ref}, which is not signed in; run \`sideby login ${winner.ref}\`.`,
      )
      return 1
    }
    boundAccount = winner
    const winnerLaunch = await resolveLaunch(winner, config, isAiTask)
    if (!winnerLaunch.ok) {
      io.err(winnerLaunch.error)
      return 1
    }
    boundLaunch = winnerLaunch
  }
  // WHY: best-effort opt-in auto-tag runs concurrently with `agy acp` only when a brand-new Chat creates its binding (ADR-0096).
  let autoTagTask: Promise<unknown> = Promise.resolve()
  if (config.orca?.autoTag && bindRes.created && fresh?.initialTitle) {
    const accountLabel = resolveShimAccountLabel(boundAccount, allAccounts, config)
    const formatted = formatTaggedChatTitle(fresh.initialTitle, accountLabel)
    if (formatted.ok && formatted.changed) {
      autoTagTask = tagOrcaChat(env, sessionId, formatted.title, deps.inspectOrca).catch(() => {})
    }
  }
  const [exitCode] = await Promise.all([spawner(realAgy, boundLaunch.args, boundLaunch.env), autoTagTask])
  return exitCode
}
