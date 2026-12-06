# ADR-0095: Disable Families and Accounts

Date: 2026-11-29 · Status: accepted

## Context

Users sometimes pause an AI Host for a period (quota exhaustion, policy suspension, or switching to another vendor) while keeping its past conversations, shared rules, and configuration intact, or while keeping specific third-party API Accounts runnable through the same Host CLI.

Existing controls each solved a different problem:

- **Hidden** (`display.hiddenFamilies` / `display.hidden`, spec §3.25) hides rows from lists only; background Quota fetches, `sideby next`, Pick Commands, Auto Handoff, `sideby ask`, and `sideby run` still use the hidden Family or Account.
- **Quota checks off** (`quota.check.<family>: false`, spec §3.26) stops background Quota polling for one Family, while local Quota readings, picks, handoffs, AI Tasks, and Launches stay active.
- **Disabling a Family Plugin** (`plugins.<name>.enabled: false`) stops loading the Family altogether, so `sideby history` drops its indexed sessions, `shell-init` drops its functions, and running a short command only reports an unknown family or account.

## Decision

1. **Config shape (`config.disabled`)**:
   - Store operational pause state in `config.disabled` with three optional normalized fields:
     - `families?: string[]`: Families whose **subscription** Accounts (`kind !== 'api'`) are paused. API Accounts (`proxy.env`) stay active automatically unless paused individually in `accounts`.
     - `accounts?: Record<string, string[]>`: individually disabled Accounts by Family (always expanded across Same Login peers; overrides API pass-through when explicitly targeted).
     - `keep?: Record<string, string[]>`: specific subscription Accounts of a disabled Family that remain runnable as explicit exceptions.
   - `sideby enable <family>` removes `<family>` from `disabled.families` and clears subscription entries from `disabled.accounts.<family>`, while **preserving `disabled.keep.<family>`** (so re-disabling the Family later restores the same exception set with one command or click) and **preserving explicitly disabled API accounts** in `disabled.accounts.<family>`.

2. **Operational scope when disabled**:
   - **Preserved**: API Accounts (`proxy.env`), Session History (`sideby history` index and search remain intact), Shared Items and Host symlinks, short commands (`shell-init`), and saved configuration.
   - **Stopped for disabled accounts (all subscriptions when a Family is disabled)**: Quota reads and fetches (`ownQuota` returns `{ status: 'unavailable', reason: 'not-enabled' }`), `refreshQuota`, `afterLogin` quota checks, `sideby next` / Pick Commands / Auto Handoff (both `sameFamily` and `otherFamilies`), `sideby ask --choices` and `pickTaskAccount`, Menu Bar sections, full-scope `sideby doctor` checks (explicitly targeting a disabled Family/Account still runs), `sideby run`, `sideby resume` fallback routing, and `sideby desktop`.
   - Launching a disabled Account (`run`, `desktop`, or `ask --account`) fails with `UserError` (`code: 'disabled'`) naming `sideby enable <family>` or `sideby enable <ref>`.

3. **Surfaces (`sideby/AGENTS.md` rule)**:
   - CLI: `sideby disable [<family|account>] [--keep <account,...>] [--all] [--json]` and `sideby enable <family|account> [--json]`, plus `(disabled)` omission/notes in `sideby list`.
   - Panel: a persistent compact banner when any Family or Account is disabled for one-click re-enable, plus row-menu Disable/Enable actions with undo toasts.
   - Skill: documented in `skills/sideby/SKILL.md` and `skills/sideby/references/accounts.md`.

4. **Architecture snapshot**:
   - Design component and relationship inventory lives in [2026-11-29-disable-switch.md](../architecture/2026-11-29-disable-switch.md).

## Consequences

- Downstream orchestrators, updaters, and review scripts can read `sideby disable --json` or `sideby list --json` (`families[].disabled` / `accounts[].disabled`) as the single source of truth instead of maintaining separate allow/deny lists.
- Adding optional `disabled` fields to `config.json`, `FamilyInfo`, `AccountStatus`, and `PanelState` preserves `schemaVersion: 1`.
