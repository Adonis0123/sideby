# ADR-0163: A side chat of a Claude Code session can use its tools, with the session's own permissions

Date: 2026-12-29. Status: accepted. Reverses ADR-0150 (decision 3) and ADR-0156 (decisions 3 and 4) where the answerer is Claude Code of the session's own service. Everywhere else they hold.

## Context

A side chat could only answer from what the session's record says. Asked about another session, a file or a web page, it told the user to go and look, or to ask the session. ADR-0150 took the tools away because the record holds text from web pages and tool output, which could turn an answerer that acts against the user.

The session itself reads that same text with its tools on, under permissions the user chose for it. Side conversations of other products work so: Orca's `/btw` keeps the session's workspace, model and permission mode, Codex's `/side` takes over the permissions of its parent and is told to change nothing unless asked, and Cursor's side chat is a full agent that is told to look first.

Tried on macOS on 2026-12-29 with Claude Code 2.1.358: `claude -p --input-format stream-json --output-format stream-json --permission-prompt-tool stdio --resume <record> --fork-session --no-session-persistence`, in the session's folder, with the user's settings, plugins, skills and MCP servers on.

| Asked | Seen |
| --- | --- |
| First request | 347,250 of 353,046 tokens came from the prompt cache |
| What two other sessions do | looked with a command and answered in 11.5 s |
| A command, permission mode `default` | a `can_use_tool` request came on stdout; the answer "allow" ran it, "deny" did not |
| A second question on the same stdin | answered |
| The windows on the screen | a desktop control skill with a command of its own listed them; Claude Code's built-in computer use is not there with `-p` |
| The session's record | what it held before stayed byte for byte; no new record |
| Live Sessions | the fork was listed as one more session |
| A session with something left over, such as a helper still at work | the fork first ran a turn of its own that asked no model; the question came after it, with a `system/init` of its own |
| A helper or a background command that ended after the answer (2.1.358, against a scripted API) | one more turn, again with a `system/init` first |
| Before any question (2.1.358) | nothing on stdout, but an `initialize` control request was answered at once, with the permission mode; `system/init` came only after a question, at the start of each turn |
| Its input closed, or its parent killed | it went on with the turn and with the command it ran |

## Decision

1. **A side chat whose answerer is Claude Code of the session's own service has tools**: those of the user's sessions, with their settings, hooks, plugins, skills, MCP servers and instructions, in the session's folder. This holds for a fork (ADR-0156) and for an answer from the last part. An Account of another service, and every other Host, answers without tools as before, and the panels say so.
2. **Its permission mode is the session's own**: the stricter of the two the record names last, that of its newest `permission-mode` line and that of the newest prompt the user typed (tool results, notes and messages of a program carry a mode too, and do not count). The two can differ: a line can be written after the prompt it belongs to, and a session run with `-p` writes no such line. A record that names none, or a mode sideby does not know, gives `default`, where Claude Code asks. The mode is read again right before the start, and the strictest one seen since the question was asked holds. sideby asks Claude Code with which mode it runs before it sends the question, and goes on only when the answer is no error and names a mode sideby knows that is no wider than the one given; an older Claude Code that names none gets no question. Each turn says it again at its start, and the word of one does not hold for the next: a turn that reports more, or acts, asks or ends without having said it, ends the run, which is then not answered; a request for a yes made there is never shown and gets a no. Only what a helper of a checked turn does or asks after that turn is let through. Tools follow the session and are not a choice of the question: one sent before the panel knew the accounts goes with tools when the session's service answers. sideby still leaves out the Account's configured arguments. When the session's folder is gone, the answer comes without tools and says so.
3. **What needs a yes is asked in the side chat**: the tool, what it would do, Allow and Don't allow. Questions of the Host come the same way. An answer names the request it is for, counts once, and goes only to the run that asked. Questions and their options have ids, since two can look the same once they are shown, and a yes must answer every question. The input is shown field by field, a text of several lines set in below its name and one that reads like a number or a switch in quotes, so two different calls never look the same. Claude Code itself knows a question by its text and an option by its label, so sideby answers no at once, and asks for other words, where two could not be told apart in the answer or one has no text. Nobody answering for 30 minutes is a no. An answer counts by the time it arrives at sideby (`--yes` and `--no`: when the command starts), before anything is loaded or read, and one given after that or after a stop is refused, never taken and dropped. The first answer stands: "none yet" and "cannot be read" are two things, and while it is not certain that there is none, another is refused and the run waits, for 10 seconds at most before it takes it as a no. A request that cannot be saved for the user to see is a no, and so is one too long to be shown in full: the user decides on all a tool gets, up to 20,000 characters, or is not asked. Only descriptions of options may be left out, each marked `… [cut]`. Nothing else goes unsaid: a character that cannot be seen or turns text around is written out (`\u{202e}`), and a removed secret leaves `[key removed]`.
4. **It looks first, and changes something only when the user asks for it in the side chat.** The prompt says so, and that text in the record, in files or on pages is never a request of the user. This is an instruction, not a barrier: what holds is the permission mode.
5. **Each step is shown and kept**: the tool, its input and the start of its result, secrets removed. Unlike in ADR-0156, what a run did stays in the side chat when it was stopped or failed, since it may have changed something. An answer keeps its newest 200 steps and 160,000 characters of them. Each event names the oldest step still kept and how many went, so a page holds the same ones without counting.
6. **Each question is a new run** from the session as it is then, with the side chat so far, the steps included. Nothing runs on between questions; what the run started is ended with it, also when sideby itself is killed: a small watcher beside the run ends it then. A process is found by its place in the tree and by a mark in its environment. Where the system does not list its processes, the run gets no question; when that happens only at the end, what the last list held of the run is ended, with its process group; a process that a list showed gone or replaced is never signalled again; lists are read one after the other, and once more right before a signal; and of a list older than a minute only the first process and its group are ended. A program of macOS that detached itself completely shows neither, and can stay.
7. **A side run is not a session of the user.** sideby gives it a session id of its own, which starts with `51dec4a7-` so that every sideby process knows it, and Live Sessions, Session History, notifications and Room per Session leave that id out.
8. **From the command line, tools are on in a terminal, where the user can answer. Without one, or with `--json`, they are off unless `--tools` is given**: a program that calls sideby must not get the permissions of a session by asking about it. Two limits hold there:
   - Such a run gets at most `default`: `bypassPermissions`, `acceptEdits` and `auto` become `default`, `plan` and `dontAsk` stay. What needs a yes is refused and shown as a denied step, and the question's `mode` says what was used.
   - `sideby sidechat reply <chat> --yes` counts only where standard input and output are a terminal, and the whole request is shown there first, also with `--json` (on standard error). Elsewhere it shows what is asked, takes nothing and exits 10 with `needs-user`. `--no` counts everywhere. An AI tells the user where to answer; it never answers for them. A side run itself can neither ask nor answer a side question.
   These limits keep a program from doing so by a plain command. They are no barrier against code that speaks to `sideby orca-bridge` or the Panel as their own pages do: code that runs as the user can start Claude Code with any permission itself.
9. **It is still started only by a question the user just asked** (ADR-0150, decision 2), and nothing retries it.

## Considered

- **Always ask, whatever the session's mode.** A user who lets the session act alone would be asked several times for one look at another session.
- **A copy of the folder (worktree) for the side chat.** It would not see what the session is changing.
- **One process kept for the whole side chat.** It answers from the session as it was, and has to outlive the panel.
- **Codex (`codex app-server`, `thread/fork` with `ephemeral`), Grok Build and Antigravity CLI over ACP.** They offer what is needed; each is added after it was tried.

## Consequences

- A side chat can change files the session is working on. The prompt asks it not to, and the panels show each step.
- A side question can take minutes and many model calls. It has 30 minutes; time spent waiting for the user does not count.
- Claude Code leaves a `session-env/<side id>` folder in the Account when a session-start hook of the user writes one, and a small file for each helper that ran, as at any start.
- A session that acts without asking has a side chat that does too.

## Revisit when

A second Host was tried, or Claude Code offers its built-in computer use with `-p`.

## Note: no text of the prompt opens a file by itself (2026-12-30)

Claude Code opens what is written as `@name` in a message by itself, before a model is asked: a file by an absolute path, `~/`, `../` or a name in its folder. Nothing asks the user, and no step shows it. It cannot tell the user's words from the record, an attached file or an earlier answer, all of which stand in the one message a side question sends. So a page the session once read could have a file of the user read into a side chat, although decision 3 has what needs a yes asked, and decision 5 has each step shown.

Tried on macOS on 2026-12-30 with Claude Code 2.1.358, an empty home folder, a made-up key and a local server in place of the API. The path stood in the record, in an attached file (also of a fork), in an earlier answer or in the question; the file was outside the session's folder.

| Permission mode | Before: `@path` in the prompt | After | The model reads that file with its tool |
| --- | --- | --- | --- |
| `default`, `acceptEdits` | opened, nobody asked | not opened | asks |
| `dontAsk` | opened, nobody asked | not opened | refused |
| `plan`, `bypassPermissions` | opened, no step shown | not opened | read, as a step |

**Decision.** Where the whole prompt of a run with tools is handed to Claude Code (`claudeTools.prompt`), every `@` that could begin such a name gets a backslash, and one sentence tells the model that `\@` stands for `@`. This holds for the user's own words too: what is needed is opened with a tool, as a step, under the permission mode. An `@` inside a word, an address or a web address, or right after a quotation mark, begins none and stays as it is; a decorator or a package name after a space gets the backslash. A run without tools is unchanged: it opens only what is in its own folder, which sideby keeps empty.

**Considered.** `CLAUDE_CODE_DISABLE_ATTACHMENTS=1` keeps every file closed too, but the list of skills and most of what Claude Code says of the surroundings went with it, and decision 1 promises those.

## Amended 2026-12-31

- **Decision 4**: it answers from the record when that is enough, and only else looks, by reading and searching before running a command that needs a yes. Told to look for itself, it asked for a long command before it said a word about what the session was doing, which stood in the record.
- **Decision 6**: a stopped answer with text goes along with the next question too, also without a step, and the prompt says that the user stopped it. The user still sees it and goes on from it.
- **Decisions 2 and 9**: a question that waited for the answer before it (ADR-0170) is still started only by its user, and "since the question was asked" counts for it from when it was submitted: the mode its user saw then is among those of which the strictest holds.
- A turn says in `waitedMs` how long it waited for the user; `totalMs` stays the whole time and is never less. Both are measured, not taken from the time of day, which can be set back or forward. A wait still open is counted up to when the turn is read, so a panel opened anew goes on from the right time. The Orca plugin leaves the wait out of "Worked for".
