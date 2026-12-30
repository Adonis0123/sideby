// HTTP handler for the local Panel. Mountable under any basePath; standalone and embedded use the same rules.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { aliasesByAccount, startArgsOf } from '../core/accounts.ts'
import {
  type AdvisorChoice,
  type AdvisorStatus,
  advisorPlan,
  advisorScope,
  checkAdvisorAccount,
  isAdvisorChoice,
} from '../core/advisor.ts'
import {
  type AppProfileStatus,
  listAppProfiles,
  openAppProfile,
  removeAppProfile,
} from '../core/app-profiles.ts'
import {
  type AiTaskInput,
  newTaskId,
  openLoginInTerminal,
  openPromptTask,
  openRunInTerminal,
  pickTaskAccount,
  previewAttachments,
  promptForTask,
  setCustomTerminal,
  setPreferredTerminal,
  startAiTask,
  taskContext,
  terminals,
  tryAccount,
} from '../core/ask.ts'
import {
  ATTACHMENT_LIMITS,
  MAX_ATTACHMENTS,
  MAX_UPLOAD_BYTES,
  removeStaged,
  stagedAttachments,
  stageUpload,
} from '../core/attachments.ts'
import {
  type AutostartContext,
  type AutostartPlan,
  type AutostartStatus,
  applyAutostart,
  autostartStatus,
  type LoginAgent,
  PANEL_AGENT,
  planAutostart,
} from '../core/autostart.ts'
import { FAVICON_SVG, ICON_SVG } from '../core/brand-mark.ts'
import {
  type BrowserReport,
  browserReport,
  openDiskAccessSettings,
  openInBrowser,
  openVendorPage,
  setBrowserChoice,
  setBrowserSignIns,
} from '../core/browser-profiles.ts'
import {
  type AiTaskPermissions,
  aiTaskPermissions,
  aliasArgs,
  aliasRefs,
  type DisabledConfig,
  type DisplayConfig,
  EDITORS,
  type EditorChoice,
  editConfigPanel,
  editConfigPath,
  editConfigTerminal,
  editConfigUpdate,
  type HandoffSettings,
  loadConfig,
  type PanelConfig,
} from '../core/config.ts'
import { depsFor, openDesktopApp, withDesktopApps } from '../core/desktop-app.ts'
import {
  applyDisabledUndoPatch,
  buildDisabledUndoPatch,
  type DisabledUndoPatch,
  isAccountDisabled,
  planDisabledChange,
} from '../core/disabled.ts'
import { editSettings, isEditor } from '../core/edit-settings.ts'
import { UserError } from '../core/errors.ts'
import { blocked, type HandoffPlan, type PickRecord, planHandoff } from '../core/handoff.ts'
import { stoppedChats } from '../core/handoff-chat-mark.ts'
import { applyHandoffEnable, type EnablePlan, planHandoffEnable } from '../core/handoff-enable.ts'
import { handoffOverview } from '../core/handoff-overview.ts'
import { apiUndecided, handoffRulesView } from '../core/handoff-rules.ts'
import { configureHandoff, type HandoffChange, handoffStatus } from '../core/handoff-status.ts'
import { withResolvedHandoffs } from '../core/handoff-title-lookup.ts'
import { withProjects } from '../core/history-project.ts'
import {
  acceptInbound,
  groupsToAccept,
  type InboundGroup,
  inboundGroups,
  undoInbound,
  waitingFiles,
} from '../core/inbound.ts'
import { LimitResetError } from '../core/limit-reset.ts'
import {
  accountLabels,
  type LiveSession,
  type LiveSessionsResult,
  listAndRecordSessions,
  listLiveSessions,
  liveKey,
  referenceText,
  resumeCommandFor,
  sessionCopyText,
} from '../core/live-sessions.ts'
import { MergeError } from '../core/merge.ts'
import { listMessages, type MessageReceipt, sendMessage } from '../core/messages.ts'
import { type AccountModel, accountModel, setAccountModel } from '../core/model-choice.ts'
import {
  GUARDED_FAMILIES,
  lockIps,
  type NetworkChange,
  type NetworkOverview,
  setNetwork,
} from '../core/network.ts'
import { orcaClaudeAccounts } from '../core/orca-claude-accounts.ts'
import {
  LAUNCH_AGENTS,
  launchedRecently,
  markLaunched,
  orcaToFront,
  readLaunchLink,
  recordPanelAddress,
  runLaunch,
  runSwitch,
} from '../core/orca-launch-link.ts'
import { sessionKey } from '../core/orca-terminals.ts'
import { tildify } from '../core/paths.ts'
import { summarize, writePendingSummary } from '../core/pending-summary.ts'
import { readPickRecords } from '../core/pick-records.ts'
import { PROGRESS_FAMILIES, type ProgressView } from '../core/progress.ts'
import { validEvery } from '../core/progress-state.ts'
import type { ProjectCategories } from '../core/project-categories.ts'
import { quotaAsking } from '../core/quota-fetch.ts'
import { takeoverLimits } from '../core/quota-levels.ts'
import { type RemoteControlGroup, remoteControlTodo } from '../core/remote-control.ts'
import { openRunBoard, withRuns } from '../core/run-link.ts'
import { SECRET_VAR_NAME, secretVarFor, setSecret } from '../core/secret-file.ts'
import { withAttention } from '../core/session-attention.ts'
import { closedAsOf } from '../core/session-closed.ts'
import { readHandoffChains } from '../core/session-handoffs.ts'
import { markSeen, type SeenTarget } from '../core/session-seen.ts'
import { SKILL_INSTALL } from '../core/skill-check.ts'
import { type RepoFilesPlan, SKILL_DELIVERIES } from '../core/skill-delivery.ts'
import { type RepoLayer, type SkillScope, scopePath } from '../core/skill-scopes.ts'
import type { SpeedOverview } from '../core/speed.ts'
import { TERMINALS } from '../core/terminal.ts'
import {
  checkThemeData,
  listThemes,
  NO_THEME,
  previewColors,
  type ResolvedColors,
  removeThemeFile,
  resolveColors,
  saveThemeFile,
  undoTheme,
  useTheme,
} from '../core/themes.ts'
import { MIN_CALLS } from '../core/tuning.ts'
import type { TuneApplyPlan } from '../core/tuning-apply.ts'
import {
  onUntil,
  pauseUnattended,
  setAnswerWait,
  setAskWhileHere,
  setUnattendedSchedule,
  setWhenAway,
  turnUnattendedOff,
  turnUnattendedOn,
  type UnattendedChange,
  type UnattendedStatus,
  unattendedStatus,
} from '../core/unattended.ts'
import { checkUnattendedEnded } from '../core/unattended-ended.ts'
import {
  type PendingOverview,
  type PendingProject,
  type PendingRow,
  pendingOverview,
} from '../core/unattended-followup.ts'
import {
  listPendingDecisions,
  markPendingDone,
  markPendingSeen,
  type PendingDecision,
  reopenPendingDecisions,
} from '../core/unattended-pending.ts'
import { readUnattendedConfig } from '../core/unattended-state.ts'
import * as update from '../core/update.ts'
import { buildId, localBuild, packageVersion } from '../core/version.ts'
import { quotaWatchDirs } from '../families/quota-watch.ts'
import { HOOK_FAMILIES } from '../handoff/hook.ts'
import { MENUBAR_AGENT } from '../menubar/agent.ts'
import {
  hotkeyView,
  iconView,
  nudgeMenubar,
  openMenuBarSettings,
  readMenubarState,
  setMenubarHotkey,
  setMenubarSort,
  sortView,
} from '../menubar/hotkey.ts'
import { MENUBAR_SCRIPT } from '../menubar/script.ts'
import { renderNetworkPage } from '../network/page.ts'
import {
  type AccountStatus,
  type DoctorHistory,
  type FamilyInfo,
  type QuotaCheckInfo,
  RUNTIME_DESKTOP_PRESENCE,
  type Runtime,
} from '../runtime.ts'
import type {
  Account,
  Env,
  FamilyDef,
  FamilyLogo,
  QuotaResult,
  QuotaSetupPlan,
  UsageResult,
} from '../types.ts'
import { createChangeFeed, stateQuotaDir } from './changes.ts'
import { type LaunchPageLang, renderLaunchPage } from './launch-page.ts'
import { type OrcaDeps, orcaTabs, switchOrcaTab, systemOrca } from './orca.ts'
import { renderPage } from './page.ts'
import { AI_TASK_KINDS, networkDiagnoseTaskFacts } from './page-logic.ts'
import { tokenStyles } from './page-styles.ts'
import { type SideMark, sideChatRoutes } from './sidechat.ts'
import { type PanelTheme, type ResolvedTheme, resolveTheme } from './theme.ts'
import { BUILTIN_THEMES, DEFAULT_THEME_ID } from './themes.ts'

export const PANEL_VERSION = packageVersion()
export const MAX_BODY_BYTES = 64 * 1024
/** Write requests allowed to wait behind the running one; more get 409. */
export const MAX_QUEUED_WRITES = 4

export interface PanelHandlerOptions {
  /** A Runtime, or a factory called per request so every response reflects the disk. */
  runtime: Runtime | (() => Promise<Runtime>)
  /** Mount point such as `/accounts`; empty or `/` for the root. */
  basePath?: string
  /** Accepted `Host` header values, for example `127.0.0.1:17420`. */
  allowedHosts: string[]
  /** Rejects changes (fix, create, quota setup apply and teardown) with 403. */
  readOnly?: boolean
  version?: string
  /**
   * Design tokens that make the page match the embedding page. Checked when the handler is created: an unknown
   * token or a value that could leave its CSS declaration throws a TypeError.
   */
  theme?: PanelTheme
  /**
   * The Panel's language. `en` or `zh` wins over what the viewer saved and hides the Panel's own switch; `auto`
   * (the default) uses the viewer's saved choice, then the browser language. Checked when the handler is created:
   * any other value throws a TypeError. A Portal that changes language creates the handler again.
   */
  lang?: 'auto' | 'en' | 'zh'
  /**
   * Whether the Panel offers sideby updates (spec §3.23, ADR-0021): the "new version" label, the Update button and
   * the Auto Update switch. Default true; a Portal that manages sideby's version itself passes false, and the
   * Panel then refuses `/api/update*` with 403.
   */
  updates?: boolean
  /**
   * How the Panel's AI Tasks start (spec §3.28, ADR-0030). `{ bridge: 'postMessage' }` is for a Portal that offers
   * AI Tasks on every page itself: inside a frame, the Panel hides its header "Let AI do it" button and every AI Task entry posts
   * `{ type: 'local-tools:ask', version: 1, preset, native: { task, text, context }, text }` to `window.parent`, with
   * the Panel's own origin as the target origin, instead of opening its dialog. Without it the Panel opens its own
   * dialog. Checked when the handler is created: anything else throws a TypeError.
   */
  ask?: { bridge: 'postMessage' }
  /**
   * How the Panel's "Open settings.json" opens the file (spec §3.30, ADR-0033 amendment). `{ bridge: 'postMessage' }`
   * is for a Portal that opens files itself, with an app the user chose there: inside a frame, the item asks the
   * Panel's server only where the file really is and posts `{ type: 'local-tools:open', version: 1, path }` (the
   * absolute path of the real file, never its content) to `window.parent`, with the Panel's own origin as the target
   * origin; the Portal opens it. Without it, or opened on its own, the Panel's server opens the file (config `editor`).
   * Checked when the handler is created: anything else throws a TypeError.
   */
  open?: { bridge: 'postMessage' }
}

/**
 * Internal, for tests and screenshots: a property under this key of the handler options replaces where the Sessions
 * page reads Live Sessions and their copy texts from (spec §3.32). Not part of the Portal contract (`src/index.ts`
 * does not export it); it may change without notice.
 */
export const LIVE_SESSIONS_SOURCE: unique symbol = Symbol('sideby.panel.liveSessions')
/**
 * Internal: a property under this key of the handler options serves only the Network view (`src/network/panel.ts`).
 * Not part of the Portal contract (`src/index.ts` does not export it); it may change without notice.
 */
export const PANEL_VIEW: unique symbol = Symbol('sideby.panel.view')
// WHY: internal server cleanup hook so startPanelServer().close() closes fs.watch handles immediately without changing the public contract.
export const PANEL_CLOSE: unique symbol = Symbol('sideby.panel.close')
export interface LiveSessionsSource {
  list?: (rt: Runtime) => Promise<LiveSessionsResult>
  copyText?: typeof sessionCopyText
  /** The Orca CLI and process reader; tests pass a fake so they never call the real Orca. */
  orca?: OrcaDeps
  /** Sends a Message and lists them (spec §3.32 step 2); tests pass fakes so they never reach a real Session. */
  send?: typeof sendMessage
  messages?: typeof listMessages
}

/** The longest text "Send to it" takes; the page's text box has the same limit. */
export const MAX_MESSAGE_TEXT = 8000

/** The latest Message to one Session, for the status chip on its row. */
export interface PanelMessageStatus {
  id: string
  status: MessageReceipt['status']
  sentAt: string
  /** The target's Session Label, and the sender's when sideby could tell it, for the Panel's message notices. */
  to: string
  from?: string
  /** For `paste-needed`: the line to paste into the target's tab; for `unknown`, the same line behind a click (ADR-0065). */
  pasteText?: string
  /** Why a paste is needed, what the target must still do, or why the delivery could not be confirmed. */
  note?: string
  /** Delivered, but the target shows it only once the user approves it in its terminal (ADR-0045). */
  needsApproval?: true
}

/** A Claude settings file and whether its sessions show Messages at once, for the "Receiving messages" dialog. */
export interface PanelInboundGroup {
  /** The file, with `~`. */
  file: string
  accounts: string[]
  state: InboundGroup['state']
  reason?: string
  undo: boolean
  /** Its sessions hold a Message for approval: `hold`, or not set while an Account starts in bypass mode. */
  waits: boolean
}

/** A Live Session as the Sessions page gets it: the working directory with `~`, the three texts it can copy, and no server-only Orca ids (ADR-0088). */
export interface PanelSession extends Omit<LiveSession, 'orcaSessionId'> {
  copy: { reference: string; id: string; resume: string }
  /** True when the Session runs in a live Orca terminal tab the Panel can bring to the front. */
  orca?: true
  /** Side Chats about it this Panel answered or is answering (ADR-0150); absent when there are none. */
  side?: SideMark
}

/** The `ask` and `open` options: `{ bridge: 'postMessage' }` or left out; anything else is a TypeError. */
function resolveBridge(name: 'ask' | 'open', value: unknown): { bridge: 'postMessage' } | undefined {
  if (value === undefined) return undefined
  if (
    !value ||
    typeof value !== 'object' ||
    (value as { bridge?: unknown }).bridge !== 'postMessage' ||
    Object.keys(value).length !== 1
  )
    throw new TypeError(`panel ${name} must be { bridge: "postMessage" } or left out`)
  return { bridge: 'postMessage' }
}

const PANEL_LANGS = ['auto', 'en', 'zh'] as const

function resolveLang(lang: unknown): (typeof PANEL_LANGS)[number] {
  if (lang === undefined) return 'auto'
  const found = PANEL_LANGS.find((l) => l === lang)
  if (!found) throw new TypeError('panel lang must be "auto", "en" or "zh"')
  return found
}

export type PanelHandler = ((req: IncomingMessage, res: ServerResponse) => Promise<boolean>) & {
  /** Per-instance secret the page sends as `x-sideby-token`. */
  readonly token: string
}

export type PanelAccount = (AccountStatus | (Account & Partial<AccountStatus>)) & {
  quota?: QuotaResult
  usage?: UsageResult
  error?: string
  /** Latest Doctor result for this Account; absent when it was never checked. */
  health?: { at: string; fail: number; warn: number }
  /** Config `aliases` that point at this Account, sorted; absent when none do. */
  aliases?: string[]
  /** Host arguments of those aliases that add any (alias → arguments); absent when none do. */
  aliasArgs?: Record<string, string[]>
  /** The model and effort it starts with and where each comes from (spec §3.19); absent for Families without a choice. */
  modelInfo?: Omit<AccountModel, 'ref' | 'family'>
  /** Its reads take longer than the state waits (`readBudget`); they go on, and a later state carries them. */
  pending?: true
  /** Its usage is still being read (the rest is current); a later state carries it. */
  usagePending?: true
  /** The last complete state, shown while a new read of the Account takes longer than the state waits. */
  refreshing?: true
}

export type { DoctorHistory }

/** Counts of failing and warning Findings per checked Account, from the Doctor history. */
export function healthByAccount(
  history: DoctorHistory | undefined,
): Map<string, { at: string; fail: number; warn: number }> {
  const out = new Map<string, { at: string; fail: number; warn: number }>()
  for (const [ref, entry] of Object.entries(history?.accounts ?? {}))
    out.set(ref, {
      at: entry.at,
      fail: entry.findings.filter((f) => f.level === 'fail').length,
      warn: entry.findings.filter((f) => f.level === 'warn').length,
    })
  return out
}

/** A Family as the page sees it: FamilyInfo plus the mark from its FamilyDef, and what the key box needs. */
export type PanelFamily = FamilyInfo & {
  logo?: FamilyLogo
  /** The variable the key box writes by default (spec §3.28); null when the Family names none. */
  keyVar?: string | null
  /** The Secret File holds keys even for a subscription (pi), so its accounts offer the key box too. */
  keyAlways?: boolean
  /** What "Try it" runs (`sideby try`): the Host and the probe arguments; absent when it cannot be tried. */
  tryCommand?: string[]
  /**
   * AI Tasks start this Host with its permission checks on (`aiTaskArgs`, ADR-0031), so the AI dialog says so. Absent
   * while config `ask.permissions` is `account` (ADR-0070).
   */
  aiTaskSafe?: true
  /** "Refresh" can ask the Host for its Quota (`fetchQuota`); without it old numbers wait for a session (spec §3.31). */
  quotaRefresh?: true
  /** How often sideby asks this Host for Quota, in minutes: a number older than this says its age (ADR-0073). */
  quotaEvery?: number
  /**
   * How a Limit Reset of its Subscription Accounts is spent (ADR-0072): `use` through the Host after a confirmation,
   * `page` only on the vendor's page (`limitResetPage`). Absent when the Family offers neither.
   */
  limitReset?: 'use' | 'page'
  /** The vendor's page where a Limit Reset is spent, when the Family names one. */
  limitResetPage?: string
}

function keyFacts(
  def: FamilyDef,
  permissions: AiTaskPermissions,
): Pick<
  PanelFamily,
  | 'keyVar'
  | 'keyAlways'
  | 'tryCommand'
  | 'aiTaskSafe'
  | 'quotaRefresh'
  | 'quotaEvery'
  | 'limitReset'
  | 'limitResetPage'
> {
  let keyVar: string | null = null
  try {
    keyVar = secretVarFor(def)
  } catch {}
  return {
    keyVar,
    ...(def.secretFileMeansApi === false ? { keyAlways: true } : {}),
    ...(def.probe ? { tryCommand: [def.bin, ...def.probe.args] } : {}),
    ...(def.aiTaskArgs && permissions === 'checked' ? { aiTaskSafe: true as const } : {}),
    ...(def.fetchQuota ? { quotaRefresh: true as const, quotaEvery: def.fetchQuota.everyMinutes } : {}),
    ...(def.limitReset?.use
      ? { limitReset: 'use' as const }
      : def.limitReset?.vendorPage
        ? { limitReset: 'page' as const }
        : {}),
    ...(def.limitReset?.vendorPage ? { limitResetPage: def.limitReset.vendorPage } : {}),
  }
}

/** What the Panel shows about updates (spec §3.23); absent when the handler was created with `updates: false`. */
export interface PanelUpdate {
  current: string
  /** The newest version the last Update Check saw; absent before the first one. */
  latest?: string
  available: boolean
  checkedAt?: string
  /** Why Update Checks are off; absent when they are on. */
  checksOff?: string
  checksOffCode?: update.ChecksOffCode
  /** Config `update.auto`. */
  auto: boolean
  method: {
    kind: update.InstallKind
    canUpdate: boolean
    reason?: string
    reasonCode?: update.ReasonCode
    reasonAt?: string
  }
  /** The command an Update runs, or the one to run by hand when `canRun` is false. */
  command?: string
  canRun: boolean
  releaseNotes?: string
  /** The command that installs the sideby skill by hand. */
  skill: string
  /**
   * The installed sideby skill, which an Update brings along (spec §3.23); absent when none is installed, and for a
   * Local Build, which `pnpm local --off` brings back to npm together with the skill.
   */
  skillUpdate?: import('../core/update.ts').SkillUpdatePlan
  /** WHY: installed Orca plugin plan & persisted approval/failure notice so Panel survives reloads (ADR-0119). */
  orcaPluginUpdate?: import('../core/orca-plugin.ts').OrcaPluginUpdatePlan
  orcaPluginNotice?: {
    status: string
    message: string
    command?: string
    details?: string
  }
  /**
   * The switch between a Local Build and the npm package (ADR-0024): present only while a Local Build runs or one is
   * kept next to an npm install, so a plain install never sees it.
   */
  localSwitch?: import('../core/local-build.ts').LocalStatus
}

export interface PanelState {
  schemaVersion: 1
  version: string
  /** buildId() of the process serving the Panel: a page from another build reloads itself. */
  build: string
  readOnly: boolean
  generatedAt: string
  families: PanelFamily[]
  /** Config `ask.permissions` when it is `account` (ADR-0070): AI Tasks start with the Account's own arguments. */
  aiTaskPermissions?: 'account'
  accounts: PanelAccount[]
  /**
   * The Accounts whose Host is being asked for Quota right now, behind the kept answer on show (spec §3.26); the page
   * reads the state again soon, so each row takes its new numbers as they land. Left out when none is.
   */
  quotaAsking?: string[]
  pluginErrors: { where: string; message: string }[]
  quotaSetups: { family: string; summary: string; plan: QuotaSetupPlan }[]
  /** Latest Doctor result per Account and per Family. */
  history?: DoctorHistory
  /** The config `aliases` as alias → Account ref (arguments left out), so the page can tell which names are taken. */
  configAliases?: Record<string, string>
  /** The config `pickCommands`, name → Family (spec §3.13, ADR-0035). */
  pickCommands?: Record<string, string>
  /** Config `editor`: what "Open settings.json" opens the file with (spec §3.30); `system` when not set. */
  editor?: EditorChoice
  /**
   * Family → the Pick Command the page offers to add: a Family with two or more Subscription Accounts and none yet,
   * with the command on PATH the name would hide; `name: null` when no default name is free (the user types one).
   */
  pickOffers?: Record<string, { name: string | null; shadows?: string }>
  /** Whether new terminals load the short commands (`sideby shell-init setup`, ADR-0036), and the rc file it would edit. */
  shellSetup: { shell: 'zsh' | 'bash'; rc: string; loaded: boolean; added: boolean; block: string }
  /**
   * Family → the Account `sideby next <family>` would pick (spec §3.13). Only Families with a Quota source,
   * at least two subscription Accounts, some Quota data and a pick; API Accounts are left out as in the CLI default.
   */
  handoff?: Record<string, string>
  /** Family → the Live Sessions of the login of its `handoff` pick, Pick Records included, when any (ADR-0083). */
  handoffRunning?: Record<string, number>
  /**
   * Family → why its `handoff` pick goes first: `expiring` or `room` under its limits (ADR-0083), `tight` past every
   * limit (a Last Resort), `unknown` when it has no Quota data and the accounts with data are full.
   */
  handoffReason?: Record<string, 'expiring' | 'room' | 'tight' | 'unknown'>
  /**
   * Family → the "Best to use now" card's pick (spec §3.45): the same plan as `handoff`, also for a Family with one
   * login, and when the running sessions are not known in time (ranked as if none ran).
   */
  pickNow?: Record<string, PickNow>
  /** Auto Handoff settings (spec §3.17) and the Families that can start one; readiness comes from /api/handoff/status. */
  autoHandoff: { settings: HandoffSettings; starters: string[]; apiUndecided: boolean }
  /** Claude settings files grouped as `sideby remote-control` shows them (spec §3.22); absent without Claude Accounts. */
  remoteControl?: RemoteControlView[]
  /**
   * Claude Code's advisor as `sideby advisor --json` shows it (spec §3.41): the settings files of Claude subscription
   * Accounts and whether sideby unlocks it at launch; absent without such Accounts.
   */
  advisor?: AdvisorView
  /** Grok Bot windows (ADR-0019), data folders shown as `~/…`; absent when there are none to show. */
  appProfiles?: AppProfileStatus[]
  /** Update Check result and Auto Update setting (spec §3.23); absent with `updates: false`. */
  update?: PanelUpdate
  /**
   * Browser Sign-ins (spec §3.24): which Chrome browser user signed in to which Account, read on this computer only.
   * Absent without Claude, Codex or Grok subscription Accounts. Nothing of the browser is read while `enabled` is false.
   */
  browser?: BrowserReport
  /** Display Order (spec §3.25): config `display` as it is, an empty object when the user never dragged. */
  display: DisplayConfig
  /** Disabled Families and Accounts (ADR-0095): paused hosts/accounts and kept API exceptions. */
  disabled?: DisabledConfig
  /** Families that ask for Quota in a way that costs a request (spec §3.26), with their switch; absent when none. */
  quotaChecks?: QuotaCheckInfo[]
  /** Config `panel` (spec §3.29): the theme and language the Panel shows; absent when neither is set. */
  panel?: PanelConfig
  /** Network Guard (spec §3.35): the setting and the cached result per address; absent without Claude or Codex Accounts. */
  network?: NetworkOverview
  /** Unattended Mode (spec §3.37): whether it is on for the computer, why, until when, the Schedule; absent when unreadable. */
  unattended?: PanelUnattendedStatus
  /** Progress Reminders (spec §3.42): on or off, how often, and the choices; absent without Claude Accounts. */
  progress?: ProgressView
  /**
   * Carried trust (spec §3.43): config `claude.carryTrust` and the marks sideby copied, from sideby's own records (no
   * `.claude.json` is read for it); absent with fewer than two Claude Accounts, unless it is on or has marks.
   */
  trust?: PanelTrust
  /**
   * Shared Project Memory (spec §3.44): config `claude.shareMemory` and how many files Doctor moved into the Main Account,
   * from the config and sideby's own records (no Account folder is read for it); absent with fewer than two Claude
   * Accounts, unless it is on or Doctor moved something.
   */
  memory?: PanelMemory
  /**
   * ADR-0106: Skill Scopes (spec §3.49), as config `skillScopes` writes them; ADR-0107: config `repoSkills` (spec
   * §3.50) with how many skills each root's checkout keeps and lists on demand (only folder names are read). Absent
   * without Claude or Codex Accounts, unless some are set.
   */
  skillScopes?: { scopes: SkillScope[]; repoSkills: (RepoLayer & { files?: PanelRepoFiles[] })[] }
  /**
   * Output speed (spec §3.52, ADR-0109): per Host the user has, whether its sessions show it, and each Grok Account's
   * status line (scanned, never quoted). Absent without Claude Code, pi or Grok Build Accounts.
   */
  speed?: SpeedOverview
}

export interface PanelTrust {
  on: boolean
  carried: { account: string; path: string; from: string; at: string }[]
}

export interface PanelMemory {
  on: boolean
  /** Files Doctor moved into the Main Account so far. */
  folded: number
}

/**
 * One Pending Decision as the Panel's Unattended page lists it, with its Project, state and reply (ADR-0078; `project`
 * and `cwd` shortened with `~`) and the way back to its Session.
 */
export interface PanelPendingDecision extends PendingRow {
  /** The Account's short name (its Alias when it has one). */
  accountLabel?: string
  /** The Session still runs: its label, so the Sessions page finds it. */
  live?: { label: string; accountLabel: string }
  /** The command that resumes the Session, from its folder when that is known; only for an id safe in a shell. */
  resume?: string
}

/**
 * The status as the Panel gets it: with the ids of the open Pending Decisions, so a page that marked some done and
 * waits for the answer subtracts only those a newer status still lists. `pending` is their number.
 */
export type PanelUnattendedStatus = UnattendedStatus & { pendingIds: string[] }

/** The Unattended page: the status and every open Pending Decision, with each Project's counts in page order. */
export interface PanelUnattended {
  status: PanelUnattendedStatus
  /** The open ones (`state` open or replied). */
  pending: PanelPendingDecision[]
  projects: PendingProject[]
  /** The ones marked done and kept (30 days), newest mark first, so one marked by mistake can be reopened. */
  done: PanelPendingDecision[]
}

/** What a change on the Unattended page did, and the request that puts back what was there. */
export interface PanelUnattendedChange {
  changed: boolean
  status: PanelUnattendedStatus
  undo?: {
    route: '/api/unattended/on' | '/api/unattended/off' | '/api/unattended/pause'
    body: Record<string, unknown>
  }
}

let autostartOverride: Partial<AutostartContext> = {}
/**
 * Internal, for tests: replaces parts of the machine the Panel's start-at-login switch uses (platform, launcher,
 * `exec`, login home). Not part of the plugin or Portal contract.
 */
export function bindPanelAutostart(ctx: Partial<AutostartContext>): () => void {
  const before = autostartOverride
  autostartOverride = { ...autostartOverride, ...ctx }
  return () => {
    autostartOverride = before
  }
}
/**
 * The menu bar shortcut as config holds it now (read again: the Panel's Runtime may hold an older config), and what
 * the item last said about its icon.
 */
async function menubarExtras(rt: Runtime) {
  const configured = (await loadConfig(rt.paths.configFile).catch(() => rt.config)).menubar
  const kept = await readMenubarState(rt.paths.stateDir)
  return {
    hotkey: hotkeyView(configured?.hotkey, kept.hotkey ?? null),
    sort: sortView(configured?.sort).sort,
    icon: iconView(kept.icon, new Date()),
  }
}

/**
 * A login item's state as the page shows it; the menu bar item's carries its shortcut too. Every answer that hands the
 * page a new state goes through here, so turning it on never drops the shortcut row.
 */
async function loginItemView(rt: Runtime, agent: LoginAgent) {
  const view = autostartView(await autostartStatus(autostartCtx(rt), agent), rt.paths.home)
  return agent === MENUBAR_AGENT && view.supported ? { ...view, ...(await menubarExtras(rt)) } : view
}

const autostartCtx = (rt: Runtime): AutostartContext => ({
  home: rt.paths.home,
  env: rt.env,
  ...autostartOverride,
})

/**
 * The start-at-login state as the page shows it (spec §3.29): the agent's path and what it starts, with the home
 * folder as `~`, and nothing else of the machine.
 */
export function autostartView(s: AutostartStatus, home: string) {
  const t = shownArg(home)
  return {
    supported: s.supported,
    ...(s.reason ? { reason: s.reason } : {}),
    state: s.state,
    path: t(s.path),
    ...(s.mechanism ? { mechanism: s.mechanism } : {}),
    current: s.current,
    ...(s.programArguments ? { programArguments: s.programArguments.map(t) } : {}),
    ...(s.missing ? { missing: s.missing.map(t) } : {}),
    ...(s.loaded === undefined ? {} : { loaded: s.loaded }),
  }
}

/** A program argument as the page shows it: the home folder as `~`, and the menu bar script by name only. */
const shownArg = (home: string) => (a: string) =>
  a === MENUBAR_SCRIPT ? '(menu bar script)' : tildify(a, home)

function autostartPlanView(p: AutostartPlan, home: string) {
  return {
    action: p.action,
    changed: p.changed,
    path: tildify(p.path, home),
    ...(p.programArguments ? { programArguments: p.programArguments.map(shownArg(home)) } : {}),
    ...(p.blocked ? { blocked: p.blocked } : {}),
    // Only starts the agent again: the file stays as it is (on, current, but launchd let it go).
    ...(p.action === 'on' &&
    p.changed &&
    p.status.state === 'on' &&
    p.status.current &&
    p.status.loaded === false
      ? { restartOnly: true }
      : {}),
    status: autostartView(p.status, home),
  }
}

const PANEL_THEMES = ['system', 'light', 'dark'] as const
const PANEL_LANGUAGES = ['auto', 'en', 'zh'] as const

// One Update Check at a time per process, started by a state read when one is due (the cache also keeps a failed
// one from being tried again within the hour, though the page asks every 20 s).
let checking: Promise<unknown> | null = null

/**
 * The `update` part of the state. A Panel that may write starts an Update Check in the background when one is due;
 * a read-only one only shows what the cache holds.
 */
// WHY: pre-encode static SVG assets and ETags once to serve 304/Buffer responses with zero per-request hashing or encoding.
const STATIC_SVGS = {
  '/icon.svg': {
    body: Buffer.from(ICON_SVG, 'utf8'),
    etag: `"${createHash('sha256').update(ICON_SVG).digest('hex').slice(0, 16)}"`,
  },
  '/favicon.svg': {
    body: Buffer.from(FAVICON_SVG, 'utf8'),
    etag: `"${createHash('sha256').update(FAVICON_SVG).digest('hex').slice(0, 16)}"`,
  },
} as const
const NETWORK_GET_ROUTES = new Set([
  '/',
  '/index.html',
  '/favicon.svg',
  '/icon.svg',
  '/api/health',
  '/api/session',
])
const NETWORK_POST_ROUTES = new Set(['/api/network/diagnose', '/api/ask/prompt', '/api/ask'])
let shellSetupModMemo: Promise<typeof import('../core/shell-setup.ts')> | undefined
const shellSetupMod = () => (shellSetupModMemo ??= import('../core/shell-setup.ts'))

async function updateState(rt: Runtime, readOnly: boolean): Promise<PanelUpdate> {
  const current = packageVersion()
  const off = update.checksOffWhy(rt.env, rt.config)
  // WHY: cache file read and install-method check are independent; run them in parallel.
  const [cache, method] = await Promise.all([update.readUpdateCache(rt.paths), update.installMethod(rt.env)])
  if (!off && !readOnly && !checking && update.checkDue(cache, new Date()))
    checking = update.refreshUpdateCheck(rt.paths, rt.env).finally(() => {
      checking = null
    })
  const plan = cache.latest ? update.shownPlan(update.planFrom(method, current, cache.latest, rt.env)) : null
  const orcaMod = await import('../core/orca-plugin.ts')
  const [skillUpdate, orcaPluginUpdate, localSwitch] = await Promise.all([
    method.kind === 'local'
      ? Promise.resolve(null)
      : update.skillUpdatePlan(rt.paths.home, plan?.available ? plan.latest : current).catch(() => null),
    orcaMod
      .orcaPluginUpdatePlan(rt.paths.home, plan?.available ? plan.latest : current, rt.env, {
        packageDir: method.packageDir,
      })
      .catch(() => null),
    localSwitchState(rt, method),
  ])
  const orcaBehindCurrent =
    orcaPluginUpdate &&
    (orcaPluginUpdate.sourceMoved ||
      orcaMod.isOrcaPluginOutdated({ installed: true, version: orcaPluginUpdate.installed }, current))
      ? update.orcaPluginBehind({ ...orcaPluginUpdate, outdated: true })
      : null
  // WHY: catch up an outdated same-source Orca plugin in-process on writable Panel reads by default (ADR-0119).
  if (
    !off &&
    !readOnly &&
    !checking &&
    !(rt.config.update?.auto === true && plan?.available) &&
    method.kind !== 'local' &&
    update.orcaPluginAutoPending(cache, current, rt.config, orcaBehindCurrent, new Date())
  ) {
    checking = update
      .orcaPluginAutoSync(rt.paths, rt.env, rt.config, cache, current, new Date())
      .finally(() => {
        checking = null
      })
  }
  const orcaNotice =
    cache.orcaPlugin &&
    !cache.orcaPlugin.ok &&
    orcaPluginUpdate &&
    (orcaPluginUpdate.outdated || orcaPluginUpdate.sourceMoved)
      ? {
          status: cache.orcaPlugin.status,
          message: cache.orcaPlugin.message,
          ...(cache.orcaPlugin.command ? { command: cache.orcaPlugin.command } : {}),
          ...(cache.orcaPlugin.details ? { details: cache.orcaPlugin.details } : {}),
        }
      : undefined
  return {
    current,
    ...(cache.latest ? { latest: cache.latest } : {}),
    available: Boolean(plan?.available),
    ...(cache.checkedAt ? { checkedAt: cache.checkedAt } : {}),
    ...(off ? { checksOff: off.text, checksOffCode: off.code } : {}),
    auto: rt.config.update?.auto === true,
    method: update.shownMethod(method),
    ...(plan ? { command: plan.command, releaseNotes: plan.releaseNotes } : {}),
    canRun: Boolean(plan?.canRun),
    skill: SKILL_INSTALL,
    ...(skillUpdate ? { skillUpdate } : {}),
    ...(orcaPluginUpdate ? { orcaPluginUpdate } : {}),
    ...(orcaNotice ? { orcaPluginNotice: orcaNotice } : {}),
    ...localSwitch,
  }
}

// npm's global prefix, asked once per process: the page reads the state every 20 s and `npm prefix -g` takes a while.
let localDirsMemo: Promise<import('../core/local-build.ts').LocalDirs | null> | null = null
async function localDirsFor(rt: Runtime) {
  const lb = await import('../core/local-build.ts')
  localDirsMemo ??= lb.localDirs(rt.env).then((d) => {
    if (!d) localDirsMemo = null
    return d
  })
  return localDirsMemo
}
// An npm install knows its prefix; only a running Local Build needs npm asked where the global package is.
async function switchDirs(rt: Runtime, method: update.InstallMethod) {
  const lb = await import('../core/local-build.ts')
  return method.prefix ? { dev: lb.devDir(rt.env), prefix: method.prefix } : localDirsFor(rt)
}
async function localSwitchState(
  rt: Runtime,
  method: update.InstallMethod,
): Promise<{ localSwitch?: PanelUpdate['localSwitch'] }> {
  if (method.kind !== 'local' && method.kind !== 'npm') return {}
  try {
    const lb = await import('../core/local-build.ts')
    const d = await switchDirs(rt, method)
    if (!d) return {}
    const s = await lb.localStatus(d)
    return s.running === 'local' || (s.running === 'npm' && s.local) ? { localSwitch: s } : {}
  } catch {
    return {}
  }
}

/** One Family's "Best to use now" (spec §3.45). */
export interface PickNow {
  /** The Account `sideby next` would pick; null when none can be started now. */
  pick: string | null
  /** Whether any Account of the Family has Quota data; without any there is no pick. */
  hasQuota: boolean
  /** Why the pick goes first, as `handoffReason`. */
  reason?: 'expiring' | 'room' | 'tight' | 'unknown'
  /** The Live Sessions of the pick's login, Pick Records included, when any. */
  running?: number
  /** Why there is no pick: no Quota data, every signed-in Account has a window used up, or none is signed in. */
  why?: 'no-quota' | 'used-up' | 'signed-out'
  /** With `used-up`: the Account that comes back first. */
  earliestReset?: { ref: string; at: string }
}

/** The Live Sessions and Pick Records a pick counts (ADR-0083). */
export interface PickLoad {
  live: ReadonlyMap<string, number>
  picks: readonly PickRecord[]
}

/** The `handoff` map of the Panel state, from the statuses and Quota already read for the page. */
export function handoffByFamily(
  rt: Runtime,
  accounts: readonly PanelAccount[],
  now: Date,
  load?: PickLoad,
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [id, plan] of Object.entries(handoffPlans(rt, accounts, now, load))) out[id] = plan.pick!
  return out
}

/** The plan behind each pick of `handoffByFamily`, spread by Room per Session when `load` is given (ADR-0083). */
export function handoffPlans(
  rt: Runtime,
  accounts: readonly PanelAccount[],
  now: Date,
  load?: PickLoad,
): Record<string, HandoffPlan> {
  return nextPicks(familyPlans(rt, accounts, now, load))
}

/**
 * The plans that make a Next pick: a pick from Quota data, among two logins or more. Logins, not directories: a Same
 * Login group (spec §3.21) is one Quota, so it alone is no alternative.
 */
function nextPicks(all: Record<string, { plan: HandoffPlan; logins: number }>): Record<string, HandoffPlan> {
  const out: Record<string, HandoffPlan> = {}
  for (const [id, { plan, logins }] of Object.entries(all))
    if (logins >= 2 && plan.pick && plan.hasQuota) out[id] = plan
  return out
}

/**
 * `sideby next`'s plan for every Family with a Quota source and a signed-in or unknown Subscription Account read
 * already, with how many logins it has: the Next pick takes those with two or more, the "Best to use now" card
 * (spec §3.45) every one.
 */
export function familyPlans(
  rt: Runtime,
  accounts: readonly PanelAccount[],
  now: Date,
  load?: PickLoad,
): Record<string, { plan: HandoffPlan; logins: number }> {
  const out: Record<string, { plan: HandoffPlan; logins: number }> = {}
  for (const [id, f] of rt.families) {
    // An Account still being read has no Quota yet; it is neither a pick nor an alternative until it has.
    const list = accounts.filter(
      (a) => a.family === id && !a.pending && !isAccountDisabled(a, rt.disabled?.()),
    )
    const subs = list.filter((a) => a.kind === 'subscription')
    const logins = subs.filter((a, i) => !subs.slice(0, i).some((b) => a.sameLogin?.includes(b.ref))).length
    if (f.noHandoff || (!f.readQuota && !f.fetchQuota) || logins < 1) continue
    const quotaGroup = rt.quotaGroup?.(id) ?? f.defaultQuotaGroup
    const plan = planHandoff(
      id,
      list.map((a) => ({
        ref: a.ref,
        name: a.name,
        isMain: a.isMain,
        kind: a.kind,
        login: a.login ?? 'unknown',
        ...(a.loginProblem ? { loginProblem: a.loginProblem } : {}),
        quota: a.quota ?? { status: 'unavailable', reason: 'unrecognized' },
        ...(a.sameLogin ? { sameLogin: a.sameLogin } : {}),
        ...(load ? { liveSessions: load.live.get(a.ref) ?? 0 } : {}),
      })),
      now,
      // The same plan as `sideby next`: the same Takeover Limits, and past them the least used Account (a Last Resort).
      {
        limits: takeoverLimits(rt.handoffSettings().threshold),
        lastResort: true,
        ...(quotaGroup ? { quotaGroup } : {}),
        // Counted over every Account, also one still being read, so a Same Login partner's sessions count.
        ...(load ? { picks: load.picks, live: load.live } : {}),
      },
    )
    out[id] = { plan, logins }
  }
  return out
}

/** The "Best to use now" card's entry of a Family's plan (spec §3.45). */
export function pickNowOf(plan: HandoffPlan): PickNow {
  const chosen = plan.accounts.find((e) => e.ref === plan.pick)
  if (plan.pick && plan.hasQuota) {
    const reason: PickNow['reason'] =
      plan.reason ?? (plan.tight ? 'tight' : chosen?.state === 'unknown' ? 'unknown' : undefined)
    return {
      pick: plan.pick,
      hasQuota: true,
      ...(reason ? { reason } : {}),
      ...(chosen?.liveSessions ? { running: chosen.liveSessions } : {}),
    }
  }
  // No Subscription Account that can start (signed out, or its sign-in expired): signing in comes first.
  const subs = plan.accounts.filter((e) => e.kind === 'subscription')
  if (!subs.some((e) => e.state !== 'logged-out' && !blocked(e)))
    return { pick: null, hasQuota: plan.hasQuota, why: 'signed-out' }
  if (!plan.hasQuota) return { pick: null, hasQuota: false, why: 'no-quota' }
  return {
    pick: null,
    hasQuota: true,
    why: 'used-up',
    ...(plan.earliestReset ? { earliestReset: plan.earliestReset } : {}),
  }
}

class HttpError extends Error {
  readonly status: number
  /** Machine-readable reason the page acts on, such as `bad-token`. */
  readonly code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    if (code) this.code = code
  }
}

function normalizeBase(p: string | undefined): string {
  if (!p || p === '/') return ''
  const withSlash = p.startsWith('/') ? p : `/${p}`
  return withSlash.replace(/\/+$/, '')
}

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function sendRawJson(
  res: ServerResponse,
  status: number,
  data: string,
  extra: Record<string, string> = {},
): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extra,
  })
  res.end(data)
}

function send(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void {
  sendRawJson(res, status, JSON.stringify(body), extra)
}

function readBody(req: IncomingMessage): Promise<unknown> {
  const declared = Number(req.headers['content-length'])
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES)
    return Promise.reject(new HttpError(413, `request body over ${MAX_BODY_BYTES} bytes`))
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let failed = false
    req.on('data', (c: Buffer) => {
      if (failed) return
      size += c.length
      if (size > MAX_BODY_BYTES) {
        failed = true
        reject(new HttpError(413, `request body over ${MAX_BODY_BYTES} bytes`))
        return
      }
      chunks.push(c)
    })
    req.on('error', (err) => {
      if (!failed) reject(err)
    })
    req.on('end', () => {
      if (failed) return
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) return resolve({})
      try {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
          return reject(new HttpError(400, 'request body must be a JSON object'))
        resolve(parsed)
      } catch {
        reject(new HttpError(400, 'request body is not valid JSON'))
      }
    })
  })
}

// Session History (spec §3.33, ADR-0042): the page's filters, checked here, and the rows it gets with `~` paths and
// a Session Reference. The continue command stays as typed, so a paste works anywhere.
const HISTORY_SINCE = new Set(['today', '7d', '30d', 'all'])
const HISTORY_GROUPS = new Set(['project', 'category', 'account', 'family', 'day', 'none'])
type HistoryModule = typeof import('../core/history.ts')
type HistoryQueryIn = import('../core/history.ts').HistoryQuery
type HistorySessionOut = import('../core/history.ts').HistorySession

function historyQuery(body: Record<string, unknown>): HistoryQueryIn {
  const since = optString(body, 'since')
  if (since !== undefined && !HISTORY_SINCE.has(since))
    throw new HttpError(400, '"since" must be today, 7d, 30d or all')
  const num = (key: string, max: number): number | undefined => {
    const v = body[key]
    if (v === undefined || v === null) return undefined
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > max)
      throw new HttpError(400, `"${key}" must be a whole number from 0 to ${max}`)
    return v
  }
  const project = optString(body, 'project')
  const q: HistoryQueryIn = { scripts: optBool(body, 'scripts') }
  if (optBool(body, 'closed')) q.closed = true
  const words = optString(body, 'q')
  if (words !== undefined) q.q = words.slice(0, 200)
  if (project !== undefined) q.project = project
  const family = optString(body, 'family')
  if (family !== undefined) q.family = family
  const account = optString(body, 'account')
  if (account !== undefined) q.account = account
  if (since !== undefined) q.since = since as HistoryQueryIn['since']
  const limit = num('limit', 500)
  if (limit !== undefined) q.limit = Math.max(1, limit)
  const offset = num('offset', 1_000_000)
  if (offset !== undefined) q.offset = offset
  const group = optString(body, 'group')
  if (group !== undefined) {
    if (!HISTORY_GROUPS.has(group))
      throw new HttpError(400, '"group" must be project, category, account, family, day or none')
    q.group = group as HistoryQueryIn['group']
  }
  const category = optString(body, 'category')
  if (category !== undefined) q.category = category
  if (body.collapsed !== undefined) {
    const c = body.collapsed
    if (!Array.isArray(c) || c.length > 500 || c.some((k) => typeof k !== 'string' || k.length > 1024))
      throw new HttpError(400, '"collapsed" must be a list of at most 500 group keys')
    q.collapsed = c as string[]
  }
  return q
}

/** Project group keys go out with `~` like every path on the page, and come back the same way. */
const untildify = (p: string, home: string) => (p === '~' || p.startsWith('~/') ? home + p.slice(1) : p)

function historyView(s: HistorySessionOut, home: string): HistorySessionOut {
  return {
    ...s,
    cwd: tildify(s.cwd, home),
    project: tildify(s.project, home),
    transcript: tildify(s.transcript, home),
    reference: referenceText({
      accountLabel: s.accountLabel,
      sessionId: s.sessionId,
      title: s.title,
      cwd: s.cwd,
      transcript: s.transcript,
      guessed: false,
      resumeCommand: s.resumeCommand,
    }),
  }
}

/** A search of tool output the page started; it runs while the page polls it, and stops when asked or forgotten. */
interface ToolScan {
  ctrl: AbortController
  hits: HistorySessionOut[]
  done: number
  total: number
  finished: boolean
  error?: string
  /** When the page last asked; a scan nobody polls for TOOL_SCAN_IDLE_MS stops. */
  seen: number
}
const TOOL_SCAN_IDLE_MS = 15_000
const TOOL_SCAN_MAX_HITS = 100
/** The longest one scan of tool output runs, polled or not. */
const TOOL_SCAN_MAX_MS = 120_000

function optString(body: Record<string, unknown>, key: string): string | undefined {
  const v = body[key]
  if (v === undefined || v === null || v === '') return undefined
  if (typeof v !== 'string') throw new HttpError(400, `"${key}" must be a string`)
  return v
}

function optBool(body: Record<string, unknown>, key: string): boolean {
  const v = body[key]
  if (v === undefined || v === null) return false
  if (typeof v !== 'boolean') throw new HttpError(400, `"${key}" must be true or false`)
  return v
}

/** `/api/speed/*`: the family, the optional `accounts` refs and that family's setup. */
function speedRoute(body: Record<string, unknown>, rt: Runtime) {
  const family = optString(body, 'family')
  if (!family) throw new HttpError(400, '"family" is required')
  const v = body.accounts
  if (v !== undefined && v !== null && (!Array.isArray(v) || !v.every((x) => typeof x === 'string')))
    throw new HttpError(400, '"accounts" must be a list of account names')
  return { family, only: (v ?? undefined) as string[] | undefined, setup: rt.speedSetup(family) }
}

type Settled<T> = { value?: T; error?: string }

function settle<T>(p: Promise<T>): Promise<Settled<T>> {
  return p.then(
    (value) => ({ value }),
    (err) => ({ error: (err as Error).message }),
  )
}

/**
 * Starts the reads of one Account. `full` is its whole state. Usage parses session logs and can take far longer than
 * the rest on a cold start, so `quick()` gives the state without it (`usagePending`) once the rest is in, or null
 * while it is not.
 */
function accountState(
  rt: Runtime,
  account: Account,
  familyById: ReadonlyMap<string, FamilyInfo>,
  looking = false,
): { full: Promise<PanelAccount>; quick: () => Promise<PanelAccount> | null } {
  const status = settle(rt.status(account))
  // The kept answer of a Quota check shows now; a stale one is asked again behind it (spec §3.26).
  const quota = settle(rt.quota(account, { fetch: looking ? 'look-background' : 'background' }))
  const usage = settle(rt.usage(account))
  let restIn = false
  void Promise.all([status, quota]).then(() => {
    restIn = true
  })
  const build = async (u: Settled<UsageResult> | undefined): Promise<PanelAccount> => {
    const [s, q] = await Promise.all([status, quota])
    const errors = [s.error, q.error, u?.error].filter((e): e is string => e !== undefined)
    const fam = familyById.get(account.family)
    const base: PanelAccount = s.value ?? {
      ...account,
      familyTitle: fam?.title ?? account.family,
      hostInstalled: fam?.installed ?? false,
      login: 'unknown',
    }
    errors.push(...(s.value?.problems ?? []))
    let modelInfo: PanelAccount['modelInfo']
    if (rt.families.get(account.family)?.modelChoice) {
      const used = u?.value
      // Given even when empty: without it `accountModel` would wait for the usage itself.
      const last =
        used?.status === 'ok'
          ? {
              ...(used.lastModel ? { model: used.lastModel } : {}),
              ...(used.lastEffort ? { effort: used.lastEffort } : {}),
            }
          : {}
      try {
        const { ref: _r, family: _f, ...rest } = await accountModel(rt, account, last)
        modelInfo = rest
      } catch (err) {
        errors.push((err as Error).message)
      }
    }
    return {
      ...base,
      ...(modelInfo ? { modelInfo } : {}),
      ...(q.value ? { quota: q.value } : {}),
      ...(u?.value ? { usage: u.value } : {}),
      ...(u ? {} : { usagePending: true as const }),
      ...(errors.length ? { error: errors.join('; ') } : {}),
    }
  }
  return { full: usage.then(build), quick: () => (restIn ? build(undefined) : null) }
}

export type RemoteControlView = Omit<RemoteControlGroup, 'file'> & { file: string }

/** The model an advisor request asks for, and the Account it is limited to (a ref), checked. */
async function advisorBody(
  rt: Runtime,
  body: Record<string, unknown>,
): Promise<{ to: AdvisorChoice; account?: string }> {
  if (!isAdvisorChoice(body.to)) throw new HttpError(400, '"to" must be "fable", "opus", "sonnet" or "off"')
  const ref = optString(body, 'account')
  return ref ? { to: body.to, account: checkAdvisorAccount(await rt.resolve(ref)).ref } : { to: body.to }
}

function rcView(groups: readonly RemoteControlGroup[], home: string): RemoteControlView[] {
  return groups.map((g) => ({ ...g, file: tildify(g.file, home) }))
}

export type AdvisorView = AdvisorStatus

function advisorView(st: AdvisorStatus, home: string): AdvisorView {
  return {
    ...st,
    groups: st.groups.map((g) => ({
      ...g,
      file: tildify(g.file, home),
      ...(g.reason ? { reason: g.reason.split(home).join('~') } : {}),
    })),
  }
}

/**
 * How long one state waits for an Account's reads. A slower Account (a plugin reader that hangs, a Host that answers
 * late) is sent as pending, so it does not hold up every other row; its reads go on and the next state picks up the
 * answer. Mutable for tests only.
 */
export const readBudget = { ms: 2000, hungMs: 60_000 }
/** How long a state waits, once `readBudget` is over, for an Account's state without its usage. */
const QUICK_MS = 500
/** An answer kept longer than this is not used: the next state reads the Account again. */
const KEPT_MS = 30_000
type Reading = {
  promise: Promise<PanelAccount>
  quick: () => Promise<PanelAccount> | null
  started: number
  done?: { state: PanelAccount; at: number }
}
/**
 * Reads still going on, and the last complete state of each Account, by ref. One per Panel, since a Runtime may be
 * made anew for every request.
 */
type Readings = { going: Map<string, Reading>; last: Map<string, PanelAccount> }

/** Forgets every read and every last state: after a change, nothing read before it is shown. */
function clearReadings(r: Readings): void {
  r.going.clear()
  r.last.clear()
}

/** A read that began longer ago than this goes on after a file change: a cold first read can take a minute. */
const REREAD_MS = 5000
/**
 * After a file Quota lands in changed (spec §3.45): the next state reads again instead of using a read from before
 * the change. The last states stay, for slow rows meanwhile.
 */
function dropEarlyReadings(r: Readings, now: number): void {
  for (const [ref, reading] of r.going)
    if (reading.done || now - reading.started < REREAD_MS) r.going.delete(ref)
}

/**
 * The Account's state within `readBudget`. While its reads go on: its last complete state (`refreshing`), or else
 * the state without its usage once the rest is in (`usagePending`), or else a pending placeholder.
 */
async function timedAccountState(
  rt: Runtime,
  account: Account,
  familyById: ReadonlyMap<string, FamilyInfo>,
  readings: Readings,
  looking = false,
): Promise<PanelAccount> {
  const mine = readings.going
  const fam = familyById.get(account.family)
  const placeholder = async (extra: Partial<PanelAccount>): Promise<PanelAccount> => {
    // Its Same Login is known without the slow reads, so its rows stay grouped meanwhile.
    const sameLogin = await rt.sameLogin(account).catch(() => [] as string[])
    return {
      ...account,
      familyTitle: fam?.title ?? account.family,
      hostInstalled: fam?.installed ?? false,
      login: 'unknown',
      ...(sameLogin.length ? { sameLogin } : {}),
      ...extra,
    }
  }
  const last = (): PanelAccount | null => {
    const st = readings.last.get(account.ref)
    return st ? { ...st, refreshing: true } : null
  }
  // The state without usage still asks the model reader, which a plugin may make slow: it gets a short wait only.
  const partial = async (r: Reading): Promise<PanelAccount | null> => {
    const quick = r.quick()
    if (!quick) return null
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((done) => {
      timer = setTimeout(() => done(null), QUICK_MS)
    })
    try {
      return await Promise.race([quick.catch(() => null), late])
    } finally {
      clearTimeout(timer)
    }
  }
  let r = mine.get(account.ref)
  if (r?.done && Date.now() - r.done.at > KEPT_MS) r = undefined
  // A read still going after `readBudget.hungMs` has hung (a plugin reader, a Host that never answers). A first read
  // on a cold start can parse usage for longer than that: while the rest is in, it goes on.
  if (r && !r.done && Date.now() - r.started > readBudget.hungMs) {
    const early = last() ? null : await partial(r)
    if (early) return early
    // Dropped, so the next state starts a new read; this one shows the last state, or says what happened instead
    // of spinning on.
    mine.delete(account.ref)
    const shown = last()
    if (shown) return shown
    return placeholder({
      error: `reading this account took longer than ${Math.round(readBudget.hungMs / 1000)} s; refresh to try again`,
    })
  }
  if (!r) {
    const read = accountState(rt, account, familyById, looking)
    const fresh: Reading = { promise: read.full, quick: read.quick, started: Date.now() }
    fresh.promise.then(
      (state) => {
        fresh.done = { state, at: Date.now() }
        // Not a read a change has since dropped: its state is from before the change.
        if (mine.get(account.ref) === fresh) readings.last.set(account.ref, state)
      },
      () => undefined,
    )
    mine.set(account.ref, fresh)
    r = fresh
  }
  const reading = r
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), readBudget.ms)
  })
  let state: PanelAccount | null
  try {
    state = await Promise.race([reading.promise, late])
  } catch (err) {
    if (mine.get(account.ref) === reading) mine.delete(account.ref)
    return placeholder({ error: (err as Error).message })
  } finally {
    clearTimeout(timer)
  }
  if (state) {
    // Only this reading: another request may already have started a newer one.
    if (mine.get(account.ref) === reading) mine.delete(account.ref)
    return state
  }
  return last() ?? (await partial(reading)) ?? placeholder({ pending: true })
}

async function buildState(
  rt: Runtime,
  opts: {
    version: string
    build: string
    readOnly: boolean
    updates: boolean
    readings: Readings
    /** The user just opened the page or came back to it (ADR-0167). */
    looking?: boolean
    /** The Live Sessions now, as `liveKey`s, for spreading the Next pick (ADR-0083). */
    /** Null when they are not known in time: the Next pick is then left out rather than guessed. */
    live?: () => Promise<Set<string> | null>
    /** WHY: optional cached browserReport wrapper owned by the Panel handler to avoid re-scanning Chrome on every poll. */
    browser?: (rt: Runtime, accounts: readonly Account[]) => Promise<BrowserReport | undefined>
  },
): Promise<PanelState> {
  // WHY: attach no-op rejection handlers on early-started Promises so an early reject while awaiting accounts/families never becomes an unhandledRejection; Promise.all still propagates the error.
  const hush = <T>(p: Promise<T>): Promise<T> => {
    p.catch(() => {})
    return p
  }
  // Read alongside the Accounts, so waiting for it adds little.
  const liveNow = hush(opts.live?.() ?? Promise.resolve(new Set<string>()))
  const ctx = rt.readContext()
  // WHY: launch all account-independent reads concurrently at t=0 instead of serializing them behind account reads.
  const familiesP = rt.familyInfo()
  const accountsP = rt.accounts()
  const historyP = hush(rt.doctorHistory())
  const quotaSetupsP = hush(rt.quotaSetups())
  const remoteControlP = hush(rt.remoteControl())
  const advisorP = hush(rt.advisor())
  const updP = opts.updates
    ? updateState(rt, opts.readOnly).catch(() => undefined)
    : Promise.resolve(undefined)
  const appProfilesP = hush(listAppProfiles(rt))
  const pickRecordsP = hush(readPickRecords(rt.paths.stateDir, ctx.now))
  const shellP = hush(
    shellSetupMod().then(async ({ setupBlock, shellSetupStatus, userShell }) => {
      const shellSt = await shellSetupStatus(userShell(rt.env), ctx.home, rt.env, rt.config.shellInitFile)
      return { ...shellSt, rc: tildify(shellSt.rc, ctx.home), block: setupBlock(shellSt.shell) }
    }),
  )
  // The Panel's own status leaves out a `--unattended` session the server itself may run in: it shows the computer.
  const { SIDEBY_UNATTENDED: _uaEnv, ...panelEnv } = rt.env
  const unattendedP = (async (): Promise<PanelUnattendedStatus | undefined> => {
    let pendingList: readonly PendingDecision[] | undefined
    const st = await unattendedStatus({
      paths: rt.paths,
      families: [...rt.families.keys()],
      env: panelEnv,
      now: ctx.now,
      readOnly: opts.readOnly,
      probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
      onPending: (open) => {
        pendingList = open
      },
    })
    const ids = pendingList
      ? pendingList.map((d) => d.id)
      : (await listPendingDecisions(rt.paths.stateDir, { prune: false })).map((d) => d.id)
    return { ...st, pending: ids.length, pendingIds: ids }
  })().catch(() => undefined)

  const [families, accounts] = await Promise.all([familiesP, accountsP])
  const familyById = new Map(families.map((f) => [f.id, f]))
  const accountRefs = new Set(accounts.map((a) => a.ref))
  for (const map of [opts.readings.going, opts.readings.last])
    for (const ref of map.keys()) if (!accountRefs.has(ref)) map.delete(ref)
  // Asks in flight before the reads start: one that ends while they run may have left a row with the older numbers.
  const askingOf = () =>
    accounts
      .filter(
        (a) => !isAccountDisabled(a, rt.disabled?.()) && quotaAsking(rt.paths.stateDir, a.family, a.name),
      )
      .map((a) => a.ref)
  const askingBefore = askingOf()

  // WHY: launch all account-dependent reads concurrently with timedAccountState instead of serially afterwards.
  const networkP = accounts.some((a) => (GUARDED_FAMILIES as readonly string[]).includes(a.family))
    ? rt.networkStatus().catch(() => undefined)
    : Promise.resolve(undefined)
  // Desktop Apps (spec §3.20): one process listing for every Account, run alongside the per-Account reads.
  const statesP = withDesktopApps(
    rt,
    accounts,
    Promise.all(accounts.map((a) => timedAccountState(rt, a, familyById, opts.readings, opts.looking))),
  )
  const pickOffersP = Promise.all(
    families.map(async (f) => {
      const offer = await rt.pickSuggestion(f.id, accounts).catch(() => null)
      return offer && !offer.exists
        ? ([f.id, { name: offer.name, ...(offer.shadows ? { shadows: offer.shadows } : {}) }] as const)
        : null
    }),
  )
  const browserP = opts.browser
    ? opts.browser(rt, accounts)
    : browserReport(rt, accounts).catch(() => undefined)
  const trustP = panelTrust(rt, accounts).catch(() => undefined)
  const memoryP = panelMemory(rt, accounts).catch(() => undefined)
  const skillScopesP = panelSkillScopes(rt, accounts).catch(() => undefined)
  const speedP = accounts.some((a) => SPEED_FAMILIES.includes(a.family))
    ? rt.speedStatus(accounts).catch(() => undefined)
    : Promise.resolve(undefined)

  const [
    history,
    quotaSetups,
    remoteControl,
    advisor,
    upd,
    status,
    states,
    appProfiles,
    keys,
    pickRecords,
    offerPairs,
    shellSetup,
    browser,
    unattended,
    trust,
    memory,
    skillScopes,
    speed,
  ] = await Promise.all([
    historyP,
    quotaSetupsP,
    remoteControlP,
    advisorP,
    updP,
    networkP,
    statesP,
    appProfilesP,
    liveNow,
    pickRecordsP,
    pickOffersP,
    shellP,
    browserP,
    unattendedP,
    trustP,
    memoryP,
    skillScopesP,
    speedP,
  ])

  const health = healthByAccount(history)
  const network = status && { ...status, file: tildify(status.file, rt.paths.home) }
  const aliases = aliasesByAccount(aliasRefs(rt.config.aliases), accounts)
  // A Same Login is asked through one of its Accounts, so every Account of it is waiting for that answer.
  const askingNow = new Set([...askingBefore, ...askingOf()])
  const asking = states
    .filter((st) => askingNow.has(st.ref) || (st.sameLogin ?? []).some((r) => askingNow.has(r)))
    .map((st) => st.ref)
  const list = states.map((st): PanelAccount => {
    const h = health.get(st.ref)
    const names = aliases.get(st.ref)
    const withArgs = (names ?? [])
      .map((n) => [n, aliasArgs(rt.config.aliases?.[n])] as const)
      .filter(([, args]) => args.length)
    return {
      ...st,
      ...(h ? { health: h } : {}),
      ...(names ? { aliases: names } : {}),
      ...(withArgs.length ? { aliasArgs: Object.fromEntries(withArgs) } : {}),
    }
  })
  // The Next pick counts Live Sessions and Pick Records as `sideby next` does; it only reads them (ADR-0083).
  const live = new Map<string, number>()
  for (const key of keys ?? []) {
    const ref = key.slice(0, key.indexOf('\0'))
    live.set(ref, (live.get(ref) ?? 0) + 1)
  }
  // Unknown running sessions leave the Next pick out; the card ranks as if none ran, so it never reads "nothing".
  const load = keys ? { live, picks: pickRecords } : undefined
  const every = familyPlans(rt, list, ctx.now, load)
  const plans = keys ? nextPicks(every) : {}
  // A tool whose quota has only per-model windows (Antigravity CLI) never ranks by quota, so it gets no card.
  const pickNow = Object.fromEntries(
    Object.entries(every)
      .filter(
        ([f, { plan }]) => plan.hasQuota || !list.some((a) => a.family === f && a.quota?.status === 'ok'),
      )
      .map(([f, { plan }]) => [f, pickNowOf(plan)]),
  )
  const handoff = Object.fromEntries(Object.entries(plans).map(([f, p]) => [f, p.pick!]))
  const handoffRunning = Object.fromEntries(
    Object.entries(plans).flatMap(([f, p]) => {
      const n = p.accounts.find((e) => e.ref === p.pick)?.liveSessions ?? 0
      return n ? [[f, n]] : []
    }),
  )
  const handoffReason: NonNullable<PanelState['handoffReason']> = Object.fromEntries(
    Object.entries(plans).flatMap(([f, p]) => {
      const why: NonNullable<PanelState['handoffReason']>[string] | null =
        p.reason ??
        (p.tight ? 'tight' : p.accounts.find((e) => e.ref === p.pick)?.state === 'unknown' ? 'unknown' : null)
      return why ? [[f, why]] : []
    }),
  )
  const pickOffers: Record<string, { name: string | null; shadows?: string }> = {}
  for (const pair of offerPairs) if (pair) pickOffers[pair[0]] = pair[1]
  const showBrowser = browser && (browser.families.matched.length || browser.families.openOnly.length)
  const progress = accounts.some((a) => PROGRESS_FAMILIES.includes(a.family)) ? rt.progressView() : undefined
  const permissions = aiTaskPermissions(rt.config)
  return {
    schemaVersion: 1,
    version: opts.version,
    build: opts.build,
    readOnly: opts.readOnly,
    generatedAt: ctx.now.toISOString(),
    families: families.map((f) => {
      const def = rt.families.get(f.id)
      const logo = def?.logo
      const g = f.brokenBin ? { ...f, brokenBin: tildify(f.brokenBin, ctx.home) } : f
      return { ...g, ...(logo ? { logo } : {}), ...(def ? keyFacts(def, permissions) : {}) }
    }),
    ...(permissions === 'account' ? { aiTaskPermissions: 'account' as const } : {}),
    accounts: list,
    pluginErrors: rt.pluginErrors.map((e) => ({ where: e.where, message: e.message })),
    quotaSetups,
    ...(history ? { history } : {}),
    ...(rt.config.aliases ? { configAliases: aliasRefs(rt.config.aliases) } : {}),
    ...(rt.config.pickCommands ? { pickCommands: { ...rt.config.pickCommands } } : {}),
    editor: isEditor(rt.config.editor) ? rt.config.editor : 'system',
    ...(Object.keys(pickOffers).length ? { pickOffers } : {}),
    shellSetup,
    ...(Object.keys(handoff).length ? { handoff } : {}),
    ...(Object.keys(handoffRunning).length ? { handoffRunning } : {}),
    ...(Object.keys(handoffReason).length ? { handoffReason } : {}),
    ...(Object.keys(pickNow).length ? { pickNow } : {}),
    ...(remoteControl.length ? { remoteControl: rcView(remoteControl, ctx.home) } : {}),
    ...(advisor.groups.length ? { advisor: advisorView(advisor, ctx.home) } : {}),
    ...(appProfiles.length
      ? {
          appProfiles: appProfiles.map((p) =>
            p.appData ? { ...p, appData: tildify(p.appData, rt.paths.home) } : p,
          ),
        }
      : {}),
    autoHandoff: {
      settings: rt.handoffSettings(),
      starters: [...rt.families.values()]
        .filter((f) => f.handoff?.starts.length && HOOK_FAMILIES.includes(f.id))
        .map((f) => f.id),
      apiUndecided: apiUndecided(rt, accounts.filter((a) => a.kind === 'api').length),
    },
    ...(upd ? { update: upd } : {}),
    ...(showBrowser ? { browser } : {}),
    display: rt.displayOrder(),
    disabled: rt.disabled?.() ?? {},
    ...(asking.length ? { quotaAsking: asking } : {}),
    ...(rt.quotaChecks().length ? { quotaChecks: rt.quotaChecks() } : {}),
    ...(rt.config.panel && Object.keys(rt.config.panel).length ? { panel: rt.config.panel } : {}),
    ...(network ? { network } : {}),
    ...(unattended ? { unattended } : {}),
    ...(progress ? { progress } : {}),
    ...(trust ? { trust } : {}),
    ...(memory ? { memory } : {}),
    ...(skillScopes ? { skillScopes } : {}),
    ...(speed ? { speed } : {}),
  }
}

/** The Hosts whose Accounts make the Panel show its "Output speed" settings (spec §3.52). */
const SPEED_FAMILIES = ['claude', 'pi', 'grok']

/**
 * ADR-0106, ADR-0107: the Panel's view of Skill Scopes and `repoSkills` (spec §3.49, §3.50), from the config and the
 * names of each root's skill folders; undefined when nothing to show.
 */
async function panelSkillScopes(
  rt: Runtime,
  accounts: readonly Account[],
): Promise<{ scopes: SkillScope[]; repoSkills: (RepoLayer & { files?: PanelRepoFiles[] })[] } | undefined> {
  const { scopes, repoSkills, repoFiles } = await rt.skillScopes()
  if (
    !scopes.length &&
    !repoSkills.length &&
    !accounts.some((a) => SKILL_DELIVERIES.some((d) => d.family === a.family))
  )
    return undefined
  // ADR-0120: each root's repo-file Hosts, shown only where the user has an Account of that Host.
  const has = new Set(accounts.map((a) => a.family))
  return {
    scopes,
    repoSkills: repoSkills.map((r, i) => {
      const files = (repoFiles[i] ?? [])
        .filter((p): p is RepoFilesPlan => p !== null && has.has(p.family))
        .map((p) => panelRepoFiles(p))
      return files.length ? { ...r, files } : r
    }),
  }
}

/** ADR-0120: one repo-file Host in one repository, as the Panel shows it. */
interface PanelRepoFiles {
  family: string
  file: string
  applied: boolean
  checkouts: number
  /** Checkouts `apply` would write, update or remove. */
  due: number
  /** Checkouts holding a file sideby leaves alone (not its own, or a link). */
  left: number
}

function panelRepoFiles(p: RepoFilesPlan): PanelRepoFiles {
  return {
    family: p.family,
    file: p.file,
    applied: p.applied,
    checkouts: p.checkouts.length,
    due: p.checkouts.filter((c) => c.state === 'missing' || c.state === 'stale').length,
    left: p.checkouts.filter((c) => c.state === 'foreign' || c.state === 'unsafe').length,
  }
}

/** The Panel's view of Shared Project Memory (spec §3.44), or undefined when there is nothing to show. */
async function panelMemory(rt: Runtime, accounts: readonly Account[]): Promise<PanelMemory | undefined> {
  const st = await rt.memoryOverview()
  if (accounts.filter((a) => a.family === 'claude').length < 2 && !st.on && !st.folded.length)
    return undefined
  return { on: st.on, folded: st.folded.reduce((n, f) => n + f.files, 0) }
}

/** The Panel's view of carried trust (spec §3.43), or undefined when there is nothing to show. */
async function panelTrust(rt: Runtime, accounts: readonly Account[]): Promise<PanelTrust | undefined> {
  const st = await rt.trustStatus()
  if (accounts.filter((a) => a.family === 'claude').length < 2 && !st.on && !st.carried.length)
    return undefined
  return {
    on: st.on,
    carried: st.carried.map(({ key, ...x }) => ({ ...x, path: tildify(key, rt.paths.home) })),
  }
}

const SHELL_SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/
const shellArg = (v: string) => (SHELL_SAFE.test(v) ? v : `'${v.replaceAll("'", "'\\''")}'`)
/** A Session id a hook reported is text from the Host: only a plain one goes into a command. */
const SAFE_SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

/** The `undo` command a change printed, as the request the page sends for it. */
function undoRequest(undo: string | undefined): PanelUnattendedChange['undo'] {
  if (undo === 'sideby unattended off') return { route: '/api/unattended/off', body: {} }
  if (undo === 'sideby unattended on') return { route: '/api/unattended/on', body: {} }
  if (undo === 'sideby unattended pause off') return { route: '/api/unattended/pause', body: { off: true } }
  if (undo === 'sideby unattended pause') return { route: '/api/unattended/pause', body: {} }
  const pauseFor = undo?.startsWith('sideby unattended pause --for ') ? undo.slice(30) : undefined
  if (pauseFor) return { route: '/api/unattended/pause', body: { for: pauseFor } }
  const pauseUntil = undo?.startsWith('sideby unattended pause --until ') ? undo.slice(32) : undefined
  if (pauseUntil) return { route: '/api/unattended/pause', body: { until: pauseUntil } }
  const until = undo?.startsWith('sideby unattended on --until ') ? undo.slice(29) : undefined
  return until ? { route: '/api/unattended/on', body: { until } } : undefined
}

/** A status with the ids of the open Pending Decisions, read once more (read only: nothing is deleted here). */
async function withPendingIds(status: UnattendedStatus, stateDir: string): Promise<PanelUnattendedStatus> {
  const ids = (await listPendingDecisions(stateDir, { prune: false })).map((d) => d.id)
  return { ...status, pending: ids.length, pendingIds: ids }
}

async function panelChange(c: UnattendedChange, stateDir: string): Promise<PanelUnattendedChange> {
  const undo = undoRequest(c.undo)
  return { changed: c.changed, status: await withPendingIds(c.status, stateDir), ...(undo ? { undo } : {}) }
}

function panelHostEnv(rt: Runtime): Record<string, string | undefined> {
  const { SIDEBY_UNATTENDED: _uaEnv, ...rest } = rt.readContext().env
  return rest
}

async function unattendedView(
  rt: Runtime,
  readOnly: boolean,
  live: (rt: Runtime) => Promise<LiveSessionsResult>,
): Promise<PanelUnattended> {
  const families = [...rt.families.keys()]
  const [decisions, accounts] = await Promise.all([
    listPendingDecisions(rt.paths.stateDir, { prune: !readOnly, all: true }),
    rt.accounts(),
  ])
  const open = decisions.filter((d) => !d.doneAt)
  // WHY: run unattendedStatus (reusing pre-read open decisions), live session scan, and pendingOverview concurrently.
  const [status, running, overview] = await Promise.all([
    unattendedStatus({
      paths: rt.paths,
      families,
      env: panelHostEnv(rt),
      readOnly,
      probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
      pendingDecisions: open,
    }),
    open.some((d) => d.sessionId)
      ? live(rt)
          .then((r) => r.sessions)
          .catch(() => [] as LiveSession[])
      : Promise.resolve([] as LiveSession[]),
    // Each one's Project and whether the user replied in its session since (ADR-0078); a failure only leaves them out.
    pendingOverview({ decisions, accounts, stateDir: rt.paths.stateDir })
      .then(async (o) => {
        // The Pending Summary (ADR-0125) follows what this page shows; a read-only Panel writes nothing.
        if (!readOnly) await writePendingSummary(rt.paths.stateDir, summarize(o.rows, new Date()))
        return o
      })
      .catch(
        (): PendingOverview => ({
          rows: decisions.map((d) => ({
            ...d,
            project: '',
            projectName: '',
            state: d.doneAt ? 'done' : 'open',
          })),
          projects: [],
        }),
      ),
  ])
  const labels = accountLabels(rt, accounts)
  const runningById = new Map(running.map((s) => [s.sessionId, s]))
  const accountRefs = new Set(accounts.map((a) => a.ref))
  const home = rt.paths.home
  const shown = (d: PendingRow): PanelPendingDecision => {
    const label = d.account ? labels.get(d.account) : undefined
    const session = d.sessionId ? runningById.get(d.sessionId) : undefined
    const known = Boolean(d.account && accountRefs.has(d.account))
    const resume =
      d.sessionId && SAFE_SESSION_ID.test(d.sessionId) && known
        ? resumeCommandFor(d.family, d.account!, d.sessionId)
        : undefined
    return {
      ...d,
      project: d.project && tildify(d.project, home),
      ...(d.cwd ? { cwd: tildify(d.cwd, home) } : {}),
      ...(label ? { accountLabel: label } : {}),
      ...(session ? { live: { label: session.label, accountLabel: session.accountLabel } } : {}),
      ...(resume ? { resume: d.cwd ? `cd ${shellArg(d.cwd)} && ${resume}` : resume } : {}),
    }
  }
  return {
    status: { ...status, pending: open.length, pendingIds: open.map((d) => d.id) },
    projects: overview.projects
      .filter((p) => p.open + p.replied > 0)
      .map((p) => ({ ...p, project: p.project && tildify(p.project, home) })),
    pending: overview.rows.filter((d) => d.state !== 'done').map(shown),
    done: overview.rows
      .filter((d) => d.state === 'done')
      .sort((a, b) => Date.parse(b.doneAt!) - Date.parse(a.doneAt!))
      .map(shown),
  }
}

/** The `display` of a /api/display-order body: null, or string lists only; anything else is refused. */
function displayBody(body: Record<string, unknown>): DisplayConfig | undefined {
  const d = body.display
  if (d === null) return undefined
  const names = (v: unknown, what: string): string[] => {
    if (!Array.isArray(v) || !v.every((x) => typeof x === 'string' && x))
      throw new HttpError(400, `${what} must be a list of names`)
    return [...v]
  }
  if (!d || typeof d !== 'object' || Array.isArray(d))
    throw new HttpError(400, '"display" must be an object or null')
  const out: DisplayConfig = {}
  for (const [k, v] of Object.entries(d)) {
    if (k === 'families') out.families = names(v, '"families"')
    else if (k === 'hiddenFamilies') out.hiddenFamilies = names(v, '"hiddenFamilies"')
    else if (k === 'accounts') {
      if (!v || typeof v !== 'object' || Array.isArray(v))
        throw new HttpError(400, '"accounts" must be an object')
      out.accounts = Object.fromEntries(
        Object.entries(v).map(([f, list]) => [f, names(list, `"accounts.${f}"`)]),
      )
    } else if (k === 'pinned') {
      if (!v || typeof v !== 'object' || Array.isArray(v))
        throw new HttpError(400, '"pinned" must be an object')
      out.pinned = Object.fromEntries(Object.entries(v).map(([f, list]) => [f, names(list, `"pinned.${f}"`)]))
    } else if (k === 'hidden') {
      if (!v || typeof v !== 'object' || Array.isArray(v))
        throw new HttpError(400, '"hidden" must be an object')
      out.hidden = Object.fromEntries(Object.entries(v).map(([f, list]) => [f, names(list, `"hidden.${f}"`)]))
    } else throw new HttpError(400, `unknown key "${k}"`)
  }
  return out
}

/**
 * The `change` of a /api/handoff/configure body, with every field checked; unknown fields are refused. Null for a
 * single setting removes it, as the `undo` of an earlier answer asks.
 */
const HANDOFF_SINGLE_KEYS = new Set([
  'auto',
  'sameFamily',
  'otherFamilies',
  'api',
  'adaptive',
  'prepareAt',
  'threshold',
  'waitIfResetWithinMinutes',
  'countdownSeconds',
])

function handoffChange(body: Record<string, unknown>): HandoffChange {
  const c = body.change
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new HttpError(400, '"change" must be an object')
  const out: HandoffChange = {}
  for (const [k, v] of Object.entries(c)) {
    if (v === null && k !== 'familyOrder' && k !== 'crossOrganization' && k !== 'orders') {
      if (!HANDOFF_SINGLE_KEYS.has(k)) throw new HttpError(400, `unknown setting "${k}"`)
      ;(out as Record<string, unknown>)[k] = null
    } else if (
      k === 'auto' ||
      k === 'sameFamily' ||
      k === 'otherFamilies' ||
      k === 'api' ||
      k === 'adaptive'
    ) {
      if (typeof v !== 'boolean') throw new HttpError(400, `"${k}" must be true or false`)
      out[k] = v
    } else if (
      k === 'prepareAt' ||
      k === 'threshold' ||
      k === 'waitIfResetWithinMinutes' ||
      k === 'countdownSeconds'
    ) {
      if (!Number.isInteger(v) || (v as number) < 0) throw new HttpError(400, `"${k}" must be a whole number`)
      out[k] = v as number
    } else if (k === 'familyOrder' || k === 'crossOrganization') {
      if (!Array.isArray(v) || !v.every((n) => typeof n === 'string'))
        throw new HttpError(400, `"${k}" must be a list of names`)
      out[k] = [...v]
    } else if (k === 'orders') {
      if (
        !Array.isArray(v) ||
        !v.every(
          (o) =>
            o &&
            typeof o.family === 'string' &&
            Array.isArray(o.order) &&
            o.order.every((n: unknown) => typeof n === 'string'),
        )
      )
        throw new HttpError(400, '"orders" must be a list of { family, order: [account] }')
      out.orders = v.map((o) => ({ family: o.family, order: [...o.order] }))
    } else throw new HttpError(400, `unknown setting "${k}"`)
  }
  return out
}

/** The terminals for Settings and the confirm area: installed paths stay on the server. */
async function terminalsView(rt: Runtime) {
  const r = await terminals(rt)
  return {
    installed: r.installed.map((t) => t.id),
    preferred: r.preferred,
    guess: r.guess,
    orcaSurface: r.orcaSurface,
    custom: rt.config.terminal?.custom ?? null,
    terminals: r.terminals.map((t) => ({ id: t.id, name: t.name, installed: t.installed })),
  }
}

const AI_TASKS: readonly string[] = AI_TASK_KINDS

/** The `context` of an AI Task body (spec §3.28): only the strings and findings a Task Prompt shows. */
function askContext(body: Record<string, unknown>): AiTaskInput['context'] {
  return taskContext(body.context, (message) => new HttpError(400, message))
}

/** Task, text, context, language and account of an /api/ask body; unknown tasks are refused. */
function askInput(body: Record<string, unknown>): AiTaskInput {
  const task = optString(body, 'task') ?? 'free'
  if (!AI_TASKS.includes(task)) throw new HttpError(400, `"task" must be one of ${AI_TASKS.join(', ')}`)
  const text = optString(body, 'text')
  if (text && text.length > 8000)
    throw new HttpError(400, '"text" is too long; keep it under 8000 characters')
  const lang = optString(body, 'lang')
  if (lang && lang !== 'en' && lang !== 'zh') throw new HttpError(400, '"lang" must be "en" or "zh"')
  const account = optString(body, 'account')
  const terminal = optString(body, 'terminal')
  if (terminal && !TERMINALS.some((t) => t.id === terminal))
    throw new HttpError(400, 'unknown terminal; pick one from the list')
  const surface = optString(body, 'surface')
  if (surface && surface !== 'chat' && surface !== 'terminal')
    throw new HttpError(400, '"surface" must be "chat" or "terminal"')
  const context = askContext(body)
  const uploads = body.attachments
  if (
    uploads !== undefined &&
    !(
      Array.isArray(uploads) &&
      uploads.length <= MAX_ATTACHMENTS &&
      uploads.every((u) => typeof u === 'string' && /^[a-f0-9]{16}$/.test(u))
    )
  )
    throw new HttpError(400, `"attachments" must list at most ${MAX_ATTACHMENTS} upload ids`)
  return {
    ...(uploads?.length ? { uploads: uploads as string[] } : {}),
    task,
    ...(text ? { text } : {}),
    ...(context ? { context } : {}),
    ...(lang ? { lang } : {}),
    ...(account ? { account } : {}),
    ...(terminal ? { terminal } : {}),
    ...(surface ? { surface: surface as 'chat' | 'terminal' } : {}),
  }
}

/** A terminal open result as the page needs it: macOS refusing Automation gets its own flag (spec §3.28). */
function opened<T extends { opened: boolean; reason?: string }>(r: T): T & { automation: boolean } {
  return { ...r, automation: !r.opened && r.reason === 'automation-denied' }
}

/** The AI Task upload route; its body is a file, not a JSON object, so it sits outside the route table. */
const ATTACH_ROUTE = '/api/ask/attach'
/** The "Send to it" screenshot upload (spec §3.32 step 2): images only, each at most the image limit. */
const SEND_ATTACH_ROUTE = '/api/sessions/attach'
const IMAGE_ONLY = 'Only images can be sent to a session: add a PNG, JPEG, GIF or WebP screenshot.'
const IMAGE_TOO_BIG = `This image is over ${ATTACHMENT_LIMITS.image / 1024 / 1024} MB; send a smaller screenshot.`

/** Stops a stream once it passes `max` bytes, so a file that is no image cannot run on to the larger video limit. */
async function* capped(source: AsyncIterable<Uint8Array>, max: number, message: string) {
  let n = 0
  for await (const chunk of source) {
    n += chunk.length
    if (n > max) throw new HttpError(413, message)
    yield chunk
  }
}

/** The ids of staged uploads a request lists, checked as `/api/ask` checks them. */
function uploadIds(body: Record<string, unknown>): string[] {
  const ids = body.attachments
  if (ids === undefined) return []
  if (
    !Array.isArray(ids) ||
    ids.length > MAX_ATTACHMENTS ||
    !ids.every((u) => typeof u === 'string' && /^[a-f0-9]{16}$/.test(u))
  )
    throw new HttpError(400, `"attachments" must list at most ${MAX_ATTACHMENTS} upload ids`)
  return ids as string[]
}

/** A Message as the Panel returns it: its files with `~`. */
function messageView(m: MessageReceipt, home: string): MessageReceipt {
  return { ...m, file: tildify(m.file, home), attachments: m.attachments.map((a) => tildify(a, home)) }
}

/** Runs write requests one at a time; a few may wait, the rest are told to retry. */
function writeQueue() {
  let tail: Promise<unknown> = Promise.resolve()
  let inFlight = 0
  return <T>(fn: () => Promise<T>): Promise<T> => {
    if (inFlight > MAX_QUEUED_WRITES)
      return Promise.reject(new HttpError(409, 'another change is still running; try again in a moment'))
    inFlight++
    const run = tail.then(fn)
    tail = run.catch(() => undefined)
    return run.finally(() => {
      inFlight--
    })
  }
}

/** What the Theme dialog shows (spec §3.34); the config is read again, so a switch from the CLI shows at once. */
async function themesView(rt: Runtime, portal: ResolvedTheme) {
  const chosen = (await loadConfig(rt.paths.configFile).catch(() => rt.config)).panel?.colorTheme ?? NO_THEME
  const colors = await resolveColors(rt.paths, chosen)
  const portalColors = portal.light.length + portal.dark.length > 0
  // Inside a Portal, no Theme chosen means the Portal's colors: a card of their own, in use.
  const pageCard = portalColors
    ? [
        {
          id: NO_THEME,
          name: "This page's colors",
          source: 'portal',
          swatches: portalSwatches(portal),
          problems: [],
          warnings: [],
        },
      ]
    : []
  const listed = (await listThemes(rt.paths)).map((t) => ({
    id: t.id,
    name: t.name,
    ...(t.source === 'builtin' ? { nameZh: BUILTIN_THEMES.find((b) => b.id === t.id)?.name.zh } : {}),
    source: t.source,
    swatches: t.swatches,
    problems: t.problems,
    warnings: t.warnings,
  }))
  const page = chosen === NO_THEME && portalColors
  return {
    active: page ? NO_THEME : colors.id,
    chosen,
    adjusted: colors.adjusted,
    ...(colors.fallback ? { fallback: colors.fallback } : {}),
    portalColors,
    // The token CSS the page swaps in.
    css: tokenStyles(page ? portal : layerTheme(colors, portal)),
    themes: [...pageCard, ...listed],
  }
}

/** A Portal's own page, card, accent tint, main button and dark page, over the Default Theme's where it leaves one out. */
function portalSwatches(portal: ResolvedTheme): string[] {
  const value = (decls: string[], name: string) =>
    decls
      .findLast((d) => d.startsWith(`--${name}:`))
      ?.slice(name.length + 3)
      .trim()
  const sky = BUILTIN_THEMES.find((b) => b.id === DEFAULT_THEME_ID)?.swatches ?? []
  return [
    value(portal.light, 'bg') ?? sky[0],
    value(portal.light, 'accent-soft') ?? sky[1],
    value(portal.light, 'primary') ?? sky[2],
    value(portal.dark, 'bg') ?? sky[3],
  ].filter((c): c is string => typeof c === 'string')
}

/**
 * A Theme the user picked over the Portal's tokens (ADR-0050): its colors win over the Portal's, and what the Theme
 * does not name (font, sizes, header) stays the Portal's.
 */
function layerTheme(colors: ResolvedColors, portal: ResolvedTheme): ResolvedTheme {
  const own = resolveTheme({ light: colors.light, dark: colors.dark })
  return { ...portal, light: [...portal.light, ...own.light], dark: [...portal.dark, ...own.dark] }
}

export function createPanelHandler(opts: PanelHandlerOptions): PanelHandler {
  const basePath = normalizeBase(opts.basePath)
  const view = (opts as { [PANEL_VIEW]?: 'accounts' | 'network' })[PANEL_VIEW] ?? 'accounts'
  if (view !== 'accounts' && view !== 'network')
    throw new TypeError('panel view must be "accounts" or "network"')
  const allowed = new Set(opts.allowedHosts.map((h) => h.toLowerCase()))
  const readOnly = Boolean(opts.readOnly)
  const version = opts.version ?? PANEL_VERSION
  const build = buildId()
  const local = localBuild()
  const theme = resolveTheme(opts.theme)
  const lang = resolveLang(opts.lang)
  const updates = opts.updates !== false
  const ask = resolveBridge('ask', opts.ask)
  const openBridge = resolveBridge('open', opts.open)
  const token = randomBytes(32).toString('base64url')
  const healthJson = JSON.stringify({ app: 'sideby', version, build })
  const sessionJson = JSON.stringify({ token })
  const serial = writeQueue()
  const readings: Readings = { going: new Map(), last: new Map() }
  // WHY: coalesce strictly in-flight read runtimes and read responses so concurrent requests share one evaluation
  // without caching across sequential requests; any write invalidates all in-flight read slots immediately.
  let rtInFlight: Promise<Runtime> | null = null
  const inFlightReads = new Map<string, Promise<unknown>>()
  const coalesce = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const existing = inFlightReads.get(key) as Promise<T> | undefined
    if (existing) return existing
    const p = fn().finally(() => {
      if (inFlightReads.get(key) === p) inFlightReads.delete(key)
    })
    inFlightReads.set(key, p)
    return p
  }
  const getRuntime =
    typeof opts.runtime === 'function'
      ? (fresh = false): Promise<Runtime> => {
          if (fresh) return (opts.runtime as () => Promise<Runtime>)()
          if (!rtInFlight) {
            const p = (opts.runtime as () => Promise<Runtime>)().finally(() => {
              if (rtInFlight === p) rtInFlight = null
            })
            rtInFlight = p
          }
          return rtInFlight
        }
      : async () => opts.runtime as Runtime
  // WHY: Chrome LevelDB scanning is expensive and sign-ins rarely change between 20s polls; use 30s fresh / 60s SWR
  // keyed by browser config + account list and clear on any write.
  const BROWSER_FRESH_MS = 30_000
  const BROWSER_MAX_MS = 60_000
  let browserCache: {
    key: string
    at: number
    value?: BrowserReport
    inFlight?: Promise<BrowserReport | undefined>
  } | null = null
  const browserCached = (rt: Runtime, accounts: readonly Account[]): Promise<BrowserReport | undefined> => {
    if (rt.config.browser?.signIns !== true) return browserReport(rt, accounts).catch(() => undefined)
    const key = `${JSON.stringify(rt.config.browser ?? null)}\0${accounts.map((a) => `${a.ref}:${a.kind}`).join(',')}`
    const now = Date.now()
    if (browserCache && browserCache.key === key) {
      const age = now - browserCache.at
      if (browserCache.value && age < BROWSER_FRESH_MS) return Promise.resolve(browserCache.value)
      if (browserCache.value && age < BROWSER_MAX_MS) {
        if (!browserCache.inFlight) {
          const entry = browserCache
          entry.inFlight = browserReport(rt, accounts)
            .then((v) => {
              if (v.unreadable && browserCache === entry) browserCache = null
              else if (browserCache === entry) {
                entry.value = v
                entry.at = Date.now()
              }
              return v
            })
            .catch(() => entry.value)
            .finally(() => {
              entry.inFlight = undefined
            })
        }
        return Promise.resolve(browserCache.value)
      }
      if (browserCache.inFlight) return browserCache.inFlight
    }
    const entry: NonNullable<typeof browserCache> = { key, at: now }
    const p = browserReport(rt, accounts)
      .then((v) => {
        // WHY: a failed read is asked again at once, so "Try again" shows the browser users as soon as access is given.
        if (v.unreadable && browserCache === entry) browserCache = null
        else if (browserCache === entry) {
          entry.value = v
          entry.at = Date.now()
        }
        return v
      })
      .catch(() => undefined)
      .finally(() => {
        entry.inFlight = undefined
      })
    entry.inFlight = p
    browserCache = entry
    return p
  }
  // WHY: sequential requests create a fresh Runtime via opts.runtime(), which would otherwise drop categoryReader's 60s
  // memo and re-invoke category plugins on every /api/history/projects or group=category request.
  const CATEGORIES_FRESH_MS = 60_000
  const CATEGORIES_MAX_MS = 300_000
  let categoriesCache: {
    owner: string
    asked: Set<string>
    at: number
    value?: ProjectCategories
    inFlight?: Promise<ProjectCategories | undefined>
  } | null = null
  const categoriesCached = (rt: Runtime, projects: string[]): Promise<ProjectCategories | undefined> => {
    const owner = rt.projectCategoriesFrom
    if (!owner) return Promise.resolve(undefined)
    const list = [...new Set(projects.filter(Boolean))].sort()
    const now = Date.now()
    const covers = (c: NonNullable<typeof categoriesCache>) =>
      c.owner === owner && list.every((p) => c.asked.has(p))
    if (categoriesCache && covers(categoriesCache)) {
      const age = now - categoriesCache.at
      if (categoriesCache.value && age < CATEGORIES_FRESH_MS) return Promise.resolve(categoriesCache.value)
      if (categoriesCache.value && age < CATEGORIES_MAX_MS) {
        if (!categoriesCache.inFlight) {
          const entry = categoriesCache
          entry.inFlight = rt
            .projectCategories([...entry.asked])
            .then((v) => {
              if (categoriesCache === entry && v && !v.problem) {
                entry.value = v
                entry.at = Date.now()
              }
              return v
            })
            .catch(() => entry.value)
            .finally(() => {
              entry.inFlight = undefined
            })
        }
        return Promise.resolve(categoriesCache.value)
      }
      if (categoriesCache.inFlight) return categoriesCache.inFlight
    }
    const merged =
      categoriesCache && categoriesCache.owner === owner
        ? [...new Set([...categoriesCache.asked, ...list])].sort()
        : list
    const asked = new Set(merged)
    const entry: NonNullable<typeof categoriesCache> = { owner, asked, at: now }
    const p = rt
      .projectCategories(merged)
      .then((v) => {
        if (categoriesCache === entry && v && !v.problem) {
          entry.value = v
          entry.at = Date.now()
        } else if (categoriesCache === entry) {
          categoriesCache = null
        }
        return v
      })
      .catch(() => {
        if (categoriesCache === entry) categoriesCache = null
        return undefined
      })
      .finally(() => {
        entry.inFlight = undefined
      })
    entry.inFlight = p
    categoriesCache = entry
    return p
  }
  const categoriesLookupFor = (rt: Runtime) =>
    rt.projectCategoriesFrom ? (projects: string[]) => categoriesCached(rt, projects) : undefined
  const invalidateReads = () => {
    rtInFlight = null
    inFlightReads.clear()
    browserCache = null
    categoriesCache = null
    clearReadings(readings)
  }
  // Recent facts this server actually returned, keyed by their complete redacted serialization. Client-supplied
  // diagnosis text is only a lookup key: arbitrary instructions never become a fixed AI Task prompt.
  const networkFacts = new Map<string, readonly string[]>()
  const rememberNetworkFacts = (diagnosis: Awaited<ReturnType<Runtime['networkDiagnose']>>) => {
    const facts = networkDiagnoseTaskFacts(diagnosis)
    const key = JSON.stringify(facts)
    networkFacts.delete(key)
    networkFacts.set(key, facts)
    while (networkFacts.size > 8) networkFacts.delete(networkFacts.keys().next().value!)
    return diagnosis
  }
  const actualAskPrompt = async (rt: Runtime, input: AiTaskInput) => {
    if (view === 'network') {
      const supplied = input.context?.networkDiagnose
      const facts = supplied && networkFacts.get(JSON.stringify(supplied))
      if (!facts)
        throw new HttpError(
          400,
          'Run the Network diagnosis again and use its current redacted facts; nothing was opened.',
          'network-facts-mismatch',
        )
      input = { ...input, context: { ...input.context, networkDiagnose: facts } }
    }
    return promptForTask(rt, input, await previewAttachments(rt, input))
  }
  // Quota files watched while a page asks (spec §3.45, ADR-0084).
  const changes = createChangeFeed({
    dirs: async () => {
      const rt = await getRuntime()
      return [stateQuotaDir(rt.paths.stateDir), ...quotaWatchDirs(await rt.accounts())]
    },
    onChange: () => {
      inFlightReads.delete('state')
      dropEarlyReadings(readings, Date.now())
    },
  })
  const sessionsSource = (opts as { [LIVE_SESSIONS_SOURCE]?: LiveSessionsSource })[LIVE_SESSIONS_SOURCE]
  // ADR-0133: a Panel that may not write remembers what it saw in this process only.
  const listOwn = async (
    rt: Runtime,
    o?: Parameters<typeof listLiveSessions>[1],
  ): Promise<LiveSessionsResult> => {
    const startedAt = Date.now()
    if (!opts.readOnly) return listAndRecordSessions(rt, o)
    const listed = { ...(await listLiveSessions(rt, o)), startedAt }
    await closedAsOf(rt.paths.stateDir, listed, startedAt)
    return listed
  }
  const liveSessions = sessionsSource?.list ?? listOwn
  // A change from this page can end a stretch of Unattended Mode: the plugins hear of it now, as after the CLI. The
  // answer waits for that (two small reads when nothing ended), but at most 1 s; a slower plugin finishes on its own.
  const noticeUnattendedEnd = (rt: Runtime) =>
    Promise.race([
      checkUnattendedEnded(rt.paths, async (ctx) => void (await rt.unattendedEnded(ctx))),
      new Promise<void>((resolve) => setTimeout(resolve, 1000).unref()),
    ])
  const copyText = sessionsSource?.copyText ?? sessionCopyText
  // WHY: reuse one systemOrca instance per Runtime env inside this handler so Sessions polling and tab switching share caches.
  let cachedOrca: { env: Env; deps: OrcaDeps } | undefined
  const orcaOf = (rt: Runtime) => {
    if (sessionsSource?.orca) return sessionsSource.orca
    if (!cachedOrca || cachedOrca.env !== rt.env) cachedOrca = { env: rt.env, deps: systemOrca(rt.env) }
    return cachedOrca.deps
  }
  // WHY: `orca agent launch` may create a terminal and start the agent before it answers; 5 s is too short.
  const launchOrcaOf = (rt: Runtime) => sessionsSource?.orca ?? systemOrca(rt.env, { timeoutMs: 120_000 })
  // One-time confirmations for Orca Launch Link pages (spec §3.55, ADR-0114): issued with each page, bound to its
  // link, used up by one POST. They add to the Panel token; they never replace it.
  const confirmations = new Map<string, { id: string; at: number }>()
  const CONFIRM_MS = 60 * 60 * 1000
  const issueConfirm = (id: string) => {
    const now = Date.now()
    for (const [k, v] of confirmations) if (now - v.at > CONFIRM_MS) confirmations.delete(k)
    while (confirmations.size >= 64) confirmations.delete(confirmations.keys().next().value!)
    const value = randomBytes(24).toString('base64url')
    confirmations.set(value, { id, at: now })
    return value
  }
  const takeConfirm = (value: string, id: string) => {
    const found = confirmations.get(value)
    confirmations.delete(value)
    return !!found && found.id === id && Date.now() - found.at <= CONFIRM_MS
  }
  const sendTo = sessionsSource?.send ?? sendMessage
  const messages = sessionsSource?.messages ?? listMessages
  // Session History loads node:sqlite only when the page first asks for it.
  let historyMod: Promise<HistoryModule> | undefined
  const history = () => (historyMod ??= import('../core/history.ts'))
  // WHY: keep initial /api/history fast on cold starts; fast mocks still resolve within 20ms while real live scans stream in via liveMark.
  const LIVE_FIRST_MS = 20
  // How long the page state waits for the first list of running sessions before it leaves the Next pick out.
  const LIVE_STATE_MS = 3_000
  // `complete`: the running programs were listed and every Account read in time, so a count of none means none. One
  // Account whose files cannot be read does not make it incomplete, or one broken folder would hide every Next pick.
  type LiveScan = { ids: Set<string>; complete: boolean; listed?: LiveSessionsResult }
  let liveMark: { at: number; ids: Promise<LiveScan>; last?: LiveScan } | undefined
  // Which Sessions run now, for the "running" mark of History rows: read at most every 5 s, given 3 s. A search
  // never waits for that list once one is known: it answers with the last one while a fresh one is read, and waits
  // at most LIVE_FIRST_MS for the very first.
  const liveRead = (rt: Runtime, maxAgeMs = 5_000) => {
    if (!liveMark || Date.now() - liveMark.at > maxAgeMs) {
      const ids = (sessionsSource?.list ? sessionsSource.list(rt) : listOwn(rt, { deadlineMs: 3_000 }))
        .then(
          (r): LiveScan => ({
            ids: new Set(r.sessions.map((x) => liveKey(x.account, x.sessionId))),
            complete: !r.partial,
            listed: r as LiveSessionsResult,
          }),
        )
        .catch((): LiveScan => ({ ids: new Set(), complete: false }))
      const last = liveMark?.last
      liveMark = { at: Date.now(), ids, ...(last ? { last } : {}) }
      const mark = liveMark
      void ids.then((v) => {
        mark.last = v
      })
    }
    return liveMark
  }
  // The last complete list known, else the one being read, given `waitMs`; past that the last list, even an
  // incomplete one, or `late` when there is none.
  const liveWithin = async <L>(rt: Runtime, waitMs: number, late: L): Promise<LiveScan | L> => {
    const mark = liveRead(rt)
    if (mark.last?.complete) return mark.last
    let timer: NodeJS.Timeout | undefined
    const gave = new Promise<LiveScan | L>((r) => {
      timer = setTimeout(() => r(mark.last ?? late), waitMs)
    })
    try {
      return await Promise.race([mark.ids, gave])
    } finally {
      clearTimeout(timer)
    }
  }
  const liveIds = async (rt: Runtime): Promise<Set<string>> =>
    (await liveWithin(rt, LIVE_FIRST_MS, null))?.ids ?? new Set<string>()
  // ADR-0133: what was closed a moment ago is what the user looks for, so a list of closed ones waits for a listing.
  const listedNow = async (rt: Runtime): Promise<LiveSessionsResult> => {
    const { listed } = await liveRead(rt, 1_000).ids
    if (!listed) throw new HttpError(503, 'could not list the running sessions; refresh to try again')
    return listed
  }
  const sideChats = sideChatRoutes({
    runtime: () => getRuntime(),
    readOnly,
    // WHY: Only a complete list from the last seconds: with an older one, a session that just started is not found.
    live: () =>
      liveMark?.last?.complete && Date.now() - liveMark.at < 10_000
        ? liveMark.last.listed?.sessions
        : undefined,
  })
  const toolScans = new Map<string, ToolScan>()
  const dropIdleScans = () => {
    for (const [id, scan] of toolScans)
      if (Date.now() - scan.seen > TOOL_SCAN_IDLE_MS) {
        scan.ctrl.abort()
        toolScans.delete(id)
      }
  }

  // Every route declares whether a request writes files. `writes` defaults to true, so a route that forgets
  // to declare it is refused by a read-only Panel instead of slipping through.
  interface Route {
    writes?: (body: Record<string, unknown>) => boolean
    /** False runs it beside the write queue: a slow read or a probe must not hold other changes back. */
    queued?: boolean
    /** `came`: when the request arrived, before its body was read (ADR-0163). */
    run(body: Record<string, unknown>, gone: AbortSignal, came: number): Promise<unknown>
  }
  /**
   * A change of one key in Claude's settings files that the page showed file by file before the user confirmed
   * (Remote Control, spec §3.22; receiving Messages, ADR-0045). Without `confirm` it writes nothing and names the
   * files; with it, `files` must be exactly the files the page showed, or nothing is written and `changedSince` says
   * so, because a file the user never saw in the preview must not change. Where what a file holds decides what the
   * write does (Advisor: whether `env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` goes too), `shown` names that part of a
   * group: the page sends the groups it showed as `groups`, and a file whose part differs now refuses the same way.
   * Remote Control and receiving Messages need none: they write one fixed value, whatever the file held. Undo passes
   * no `todo`: it only puts back what sideby wrote, only while the file still holds that (spec §3.22), and its toast
   * runs before the page has read the new state.
   */
  const previewedChange = <G extends { file: string }>(change: {
    todo?: (rt: Runtime, body: Record<string, unknown>) => Promise<readonly G[]>
    shown?: (g: Partial<G>) => unknown
    /** `checked`: the groups of `todo` that matched the preview, with their real paths, for a check under the lock. */
    apply: (
      rt: Runtime,
      body: Record<string, unknown>,
      checked?: readonly G[],
    ) => Promise<{ ok: boolean; message: string; results: { file: string }[] }>
  }): Route => ({
    writes: (body) => body.confirm === true,
    async run(body) {
      const rt = await getRuntime()
      const home = rt.paths.home
      const raw = change.todo ? await change.todo(rt, body) : undefined
      const todo = raw?.map((g) => ({ ...g, file: tildify(g.file, home) }))
      const files = todo?.map((g) => g.file)
      if (!optBool(body, 'confirm')) return { applied: false, ...(files ? { files } : {}) }
      if (todo && files) {
        const saw = body.files
        const same = Array.isArray(saw) && saw.length === files.length && files.every((f) => saw.includes(f))
        if (!same) return { applied: false, changedSince: true, files }
        const shown = change.shown
        if (shown) {
          const seen = (Array.isArray(body.groups) ? body.groups : []).filter(
            (x): x is Partial<G> => typeof x === 'object' && x !== null && !Array.isArray(x),
          )
          const key = (g: Partial<G>) => JSON.stringify(shown(g) ?? null)
          const alike = todo.every((g) => {
            const s = seen.find((x) => x.file === g.file)
            return s !== undefined && key(s) === key(g)
          })
          if (!alike) return { applied: false, changedSince: true, files }
        }
      }
      const r = await change.apply(rt, body, raw)
      return { ...r, applied: true, results: r.results.map((x) => ({ ...x, file: tildify(x.file, home) })) }
    },
  })
  /** The switch of one LaunchAgent sideby writes: the Panel's login item or the Menu Bar Item. */
  const loginItemRoute = (agent: LoginAgent): Route => ({
    writes: (body) => body.confirm === true,
    async run(body) {
      if (typeof body.on !== 'boolean') throw new HttpError(400, '"on" must be true or false')
      const rt = await getRuntime()
      const ctx = autostartCtx(rt)
      const home = rt.paths.home
      const plan = await planAutostart(ctx, body.on ? 'on' : 'off', agent)
      const shown = autostartPlanView(plan, home)
      if (!optBool(body, 'confirm') || plan.blocked) return { plan: shown, applied: false }
      const saw = body.programArguments
      const want = shown.programArguments ?? []
      if (
        plan.action === 'on' &&
        (!Array.isArray(saw) || saw.length !== want.length || saw.some((x, i) => x !== want[i]))
      )
        return { plan: shown, applied: false, changedSince: true }
      const r = await applyAutostart(ctx, plan, agent)
      return {
        applied: true,
        changed: r.changed,
        loaded: r.loaded,
        ...(r.note ? { note: r.note.split(home).join('~') } : {}),
        status: await loginItemView(rt, agent),
      }
    },
  })
  const checkNetworkAsk = (body: Record<string, unknown>, confirmed = false) => {
    if (view !== 'network') return
    if (body.task !== 'network-diagnose')
      throw new HttpError(400, 'the Network Panel only runs its fixed diagnosis task')
    const allowed = ['task', 'lang', 'context', ...(confirmed ? ['confirmedPrompt'] : [])]
    if (Object.keys(body).some((k) => !allowed.includes(k)))
      throw new HttpError(
        400,
        confirmed
          ? 'the fixed network diagnosis accepts only task, lang, diagnostic context and confirmedPrompt'
          : 'the fixed network diagnosis accepts only task, lang and diagnostic context',
      )
    if (confirmed && (typeof body.confirmedPrompt !== 'string' || !body.confirmedPrompt.trim()))
      throw new HttpError(
        400,
        'Preview again and send the exact prompt as confirmedPrompt; nothing was opened.',
        'network-prompt-required',
      )
    const context = body.context
    if (!context || typeof context !== 'object' || Array.isArray(context))
      throw new HttpError(400, 'the fixed network diagnosis requires its diagnostic context')
    if (Object.keys(context).some((k) => !['networkDiagnose', 'version'].includes(k)))
      throw new HttpError(400, 'the fixed network diagnosis accepts only networkDiagnose and version facts')
    if (!Array.isArray((context as Record<string, unknown>).networkDiagnose))
      throw new HttpError(400, 'the fixed network diagnosis requires networkDiagnose facts')
  }
  const routes: Record<string, Route> = {
    ...sideChats.routes,
    // Orca Launch Links (spec §3.55, ADR-0114): the confirmation page's button. Origin, Host, the Panel token and
    // read-only are checked before this runs; the one-time confirmation is checked here.
    '/api/orca/launch': {
      queued: false,
      async run(body) {
        const id = optString(body, 'id')
        const confirm = optString(body, 'confirm')
        if (!id || !confirm) throw new HttpError(400, '"id" and "confirm" are required')
        if (!takeConfirm(confirm, id))
          throw new HttpError(
            403,
            'This confirmation is used or too old; reload the page and confirm again.',
            'bad-confirm',
          )
        const rt = await getRuntime()
        const found = await readLaunchLink(rt.paths.stateDir, id)
        if (found.state !== 'ok')
          throw new HttpError(
            found.state === 'expired' ? 410 : 404,
            found.state === 'expired'
              ? 'This link has expired; nothing was started.'
              : 'This link is unknown here.',
            found.state,
          )
        const next = issueConfirm(id)
        // ADR-0115: what runs comes from the stored link, never from the request. Showing a terminal is idempotent,
        // so it has no guard window.
        if (found.link.action === 'switch') {
          try {
            const result = await runSwitch(orcaOf(rt).run, () => orcaToFront(depsFor(rt)), found.link)
            return { ...result, next }
          } catch (err) {
            if (!(err instanceof UserError)) throw err
            return { switched: false, error: err.message, ...(err.code ? { code: err.code } : {}), next }
          }
        }
        // WHY: the page starts the agent as soon as it opens, so a reload or a second click on the card button
        // within the guard window would start a duplicate; the person asks for another with "force".
        if (body.force !== true && launchedRecently(found.link))
          return { launched: false, code: 'recent', at: found.link.lastLaunchedAt, next }
        try {
          const result = await runLaunch(launchOrcaOf(rt).run, found.link)
          await markLaunched(rt.paths.stateDir, found.link).catch(() => {})
          return { ...result, next }
        } catch (err) {
          if (!(err instanceof UserError)) throw err
          return { launched: false, error: err.message, ...(err.code ? { code: err.code } : {}), next }
        }
      },
    },
    // AI Tasks (spec §3.28, ADR-0027).
    // Frees a staged upload the person removed from the dialog, so it stops counting toward the staging limit.
    '/api/ask/attach/remove': {
      async run(body) {
        const ids = body.ids
        if (!Array.isArray(ids) || ids.length > MAX_ATTACHMENTS || ids.some((x) => typeof x !== 'string'))
          throw new HttpError(400, `"ids" must be a list of at most ${MAX_ATTACHMENTS} upload ids`)
        const rt = await getRuntime()
        return { removed: await removeStaged(rt.paths, ids as string[]) }
      },
    },
    // The prompt and the account it would use, read only: for the confirm area, the copy fallback and the read-only
    // Panel.
    '/api/ask/prompt': {
      writes: () => false,
      queued: false,
      async run(body) {
        checkNetworkAsk(body)
        const input = askInput(body)
        const rt = await getRuntime()
        const { prompt, removedSecrets } = await actualAskPrompt(rt, input)
        const pick = await pickTaskAccount(rt, input)
        return {
          prompt,
          removedSecrets,
          ...(view === 'network'
            ? {}
            : {
                account: 'account' in pick ? pick.account.ref : null,
                ...('reason' in pick ? { reason: pick.reason } : {}),
              }),
        }
      },
    },
    // Writes the task file and opens the terminal. An account the person picked, API ones too, is kept as `ask.account`.
    '/api/ask': {
      async run(body) {
        checkNetworkAsk(body, true)
        const input = askInput(body)
        const rt = await getRuntime()
        if (view === 'network') {
          const actual = await actualAskPrompt(rt, input)
          if (actual.prompt !== body.confirmedPrompt)
            throw new HttpError(
              400,
              'The network diagnosis prompt changed. Preview again and confirm the exact new prompt; nothing was opened.',
              'network-prompt-mismatch',
            )
          // Write the exact server-generated prompt that was compared above; do not generate it again after an await.
          const result = opened(
            await openPromptTask(
              rt,
              { ...input, terminal: 'orca', remember: false },
              { taskId: newTaskId(), ...actual, attachments: [] },
            ),
          )
          const {
            account: _account,
            orcaSessionId: _oid,
            ...withoutAccount
          } = result as typeof result & {
            orcaSessionId?: string
          }
          return withoutAccount
        }
        const res = opened(
          await startAiTask(rt, {
            ...input,
            remember: Boolean(input.account || input.terminal || input.surface),
          }),
        )
        const { orcaSessionId: _oid, ...safe } = res as typeof res & { orcaSessionId?: string }
        return safe
      },
    },
    // Runs `sideby login <ref>` in the person's terminal; no AI is involved (spec §3.28 "登录").
    '/api/login': {
      async run(body) {
        const account = optString(body, 'account')
        if (!account) throw new HttpError(400, '"account" is required')
        return opened(await openLoginInTerminal(await getRuntime(), account))
      },
    },
    // The key box: writes one variable of an API Account's proxy.env. The value is never returned or logged.
    '/api/key': {
      async run(body) {
        const account = optString(body, 'account')
        if (!account) throw new HttpError(400, '"account" is required')
        const value = body.value
        if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, 'enter the key')
        const name = optString(body, 'var')
        if (name !== undefined && !SECRET_VAR_NAME.test(name))
          throw new HttpError(400, 'use an uppercase variable name such as API_KEY')
        const rt = await getRuntime()
        const found = await rt.resolve(account)
        const family = rt.families.get(found.family)
        if (!family) throw new HttpError(400, 'unknown family')
        if (found.kind !== 'api' && family.secretFileMeansApi !== false)
          throw new UserError(
            'This is a subscription account; sign in instead, or create an API account in New account.',
          )
        const v = name ?? secretVarFor(family)
        const { join } = await import('node:path')
        const r = await setSecret(found.secretFile ?? join(found.dir, 'proxy.env'), v, value.trim())
        return { account: found.ref, var: v, written: true, path: tildify(r.path, rt.paths.home) }
      },
    },
    // `sideby try`: the page has said it spends a few tokens. It starts a program, so it is a write; it runs beside
    // the queue because the Host may take up to a minute.
    '/api/try': {
      queued: false,
      async run(body) {
        const account = optString(body, 'account')
        if (!account) throw new HttpError(400, '"account" is required')
        return tryAccount(await getRuntime(), account, undefined, optString(body, 'model'))
      },
    },
    // Themes (spec §3.34): `use` a Theme, `undo` the last switch, `accent` saves and uses the Theme File custom.json
    // (the current Built-in Theme with that accent), `remove` deletes a Theme File. Answers what GET /api/themes does.
    '/api/theme': {
      async run(body) {
        const rt = await getRuntime()
        try {
          if (typeof body.use === 'string') await useTheme(rt.paths, body.use)
          else if (body.undo === true) await undoTheme(rt.paths)
          else if (typeof body.accent === 'string') {
            const current = (await loadConfig(rt.paths.configFile)).panel?.colorTheme
            const base = BUILTIN_THEMES.some((t) => t.id === current) ? current : undefined
            const checked = checkThemeData({
              schemaVersion: 1,
              name: 'Custom',
              ...(base ? { base } : {}),
              accent: body.accent,
            })
            if (!checked.theme) throw new Error(checked.problems[0])
            await saveThemeFile(rt.paths, 'custom', checked.theme)
            await useTheme(rt.paths, 'custom')
          } else if (typeof body.remove === 'string') await removeThemeFile(rt.paths, body.remove)
          else throw new Error('send "use", "undo", "accent" or "remove"')
        } catch (err) {
          throw new HttpError(400, (err as Error).message)
        }
        return themesView(rt, theme)
      },
    },
    // Preferred Terminal and Custom terminal command (spec §3.28): `id` null or left out goes back to the guess;
    // `custom` an empty string removes the template.
    '/api/terminal': {
      async run(body) {
        const id = body.id === undefined ? undefined : optString(body, 'id')
        if (id && !TERMINALS.some((t) => t.id === id))
          throw new HttpError(400, 'unknown terminal; pick one from the list')
        const rt = await getRuntime()
        if (body.custom !== undefined) {
          // Same rules as `sideby terminal --custom`: a saved command is also the one chosen; clearing it drops that choice.
          const custom = optString(body, 'custom')?.trim()
          if (custom) {
            try {
              await setCustomTerminal(rt, custom)
            } catch (err) {
              throw new HttpError(400, (err as Error).message)
            }
          } else {
            const wasChosen = rt.config.terminal?.preferred === 'custom'
            const r = await editConfigTerminal(rt.paths.configFile, {
              custom: undefined,
              ...(wasChosen ? { preferred: undefined } : {}),
            })
            rt.config.terminal = r.after
          }
        }
        if (body.id !== undefined || body.custom === undefined) await setPreferredTerminal(rt, id)
        return terminalsView(rt)
      },
    },
    '/api/doctor': {
      // Only the record of the check is written, and a read-only Panel skips that (persist: false).
      writes: () => false,
      async run(body) {
        const target = optString(body, 'target')
        const rt = await getRuntime()
        return rt.doctorWithHistory({ persist: !readOnly, ...(target ? { target } : {}) })
      },
    },
    '/api/fix': {
      async run(body) {
        const target = optString(body, 'target')
        const force = optBool(body, 'force')
        const rt = await getRuntime()
        return rt.doctorWithHistory({ fix: true, force, ...(target ? { target } : {}) })
      },
    },
    '/api/accounts': {
      async run(body) {
        const family = optString(body, 'family')
        const name = optString(body, 'name')
        if (!family || !name) throw new HttpError(400, 'pick a family and enter a name')
        const api = optBool(body, 'api')
        const alias = optString(body, 'alias')
        const rt = await getRuntime()
        return rt.createAccount(family, name, { api, ...(alias ? { alias } : {}) })
      },
    },
    // Pick Commands (spec §3.13, ADR-0035): start the Account with the most room in the Preferred Terminal, add one
    // (a name that hides a command on PATH comes back as `confirm` until the page sends confirm: true), remove one.
    // `family` instead of `name`: the "Best to use now" card (spec §3.45), the Family's Pick Command when it has one,
    // else the same rules without one.
    '/api/pick/start': {
      async run(body) {
        const fam = optString(body, 'family')
        const rt = await getRuntime()
        const name =
          optString(body, 'name') ??
          (fam ? Object.entries(rt.config.pickCommands ?? {}).find(([, f]) => f === fam)?.[0] : undefined)
        if (!name && !fam) throw new HttpError(400, '"name" or "family" is required')
        // This start counts for the next pick, so its record is written now (ADR-0083).
        let rec: PickRecord | undefined
        const po = {
          record: true,
          recorded: (r: PickRecord) => {
            rec = r
          },
        }
        const { family, choice } = name ? await rt.pickChoice(name, po) : await rt.familyPick(fam!, po)
        if (choice.ref === null)
          throw new UserError(
            choice.earliestReset
              ? `Every signed-in ${family} account has used up its quota; ${choice.earliestReset.ref} is back first.`
              : `No ${family} account can be used now; sign one in first.`,
            { code: 'none-usable' },
          )
        // The terminal starts exactly the Account picked here, the one the answer names; picking again there could
        // start another. A terminal that did not open starts nothing, so the record is taken back.
        const r = opened(
          await openRunInTerminal(rt, choice.ref).catch(async (err) => {
            if (rec) await rt.cancelPick(rec)
            throw err
          }),
        )
        if (!r.opened && rec) await rt.cancelPick(rec)
        return {
          ...r,
          ...(name ? { name } : {}),
          family,
          picked: choice.ref,
          reason: choice.reason,
          ...('pressure' in choice ? { pressure: choice.pressure, window: choice.window } : {}),
          ...('expiring' in choice && choice.expiring ? { expiring: true } : {}),
          ...('running' in choice && choice.running ? { running: choice.running } : {}),
          ...('limit' in choice ? { limit: choice.limit, longLimit: choice.longLimit } : {}),
        }
      },
    },
    '/api/pick/add': {
      async run(body) {
        const name = optString(body, 'name')?.trim()
        const family = optString(body, 'family')
        if (!name || !family) throw new HttpError(400, 'enter a name and pick a family')
        const rt = await getRuntime()
        return rt.addPickCommand(name, family, { yes: optBool(body, 'confirm') })
      },
    },
    '/api/pick/remove': {
      async run(body) {
        const name = optString(body, 'name')
        if (!name) throw new HttpError(400, '"name" is required')
        const rt = await getRuntime()
        if (rt.pickCommandFamily(name) === undefined) throw new HttpError(400, `no pick command "${name}"`)
        return rt.removeAlias(name)
      },
    },
    // WHY: switch which Antigravity CLI quota model group sideby ranks for pick commands and recommendations (ADR-0091).
    '/api/agy/pick-group': {
      async run(body) {
        const group = optString(body, 'group')?.trim()
        if (!group || group.length > 60)
          throw new HttpError(400, 'choose a model group name (1-60 characters)')
        const rt = await getRuntime()
        const r = await editConfigPath(rt.paths.configFile, 'agy.pickGroup', group)
        return { group, changed: r.changed }
      },
    },
    // WHY: set or clear default launch arguments for a whole Family (`families.<id>.args`, ADR-0097).
    '/api/family/args': {
      async run(body) {
        const family = optString(body, 'family')?.trim()
        if (!family) throw new HttpError(400, '"family" is required')
        if (!Array.isArray(body.args) || !body.args.every((x) => typeof x === 'string'))
          throw new HttpError(400, '"args" must be an array of strings')
        const rt = await getRuntime()
        return rt.setFamilyArgs(family, body.args)
      },
    },
    // An Alias for one Account: add one, or give one a new name (`replaces`); the page names the Account by ref.
    '/api/alias/set': {
      async run(body) {
        const name = optString(body, 'name')?.trim()
        const account = optString(body, 'account')
        const replaces = optString(body, 'replaces')
        if (!name || !account) throw new HttpError(400, 'enter a name and pick an account')
        const rt = await getRuntime()
        const args = Array.isArray(body.args)
          ? body.args.filter((x): x is string => typeof x === 'string')
          : []
        return replaces ? rt.renameAlias(replaces, name) : rt.addAlias(name, account, args)
      },
    },
    '/api/alias/remove': {
      async run(body) {
        const name = optString(body, 'name')
        if (!name) throw new HttpError(400, '"name" is required')
        const rt = await getRuntime()
        if (rt.pickCommandFamily(name) !== undefined) throw new HttpError(400, `"${name}" is a pick command`)
        return rt.removeAlias(name)
      },
    },
    // `sideby shell-init setup` (ADR-0036): the page has shown the line and the file; undo takes out only that line.
    '/api/shell-init/setup': {
      async run(body) {
        const rt = await getRuntime()
        const { applyShellSetup, userShell } = await import('../core/shell-setup.ts')
        const r = await applyShellSetup(userShell(rt.env), rt.paths.home, rt.env, rt.config.shellInitFile, {
          undo: optBool(body, 'undo'),
        })
        return { status: r.status, shell: r.shell, rc: tildify(r.rc, rt.paths.home) }
      },
    },
    '/api/quota/setup': {
      writes: (body) => body.confirm === true,
      async run(body) {
        const family = optString(body, 'family')
        const confirm = optBool(body, 'confirm')
        if (!family) throw new HttpError(400, '"family" is required')
        const rt = await getRuntime()
        const setup = rt.quotaSetup(family)
        const plan = confirm ? await setup.apply() : await setup.plan()
        return { family, summary: setup.summary, plan }
      },
    },
    // Context tuning (spec §3.18): replays recent local sessions; reads only, so a read-only Panel allows it.
    // The setting lives in a settings file that Accounts often share, so the answer comes grouped by file: one
    // suggestion and one thing to apply per group, with every Account's details alongside.
    // ADR-0135: the skills of every AI in the user's own folders; a project's own are listed where a session runs.
    '/api/skills': {
      writes: () => false,
      queued: false,
      run: () =>
        coalesce('skills', async () => {
          const rt = await getRuntime()
          return rt.skillList({ dir: rt.paths.home })
        }),
    },
    '/api/skills/workflow': {
      writes: () => true,
      async run(body) {
        const id = optString(body, 'id')
        if (!id) throw new HttpError(400, '"id" is required')
        const rt = await getRuntime()
        return rt.skillWorkflow({ dir: rt.paths.home, id, apply: true, restore: body.undo === true })
      },
    },
    // ADR-0143: without `confirm` what a move changes, with it the move; the answer then brings the list as it is after
    // the write, so the page draws the move in one step.
    '/api/skills/manual': {
      writes: (body) => body.confirm === true,
      async run(body) {
        const { names } = body
        if (!Array.isArray(names) || !names.length || names.some((n) => typeof n !== 'string' || !n))
          throw new HttpError(400, '"names" must be a list of skill names')
        const rt = await getRuntime()
        const dir = rt.paths.home
        const off = body.off === true
        const apply = body.confirm === true
        const r = await rt.skillManual({ dir, names, off, apply, restore: body.undo === true })
        return apply ? { ...r, list: await rt.skillList({ dir }) } : r
      },
    },
    '/api/skills/usage': {
      writes: () => false,
      queued: false,
      run: () =>
        coalesce('skills-usage', async () => {
          const rt = await getRuntime()
          const { skills } = await rt.skillList({ dir: rt.paths.home })
          return (await history()).skillCalls(
            rt,
            skills.map((s) => s.name),
          )
        }),
    },
    '/api/tuning': {
      writes: () => false,
      queued: false,
      async run(body) {
        const account = optString(body, 'account')
        return coalesce(`tuning:${account ?? ''}`, async () => {
          const rt = await getRuntime()
          const home = rt.paths.home
          const { accounts, groups } = await rt.tuneGroups(account ? await rt.resolve(account) : undefined)
          return {
            minCalls: MIN_CALLS,
            accounts,
            groups: groups.map((g) => ({ ...g, id: g.file, file: tildify(g.file, home) })),
          }
        })
      },
    },
    // Using a suggestion writes one key of the Account's settings (ADR-0012): without `confirm` it only shows the plan.
    '/api/tuning/apply': {
      writes: (body) => body.confirm === true,
      async run(body) {
        const account = optString(body, 'account')
        if (!account) throw new HttpError(400, '"account" is required')
        const value = body.value
        if (typeof value !== 'number' && value !== null)
          throw new HttpError(400, '"value" must be a number of tokens, or null for the default')
        const rt = await getRuntime()
        const found = await rt.resolve(account)
        const home = rt.paths.home
        const show = (p: TuneApplyPlan) => ({ ...p, file: tildify(p.file, home) })
        if (!optBool(body, 'confirm')) {
          const plan = await rt.tuneApplyPlan(found, value)
          return { ref: found.ref, applied: false, plan: show(plan), message: plan.reason ?? '' }
        }
        const r = await rt.tuneApply(found, value)
        return { ref: found.ref, applied: r.ok, plan: show(r.plan), message: r.message }
      },
    },
    '/api/tuning/undo': {
      async run(body) {
        const account = optString(body, 'account')
        if (!account) throw new HttpError(400, '"account" is required')
        const rt = await getRuntime()
        const found = await rt.resolve(account)
        const r = await rt.tuneUndo(found)
        return { ref: found.ref, undone: r.ok, message: r.message }
      },
    },
    // Remote Control at startup (spec §3.22, ADR-0017): writes `remoteControlAtStartup` (false for off, true for on)
    // into each Claude settings file that does not hold it yet, only the files the page showed (`previewedChange`).
    '/api/remote-control/off': previewedChange({
      todo: async (rt) => remoteControlTodo(await rt.remoteControl(), 'off'),
      apply: (rt) => rt.remoteControlOff(),
    }),
    '/api/remote-control/on': previewedChange({
      todo: async (rt) => remoteControlTodo(await rt.remoteControl(), 'on'),
      apply: (rt) => rt.remoteControlOn(),
    }),
    '/api/remote-control/undo': previewedChange({ apply: (rt) => rt.remoteControlUndo() }),
    // Carried trust (spec §3.43, ADR-0078): config `claude.carryTrust`, shown first like every config change; the
    // switch sends `confirm` with the words it shows beside it.
    '/api/trust/settings': {
      writes: (body) => body.confirm === true,
      async run(body) {
        if (typeof body.on !== 'boolean') throw new HttpError(400, '"on" must be true or false')
        const rt = await getRuntime()
        const r = await rt.trustSet(body.on, { apply: optBool(body, 'confirm') })
        return { ...r, file: tildify(r.file, rt.paths.home) }
      },
    },
    // Shared Project Memory (spec §3.44, ADR-0081): config `claude.shareMemory`, shown first like every config change;
    // the switch sends `confirm` with the words it shows beside it.
    '/api/memory/settings': {
      writes: (body) => body.confirm === true,
      async run(body) {
        if (typeof body.on !== 'boolean') throw new HttpError(400, '"on" must be true or false')
        const rt = await getRuntime()
        const r = await rt.memorySet(body.on, { apply: optBool(body, 'confirm') })
        return { ...r, file: tildify(r.file, rt.paths.home) }
      },
    },
    // Takes back the trust marks sideby copied (`sideby trust undo`): without `confirm` what it would do, with it done.
    '/api/trust/undo': {
      writes: (body) => body.confirm === true,
      async run(body) {
        const rt = await getRuntime()
        // Inside text too: a reason names a path in the middle of a sentence.
        const show = (p: string) => p.split(`${rt.paths.home}/`).join('~/')
        const apply = optBool(body, 'confirm')
        // A confirmation names the carries the page showed: one made since (a Launch meanwhile) is not taken back unseen.
        let only: { id: string; at: string }[] | undefined
        if (apply) {
          const list = body.items
          if (
            !Array.isArray(list) ||
            !list.every(
              (x) =>
                x &&
                typeof x === 'object' &&
                typeof (x as { id?: unknown }).id === 'string' &&
                /^[0-9a-f]{32}$/.test((x as { id: string }).id) &&
                typeof (x as { at?: unknown }).at === 'string',
            )
          )
            throw new HttpError(
              400,
              '"items" must list the shown carries as { id, at }; review the list again',
            )
          only = (list as { id: string; at: string }[]).map((x) => ({ id: x.id, at: x.at }))
        }
        const items = await rt.trustUndo({ apply, ...(only ? { only } : {}) })
        return {
          items: items.map(({ key, why, ...x }) => ({
            ...x,
            path: show(key),
            ...(why ? { why: show(why) } : {}),
          })),
        }
      },
    },
    // Claude Code's advisor (spec §3.41, ADR-0074): the same change as `sideby advisor <model>|off [--account]`. It
    // writes `advisorModel` only into the files the page showed (`previewedChange`); a model also turns config
    // `advisor.unlock` on, and config `claude.apiBetasOff` where the variable leaves a file API Accounts share, both
    // of which the page shows from the state it read.
    '/api/advisor/set': previewedChange({
      async todo(rt, body) {
        const { to, account } = await advisorBody(rt, body)
        const st = await rt.advisor()
        return advisorPlan(advisorScope(st.groups, account), to, st).todo
      },
      // What decides the write besides the model the body names: the env entry it removes, and who shares the file.
      shown: (g) => [g.state ?? null, g.model ?? null, g.betasValue ?? null, g.apiAccounts ?? []],
      // The files as the page showed them, checked again under each file's lock right before the write.
      async apply(rt, body, checked) {
        const { to, account } = await advisorBody(rt, body)
        return rt.advisorSet(to, { ...(account ? { account } : {}), ...(checked ? { seen: checked } : {}) })
      },
    }),
    '/api/advisor/undo': previewedChange({ apply: (rt) => rt.advisorUndo() }),
    // Config `advisor.unlock` only: sideby's own setting, so the switch writes at once and the toast offers the way back.
    '/api/advisor/unlock': {
      async run(body) {
        if (typeof body.on !== 'boolean') throw new HttpError(400, '"on" must be true or false')
        return (await getRuntime()).advisorUnlock(body.on)
      },
    },
    // Sessions (spec §3.32, ADR-0039): what every Account is running now, read only, with the texts its copy buttons
    // copy. Polled every few seconds, so it runs beside the write queue.
    '/api/sessions': {
      writes: () => false,
      queued: false,
      async run() {
        const raw = await coalesce('sessions', async () => {
          const rt = await getRuntime()
          const listed = await liveSessions(rt)
          // WHY: feed fresh liveSessions results into liveMark so /api/state and /api/history within 5s reuse them.
          const scan: LiveScan = {
            ids: new Set(listed.sessions.map((x) => liveKey(x.account, x.sessionId))),
            complete: !listed.partial,
            listed: listed as LiveSessionsResult,
          }
          liveMark = { at: Date.now(), ids: Promise.resolve(scan), last: scan }
          const home = rt.paths.home
          // The Run each Session works for, only where the Session Index and its board file check out (ADR-0041).
          // A Session an Auto Handoff chain led to stays linked to its Run under the earlier ids (ADR-0057).
          const linked = await withRuns(
            rt.env,
            home,
            await withResolvedHandoffs(await readHandoffChains(rt.paths.stateDir), listed.sessions, () =>
              rt.accounts(),
            ),
          )
          const { sessions: heard, tabs } = await withAttention(rt.paths.stateDir, orcaOf(rt), linked, {
            readOnly: opts.readOnly,
          })
          const sessions = await withProjects(heard)
          return { sessions, tabs, problems: listed.problems, home }
        })
        const { sessions, tabs, problems, home } = raw
        const side = await sideChats.marks()
        return {
          sessions: sessions.map(
            // WHY: explicit field allowlist keeps server-only `orcaSessionId` out of the browser Panel (ADR-0088, ADR-0039 item 7).
            (s): PanelSession => ({
              account: s.account,
              accountLabel: s.accountLabel,
              family: s.family,
              sessionId: s.sessionId,
              title: s.title,
              label: s.label,
              status: s.status,
              ...(s.reason ? { reason: s.reason } : {}),
              ...(s.waitingFor ? { waitingFor: s.waitingFor } : {}),
              ...(s.lastReply ? { lastReply: s.lastReply } : {}),
              ...(s.unread !== undefined ? { unread: s.unread } : {}),
              ...(s.cwd ? { cwd: tildify(s.cwd, home) } : {}),
              ...(s.project ? { project: tildify(s.project, home), projectName: s.projectName } : {}),
              ...(s.bot ? { bot: s.bot } : {}),
              ...(s.pid !== undefined ? { pid: s.pid } : {}),
              ...(s.startedAt ? { startedAt: s.startedAt } : {}),
              ...(s.updatedAt ? { updatedAt: s.updatedAt } : {}),
              guessed: s.guessed,
              ...(s.transcript ? { transcript: s.transcript } : {}),
              ...(s.startedFrom ? { startedFrom: s.startedFrom } : {}),
              resumeCommand: s.resumeCommand,
              reference: s.reference,
              ...(s.handedOverFrom ? { handedOverFrom: s.handedOverFrom } : {}),
              ...(s.run
                ? {
                    run: {
                      ...s.run,
                      board: tildify(s.run.board, home),
                      ...(s.run.others
                        ? { others: s.run.others.map((o) => ({ ...o, board: tildify(o.board, home) })) }
                        : {}),
                    },
                  }
                : {}),
              ...(!s.orcaSessionId && tabs.has(sessionKey(s)) ? { orca: true as const } : {}),
              ...(side(s.account, s.sessionId) ? { side: side(s.account, s.sessionId)! } : {}),
              copy: {
                reference: copyText(s, 'reference'),
                id: copyText(s, 'id'),
                resume: copyText(s, 'resume'),
              },
            }),
          ),
          problems: problems.map((p) => p.split(home).join('~')),
        }
      },
    },
    // Session History (spec §3.33): every past Session of every Account, from the History Index sideby keeps in its
    // own state folder. Read only for the Host folders; it answers from what is built and builds the rest behind.
    '/api/history': {
      writes: () => false,
      queued: false,
      async run(body) {
        return coalesce(`history:${JSON.stringify(body)}`, async () => {
          const rt = await getRuntime()
          const home = rt.paths.home
          const h = await history()
          const q = historyQuery(body)
          const paths = q.group === 'project'
          if (paths && q.collapsed) q.collapsed = q.collapsed.map((k) => untildify(k, home))
          const categories = categoriesLookupFor(rt)
          const r = await h.searchHistory(rt, q, {
            live: await liveIds(rt),
            ...(q.closed ? { listed: await listedNow(rt) } : {}),
            ...(categories ? { categories } : {}),
          })
          if (q.family || q.account) h.syncHistoryInBackground(rt)
          const key = (k: string) => (paths ? tildify(k, home) : k)
          return {
            ...r,
            sessions: r.sessions.map((x) => {
              const v = historyView(x, home)
              return v.group === undefined ? v : { ...v, group: key(v.group) }
            }),
            ...(r.groups ? { groups: r.groups.map((g) => ({ ...g, key: key(g.key) })) } : {}),
            // ADR-0133: finds in tool output stay on the page between scans; it leaves out those that run again.
            ...(q.closed ? { running: [...(await liveIds(rt))] } : {}),
            problems: r.problems.map((p) => p.split(home).join('~')),
          }
        })
      },
    },
    '/api/history/projects': {
      writes: () => false,
      queued: false,
      async run(body) {
        return coalesce(`history-projects:${JSON.stringify(body)}`, async () => {
          const rt = await getRuntime()
          const home = rt.paths.home
          const categories = categoriesLookupFor(rt)
          const q = historyQuery(body)
          const r = await (await history()).historyProjects(rt, q, {
            ...(q.closed ? { listed: await listedNow(rt) } : {}),
            ...(categories ? { categories } : {}),
          })
          return {
            ...r,
            projects: r.projects.map((p) => ({ ...p, project: tildify(p.project, home) })),
            ...(r.problems ? { problems: r.problems.map((p) => p.split(home).join('~')) } : {}),
          }
        })
      },
    },
    '/api/history/show': {
      writes: () => false,
      queued: false,
      async run(body) {
        const id = optString(body, 'id')
        if (!id) throw new HttpError(400, '"id" is required')
        const before = body.before
        if (before !== undefined && (typeof before !== 'number' || !Number.isInteger(before) || before < 0))
          throw new HttpError(400, '"before" must be a whole number')
        const rt = await getRuntime()
        const home = rt.paths.home
        const account = optString(body, 'account')
        const r = await (await history()).historyShow(rt, id, {
          ...(before === undefined ? {} : { before }),
          ...(account ? { account } : {}),
        })
        return { ...r, session: historyView(r.session, home) }
      },
    },
    // WHY: ADR-0098 opens a historical session in Orca Chat (for agy) or in-place in a terminal, omitting raw orcaSessionId.
    '/api/history/open': {
      writes: () => true,
      queued: false,
      async run(body) {
        const id = optString(body, 'id')
        if (!id) throw new HttpError(400, '"id" is required')
        const account = optString(body, 'account')
        const terminal = optString(body, 'terminal')
        if (terminal && !TERMINALS.some((t) => t.id === terminal))
          throw new HttpError(400, 'unknown terminal; pick one from the list')
        const surface = optString(body, 'surface')
        if (surface && surface !== 'chat' && surface !== 'terminal')
          throw new HttpError(400, '"surface" must be "chat" or "terminal"')
        const lang = body.lang === 'zh' ? 'zh' : body.lang === 'en' ? 'en' : undefined
        const rt = await getRuntime()
        const { openHistorySession } = await import('../core/history-open.ts')
        const r = opened(
          await openHistorySession(rt, {
            id,
            ...(account ? { account } : {}),
            ...(terminal ? { terminal } : {}),
            ...(surface ? { surface: surface as 'chat' | 'terminal' } : {}),
            ...(lang ? { lang } : {}),
          }),
        )
        const { orcaSessionId: _oid, orcaTerminal: _term, ...safe } = r
        return safe
      },
    },
    // "Also search tool output": reads the record files at that moment and keeps nothing (ADR-0042). The page starts
    // one scan, polls it with its id and stops it; a new scan stops the one before.
    '/api/history/tools': {
      writes: () => false,
      queued: false,
      async run(body) {
        dropIdleScans()
        const rt = await getRuntime()
        const home = rt.paths.home
        const job = optString(body, 'job')
        if (job) {
          const scan = toolScans.get(job)
          if (!scan) throw new HttpError(404, 'This search of tool output has stopped; search again.')
          if (optBool(body, 'cancel')) {
            scan.ctrl.abort()
            toolScans.delete(job)
            return { job, stopped: true }
          }
          scan.seen = Date.now()
          if (scan.finished) toolScans.delete(job)
          return {
            job,
            hits: scan.hits.map((x) => historyView(x, home)),
            done: scan.done,
            total: scan.total,
            finished: scan.finished,
            ...(scan.error ? { error: scan.error } : {}),
          }
        }
        const q = historyQuery(body)
        if (!q.q?.trim()) throw new HttpError(400, 'Type the words to look for first.')
        for (const scan of toolScans.values()) scan.ctrl.abort()
        toolScans.clear()
        const skip = Array.isArray(body.skip)
          ? new Set(body.skip.filter((x): x is string => typeof x === 'string').slice(0, 500))
          : undefined
        const id = randomBytes(8).toString('hex')
        const scan: ToolScan = {
          ctrl: new AbortController(),
          hits: [],
          done: 0,
          total: 0,
          finished: false,
          seen: Date.now(),
        }
        toolScans.set(id, scan)
        const h = await history()
        const started = Date.now()
        void (async () => {
          try {
            for await (const hit of h.scanToolOutput(rt, q, {
              signal: scan.ctrl.signal,
              live: await liveIds(rt),
              ...(q.closed ? { listed: await listedNow(rt) } : {}),
              ...(skip ? { skip } : {}),
              onProgress: (done, total) => {
                scan.done = done
                scan.total = total
                // A scan stops by itself once the page stops asking, or after TOOL_SCAN_MAX_MS.
                const now = Date.now()
                if (now - scan.seen > TOOL_SCAN_IDLE_MS || now - started > TOOL_SCAN_MAX_MS) scan.ctrl.abort()
              },
            })) {
              scan.hits.push(hit.session)
              if (scan.hits.length >= TOOL_SCAN_MAX_HITS) break
            }
          } catch (err) {
            scan.error = (err instanceof Error ? err.message : String(err)).split(home).join('~')
          }
          scan.finished = true
        })()
        return { job: id, hits: [], done: 0, total: 0, finished: false }
      },
    },
    // How far the History Index is built, and "Delete the index" (it is built again on the next search). Deleting
    // writes only sideby's own state folder, but a read-only Panel still refuses it.
    '/api/history/index': {
      writes: (body) => body.clear === true,
      queued: false,
      async run(body) {
        const rt = await getRuntime()
        const home = rt.paths.home
        const r = await (await history()).historyIndexInfo(rt, { clear: optBool(body, 'clear') })
        return { ...r, path: tildify(r.path, home) }
      },
    },
    // ADR-0130: marks replies the page showed as read, or with `undo` as new again. Never touches a Pending Decision.
    '/api/sessions/seen': {
      async run(body) {
        const items = Array.isArray(body.items) ? body.items : []
        const ok = (x: unknown): x is SeenTarget => {
          const v = x as SeenTarget | null
          return (
            [v?.account, v?.sessionId, v?.at].every((f) => typeof f === 'string' && f && f.length <= 256) &&
            Number.isFinite(Date.parse(v!.at))
          )
        }
        if (!items.length || items.length > 500 || !items.every(ok))
          throw new HttpError(400, '"items" (a list of { account, sessionId, at }) is required')
        await markSeen((await getRuntime()).paths.stateDir, items, { undo: body.undo === true })
        return { marked: items.length }
      },
    },
    // Brings the Orca tab a Session runs in to the front (ADR-0039). The page sends only the Session id and its Account: the handle is
    // found again here, from the running process and Orca's own list. It starts a program, so a read-only Panel
    // refuses it (writes defaults to true).
    '/api/sessions/orca': {
      queued: false,
      async run(body) {
        const id = optString(body, 'sessionId')
        if (!id) throw new HttpError(400, '"sessionId" is required')
        const account = optString(body, 'account')
        const rt = await getRuntime()
        const session = (await liveSessions(rt)).sessions.find(
          (s) => s.sessionId === id && (!account || s.account === account),
        )
        if (!session) throw new HttpError(404, 'This session is no longer running; refresh the list.')
        const orca = orcaOf(rt)
        const handle = (await orcaTabs(orca, [session])).get(id)
        if (!handle)
          throw new HttpError(409, 'This session is not in an Orca tab any more; refresh the list.')
        await switchOrcaTab(orca, handle)
        return { switched: true }
      },
    },
    // Restarts one idle Claude Code session in its Orca tab (spec §3.54, ADR-0112). The page sends only the Session id;
    // without `apply` it gets the plan, and with it the server plans again and restarts. The handle never leaves here.
    '/api/sessions/restart': {
      queued: false,
      async run(body) {
        const id = optString(body, 'sessionId')
        if (!id) throw new HttpError(400, '"sessionId" is required')
        const rt = await getRuntime()
        const account = optString(body, 'account')
        if (!account) throw new HttpError(400, '"account" is required')
        const [{ restartSessions, restartChecks }, { askLauncher, launcherProblem }, { systemDeps }] =
          await Promise.all([
            import('../core/session-restart.ts'),
            import('../core/terminal.ts'),
            import('../core/live-sessions-procs.ts'),
          ])
        const launcher = askLauncher()
        const problem = launcherProblem(launcher)
        if (problem) throw new HttpError(409, problem.detail)
        const procs = systemDeps(rt.env)
        const [item] = await restartSessions(
          {
            orca: orcaOf(rt),
            processes: () => procs.processes(),
            sessions: () => liveSessions(rt),
            accountRef: (w) =>
              rt.resolve(w).then(
                (x) => x.ref,
                () => undefined,
              ),
            launcher,
            caller: { pid: process.pid },
            ...restartChecks(rt),
            sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
          },
          {
            targets: [],
            all: false,
            apply: body.apply === true,
            families: new Set(rt.families.keys()),
            exact: { sessionId: id, account },
          },
        )
        if (!item) throw new HttpError(404, 'This session is no longer running; refresh the list.')
        // WHY: the line is shown only where the user must type it: the session ended but nothing started it again.
        const manual = item.reason === 'shell-busy' || item.reason === 'resume-not-sent'
        const { command, detail: _detail, ...shown } = item
        return manual && command ? { ...shown, command } : shown
      },
    },
    // Opens the Run Board of a Session (spec §3.32 step 2b, ADR-0041). The page sends only the Session id: the board
    // file is found again here, from the Session Index, and checked again. It starts a program, so a read-only Panel
    // refuses it (writes defaults to true).
    '/api/sessions/run': {
      queued: false,
      async run(body) {
        const id = optString(body, 'sessionId')
        if (!id) throw new HttpError(400, '"sessionId" is required')
        const rt = await getRuntime()
        const r = await openRunBoard(rt, id)
        return { opened: true, board: tildify(r.board, rt.paths.home) }
      },
    },
    // "Send to it" (spec §3.32 step 2): text and the screenshots staged through SEND_ATTACH_ROUTE go to one Live
    // Session through sendMessage, which keeps the Message as a file before any delivery. The page sends only the
    // Session id. It writes files, so a read-only Panel refuses it (writes defaults to true); it runs beside the
    // write queue because a delivery may wait on the Host.
    '/api/sessions/send': {
      queued: false,
      async run(body) {
        const id = optString(body, 'sessionId')
        if (!id) throw new HttpError(400, '"sessionId" is required')
        if (body.text !== undefined && typeof body.text !== 'string')
          throw new HttpError(400, '"text" must be text')
        const text = ((body.text as string | undefined) ?? '').trim()
        if (text.length > MAX_MESSAGE_TEXT)
          throw new HttpError(400, `The message is over ${MAX_MESSAGE_TEXT} characters; shorten it.`)
        const ids = uploadIds(body)
        if (!text && !ids.length) throw new HttpError(400, 'Write a message or add a screenshot first.')
        const rt = await getRuntime()
        const images = ids.length ? await stagedAttachments(rt.paths, ids) : []
        if (images.some((f) => f.kind !== 'image')) throw new HttpError(415, IMAGE_ONLY)
        const session = (await liveSessions(rt)).sessions.find((s) => s.sessionId === id)
        if (!session) throw new HttpError(404, 'This session is no longer running; refresh the list.')
        // The person at the Panel sends it, never a Session the server happens to run under.
        const receipt = await sendTo(rt, id, {
          text,
          images: images.map((f) => f.path),
          fromUser: true,
        })
        // The Message has its own copies now; the staged ones would only wait a day to be cleared.
        await removeStaged(rt.paths, ids).catch(() => 0)
        // Only a Message the user pastes needs the way to the target's tab.
        const tabs =
          receipt.status === 'paste-needed'
            ? await orcaTabs(orcaOf(rt), [session])
            : new Map<string, string>()
        return {
          message: messageView(receipt, rt.paths.home),
          ...(tabs.has(id) ? { orca: true as const } : {}),
        }
      },
    },
    // The latest Message to each Session, for the chips on the Sessions page; polled with the list, read only.
    '/api/sessions/messages': {
      writes: () => false,
      queued: false,
      async run() {
        return coalesce('sessions:messages', async () => {
          const latest: Record<string, PanelMessageStatus> = {}
          // Newest first: the first one met for a Session is its latest.
          for (const m of await messages(await getRuntime(), { limit: 200, persist: !readOnly }))
            latest[m.toSessionId] ??= {
              id: m.id,
              status: m.status,
              sentAt: m.sentAt,
              to: m.to,
              ...(m.from ? { from: m.from } : {}),
              ...(m.status === 'paste-needed' || m.status === 'unknown' ? { pasteText: m.pasteText } : {}),
              ...(m.note ? { note: m.note } : {}),
              ...(m.needsApproval ? { needsApproval: true as const } : {}),
            }
          return { latest }
        })
      },
    },
    // Receiving Messages (ADR-0045): whether each Claude settings file lets its sessions show a Message at once, and
    // the same change as `sideby messages inbound accept|undo`; the page shows each file's change before it asks.
    '/api/messages/inbound': {
      writes: () => false,
      queued: false,
      async run() {
        const rt = await getRuntime()
        const accounts = await rt.accounts()
        const groups = await inboundGroups(accounts, rt.readContext())
        const waits = await waitingFiles(groups, accounts, startArgsOf(rt.config, accounts))
        const home = rt.paths.home
        return {
          groups: groups.map(
            (g): PanelInboundGroup => ({
              ...g,
              file: tildify(g.file, home),
              ...(g.reason ? { reason: g.reason.split(home).join('~') } : {}),
              waits: waits.has(g.file),
            }),
          ),
        }
      },
    },
    '/api/messages/inbound/accept': previewedChange({
      todo: async (rt) => groupsToAccept(await inboundGroups(await rt.accounts(), rt.readContext())),
      apply: async (rt) => acceptInbound(await rt.accounts(), rt.readContext()),
    }),
    '/api/messages/inbound/undo': previewedChange({
      apply: async (rt) => undoInbound(await rt.accounts(), rt.readContext()),
    }),
    // Auto Handoff (spec §3.17): readiness reads only; configure shows the config change unless `confirm`.
    '/api/handoff/status': {
      writes: () => false,
      queued: false,
      async run() {
        return coalesce('handoff:status', async () => handoffStatus(await getRuntime()))
      },
    },
    '/api/handoff/configure': {
      writes: (body) => body.confirm === true,
      async run(body) {
        const change = handoffChange(body)
        const rt = await getRuntime()
        const r = await configureHandoff(rt, change, { apply: optBool(body, 'confirm') })
        return { ...r, file: tildify(r.file, rt.paths.home) }
      },
    },
    // Model and effort per Account (spec §3.19, ADR-0014): without `confirm` only the config diff.
    // `model` / `effort`: left out keeps it, null goes back to the Host's default, a string sets it.
    '/api/account/model': {
      writes: (body) => body.confirm === true,
      async run(body) {
        const account = optString(body, 'account')
        if (!account) throw new HttpError(400, '"account" is required')
        const change: { model?: string | null; effort?: string | null } = {}
        for (const k of ['model', 'effort'] as const) {
          const v = body[k]
          if (v === undefined) continue
          if (v !== null && typeof v !== 'string')
            throw new HttpError(400, `"${k}" must be a string, or null for the default`)
          change[k] = v
        }
        const rt = await getRuntime()
        const found = await rt.resolve(account)
        const r = await setAccountModel(rt, found, change, { apply: optBool(body, 'confirm') })
        return { ref: found.ref, ...r, file: tildify(r.file, rt.paths.home) }
      },
    },
    // Opens the Account's Desktop App, or brings its window to the front (spec §3.20). It creates the Account's
    // app data folder and starts a program, so a read-only Panel refuses it (writes defaults to true).
    '/api/account/desktop': {
      async run(body) {
        const account = optString(body, 'account')
        if (!account) throw new HttpError(400, '"account" is required')
        const rt = await getRuntime()
        const r = await openDesktopApp(rt, account)
        const home = rt.paths.home
        return {
          ...r,
          appPath: tildify(r.appPath, home),
          ...(r.appData ? { appData: tildify(r.appData, home) } : {}),
        }
      },
    },
    // Opens the Account's Host settings file with config `editor`, else the system's default program (spec §3.30,
    // ADR-0033). It reads none of the file but starts a program, so a read-only Panel refuses it (writes defaults to
    // true). `open: false` (the open bridge) starts nothing and adds `realPath`, the real file's absolute path, for the
    // Portal to open.
    '/api/account/edit-settings': {
      async run(body) {
        const account = optString(body, 'account')
        if (!account) throw new HttpError(400, '"account" is required')
        if (body.open !== undefined && typeof body.open !== 'boolean')
          throw new HttpError(400, '"open" must be true or false')
        const rt = await getRuntime()
        const open = body.open !== false
        const r = await editSettings(rt, account, { open })
        const home = rt.paths.home
        return {
          ...r,
          path: tildify(r.path, home),
          ...(r.target ? { target: tildify(r.target, home) } : {}),
          // The file's real path even when the account directory itself is a link (only then is `target` unset).
          ...(open ? {} : { realPath: await realpath(r.path) }),
        }
      },
    },
    // The editor "Open settings.json" uses: config `editor` (spec §3.30); `system` or null removes the key.
    '/api/editor': {
      async run(body) {
        const editor = body.editor
        if (editor !== null && !isEditor(editor))
          throw new HttpError(400, `"editor" must be one of ${EDITORS.join(', ')} or null`)
        const rt = await getRuntime()
        const chosen = editor === null || editor === 'system' ? undefined : editor
        const r = await editConfigPath(rt.paths.configFile, 'editor', chosen)
        // A Panel given one Runtime keeps using it: the next open and /api/state read the new choice from it.
        if (chosen === undefined) delete rt.config.editor
        else rt.config.editor = chosen
        return { changed: r.changed, editor: r.after ?? 'system' }
      },
    },
    // Unattended Mode (spec §3.37): the page's status and Pending Decisions. A read-only Panel reads them too.
    '/api/unattended': {
      writes: () => false,
      queued: false,
      async run() {
        return coalesce('unattended', async () => unattendedView(await getRuntime(), readOnly, liveSessions))
      },
    },
    // Turns it on now: `slotEnd`, `for` (4h, 12h) or `until` (07:30, the next time it is 07:30; or a date and time).
    '/api/unattended/on': {
      async run(body) {
        const choice = {
          ...(body.slotEnd === true ? { slotEnd: true } : {}),
          ...(optString(body, 'for') ? { for: optString(body, 'for') } : {}),
          ...(optString(body, 'until') ? { until: optString(body, 'until') } : {}),
        }
        const rt = await getRuntime()
        const now = new Date()
        const { schedule } = await readUnattendedConfig(rt.paths.configFile)
        const r = onUntil(choice, schedule, now)
        if ('error' in r) throw new HttpError(400, r.error, 'bad-time')
        const change = await turnUnattendedOn({
          paths: rt.paths,
          families: [...rt.families.keys()],
          until: r.until,
          env: panelHostEnv(rt),
          now,
          probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
        })
        await noticeUnattendedEnd(rt)
        await nudgeMenubar(autostartCtx(rt)).catch(() => false)
        return panelChange(change, rt.paths.stateDir)
      },
    },
    // Off now; inside a Slot, a pause until that Slot ends.
    '/api/unattended/off': {
      async run() {
        const rt = await getRuntime()
        const change = await turnUnattendedOff({
          paths: rt.paths,
          families: [...rt.families.keys()],
          env: panelHostEnv(rt),
          probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
        })
        await noticeUnattendedEnd(rt)
        await nudgeMenubar(autostartCtx(rt)).catch(() => false)
        return panelChange(change, rt.paths.stateDir)
      },
    },
    // WHY: ADR-0094 temporary asking pause (`for` duration, `until` time, Slot end, or default 1h), or `off: true`.
    '/api/unattended/pause': {
      async run(body) {
        if (body.for !== undefined && typeof body.for !== 'string')
          throw new HttpError(400, '"for" must be a duration such as 30m, 1h or 4h', 'bad-time')
        if (body.until !== undefined && typeof body.until !== 'string')
          throw new HttpError(400, '"until" must be a time such as 07:30 or ISO date and time', 'bad-time')
        if (body.off !== undefined && typeof body.off !== 'boolean')
          throw new HttpError(400, '"off" must be true or false')
        const rt = await getRuntime()
        const change = await pauseUnattended({
          paths: rt.paths,
          families: [...rt.families.keys()],
          ...(body.for !== undefined ? { for: body.for } : {}),
          ...(body.until !== undefined ? { until: body.until } : {}),
          ...(body.off !== undefined ? { off: body.off } : {}),
          env: panelHostEnv(rt),
          probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
        })
        await noticeUnattendedEnd(rt)
        await nudgeMenubar(autostartCtx(rt)).catch(() => false)
        return panelChange(change, rt.paths.stateDir)
      },
    },
    // WHY: ADR-0094 toggle `config.unattended.askWhileHere` (keep asking while at local Mac inside a Slot).
    '/api/unattended/ask-while-here': {
      async run(body) {
        if (typeof body.enabled !== 'boolean') throw new HttpError(400, '"enabled" must be true or false')
        const rt = await getRuntime()
        const r = await setAskWhileHere({
          paths: rt.paths,
          families: [...rt.families.keys()],
          enabled: body.enabled,
          env: panelHostEnv(rt),
          probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
        })
        await nudgeMenubar(autostartCtx(rt)).catch(() => false)
        return {
          changed: r.changed,
          before: r.before,
          status: await withPendingIds(r.status, rt.paths.stateDir),
        }
      },
    },
    // WHY: ADR-0094 toggle `config.unattended.whenAway` (go unattended after local Mac lock or 10m idle).
    '/api/unattended/when-away': {
      async run(body) {
        if (typeof body.enabled !== 'boolean') throw new HttpError(400, '"enabled" must be true or false')
        const rt = await getRuntime()
        const r = await setWhenAway({
          paths: rt.paths,
          families: [...rt.families.keys()],
          enabled: body.enabled,
          env: panelHostEnv(rt),
          probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
        })
        await noticeUnattendedEnd(rt)
        await nudgeMenubar(autostartCtx(rt)).catch(() => false)
        return {
          changed: r.changed,
          before: r.before,
          status: await withPendingIds(r.status, rt.paths.stateDir),
        }
      },
    },
    // The whole Schedule at once: every edit on the page writes it, and its Undo writes `previous` back.
    '/api/unattended/schedule': {
      async run(body) {
        if (!Array.isArray(body.schedule)) throw new HttpError(400, '"schedule" must be a list of Slots')
        const rt = await getRuntime()
        const r = await setUnattendedSchedule({
          paths: rt.paths,
          families: [...rt.families.keys()],
          schedule: body.schedule,
          env: panelHostEnv(rt),
          probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
        })
        await noticeUnattendedEnd(rt)
        await nudgeMenubar(autostartCtx(rt)).catch(() => false)
        return {
          changed: r.changed,
          status: await withPendingIds(r.status, rt.paths.stateDir),
          previous: r.previous,
        }
      },
    },
    // Answer Wait (ADR-0077): `minutes` from 1 to 120, or null for never. Its Undo sends `before` back.
    '/api/unattended/wait': {
      async run(body) {
        const minutes = body.minutes
        if (minutes !== null && typeof minutes !== 'number')
          throw new HttpError(
            400,
            '"minutes" must be whole minutes from 1 to 120, or null for never',
            'bad-wait',
          )
        const rt = await getRuntime()
        const r = await setAnswerWait({
          paths: rt.paths,
          families: [...rt.families.keys()],
          minutes,
          env: panelHostEnv(rt),
          probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
        })
        await nudgeMenubar(autostartCtx(rt)).catch(() => false)
        return {
          changed: r.changed,
          status: await withPendingIds(r.status, rt.paths.stateDir),
          before: r.before,
        }
      },
    },
    // WHY: ADR-0089 Antigravity CLI global hooks.json setup preview (without `confirm`) and apply (`confirm: true`).
    '/api/unattended/setup': {
      writes: (body) => body.confirm === true,
      async run(body) {
        const family = optString(body, 'family')
        if (!family) throw new HttpError(400, '"family" is required')
        const rt = await getRuntime()
        if (!rt.unattendedSetup) throw new HttpError(501, 'Unattended setup is not supported by this runtime')
        const setup = rt.unattendedSetup(family)
        if (body.confirm !== true) return { family, applied: false, changed: false, plan: await setup.plan() }
        const after = await setup.apply()
        const status = await withPendingIds(
          await unattendedStatus({
            paths: rt.paths,
            families: [...rt.families.keys()],
            env: panelHostEnv(rt),
            probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
          }),
          rt.paths.stateDir,
        )
        await nudgeMenubar(autostartCtx(rt)).catch(() => false)
        return {
          family,
          applied: after.status === 'enabled',
          changed: Boolean(after.changed),
          plan: after,
          status,
        }
      },
    },
    // WHY: ADR-0089 undo / remove for Antigravity CLI Unattended Mode hook.
    '/api/unattended/teardown': {
      async run(body) {
        const family = optString(body, 'family')
        if (!family) throw new HttpError(400, '"family" is required')
        const rt = await getRuntime()
        if (!rt.unattendedSetup) throw new HttpError(501, 'Unattended setup is not supported by this runtime')
        const result = await rt.unattendedSetup(family).teardown()
        const status = await withPendingIds(
          await unattendedStatus({
            paths: rt.paths,
            families: [...rt.families.keys()],
            env: panelHostEnv(rt),
            probeDesktop: RUNTIME_DESKTOP_PRESENCE.get(rt),
          }),
          rt.paths.stateDir,
        )
        await nudgeMenubar(autostartCtx(rt)).catch(() => false)
        return { family, changed: Boolean(result.changed), result, status }
      },
    },
    // ADR-0120: the repository skill files of a `repoSkills` root (Antigravity CLI); without `confirm` the plan, with it
    // the change, `off` removing sideby's files. Only a root the config names, so the page cannot point it elsewhere.
    '/api/skills/apply': {
      writes: (body) => body.confirm === true,
      async run(body) {
        const rt = await getRuntime()
        const root = optString(body, 'root')
        const off = body.off === true
        const { repoSkills } = await rt.skillScopes()
        const entry = repoSkills.find((r) => r.root === root)
        const dir = entry ? await scopePath(entry.root, rt.paths.home) : null
        if (!dir)
          throw new UserError('That repository is not in config repoSkills; refresh the page.', {
            code: 'not-found',
          })
        // WHY: an entry whose root is not a main checkout would let the page change its whole parent repository.
        const preview = await rt.skillFiles(dir, { off })
        if (preview.plans.some((p) => p.main !== dir))
          throw new UserError(
            `${entry!.root} is not a repository's main folder, so sideby cannot set it up; set the entry's root to the main checkout.`,
            { code: 'no-repo-skills' },
          )
        const r = body.confirm === true ? await rt.skillFiles(dir, { off, apply: true }) : preview
        if (!off && !r.plans.some((p) => p.root))
          throw new UserError(
            `${entry!.root} is not a repository's main folder, so sideby cannot set it up; set the entry's root to the main checkout.`,
            { code: 'no-repo-skills' },
          )
        if (r.failed.length)
          throw new UserError(r.failed.map((f) => f.error).join('; '), { code: 'write-failed' })
        return {
          root,
          off,
          applied: body.confirm === true && r.changed,
          plans: r.plans.map((p) => panelRepoFiles(p)),
          written: r.written.length,
          removed: r.removed.length,
        }
      },
    },
    // ADR-0109: the speed status line of each Grok Account; without `confirm` the plan, with it the change. `accounts`
    // limits it to those refs, so the toast's Undo reverses only the Accounts the step it undoes changed.
    '/api/speed/setup': {
      writes: (body) => body.confirm === true,
      async run(body) {
        const rt = await getRuntime()
        const { family, only, setup } = speedRoute(body, rt)
        if (body.confirm !== true)
          return { family, applied: false, changed: false, plan: await setup.plan(only) }
        const after = await setup.apply(only)
        return {
          family,
          applied: after.status === 'enabled',
          changed: after.changed,
          accountsChanged: after.accountsChanged,
          plan: after,
          speed: await rt.speedStatus(),
        }
      },
    },
    '/api/speed/teardown': {
      writes: (body) => body.confirm === true,
      async run(body) {
        const rt = await getRuntime()
        const { family, only, setup } = speedRoute(body, rt)
        if (body.confirm !== true)
          return { family, applied: false, changed: false, plan: await setup.teardownPlan(only) }
        const after = await setup.teardown(only)
        return {
          family,
          applied: after.status === 'enabled',
          changed: after.changed,
          accountsChanged: after.accountsChanged,
          plan: after,
          speed: await rt.speedStatus(),
        }
      },
    },
    // ADR-0125: marks urgent Pending Decisions seen, or with `seen: false` not seen, and leaves them open. A route of
    // its own: an older Panel answers it 404 instead of reading `{ id }` as Done.
    '/api/unattended/pending/seen': {
      async run(body) {
        const ids = body.ids
        if (
          typeof body.seen !== 'boolean' ||
          !Array.isArray(ids) ||
          !ids.length ||
          ids.length > 10_000 ||
          !ids.every((x) => typeof x === 'string' && x.length <= 64)
        )
          throw new HttpError(
            400,
            '"ids" (a list of Pending Decision ids) and "seen" (true or false) are required',
          )
        const rt = await getRuntime()
        try {
          const changed = await markPendingSeen(rt.paths.stateDir, ids as string[], body.seen)
          await nudgeMenubar(autostartCtx(rt)).catch(() => false)
          return { ids: changed.map((d) => d.id) }
        } catch (err) {
          throw new HttpError(400, (err as Error).message, 'no-pending')
        }
      },
    },
    // Marks one Pending Decision done (or every open one with `all`, or the `ids` the page showed: a Project's replied
    // ones, ADR-0078), or with `done: false` opens them again.
    '/api/unattended/pending': {
      async run(body) {
        const id = optString(body, 'id')
        const all = body.all === true
        const ids = body.ids
        if (
          ids !== undefined &&
          (!Array.isArray(ids) ||
            !ids.length ||
            ids.length > 10_000 ||
            !ids.every((x) => typeof x === 'string' && x.length <= 64))
        )
          throw new HttpError(400, '"ids" must be a list of Pending Decision ids')
        const list = ids as string[] | undefined
        if (!id && !all && !list) throw new HttpError(400, '"id", "ids" or "all" is required')
        const rt = await getRuntime()
        try {
          const changed =
            body.done === false && (id || list)
              ? await reopenPendingDecisions(rt.paths.stateDir, list ?? [id!])
              : await markPendingDone(rt.paths.stateDir, all ? 'all' : (list ?? id!))
          await nudgeMenubar(autostartCtx(rt)).catch(() => false)
          return { ids: changed.map((d) => d.id) }
        } catch (err) {
          throw new HttpError(400, (err as Error).message, 'no-pending')
        }
      },
    },
    // Network Guard (spec §3.35): asks every address now. Only sideby's own cache changes, so a read-only Panel may.
    '/api/network/check': {
      writes: () => false,
      async run() {
        return (await getRuntime()).networkStatus({ check: true })
      },
    },
    // ADR-0099 amendment: the current exit address of each trace address, in clear, for "Add current IP". Asked only
    // when the dialog wants it, never in the polled state; like a check it changes only the shared cache.
    '/api/network/ip': {
      writes: () => false,
      async run() {
        return { exits: await (await getRuntime()).networkExits() }
      },
    },
    // Manual offline diagnosis: cached Guard state and a local TCP probe, never an online trace.
    '/api/network/diagnose': {
      writes: () => false,
      queued: false,
      async run() {
        const diagnosis = await (await getRuntime()).networkDiagnose()
        return view === 'network' ? rememberNetworkFacts(diagnosis) : diagnosis
      },
    },
    // Network Guard's switch and countries (spec §3.35): the shared settings file (ADR-0099), shown first like every
    // config change.
    '/api/network/settings': {
      writes: (body) => body.confirm === true,
      async run(body) {
        const change: NetworkChange = {}
        if (body.guard !== undefined) {
          if (typeof body.guard !== 'boolean') throw new HttpError(400, '"guard" must be true or false')
          change.guard = body.guard
        }
        if (body.allow !== undefined) {
          if (!Array.isArray(body.allow) || !body.allow.every((x) => typeof x === 'string'))
            throw new HttpError(400, '"allow" must be a list of country codes')
          change.allow = body.allow as string[]
        }
        // ADR-0099 amendment: exit addresses change by what is added or taken out, merged into the file as it is
        // now, so a Panel opened before another change never puts back an address that was removed meanwhile.
        const ipOps = ['allowIpAdd', 'allowIpRemove', 'allowIpLock'].filter((k) => body[k] !== undefined)
        if (ipOps.length > 1)
          throw new HttpError(400, 'give only one of allowIpAdd, allowIpRemove or allowIpLock')
        for (const k of ['allowIpAdd', 'allowIpRemove'] as const) {
          const v = body[k]
          if (v === undefined) continue
          if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === 'string'))
            throw new HttpError(400, `"${k}" must be a list of IP addresses`)
          change.allowIp = k === 'allowIpAdd' ? { add: v as string[] } : { remove: v as string[] }
        }
        if (body.allowIpLock !== undefined && body.allowIpLock !== true)
          throw new HttpError(400, '"allowIpLock" must be true')
        const rt = await getRuntime()
        const exits = body.allowIpLock === true ? await rt.networkExits() : undefined
        if (exits) change.allowIp = { add: lockIps(exits) }
        const r = await setNetwork(rt.env, change, { apply: optBool(body, 'confirm') })
        return { ...r, file: tildify(r.file, rt.paths.home), ...(exits ? { exits } : {}) }
      },
    },
    // Browser Sign-ins on or off (spec §3.24): config `browser.signIns`, shown first like every config change.
    '/api/browser/settings': {
      writes: (body) => body.confirm === true,
      async run(body) {
        if (typeof body.enabled !== 'boolean') throw new HttpError(400, '"enabled" must be true or false')
        const rt = await getRuntime()
        const r = await setBrowserSignIns(rt, body.enabled, { apply: optBool(body, 'confirm') })
        return { ...r, file: tildify(r.file, rt.paths.home) }
      },
    },
    // Opens the Account's website in one Chrome browser user (spec §3.24). It starts a program, so a read-only Panel
    // refuses it (writes defaults to true).
    '/api/browser/open': {
      async run(body) {
        const account = optString(body, 'account')
        if (!account) throw new HttpError(400, '"account" is required')
        const rt = await getRuntime()
        const profile = optString(body, 'profile')
        return openInBrowser(rt, await rt.resolve(account), profile)
      },
    },
    '/api/browser/access': {
      async run() {
        return openDiskAccessSettings(await getRuntime())
      },
    },
    // Chooses the Chrome browser user of an Account, or with profile null lets sideby find it again (spec §3.24 "手动指定").
    // It writes sideby's config only.
    '/api/browser/choose': {
      async run(body) {
        const account = optString(body, 'account')
        if (!account) throw new HttpError(400, '"account" is required')
        if (body.profile !== null && typeof body.profile !== 'string')
          throw new HttpError(400, '"profile" must be a browser user folder or null')
        const rt = await getRuntime()
        return setBrowserChoice(rt, await rt.resolve(account), body.profile)
      },
    },
    // Opens a Grok Bot window, creating it when the name is new, or brings it to the front (ADR-0019).
    '/api/app-profile/open': {
      async run(body) {
        const ref = optString(body, 'ref')
        if (!ref) throw new HttpError(400, '"ref" is required')
        const rt = await getRuntime()
        const r = await openAppProfile(rt, ref)
        const home = rt.paths.home
        return {
          ...r,
          appPath: tildify(r.appPath, home),
          ...(r.appData ? { appData: tildify(r.appData, home) } : {}),
        }
      },
    },
    // Removes a Grok Bot window's data folder (ADR-0019). The page asks first, so this call is the confirmation.
    '/api/app-profile/remove': {
      async run(body) {
        const ref = optString(body, 'ref')
        if (!ref) throw new HttpError(400, '"ref" is required')
        const rt = await getRuntime()
        const r = await removeAppProfile(rt, ref, { yes: true })
        return { ...r, appData: tildify(r.appData, rt.paths.home) }
      },
    },
    // The Auto Handoff page (spec §3.17): where work would go next and the last hand-overs. Reads only.
    '/api/handoff/overview': {
      writes: () => false,
      queued: false,
      async run() {
        return coalesce('handoff:overview', async () => {
          const rt = await getRuntime()
          // The Handoff Rules and where work would go now, also while it is off (spec §3.17 "接力规则").
          const [overview, inOrca] = await Promise.all([
            handoffOverview(rt, { always: true }),
            orcaClaudeAccounts(rt),
          ])
          const { rules, apiUndecided } = await handoffRulesView(rt, overview)
          const chats = await stoppedChats(rt.paths.stateDir)
          return {
            ...overview,
            rules,
            apiUndecided,
            chats,
            ...(inOrca ? { orcaClaudeAccounts: inOrca } : {}),
          }
        })
      },
    },
    // Turning it on in one step (ADR-0013): without `confirm` only the plan; with it, every step in order.
    '/api/handoff/enable': {
      writes: (body) => body.confirm === true,
      async run(body) {
        // Left out keeps the current setting; true or false sets it.
        const sameFamily = body.sameFamily === undefined ? undefined : optBool(body, 'sameFamily')
        const rt = await getRuntime()
        const home = rt.paths.home
        const show = (p: EnablePlan): EnablePlan => ({
          ...p,
          steps: p.steps.map((s) => (s.file ? { ...s, file: tildify(s.file, home) } : s)),
        })
        const opts = sameFamily === undefined ? {} : { sameFamily }
        if (!optBool(body, 'confirm')) return show(await planHandoffEnable(rt, opts))
        // `expect`: the key of the plan the person saw; a different plan now is shown again, not applied.
        const expect = optString(body, 'expect')
        const r = await applyHandoffEnable(rt, expect === undefined ? opts : { ...opts, expect })
        return { ...r, plan: show(r.plan) }
      },
    },
    // Update (spec §3.23, ADR-0021): asks the registry, and runs the plan only with `confirm` and the `version` the
    // person saw. When the registry names another version now, nothing runs and the new plan comes back (`changed`).
    // It writes the cache even without `confirm`, so a read-only Panel refuses it (writes defaults to true).
    '/api/update': {
      async run(body) {
        if (!updates) throw new HttpError(403, 'updates are managed by the page that shows this panel')
        const rt = await getRuntime()
        const plan = await update.planUpdate(rt.paths, rt.env)
        const shown = update.shownPlan(plan)
        if (!optBool(body, 'confirm')) return { ...shown, updated: false }
        // The CLI is current and the skill is behind: `skill: true` updates it alone, as `sideby update --skill --yes` does.
        if (optBool(body, 'skill')) {
          if (plan.available || plan.method.kind === 'local')
            return { ...shown, updated: false, changed: true }
          const r = await update.applySkillOnly(rt.paths, plan.skill, rt.env)
          if (!r) return { ...shown, updated: false, changed: true }
          if (!r.ok) throw new UserError(r.message)
          return { ...shown, updated: false, skillUpdated: true, message: r.message }
        }
        // WHY: standalone Orca plugin catch-up from the Panel when the CLI is already current (ADR-0119).
        if (optBool(body, 'orcaPlugin')) {
          if (plan.available || plan.method.kind === 'local')
            return { ...shown, updated: false, changed: true }
          if (!plan.orcaPlugin?.outdated || !plan.orcaPlugin.canRun)
            return { ...shown, updated: false, changed: true }
          const r = await update.applyOrcaPluginOnly(rt.paths, rt.env, {
            packageDir: plan.method.packageDir,
            targetVersion: plan.current,
          })
          if (r.busy) throw new UserError(r.message)
          let orcaUpdated: boolean | undefined
          if (r.status === 'updated') orcaUpdated = true
          else if (r.status && r.status !== 'not-installed' && r.status !== 'up-to-date') orcaUpdated = false
          return {
            ...shown,
            updated: false,
            message: r.message,
            ...(r.status && r.status !== 'not-installed' ? { orcaPluginStatus: r.status } : {}),
            ...(orcaUpdated === undefined ? {} : { orcaPluginUpdated: orcaUpdated }),
            ...(r.message ? { orcaPluginMessage: r.message } : {}),
            ...(r.command ? { orcaPluginApprovalCommand: r.command } : {}),
            ...(r.details ? { orcaPluginApprovalDetails: r.details } : {}),
          }
        }
        // A confirmation that runs nothing always says why: the registry names another version (or none newer) now.
        if (body.version !== plan.latest || !plan.available)
          return { ...shown, updated: false, changed: true }
        const { backgroundPanelPort } = await import('./background.ts')
        const r = await update.applyUpdate(rt.paths, plan, rt.env, {
          panelPort: () => backgroundPanelPort(rt.paths),
          skillSync: 'background',
        })
        if (!r.ok) throw new UserError(r.message)
        return {
          ...shown,
          updated: true,
          message: r.message,
          restartedPanel: r.restartedPanel,
          refreshedApp: r.refreshedApp,
          ...(r.orcaPluginStatus === undefined ? {} : { orcaPluginStatus: r.orcaPluginStatus }),
          ...(r.orcaPluginUpdated === undefined ? {} : { orcaPluginUpdated: r.orcaPluginUpdated }),
          ...(r.orcaPluginMessage === undefined ? {} : { orcaPluginMessage: r.orcaPluginMessage }),
          ...(r.orcaPluginApprovalCommand === undefined
            ? {}
            : { orcaPluginApprovalCommand: r.orcaPluginApprovalCommand }),
          ...(r.orcaPluginApprovalDetails === undefined
            ? {}
            : { orcaPluginApprovalDetails: r.orcaPluginApprovalDetails }),
          ...(r.skillUpdated === undefined ? {} : { skillUpdated: r.skillUpdated }),
          ...(r.skillMessage === undefined ? {} : { skillMessage: r.skillMessage }),
          ...(r.skillSyncStarted === undefined ? {} : { skillSyncStarted: r.skillSyncStarted }),
        }
      },
    },
    // The Local Build switch (ADR-0024): without `confirm` the current status; with it, `to` goes behind the global
    // `sideby` and a background Panel restarts from it. The page then waits for the new build and reloads.
    '/api/local': {
      async run(body) {
        if (!updates) throw new HttpError(403, 'updates are managed by the page that shows this panel')
        const to = body.to
        if (to !== 'local' && to !== 'npm') throw new HttpError(400, '"to" must be "local" or "npm"')
        const rt = await getRuntime()
        const lb = await import('../core/local-build.ts')
        const d = await switchDirs(rt, await update.installMethod(rt.env))
        if (!d)
          throw new UserError('`npm prefix -g` failed; switching needs npm on PATH and an npm global install')
        if (!optBool(body, 'confirm')) return { ...(await lb.localStatus(d)), to, switched: false }
        const { backgroundPanelPort } = await import('./background.ts')
        // The skill fetch can outlast what a Portal waits for: it runs on its own, and the answer comes at once.
        const r = await lb.switchLocal(rt.paths, d, to, rt.env, {
          panelPort: () => backgroundPanelPort(rt.paths),
          skillSync: 'background',
        })
        if (!r.ok) throw new UserError(r.message)
        return {
          ...(await lb.localStatus(d)),
          to,
          switched: !r.unchanged,
          message: r.message,
          restartedPanel: r.restartedPanel,
          ...(r.orcaPluginStatus === undefined ? {} : { orcaPluginStatus: r.orcaPluginStatus }),
          ...(r.orcaPluginUpdated === undefined ? {} : { orcaPluginUpdated: r.orcaPluginUpdated }),
          ...(r.orcaPluginMessage === undefined ? {} : { orcaPluginMessage: r.orcaPluginMessage }),
          ...(r.orcaPluginApprovalCommand === undefined
            ? {}
            : { orcaPluginApprovalCommand: r.orcaPluginApprovalCommand }),
          ...(r.orcaPluginApprovalDetails === undefined
            ? {}
            : { orcaPluginApprovalDetails: r.orcaPluginApprovalDetails }),
          ...(r.skillSyncStarted === undefined ? {} : { skillSyncStarted: r.skillSyncStarted }),
        }
      },
    },
    // The Auto Update switch: config `update.auto`, shown as a diff first like every config change.
    '/api/update/settings': {
      writes: (body) => body.confirm === true,
      async run(body) {
        if (!updates) throw new HttpError(403, 'updates are managed by the page that shows this panel')
        if (typeof body.auto !== 'boolean') throw new HttpError(400, '"auto" must be true or false')
        const auto = body.auto
        const rt = await getRuntime()
        const r = await editConfigUpdate(rt.paths.configFile, (cur) => ({ ...cur, auto }), {
          dryRun: !optBool(body, 'confirm'),
        })
        return {
          ...r,
          applied: optBool(body, 'confirm') && r.changed,
          file: tildify(rt.paths.configFile, rt.paths.home),
        }
      },
    },
    // Display Order (spec §3.25): replaces config `display`, or removes it for null. The drag itself is the preview.
    '/api/display-order': {
      async run(body) {
        const display = displayBody(body)
        const rt = await getRuntime()
        return { display: await rt.setDisplayOrder(display) }
      },
    },
    // ADR-0095: Pause or resume a Family or Account from the Panel using the same planner as CLI.
    '/api/disabled': {
      async run(body) {
        const rt = await getRuntime()
        if (body.undo !== undefined) {
          const u = body.undo as Record<string, unknown>
          const strArr = (v: unknown): string[] | null =>
            Array.isArray(v) && v.length <= 200 && v.every((x) => typeof x === 'string')
              ? (v as string[])
              : null
          if (
            !u ||
            typeof u !== 'object' ||
            Array.isArray(u) ||
            typeof u.family !== 'string' ||
            !rt.families.has(u.family) ||
            (u.familyAction !== 'none' && u.familyAction !== 'add' && u.familyAction !== 'remove')
          ) {
            throw new HttpError(400, 'invalid disabled undo payload')
          }
          const addAccounts = strArr(u.addAccounts)
          const removeAccounts = strArr(u.removeAccounts)
          const addKeep = strArr(u.addKeep)
          const removeKeep = strArr(u.removeKeep)
          if (!addAccounts || !removeAccounts || !addKeep || !removeKeep) {
            throw new HttpError(400, 'invalid disabled undo lists')
          }
          const patch: DisabledUndoPatch = {
            family: u.family,
            familyAction: u.familyAction,
            addAccounts,
            removeAccounts,
            addKeep,
            removeKeep,
          }
          const disabled = await rt.setDisabled((current) => applyDisabledUndoPatch(current, patch))
          return { disabled, changed: true, undone: true }
        }
        const target = optString(body, 'target')
        if (!target) throw new HttpError(400, '"target" is required')
        if (typeof body.disable !== 'boolean') throw new HttpError(400, '"disable" must be true or false')
        const disable = body.disable
        const all = body.all === true
        let keepNames: string[] | undefined
        if (body.keep !== undefined) {
          if (
            !Array.isArray(body.keep) ||
            !body.keep.every((x) => typeof x === 'string' && x.trim().length > 0)
          )
            throw new HttpError(400, '"keep" must be a list of account names or refs')
          keepNames = body.keep as string[]
        }
        const accounts: readonly Account[] = await rt.accounts()
        let plan!: ReturnType<typeof planDisabledChange>
        let beforeState: DisabledConfig | undefined
        let fam!: string
        let buildPlan: (current: DisabledConfig | undefined) => ReturnType<typeof planDisabledChange>
        if (rt.families.has(target)) {
          fam = target
          if (!disable && (keepNames !== undefined || all))
            throw new HttpError(400, '"keep" and "all" only apply when disabling a family')
          if (keepNames !== undefined && all) throw new HttpError(400, 'choose "keep" or "all", not both')
          let resolvedKeep: string[] | undefined
          if (keepNames !== undefined) {
            resolvedKeep = []
            for (const tok of keepNames) {
              const byName: Account | undefined = accounts.find((x) => x.family === target && x.name === tok)
              const acc: Account = byName ?? (await rt.resolve(tok))
              if (acc.family !== target)
                throw new HttpError(400, `${tok} (${acc.ref}) belongs to ${acc.family}, not ${target}`)
              const peers = new Set([acc.ref, ...(await rt.sameLogin(acc))])
              for (const member of accounts) if (peers.has(member.ref)) resolvedKeep.push(member.name)
            }
          }
          const apiNames = accounts.filter((x) => x.family === target && x.kind === 'api').map((x) => x.name)
          buildPlan = (current) =>
            planDisabledChange({
              current,
              kind: 'family',
              family: target,
              target,
              disable,
              apiNames,
              ...(resolvedKeep !== undefined ? { keepNames: resolvedKeep } : {}),
              ...(all ? { all: true } : {}),
            })
        } else {
          if (keepNames !== undefined || all)
            throw new HttpError(400, '"keep" and "all" apply to a family, not an account')
          const account = await rt.resolve(target)
          fam = account.family
          const peers = new Set([account.ref, ...(await rt.sameLogin(account))])
          const names = accounts.filter((x) => peers.has(x.ref)).map((x) => x.name)
          buildPlan = (current) =>
            planDisabledChange({
              current,
              kind: 'account',
              family: account.family,
              target: account.ref,
              disable,
              accountKind: account.kind,
              names,
            })
        }
        const disabled = await rt.setDisabled((current) => {
          beforeState = current
          plan = buildPlan(current)
          return plan.next
        })
        const undo = plan.changed ? buildDisabledUndoPatch(fam, beforeState, plan.next) : null
        return { disabled, changed: plan.changed, kept: plan.kept, undo }
      },
    },
    '/api/accounts/remove': {
      async run(body) {
        const ref = optString(body, 'ref')
        if (!ref) throw new HttpError(400, '"ref" is required')
        const confirm = optBool(body, 'confirm')
        const rt = await getRuntime()
        if (!confirm) {
          const plan = await rt.removeAccountPlan(ref)
          return {
            plan: {
              ...plan,
              dir: tildify(plan.dir, rt.paths.home),
              ...(plan.appData ? { appData: tildify(plan.appData, rt.paths.home) } : {}),
            },
          }
        }
        const removed = await rt.removeAccount(ref)
        return {
          removed: {
            ...removed,
            dir: tildify(removed.dir, rt.paths.home),
            trashedTo: tildify(removed.trashedTo, rt.paths.home),
            ...(removed.appDataTrashedTo
              ? { appDataTrashedTo: tildify(removed.appDataTrashedTo, rt.paths.home) }
              : {}),
          },
        }
      },
    },
    // ADR-0144 (spec §3.66): the plan without `confirm`, the merge with it; paths are shown from `~`.
    '/api/accounts/merge': {
      async run(body) {
        const ref = optString(body, 'ref')
        if (!ref) throw new HttpError(400, '"ref" is required')
        const rt = await getRuntime()
        const home = rt.paths.home
        const short = (text: string) => text.split(`${home}/`).join('~/')
        if (!optBool(body, 'confirm')) {
          const plan = await rt.mergeAccountPlan(ref)
          return {
            plan: {
              ...plan,
              dir: tildify(plan.dir, home),
              ...(plan.appData ? { appData: tildify(plan.appData, home) } : {}),
              ...(plan.blocked
                ? {
                    blocked: {
                      ...plan.blocked,
                      message: short(plan.blocked.message),
                      ...(plan.blocked.path ? { path: tildify(plan.blocked.path, home) } : {}),
                    },
                  }
                : {}),
            },
          }
        }
        try {
          // WHY: the user confirms the plan they saw; the folder or the config may be another one since.
          const fingerprint = optString(body, 'fingerprint')
          if (!fingerprint) throw new HttpError(400, '"fingerprint" of the plan is required')
          const merged = await rt.mergeAccount(ref, { fingerprint })
          return {
            merged: {
              ...merged,
              dir: tildify(merged.dir, home),
              trashedTo: tildify(merged.trashedTo, home),
              record: tildify(merged.record, home),
              ...(merged.shellInitFiles
                ? {
                    shellInitFiles: merged.shellInitFiles.map((f) =>
                      f.message ? { ...f, message: short(f.message) } : f,
                    ),
                  }
                : {}),
              ...(merged.appDataTrashedTo
                ? { appDataTrashedTo: tildify(merged.appDataTrashedTo, home) }
                : {}),
            },
          }
        } catch (err) {
          if (err instanceof MergeError && err.detail) throw new HttpError(400, short(err.detail), err.code)
          if (err instanceof UserError) throw new HttpError(400, short(err.message), err.code)
          throw err
        }
      },
    },
    // Asks every Family that fetches Quota again now, and waits (spec §3.26); the page reloads its state after. With
    // `account`, only that Account (its Same Login is asked once): the one ask after a jump to the vendor's page.
    '/api/quota/refresh': {
      async run(body) {
        const rt = await getRuntime()
        const account = optString(body, 'account')
        await rt.refreshQuota(account ? [await rt.resolve(account)] : undefined)
        return { ok: true }
      },
    },
    // Using a Limit Reset (spec §3.40, ADR-0072). Without `confirm`: the plan, read from the Host now, and the
    // operation to confirm; nothing is spent. With `confirm` and that `operationId`: one spend, which cannot be
    // undone, then the Quota read again. Beside the write queue: the Runtime's own lock makes spends take turns, and
    // a Host that is slow to answer must not hold other changes back.
    '/api/quota/reset': {
      queued: false,
      async run(body) {
        const ref = optString(body, 'account')
        if (!ref) throw new HttpError(400, '"account" is required')
        const rt = await getRuntime()
        const account = await rt.resolve(ref)
        if (!optBool(body, 'confirm')) return { plan: await rt.limitResetPlan(account) }
        const operationId = optString(body, 'operationId')
        if (!operationId) throw new HttpError(400, '"operationId" is required to confirm')
        return { result: await rt.limitResetUse(account, operationId) }
      },
    },
    // Opens the vendor's page where a Limit Reset is spent (Claude Code, ADR-0072): in the Browser Profile the page
    // names, else the Account's own when one is known, else the default browser. It starts a program, so a read-only
    // Panel refuses it.
    '/api/quota/reset/open': {
      async run(body) {
        const ref = optString(body, 'account')
        if (!ref) throw new HttpError(400, '"account" is required')
        const rt = await getRuntime()
        const r = await openVendorPage(rt, await rt.resolve(ref), optString(body, 'profile'))
        return { ref: r.ref, url: r.url, ...(r.profile ? { profile: r.profile } : {}) }
      },
    },
    // A Family's Quota check on or off: config `quota.check.<family>` (spec §3.26).
    '/api/quota/check': {
      async run(body) {
        const family = optString(body, 'family')
        if (!family) throw new HttpError(400, '"family" is required')
        if (typeof body.on !== 'boolean') throw new HttpError(400, '"on" must be true or false')
        const rt = await getRuntime()
        return { family, ...(await rt.setQuotaCheck(family, body.on)) }
      },
    },
    // Progress Reminders on with `every` minutes, or off with null: config `progress` (spec §3.42).
    '/api/progress': {
      async run(body) {
        const every = body.every
        if (every !== null && !validEvery(every))
          throw new HttpError(400, '"every" must be whole minutes from 1 to 240, or null to turn it off')
        const rt = await getRuntime()
        const r = await rt.setProgress(validEvery(every) ? every : undefined)
        return { changed: r.changed, ...(r.after === undefined ? {} : { every: r.after }) }
      },
    },
    // The Panel's theme and language (spec §3.29): config `panel.theme` and `panel.language`; null removes one.
    '/api/panel/settings': {
      async run(body) {
        const patch: Parameters<typeof editConfigPanel>[1] = {}
        for (const [k, v] of Object.entries(body)) {
          if (k === 'theme') {
            if (v !== null && !PANEL_THEMES.some((x) => x === v))
              throw new HttpError(400, '"theme" must be "system", "light", "dark" or null')
            patch.theme = v as PanelConfig['theme'] | null
          } else if (k === 'language') {
            if (v !== null && !PANEL_LANGUAGES.some((x) => x === v))
              throw new HttpError(400, '"language" must be "auto", "en", "zh" or null')
            patch.language = v as PanelConfig['language'] | null
          } else throw new HttpError(400, `unknown setting "${k}"`)
        }
        if (!Object.keys(patch).length) throw new HttpError(400, 'send "theme" or "language"')
        const rt = await getRuntime()
        const r = await editConfigPanel(rt.paths.configFile, patch)
        return { changed: r.changed, panel: r.after ?? {} }
      },
    },
    // Start at login (spec §3.29, ADR-0029) and the Menu Bar Item (spec §3.31, ADR-0034). Without `confirm` the plan:
    // the file and what it starts, nothing is written. With it, a fresh plan runs only while it starts what the person
    // saw (`programArguments`).
    '/api/autostart': loginItemRoute(PANEL_AGENT),
    '/api/menubar': loginItemRoute(MENUBAR_AGENT),
    // "Can't see the icon?": System Settings › Menu Bar, where macOS 26 and later ask to allow it.
    '/api/menubar/settings': {
      async run() {
        const rt = await getRuntime()
        if (!(await openMenuBarSettings(autostartCtx(rt))))
          throw new UserError('Could not open System Settings; open it yourself and choose Menu Bar')
        return { opened: true }
      },
    },
    // The shortcut that opens the menu bar item (spec §3.31): `keys` as `sideby menubar hotkey` takes it.
    '/api/menubar/hotkey': {
      async run(body) {
        const keys = optString(body, 'keys')
        if (!keys) throw new HttpError(400, '"keys" is required, such as "ctrl+opt+s", "off" or "default"')
        const rt = await getRuntime()
        const r = await setMenubarHotkey({
          configFile: rt.paths.configFile,
          stateDir: rt.paths.stateDir,
          value: keys,
          ctx: autostartCtx(rt),
        })
        return r
      },
    },
    // How the menu bar item lists accounts (spec §3.31): `sort` as `sideby menubar sort` takes it.
    '/api/menubar/sort': {
      async run(body) {
        const sort = optString(body, 'sort')
        if (!sort) throw new HttpError(400, '"sort" is required: "order" or "room"')
        const rt = await getRuntime()
        return setMenubarSort({ configFile: rt.paths.configFile, value: sort, ctx: autostartCtx(rt) })
      },
    },
    // Undo for the quota setup above; the Runtime turns a teardown that throws into `{ ok: false, message }`.
    '/api/quota/teardown': {
      async run(body) {
        const family = optString(body, 'family')
        if (!family) throw new HttpError(400, '"family" is required')
        const rt = await getRuntime()
        return { family, result: await rt.quotaSetup(family).teardown() }
      },
    },
    // WHY: ADR-0096 Orca Antigravity Chat routing status, default account selector, and preview/confirm shim setup.
    '/api/orca/status': {
      writes: () => false,
      queued: false,
      async run() {
        return coalesce('orca:status', async () => {
          const rt = await getRuntime()
          const home = rt.paths.home
          const [st, { orcaPluginStatus }, { ownPackageDir }] = await Promise.all([
            rt.orcaStatus(),
            import('../core/orca-plugin.ts'),
            import('../core/update.ts'),
          ])
          const packageDir = await ownPackageDir().catch(() => undefined)
          const plugin = await orcaPluginStatus(home, rt.env, packageVersion(), {
            ...(packageDir ? { packageDir } : {}),
            fast: true,
          }).catch(() => undefined)
          return {
            shim: {
              ...st.shim,
              shimPath: tildify(st.shim.shimPath, home),
              shimDir: tildify(st.shim.shimDir, home),
              profileFile: tildify(st.shim.profileFile, home),
              ...(st.shim.realAgyPath ? { realAgyPath: tildify(st.shim.realAgyPath, home) } : {}),
              ...(st.shim.shadowedBy ? { shadowedBy: tildify(st.shim.shadowedBy, home) } : {}),
            },
            orca: st.orca,
            ...(plugin ? { plugin } : {}),
            target: st.target,
            options: st.options,
            autoTag: st.autoTag,
            surface: st.surface,
            agyAccountCount: st.agyAccountCount,
            nonMainBoundCount: st.nonMainBoundCount,
          }
        })
      },
    },
    '/api/orca/target': {
      writes: () => true,
      async run(body) {
        const value = optString(body, 'value')
        if (!value) throw new HttpError(400, '"value" is required')
        const rt = await getRuntime()
        try {
          return await rt.orcaTargetApply(value)
        } catch (err) {
          if (err instanceof UserError) throw new HttpError(400, err.message, err.code)
          throw err
        }
      },
    },
    '/api/orca/auto-tag': {
      writes: () => true,
      async run(body) {
        if (typeof body.enabled !== 'boolean') throw new HttpError(400, '"enabled" must be a boolean')
        const rt = await getRuntime()
        return await rt.orcaAutoTagApply(body.enabled)
      },
    },
    '/api/orca/surface': {
      writes: () => true,
      async run(body) {
        const surface = optString(body, 'surface')
        if (surface !== 'chat' && surface !== 'terminal')
          throw new HttpError(400, '"surface" must be "chat" or "terminal"')
        const rt = await getRuntime()
        return await rt.orcaSurfaceApply(surface)
      },
    },
    '/api/orca/setup': {
      writes: () => true,
      async run(body) {
        const rt = await getRuntime()
        const home = rt.paths.home
        try {
          if (body.apply === true) {
            const res = await rt.orcaSetupApply()
            return {
              applied: true,
              shimPath: tildify(res.shimPath, home),
              profileFile: tildify(res.profileFile, home),
              shell: res.shell,
              shimWritten: res.shimWritten,
              profileStatus: res.profileResult.status,
              importedLegacy: res.importedLegacy,
              snapshottedChats: res.snapshottedChats,
            }
          }
          const plan = await rt.orcaSetupPlan()
          return {
            applied: false,
            changed: plan.changed,
            shimPath: tildify(plan.shimPath, home),
            profileFile: tildify(plan.profileFile, home),
            profileShell: plan.profileShell,
            block: plan.block,
            ...(plan.realAgyPath ? { realAgyPath: tildify(plan.realAgyPath, home) } : {}),
          }
        } catch (err) {
          if (err instanceof UserError) throw new HttpError(400, err.message, err.code)
          throw err
        }
      },
    },
    '/api/orca/teardown': {
      writes: () => true,
      async run(body) {
        const rt = await getRuntime()
        const home = rt.paths.home
        try {
          if (body.apply === true) {
            const res = await rt.orcaTeardownApply()
            return {
              applied: true,
              shimRemoved: res.shimRemoved,
              profileStatus: res.profileResult.status,
              shimPath: tildify(res.shimPath, home),
              profileFile: tildify(res.profileFile, home),
              nonMainBoundCount: res.nonMainBoundCount,
            }
          }
          const plan = await rt.orcaTeardownPlan()
          return {
            applied: false,
            changed: plan.changed,
            shimPath: tildify(plan.shimPath, home),
            profileFile: tildify(plan.profileFile, home),
            shimExists: plan.shimExists,
            profileAdded: plan.profileAdded,
            nonMainBoundCount: plan.nonMainBoundCount,
          }
        } catch (err) {
          if (err instanceof UserError) throw new HttpError(400, err.message, err.code)
          throw err
        }
      },
    },
    // WHY: guided preview-then-approve Orca plugin install, update, uninstall, and open from the Panel (ADR-0119).
    '/api/orca/plugin': {
      writes: () => true,
      async run(body) {
        const action = optString(body, 'action')
        if (action !== 'install' && action !== 'update' && action !== 'uninstall' && action !== 'open') {
          throw new HttpError(400, '"action" must be "install", "update", "uninstall", or "open"')
        }
        const apply = body.apply === true
        const fingerprint = optString(body, 'fingerprint')
        const rt = await getRuntime()
        const home = rt.paths.home
        const [op, { clearOrcaPluginNotice, ownPackageDir }] = await Promise.all([
          import('../core/orca-plugin.ts'),
          import('../core/update.ts'),
        ])
        const packageDir = await ownPackageDir().catch(() => undefined)
        const current = packageVersion()
        if (action === 'open') {
          return await op.openOrcaPlugin(home, rt.env)
        }
        if (action === 'uninstall') {
          const st = await op.orcaPluginStatus(home, rt.env, current, {
            ...(packageDir ? { packageDir } : {}),
            fast: true,
          })
          if (!apply) {
            return {
              applied: false,
              installed: st.installed,
              version: st.version ?? null,
              status: st.installed ? 'uninstall-ready' : 'not-installed',
            }
          }
          const r = await op.uninstallOrcaPlugin(home, rt.env)
          if (r.status === 'uninstalled') await clearOrcaPluginNotice(rt.paths)
          return { applied: r.status === 'uninstalled', ...r }
        }
        if (action === 'install') {
          if (!packageDir) throw new HttpError(500, 'could not locate the sideby package directory')
          if (!apply) {
            const preview = await op.previewOrcaPluginInstall(home, rt.env, { packageDir })
            return { applied: false, ...preview }
          }
          // ADR-0152: removing the older copy beside the catalog copy installs nothing, so Orca gives no fingerprint.
          const { oldCopy } = await op.readInstalledOrcaPlugin(home, rt.env)
          if (fingerprint ? !op.isValidOrcaApproveFingerprint(fingerprint) : !oldCopy) {
            throw new HttpError(
              400,
              'a valid Orca approval "fingerprint" is required to approve installation',
            )
          }
          const r = await op.applyOrcaPluginInstall(home, rt.env, {
            packageDir,
            ...(fingerprint ? { fingerprint } : { removeOnly: true }),
          })
          if (r.status === 'installed' || r.status === 'already-installed') {
            await clearOrcaPluginNotice(rt.paths)
          }
          return { applied: r.status === 'installed', ...r }
        }
        if (!apply) {
          if (fingerprint) {
            throw new HttpError(400, '"fingerprint" is only accepted when "apply" is true')
          }
          const st = await op.orcaPluginStatus(home, rt.env, current, {
            ...(packageDir ? { packageDir } : {}),
            fast: true,
          })
          return {
            applied: false,
            installed: st.installed,
            version: st.version ?? null,
            outdated: st.outdated,
            ...(st.sourceMoved ? { sourceMoved: true } : {}),
            status: !st.installed
              ? 'not-installed'
              : st.sourceMoved
                ? 'source-moved'
                : st.outdated
                  ? 'update-ready'
                  : 'up-to-date',
            ...(st.sourceMoved && st.installCommand
              ? { command: st.installCommand }
              : st.updateCommand
                ? { command: st.updateCommand }
                : {}),
          }
        }
        if (!packageDir) throw new HttpError(500, 'could not locate the sideby package directory')
        if (fingerprint && !op.isValidOrcaApproveFingerprint(fingerprint)) {
          throw new HttpError(400, 'invalid Orca approval "fingerprint"')
        }
        const r = await op.applyOrcaPluginUpdate(home, rt.env, {
          packageDir,
          targetVersion: current,
          ...(fingerprint ? { fingerprint } : {}),
        })
        if (r.status === 'updated' || r.status === 'up-to-date') {
          await clearOrcaPluginNotice(rt.paths)
        }
        return { applied: r.status === 'updated' || r.status === 'up-to-date', ...r }
      },
    },
  }

  // An AI Task attachment (spec §3.28 "附件"): the body is the file itself, streamed into the staging folder rather than
  // read into memory, with its own size limit. The type comes from its first bytes; `Content-Type` is not trusted.
  const receiveAttachment = async (req: IncomingMessage) => {
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES)
      throw new HttpError(413, 'This file is over 200 MB; attach a smaller one.')
    try {
      // Stopping early (a wrong type, too big) must not destroy the socket the answer goes out on.
      const { id, kind, bytes } = await stageUpload(
        (await getRuntime()).paths,
        req.iterator({ destroyOnReturn: false }),
      )
      return { id, kind, bytes }
    } catch (err) {
      const code = (err as UserError).code
      if (code === 'attachment-too-large') throw new HttpError(413, (err as Error).message)
      if (code === 'attachment-type') throw new HttpError(415, (err as Error).message)
      // The staging folder is full: the server's own limit, whatever the page allows.
      if (code === 'attachment-quota') throw new HttpError(507, (err as Error).message, code)
      throw err
    }
  }

  // A "Send to it" screenshot: staged like an AI Task attachment, but only an image is kept, and the stream stops at
  // the image limit whatever the file turns out to be.
  const receiveImage = async (req: IncomingMessage) => {
    const max = ATTACHMENT_LIMITS.image
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > max) throw new HttpError(413, IMAGE_TOO_BIG)
    const rt = await getRuntime()
    let staged: Awaited<ReturnType<typeof stageUpload>>
    try {
      staged = await stageUpload(
        rt.paths,
        capped(req.iterator({ destroyOnReturn: false }), max, IMAGE_TOO_BIG),
      )
    } catch (err) {
      const code = (err as UserError).code
      if (code === 'attachment-too-large') throw new HttpError(413, IMAGE_TOO_BIG)
      if (code === 'attachment-type') throw new HttpError(415, IMAGE_ONLY)
      if (code === 'attachment-quota') throw new HttpError(507, (err as Error).message, code)
      throw err
    }
    if (staged.kind !== 'image') {
      await removeStaged(rt.paths, [staged.id])
      throw new HttpError(415, IMAGE_ONLY)
    }
    return { id: staged.id, kind: staged.kind, bytes: staged.bytes }
  }
  // Routes whose body is a file rather than a JSON object.
  const uploads: Record<string, (req: IncomingMessage) => Promise<unknown>> = {
    [ATTACH_ROUTE]: receiveAttachment,
    [SEND_ATTACH_ROUTE]: receiveImage,
  }

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const came = Date.now()
    let reqUrl: URL
    try {
      reqUrl = new URL(req.url ?? '/', 'http://x')
    } catch {
      return false
    }
    const pathname = reqUrl.pathname
    if (basePath && pathname !== basePath && !pathname.startsWith(`${basePath}/`)) return false
    const sub = pathname.slice(basePath.length) || '/'

    try {
      const host = (req.headers.host ?? '').toLowerCase()
      if (!allowed.has(host)) throw new HttpError(403, 'host not allowed')
      const method = req.method ?? 'GET'
      if (view === 'network' && (method === 'GET' || method === 'HEAD') && !NETWORK_GET_ROUTES.has(sub))
        throw new HttpError(404, 'not found')

      if (method === 'GET' || method === 'HEAD') {
        const launch = view === 'accounts' ? /^\/launch\/([^/]{1,64})$/.exec(sub) : null
        if (launch) {
          // An Orca Launch Link (spec §3.55, ADR-0114, ADR-0115): a GET only shows what the button would do.
          const nonce = randomBytes(16).toString('base64')
          const rt = await getRuntime()
          const found = await readLaunchLink(rt.paths.stateDir, launch[1]!)
          const configured = lang === 'auto' ? rt.config.panel?.language : lang
          const pageLang: LaunchPageLang =
            configured === 'zh' || configured === 'en'
              ? configured
              : /^zh\b/i.test(String(req.headers['accept-language'] ?? ''))
                ? 'zh'
                : 'en'
          res.writeHead(found.state === 'ok' ? 200 : found.state === 'expired' ? 410 : 404, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
            'referrer-policy': 'no-referrer',
            'content-security-policy': [
              "default-src 'none'",
              `script-src 'nonce-${nonce}'`,
              `style-src 'nonce-${nonce}'`,
              "connect-src 'self'",
              "img-src 'self' data:",
              "base-uri 'none'",
              "form-action 'none'",
              "frame-ancestors 'self'",
            ].join('; '),
          })
          if (method === 'HEAD') {
            res.end()
            return true
          }
          const link = found.state === 'ok' ? found.link : undefined
          res.end(
            renderLaunchPage({
              basePath,
              nonce,
              theme,
              lang: pageLang,
              state: found.state,
              ...(link
                ? {
                    id: link.id,
                    token,
                    confirm: issueConfirm(link.id),
                    expiresAt: link.expiresAt,
                    ...(link.title ? { title: link.title } : {}),
                    ...(link.action === 'switch'
                      ? {
                          action: 'switch' as const,
                          terminal: link.terminalTitle ?? link.terminal,
                          ...(link.worktree ? { repo: tildify(link.worktree, rt.paths.home) } : {}),
                        }
                      : {
                          repo: tildify(link.repo, rt.paths.home),
                          agent: `${link.agent} (Orca: ${LAUNCH_AGENTS[link.agent]})`,
                          prompt: link.prompt,
                        }),
                  }
                : {}),
            }),
          )
          return true
        }
        if (sub === '/' || sub === '/index.html') {
          const nonce = randomBytes(16).toString('base64')
          // ADR-0114: where this Panel is opened, so `sideby orca launch-link` links to it.
          const address = `http://${host}${basePath}`
          // WHY: call getRuntime() at most once per GET / instead of separately for panel address, panel config, and colors.
          const rt =
            method === 'HEAD' || view === 'network' ? undefined : await getRuntime().catch(() => undefined)
          if (rt?.paths?.stateDir && view === 'accounts' && !readOnly) {
            void recordPanelAddress(rt.paths.stateDir, address).catch(() => {})
          }
          // The theme and language in config (spec §3.29), so the first paint has them; a config that cannot be
          // read leaves the defaults, and /api/state reports the problem.
          const panel = rt?.config?.panel
          // The user's Theme under the Portal's colors (spec §3.34): `?theme=preview` shows the Theme `sideby theme
          // preview` set, for this load only. A Theme that cannot be read leaves the default and Settings says why.
          const preview = reqUrl.searchParams.get('theme') === 'preview'
          const colors = !rt?.paths
            ? undefined
            : await (async () =>
                (preview ? await previewColors(rt.paths) : undefined) ??
                (rt.config?.panel?.colorTheme && rt.config.panel.colorTheme !== NO_THEME
                  ? await resolveColors(rt.paths, rt.config.panel.colorTheme)
                  : undefined))().catch(() => undefined)
          // No Theme chosen: the page's own tokens (the Default Theme) under the Portal's. A chosen Theme, even the
          // Default one, wins over the Portal's colors.
          const pageTheme = colors ? layerTheme(colors, theme) : theme
          res.writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
            'referrer-policy': 'no-referrer',
            'content-security-policy': [
              "default-src 'none'",
              `script-src 'nonce-${nonce}'`,
              `style-src 'nonce-${nonce}'`,
              "connect-src 'self'",
              "img-src 'self' data:",
              "base-uri 'none'",
              "form-action 'none'",
              "frame-ancestors 'self'",
            ].join('; '),
          })
          res.end(
            method === 'HEAD'
              ? undefined
              : view === 'network'
                ? renderNetworkPage({ basePath, token, nonce, version, theme, lang })
                : renderPage({
                    basePath,
                    token,
                    nonce,
                    version,
                    build,
                    local,
                    readOnly,
                    theme: pageTheme,
                    lang,
                    updates,
                    ...(ask ? { ask } : {}),
                    ...(openBridge ? { open: openBridge } : {}),
                    ...(panel ? { panel } : {}),
                  }),
          )
          return true
        }
        // The mark, for a Portal's tab and for this page's favicon (ADR-0006 amendment).
        if (sub === '/icon.svg' || sub === '/favicon.svg') {
          const asset = STATIC_SVGS[sub]
          if (req.headers['if-none-match'] === asset.etag) {
            res.writeHead(304, {
              etag: asset.etag,
              'cache-control': 'no-cache',
              'x-content-type-options': 'nosniff',
            })
            res.end()
            return true
          }
          res.writeHead(200, {
            'content-type': 'image/svg+xml; charset=utf-8',
            'cache-control': 'no-cache',
            etag: asset.etag,
            'x-content-type-options': 'nosniff',
          })
          res.end(method === 'HEAD' ? undefined : asset.body)
          return true
        }
        if (sub === '/api/health') {
          sendRawJson(res, 200, healthJson)
          return true
        }
        // The page fetches a fresh token here after the server restarted (a new process, a new token).
        // It reveals nothing a same-origin read of the page does not; a cross-site page cannot read it.
        if (sub === '/api/session') {
          if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'origin not allowed')
          sendRawJson(res, 200, sessionJson)
          return true
        }
        // Themes (spec §3.34): every Theme with its swatches and problems, and the one in use.
        if (sub === '/api/themes') {
          send(res, 200, await coalesce('themes', async () => themesView(await getRuntime(), theme)))
          return true
        }
        if (sub === '/api/terminals') {
          send(res, 200, await coalesce('terminals', async () => terminalsView(await getRuntime())))
          return true
        }
        // Start at login (spec §3.29): its state only; turning it on or off is the POST of the same path.
        if (sub === '/api/autostart' || sub === '/api/menubar') {
          send(
            res,
            200,
            await coalesce(`loginItem:${sub}`, async () =>
              loginItemView(await getRuntime(), sub === '/api/menubar' ? MENUBAR_AGENT : PANEL_AGENT),
            ),
          )
          return true
        }
        // Held until a Quota file changes or 25 s pass (spec §3.45, ADR-0084).
        if (sub === '/api/changes') {
          const raw = reqUrl.searchParams.get('since')
          const since = method === 'GET' && raw !== null && /^\d{1,15}$/.test(raw) ? Number(raw) : null
          const gone = new Promise((done) => res.once('close', done))
          const answer = await changes.wait(since, gone)
          if (!res.destroyed) send(res, 200, answer)
          return true
        }
        if (sub === '/api/state') {
          // WHY: coalesce concurrent /api/state polls and reuse one Runtime for both buildState and liveWithin.
          // WHY: ADR-0167 the page says when the user just opened it or came back; its own rounds do not.
          const looking = reqUrl.searchParams.get('looking') === '1'
          if (looking) dropEarlyReadings(readings, Date.now())
          const state = await coalesce(looking ? 'state-looking' : 'state', async () => {
            const rt = await getRuntime()
            return buildState(rt, {
              version,
              build,
              readOnly,
              updates,
              readings,
              looking,
              browser: browserCached,
              // The Next pick waits for the running sessions, so it never shows a pick that moves once they are known.
              // A scan that could not list the running programs or left Accounts out counts as not known, like one
              // that came too late.
              live: async () => {
                const scan = await liveWithin(rt, LIVE_STATE_MS, null)
                return scan?.complete ? scan.ids : null
              },
            })
          })
          send(res, 200, state)
          return true
        }
        if (Object.hasOwn(routes, sub) || Object.hasOwn(uploads, sub)) throw new HttpError(405, 'use POST')
        throw new HttpError(404, 'not found')
      }

      if (method !== 'POST') throw new HttpError(405, 'method not allowed')
      if (view === 'network' && !NETWORK_POST_ROUTES.has(sub)) throw new HttpError(404, 'not found')
      const route = Object.hasOwn(routes, sub) ? routes[sub] : undefined
      const upload = Object.hasOwn(uploads, sub) ? uploads[sub] : undefined
      if (!route && !upload) throw new HttpError(404, 'not found')
      const origin = req.headers.origin
      if (!origin || origin.toLowerCase() !== `http://${host}`) throw new HttpError(403, 'origin not allowed')
      const given = req.headers['x-sideby-token']
      if (typeof given !== 'string' || !sameSecret(given, token))
        throw new HttpError(403, 'missing or wrong x-sideby-token; reload the page', 'bad-token')
      if (!route) {
        // An upload writes a file: a read-only Panel refuses it before reading a byte.
        if (readOnly) throw new HttpError(403, 'this panel is read-only')
        send(res, 200, await upload!(req))
        return true
      }
      const body = (await readBody(req)) as Record<string, unknown>
      const isWrite = route.writes?.(body) ?? true
      if (readOnly && isWrite) throw new HttpError(403, 'this panel is read-only')
      if (isWrite) {
        rtInFlight = null
        inFlightReads.clear()
      }
      // Reads that record history (doctor) also run in this queue, so overlapping checks merge in order.
      const gone = new AbortController()
      res.once('close', () => gone.abort())
      const result = await (route.queued === false
        ? route.run(body, gone.signal, came)
        : serial(() => {
            if (isWrite) rtInFlight = null
            return route.run(body, gone.signal, came)
          }))
      // A change may concern an Account whose read began before it: the next state reads again.
      if (isWrite) invalidateReads()
      if (!res.destroyed) send(res, 200, result)
      return true
    } catch (err) {
      if (res.headersSent) {
        res.end()
        return true
      }
      if (err instanceof HttpError) {
        const body = err.code ? { error: err.message, code: err.code } : { error: err.message }
        // A refused body (too big, or an upload stopped early) is left unread: close the connection after answering.
        const unread = err.status === 413 || (Object.hasOwn(uploads, sub) && !req.readableEnded)
        send(res, err.status, body, unread ? { connection: 'close' } : {})
        if (unread) req.resume()
      } else if (err instanceof UserError) {
        // A Limit Reset that got no final answer names its operation, so the page retries that one (ADR-0072).
        const operationId = err instanceof LimitResetError ? err.operationId : undefined
        const { command, request, choice } = err as { command?: string; request?: string; choice?: object }
        send(res, 400, {
          error: err.message,
          ...(err.code ? { code: err.code } : {}),
          ...(command ? { command } : {}),
          // WHY: ADR-0150: the message that has to be settled first, and what would answer now.
          ...(request ? { request } : {}),
          ...(choice ? { choice } : {}),
          ...(operationId ? { operationId } : {}),
        })
      } else {
        send(res, 500, { error: (err as Error)?.message || 'internal error' })
      }
      return true
    }
  }
  return Object.assign(handle, {
    token,
    [PANEL_CLOSE]: () => {
      changes.close()
      sideChats.close()
    },
  })
}
