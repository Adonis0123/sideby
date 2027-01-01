# ADR-0166: An Orca Chat gets its Account from the request Orca sends

Status: accepted (2026-12-30). Amends ADR-0096 §3 and ADR-0091.

## Context

`agy-shim` had to name an Account before `agy acp` started, so for a Chat with no binding it judged from signs whether the Chat was new: `orca agent show` and `orca agent read`, the setup snapshot, files in the Chat's slot, a record in Orca's database. Each sign had a case it read wrongly, and the answer to doubt was to refuse, so the Chat did not start. Examples: a Chat switched to Antigravity from another AI, which shows that AI's replies.

Orca says what it wants one step later, over ACP. Tried with Orca 1.4.327 and Antigravity CLI 1.6.6 on 2026-12-30: Orca sends `initialize`, then `session/new` for a Chat with no Antigravity conversation, or `session/resume` with the conversation's id. `agy acp` answers `initialize` in about 0.1 s, before any sign-in.

## Decision

1. **Only sideby's own state refuses a Chat**: a binding that cannot be read, or an Account that is off, gone or signed out. What Orca's CLI answers is a hint for the launch intent and the title, never a gate.
2. A bound Chat starts its Account directly, as before.
3. A Chat with no binding goes through a relay (`cli/agy-chat-relay.ts`). A first process under the likely Account answers the handshake. At `session/new` the Account is picked as before (launch intent, then the New Chat default). At `session/resume`, `session/load` or `session/fork` it is the Account whose folder holds that conversation, or `agy:main` when the Chat's own slot does. When that is another Account, the process is ended, a new one started and the handshake sent again.
4. The binding is written when Antigravity accepts the session, before Orca hears so. From then on every byte passes through.
5. A Chat whose conversation Antigravity will not open keeps that conversation's Account for the new one Orca then asks for. A full Quota by sideby's cached reading does not refuse a new Chat either: Antigravity says so itself.
6. A conversation no Account holds is passed on: Antigravity refuses it, and Orca then asks for a new one.
7. `sideby orca rebind <chat> <auto|account>` and **Use another account** in the Orca sidebar are the way out where point 1 refuses. The new Account starts a fresh conversation. (2027-01-01: Orca 1.4.328 gives it the earlier one by itself, and ADR-0174 lets any Chat change its Account.)
8. **What a launch asked for lives until a session is accepted.** Its Account and the AI Task mark are kept under a hash of the Chat's id (`<state>/orca-chat/choices/`, `core/orca-chat-choice.ts`), written by the launcher as soon as Orca names the Chat, or by the shim before it takes a launch intent. The shim's guess never replaces the launcher's word. A first start that failed is tried again as it was asked, however much later; the file goes when the binding is written. A file that cannot be read or saved stops the Chat and names `rebind`, because it may be an AI Task; so does an Account that was removed and made again under its name.
9. **Two launches are never mixed up.** An intent holds hashes of its prompt's first 120, 240, 480… characters, and the longest beginning that fits decides, because Orca cuts the middle out of a long prompt (only what stands before its mark is compared). Where several launches still fit equally well, the shim waits up to 2 s for the launcher's file and takes no intent: the Chat gets the Account only when all of them ask for the same one, and starts without the user's dangerous flags if one is an AI Task.
10. **`agy:main` counts as signed out when Orca says so** (`chatAgySignedOut`): every automatic choice passes over it while another Account can start, and its Chats then offer **Use another account**. Not tried with a real signed-out `agy:main`: Orca may refuse a Chat before it starts `agy` at all, and then only signing in helps.

## Consequences

- The relay reads Orca's ACP stream until the session is accepted. It looks at a request's method, id, `sessionId` and `cwd`, keeps only the handshake lines for the restart, and logs none of it.
- Orca's database is not read.
- Still able to change under us: Orca finding `agy` through PATH, the shape of the slot arguments, the folders Antigravity keeps conversations in. A miss there starts the Chat under the default Account or with a fresh conversation.
- Orca's own account switching (`selectedAccountId`) still pauses sideby's routing (ADR-0096 §1).

## Considered

- **More signs, or Orca's database**: each covers one case, and the database is private to Orca.
- **Always starting under `agy:main` when unsure**: silently leaves an extra Account's conversation behind and binds the Chat to the wrong Account.
- **The proxy for the process Orca shares between Chats** (`cli/agy-acp-proxy.ts`): it renumbers every message for many sessions; one Chat needs one process and unchanged lines.
