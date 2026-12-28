# ADR-0135: Show which skill fits what the user is doing, where they type

Date: 2026-12-25. Status: accepted; the Orca view (§3, §4, §7, and where §8 puts the shortcut) is replaced by ADR-0139. Extends ADR-0106, ADR-0107, ADR-0120 (Skill Scopes, `repoSkills`). Amends ADR-0129 ("no new user-facing CLI command").

## Context

A user with many skills forgets them at the moment they would help. The names do not say when to use them, each Host reads other folders and calls a skill in another way, and a list elsewhere costs a switch of window, a copy and a paste. A skill added last week and never called might as well not be there.

Where each Host looks, checked on 2026-12-25:

| Host | User folders | Project folders | Call | Evidence |
|---|---|---|---|---|
| Claude Code 2.1.356 | `<account>/skills` | `.claude/skills` from the folder up to the repository root | `/name` | [documentation](https://code.claude.com/docs/en/skills); a session does not list skills that are only in `~/.agents/skills` |
| Codex 0.180.0 | `<CODEX_HOME>/skills`, `~/.agents/skills` | `.agents/skills`, `.codex/skills`, up to the root | `$name` | `codex app-server` `skills/list` in a throwaway HOME; the documentation for `$` |
| Grok Build 2.0.25 | `<GROK_HOME>/skills`, `~/.agents/skills`, `~/.claude/skills`, `~/.cursor/skills` | the same four names, in a trusted folder | `/name` | `grok inspect --json` in a throwaway HOME; its bundled guide |
| pi 1.8.0 | `<agent dir>/skills`, `~/.agents/skills` | `.pi/skills` in the folder; `.agents/skills` up to the root | `/skill:name` | its shipped documentation and source; not run |
| Antigravity CLI 1.6.4 | `~/.gemini/config/skills`, `<data folder>/skills`, `~/.gemini/skills`, `~/.agents/skills` | `.agents/skills` up to the root | `/name` | the commands `agy acp` offers in a throwaway HOME, main and second data folder |

## Decision

1. **One list, Host by Host.** `sideby skills list`, a Skills page in the Panel and a Skills view in the Orca plugin show the same rows: name, when to use it, what to type in each Host, and why a Host does not take it. The folders are one table, `src/families/skill-hosts.ts`; a Family without a row is said to be unknown, never guessed. What Skill Scopes, `repoSkills` and an Antigravity `exclude` list turn off is marked, not left out.
2. **An optional hint file.** `<config dir>/skill-hints.json`, which any tool or the user may write and sideby only reads:

   ```json
   {
     "schemaVersion": 1,
     "skills": {
       "deploy": {
         "when": "When a change is merged and should go to staging",
         "say": "/deploy the shop app",
         "note": "Asks before it touches production",
         "installedAt": "2026-01-31",
         "scene": "Ship",
         "moments": ["turn-finished"]
       }
     }
   }
   ```

   Every key is optional and an unknown key or value is skipped. Without the file a row shows the skill's own description. A file over 1 MB or of another shape is not used, and the list says so.
   Three more optional keys hold how the user works, in display order: `flow` (`[{ branch, steps: [{ step, nodes: [{ label, scene?, skills }] }] }]`), `flowIntro`, and `scenes` (`[{ name, skills, note? }]`). Names sideby does not find are dropped, then nodes, steps, branches and scenes left with none. A `flow` of another shape gives no flow and spoils nothing else. Whether a skill starts by itself is read from its SKILL.md, never from this file.
3. **The situation is the entry, not the name.** The Orca Skills view shows, from the top: a search and a segment (All, Flow, Cheat sheet, New); the flow, a card per branch with numbered steps and one line per node, where a click anywhere on the line copies its skill (of several, the one the user calls most; `+N` shows the rest); the six skills added last; the cheat sheet, a row per scene; and the skills in neither. Without `flow` and `scenes` it shows the last added ones and one list, the most used first.
4. **One click adds it to the chat in front.** The view names that chat at the top. A click puts the call its AI takes and one space into the input of that chat's own Orca terminal, without Enter, and gives the keyboard back to the terminal: the user reads it, goes on typing and submits. The chat is the one listed session among the terminals in front of the workspace in focus (`workspace.readContext`, `orca terminal list --include-visual-layouts`); with two of them side by side, or an Orca Chat in the same workspace, ADR-0137 decides. It is read again when the pointer enters the view and at the click; the call goes to the chat in front at that moment, and the notice names it (first a click after a change of chat added nothing and asked for a second one, which read as a button that does not work). Examples from the hint file are neither shown nor added there (tried on 2026-12-25): they were written for another project, so the user had to delete what the click typed. A row has no button of its own while a chat is in front: an **Add** on hover repeated what the row does, and a copy icon alone made the row look like a copy (both tried on 2026-12-25). Pointing at a row lights up the name of the chat it goes to, and Alt with a click copies. The rules of ADR-0136 hold (own process, own terminal, lock, a text built from sideby's list) except two: it may be working and its input may hold a text, as nothing is submitted. A chat that asks something, or whose input is not recognised, gets nothing, since a letter could answer. Whenever nothing was typed the call is copied and the reason said; an unclear answer is said to be unclear and neither typed again nor copied. Without a chat in front a click copies `/name`, or Codex's `$name`, each only where a Host here takes it. Tried on 2026-12-25 with Claude Code 2.1.356, Codex 0.180.0 and Antigravity CLI 1.6.4 in Orca 1.4.322: the call was in the input after about 0.25 s, and Enter ran the skill in Claude Code and Codex.
5. **Tried first and removed.** A list grouped by scene with filters and a "not tried yet" mark; then one flat list by use, which typed the skill into a session picked beforehand. Both started from the skill's name, and a user who knows what they are doing now does not start there. Picking a target cost more than the paste it saved, and a wrong target typed into the wrong session. Sending from the session's own row is ADR-0136.
6. **Nothing is cached on disk.** Every folder and header is read again for each list. The use counts are kept by session in the bridge's memory (names and numbers).
7. **When it reads.** The list: when the Skills view opens, when the pointer or the focus comes back to the open view, and on Refresh; at most once every 2 seconds. There is no timer. A list costs about 15 ms in the warm bridge; the first use counts about 100 ms, in slices of 8 ms.
8. **A shortcut.** (No default one since ADR-0158.) The plugin adds the command "sideby: Find a skill" with `Mod+Alt+K`: it opens the panel on Skills with the search box in focus. Orca has had shortcuts for plugin commands since 1.4.160.

## Considered

- Typing into the tab in front, as first judged. No single signal of Orca 1.4.318 does that (its source, and tried on 2026-12-25 on macOS):
  - The plugin API: `workspace.readContext` and `workspace.changed` name the workspace in focus and its terminals, and the contract says there is no "active terminal"; `agents.list` rows have no focus field.
  - `orca terminal show` without a handle: right after `orca terminal switch` to another terminal it still answered with the first one of `orca terminal list`.
  - `activeTabId` in `orca terminal list --include-visual-layouts`: it lists terminal tabs only and falls back to the first one when a chat, a browser or a file is in front, with nothing to tell the two cases apart; with several tab groups it does not say which has the focus.

  Taken up again the same day at the user's request: the workspace in focus and `activeTabId` together name the right terminal whenever a terminal is in front. What stays open is a page or a file in front (a chat is ADR-0137), where the first terminal of the workspace may be named. The name is on screen before the click, nothing is submitted, and Orca shows the terminal the text went to.

  A wrong guess types into a session the user is not thinking of.
- A second Orca plugin: one more install, approval and bridge for the same panel.
- A cache keyed by the times of the folders: an edit inside a SKILL.md does not change the time of its folder, so the list would show old text to save a few milliseconds.
- Use counts in a file: a first count over the whole index is fast enough, and a file would be one more record of what a user did.
- Asking each Host for its own list (`skills/list`, `grok inspect`): exact, but it starts a Host for each list, and two of the five have no such answer.
- Suggesting from uncommitted changes: it needs `git` in the user's folder at each turn.

## Limits

- Folders are read one level deep; Codex and Grok also find nested ones. Skills of plugins and those built into a Host are not listed.
- Not read: Grok's `[skills]` table, a user's own Codex `skills.config`, a user's own Claude `skillOverrides`, and `entries` or `inherits` of an Antigravity `skills.json`.
- Skill Scopes and `repoSkills` count only in sessions sideby starts; the list shows them for every session in the folder.

## Consequences

- A new command and a new shortcut are more access in Orca's eyes: the first update to this version asks the user to approve the plugin again (ADR-0119 shows the command). Capabilities stay the same.
- The plugin needs a sideby of this version. With an older one the Skills view says to update.
