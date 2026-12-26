# 0071. An Expired Login is a separate field, read from the Host's own record

Date: 2026-11-09 · Status: accepted

## Context

A Claude Code login can expire while its login file still holds `oauthAccount`, so sideby's `loginState` keeps saying `logged-in`. Claude Code then writes a record into the session transcript (`isApiErrorMessage: true`, `error: "authentication_failed"`, text such as "Login reached its time limit · Please run /login"; seen with Claude Code 2.1.319 on 2026-11-08). The user only finds out when a session fails, and `sideby next` may still pick that Account.

## Decision

- **A separate optional field.** The account status gains `loginProblem: { kind: 'expired', since?, message }`. `LoginState` keeps its three values, so plugins and JSON consumers that switch on it are unchanged and `schemaVersion` stays 1. `kind` is a closed enum; `message` is sideby's own sentence, never the transcript text; `since` is when the Host reported it, not when a token ends.
- **Read only what the Host wrote.** A Family may add an optional reader. Claude's reads the tail of its newest main transcripts and needs both structured fields plus a known expiry phrase. A quota fetch through the Host's own CLI that clearly asks for a new login counts too. No token, Keychain item or `expiresAt` is ever read.
- **Cleared only by evidence from the same Account**: a later successful turn, or a successful quota fetch. After a sign-in that sideby started, it fetches that Account's quota once (when quota checking is on).
- **Handoff and picks skip an Expired Login.**

Options considered:

- Add `'expired'` to `LoginState`. Rejected: it changes the meaning of an enum in the public contract and would need a `schemaVersion` bump.
- Read the OAuth `expiresAt`. Rejected by the credential invariant (ADR-0001, ADR-0003).
- Treat any `/login` error as expiry. Rejected: an invalid API key is a different problem with a different fix.

## Consequences

- `list --json`, the Panel state and Doctor (`login.expired`, warn) gain the field; `pnpm schemas` and `llms.txt` change.
- Codex, Grok, pi and Antigravity CLI report nothing until a reliable signal is found.
- Scan cost (measured 2026-11-09, Node 22, macOS, a fake HOME with 2000 main transcripts in 40 project folders, 200 lines each): the first `readLoginEvents` of a process takes about 52 ms; later ones about 1 ms, since the listing is redone only when a project folder changes or a minute has passed, and only the 20 newest transcripts are stat-ed again in between.

## Amendment (2026-12-03): Grok's own Quota answer marks an expired login

A Grok login can stop working while `auth.json` stays in place. sideby still read the Account as `logged-in`, with no `loginProblem`, and `sideby next grok` could pick an Account that stops at Grok's sign-in screen. Observed with Grok Build 1.0.98 on 2026-12-03: for such an Account, `grok agent --no-leader stdio` answers `_x.ai/billing` with error `-32000` (ACP's auth required), with no `grok.com` in the answer, and a second ask 3 s later in the same process answers the same. Another Account on the same machine answered normally.

- Grok's `fetchQuota` asks once more in the same process after 1.5 s when the first answer is that sign-in request, and sets `loginExpired: true` only when the second answer is one too; one passing `-32000` followed by a good answer marks nothing. The `grok.com` variant stays a plain failure, since it means an API-key login, which has no subscription Quota.
- Grok gains `readLoginEvents`. It reports no `expiredAt`. Its `workingAt` is the time of the newest billing line Grok wrote into `logs/unified.jsonl` (the line §3.26 already reads), since Grok fetched billing with that login. `auth.json` is still only checked as a file.
- The shown Quota keeps `fetchError` when a local reading is newer than the kept answer but older than the failed ask. Before, that path dropped it, and the user saw a weeks-old `ok` reading with no error.

## Amendment (2026-12-26): a second expiry phrase from Claude Code

Claude Code can also find that its login can no longer be refreshed. It then empties its stored tokens, leaves `oauthAccount` in `.claude.json`, and refuses every session of that Account with another text, so sideby reported no `loginProblem`. Seen with Claude Code 2.1.358 on 2026-12-26, in a main-chain transcript record of a session with entrypoint `sdk-cli`: `type: "assistant"`, `isApiErrorMessage: true`, `error: "authentication_failed"`, `message.model: "<synthetic>"`, text "Failed to authenticate: OAuth session expired and could not be refreshed".

- "OAuth session expired and could not be refreshed" joins "Login reached its time limit" as a known expiry phrase. Both structured fields are still required in a transcript. "Failed to authenticate" alone, a `/login` hint, "Not logged in" and "Invalid API key" still do not count.
- The quota check shares the phrase list, so an error answer of `claude -p /usage` with this text marks an Expired Login too. The text has only been observed in a transcript so far.
- Kept scan results are dropped once (the `claude-login` memo version goes up), so a transcript scanned before this change is read again.
