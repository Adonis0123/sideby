# ADR-0156: A side question may be answered by a fork of the whole conversation, with every tool refused

Date: 2026-12-28. Status: accepted. Amends ADR-0150, decision 3 and its rejection of the Host's own fork.

## Context

An excerpt (ADR-0150) answers what is recent or shares words with the question. For the rest the answer is "the record I was given does not say". A fork of the session has read all of it. ADR-0150 turned forks down because one cost about 12 times as much as an excerpt. That fork did not have the same request prefix as its session, so it read nothing from the prompt cache.

Tried with Claude Code 2.1.358 (and 2.1.356 where named) on macOS on 2026-12-28: an interactive session on Haiku with 54,927 tokens of context, in the middle of a turn, its Bash command still running. Each fork was `claude -p --resume <record file> --fork-session --no-session-persistence`, started in an empty folder.

| Fork | From the cache | Written to it | Cost, USD | First text / whole answer |
| --- | --- | --- | --- | --- |
| No setting sources, `dontAsk`, a hook that refuses every tool | 54,927 | 1,987 | 0.002 | (tried tools first) |
| The same, and deny rules with a scope (`Bash(:*)`, `Read(//**)`, …) | 55,206 | 1,668 | 0.001 | 1.9 s / 3.2 s |
| The same on 2.1.356 | 55,206 | 1,781 | 0.002 | |
| The same, another effort than the session | 55,206 | 1,620 | 0.001 | 1.6 s / 2.6 s |
| The same, another model (Sonnet) | 19,889 | 36,971 | 0.150 | 1.9 s / 2.9 s |
| The same, another Account of the same organization | 54,927 | 2,101 | 0.001 | 2.8 s / 3.8 s |
| Deny rules that name whole tools (`Bash(*)`, `Agent(*)`, …) | 0 | 54,197 | 0.012 | |
| `--tools ""` (a one-turn session started with `-p`) | 0 | 121,051 | 0.128 | 2.6 s in all |
| `--permission-mode plan` | 22,760 | 34,948 | 0.167 | |

What each does when asked to use tools:

| Way | Read a file outside | Write | Run a command | Others |
| --- | --- | --- | --- | --- |
| `--permission-mode plan` | **yes** | not tried by the model | **yes** (`cat`) | |
| `--max-turns 1` alone | the call is still carried out, and no answer is written | | | |
| Scoped deny rules and `dontAsk` | refused | refused | refused | not covered by a rule |
| The hook that refuses every tool | refused | refused | refused | a subagent, a web search, a skill, a tool search and a list of agents: all refused |

In every one of these runs the session's record had the same SHA-256 before and after. The fork added no record and no project folder to the Account. It wrote the files Claude Code writes at any start, which a run with an excerpt writes too (`.claude.json`, its backup, the policy files). A hook for the start of a session left an empty `session-env/<id>` folder, so sideby uses none.

Asked what is running, a fork finds a note in its copy that the command was interrupted. Told that this is about the copy only, it names the command correctly.

Codex 0.180.0: `codex exec fork --ephemeral` left the record and the list of threads unchanged. With the session's own tools it read a file outside its folder. With every tool off nothing could act, but 17,700 of 52,600 input tokens came from outside the cache for a conversation of one line; what a long one costs was not measured, and neither was a session in the middle of a turn.

## Decision

1. **Claude Code can answer a side question from a fork of the session.** The user's own Host opens the record itself and answers; sideby still reads no credential and calls no model.
2. **A fork is used only when all of this holds**, else the excerpt answers as before:
   - the answering Account is the session's own, a subscription, able to answer now, and the model is the session's own;
   - the version that wrote the record and the one about to run are both of a minor line this was tried with, at or after a tried version (`WHOLE_TRIED`: 2.1.356 and 2.1.358, so 2.1.356 and any later 2.1.x). What counts is all that the record and the program say of their version: anything after the three numbers (`2.1.360-dev`) is another build, and not accepted;
   - the session's last request is recent enough for its prompt cache, by the lifetime the record names, with a margin;
   - the last answer from a fork of this session, if there is one, showed that it read the cache. One that does not say what it read counts as one that paid.

   Version, model and lifetime are read from the newest request in the record alone. When it lacks one of them, no older request answers for it. All of this is looked at again after the launch is prepared, under the side chat's lock, right before the Host starts, with the program that launch names. When something lapsed, a question that says what its user saw (`expect.read`, as both panels do) is refused with what it would be now, and no Host starts; without that, as from the command line, the excerpt answers, with the same Account and model, and the answer says so: the stored question is changed to the excerpt under the lock before that Host starts, so what it wrote is kept when its process is gone. Never more than one Host is started.
3. **Every tool stays declared and is refused**, because taking one away loses the cache: a hook refuses each call, deny rules with a scope refuse reading, writing, running and fetching on their own, and nothing can be asked for (`dontAsk`). The user's settings, hooks, plugins and MCP servers are not loaded.
4. **sideby checks that the refusal is in place.** The hooks come in one file with one that reports when the question is taken up. When the first text comes without that report, or a tool gives a result that is not a refusal, sideby ends the run. Of a fork that did not answer to the end nothing is kept, whatever ended it (the user, the time, a limit, a sign-in, an answer too long, sideby closing or gone), also not what it had written; the question can be asked again from the excerpt, of the same Account and model.
5. **The answer says where it comes from**: from the whole conversation, or from its last part. The user can switch, and the choice is remembered.
6. **A follow-up is a new fork of the session as it is then**, with the side chat so far in the question. Nothing of a fork is kept in the Account.
7. **Codex, Grok Build and Antigravity CLI stay on the excerpt.**
8. **A later version of a tried minor line is accepted untried; another minor or major version is not.** Claude Code releases a patch version almost daily, so a list of exact versions would switch this off for most users most of the time. A patch version that no longer refuses the tools, or no longer reads the cache, shows it in the run itself: the hooks must report before the first text, a tool's result ends the run, and a low cache read sends the next question to the excerpt. A new minor or major version may change what those signs mean, so someone has to try it first.
9. **The Account folder stays as it is, as far as sideby and the session's record go**: sideby writes nothing there, and the record and the list of sessions do not change. Claude Code itself writes the files it writes at any start.

## Considered

- **Only `--permission-mode plan`.** It reads files and changes the request.
- **Exact versions only.** See decision 8.
- **Any version from the tried ones on.** What refuses the tools and what the output means are the Host's own behaviour; across a minor or major version nothing says that the signs decision 4 looks for are still the same.
- **Asking again from the excerpt when a fork fails.** ADR-0150 starts one run for one question; the user is offered the other way instead.

## Consequences

- One question costs about what one more step of the session costs: its context, read from the cache, in the session's own model.
- An organization's policy can switch hooks off; decision 4 then ends the run (not tried with such a policy).
- A new minor or major version of Claude Code goes back to the excerpt until someone tries it.
- When a patch version breaks this, one question per session fails, or costs its whole context, before the excerpt takes over.

## Revisit when

Claude Code gets a documented switch that refuses all tools and keeps them declared, or Codex can fork with its tools declared and refused.

## Amended 2026-12-30

- A question may carry the text of a skill the user chose (ADR-0165). It stands in the last message only; the arguments, the declared tools and the start of the request stay as they are, so decisions 3 and 4 hold unchanged. In decision 2, a fork that did not answer while it carried a skill does not count as the last answer of a fork; one that sideby ended under decision 4 always counts.
