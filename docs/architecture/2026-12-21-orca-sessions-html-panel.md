# Orca `sideby-sessions` unified HTML panel and warm bridge (target design)

Target design snapshot, written 2026-12-21, not updated with the code; where it conflicts with the code, the code wins and the mismatch should be reported.

Context: ADR-0088 and ADR-0116 added an Orca sidebar plugin (`mods/orca`, `local.sideby-sessions`) using Orca's declarative `ui: "components"` panel and per-request `sideby` CLI subprocesses. That kept past sessions behind typing, lacked filters, project/category grouping and a read-only conversation reader, and paid ~700 ms cold-start latency per query. The target design upgrades the same single plugin to an Orca `ui: "html"` isolated frame (`whenHidden: "keep"`), reuses `sideby`'s pure history/Markdown helpers and Family SVG marks, and replaces per-query CLI spawns with one warm stdio bridge (`sideby orca-bridge`).

## Components

| Name | Type | Responsibility | Code path |
|---|---|---|---|
| Orca HTML panel | Orca `ui: "html"` isolated frame | Renders unified History/Running view, compact Antigravity Chat picker popover, filters, collapsible project/category groups, in-place read-only Markdown reader, and responsive 1/2/3-column layout using `--orca-*` theme tokens | `mods/orca/panel/index.html`, `mods/orca/panel/style.css`, `mods/orca/panel/src/*` |
| Shared panel logic bundle | Build artifact (pure ES module) | Reuses highlight, Markdown block/inline parser, tool-call folding, relative time formatting, filter normalization, and built-in Family SVG marks without external dependencies | `src/panel/page-logic.ts`, `src/families/logos.ts` -> `mods/orca/panel/shared.js` |
| Orca plugin worker | Orca `trusted-worker` (Node.js) | Manages status bar items (`current-session`, `chat-target`), Orca workspace/agent subscriptions, terminal/worktree/tab focus actions, clipboard writes, display-only privacy allowlist, and the warm bridge lifecycle (with CLI fallback) | `mods/orca/src/worker.mjs` |
| Warm stdio bridge | Internal `sideby` CLI entry (`INTERNAL`) | Keeps one warm `Runtime` and SQLite History Index open over NDJSON stdin/stdout; serves history search (with `collapsed` groups), projects/categories, read-only show, cancellable tool-output scan, session open/resume/restart/send, and local Panel URL discovery | `src/core/orca-bridge.ts`, `src/cli/main.ts` (`orca-bridge`) |
| History & session core | `sideby` core modules | SQLite History Index search, project grouping, `project-groups` plugin categories, read-only transcript reader, live session discovery, and background Panel launcher | `src/core/history.ts`, `src/core/session-*.ts`, `src/core/orca-*.ts`, `src/panel/background.ts` |
| Orca host runtime | External desktop/browser host | Enforces isolated-frame CSP (no network/loopback), injects `--orca-*` theme variables, routes `plugin.request`/`panels.post`, resizes right sidebar (220 px to window − 320 px), and executes tab/worktree/browser-tab switches | Orca `>=1.4.291` |

## Relationships

| From | To | Action | Protocol or data |
|---|---|---|---|
| Orca HTML panel | Orca plugin worker | Sends typed UI requests (`bootstrap`, `history.list`, `history.show`, `history.resume`, `panel.openFull`, ...) and receives incremental tool-scan / live-session updates | `window.orca.plugin.request` (≤ 64 KiB in / ≤ 1 MiB out) & `panels.post` (≤ 256 KiB); display fields only |
| Orca host runtime | Orca HTML panel | Injects `--orca-*` theme tokens, `light`/`dark` class, locale, and keeps DOM alive across sidebar switches | Frame shell (`whenHidden: "keep"`) |
| Orca plugin worker | Warm stdio bridge | Lazily spawns one `sideby orca-bridge` process and multiplexes requests/cancellations; falls back to one-shot `sideby --json` CLI if older binary lacks it | NDJSON over stdio; clean shutdown on stdin EOF |
| Warm stdio bridge | History & session core | Calls `searchHistory`, `historyProjects`, `historyShow`, `searchToolOutput`, `openHistorySession`, `liveSessions`, `startBackgroundPanel` on one warm `Runtime` | In-process; SQLite index + cached plugin categories |
| Orca plugin worker | Orca host runtime | Reads focused workspace/agents (`workspace:read`, `agent:read`), updates status bar, switches terminals/worktrees, or opens full Panel in an Orca browser tab | `orca.host.call` + `orca` CLI (`terminal switch`, `worktree activate`, `tab create`) |
| Build pipeline | Shared panel logic bundle | Compiles panel TS and shared pure helpers into self-contained `mods/orca/panel/` shipped in npm `files` | `pnpm build` (`tsconfig.orca-panel.json`) |
