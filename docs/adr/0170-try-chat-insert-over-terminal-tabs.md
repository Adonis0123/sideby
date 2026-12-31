# ADR-0170: Try `chat.insertInput` even when the workspace's active tab is a terminal

Date: 2026-12-31. Status: accepted. Amends ADR-0169 decision 2 and ADR-0168 decision 1.

## Context

ADR-0169 decision 2 skipped `orca.host.call('chat.insertInput', { skill })` whenever the panel's last 2-second look at the workspace showed a terminal tab in front (`front.terminal === true`). Verified in Electron with Orca 1.4.328 (`chat:input` dev build) on macOS on 2026-12-31, two user paths broke whenever a workspace's active tab was a terminal:

1. **Opening StartPage ("What should we work on?") or a `+` launch card (`AgentLaunchCard`) over a terminal tab.** Neither surface is a workspace tab, so `workspace.readContext` and `session.tabs.list` continue to report the terminal tab underneath as active (`front.terminal === true`) for as long as the launch surface stays open. Skipping `chat.insertInput` prevented one-click pill insertion on both launch surfaces and instead routed the click to `skills.use`, which either copied to the clipboard or typed the skill into a running AI terminal hidden behind StartPage or the launch card.
2. **Switching from a terminal tab to a Chat tab within the 2-second poll window.** Clicking a skill before the next poll still saw `front.terminal === true` and skipped `chat.insertInput`.

When no Chat, StartPage or launch card owns the front (for example, a foreground terminal tab or a focused terminal split beside an unfocused Chat split), Orca rejects `chat.insertInput` immediately (`< 5 ms` over local IPC) with `unavailable` (`no_chat_input`). When a Chat, StartPage or launch card owns the front while its input is still loading, disabled, or lacks the skill, Orca rejects with `action_failed` (or after waiting up to 2 s for cold skill discovery).

## Decision

1. **Where `orca.host.has('chat.insertInput')` is true and insertion has not been refused for the load, every skill click calls `orca.host.call('chat.insertInput', { skill })` inside the user gesture first, regardless of `front.terminal`.**
   - When `chat.insertInput` succeeds (`skill` or `text`), the skill goes into the foreground Chat, StartPage or launch card without touching any terminal underneath, and the worker mirrors the single call to the clipboard (`inserted: true`).
   - When `chat.insertInput` fails within `200 ms` (`RETRY_QUIET_MS`) with `unavailable` or a host-refusal code (`not_permitted`, `capability_denied`, `unknown_method`) **and** `front.terminal` was already `true` before the click, no Chat surface owned the front: the panel forwards the click to `skills.use` without `copyOnly` (carrying `again: true` within the 500 ms double-click window) so the worker types the call into the foreground terminal as before.
   - On every other failure (`!front.terminal`, `action_failed`, `timeout`, or any response taking `200 ms` or longer), a Chat surface owned the click or time passed during which focus could have moved: the panel forwards `skills.use` with `copyOnly: true`, so the click copies and never types into a terminal.

## Limits

- Each click into a foreground terminal on an Orca build that grants `chat.insertInput` adds one local `chat.insertInput` check (`~1–3 ms`) before `skills.use` types into the terminal.
- On Orca builds where `orca.host.has('chat.insertInput')` is false (including catalog installs before `chat:input` is promoted and declared in `orca-plugin.json`), `canInsert` starts `false` and terminal clicks take zero extra IPC hops.
