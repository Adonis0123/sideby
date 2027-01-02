# Configuration

English | [中文](configuration.zh-CN.md)

← [README](../../README.md)

Optional. `${XDG_CONFIG_HOME:-~/.config}/sideby/config.json`, schema in [`schemas/config.json`](../../schemas/config.json):

```json
{
  "accounts": {
    "claude:work": { "args": ["--model", "opus"] }
  },
  "aliases": {
    "cc": "claude:main",
    "ccw": "claude:work",
    "cx": "codex:main",
    "pi-kimi": { "account": "pi:main", "args": ["--model", "kimi-coding/k3"] }
  },
  "ignore": ["claude:backup"],
  "pluginDirs": ["~/code/sideby-plugins/litellm-gateway"],
  "plugins": {
    "account-script": { "enabled": true },
    "litellm-gateway": { "port": 4000 }
  },
  "extraSharedItems": {
    "claude": [
      { "path": "statusline-command.sh", "mode": "link" },
      { "path": "scripts", "mode": "link" }
    ]
  },
  "shellInitFile": { "zsh": "~/.config/sideby/shell-init.zsh" },
  "resumeRouting": true
}
```

| Field | Meaning |
|---|---|
| `accounts.<ref>.args` | Arguments added for one account. Order: family defaults, then these, then an alias's `args`, then what you pass after `--`. sideby adds no dangerous flags by default; put them here per account if you want them. |
| `aliases` | Short names mapped to an account ref, or to `{ "account": "<ref>", "args": [...] }` for one account started with fixed Host arguments (another model, say). `shell-init` turns each into a shell function, and commands such as `sideby run` and `sideby doctor` accept them too; only `sideby run` adds the `args`. Two aliases of one account share its login and sessions. An alias cannot set environment variables. |
| `ignore` | Account refs (`<family>:<name>`) that look like accounts but are not. Doctor warns about names containing `bak`, `backup`, `old` or `tmp` and suggests adding them here. |
| `pluginDirs` | Extra plugin directories. Absolute paths or paths starting with `~/`. |
| `plugins.<name>` | Settings for one plugin; `enabled` turns it on or off, built-in families included. |
| `pickCommands` | Pick commands: short names mapped to a family (`{ "cc": "claude", "ag": "agy" }`). Each run starts that family's account with the most quota left, or the main account when none has quota data yet. They share one set of names with `aliases`; add them with `sideby alias add <short> --pick <family>`. |
| `agy.pickGroup` | Which Antigravity CLI quota model group sideby ranks when picking an account (`sideby next agy`, pick commands, and the panel recommendation). Default: `"Gemini Models"`. |
| `orca.target` | Default `agy` account used for newly created Orca Antigravity Chats when `sideby orca setup` is active: `"auto"` (default; picks the enabled signed-in account with the most cached Gemini quota) or `"agy:<name>"`. |
| `shellInitFile` | Optional `{ "zsh": …, "bash": … }`, absolute or `~/` paths. Whenever sideby adds an account or adds or removes an alias (`sideby new`, `sideby alias`, the panel), it rewrites each file with what `sideby shell-init <shell>` prints, so a shell that sources the file picks up new commands. It never overwrites a file that `shell-init` did not write. |
| `accountTitle` | Optional, off by default. When `true`, starting an account sets the terminal tab title to `[<short command or ref>]`, and Codex is started with `-c tui.terminal_title=[]` so it keeps that title (unless your arguments set `tui.terminal_title`). Other Hosts may replace the title with their own; see [Show which account a session is](usage.md#show-which-account-a-session-is). In a worktree an orchestrator created with Orca's CLI, the tab shows the worktree's name in place of the Host's own title, unless you renamed the session yourself. |
| `ask.permissions` | Optional, `"checked"` by default. How AI Tasks (the panel's **Let AI do it**, `sideby ask`) start an account: `"checked"` leaves out the arguments that skip the Host's permission checks and starts Claude Code in its auto mode; `"account"` starts it with the account's own arguments, as `sideby run` does, including a permission bypass you put there. Change it with `sideby ask --permissions account` (shows the change, `--yes` saves it). See [Let AI do it](panel.md#let-ai-do-it). |
| `claudeMod` | Optional, on by default. When sideby starts a Claude Code account (2.1.287 or later, not `-p`), it adds `--plugin-dir` with sideby's mod: [a skill you name anywhere in a Chat message runs](skills.md#a-skill-in-a-chat), the Session Label and the turn's output speed above the prompt, a toast when a Message arrives, and a `/sessions` pane. `false` starts Claude Code without it. sideby asks `claude --version` once per installed binary and keeps the answer in its state folder. |
| `piMod` | Optional, on by default. When sideby starts pi in a terminal for you to work in (not with output redirected, not `-p`, `--mode json\|rpc`, `--export`, `--list-models`, a subcommand such as `pi list`, or `-ne` anywhere in the arguments), it adds `-e` with sideby's extension: pi's footer shows the output speed of the replies to your current prompt (`62 tokens/s`). Nothing is written into the account. A terminal that restores programs after a restart (it sets `OSC7577_TOKEN`) gets no `-e`, so pi's resume command keeps working. `false` starts pi without it. |
| `editor` | Optional, `system` by default. What `sideby edit` and the panel's **Open settings.json** open an account's settings file with: `system` uses the system's default program, `cursor`, `vscode`, `windsurf` or `zed` start that editor through its own command line (on macOS the one inside the app, then the command on your PATH, then `open -a`). Pick your editor when the default program shows a window but not the file (current Cursor as the default text editor shows its Agents window). The panel sets it under **Settings › Open settings files in**; `sideby edit --with <editor>` uses one editor once. |
| `resumeRouting` | Optional, off by default. When `true`, `shell-init` also defines functions named after the Hosts (`claude`, `codex`, `grok`, `agy`) that resume a session by id in the account that holds it; see [Resuming from other tools](#resuming-from-other-tools). |
| `display` | The order you gave tools and accounts in the panel, and the accounts you pinned: `{ "families": ["codex", "claude"], "accounts": { "claude": ["003", "main"] }, "pinned": { "claude": ["work"] } }`, account names, not refs. Anything not listed follows in the usual order. The panel writes it; **Default order** removes the order and keeps `pinned`. Display only; see [Your own order](usage.md#your-own-order). |
| `quota.check.<family>` | `false` stops quota checks that cost a request, for that tool. Today that is Grok, whose CLI is asked at most every 15 minutes per account; see [Grok quota](usage.md#grok-quota). On by default, off in CI. |
| `unattended.schedule` | The Schedule of [Unattended Mode](usage.md#unattended-mode): Slots `{ "name": "Weeknights", "days": ["mon", "tue", "wed", "thu", "fri"], "start": "23:00", "end": "08:00" }`, 24-hour local times; an `end` before the `start` is the next morning, an equal one the whole day. `sideby unattended schedule` edits it. While the `unattended` section exists, sideby adds its hook to the Claude and Codex sessions it starts; `sideby config unset unattended` stops that. |
| `unattended.askWhileHere` | Optional boolean (`ADR-0094`). When `true`, Schedule Slots ask normally while the local macOS graphical console is unlocked with input inside 10 minutes, and go unattended on lock, idle, SSH/not-local, or sandboxed environments. Adding the first Slot on macOS sets it to `true` unless already chosen. `sideby unattended ask-while-here on\|off` sets it. |
| `unattended.whenAway` | Optional boolean (`false` by default, `ADR-0094`). Outside a Schedule Slot, automatically runs Unattended Mode while your local macOS screen has been locked for 5+ minutes or idle for 10+ minutes; a question in a Claude main session still shows first and waits `answerWait` for you (`ADR-0100`). `sideby unattended when-away on\|off` sets it. |
| `unattended.answerWait` | How many minutes (1 to 120) a question or a confirmation shown in a Claude session waits for you before, with Unattended Policy active, the session goes on without an answer (or once the screen has been locked for 5 minutes and then 60 seconds more, unless `false`); `false` waits however long. Not set: 10. `sideby unattended wait <minutes>\|off` sets it. |
| `skillWorkflow` | Optional. The id of the [workflow](skills.md#switch-the-workflow) that the Skills lists show. Change it with `sideby skills workflow <id> --yes`, in Orca or in the panel. Not set, sideby picks. |
| `manualSkills` | Optional. The names of the skills that [only you call](skills.md#only-when-you-call-it), for example `["release-notes"]`, in every folder. Claude Code sessions that sideby starts do not show them to the AI; other AIs still see them. Change it with `sideby skills manual <name> --yes`, in Orca or in the panel. sideby removes the key when the list is empty. |
| `extraSharedItems.<family>` | Your own Shared Items on top of the built-in list, each with a Share Mode (`link`, `copy`, `link-or-copy`, `link-or-local`, `local`, `local-if-api`, `info`, `json-key`). `path` is relative to the account directory; absolute paths and `..` are rejected. |

A key this sideby does not know, because a newer sideby wrote it or it is a typo, is ignored: every command still runs, and `sideby list` and `sideby doctor` name the key with what to do (`sideby update`, or `sideby config unset <key> --yes`). Changes sideby makes keep such keys where they are. A known key with a wrong value still stops sideby with the key and the fix. sideby 0.41.2 and older stop at an unknown key too, so update before you copy a config to an older install.

## Shell functions

```sh
# ~/.zshrc (or ~/.bashrc with `bash`)
eval "$(sideby shell-init zsh)"
```

This defines one function per account, such as `sideby-claude-work`, plus one per alias. With the config above, `ccw --resume` is the same as `sideby run claude:work -- --resume`. Accounts created later need a new shell (or another `eval`) before their function exists.

To add a short command when you create an account, pass `--alias` (`sideby new claude 008 --alias cc008`) or fill in "Short command" in the panel's New account dialog. The panel suggests one from your other aliases of that family: `cc001` … `cc007` for `claude:001` … `claude:007` suggest `cc008`; aliases that do not end in their account's name, such as `codex001` for `codex:main`, are ignored. The alias goes into `aliases` in the config file, which sideby rewrites with every other key kept in order; it refuses a config that is not valid JSON and leaves it alone. If the account was created but the alias could not be written, it says so.

For an account that already exists, or to start one account with other Host arguments, use `sideby alias add`:

```sh
sideby alias add pi-kimi pi:main -- --model kimi-coding/k3   # pi-kimi = pi001 with another model
sideby alias rm pi-kimi
```

The panel shows every alias next to its account (hover one to see its arguments) and finds an account by them in search. Entry points that also change environment variables are not aliases; keep them in your shell rc.

### Start the account with the most room

A pick command is a short command for a tool rather than for one account. Each time you type it, it starts the account of that tool with the most quota left, the one `sideby next` would pick, and prints which:

```sh
sideby alias add cc --pick claude --yes    # without --yes it only shows what it adds
sideby shell-init setup --yes              # once: new terminals load your short commands
# then, in a new terminal:
cc                                   # sideby: cc → claude:work (5h 12% used, the most room)
```

When no account of the tool has quota data yet, it starts the main account and says so. It picks the account with the most room under its limits, 85% of a 5-hour window and 95% of a weekly one (the Auto Handoff threshold minus 10, and the threshold itself), shared by the sessions already running on it; a weekly quota that resets within 24 hours goes first. When every account is past its limit, it still starts the one with the most left and says so (`cc → claude:lab (every claude account is past its limit, 85% of a 5-hour window or 95% of a weekly one; this one has the most left, 5h 91% used)`). When every account has a window used up or is signed out, it starts nothing and tells you which comes back first. API accounts are never picked. If the name is already a command on your computer (`cc` is the C compiler on macOS), sideby says what it would hide. A shell alias of the same name in your rc (`alias cc=…`) still wins over the pick command; remove it to use the pick command. `sideby alias list` shows pick commands and aliases together; `sideby alias rm cc` removes one. In the panel, the tool's row has a "Start the one with most room" button once it has one, and offers to add one when the tool has two accounts; the same list is in Settings. In the config they live under `pickCommands`.

Short commands exist in a terminal only when your shell rc file loads them. `sideby shell-init setup` shows the line it would add to `~/.zshrc` (or `~/.bashrc`), `--yes` adds it, and `--undo` takes out exactly that line; it does nothing when the file already loads sideby. The panel offers the same where you add a short command.

If you prefer sourcing a file over `eval` (a new shell then does not start Node), set `shellInitFile` and source it:

```sh
sideby shell-init zsh --write                            # writes ~/.config/sideby/shell-init.zsh once
echo 'source ~/.config/sideby/shell-init.zsh' >> ~/.zshrc
```

sideby keeps that file up to date from then on. With `eval "$(sideby shell-init zsh)"` there is nothing to set up.

## Resuming from other tools

Terminal managers such as Orca reopen a pane by typing the bare Host command, for example `claude --resume <id>`. That command does not say which account the session belongs to, so the Host looks only in the Main Account and reports `No conversation found`. Set `"resumeRouting": true` and regenerate the functions (`sideby shell-init --write`, or a new shell with `eval`). For each family that has an account besides the main one, `shell-init` then also defines a function with the Host's name:

```sh
function claude { local a; if [ -z "${CLAUDE_CONFIG_DIR-}" ]; then for a in "$@"; do case $a in ????????-????-????-????-????????????|--resume=????????-????-????-????-????????????) command sideby resume 'claude' -- "$@"; return;; esac; done; fi; command claude "$@"; }
```

`sideby resume` finds the account whose directory holds that session id (Claude `projects/*/<id>.jsonl`, Codex `sessions/**/rollout-*-<id>.jsonl`, Grok `sessions/*/<id>/`) and starts it as `sideby run` would. A Claude session that was opened but never got a message has no such file: when no account holds it, `sideby resume` looks for the account that started it (`session-env/<id>/`), drops `--resume <id>` and starts a new session there, saying so on stderr. Anything else, including `--continue`, a session title, or a session in the Main Account, runs the Host unchanged. The exception: with `handoff.auto` on, a session in the Main Account starts as `sideby run` would, so Auto Handoff stays on after a terminal manager restores its tabs. A Host started by sideby already has its selection variable set, so it is never routed twice. An alias such as `alias claude='claude --dangerously-skip-permissions'` keeps working. Only a command with an argument shaped like a session id goes through sideby (about 140 ms more); every other Host command runs directly. sideby never copies or moves sessions.

The function only sees commands typed into a shell, and only those with a session id, so a new pane a terminal manager opens still runs the Host without sideby: Unattended Mode and Network Guard do not cover it. To send every launch through sideby, set the terminal manager's command for the Host to `sideby resume <family> --`. In Orca, open Settings → Agents, expand Claude and enter `sideby resume claude --` in the command field. Orca 1.4.254 puts this command in front of its own arguments, including `--resume <id>` when it reopens a pane, so a new session starts in the Main Account with sideby's hooks and a resumed one starts in the account that holds it. Clear the field to go back.

Orca's subagent view (clicking a Claude subagent in Orca's sidebar) needs Orca's own Claude Code plugin, which Orca names in `ORCA_CLAUDE_AGENT_VIEW_PLUGIN_DIR`. A `CLAUDE_CODE_PLUGIN_DIRS` set under `env` in a Claude `settings.json` hides Orca's copy of that list, so whenever sideby starts an interactive Claude Code in an Orca terminal (`sideby run` and an account's short command, `sideby resume`, Auto Handoff), it adds `--plugin-dir` with that folder itself, also with `"claudeMod": false`. Panes that were already open get it when they start again.

## Updates

Once a day sideby asks the npm registry which sideby version is the newest (one `GET` of `https://registry.npmjs.org/-/package/sideby/dist-tags`, carrying nothing about you or your accounts). When there is a newer one:

- after a command, the terminal shows one line such as `sideby 0.12.0 is available (you have 0.11.0) · run \`sideby update\``, at most once a day per version. It never shows with `--json`, when the output is not a terminal, from `shell-init`, or inside a Host: `sideby run`, `next` and `resume` print it after the Host exits.
- the panel shows "v0.12.0 available" next to Refresh. Click it, or the version at the bottom of the panel, to see what changed, the command an update runs, and an **Update** button.

`sideby update` asks the registry right away, shows the command and runs it with `--yes`. What it runs depends on how sideby was installed:

| Installed with | Update runs |
|---|---|
| `npm i -g sideby` | `npm install -g sideby@<version>` (in the same Node prefix) |
| `pnpm add -g sideby` | `pnpm add -g sideby@<version>` |
| `bun add -g sideby` | `bun add -g sideby@<version>` |
| Volta (`volta install sideby`) | nothing: sideby prints `volta install sideby@<version>` |
| `npx sideby`, a project dependency, a source checkout, or a global folder you cannot write | nothing: sideby prints the command for you to run |

After an update, a background panel (`sideby ui --background`) restarts itself and open pages reload. The panel app (`sideby app install`), if you installed it, is installed again from the new version, with its new icon. A `sideby ui` running in a terminal and sessions already running keep the old version until you restart them. The sideby skill agents read (`~/.agents/skills/sideby`) is updated with it, keeping the agents you installed it for; when sideby is already current and only the skill is old, `sideby update` and the panel's **Update skill** button update the skill alone. sideby counts as up to date only when the skill matches it too: until then the panel's version shows a dot, and with Auto Update off the terminal says so once a day. A skill inside a git repository, such as a dotfiles clone, is left to that repository, unless the skills tool records installing it there (`.skill-lock.json` next to the `skills` folder); then sideby updates it and the change shows in that repository's `git status`.

| Setting | Meaning |
|---|---|
| `"login": { "remind": false }` | No desktop notification when an account needs a new sign-in. `SIDEBY_NO_LOGIN_REMINDER=1` does the same. The panel, the menu bar and `sideby list` still show it. |
| `"update": { "check": false }` | No daily check and no notice. `NO_UPDATE_NOTIFIER=1` or `SIDEBY_NO_UPDATE_NOTIFIER=1` do the same; CI turns it off by itself. `sideby update` still works. |
| `"update": { "auto": true }` | Off by default; the panel's update dialog has the same switch. After the daily check sideby installs a newer version by itself, only for an npm, pnpm or bun global install, only when no `sideby run`, `next` or `resume` is running, and never a new major version (0.x to 1.0). It brings the sideby skill along, and brings a skill that is behind a current sideby up to date by itself. The next command says it updated, once. |

`SIDEBY_UPDATE_REGISTRY` points the check at a mirror, for example `https://registry.npmmirror.com`. Behind a proxy, the check follows `HTTPS_PROXY` (or `ALL_PROXY`, minus `NO_PROXY`) like npm does.
