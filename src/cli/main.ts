#!/usr/bin/env node
// Entry point. Keeps imports lazy so `statusline-tap` (run on every status line refresh) and `handoff-hook` (run on
// every tool call while Auto Handoff is on) start fast.
import { realpathSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const MIN_NODE = [22, 18]

/** `sideby --help`, generated from the Command List (spec §3.38) so it never drifts from the Panel and `sideby commands`. */
async function generalHelp(): Promise<string> {
  const { cliHelp } = await import('../core/cli-commands.ts')
  return cliHelp()
}

/** `sideby <command> --help` for the commands agents use to set up and repair accounts (spec §3.16). */
const COMMAND_HELP: Record<string, string> = {
  ask: 'sideby ask [<text>] [--task free|fix|quota|account|host|plugin|terminal|handoff|theme|menubar|hotkey|network] [--account <ref>] [--terminal <id>] [--surface chat|terminal] [--attach <file>]... [--print] [--json]\nsideby ask --run <id> [--state-dir <dir>]\nsideby ask --spec - [--print] --json\nsideby ask --choices --json\nsideby ask --permissions [checked|account] [--yes] [--json]\nOpen a task in your terminal (or Orca Chat for agy accounts when Orca is selected). --surface chat|terminal overrides config orca.surface for this run. --spec reads a Task Spec (one JSON object, at most 1 MB) from stdin, as a Portal sends it; --choices lists the accounts and terminals a task can use. --attach adds an image (PNG, JPEG, GIF, WebP; up to 20 MB) or a video (MP4, MOV, WebM; up to 200 MB), at most 5. --print prints only the prompt. If opening fails, paste the command into a terminal.',
  terminal:
    "sideby terminal [--set <id>|--custom '<program> … {cwd} … {cmd}'|--unset] [--json]\nList terminals or save your preference; --custom saves and selects your own launch command.",
  key: 'sideby key <account> [--var <NAME>] [--json]\nEnter an API key without echo. Run in a terminal or use the Panel key box.',
  try: 'sideby try <account> [--model <model>] [--yes] [--json]\nSend a short request through the Host. This spends a few tokens. Exit 10 waits for --yes.\n<account> may be a short command; its arguments apply as in sideby run. --model tries another model once.',
  plugins:
    'sideby plugins [--json]\nsideby plugins new <id> [--json]\nsideby plugins check <id|path> [--json]\nPlugins run as you, with your permissions. Only load plugins you trust.',
  new: `sideby new <family> <name> [--api [--vendor <slug>]] [--alias <short>] [--json]
sideby new <family> --next [--api [--vendor <slug>]] [--alias <short>] [--json]

Create an account directory (~/.claude-<name>, ~/.codex-<name>, ~/.grok-<name>, ~/.pi-<name>/agent,
~/.gemini/antigravity-cli-<name> for agy) and link or copy the main account's shared items into it.
\`sideby families <family>\` lists them.

  --next          pick the name: the next number after the highest numbered account (001…007 → 008), else work;
                  without --alias, also add a short command that follows your existing ones (cc007 → cc008)
  --api           API account: also writes an empty proxy.env template (mode 600) for the user to fill in;
                  it gets no numbered short command
  --vendor <slug> with --api: the vendor it calls, in a few letters (ds, kimi, glm); without --alias, the short
                  command is your prefix and the vendor (cc-ds), so it says what it calls
  --alias <short> add a short command for it to the config (it becomes a shell function)

Examples:
  sideby new claude --next --json        # ~/.claude-008 plus cc008 when cc001…cc007 exist
  sideby new claude work                 # ~/.claude-work
  sideby new claude deepseek --api       # then the user fills in ~/.claude-deepseek/proxy.env
  sideby new claude --next --api --vendor ds --json   # ~/.claude-009 plus cc-ds when cc001… exist

Writes: the account directory; the config \`aliases\` and every \`shellInitFile\` when a short command is added.
Next: the user signs in with \`sideby login <account>\` (subscription) or fills in proxy.env (API).
Exit: 0 done; 1 invalid name or alias, directory exists, or partly failed; 2 malformed command line.`,
  alias: `sideby alias add <short> <account> [-- host args] [--json]
sideby alias add <short> --pick <family> [--yes] [--json]
sideby alias rename <old> <new> [--json]
sideby alias rm <short> [--json]
sideby alias list [--json]

A short command starts one account: \`sideby run <short>\`, or just \`<short>\` once your shell loads
\`sideby shell-init\`. Host arguments after -- are added only when it starts through the short command; it is
the same account (same sign-in, same sessions), so do not create an account per model.

A pick command (--pick) starts, each time, the account of that family with the most quota left, the one
\`sideby next\` would pick; when no account has quota data yet it starts the main account. It prints which
account it started. A name that hides a command on PATH (cc is the C compiler on macOS) needs --yes.

Examples:
  sideby alias add cc008 claude:008
  sideby alias add pi-kimi pi:main -- --model kimi-coding/k3
  sideby alias add cc --pick claude      # says first if cc hides a command (exit 10)
  sideby alias rename cc-relay relay      # same account and arguments, new name
  sideby alias rm cc008

Writes: the config \`aliases\` or \`pickCommands\`, every \`shellInitFile\` and the stamp open terminals watch.
A shell that loads eval "$(sideby shell-init zsh)" (\`sideby shell-init setup\` adds that line once) picks up
the change at its next prompt; a shell started before this version needs a new terminal once.
Exit: 0 done (also when it already exists or is absent); 1 invalid, reserved or taken; 2 malformed;
10 a pick command would hide a command on PATH, run again with --yes.`,
  remove: `sideby remove <account|short command> [--yes] [--json]
sideby rm <account|short command> [--yes] [--json]

Move a non-main account's directory (and its desktop app data, if any) to the trash, then remove short
commands, display order, pins, hidden entries, handoff order entries and quota cache pointing to it.
Main accounts cannot be removed (sibling accounts link to them); hide them instead with \`sideby hide\`.
Accounts with a live session or running desktop app are refused until closed.

Without --yes, prints the removal plan and exits 10 without touching disk or config.

Examples:
  sideby remove claude:work
  sideby remove claude:work --yes
  sideby rm cc008 --yes --json

Exit: 0 moved to trash; 1 main account, live session, running desktop app, or error; 10 plan shown, rerun with --yes; 2 malformed.`,
  rm: `Alias for \`sideby remove\`. Run \`sideby remove --help\` for details.`,
  merge: `sideby merge <account|short command> [--yes] [--json]

Fold a duplicate Claude Code folder into the main account. Two folders signed in as the same login share one quota,
so the second folder adds nothing: this moves its sessions and memory into the main account, points its short
commands (and the AI Tasks account, pin and handoff order entries that name it) at the main account, and moves the
folder to the trash, where it stays until you empty it.

Nothing in the main account is replaced: a file that differs is kept beside it under another name. Nothing is deleted.
Only for a Claude Code folder signed in as the same login as the main account (\`sideby list\` marks it "= main").
Codex and Grok Build history does not merge by moving files. A folder with a live session or a running desktop app
is refused until closed. Refused too, before anything changes: a link among the session files of either folder (one
that already leads to the same place in the main account is fine), a part of the main account that lives in the
folder through a link, a folder or file sideby has to read and cannot, and a folder on another disk.

Without --yes, prints the plan and exits 10 without touching disk or config.

Examples:
  sideby merge claude:001
  sideby merge claude:001 --yes
  sideby merge cc001 --yes --json

No automatic undo: putting the folder back from the trash restores only that folder. Its sessions, memory and changed
settings stay with the main account; each merge is recorded in sideby's state folder (merges/), with what moved and
what was changed, so you can move them back by hand.
Exit: 0 merged; 1 refused, or stopped before it finished: name the folder by its account (claude:001) and run it
again to finish, because its short command may already start the main account; 10 plan shown, rerun with --yes;
2 malformed.`,
  disable: `sideby disable [<family|account|short command>] [--keep <accounts>] [--all] [--json]
sideby enable <family|account|short command> [--json]

Pause quota checks, picks, handoffs, AI Tasks and launches for a host family's subscription accounts
(or one account) while keeping session history searchable and shared items intact. API accounts stay
active automatically when a family is paused; disable them individually by account ref. With no target,
prints what is disabled.

  --keep <a,b>  with a family, keep these comma-separated subscription accounts runnable as exceptions
  --all         with a family, clear any saved keep exceptions and pause every subscription account

\`sideby enable\` resumes a disabled family or account and keeps any saved --keep list for a future toggle.
Exit: 0 done or listed; 1 unknown target or bad --keep scope; 2 malformed command line.`,
  enable: `Alias for resuming a disabled family or account. Run \`sideby disable --help\` for details.`,
  login: `sideby login <account> [--private|--default-browser]

Run the host's own sign-in for one account: claude auth login, codex login, grok login. For pi and agy it starts
the host (in pi, type /login; in agy, sign in with Google in the browser). It opens a browser and needs the person
who owns the account, so an agent hands this line to the user instead of running it (in Claude Code:
! sideby login claude:008).

On macOS, a Claude account other than the main one signs in in a private browser window (Google Chrome, Microsoft
Edge, Brave, Chromium or Firefox, the first one installed), so the page does not reuse the login your browser is
already signed in to. --private does this for the main account too; --default-browser uses your usual browser.
Codex opens your usual browser itself and Grok prints its link: sign out of the website first, or copy the link
they print into a private window.

sideby never reads, copies or stores the credentials the host writes.
Exit: the host's exit code.`,
  doctor: `sideby doctor [account|family] [--fix] [--force] [--json]

Check every account's shared items against the main account, credential file modes (600), backup leftovers,
and whether the installed sideby skill matches this version.

  --fix     repair what is safe: add missing links, refresh copies, chmod 600, sync MCP servers; with shared
            memory on (sideby memory), move memory an account wrote on its own into the main account
  --force   with --fix, also let a synced MCP list (json-key) drop entries the account has

--fix never replaces a real file with a link and never changes where an existing link points; those are
reported with the command to run.

Examples:
  sideby doctor --json
  sideby doctor claude:008 --fix
Exit: 0 when nothing fails (warnings allowed); 1 when a check fails.`,
  desktop: `sideby desktop <account> [--json]
       sideby desktop grok-bot:<name> [--remove [--yes]] [--json]

Open the host's desktop app as one account: Claude Desktop for claude accounts, the Codex app (ChatGPT.app) for codex
accounts. Each account gets its own window, side by side with the others; macOS only for now.

The main account opens the app as usual. Any other subscription account opens a new window with that account's
directory (CLAUDE_CONFIG_DIR, CODEX_HOME) and its own app data folder,
~/Library/Application Support/sideby/<family>/<name>/. When that account's window is already open, sideby brings it
to the front instead of starting another one. API accounts are refused: the apps sign in with a subscription only.

Grok Bot signs in with a Cursor account, apart from every account above, so its windows have names of their own:
grok-bot:<name> opens that window, and makes it first when the name is new (a new window, signed out). grok-bot or
grok-bot:main is Grok Bot's own default window. --remove deletes a window you made, which signs it out and deletes
its data on this Mac; it asks for --yes first (exit 10) and refuses while that window is open. \`sideby list\` shows
the Grok Bot windows.

sideby never copies or changes the app, and never closes a window. The first time, sign in inside the new window;
close the app's other windows while you do, because the sign-in may come back to one of them.

Examples:
  sideby desktop claude:work
  sideby desktop cc008 --json
  sideby desktop grok-bot:002
  sideby desktop grok-bot:002 --remove --yes
Exit: 0 opened, brought to the front or removed; 1 not macOS, no desktop app for that host, API account, app not
installed, a bad window name, or the app did not open; 10 --remove without --yes; 2 malformed command line.`,
  sessions: `sideby sessions [<account>|<family>] [--group project] [--json]
       sideby sessions copy <account|session-id> [--as reference|id|resume] [--json]
       sideby sessions copy --self [--as reference|id|resume] [--json]
       sideby sessions open <account|session-id> [--json]
       sideby sessions next [--json]
       sideby sessions open-run <account|session-id> [--json]
       sideby sessions restart <session-id|account|family>... | --all [--yes] [--dry-run] [--json]
       sideby sessions seen <session-id>... [--undo] | --all [--json]

List the sessions every account runs now (Claude Code, Codex, Grok Build, pi): each row shows the Session Label
(account · the host's own title · first 8 of the id), whether it needs you, its directory and when it started.
Sessions that need you come first; under the table, each one that needs you says what it asks, and each new reply shows
how it ends. Codex and pi sessions sideby cannot tie to a running program show the account's
newest session, marked "guessed". Read-only: sideby reads the hosts' session files, never a credential.

--group project lists them project by project, as the Panel and the Orca plugin do: a project is the git repository the
session works in (its worktrees count as the repository), the one you are in comes first, then those with the most
waiting for you, and sessions of Orca bots share one group. Each heading says how many need you, have a new reply or work.

copy puts one session on the clipboard (pbcopy on macOS, wl-copy or xclip on Linux; without one it prints the text):
by default a Session Reference, one sentence that points another AI at the session's record; --as id copies the bare
id, --as resume the command that resumes it. The reference is in English, for the AI that reads it.
When an account runs several sessions, copy lists them: copy one by its id.

open brings a session to the front in Orca: the terminal tab it runs in, an Orca bot's own chat, or, when neither can
be found (another Orca Chat, a Codex session sideby cannot tie to a program), the Orca workspace its folder belongs to. A session that runs
outside Orca exits 1 and says so. It picks the session the way copy does, and its new reply counts as read.

next does the same for the session that needs you, or else for the newest new reply, the replies of Orca bots last. Run
it again for the next one; it goes on also when you did not answer yet.

open-run opens the run report (Run Board) of the task a session works for, when a local orchestrator such as the
agent-dispatch skill says so, with the default program. It picks the session the way copy does.

restart restarts idle Claude Code sessions in their Orca tabs, so they load a new plugin, hook, setting or sideby
version: it types /exit, waits for the session to end, then types the same sideby run <account> -- … --resume <id>
line into that tab. Only sessions started from a shell with sideby run, resume or next, idle, with nothing typed in
their input box; the others are listed with the reason. Without --yes it shows the plan (exit 10, or 1 when none can
be restarted); --dry-run shows it and exits 0; with --yes it exits 0 when every planned session came back, else 1.

seen marks new replies as read, here, in the Panel and in the Orca plugin; --undo makes one new again. A session that needs
you stays marked until you answer it. A reply you already looked at in Orca is read here too.

Examples:
  sideby sessions
  sideby sessions --group project
  sideby sessions cc002 --json
  sideby sessions copy cc002
  sideby sessions copy 61230c3d --as resume
  sideby sessions open cc002
  sideby sessions next
  sideby sessions open-run cc002
Exit: 0 listed, copied, opened, or nothing waits for you (next); 1 no such account or running session, several to choose from, not in Orca, or the session is
in no run (or its report changed or did not open); 2 malformed command line.`,
  history: `sideby history [<words>...] [--project <path|name>] [--category <name>] [--family <id>]
                [--account <account>] [--since today|7d|30d|all] [--group project|category|account|family|day|none]
                [--closed] [--scripts] [--tools] [--limit <n>] [--offset <n>] [--json]
       sideby history show <session-id> [--account <account>] [--before <n>] [--limit <n>] [--json]
       sideby history open <session-id> [--account <account>] [--terminal <id>] [--surface chat|terminal] [--json]
       sideby history projects [--family <id>] [--account <account>] [--since <s>] [--closed] [--scripts]
                [--json]
       sideby history index [--clear] [--json]

Find any past session of any account (Claude Code, Codex, Grok Build, pi), grouped by Project: the git repository it
ran in, with worktrees and subfolders folded into it. Each row shows when it was last active, the account, its title
(the name you gave it, else the host's title, else your first prompt), the project, the branch and its id; with words,
a snippet of where they matched. Every word must match, in the title, project, branch, account, your prompts or the
replies; one- and two-character words work too, and "two words" in double quotes match as one phrase. Results come
best match first, newer ones ahead. --project takes a project's name or any folder in it (. for the current one).
--group lists the sessions under a heading per project, category, account, AI or day; --category keeps one category
when a plugin sorts projects into categories. --closed lists only sessions that ended, the last one closed first;
--since then counts from when they were closed. --limit (at most 500, default 30) and --offset page through the list.

sideby keeps a local search index (the History Index) of each session's title, project, your prompts and the replies,
never tool output, in its state folder (mode 600). The first run builds it (it shows progress); later runs read only
changed files. When the index fills fewer rows than --limit, --tools also reads the session files in scope for tool
output, keeping nothing (the total then counts those matches too; they get foundIn "tools" in --json, and
toolOutputMore says more matched than the page holds). Script and SDK sessions are hidden unless --scripts. config history.index false turns the index off and deletes it; index --clear deletes it.

show prints one session read-only, the newest 200 messages (--before goes further back), tool calls as one line each.
Its last line is the command that continues it where it was (continueCommand in --json): it goes to its folder
and resumes it in the account that holds it. Read-only: sideby reads the hosts' session files, never a credential, and writes nothing there.
To search for the words show, projects or index, put them after --.

Examples:
  sideby history login page
  sideby history --project . --since 7d
  sideby history "fix login" --group day
  sideby history 登录 --family claude --json
  sideby history show 61230c3d
Exit: 0 listed; 1 no such session, project or account, or several sessions match the id; 2 malformed command line.`,
  send: `sideby send <account|session> "<text>" [--image <path>]... [--json]

Tell another running session something, with screenshots if you like. <account> is a short command or ref whose
account runs one session now; <session> is a session id or its first 8 characters (see \`sideby sessions\`).
sideby first keeps the message as a file in its state folder (mode 600), with each screenshot copied next to it.
Then a Claude Code session gets it at once through Claude Code's own messages between sessions, with a first line
naming who sent it and one line per screenshot path. Codex, Grok Build and pi have no channel sideby can deliver to
yet: sideby copies one line to the clipboard ("Read the message sideby kept for you at <file> ...") and says which
tab to paste it into. A Claude session in bypass permission mode holds the message until you approve it in its
terminal (about 5 minutes); \`sideby messages inbound accept\` makes it show them at once.
Screenshots: PNG, JPEG, GIF or WebP, up to 20 MB each. Run it inside a session and the message names that session as
the sender and ends with a Reply line the other AI can answer with. "Not confirmed" means sideby handed it over but
could not tell whether it arrived: look at that session before you send it again. Your text is sent as you wrote it; what sideby adds
around it is in English.

Examples:
  sideby send cc002 "the tests pass now, go ahead and release"
  sideby send 61230c3d "this is the error I see" --image ~/Desktop/shot.png
  sideby send codex:team "read the plan in docs/plan.md" --json
Exit: 0 delivered, not confirmed, or kept for pasting; 1 no such running session, several to choose from, or a screenshot sideby
refuses; 2 malformed command line.`,
  sidechat: `sideby sidechat ask <session> "<question>"|- [--account <a>] [--model <m>] [--effort <e>]
                           [--read whole|part] [--quote "<text>"]... [--file <path>]... [--skill <name>]
                           [--follow] [--session-account <a>] [--tools] [--json]
       sideby sidechat ask --chat <chat> "<question>"|-
       sideby sidechat list [--session <session>] | show <chat> | stop <chat> [--turn <id>]
       sideby sidechat reply <chat> [--yes | --no]
       sideby sidechat remove <chat> [--rev <n>] [--yes]
       sideby sidechat keep <chat> [--turn <id>,<id>] ["<text>"|-] [--rev <n>] [--yes]
       sideby sidechat keep <chat> --clear [--rev <n>] [--yes]
       sideby sidechat take [<chat>] [--again]
       sideby sidechat use --session-account <a> (--account <a> [--model <m>] [--effort <e>] | --follow)
       sideby sidechat accounts [--family <family>] [--session <session>] [--session-account <a>] | models <account>

Ask about a session while it works, without interrupting it. sideby reads that session's record and one of your own
accounts answers from it, in its own tool and with its own login; the answer costs that account one model call, and
more when it uses tools. The session you ask about sees nothing and its record is only read.
Claude Code, when it answers about a session of its own service, can use the tools and skills of that session, in its
folder and with its permission mode: it can look at files, pages and other sessions, and changes something only when
you ask for it. In a terminal this is on, and what needs a yes is asked there. Without a terminal, or with --json, it is
off unless you add --tools; the permission mode is then \`default\` at most, and what needs a yes is refused. Every other
answer comes without tools: it cannot read files, change anything or run commands.
reply answers what a side chat waits for, also one of a panel. --yes counts only in a terminal: anything else that runs
it is shown what is asked (exit 10), for you to answer. --no counts everywhere.
<session> is a session id or its first 8 characters (\`sideby sessions\`, \`sideby history\`), or an account that runs
one session now; --session-account says which account's session when two accounts have the same id. "-" reads the
question from standard input.
Unasked, the answer follows the session: its own account, model and effort, or another account of the same service when
that one cannot answer. When none can, sideby picks nobody; \`accounts\` lists the others.
--account, --model and --effort choose another and are remembered for sessions of that service, as \`use\` does without
a question; --follow goes back to the session's own. An account of another service is used only when named. Claude Code, Codex subscriptions, Grok Build and Antigravity CLI can answer; any session sideby
can read can be asked about. When another tool answers, its vendor gets the excerpt; things shaped like keys are
taken out first.
stop --turn <id> stops only that question.
--read whole answers from the whole conversation, by a copy of the session that leaves no trace in it: only for Claude
Code, with the session's own account and model, while its prompt cache is fresh. Anything else, and --read part, answers
from the last part of it. The choice is remembered; \`accounts --session <session>\` says what is possible now.
--quote gives text the question is about, beside it; up to 4, each of at most 1,000 characters.
--file attaches a picture (PNG, JPEG, GIF, WebP, up to 4 MB) or a text file (up to 200 KB), up to 4; a follow-up still
sees them. Antigravity CLI takes no pictures. sideby keeps a copy with the side chat and deletes it with it.
--skill answers this one question in the way a skill of the session's own tool describes, by its name
(\`sideby skills list --account <a> --dir <folder>\` lists them). Only the text of its SKILL.md goes in, up to 40,000
characters: nothing of it runs, and the answer says which step it could not do. A follow-up starts without it.
keep saves a conclusion of a side chat for a session to read: the answers you name with --turn (the last one without
it), or your own text. A side chat has one. To replace or delete it, or the side chat with it, add the --rev the
preview gives: when it changed since, nothing is done. sideby sends it nowhere: tell the session to run
\`sideby sidechat take <chat>\`. take gives the text once, then says when it was taken; --again gives it once more.
Without a chat, take finds what was kept from side chats about the session that runs it.
An API account always uses the model in its own settings, so it takes no --model and --effort.
With --json, ask prints one JSON object per line: start, delta (\`at\` is where its text begins in the answer; with a
\`stage\`, waiting or thinking, there is no text yet), step, end.

Examples:
  sideby sidechat ask 61230c3d "what is it doing now, in plain words?"
  sideby sidechat ask 61230c3d "why did it change the config?" --account codex:team
  sideby sidechat ask 61230c3d "is this error from its change?" --file screenshot.png
  sideby sidechat ask 61230c3d "is the plan sound?" --skill review-plan
  sideby sidechat use --session-account claude:work --account claude:work --model haiku
  sideby sidechat ask 61230c3d "what do the other sessions of this project do?" --tools
  sideby sidechat keep 5ade0c4a00000001 --yes
Exit: 0 answered or done; 1 no answer (the message says what to do next); 2 malformed command line; 10 shown, waits
for --yes.`,
  messages: `sideby messages [--to <account|session>] [--limit <n>] [--json]
       sideby messages inbound [accept|undo] [--yes] [--json]

List the messages you sent with \`sideby send\`, newest first: to which session, and how far each got (delivered,
read once it shows in the target's record, needs paste, or Not confirmed: it may still show up, so check the session
before you send it again).

inbound shows, for each Claude account, its crossSessionInbound setting: accept shows a message from another session
at once; hold, or no setting in a session in bypass permission mode, waits for you to approve it and drops it after
about 5 minutes; refuse drops it. accept shows the change to each settings.json (only that key) and writes it with
--yes; a file shared by several accounts is written once, a "refuse" or any other value is left alone and named. undo puts
back exactly what was there, while the key still holds what sideby wrote.

Examples:
  sideby messages
  sideby messages --to cc002 --json
  sideby messages inbound accept --yes
Exit: 0 listed or changed; 1 a file could not be changed or nothing was changed; 10 a change was shown and waits for --yes; 2 malformed
command line.`,
  edit: `sideby edit <account> [--path] [--with <editor>] [--json]

Open the account's own settings file in your editor: settings.json for claude, pi and agy accounts, config.toml for
codex and grok accounts. By default it opens with the system's default program (the default text editor on macOS, the
Windows default program on WSL, xdg-open on other Linux). Config editor (cursor, vscode, windsurf or zed; system is
the default) opens it in that editor instead, through the editor's own command line; --with <editor> does so once.
--path only prints where the file is.

If your default text editor shows a window of its own but not the file (current Cursor shows its Agents window),
choose the editor: sideby config set editor cursor.

sideby reads nothing of the file and never changes it; your editor does. When the file is a link (accounts that
share their settings with the main account), it says where the real file is and which accounts the change affects.
A missing file is not created: the message says how to get one.

Examples:
  sideby edit claude:work
  sideby edit claude:work --with vscode
  sideby edit cc008 --path
Exit: 0 opened (or printed with --path); 1 no settings file, the family names none, or it could not be opened; 2
malformed command line or an unknown editor.`,
  autostart: `sideby autostart [on|off] [--yes] [--json]

Start the panel in the background when you log in, so it already shows fresh quota when you open it. It never
opens a window or a browser and never starts a host. It starts this Node and this sideby with ui --background:
on macOS from a LaunchAgent (~/Library/LaunchAgents/dev.sideby.panel.plist), on Linux from an autostart entry
(~/.config/autostart/dev.sideby.panel.desktop, run by desktop sessions), and under WSL from sideby-panel.vbs in
the Windows Startup folder, when you sign in to Windows.

Without on or off it says whether it is on, off, out of date (the Node or sideby it starts was moved) or blocked
by a file that is not sideby's. on and off show the file and the launchctl command first; --yes does it.
\`sideby update\` and \`pnpm local\` keep an existing login item pointing at the sideby in use.

Examples:
  sideby autostart --json
  sideby autostart on --yes
  sideby autostart off --yes
Exit: 0 shown, done or nothing to change; 10 a change was shown and waits for --yes; 1 refused (not macOS, sideby
in the npx cache or a temporary folder, a file that is not sideby's) or failed; 2 malformed command line.`,
  menubar: `sideby menubar [on|off] [--yes] [--json]
sideby menubar snapshot [--refresh | [--looking] [--ask <account>] | --cached [--refreshing-since <ISO> | --unattended-only]] [--lang en|zh] [--json]
sideby menubar start <account> [--json]
sideby menubar reset <account> [--json]
sideby menubar hotkey [<keys>|off|default] [--json]
sideby menubar sort [order|room] [--json]

Show quota in the macOS menu bar: a gauge with one percent, how much the account sideby would pick next has used
in your tightest tool (orange from 60%, red from 85%). Click it for every account's 5-hour and 7-day quota; click
an account to start it in your preferred terminal. It runs the system's osascript, starts at login and has no Dock
icon. macOS only for now (a LaunchAgent, ~/Library/LaunchAgents/dev.sideby.menubar.plist).

Without on or off it says whether it is on, off, out of date or blocked by a file that is not sideby's. on and off
show the file first; --yes does it. snapshot prints what the menu shows (the menu bar item runs it every 2 minutes).
start opens an account in your preferred terminal, as clicking it does. reset is what "Use a reset…" under an
account runs: it opens the panel on that account's confirmation (Codex) or the vendor's page (Claude Code), and
never uses a reset itself. hotkey shows or changes the shortcut that
opens the menu from anywhere (⌥X by default): opt, cmd or ctrl, any of shift, and one letter or digit; off turns
it off. A running menu bar item takes the new one within seconds, without a restart. sort shows or changes how each
tool lists its accounts: order (default) puts pinned accounts first, then the recommended one, then your order;
room puts pinned accounts first, then the rest by available quota, as sideby next ranks them.

Examples:
  sideby menubar on --yes
  sideby menubar snapshot --json
  sideby menubar start claude:work
  sideby menubar hotkey ctrl+opt+s
  sideby menubar sort room
  sideby menubar off --yes
Exit: 0 shown, done or nothing to change; 10 a change was shown and waits for --yes; 1 refused (not macOS, sideby
in the npx cache or a temporary folder, a file that is not sideby's), failed, or the terminal did not open; 2
malformed command line.`,
  theme: `sideby theme [list] [--json]
sideby theme use <name> [--json] | sideby theme use --undo | sideby theme use default
sideby theme check <name|file> [--json]
sideby theme preview <name|file>
sideby theme import <file> [--id <name>] [--yes] [--json]
sideby theme export <name> [--out <file>] [--json]
sideby theme remove <name> [--yes] [--json]

The Panel's colors. Built-in Themes: teal (default), leaf, celeste, claude and codex. A Theme File is JSON in
<config>/themes/<name>.json:
{"schemaVersion": 1, "name": "My blue", "base": "celeste", "accent": "#2f7fbf", "light": {...}, "dark": {...}}
base and accent are optional; light and dark take the same tokens as a Portal Theme. Files hold colors only, never code.
check reports text and control contrast in light and dark with a value that would pass (exit 1 when any fails); the
Panel moves failing colors itself. preview shows a Theme once in the running Panel without switching. Exit 10: import
over an existing name or remove waits for --yes.`,
  config: `sideby config get [<key>] [--json]
sideby config set <key> <value> [--yes] [--json]
sideby config unset <key> [--yes] [--json]

Read or change any setting in sideby's config file. <key> is a dot path such as handoff.threshold or panel.theme;
\`sideby config get\` lists every key with its value, what it does and the values it takes. A value is read as
JSON when it parses (90, true, ["cc002","codex001"]), otherwise as text (dark).

set and unset show the change first; --yes saves it. The whole file must still be a valid config, and other keys
and their order are kept. A plugin's own settings are not read or changed here (they may hold secrets), only
plugins.<plugin>.enabled. accounts.<family>:<name>.args takes only the model and effort arguments, as
\`sideby model\` does.

Examples:
  sideby config get --json
  sideby config set panel.theme dark --yes
  sideby config set handoff.threshold 90 --yes
  sideby config unset panel.language --yes
Exit: 0 shown, saved or nothing to change; 10 a change was shown and waits for --yes; 1 not a key, a value the key
does not take, or the file changed meanwhile; 2 malformed command line.`,
  network: `sideby network [check|diagnose] [--json]
       sideby network allow <country>... [--yes] [--json]
       sideby network on|off [--yes] [--json]
       sideby network ip [--json]
       sideby network ip lock|clear [--yes] [--json]
       sideby network ip add|remove <ip>... [--yes] [--json]

Network check: before sideby starts a Claude or Codex account, and before each prompt and tool call in a session
it started, check the country the requests leave from. When it is not one you allowed, or cannot be told within 3
seconds (the proxy is off, the network is down), stop and say what to do. It guards against a proxy that stopped
or a node in the wrong country; it does not make use from an unsupported region allowed.

sideby asks the vendor's own https://api.anthropic.com or chatgpt.com /cdn-cgi/trace, through the
account's proxy settings, with no credential, account or identity, and keeps only the country and a hash of the
address in its cache. Results are reused for 60 seconds. Off by default; off in CI. Sessions started without sideby
(running claude or codex directly) are not checked. API accounts are never checked.

Optionally the exit IP can be limited too: with a list of allowed IPs, requests go through only when the country is
allowed and the exit IP is one of them. The list is kept in clear in the settings file; block messages never show an
address. An empty list (the default) means any IP.

network        shows the setting and the newest result per address (no request)
network check  asks every address now
network diagnose  offline and read-only: redacted proxy or direct, local TCP listener, and cached Guard state
allow          sets the allowed countries (two letters, such as US JP); on and off turn it on and off
ip             lists the allowed exit IPs (no request)
ip lock        asks api.anthropic.com and chatgpt.com for the current exit IP and adds it (both, when they differ)
ip add|remove  adds or removes exit IPs you type; ip clear removes them all (any IP again)
Only a loopback listener is probed; remote proxies are not resolved or connected.
A reachable TCP listener does not prove the proxy protocol works. SOCKS is shown but Guard supports HTTP CONNECT only.
To skip it once: sideby run <account> --ignore-network (also sideby next --ignore-network).

Examples:
  sideby network allow US JP --yes
  sideby network on --yes
  sideby network ip lock --yes
  sideby network check
  sideby network diagnose --json
Exit: 0 shown or changed; 10 a change was shown and waits for --yes; 1 a country code or IP address that is not one,
on with no country allowed, or ip lock that could not find the current exit IP; 2 malformed command line.`,
  unattended: `sideby unattended [status] [--json]
       sideby unattended on [--for <n>h|<n>m | --until <HH:MM|date and time> | --slot-end] [--json]
       sideby unattended off [--json]
       sideby unattended pause [--for <n>h|<n>m | off] [--json]
       sideby unattended ask-while-here [on|off] [--json]
       sideby unattended when-away [on|off] [--json]
       sideby unattended setup <family> [--yes] [--json]
       sideby unattended teardown <family> [--json]
       sideby unattended schedule [add --days <days> --from HH:MM --to HH:MM [--name <name>] [--at <n>]] [--json]
       sideby unattended schedule remove <n> | preset weeknights [--json]
       sideby unattended wait [<minutes>|off] [--json]
       sideby unattended pending [--all] [--project <name>] [--urgent] [--json]
       sideby unattended pending seen <id> | --ids <a,b> [--undo] [--json]
       sideby unattended pending done <id> | --ids <a,b> | --all | --replied [--project <name>] | --project <name> [--json]
       sideby unattended pending reopen <id> | --ids <a,b> [--json]
       sideby unattended defer "<text>" [--json]

Unattended Mode: sessions sideby starts (and agy after \`setup agy\`) proceed without stopping to ask when
Unattended Policy authorizes it and neither Desktop Presence (\`ask-while-here\`) nor an Attended Session overrides it.
While effective unattended mode is active, a Claude, Codex or Antigravity CLI session is not allowed to ask a
question: the model takes the recommended option where it can be undone, and skips anything hard to undo (deleting,
sending, publishing, deploying, paying) unless your own rules or project docs give standing permission for that kind
of action. Each question it could not ask, and each thing it skipped (\`defer\`), is kept as a Pending Decision for
when you are back.
In Claude sessions, a permission prompt Claude Code is about to show (a command it wants a person to confirm, also in
a subagent) is answered with "no" and how to do it without one, and kept as a Pending Decision too. A Claude turn
that failed for a passing reason (an overloaded server, a dropped connection, a rate limit that is not a used-up
Quota) is started again after 1, 2, then 4 minutes; after three it is kept as a Pending Decision. Codex's own
approval prompts are not covered, and dialogs already shown in Codex or agy before stepping away keep waiting.

If nobody answers (\`wait\`): a question or permission prompt that a Claude session shows while you are there (you
typed in it within 30 minutes, or Unattended Mode is off) waits for you. Once it has waited 10 minutes (\`wait
<minutes>\`, 1 to 120) or the local screen stays locked continuously for 60 seconds while Unattended Policy still
authorizes action, the session goes on as above: the recommended choice where it can be undone, the prompt answered
"no", never "yes". A turn that ended on a question in plain text goes on the same way. Each is kept as a Pending
Decision with how long it waited. \`wait off\`: questions wait for you however long.

When it is on: during a Slot of the Schedule (local days and times; an end before the start is the next day; with
\`ask-while-here on\`, slots pause while your local macOS screen is unlocked with input inside 10 minutes), from \`on\`
until the time you choose (at most 72 hours), with \`when-away on\` when your local macOS console locks or is idle
10+ minutes outside a Slot, or for one session started with \`--unattended\`. \`pause\` pauses both automatic rules (in
a Slot until it ends, outside a Slot for 1 hour, or \`--for <duration>\`; \`pause off\` resumes them). \`off\` outside a Slot
turns off manual mode or pauses active \`when-away\` for 1 hour; during a Slot it pauses until that Slot ends.

It covers Claude and Codex sessions sideby starts after the first use (sideby adds its hooks to them; nothing is
written into the account folders), plus all local Antigravity CLI sessions once you run \`sideby unattended setup agy --yes\`
(adds one named key to ~/.gemini/config/hooks.json; undo with \`sideby unattended teardown agy\`), and Grok Build
sessions once you run \`sideby unattended setup grok --yes\` (adds ~/.grok/hooks/sideby-unattended.json). Codex runs the hooks
once you trust both \`unattended-hook\` entries in /hooks. pi, desktop apps and Claude/Codex sessions started
without sideby are not covered. Pending Decisions stay on this computer; \`pending done\` marks them done, and they are
deleted 30 days later. \`defer\` keeps a line from inside a session ("deploy left for the user"), naming the open one
its session kept in the last 15 minutes (\`attachTo\`); records of one session kept close together are listed as one
card with one Done for them all. With SIDEBY_EVAL=1 (an eval run) nothing is kept.

\`pending\` lists them by project (the repository of the folder the session worked in; a worktree counts as its
repository), untouched ones first. "You wrote in the session afterwards" means you typed in that session after it
was kept, read from the session's own record (Claude and Codex); it does not tell whether that finished it, so look
at each one before marking it done. \`done <id>\` or \`--ids <a,b>\` marks the ones you checked; \`--replied\` marks
every one you wrote in afterwards, \`--project <name>\` keeps to one project, and \`done --project <name>\` marks a
whole project. \`reopen\` puts back one marked done by mistake.

\`pending --urgent\` lists only the ones that wait for your go-ahead: untouched, and asking to deploy or release,
send a message, push or merge into a shared branch, delete, change production or pay (fixed rules, no model). The
Panel's "Waiting for your OK" list, the Menu Bar Item and a Portal badge show the same count. \`seen <id>\` says you
looked at one: it stays open, it just stops counting in the badge (\`--undo\` counts it again).

--days takes mon…sun, ranges and lists: mon-fri, sat,sun, fri-mon, weekdays, daily. Each change prints its undo.

Examples:
  sideby unattended on --until 07:30
  sideby unattended schedule preset weeknights
  sideby unattended schedule add --days sat,sun --from 01:00 --to 09:00 --name "Weekend nights"
  sideby unattended wait 30
  sideby unattended pending
  sideby unattended pending --project shop
  sideby unattended pending --urgent
  sideby unattended pending seen <id>
  sideby unattended pending reopen <id>
  sideby unattended setup agy
  sideby unattended setup grok
  sideby unattended defer "deleting the old branch is left for the user"
Exit: 0 shown or done; 10 setup preview waits for --yes; 1 no such Slot or Pending Decision, or blocked setup; 2 a time or option it does not take (the message says
which to use).`,
  progress: `sideby progress [status] [--json]
       sideby progress on [--every <minutes>] [--json]
       sideby progress off [--json]

Progress reminders: while a Claude session sideby started waits on background work (subagents, long commands),
sideby wakes it now and then so it tells you in one or two sentences what it waits for, how long, and whether
there is new output. Off by default: each reminder is one model turn, which reads the whole conversation, so it uses
quota. No reminders while the session is unattended, or while a turn is running.

\`on\` turns them on (every 30 minutes, or --every <minutes>, 1 to 240); \`off\` turns them off. Turning them on reaches
Claude sessions sideby starts from now on; turning them off or changing the interval also reaches running ones. Only
sideby's config is written, so there is no preview; each change prints its undo. Codex is not covered: it has no
way for sideby to wake a waiting session. Grok, pi and sessions started without sideby are not covered either.

Examples:
  sideby progress on
  sideby progress on --every 15
  sideby progress off
Exit: 0 shown or done (also when nothing changed); 2 an interval or option it does not take.`,
  speed: `sideby speed [--json]
       sideby speed setup grok [<account>...] [--yes] [--json]
       sideby speed teardown grok [<account>...] [--yes] [--json]

Show the output speed (\`62 tokens/s\`) inside your AI sessions. Without a subcommand: for each AI you have an account
of, whether its sessions show it. Claude Code and pi show it in sessions sideby starts (config claudeMod, piMod; on by
default). Grok Build shows it in its status line once \`sideby speed setup grok\` adds that to each Grok account's
config.toml: the speed of each finished turn, output tokens over the time the model spent writing them (thinking
included; waiting for the first token, hooks and tools left out). An account whose own status line runs a command keeps
it: that command runs inside sideby's, its output unchanged, with the speed on the line under it; a built-in or
turned-off one is skipped. Setup changes nothing else in the files; \`teardown\` takes those lines back out.
Both show the change first and make it with --yes; Grok shows the change after it restarts. Name accounts to change
only those (an undo passes back the accountsChanged of the step it undoes). Codex and Antigravity CLI cannot show it
yet.
Exit: 0 shown or done; 10 a change was shown and waits for --yes; 1 nothing could be changed (the reason is printed).`,
  trust: `sideby trust [--dir <path>] [--json]
       sideby trust on|off [--yes] [--json]
       sideby trust undo [--yes] [--json]

Carry folder trust between Claude accounts. Claude Code asks "Is this a project you created or one you trust?" in
every account that has not trusted a folder yet, and its default answer ends the session. With this on, before
sideby starts an interactive Claude session (sideby run, short commands, pick commands, next, Auto Handoff, AI Tasks,
Unattended Mode), when that account does not trust the folder and another of your Claude accounts does, sideby
copies that one trust mark into the account's .claude.json, so Claude Code does not ask again. It reuses only trust
you already gave; it never trusts a folder none of your accounts trusted. Each copy prints one line.

Which trust counts, by Claude Code's own rules: in a git repository, the trust of the repository's main checkout (a
linked worktree uses its main checkout's); elsewhere, the trust of the folder or a parent folder (never your home
folder or /). When sideby cannot tell from the files (a submodule, a separate git folder), it copies nothing. It never
runs git in the folder. A headless run (-p) and \`sideby login\` copy nothing.

Without a subcommand: whether it is on, the marks sideby copied, and, while on, whether each Claude account trusts
the folder (--dir, default the current one); nothing of .claude.json is read while it is off. \`on\` and \`off\`
change config claude.carryTrust; turning it off keeps what was copied. \`undo\` takes the copied marks back, each
only while it still holds what sideby wrote. Each shows the change first and makes it with --yes.

Examples:
  sideby trust on --yes
  sideby trust --dir ~/code/app
  sideby trust undo
Exit: 0 shown or done; 10 a change was shown and waits for --yes; 1 undo left a mark it could not change (the line
says why); 2 malformed command line.`,
  memory: `sideby memory [--dir <path>] [--json]
       sideby memory on|off [--yes] [--json]

Share Claude's project memory between your Claude accounts. Claude Code keeps what it learns about a project (auto
memory) per account, so a second account starts without it. With this on, every interactive Claude session sideby
starts in an account other than the main one (sideby run, short commands, pick commands, next, Auto Handoff, AI
Tasks, Unattended Mode) reads and writes the main account's memory for that project
(~/.claude/projects/<project>/memory): sideby passes that folder as autoMemoryDirectory in its own --settings file.
The project is the git repository's main checkout (a linked worktree and every subfolder share it), elsewhere the
folder itself, as Claude Code names it; sideby never runs git in the folder.

Memory an account wrote on its own (a session started with plain claude, or by an app) stays in that account until
\`sideby doctor --fix\` moves it into the main account: a project the main account lacks moves whole; a file that
differs is kept beside the main one as <name>.<account>.md; MEMORY.md gets the lines it lacks; the emptied folder goes
to the trash. A project where a session of that account is running waits until it ends.

Without a subcommand: whether it is on, what Doctor moved, and, while on, where this folder's memory goes (--dir,
default the current one) and which projects still wait to be moved; nothing of the account folders is read while it
is off. \`on\` and \`off\` change config claude.shareMemory; each shows the change first and makes it with --yes.
Turning it off stops passing the folder; the memory already in the main account stays there. A headless run (-p),
the main account itself and a session given its own --settings keep their own memory (the launch says so).

Examples:
  sideby memory on --yes
  sideby memory --dir ~/code/app
  sideby doctor claude --fix
Exit: 0 shown or done; 10 a change was shown and waits for --yes; 2 malformed command line.`,
  skills: `sideby skills list [--dir <path>] [--family <id>] [--account <a>] [--untried] [--limit <n>] [--json]
       sideby skills workflow [<id>|auto] [--dir <path>] [--yes] [--json]
       sideby skills manual [<name>...] [--off] [--dir <path>] [--account <a>] [--yes] [--json]
       sideby skills [--dir <path>] [--json]
       sideby skills apply [--dir <path>] [--off] [--yes] [--json]

sideby skills list: the skills a session in the current folder (--dir) can use, newest first, each with one line on
when to use it and what to type. --family (claude, codex, grok, pi, agy) lists only what that tool loads, and --account
reads that account's own folders; without either, every tool you have an account of. A skill sideby or the tool itself
turns off in the folder is marked, not left out. --untried keeps the ones added in the last 30 days that no prompt of
yours in the Session History calls yet (skills the AI picked by itself do not count). The line is the skill's own
description, or "when" from
~/.config/sideby/skill-hints.json, an optional file any tool (or you) may write:
{"schemaVersion": 1, "skills": {"deploy": {"when": "...", "say": "...", "note": "...", "installedAt": "2026-01-31",
"scene": "Ship", "moments": ["turn-finished"]}}, "flow": [{"branch": "Code", "steps": [{"step": 1, "nodes":
[{"label": "Ship it", "skills": ["deploy"]}]}]}], "scenes": [{"name": "Ship", "skills": ["deploy"], "note": "..."}]}.
"flow" is the steps of your work, a workflow; the search finds a skill by its "scenes" too; "moments"
(returned, turn-finished) lets Orca offer the skill on a session that waits.
It reads folders and the header of each SKILL.md only; it starts no tool and writes nothing.

sideby skills workflow: the workflows that fit your skills here, and the one your Skills lists show (Orca, the panel).
With an id, shows another one (config skillWorkflow; \`auto\` lets sideby pick). Yours come first: "flow" above, and one
file each in ~/.config/sideby/workflows/<id>.json: {"schemaVersion": 1, "name": "Write an article", "flow": [...]}.

sideby skills manual: the skills only you call. Name some to add them (--off moves them back): Claude Code sessions
sideby starts from then on, in any folder, do not show them to the AI, so they take no room and are not picked by
mistake; /<name> still runs them. Codex, Grok Build, pi and Antigravity CLI still show them (Codex can only turn a skill
off, which would stop $<name> too). A skill whose own SKILL.md says disable-model-invocation: true is listed as set by
the skill itself. The choice is config manualSkills; no skill file is changed.

Show your skill scopes: skills that belong to some folders only. A Claude Code or Codex session sideby starts (sideby
run, short commands, pick commands, next, Auto Handoff, AI Tasks, headless runs too) in a git repository outside
every path of the scopes that list a skill does not see that skill: Claude Code gets skillOverrides "off" in sideby's
own --settings file, Codex gets -c skills.config=[{name=...,enabled=false}]. The project is the repository's main
checkout (a linked worktree counts as its main checkout, wherever it lives); a Codex -C/--cd folder counts instead of
the current one. sideby never runs git in the folder.

Repository skills on demand (config repoSkills): for a repository whose main checkout is an entry's root, a session
sideby starts in it or in one of its worktrees lists the folder names in that checkout's own .claude/skills and
.agents/skills (a worktree its own); those not in keep go to Claude Code as skillOverrides at the entry's others
(user-invocable-only by default: the AI does not see them, /<name> still runs them; or name-only, or off) and to
Codex as enabled=false, in the same --settings file and the same -c as the scopes. A skill a scope turns off stays
off. When the folders cannot be read, nothing is added.

An entry's collapse ({"<skill>": "name-only" | "user-invocable-only" | "off"}) lists any skill less in that
repository and its worktrees: your own, a scoped one, or one it ships (even one in keep). Where lists name one skill,
the strictest mode wins (off, then user-invocable-only, then name-only). Codex has no name-only: a name-only skill the
checkout does not ship stays listed there; the others are enabled=false.

Every skill stays visible outside any git repository, where sideby cannot tell the project (a submodule, a separate
git folder), in a session given its own --settings (Claude) or -c skills.config (Codex; the launch says so), and in
sessions sideby does not start (plain claude, a resume of a main-account session, other apps); a resume routed to
the account holding the session hides as usual. Other tools (Grok Build, pi) keep their skills as they are, unless a
skill manager turns some off in that tool everywhere.

Antigravity CLI has no per-session switch: it reads .agents/skills.json in the checkout ({"exclude": [...]}, which
turns a skill off by folder name everywhere, your own skills of that name too). sideby skills apply writes that file,
holding what Codex would turn off there, into the main checkout and every linked worktree of the repository --dir lies
in (a repoSkills entry must name it), and adds two lines to its .git/info/exclude so git does not list the file. From
then on, whenever sideby starts a session (any AI) in a checkout of that repository (a new worktree too), it brings
the file there up to date first, and removes it once no entry names the repository; Antigravity started some other way (Orca's own chat, plain agy) reads the file as it is.
sideby only writes a file that is missing or one it wrote (its bytes exactly as sideby renders them); any other file
is left alone and shown. --off removes sideby's files and lines. Antigravity has no on-demand mode: those skills are
off there until the entry keeps them.

Without options: the skills only you call, the scopes, the repoSkills roots (how many skills each keeps and lists on
demand) and what a session in the current folder (--dir) gets. Change the last two with sideby config set skillScopes
'<json list>' or sideby config set repoSkills '<json list>' (it shows the change first and makes it with --yes); entries are
{"name": "work", "paths": ["~/work"], "skills": ["deploy"]} and
{"root": "~/work/api", "keep": ["deploy"], "others": "user-invocable-only", "collapse": "lint": "name-only"}.

Examples:
  sideby skills list --family codex
  sideby skills list --untried
  sideby skills manual deploy --yes
  sideby skills --dir ~/code/app
  sideby config set skillScopes '[{"name":"work","paths":["~/work"],"skills":["deploy"]}]'
  sideby config set repoSkills '[{"root":"~/work/api","keep":["deploy"]}]'
  sideby skills apply --dir ~/work/api --yes
  sideby skills apply --dir ~/work/api --off --yes
Exit: 0 shown or done; 10 a change was shown and waits for --yes; 1 no such skill, not a repository or no repoSkills entry names it;
2 malformed command line.`,
  browser: `sideby browser [--enable|--disable] [--yes] [--json]
       sideby browser open <account> [--profile <folder|name>] [--json]
       sideby browser set <account> <folder|name> [--json]
       sideby browser set <account> --auto [--json]

Find which Google Chrome browser user signed in to each account's website (claude.ai for claude accounts,
chatgpt.com for codex accounts, the website a plugin family declares), and open the website in that browser user.
macOS and WSL only for now.

Everything is read on this computer and sent nowhere. sideby reads each browser user's name, the key names (never
the values) claude.ai, chatgpt.com, grok.com and plugin websites keep in that browser user's Local Storage, and the account id
in each Claude, Codex, Grok or plugin login file, only to compare. It never opens cookies, saved passwords or the Keychain, and never changes Chrome.
It is off until you turn it on: --enable shows what it reads and changes config browser.signIns after --yes.

"Signed in to" means that browser user's data shows a sign-in as that account; it may be left over from before a
sign-out. When several browser users show one account, sideby keeps those whose Google account in Chrome is the
account's login email. An account found nowhere gets the one browser user whose Google account is its login email.

When sideby picks the wrong browser user, set chooses one for the account (saved in config browser.choices; it
replaces what sideby finds, and open uses it). --auto forgets the choice. Only sideby's config is written.

open uses the one browser user that signed in to the account, or the one --profile names (folder such as
"Profile 7", or the name Chrome shows). It runs: open -na "Google Chrome" --args --profile-directory=<folder> <url>.

Examples:
  sideby browser --enable --yes
  sideby browser
  sideby browser open cc008
  sideby browser open grok:main --profile Work
  sideby browser set codex:main "Profile 7"
Exit: 0 shown, changed, chosen or opened; 1 not macOS, Chrome not installed, no or several browser users to choose from, or
Chrome did not open; 10 --enable/--disable without --yes; 2 malformed command line.`,
  commands: `sideby commands [--json]
sideby commands <words>... [--json]

With no words: every command, grouped by task (Accounts, Start and open, Quota and usage, ...), the common ones first,
each with one line on what it does and an example. The Panel shows the same list under Commands (or press ?).

With words: find a feature of sideby by name, in English or Chinese: a page of the Panel, a setting or an action.
Each result says where it lives in the Panel (Settings → General → Language) and the command that does the same,
when there is one. The Panel's Search (Cmd/Ctrl+K) searches the same list. It finds features, not sessions: for those
use \`sideby history <words>\`.

Examples:
  sideby commands
  sideby commands --json
  sideby commands language
  sideby commands 深色 --json
Exit: 0, also when nothing matches; 2 malformed command line.`,
  families: `sideby families [family] [--json]

For each host (built in or from a plugin): where its accounts live, the variable that selects one, how to sign
in, whether quota and usage can be read, and every shared item with what it looks like in each account
(a link to the main account's, a copy, or the account's own file). Everything else in an account directory
(sign-in, sessions, history) belongs to that account.

Examples:
  sideby families
  sideby families claude --json
Exit: 0; 1 unknown family; 2 malformed command line.`,
  args: `sideby args [family] [--json]
       sideby args <family> [--yes] [--json] -- <host args...>
       sideby args <family> --clear [--yes] [--json]

Show, set or clear default Host arguments for an entire family (config \`families.<family>.args\`, ADR-0097).
Every account of that family receives these arguments when sideby starts it, before per-account \`accounts.<ref>.args\`,
short-command arguments and command-line arguments. AI Tasks still strip permission bypasses under default
\`ask.permissions: checked\`.

Changes preview first (exit 10); pass \`--yes\` to write config.json.

Examples:
  sideby args
  sideby args agy --json
  sideby args agy --yes -- --dangerously-skip-permissions
  sideby args agy --clear --yes
Exit: 0 shown, unchanged or written; 1 unknown family; 10 change shown and waits for --yes; 2 malformed command line.`,
  orca: `sideby orca [status] [--json]
       sideby orca plugin [status|install|update|uninstall|open] [--yes] [--approve <fp>] [--json]
       sideby orca setup [--yes] [--json]
       sideby orca teardown [--yes] [--json]
       sideby orca target [<auto|agy:<name>|alias>] [--yes] [--json]
       sideby orca auto-tag [on|off] [--yes] [--json]
       sideby orca fill-chat [off] [--yes] [--json]
       sideby orca surface [chat|terminal] [--yes] [--json]
       sideby orca tag <chat-id> [--yes] [--json]
       sideby orca rebind <chat-id> <auto|account> [--yes] [--json]
       sideby orca chats --ids-stdin [--json]
       sideby orca open <account|family> --name <worktree> [--title <text>] [--branch <name>] [--repo <folder>] [--brief <file>] [--dry-run] [--json]
       sideby orca open <account|family> --here [--repo <folder>] [--dry-run] [--json]
       sideby orca launch-link --repo <folder> --prompt-file <file> [--agent claude] [--title <text>] [--ttl-days 7] [--json]
       sideby orca launch-link --switch-terminal <term_handle> [--title <text>] [--ttl-days 7] [--json]

Manage Antigravity CLI (agy) account routing and labels for Orca Chats, and open a session in a new Orca worktree.

  status              Show shim status, Orca managed-account conflict state, New Chat target, plugin status, and launch surface.
  plugin [action]     Inspect, install, update, uninstall, or open the Orca sideby-sessions sidebar plugin.
                      \`install\` previews Orca's permissions (exit 10) before \`--yes\`; \`update\` applies safe updates and
                      stops with exit 10 + \`--approve <fp>\` if Orca reports expanded permissions.
  setup [--yes]       Install ~/.local/share/sideby/shims/agy and add its PATH block to your login shell.
  teardown [--yes]    Remove the shim and its login-shell PATH block (warns about restorable non-main Chats).
  target [<val>]      Show or set the default account for new Orca Chats (\`auto\` or \`agy:<name>\`).
  auto-tag [on|off]   Show or toggle automatic [agy00x] title prefixing for newly created Orca Chats.
  fill-chat [off]     No longer used: in an Orca Chat a click on a skill copies it. Shows the old setting, or clears it.
  surface [chat|terminal] Show or set whether Orca opens agy AI Tasks and history in Chat or Terminal mode.
  tag <chat-id>       Add or update the [agy00x] prefix in an Orca Chat title via \`orca chat rename\`.
  rebind <chat-id> <auto|account>
                      Open an Antigravity Chat with another account from its next start, when its own is off, gone
                      or signed out. The new account starts a fresh conversation.
  chats --ids-stdin   Batch resolve Orca Chat bindings from stdin JSON \`{"ids":[...]}\` (up to 100 ids).
  open <account|family> --name <worktree>
                      Create an Orca worktree of this repository (or --repo) and start the account, or the family's
                      pick, in its first terminal. --title <text> sets the worktree's display name in Orca first, so
                      the tab shows it. --branch <name> picks the git branch (Orca's default otherwise). --brief <file> makes "Read <file> and follow it." (and to answer in the user's language) the first message.
                      --dry-run checks everything and shows the command without creating anything.
  open <account|family> --here
                      Start the account, or the one sideby would pick for the family, in a new tab of the Orca workspace
                      this folder (or --repo) is in; agy opens as a Chat unless \`surface\` is terminal. --dry-run opens
                      nothing and lists each account's room, and works without an account to list every AI.
  launch-link --repo <folder> --prompt-file <file>
                      Register a launch and print a link to it, for a chat card's button. Opening the link shows
                      a confirmation page in the Panel; its button starts the agent (--agent: claude, codex, grok, pi
                      or agy) in that Orca worktree with the prompt. The link works until --ttl-days (1-30, default 7).
  launch-link --switch-terminal <term_handle>
                      Instead, a link that switches Orca to that running terminal (a handle from
                      \`orca terminal list\`) and brings Orca to the front; it starts and types nothing.

Exit: 0 done; 10 change preview waits for --yes; 1 error or blocked; 2 malformed arguments.`,
}

/**
 * True below Node 22.18. npm's `engines` field only warns (`EBADENGINE`); this is the check that exits.
 * `version` defaults to the running Node so tests can pass a string.
 */
export function nodeTooOld(version = process.versions.node): boolean {
  const [maj = 0, min = 0] = version.split('.').map(Number)
  return maj < MIN_NODE[0]! || (maj === MIN_NODE[0] && min < MIN_NODE[1]!)
}

const COMMANDS: Record<string, { flags: string[]; valued?: string[] }> = {
  ask: {
    flags: ['json', 'print', 'choices', 'permissions', 'yes'],
    valued: ['task', 'account', 'terminal', 'surface', 'run', 'state-dir', 'attach', 'spec'],
  },
  terminal: { flags: ['json', 'unset'], valued: ['set', 'custom'] },
  key: { flags: ['json'], valued: ['var'] },
  try: { flags: ['json', 'yes'], valued: ['model'] },
  autostart: { flags: ['json', 'yes', 'refresh'] },
  menubar: {
    flags: ['json', 'yes', 'refresh', 'cached', 'looking', 'unattended-only'],
    valued: ['lang', 'hotkey', 'hotkey-label', 'icon', 'refreshing-since', 'ask'],
  },
  config: { flags: ['json', 'yes'] },
  theme: { flags: ['json', 'yes', 'undo'], valued: ['id', 'out'] },
  list: { flags: ['json', 'all'] },
  pin: { flags: ['json'] },
  hide: { flags: ['json'] },
  unhide: { flags: ['json'] },
  disable: { flags: ['json', 'all'], valued: ['keep'] },
  enable: { flags: ['json'] },
  remove: { flags: ['yes', 'json'] },
  rm: { flags: ['yes', 'json'] },
  merge: { flags: ['yes', 'json'] },
  unpin: { flags: ['json'] },
  order: { flags: ['json', 'families', 'reset'] },
  run: { flags: [] },
  resume: { flags: [] },
  login: { flags: ['private', 'default-browser'] },
  next: { flags: ['dry-run', 'include-api', 'json', 'ignore-network', 'unattended'], valued: ['among'] },
  network: { flags: ['json', 'yes'] },
  unattended: {
    flags: ['json', 'all', 'slot-end', 'replied', 'yes', 'urgent', 'undo'],
    valued: ['for', 'until', 'days', 'from', 'to', 'name', 'at', 'project', 'ids'],
  },
  progress: { flags: ['json'], valued: ['every'] },
  trust: { flags: ['json', 'yes'], valued: ['dir'] },
  speed: { flags: ['json', 'yes'] },
  memory: { flags: ['json', 'yes'], valued: ['dir'] },
  skills: { flags: ['json', 'yes', 'off', 'untried'], valued: ['dir', 'family', 'account', 'limit'] },
  new: { flags: ['api', 'json', 'next'], valued: ['alias', 'vendor'] },
  alias: { flags: ['json', 'yes'], valued: ['pick'] },
  doctor: { flags: ['fix', 'force', 'json'] },
  quota: { flags: ['json', 'yes', 'refresh', 'open'], valued: ['operation', 'profile'] },
  tune: { flags: ['json', 'yes'] },
  model: { flags: ['json', 'yes'], valued: ['effort'] },
  'remote-control': { flags: ['json', 'yes'] },
  advisor: { flags: ['json', 'yes'], valued: ['account'] },
  handoff: {
    flags: ['json', 'yes', 'same-family', 'no-same-family', 'other-ai', 'no-other-ai', 'api', 'no-api'],
    valued: ['brief', 'to', 'order', 'ai-order', 'prepare-at', 'threshold', 'wait-minutes', 'countdown'],
  },
  ui: { flags: ['no-open', 'background', 'stop', 'serve-detached', 'wait'], valued: ['port', 'page'] },
  app: { flags: ['json'], valued: ['url'] },
  desktop: { flags: ['json', 'remove', 'yes'] },
  orca: {
    flags: ['json', 'yes', 'ids-stdin', 'dry-run', 'here'],
    valued: [
      'approve',
      'name',
      'title',
      'branch',
      'repo',
      'brief',
      'prompt-file',
      'agent',
      'ttl-days',
      'switch-terminal',
    ],
  },
  'agy-shim': { flags: [] },
  sessions: { flags: ['json', 'self', 'yes', 'dry-run', 'all', 'undo'], valued: ['as', 'lang', 'group'] },
  history: {
    flags: ['json', 'closed', 'scripts', 'tools', 'clear'],
    valued: [
      'project',
      'category',
      'group',
      'family',
      'account',
      'since',
      'limit',
      'offset',
      'before',
      'terminal',
      'surface',
      'lang',
    ],
  },
  // ADR-0134: `--lang` here and on `sessions copy` is taken and ignored, so a script that passes it still works.
  send: { flags: ['json'], valued: ['image', 'lang'] },
  sidechat: {
    flags: ['json', 'yes', 'no', 'clear', 'again', 'follow', 'tools'],
    valued: [
      'chat',
      'account',
      'model',
      'effort',
      'session',
      'session-account',
      'turn',
      'family',
      'quote',
      'file',
      'skill',
      'read',
      'rev',
    ],
  },
  messages: { flags: ['json', 'yes'], valued: ['to', 'limit'] },
  edit: { flags: ['json', 'path'], valued: ['with'] },
  browser: { flags: ['json', 'enable', 'disable', 'yes', 'auto'], valued: ['profile'] },
  'shell-init': { flags: ['write', 'yes', 'undo', 'json'] },
  plugins: { flags: ['json'] },
  families: { flags: ['json'] },
  args: { flags: ['json', 'yes', 'clear'] },
  commands: { flags: ['json'] },
  update: { flags: ['json', 'yes', 'skill'], valued: ['auto'] },
  local: { flags: ['json', 'yes'] },
  'update-check': { flags: [] },
}

/** Every value of a repeatable option (`--attach a --attach=b`), in order. */
function repeatedValues(args: readonly string[], name: string): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === `--${name}` && args[i + 1] !== undefined) out.push(args[++i]!)
    else if (a.startsWith(`--${name}=`)) out.push(a.slice(name.length + 3))
  }
  return out
}

/** Commands that never print an Update Notice: their output is read by a shell or an agent, or they are internal. */
function noticeAllowed(cmd: string, parsed: import('./args.ts').ParsedArgs): boolean {
  if (
    (cmd === 'shell-init' && parsed.positionals[0] !== 'setup') ||
    cmd === 'update' ||
    cmd === 'update-check' ||
    cmd === 'agy-shim' ||
    (cmd === 'orca' && parsed.positionals[0] === 'chats')
  )
    return false
  if (cmd === 'ask' && (parsed.flags.has('print') || parsed.flags.has('run'))) return false
  if (cmd === 'ui' && parsed.flags.has('serve-detached')) return false
  if (cmd === 'handoff' && parsed.positionals[0] === 'ready') return false
  return true
}

const isEnvFlagSet = (v: string | undefined): boolean =>
  v !== undefined && v !== '' && v !== '0' && v.toLowerCase() !== 'false'

function envUpdateChecksOff(env: NodeJS.ProcessEnv): boolean {
  return (
    isEnvFlagSet(env.SIDEBY_NO_UPDATE_NOTIFIER) ||
    isEnvFlagSet(env.NO_UPDATE_NOTIFIER) ||
    isEnvFlagSet(env.CI) ||
    isEnvFlagSet(env.CONTINUOUS_INTEGRATION) ||
    isEnvFlagSet(env.BUILD_NUMBER)
  )
}

function skillVersionFromFrontmatter(text: string): string | null {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1]
  const meta = front && /^metadata:[ \t]*\r?\n((?:[ \t]+.*(?:\r?\n|$))*)/m.exec(front)?.[1]
  return (meta && /^[ \t]+version:[ \t]*['"]?([^'"\s]+)/m.exec(meta)?.[1]) || null
}

/**
 * Before a `--json` command (spec §3.23): the `_notice` its output carries, from the cached Update Check and the
 * installed sideby skills, so an agent that reads JSON learns of a newer version too. Starts the next check detached
 * when the last one is a day old, as afterCommand does on a terminal. Never fails the command.
 */
async function jsonNoticeFor(): Promise<object | null> {
  try {
    // WHY: skip importing update/config/typebox/network-portal when env or local build already disables update checks.
    if (envUpdateChecksOff(process.env)) return null
    const { compareVersions, localBuild, packageVersion, parseVersion } = await import('../core/version.ts')
    if (localBuild() !== null) return null
    const [{ readFile, realpath }, { join }, { resolvePaths }] = await Promise.all([
      import('node:fs/promises'),
      import('node:path'),
      import('../core/paths.ts'),
    ])
    const paths = resolvePaths(process.env)
    const skillFiles = [
      join(paths.home, '.agents', 'skills', 'sideby', 'SKILL.md'),
      join(paths.home, '.claude', 'skills', 'sideby', 'SKILL.md'),
    ]
    // WHY: read config, update cache, and the two fixed skill files directly in parallel without loading typebox or network-portal/egress.
    const [configRaw, cacheRaw, skillReads] = await Promise.all([
      readFile(paths.configFile, 'utf8').catch(() => ''),
      readFile(join(paths.stateDir, 'update.json'), 'utf8').catch(() => ''),
      Promise.all(
        skillFiles.map(async (p) => {
          try {
            const real = await realpath(p)
            return { real, text: await readFile(real, 'utf8') }
          } catch {
            return null
          }
        }),
      ),
    ])
    let autoOn = false
    if (configRaw) {
      try {
        const cfg = JSON.parse(configRaw) as { update?: { check?: unknown; auto?: unknown } }
        if (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) {
          if (cfg.update?.check === false) return null
          autoOn = cfg.update?.auto === true
        }
      } catch {
        // WHY: invalid config JSON falls back to default update settings, matching loadConfig().catch(() => ({})).
      }
    }
    const current = packageVersion()
    let checkedAt: string | undefined
    let triedAt: string | undefined
    let latest: string | undefined
    let orcaAutoBlocked = false
    if (cacheRaw) {
      try {
        const d = JSON.parse(cacheRaw) as Record<string, unknown>
        if (d && typeof d === 'object' && !Array.isArray(d)) {
          if (typeof d.checkedAt === 'string') checkedAt = d.checkedAt
          if (typeof d.triedAt === 'string') triedAt = d.triedAt
          if (typeof d.latest === 'string' && parseVersion(d.latest)) latest = d.latest
          const op = d.orcaPlugin as Record<string, unknown> | undefined
          if (op && typeof op.at === 'string' && op.ok === false) {
            const toMatch = typeof op.to !== 'string' || op.to === current
            const waitMs =
              op.status === 'approval-required' || op.status === 'source-moved'
                ? 24 * 60 * 60 * 1000
                : 60 * 60 * 1000
            if (toMatch && Date.now() - Date.parse(op.at) < waitMs) orcaAutoBlocked = true
          }
          const opa = d.orcaPluginAuto as Record<string, unknown> | undefined
          if (opa && typeof opa.at === 'string' && opa.to === current) {
            const waitMs = opa.ok === true ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000
            if (Date.now() - Date.parse(opa.at) < waitMs) orcaAutoBlocked = true
          }
        }
      } catch {
        // WHY: a broken update cache reads as empty, matching readUpdateCache.
      }
    }
    const seen = new Set<string>()
    const skills: (string | null)[] = []
    for (const r of skillReads) {
      if (!r || seen.has(r.real)) continue
      seen.add(r.real)
      skills.push(skillVersionFromFrontmatter(r.text))
    }
    const out: Record<string, object> = {}
    if (latest && compareVersions(latest, current) === 1) {
      out.update = {
        current,
        latest,
        command: 'sideby update',
        message: `sideby ${latest} is available (this is ${current}); \`sideby update\` shows what it runs and updates after --yes`,
      }
    }
    const stale = skills.find((v) => v !== current)
    if (stale !== undefined) {
      out.skill = {
        installed: stale,
        current,
        command: 'sideby update',
        message: `the installed sideby skill is ${stale ? `for sideby ${stale}` : 'from before skills had a version'}; this sideby is ${current}. \`sideby update\` updates it`,
      }
    }
    const nowMs = Date.now()
    const checkedAge = checkedAt ? nowMs - Date.parse(checkedAt) : Number.NaN
    const triedAge = triedAt ? nowMs - Date.parse(triedAt) : Number.NaN
    let startCheck = !(checkedAge < 24 * 60 * 60 * 1000) && !(triedAge < 60 * 60 * 1000)
    // WHY: catch up an installed Orca plugin by default after external CLI upgrades even on `--json` commands (ADR-0119).
    if (!startCheck && !(autoOn && out.update) && !orcaAutoBlocked) {
      const { isOrcaPluginOutdated, readInstalledOrcaPlugin } = await import('../core/orca-plugin.ts')
      const inst = await readInstalledOrcaPlugin(paths.home, process.env, process.platform, {
        fast: true,
      }).catch(() => ({ installed: false }))
      if (isOrcaPluginOutdated(inst, current)) startCheck = true
    }
    if (startCheck) {
      const { spawn } = await import('node:child_process')
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'update-check'], {
        detached: true,
        stdio: 'ignore',
      })
      child.on('error', () => {})
      child.unref()
    }
    return out.update || out.skill ? out : null
  } catch {
    return null
  }
}

/**
 * After a command (spec §3.23): print the Update Notice and the result of an Auto Update, each at most once, and
 * start the next Update Check detached when the last one is a day old. Only on a terminal; never fails the command.
 */
async function afterCommand(err: (s: string) => void): Promise<void> {
  if (!process.stderr.isTTY || envUpdateChecksOff(process.env)) return
  try {
    const { localBuild, packageVersion } = await import('../core/version.ts')
    if (localBuild() !== null) return
    const [u, { resolvePaths }, { loadConfig }, { orcaPluginUpdatePlan }] = await Promise.all([
      import('../core/update.ts'),
      import('../core/paths.ts'),
      import('../core/config.ts'),
      import('../core/orca-plugin.ts'),
    ])
    const paths = resolvePaths(process.env)
    const current = packageVersion()
    const [config, cache, skillPlan, method] = await Promise.all([
      loadConfig(paths.configFile).catch(() => ({})),
      u.readUpdateCache(paths),
      u.skillUpdatePlan(paths.home, current).catch(() => null),
      u.installMethod(process.env).catch(() => null),
    ])
    const orcaPlan =
      method && method.kind === 'local'
        ? null
        : await orcaPluginUpdatePlan(paths.home, current, process.env, {
            fast: true,
            ...(method ? { packageDir: method.packageDir } : {}),
          }).catch(() => null)
    const skill = u.skillBehind(skillPlan, current)
    const orca = u.orcaPluginBehind(orcaPlan)
    const plan = u.afterCommandPlan(cache, current, config, process.env, new Date(), skill, orca)
    const dim = process.env.NO_COLOR ? (t: string) => t : (t: string) => `\x1b[2m${t}\x1b[22m`
    for (const l of plan.lines) err(dim(l))
    if (plan.record) await u.updateUpdateCache(paths, plan.record)
    if (plan.startCheck) {
      const { spawn } = await import('node:child_process')
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'update-check'], {
        detached: true,
        stdio: 'ignore',
      })
      child.on('error', () => {})
      child.unref()
    }
  } catch {
    // an Update Notice is never worth failing a command
  }
}

export async function main(
  argv: string[],
  lines: { out?: (s: string) => void; err?: (s: string) => void } = {},
): Promise<number> {
  // WHY: ADR-0163: a yes or a no given with the command counts from here, whatever the start of the command takes.
  const came = Date.now()
  const io = {
    out: lines.out ?? ((s: string) => console.log(s)),
    err: lines.err ?? ((s: string) => console.error(s)),
  }
  const [first, ...rest] = argv
  // Claude Code runs this on every status-line refresh. It must still launch the original command when Node is
  // older than 22.18, so the check below does not apply here (spec §3.1).
  if (first === 'statusline-tap') {
    const { runStatuslineTap } = await import('../quota/statusline-tap.ts')
    return runStatuslineTap(rest, process.env, process.stdin, process.stdout)
  }
  // WHY: Antigravity CLI runs these on every statusLine/title refresh (ADR-0088); same fast path as statusline-tap.
  if (first === 'agy-statusline' || first === 'agy-title') {
    const { runAgyHelper } = await import('../agy/statusline.ts')
    return runAgyHelper(
      first === 'agy-title' ? 'title' : 'statusline',
      rest,
      process.env,
      process.stdin,
      process.stdout,
      process.stderr,
    )
  }
  // The handoff hook runs on every tool call while Auto Handoff is on; like the tap it comes before the Node check,
  // so a Host never gets a version error from its own hook (spec §3.17).
  if (first === 'handoff-hook') {
    const { runHandoffHook } = await import('../handoff/hook.ts')
    return runHandoffHook(rest, process.env, process.stdin, process.stdout, process.stderr)
  }
  // Network Guard's hook runs before every prompt and tool call it guards (spec §3.35); same fast path.
  if (first === 'network-hook') {
    const { runNetworkHook } = await import('../network/hook.ts')
    return runNetworkHook(rest, process.env, process.stderr, {
      input: process.stdin.isTTY ? '' : process.stdin,
    })
  }
  // Unattended Mode's hook runs before every tool call it matches and at every turn end (spec §3.37); same fast path.
  if (first === 'unattended-hook') {
    const { runUnattendedHook } = await import('../unattended/hook.ts')
    return runUnattendedHook(rest, process.env, process.stdin, { out: process.stdout, err: process.stderr })
  }
  // ADR-0109: Grok runs the speed line on every status line refresh, several times a second during a turn; same fast path.
  if (first === 'speed-line') {
    const { runSpeedLine } = await import('../speed/grok-line.ts')
    return runSpeedLine(rest, process.env, process.stdin, process.stdout)
  }
  // Progress Reminders' hook runs after every turn and on every prompt in the background (spec §3.42); same fast path.
  if (first === 'progress-hook') {
    const { runProgressHook } = await import('../progress/hook.ts')
    return runProgressHook(rest, process.env, process.stdin.isTTY ? '' : process.stdin, {
      err: process.stderr,
    })
  }
  if (nodeTooOld()) {
    io.err(
      `sideby needs Node ${MIN_NODE.join('.')} or newer (you have ${process.versions.node}). Upgrade: https://nodejs.org, or with nvm: \`nvm install 22 && nvm alias default 22\`, then \`npm i -g sideby\` again (each Node version has its own global packages).`,
    )
    return 1
  }
  if (first === 'orca-bridge') {
    const { runOrcaBridge } = await import('../core/orca-bridge.ts')
    return runOrcaBridge(process.stdin, process.stdout)
  }
  if (first === '-v' || first === '--version' || first === 'version') {
    const { packageVersion } = await import('../core/version.ts')
    io.out(packageVersion())
    return 0
  }
  if (first === '-h' || first === '--help' || first === 'help') {
    io.out((rest[0] !== undefined && first === 'help' && COMMAND_HELP[rest[0]]) || (await generalHelp()))
    return 0
  }
  const cmd = first === undefined || first.startsWith('--') ? 'list' : first
  const args = first === undefined || first.startsWith('--') ? argv : rest
  const spec = COMMANDS[cmd]
  const { parseArgs, UsageError } = await import('./args.ts')
  // Only sideby's own options count: arguments after `--` belong to the host.
  const own = args.includes('--') ? args.slice(0, args.indexOf('--')) : args
  const wantsJson = Boolean(spec?.flags.includes('json')) && own.includes('--json')
  let notice: object | null = null
  let ended: { emitted: Promise<void> } | undefined
  try {
    if (!spec) throw new UsageError(`unknown command "${cmd}"; run \`sideby --help\``)
    // `run`, `resume`, and `agy-shim` pass everything after `--` (or all host args) through to the host.
    let parsed: import('./args.ts').ParsedArgs
    if (cmd === 'run' || cmd === 'resume' || cmd === 'agy-shim') {
      const sep = args.indexOf('--')
      const head = sep === -1 ? args : args.slice(0, sep)
      const [ref, ...more] = head
      parsed = {
        positionals: cmd === 'agy-shim' ? [...(sep === -1 ? args : head)] : ref ? [ref] : [],
        flags: new Map(),
        rest:
          cmd === 'agy-shim'
            ? sep === -1
              ? []
              : args.slice(sep + 1)
            : [...more, ...(sep === -1 ? [] : args.slice(sep + 1))],
      }
      if (cmd !== 'agy-shim' && (ref === '-h' || ref === '--help')) parsed.flags.set('help', true)
    } else {
      try {
        parsed = parseArgs(args, [...spec.flags, 'help'], spec.valued ?? [])
      } catch (err) {
        // `alias add` takes Host arguments too; the usual mistake is leaving out the `--` before them.
        if (cmd === 'alias' && err instanceof UsageError && err.message.startsWith('unknown option'))
          throw new UsageError(
            `${err.message}; put Host arguments after \`--\`, for example: sideby alias add pi-kimi pi:main -- --model kimi-coding/k3`,
          )
        if (cmd === 'next' && err instanceof UsageError && err.message.startsWith('unknown option'))
          throw new UsageError(
            `${err.message}; put Host arguments after \`--\`, for example: sideby next claude -- --model opus`,
          )
        throw err
      }
    }
    if (parsed.flags.has('help')) {
      io.out(COMMAND_HELP[cmd] ?? (await generalHelp()))
      return 0
    }
    if (cmd === 'menubar' && parsed.positionals[0] === 'snapshot' && parsed.flags.has('unattended-only')) {
      // WHY: ADR-0094 menuWillOpen fast path skips Runtime, plugins, update checks and Pending pruning.
      if (
        parsed.positionals.length !== 1 ||
        !parsed.flags.has('cached') ||
        !wantsJson ||
        parsed.flags.has('refresh') ||
        parsed.flags.has('ask') ||
        parsed.flags.has('refreshing-since') ||
        parsed.flags.has('hotkey') ||
        parsed.flags.has('hotkey-label') ||
        parsed.flags.has('icon')
      )
        throw new UsageError(
          'usage: sideby menubar snapshot --cached --unattended-only --json [--lang en|zh]',
        )
      const lang = parsed.flags.get('lang')
      const { runMenubarUnattendedFast } = await import('../menubar/unattended-fast.ts')
      const snap = await runMenubarUnattendedFast({
        ...(typeof lang === 'string' ? { langFlag: lang } : {}),
      })
      io.out(JSON.stringify(snap, null, 2))
      return 0
    }
    // parseArgs keeps the last value of an option; `ask --attach` may be given several times.
    if (cmd === 'ask') (parsed as import('./commands.ts').AskArgs).attach = repeatedValues(own, 'attach')
    if (cmd === 'send') (parsed as import('./commands.ts').SendArgs).images = repeatedValues(own, 'image')
    // Offline diagnosis has no command-wide notification side effects: no ended checkpoint, update request/cache,
    // or after-command work. Other commands keep the usual behavior.
    const offlineDiagnose = (cmd === 'network' && parsed.positionals[0] === 'diagnose') || cmd === 'agy-shim'
    // A stretch of Unattended Mode that ended is noticed when a command starts (spec §3.37); its plugin event runs
    // alongside the command and is waited for before exiting.
    const checkEnded =
      !offlineDiagnose && cmd !== 'update-check' && !(cmd === 'ui' && parsed.flags.has('serve-detached'))
    const loadNotice = !offlineDiagnose && wantsJson && noticeAllowed(cmd, parsed)
    // WHY: overlap unattended-ended check, commands module load, and JSON update notice instead of serializing them before dispatch.
    const [endedRes, cmds, noticeRes] = await Promise.all([
      checkEnded
        ? import('../core/unattended-ended.ts').then((m) => m.noticeUnattendedEnded(process.env))
        : Promise.resolve(undefined),
      import('./commands.ts'),
      loadNotice ? jsonNoticeFor() : Promise.resolve(null),
    ])
    ended = endedRes
    if (loadNotice) {
      notice = noticeRes
      cmds.setJsonNotice(notice)
    }
    const code = await dispatch(cmd, parsed, io, cmds, came)
    if (!offlineDiagnose && !wantsJson && noticeAllowed(cmd, parsed)) await afterCommand(io.err)
    return code
  } catch (err) {
    const usage = err instanceof UsageError
    const message = err instanceof Error ? err.message : String(err)
    if (wantsJson) {
      const { UserError } = await import('../core/errors.ts')
      const code = usage ? 'usage' : err instanceof UserError && err.code ? err.code : 'error'
      // A Limit Reset that got no final answer names its operation, so a retry reuses it (spec §3.40, ADR-0072).
      const operationId = (err as { operationId?: unknown } | null)?.operationId
      io.out(
        JSON.stringify(
          {
            schemaVersion: 1,
            error: message,
            code,
            ...(err instanceof UserError && typeof operationId === 'string' ? { operationId } : {}),
            ...(notice ? { _notice: notice } : {}),
          },
          null,
          // WHY: ADR-0150: `sidechat ask --json` is read line by line, its errors too.
          cmd === 'sidechat' ? undefined : 2,
        ),
      )
    } else io.err(`sideby: ${message}`)
    if (!usage && process.env.SIDEBY_DEBUG && err instanceof Error) io.err(String(err.stack))
    return usage ? 2 : 1
  } finally {
    await ended?.emitted
  }
}

async function dispatch(
  cmd: string,
  parsed: import('./args.ts').ParsedArgs,
  io: import('./commands.ts').Io,
  cmds: typeof import('./commands.ts'),
  came: number,
): Promise<number> {
  switch (cmd) {
    case 'ask':
      return cmds.cmdAsk(parsed, io)
    case 'terminal':
      return cmds.cmdTerminal(parsed, io)
    case 'key':
      return cmds.cmdKey(parsed, io)
    case 'try':
      return cmds.cmdTry(parsed, io)
    case 'pin':
    case 'unpin':
      return await cmds.cmdPin(parsed, io, cmd === 'pin')
    case 'hide':
    case 'unhide':
      return await cmds.cmdHide(parsed, io, cmd === 'hide')
    case 'disable':
    case 'enable':
      return await cmds.cmdDisable(parsed, io, cmd === 'disable')
    case 'remove':
    case 'rm':
      return await cmds.cmdRemove(parsed, io)
    case 'merge':
      return await cmds.cmdMerge(parsed, io)
    case 'order':
      return await cmds.cmdOrder(parsed, io)
    case 'list':
      return await cmds.cmdList(parsed, io)
    case 'run':
      return await cmds.cmdRun(parsed, io, 'run')
    case 'login':
      return await cmds.cmdRun(parsed, io, 'login')
    case 'resume':
      return await cmds.cmdResume(parsed, io)
    case 'next':
      return await cmds.cmdNext(parsed, io)
    case 'new':
      return await cmds.cmdNew(parsed, io)
    case 'alias':
      return await cmds.cmdAlias(parsed, io)
    case 'doctor':
      return await cmds.cmdDoctor(parsed, io)
    case 'quota':
      return await cmds.cmdQuota(parsed, io)
    case 'tune':
      return await cmds.cmdTune(parsed, io)
    case 'model':
      return await cmds.cmdModel(parsed, io)
    case 'remote-control':
      return await cmds.cmdRemoteControl(parsed, io)
    case 'advisor':
      return await cmds.cmdAdvisor(parsed, io)
    case 'handoff':
      return await cmds.cmdHandoff(parsed, io)
    case 'ui':
      return await cmds.cmdUi(parsed, io)
    case 'app':
      return await cmds.cmdApp(parsed, io)
    case 'desktop':
      return await cmds.cmdDesktop(parsed, io)
    case 'orca':
      return await cmds.cmdOrca(parsed, io)
    case 'agy-shim':
      return await cmds.cmdAgyShim(parsed, io)
    case 'sessions':
      return await cmds.cmdSessions(parsed, io)
    case 'history':
      return await cmds.cmdHistory(parsed, io)
    case 'send':
      return await cmds.cmdSend(parsed, io)
    case 'messages':
      return await cmds.cmdMessages(parsed, io)
    case 'sidechat':
      return await (await import('./sidechat.ts')).cmdSidechat(parsed, io, undefined, came)
    case 'edit':
      return await cmds.cmdEdit(parsed, io)
    case 'browser':
      return await cmds.cmdBrowser(parsed, io)
    case 'network':
      return await cmds.cmdNetwork(parsed, io)
    case 'unattended':
      return await cmds.cmdUnattended(parsed, io)
    case 'progress':
      return await cmds.cmdProgress(parsed, io)
    case 'trust':
      return await cmds.cmdTrust(parsed, io)
    case 'speed':
      return await cmds.cmdSpeed(parsed, io)
    case 'memory':
      return await cmds.cmdMemory(parsed, io)
    case 'skills':
      return await cmds.cmdSkills(parsed, io)
    case 'shell-init':
      return await cmds.cmdShellInit(parsed, io)
    case 'plugins':
      return await cmds.cmdPlugins(parsed, io)
    case 'families':
      return await cmds.cmdFamilies(parsed, io)
    case 'args':
      return await cmds.cmdArgs(parsed, io)
    case 'commands':
      return await cmds.cmdCommands(parsed, io)
    case 'update':
      return await cmds.cmdUpdate(parsed, io)
    case 'update-check':
      return await cmds.cmdUpdateCheck(parsed, io)
    case 'local':
      return await cmds.cmdLocal(parsed, io)
    case 'autostart':
      return await cmds.cmdAutostart(parsed, io)
    case 'menubar':
      return await cmds.cmdMenubar(parsed, io)
    case 'config':
      return await cmds.cmdConfig(parsed, io)
    case 'theme':
      return await cmds.cmdTheme(parsed, io)
  }
  return 2
}

// Run when executed directly, also through symlinks (npm's bin shim, a user alias like `sb`).
function isEntry(): boolean {
  const arg = process.argv[1]
  if (!arg) return false
  try {
    return (
      pathToFileURL(realpathSync(arg)).href ===
      pathToFileURL(realpathSync(fileURLToPath(import.meta.url))).href
    )
  } catch {
    return false
  }
}
// Node warns once on stderr when anything loads `node:sqlite`, which it still marks experimental. Session History uses
// it, and a plugin may read a Host's SQLite file at load time, so the warning would follow every command.
// The CLI drops that one warning; every other warning still reaches stderr.
function hideSqliteWarning(): void {
  const emit = process.emitWarning
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const text = typeof warning === 'string' ? warning : warning.message
    const opt = rest[0]
    const type =
      typeof opt === 'string'
        ? opt
        : ((opt as { type?: string } | undefined)?.type ??
          (typeof warning === 'string' ? undefined : warning.name))
    if (type === 'ExperimentalWarning' && /^SQLite is an experimental feature/.test(text)) return
    ;(emit as (...a: unknown[]) => void).call(process, warning, ...rest)
  }) as typeof process.emitWarning
}

if (isEntry()) {
  hideSqliteWarning()
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code
    },
    (err: unknown) => {
      console.error(`sideby: ${err instanceof Error ? err.message : String(err)}`)
      process.exitCode = 1
    },
  )
}
