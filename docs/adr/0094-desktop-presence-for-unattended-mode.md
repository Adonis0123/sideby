# ADR-0094: Desktop presence and policy separation for Unattended Mode

Status: accepted
Date: 2026-11-29

Amends ADR-0058 (Unattended Mode denies questions by schedule), ADR-0075 (Attended Sessions), and ADR-0077 (Answer Wait).

Architecture snapshot: [docs/architecture/2026-11-29-unattended-presence.md](../architecture/2026-11-29-unattended-presence.md)

## Context

Unattended Mode (ADR-0058) evaluates whether sessions proceed automatically strictly from the Schedule, manual overrides, and `--unattended` session flags. Three UX and behavioral gaps emerge in daily use:

1. **Schedule vs. active desktop presence**: While a night Slot is active (for example 23:00–08:00), a user working late at their computer still gets questions blocked immediately in Codex and Antigravity CLI (`agy`), and Claude Code only unlocks questions after the user sends a typed prompt (ADR-0075). Even then, the Panel header badge reads `Unattended`, leaving the user unable to tell whether the next question will appear or be refused.
2. **Stale 30-minute exception after locking the screen**: An **Attended Session** (ADR-0075) unconditionally lasts 30 minutes after a typed prompt. Locking the screen seconds after typing leaves `Turn Retry` disabled and subagent prompts stalled for 30 minutes, while an active `Answer Wait` (ADR-0077) still waits its full 10-minute timeout.
3. **Unattended walk-aways outside a Schedule and no Menu Bar visibility**: Stepping away outside scheduled hours leaves sessions waiting indefinitely unless manual mode was turned on beforehand, and the macOS Menu Bar Item (`src/menubar/`) exposes neither the current presence/unattended status nor a quick toggle.

Measured on macOS (`2026-11-29`, including Codex sandbox verification): `/usr/sbin/ioreg -n Root -d 1 -a` fails in sandboxed Node (`can't open file` because `-a` reopens `/dev/stdout`), whereas plain text mode `/usr/sbin/ioreg -n Root -d 1 -w 0` in parallel with `/usr/sbin/ioreg -c IOHIDSystem -d 4 -S` succeeds reliably at ~13–19 ms with zero Accessibility or Input Monitoring permissions and reads no keystroke content.

## Decision

1. **Separate Unattended Policy from Presence (`CONTEXT.md`)**:
   - Define **Unattended Policy** (when unattended action is authorized: Schedule Slots, manual `on`, optional `whenAway`, or `--unattended`) apart from **Desktop Presence** (estimated from local console lock and input idle time, never watching keystrokes) and **Attended Session** (per-session typed human prompt exception).
   - Keep `Unattended Mode` as the user-facing feature name.

2. **Zero-permission local Desktop Presence probe (`src/core/desktop-presence.ts`, leaf module)**:
   - On confirmed local macOS graphical sessions, run `/usr/sbin/ioreg -c IOHIDSystem -d 4 -S` (reading `HIDIdleTime`) and `/usr/sbin/ioreg -n Root -d 1 -w 0` (reading `IOConsoleLocked` and `IOConsoleUsers`) in parallel under a single shared `20 ms` deadline for hooks (`SIGKILL` and `maxBuffer` cap; sampled at most once per hook decision). Panel and CLI may reuse an in-process sample for up to 5 seconds. Expose fake-probe injection via `UnattendedHookDeps` and `createRuntime` (`desktopPresence`) so tests never touch the real OS, and disable in `withFakeHome` via `SIDEBY_NO_DESKTOP_PRESENCE=1`.
   - Verify local foreground GUI ownership from `IOConsoleUsers`: require an entry matching the current `uid` (`kCGSSessionUserIDKey`) with `kCGSSessionOnConsoleKey = Yes` and `kCGSessionLoginDoneKey = Yes`; otherwise (logged out, Fast User Switching background user, `SSH_*`, WSL, headless/CI) report `state: 'unknown', reason: 'not-local', source: 'none'`.
   - Classify presence `state` as `here | away | unknown` with `reason`: `active | locked | idle | not-local | probe-blocked | probe-failed`, and `source`: `macos | none`.
   - When local console ownership is confirmed and lock is `true` (`IOConsoleLocked = Yes` or `CGSSessionScreenIsLocked = Yes`), report `away / locked` even if the idle probe failed. Reporting `here` requires confirmed local ownership, unlocked screen, and idle `< 10 minutes`.
   - Distinguish remote/blocked environments from transient local glitches: explicit `SSH_*`, non-console UIDs, WSL, headless (`not-local`), or sandbox-denied environments (`probe-blocked` on `EPERM`/`EACCES`) fall back to the Schedule and per-session `Attended Session` rules (never marking `away` or silently halting overnight remote/sandbox tasks). Transient timeouts or unparseable samples of HID idle on a **confirmed** unlocked local graphical console (`probe-failed` with `locked: false`) fail open (ask normally during `askWhileHere` Slots) and never trigger `whenAway`; if `Root` itself fails or cannot confirm console ownership (`locked === undefined`), active Slots stay unattended so background macOS sessions do not stall waiting for input.
   - Linux (`loginctl`) is deferred until local graphical session ownership can be identified reliably across environments.

3. **Precedence, lock-screen suspension, and existing-schedule safety**:
   - Evaluate precedence top-to-bottom:
     1. Manual `on` or `--unattended` session flag -> `unattended` (`manual` `effective.until` comes from `manualStretch(override)?.end`, even when a later-ending Schedule Slot overlaps). Yields only to an active Claude `Attended Session` (when screen is not confirmed locked).
     2. Active global `pause` (`override.json`) -> `paused` (pauses both Schedule and `whenAway`; default inside a Slot lasts until the current Schedule stretch ends, or open-ended if 24/7; default outside a Slot writes fixed `until: now + 1h` which persists across Slot boundaries until `until`, `pause off`, or `on`). Override writes/clears serialize under `<state>/unattended/override.lock` so `pause off` only removes an active pause and never overwrites a concurrent `on`.
     3. Schedule Slot (`askWhileHere` false or unset) -> `unattended` (Claude `Attended Session` applies when unlocked).
     4. Schedule Slot (`askWhileHere: true`) -> `asking` when presence is `here` or confirmed-unlocked HID-only `probe-failed` (`locked: false`); `unattended` when `away`, `not-local`, `probe-blocked`, or unconfirmed ownership `probe-failed` (`locked === undefined`) (Claude `Attended Session` applies when unlocked).
     5. Outside Slots (`whenAway: true`) -> `unattended` only when presence is `away` (`locked` or idle `>= 10 minutes`); otherwise `asking`. `turnUnattendedOff` (`sideby unattended off`) evaluates the post-clear effective state under `override.lock` and writes a `1h` pause whenever `whenAway` would immediately take over (even if manual `on` was also active).
     6. Otherwise -> `asking`.
   - **Existing-schedule safety**: `config.unattended.askWhileHere` applies to the Schedule as a whole. On macOS with local presence detection, creating a first Slot on an empty schedule sets `askWhileHere: true` (when `askWhileHere` was unset), while disabling it writes explicit `false` so subsequent schedule edits never silently re-enable it. Existing non-empty schedules omit the key and evaluate it as `false`, offered a one-click opt-in in the Panel so existing overnight schedules never silently pause.
   - **Lock-screen interaction with `Attended Session` & `Answer Wait`**: On the next hook check confirming local screen lock (`locked === true`), an active Claude `Attended Session` is suspended (without deleting its record, so unlocking restores its remaining time until original expiry) and `Turn Retry` (`StopFailure`) activates while locked. An already-displayed `Answer Wait` dialog or `StopWait` ends early after `60s` of continuous confirmed lock while policy still authorizes action (`state.on`) and wait is not `Never` (`answerWait: false`); any tick gap `> WATCH_POLL_MS * 3` (such as system sleep), unlock, unknown probe, or pause resets the 60s lock counter. Idle time alone without screen lock leaves existing `Attended Session` and `Answer Wait` deadlines intact. `wakeAfterWait.moved()` reads raw `readAttended()` without lock suspension so a prompt typed before locking still counts as answered, and `withdrawPendingDecision()` refuses to delete a decision already marked `done`.
   - **`Progress Reminder`, `limitResetRefused`, & `unattended.ended`**: `Progress Reminder` (`src/progress/hook.ts`) shares `sessionUnattended()` so reminders pause automatically when away and resume on return. `Runtime.limitResetRefused()` denies non-reversible Limit Resets whenever legacy `status.on` is true OR `!status.effective.askNormally` (preserving existing Slot protection while extending it to `whenAway`). `unattended.ended` keeps `reason: 'slot' | 'manual'` in v1 (`src/types.ts`) for **policy stretches** rather than widening the public union to `'away'`.

4. **Cross-Host sync (`claude`, `codex`, `agy`)**:
   - `codex` and `agy` read the same Desktop Presence probe inside their synchronous `PreToolUse` and `Stop` hooks (only when automatic rules need it), so active desktop users are not interrupted during Schedule Slots. Coverage notes explicitly state that dialogs already displayed in `codex` or `agy` before walking away continue waiting for the user because neither Host exposes `asyncRewake`.

5. **CLI, JSON Schema, Panel, Menu Bar, and Skill**:
   - **CLI & Schema (`schemaVersion: 1`, additive)**: Preserve `readUnattendedConfig`'s existing shape and legacy `on`/`reason`/`until`/`next` fields in `unattended.json`; add `askWhileHere`, `askWhileHerePrompt?`, `whenAway: { enabled, idleMinutes }`, `presence`, and `effective: { state, askNormally, reason, until? }`. Read `config.json` via `realpath` + `open(O_RDONLY | O_NOFOLLOW | O_NONBLOCK)` + `stat` size guard so dotfiles symlinks work without blocking on special files. Add `sideby unattended ask-while-here on|off [--json]`, `sideby unattended when-away on|off [--json]`, `sideby unattended pause [--for <duration> | --until <time> | off] [--json]` (with `pause off` undo preserving any prior finite `until` deadline or open-ended indefinite pause).
   - **Read-only Menu Bar fast path**: Dispatch `sideby menubar snapshot --cached --unattended-only --json` directly in `src/cli/main.ts` (before `noticeUnattendedEnded()`, `jsonNoticeFor()`, `commands.ts`, and `afterCommand()`) using a bounded open-pending counter (no pruning, no Runtime/plugin loading) and validate it via a union branch in `schemas/menubar-snapshot.json`. `MenubarSnapshot` adds optional `unattended: { state, headline, detail, checkedAt, action?, pendingCount, pendingLabel? }`. In `src/menubar/script.ts`, `menuWillOpen:` runs `--cached --unattended-only --json` asynchronously (dropping stale out-of-order responses by sequence number), ignores timestamp-only changes (`checkedAt`), replaces only the unattended menu items in place without disturbing existing quota rows or menu highlights, and syncs actions via `nudgeMenubar()`.
   - **Three unified visual states (Panel + Menu Bar)**: `asking` (neutral: "照常提问 · 本机有活动" / "Asking normally · recent activity"), `paused` (amber: "已暂停 · 08:00 恢复" / "Paused · back at 08:00"), and `unattended` (moon accent: "无人值守 · 已锁屏" / "无人值守 · 本机闲置"). Panel places `whenAway` directly below the status card and `askWhileHere` inside the Schedule header above Slot rows.

## Considered

- **Changing existing schedules to `askWhileHere: true` automatically**: Rejected (`costly` silent behavior change for unattended overnight servers or users sharing a machine).
- **Widening `UnattendedEndedContext.reason` to `'slot' | 'manual' | 'away'` now**: Rejected (`costly` public contract change without reliable offline interval reconstruction).
- **Using `ioreg -n Root -d 1 -a` or polling Apple CoreGraphics via Swift/osascript**: Rejected in favor of plain-text `/usr/sbin/ioreg -n Root -d 1 -w 0` + `-c IOHIDSystem -d 4 -S` (~13–19 ms parallel, zero permissions, works under `/dev/stdout` sandboxes, pure Node `execFile`).

## Consequences

- Users at the desk during a Schedule Slot see a calm "Asking normally · recent activity" status across Panel, CLI, and Menu Bar, while locking the screen suspends `Attended Session` on the next hook check instead of stalling `Turn Retry` for 30 minutes.
- Remote SSH, logged-out / fast-user-switched, and sandboxed sessions degrade cleanly without misreading local desktop presence.
- Measured on macOS (Apple Silicon, Node v22.23.4, 2026-11-30):
  1. Uncached `probeDesktopPresence({ env: {}, cacheMs: 0, timeoutMs: 200 })` over 20 runs: **min 12.31 ms, median 13.15 ms, p95 14.30 ms, max 14.95 ms** (safely within the 20 ms hook deadline).
  2. End-to-end uncompiled CLI `node src/cli/main.ts menubar snapshot --cached --unattended-only --json` over 10 runs (including Node `.ts` type-stripping startup + `ioreg` probe): **min 142.40 ms, median 157.65 ms, p95/max 285.93 ms**; compiled `node dist/src/cli/main.js menubar snapshot --cached --unattended-only --json` over 10 runs: **min 74.69 ms, median 84.86 ms, p95 94.87 ms, max 94.87 ms** (runs asynchronously in `menuWillOpen:` so menu presentation never blocks).
