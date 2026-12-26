# ADR-0143: Skills only you call

Date: 2026-12-26. Status: accepted. Extends ADR-0106, ADR-0107, ADR-0108 and ADR-0120 (what a session sideby starts gets) and ADR-0135 (the skill list).

## Context

Since ADR-0139 a click puts a skill's call where the user types, so there are skills a user only ever calls by hand. The AI does not need those: in its list they take room in every session, and it may pick one by mistake. A skill's author can say so in its SKILL.md (`disable-model-invocation: true`), but a user cannot for a skill someone else maintains, and sideby edits no SKILL.md.

Tried on 2026-12-26 in a throwaway HOME, with a made-up key and a server on the same computer that kept each request:

| Host | Setting | In the AI's list | The user's call |
| --- | --- | --- | --- |
| Claude Code 2.1.358 (`-p`) | none | yes | `/name` sends the skill |
| | `skillOverrides: { <folder>: "user-invocable-only" }` | no | `/name` sends the skill |
| | the same, keyed by the header's `name` where the folder is called otherwise | yes: no effect | |
| | the same for a skill that does not exist | no effect, no error | |
| Codex 0.180.0 (`exec`) | none | yes | `$name` sends the skill |
| | `skills.config=[{name,enabled=false}]` | no | `$name` sends only the text: the skill is off for the user too |
| | `allow_implicit_invocation` or `policy` in that entry | refused as an unknown field | |

Grok Build 2.0.25 documents only `disabled` and `ignore` in its own `config.toml`: both take the skill from the user too, or hide it whole. sideby has no session option for Grok Build or pi, and Antigravity CLI's `exclude` file turns a skill off. pi and Antigravity CLI were not tried for this.

## Decision

1. **Config `manualSkills`** is a list of skill names, as `sideby skills list` shows them. It holds in every folder, git or not.
2. **Claude Code** sessions sideby starts get each one as `user-invocable-only` in the `skillOverrides` of sideby's one `--settings` file (ADR-0106). The names are looked up in the folders that session reads and passed as folder names; one that is not there is left out.
3. **A Host that cannot hide a skill and still let the user call it keeps it listed**: Codex and Antigravity CLI get nothing for a manual skill. This is the exception ADR-0108 made for name-only. The click is the point of the feature, so losing it is worse than a listed name.
4. **The strictest mode still wins** where a Skill Scope, `others` or `collapse` names the same skill, and those lists still turn it off in Codex.
5. **The list tells the truth per Host.** `skills list --json` adds `manualBy` (`own`, which wins, or `user`) and, for each Host that loads the skill, `hides`. `manual` keeps its meaning, the SKILL.md header. `why` gains `manual`.
6. **`sideby skills manual [<name>...] [--off]`** shows the list and changes it, with a preview (exit 10). The undo is the same change the other way. It refuses a name that is not there, `--off` for a skill whose own header makes it manual, and a skill only the AI may call, which nobody could use then.

## Considered

- `enabled=false` in Codex as for `others` (ADR-0107): there the user asked for fewer skills in one repository; here for one to click.
- Writing `disable-model-invocation` into the SKILL.md: it changes someone else's file and is lost with the next update.
- Keeping folder names in the config: a user knows the name the list shows.

## Limits

- Only sessions sideby starts, from the next one on. One given its own `--settings` shows them to the AI, and the launch says so.
- Skills a plugin or Claude Code itself brings are not in the skill list, so they cannot be chosen.
