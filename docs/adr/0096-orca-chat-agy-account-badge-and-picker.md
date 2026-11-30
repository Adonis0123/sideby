# ADR-0096: Orca Chat `agy` Account Badge and Account Picker

Date: 2026-11-29 · Status: accepted

Architecture snapshot: [docs/architecture/2026-11-29-orca-agy-account-badge-and-picker.md](../architecture/2026-11-29-orca-agy-account-badge-and-picker.md)

Amends ADR-0088 (Orca Chat delivery & `mods/orca` plugin) and ADR-0091 (`agy` pick commands & sticky Orca Chat binding).

## Context

Users running multiple Antigravity CLI (`agy`) subscription accounts (`agy:main`, `agy:002`, ...) inside Orca Chat (`agy acp`) hit two daily friction points:

1. **No visible account indicator**: `agy acp` does not render terminal `statusLine` labels (`agyMod`, ADR-0088), Orca Host API 1.10 (`agents.list` / `workspace.readContext`) does not expose a `focused` flag for Chats (so `mods/orca` always collapses the bottom status bar to `sideby · N sessions`), the `mods/orca` sidebar hides live `account` names in tiny muted text and hardcodes `agy` for sleeping Chats, and the Orca Chat window footer (`→ Google account ⌄`) shows Orca's own managed-account switcher rather than which sideby `agy00x` directory is active.
2. **No way to pick `agy00x` for Orca Chats**: Orca spawns `agy acp` directly via `orca-provider-exec` without running interactive shell functions (`sideby shell-init`). Inspection of Orca 1.4.282 (`out/main/chunks/bot-launch-tools-*.js` and `acp-structured-launch-resolution-*.js`) shows that Antigravity ACP sets `ignoreAgentCommandSetting: true` (ignoring Settings → Agents → Antigravity → Command) and instead resolves `agy` from the host login-shell `PATH` combined with `agentDefaultEnv.antigravity.PATH`, while readiness probes (`--version` and unattributed `acp` `initialize` + `listSessions`) run without `ORCA_AGENT_SESSION_ID`. Furthermore, neither the public `orca agent launch` CLI nor Host API 1.10 allows reserving a Chat `sessionId`, and `src/core/orca-chat-bindings.ts` currently stores up to 500 entries in a single `accounts.json` file (silently evicting older entries, allowing overwrites, treating missing/removed bound accounts as unbound, and dropping files over 256 KB to `{}` in older releases).

## Decision

1. **Domain separation & Orca native account boundary**:
   - Define **Orca Chat Target** (new-Chat default account: `auto` or a pinned `agy:<name>`) and **Sticky Chat Binding** (durable `ORCA_AGENT_SESSION_ID → account` association) in `CONTEXT.md`.
   - Keep isolation strictly inside sideby's `--app_data_dir` + `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` model (ADR-0090); never read or mutate Orca's managed Antigravity account vault or the OS Keychain.
   - When Orca has managed Antigravity accounts configured (`orca account list --agent antigravity --json`), surface a conflict notice explaining what each switcher owns, and pause sideby routing when Orca's own managed switcher is actively controlling launches.

2. **Opt-in sideby-owned PATH shim (`sideby orca setup|teardown|status`)**:
   - Provide an opt-in standalone executable shim in sideby's own bin directory (`~/.local/share/sideby/shims/agy`), leaving the real `agy` binary untouched in place.
   - Because Orca 1.4.282 skips `agentCmdOverrides.antigravity` and has no public CLI/Host API to write `agentDefaultEnv`, `sideby orca setup` previews (exit code 10) both the shim path and one reversible, tagged `PATH` block in the user's login-shell profile (zsh `$ZDOTDIR/.zlogin` / `~/.zlogin`—verified in Orca 1.4.282 `login-shell-environment` `zsh -ilc` so `.zshrc`'s `~/.local/bin` prepend cannot shadow it—or the first existing bash login file `.bash_profile` / `.bash_login` / `.profile`, following ADR-0036's exact byte-match teardown rules) and applies them only after `--yes`. At `setup`, sideby also takes a read-only `pre-existing` snapshot of currently open Antigravity Chats (`orca agent list --json`) so pre-setup tabs do not steal new-Chat routes on wake; `teardown` previews and warns if restorable non-main bound Chats exist before removing the block and shim.
   - Non-Chat calls (`--version`, terminal invocations, and readiness probes verified in Orca 1.4.282 `antigravity-chat-route` to omit `ORCA_STRUCTURED_SESSION` and `ORCA_AGENT_SESSION_ID`) pass straight through via `exec` to the resolved real `agy` with `SIDEBY_AGY_SHIM_ACTIVE=1`. Only when `ORCA_STRUCTURED_SESSION=1`, a valid `ORCA_AGENT_SESSION_ID`, and `acp` all hold does sideby resolve the account.
   - If `ORCA_STRUCTURED_SESSION=1` is set with an invalid/missing `ORCA_AGENT_SESSION_ID`, or if `sideby` fails during a managed Chat route, stop with an actionable stderr error instead of silently falling back to `agy:main`.
   - When extra `agy` accounts exist and `orca account list --agent antigravity --json` explicitly reports `chatAgySignedOut: true`, `status`, `doctor`, and the sidebar warn that Orca verifies `agy:main` before creating Chats.
   - Note: runtime startup across alternative shells/OSes beyond verified zsh/bash (`zsh -ilc`/`-lc`, Orca 1.4.282) remains `UNVERIFIED` until live testing in those shells.

3. **Account selection for new vs existing Chats (non-blocking, ACP-safe)**:
   - Terminal `ag` retains its existing spec §3.13 / ADR-0091 contract (`no-quota-data` falls back to `agy:main`).
   - Inside Orca ACP (`agy acp`), never read `stdin` (reserved for ACP JSON-RPC) and never run blocking `/usage` probes on the launch hot path.
   - Existing bound Chats always follow their Sticky Chat Binding. For confirmed new unbound Chats in `auto` mode, rank eligible enabled accounts by `agy.pickGroup` (default `Gemini Models`) using cached quota and local Pick Records, preferring an eligible `agy:main` when no quota cache exists yet (missing or expired-reset caches are not treated as exhausted; `agy:main`'s `unknown` Keychain login state never blocks on its own). Refuse launch with stderr + sidebar recovery actions when a pinned/bound account is disabled (ADR-0095), logged out, expired, or removed, or when all eligible accounts' valid cached quotas are exhausted. (If Orca cannot reliably distinguish new vs restored Chats—marked `UNVERIFIED`—only display `Unconfirmed` and do not auto-pick without a binding.)
   - One-shot "New Chat as `agy00x`" launch (`sideby orca chat`) is deferred until Orca exposes a public `sessionId` reservation or equivalent request token so concurrent native `+ New Chat` clicks in the same workspace cannot claim the wrong intent.

4. **Sharded Sticky Chat Binding v2 store (`orca-chat/accounts-v2/`)**:
   - Store authoritative bindings sharded by Chat ID under `<stateDir>/orca-chat/accounts-v2/` so growing beyond 256 KB never triggers legacy `readStoreFile`'s silent reset-to-empty overwrite on version rollback (`pnpm local --off`). Perform one-time read-only import from legacy `accounts.json` on enablement; check version compatibility at the shim entrypoint so downgraded binaries prompt switching back rather than corrupting bindings.
   - All ACP entrypoints use lock-guarded `bindIfAbsent` before spawning `agy`, while wakes of already-bound Chats read directly without lock contention (keeping terminal `sideby resume` scanning conversation databases as today).
   - Keep minimal durable account records indefinitely for long-inactive Chats (absence from `orca agent list` does not prove permanent deletion) while allowing time-bounded pruning of hot index metadata, and store account-generation metadata when available so removed-and-recreated same-named accounts still require explicit recovery.
   - Return discriminated lookup states (`bound`, `bound-missing`, `bound-disabled`, `unreadable`, `unbound`).

5. **Layered `agy00x` visibility, `mods/orca`, CLI, Panel & `shell-init` parity**:
   - **Sidebar & Sleeping Chat resolution**: Upgrade `local.sideby-sessions` (`mods/orca/`). Add `sideby orca chats --ids-stdin --json` (`schemaVersion: 1`, up to 100 IDs per batch, ordered response omitting raw Orca IDs) so `mods/orca/src/worker.mjs` resolves sleeping Chat accounts, binding health, active `Orca Chat Target` (with predicted `Auto → agy002` only from cached quota), `shimActive`, and `orcaManagedConflict` (`true | false | null`) without passing `orcaSessionId`, `pid`, or `transcript` to `panel.tsx` or browser Panel `/api/sessions`. Show prominent `agy001` / `Unconfirmed` badges on live and sleeping Chats.
   - **Status bar**: Show two concise items — workspace `agy` summary (`agy001 · 2 chats` / `agy001 + agy002`, or focused Chat when Orca provides `focused: true`) and active target (`New Chat: Auto → agy002` / `New Chat: agy002`), hiding the target item when only one `agy` account exists and the shim is off.
   - **Manual tab tag (`orca chat rename`)**: Default off for automatic renames; provide an explicit, idempotent per-Chat action (`Tag tab [agy001]` / `sideby orca tag <chat> --yes`) that adds or replaces a `[agy00x]` prefix via `orca chat rename`, skipping untitled `"Antigravity Chat"` placeholders. Zero prompt/transcript token cost.
   - **Four-surface parity**: Ship `sideby orca status|setup|teardown|target|tag|chats` (`--json`, `schemaVersion: 1`, exit 10 previews for mutations), matching sideby Panel controls (top picker, guided setup, conflict banner, smooth 120–200 ms transitions, `prefers-reduced-motion` support), `skills/sideby/`, and `shell-init` `resumeRouting` support for `agy` (`--conversation`, `--resume`, `-r`).

## Considered

- **Using Orca `Settings → Agents → Antigravity → Command` (`agentCmdOverrides.antigravity`)**: Verified in Orca 1.4.282 (`bot-launch-tools-*.js`) that Antigravity ACP sets `ignoreAgentCommandSetting: true` and skips `Command` completely.
- **One-shot "New Chat as `agy00x`" via workspace lock + short TTL**: Rejected for v1 because Orca's public `orca agent launch` CLI and Host API 1.10 expose no `--session-id`; a native `+ New Chat` click in the same workspace during launch could steal the pending intent and permanently bind the wrong account.
- **Expanding single-file `accounts.json` to 5,000 entries**: Rejected after Red-team review because published versions treat >256 KB `accounts.json` as `{}` and wipe all entries on next write.
- **Interactive `stdin` selection or blocking `/usage` on ACP startup, or auto-prefixing all Chat titles**: Rejected because ACP uses `stdin` for JSON-RPC, blocking `/usage` stalls startup, and `orca chat rename` mutates history and paired-phone views (interaction with Orca auto-naming remains `UNVERIFIED`).

## Consequences

- Users gain clear `agy00x` visibility across Orca's `sideby Sessions` sidebar (live and sleeping), bottom status bar, and optional manual `[agy00x]` tab tags without spending model tokens.
- New Orca Antigravity Chats can target `auto` (Room per Session) or a pinned `agy:<name>` while existing Chats stay safely pinned across sleep, wake, and version rollbacks.
- All three escalations (`Q6`, `Q10`, `Q11`) have been confirmed by the user (2026-11-30) and implemented across `mods/orca` (`0.2.0`), `sideby` CLI, Web Panel, skills, and docs. Runtime `UNVERIFIED` items remain for user-approved live activation: GUI `Orca.app` login-shell reload across alternative shells/OSes, live `local.sideby-sessions` v0.2.0 approval and end-to-end `agy acp` routing after `sideby orca setup --yes`, new-vs-restore attribution signal, and `orca chat rename` vs Orca auto-naming.
- Note on Orca 1.4.282 CLI boundary: `orca agent show` populates `updatedAt` with Orca's status observation timestamp (`evidenceObservedAt ?? receivedAt`) and does not expose a `createdAt` field, so `sideby agy-shim` gates unbound Chats behind a complete initial setup snapshot (`snapshotComplete: true`), generic title, `working` state, zero assistant reply, and `orca agent read` confirming zero conversation turns (`entries.length === 0`); any pre-setup 0-turn empty Chat omitted from an incomplete snapshot is rejected, and if missed by a complete snapshot has no prior conversation history.
