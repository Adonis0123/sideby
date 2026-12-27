# sideby Sessions (Orca Plugin)

An Orca plugin that brings sideby's unified Live Sessions, cross-account Session History, read-only Markdown conversation reader, and Antigravity (`agy`) Chat controls into Orca:

- **Status bar**:
  - **Current session (`current-session`)**: displays the focused Chat label when Orca confirms a single focused agent, or a short running count (`sideby · 2 sessions`). When other sessions wait for you or have new replies, it starts with their count (`2 need you · 3 new`). Clicking copies the session reference or opens the sidebar panel.
  - **New Antigravity Chat target (`chat-target`)**: shown automatically when two or more `agy` accounts exist (`New Chat: Auto → agy002` or `New Chat: agy002`), highlighting setup or conflict warnings when routing is not yet active. Clicking opens the sidebar picker.
- **Unified HTML sidebar panel (`sideby Sessions`)**:
  - **History by default + Running view**: browse past sessions of every account and AI (Claude Code, Codex, Grok Build, pi, Antigravity) immediately without typing first, with infinite scrolling, time range (`Today` / `7 days` / `30 days` / `All time`), AI family, account, current-workspace (`Here`), script, and grouping: by time as it opens, or by project (3 sessions each, then **Show N more**), category, tool or account. Removed worktrees stay in their repository; temporary folders share one **Other folders** group.
  - **Recently closed**: a chip in History that lists the sessions you closed in the last 30 days, the last one first, also when their last message is days old. Each has **Resume**. sideby notes closing times from the first version with this chip on; an earlier one is placed by its last activity.
  - **Needs you, Working and New replies**: the Running view starts with the sessions that wait for you, each with what it asks and since when, then **Working**, the sessions busy right now in any workspace (a row shows the workspace by its name in Orca's sidebar, and search finds it), then finished replies you have not looked at, with their first two lines. Opening or jumping to one marks it read; **Mark all read** has Undo. Read marks are shared with the sideby Panel and `sideby sessions seen`. What needs you stays until you answer it. A bot's reply stays there after Orca puts its chat to sleep, and its row opens that chat (Orca 1.4.318 or later). When a session has ended since its row was drawn, the message has **Resume**; a running session's menu has **Copy resume command**.
  - **Unified search & async tool-output scan**: typing searches running and past sessions together with match highlights, deduplicating live rows, and supports optional cancellable tool-output scanning.
  - **In-place read-only conversation reader & adaptive panes**: click any row to read the conversation in-place (pure-DOM Markdown rendering, collapsible tool runs, `Load earlier`, and in-reader `⌘F` find). Drag Orca's right sidebar wider to expand automatically into a dual-pane (`>= 560 px`) or three-pane (`>= 840 px`, with project/category tree) workspace, or click the header pop-out icon to open the full local sideby `#sessions` page in an Orca browser tab.
  - **Follow-up skills**: a running session that waits for your next prompt shows up to three of the skills you use most after a turn. One click types the skill into that session's own Orca terminal and presses Enter. sideby checks right before that the session still waits and that its input is empty, says why when it does not send, and never sends an unclear one again. Claude Code, Codex, Antigravity CLI and Grok Build sessions in an Orca terminal have them.
  - **Compact Antigravity Chat picker & live actions**: single-line header pill (`Auto → agy002`) with anchored popover for default account and `[agy00x]` auto-tagging; hover-reveal row actions for **Open** / **Workspace** / **Resume** / **Chat** / **Copy for AI** / **Copy resume command** / **Restart idle session** / **Send message**.
  - **Warm stdio bridge (`sideby orca-bridge`)**: keeps one warm sideby `Runtime` and SQLite History Index open for tens-of-milliseconds responses, falling back automatically to one-shot `sideby` CLI calls on older sideby installs.
- **Skills tab**: find a skill, click it, and its call is where you type.
  - It opens on the skills you use most, the steps of your workflow and the skills you installed last; each part folds. **Workflow** switches between your own (`skill-hints.json`, `workflows/*.json` in sideby's config folder) and those that come with sideby and fit your skills ([how to switch and write one](../../docs/guide/skills.md)). The search box finds any skill by name, by what it is for, or by the step you use it in. `Mod+Alt+K` opens the tab; click the search box before you type, as Orca leaves the keyboard in the AI.
  - With an AI in a terminal in front, a click types the call at your cursor, without Enter, and you go on typing. Click several to add several.
  - In an Orca Chat, a click copies the call for you to paste. On macOS, **Click to fill in Chats too** (or `sideby orca fill-chat on --yes`) puts it into the Chat's input instead, through Orca Computer Use and never sent: sideby types the call, and when the Chat's own list opens on that very skill, takes it with Tab, so it is a real skill there and not only text (ADR-0142). When Orca Computer Use is not allowed yet, or it is unclear which input is meant, the click copies.
  - **Only when you call it** lists the skills the AI does not pick by itself: yours first, then those whose own `SKILL.md` keeps the AI from calling them (**Set by the skill itself**). With more than 8 it starts folded. They stay in the other parts too, marked with a crossed eye. Point at any skill and click the eye at the end of its row to add it or take it out: the row first says what will change, and has **Undo** after. From the next session you open with sideby on, Claude Code no longer sees a skill you added, and a click on it works as before. Codex, Grok Build, pi and Antigravity CLI still see it. The same from a terminal: `sideby skills manual <name>`.
  - Every click also copies the call. A small grey `$` or `/` at the end of a row copies the form another AI uses.
  - When nothing was typed, the row says why.

## Requirements

- Orca `>=1.4.291` with Plugins turned on (**Settings -> Plugins**).
- `sideby` installed and available on `PATH` (including inside WSL2 when using Windows Orca Desktop; the worker automatically resolves `sideby` in your WSL distribution across `bash`/`zsh`, `nvm`, `fnm`, `volta`, `mise`, `pnpm`, `bun`, and global `npm`).
- To route new Antigravity Chats to a chosen `agy` account, run `sideby orca setup --yes` (or set it up from the sideby web panel) and restart Orca once.

## Install and enable

The easiest way on any OS or package manager (macOS, Linux, Windows, or WSL2) is either:

- **In the sideby web panel**: open `sideby ui` → click **Install in Orca** (on the home banner or **Sessions** page), review the permissions Orca lists, and click **Approve & install**.
- **From the CLI**:

```sh
sideby orca plugin install          # previews Orca's permissions (exits 10)
sideby orca plugin install --yes    # approves and installs
```

Or run Orca's own install command directly from a global npm install of `sideby`:

- **macOS / native Linux**:

  ```sh
  orca plugin install "$(npm root -g)/sideby/mods/orca" --json
  ```

- **WSL2 with Windows Orca Desktop** (run inside WSL):

  ```sh
  orca.exe plugin install "$(wslpath -w "$(npm root -g)/sideby/mods/orca")" --json
  ```

- **Native Windows (PowerShell)**:

  ```powershell
  orca.exe plugin install "$(npm root -g)\sideby\mods\orca" --json
  ```

- **Local `sideby` checkout**:

  ```sh
  orca plugin install ./mods/orca --json
  ```

On first install (or when upgrading from an older `ui: "components"` version), Orca exits with `approval_required` (exit code `3`) and lists the requested access (`trusted-worker`, `agent:read`, `workspace:read`) together with the exact `--approve <fingerprint>` command. An update that adds a command, a shortcut or a panel asks once more; the access it asks for is the same.

Once installed from your `sideby` package directory (including via `\\wsl.localhost\<distro>\...` on WSL2), `sideby` keeps `local.sideby-sessions` in sync **automatically by default** across `sideby update`, `npm i -g sideby@latest`, the sideby Panel, and Orca startup whenever permissions do not expand — and surfaces a one-click **Review & approve** prompt if a release asks for new access. Remove it anytime with `sideby orca plugin uninstall --yes` (or **Uninstall** in the Panel).

## Privacy and access

- Runs `sideby orca-bridge` (falling back to one-shot `sideby` CLI commands on older installs; on Windows Orca with WSL, invokes `wsl.exe --exec /usr/bin/env PATH=... <sideby>` with no shell interpolation and targets the matching WSL Orca environment for chats, terminals, and worktrees) and, when you press Open, Workspace, or Open full panel, `orca terminal switch`, `orca worktree activate`, or `orca tab create`, locally without a shell. Copy buttons route through the worker's local clipboard command (`pbcopy` on macOS, UTF-8 PowerShell `Set-Clipboard` / `clip` on Windows, `wl-copy` / `xclip` on Linux). Clicking a skill types its call into the terminal in front, never with Enter, and copies it; with **Click to fill in Chats too** on, which is off until you turn it on, it does the same in the Chat in front through Orca Computer Use, which reads Orca's window to find the input (kept in memory only); clicking a follow-up skill on a waiting session types it and presses Enter. Every call is built from sideby's own skill list by skill name, never from panel text. To know which tab is in front, the worker uses the client that Orca's own CLI uses, from the running Orca; that client keeps Orca's access token to itself, and when it gives no clear answer a click only copies. The HTML panel runs in an Orca isolated frame with all network and loopback requests blocked at the session layer.
- Reads only Orca's focused workspace context and agent status (`workspace:read`, `agent:read`) to match a uniquely active Chat by session id (`sessionId` or `orcaSessionId`).
- Forwards only display, badge, target option, and in-memory reader fields to the panel. Search snippets and conversation messages stay strictly in memory (never written to `localStorage` or plugin storage); Markdown is built with DOM nodes only (never `innerHTML`). Credentials, transcript file paths, PIDs, Orca terminal handles and `orcaSessionId` never leave the worker; a resume command is sent to the panel only on a failed Resume or unavailable clipboard so you can copy it manually.

## Validate and test

```sh
orca plugin validate mods/orca --json
orca plugin check mods/orca --json
orca plugin test mods/orca --json
```
