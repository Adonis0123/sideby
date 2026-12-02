# ADR-0104: Unattended Mode for Grok Build through one hook file

Date: 2026-12-03 · Status: accepted

Amends ADR-0058 (Unattended Mode denies questions by schedule) and ADR-0089 (Unattended Mode for Antigravity CLI).

## Context

`sideby unattended --json` listed Grok Build as `not-covered`. ADR-0058 noted that Grok's `ask_user_question` can be denied by a hook, but that sideby can add a Grok hook only by writing a file under `~/.grok/hooks/`. ADR-0010 already does exactly that for Auto Handoff (`handoff setup grok --yes` adds `sideby-handoff.json`), so the pattern and its safety rules exist.

What a Grok hook gets and answers (Grok Build 1.0.98, 2026-12-03): the hook file uses the Claude-style layout (`{"hooks":{"PreToolUse":[{"matcher":…,"hooks":[{"type":"command","command":…}]}],"Stop":[…]}}`, as sideby's own handoff file does). The payload uses camelCase names (`toolName`, `toolInput`, `sessionId`, `workspaceRoot`, `lastAssistantMessage`, `stopHookActive`); sideby's Grok handoff hook already reads `lastAssistantMessage`. A `PreToolUse` hook refuses a tool with `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":…}}` on stdout, and a `Stop` hook keeps a turn going with `{"decision":"block","reason":…}`, the Claude Code contract, as a public hook script written for Claude Code, Codex and Grok Build states. `UNVERIFIED`: not tried in a live Grok session while writing this; the matcher name `ask_user_question` comes from ADR-0058.

## Decision

1. `sideby unattended setup grok [--yes]` adds one whole file, `~/.grok/hooks/sideby-unattended.json`: `PreToolUse` matching `ask_user_question` and `Stop` without a matcher, both running `sideby unattended-hook grok <event>` by name. It follows `handoff setup grok`: preview and exit 10 without `--yes`; refused when the file exists and is not exactly sideby's, or `sideby` is not on `PATH` or comes from the npx cache; written through the atomic writer, mode 644. `teardown grok` removes it only while it still matches byte for byte, and a `hooks` folder it emptied. A separate file, not a second set of hooks in `sideby-handoff.json`, so each feature can be removed alone.
2. The file goes into the Main Account. `hooks` is a Grok Shared Item in `copy` mode, so `sideby doctor grok --fix` copies it to the other Grok accounts like any hook file; teardown leaves those copies and says so, as `handoff teardown grok` does.
3. `unattended-hook grok PreToolUse` refuses `ask_user_question` while Unattended Mode is on, with the decision above and the same reason text as Claude's, and keeps the question as a Pending Decision (family `grok`, `sessionId`, `cwd` from `workspaceRoot`). `unattended-hook grok Stop` keeps a turn that ends on a question going once (`stopHookActive` not `true`), like Claude's `Stop`. While off, both answer nothing.
4. `coverage.grok` is `covered` once the file is in place, else `not-covered`; `sideby unattended --json` gains an optional `grokSetup` (`status`, `file`, `message`), keeping `schemaVersion: 1`. The Panel's "Where it works" list gives Grok the same set-up and remove row as Antigravity CLI, with a preview, a confirmation and an undo.

Options considered:

- Adding the Unattended hooks to `sideby-handoff.json`. Rejected: removing one feature would rewrite the other's file, and the byte-for-byte teardown rule would no longer hold for either.
- A `PreToolUse` hook without a matcher. Rejected: a Node start on every Grok tool call, for a tool the model calls rarely.

## Consequences

- Grok Build sessions, including ones started without sideby, stop waiting on questions while Unattended Mode is on. Its permission prompts, Answer Wait, Attended Sessions and Turn Retry are not covered.
- AGENTS.md § Host directories and `docs/agents/host-directories.md` list the file as an allowed write.
