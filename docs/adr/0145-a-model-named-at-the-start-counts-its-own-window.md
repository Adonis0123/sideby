# ADR-0145: A model named at the start counts its own Quota window

Date: 2026-12-27 · Status: accepted

Amends spec §3.26 (a window with a `name` never counts) and ADR-0091 (`quotaGroup`) for a start whose model is known.

## Context

Claude's `/usage` reports a week for one model (`Current week (Fable)`) beside the week for all models. Such a window has a `name` and never counted toward a pick, because an Account that used it up can still run another model.

That is wrong for a start that names the model. Orca starts a Claude Chat as `sideby run cc -- … --model=<model>`. With one Account's Fable week at 100% and its week for all models at 79% and about to reset, the pick was that Account (expiring room goes first), and the session stopped at once with "You've hit your Fable limit" (Claude Code, 2026-12-27) while other Accounts had Fable room.

## Decision

- The model of a start is the one its own Host arguments name (`--model` after `--`, read by `FamilyModelChoice.fromArgs`). A named window counts when every word of its name is a word of that model: `Fable` counts for `fable` and `claude-fable-5-2`, not for `claude-opus-5-6`.
- A window that counts this way counts in everything the plan does: Takeover Limits, Limit Use, Room per Session, expiring room, Last Resort and the time an Account is back. Its label carries the name (`Fable 7d`).
- An Account that is `full` only because of it carries `modelFull: <model>`. When nothing can be picked, the message names the model and says another one still has room.
- It applies to `sideby next`, Pick Commands and a running session's Auto Handoff, where the next Account of the same Family starts with the `--model` the session was started with.
- Waiting for a reset looks at the windows for all models and the named model's only.
- With no model named, sideby cannot tell which one the session will use, so it prefers Accounts where any would work: an Account with a named window at its limit carries `modelSpent: <name>` and ranks after the others of its state, before expiring room and Room per Session. It never refuses: when every Account has one, the best of them starts and the line says which model is used up there. This is part of the one plan, so it holds for `sideby next`, Pick Commands, AI Tasks, the Panel's pick and Auto Handoff. Families ranked by one model group (`quotaGroup`, agy) are unchanged.

Options considered:

- Count every named window always. Rejected: an Account with a used-up Fable week would be skipped for an Opus session.
- Take the model from the Account's own defaults (`sideby model`, its settings file) or its last session. Rejected: each Account may have another one, the user may choose another model once the session is open, and every preview without a session would have to say which model it assumed.
- Switch to another model instead of another Account. Rejected: the caller named the model.

## Consequences

- A start for another model that names none may leave expiring room in an Account whose Fable week is used up. Naming the model (`cc --model opus`) uses it.
- A session that resumes by id still starts in its own Account, whatever its Quota (§3.13).
- A Same Login shows its freshest reading whole. When that is a status line reading of an Account that was never asked for `/usage` itself, it has no model windows, so a used-up one is not seen until the next `/usage` answer. Merging windows across the login's readings needs to know which `/usage` answer each came from; left for its own change.
- A model changed inside a session (`/model`) is not seen; Auto Handoff uses the one the session started with.
