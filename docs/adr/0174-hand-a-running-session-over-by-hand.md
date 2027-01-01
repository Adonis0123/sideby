# ADR-0174: The user hands a running session over from outside it

Date: 2027-01-01 · Status: accepted. Amends ADR-0157 (who may take over a Chat when the user picks), ADR-0166 §7 (what the new Account gets) and ADR-0039 §5 (the mod only showed things).

## Context

Auto Handoff moves a session when its Quota runs out, and `sideby handoff ready` moves it from inside. A user who looks at a list of sessions had no way to say "give this one to that account": they had to open the session and ask its AI. An Orca Antigravity Chat offered another Account only when its own could not start at all, so a Chat at its limit waited for the reset.

Tried on 2027-01-01 with Claude Code 2.1.358, Codex 0.180.0, Grok Build 2.0.31 and Orca 1.4.328 (`orca serve`), with fake APIs and a fake `agy`:

| Tried | Result |
| --- | --- |
| `request.json` and a Message to an idle Claude or Codex session | It starts a turn, and the turn's `Stop` hands over |
| The same where Claude Code skips permission checks and `crossSessionInbound` is not `accept` | Claude Code holds the Message for the user's yes |
| `ready.json` while a turn runs | The Host ends in the middle of the turn |
| `request.json` in an idle session, with no Message | Nothing happens until the next turn |
| A new binding for an Antigravity Chat whose process runs | No effect until that process ends |
| The Chat's process ended, then a message | The new Account starts; Orca gives it the earlier conversation by itself |
| A message after the move, answered before the reset | Orca's own "continue" at the reset does not come |
| An Antigravity turn that ends at the limit | Orca lists no reply for it; `orca worktree ps` gives the turn the outcome `failure` |

## Decision

1. **One path for every place.** The Orca sidebar, the Panel, `/handover` in Claude Code and `sideby sessions handoff` ask `core/session-handoff.ts` for the plan and send it the pick. A surface decides nothing by itself.
2. **Only a request is written.** sideby leaves `request.json` in the session's own chain folder, after checking that the folder is inside sideby's state and belongs to the run in the Host's environment. The `sideby run` beside the session does the rest, as for a request made inside. Version 1 therefore takes sessions sideby started with Auto Handoff on.
3. **A running turn is never cut off.** A busy session hands over when its turn ends. `ready.json` is written only for an idle session that could not be asked, for one stopped at its limit, or when the user says not to wait and the session's own record shows that the last thing it was told is to write the Brief; any other turn goes on to its end. Where sideby cannot see whether a session works (Codex and Grok outside Orca; in Orca it asks Orca), the request waits for the end of a turn, also with `--now`. Just before the `sideby run` beside the session ends the Host, it looks once more: a turn or a question that came up since puts the request back. It looks at that Account's session only, and an answer that does not say ("unknown", or none yet) never counts as idle. What is left is the moment between that look and the signal and the end of the Host (up to about 0.1 s with Claude Code on a busy Mac, hit in 4 of 29 tries that aimed at it; what was typed then is lost), and for a Host that does not say what it does, the time sideby takes to pick the account. A turn that ends just before the request is written sends no Stop, so the `sideby run` beside the session looks itself while a request waits. A session at its limit that does not say what it does counts as stopped only while its record shows that it was told nothing since. A hook of the session that was in this terminal before says nothing about the one there now.
4. **The session writes the Brief**, asked once. When the Message is held or does not arrive, sideby puts the Brief together from the session's records. A Brief counts only for the request that asked for it: one written for a request taken back, or by the session before in the same terminal, is not handed over.
5. **The user may pick what the Handoff Rules would not**: an Account of the same AI, or of another organization. The list says the risk in one line under the pick; there is no second question. The same login, a used-up Quota and an expired sign-in stay refused, with the reason. "Automatic" keeps the Handoff Rules, those of the moment the session ends.
6. **An AI keeps the Handoff Rules, all of them.** When `sideby sessions handoff` is run by an AI, a pick Auto Handoff itself could not make (also a paid account, another AI or an account this task used up, where the rules say no) is refused, when it is asked and again when the session ends. The refusal names the reason and names the command for the user. `/handover` runs the same command from inside the session, where sideby cannot prove that the user clicked: any flag or token the button has, the AI in that session can use too. So what a forged click could do is bounded instead. In a terminal, a pick made there may be another account of the same AI or of another organization, and nothing else the rules refuse (a paid account, another AI, the order, an account used up). The countdown before the next account starts is then at least 5 seconds, also when it is set to 0, and only the keyboard can stop it. A Chat has no countdown, so there the rules hold as they are, and `/handover`, which can open no list in a Chat, names the place in the sidebar and a command.
7. **An Orca Antigravity Chat changes its Account in place**, without Auto Handoff and without a Brief: bind the new Account, end the Chat's own process (the first `agy` under Orca's launcher with the Chat's id in its environment; where that is not clear, nothing is changed), and when its last turn failed because the Quota is used up send "Continue where you left off.", the words Orca itself uses. Orca says that the turn failed; the Quota of the Account says why, and is asked once when the kept one is from before the limit. Words in an answer never count, nor does a Chat that either of Orca's lists shows at work again, or one whose Account sideby cannot tell. Otherwise nothing is sent, and the user's next message goes to the new Account. A Chat that works, waits for an answer or shares its process with others is left alone, and so is one whose process sideby cannot see for sure; this is looked at again before anything changes. When the process does not end, the binding is put back as it was, none if there was none, unless the user chose another Account meanwhile. Orca gives the new Account the earlier conversation, and the list says so. Only Orca's own `agy acp` launch of that Chat is ended, looked at again before every signal; an Account the user chose meanwhile stays.
8. **How far it got is a small file** in `<state>/handoff/asks/`, read by all surfaces; finished ones are shown for 10 minutes and deleted after a day. When the next Account's Host cannot start or ends right after it started, the row says so and gives the command that goes back, with the account and the folder.
9. **One request at a time.** The surfaces, the hooks and the `sideby run` change a request under one lock in the chain folder, and an outcome never goes back to an earlier state, so what was cancelled stays cancelled. A click says which session, run and request it was about; on an old list it changes nothing. A request ends with its session.

## Considered

- **Ending the session at once**: quick, but loses the turn and gives a poorer Brief.
- **A background `Stop` hook that wakes an idle session** (`asyncRewake`): works also where a Message is held. It needs one waiting process for each idle session, and Claude Code ignores it after 8 wakes in a row. Left for later; the Brief sideby puts together covers that case.
- **Waiting for a working Antigravity Chat**: nothing of sideby runs beside such a Chat, so something would have to wait in the background. The user is told to try again when the turn ends.
- **Sessions sideby did not start, and ended ones**: nothing beside them can start the next Account in the same terminal.
- **Orca Chats of Codex and Grok**: Orca's own "Hand off to agent" does this.

## Consequences

- Text typed in a terminal but not sent is lost when the session ends, as in any hand-over.
- A session started by an older sideby has to be restarted once.
- Moving between Accounts of one vendor can look like getting around a limit. sideby says so and the user decides.
- Seen with a fake `agy` only: what a real one does with the conversation Orca passes on.
