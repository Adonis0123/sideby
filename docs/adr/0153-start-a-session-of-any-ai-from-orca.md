# ADR-0153: Start a session of any AI from Orca, in the account you see

Date: 2026-12-28 · Status: accepted

Amends ADR-0096 (the Antigravity account picker in the Orca plugin) and ADR-0111 (`sideby orca open`).

## Context

The Orca plugin's header had an account picker for one AI, Antigravity. For every other AI a user with several Accounts could not see, inside Orca, which Account the next session would use, why, or how much room the others had, and could not choose another for one session without typing a command.

Facts checked before the design (2026-12-28, Orca 1.4.323, macOS):

- Accounts are chosen by more than room: an Account whose weekly room resets within 24 hours goes first (ADR-0083). The picker said "Highest quota" for every pick, which is wrong for those, and a user who sees many sessions on a nearly used-up Account reads it as a fault.
- A new session of Claude Code, Codex or Grok Build that a person starts usually runs in an Orca terminal. A terminal's command can name the Account, so no other session starting at that moment can take it. An Antigravity Chat cannot be started that way and keeps its one-shot intent (ADR-0098).
- A session resumed by id already starts in the Account that holds it (spec §3.13), so nothing new has to be remembered for it.
- Ranking with fresh Quota asks each Host and can take over ten seconds with six Accounts of one Family; ranking from the kept answers takes well under one second.

## Decision

1. **One menu, "New AI session", for every Family sideby can rank.** Its marks at the top switch the AI; the menu opens on the AI last used there. Each AI shows an Auto row (the Account a start would pick now, and the reason in words), one row per login with what is left of its fullest window and its running sessions, and API Accounts folded under one line. The button in the header shows the same Account as the Auto row.
2. **One shape for all of them** (`core/orca-start.ts`, `StartFamily`), folded from the Handoff plan. Accounts of one Same Login are one row, because they share one Quota; the row is the Account Auto would start.
3. **Opening reads kept Quota answers only.** The refresh button asks the Hosts of the AI shown, at most every 30 seconds. An Auto start ranks from the same kept answers, so it starts what the row said unless something changed in between; the message after it names the Account that really started.
4. **A start fixes the Account first, then opens a terminal in the workspace in front** running `sideby run` for that Account, with everything `run` does (Auto Handoff included). A start that opened nothing takes its Pick Record back. It opens only in the workspace asked for: when Orca has none for that folder it fails and says so, instead of using the workspace used last. The plugin asks Orca which workspace is in front at the click. A request the plugin gave up on opens nothing once it is cancelled. Only one start runs at a time across the AIs of the menu. Antigravity CLI opens as a Chat, unless the user chose terminals; it keeps the limit of ADR-0098: another new Chat started in the same folder within the same moment can take the account meant for this one. The answer names the account the Chat is bound to.
5. **Antigravity keeps its default account.** Orca's own New Chat button follows it, so there a click on a row still sets the default and + opens one Chat. The other AIs have no such default, so there a click on the row starts the session too.
6. **`sideby orca open <account|family> --here`** is the same start from the command line, and `--here --dry-run` the same list. It creates no worktree, so `orca.openLimit` does not apply.
7. A signed-out Account offers **Sign in**, which opens its sign-in in a terminal.

## Considered

- **A copy of the Antigravity picker per AI**: rejected; four pickers in a narrow header, each with its own shape.
- **Starting Claude Code as an Orca Chat**: `orca agent launch --surface chat` runs whatever command the user set for Claude Code in Orca, so the Account could only be handed over through a short-lived intent another new Chat could take. Left until Orca lets a launch name its command.
- **A default account for every AI**: a Pick Command already is the default for a terminal. Left out.
- **Asking for fresh Quota as the menu opens**: rejected; the menu would open empty and change under the pointer.

## Consequences

- The button names the next Account, so the plugin reads the kept answers again on a session update once they are five minutes old (no Host is asked, well under a second of work), and never while the sidebar is hidden.
- The status bar item keeps the ranking of ADR-0096, which does not count running sessions, so with several busy Antigravity Accounts it can name another one than the menu.
- An older sideby answers none of the new bridge methods; the plugin then shows the Antigravity picker alone, as before.
- The web Panel already starts an Account's session ("Best to use now" and each Account's start), in the HOME folder; the workspace is something only Orca knows, so the menu lives in the plugin.
