# 0034. Show Quota in the macOS menu bar with JXA

Date: 2026-10-19 · Status: accepted

## Context

Users want to see, without opening the Panel, whether they can keep working. Apps that do this for one AI tool (CodexBar, Headroom, claude-meter, Claude Usage Tracker; surveyed 2026-10-19) agree on one menu bar item with one percentage, a menu with a row per window or account and its reset time, no Dock icon, and start at login.

A menu bar item needs AppKit's `NSStatusItem`, which Node cannot reach. Options considered:

- A SwiftBar or xbar plugin. Rejected: the user must install another app first.
- A Swift helper, compiled at install or shipped prebuilt. Rejected: not every Mac has `swiftc` (Xcode Command Line Tools), and a prebuilt binary must be built, signed and shipped per release.
- Tauri or Electron. Rejected: a large dependency for one menu.
- JXA (`osascript -l JavaScript` with the Objective-C bridge), which ships with macOS. Chosen: no compiler, no dependency, about 63 MB and under 1% CPU when idle (measured on macOS 27, 2026-10-19).

## Decision

- `sideby menubar on|off` writes or removes the LaunchAgent `dev.sideby.menubar`, under the rules of ADR-0029 (marker, preview and `--yes`, refusals, rewrite after `update` and `pnpm local`). The agent runs `/usr/bin/osascript -l JavaScript -e <script> <node> <entry>`, with the whole script inside the plist, so there is no other file to keep in step.
- The script only draws. Every few seconds it checks a background `sideby menubar snapshot --json` it started, and starts one every 2 minutes; what to show, its words and its language come from Node, where they are tested. The script reads no file and no credential.
- What it shows: for each Family the account `sideby next` would pick, and as the title the highest of those Quota Pressures. Clicking an account opens it in the Preferred Terminal through the AI Task launcher.
- Off by default; the Panel offers it once on macOS.

## Consequences

- JXA has had no new features since 2016. If a macOS release breaks the bridge, the item stops drawing and nothing else depends on it; a compiled helper is the fallback.
- Activity Monitor and Login Items show the process as `osascript`.
- A second LaunchAgent sits next to the Panel's; each is turned on and off on its own.

## Amendment (2026-10-19): a global shortcut

The menu opens from anywhere with a shortcut (⌥⌘S by default at first, ⌥X since the last amendment; config `menubar.hotkey`, `off` to turn it off). The script registers it with Carbon's `RegisterEventHotKey` through the JXA bridge, which needs no macOS permission. A global key monitor (`NSEvent.addGlobalMonitorForEvents`) was rejected: it needs Accessibility access for `osascript`, which would give that access to every AppleScript on the machine. While the menu is open the key is unregistered, so a second press reaches the menu and closes it through a hidden item with the same key; the key is registered again when the menu closes.

## Amendment (2026-10-20): running, not only on; a shortcut users choose; asking before hiding

- The state read only the file, so an item launchd had let go (a bootstrap that failed right after a bootout, when `pnpm local --off` rewrote the plist after a release) showed "on" with no icon and no way to fix it from the Panel. The status now carries `loaded` for this agent (`launchctl print`), the Panel offers "Start it again", and a rewrite waits until `launchctl print` no longer finds the old job before `bootstrap`, retrying error 5 up to three times. Homebrew and home-manager wait the same way; `bootout --wait` was rejected because it may never return.
- `sideby menubar hotkey` and a recorder in the Panel change the shortcut, as KeyboardShortcuts, MASShortcut and VS Code do: a new choice needs cmd or ctrl and may not be one macOS and most apps already use. The refused combinations are a fixed list because macOS tells no one: on macOS 27 (2026-10-20) a second process registering ⌥⌘S, ⇧⌘3 or ⌘Space got 0, and macOS's own shortcuts sit in `com.apple.symbolichotkeys` only once changed; so the Panel says "if nothing happens, pick another". The script reports whether `RegisterEventHotKey` succeeded through `menubar snapshot --hotkey ok|taken --hotkey-label <label>`, so it still reads and writes no file of its own; Node keeps the answer in `<state>/menubar.json`. A change reaches a running item as a macOS distributed notification (`dev.sideby.menubar.reload`, posted with the system's `osascript`), which makes it read its snapshot again within a second or two; the first version restarted it with `launchctl kickstart -k` on every change.
- "Hide from Menu Bar…" asks first and says how to bring it back. Rectangle and Maccy keep the app running when the icon is hidden and bring it back when the app is opened again; sideby's menu bar item is a LaunchAgent, not an app the user opens, so hiding stays `menubar off` (it also stops starting at login, which the question says), and the way back is the Panel switch, whose hint says so, or `sideby menubar on --yes`.

## Amendment (2026-10-20): choosing a shortcut, and saying where the icon went

- Recording a shortcut in the browser proved hard to use: macOS hands keys another app (or sideby's own current shortcut) registered to that app first, so the page saw only the modifiers and seemed stuck. The Panel now offers a list of checked combinations, Off and Custom…; only Custom… records. Native apps record in the process that registers the key; sideby's settings live in Node and its icon in osascript, so a choice is the dependable default and the distributed notification above carries it across.
- On macOS 26 and later a full menu bar puts icons behind «, which is where an "on" icon most often is. The script already knew (it drops its menu below the right end of the menu bar when its window is not visible), so it reports `--icon visible|hidden` with its snapshot, and the Panel and `sideby menubar` say where the icon went instead of listing every possible cause. The script still reads and writes no file of its own.

## Amendment (2026-10-20): a default one hand presses

The default becomes ⌥X (config `opt+x`). Three-key combinations such as ⌥⌘S are awkward for the left hand alone; two keys are not. Launchers agree on ⌥Space (Raycast, ChatGPT), but Alfred takes it by default, and macOS keeps ⌘Space, ⌃Space, ⌃⌥Space and ⌥⌘Space. ⌥X is the thumb on ⌥ and the index finger on X, and no common app uses it; it costs typing ≈ with ⌥X. So a shortcut now needs opt, cmd or ctrl (shift alone is still refused, `hotkey.needs-modifier`), and the Panel's list is ⌥X, ⌥Z, ⌥⌘S, ⌃⌥S. A user who set ⌥⌘S keeps it; one who never set a shortcut gets ⌥X.

## Amendment (2026-10-30): a shortcut that answers at once

- A press within 0.5 s of the menu closing was dropped, so pressing ⌥X again quickly did nothing. The script now compares the event's own time (`NSEvent.timestamp`) with when the menu closed: only a press made before the close is ignored.
- On macOS 27 (2026-10-30) an item that had run for 18 hours took 1.6 to 2 s to open its menu and 0.5 to 0.7 s to close it, against about 0.1 s for a fresh process with the same snapshot; sampling showed the time in AppKit's menu row layout, and speeding up refreshes, title updates and opens did not reproduce it. Until the cause is found, the item starts itself again after 6 hours (`RESTART_HOURS`), only while its menu is closed, no command it started runs and it was not used in the last minute: it exits with a failure code, which launchd answers by starting it again (`SuccessfulExit` false). The icon is gone for about a second.
- Quota bars are drawn once per fill and colour and reused until the appearance changes.

## Amendment (2026-12-31): the menu opens at once on a busy Mac

- The LaunchAgent now sets `ProcessType` to `Interactive`. Without it launchd starts the item as a `daemon` job at CPU priority 20 instead of 37, so on a busy Mac every step of opening the menu waits for a processor. On macOS 27 with 16 cores and a load average of 70 to 95 (2026-12-31), with the same script and the same snapshot, the median time from the key press to the menu on screen was 1605 ms without it and 181 ms with it; at a load of 40 to 50 it was 167 and 145 ms. A copy started from a terminal has the higher priority, so a comparison with one hides this.
- The menu is built when a snapshot or a change of appearance arrives, also while it is closed. Since 2026-12-08 that was left for the next open, which put 90 to 590 ms of building after the key press. 300 builds in a row neither slowed down nor kept growing in memory. An unchanged snapshot still builds nothing, so the cost is about one build of 50 to 90 ms per snapshot that changed something. Each row carries its own account, so a build that lands between a click and its action cannot start another one.
- The restart after 6 hours stays: whether the low priority also explains the slow 18-hour item was not tested.
- About 0.1 s remains, spent in AppKit laying out the rows and in the window server.

## Amendment (2026-12-31): shown at every start

- macOS keeps whether a status item is hidden in the defaults of the process that owns it, here `com.apple.osascript`, which every script run by `osascript` shares. On macOS 27 (2026-12-31), after another script set `visible = false` on its own unnamed item, `NSStatusItem VisibleCC Item-0` was 0 and every new item of any script started hidden, even with its own `autosaveName`: sideby's process ran, the state said "on" and no icon was drawn. The script now sets `visible = true` when it starts.
- No choice of the user is lost: the item does not allow being dragged out of the menu bar, and turning it off stays `sideby menubar off`.

## Amendment (2027-01-01): finding a shortcut another app holds exclusively

- The script took a failed `RegisterEventHotKey` as "taken", but an ordinary registration does not fail: on macOS 27.2.1 (2027-01-01), while a second process held the key with `kEventHotKeyExclusive`, it returned 0 and never got a press. An exclusive registration of the same key returned -9878 (`eventHotKeyExistsErr`). So before each ordinary registration the script tries an exclusive one and lets it go at once; -9878 means `taken`. If macOS does not confirm the release, the script keeps the reference, tries again on the next pass and registers nothing until then.
- Holding the key exclusively was rejected: it would silence other apps that use the same key.
- A key another app holds without exclusivity, or reads with an event tap, still cannot be found, and macOS's own shortcuts are not covered by this, so the fixed list and "if nothing happens, pick another" stay.
- There is no new timer. The script registers again when the menu closes and, while the key is taken, after each snapshot, so a key that was let go works again within one snapshot interval.
