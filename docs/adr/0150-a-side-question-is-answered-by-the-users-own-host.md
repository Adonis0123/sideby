# ADR-0150: A side question is answered by a headless run of the user's own Host, with no tools

Date: 2026-12-28. Status: accepted. Applies ADR-0001 and ADR-0027 to a run without a terminal; adds an exception to "asks a Host's CLI only for its Quota" (ADR-0025, ADR-0038, ADR-0048, ADR-0063).

## Context

While a session works for a long time, its user wants to ask what it is doing or why, without interrupting it. A Message (ADR-0040) lands in the session itself, after the current turn. The answer has to come from somewhere else, and sideby calls no model (ADR-0001).

Until now sideby started a Host without a terminal only to ask for its Quota, which starts no model turn, and for `sideby try`, one fixed request the user confirms.

Tried on macOS on 2026-12-28 with Claude Code 2.1.358, codex-cli 0.180.0, Grok Build 2.0.25 and Antigravity CLI 1.6.4, against sessions that were in the middle of a turn. First text / whole answer:

| Way | Host | Small record | 36,000 characters of record |
| --- | --- | --- | --- |
| Fresh run given an excerpt | Claude Code | 1.6 s / 3.3 s | 2.1 to 2.8 s / 4.6 s |
| | Codex | | 7.4 s / 8.5 s |
| | Grok Build | | 15 s / 34 s |
| | Antigravity CLI | | 34 s / 36 s |
| The Host's own fork of the session | Claude Code | 2.7 s / 4.1 s | not tried |

The fork left the record unchanged, but it cost about 12 times as much on the small record (corrected by ADR-0156: that fork's request did not begin like its session's, so nothing came from the prompt cache; one that does costs about the same as an excerpt), works only inside the session's own Account, speaks as the main agent, and said the command still running had been interrupted.

What "read-only" lets the answerer do, asked to read a file outside its folder, write a file and run a command:

| Host and options | Reads outside its folder | Writes | Runs a command |
| --- | --- | --- | --- |
| Claude Code `--restricted --tools "Read,Grep,Glob"` | refused | no tool | no tool |
| Claude Code `--restricted --tools ""` | no tool | no tool | no tool |
| Codex `-s read-only` | **yes** | refused | refused |
| Codex, tool features off, `mcp_servers={}` | **yes**, through a configured MCP server | refused | refused |
| Codex, tool features off, `--ignore-user-config` | no tool | refused | no tool |
| Grok Build, plan mode, read tools (also `--sandbox strict`) | **yes** (the file was in a temporary folder) | no tool | no tool |
| Grok Build, every tool class denied | refused | no tool | no tool |
| Antigravity CLI, plan mode and `permissions.deny` in `--settings` | refused | refused | refused |

Through `sideby sidechat ask`, about sessions in the middle of a turn, small record, effort `low`, first text / whole answer: Claude Code 2.3 to 3.3 s / 4.4 to 5.0 s, Codex 5.5 to 6.3 s / 6.8 to 8.0 s, Grok Build 14 to 16 s / 36 to 39 s, Antigravity CLI 13 to 16 s / 25 to 52 s. With Antigravity CLI's own default effort one question had no answer after 5 minutes.

What the user added to a Host for their sessions (hooks, plugins, MCP servers, skills, instructions) must not act in a side run:

| Host | Switched off | Stays on |
| --- | --- | --- |
| Claude Code | hooks, plugins, MCP servers, skills and instructions (`--safe-mode --restricted --strict-mcp-config --disable-slash-commands`) | policy an organization sets (not tried) |
| Codex | everything in the user's config and rules, hooks, plugins, apps (`--ignore-user-config --ignore-rules --disable …`) | policy an organization sets (not tried) |
| Grok Build 2.0.25 | what it reads from other tools' folders (`GROK_CLAUDE_*_ENABLED`, `GROK_CURSOR_*_ENABLED`), managed MCP servers; MCP and all other tools denied | hooks in `~/.grok/hooks`: folder trust holds them back only in the terminal UI, and there is no switch for one run |
| Antigravity CLI 1.6.4 | MCP tools, denied by permission rules | hooks, plugins and rules: `--settings` accepts no key for them |

A hook that runs when a turn ends can make a Host write its answer a second time. Both Hosts mark where a message ends, so the last message is the answer and it takes the place of the one before.

Asked through `sideby sidechat ask` itself to do the same three things, none of the four Hosts read, wrote or ran anything.

So on two of four Hosts read-only still reaches the files that hold a login.

## Decision

1. **A question the user asks starts one headless run of one of their own Hosts**, prepared like `sideby run` (Account selection, Hijack Variables, Secret File, `launch.before`, Network Guard). The Host sends the request with its own login. sideby reads no credential for it.
2. **It runs only for a question the user just asked**: never from a hook, a timer, the Menu Bar Item, Auto Handoff or Unattended Mode, and nothing retries it.
3. **The answerer has no tools.** sideby reads the record and puts an excerpt in the prompt, with older entries that match the question's words. The record holds text from web pages and tool output, so an answerer that can only write cannot be turned against the user, and it is as safe on every Host. It runs in an empty folder of sideby's own and gets no path of the record.
4. **The Account's configured arguments are left out**, except the model and effort they name: they often hold a permission bypass, which config `ask.permissions` may keep for AI Tasks but never for a side question.
5. **Question and excerpt go through stdin or a mode-600 file in sideby's state folder**, removed after the run. Never on a command line.
6. **A Host answers only with options that were seen to take every tool away.** Codex needs `--ignore-user-config` for that, which would send an API Account's key to the wrong address, so Codex API Accounts cannot answer. pi and plugin Families cannot answer yet. Any session sideby can read can be asked about.
7. **The Account is picked as an AI Task picks it, inside the session's own Family first**, because another Family means another vendor sees the record. The user can change it, and that choice is remembered in sideby's state folder.
8. **Side runs are not Sessions of the user**: Live Sessions, Session History and the count behind Room per Session leave them out, by their working directory. They are not saved where the Host can do that (Claude Code `--no-session-persistence`, Codex `--ephemeral`).
9. **The models a Host offers come from the Host** (`codex debug models`, `grok models`, `agy models`), asked when a model picker opens and kept in memory for 10 minutes. None starts a model turn. Claude Code has no such command, so its aliases are listed.
10. **What sideby cannot read is unknown, not absent.** The chat file names the process that answers, so an unreadable file never makes a running answer look ended. While a chat's state is unknown, sideby starts no Host for it, writes nothing over it and does not prune it. The last look for a stop or a removal and the start of the Host happen under the chat's lock.

## Considered

- **Let the answerer search the record or the project itself.** Only Claude Code could be confined to a folder, a session's folder holds the records of other sessions, and each search is another model turn.
- **The Host's own fork.** See above, and ADR-0156, which now uses it inside the session's own Account; across Accounts it would need the record in another Account's folder, which sideby never does (ADR-0007).
- **A process that outlives its caller.** The bridge and the Panel already run for days, so the process that asks also writes the answer.

## Consequences

- One question costs one model call of the answering Account: about 20,000 to 25,000 input tokens for 36,000 characters on Claude Code and Codex, more on Hosts that add their own instructions.
- The answer rests on the excerpt. A question about something neither recent nor matched by its words gets "the record I was given does not say".
- The Host writes its own files in the answering Account as at any start; Grok Build and Antigravity CLI also keep the run.
- Codex gives its answer in whole messages, not word by word.

## Revisit when

Grok Build or Antigravity CLI can start one run without the user's hooks, a Host gives a read-only mode confined to named folders, or Codex can turn its MCP servers off and keep its provider.

## Amended 2026-12-28, after the reviews

- **Who answers, unasked**: only an Account of the service that already sees the session (subscription Accounts of one Family are one service; each API Account is its own). When none can answer, the user chooses and is told which company will see the excerpt.
- **Stop names the turn the user sees**; a turn that already changed is left alone.
- Version 1 sends nothing from a side chat to a session; bringing an answer back is left for a later decision of its own (ADR-0155: the session takes it).
- **A bound is on the bytes read, and a cut is never whole.** A record is read in its last 8 MB and first 2 MB; one only a plugin can read is refused over 8 MB. An answer over 200,000 characters keeps its beginning and ends as failed (`answer-cut`).
- **Decision 3 has one exception** (ADR-0156): a fork of a Claude Code session keeps its tools declared, and every call is refused.
- **Skills stay switched off, and one can still be chosen** (ADR-0165, 2026-12-30): the user may name a skill for one question, and sideby puts the text of its `SKILL.md` into that question. The Host loads none.
- **Decision 9 now holds for Claude Code too** (ADR-0165): it lists its models when asked over stdin; the aliases are what is left when it does not answer.
- **Decision 2, a question can wait** (ADR-0171, 2026-12-31): one the user submitted while the answer before it was still written goes once that answer ended whole, from the page or command it was given to. It is still the user's own question, and nothing retries it.

## Amended 2026-12-31: a Chat in front whose program has ended

Orca stops the program of a Chat that sat idle (after 30 minutes by default) and keeps the Chat open. The Side chat tab knew only running sessions in front, so it then opened the last session it had been used for, another conversation, without a word.

What names the session, read in Orca's source and seen with Orca 1.4.328 on 2026-12-31: for a stopped Chat `session.tabs.list` still gives `isActive`, the agent and `sessionId`. That is Orca's own id of the Chat, not the Host's: Claude Code's id is a hash of it, and another one after each `/clear`. For a terminal in which Claude Code 2.1.358 had run and exited, Orca at first still said `agentType`, a little later no longer, and kept the Host's id in `agentStatus.providerSession`.

1. **The side chat is about the ended session when its id names one.** The worker looks among the sessions it saw running since it started (500 at most), by the Host's id or Orca's, and only when none runs there. It counts when it is, and at every listing was, the only one with that id, in one Account, of the AI Orca names, and sideby was sure of it. A terminal's id is only looked for among the Hosts' ids. Where Orca names an AI the running sessions are listed anew first, about 110 ms, because it may run again by now, also in another Account. Never by title, folder, terminal or time.
2. **Otherwise the user is told.** Where the tab is an AI's (a Chat, or a terminal in which Orca names an agent) and no session is certain, the worker answers `unsure`. The last session still opens, as fast as before (ADR-0129), with a line above it that says which session this is about and offers the list. With no last session the list opens and says how to make the session known. A terminal that names no agent, a file or no tab: the last session opens without a line, as before.
3. **The line follows the next look.** When the user comes back to the panel with another tab in front, a line that is there goes or changes with it; none comes up at that moment only to say that nothing is known.
4. **No new request, program, timer or look at the front.**

What stays unknown: after Orca or the plugin restarts, a Chat that has not run since, because the worker's memory is empty; a Chat that had several sessions, for example after `/clear`. Both get the line. `<state>/sessions/closed.json` keeps which Chat a session ran in and could answer the first; that needs a new bridge method and is left for when the line proves a nuisance.

Considered: always opening the list when unsure. An AI that sideby does not list would get it at every open, in place of the last side chat.
