# ADR-0130: Show what a session asks, how its last reply ends, and which replies are new

Date: 2026-12-23 · Status: accepted

Amends ADR-0066 (the status table), ADR-0088 and ADR-0129 (fields the Orca plugin's panel gets). ADR-0125's rule that sideby never marks a Pending Decision seen or done on its own stands.

## Context

A user who runs many sessions looks at the list to learn two things: who is waiting for me, and who has finished. The list answered neither well.

- Every waiting row said only "Needs you". What was asked was kept (a Pending Decision's text) but not shown, so the user had to open each session.
- A Pending Decision held its session at Needs You until it was marked done, also after the user had answered in that session. In one real listing (sideby 0.70.2, 2026-12-23) six sessions needed the user because of a decision; in three of them every decision had been answered.
- A finished turn looked the same as a session idle since yesterday.
- In Orca, the status bar named only the session on screen, so a waiting session in another workspace was not visible there.

Orca's Activity list (Orca 1.4.318), Claude Code's agent view, Warp and cmux agree on the shape: a title, a line of what was asked or said, the age; what waits for the user apart from what is finished and unread; reading clears the second and never the first; mark all read.

## Decision

1. **An answered decision no longer holds a session.** In the status table, a Pending Decision counts only while the user has typed nothing in that session after it was kept (the `replied` rule of ADR-0078). It is not marked done and stays on the Unattended page. The record is read from its end, further back only while the answer could still be further up (at most 32 MB), and remembered per file version.
2. **`waitingFor`** on a session: the decision it waits on (an urgent one first, else the newest), as at most 240 characters of plain text, with its time and how many more there are.
3. **`lastReply`**: the start of the last reply in the session's record, at most 240 characters, with its time. Read from the last 256 KB (at most 4 MB), kept in memory only.
4. **`unread`**: the reply ended a turn (the Host says idle, and the user typed nothing after it), came within 7 days, and was not marked read. Not for a session started by a script or working for a Run: an orchestrator reads those. Codex, Grok and pi do not say when they are idle, so they show the reply and are never called unread.
5. **Read marks** are kept in `<state>/sessions/seen.json` (folder 700, file 600; Account, session id and time only, for 7 days), written under a lock and shared by the Panel, the CLI (`sideby sessions seen`) and the Orca plugin. A mark names the time of the reply that was on screen, so a newer reply stays new. A mark is made when the user opens or jumps to the session, presses Mark all read (with Undo), or has its tab in front in Orca. It never changes Needs You or a Pending Decision.
6. **Orca plugin**: Needs you, then Working, then New replies, on top of the list. Working (added 2026-12-24) holds every busy session of any workspace: they used to sit among the idle ones under the workspace groups, out of sight once those were folded. A reply read in the open list keeps its place until the user changes the view. The status bar starts with `2 need you · 3 new`, not counting the session on screen. A turn that ended or stopped to ask refreshes the list after about 1 second (at least 3 seconds apart) instead of waiting up to 15.
7. **No system notification from sideby.** Orca already sends one when an agent finishes or asks, with the user's own settings, focus check and cooldown; the plugin API's notification has none of these, so a second one would only repeat it.

## Orca bots and sleeping chats (2026-12-23, Orca 1.4.318)

Orca ends the program of an idle chat. The session then left the listing, and its new reply with it, before the user had read it; and a bot's row could not be opened, because `orca worktree activate` refuses folder workspaces.

- The plugin reads the last reply of a chat that sleeps from `orca agent list`. It is new for 24 hours, so a first run does not list every old chat, and `NO_REPLY` is never one. Its read mark is kept under account `orca` and the chat's id; Orca stamps a chat again when it puts it to sleep, so the plugin remembers the text of the reply that was read and moves the mark to the new time; a different reply is new however soon it comes. Only a chat in `orca bot list` is a bot's.
- A bot's row opens its own chat with `orca bot chats open <chat> --bot <name> --focus`, in the plugin and in `sideby sessions open`. That counts as opening the session, so its reply is read.
- What a bot said as a member of a group chat is shown but never new, and its row says to open the group in Orca: the chat behind it is read-only.
- A chat's earlier messages that Orca puts before the first message to a new agent are not something the user typed; Session History leaves them out.

### Claude Code chats too (2026-12-28, Orca 1.4.323, Claude Code 2.1.358)

Only Antigravity chats named their Orca Chat. A bot that answers with Claude Code was not recognised while its program ran: a click said "Orca opens this folder only from its own sidebar", and the bot was listed twice, once as the running session and once as the chat.

- Orca starts a chat's Claude Code with `ORCA_STRUCTURED_SESSION=1` and `ORCA_AGENT_SESSION_ID`, the id `orca agent list` gives. In one listing all 9 running Claude chats carried an id that `orca agent list` had, each a different one. sideby reads these two variables, only for a session whose record says `entrypoint: orca`, and gives the id as `orcaSessionId`, as it does for Antigravity.
- A Claude Code started inside a chat inherits both variables and the entrypoint. One that runs below another Claude Code gets no id, so a chat always belongs to one session, and `sideby send` from it names it, not the chat, as the sender.
- A message from a session inside a chat still travels with the chat as Orca's sender: the command runs in that chat, and the message itself names the session that wrote it. For Claude Code, Orca is asked first whether it still lists the chat.
- A chat's process can also carry the `ORCA_TERMINAL_HANDLE` of a terminal it does not run in. A session with a chat id is never tied to a terminal.
- The folder, the bot's name and the title are not used to find the chat: a bot can run several chats at once in one folder.

## Considered

- Keeping read marks in the Orca plugin's storage: needs a new capability the user must approve, and the CLI and the Panel would disagree with it.
- Marking a decision done once it was answered: rejected in ADR-0078 and ADR-0125; about a third of answered ones were not finished.
- Session previews in the Menu Bar Item: it does not list sessions, and its snapshot is kept small (ADR-0094).

## Accounts that cannot be read

`sessions seen --all` marks what was listed, reports each account it could not read in `problems` and on stderr, and exits 0. Refusing would leave the command unusable for as long as one account is broken. A short id is refused then, since it could name a session of the missing account; a listing cut off by its deadline refuses both.

## Consequences

- Reply text reaches `sideby sessions --json`, the Panel and the plugin's panel. It is never written to disk by this feature; the transcript path and ids the plugin already withholds stay withheld.
- One listing by a warm process took about 235 ms instead of about 190 ms with 19 sessions (macOS, 2026-12-23).
- An older sideby under a newer plugin sends none of the fields: rows show as before, without previews.
