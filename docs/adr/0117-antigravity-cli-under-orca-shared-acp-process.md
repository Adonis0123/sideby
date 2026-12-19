# ADR-0117: Antigravity CLI under Orca's shared `agy acp` process

Date: 2026-12-06 · Status: accepted

Builds on ADR-0088 (Antigravity CLI Live Sessions and Orca Chat delivery), ADR-0090 (extra Accounts through `--app_data_dir`), ADR-0096 (Orca shim).

## Context

Tried with Orca 1.4.292 and agy 1.5.25 on 2026-12-06:

- Orca runs one `agy acp` process per Account for all its Antigravity Chats (`ORCA_SHARED_TOOL_PROCESS_PROVIDER=antigravity` in the process environment). The process carries no `ORCA_AGENT_SESSION_ID`, and it keeps a Chat's `conversations/<id>.db` open only while that Chat works. ADR-0088 assumed one Chat per process, so `sideby sessions` showed at most one guessed row per process and `sideby send <id>` answered `no-session` for the others.
- Orca publishes each running Chat's caller identity as `orca-sessions/<conversation id>.json` under `ANTIGRAVITY_APP_DATA_DIR`, else `~/.gemini/antigravity-cli`. Orca writes it without that variable, so always under the Main Account's folder, while a Chat's tools read it under the folder agy exports to them (an absolute path; seen for the Main Account, and inferred for an extra one from the failing `orca` commands). In an extra Account every `orca` command a Chat runs then fails with "without a readable session identity file".
- An extra Account's session runs with `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, and everything it starts inherits it. A bare `agy` started there (a script, a scheduled job, a tool call) runs the Main Account, whose login is in the system keychain; with the variable agy looks for a token file, finds none and opens a browser sign-in.

## Decision

1. The Orca shim and `sideby resume agy` pass an `agy` call on unchanged as before, but drop an inherited `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` when the arguments name no `--app_data_dir` / `--gemini_dir` (skipping the values of flags that take one, such as `-p`). A call that names an extra Account's folder keeps it.
2. `orca-sessions` becomes an agy Shared Item in `link` mode, so `doctor --fix` points an extra Account's `orca-sessions` at the Main Account's. Main must already have the folder (Orca creates it on the first shared Chat); the usual Share Mode rules apply.
3. For an `agy acp` process with `ORCA_STRUCTURED_SESSION=1` and `ORCA_SHARED_TOOL_PROCESS_PROVIDER=antigravity`, the Live Session reader lists one row per file name in the Main Account's `orca-sessions/` whose `conversations/<id>.db` is in the Account being read. Rows are not guessed, start from Orca and share the process's pid. Only the names are read: the files hold Orca's tokens.
4. `sideby send` to such a row stores the message and returns `paste-needed`, saying Orca runs the Chat in a shared process sideby cannot message. `orca agent list --json` lists each Chat's `orcaSessionId` but no conversation id, so sideby cannot tell which Orca Chat a conversation is. Direct Orca delivery (ADR-0088) stays for one-Chat processes.

## Consequences

- A file Orca leaves behind after a Chat ended shows as a running row until Orca removes it; status stays `unknown`.
- The Doctor Finding for a missing `orca-sessions` link appears in every extra agy Account once Main has the folder; until the user runs `doctor --fix`, `orca` commands in an extra Account's Chat keep failing.
- Orca 1.4.313 removes Main's `orca-sessions` once it is empty and creates it again for the next shared Chat. While it is gone, Doctor accepts an extra Account's link that names Main's own path; a link to anywhere else is still dangling.
- The installed shim changes; `sideby orca setup` rewrites it, as for any shim change.
