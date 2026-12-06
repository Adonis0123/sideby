# Progress updates: a waiting session says what it waits for

Progress Reminders (spec §3.42, ADR-0076): while a Claude session sideby started waits on background work (subagents, background commands), the session is idle and the model cannot say anything, so the user sees silence. With progress updates on, sideby wakes such a session every 30 minutes (or the interval the user picks), and the model tells the user in one or two sentences what it waits for, how long it has waited and whether there is new output, then ends its turn.

## Turn it on or off

```sh
sideby progress --json                  # { on, every?, defaultEvery, choices, families }
sideby progress on --json               # every 30 minutes (or keeps the interval it had)
sideby progress on --every 15 --json    # 1 to 240 minutes
sideby progress off --json
```

It writes only sideby's config (`progress.every`), so there is no preview and no `--yes`; each change returns `undo`. Before turning it on for the user, tell them, in one line each:
- Each update is one model turn, which reads the whole conversation: it uses quota, and a longer interval uses less. That is why it is off by default.
- Claude sessions sideby starts from now on get it; a session already running needs a restart. Turning it off, or a new interval, reaches running sessions too.
- There are no updates while the session is unattended (Unattended Mode, unless the user typed there in the last 30 minutes), while a turn is running, or once the background work is done.
- Codex is not covered: no Codex hook can wake a waiting session. Grok, pi and sessions started without sideby are not covered either.
- In the Panel it is **Settings › Progress updates**.

## Inside a session that gets one

The reminder arrives as a message that starts `sideby progress reminder:` and names the background tasks, when the wait began and for how long. Answer it as it asks: one or two sentences for the user (what you wait for, how long, any new output if it is quick to look), then end your turn. Do not start new work or stop the tasks because of it. If the user asks how to stop these, the command is `sideby progress off`.

With Auto Handoff on, a reminder's turn does not change when or how the session hands over.

## Tasks and commands from SKILL.md

The full routing rows, with every example phrase and command.

- **A session waits on background work and says nothing for a long time ("后台任务跑着时没动静", "等子任务时隔一阵告诉我进度", "tell me what it is waiting for every 30 minutes", "进度提醒"), or stop those updates ("别再报进度了", "turn off progress updates")**: `sideby progress --json`, then `sideby progress on [--every <minutes>] --json` or `sideby progress off --json` (writes only sideby's config, no preview; relay that each update uses quota and that only Claude sessions started afterwards get it)
