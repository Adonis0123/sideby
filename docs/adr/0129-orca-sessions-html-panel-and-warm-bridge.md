# ADR-0129: Unified HTML panel and warm stdio bridge for the Orca `sideby-sessions` plugin

Date: 2026-12-21 · Status: accepted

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
