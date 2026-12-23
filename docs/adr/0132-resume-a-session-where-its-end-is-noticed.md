# ADR-0132: Resume a session where its end is noticed

Date: 2026-12-23. Status: accepted. Extends ADR-0116 and ADR-0130 (the Orca plugin).

## Context

A row can be older than what it shows: the session ended after it was drawn. Jump then failed with a sentence, and the user had to look the session up in History to resume it. A running session's resume command was only in the CLI (`sideby sessions copy --as resume`), and History called the same thing "Copy command".

## Decision

- When a jump finds that the session has ended, the message carries **Resume**. It goes through the resume of ADR-0116, which checks again that the session is not running, so it never starts one twice. Nothing is resumed without that click.
- An Orca bot's chat that only went to sleep is opened instead: it needs no new session.
- "Ended" is said only after a new listing, without errors, no longer has the session in that Account. A closed tab whose program still runs, a listing that failed, or a problem line that may hide a session of that Account keeps the earlier message. The same session id can be kept by two Accounts, so the row names its Account and only that one is resumed.
- The menu and the reader of a running session have **Copy resume command**, the same words as in History. It goes to the session's folder first. It names the Account that holds the session, as in History. The panel gets it only when the clipboard fails, to copy by hand.

## Consequences

- The worker remembers the last 500 sessions it saw running, in memory only. After a restart, a session that had already ended is resumed from History as before.
