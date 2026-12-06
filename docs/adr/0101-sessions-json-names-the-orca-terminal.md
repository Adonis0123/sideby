# ADR-0101: `sessions --json` names the Orca terminal a session runs in

Date: 2026-12-03 · Status: accepted

## Context

An orchestrator that runs workers in Orca terminals (the Orca `worker-start` flow) reads `sideby sessions --json` to see which Account each session runs in and what it is doing. To type into or read a worker's terminal it needs that terminal's Orca handle (`term_<uuid>`), and `sessions --json` did not give it. The Panel already finds the handle for its "Switch to Orca tab" action (`orcaTabs()` in `panel/orca.ts`: the session process's `ORCA_TERMINAL_HANDLE`, confirmed against `orca terminal list --json`), but keeps it on the server: a page gets only whether the jump is possible (ADR-0039, item 7).

## Decision

- Each session in `sideby sessions --json` gains an optional `orcaTerminal`: the handle of the live Orca terminal it runs in. It is left out when the process names no handle, or names one Orca no longer lists (a closed tab).
- It comes from the same reading as the Panel's (`orcaTabs()`), wrapped by `core/orca-terminals.ts`. That wrapper reads the processes' environment first and asks the Orca CLI only when some session names a handle, so a listing outside Orca starts no Orca process.
- CLI output only, like `orcaSessionId` (ADR-0088). Panel pages and `/api/sessions` never carry handles.
- An additive field: `schemaVersion` stays 1.

Options considered:

- Put the handle into the shared Live Session record. Rejected: it would flow into the Panel state and the menu bar snapshot.
- Print the handle in the text table. Rejected: a person has no use for it; an orchestrator reads `--json`.

## Consequences

- `schemas/sessions.json`, `llms.txt` and the skill's `references/sessions.md` describe the field.
- `sideby sessions --json` reads the session processes' environment once (one batched `ps eww`) and hands those handles to `orcaTabs()`, which then reads nothing again; it asks Orca once (5-second bound, `runBounded`) only when some session runs in an Orca terminal. Measured on macOS on 2026-12-03 with 12 live sessions, all in Orca terminals: about 0.3 s more than the text listing.
