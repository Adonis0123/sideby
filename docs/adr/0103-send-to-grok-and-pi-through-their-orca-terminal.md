# ADR-0103: `sideby send` reaches Grok Build and pi through the Orca terminal they run in

Date: 2026-12-03 · Status: accepted

Amends ADR-0040 (Message delivery channels) and ADR-0088 (Orca Chat delivery).

## Context

Grok Build and pi have no channel into a running session, so `sideby send` to one always answered `paste-needed`. Orchestrators now often run them in Orca terminals, and `sideby sessions --json` already names that terminal (`orcaTerminal`, ADR-0101).

Orca CLI 1.4.287 (2026-12-03) takes a terminal handle as a recipient: `orca orchestration send --to term_<uuid> --from <sender> --body-file <file> --json`. Read from the code Orca ships, not from a live send (the work that added this could not message other sessions):

- The message waits in the terminal's mailbox. Orca tells the agent there to run `orca orchestration check` once that agent is settled at its prompt; it never types while the agent is busy or another program runs. Orca has status hooks for both Grok Build and pi, which is how it knows the agent is at its prompt.
- When Orca cannot tell the agent yet, the answer is still `ok: true`, with `warnings: [{ code: "recipient_delivery_held", recipient, message }]`. `message` says what the delivery waits on: a prompt that needs a person, text typed but not sent, a terminal still restoring, or an agent Orca cannot yet verify.
- Without a sender identity Orca borrows an unrelated terminal or refuses (ADR-0088).

Which `--type` wakes the agent: Orca CLI 1.4.287's `orca orchestration send --help` says "Status never wakes … to make one act, or to pass on your owner's decision or an instruction, send a question or handoff", and adds that only "between a worker and its coordinator, every send wakes the other, status included". A sideby Message to a plain Grok or pi terminal is neither, so it goes as a `handoff`. Verified live (Orca CLI 1.4.287, Grok Build 1.0.98, 2026-12-03): a `--type handoff` send to an idle Grok Build terminal woke it; Orca typed `You have 1 orchestration message. Run \`orca orchestration check --terminal <handle>\`.` into its prompt, Grok ran that command, read the body and answered it. pi was not tried: by Orca's behaviour it should get the same typed notice (UNVERIFIED).

## Decision

1. Grok Build and pi get one shared deliverer (`families/orca-terminal.ts`). It sends through Orca only when all of these hold; otherwise the answer is `paste-needed`, as before:
   - the target's own process names `ORCA_TERMINAL_HANDLE`, and it is not an Orca Chat (`ORCA_STRUCTURED_SESSION=1`);
   - no other listed session's process names the same handle (a Host started inside another agent's terminal inherits its handle);
   - the process still runs, and its start time is the one listed;
   - Orca still lists the handle;
   - the sender is a verified Orca terminal or Chat (the ADR-0088 rule, now shared in `families/orca-sender.ts`), and it is not the target's own terminal.
2. The command is `orca orchestration send --to <handle> --from <sender> --type handoff --subject "sideby message <id> …" --body-file <file> --json --full`, run without a shell under the ADR-0088 timeout. The body file is the standard delivered text in a mode-600 file under `<state>/orca-send/`, removed when the command ends; the Message itself stays in `<state>/messages/`. sideby never types into the terminal itself (`orca terminal send`, ADR-0039 item 4).
3. Outcomes follow ADR-0088: `ok: true` is `delivered`; a held delivery keeps `recipient_delivery_held` and Orca's own `message` (one line, at most 300 characters) in `note`, and stays `delivered`, because Orca delivers it later and a paste would deliver it twice (ADR-0065); a refusal that proves nothing entered Orca is `paste-needed`; a timeout or unclear answer after the send started is `unknown`. This also adds Orca's `message` to the held note of an Antigravity Orca Chat.
4. Outside an Orca terminal, the note stays "Grok Build cannot receive messages directly yet" (pi likewise).

Options considered:

- Typing the line into the terminal with `orca terminal send`. Rejected: it can land in a prompt or half-typed text, and ADR-0039 item 4 forbids typing into another session.
- Sending with `--type status`, as ADR-0088 does for an Orca Chat. Rejected: Orca's help says status never wakes a plain terminal's agent, so the Message would wait unread while sideby reports it `delivered`.
- Sending with `--type question`. Rejected: Orca then expects an answer by mail, and a sideby Message asks for none; `handoff` is Orca's type for passing on an instruction.
- Delivering when the handle is shared with another session. Rejected: Orca's mailbox belongs to the terminal, so the wrong agent could read it.

## Consequences

- `sideby send` and the Panel's send (which still pastes, since it has no Orca sender) need no new option; the skill's `references/sessions.md` says when Grok and pi get `delivered`.
- Read receipts work as before: Grok and pi sessions turn `read` when the Message id shows in their record.
