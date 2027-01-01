# ADR-0157: Auto Handoff in an Orca Claude Chat

Date: 2026-12-28 · Status: accepted

Amends ADR-0010 (Auto Handoff acts only on interactive sessions in a terminal) for one kind of run.

## Context

An Orca Chat runs `sideby run` over pipes. Auto Handoff left every run without a terminal alone, and every run that names its own `--settings`, which Orca always does. So a Chat that used up its Account stopped, while other Accounts had room, and nothing said why.

By default Orca itself waits (since 1.4.291 it can also switch accounts, see the note of 2026-12-29 below): it shows when the limit resets and sends "Continue where you left off" then. Its **Hand off to agent** is a manual step that opens a new Chat and leaves out the same AI. It judges the reset by the Account it believes the Chat uses, which is not the one sideby picked, so it can send that message early, again and again, into the used-up Account.

Tried with Orca 1.4.323 and Claude Code 2.1.358 on 2026-12-28, in an isolated Orca profile with a local stand-in for the API:

- Orca drops every message of the stream whose session id is not the Chat's, so the id has to stay.
- When the process has ended, the next message makes Orca start it again with `--resume=<id>`, also right after a limit.
- A Host in another Account that starts a new session with `--session-id=<the same id>` is accepted: replies show in the same Chat, no failure shows, and later messages resume it.
- Hooks run in stream-json mode, the status line command does not, and a prompt on the command line is ignored.

## Decision

1. An Orca Claude Chat takes part in Auto Handoff. sideby ends the used-up Host between two turns, marks the next Account, asks Orca to send the hand-over message to the same Chat, and exits. The `sideby run` Orca then starts reads the mark and starts the next Account, with the same session id.
2. The next Account starts from the Brief, as in a terminal. No session file is copied, read by another Account or written across Accounts.
3. It never waits for a reset, never leaves the Family, and never reads the Chat's stdin.
4. A Chat opened again in a used-up Account moves before it starts.

The rules are in spec §3.17, "Orca 的 Claude Chat".

## Considered

- Keeping sideby in place and starting the next Host behind the same pipes. It would have to repeat Orca's `initialize` and every later mode and model change, hold back messages and answer open permission requests, for every Chat, all the time.
- Opening a new Chat with `orca agent launch`. The title, the bot, the worker handle and queued messages stay with the old Chat, which Orca would continue at the reset: two sessions on one task.
- `--resume=<path of the other Account's transcript>`. It keeps the whole conversation, but the next Account then writes into the first one's folder and receives everything said there.
- Orca's own account switching. It moves the Account every Chat uses, and knows only accounts Orca manages.

## Consequences

- The Chat stays where it is, and shows the hand-over message as a message of its own.
- The next Account knows what the Brief says, not the whole conversation.
- Background tasks and subagents of the ended Host stop, as in a terminal.
- An orchestrator may be told that a worker hit its limit just before the worker goes on in the next Account.
- Orca Chats of other AIs are not covered.

## Note: the user may pick by hand (2027-01-01)

ADR-0174 lets the user give a Chat to another Claude Account at any time, also one the Handoff Rules would not take. Decisions 1, 2 and 4 stay, and it still never leaves the Family.

## Note: Orca's own account switching (2026-12-29)

Read in Orca's source (main at `8365254b`, 2026-12-28) and its release notes, not run. Since 1.4.291 Orca has **Switch accounts automatically**, off by default, one switch for Claude, Codex, Antigravity, OpenCode, Devin and Muse. After a limit was hit it selects the next account saved in Orca, for the whole computer, starts the same chat again there and sends its continue message. Its Claude accounts share one history folder, so the whole conversation goes along.

- It knows only accounts saved in Orca. With none saved for Claude, it never meets Auto Handoff.
- With some saved and its switch on, it may count a limit against an account the Chat did not use, change the selected account, and send a second message to a Chat sideby hands over. The Chat still runs in the Account sideby picked. This is inferred from both code bases, UNVERIFIED.
- So `sideby handoff status` (`orcaClaudeAccounts`) and the Panel's Auto Handoff page say so, while `auto` and `sameFamily` are on and Orca keeps Claude accounts. sideby asks Orca's own `orca account list --agent claude --json`, which starts no usage check. That does not tell whether the switch is on, and sideby does not read Orca's files for it, so the text says "if".
- Decision 2 stands: sideby does not share history between Accounts to carry the whole conversation. One Account would then read what was said in another.
