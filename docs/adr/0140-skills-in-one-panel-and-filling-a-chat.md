# ADR-0140: Skills move back into the sessions panel, and a click can fill an Orca Chat

Date: 2026-12-26. Status: accepted. Replaces ADR-0139 §4 and its row for an Orca Chat; the rest of ADR-0139 stands. §2 to §5 (filling a Chat) are replaced by ADR-0160: a click in a Chat copies.

Architecture snapshot: [docs/architecture/2026-12-26-orca-one-panel.md](../architecture/2026-12-26-orca-one-panel.md)

## Context

ADR-0139 gave Skills a panel of its own, so one plugin put two icons into Orca's sidebar. Users read them as two products and asked for one. It also left Orca Chats out: "Orca has no way to fill its input". In workspaces where agents are used as Chats, that is the tab in front most of the time, and a click there only copied.

Two things ADR-0139 did not have on the table:

- Orca ships a helper, Orca Computer Use, that its own agents use to read a window and to click and type in it. A plugin's worker reaches it through the client ADR-0139 already uses (`computer.*`). It acts on Orca in the background, needs no clipboard and no permission for sideby; the user allows the helper itself once in macOS.
- The switch of a Chat's model (`agentSession.setOption`) goes past the input, so it is no way in.

Tried with Orca 1.4.323 on macOS on 2026-12-26, in an Orca with its own profile and a Codex Chat, through the real panel:

| Question | Result |
|---|---|
| One click with text in the input | 20 of 20 at the cursor, one space between, keyboard in the Chat after it. Text seen after 373 ms (median), 716 ms (worst) |
| Two rows clicked 100 to 520 ms apart | 24 of 24 there, in the order of the clicks |
| Which call gives the keyboard from an HTML panel to a Chat without the helper? | None: `session.tabs.activate`, `agentSession.reveal` and blurring the frame leave it in the panel |
| And to a terminal? | `terminal.focus` does |
| `computer.setValue` or typing with an element index | Refused for a web page's input |
| How long does the helper wait after a click? | About 125 ms when text it can see changes, about 1.3 s when nothing does. Text inside a button does not count |

## Decision

1. **One panel, three tabs**: History, Running and Skills. `Mod+Alt+K` opens the Skills tab (no default shortcut since ADR-0160). The components panel is gone; everything it did stays, and an HTML search box adds the arrow keys.
2. **Filling a Chat is a switch, off by default** (config `orca.fillChat`): at the bottom of the Skills tab, on the Panel's Orca card, and `sideby orca fill-chat on`. It exists on macOS and Windows (including WSL workspaces opened from Windows Orca), where it was tried. With it off, nothing of the helper is called. On Windows, UIA needs no OS permission prompt (`computer.permissionsStatus` reports `unsupported` when ready). To avoid multi-second full-tree PowerShell walks, the worker keeps one warm compiled .NET UIA helper (`mods/orca/src/win-fill.mjs`, torn down on `deactivate()`) that verifies Orca has one visible top-level window and holds foreground focus, locates the single enabled non-plugin `ControlType.Edit` composer via a targeted `FindAll(Edit)` + `CacheRequest` (~20 ms), focuses via `SetFocus()` without moving the pointer, sends the call without a trailing space via `SendInput(KEYEVENTF_UNICODE)` (using `TextPattern` / trailing-space inspection for exact spacing), matches the exact skill token in Orca's `native-chat-picker-*` listbox and confirms it with `Tab` (never `Enter`) so Orca renders its native skill pill, falling back cleanly to `Escape` + space when the skill is absent from Orca's picker.
3. **The steps** (`fillChat` in `mods/orca/src/front.mjs`), any failure of which means copying:
   1. The switch is on, read from the config at the click and again before each step. The tab in front is an Orca Chat that names its session, and the helper is already allowed. A click never asks for the permission; the tab offers a button for it. No answer about the permission is not a missing permission: the button shows only when Orca says it is not given.
   2. Orca has one window, and it shows exactly one text input. A dialog hides the input, a split shows two.
   3. The helper clicks the input, which keeps the cursor, and the same Chat must still be in front.
   4. The helper types the call and one space, with a space before it where a draft stands. Never Enter, never through the clipboard.
   5. The window is read again. The row says nothing only when the call is there once more than before; otherwise "Might be in the input. Check it first."
4. **Typed again in one case only**: a click in the panel took the keyboard during the keys, the draft is unchanged and the call is nowhere in it, so the keys are known to be lost. Once.
5. **The row says "Filling in"** at the moment the panel loses the keyboard, in a status region outside the buttons. A screen reader hears it, and the helper sees that its click did something and does not wait.
6. **With the switch off, a copy in a Chat no longer gives the keyboard back**, as no call can from an HTML panel. The row says to paste it in the Chat.

## Considered

- **Two panels, better named.** Keeps the hand back of the keyboard with the switch off, and keeps the two icons users asked to lose.
- **Sessions as a components panel.** Orca's components cannot draw the conversation reader and the panes of ADR-0129.
- **On by default.** The helper reads Orca's window and its permission is wide. A user should choose that, and it is off on a new Mac anyway.
- **Pasting instead of typing.** Takes the clipboard and can bring its format with it.
- **A terminal drawn as a Chat.** Not tried, so it is still only copied.

## Limits

- Going to another Chat between about 100 and 320 ms after the click can put the call into that Chat. It is never sent, and the row says to check.
- Selected text in the draft is replaced, as with a paste.
- These calls are not a public contract. An Orca that changes them turns filling into copying.
- Not tried: a Chinese or Japanese input method in the middle of a word, attachments, Windows and Linux.

## Consequences

- The worker reads the text of Orca's window while it fills, to find the input. It stays in memory: not logged, stored or shown.
- The plugin asks for no new Orca capability.
