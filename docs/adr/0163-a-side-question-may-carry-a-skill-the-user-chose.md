# ADR-0163: A side question may carry a skill the user chose, a file of the project, and is kept while it is typed

Date: 2026-12-30. Status: accepted. Amends ADR-0150 (what is switched off, decision 9), ADR-0156 (what a fork is asked) and ADR-0161 (decisions 5 and 6). The answerer still has no tools.

## Context

A chat with an agent has two habits a side chat did not answer: `/` for a skill and `@` for a file. Users who type them in a side chat got nothing for it.

- **A skill.** ADR-0150 switches skills off in a side run, since what the user added for their sessions must not act there. That was about skills that start by themselves. A skill the user names for one question is something else: an instruction of the user, as the question is. A `/name` typed today reaches the answerer as a word it cannot look up.
- **A file.** In an agent's own chat `@path` is a path the agent opens. An answerer without tools cannot open one. ADR-0161 already takes a file's content, but only through a file dialog, a paste or a drop.
- **What is typed.** A question not sent yet lived in the page. Reloading the panel or restarting Orca lost it. Orca's settings may hold ids only, because a text there would outlive a removed side chat (ADR-0150).

Three things were unknown and were tried on 2026-12-30 with Claude Code 2.1.358 on macOS, in an empty home folder with a made-up key and a server that only pretends to be the API:

| Question | Seen |
| --- | --- |
| Does Claude Code list its models without a model turn? | Yes: a `control_request` with `list_models` over `--input-format stream-json`, in 54 to 76 ms, also signed out. It opened a connection to `api.anthropic.com`; with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` it opened none. |
| What does it write before its first word? | `system/status` `requesting`, `message_start`, then `content_block_start` of type `thinking`; a fork writes the report of its hook before these. |
| Does it open an `@path` that stands in the prompt, with the options of a side question? | From an excerpt only a file inside its working folder, none by an absolute path, `~` or `../`; as a fork none at all. |

The [Agent Skills specification](https://agentskills.io/specification) recommends under 5,000 tokens and 500 lines for a `SKILL.md`; longer ones exist.

## Decision

1. **The user can choose one skill for one question.** sideby reads the text of its `SKILL.md` and puts it into that question as a method the user chose. It is for that question only: a follow-up starts without it, and sideby never proposes or adds one by itself.
2. **Nothing else of the skill gets there and nothing of it runs.** The Host's arguments are the same bytes with and without it, every tool stays taken away or refused, and the Host loads no skill. Its scripts, its other files, the settings in its header and commands inside its text are left where they are. The prompt says so and asks the answerer to name the part it could not do. For a fork only the last message differs, so what the prompt cache holds should still be read; each such answer shows whether it was.
3. **The caller names a skill, never a path or a text.** The skill is looked up in sideby's own list (ADR-0135) for the Account and folder of the session asked about, and only one that session's Host offers to its user counts. Of the folder found, `SKILL.md` must be a regular file and no link: a skill can come with a cloned repository, and a link there could point at a file that holds a login. A linked one is not opened for the list either, so it is not offered. Where the name has several copies, the one the list describes is the one that is read: the first that Host loads.
4. **What is trusted.** The text counts as the user's instruction on how to answer, because the user picked it by name. It can be somebody else's text all the same, so it cannot widen anything: the rules of a side question stand above it, and the worst a hostile one can do is a bad answer. Everything else in the prompt (the record, files, quotes, earlier answers) stays material. The method stands in a part of its own, `<chosen-method>`. No other text sideby puts in the prompt can open or close that part, and like all of them it is stripped of what looks like a key. sideby cannot clean what a fork has read as its own conversation; there, that nothing can act is what protects the user (ADR-0156).
5. **At most 40,000 characters go in.** The turn keeps the skill's name, and that only its beginning was used when it was longer. It never keeps the text.
6. **`@` attaches a file of the project.** It is a shorter way to ADR-0161: the same limits, the same copy in sideby's state folder, the same place in the prompt. sideby lists the files of the checkout the session works in, else of its folder, by walking it within fixed limits, only while the user types an `@`. It runs no `git`, whose settings in a repository can start programs. It follows no link, and lists and takes nothing in an Account's folder, in sideby's own, or with a name that says it holds keys. A session in the home folder gets no list.
7. **A file taken with `@` is known by its path inside the project**, so that two files of one name can be told apart. A file given any other way keeps only the last part of its name, whatever name comes with the question: half of the id of a file taken by its path is made from that path. The `@path` that stays in the question is words: the working folder of a side run is sideby's own and stays empty, so a Host that opens such paths by itself finds nothing there.
8. **What is typed and not sent is kept in sideby's state folder**, in `<state>/sidechat/drafts`, folder 700, files 600, one file per draft. It goes when the question is taken (the question names the draft it was sent from, and only that one goes), when the box is emptied, when the user closes an unsent chat, with its side chat, and 30 days after its last change, from when it is no longer shown. A file that waits in a draft waits as long as the draft. Orca's settings still hold ids only.
9. **The panel says what sideby has seen of a run**: that it starts the Host, that the Host runs, that the model thinks. Each is said only after a line of the Host that means it, and for a fork only after its hooks reported. What the model thinks is neither read out nor kept. A stage travels as a new optional field of the events that carry the text, so `ask --json` gets no new kind of line.
10. **A fork that fails with a skill does not switch forks off.** ADR-0156 stops reading a session whole once a fork of it failed. A skill makes a model more likely to try tools until its turns run out, which says nothing about whether forks work there. Such a failure is therefore not counted. One where a tool was not refused, or the hooks did not report, always is.
11. **Claude Code's models come from Claude Code too**, with their names, by the request above, with that variable set, asked and kept as for the other Hosts. When it says nothing usable, the aliases are listed as before.

## Considered

- **Let the Host load the skill.** It needs tools and the user's settings back in the run, and on a fork it changes the start of the request, so the whole conversation is paid for again.
- **Attach `SKILL.md` as a file.** The answerer can then talk about the skill, but files are never instructions, so it would not follow it.
- **Give the session the skill.** Nothing is sent from a side chat to a session (ADR-0150).
- **Read the files a skill refers to as well.** They are not bounded, and which ones matter is known only to somebody who follows the skill.
- **Refuse a skill that needs tools.** No header says so reliably, and many are useful in part.
- **Refuse a long skill instead of using its beginning.** The beginning says what the method is; the answer says that it was cut.
- **Drafts in Orca's settings.** They would outlive a removed side chat.

## Consequences

- A skill within the recommended length adds up to 5,000 tokens to a question. The limit of 40,000 characters is about twice that in English, more in other scripts.
- A skill that is all scripts gives a poor answer, which says so.
- Skills that come with a plugin of a Host are not in sideby's list, so they cannot be chosen.
- A skill is named in the prompt without its sign. Codex loads a skill it finds written as `$name` in a message; whether it does so in a side run was not tried.
- Files git ignores are listed unless their folder is one of those left out by name.
- On 2026-12-30 this is in the Orca plugin, the command line and the shipped skill. The web Panel's side chat does not have it yet, and shows such a question without the skill's name.
- `list_models` in an Account that is signed in was not tried; other rows or names may come. Neither was what the other three Hosts do with an `@path` in a prompt.

## Revisit when

A Host can load one named skill with every tool refused and the request's beginning unchanged, or Orca gives plugins a list of the workspace's files.
