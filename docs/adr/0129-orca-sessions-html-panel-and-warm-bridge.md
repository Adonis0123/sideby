# ADR-0129: Unified HTML panel and warm stdio bridge for the Orca `sideby-sessions` plugin

Date: 2026-12-21 · Status: accepted · Amended 2026-12-31 (the page is built into two files, and the last side chat is read before Orca answers; both at the end)

Architecture snapshot: [docs/architecture/2026-12-21-orca-sessions-html-panel.md](../architecture/2026-12-21-orca-sessions-html-panel.md)

Amends ADR-0088 (Orca plugin packaging) and ADR-0116 (Past-session search in the Orca plugin).

## Context

The sideby web Panel's `#sessions` page provides instant browsing of past sessions across every Account and Host, project and plugin-category grouping, multi-dimensional filters, async tool-output scanning, and a read-only Markdown conversation reader. By contrast, `mods/orca` (`local.sideby-sessions`) used Orca's declarative `ui: "components"` panel (`mods/orca/src/panel.tsx`) and spawned a fresh `sideby` CLI subprocess for every query:

1. Declarative `ui: "components"` forbids custom CSS, hover-reveal actions, search-term `<mark>` highlights, collapsible group headers, responsive multi-column panes, and an in-place Markdown conversation reader; the Antigravity Chat picker card occupied roughly a third of the narrow sidebar.
2. Past sessions appeared only after typing into the search box, capped at 20 rows with no paging, no filters, no project/category grouping, and no conversation preview.
3. Measured with sideby 0.69.5 and Orca 1.4.305 on macOS on 2026-12-21: each cold CLI call took ~680–755 ms (`history --limit 30 --json`: 755 ms, `history projects --json`: 678 ms, `sessions --json`: 744 ms), and CLI `history` lacked the Panel's `collapsed` group skipping and cancellable async tool-output scans.

Checked against Orca's plugin validator (`orca plugin validate` and `orca plugin check`) on 2026-12-21:

- A `trusted-worker` plugin can serve an isolated `ui: "html"` panel (`entry: "panel/index.html"`) with `whenHidden: "keep"` (`engines.orca >= 1.4.291`), using Orca's injected `--orca-*` theme variables and relative local CSS/JS assets, on both the Orca desktop app and `orca serve` browser clients.
- Isolated frames block all network and loopback requests at the session layer, so the panel communicates exclusively through `window.orca.plugin.request` (64 KiB in / 1 MiB out, 120 requests per 10 s) and `panels.post` (256 KiB).
- Orca's right sidebar is user-resizable (`220 px` to window width minus `320 px`), allowing one unified panel to adapt from a narrow sidebar to a dual-pane or three-pane workspace.

## Decision

1. **Keep one unified Orca plugin (`local.sideby-sessions`)**: upgrade the existing `sessions` panel from `ui: "components"` (`src/panel.tsx`) to `ui: "html"` (`panel/index.html`) with `whenHidden: "keep"` and `engines.orca: ">=1.4.291"`, preserving both status bar items (`current-session`, `chat-target`), workspace/agent subscriptions, Orca tab/worktree jump, sleeping Chat discovery, Antigravity tagging, and ADR-0119 auto-sync. Capabilities stay minimal (`agent:read`, `workspace:read`).
2. **Add an internal warm stdio bridge (`sideby orca-bridge`)**:
   - Dispatched before the command switch in `src/cli/main.ts` (exempt from user-facing CLI/skill coverage like `statusline-tap`, `agy-statusline` and `agy-title`), implemented in `src/core/orca-bridge.ts`.
   - Lazily spawned once by `mods/orca/src/worker.mjs` and kept warm over line-delimited JSON (NDJSON) on stdin/stdout (logs to stderr only). Holds one warm `Runtime`, warm SQLite History Index connection, cached `project-groups` categories, short-TTL `liveIds` cache, and in-memory `showCache`.
   - Supports `ping`, `bootstrap` / `sessions.list`, `history.list` (with `collapsed` group skipping, paging, and full `HistoryQuery` filters), `history.projects`, `history.show` (bounded cleanly below Orca's 1 MiB frame payload limit by trimming older messages and adjusting `before`), `history.open`, `history.tools.start` / `history.tools.cancel` (cancellable streaming tool-output scan), `history.index.clear`, `orca.chats` / `orca.target` / `orca.autoTag` / `orca.tag`, `sessions.restart`, `sessions.send` (plain text), and `panel.ensureUrl` (reuses or starts the local background Panel via `startBackgroundPanel()`).
   - Closes SQLite cleanly (`closeHistory`) on stdin EOF, `SIGTERM`, or `SIGINT`. When an older `sideby` binary lacks `orca-bridge`, `worker.mjs` automatically falls back to one-shot `sideby ... --json` CLI calls.
3. **Share pure logic and Family SVG marks with the web Panel**:
   - `scripts/build-orca-panel.ts` (run as part of `pnpm build` and checked by `pnpm check`) builds the TypeScript panel sources under `mods/orca/panel/src/` together with pure helpers from `src/panel/page-logic.ts` (`highlightParts`, `mdBlocks`, `mdInline`, `foldToolCalls`, `historyWhen`, `historyWhenNext`, `historyEmpty`, `histFilters`, `categoryOrder`, `steadyOrder`) and `src/families/logos.ts` (`BUILTIN_LOGOS`) into self-contained ES modules under `mods/orca/panel/`.
   - `package.json` ships `mods/orca/panel/index.html`, `mods/orca/panel/style.css`, and the compiled `.js` modules (no `.ts` sources in npm pack).
4. **Adaptive, privacy-preserving panel UI**:
   - Header compresses the Antigravity Chat picker into a single-line pill + anchored popover (warning strip appears only when setup/conflict/sign-out needs attention), with `History` (default) / `Running` toggle, refresh, and full-panel button (opens local `sideby` `#sessions` in an Orca browser tab via `orca tab create --url`, falling back to `orca.shell.openExternal` on click).
   - High-density hairline rows with inline Family SVG marks, collapsible project/category/day/family groups, hover-reveal actions, unified live+history search with `<mark>` highlights, infinite scroll, keyboard navigation, and an in-place read-only Markdown conversation reader built strictly with DOM nodes (never `innerHTML`).
   - Adapts via CSS container queries: `< 560 px` single-column (hiding the search strip while reading), `560–839 px` dual-pane (list + side-by-side reader), `>= 840 px` three-pane (project/category sidebar + list + reader).
   - Privacy invariant preserved: credentials, `transcript` paths, PIDs, `orcaSessionId`, and Orca terminal handles never leave the worker; search snippets and conversation messages stay strictly in memory and are never persisted to storage.

## Considered

- **Embedding the local web Panel in an `<iframe>` or fetching localhost from the panel**: impossible; Orca's isolated frame blocks network and loopback at the session layer.
- **Adding a second Orca plugin for session history**: rejected; duplicates worker processes, polling, and sidebar icons and splits live/past search.
- **Occupying Orca's main pane via a fake `customEditors` file extension**: rejected; pollutes workspaces with sentinel files and exposes a `Source` tab beside the view.

## Consequences

- Warm bridge reduces steady-state history search, project listing, and conversation reads from ~700 ms to tens of milliseconds while preserving automatic fallback on older `sideby` installs.
- First upgrade to the new manifest (`engines.orca >= 1.4.291` and HTML panel entry) asks installed Orca users to run `orca plugin update local.sideby-sessions --approve <fingerprint>` once (surfaced automatically by ADR-0119).
- No new user-facing CLI command or plugin capability is added; every panel action already has a CLI and web Panel counterpart.

## Amendment (2026-12-31): the page is one script and one style sheet, built from its sources

The page's own code was loaded as it is, file by file. Since v0.95 the Side chat stands in about 90 small files, and Orca checks and reads each on its own, 32 at a time (`plugin-frame-admission.ts`, Orca 1.4.327). Measured in an isolated Orca with a finished side chat, a warm open asked for 99 files instead of 7 and took about 40 ms longer than v0.94.1.

1. `scripts/build-orca-bundle.ts` writes `mods/orca/panel/panel.js` from `app.js` and everything it imports, and `mods/orca/panel/panel.css` from the style sheets in the order the script names. `index.html` loads these two files and nothing else. The sources stay where they were, and the tests import them.
2. **Both files are committed.** Orca's catalog fetches `mods/orca` at a pinned commit and builds nothing, so what is not in the commit is not in a user's plugin. `pnpm check` builds them in memory and fails with the command to run when they differ; `pnpm build` and `pnpm local` write them.
3. **Not minified.** The files come from the disk, so a smaller one opens no faster (measured: no difference). Unminified, a change shows in the bundle as about the lines it changes in the sources, two changes in different files merge by themselves, and every part stands under a line with its file's name. After a conflict in a built file: build again, never resolve it by hand.
4. The highlighter stays outside, behind `vendor/highlights/load.js`, and is read only once there is code to colour. It finds its WebAssembly file beside itself, which it could not from inside the bundle.
5. `shared.js` stays a file of its own as well, because the worker imports it.
6. The npm package holds what a plugin runs from: the page, the two built files, `shared.js` and the libraries, without the sources.

Considered: `modulepreload` for every file (no gain: Orca reads them all through the same gate); splitting what is needed later into a second file (a few ms, within the noise, and a key pressed in the first moment would be lost); source maps (about 1 MB more, and the bundle can be read without them); building only in the release's pinned commit (a plugin loaded from a checkout would run an old bundle, and no check on `main` would see it).

## Amendment (2026-12-31): the last side chat is read before Orca says what is in front

To open the Side chat tab the page asked the worker which session is in front, waited, and only then read the lists and the side chat, one after the other. When the tab in front runs an AI that sideby does not list, the worker reads all sessions again first, about 110 ms more, although that AI is as unlisted as it was the last time.

1. **When a session was kept from last time, its lists and its side chat are read while the worker is asked.** Nothing of it is drawn, restored, saved or sent before the answer: each read only waits for the one who would have asked for it. When the answer names another session, what was read is dropped. A side chat read ahead that lacks a question its list counts, or the end of an answer its list knows, is dropped too, and read once more. Without a kept session nothing is asked for ahead.
2. **The page asks what is known now** (`sidechat.front` with `soon`), and only when a side chat of the last session is read ahead: with nothing to open meanwhile a quick "nobody" would only end the search, so the whole question is asked as before. For a tab whose AI was already looked for and not found, the worker answers so at once (`again`); it remembers 50 such tabs, each until a session stands for it. The last session's side chat then opens, where the tab is an AI's with a line that says so (ADR-0150, amended 2026-12-31), and the page does not ask a second time. Should that tab run a listed session by now, the next Refresh or the look made when the user comes to the panel finds it, as at any other time (ADR-0150). A tab that was never looked for is still waited for: a session that has just been started is what the user means.
3. **No second look follows the quick answer.** One was built, offering what it found in the line above the side chats, and taken out the same day: it made looks at the front overlap at every such open, and each rule for which answer then counts left orders of answers that ended worse than v0.97.2. Looks that overlap are handled as they were before this amendment.
4. The state of a session is not said until the running sessions were read: until then a session that runs is not called ended. The place of the word is kept.

Considered, and seen in frames: opening the last side chat at once and replacing it when the answer names another session. It is as fast, but a wrong side chat shows for up to 150 ms and is then exchanged under the user's eyes. Waiting for the answer every time shows nothing wrong, but keeps the 110 ms in exactly the case that repeats at every open. Showing the last side chat after a fixed time: a slow or just started Orca answers later than any such time, and then the wrong session would open.
