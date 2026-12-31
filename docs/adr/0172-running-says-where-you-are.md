# ADR-0172: Running says which session is in front in Orca

Date: 2026-12-31. Status: accepted. Amends ADR-0160 decision 2 (when the tabs of the workspace in front are read) and ADR-0154 decision 7 (the project in front still comes first, but only the heading of the session in front says Current).

## Context

With dozens of sessions in Running, a user could not tell which one they were looking at in Orca. A row was meant to say **Current**, but only when Orca's `agents.list` called an agent `focused`. Orca 1.4.328 on macOS gives no such field (none of 109 agents, 2026-12-31), so no row ever said it. Only the heading of a project did. The Orca bots group had no mark at all, and a folded group or a filter hid the rest.

`session.tabs.list`, which the Skills and Side chat tabs already read, names the tab in front. For a workspace of an Orca bot too: it gives the chat's id, the same one `orca agent list` has. A call took 1 to 3 ms after the first (19 ms) and starts no program.

## Decision

1. **A line above Next names the session in front**, with its AI and its project or bot. It stays while the row is folded away, filtered out or out of view. A click brings the row into view. With no AI in the tab, or when Orca does not say, the line says that and stays, so the list does not move. With no session at all, this line and Next are both gone.
2. **The row has the same filled word**, a bar at its edge and a tint. Nothing else in the list is filled with that color. The heading above it says Current; a workspace's own project does only while no session is known to be in front.
3. **Bots and chats asleep count.** A sleeping chat's row has an id of its own, so the worker keeps which chat it stands for. In front, it leaves the line that folds sleeping chats, unless they are unfolded.
4. **One match or none.** Two sessions that claim one terminal mark no row, unless Orca names the AI in it and only one of them is of that AI.
5. **It is asked about once a second, only while Running is on screen**, when the pointer comes in, after a jump and after each new list. One question at a time. It stops behind the reader of a narrow panel and on the setup page. Orca has no event for a change of tab. Only the workspace in front is read.
6. **To be in front is not to be read.** The answer goes to the panel alone and marks no reply read: the user may be away from the computer. Orca's own read marks still do that (ADR-0159).
7. **Nothing moves by itself.** A change of tab does not reorder, unfold or scroll the list. A sleeping chat that comes to the front is the one row that joins it.

## Considered

- Setting `isCurrent` from this answer. It also marks the reply read, puts the row first and changes the status bar item.
- Only a mark on the row. It is gone in a folded group, which is where the question came up.
- Scrolling to the row on each change of tab. The list would move under the pointer.
- **A `sideby` command.** Not now. Typed by the user it runs in the terminal in front, so its answer would be itself. For a script or an AI elsewhere it would have to be right, and no documented `orca` command is (Orca 1.4.328, macOS, 2026-12-31): with a bot's chat in front, `orca terminal show` without a handle named another terminal, and `orca worktree ps` names only the workspace. The one right source is `session.tabs.list`, which only the plugin may read (ADR-0160). It can be added when a documented command names the tab in front.
- The same line in the web Panel. It is not beside Orca's tabs, and has the same lack of a source.

## Limits

- Orca does not answer for a workspace in WSL (ADR-0160). The line says so.
- A session that sideby has not listed yet is named only after the next list.
- Next can name the session that is already Current. Going there answers nothing, so it stays next until the user answers.
- Two sleeping bot chats whose ids are shortened to the same text mark no row. If they swap states between two answers, the wrong one can be named until the next answer.
- When Orca takes more than 5 seconds to answer, a few reads can end after Running was left. They change nothing.
