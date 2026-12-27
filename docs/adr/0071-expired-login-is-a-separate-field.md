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

## Amendment (2026-12-27): a lost sign-in found from `/usage`

A Claude Code Subscription Account can lose its sign-in altogether while `oauthAccount` stays in `.claude.json`. No expiry phrase is written then, so the two signals above stay silent until a session of that Account fails.

Evidence (Claude Code 2.1.358 on macOS, 2026-12-27, sideby's own `claude -p /usage` arguments, fake account folders, Hijack Variables cleared). Every answer was `type: "result"`, `subtype: "success"`, `is_error: false`, `local_command: "usage"`, `num_turns: 0`, exit 0:

- Signed out (`oauthAccount` present, no stored login): `result` is only the session cost summary, five lines starting "Estimated cost:", "Total duration (API):", "Total duration (wall):", "Total code changes:" and "Usage:".
- An API key in effect (`ANTHROPIC_API_KEY`): the same cost summary. So the cost summary alone cannot tell a lost sign-in from API billing.
- A stored login with the network unreachable, with a token still in time or one that needs a refresh: `result` is the one sentence "You are currently using your subscription to power your Claude Code usage" and nothing else.
- A stored login the server rejects, network reachable: that same sentence, and Claude Code removes the stored login in that run, so the next ask answers the cost summary.

Decision:

- **The cost summary after an earlier good answer is an Expired Login.** When the local `/usage` answer is the cost summary and sideby keeps a good answer with windows for that same Account, the fetch sets `loginExpired`. This is new: until now only a known expiry phrase in an error answer counted. The sentence "a `/login` hint, 'Not logged in' and 'Invalid API key' still do not count" stays as it is.
- **Only the exact form counts.** The answer must carry `local_command: "usage"`, `is_error: false` and `num_turns: 0`, each present with exactly that value, and its text must be the five lines above and nothing else. An answer with one of the three fields missing or different, or with any other line (a `Current …` line included, also one for a window nothing has used yet or one sideby cannot read), is a plain failure that marks nothing. Lines end in LF or CRLF and one line end may follow the last; another line separator inside the text (a lone CR, U+2028, U+2029), an empty line before the first line or a second line end after the last makes it another form. An answer that holds lines of the cost summary together with Quota lines is of no known form either: it is not taken as a good answer, so it neither clears a mark nor replaces what is kept.
- **Without an earlier good answer it is a plain failure** that names `sideby login <ref>`. A folder billed through an API key or the Console answers the same and must never be marked.
- **"Earlier good answer" is the kept answer, also when a later ask failed.** A rejected login answers the one sentence first, which is a failure, and the cost summary only on the next ask.
- **The one sentence is never a lost sign-in.** It is a plain failure, asked again later.
- **A repeat does not move the time, and no longer says "signed out".** Once a mark stands, a later cost summary is a plain failure and `loginExpiredAt` stays at the first time it was seen; its message says only that there is still no subscription Quota, and to sign in if the Account is signed out, because a working turn in between may have shown that the login is fine. A later successful turn or a good Quota answer then clears the mark as before.
- **An answer that says API billing ends the standing of the earlier good answer.** When Claude Code answers that the Account uses an API key (`using your API key`, `API usage billing`), the fetch answers with reason `api-account`, the core keeps `noSubscriptionAt`, and until the next good answer `kept.observedAt` is not passed, so a cost summary after it marks nothing. A kept answer whose time cannot be read is not passed either. What is left: a folder that moved to API or Console billing after it had Quota, and answers the cost summary without ever giving that answer, is marked by mistake and recovers with one working turn. A kept entry written before sideby stored that time, which holds only the API billing text as its error, is read as having said so at its last attempt. Such an answer is read as API billing also when it carries a `/login` hint.
- **The Family decides, from two times.** `QuotaFetchContext` gains an optional `kept: { observedAt?, loginExpiredAt? }`: when the Account's last good answer with windows was read, and since when a fetch marked it. No number or credential is passed. The rule in `core/quota-fetch.ts` (an expiry answer marks, a good one clears, another failure keeps) is unchanged, so Grok's answers are judged as before.

Options considered:

- `claude auth status`. Rejected: on Claude Code 2.1.358 it rewrites `.claude.json`, makes network requests, can refresh tokens, and answers `loggedIn: true` for a login that no longer works. No new Host call is added; the only ask is still ADR-0063's.
- Mark every cost summary. Rejected: API and Console billing answer the same.
- Let the core decide from a neutral flag on the answer. Rejected: it adds a field to `QuotaResult`, which is `--json` output, where one optional field on the fetch context is enough.
- Ask every Account of a Same Login each interval. Rejected: it multiplies the asks for one vendor Quota.
- Let the Accounts of a Same Login take the regular ask in turn, so each folder's own sign-in is asked over time. Considered and left out of this change: the coordination between readers that ask at the same moment (which Account each waits for, who may join whose ask, what a refresh of one Account must still ask) was not sound. Which Account is asked stays as before: the first in the Display Order that is signed in and has no Expired Login.

Consequences:

- No Host call is added and the rule that picks who is asked is unchanged. What it picks from can change: an Account this rule marks is, like any Account with an Expired Login, left out of its Same Login's group and asks for itself, so that its own answer can tell when the login works again, while the next Account in the Display Order that is signed in and has no Expired Login asks for the group. Before the mark and after it clears, the first Account asks for the group as before.
- Known limit: in a Same Login only the Account that is asked is checked this way. A folder that is not the one asked is still not checked: it is found from its own session records once a session fails there, as before.
- Known limit: a folder that lost its sign-in before sideby kept a first good answer for it is not marked. In a Same Login its failed ask is also hidden: what shows on it is the good answer of another Account of the group. Its session records still tell once a session fails.
- Known limit: a mark that a working turn cleared stays in the kept answer until a good Quota answer drops it, so a second loss in between is found only from the session records.
- `schemaVersion` stays 1 and `schemas/` does not change: the new field is input to a Family, not output.
