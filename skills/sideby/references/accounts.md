# Create accounts and short commands

## Create an account

Check the name first: `^[a-z0-9][a-z0-9-]{0,31}$`, and not already taken (`sideby list --json`).

```sh
sideby new claude work               # subscription account: ~/.claude-work
sideby new claude deepseek --api     # API account: ~/.claude-deepseek with a proxy.env template (mode 600)
sideby new claude --next --api --vendor ds   # API account 009 with the short command cc-ds (cc001… exist)
sideby new claude 008 --alias cc008  # also adds the short command cc008 to config aliases
```

Only pass `--alias` when the user wants a short command. To continue their numbering (`cc001`…`cc007` for `claude:001`…`claude:007`), use `sideby new claude --next --json` instead of a name: it picks `008` and `cc008` the same way the panel does (see `setup.md`). An invalid, reserved or taken alias is refused before anything is created (error `code: "alias-invalid"`). If `alias.added` is false in `--json`, the account exists but the alias is missing: tell the user the message, do not edit the config by hand.

### API accounts: name the short command after the vendor

An API account's short command says which vendor it calls (`cc-ds`, `cc-kimi`), not a number: the user tells them apart by vendor, and the name stays right when the model changes. The account name stays numbered (`claude:009`).

- Find the Vendor: from the user's words or the docs link they gave; ask only when neither says.
- Pass it as `--vendor <slug>` with `--api`. Use these slugs: `ds` (DeepSeek), `glm` (Zhipu GLM / Z.ai), `kimi` (Moonshot Kimi), `qwen` (Alibaba Qwen / Bailian), `api` (the Host's own official API, such as Anthropic's for Claude Code), `relay` (a gateway or relay in front of several vendors). Another vendor: a short lowercase name the user would recognise (`minimax`, `doubao`).
- Name by vendor, not model: `cc-kimi`, not `cc-k3`. Several models of one vendor are one account with extra short commands that pass `--model` (below, `pi-kimi`), not more accounts.
- `sideby new` builds the short command from the prefix of the user's numbered ones (`cc` from `cc001`) and the slug. Read `suggestion`: `alias` is what it added; `aliasProblem` means it was taken or invalid (a second DeepSeek account: offer `cc-ds2` with `sideby alias add`); `aliasHint` means none was added (no `--vendor`, or no prefix to build from) and says how to add one. Never invent a prefix.

Then:

- **Subscription account**: tell the user to run `sideby login claude:work` in their own terminal (for pi, `sideby login pi:<name>` starts pi; then they type `/login`). Do not run it for them.
- **API account**: tell the user to run `sideby key <ref>` in their own terminal (or click **Enter key** in the Panel), which writes the key without showing it, or to open the `proxy.env` path printed by `new` in their editor. Never ask for the key or read the file yourself. It then shows `login: "not-needed"`.
- **pi**: a `proxy.env` in a pi account only loads provider keys; the account stays a subscription account and still needs `/login`.
- **agy** (Antigravity CLI): subscription accounts only (`sideby new agy <name> --alias agy002` creates `~/.gemini/antigravity-cli-<name>` sharing `settings.json`, `skills`, `orca-sessions` (Orca Chat identity files) and `~/.gemini/config/`, while keeping `antigravity-oauth-token`, sessions, and history separate). Non-main accounts run with `--app_data_dir=antigravity-cli-<name>` and `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, leaving real `HOME` and the main system keychain untouched (`sideby login agy:<name>` starts `agy` for Google OAuth sign-in). `sideby new agy … --api` is refused (`code: "create-refused"`). Do not work around this by changing `HOME` or linking keychains.
- Afterwards: `sideby doctor <ref> --json` to confirm the new account is healthy, then the user starts it with `sideby run <ref>`.

## Switch an account to another login

Two directories signed in as the same login share one quota (`sameLogin` in `sideby list --json`). To give one its own login:

1. Say which directory is signed in as which email (`identity.email`), and which one they want to change.
2. Give the user one line to run in their own terminal: `sideby login <ref>` (Claude Code: `! sideby login <ref>`), or tell them to click **Use another account** on that directory in the Panel. It cannot be done inside the tool: Codex has no `/login`, and its `/logout` is blocked while a task runs.
3. On macOS, a Claude account other than the main one signs in in a private browser window by itself (`sideby login <ref>`; `--private` for the main account, `--default-browser` to use the usual browser), so the page does not reuse the browser's login. For Codex and Grok, tell them the browser usually signs in as the login it already has: sign out of the website there first, or copy the link they print into a private window. sideby signs nothing out first, so giving up keeps the old login. A Grok Build 2.0 login keeps no email: `identity.email` stays empty and only `sameLogin` tells.
4. sideby prints the result at the end. Afterwards check `sideby list --json`: the account's `sameLogin` is gone and, where the family keeps one, its `identity.email` is the new one. If it is still the same login, repeat step 3.

A running session of that account keeps its old login until it is restarted.

## Sign in again after an expired login

An account with `loginProblem.kind: "expired"` in `sideby list --json` (an Expired Login) still has its login file, but its Host said the login expired. sideby never picks it for `sideby next`, Auto Handoff or a pick command until the user signs in again. With Auto Handoff on, a Claude session or Orca chat there moves to the next account by itself, and one desktop notification names the account (off: `sideby config set login.remind false --yes`, only when the user asks).

1. Name the account and when it expired (`loginProblem.since`).
2. Give the user one line to run in their own terminal: `sideby login <ref>` (Claude Code: `! sideby login <ref>`), or tell them to click **Sign in again** on that account in the Panel (it opens the same command in their terminal).
3. When the sign-in ends well and quota checks are on, sideby asks that account's quota once; a good answer clears the state and sideby prints `<ref> is signed in again`. Otherwise it clears after the account's next successful session or quota check, and the Panel shows "Sign-in finished, waiting for confirmation" meanwhile.
4. Check `sideby list --json` afterwards: `loginProblem` is gone.

## Short commands (aliases)

For an account that already exists: `sideby alias add <short> <ref> --json`.

To start one account with fixed Host arguments, such as another model, put them after `--`: `sideby alias add pi-kimi pi:main --json -- --model kimi-coding/k3`. It is the same account (same login, same sessions), not a new one; do not create an account per model. Only `sideby run <short>` adds the arguments.

- `status: "exists"` means it was already there.
- A refusal names the next step (`sideby alias rm <short>` first).
- To give a short command another name ("把 cc-relay 改成 relay"): `sideby alias rename <old> <new> --json`; it keeps the account and its arguments. In the Panel it is the account menu, "Set short command…".
- Changes take effect in terminals that are already open: a shell that loads `sideby shell-init` reloads its short commands at its next prompt, so tell the user to press Enter once and type the new name. Only a terminal started before sideby had this needs to be reopened.
- Entry points that need environment variables are not aliases: leave them in the user's shell rc.
- Do not edit `aliases` in the config by hand.

## Pick commands (start the account with the most room)

A pick command is a short command bound to a tool (Family), not to one account: each run starts the account of that tool `sideby next` would pick, the one with the most room per running session (a weekly quota that resets within 24 hours goes first), and prints which (`cc → claude:work (5h 12% used, the most room)`, or `… 2 running, the most room per session` when sessions already run on it). When no account of the tool has quota data yet it starts the main account and says so. When every account is past its Takeover Limit (by default 85% of a 5-hour window, 95% of a weekly one) it still starts the one with the most left under 100% and says so (`cc → claude:008 (every claude account is past its limit, 85% of a 5-hour window or 95% of a weekly one; this one has the most left, 5h 88% used)`); only when every account has a window used up or is signed out does it start nothing and say which comes back first. API accounts are never picked. Given a session to resume by id (`cc --resume <id>`), it skips the quota and starts the account that holds the session (`sideby: session <id> is in claude:work; starting it there`), or a new session where a never-saved one started.

- Add: `sideby alias add <short> --pick <family> --json` exits 10 with `status: "confirm"` and writes nothing; tell the user what it adds, then run it again with `--yes`. Then make sure new terminals load it: `sideby shell-init setup --json` (see `setup.md` step 7). Offer `cc` for Claude, `cx` for Codex, `gk` for Grok, `ag` for Antigravity CLI, or the letters the user's numbered short commands share (`cc001`, `cc008` → `cc`); pi gets none, since `pi` is the tool itself. For `agy`, ranking uses `config.agy.pickGroup` (default `Gemini Models`; change with `sideby config set agy.pickGroup "<group>" --json`, exit 10 first), terminal `--resume`/`--conversation`/`-r` (including bare `agy --conversation <id>` with `shell-init`) routes to the owning account, and Orca Antigravity Chat routing (`sideby orca` in `references/sessions.md`) lets users choose `Auto` or a specific `agy` account while pinning each `ORCA_AGENT_SESSION_ID` cleanly. `sideby new` offers one (`pickCommandOffer`) when a tool gets its second subscription account.
- With `shadows` in that answer, the name hides a command on PATH (for example `/usr/bin/cc`, the C compiler on macOS). Tell the user that typing the name would start the tool instead, and run again with `--yes` only after they agree to that, or pick another name.
- `sideby alias list --json` lists both kinds (`kind: "pick"` or `"account"`); `sideby alias rm <short>` removes either. Pick commands and short commands share one set of names.
- The user types the name in a new terminal; you never run it (it starts an interactive session). A shell alias of the same name in their rc (`alias cc=…`) still wins: when the name does not start sideby, tell them to remove that alias.
- Do not edit `pickCommands` in the config by hand.

## Remove a non-main account

Use `sideby remove <account|short command> --json` (or `sideby rm <account|short command> --json`).

1. Run without `--yes` first. It exits 10 and prints the removal plan (`dir`, optional `appData`, `aliases`, `sameLogin`, `configCleanup`).
2. Show the user the folder path, any short commands or config entries that will be cleaned, and note that it moves to the trash (recoverable) and never removes other accounts of a Same Login.
3. Only after the user confirms, run `sideby remove <ref> --yes --json`.
4. Main accounts cannot be removed (sibling accounts link to them); suggest `sideby hide <ref>` instead. Accounts with a live session or running desktop app are refused until closed.

## Merge a duplicate folder into the main account

Two folders signed in as the same login share one quota (`sameLogin` in `sideby list --json`), so the second adds nothing. For Claude Code, `sideby merge <account|short command> --json` folds it into the main account: its sessions and project memory move there, its short commands start the main account from then on, and the folder goes to the trash.

1. Run without `--yes` first. It exits 10 and prints the plan: `into` (the main account), `sessions`, `projects`, `memory`, `otherFiles`, `repoint` (`aliases`, `ask`, `pinned`, `handoff`, `crossOrganization`: what will name the main account instead), `configCleanup` (what is dropped with the folder: `display`, its settings in the account list; `accounts.<ref>`, its own start options; `quota cache`), `dir`, optional `appData` (its desktop app data, which goes to the trash too) and `next`.
2. Tell the user in plain words what goes into the main account, which short commands will start the main account, that the main account may take over from another organization when `crossOrganization` is true, what is dropped, and that the folder (and `appData`, when there) goes to the trash. Say that there is no automatic undo (step 5), and that nothing in the main account is replaced and nothing is deleted: where both folders hold a file of the same name with different content, the main account keeps its own and the other copy is kept next to it. When the plan has `ownSettings`, tell the user these settings are not brought over and offer to copy what they still need first.
3. Only after the user confirms, run `sideby merge <ref> --yes --json`. The answer has `merged: true`, `renamed` (files kept at another path because the main account has a different file of that name; when one is a session, tell the user the main account's copy is the one a resume opens and where the other copy is), `notCleaned` when something in sideby could not be cleaned up afterwards (the merge is done; say so), `trashedTo`, `appDataTrashedTo` when there was desktop app data, and `record` (a file in sideby's state folder that lists what the main account got and what was changed in the config).
4. A refusal exits 1 with `code` and a message that names the next step. Pass it on; do not work around it:
   - `not-same-login`: the folder is another login, so its sessions stay. Offer `sideby remove <ref>` only if the user wants the folder gone.
   - `merge-family`: only Claude Code merges. For Codex or Grok Build, offer `sideby login <ref>` (another login, for the user to run) or `sideby remove <ref>`.
   - `main-account`: name the duplicate folder, not the main account.
   - `live-sessions`, `live-unknown`, `desktop-running`: ask the user to close that session or app, then run it again.
   - `link`, `unreadable`: a link or odd file sits among the session files of either folder, or one cannot be read. Tell the user which path the message names; never move, delete or change it for them.
   - `memory-index`: the main account's memory index has a second name (a hard link) or would grow past 1 MB. Tell the user which file; do not change it for them.
   - `same-folder`, `other-disk`, `missing-dir`, `symlink-dir`: the two folders are one or nested, are on different disks, one is not there, or the folder is itself a link. Nothing was changed; pass on the step the message names and let the user do it.
   - `merge-incomplete`: it stopped before the config changed. The folder is still there, complete, and its short commands and settings are unchanged. Until the merge is finished, usage may count its sessions for both accounts. After the cause the message names is fixed, run `sideby merge <ref> --yes --json` again to finish.
   - `merge-incomplete-switched`: it stopped after the config changed. The short commands and settings already use the main account, and the old folder is still there, complete (it may hold a session written meanwhile, so never remove it instead). Do not change the short commands back. After the cause is fixed, run `sideby merge <ref> --yes --json` again with the ref (`claude:001`), never the short command, which now means the main account.
   - `merge-incomplete-gone`: the old folder is no longer in its place, or cannot be read. Do not run the merge again; help the user find where it went first (the trash included).
   - `merge-changed`: a short command or a folder changed while it ran, and nothing was changed. Show the user the new plan and ask again.
   - `merge-busy`: another merge is running. Wait until it is done, then run it again.
   - The run that finishes a stopped merge answers `resumed: true`; its numbers are those of the whole merge.
5. There is no automatic undo; say so when the user asks to undo, and before they confirm. The folder in the trash is complete: put back, it is the account it was, while the main account keeps what it got and the changed settings stay (`record` lists what the short commands, `ask.account`, pin and handoff order said before). Files in both places are one file on disk: emptying the trash does not touch the main account's, overwriting files in the trash does. When the result has `ownSettings`, those are only in the trash: tell the user to copy what they need before emptying it. Never move session files between account folders by hand, and never run `sideby merge` for a folder the user did not name.

## Pause or resume a tool or account

Use `sideby disable` and `sideby enable` to pause a host family's subscription accounts (or an individual account) without deleting credentials, symlinks or session history (`sideby history` stays searchable):

- Status: `sideby disable --json` lists paused families, kept subscription exceptions and paused accounts.
- Pause a family (subscription only): `sideby disable <family> --json` stops quota checks, `sideby next`, auto handoff, AI Task choices and `sideby run`/`desktop`/`resume` for that family's **subscription accounts** (`kind !== 'api'`), and omits them from default `sideby list` and the menu bar. API accounts (`proxy.env`) stay active automatically without needing `--keep`.
- Keep one subscription account runnable: `sideby disable claude --keep claude:work --json` keeps a specific subscription account active while pausing other subscriptions. Passing `--all` clears any saved `--keep` list.
- Pause or keep one account: `sideby disable <ref|short>` pauses one account (including an API account if named directly, and any Same Login subscription peers); when a family is already disabled, `sideby enable <subscription-ref>` adds it to `keep`.
- Resume: `sideby enable <family|ref> --json` re-enables subscriptions while keeping any saved `--keep` list so a later `sideby disable <family>` restores the same exceptions.

## Default launch arguments per tool (Family)

Use `sideby args` to set Host arguments shared by every account of a family (stored in `config.json` under `families.<family>.args`):

- Read: `sideby args --json` (all families) or `sideby args <family> --json` (one family).
- Set: `sideby args <family> --json -- <host args...>` exits 10 with `before` and `after` without writing; show the user the change and rerun with `--yes` after they agree (`sideby args agy --yes --json -- --dangerously-skip-permissions`).
- Clear: `sideby args <family> --clear --json` exits 10 first, then `--yes`.
- Precedence: family defaults come before per-account `accounts.<ref>.args`, short-command arguments and command-line arguments, so per-account or one-off overrides still win. Under default `ask.permissions: checked`, AI Tasks still strip permission-bypass flags from family defaults.

## Antigravity CLI (`agy`) accounts

(Moved from SKILL.md.)

`agy:main` lives at `~/.gemini/antigravity-cli` (system keychain login); extra `agy` accounts (`sideby new agy <name> --alias agy002`) live at `~/.gemini/antigravity-cli-<name>`, keep real `HOME` and share `~/.gemini/config/`, and isolate via `--app_data_dir` and `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`. Never pass `--api` for `agy` (refused) and do not enable mid-session Auto Handoff for `agy`; its quota comes from `agy [selectArgs] -p /usage` per model group, and `sideby next agy` / pick commands (default `ag`) rank by `agy.pickGroup` (default `Gemini Models`).

## Tasks and commands from SKILL.md

The full routing rows, with every example phrase and command.

- **Pause or resume a tool's subscription accounts ("暂停 Claude", "pause claude subscriptions", "re-enable claude")**: `sideby disable <family|ref> [--keep <accounts>] [--all] --json`, `sideby enable <family|ref> --json`, `sideby disable --json`
- **Merge a duplicate Claude folder of the same login into the main account ("两个目录是同一个号，合并掉", "把 cc001 并进主账号", "merge cc001 into main")**: `sideby merge <ref|alias> --json` (exits 10 with the plan; show it and ask the user), then `--yes --json`
- **Remove a non-main account ("delete cc002", "remove claude:work", "删除这个废弃账号")**: `sideby remove <ref|alias> --json` (alias `sideby rm`, exits 10 with the plan; show it and ask the user), then `--yes --json`
- **Sign an account in again or switch it to another login ("换个账号登录", "两个目录登录的是同一个号", "sign claude:work in with another account")**: `sideby list --json` (`identity`, `sameLogin`), then give the user `sideby login <ref>`
- **Sign in again an account whose sign-in expired ("re-login cc003", "重新登录 cc003", "登录过期了帮我重新登录")**: `sideby list --json` (`loginProblem`), then give the user `sideby login <ref>`
- **Rename or remove a short command ("把别名 cc-relay 改成 relay")**: `sideby alias rename <old> <new> --json`, `sideby alias rm <short> --json`
- **One command that always starts the account with the most quota left ("加个 cc", "自动挑额度最多的账号启动", "start whichever has room")**: `sideby alias add <short> --pick <family> --json` (exit 10 first), `sideby alias list --json`
- **Set or clear default launch arguments for every account of a tool ("给所有 agy 账号默认加 --dangerously-skip-permissions", "set default launch args for agy", "默认 yolo 模式")**: `sideby args [family] --json`, `sideby args <family> --json -- <args...>` (exit 10 first, then `--yes`), `sideby args <family> --clear --json` (exit 10 first)
