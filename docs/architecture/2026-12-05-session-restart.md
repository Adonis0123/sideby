# Session restart (ADR-0112)

目标设计快照，写于 2026-12-05，不随代码更新；与代码冲突时以代码为准，并报告不一致。

## Components

| Name | Type | Responsibility | Code |
|---|---|---|---|
| `sideby sessions restart` | CLI command | Parses targets and flags, prints the plan or the result, sets exit 10/0/1 | `src/cli/commands.ts` (`sessionsRestart`) |
| `/api/sessions/restart` | Panel endpoint | Plans (no `apply`) or restarts (`apply: true`) one session by id; never returns the Orca handle | `src/panel/handler.ts` |
| Restart dialog | Panel page | "Restart session" in a Claude session's ⋯ menu; fetches the plan, then confirms | `src/panel/page-script.ts` (`openRestart`) |
| `restartSessions` | Core module | Picks targets, checks each session, plans the resume line, types `/exit` and the line, confirms | `src/core/session-restart.ts` |
| `screenState` | Pure function | Reads Orca's rendered screen: empty input box, typed, busy, background work, unreadable | `src/core/session-restart.ts` |
| `parseSidebyLine` / `restartWords` | Pure functions | Rebuild `run <account> [switches] -- <host args> --resume <id>` from the parent's flattened `ps` line | `src/core/session-restart.ts` |
| `restartChecks` / `terminalLocks` | Core functions | Message, disabled-account checks and one lock per Orca terminal (`<state>/restart/`), shared by the CLI and the Panel | `src/core/session-restart.ts` |
| `withStatus` | Core function | Keeps the Host's own status as `hostStatus` where sideby's records changed `status` | `src/core/session-status.ts` |
| Orca CLI | External program | `terminal list`, `terminal read --screen`, `terminal send` | via `src/panel/orca.ts` (`systemOrca`) |
| Claude Code session | Host process | Ends on `/exit`; resumes with `--resume <id>` | — |

## Relationships

| From | To | Action | Protocol / data |
|---|---|---|---|
| CLI command / Panel endpoint | `restartSessions` | asks for a plan or a restart | targets, `apply` |
| `restartSessions` | Live Sessions listing | reads sessions with `hostStatus`, pid, account | `listLiveSessions` |
| `restartSessions` | `ps` | reads the Host, its sideby parent and the shell above | process list |
| `restartSessions` | Orca CLI | lists live terminals, reads one terminal's screen | `orca terminal list/read --screen --json` |
| `restartSessions` | Orca CLI | types `/exit`, then the resume line, with Enter | `orca terminal send --text … --enter --json` |
| Orca terminal | Claude Code session | delivers the keystrokes | pty |
| `restartSessions` | Live Sessions listing | waits for the same session id on a new pid | polling, ≤45 s |
| `restartSessions` | `<state>/restart/` | holds one lock per terminal while acting | lock file |
| Panel page | Panel endpoint | sends only the session id and its Account, matched exactly | JSON POST with the Panel token |
