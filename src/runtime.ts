// The one service layer the CLI and the Panel share.

import {
  type AccountRefError,
  aliasesByAccount,
  discoverAccounts,
  mainDirOf,
  resolveRef,
  startArgsOf,
} from './core/accounts.ts'
import {
  type AdvisorChange,
  type AdvisorChoice,
  type AdvisorSeen,
  type AdvisorStatus,
  advisorStatus,
  checkAdvisorAccount,
  setAdvisor,
  setAdvisorUnlock,
  undoAdvisor,
} from './core/advisor.ts'
import {
  claudeLiveRuns,
  type FoldRecord,
  type LiveRuns,
  type MemoryDoctorContext,
  type MemoryStatus,
  mainMemoryFindings,
  memoryFindings,
  memoryHookPart,
  memorySettingsLine,
  memorySkipLine,
  memoryStatus,
  memoryTarget,
  readFolds,
  systemTrash,
  type Trash,
} from './core/claude-memory.ts'
import {
  carryLine,
  carryTrust,
  type TrustContext,
  type TrustStatus,
  trustStatus,
  type UndoItem,
  undoCarries,
} from './core/claude-trust.ts'
import {
  type AliasValue,
  addConfigAlias,
  addConfigPickCommand,
  aiTaskPermissions,
  aliasAccount,
  aliasArgs,
  aliasProblem,
  aliasRefs,
  type Config,
  type DisabledConfig,
  type DisplayConfig,
  editConfigClaude,
  editConfigDisabled,
  editConfigDisplay,
  editConfigOrca,
  editConfigQuotaCheck,
  editManualSkills,
  editSkillWorkflow,
  familyArgsOf,
  type HandoffSettings,
  handoffSettings,
  loadConfig,
  type OrcaSurface,
  orcaSurfaceOf,
  removeConfigAlias,
  removeConfigPickCommand,
  setFamilyArgs as writeFamilyArgs,
} from './core/config.ts'
import { type CreateResult, createAccount } from './core/create.ts'
import { bindDesktopDeps, checkAppData, type DesktopDeps, desktopStatuses } from './core/desktop-app.ts'
import type { DesktopPresenceProbe } from './core/desktop-presence.ts'
import { disabledLaunchError, isAccountDisabled, isFamilyDisabled } from './core/disabled.ts'
import { applyFixes, type DoctorReport, runDoctor } from './core/doctor.ts'
import { hostSettingsFile } from './core/edit-settings.ts'
import {
  DECIDED_BY_ENV,
  decidedByMark,
  fetchTrace,
  readNetworkGuard,
  type TraceFetcher,
} from './core/egress.ts'
import { UserError } from './core/errors.ts'
import { persistedMemos } from './core/file-memo.ts'
import {
  activePicks,
  type HandoffCandidate,
  type HandoffPlan,
  loginGone,
  loginLoad,
  type PickRecord,
  planHandoff,
} from './core/handoff.ts'
import { handoffFindings, tapState } from './core/handoff-doctor.ts'
import {
  type HandoffDecision,
  type SelectCandidate,
  selectNext,
  type UsedAccount,
} from './core/handoff-select.ts'
import { identityOf } from './core/identity.ts'
import { inboundFindings } from './core/inbound.ts'
import {
  type DoctorHistory,
  type DoctorScope,
  mergeDoctorHistory,
  readDoctorHistory,
  writeDoctorHistory,
} from './core/last-doctor.ts'
import {
  accountEnv,
  accountTitleSetup,
  beforeDashes,
  brokenOnPath,
  type HostLaunch,
  type LaunchCommandOptions,
  launchCommand,
  type PreparedLaunch,
  prepareLaunch,
  which,
} from './core/launch.ts'
import {
  confirmedSpends,
  isOutcome,
  LimitResetError,
  type LimitResetPlan,
  type LimitResetRecord,
  type LimitResetResult,
  limitResetFile,
  loginUnchanged,
  newLimitResetRecord,
  outcomeMessage,
  planExpired,
  pruneLimitResetRecords,
  readLimitResetRecord,
  sameAccounts,
  scanLimitResetRecords,
  spent,
  takeLimitResetLock,
  unreadableRecordsMessage,
  unresolvedFor,
  writeLimitResetRecord,
} from './core/limit-reset.ts'
import { mapLimit } from './core/live-sessions-procs.ts'
import {
  loginMarkFile,
  readLoginLost,
  readLoginMark,
  writeLoginLost,
  writeLoginMark,
} from './core/login-mark.ts'
import { memoStore } from './core/memo-store.ts'
import {
  applyMergeAccount,
  changedSince,
  type MergeDeps,
  MergeError,
  type MergePlan,
  type MergeResult,
  planMergeAccount,
  takeMergeLock,
} from './core/merge.ts'
import {
  codexNetworkTrustLine,
  type EgressAhead,
  egressAhead,
  guardLaunch,
  guardOn,
  ipChangedLine,
  type ListenerProbe,
  type NetworkDiagnosis,
  type NetworkExit,
  type NetworkOverview,
  type NetworkSystemDeps,
  networkDiagnose,
  networkExits,
  networkHookPart,
  networkOverview,
  networkSettingsLine,
} from './core/network.ts'
import { ORCA_STRUCTURED_VAR, type OrcaAgentListRunner, orcaAgents } from './core/orca-chat.ts'
import {
  countNonMainBindings,
  ensureOrcaChatBinding,
  importLegacyOrcaBindings,
  lookupOrcaChatBinding,
  orcaChatSessionId,
  readOrcaChatBinding,
  rebindOrcaChat,
  snapshotPreExistingChats,
  writeOrcaSetupMeta,
} from './core/orca-chat-bindings.ts'
import {
  applyOrcaSetup,
  applyOrcaTeardown,
  checkOrcaShimStatus,
  formatTaggedChatTitle,
  inspectOrcaAntigravity,
  invalidateOrcaShimCaches,
  type LoginPathProbe,
  type OrcaAntigravityState,
  type OrcaCommandRunner,
  type OrcaSetupPlan,
  type OrcaShimStatus,
  orcaShimActiveInPath,
  planOrcaSetup,
  planOrcaTeardown,
  tagOrcaChat,
} from './core/orca-shim.ts'
import { type Paths, resolvePaths, tildify } from './core/paths.ts'
import { choosePick, type PickChoice, suggestPickName } from './core/pick-commands.ts'
import {
  PROGRESS_FAMILIES,
  type ProgressView,
  progressHookPart,
  progressSettingsLine,
  progressView,
  setProgress,
} from './core/progress.ts'
import { PROGRESS_ENV, validEvery } from './core/progress-state.ts'
import { categoryReader, type ProjectCategories } from './core/project-categories.ts'
import { LAUNCH_PROMPTS_ENV, LAUNCH_PROMPTS_UNSET } from './core/prompt-origin.ts'
import {
  FETCH_TIMEOUT_MS,
  fetchedQuota,
  loginProblemOf,
  type QuotaAskHint,
  type QuotaFetchMode,
  quotaCheckOff,
  shownQuota,
} from './core/quota-fetch.ts'
import { takeoverLimits } from './core/quota-levels.ts'
import { type QuotaStoreEntry, quotaStoreFile, readQuotaStore } from './core/quota-store.ts'
import {
  type RemoteControlChange,
  type RemoteControlGroup,
  remoteControlGroups,
  turnRemoteControlOff,
  turnRemoteControlOn,
  undoRemoteControlOff,
} from './core/remote-control.ts'
import { applyRemoveAccount, planRemoveAccount, type RemovePlan, type RemoveResult } from './core/remove.ts'
import { findResumeRoute } from './core/resume.ts'
import {
  type LoginMember,
  loginComparisonKey,
  SAME_LOGIN_FAMILIES,
  sameLoginGroups,
  sharedQuota,
} from './core/same-login.ts'
import { type SessionHookPart, sessionHookArgs } from './core/session-hooks.ts'
import { shareMeaning } from './core/share-meaning.ts'
import { markBlockedExtraShareItem, normalizeShareRelPath, overlapsSharePath } from './core/share-modes.ts'
import {
  SHELLS,
  type Shell,
  type ShellInitWrite,
  shellInitGeneration,
  shellInitScript,
  shellInitStampFile,
  writeShellInitFile,
  writeShellInitStamp,
} from './core/shell-init.ts'
import {
  applyRepoFiles,
  deliveryOf,
  hostModes,
  type RepoFileDelivery,
  type RepoFileFailure,
  type RepoFilesPlan,
  refreshAtLaunch,
  repoFilesPlan,
  SKILL_DELIVERIES,
  type SkillHost,
} from './core/skill-delivery.ts'
import { listSkills, manualSkills, type SkillList, skillFoldersNamed } from './core/skill-list.ts'
import {
  type RepoLayer,
  type RepoSkills,
  repoLayers,
  type SessionSkills,
  type SkillScope,
  scopePath,
  sessionSkills,
  skillScopeHookPart,
  skillScopeOwnLines,
} from './core/skill-scopes.ts'
import type { SkillWorkflowChoice } from './core/skill-workflows.ts'
import { type SpeedOverview, speedOverview } from './core/speed.ts'
import { type SpeedGrokSetup, speedGrokSetup } from './core/speed-grok.ts'
import { systemTrash as systemTrashIn } from './core/trash.ts'
import {
  groupSuggestion,
  MAX_COMPACT_WINDOW,
  MIN_COMPACT_WINDOW,
  type TuneEntry,
  type TuneGroup,
} from './core/tuning.ts'
import {
  applyTune,
  planTuneApply,
  readTuneSettings,
  settingsFileOf,
  type TuneApplyPlan,
  type TuneChange,
  type TuneUndoRecord,
  tuneUndoInfo,
  undoTune,
} from './core/tuning-apply.ts'
import {
  codexUnattendedTrustLine,
  UNATTENDED_SETUP_FAMILIES,
  UNATTENDED_SUPPORT,
  type UnattendedStatus,
  unattendedFamilyLine,
  unattendedHookPart,
  unattendedNeedSetupLine,
  unattendedSettingsLine,
  unattendedStatus,
} from './core/unattended.ts'
import { type AgyUnattendedSetup, agyUnattendedSetup } from './core/unattended-agy.ts'
import { grokUnattendedSetup } from './core/unattended-grok.ts'
import { UNATTENDED_ENV } from './core/unattended-state.ts'
import { inCi } from './core/update.ts'
import { packageVersion } from './core/version.ts'
import { agyLaunchDirProblem } from './families/agy/index.ts'
import { detectOrcaIsolatedSlotArgs, findAgyDirFlag, isOrcaDiscoverySlotArgs } from './families/agy/layout.ts'
import { AGY_SKIP_VALUE_FLAGS, isAgyAcpLaunch, withAgyMod } from './families/agy/mod.ts'
import { claudeJsonOf } from './families/claude/index.ts'
import { withClaudeMod, withOrcaAgentView } from './families/claude/mod.ts'
import { BUILTIN_PLUGINS } from './families/index.ts'
import { LOGIN_KEY_READERS } from './families/login-keys.ts'
import { piModFile, withPiMod } from './families/pi/mod.ts'
import { hasOption } from './families/shared/handoff-args.ts'
import { HookBus } from './plugins/bus.ts'
import { type BuiltinPlugin, type LoadedPlugin, loadPlugins, type PluginLoadError } from './plugins/loader.ts'
import type {
  Account,
  AccountIdentity,
  Env,
  FamilyDef,
  LimitResetOutcome,
  LoginEvents,
  LoginProblem,
  LoginState,
  QuotaResult,
  QuotaSetup,
  QuotaSetupPlan,
  ReadContext,
  SharedItemDef,
  ShareMode,
  TuningResult,
  UnattendedEndedContext,
  UsageResult,
} from './types.ts'

export type { AccountIdentity, AccountRefError, DoctorHistory, Shell, ShellInitWrite }

/** How `sideby resume` starts the Host (spec §3.15). */
export interface ResumeLaunch {
  launch: HostLaunch
  /** The session the Host arguments resume by id, when they name one. */
  sessionId?: string
  /**
   * Set when the session lives in a non-main Account and `launch` starts that Account as `run` would, with `run` the
   * Main Account that holds it, or with `newSession` the Account (main included) that started a session the Host never
   * saved.
   */
  account?: Account
  /** Set when the session was never saved: `launch` starts a new session in `account` without the resume (ADR-0009). */
  newSession?: true
  /**
   * Set when `account` is the Main Account and config `handoff.auto` is on (ADR-0059): the caller starts it exactly as
   * `sideby run <account> -- <args>` would, so Auto Handoff applies, instead of `launch` (the Host unchanged).
   */
  run?: { args: string[] }
}

/** The Account a by-id resume starts in, and the Host arguments to start it with (`Runtime.resumeTarget`). */
export interface ResumeTarget {
  sessionId: string
  account: Account
  args: string[]
  /** The session was never saved: `args` start a new session instead (ADR-0009). */
  newSession?: true
}

/** What happened to the alias asked for with a new Account. */
export interface AliasResult {
  name: string
  /** True when the config now maps the alias to the new Account (also when it already did). */
  added: boolean
  message?: string
}

/** What `sideby alias add|rm` did; `ok` is false when a shell-init file was not rewritten. */
export interface AliasEditResult {
  ok: boolean
  alias: string
  /**
   * `confirm`: a Pick Command would hide a command on PATH, so nothing was written until the user agrees.
   * `renamed`: `alias` is the new name and `renamedFrom` the old one.
   */
  status: 'added' | 'exists' | 'removed' | 'absent' | 'confirm' | 'renamed'
  /** The old name, for `renamed`. */
  renamedFrom?: string
  /** `pick` for a Pick Command, `account` for an Alias; absent for `absent`. */
  kind?: 'account' | 'pick'
  /** The Account ref the alias starts (for `rm`, started before it was removed). */
  account?: string
  /** The Family a Pick Command picks in. */
  family?: string
  /** The command on PATH a Pick Command of this name hides in the shell (`/usr/bin/cc`). */
  shadows?: string
  /** Host arguments the alias adds to `sideby run`; absent when there are none. */
  args?: string[]
  /** One entry per file in config `shellInitFile`; absent when none is configured. */
  shellInitFiles?: ShellInitWrite[]
}

/** `createAccount` plus the alias and shell-init files it wrote; `ok` is false when either failed. */
export interface CreateAccountResult extends CreateResult {
  alias?: AliasResult
  /** One entry per file in config `shellInitFile`; absent when none is configured. */
  shellInitFiles?: ShellInitWrite[]
}

export interface FamilyInfo {
  id: string
  title: string
  bin: string
  installUrl: string
  installCommand?: string
  installed: boolean
  /** A `bin` on PATH that exists but cannot run (an interrupted upgrade); set only when `installed` is false. */
  brokenBin?: string
  /** Plugin that provides the Family. */
  plugin: string
  /** The Family can estimate a Compaction Threshold (spec §3.18). */
  tuning: boolean
  /** The Host's settings file that `sideby edit` opens (spec §3.30), relative to the account directory. */
  settingsFile?: string
  /** Set when this Family does not support `proxy.env` API key accounts (ADR-0090). */
  noApi?: true
  /** Set when this Family does not rank Accounts by Quota in Handoff or Pick Commands (ADR-0090). */
  noHandoff?: true
  /** Primary quota model group ranked for this Family when its Quota has only per-group windows (ADR-0091). */
  pickGroup?: string
  /** Set only for a Main-only Family: sideby knows only its Main Account and creates no other (ADR-0047). */
  mainOnly?: true
  /** Relative to HOME: `{ main: '.claude', account: '.claude-<name>' }`. */
  layout?: { main: string; account?: string }
  /** Hidden from the lists (spec §3.25); set by `sideby list` only, absent when shown. */
  hidden?: true
  /** WHY: operational pause state (ADR-0095); present when the whole Family is disabled. */
  disabled?: true
  /** Default Host arguments passed for every account of this Family (`families.<id>.args`, ADR-0097). */
  defaultArgs?: string[]
}

/** One Shared Item as `sideby families` reports it (spec §3.16). */
export interface SharedItemInfo {
  path: string
  mode: ShareMode
  key?: string
  mainPath?: string
  credential?: boolean
  noSymlink?: boolean
  /** `family` from the FamilyDef, `config` from `extraSharedItems`. */
  source: 'family' | 'config'
  /** What the item looks like in an Account, in one fixed sentence. */
  meaning: string
}

/** A Family's facts for agents and docs: FamilyInfo plus layout, sign-in, sources and Shared Items (spec §3.16). */
export interface FamilyDetail extends FamilyInfo {
  /** Relative to HOME: `{ main: '.claude', account: '.claude-<name>' }`. */
  layout: { main: string; account?: string }
  /** Left out for a Main-only Family (ADR-0047) or one using `selectArgs` (ADR-0090). */
  selectVar?: string
  /** Set when this Family selects non-main Accounts with Host arguments (ADR-0090). */
  selectArgs?: true
  /** `args` is null when sign-in happens inside the Host. */
  login: { args: string[] | null; hint: string }
  quota: boolean
  usage: boolean
  quotaSetup: boolean
  shared: SharedItemInfo[]
}

export interface AccountStatus extends Account {
  familyTitle: string
  hostInstalled: boolean
  /** `not-needed` for API Accounts, which authenticate with their Secret File. */
  login: LoginState | 'not-needed'
  /**
   * Set when the Account is signed in but its Host has reported that the login expired (an Expired Login, ADR-0071).
   * Only for Subscription Accounts of a Family that can tell.
   */
  loginProblem?: LoginProblem
  model?: string
  /** Who the Account is signed in as (email, organization), when its Family can tell. */
  identity?: AccountIdentity
  /**
   * The other Accounts signed in as the same login, which share its Quota (spec §3.21); absent when there are none.
   */
  sameLogin?: string[]
  /** Pinned to the top of its Family (spec §3.25); set by `sideby list` only, absent when not pinned. */
  pinned?: true
  /** Hidden from the lists (spec §3.25); set by `sideby list` only, absent when shown. */
  hidden?: true
  /** WHY: operational pause state (ADR-0095); present when this Account or its Family is disabled. */
  disabled?: true
  /** Plugin errors met while reading this Account (for example an unreadable settings file). */
  problems?: string[]
  /**
   * The Family's Desktop App for this Account (spec §3.20): macOS only, Subscription Accounts of claude and codex.
   * Filled by `sideby list` and the Panel, which list processes once for all Accounts; `status()` leaves it out.
   */
  desktopApp?: { app: string; installed: boolean; running: boolean }
}

export interface DoctorOptions {
  /** Family id or Account ref; all Accounts when omitted. */
  target?: string
  fix?: boolean
  force?: boolean
  /** Record this run as the last Doctor run (default true). A read-only Panel passes false. */
  persist?: boolean
}

/** A Family's one-time quota setup, bound to this Runtime's context. */
export interface BoundQuotaSetup {
  family: string
  summary: string
  plan(): Promise<QuotaSetupPlan>
  apply(): Promise<QuotaSetupPlan>
  teardown(): Promise<{ ok: boolean; message: string; diff?: string }>
}

export interface OrcaRebindPlan {
  sessionId: string
  previous?: string
  account: string
  accountLabel: string
  changed: boolean
}

export interface Runtime {
  paths: Paths
  config: Config
  env: Env
  families: ReadonlyMap<string, FamilyDef>
  plugins: readonly LoadedPlugin[]
  pluginErrors: readonly PluginLoadError[]
  /** The Project Categories a Plugin gives these Projects (spec §3.33), or undefined when no Plugin sorts them. */
  projectCategories(projects: string[]): Promise<ProjectCategories | undefined>
  /** The Plugin whose Project Categories are used, if any. */
  projectCategoriesFrom?: string
  familyInfo(): Promise<FamilyInfo[]>
  /** Every loaded Family with its layout, sign-in, quota support and Shared Items (config extras included). */
  familyDetails(): Promise<FamilyDetail[]>
  /** Sets or clears default Host arguments for a Family (`families.<id>.args`, ADR-0097). */
  setFamilyArgs(
    familyId: string,
    args: readonly string[],
    opts?: { dryRun?: boolean },
  ): Promise<{
    family: string
    title: string
    before: string[]
    after: string[]
    changed: boolean
    file: string
  }>
  accounts(): Promise<Account[]>
  resolve(ref: string): Promise<Account>
  status(account: Account): Promise<AccountStatus>
  doctor(opts?: DoctorOptions): Promise<DoctorReport>
  /**
   * Doctor plus the merged history it produces (written unless `persist: false`), so a read-only caller
   * still sees the result in context.
   */
  doctorWithHistory(opts?: DoctorOptions): Promise<{ report: DoctorReport; history: DoctorHistory }>
  /** Latest Doctor result per Account and per Family, if any check was recorded. */
  doctorHistory(): Promise<DoctorHistory | undefined>
  /** Every Family's quota setup with its current plan; a plan that throws is reported as `blocked`. */
  quotaSetups(): Promise<{ family: string; summary: string; plan: QuotaSetupPlan }[]>
  /** One Family's quota setup; throws UnknownFamilyError or a UserError when the Family has none. */
  quotaSetup(familyId: string): BoundQuotaSetup
  /** One Family's handoff hook setup (spec §3.17, Grok); throws a UserError when the Family needs none. */
  handoffSetup(familyId: string): BoundQuotaSetup
  /**
   * Creates the Account, then (when `alias` is given) adds it to the config `aliases`, then rewrites every
   * `shellInitFile`. An alias that is invalid or taken is refused before anything is created; a failure to write
   * it afterwards leaves the Account in place and is reported in `alias`.
   */
  createAccount(
    family: string,
    name: string,
    opts?: { api?: boolean; alias?: string },
  ): Promise<CreateAccountResult>
  /**
   * Adds a short command for an existing Account (`target` is a ref, a unique name or an alias, saved as the ref),
   * with Host arguments for `sideby run`, then rewrites every `shellInitFile`. Refuses a taken name.
   */
  addAlias(alias: string, target: string, args?: readonly string[]): Promise<AliasEditResult>
  /** Removes a short command from the config, then rewrites every `shellInitFile`. */
  removeAlias(alias: string): Promise<AliasEditResult>
  /** Previews removing a non-main Account (spec §3.46, ADR-0087) without touching disk or config. */
  removeAccountPlan(ref: string): Promise<RemovePlan>
  /** Moves a non-main Account to the trash and cleans up its aliases, display entries, handoff order and cache. */
  removeAccount(ref: string): Promise<RemoveResult & { shellInitFiles?: ShellInitWrite[] }>
  /** Previews folding a duplicate Claude folder of the Main Account's login into it (spec §3.66, ADR-0144). */
  mergeAccountPlan(ref: string): Promise<MergePlan>
  /**
   * ADR-0144: moves that folder's sessions and memory into the Main Account, points its short commands, `ask.account`,
   * pin and Handoff Order entries at the Main Account, then moves the folder to the trash as `removeAccount` does.
   */
  mergeAccount(
    ref: string,
    o?: { fingerprint?: string },
  ): Promise<MergeResult & { shellInitFiles?: ShellInitWrite[] }>
  /**
   * Gives an Alias a new name: the new one starts the same Account with the same arguments, then the old one is
   * removed and every `shellInitFile` rewritten. Refuses a Pick Command, a missing alias and a taken name.
   */
  renameAlias(from: string, to: string): Promise<AliasEditResult>
  /**
   * Adds a Pick Command (spec §3.13, ADR-0035), then rewrites every `shellInitFile`. Without `opts.yes` it only
   * returns `confirm`, with the command on PATH the name would hide, and writes nothing. Refuses a name taken by an
   * Alias or another Family.
   */
  addPickCommand(name: string, family: string, opts?: { yes?: boolean }): Promise<AliasEditResult>
  /** The Family a Pick Command picks in, or undefined when `name` is not one. */
  pickCommandFamily(name: string): string | undefined
  /**
   * The Account the Pick Command `name` starts now, or why it starts nothing (ADR-0035). With `record` the caller
   * starts it, so a Pick Record is written for it (ADR-0083) and given to `recorded`; without, it is a preview.
   */
  pickChoice(
    name: string,
    opts?: { record?: boolean; recorded?: (rec: PickRecord) => void; args?: readonly string[] },
  ): Promise<{ name: string; family: string; choice: PickChoice }>
  /**
   * The Account a start in `family` makes now, by the rules of a Pick Command of that Family (`pickChoice`), whether
   * or not it has one: the Panel's "Best to use now" card (spec §3.45). `record` as in `pickChoice`.
   */
  familyPick(
    family: string,
    opts?: { record?: boolean; recorded?: (rec: PickRecord) => void; args?: readonly string[] },
  ): Promise<{ family: string; choice: PickChoice }>
  /**
   * The Pick Command to offer for a Family: the existing one, else a free name following its Aliases (or cc, cx, gk),
   * with the command on PATH it would hide, or `name: null` when no such name is free (the user types one); null when
   * the Family has fewer than two Subscription Accounts. `all` saves discovering the Accounts again.
   */
  pickSuggestion(
    family: string,
    all?: readonly Account[],
  ): Promise<{ name: string | null; exists: boolean; shadows?: string } | null>
  /** Why `alias` cannot start `ref` (shell-safe, not reserved, not taken by another Account), or null. */
  aliasProblem(alias: string, ref: string): string | null
  /** What `sideby shell-init <shell>` prints, from the Accounts on disk and the config aliases. */
  shellInitScript(shell: Shell): Promise<string>
  /**
   * Rewrites the configured `shellInitFile` of each shell (all configured ones by default), and the Shell Init Stamp
   * that makes open terminals reload their short commands (spec §3.13).
   */
  writeShellInitFiles(shells?: readonly Shell[]): Promise<ShellInitWrite[]>
  /**
   * `opts.aiTask`: the Launch is an AI Task's (spec §3.28), so the Family's `aiTaskArgs` removes every permission
   * bypass from it (ADR-0031), unless config `ask.permissions` is `account` (ADR-0070). `sideby run` never sets it.
   */
  prepareLaunch(
    ref: string,
    userArgs: readonly string[],
    command: 'run' | 'login',
    opts?: {
      aiTask?: boolean
      /**
       * ADR-0150: one headless answer to a side question. Only `userArgs` and the Family's own defaults reach the Host:
       * no configured arguments, mods or session hooks. Network Guard still decides whether it may start.
       */
      sideAnswer?: boolean
      /** WHY: spec §3.64 item 23: what `egressAhead` gave for this Account. */
      egress?: EgressAhead
      ignoreNetwork?: boolean
      unattended?: boolean
      replaceIfRemoved?: boolean
    },
  ): Promise<PreparedLaunch>
  /**
   * WHY: spec §3.64 item 23, internal: begins Network Guard's check for a Launch of this Account that is prepared next, while the caller
   * gets ready. It decides nothing: `prepareLaunch` does, with the same one request. ADR-0006: a Portal may hold a Runtime without it.
   */
  egressAhead?(ref: string): EgressAhead
  /** Network Guard's state (spec §3.35): the cached result per address, or with `check` one request per address. */
  networkStatus(opts?: { check?: boolean }): Promise<NetworkOverview>
  /** Offline route, TCP listener and cached Guard diagnosis; never sends a trace. */
  networkDiagnose(): Promise<NetworkDiagnosis>
  /** The exit address each trace address sees now, in clear (ADR-0099 amendment): one request per address. */
  networkExits(): Promise<NetworkExit[]>
  /**
   * Unattended Mode (spec §3.37): whether it is on and why, until when, the Schedule, the open Pending Decisions and
   * which Families' sessions it covers. Read fresh on every call.
   */
  unattendedStatus(): Promise<UnattendedStatus>
  /** Plan, apply and teardown for a Family that installs Unattended Mode into its global hooks file (ADR-0089). */
  unattendedSetup?(family: string): AgyUnattendedSetup
  /** Output speed (spec §3.52, ADR-0109): for each Host the user has an Account of, whether its sessions show it. */
  speedStatus(known?: readonly Account[]): Promise<SpeedOverview>
  /** Plan, apply and teardown of the speed status line in each Grok Account (ADR-0109); a UserError for another Family. */
  speedSetup(family: string): SpeedGrokSetup
  /**
   * Runs every Plugin's `unattended.ended` hook for one stretch that ended; a failing Plugin affects only itself and is
   * returned with its error.
   */
  unattendedEnded(ctx: UnattendedEndedContext): Promise<{ plugin: string; error: string }[]>
  /**
   * The Host and arguments `prepareLaunch` starts from, without reading the Secret File or running `launch.before`
   * hooks: what a preview may show before the user agrees to start anything.
   */
  launchCommand(
    ref: string,
    userArgs: readonly string[],
    command: 'run' | 'login',
  ): Promise<{ account: Account; family: FamilyDef; bin: string; args: string[] }>
  /**
   * Starts the non-main Account that holds the session the Host arguments resume, or else the Host unchanged
   * (spec §3.15). Throws UnknownFamilyError, or a UserError when the Family cannot route sessions.
   */
  resumeLaunch(
    familyId: string,
    userArgs: readonly string[],
    opts?: { ignoreNetwork?: boolean; unattended?: boolean },
  ): Promise<ResumeLaunch>
  /**
   * Where the Host arguments' by-id resume belongs (spec §3.13 "按 id 恢复", §3.15): the Account that holds the session
   * (main included) with the arguments unchanged, or the one that started a never-saved session with the resume taken
   * out; null when they resume nothing by id, the Family cannot route, or no Account has the session.
   */
  resumeTarget(familyId: string, userArgs: readonly string[]): Promise<ResumeTarget | null>
  /** The model these Host arguments name, whose own window then counts in a pick (ADR-0145). */
  namedModel(familyId: string, args: readonly string[]): string | undefined
  /** Primary model group ranked for a Family whose Quota only reports per-group windows (ADR-0091). */
  quotaGroup(familyId: string): string | undefined
  /**
   * The existing Account previously bound to this Orca structured Chat (`ORCA_AGENT_SESSION_ID`), or null when
   * unbound, outside an Orca `agy acp` launch, or when the bound Account no longer exists (ADR-0091).
   */
  orcaChatAccount(
    familyId: string,
    userArgs: readonly string[],
  ): Promise<{ orcaSessionId: string; account: Account } | null>
  /** Records the Account serving an Orca structured `agy acp` Chat for future wakes (ADR-0091, ADR-0096). */
  recordOrcaChatAccount(
    account: Account,
    userArgs: readonly string[],
    opts?: { replaceIfRemoved?: boolean },
  ): Promise<void>
  /**
   * The Account's Quota. For an Account of a Same Login (spec §3.21) it is the group's freshest reading, with `from`
   * naming the Account it was read from when that is another one.
   */
  quota(account: Account, opts?: { fetch?: QuotaFetchMode }): Promise<QuotaResult>
  /**
   * Asks every Family that fetches Quota (spec §3.26) again now, for `only` or every signed-in subscription Account,
   * and waits for the answers; a Same Login among them is asked once. Fetching that is turned off stays off.
   */
  refreshQuota(only?: readonly Account[]): Promise<void>
  /**
   * The Account whose Host sideby asks for `account`'s Quota (spec §3.26): itself, or, in a Same Login, its first
   * Account that is signed in and has no Expired Login, since the group is one vendor Quota and is asked once.
   */
  quotaAsker(account: Account): Promise<Account>
  /**
   * What `account` offers for a Limit Reset (spec §3.40, ADR-0072): `use` when its Host can spend one after a
   * confirmation, `page` with the vendor's page when a Limit Reset is spent only there, null for neither (an API
   * Account included).
   */
  limitResetKind(account: Account): { kind: 'use' } | { kind: 'page'; url: string } | null
  /**
   * What the user confirms before one Limit Reset of `account` is spent: the Quota and the count, read from the Host
   * now, the Accounts of its Same Login and the operation to confirm. Spends nothing. Throws a `LimitResetError`
   * when the Account's Host cannot spend one.
   */
  limitResetPlan(account: Account): Promise<LimitResetPlan>
  /**
   * Spends one Limit Reset of `account` for the plan `operationId` names, which the user confirmed; it cannot be
   * undone. One spend at a time per Same Login, across processes. An earlier attempt of that login without a final
   * answer is asked again with its own key instead. Then the Quota is read at once. Throws a `LimitResetError` (with
   * the `operationId` to retry) when the Host gave no final answer (`outcome-unknown`), or answered but the answer
   * could not be recorded (`outcome-not-saved`; the message says what the Host answered). An operation that already
   * has its answer says it again without a second request, reading the Quota when what is kept is from before the
   * spend. Never called by sideby itself: not from Auto Handoff, `next`, a hook, a session under Unattended Mode, or
   * in CI.
   */
  limitResetUse(account: Account, operationId: string): Promise<LimitResetResult>
  /** Families that fetch Quota, with their switch (config `quota.check.<family>`) and why it is off, if it is. */
  quotaChecks(): QuotaCheckInfo[]
  /** Turns a Family's Quota fetching on (removes the key) or off (`quota.check.<family>: false`). */
  setQuotaCheck(family: string, on: boolean): Promise<{ changed: boolean }>
  /** Progress Reminders (spec §3.42): whether they are on, how often, and for which Families. */
  progressView(): ProgressView
  /** Turns Progress Reminders on with `every` minutes, or off (undefined); writes only config `progress`. */
  setProgress(every: number | undefined): Promise<{ changed: boolean; before?: number; after?: number }>
  /** The config `display` (spec §3.25), or an empty object. */
  displayOrder(): DisplayConfig
  /** Replaces the config `display`; undefined or empty removes it. Returns what the file now holds. */
  setDisplayOrder(display: DisplayConfig | undefined): Promise<DisplayConfig>
  /** WHY: config `disabled` state (ADR-0095), or an empty object. */
  disabled(): DisabledConfig
  /** WHY: replaces config `disabled` (or applies an atomic mutator with concurrent retry, F09) and drops the key when empty. */
  setDisabled(
    disabled:
      | DisabledConfig
      | undefined
      | ((current: DisabledConfig | undefined) => DisabledConfig | undefined),
  ): Promise<DisabledConfig>
  /** The other Accounts signed in as the same login as this one (spec §3.21), in discovery order; empty when none. */
  sameLogin(account: Account): Promise<string[]>
  /** The Account's Expired Login (ADR-0071), or undefined when it has none or its Family cannot tell. */
  loginProblem(account: Account): Promise<LoginProblem | undefined>
  /** ADR-0158: a session just proved that this Account's sign-in is gone. Subscription Accounts only. */
  loginLost(account: Account, at?: Date): Promise<void>
  /** ADR-0158: one desktop notification for each time this Account's sign-in ended; nothing while it works. */
  remindLogin(account: Account): Promise<void>
  /**
   * After a sign-in that sideby started finished with exit 0 (ADR-0071 Q9): remembers when, and asks the Account's
   * Quota once when Quota checks are on, so a good answer clears an Expired Login. Returns what is left of it.
   */
  afterLogin(account: Account): Promise<{ loginProblem?: LoginProblem; checked: boolean }>
  usage(account: Account): Promise<UsageResult>
  /** Estimated Compaction Threshold per model for one Account (spec §3.18); read-only. */
  tuning(account: Account): Promise<TuningResult>
  /** Suggestions grouped by settings file (Accounts sharing a file share one), with every listed Account's details. */
  tuneGroups(only?: Account): Promise<{ accounts: TuneEntry[]; groups: TuneGroup[] }>
  /** What using a suggested size would change in the Account's settings; writes nothing (spec §3.18, ADR-0012). */
  tuneApplyPlan(account: Account, value: number | null): Promise<TuneApplyPlan>
  /** Writes the size into the Account's settings (one key; null goes back to the default), and remembers how to undo it. */
  tuneApply(account: Account, value: number | null): Promise<TuneChange>
  /** Puts the setting back as it was, only while it still holds what sideby wrote. */
  tuneUndo(account: Account): Promise<{ ok: boolean; message: string }>
  /** What could be undone for the Account, or null. */
  tuneUndoInfo(account: Account): Promise<TuneUndoRecord | null>
  /** Whether each Claude settings file starts Remote Control by itself (spec §3.22, ADR-0017); grouped by file. */
  remoteControl(): Promise<RemoteControlGroup[]>
  /** Sets `remoteControlAtStartup` to false wherever it is on or left to the default, remembering how to undo it. */
  remoteControlOff(): Promise<RemoteControlChange>
  /** Sets `remoteControlAtStartup` to true wherever it is off or left to the default, remembering how to undo it. */
  remoteControlOn(): Promise<RemoteControlChange>
  /** Puts back what `remoteControlOff` or `remoteControlOn` replaced, only where the key still holds what it wrote. */
  remoteControlUndo(): Promise<RemoteControlChange>
  /**
   * Claude Code's advisor (spec §3.41, ADR-0074): `advisorModel` of each Claude subscription Account's settings file,
   * grouped by file, and whether sideby unlocks it at launch (config `advisor.unlock`).
   */
  advisor(): Promise<AdvisorStatus>
  /**
   * Sets `advisorModel` to `to` (`off` removes it) in every settings file that does not hold it yet, or only in the one
   * `opts.account` uses, remembering how to undo it; a model also turns config `advisor.unlock` on. With `opts.seen`
   * (the files as a preview showed them), a file that no longer looks like that is not written.
   */
  advisorSet(
    to: AdvisorChoice,
    opts?: { account?: string; seen?: readonly AdvisorSeen[] },
  ): Promise<AdvisorChange>
  /** Puts back what `advisorSet` replaced, only where the key still holds what it wrote. */
  advisorUndo(): Promise<AdvisorChange>
  /** Turns config `advisor.unlock` on or off. */
  advisorUnlock(on: boolean): Promise<{ ok: boolean; unlock: boolean; message: string }>
  /**
   * Carried trust (spec §3.43, ADR-0078): config `claude.carryTrust` and the carries sideby recorded; with `dir` while
   * it is on, each Claude Account's trust of that folder (booleans only). While it is off no `.claude.json` is read.
   */
  trustStatus(dir?: string): Promise<TrustStatus>
  /** Turns config `claude.carryTrust` on or off; without `apply`, only says what would change. */
  trustSet(
    on: boolean,
    opts: { apply: boolean },
  ): Promise<{ changed: boolean; applied: boolean; before: boolean; after: boolean; file: string }>
  /** Takes back the trust marks sideby copied, only where each still holds what sideby wrote; `apply` false previews. */
  trustUndo(opts: { apply: boolean; only?: readonly { id: string; at: string }[] }): Promise<UndoItem[]>
  /**
   * Shared Project Memory (spec §3.44, ADR-0081): config `claude.shareMemory`, the folds Doctor recorded and, only while
   * on, each Project's memory in the Main Account and in each Account, and where `dir`'s memory goes. While off no
   * Account folder is read.
   */
  memoryStatus(dir?: string): Promise<MemoryStatus>
  /** Turns config `claude.shareMemory` on or off; without `apply`, only says what would change. */
  memorySet(
    on: boolean,
    opts: { apply: boolean },
  ): Promise<{ changed: boolean; applied: boolean; before: boolean; after: boolean; file: string }>
  /** The setting and the folds Doctor recorded, from the config and sideby's own records only (no Account folder). */
  memoryOverview(): Promise<{ on: boolean; folded: FoldRecord[] }>
  /**
   * ADR-0106: config `skillScopes` (spec §3.49) and, with `dir`, which skills a Claude Code or Codex session sideby
   * starts in that folder hides. ADR-0107: config `repoSkills` (spec §3.50) with what each root ships, and, with
   * `dir`, the on-demand skills there. Reads the config, `.git` files and the names of the skill folders of the
   * checkouts; no Host folder.
   */
  skillScopes(dir?: string): Promise<{
    scopes: SkillScope[]
    repoSkills: RepoLayer[]
    /** ADR-0143: config `manualSkills`; with `dir`, `skills.manual` are those a session of the main Claude Account finds. */
    manualSkills: string[]
    /** ADR-0120: for each `repoSkills` entry in order, each repo-file Host's plan for its root (null outside git). */
    repoFiles: (RepoFilesPlan | null)[][]
    dir?: { path: string; skills: SessionSkills; hosts: SkillHost[] }
  }>
  /**
   * ADR-0135: `sideby skills list` (spec §3.61): the skills each Host loads in `dir`, with a hint and the text that
   * calls each. `family` lists that Host's only; `account` (a ref or alias) reads that Account's own folders; with
   * `all`, what that Host does not load is listed too, marked. Without either, every Host the user has an Account of,
   * by its Main Account. Reads only; starts no Host.
   */
  skillList(o: {
    dir: string
    family?: string
    account?: string
    all?: boolean
    /** ADR-0165: nothing is read through a SKILL.md that is a link. */
    noLinks?: boolean
  }): Promise<SkillList>
  /** The workflows usable in `dir`; with `id` (or `auto`) what choosing it changes, and with `apply` config `skillWorkflow` (ADR-0141). */
  skillWorkflow(o: {
    dir: string
    id?: string
    apply?: boolean
    /** An undo: the choice before may be one that holds nothing in `dir`. */
    restore?: boolean
  }): Promise<SkillWorkflowChoice>
  /**
   * ADR-0143: the skills only the user calls (spec §3.63). With `names`, what making them manual (or with `off` the
   * AI's too) changes, and with `apply` config `manualSkills`.
   */
  skillManual(
    o: import('./core/skill-list.ts').ManualSkillsOptions,
  ): Promise<import('./core/skill-list.ts').ManualSkills>
  /**
   * ADR-0136: calls the skill `name` in these sessions (spec §3.62) by typing the Host's own call and Enter into each
   * one's Orca terminal. Without `apply` only the plan. `known` is the listing the user picked from; `orca` replaces
   * the Orca CLI in the Panel's tests.
   */
  skillSend(
    o: import('./core/skill-send.ts').SkillSendOptions & {
      caller?: import('./core/orca-type.ts').Caller
      known?: import('./core/skill-send.ts').SeenSessions
      orca?: import('./panel/orca.ts').OrcaDeps
    },
  ): Promise<import('./core/skill-send.ts').SkillSendItem[]>
  /** ADR-0139: the text that puts one skill's call into an Orca terminal's input, or why not (spec §3.61); types nothing. */
  skillAdd(
    o: import('./core/skill-send.ts').SkillAdd,
  ): ReturnType<typeof import('./core/skill-send.ts').holdSkill>
  /**
   * ADR-0120: `sideby skills apply` (spec §3.57): each repo-file Host's files in the repository `dir` lies in. Without
   * `apply` the plans only; with it, written (or with `off`, removed). Writes only inside that repository's checkouts
   * and its `.git/info/exclude`.
   */
  skillFiles(
    dir: string,
    o: { off?: boolean; apply?: boolean },
  ): Promise<{
    plans: RepoFilesPlan[]
    changed: boolean
    written: string[]
    removed: string[]
    failed: RepoFileFailure[]
  }>
  /**
   * Which Account of a Family to move on to (spec §3.13), for a start the user asks for: past the Takeover Limit it
   * falls back to the least used Account under 100% (`tight`). Throws a UserError with code `no-quota-source`
   * when the Family cannot tell, `no-accounts` when it has none. `fetch` is as for `quota`; `never` reads only the kept
   * answers (the menu bar's cache-only snapshot, spec §3.31).
   * `picks` counts Live Sessions and Pick Records into the ranking (ADR-0083): `read` for a preview; a function for a
   * start, naming the Account the caller will start (or null), for which a Pick Record is written under the pick lock.
   */
  handoff(
    familyId: string,
    opts?: {
      includeApi?: boolean
      fetch?: QuotaFetchMode
      picks?: 'read' | ((plan: HandoffPlan) => string | null)
      /** The Host arguments of the start: the model they name decides which model window counts (ADR-0145). */
      args?: readonly string[]
      /** Gets the Pick Record written, the token `cancelPick` takes back when the start does not happen. */
      recorded?: (rec: PickRecord) => void
      /**
       * Only these Accounts (refs, names or short commands) may be ranked and picked (`next --among`, ADR-0102). One
       * that is unknown, of another Family or disabled is an error naming the valid ones.
       */
      among?: readonly string[]
      /** ADR-0153: with `picks: 'read'`, the Live Session counts one request already reads, so its rankings agree. */
      live?: PromiseLike<ReadonlyMap<string, number>>
    },
  ): Promise<HandoffPlan>
  /** The config `handoff` settings with every default filled in (spec §3.17). */
  handoffSettings(): HandoffSettings
  /**
   * Where an Auto Handoff from `origin` would go now (spec §3.17 "选号"): every Account of every Family is a
   * candidate; `used` lists the chain's Accounts so far, as refs or as its hops (an Account whose hop recorded a window
   * that has reset since may be picked again, ADR-0060). `ahead` decides early what happens once the origin's fullest
   * window reaches the threshold, as plan.json and the Panel need. `to` names the only candidate (`handoff ready --to`);
   * `manual` (`handoff ready`) never waits for a reset. `picks` counts Live Sessions and Pick Records into the ranking
   * (ADR-0083); `record` also writes a Pick Record for a pick, as the real handoff that starts it does, and gives it to
   * `recorded`. `fetch` is as in `quota` (default `wait`); `never` decides from what is kept, so nothing waits for a Host.
   */
  handoffDecision(
    origin: Account,
    used: readonly UsedAccount[],
    opts?: {
      ahead?: boolean
      to?: string
      manual?: boolean
      /** ADR-0158: the origin's sign-in is gone: never wait, and its Same Login's other folders may take over. */
      loginLost?: boolean
      picks?: 'read' | 'record'
      recorded?: (rec: PickRecord) => void
      /** The model the session's arguments name, which its next Account of the same Family starts with (ADR-0145). */
      model?: string
      fetch?: QuotaFetchMode
      /** An Orca Claude Chat (ADR-0157): the next Account is of the same Family, and it never waits for a reset. */
      chat?: boolean
    },
  ): Promise<HandoffDecision>
  /**
   * One pick spread by Room per Session (ADR-0083): counts the Live Sessions of every Account and reads the Pick
   * Records, and gives both to `rank`, which says which candidates it ranked. With `record`, `started` names the
   * Account the caller will start and its Pick Record (its login's load now) is written, all under one lock; records
   * that arrived or expired are dropped then. Never from a hook entry.
   */
  pickLoad<T>(
    record: boolean,
    rank: (
      live: ReadonlyMap<string, number>,
      picks: readonly PickRecord[],
    ) => { result: T; candidates: readonly HandoffCandidate[] },
    started: (result: T) => string | null,
    /** Gets the record written, if any: the token for `cancelPick`. */
    recorded?: (rec: PickRecord) => void,
    /** ADR-0153: counts already being read, used in place of a count of its own; never with `record`. */
    live?: PromiseLike<ReadonlyMap<string, number>>,
  ): Promise<T>
  /** Takes back exactly this Pick Record, when the start it was written for did not happen after all. */
  cancelPick(rec: PickRecord): Promise<void>
  /** WHY: Orca Antigravity Chat routing status, options, setup/teardown, target, tag & batch lookup (ADR-0096). */
  orcaStatus(): Promise<OrcaStatusReport>
  orcaSetupPlan(): Promise<OrcaSetupPlan>
  orcaSetupApply(): Promise<{
    shimPath: string
    profileFile: string
    shell: Shell
    shimWritten: boolean
    profileResult: import('./core/orca-shim.ts').OrcaProfileSetupResult
    importedLegacy: number
    snapshottedChats: number
  }>
  orcaTeardownPlan(): Promise<{
    shimPath: string
    profileFile: string
    profileShell: Shell
    shimExists: boolean
    profileAdded: boolean
    profileModified: boolean
    nonMainBoundCount: number
    changed: boolean
  }>
  orcaTeardownApply(): Promise<{
    shimRemoved: boolean
    profileResult: import('./core/orca-shim.ts').OrcaProfileSetupResult
    shimPath: string
    profileFile: string
    nonMainBoundCount: number
  }>
  orcaTargetPlan(value: string): Promise<{
    current: string
    target: string
    changed: boolean
    resolvedRef?: string
    label?: string
  }>
  orcaTargetApply(value: string): Promise<{
    previous: string
    target: string
    changed: boolean
    resolvedRef?: string
    label?: string
  }>
  /** Turns the retired config `orca.fillChat` off; refuses to turn it on, as the Orca plugin only copies in a Chat (ADR-0160). */
  orcaFillChatPlan(enabled: boolean): Promise<{ current: boolean; fillChat: boolean; changed: boolean }>
  orcaFillChatApply(enabled: boolean): Promise<{ previous: boolean; fillChat: boolean; changed: boolean }>
  orcaAutoTagPlan(enabled: boolean): Promise<{
    current: boolean
    autoTag: boolean
    changed: boolean
  }>
  orcaAutoTagApply(enabled: boolean): Promise<{
    previous: boolean
    autoTag: boolean
    changed: boolean
  }>
  orcaSurfacePlan(surface: OrcaSurface): Promise<{
    current: OrcaSurface
    surface: OrcaSurface
    changed: boolean
  }>
  orcaSurfaceApply(surface: OrcaSurface): Promise<{
    previous: OrcaSurface
    surface: OrcaSurface
    changed: boolean
  }>
  orcaTagPlan(chatRef: string): Promise<{
    sessionId: string
    accountRef: string
    accountLabel: string
    currentTitle: string
    nextTitle: string
    changed: boolean
  }>
  orcaRebindPlan(chatRef: string, target: string): Promise<OrcaRebindPlan>
  orcaRebindApply(chatRef: string, target: string): Promise<OrcaRebindPlan>
  orcaTagApply(chatRef: string): Promise<{
    sessionId: string
    accountRef: string
    accountLabel: string
    title: string
    changed: boolean
  }>
  orcaResolveChats(
    ids: readonly string[],
    opts?: { titles?: Readonly<Record<string, string>> },
  ): Promise<{
    bindings: Array<{
      found: boolean
      state: 'bound' | 'pre-existing' | 'unbound' | 'bound-disabled' | 'bound-missing' | 'unreadable'
      account?: string
      accountLabel?: string
      disabled?: boolean
      missingReason?: 'removed' | 'recreated'
      canTag: boolean
    }>
    target: OrcaTargetSummary
    options: OrcaTargetOption[]
    autoTag: boolean
    shimActive: boolean
    orcaManagedConflict: boolean | null
    chatAgySignedOut: boolean | null
    agyAccountCount: number
    quotaUpdatedAt?: string
  }>
  readContext(): ReadContext
}

export type OrcaAccountQuotaState = 'ok' | 'low' | 'limited' | 'signed-out' | 'disabled' | 'unknown'

export interface OrcaTargetOption {
  value: string
  label: string
  ref?: string
  disabled?: boolean
  quotaSummary?: string
  remainingPercent?: number
  resetsAt?: string
  quotaObservedAt?: string
  state?: OrcaAccountQuotaState
  autoPicked?: boolean
}

export interface OrcaTargetSummary {
  mode: 'auto' | 'pinned'
  value: string
  account?: string
  resolvedAccount?: string
  resolvedLabel?: string
}

export interface OrcaStatusReport {
  shim: OrcaShimStatus
  orca: OrcaAntigravityState
  target: OrcaTargetSummary
  options: OrcaTargetOption[]
  autoTag: boolean
  fillChat: boolean
  surface: OrcaSurface
  agyAccountCount: number
  nonMainBoundCount: number
}

export class UnknownFamilyError extends UserError {}

export interface QuotaCheckInfo {
  family: string
  title: string
  summary: string
  everyMinutes: number
  /** WHY: optional spread upper bound and active-only flag for Panel Settings hints (ADR-0092). */
  jitterMinutes?: number
  onlyWhenActive?: boolean
  /** False when config `quota.check.<family>` is false. */
  on: boolean
  /** Why no fetch happens even though it is on (CI), or undefined. */
  blocked?: string
}

/**
 * A Family's identity reader, kept to the identity fields with the expected types. A reader that throws, or returns
 * anything else, gives undefined: identity is a display nicety and never a problem of the Account.
 */
async function readIdentity(f: FamilyDef, account: Account): Promise<AccountIdentity | undefined> {
  if (!f.identity || account.kind === 'api') return undefined
  try {
    const r = await f.identity(account)
    return identityOf(r?.email, r?.org)
  } catch {
    return undefined
  }
}

/**
 * An Account's Login Key (ADR-0028), for grouping a Same Login (`groupsOf`) and for a Limit Reset's login check
 * (`loginKeyNow`, ADR-0072). It stays inside the Runtime and never reaches an output, an error, a log or a cache.
 * Undefined for a Family without a reader, or on any problem.
 */
async function readLoginKey(account: Account): Promise<string | undefined> {
  const read = LOGIN_KEY_READERS.get(account.family)
  if (!read || account.kind === 'api') return undefined
  try {
    return await read(account)
  } catch {
    return undefined
  }
}

export async function createRuntime(
  opts: {
    env?: Env
    builtins?: BuiltinPlugin[]
    now?: () => Date
    /**
     * Internal, for tests: replaces the machine the Desktop App calls use (platform, app folders and the programs
     * `open`, `ps`, `osascript`, `plutil`, `mdfind`; spec §3.20). Omitted, the real machine is used. Not part of
     * the plugin or Portal contract; it may change without notice.
     */
    desktop?: Partial<DesktopDeps>
    /**
     * Internal, for tests: replaces Network Guard's request and the machine's network print (spec §3.35), so a
     * test never asks the network. Not part of the plugin or Portal contract.
     */
    network?: { fetcher?: TraceFetcher; print?: string; probe?: ListenerProbe; system?: NetworkSystemDeps }
    /**
     * Internal, for tests: how long a Limit Reset request may take before it counts as unanswered (spec §3.40), so a
     * test of a Host that hangs need not wait the real time. Not part of the plugin or Portal contract.
     */
    limitReset?: { timeoutMs?: number }
    /**
     * Internal, for tests: the folder a Launch starts in (the Host inherits sideby's own) and where a carry's line goes
     * (spec §3.43). Omitted, `process.cwd()` and stderr. Not part of the plugin or Portal contract.
     */
    trust?: { cwd?: () => string; print?: (line: string) => void }
    /**
     * Internal, for tests: the working folders of an Account's Live Sessions (null: cannot tell) and where Doctor puts a
     * memory folder it emptied (spec §3.44). Omitted, the Claude session files with `ps`, and the system trash.
     */
    memory?: { liveRuns?: (account: Account) => Promise<LiveRuns>; trash?: Trash }
    /**
     * Internal, for tests: the Live Sessions of each Account a pick counts (ADR-0083). Omitted, `listLiveSessions`
     * with `ps`. Not part of the plugin or Portal contract.
     */
    picks?: { liveSessions?: () => Promise<ReadonlyMap<string, number>> }
    remove?: { trash?: Trash; mergeStep?: MergeDeps['step'] }
    /** WHY: internal ADR-0094 Desktop Presence probe override for tests; not part of public contract. */
    desktopPresence?: DesktopPresenceProbe
    /**
     * WHY: internal, for tests: whether a Host sideby starts gets a terminal on stdin and stdout (it inherits sideby's
     * own), which decides sideby's pi extension (spec §3.32 step 3b). Not part of the plugin or Portal contract.
     */
    hostTerminal?: () => boolean
    /** WHY: internal ADR-0096 Orca shim/CLI overrides for tests; not part of public contract. */
    orcaShim?: {
      probeLoginPath?: LoginPathProbe
      runCommand?: OrcaCommandRunner
      findOrcaBin?: (env: Env) => Promise<string | null>
      orcaAgents?: OrcaAgentListRunner
    }
  } = {},
): Promise<Runtime> {
  const env = opts.env ?? process.env
  const hostTerminal = opts.hostTerminal ?? (() => Boolean(process.stdin.isTTY && process.stdout.isTTY))
  const paths = resolvePaths(env)
  const memos = memoStore(paths.stateDir)
  const config = await loadConfig(paths.configFile)
  const bus = new HookBus()
  const loaded = await loadPlugins({
    builtins: opts.builtins ?? BUILTIN_PLUGINS,
    config,
    bus,
    userPluginsDir: paths.userPluginsDir,
    home: paths.home,
  })
  const families = loaded.families
  const categories = loaded.categories && categoryReader(loaded.categories.def, loaded.categories.owner)
  const ignore = new Set(config.ignore ?? [])
  const now = opts.now ?? (() => new Date())

  /** Where trust is read and written (spec §3.43): every Claude Account sideby knows, by the Family's own path rule. */
  const trustCtx = (all: readonly Account[]): TrustContext => ({
    accounts: all.filter((a) => a.family === 'claude'),
    jsonOf: claudeJsonOf,
    home: paths.home,
    stateDir: paths.stateDir,
  })
  const printTrust = opts.trust?.print ?? ((line: string) => void process.stderr.write(`sideby: ${line}\n`))

  /**
   * Config `claude.carryTrust` on a Claude session about to start (spec §3.43, ADR-0078): copies another Account's trust
   * of the folder when this one has none. Printed at once, not as a notice: Auto Handoff may prepare a Launch twice.
   * Nothing it meets stops the Launch.
   */
  const carryAtLaunch = async (target: Account, all: readonly Account[]): Promise<void> => {
    // Inside text too: a reason names a path in the middle of a sentence.
    const show = (p: string) => p.split(`${paths.home}/`).join('~/')
    try {
      const r = await carryTrust(trustCtx(all), target, opts.trust?.cwd?.() ?? process.cwd(), { now: now() })
      const line = carryLine(r, target.ref, show)
      if (line) printTrust(line)
    } catch (err) {
      printTrust(
        `could not carry folder trust to ${target.ref}: ${show((err as Error).message)}. Claude Code will ask whether you trust this folder`,
      )
    }
  }

  /** Adds lines to what a Launch prints before it starts. */
  const addNotice = (p: PreparedLaunch, lines: readonly (string | undefined)[]) => {
    const notice = [p.notice, ...lines].filter(Boolean).join('\n')
    if (notice) p.notice = notice
  }

  /**
   * Network Guard on a prepared Launch (spec §3.35): refuses it (a UserError) when the Egress is wrong or cannot be
   * told, and for a session (`hooks`) adds the variables its hooks read and returns the hooks that keep checking.
   */
  const guardPrepared = async (
    p: PreparedLaunch,
    hooks: boolean,
    ahead?: EgressAhead,
  ): Promise<SessionHookPart | null> => {
    await ahead?.ended
    const fetcher = ahead?.fetcher ?? opts.network?.fetcher
    const g = await guardLaunch({
      account: p.account,
      env: p.env,
      stateDir: paths.stateDir,
      ...(p.env.SIDEBY_LABEL ? { label: p.env.SIDEBY_LABEL } : {}),
      ...(fetcher ? { fetcher } : {}),
      ...(opts.network?.print ? { print: opts.network.print } : {}),
      now,
    })
    if (!g) return null
    const lines = [ipChangedLine(g.verdict, p.env)]
    let part: SessionHookPart | null = null
    if (hooks) {
      const own = p.family.id === 'claude' && hasOption(p.args, ['--settings'])
      if (own) lines.push(networkSettingsLine(p.env))
      else {
        Object.assign(p.env, g.env)
        part = networkHookPart()
        if (p.family.id === 'codex')
          lines.push(await codexNetworkTrustLine(paths.stateDir, p.account.ref, p.env))
      }
    }
    addNotice(p, lines)
    return part
  }

  const unattendedSetupFor = (familyId: string): AgyUnattendedSetup | undefined => {
    if (familyId === 'grok') return grokUnattendedSetup({ home: paths.home, env })
    if (familyId === 'agy') return agyUnattendedSetup({ home: paths.home, stateDir: paths.stateDir, env })
    return undefined
  }

  /**
   * Unattended Mode on a session sideby starts (spec §3.37): its hook once the config has an `unattended` section, or
   * when the run asks for it (`--unattended`, which also marks the session as on whatever the Schedule says).
   */
  const unattendedPrepared = async (p: PreparedLaunch, asked: boolean): Promise<SessionHookPart | null> => {
    if (asked) p.env[UNATTENDED_ENV] = '1'
    if (!asked && config.unattended === undefined) return null
    const support = UNATTENDED_SUPPORT[p.family.id]
    if (!support) {
      if (asked) addNotice(p, [unattendedFamilyLine(p.family.id, p.env)])
      return null
    }
    if (support.mode === 'setup') {
      if (asked) {
        // WHY: Grok picks the Account through `GROK_HOME`, and setup writes only the Main Account's file (ADR-0104).
        const setup =
          p.family.id === 'grok'
            ? grokUnattendedSetup({ home: paths.home, env, accountDir: p.account.dir })
            : unattendedSetupFor(p.family.id)
        const st = setup ? await setup.plan() : undefined
        if (st?.status !== 'enabled')
          addNotice(p, [
            unattendedNeedSetupLine(
              p.family.id,
              p.env,
              p.family.id === 'grok' && !p.account.isMain ? p.account.ref : undefined,
            ),
          ])
      }
      return null
    }
    if (p.family.id === 'claude' && hasOption(p.args, ['--settings'])) {
      addNotice(p, [unattendedSettingsLine(p.env)])
      return null
    }
    if (p.family.id === 'codex')
      addNotice(p, [await codexUnattendedTrustLine(paths.stateDir, p.account.ref, p.env)])
    // Which prompts sideby put on the command line, so the hook never takes one for typed (ADR-0075): filled in from
    // the final arguments where the Host starts (`spawnHost`); left as it is, the session counts no prompt as typed.
    if (p.family.id === 'claude') p.env[LAUNCH_PROMPTS_ENV] = LAUNCH_PROMPTS_UNSET
    return unattendedHookPart()
  }

  /**
   * Progress Reminders on a Claude session sideby starts (spec §3.42): their hooks while config `progress.every` is
   * set, and the interval at launch in the environment (used only when the config cannot be read).
   */
  const progressPrepared = (p: PreparedLaunch): SessionHookPart | null => {
    const every = config.progress?.every
    if (!validEvery(every) || !PROGRESS_FAMILIES.includes(p.family.id)) return null
    if (hasOption(p.args, ['--settings'])) {
      addNotice(p, [progressSettingsLine(p.env)])
      return null
    }
    p.env[PROGRESS_ENV] = String(every)
    return progressHookPart()
  }

  /** The Main Claude Account's folder (`~/.claude`), where Shared Project Memory lives. */
  const claudeMainDir = (): string => {
    const f = families.get('claude')
    return f ? mainDirOf(f, paths.home) : `${paths.home}/.claude`
  }

  /**
   * Shared Project Memory on a Claude session sideby starts (spec §3.44, ADR-0081): the Main Account's memory folder of
   * the Project, as `autoMemoryDirectory` in sideby's own `--settings` file. Not for the Main Account (that folder is
   * already its own), a headless run, or a session given its own `--settings` (the notice says so).
   */
  const memoryPrepared = async (p: PreparedLaunch): Promise<SessionHookPart | null> => {
    if (p.family.id !== 'claude' || config.claude?.shareMemory !== true || p.account.isMain) return null
    if (claudeHeadless(p.args)) return null
    if (hasOption(p.args, ['--settings'])) {
      addNotice(p, [memorySettingsLine(p.env)])
      return null
    }
    const t = await memoryTarget(claudeMainDir(), opts.trust?.cwd?.() ?? process.cwd())
    if (t.status === 'skip') {
      addNotice(p, [memorySkipLine(p.env, t.why.split(`${paths.home}/`).join('~/'))])
      return null
    }
    return memoryHookPart(t.dir)
  }

  /**
   * ADR-0106: Skill Scopes (spec §3.49) on a session `rt.prepareLaunch` prepares, headless ones too: the skills whose
   * scopes do not hold the session's Project are hidden. ADR-0107: in a repository config `repoSkills` names, the
   * skills its checkout ships outside `keep` go in the same part at the entry's mode. ADR-0108: so do the skills its
   * `collapse` names; Codex gets only `codexOff`. Nothing for another Family, a folder sideby cannot tell, or where
   * the user's own `--settings` (Claude) or `skills.config` (Codex) leaves no room; then the notice says so.
   */
  const skillScopesPrepared = async (p: PreparedLaunch): Promise<SessionHookPart | null> => {
    const scopes = config.skillScopes ?? []
    const repos = config.repoSkills ?? []
    const manual = config.manualSkills ?? []
    const d = deliveryOf(p.family.id)
    const cwd = opts.trust?.cwd?.() ?? process.cwd()
    // ADR-0120: any Launch sideby prepares in an applied repository brings the repo-file Hosts' files of that checkout
    // up to date (also for a worktree a later Antigravity session started elsewhere will read); it never fails.
    const folder = d ? d.folder(p.args, cwd) : cwd
    for (const r of SKILL_DELIVERIES)
      if (r.via === 'repo-file') await refreshAtLaunch(r, scopes, repos, folder, paths.home)
    if ((!scopes.length && !repos.length && !manual.length) || !d || d.via !== 'session') return null
    // ADR-0143: only Claude Code can hide a skill and leave it to the user, so only there are the names looked up.
    const own = p.family.id === 'claude' ? await manualFolders(manual, p.account.dir, folder) : []
    const v = await sessionSkills(scopes, repos, folder, paths.home, own).catch(() => null)
    const modes = v ? hostModes(v, d) : {}
    if (!v || !Object.keys(modes).length) return null
    if (d.userSets(p.args)) {
      const hidden = v.scope.status === 'hide' ? v.scope.skills.length : 0
      addNotice(
        p,
        skillScopeOwnLines(p.env, d.own, hidden, v.onDemand.length, v.collapsed.length, v.manual.length),
      )
      return null
    }
    return skillScopeHookPart(modes, Object.keys(modes))
  }

  /** ADR-0106, ADR-0107: config `skillScopes` and `repoSkills`, read again so a page or command sees the latest. */
  const skillConfig = async () => {
    const fresh = await loadConfig(paths.configFile).catch(() => null)
    if (fresh) {
      config.skillScopes = fresh.skillScopes
      config.repoSkills = fresh.repoSkills
      config.skillWorkflow = fresh.skillWorkflow
      config.manualSkills = fresh.manualSkills
    }
    return {
      scopes: config.skillScopes ?? [],
      repos: (config.repoSkills ?? []) as RepoSkills[],
      workflow: config.skillWorkflow,
      manual: config.manualSkills ?? [],
    }
  }

  /** ADR-0143: the folders of the manual skills a Claude Code session of one Account finds in `dir`; none on any doubt. */
  const manualFolders = (names: readonly string[], account: string, dir: string, noLinks = false) =>
    skillFoldersNamed('claude', names, { home: paths.home, account, dir, noLinks }).catch(() => [])

  /** What Doctor's Shared Project Memory check and Fix use (spec §3.44, ADR-0081). */
  const memoryCtx = async (): Promise<MemoryDoctorContext> => {
    const { accountLabels, sessionLabel } = await import('./core/live-sessions.ts')
    const labels = accountLabels(rt, await accounts())
    // WHY: share one ProcessView within a single read-only doctor pass, while forcing a fresh process table before any foldAccount write.
    let sharedProcs: Promise<import('./core/live-sessions-procs.ts').ProcessView> | undefined
    const makeProcs = () =>
      import('./core/live-sessions-procs.ts').then(({ processView, systemDeps }) =>
        processView(systemDeps(env)),
      )
    const getProcs = (fresh?: boolean) => {
      if (fresh) return makeProcs()
      if (!sharedProcs) sharedProcs = makeProcs()
      return sharedProcs
    }
    return {
      mainDir: claudeMainDir(),
      stateDir: paths.stateDir,
      liveRuns:
        opts.memory?.liveRuns ??
        (async (a, ro) => {
          return claudeLiveRuns(a, await getProcs(ro?.fresh))
        }),
      label: (a, run) => sessionLabel(labels.get(a.ref) ?? a.ref, run.title ?? '', run.sessionId),
      trash: opts.memory?.trash ?? systemTrash(env, paths.stateDir, now),
      now,
      show: (p) => p.split(`${paths.home}/`).join('~/'),
    }
  }

  /** ADR-0144: what a merge reads, changes or writes by, as the file says now: this Runtime may be the Panel's, up for days. */
  const rereadConfig = async (): Promise<void> => {
    const {
      aliases,
      pickCommands,
      display,
      handoff,
      accounts: own,
      ask,
      shellInitFile,
    } = await loadConfig(paths.configFile)
    Object.assign(config, { aliases, pickCommands, display, handoff, accounts: own, ask, shellInitFile })
  }

  /** ADR-0144: what `sideby merge` reads and uses; Live Sessions come from Claude Code's own records, read fresh. */
  const mergeDeps = async (account: Account, seen = new Map<string, string>()): Promise<MergeDeps> => ({
    account,
    seen,
    main: (await accounts()).find((a) => a.family === account.family && a.isMain),
    accounts: await accounts(),
    familyTitle: families.get(account.family)?.title ?? account.family,
    config,
    configFile: paths.configFile,
    home: paths.home,
    stateDir: paths.stateDir,
    sameLogin: await rt.sameLogin(account),
    stillSameLogin: async () => (await rt.sameLogin(account)).includes(`${account.family}:main`),
    // ADR-0144: a listing that fails or did not read this Account throws, which the merge takes as "in use".
    liveSessionCount: async () => {
      if (opts.picks?.liveSessions) return (await opts.picks.liveSessions()).get(account.ref) ?? 0
      const { listLiveSessions } = await import('./core/live-sessions.ts')
      const list = await listLiveSessions(rt, { only: account.ref, deadlineMs: 10_000 })
      if (!list.read?.includes(account.ref)) throw new Error('its sessions could not be listed')
      return list.sessions.filter((s) => s.account === account.ref).length
    },
    liveRuns: async () => (await memoryCtx()).liveRuns(account, { fresh: true }),
    desktopRunning: async () => (await import('./core/desktop-app.ts')).desktopAppRuns(rt, account),
    trash: opts.remove?.trash ?? systemTrashIn(env, paths.stateDir, now, ['trash']),
    now,
    ...(opts.remove?.mergeStep ? { step: opts.remove.mergeStep } : {}),
  })

  /** Puts every session hook into the Launch's arguments: one `--settings` for Claude, `-c hooks.*` for Codex. */
  const addSessionHooks = async (p: PreparedLaunch, list: readonly (SessionHookPart | null)[]) => {
    const parts = list.filter((x): x is SessionHookPart => x !== null)
    const args = await sessionHookArgs(p.family.id, paths.stateDir, parts)
    if (!args.length) return
    p.sessionHookArgs = args
    if (parts.some((x) => x.id === 'network')) p.networkArgs = args
    p.args = beforeDashes(p.args, args)
  }

  /**
   * Network Guard, Unattended Mode, Progress Reminders, Shared Project Memory and Skill Scopes on a prepared Launch, in
   * that order; all but Network Guard only for a session (`run`), Skill Scopes only when `rt.prepareLaunch` asks (a resume
   * handed to the Host unchanged keeps every skill, ADR-0106).
   */
  const sessionReady = async (
    p: PreparedLaunch,
    session: boolean,
    o: {
      ignoreNetwork?: boolean
      egress?: EgressAhead
      unattended?: boolean
      skillScopes?: boolean
      skipMemory?: boolean
    },
  ): Promise<void> => {
    const parts: (SessionHookPart | null)[] = []
    if (!o.ignoreNetwork) parts.push(await guardPrepared(p, session, o.egress))
    if (session) parts.push(await unattendedPrepared(p, Boolean(o.unattended)))
    if (session) parts.push(progressPrepared(p))
    // Last, ADR-0106: their file names say which Project's folder and which hidden skills they hold.
    if (session && !o.skipMemory) parts.push(await memoryPrepared(p))
    if (session && o.skillScopes) parts.push(await skillScopesPrepared(p))
    await addSessionHooks(p, parts)
  }

  const familyOf = (id: string): FamilyDef => {
    const f = families.get(id)
    if (!f)
      throw new UnknownFamilyError(
        `unknown family "${id}"; available: ${[...families.keys()].join(', ') || 'none (check `sideby plugins`)'}`,
      )
    return f
  }

  // Merge `extraSharedItems` from the config into each Family's list; mark overlapping credential paths safely (ADR-0090).
  const extraConfigItems = new Map<string, Set<SharedItemDef>>()
  for (const [id, extra] of Object.entries(config.extraSharedItems ?? {})) {
    const f = families.get(id)
    if (!f) continue
    const credPaths = [
      'proxy.env',
      ...f.sharedItems.filter((i) => i.credential).map((i) => normalizeShareRelPath(i.path)),
    ]
    const wrapped = extra.map((item): SharedItemDef => {
      const overlaps = credPaths.some((c) => overlapsSharePath(normalizeShareRelPath(item.path), c))
      return overlaps ? markBlockedExtraShareItem({ ...item, credential: true }) : item
    })
    extraConfigItems.set(id, new Set(wrapped))
    families.set(id, { ...f, sharedItems: [...f.sharedItems, ...wrapped] })
  }

  /**
   * `SIDEBY_LABEL` for a Launch: the alias it was started through; else the Account's aliases, those without Host
   * arguments first, then by name; else the ref.
   */
  const launchLabel = (ref: string, account: Account, all: readonly Account[]): string => {
    if (!ref.includes(':') && ownAlias(ref) !== undefined) return ref
    const names = aliasesByAccount(aliasRefs(config.aliases), all).get(account.ref) ?? []
    const plain = names.filter((n) => aliasArgs(ownAlias(n)).length === 0)
    return plain[0] ?? names[0] ?? account.ref
  }

  const accounts = async (): Promise<Account[]> => {
    // WHY: share readdir(home) across families and discover in parallel instead of scanning HOME once per family sequentially.
    const dirCache = new Map<string, Promise<string[]>>()
    const lists = await Promise.all(
      [...families.values()].map((f) => discoverAccounts(f, paths.home, ignore, dirCache)),
    )
    return lists.flat()
  }

  /** ADR-0109: the Grok speed status line over every Grok Account, the Main one first. */
  const grokSpeed = (known?: readonly Account[]) =>
    speedGrokSetup({
      home: paths.home,
      env,
      accounts: async () =>
        (known ?? (await accounts()))
          .filter((a) => a.family === 'grok')
          .sort((a, b) => Number(b.isMain) - Number(a.isMain))
          .map((a) => ({ ref: a.ref, dir: a.dir, isMain: a.isMain })),
    })

  // WHY: deduplicates identity, login state, login events, and quota store reads within one handoffDecision/quotasOf pass.
  interface PassCache {
    login: Map<string, Promise<LoginState | 'not-needed'>>
    identity: Map<string, Promise<AccountIdentity | undefined>>
    loginEvents: Map<string, Promise<LoginEvents | undefined>>
    initialStore: Map<string, Promise<QuotaStoreEntry | null>>
    finalKept: Map<string, QuotaStoreEntry | null>
  }
  const makePass = (): PassCache => ({
    login: new Map(),
    identity: new Map(),
    loginEvents: new Map(),
    initialStore: new Map(),
    finalKept: new Map(),
  })
  const cachedLogin = (a: Account, pass?: PassCache): Promise<LoginState | 'not-needed'> => {
    if (!pass) return loginOf(a)
    let p = pass.login.get(a.ref)
    if (!p) {
      p = loginOf(a)
      pass.login.set(a.ref, p)
    }
    return p
  }
  const cachedIdentity = (
    f: FamilyDef,
    a: Account,
    pass?: PassCache,
  ): Promise<AccountIdentity | undefined> => {
    if (!pass) return readIdentity(f, a)
    let p = pass.identity.get(a.ref)
    if (!p) {
      p = readIdentity(f, a)
      pass.identity.set(a.ref, p)
    }
    return p
  }
  const cachedStore = (file: string, pass?: PassCache): Promise<QuotaStoreEntry | null> => {
    if (!pass) return readQuotaStore(file)
    let p = pass.initialStore.get(file)
    if (!p) {
      p = readQuotaStore(file)
      pass.initialStore.set(file, p)
    }
    return p
  }

  /** Same Login groups (spec §3.21) among `list`: ref → the other refs. Only Families that group take part. */
  const groupsOf = async (list: readonly Account[], pass?: PassCache): Promise<Map<string, string[]>> => {
    const members = await Promise.all(
      list
        .filter(
          (a) => a.kind === 'subscription' && SAME_LOGIN_FAMILIES.has(a.family) && families.has(a.family),
        )
        .map(async (a): Promise<LoginMember> => {
          const [identity, loginKey] = await Promise.all([
            cachedIdentity(familyOf(a.family), a, pass),
            readLoginKey(a),
          ])
          return {
            ref: a.ref,
            family: a.family,
            kind: a.kind,
            ...(identity ? { identity } : {}),
            ...(loginKey ? { loginKey } : {}),
          }
        }),
    )
    return sameLoginGroups(members)
  }

  // WHY: coalesce concurrent `peersOf` calls for the same family (e.g. `Promise.all(accounts.map(a => rt.quota(a)))`)
  // without caching across settled calls, so each batch discovers accounts and login groups once per family.
  const inFlightFamilyGroups = new Map<string, Promise<{ list: Account[]; groups: Map<string, string[]> }>>()

  /** The Accounts of `account`'s Same Login, other than itself; reads only its own Family. */
  const peersOf = async (account: Account): Promise<Account[]> => {
    const f = families.get(account.family)
    if (!f || account.kind === 'api' || !SAME_LOGIN_FAMILIES.has(f.id)) return []
    let inflight = inFlightFamilyGroups.get(f.id)
    if (!inflight) {
      inflight = (async () => {
        const list = await discoverAccounts(f, paths.home, ignore)
        const groups = await groupsOf(list)
        return { list, groups }
      })().finally(() => {
        if (inFlightFamilyGroups.get(f.id) === inflight) inFlightFamilyGroups.delete(f.id)
      })
      inFlightFamilyGroups.set(f.id, inflight)
    }
    const { list, groups } = await inflight
    const peers = groups.get(account.ref) ?? []
    return list.filter((a) => peers.includes(a.ref))
  }

  // WHY: reuse one Intl.Collator instead of instantiating a collator on every loginOrder comparison.
  const compareNumericNames = new Intl.Collator(undefined, { numeric: true }).compare

  /** A Same Login's Accounts in the order its row names them: the Display Order, the Main Account, then by name. */
  const loginOrder = (list: readonly Account[]): Account[] => {
    const at = (a: Account) => {
      const i = (config.display?.accounts?.[a.family] ?? []).indexOf(a.name)
      return i < 0 ? Number.POSITIVE_INFINITY : i
    }
    return [...list].sort(
      (x, y) => at(x) - at(y) || Number(y.isMain) - Number(x.isMain) || compareNumericNames(x.name, y.name),
    )
  }

  /**
   * Who is asked for each Account's Quota (spec §3.26, ADR-0073): a Same Login is one vendor Quota, so only its first
   * Account in `loginOrder` that is signed in and has no Expired Login asks its Host, and the others show that
   * answer. Ref → the ref asked; an Account left out asks for itself (one with an Expired Login does, so its own
   * answer can tell that the login works again).
   */
  const askersOf = async (
    list: readonly Account[],
    groups: ReadonlyMap<string, string[]>,
    pass?: PassCache,
  ): Promise<Map<string, string>> => {
    const out = new Map<string, string>()
    for (const a of list) {
      const peers = groups.get(a.ref)
      if (!peers?.length || out.has(a.ref) || !families.get(a.family)?.fetchQuota) continue
      const members = loginOrder(list.filter((x) => x.ref === a.ref || peers.includes(x.ref)))
      const able: Account[] = []
      for (const m of members) {
        const login = await cachedLogin(m, pass)
        if (login === 'logged-out' || (await loginProblemFor(m, login, pass))) continue
        able.push(m)
      }
      for (const m of able) out.set(m.ref, able[0]!.ref)
    }
    return out
  }

  /** What decides how early `account` is asked among those due at once (spec §3.26). */
  const askHint = (
    account: Account,
    peers: readonly string[] = [],
    knownAccounts?: readonly Account[],
  ): QuotaAskHint => {
    const d = config.display ?? {}
    const names = [account.name, ...peers.map((r) => r.slice(r.indexOf(':') + 1))]
    const any = (list: readonly string[] | undefined) => names.some((n) => list?.includes(n))
    return {
      pinned: any(d.pinned?.[account.family]),
      hidden: Boolean(d.hiddenFamilies?.includes(account.family)) || any(d.hidden?.[account.family]),
      // A Same Login is one vendor Quota: what its other Accounts keep tells which reset instants had their ask.
      ...(peers.length
        ? {
            peers: () =>
              Promise.all(
                peers.map((r) =>
                  readQuotaStore(quotaStoreFile(paths.stateDir, account.family, r.slice(r.indexOf(':') + 1))),
                ),
              ),
          }
        : {}),
      // While the login is in use on this computer, a Family may be asked more often (ADR-0085): the newest local
      // Usage activity of this Account and its Same Login, the source ADR-0051 also goes by.
      ...(families.get(account.family)?.fetchQuota?.activeEveryMinutes ||
      families.get(account.family)?.fetchQuota?.onlyWhenActive
        ? {
            lastActive: async () => {
              const f = familyOf(account.family)
              const readAt = f.fetchQuota?.lastActivityAt
              const others = peers.length
                ? (knownAccounts ?? (await discoverAccounts(f, paths.home, ignore))).filter((a) =>
                    peers.includes(a.ref),
                  )
                : []
              let newest: number | undefined
              for (const a of [account, ...others]) {
                let at = Number.NaN
                if (readAt) {
                  const t = await readAt(a).catch(() => undefined)
                  if (typeof t === 'number' && Number.isFinite(t)) at = t
                } else {
                  const u = await rt.usage(a).catch(() => null)
                  if (u?.status === 'ok') at = Date.parse(u.lastActivityAt ?? '')
                }
                if (Number.isFinite(at) && (newest === undefined || at > newest)) newest = at
              }
              return newest
            },
          }
        : {}),
      // An answer asked for before a Limit Reset was used for this Account's login is not kept after it (ADR-0072).
      ...(families.get(account.family)?.limitReset?.use
        ? {
            changedAt: async () => {
              const at = (await scanLimitResetRecords(paths.stateDir)).records
                .filter((r) => spent(r.state) && r.accounts.includes(account.ref))
                .map((r) => Date.parse(r.finishedAt ?? ''))
                .filter(Number.isFinite)
              return at.length ? Math.max(...at) : undefined
            },
          }
        : {}),
    }
  }

  /** Every Account's Quota as shown (shared within a Same Login), reading each Account's own cache once. */
  const quotasOf = async (
    list: readonly Account[],
    mode: QuotaFetchMode = 'wait',
    precomputedGroups?: Map<string, string[]>,
    pass?: PassCache,
  ): Promise<Map<string, QuotaResult>> => {
    const groups = precomputedGroups ?? (await groupsOf(list, pass))
    const askers = mode === 'never' ? new Map<string, string>() : await askersOf(list, groups, pass)
    const own = new Map(
      await Promise.all(
        list.map(async (a) => {
          // Another Account of its Same Login asks for the group; this one reads what is kept.
          const asked = (askers.get(a.ref) ?? a.ref) === a.ref
          return [
            a.ref,
            await ownQuota(a, asked ? mode : 'never', askHint(a, groups.get(a.ref), list), pass),
          ] as const
        }),
      ),
    )
    return new Map(
      list.map((a) => [
        a.ref,
        sharedQuota(
          a.ref,
          own,
          groups.get(a.ref) ?? [],
          families.get(a.family)?.fetchQuota?.localFallbackOnly,
        ),
      ]),
    )
  }

  /** A reader's own `from`, `fetched` and `fetchError` are dropped: only sideby sets them (spec §3.21, §3.26). */
  const readerOnly = (q: QuotaResult): QuotaResult => {
    if (q.status !== 'ok') return q
    const { from: _from, fetched: _fetched, fetchError: _error, ...own } = q
    return own
  }

  const ownQuota = async (
    account: Account,
    mode: QuotaFetchMode = 'wait',
    hint: QuotaAskHint = askHint(account),
    pass?: PassCache,
  ): Promise<QuotaResult> => {
    if (account.kind === 'api') return { status: 'unavailable', reason: 'api-account' }
    if (isAccountDisabled(account, config.disabled))
      return { status: 'unavailable', reason: 'not-enabled', detail: `${account.ref} is disabled` }
    const f = familyOf(account.family)
    if (!f.readQuota && !f.fetchQuota) return { status: 'unavailable', reason: 'no-source' }
    // WHY: localFallbackOnly families (Codex) ignore local rollout readings whenever a kept fetched quota exists, so
    // skip scanning rollouts and loading the persisted FileMemo unless fallback is actually needed.
    const fallbackOnly = Boolean(f.fetchQuota?.localFallbackOnly)
    const storeFile = f.fetchQuota ? quotaStoreFile(paths.stateDir, account.family, account.name) : ''
    const preloadedKept =
      f.fetchQuota && (fallbackOnly || pass?.initialStore.has(storeFile))
        ? await cachedStore(storeFile, pass)
        : undefined
    const readLocal = async (): Promise<QuotaResult | null> => {
      if (!f.readQuota) return null
      // WHY: load and flush only this family's `<id>-quota` shard when it exists so quota reads never load usage shards.
      const quotaMemo = `${f.id}-quota`
      const usesPersistedMemo = persistedMemos.has(quotaMemo)
      if (usesPersistedMemo) await memos.ready([quotaMemo])
      try {
        return readerOnly(await f.readQuota(account, readContext()))
      } catch (err) {
        return { status: 'unavailable', reason: 'unrecognized', detail: (err as Error).message }
      } finally {
        if (usesPersistedMemo) memos.saveSoon([quotaMemo])
      }
    }
    let local: QuotaResult | null = null
    if (f.readQuota && !(fallbackOnly && preloadedKept?.quota)) {
      local = await readLocal()
    }
    if (!f.fetchQuota) return local!
    const off = quotaCheckOff(f.id, config, env)
    // A signed-out Account has nothing to ask about; its kept answer still shows.
    const ask =
      off || mode === 'never' || (await cachedLogin(account, pass)) === 'logged-out' ? 'never' : mode
    // The local reading's time stands for the last use on this computer: the Hosts write it while a session runs.
    const usedAt = local?.status === 'ok' ? Date.parse(local.observedAt) : Number.NaN
    const kept = await fetchedQuota(
      f.fetchQuota,
      account,
      readContext(),
      () => accountEnv(f, account, env),
      ask,
      {
        ...hint,
        ...(preloadedKept !== undefined ? { kept: preloadedKept } : {}),
        ...(Number.isFinite(usedAt) ? { usedAt } : {}),
        local,
        hostArgs: f.selectArgs && !account.isMain ? f.selectArgs(account) : [],
      },
    )
    if (pass) pass.finalKept.set(account.ref, kept)
    if (fallbackOnly && f.readQuota && !kept?.quota && local === null) {
      local = await readLocal()
    }
    return shownQuota(local, kept, off, f.fetchQuota.localFallbackOnly)
  }

  /** The Account asked for `account`'s Quota (`Runtime.quotaAsker`). */
  const askerOf = async (account: Account): Promise<Account> => {
    const peers = await peersOf(account)
    if (!peers.length) return account
    const list = [account, ...peers]
    const ref = (await askersOf(list, await groupsOf(list))).get(account.ref)
    return list.find((a) => a.ref === ref) ?? account
  }

  /**
   * Asks `asker`'s Host for its Quota now, outside `everyMinutes`, and says whether a new answer was kept. With
   * `notBefore` (real ms) an answer another reader took before that moment does not count.
   */
  const askQuotaNow = async (asker: Account, notBefore?: number): Promise<boolean> => {
    const file = quotaStoreFile(paths.stateDir, asker.family, asker.name)
    const before = (await readQuotaStore(file))?.attemptedAt
    await ownQuota(asker, 'force', {
      ...askHint(asker),
      ...(notBefore !== undefined ? { notBefore } : {}),
    }).catch(() => undefined)
    const after = await readQuotaStore(file)
    // An answer whose ask began before `notBefore` may hold the numbers from before the change, whenever it was kept.
    const seen = notBefore === undefined || Date.parse(after?.startedAt ?? '') >= notBefore
    return Boolean(after?.quota && !after.error && after.attemptedAt !== before && seen)
  }

  /**
   * Whether `asker`'s kept Quota is from after `sinceMs` (real ms), the moment a Limit Reset was spent (ADR-0072): its
   * ask began at or after that moment, or one made now did. Only a read; false when neither is so, and the numbers
   * kept are then still the ones from before.
   */
  const quotaSince = async (asker: Account, sinceMs: number): Promise<boolean> => {
    const kept = await readQuotaStore(quotaStoreFile(paths.stateDir, asker.family, asker.name))
    // After a failed ask `startedAt` is that ask's, and the numbers are older than it.
    if (kept?.quota && !kept.error && Date.parse(kept.startedAt ?? '') >= sinceMs) return true
    return askQuotaNow(asker, sinceMs)
  }

  /** The Family of an Account whose Host can spend a Limit Reset, or a `LimitResetError` saying what to do. */
  const limitResetFamily = (account: Account): FamilyDef => {
    const f = familyOf(account.family)
    if (account.kind !== 'api' && f.limitReset?.use) return f
    const page = account.kind !== 'api' ? f.limitReset?.vendorPage : undefined
    throw new LimitResetError(
      page
        ? `${f.title} cannot use a limit reset from the command line; it is used on ${page} (open it with \`sideby quota reset ${account.ref} --open\`)`
        : account.kind === 'api'
          ? `${account.ref} is an API account, which has no limit resets; they belong to subscription accounts`
          : `${f.title} has no limit reset sideby can use; check the vendor's own usage page`,
      { code: 'no-limit-reset' },
    )
  }

  /** Why a spend is refused whoever asks (ADR-0072), or null: in CI, and from a session under Unattended Mode. */
  const limitResetRefused = async (account: Account): Promise<{ why: string; code: string } | null> => {
    if (inCi(env)) return { why: 'Using a limit reset is off in CI', code: 'ci' }
    if (env.SIDEBY_ACCOUNT) {
      const st = await unattendedStatus({
        paths,
        families: [...families.keys()],
        env,
        now: now(),
        readOnly: true,
        ...(opts.desktopPresence ? { probeDesktop: opts.desktopPresence } : {}),
      }).catch(() => null)
      // WHY: ADR-0094 keep protecting Limit Resets under any active Policy (`st.on`) as well as active `whenAway`.
      if (st && (st.on || !st.effective.askNormally))
        return {
          why: `Unattended Mode is on, and using a limit reset cannot be undone, so it waits for the user: they can run \`sideby quota reset ${account.ref}\` themselves or use the Panel`,
          code: 'unattended',
        }
    }
    return null
  }

  /**
   * The comparison key of the login `account` is signed in as right now (`loginComparisonKey`), read from the Host's
   * files each time; undefined when it cannot be told (signed out, an unreadable sign-in, a Family without an
   * Identity). It holds the Login Key and the Identity, so it stays in the Runtime: a Limit Reset record keeps only a
   * salted digest of it, to tell that the login of an operation is unchanged (ADR-0072).
   */
  const loginKeyNow = async (account: Account): Promise<string | undefined> => {
    const f = families.get(account.family)
    if (!f || account.kind !== 'subscription') return undefined
    const [identity, loginKey] = await Promise.all([readIdentity(f, account), readLoginKey(account)])
    return loginComparisonKey({
      family: account.family,
      kind: account.kind,
      ...(identity ? { identity } : {}),
      ...(loginKey ? { loginKey } : {}),
    })
  }

  /**
   * Why an unresolved operation is not sent from `asker`: sideby cannot show that `asker` is still signed in as the
   * login the operation was sent for. The operation stays unresolved; only that login may ask about it again.
   * `refs` are the Accounts of `account`'s login now: an Account the operation names beside them may still be
   * signed in as its login, and can ask from there.
   */
  const otherLogin = (
    rec: LimitResetRecord,
    account: Account,
    asker: Account,
    known: boolean,
    refs: readonly string[],
  ): string => {
    const elsewhere = rec.accounts.filter((r) => !refs.includes(r))
    const retry = (ref: string) => `\`sideby quota reset ${ref} --yes --operation ${rec.operationId}\``
    return `${
      known
        ? `${asker.ref} is now signed in as a different login than the one operation ${rec.operationId} was sent for`
        : `sideby cannot read which login ${asker.ref} is signed in as now, so it cannot tell that it is the one operation ${rec.operationId} was sent for`
    }, and sideby will not retry that operation from this account: it would use a limit reset of the wrong login. Nothing was sent. Whether that earlier attempt used one is still unknown. ${
      elsewhere.length
        ? `If ${elsewhere.join(' or ')} is still signed in as the original login, run ${retry(elsewhere[0]!)}. Otherwise sign`
        : 'Sign'
    } in as the original login (\`sideby login ${asker.ref}\`), then run ${retry(account.ref)}; if you no longer use that login, check its count on the vendor's own usage page, then move ${limitResetFile(paths.stateDir, rec.operationId)} away`
  }

  /** Stops a spend while an operation file is there but cannot be read: it may be an unresolved one (ADR-0072). */
  const readableRecords = async () => {
    const scan = await scanLimitResetRecords(paths.stateDir)
    if (scan.unreadable.length)
      throw new LimitResetError(
        `${unreadableRecordsMessage(paths.stateDir, scan.unreadable)}. Nothing was sent`,
        { code: 'records-unreadable' },
      )
    return scan.records
  }

  /** `account` and the other Accounts of its Same Login, with their refs sorted. */
  const loginGroup = async (account: Account) => {
    const peers = await peersOf(account)
    return { peers, group: [account, ...peers], refs: [account.ref, ...peers.map((a) => a.ref)].sort() }
  }

  /** One request to spend a Limit Reset, ended after `FETCH_TIMEOUT_MS` whatever the Family does. */
  const sendLimitReset = async (f: FamilyDef, asker: Account, idempotencyKey: string) => {
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), opts.limitReset?.timeoutMs ?? FETCH_TIMEOUT_MS)
    const aborted = new Promise<never>((_, reject) => {
      ac.signal.addEventListener('abort', () => reject(new Error('no answer in time')), { once: true })
    })
    aborted.catch(() => {})
    try {
      return await Promise.race([
        f.limitReset!.use!(asker, {
          ...readContext(),
          signal: ac.signal,
          hostEnv: accountEnv(f, asker, env),
          idempotencyKey,
        }),
        aborted,
      ])
    } finally {
      clearTimeout(timer)
      if (!ac.signal.aborted) ac.abort()
    }
  }

  const loginOf = async (a: Account): Promise<LoginState | 'not-needed'> => {
    if (a.kind === 'api') return 'not-needed'
    try {
      return (await familyOf(a.family).loginState?.(a)) ?? 'unknown'
    } catch {
      return 'unknown'
    }
  }

  /**
   * The refs `next --among` allows (ADR-0102): each item is a ref, a name or a short command, as `sideby run` takes
   * it. One that names no enabled Account of this Family, or an empty list, is an error that names the valid ones.
   */
  const amongRefs = (
    items: readonly string[],
    enabled: readonly Account[],
    all: readonly Account[],
    f: FamilyDef,
  ): Set<string> => {
    const valid = new Set(enabled.map((a) => a.ref))
    const out = new Set<string>()
    const bad: string[] = []
    for (const item of items) {
      let ref: string | undefined
      try {
        // WHY: names resolve within the Family, so `main` is this Family's main Account and not ambiguous.
        ref = resolveRef(
          item,
          all.filter((a) => a.family === f.id),
          aliasRefs(config.aliases),
        ).ref
      } catch {
        ref = undefined
      }
      if (ref && valid.has(ref)) out.add(ref)
      else bad.push(item)
    }
    if (bad.length || !out.size)
      throw new UserError(
        `${bad.length ? `--among: ${bad.join(', ')} ${bad.length > 1 ? 'are not' : 'is not an'} enabled ${f.title} account${bad.length > 1 ? 's' : ''}` : '--among names no account'}; use a comma list of ${[...valid].join(', ')}`,
        { code: 'bad-value' },
      )
    return out
  }

  /**
   * An Expired Login (ADR-0071): only for a signed-in Subscription Account of a Family that reads its Host's login
   * records. A reader that throws counts as nothing known.
   */
  const loginEvidenceFor = async (
    a: Account,
    login?: LoginState | 'not-needed',
    pass?: PassCache,
  ): Promise<{ problem?: LoginProblem; workedAt?: string } | undefined> => {
    const f = families.get(a.family)
    if (!f?.readLoginEvents || a.kind === 'api') return undefined
    // `unknown` too: a Host whose sign-in sideby cannot see (agy, ADR-0082) still says when it needs a new one.
    const state = login ?? (await cachedLogin(a, pass))
    const ctx = readContext()
    // WHY: signed out counts only when a session said so (`lost`): a sign-out the user made is not an expiry (ADR-0158).
    const out = state === 'logged-out'
    if (!out && state !== 'logged-in' && state !== 'unknown') return undefined
    const loginMemo = `${a.family}-login`
    const hasLoginMemo = persistedMemos.has(loginMemo)
    const readEvents = async (): Promise<LoginEvents | undefined> => {
      // WHY: load only this family's tiny login-events shard (~20 KB) so cold CLI calls skip re-reading transcript tails without touching usage shards.
      if (hasLoginMemo) await memos.ready([loginMemo])
      try {
        return await f.readLoginEvents!(a, ctx)
      } catch {
        return undefined
      } finally {
        if (hasLoginMemo) memos.saveSoon([loginMemo])
      }
    }
    let eventsP: Promise<LoginEvents | undefined>
    if (pass) {
      let cached = pass.loginEvents.get(a.ref)
      if (!cached) {
        cached = readEvents()
        pass.loginEvents.set(a.ref, cached)
      }
      eventsP = cached
    } else {
      eventsP = readEvents()
    }
    const storeFile = f.fetchQuota ? quotaStoreFile(ctx.stateDir, a.family, a.name) : ''
    const keptP = !f.fetchQuota
      ? Promise.resolve(null)
      : pass?.finalKept.has(a.ref)
        ? Promise.resolve(pass.finalKept.get(a.ref) ?? null)
        : cachedStore(storeFile, pass)
    const [events, kept, mark, lost] = await Promise.all([
      eventsP,
      keptP,
      readLoginMark(loginMarkFile(ctx.stateDir, a.family, a.name)),
      readLoginLost(ctx.stateDir, a.family, a.name),
    ])
    const { expiredAt: _, ...worked } = events ?? {}
    const { loginExpiredAt: __, ...answer } = kept ?? {}
    const problem = out
      ? loginProblemOf(a.ref, worked, kept && (answer as QuotaStoreEntry), mark, lost)
      : loginProblemOf(a.ref, events, kept, mark, lost)
    const workedAt = [events?.workingAt, kept?.quota?.observedAt, mark]
      .filter((t): t is string => Number.isFinite(Date.parse(t ?? '')))
      .sort((x, y) => Date.parse(y) - Date.parse(x))[0]
    return { ...(problem ? { problem } : {}), ...(workedAt ? { workedAt } : {}) }
  }
  const loginProblemFor = async (a: Account, login?: LoginState | 'not-needed', pass?: PassCache) =>
    (await loginEvidenceFor(a, login, pass))?.problem

  /** A Family's one-time setup bound to this Runtime; a setup that throws is reported, never crashes the caller. */
  const bindSetup = (f: FamilyDef, setup: QuotaSetup): BoundQuotaSetup => {
    // The message is the error's own text; setup implementations must not put file contents into it.
    const blocked = (err: unknown): QuotaSetupPlan => ({
      status: 'blocked',
      file: '',
      diff: '',
      message: (err as Error)?.message ?? String(err),
    })
    return {
      family: f.id,
      summary: setup.summary,
      // Promise.resolve().then also catches a setup that throws synchronously.
      plan: () =>
        Promise.resolve()
          .then(() => setup.plan(readContext()))
          .catch(blocked),
      apply: () =>
        Promise.resolve()
          .then(() => setup.apply(readContext()))
          .catch(blocked),
      teardown: () =>
        Promise.resolve()
          .then(() => setup.teardown(readContext()))
          .catch((err: unknown) => ({ ok: false, message: (err as Error)?.message ?? String(err) })),
    }
  }

  // Only Claude Code has a suggestion to use; Codex only observes (spec §3.18).
  const onlyClaude = (account: Account): void => {
    if (account.family !== 'claude')
      throw new UserError(
        `${account.ref} has no suggested size to use yet: only Claude Code accounts do. Run \`sideby tune ${account.ref}\` to see what is observed`,
        { code: 'no-suggestion' },
      )
  }
  const readContext = (): ReadContext => ({
    home: paths.home,
    now: now(),
    stateDir: paths.stateDir,
    env,
  })
  /** The two config switches the Advisor reads and may change (spec §3.41). */
  const advisorConfig = () => ({
    unlock: config.advisor?.unlock === true,
    apiBetasOff: config.claude?.apiBetasOff === true,
  })
  /** After an Advisor change wrote the config file, this Runtime reads those two switches again. */
  const reloadAdvisorConfig = async () => {
    const fresh = await loadConfig(paths.configFile).catch(() => null)
    if (fresh) {
      config.advisor = fresh.advisor
      config.claude = fresh.claude
    }
  }

  /** The config value of the alias `name`, from own keys only (`constructor` is not an alias unless configured). */
  const ownAlias = (name: string): AliasValue | undefined =>
    config.aliases && Object.hasOwn(config.aliases, name) ? config.aliases[name] : undefined
  /** The config value of `ref` when it names an alias (no colon), as `resolveRef` reads it. */
  const aliasValue = (ref: string): AliasValue | undefined => (ref.includes(':') ? undefined : ownAlias(ref))

  /** What `prepareLaunch` and `launchCommand` both start from, so a preview cannot differ from the Launch. */
  const launchInputs = (
    ref: string,
    all: readonly Account[],
    userArgs: readonly string[],
    command: 'run' | 'login',
  ): LaunchCommandOptions => {
    const account = resolveRef(ref, all, aliasRefs(config.aliases))
    return {
      title: config.accountTitle === true,
      account,
      family: familyOf(account.family),
      familyArgs: familyArgsOf(config, account.family),
      accountArgs: config.accounts?.[account.ref]?.args ?? [],
      // An alias's arguments come before the user's; the Family sees both as the user's choice (ADR-0005).
      userArgs: command === 'run' ? [...aliasArgs(aliasValue(ref)), ...userArgs] : userArgs,
      command,
    }
  }

  // What the shell functions are made of; the script and the Shell Init Stamp both come from it.
  const shellInitInputs = async () => {
    const list = await accounts()
    // Routing helps only a Family that can route and has somewhere else to route to (spec §3.15).
    const routes = config.resumeRouting
      ? [...families.values()]
          .filter(
            (f) =>
              (f.selectVar || f.id === 'agy') &&
              f.resumedSession &&
              f.sessionWrittenAt &&
              list.some((a) => a.family === f.id && !a.isMain),
          )
          .map((f) =>
            f.id === 'agy'
              ? {
                  family: f.id,
                  bin: f.bin,
                  selectEnvVar: 'AGY_CLI_FORCE_FILE_TOKEN_STORAGE',
                  selectFlags: [
                    '--app_data_dir',
                    '-app_data_dir',
                    '--app-data-dir',
                    '--gemini_dir',
                    '-gemini_dir',
                    '--gemini-dir',
                  ],
                  extraPatterns: ['--conversation=', '-r='],
                }
              : { family: f.id, bin: f.bin, selectVar: f.selectVar! },
          )
      : []
    return { list, aliases: { ...config.aliases, ...config.pickCommands }, routes }
  }
  const aliasEdit = async (
    alias: string,
    status: AliasEditResult['status'],
    value: AliasValue | undefined,
  ): Promise<AliasEditResult> => {
    const args = aliasArgs(value)
    const files = await rt.writeShellInitFiles()
    return {
      ok: files.every((f) => f.ok),
      alias,
      status,
      ...(value === undefined ? {} : { kind: 'account' as const, account: aliasAccount(value) }),
      ...(args.length ? { args } : {}),
      ...(files.length ? { shellInitFiles: files } : {}),
    }
  }

  // The Live Sessions of each Account, for spreading picks (ADR-0083). A listing that fails counts none: the pick
  // still happens, ranked as if no Account had a Live Session.
  let countingLive: Promise<ReadonlyMap<string, number>> | undefined
  const sharedLiveCounts = () => {
    countingLive ??= liveSessionCounts().finally(() => {
      countingLive = undefined
    })
    return countingLive
  }
  const liveSessionCounts = async (): Promise<ReadonlyMap<string, number>> => {
    if (opts.picks?.liveSessions) return opts.picks.liveSessions()
    try {
      const { listLiveSessions } = await import('./core/live-sessions.ts')
      const n = new Map<string, number>()
      for (const s of (await listLiveSessions(rt, { deadlineMs: 3_000 })).sessions)
        n.set(s.account, (n.get(s.account) ?? 0) + 1)
      return n
    } catch {
      return new Map()
    }
  }

  const orcaTargetView = async (): Promise<{
    target: OrcaTargetSummary
    options: OrcaTargetOption[]
    agyAccounts: Account[]
    labels: Map<string, string>
    quotaUpdatedAt?: string
  }> => {
    const fresh = await loadConfig(paths.configFile).catch(() => null)
    if (fresh) {
      config.orca = fresh.orca
      config.disabled = fresh.disabled
      config.aliases = fresh.aliases
      config.agy = fresh.agy
    }
    const all = await accounts()
    const { accountLabels } = await import('./core/live-sessions.ts')
    const labels = accountLabels(rt, all)
    const agyAccounts = all.filter((a) => a.family === 'agy')
    const agyDef = families.get('agy')
    const group = config.agy?.pickGroup?.trim() || agyDef?.defaultQuotaGroup || 'Gemini Models'
    const t = now()
    const limits = takeoverLimits(handoffSettings(config).threshold)

    const entries = await Promise.all(
      agyAccounts.map(async (acc) => {
        const disabled = isAccountDisabled(acc, config.disabled)
        const login = disabled
          ? ('unknown' as const)
          : agyDef?.loginState
            ? await agyDef.loginState(acc).catch(() => 'unknown' as const)
            : ('unknown' as const)
        const store = await readQuotaStore(quotaStoreFile(paths.stateDir, 'agy', acc.name))
        const expiredAt = store?.loginExpiredAt ? Date.parse(store.loginExpiredAt) : Number.NaN
        const workingAt = store?.quota?.observedAt ? Date.parse(store.quota.observedAt) : Number.NaN
        const expired = Number.isFinite(expiredAt) && (!Number.isFinite(workingAt) || workingAt < expiredAt)
        const quota: QuotaResult = store?.quota
          ? { ...store.quota, fetched: true }
          : { status: 'unavailable', reason: 'no-session' }
        const label = labels.get(acc.ref) ?? acc.ref
        let quotaSummary: string | undefined
        let remainingPercent: number | undefined
        let resetsAt: string | undefined
        const quotaObservedAt =
          typeof store?.quota?.observedAt === 'string' && store.quota.observedAt
            ? store.quota.observedAt
            : undefined
        if (store?.quota) {
          const { matchesQuotaWindow, windowReset } = await import('./core/quota-levels.ts')
          const open = store.quota.windows.filter(
            (w) => matchesQuotaWindow(w, group) && !windowReset(w.resetsAt, t),
          )
          if (open.length) {
            let limiting = open[0]!
            let maxUsed = Math.min(100, Number(limiting.usedPercent) || 0)
            for (const w of open.slice(1)) {
              const used = Math.min(100, Number(w.usedPercent) || 0)
              const wReset = w.resetsAt ? Date.parse(w.resetsAt) : Number.POSITIVE_INFINITY
              const curReset = limiting.resetsAt ? Date.parse(limiting.resetsAt) : Number.POSITIVE_INFINITY
              if (used > maxUsed || (used === maxUsed && wReset < curReset)) {
                limiting = w
                maxUsed = used
              }
            }
            const left = Math.max(0, Math.round(100 - maxUsed))
            remainingPercent = left
            if (typeof limiting.resetsAt === 'string' && limiting.resetsAt) resetsAt = limiting.resetsAt
            quotaSummary = left === 0 ? 'full' : `${left}% left`
          }
        }
        const state: OrcaAccountQuotaState = disabled
          ? 'disabled'
          : login === 'logged-out' || expired
            ? 'signed-out'
            : remainingPercent === undefined
              ? 'unknown'
              : remainingPercent <= 0
                ? 'limited'
                : remainingPercent < 20
                  ? 'low'
                  : 'ok'
        return {
          acc,
          label,
          disabled,
          login,
          expired,
          quota,
          quotaSummary,
          remainingPercent,
          resetsAt,
          quotaObservedAt,
          state,
        }
      }),
    )

    const eligible = entries.filter((e) => !e.disabled && e.login !== 'logged-out' && !e.expired)
    let resolvedAccount: string | undefined
    let resolvedLabel: string | undefined
    if (eligible.length) {
      const plan = planHandoff(
        'agy',
        eligible.map((e) => ({
          ref: e.acc.ref,
          name: e.acc.name,
          isMain: e.acc.isMain,
          kind: e.acc.kind,
          login: e.login,
          quota: e.quota,
        })),
        t,
        { limits, lastResort: true, quotaGroup: group },
      )
      const picked = !plan.hasQuota ? (eligible.find((e) => e.acc.isMain) ?? eligible[0])!.acc.ref : plan.pick
      if (picked) {
        resolvedAccount = picked
        resolvedLabel = labels.get(picked) ?? picked
      }
    }

    const configured = config.orca?.target?.trim()
    const isPinned = Boolean(configured && configured !== 'auto')
    const target: OrcaTargetSummary = isPinned
      ? {
          mode: 'pinned',
          value: configured!,
          account: configured!,
          resolvedAccount: configured!,
          resolvedLabel: labels.get(configured!) ?? configured!,
        }
      : {
          mode: 'auto',
          value: 'auto',
          ...(resolvedAccount ? { resolvedAccount, resolvedLabel } : {}),
        }

    // WHY: ADR-0164 one time stands for every row, so it is the oldest number shown, never the newest.
    let oldestObsMs = Number.POSITIVE_INFINITY
    let quotaUpdatedAt: string | undefined
    for (const e of entries) {
      if (!e.quotaObservedAt || e.remainingPercent === undefined) continue
      if (e.state === 'disabled' || e.state === 'signed-out') continue
      const ms = Date.parse(e.quotaObservedAt)
      if (Number.isFinite(ms) && ms < oldestObsMs) {
        oldestObsMs = ms
        quotaUpdatedAt = e.quotaObservedAt
      }
    }

    const resolvedEntry = resolvedAccount ? entries.find((e) => e.acc.ref === resolvedAccount) : undefined
    const autoState: OrcaAccountQuotaState | undefined = resolvedEntry
      ? resolvedEntry.state
      : entries.length
        ? entries.every((e) => e.disabled)
          ? 'disabled'
          : 'signed-out'
        : undefined
    const autoOptLabel = resolvedLabel ? `Auto → ${resolvedLabel}` : 'Auto'
    const options: OrcaTargetOption[] = [
      {
        value: 'auto',
        label: autoOptLabel,
        ...(resolvedEntry?.quotaSummary ? { quotaSummary: resolvedEntry.quotaSummary } : {}),
        ...(resolvedEntry?.remainingPercent !== undefined
          ? { remainingPercent: resolvedEntry.remainingPercent }
          : {}),
        ...(resolvedEntry?.resetsAt ? { resetsAt: resolvedEntry.resetsAt } : {}),
        ...(resolvedEntry?.quotaObservedAt ? { quotaObservedAt: resolvedEntry.quotaObservedAt } : {}),
        ...(autoState ? { state: autoState } : {}),
      },
      ...entries.map((e) => ({
        value: e.acc.ref,
        label: e.label,
        ref: e.acc.ref,
        ...(e.disabled ? { disabled: true } : {}),
        ...(e.quotaSummary ? { quotaSummary: e.quotaSummary } : {}),
        ...(e.remainingPercent !== undefined ? { remainingPercent: e.remainingPercent } : {}),
        ...(e.resetsAt ? { resetsAt: e.resetsAt } : {}),
        ...(e.quotaObservedAt ? { quotaObservedAt: e.quotaObservedAt } : {}),
        state: e.state,
        ...(resolvedAccount && e.acc.ref === resolvedAccount ? { autoPicked: true } : {}),
      })),
    ]
    return { target, options, agyAccounts, labels, ...(quotaUpdatedAt ? { quotaUpdatedAt } : {}) }
  }

  const findOrcaAgyChat = async (chatRef: string, known?: (id: string) => Promise<boolean>) => {
    const needle = chatRef.trim()
    if (!needle)
      throw new UserError('give an Orca Chat id or short id (from `sideby sessions`)', {
        code: 'bad-value',
      })
    const all = await accounts()
    const agyAll = all.filter((a) => a.family === 'agy')
    const { accountLabels } = await import('./core/live-sessions.ts')
    const labels = accountLabels(rt, all)
    const [agentsMap, liveRes] = await Promise.all([
      orcaAgents(env, opts.orcaShim?.orcaAgents ? { run: opts.orcaShim.orcaAgents } : {}),
      import('./core/live-sessions.ts')
        .then((m) => m.listLiveSessions(rt, { only: 'agy', deadlineMs: 2_500 }))
        .catch(() => null),
    ])
    const candidates = new Map<string, { title?: string; liveAccount?: Account }>()
    if (agentsMap) {
      for (const [id, entry] of agentsMap) {
        if (entry.kind === 'chat' && (!entry.agent || entry.agent === 'antigravity')) {
          candidates.set(id, { ...(entry.title ? { title: entry.title } : {}) })
        }
      }
    }
    for (const s of liveRes?.sessions ?? []) {
      if (!s.orcaSessionId) continue
      const acc = agyAll.find((a) => a.ref === s.account)
      const prev = candidates.get(s.orcaSessionId)
      candidates.set(s.orcaSessionId, {
        ...(prev?.title || s.title ? { title: prev?.title || s.title } : {}),
        ...(acc ? { liveAccount: acc } : {}),
      })
    }
    const bareNeedle = needle.startsWith('orca_session_id:')
      ? needle.slice('orca_session_id:'.length)
      : needle
    const matches = [...candidates.entries()].filter(([id]) => bareNeedle && id.startsWith(bareNeedle))
    let sessionId: string
    if (matches.length === 1) sessionId = matches[0]![0]
    else if (matches.length > 1) {
      throw new UserError(`multiple Orca Chats match "${needle}"; pass more characters of the id`, {
        code: 'ambiguous',
      })
    } else if (
      /^[A-Za-z0-9._-]{8,128}$/.test(bareNeedle) &&
      (known ? await known(bareNeedle) : agentsMap === null)
    ) {
      sessionId = bareNeedle
    } else {
      throw new UserError(`no Orca Antigravity Chat found matching "${needle}"`, { code: 'not-found' })
    }
    return { sessionId, meta: candidates.get(sessionId), agyAll, labels }
  }

  const orcaInspectDeps =
    opts.orcaShim?.findOrcaBin || opts.orcaShim?.runCommand
      ? {
          ...(opts.orcaShim.findOrcaBin ? { findBin: opts.orcaShim.findOrcaBin } : {}),
          ...(opts.orcaShim.runCommand ? { run: opts.orcaShim.runCommand } : {}),
        }
      : {}

  const skillSendDeps = async (
    orca?: import('./panel/orca.ts').OrcaDeps,
  ): Promise<import('./core/skill-send.ts').SkillSendDeps> => {
    const [{ terminalLocks }, { systemOrca }, { listWithProcesses }] = await Promise.all([
      import('./core/orca-type.ts'),
      import('./panel/orca.ts'),
      import('./core/session-attention.ts'),
    ])
    return {
      // WHY: waiting for a turn to start takes Orca longer than its other answers.
      orca: orca ?? systemOrca(rt.env, { timeoutMs: 10_000 }),
      sessions: () => listWithProcesses(rt),
      invocation: async (s, name) => {
        const { skills } = await rt.skillList({
          dir: s.cwd ?? paths.home,
          ...(s.account ? { account: s.account } : { family: s.family }),
        })
        const f = skills.find((x) => x.name === name)?.families[s.family]
        if (!f || f.state === 'off' || f.state === 'missing') return undefined
        return f.invocation
      },
      lockTerminal: terminalLocks(paths.stateDir),
      caller: { pid: process.pid },
    }
  }
  const rt: Runtime = {
    paths,
    config,
    env,
    families,
    plugins: loaded.plugins,
    pluginErrors: loaded.errors,
    projectCategories: async (projects) => categories?.(projects),
    ...(loaded.categories ? { projectCategoriesFrom: loaded.categories.owner } : {}),
    async familyInfo() {
      return Promise.all(
        [...families.values()].map(async (f) => {
          const installed = (await which(f.bin, env)) !== null
          const broken = installed ? null : await brokenOnPath(f.bin, env)
          return {
            id: f.id,
            title: f.title,
            bin: f.bin,
            installUrl: f.installUrl,
            ...(typeof f.installCommand === 'string' && f.installCommand.trim()
              ? { installCommand: f.installCommand.trim() }
              : {}),
            installed,
            ...(broken ? { brokenBin: broken } : {}),
            plugin: loaded.familyOwner.get(f.id) ?? 'unknown',
            tuning: Boolean(f.readTuning),
            ...(hostSettingsFile(f) ? { settingsFile: hostSettingsFile(f) } : {}),
            ...(f.noApi ? { noApi: true as const } : {}),
            ...(f.noHandoff ? { noHandoff: true as const } : {}),
            ...(rt.quotaGroup(f.id) ? { pickGroup: rt.quotaGroup(f.id) } : {}),
            ...(f.mainOnly ? { mainOnly: true as const } : {}),
            ...(isFamilyDisabled(f.id, config.disabled) ? { disabled: true as const } : {}),
            ...(familyArgsOf(config, f.id).length ? { defaultArgs: familyArgsOf(config, f.id) } : {}),
            layout: { main: f.layout.main, ...(f.layout.account ? { account: f.layout.account } : {}) },
          }
        }),
      )
    },
    async familyDetails() {
      const info = new Map((await rt.familyInfo()).map((f) => [f.id, f]))
      return [...families.values()].map((f) => {
        // The merged list holds the wrapped config items, so identity tells which ones came from `extraSharedItems`.
        const fromConfig = extraConfigItems.get(f.id) ?? new Set<SharedItemDef>()
        return {
          ...info.get(f.id)!,
          layout: { main: f.layout.main, ...(f.layout.account ? { account: f.layout.account } : {}) },
          ...(f.selectVar ? { selectVar: f.selectVar } : {}),
          ...(f.selectArgs ? { selectArgs: true as const } : {}),
          login: { args: f.login.args ? [...f.login.args] : null, hint: f.login.hint },
          quota: Boolean(f.readQuota || f.fetchQuota),
          usage: Boolean(f.readUsage),
          quotaSetup: Boolean(f.quotaSetup),
          shared: f.sharedItems.map((item) => ({
            path: item.path,
            mode: item.mode,
            ...(item.key ? { key: item.key } : {}),
            ...(item.mainPath ? { mainPath: item.mainPath } : {}),
            ...(item.credential ? { credential: true } : {}),
            ...(item.noSymlink ? { noSymlink: true } : {}),
            source: fromConfig.has(item) ? ('config' as const) : ('family' as const),
            meaning: shareMeaning(item),
          })),
        }
      })
    },
    async setFamilyArgs(familyId, args, o = {}) {
      const f = familyOf(familyId)
      const r = await writeFamilyArgs(paths.configFile, f.id, args, o)
      if (!o.dryRun) {
        const fresh = await loadConfig(paths.configFile)
        config.families = fresh.families
      }
      return {
        family: f.id,
        title: f.title,
        before: r.before,
        after: r.after,
        changed: r.changed,
        file: tildify(paths.configFile, paths.home),
      }
    },
    accounts,
    async resolve(ref) {
      return resolveRef(ref, await accounts(), aliasRefs(config.aliases))
    },
    async status(account) {
      const f = familyOf(account.family)
      const problems: string[] = []
      // Plugin readers may throw synchronously or reject; either way the Account still gets a status.
      const safe = async <T>(what: string, fn: (() => Promise<T>) | undefined): Promise<T | undefined> => {
        if (!fn) return undefined
        try {
          return await fn()
        } catch (err) {
          problems.push(`${what}: ${(err as Error)?.message ?? String(err)}`)
          return undefined
        }
      }
      const [installed, login, model, identity, peers] = await Promise.all([
        which(f.bin, env),
        account.kind === 'api'
          ? undefined
          : safe('login state', f.loginState && (() => f.loginState!(account))),
        safe('model', f.model && (() => f.model!(account))),
        readIdentity(f, account),
        peersOf(account).catch(() => []),
      ])
      const loginProblem =
        account.kind === 'api' ? undefined : await loginProblemFor(account, login ?? 'unknown')
      return {
        ...account,
        familyTitle: f.title,
        hostInstalled: installed !== null,
        login: account.kind === 'api' ? 'not-needed' : (login ?? 'unknown'),
        ...(loginProblem ? { loginProblem } : {}),
        ...(model ? { model } : {}),
        ...(identity ? { identity } : {}),
        ...(peers.length ? { sameLogin: peers.map((p) => p.ref) } : {}),
        ...(isAccountDisabled(account, config.disabled) ? { disabled: true as const } : {}),
        ...(problems.length ? { problems } : {}),
      }
    },
    async doctor(o = {}) {
      return (await rt.doctorWithHistory(o)).report
    },
    async doctorWithHistory(o = {}) {
      let list = await accounts()
      const startArgs = startArgsOf(config, list)
      let fams: ReadonlyMap<string, FamilyDef> = families
      let scope: DoctorScope = { kind: 'all' }
      const freshConfig = await loadConfig(paths.configFile).catch(() => null)
      if (freshConfig) {
        config.claude = freshConfig.claude
        config.disabled = freshConfig.disabled
      }
      if (o.target) {
        if (families.has(o.target)) {
          list = list.filter((a) => a.family === o.target)
          fams = new Map([[o.target, families.get(o.target)!]])
          scope = { kind: 'family', family: o.target }
        } else {
          const one = resolveRef(o.target, list, aliasRefs(config.aliases))
          list = [one]
          fams = new Map([[one.family, familyOf(one.family)]])
          scope = { kind: 'account', ref: one.ref }
        }
      } else {
        // ADR-0095: whole-setup doctor skips disabled accounts and families with no enabled accounts.
        list = list.filter((a) => !isAccountDisabled(a, config.disabled))
        fams = new Map([...families.entries()].filter(([id]) => list.some((a) => a.family === id)))
      }
      // Shared Project Memory (spec §3.44): checked only while on, and only when the run includes active Claude.
      const claudeEnabled =
        fams.has('claude') && (!o.target ? !isFamilyDisabled('claude', config.disabled) : true)
      const memoryOn = config.claude?.shareMemory === true && claudeEnabled
      let mctx = memoryOn ? await memoryCtx() : null
      const input = {
        home: paths.home,
        families: fams,
        accounts: list,
        bus,
        force: Boolean(o.force),
        // Checked for every Family in the run, also when Doctor is aimed at one Account, so the saved result
        // of that Family keeps its skill warning.
        skillVersion: packageVersion(),
        // Desktop App data folders sideby made for an Account (spec §3.20).
        extraChecks: async (a: Account) => [
          ...(await checkAppData(loaded.plugins, paths.home, a, Boolean(o.force))),
          // Messages held in bypass permission mode (spec §3.32 step 2): the arguments the Account starts with.
          ...(await inboundFindings(a, startArgs(a))),
          // Memory an Account wrote on its own, folded into the Main Account by the Fix (spec §3.44).
          ...(mctx ? await memoryFindings(mctx, a) : []),
        ],
        loginProblem: (a: Account) => loginProblemFor(a),
      }
      // Auto Handoff warnings (spec §3.17) join the general Findings; they never fail Doctor.
      const all = o.target ? await accounts() : list
      const collectExtra = async () => {
        const claude = claudeEnabled ? fams.get('claude') : undefined
        const cacheNow = () => now().getTime()
        const agyAll = all.filter((a) => a.family === 'agy')
        const [handoffExtra, memoryExtra, orcaExtra] = await Promise.all([
          handoffFindings({
            settings: handoffSettings(config),
            families: [...fams.keys()],
            accounts: all,
            aliases: aliasRefs(config.aliases),
            ...(claude?.quotaSetup
              ? { claudeTap: tapState(await bindSetup(claude, claude.quotaSetup).plan()) }
              : {}),
            home: paths.home,
          }),
          // The Main Account's memory index and folder names (spec §3.44); warnings only.
          mctx
            ? mainMemoryFindings(
                mctx,
                all.filter((a) => a.family === 'claude'),
              ).catch(() => [])
            : Promise.resolve([]),
          // WHY: warn in Doctor when Orca's agy shim is shadowed, Orca native accounts conflict, or main is signed out (ADR-0096); reuse the same TTL caches as orcaStatus/orcaResolveChats.
          (async () => {
            const out: DoctorReport['general'] = []
            if (!fams.has('agy')) return out
            const shim = await checkOrcaShimStatus({
              home: paths.home,
              env,
              ...(opts.orcaShim?.probeLoginPath
                ? { probeLoginPath: opts.orcaShim.probeLoginPath }
                : { probeCache: { stateDir: paths.stateDir, now: cacheNow } }),
            }).catch(() => null)
            if (agyAll.length > 1 || shim?.installed) {
              if (shim?.profileModified) {
                out.push({
                  level: 'warn',
                  account: 'agy',
                  item: 'orca',
                  code: 'orca.profile-modified',
                  message: `Orca Chat profile block in ${shim.profileFile} has custom edits`,
                  hint: 'Inspect your login profile manually so sideby does not overwrite your edits',
                  source: 'core',
                  fixable: false,
                })
              }
              if (shim?.shadowed) {
                out.push({
                  level: 'warn',
                  account: 'agy',
                  item: 'orca',
                  code: 'orca.shim-shadowed',
                  message: `Orca Chat agy shim (${shim.shimPath}) is shadowed by ${shim.shadowedBy ?? 'another agy'} on login-shell PATH`,
                  hint: 'Move the sideby orca-shim block after other PATH lines in your login shell profile',
                  source: 'core',
                  fixable: false,
                })
              } else if (shim?.installed && shim.profileLoaded && shim.probeStatus === 'missing-from-path') {
                out.push({
                  level: 'warn',
                  account: 'agy',
                  item: 'orca',
                  code: 'orca.shim-missing-from-path',
                  message: `Orca Chat agy shim directory (${shim.shimDir}) was not found on ${shim.profileShell} login PATH`,
                  hint: 'Run `sideby orca setup --yes` or check `which -a agy` in a login shell',
                  source: 'core',
                  fixable: false,
                })
              } else if (shim?.installed && shim.profileLoaded && shim.probeStatus === 'probe-failed') {
                out.push({
                  level: 'warn',
                  account: 'agy',
                  item: 'orca',
                  code: 'orca.shim-probe-failed',
                  message: `Could not verify whether ${shim.profileShell} login PATH resolves to ${shim.shimPath} first`,
                  hint: 'Run `sideby orca status` or check `which -a agy` in your login shell',
                  source: 'core',
                  fixable: false,
                })
              }
              const orcaState = await inspectOrcaAntigravity(env, {
                ...orcaInspectDeps,
                ...(!opts.orcaShim?.runCommand ? { cache: { stateDir: paths.stateDir, now: cacheNow } } : {}),
              }).catch(() => null)
              if (orcaState?.orcaManagedConflict) {
                out.push({
                  level: 'warn',
                  account: 'agy',
                  item: 'orca',
                  code: 'orca.managed-conflict',
                  message:
                    'Orca native Antigravity account switching is active alongside sideby agy accounts',
                  hint: 'Disconnect Orca managed Antigravity accounts in Orca or manage Chats with sideby only',
                  source: 'core',
                  fixable: false,
                })
              }
              if (agyAll.length > 1 && orcaState?.chatAgySignedOut === true) {
                out.push({
                  level: 'warn',
                  account: 'agy',
                  item: 'orca',
                  code: 'orca.main-signed-out',
                  message:
                    'Main Antigravity account appears signed out in Orca; Orca checks agy:main before opening new Chats',
                  hint: 'Run `sideby login agy:main` so Orca Antigravity Chat passes startup checks',
                  source: 'core',
                  fixable: false,
                })
              }
            }
            return out
          })(),
        ])
        return [...handoffExtra, ...memoryExtra, ...orcaExtra]
      }
      const runWithExtra = async (): Promise<DoctorReport> => {
        // WHY: overlap general handoff/memory/Orca checks with per-account doctor checks while preserving finding order.
        const [r, extra] = await Promise.all([runDoctor(input), collectExtra()])
        return extra.length ? { ...r, general: [...r.general, ...extra] } : r
      }
      let report = await runWithExtra()
      if (o.fix) {
        const fixes = await applyFixes(report)
        // WHY: post-fix verification must read a fresh ProcessView rather than reusing the pre-fix snapshot.
        if (memoryOn) mctx = await memoryCtx()
        report = { ...(await runWithExtra()), fixes }
      }
      const history = mergeDoctorHistory(await readDoctorHistory(paths.stateDir), report, scope, now())
      if (o.persist !== false) await writeDoctorHistory(paths.stateDir, history)
      return { report, history }
    },
    doctorHistory: () => readDoctorHistory(paths.stateDir),
    async quotaSetups() {
      const out: { family: string; summary: string; plan: QuotaSetupPlan }[] = []
      for (const f of families.values()) {
        if (!f.quotaSetup) continue
        const setup = rt.quotaSetup(f.id)
        out.push({ family: f.id, summary: setup.summary, plan: await setup.plan() })
      }
      return out
    },
    quotaSetup(familyId) {
      const f = familyOf(familyId)
      if (!f.quotaSetup) throw new UserError(`${f.title} needs no quota setup`)
      return bindSetup(f, f.quotaSetup)
    },
    handoffSetup(familyId) {
      const f = familyOf(familyId)
      if (!f.handoff?.hookSetup)
        throw new UserError(
          `${f.title} needs no handoff setup: ${f.handoff?.starts.length ? 'sideby adds its hooks when it starts the account' : 'it cannot start a handoff, only take one over'}`,
        )
      return bindSetup(f, f.handoff.hookSetup)
    },
    async createAccount(familyId, name, o = {}) {
      const family = familyOf(familyId)
      const alias = o.alias?.trim() || undefined
      const ref = `${family.id}:${name}`
      if (alias) {
        const problem = rt.aliasProblem(alias, ref)
        if (problem) throw new UserError(`${problem}; nothing was created`, { code: 'alias-invalid' })
      }
      const created: CreateAccountResult = await createAccount({
        family,
        name,
        api: Boolean(o.api),
        home: paths.home,
        bus,
        accounts: await discoverAccounts(family, paths.home, ignore),
      })
      if (alias) {
        try {
          // An alias that already starts this Account keeps its arguments; creating the Account does not change them.
          const r = await addConfigAlias(
            paths.configFile,
            alias,
            created.account.ref,
            aliasArgs(ownAlias(alias)),
          )
          config.aliases = r.aliases
          created.alias = {
            name: alias,
            added: true,
            ...(r.status === 'exists' ? { message: 'already in the config' } : {}),
          }
        } catch (err) {
          created.alias = {
            name: alias,
            added: false,
            message: `${created.account.ref} was created, but the alias was not added: ${(err as Error).message}`,
          }
        }
      }
      const files = await rt.writeShellInitFiles()
      if (files.length) created.shellInitFiles = files
      created.ok = created.ok && created.alias?.added !== false && files.every((f) => f.ok)
      return created
    },
    async addAlias(alias, target, args = []) {
      const bad = aliasProblem(alias)
      if (bad) throw new UserError(`alias "${alias}" ${bad} (it becomes a shell function name)`)
      if (rt.pickCommandFamily(alias) !== undefined)
        throw new UserError(
          `"${alias}" is already a pick command; pick another name, or remove it first with \`sideby alias rm ${alias}\``,
          { code: 'alias-invalid' },
        )
      // Resolve first so the config only ever names an Account that exists, by its ref.
      const account = resolveRef(target, await accounts(), aliasRefs(config.aliases))
      const r = await addConfigAlias(paths.configFile, alias, account.ref, args)
      config.aliases = r.aliases
      return aliasEdit(alias, r.status, r.aliases[alias])
    },
    async renameAlias(from, to) {
      if (from === to) throw new UserError(`"${to}" is already the name`, { code: 'alias-invalid' })
      if (rt.pickCommandFamily(from) !== undefined)
        throw new UserError(
          `"${from}" is a pick command; rename it with \`sideby alias add ${to} --pick <family>\`, then \`sideby alias rm ${from}\``,
          { code: 'alias-invalid' },
        )
      const before = ownAlias(from)
      if (before === undefined)
        throw new UserError(`no short command "${from}" in the config; see \`sideby alias list\``, {
          code: 'alias-invalid',
        })
      const added = await rt.addAlias(to, aliasAccount(before), aliasArgs(before))
      if (added.status !== 'added')
        throw new UserError(
          `"${to}" already starts ${aliasAccount(before)}; remove "${from}" with \`sideby alias rm ${from}\``,
          {
            code: 'alias-invalid',
          },
        )
      const r = await removeConfigAlias(paths.configFile, from)
      config.aliases = r.aliases
      return { ...(await aliasEdit(to, 'renamed', before)), renamedFrom: from }
    },
    async removeAlias(alias) {
      const pickFamily = rt.pickCommandFamily(alias)
      if (pickFamily !== undefined) {
        const r = await removeConfigPickCommand(paths.configFile, alias)
        config.pickCommands = Object.keys(r.pickCommands).length ? r.pickCommands : undefined
        const files = await rt.writeShellInitFiles()
        return {
          ok: files.every((f) => f.ok),
          alias,
          status: r.status,
          ...(r.status === 'removed' ? { kind: 'pick' as const, family: pickFamily } : {}),
          ...(files.length ? { shellInitFiles: files } : {}),
        }
      }
      const before = ownAlias(alias)
      const r = await removeConfigAlias(paths.configFile, alias)
      config.aliases = r.aliases
      return aliasEdit(alias, r.status, r.status === 'removed' ? before : undefined)
    },
    async removeAccountPlan(ref) {
      const account = await rt.resolve(ref)
      const familyTitle = families.get(account.family)?.title ?? account.family
      const sameLogin = await rt.sameLogin(account)
      return planRemoveAccount({
        account,
        familyTitle,
        config,
        configFile: paths.configFile,
        home: paths.home,
        stateDir: paths.stateDir,
        sameLogin,
        liveSessionCount: async () => (await liveSessionCounts()).get(account.ref) ?? 0,
        desktopRunning: async () => {
          const map = await desktopStatuses(rt, [account]).catch(() => new Map())
          return Boolean(map.get(account.ref)?.running)
        },
        trash: opts.remove?.trash ?? systemTrashIn(env, paths.stateDir, now, ['trash']),
      })
    },
    async removeAccount(ref) {
      const account = await rt.resolve(ref)
      const familyTitle = families.get(account.family)?.title ?? account.family
      const sameLogin = await rt.sameLogin(account)
      const result = await applyRemoveAccount({
        account,
        familyTitle,
        config,
        configFile: paths.configFile,
        home: paths.home,
        stateDir: paths.stateDir,
        sameLogin,
        liveSessionCount: async () => (await liveSessionCounts()).get(account.ref) ?? 0,
        desktopRunning: async () => {
          const map = await desktopStatuses(rt, [account]).catch(() => new Map())
          return Boolean(map.get(account.ref)?.running)
        },
        trash: opts.remove?.trash ?? systemTrashIn(env, paths.stateDir, now, ['trash']),
      })
      const fresh = await loadConfig(paths.configFile)
      config.aliases = fresh.aliases
      config.display = fresh.display
      config.handoff = fresh.handoff
      config.accounts = fresh.accounts
      const shellInitFiles = result.removedAliases.length ? await rt.writeShellInitFiles() : []
      return {
        ...result,
        ...(shellInitFiles.length ? { shellInitFiles } : {}),
      }
    },
    async mergeAccountPlan(ref) {
      await rereadConfig()
      return planMergeAccount(await mergeDeps(await rt.resolve(ref)))
    },
    async mergeAccount(ref, o = {}) {
      await rereadConfig()
      const account = await rt.resolve(ref)
      // WHY: a refusal writes nothing, not even the lock.
      const seen = new Map<string, string>()
      const plan = await planMergeAccount(await mergeDeps(account, seen))
      if (plan.blocked) throw new MergeError(plan.blocked.code, plan.blocked.message)
      const release = await takeMergeLock(paths.stateDir)
      const result = await (async () => {
        // WHY: the short command may have been given to another Account while this waited for its turn.
        await rereadConfig()
        if ((await rt.resolve(ref)).ref !== account.ref) throw changedSince(ref)
        return applyMergeAccount(await mergeDeps(account, seen), o.fingerprint)
      })().finally(async () => {
        await release()
        await rereadConfig().catch(() => {})
      })
      const shellInitFiles = await rt.writeShellInitFiles()
      return { ...result, ...(shellInitFiles.length ? { shellInitFiles } : {}) }
    },
    async addPickCommand(name, familyId, o = {}) {
      const f = familyOf(familyId)
      if (f.noHandoff || f.mainOnly)
        throw new UserError(
          `${f.title} does not support pick commands; add a short command for a specific account with \`sideby alias add ${name} ${f.id}:<name>\``,
          { code: 'alias-invalid' },
        )
      const bad = aliasProblem(name)
      if (bad)
        throw new UserError(`"${name}" ${bad} (it becomes a shell function name)`, { code: 'alias-invalid' })
      const taken = ownAlias(name)
      if (taken !== undefined)
        throw new UserError(
          `"${name}" already starts ${aliasAccount(taken)}; pick another name, or remove it first with \`sideby alias rm ${name}\``,
          { code: 'alias-invalid' },
        )
      if (name === f.bin)
        throw new UserError(`"${name}" is the ${f.title} command itself; pick another name`, {
          code: 'alias-invalid',
        })
      const same = rt.pickCommandFamily(name) === f.id
      const shadows = same ? null : await which(name, env)
      const base = { alias: name, kind: 'pick' as const, family: f.id, ...(shadows ? { shadows } : {}) }
      // A preview first, as for every change sideby offers (spec §3.13): it writes only with `yes`.
      if (!same && !o.yes) return { ok: true, status: 'confirm', ...base }
      const r = await addConfigPickCommand(paths.configFile, name, f.id)
      config.pickCommands = r.pickCommands
      const files = await rt.writeShellInitFiles()
      return {
        ok: files.every((f) => f.ok),
        status: r.status,
        ...base,
        ...(files.length ? { shellInitFiles: files } : {}),
      }
    },
    pickCommandFamily(name) {
      return config.pickCommands && Object.hasOwn(config.pickCommands, name)
        ? config.pickCommands[name]
        : undefined
    },
    async pickChoice(name, po = {}) {
      const family = rt.pickCommandFamily(name)
      if (family === undefined)
        throw new UserError(
          `no pick command "${name}"; add one with \`sideby alias add ${name} --pick <family>\``,
        )
      return { name, ...(await rt.familyPick(family, po)) }
    },
    async familyPick(family, po = {}) {
      const f = familyOf(family)
      // API Accounts are never picked, also not as the fallback (ADR-0035).
      const allSubs = (await accounts()).filter((a) => a.family === f.id && a.kind !== 'api')
      const subs = allSubs.filter((a) => !isAccountDisabled(a, config.disabled))
      if (f.noHandoff)
        throw new UserError(
          `${f.title} quota is per model group rather than per account, so sideby cannot rank its accounts; pick one yourself: ${
            subs.map((a) => `sideby run ${a.ref}`).join(', ') || `sideby new ${f.id} <name>`
          }`,
          { code: 'no-quota-source' },
        )
      if (allSubs.length && !subs.length)
        throw new UserError(`${f.title} is disabled; run \`sideby enable ${f.id}\` to use it again`, {
          code: 'disabled',
        })
      if (!subs.length)
        throw new UserError(
          `no ${f.title} subscription accounts yet; create one with \`sideby new ${f.id} --next\``,
          { code: 'no-accounts' },
        )
      const main = subs.find((a) => a.isMain)?.ref ?? null
      if (!f.readQuota && !f.fetchQuota) {
        const ref = main ?? subs[0]!.ref
        // Nothing to rank, but a start still counts for the next pick (ADR-0083).
        if (po.record) {
          const groups = await groupsOf(subs)
          await rt.pickLoad(
            true,
            () => ({
              result: ref,
              candidates: subs.map(
                (a): HandoffCandidate => ({
                  ref: a.ref,
                  name: a.name,
                  isMain: a.isMain,
                  kind: a.kind,
                  login: 'unknown',
                  quota: { status: 'unavailable', reason: 'no-source' },
                  ...(groups.get(a.ref) ? { sameLogin: groups.get(a.ref)! } : {}),
                }),
              ),
            }),
            (r) => r,
            po.recorded,
          )
        }
        return { family, choice: { ref, reason: 'no-quota-data' } }
      }
      const plan = await rt.handoff(f.id, {
        picks: po.record ? (p) => choosePick(p, main).ref : 'read',
        ...(po.args ? { args: po.args } : {}),
        ...(po.recorded ? { recorded: po.recorded } : {}),
      })
      return { family, choice: choosePick(plan, main) }
    },
    async pickSuggestion(familyId, given) {
      const f = families.get(familyId)
      if (!f || f.mainOnly || f.noHandoff) return null
      const existing = Object.entries(config.pickCommands ?? {}).find(([, fam]) => fam === f.id)
      if (existing) return { name: existing[0], exists: true }
      const all = given ?? (await accounts())
      if (all.filter((a) => a.family === f.id && a.kind !== 'api').length < 2) return null
      const familyAliases = aliasesByAccount(aliasRefs(config.aliases), all)
      const names = all.filter((a) => a.family === f.id).flatMap((a) => familyAliases.get(a.ref) ?? [])
      const name = suggestPickName(f.id, f.bin, names)
      if (
        !name ||
        aliasProblem(name) ||
        ownAlias(name) !== undefined ||
        rt.pickCommandFamily(name) !== undefined
      )
        return { name: null, exists: false }
      const shadows = await which(name, env)
      return { name, exists: false, ...(shadows ? { shadows } : {}) }
    },
    aliasProblem(alias, ref) {
      const bad = aliasProblem(alias)
      if (bad) return `alias "${alias}" ${bad} (it becomes a shell function name)`
      if (rt.pickCommandFamily(alias) !== undefined)
        return `"${alias}" is already a pick command; pick another name`
      const value = ownAlias(alias)
      const taken = value === undefined ? undefined : aliasAccount(value)
      if (taken !== undefined && taken !== ref)
        return `alias "${alias}" already starts ${taken}; pick another name`
      return null
    },
    async shellInitScript(shell) {
      const { list, aliases, routes } = await shellInitInputs()
      return shellInitScript(list, aliases, routes, { shell, stampFile: shellInitStampFile(paths.stateDir) })
    },
    async writeShellInitFiles(shells = SHELLS) {
      // Another process may have changed the other kind of short command since this Runtime read the config: write
      // what the file holds now, so a rewrite never drops one.
      const fresh = await loadConfig(paths.configFile).catch(() => null)
      if (fresh) {
        config.aliases = fresh.aliases
        config.pickCommands = fresh.pickCommands
      }
      const out: ShellInitWrite[] = []
      for (const shell of shells) {
        const file = config.shellInitFile?.[shell]
        if (file) out.push(await writeShellInitFile(shell, file, paths.home, await rt.shellInitScript(shell)))
      }
      // Open terminals reload on their next prompt; a stamp that cannot be written only means they wait for a new one.
      const { list, aliases, routes } = await shellInitInputs()
      await writeShellInitStamp(
        shellInitStampFile(paths.stateDir),
        shellInitGeneration(list, aliases, routes),
      ).catch(() => {})
      return out
    },
    egressAhead(ref) {
      return egressAhead(opts.network?.fetcher ?? fetchTrace, async (fetcher) => {
        const a = await rt.resolve(ref)
        // WHY: a Plugin can give this Launch another route, and a check over the wrong one would be a second request.
        if (isAccountDisabled(a, config.disabled) || bus.has('launch.before', a.family)) return
        await guardLaunch({
          account: a,
          env: accountEnv(familyOf(a.family), a, env),
          stateDir: paths.stateDir,
          fetcher,
          ...(opts.network?.print ? { print: opts.network.print } : {}),
          now,
        })
      })
    },
    async prepareLaunch(ref, userArgs, command, opts = {}) {
      // A Handoff chain can run for hours: an Account's arguments changed meanwhile apply to its next start.
      const fresh = await loadConfig(paths.configFile).catch(() => null)
      if (fresh) {
        config.accounts = fresh.accounts
        config.families = fresh.families
        config.disabled = fresh.disabled
        config.unattended = fresh.unattended
        config.ask = fresh.ask
        config.advisor = fresh.advisor
        config.claude = fresh.claude
        config.agyMod = fresh.agyMod
        config.piMod = fresh.piMod
        // Progress Reminders turned on, off or to another interval reach the next session a chain starts too.
        config.progress = fresh.progress
        config.skillScopes = fresh.skillScopes
        config.repoSkills = fresh.repoSkills
        config.manualSkills = fresh.manualSkills
      }
      const all = await accounts()
      const inputs = launchInputs(ref, all, userArgs, command)
      if (command === 'run' && isAccountDisabled(inputs.account, config.disabled))
        throw disabledLaunchError(inputs.account, config.disabled)
      const rawAliasArgs = command === 'run' ? aliasArgs(aliasValue(ref)) : []
      const rawIsolatedSlot =
        command === 'run' &&
        inputs.account.family === 'agy' &&
        env[ORCA_STRUCTURED_VAR] === '1' &&
        isAgyAcpLaunch(userArgs) &&
        !findAgyDirFlag(
          [...(inputs.familyArgs ?? []), ...inputs.accountArgs, ...rawAliasArgs],
          AGY_SKIP_VALUE_FLAGS,
        )
          ? await detectOrcaIsolatedSlotArgs(userArgs, AGY_SKIP_VALUE_FLAGS, paths.home, env)
          : null
      if (rawIsolatedSlot && !inputs.account.isMain) {
        inputs.userArgs = [...rawAliasArgs, ...rawIsolatedSlot.strippedArgs]
      }
      if (command === 'run') {
        const mergedArgs = [...(inputs.familyArgs ?? []), ...inputs.accountArgs, ...inputs.userArgs]
        const chatId = orcaChatSessionId(env, inputs.account.family, mergedArgs)
        if (chatId) {
          const lookup = await lookupOrcaChatBinding(paths.stateDir, chatId, inputs.account.family, {
            accounts: all,
            disabled: config.disabled,
            checkGen: true,
          })
          if (lookup.state === 'unreadable') {
            throw new UserError(
              `cannot read Orca Chat binding (${lookup.reason}); run \`sideby orca status\``,
              { code: 'unreadable' },
            )
          }
          if (lookup.state === 'bound-disabled') {
            throw disabledLaunchError(lookup.account, config.disabled)
          }
          if (lookup.state === 'bound-missing' && (lookup.reason === 'recreated' || !opts.replaceIfRemoved)) {
            const why = lookup.reason === 'recreated' ? 'was removed and recreated' : 'no longer exists'
            throw new UserError(
              `this Orca Chat is bound to ${lookup.accountRef}, which ${why}; run \`sideby orca status\` before reopening it`,
              { code: 'missing' },
            )
          }
          if (lookup.state === 'bound' && lookup.account.ref !== inputs.account.ref) {
            throw new UserError(
              `Orca Chat ${chatId} is already bound to ${lookup.account.ref}, not ${inputs.account.ref}`,
              { code: 'conflict' },
            )
          }
        }
      }
      if (opts.sideAnswer) {
        const p = await prepareLaunch({
          ...inputs,
          familyArgs: [],
          accountArgs: [],
          userArgs,
          title: false,
          ...(config.claude?.apiBetasOff === true ? { apiBetasOff: true } : {}),
          label: launchLabel(ref, inputs.account, all),
          baseEnv: env,
          bus,
        })
        await sessionReady(p, false, opts.egress ? { egress: opts.egress } : {})
        return p
      }
      const p = await prepareLaunch({
        ...inputs,
        // Claude Code's advisor (spec §3.41, ADR-0074): unlocked in Claude subscription sessions while config says so.
        ...(config.advisor?.unlock === true ? { advisorUnlock: true } : {}),
        // Claude API Accounts get the variable that turns experimental betas off at Launch, so a settings file that
        // Subscription Accounts share never carries it (ADR-0074).
        ...(config.claude?.apiBetasOff === true ? { apiBetasOff: true } : {}),
        // Config `ask.permissions: account` (ADR-0070): the AI Task keeps the Account's own arguments, as `run` does.
        ...(opts.aiTask && aiTaskPermissions(config) === 'checked' ? { aiTask: true } : {}),
        label: launchLabel(ref, inputs.account, all),
        baseEnv: env,
        bus,
      })
      // sideby's Claude Code mod (spec §3.32 step 3): a view only, so it comes after every Plugin's `launch.before`.
      if (command === 'run' && p.family.id === 'claude' && config.claudeMod !== false)
        p.args = await withClaudeMod(p.args, {
          bin: await which(p.bin, p.env),
          env: p.env,
          stateDir: paths.stateDir,
        })
      // WHY: sideby's pi extension (spec §3.32 step 3b): a view only, so it too comes after every `launch.before`.
      if (command === 'run' && p.family.id === 'pi' && config.piMod !== false)
        p.args = withPiMod(p.args, piModFile(), {
          tty: hostTerminal(),
          env: p.env,
        })
      // WHY: Orca's agent-view plugin (spec §3.32 step 3): whatever `claudeMod` says, since Orca's subagent view needs it.
      if (command === 'run' && p.family.id === 'claude' && !claudeHeadless(p.args))
        p.args = withOrcaAgentView(p.args, p.env)
      // WHY: verify user/account/plugin args did not tamper with agy's managed account dir (ADR-0090).
      if (p.family.id === 'agy') {
        const problem = agyLaunchDirProblem(p.account, p.args)
        if (rawIsolatedSlot && p.account.isMain) {
          const postSlot =
            p.env[ORCA_STRUCTURED_VAR] === '1' && isAgyAcpLaunch(p.args)
              ? await detectOrcaIsolatedSlotArgs(p.args, AGY_SKIP_VALUE_FLAGS, paths.home, p.env)
              : null
          if (!postSlot || postSlot.slotDir !== rawIsolatedSlot.slotDir) {
            throw new UserError(
              problem ??
                `sideby manages the Antigravity CLI account directory (${p.account.ref}); keep Orca's isolated session slot`,
              { code: 'launch-refused' },
            )
          }
        } else if (problem) {
          throw new UserError(problem, { code: 'launch-refused' })
        }
        p.env.SIDEBY_AGY_SHIM_ACTIVE = '1'
      }
      if (command === 'run') {
        const postChatId = orcaChatSessionId(env, p.family.id, p.args)
        if (postChatId) {
          const postLookup = await lookupOrcaChatBinding(paths.stateDir, postChatId, p.family.id, {
            accounts: all,
            disabled: config.disabled,
            checkGen: true,
          })
          if (postLookup.state === 'unreadable') {
            throw new UserError(
              `cannot read Orca Chat binding (${postLookup.reason}); run \`sideby orca status\``,
              { code: 'unreadable' },
            )
          }
          if (postLookup.state === 'bound-disabled') {
            throw disabledLaunchError(postLookup.account, config.disabled)
          }
          if (
            postLookup.state === 'bound-missing' &&
            (postLookup.reason === 'recreated' || !opts.replaceIfRemoved)
          ) {
            const why = postLookup.reason === 'recreated' ? 'was removed and recreated' : 'no longer exists'
            throw new UserError(
              `this Orca Chat is bound to ${postLookup.accountRef}, which ${why}; run \`sideby orca status\` before reopening it`,
              { code: 'missing' },
            )
          }
          if (postLookup.state === 'bound' && postLookup.account.ref !== p.account.ref) {
            throw new UserError(
              `Orca Chat ${postChatId} is already bound to ${postLookup.account.ref}, not ${p.account.ref}`,
              { code: 'conflict' },
            )
          }
        }
      }
      // WHY: terminal agy statusLine/title mod via session-scoped `--settings` (ADR-0088).
      if (command === 'run' && p.family.id === 'agy' && config.agyMod !== false) {
        const agyMod = await withAgyMod(p.args, {
          accountDir: p.account.dir,
          mainDir: mainDirOf(p.family, paths.home),
          stateDir: paths.stateDir,
          accountTitle: config.accountTitle === true,
          now: now(),
        })
        p.args = agyMod.args
        if (agyMod.env) Object.assign(p.env, agyMod.env)
        if (agyMod.cleanup) p.cleanup = agyMod.cleanup
      }
      // Network Guard (spec §3.35) and Unattended Mode (§3.37): last, on the environment the Host gets, so the check
      // takes the Host's route.
      await sessionReady(p, command === 'run', { ...opts, skillScopes: true })
      // Carried trust (spec §3.43): only once nothing refused the Launch, for a session a person works in.
      if (
        command === 'run' &&
        p.family.id === 'claude' &&
        config.claude?.carryTrust === true &&
        !claudeHeadless(p.args)
      )
        await carryAtLaunch(p.account, all)
      if (command === 'run' && p.title && p.family.resumedSession?.(p.args)) {
        const { resumedLaunchTitle } = await import('./core/handoff-title-lookup.ts')
        const inherited = await resumedLaunchTitle(paths.stateDir, p.family, p.args, all)
        if (inherited) p.handoffTitle = inherited
      }
      return p
    },
    async unattendedStatus() {
      return unattendedStatus({
        paths,
        families: [...families.keys()],
        env,
        now: now(),
        ...(opts.desktopPresence ? { probeDesktop: opts.desktopPresence } : {}),
      })
    },
    unattendedSetup(familyId) {
      familyOf(familyId)
      const setup = unattendedSetupFor(familyId)
      if (!setup)
        throw new UserError(
          `\`sideby unattended setup\` is only needed for ${UNATTENDED_SETUP_FAMILIES.join(' and ')} (Claude and Codex get hooks automatically when sideby starts them)`,
          { code: 'no-setup' },
        )
      return setup
    },
    async speedStatus(known) {
      const fresh = await loadConfig(paths.configFile).catch(() => null)
      const all = known ?? (await accounts())
      const have = [...new Set(all.map((a) => a.family))].flatMap((id) => {
        const f = families.get(id)
        return f ? [{ id, title: f.title }] : []
      })
      return speedOverview({
        families: have,
        claudeMod: (fresh ?? config).claudeMod !== false,
        piMod: (fresh ?? config).piMod !== false,
        grokPlan: () => grokSpeed(all).plan(),
      })
    },
    speedSetup(familyId) {
      familyOf(familyId)
      if (familyId !== 'grok')
        throw new UserError(
          familyId === 'claude' || familyId === 'pi'
            ? `${familyOf(familyId).title} needs no setup: sessions sideby starts show the speed (config ${familyId === 'claude' ? 'claudeMod' : 'piMod'})`
            : `${familyOf(familyId).title} cannot show the output speed yet; \`sideby speed\` says why`,
          { code: 'no-setup' },
        )
      return grokSpeed()
    },
    async unattendedEnded(ctx) {
      return (await bus.runIsolated('unattended.ended', '', ctx))
        .filter((r) => r.error)
        .map((r) => ({ plugin: r.plugin, error: r.error!.message }))
    },
    async networkStatus(o = {}) {
      return networkOverview({
        accounts: await accounts(),
        env,
        envFor: async (a) => accountEnv(familyOf(a.family), a, env),
        ...(o.check ? { check: true } : {}),
        ...(opts.network?.fetcher ? { fetcher: opts.network.fetcher } : {}),
        ...(opts.network?.print ? { print: opts.network.print } : {}),
        now,
      })
    },
    async networkExits() {
      return networkExits({
        accounts: await accounts(),
        env,
        envFor: async (a) => accountEnv(familyOf(a.family), a, env),
        ...(opts.network?.fetcher ? { fetcher: opts.network.fetcher } : {}),
        ...(opts.network?.print ? { print: opts.network.print } : {}),
        now,
      })
    },
    async networkDiagnose() {
      return networkDiagnose({
        accounts: await accounts(),
        env,
        envFor: async (a) => accountEnv(familyOf(a.family), a, env),
        ...(opts.network?.probe ? { probe: opts.network.probe } : {}),
        ...(opts.network?.system ? { system: opts.network.system } : {}),
        now,
      })
    },
    async launchCommand(ref, userArgs, command) {
      const inputs = launchInputs(ref, await accounts(), userArgs, command)
      return { account: inputs.account, family: inputs.family, ...launchCommand(inputs) }
    },
    async resumeLaunch(familyId, userArgs, ro = {}) {
      const family = familyOf(familyId)
      if (!family.resumedSession || !family.sessionWrittenAt)
        throw new UserError(
          `${family.title} sessions cannot be routed; start an account yourself with \`sideby run <account> -- …\``,
        )
      // ADR-0099: the Host run unchanged is a Launch too, so other guards leave its Egress to sideby.
      const host: HostLaunch = {
        family,
        bin: family.bin,
        args: [...userArgs],
        env: { ...env, [DECIDED_BY_ENV]: decidedByMark(process.pid) },
      }
      const fresh = await loadConfig(paths.configFile).catch(() => null)
      if (fresh) config.disabled = fresh.disabled
      const list = await accounts()
      const main = list.find((a) => a.family === family.id && a.isMain)
      // The Host run unchanged still talks to its vendor: Network Guard checks it as the Main Account (spec §3.35),
      // Unattended Mode covers it (§3.37), and `accountTitle` still names and watches its tab (ADR-0121).
      const guarded = async (start: HostLaunch, account: Account | undefined): Promise<HostLaunch> => {
        let titled = start
        if (
          config.accountTitle === true &&
          account &&
          !(family.id === 'claude' && claudeHeadless(start.args))
        ) {
          const { accountLabels } = await import('./core/live-sessions.ts')
          const label = accountLabels(rt, list).get(account.ref) ?? account.ref
          const { title, keepArgs } = accountTitleSetup(family, label, start.args)
          const handoffTitle = family.resumedSession?.(start.args)
            ? await (await import('./core/handoff-title-lookup.ts')).resumedLaunchTitle(
                paths.stateDir,
                family,
                start.args,
                list,
              )
            : undefined
          titled = {
            ...start,
            account,
            title,
            ...(handoffTitle ? { handoffTitle } : {}),
            env: {
              ...start.env,
              SIDEBY_ACCOUNT: start.env.SIDEBY_ACCOUNT ?? account.ref,
              SIDEBY_LABEL: start.env.SIDEBY_LABEL ?? label,
            },
            args: keepArgs.length ? [...keepArgs, ...start.args] : start.args,
          }
        }
        // WHY: Orca's agent-view plugin (spec §3.32 step 3): the Host run unchanged never goes through `prepareLaunch`.
        const h =
          family.id === 'claude' && !claudeHeadless(titled.args)
            ? { ...titled, args: withOrcaAgentView(titled.args, titled.env) }
            : titled
        const net = !ro.ignoreNetwork && guardOn(await readNetworkGuard(env), h.env)
        const unattended = Boolean(ro.unattended) || config.unattended !== undefined
        const progress = validEvery(config.progress?.every) && PROGRESS_FAMILIES.includes(family.id)
        if (!net && !unattended && !progress) return h
        if (!main) return h
        const p: PreparedLaunch = { ...h, account: main, args: [...h.args], env: { ...h.env } }
        // WHY: Shared Project Memory stays limited to `prepareLaunch` (spec §3.44); direct resume runs only
        // Network Guard, Unattended Mode and Progress Reminders here.
        await sessionReady(p, true, {
          ignoreNetwork: !net,
          ...(ro.unattended ? { unattended: true } : {}),
          skipMemory: true,
        })
        return {
          family: p.family,
          bin: p.bin,
          args: p.args,
          env: p.env,
          ...(h.title ? { title: h.title } : {}),
          ...(h.handoffTitle ? { handoffTitle: h.handoffTitle } : {}),
          ...(h.account ? { account: h.account } : {}),
          ...(p.notice ? { notice: p.notice } : {}),
        }
      }
      // A select variable already set means an Account was chosen on purpose: run the Host as it is unless disabled.
      const checkExplicitOrcaBinding = async (selected: Account | undefined) => {
        const acpArgs = [
          ...familyArgsOf(config, family.id),
          ...(selected ? (config.accounts?.[selected.ref]?.args ?? []) : []),
          ...userArgs,
        ]
        const explicitAcpId = orcaChatSessionId(env, family.id, acpArgs)
        if (!explicitAcpId) return
        const lookup = await lookupOrcaChatBinding(paths.stateDir, explicitAcpId, family.id, {
          accounts: list,
          disabled: config.disabled,
          checkGen: true,
        })
        if (lookup.state === 'unreadable') {
          throw new UserError(
            `cannot read Orca Chat binding (${lookup.reason}); run \`sideby orca status\``,
            { code: 'unreadable' },
          )
        }
        if (lookup.state === 'bound-disabled') {
          throw disabledLaunchError(lookup.account, config.disabled)
        }
        if (lookup.state === 'bound-missing') {
          const why = lookup.reason === 'recreated' ? 'was removed and recreated' : 'no longer exists'
          throw new UserError(
            `this Orca Chat is bound to ${lookup.accountRef}, which ${why}; run \`sideby orca status\` before reopening it`,
            { code: 'missing' },
          )
        }
        if (lookup.state === 'bound' && (!selected || selected.ref !== lookup.account.ref)) {
          throw new UserError(`Orca Chat ${explicitAcpId} is already bound to ${lookup.account.ref}`, {
            code: 'conflict',
          })
        }
      }
      const selectDir = family.selectVar ? env[family.selectVar] : undefined
      if (selectDir) {
        const selected = list.find((a) => a.dir === selectDir)
        await checkExplicitOrcaBinding(selected)
        if (selected && isAccountDisabled(selected, config.disabled))
          throw disabledLaunchError(selected, config.disabled)
        if (!selected && isFamilyDisabled(family.id, config.disabled))
          throw disabledLaunchError({ family: family.id, ref: family.id }, config.disabled)
        return { launch: await guarded(host, selected) }
      }
      // WHY: agy selects accounts via --app_data_dir / AGY_CLI_FORCE_FILE_TOKEN_STORAGE rather than selectVar (ADR-0091).
      let agyForceFileTokenVar: string | undefined
      const structuredAcp =
        family.id === 'agy' && env[ORCA_STRUCTURED_VAR] === '1' && isAgyAcpLaunch(userArgs)
      if (family.id === 'agy') {
        const { AGY_FORCE_FILE_TOKEN_VAR, findAgyDirTarget } = await import('./families/agy/layout.ts')
        agyForceFileTokenVar = AGY_FORCE_FILE_TOKEN_VAR
        const dirTarget = findAgyDirTarget(userArgs, AGY_SKIP_VALUE_FLAGS, paths.home)
        const isolatedSlot =
          dirTarget && structuredAcp
            ? await detectOrcaIsolatedSlotArgs(userArgs, AGY_SKIP_VALUE_FLAGS, paths.home, env)
            : null
        if (dirTarget ? !isolatedSlot : !structuredAcp && Boolean(env[AGY_FORCE_FILE_TOKEN_VAR])) {
          const selected = dirTarget
            ? dirTarget.dir
              ? list.find((a) => a.dir === dirTarget.dir)
              : undefined
            : main
          await checkExplicitOrcaBinding(selected)
          if (selected && isAccountDisabled(selected, config.disabled))
            throw disabledLaunchError(selected, config.disabled)
          if (!selected && isFamilyDisabled(family.id, config.disabled))
            throw disabledLaunchError({ family: family.id, ref: family.id }, config.disabled)
          // WHY: without a dir flag agy runs Main, whose login is in the keychain; the variable an extra Account's
          // session passed on would make it ask to sign in (ADR-0090).
          const isDiscovery =
            dirTarget &&
            env[ORCA_STRUCTURED_VAR] !== '1' &&
            isAgyAcpLaunch(userArgs) &&
            (await isOrcaDiscoverySlotArgs(userArgs, AGY_SKIP_VALUE_FLAGS, paths.home, env))
          if (!dirTarget || isDiscovery) {
            const { [AGY_FORCE_FILE_TOKEN_VAR]: _inherited, ...mainEnv } = host.env
            return {
              launch: await guarded({ ...host, env: { ...mainEnv, SIDEBY_AGY_SHIM_ACTIVE: '1' } }, selected),
            }
          }
          return {
            launch: await guarded({ ...host, env: { ...host.env, SIDEBY_AGY_SHIM_ACTIVE: '1' } }, selected),
          }
        }
      }
      const route = await findResumeRoute(family, list, userArgs)
      const acpArgs = [
        ...familyArgsOf(config, family.id),
        ...(route.account ? (config.accounts?.[route.account.ref]?.args ?? []) : []),
        ...userArgs,
      ]
      const acpChatId = orcaChatSessionId(env, family.id, acpArgs)
      const acpLookup = acpChatId
        ? await lookupOrcaChatBinding(paths.stateDir, acpChatId, family.id, {
            accounts: list,
            disabled: config.disabled,
            checkGen: true,
          })
        : null
      if (acpLookup?.state === 'unreadable') {
        throw new UserError(
          `cannot read Orca Chat binding (${acpLookup.reason}); run \`sideby orca status\``,
          { code: 'unreadable' },
        )
      }
      if (acpLookup?.state === 'bound-disabled') {
        throw disabledLaunchError(acpLookup.account, config.disabled)
      }
      if (acpLookup?.state === 'bound-missing') {
        const why = acpLookup.reason === 'recreated' ? 'was removed and recreated' : 'no longer exists'
        throw new UserError(
          `this Orca Chat is bound to ${acpLookup.accountRef}, which ${why}; run \`sideby orca status\` before reopening it`,
          { code: 'missing' },
        )
      }
      if (acpLookup?.state === 'bound' && route.account && route.account.ref !== acpLookup.account.ref) {
        throw new UserError(
          `Orca Chat ${acpChatId} is already bound to ${acpLookup.account.ref}, not ${route.account.ref}`,
          { code: 'conflict' },
        )
      }
      const resolvedAccount = route.account ?? (acpLookup?.state === 'bound' ? acpLookup.account : undefined)
      const keepShimRouting =
        structuredAcp &&
        !resolvedAccount &&
        env.SIDEBY_AGY_SHIM_ACTIVE !== '1' &&
        (await orcaShimActiveInPath(paths.home, env))
      const target = resolvedAccount ?? (keepShimRouting ? undefined : main)
      if (target && isAccountDisabled(target, config.disabled))
        throw disabledLaunchError(target, config.disabled)
      if (!target && isFamilyDisabled(family.id, config.disabled))
        throw disabledLaunchError({ family: family.id, ref: family.id }, config.disabled)
      if (keepShimRouting && list.length > 0 && list.every((a) => isAccountDisabled(a, config.disabled)))
        throw disabledLaunchError(main ?? list[0]!, config.disabled)
      const id = route.sessionId ? { sessionId: route.sessionId } : {}
      // In the Main Account with Auto Handoff on, start it as `sideby run` would (ADR-0059).
      const asRun = resolvedAccount?.isMain && handoffSettings(config).auto
      if (route.neverSaved && resolvedAccount && family.withoutResume) {
        const args = family.withoutResume(userArgs)
        if (asRun)
          return {
            launch: { ...host, args },
            ...id,
            account: resolvedAccount,
            newSession: true,
            run: { args },
          }
        const mainHost =
          family.id === 'agy' && resolvedAccount.isMain
            ? (() => {
                const { [agyForceFileTokenVar!]: _inherited, ...mainEnv } = host.env
                return { ...host, args, env: { ...mainEnv, SIDEBY_AGY_SHIM_ACTIVE: '1' } }
              })()
            : { ...host, args }
        const launch = resolvedAccount.isMain
          ? await guarded(mainHost, resolvedAccount)
          : await rt.prepareLaunch(resolvedAccount.ref, args, 'run', ro)
        return { launch, ...id, account: resolvedAccount, newSession: true }
      }
      if (asRun && !route.neverSaved)
        return { launch: host, ...id, account: resolvedAccount!, run: { args: [...userArgs] } }
      if (!resolvedAccount || resolvedAccount.isMain || route.neverSaved) {
        if (family.id === 'agy') {
          const { [agyForceFileTokenVar!]: _inherited, ...mainEnv } = host.env
          const agyEnv = keepShimRouting ? mainEnv : { ...mainEnv, SIDEBY_AGY_SHIM_ACTIVE: '1' }
          return {
            launch: await guarded({ ...host, env: agyEnv }, target),
            ...id,
          }
        }
        return { launch: await guarded(host, target), ...id }
      }
      return {
        launch: await rt.prepareLaunch(resolvedAccount.ref, userArgs, 'run', ro),
        ...id,
        account: resolvedAccount,
      }
    },
    async resumeTarget(familyId, userArgs) {
      const family = familyOf(familyId)
      if (!family.resumedSession || !family.sessionWrittenAt) return null
      const route = await findResumeRoute(family, await accounts(), userArgs)
      if (!route.sessionId || !route.account) return null
      if (!route.neverSaved)
        return { sessionId: route.sessionId, account: route.account, args: [...userArgs] }
      if (!family.withoutResume) return null
      return {
        sessionId: route.sessionId,
        account: route.account,
        args: family.withoutResume(userArgs),
        newSession: true,
      }
    },
    namedModel(familyId, args) {
      if (rt.quotaGroup(familyId)) return undefined
      return families.get(familyId)?.modelChoice?.fromArgs(args).choice.model
    },
    quotaGroup(familyId) {
      const f = families.get(familyId)
      if (!f) return undefined
      if (f.id === 'agy' && config.agy?.pickGroup?.trim()) return config.agy.pickGroup.trim()
      return f.defaultQuotaGroup
    },
    async orcaChatAccount(familyId, userArgs) {
      const id = orcaChatSessionId(env, familyId, [...familyArgsOf(config, familyId), ...userArgs])
      if (!id) return null
      const all = await accounts()
      const lookup = await lookupOrcaChatBinding(paths.stateDir, id, familyId, {
        accounts: all,
        disabled: config.disabled,
        checkGen: true,
      })
      if (lookup.state === 'unreadable') {
        throw new UserError(`cannot read Orca Chat binding (${lookup.reason}); run \`sideby orca status\``, {
          code: 'unreadable',
        })
      }
      if (lookup.state === 'bound-disabled') {
        throw disabledLaunchError(lookup.account, config.disabled)
      }
      if (lookup.state === 'bound-missing') {
        if (lookup.reason === 'recreated') {
          throw new UserError(
            `this Orca Chat is bound to ${lookup.accountRef}, which was removed and recreated; run \`sideby orca status\` before reopening it`,
            { code: 'missing' },
          )
        }
        return null
      }
      return lookup.state === 'bound' ? { orcaSessionId: id, account: lookup.account } : null
    },
    async recordOrcaChatAccount(account, userArgs, recOpts = {}) {
      const id = orcaChatSessionId(env, account.family, userArgs)
      if (!id) return
      const res = await ensureOrcaChatBinding({
        stateDir: paths.stateDir,
        orcaSessionId: id,
        account,
        accounts: await accounts(),
        disabled: config.disabled,
        now: now(),
        origin: 'shim',
        replaceIfRemoved: recOpts.replaceIfRemoved,
      })
      if (!res.ok) throw new UserError(res.reason, { code: res.code })
    },
    async quota(account, o = {}) {
      const peers = await peersOf(account)
      if (!peers.length) return ownQuota(account, o.fetch)
      return (await quotasOf([account, ...peers], o.fetch)).get(account.ref)!
    },
    async refreshQuota(only) {
      const list = (only ?? (await accounts())).filter(
        (a) =>
          a.kind === 'subscription' &&
          families.get(a.family)?.fetchQuota &&
          !isAccountDisabled(a, config.disabled),
      )
      // A Same Login among them is asked once (spec §3.26); an Account named alone is asked itself.
      const groups = await groupsOf(list)
      const askers = await askersOf(list, groups)
      await Promise.all(
        list
          .filter((a) => (askers.get(a.ref) ?? a.ref) === a.ref)
          .map((a) => ownQuota(a, 'force', askHint(a, groups.get(a.ref)))),
      )
    },
    quotaAsker: (account) => askerOf(account),
    limitResetKind(account) {
      const r = account.kind === 'api' ? undefined : families.get(account.family)?.limitReset
      if (r?.use) return { kind: 'use' }
      return r?.vendorPage ? { kind: 'page', url: r.vendorPage } : null
    },
    async limitResetPlan(account) {
      const f = limitResetFamily(account)
      const { peers, group, refs } = await loginGroup(account)
      const asker = await askerOf(account)
      await pruneLimitResetRecords(paths.stateDir, now()).catch(() => {})
      // A file that is there but cannot be read may be an unresolved spend: the plan still shows, and says so.
      const scan = await scanLimitResetRecords(paths.stateDir)
      const refused = await limitResetRefused(account)
      const off = quotaCheckOff(f.id, config, env)
      const login = await loginOf(asker)
      const signedOut = login === 'logged-out' || Boolean(await loginProblemFor(asker, login))
      // The login is read before and after the numbers: a plan is for one login, and the record keeps its digest.
      const keyBefore = await loginKeyNow(asker)
      // The count and the Quota, read from the Host now: a plan is never made of old numbers.
      const fresh = !off && !signedOut && !refused ? await askQuotaNow(asker) : false
      const quota = (await quotasOf(group, 'never')).get(account.ref)!
      const stock = quota.status === 'ok' ? quota.limitResets : undefined
      const why = quota.status === 'ok' ? quota.fetchError : (quota.detail ?? quota.reason)
      const key = await loginKeyNow(asker)
      // An attempt of this login with no final answer, also one made before this Account signed in as the login: no
      // new operation, and so no new key, is made beside it.
      const open = unresolvedFor(scan.records, refs, key)
      const blocked = refused
        ? refused.why
        : signedOut
          ? `${asker.ref} is signed out; run \`sideby login ${asker.ref}\` first`
          : scan.unreadable.length
            ? unreadableRecordsMessage(paths.stateDir, scan.unreadable)
            : open && !loginUnchanged(open, key)
              ? otherLogin(open, account, asker, key !== undefined, refs)
              : open
                ? undefined
                : !key
                  ? f.identity
                    ? `sideby cannot read which login ${asker.ref} is signed in as, so it cannot make sure a limit reset goes to the login you confirm it for; sign in again with \`sideby login ${asker.ref}\`, then try again`
                    : `${f.title} does not tell sideby which login an account is signed in as, so sideby cannot make sure a limit reset goes to the login you confirm it for; use it in ${f.title} itself`
                  : key !== keyBefore
                    ? `${asker.ref} signed in as another login while this plan was read; run \`sideby quota reset ${account.ref}\` again`
                    : off
                      ? `${off}, so sideby cannot read how many limit resets ${account.ref} holds`
                      : !fresh
                        ? `sideby could not read ${account.ref}'s quota just now${why ? ` (${why})` : ''}, and it does not use a limit reset on old numbers; try again in a moment`
                        : !stock
                          ? `${f.title} did not say whether ${account.ref} holds a limit reset; update ${f.title}, then try again`
                          : stock.available < 1
                            ? `${account.ref} holds no limit reset`
                            : undefined
      let operationId = open?.operationId
      if (!blocked && !operationId && key) {
        const record = newLimitResetRecord(refs, now(), key)
        await writeLimitResetRecord(paths.stateDir, record)
        operationId = record.operationId
      }
      const all = peers.length
        ? ` and every account of the same login (${peers.map((a) => a.ref).join(', ')})`
        : ''
      return {
        account: account.ref,
        via: asker.ref,
        sameLogin: peers.map((a) => a.ref),
        ...(!blocked && operationId ? { operationId } : {}),
        ...(open ? { unresolved: true as const } : {}),
        quota,
        ...(stock ? { limitResets: stock } : {}),
        ...(stock && stock.available > 0 ? { expectedAfter: stock.available - 1 } : {}),
        canUse: !blocked,
        ...(blocked ? { blocked } : {}),
        message: open
          ? `An earlier attempt to use a limit reset for ${account.ref} got no final answer. Confirming asks ${f.title} again with the same request: it uses nothing more if that attempt already went through, and it cannot be undone if it did not.`
          : `Using a limit reset restores quota for ${account.ref}${all} before its windows reset by themselves. It cannot be undone, and ${f.title} does not say beforehand which windows it restores.`,
      }
    },
    async limitResetUse(account, operationId) {
      const f = limitResetFamily(account)
      const refused = await limitResetRefused(account)
      if (refused) throw new LimitResetError(`${refused.why}. Nothing was sent.`, { code: refused.code })
      // Before anything is made or changed under the folder: every operation file in it must be readable.
      const before = await readableRecords()
      const { peers, group, refs } = await loginGroup(account)
      const again = `sideby quota reset ${account.ref}`
      /**
       * Refuses unless the login that would send `rec` now is the one it was made for (ADR-0072). Equal Account refs
       * do not show that: an Account can sign in as another login and keep its name. A confirmed plan is out of date
       * then; an unresolved operation stays unresolved, for its own login to ask again.
       */
      const sameLoginOrThrow = async (rec: LimitResetRecord, asker: Account) => {
        const key = await loginKeyNow(asker)
        if (loginUnchanged(rec, key)) return
        if (rec.state === 'pending')
          throw new LimitResetError(otherLogin(rec, account, asker, key !== undefined, refs), {
            code: 'login-changed',
            operationId: rec.operationId,
          })
        throw new LimitResetError(
          `${key === undefined ? `sideby cannot read which login ${asker.ref} is signed in as now` : `${asker.ref} is signed in as a different login than when this plan was shown`}, so nothing was sent; run \`${again}\` to see a new plan, and confirm that one`,
          { code: 'plan-outdated' },
        )
      }
      // When the plan is confirmed: the operation this confirmation would send, checked before waiting for the lock.
      const firstAsker = await askerOf(account)
      const first =
        unresolvedFor(before, refs, await loginKeyNow(firstAsker)) ??
        before.find((r) => r.operationId === operationId && r.state === 'planned' && sameAccounts(r, refs))
      if (first) await sameLoginOrThrow(first, firstAsker)
      // An unresolved operation is also locked for the Accounts it names, so everyone who may resume it takes turns.
      const release = await takeLimitResetLock(
        paths.stateDir,
        [...refs, ...(first?.state === 'pending' ? first.accounts : [])],
        FETCH_TIMEOUT_MS + 15_000,
      )
      if (!release)
        throw new LimitResetError(
          `another sideby is using a limit reset for this login right now, so nothing was sent; wait a moment, then run \`sideby quota reset ${account.ref}\` again`,
          { code: 'busy' },
        )
      const save = (r: LimitResetRecord) => writeLimitResetRecord(paths.stateDir, r)
      // Notes on a spent operation that the Quota read after it is kept. False when the record cannot be written:
      // the spend stands either way, and only Auto Handoff's early return to the Account (ADR-0060) waits.
      const noteQuotaRead = (r: LimitResetRecord): Promise<boolean> =>
        save({ ...r, quotaReadAt: now().toISOString() }).then(
          () => true,
          () => false,
        )
      const shown = async () => (await quotasOf(group, 'never')).get(account.ref)!
      const base = { account: account.ref, sameLogin: peers.map((a) => a.ref) }
      const oldNumbers =
        ' The quota could not be read yet, so the numbers on show are still the old ones; they update with the next check.'
      try {
        const records = await readableRecords()
        const asker = await askerOf(account)
        // The unresolved operation of this login goes first, with its own key, whichever Accounts it names: an Account
        // that left the login or joined it since never ends it, because its request may already have used one.
        let rec = unresolvedFor(records, refs, await loginKeyNow(asker))
        const resumed = Boolean(rec)
        if (rec) await sameLoginOrThrow(rec, asker)
        if (!rec) {
          const given = await readLimitResetRecord(paths.stateDir, operationId)
          if (!given?.accounts.includes(account.ref))
            throw new LimitResetError(
              `there is no plan ${operationId} for ${account.ref} (a plan is kept for a day); run \`${again}\` for a new one. Nothing was sent`,
              { code: 'unknown-operation' },
            )
          if (isOutcome(given.state)) {
            // Already answered: say it again, and send no second request. After a spend the numbers are shown as
            // current only when the read kept for the Account asked now began after it: the read that followed may
            // have failed, or been kept for an Account that has left this login since, and what is kept here is then
            // from before. `quotaReadAt` does not prove it, so it is looked at each time; a missing read is made now
            // (a read, never a spend), and noted once it is kept.
            let current = !spent(given.state)
            if (!current) {
              const finished = Date.parse(given.finishedAt ?? '')
              current = await quotaSince(asker, Number.isFinite(finished) ? finished : Date.now())
              if (current && !given.quotaReadAt) await noteQuotaRead(given)
            }
            return {
              ...base,
              via: asker.ref,
              operationId: given.operationId,
              outcome: given.state,
              replayed: true,
              ...(current ? { quota: await shown() } : { quotaPending: true as const }),
              message: `${outcomeMessage(given.state, account.ref)}${current ? '' : oldNumbers}`,
            }
          }
          if (given.state !== 'planned')
            throw new LimitResetError(
              `operation ${given.operationId} ended without an answer from ${f.title}${given.state === 'not-sent' ? ' (nothing was sent, so nothing was spent)' : ''}; run \`${again}\` for a new plan`,
              { code: 'operation-ended', operationId: given.operationId },
            )
          if (!sameAccounts(given, refs))
            throw new LimitResetError(
              `the accounts signed in as this login changed since this plan was shown, so nothing was sent; run \`${again}\` to see the plan as it is now`,
              { code: 'plan-outdated' },
            )
          // Its numbers are a day old, and pruning may remove it: it is refused here, under the lock pruning takes.
          if (planExpired(given, now()))
            throw new LimitResetError(
              `this plan was shown more than a day ago, so its numbers are out of date and nothing was sent; run \`${again}\` to see them now`,
              { code: 'plan-outdated' },
            )
          const later = records.find(
            (r) =>
              spent(r.state) &&
              r.accounts.some((a) => refs.includes(a)) &&
              Date.parse(r.finishedAt ?? '') >= Date.parse(given.createdAt),
          )
          if (later)
            throw new LimitResetError(
              `a limit reset was already used for this login after this plan was shown (operation ${later.operationId}), so its numbers are out of date and nothing was sent; run \`${again}\` to see them now`,
              { code: 'plan-outdated', operationId: later.operationId },
            )
          rec = given
        }
        // Under the lock, right before the request: the login is read once more, for a plan and for a retry alike.
        await sameLoginOrThrow(rec, asker)
        // The key is on disk before the request leaves, so a retry from any process sends the same one. While it is
        // unresolved the record names every Account it was made for or resumed from, so each of them finds it.
        rec = {
          ...rec,
          accounts: [...new Set([...rec.accounts, ...refs])].sort(),
          state: 'pending',
          attempts: [...rec.attempts, now().toISOString()],
        }
        const file = limitResetFile(paths.stateDir, rec.operationId)
        const retryWith = `\`${again} --yes --operation ${rec.operationId}\` (or "Check again" in the Panel)`
        const retry = `Check again with ${retryWith}: it repeats the same request, which cannot use a second one`
        try {
          await save(rec)
        } catch (err) {
          // Not on disk, not sent. A plan stays a plan; an earlier attempt stays as unanswered as it was.
          const why = `sideby could not write ${file} (${(err as Error)?.message || String(err)}), and it sends nothing before the request is on disk`
          throw resumed
            ? new LimitResetError(
                `${why}. Nothing was sent now, and sideby still cannot tell whether the earlier attempt used a limit reset for ${account.ref}. Once that file can be written: ${retry}`,
                { code: 'outcome-unknown', operationId: rec.operationId },
              )
            : new LimitResetError(
                `${why}. Nothing was sent, so nothing was spent. Once that file can be written, run \`${again}\` again`,
                { code: 'not-sent', operationId: rec.operationId },
              )
        }
        let outcome: LimitResetOutcome
        try {
          outcome = await sendLimitReset(f, asker, rec.idempotencyKey)
          if (!isOutcome(outcome)) throw new Error(`${f.title} gave an answer sideby does not know`)
        } catch (err) {
          const why = (err as Error)?.message || String(err)
          // Only a first attempt that never left this computer is known to have spent nothing.
          if ((err as { sent?: unknown } | null)?.sent === false && rec.attempts.length === 1) {
            // Left as `pending` when this cannot be saved: a later confirmation then sends the same key, which is safe.
            await save({ ...rec, state: 'not-sent', finishedAt: now().toISOString() }).catch(() => {})
            throw new LimitResetError(`${why}. Nothing was sent, so nothing was spent`, {
              code: 'not-sent',
              operationId: rec.operationId,
            })
          }
          throw new LimitResetError(
            `${why}, so sideby cannot tell whether a limit reset was used for ${account.ref}. ${retry}`,
            { code: 'outcome-unknown', operationId: rec.operationId },
          )
        }
        // The Host answered: the outcome is for the Accounts of this login as they are now.
        rec = { ...rec, accounts: refs, state: outcome, finishedAt: now().toISOString() }
        try {
          await save(rec)
        } catch (err) {
          // The answer is known but not on disk, where the operation still reads as unanswered. Say what the Host
          // answered, and that only its own key may ask again: the retry cannot use a second one.
          if (spent(outcome)) await askQuotaNow(asker, Date.now())
          throw new LimitResetError(
            `${outcomeMessage(outcome, account.ref)} That is what ${f.title} answered, but sideby could not write ${file} to record it (${(err as Error)?.message || String(err)}), so it still lists this operation as unanswered. Once that file can be written, check again with ${retryWith}: it repeats the same request, ${spent(outcome) ? 'which cannot use a second one' : 'so it uses at most the one limit reset you confirmed'}`,
            { code: 'outcome-not-saved', operationId: rec.operationId },
          )
        }
        // The answer holds no Quota: ask at once, outside `everyMinutes`, and show what the Host says. The count and
        // the bars are never changed by sideby itself.
        const read = await askQuotaNow(asker, Date.now())
        // A note that cannot be saved does not undo the spend: it is reported as it went.
        const noted = !read || !spent(outcome) || (await noteQuotaRead(rec))
        return {
          ...base,
          via: asker.ref,
          operationId: rec.operationId,
          outcome,
          ...(resumed ? { resumed: true as const } : {}),
          ...(read ? { quota: await shown() } : spent(outcome) ? { quotaPending: true as const } : {}),
          message: `${outcomeMessage(outcome, account.ref)}${spent(outcome) && !read ? oldNumbers : ''}${noted ? '' : ` sideby could not note in ${file} that the quota was read afterwards, so Auto Handoff comes back to this account at its window's own reset time, not before.`}`,
        }
      } finally {
        await release()
      }
    },
    quotaChecks() {
      const ci = quotaCheckOff('', {}, env)
      return [...families.values()]
        .filter((f) => f.fetchQuota)
        .map((f) => ({
          family: f.id,
          title: f.title,
          summary: f.fetchQuota!.summary,
          everyMinutes: f.fetchQuota!.everyMinutes,
          ...(f.fetchQuota!.jitterMinutes ? { jitterMinutes: f.fetchQuota!.jitterMinutes } : {}),
          ...(f.fetchQuota!.onlyWhenActive ? { onlyWhenActive: true } : {}),
          on: config.quota?.check?.[f.id] !== false,
          ...(ci ? { blocked: ci } : {}),
        }))
    },
    async setQuotaCheck(family, on) {
      if (!families.get(family)?.fetchQuota)
        throw new UserError(`${family} does not ask for quota, so there is nothing to turn on or off`)
      const r = await editConfigQuotaCheck(paths.configFile, family, on)
      config.quota = r.after
      return { changed: r.changed }
    },
    progressView: () => progressView(config),
    async setProgress(every) {
      const r = await setProgress(paths.configFile, every)
      if (r.config === undefined) delete config.progress
      else config.progress = r.config
      return {
        changed: r.changed,
        ...(r.before === undefined ? {} : { before: r.before }),
        ...(r.after === undefined ? {} : { after: r.after }),
      }
    },
    displayOrder: () => config.display ?? {},
    async setDisplayOrder(display) {
      const r = await editConfigDisplay(paths.configFile, display)
      config.display = r.after
      return r.after ?? {}
    },
    disabled: () => config.disabled ?? {},
    async setDisabled(disabled) {
      const r = await editConfigDisabled(paths.configFile, disabled)
      config.disabled = r.after
      return r.after ?? {}
    },
    async sameLogin(account) {
      return (await peersOf(account)).map((a) => a.ref)
    },
    loginProblem: (account) => loginProblemFor(account),
    async loginLost(account, at) {
      if (account.kind === 'api') return
      writeLoginLost(paths.stateDir, account.family, account.name, at ?? now())
    },
    async remindLogin(account) {
      // WHY: read again: a session can run for days after the setting changed.
      const fresh = (await loadConfig(paths.configFile).catch(() => null)) ?? config
      if (fresh.login?.remind === false || isAccountDisabled(account, fresh.disabled)) return
      const e = await loginEvidenceFor(account)
      if (!loginGone(e?.problem)) return
      const [{ remindLogin }, { menubarLang }] = await Promise.all([
        import('./core/login-reminder.ts'),
        import('./menubar/unattended-fast.ts'),
      ])
      await remindLogin({
        env,
        stateDir: paths.stateDir,
        ref: account.ref,
        lang: menubarLang(config.panel?.language, env.LANG),
        ...(e?.workedAt ? { workedAt: e.workedAt } : {}),
      })
    },
    async afterLogin(account) {
      const f = familyOf(account.family)
      const ctx = readContext()
      await writeLoginMark(loginMarkFile(ctx.stateDir, account.family, account.name), ctx.now).catch(() => {})
      const checked =
        account.kind !== 'api' &&
        !isAccountDisabled(account, config.disabled) &&
        Boolean(f.fetchQuota) &&
        quotaCheckOff(f.id, config, env) === null
      if (checked) await ownQuota(account, 'force').catch(() => undefined)
      const loginProblem = await loginProblemFor(account)
      return { ...(loginProblem ? { loginProblem } : {}), checked }
    },
    async usage(account) {
      const f = familyOf(account.family)
      if (!f.readUsage) return { status: 'unavailable', reason: 'no-source' }
      const usageMemo = `${f.id}-usage`
      const hasUsageMemo = persistedMemos.has(usageMemo)
      // WHY: load and flush only this family's usage shard instead of every persisted memo.
      if (hasUsageMemo) await memos.ready([usageMemo])
      try {
        return await f.readUsage(account, readContext())
      } catch (err) {
        return { status: 'unavailable', reason: 'unrecognized', detail: (err as Error).message }
      } finally {
        if (hasUsageMemo) memos.saveSoon([usageMemo])
      }
    },
    async tuneGroups(only) {
      const tunable = new Set((await rt.familyInfo()).filter((f) => f.tuning).map((f) => f.id))
      const all = (await accounts()).filter((a) => tunable.has(a.family))
      const files = new Map<string, Account[]>()
      const claudeAccounts = all.filter((a) => a.family === 'claude')
      const claudeFiles = await Promise.all(claudeAccounts.map((a) => settingsFileOf(a)))
      for (let i = 0; i < claudeAccounts.length; i++) {
        const file = claudeFiles[i]!
        const a = claudeAccounts[i]!
        files.set(file, [...(files.get(file) ?? []), a])
      }
      const wanted = only
        ? [...files.entries()].filter(([, m]) => m.some((a) => a.ref === only.ref))
        : [...files.entries()]
      const refs = only ? new Set([only.ref, ...wanted.flatMap(([, m]) => m.map((a) => a.ref))]) : null
      const targets = all.filter((a) => !refs || refs.has(a.ref))
      const entries = new Map<string, TuneEntry>()
      const entryOf = async (a: Account): Promise<TuneEntry> => {
        const have = entries.get(a.ref)
        if (have) return have
        const made = { ref: a.ref, family: a.family, tuning: await rt.tuning(a) }
        entries.set(a.ref, made)
        return made
      }
      // WHY: pre-warm per-account tuning reads with bounded concurrency instead of awaiting every account serially.
      await mapLimit(targets, 4, entryOf)
      const groups: TuneGroup[] = await Promise.all(
        wanted.map(async ([file, members]) => {
          const list = await Promise.all(members.map((m) => entryOf(m)))
          const pick = groupSuggestion(list)
          const target = members.find((m) => m.ref === pick?.ref) ?? (members[0] as Account)
          const [{ current, overrides }, undo] = await Promise.all([
            readTuneSettings(members[0] as Account),
            tuneUndoInfo(target, readContext()),
          ])
          return {
            file,
            members: members.map((m) => m.ref),
            target: target.ref,
            current,
            outOfRange: current !== null && (current < MIN_COMPACT_WINDOW || current > MAX_COMPACT_WINDOW),
            overrides,
            pick,
            undo: undo ? { value: undo.applied, previous: undo.previous } : null,
          }
        }),
      )
      const shown: TuneEntry[] = []
      // Asking about one Account also lists the others that share its file: the suggestion is for the whole group.
      for (const a of targets) shown.push(await entryOf(a))
      return { accounts: shown, groups }
    },
    async tuneApplyPlan(account, value) {
      onlyClaude(account)
      return planTuneApply(account, value, await accounts())
    },
    async tuneApply(account, value) {
      onlyClaude(account)
      return applyTune(account, value, await accounts(), readContext())
    },
    async tuneUndo(account) {
      onlyClaude(account)
      return undoTune(account, readContext())
    },
    async remoteControl() {
      return remoteControlGroups(await accounts(), readContext())
    },
    async remoteControlOff() {
      return turnRemoteControlOff(await accounts(), readContext())
    },
    async remoteControlOn() {
      return turnRemoteControlOn(await accounts(), readContext())
    },
    async remoteControlUndo() {
      return undoRemoteControlOff(await accounts(), readContext())
    },
    async advisor() {
      return advisorStatus(await accounts(), readContext(), advisorConfig())
    },
    async advisorSet(to, opts = {}) {
      const account = opts.account ? checkAdvisorAccount(await rt.resolve(opts.account)).ref : undefined
      const r = await setAdvisor(await accounts(), readContext(), to, {
        configFile: paths.configFile,
        ...advisorConfig(),
        ...(account ? { account } : {}),
        ...(opts.seen ? { seen: opts.seen } : {}),
      })
      await reloadAdvisorConfig()
      return r
    },
    async advisorUndo() {
      const r = await undoAdvisor(await accounts(), readContext(), {
        configFile: paths.configFile,
        ...advisorConfig(),
      })
      await reloadAdvisorConfig()
      return r
    },
    async trustStatus(dir) {
      const fresh = await loadConfig(paths.configFile).catch(() => null)
      if (fresh) config.claude = fresh.claude
      return trustStatus(trustCtx(await accounts()), config.claude?.carryTrust === true, dir)
    },
    async trustSet(on, o) {
      const r = await editConfigClaude(
        paths.configFile,
        (c) => {
          if (on) return { ...c, carryTrust: true }
          const { carryTrust: _drop, ...rest } = c
          return Object.keys(rest).length ? rest : undefined
        },
        { dryRun: !o.apply },
      )
      if (o.apply && r.changed) config.claude = r.after
      return {
        changed: r.changed,
        applied: o.apply && r.changed,
        before: r.before?.carryTrust === true,
        after: r.after?.carryTrust === true,
        file: paths.configFile,
      }
    },
    trustUndo: (o) => undoCarries(paths.stateDir, { apply: o.apply, ...(o.only ? { only: o.only } : {}) }),
    async memoryStatus(dir) {
      const fresh = await loadConfig(paths.configFile).catch(() => null)
      if (fresh) config.claude = fresh.claude
      // `accounts` walks the Host folders: asked only while the setting is on.
      return memoryStatus(
        { mainDir: claudeMainDir(), stateDir: paths.stateDir, accounts },
        config.claude?.shareMemory === true,
        dir,
      )
    },
    async memorySet(on, o) {
      const r = await editConfigClaude(
        paths.configFile,
        (c) => {
          if (on) return { ...c, shareMemory: true }
          const { shareMemory: _drop, ...rest } = c
          return Object.keys(rest).length ? rest : undefined
        },
        { dryRun: !o.apply },
      )
      if (o.apply && r.changed) config.claude = r.after
      return {
        changed: r.changed,
        applied: o.apply && r.changed,
        before: r.before?.shareMemory === true,
        after: r.after?.shareMemory === true,
        file: paths.configFile,
      }
    },
    async memoryOverview() {
      const fresh = await loadConfig(paths.configFile).catch(() => null)
      if (fresh) config.claude = fresh.claude
      return { on: config.claude?.shareMemory === true, folded: await readFolds(paths.stateDir) }
    },
    async skillScopes(dir) {
      const { scopes, repos, manual } = await skillConfig()
      const fileHosts = SKILL_DELIVERIES.filter((d): d is RepoFileDelivery => d.via === 'repo-file')
      const [repoSkills, repoFiles] = await Promise.all([
        repoLayers(repos, paths.home),
        Promise.all(
          repos.map(async (e) => {
            const root = await scopePath(e.root, paths.home)
            return Promise.all(
              fileHosts.map((d) =>
                root ? repoFilesPlan(d, scopes, repos, root, paths.home).catch(() => null) : null,
              ),
            )
          }),
        ),
      ])
      if (dir === undefined) return { scopes, repoSkills, repoFiles, manualSkills: manual }
      const claude = families.get('claude')
      const folders = claude ? await manualFolders(manual, mainDirOf(claude, paths.home), dir) : []
      const skills = await sessionSkills(scopes, repos, dir, paths.home, folders)
      const hosts = SKILL_DELIVERIES.map(
        (d): SkillHost => ({
          family: d.family,
          via: d.via,
          between: [...d.between],
          modes: hostModes(skills, d),
        }),
      )
      return { scopes, repoSkills, repoFiles, manualSkills: manual, dir: { path: dir, skills, hosts } }
    },
    async skillList(o) {
      const named = o.account === undefined ? undefined : await rt.resolve(o.account)
      const only = named?.family ?? (o.family === undefined ? undefined : familyOf(o.family).id)
      if (named && o.family !== undefined && familyOf(o.family).id !== named.family)
        throw new UserError(
          `${named.ref} is not a ${familyOf(o.family).title} account; leave out --family, or name one of its accounts.`,
          { code: 'wrong-family' },
        )
      const [all, { scopes, repos, workflow, manual }] = await Promise.all([accounts(), skillConfig()])
      const used = [...families.values()].filter((f) => f.id === only || all.some((a) => a.family === f.id))
      const shown = used.length ? used : [...families.values()]
      const hosts = shown.map((f) => {
        const a = named?.family === f.id ? named : all.find((x) => x.family === f.id && x.isMain)
        return {
          id: f.id,
          title: f.title,
          account: a?.ref ?? `${f.id}:main`,
          accountDir: a?.dir ?? mainDirOf(f, paths.home),
        }
      })
      const claude = hosts.find((x) => x.id === 'claude')
      const folders = claude ? await manualFolders(manual, claude.accountDir, o.dir, o.noLinks) : []
      return listSkills({
        home: paths.home,
        configDir: paths.configDir,
        dir: o.dir,
        hosts,
        ...(only ? { only } : {}),
        ...(o.all ? { all: true } : {}),
        ...(o.noLinks ? { noLinks: true } : {}),
        ...(workflow ? { workflow } : {}),
        manual,
        session: await sessionSkills(scopes, repos, o.dir, paths.home, folders),
      })
    },
    async skillWorkflow(o) {
      const [{ workflow: current, workflows = [] }, { workflow: chosen }] = await Promise.all([
        rt.skillList({ dir: o.dir }),
        skillConfig(),
      ])
      const now = { workflows, ...(current ? { current } : {}), ...(chosen ? { chosen } : {}) }
      if (o.id === undefined) return { ...now, changed: false, applied: false }
      const to = o.id === 'auto' ? undefined : o.id
      if (to && !o.restore && !workflows.some((w) => w.id === to))
        throw new UserError(
          `There is no workflow "${to}" here. ${
            workflows.length
              ? `Choose one of: ${workflows.map((w) => w.id).join(', ')}, or auto.`
              : 'Add skills first, or write one (`sideby skills --help` shows how).'
          }`,
          { code: 'not-found' },
        )
      const changed = to !== chosen
      if (!changed || !o.apply) return { ...now, to: o.id, changed, applied: false }
      // WHY: another client may have chosen since; an undo goes back to what this write replaced.
      const { before, changed: wrote } = await editSkillWorkflow(paths.configFile, to)
      config.skillWorkflow = to
      const after = (await rt.skillList({ dir: o.dir })).workflow
      return {
        workflows,
        ...(after ? { current: after } : {}),
        ...(to ? { chosen: to } : {}),
        to: o.id,
        ...(wrote ? { previous: before ?? 'auto' } : {}),
        changed: wrote,
        applied: wrote,
      }
    },
    async skillManual(o) {
      return manualSkills(
        {
          list: () => rt.skillList({ dir: o.dir, all: true, ...(o.account ? { account: o.account } : {}) }),
          chosen: async () => (await skillConfig()).manual,
          save: (edit) => editManualSkills(paths.configFile, edit),
        },
        o,
      )
    },
    async skillSend({ caller, known, orca, ...o }) {
      const { sendSkill } = await import('./core/skill-send.ts')
      const deps = await skillSendDeps(orca)
      return sendSkill({ ...deps, ...(known ? { known } : {}), ...(caller ? { caller } : {}) }, o)
    },
    async skillAdd(o) {
      const { holdSkill } = await import('./core/skill-send.ts')
      return holdSkill(await skillSendDeps(), o)
    },
    async skillFiles(dir, o) {
      const { scopes, repos } = await skillConfig()
      const off = o.off === true
      const plans: RepoFilesPlan[] = []
      let changed = false
      const written: string[] = []
      const removed: string[] = []
      const failed: RepoFileFailure[] = []
      for (const d of SKILL_DELIVERIES) {
        if (d.via !== 'repo-file') continue
        const plan = await repoFilesPlan(d, scopes, repos, dir, paths.home, off)
        if (!plan) continue
        if (o.apply && (off || plan.root)) {
          const r = await applyRepoFiles(d, plan, off)
          changed ||= r.changed
          written.push(...r.written)
          removed.push(...r.removed)
          failed.push(...r.failed)
          plans.push((await repoFilesPlan(d, scopes, repos, dir, paths.home, off)) ?? plan)
        } else plans.push(plan)
      }
      return { plans, changed, written, removed, failed }
    },
    async advisorUnlock(on) {
      const r = await setAdvisorUnlock(paths.configFile, on)
      await reloadAdvisorConfig()
      return r
    },
    async tuneUndoInfo(account) {
      return account.family === 'claude' ? tuneUndoInfo(account, readContext()) : null
    },
    async tuning(account) {
      const f = familyOf(account.family)
      if (!f.readTuning) return { status: 'unavailable', reason: 'no-source' }
      const tuningMemo = `${f.id}-tuning`
      const hasTuningMemo = persistedMemos.has(tuningMemo)
      // WHY: load and flush only this family's tuning shard instead of unrelated usage shards.
      if (hasTuningMemo) await memos.ready([tuningMemo])
      try {
        return await f.readTuning(account, readContext())
      } catch (err) {
        return { status: 'unavailable', reason: 'unrecognized', detail: (err as Error).message }
      } finally {
        if (hasTuningMemo) memos.saveSoon([tuningMemo])
      }
    },
    async handoff(familyId, o = {}) {
      const f = familyOf(familyId)
      // WHY: discover only the requested family unless `--among` needs all accounts for cross-family error messages.
      const allAccounts = o.among ? await accounts() : undefined
      const allFamily = allAccounts
        ? allAccounts.filter((a) => a.family === f.id)
        : await discoverAccounts(f, paths.home, ignore)
      const list = allFamily.filter((a) => !isAccountDisabled(a, config.disabled))
      if (f.noHandoff)
        throw new UserError(
          `${f.title} quota is per model group rather than per account, so sideby cannot rank its accounts; pick one yourself: ${
            list.map((a) => `sideby run ${a.ref}`).join(', ') || `sideby new ${f.id} <name>`
          }`,
          { code: 'no-quota-source' },
        )
      if (!f.readQuota && !f.fetchQuota)
        throw new UserError(
          `${f.title} has no public quota source, so sideby cannot tell which account has room; pick one yourself: ${
            list.map((a) => `sideby run ${a.ref}`).join(', ') || `sideby new ${f.id} <name>`
          }`,
          { code: 'no-quota-source' },
        )
      if (
        (allFamily.length > 0 && list.length === 0) ||
        (isFamilyDisabled(f.id, config.disabled) && !o.includeApi && !list.some((a) => a.kind !== 'api'))
      )
        throw new UserError(`${f.title} is disabled; run \`sideby enable ${f.id}\` to use it again`, {
          code: 'disabled',
        })
      if (list.length === 0)
        throw new UserError(`no ${f.title} accounts yet; create one with \`sideby new ${f.id} <name>\``, {
          code: 'no-accounts',
        })
      const among = o.among ? amongRefs(o.among, list, allAccounts!, f) : undefined
      // Login state, Quota and Same Login (spec §3.21): no model or Host lookups are needed to rank.
      const pass = makePass()
      const groups = await groupsOf(list, pass)
      const quotas = await quotasOf(list, o.fetch, groups, pass)
      const named = rt.namedModel(f.id, o.args ?? [])
      const candidates = await Promise.all(
        list.map(async (a) => {
          const peers = groups.get(a.ref)
          const login = await cachedLogin(a, pass)
          const loginProblem = await loginProblemFor(a, login, pass)
          return {
            ref: a.ref,
            name: a.name,
            isMain: a.isMain,
            kind: a.kind,
            login,
            ...(loginProblem ? { loginProblem } : {}),
            quota: quotas.get(a.ref)!,
            ...(named ? { model: named } : {}),
            ...(peers ? { sameLogin: peers } : {}),
          }
        }),
      )
      // The current Account: the one sideby started this process from, when it belongs to this Family.
      const current = env.SIDEBY_ACCOUNT
      const from = current && list.some((a) => a.ref === current) ? current : undefined
      // The Takeover Limits follow the user's Handoff Threshold, so `sideby next` and Auto Handoff agree on "full".
      // A start the user asks for may still go past them (a Last Resort, spec §3.13); Auto Handoff never does.
      const limits = takeoverLimits(handoffSettings(config).threshold)
      const { picks: mode, recorded, live: counted, among: _among, args: _args, ...rest } = o
      const quotaGroup = rt.quotaGroup(f.id)
      const plan = (list: typeof candidates, picks?: readonly PickRecord[]) =>
        planHandoff(f.id, list, readContext().now, {
          ...rest,
          ...(among ? { among } : {}),
          limits,
          lastResort: true,
          ...(quotaGroup ? { quotaGroup } : {}),
          ...(from ? { from } : {}),
          ...(picks ? { picks } : {}),
        })
      if (!mode) return plan(candidates)
      return rt.pickLoad(
        typeof mode === 'function',
        (live, picks) => {
          const counted = candidates.map((c) => ({ ...c, liveSessions: live.get(c.ref) ?? 0 }))
          return { result: plan(counted, picks), candidates: counted }
        },
        (p) => (typeof mode === 'function' ? mode(p) : null),
        recorded,
        counted,
      )
    },
    async pickLoad(record, rank, started, recorded, counted) {
      const { withPickRecords } = await import('./core/pick-records.ts')
      let seen: { live: ReadonlyMap<string, number>; candidates: readonly HandoffCandidate[] } | undefined
      return withPickRecords(
        paths.stateDir,
        now,
        record,
        async (picks) => {
          // WHY: rankings that are only read together share one scan; a pick that is recorded counts afresh (ADR-0153).
          const live = await (record ? liveSessionCounts() : (counted ?? sharedLiveCounts()))
          const r = rank(live, picks)
          seen = { live, candidates: r.candidates }
          return r.result
        },
        (result, picks, at) => {
          const ref = started(result)
          if (!ref || !seen) return null
          // Its login's load at the pick, Pick Records included; records that arrived or expired are dropped.
          return {
            ref,
            liveAtPick: loginLoad(seen.candidates, picks, at, seen.live).get(ref) ?? seen.live.get(ref) ?? 0,
            keep: activePicks(picks, seen.candidates, at, seen.live),
          }
        },
        recorded,
      )
    },
    async cancelPick(rec) {
      const { dropPickRecord } = await import('./core/pick-records.ts')
      await dropPickRecord(paths.stateDir, rec).catch(() => {})
    },
    async orcaStatus() {
      const cacheNow = () => now().getTime()
      const [shim, orca, tv, nonMainBoundCount] = await Promise.all([
        checkOrcaShimStatus({
          home: paths.home,
          env,
          ...(opts.orcaShim?.probeLoginPath
            ? { probeLoginPath: opts.orcaShim.probeLoginPath }
            : { probeCache: { stateDir: paths.stateDir, now: cacheNow } }),
        }),
        // WHY: reuse the same short-TTL disk cache as orcaResolveChats so status/target checks do not spawn `orca account list` every call.
        inspectOrcaAntigravity(env, {
          ...orcaInspectDeps,
          ...(!opts.orcaShim?.runCommand ? { cache: { stateDir: paths.stateDir, now: cacheNow } } : {}),
        }),
        orcaTargetView(),
        countNonMainBindings(paths.stateDir),
      ])
      return {
        shim,
        orca,
        target: tv.target,
        options: tv.options,
        autoTag: Boolean(config.orca?.autoTag),
        fillChat: Boolean(config.orca?.fillChat),
        surface: orcaSurfaceOf(config),
        agyAccountCount: tv.agyAccounts.length,
        nonMainBoundCount,
      }
    },
    async orcaSetupPlan() {
      return planOrcaSetup({
        home: paths.home,
        env,
        ...(opts.orcaShim?.probeLoginPath ? { probeLoginPath: opts.orcaShim.probeLoginPath } : {}),
      })
    },
    async orcaSetupApply() {
      const applied = await applyOrcaSetup({ home: paths.home, env })
      await invalidateOrcaShimCaches(paths.stateDir).catch(() => {})
      const all = await accounts()
      const agyAll = all.filter((a) => a.family === 'agy')
      const legacy = await importLegacyOrcaBindings(paths.stateDir, agyAll, now(), {
        setupAt: now().toISOString(),
      })
      const orca = await inspectOrcaAntigravity(env, orcaInspectDeps)
      let snapshottedChats = 0
      const mainAcc = agyAll.find((a) => a.isMain)
      const [agentsMap, liveRes] = await Promise.all([
        orcaAgents(env, opts.orcaShim?.orcaAgents ? { run: opts.orcaShim.orcaAgents } : {}).catch(() => null),
        import('./core/live-sessions.ts')
          .then((m) => m.listLiveSessions(rt, { only: 'agy', deadlineMs: 2_500 }))
          .catch(() => null),
      ])
      const liveByOrca = new Map<string, Account>()
      for (const s of liveRes?.sessions ?? []) {
        if (!s.orcaSessionId) continue
        const acc = agyAll.find((a) => a.ref === s.account)
        if (acc) liveByOrca.set(s.orcaSessionId, acc)
      }
      const snapshotEntries: { id: string; account: Account; origin: 'live' | 'pre-existing' }[] = []
      for (const [id, acc] of liveByOrca) snapshotEntries.push({ id, account: acc, origin: 'live' })
      if (agentsMap && mainAcc && !orca.orcaManagedConflict) {
        for (const [id, entry] of agentsMap) {
          if (
            entry.kind === 'chat' &&
            (!entry.agent || entry.agent === 'antigravity') &&
            !liveByOrca.has(id)
          ) {
            snapshotEntries.push({ id, account: mainAcc, origin: 'pre-existing' })
          }
        }
      }
      if (snapshotEntries.length) {
        snapshottedChats = await snapshotPreExistingChats(paths.stateDir, snapshotEntries, now())
      }
      await writeOrcaSetupMeta(paths.stateDir, {
        setupAt: now().toISOString(),
        snapshotComplete: Boolean(agentsMap && !orca.orcaManagedConflict),
      })
      return {
        shimPath: applied.shimPath,
        profileFile: applied.profileFile,
        shell: applied.shell,
        shimWritten: applied.shimWritten,
        profileResult: applied.profileResult,
        importedLegacy: legacy.imported,
        snapshottedChats,
      }
    },
    async orcaTeardownPlan() {
      return planOrcaTeardown({
        home: paths.home,
        env,
        nonMainBoundCount: await countNonMainBindings(paths.stateDir),
        ...(opts.orcaShim?.probeLoginPath ? { probeLoginPath: opts.orcaShim.probeLoginPath } : {}),
      })
    },
    async orcaTeardownApply() {
      const nonMainBoundCount = await countNonMainBindings(paths.stateDir)
      const applied = await applyOrcaTeardown({ home: paths.home, env })
      await invalidateOrcaShimCaches(paths.stateDir).catch(() => {})
      return { ...applied, nonMainBoundCount }
    },
    async orcaTargetPlan(value) {
      const tv = await orcaTargetView()
      const current = tv.target.value
      const trimmed = value.trim()
      if (!trimmed)
        throw new UserError('target must be `auto` or an agy account (`agy:002`, alias)', {
          code: 'bad-value',
        })
      if (trimmed.toLowerCase() === 'auto') {
        return { current, target: 'auto', changed: current !== 'auto', resolvedRef: 'auto', label: 'Auto' }
      }
      const acc = await rt.resolve(trimmed)
      if (acc.family !== 'agy') {
        throw new UserError(
          `${acc.ref} is a ${acc.family} account; Orca Chat target only takes an agy account or \`auto\``,
          {
            code: 'bad-value',
          },
        )
      }
      const label = tv.labels.get(acc.ref) ?? acc.ref
      return { current, target: acc.ref, changed: current !== acc.ref, resolvedRef: acc.ref, label }
    },
    async orcaTargetApply(value) {
      const plan = await rt.orcaTargetPlan(value)
      const r = await editConfigOrca(paths.configFile, (cur) => ({
        ...cur,
        ...(plan.target === 'auto' ? { target: 'auto' } : { target: plan.target }),
      }))
      config.orca = r.after
      return {
        previous: plan.current,
        target: plan.target,
        changed: r.changed,
        ...(plan.resolvedRef ? { resolvedRef: plan.resolvedRef } : {}),
        ...(plan.label ? { label: plan.label } : {}),
      }
    },
    async orcaFillChatPlan(enabled) {
      if (enabled)
        throw new UserError(
          'the Orca plugin no longer fills Orca Chats; click a skill there and it is copied, then paste it in the Chat',
          { code: 'fill-chat-retired' },
        )
      const fresh = await loadConfig(paths.configFile).catch(() => null)
      if (fresh) config.orca = fresh.orca
      const current = Boolean(config.orca?.fillChat)
      return { current, fillChat: enabled, changed: current !== enabled }
    },
    async orcaFillChatApply(enabled) {
      const plan = await rt.orcaFillChatPlan(enabled)
      const r = await editConfigOrca(paths.configFile, (cur) => ({ ...cur, fillChat: enabled }))
      config.orca = r.after
      return { previous: plan.current, fillChat: enabled, changed: r.changed }
    },
    async orcaAutoTagPlan(enabled) {
      const fresh = await loadConfig(paths.configFile).catch(() => null)
      if (fresh) config.orca = fresh.orca
      const current = Boolean(config.orca?.autoTag)
      return { current, autoTag: enabled, changed: current !== enabled }
    },
    async orcaAutoTagApply(enabled) {
      const plan = await rt.orcaAutoTagPlan(enabled)
      const r = await editConfigOrca(paths.configFile, (cur) => ({ ...cur, autoTag: enabled }))
      config.orca = r.after
      return { previous: plan.current, autoTag: enabled, changed: r.changed }
    },
    async orcaSurfacePlan(surface) {
      const fresh = await loadConfig(paths.configFile).catch(() => null)
      if (fresh) config.orca = fresh.orca
      const current = orcaSurfaceOf(config)
      return { current, surface, changed: current !== surface }
    },
    async orcaSurfaceApply(surface) {
      const plan = await rt.orcaSurfacePlan(surface)
      const r = await editConfigOrca(paths.configFile, (cur) => ({ ...cur, surface }))
      config.orca = r.after
      return { previous: plan.current, surface, changed: r.changed }
    },
    async orcaRebindPlan(chatRef, target) {
      const chat = await findOrcaAgyChat(chatRef, async (id) =>
        Boolean(await readOrcaChatBinding(paths.stateDir, id, 'agy')),
      )
      const from = await readOrcaChatBinding(paths.stateDir, chat.sessionId, 'agy')
      const held = await lookupOrcaChatBinding(paths.stateDir, chat.sessionId, 'agy', {
        accounts: chat.agyAll,
        checkGen: true,
      })
      const view = await orcaTargetView()
      // ADR-0166: with no room anywhere by cached Quota, the first Account that can start still opens the Chat.
      const usable = view.options.filter((o) => o.ref && o.state !== 'disabled' && o.state !== 'signed-out')
      const main = chat.agyAll.find((a) => a.isMain)?.ref
      const orca = target === 'auto' ? (await rt.orcaStatus()).orca : undefined
      // WHY: sideby cannot always tell that `agy:main` is signed out; Orca asks Antigravity itself.
      const open = orca?.chatAgySignedOut ? usable.filter((o) => o.ref !== main) : usable
      const picks = (open.length ? open : usable).sort(
        (a, b) => (b.remainingPercent ?? -1) - (a.remainingPercent ?? -1),
      )
      const wanted = target === 'auto' ? (picks.find((o) => o.autoPicked) ?? picks[0])?.value : target
      const ref = wanted && (aliasRefs(config.aliases)[wanted] ?? wanted)
      const account = chat.agyAll.find((a) => a.ref === ref || a.name === ref)
      if (!account)
        throw new UserError(
          target === 'auto'
            ? 'no agy account is enabled and signed in; check `sideby list`'
            : `there is no agy account "${target}"; run \`sideby list agy\``,
          { code: 'not-found' },
        )
      const state = view.options.find((o) => o.ref === account.ref)?.state
      if (state === 'disabled' || state === 'signed-out')
        throw new UserError(
          state === 'disabled'
            ? `${account.ref} is disabled; run \`sideby enable ${account.ref}\` first`
            : `${account.ref} is not signed in; run \`sideby login ${account.ref}\` first`,
          { code: state },
        )
      return {
        sessionId: chat.sessionId,
        ...(from ? { previous: from } : {}),
        account: account.ref,
        accountLabel: chat.labels.get(account.ref) ?? account.ref,
        changed: !(held.state === 'bound' && held.account.ref === account.ref),
      }
    },
    async orcaRebindApply(chatRef, target) {
      const plan = await rt.orcaRebindPlan(chatRef, target)
      if (!plan.changed) return plan
      const account = (await accounts()).find((a) => a.ref === plan.account)
      if (!account)
        throw new UserError(`${plan.account} was just removed; run \`sideby list agy\` and pick another`, {
          code: 'not-found',
        })
      const saved = await rebindOrcaChat(paths.stateDir, plan.sessionId, account, plan.previous, now())
      if (!saved.ok)
        throw new UserError(`could not save the Chat's account (${saved.reason}); try again`, {
          code: 'write-failed',
        })
      return plan
    },
    async orcaTagPlan(chatRef) {
      const { sessionId, meta, agyAll, labels } = await findOrcaAgyChat(chatRef)
      const freshCfg = await loadConfig(paths.configFile).catch(() => null)
      if (freshCfg) config.disabled = freshCfg.disabled
      const lookup = await lookupOrcaChatBinding(paths.stateDir, sessionId, 'agy', {
        accounts: agyAll,
        disabled: config.disabled,
      })
      if (lookup.state === 'bound-disabled') {
        throw new UserError(
          `this Orca Chat is bound to disabled account ${lookup.accountRef}; run \`sideby enable ${lookup.accountRef}\` first`,
          { code: 'disabled' },
        )
      }
      const account = lookup.state === 'bound' && !lookup.preExisting ? lookup.account : meta?.liveAccount
      if (!account) {
        throw new UserError(
          'this Orca Chat has an unconfirmed account, so sideby will not tag its tab title',
          { code: 'unconfirmed' },
        )
      }
      const accountLabel = labels.get(account.ref) ?? account.ref
      const currentTitle = meta?.title ?? ''
      const fmt = formatTaggedChatTitle(currentTitle, accountLabel)
      if (!fmt.ok) throw new UserError(fmt.reason, { code: 'untaggable' })
      return {
        sessionId,
        accountRef: account.ref,
        accountLabel,
        currentTitle,
        nextTitle: fmt.title,
        changed: fmt.changed,
      }
    },
    async orcaTagApply(chatRef) {
      const plan = await rt.orcaTagPlan(chatRef)
      if (!plan.changed) {
        return {
          sessionId: plan.sessionId,
          accountRef: plan.accountRef,
          accountLabel: plan.accountLabel,
          title: plan.nextTitle,
          changed: false,
        }
      }
      const res = await tagOrcaChat(env, plan.sessionId, plan.nextTitle, orcaInspectDeps)
      if (!res.ok) throw new UserError(res.error, { code: 'rename-failed' })
      return {
        sessionId: plan.sessionId,
        accountRef: plan.accountRef,
        accountLabel: plan.accountLabel,
        title: res.title,
        changed: true,
      }
    },
    async orcaResolveChats(ids, resolveOpts) {
      if (ids.length > 100) {
        throw new UserError('too many chat ids in one batch (maximum 100)', { code: 'too-many-ids' })
      }
      const cacheNow = () => now().getTime()
      const [shim, orca, tv] = await Promise.all([
        checkOrcaShimStatus({
          home: paths.home,
          env,
          ...(opts.orcaShim?.probeLoginPath
            ? { probeLoginPath: opts.orcaShim.probeLoginPath }
            : { probeCache: { stateDir: paths.stateDir, now: cacheNow } }),
        }),
        inspectOrcaAntigravity(env, {
          ...orcaInspectDeps,
          ...(!opts.orcaShim?.runCommand ? { cache: { stateDir: paths.stateDir, now: cacheNow } } : {}),
        }),
        orcaTargetView(),
      ])
      const lookups = await Promise.all(
        ids.map((id) =>
          lookupOrcaChatBinding(paths.stateDir, id, 'agy', {
            accounts: tv.agyAccounts,
            disabled: config.disabled,
            checkGen: true,
          }),
        ),
      )
      const suppliedTitles = resolveOpts?.titles
      // WHY: skip spawning `orca agent list --json` when no bound Chat needs a title lookup or caller already provided titles (ADR-0096).
      const needsAgentTitles = lookups.some(
        (lookup, i) =>
          lookup.state === 'bound' &&
          !lookup.preExisting &&
          (!suppliedTitles || !Object.hasOwn(suppliedTitles, ids[i]!)),
      )
      const agentsMap = needsAgentTitles
        ? await orcaAgents(env, opts.orcaShim?.orcaAgents ? { run: opts.orcaShim.orcaAgents } : {}).catch(
            () => null,
          )
        : null
      const bindings = lookups.map((lookup, i) => {
        const id = ids[i]!
        if (lookup.state === 'bound') {
          if (lookup.preExisting) {
            return {
              found: true,
              state: 'pre-existing' as const,
              canTag: false,
            }
          }
          const label = tv.labels.get(lookup.account.ref) ?? lookup.account.ref
          const title =
            suppliedTitles && Object.hasOwn(suppliedTitles, id)
              ? (suppliedTitles[id] ?? '')
              : (agentsMap?.get(id)?.title ?? '')
          const tagCheck = title ? formatTaggedChatTitle(title, label) : { ok: false as const }
          return {
            found: true,
            state: 'bound' as const,
            account: lookup.account.ref,
            accountLabel: label,
            canTag: tagCheck.ok && tagCheck.changed,
          }
        }
        if (lookup.state === 'bound-disabled') {
          return {
            found: true,
            state: 'bound-disabled' as const,
            account: lookup.accountRef,
            accountLabel: tv.labels.get(lookup.accountRef) ?? lookup.accountRef,
            disabled: true,
            canTag: false,
          }
        }
        if (lookup.state === 'bound-missing') {
          return {
            found: true,
            state: 'bound-missing' as const,
            account: lookup.accountRef,
            missingReason: lookup.reason,
            canTag: false,
          }
        }
        if (lookup.state === 'unreadable') {
          return {
            found: false,
            state: 'unreadable' as const,
            canTag: false,
          }
        }
        return {
          found: false,
          state: 'unbound' as const,
          canTag: false,
        }
      })
      return {
        bindings,
        target: tv.target,
        options: tv.options,
        autoTag: Boolean(config.orca?.autoTag),
        shimActive: shim.active,
        orcaManagedConflict: orca.orcaManagedConflict,
        chatAgySignedOut: orca.chatAgySignedOut,
        agyAccountCount: tv.agyAccounts.length,
        ...(tv.quotaUpdatedAt ? { quotaUpdatedAt: tv.quotaUpdatedAt } : {}),
      }
    },
    handoffSettings: () => handoffSettings(config),
    async handoffDecision(origin, used, opts = {}) {
      // WHY: read again on every handoff check, so an account paused or a Handoff Rule changed while a session runs (paid
      // accounts not allowed any more, say) counts at once (ADR-0095 F10).
      const fresh = await loadConfig(paths.configFile).catch(() => null)
      if (fresh) {
        config.disabled = fresh.disabled
        config.handoff = fresh.handoff
        config.aliases = fresh.aliases
      }
      // WHY: one decision goes by one read; another check may read again while this one waits.
      const settings = handoffSettings(config)
      const names = aliasRefs(config.aliases)
      const disabled = config.disabled
      if (!opts.manual && !opts.ahead && opts.to === undefined && !settings.auto)
        return { kind: 'none', reason: 'Auto Handoff is off' }
      // An Account left for a full window comes back early when a Limit Reset the user confirmed was spent for it
      // since, and the Quota read after that spend is kept (ADR-0072, amending ADR-0060); `selectNext` then takes
      // it only when that Quota shows it under the Takeover Limit.
      const spends = await confirmedSpends(paths.stateDir).catch(() => [])
      if (spends.length)
        used = used.map((u) => {
          if (typeof u === 'string' || !u.window) return u
          const since = Date.parse(u.startedAt ?? '')
          const hit = spends.some(
            (sp) =>
              sp.accounts.includes(u.ref) && (!Number.isFinite(since) || Date.parse(sp.quotaReadAt) > since),
          )
          return hit ? { ...u, resetUsed: true } : u
        })
      const all = await accounts()
      if (opts.to !== undefined) {
        let explicit: Account | undefined
        try {
          explicit = resolveRef(opts.to, all, names)
        } catch {
          explicit = undefined
        }
        if (explicit && isAccountDisabled(explicit, disabled))
          return {
            kind: 'none',
            reason: `${explicit.ref} is disabled; run \`sideby enable ${explicit.family}\` to use it again`,
          }
      }
      const active = all.filter(
        (a) =>
          (a.ref === origin.ref || !isAccountDisabled(a, disabled)) &&
          // WHY: a Chat starts again by itself, so a paid Account needs the setting even when it was named (ADR-0157).
          (!opts.chat ||
            (a.family === origin.family && (a.ref === origin.ref || a.kind !== 'api' || settings.api))),
      )
      const candidates = (await buildHandoffCandidates(active, opts.fetch)).map((c) =>
        opts.model && c.family === origin.family ? { ...c, model: opts.model } : c,
      )
      // WHY: this runs every minute beside a session, often the first to see that a sign-in ended (ADR-0158).
      if (opts.ahead && opts.fetch !== 'never')
        for (const c of candidates)
          if (loginGone(c.loginProblem))
            void rt.remindLogin(active.find((a) => a.ref === c.ref)!).catch(() => {})
      const self = candidates.find((c) => c.ref === origin.ref)
      if (!self) throw new UserError(`${origin.ref} is not an account sideby can find; run \`sideby list\``)
      try {
        self.resumesAtReset =
          !opts.chat && (await familyOf(origin.family).handoff?.resumesAtReset?.(origin)) === true
      } catch {
        // cannot tell: do not wait
      }
      const decide = (list: SelectCandidate[], picks?: readonly PickRecord[]) =>
        selectNext({
          origin: list.find((c) => c.ref === origin.ref)!,
          candidates: list,
          settings,
          aliases: names,
          used,
          now: now(),
          ...(opts.ahead ? { ahead: true } : {}),
          ...(opts.to !== undefined ? { to: opts.to } : {}),
          ...(opts.manual ? { manual: true } : {}),
          ...(opts.loginLost ? { loginLost: true } : {}),
          ...(picks ? { picks } : {}),
        })
      if (!opts.picks) return decide(candidates)
      return rt.pickLoad(
        opts.picks === 'record',
        (live, picks) => {
          const counted = candidates.map((c) => ({ ...c, liveSessions: live.get(c.ref) ?? 0 }))
          return { result: decide(counted, picks), candidates: counted }
        },
        (d) => (d.kind === 'pick' ? d.ref : null),
        opts.recorded,
      )
    },
    readContext,
  }
  const buildHandoffCandidates = async (
    active: readonly Account[],
    fetch: QuotaFetchMode = 'wait',
  ): Promise<SelectCandidate[]> => {
    const pass = makePass()
    const groups = await groupsOf(active, pass)
    const quotas = await quotasOf(active, fetch, groups, pass)
    const binInstalled = new Map<string, Promise<boolean>>()
    const isInstalled = (bin: string) => {
      let p = binInstalled.get(bin)
      if (!p) {
        p = which(bin, env).then((hit) => hit !== null)
        binInstalled.set(bin, p)
      }
      return p
    }
    return Promise.all(
      active.map(async (a): Promise<SelectCandidate> => {
        const f = familyOf(a.family)
        const quota = quotas.get(a.ref)!
        const peers = groups.get(a.ref)
        const [installed, login, identity] = await Promise.all([
          isInstalled(f.bin),
          cachedLogin(a, pass),
          cachedIdentity(f, a, pass),
        ])
        const loginProblem = await loginProblemFor(a, login, pass)
        let receive = false
        try {
          receive = Boolean(
            f.handoff &&
              (
                await f.handoff.eligibility(
                  [...familyArgsOf(config, a.family), ...(config.accounts?.[a.ref]?.args ?? [])],
                  a,
                  env,
                )
              ).receive,
          )
        } catch {
          // a Family that cannot tell does not take over
        }
        return {
          ref: a.ref,
          family: a.family,
          name: a.name,
          isMain: a.isMain,
          kind: a.kind,
          login,
          ...(loginProblem ? { loginProblem } : {}),
          quota,
          ...(identity ? { identity } : {}),
          ...(peers ? { sameLogin: peers } : {}),
          installed,
          receive,
        }
      }),
    )
  }

  const batchHandoffAhead = async (origins: readonly Account[]): Promise<HandoffDecision[]> => {
    const freshDisabled = await loadConfig(paths.configFile).catch(() => null)
    if (freshDisabled) config.disabled = freshDisabled.disabled
    const all = await accounts()
    const originRefs = new Set(origins.map((o) => o.ref))
    const active = all.filter((a) => originRefs.has(a.ref) || !isAccountDisabled(a, config.disabled))
    const baseCandidates = await buildHandoffCandidates(active)
    const byRef = new Map(baseCandidates.map((c) => [c.ref, c]))
    const resumes = new Map(
      await Promise.all(
        origins.map(async (o) => {
          let ok = false
          try {
            ok = (await familyOf(o.family).handoff?.resumesAtReset?.(o)) === true
          } catch {
            // cannot tell: do not wait
          }
          return [o.ref, ok] as const
        }),
      ),
    )
    const disabledRefs = new Set(all.filter((a) => isAccountDisabled(a, config.disabled)).map((a) => a.ref))
    const settings = handoffSettings(config)
    const aliases = aliasRefs(config.aliases)
    const currentNow = now()
    return origins.map((origin) => {
      const self = byRef.get(origin.ref)
      if (!self)
        return {
          kind: 'none',
          reason: `${origin.ref} is not an account sideby can find; run \`sideby list\``,
        }
      const list = baseCandidates.filter((c) => c.ref === origin.ref || !disabledRefs.has(c.ref))
      const selfWithResume: SelectCandidate = { ...self, resumesAtReset: resumes.get(origin.ref) === true }
      const candidates = list.map((c) => (c.ref === origin.ref ? selfWithResume : c))
      return selectNext({
        origin: selfWithResume,
        candidates,
        settings,
        aliases,
        used: [origin.ref],
        now: currentNow,
        ahead: true,
      })
    })
  }

  RUNTIME_HANDOFF_BATCH.set(rt, batchHandoffAhead)
  if (opts.desktop) bindDesktopDeps(rt, opts.desktop)
  if (opts.desktopPresence) RUNTIME_DESKTOP_PRESENCE.set(rt, opts.desktopPresence)
  return rt
}

/** WHY: internal ADR-0094 test-probe lookup for Panel routes without widening the public `Runtime` interface. */
export const RUNTIME_DESKTOP_PRESENCE = new WeakMap<Runtime, DesktopPresenceProbe>()

/** WHY: internal batch `handoffOverview` helper that computes candidate quotas/logins once across all starters without widening `Runtime`. */
export const RUNTIME_HANDOFF_BATCH = new WeakMap<
  Runtime,
  (origins: readonly Account[]) => Promise<HandoffDecision[]>
>()

/**
 * Whether Claude's arguments ask for a headless run: `-p`/`--print`, also inside a group of short flags such as `-cp`
 * (Claude Code's option parser reads `-cp` as `-c -p`). Before the first `--` only.
 */
function claudeHeadless(args: readonly string[]): boolean {
  if (hasOption(args, ['-p', '--print'])) return true
  for (const a of args) {
    if (a === '--') return false
    if (/^-[A-Za-z]{2,}$/.test(a) && a.includes('p')) return true
  }
  return false
}
