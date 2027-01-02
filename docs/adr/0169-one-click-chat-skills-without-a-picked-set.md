# ADR-0169: In a Chat one click is one skill, and nothing stays picked

Date: 2026-12-31. Status: accepted; amended by ADR-0170: decision 2 tries `chat.insertInput` even when the last look showed a terminal in front, falling through to terminal typing only on an immediate (`< 200 ms`) `unavailable` or disabled-host refusal. The path in decision 3 is superseded by ADR-0177. Supersedes ADR-0162. Amends ADR-0168: its decision 2 (the picked set) is gone, decision 1 reaches every place, and decision 4 now covers a single skill and Antigravity CLI. ADR-0168 decisions 3 and 5 stay. Clicks into a terminal stay as they were (ADR-0139).

## Context

ADR-0162 and ADR-0168 kept the skills clicked in an Orca Chat as a set, so that one paste brought them all. The set needed numbered marks, **Copy**, **Clear**, a line that explained them, and rules for when it ends: another Chat, another workspace, a new session id, the start of a turn. A second click on a row took the skill out again, so the same click could do two opposite things. Users asked for the opposite: one click, and the skill is there to use.

Two more things kept a click from being enough:

- The panel called `chat.insertInput` only when sideby had seen a Chat in front. sideby reads that from Orca's tabs, about every 2 seconds. It does not see the page where a new Chat starts, gets no tabs for some workspaces (such as one in WSL), and knows nothing right after the panel opens. There a click only copied, although Orca itself knows whether an input is there.
- A single skill was copied as `/name `. Claude Code and Antigravity CLI run that only at the very start of a message (ADR-0168). Pasted behind a picture or a sentence it stays text, and an AI that does not see the skill cannot find it by its name.

## Decision

1. **One click is one skill, everywhere.** In a Chat each click inserts or copies the skill of that row and nothing else. There are no marks, no numbers, no set, no **Copy** or **Clear**, and a second click on a row does the same as the first. The worker keeps nothing about a Chat between two clicks and no longer follows its turns.
2. **Where Orca offers `chat.insertInput`, the panel tries it first unless the last look showed a terminal in front.** The call is made inside the click itself, as Orca asks for. Each time the view opens, what it saw in front before is forgotten, and an answer to a question from the visit before is dropped, so a click right after it opens is tried too.
   - `unavailable`, `action_failed` and any other failure: the same click copies that skill, and the next click tries again.
   - `not_permitted`, `capability_denied` and `unknown_method`: the same click copies, and the panel does not ask Orca again until it is loaded anew.
   - A click while Orca is still busy with the one before is not sent. The row says so, a screen reader hears it, and the word stays when the first one is done. A refusal that comes after a later click copies nothing.
   - Every click carries the place whose list was on the screen, also where it can only copy. What is copied for a Chat is the skill of that place, also when the user is in another workspace by the time Orca or the worker has looked. No workspace is a place like any other. A place the worker has not listed gives no copy.
   - The AI is the one in front once Orca has answered. What the panel saw before the click counts only when it is still the same Chat and Orca does not name its AI, or when the user has left for another workspace, or for a terminal after the skill went in.
   - A refused click never types into a terminal, also when one is in front by then.
3. **What is copied for a Chat works anywhere in a message, as far as the AI allows it:**

   | AI of the Chat | Copied |
   |---|---|
   | Codex | ` $name `, with a space on both sides |
   | Claude Code or Antigravity CLI, for a skill that AI does not see by itself | `/name (~/…/name/SKILL.md) ` |
   | Every other case | `/name ` |

   An AI does not see a skill when sideby's list says `hides: true` for it. A sideby that does not say so yet counts a skill the user moved or one that says it itself for Claude Code, and only the latter for Antigravity CLI, which does not read the user's choice. Two AIs can each load a copy of their own under one name, so both answers are per AI: its own `hides` or `manual` says whether it sees the skill, and where there are several copies the worker asks sideby for that AI's list, whose first `origins` entry is the copy it loads. A path is given only for a copy in a folder that sideby lists for that AI (`lookedIn`), also where there is one copy. If no such copy is named, or the answer does not come within 2 seconds, the call goes without a path; the path of another AI's copy is never given. The same text goes to the clipboard after Orca put the skill in. Where nobody says which AI it is, or that AI does not have the skill, the skill's usual call is copied, with a space behind it as everywhere in a Chat. In a terminal the call stays as it was.
4. **The clicked row says what to do:** `Copied. Press ⌘V.` in every Chat. A row clicked just before says that its copy was replaced (ADR-0139), and only once the new copy is there, also after typing into a terminal: when it fails, the one before is still on the clipboard. A row that has been told something newer keeps that word.
5. **The line at the bottom shows in one case:** Orca does not say which tab is in front, and a click can only copy.
6. **Kept from ADR-0168 decision 2:** a row acts on `click`, and a click that ends a selection of its text does nothing. **Kept from ADR-0162:** the clipboard holds the last click, whatever finishes first, and two presses on a row within 500 ms are one click. The time counts from press to press, however long Orca takes, and the same row pressed for another Chat or place is a new click. The worker gives each Chat a word of its own for that, which holds none of Orca's ids. The panel alone drops the second press only when it kept the keyboard and saw the same thing in front both times. Otherwise the worker decides, as it looks at every press: the same terminal in the same place both times is one double click and is typed into once, anything else is a new click. In one Chat that copies the same text once more, which changes nothing. A press made before the first list of a visit came belongs to the Chat that list names.
7. **An answer about what is in front names its worker and carries that worker's count.** A panel drops an older answer than the one it has, and it can outlive the worker, whose successor counts from the start. A worker the panel has not heard before takes over, and late answers of the one before it are dropped, their lists as well. A list is also dropped when it was asked for in an earlier visit to the view, or when a list with a newer count is on the screen; a newer look alone does not turn a slow list away. A workflow chosen or a skill hidden or shown in an earlier visit is kept, and the list is read again. The clock is not used, as it can be set back.

## Considered

- **Keep the set behind a setting or a modifier key.** Two ways to click have to be explained, and every rule about the end of a set stays.
- **Ask what is in front before each insertion.** Orca takes the call only within the user's click, and the answer would come after it.
- **Take the path from the first copy in the list, or guess it from the folders an AI reads.** The first copy can be another AI's, and an AI can have several of its folders filled. Asking took 24 to 114 ms with 108 skills (12 reads, 2026-12-31), and only a hidden skill with several copies needs it.
- **Add the path to every skill.** It makes the message longer for skills the AI finds by itself.
- **Type into the terminal after a refusal.** The click may have been meant for the Chat the user just left.

## Limits

- `chat.insertInput` is still a proposed method, and `orca-plugin.json` does not ask for `chat:input` (ADR-0168). Until both change, a click in a Chat copies, and it takes one paste.
- Several skills in one message take a click and a paste each where the panel can only copy.
- The look at what is in front can be 2 seconds old. Where Orca offers insertion, a click right after a change to a terminal copies instead of typing; a click right after a change from a terminal to a Chat copies instead of inserting. Two presses on one row within 500 ms with a change of Chat between them count as a double click where the panel kept the keyboard and has not seen the change.
- At the start of a message Claude Code hands the path to the skill as its arguments. A skill that reads its arguments sees it there.
- That Claude Code follows the path was tried for ADR-0168. For Antigravity CLI it was not.
- A skill the AI does see, pasted behind other text, is a plain `/name`: whether the AI then uses it is up to the AI.
