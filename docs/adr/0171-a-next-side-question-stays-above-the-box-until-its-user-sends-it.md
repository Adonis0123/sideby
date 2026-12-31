# ADR-0171: A next side question stays above the box until its user sends it

Date: 2026-12-31. Status: accepted. Adds to ADR-0165 (decision 8).

## Context

A user who thinks of the next question while an answer is written has to hold it in the box: Enter only says that the answer is not done, and the box is not free for anything else. Orca Chat 1.4.323 queues follow-ups, shows them as cards above the box, and sends them when the turn ends.

A side question is a headless run started for one question, maybe with the session's tools. ADR-0150 says a run starts "only for a question the user just asked". A first version of this feature sent the question by itself once the answer before it had ended whole. That needs an answer to: was a stop taken a moment before, did the page or sideby see it, is it still the same Account, service, tools and permission mode as when the user pressed Enter, and what if any of these cannot be read. Four reviews each found an order of events in which it went although it should not.

## Decision

1. **Enter keeps the question, and its user sends it.** While an answer is written, Enter or **Ask next** puts the question on a card above the box. The card has Send, Edit and Remove. Send can be pressed once no answer is being written. Nothing else sends it: not the end of the answer, a reload, a hook, a timer or another feature. The Invariant on side questions stays as it was.
2. **When it is sent, it is any other question asked at that moment**: the Account, model, tools and permission mode that hold then, as they stand under the box. Nothing is remembered of them from when it was kept.
3. **It is asked once.** Its page gives it an id when it is kept. The turn that is asked carries that id (`turn.queued`), and sideby refuses an id that a turn of the side chat carries (`asked-already`), judged under the side chat's lock. So two pages with the same card, or a request sent twice, start one run.
4. **sideby keeps one for a side chat**, in `<state>/sidechat/drafts/<chat>.next.json`: beside the box's draft, with its folder, lock, permissions and age. Another one, from whichever page, is refused (`queue-full`) and stays in the box, with the reason. It goes when it is asked, edited or removed, with its side chat, and 30 days after its last change. A file it names stays while it is there, whichever box that file is taken out of.
5. **Its words are never only in a page.** The box keeps them until sideby has answered that it keeps the question; only then does the card appear and the box empty, and only a box that nobody touched since. Edit puts them back into an empty box, and what sideby kept of the card goes only once it has answered that it keeps that box, or the box was sent. A card leaves a page by itself in two cases only: sideby took that card's own request, or a turn carries its id. Words that read the same say nothing. In doubt the words stand twice rather than nowhere.
6. **Words that move between box and card take no other words along.** The box a question came from is given up in the hold that keeps the question, and only when it holds just these words. A box that gets the words of a card back is written only where no other words are; otherwise what is there stays, and so does the kept question. Until sideby has such a box, emptying or sending it takes nothing away.
7. **The card shows from the start what can be done.** Send stands on it disabled while an answer is written, so nothing moves when the answer ends. The focus never goes to it by itself: an Enter on its way down would send.

## Considered

- **Send it by itself when the answer ends, as Orca Chat does.** One press less. But a run that may use tools would start without its user looking, and each condition that has to hold is one more thing that can be stale or unreadable at that moment. One press answers all of them.
- **Send the card with Enter in an empty box.** The Enter that was meant for the box a moment earlier would send it.
- **Several questions, order by drag, send all.** Each is a model run on an answer nobody has read yet.
- **Turn Stop into Send while the box holds words, as Orca Chat does.** A user who means to stop would send. Stop stays what it is, and a second button stands beside it.
- **Make the card at once and keep it in the background.** For a moment, or for good when the save fails, the page would hold the only copy.
- **Tell by its words that a question was asked.** An earlier turn, or another page's question, can read the same.
- **A command that waits for the answer and then asks.** It would send by itself. `sideby sidechat ask --chat <chat>` asks once the answer is there, and says `busy` before.

## Consequences

- A kept question costs its user one press after the answer.
- The card appears when sideby has answered, not at the key press. An answer that ends in between changes nothing.
- For the moment in which a question is on its way to sideby, and after Stop was pressed, Enter does what it did before: the words stay in the box.
- A stale page can show a card that was edited or removed elsewhere. Its user can still send it there, once.
- Two pages with the same side chat share its one saved box, as before (ADR-0165): what a user types in one takes the place of what the other saved.
- On 2026-12-31 this is in the Orca plugin only. The web Panel's side chat keeps the words in the box during an answer. The command line needs nothing new: a kept question is a draft, and a command has none.

## Revisit when

A Host keeps one process for a whole side chat, so that a follow-up can join a running turn, or users ask for a question to go by itself.
