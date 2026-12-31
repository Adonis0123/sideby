// WHY: ADR-0096 internal ACP routing entrypoint invoked by `~/.local/share/sideby/shims/agy` for structured Orca
// `agy acp` Chats. Never reads stdin or runs blocking `/usage` probes; enforces fail-closed account isolation.
import { spawn } from 'node:child_process'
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
import { planHandoff } from '../core/handoff.ts'
import { accountEnv, launchCommand } from '../core/launch.ts'
import {
  findOrcaBin,
  normalizeOrcaSessionId,
  ORCA_AGENT_SESSION_VAR,
  ORCA_SHARED_SERVER_VAR,
  ORCA_STRUCTURED_VAR,
  parseOrcaAgentRead,
  parseOrcaAgentShow,
} from '../core/orca-chat.ts'
import {
  accountGeneration,
  bindOrcaChatIfAbsent,
  lookupOrcaChatBinding,
  sameAccountGeneration,
} from '../core/orca-chat-bindings.ts'
import {
  dropOrcaChatChoice,
  type OrcaChatChoice,
  readOrcaChatChoice,
  writeOrcaChatChoice,
} from '../core/orca-chat-choice.ts'
import {
  aiTaskIntentWaits,
  claimOrcaBlankLaunchIntent,
  claimOrcaChatIntent,
} from '../core/orca-chat-launch.ts'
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
import {
  type AcpBackendSpawner,
  defaultSpawnBackend,
  findAgyConversationOwner,
  runAgyAcpProxy,
} from './agy-acp-proxy.ts'
import { type RelayAnswer, type RelayLaunch, runAgyChatRelay } from './agy-chat-relay.ts'

export type AgyShimSpawner = (bin: string, args: readonly string[], env: Env) => Promise<number>

export interface AgyShimDeps {
  env?: Env
  now?: () => Date
  spawnHost?: AgyShimSpawner
  inspectOrca?: { findBin?: (env: Env) => Promise<string | null>; run?: OrcaCommandRunner }
  liveSessions?: () => Promise<ReadonlyMap<string, number>>
  choicePollMs?: number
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

const CHOICE_POLLS = 10
const CHOICE_POLL_MS = 200
const REBIND = (id: string) => `To use another account instead: \`sideby orca rebind ${id} auto --yes\`.`
const UNREADABLE_CHOICE = (id: string) =>
  `cannot read or save what this Orca Chat was opened with (see orca-chat/choices in sideby's state folder). ${REBIND(id)}`
const CONTEXT_CLEARED_TEXT = 'Context cleared'

function isContextClearedEntry(entry: { kind?: string; role?: string; text?: string }): boolean {
  return entry.kind === 'message' && entry.role === 'system' && entry.text?.trim() === CONTEXT_CLEARED_TEXT
}

interface ChatHint {
  prompt?: string
  shortened?: boolean
  entries: readonly { kind?: string; role?: string; text?: string }[]
}

/**
 * WHY: ADR-0166 what Orca's CLI says of a Chat is a hint: it finds the launch intent and the title of a new Chat, and
 * never decides whether the Chat may start. `'unknown'` when Orca gave no answer; null when another AI or an earlier
 * conversation already replied, so the first message is older than this launch.
 */
async function readChatHint(
  sessionId: string,
  env: Env,
  orcaDeps: AgyShimDeps['inspectOrca'],
): Promise<ChatHint | 'unknown' | null> {
  const bin = await (orcaDeps?.findBin ?? findOrcaBin)(env).catch(() => null)
  if (!bin) return 'unknown'
  const args = ['agent', 'read', sessionId, '--limit', '5', '--json']
  const ans = await runOrcaInspectCmd(bin, args, env, orcaDeps?.run)
  const read = ans ? parseOrcaAgentRead(ans.stdout, ans.exitCode) : null
  if (!read) return 'unknown'
  const fresh = read.entries.every(
    (e) => (e.kind === 'message' && e.role === 'user') || e.kind === 'error' || isContextClearedEntry(e),
  )
  if (!fresh) return null
  // WHY: only the last entries were given, so an earlier reply or the prompt may be missing.
  if (read.limited) return 'unknown'
  const first = read.entries.find((e) => e.kind === 'message' && e.role === 'user' && e.text?.trim())
  return {
    entries: read.entries,
    ...(first?.text ? { prompt: first.text } : {}),
    ...(first?.shortened ? { shortened: true } : {}),
  }
}

async function newChatTitle(
  sessionId: string,
  hint: ChatHint,
  env: Env,
  orcaDeps: AgyShimDeps['inspectOrca'],
): Promise<string | undefined> {
  if (hint.entries.some(isContextClearedEntry)) return undefined
  const bin = await (orcaDeps?.findBin ?? findOrcaBin)(env).catch(() => null)
  const ans = bin
    ? await runOrcaInspectCmd(bin, ['agent', 'show', sessionId, '--json'], env, orcaDeps?.run)
    : null
  const shown = ans ? parseOrcaAgentShow(ans.stdout, ans.exitCode, sessionId) : null
  return deriveInitialChatTitle(shown?.status === 'found' ? shown.entry.title : undefined, hint.entries)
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
  record?: boolean
  /** ADR-0166: Orca found `agy:main` signed out. */
  mainSignedOut?: boolean
}): Promise<{ ok: true; account: Account } | { ok: false; error: string; noRoom?: true }> {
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
  const ready = states.filter(
    ({ acc, st }) => !isAccountDisabled(acc, config.disabled) && st.login !== 'logged-out' && !st.expired,
  )
  const others = opts.mainSignedOut ? ready.filter(({ acc }) => !acc.isMain) : []
  const eligible = others.length ? others : ready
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
    opts.record ?? true,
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
      noRoom: true,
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
        const orca = await inspectOrcaAntigravity(env, deps.inspectOrca).catch(() => null)
        return pickAgyAccountForChat({
          mainSignedOut: orca?.chatAgySignedOut === true,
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
      `sideby: this Orca Chat is bound to ${lookup.accountRef}, which is disabled; run \`sideby enable ${lookup.accountRef}\` to resume it. To use another account instead: \`sideby orca rebind ${sessionId} auto --yes\`.`,
    )
    return 1
  }
  if (lookup.state === 'bound-missing') {
    const why = lookup.reason === 'recreated' ? 'was removed and recreated' : 'no longer exists'
    io.err(
      `sideby: this Orca Chat is bound to ${lookup.accountRef}, which ${why}; pick another account: \`sideby orca rebind ${sessionId} auto --yes\`.`,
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
      io.err(
        `sideby: ${acc.ref} is not signed in; run \`sideby login ${acc.ref}\` and reopen this Chat. To use another account instead: \`sideby orca rebind ${sessionId} auto --yes\`.`,
      )
      return 1
    }
    // WHY: a choice is still kept only for a Chat that was given another Account before its first start went through.
    const kept = await readOrcaChatChoice(paths.stateDir, sessionId)
    const launch = await resolveLaunch(acc, config, kept === 'unreadable' || kept?.aiTask)
    if (!launch.ok) {
      io.err(launch.error)
      return 1
    }
    return spawner(realAgy, launch.args, launch.env)
  }

  return runUnboundChat({
    sessionId,
    rawArgs,
    env,
    now,
    stateDir: paths.stateDir,
    realAgy,
    io,
    deps,
    config,
    allAccounts,
    isolatedSlot,
    mainSignedOut: orcaState.chatAgySignedOut === true,
    resolveLaunch,
  })
}

interface ChatLaunch extends RelayLaunch {
  account: Account
}

/**
 * WHY: ADR-0166 a Chat with no binding always starts. The Account is settled when Orca asks for a session: a new one is
 * picked for, an existing one goes to the Account whose folder holds it. Only sideby's own state (an Account that is
 * off, gone or signed out) can stop it.
 */
async function runUnboundChat(o: {
  sessionId: string
  rawArgs: readonly string[]
  env: Env
  now: () => Date
  stateDir: string
  realAgy: string
  io: Pick<Io, 'err'>
  deps: AgyShimDeps
  config: Config
  allAccounts: readonly Account[]
  isolatedSlot: OrcaIsolatedSlotArgs | null
  mainSignedOut: boolean
  resolveLaunch: (
    account: Account,
    cfg: Config,
    aiTask?: boolean,
  ) => Promise<{ ok: true; args: string[]; env: Env } | { ok: false; error: string }>
}): Promise<number> {
  const { sessionId, env, now, stateDir, io, deps, config, allAccounts } = o
  const hinted = readChatHint(sessionId, env, deps.inspectOrca)
  let running: ChatLaunch | undefined
  const launchOf = async (account: Account, aiTask = false): Promise<RelayAnswer<{ launch: ChatLaunch }>> => {
    const key = aiTask ? `${account.ref} (AI Task)` : account.ref
    // WHY: preparing a launch runs the plugins' `launch.before`, which belongs to one start only.
    if (running?.key === key) return { ok: true, launch: running }
    const built = await o.resolveLaunch(account, config, aiTask)
    if (!built.ok) return built
    running = { key, account, args: built.args, env: built.env }
    return { ok: true, launch: running }
  }
  const pick = (target: string, fromIntent: boolean, record: boolean) =>
    pickAgyAccountForChat({
      target,
      fromIntent,
      allAccounts,
      config,
      stateDir,
      now,
      liveSessions: deps.liveSessions,
      record,
      mainSignedOut: o.mainSignedOut,
    })
  const ownerOf = async (id: string | undefined): Promise<Account | undefined> => {
    if (!id) return undefined
    const main = allAccounts.find((a) => a.isMain)
    // WHY: Orca moves a conversation of `agy:main` into the Chat's own slot before it asks for it.
    const slot = main && o.isolatedSlot ? [{ ...main, dir: o.isolatedSlot.slotDir }] : []
    if (await findAgyConversationOwner(slot, id, { filesOnly: true })) return main
    return findAgyConversationOwner(allAccounts, id)
  }

  const stored = await readOrcaChatChoice(stateDir, sessionId)
  if (stored === 'unreadable') {
    io.err(`sideby: ${UNREADABLE_CHOICE(sessionId)}`)
    return 1
  }
  let kept: OrcaChatChoice | null = stored
  // WHY: once a Chat may be an AI Task, no later start of it gets the user's dangerous flags back.
  let task = Boolean(kept?.aiTask)
  const likely = await pick(kept?.account ?? config.orca?.target ?? 'auto', false, false)
  // WHY: the first process only answers the handshake: a Chat that goes back to a conversation needs no room for a new one.
  let stand = likely.ok ? likely.account : undefined
  const byUse = [...allAccounts].sort((a, b) => (o.mainSignedOut ? Number(a.isMain) - Number(b.isMain) : 0))
  for (const a of stand ? [] : byUse) {
    const st = isAccountDisabled(a, config.disabled) ? null : await cachedAgyState(stateDir, a)
    if (st && st.login !== 'logged-out' && !st.expired) stand ??= a
  }
  if (!stand) {
    io.err(likely.ok ? 'sideby: no agy account is available.' : likely.error)
    return 1
  }
  const first = await launchOf(stand, task)
  if (!first.ok) {
    io.err(first.error)
    return 1
  }

  const readKept = async (): Promise<OrcaChatChoice | null> => {
    const c = await readOrcaChatChoice(stateDir, sessionId)
    if (c === 'unreadable') throw new Error(UNREADABLE_CHOICE(sessionId))
    return c
  }
  const genOf = async (ref: string | undefined): Promise<string | undefined> => {
    const dir = ref && allAccounts.find((a) => a.ref === ref)?.dir
    return dir ? accountGeneration(dir) : undefined
  }
  const keep = async (choice: OrcaChatChoice): Promise<boolean> => {
    const accountGen = await genOf(choice.account)
    const full: OrcaChatChoice = { ...choice, ...(accountGen ? { accountGen } : {}), guess: true }
    return writeOrcaChatChoice(stateDir, sessionId, full, { ifAbsent: true }).catch(() => {
      throw new Error(UNREADABLE_CHOICE(sessionId))
    })
  }
  const lost = async (): Promise<void> => {
    if ((await readKept())?.guess) await dropOrcaChatChoice(stateDir, sessionId)
  }
  /** WHY: `sideby ask` writes the choice under the Chat's id as soon as Orca names it, which beats any guess. */
  const choiceFromIntents = async (cwd: string | undefined): Promise<OrcaChatChoice | null> => {
    let hint = await hinted
    if (hint === 'unknown') hint = await readChatHint(sessionId, env, deps.inspectOrca)
    const read = hint === 'unknown' ? null : hint
    const intent = read?.prompt
      ? await claimOrcaChatIntent(stateDir, read.prompt, {
          ...(read.shortened ? { shortened: true } : {}),
          now: now(),
          keep,
          lost,
        })
      : null
    if (intent && !intent.shared) return intent
    // WHY: an AI Task runs without the user's own dangerous flags, so a Chat that may be one does too.
    const unsure = hint === 'unknown' || (read !== null && (!read.prompt || Boolean(read.shortened)))
    const maybeTask = unsure && (await aiTaskIntentWaits(stateDir, now()))
    // WHY: read after the intents, because the launcher takes its intent away only once this is written.
    const named = await readKept()
    if (named) return named
    for (let i = 0; (intent || maybeTask) && i < CHOICE_POLLS; i++) {
      await new Promise((r) => setTimeout(r, deps.choicePollMs ?? CHOICE_POLL_MS))
      const late = await readKept()
      if (late) return late
    }
    let guess: OrcaChatChoice | null = null
    if (intent) guess = { ...(intent.account ? { account: intent.account } : {}), aiTask: intent.aiTask }
    else if (hint === null) return null
    else if (maybeTask && (!read || read.prompt)) guess = { aiTask: true }
    else {
      const folder = cwd ?? env.PWD
      const blank = await claimOrcaBlankLaunchIntent(stateDir, {
        ...(folder ? { cwd: folder } : {}),
        now: now(),
      })
      if (blank || maybeTask) guess = { ...(blank ? { account: blank.account } : {}), aiTask: maybeTask }
    }
    if (!guess || (!guess.account && !guess.aiTask)) return null
    return (await keep(guess)) ? guess : readKept()
  }
  const chooseNew = async (
    cwd: string | undefined,
    current: ChatLaunch,
  ): Promise<RelayAnswer<{ launch: ChatLaunch }>> => {
    kept = (await readKept()) ?? (await choiceFromIntents(cwd))
    task = Boolean(kept?.aiTask)
    const asked = kept?.account
    const gen = await genOf(asked)
    if (kept?.accountGen && gen && !sameAccountGeneration(kept.accountGen, gen))
      return {
        ok: false,
        error: `sideby: ${asked} was removed and made again since this Orca Chat was opened. ${REBIND(sessionId)}`,
      }
    const picked = await pick(asked ?? config.orca?.target ?? 'auto', asked !== undefined, true)
    if (picked.ok) return launchOf(picked.account, task)
    if (asked && !picked.noRoom) return { ok: false, error: `${picked.error} ${REBIND(sessionId)}` }
    // ADR-0166: no room by cached Quota is Antigravity's to say, not a reason to refuse the Chat.
    return picked.noRoom ? launchOf(current.account, task) : picked
  }
  let holder: Account | undefined
  let wentBack = false
  let fresh: ReturnType<typeof chooseNew> | undefined

  return runAgyChatRelay<ChatLaunch>({
    realAgy: o.realAgy,
    io,
    clientIn: deps.acpProxy?.clientIn ?? process.stdin,
    clientOut: deps.acpProxy?.clientOut ?? process.stdout,
    spawnBackend: deps.acpProxy?.spawnBackend ?? defaultSpawnBackend,
    first: first.launch,
    choose: async (request, current) => {
      // WHY: asked again after a refusal, a Chat keeps the Account that holds its conversation, or the one picked before.
      if (request.kind === 'new') {
        if (holder) return launchOf(holder, task)
        fresh ??= chooseNew(request.cwd, current)
        return fresh
      }
      wentBack = true
      const owner = await ownerOf(request.conversationId)
      // ADR-0166: held by no Account, so agy itself refuses it and Orca then asks for a new conversation.
      if (!owner) return { ok: true, launch: current }
      if (isAccountDisabled(owner, config.disabled))
        return {
          ok: false,
          error: `sideby: this Orca Chat's conversation is in ${owner.ref}, which is disabled; run \`sideby enable ${owner.ref}\` to resume it. To use another account instead: \`sideby orca rebind ${sessionId} auto --yes\`.`,
        }
      const st = await cachedAgyState(stateDir, owner)
      if (st.login === 'logged-out' || st.expired)
        return {
          ok: false,
          error: `sideby: ${owner.ref} is not signed in; run \`sideby login ${owner.ref}\` and reopen this Chat. To use another account instead: \`sideby orca rebind ${sessionId} auto --yes\`.`,
        }
      holder = owner
      return launchOf(owner, task)
    },
    settled: async (launch, request) => {
      const saved = await bindOrcaChatIfAbsent(stateDir, sessionId, launch.account, 'agy', now(), {
        origin: 'shim',
      })
      if (!saved.ok)
        return { ok: false, error: `sideby: failed to save Orca Chat binding (${saved.reason}).` }
      if (saved.binding.account !== launch.account.ref)
        return {
          ok: false,
          error: `sideby: another start of this Chat chose ${saved.binding.account}; send your message again.`,
        }
      await dropOrcaChatChoice(stateDir, sessionId)
      const hint =
        request.kind === 'new' && !wentBack && saved.created && config.orca?.autoTag ? await hinted : null
      if (hint && hint !== 'unknown') void tagNewChat(launch.account, hint)
      return { ok: true }
    },
  })

  async function tagNewChat(account: Account, hint: ChatHint): Promise<void> {
    try {
      const title = await newChatTitle(sessionId, hint, env, deps.inspectOrca)
      if (!title) return
      const tagged = formatTaggedChatTitle(title, resolveShimAccountLabel(account, allAccounts, config))
      if (tagged.ok && tagged.changed) await tagOrcaChat(env, sessionId, tagged.title, deps.inspectOrca)
    } catch {}
  }
}
