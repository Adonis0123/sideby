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
  - **Skills**: the third view starts from what you are doing. It shows your own flow (one line for each thing you may be doing; a click puts its skill into the input of the chat in front, without sending it; the chat's name at the top takes you there), the skills you added last and a cheat sheet by scene, with a search over all of it. In an Orca Chat (Claude Code, Antigravity) the click opens a box in the panel with the skill in it, and your Enter sends it. With no chat in front a click copies `/name`, or `$name` for Codex. The flow and the cheat sheet come from an optional hint file; without it you get the last added skills and one list, the most used first. `Mod+Alt+K` opens it with the search box ready.
  - **Compact Antigravity Chat picker & live actions**: single-line header pill (`Auto → agy002`) with anchored popover for default account and `[agy00x]` auto-tagging; hover-reveal row actions for **Open** / **Workspace** / **Resume** / **Chat** / **Copy for AI** / **Copy resume command** / **Restart idle session** / **Send message**.
  - **Warm stdio bridge (`sideby orca-bridge`)**: keeps one warm sideby `Runtime` and SQLite History Index open for tens-of-milliseconds responses, falling back automatically to one-shot `sideby` CLI calls on older sideby installs.

## Requirements

- Orca `>=1.4.291` with Plugins turned on (**Settings -> Plugins**).
- `sideby` installed and available on `PATH`.
- To route new Antigravity Chats to a chosen `agy` account, run `sideby orca setup --yes` (or set it up from the sideby web panel) and restart Orca once.

## Install and enable

From a global npm install of `sideby`:

```sh
orca plugin install "$(npm root -g)/sideby/mods/orca" --json
```

From a local `sideby` checkout:

```sh
orca plugin install ./mods/orca --json
```

On first install (or when upgrading from an older `ui: "components"` version), Orca exits with `approval_required` (exit code `3`) and prints the requested access (`trusted-worker`, `agent:read`, `workspace:read`) together with the exact `--approve <fingerprint>` command. The version that added the Skills shortcut asks once more, because a new command and keybinding need approval; the access it asks for is the same. Review the requested access and re-run that command with `--approve <fingerprint>` to enable the plugin.

## Privacy and access

- Runs `sideby orca-bridge` (falling back to one-shot `sideby` CLI commands on older installs) and, when you press Open, Workspace, or Open full panel, `orca terminal switch`, `orca worktree activate`, or `orca tab create`, locally without a shell. The Skills view only copies. When you click a follow-up skill on a waiting session, sideby runs `orca terminal send` with `--enter`. The text is built from the skill's name, never by the panel. The HTML panel runs in an Orca isolated frame with all network and loopback requests blocked at the session layer.
- Reads only Orca's focused workspace context and agent status (`workspace:read`, `agent:read`) to match a uniquely active Chat by session id (`sessionId` or `orcaSessionId`).
- Forwards only display, badge, target option, and in-memory reader fields to the panel. Search snippets and conversation messages stay strictly in memory (never written to `localStorage` or plugin storage); Markdown is built with DOM nodes only (never `innerHTML`). Credentials, transcript file paths, PIDs, Orca terminal handles and `orcaSessionId` never leave the worker; a resume command is sent to the panel only on a failed Resume or unavailable clipboard so you can copy it manually.

## Validate and test

```sh
orca plugin validate mods/orca --json
orca plugin check mods/orca --json
orca plugin test mods/orca --json
```
