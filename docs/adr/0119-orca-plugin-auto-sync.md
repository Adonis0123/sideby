# ADR-0119: Keep the Orca `sideby-sessions` plugin in sync with sideby installs

- **Date**: 2026-12-08
- **Status**: Accepted
- **Related**: ADR-0021 (Update & skill sync), ADR-0024 (Local Build), ADR-0088 (Orca plugin packaging)

## Context

sideby ships three host mods inside the npm package:

- `mods/claude/` is passed directly via `--plugin-dir` on every Claude Code launch.
- `mods/pi/speed.js` is loaded directly from the package path on every pi launch.
- `mods/orca/` (`local.sideby-sessions`) is **copied** by Orca into Orca's own plugin store (`<orcaDataDir>/plugins/local.sideby-sessions/<contentHash>/`) when installed.

Because Orca runs a copied snapshot, upgrading sideby via `sideby update`, Auto Update, `pnpm local`, or `pnpm local --off` previously left Orca running an older copy of `worker.mjs` and `panel.tsx`. In addition, `mods/orca/orca-plugin.json` carried a fixed `0.4.0` version string instead of tracking `package.json`, making drift invisible in `orca plugin list` and `sideby orca status`.

Orca's own CLI (`orca plugin update local.sideby-sessions --json`) re-copies a `local-path` plugin and restarts its worker **without asking for re-approval** as long as the resolved source directory and requested capabilities do not expand. When permissions grow or the resolved path moves (for example when `pnpm local` symlinks the global npm folder to the Local Build folder), Orca exits `3` with `approval_required` and prints the exact `--approve <fingerprint>` command.

## Decision

1. **Sync the manifest version at release time**: `scripts/sync-skill-version.ts` updates both `skills/sideby/SKILL.md` (`metadata.version`) and `mods/orca/orca-plugin.json` (`version`) to `package.json`'s version during `npm version`. `src/core/skill-version.test.ts` enforces both, and `.github/workflows/release.yml` includes `mods/orca/orca-plugin.json` in its version-only CI reuse allowlist.
2. **Zero-cost local detection**: `src/core/orca-plugin.ts` checks `<orcaPluginsDir>/local.sideby-sessions/current` and its `<hash>/orca-plugin.json` directly on disk without spawning `orca`. Machines that never installed the Orca plugin pay zero subprocess cost.
3. **Automatic best-effort refresh in `afterInstall()`**: `applyUpdate`, Auto Update, `switchLocal`, and `pnpm local` call `refreshOrcaPlugin()` when `local.sideby-sessions` is installed. It runs `orca plugin update local.sideby-sessions --json` without a shell and **never passes `--approve`**.
   - Exit `0` with `ok: true`: records `orcaPluginUpdated: true` and reports the refreshed plugin.
   - Exit `3` (`approval_required` / `approval_stale`): records `orcaPluginUpdated: false` and surfaces Orca's exact `--approve` command to the user so approval stays explicit.
   - Missing `orca` binary or any other failure: records `orcaPluginUpdated: false` with a plain next step, never failing the CLI update or switch.
4. **Visible drift and standalone catch-up**: `sideby orca status` shows the installed plugin version and flags when it trails the running sideby version; `sideby update` can refresh an outdated Orca plugin even when the CLI is already on the latest version.

## Consequences

- Regular npm users who installed `local.sideby-sessions` from `$(npm root -g)/sideby/mods/orca` keep the plugin automatically updated across `sideby update` and Auto Update without re-approving unchanged capabilities.
- Security boundaries remain intact: sideby never bypasses Orca's consent fingerprint or modifies Orca's plugin store directly.
- Developers toggling `pnpm local` and `pnpm local --off` see Orca's explicit `--approve` notice when the symlink changes `realpath`, rather than silent drift.

## Update (2026-12-23): the maintainer's switch approves its own plugin

`pnpm local`, `--back`, `--off` and the release they end moved the plugin between two folders and left a command to paste each time. `scripts/orca-plugin-move.ts` now gives that approval itself, only when Orca's own answer says that the plugin is `local.sideby-sessions` and that it comes from, and moves between, the Local Build and the global npm package of the same machine. Access a new version adds is approved too and printed: both folders hold the maintainer's own code. Anything else still shows the command. The script is not in the npm package: `sideby update`, Auto Update and the Panel's switch still never pass `--approve`.

## Update (2026-12-26): catch-up sync, Panel catch-up, fresh post-install paths, and WSL -> Windows Orca

Four gaps still let `local.sideby-sessions` drift behind sideby:

1. **External CLI upgrades and transient failures**: `afterInstall()` only ran when sideby upgraded itself. Upgrading the CLI externally (for example `npm install -g sideby@latest` or a periodic tool updater), or a transient refresh failure while Orca was closed, left the plugin behind with no retry. `backgroundCheck()` now runs `orcaPluginAutoSync()` alongside `skillAutoSync()` whenever Auto Update is on and the CLI is already current, retrying transient failures after an hour (`RETRY_INTERVAL_MS`) and approval-required results only once a day (`AUTO_RETRY_MS`) or on a new sideby version. `afterCommandPlan()` surfaces an outdated plugin once a day when Auto Update is off (or when the source moved) and triggers `sideby update-check` when Auto Update can refresh it; the writable Panel triggers the same catch-up in-process on state reads.
2. **Panel catch-up when the CLI is current**: the Panel's header update badge, version popover, and Update dialog now show an outdated Orca plugin when the CLI is already current and call `POST /api/update` with `{ confirm: true, orcaPlugin: true }` (never passing `--approve`; `approval-required` and `source-moved` show Orca's details and exact command).
3. **Fresh post-install package path and local host targeting**: `applyUpdate()` re-resolves the newly installed `packageDir` after the package manager finishes (so symlinked global managers like pnpm/bun do not compare against the pre-install version folder), and `runOrcaPluginUpdate()` strips `ORCA_ENVIRONMENT` and `ORCA_PAIRING_CODE` so local plugin refreshes never target a paired remote Orca server.
4. **WSL2 with Windows Orca Desktop**: on WSL, WSL's `orcad` daemon does not serve plugins (`ORCA_USER_DATA_PATH` inside Orca points at `~/.orca` and `~/.orca/cli/bin/orca-ide` rejects `plugin` commands). When no native Linux plugin is installed under `$XDG_CONFIG_HOME/orca/plugins`, sideby resolves Windows Orca's `%APPDATA%\orca\plugins` (via `askWindowsDirs`, with a zero-subprocess scan first on hot paths), normalizes Windows UNC WSL paths (`\\wsl.localhost\<distro>\...` and `\\wsl$\<distro>\...`) against the WSL package path, formats reinstall/install commands with single-quoted UNC paths (`orca.exe plugin install '\\wsl.localhost\<distro>\...'`, which works identically in bash, zsh, fish, and PowerShell), and invokes Windows `orca.exe` (without `ORCA_USER_DATA_PATH`). Native `win32` also resolves `orca.exe` and `%LOCALAPPDATA%\Programs\orca\resources\bin\orca.exe` with case-insensitive path matching. `scripts/orca-plugin-move.ts` handles the same Windows Orca UNC paths on WSL.
5. **Out-of-the-box install and Windows/WSL worker runtime**: `sideby orca status` (`--json` + text) and the Panel's `/api/orca/status` (Sessions → Orca card) now surface `orcaPluginStatus()` with the exact platform-ready `installCommand` / `updateCommand` (never `--approve`), so any user on macOS, Linux, Windows, or WSL2 installs from the right package directory and syncs automatically thereafter. Inside `mods/orca/src/worker.mjs`, Windows Orca Desktop detects WSL installs (from `import.meta.url`, `plugins.lock.json`, or WSL fallback when Windows has no native `sideby`), resolves the WSL `sideby` binary and user `PATH` once across `bash`/`zsh` and common Node version managers, runs `sideby orca-bridge` and one-shot commands via `wsl.exe -d <distro> --exec /usr/bin/env PATH=... <sideby>` with zero shell interpolation, queries the matching WSL Orca `--environment "<distro> (WSL)"` for chats/layouts/jumps, normalizes UNC paths to POSIX paths for workspace matching, and routes panel copy buttons through a worker `clipboard.copy` handler backed by UTF-8 PowerShell `Set-Clipboard` on Windows (with `clip` fallback).

## Update (2026-12-26, part 2): guided one-click approval and default-on local catch-up sync

Copying a shell command and re-running `--approve <fingerprint>` by hand remained unnecessary friction for beginners, while gating local plugin catch-up sync behind `config.update.auto: true` left already-installed plugins stale after external CLI upgrades (`npm i -g sideby@latest`).

1. **Guided preview-then-approve in CLI, Panel, and skill**: `sideby orca plugin [status|install|update|uninstall|open] [--yes] [--approve <fp>] [--json]` and `POST /api/orca/plugin` provide a guided flow without ever weakening Orca's consent boundary. Preview (`apply: false` / CLI without `--yes`) runs `orca plugin install <mods/orca> --json` without `--approve`, verifies `pluginKey === "local.sideby-sessions"` and that `source.path` resolves to this package's `mods/orca`, and presents Orca's exact `grants` and validated `approvalFingerprint`. Only after explicit user confirmation (**Approve & install** / `--yes`, or **Approve & update** / `--approve <fp> --yes` when an update grows permissions) does sideby pass `--approve <fingerprint>`. A stale fingerprint (`approval_stale`) refreshes the preview instead of retrying. The Panel also shows a dismissible one-time banner on the home page (alongside the Sessions → Orca card) whenever Orca is detected (`orcaAvailable`, including native Windows and fresh WSL2 hosts) and the plugin is not installed yet, plus **Open in Orca** and **Uninstall**.
2. **Default-on local catch-up sync for already-installed plugins**: `orcaPluginAutoPending()` no longer requires `config.update.auto === true`. Syncing an already-installed, same-source plugin to the locally installed `sideby` version makes zero network requests and never passes `--approve`. It triggers automatically from CLI post-command checks (TTY and `--json`), writable Panel reads, and `sideby orca-bridge` startup when Orca launches the plugin worker — while still waiting when `config.update.auto === true` has a newer npm CLI pending, respecting `update.check: false`, `NO_UPDATE_NOTIFIER`, `SIDEBY_NO_UPDATE_NOTIFIER`, `CI`, and Local Builds, and stopping for 24 h on `approval-required` or `source-moved`.
