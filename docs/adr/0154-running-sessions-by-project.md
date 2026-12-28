# ADR-0154: Running sessions are grouped by project, with one grouping for every list

Date: 2026-12-28 · Status: accepted

Design snapshot: [2026-12-28-running-by-project](../architecture/2026-12-28-running-by-project.md).

Amends ADR-0129 (the order of the Running view in the Orca plugin) and ADR-0130 (decision 6: Needs you, Working and New replies on top of the plugin's list). What needs the user, what is a new reply and how it is marked read stay as ADR-0130 has them.

## Context

The Orca plugin's Running view was grouped by state: Needs you, Working, New replies, Current workspace, Other workspaces, Sleeping Chats. A user who works in several repositories at once asks a different first question: which project is this about? A row did not answer it. It named the workspace, not the repository, and with every group folded nothing said where something waited.

Measured on one real listing of 99 sessions (Orca 1.4.323, 2026-12-28; 14 working, 29 new replies, 74 chats asleep, 52 of all of them chats of Orca bots), 473 px wide with 785 px of list:

| Layout | New replies of projects on the first screen | Last one, from the top |
|---|---|---|
| By state | 0 of 14 | 3,534 px |
| By project, groups by name | 6 of 14 | 2,249 px |
| By project, what waits first | 4 of 14 | 2,452 px |
| By project, only the project in front unfolded, counts in the headings | all 10 headings with their counts | 0 px |

Raw grouping also repeats the problem of ADR-0131: 12 of 20 projects held only chats asleep, and each bot's folder became a project of its own.

Other tools: Claude Code's agent view, Cursor and Conductor let the user switch between project and state. Cursor's users complain that sessions which need them are buried in repositories further down. Orca keeps bots in a section of their own, and its folded project headings show no state.

## Decision

1. **By project is how Running opens; by status is one choice away**, in a menu like History's. The choice is kept.
2. **One grouping for every list.** `projectGroups` in `src/panel/page-logic.ts` makes the groups, their order and counts, and `groupWords` their names and words, in both languages. The plugin gets them through `scripts/build-orca-panel.ts`, the Panel through its page script, and `sideby sessions --group project` calls them. A rule changed there changes in all three.
3. **One answer to "which project".** `projectsOf` in `src/core/history-project.ts` uses the resolver of Session History, so a worktree counts as its repository everywhere. The plugin asks for it over the bridge (`sessions.projects`), because it also lists chats that are asleep, which sideby does not see. A project renamed in Orca is shown by that name. When sideby cannot answer (an older version, a slow machine) the plugin keeps the answers it had, else takes Orca's own project of the workspace. Checked against the repository Orca itself names for 56 agents and 127 worktrees: no difference.
4. **The groups**: projects with a session that is awake or has something new; then one group for all Orca bots; then one for chats asleep in projects where nothing else goes on. In a group, chats asleep with nothing new are behind one line.
5. **A heading says what is inside in words**: how many need you, are new, work. It says so folded and unfolded.
6. **Which groups start unfolded**: all of them when the list has at most 12 rows; else the project in front in Orca and those that need the user. A fold the user makes is remembered. Moving to a workspace of another project unfolds that project. The Panel, which has a whole page and no project in front, starts with every group unfolded.
7. **Order**: the project in front, then the most that needs the user, the most new replies, the most at work. The order is held while the list is in use, so headings never change places because a state changed; only a session that needs the user moves up, inside its group. When rows above grow, the list scrolls by as much, so the heading under the pointer stays there wherever the list is long enough to scroll. It is made anew when the user changes the view or refreshes, and after five minutes without a touch.
8. **Mark read** works per group (a check that shows with the pointer) as well as for all, with Undo.
9. A row shows no last reply while its session works, as in the Panel: it was about the turn before.

## Considered

- Orca's own project order and its project groups: the plugin API gives neither (`workspace.list` and `project.list`, host API 1.10).
- A pinned strip of what needs the user above the projects: the same session would be listed twice, and the headings and the **Needs you** filter already say it.
- Moving a project up as soon as something in it needs the user: headings would move under the pointer (ADR-0131).
- Treating every bot as one Project in Session History too: it would take away History's filter for one bot.

## Consequences

- `sideby sessions --json` has `project`, `projectName` and `bot` on each session, and `groups` with `--group project`. Fields were only added.
- The Panel's `steadyOrder` is gone; `projectGroups` holds rows in place.
- An older sideby under a newer plugin still gets the grouping, from Orca's names.
