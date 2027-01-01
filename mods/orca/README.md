# sideby Sessions (Orca Plugin)

[sideby](https://github.com/Adonis0123/sideby) is a free command-line app that runs all your AI coding accounts side by side. This plugin shows their sessions in Orca. It needs sideby on your computer: `npm install -g sideby`.

It brings sideby's unified Live Sessions, cross-account Session History, read-only Markdown conversation reader, and Antigravity (`agy`) Chat controls into Orca:

- **Status bar**:
  - **Current session (`current-session`)**: shows a short running count (`sideby · 2 sessions`), or the name of the session in front where Orca's plugin API gives it (Orca 1.4.328 does not; the **Current** line in Running does). When other sessions wait for you or have new replies, it starts with their count (`2 need you · 3 new`). Clicking goes to the session that needs you, then to the next new reply; point at it to see which. With nothing waiting it opens the panel. **sideby: Copy current session for AI** in the command palette copies the session in front where the plugin API names it, and else opens the panel for you to pick one.
  - **New Antigravity Chat target (`chat-target`)**: shown automatically when two or more `agy` accounts exist (`New Chat: Auto → agy002` or `New Chat: agy002`), highlighting setup or conflict warnings when routing is not yet active. Clicking opens the sidebar picker.
  - Orca shows the panel only beside a workspace. On a page without one, such as Tasks, an item that cannot open the panel reads **Open a workspace first** for a few seconds; its tooltip says the rest.
- **Unified HTML sidebar panel (`sideby Sessions`)**:
  - **History by default + Running view**: browse past sessions of every account and AI (Claude Code, Codex, Grok Build, pi, Antigravity) immediately without typing first, with infinite scrolling, time range (`Today` / `7 days` / `30 days` / `All time`), AI family, account, current-workspace (`Here`), script, and grouping: by time as it opens, or by project (3 sessions each, then **Show N more**), category, tool or account. Removed worktrees stay in their repository; temporary folders share one **Other folders** group.
  - **Recently closed**: a chip in History that lists the sessions you closed in the last 30 days, the last one first, also when their last message is days old. Each has **Resume**, or **Reopen** for a chat of an Orca bot: that same chat opens again in the bot's tab bar, with its history. sideby notes closing times from the first version with this chip on; an earlier one is placed by its last activity.
  - **Running, project by project**: every repository with something going on has a heading that says what waits inside (`4 working · 5 new · 1 needs you`), folded or not. The project of the workspace in front comes first and unfolded; a short list opens in full. All your Orca bots share one group, and chats asleep elsewhere another. Headings stay where they are while you use the list. The menu beside the filters switches to **By status** (Needs you, Working, New replies, then the rest), and the button next to it folds or unfolds everything. A row shows the workspace by its name in Orca's sidebar, and search finds it.
  - **Needs you and New replies**: a session that waits for you shows what it asks and since when; a finished reply you have not looked at shows its first two lines. Point at a heading to mark its replies read. Opening or jumping to one marks it read, and so does reading it in Orca; **Mark all read** has Undo. Read marks are shared with the sideby Panel and `sideby sessions seen`. What needs you stays until you answer it. A bot's reply stays there after Orca puts its chat to sleep, and its row opens that chat (Orca 1.4.318 or later). When a session has ended since its row was drawn, the message has **Resume**; a running session's menu has **Copy resume command**.
  - **Current**: the line above Next names the session you are looking at in Orca, a terminal, a Chat or a bot's chat, also while its row is folded away or filtered out. Click it to find the row, which has the same filled word and a colored edge. It follows a change of tab within about a second, says so when the tab has no AI or Orca does not answer, and never marks a reply read.
  - **Next**: one line above the list names the session to look at now and why. Click it or press N: first what needs you, then new replies, bots last. It says so when nothing waits.
  - **States at a glance**: a question bubble needs you, a full dot is a new reply, a turning ring works. Chats asleep with nothing new are not counted as running.
  - **Unified search & async tool-output scan**: typing searches running and past sessions together with match highlights, deduplicating live rows, and supports optional cancellable tool-output scanning.
  - **In-place read-only conversation reader & adaptive panes**: click any row to read the conversation in-place (pure-DOM Markdown rendering, collapsible tool runs, `Load earlier`, and in-reader `⌘F` find). Drag Orca's right sidebar wider to expand automatically into a dual-pane (`>= 560 px`) or three-pane (`>= 840 px`, with project/category tree) workspace, or click the header pop-out icon to open the full local sideby `#sessions` page in an Orca browser tab.
  - **Follow-up skills**: a running session that waits for your next prompt shows up to three of the skills you use most after a turn. One click types the skill into that session's own Orca terminal and presses Enter. sideby checks right before that the session still waits and that its input is empty, says why when it does not send, and never sends an unclear one again. Claude Code, Codex, Antigravity CLI and Grok Build sessions in an Orca terminal have them.
  - **New AI session menu**: the button at the top shows the account the next session would use. It opens a menu for every AI sideby can rank: which account Auto would start and why, what each account has left, and + to start a session there in the workspace in front (ADR-0153). For Antigravity it also sets the default account of Orca's New Chat and `[agy00x]` auto-tagging.
  - **Hand over**: a row's menu gives a running session to another account (**Hand over to…**), or moves a Claude or Antigravity chat to another account of the same AI (**Use another account…**). The row then shows how far it got. Terminal sessions and Claude chats need Auto Handoff.
  - **Live actions**: hover-reveal row actions for **Open** / **Workspace** / **Resume** / **Chat** / **Copy for AI** / **Copy resume command** / **Restart idle session** / **Send message**.
  - **Warm stdio bridge (`sideby orca-bridge`)**: keeps one warm sideby `Runtime` and SQLite History Index open for tens-of-milliseconds responses, falling back automatically to one-shot `sideby` CLI calls on older sideby installs.
- **Skills tab**: find a skill, click it, and its call is where you type.
  - It opens on the skills you use most, the steps of your workflow and the skills you installed last; each part folds. **Workflow** switches between your own (`skill-hints.json`, `workflows/*.json` in sideby's config folder) and those that come with sideby and fit your skills ([how to switch and write one](../../docs/guide/skills.md)). The search box finds any skill by name, by what it is for, or by the step you use it in. The command **sideby: Find a skill** opens the tab; give it a shortcut in Orca under **Settings -> Shortcuts** if you like. Click the search box before you type, as Orca leaves the keyboard in the AI.
  - With an AI in a terminal in front, in the workspace you are in, a click types the call at your cursor, without Enter, and you go on typing. Click several to add several. A unique, plain Codex skill name gets a trailing space in the terminal. Duplicate or dotted names keep the picker open.
  - In an Orca Chat with `chat.insertInput` available to the plugin, click a skill to insert it at the cursor without sending. Each click requests insertion, even while Orca looks up the previous skill. Where Orca can only copy the call, the row says "Copied". For Claude Code and Antigravity CLI the copy of a skill they do not see by themselves carries the path of its `SKILL.md`, so they find it behind a picture or other text too.
  - **Only when you call it** lists the skills the AI does not pick by itself: yours first, then those whose own `SKILL.md` keeps the AI from calling them (**Set by the skill itself**). With more than 8 it starts folded. They stay in the other parts too, marked with a crossed eye. Point at any skill and click the eye at the end of its row to add it or take it out: the row first says what will change, and has **Undo** after. From the next session you open with sideby on, Claude Code no longer sees a skill you added, and a click on it works as before. Codex, Grok Build, pi and Antigravity CLI still see it. The same from a terminal: `sideby skills manual <name>`.
  - A small grey `$` or `/` at the end of a row copies the form another AI uses. Only the last successful copy stays on the clipboard.
  - When a skill badge appears, keep typing. If Orca shows a list, select the matching skill.
  - If the copy fails, the row tells you how to try again.
- **Side chat tab**: ask about a session while it works. One of your accounts answers beside it from the session's record, without interrupting it. Each side chat is a tab; the session's own account and model answer unless you pick others, which is kept at once. Paste a screenshot, drop a file, or add one with **+**. A Claude Code session can be answered from as a whole, by a copy of it. When Claude Code answers about a Claude Code session, it can use that session's tools and skills with the same permissions: it looks for itself, shows each step, changes something only when you ask, and asks you in the tab what needs a yes. Select text in an answer or in a conversation to quote it in a question. Type `/` for a skill of that session and `@` for a file of its folder. While an answer is written, Enter or **Ask next** saves one more question above the box; press **Send** on it when the answer is done. The magnifier beside the clock, or Cmd/Ctrl+F, finds words in the questions and answers. **Give to the session** saves an answer as a conclusion and gives you one line to paste into the session, which then reads it; the plugin sends nothing to the session.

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

Nothing to do: that copy goes on and updates with sideby. If you prefer the one from Orca's catalog, keep only one of the two: `sideby orca plugin install` or **Remove the older copy** in `sideby ui` removes the older copy, after showing you. Your filters and view choices stay when the older copy was 0.82.0 or later.

With both switched on, the panel says which one to switch off: in Orca, open **Plugins** and switch off or remove the older copy, `local.sideby-sessions`; or run `sideby orca plugin install --yes`. The plugin never switches another plugin on or off. If Orca shows "conflicts with another plugin" and stops both, both are 0.90.0 or older and use the same shortcut; the same steps put that right.

### From a folder

For a checkout of sideby or an Orca without the catalog:

- **macOS, Linux**: `orca plugin install "$(npm root -g)/sideby/mods/orca" --json`
- **WSL2 with Orca on Windows** (inside WSL): `orca.exe plugin install "$(wslpath -w "$(npm root -g)/sideby/mods/orca")" --json`
- **Windows (PowerShell)**: `orca.exe plugin install "$(npm root -g)\sideby\mods\orca" --json`
- **A checkout**: `orca plugin install ./mods/orca --json`

Orca exits with `approval_required` (code `3`), lists the access (`trusted-worker`, `agent:read`, `workspace:read`, `workspace:write`, `terminal:read`, `terminal:send`) and prints the `--approve <fingerprint>` command. sideby keeps a copy installed from its own folder in step with `sideby update`, and asks you when a release wants more access.

### Remove

`sideby orca plugin uninstall --yes`, **Uninstall** in `sideby ui`, or Orca's **Plugins** page.

## Privacy and access

What Orca asks you to allow, and what the plugin does with it:

| Access | Used for |
|---|---|
| `agent:read`, `workspace:read` | Which workspace is in front, its agents and terminals, to match a Chat or session by its id |
| `workspace:write` | Giving the keyboard back to your terminal after a click in the panel, and showing the workspace of a session you open. It renames, hides and creates nothing |
| `terminal:read` | Reading the screen of the terminal in front when you click a skill, to see that an AI's input is there |
| `terminal:send` | Typing the skill you clicked |

- **Typing a skill.** Only on your click, only into the AI terminal in front, through Orca's plugin API (`terminal.sendText`), never with Enter. The call is built from sideby's own skill list by the skill's name, never from panel text. When a restored Codex tab has no session status, hosts with `terminal.confirmCodex` can confirm the same local terminal still runs Codex in the foreground. A tab title alone never authorizes typing. The plugin checks the terminal's current screen through `terminal.readScreen` where Orca provides it, or `orca terminal read --screen` on other versions. Sideby checks that screen in memory on your computer and keeps no copy. If Orca limits rapid clicks, the plugin asks you to try again shortly. It can still copy unless Orca also refuses the panel request. Anything unclear only copies.
- **One read outside Orca's plugin API.** The API does not say which tab is in front, or that a terminal is drawn as a Chat. The plugin asks for that through the client Orca's own CLI uses, loaded from the running Orca: the one method `session.tabs.list`, for the workspace in front. It asks at a click in the Skills tab or on Refresh, when the Skills tab or the Side chat tab opens, about every 2 seconds while the Skills tab is showing, when the pointer comes into the panel or the window gets the focus while the Side chat tab is showing, when the workspace in front changes once the Skills tab has been opened, and, while Running is showing, about once a second, when the pointer comes into the panel, after a jump and after each new list, one question at a time. It only reads, no other method can be called from the code (`src/front.mjs`), nothing in that client is changed, and the client keeps Orca's access token to itself. Without an answer, as for workspaces in WSL, a click only copies and the Current line says that Orca does not say.
- **It does not** drive Orca's window or keyboard, or switch plugins on or off. It puts a skill into a Chat only on your click and only through Orca's own `chat.insertInput`, where Orca allows that; it never sends the message.
- **Programs it starts**, without a shell: `sideby orca-bridge` (or one-shot `sideby` commands on older installs; on Windows with WSL, `wsl.exe --exec /usr/bin/env PATH=... <sideby>`), and documented `orca` commands: `agent list`, `bot list`, `host list` and `plugin list` to read, `terminal read --screen` as above, and, when you press Open, Workspace or Open full panel, `terminal switch`, `worktree activate`, `bot chats open`, `plugin open` or `tab create`. To show which sessions run in Orca, what state they are in and which replies you read there, sideby itself reads `agent list`, `terminal list` and `worktree ps`; of the last it keeps ids, states, times and whether a reply was read, never the text. It also uses `orca` commands for what you ask it there, such as starting a session, reopening a bot's closed chat (`bot list`, `bot chats open`) or clicking a follow-up skill on a waiting session, which types it and presses Enter.
- **Clipboard.** Copy buttons and every click on a skill copy with your system's own command (`pbcopy` on macOS, PowerShell `Set-Clipboard` or `clip` on Windows, `wl-copy` or `xclip` on Linux).
- **Network.** The HTML panel runs in an Orca isolated frame with all network and loopback requests blocked.
- Keeps your filters and view choices in `~/.local/state/sideby/orca-panel.json`, so they stay when the plugin is installed anew. No session text is in it.
- Forwards only display, badge, target option, and in-memory reader fields to the panel. Search snippets and conversation messages stay strictly in memory (never written to `localStorage` or plugin storage); Markdown is built with DOM nodes only (never `innerHTML`). Side chats (your questions, the files you attach and the answers) are kept by sideby in its own state folder, mode 600; the plugin stores only which side chats are open, by id, never their text. Asking sends what is read of that session's record to the company behind the account that answers, and the tab says so before you send when that is another company than the session's own. Credentials, transcript file paths, PIDs, Orca terminal handles and `orcaSessionId` never leave the worker; a resume command is sent to the panel only on a failed Resume or unavailable clipboard so you can copy it manually.

## Validate and test

```sh
orca plugin validate mods/orca --json
orca plugin check mods/orca --json
orca plugin test mods/orca --json
```

The page loads `panel/panel.js` and `panel/panel.css`, which `node scripts/build-orca-bundle.ts` in the sideby repository builds, readable, from the other files in `panel/`. The npm package holds only the built ones.

## Third-party code

Answers in Side chat are drawn with the libraries Orca Chat uses, shipped as plain files in `panel/vendor/` with their licences, and one rule taken from Orca:

- `panel/vendor/highlights/`: [`@pierre/highlights`](https://www.npmjs.com/package/@pierre/highlights) 0.7.0, unchanged (Apache-2.0; `LICENSE.md`, `NOTICE.md`).
- `panel/vendor/markdown/`: micromark, mdast, remend and a few files of [Orca](https://github.com/stablyai/orca), bundled into one readable file (MIT, remend Apache-2.0; every package and its licence is in `LICENSES.txt`).
- `panel/sidechat/names.js` (in `panel/panel.js`): the rule that makes a model's name from its id is ported from [Orca](https://github.com/stablyai/orca) 1.4.323 (`model-id-label.ts`, MIT, Copyright (c) 2026 Lovecast Inc.; the licence text is at the top of `panel/vendor/markdown/LICENSES.txt`).

`node scripts/build-orca-vendor.ts` in the sideby repository writes both vendor folders from pinned versions; the bundle's source is in `scripts/orca-vendor/`.
