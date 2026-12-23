# ADR-0131: History opens by time, and removed worktrees stay in their repository

Date: 2026-12-23 · Status: accepted

Amends ADR-0044 and ADR-0129 (the default grouping in the Orca plugin, and which folds are kept).

## Context

The Orca plugin's History view opened grouped by project, with every fold remembered for good. In one real listing (sideby 0.70.2, 30 days, 874 sessions) that gave 188 groups; 140 held one session, and 129 were folders that no longer exist. Large projects folded once were one line each, above a screen of group headers with one row.

Two causes were in the data, not in the view:

- A worktree folds into its repository through its `.git` file. Once the worktree was removed, the refresh looked the folder up again without the repository already stored for it, so the folder became a Project of its own.
- Temporary folders that programs make and remove are not projects at all.

A user looks for a past session by when it was, and mostly for one of the last days.

## Decision

- A removed folder keeps the Project stored for it. One never seen alive goes to the repository whose worktrees are the only checkouts beside it (`<worktrees>/<repo>/<task>`); else to the repository its nearest folder still there lies in (`<repo>/.worktrees/<task>`), the rule Pending Decisions already had (ADR-0078), so both now share one. With neither, sideby does not guess.
- Grouped by project, sessions whose Project folder no longer exists share one last group, "Other folders" (key `""`), in the Panel, the CLI and the plugin. `history projects` still lists each folder.
- The plugin opens **By time**: today, yesterday, last 7 days, last 30 days, older. A row names its project and branch as plain text. By project stays one choice away; there a group shows 3 sessions, then "Show N more", and "Other folders" starts folded.
- In the plugin a fold lasts until the panel is closed. Folding never moves the header that was clicked, animates no height, and draws the new rows over the old ones.
- A saved grouping of `project` from an earlier version is read as the old default once; any other saved grouping is kept.

## Consequences

- The Panel in the browser keeps Project as its default and its remembered folds: its page is wide enough for both, and it gets the two data fixes.
- A repository whose every worktree was removed before sideby first read them stays unknown, and those sessions are under "Other folders".

## Clicks that stay still (2026-12-23)

Measured with real mouse presses on the Orca plugin's page (a Chromium browser, stubbed sessions, 400 and 900 px wide): pressing a group header slid its title 5.2 px, picking a row widened its title by up to 3.3 px, every click rebuilt all rows, and a background refresh between press and release lost the click. So, in the plugin:

- A redraw updates the rows on the page by key and keeps their nodes. It waits while the pointer is held on a row or button, and an unchanged snapshot redraws nothing.
- A background refresh that adds or drops rows above keeps the row under the pointer, or else the first in view, where it was.
- Only small buttons shrink when pressed; one as wide as its column darkens. Being picked, active or unread never changes a text's width, and a row's buttons lie over the end of its title.
- A folded group keeps its rows in memory until the next search or filter, so it opens at once. A group whose rows cannot be read folds back and stays in the list.
- The reader keeps the last conversation until the next one answers, and shows a skeleton only after 180 ms.
