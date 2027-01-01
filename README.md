<p align="center">
  <img alt="sideby: work, personal and API-key accounts, one terminal each, one shared config" src="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/banner.jpg" width="600">
</p>

<h1 align="center">sideby</h1>

<p align="center">
  <b>Run multiple Claude Code, Codex, Grok Build, pi and Antigravity accounts side by side, with shared skills and live 5h/7d quota tracking.</b><br>
  One directory and one terminal per account. No global config overwrites, no credential exfiltration or request proxying, 100% local.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/sideby"><img alt="npm" src="https://img.shields.io/npm/v/sideby"></a>
  <a href="https://github.com/Adonis0123/sideby/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Adonis0123/sideby/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Node 22.18+" src="https://img.shields.io/badge/node-%E2%89%A522.18-339933">
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

<p align="center">
  English | <a href="README.zh-CN.md">中文</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#why-not-just-an-alias">vs cc-switch</a> ·
  <a href="#safe-by-design">Security &amp; ToS</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/panel-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/panel.png">
  <img alt="sideby panel: every account's 5h and 7d quota, 7-day token usage and health in one page" src="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/panel.png" width="1280">
</picture>

- **Run accounts in parallel, not one at a time.** Each account gets its own config directory (`~/.claude-work`, `~/.codex-team`) and terminal. Work, personal, and API-key accounts run simultaneously without overwriting global config.
- **One shared setup, zero drift.** Skills, hooks, and settings stay symlinked to your main account; sign-ins and sessions stay isolated. `sideby doctor --fix` catches and repairs drift.
- **Every account's 5h and 7d quota in one place.** Check remaining headroom and reset countdowns in the CLI (`sideby quota`), local web panel (`127.0.0.1:17420`), or macOS menu bar (`sideby menubar on`).
- **Local-only and safe by design.** Starts the official CLI binaries untouched, never prints, logs, or transmits credential values, never proxies model requests, and never rotates accounts unless you opt in to Auto Handoff.

## Quick start

Requires macOS or Linux, Node 22.18+ (for native TypeScript plugin loading), and at least one Host CLI (Claude Code, Codex, Grok Build, pi or Antigravity CLI) installed. AI agents: follow the setup steps in [`llms.txt`](llms.txt) ("Set up sideby for a user") instead.

Try it once without installing:

```sh
npx sideby
```

Or install globally and add a second account in 3 commands:

```sh
npm i -g sideby
sideby new claude work     # creates ~/.claude-work, linked to ~/.claude's skills and hooks
sideby login claude:work   # signs in once via the official CLI
sideby run work            # starts Claude Code on the work account
```

Open the local quota panel (`http://127.0.0.1:17420`) or macOS menu bar:

```sh
sideby ui --background     # local panel, stays running after you close the terminal
sideby menubar on          # macOS menu bar quota widget (shortcut: ⌥X)
```

Optional extras:
- Live Claude quota updates while a session runs: `sideby quota setup claude --yes` (undo: `sideby quota teardown claude`).
- Dock icon and launch at login: `sideby app install` and `sideby autostart on`.
- Keep using `~/.claude` in another terminal at the same time: `sideby run claude:main`.
- Pass arguments through to the Host CLI: `sideby run work -- --resume`.
- Update sideby when a newer release is available: `sideby update`.

### Set up with your AI agent

Paste this into Claude Code, Codex or any coding agent:

```text
Install the sideby CLI (npm package `sideby`) and its agent skill, then set up a second Claude Code account for me.
Follow "Set up sideby for a user" in https://raw.githubusercontent.com/Adonis0123/sideby/main/llms.txt
```

The agent checks Node and your Host CLIs, installs sideby and the skill, creates the account, tells you what it shares with your main one and makes its short command work. You sign in once in your browser; the agent gives you that one command. Once the skill is installed, short requests work too: "add another Claude account, cc008", "what do my Codex accounts share?", "which account still has quota?".

## Demo

Two terminals running personal and work accounts side by side with shared skills, the local quota panel, and optional Auto Handoff when an account reaches 95%:

<img alt="Two terminals: the personal account and the work account running at the same time, both linked to the main account's skills and settings, then the local quota panel, and at 95% Auto Handoff moving work's session to the next account" src="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/demo.gif" width="1280">

On macOS, the same quota sits in the menu bar (`sideby menubar on`): click or press `⌥X` to open it, and click an account to start it in the terminal.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/menubar-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/menubar.png">
  <img alt="sideby macOS menu bar dropdown: a status card, each tool with 5-hour and weekly quota bars, reset times, and the suggested account marked" src="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/menubar.png" width="531">
</picture>

<details>
<summary>Watch the 25-second painted intro story</summary>

https://github.com/user-attachments/assets/d1d7e8dd-1df1-4881-ac88-e468c2dd4a1d

</details>

## Why not just an alias?

`CLAUDE_CONFIG_DIR` plus a shell alias already starts a second account. It does not keep skills and settings in one place, and it does not show quota for every account. [Does this break a provider's terms?](docs/guide/faq.md#terms)

| | At the same time | Skills, hooks, settings | Quota and usage | Setup |
|---|---|---|---|---|
| `CLAUDE_CONFIG_DIR` and an alias | Yes. Each terminal exports the variable. | Each directory is its own copy. They drift unless you symlink by hand. | That session's status line | One alias per account |
| [cc-switch](https://github.com/farion1231/cc-switch) | Enabling a provider writes the host's live config, so open sessions share that switch. | Plugin settings are copied across providers as a separate step. | The active provider, from its quota endpoint | Install the desktop app |
| sideby | Yes. `sideby run` selects the directory for that process and leaves your shell alone. | Linked to the main account. `sideby doctor --fix` repairs copies. Sign-in and sessions stay separate. | Every account, from local files and each tool's own CLI. | `npm i -g sideby`, then `sideby new` and sign in |

cc-switch's docs describe that switch: it writes the live settings file ([README](https://github.com/farion1231/cc-switch#readme)). [#1105](https://github.com/farion1231/cc-switch/issues/1105) and [#2908](https://github.com/farion1231/cc-switch/issues/2908) ask for several sessions at once. [#1106](https://github.com/farion1231/cc-switch/issues/1106) is closed; the maintainer says Claude Code's "open terminal" can start one provider without changing the global config.

## What else it does

| You want to | Run | Guide |
|---|---|---|
| See quota at a glance in the macOS menu bar | **Settings › Startup** in the panel, or `sideby menubar on` | [Quota in the menu bar](docs/guide/usage.md#quota-in-the-menu-bar) |
| Find any past session of any account by what you remember, grouped by project, read it and continue it where it was | **Sessions › History** in the panel, the [Orca plugin](mods/orca/README.md)'s search box, or `sideby history "fix login" --project .` | [History](docs/guide/panel.md#history) |
| Move on when an account hits its limit | `sideby next claude` | [Handoff](docs/guide/usage.md#when-an-account-hits-its-limit) |
| Let a running task move to the next account by itself when quota runs low, a Claude chat in Orca included (off by default; see the risk) | `sideby handoff enable --same-family` (or the panel) | [Auto Handoff](docs/guide/usage.md#auto-handoff) |
| Give a running session to another account or AI yourself, or let an Orca chat go on in another account | **Hand over to…** on a running session in the panel or the [Orca plugin](mods/orca/README.md), `/handover` in Claude Code, or `sideby sessions handoff` | [Hand over a session](docs/guide/usage.md#give-a-running-session-to-another-account) |
| Add an API key account (DeepSeek, a gateway, …) | `sideby new claude deepseek --api` | [API accounts](docs/guide/usage.md#api-accounts) |
| Find and fix config drift between accounts | `sideby doctor --fix` | [Doctor](docs/guide/usage.md#doctor) |
| Find the cheapest auto-compact size from your own sessions, and use it in one click | `sideby tune` (or the panel's Context tuning tab) | [Context tuning](docs/guide/usage.md#context-tuning) |
| Stop Claude and Codex when your requests would leave from a country you did not allow, for example when the proxy stopped, or optionally from an exit IP you did not allow | **Settings › Network check** in the panel, or `sideby network on` (`sideby network ip lock` for the exit IP) | [Network check](docs/guide/usage.md#network-check) |

<details>
<summary>More features (desktop apps, unattended mode, Orca integration, themes, plugins...)</summary>

| You want to | Run | Guide |
|---|---|---|
| See every account's quota (no setup) | `sideby quota` | [Claude quota](docs/guide/usage.md#claude-quota) |
| See what every account is running right now, project by project, and copy one session for another AI | **Sessions › Running** in the panel, or `sideby sessions --group project` | [Sessions](docs/guide/panel.md#sessions) |
| Know which terminal, Chat or bot you are looking at in Orca, among many sessions | the **Current** line in **Running** of the [Orca plugin](mods/orca/README.md) | [Current session](docs/guide/panel.md#which-session-you-are-looking-at-in-orca) |
| Send a running session a message, screenshots included | **Send to it** on a running session, or `sideby send claude:work "run the tests"` | [Send to a session](docs/guide/panel.md#send-to-a-session) |
| Ask what a session is doing, or why, without interrupting it: one of your accounts answers beside it | **Side chat** on a running session, the [Orca plugin](mods/orca/README.md)'s Side chat tab, or `sideby sidechat ask claude:work "what is it doing now?"` | [Side chat](docs/guide/panel.md#side-chat) |
| Hand a task to your own AI from the panel: set up an account, fix a problem, support a new tool | **Let AI do it** in the panel, or `sideby ask` | [Let AI do it](docs/guide/panel.md#let-ai-do-it) |
| Keep sessions working while you are away without stopping on questions, and review Pending Decisions when you are back | **Unattended** in the panel, or `sideby unattended on` | [Unattended Mode](docs/guide/usage.md#unattended-mode) |
| See each account's model and effort, and set them per account | `sideby model <account>` (or click the model in the panel) | [Model and effort](docs/guide/usage.md#model-and-effort) |
| Choose whether Claude sessions connect to claude.ai by themselves (Remote Control), for every account at once | `sideby remote-control off` or `on` (or the panel's Settings) | [Remote Control](docs/guide/usage.md#remote-control) |
| Find the skill for what you are doing and put it where you type in a terminal with one click, or copy it for an Orca Chat | the **Skills** tab of the [Orca plugin](mods/orca/README.md); in the panel, **Skills** copies it; or `sideby skills list` | [Skills and workflows](docs/guide/skills.md) |
| Keep a skill for yourself, so the AI does not pick it | the eye at the end of its row in Orca or in the panel's **Skills**; or `sideby skills manual <name>` | [Only when you call it](docs/guide/skills.md#only-when-you-call-it) |
| Show some skills only in matching folders, or keep a repository's skills on demand | **Settings › Skill scopes** in the panel, or `sideby skills` (`sideby skills apply` for Antigravity CLI) | [Commands](docs/guide/commands.md) |
| Pin the accounts you use most, put tools and accounts in your own order, and hide the ones you never use | `sideby pin claude:work`, `sideby order`, `sideby hide grok` (or the panel's Settings) | [Your own order](docs/guide/usage.md#your-own-order) |
| Short commands such as `ccw` | `sideby alias add ccw claude:work` | [Shell functions](docs/guide/configuration.md#shell-functions) |
| Open Claude Desktop or the Codex app as one account, several side by side (macOS) | `sideby desktop claude:work` (or the panel) | [Desktop apps](docs/guide/usage.md#desktop-apps) |
| Keep several Grok Bot windows open, each signed in to its own account (macOS) | `sideby desktop grok-bot:002` (or the panel) | [Grok Bot windows](docs/guide/usage.md#grok-bot-windows) |
| Have the panel ready in the background whenever you log in | **Settings › Startup** in the panel, or `sideby autostart on` | [Start at login](docs/guide/usage.md#start-at-login) |
| Open the panel from the Dock or app menu | `sideby app install` | [Panel app](docs/guide/panel.md#panel-app) |
| Give the panel other colors: five built-in Themes, your own color, or one your AI writes | **Settings › Theme** in the panel, or `sideby theme use leaf` | [Themes](docs/guide/panel.md#themes) |
| Show the panel inside your own local page | `createPanelHandler()` | [Embed the panel](docs/guide/panel.md#embed-the-panel) |
| Add a Host, a pre-launch check, or your own project categories for History | a local plugin | [Plugins](docs/guide/plugins.md) |
| Reopen a session from Orca and the like in the account that holds it | `"resumeRouting": true` in config | [Resuming from other tools](docs/guide/configuration.md#resuming-from-other-tools) |
| Choose which `agy` account new Orca Antigravity Chats use and see Chat account badges | **Sessions** in the panel, the [Orca plugin](mods/orca/README.md) (`sideby orca plugin install`), or `sideby orca setup` | [Orca Antigravity Chat](docs/guide/usage.md#show-which-account-a-session-is) |
| Restart idle Claude Code sessions in their Orca tabs so they load a new plugin or setting | **Restart session** in a session's **…** menu, or `sideby sessions restart` | [Commands](docs/guide/commands.md) |
| Put a button on a chat card that starts an agent in an Orca worktree, or takes you back to a running Orca terminal, when you open it | `sideby orca launch-link` (`--switch-terminal` for a terminal); opening the link acts from a panel page | [Commands](docs/guide/commands.md) |

</details>

## Supported hosts

| Host | Account directories | Sign-in | Quota | Usage (7 days) |
|---|---|---|---|---|
| Claude Code | `~/.claude`, `~/.claude-<name>` | `claude auth login` | ✓ | ✓ |
| Codex CLI | `~/.codex`, `~/.codex-<name>` | `codex login` | ✓ | ✓ |
| Grok Build | `~/.grok`, `~/.grok-<name>` | `grok login` | weekly, asked from the `grok` CLI | no public source |
| pi | `~/.pi/agent`, `~/.pi-<name>/agent` | `/login` inside pi | no public source | no public source |
| Antigravity CLI | `~/.gemini/antigravity-cli`, `~/.gemini/antigravity-cli-<name>` | sign in with Google inside `agy` | 5-hour and weekly per model group, asked from the `agy` CLI while active | ✓ |

sideby starts the official binary on your `PATH` and never patches it. Tested versions and per-Host notes are in the [guide](docs/guide/usage.md#host-notes).

## Platforms

macOS and Linux. CI runs the suite on `ubuntu-latest` with Node 22 and 24, and on `macos-latest` with Node 24. **Windows is untested.** `sideby app` only installs a launcher on macOS and Linux. Linked items are symlinks, `sideby shell-init` prints bash and zsh functions, and the Claude quota wrapper runs `/bin/sh`.

## Roadmap

**Gemini CLI.** Gemini can point at another config directory with `GEMINI_CONFIG_DIR`. Older docs use `GEMINI_CLI_HOME`; current builds treat that name as deprecated, and exit on startup if it is set together with an exact directory override. A sideby family still needs a tested Gemini version, a login check that does not read tokens, and a list of which files to link or copy. That is more than a small patch, so it is not in this version.

## Safe by design

- It never edits a Host's global config to switch accounts. It moves a task to another account only when you turn on Auto Handoff, and never proxies requests or pools logins.
- Local login files are parsed only to display account identity (email and organization, including decoding the email claim of Codex `tokens.id_token`), and user-configured `proxy.env` values are read only to pass into launched child processes and redact output. sideby never prints, logs, or transmits credential values.
- Nothing about your accounts leaves your machine. By default, the only outbound request sideby makes on its own is a daily check of the npm registry for its newest version (off with `NO_UPDATE_NOTIFIER=1`; see [Updates](docs/guide/configuration.md#updates)). If you opt in to Network Guard (`sideby network on`), sideby also sends `/cdn-cgi/trace` GET requests to vendor endpoints to verify your exit country or IP (see [Network check](docs/guide/usage.md#network-check)).
- `doctor --fix` never replaces a real file and never changes where a link points.
- The panel answers only on `127.0.0.1` and refuses web pages from other sites, but it trusts every user of this computer. On a shared Mac, do not leave it running in the background ([details](docs/guide/panel.md#who-can-reach-the-panel)).

Details and the terms-of-service question are in the [FAQ](docs/guide/faq.md).

Usage questions and ideas go in [Discussions](https://github.com/Adonis0123/sideby/discussions).

## Docs

- [Using sideby](docs/guide/usage.md): accounts, API accounts, Doctor, quota, Handoff, Host notes
- [Commands](docs/guide/commands.md): every command, exit codes and `--json`
- [Configuration](docs/guide/configuration.md): `config.json`, aliases, shell functions
- [Panel](docs/guide/panel.md): the panel, sessions and their history, panel app and embedding
- [Skills and workflows](docs/guide/skills.md): find a skill, switch the workflow, write your own
- [Plugins](docs/guide/plugins.md): write your own Family, launch hook or project categories
- [FAQ](docs/guide/faq.md): terms of service, data locations, alternatives, uninstall
- [Changelog](https://github.com/Adonis0123/sideby/releases)

## For AI agents

- [`llms.txt`](llms.txt): setup steps, commands, JSON contract and plugin API in one index. `sideby families --json` states what each Host's accounts share.
- [`skills/sideby/SKILL.md`](skills/sideby/SKILL.md): one Agent Skill for seeing, repairing and creating accounts and for moving on when one hits its limit. Install with `npx skills add Adonis0123/sideby -g`; `sideby doctor` warns when the installed copy is for another sideby version.
- [`AGENTS.md`](AGENTS.md): rules for agents working on this repository.

## License

[MIT](LICENSE)
