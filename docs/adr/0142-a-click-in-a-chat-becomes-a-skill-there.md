# ADR-0142: A click in a Chat becomes a skill there, sooner

Date: 2026-12-26. Status: accepted. Amends ADR-0140 (how a click fills an Orca Chat).

## Context

ADR-0140 typed the call into the Chat in front and stopped. In Orca 1.4.323 that leaves plain text: the Chat marks a skill (and tells the AI to load it) only for an entry chosen in the list it opens under `/name` or `$name`. Typed or pasted text never becomes one, so a user who clicked three skills saw one marked skill, the last, whose list was still open when they pressed Enter, and two words the AI read as text. The fix of ADR-0139 for Codex in a terminal (no space after `$name`) did not help in a Chat, where the list is Orca's own.

Read from Orca 1.4.323 and tried on Chats of Claude Code, Codex 0.180.0 and Antigravity CLI on 2026-12-26: the list is open while the cursor touches the call with no space after it; Tab (or Enter) takes the entry that is marked as chosen and puts a space after it; with no list open, Tab does something else. Orca's Computer Use helper answers a typing step with the window as it is then, where the open list and its chosen entry can be read.

A click also took longer than it had to. Measured in the same Orca, from the press of the mouse to the text in the Chat: 0.82 to 0.90 s. The steps were: wait for the release of the button; read the window (0.1 s); click the input, which the helper answers after 0.16 s when it sees the panel change 60 to 110 ms later, after 0.45 s when the change comes later than that, and after 1.3 s when it comes sooner or never; read what is in front twice more; type (0.34 s); read the window again (0.1 s).

## Decision

1. **The call is typed with no space after it, for every AI, and then taken from the list with Tab**, only when the answer to the typing shows a list whose chosen entry is this very call. Only the list under the Chat's input counts, as a tab or a row elsewhere in the window can be marked as chosen too, and the entry is compared by its first word, as a description may name other skills. A list that is not there yet is read again, up to four times.
2. **Where the chosen entry is another one, or no list opens, the call stays as text**, as before: sideby types the space that closes the list, so that Enter cannot take a skill the user did not click. Codex keeps its call without a space when no list opened, as its own list in a terminal needs (ADR-0139).
3. **Never Enter.** Tab is sent only right after the list was seen with the call chosen, and only while the Chat has the keyboard. Any press in the panel during a fill takes the keyboard away, also one that starts nothing (the second press of a double click), so the panel tells the worker of every such press and swallows the keys that still reach it, which would otherwise land in its search field. The worker then gives the keyboard back to the Chat (the list stays open meanwhile, tried) and looks again; it presses Tab only if the list is still open on that call.
4. **The window is read while the mouse is on its way.** Moving the mouse over the Skills list asks the worker to read Orca's window, at most every 1.5 s and only while a Chat is in front, the switch is on and Orca Computer Use is allowed. A click within 4 s in the same Chat uses that answer for the input's place. The helper keeps a place as the part of the window it was, not as a position: one that is gone is refused or does nothing, and never becomes another part. The answer to the click must show the input at that same place, or the window is read again and the input clicked afresh. Nothing read this way is kept, shown or logged (as ADR-0140).
5. **A click counts from the press of the mouse button**, not from its release. A keyboard press of the row works as before.
6. **The answers of the helper are used instead of reading again**, and the panel changes 45 ms and 110 ms after the click on the input (the word "Filling in", then its dots), which is where the helper was measured to answer soonest without ever waiting its full 1.3 s.

## Consequences

- A click gives the same skill a user gets by typing `/` and choosing it, in Chats of Claude Code, Codex and Antigravity CLI. Several clicks give several, in order.
- Measured in the same Orca on 2026-12-26, eight clicks each, from the press of the mouse (median): Claude Code, text after 0.70 s and the marked skill after 1.02 s; Codex 0.180.0, 0.71 s and 1.02 s; Antigravity CLI, 0.43 s and 0.83 s. All 24 became skills. Before, the text alone took 0.82 to 0.90 s and no skill was marked. The difference between the runs is the helper's answer to the click on the input: 0.17 s when it catches the panel's change, 0.45 s when it does not, which it did in about half of the clicks.
- The row says nothing more than before. A skill that stays text is still called by the AIs that read `/name` or `$name` in a message.
- sideby now sends one more key, Tab, through Orca Computer Use, under the same switch and the same permission; nothing new is asked of the user.
- The times of the two changes are measured against one version of Orca's helper. A helper that waits differently makes a click slower by up to 0.3 s, never wrong: the steps do not depend on them.
- Tried as well: three clicks 0.2, 0.5 and 0.9 s apart (three skills, in order), a draft before, a button held for 0.3 to 1.5 s, a double click on one row (one skill, nothing in the search field), a press by keyboard.
- Not tried: an input method in the middle of a word, and two Chats side by side (where nothing is typed, ADR-0140).
