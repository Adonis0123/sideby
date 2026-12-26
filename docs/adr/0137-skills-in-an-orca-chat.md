# ADR-0137: Use a skill in an Orca Chat from the Skills view

Date: 2026-12-25. Status: superseded by ADR-0138, then ADR-0139. Extends ADR-0135 (the Skills view), ADR-0136 (sending follow-up skills).

## Context

ADR-0135 puts a skill's call into the input of the terminal in front. Many sessions run in an Orca Chat instead, which has no terminal. There a click only copied, the view said that no chat was open, and in a workspace with both a terminal and a Chat the call could go into the terminal behind the Chat.

What Orca 1.4.322 offers, read and tried on 2026-12-25 on macOS:

- Nothing public fills a Chat's input: not the plugin API of a panel or a worker, and `orca chat` only renames.
- `orca agent send <id> <text>` submits a message, behind the running turn if there is one.
- Nothing says which Chat is in front. `agents.list` has no focus field, and `orca terminal list --include-visual-layouts` lists terminals only: with a Chat in front it names a terminal tab. The workspace in focus is known, and so are its Chats (`orca agent list`).
- A message `/name text` sent this way ran the skill in Claude Code 2.1.356 and Antigravity CLI 1.6.4: Claude Code's transcript records the command and the skill's folder, and Antigravity read the skill's file. Codex was not tried.

## Decision

1. **The user writes in the panel and sends with their own Enter.** With a Chat as the target, a click opens a box at the top of the view that holds the call and says who gets it. Nothing is sent by a click. This keeps the promise of ADR-0135, that a click submits nothing, and the same three steps as in a terminal: click, go on typing, Enter. Enter that ends an input method's composition does not send.
2. **The target is never guessed where a guess could type into the wrong place.** The Chats are read from Orca again at every click; when Orca does not answer, nothing is typed and the call is copied. One possible target is used as it is. Several Chats and no terminal: the one last active, and a choice on screen, since nothing happens before the user's Enter. A terminal among several targets: the user chooses first; the choice holds for that workspace until the plugin restarts, and "the terminal" stays chosen when another terminal tab comes to the front.
3. **Sending.** `orca agent send` to the Chat the box names, after Orca is asked again that it is open and does not wait for an answer. Only an answer that says so counts as sent or as refused; anything else is said to be unclear, the text stays, and it is not sent again.
4. **Only where it was seen to work.** Claude Code and Antigravity. For another AI a click copies its call.
5. **What the panel learns.** A random key for each Chat, its title, AI and the start of its last answer, to tell Chats of the same name apart; not Orca's id or the Account (ADR-0088).

This is a way to type, so it has no CLI command or skill entry of its own: an AI that wants to message a session has `sideby send`.

## Considered

- Copy, and let the user paste: always works, and stays as the way for the AIs not tried. One more step for the ones that were.
- Send on the click: the fastest, but a skill that commits and pushes would run on a slip of the pointer.
- Orca's internal `session.tabs.list`, which its phone client uses and which may name the active tab: not a public contract.

## Limits

- Chats that spoke for a bot in a group are not offered: their text belongs to the group.
- With a web page or a file in front, a terminal of the workspace may still be named (ADR-0135).
