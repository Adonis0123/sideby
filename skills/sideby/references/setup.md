# Install sideby and set up an account

For "install sideby", "set up another Claude account", "add cc008", "配置一个 cc00x". Do each step yourself unless it says **user**; give the user that step as exactly one line (in Claude Code: `! <command>`) and continue when they say it is done.

1. **Node and sideby.** `node --version` must be 22.18 or newer; otherwise tell the user to upgrade Node and stop. `sideby --version`; when it is missing, run `npm i -g sideby` (Claude quota and shell functions need the global install, not `npx`).
2. **This skill.** If it was not installed with `npx skills add Adonis0123/sideby -g`, install it that way so it stays current; `sideby doctor` warns when it is for another version.
3. **Hosts and accounts.** `sideby list --json`. `families[].installed: false` means that Host CLI cannot run: give the user its `installCommand` (an official one-line installer, when present) or its `installUrl`, and stop; never install a Host unasked. With `brokenBin` set, the Host is on PATH but broken (often an interrupted upgrade): say so, and reinstalling fixes it. No `<family>:main` in `accounts` means the Host has never run: ask the user to start it once (for example `claude`), because `new` builds on the Main Account.
4. **What it will share.** `sideby families <family> --json`, then tell the user in a sentence or two (see `sharing.md`): skills, hooks, rules and settings come from the Main Account; sign-in, sessions and history are the new account's own.
5. **Create.**
   - The user gave no name, or said "cc00x" / "the next one": `sideby new <family> --next --json`. It picks the next number (`008` after `001`…`007`) and, when existing short commands show a pattern (`cc007` for `claude:007`), adds the next one (`cc008`). Read `suggestion`: `aliasProblem` means that short command was taken and left out; tell the user.
   - The user gave a name: `sideby new <family> <name> --json`; a short command they named: add `--alias <short>`.
   - An API account (DeepSeek, a gateway, …): add `--api --vendor <slug>`. Its short command is named after the vendor (`cc-ds`), never numbered. Take the vendor from the user's words or docs link, ask only if neither says, and use the slugs in `accounts.md` ("API accounts"): `ds`, `glm`, `kimi`, `qwen`, `api` for the Host's own official API, `relay` for a gateway. Without `--vendor` no short command is added (`suggestion.aliasHint` says so).
   - A short command the user did not ask for and no pattern suggests: none. Do not invent a prefix.
6. **user: sign in or fill in the key.**
   - Subscription account: `sideby login <ref>`. It opens the Host's sign-in in their browser. For pi it starts pi; they type `/login`.
   - API account: they open the `proxy.env` path that `new` printed and fill in the values. Never read or write it, and never ask for the key in chat.
7. **Short command in new terminals.** `sideby shell-init setup --json`: `status: "loaded"` means new terminals already have the short commands. Exit 10 (`status: "confirm"`) shows the `block` it would append to `rc`; say so, then run it again with `--yes` (the user asked for the short command, so this is part of it). It takes effect in new terminals; `sideby shell-init setup --undo` takes the line out. Never append the line by hand. Skip this when the user wanted no short command.
8. **Account badge.** Offer to show which account each session is (`[cc008]` in the status line or tab title); if they want it, follow `badge.md`.
9. **Verify.** `sideby doctor <ref> --json` should report no `fail`; fix only the new account with `sideby doctor <ref> --fix`. After the user signed in, `sideby list --json` shows `login: "logged-in"` for it.
10. **Optional, Claude Code:** for quota in `sideby quota` and the panel, follow `quota.md` (it needs the user's yes).

Finish with how to start it: the short command in a new terminal (`cc008`), or `sideby run <ref>`; and `sideby ui` to see every account's quota.

## When a step fails

| Result | Do |
|---|---|
| `new` exit 1, `code: "alias-invalid"` | Nothing was created. Pick another short command with the user, or leave `--alias` out. |
| `new` says the directory exists | The account is already there: `sideby list --json`, then continue from step 6. |
| `new` says the Main Account is missing | Step 3: the user starts the Host once. |
| `npm i -g` fails with `EACCES` | npm's global directory is not writable; tell the user to use a Node version manager (nvm, fnm) rather than `sudo`. |
| `doctor` reports `link.real-file` | The account already had its own file there; show the hint, do not move it without the user. |

## Launching, desktop apps, settings files, browser sign-ins and the panel app

(Moved from SKILL.md.)

`eval "$(sideby shell-init zsh)"` defines one function per account (`sideby-claude-work`) plus the config `aliases` and `pickCommands`. Users who source a file instead set config `shellInitFile` (for example `{ "zsh": "~/.config/sideby/shell-init.zsh" }`); `new` and `alias add|rename|rm` keep it current, and `sideby shell-init zsh --write` rewrites it. Open terminals pick up the change at their next prompt.

A pick command (`cc --resume <id>`) already starts the account holding the session. When a terminal manager such as Orca reopens a pane with a bare `claude --resume <id>` (or `codex resume <id>`, `grok --resume <id>`) and the Host says `No conversation found`, the session lives in another account. Suggest config `"resumeRouting": true` followed by `sideby shell-init --write` (or a new shell with `eval`): `shell-init` then defines Host-named functions that call `sideby resume <family>`, which starts the account holding that session. For a one-off, find it with `ls -d ~/.claude*/projects/*/<id>.jsonl` and run `sideby run <ref> -- --resume <id>`. When no account has that file, the session was opened but never got a message, so there is nothing to resume: `ls -d ~/.claude*/session-env/<id>` names the account that started it, and with routing on `sideby resume` starts a new session there by itself.

To open Claude Desktop or the Codex app as one account (macOS, subscription accounts), run `sideby desktop <ref> --json` yourself: it opens a new window for that account, or brings its open window to the front, and never closes anything. Relay its `notices`: the first Claude Desktop sign-in should happen while other Claude Desktop windows are closed, and a sign-in screen that suggests the main account ("Welcome back" in the Codex app) must not be used for another account.

Grok Bot is not a grok account's app: it signs in with a Cursor account, apart from Grok Build. For several Grok Bot windows at once, run `sideby desktop grok-bot:<name> --json` (a new name makes a new, signed-out window; `grok-bot` is its default one) and relay the notice: sign in inside the new window with the account meant for it, with the other Grok Bot windows closed. `sideby list --json` lists them under `appProfiles`. Removing one (`--remove --yes`) signs it out and deletes its data: do it only when the user asks, after they quit that window.

To let the user look at or change one account's own Host settings (`settings.json` for claude and pi, `config.toml` for codex and grok), run `sideby edit <ref> --json`: it opens the file in their default editor and reads none of it. Relay `sharedWith`: a linked file is the main account's, so a change applies to those accounts too. Use `--path` when you only need where the file is. If the user says the editor opened but the file did not (or wants another editor), set the editor with `sideby config set editor cursor --json` (or `vscode`, `windsurf`, `zed`; `system` is the default program; see references/panel.md), or open once with `sideby edit <ref> --with <editor> --json`. Never print the file's content back: Claude's `settings.json` may hold API keys under `env`.

To find which Chrome browser user the user signed in to an account's website with, or to open claude.ai, chatgpt.com or grok.com there, run `sideby browser --json` and `sideby browser open <ref> --json`. Finding is off until the user agrees: run `sideby browser --enable` to show them what it reads (all on this computer), and add `--yes` only after they say yes. To stop reading Browser Sign-ins, use `sideby browser --disable --json`, show its preview, then add `--yes` after approval. A match may be left over from before a sign-out; say so. When the user says the browser user is wrong ("codex:main 应该是 Profile 7"), run `sideby browser set <ref> <folder|name> --json` (it writes only sideby's config, no confirmation needed); `sideby browser set <ref> --auto --json` lets sideby find it again. When nothing is found, use `set` or `--profile <name>`. When the answer has `unreadable`, or an error has code `browser-unreadable`, Chrome's data could not be read: do not say the account is signed in nowhere, and never clear choices with `--auto`; tell the user what `problems` says. A Panel run in the background may be refused by macOS while a terminal is allowed; granting Full Disk Access to `allowProgram` is the user's own step, and it lets every script that program runs read all files on the Mac. A plugin tool has a website only when its plugin sets `website` in its FamilyDef (`docs/guide/plugins.md`); add it there, with `match` when the website keeps an id the tool's login file also has.

For someone who would rather double-click than use a terminal, `sideby app install` adds a panel app (macOS `~/Applications/sideby.app`, Linux app menu) that runs `sideby ui --background`; `sideby ui --stop` stops it and `sideby app uninstall` removes the app. Ask before `app install`: it writes outside sideby's own directories.

## Tasks and commands from SKILL.md

The full routing rows, with every example phrase and command.

- **Install sideby, or set up a new account ("add cc008")**: `sideby --version`, `sideby list --json`, `sideby new <family> --next --json`
- **Short commands say "command not found" in a new terminal ("cc 用不了", "短命令不生效")**: `sideby shell-init setup --json` (exit 10 first)
- **See or set the model and effort an account starts with ("用哪个模型", "set effort to high for cc002")**: `sideby model <acct> --json`; `sideby model <acct> <model|default> --effort <level|default>` (exit 10 first, then `--yes` after the user agrees)
- **Stop Claude sessions from connecting to claude.ai / the Claude app by themselves ("关闭 remote control", "别让别人远程看到对话") for every account**: `sideby remote-control --json`, then `sideby remote-control off` (exits 10 with the change; rerun with `--yes` after they agree); `sideby remote-control undo` puts it back; `sideby remote-control on` turns it back on the same way (only when they ask for it)
- **See everything at once**: `sideby ui` (local panel on `127.0.0.1:17420`; `--no-open` prints the address)
