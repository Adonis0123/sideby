# 0124. On Grok Build 2.0 the Quota comes from `grok usage --json`

Date: 2026-12-12 · Status: accepted, order changed 2027-01-01 · Extends ADR-0025

## Context

ADR-0025 asks `grok agent --no-leader stdio` for `_x.ai/billing`. Grok Build 2.0.15 (2026-12-12) answers that method with `-32601 Method not found` ("unknown ACP extension method"), so every Grok Account showed "this Grok version cannot report the quota", and an Expired Login (ADR-0071) could no longer be cleared by a good answer. Grok Build 2.0's own documentation names `grok usage` without a session id as the way to print the plan's usage limit from the shell; `--json` prints `{ status, plan, period, usedPercent, resetsAt, payAsYouGo, partialFailure }`. Tried on 2026-12-12: it answered for two Accounts in a few seconds and left no process running.

## Decision

- sideby runs `grok usage --json` first (since 2027-01-01; before, it asked `_x.ai/billing` first). Only when that Grok does not know the command, or answers nothing at all with exit code 0, does it ask `_x.ai/billing`, so older Grok Builds behave as before. Any other failure is told as it is. `grok usage --json` runs once, with the Account's `GROK_HOME`, `GROK_DISABLE_AUTOUPDATER=1`, stdin closed, in the temp folder. It is ended after 15 s or at the check's own deadline, whichever comes first (SIGTERM, then SIGKILL 5 s later), and an exit code other than 0 never counts as an answer.
- Of the answer sideby keeps only `usedPercent`, `resetsAt`, `period` (`weekly` is 7 days, `monthly` 30 days) and `plan`. Grok's stderr is matched for "not signed in" and "managed by your team", never repeated; so are the words with which a Grok refuses an unknown command or option.
- Everything else of ADR-0025 holds: at most every 15 minutes per Account, Grok sends the request with its own login, sideby reads no credential, off under `quota.check.grok: false` and in CI.

## Consequences

- Grok Accounts on Grok Build 2.0 show their quota again (one 30-day or 7-day window), and a good answer clears an Expired Login.
- On Grok Build 2.0 each check starts Grok once. That saves the refused billing ask, 0.3 to 0.6 s of a check of about 8 s (Grok Build 2.0.31, 2027-01-01). An older Grok is started twice.
