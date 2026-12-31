# ADR-0168: Insert a skill directly when Orca offers `chat.insertInput`, and otherwise keep the Chat set across focus changes without Tab

Date: 2026-12-30. Status: accepted. Amends ADR-0162, ADR-0160 decision 4, ADR-0135 (`agy` manual skills) and ADR-0143. Clicks into a terminal stay as they were.

## Context

ADR-0162 copied consecutive clicks in an Orca Chat without a trailing space, asked the user to paste and press Tab, cleared the set on panel `blur`, and did not let a second click remove a skill. Four things broke in daily use, measured and verified on 2026-12-30 with Orca 1.4.323, Claude Code 2.1.358, Codex 0.180.0 and Antigravity CLI 1.6.5 on macOS:

| Question | Result |
|---|---|
| What does pasting `/s1 /s2 /s3` (no trailing space) do in an Orca Chat? | Orca's paste handler checks autocomplete only at the caret, so `SKILLS` opens only on `/s3` and blocks half the Chat; `/s1` and `/s2` stay plain text, and Enter is swallowed by the open menu until Tab is pressed |
| Does Orca send chosen skill labels (`body.skills`) to every Host? | Only to Codex (`UserInput::Skill`). For Claude Code and Antigravity ACP, `orcad-server` sends only the text blocks and drops `body.skills` |
| What happens to 3 manual-only (`disable-model-invocation: true`) skills sent as `/s1 /s2 /s3 ` (with a trailing space, no Tab)? | Codex loads all 3 anywhere in the message (` $s1 $s2 $s3 `). Antigravity ACP (`slashcmd.ParseLeading`) loads all 3 when they stand at the start of the message, label or not, and loads 0 when prose stands before them. Claude Code expands only `/s1` at character 0 and hides `2..N` from its `Skill` tool (`1 of 3` loaded); when `2..N` carry their `SKILL.md` path (`/s1 /s2 (~/…/s2/SKILL.md) `), Claude Code reads and follows all 3 |
| Does Antigravity CLI 1.6.5 honour `disable-model-invocation: true` in `SKILL.md`? | Yes: skills with `disable-model-invocation: true` are omitted from `<skills>` until called, whereas `skill-hosts.ts` still carried `honours.manual: false` from 1.6.4 and showed a false "Antigravity CLI still sees it" notice |
| What happens when `blur` ends the set? | Looking at the Chat, copying an error from another window or clicking the input wipes the `✓ 1..N` marks; clicking one more skill overwrites the earlier picks, and a misclicked middle skill cannot be removed without **Start over** |
| What public API is coming in Orca? | Host API `chat.insertInput({ skill })` (proposed for Orca 1.4.328+ behind `chat:input`, panel/editor surface with a frame gesture gate). Orca 1.4.323 rejects `"chat:input"` in `orca-plugin.json` during manifest validation, exposes `orca.host.has('chat.insertInput') === false` in frames, and while a cold first pick waits up to 2 s for the Chat's skill list, an unguarded warm second pick can commit ahead of it |

Driving Orca's UI through `orca computer` or private `RuntimeClient` calls remains off-limits for the catalog plugin (ADR-0160, [issue 55](https://github.com/Adonis0123/sideby/issues/55)).

## Decision

1. **Use `orca.host.call('chat.insertInput', { skill })` from the panel frame whenever `orca.host.has('chat.insertInput')` reports it.** `orca-plugin.json` keeps its existing five capabilities until `engines.orca` reaches a release that validates `chat:input` and promotes the method off `proposed`. When `front.chat` is true and `chat.insertInput` is available, a click (or Enter in search) calls it synchronously inside the user gesture, holds off overlapping clicks while a cold insertion is still awaiting Orca's list (`Inserting the previous skill. Click again.`) so a warm second click never lands before a cold first one, focuses the Chat's input without showing copy chrome or badges, and tells the worker (`inserted: true`) so the single call is still mirrored to the clipboard in the background and any earlier set is cleared. On `not_permitted`, `capability_denied` or `unknown_method`, the panel turns direct insertion off for that load and falls through to copying on the same click; on `unavailable` or `action_failed` (split ambiguity, question card, or an unlisted skill), that click falls through to copying while direct insertion stays active for later clicks.
2. **Keep the Chat's picked set across `blur`; toggle on a second click, re-copy on demand, and clear when the Chat starts a turn.** While copying is used in a Chat, leaving the panel window (`blur`) no longer clears the set. The set belongs to the active Chat (`[place, tabId, family, sessionId, pane]`):
   - Clicking an unpicked row appends it and copies the whole set; clicking a picked row (after the 500 ms double-click guard) removes that skill, renumbers the remaining rows and updates the clipboard (removing the last one clears the set without writing an empty string to the clipboard).
   - Rows act on `click` (ignoring non-collapsed text selections) rather than `pointerdown`, so scrolling or selecting description text never overwrites the clipboard.
   - When one or more skills are picked, the bottom bar offers **Copy** (re-copying the set after the user copied something else) and **Clear** (also `Escape` when search and manual previews are closed).
   - The set resets automatically when another Chat, workspace or terminal is used, when an unsent `+ New Chat` gets its `sessionId` after its first message, or when `agent.status.changed` transitions that Chat to `working` (a set started while the Chat was already `working` waits for that turn to finish and clears when the *next* turn starts).
3. **End every copied Chat text with a trailing space, without asking for Tab.** Pasting `/s1 /s2 ` or ` $s1 $s2 ` no longer opens Orca's `SKILLS` dropdown over the Chat or swallows Enter, and words typed or pasted after it stay separate without Tab. For non-Codex Chats (where leading `/name` is required by Claude Code and Antigravity ACP), the bottom bar reminds the user to paste at the very start of the message when text is already there.
4. **Include the `SKILL.md` path for hidden `2..N` skills in a Claude Code Chat.** When two or more skills are copied for a Claude Code Chat, any skill after the first that Claude Code hides (`hides.claude === true`, from `disable-model-invocation: true` or `sideby skills manual`) is formatted as `/name (~/…/SKILL.md)` from sideby's own validated skill list, while the first skill stays `/first` at character 0 (and becomes bare `/name` if unpicking moves it to position 0). Codex and Antigravity CLI keep bare calls.
5. **Mark `honours.manual: true` for Antigravity CLI.** `src/families/skill-hosts.ts` sets `honours.manual: true` for `agy` (tried with Antigravity CLI 1.6.5 on 2026-12-30), so skills whose `SKILL.md` sets `disable-model-invocation: true` report `hides.agy: true` and no longer show a false warning in Orca or the Panel, while user-moved `manualSkills` still truthfully report `hides.agy: false`.

## Considered

- **Adding `{"kind": "chat:input"}` to `mods/orca/orca-plugin.json` now.** Tried with `orca plugin validate` on Orca 1.4.323 on 2026-12-30: validation fails with an unknown capability error and prevents loading the plugin on current Orca releases.
- **Driving Orca's Chat input from `sideby orca-bridge` through `orca computer`.** Violates the directory boundary of ADR-0160 and issue 55 by performing undeclared UI automation behind a catalog plugin click.
- **Keeping `TAB_TAKES` without a trailing space for single-skill Chat copies.** Still pops the menu over the Chat, swallows Enter until Tab is pressed, and changes nothing that `orcad-server` sends to Claude Code or Antigravity ACP.

## Limits

- Until Orca ships `chat.insertInput` as a stable Host API and `mods/orca/orca-plugin.json` declares `chat:input`, clicks in an Orca Chat still require one `⌘V` / `Ctrl+V` paste (now without Tab).
- When `chat.insertInput` is used in a Claude Code Chat with two or more manual-only skills, Orca's own `orcad-server` still needs to pass `body.skills` (or Claude Code to expand non-initial pills) for pills `2..N` to load without paths.
- In Claude Code and Antigravity ACP Chats, pasted calls must still stand at the start of the message; text typed before `/name` prevents both Hosts from expanding leading slash skills, and a single skill whose name matches a built-in Chat command such as `/clear` needs prompt text after `/clear ` before pressing Enter because Orca trims trailing spaces on send.
