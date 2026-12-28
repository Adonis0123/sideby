# ADR-0158: The Orca plugin acts only through Orca's public API

Date: 2026-12-28. Status: accepted. Replaces the parts of ADR-0140 and ADR-0142 about filling an Orca Chat, ADR-0139 §2 for everything but one read, and ADR-0152 §1 for how the older copy is switched off.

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
4. **In an Orca Chat a click copies.** The switch, the helper calls and the Windows program are gone. `sideby orca fill-chat` stays for a while so that scripts do not break: it reads the old setting and clears it, and refuses `on`. The bridge still answers a plugin from before this decision, which may be waiting for the user's approval.
5. **The plugin changes no plugin's state.** When it runs and the other copy is on too, the panel says which one to switch off. `sideby update` and `sideby orca plugin install`, which the user runs, still put two copies right.
6. **A refusal is told from an unclear answer by its code.** Only codes Orca gives before it touches a terminal (`capability_denied` and the like) mean that nothing was typed. After any other failure the row says to check, and nothing is typed again.

## Considered

- **Typing from the public `terminal.read`.** Its lines can be older than the screen, so an input box that is gone could still be found there.
- **Never typing, only copying.** Safe and needs no capability, and takes away what the Skills tab is for.
- **Guessing the tab in front from public answers.** ADR-0139 shows that they are the same for a terminal and a terminal drawn as a Chat.
- **Dropping the shortcut so that two copies can run side by side.** Everyone would lose `Mod+Alt+K` for a state few are in.
- **Removing `sideby orca fill-chat` now.** It breaks a `--json` contract in a patch release.

## Limits

- Two copies with the same shortcut: Orca stops both, so no panel is there to say anything. Orca's **Plugins** page shows the conflict, and the user switches one off there or runs `sideby orca plugin install --yes`. Copies up to 0.87.0 still switch themselves off. The panel's own words show only where the shortcut was changed.
- WSL: Orca's client answers for the tabs of a workspace in WSL only after changes inside that client, which are gone. A click there copies, and Side chat does not find the session in front by itself. Opening a session's terminal may show its workspace only. Not tried on Windows.
- A click into a terminal starts one `orca` command before the keys, 35 to 37 ms (4 reads, Orca 1.4.323, macOS, 2026-12-28), where ADR-0139 started none.
- An Orca that changes `session.tabs.list` turns typing into copying.

## Consequences

- The plugin asks for more access than before, so Orca asks the user to approve it once more. It does less than before.
- An unread reply counts as read only when its own tab was shown, not when only the workspace was.
