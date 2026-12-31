# ADR-0160: The Orca plugin acts only through Orca's public API

Date: 2026-12-28. Status: accepted. Replaces the parts of ADR-0140 and ADR-0142 about filling an Orca Chat, ADR-0139 §2 for everything but one read, ADR-0152 §1 for how the older copy is switched off, and the default shortcut of ADR-0135 §8, ADR-0139 and ADR-0140.

## Context

Orca shows a user what a plugin may do before they install it. The sideby plugin asked for `agent:read` and `workspace:read`, and then did more: through the client Orca's own CLI uses it read terminals, typed into them, moved the focus, switched another plugin off and drove Orca's window with Orca Computer Use; on Windows a hidden PowerShell process typed into the window. What the user agreed to was not what the plugin did. Orca's plugin directory does not list a plugin that does this ([issue 55](https://github.com/Adonis0123/sideby/issues/55)).

What Orca's plugin API offers (Host API 1.10, in Orca 1.4.291, the oldest the plugin runs on, and in 1.4.324; read in Orca's source and in the typings of `orca plugin types`):

| The plugin needs | Plugin API | Capability |
|---|---|---|
| Type a skill's call | `terminal.sendText`, only into a terminal of the workspace in front | `terminal:send` |
| Give the keyboard back to a terminal | `terminal.focus` | `workspace:write` |
| Show the workspace of a session in WSL | `workspace.open` | `workspace:write` |
| See whether a terminal shows an AI's input | Not enough: `terminal.read` gives what was printed, or the screen for a full-screen program, and does not say which, nor gives the draft. On 14 open terminals (Orca 1.4.323, macOS, 2026-12-28) it was the printed stream for 11; Orca's own help calls that unsuitable for telling what a terminal shows | |
| Know which tab is in front, and whether a terminal is drawn as a Chat | None | |
| Put text into a Chat | None | |
| Switch another plugin off | None | |

## Decision

1. **Everything the plugin changes in Orca goes through the plugin API or a documented `orca` command**, and the manifest names the capabilities: `workspace:write`, `terminal:read` and `terminal:send` join the two it had.
2. **One read stays on Orca's own client**: `session.tabs.list`, for the workspace in front. Without it a click could type into a terminal that is drawn as a Chat, where the user does not see it. `readTabs` in `mods/orca/src/front.mjs` can make no other call, changes nothing in that client, and the plugin's README says so. It goes when the plugin API can answer this.
3. **The screen comes from `orca terminal read --screen`**, a documented command, under `terminal:read`. sideby still decides from it whether anything may be typed.
4. **In an Orca Chat a click uses Orca's public `chat.insertInput` when available and otherwise copies that one skill.** (ADR-0168, ADR-0169; supersedes ADR-0162.) The switch, the helper calls and the Windows program are gone. `sideby orca fill-chat` stays for a while so that scripts do not break: it reads the old setting and clears it, and refuses `on`. The bridge still answers a plugin from before this decision, which may be waiting for the user's approval.
5. **The plugin changes no plugin's state.** When it runs and the other copy is on too, the panel says which one to switch off, and stops saying so within about 30 seconds after one is off. `sideby update` and `sideby orca plugin install`, which the user runs, still put two copies right.
6. **The plugin claims no shortcut.** Orca stops every plugin that shares a shortcut with another before either starts, so with `Mod+Alt+K` in both copies no panel was there to say anything. The command "sideby: Find a skill" stays, and a user can give it a shortcut in Orca's settings. Shortcuts are the only thing two copies can clash over: Orca keeps commands, panels and status bar items by plugin. Checked with the command registry of Orca 1.4.323 (2026-12-28): the manifest with the shortcut beside that of 0.87.0 stops both, the one without it runs beside 0.82.0, 0.87.0 and itself.
7. **Two WSL distributions are never taken for one another.** They can hold the same path, so the distribution a workspace names is compared before paths are, and the workspace Orca itself names for a session wins over one found by folder. When only another distribution has the folder, nothing of it is opened. On Windows no workspace is placed before it is known where sideby runs. While the workspace in front is on another machine or distribution, **Here** in History lists nothing and says why, even where a folder here has the same path. A workspace Orca does not list (it lists 500 at most) is not taken for one here either. A sideby that runs in Windows itself keeps the distribution in the path of a WSL folder.
8. **A refusal is told from an unclear answer by its code.** Only codes Orca gives before it touches a terminal (`capability_denied` and the like) mean that nothing was typed. After any other failure the row says to check, and nothing is typed again.

## Considered

- **Typing from the public `terminal.read`.** Its lines can be older than the screen, so an input box that is gone could still be found there.
- **Never typing, only copying.** Safe and needs no capability, and takes away what the Skills tab is for.
- **Guessing the tab in front from public answers.** ADR-0139 shows that they are the same for a terminal and a terminal drawn as a Chat.
- **Keeping the shortcut.** Whoever adds the copy from the catalog beside an older one gets two stopped plugins and an error that names neither.
- **Another shortcut for the new version.** It runs beside an older copy, and then clashes with the copy sideby itself installs from the same version.
- **Removing `sideby orca fill-chat` now.** It breaks a `--json` contract in a patch release.

## Limits

- `Mod+Alt+K` no longer opens the Skills tab until the user sets a shortcut. One set for the older copy does not carry over, as Orca keeps it by plugin.
- Two copies that both claim it, such as a catalog copy of 0.90.0 beside a folder copy, are still stopped by Orca. `sideby orca plugin install --yes` or Orca's **Plugins** page puts that right.
- A folder copy from 0.82.0 to 0.90.0 switches itself off once it sees the catalog copy, so the words can be gone before the user reads them.
- WSL: Orca's client answers for the tabs of a workspace in WSL only after changes inside that client, which are gone. A click there copies, and Side chat does not find the session in front by itself. Opening a session's terminal may show its workspace only. Not tried on Windows; the choice between distributions is covered by tests only.
- A click into a terminal starts one `orca` command before the keys, 35 to 37 ms (4 reads, Orca 1.4.323, macOS, 2026-12-28), where ADR-0139 started none.
- An Orca that changes `session.tabs.list` turns typing into copying.
- WSL: where a session's worktree was removed and another was made in the same folder, Orca lists the folder under another `identity:` id, and a click on the session's row opens that one and counts the reply as read (#59). Found in review with a mocked host on 2026-12-29, not tried on Windows.
- Orca shows a plugin's panel only beside a workspace, and shows nothing of what a command answers when a status bar item ran it (Orca 1.4.323, macOS, 2026-12-29). On a page without a workspace, such as Tasks, a click on one of the plugin's status bar items can open no panel; the item then reads "Open a workspace first" for 5 seconds, each item for its own 5 seconds, and its tooltip holds what the command answers: what it had to say anyway, then that a workspace must be open. Orca refuses a status bar update whose text is longer than 64 characters or whose tooltip is longer than 256 (host API 1.10), so a title or an error in them is cut to fit and the sentence on the workspace stays whole. The plugin API has no call that shows a panel there, and a notification would need one more capability.
- A Chat in a workspace that a WSL runtime hosts starts only with a sideby that takes the workspace's exact selector. An older sideby is told to update, and starts none there.

## Consequences

- The plugin asks for more access than before, so Orca asks the user to approve it once more. It does less than before.
- Where Orca can show only the workspace of a session, the answer says so, and the panel names the workspace instead of the tab. The reply counts as read all the same (ADR-0159, decision 2).
