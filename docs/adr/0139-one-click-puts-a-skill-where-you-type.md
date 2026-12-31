# ADR-0139: One click puts a skill's call where the user types

Date: 2026-12-26. Status: accepted; §4 and the row for an Orca Chat are replaced by ADR-0140; §2 is narrowed by ADR-0160; "no stack" in §1 holds again in an Orca Chat too (ADR-0169, superseding ADR-0162). Supersedes ADR-0138. Replaces ADR-0135 §3, §4, §7 and the panel part of §8, and ADR-0136 §2.

Architecture snapshot: [docs/architecture/2026-12-26-orca-skills-panel.md](../architecture/2026-12-26-orca-skills-panel.md)

## Context

The job is: find a skill, click it, and its call is in the input the user is typing in. ADR-0135, 0137 and 0138 each worked around one gap: Orca's public API does not say which tab is in front. So they guessed it, then asked the user, then only copied, and each time the panel grew: four tabs that show the same skills, a stack with its own order, a pill at the bottom, a second button that types only in workspaces with one terminal and no Chat, notices. A user had to learn the panel before it saved a paste.

Measured with Orca 1.4.322, Claude Code 2.1.358 and Codex 0.180.0 on macOS on 2026-12-26, in an Orca with its own profile:

| Question | Result |
|---|---|
| Which tab is in front? | `session.tabs.list`, the call Orca's own CLI makes, names the active tab of the workspace, its type, its terminal and whether that terminal is drawn as a Chat. The public answers (`terminal list --include-visual-layouts`, `terminal show`, `agent list`) are the same, field for field, in both of these views |
| Does it matter? | Yes. A terminal drawn as a Chat accepts `terminal send`, and the text lands in an input the user cannot see |
| Call typed after text the user wrote, twice in a row, with typing going on | Claude Code and Codex: added at the cursor, one space between, nothing lost |
| Can the keyboard go back to a Chat? | Yes. A plugin has no call for it, but when the pressed control is drawn anew the focus leaves the panel, and Orca gives the next key to the Chat (650 of 650) |
| Can the shortcut put the keyboard into the panel's search box? | No, with an HTML panel or a components one (0 of 5). `Input` takes no focus, `plugins.open` takes only the panel, and Orca has no list of its own a plugin could open |

## Decision

1. **One click, one result.** What is in front at the click decides:

   | In front | What a click does |
   |---|---|
   | An AI in a terminal | Types the call and one space at the cursor, never Enter, and focuses the terminal. Says nothing, as the text is there to see |
   | An Orca Chat, or a terminal drawn as one | Copies, gives the keyboard back, and the row says `Copied. Press ⌘V.` |
   | A page, a file, or anything unclear | Copies, and the row says `Copied` |
   | An AI that asks something, a menu or anything else sideby does not know as the AI's input, a shell | Copies, and the row says why nothing was typed |

   The call is always copied too, after the typing, so the click never waits for it. There is no target to pick, no stack and no notice outside the row. Several skills are several clicks, and they land in the order of the clicks. Two presses of one row within half a second, a double click to macOS, are one. As every click copies, a row whose call a later click replaced before it could be pasted says that instead of `Copied`.
2. **The tab in front comes from Orca's own client.** `mods/orca/src/front.mjs` loads `out/cli/runtime/client.js` from the running Orca and keeps it: the calls Orca's CLI makes, without starting it. Orca's client finds and holds its own token; sideby never reads it. These calls are not a public contract, which is why ADR-0137 refused them. Three things answer that: the public API cannot tell the case that does harm; the answer is never kept: it is asked at the click and again right before the keys, and when the user has gone to another tab, view or AI in between, or 2 seconds have passed, the call is only copied; and typing needs every field to be there and to say so. A field that is missing, new or contradicting, or a client that is gone, means copying (`frontOf`, with its table of cases in `worker.test.mjs`). There is no second way to guess from public answers. Orca runs plugins in Electron or, since a staged rollout seen in 1.4.323 (2026-12-26), in a runtime of its own; the first names its folder in `process.resourcesPath`, the second only in `ORCA_APP_RESOURCES_PATH`, so both are read, and a change here is tried in both (`experimentalBunAotRuntime` in Orca's settings turns the second on). When Orca shows a workspace but does not answer for its tabs, the Skills tab says that clicks only copy for now.
3. **sideby still decides the text and whether it may be typed.** The panel names a skill, never a text. The bridge (`skills.add`, `holdSkill` in `src/core/skill-send.ts`) builds the call from sideby's own list for that Account and folder, checks that the Host's input box is on the screen and nothing else takes the keys, and holds the terminal's lock, shared with follow-up skills and `sessions restart`, until the worker says what came of it (`skills.typed`, or 5 seconds). The input may hold text, as nothing is submitted. An answer that does not say whether it was typed is said to be unclear and is not tried again. Orca often gives no draft for either Host, so the screen decides: Claude Code's input has a line above and one below, a question has none below; under Codex's input nothing starts at the edge and no line names the esc key, while its menus, views and the shell it leaves do. Where Orca names no AI for a terminal, sideby's own listing counts only while that program still runs.
4. **A panel of its own, made of Orca's components.** "sideby Skills" is a second panel of the same plugin; the sessions panel keeps History and Running. From the top: a search box; the flow of the hint file, or without one the skills used most; the six installed last, which can be folded. Typing replaces all of that with one list over names, descriptions, flow steps and scenes. `Mod+Alt+K` opens it.
5. **Both forms on the row.** The row shows the call of the AI in front, or the usual one when none is known. When another AI writes it with another sign, a small grey `$` or `/` stands at the end of the row: it only copies that form, whatever is in front, says which (`Copied $deploy`), and gives the keyboard back like any click. So do `+N`, Hide and the other buttons.
6. **The plugin speaks Orca's language** (changed 2026-12-26; it followed config `panel.language` first, which put Chinese into an English Orca). It is a part of Orca's window, so it follows `orca.locale`; only where Orca gives none does it follow `panel.language`, else the system's. ADR-0138's guess from the text of the hint file is gone.
7. **What it shows at once.** Orca keeps the last list of each workspace, so the panel opens with its rows; the worker answers from memory, reads the folders again behind that, and sends a list only when it differs. Only the last request counts, so a slow folder cannot show in the workspace the user went on to, and a list without use counts never replaces one that is in their order. While the panel is visible it asks every 2 seconds which AI is in front (about 2 ms, no program started), as Orca sends no event for a change of tab.

Measured the same day with 128 skills, 20 to 25 times each and 75 times for Claude Code (median, worst):

| | Before | Now |
|---|---|---|
| Click to text in the terminal | about 240 ms, on a second button | 40, 113 ms (Claude Code; the next slowest 72); 49, 62 ms (Codex) |
| Click to keyboard back in the terminal | about 240 ms | 25, 99 ms; 26, 39 ms |
| Click to keyboard back in a Chat | not given back | 9, 11 ms |
| Shortcut to rows on the screen | 131, 146 ms | 105, 117 ms |
| Key in the search to the new list | | 22, 43 ms |
| Other workspace to its own list | | 30, 47 ms |

This changes how a click works in Orca, so it adds no CLI command: `sideby skills list` shows the same list, and an AI writes to a session with `sideby send`.

## Considered

- **An HTML panel, as before.** Its focus sits in a frame of its own: giving the keyboard back needs a detour through hiding and showing the panel, which can be seen, and it needs its own controls, themes and states (1,320 lines and 820 of CSS, against 390 and none). Orca's components cannot draw the thin line between step numbers. That is not worth a frame.
- **Pressing ⌘V for the user through the system.** It needs the Accessibility permission, and goes to whatever has the focus at that moment.
- **`orca agent send` to a Chat.** It submits, and drops what the user has written or attached.
- **The public `terminal.sendText`.** It needs one more permission for the plugin and still does not say how the terminal is drawn.
- **Guessing from public answers when Orca's client is missing.** They cannot exclude a terminal drawn as a Chat.
- **The second form as a button.** Orca draws every small button in its strongest colour, and one on each row was the loudest thing in the panel. A grey sign in a small list item is quiet; it has no tooltip, so the row says what was copied.
- **Keeping the cheat sheet as a view.** Its groups are the scenes of the same skills. Their names are found by the search.

## Limits

- In a Chat the user presses `⌘V`; Orca has no way to fill its input.
- After the shortcut the keyboard stays in the AI until the user clicks the search box.
- No arrow keys from the search box into the list: `Input` reports its text and Enter, and no other key. Enter takes the first match.
- Presses on different rows less than about 50 ms apart: Orca itself may drop one. The plugin never hears of it, so nothing is typed or copied and no row says so.
- A program that ends in the instant between the look and the keys leaves the call in the shell's line, never run. Killed from outside, Codex's old screen passes for its input for about 30 ms.
- Several skills in one message work where the Host takes them (Claude Code does); sideby adds them as written.
- A new Orca that changes these calls turns typing into copying until the plugin is updated.
- Seen but not solved: a trailing space the user typed cannot be read from the screen, so a call after it may stand behind two spaces. After sideby's own call at the end of the input's last line there is one; where that line cannot be told (Codex without a draft and without its model line), two.
- A draft is taken as proof of an input, without a look at the lines. Tried on 2026-12-26 with Orca 1.4.323: Claude Code 2.1.358 and Codex 0.180.0, text in the input, then Claude Code's model picker, history search and transcript, Codex's `/model`, `/theme`, `/status`, warnings and search, and a question (Claude Code) and permissions (both) that came while the text stood there (about 2,100 reads). Orca gave no draft while anything else took the keys. When Claude Code asks while its input holds text, the input keeps the keys and Orca says that it waits. A Host that kept a draft under an open menu would need the check of the lines as well.

## Consequences

- Orca counts a new panel as more access (tried with `orca plugin update` on 2026-12-26), so this update asks the user to approve the plugin once more. The permissions are the same as before.
- Typing needs a sideby and a plugin of this version. With an older one of either, a click copies and types nothing; a sideby without `skills.list` makes the panel say to update. **Try again** starts sideby anew, so an update needs no restart of Orca.

## Amendment, 2026-12-29: search by the whole query

Search compared the first word with a name and let it win: `review zzz` found `review`, and `commit push` put `commit` above `commit-push`. The description of a skill was not searched at all, so with a hint file, whose short line takes its place, a word only in the description found nothing.

Now every word has to match, and the whole query decides the order: the name itself, a name that starts with it, all words at the start of words in the name, its initials, all words anywhere in the name, then with scene and steps, then with the short line and note, last with the description. Space, `-`, `_` and `:` are the same.

Compared on a list of 118 skills with 1,158 pieces of names, 2,753 words, 199 hyphenated words and 2,546 word pairs from their texts, and on made-up lists:

- A description matched anywhere adds 7.5 rows to a search of 2 to 4 letters, from the start of a word 2.3. From the start of a word finds as many skills by their own words, so that is used.
- `codereview` for `code-review`: written as one word it finds all 96 names of several words, before none, and moves nothing. As a part of a name anywhere (`coder`) it put a worse match first in 5 of 2,725 word searches, so a part counts only from the start of a word and comes after everything else.
- Initials (`cr`) find all 96, before 3. At the end of the list they stood behind every name with those letters inside a word, at worst at place 44. Between the starts of words and the insides of words 95 of 96 are in the first three, at worst at place 4, and no name that starts a word with the query is below them. In one search of the 96, `it`, they stand above a text that has the query as a word.
- A name with the query inside a word (`gate` in `delegate`) stood above one with it as a word in 79 of 717 searches by the start of a name's word, now in none.
- One slip in a word of 5 letters or more, looked for only where nothing fits: of 1,392 words of names with a letter missing or two swapped it finds 1,312, before 8; nearly all the others have only 4 letters left. Of 2,553 dictionary words that are in no text of a skill it answers 16 with a name that looks alike.
