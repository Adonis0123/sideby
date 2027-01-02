---
name: sideby
description: "Manage multi-account AI CLIs (Claude/Codex/Grok/pi/agy): add accounts, check quota, find/message cross-account sessions, repair symlinks. Triggers: 多账号、查额度、用 cc00x 继续、找会话."
metadata:
  version: "0.104.2"
  requires:
    bins: [sideby, node]
  cliHelp: sideby --help
---

# sideby

`sideby` runs each AI coding account from its own directory (`~/.claude-work`, `~/.codex-api`, ...) and keeps skills, hooks and rules shared with the Main Account (`~/.claude`, `~/.codex`, `~/.grok`, `~/.pi/agent`, `~/.gemini/antigravity-cli`). Requires Node 22.18+. If `sideby` is not installed, follow `references/setup.md`; `sideby <command> --help` shows examples for `new`, `alias`, `login`, `doctor` and `families`.

Do every step you can yourself. Only browser sign-in, secrets and interactive sessions belong to the user: hand each to them as exactly one line to run (in Claude Code they can type `! <command>`), then continue once they say it is done.

## Hard rules

- **Never read credential files**: `proxy.env`, `auth.json`, `.claude.json`, or anything under an account directory that may hold a token. Do not `cat`, `grep`, `head`, open or summarize them. `sideby list --json` gives the signed-in email as `identity.email`; that is all you need.
- **Never sign in for the user.** Give them `sideby login <ref>` as one line to run in their own terminal (Claude Code: `! sideby login <ref>`). OAuth needs their browser and their decision.
- **Never put a secret on the command line or in chat.** Never ask for a key. For API accounts, the user runs `sideby key <ref>` in their own terminal (or **Enter key** in the Panel); it reads the key without showing it.
- **Never start a Host session from your shell.** `sideby run`, `sideby next` (without `--dry-run`), `sideby login` and `sideby ask` open an interactive session; give the user the command instead. An AI Task is started by the user, from the Panel or with `sideby ask`; never run `sideby ask` (or `sideby ask --spec -`) to start another session on your own (`sideby ask --print`, `sideby ask --spec - --print` and `sideby ask --choices` only read and are fine).
  The one exception: when the user has explicitly asked you to dispatch work to other accounts, you may start non-interactive worker runs with `sideby run <ref> -- <the Host's headless flags>` (Claude `-p`, Codex `exec`, Grok `--prompt-file`), with stdin closed and output redirected to a file. Never `login`, `ask`, `next` or an interactive `run` in your own shell for this, and the next rule still holds: a worker never moves the user's own sessions.
  The second exception: when the user asked for a new session ("open a new session for this", "新开一个会话") or has authorized dispatch, you may start `sideby run <ref> -- …` or `sideby next <family> -- …` in a fresh terminal pane that a terminal manager opened for that task, so the user can watch it. In Orca, use `sideby orca open <account|family> --name <task> [--brief <file>]` (`references/sessions.md`, "Open a new session in Orca"): it creates the worktree and types the command into its own first terminal; do not open terminals with `orca terminal create --command` or `orca agent launch` for this. Still never start an interactive Host in your own shell, never `login` or `ask`, never add a flag that loosens permissions (such as `--dangerously-skip-permissions`), and never move or reuse a session the user already has. How such workers are sized and reviewed belongs to the `agent-dispatch` skill; which account to pick is in `references/handoff.md`.
  The third exception: when the user asks to restart sessions they already run ("重启一下这几个会话", "restart my sessions so they load the new plugin"), use `sideby sessions restart <session|account|family>... --json` (`references/sessions.md`, "Restart sessions"): it exits 10 with the plan, and only after the user agrees do you run it again with `--yes`. Never type `/exit` or a `sideby run` line into their terminals yourself.
- **Never switch, rotate or proxy accounts yourself.** Do not work around sideby by editing config, copying session files or moving credentials. `sideby next` only recommends. Moving a running task on its own is Auto Handoff, which the user turns on: use `sideby handoff enable` (exit 10, then their yes), never hand-edit `config.json`. Inside such a session (the environment has `SIDEBY_HANDOFF_RUN`), when the user wants the task to go on in another account ("用 cc008 继续", "交回 cc008"), do not hand them a command to start it: update the brief, run `sideby handoff ready --to <account>`, tell them the account it prints, and end your turn; sideby starts that account in the same terminal.
- **Write to an AI in English, to the user in their language.** Anything another AI reads (handoff briefs, dispatch prompts, `sideby send` text, launch link prompts) is in English and says which language to answer the user in. Quote the user's own words, permissions and limits as they wrote them. Words the user dictates for another session are sent as given.
- **Say what you change.** Read-only commands first. What the user asked for (the account they asked to create, its short command, the shell line that makes it work) you do, saying what you do. Changes they did not ask for (`doctor --fix` on other accounts, `quota setup`, `app install`) wait until they have seen the change and agreed.
- Do not edit Host config files (`settings.json`, `config.toml`, symlinks in account directories) by hand when a `sideby` command does the job.

## Output and exit codes

- Every `--json` output has `schemaVersion: 1`. On an error it is `{ "schemaVersion": 1, "error": "<what to do next>", "code": "<reason>" }`; `code` is `usage` for a malformed command line.
- Exit codes: `0` done, `1` failed or found a `fail` problem, `2` malformed command line, `10` **needs the user's confirmation** (also `sideby try` before it spends tokens). `run`, `next` and `login` return the Host's own exit code once it starts.
- On `10`: show the user the change the command printed, ask, and only after a clear yes run the same command again with `--yes` added. Never add `--yes` on your own.
- `_notice` on any `--json` output: a newer sideby (`_notice.update`) or an installed sideby skill for another version (`_notice.skill`). It is not the answer to the task: finish the task first, then mention it in one line and offer to update, following `references/update.md`.

## What do you want to do

Account refs are `<family>:<name>`; a bare `<name>` works only when it is unique. Families: `claude`, `codex`, `grok`, `pi`, `agy` (Antigravity CLI; its account layout and limits are in `references/accounts.md`).

| The user wants to | Run | Then read |
|---|---|---|
| Install sideby, or set up a new account ("add cc008") | `sideby --version`, `sideby list --json` … | `references/setup.md` |
| Show which account a session is (`[cc001]` in the status line or tab title) | `sideby list --json` for the labels | `references/badge.md` |
| Find which session an account is running now ("cc002 现在在干嘛"), or copy one for another AI ("复制 cc002 的会话 id"); which Run (dispatched task) a session works for ("cc002 在哪个任务里"); which account an Orca chat or another app's session runs in ("这个 Orca 对话用的是哪个账号") | `sideby sessions [<account>\|<family>] --json` … | `references/sessions.md` |
| Switch to or open a running session in Orca ("切到 cc002 那个会话", "带我去那个会话", "open cc002's session") — only when the user asked to switch | `sideby sessions open <account\|session-id> --json` (`focused: tab` or `workspace`; exit 1 `not-in-orca` when it runs outside Orca) | `references/sessions.md` |
| Take the user to what waits for them ("带我去等我的那个会话", "下一个", "take me to the session that needs me") | `sideby sessions next --json` (`next: null` when nothing waits; run again for the next one) | `references/sessions.md` |
| See who waits for the user and what finished ("谁在等我", "哪些做完了", "what needs me"), or clear new replies ("全部标为已读") | `sideby sessions --json` (`waitingFor`, `lastReply`, `unread`); `sideby sessions seen --all --json` only when the user asked to clear them | `references/sessions.md` |
| See what runs project by project, or which project waits for the user ("按项目看看都在跑什么", "哪个项目在等我", "what is running, by project") | `sideby sessions --group project --json` (`groups`: `needsYou`, `newReplies`, `working` per project; Orca bots in one group) | `references/sessions.md` |
| Give a running session to another account or AI ("把 cc002 那个会话交给 codex", "hand that session over to codex001") | `sideby sessions handoff <account\|session-id> --json` to see who can take over, then the same with `--to <account>` once the user named it | `references/sessions.md` |
| Restart running sessions so they load a new plugin, hook, setting or sideby version ("帮我把这几个会话重启一下", "restart cc002") | `sideby sessions restart <session-id\|account\|family>... --json` (exits 10 with the plan), then `--yes` after the user agrees | `references/sessions.md` |
| Open a new session for a side task in Orca, in its own worktree and tab, on one of the user's accounts ("帮我新开一个会话做这个", "open a new session in Orca for this") — only when the user asked for it or authorized dispatch | `sideby orca open <account\|family> --name <task> [--title <short title>] [--brief <file>] --dry-run --json`, then without `--dry-run` … | `references/sessions.md` |
| Start a session in the Orca workspace the user is in, without a new worktree ("用 claude:work 在这里新开一个会话", "open a new Codex tab here"), or say which account a new session would use and why — start one only when the user asked | `sideby orca open --here --dry-run --json`, then `sideby orca open <account\|family> --here --json` | `references/sessions.md` |
| Make a button link for a chat card (a worktree reminder) that starts an agent in an Orca worktree with a prompt when the user opens it ("卡片上加一个在 Orca 处理的按钮", "make a link that opens this in Orca") | `sideby orca launch-link --repo <worktree> --prompt-file <file> [--agent claude] [--title <text>] --json` (`url`, `id`, `expiresAt`; never open the link yourself) | `references/sessions.md` |
| Make a button link for a reminder card that takes the user back to the Orca terminal a session runs in ("提醒卡片加一个在 Orca 打开的按钮", "link to switch Orca to that terminal") | `sideby orca launch-link --switch-terminal <term_handle> [--title <text>] --json` (handle from `ORCA_TERMINAL_HANDLE` or `orca terminal list`; never open the link yourself) | `references/sessions.md` |
| Install, update, uninstall or open the Orca `sideby Sessions` plugin ("装一下 Orca 插件", "install the Orca plugin", "卸载 Orca 插件"), set which `agy` account new Orca Antigravity Chats open on ("Orca 里面新建 Chat 怎么选 agy002"), choose whether Orca opens `agy` AI Tasks & history in Chat or Terminal mode ("agy 用 Orca Chat 打开"), see routing/conflict state, or prefix a Chat's Orca tab title with `[agy00x]` ("给 Orca Chat 标题加上 agy 账号标识") | `sideby orca plugin install --json` (exits 10 with Orca's permissions first, then `--yes`), `sideby orca status --json`, `sideby orca setup --json` … | `references/sessions.md` |
| Find where a setting, page or feature of sideby lives ("语言在哪改") — not sessions: for those use `sideby history` | `sideby commands <words> --json`, `cliCommand` … | `references/panel.md` |
| See which commands sideby has ("有哪些命令") | `sideby commands --json`, `usage` … | `references/panel.md` |
| Find a session from before, in any account ("find a session I had before", "the one I just closed"), read it, or continue it where it was (or in Orca Chat for `agy`) | `sideby history [<words>...] [--closed] [--project <name>] [--since today\|7d\|30d] [--group project\|day\|category] --json` … | `references/sessions.md` |
| Ask what a running session is doing or why it did something, without interrupting it ("旁边问一句", "cc002 现在在干嘛，别打断它", side chat), with a screenshot or file, in the way one of its skills describes ("用 review-plan 这个 skill 在旁边问问它的方案"), choose who answers ("侧聊跟着会话的模型走"), or let the answer look things up with the session's tools ("侧聊里直接去看") | `sideby sidechat ask <session> "<question>" [--file <path>] [--skill <name>] [--tools] --json`, `sideby sidechat use` …, `sideby sidechat reply` | `references/sessions.md` |
| Read what the user kept from a side chat for this session ("看看我侧聊的结论", "read what my side chat concluded"), or save an answer for a session to read ("把侧聊的结论留给它") | `sideby sidechat take [<chat>] --json`; to save, `sideby sidechat keep <chat>` … | `references/sessions.md` |
| Tell another running session something, or send it a screenshot ("告诉 cc002 ……"); see what was sent and whether it was read ("cc002 看到我的消息了吗"); let Claude sessions show such messages at once instead of waiting for approval ("消息老要我批准") | `sideby send <account\|session> "<text>" [--image <path>]... --json` … | `references/sessions.md` |
| See every session from inside Claude Code ("在这里看所有会话"), or turn off the label line and `/sessions` pane sideby adds to Claude Code or the status bar label sideby adds to Antigravity CLI ("关掉 sideby 的横带") | `/sessions`, `sideby config set claudeMod false --yes --json` … | `references/sessions.md` |
| The output speed (tokens per second) in sessions: which AIs show it, add it to Grok Build's status line or take it out, what it means, or turn it off ("Grok 里也显示每秒多少 token", "pi 里的速度是什么", "关掉 pi 的速度显示") | `sideby speed --json`, `sideby speed setup grok [<account>...] --json` (exits 10 first) … | `references/sessions.md` |
| Know what accounts share and what stays separate | `sideby families <family> --json` | `references/sharing.md` |
| Share Claude's project memory between accounts, or another account does not remember what one learned about a project ("别的账号不记得这个项目") | `sideby memory --json`, `--dir <folder>` … | `references/sharing.md` |
| Keep some skills to some projects ("公司技能只在公司仓库里出现", "个人项目里别显示这些技能"), or a skill is missing in one project ("这个项目里怎么没有 deploy 技能"); a repository ships too many skills ("仓库自带的技能太多", "仓库技能按需开启"), or some skills should be listed less in one repository ("这个仓库里只留下关键的技能", "收起这些技能"), also in Antigravity CLI ("agy 里也只留常驻技能") | `sideby skills --dir <folder> --json`, `sideby skills apply --dir <repo> --json`, `skillScopes`, `repoSkills` … | `references/sharing.md` |
| Which skill to use, what to type for it, or skills installed and never used ("我有哪些 skill", "这个场景该用哪个 skill", "装了没用过的 skill", "which skill fits this?"), or switching or writing a workflow ("换一套流程"), or keeping a skill for the user's own calls ("这个 skill 别让 AI 自己用", "only when I call it"), or a skill named in a chat that does not run ("聊天里 /xxx 没反应") | `sideby skills list --dir <folder> --json`, `--untried`, `sideby skills workflow` …, `sideby skills manual <name>`, `sideby skills anywhere` | `references/sharing.md` |
| Skills fill the AI's context, or which skills to keep in a repository ("技能太多占满上下文", "帮我分析这个仓库该留哪些技能", "agy 里看不到我的技能", "which skills should I keep here"): analyse, suggest `keep` and `collapse` with the room saved per tool, change only after the user agrees | `sideby skills --dir <repo> --json`, then `sideby config set repoSkills` … | `references/sharing.md` |
| See accounts, health, quota and usage | `sideby list --json`, `sideby doctor --json`, `sideby quota --json` | `references/diagnose.md` |
| Check whose sign-in expired ("which login expired") | `sideby list --json`, `loginProblem` … | `references/diagnose.md` |
| Pin accounts or arrange their Display Order | `sideby order --json`, `sideby pin <ref> --json` … | `references/panel.md` |
| Hide or show a tool or an account in the lists ("too many shown") | `sideby hide <family\|ref> --json` … | `references/panel.md` |
| Pause or resume a tool's subscription accounts ("暂停 Claude") | `sideby disable <family\|ref> [--keep <accounts>] [--all] --json` … | `references/accounts.md` |
| Remove a non-main account ("delete cc002") | `sideby remove <ref\|alias> --json`, `sideby rm` … | `references/accounts.md` |
| Merge a duplicate Claude folder of the same login into the main account ("两个目录是同一个号，合并掉", "merge cc001 into main") | `sideby merge <ref\|alias> --json` … | `references/accounts.md` |
| Turn quota checks on or off, or fix outdated Codex/Grok quota | `sideby quota check <family> on|off --json`, `sideby quota [family] --refresh --json` | `references/quota.md` |
| See whether an account holds a limit reset ("do I have a reset?"), or how old a quota number is | `sideby quota [family] --json`, `quota.limitResets` … | `references/quota.md` |
| Use a limit reset ("use a reset") | `sideby quota reset <ref> --json` … | `references/quota.md` |
| Set the model, effort, Remote Control or the Advisor | `sideby model <ref> --json`, `sideby remote-control --json` … | `references/panel.md` |
| Start sideby at login ("开机启动") | `sideby autostart --json`, `sideby autostart on --json` … | `references/panel.md` |
| Show quota in the macOS menu bar ("状态栏显示额度"), its icon is missing ("状态栏没有图标"), or change its shortcut ("换个快捷键") or account order ("状态栏按可用额度排序") | `sideby menubar --json`, `sideby menubar on --json` … | `references/panel.md` |
| Change the Panel's theme or language, or any other setting ("改成深色") | `sideby config get --json` … | `references/panel.md` |
| Change the Panel's colors or Theme ("换个主题"), check one, or go back | `sideby theme --json`, `sideby theme use <name>` … | `references/themes.md` |
| Turn Auto Update on or off | `sideby update --auto on|off --json` | `references/update.md` |
| Switch between a local build of sideby and the release ("切换到正式版", "切回 dev 版本") | `sideby local --json`, `sideby local on|off --json` (exits 10 first) | `references/update.md` |
| Repair drift or permissions | `sideby doctor [ref] --json`, then `--fix` after they agree | `references/diagnose.md` |
| Keep working because an account hit its limit, or which account to use now ("现在该用哪个账号") | `sideby next <family> --json` | `references/handoff.md` |
| Turn on Auto Handoff ("自动接力"), see what it still needs, hand this session over now, or pick an account with room for a subtask | `sideby handoff status --json` … | `references/handoff.md` |
| Explain or change the handoff rules ("接力规则") | `sideby handoff rules --json` … | `references/handoff.md` |
| Sign an account in again or switch it to another login ("换个账号登录") | `sideby list --json`, `identity` … | `references/accounts.md` |
| Sign in again an account whose sign-in expired ("re-login cc003") | `sideby list --json`, `loginProblem` … | `references/accounts.md` |
| Create an account with a given name, an API account, or a short command | `sideby new`, `sideby alias add` | `references/accounts.md` |
| Rename or remove a short command ("把别名 cc-relay 改成 relay") | `sideby alias rename <old> <new> --json` … | `references/accounts.md` |
| One command that always starts the account with the most quota left ("加个 cc") | `sideby alias add <short> --pick <family> --json` … | `references/accounts.md` |
| Set or clear default launch arguments for every account of a tool ("给所有 agy 账号默认加 --dangerously-skip-permissions") | `sideby args [family] --json` … | `references/accounts.md` |
| Short commands say "command not found" in a new terminal ("cc 用不了") | `sideby shell-init setup --json` (exit 10 first) | `references/setup.md` |
| Do something in sideby as an AI Task (the first message came from sideby or the Panel's "Let AI do it") | follow the task it names | `references/ai-tasks.md` |
| A Portal starts AI Tasks through sideby, or one of its tasks failed (`spec-version`, `bad-cwd`, "which account would it use?") | `sideby ask --choices --json` … | `references/ai-tasks.md` |
| Add an API account from a vendor's address or docs link, enter its key, check it works (also with a given model: "用 glm-5.3 试一下 pi") | `sideby new <family> --next --api --vendor <slug> --json` (short command named after the vendor, `cc-ds`), then the user runs `sideby key <ref>`; `sideby try <ref|short command> [--model <m>] --json` (exit 10 first) | `references/ai-tasks.md` |
| Support a tool sideby does not list yet, or write a plugin | `sideby plugins new <id> --json`, `sideby plugins check <id> --json` | `references/ai-tasks.md` |
| Let AI Tasks start with the account's own arguments, including its permission bypass, or turn their permission checks back on ("AI 任务也跳过权限确认") | `sideby ask --permissions --json` … | `references/ai-tasks.md` |
| Choose the terminal the Panel opens for AI Tasks and sign-in | `sideby terminal --json`, `sideby terminal --set <id> --json` | — |
| Tune the auto-compact threshold ("which compaction setting costs the fewest tokens"), use the suggestion or undo it | `sideby tune --json`, `sideby tune apply` … | `references/diagnose.md` |
| See or set the model and effort an account starts with ("用哪个模型") | `sideby model <acct> --json` … | — |
| Stop Claude sessions from connecting to claude.ai / the Claude app by themselves ("关闭 remote control") for every account | `sideby remote-control --json`, `sideby remote-control off` … | — |
| Let Claude sessions consult a stronger model at key moments, or fix `/advisor` not working ("/advisor 不能用") for every Claude subscription account | `sideby advisor --json`, `sideby advisor opus` … | `references/panel.md` |
| A Claude API account's gateway rejects requests after an Advisor change, or why sideby adds `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` to API accounts ("API 账号网关报错了") | `sideby advisor --json`, `apiBetasOff` … | `references/panel.md` |
| Claude asks "Is this a project you created or one you trust?" (Quick safety check, Accessing workspace) in one account although another of the user's Claude accounts already trusts the folder, or a handoff ended at that question ("别的账号已经信任过了还问") | `sideby trust --json`, `--dir <folder>` … | `references/trust.md` |
| Stop Claude and Codex when the network is wrong ("网络不对时别让 Claude 用"), see where requests leave from now, or a session says it was blocked | `sideby network --json`, `sideby network check --json` … | `references/network.md` |
| Also limit the exit IP ("锁定出口 IP"), or a block says the exit IP is not in the list | `sideby network ip --json`, `sideby network ip lock --json` … | `references/network.md` |
| Diagnose Clash, v2rayN, direct, HTTP or SOCKS proxy connectivity without changing anything ("退出 Clash 就不能用") | `sideby network diagnose --json`, `network-diagnose` … | `references/network.md` |
| Leave sessions running with nobody there ("挂机", "无人值守", "今晚自己跑完", "设个时间段别问我", "锁屏后自动挂机", "离开电脑自动无人值守", "keep going while I sleep", "给 agy 开无人值守"), set a nightly Schedule, pause rules temporarily, or see what was left for the user | `sideby unattended on [--until 08:00] --json` (run it yourself when they say they are leaving), `sideby unattended ask-while-here [on\|off] --json`, `sideby unattended when-away [on\|off] --json`, `sideby unattended pause [--for 1h\|off] --json`, `sideby unattended setup agy|grok --json` (exits 10 with diff; rerun with `--yes` after they agree; undo with `teardown agy|grok`), `sideby unattended schedule preset weeknights --json`, `sideby unattended --json`, `sideby unattended pending --json`; inside a session refused a question: `sideby unattended defer "<one sentence>"` | `references/unattended.md` |
| What sessions left for the user, by project, and which of it they already dealt with ("哪些待我决定的处理过了", "同一件事的几条一起标掉") | `sideby unattended pending --json`, `state`, `card` … | `references/unattended.md` |
| What waits for the user's go-ahead ("有什么要我批准的", "待我拍板的要紧事", "哪些等我点头才能发", "what needs my OK") | `sideby unattended pending --urgent --json`; after the user says they looked at one: `sideby unattended pending seen <id> --json` | `references/unattended.md` |
| How long a question waits before the session goes on without an answer ("问题没人回就自动按推荐继续") | `sideby unattended wait --json`, `answerWait` … | `references/unattended.md` |
| Ask why Unattended Mode is asking normally during a Slot or how to switch per session or for the whole Mac ("我回来了，会话怎么还不问我") | `effective`, `presence` … | `references/unattended.md` |
| A session waits on background work and says nothing for a long time ("后台任务跑着时没动静"), or stop those updates ("别再报进度了") | `sideby progress --json` … | `references/progress.md` |
| See Claude quota, refresh it, or turn on live quota for Auto Handoff | `sideby quota claude --refresh --json` … | `references/quota.md` |
| Update sideby or its skill ("is there a new version"), or an output has `_notice` | `sideby update --json` (exits 10 first) | `references/update.md` |
| See everything at once | `sideby ui`, `127.0.0.1:17420` … | — |
| Start an account | give them `sideby run <ref> [-- host args]` | — |

The Run column names the first command; most references have a "Tasks and commands from SKILL.md" section with the full list and all the example phrases. Read only the reference the task needs.

## Launching and the panel

Shell functions and `shell-init`, resume routing for bare `claude --resume <id>`, `sideby desktop` (Claude Desktop, Codex app, Grok Bot windows), `sideby edit` (never print the file back: it may hold API keys), Browser Sign-ins (`sideby browser`, off until the user agrees) and the panel app (ask before `sideby app install`): read `references/setup.md` § Launching.

## Updating sideby

Run `sideby update --json` yourself (exit 10), ask the user, then `sideby update --yes --json`; when `canRun` is false hand them the `command` as one line. Never turn Auto Update on without the user asking. Details: `references/update.md`.

## Keeping this skill current

If `sideby doctor --json` reports `skill.outdated`, this skill was written for another sideby version. Offer `sideby update --json` (exit 10, then `--yes` after they agree): it updates the skill, together with sideby when a newer one is out (`references/update.md`).
