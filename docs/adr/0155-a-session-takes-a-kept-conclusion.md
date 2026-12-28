# ADR-0155: A session takes what a side chat concluded; sideby never sends it

Date: 2026-12-28. Status: accepted. Adds to ADR-0150, whose first version left bringing an answer back open.

## Context

A side chat often ends with something the session should know. ADR-0150 shipped without a way to hand it over: sideby writing the answers into the session as a Message could deliver them twice. A message that a Host may or may not have received cannot be sent again safely, and every way to confirm it (a receipt, a second look at the record, a request id) left a case in which it arrived twice or was lost without a word.

The words can travel the other way. An agent runs commands all day, and a command that reads a file has no delivery to be unsure about.

## Decision

1. **The session takes it.** The user keeps a conclusion of a side chat: the answers they pick, joined into a text they can edit first. `sideby sidechat take` prints it. sideby sends nothing to a session or a terminal, adds no hook, and writes to no Host folder and no settings file.
2. **The user carries one short line** to the session, in words they would type anyway, with the command in it. The shipped skill knows the request without the line.
3. **A side chat has one kept conclusion, and it is part of the side chat's own file.** Saving again replaces it. So it is written, read and removed under the lock and by the atomic writer that file already has, it goes when the side chat goes, and no second file can disagree with it.
4. **Its state is one field: saved, then taken**, with the time, and the session when the environment of the command names one. Reading and marking happen in one hold of the lock: of two readers at the same moment one gets the text, the other the short answer "already taken at …". `--again` gives the text once more and leaves the first time as it was.
5. **Taking may be repeated; losing is not possible.** When the reader dies after the mark and before the agent saw the text, the text is still there, and the short answer says how to get it.
   When several conclusions wait, each is read and marked by itself. What one gave is always in the answer; one that could not be read (another process holds its side chat) is listed beside it as not read, with the command that gets it, and is still unmarked.
6. **The text says what it is**: a conclusion from a side question, to consider, not an instruction, and files change only when the user asks for it.
7. **Whose conclusion it is, is the Account and the session id together.** A record copied to another Account keeps its id. When the command cannot tell its Account and conclusions about that id were kept in several, nothing is taken, and the error lists the side chats to choose from.
8. **What is shown is what is saved, and only words the user can see count.** Text given to `keep` that is empty, blank or too long is refused, in the preview too, and the kept conclusion stays; only text left out means the last answer. In a panel the field the user edits is what is saved.
9. **Only who read the kept conclusion can replace or delete it.** The core counts its changes (`keptRev`: saved, taken, deleted). Saving, deleting, and deleting the side chat with it name the count the caller read; any other count, or none while one is kept, is refused with `kept-changed`, compared under the lock that writes. So a second window, a late answer or a read that failed cannot put an older conclusion back or lose a newer one, whichever client it comes from. A panel that asks before it deletes names the count it held when it asked, not the one it holds at the yes. A list without the text gives the count too, but a client that has only that has not read the conclusion, and reads it first.
10. **Cleaning up spares it.** A side chat with a conclusion nobody has taken is not dropped by the limits on how many are kept.

## Considered

- **Sending it as a Message (ADR-0040).** See above.
- **A hook that adds it to the user's next prompt.** It would change a settings file of every Account, run on every prompt, and put text into a prompt the user did not see there.
- **A file per conclusion.** Two files, two locks and an order between them, for a state that belongs to the side chat.
- **Guards in each panel** (when was it saved, when was it asked for). Each client has to get every order of answers right, and a second client is not covered.
- **The word handoff.** It means Auto Handoff here (ADR-0010).

## Consequences

- One paste by the user, or one sentence to the agent.
- Any session can take a conclusion, also one of another tool; the side chat then names the one that did.
- An agent that takes a conclusion spends its tokens on it, so a conclusion has at most 20,000 characters.

## Revisit when

A Host offers a way to add text to a running session that reports exactly once whether it arrived.
