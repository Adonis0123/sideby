# ADR-0108: A repository's collapse list lists any skill less in its sessions, for Claude Code and Codex

Date: 2026-12-03 · Status: accepted

## Context

ADR-0107 takes the skills a repository ships outside `keep` out of the AI's list. In a large repository that is not enough: the user's own skills and the skills of a Skill Scope (ADR-0106) are listed in full in every session there too, although many are rarely used in that repository. A user wants to keep only the key skills listed in one repository: some others by name only, some only through `/<name>`, some not at all. The same skills stay as they are in other repositories.

What each Host offers:

- Claude Code 2.1.335: `skillOverrides` takes `name-only`, `user-invocable-only` and `off` for any skill name, the user's own included (ADR-0107; on 2026-12-03 `name-only` on a user's own skill listed its name without the description).
- Codex 0.173.0: `skills.config` has `enabled` only (ADR-0106). A user's own skill turned off there cannot be found by name any more, so `name-only` has no fair equivalent.
- Grok Build, Antigravity CLI, pi: no per-session switch (ADR-0106). Hermes Agent is not a Host sideby starts.

Options considered:

- A new config key next to `repoSkills`. Rejected: it would repeat the entry's root, its Project rule and its worktree rule, and a second session part would replace the first (ADR-0107).
- Put the skills in `keep` with modes. Rejected: `keep` is what a skill manager computes from use; a hand-written list would be overwritten.
- An optional `collapse` map on each `repoSkills` entry, merged into the one part. Chosen.

## Decision

1. Each `repoSkills` entry takes an optional `collapse: { "<skill>": "name-only" | "user-invocable-only" | "off" }`. Names follow the skill name rule; any skill may be named, including one in `keep`. Not set: nothing changes.
2. Same sessions, same Project rule and same failure rule as ADR-0107: when the entry's skill folders cannot be read, neither the on-demand skills nor the collapse list are added.
3. Where a Skill Scope's `off`, the entry's `others` and its `collapse` name one skill, the strictest mode wins: `off`, then `user-invocable-only`, then `name-only`. A collapse mode therefore overrides `keep`, and never loosens a scope's `off`.
4. Claude Code gets every resulting mode in the one `skillOverrides` (ADR-0106 §5). Codex gets `enabled=false` for every resulting skill except a `name-only` one the session's checkout does not ship: that one stays listed in Codex, since turning it off would hide a skill the user only wanted shorter. A skill the checkout ships keeps ADR-0107's rule (`enabled=false` whatever the mode). With nothing left for Codex, sideby adds no `-c`.
5. sideby reads no Host directory (ADR-0106 §7), so it does not know the user's own `skillOverrides` in `settings.json`; for a skill named in both, the `--settings` layer's value is the one Claude Code uses.
6. sideby does not know which checkouts belong to one repository. A tool that writes the config (a skill manager) gives each main checkout its own entry; to treat several clones of one remote as one project, it writes the same `keep`, `others` and `collapse` into each of their entries.
7. `sideby skills --json` adds `collapse` and `keptCollapsed` (how many kept skills the list names) to each `repoSkills[]` entry, `collapse` to `dir.repo`, and `dir.overrides` and `dir.codexOff[]` (what Claude Code and Codex get in that folder). The Panel's line for each root shows "N kept · M on demand · K collapsed", N without the kept skills collapsed, and one note on what a collapse list does and how Codex differs.

## Consequences

- In a repository with a collapse list, Claude Code sessions sideby starts list the named skills shorter or not at all; other repositories are unchanged.
- Codex lists more than Claude Code there: the user's own name-only skills stay in full. A skill named `user-invocable-only` cannot be run by name in Codex.
- A misspelt name changes nothing in either Host; sideby does not check names against skill folders it does not read.
- Grok Build, Antigravity CLI and pi list every skill as before, and so does Hermes Agent, which sideby does not start.
