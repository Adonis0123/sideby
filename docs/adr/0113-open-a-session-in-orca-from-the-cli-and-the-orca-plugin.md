# ADR-0113: Open a session in Orca from the CLI and the Orca plugin

Date: 2026-12-05 · Status: accepted

Builds on ADR-0039 (the Panel's "Go to its Orca tab"), ADR-0088 (the Orca plugin), ADR-0101 (`orcaTerminal` in `sessions --json`).

## Context

The Panel's Sessions page can bring a session's Orca tab to the front, but only there: there was no `sideby` command for it, so an AI asked "switch me to cc002's session" could not do it, and the Orca plugin's **sideby Sessions** sidebar could only copy a session, not go to it. Its rows also spent most of their width on a Copy button, an ID button and the short id.

Measured with Orca 1.4.290 on macOS on 2026-12-05: Claude Code sessions started in Orca terminals carry `ORCA_TERMINAL_HANDLE`, and `orca terminal switch --terminal <handle> --json` answers `navigated: true`. A Codex session sideby cannot tie to a process, an Antigravity CLI session started outside an Orca terminal, and an Orca Chat (no terminal) have no handle. `orca worktree activate --worktree path:<path> --json` shows a workspace, and takes only a worktree's exact path (`selector_not_found` for a folder inside it). Orca has no command that focuses a Chat tab.

## Decision

1. **`sideby sessions open <account|session-id> [--json]`** picks the session the way `sessions copy` does, then:
   - with a live Orca terminal handle (the same reading as ADR-0101), runs `orca terminal switch` (`focused: "tab"`);
   - else, when its folder is inside a local Orca worktree (`orca worktree list --json`, deepest match), runs `orca worktree activate --worktree path:<worktree>` (`focused: "workspace"`, plus `workspace`, home as `~`);
   - else exits 1 with code `not-in-orca`, saying to switch to the app it runs in or copy it.
   The handle is never printed. The verb matches the plugin's **Open** button; `open-run` stays the run report.
2. **The Orca plugin** gives each row an **Open** button (exact tab) or a **Workspace** button (only the workspace can be shown), none for the current session or one outside Orca (marked "not in Orca"). The worker keeps the handle or path in its own map, as it keeps copy texts, and runs the same Orca commands itself with the handle it already read, so a click does not wait for `sideby sessions` to list again. The panel gets only `openKind: "tab" | "workspace"` and sends back the session id. A closed tab or gone worktree refreshes the list and says so.
3. **Rows** become three short lines: the title; account, last folder (`repo / leaf` for a `.worktrees` folder) and notes such as "guessed"; then status and badges on the left with Open or Workspace and a Copy icon button on the right. Orca's `Row` does not shrink a truncated `Text`, so every long text has a line of its own and the status line holds only short words; checked at 320 and 390 px wide on 2026-12-05. A tab title sideby wrote as `[<account> · <title> · <id>]` shows only its title. A request that fails while the worker restarts is retried quietly (three times, 1.5 s apart), and a starting worker pushes its first list to open panels. The ID button, the short id and the footer hint go: the copied text holds the id, and search still matches ids and full paths. Rows keep their creation-time order so they do not move while statuses change; the **Needs you** tab now comes before **All**.
4. No new plugin capability: the worker already runs the Orca CLI, and the host's `terminal.focus` would need `workspace:write` and a new approval.

## Consequences

- `schemas/sessions-open.json`, `llms.txt`, the skill (`SKILL.md` routing, `references/sessions.md`) and `mods/orca/README.md` describe it; the plugin is version 0.3.0.
- The Panel's own button still offers only the tab (ADR-0039); bringing the workspace fallback there is open.
- An AI should run `sessions open` only when the user asked to switch, as Orca's own help asks for `terminal switch`.
