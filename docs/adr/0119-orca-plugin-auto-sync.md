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
