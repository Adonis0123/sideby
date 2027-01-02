# Using sideby

English | [中文](usage.zh-CN.md)

← [README](../../README.md)

## Accounts

| Family | Main Account | Other accounts | Selected with |
|---|---|---|---|
| claude | `~/.claude` | `~/.claude-<name>` | `CLAUDE_CONFIG_DIR` |
| codex | `~/.codex` | `~/.codex-<name>` | `CODEX_HOME` |
| grok | `~/.grok` | `~/.grok-<name>` | `GROK_HOME` |
| pi | `~/.pi/agent` | `~/.pi-<name>/agent` | `PI_CODING_AGENT_DIR` |

Accounts are found on disk; you never list them by hand. A name matches `^[a-z0-9][a-z0-9-]{0,31}$`, so `004` and `work` are both fine. A directory counts as an account only if it holds a `proxy.env` or at least one of the family's Shared Items, so another tool's directory that happens to match the pattern, such as claude-code-router's `~/.claude-code-router`, is not picked up. The Main Account is always called `main` and runs without the selection variable. Before every launch sideby clears Hijack Variables (for example a global `ANTHROPIC_API_KEY`) so an inherited value cannot override the account's identity.

EMAIL is who the account is signed in as, read from the host's login file (Claude Code, Codex, Grok Build). sideby reads only that identity field there, never a token (ADR-0003).

If a family plugin fails while reading an account (for example its settings file is not valid JSON), `list` still shows the account and prints the problem on stderr; `list --json` puts it in that account's `problems` array.

## What each account shares

A new account starts with the Main Account's skills, hooks, rules and settings. Its sign-in, sessions and history stay its own, which is what lets two accounts run at once. `sideby families <family>` prints this list for your machine, including plugin families and items you add with [`extraSharedItems`](configuration.md).

| Host | Linked to the Main Account | Copied or synced | The account's own |
|---|---|---|---|
| Claude Code | `settings.json`, `settings.local.json`, `skills`, `commands`, `plugins`, `hooks`, `themes`, `keybindings.json`, `CLAUDE.md` | MCP servers: the `mcpServers` entry of the account's `.claude.json`, kept equal to `~/.claude.json` | sign-in, the rest of `.claude.json`, sessions (`projects/`), history |
| Codex | `AGENTS.md`, `hooks.json`, `plugins`, `rules`, `skills`; `config.toml` of a subscription account | — | sign-in (`auth.json`), sessions, history; `config.toml` of an API account |
| Grok Build | `skills`, `installed-plugins` | `hooks`, `hooks-paths`, and `config.toml` of a subscription account: Grok refuses links there | sign-in (`auth.json`), `trusted_folders.toml` (copied once, then yours), sessions; `config.toml` of an API account |
| pi | `AGENTS.md` | — | sign-in (`auth.json`), sessions, everything else |
| Antigravity CLI | `settings.json` (or the account's own), `skills`, `orca-sessions` (Orca Chats) | — | sign-in (`antigravity-oauth-token` for extra accounts; OS keychain for `main`), sessions, history |

- **Linked**: change it once in the Main Account and every account sees it.
- **Copied or synced**: `sideby doctor --fix` brings the copy back in line when the Main Account's changes.
- **An API account's `config.toml`** is its own, so changing its endpoint or model never changes the Main Account's.
- An item the Main Account does not have is skipped when an account is created, and Doctor does not report it.

## Show which account a session is

Every time sideby starts an account it sets two variables for the Host: `SIDEBY_ACCOUNT` (the ref, `claude:001`) and `SIDEBY_LABEL` (the short command it was started with or owns, `cc001`, else the ref). A status line or prompt can show them. Check the family prefix of `SIDEBY_ACCOUNT` first: a Host started inside another one inherits both.

| Host | Where the badge goes | How |
|---|---|---|
| Claude Code | status line | Add `case "${SIDEBY_ACCOUNT-}" in claude:*) printf '[%s] ' "$SIDEBY_LABEL" ;; esac` to the script in `settings.json`'s `statusLine.command`. `settings.json` is linked, so one edit covers every account. |
| Grok Build | status line | Save a script that prints the badge (for example `~/.grok/statusline.sh`), then add `[ui.status_line]` with `type = "command"` and `command = "~/.grok/statusline.sh"` to `~/.grok/config.toml`. Run `sideby doctor grok --fix` to copy it to subscription accounts; an API account's `config.toml` is its own, so edit that one too. The command replaces the built-in row, so print the directory, model and context yourself (the payload has `workspace.current_dir`, `model.display_name`, `context_window.used_percentage`). Grok hides the row on its welcome screen; it appears after the first message. |
| Codex | terminal tab title | Codex's status line and title take only built-in items. Set `"accountTitle": true` in the [config](configuration.md): sideby sets the title to `[codex002]` and starts Codex with `-c tui.terminal_title=[]` so Codex leaves it, losing its own spinner in the title. |

With `sideby quota setup claude` on, the status line command is `sideby statusline-tap --orig-b64 …`: edit the script it runs, not that command. To add a status line where there was none, run `sideby quota teardown claude`, set `statusLine`, then `sideby quota setup claude --yes` again.

Claude Code 2.1.287 or later needs none of this: sideby starts it with its own mod (`--plugin-dir`, nothing is written into the account), which shows the Session Label and the current turn's output speed (`cc002 · knip cleanup · 61230c3d · 62 tokens/s`) in a dim line above the prompt, raises a toast when a [Message](commands.md) arrives, and adds `/sessions`, a pane with every running session and buttons that copy one for another AI (the band's full label and the pane run `sideby` by name, so install sideby where the terminal finds it, not only through npx). Set `"claudeMod": false` in the [config](configuration.md) to start without it.

When sideby starts pi in a terminal for you to work in (not with output redirected, `-p`, `--mode json|rpc` or a subcommand such as `pi list`; not in a terminal that restores programs after a restart, which sets `OSC7577_TOKEN`), it loads its own extension with `-e` (nothing is written into the account): pi's footer shows the output speed of the replies to your current prompt (`62 tokens/s`: output tokens, thinking included, over the time the replies took to stream). It appears after the first reply long enough to time. Set `"piMod": false` in the [config](configuration.md) to start pi without it.

Grok Build shows the speed only in its status line, which it reads from each account's own `config.toml` when it starts. `sideby speed setup grok` shows the status line it would add at the end of each Grok account's `config.toml` (a comment line and a `[ui.status_line]` table; exit 10), and adds it with `--yes`; after Grok restarts, every session shows the speed of each finished turn under the prompt (`62 tokens/s`: output tokens, thinking included, over the time the model spent writing them, without waiting for the first token, hooks or tools). An account that already has its own status line command keeps it: setup runs that command inside sideby's, which prints its output unchanged and adds the speed on the line under it (the preview shows the one `command` line it replaces; your command is kept inside the new one). Grok's built-in status line and a turned-off one cannot carry the speed and are left alone; to show the speed there, delete that file's `[ui.status_line]` section and run setup again. Nothing else in the files changes, and `sideby speed teardown grok --yes` takes the lines back out and puts your own command line back as it was. Name accounts after `grok` to change only those. `sideby speed` shows which of your AIs show the speed; the Panel has the same in Settings, "Output speed". Codex and Antigravity CLI cannot show it yet.

## API accounts

```sh
sideby new claude deepseek --api
$EDITOR ~/.claude-deepseek/proxy.env     # fill in the variables; the file stays mode 600
sideby run deepseek
```

`sideby key deepseek` types the key into `proxy.env` for you without showing it on screen (`--var <NAME>` for another variable), and `sideby try deepseek` asks the Host for one very short reply to check the account works. Not sure which address or model to use? Let your AI set it up from the vendor's docs: **Let AI set it up** in the panel's new-account dialog, or `sideby ask --task account` (see [Let AI do it](panel.md#let-ai-do-it)).

`proxy.env` uses a small dotenv subset (`KEY=VALUE`, optional `export `, quotes, `#` comments, and `$NAME` / `${NAME}` referring to a key set earlier in the same file or to `HOME`, `USER`, `LOGNAME`, `TMPDIR` or an `XDG_*_HOME` location; no other shell variable is read and there is no command substitution). Its variables reach only the launched Host process. sideby refuses to start unless the file's mode is exactly 600 and tells you to run `chmod 600`.

Name its short command after the vendor, not a number: `sideby new claude --next --api --vendor ds` adds `cc-ds` when your other Claude short commands start with `cc` (`cc001`, `cc002`), so you can tell `cc-ds` from `cc-kimi` at a glance. The panel's new-account dialog asks for the vendor when you tick the API option. For one account with several models, add short commands with arguments instead of more accounts (`sideby alias add pi-kimi pi:main -- --model kimi-coding/k3`).

To rename or remove a short command, open the account's menu in the panel and choose "Set short command…", or run `sideby alias rename cc-relay relay`. Terminals that are already open pick up the change at their next prompt: press Enter once, then type the new name.

An API account needs no sign-in: its login state is `not-needed`, shown as `key` in the LOGIN column of `sideby list`.

pi is the exception. pi can keep a `proxy.env` in any account to load provider keys, so sideby loads the file at launch but still treats the account as a subscription account that signs in with `/login`.

## Doctor

```sh
sideby doctor            # every account
sideby doctor work       # one account, or a family: sideby doctor grok
sideby doctor --fix      # apply the safe repairs
```

```
✓ claude:work subscription shared 4/4  ~/.claude-work
✗ grok:lab subscription shared 2/3  ~/.grok-lab
    fail hooks must be a real copy, not a link (host says: "Grok hooks directory has wrong type (expected real directory)")
         run `sideby doctor --fix` to replace the link with a copy

1 issue(s) can be fixed with `sideby doctor --fix`.
```

- `shared n/m` counts the Shared Items the Main Account actually has. An item the Main Account does not have (many people have no `commands` or `themes`) is skipped: no warning, not counted.
- A link whose target exists but is not the Main Account's item is a warning (`link.other-target`), since you may have set it up on purpose; where the Host needs a real file or copy, any link is a failure (`symlink-forbidden`). A dangling link is a failure (`link.dangling`). sideby never changes where a link points; it only reports.
- A real file or directory where a link belongs is reported with a command to keep it (`mv <x> <x>.local && ln -s …`). sideby never replaces it.
- Credential files (`proxy.env`, `auth.json`, `.claude.json`) are checked for type and mode 600; `--fix` sets the mode back to 600. The only content sideby reads from them is the `mcpServers` key of `.claude.json`, which it keeps in sync with the Main Account, and the identity fields shown as the account's email (`oauthAccount.emailAddress` and `organizationName` of `.claude.json`, the `email` of Grok's `auth.json` entry, the `email` claim of Codex's `id_token`); tokens are never read out, stored or shown. `--force` allows that sync to remove servers the account has and the Main Account does not.
- Backup leftovers (`*.bak*`, `*backup*`, `*.tmp*`) are counted, never touched.

Warnings alone exit 0; any failure exits 1.

### Codex MCP OAuth warning

When a non-main Codex account's `config.toml` enables a remote HTTP MCP server (`mcp_servers` with an `http://` or `https://` `url`, not `enabled = false`) and does not set top-level `mcp_oauth_credentials_store = "file"`, Doctor warns `codex.mcp-oauth-keyring-shared` on `config.toml#mcp_servers`.

Codex defaults `mcp_oauth_credentials_store` to `"auto"` (accepting `"auto"`, `"keyring"`, or `"file"`), which prefers the OS keyring (for example macOS Keychain `"Codex MCP Credentials"`). Keyring entries can be shared across different `CODEX_HOME` accounts instead of staying isolated per account. This setting covers MCP OAuth credentials only; Codex's own CLI login is separate (`cli_auth_credentials_store`, which sideby already sets to `"file"` for non-main accounts so each account keeps its own `auth.json`).

How to resolve it depends on how that account's `config.toml` is stored:

- **Regular file** (an API account, or a non-main account with its own `config.toml`): Doctor marks the warning `fixable: true`. Run `sideby doctor codex --fix` to set top-level `mcp_oauth_credentials_store = "file"` in that account's own file (only while it stays a regular file and unchanged since Doctor read it).
- **Symlink to the Main Account** (the default for Codex subscription accounts): Doctor marks the warning `fixable: false` and never writes through the symlink into `~/.codex/config.toml`. Check which Codex accounts link to the Main Account's `config.toml` first. If you want file-backed per-account storage while keeping the shared symlink, set top-level `mcp_oauth_credentials_store = "file"` in the Main Account's `config.toml` (through Codex's config settings or by editing `~/.codex/config.toml`): every linked account inherits the setting, while each account's own `CODEX_HOME` still decides where its MCP OAuth credential file is stored. Existing authorizations kept in the OS keyring are not moved automatically, so you may need to re-authorize affected remote MCP servers in each account you use. (Alternatively, route approved delegated OAuth servers through a Shared Auth Facade, as Doctor's hint notes.)

Re-run `sideby doctor codex` afterwards to confirm the warning is cleared and symlinks remain intact.

## Claude quota

sideby asks Claude Code itself for each subscription account's quota, so it needs no setup:

```sh
sideby quota claude             # 5h / 7d per Claude account, with data age
sideby quota claude --refresh   # ask again now instead of using the last answer
```

- sideby runs `claude -p /usage --no-session-persistence --output-format json` with the account's own config directory, with your hooks and MCP servers off, in a folder of sideby's own. Claude Code answers with its own login and starts no model turn: tried with Claude Code 2.1.314 on 2026-10-30, the answer cost nothing, took about 4 s and saved no session. sideby keeps only the percents and reset times; the rest of the answer (your sessions, skills, MCP servers) is never kept.
- It asks at most every 15 minutes per account, and every 5 minutes while the account is in use on this computer (a session wrote to its log in the last 5 minutes), because a long turn can fill the 5-hour limit in a quarter of an hour. The panel asks in the background while it is open, and **Refresh** in the panel or the menu bar asks again at once.
- A weekly limit for one model only (`Current week (<model>)` in Claude Code) shows under that model's name and does not decide which account is picked.
- Turn it off in the panel's **Settings › Quota checks**, with `sideby quota check claude off`, or with `"quota": { "check": { "claude": false } }` in the config. It is off in CI. A signed-out account, or one with an API key, is not asked. When an ask fails (Claude Code too old to answer, signed out), sideby says why and keeps the last numbers it had.

### Live quota during a session

While a session runs, Claude Code also hands its quota to the status line command after every reply. sideby shows whichever reading is newer, except that a newer status line number lower than the `/usage` answer for the same window is taken as old: within one window the use only grows, so the higher number shows. Auto Handoff reads only this one, so it needs a one-time, reversible change:

```sh
npm i -g sideby                   # the status line calls `sideby` on every refresh
sideby quota setup claude         # shows the diff, changes nothing
sideby quota setup claude --yes   # writes the change
sideby quota teardown claude      # restores the original file byte for byte
```

`setup` edits `~/.claude/settings.json`. It wraps your `statusLine.command` as `sideby statusline-tap --orig-b64 <base64 of your command>`; base64 keeps your command's quotes and spaces intact. If you have no status line, it sets `sideby statusline-tap`, which prints a short line such as `5h 72% · 7d 44%`. It also sets `statusLine.refreshInterval` to 30 when you have not set one, so Claude Code re-runs the status line every 30 seconds even while a session waits on background agents and the quota stays current; a value you set is kept. If an older sideby wrapped your status line without it, `sideby quota setup claude` offers just that key (`sideby doctor` and `sideby handoff status` ask for it while Auto Handoff is on). The original bytes go to sideby's state directory. Your status line output does not change; in our tests the extra cold start had a median of about 82 ms.

Because Claude Code runs the wrapper on every refresh, `setup` refuses when `sideby` is not on `PATH` or comes from the npx cache, and tells you to run `npm i -g sideby` first.

`teardown` writes the original back only if the file is still exactly what `setup` wrote. If you changed it since, `teardown` refuses and shows the diff; set `statusLine.command` back to your original command by hand (it is the base64 after `--orig-b64`), or delete `statusLine` if you had none.

Accounts that link `settings.json` to the Main Account (the default) get the status line readings from the same setup. An account with its own `settings.json` gets none until that file's status line is wrapped the same way; it still shows the quota Claude Code reports through `/usage`. Codex quota needs no setup; see [Codex quota](#codex-quota).

### Two directories, one login

Sometimes two accounts of Claude Code are signed in as the same claude.ai login, for example `~/.claude` and `~/.claude-001` with the same email and organization. Claude counts one quota for that login, but each directory only records the numbers its own sessions saw, so one could look half full and the other almost empty. sideby notices this by itself (it compares the email and organization it already shows) and:

- shows the same, freshest quota on both, with where it was read: `sideby quota` says `read from claude:001 (same login)`, the panel says so when you hover the quota;
- marks them: `claude:001 = main` in `sideby list`; in the panel they are one row, marked **2 directories · shared quota**, with the quota and its warning shown once. Open the row to see each directory with its own short command, last use and tokens, and a **Copy start command** button; the row's **⋯** menu has a part for each directory;
- never hands over between them: `sideby next` run inside a session sideby started skips the other directory of that login, and Auto Handoff skips it too, also when your `order` lists it, and says why. One exception: when a session's sign-in is gone, the other directory may take over, since it has a sign-in of its own.

Usage (tokens) still counts per directory. sideby moves or deletes nothing by itself: keep both, give one another login, or merge the extra one into the main account (below). Codex accounts group the same way when they share the email and the ChatGPT workspace: one email can belong to several workspaces, each with its own quota, so sideby also compares which workspace each directory is signed in to. It reads this from the directory's `auth.json` only to compare, never shows or keeps it, and two directories in different workspaces stay apart. Grok Build accounts group the same way when they share the email, the x.ai user and the team, read from `auth.json` the same way. Grok Build 2.0 signs in through Cursor and keeps no email: its accounts group when they are signed in as the same Cursor user, and show no email.

#### Keep one folder: merge the extra one into main

A second folder of the same login adds no quota, and it splits your sessions, project memory and short commands in two. For Claude Code, sideby can fold it into the main account:

```sh
sideby merge claude:001        # shows the plan and changes nothing
sideby merge claude:001 --yes  # does it
```

In the panel, open the row marked **2 directories · shared quota** and click **Merge into main…** on the extra directory, or open **Settings → Duplicate folders**. Both show the same plan first.

What it does, in this order:

1. Brings the folder's sessions (with their subagent records, checkpoints, plans and task lists) and its project memory into the main account. Nothing in the main account is replaced, and a memory index only gets the lines it lacks. If both folders hold the same session with different content, the main account keeps its own copy (the one a resume opens) and the other copy is kept in a `merged-from-001` folder inside that project's folder; any other file that differs is kept beside the main one as `<name>.001.<ext>`.
2. Points its short commands at the main account (`cc001` starts the main account from then on, with the arguments it had), and the same for the account AI Tasks start, its pin, its place in a handoff order and its permission to take over from another organization.
3. Moves the folder to the trash, complete, once every file has its place in the main account. Until then nothing in it is changed. Settings, skills or scripts that only this folder has are not brought over: the plan and the result name them, so copy what you still need before you empty the trash. If it has desktop app data, that goes to the trash too. Nothing is deleted.

After the merge the sessions show under the main account, and tokens are counted once.

sideby refuses, and says what to do, when the folder is not the same login as the main account, when one of its sessions still runs or its desktop app is open, when a link sits among the session files on either side (sideby never follows one), when a part of the main account really lives in the folder through a link, when it cannot read what it has to read, and when the two folders are on different disks. It checks all of this before it changes anything.

If something still stops it halfway, sideby leaves the folder where it is with everything in it (or says that something else moved it), and says how far it got: either no short command or setting was changed, or they already use the main account and the old folder still has to go. Fix what it names, then run `sideby merge claude:001 --yes` again to finish. Until then usage may count its sessions under both accounts. Use the account's name, not its short command, which may already start the main account.

There is no automatic undo, but the folder in the trash is complete: put it back and it is the account it was. The main account keeps what it got, and your short commands keep starting the main account. A file that is in both places is one file on disk, so emptying the trash leaves the main account's copy, but a tool that overwrites files in the trash would change the main account's too. Each merge is written down in `merges/` in sideby's state folder (`~/.local/state/sideby/merges/`): which files the main account got, which were kept beside its own, and what your short commands, pin and handoff order said before.

Codex and Grok Build history does not merge by moving files, so `sideby merge` is for Claude Code only. For those, keep the folder, sign it in to another login (`sideby login <account>`), or remove it (`sideby remove <account>`, which moves it to the trash with its history).

To give one of them a login of its own, click **Use another account** on its line in the panel, or run `sideby login <account>` (for example `sideby login codex:team`). You cannot do it inside the tool: Codex has no `/login`, and its `/logout` is blocked while a task runs. Your browser usually signs in as the login it already has. On macOS, a Claude Code account other than the main one therefore signs in in a private window of Google Chrome, Microsoft Edge, Brave, Chromium or Firefox (the first one installed); `--private` does this for the main account too, and `--default-browser` uses your usual browser. For Codex and Grok Build, sign out of that login in the browser before you approve, or copy the link they print into a private window. sideby says who the directory is signed in as before you start, and afterwards whether it now has its own login or is still the same one. Nothing is signed out first: if you give up halfway, the old login stays.

### Sign-in expired

A Claude Code login can expire while the account still looks signed in: Claude Code then answers `Login reached its time limit · Please run /login` in the next session. sideby notices this from the account's own session records (the last part of its 20 newest sessions) and from its quota check, never from a token. Grok and Antigravity CLI (`agy`) logins can expire the same way: their quota checks ask for a new sign-in, which sideby reads as an expired login:

- `sideby list` shows `expired` in the LOGIN column and a line ``claude:work: sign-in expired; sign in again with `sideby login claude:work` ``; `--json` has `loginProblem: { "kind": "expired", "since": … }`.
- `sideby doctor` warns `login.expired` with the same command; `--fix` cannot fix it, and warnings alone still exit 0.
- The panel marks the row **Sign-in expired** with **Sign in again** beside it (it opens `sideby login <account>` in your terminal), and shows one banner at the top while any account is expired. In a row for two directories of one login it names the expired directory. The menu bar marks the account **⚠ sign-in expired**.
- `sideby next`, pick commands, the panel's recommendation and Auto Handoff skip it until you sign in again.
- With Auto Handoff on, a Claude Code session or Orca chat whose sign-in ends goes on in the next account by itself, as it does when quota runs out. An error that is not about the sign-in (a 403, an invalid key, no network) moves nothing.
- One desktop notification per expiry says which account to sign in to. On macOS, click it to open the panel, with **Sign in again** at the top; the first time, macOS asks whether sideby may send notifications and shows the reminder only once you allow it. Your system may hold it back, so the banner and the menu bar mark stay. Turn it off with `sideby config set login.remind false --yes`.

It clears by itself after the account's next successful session or quota check. After `sideby login` (or **Sign in again**) ends well, sideby checks that account's quota once, when quota checks are on, and prints `claude:work is signed in again`; otherwise the panel says **Sign-in finished, waiting for confirmation** until the next session confirms it. Among Claude Code's messages, only its own words "Login reached its time limit", "OAuth session expired and could not be refreshed" or "OAuth access token has expired" count, in a session or in the quota check's answer: a `/login` hint or "Invalid API key" alone does not. In a session with Auto Handoff, "Not logged in" counts too. API accounts are never checked; Claude Code, Grok and Antigravity CLI (`agy`) are checked.

A Claude Code account can also lose its sign-in altogether, with no such message. sideby finds that when it next asks that account for quota, before a session fails: the account's own earlier quota check gave numbers and Claude Code now reports none for it. Among accounts signed in as the same login, sideby regularly asks only one (see [How fresh the numbers are](#how-fresh-the-numbers-are)), so that is the one checked this way; a sign-in lost in another directory of that login usually shows only once a session fails there. An account whose own quota check never gave numbers is not marked this way, because one billed through an API key or the Console answers the same. Its quota then shows as failed with `sideby login <account>` as the next step. Where it has numbers from its status line, those stay, with a note that the check failed; where only another account of the same login has a good answer, that shared answer is what you see. A check that only got no numbers (offline, for example) is tried again later and marks nothing.

## Codex quota

sideby asks the official Codex CLI for current quota every 15 minutes, without starting a conversation. **Refresh** in the Panel or menu bar, or `sideby quota codex --refresh --json`, asks again now. Turn checks off with `sideby quota check codex off --json` or the Panel's **Settings › Quota checks**; CI never queries.

Before the first successful query, local session records are a fallback. Once a query succeeds, newer session events cannot overwrite it with cached quota. If a query fails, the last reading remains with its observation time and the reason; update Codex or sign in as prompted. This was verified with Codex CLI 0.163.0.

### Limit resets

OpenAI sometimes gives a subscription a **limit reset**: a one-time credit that restores quota before a window resets by itself. Codex tells how many an account holds in the same answer as its quota, so sideby shows the count where the quota is: **1 reset available** under the account's bars in the panel (hover it for when the next one expires, when Codex says), at the end of the account's line in the menu bar, and in `sideby quota` (`limitResets` with `available`, `observedAt` and `nextExpiresAt` in `--json`). Accounts signed in as the same login share one count, shown once. Claude Code and the other tools do not tell the count, so nothing is shown for them, which does not mean they hold none. Read from the protocol of Codex CLI 0.167.2 on 2026-11-12.

### Use a limit reset

Using a limit reset cannot be undone, so sideby never uses one by itself: not in Auto Handoff, not in `sideby next`, not in Unattended Mode, not from the menu bar. You confirm each one.

**Codex.** Click **Use a reset** on the account's row in the panel, or run:

```sh
sideby quota reset codex:main          # shows the plan and changes nothing (exit 10)
sideby quota reset codex:main --yes    # uses one
```

The button is on the row when the account holds a reset and it matters: a 5-hour window at 60% or a weekly one at 85%, or a reset that expires within 72 hours. Otherwise the action is in the row's menu (⋯) and in Search. In the menu bar, **Use a reset…** under the account opens the panel on the same confirmation.

Before you confirm, sideby asks Codex for the numbers of that moment and shows the account, the other accounts of the same login (a reset applies to all of them, because they share one quota), each window with how much is used and when it resets by itself, how many resets you hold and how many are left afterwards, and when the next one expires (or that Codex did not say). Codex does not say beforehand which windows a reset restores, so sideby does not promise it either.

After you confirm, Codex itself sends the request with its own sign-in; sideby reads no credential. Then sideby asks Codex for the quota again and shows what it reports. It never changes the count or the bars by itself, so what you see is what Codex says:

- **A reset was used.** The new numbers are shown, for every account of that login.
- **Nothing was used.** Codex answered that no limit can be reset right now, or that the account holds no reset. The numbers stay as they are.
- **Outcome unknown.** No answer came in time, or Codex stopped. sideby cannot tell whether a reset was used, and says so. Click **Check again** (or run the same command again): it repeats the same request, which Codex recognizes, so it cannot use a second reset. sideby keeps that request until Codex gives a final answer. If the account has signed in as another login since, sideby does not send it from there: sign in as the original login, then check again.
- **Used; quota pending update.** The reset was used but the quota could not be read yet; the numbers update with the next check.

**Claude Code.** Its command line can neither tell how many resets an account holds nor use one. A reset is used on Claude's usage page, and then counts for Claude Code too. On an account with a window at its warning level (the Fable week included), the panel shows **Use a reset on claude.ai**; otherwise it is in the row's menu and in Search, and `sideby quota reset claude:work --open` and **Use a reset…** under the account in the menu bar do the same. It opens `https://claude.ai/settings/usage` in the browser profile you chose for the account (see [Which browser you signed in with](#which-browser-you-signed-in-with)), else in your default browser. Next to the link the panel names where it will open; click that name to open it in another Chrome browser user (`--open --profile <name>` on the command line). When sideby looked for the account's browser user and is not sure which one it is, the link asks first. sideby cannot see which login that page uses or whether it holds a reset: hover the link for the account's email and the windows that are tight, and check the page is signed in as that account. When you come back to the panel, sideby asks that account's quota once.

Which limit a Claude reset restores is Anthropic's rule, not sideby's: a reset for Fable gives back the Fable share of the week, and a reset of the 5-hour window restores that window whole. See Anthropic's [What is a limit reset?](https://support.claude.com/en/articles/17007452-what-is-a-limit-reset) and [Claude Fable 5.2 launch offers](https://support.claude.com/en/articles/17506494-claude-fable-5-2-launch-offers).

You can also ask your AI: "use a limit reset for codex:main". It shows you the plan and asks before it confirms.

Checked against the protocol of Codex CLI 0.167.2 on 2026-11-13; no real reset was used in that check.

## How fresh the numbers are

Every number has the time it was read and where it came from: hover a quota bar in the panel or an account in the menu bar, or read the age at the end of each `sideby quota` line (`observedAt` and `source` in `--json`). A model's own weekly window (such as Claude Code's Fable week) can be older than the 5-hour and weekly numbers next to it, because the status line reports only those two; such a window carries its own `observedAt`, and its own age decides whether it is marked old.

- The age is written next to the numbers only once they are older than sideby asks the tool (15 minutes; every 5 while a Claude Code, Codex or Antigravity CLI account is in use). A check that failed is marked at once.
- Numbers over an hour old are marked old, unless this computer has not used the login since they were read; use on the web or another computer cannot be seen.
- Opening the menu bar menu, the panel or the New session menu in Orca checks numbers over 5 minutes old by itself (15 for tools without a sign of use, such as Grok Build). You see the last numbers at once and the new ones take their place; there is no need to click Refresh. An account whose check fails, such as one with an expired sign-in, says so on its own row.
- When a window passes the reset time the tool gave, sideby asks that tool once more instead of waiting out the regular interval, so an account that is free again shows its room soon (an idle Antigravity CLI account is asked when you open the menu or the panel, or use it). It does this once per reset time; if that ask fails, the regular schedule goes on.
- Accounts signed in as the same login are one quota, so sideby asks one of them (the first in your order that is signed in) and shows the answer on all. At most four tools are asked at the same time, your pinned accounts first, then the ones running low, then the most recently used.
- The panel and the menu bar show what they have at once and fill in each account as its answer arrives; **Refresh** still asks everything again, and an account's `…` menu has **Refresh quota** to ask that account alone.

## Grok quota

Grok Build shows each subscription's weekly credit use in its own `/usage` screen. sideby asks the `grok` CLI for the same numbers, so it needs no setup:

```sh
sideby quota grok             # 7d used and reset time per Grok account
sideby quota grok --refresh   # ask again now instead of using the last answer
```

- sideby starts `grok agent --no-leader stdio` with the account's `GROK_HOME` and asks it for the quota. Grok makes the request with its own login; sideby never reads `auth.json` and sends nothing itself. No session is started.
- It asks at most every 15 minutes per account. The panel asks in the background while it is open, and its **Refresh** button asks again at once.
- Between asks, sideby also reads the quota Grok writes to the account's `logs/unified.jsonl` at the start of each session and after each turn, and shows whichever is newer.
- Turn it off in the panel's **Settings** (**Grok Build quota: Off**), or with `"quota": { "check": { "grok": false } }` in the config. It is off in CI.
- A signed-out account, or one signed in with an API key, is not asked. When an ask fails (Grok too old to answer, network down), the panel says why and keeps the last numbers it had.

With quota, `sideby next grok` ranks Grok accounts too, and Auto Handoff starts from Grok before the limit (see below).

## Your own order

In the panel, open **Settings** and choose **Account order and pins** (or pick **Arrange order and pins…** at the end of the sort menu). A bar appears over the list and the rows get short: drag a tool's group or an account by its grip (⋮⋮), or use the ↑ and ↓ buttons. Each move is saved at once; click **Done** (or press Escape) when you are finished, and **Undo** in the message puts back the order you started from. With the keyboard, tab to a grip and press `↑` / `↓` (`Home` / `End` for first and last).

- After arranging, the sort shows **My order**; the other sorts (by quota, name, last use) still work and keep your order for later. Tool groups stay in your order whatever the sort.
- Accounts move only within their tool. Two directories of one login are one row and move together.
- A new account goes last in its group, a new tool last of all. **Default order** in the arrange bar forgets your order.
- `sideby list` and `sideby quota` use the same order. It is stored in the config as `display`, and only changes what you see: `sideby next` and Auto Handoff still pick by quota.

### Pin an account

Open the row's **⋯** menu and choose **Pin to top**, or use **Settings › Account order and pins**, or run `sideby pin <account>`. A pinned account shows a small pin before its name and stays at the top of its tool in every sort; `sideby list` puts it first too. Up to three per tool; while arranging, pinned accounts move among themselves. **Default order** keeps your pins; choose **Unpin** in the same menu to take one off. Pins never change which account `sideby next` or Auto Handoff picks.

### Hide a tool or an account

When the list shows tools or accounts you do not use, open the row's **⋯** menu and choose **Hide this account** or **Hide all of Claude Code** (whichever tool it is), or click the eye in **Settings › Account order, pins and hidden**, or run `sideby hide pi` / `sideby hide claude:old`. A hidden one leaves the panel's list, its counts and warnings, the menu bar, and `sideby list`; a line under the list says how many are hidden, with a red dot when one of them needs a look, and **Show** brings them back for this page, marked **Hidden**. Two directories of one login are hidden together. Hiding only changes what you see: the account still starts with `sideby run`, still shows in Session History, and `sideby next` or Auto Handoff can still pick it (change the Handoff Rules to stop that). **Default order** keeps what you hid. A new tool or account is shown until you hide it.


CLI settings (also accept `--json`):

- `sideby pin claude:work` / `sideby unpin claude:work`: pin or unpin a Same Login together, at most three per Family. Repeated operations do nothing; unpin one first when full.
- `sideby hide pi` / `sideby unhide pi`: hide or show a whole tool; `sideby hide claude:old` hides one account with its Same Login. `sideby list --all` also lists hidden ones; `sideby list --json` always does, marked `hidden: true`.
- `sideby order`: show Display Order with pins and hidden ones marked. `sideby order claude work main` sets account names; `sideby order --families codex claude` sets Families. Unknown names fail. `sideby order --reset` restores default order and keeps pins and hidden ones.
- `sideby quota check grok on` / `sideby quota check grok off`: save the quota fetching switch. `sideby quota --refresh` refreshes every Family that fetches, respecting disabled checks and CI.
- `sideby update --auto on` / `sideby update --auto off`: save Auto Update immediately, without checking or installing an update.
- `sideby handoff status --json`: includes `overview.settings`, `overview.takeover` and `overview.recent` alongside readiness.

## Model and effort

Each account row shows the model and effort it runs with, for example `opus · high`; hover to see where each comes from: set by sideby for this account, the last session, or the tool's own settings (used only before the account's first session). Click it (or **Model and effort…** in the account menu) to pick a model and effort for that account alone. sideby saves the choice as that account's launch arguments in its own config (`--model` and `--effort` for Claude Code, `-m` and `-c model_reasoning_effort=…` for Codex), so accounts that share one `settings.json` can still differ, and the tool's own files stay as they are. It applies to new sessions started with sideby (a short command, `sideby run`, `sideby next`, Auto Handoff); a plain `claude` ignores it. `ANTHROPIC_MODEL` or `CLAUDE_CODE_EFFORT_LEVEL` in your shell and settings from your organization still win, and sideby cannot see them. From a terminal: `sideby model cc002 opus --effort high` (add `--yes`); `default` clears one.

## Desktop apps

On macOS, sideby can open Claude Desktop or the Codex app as one account, and keep several accounts' windows open side by side:

```sh
sideby desktop claude:work     # or a short command: sideby desktop ccw
```

In the panel, choose **Open desktop app** in the account's ⋯ menu (it says **Desktop app open** while that account's window runs; it then brings the window to the front). `sideby list` shows a DESKTOP column, and `--json` a `desktopApp` field per account.

- The main account opens the app as usual. Any other subscription account opens a new window that uses that account's directory (`CLAUDE_CONFIG_DIR`, so Claude Desktop's Code tab uses the account's Claude Code settings; `CODEX_HOME`, so the Codex app shares the account's terminal sign-in) and its own data folder, `~/Library/Application Support/sideby/<family>/<name>/`.
- When that account's window is already open, sideby brings it to the front instead of opening a second one. It never closes a window and never copies or changes the app.
- API accounts cannot open a desktop app: the apps sign in with a subscription only.
- The first time, sign in inside Claude Desktop. Close the other Claude Desktop windows while you do: the browser sends the sign-in back through a `claude://` link, and another window may catch it. Codex usually needs no sign-in in the app; run `sideby login <account>` first if the account is signed out.
- The sign-in screen may suggest your main account, for example the Codex app's "Welcome back" with your main email. Do not pick it for another account: that signs this account in as your main one. Choose to use another account, or for Codex sign in with `sideby login <account>` first.
- Claude Desktop's MCP settings, `claude_desktop_config.json`, link to the main account's when a new account's data folder is made. `sideby doctor` checks that link: it never replaces a file there. Claude Desktop often makes its own copy instead (when the main account had none yet, or when it saves its preferences); that is fine. Doctor then checks only the MCP servers in it: when they differ from the main account's, `sideby doctor --fix` (or "Fix all" in the Panel) copies the main account's servers in and keeps the rest of the file.

Known limits: every window has the same Dock icon. While another account's window runs and the main one does not, clicking the Dock icon brings that other window forward; open the main account from sideby then. After the app updates itself it restarts on the main account; open the others again from sideby. Claude in Chrome cannot pair with a window that uses another data folder. sideby opens the apps with settings they read today (`--user-data-dir`, and for Codex `CODEX_ELECTRON_USER_DATA_PATH`); a future app version may change them. An app opened from inside a Claude Code or Codex session does not inherit that session's variables. Other platforms and hosts are not supported yet.

### Grok Bot windows

Grok Bot signs in with a Cursor account. That sign-in has nothing to do with Grok Build (the `grok` command) or any account above. Grok Bot's own account menu can keep several accounts, but only one is signed in at a time. sideby gives each Grok Bot window a name, so several can be open at once, each signed in to a different account:

```sh
sideby desktop grok-bot:002    # a new name makes a new window; the same name opens it again
sideby desktop grok-bot        # Grok Bot's own default window (grok-bot:main)
```

In the panel, the **Grok Bot** group lists the windows after your accounts: whether each is open and signed in, a button to open it or bring it to the front, and **Open another Grok Bot** at the bottom (it suggests the next free name, such as `002`). `sideby list` shows the same list.

- A new window starts signed out. Sign in inside it with the account you want for that window, and close the other Grok Bot windows while you do: the browser may send the sign-in back to one of them.
- sideby shows whether a window is signed in, from what Grok Bot last wrote, but not which account: finding that out would mean reading sign-in files. Pick names that tell the windows apart.
- Each new window keeps its data in `~/Library/Application Support/sideby/grok-bot/<name>/`. `sideby desktop grok-bot:<name> --remove --yes` (or **Remove** in the panel) deletes that folder, which signs the window out and deletes its data on this Mac. Quit the window first. The main window is Grok Bot's own and cannot be removed.
- sideby opens Grok Bot with `SAND_USER_DATA_DIR` set to the window's folder, which Grok Bot 0.79.3 reads, and with `--user-data-dir`, which older versions read. It clears your own `SAND_DATA_ROOT` and `SAND_USER_DATA_DIR`, which would point the window somewhere else. A future Grok Bot version may change this.

## Which browser you signed in with

With many accounts it is easy to forget which Chrome browser user (the "Work" or "Personal" person in Chrome) you signed in to claude.ai or chatgpt.com with. sideby can find it and open the website right there. Everything is read on this computer and sent nowhere.

In the panel, choose **Open in browser** in the account's ⋯ menu. The first time, it says what it reads and offers **Turn on**. After that, an account whose browser user was found shows it after its email with a globe icon: the Google account that browser user uses in Chrome, such as **🌐 you@gmail.com** (its name when it has none), and a click opens it. From a terminal:

```sh
sideby browser --enable        # shows what it reads; add --yes to turn it on
sideby browser                 # each Chrome browser user and the accounts it signed in to
sideby browser open cc008      # open claude.ai in the browser user that signed in to it
sideby browser open grok:main --profile Work
sideby browser set codex:main "Profile 7"   # that browser user is the one; --auto finds it again
```

- sideby reads each browser user's name and the Google account it uses in Chrome, the key names (never the values) claude.ai, chatgpt.com, grok.com and the websites plugin tools declare keep in Chrome's Local Storage, and the account id in each Claude, Codex, Grok or plugin tool login file, only to compare. It never opens cookies, saved passwords or the Keychain, and never changes Chrome.
- "Signed in to" means that browser user's data shows a sign-in as that account. Websites keep this data after you sign out, so one account can show up in several browser users. Then sideby keeps only those whose Google account in Chrome is the account's login email; an account found nowhere gets the one browser user whose Google account is its login email.
- When it still picks the wrong one, click **Change** next to it in the panel (in the account's details), then **This is the one** next to the right browser user. sideby keeps your choice and uses it from then on; it shows **Your choice**, and **Let sideby find it again** undoes it. Only sideby's own config changes, never Chrome.
- Only Google Chrome, on macOS and in WSL (where sideby uses the Chrome installed on Windows), for now. The websites can change how they store data; when they do, sideby finds nothing and says so.

## Context tuning

Every Host compacts a session by itself once its context grows past a threshold. `sideby tune` replays your last 7 days of local sessions against other thresholds and estimates which one spends the fewest tokens:

```sh
sideby tune                  # every account
sideby tune claude:work      # one account, or a family such as `claude`
```

It is an estimate, not a measurement: a different threshold changes what the summary keeps, which the records cannot show. Claude gets a suggested value per model (needs 200+ calls of that model in the window and at least one recorded compaction). Claude Code also compacts by itself when a conversation has sat idle for about an hour (just before its one-hour prompt cache runs out) and holds 200K tokens or more. That is separate from this size, which only controls compaction while you work; most of the compactions in a typical log are the idle kind, and the page says how many. Claude Code accepts sizes from 100K to 1M tokens, so sideby never suggests anything below 100K; when 100K is the cheapest, that is the answer ("as low as it allows"). Codex only shows how large the context was when it compacted, because its default threshold has no public source. Grok and pi have none.

Nothing changes until you say so. Open the panel's **Context tuning** tab (or an account's menu), and press **Use 80K**: sideby first shows the file and the change (and which other accounts share that file), and only writes after you confirm. It writes one key, `autoCompactWindow`, in that account's `settings.json`, keeps everything else, and one click on **Undo** puts it back. Sessions already running keep the old value; new ones use the new one. The same from a terminal:

```sh
sideby tune apply claude:work            # shows the change, exit 10
sideby tune apply claude:work 120k --yes # writes it (leave the size out to take the suggestion; `default` removes it)
sideby tune undo claude:work --yes       # puts the old value back
```

Under the suggestion each Claude account also has a **size menu** (Default, common sizes, the suggested one marked): pick one and press **Use this**; the same preview, confirmation and undo apply. Choosing Default removes the key.

Accounts that link `settings.json` to the Main Account share one file, so they share one setting: the panel shows one card for them (the suggestion follows the model used most among them), each account's own numbers sit under "Details for each account", and the confirmation names every account the change reaches. To show your current value, sideby reads exactly that key (Claude) or `model_auto_compact_token_limit` from `config.toml` (Codex), and nothing else in those files.

## Network check

Many people reach Claude and Codex through a proxy or a company network. When the proxy stops, or a node in the wrong country is picked, requests leave from somewhere else, and the vendor may flag the account. The network check stops Claude and Codex before that happens. It guards against an accident for someone who is in a supported region; it does not make use from an unsupported region allowed.

Turn it on in the panel under **Settings › Network check**: sideby first shows where your requests leave from now, then you tick the countries they may leave from (sideby never ticks one for you, not even the current one) and switch it on. Each change saves at once, and the note that confirms it has **Undo**. From a terminal:

```sh
sideby network allow US JP --yes   # the countries your requests may leave from
sideby network on --yes            # turn it on
sideby network                     # the setting and the newest result per address
sideby network check               # ask now
sideby network diagnose            # offline route, TCP listener and cached Guard state
sideby network ip lock --yes       # optional: also allow only the exit IP you have now
```

**Exit IP limit (optional).** Checking the country does not notice a proxy that moves to another node in the same country. To catch that too, list the exit IPs your requests may leave from: with a list, a request goes through only when its country is allowed and its exit IP is one of them; an empty list (the default) means any IP. In the panel the dialog shows your current exit IP with **Add current IP**, a box to type one, and each allowed IP as a chip you click to remove. From a terminal, `sideby network ip lock --yes` asks `api.anthropic.com` and `chatgpt.com` for the IP you have now and adds it (both, when your proxy sends them through different nodes); `sideby network ip add <ip> --yes`, `ip remove <ip> --yes` and `ip clear --yes` change the list, and `sideby network ip` lists it. Messages that stop something never show an IP; they say the exit IP is not in your list and point to `sideby network ip lock`. The list applies while the check is on, holds up to 20 IPs, and can be changed while it is off. A value in it that is not an IP address blocks everything while the check is on; `sideby network ip remove '<value>' --yes` takes it out.

**Diagnose connection** in the panel, or `sideby network diagnose --json`, is manual and read-only. It sends no trace: it shows the selected proxy reduced to scheme, hostname and port (or `direct`), a loopback TCP listener result, and cached Guard results with their check times. It never resolves or connects to a remote proxy and does not invent a port for a non-HTTP proxy that omitted one; the CLI also skips generic update and Unattended-ended notification side effects. This works the same for direct, HTTP and SOCKS settings from Clash, v2rayN or another proxy app. A reachable listener does not prove HTTP CONNECT, SOCKS or upstream connectivity. Guard supports HTTP CONNECT only, so `guardSupport: "unsupported"` on a SOCKS or HTTPS route means configure an HTTP proxy or use direct; sideby does not switch the exit. **Let AI diagnose** opens a separate fixed read-only task with these facts; `sideby ask --task network-diagnose` gathers the same current facts itself. URL userinfo is removed before preview or task-file writing, unrelated context and install/write commands are excluded, and the task never changes network settings or code. Opening the Network dialog still keeps its existing automatic online check.

While it is on, sideby checks before it starts a Claude or Codex account, and before each message and tool call in a session it started. When the country is not allowed, or cannot be told (the proxy is off, the network is down), the start, the message or the tool call is stopped with the reason and what to do. Inside a session it first asks again for up to about 30 seconds, so a short outage does not drop a message, such as a background task's notice, that the tool will not send again. When such a message is stopped in a Claude session all the same, sideby keeps it and hands it to the session once the network is right again, so the session does not wait for nothing; the panel shows a banner with **Check again**. To go on once anyway: `sideby run <account> --ignore-network`. To stop checking, `sideby network off --yes` (or the switch in the panel); sessions already running follow it at once, and a message stopped in a session says so. Not sure what to allow, or something was blocked? **Let AI help** in the dialog or on the banner opens a task with your own AI: it checks where you are, asks which countries, and changes the setting only after you agree.

- sideby asks the vendor's own `/cdn-cgi/trace` (`api.anthropic.com`, `chatgpt.com`) through the account's proxy settings, so the check takes the same route as the requests. It sends no credential, account or identity, and its cache keeps only the country and a hash of the address; an exit IP you allow is kept in clear in the settings file. A result is reused for 60 seconds, so most messages wait for nothing; a change of Wi-Fi or VPN is noticed at once, a node switch inside a proxy app within about a minute.
- Only sessions sideby starts are checked. Running `claude` or `codex` directly is not.
- Codex runs the hook only after you trust it once: type `/hooks` in that account and trust `network-hook`. Until then Codex is checked only before it starts. A Claude session started with its own `--settings` is also checked only before it starts.
- API accounts (signed in with a key, on any endpoint) are never checked. An `http://` proxy is supported; a SOCKS proxy cannot be checked through and is treated as "cannot tell".
- A changed exit address in the same country is only a notice, unless you listed allowed exit IPs.
- The switch, the countries and the allowed exit IPs are kept in `~/.config/network-guard/config.json`, a file other network check tools can share, and results in `~/.cache/network-guard/`. A setting from an older sideby is moved there once, the first time; if you delete the file later, the check is off. Change it with `sideby network` or the panel rather than by hand.

## Unattended Mode

You leave several accounts working overnight and find a session in the morning stopped on a question, or on a confirmation Claude Code shows even in bypass mode. Unattended Mode is a state of the whole computer that says nobody is there to answer. While it is on, the Claude and Codex sessions sideby starts do not stop to wait:

- The model is not allowed to ask. It goes on with the recommended option where the choice can be undone, and puts the question and its choice in its final report. Anything hard to undo (deleting, sending or posting something, publishing, deploying, paying) it skips, and records with `sideby unattended defer "<one sentence>"` when the refused question did not already cover it, unless your own rules or project docs already give standing permission for that kind of action. Each question it could not ask is kept too: these are your **Pending Decisions**.
- When the model ends its turn on a question written as text instead ("Want me to …?", "pick one when you're back", or a "需要你拍板" / "Needs your decision" line anywhere in the message, even with a long report after it), the session is sent on once more with the same instructions, and the question is kept as a Pending Decision. A turn that ends on a finished report stops as usual.
- In Claude sessions, a permission prompt Claude Code is about to show (such as "Dangerous rm operation not ruled out", which appears even in bypass mode, and also in background subagents) is answered with "no" before it shows. The model reads how to do the step without a prompt (literal paths, `"${VAR:?}"` for a variable in an `rm` target, plain bash, `rm` as a command of its own) or skips it and records why. Each refused request is kept as a Pending Decision too, with the subagent it came from. For a shell command it keeps only the program and the AI's own note on the step, so a password in the command is never copied; the whole command stays in the session.
- In Claude sessions, a form an MCP server wants you to fill in is declined without showing it, and what the server asked is kept as a Pending Decision.
- In Claude sessions, a turn that stopped on a passing error (the server was overloaded or failing, the connection dropped, or a rate limit that is not your used-up quota) is started again after 1 minute, then 2, then 4, with a note to check what is done and continue where it stopped. If it fails a fourth time in a row, the session is left and a Pending Decision says why, so you can continue it in the morning. A used-up quota is left to Auto Handoff or to Claude Code's own wait for the reset.

Turn it on when you leave, or give it a schedule:

```sh
sideby unattended on --until 07:30                # also --for 4h, or --slot-end; at most 72 hours
sideby unattended off                             # inside a Slot or when-away: pauses automatically
sideby unattended pause --for 1h                  # pause Schedule + when-away (or `pause off` to resume)
sideby unattended ask-while-here on               # Slots pause while you are active on this Mac
sideby unattended when-away on                    # turn on automatically after 5+ min locked or 10+ min idle
sideby unattended schedule preset weeknights      # Monday to Friday, 23:00 to 08:00
sideby unattended schedule add --days sat,sun --from 01:00 --to 09:00 --name "Weekend nights"
sideby unattended                                 # effective status, policy, desktop presence, pending count
sideby unattended pending                         # what waits for you, by project; pending done <id> or --all
sideby unattended pending reopen <id>             # put back one you marked done by mistake
sideby unattended pending --urgent                # only the ones that wait for your OK
sideby unattended pending seen <id>               # you looked at it: off the badge, still open
```

Each Slot of the Schedule is days, a start and an end in this computer's time zone; an end before the start is the next morning, and Slots that overlap count as one; Slots that cover every hour of the week never end, and `off` or `pause` then pauses until you resume or turn it on again. `on` without a time lasts until the current or next Slot ends, else 12 hours; manual `until` stays separate from any later Slot that also overlaps. `ask-while-here` (automatically set to `true` when you add your first Slot on macOS unless you turned it off) lets Slots ask normally while your local macOS screen is unlocked with recent input (without ever logging keystrokes), while `when-away` starts Unattended Mode outside Slots when your Mac locks or sits idle for 10+ minutes; `pause` temporarily pauses both automatic rules (`off` while `when-away` is active creates a 1-hour pause). Every change prints the command that undoes it. To make one session unattended whatever the Schedule says, start it with `--unattended`: `sideby run <account> --unattended`, `sideby next <family> --unattended`, and the same after a short command or a pick command (`ccw --unattended`). Your AI can do all of this for you: tell it you are leaving for the night.

- It covers the Claude and Codex sessions sideby starts after you first use it: sideby adds its hook to each of them (through `--settings` for Claude, `-c hooks` for Codex) and writes nothing into the account folders. Once enabled with `sideby unattended setup agy --yes`, all local Antigravity CLI (`agy`) sessions are also covered for questions, and once enabled with `sideby unattended setup grok --yes` (it adds one file, `~/.grok/hooks/sideby-unattended.json`), Grok Build sessions of the main account are too; `sideby doctor grok --fix` copies that file to your other Grok accounts. Sessions started earlier, pi, desktop apps and `claude` or `codex` run directly are not covered, and a Claude session with its own `--settings` is not covered either.
- Codex runs the hooks only after you trust them once: type `/hooks` in that account and trust both `unattended-hook` entries (one before a question, one at the end of a turn). Codex keeps that trust per account: when a hooks file the accounts share changes, each Codex account shows a hooks review once more at its next start, until you trust the changed hooks there. Both Codex and `agy` cover questions only and follow Desktop Presence, though prompts already opened before stepping away keep waiting. Claude sessions gain full question, permission, MCP form and retry coverage.
- The hook reads the Schedule, manual state and local Desktop Presence on every call, so a session started at 22:30 adapts automatically as Slots start or when your Mac locks/unlocks, without a restart. When the hook itself fails, the session behaves as it would without the feature.
- Back in the morning, `sideby unattended pending` lists them by project (the repository the session worked in; a worktree counts as its repository), untouched ones first. Most of the time you answer in the session itself and never mark anything done, so sideby reads each session's own record (Claude and Codex) and marks one **you wrote in the session afterwards** when you typed there after it was kept. That only says you were there, not that it was finished, so look at each one, then mark it with `sideby unattended pending done <id>` (several: `--ids <a,b>`); `reopen <id>` puts back one marked by mistake. Slash commands, messages from other sessions, background notifications and sideby's own notes do not count. It only reads the records, keeps only the times, and calls no model.
- The few that need your own go-ahead come first: **Waiting for your OK** at the top of the Unattended page lists the untouched ones that ask to deploy or release, send a message, push or merge into a shared branch, delete, change production or pay (`sideby unattended pending --urgent`). Fixed rules pick them, never a model. The menu bar item shows how many, and a Portal that shows sideby can show a badge that opens this list (`#urgent`). **Seen** takes one off the badge and keeps it until you mark it done.
- Records about one matter show as one card: a question and what the session left undone about it, kept in the same session within 15 minutes of each other, are listed together with a count and one **Done (N)** that marks exactly those rows (its Undo puts them back). The session is told its question is already kept for you, so it records something else only when the question did not cover it.
- Pending Decisions stay on this computer until you mark them done, and are deleted 30 days after that. When a stretch ends, sideby tells plugins once (the `unattended.ended` event, see [Plugins](plugins.md)), so a plugin can pass it on to your own notifier; sideby itself sends nothing.
- Back early? Just type in the session you want: a Claude session you type into asks you as usual again, its questions and confirmations included, for 30 minutes after each message you send (suspended once the local screen has been locked for 5 minutes, resuming on unlock; a shorter lock changes nothing). Every other session follows Unattended Policy, and nothing needs turning back on. The first time, the session shows one line saying so. Only what you type counts: not a background task's notification, not a message from `sideby send` or another session, not the prompt sideby started the session with, and nothing the AI does. Something that types into a terminal for you (tmux `send-keys`, for example) looks like you to Claude Code and counts for that session. The exception is text a terminal manager's agent orchestration types for you, such as Orca's `orca orchestration` task hand-off and message notices: it does not count. Sessions started before this version, and Codex sessions, do not have it. `sideby unattended` lists these sessions; `sideby unattended off` or `pause` turns it off everywhere.
- Walked away from a question? A question or a confirmation a Claude session shows you waits 10 minutes (or continues once the screen has been locked for 5 minutes and then 60 seconds more while Unattended Policy authorizes it, unless set to `off` / Never). If nobody has answered by then and Unattended Policy is active, the session goes on as above: the recommended choice where it can be undone, and "no" to the confirmation, never "yes". A turn that ended on a question in plain text goes on the same way. Each one is kept with how long it waited ("no answer for 10 min"). While Unattended Policy is off the question keeps waiting, and goes on once a Slot or `when-away` triggers. `sideby unattended wait 30` changes the wait (1 to 120 minutes); `sideby unattended wait off` makes questions wait for you however long. A background subagent's confirmation, and Codex, still wait for you. With `when-away` and no Slot open, a question is never refused unseen: it shows first and waits like this, and the note the session reads says it ends when you are back.
- `sideby config unset unattended` stops adding the hook to new sessions.
- An eval harness that runs sessions to test a model sets `SIDEBY_EVAL=1`: questions and confirmations are still refused, but nothing is kept in your Pending Decisions.
- The Panel has a page of its own, **Unattended** (`sideby ui --page unattended`), and the macOS Menu Bar shows status, one-click toggle and pending decisions too: three clear states (**Asking normally**, **Paused**, **Unattended**), **Turn on now** / **Pause** / **Resume automatic rules**, **Turn on when away from this Mac**, **Ask normally while at this Mac** under the Schedule, **Asking you as usual**, **If nobody answers**, Pending Decisions by project, and where it works.

## Progress updates

A Claude session often starts subagents or long commands in the background and then waits for them. While it waits it says nothing, so after a long silence you cannot tell whether it is still waiting, stuck or done. With progress updates on, sideby wakes a waiting Claude session every 30 minutes (or as often as you pick), and it tells you in one or two sentences what it is waiting for, how long it has been, and whether there is new output.

```sh
sideby progress on               # every 30 minutes
sideby progress on --every 15    # another interval, 1 to 240 minutes
sideby progress off
sideby progress                  # on or off, and how often
```

- It is off by default, because each update is one model turn, which reads the whole conversation: it uses quota. A longer interval uses less.
- Only while background work runs, and never while a turn is running (a reminder never follows an answer), so it stops by itself when the work is done or you type something.
- Turning it on reaches Claude sessions sideby starts from then on. Turning it off, or a new interval, also reaches sessions already running.
- No updates while you are away (Unattended Mode), unless you typed in that session in the last 30 minutes.
- With Auto Handoff on, a session hands over as it would without these updates.
- Codex is not covered: it has no way for sideby to wake a waiting session. Grok, pi and sessions started without sideby are not covered either.
- In the Panel: **Settings › Progress updates**, with the interval (5, 10, 15, 30 or 60 minutes; 30 when you turn it on) under the switch. Or ask your AI: "While background tasks run, tell me every 30 minutes what my sessions are waiting for."

## Remote Control

Claude Code's Remote Control connects a session to claude.ai/code and the Claude mobile app, where every device signed in to that claude.ai account can read and continue it. Turning on "Enable Remote Control for all sessions" in `/config` saves `remoteControlAtStartup: true` in `settings.json`, and since accounts usually link that file to the main one, every account connects.

When that is on, the panel shows a banner with **Turn all off**. It first lists each settings file, the change (`remoteControlAtStartup true → false`) and the accounts that use it, and writes only after you confirm; the toast that follows has **Undo**. **Keep it on** hides the banner in that browser. Either way, **Settings** at the top right keeps a **Remote Control** row with the current state (On, Default or Off). It opens the list with a switch, **New sessions start it by themselves: On / Off**: moving it shows each file's change, and **Turn on** or **Turn off** writes it (turning it on first says that every device signed in to the account can read new sessions); **Undo last change** puts back what sideby replaced; the Settings button has an orange dot while it is on. The same from a terminal:

```sh
sideby remote-control            # each settings file: on, default (Claude Code decides), off
sideby remote-control off        # shows the change, exit 10
sideby remote-control off --yes  # writes it
sideby remote-control on --yes   # turns it back on for every account
sideby remote-control undo --yes # puts back what was there
```

It only stops sessions from connecting by themselves: you can still run `/remote-control` in a session when you want it. Sessions already running stay connected until you restart them. sideby writes that one key, keeps everything else in the file, writes a linked file at its real target, and never creates a `settings.json` (an account without one should share the main one first: `sideby doctor --fix`). API accounts never sign in to claude.ai, so the banner leaves them out.

## Advisor

Claude Code's Advisor lets a session ask a stronger model (Fable, Opus or Sonnet) for advice at key moments. The model is saved as `advisorModel` in `settings.json`; `/advisor` in a session changes it. Claude Code hides the whole feature until Anthropic turns it on for you, so `/advisor` may answer "Unknown command: /advisor".

In the panel, **Settings** → **All settings…** → **Accounts** → **Advisor (ask a stronger model)** shows the current model (the Command Palette finds it as "advisor" too). Pick Fable, Opus, Sonnet or Off: each settings file shows its change (`advisorModel not set → "opus"`) and the accounts that use it, and **Use Opus** (or **Turn off**) writes it; the toast has **Undo**, and **Undo last change** stays in the dialog. Picking a model also turns on **Unlock /advisor in sessions sideby starts**, a switch you can turn off on its own. The same from a terminal:

```sh
sideby advisor                  # each settings file's model, and whether sideby unlocks /advisor
sideby advisor opus             # shows the change, exit 10
sideby advisor opus --yes       # writes it and turns the unlock on
sideby advisor off --yes        # removes the key
sideby advisor undo --yes       # puts back what was there
sideby advisor unlock off --yes # stops unlocking, keeps the model
```

While the unlock is on, every Claude session sideby starts (`sideby run`, short commands, pick commands, `sideby next`, Auto Handoff, Let AI do it) gets `CLAUDE_CODE_ENABLE_EXPERIMENTAL_ADVISOR_TOOL=1`; nothing is written for it. Sessions you start with plain `claude` get the Advisor only once Anthropic turns it on for you. If a session says "Advisor unavailable", Anthropic has not enabled it for that account yet, and sideby cannot change that. The Advisor uses more quota; choose a model at least as strong as the one the session runs. Restart running sessions to pick up a change.

If `/advisor` answers "/advisor isn't available in this environment", a setting is turning off Claude Code's experimental features: usually `"env": {"CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS": "1"}` in `settings.json`. sideby points it out (the panel shows **Turned off by a setting**), and when you pick a model the same preview lists `env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS "1" -> removed`. Removing it also turns Claude Code's other experimental features back on; nothing is written until you confirm, and **Undo** puts it back. Off never touches it. If you also have API accounts (say `claude:deepseek`) that share that file, their gateway may need the variable, because it stops Claude Code from sending `anthropic-beta` headers some gateways reject. Then the same preview also lists `sideby config: claude.apiBetasOff false -> true` and names them: from then on sideby adds `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1` whenever it starts a Claude API account (a value in its `proxy.env` still wins), so the variable leaves the shared file without breaking them. API accounts are only ever started by sideby, so none is missed. `sideby advisor` says whether this is on, and **Undo** turns it back off with the file; `sideby config set claude.apiBetasOff false` turns it off on its own. If the variable is set in your shell instead, sideby leaves it alone: remove it from your shell profile, because it hides the Advisor in every session, those sideby starts too.

sideby writes only `advisorModel` (or removes it for Off) and, with a model choice, that one `env` entry; it keeps everything else in the file, including the other `env` entries, writes a linked file at its real target, and never creates a `settings.json` (run `sideby doctor --fix` first). API accounts are left out: the Advisor needs a Claude sign-in.

## Folder trust

The first time a Claude account opens a folder, Claude Code asks "Is this a project you created or one you trust?" and remembers the answer for that account only. Start another account in the same folder and it asks again; pressing Enter there picks "No, exit" and ends the session, which also stops an Auto Handoff at the next account's first screen.

Turn on carried trust and sideby reuses the answer you already gave: before it starts an interactive Claude session (`sideby run`, short commands, pick commands, `sideby next`, Auto Handoff, Let AI do it), when that account has not trusted the folder and another of your Claude accounts has, sideby copies that one trust mark into the account's `.claude.json` and prints one line:

```
sideby: claude:work now trusts ~/code/app, as claude:main does (claude.carryTrust; undo: sideby trust undo)
```

```sh
sideby trust                    # on or off, and what sideby copied
sideby trust on                 # shows the change, exit 10
sideby trust on --yes           # turns it on
sideby trust --dir ~/code/app   # while on: whether each Claude account trusts that folder
sideby trust undo --yes         # takes back what sideby copied
sideby trust off --yes          # stops copying; keeps what was copied
```

In the panel it is **Settings** → **All settings…** → **Folder trust**: one switch, **Reuse trust from my other Claude accounts**, and, once sideby copied something, **Review** lists each copy with **Remove**.

It follows Claude Code's own rules and copies the same entry, never a wider one: in a git repository the trust of the repository's main checkout (a linked worktree uses its main checkout's), elsewhere the trust of the folder or a parent folder, never your home folder or `/`. A trusted parent folder does not cover a git repository inside it. Where sideby cannot tell from the files (a submodule, a separate git folder), it copies nothing; it never runs `git` in the folder. It never trusts a folder none of your accounts trusted.

sideby writes only `projects["<folder>"].hasTrustDialogAccepted` (for the main account in `~/.claude.json`), keeps everything else in the file, never writes through a link, never creates the file, and skips the copy when Claude Code changed the file at the same moment; then it says so and Claude Code asks as before. Of `.claude.json` it reads nothing but that field. `sideby trust undo` takes a copy back only while it still holds what sideby wrote, and keeps anything Claude Code added since. A headless run (`-p`), `sideby login` and sessions you start with plain `claude` copy nothing.

## Shared memory

Claude Code remembers what it learns about a project (auto memory: a `MEMORY.md` index and a few notes), but each Claude account keeps its own copy. Move a task to another account and it starts that project without what the first one learned.

Turn on shared memory and every Claude session sideby starts in another account (`sideby run`, short commands, pick commands, `sideby next`, Auto Handoff, Let AI do it) reads and writes the main account's memory of that project, `~/.claude/projects/<project>/memory`. sideby passes that folder to Claude Code in its own `--settings` file; nothing is linked, because Claude Code refuses memory writes through a link.

```sh
sideby memory                    # on or off, where this folder's memory goes, what still waits to be moved
sideby memory on                 # shows the change, exit 10
sideby memory on --yes           # turns it on
sideby doctor claude --fix       # moves memory your accounts already wrote into the main account
sideby memory off --yes          # stops sharing; memory already in the main account stays
```

In the panel it is **Settings** → **All settings…** → **Shared memory**: one switch, **Share project memory across my Claude accounts**. **Fix all** on the Accounts page moves what accounts wrote on their own.

The project is the one Claude Code uses: a git repository's main checkout (every linked worktree and subfolder shares it), elsewhere the folder itself; sideby never runs `git` in the folder. Where it cannot tell (a submodule, a separate git folder), the session keeps the account's own memory and the launch says so. The main account itself, a headless run (`-p`) and a session you give your own `--settings` keep their own memory too.

Sessions started with plain `claude`, or by an app that picks the account itself, still write the account's own memory. Doctor reports it, and its fix moves it into the main account: a project the main account does not have moves whole; a note with the same name and other content is kept beside the main one as `<name>.<account>.md`; `MEMORY.md` gets the lines it lacks; the moved files go to the trash in one folder. A file that changes while it moves stays for the next fix. A project where a session of that account is running waits until it ends: Doctor names the project and the session, and offers no fix while every project waits. Doctor also warns when a `MEMORY.md` lists a note that is missing or misses one that is there (two accounts writing at the same moment can overwrite it), and when Claude Code seems to name project folders differently from sideby; then turn shared memory off until you update sideby.

## When an account hits its limit

```sh
sideby next claude              # pick the account with the most quota left and start it
sideby next codex --dry-run     # only show the pick
sideby next claude -- --model opus  # Host arguments go after --
sideby next claude --among work,lab  # pick only from these accounts
```

When you name a model, as in the third line, an account that has used up its own weekly quota for that model (Claude has one for Fable) is passed over too. Short commands such as `cc` do the same: `cc --model fable`. When you name none, accounts where every model still has quota go first, so you need not remember which one ran out.

`next` ranks the family's accounts by how close each one is to its limits, starts the one furthest from them, and lists the rest with why they were left out:

```
   ACCOUNT        STATE       NOTE
→  claude:work    ready       closest to its limit: 7d 87% of 95%
   claude:new     unknown     no quota data yet
   claude:key     api         left out; add --include-api to use it
   claude:lab     low         past its limit: 5h 91% of 85% (limits 85% for 5-hour, 95% for weekly windows) until 14:30
   claude:main    full        used up; back at 16:00
```

- Each window has its own limit, so the account you move to has room to work. A 5-hour window at 85% or more, or a weekly (or longer) window at 95% or more, puts an account behind every account with more room. Both lines move with the Auto Handoff threshold: 10 points below it for 5-hour windows, the threshold itself for longer ones. One full 5-hour window costs only about a fifth of a week, so a week at 87% still leaves several 5-hour windows of work.
- Among the accounts under their limits, the one with the most room per running session goes first: its room divided by the sessions already running on its login, plus one. So when you start many tasks at once, they spread over your accounts instead of all landing on the emptiest one. A start sideby has just made counts as a running session for up to two minutes, until it shows up. The note names the window that decides and the sessions running: `7d 87% of 95%; 2 running`. A window whose reset time has passed counts as empty again.
- An account whose weekly quota resets within 24 hours goes first, so its room is used before the reset throws it away, as long as every window is still at least 10 points under its limit (with less, a new session would soon hand over again): `Next: claude:006 (its weekly quota resets tomorrow 4:59 PM with 23% left, so it goes first)`.
- When every account is past its limit, `next` still starts the one with the most left, as long as none of its windows is used up, and says so: `Next: claude:lab (every claude account is past its limit (85% of a 5-hour window, 95% of a weekly one); this one has the most left, 5h 91% of 85%)`. It may run out soon. Auto Handoff never takes over this way.
- Accounts without quota data yet come after the ones with known room. API accounts cost money per request, so they join only with `--include-api`.
- When every signed-in account has a window used up, nothing starts and sideby tells you which one comes back first. When no account has quota data yet, nothing starts either: the pick would only be a guess. `sideby quota claude` shows why, or choose with `sideby run`.
- The new account starts a new session: each account keeps its own sessions. Ask the old session for a short handoff note and paste it in.
- Claude, Codex and Grok; pi publishes no quota, so `next pi` lists the accounts for you to choose.
- Two directories signed in as the same login share one quota (see [Two directories, one login](#two-directories-one-login)); run inside a session sideby started, `next` never picks the other one.

sideby recommends; you start the account. It never switches or rotates by itself unless you turn on Auto Handoff below (see the FAQ). The panel marks the same pick as **Suggested** in each family; click it to see why and to copy the command.

## Auto Handoff

Off by default. The easiest way to turn it on is the panel's **Auto Handoff** page: press **Turn on**, read the list of what sideby will change (its settings, the Claude quota display, the Grok hook), and confirm once. The page then shows where each account's work goes next and the recent hand-overs, and finishes any step that is still missing. Under **Handoff rules** the page lists every rule in plain words, on or off, each with its switch: switching between accounts of the same tool, moving on to other AI tools and in which order, and letting API accounts take over. A change saves at once and the note that confirms it has **Undo**. From a terminal, use `sideby handoff enable` (it shows the config change first; add `--yes`); `sideby handoff status` lists, family by family, what is still missing and the command for each. When it is off and an account passes the threshold, sideby says so once a day after the session ends, and the panel shows a hint with **Set up**.

With it on, a session that sideby started (`sideby run`, a short command or `sideby next`) hands its task to the next account when its quota runs low: the old session writes a handoff brief, sideby ends it, and the next account starts a new session from that brief in the same terminal.

A Claude chat in Orca takes part too, from the first message sideby starts after you update: the next account goes on in the same chat, also when the limit was hit first or the chat is opened again later. sideby adds one message to the chat that says where the work came from. Chats of other AIs in Orca do not take part yet, and a chat moves only between Claude accounts. A chat that stands still is listed on the panel's **Auto Handoff** page and by `sideby handoff status`: either it waits until an account can take over and then goes on by itself, or it needs one message from you.

Orca has a switch of its own, **Switch accounts automatically** (off by default), which moves chats between the accounts saved in Orca. When Orca has Claude accounts saved, use only one of the two for Claude: turn Orca's switch off, or keep it for other AIs and pause the Claude accounts in Orca. The **Auto Handoff** page and `sideby handoff status` remind you when this applies.

```sh
sideby handoff status
sideby handoff rules                        # every rule in plain words, and where each account's work goes now
sideby handoff enable --order claude=codex001,cc002 --yes
sideby handoff enable --same-family --yes   # cc001 → cc002 too; read the risk below first
sideby handoff enable --other-ai --ai-order claude,codex --yes   # Claude full → Codex
sideby handoff enable --api --yes           # API accounts last; billed per use
sideby handoff disable --yes
```

The same settings live under `handoff` in the config file (see the [configuration](configuration.md) schema).

- **When.** At 80% of the fullest window (`prepareAt`) the session is asked to start a brief and keep it current; when a window is about to run out, it finishes the current step, updates the brief and ends its turn. "About to run out" is measured per window (`adaptive`, on by default): once the session has finished a turn, a window hands over when it has less room left than 1.5 times its largest recent turn, between `prepareAt` and 99%. Light work in the 5-hour window goes on to about 97–99%, heavy work hands over earlier, and the weekly window usually at 98–99%. Before a turn is measured, and with `adaptive: false`, every window hands over at 95% (`threshold`). The messages and the terminal name the window, for example "weekly (7d) quota is at 98%, back at Sun 20:00", so a weekly hand-over is not mistaken for the 5-hour one. The brief counts as finished only when it ends with the line `<!-- handoff brief complete -->`; otherwise the session is asked once more, and then sideby keeps what it wrote and adds what it finds in the session's records. If the window resets within 30 minutes (`waitIfResetWithinMinutes`), sideby waits instead: the session keeps its context and Claude Code continues it by itself at the reset. When the quota reaches 95%, the session shows a line saying so, and a desktop notification follows when the limit is hit (terminals that support OSC 9 or 777, such as iTerm2, WezTerm and Ghostty). To move on now instead, type `! sideby handoff ready` in the session: the `!` runs it without the model, which cannot answer at the limit. sideby waits only when the session will go on by itself: for Claude Code while "Continue automatically at usage limit" (`autoContinueAtUsageLimit` in the account's `settings.json`) is on, its default; sideby does not see the setting in managed or project settings. Codex and Grok never wait.
- **Where to.** `policy: "order"` follows your list (accounts or short commands, any family); without it sideby picks the family's account with the most room per running session (as `next` does), then, with `otherFamilies`, other tools in `familyOrder` (each by most room), then, with `api`, API accounts. Each account is used once per chain, unless the quota window it handed over for has reset since (then it is a candidate again, under the same rules); an account you handed over from by hand comes back once its own quota shows room (every window under its limit, see [When an account hits its limit](#when-an-account-hits-its-limit)), not while its quota is unknown; a full or signed-out account is skipped (so is one whose 5-hour window is 10 points below your `threshold` or whose weekly window is at your `threshold`: 85% and 95% with the default 95%), and so is an account of another organization (compared by organization, else by email domain) unless it is listed in `crossOrganization`. An account signed in as the same login as the old one is always skipped, even when `order` lists it: it has the same quota.
- **Who may take over.** `auto` alone hands over only to accounts of other tools that you list in `order`. Moving between two accounts of the same vendor (cc001 → cc002) also needs `"sameFamily": true`. Vendors may treat that as getting past a usage limit and act on the account; the risk is yours. `"otherFamilies": true` lets other AI tools take over when this one has no account that can, in `familyOrder`. `"api": true` lets API accounts take over last; they are billed per request and sideby does not cap what they spend, so set a limit in the provider's console. Before version 0.22, API accounts took over without this setting; if you had Auto Handoff on and have API accounts, the panel and `sideby handoff status` ask you once whether to keep them out or let them take over. When no account may take over, sideby says which of these settings would allow one.
- **Quota windows.** Every window a tool reports counts (5 hours, weekly, a billing period): the session hands over when its fullest window reaches the threshold, the same for every window; there is no daily quota. Which account takes over is judged per window, with a higher line for weekly windows (see [When an account hits its limit](#when-an-account-hits-its-limit)).
- **Before it moves.** A 10-second countdown (`countdownSeconds`); press Enter to stay, and sideby resumes the same session in the old account.
- **By hand.** Inside such a session, run `sideby handoff ready` (or ask the agent to), optionally with `--brief <file>` from your own handoff tool; the next account starts when the turn ends. When the session sits at its usage limit (waiting for the reset, or no account could take over when it hit it), no turn will end, so typed as `! sideby handoff ready` it hands over at once. An automatic handoff goes back to an account this chain already used only once the quota window it handed over for has reset (for one you handed over from by hand: once its own quota shows room); to hand the task back sooner (say, to the first account once its quota came back), run `sideby handoff ready --to <account>`.
- **The brief.** Kept under `~/.local/state/sideby/handoffs/<chain>/`, mode 600, never in your repository; sideby adds the branch, uncommitted files and diff stat, and never commits or stashes. The brief copies any standing permission or limit you gave word for word, with where it comes from, and adds none of its own. It is in English, except its title and your own words, and says which language you write in, so the next session answers you in it. The next session gets the brief's path, not its text. When the old session could not write one, sideby puts one together from the session's records, marked as possibly incomplete: your first request, the latest exchange, your decisions with the question each one answered, the last tool calls and the files changed. Anything that looks like a key is taken out first.

| Host | Starts a handoff | Needs |
|---|---|---|
| Claude Code | at 80% / 95%, or when a turn fails at the limit | `sideby quota setup claude` (the quota tap); sideby adds its hooks with `--settings` |
| Codex | at 80% / 95% | trust sideby's hooks once per account: type `/hooks` in Codex; sideby says so the first time |
| Grok Build | at the threshold, from the quota its CLI reports (see [Grok quota](#grok-quota)), and when a turn fails at the usage limit | `sideby handoff setup grok --yes`, then `sideby doctor grok --fix`; the default sandbox (`off` or `devbox`); `workspace` and `read-only` can only take over; `strict` and custom profiles take no part. A sandbox set by macOS device management is invisible to sideby |
| pi | never; it can take over | — |

A Claude Code session that ends its turn to wait on background agents still hands over: sideby wakes it when a window reaches its level, asks it to write the brief (naming the background work still running, which stops with the session) and end its turn. Messages go only to the main conversation, never to a subagent. A headless run (`claude -p`, `codex exec`, `grok -p`; an Orca Claude chat is not one), Codex with `--remote`, or a session started without sideby never hands over. `sideby doctor` warns when Auto Handoff is on but the Claude quota tap or the Grok hook file is missing, or when `order` is empty or names an account sideby cannot find. Auto Handoff turns itself off for a run, and says so, when the `sideby` on your `PATH` is missing, comes from the npx cache, or is too old to have the hook.

### Give a running session to another account

You do not have to wait for the quota to run out. Pick an account for a session yourself:

- **In the Orca sidebar** or on the panel's **Sessions** page: open the **⋯** menu on the session's row and choose **Hand over to…**. In a Claude or Antigravity chat the entry is **Use another account…**.
- **In Claude Code**: type `/handover`. Another account of the same AI or of another organization takes one click there too; the countdown is then at least 5 seconds, so you can still press Enter to stay. For a paid account or another AI your handoff rules do not allow, it gives you one command to run yourself, because sideby cannot tell your click from an AI's there. In an Orca chat `/handover` only says where to click in the sidebar.
- **In any terminal**: run `sideby sessions handoff` and choose with the arrow keys, or name both: `sideby sessions handoff cc002 --to codex001`.

The list shows what each account has left and why one cannot take over. **Automatic** follows your handoff rules. When you pick by hand you may also choose another account of the same AI or of another organization; the list says what that risks.

- A working session finishes its turn first. An idle one writes its handoff brief, then the next account goes on in the same terminal. While it writes you can cancel, or choose not to wait and use a short brief that sideby puts together.
- sideby cannot see whether a Codex or Grok session outside Orca is working, so it waits: the session is handed over after its next turn. If it is idle, write anything in it.
- A session that waits for your answer needs that answer first.
- This needs a session that sideby started with Auto Handoff on. Restart one that an older sideby started once.
- Text you typed in the terminal and did not send is lost when the session ends.

**Chats in Orca** stay the same chat. A Claude chat can move to another Claude account. An Antigravity chat can move to another `agy` account, also without Auto Handoff: the new account gets what was said in the chat so far. If its last turn failed because the quota ran out, it goes on by itself; otherwise the new account answers your next message. This needs `sideby orca setup`, and the chat must not be working at that moment. For Codex and Grok chats use Orca's own **Hand off to agent**.

If the next account cannot start or ends right after it starts, the list says so and gives you the command that goes back to the old session.

## Start at login

`sideby autostart on` makes the panel start in the background when you log in, so it already shows fresh quota when you open it. It opens no window and starts no host. It first shows the file it writes (`~/Library/LaunchAgents/dev.sideby.panel.plist`) and the `launchctl` command; run it again with `--yes` to turn it on, and `sideby autostart off --yes` to undo it. `sideby autostart` says whether it is on, and whether it still points at the sideby you use; `sideby update` keeps it pointing at the new version. On Linux it writes `~/.config/autostart/dev.sideby.panel.desktop`, which desktop sessions run at login. Under WSL it writes `sideby-panel.vbs` into your Windows Startup folder, so the panel starts when you sign in to Windows; the script keeps a hidden `wsl.exe` open while the panel runs, so WSL does not shut down under it. Native Windows is not supported yet. The same switch is in the panel's settings, or ask your AI to do it.

## Quota in the menu bar

On macOS, run `sideby menubar on` (or turn on **Show quota in the menu bar** in the Panel's Settings) to put the sideby buddy in your menu bar. While every tool has quota left it shows just the icon; when even the best account of a tool reaches its warning level, the tool and its percent appear next to it, so you can tell at a glance whether you can keep working. A 5-hour window turns orange at 60% and red at 85%; a weekly window, which lasts much longer, turns orange at 85% and red at 95%. The panel and `sideby quota` use the same colors. Click it to see every account's quota as small bars, with the window that runs out first and its reset in the last column (`7d  in 4h 20m`, `7d  tomorrow 4:59 PM`, `7d  Wed 4:59 PM`; a window past its reset turns grey with `–` until the next check, and **Refresh** fills in each account as its answer arrives), with a first line that says which account is highest, start any account in your terminal, or open the panel; **Hide from Menu Bar…** in the menu (or `sideby menubar off`) hides it again, after asking; turn the switch back on in the Panel, or run `sideby menubar on --yes`, to bring it back. Press ⌥X from anywhere to open the menu, and again to close it. To pick another shortcut, open **Menu bar icon ›** in the Panel's Settings and choose one from the list (Custom… lets you press your own; not sure which, click "Let AI pick one" below it, and AI checks what is taken, recommends a few that are easy with one hand and sets the one you pick), or run `sideby menubar hotkey ctrl+opt+s`; `off` turns it off and `default` goes back to ⌥X. Each tool lists pinned accounts first, then the recommended one, then your order; to see the accounts with the most quota to use first instead, choose **Menu bar account order › By available quota** in the same dialog, or run `sideby menubar sort room` (`order` goes back). Used-up accounts then go last, still listed with when they come back. While the menu is open, rows never move: new numbers land in place and the new order shows the next time you open it. A shortcut needs ⌥, ⌘ or ⌃, and sideby refuses ones macOS uses, such as ⌘Q or ⌥⌘D. The menu and the Panel say when macOS did not accept yours, for example because another app keeps the same keys for itself alone; sideby then keeps trying. It checks when it sets the shortcut and each time the menu closes, not all the time, and cannot see apps that share the keys; if pressing yours does nothing, pick another. If the switch is on but you cannot see the icon: when the menu bar is full, macOS puts icons behind « (click it to see them), and the Panel says when this happened to sideby's; when the Panel says it is not running, click **Start it again**; otherwise check System Settings › Menu Bar and any menu bar organizer such as Ice or Bartender. Not sure which? Open **Menu bar icon ›** and click **Let AI check it**, or run `sideby ask --task menubar`. Turning it on first shows the file it writes (`~/Library/LaunchAgents/dev.sideby.menubar.plist`); add `--yes` to do it.

<img alt="sideby menu bar dropdown: quota bars per tool and account" src="../assets/menubar.png" width="468">

Every other setting has a command too: `sideby config get` lists them with their values, and `sideby config set panel.theme dark` changes one (it shows the change first).

The menu footer says when sideby last **checked** and shows Unattended Mode status, a one-click toggle, and any open Pending Decisions (clicking jumps directly to the Panel's **Unattended** tab). Each row keeps the quota observation time in its tooltip. Readings older than one hour, or whose query failed, are grey and marked **older reading**, unless this computer has not used that login since the reading: then the numbers stand, and the tooltip says that use on the web or another computer is not included. Repeated checks do not make old data current. A tool whose quota sideby cannot ask for (some plugin tools) changes only when a session runs in that account, so its older readings say that instead of asking you to refresh.

## Host notes

Tested on 2026-10-05 with the versions below. sideby starts the official binary found on `PATH`; it never patches or wraps it.

| Host | Family | Tested version | Sign-in | Quota | Usage (7 days) |
|---|---|---|---|---|---|
| Claude Code | `claude` | 2.1.289 | `claude auth login` | asked from the `claude` CLI (2.1.314, 2026-10-30); status line cache after `quota setup claude` | local session records |
| Codex CLI | `codex` | 0.163.0 | `codex login` | official CLI; local fallback | local session files |
| Grok Build | `grok` | 1.0.60 | `grok login` | asked from the `grok` CLI | no public source |
| pi | `pi` | 1.0.2 | `/login` inside pi | no public source | no public source |
| Antigravity CLI | `agy` | 1.5.19 (2026-11-28) | sign in with Google inside `agy` | asked from the `agy` CLI | local conversation databases |

sideby counts usage itself from Claude Code's `projects/**/*.jsonl`, Codex's `sessions/**/rollout-*.jsonl` and Antigravity CLI's `conversations/*.db`; you do not need ccusage. Grok Build's quota comes from its CLI; it has no usage source, and pi has neither. API accounts show usage but no quota. If a Host is not installed, `list` still shows its accounts and marks the Host as missing; `run` tells you where to install it.

Host-specific notes:

- **codex**: non-main accounts get `-c cli_auth_credentials_store="file"` unless your arguments already set that key, so each account keeps its login in its own `auth.json`.
- **grok**: Grok's sandbox rejects symlinks for some paths, so `hooks` and `hooks-paths` are copies, not links, and `trusted_folders.toml` and `config.toml` are the account's own files. Doctor quotes the Host's own message when it finds one.
- **pi**: accounts live one level deeper (`~/.pi-<name>/agent`). `proxy.env` only loads provider keys; it does not make a pi account an API account.
- **agy** (Antigravity CLI): the Main Account stays at `~/.gemini/antigravity-cli` with its OS keychain login shared with the desktop app/IDE (`unknown` in `sideby list`). Extra accounts (`~/.gemini/antigravity-cli-<name>`, `sideby new agy 002 --alias agy002`) start with `--app_data_dir=antigravity-cli-<name>` and `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, storing their Google OAuth login in their own mode-600 `antigravity-oauth-token` while sharing `~/.gemini/config/` (MCP, plugins, rules, hooks) natively and leaving real `HOME` unchanged. `new --api` and mid-session Auto Handoff are not supported for `agy`. sideby asks `agy [selectArgs] -p /usage --output-format json` for each account's quota; it starts no model turn. Automatic checks run only after local conversation activity, every 5 minutes while the account is in use (15–20 minutes otherwise) and serialized across accounts with a 3–5 second gap; idle accounts keep their last reading until used again or refreshed manually (`sideby quota agy --refresh`, or **Refresh quota** in the panel's `…` menu). Each limit covers one model group, and `sideby next agy`, pick commands (suggested name `ag`), and the Panel recommendation rank accounts by the configured primary group (`agy.pickGroup`, default `Gemini Models`). Resuming by id (`--resume`, `--conversation`, `-r`) routes to the account holding `conversations/<id>.db`. With `sideby orca setup --yes` active, new Orca Antigravity Chats (`agy acp` with `ORCA_STRUCTURED_SESSION=1` and `ORCA_AGENT_SESSION_ID`) open on your chosen `orca.target` (`Auto` or pinned `agy:<name>`, adjustable from the Orca **sideby Sessions** sidebar, the web Panel's **Sessions** page, or `sideby orca target`), stay pinned across wakes via `<state>/orca-chat/accounts-v2/`, display `[agy00x]` account badges in Orca, and can optionally add `[agy00x]` to custom Chat tab titles (`sideby orca tag`). A quota check that needs a sign-in says to run `sideby login agy:<name>`, and never opens a browser: when agy wants to open its sign-in page, sideby stops it and marks the sign-in as expired. agy's past conversations stay per account and show in Session History by title and project (not by what was said in them); `sideby history show <id>` gives the command that continues one. If a Chat's account is off, removed or signed out, click **Use another account** on its row in the Orca sidebar, or run `sideby orca rebind <chat-id> auto --yes`.
