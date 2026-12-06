# ADR-0107: Repository skills on demand, per session, for Claude Code and Codex

Date: 2026-12-03 · Status: accepted

## Context

A repository can ship its own skills in `.claude/skills` or `.agents/skills`. A large repository may ship dozens, most of which one user never needs. Every session in that repository still lists all of them: they take room in the skill list the Host sends with every turn, and the model can pick one that does not fit.

Skill Scopes (ADR-0106) do not help here: they hide skills outside some folders, and these skills belong to the repository they ship in. The user cannot tell ahead of time which of them they will want later, so turning some off for good is wrong too. What fits is a layer: the skills the user keeps stay listed, the rest leave the model's list but stay reachable when needed. Which skills a user keeps is best decided by a tool that sees their use (a skill manager), so sideby takes the list as config and does not count use itself.

What each Host offers:

- Claude Code 2.1.335 (its settings schema, read on 2026-12-03): `skillOverrides` takes `on`, `name-only` ("lists the skill without its description"), `user-invocable-only` ("hides it from the model but keeps /name") and `off` ("hides it from both"), keyed by skill name. On 2026-12-03, `user-invocable-only` was tried on a skill a repository ships and applied by its name, and `name-only` on a user's own skill listed its name without the description.
- Codex 0.173.0: `skills.config` has `enabled` only, nothing between listed and off (ADR-0106).
- Grok Build, Antigravity CLI, pi: no per-session switch (ADR-0106).

Options considered:

- A second session part next to Skill Scopes. Rejected: sideby merges the parts' settings shallowly, so a second `skillOverrides` would replace the first, and a second `-c skills.config` replaces the first in Codex.
- Read each skill's `SKILL.md` to decide. Rejected: the list comes from config; reading folder names is enough and stays fast at every Launch.
- One part with both lists, a scope's `off` winning. Chosen.

## Decision

1. Config `repoSkills`: a list of `{ root, keep, others? }`. `root` is a git repository's main checkout, absolute or starting with `~/`; `keep` lists skill names; `others` is `user-invocable-only` (default), `name-only` or `off`. Not set: nothing changes. `sideby config set repoSkills` replaces the whole list.
2. Same sessions as Skill Scopes (ADR-0106 §2): only those `rt.prepareLaunch` prepares, headless included; never `login` or a resume handed to the Host unchanged. Same Project rule (ADR-0106 §3, `trustRoot`, Codex `-C`/`--cd`). An entry applies when its `root`, as a real path, is the Project exactly; the first such entry wins.
3. The skills a session sees are its own checkout's: the nearest folder up from the session's folder that holds `.git` (a linked worktree's own folder, not its main checkout's). sideby lists the names of the folders, and links to folders, in that checkout's `.claude/skills` and `.agents/skills`: synchronously, one level deep, never reading inside them. Names the config would refuse (a dot folder) are skipped. A missing folder ships none; one that cannot be read (a loop, no permission) makes the whole layer add nothing for that Launch.
4. Every listed skill outside `keep` is on demand. Claude Code gets it in `skillOverrides` at `others`; Codex gets it as `enabled=false`, since it has nothing in between. Both go in the one part Skill Scopes already writes (ADR-0106 §5): one `--settings` file, one `-c skills.config=[…]`. A skill a Skill Scope turns off stays `off`. The user's own `--settings` or `skills.config` override gets no second one, and the Launch says so (ADR-0106 §6).
5. It writes nothing into a Host directory and reads none: only the config, the `.git` files of the checkout, and folder names in the checkout's two skill folders.
6. `sideby skills --json` adds `repoSkills` (each entry as written, with `kept`, the root checkout's skills in `keep`, and `onDemand`, the rest; `why` when its folders cannot be read) and, when an entry names the folder's Project, `dir.repo` (`root`, `checkout`, `others`, `onDemand`). The Panel's Settings › Skill scopes section lists each root with "N kept · M on demand" and what `others` does. That section now says that sideby changes only Claude Code and Codex sessions, and other tools keep their skills unless a skill manager turns some off there for every project.

## Consequences

- In a repository with many shipped skills, Claude Code and Codex sessions sideby starts list only the kept ones; with the default, a user still runs any other one in Claude Code as `/<name>`.
- Codex cannot run an on-demand skill by name; a tool that keeps `keep` up to date (a skill manager counting use) moves a skill back once it is used some other way, such as by reading its `SKILL.md`.
- A worktree with a different set of skills gets its own list, judged against the main checkout's entry.
- Failure leaves skills listed: folders sideby cannot read, a folder outside git, sessions sideby does not start.
