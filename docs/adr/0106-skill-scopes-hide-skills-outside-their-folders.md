# ADR-0106: Skill Scopes hide skills outside their folders, per session, for Claude Code and Codex

Date: 2026-12-03 · Status: accepted

## Context

A user installs skills once, for every Host. Some of them belong to some projects only: the skills of an employer's internal tools, of one client, of one monorepo. Every session still lists them. In other projects they take room in the skill list the Host sends with every turn, and the model can pick one where it makes no sense.

Turning a skill off for good in a Host's user settings hides it everywhere, the projects it belongs to included. What the user wants is the opposite rule: visible in the projects under some folders, hidden elsewhere. A worktree of such a project often lives outside those folders (an orchestrator's worktree folder), and still belongs to it.

What each Host offers, and where that comes from:

- Claude Code 2.1.335 (tried on 2026-12-03): `skillOverrides: { "<skill>": "off" }` in a `--settings` file hides the skill for that session. Between a project's `settings.json` and `settings.local.json`, `skillOverrides` merge skill by skill; how the `--settings` value meets the user's own `settings.json` value was not tried. Claude Code takes one `--settings`, and sideby already writes one per session for its hooks (`core/session-hooks.ts`); a second one from a plugin would replace it.
- Codex 0.173.0 (tried on 2026-12-03, and read in its source): `-c 'skills.config=[{name="<skill>",enabled=false}]'` hides the skill for that session. Codex reads `skills.config` from its user layer (`config.toml`) and its session layer (`-c`) rule by rule, a later rule replacing only an earlier one with the same selector (`skill_config_rules_from_stack` in `codex-rs/config/src/skills_config.rs`, tag `rust-v0.173.0`), so the user's own entries stay. Two `-c` for the same key do replace each other.
- Grok Build (tried on 2026-12-03 with the version installed that day, 1.0.100): skills are switched only in the user-level `~/.grok/config.toml`; a project file or an environment variable does not change them.
- Antigravity CLI 1.5.22 (from its documentation): a workspace cannot filter the user's skills, and no launch argument hides one.
- pi 1.7.0: not checked; sideby knows no per-session switch for it.

Options considered:

- Hide the skills in each Host's user settings, and turn them on in each project's own settings. Rejected: it writes into every project, and a worktree outside the folders gets nothing.
- A Plugin's `launch.before` adds its own `--settings`. Rejected: it pushes out sideby's own (Unattended Mode, Network Guard, Progress Reminders, Shared Project Memory).
- Built into sideby's Launch, judged per session from the folder it starts in. Chosen.

## Decision

1. Config `skillScopes`: a list of `{ name, paths, skills }`. `paths` are absolute or start with `~/`; skill names are what the Host lists (`deploy`, `my-plugin:review`). Not set: nothing changes.
2. Only for a session `rt.prepareLaunch` prepares (`command === 'run'`: `sideby run`, Aliases, Pick Commands, `sideby next`, Auto Handoff hops, AI Tasks, and a resume Resume Routing sends to the non-main Account holding the session), headless runs included. A sign-in, a resume sideby hands to the Host unchanged (a session of the main account, or one whose account sideby cannot tell) and sessions sideby does not start keep every skill.
3. The session's Project is found the way Carried Trust finds it (ADR-0078, `trustRoot`): from `.git` files only, never by running `git`; a linked worktree counts as its main checkout. Codex's `-C`/`--cd` names the folder instead of the one sideby runs in, since orchestrators start Codex workers that way: in every form its parser takes (`-C d`, `-Cd`, `-C=d`, `--cd d`, `--cd=d`), the last one before `--`, so a subcommand's own wins as in Codex 0.173.0. Only a Project inside a git checkout can hide skills: outside any repository, or where sideby cannot tell (a submodule, a separate git folder), every skill stays visible.
4. A scope holds the Project when the Project's real path is one of its paths or lies under one, by whole path segments. Each path is compared by its real path, `~` taken as the home folder and links resolved before `..` (`/tmp/..` is `/private` where `/tmp` leads to `/private/tmp`); a path that does not exist holds no Project. A skill listed by a scope that holds the Project stays visible, even when another scope lists it too; every other listed skill is hidden. The hidden list is sorted and has no repeats.
5. Claude Code: the hidden skills go as `skillOverrides` `"off"` into sideby's one `--settings` file for the session (next to the hooks, Shared Project Memory's `autoMemoryDirectory` and Auto Handoff's merged file; named with a hash of the list). Codex: one `-c skills.config=[{name=…,enabled=false},…]` before the first `--`. Other Families get nothing.
6. A user's own `--settings` (Claude) or override of `skills.config` or `skills` (Codex: `-c` or `--config`, in every form, the key being what comes before the first `=`, trimmed, as `config_override.rs` reads it), from the command line or configured arguments, gets no second one: the Launch hides nothing and its notice says so once, like Unattended Mode and Shared Project Memory.
7. It writes nothing into a Host directory and reads none: only the config and the `.git` files of the folder's checkout.
8. Like every user-facing feature it lands in the Panel (Settings › Skill scopes, read-only, with "Ask your AI"), a command (`sideby skills [--dir <path>] --json`, the scopes and what a session in a folder hides; changes through `sideby config set skillScopes`), and the shipped skill.

## Consequences

- A Claude Code or Codex session sideby starts in another project no longer lists those skills; one started in their projects, or in a worktree of one, does.
- Failure leaves skills visible, never hidden in a project that needs them: a session started without sideby, a folder sideby cannot tell, a resume handed to the Host unchanged.
- Grok Build, Antigravity CLI and pi show every skill. A user who wants them hidden there turns them off in that Host's own settings, everywhere. Re-check when those Hosts add a per-session or per-project switch.
- `sideby config set skillScopes` replaces the whole list; a tool that keeps its own list (a skill manager) sets the whole list each time.

Architecture snapshot (Skill list, skm side and sideby side): https://github.com/Adonis0123/skills-manager/blob/main/docs/architecture/2026-12-03-skill-scopes.md
