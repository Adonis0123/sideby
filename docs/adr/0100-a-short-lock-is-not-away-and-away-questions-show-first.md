# ADR-0100: A Short Lock Is Not Away, and Questions Asked While Away Show First

Date: 2026-12-01 · Status: accepted, amended by ADR-0134 (the refusal note is English)

Amends ADR-0094 (Desktop Presence) and ADR-0077 (Answer Wait).

## Context

ADR-0094 lets `whenAway` turn Unattended Mode on outside a Slot when Desktop Presence reads `away`: a locked screen, or 10 minutes without keyboard or mouse input. Each hook call samples Desktop Presence once and acts on that one reading:

- A Claude `PreToolUse` for the ask tool is refused at once, so the question never shows.
- An Attended Session (ADR-0075) is suspended by any reading with `locked: true`, even one taken seconds after the lock.
- The refusal note says "with no end set" (zh: "没有结束时间"), because `whenAway` sets no `until`. The user reads that the mode is on indefinitely, when it ends as soon as they are back.

Seen on macOS with Claude Code 2.1.332 on 2026-12-01, outside any Slot with `whenAway` on. A user typed into a session; 7 minutes later the display turned off, and 2 minutes 20 seconds after that it turned on again (`pmset -g log`, with keyboard activity logged at both moments, so most likely a lock by hand and an unlock: inferred, not observed). The session asked an `AskUserQuestion` 11 seconds after the display turned off. It was refused at once, though the session was an Attended Session with 23 minutes left; by the code path, only a reading with `locked: true` refuses there (inferred from the code, the reading itself was not logged). When the user came back, the question was gone, and the note the model read said the mode was on "with no end set".

Two things are already in place. Answer Wait (ADR-0077) shows a question or a permission prompt in Claude's main session and decides only after `answerWait` minutes with nobody answering. Claude Code runs `PermissionRequest` for `AskUserQuestion` while the dialog is on screen; this was seen as refusals after 10 minutes with Claude Code 2.1.328 and 2.1.330. ADR-0094 already ends such a wait after 60 seconds of continuous lock. The single-sample refusals skipped both.

Prior art does not agree on one number. ActivityWatch's AFK watcher flags 3 minutes of inactivity as away (https://github.com/ActivityWatch/aw-watcher-afk: "By default, a period of at least 3 minutes inactivity is flagged as AFK."). Microsoft Teams shows Away when "the computer is locked", with no grace (https://learn.microsoft.com/en-us/microsoftteams/presence-admins). PagerDuty notifies first and escalates after a timeout, 30 minutes by default (https://docs.pagerduty.com/incident-management/schedules/escalation-policies).

## Decision

1. **A short lock is not away.** Desktop Presence counts a confirmed lock as `away / locked` only when HID idle time is at least `LOCK_GRACE_MINUTES` (5). Locking by hand takes a key press or a pointer move, so idle time stands in for how long the lock has lasted (seen on macOS 27.2 on 2026-12-01: through a 78-minute lock with no input, HID idle time, sampled every 10 seconds, rose from 1 to 4719 seconds and never restarted). A shorter lock reads `state: here`, `reason: locked-briefly`, `locked: true`: `locked` stays the console's state, and `countedLock()` (`locked` with reason `locked`) is what suspends Attended Sessions, starts the 60-second lock rule and sets `attended`'s `locked`. A lock read while the idle probe fails stays `away / locked`, as before. A lock that follows display sleep after inactivity is already past the grace, because the display sleeps only after idle time.
2. **Away by Desktop Presence alone shows the question first.** When Unattended Mode is on only because of `whenAway` (`away-locked`, `away-idle`) and `answerWait` is not never, Claude's main session does not refuse at once:
   - `PreToolUse` for the ask tool lets the question show, and its `PermissionRequest` runs Answer Wait.
   - `PermissionRequest` for a permission prompt runs Answer Wait, as it does in an Attended Session.
   - `Stop` on a question written as text lets the turn end, and `StopWait` wakes the session if nobody replies within the wait.

   It holds only when the session record Answer Wait watches (`<config dir>/sessions/<pid>.json` for this session) can be read; otherwise nothing would ever decide, so the call is refused at once as before. The ADR-0094 lock rule still ends any such wait after 60 seconds of a lock that counts. A subagent's request (Claude Code shows it only after the hooks return), a script (`CLAUDE_CODE_ENTRYPOINT` `sdk-*`, as `claude -p` and the Agent SDK set it: no dialog is shown), Elicitation, Codex and `agy` keep the immediate refusal; they get rule 1 only. That `PermissionRequest` still runs for `AskUserQuestion` on Claude Code 2.1.332 is assumed from 2.1.328 and 2.1.330, not yet seen. Inside a Slot, the Schedule is the user's explicit consent, so `slot-locked` and `slot-idle` keep the immediate refusal.
3. **The refusal note says why.** For `whenAway` the note reads "while the screen is locked, until the user is back" or "while nobody has used this computer for 10 minutes or more, until the user is back" (zh: "用户锁屏离开了，回来就恢复", "电脑 10 分钟以上没人用，用户回来就恢复"). "With no end set" remains only for a mode that really has no end.

## Consequences

- A person who steps away for less than 5 minutes finds their question waiting. One who is gone longer finds the session carried on after at most `answerWait` minutes, or 1 minute after a counted lock, with the question kept as a Pending Decision.
- With `whenAway` on, a question in the main session can now hold the turn for up to `answerWait` minutes while the user is idle with the screen unlocked. Before, it was refused at once.
- `presence.reason` in `sideby unattended --json` gains the value `locked-briefly`. `presence.locked` keeps its meaning (the screen is locked), and `schemaVersion` is unchanged.
- If HID idle time does restart during a lock (synthetic input from a remote-control or computer-use tool, say), a long lock reads as brief and the person counts as here: questions show and wait for `answerWait` instead of being refused. That is the safe side, but it is the first thing to check if a locked night session keeps waiting.
- Rejected: tracking a lock start time in a state file. HID idle time gives the same answer with no new file, as seen above.
- Rejected: 2 or 3 minutes of grace. In the case above the lock lasted 2 minutes 20 seconds; 5 minutes also matches a common "require password after 5 minutes" setting.
