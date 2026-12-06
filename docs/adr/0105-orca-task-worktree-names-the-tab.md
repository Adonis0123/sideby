# ADR-0105: An Orca task worktree names the tab title

Date: 2026-12-03 · Status: accepted

Amends ADR-0039 (Session Label and tab title, spec §3.32).

## Context

With config `accountTitle`, sideby sets a Host's terminal title to `[<account>]` and grows it into the Session Label `[<account> · <Host's own title> · <short id>]`. sideby never invents the title.

An orchestrator that starts a worker in Orca creates a worktree for the task (`orca worktree create --name <task> ...`) and types `sideby run <account> --` into its first terminal (observed with Orca CLI 1.4.287 on 2026-12-02; the answers below were checked with the same version on 2026-12-03). The tab then shows the account and the Host's automatic title; the task's name is lost, and an `orca terminal rename` is overwritten by sideby's next title.

Orca 1.4.287 answers `orca worktree show --worktree current --json` for the worktree that contains the directory the CLI runs in, with `isMainWorktree`, `displayName` and `cliProvenance` (`{ "kind": "created-by-cli", ... }` for a worktree its CLI created, `null` for the main worktree and ones a person made in the app).

## Decision

1. When the Host process sideby started carries `ORCA_TERMINAL_HANDLE`, the tab title watch asks Orca once as it starts, with `orca worktree show --worktree current --json` run without a shell in the directory sideby starts the Host in (a Host flag that changes directory, such as Codex's `-C`, is not followed). It waits at most 2 seconds (less than the first look at the session), then stops the `orca` process (SIGKILL 1 second later if it is still there); it never retries and never polls.
2. When Orca answers `ok: true` with `cliProvenance.kind = "created-by-cli"`, `isMainWorktree: false` and a non-empty `displayName`, that name takes the place of the Host's own title in the tab: `[<account> · <worktree display name> · <short id>]`. The name comes from the orchestrator, so sideby still invents none.
3. A name the user gave the session wins. Today only Claude Code says so (`name` with a `nameSource` other than `derived`: `/rename`, `-n`); a Family reader marks it `titleFromUser`. Codex's `thread_name`, Grok's `generated_title` and the titles of agy and pi count as the Host's automatic title.
4. Anything else (no handle, Orca missing, silent, failing or answering another shape, the main worktree, a worktree not created by the CLI) leaves the title as before.
5. Only the tab title changes. `sideby sessions`, its `--json` and the Panel keep the Host's own title in the Session Label.

Options considered:

- Leaving the title alone inside Orca. Rejected: the user wants the account in the tab too.
- Renaming the terminal with `orca terminal rename`. Rejected: sideby would write into Orca's own state, and the OSC title would still compete with it.
- Matching the directory against `orca worktree list --json`. Rejected: `current` gives the same answer in one smaller reply, and Orca decides which worktree contains the directory.

## Consequences

- An orchestrator names a worker's tab by naming its worktree.
- A Launch in an Orca terminal starts one more Orca CLI process, at most 2 seconds of waiting before the first title, and none for a Launch outside Orca or without `accountTitle`.
