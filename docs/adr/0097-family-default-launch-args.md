# ADR-0097: Family-Level Default Launch Arguments

Date: 2026-11-30 · Status: accepted

## Context

`sideby` never adds permission-bypass or other host-specific flags by default (spec §3.5). Previously, users who wanted every account of a tool to start with the same arguments (such as `--dangerously-skip-permissions` or a default flag) had to repeat `accounts.<family>:<name>.args` for every single account. When a new account was added (`sideby new agy 002`), it started without those arguments until configured manually.

## Decision

1. **Config shape (`config.families.<family>.args`)**:
   - Add an optional top-level `families` record in `config.json`, keyed by family id (`claude`, `codex`, `grok`, `agy`, `pi`, or any plugin family):
     ```json
     "families": {
       "agy": {
         "args": ["--dangerously-skip-permissions"]
       }
     }
     ```
   - Removing all arguments for a family deletes `families.<family>` (and `families` when empty).

2. **Launch argument order and safety invariants**:
   - `launchCommand` passes arguments in order:
     `selectArgs` → `family.defaultArgs` → `keepTitle` → **`config.families.<family>.args`** → `config.accounts.<ref>.args` → alias `args` → user CLI args.
   - Account-level and command-line arguments appear after family defaults so per-account overrides still win.
   - `aiTaskArgs` runs on the full assembled list, so AI Tasks under default `ask.permissions: checked` (ADR-0031) still strip permission bypasses that came from `families.<family>.args`; `ask.permissions: account` (ADR-0070) keeps them.
   - `startArgsOf` (used by Doctor and `messages inbound`) and Auto Handoff eligibility combine `families.<family>.args` with `accounts.<ref>.args`.
   - `prepareLaunch` reloads `config.families` alongside `config.accounts` so long-running handoff chains see updates on the next hop.

3. **Surfaces (`AGENTS.md` rule)**:
   - **CLI**: `sideby args [family] [--json]` lists/reads defaults; `sideby args <family> [--yes] [--json] -- <arg...>` and `sideby args <family> --clear [--yes] [--json]` preview the config change (exit 10) and apply it with `--yes`.
   - **Panel**: Settings → Accounts → "Default launch arguments" opens a dialog listing each family with its current default arguments, editable inline with Save/Clear and undo toast (`POST /api/family/args`). `FamilyInfo` and `PanelState.families[]` expose optional `defaultArgs?: string[]` so the dialog opens at its final size with no extra fetch.
   - **Skill**: documented in `skills/sideby/SKILL.md` and `skills/sideby/references/accounts.md`.

## Consequences

- Adding optional `families` to `config.json` and optional `defaultArgs` to `FamilyInfo` / `FamilyDetail` preserves `schemaVersion: 1`.
- Existing per-account `accounts.<ref>.args` continues to work unchanged and overrides family defaults when both are set.
