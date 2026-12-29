# Skills and workflows

English | [中文](skills.zh-CN.md)

← [README](../../README.md)

sideby lists the skills you have, shows them in the order you work, and puts one where you type with a click. You need sideby 0.79.0 or later for the workflows.

The page is long because it holds the whole feature. Go to the part you need:

- Use it: [what a workflow is](#what-a-workflow-is), [find it](#find-your-skills-and-workflow), [switch it](#switch-the-workflow), [what comes with sideby](#workflows-that-come-with-sideby), [what a click does](#what-a-click-does), [keep a skill for yourself](#only-when-you-call-it)
- Make it yours: [write a workflow](#write-your-own-workflow), [let your AI write it](#let-your-ai-write-it), [better lines for your skills](#better-lines-for-your-skills)
- Look something up: [troubleshooting](#troubleshooting), [JSON](#json-for-scripts), [check that it works](#check-that-it-works)

## What a workflow is

A skill is a folder with a `SKILL.md` file that teaches your AI one kind of work. A workflow is a list of steps, and each step names the skills to use there: look for bugs with `review`, then ship with `deploy`.

A workflow helps when you have more skills than you can remember. You look at the step you are in, not through the whole list. You can have several, such as one for code and one for articles, and switch between them.

A workflow only shows skills. It starts nothing, and it does not run the steps for you.

## Find your skills and workflow

| Where | How to open it | What you see |
|---|---|---|
| Orca | The **Skills** tab of the **sideby Sessions** sidebar, or Orca's command **sideby: Find a skill**, which you can give a shortcut in Orca's settings. It needs the [Orca plugin](../../mods/orca/README.md) | The steps, and the skills for each |
| Panel | Run `sideby ui`, then open **Skills** | Every skill, and **Workflow in Orca**, which chooses the workflow. The steps themselves show in Orca |
| Terminal | `sideby skills workflow` | The workflows you can choose in this folder, and the one that is shown |

The terminal answers like this. The dot marks the workflow that is shown, and `yours` marks the ones you wrote:

```text
● ship    Ship the shop · 2 skills · yours
  common  Idea to ship · 6 skills
Switch: sideby skills workflow <id> --yes
```

The first word of a row is the id of the workflow. You use the id in commands.

### The Skills tab in Orca

From top to bottom, the tab shows:

1. The search box. It finds a skill by its name, by what it is for, by the step you use it in, or by the skill's own description. Every word you type has to match, and the closest name comes first. `code review`, `code-review` and `codereview` find the same skill. Its first letters, `cr`, find it too, below names with a word that starts so. One wrong letter, as in `comit`, is forgiven when nothing else fits.
2. **Most used**: the eight skills you call most. It appears once you have called three skills, or after the first one when no workflow is shown.
3. **Only when you call it**: the skills [that the AI does not pick by itself](#only-when-you-call-it). It appears once there is one.
4. **Workflow**, which switches the workflow, and under it the steps. A step shows the skill you call most there, and `+3` shows the other three.
5. **Recently installed**: up to six skills you added in the last 30 days. You can [set the dates yourself](#better-lines-for-your-skills).

After the shortcut, click the search box before you type. Until then your keys still go to the AI.

### Fold what you do not need

Click a heading to fold or open that part. **Most used**, **Only when you call it** and the first branch of a workflow start open. The other branches and **Recently installed** start folded. Without a workflow, **Recently installed** starts open.

Orca keeps every part as you left it. The branches are kept for each workflow. **Most used** and **Recently installed** stay the same in all workflows. The rows behind `+3` are folded again after Orca loads the panel anew.

## Switch the workflow

There is one choice for all accounts and all folders. When you switch in one place, Orca, the panel and the terminal all follow.

| Where | Switch | Undo |
|---|---|---|
| Orca | Choose another one in **Workflow**, above the steps | Choose the one before |
| Panel | Choose another one in **Workflow in Orca** | Click **Undo** in the message, which stays for 10 seconds, or choose the one before |
| Terminal | `sideby skills workflow common --yes` | Run it with the id you had before, or with `auto` |

Without `--yes`, the command shows the change, saves nothing and ends with exit code 10:

```text
Show another workflow with your skills: the one sideby picks → Idea to ship
Run `sideby skills workflow common --yes` to save.
```

`auto` removes your choice, and sideby picks again:

```sh
sideby skills workflow auto --yes
```

The choice is saved as `skillWorkflow` in sideby's [`config.json`](configuration.md). Your own workflow files are never changed.

### Which workflow you see

sideby goes down this list and stops at the first one that has a skill you can use in the folder:

1. The one you chose.
2. The `flow` of your `skill-hints.json`, with the id `mine`.
3. Your files in `workflows/`, in the order of their file names.
4. The skill packs that fit, in the order of the table below.
5. Idea to ship.

A project can have skills of its own, so the answer can differ from folder to folder. For example, your workflow `article` names a skill that only your blog project has. In another folder you see the next workflow that fits. Your choice stays saved, and `article` is back when you return to the blog.

- **Orca** looks at the folder of the workspace you are in.
- **The panel** looks at your home folder, so it offers only workflows with skills you have everywhere.
- **The terminal** looks at the current folder, or at the one you give with `--dir`.

## Workflows that come with sideby

sideby offers one of its own workflows only when your skills fill it. At least three steps must have a skill you can use. For a skill pack, that must also be at least half of its steps. A step without a skill is left out.

| Workflow | Id | Steps, in order | Steps you need |
|---|---|---|---|
| Superpowers | `superpowers` | Clarify, Plan, Set up a worktree, Build, Review, Ship | 3 of 6 |
| Matt Pocock | `matt-pocock` | Clarify, Write a spec, Split into tasks, Build, Review, Ship, Look back | 4 of 7 |
| Spec Kit | `spec-kit` | Write a spec, Plan, Split into tasks, Build, Check it works | 3 of 5 |
| gstack | `gstack` | Clarify, Plan, Review, Ship | 3 of 4 |
| Compound Engineering | `compound-engineering` | Clarify, Plan, Build, Fix a bug, Review, Ship, Look back | 4 of 7 |
| Idea to ship | `common` | Clarify, Plan, Build, Fix a bug, Review, Check it works, Ship | 3 of 7 |

The first five are public skill packs, in the order that their own documentation gives. sideby knows the skills of a pack by their exact names. It does not install a pack for you.

### How Idea to ship places your skills

*Idea to ship* works with any skills. It reads the English words in the name of each skill, such as `code` and `review` in `code-review`:

| Step | Words that put a skill there (`*` stands for any ending) |
|---|---|
| Clarify | `brainstorm*` `grill*` `clarify` `specify` `interview` `spec` `specs` `requirements` |
| Plan | `plan` `plans` `planning` `autoplan` `tickets` `tasks` `roadmap` |
| Build | `tdd` `driven` `executing` `implement*` `prototype` `build` `feature` `scaffold` |
| Fix a bug | `debug*` `diagnos*` `bug` `bugs` `troubleshoot*` `investigate` |
| Review | `review*` `critique` |
| Check it works | `verif*` `qa` `e2e` `test` `testing` `tests` |
| Ship | `commit` `commits` `push` `ship` `pr` `mr` `pull` `release` `publish` `deploy` `finishing` |

- When a name has several of these words, the last one decides: `plan-review` goes to Review.
- `driven`, `executing`, `implement`, `implementing` and `implementation` decide wherever they stand: `implement-spec` goes to Build.
- A skill whose name has none of these words is not in the workflow. It is still in the search. To give it a step, write a workflow of your own.

## Write your own workflow

You can write the file yourself, or [let your AI do it](#let-your-ai-write-it).

1. Look up the names of your skills:

   ```sh
   sideby skills list
   ```

2. Create the folder for your workflows:

   ```sh
   mkdir -p ~/.config/sideby/workflows
   ```

3. Save this file there as `ship.json`, and put the names of your own skills in place of `review` and `deploy`:

   ```json
   {
     "schemaVersion": 1,
     "name": "Ship the shop",
     "flow": [
       {
         "steps": [
           { "nodes": [{ "label": "Look for bugs", "skills": ["review"] }] },
           { "nodes": [{ "label": "Put it online", "skills": ["deploy"] }] }
         ]
       }
     ]
   }
   ```

4. Show it everywhere:

   ```sh
   sideby skills workflow ship --yes
   ```

   You see `✓ Your skills now show Ship the shop.`

In Orca, open another tab of the sidebar and come back to **Skills** to see the change. In the panel, open another page and come back.

If you set `XDG_CONFIG_HOME`, the folder is `$XDG_CONFIG_HOME/sideby/workflows`. With Orca on Windows and sideby in WSL, the folder is in WSL.

### The file name is the id

The name is up to 40 lowercase letters, digits and dashes, starts with a letter or a digit, and ends in `.json`. `ship.json` has the id `ship`.

| Name | Why not to use it |
|---|---|
| `mine.json` | Reserved. `mine` is the `flow` of your `skill-hints.json` |
| `auto.json` | Reserved. `auto` means that sideby picks |
| `common.json`, `gstack.json` or the id of another workflow of sideby | It works, but your file then takes the place of that workflow |

### Every field

A workflow has branches, a branch has steps, and a step has nodes. A branch is one kind of work, such as "You change code". A node is one line you can click.

| Field | Type | Needed | What it is, and its limit |
|---|---|---|---|
| `schemaVersion` | number | yes | Always `1` |
| `name` | text | no | What the switcher shows, up to 60 characters. Without it, the id |
| `flowIntro` | text | no | One line above the steps on how to read them, up to 400 characters |
| `flow` | list | yes | The branches, up to 20. It must hold at least one |
| `flow[].branch` | text | no | The heading of the branch, up to 60 characters. Without it, Orca shows "Steps" |
| `flow[].steps` | list | yes | The steps in order, up to 30 for a branch |
| `flow[].steps[].step` | number | no | A number for the JSON output. Without it, the place in the list. Orca always counts the steps it shows from 1 |
| `flow[].steps[].nodes` | list | yes | What you may do in the step, up to 40. Orca shows each on a line of its own |
| `flow[].steps[].nodes[].label` | text | yes | What you do there, up to 60 characters. A node without it is left out |
| `flow[].steps[].nodes[].skills` | list of texts | yes | The names of the skills, up to 60. The case of the letters matters |
| `flow[].steps[].nodes[].scene` | text | no | The kind of work, up to 60 characters. It is in the JSON output, and Orca does not show it |

sideby cuts a longer text and ends it with `…`. It leaves out what is over the limit of a list, skips a field it does not know, and does not tell you about either. A file can be up to 1 MB, and sideby reads the first 50 files.

The JSON Schema is [`schemas/skill-workflow.json`](../../schemas/skill-workflow.json).

This file uses every field:

```json
{
  "schemaVersion": 1,
  "name": "Work on the shop",
  "flowIntro": "Do you change code? Then go from top to bottom.",
  "flow": [
    {
      "branch": "You change code",
      "steps": [
        {
          "step": 1,
          "nodes": [
            { "label": "Fix a bug", "scene": "Code", "skills": ["debug"] },
            { "label": "Add something new", "scene": "Code", "skills": ["plan"] }
          ]
        },
        { "step": 2, "nodes": [{ "label": "Look for bugs", "skills": ["review"] }] },
        { "step": 3, "nodes": [{ "label": "Ship it", "skills": ["commit", "deploy"] }] }
      ]
    },
    {
      "branch": "You do not change code",
      "steps": [{ "nodes": [{ "label": "Understand something", "skills": ["explain"] }] }]
    }
  ]
}
```

### More than one workflow

Put each workflow into a file of its own. Every file with a skill you can use is offered, and one is shown at a time. To remove a workflow, delete its file. If it was the one you chose, run `sideby skills workflow auto --yes` as well.

## Let your AI write it

Your AI needs the [sideby skill](../../README.md). If it does not have it, run `npx skills add Adonis0123/sideby -g`. Then say what you want:

- "Give me a sideby workflow for writing articles. Ask me how I work first."
- "Ask me how I work, then write a sideby workflow from the skills I have."
- "Add a step for release notes to my sideby workflow `ship`."
- "Which sideby workflows fit my skills? Switch to Idea to ship."

The AI reads your skills with `sideby skills list`, writes a file into `workflows/` and switches to it. The file is an ordinary workflow file, so you can change it by hand later.

## Better lines for your skills

Each line in the lists comes from the skill's own description, which is often written for the AI. To say it your way, put a file named `skill-hints.json` into sideby's config folder, `~/.config/sideby/`. You, your AI or any tool can write it, and sideby only reads it:

```json
{
  "schemaVersion": 1,
  "skills": {
    "deploy": {
      "when": "A change is merged and should go to staging",
      "say": "/deploy the shop app",
      "note": "Asks before it touches production",
      "scene": "Ship",
      "installedAt": "2026-01-31",
      "moments": ["turn-finished"]
    }
  },
  "scenes": [{ "name": "Ship", "skills": ["deploy", "release-notes"], "note": "Merge first" }]
}
```

`schemaVersion` and `skills` are needed, and `skills` can be empty (`{}`). Everything else is optional:

| Field of a skill | What it is |
|---|---|
| `when` | When to use the skill. It takes the place of the description |
| `say` | An example of what to type |
| `note` | Anything else worth knowing. The panel shows it, and the search reads it |
| `scene` | The kind of work, up to 60 characters. The panel groups skills by it |
| `installedAt` | The day you added the skill, such as `2026-01-31`. Once one skill has a date here, **Recently installed** shows only the skills that have one |
| `moments` | When Orca offers the skill on a session that waits for you: `turn-finished`, or `returned` when the reply waited over 15 minutes. Your own habits come first. You can also write `new-session`, which Orca does not use yet |

`scenes` names kinds of work and the skills for each. The search in Orca finds a skill by those names too. The JSON Schema is [`schemas/skill-hints.json`](../../schemas/skill-hints.json).

You can leave the writing to your AI: "Ask me when I use each skill, then write better lines into sideby's skill-hints.json."

### A workflow in the hint file

The hint file can hold one workflow as well. `flow` and `flowIntro` are written as in a workflow file, and `flowName` is the name:

```json
{
  "schemaVersion": 1,
  "skills": {},
  "flowName": "How I ship",
  "flow": [
    {
      "steps": [
        { "nodes": [{ "label": "Look for bugs", "skills": ["review"] }] },
        { "nodes": [{ "label": "Ship it", "skills": ["deploy"] }] }
      ]
    }
  ]
}
```

This workflow has the id `mine` and comes first in the list. Without `flowName`, it is called "My workflow". If another tool writes your `skill-hints.json`, put your workflow into a file in `workflows/` instead, because that tool can overwrite what you add.

## What a click does

In Orca, click a skill anywhere in the panel. What happens depends on what is in front:

- **An AI in a terminal** of the workspace in front: the call, such as `/deploy`, appears at your cursor. sideby does not press Enter, and you go on typing. Click more skills to add more.
- **An Orca Chat**: the call is copied, as Orca lets no plugin type there. Skills you click one after another are copied together, so [one paste brings them all](#several-skills-in-a-chat).
- **Something else**, such as a file or a web page: the call is copied, and you paste it where you want it.

When the AI is asking you something, or sideby finds no place to type, the call is copied and the row says why.

Every click also copies the call. The row shows the form of the AI in front. A small grey `$` or `/` at its end copies the form another AI uses, such as `$deploy` for Codex. In Codex, press Enter to pick the skill from the list that opens.

In the panel, a click on a call copies it.

### Several skills in a Chat

1. Click the skills in the order you want them. Each row gets a green mark with a check and its number. A second click on the same skill does not add it again.
2. Click into the Chat's input and paste once: `/review /deploy`.
3. In a Chat of Claude Code, Codex or Antigravity CLI, press Tab. When Orca's list is open and marks your last skill, Tab turns it into a skill label and sends nothing. Enter does the same only while that list is open: without it, Enter sends the message.

When you leave the panel, to paste or for anything else, the next click starts a new set, so nothing is pasted twice. **Start over** at the bottom does the same without leaving.

Good to know:

- Only the last skill becomes a label. The ones before it stay text. Codex loads every skill you name, label or not. Claude Code starts the skill at the very beginning of a message and hands it the rest as its text.
- In Claude Code and Antigravity CLI, press Tab after every paste, or a second paste sticks to the first. Type a space before you paste behind a word. In an empty input, type nothing first: Claude Code starts a skill only at the very beginning. In Codex you need neither, as the text starts with a space of its own.
- Names the Chat uses for its own commands, such as `plan` or `clear`, stay text too, as Tab would run that command. The line at the bottom leaves out Tab then. Enter runs the command when it stands alone in the input.
- A skill you added after the Chat started may be missing from Orca's list. Look at the entry it marks before you press Tab or Enter: it can be another skill whose name starts the same. When no list opens, the skill stays text, and Enter sends it.

On **Running** in Orca, a session that waits for your next prompt also offers up to three skills you use most at that point. One click there **sends** the skill to that session.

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

## Troubleshooting

| What you see | Why | What to do |
|---|---|---|
| Your workflow is not in the list | sideby cannot use the file | Run `sideby skills list`. It says why, for example `~/.config/sideby/workflows/ship.json is not used: it is not valid JSON. Fix it or delete it`. The panel shows the same under "could not be read as they are" |
| Your workflow is not in the list, and no reason is shown | The file name has a capital letter, a space or an underscore, or none of its skills can be used in this folder | Name the file like `ship.json`. Compare the names in it with `sideby skills list` in the same folder |
| `There is no workflow "article" here` | None of its skills can be used in this folder | Go to the folder that has them, or add `--dir <folder>` to the command |
| The hint file is not used: `it has no "skills" object` | `skills` is needed, also when you write only a `flow` | Add `"skills": {}` |
| A step or a skill is missing | You do not have the skill here, it is turned off here, only the AI can start it, or its name is written another way | Run `sideby skills list` in the folder. For a missing node, also check that it has a `label` |
| **Workflow** is not there | There is only one workflow to choose, or none | Add skills, or [write a workflow](#write-your-own-workflow) |
| **Workflow** is not there, and `sideby skills workflow` lists two or more | The panel looks only at your home folder, and a read-only panel cannot switch. The Orca plugin may be older than 0.79.0 | Run the command in your home folder to see what the panel sees. Update with `sideby update` |
| Orca shows no steps at all | No workflow fits your skills | The same. `sideby skills workflow` says `No workflow fits the skills here yet` |
| Another workflow is shown than the one you chose | Yours has no skill you can use in this folder | Nothing. [Your choice stays](#which-workflow-you-see) and is shown again where it fits |
| One of sideby's workflows is gone | You have a file with the same id, or too few of its steps have a skill | Rename your file, or look at [what each one needs](#workflows-that-come-with-sideby) |
| Orca still shows the old steps | The tab was open while the file changed | Open another tab of the sidebar and come back |

## JSON for scripts

`sideby skills workflow --json` prints the list:

```json
{
  "schemaVersion": 1,
  "action": "workflow",
  "workflows": [
    { "id": "ship", "name": "Ship the shop", "own": true, "skills": 2 },
    { "id": "common", "name": "Idea to ship", "own": false, "skills": 6 }
  ],
  "current": "ship",
  "changed": false,
  "applied": false
}
```

| Field | Meaning |
|---|---|
| `workflows` | What you can choose in this folder, yours first. `own`: you wrote it. `skills`: how many different skills it holds here |
| `current` | The one that is shown here. Absent when there is none |
| `chosen` | The one you chose. Absent when sideby picks. It differs from `current` where your choice holds nothing |
| `to` | The id you asked for, or `auto` |
| `previous` | What was chosen before the switch, or `auto`. Give it back to the command to undo |
| `changed` | The command changes your choice, or would with `--yes` |
| `applied` | The change is saved |

| Exit code | Meaning |
|---|---|
| 0 | The list was shown, the switch is saved, or there was nothing to change |
| 1 | The workflow does not exist here (`"code": "not-found"`) |
| 2 | The command was not written right, such as an unknown option |
| 10 | The change was shown and waits for `--yes` |

`sideby skills list --json` holds the same `workflows`, the id of the one that is shown as `workflow`, and its steps as `flow`. These are the three fields, without the rest of the output:

```json
{
  "workflow": "ship",
  "workflows": [
    { "id": "ship", "name": "Ship the shop", "own": true, "skills": 2 },
    { "id": "common", "name": "Idea to ship", "own": false, "skills": 6 }
  ],
  "flow": [
    {
      "branch": "",
      "steps": [
        { "step": 1, "nodes": [{ "label": "Look for bugs", "skills": ["review"] }] },
        { "step": 2, "nodes": [{ "label": "Put it online", "skills": ["deploy"] }] }
      ]
    }
  ]
}
```

The three fields are absent when no workflow fits. `problems` in the same output lists the files that are not used, and why. The schemas are [`skills-workflow.json`](../../schemas/skills-workflow.json) and [`skills-list.json`](../../schemas/skills-list.json).

## Check that it works

You need sideby 0.79.0 or later, two or more skills in your home folder, and the Orca plugin for the Orca part. First save [`ship.json`](#write-your-own-workflow) with the names of two of your own skills. To check that you can switch between two workflows, save a copy as `ship2.json` with the name "Second".

**In a terminal**, in your home folder:

| Do this | You should see |
|---|---|
| `sideby skills workflow` | `ship` and `ship2`, both marked `yours`, and one dot |
| `sideby skills workflow ship2 --yes` | `✓ Your skills now show Second.` |
| `sideby skills workflow ship; echo $?` | The change from Second to Ship the shop, then `10` |
| `sideby skills workflow` | The dot is still at `ship2`, because nothing was saved |
| `sideby skills workflow ship --yes` | `✓ Your skills now show Ship the shop.` |
| `sideby skills workflow nope; echo $?` | `There is no workflow "nope" here.` with the ids you can choose, then `1` |
| `echo '{ no' > ~/.config/sideby/workflows/broken.json`, then `sideby skills list --limit 1` | `broken.json is not used: it is not valid JSON` |

**In the panel** (`sideby ui`, then **Skills**):

| Do this | You should see |
|---|---|
| Look at **Workflow in Orca** | Ship the shop is chosen |
| Choose Second | "Orca now shows Second." with **Undo** |
| Click **Undo** within 10 seconds | Ship the shop is chosen again |
| Open the note "could not be read as they are" | The line about `broken.json` |

**In Orca** (the **Skills** tab of **sideby Sessions**):

| Do this | You should see |
|---|---|
| Look at **Workflow** | Ship the shop, with your two steps under it, numbered 1 and 2 |
| Choose Second | The switcher says Second, and `sideby skills workflow` in a terminal has its dot at `ship2` |
| Fold the steps, open **Running**, then come back to **Skills** | The steps are still folded |
| Type a word from a step into the search box, such as "online" | The skill of that step |
| Click into an AI in a terminal, then click a skill | The call appears at the cursor, and nothing is sent |
| Click into a file, then click a skill | The row says "Copied" |
| Click into an Orca Chat, click two skills, click into its input and paste | The rows show 1 and 2, and both calls are in the input |

**Clean up**: delete `broken.json`, `ship2.json` and, if you do not want it, `ship.json`. Then run `sideby skills workflow auto --yes`.
