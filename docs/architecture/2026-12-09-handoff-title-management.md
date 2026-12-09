# Task title across Auto Handoff and session surfaces (target design)

Target design snapshot, written 2026-12-09, not updated with the code; where it conflicts with the code, the code wins and the mismatch should be reported.

Context: Before ADR-0121, Auto Handoff started the next Account with only a boilerplate first prompt pointing at the Brief file and dropped `-n`/`--name`, so Hosts auto-titled handed-over sessions after the handoff itself. ADR-0121 keeps one canonical `title` per Handoff chain, decides once per handoff using structural rules (zero natural-language stopword lists), passes a short sanitized title at launch without putting Brief body text on argv, preserves three-state `titleFrom` at the family-reader boundary, and shares one `pickDisplayTitle` rule across surfaces.

## Components

| Name | Type | Responsibility | Code path |
|---|---|---|---|
| Handoff title rules | sideby pure module | Strip control chars, clip single-line titles (≤ 80), extract opening Brief H1, block high-precision credential prefixes on argv, resolve next-hop priority (`user > worktree > chain > hop-1 host > brief`), and run the shared `pickDisplayTitle` rule | `src/core/handoff-title.ts` |
| Chain store | sideby state file | Persist optional `title` alongside chain hop metadata at mode 600 | `src/core/handoff-chain.ts` (`ChainFile`), `<state>/handoffs/<chain>/chain.json` |
| Auto Handoff runner | sideby orchestrator | Read outgoing persistent title after exit, resolve and save `chain.title`, pass `titleArgs` or `Task: <title>.` prefix (warning on stderr if blocked), and pass `handoffTitle` to tab watching | `src/core/handoff-run.ts` (`runWithHandoff`, `readOutgoingTitle`) |
| Family handoff adapters | family plugin hooks | Translate a safe task title into native `--name` args (Claude Code, pi) or omit `titleArgs` so `firstPrompt` prepends `Task: <title>.` (Codex, Grok Build, plugins) | `src/types.ts` (`FamilyHandoff.titleArgs`), `src/families/claude/handoff.ts`, `src/families/pi/handoff.ts`, `src/handoff/messages.ts` |
| Family live readers | per-Host readers | Read Claude `custom-title` ahead of `ai-title`, Grok `title_is_manual` / `session_summary`, and emit three-state `titleFrom` (`user` / `host` / `fallback`) onto `LiveSession` | `src/families/claude/live-sessions.ts`, `src/families/grok/live-sessions.ts`, `src/families/codex/live-sessions.ts`, `src/families/pi/live-sessions.ts`, `src/core/live-sessions.ts` |
| Host launch & tab watcher | sideby launcher | Seed initial OSC 0 `[<label> · <handoffTitle>]`, run shared `pickDisplayTitle` in `watchSessionTitle`, and share `accountTitleSetup` between `prepareLaunch` and `resumeLaunch` | `src/core/launch.ts` (`accountTitleSetup`, `spawnHost`), `src/core/live-sessions-title.ts`, `src/runtime.ts` |
| Live session handoff joiner | sideby query layer | Read `chain.json` `title`, apply shared `pickDisplayTitle` to handed-over sessions, and recompute `label` and `reference` via the zero-import formatter | `src/core/session-handoffs.ts` (`readHandoffChains`, `chainTitleFor`, `withHandoffs`), `src/core/live-sessions-format.ts` |
| Session History index | sideby SQLite layer | Plan resolvable handed-over hops via `planHandoffTitles` so `setHostTitles` skips only those, apply `chain.title` (or legacy hop-0 safe title) to non-user and unchanged injected-`--name` rows via CAS-guarded `applyHandoffTitlePlan`, and hide boilerplate prompts from `preview` | `src/core/history-index.ts`, `src/core/history.ts` |
| Orca sessions worker | Orca plugin | Narrow `cleanTitle` to sideby tab labels only and prefer sideby's resolved `title` whenever `handedOverFrom` is present | `mods/orca/src/worker.mjs` (`cleanTitle`, `toPanelSession`) |

## Relationships

| From | To | Action | Protocol or data |
|---|---|---|---|
| Auto Handoff runner | Family live readers | Reads persistent outgoing session title after Host exit | in-process read-only file read |
| Auto Handoff runner | Handoff title rules | Resolves next canonical title structurally (`isFirstHop`) and runs `safeArgTitle` | in-process |
| Auto Handoff runner | Chain store | Writes canonical `title` before launching the next hop | atomic JSON write (mode 600) |
| Auto Handoff runner | Family handoff adapters | Requests `--name` via `titleArgs` or passes `taskTitle` into `firstPrompt` | in-process (`argv`, never Brief body) |
| Auto Handoff runner | Host launch & tab watcher | Passes `handoffTitle` into `spawnHost` for initial OSC 0 and `watchSessionTitle` | in-process + TTY OSC 0 |
| Host launch & tab watcher | Handoff title rules | Calls shared `pickDisplayTitle` with reader `titleFrom` | in-process |
| Live session handoff joiner | Chain store | Reads `chain.json` `title` and `run-*.json` hops | read-only JSON file read |
| Live session handoff joiner | Handoff title rules | Calls shared `pickDisplayTitle` to replace non-user titles on handed-over hops | in-process |
| Session History index | Live session handoff joiner | Loads chains before `setHostTitles` and updates handed-over rows in SQLite | in-process + SQLite update |
| Orca sessions worker | Live session handoff joiner | Prefers healed `title` from `sideby sessions --json` whenever `handedOverFrom` is set | subprocess JSON stdout |
