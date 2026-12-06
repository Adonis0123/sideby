# ADR-0102: `sideby next --among` restricts the pick to an allow-list

Date: 2026-12-03 · Status: accepted

## Context

An orchestrator that dispatches workers onto Accounts often may use only some of them: Accounts set aside for the user's own sessions, or the ones a plan assigned to this run. `sideby next <family>` always ranks every enabled Account of the Family, so the orchestrator had to reimplement the ranking over `next --json` (Room per Session, Takeover Limits, Last Resort, Expired Logins, Same Login) to keep its pick inside its list, and could drift from the rules `next` follows.

## Decision

- `sideby next <family> --among <ref,ref,...>` ranks and may pick only the listed Accounts. Each item is a ref, a name or a short command, as `sideby run` takes it; spaces around items are ignored, and a repeated item counts once.
- The rules do not change: the same ranking, Takeover Limits, Last Resort, `--include-api`, Expired Login skips and Same Login skips. Accounts outside the list still count for the current Account's Same Login and for the Live Sessions of a login, so a pick never lands on the current login through the list.
- An item that names no enabled Account of this Family (unknown, another Family, disabled), or an empty list, is an error: exit 1, `code: 'bad-value'`, a message that names the bad items and the valid refs. Nothing starts.
- `accounts` in `--json` lists only the allowed Accounts; the shape is unchanged, so `schemaVersion` stays 1. It works with `--dry-run` and `--json` as before.

Options considered:

- Ignore unknown refs. Rejected: a typo would quietly shrink or empty the list, and the orchestrator would not learn why nothing was picked.
- A separate `--exclude` list. Rejected for now: an orchestrator knows what it may use, and an allow-list stays right when Accounts are added later.

## Consequences

- `llms.txt`, the skill's `references/handoff.md` and the command guides list the option.
- Auto Handoff and Pick Commands are unchanged; they have no allow-list.
