# ADR-0177: A skill runs wherever its name stands in a Chat, and a copy holds only the name

Date: 2027-01-02 · Status: accepted. Supersedes ADR-0168 decision 4 and the path in ADR-0169 decision 3. Amends ADR-0039 (the mod adds a note beside a prompt), ADR-0173 (what a Chat copy looks up) and ADR-0089 (a second named entry in Antigravity CLI's hooks file).

## Context

A skill the AI does not see, clicked while an Orca Chat was in front, was copied as `/name (~/…/name/SKILL.md) `. The path made the skill run behind other text. It also stood in the user's message as text they had not written, and looked like a fault. ADR-0169 said that this was not tried for Antigravity CLI, and weighed only that a path makes a message longer.

Tried on 2027-01-02 on macOS with a throwaway skill that has `disable-model-invocation: true` and makes the AI say a code word. The name stood behind other text, and the user's own rules were left out:

| How the message got there | What was sent | Skill ran |
| --- | --- | --- |
| Claude Code 2.1.358 in a terminal | `/name` | 3 of 3: Claude Code adds a note of its own (`skill_mention`) |
| Claude Code 2.1.358 over stream-json, as a Chat does | `/name` | 0 of 5 |
| The same | `/name (path)` | 3 of 3 |
| The same, with a note from a mod's `prompt.submit` `context` | `/name` | 3 of 3, and the note is not in what the Host sends back |
| Antigravity CLI 1.6.7 over `agy acp` | `/name` | 0 of 4 |
| The same | `/name (path)` | 3 of 3 |
| The same, with a note from a `PreInvocation` hook | `/name` | 3 of 3; a Chat already open takes the hook too, 2 of 2 |
| Orca 1.4.328, a Claude and an Antigravity Chat that Orca starts through sideby: pasted, typed, picked from Orca's list | `/name` | Every one, pasted with both plugin runtimes; two skills in one message both ran, and a name only talked about did not |

So the gap is not in what is copied. A name the user types, or picks from Orca's own list, has it as well: Orca hands the picked skill only to Codex.

## Decision

1. **A copy for a Chat is the call and nothing else.** No path, and no folder is read again for it.
2. **sideby tells the AI beside the message**, which stays as the user wrote it. The note says which skill was named and not to run it when it is only mentioned.
   - **Claude Code**: sideby's mod, which sideby loads into every session it starts, also a Chat's. It looks only at names Claude Code itself lists as a user's or a plugin's. In a terminal it says nothing, as Claude Code does it there. The AI then runs the skill with its own tool. That tool refuses a skill only the user may call where the message starts with another skill, or where no space stands around the name, as in `用/name。`. There the note names its file.
   - **Antigravity CLI**: a hook, `sideby skill-hook agy PreInvocation`. It looks for `<name>/SKILL.md` in the folders that CLI reads, once per turn, and names the file; a skill turned off in the CLI's `skills.json` stays off. It opens no skill, keeps and logs nothing, and any problem means no note. Antigravity CLI starts it before each call to the model in every session on the computer, about 30 ms each on an Apple silicon Mac.
3. **The hook is the user's choice.** `agy` takes hooks only from `~/.gemini/config/hooks.json`, so `sideby skills anywhere setup agy`, the Panel's Skills page and the Skills tab in Orca show the change, add one named entry after a yes, and take it out again. The entry goes in and out as text, so the rest of the file stays byte for byte; this also holds for `unattended setup agy`. The Accounts sideby makes for that CLI share the file, so one setup serves them all.
4. **A name may touch the words around it**, since Chinese is written without spaces. A path, a link or a tag is no name.
5. **Where the note cannot come, the row says so**: "Copied. Paste at start of message.", which both AIs run by themselves. `skills.list` of the bridge says per AI whether it comes (`anywhere`). For Antigravity CLI that is the entry, and `sideby` on `PATH`. For Claude Code it is a mark `sideby run` leaves when Orca starts a Chat through it, good for 30 days: Orca does not say how it starts a Chat, and a new one has no process to look at.

## Considered

- **Keep the path until Orca hides it.** [Orca pull request 92349](https://github.com/stablyai/orca/pull/92349) draws a pasted `/name (path)` as a label. It is not merged, and a typed name stays broken.
- **Copy the bare name and add nothing.** The skill then silently does not run.
- **Change the message on its way** in the relay of ADR-0166. It is not beside a Chat that has its Account, and the changed text comes back in the history.
- **A `UserPromptSubmit` hook in `settings.json` for Claude Code.** It writes into a Host directory for what the mod does without.
- **A standing rule for the AI to look for unlisted skills.** It costs room in every session and lives in the user's own rules.

## Limits

- A Claude Chat that Orca starts without sideby, or with the config `claudeMod` off, gets no note. The row then says to put the skill first.
- The mark is left just before Claude Code starts, also when that start then fails, and can be up to 30 days old, so after Orca was set to start Claude Code another way the hint is missing until then.
- An Antigravity CLI started with a `--gemini-dir` of the user's own reads the hooks file there, which sideby does not write.
- The Antigravity hook finds a skill by the name of its folder. One whose `name` differs is not found.
- A hooks file sideby makes has a layout of its own, and teardown deletes the file only when exactly that is left, so no record of it is kept. One made by `unattended setup agy` before this version, or saved anew by another program, is left as an empty `{}`. An empty file with just that layout is refused before setup.
- A file that names the entry twice is refused, for setup and teardown.
- The note is a request to the AI, as the path was.
