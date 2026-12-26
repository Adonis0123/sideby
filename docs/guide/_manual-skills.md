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
| Orca | In the **Skills** tab, point at the skill, click the eye at the end of its row, then click **Use only when I call it** | Click the crossed eye at the end of its row in **Only when you call it**, then **Let the AI use it too** |
| Panel | The same, on the **Skills** page | The same |
| Terminal | `sideby skills manual release-notes --yes` | `sideby skills manual release-notes --off --yes` |
| Your AI | "Use release-notes only when I call it" | "Let the AI use release-notes again" |

The first click in Orca or the panel only shows what changes. The second one saves it, and **Undo** then shows for a few seconds. In a terminal, leave out `--yes` to see the change first. The command then saves nothing and ends with exit code 10:

```text
Only when you call it: release-notes
  release-notes: hidden from the AI in Claude Code; the AI sees it in Codex, Grok Build, pi
Counts from the next session you open with sideby. You can still call it everywhere.
Run `sideby skills manual release-notes --yes` to save.
```

With `--yes` it saves:

```text
✓ Only when you call it: release-notes
  release-notes: hidden from the AI in Claude Code; the AI sees it in Codex, Grok Build, pi
Counts from the next session you open with sideby. You can still call it everywhere.
Undo: sideby skills manual release-notes --off --yes
```

Without a name, the command lists the skills that only you call:

```text
Only when you call it:
  deploy  set by the skill itself; still seen by the AI in Codex
  release-notes  still seen by the AI in Codex, Grok Build, pi
Let the AI use one too: sideby skills manual <name> --off
```

The list does not name Claude Code, because Claude Code sees neither of the two.

You can give several names at once, and write a name the way you call it: `/release-notes`, `$release-notes` and `/skill:release-notes` all work. Put `$release-notes` in single quotes, or your shell replaces it.

Three things to know:

- **It counts from the next session on.** A session that is running keeps what it has.
- **It works in sessions that sideby starts**, such as with `sideby run`. When you start an AI without sideby, it sees all its skills as before.
- **There is one choice for all accounts and all folders.** sideby saves the names as `manualSkills` in its own [`config.json`](configuration.md). It never changes your skills or the folders of your AIs.

### What each AI does with it

| AI | A skill you moved | A skill whose own `SKILL.md` says so |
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
| The AI still sees the skill, and you start Claude Code with your own `--settings` | sideby hides skills through that option, and Claude Code takes it once | Start without `--settings` |
| `There is no skill "release-notes" in ~` | The skill belongs to a project, or its name is written another way | Compare the name with `sideby skills list`. For a skill of a project, add `--dir <folder>`. A skill that comes with a plugin or with Claude Code itself is not in the list and cannot be moved |
| `not in this folder: shop-cart` in the list | You chose a skill that another project has | Nothing. The choice stays saved and counts in that project |
| `Only the AI can use "…"` | The skill says `user-invocable: false`, so you cannot call it. Without the AI, nobody could use it | Leave it, or remove that line from its `SKILL.md` first |
| There is no way to move it back on the row | [The skill says so itself](#skills-that-say-so-themselves) | Remove the line from its `SKILL.md` |

### The JSON of `sideby skills manual`

`sideby skills manual --json` prints the list:

```json
{
  "schemaVersion": 1,
  "action": "manual",
  "chosen": [
    "release-notes"
  ],
  "skills": [
    {
      "name": "deploy",
      "manualBy": "own",
      "hides": {
        "claude": true,
        "codex": false,
        "grok": true,
        "pi": true
      }
    },
    {
      "name": "release-notes",
      "manualBy": "user",
      "hides": {
        "claude": true,
        "codex": false,
        "grok": false,
        "pi": false
      }
    }
  ],
  "notHere": [],
  "changed": false,
  "applied": false
}
```

| Field | Meaning |
|---|---|
| `chosen` | The names you chose, in every folder: `manualSkills` in the config |
| `skills` | The skills in this folder that only you call |
| `skills[].manualBy` | `user`: you chose it. `own`: its `SKILL.md` says so, and sideby cannot move it back |
| `skills[].hides` | For each AI that loads the skill: `true` when the AI does not see it, `false` when it still does |
| `notHere` | The names you chose that have no skill in this folder |
| `names` | The skills you named. Only when you give names, like the next three fields |
| `off` | `true` with `--off` |
| `changes` | The skills that change. To undo, give them back to the command, with `--off` the other way round |
| `changesInfo` | For each skill in `changes`, the `hides` that it has after the change |
| `changed` | The command changes your choice, or would with `--yes` |
| `applied` | The change is saved |

| Exit code | Meaning |
|---|---|
| 0 | The list was shown, the change is saved, or there was nothing to change |
| 1 | Nothing is saved. `"code"` says why: `not-found` (no such skill here), `manual-own` (the skill says so itself) or `ai-only` (only the AI can use it) |
| 2 | The command was not written right, such as `--off` without a name |
| 10 | The change was shown and waits for `--yes` |

In `sideby skills list --json`, a skill that only you call has the same `manualBy`, and `hides` under each AI in `families`. The schemas are [`skills-manual.json`](../../schemas/skills-manual.json) and [`skills-list.json`](../../schemas/skills-list.json).

### Check your manual skills

You can try all of it in a demo home folder with made-up accounts and skills, so your own settings stay as they are. You need sideby with this feature, `git`, Node.js 22.18 or later and `pnpm`. Open a new terminal window for it:

```sh
git clone https://github.com/Adonis0123/sideby
cd sideby
pnpm install --frozen-lockfile
node scripts/demo-home.ts /tmp/sideby-demo
export HOME=/tmp/sideby-demo/home
export XDG_CONFIG_HOME="$HOME/.config" XDG_STATE_HOME="$HOME/.local/state"
export PATH="/tmp/sideby-demo/bin:$PATH"
cd "$HOME"
```

The last four lines count only in this window. Close it when you are done, and delete `/tmp/sideby-demo` and the `sideby` folder you cloned.

**In that terminal**:

| Do this | You should see |
|---|---|
| `sideby skills manual` | One skill, `deploy`, with `set by the skill itself` |
| `sideby skills manual release-notes; echo $?` | `Only when you call it: release-notes`, then `10` |
| `sideby skills manual` | Still only `deploy`, because nothing was saved |
| `sideby skills manual release-notes --yes` | `✓ Only when you call it: release-notes` |
| `sideby skills manual` | `release-notes` too, with the AIs that still see it |
| `sideby config get manualSkills` | A list with `"release-notes"` |
| `sideby skills manual deploy --off; echo $?` | `"deploy" is only for your own calls because its SKILL.md says so`, then `1` |
| `sideby skills manual nope; echo $?` | `There is no skill "nope"` with the folder, then `1` |
| `sideby skills manual release-notes --off --yes` | `✓ Let the AI use it too: release-notes` |

**In the panel** (`sideby ui` in the same terminal, then **Skills**):

| Do this | You should see |
|---|---|
| Look at **Only when you call it** | `deploy`, with **Set by the skill itself** |
| Click the eye at the end of the `release-notes` row | Which AI no longer sees it, and which still does. Nothing has moved yet |
| Click **Use only when I call it** | `release-notes` is in **Only when you call it**, and **Undo** shows |
| Click **Undo** | `release-notes` is back where it was |

**With a real Claude Code**, in your own home folder and with a skill of your own instead of `release-notes`:

| Do this | You should see |
|---|---|
| `sideby skills manual release-notes --yes`, then start Claude Code with sideby and ask "Which skills can you use?" | The answer does not name `release-notes` |
| Type `/release-notes` in the same session | The skill runs |
| `sideby skills manual release-notes --off --yes`, then start a new session and ask again | The answer names `release-notes` |
