# What accounts share

Answer from `sideby families [family] --json`, not from memory: it covers plugin families and the user's own `extraSharedItems`. Each `shared[]` entry has `path`, `mode` and `meaning`, a sentence you can quote.

- **Shared** (one copy, from the Main Account): `link` items. A change in the Main Account reaches every account at once.
- **Kept equal**: `copy` and `link-or-copy` items, a subscription account's `local-if-api` item, and the one key of a `json-key` item (Claude's MCP servers in `.claude.json`). `sideby doctor --fix` brings them back in line after the Main Account changes.
- **The account's own**: `local` items (copied once, then theirs), an API account's `local-if-api` item (it starts as a copy, so its endpoint and model never change the Main Account's), and `info` items such as `auth.json` (sign-in; never shared, never read).
- **Not in the list at all**: sessions, history and everything else in the account directory belong to that account. That is why two accounts can run at the same time. Claude's project memory (auto memory) is the account's own too, unless the user turns on shared memory (below).

An item the Main Account does not have is skipped: nothing to share, no Finding.

To share one more file or directory (a `scripts` folder, a status line script), add it to config `extraSharedItems`, for example `{ "extraSharedItems": { "claude": [{ "path": "scripts", "mode": "link" }] } }` in `~/.config/sideby/config.json`, then run `sideby doctor claude --fix` to link it into every account. Keep the user's other config keys; never add a path with `..` or an absolute path.

Two answers people often need:

- "Will my new account have my MCP servers?" Claude Code: yes, `new` copies the `mcpServers` entry and `doctor --fix` keeps it equal later; OAuth servers (GitHub, Figma) still need each account to authorize once. Codex: yes for subscription accounts, through the linked `config.toml`.
- "Will it see my old sessions?" No. Sessions stay in the account that made them; `sideby run <old-account> -- --resume` reopens them there.

## Shared project memory (Claude)

Claude Code keeps what it learns about a project (auto memory, `projects/<project>/memory/` with a `MEMORY.md` index) per account, so a second account starts a project without it. Shared Project Memory (spec §3.44, ADR-0081), off by default, makes every Claude account sideby starts use the main account's memory of that project.

```sh
sideby memory --json                     # { on, main, folded[] }; while off no account folder is read
sideby memory --dir ~/code/app --json    # while on: dir.memory (where it goes), projects[] with pending per account
sideby memory on --json                  # exit 10: the change; run again with --yes after the user agrees
sideby doctor claude --json              # memory.unfolded per account: memory written outside sideby
sideby doctor claude --fix --json        # after the user agrees: moves it into the main account
sideby memory off --yes --json           # stops passing the folder; memory in the main account stays
```

Before turning it on, tell the user in one line each:
- Interactive Claude sessions sideby starts in an account other than the main one (`sideby run`, short commands, pick commands, `sideby next`, Auto Handoff, AI Tasks) get the main account's folder for the project (`~/.claude/projects/<project>/memory`) as `autoMemoryDirectory` in sideby's own `--settings` file. Nothing is linked: Claude Code refuses memory writes through a link.
- The project is the git repository's main checkout (worktrees and subfolders share it), elsewhere the folder itself, named the way Claude Code names it. Where sideby cannot tell (a submodule, a separate git folder), the session keeps the account's own memory and the launch says so.
- Sessions started with plain `claude`, by an app that picks the account itself, a headless run (`-p`) and a session given its own `--settings` keep writing the account's own memory. `sideby doctor --fix` moves that into the main account later: a project the main account lacks moves whole, a file that differs is kept as `<name>.<account>.md`, `MEMORY.md` gets the lines it lacks, and the moved files go to the trash in one folder (a file that changes meanwhile waits for the next fix). A project where a session of that account is running waits until it ends: Doctor names it and the session (Session Label), and does not offer the fix when every project waits; run `sideby doctor --fix` again after that session ends.
- Two accounts writing the same project at the same moment can overwrite `MEMORY.md`; Doctor's `memory.index` warning names the project. A `memory.name-mismatch` warning means Claude Code changed how it names project folders: suggest `sideby memory off --yes` and `sideby update`.
- In the Panel it is **Settings › Shared memory**.

Never read or quote the memory files' text to answer: `sideby memory --json` gives names and counts only.

## Skill scopes (Claude Code and Codex)

A skill scope keeps some skills to some folders (spec §3.49, ADR-0106). A Claude Code or Codex session sideby starts in a git repository outside every path of the scopes that list a skill does not see that skill, so it takes no room in the skill list and is never picked there. Inside, the skills show as usual. Nothing is hidden until the user sets one.

```sh
sideby skills --json                       # { scopes[], repoSkills[], manualSkills[], families, dir: { path, project?, hidden[], scopes?, why?, repo?, overrides, manual[], codexOff[] } }
sideby skills --dir ~/code/app --json      # what a session started in that folder hides
sideby config set skillScopes '[{"name":"work","paths":["~/work"],"skills":["deploy","tickets"]}]' --json
                                           # exit 10: the change; run again with --yes after the user agrees
sideby config unset skillScopes --json     # exit 10, then --yes: nothing hidden any more
```

Tell the user in one line each before changing it:
- The project is the git repository's main checkout: a worktree counts as its main repository, wherever the worktree lives; a Codex `-C`/`--cd` folder counts instead of the current one. `paths` are absolute or start with `~/`.
- A skill listed by two scopes shows wherever either scope holds the project.
- Claude Code gets `skillOverrides` set to `off` in sideby's own `--settings` file; Codex gets `-c skills.config=[{name=…,enabled=false}]`, next to its own `config.toml` entries. Every session sideby starts gets it, headless runs (`-p`, `codex exec`) and AI Tasks included.
- Every skill still shows outside any git repository, where sideby cannot tell the project (a submodule, a separate git folder), in a session given its own `--settings` or `-c skills.config` (the launch says so), and in sessions sideby does not start (plain `claude`, a resume of a main-account session, other apps). A resume routed to the account holding the session hides as usual.
- sideby changes only Claude Code and Codex sessions. Other tools (Grok Build, Antigravity CLI, pi) keep their skills as they are, unless a skill manager turns some off in that tool for every project.
- `sideby config set skillScopes` replaces the whole list: read it first with `sideby config get skillScopes --json` and send the list with the change.
- In the Panel it is **Settings › Skill scopes** (read-only there; changes go through the AI or the command above).

### Repository skills on demand

A repository can ship many skills of its own (`.claude/skills`, `.agents/skills`). Config `repoSkills` (spec §3.50, ADR-0107) keeps the ones the user uses and takes the rest out of the AI's list until needed, in Claude Code and Codex sessions sideby starts in that repository or one of its worktrees. Usually a skill manager that counts use writes it; set it by hand only when the user asks.

```sh
sideby skills --dir ~/work/api --json      # repoSkills[]: { root, others, kept, onDemand[], collapse, keptCollapsed, why? }; dir.repo: { root, checkout, others, onDemand[], collapse }
sideby config set repoSkills '[{"root":"~/work/api","keep":["deploy"],"others":"user-invocable-only","collapse":{"lint":"name-only"}}]' --json
                                           # exit 10: the change; run again with --yes after the user agrees
```

Tell the user in one line each before changing it:
- `root` is the repository's main checkout. A worktree uses its own `.claude/skills` and `.agents/skills` (folder names only) against the main checkout's entry.
- `others`: `user-invocable-only` (default; the AI does not see them, `/<name>` still runs them in Claude Code), `name-only` (names without descriptions) or `off`. Codex turns them off whatever `others` says.
- A skill a skill scope turns off stays off. Nothing changes when the skill folders cannot be read.
- `collapse` (spec §3.51, ADR-0108; "只留下关键的", "这些技能在这个仓库里收起来", "collapse these skills here") lists any skill less in that repository and its worktrees, each at its own mode: the user's own skills, scoped ones, or ones the repository ships, even kept ones. The strictest mode wins where lists name one skill. Codex has no name-only: a name-only skill the checkout does not ship stays listed there, every other one is turned off. `dir.overrides` is what Claude Code gets there, `dir.codexOff` what Codex turns off.
- `sideby config set repoSkills` replaces the whole list; read it first with `sideby config get repoSkills --json`.

### Antigravity CLI in a repository

Antigravity CLI has no per-session switch, so sideby reaches it through a file in the repository (spec §3.57, ADR-0120): `.agents/skills.json` with an `exclude` list in the main checkout and each linked worktree, plus two lines in `.git/info/exclude` so git does not list it. The user applies it once per repository ("agy 里也只留常驻技能", "Antigravity 里仓库技能太多", "make agy show only the kept repo skills"); after that, sideby updates a checkout's file each time it starts any session there (a new worktree too), and removes it once no entry names the repository.

```sh
sideby skills --dir ~/work/api --json      # repoFiles[]: { root, family, file, main, applied, checkouts: [{ checkout, state, off[] }] }; dir.hosts[]: { family, via, between[], modes }
sideby skills apply --dir ~/work/api --json          # exit 10: what it would write; run again with --yes after the user agrees
sideby skills apply --dir ~/work/api --off --json    # exit 10: what it would remove (undo); --yes after they agree
```

Tell the user in one line each before applying:
- It writes a file into every copy of the repository (main folder and worktrees); git does not show it. Every Antigravity session there reads it, also ones sideby does not start (Orca's own chat, plain `agy`).
- Antigravity has no on-demand mode: the repository's other skills are off there until the entry keeps them, and a user's own skill with the same name is off too.
- sideby only writes a missing file or its own; `state: foreign` or `unsafe` means a file sideby leaves alone. A worktree Orca makes by itself gets the file at the next sideby start or apply.
- Before removing a `repoSkills` entry, run the `--off` command to clean every copy at once; otherwise each copy's file goes at the next sideby start there. `failed[]` (exit 1) names copies sideby could not change and what to do.

### Which skill to use, and how to call it

`sideby skills list` (spec §3.61, ADR-0135) reads the skill folders of every tool and changes nothing:

```sh
sideby skills list --dir ~/work/api --json          # skills[]: { name, hint, say?, scene?, families: { claude: { state, invocation, why? }, … } }
sideby skills list --family codex --json            # only what Codex loads there, with what to type in Codex
sideby skills list --untried --json                 # added in the last 30 days and never called in a session of the user
sideby skills workflow --json                       # workflows[] that fit the skills here, `current` is shown
sideby skills workflow <id> --yes --json            # show another one in every Skills list (`auto`: sideby picks)
sideby skills manual --json                         # the skills only the user calls, and which tools really hide them
sideby skills anywhere --json                       # per AI: does a skill named anywhere in an Orca Chat message run
sideby skills anywhere setup agy --yes --json      # make it so in Antigravity CLI (one entry in its hooks.json)
sideby skills manual <name> --yes --json            # keep one for the user's own calls (`--off`: the AI may use it again)
```

- Answer with one to three skills that fit what the user wants to do, each with its `hint` in the user's language and the `invocation` of the tool they use: `/name` in Claude Code, Grok Build and Antigravity CLI, `$name` in Codex, `/skill:name` in pi. Take it from the output; do not guess it.
- A tool with `state` `missing` or `off` does not take the skill; `why` says the reason (`folders`: that tool does not read the folder it is in; `scope`, `repo` and `excluded`: a setting turned it off; `header`: its SKILL.md lacks what the tool needs).
- `--untried` counts a skill as used only when a prompt of the user calls it, anywhere in the text; one the AI picked by itself does not count. `usageKnown: false` means there is no Session History to look in, so say that instead of calling skills unused.
- Lines read badly, or the user wants groups and suggestions? With their agreement, write `~/.config/sideby/skill-hints.json` (`sideby skills list --help` shows its shape): `when` says when to use the skill, `say` is an example, `scene` groups skills, `moments` (`returned`, `turn-finished`, `new-session`) says when Orca suggests it. `flow` (branches, numbered steps, nodes with the skills to use) is what the Skills tab of Orca's sideby panel opens on, and `scenes` (named groups) are words its search finds; ask how the user works before you write them. sideby reads it at once and never writes it.
- "Give me a workflow for writing", "换一套流程": see `skills workflow --json` first. If one fits, switch to it. Otherwise ask how the user works, write `~/.config/sideby/workflows/<id>.json` (`{"schemaVersion": 1, "name", "flow"}`, `flow` as in the hint file, only skills from `skills list`; every field and limit: https://github.com/Adonis0123/sideby/blob/main/docs/guide/skills.md#every-field), then switch. Never write it into `skill-hints.json` when another tool makes that file.
- "A skill I name in a chat does nothing", "聊天里 /xxx 没反应": run `skills anywhere --json`. Where `agy` is false, run `skills anywhere setup agy` without `--yes`, show the user the change, and add `--yes` after they agree (`teardown agy` takes it out). Where `claude` is false, Orca does not start Claude Code through sideby yet; until then the name goes first in the message.
- "Stop using X by yourself", "这个 skill 只在我点的时候用": run `skills manual X` without `--yes`, tell the user what changes, then add `--yes`. Claude Code sessions sideby starts from then on do not show it to the AI, and `/X` still runs it. Codex, Grok Build, pi and Antigravity CLI still show it (`hides: false`); say so. `manualBy: "own"` means its own SKILL.md says it, which sideby does not change.
- Open **Skills** in `sideby ui` or the Orca sidebar. Orca's "sideby: Find a skill" command opens the tab. Search by name or task, or pick from the most used skills, workflow or recent installs. Click the search field before typing.
- One click types a call in the active AI terminal without Enter, inserts a skill in the active Chat if Orca grants `chat.insertInput`, or copies it for the user to paste. A copy for a Chat is the call alone, also for a hidden skill; where a row says to paste it at the start of the message, `skills anywhere` is not on for that AI yet. The small `$` or `/` copies another AI's form. Each click asks Orca to insert, even while the previous request is pending. The clipboard keeps the last successful copy.
- A copied call ends with the name, so Orca opens its list with that skill chosen when it is pasted; Enter or Tab takes it. `/name` right behind a word opens no list: a space or a new line goes first. A copied Codex call has a leading space of its own. Direct terminal insertion adds a trailing space for a unique, plain Codex skill name. A name shared by several skills or containing a dot keeps the picker open. A badge means the skill is selected and the user can keep typing. A copy result alone does not mean Orca inserted a skill. Never send keys on the user's behalf.

### Which skills to keep (context advice)

When the user says skills fill the AI's context, a repository has too many skills, Antigravity does not show their skills, or asks which skills to keep in a repository (spec §3.58), you do the analysis; sideby does not count use or size. Read only until the user agrees.

1. If the user names no repository and the current folder is not in one (the Panel's Ask starts in sideby's own folder), list the `root`s from `sideby skills --json` and ask which one. Then `sideby skills --dir <repo> --json`: the repository's `repoSkills` entry (`kept` is a count: the kept names are the repository's skills minus `onDemand` and minus `collapse`), `repoFiles[]` (whether Antigravity is set up there) and `dir.hosts[]` (what each tool can do: `between[]` empty means on or off only). For what a session in that folder gets now, use `dir.overrides` (Claude Code) and `dir.codexOff` (Codex): they already merge skill scopes, the on-demand list and `collapse`, and a worktree's own skills; run it with `--dir <worktree>` for a worktree. A session started with the user's own `--settings` (Claude) or `skills.config` (Codex) gets none of it, so nothing is saved there. No entry and no scope means every skill is listed. Count Antigravity's saving as current only for checkouts whose `state` is `current`; a `missing` one saves nothing yet, and a `stale` one only what its current `.agents/skills.json` lists in `exclude`.
2. Find out who writes the entry. If the user has a skill manager that counts use (its own skill or docs say it writes `repoSkills`), read its per-skill use counts and listing sizes, and put your advice into its settings (the skills it always keeps, its collapse list, how many days of use count). It rewrites sideby's list at its next run, so do not `config set` there. Add up use by skill name across checkouts and worktrees; if its counts are not per repository, say so and use what the repository's sessions show.
3. Without one: list the skills in `<repo>/.claude/skills/*/SKILL.md` and `<repo>/.agents/skills/*/SKILL.md`, and the user's own skills, and take each one's listing size as the characters of its `name` plus `description` in the front matter. For use, ask the user and look at the repository's work (README, recent commits).
4. Suggest `keep` (used often, or needed without being asked), `collapse` (any skill, including the user's own, that this repository rarely needs: `name-only`, `user-invocable-only` or `off`) and `others`. Show three numbers for each tool: without sideby, now, and with the advice, in characters and about tokens (characters ÷ 3). Claude Code drops the whole line for `user-invocable-only` and `off` (only `user-invocable-only` still runs with `/<name>`) and keeps the name for `name-only`; its skill list has a size limit that plugin and built-in skills count toward, and a list over it gets shortened descriptions, so say when the advice brings it under. Codex and Antigravity have no middle mode: a skill the repository ships that the advice leaves out of `keep` or puts in `collapse` is off there whatever the mode (one kept and not collapsed stays listed), and one it does not ship stays fully listed at `name-only` (`dir.codexOff` is the exact list), so count no saving for it. Antigravity counts only in a repository set up with `sideby skills apply`. Say which skills the AI then sees only by name, and which ones `/<name>` still runs in Claude Code.
5. After the user agrees, with a skill manager: change its settings and run its own sync, as its skill or docs say; sideby picks up the new list at the next session it starts, and Antigravity's file at the next sideby start there or with `sideby skills apply --dir <repo> --json` (exit 10 shows the files; `--yes` after the user agrees to that too). Without one: `sideby config get repoSkills --json`, then `sideby config set repoSkills '<whole list>' --json` (exit 10 shows the change; `--yes` after they agree). If `repoFiles[]` shows Antigravity set up there, or the user wants it there too, run `sideby skills apply --dir <repo> --json` and `--yes` the same way.

## Tasks and commands from SKILL.md

The full routing rows, with every example phrase and command.

- **Keep some skills to some projects ("公司技能只在公司仓库里出现", "个人项目里别显示这些技能", "hide my work skills in personal projects", "这个项目里怎么没有 deploy 技能")**: `sideby skills --dir <folder> --json` (the scopes and what a session there hides), then `sideby config get skillScopes --json`, then `sideby config set skillScopes '<whole list>' --json` (exits 10 with the change; rerun with `--yes` after they agree); a repository ships too many skills ("仓库自带的技能太多", "仓库技能按需开启", "only show the repo skills I use"): `sideby skills --dir <repo> --json` (its `repoSkills` entry and on-demand list), then `sideby config get repoSkills --json` and `sideby config set repoSkills '<whole list>' --json` (exits 10; `--yes` after they agree); the same in Antigravity CLI ("agy 里也只留常驻技能", "make agy show only the kept repo skills"): `sideby skills apply --dir <repo> --json` (exits 10 with the files it writes; `--yes` after they agree; `--off` undoes)
- **Which skill to use, what to type for it, or skills installed and never used ("我有哪些 skill", "这个场景该用哪个 skill", "Codex 里怎么叫这个 skill", "装了没用过的 skill", "which skill fits this?", "which skills have I never used?")**: `sideby skills list --dir <folder> --json`, `--family <id>` for one tool, `--untried --json` for the ones never called; see "Which skill to use, and how to call it" above.
- **Skills fill the AI's context, or which skills to keep in a repository ("技能太多占满上下文", "上下文被技能占满", "帮我分析这个仓库该留哪些技能", "agy 里看不到我的技能", "which skills should I keep in this repo")**: follow "Which skills to keep (context advice)" above: `sideby skills --dir <repo> --json`, the user's skill manager (if any) for use counts and sizes, then advice with the room saved per tool; after they agree, the skill manager's settings, or `sideby config get repoSkills --json` and `sideby config set repoSkills '<whole list>' --json` (exits 10; `--yes` after they agree), then `sideby skills apply --dir <repo> --json` where Antigravity is set up
- **Share Claude's project memory between accounts, or another account does not remember what one learned about a project ("别的账号不记得这个项目", "多账号共享 memory", "让所有 Claude 账号共用记忆", "share memory between my Claude accounts", "cc008 doesn't know what cc002 learned")**: `sideby memory --json` (setting, and while on, where `--dir <folder>`'s memory goes and which projects still wait to be moved), then `sideby memory on --json` (exits 10 with the change; rerun with `--yes` after they agree), then `sideby doctor claude --json` and `--fix` after they agree; `sideby memory off` keeps what is in the main account
