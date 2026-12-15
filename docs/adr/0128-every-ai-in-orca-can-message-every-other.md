# ADR-0128: Every AI in an Orca terminal can message every other

Date: 2026-12-15 · Status: accepted

Amends ADR-0088 (Antigravity Orca delivery), ADR-0103 (Orca terminal delivery) and ADR-0127 (shared Codex daemon).

## Context

A Message between two sessions should reach its target whichever AI sends it and whichever receives it. After ADR-0127 two pairs still needed a paste when both sessions ran in Orca terminals:

- To an Antigravity CLI (`agy`) in a plain Orca terminal: only an Orca Chat (`agy acp`) had a channel.
- From a Codex whose threads a shared app-server daemon holds: ADR-0127 refused to name a sender under the daemon, because the daemon carries the environment of the TUI that started it.

Tried with Codex 0.177.4, Grok Build 2.0.21, Antigravity CLI 1.5.31, Claude Code 2.1.347 and Orca CLI 1.4.305 on 2026-12-15:

- Every command a Codex thread runs gets `CODEX_THREAD_ID=<that thread's id>`, also in daemon mode.
- Orca has status hooks for `antigravity`, so a handoff sent to the handle of a terminal running `agy` waits until it is at its prompt, as for Grok Build.
- `orca orchestration send` without any sender answers `no_active_sender_terminal` and sends nothing.

## Decision

1. An interactive `agy` session (not `agy acp`) that is not an Orca Chat and whose process names an Orca terminal gets the Message through that terminal's Orca mailbox, with every check of ADR-0103. A Chat of Orca's shared `agy acp` process stays a paste (ADR-0117).
2. A `sideby send` whose nearest Host ancestor is a shared Codex daemon (reached before any listed session's process) is sent by the one listed, non-guessed Codex session `CODEX_THREAD_ID` names, or by no session. Elsewhere the variable is ignored: a plain shell could set it, and a Claude Code started inside Codex inherits it, so the parent walk decides there. Its Orca sender is the terminal its own TUI process names (`ORCA_TERMINAL_HANDLE` of the listed pid), only while Orca still lists it; never the caller's inherited variable. When the variable names no listed session, ADR-0127's rule stands and the Message needs a paste for Orca.
3. A Message sent from the Panel, or from a process outside any Orca terminal or Chat, to a target that only Orca can reach stays a paste: Orca refuses a send without a sender.

Live matrix, both sessions in Orca terminals, `sideby send` run by each AI itself: Claude Code, Codex (daemon mode), Grok Build and Antigravity CLI each sent to the other three; all 12 Messages were `delivered` or `read`, each naming its real sender, and each receiving AI read it at its next prompt. A delivery held while the target was busy reached it once it was idle.

Options considered:

- Typing into the target's terminal. Rejected by ADR-0039 item 4.
- Sending from the Panel with a borrowed `--from`. Rejected: Orca's help warns that another pane's handle acts on that pane's mailbox, so replies would go to the wrong session.

## Consequences

- Inside Orca, any of Claude Code, Codex, Grok Build and Antigravity CLI can tell any other something with one command, and the other can answer with the `Reply:` line.
- pi keeps its ADR-0103 path, but its sessions are still listed as guessed, so they get a paste.
- Two narrow cases stay open: a thread a TUI creates with `/new` within the second another TUI starts may be credited to that TUI, and two TUIs holding the same rollout list only one of them.
- An Antigravity CLI asks its user to approve a `sideby send` that targets a session it did not start; that prompt is the Host's own.
