# ADR-0176: Clicking sideby's notification opens the Panel

Date: 2027-01-02. Status: accepted. Amends ADR-0158 (the sign-in reminder, "Considered" and "Consequences").

## Context

On macOS the sign-in reminder came from `osascript`. macOS counts such a notification as Script Editor's: it shows that app's icon, and a click opens Script Editor with an empty file dialog. On macOS 27.3.1 (2027-01-02) the system log says `Launching com.apple.ScriptEditor2 … for legacy response`. ADR-0158 knew that a click does not open sideby, not that it opens something else. The user who clicks wants to sign in.

Tried the same day with a small app made by `osacompile`, signed ad hoc, with its own bundle id:

- Its notification carries its own name. A click starts the app again, without the arguments it was first started with.
- macOS asks once whether the app may send notifications. Until the user answers, the notification is held back; after Allow it is in Notification Center.
- The app built again from another script, in another folder, was not asked about again.
- From `/private/tmp` the system refuses its notifications; from a hidden folder in the home directory it takes them.
- Whether the user allowed it cannot be read: `com.apple.ncprefs` no longer has it, and a script that asked the `UserNotifications` API crashed before its callback ran.

## Decision

1. **On macOS sideby sends its notification from an app of its own**, `<state>/notifier/sideby.app`, with sideby's name and icon. It is built on this computer when the first reminder is due, with `osacompile`, `plutil` and `codesign`, which ship with macOS. Nothing to install and no new dependency.
2. **A click opens the Panel**, where the banner at the top has **Sign in again**. It does what Open Panel in the Menu Bar Item does, through a script beside the app that is written anew with each reminder, so the app itself stays the same when Node or sideby moves.
3. **The app does not sign in by itself on a click.** A click on a notification is easily made by accident, and a sign-in opens a terminal and a browser.
4. **`osascript` stays as the fallback** when the app cannot be built or started, and where HOME is not the user's own (a demo HOME): two copies with one bundle id would take each other's clicks.

## Considered

- **`terminal-notifier`, when installed.** A user without it would still get Script Editor.
- **Sending from `~/Applications/sideby.app`** (ADR-0004). It is optional, and a shell script: a notification from what it starts is not counted as that app's.
- **Keeping `osascript` until the user allows the app.** That cannot be read, and sending both would show two.

## Consequences

- Each macOS user sees one system question, whether sideby may send notifications, at their first reminder. Who says no gets no reminder; the Panel's banner and the Menu Bar Item's mark still say it.
- Linux is unchanged: sideby gives a `notify-send` notification no action for a click.
