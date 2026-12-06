# Map

Where each part of the code lives. Linked from `AGENTS.md` ("Read when"); the public contract files are listed there.

```
src/
├── cli/          argument parsing and subcommands; I/O only, no business logic; `agy-shim.ts` is the internal ACP routing entry (ADR-0096)
├── core/         paths, config, account discovery, Secret File, Share Modes, doctor, create, launch, atomic writes;
│                 handoff.ts ranks Accounts for `sideby next` (Quota Pressure in quota-levels.ts);
│                 handoff-select.ts, handoff-run.ts, handoff-chain.ts, handoff-brief.ts, handoff-doctor.ts: Auto Handoff (§3.17)
│                 tuning.ts: the pure replay that estimates a Compaction Threshold (§3.18); the per-Family readers are families/<id>/tuning.ts
│                 skill-check.ts compares an installed sideby skill with this version
│                 share-meaning.ts: the one-line meaning of each Shared Item that `sideby families` prints
│                 quota-fetch.ts and quota-store.ts: when a Family's `fetchQuota` is asked (age, use in the last 5
│                 minutes, a passed reset time, one ask per Account across processes, four on the machine), and its kept
│                 answers (§3.26);
│                 quota-levels.ts: warning levels, how old each Quota window is (`windowAge`, ADR-0073) and when "use a reset" is a
│                 visible button (`limitResetOffer`), for the CLI, Panel and menu
│                 limit-reset.ts: the operation records and the per-login lock of using a Limit Reset (§3.40, ADR-0072); the flow
│                 itself is `limitResetPlan` and `limitResetUse` in runtime.ts
│                 update.ts: Update Check, Update Notice, Install Method, `sideby update` and Auto Update (§3.23)
│                 run-link.ts: the Run a Live Session works for, from an orchestrator's Session Index (§3.32 step 2b)
│                 session-select.ts: which Live Session a target names, for `sessions copy`, `sessions open`, `sessions open-run` and `send`
│                 session-open.ts: `sideby sessions open` (ADR-0113): a session's Orca tab, else its Orca worktree
│                 desktop-app.ts: `sideby desktop`, open a Family's Desktop App per Account (§3.20); definitions in families/desktop.ts (internal)
│                 browser-profiles.ts: `sideby browser`, Browser Sign-ins from Chrome's Local Storage key names (§3.24); leveldb-keys.ts reads them; websites in families/browser.ts (internal)
│                 claude-trust.ts: carried trust between Claude Accounts (§3.43, ADR-0078): which key trusts a folder, the one-field copy at Launch (`carryAtLaunch` in runtime.ts), its records and `sideby trust undo`
│                 claude-memory.ts: Shared Project Memory (§3.44, ADR-0081): the Main Account's memory folder of a Project for
│                 a Launch (`memoryPrepared` in runtime.ts puts it into sideby's `--settings`), Doctor's fold of an Account's
│                 own memory, the index and folder-name warnings, `sideby memory`
│                 skill-scopes.ts: Skill Scopes (§3.49, ADR-0106): which listed skills a session hides by its Project
│                 (`skillScopesPrepared` in runtime.ts adds them to sideby's `--settings` or Codex `-c`), `sideby skills`;
│                 Repository skills on demand (§3.50, ADR-0107): config `repoSkills`, the skill folder names of a
│                 session's own checkout outside `keep`, merged into the same part; an entry's Collapse List
│                 (§3.51, ADR-0108), the strictest mode winning, Codex's own `codexOff`
│                 trash.ts: shared `systemTrash` / `keepInState` helper (moves to system trash or `<state>/trash/`, never deletes)
│                 remove.ts: Account removal plan & execution (§3.46, ADR-0087): Main Account and active-session guards, trash move, config/cache cleanup
│                 orca-chat.ts: Orca Chat CLI adapter (ADR-0088): short-timeout cached `orca agent list --json` and shell-free `orca orchestration send --body-file` with structured outcome mapping
│                 orca-chat-bindings.ts: sharded `orca-chat/accounts-v2/` sticky Chat bindings with legacy read-only import (ADR-0091, ADR-0096)
│                 orca-chat-launch.ts: one-shot prompt-hash intents (`orca-chat/intents/`) and `orca agent launch --surface chat` launcher for `agy` AI Tasks and history continuation (ADR-0098)
│                 session-restart.ts: `sideby sessions restart` (ADR-0112): the checks (process tree, Orca screen), the resume line, /exit then the line
│                 orca-open.ts: `sideby orca open` (ADR-0111): checks, `orca worktree create`, the worktree's first non-orphaned terminal, one `orca terminal send`
│                 orca-launch-link.ts: Orca Launch Links (ADR-0114, ADR-0115): stored launches and terminal switches, the Panel address links point at, `orca agent launch`, `orca terminal switch`
│                 history-open.ts: opens historical sessions in Orca Chat (`agy` continuation with transcript path) or in a terminal (`sideby history open`, ADR-0098)
│                 orca-shim.ts: opt-in PATH shim + reversible login-shell PATH block, conflict & sign-out detection, and idempotent `[agy00x]` Chat tagging (ADR-0096)
├── agy/          the `agy-statusline` and `agy-title` internal helpers (leaf imports only, ADR-0088): Session Label formatting, ancestor PID lookup, and `<state>/agy-live/<pid>.json` writer
├── plugins/      loader (trust checks), hook bus, built-in account-script
├── families/     claude, codex, grok, pi, agy: each a Family Plugin; index.ts lists built-ins in load order
│                 agy/ is a multi-account Family via `--app_data_dir` + `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` (ADR-0090, superseding ADR-0047 for agy); agy/quota.ts asks `agy -p /usage` for its Quota (ADR-0048); agy/mod.ts, agy/live-sessions.ts and agy/deliver.ts implement terminal `--settings` labels, per-Account Live Sessions and optional Orca Chat delivery (ADR-0088)
│                 logos.ts holds the built-in marks each FamilyDef sets as `logo`
│                 messaging.ts lists each Family's Message channel; orca-terminal.ts delivers to Grok Build and pi through the Orca terminal they run in, orca-sender.ts verifies the Orca sender (ADR-0103)
│                 claude/ reads quota from the tap cache and asks `claude -p /usage` for it (quota-fetch.ts, ADR-0063), usage from projects/**/*.jsonl;
│                 codex/rollout.ts reads quota and usage from sessions/**/rollout-*.jsonl;
│                 grok/quota.ts asks the grok CLI for its Quota, grok/quota-log.ts reads the Quota Grok logs (ADR-0025);
│                 identity readers pick only email/organization from login files (core/identity.ts);
│                 readers remember each file's parse until it changes (core/file-memo.ts)
├── quota/        `quota setup|teardown claude` and the `statusline-tap` entry (thin; cache logic in families/claude/quota-cache.ts)
├── handoff/      the `handoff-hook` entry (leaf imports only), its messages and the per-Host reader contract;
│                 each Family's reader is families/<id>/handoff-hook.ts, its `handoff` member families/<id>/handoff.ts
├── unattended/   the `unattended-hook` entry (leaf imports only); Unattended Mode's state from the Schedule and the manual state (core/unattended-state.ts), its CLI and Panel operations (core/unattended.ts), Antigravity CLI's global `~/.gemini/config/hooks.json` setup/teardown (core/unattended-agy.ts, ADR-0089), the end-of-stretch event (core/unattended-ended.ts) the Pending Decision store (core/unattended-pending.ts), Turn Retry (core/unattended-retry.ts, ADR-0067), Answer Wait (core/unattended-wait.ts, ADR-0077: watching a question on screen through the Host's session record) and Pending Decisions by Project with the user's later replies (core/unattended-followup.ts, ADR-0078: read from the session's record with Session History's reader); the hook answers ask tools and Claude Code's permission requests, starts a failed Claude turn again, and lets a question nobody answers go on after the wait (§3.37)
├── speed/        the `speed-line` entry (leaf imports only) Grok's status line runs (§3.52, ADR-0109); its setup and teardown
│                 in each Grok Account's config.toml are core/speed-grok.ts, the per-Host overview core/speed.ts
├── progress/     the `progress-hook` entry (leaf imports only): Progress Reminders while a Claude session waits on background work
│                 (§3.42, ADR-0076); its records are core/progress-state.ts, the hook part, CLI and Panel operations core/progress.ts
├── network/      the `network-hook` entry (leaf imports only) for Network Guard (§3.35, ADR-0053): exit 2 blocks a prompt or tool call; the egress check and shared settings file are network-portal/egress, re-exported with sideby's migration by core/egress.ts, and core/network.ts (ADR-0099)
├── panel/        createPanelHandler, the standalone server, the inline page and theme.ts (host theme tokens);
│                 page-logic.ts suggestName/suggestAlias also pick the name and short command for `new --next`
│                 background.ts runs the server detached (`ui --background`, `--stop`)
│                 changes.ts: the change feed (`GET /api/changes`, §3.45, ADR-0084) that watches Quota files while a page asks;
│                 the folders of each Family are in families/quota-watch.ts (internal)
│                 launch-page.ts: the page of an Orca Launch Link (`GET /launch/<id>`, §3.55, ADR-0114, ADR-0115)
├── desktop/      `sideby app install|uninstall`: macOS app bundle, Linux .desktop entry, icon composited in pure Node
├── menubar/      the Menu Bar Item (§3.31, ADR-0034): script.ts is the JXA `osascript` runs, agent.ts its LaunchAgent, snapshot.ts what it shows
│                 (`menubar snapshot --json`), hotkey.ts its shortcut, strings.ts its words in English and Chinese
├── runtime.ts    createRuntime(): shared services for CLI and panel
├── types.ts      public plugin contract (Plugin, PluginApi, FamilyDef, Finding, ...)
└── index.ts      library entry: createPanelHandler, startPanelServer, createRuntime and plugin types
testing/          fake HOME, fake Host binaries, snapshots; also published as `sideby/testing`
schemas/          generated JSON Schemas for config and every `--json` output
skills/sideby/    Agent Skill shipped in the package: SKILL.md routes to references/*.md; metadata.version = package version
mods/claude/      Claude Code mod `sideby run` loads with `--plugin-dir` (§3.32 step 3, ADR-0039): Session Label band, Message toast,
                  `/sessions` pane; hooks/register.js, tested with `claude plugin test mods/claude`
mods/pi/          pi extension `sideby run` loads with `-e` (§3.32 step 3b): the prompt's output speed in pi's footer;
                  speed.js, tested from src/families/pi/mod.test.ts (families/pi/mod.ts decides when it is added)
scripts/          local.ts (`pnpm local`, Local Build, ADR-0024), release.ts (`pnpm release`), leak-check.sh, budget.ts (`pnpm budget`), test-time-reporter.ts (`pnpm test` slow-file warning), demo-home.ts, record-demo.ts (README demo GIF; demo-mark.ts writes its outro mark from brand-mark.ts), shoot-panel.ts (README screenshots), chrome.ts (shared by both), readme-assets.ts (run by `preversion`; manifest.ts formats what its `--mark` writes), sync-skill-version.ts (run by `npm version`), write-build-id.ts (run by `pnpm build`), pin-english-npm-readme.ts (run by `prepublishOnly`, so the npm readme is README.md), design-system.ts (`pnpm design-system`: the Design System's files from the code, into `design-system/dist/`)
assets/brand/     the painted mark (Sai, ADR-0064) as PNGs, shipped in the package; core/brand-mark.ts reads them
docs/             adr/, specs/, plans/, verification/, agents/ (rules for agents), architecture/ (architecture snapshots), grill/ (design interviews), guide/ (user guide, English and .zh-CN.md), assets/ (README banner and screenshots), release.md
```
