# sideby Sessions (Orca Plugin)

An Orca plugin that surfaces your running [sideby](https://github.com/Adonis0123/sideby) Live Sessions and Antigravity (`agy`) Chat accounts inside Orca:

- **Status bar**:
  - **Current session (`current-session`)**: displays the focused Chat label only when Orca confirms a single focused agent, or a short running count (`sideby · 2 sessions`). Clicking copies the session reference or opens the sidebar panel.
  - **New Antigravity Chat target (`chat-target`)**: shown automatically when two or more `agy` accounts exist (`New Chat: Auto → agy002` or `New Chat: agy002`), highlighting setup or conflict warnings when routing is not yet active. Clicking opens the sidebar picker.
- **Sidebar panel (`sideby Sessions`)**:
  - **New Antigravity Chat picker**: choose `Auto` (most remaining cached Gemini quota) or pin a specific `agy` account (`agy:main`, `agy002`) for newly created Antigravity Chats, with shim/conflict/sign-in callouts when needed.
  - **Open a session**: each row has **Open**, which switches Orca to the terminal tab the session runs in, or **Workspace** when only its worktree can be shown (Orca Chats, sessions sideby cannot tie to a terminal). Sessions outside Orca are marked "not in Orca". The same as `sideby sessions open <account|session-id>`.
  - **Search every session**: the search box filters running sessions and also searches past sessions of every account and AI (Claude Code, Codex, Grok Build, pi, Antigravity) through sideby's History Index, by title, folder or anything you asked. Past results show the account, folder, when, and the matching words. **Open** switches to a session that runs in Orca; **Resume** continues one that has ended in a new Orca terminal, in its folder and account (the same as `sideby history open <id> --terminal orca`). A session running outside Orca can only be copied, so it is never started twice.
  - **Per-Chat account badges and tagging**: shows a prominent `[agy00x]` / `Pre-existing` / `Disabled` / `Missing` badge on both live and sleeping Antigravity Chats, with one-click `Tag [agy00x]` when a Chat has a custom title and a Copy button that copies the session summary with its id for another AI.

## Requirements

- Orca `>=1.4.248` with Plugins turned on (**Settings -> Plugins**).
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

On first install, Orca exits with `approval_required` (exit code `3`) and prints the requested access (`trusted-worker`, `agent:read`, `workspace:read`) together with the exact `--approve <fingerprint>` command. Review the requested access and re-run that command with `--approve <fingerprint>` to enable the plugin.

## Privacy and access

- Runs `sideby sessions --json`, `sideby orca chats --ids-stdin --json`, `sideby orca target`, `sideby orca tag`, `sideby history --json` while you type in the search box, `sideby history open` when you press Resume, and, when you press Open or Workspace, `orca terminal switch` or `orca worktree activate`, locally without a shell, and makes no network requests.
- Reads only Orca's focused workspace context and agent status (`workspace:read`, `agent:read`) to match a uniquely active Chat by session id (`sessionId` or `orcaSessionId`).
- Forwards only display, badge, target option, and copy fields (`label`, `sessionId`, `reference`, `status`, `cwd`, `startedFrom`, `guessed`, `isCurrent`, `accountBadge`, `bindingState`, `canTag`, `tagKey`, `openKind`) to the sidebar panel. For past sessions it forwards `sessionId`, `title`, `accountLabel`, `family`, `projectName`, `cwd`, `updatedAt`, `live`, the button kind, and `snippet`: a short excerpt of your prompt or the reply where the words matched. Search results are kept in memory only, never in the plugin's storage. Credentials, transcript files and paths, PIDs, Orca terminal handles and `orcaSessionId` never leave the worker; a resume command is sent only with a failed Resume, so you can paste it yourself.

## Validate and test

```sh
orca plugin validate mods/orca --json
orca plugin test mods/orca --json
orca plugin check mods/orca --json
```
