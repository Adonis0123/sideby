# ADR-0112: `sideby sessions restart` restarts an idle session in its Orca terminal

Date: 2026-12-05 · Status: accepted

Narrows ADR-0039 item 4 ("sideby does not type into another terminal") and ADR-0103 for one case. Builds on ADR-0101 (the Orca terminal of a Session) and ADR-0111 (typing one line into an Orca terminal).

## Context

A user often has several Host sessions open in Orca tabs and wants them to pick up something that is read only when a session starts: a new plugin, hook or setting, a new sideby version, or a fixed plugin folder (a hook pointing at a folder that is gone keeps failing until the session starts again). By hand that is, per tab: find the session id, type `/exit`, wait for the Host to end, then type the same `sideby run <account> -- --resume <id>` line. With four tabs that is twelve steps, and the obvious shortcuts go wrong: typing `/exit` into a session that is still working ends its turn, and typing into one whose input box holds a half-written prompt sends that prompt or loses it.

ADR-0039 item 4 kept sideby from typing into another terminal because it interrupts. Restarting is the one case where the user asks for exactly that interruption, and where it can be limited to a moment when nothing is lost.

## Decision

1. **One command.** `sideby sessions restart <session-id|account|family>... | --all [--yes] [--dry-run] [--json]`. Without `--yes` it shows the plan and exits 10 (`EXIT_PREVIEW`); `--dry-run` shows the plan and exits 0. Neither touches a process or a terminal.
2. **Only Claude Code sessions in an Orca terminal, started from a shell by `sideby run`, `resume` or `next`.** A session is restarted only when every check holds; otherwise it is skipped with a reason code and, where a person can do it, the line to run by hand:
   - Family `claude` (`not-supported`). Codex, Grok Build, pi and Antigravity CLI end with other keys or words and are not covered yet.
   - Tied to a process (`guessed`), whose `ORCA_TERMINAL_HANDLE` Orca still lists (`not-in-orca`) and no other listed session shares (`shared-terminal`, a Host started inside another agent's terminal inherits its handle).
   - Not the session running the command: the handle differs from the caller's own, and the caller does not descend from the session's process (`this-session`).
   - The Host's own status is not `busy` (`busy`) or waiting for the user (`waits-for-you`), and no Message waits for the user in it (`message-waiting`). sideby's own Pending Decisions do not stop a restart: the Host itself is at its prompt, and the decision stays in `sideby unattended pending`. `sideby sessions --json` gains `hostStatus` where a sideby record changed the status, so this is visible.
   - Its parent process is sideby's `run`, `resume` or `next`, and the parent's parent is a shell, so the terminal returns to a prompt when the Host ends (`not-from-shell`).
   - The parent's arguments rebuild into one unambiguous line (`args-unclear`; below), and the Account is not disabled, which would stop `sideby run` (`disabled`).
   - Orca renders its screen (`source: screen`; `screen-unreadable` otherwise), Orca's own composer draft is empty (whitespace counts as typed), the screen shows Claude Code's input box (a `❯` line between two rules) with nothing typed in it (`input-not-empty`; Claude Code's grey `Try "…"` hint has no color in the read, so it counts as typed), nothing on it says the Host is working (`esc to interrupt`) and its footer shows no background work (`background-work`, which a restart would end).
3. **The line.** The account is the word the user typed when it still names the session's Account, else the Account ref. Of the parent's arguments only those `run` and `resume` pass on are kept (`next`'s own options are dropped): `--unattended` and the Host arguments (a parent started with `--ignore-network` is `args-unclear`: a flattened prompt can hold that word, and it turns Network Guard off, so sideby never adds it back itself), without any resume (`--resume`/`-r <id>`, `--continue`/`-c`, `--session-id <id>`, `--fork-session`); then `--resume <session id>` is added. macOS gives only the process's flattened command line, so a word with a space cannot be told apart: every kept word must start with `-` (without `=`, except for the options below) or be the value of a Claude option whose value is one word without a path (`--model`, `--permission-mode`, `--effort`, `--agent`), and contain only characters a shell reads as they are. A path option (`--add-dir`, `--settings`, …) could hide a split word that reads as another option, `--` ends the options, and a bare word may be a first prompt (which would be sent again): all are `args-unclear`. Its `detail` names the argument by position, never its value. The line is this Node and this sideby's CLI entry by absolute path, as in ADR-0111, so the shell's PATH does not matter. sideby adds no permission flag: what it adds at Launch it adds again from the user's config.
4. **The restart**, for each session at once, under a lock per Orca terminal in sideby's state folder (`<state>/restart/`, shared by the CLI and the Panel; a held lock is `in-progress`), after the session, its status, its Messages, its terminal and its screen are checked again under that lock:
   1. `orca terminal send --terminal <handle> --text /exit --enter --json`.
   2. Wait up to 20 seconds for the Host process and its sideby parent to end, and for Orca to list the terminal still. Otherwise stop there (`did-not-exit`): no second line is typed and nothing is killed.
   3. The shell that started the session must still run with no child process, so the line reaches its prompt and nothing else (`shell-busy`: nothing typed, the line is shown to run by hand).
   4. `orca terminal send --terminal <handle> --text <line> --enter --json` (`resume-not-sent` when Orca refuses: the line is shown to run by hand; when Orca does not answer, the keys may have gone in, so sideby goes on to step 5 instead of asking the user to type them again).
   5. Wait up to 45 seconds for a Live Session with the same session id and Account on another process in the same terminal. `restarted` with the new pid, else `unconfirmed` (the line was typed; the user looks at the tab).
5. **The Panel** offers "Restart session" in a session's menu where the session is a Claude Code session in an Orca tab and the Panel is not read-only. The page sends only the session id and its Account, matched exactly (never a prefix): the server plans, the dialog shows the plan, and a confirmed second call plans again and restarts. The line is returned only with `shell-busy` and `resume-not-sent`, for the user to run. The handle never reaches the page (ADR-0101).

## Consequences

- `sideby sessions --json` adds `hostStatus` (additive; the schema version stays 1).
- A restart ends background work the Host was running and any open slash-command menu; the checks skip sessions that show either.
- A prompt the Host would show the next time it starts (a trust question for a new folder, a changed setting) shows in the restarted tab and waits for the user there.
- Codex, Grok Build, pi, Antigravity CLI and sessions outside Orca are reported as `not-supported` or `not-in-orca`, each with the line to run by hand after ending the session.
- Components and relationships: `docs/architecture/2026-12-05-session-restart.md`.
- `orca terminal read --screen --json` and `orca terminal send` were checked on Orca 1.4.290 with Claude Code on 2026-12-05. Tests replace Orca and the process list with fakes.
