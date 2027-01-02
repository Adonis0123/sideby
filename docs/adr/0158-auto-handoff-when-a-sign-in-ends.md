# ADR-0158: Auto Handoff when a sign-in ends

Date: 2026-12-29 · Status: accepted

Amended by ADR-0176 (on macOS a click on the notification opens the Panel). Amends ADR-0010 and ADR-0157 (what starts an Auto Handoff) and ADR-0071 (what counts as an Expired Login, and what ends one). Reverses the "no OS notification" assumption of the 2026-11-09 login-expiry grill.

## Context

Auto Handoff started only from the Quota. An Account whose sign-in ends cannot work either, but its session just stopped. In an Orca Claude Chat it was worse: Orca drops the message ("Your message was not sent") because Claude Code says at its start that it has no sign-in, so no turn runs and no hook fires. sideby had marked the Account expired hours before and started it all the same. The Panel and the Menu Bar Item showed the mark, and nobody was looking at them.

Tried with Claude Code 2.1.358 on 2026-12-29, against a local stand-in for the API:

- A failed turn runs `StopFailure` with `error: "authentication_failed"` for an expired sign-in, for none at all, for an invalid token and for a 403 alike. Only the text tells them apart.
- The answer to `initialize` has `account.tokenSource: "none"` when there is neither a sign-in nor a key.
- Orca 1.4.323 ends such a start and tries it once more about a second later, with the same message.

## Decision

1. **One idea: the Account cannot work.** `login` joins `limit` as a trigger of the same handoff, with the same Brief, order and rules. It has no reset, so it never waits for one.
2. **Only proof counts.** An expiry phrase or "Not logged in" in a failed turn, or `tokenSource: "none"` at the start. A 403, an invalid token, an invalid API key and a network error start nothing: they would fail the same way in every Account, or need another fix. An API Account has no sign-in to lose.
3. **sideby writes the fact down** (`<state>/login-lost/`, a time only), so the next start, the Panel, `sideby list` and every pick know at once. That is also what saves the message: Orca's second start finds the mark and begins in the next Account.
4. **A Chat opened in such an Account starts in the next one.** Without a turn yet, there is no Brief; only the Account changes. A start typed in a terminal stays where the user put it: they may be there to sign in.
5. **A sign-in sideby saw finish brings the Account back at once** (`signedInAt` after the expiry). It does not wait for a successful turn, which no longer comes when every start goes elsewhere. If the sign-in was not completed, the next start says so and the mark returns.
6. **Another folder of the same login may take over.** It shares the Quota, but holds a sign-in of its own.
7. **One desktop notification for each time a sign-in ends**, from whichever process sees it first. It names the Account and the command. The next session's first prompt asks the AI to say it too. `login.remind: false` turns the notification off.

## Considered

- `claude auth status` before each start. It answers in 0.1 s, but spec §3.39 rules it out: it can rewrite `.claude.json`, refresh a token, and say yes for a sign-in that no longer works.
- Treating every `authentication_failed` as expired. A region or proxy refusal would walk through all Accounts.
- `node-notifier` or `terminal-notifier`. They ship an app bundle; `osascript` and `notify-send` are there already.

## Consequences

- `trigger` in `sideby handoff status --json` can be `login`; consumers must accept triggers they do not know. `starts` keeps its meaning, what a Family's Quota can start. `schemaVersion` stays 1.
- A notification can be held back by the system without an error, and clicking one from `osascript` does not open sideby. The Panel's banner and the Menu Bar Item's mark stay the places that always say it.
- When nobody can take over at a start, Orca has already dropped the message; it has to be sent again after the sign-in.
- After a sign-in made outside sideby, the Account returns with its next quota check or successful turn.
- Codex and Grok do not start a handoff this way: no proof of an ended sign-in in their hooks is known.
