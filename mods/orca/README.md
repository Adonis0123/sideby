# sideby Sessions (Orca Plugin)

[sideby](https://github.com/Adonis0123/sideby) is a free command-line app that runs all your AI coding accounts side by side. This plugin shows their sessions in Orca. It needs sideby on your computer: `npm install -g sideby`.

It brings sideby's unified Live Sessions, cross-account Session History, read-only Markdown conversation reader, and Antigravity (`agy`) Chat controls into Orca:

- **Status bar**:
  - **Current session (`current-session`)**: displays the focused Chat label when Orca confirms a single focused agent, or a short running count (`sideby · 2 sessions`). When other sessions wait for you or have new replies, it starts with their count (`2 need you · 3 new`). Clicking goes to the session that needs you, then to the next new reply; point at it to see which. With nothing waiting it opens the panel. To copy the current session, run **sideby: Copy current session for AI** from the command palette.
  - **New Antigravity Chat target (`chat-target`)**: shown automatically when two or more `agy` accounts exist (`New Chat: Auto → agy002` or `New Chat: agy002`), highlighting setup or conflict warnings when routing is not yet active. Clicking opens the sidebar picker.
- **Unified HTML sidebar panel (`sideby Sessions`)**:
  - **History by default + Running view**: browse past sessions of every account and AI (Claude Code, Codex, Grok Build, pi, Antigravity) immediately without typing first, with infinite scrolling, time range (`Today` / `7 days` / `30 days` / `All time`), AI family, account, current-workspace (`Here`), script, and grouping: by time as it opens, or by project (3 sessions each, then **Show N more**), category, tool or account. Removed worktrees stay in their repository; temporary folders share one **Other folders** group.
  - **Recently closed**: a chip in History that lists the sessions you closed in the last 30 days, the last one first, also when their last message is days old. Each has **Resume**. sideby notes closing times from the first version with this chip on; an earlier one is placed by its last activity.
  - **Running, project by project**: every repository with something going on has a heading that says what waits inside (`4 working · 5 new · 1 needs you`), folded or not. The project of the workspace in front comes first and unfolded; a short list opens in full. All your Orca bots share one group, and chats asleep elsewhere another. Headings stay where they are while you use the list. The menu beside the filters switches to **By status** (Needs you, Working, New replies, then the rest), and the button next to it folds or unfolds everything. A row shows the workspace by its name in Orca's sidebar, and search finds it.
  - **Needs you and New replies**: a session that waits for you shows what it asks and since when; a finished reply you have not looked at shows its first two lines. Point at a heading to mark its replies read. Opening or jumping to one marks it read, and so does reading it in Orca; **Mark all read** has Undo. Read marks are shared with the sideby Panel and `sideby sessions seen`. What needs you stays until you answer it. A bot's reply stays there after Orca puts its chat to sleep, and its row opens that chat (Orca 1.4.318 or later). When a session has ended since its row was drawn, the message has **Resume**; a running session's menu has **Copy resume command**.
  - **Next**: one line above the list names the session to look at now and why. Click it or press N: first what needs you, then new replies, bots last. It says so when nothing waits.
  - **States at a glance**: a question bubble needs you, a full dot is a new reply, a turning ring works. Chats asleep with nothing new are not counted as running.
  - **Unified search & async tool-output scan**: typing searches running and past sessions together with match highlights, deduplicating live rows, and supports optional cancellable tool-output scanning.
  - **In-place read-only conversation reader & adaptive panes**: click any row to read the conversation in-place (pure-DOM Markdown rendering, collapsible tool runs, `Load earlier`, and in-reader `⌘F` find). Drag Orca's right sidebar wider to expand automatically into a dual-pane (`>= 560 px`) or three-pane (`>= 840 px`, with project/category tree) workspace, or click the header pop-out icon to open the full local sideby `#sessions` page in an Orca browser tab.
  - **Follow-up skills**: a running session that waits for your next prompt shows up to three of the skills you use most after a turn. One click types the skill into that session's own Orca terminal and presses Enter. sideby checks right before that the session still waits and that its input is empty, says why when it does not send, and never sends an unclear one again. Claude Code, Codex, Antigravity CLI and Grok Build sessions in an Orca terminal have them.
  - **New AI session menu**: the button at the top shows the account the next session would use. It opens a menu for every AI sideby can rank: which account Auto would start and why, what each account has left, and + to start a session there in the workspace in front (ADR-0153). For Antigravity it also sets the default account of Orca's New Chat and `[agy00x]` auto-tagging.
  - **Live actions**: hover-reveal row actions for **Open** / **Workspace** / **Resume** / **Chat** / **Copy for AI** / **Copy resume command** / **Restart idle session** / **Send message**.
  - **Warm stdio bridge (`sideby orca-bridge`)**: keeps one warm sideby `Runtime` and SQLite History Index open for tens-of-milliseconds responses, falling back automatically to one-shot `sideby` CLI calls on older sideby installs.
- **Skills tab**: find a skill, click it, and its call is where you type.
  - It opens on the skills you use most, the steps of your workflow and the skills you installed last; each part folds. **Workflow** switches between your own (`skill-hints.json`, `workflows/*.json` in sideby's config folder) and those that come with sideby and fit your skills ([how to switch and write one](../../docs/guide/skills.md)). The search box finds any skill by name, by what it is for, or by the step you use it in. `Mod+Alt+K` opens the tab; click the search box before you type, as Orca leaves the keyboard in the AI.
  - With an AI in a terminal in front, a click types the call at your cursor, without Enter, and you go on typing. Click several to add several.
  - In an Orca Chat, a click copies the call. On macOS and Windows, **Click to fill in Chats too** (or `sideby orca fill-chat on --yes`) also inserts it where you type. sideby chooses an exact match from Chat's list with Tab and never sends the draft (ADR-0142). If you see **Text only**, choose the skill in Chat. If access is missing or the target is unclear, the click only copies.
  - **Only when you call it** lists the skills the AI does not pick by itself: yours first, then those whose own `SKILL.md` keeps the AI from calling them (**Set by the skill itself**). With more than 8 it starts folded. They stay in the other parts too, marked with a crossed eye. Point at any skill and click the eye at the end of its row to add it or take it out: the row first says what will change, and has **Undo** after. From the next session you open with sideby on, Claude Code no longer sees a skill you added, and a click on it works as before. Codex, Grok Build, pi and Antigravity CLI still see it. The same from a terminal: `sideby skills manual <name>`.
  - Every click also copies the call. A small grey `$` or `/` at the end of a row copies the form another AI uses.
  - When nothing was typed, the row says why.
- **Side chat tab**: ask about a session while it works. One of your accounts answers beside it from the session's record, without interrupting it. Each side chat is a tab; you choose who answers, and the choice is remembered. A Claude Code session can be answered from as a whole, by a copy of it that can use no tool. Select text in an answer or in a conversation to quote it in a question. **Give to the session** saves an answer as a conclusion and gives you one line to paste into the session, which then reads it; the plugin sends nothing to the session.

## Requirements

- Orca `>=1.4.291` with Plugins turned on (**Settings -> Plugins**).
- `sideby` installed and available on `PATH` (including inside WSL2 when using Windows Orca Desktop; the worker automatically resolves `sideby` in your WSL distribution across `bash`/`zsh`, `nvm`, `fnm`, `volta`, `mise`, `pnpm`, `bun`, and global `npm`).
- To route new Antigravity Chats to a chosen `agy` account, run `sideby orca setup --yes` (or set it up from the sideby web panel) and restart Orca once.

## Install

1. In Orca, open **Plugins**, find **sideby Sessions** and click **Install**. Orca shows what the plugin may do and asks you once.
2. Open **sideby Sessions** in the right sidebar. Without sideby on your computer, it shows the command to install it; run that in a terminal, then click **Refresh**.

Orca keeps the plugin up to date.

**From sideby instead**: click **Install in Orca** in `sideby ui`, or run

```sh
sideby orca plugin install          # shows what Orca will allow (exits 10)
sideby orca plugin install --yes    # approves and installs
```

This takes the copy from Orca's catalog. When Orca cannot get it there, sideby says so and installs the copy that comes with it, which works the same and is updated together with sideby.

### If you installed it from sideby before

Nothing to do: that copy goes on and updates with sideby. When you also install the one from Orca's catalog, that one runs and the older copy is switched off, not removed. `sideby orca plugin install` or **Remove the older copy** in `sideby ui` removes it, after showing you. Your filters and view choices stay when the older copy was 0.82.0 or later.

Orca shows "conflicts with another plugin" on both when the older copy is from before 0.82.0. Update sideby (`sideby update --yes`), then run `sideby orca plugin install --yes`. Or switch off the older copy, `local.sideby-sessions`, in Orca under **Plugins**.

### From a folder

For a checkout of sideby or an Orca without the catalog:

- **macOS, Linux**: `orca plugin install "$(npm root -g)/sideby/mods/orca" --json`
- **WSL2 with Orca on Windows** (inside WSL): `orca.exe plugin install "$(wslpath -w "$(npm root -g)/sideby/mods/orca")" --json`
- **Windows (PowerShell)**: `orca.exe plugin install "$(npm root -g)\sideby\mods\orca" --json`
- **A checkout**: `orca plugin install ./mods/orca --json`

Orca exits with `approval_required` (code `3`), lists the access (`trusted-worker`, `agent:read`, `workspace:read`) and prints the `--approve <fingerprint>` command. sideby keeps a copy installed from its own folder in step with `sideby update`, and asks you when a release wants more access.

### Remove

`sideby orca plugin uninstall --yes`, **Uninstall** in `sideby ui`, or Orca's **Plugins** page.

## Privacy and access

- Runs `sideby orca-bridge` (falling back to one-shot `sideby` CLI commands on older installs; on Windows Orca with WSL, invokes `wsl.exe --exec /usr/bin/env PATH=... <sideby>` with no shell interpolation and targets the matching WSL Orca environment for chats, terminals, and worktrees) and, when you press Open, Workspace, or Open full panel, `orca terminal switch`, `orca worktree activate`, or `orca tab create`, locally without a shell. Copy buttons route through the worker's local clipboard command (`pbcopy` on macOS, UTF-8 PowerShell `Set-Clipboard` / `clip` on Windows, `wl-copy` / `xclip` on Linux). Clicking a skill types its call into the terminal in front, never with Enter, and copies it; with **Click to fill in Chats too** on, which is off until you turn it on, it does the same in the Chat in front through Orca Computer Use, which reads Orca's window to find the input (kept in memory only); clicking a follow-up skill on a waiting session types it and presses Enter. Every call is built from sideby's own skill list by skill name, never from panel text. To know which tab is in front, the worker uses the client that Orca's own CLI uses, from the running Orca; that client keeps Orca's access token to itself, and when it gives no clear answer a click only copies. The HTML panel runs in an Orca isolated frame with all network and loopback requests blocked at the session layer.
- Reads only Orca's focused workspace context and agent status (`workspace:read`, `agent:read`) to match a uniquely active Chat by session id (`sessionId` or `orcaSessionId`).
- Keeps your filters and view choices in `~/.local/state/sideby/orca-panel.json`, so they stay when the plugin is installed anew. No session text is in it.
- Forwards only display, badge, target option, and in-memory reader fields to the panel. Search snippets and conversation messages stay strictly in memory (never written to `localStorage` or plugin storage); Markdown is built with DOM nodes only (never `innerHTML`). Side chats (your questions and the answers) are kept by sideby in its own state folder, mode 600; the plugin stores only which side chats are open, by id, never their text. Asking sends what is read of that session's record to the company behind the account that answers, and the tab says so before you send when that is another company than the session's own. Credentials, transcript file paths, PIDs, Orca terminal handles and `orcaSessionId` never leave the worker; a resume command is sent to the panel only on a failed Resume or unavailable clipboard so you can copy it manually.

## Validate and test

```sh
orca plugin validate mods/orca --json
orca plugin check mods/orca --json
orca plugin test mods/orca --json
```
