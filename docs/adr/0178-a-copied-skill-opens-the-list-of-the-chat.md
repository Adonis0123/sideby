# ADR-0178: A copied skill opens the list of the Chat it is pasted into

Date: 2027-01-03 · Status: accepted. Supersedes ADR-0168 decision 3, and "Other calls have one after them" in ADR-0173. Restores ADR-0162 decision 6 for a single skill, now for every AI.

## Context

A skill clicked in the Skills tab was copied as `/name ` with a space behind it. Pasted into an Orca Chat it stayed plain text: no list, no label, nothing that says the skill was found. Users read that as broken and deleted the space by hand.

Orca looks only at the text before the cursor. In 1.4.328 its list opens for `/name` at the start of the message or behind white space, and for `$name` likewise in Codex, and only while the cursor still touches the name (`src/shared/native-chat/input/composer/native-chat-picker-triggers.ts`). One space behind the name closes it.

This is the second time. ADR-0162 took the space out. ADR-0168 put it back a day later, for a reason that is gone: several skills in one paste, where the open list stood over the Chat. ADR-0169 dropped the sets, ADR-0173 took the space out for Codex only, and the tests repeated the copied text, so they held the fault in place.

Tried on 2027-01-03 with Orca 1.4.328, Claude Code 2.1.358, Antigravity CLI 1.6.7 and the Codex 0.180.0-alpha.5.1 that Orca starts on macOS, in an Orca profile of its own: a click in the Skills tab, a paste event with what was copied, then Enter.

| Where it is pasted | `/name `, Antigravity Chat | `/name`, Antigravity and Claude Chat | ` $name`, Codex Chat |
| --- | --- | --- | --- |
| Empty input | No list, and Enter sends the message | List open on that skill, also with a longer name beside it; Enter makes it a label | The same |
| Behind `fix this ` | No list | The same | The same |
| On a new line | No list | The same | The same |
| Right behind a word, `看一下` | No list | No list | List open |

## Decision

1. **What is copied ends with the name.** `/name` is copied as it is and `$name` with one space in front, for every AI, for a Chat, a terminal and where sideby cannot tell what is in front. There is one form, as a start page or a launch card can cover a terminal (ADR-0170) and the user can paste anywhere.
2. **No space in front of `/name`.** Claude Code runs a call by itself only as the first character of a message (ADR-0162).
3. **Enter or Tab takes the skill from the list, and a second Enter sends.** ADR-0168 counted that key as a cost. It is what shows the user that the skill was found.
4. **What sideby types into a terminal keeps its space** (ADR-0139, ADR-0173). There the next click or word follows at once.
5. **A test checks every copied text against Orca's own rule**, in an empty input, behind words and on a new line. A text that opens no list fails there, whatever the other tests repeat.

## Considered

- **Leave the space out only when a Chat is in front.** sideby does not see start pages and launch cards, so the fault would stay there.
- **Keep the space for a skill named like a command of the Chat**, as ADR-0162 did. That needs a list of names that goes stale, and such a skill would look broken again. The open list shows both.
- **Wait for `chat.insertInput`.** [Orca pull request 92349](https://github.com/stablyai/orca/pull/92349) is open. When it comes, the click puts the label in and the copy stays as the way back.

## Limits

- Right behind a word, `/name` opens no list in Orca 1.4.328 and 1.4.329. Type a space or a new line first. Without it the name stays text, and the AI decides what it means. Orca's main branch of 2027-01-03 opens the list behind Chinese, Japanese and Korean text too.
- Where a Chat has a command of the same name, the list chooses the command. Tried with skills named `plan` and `clear` in a Claude and an Antigravity Chat: one Enter on `/clear` clears the conversation, as Enter on a pasted `/clear ` did before. In a Claude Chat `/plan` switches the mode. Words behind the name make it a message. `review` was taken as the skill in both.
- Two skills pasted one after the other join, unless the first was taken from the list.
