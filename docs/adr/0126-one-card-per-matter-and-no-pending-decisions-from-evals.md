# ADR-0126: One card per matter, and no Pending Decisions from evals

Status: accepted
Date: 2026-12-14

Amends ADR-0125: how Pending Decisions are shown and what the refusal text asks for. Its urgent rules, Seen and the Pending Summary stand.

## Context

ADR-0125 put the Pending Decisions that wait for the user's go-ahead on top. The list under it still grows faster than a user reads it: a user said the list keeps piling up and they had not looked at most of it.

One real set of data, read on 2026-12-14: 994 Pending Decisions kept between 2026-10-29 and 2026-12-14.

- 327 of 393 questions were followed within 15 minutes by a `deferred` one about the same matter, 292 of them question first, with a median gap of 7 seconds. The refusal text caused it: it told the model to skip a hard-to-undo action and record it with `sideby unattended defer`, so the model recorded the question it had just been refused a second time.
- Grouping the records of one session, each kept within 15 minutes of the one before, gives 406 groups from 994 records, with no record dropped.
- About 35 records came from eval fixtures: runs that test a model, not work of the user.

A larger redesign was tried first: an archive and history, view and undo tokens, seen moved into marks, and handling of partial failures across them. It did not settle in review: each round found 5 to 8 high-severity problems, mostly in those parts. This decision keeps only what the data above supports most and adds almost no new write paths.

## Decision

- **Refusal text.** The reasons for a refused question, a turn that ended on a question, and a refused permission request say the matter is already kept for the user, with its id when known (`sideby already kept this question for the user (<id>)`, and the same in Chinese). They ask for `sideby unattended defer` only for hard-to-undo actions the question did not already cover. When keeping failed, the text still asks the model to `defer` it or put it in its final report. Permission reasons stay English only, as before.
- **`attachTo`.** `sideby unattended defer` writes its own record as before, plus an optional `attachTo`. It names the newest open Pending Decision of the same Family and session kept within the last 15 minutes; with no session id there is none. It is best effort with no lock, so a record kept at the same moment can be missed. It never changes another record. `--json` returns `attachTo` next to `decision`.
- **Cards, display only.** A card is worked out when the list is read, never stored. Among the open records, a card is one session's records where each was kept within 15 minutes of the one before, or that are linked by `attachTo`. Times are compared as instants, so a chain goes on across midnight. Records without a session id are never chained.
  - `pending --json` keeps one row per record, with every v0.67.0 field and `state` unchanged. A row that shares a card with another row gets `card`: the id of the card's first record. A row alone, and a done one, has no `card`, so its output is byte for byte as before.
  - The Pending Summary, the urgent rules, Seen and every count stay per record, as in ADR-0125.
  - The text output and the Panel show a card's rows together, under their Project and session, and apart for untouched and replied rows (as both already list them); the urgent list on top is unchanged. A card of several rows has a header with the count.
  - The Panel's "Done (N)" on that header sends exactly the ids drawn in that card through the existing Done path, and its Undo reopens exactly those. A card split by the replied fold, or across two Projects, acts only on the part drawn there. Its button is keyed by every id it sends, so a redraw whose rows changed never keeps an old button; once one row of a card is marked done on the page, the rest show alone until the list is read again. A card of more than 500 rows shows its count without the batch Done, and its rows keep their own Done: one request of up to 500 ids stays under the Panel's 64 KiB body limit, as v0.67.0's other Done buttons do, and splitting a mark into several requests would bring back the partial-failure handling this step leaves out (in the data above no session kept more than 34 records). A failed mark gets a toast of its own, so two cards failing alike stay two. The text output prints the matching `sideby unattended pending done --ids …`; a row that `--urgent` or `--project` leaves alone in its card is listed without `card`.
- **Evals.** With `SIDEBY_EVAL=1` in the environment, the hook still refuses, and the reason reads as kept (without an id). No Pending Decision is written and the Pending Summary is not touched. `sideby unattended defer` writes nothing either; its `--json` says `eval: true` and returns a `decision` with an empty id.

## Deferred

These were in the larger redesign and are left out until the effect of this step can be measured on new data. Each adds write paths or state that the review rounds kept finding problems in:

- an archive or history of handled decisions;
- view and undo tokens;
- moving Seen into separate marks;
- batch write routes;
- reminders or digests sent back into sessions;
- new hooks.

## Consequences

- A question and the `defer` about it show as one card, and the model is told not to make the second record at all, so new lists should grow by about one card per matter.
- Nothing in a Pending Decision file changes meaning. `attachTo` is a new optional field: an older sideby ignores it and drops it when it rewrites the file (done, reopen, seen).
- Card ids can differ between listings: a card is the set of open records listed at that moment, so marking its first record done gives the rest a new card id. Nothing stores a card id.
- An eval harness must set `SIDEBY_EVAL=1`; one that does not still writes into the user's list.
- `attachTo` links only records of the same Family and session. `defer` takes only the session variable of the Host it records (Claude `CLAUDE_CODE_SESSION_ID`, Codex `CODEX_THREAD_ID`, Antigravity CLI `ANTIGRAVITY_CONVERSATION_ID`), never one inherited from a parent session of another Host; without it, and for Grok and pi, which give none, the record has no session and no `attachTo`. Before, a `defer` with no session variable of its own took whichever of the three it found first.
- Left as in v0.67.0: the hook's dedupe (`addPendingDecision` with `dedupe`) compares kind, session and text but not the Family, so two records without a session id and with the same text, from two Families, are kept once.
- Revisit after a few weeks of new data: if a `deferred` still follows its question within 15 minutes often (a proposed bar: in more than one session in ten), or if cards hide a record the user needed to see on its own.
