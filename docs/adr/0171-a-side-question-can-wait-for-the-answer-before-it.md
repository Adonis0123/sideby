# ADR-0171: A side question can wait for the answer before it

Date: 2026-12-31. Status: accepted. Amends ADR-0150 (decision 2), ADR-0163 (decisions 2 and 9) and ADR-0165 (decision 8).

## Context

A user who thinks of the next question while an answer is written has to keep it in their head: Enter only says that the answer is not done. Orca Chat 1.4.323 queues follow-ups, shows them as cards above the box, and pauses them after a stop, a failed turn and a restart. ADR-0150 says a run starts "only for a question the user just asked".

A side question is a headless run started for one question, with the side chat so far in its prompt. There is no running turn to join and no process that lives from one question to the next. So nobody but the page, or the command, that a question was given to could hold it until the answer before it has ended.

## Decision

1. **A question the user submitted while the answer before it was still written is the user's own question.** They typed it, pressed Enter or the button for it, see it until it goes, and can take it back. The end of the answer only says when it goes, never whether there is one. No hook, timer, script or other feature can make, change or release one.
2. **One question waits for one answer, and has an id.** It names the turn it waits behind, so it can be submitted only while that turn is being answered and its page has read it. Its page gives it an id when it is submitted, and every request about it carries that id: keeping it, asking it, removing it. sideby keeps one for a side chat and refuses another one, whichever page it comes from (`queue-full`); a refused one stays in the box, with the reason.
3. **It goes once, and only after that answer ended whole.** sideby itself judges it, under the side chat's lock and in the same hold that takes the question: the named turn is the newest one, is `done`, and no stop was taken for it. Anything else is `queue-held`, which is judged before `busy`, and no Host starts. A stop that sideby took stays on record with its turn (`stopAsked`), however the Host ended, and when anything fails up to that look, or the disk says anything but that there is no mark, it counts as taken: an answer that was whole before the Host heard of the stop is whole, and nothing goes behind it by itself. The turn that is asked carries the id of the question it came from, and an id that a turn carries is spent: no request with it is taken again. So a page that is wrong, two pages at once, or a request sent twice cannot start a second run, or one after a stop.
4. **After a stop, a failure, a reload or a refusal it is held.** It stays in sight and goes only when the user presses Send on it. It was written with an answer in mind that did not come. Stop holds it when it is pressed, not when the stop has worked.
5. **It goes only to the Account it was given under, with no more than sideby read then.** When the question is given, sideby itself reads who would answer and whose service that is, whether that answer has tools, and the session's permission mode, and keeps that with the question. It reads when the request arrives, before it waits for any earlier save, and once more right before it keeps the question; the stricter mode of the two counts. What a page remembers gives nothing, it can only hold: the question waits to go by itself only when both readings agree on the answer, the Account, its service and the tools, that is what its user sees, and the mode is no wider than the one its page shows. When anything differs or cannot be read, the question is kept and held. When it goes, sideby judges it by what it kept: another Account would answer, or the same one now stands for another service, and it is `queue-held`; it has tools only if it had them then; its mode is the strictest of the one read then and those of the session since (ADR-0163, decision 2). A user who chooses another Account while it waits finds it held, and sends it themselves.
6. **It waits at most 30 minutes, then it is held.** A run has 30 minutes itself, and a request for a yes that nobody answers is a no after 30 more. Past that nobody can be assumed to be there. Nothing counts down: the age is looked at once, when its page learns that the answer ended.
7. **It lives where it was submitted**: in the memory of that page, or in the waiting command. The bridge and the web Panel's server, which run for days, never hold one and never release one. What is on disk, `<state>/sidechat/drafts/<chat>.next.json`, is a draft of it (ADR-0165, decision 8) with its id and what sideby read for it (decision 5). Nothing reads that file in order to send: it is read to show the words again, and to judge a request that a page makes for it. It goes when its question is taken, with its side chat, and 30 days after its last change. A page that finds one shows it held.
8. **Its words are never only in a page.** The box keeps them until sideby has answered that it keeps the question; only then does the card appear and the box empty, and only a box that nobody touched since. Edit puts them back into the box, and what sideby kept of the card goes only once sideby has answered a save of the box that was asked for after Edit, or the box was sent. That save takes the place of an empty box or one with the same words only: other words there are another page's, and stay, and so does what sideby kept of the card. A card leaves a page by itself in two cases only: sideby took that card's own request, or a turn carries its id. Words that read the same say nothing. Where that leaves a doubt, the words stand twice rather than nowhere.
9. **It is not a retry.** A question that was taken and then failed is a turn like any other. One that was refused was not asked.
10. **From the command line** `sideby sidechat ask --chat <chat> --wait` waits in the command that was given: it looks at a local file twice a second, starts no model turn, and ends with the command. It reads who would answer when it is given, and asks for that Account only. Without `--wait`, asking a busy side chat is refused as before.

## Considered

- **A queue in sideby's state that the bridge empties.** It would work with the panel closed, and would start a Host, perhaps one with tools, for a page that is gone, hours after the question.
- **Send after a failure too.** The next question would fail for the same reason, or build on an answer that is not there.
- **Go on by itself after a reload when the answer is still running.** One press is the price of a rule without exceptions.
- **Several questions, order by drag, send all.** Each is a model run on an answer nobody has read yet.
- **Turn Stop into Send while the box holds words, as Orca Chat does.** A user who means to stop would send. Stop stays what it is, and a second button stands beside it.
- **Put a held question back into the box.** The box may hold other words by then, and a question that arrives there by itself could be sent by the Enter the user is just pressing.
- **Let a question wait behind one that is still on its way to sideby.** It could name no turn, and would have no file before that question was taken.
- **Let it follow the Account that stands under the box when the answer ends.** A choice made for the next question would silently redirect one that was given already, to another login with its own permissions.
- **Take the mode and who answers from the page that sends it.** A page shows what it read last, which can be older than the session's mode. Only a reading by sideby, at the moment the question is given, says what its user could have seen.
- **Make the card at once and keep it in the background.** For a moment, or for good when the save fails, the page would hold the only copy; a reload then loses the words.
- **Tell by its words that a question was asked.** An earlier turn, or another page's question, can read the same.

## Consequences

- A question that waits is not sent when its page is closed. The user finds it held and presses once.
- A panel that was hidden when the answer ended learns of it when it is shown again. The question goes then, if that is within the 30 minutes.
- For the moment in which a question is on its way to sideby, and after Stop was pressed, Enter does what it did before: the words stay in the box.
- The card appears when sideby has answered, not at the key press. An answer that ends in between leaves it held, and one press sends it.
- A stale page can show a card that was sent, edited or removed elsewhere. Sending it there asks it once at most, because its id is spent with the turn.
- Two pages with the same side chat share its one saved box, as before this decision (ADR-0165): when one page sends or queues its words, the saved copy of what the other page holds in its box can go with them. Those words still stand in that page, and are lost only if it is reloaded before they change again.
- A mode that the session was given in the moment between the key press and sideby's first reading, and kept, cannot be told from the one it had. Where the page shows the mode, that holds the question; a command has no page.
- When the user widened the mode and the page has not read it since, the question is held once, and one press sends it. The page then reads it anew.
- Each waiting question is one more model run, started without a second look at the answer before it. One question at a time keeps that to one.
- On 2026-12-31 this is in the Orca plugin, the command line and the shipped skill. The web Panel's side chat has no waiting question: there Enter during an answer keeps the words in the box, as before.

## Revisit when

A Host keeps one process for a whole side chat, so that a follow-up can join a running turn, or users ask for more than one waiting question.
