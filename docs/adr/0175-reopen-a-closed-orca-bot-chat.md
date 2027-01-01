# ADR-0175: Reopen a closed chat of an Orca bot

Date: 2027-01-01. Status: accepted. Extends ADR-0098 (`sideby history open`), ADR-0116 (Resume in the Orca plugin) and ADR-0133 (Recently closed).

## Context

A user who closed a bot's chat by accident found its session under Recently closed. Its button did not bring the chat back: for Antigravity it started a new chat told to read the old transcript, for Claude Code it resumed in a terminal. The chat itself was still in Orca.

Orca 1.4.328 on macOS keeps closed chats. `orca bot chats open <chat> --bot <name>` gives one its tab again with its history, in about 40 ms. On a chat that is open it does nothing but show it. A bot that does not have the chat, an unknown chat and an unknown bot each answer `invalid_argument` and change nothing.

sideby already keeps the Orca chat id of the sessions it saw running (ADR-0133). In one real listing, 58 of 83 closed sessions in bots' folders had one. The sampled sessions without one were terminals opened in a bot's folder, which never were chats.

## Decision

- `sideby history open`, the Panel and the plugin open the bot's own chat when its id is known. The button says **Reopen**, and the answer names the bot. Nothing new starts, so the account is not checked and the button works again at once.
- `--surface terminal`, or another terminal, still resumes the session itself. It stays in the row's menu.
- The chat is found by its id only, never by folder or title (ADR-0130). `bot list` does not say which folder a bot has, and its name can differ from it. So sideby asks the bot named like the folder first, then the others; only the owner can open the chat. Any other kind of refusal ends the search.
- When Orca does not open it, nothing else starts. The error (`orca-refused`) says what to do, and both panels offer **Resume in terminal** beside it. Orca may have opened the chat while its answer got lost, or the session may run in it, so an automatic second start could run one session twice.
- A seat in a group chat is read-only in Orca and keeps the old way.
- New JSON fields: `botChat` on a session of `history`, `bot` on `history open`. The Panel never gets the chat's id.

## Considered

- **Listing every closed chat with `orca bot chats --all`.** It also finds chats sideby never saw running, 184 of 306 in the same listing. They have no known session to attach to, so they would need rows of their own, and a call per bot for each list. Not now.
- **Orca chats that belong to no bot.** Orca has no public command to open one again.
- **Continuing in a new chat or terminal when Orca refuses.** The first draft did. See above.

## Consequences

- A chat closed more than 30 days ago, or never seen running, is resumed as before.
- A chat that Orca reopened but did not start yet can stay under Recently closed until it runs. Reopen then brings it to the front.
- A chat that Orca no longer lists, such as one of a deleted bot (5 of the 83), still says **Reopen**: only Orca can tell, and asking for each list would start a program per bot. The click then says so and offers the terminal.
- Where a bot's chat was cleared and went on under a new id, Orca may not find it while it is open already (read from Orca 1.4.328's code, not seen). That gives the same error.
- Not tried on Windows with WSL. A refusal there is the error above.
