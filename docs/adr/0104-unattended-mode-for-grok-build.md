# ADR-0104: Unattended Mode for Grok Build through one hook file

Date: 2026-12-03 · Status: accepted

Amends ADR-0058 (Unattended Mode denies questions by schedule) and ADR-0089 (Unattended Mode for Antigravity CLI).

## Context

`sideby unattended --json` listed Grok Build as `not-covered`. ADR-0058 noted that Grok's `ask_user_question` can be denied by a hook, but that sideby can add a Grok hook only by writing a file under `~/.grok/hooks/`. ADR-0010 already does exactly that for Auto Handoff (`handoff setup grok --yes` adds `sideby-handoff.json`), so the pattern and its safety rules exist.

What a Grok hook gets and answers (Grok Build 1.0.98, 2026-12-03): the hook file uses the Claude-style layout (`{"hooks":{"PreToolUse":[{"matcher":…,"hooks":[{"type":"command","command":…}]}],"Stop":[…]}}`, as sideby's own handoff file does). The hook documentation bundled in the Grok Build 1.0.98 program says: every event carries `hookEventName`, `sessionId`, `cwd` and `workspaceRoot`; the input uses camelCase keys with Grok's own tool names (`"toolName": "run_terminal_command"`) and also sends Claude's snake_case spelling of the top-level keys (`session_id`, `tool_name`, `tool_input`, …); a `matcher` maps Claude-style tool names to Grok's own; the question card is the tool `ask_user_question`; a `PreToolUse` decision is top-level `decision` or `hookSpecificOutput.permissionDecision` (`deny` blocks the call and its reason is shown to the model); a `Stop` hook keeps the agent working with `block`, and its input has `stopHookActive` and `lastAssistantMessage`. `UNVERIFIED`: not tried in a live Grok session while writing this.

## Decision

1. `sideby unattended setup grok [--yes]` adds one whole file, `~/.grok/hooks/sideby-unattended.json`: `PreToolUse` matching `ask_user_question` and `Stop` without a matcher, both running `sideby unattended-hook grok <event>` by name. It follows `handoff setup grok`: preview and exit 10 without `--yes`; refused when the file exists and is not exactly sideby's or cannot be read, or `sideby` is not on `PATH` or comes from the npx cache; written through the atomic writer, mode 644. `teardown grok` removes it only while it still matches byte for byte, and a `hooks` folder it emptied. A separate file, not a second set of hooks in `sideby-handoff.json`, so each feature can be removed alone.
2. The file goes into the Main Account. `hooks` is a Grok Shared Item in `copy` mode, so `sideby doctor grok --fix` copies it to the other Grok accounts like any hook file; teardown leaves those copies and says so, as `handoff teardown grok` does.
3. `unattended-hook grok PreToolUse` reads `toolName` before `tool_name` (the snake_case alias may carry the Claude-style name `AskUserQuestion`, which counts as the same tool for the `grok` family whichever key carries it) and refuses `ask_user_question` while Unattended Mode is on, with the decision above and the same reason text as Claude's, and keeps the question as a Pending Decision (family `grok`, `sessionId`, and `cwd`, or `workspaceRoot` when `cwd` is missing). `unattended-hook grok Stop` keeps a turn that ends on a question going once, only while `stopHookActive` (or its alias `stop_hook_active`) is `false`, like Claude's `Stop`: an input without the flag ends the turn, so a Grok that never sends it cannot be kept going in a loop. While off, both answer nothing.
4. `coverage.grok` is `covered` once the file is in place and `sideby` is on `PATH` (checked also when the file is already there, as for Antigravity CLI, so the status stays truthful; teardown still works), else `not-covered`, and `grokSetup.status` is `blocked` when the file cannot be read; `sideby unattended --json` gains an optional `grokSetup` (`status`, `file`, `message`), keeping `schemaVersion: 1`. The Panel's "Where it works" list gives Grok the same set-up and remove row as Antigravity CLI, with a preview, a confirmation and an undo.

Options considered:

- Adding the Unattended hooks to `sideby-handoff.json`. Rejected: removing one feature would rewrite the other's file, and the byte-for-byte teardown rule would no longer hold for either.
- A `PreToolUse` hook without a matcher. Rejected: a Node start on every Grok tool call, for a tool the model calls rarely.

## Consequences

- Grok Build sessions, including ones started without sideby, stop waiting on questions while Unattended Mode is on. Its permission prompts, Answer Wait, Attended Sessions and Turn Retry are not covered.
- AGENTS.md § Host directories and `docs/agents/host-directories.md` list the file as an allowed write.
