# ADR-0121: Carry the task title across Auto Handoff and unify session titles

Date: 2026-12-09 · Status: accepted

Amends ADR-0010 (Auto Handoff), ADR-0039 (Live Sessions), ADR-0057 (Handoff Chains) and ADR-0105 (Orca task worktree tab title). Architecture snapshot: [2026-12-09-handoff-title-management.md](../architecture/2026-12-09-handoff-title-management.md).

## Context

Auto Handoff (ADR-0010) starts the next Account in a new session whose first prompt only names the previous Account and the Brief's path (`This task was handed over from … Read <brief> first…`), and Claude Code's `continueArgs` drops `-n` / `--name`. Every Host that generates an automatic session title from the first turn (Claude Code `ai-title`, Codex `thread_name`, Grok Build `generated_title`) then titles the new session after the handoff boilerplate itself. Because terminals, Orca's agent tab bar, `/resume` pickers, `sideby sessions` and `sideby history` display the Host's title, users cannot tell what any handed-over tab or past session is working on.

In addition, Claude Code's live session reader inspected `ai-title` in the transcript tail without reading `custom-title`, and `toLiveSession` dropped title provenance (`user` vs `host` vs `fallback`) at the reader boundary.

## Decision

Keep one source of truth (`chain.json`'s `title`), decide once per handoff using structural rules (no natural-language stopword lists), inject the title at launch, and share one display-title rule across every surface.

### 1. Persist `title` on each Handoff chain (`chain.json`)

- `ChainFile` gains one optional field, `title`, stored at mode 600 inside `<state>/handoffs/<chain>/chain.json`.
- After the outgoing Host exits and the Brief finishes, `runWithHandoff` reads the outgoing session's persistent title (`claudeTranscriptTitle`, `codexSessionTitle`, `grokSessionTitle`, or `-n`/`--name` from that hop's launch arguments) and resolves the chain's title once in strict structural priority (sideby never invents a title):
  1. A user-given name on the outgoing hop (`custom-title`, `title_is_manual`, or `-n`/`--name`).
  2. An Orca CLI-created task worktree's `displayName` (ADR-0105).
  3. The existing `chain.title` from an earlier hop.
  4. The outgoing hop's Host auto-title — **only on the chain's opening hop (`hop 1`)**, because later hops started with sideby's boilerplate handoff prompt and their auto-titles must never overwrite or invent a chain title.
  5. The first column-0 `# ` H1 heading within the opening 3 non-comment, non-blockquote blocks (skipping blank lines, HTML comments, `>` notes, fenced code blocks and indented lines) of an agent- or user-written Brief verified to live inside the chain directory (never a sideby-assembled fallback Brief).
- The Brief template (`src/handoff/messages.ts`) asks the model to open the Brief with `# <short task title>`.

### 2. Pass a short sanitized task title into the next Host (amends ADR-0010)

- The Brief body text still never appears on the command line.
- `safeArgTitle` collapses the title to a single line, strips control characters, clips to 80 Unicode code points, and refuses only high-precision credential prefixes (`sk-`, `ghp_`/`gho_`/`ghu_`/`ghs_`/`ghr_`, `AKIA`, `AIza`, `xox[bpas]-`, JWT `eyJ…`, `-----BEGIN`). When a title is blocked, sideby prints a one-line notice to stderr instead of dropping it silently.
- Families with a native session-naming flag implement optional `FamilyHandoff.titleArgs(title)` (public contract, additive): Claude Code passes `--name <title>` (`--name=<title>` when `<title>` starts with `-`) and pi passes `['--name', title]` (pi 1.8 accepts `-`-prefixed values as the separate `--name` argument, and persists it in `session_info`). Passing `--name` to Claude Code writes `custom-title` directly into the transcript and suppresses `ai-title` (observed across 45 of 45 real transcripts with `custom-title`), so Orca's tab bar and `/resume` show the task name immediately.
- Families without `titleArgs` (Codex, Grok Build, plugin Families) receive `Task: <title>. ` at the start of `firstPrompt()`.
- `handoff-overview.ts` (`sideby handoff status` and Panel "Recent handoffs") keeps reading only hop refs, times, triggers and `briefSource` — it still exposes no Brief text or paths.

### 3. Preserve title provenance at the reader boundary and share one display rule

- Family live-session readers emit three-state `titleFrom?: 'user' | 'host' | 'fallback'` on `RawLiveSession`, carried through `toLiveSession` onto `LiveSession` (optional additive field in `schemas/sessions.json`, `schemaVersion: 1`).
- Claude Code's live session reader reads `custom-title` ahead of `ai-title` in the transcript tail (so `--name` and `/rename` are immediately visible), and `claudeTitleDirect` keeps stat-checking the transcript so later renames are picked up.
- One shared function `pickDisplayTitle` (`src/core/handoff-title.ts`) decides the title for both `watchSessionTitle` and `withHandoffs`:
  `user rename > Orca CLI worktree > Handoff chain title > current title`.
- `readHandoffChains` (ADR-0057) reads `chain.json`'s optional `title` alongside `run-*.json`'s `sessionId` (never reading any Brief). `withHandoffs` applies `pickDisplayTitle` and refreshes `label` and `reference` via the dependency-free `src/core/live-sessions-format.ts`.
- `spawnHost` / `watchSessionTitle` accept optional `handoffTitle` so the terminal tab shows `[<account> · <title>]` immediately on hop start and keeps it until the user renames the session.
- `mods/orca/src/worker.mjs` prefers sideby's resolved `title` over Orca's own tab title whenever `handedOverFrom` is present, without duplicating title heuristics.
- In Session History (`src/core/history.ts` & `src/core/history-index.ts`), `planHandoffTitles` computes once per sync which handed-over hops have a safe chain title (or hop 0's title for pre-ADR-0121 chains) so `setHostTitles` skips only those resolvable hops without Codex ping-pong, and `applyHandoffTitlePlan` applies them inside a CAS-guarded transaction to non-user hops and unchanged sideby-injected `--name` rows while preserving real user renames. Boilerplate handoff first prompts are omitted from `preview`. Receive-only targets without hooks (`pi`, read-only Grok) still receive `titleArgs` or `Task: <title>. ` at launch, but do not register `run-*.json` hops (pre-existing spec §3.17 receive-only boundary).

## Consequences

- Handed-over sessions keep one consistent task title across Orca's tab bar, terminal titles, `/resume` pickers, `sideby sessions`, `sideby history` and both panels, with zero natural-language stopword lists.
- A short sanitized task title (never the Brief body or credential-prefixed text) appears in `argv` (`ps`) for the launched Host process, the same class as manual `claude -n` or `sideby orca open --title`.
- `FamilyHandoff` gains optional additive `titleArgs?(title: string): string[]` and `LiveSession` gains optional additive `titleFrom?: 'user' | 'host' | 'fallback'`; all `--json` outputs keep `schemaVersion: 1`.

## Amendment (2026-12-10)

- Claude Code 2.1.341 writes `nameSource: "auto"` in `sessions/<pid>.json` for `ai-title` alongside `"user"` and `"derived"`. `claudeSessionTitle` treats only omitted `nameSource` (older Claude Code) and `"user"` as `titleFrom: 'user'`, and classifies `"auto"` as `'host'`, so Host auto-titles never override Orca task worktree titles or Handoff chain titles.
- For pre-ADR-0121 chains without `chain.json.title`, Live Sessions (`withResolvedHandoffs`, `src/core/handoff-title-lookup.ts`) falls back on demand for live handed-over sessions only to the earliest ancestor hop's persistent Host title (verified inside its Account root without following symlinks, passed through `safeArgTitle`, still never reading any Brief), matching Session History.
- Resuming a handed-over session (`--resume` / `resume` via `prepareLaunch` or `resumeLaunch`, or in-TUI `/resume` before re-handoff in `runWithHandoff`) inherits the prior chain title for `handoffTitle` tab watching and marks that outgoing hop as non-first-hop (`isFirstHop: false`, carrying prior `injectedTitle`) so re-handoff keeps the task title and never promotes boilerplate Host auto-titles into a new chain.
