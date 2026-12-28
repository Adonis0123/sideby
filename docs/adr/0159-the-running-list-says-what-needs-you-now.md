# ADR-0159: The running list says what needs you now: Orca's read marks, honest counts, one Next

Date: 2026-12-28 · Status: accepted

Amends ADR-0130 (decision 4: which Hosts can have a new reply; decision 5: what marks a reply read; decision 6: what the status bar item does) and ADR-0154 (decision 5: what the counts hold; "a pinned strip" under Considered). What needs the user, and that only an answer clears it, stays as ADR-0130 has it. So does its decision 7: no system notification from sideby.

## Context

A user with about a hundred rows in the Orca plugin's Running view could not tell what needed them. One real listing (sideby 0.87.0, Orca 1.4.323, 2026-12-28) said "102 running, 1 needs you, 40 new". 75 of the 102 were chats asleep. The one row that needed the user was below the first seven rows, and the status bar item copied a reference instead of going there.

**Why read replies stayed new.** Not a failing write. With the released 0.87.0 plugin in an isolated Orca, a click on a row wrote its mark, in Orca's Electron runtime and in its bun runtime. What was missing was the reason to write one:

- sideby marked a reply read when the user jumped to it from sideby into a terminal tab, or when Orca said the tab was in front. Orca's plugin API has no such field (`agents.list`, host API of 1.4.323), so the second never happened, and a jump that ended in a workspace (17 of 37 new rows) marked nothing.
- The user reads replies in Orca itself, which sideby never asked about. Orca knew: of the 37 replies sideby called new in the first listing, Orca had 21 as read and 13 as unread, and did not know 3.

**What Orca gives.** `orca worktree ps --json` has, for each agent, `state` (`working`, `waiting`, `blocked`, `done`), `stateStartedAt`, and `activity`, Orca's own verdict: `{ listed: false }` for a finished turn that was read or cleared, `unread: true` for one that was not. It takes about 50 ms for 180 worktrees. `stateStartedAt` was within 0.1 s of the reply in Claude Code's record, and it stays when Orca puts a chat to sleep, while the row's `updatedAt` moved by minutes up to 23 hours.

## Decision

1. **A reply read in Orca is read.** A finished turn that Orca has as read marks the reply it ended, and the mark is kept in sideby's own file, so it holds when Orca is closed. Only one way, only for a finished turn, and only for a reply that is not later than that turn (2 seconds of slack for the two clocks): a newer reply stays new, and so does one whose prompt was typed after that turn ended. A reply the user marked as new again stays new, whatever Orca says; the file keeps those under `again`, and a mark taken over from Orca never makes that reply read. A read-only Panel shows what Orca says and writes no mark. When Orca does not answer, or an older Orca gives no verdict, everything is as before.
2. **Every way to a session reads its reply**: a row, a search result, the Next line, the status bar item, `sideby sessions open`; also when only the workspace could be shown, and not when Orca says no window showed it. The mark is for the reply the row showed when the user clicked; one that comes while Orca switches stays new. The worker makes the mark, not the panel.
3. **A sleeping chat keeps its mark.** The mark is made at the time Orca says the turn ended, not when it last stamped the chat, so neither another stamp nor a restart of the plugin makes it new again. A reply of a sleeping chat is new for 24 hours, a session's for 7 days, as before.
4. **Honest counts.** A chat asleep with nothing new is not in "Running" or "All"; it stays behind the line that opens it.
5. **Orca says what a silent Host does.** Codex, Grok and pi do not say whether they work. For a session Orca shows, its state is taken from Orca, so its finished reply can be new. An agent Orca calls working is believed for 30 minutes after it was last heard from, as Orca itself does; one that waits for the user is silent until they answer, so it is believed until the session's own record goes on.
6. **One Next.** One line above the list names the session to go to and why. Its click, the key N, the status bar item and `sideby sessions next` do the same: first what needs the user (an urgent Pending Decision before others, then the newest), then new replies, newest first, those of Orca bots last. Going there answers nothing, so a session that still needs the user comes round again only after everything else. With nothing waiting the line says so and stays, so the list never moves. The command knows only sessions that run; a chat Orca put to sleep is in the plugin's Next alone. Copying the current session is still a command.
7. **Three states, told by shape, color and word**: a question bubble and what it waits for; a full dot, a bold title and "New"; a turning ring and "Working". They stand in a column of their own at the left. The ring stands still under `prefers-reduced-motion`.

## Measured

The same moment, the same machine, 0.87.0 against this change (2026-12-29):

| | Before | After |
|---|---|---|
| Rows counted as Running | 100 | 36 |
| New replies | 44 | 25 |
| of those, asleep | 35 | 20 |
| of those, from Orca bots | 19 | 7 |
| of those, older than 6 hours | 28 | 10 |
| To the session that needs the user | find its row in the list, one click | one click or N, from the list or the status bar |

Each of the 20 asleep was a finished turn Orca itself had as unread. Every row opened the same place (tab or workspace) as before.

`sideby sessions --json` took 0.73 s instead of 0.58 s with 24 sessions, run from source.

## Considered

- A pinned list of everything that needs the user, above the projects: ADR-0154 rejected it because the same sessions would be listed twice and headings would move. One line names one session, moves nothing, and is a button rather than a list.
- A shorter time for a sleeping chat's or a bot's reply, or a lower weight in the counts: not needed once Orca's marks count. The bots' new replies went from 19 to 7, and those 7 are unread in Orca too.
- Folding idle rows without a new reply behind one line: 2 of 26 awake rows in the first listing, not worth one more thing to open.
- Telling Orca what was read in sideby (`agentActivity.setRead`): it would change Orca's own list from a plugin; a jump already brings the session's tab to the front, where Orca marks it itself.
- `orca agent list` alone: it has the state but not the verdict.
- A key binding in Orca for Next: a new one can collide with the user's; the command is in Orca's palette, where they can bind it.
- Opening a chat that is not a bot's in its own tab. Only Orca's internal `terminal.reveal` can do it (Orca 1.4.323), and a plugin should act through Orca's public commands; its workspace opens, as before.

## Consequences

- `sideby sessions`, the Panel and the plugin make one more call to Orca, only when a listed session runs in it (ADR-0101). The answer also holds prompts and replies; sideby keeps the ids, the state, two times and whether it was read.
- `sideby sessions next --json` is new. `sessions --json` changes no field; `status` can now be `busy`, `idle` or `needs-you` for a Codex, Grok or pi session in Orca, and `unread` can be set for it.
- `seen.json` can have an `again` object. An older sideby ignores it and drops it at its next mark; the reply it named is then read again if Orca has it as read. The Panel and `sideby sessions seen --undo` keep it under the session, the plugin also under the chat: a reply that was read as both and made new again outside the plugin is read again once its chat sleeps.
- A plugin older than this ignores the new fields. A newer plugin with an older sideby shows no Orca read marks, and everything else works.
