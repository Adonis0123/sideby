// Public contract shared by sideby core, built-in Families and third-party Plugins.
// Plugins may only `import type` from this module (ADR-0002); values reach them through PluginApi.

export type ShareMode =
  'link' | 'copy' | 'link-or-copy' | 'link-or-local' | 'local' | 'local-if-api' | 'info' | 'json-key'

export interface SharedItemDef {
  /** Path inside the Account directory, for example `skills` or `.claude.json`. */
  path: string
  mode: ShareMode
  /** Main-side source relative to HOME, when it does not live in the Main Account directory (`.claude.json`). */
  mainPath?: string
  /** For `json-key`: the top-level key mirrored from the main file. */
  key?: string
  /** For `json-key`: merge entries field-by-field, preserving per-account extensions and local disables. */
  mergeEntries?: boolean
  /** For `json-key` with `mergeEntries`: keep account-local entries not present in main without blocking. */
  keepExtraEntries?: boolean
  /** For `local-if-api` real files: surgically merge only `[<tableName>.*]` entries instead of copying the whole file. */
  tomlMergeTable?: string
  /** Companion dotted keys whose explicit `false` value in main propagates during `tomlMergeTable` merge. */
  tomlSyncFalseFlags?: readonly string[]
  /** The Host refuses to start when this path is a symlink (Grok sandbox). */
  noSymlink?: boolean
  /** Holds credentials: must be a regular file with mode 600. Contents are never read. */
  credential?: boolean
  /** Host message quoted when the item breaks a Host rule. */
  hostMessage?: string
}

export interface FamilyLayout {
  /** Main Account directory relative to HOME, for example `.claude` or `.pi/agent`. */
  main: string
  /**
   * Other Accounts relative to HOME, with `<name>` in one path segment: `.claude-<name>`, `.pi-<name>/agent`,
   * `.gemini/antigravity-cli-<name>`. Left out only by a Main-only Family (`mainOnly: true`, ADR-0047, ADR-0090).
   */
  account?: string
}

export type LoginState = 'logged-in' | 'logged-out' | 'unknown'

/**
 * A Subscription Account whose login file is still there but whose Host has reported that the login no longer works
 * (an Expired Login, ADR-0071). `kind` is a closed set; `message` is sideby's own sentence, never the Host's text.
 */
export interface LoginProblem {
  kind: 'expired'
  /** When the Host reported it (ISO time), not when a token ends. */
  since?: string
  message: string
  /**
   * When a sign-in that sideby started finished after `since` (ISO time) but nothing has confirmed it yet: no later
   * successful turn or Quota answer. The Panel then says the sign-in finished and waits for confirmation.
   */
  signedInAt?: string
}

/**
 * What a Family's Host last wrote about its login (ADR-0071), as times only: never the Host's text, a token or a
 * credential. sideby compares them with its own Quota answers to decide whether a login has expired.
 */
export interface LoginEvents {
  /** The newest record in which the Host said the login expired (ISO time). */
  expiredAt?: string
  /** The newest record that shows the login working, such as a successful model turn (ISO time). */
  workingAt?: string
}

/**
 * A Family's mark for the Panel: one SVG path in a 24x24 view box, drawn inline. sideby checks it when the
 * Plugin registers; an invalid logo is dropped with a plugin error and the Panel shows the Family's initials.
 */
export interface FamilyLogo {
  /** SVG path data: only commands, numbers, spaces, commas, dots, `+` and `-`. At most 20000 characters. */
  path: string
  /** Hex brand color such as `#D97757`. Without one the mark uses the text color, so it works in light and dark mode. */
  color?: string
  /** Name of the mark for tooltips; defaults to the Family title. */
  title?: string
  fillRule?: 'nonzero' | 'evenodd'
  /**
   * Colour washes painted over the mark, in order, for a multicoloured mark (at most 4). Each fades in a straight line
   * from `color` at `from` to transparent at `to`, in the 24x24 view box. `color` is then the base under them.
   */
  gradients?: FamilyLogoGradient[]
}

/** One colour wash of a FamilyLogo: `color` at `from`, fading to transparent at `to`. */
export interface FamilyLogoGradient {
  from: [number, number]
  to: [number, number]
  /** Hex colour such as `#3186FF`. */
  color: string
}

/**
 * A Family's vendor website, for Browser Sign-ins (spec §3.24, ADR-0043): "Open in browser" opens `url` in a Chrome
 * browser user. sideby checks it when the Plugin registers; an invalid one is dropped with a plugin error.
 */
export interface FamilyWebsite {
  /** An https address such as `https://cursor.com`: letters, digits and `.-_~/` only, no query or fragment. */
  url: string
  /**
   * How sideby finds the browser user signed in to an Account by itself. Without it the user picks one; a browser
   * user whose Google account is the Account's login email is still found.
   */
  match?: {
    /** The website origin whose Local Storage key names may hold the id, such as `https://cursor.com`. */
    origin: string
    /**
     * The id the website puts in its Local Storage key names for this Account (8 characters or more), read from the
     * Host's login file. It is compared in memory only: never shown, returned, logged or cached. Return undefined
     * when there is none; a throw becomes an entry in the Browser Report's problems.
     */
    signInId(account: Account): Promise<string | undefined>
  }
}

/** One record file that holds one Session. */
export interface HistoryFile {
  path: string
  /** Changes whenever what `parse` reads changes (size, mtime and inode of the files it reads). */
  sig: string
  /** Last change of the file, ms; the newest files are read first. */
  mtimeMs: number
  /** The Session id of the Session that started this one (a Claude subagent), when the file layout says so. */
  parent?: string
}

/** Where a Session Title came from: the user's own name, the Host's title, or the first prompt. */
export type TitleSource = 'user' | 'host' | 'prompt' | 'none'

/** A Session as a Family reads it from its record, before sideby adds the Account, Project and commands. */
export interface ParsedSession {
  sessionId: string
  cwd?: string
  /** The repository root the Host recorded, used when `cwd` no longer exists (Grok's `git_root_dir`). */
  gitRoot?: string
  title?: string
  titleFrom: TitleSource
  branch?: string
  model?: string
  startedAt?: string
  updatedAt?: string
  /** Prompts plus replies. */
  messages: number
  /** A Script Session: started by a script, an SDK or another agent. */
  script: boolean
  parent?: string
  /** What the person typed, injected context cut out. */
  prompts: string[]
  /** The text of the model's replies; never tool calls, tool output or reasoning. */
  replies: string[]
  /** True when the Session had more text than is kept for search (`SESSION_TEXT_MAX`). */
  cut?: boolean
}

/** One entry of a Session as `sideby history show` and the Panel's viewer show it. */
export interface HistoryMessage {
  role: 'user' | 'assistant' | 'tool'
  text: string
  at?: string
  /** For `tool`: the tool's name. Its input and output are never shown. */
  tool?: string
}

/**
 * A plugin Family's Session History reader (spec §3.33, ADR-0044). It reads the Host's own session records
 * read-only: never a credential file, and `parse` returns only what the person typed and the model's replies, never
 * tool calls, tool output, injected context or reasoning, because sideby keeps that text in its History Index.
 */
export interface FamilyHistory {
  /**
   * The Account's record files, one per Session. A missing sessions folder is no Session; another error throws and
   * is named for the Account. `sig` must change whenever what `parse` reads changes.
   */
  list(account: Account, problems: string[]): Promise<HistoryFile[]>
  /** The Session in one file; undefined when it holds no Session (no id, nothing said). */
  parse(file: HistoryFile, account: Account): Promise<ParsedSession | undefined>
  /** The Session's messages in order, for reading it. A tool entry gives the tool's name only. */
  messages(path: string): AsyncIterable<HistoryMessage>
  /** The text of the Session's tool calls and results, read only while someone searches tool output. */
  toolText?(path: string): AsyncIterable<string>
  /** Titles the Host keeps apart from the record, by Session id. */
  titles?(account: Account): Promise<Map<string, string>>
  /** The Host arguments that resume a Session, for example `['--resume', id]`. */
  resumeArgs(sessionId: string): string[]
}

export interface FamilyDef {
  id: string
  title: string
  /** Mark shown on the Panel's cards, lists and the Tool select; without one the Panel shows the id's initials. */
  logo?: FamilyLogo
  /** The vendor website "Open in browser" goes to (spec §3.24). Built-in Families have theirs set by sideby. */
  website?: FamilyWebsite
  /**
   * How sideby reads this Host's past Sessions for Session History (spec §3.33, ADR-0044). Without it the Family's
   * Accounts are listed as having no history sideby can read.
   */
  history?: FamilyHistory
  /** Host executable looked up on PATH. */
  bin: string
  installUrl: string
  /** The Host's official one-line install command, shown before `installUrl`; sideby never runs it. */
  installCommand?: string
  /**
   * Environment variable that selects the Account directory. Not set for the Main Account. Left out by a
   * Main-only Family (`mainOnly: true`) or a Family that uses `selectArgs` instead (ADR-0090).
   */
  selectVar?: string
  /**
   * Host arguments that select a non-main Account directory when the Host uses flags instead of `selectVar`
   * (ADR-0090). Prepended before `defaultArgs` in every Launch, `login` and `probe`, and passed as `ctx.hostArgs`
   * to `fetchQuota`.
   */
  selectArgs?(account: Account): string[]
  /**
   * Extra environment variables that isolate a non-main Account (ADR-0090), applied by `accountEnv` and `prepareLaunch`.
   */
  selectEnv?(account: Account): Env
  /**
   * Set when this Family does not support `proxy.env` API key accounts (ADR-0090); hides the API option in the Panel.
   */
  noApi?: true
  /**
   * Set when this Family's Quota has no account-wide window to rank Accounts by (ADR-0090), so `sideby next` and
   * Pick Commands are refused.
   */
  noHandoff?: true
  /**
   * Default model-group window name (`QuotaWindow.name`) ranked for Families whose Quota has only per-group windows
   * (ADR-0091), such as Antigravity CLI (`Gemini Models`). Public contract, additive only.
   */
  defaultQuotaGroup?: string
  /**
   * The Host offers no way to run a second Account apart from the first (no variable or flags that move its
   * configuration directory, or a login kept in one fixed place): sideby knows only its Main Account and refuses to
   * create others (ADR-0047, ADR-0090). Set it with `selectVar`, `selectArgs`, `selectEnv` and `layout.account` left
   * out; any other combination is rejected.
   */
  mainOnly?: true
  layout: FamilyLayout
  /**
   * Entries that prove a directory is this Family's Account (besides a Secret File or an empty directory).
   * Defaults to the Shared Item paths; set it when a shared name is generic, like Claude's `plugins`.
   */
  markers?: string[]
  /**
   * Whether a Secret File makes an Account an API Account (default true). pi keeps `proxy.env` in every
   * Account for provider keys, so for pi it is loaded at Launch but says nothing about the login.
   */
  secretFileMeansApi?: boolean
  /** Cleared before every Launch, for every Account. */
  hijackVars: string[]
  /** Variables written, commented out, into a new API Account's Secret File. */
  apiVars: string[]
  /**
   * Secret File variable `sideby key` writes when the user does not name one (spec §3.28).
   * The API key, not a base URL or a model. Public contract, additive only.
   */
  secretVar?: string
  /**
   * Arguments for one short non-interactive check of an Account (`sideby try`, spec §3.28).
   * sideby runs `bin` with these arguments and no others. Public contract, additive only:
   * leaving it out means this tool cannot be tried.
   * `model` lets `sideby try --model` choose the model: `flags` are the Host options that choose one (every
   * earlier occurrence is taken out of the account's and short command's arguments) and `args(model)` replaces
   * `args`. Leaving it out means `--model` is refused for this tool.
   */
  probe?: { args: string[]; model?: { flags: string[]; args(model: string): string[] } }
  /**
   * The Host option that attaches an image to the first prompt, such as Codex's `--image` (spec §3.28 "附件").
   * An AI Task with attached images adds `<imageArg>=<path>` once per image before the prompt; Families without
   * it read the images from the paths the prompt lists. Public contract, additive only.
   */
  imageArg?: string
  /**
   * The Host option that starts an interactive session with a first prompt, for a Host that refuses the prompt as a
   * positional argument (Antigravity CLI: `--prompt-interactive`). An AI Task then passes `<promptArg>=<prompt>` in
   * place of the positional prompt. Public contract, additive only.
   */
  promptArg?: string
  /**
   * Makes a Launch safe for an AI Task (spec §3.28 "权限检查", ADR-0031): given every argument the Host would get
   * (Family defaults, the Account's config arguments, the task's own), returns them without any argument that
   * switches the Host's permission checks off, and may add the Host's own safe mode. Keep the other arguments in
   * order, and return the same list when nothing needs to change. Only AI Tasks use it; `sideby run` never does.
   * Public contract, additive only: a Family without it starts AI Tasks with the arguments unchanged.
   */
  aiTaskArgs?(args: readonly string[]): string[]
  sharedItems: SharedItemDef[]
  /**
   * The Host's own settings file, relative to the account directory (`settings.json`), which `sideby edit` opens in
   * the user's editor (spec §3.30, ADR-0033). sideby never reads or writes it for this. Public contract, additive
   * only: a Family without it offers no such file.
   */
  settingsFile?: string
  /** Arguments for the Host's sign-in command, or null when sign-in happens inside the Host. */
  login: { args: string[] | null; hint: string }
  /** Arguments sideby adds before the Account's and the user's arguments. */
  defaultArgs?(account: Account, userArgs: readonly string[]): string[]
  /**
   * Host arguments that stop the Host from setting the terminal title for this run, so the title sideby sets with
   * config `accountTitle` (`[<SIDEBY_LABEL>]`) stays. Added after `defaultArgs`, unless a user argument contains `key`.
   */
  keepTitle?: { args: string[]; key: string }
  loginState?(account: Account): Promise<LoginState>
  /**
   * When the Host last said this Account's login expired, and when it last showed it working, from the Host's own
   * records only (ADR-0071): never a token, the Keychain or an expiry field of a credential file. Called only for a
   * Subscription Account whose login state is `logged-in` or `unknown`; an error counts as nothing known. Without it
   * the Family's logins never show as expired; a Family with no such records returns `{}`, and then only its
   * `fetchQuota` answers (`loginExpired`) tell.
   */
  readLoginEvents?(account: Account, ctx: ReadContext): Promise<LoginEvents>
  model?(account: Account): Promise<string | undefined>
  /** Choosing the model and effort an Account starts with, as Host arguments (spec §3.19, ADR-0014). */
  modelChoice?: FamilyModelChoice
  /**
   * Who the Account is signed in as, from the Host's own login file: identity fields such as the email and the
   * organization only, never a token or any other credential value (ADR-0003). Return undefined when unknown; an
   * error is treated the same way and never shown as a problem.
   */
  identity?(account: Account): Promise<AccountIdentity | undefined>
  /** Quota from local files only; read every time sideby shows Quota. */
  readQuota?(account: Account, ctx: ReadContext): Promise<QuotaResult>
  /**
   * Quota that costs a request, such as asking the Host's own CLI (spec §3.26, ADR-0025). sideby decides when to call
   * it and keeps its last answer; the newer of that answer and `readQuota`'s is shown unless `localFallbackOnly`.
   */
  fetchQuota?: QuotaFetch
  readUsage?(account: Account, ctx: ReadContext): Promise<UsageResult>
  /**
   * Estimates the best Compaction Threshold per model from the Account's recent local session records
   * (spec §3.18). Read-only: it never writes a Host directory, and reads one named key of the Host's config at most.
   */
  readTuning?(account: Account, ctx: ReadContext): Promise<TuningResult>
  /** One-time, reversible change that lets the Host report Quota (Claude: status line wrapper). */
  quotaSetup?: QuotaSetup
  /**
   * How a user spends a Limit Reset of this Family's Accounts (ADR-0072); at least one of `use` and `vendorPage`.
   * Public contract, additive only: a Family without it offers nothing.
   */
  limitReset?: FamilyLimitReset
  /**
   * The session these Host arguments resume by id (UUID-shaped), or undefined when they start a new session or
   * pick one another way. With `sessionWrittenAt` it lets `sideby resume` find the Account (ADR-0007).
   */
  resumedSession?(args: readonly string[]): string | undefined
  /** When the Account holds the session, the last write time of its file in ms; otherwise undefined. */
  sessionWrittenAt?(account: Account, sessionId: string): Promise<number | undefined>
  /**
   * When the Account started the session, even one the Host never saved, the time in ms; otherwise undefined.
   * With `withoutResume` it lets `sideby resume` start a new session there instead of a resume that fails (ADR-0009).
   */
  sessionStartedAt?(account: Account, sessionId: string): Promise<number | undefined>
  /** The Host arguments without the by-id resume `resumedSession` reads; the others keep their order. */
  withoutResume?(args: readonly string[]): string[]
  /** How this Family takes part in a Handoff (spec §3.17); without it the Family neither starts nor receives one. */
  handoff?: FamilyHandoff
}

/**
 * A Host hook event sideby's handoff hook listens to. `IdleWatch` is sideby's own name for a second, background Claude
 * `Stop` hook that wakes a session waiting on background work (ADR-0056).
 */
export type HandoffHookEvent = 'SessionStart' | 'PostToolUse' | 'Stop' | 'StopFailure' | 'IdleWatch'

/** Whether one run may start a Handoff, or start as the next Account of one, and why not. */
export interface HandoffEligibility {
  start: boolean
  receive: boolean
  /** Shown before the Host starts when `start` or `receive` is false. */
  reason?: string
  /** Host arguments this run needs to take part, such as Grok's per-Account leader socket. */
  args?: string[]
  /** False when the session cannot write its Brief (Codex read-only sandbox): sideby puts one together instead. */
  agentBrief?: boolean
  /** False when the Host refuses `dirArgs` for this run (Codex 0.178 `resume` takes `--add-dir` only for its own folders). */
  dirArgs?: false
}

export interface FamilyHandoff {
  /**
   * What this Family can start: `quota` before the limit (prepare and threshold, from its Quota), `limit` after a
   * turn failed at the limit. Empty: it can only receive. Plugin Families can only receive: the hook entry loads
   * built-in readers only.
   */
  starts: readonly ('quota' | 'limit')[]
  /** Host arguments that load sideby's hooks for one run; omitted when the hooks come from `hookSetup`. */
  hookArgs?(command: (event: HandoffHookEvent) => string, stateDir: string): Promise<string[]>
  /** Host arguments that let the session read and write the chain directory. */
  dirArgs?(dir: string): string[]
  /** Host arguments that start a new interactive session with this first prompt. */
  promptArgs(prompt: string): string[]
  /**
   * Optional Host arguments that name the new interactive session at launch (for example Claude Code's and pi's
   * `--name`, ADR-0121). Public contract, additive only: Families without it receive the short task title at the
   * start of `firstPrompt` instead.
   */
  titleArgs?(title: string): string[]
  /** The user's Host arguments for the next session of this Family: no resume, continue or old first prompt. */
  continueArgs(args: readonly string[]): string[]
  /** Host arguments that resume this session in the same Account. */
  resumeArgs(sessionId: string): string[]
  /** Whether this run may start or receive a Handoff (headless runs, Codex `--remote`, Grok sandbox profiles). */
  eligibility(args: readonly string[], account: Account, env: Env): Promise<HandoffEligibility>
  /** A Brief from the session's local records, without a model; undefined when nothing could be read. */
  briefFromSession?(
    account: Account,
    session: { id?: string; transcriptPath?: string },
  ): Promise<string | undefined>
  /** One-time hook installation for a Host without a launch option (Grok); the same contract as `quotaSetup`. */
  hookSetup?: QuotaSetup
  /**
   * Whether a session of this Account stopped at the usage limit continues by itself once the limit resets (Claude's
   * `autoContinueAtUsageLimit`). Auto Handoff waits for a reset only when this says true; left out, it never waits.
   */
  resumesAtReset?(account: Account): Promise<boolean>
}

/** Identity fields of a signed-in Account. */
export interface AccountIdentity {
  email?: string
  /** Organization or team, when it is not just the personal default. */
  org?: string
}

export interface QuotaSetupPlan {
  /** `enabled`: already on; `ready`: apply would make `diff`; `blocked`: cannot apply, see `message`. */
  status: 'enabled' | 'ready' | 'blocked'
  /** File the change touches. */
  file: string
  /** Unified diff of the change, empty when nothing would change. */
  diff: string
  message: string
  /**
   * With `ready`: the setup is already on and only an addition from a newer sideby is missing (Claude's
   * `statusLine.refreshInterval`, ADR-0056); quota already shows, but `apply` should still run.
   */
  upgrade?: boolean
}

export interface QuotaSetup {
  /** One sentence shown before the user confirms. */
  summary: string
  plan(ctx: ReadContext): Promise<QuotaSetupPlan>
  /** Re-plans and applies only when the plan is `ready`. */
  apply(ctx: ReadContext): Promise<QuotaSetupPlan>
  /** Restores the original bytes only if the file is still exactly what `apply` wrote. */
  teardown(ctx: ReadContext): Promise<{ ok: boolean; message: string; diff?: string }>
  /**
   * For a setup that adds a whole file: earlier versions of that file, byte for byte, which an older sideby wrote.
   * Setup replaces such a file after a preview, teardown removes it, and the Panel's copies into other Accounts
   * replace it; a file with any other content is never touched.
   */
  earlierTexts?: readonly string[]
}

export interface Account {
  family: string
  /** `main` for the Main Account. */
  name: string
  /** `<family>:<name>` */
  ref: string
  dir: string
  isMain: boolean
  kind: 'subscription' | 'api'
  /** Path of the Secret File for API Accounts. */
  secretFile?: string
}

export interface ReadContext {
  home: string
  now: Date
  /** sideby state directory (quota caches live here). */
  stateDir: string
  /** sideby's own environment (PATH lookups); never the Host's. */
  env: Env
}

/**
 * How sideby asks for a Family's Quota when that costs a request (spec §3.26). sideby keeps each Account's last
 * answer in its state directory and calls `fetch` at most every `everyMinutes` (`activeEveryMinutes` while the login
 * is in use), or when the user refreshes; never from the status line or the handoff hook, for an API Account or a
 * signed-out one, in CI, or when the user turned it off (config `quota.check.<family>: false`).
 */
export interface QuotaFetch {
  /** At most one `fetch` per Account in this many minutes, unless the user refreshes. */
  everyMinutes: number
  /**
   * A shorter interval, in minutes, used instead of `everyMinutes` while the login was used on this computer in the
   * last 5 minutes (its local Usage `lastActivityAt`, the Account's or a Same Login's; ADR-0085). Left out, or not
   * shorter than `everyMinutes`, the interval never changes.
   */
  activeEveryMinutes?: number
  /** What a fetch does, in one plain sentence, shown next to the setting that turns it off. */
  summary: string
  /**
   * Use local readings only until a successful fetch exists (default false). For Hosts that replay cached quota
   * with new event timestamps, those events must not overwrite a fetched answer (Codex, ADR-0038).
   */
  localFallbackOnly?: boolean
  /**
   * WHY: spread automatic asks across a deterministic per-reading window `[everyMinutes, everyMinutes + jitterMinutes]`
   * (ADR-0092) so background checks never fire on a robotic fixed cadence or collapse under repeated polls.
   */
  jitterMinutes?: number
  /**
   * WHY: once a reading exists, skip automatic and passed-reset asks while the Account has no local activity since that
   * reading (nor within the recent grace window); manual refresh (`mode: 'force'`) still asks at once (ADR-0092).
   */
  onlyWhenActive?: boolean
  /**
   * WHY: lightweight local activity timestamp (real ms) for Families without `readUsage` (e.g. Antigravity CLI
   * conversation files), used by `onlyWhenActive` / `activeEveryMinutes` without reading credentials (ADR-0092).
   */
  lastActivityAt?(account: Account): Promise<number | undefined>
  /**
   * WHY: serialize fetches within the same Family across processes and space consecutive Accounts by at least this
   * many milliseconds plus a small spread, preventing concurrent multi-account hits from one host/IP (ADR-0092).
   */
  serialGapMs?: number
  /**
   * The Account's Quota now. An error, or an `unavailable` result, keeps the last good answer on show. Stop when
   * `ctx.signal` aborts (after 20 seconds).
   */
  fetch(account: Account, ctx: QuotaFetchContext): Promise<QuotaResult>
}

export interface QuotaFetchContext extends ReadContext {
  signal: AbortSignal
  /**
   * The environment the Host gets at Launch, before the Secret File and Plugin hooks: sideby's own, Hijack Variables
   * cleared, the Family's `selectVar` (if any) set for every Account but the Main Account. Run the Host with this one.
   */
  hostEnv: Env
  /** Host arguments from `FamilyDef.selectArgs` for non-main Accounts (empty for Main; ADR-0090). */
  hostArgs?: readonly string[]
  /**
   * What sideby keeps from this Account's earlier fetches, left out when it keeps neither (ADR-0071): `observedAt` of
   * its last good answer that had windows, also when a later fetch failed (left out once a fetch answered with reason
   * `api-account`, until the next good answer), and `loginExpiredAt` while a fetch marked
   * the login expired and no good answer came since. For a Host whose answer means "signed out" only beside an
   * earlier good one (Claude Code's cost summary): set `loginExpired` with `observedAt` and without
   * `loginExpiredAt`, so an Account that never had Quota is not marked and a repeat keeps the first time.
   */
  kept?: { observedAt?: string; loginExpiredAt?: string }
}

export interface QuotaWindow {
  /** `5h`, `7d`, or `<n>m` for unknown window lengths. */
  label: string
  /**
   * The group of models this limit covers, such as Cursor's "Other models", when it covers only some of them. Such a
   * window is shown under this name but never counts toward Quota Pressure: the Account can still use other models.
   */
  name?: string
  windowMinutes: number
  usedPercent: number
  /** ISO timestamp. */
  resetsAt: string
  /**
   * When this window was read, when that is not the Quota's `observedAt` (ISO timestamp; ADR-0073). Left out, the
   * window is as old as the Quota. sideby sets it on the windows a newer reading did not cover.
   */
  observedAt?: string
  /** Where this window was read from, when that is not the Quota's `source`. */
  source?: string
}

/**
 * The Limit Resets an Account holds (ADR-0072): one-time credits its vendor gave it, each restoring Quota ahead of a
 * window's own reset time when spent. Only a Host that tells the count reports it; a Host that cannot tell leaves
 * `limitResets` out, which never means zero.
 */
export interface LimitResets {
  /** How many the Account can spend now; 0 when the Host says it holds none. */
  available: number
  /** When the count was read (ISO timestamp). */
  observedAt: string
  /** When the next one to expire does (ISO timestamp); left out when no expiry is known for every one of them. */
  nextExpiresAt?: string
}

/** What the Host answered to one spend of a Limit Reset (ADR-0072). */
export type LimitResetOutcome =
  /** One Limit Reset was spent and the windows it applies to were reset. */
  | 'reset'
  /** No window can be reset now; nothing was spent. */
  | 'nothing-to-reset'
  /** The Account holds no Limit Reset; nothing was spent. */
  | 'none-left'
  /** The same `idempotencyKey` already spent one: this request spent nothing more. */
  | 'already-done'

export interface LimitResetContext extends QuotaFetchContext {
  /**
   * Names this one spend. sideby keeps it before calling `use` and passes the same key again when it retries, so
   * pass it to the Host unchanged: a Host that sees a key twice must spend at most once.
   */
  idempotencyKey: string
}

/**
 * How a Limit Reset of this Family is spent (ADR-0072). sideby owns the confirmation, the lock, the record of the
 * attempt, the timeout and the Quota read afterwards; a Family only sends the one request, or names the page.
 */
export interface FamilyLimitReset {
  /**
   * Spends one Limit Reset of `account` through the Host's own CLI and says what the Host answered. Called only
   * after the user confirmed this one spend; it cannot be undone. Send `ctx.idempotencyKey` with it, run the Host
   * with `ctx.hostEnv`, and stop when `ctx.signal` aborts. Throw when the Host gave no final answer: sideby then
   * keeps the attempt as unresolved and retries it with the same key. Set `sent: false` on the thrown error only
   * when the request certainly never reached the Host (it is not installed, it does not know the request): sideby
   * then tells the user nothing was spent. Never read a credential for it. The Family also needs `identity`: sideby
   * compares the login an Account is signed in as when the plan is shown with the one right before the request, and
   * refuses when it cannot tell them to be the same, so a confirmed spend never goes to another login.
   */
  use?(account: Account, ctx: LimitResetContext): Promise<LimitResetOutcome>
  /**
   * The vendor's own page where a Limit Reset is spent, for a Host whose CLI cannot do it (Claude Code:
   * `https://claude.ai/settings/usage`). An https address under the same rules as `website.url`. sideby only opens
   * it, in the Account's Browser Profile when one is known, else the default browser.
   */
  vendorPage?: string
}

export type QuotaUnavailableReason =
  | 'not-enabled'
  | 'no-session'
  | 'unrecognized'
  | 'no-source'
  | 'api-account'
  /** A `fetchQuota` answer failed; `detail` says why and what to do. */
  | 'fetch-failed'

export type QuotaResult =
  | {
      status: 'ok'
      windows: QuotaWindow[]
      observedAt: string
      source: string
      plan?: string
      /** The Limit Resets the Account holds, from a Host that tells (ADR-0072); left out when it cannot tell. */
      limitResets?: LimitResets
      /**
       * Set by sideby, never by a Family's reader: the Account this reading was taken from, when it is another
       * Account signed in as the same login (spec §3.21). `observedAt` is that Account's time.
       */
      from?: string
      /** Set by sideby: this reading is the kept answer of the Family's `fetchQuota`, not of its local reader. */
      fetched?: boolean
      /** Set by sideby: why the latest `fetchQuota` attempt failed, while this older reading stays on show. */
      fetchError?: string
    }
  | {
      status: 'unavailable'
      reason: QuotaUnavailableReason
      detail?: string
      /**
       * Set by a `fetchQuota` answer that clearly says the login expired or asks for a new sign-in, or that shows
       * the sign-in is gone where the Account had Quota before (`QuotaFetchContext.kept`; ADR-0071). A generic
       * failure leaves it out.
       */
      loginExpired?: true
    }

export interface TokenTotals {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  totalTokens: number
}

/** A model and an effort level; a field left out means the Host's own default. */
export interface ModelChoice {
  model?: string
  effort?: string
}

export interface FamilyModelChoice {
  /** Effort levels the Host accepts at launch, lowest first. */
  efforts: readonly string[]
  /** Model names to offer; any other name may be typed. */
  models: readonly string[]
  /**
   * What the Host's own config sets for new sessions of the Account. Reads only the model and effort keys. A
   * per-model effort is looked up for `model` (the model sideby starts it with), else the config's own model, else
   * `lastModel` (the model of the newest session).
   */
  configured(account: Account, model?: string, lastModel?: string): Promise<ModelChoice>
  /** Host arguments that start a session with `choice`. */
  toArgs(choice: ModelChoice): string[]
  /** The choice in `args`, and the other arguments in their order. */
  fromArgs(args: readonly string[]): { choice: ModelChoice; rest: string[] }
}

export type UsageResult =
  | ({
      status: 'ok'
      days: number
      sessions: number
      /**
       * Tokens per local calendar day (`YYYY-MM-DD`), `days` entries ending today, oldest first, days without
       * records as 0. It can sum to less than `totalTokens`, which also covers the part of the oldest day
       * inside the rolling window.
       */
      daily?: { date: string; totalTokens: number }[]
      /** ISO time of the newest record the reader saw, not later than now. */
      lastActivityAt?: string
      /** Model and effort of the newest turn the reader saw, when the logs record them (spec §3.19). */
      lastModel?: string
      lastEffort?: string
    } & TokenTotals)
  | { status: 'unavailable'; reason: 'no-source' | 'no-session' | 'unrecognized'; detail?: string }

/** Why a model has no Tuning Suggestion, or `suggested` / `already-best` when it has an answer (spec §3.18). */
export type TuningReason =
  | 'suggested'
  | 'already-best'
  | 'insufficient-calls'
  | 'no-compactions'
  | 'no-optimum'
  | 'unknown-model'
  | 'observe-only'

/** What one model's Compaction Threshold looks like in an Account's recent sessions. */
export interface TuningModel {
  model: string
  /** Assistant turns of this model in the window. */
  calls: number
  /** Context window in tokens, inferred from the records (spec §3.18). */
  contextWindow: number
  /** The Account's configured Compaction Threshold in tokens, or null for the Host default. */
  configured: number | null
  /** The threshold in effect (configured, capped by the window), or null when unknown. */
  effective: number | null
  compactions: {
    total: number
    auto: number
    manual: number
    /** Automatic compactions Claude Code did after the conversation sat idle; the size setting does not control them. */
    idle: number
    preTokensP50: number | null
    preTokensMax: number | null
  }
  /** The estimated cheapest threshold; savings are null when there is no baseline to compare with. */
  suggestion: { threshold: number; savedPercent: number | null; savedWeighted: number | null } | null
  reason: TuningReason
}

export type TuningResult =
  | {
      status: 'ok'
      days: number
      /** Always true: the whole result is an estimate from replaying local records, not a measurement. */
      estimate: true
      models: TuningModel[]
    }
  | { status: 'unavailable'; reason: 'no-source' | 'no-session' | 'unrecognized'; detail?: string }

export type FindingLevel = 'ok' | 'warn' | 'fail'

export interface FixResult {
  ok: boolean
  message: string
  /** Values for the Panel's own sentence for this Fix's Finding code (`params.form` picks a variant); never a secret. */
  params?: FindingParams
}

/** Values a Finding or a Fix gives the Panel to put into its translated sentence: names and counts only. */
export type FindingParams = Record<string, string | number>

export interface Finding {
  level: FindingLevel
  /** Account ref the Finding is about. */
  account: string
  /** Shared Item path or check name. */
  item: string
  /** Stable machine code such as `link.real-file`. */
  code: string
  message: string
  /** What the user should do; never contains credential values. */
  hint?: string
  /** Values for the Panel's translated sentence of `code` (`params.form` picks a variant); never a secret. */
  params?: FindingParams
  /** `core` or the Plugin name. */
  source: string
  fixable: boolean
  /** Present when `fixable`; not serialized. */
  fix?: () => Promise<FixResult>
}

/** What a `doctor.check` hook returns; sideby fills `account` and `source`. */
export type CheckResult = Omit<Finding, 'account' | 'source' | 'fixable'> & { fixable?: boolean }

export type Env = Record<string, string | undefined>

export interface LaunchContext {
  account: Account
  family: FamilyDef
  /** Environment the Host will receive; mutate to change it. */
  env: Env
  /** Arguments the Host will receive; mutate to change them. */
  args: string[]
  config: Record<string, unknown>
  /** `run` or `login`. */
  command: 'run' | 'login'
}

export interface CreateBeforeContext {
  family: FamilyDef
  /** Name of the Account about to be created, already checked against the name rules. */
  name: string
  /** Whether it will be an API Account (`sideby new --api`, or "API key account" in the Panel). */
  api: boolean
  /** The Family's existing Accounts, the Main Account included. */
  accounts: Account[]
  config: Record<string, unknown>
}

export interface CreatedContext {
  account: Account
  family: FamilyDef
  config: Record<string, unknown>
  log(message: string): void
}

export interface DoctorContext {
  account: Account
  family: FamilyDef
  config: Record<string, unknown>
}

export interface HookFilter {
  family?: string
}

/** A question the model was not allowed to ask, or an action it left undone, during Unattended Mode (spec §3.37). */
export interface PendingDecisionInfo {
  id: string
  /** When it was kept (ISO). */
  at: string
  /**
   * `question`: the Host's ask tool was refused; `permission`: a permission request Claude Code was about to show was
   * refused; `deferred`: the model ran `sideby unattended defer`.
   */
  kind: 'question' | 'permission' | 'deferred'
  family: string
  /** The Account the session ran as. */
  account?: string
  sessionId?: string
  cwd?: string
  /** The subagent a permission request came from, when one did (Claude Code's `agent_id`, `agent_type`). */
  agentId?: string
  agentType?: string
  /** The question with its options, the tool and what it was to do, or the deferred text (at most 4000 characters). */
  text: string
  /**
   * Minutes the question or permission prompt was on screen with nobody answering before the session went on without
   * an answer (Answer Wait, spec §3.37). Absent when it was never shown.
   */
  waited?: number
  doneAt?: string
}

/**
 * `unattended.ended`: one stretch of Unattended Mode, for the whole computer, has ended (spec §3.37). Emitted by the
 * first sideby process that notices, at least once per stretch (see `id`); it belongs to no Family, so a handler with a
 * `family` filter never gets it. sideby itself sends no notification: a Plugin may pass this on to the user's own notification tool.
 */
export interface UnattendedEndedContext {
  /**
   * The same each time this event is delivered. Delivery is at least once: an event whose delivery did not finish
   * (sideby was ended while the plugins ran, say) is delivered again by a later look, so skip an `id` you have seen.
   */
  id: string
  /** When the stretch began (ISO). */
  startedAt: string
  /** When it ended (ISO). */
  endedAt: string
  /** What turned it on: a Slot of the Schedule, or the user. */
  reason: 'slot' | 'manual'
  /** True when it was noticed more than twelve hours after it ended (no sideby process ran meanwhile). */
  late?: true
  /** The Pending Decisions kept during the stretch that are still open. */
  pending: PendingDecisionInfo[]
}

export interface HookEvents {
  'launch.before': { ctx: LaunchContext; result: void }
  'account.create.before': { ctx: CreateBeforeContext; result: void }
  'account.created': { ctx: CreatedContext; result: void }
  'doctor.check': { ctx: DoctorContext; result: CheckResult[] | undefined }
  'unattended.ended': { ctx: UnattendedEndedContext; result: void }
}

export type HookEvent = keyof HookEvents

export type HookHandler<E extends HookEvent> = (
  ctx: HookEvents[E]['ctx'],
) => HookEvents[E]['result'] | Promise<HookEvents[E]['result']>

export interface PluginFs {
  /** Atomic write via a temp file in the same directory; `mode` defaults to 0o600. */
  writeFileAtomic(path: string, data: string | Uint8Array, mode?: number): Promise<void>
}

/**
 * Sorts Projects into Project Categories for Session History (spec §3.33): the Panel can group Sessions by them and
 * nest Projects under them. Only the first Plugin that registers one is used.
 */
export interface ProjectCategoriesDef {
  /** What the categories are called on screen, for example "Workspace"; "Category" when left out. */
  label?: string
  /**
   * The category of each Project path it knows, asked for many paths at once; leave a path out when it has none.
   * Answers are kept for about a minute, and one that takes longer than 3 s counts as failed.
   */
  categoriesOf(projects: string[]): Record<string, string> | Promise<Record<string, string>>
}

export interface PluginApi {
  family(def: FamilyDef): void
  /** Registers this Plugin's Project Categories; see ProjectCategoriesDef. */
  projectCategories(def: ProjectCategoriesDef): void
  on<E extends HookEvent>(event: E, handler: HookHandler<E>): void
  on<E extends HookEvent>(event: E, filter: HookFilter, handler: HookHandler<E>): void
  /**
   * Returns an error that, when thrown from `launch.before` or `account.create.before`, stops the Launch or the
   * new Account with this message. Say what to do instead: the CLI and the Panel show it as is.
   */
  abort(message: string): Error
  fs: PluginFs
}

export interface Plugin {
  name: string
  register(api: PluginApi): void | Promise<void>
}
