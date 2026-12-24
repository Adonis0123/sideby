# ADR-0133: Find a session by when it was closed

Date: 2026-12-24. Status: accepted. Extends ADR-0130 (what sideby keeps about sessions) and ADR-0131 (History by time).

## Context

History orders sessions by their last activity. A session that stays open for days without a new message, and is then closed, goes back to the day of that message, and out of the list when the time range is Today. In one real listing (sideby 0.72.0, 2026-12-24), 9 of 20 running sessions had their last activity on an earlier day. The user who closed one a minute ago did not find it.

No Host records when a session was closed in a form all of them share.

## Decision

- **Recently closed** in History (Orca plugin and Panel), and `sideby history --closed`: sessions that do not run, the last one closed first. The plugin shows 30 days under day headers and hides the time range and grouping there, so a saved "Today" hides nothing. In the Panel and the CLI the time range counts from the closing time.
- sideby keeps which sessions it saw running, and when one was gone, in `<state>/sessions/closed.json` (folder 700, file 600): Account, session id, Orca chat id and times, for 30 days, at most 5,000 of each. Every listing of running sessions by the Panel, `sideby sessions`, `sideby history` or the plugin adds to it, under a lock, at most once a minute while nothing changed. A read-only Panel does not write it.
- A session counts as closed only when its Account was read to the end without a problem and it was not there. A listing that began before the one that last said something about the session changes nothing about it; the time of that listing is kept beside the closing time. The same id in two Accounts is two sessions. A session tied to its process by a guess is not kept.
- The closing time is the time of the listing that missed it. When nobody had looked for 2 minutes, it is the last time it was seen running.
- A session sideby never saw end is placed by its last activity and says so. It is not left out: the list would be empty on the first day.
- A list of closed sessions waits for a listing made now. For an Account that listing could not read, a session last seen running is left out, and the answer says which Accounts it could not check. Words only choose among closed sessions; they never change the order.
- Orca ends the program of an idle chat and keeps the chat open. The plugin names the chats that are open; their sessions are kept as asleep, not closed, and are dated when the chat itself is gone.
- A file of closing times that cannot be read is never replaced; the list says to move it away.

## Considered

- The plugin's memory (ADR-0132) or its storage: empty after a restart, which is when many sessions close at once, and the CLI and the Panel cannot read it.
- The History Index: it can be cleared and built again from the Hosts' records, which do not hold this.
- A group on top of History: the same session would be on screen twice.

## Consequences

- The CLI and the Panel know which chats sleep only while the plugin runs (its word counts for 2 minutes); without it, a chat Orca put to sleep is listed as closed.
- A listing takes up to 8 seconds. When a session is opened again and closed within that time, more than 2 minutes after it was first closed, a listing that arrives late can show it as running until the next one, which then dates it anew.
- A session that ended in the minute before a computer went to sleep can be dated up to a minute early.
