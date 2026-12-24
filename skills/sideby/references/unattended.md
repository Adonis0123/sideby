# Unattended Mode: sessions that do not stop to wait for a person

Unattended Mode (spec §3.37, ADR-0058, ADR-0089, ADR-0094) separates **Unattended Policy** (when automation is authorized: Schedule Slots, `when-away`, manual `on`, `--unattended`, or `pause`), **Desktop Presence** (local macOS screen lock or 10+ min HID idle, zero permissions required and never logging keystrokes), and **Attended Sessions** (30-min per-session typing window). So while someone is actively using their Mac during a scheduled Slot with `ask-while-here on`, sessions keep asking normally instead of blocking them, and locking the screen or stepping away hands control back seamlessly.

## Effective rules and Desktop Presence (ADR-0094)

1. Manual `on` (`sideby unattended on`) and single-session `--unattended` always win (and manual `effective.until` stays separate from later-ending Schedule Slots).
2. Global `pause` (`sideby unattended pause [--for <dur>|--until <time>]`, cleared with `sideby unattended pause off`) pauses both Schedule Slots and `when-away`. Inside a Slot without `--for`/`--until` it lasts until the Slot ends (or indefinitely if 24/7); outside a Slot or with `--for`/`--until` it sets a fixed `until`.
3. Schedule Slots: with `sideby unattended ask-while-here on` (auto-enabled on macOS when adding the first Slot unless chosen otherwise), active local desktop sessions (`here-in-slot`) ask normally, while `locked`, 10+ min `idle`, SSH/non-local sessions (`not-local`), or sandboxed environments (`probe-blocked`) follow the Schedule. With `ask-while-here off`, Slots ignore local desktop activity (and respect only 30-min Attended Sessions).
4. `sideby unattended when-away on|off`: outside a Slot, goes unattended once your local Mac screen has been locked for 5+ minutes or idle for 10+ minutes; a Claude main session's question still shows first and waits `answerWait` (ADR-0100), so a lock under 5 minutes never loses a question. Running `sideby unattended off` while `when-away` is active creates a 1-hour pause (undo with `sideby unattended pause off`).
5. Prompt dialogs in Codex or `agy` that were already displayed before you stepped away still wait for you when you leave.

While effectively unattended, sideby's hook refuses the Host's question tool (Claude `AskUserQuestion`, Codex `request_user_input`, Antigravity CLI `ask_question`, Grok Build `ask_user_question`) and tells the model to take the recommended option where the choice can be undone and to skip anything hard to undo; each refused question is kept as a **Pending Decision**. When the model ends its turn on a question written as text instead, the hook sends the session on once with the same instructions and keeps that question too. In Claude sessions it also answers "no" to every permission prompt Claude Code is about to show (even in bypass mode, and in subagents), with how to do the step without one; each refused request is kept as a Pending Decision too; and it declines MCP server forms, keeping what the server asked; and a Claude turn that failed for a passing reason (an overloaded or failing server, a dropped connection, a rate limit that is not a used-up quota) is started again after 1, 2, then 4 minutes, and after a fourth failure in a row the session is left with a Pending Decision saying why (Turn Retry, ADR-0067). Codex's own approval prompts still wait, and `agy` hooks are synchronous only (no permission/MCP hooks, Answer Wait, Attended Sessions, or Turn Retry).

## Turn it on when the user is leaving

When the user says they are leaving the computer ("挂机", "无人值守", "今晚自己跑完", "I'm off to bed, keep going"), run it yourself first:

```sh
sideby unattended on --json                 # until the current or next Slot ends, else 12 hours
sideby unattended on --until 08:00 --json   # or --for 4h; at most 72 hours
```

Tell the user, in one line each:
- It covers Claude and Codex sessions sideby starts (`sideby run`, short commands, pick commands, `sideby next`, Auto Handoff, AI Tasks), plus all local Antigravity CLI (`agy`) sessions once `sideby unattended setup agy --yes` has added `"sideby-unattended"` to `~/.gemini/config/hooks.json`. Grok Build sessions of the main account are covered once `sideby unattended setup grok --yes` has added `~/.grok/hooks/sideby-unattended.json` (`sideby doctor grok --fix` copies it to the other Grok accounts). Running `claude` or `codex` directly, pi and desktop apps are not covered. A terminal manager that starts Claude itself (Orca, for example) is covered once its Claude command is `sideby resume claude --` (configuration guide, "Resuming from other tools"); in Orca that is Settings → Agents → Claude → the command field.
- For Antigravity CLI (`agy`), run `sideby unattended setup agy --json` first (exits 10 with the diff for `~/.gemini/config/hooks.json`), ask the user to agree, then run `sideby unattended setup agy --yes --json`; undo any time with `sideby unattended teardown agy --json`. Check `agySetup.status` (`enabled` / `ready` / `blocked`) in `sideby unattended --json`.
- For Grok Build the same steps use `sideby unattended setup grok --json` (exits 10 with the new file `~/.grok/hooks/sideby-unattended.json`), then `--yes` after the user agrees, `sideby unattended teardown grok --json` to undo, and `grokSetup.status` in `sideby unattended --json`. Grok gets questions refused and a turn ending on a question kept going once; its permission prompts still wait.
- Sessions started before the feature was first used have no hook (Claude/Codex). If `configured` was `false` before this command, those already-running sessions are not covered: suggest restarting long tasks with `sideby run <account> --unattended`.
- A Codex account runs the hooks only after the user trusts them once: in that account type `/hooks` and trust both `unattended-hook` entries, before a question and at the end of a turn (`coverage.codex` is `needs-trust`).
- `sideby unattended off --json` turns it off; inside a Slot it pauses until that Slot ends.

Every change prints `undo`, the command that puts back what was there.

## Every night: the Schedule

A Slot is days, a start and an end in the computer's own time zone; an end before the start is the next morning. Overlapping Slots join.

```sh
sideby unattended schedule preset weeknights --json   # Monday to Friday, 23:00 to 08:00
sideby unattended schedule add --days sat,sun --from 01:00 --to 09:00 --name "Weekend nights" --json
sideby unattended schedule remove 2 --json            # the number `sideby unattended` shows
```

`--days` takes `mon`…`sun`, ranges and lists (`mon-fri`, `fri-mon`, `sat,sun`, `weekdays`, `daily`). Ask the user for the times; do not invent a Slot they did not ask for.

## One session only

`sideby run <account> --unattended` (also `sideby next <family> --unattended`, `sideby resume`, short commands and pick commands) makes that one session unattended whatever the Schedule says. Give the user the command; do not start an interactive session in your own shell. A fresh pane a terminal manager opened for a task the user authorized you to dispatch is the exception (SKILL.md, hard rules).

## When a session was refused a question or a permission

While Unattended Mode is on, do not end your turn on a question either: a turn that ends on one (a `需要你拍板` / `Needs your decision` line anywhere in the message, even with a long report after it, a last line ending in `?`, "Want me to …", "要不要 …") is sent back to you once with the same instructions. End with a final report instead.

The refusal tells you what to do: go on with the recommended option where it can be undone, and list the question and your choice in your final report. The refusal is in English; write the report and any `defer` text in the user's language. A refused permission means Claude Code wanted a person to confirm that step: rewrite it so it needs none (literal paths, `"${VAR:?}"` for a variable in an `rm` target, plain bash syntax, `rm` as a command of its own), or skip it. The question or request it refused is already kept for the user (the refusal names its id), so do not record it again. For anything hard to undo (deleting, sending or posting outside, publishing, deploying, paying) that the question did not already cover, skip it and record it, unless the user's own rules or project docs already give standing permission for that kind of action (then follow that permission):

```sh
sideby unattended defer "deleting the old release branch is left for the user" --json
```

Then go on with the rest. Do not retry the question, and do not work around the refusal. A `defer` names in `attachTo` the open one its session kept in the last 15 minutes, so the user sees both as one card. In an eval run (`SIDEBY_EVAL=1`) nothing is kept: the refusal still happens and `defer --json` answers `eval: true`.

When a note from sideby says your last turn failed for a passing reason, the session was woken to go on: check what is already done (files, commits, background work), do not redo it, and continue where the turn stopped.

## When the user is back early: they just type

A Claude session the user types into asks as usual again for 30 minutes after each message they send (an **Attended Session**, ADR-0075): its questions, permission prompts and forms reach the user, and nothing of it is refused or kept. Every other session stays unattended, and the global state does not change. The first time it applies, the session shows the user one line saying so. If the local screen locks, Attended Sessions suspend (preserving remaining time for when the user unlocks) and Turn Retry is allowed while locked. So when the user says they are back but only wants to work in one session ("我回来了，这个会话怎么还不问我", "why is this session asking me again"), tell them to just type in it; no command is needed.

- See which sessions it covers now, plus Desktop Presence (`presence`) and resolved policy (`effective`): `sideby unattended --json` (`attended`, `askWhileHere`, `whenAway`).
- Control desktop-presence policy: `sideby unattended ask-while-here [on|off] --json`, `sideby unattended when-away [on|off] --json`, `sideby unattended pause [--for <dur>|--until <time>|off] --json`.
- Only a prompt the user typed counts: not a background task's notification, not a Message from `sideby send` or another session, not the prompt sideby put on the command line, and not your own tool calls. There is no command to set an Attended Session directly: if the user wants questions everywhere during a Slot, enable `ask-while-here on`, pause with `sideby unattended pause --json`, or turn manual mode off with `sideby unattended off --json`.
- Typing into a terminal by automation (tmux `send-keys`) looks like a person to Claude Code and counts for that one session. The exception is Orca's orchestration: a worker's dispatch preamble and the "You have 1 orchestration message" notices are recognized and do not count, nor do they mark a Pending Decision replied (ADR-0075 and ADR-0078 Amendments). Sessions started before this sideby version, and Codex sessions, do not have Attended Sessions.

## If nobody answers: questions go on after a wait

A question or a permission prompt that a Claude session shows while someone is there (an Attended Session, active Desktop Presence, or Unattended Mode off), or while only `when-away` judged the user away (ADR-0100; not a subagent's request or a `claude -p` script), waits for the user. Once it has waited the **Answer Wait** (10 minutes unless the user set another; ADR-0077)—or once the local Mac screen has counted as locked (5+ minutes, ADR-0100) for 60 seconds more (while policy authorizes it and Answer Wait is not `Never`, ignoring system sleep gaps)—and Unattended Policy authorizes automation, the session goes on as Unattended Mode would: the question is refused with the instruction to take the recommended option where it can be undone, and the permission prompt is answered "no", never "yes". A turn that ended on a question written as text is woken with the same instructions after the same wait. Each is kept as a Pending Decision with `waited` (minutes). While Unattended Policy is off it keeps waiting, and goes on once policy activates (a Slot that begins later, say). So "ask me while I'm here, don't get stuck when I'm not" needs only a Schedule (`ask-while-here on`) or `when-away on`.

```sh
sideby unattended wait --json        # field answerWait: minutes, or null when it waits however long
sideby unattended wait 30 --json     # 1 to 120 minutes
sideby unattended wait off --json    # questions wait for the user however long
```

Set it when the user asks ("问题没人回就自动按推荐继续", "问题等我 30 分钟再继续", "别自动继续，一直等我", "how long does a question wait for me"); each change prints its `undo`. It reaches sessions already running at their next look. Not covered: a background subagent's permission prompt (Claude Code shows it only after the hooks, so it waits for the user), Codex, Grok, pi, and sessions started before this sideby version (restart them).

When a refusal or a note in your session starts "No answer after 10 minutes", "Not allowed: nobody confirmed this action in 10 minutes" or "Nobody replied to your question for 10 minutes", that is this: nobody is answering, so do what the note says and do not ask the same thing again.

## When the user is back

```sh
sideby unattended --json            # on or off and why, until when, the next Slot, open decisions, coverage, attended sessions
sideby unattended pending --json    # each question, refused permission or skipped action, with account, session, folder, project and state
sideby unattended pending --project shop --json   # only one project (its short name, or a path)
sideby unattended pending done <id> --json        # once the user says this one is dealt with
sideby unattended pending done --ids <a>,<b> --json   # the ones the user agreed to, by id
sideby unattended pending reopen <id> --json      # or --ids <a>,<b>: put back ones marked done by mistake
sideby unattended pending --urgent --json         # only the urgent ones: untouched and waiting for the user's OK
sideby unattended pending seen <id> --json        # or --ids <a>,<b>; --undo counts it again
```

**By project, and what was already dealt with** (ADR-0078). Each Pending Decision has a `project` (the git repository of the folder the session worked in; a worktree, also a deleted one under the repository, counts as the repository; `""` without a folder) and a `projectName`; `projects` lists each project with its `open`, `replied` and `done` counts, what nobody touched first. `state` says where each one stands:

- `open`: nobody typed in its session after it was kept. Start with these.
- `replied`: the user wrote in that session afterwards (`repliedAt`), read from the session's own record (Claude and Codex). Say it that way, never "handled" or "probably handled": in one hand check about a third of these were not finished. Slash commands, `!` lines, Messages from other sessions, background notifications and sideby's own notes do not count.
- `done`: marked done (only with `--all`).

**Cards** (ADR-0126). Rows of one session kept within 15 minutes of each other, or linked by `attachTo`, carry the same `card` (the id of the card's first row): usually a refused question and the `defer` about the same matter. Present them as one item, and when the user says it is dealt with, mark exactly those ids: `sideby unattended pending done --ids <a>,<b> --json`. Counts and the urgent list stay per row.

`replyCheck: "no-record"` means the session's record is gone, so sideby cannot tell; `"unsupported"` that it reads no session records of that tool (Grok, pi). When the user asks which ones they already dealt with, list the open ones by project, and say per project how many they wrote in afterwards; those still need a look. Before marking anything done, list each one you would mark (id, project, text) for the user to see, and mark only the ones they agree to, with `done <id>` or `done --ids <a>,<b>`. Never mark a whole project or every `replied` one on your own (`done --replied`, `done --project`, `--all` exist for the user who asks for exactly that). One marked by mistake goes back with `sideby unattended pending reopen <id>` (or `--ids`).

Go through the open ones with the user (one with `waited` was on screen that many minutes before the session went on without an answer; a `deferred` one that starts "The session stopped" is a session whose turn kept failing after three retries; a `permission` one names the tool, for Bash only the program and the model's description of the step, and `agentType` when a subagent asked; the whole command is in the session itself). A decision with a `sessionId` can be continued in its session: `sideby sessions copy <sessionId> --as resume` copies the command. Done ones are deleted 30 days later. A plugin can be told when a stretch ends through the `unattended.ended` event (`docs/guide/plugins.md`); sideby itself sends no notification.

The same is on the Panel's **Unattended** tab (`sideby ui --page unattended` or the macOS Menu Bar item's status/toggle/pending rows): the three-state card (**Asking normally**, **Paused**, **Unattended**) with **Turn on now** / **Pause** / **Resume automatic rules**, the **Turn on when away from this Mac** switch, the **Ask normally while at this Mac** switch under the Schedule, **If nobody answers** (the Answer Wait), and the Pending Decisions by project, then by session, with **Done** (one that went on after a wait says "No answer for 10 min"); in each project the untouched ones show and the ones written in afterwards fold under **You wrote afterwards (N)**, where each has its own **Done** and a counted button marks them all after a caution. Every **Done** has its own Undo, and the folded **Done (N)** list at the end has **Reopen**. Point the user there when they prefer clicking.

## Tasks and commands from SKILL.md

The full routing rows, with every example phrase and command.

- **What sessions left for the user, by project, and which of it they already dealt with ("哪些待我决定的处理过了", "真正没处理的是哪些", "按项目看待我决定的", "标错了恢复", "which pending decisions did I already answer")**: `sideby unattended pending --json` (`state`: `open` nobody touched it since, `replied` the user wrote in that session afterwards, which does not tell whether it was finished; `projects` has each project's counts), `--project <name>` for one project; list each one to the user first, then `sideby unattended pending done <id>` or `done --ids <a>,<b> --json` for the ones they agree to; `sideby unattended pending reopen <id> --json` puts back a wrong mark
- **What waits for the user's go-ahead ("有什么要我批准的", "待我拍板的要紧事", "哪些等我点头才能发", "what needs my OK")**: `sideby unattended pending --urgent --json`. An urgent one (`urgent`: `production`, `payment`, `deploy`, `send`, `merge`, `delete`) is untouched and asks the user to allow that action; fixed rules pick them (ADR-0125), so read each one before acting on it. `urgent.total` is what the Panel's "Waiting for your OK" list, the Menu Bar Item and a Portal show; `urgent.unseen` is the badge. List them for the user (id, project, what it asks); never do the action, mark one seen or mark one done on your own. Once the user says they looked at one, `sideby unattended pending seen <id> --json` stops the badge counting it (it stays open; `--undo` counts it again). In the Panel it is the top of the Unattended page (`sideby ui --page urgent`).
- **How long a question waits before the session goes on without an answer ("问题没人回就自动按推荐继续", "问题等我 30 分钟", "锁屏后问题会不会继续", "别自动继续，一直等我", "how long does a question wait for me")**: `sideby unattended wait --json` shows `answerWait`; `sideby unattended wait <1-120> --json` or `sideby unattended wait off --json` sets it (also triggers after 60 s continuous screen lock unless `Never`). It acts only while Unattended Policy authorizes it, and never answers "yes"
- **Ask why Unattended Mode is asking normally during a Slot or how to switch per session or for the whole Mac ("我回来了，会话怎么还不问我", "时间表时段怎么还在问我", "为什么人在电脑前还无人值守", "why did my schedule ask me normally", "why didn't my schedule run while I'm at my Mac")**: Check `effective` and `presence` in `sideby unattended --json`: with `askWhileHere` on (`sideby unattended ask-while-here on|off --json`), Slots ask normally while active on the local Mac (`here-in-slot`) and take over on screen lock or 10 min idle (`slot-locked`, `slot-idle`); for one session just type in it (30 min Attended Session, suspended while locked); to pause everywhere run `sideby unattended pause --json` (resume with `pause off`) or `sideby unattended off --json`
