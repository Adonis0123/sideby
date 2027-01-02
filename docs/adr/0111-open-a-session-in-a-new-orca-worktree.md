# ADR-0111: `sideby orca open` starts a session in a new Orca worktree

Date: 2026-12-04 · Status: accepted

Builds on ADR-0105 (an Orca task worktree names the tab title) and ADR-0102 (`sideby next` for an orchestrator). Narrows how an AI follows the second exception of the skill's "never start a Host session from your shell" rule.

## Context

A user working in Orca often tells their AI "open a new session for this" (帮我新开一个会话): a side task that should run in its own worktree and tab, on one of their accounts, while the current session goes on. The shipped skill allowed an AI with the user's go-ahead to type `sideby run|next` into "a fresh terminal pane that a terminal manager (such as Orca) opened for that task", but said nothing about how to get such a pane. An AI had to find the Orca commands itself, and the obvious ones go wrong (Orca CLI 1.4.287, macOS, observed between 2026-11-16 and 2026-12-04):

- `orca terminal create --command …` and `orca agent launch --surface terminal` in a worktree Orca has not shown yet: in 2 of 3 tries the new terminal was `orphaned: true` within minutes, a handle outside the tab layout that the user cannot see. The first terminal Orca gives a new worktree stayed a normal tab every time.
- `orca terminal list --worktree <wt>` right after `orca worktree create` can come back empty for a moment.
- The line typed into the terminal is read by the user's login shell: a path with a quote or a backslash, or a `sideby` that is not on that shell's PATH, breaks it.
- `--activate` or `--focus` moves the user's own Orca view away from what they are doing.

## Decision

1. **One command.** `sideby orca open <account|family> --name <worktree> [--repo <folder>] [--brief <file>] [--dry-run] [--json]` does only this:
   1. Checks, before anything exists: the name (letters, digits, `.`, `_`, `-`, at most 64, starting with a letter or digit); Orca answers (`orca status --json`, `runtime.reachable`); the repository is registered in Orca (`orca repo list`), found from `--repo` or the current folder, which may be the repository's folder, a folder inside it, or one of its Orca worktrees (`orca worktree list`, by `repoId`); sideby itself is not in the npx cache and its path is safe for a shell (the AI Task launcher's own check, `launcherProblem`); an account is not signed out, and a family has a pick with Quota data (the same condition as `sideby next`); a `--brief` file exists, its path is safe for a shell, and the family can take a first prompt (`FamilyHandoff.promptArgs`).
   2. `orca worktree create --repo id:<repo> --name <name> [--branch <branch>] --no-parent --json` (2-minute limit: Orca may run the repository's own setup). `--branch` is for a repository whose branches follow a naming rule (such as `feat/<task>`); without it Orca picks `<user>/<name>`. A branch name is checked first: letters, digits, `.`, `_`, `-` and `/` between parts, no `..`, no part starting with `.`, not ending in `/`, `.` or `.lock`. No `--activate`, `--agent` or `--prompt`. This one call runs without the variables that say who is calling (amendment of 2027-01-02, below).
   3. With `--title <text>` (one line, at most 80 characters), `orca worktree set --worktree path:<wt> --display-name <text>`. sideby reads the display name once, when the session starts (ADR-0105), so it is set before the line is typed; then the tab title shows it instead of the worktree name, which must stay ASCII. A title Orca does not take leaves the name and is left out of the answer; it never stops the open.
   4. Waits up to 10 seconds for the worktree's first terminal that is in a tab (`orphaned` not true, `writable` not false).
   5. `orca terminal send --terminal <handle> --text <line> --enter --json`, where the line is this Node and this sideby's CLI entry by absolute path (as the AI Task launcher runs them, so the shell's PATH does not matter) followed by `run <account>` or `next <family>`, and with `--brief`, `--` and the family's first-prompt arguments for `Read <brief> and follow it.` Words are single-quoted only when needed.
2. **No exit 10.** Like `run`, `next` and `new`, it acts when called. What keeps it from running on its own is the skill: an AI runs it only when the user asked for a new session or authorized dispatch, and `--dry-run` shows the line and the repository without creating anything.
3. **Failures after the worktree exists** name the worktree and the line to run in its terminal, and leave the worktree; sideby never removes a worktree.
4. **The brief goes by path, never by content**, as with Auto Handoff's Brief (ADR-0010): the first message only tells the session where to read.
5. **A limit on open worktrees.** An AI asked to "open a new session" for several side tasks can fill Orca with worktrees the user never looks at, and a rule in one user's own agent instructions protects only that user. sideby records each worktree this command made in its state folder (`orca-open/`, one small file per worktree: name, folder, time; mode 600). One counts while `orca worktree list` lists it and it is not archived, also when it was kept for the user to review; a record of one Orca no longer lists is dropped. When the list cannot be read, every record counts. Before anything is created (`--dry-run` too), when the count has reached config `orca.openLimit` (default 3; 0 for none), the command refuses with code `open-limit`, naming those worktrees and saying what to do: the user removes the finished ones in Orca, or raises the limit with `sideby config set orca.openLimit <n>`. sideby never removes a worktree to make room. Two calls at the same moment can each see room; the limit guards against an AI that keeps opening, not against a race.
6. **Out of scope**: how worktrees are named or cleaned up, and where briefs live. Those are the caller's rules.

## Amendment (2027-01-02): the worktree belongs to the project, not to the calling bot

Called from an Orca bot's chat, or from a worktree that bot owns, `orca worktree create --no-parent` still records the bot as the worktree's owner (`botOwner`). Orca then lists the session with the bot, and a user who looks under the project does not find it. Tried with Orca 1.4.328 on macOS: with the caller's `ORCA_*` variables the new worktree had a `botOwner`; without them it had none. `orca worktree set` has no option to change the owner afterwards.

A session this command opens is an independent task that reports to the user itself, so the create call runs without those variables (`ORCA_CALLER_VARS`). Every other Orca call keeps them. Work whose result goes back to the bot is started with `orca orchestration worker-start`, not with this command, and stays with the bot.

Orca does not document this. If a later Orca finds the caller another way, the worktree is listed with the bot again and nothing else changes.

## Consequences

- The skill routes "open a new session" / "新开一个会话" to this command, and its second exception says to use it in Orca instead of typing into a terminal the AI opened itself.
- `--json` has `title` when Orca confirmed the display name.
- `--json` gains `opened: { limit, worktrees: [{ name, worktree, at }] }`, so an AI sees the room left before it opens one.
- No Panel page: the Panel's AI Task already opens a task in an Orca terminal for a user who clicks. Starting work in a new worktree from the Panel is left for a later change (see spec §3.53).
- `orca worktree create` and `orca terminal send` were checked through their `--help` and the JSON shapes of `orca status`, `repo list`, `worktree list` and `terminal list` on Orca 1.4.287 (2026-12-04); the steps themselves were run by hand on Orca 1.4.259 (2026-11-16). Tests replace Orca with a fake `run`.
