# ADR-0162: Skills clicked one after another in a Chat are copied together

Date: 2026-12-29. Status: superseded by ADR-0169, which goes back to one skill per click and says what stays. Reversed "no stack" of ADR-0139 decision 1 for Orca Chats, and added to ADR-0160 decision 4 what is copied there. Clicks into a terminal stay as they were.

## Context

A click in an Orca Chat can only copy (ADR-0160). ADR-0139 made every click replace the clipboard, so three skills took three round trips: click, go to the Chat, paste, come back. Users who work in Chats asked for one paste. A stack had been turned down because it needed an order to manage, a bar and an explanation, while in a terminal each click already lands behind the one before. In a Chat nothing lands, so that reason does not hold there.

Orca's plugin API tells a plugin nothing about a paste, and the panel does not read the clipboard. The question is when a set ends: one that lives too long pastes the same skill twice, one that ends too soon loses a click.

Known tools that hold several copies agree on two things: the items are numbered in the order they were taken, and the set ends when it is used or closed. In [Paste](https://pasteapp.io/blog/copy-copy-copy-paste-paste-paste), a pasted item leaves the stack.

Tried with Orca 1.4.323 on macOS on 2026-12-29, in an Orca with its own profile, Claude Code 2.1.358, Codex 0.180.0 and Antigravity CLI, 5 times each unless a number is given. The paste was a paste event with plain text on the Chat's input, so that no clipboard of a user was touched:

| Question | Result |
|---|---|
| `/deploy` pasted with no space after it | Orca's list opens with that skill chosen, also behind a draft and as the last of several, with a longer name (`/deploy-site`) beside it. Tab makes it a skill and puts a space after it. Same in all three |
| `/deploy ` with a space | No list. Tab leaves it as text |
| Enter while the list is open | Takes the chosen skill, and sends nothing (Claude Code, Codex) |
| A name the Chat does not know | No row to choose: Tab does nothing. When a longer name of the Chat's own starts with it, that one is chosen |
| A skill named like a command of the Chat, in Claude Code | The command takes its place in the list. Tab on `/plan` switched to Plan mode and removed the call; with `/clear` or `/model` the text stays, and Enter runs the command when it stands alone. `/review` and `/debug` were taken as the skills. Codex keeps them apart by its `$` |
| Pasted right behind a word, or twice in a row | The first call joins what is before it (`fix it/explain /debug`, `/explain /debug/explain /debug`); alone, it opens no list. In front of a word the last call joins it until Tab or Enter |
| A space in front of the text, against that | Both come out apart (`fix it /explain /debug`), the list opens as before, and Tab works. In an empty input the text stands 4 px further in; Orca's own message does not show it, the AI gets it |
| What Claude Code does with that space | It no longer runs the skill: `/explain /debug` in an empty input starts `explain`, ` /explain /debug` arrives as plain text. A line break, a tab, a no-break space and U+FEFF, which has no width, do the same (once each, outside Orca) |
| What Codex does with it | Nothing changes. It loads every skill the message names, with or without the space, and also when the first one is stuck to a word |
| Does the panel hear that the user leaves for the Chat's input or another tab? | Yes, `blur` every time; clicks on rows never cause one |

## Decision

1. **In a Chat, skills clicked one after another are one text**, in the order of the clicks, one space between, each once. Every click writes the whole text, so what a row says after a click is on the clipboard.
2. **A set ends when the user leaves the panel** (`blur`), leaves the Skills tab, or presses **Start over**. The keyboard has to be in the Chat for a paste, so a paste always ends the set, and so does another tab. Someone who stays in the panel keeps the set, also after a minute. No timer and no look at the clipboard. The panel gives each stay a name and sends it with a click; the worker adds to the set only for the same stay and the same Chat. A click still on its way when the user leaves is part of the set it was made in. A Chat is known by its tab, as Orca does not always name its session.
3. **Another Chat in front is another set**, so `/name` and `$name` never mix. Where Orca does not say which AI a Chat belongs to, each skill is copied alone, for the same reason. A skill the AI in front does not have, the other AI's form of a call and a click into a terminal are copied alone, and end the set.
4. **A row that is taken shows its number**, in a filled mark with a check, so that it is not read as the number of a step. Clicking it again adds nothing and copies the set again: after a click, what was clicked is on the clipboard. It does not take the skill out, which would turn the click of someone who wants to be sure into the opposite.
5. **A line at the bottom says before any click that a click copies here**, then how many are picked and what to press, with **Start over** beside it. For a few seconds after the user has left it still says to press Tab, and in a Codex Chat that the next click starts a new set; elsewhere, where nothing keeps the text apart, to do so after every paste and to type a space first where there is text already. Start over leaves the clipboard alone; the next click replaces it.
6. **No space after the last call for Claude Code, Codex and Antigravity CLI**, and the line at the bottom says to press Tab after the paste. This amends ADR-0160 decision 4. Other AIs were not tried and keep the space, without a word about Tab. So does a set that ends in `/name` where the Chat has a command of that name. **A Codex Chat gets one space in front of the text**, so that it never joins a word or a paste before it. The others get none: Claude Code runs a skill only as the very first character of a message, and an AI that was not tried may do the same.
7. **A copy that failed is not in the set.** The row says so and takes the next click at once, the ones before it stay with their hint, and the next click writes everything again. The set keeps each call as it was copied, so a list read again never makes the text shorter than the numbers, and it is worked out only when its turn at the clipboard comes, so a set that another copy ended does not come back. A click made after a copy of the other form waits for it.
8. **A second click on a row within half a second is still one click**, except after the user left for a Chat and came back, also while the copy before it is still going. In a terminal the keyboard goes back by itself between the two, so leaving says nothing there. The panel sends every such click at once and says that it left; the worker saw the place in front at each click, and gives the second press of a terminal's double click the answer of the first. Holding the click back in the panel until the first answer comes was rejected: by then another tab can be in front.

## Considered

- **A time limit.** Any number is wrong for someone: a slow reader loses a click, a quick one pastes twice.
- **Reading the clipboard, or its change counter.** Neither shows a paste, which is the case that matters. The first reads what the user copied elsewhere, the second needs a script interpreter for every click.
- **A second click takes the skill out**, as photo pickers do. A first click here has already done something, and people click again when they are unsure. Start over is one press.
- **A mode the user turns on.** One more thing to know before the first paste is saved.
- **A space in front of the text for every AI.** It stops Claude Code from running the skill in an empty input, which is the usual case. Orca ends a word only at white space, so no other character can do it, and every kind of white space tried stops Claude Code the same way.
- **Each call on its own line.** Changes nothing about which call the list opens on, and makes the draft taller.

## Limits

- Only the last call becomes a skill in Orca's input, as the list opens only where the cursor is. The ones before it stay text. Claude Code runs a skill whose call starts the message, hands it the rest as its text, and reads further calls as words. Codex loads all of them, label or not.
- Outside Codex, the first call joins a word right before it, and a second paste joins the first unless Tab or Enter came between. The panel cannot see the draft, so the line at the bottom says what to do. In any Chat the last call joins a word right behind the cursor until Tab or Enter.
- A skill added after the Chat started can be missing from the Chat's list. If a longer name there starts with its name, Tab takes that one. The list shows it before.
- Something that changes the clipboard while the panel keeps the keyboard, such as a clipboard manager with a shortcut of its own, is not noticed. So the line counts what was picked and says nothing about the clipboard; the next click writes them all again.
- The names of Chat commands are a list in the plugin, from Orca 1.4.323. A command added later is taken by Tab like any entry.
- A user who looks into the Chat without pasting starts a new set when they come back.
- Whether going to another app ends a set was not settled. If it does not, someone who pastes there and comes straight back to the panel adds to the set they pasted; **Start over** begins a new one.
