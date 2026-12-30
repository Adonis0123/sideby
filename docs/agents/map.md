# Map

Where each part of the code lives. Linked from `AGENTS.md` ("Read when"); the public contract files are listed there.

```
src/
├── cli/          argument parsing and subcommands; I/O only, no business logic; `agy-shim.ts` is the internal ACP routing entry (ADR-0096)
├── core/         shared business logic (every non-test module is listed below; checked by `src/cli/skill-coverage.test.ts`):
│                 Basics & accounts:
│                   paths.ts, version.ts, fs-safe.ts (O_NOFOLLOW/ownedFolder/atomic writes), lock.ts (PID-aware lock files), leaf-util.ts (zero-dependency helpers for hooks), errors.ts,
│                   config.ts, accounts.ts (discovery), account-name.ts (leaf validator), secret-file.ts (`proxy.env`),
│                   create.ts (`sideby new`), remove.ts (trash move + cleanup, ADR-0087), trash.ts (`systemTrash`/`keepInState`),
│                   merge.ts (`sideby merge`: a duplicate Claude folder into the Main Account, §3.66, ADR-0144), merge-fold.ts (one pass that gives each file a name in the Main Account), fold-files.ts (the no-overwrite file helpers it shares with the memory fold), merge-test-helpers.ts (what its tests share),
│                   disabled.ts (paused Families/Accounts, ADR-0095), same-login.ts (Login Key & clustering, ADR-0016),
│                   login-check.ts (before/after sign-in check, §3.21), login-mark.ts (post-login and login-lost markers, ADR-0071, ADR-0158), login-reminder.ts (one notification per ended sign-in, ADR-0158),
│                   private-browser.ts (sign-in in a private window, ADR-0123),
│                   login-path.ts (login-shell PATH), windows-dirs.ts (WSL Windows paths), probe.ts (`sideby try`)
│                 Share modes & doctor:
│                   doctor.ts (`sideby doctor`), share-modes.ts (every "never do" rule of §3.3), share-mode-names.ts, share-meaning.ts (`sideby families`),
│                   toml-merge.ts (surgical TOML `[mcp_servers]` merge, ADR-0007), last-doctor.ts (doctor history)
│                 Shell, launch, aliases & commands:
│                   launch.ts (Host launch env/args preparation), terminal.ts (`sideby terminal` & opening commands in terminals),
│                   shell-init.ts (`sideby shell-init`), shell-setup.ts (`shell-init setup`, ADR-0036),
│                   pick-commands.ts (`alias add --pick`, ADR-0035), pick-records.ts (spread-out picks, ADR-0083),
│                   resume.ts (`sideby resume`, ADR-0009), session-hooks.ts (merged Claude `--settings` / Codex `-c hooks`),
│                   cli-commands.ts (Command List, §3.38), search-catalog.ts (Command Palette catalog, §3.36)
│                 Quota, usage & limits:
│                   quota-fetch.ts & quota-store.ts (throttled Host-CLI quota checks & cache, §3.26),
│                   quota-levels.ts (warning levels, `windowAge` ADR-0073, `limitResetOffer`),
│                   limit-reset.ts (operation records & per-login spend lock, §3.40, ADR-0072; flow in runtime.ts),
│                   usage-days.ts (per-day usage buckets), file-memo.ts & memo-store.ts (`file-memo-2.json` parse cache),
│                   identity.ts (email/org reader helpers)
│                 Handoff & Auto Handoff:
│                   handoff.ts (ranking for `sideby next`),
│                   handoff-select.ts, handoff-run.ts, handoff-chat.ts and handoff-chat-mark.ts (an Orca Claude Chat, ADR-0157), orca-claude-accounts.ts (Claude accounts Orca keeps itself, ADR-0157), handoff-chain.ts, handoff-brief.ts, handoff-title.ts, handoff-title-lookup.ts, handoff-doctor.ts,
│                   handoff-enable.ts, handoff-overview.ts, handoff-rules.ts, handoff-status.ts (Auto Handoff, §3.17)
│                 Tuning, model, Host settings & Claude features:
│                   tuning.ts (pure Compaction Threshold replay, §3.18; per-Family readers in families/<id>/tuning.ts),
│                   tuning-apply.ts (`autoCompactWindow` writer, ADR-0012),
│                   model-choice.ts (model/effort per Account, §3.19, ADR-0014),
│                   claude-settings-file.ts (single-key writer for Claude `settings.json`),
│                   remote-control.ts (`remoteControlAtStartup`, §3.22, ADR-0017),
│                   inbound.ts (`crossSessionInbound`, §3.32, ADR-0040),
│                   advisor.ts (`advisorModel` & `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS`, §3.41, ADR-0074),
│                   edit-settings.ts (`sideby edit`, §3.30, ADR-0033),
│                   claude-trust.ts (carried trust, §3.43, ADR-0078),
│                   claude-memory.ts (Shared Project Memory & Doctor fold, §3.44, ADR-0081),
│                   skill-scopes.ts (Skill Scopes, Repository skills on demand & Collapse List, §3.49–3.51, ADR-0106–0108),
│                   skill-delivery.ts (per-Host delivery table, §3.57, ADR-0120), repo-skill-file.ts (Antigravity's `.agents/skills.json` in each checkout, ADR-0120),
│                   skill-follow-ups.ts (which skills a waiting session is offered) and skill-send.ts (typing one into it, every guard), §3.62, ADR-0136,
│                   skill-list.ts (every Host's skills, the hint file, `skills list`, §3.61, ADR-0135; folders and call syntax in families/skill-hosts.ts),
│                   skill-workflows.ts (the workflows a Skills list can show, §3.61, ADR-0141)
│                 Sessions, history, messaging & Orca:
│                   session-status.ts, session-attention.ts and session-seen.ts (what a session asks, its last reply, read marks, ADR-0130), orca-turns.ts (what Orca knows of each agent's last turn and whether it was read, ADR-0159), session-closed.ts (when each session was closed, ADR-0133), session-select.ts, session-handoffs.ts, session-open.ts (`sessions open`, ADR-0113),
│                   orca-type.ts (what typing into a session's own Orca terminal needs: owner, lock, screen, send; ADR-0112, ADR-0136), session-restart.ts (`sessions restart`, ADR-0112), run-link.ts (orchestrator Run Board link, ADR-0041),
│                   live-sessions-procs.ts, live-sessions-format.ts, live-sessions-title.ts, live-sessions-copy.ts (Live Sessions helpers, §3.32),
│                   messages.ts (cross-session Messages, §3.32, ADR-0040), prompt-origin.ts (human vs injected prompt detection),
│                   caller-session.ts (the session a command was started from, ADR-0126), sidechat.ts, sidechat-excerpt.ts, sidechat-store.ts, sidechat-files.ts, sidechat-sources.ts, sidechat-drafts.ts (Side Chats, §3.64, ADR-0150; attached files, ADR-0161; a chosen skill, a project's files and questions not sent yet, ADR-0163; conclusions a session takes, ADR-0155; per-Host record entries and
│                   answer arguments in families/sidechat.ts, side runs recognised by families/side-run.ts),
│                   history.ts, history-index.ts (SQLite index, ADR-0042), history-group.ts, history-project.ts (which Project a folder is, for every list, ADR-0154),
│                   history-open.ts (`history open`, ADR-0098), project-categories.ts (plugin categories, ADR-0044),
│                   orca-chat.ts (Orca Chat CLI adapter, ADR-0088), orca-chat-bindings.ts (sticky `agy` Chat bindings, ADR-0091/0096),
│                   orca-chat-record.ts (read-only: was a Chat switched to Antigravity from another AI, ADR-0096),
│                   orca-chat-launch.ts (prompt-hash intents & Chat launch, ADR-0098), orca-start.ts (the New AI session menu and `orca open --here`, ADR-0153), orca-shim.ts (opt-in `agy` PATH shim, ADR-0096),
│                   orca-terminals.ts (session terminal lookup, ADR-0101), orca-open.ts (`orca open`, ADR-0111),
│                   orca-launch-link.ts (Orca Launch Links, ADR-0114/0115), orca-plugin.ts (Orca sideby-sessions plugin sync, ADR-0119),
                  orca-bridge.ts (warm NDJSON stdio bridge for the Orca HTML panel, ADR-0129)
│                 Unattended Mode, Progress, Speed & Network Guard:
│                   desktop-presence.ts (macOS lock/idle probe, ADR-0094),
│                   unattended.ts, unattended-state.ts, unattended-pending.ts, unattended-retry.ts (ADR-0067),
│                   unattended-wait.ts (Answer Wait, ADR-0077), unattended-attended.ts (Attended Sessions, ADR-0075),
│                   unattended-followup.ts (post-decision replies, ADR-0078), unattended-ended.ts (end-of-stretch outbox),
│                   pending-urgent.ts, pending-summary.ts, pending-summary-refresh.ts (urgent ones and the Pending Summary, ADR-0125),
│                   unattended-agy.ts (`agy` hooks.json setup, ADR-0089), unattended-grok.ts (`grok` hook setup, ADR-0104),
│                   progress.ts, progress-state.ts (Progress Reminders, §3.42, ADR-0076),
│                   speed.ts, speed-grok.ts (Output speed & Grok `config.toml` setup, §3.52, ADR-0109/0110),
│                   egress.ts, network.ts (Network Guard via `network-portal/egress`, §3.35, ADR-0053/0099)
│                 AI Tasks, Desktop, Browser, Panel & Updates:
│                   ask.ts, task-spec.ts (Portal Task Specs, ADR-0030), attachments.ts (AI Task image/video staging, §3.28),
│                   desktop-app.ts (`sideby desktop`, §3.20; defs in families/desktop.ts), app-profiles.ts (Grok Bot windows, ADR-0019),
│                   browser-profiles.ts & leveldb-keys.ts (`sideby browser`, §3.24; sites in families/browser.ts),
│                   themes.ts (Built-in & custom Panel Themes, §3.34), brand-mark.ts (painted mark PNGs, ADR-0064),
│                   autostart.ts (Panel login autostart, ADR-0029/0055),
│                   update.ts, after-install.ts, local-build.ts (Update Check, `sideby update`, Local Build, ADR-0021/0024),
│                   skill-check.ts (installed sideby skill version check)
├── agy/          the `agy-statusline` and `agy-title` internal helpers (leaf imports only, ADR-0088): Session Label formatting, ancestor PID lookup, and `<state>/agy-live/<pid>.json` writer
├── plugins/      loader (trust checks), hook bus, built-in account-script
├── families/     claude, codex, grok, pi, agy: each a Family Plugin; index.ts lists built-ins in load order
│                 agy/ is a multi-account Family via `--app_data_dir` + `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` (ADR-0090, superseding ADR-0047 for agy); agy/quota.ts asks `agy -p /usage` for its Quota (ADR-0048); agy/mod.ts, agy/live-sessions.ts and agy/deliver.ts implement terminal `--settings` labels, per-Account Live Sessions and optional Orca Chat delivery (ADR-0088)
│                 logos.ts holds the built-in marks each FamilyDef sets as `logo`
│                 messaging.ts lists each Family's Message channel; orca-terminal.ts delivers to Grok Build, pi, daemon-mode Codex (ADR-0127) and Antigravity CLI outside Chats (ADR-0128) through the Orca terminal they run in, orca-sender.ts verifies the Orca sender (ADR-0103)
│                 claude/ reads quota from the tap cache and asks `claude -p /usage` for it (quota-fetch.ts, ADR-0063), usage from projects/**/*.jsonl;
│                 codex/rollout.ts reads quota and usage from sessions/**/rollout-*.jsonl;
│                 grok/quota.ts asks the grok CLI for its Quota, grok/quota-log.ts reads the Quota Grok logs (ADR-0025);
│                 identity readers pick only email/organization from login files (core/identity.ts);
│                 readers remember each file's parse until it changes (core/file-memo.ts)
├── quota/        `quota setup|teardown claude` and the `statusline-tap` entry (thin; cache logic in families/claude/quota-cache.ts)
├── handoff/      the `handoff-hook` entry (leaf imports only), its messages and the per-Host reader contract;
│                 each Family's reader is families/<id>/handoff-hook.ts, its `handoff` member families/<id>/handoff.ts
├── unattended/   the `unattended-hook` entry (leaf imports only): answers ask tools and Claude Code's permission requests, starts a failed Claude turn again, and lets a question nobody answers go on after the wait (§3.37)
├── speed/        the `speed-line` entry (leaf imports only) Grok's status line runs (§3.52, ADR-0109)
├── progress/     the `progress-hook` entry (leaf imports only): Progress Reminders while a Claude session waits on background work (§3.42, ADR-0076)
├── network/      the `network-hook` entry (leaf imports only) for Network Guard (§3.35, ADR-0053): exit 2 blocks a prompt or tool call
├── panel/        createPanelHandler, the standalone server, the inline page and theme.ts (host theme tokens);
│                 client/ holds the typechecked browser script (`main.ts` + `globals.d.ts`, checked by `tsconfig.panel.json`) assembled into `page-script.ts`;
│                 page-logic.ts projectGroups/groupWords: the one grouping of running Sessions by Project, for the Panel, the Orca plugin and `sessions --group project` (ADR-0154)
│                 page-logic.ts suggestName/suggestAlias also pick the name and short command for `new --next`;
│                 background.ts runs the server detached (`ui --background`, `--stop`);
│                 changes.ts: the change feed (`GET /api/changes`, §3.45, ADR-0084) that watches Quota files while a page asks (folders in families/quota-watch.ts);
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
mods/orca/        Orca `sideby-sessions` plugin (ADR-0088, ADR-0116, ADR-0129): `src/worker.mjs` trusted worker (`front.mjs`: which tab is in front, the one read-only call that goes past Orca's plugin API, ADR-0139, ADR-0160) + `panel/`: the isolated HTML panel (`app.js`; its Skills tab is `skills.js`, ADR-0140; its New AI session menu `start.js`, ADR-0153) with `shared.js` built by `scripts/build-orca-panel.ts`
                  panel/sidechat/: the Side chat tab in modules (`../sidechat.js` is only the door), one folder per feature under `features/`; read its README.md before adding one
                  panel/vendor/: the Markdown parser and the code colours, written by `scripts/build-orca-vendor.ts` and never by hand
scripts/          local.ts (`pnpm local`, Local Build, ADR-0024), orca-plugin-move.ts (approves the Orca plugin from sideby's own two folders, ADR-0119), orca-catalog.ts (`npm version` runs it: writes the root `orca-catalog.json` for Orca's catalog, ADR-0152), release.ts (`pnpm release`), leak-check.sh, budget.ts (`pnpm budget`), test-time-reporter.ts (`pnpm test` slow-file warning), demo-home.ts, record-demo.ts (README demo GIF; demo-mark.ts writes its outro mark from brand-mark.ts), shoot-panel.ts (README screenshots), chrome.ts (shared by both), readme-assets.ts (run by `preversion`; manifest.ts formats what its `--mark` writes), sync-skill-version.ts (run by `npm version`), write-build-id.ts (run by `pnpm build`), build-orca-panel.ts (builds `mods/orca/panel/` from `panel/src` + `page-logic.ts` + `logos.ts`), build-orca-vendor.ts (writes `mods/orca/panel/vendor/` from pinned packages and the bundle's source in `scripts/orca-vendor/`; `--check` in `pnpm check`), pin-english-npm-readme.ts (run by `prepublishOnly`, so the npm readme is README.md), design-system.ts (`pnpm design-system`: the Design System's files from the code, into `design-system/dist/`)
assets/brand/     the painted mark (Sai, ADR-0064) as PNGs, shipped in the package; core/brand-mark.ts reads them
docs/             adr/, specs/, plans/, verification/, agents/ (rules for agents), architecture/ (architecture snapshots), grill/ (design interviews), guide/ (user guide, English and .zh-CN.md; `skills.md` is the Skills lists and their workflows, ADR-0141), assets/ (README banner and screenshots), release.md
```
