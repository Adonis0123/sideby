# ADR-0127: Codex sessions held by a shared app-server daemon

Date: 2026-12-15 · Status: accepted

Amends ADR-0040 (Message delivery channels, Codex step 4) and ADR-0103 (Orca terminal delivery).

## Context

With Codex 0.177.4 (2026-12-15), a plain `codex` TUI can hand its threads to a shared `codex app-server --listen unix:// --managed-daemon` process. The daemon then holds every rollout open (the TUI's own threads and their sub-agent threads, `parent_thread_id` set), and the TUI holds none. Several TUIs of one `CODEX_HOME` share one daemon, and a helper `codex app-server daemon pid-update-loop` runs beside it. A TUI sideby started (with `-c` overrides) ran in-process and held its rollout in the one try made. The daemon carries the environment of the TUI that started it, `ORCA_TERMINAL_HANDLE` included, and runs the tools of every TUI attached to it.

sideby tied a running Codex to its session only by the rollout the process holds open. A daemon-mode TUI matched nothing, so `sideby sessions` showed the Account's newest rollout as `guessed`, without a pid or an Orca terminal, and `sideby send` always ended as `paste-needed`. A session in one AI could read another's record, but nothing could tell a daemon-mode Codex anything without the user pasting a line.

Tried with Codex 0.177.4 and Orca CLI 1.4.305 on 2026-12-15:

- A daemon thread's `session_meta.timestamp` is about 1 to 2 s after its TUI started, even before the first prompt writes the file.
- `codex queue --thread <id>` exits 0 and the daemon-mode TUI takes the text as its next turn. After `/new` in that TUI, the daemon still holds the first thread, `sideby sessions` still names it, and `codex queue` to it runs a turn in the background that the terminal never shows.
- `orca orchestration send --to <term_handle> --type handoff --body-file <f>` to a daemon-mode Codex terminal: Orca typed its "You have 1 orchestration message" notice once Codex was at its prompt, Codex ran `orca orchestration check`, read the body and answered. Orca's Codex status hooks were installed (`orca agent hooks status`).

## Decision

1. The Codex Live Session reader also looks at the Account's `app-server --managed-daemon` processes when a TUI holds no rollout. Each top-level rollout the daemon holds belongs to the TUI that resumed it (`codex resume <id>`), or else to the TUI that started at most 15 s before the thread was created (`ps` start times are whole seconds, so a thread in the TUI's own second counts), the earliest such thread. A thread more than one TUI claims, a sub-agent thread and a thread no TUI claims are left out, never given to a TUI on a guess. A session found this way is not `guessed`, carries the TUI's pid, and so gets its Orca terminal like any other.
2. `codex app-server daemon …` counts as a server process, not a session, also from the flattened `ps` line. A process is the daemon only when it runs `codex app-server` with `--managed-daemon`, never because a command line mentions the flag.
3. A session whose TUI does not hold its rollout gets a Message only through the Orca terminal the TUI runs in, with ADR-0103's checks and sender rule: Orca's mailbox reaches whatever thread the terminal shows, also after `/new`. Outside an Orca terminal, from the Panel or from an unverified sender it is a paste, never `codex queue`, which could run an unseen turn on a thread the user left. The daemon must still hold the listed thread and the TUI's start time must be the listed one, or it is a paste.
4. A `sideby send` run under a `--managed-daemon` process names no sender: the daemon's parent is only the TUI that happened to start it, and its environment (`ORCA_TERMINAL_HANDLE`, `ORCA_AGENT_SESSION_ID`) is that TUI's. So neither the parent walk nor those variables pick a sender, and a delivery that needs an Orca sender is a paste. Only an interactive TUI claims a daemon thread: a plain `codex` by its start time, `codex resume <id>` by its id; other subcommands, `--remote` and a `resume` without an id claim none.

Options considered:

- Reading Codex's `logs_2.sqlite`, which tags lines with `pid:<n>` and thread ids. Rejected: it keeps only the last 1,000 lines a process wrote, a TUI's lines carry no thread id, and its bodies hold message text.
- Talking to the daemon's socket. Rejected for the reason ADR-0040 rejected `turn/steer`: sideby uses only a Host's commands, never its private protocol.
- Taking the daemon's newest thread for every TUI. Rejected: one daemon serves several TUIs, and a wrong pick sends the Message to another person's task.

## Consequences

- `sideby sessions` lists daemon-mode Codex sessions with their titles, pids and Orca terminals; `sideby send` from a verified Orca terminal or Chat delivers to one in an Orca terminal without a paste.
- A thread made with `/new` in a daemon-mode TUI is not listed; the session keeps the first thread's id and title. Orca still delivers to the terminal.
- After `/new` in a daemon-mode TUI, the read receipt still looks in the first thread's record, so a delivered Message may never show as `read`.
- A daemon-mode Codex outside Orca still needs a paste, and so does a Message sent from inside a daemon-mode Codex through Orca. Orca's own `orchestration send` defaults its sender the same way; that is Orca's to fix.
- No new command, option or Panel control: `send`, `sessions` and the Panel's send pick it up as they are.
