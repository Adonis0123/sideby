# ADR-0116: Search past sessions in the Orca plugin

Date: 2026-12-06 · Status: accepted

Builds on ADR-0042 (History Index), ADR-0098 (`sideby history open`), ADR-0113 (Open from the Orca plugin).

## Context

Users of Orca look for a past session by what they asked, not by Account or Host. Orca's own session history reads one Claude config folder, titles rows with the first prompt and lists 20 at a time (spec §3.33 lists these gaps). The **sideby Sessions** sidebar only filtered running sessions, so a session that had ended was out of reach from Orca.

Everything needed already exists: `sideby history <words> --json` searches every Account of every Host (Claude Code, Codex, Grok Build, pi, Antigravity CLI) through the History Index, ranks by title, prompts and replies, and says whether each session is live; `sideby history open <id> --terminal orca` resumes a session in a new Orca terminal of the active workspace, in the session's own folder and Account. Measured with sideby 0.64.0 on 2026-12-06: a search over about 1,000 matching sessions answers in about 2 s, and live sessions carry the same `sessionId` in `sideby sessions --json` and `sideby history --json`.

## Decision

1. The sidebar's search box also searches past sessions. After 300 ms without typing, the worker runs `sideby history --limit 20 --json -- <words>` (`--` keeps words such as `show` literal); a new query cancels the previous one and the panel drops stale answers. Results appear in a **Past sessions** section below the running list, with `total` and, while the index builds, its progress. Rows already shown in the running list are not repeated.
2. Each row has one main button:
   - running in Orca: **Open** or **Workspace**, the same path as ADR-0113;
   - running outside Orca: no button, "running outside Orca", copy only, because resuming would start a second copy of a live session;
   - not running: **Resume**, which runs `sideby history open <id> --account <account> --terminal orca --json`; on failure the panel shows why and the `continueCommand` to copy.
3. The panel receives only display fields (`sessionId`, `title`, `accountLabel`, `family`, `projectName`, `cwd`, `updatedAt`, `snippet`, `live`, `action`). The snippet, a short excerpt of a prompt or reply, is shown but never persisted by the plugin; transcript paths and resume commands stay in the worker, except the `continueCommand` returned with a failed resume.
4. No new index, plugin capability, `sideby` command or `--json` field.

## Consequences

- `sideby history --json` answers only once a cold History Index is built, so the worker waits up to 120 s and the panel says "Building the search index…" after 4 s, without a percentage; a percentage appears only when an answer reports `index.state` other than `ready`.
- Rows are keyed by Account and session id: the same id can exist in two Accounts, and Open, Resume, copy and the running-list check each use the row's own Account.

- A resumed session's tab opens in the workspace the user is looking at, not necessarily the one of its folder (Orca 1.4.291, 2026-12-06: `orca terminal create --worktree active`). The terminal still runs in the session's folder; opening it in the matching worktree is left open.

- The plugin forwards conversation text (snippets) to its panel for the first time; `mods/orca/README.md` says so under "Privacy and access". A user who turned the History Index off (`history.index: false`) gets title and folder matches only, as in `sideby history`.
- The CLI (`sideby history`, `history open`) and the sideby Panel's History page already cover the same task, so the three-places rule holds without new entries; the skill's sessions reference mentions the sidebar.
- The plugin is version 0.4.0. Orca installs a copy of the plugin folder, so a running Orca keeps the old version until the plugin is installed again from the new package.
