# ADR-0169: A side question can wait for the answer before it

Date: 2026-12-31. Status: accepted. Amends ADR-0150 (decision 2), ADR-0163 (decisions 2 and 9) and ADR-0165 (decision 8).

## Context

A user who thinks of the next question while an answer is written has to keep it in their head: Enter only says that the answer is not done. Orca Chat 1.4.323 queues follow-ups, shows them as cards above the box, and pauses them after a stop, a failed turn and a restart. ADR-0150 says a run starts "only for a question the user just asked".

A side question is a headless run started for one question, with the side chat so far in its prompt. There is no running turn to join and no process that lives from one question to the next. So nobody but the page, or the command, that a question was given to could hold it until the answer before it has ended.

## Decision

1. **A question the user submitted while the answer before it was still written is the user's own question.** They typed it, pressed Enter or the button for it, see it until it goes, and can take it back. The end of the answer only says when it goes, never whether there is one. No hook, timer, script or other feature can make, change or release one.
2. **One question waits for one answer.** It names the turn it waits behind, so it can be submitted only while that turn is being answered and its page has read it. A second one is refused in words and stays in the box.
3. **It goes once, and only after that answer ended whole.** sideby itself judges it, under the side chat's lock and in the same hold that takes the question: the named turn is the newest one and is `done`. Anything else is `queue-held`, which is judged before `busy`, and no Host starts. So a page that is wrong, two pages at once, or a request sent twice cannot start a second run, or one after a stop.
4. **After a stop, a failure, a reload or a refusal it is held.** It stays in sight and goes only when the user presses Send on it. It was written with an answer in mind that did not come. Stop holds it when it is pressed, not when the stop has worked.
5. **It asks for no more than its user saw.** When it goes it is a question like any other: who answers is what stands under the box then, and sideby refuses what is not that (`expect`, spec §3.64 item 15). It is held when by then another service would answer, or the answer would get or lose tools, than when it was submitted. Its permission mode counts from when it was submitted: the mode seen then is the first of those of which the strictest holds (ADR-0163, decision 2).
6. **It waits at most 30 minutes, then it is held.** A run has 30 minutes itself, and a request for a yes that nobody answers is a no after 30 more. Past that nobody can be assumed to be there. Nothing counts down: the age is looked at once, when its page learns that the answer ended.
7. **It lives where it was submitted**: in the memory of that page, or in the waiting command. The bridge and the web Panel's server, which run for days, never hold one and never release one. What is on disk, `<state>/sidechat/drafts/<chat>.next.json`, is a draft of it (ADR-0165, decision 8), so that no words are lost: it goes when its question is taken, with its side chat, and 30 days after its last change. A page that finds one shows it held.
8. **It is not a retry.** A question that was taken and then failed is a turn like any other. One that was refused was not asked.
9. **From the command line** `sideby sidechat ask --chat <chat> --wait` waits in the command that was given: it looks at a local file twice a second, starts no model turn, and ends with the command. Without `--wait`, asking a busy side chat is refused as before.

## Considered

- **A queue in sideby's state that the bridge empties.** It would work with the panel closed, and would start a Host, perhaps one with tools, for a page that is gone, hours after the question.
- **Send after a failure too.** The next question would fail for the same reason, or build on an answer that is not there.
- **Go on by itself after a reload when the answer is still running.** One press is the price of a rule without exceptions.
- **Several questions, order by drag, send all.** Each is a model run on an answer nobody has read yet.
- **Turn Stop into Send while the box holds words, as Orca Chat does.** A user who means to stop would send. Stop stays what it is, and a second button stands beside it.
- **Put a held question back into the box.** The box may hold other words by then, and a question that arrives there by itself could be sent by the Enter the user is just pressing.
- **Let a question wait behind one that is still on its way to sideby.** It could name no turn, and would have no file before that question was taken.

## Consequences

- A question that waits is not sent when its page is closed. The user finds it held and presses once.
- A panel that was hidden when the answer ended learns of it when it is shown again. The question goes then, if that is within the 30 minutes.
- For the moment in which a question is on its way to sideby, and after Stop was pressed, Enter does what it did before: the words stay in the box.
- Each waiting question is one more model run, started without a second look at the answer before it. One question at a time keeps that to one.
- On 2026-12-31 this is in the Orca plugin, the command line and the shipped skill. The web Panel's side chat has no waiting question: there Enter during an answer keeps the words in the box, as before.

## Revisit when

A Host keeps one process for a whole side chat, so that a follow-up can join a running turn, or users ask for more than one waiting question.
