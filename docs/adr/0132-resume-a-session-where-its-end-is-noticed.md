# ADR-0132: Resume a session where its end is noticed

Date: 2026-12-23. Status: accepted. Extends ADR-0116 and ADR-0130 (the Orca plugin).

## Context

A row can be older than what it shows: the session ended after it was drawn. Jump then failed with a sentence, and the user had to look the session up in History to resume it. A running session's resume command was only in the CLI (`sideby sessions copy --as resume`), and History called the same thing "Copy command".

## Decision

- When a jump finds that the session has ended, the message carries **Resume**. It goes through the resume of ADR-0116, which checks again that the session is not running, so it never starts one twice. Nothing is resumed without that click.
- An Orca bot's chat that only went to sleep is opened instead: it needs no new session.
- "Ended" is said only after a listing without errors no longer has the session. A closed tab whose program still runs, or a listing that failed, keeps the earlier message.
- The menu and the reader of a running session have **Copy resume command**, the same words as in History. It goes to the session's folder first. The command stays in the worker; the panel learns only that there is one.

## Consequences

- The worker remembers the last 500 sessions it saw running, in memory only. After a restart, a session that had already ended is resumed from History as before.
