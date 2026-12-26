## Only when you call it

Some skills you only ever start yourself: you click `release-notes` when you publish, and you never want the AI to decide that for you. Move such a skill to **Only when you call it**. The AI no longer sees it, and you still call it the way you did.

The AI reads the name and the description of every skill at the start of a session, so that it can pick one by itself. For a skill that you call by hand, that has two costs:

- It takes room in the context of every session, also when you never use it there.
- The AI can pick it at the wrong moment.

Leave a skill where it is when you want the AI to think of it, such as one that finds bugs after a change.

> [!IMPORTANT]
> Today only Claude Code can hide a skill that you moved and still run it when you call it. [The other AIs still see it](#what-each-ai-does-with-it).

### Move a skill there and back

| Where | Move it there | Move it back |
|---|---|---|
| Orca | On the skill's row in the **Skills** tab, choose **Use only when I call it** | Choose **Let the AI use it too** on its row in **Only when you call it** |
| Panel | The same, on the **Skills** page | The same |
| Terminal | `sideby skills manual release-notes --yes` | `sideby skills manual release-notes --off --yes` |
| Your AI | "Use release-notes only when I call it" | "Let the AI use release-notes again" |

Orca and the panel show what changes before they save it, and offer **Undo** after. In a terminal, leave out `--yes` to see the change first. The command then saves nothing and ends with exit code 10:

@@PREVIEW@@

With `--yes` it saves:

@@APPLIED@@

Without a name, the command lists the skills that only you call:

@@LIST@@

You can give several names at once, and write a name the way you call it: `/release-notes`, `$release-notes` and `/skill:release-notes` all work. Put `$release-notes` in single quotes, or your shell replaces it.

Three things to know:

- **It counts from the next session on.** A session that is running keeps what it has.
- **It works in sessions that sideby starts**, such as with `sideby run`. When you start an AI without sideby, it sees all its skills as before.
- **There is one choice for all accounts and all folders.** sideby saves the names as `manualSkills` in its own [`config.json`](configuration.md). It never changes your skills or the folders of your AIs.

### What each AI does with it

| AI | A skill you moved | A skill whose own file says so |
|---|---|---|
| Claude Code | Does not see it. `/release-notes` still runs it | Does not see it |
| Codex | Still sees it | Still sees it |
| Grok Build | Still sees it | Does not see it |
| pi | Still sees it | Does not see it |
| Antigravity CLI | Still sees it | Still sees it |

Codex can turn a skill off for one session, but then `$release-notes` does nothing either. A skill that you cannot call is of no use, so sideby leaves it on. For Grok Build, pi and Antigravity CLI, sideby has no switch for one session that keeps the skill callable. The lists say which AI still sees a skill.

This was tried with Claude Code 2.1.358 and Codex 0.180.0 on 2026-12-26.

### Skills that say so themselves

The author of a skill can write `disable-model-invocation: true` at the top of its `SKILL.md`. The skill is then in **Only when you call it** from the start, with the note **Set by the skill itself**. sideby cannot move it back, because that line belongs to the skill. To let the AI use such a skill, remove the line from its `SKILL.md`.

### When a skill is also in a skill scope

If your [`skillScopes` or `repoSkills`](configuration.md) already hide a skill in a folder, the stricter setting wins. A skill that is turned off there stays off, and you cannot call it there. **Let the AI use it too** takes back only the choice you made here.

### When a manual skill does not behave

| What you see | Why | What to do |
|---|---|---|
| The AI still picks the skill | The session was started before you moved it, or without sideby | Start a new session with sideby |
| The AI still picks the skill, and it is not Claude Code | [That AI still sees it](#what-each-ai-does-with-it) | Use the skill in Claude Code, or tell the AI not to use it |
@@TROUBLE@@
| There is no **Let the AI use it too** on the row | [The skill says so itself](#skills-that-say-so-themselves) | Remove the line from its `SKILL.md` |

### The JSON of `sideby skills manual`

@@JSON@@

### Check your manual skills

@@CHECK@@
