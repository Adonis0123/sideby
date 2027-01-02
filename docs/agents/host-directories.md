# Host directories and per-entry invariants

These continue the **Invariants** in `AGENTS.md`, and only hold what no check catches: a test, `pnpm lint` or a comment beside the code covers the rest. For a new entry the pattern is one: preview (exit 10), the user's yes, no write through a link, a write only while the file is unchanged since it was read, an exact undo, and the module's row in `scripts/repo-lint/writers.ts`.

## Hook entries, the speed line and their setups

- The hooks and the speed line only read Host files (session record, transcripts, Grok's log) and never write, rename or delete one.
- What they keep goes into sideby's state folder: files 600, through `ownedFolder`, never through a link.
- Of these entries, only the three setups below write into a Host directory, and a setup writes only after the user saw the change and confirmed it.

## Accounts, links and what sideby sends

- Learn that a login expired only from what the Host wrote or answered, never from a token.
- The variables of `proxy.env` exist only in the launched Host process. Which service an API Account calls is what the user said, never read from that file.
- A Portal sets up the Panel only through the options of `createPanelHandler`; it never injects markup.
- The Update Check carries no Account, path or identity.
- An Orca launch link holds no prompt. sideby never sends a side chat's kept conclusion and never writes the skill hint file.
- Say before a merge or a Limit Reset that it cannot be undone.

## network-hook

- A check that throws blocks, like one that cannot tell.

## unattended-hook

- Of a transcript it keeps only the question the turn ended on, as a Pending Decision.
- Desktop Presence reads only the screen lock, the console owner and the idle time, never keystrokes.

## unattended setup agy

- Setup creates `hooks.json` exclusively, and changes it under the settings lock and only while its hash is unchanged.
- Teardown reads the file again right before deleting it, and never removes a parent folder.

## skills anywhere setup agy

- The same file, lock and hash rules as `unattended setup agy`; each entry of sideby's is added and removed by itself.
- `skill-hook` checks only whether a `SKILL.md` is there and reads `exclude` in the CLI's `skills.json`. It never opens a skill, and keeps or logs nothing of the message.

## unattended setup grok

- Teardown removes the hook file only while it matches byte for byte, and the `hooks` folder only when that left it empty.

## speed setup grok

- It never writes through a symlink, and only while the file is unchanged since it was read.
- It creates only the Main Account's missing `config.toml`, mode 600; another Account without one is `blocked`.
- It refuses when `sideby` is missing from PATH or comes from the npx cache.
- Teardown leaves a block found twice, or a wrapped line edited since setup, and says what to fix by hand.
- Teardown deletes a file setup created only when nothing but the block is left.
- Doctor's `[mcp_servers]` merge leaves the status line block alone.

## speed-line

- Of Grok's log it parses only this session's turn phase, complete and failure lines, and uses only their times and phase names.
- It reads no credential; a wrapped command gets only the stdin, environment and working directory Grok gave the status line.

## Tuning, Remote Control, Messages, Advisor and carried trust may write only these keys into a Host directory

- `tune apply`: `autoCompactWindow`. `remote-control`: `remoteControlAtStartup`. `messages inbound`: `crossSessionInbound`. All in Claude's `settings.json`.
- `advisor`: `advisorModel` in `settings.json`, and removing `env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` there.
- Carried trust: one `hasTrustDialogAccepted` mark in `.claude.json`.

## Claude settings writers

- Write `settings.json` only through `writeIfUnchanged`, so a save by Claude Code in between is never lost.

## Host config readers

- Of a `settings.json` or `config.toml`, only the keys a feature names may reach an output, an error, a cache or a record. This covers Codex's model and effort reader and Doctor's `messages.inbound-held` check too.

## Remote Control

- Never turn it on unless the user asks. Never touch `~/.claude.json` for it.

## Antigravity CLI messages

- Deliver directly only to a confirmed `agy acp` Chat, never to a guessed session. Run `orca orchestration send` without a shell.

## pi extension

- It only shows text: it writes no file anywhere and keeps no message text.

## Carried trust

- Never run `git` in the launch folder: an untrusted repository's config can run programs.
- A `.git` file counts only when its `gitdir`, back link, `commondir` and layout all describe a linked worktree of the main checkout. Otherwise write nothing.
- Carry only after `sessionReady` and every `launch.before` let the Launch through.
- Read no `.claude.json` while the setting is off, nor for the Panel's polled state.
- Do not carry when the earlier record of the same file and folder cannot be removed.
- `.claude.json` and the carry records end at mode 600, the record folder at 700.

## Skills and shared memory

- Shared memory at Launch, Skill Scopes, `repoSkills`, manual skills, typing a skill and sending a skill write nothing into a Host directory.
- The skill list and sending a skill never read a credential.
- Shared memory, Skill Scopes and the skill list find the Project from files only and never run `git`.

## Shared project memory

- The Fix reads the Live Sessions again and never trusts what the check read.
- A Live Session holds a Project by its working folder, that folder's real path or its Project. The Fix leaves that Project alone.
- Use the system trash only while HOME is the user's own home by the password database, never by `$HOME` alone. Otherwise use sideby's state folder.
- Never put a memory file's text into a message, a record or any other output.

## `sideby merge`

- Only one action a user confirmed starts a merge. Never call it from Doctor, a Fix, Auto Handoff, `sideby next`, Unattended Mode, the Menu Bar Item or a hook.
- The Panel merges only with `confirm` and the `fingerprint` of the plan it showed.
- Keep these refusals, which no test covers: a duplicate folder that is a link, two folders on two disks, a running desktop app (asked again before the trash), and sideby's config file or state folder found in or through what would go to the trash.
- A session list that fails, or did not read the Account, counts as a running session.
- Never write, link or move a credential file on its own. Read only the Identity fields the Same Login check reads.
- The record never holds a file's content, an Identity, a Login Key or anything from a credential file.
- There is no automatic undo, and no text may promise one.

## Typing a skill's call (Skills tab in Orca)

- Type only when the user clicks that skill, and only into the terminal in front. Ask Orca for it at the click and again right before the keys. Both answers must name the same terminal and Host, at most 2 seconds after the click.
- Type nothing into an Orca Chat or a terminal drawn as one, nor where Orca's answer is missing, new or contradicting, nor while the Host asks something.
- A Host only sideby's own listing names counts only while its process runs. Otherwise a shell gets the keys.
- Never type Enter. Call an unclear answer unclear, and never try again.
- Typing a skill, follow-up skills and `sessions restart` share one lock per terminal.

## Sending a follow-up skill

- `sendSkill` is the only way sideby submits a skill, for every surface.
- Send only when the user clicked that skill on that session, never on a moment, a hover or a focus.

## The Orca plugin

- Act on Orca only through its plugin API, with the capabilities in the manifest, and through documented `orca` commands.
- The Skills tab never runs `orca agent send`, because that submits.
- Never change a plugin's state, drive Orca's window or start a script interpreter to type.
- Use Orca's own client only for `session.tabs.list`, and change nothing in it. Never read, copy or log Orca's token or the file it is in.
- Keep `orca-panel.json` at mode 600.

## Orca Chats through `agy-shim`

- Only sideby's own state may refuse a Chat: an unreadable binding, or an Account that is off, gone or signed out (ADR-0166).
- The relay reads a request's method, id, `sessionId` and `cwd` until the session is accepted, keeps only the handshake lines, and logs none of it.
- Find the Account of a conversation by file name only. Never open Orca's database or a conversation file.
- Never guess between two launches that fit a Chat equally well: take neither, and start without the user's dangerous flags if one is an AI Task.
- Write a binding only after Antigravity accepted the session. Only `sideby orca rebind` replaces one.

## Messages (`sideby send`)

- Deliver only into a session that already runs, through its Host's own channel or Orca. Never resume, copy or start a session to deliver.
- Every folder under `<state>/messages` belongs to the user and is writable by nobody else.
- Never read `CLAUDE_CODE_MESSAGING_TOKEN`.
- Leave the output of `codex queue` unread: it may hold account details.

## Session restart

- Type nothing unless every check of ADR-0112 holds, and check all of it again under the terminal's lock right before the first keystroke.
- Type the second line only when the same shell is back with no child process.
- Never kill a process, write into a Host directory or read a credential.
- When an argument cannot be repeated, name its position, never its value.

## Desktop apps

- Never end an app's process.
- Run every program through `DesktopDeps.exec`, so a test never starts a real app.

## Run Links

- Make no network request.

## Session History

- Never read a credential file.
- agy's usage reader keeps token counts, model and effort labels and step times only, never conversation text.

## Side questions

- Run `screencapture` only on the user's click, and write its picture only under `<state>/sidechat/files`.
- With tools (ADR-0163), sideby itself still writes only under `<state>/sidechat`. What the run changes is what the user asked for.
- The mode is the strictest one seen since the question was asked, and only a prompt the user typed counts for it. Ask nothing before the Host named a mode sideby knows that is no wider; each turn says it again, and one that names more, or acts first, ends the run.
- Claude Code opens `@name` in a message by itself, with no yes and no step. Hand the whole prompt of a run with tools over through `claudeTools.prompt`, which leaves no such name in it, and try that again before a Host or a version line gets tools.
- Without tools the run's folder is `<state>/sidechat/run` and stays empty: Claude Code opens an `@path` that lies in it there too.
- Of a skill the user chose for a question (ADR-0165) read one file: the `SKILL.md` which that name has in sideby's own list for the session's Account and folder, only where the session's Host offers it to its user, never through a link. The name comes from the caller, never a path. Its text goes into that one prompt, between marks, and is kept nowhere.
- List the files for an `@` only while the user types one, inside the session's checkout or folder: run no `git`, follow no link, and show nothing hidden, nothing of an Account or of sideby, and no name that says it holds keys. Check the one that is picked again by its real path.
- A question that was not sent stays in `<state>/sidechat/drafts`, never in Orca's settings or a log.
- The next question that is kept above the box (ADR-0171) is a draft: only its user's press on Send asks it, as any other question at that moment, and never the end of an answer, a reload or anything that finds it on disk. An id that a turn of the side chat carries is refused, judged in the hold of the lock that takes the question.
- An AI never answers for the user. A question sent without a terminal or with `--json` gets `default` at most, and every ask of its run is refused. `sidechat reply --yes` counts only at a terminal, also with `--json`.
- A yes counts once, for the run that asked, by the time it was given. The first decision stands, and a reply that cannot be read is not "no reply yet".
- What cannot be shown whole to the user, or told apart in the answer, is a no. Never pass on a rule the Host suggests, only the call itself.
- Everything the run started ends with it, also when sideby is killed. A process list that cannot be read never means that nothing is left, and a process a list showed gone or replaced is never signalled again.
- A side run can neither ask nor answer a side question, and stays out of every list and count of sessions.
- Remove secrets from steps, inputs and results before they are kept or shown.

## Pending Decision follow-ups

- Look for replies only where Pending Decisions are listed and in the background Panel's refresh, never from a hook, `/api/state` or `sideby unattended`.
- Read no credential and call no model for it.

## Browser sign-ins

- Never open Chrome's `Cookies`, `Login Data` or IndexedDB, nor the Keychain, and make no request.
- A sign-in id never reaches a log or a cache.
- When macOS refuses the read, never work around it or change the permission. Open the Full Disk Access page only on the user's click.

## Panel change feed

- Only watch and match file names; never open or write a watched file.
- A change never makes sideby ask a Host for its Quota more often.

## Shell startup files

- Only `shell-init setup --yes` and `orca setup --yes` write to one, each only its own marked block.

## Orca setup and the `agy` shim

- Besides that block, setup writes only the shim; it never touches `~/.local/bin/agy` or `~/.gemini/antigravity-cli*`.
- Write a linked login file at its target, and refuse one that is not a regular file.
- The shim never runs a `/usage` probe at launch.
- Never open the files in `orca-sessions/`, only list their names: they hold Orca's tokens.
