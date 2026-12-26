# ADR-0136: Send a follow-up skill to a session that waits, with one click

Date: 2026-12-25. Status: accepted; decision 2 (the Skills view only copies) is replaced by ADR-0139. Goes further than ADR-0039 item 4 and ADR-0103 (sideby does not type into another terminal). Shares its guards with ADR-0112 (`sessions restart`).

## Context

A list of skills to browse did not save the user time: they know their skills by name. What costs time is many sessions that finished and wait, each opened in turn to type the same line. A History Index shows which lines those are.

`sideby send` cannot carry such a line: the receiving AI gets it with a sender's line in front, as a quoted message or as mail, and does not run the skill.

## Decision

1. **A click submits.** A session that waits for its next prompt offers up to three skills on its row. Pressing one types the skill's call, one space and Enter into that session's own Orca terminal. The user named the session, the skill and the moment with that press, and the button's tooltip and accessible name say that it sends. Hover, focus and time never send, and sideby never sends one by itself.
2. **The Skills view only copies** (ADR-0135 decision 4). There the user looks for a skill, often to add words after it, and no session is named by the press.
3. **One implementation**, `core/skill-send.ts`, for every surface. The caller gives a skill name and sessions; the text comes from sideby's own list for that Account and folder.
4. **Checked twice.** Every rule in `docs/agents/host-directories.md` is checked when planning and again under the lock of that terminal right before the keys. The input box must be recognised and empty: otherwise Enter would submit what the user had half typed.
5. **Never twice.** Only an answer in which Orca says nothing was typed counts as not sent. Anything else unclear is `unconfirmed`: the row says to look at the session and does not offer a skill again for that reply. A skill that publishes or pushes does damage when it runs twice.
6. **What is offered.** The skills this user calls most after the first prompt of a session: the sum of `0.5 ^ (days since that session was last active / 30)` over the calls. A skill the hint file ties to the moment wins a tie and fills a free place, no more: when one went first, it pushed the user's most used one aside. Neither history nor a hint file means no buttons.
7. **Only proven Hosts.** Tried on 2026-12-25 with Orca 1.4.318 on macOS, each in a terminal of its own with a skill that answers a fixed word:

   | Host | The skill ran after one send | Refused with text in the input |
   |---|---|---|
   | Claude Code 2.1.356 | yes | yes |
   | Codex 0.180.0 | yes | yes |
   | Antigravity CLI 1.6.4 | yes | yes |
   | Grok Build 2.0.25 | yes | yes |
   | pi | not tried | not tried |

   pi is offered nothing until it is. The space after the call is needed: without it the completion menu of Codex took the Enter and the text stayed in the input.

## Limits

- Sessions in an Orca Chat or a terminal outside Orca have no button.
- A Host that changes how its input box looks makes sideby refuse until `box` in `families/skill-hosts.ts` knows the new one.
- Where Orca does not report that a turn began (a Codex session whose hooks the user did not trust), sideby reads the input once more: it is taken as sent only when the call has left it.
