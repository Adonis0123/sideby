# ADR-0098: Orca Chat Mode for Antigravity AI Tasks and Session History Continuation

Date: 2026-11-30 · Status: accepted

Amends ADR-0031 (AI Task permissions), ADR-0042 (Session History), ADR-0091 (`agy` resume routing), and ADR-0096 (Orca Chat `agy` account routing).

## Context

When a user selects **Orca** as their preferred terminal (`config.terminal.preferred: 'orca'`) and works with Antigravity CLI (`agy`) accounts, two daily workflows still force a terminal TUI instead of Orca's native Antigravity Chat surface:

1. **"Let AI do it" (`sideby ask` and the Panel AI Task dialog)** runs `orca terminal create --command "<node> <main.js> ask --run <id> --state-dir <dir>"`, opening an Orca Terminal running `agy --prompt-interactive=...` rather than an Orca Chat tab.
2. **Session History (`sideby history` and the Panel History view)** only copies the terminal resume command (`cd <cwd> && sideby run agy:<name> -- --conversation <id>`) and offers no one-click open in Orca Chat.

Verified with Orca `1.4.282` and Antigravity CLI `1.5.19` on macOS on `2026-11-30`:

- `orca agent launch --agent antigravity --surface chat --worktree <selector> --prompt <text> --focus --json` opens a focused Antigravity Chat tab in an existing Orca worktree, records `<text>` as the first user entry before spawning `agy acp`, and returns `result.launch.outcome.kind === 'structured'`.
- `orca agent launch` without `--surface chat` can open a terminal tab running bare `agy` (without `ORCA_STRUCTURED_SESSION=1` or `acp`), which `agy-shim` passes straight through to `agy:main`. Chat launches therefore always pass `--surface chat` explicitly, while terminal launches stay on `orca terminal create` via `sideby ask --run` so account isolation and `ask.permissions` stay enforced in both modes.
- Neither `orca agent launch`, `orca chat`, Orca Plugin Host API, nor `agy acp` exposes a `--conversation` / `--resume` parameter to load an existing `agy` `conversation_id` in place into a new Orca Chat tab (`orca search --agent antigravity` itself emits the CLI command `agy --conversation '<id>'`). Each `agy` conversation writes its readable transcript to `<account.dir>/brain/<conversationId>/.system_generated/logs/transcript.jsonl` (and `transcript_full.jsonl`).

## Decision

1. **Orca surface preference (`config.orca.surface`)**:
   - Add optional `config.orca.surface: 'chat' | 'terminal'` (default `'chat'`, omitted when `'chat'`), aligning with Orca's own `Chat | CLI` surface concept for Antigravity.
   - Expose `sideby orca surface [chat|terminal] [--yes] [--json]` (exit 10 preview without `--yes`), `POST /api/orca/surface`, and a segmented toggle on the Panel's Orca Antigravity Chat card. Non-`agy` accounts and interactive `login` / `run` terminal actions continue to open an Orca terminal.

2. **One-shot prompt-bound launch intent (`<stateDir>/orca-chat/intents/`)**:
   - Before calling `orca agent launch --agent antigravity --surface chat` when the `sideby orca` PATH shim is active, write a short-lived (60 s TTL), mode-`0600` intent file under `<stateDir>/orca-chat/intents/` (`ownedFolder`, `0700`) keyed by the SHA-256 hash of the normalized prompt (plus a secondary prefix hash for the case where `orca agent read` returns `shortened: true`). Never store the prompt text itself in the intent file.
   - Inside `sideby agy-shim`, after confirming a brand-new unbound Chat via `orca agent read`, check for a matching unexpired intent and claim it atomically via `rename` + `O_NOFOLLOW` + owner/mode check + `unlink`. Because matching requires the exact prompt hash (not just workspace membership), a concurrent manual `+ New Chat` click in Orca cannot steal the intent or bind the wrong account.
   - When an intent carries `aiTask: true` and `config.ask.permissions !== 'account'`, `agy-shim` applies `agyFamily.aiTaskArgs` so `--dangerously-skip-permissions` stays stripped (preserving ADR-0031).
   - Fail closed before launching: refuse non-main `agy` Chat launches when the `sideby orca` shim is inactive (`reason: 'orca-shim-inactive'`), and refuse all `agy` Chat launches when Orca's native managed Antigravity switcher is active (`reason: 'orca-managed-conflict'`). Clean up the intent file immediately if `orca agent launch` fails or falls back to terminal.

3. **AI Tasks (`sideby ask`) in Orca Chat**:
   - Add optional `--surface chat|terminal` to `sideby ask` and `POST /api/ask`.
   - When the resolved terminal is `orca`, the chosen account belongs to `agy`, and the effective surface (`--surface` or `config.orca.surface ?? 'chat'`) is `'chat'`, open via `orca agent launch --agent antigravity --surface chat --focus` (matching `cwd` to an existing Orca worktree via `orca worktree list --json`, else `active`, and activating `Orca.app` on macOS). Keep the fallback `ask --run` command in the result so failure still gives a copyable command.
   - In the Panel "Let AI do it" dialog, show an "Open in" (`Orca Chat` / `Orca terminal`) selector when `agy` and `orca` are selected, remember changes when submitted, and update the primary button label to "Open in Orca Chat".

4. **Session History continuation (`sideby history open`)**:
   - Add `sideby history open <session-id> [--account <a>] [--terminal <id>] [--surface chat|terminal] [--json]` and `POST /api/history/open`.
   - For `agy` sessions when opening in Orca Chat (`surface === 'chat'`), start a new Orca Chat on the **owning `agy` account** (via one-shot prompt-bound intent) in the matching Orca worktree (falling back to `active` when the folder is not in Orca) with a localized continuation prompt carrying the original title, conversation ID, working directory, and transcript path (`transcript.jsonl` / `transcript_full.jsonl` when present).
   - For terminal opens (`--surface terminal`, non-Orca terminals, or non-`agy` families), write a `kind: 'resume'` task file so `sideby ask --run` runs `sideby run <account> -- <hostResumeArgs>` in the session's working directory (falling back to `HOME` when the folder is gone).
   - In the Panel History list and detail dialog, add a one-click **Orca Chat** open action for `agy` sessions while keeping the existing **Continue** (copy CLI in-place resume command) action and adding terminal resume to the row menu.

## Considered

- **Adding `orca-chat` as a separate `TerminalId`**: Rejected because `terminal.preferred` also drives `claude`/`codex` tasks and interactive `sideby login` (which always require a terminal). Keeping `terminal.preferred: 'orca'` and adding `config.orca.surface` matches Orca's own `Chat | CLI` mental model without breaking non-`agy` flows.
- **Intercepting ACP stdin/stdout JSON-RPC to rewrite `session/new` into `session/load`**: Rejected because ACP is Orca-owned, `session/load` has different reply semantics than `session/new`, and `sideby agy-shim` must never read `stdin` (ADR-0096).
- **Omitting `--surface` on `orca agent launch` to defer to Orca's setting**: Rejected because Orca's terminal fallback runs bare `agy` outside ACP, bypassing `agy-shim` and silently leaking non-main `agy` tasks to `agy:main`.

## Consequences

- `agy` users on Orca get native Orca Chat opening for both "Let AI do it" and historical session continuation with strict per-account isolation and zero raw prompt storage in sideby's intent files.
- In-place `conversation_id` resumption remains available via the existing CLI command and `--surface terminal`, and can be upgraded to native Orca Chat resume if Orca exposes a public resume flag in a future release.
