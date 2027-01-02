# 使用指南

[English](usage.md) | 中文

← [README](../../README.zh-CN.md)

## 账号

| 家族 | 主账号 | 其他账号 | 选择变量 |
|---|---|---|---|
| claude | `~/.claude` | `~/.claude-<name>` | `CLAUDE_CONFIG_DIR` |
| codex | `~/.codex` | `~/.codex-<name>` | `CODEX_HOME` |
| grok | `~/.grok` | `~/.grok-<name>` | `GROK_HOME` |
| pi | `~/.pi/agent` | `~/.pi-<name>/agent` | `PI_CODING_AGENT_DIR` |

账号从磁盘上自动发现，不用手动登记。名字要匹配 `^[a-z0-9][a-z0-9-]{0,31}$`，`004` 和 `work` 都合法。目录里有 `proxy.env`，或者至少有一个该家族的共享项，才算账号；所以别的工具恰好同名的目录不会被误认，例如 claude-code-router 的 `~/.claude-code-router`。主账号固定叫 `main`，启动时不设选择变量。每次启动前，sideby 会清掉 Hijack Variables（例如全局的 `ANTHROPIC_API_KEY`），避免继承来的变量顶替账号身份。

EMAIL 是账号登录的身份，取自宿主的登录文件（Claude Code、Codex、Grok Build）。sideby 在那里只读这个身份字段，从不读 token（ADR-0003）。

家族插件读取某个账号出错时（例如它的设置文件不是合法 JSON），`list` 照常列出这个账号，把问题打印到 stderr；`list --json` 把它放进该账号的 `problems` 数组。

## 每个账号共享什么

新账号一开始就带着主账号的 skills、hooks、规则和设置。登录、会话和历史都是它自己的，所以两个账号能同时开。`sideby families <family>` 会按你这台机器列出这张表，包括插件家族和你用 [`extraSharedItems`](configuration.zh-CN.md) 加的项。

| 宿主 | 链接到主账号 | 复制或同步 | 账号自己的 |
|---|---|---|---|
| Claude Code | `settings.json`、`settings.local.json`、`skills`、`commands`、`plugins`、`hooks`、`themes`、`keybindings.json`、`CLAUDE.md` | MCP 服务器：账号 `.claude.json` 里的 `mcpServers` 一项，与 `~/.claude.json` 保持一致 | 登录、`.claude.json` 的其余内容、会话（`projects/`）、历史 |
| Codex | `AGENTS.md`、`hooks.json`、`plugins`、`rules`、`skills`；订阅账号的 `config.toml` | — | 登录（`auth.json`）、会话、历史；API 账号的 `config.toml` |
| Grok Build | `skills`、`installed-plugins` | `hooks`、`hooks-paths`，以及订阅账号的 `config.toml`：Grok 不接受这些位置是链接 | 登录（`auth.json`）、`trusted_folders.toml`（复制一次，之后归账号自己）、会话；API 账号的 `config.toml` |
| pi | `AGENTS.md` | — | 登录（`auth.json`）、会话和其他一切 |
| Antigravity CLI | `settings.json`（或账号自己的）、`skills`、`orca-sessions`（Orca Chat 用） | — | 登录（`main` 在系统钥匙串，其余账号在 `antigravity-oauth-token`）、会话、历史 |

- **链接**：在主账号改一次，所有账号都生效。
- **复制或同步**：主账号的改了之后，`sideby doctor --fix` 把副本对齐。
- **API 账号的 `config.toml`** 是它自己的，改它的接口地址或模型不会改到主账号。
- 主账号没有的项，建账号时跳过，Doctor 也不报。

## 在会话里显示是哪个账号

sideby 每次启动账号，都给宿主设两个变量：`SIDEBY_ACCOUNT`（ref，例如 `claude:001`）和 `SIDEBY_LABEL`（启动用的或这个账号拥有的短命令，例如 `cc001`；没有短命令就是 ref）。状态栏或提示符可以显示它们。显示前先核对 `SIDEBY_ACCOUNT` 的家族前缀：在一个宿主里再开另一个宿主，会继承这两个变量。

| 宿主 | 标识放在哪 | 怎么配 |
|---|---|---|
| Claude Code | 状态栏 | 在 `settings.json` 的 `statusLine.command` 指向的脚本里加一行 `case "${SIDEBY_ACCOUNT-}" in claude:*) printf '[%s] ' "$SIDEBY_LABEL" ;; esac`。`settings.json` 是链接，改一次所有账号生效。 |
| Grok Build | 状态栏 | 存一个打印标识的脚本（例如 `~/.grok/statusline.sh`），在 `~/.grok/config.toml` 里加 `[ui.status_line]`，写 `type = "command"` 和 `command = "~/.grok/statusline.sh"`。跑 `sideby doctor grok --fix` 把它复制到订阅账号；API 账号的 `config.toml` 是它自己的，也要改。command 会替换内置的那一行，所以目录、模型、上下文要自己打印（输入里有 `workspace.current_dir`、`model.display_name`、`context_window.used_percentage`）。Grok 在欢迎页隐藏这一行，发出第一条消息后才出现。 |
| Codex | 终端标签页标题 | Codex 的状态栏和标题只能选内置项。在[配置](configuration.zh-CN.md)里设 `"accountTitle": true`：sideby 把标题设成 `[codex002]`，并用 `-c tui.terminal_title=[]` 启动 Codex，让它不改标题；代价是标题里看不到 Codex 自己的转圈。 |

开了 `sideby quota setup claude` 时，状态栏命令是 `sideby statusline-tap --orig-b64 …`：改它运行的那个脚本，不要改这条命令。原来没有状态栏、想加一个时，先 `sideby quota teardown claude`，设好 `statusLine`，再 `sideby quota setup claude --yes`。

Claude Code 2.1.287 及以上不用配这些：sideby 启动它时带上自己的 mod（`--plugin-dir`，不往账号里写东西），提示框上方一行淡色字显示 Session Label 和本轮输出速度（`cc002 · knip cleanup · 61230c3d · 62 token/秒`），收到[消息](commands.zh-CN.md)时弹提示，并多一个 `/sessions`：右侧面板列出所有正在运行的会话，带「复制给 AI」按钮（完整标签和面板按名字调用 `sideby`，所以要把 sideby 装到终端找得到的地方，不能只靠 npx）。不想要时在[配置](configuration.zh-CN.md)里设 `"claudeMod": false`。

sideby 在终端里启动 pi 给你用时（输出没有重定向，不是 `-p`、`--mode json|rpc`，也不是 `pi list` 这类子命令；终端重启后能恢复程序、会设 `OSC7577_TOKEN` 的终端除外），用 `-e` 带上自己的 extension（不往账号里写东西）：pi 底部状态区显示本次提问的回复输出速度（`62 token/秒`：输出 token，含思考，除以回复流出来用的时间）。第一次有够长的回复后才出现。不想要时在[配置](configuration.zh-CN.md)里设 `"piMod": false`。

Grok Build 只能在状态栏里显示速度，它启动时从每个账号自己的 `config.toml` 读状态栏。`sideby speed setup grok` 先显示要在每个 Grok 账号 `config.toml` 末尾加的状态栏（一行注释和一个 `[ui.status_line]` 表；退出码 10），加 `--yes` 才写入；Grok 重启后，每个会话在输入框下方显示每轮结束时的速度（`62 token/秒`：输出 token，含思考，除以模型写这些 token 的时间，不含等第一个 token、hooks 和工具）。已有自己状态栏命令的账号保留它：setup 让这个命令在 sideby 的命令里运行，输出原样显示，速度加在下一行（预览显示被换掉的那一行 `command`，你的命令存在新的那一行里）。Grok 自带的状态栏和关着的状态栏加不了速度，原样不动；想在那里显示速度，删掉那个文件里的 `[ui.status_line]` 一节，再设置一次。文件里别的都不变，`sideby speed teardown grok --yes` 会把这几行拿掉，把你自己的那一行 `command` 原样放回。在 `grok` 后面写账号名，就只改这几个账号。`sideby speed` 列出你的各个 AI 是否显示速度；面板「设置」里的「输出速度」也一样。Codex 和 Antigravity CLI 暂时显示不了。

## API 账号

```sh
sideby new claude deepseek --api
$EDITOR ~/.claude-deepseek/proxy.env     # 填好变量；文件权限保持 600
sideby run deepseek
```

`sideby key deepseek` 帮你把密钥输入到 `proxy.env`，屏幕上不显示（`--var <NAME>` 指定别的变量）；`sideby try deepseek` 让宿主回一句很短的话，确认账号能用。不确定该填哪个地址或模型？让你的 AI 照着厂商文档帮你配：面板新建账号对话框里的「让 AI 帮我配」，或者 `sideby ask --task account`（见[让 AI 帮我](panel.zh-CN.md#让-ai-帮我)）。

`proxy.env` 用的是 dotenv 的一个子集：`KEY=VALUE`、可选的 `export ` 前缀、单双引号、`#` 注释，以及 `$NAME` / `${NAME}`。引用只能指向同一文件前面已定义的变量，或 `HOME`、`USER`、`LOGNAME`、`TMPDIR`、`XDG_*_HOME` 这几个位置变量。其他 shell 变量一律不读，也不支持命令替换。里面的变量只进入这次启动的宿主进程。文件权限不是 600 时，sideby 拒绝启动，并提示执行 `chmod 600`。

短命令按厂商起名，不用编号：其他 Claude 短命令以 `cc` 开头（`cc001`、`cc002`）时，`sideby new claude --next --api --vendor ds` 会加上 `cc-ds`，`cc-ds` 和 `cc-kimi` 一眼就能分清。面板新建账号对话框勾上 API 后会让你填厂商。同一个账号想换着用几个模型，加带参数的短命令，不必多建账号（`sideby alias add pi-kimi pi:main -- --model kimi-coding/k3`）。

要改名或删除短命令，在面板里打开账号菜单，选「设置别名…」，或运行 `sideby alias rename cc-relay relay`。已打开的终端在下一次出提示符时生效：按一次回车，再输入新名字。

API 账号不需要登录：登录态是 `not-needed`，在 `sideby list` 的 LOGIN 列显示为 `key`。

pi 是例外。pi 的任何账号都可以放一个 `proxy.env` 来加载 provider key，所以 sideby 启动时会加载它，但这个账号仍按订阅账号处理，用 `/login` 登录。

## 体检（doctor）

```sh
sideby doctor            # 所有账号
sideby doctor work       # 单个账号，也可以是一个家族：sideby doctor grok
sideby doctor --fix      # 执行安全的修复
```

```
✓ claude:work subscription shared 4/4  ~/.claude-work
✗ grok:lab subscription shared 2/3  ~/.grok-lab
    fail hooks must be a real copy, not a link (host says: "Grok hooks directory has wrong type (expected real directory)")
         run `sideby doctor --fix` to replace the link with a copy

1 issue(s) can be fixed with `sideby doctor --fix`.
```

- `shared n/m` 只统计主账号里真有的共享项。主账号没有的项（很多人没有 `commands`、`themes`）直接跳过：不告警，也不计数。
- 链接目标存在、但不是主账号对应的项：报 warn（`link.other-target`），因为这可能是你有意这么链的；如果宿主要求这里是真实文件或副本，任何链接都报 fail（`symlink-forbidden`）。悬空的链接报 fail（`link.dangling`）。sideby 从不改链接的指向，只报告。
- 该放链接的位置是真实文件或目录时，只报告，并给出保留它的命令（`mv <x> <x>.local && ln -s …`），sideby 不替换它。
- 凭据文件（`proxy.env`、`auth.json`、`.claude.json`）只检查类型和权限是否为 600，`--fix` 会把权限改回 600。sideby 从中读取的内容只有 `.claude.json` 的 `mcpServers` 键（用来和主账号保持一致），以及显示为账号邮箱的身份字段（`.claude.json` 的 `oauthAccount.emailAddress` 和 `organizationName`、Grok `auth.json` 条目的 `email`、Codex `id_token` 里的 `email` 声明）；token 从不读出、保存或显示。加 `--force` 后，同步时才允许删掉账号里有、主账号里没有的 server。
- 备份残留（`*.bak*`、`*backup*`、`*.tmp*`）只计数，不处理。

只有 warn 时退出码为 0，有任何 fail 时为 1。

### Codex MCP OAuth 告警

如果非主账号 Codex 的 `config.toml` 启用了远程 HTTP MCP 服务器（`mcp_servers` 中带 `http://` 或 `https://` 的 `url`，且未设 `enabled = false`），且顶层未设置 `mcp_oauth_credentials_store = "file"`，Doctor 会在 `config.toml#mcp_servers` 报 `codex.mcp-oauth-keyring-shared` 告警。

Codex 的 `mcp_oauth_credentials_store` 默认是 `"auto"`（可选 `"auto"`、`"keyring"`、`"file"`），会优先把 MCP OAuth 凭据存进系统钥匙串（例如 macOS 钥匙串里的 `"Codex MCP Credentials"`），不同 `CODEX_HOME` 账号可能共用同一份钥匙串条目而没有隔离。这项配置只影响 MCP OAuth 凭据；Codex 自身的 CLI 登录是分开的（`cli_auth_credentials_store`，sideby 启动非主账号时已默认设为 `"file"`，让每个账号各自使用自己的 `auth.json`）。

处理方式取决于这个账号的 `config.toml` 是普通文件还是符号链接：

- **普通文件**（API 账号，或自己单独维护 `config.toml` 的非主账号）：Doctor 会把该告警标为 `fixable: true`。运行 `sideby doctor codex --fix`，即可在该账号自己的 `config.toml` 顶层写入 `mcp_oauth_credentials_store = "file"`（仅在它仍是普通文件且自 Doctor 读取后未被修改时写入）。
- **指向主账号的符号链接**（Codex 订阅账号的默认形态）：Doctor 会把该告警标为 `fixable: false`，绝不透过符号链接写入 `~/.codex/config.toml`。先核对哪些 Codex 账号链接到了主账号的 `config.toml`。如果希望保留共享符号链接并改为按账号文件隔离，可在主账号的 `config.toml` 顶层设置 `mcp_oauth_credentials_store = "file"`（通过 Codex 配置接口或编辑 `~/.codex/config.toml`）：所有共享这份配置的账号都会采用该设置，同时各自的 `CODEX_HOME` 仍决定各账号 MCP OAuth 凭据文件的实际位置。原本存在系统钥匙串里的授权不会自动迁移，使用者可能需要在对应账号重新授权受影响的远程 MCP 服务器。（或者按 Doctor 提示，把经批准的委托 OAuth 服务器接入 Shared Auth Facade。）

改完后再运行 `sideby doctor codex`，确认告警消失且符号链接保持原样。

## Claude 额度

sideby 直接问 Claude Code 每个订阅账号的额度，不用任何设置：

```sh
sideby quota claude             # 每个 Claude 账号的 5h / 7d 额度和数据时间
sideby quota claude --refresh   # 不用上次的结果，现在再问一次
```

- sideby 用该账号自己的配置目录运行 `claude -p /usage --no-session-persistence --output-format json`，关掉你的 hook 和 MCP 服务器，工作目录是 sideby 自己的文件夹。Claude Code 用自己的登录回答，不开模型回合：2026-10-30 用 Claude Code 2.1.314 实测，这次回答不花钱，约 4 秒，不保存会话。sideby 只留下百分比和重置时间，回答里的其他内容（你的会话、skill、MCP 服务器）一概不存。
- 每个账号最多每 15 分钟问一次；账号正在这台电脑上用时（最近 5 分钟有会话写记录）每 5 分钟问一次，因为一个长回合十几分钟就可能用满 5 小时额度。面板开着时在后台问；面板或状态栏里的**刷新**会立刻再问。
- 只管某一个模型的每周额度（Claude Code 里的 `Current week (<模型>)`）以模型名显示，不影响选哪个账号。
- 在面板**设置 › 额度查询**里关掉，或运行 `sideby quota check claude off`，或在配置里写 `"quota": { "check": { "claude": false } }`。CI 里不问。未登录的账号、用 API key 的账号不问。问失败时（Claude Code 版本太旧、没登录），sideby 说明原因，并保留上次的数字。

### 会话进行中的实时额度

会话进行时，Claude Code 每次回复后也会把额度交给 status line 命令。sideby 显示两份里较新的那份；但同一个窗口里，较新的 status line 数字比 `/usage` 的低时，当它是旧数字：同一窗口的用量只会涨，所以显示高的那份。自动接力只读这一份，所以它需要做一次可还原的改动：

```sh
npm i -g sideby                   # status line 每次刷新都会调用 sideby
sideby quota setup claude         # 只展示 diff，不改文件
sideby quota setup claude --yes   # 写入改动
sideby quota teardown claude      # 把原文件逐字节还原
```

`setup` 修改 `~/.claude/settings.json`：把你的 `statusLine.command` 包成 `sideby statusline-tap --orig-b64 <原命令的 base64>`，用 base64 是为了原命令里的引号和空格不被拆坏。原来没有 status line 时，设成 `sideby statusline-tap`，它会输出一行 `5h 72% · 7d 44%` 这样的内容。你没设 `statusLine.refreshInterval` 时，它一并设成 30：Claude Code 每 30 秒重跑一次 status line，会话停下来等后台子代理时也跑，额度保持最新；你自己设的值保留不动。旧版 sideby 包装过、但没有这个键的，再跑 `sideby quota setup claude` 只会加这一个键（自动接力打开时，`sideby doctor` 和 `sideby handoff status` 会提醒）。原始字节存进 sideby 的状态目录。status line 的显示不变；实测多出的冷启动耗时中位数约 82 ms。

Claude Code 每次刷新都会运行这个包装命令，所以 `sideby` 不在 `PATH` 上、或者来自 npx 缓存时，`setup` 会拒绝，并提示先执行 `npm i -g sideby`。

`teardown` 只在文件仍是 `setup` 写入的样子时才还原。如果之后你改过它，`teardown` 会拒绝并给出 diff，请手动把 `statusLine.command` 改回原命令（就是 `--orig-b64` 后面那段 base64），原来没有 `statusLine` 的就整段删掉。

`settings.json` 链接到主账号的账号（默认如此）共用这一次 setup，都能拿到 status line 的读数。自己有一份 `settings.json` 的账号，要等它自己的 status line 也这样包装后才有这份读数；在那之前仍显示 Claude Code 通过 `/usage` 报的额度。Codex 的额度不用设置，见 [Codex 额度](#codex-额度)。

### 两个目录，同一个登录

有时同一工具的两个账号登录的是同一个 claude.ai 账号，例如 `~/.claude` 和 `~/.claude-001` 的 email 和组织都一样。Claude 只给这个登录算一份额度，但每个目录只记下自己会话看到的数字，所以可能一个显示快用了一半、另一个几乎没用。sideby 会自己认出来（比较它已经显示的 email 和组织），然后：

- 两边显示同一份、最新的额度，并说明读自哪里：`sideby quota` 写 `read from claude:001 (same login)`，面板里鼠标悬停在额度上也会说明；
- 标出来：`sideby list` 里是 `claude:001 = main`；面板里它们合成一行，标着 **2 个目录 · 共用额度**，额度和额度提醒都只显示一次。展开这一行，能看到每个目录各自的短命令、最近使用和 token，以及 **复制启动命令** 按钮；这一行的 **⋯** 菜单里每个目录各有一段；
- 不在它们之间接力：在 sideby 启动的会话里运行 `sideby next` 时，跳过这个登录的另一个目录；自动接力也跳过它，`order` 里写了也一样，并说明原因。只有一个例外：会话所在目录的登录没了时，另一个目录可以接手，因为它有自己的登录。

用量（token）仍按目录分别统计。sideby 自己不会移动或删除任何目录：可以两个都留着，给其中一个换个号，或者把多出来的那个并进主账号（见下）。Codex 账号在 email 和 ChatGPT 工作区（workspace）都相同时，也这样合在一起：同一个 email 可能属于几个工作区，各有各的额度，所以 sideby 还会比较每个目录登录的是哪个工作区。它从目录的 `auth.json` 里读这一项只为比较，从不显示也不保存；工作区不同的两个目录分开显示。Grok Build 账号在 email、x.ai 用户和团队都相同时也这样合在一起，同样从 `auth.json` 读来只做比较。Grok Build 2.0 改为通过 Cursor 登录，不保存 email：登录同一个 Cursor 用户的账号合在一起，不显示 email。

#### 只留一个目录：把多出来的并进主账号

同一个登录的第二个目录不会多出额度，还把你的会话、项目记忆和短命令分成两半。对 Claude Code，sideby 可以把它并进主账号：

```sh
sideby merge claude:001        # 显示计划，什么都不改
sideby merge claude:001 --yes  # 执行
```

在面板里，展开标着 **2 个目录 · 共用额度** 的那一行，在多出来的目录上点 **并入主账号…**；或者打开 **设置 → 重复目录**。两处都先显示同一份计划。

它按这个顺序做：

1. 把这个目录的会话（连同子 agent 记录、检查点、计划和任务列表）和项目记忆放进主账号。主账号里的文件不会被替换，记忆索引只追加缺的行。两个目录里有同一个会话但内容不同时，主账号保留自己的那份（恢复会话时打开的就是它），另一份放进该项目目录下的 `merged-from-001` 目录；其他内容不同的同名文件，换名为 `<名字>.001.<扩展名>` 放在旁边。
2. 把它的短命令改指主账号（`cc001` 以后启动主账号，原来的参数保留），「让 AI 帮我」用的账号、置顶、接力顺序里的位置和接手其他组织账号的许可也一样。
3. 每个文件在主账号里都有了位置，才把目录完整地移入废纸篓。在那之前，目录里什么都不改。只有这个目录才有的设置、skill 或脚本不会移过去：计划和结果都会列出来，清空废纸篓前先把还要用的复制出来。它有桌面应用数据的话，也一起移入废纸篓。不删除任何东西。

合并后会话显示在主账号下，token 只算一次。

下面几种情况 sideby 会拒绝，并说明该怎么办：这个目录和主账号不是同一登录；它还有会话在运行，或它的桌面应用开着；任一边的会话文件里有链接（sideby 从不跟随链接）；主账号有一部分经链接实际放在这个目录里；要读的文件读不了；两个目录不在同一个磁盘上。这些都在改动任何东西之前查完。

如果还是中途停下了，sideby 会把目录完整地留在原处（是别的程序移走的就照实说），并说明做到了哪一步：要么短命令和设置都没改，要么它们已经改用主账号，旧目录还没移走。先解决它指出的问题，再运行一次 `sideby merge claude:001 --yes` 就能做完。在那之前，用量里它的会话可能在两个账号里各算一次。这时要写账号名，不要写短命令，因为短命令可能已经启动主账号了。

合并不能自动撤销，但废纸篓里的目录是完整的：移回来，它就是原来那个账号。主账号保留得到的内容，短命令仍然启动主账号。两边都有的文件在磁盘上是同一个，所以清空废纸篓不影响主账号的那份，但用工具覆盖废纸篓里的文件会连主账号那份一起改掉。每次合并都记在 sideby 状态目录的 `merges/` 里（`~/.local/state/sideby/merges/`）：主账号得到了哪些文件，哪些因为不同而另外保留，短命令、置顶和接力顺序原来写的是什么。

Codex 和 Grok Build 的历史不能靠移动文件合并，所以 `sideby merge` 只支持 Claude Code。对它们，可以保留目录、给它换个号登录（`sideby login <account>`），或删除它（`sideby remove <account>`，连同历史一起移入废纸篓）。

想给其中一个换成别的账号，在面板里它那一行点 **换个账号登录**，或者运行 `sideby login <account>`（例如 `sideby login codex:team`）。在工具里做不到：Codex 没有 `/login`，任务运行时 `/logout` 也被禁用。浏览器通常会直接用已经登录的账号。所以在 macOS 上，主账号以外的 Claude Code 账号会在无痕窗口里登录，浏览器按 Google Chrome、Microsoft Edge、Brave、Chromium、Firefox 取第一个已安装的；`--private` 让主账号也这样，`--default-browser` 改用平时的浏览器。Codex 和 Grok Build 要在授权前先在浏览器里退出那个账号，或者把它们打印的链接复制到无痕窗口打开。sideby 开始前会说这个目录现在登录的是谁，结束后说它有没有换成自己的登录，还是同一个。它不会先退出原来的登录：中途放弃时旧登录还在。

### 登录已过期

Claude Code 的登录可能已经过期，但账号看起来仍是已登录：下一次会话里 Claude Code 会回答 `Login reached its time limit · Please run /login`。sideby 从这个账号自己的会话记录（最新 20 个会话的末尾部分）和额度查询里发现它，从不读 token。Grok 和 Antigravity CLI（`agy`）的登录也会这样过期：它们的额度查询要求重新登录，sideby 把这当作登录已过期：

- `sideby list` 的 LOGIN 列显示 `expired`，表后多一行 ``claude:work: sign-in expired; sign in again with `sideby login claude:work` ``；`--json` 带 `loginProblem: { "kind": "expired", "since": … }`。
- `sideby doctor` 报 warn `login.expired`，给出同一条命令；`--fix` 修不了它，只有 warn 时退出码仍是 0。
- 面板在那一行标 **登录已过期**，旁边是 **重新登录**（在你的终端里打开 `sideby login <账号>`）；只要有账号过期，顶部就有一条横幅。两个目录同一个登录合成一行时，会写明是哪个目录过期。状态栏在该账号旁标 **⚠ 登录已过期**。
- `sideby next`、挑选命令（pick command）、面板推荐和自动接力在你重新登录前都跳过它。
- 打开自动接力时，登录失效的 Claude Code 会话或 Orca 聊天会自动换到下一个账号继续，和额度用完时一样。与登录无关的错误（403、key 无效、断网）不会换账号。
- 每次过期弹一条桌面通知，写明要登录哪个账号。在 macOS 上点它会打开面板，顶部就有**重新登录**；第一次 macOS 会问是否允许 sideby 发通知，允许后才显示提醒。系统可能不显示它，所以横幅和状态栏标记一直都在。用 `sideby config set login.remind false --yes` 关掉。

账号下一次会话成功或额度查询成功后，标记自动消失。`sideby login`（或 **重新登录**）正常结束后，如果额度查询开着，sideby 立刻查一次这个账号的额度，并打印 `claude:work is signed in again`；否则面板显示 **已重新登录，等待确认**，直到下一次会话确认。Claude Code 的各种提示里，只有它自己说 “Login reached its time limit”、“OAuth session expired and could not be refreshed” 或 “OAuth access token has expired” 才算，会话里和额度查询的回答里都一样：只有 `/login` 提示或 “Invalid API key” 不算过期。带自动接力的会话里，“Not logged in” 也算。API 账号从不检查，目前检查 Claude Code、Grok 和 Antigravity CLI（`agy`）。

Claude Code 账号的登录也可能整个丢了，而且没有任何这类提示。sideby 下一次向这个账号查额度时就能发现，不用等会话失败：这个账号自己的额度查询之前拿到过数字，现在 Claude Code 说它没有额度了。同一登录的几个账号，sideby 平时只问其中一个（见下文 [数字有多新](#数字有多新)），所以平时这样检查的是被问的那个；这个登录的其他目录丢了登录，一般要等那里的会话失败才能发现。自己的额度查询从没拿到过数字的账号不会这样标记，因为用 API key 或 Console 计费的账号也是同样的回答。这时它的额度显示为查询失败，下一步是 `sideby login <账号>`。它有状态栏读到的数字时，数字照常显示，并注明这次查询失败；只有同一登录的另一个账号有成功读数时，你看到的就是共用的那份读数。只是这次没拿到数字（比如断网）的查询稍后再试，不标记任何东西。

## Codex 额度

sideby 每 15 分钟向官方 Codex CLI 查询当前额度，不创建会话。面板和状态栏的「刷新」会立即再查一次，也可以运行 `sideby quota codex --refresh --json`。用 `sideby quota check codex off --json` 或面板「设置 › 额度查询」关闭；CI 中不查询。

首次查询成功前，本地会话记录作为备用来源。成功后，即使会话又写出旧额度，也不会覆盖查询结果。查询失败会保留上次读数，显示记录时间和原因；按提示更新 Codex 或登录。已用 Codex CLI 0.163.0 验证。

### 重置次数

OpenAI 有时会给订阅送**重置次数**：一次性的额度，用掉一次，能在窗口自己重置之前恢复额度。Codex 在回答额度时会一并说出账号还有几次，所以 sideby 把它显示在额度旁边：面板里账号的额度条下面写「可用重置 1 次」（悬停能看到最近一次什么时候到期，前提是 Codex 说了），状态栏菜单里写在账号那一行的末尾，`sideby quota` 里也有（`--json` 的 `limitResets`，含 `available`、`observedAt`、`nextExpiresAt`）。同一登录的几个账号共用一个数，只显示一次。Claude Code 和其他工具不报这个数，所以不显示，这不代表它们没有。按 Codex CLI 0.167.2 的协议读取（2026-11-12）。

### 使用重置

用掉一次重置不能撤销，所以 sideby 从不自己使用：自动接力、`sideby next`、无人值守、状态栏菜单都不会。每一次都要你确认。

**Codex。** 在面板里点账号那一行的「使用重置」，或者运行：

```sh
sideby quota reset codex:main          # 只展示计划，什么都不改（退出码 10）
sideby quota reset codex:main --yes    # 使用一次
```

账号手里有重置、而且用得上时，按钮直接显示在这一行：5 小时窗口到 60%、每周窗口到 85%，或者有一次重置 72 小时内到期。其他时候它在这一行的菜单（⋯）和搜索里。状态栏菜单里，账号下面的「使用重置…」会打开面板上同一个确认框。

确认之前，sideby 先向 Codex 读一次当时的数字，并列出：这个账号、同一登录的其他账号（它们共用一份额度，所以重置对它们都生效）、每个窗口用了多少和各自什么时候自己重置、手里有几次、用完还剩几次、最近一次什么时候到期（Codex 没说就写未知）。Codex 事先不说一次重置会恢复哪几个窗口，所以 sideby 也不做承诺。

确认之后，请求由 Codex 用它自己的登录发出，sideby 不读任何凭据。随后 sideby 再向 Codex 读一次额度，显示它报告的数字。sideby 自己从不改次数、不改额度条，你看到的就是 Codex 说的：

- **已使用一次重置。** 显示新的数字，同一登录的每个账号都是。
- **没有用掉。** Codex 回答现在没有可以重置的额度，或者这个账号没有重置。数字保持原样。
- **结果不明。** 没有及时收到答复，或者 Codex 中途停了。sideby 没法判断有没有用掉，并会照实说。点「再查一次」（或者再跑一遍同样的命令）：它重复的是同一个请求，Codex 认得出来，所以不会多用一次。在 Codex 给出最终答复之前，sideby 一直留着这个请求。如果这个账号之后换了一个登录，sideby 不会从它重发：用原来的登录重新登录，再查一次。
- **已使用；额度待更新。** 重置已经用掉，但额度暂时没读到，下一次检查时更新。

**Claude Code。** 它的命令行既说不出账号有几次重置，也用不了。重置要在 Claude 的用量页上使用，用了之后对 Claude Code 同样生效。账号有窗口到了提醒线（Fable 的每周窗口也算）时，面板在这一行显示「去 claude.ai 使用重置」；其他时候它在这一行的菜单和搜索里，`sideby quota reset claude:work --open` 和状态栏菜单里账号下面的「使用重置…」也一样。它会用你给这个账号选的浏览器用户打开 `https://claude.ai/settings/usage`（见[在哪个浏览器登录过](#在哪个浏览器登录过)），没选就用默认浏览器。链接后面写着它会在哪里打开；点这个名字可以换一个 Chrome 浏览器用户打开（命令行是 `--open --profile <名字>`）。sideby 找过这个账号的浏览器用户却拿不准是哪个时，点链接会先让你选。sideby 看不到那个页面登录的是谁，也看不到它有没有重置：把鼠标停在链接上，能看到这个账号的邮箱和哪些窗口紧张，请核对页面登录的是不是它。你回到面板时，sideby 会查一次这个账号的额度。

Claude 的重置恢复哪一部分额度，是 Anthropic 的规则，不是 sideby 的：Fable 的重置恢复这一周里 Fable 的份额，5 小时窗口的重置把这个窗口整个恢复。见 Anthropic 的 [What is a limit reset?](https://support.claude.com/en/articles/17007452-what-is-a-limit-reset) 和 [Claude Fable 5.2 launch offers](https://support.claude.com/en/articles/17506494-claude-fable-5-2-launch-offers)。

也可以让 AI 来做：「给 codex:main 用一次重置」。它会先给你看计划，问过你再确认。

按 Codex CLI 0.167.2 的协议核对（2026-11-13）；核对时没有使用过真实的重置。

## 数字有多新

每个数字都带读取时间和来源：在面板里悬停额度条，在状态栏里悬停账号，或者看 `sideby quota` 每行末尾的时间（`--json` 里是 `observedAt` 和 `source`）。某个模型自己的每周窗口（比如 Claude Code 的 Fable 周额度）可能比旁边的 5 小时和每周数字旧，因为 status line 只报后两个；这样的窗口带自己的 `observedAt`，新旧也按它自己的时间算。

- 数字比 sideby 查询的间隔旧（15 分钟；Claude Code、Codex、Antigravity CLI 账号在用时每 5 分钟查一次）才在旁边写出年龄。查询失败会立刻标出。
- 超过 1 小时的数字标为旧数据，除非读到之后这台电脑没再用过这个登录；网页和其他电脑上的用量看不到。
- 打开状态栏菜单、面板或 Orca 的新建会话菜单时，超过 5 分钟的数字会自动重新查询（Grok Build 这类看不出是否在用的工具是 15 分钟）。先显示上次的数字，新数字到了就地换上，不用点「刷新」。查询失败的账号（比如登录已过期）会在自己那一行说明。
- 窗口过了工具给出的重置时间，sideby 会马上再问一次，不用等满常规间隔，所以刚恢复的账号很快就显示有余量（空闲的 Antigravity CLI 账号在你打开菜单、面板或用到它时再查）。每个重置时间只多问一次；这次没问到，就按平时的节奏继续。
- 同一登录的账号是同一份额度，所以 sideby 只问其中一个（按你的顺序第一个已登录的），答案显示在所有目录上。同时最多问 4 个工具：先问你置顶的账号，再问快用完的，然后按最近使用的先后。
- 面板和状态栏先显示手头已有的数字，哪个账号的答案回来了就更新哪个；「刷新」仍然把所有账号重新问一遍，账号 `…` 菜单里的「刷新额度」可以单独刷新这一个账号。

## Grok 额度

Grok Build 在自己的 `/usage` 页面里显示每个订阅本周用了多少 credit。sideby 向 `grok` 命令行要同样的数字，不需要任何设置：

```sh
sideby quota grok             # 每个 Grok 账号的 7d 已用和重置时间
sideby quota grok --refresh   # 现在重新查询，不用上一次的结果
```

- sideby 用这个账号的 `GROK_HOME` 启动 `grok agent --no-leader stdio`，让它查询额度。请求由 Grok 用自己的登录发出；sideby 不读 `auth.json`，自己也不发任何请求，也不会开会话。
- 每个账号最多每 15 分钟查一次。面板开着时会在后台查询，点 **刷新** 会立即重新查询。
- 两次查询之间，sideby 也读 Grok 每次开会话、每轮对话结束时写进这个账号 `logs/unified.jsonl` 的额度，显示较新的那一份。
- 不想查询时，在面板的 **设置** 里把 **Grok Build 额度** 设为 **关**，或在 config 里写 `"quota": { "check": { "grok": false } }`。在 CI 里默认不查。
- 未登录的账号、用 API key 登录的账号不查。查询失败时（Grok 版本太旧、没网），面板会说明原因，并保留上一次的数字。

有了额度，`sideby next grok` 也能给 Grok 账号排序，自动接力也能在 Grok 撞上限之前开始（见下文）。

## 自己排顺序

在面板右上角打开 **设置**，点 **账号顺序与置顶**（也可以在排序菜单最后选 **调整顺序与置顶…**）。列表上方出现一条横栏，每行变短：按住把手（⋮⋮）拖动工具分组或账号，或者点 ↑、↓ 按钮。每次移动立即保存；排好后点 **完成**（或按 Esc），提示里的 **撤销** 能回到开始调整前的顺序。用键盘时，Tab 到把手上，按 `↑` / `↓` 移动（`Home` / `End` 移到最前、最后）。

- 调整过之后，排序显示 **我的顺序**；其他排序（按额度、名称、最近使用）照常能用，你排好的顺序会留着。工具分组在任何排序下都按你的顺序。
- 账号只能在本工具里移动。同一登录的两个目录是一行，一起移动。
- 新账号排在本组最后，新工具排在所有分组最后。横栏里的 **恢复默认顺序** 会清掉你的顺序。
- `sideby list` 和 `sideby quota` 也按这个顺序。它存在 config 的 `display` 里，只影响显示：`sideby next` 和自动接力照旧按额度挑账号。

### 置顶账号

打开账号行的 **⋯** 菜单，选 **置顶**；也可以在 **设置 › 账号顺序与置顶** 里改，或者运行 `sideby pin <账号>`。置顶的账号名字前有一个小图钉，不管怎么排序都在本工具最前；`sideby list` 也把它排在最前。每个工具最多 3 个；调整顺序时，置顶的账号只在置顶的几个之间移动。**恢复默认顺序** 不会取消置顶；在同一个菜单里选 **取消置顶** 就取消。置顶不影响 `sideby next` 和自动接力选哪个账号。

### 隐藏工具或账号

列表里有不用的工具或账号时，打开账号行的 **⋯** 菜单，选 **隐藏这个账号** 或 **隐藏整个 Claude Code**（按它所属的工具）；也可以在 **设置 › 账号顺序、置顶与隐藏** 里点眼睛按钮，或者运行 `sideby hide pi` / `sideby hide claude:old`。隐藏后，它不出现在面板的列表、计数和提醒里，也不出现在菜单栏和 `sideby list` 里；列表下方一行写着已隐藏几个，其中有账号需要处理时带一个红点，点 **显示** 就在本页带着 **已隐藏** 标记显示出来。同一登录的两个目录一起隐藏。隐藏只影响显示：账号照常能用 `sideby run` 启动，照常能在会话历史里搜到，`sideby next` 和自动接力照常能选它（不想让它接班，就改接力规则）。**恢复默认顺序** 会保留隐藏。新工具、新账号默认显示，你隐藏了才不显示。


CLI 设置（也支持 `--json`）：

- `sideby pin claude:work` / `sideby unpin claude:work`：按 Same Login 整组置顶或取消，每 Family 最多三组。重复操作不改变配置；满了先取消一个。
- `sideby hide pi` / `sideby unhide pi`：隐藏或显示整个工具；`sideby hide claude:old` 连同它的 Same Login 隐藏一个账号。`sideby list --all` 会连隐藏的一起列出；`sideby list --json` 总是全部返回，隐藏的带 `hidden: true`。
- `sideby order`：显示 Display Order 并标记置顶和隐藏。`sideby order claude work main` 设置账号名顺序；`sideby order --families codex claude` 设置 Family 顺序。未知名字报错。`sideby order --reset` 恢复默认顺序，保留置顶和隐藏。
- `sideby quota check grok on` / `sideby quota check grok off`：保存联网额度开关。`sideby quota --refresh` 刷新每个支持联网查询的 Family，仍遵守关闭设置和 CI 限制。
- `sideby update --auto on` / `sideby update --auto off`：立即保存 Auto Update 开关，本次不查更新、不安装。
- `sideby handoff status --json`：在就绪状态之外返回 `overview.settings`、`overview.takeover` 和 `overview.recent`。

## 模型与 effort

每个账号行会显示它用的模型和 effort，例如 `opus · high`；鼠标悬停能看到来源：sideby 为这个账号设置、最近一次会话，或工具自己的设置（账号还没有会话时才用）。点它（或账号菜单里的 **模型和 effort…**）就能只为这个账号选模型和 effort。sideby 把选择存成这个账号在它自己配置里的启动参数（Claude Code 用 `--model`、`--effort`，Codex 用 `-m` 和 `-c model_reasoning_effort=…`），所以共用同一个 `settings.json` 的账号也能各用各的，工具自己的文件不变。它只影响之后用 sideby 启动的会话（短命令、`sideby run`、`sideby next`、自动接力）；直接敲 `claude` 不受影响。shell 里的 `ANTHROPIC_MODEL`、`CLAUDE_CODE_EFFORT_LEVEL` 和组织下发的设置仍然优先，sideby 看不到它们。在终端里：`sideby model cc002 opus --effort high`（加 `--yes`）；用 `default` 清掉某一项。

## 桌面应用

在 macOS 上，sideby 可以用某个账号打开 Claude Desktop 或 Codex 应用，几个账号的窗口可以同时开着：

```sh
sideby desktop claude:work     # 也可以用短命令：sideby desktop ccw
```

在面板里，在账号的 ⋯ 菜单里选 **打开桌面应用**（这个账号的窗口开着时显示 **桌面应用已打开**，选它会把窗口切到前台）。`sideby list` 多一列 DESKTOP，`--json` 里每个账号多一个 `desktopApp` 字段。

- 主账号照常打开应用。其他订阅账号打开一个新窗口，用这个账号的目录（`CLAUDE_CONFIG_DIR`，Claude Desktop 的 Code 标签页就用这个账号的 Claude Code 设置；`CODEX_HOME`，Codex 应用和终端里的这个账号共用登录）和它自己的数据目录 `~/Library/Application Support/sideby/<家族>/<账号名>/`。
- 这个账号的窗口已经开着时，sideby 把它切到前台，不会再开第二个。它从不关窗口，也不复制或修改应用。
- API 账号不能打开桌面应用：应用只认订阅登录。
- 第一次要在 Claude Desktop 里登录。登录时先关掉其他 Claude Desktop 窗口：浏览器通过 `claude://` 链接把登录结果送回来，可能被别的窗口接走。Codex 一般不用在应用里登录；账号没登录时先运行 `sideby login <账号>`。
- 登录页可能推荐你的主账号，比如 Codex 应用显示「Welcome back」加主账号邮箱。给其他账号登录时不要点它：点了这个账号就登成了主账号。选「使用其他账号」，Codex 也可以先用 `sideby login <账号>` 登录。
- 新账号的数据目录建好时，Claude Desktop 的 MCP 设置 `claude_desktop_config.json` 会链接到主账号那份。`sideby doctor` 会检查这个链接，从不替换那里的文件。Claude Desktop 经常自己建一份（主账号当时还没有这个文件，或者它保存偏好设置时），这没有问题。这时 doctor 只核对里面的 MCP 服务器：和主账号不一样时，`sideby doctor --fix`（或面板里的“全部修复”）把主账号的服务器同步进去，文件其他内容保持不变。

已知限制：所有窗口在 Dock 里的图标一样。主账号没开、别的账号的窗口开着时，点 Dock 图标切到的是那个账号的窗口，这时主账号要从 sideby 打开。应用自动更新后会以主账号重启，其他账号要从 sideby 再开一次。用别的数据目录的窗口不能和 Claude in Chrome 配对。sideby 用应用现在认的设置打开它们（`--user-data-dir`，Codex 还有 `CODEX_ELECTRON_USER_DATA_PATH`），以后的版本可能会改。从 Claude Code 或 Codex 会话里打开的应用不会继承那个会话的环境变量。其他平台和宿主暂不支持。

### Grok Bot 窗口

Grok Bot 用 Cursor 账号登录，和 Grok Build（`grok` 命令）以及上面的任何账号都无关。Grok Bot 自己的账号菜单能保存几个账号，但同一时间只登录一个。sideby 给每个 Grok Bot 窗口起一个名字，几个窗口可以同时开着，各登录一个账号：

```sh
sideby desktop grok-bot:002    # 新名字就开一个新窗口；同一个名字再运行就是打开它
sideby desktop grok-bot        # Grok Bot 自己的默认窗口（grok-bot:main）
```

在面板里，账号下面的 **Grok Bot** 组列出这些窗口：每个是否开着、是否已登录，一个打开或切到前台的按钮，组底部有 **再开一个 Grok Bot**（名字预填下一个空闲的，比如 `002`）。`sideby list` 显示同样的列表。

- 新窗口一开始没有登录。在里面用你想给这个窗口的账号登录，登录时先关掉其他 Grok Bot 窗口：浏览器可能把登录结果送回别的窗口。
- sideby 按 Grok Bot 最后写下的状态显示窗口是否已登录，但不显示登录的是哪个账号：要知道这个就得读登录文件。起一个能分清的名字。
- 每个新窗口的数据放在 `~/Library/Application Support/sideby/grok-bot/<名字>/`。`sideby desktop grok-bot:<名字> --remove --yes`（或面板里的 **删除**）删掉这个目录，也就是退出这个窗口的登录、删掉它在这台 Mac 上的数据。先退出那个窗口。主窗口是 Grok Bot 自己的，不能删。
- sideby 打开 Grok Bot 时把 `SAND_USER_DATA_DIR` 设成这个窗口的目录（Grok Bot 0.79.3 认它），同时带上旧版本认的 `--user-data-dir`；你自己环境里的 `SAND_DATA_ROOT`、`SAND_USER_DATA_DIR` 会把窗口指到别处，所以先清掉。以后的 Grok Bot 版本可能会改。

## 在哪个浏览器登录过

账号一多，很容易忘记在哪个 Chrome 浏览器用户（Chrome 里的"工作""个人"这类用户）登录过 claude.ai 或 chatgpt.com。sideby 能把它找出来，并直接在那里打开网站。所有数据都只在本机读取，不会发到任何地方。

在面板里，在账号的 ⋯ 菜单里选 **在浏览器打开**。第一次选，它会说明要读取哪些数据，并提供 **开启** 按钮。开启后，找到了浏览器用户的账号会在邮箱后面显示地球图标和这个浏览器用户在 Chrome 里登录的 Google 账号，比如 **🌐 you@gmail.com**（没有登录 Google 账号时显示它的名字），点一下就能打开。在终端里：

```sh
sideby browser --enable        # 显示会读哪些数据；加 --yes 开启
sideby browser                 # 每个 Chrome 浏览器用户，以及它登录过的账号
sideby browser open cc008      # 用登录过 cc008 的浏览器用户打开 claude.ai
sideby browser open grok:main --profile Work
sideby browser set codex:main "Profile 7"   # 指定就是这个浏览器用户；--auto 改回自动识别
```

- sideby 读取这三样：每个浏览器用户的名字和它在 Chrome 里登录的 Google 账号；claude.ai、chatgpt.com、grok.com 和插件工具声明的官网在 Chrome Local Storage 里存的键名（不读内容）；Claude、Codex、Grok 和插件工具登录文件里的账号 ID，只用来比对。它不打开 Cookie、已存密码和钥匙串，也不改 Chrome。
- "登录过"的意思是：这个浏览器用户的数据里，有以这个账号登录的记录。网站退出登录后不删这些记录，所以一个账号可能出现在好几个浏览器用户里。这时 sideby 只留下 Chrome 里登录的 Google 账号和这个账号登录邮箱相同的那些；哪个都没找到的账号，配上 Google 账号就是它登录邮箱的那个浏览器用户（只有一个时）。
- 还是认错时，在面板账号详情里点它旁边的 **更改**，再在正确的浏览器用户旁点 **就是这个**。sideby 记住你的选择，以后都用它，并标上 **你选的**；**改回自动识别** 可以撤销。只改 sideby 自己的配置，不改 Chrome。
- 目前只支持 Google Chrome：macOS 上的，以及 WSL 里用的 Windows 上装的那个。网站改变存数据的方式后，sideby 会找不到，并直接告诉你没找到。

## 上下文调优

每个宿主在上下文涨过某个阈值后会自动压缩会话。`sideby tune` 用你最近 7 天的本地会话，重放其他阈值，估算哪个最省 token：

```sh
sideby tune                  # 所有账号
sideby tune claude:work      # 一个账号，或一个家族，例如 `claude`
```

这是估算，不是实测：换一个阈值，摘要保留的内容会变，记录里看不出来。Claude 按模型给推荐值（该模型在窗口内至少 200 次调用，且至少记录过一次压缩）。Claude Code 还会在对话安静大约一小时（一小时的 prompt 缓存快过期时）、且上下文达到 200K 以上时自己压缩一次。这和这里的大小是两回事：这个大小只管你在用的时候什么时候压缩；日志里的大多数压缩其实是空闲压缩，页面会告诉你有几次。Claude Code 只接受 100K 到 1M token 的大小，所以 sideby 绝不会建议低于 100K 的值；最省的就是 100K 时，建议的就是 100K（意思是「它允许的最低值」）。Codex 的默认阈值没有公开来源，只展示压缩时上下文有多大。Grok 和 pi 没有来源。

你不点，sideby 就不会改任何东西。打开面板的「上下文调优」页签（或账号菜单里的同名项），点「使用 80K」：sideby 会先告诉你改哪个文件、改什么（以及还有哪些账号共用这个文件），你确认后才写入。它只写一个键，该账号 `settings.json` 里的 `autoCompactWindow`，其余内容原样保留；点一下「撤销」就恢复原来的样子。已经在运行的会话不受影响，新开的会话用新值。在终端里同样可以：

```sh
sideby tune apply claude:work            # 只展示改动，退出码 10
sideby tune apply claude:work 120k --yes # 写入（不写大小就用建议值；写 `default` 就恢复默认）
sideby tune undo claude:work --yes       # 恢复原来的值
```

建议下面，每个 Claude 账号还有一个**大小菜单**（默认、几个常用值，建议值会标出来）：选一个，点「使用这个」，同样先预览、确认，也能撤销。选「默认」就是把这个键删掉。

把 `settings.json` 链到主账号的账号共用同一个文件，所以共用一个设置：面板里它们只显示一张卡（建议值按其中用得最多的模型来定），各账号自己的数字收在「各账号的详情」里，确认页会列出改动会影响的每个账号。为了显示「现在的值」，sideby 只读这一个键（Claude）或 `config.toml` 里的 `model_auto_compact_token_limit`（Codex），文件里其他内容一概不读。

## 网络检查

很多人通过代理或公司网络使用 Claude 和 Codex。代理断了，或者节点切到了别的国家，请求就会从别处发出，服务商可能因此标记账号。网络检查会在那之前拦下 Claude 和 Codex。它防的是人在支持地区时出的意外，不会让在不支持的地区使用变得合规。

在面板的**设置 › 网络检查**里打开：sideby 先显示你现在的请求从哪里发出，你再勾选允许的地区（sideby 不替你勾，当前地区也不会自动勾上），然后打开开关。每次改动立刻保存，确认的提示里有 **撤销**。在终端里：

```sh
sideby network allow US JP --yes   # 允许请求从这些地区发出
sideby network on --yes            # 打开
sideby network                     # 查看设置和每个地址最近的结果
sideby network check               # 现在查一次
sideby network diagnose            # 离线查看路由、TCP listener 和缓存 Guard 状态
sideby network ip lock --yes       # 可选：再限定只允许现在这个出口 IP
```

**出口 IP 限制（可选）。** 只查地区时，代理换到同一地区的另一个节点不会被发现。想连这种情况也拦下，就列出允许的出口 IP：列了以后，地区允许、并且出口 IP 是其中之一才放行；列表为空（默认）表示不限 IP。面板对话框里显示你现在的出口 IP，带**加入当前 IP**，有一个输入框可以手动填，已允许的 IP 显示成小块，点一下删除。在终端里，`sideby network ip lock --yes` 向 `api.anthropic.com` 和 `chatgpt.com` 查你现在的 IP 并加进去（代理让两者走不同节点时两个都加）；`sideby network ip add <ip> --yes`、`ip remove <ip> --yes`、`ip clear --yes` 改列表，`sideby network ip` 查看列表。拦截提示里不会显示 IP，只说出口 IP 不在你的列表里，并给出 `sideby network ip lock`。列表只在检查开着时生效，最多 20 个，关着时也可以改。列表里有不是 IP 的值时，检查开着就会全部拦下；用 `sideby network ip remove '<值>' --yes` 删掉。

面板里的**诊断连接**，或 `sideby network diagnose --json`，只能手动触发，而且只读。它不发 trace，只显示当前选中的脱敏代理（只留协议、主机和端口，无代理显示 `direct`）、本地回环地址的 TCP listener 结果和缓存 Guard 结果及检查时间。它不解析或连接远程代理，非 HTTP 代理未写端口时不猜默认端口；CLI 还跳过通用更新检查和 Unattended ended 通知的联网或写盘副作用。Clash、v2rayN 或其他代理软件的 direct、HTTP、SOCKS 设置都按同一方式识别。listener 能连上不代表 HTTP CONNECT、SOCKS 或上游代理可用。Guard 只支持 HTTP CONNECT；SOCKS 或 HTTPS 路由标为 `guardSupport: "unsupported"` 时，请配置 HTTP 代理或使用直连，sideby 不会自行切换出口。**让 AI 诊断**打开独立的固定只读任务，只带这些 facts；直接运行 `sideby ask --task network-diagnose` 也会现场生成同一组 facts。预览和任务文件写入前会清除 URL userinfo，不带无关上下文或安装、写入命令，也不修改网络设置或代码。打开网络对话框时原有的自动在线检查保持不变。

打开后，sideby 在启动 Claude 或 Codex 账号前，以及它启动的会话里每条消息、每次工具调用前都会检查。地区不在允许范围内，或者查不出来（代理没开、断网），这次启动、这条消息或这次工具调用就会被拦下，并说明原因和怎么办。会话中查不出时会先重试，最多约 30 秒，免得短暂断网把后台任务的完成通知这类工具不会重发的消息拦掉。这类消息在 Claude 会话里还是被拦了的话，sideby 会先扣住，等网络恢复后再交给会话，会话不会白等；面板顶部会出现横幅，带**重新检查**按钮。临时跳过一次：`sideby run <账号> --ignore-network`。不想检查了就运行 `sideby network off --yes`（或在面板里关掉），正在运行的会话也会马上放行，会话里的拦截提示也会这样说。不知道该允许哪些地区，或者被拦了不知道为什么？点对话框或横幅上的**让 AI 帮我**，会用你自己的 AI 开一个任务：它先查你现在在哪，再问你允许哪些地区，你同意后才改设置。

- sideby 带着账号的代理设置，访问服务商自己的 `/cdn-cgi/trace`（`api.anthropic.com`、`chatgpt.com`），所以检查和真实请求走同一条路。请求不带任何凭证、账号或身份，缓存只保留国家或地区和地址的哈希；你允许的出口 IP 以原文存在设置文件里。结果 60 秒内复用，大多数消息不用等；换 Wi-Fi、开关 VPN 能马上发现，代理软件里切换节点约一分钟内发现。
- 只检查 sideby 启动的会话。直接运行 `claude` 或 `codex` 不检查。
- Codex 要先信任 hook 才会在会话中检查：在那个账号里输入 `/hooks`，信任 `network-hook`。之前只在启动前检查。自己带了 `--settings` 启动的 Claude 会话也只在启动前检查。
- API 账号（用密钥登录的账号，不管接口指向哪里）一律不检查。支持 `http://` 代理；SOCKS 代理没法通过它检查，按“查不出”处理。
- 同一地区内出口 IP 变了，只提示，不拦截；列了允许的出口 IP 时除外。
- 开关、允许的地区和允许的出口 IP 存在 `~/.config/network-guard/config.json`，其他网络检查工具可以共用这份文件，结果存在 `~/.cache/network-guard/`。旧版 sideby 的设置会在第一次运行时搬过去，只搬一次；之后删掉这个文件，检查就是关着的。请用 `sideby network` 或面板修改，不要手工改文件。

## 无人值守（Unattended Mode）

睡前让几个账号跑长任务，第二天却发现会话停在一个提问上，或停在 Claude Code 连 bypass 模式也会弹的确认框上。无人值守是整台电脑的一个状态，意思是现在没人能回答。开着时，sideby 启动的 Claude 和 Codex 会话不停下来等人：

- 模型不能提问。可回退的选择按推荐继续，把问题和选择写进最终汇报；删除、对外发送、发布、部署、付费这类难回退的事不做，跳过，被拒的问题没覆盖到的再用 `sideby unattended defer "<一句话>"` 记下；你自己的规则或项目文档已对这类事常设授权的，照授权做。没能问出口的问题也会记下：这些就是你的 **Pending Decision（待你决定）**。
- 模型不调提问工具、而是在回合最后写一句文字问题就停下时（「Want me to …?」「你回来后选一个」，或者消息里任何位置有一行「需要你拍板」「Needs your decision」，后面跟再长的汇报也算），会话会带着同样的指示再接着跑一次，问题也记成一条 Pending Decision。以做完的汇报结尾的回合照常结束。
- 在 Claude 会话里，Claude Code 要弹出的权限确认（比如 bypass 模式下也会弹的「Dangerous rm operation not ruled out」，后台子 agent 里也一样）在弹出之前就被回答「不行」。模型会读到怎么不用确认就做完这一步（写死路径、`rm` 目标里的变量写成 `"${VAR:?}"`、普通 bash 写法、`rm` 单独一条命令），或者跳过并记下原因。每个被拒的请求也记成一条 Pending Decision，写明来自哪个子 agent。shell 命令只记程序名和 AI 自己对这一步的说明，命令里的密码不会被抄下来；整条命令留在会话里。
- 在 Claude 会话里，MCP server 要你填的表单不弹出，直接回绝；server 问了什么记成一条 Pending Decision。
- 在 Claude 会话里，回合因为暂时性的错误停下（服务器过载或出错、连接断了、不是额度用完的限流）时，sideby 分别等 1、2、4 分钟让它接着跑，并告诉模型先看做完了什么、从中断处继续。连续第 4 次失败就不再重试，记一条 Pending Decision 写明原因，你早上回来接着这个会话就行。额度用完的情况仍交给 Auto Handoff 或 Claude Code 自己等重置。

离开时打开，或者给它一张时间表：

```sh
sideby unattended on --until 07:30                # 也可以 --for 4h 或 --slot-end；最长 72 小时
sideby unattended off                             # 在时段内或离开生效时自动暂停
sideby unattended pause --for 1h                  # 临时暂停时间表和离开自动开启（pause off 恢复）
sideby unattended ask-while-here on               # 时间表时段内只要本机有人操作就照常提问
sideby unattended when-away on                    # 锁屏满 5 分钟或闲置满 10 分钟时自动进入无人值守
sideby unattended schedule preset weeknights      # 周一到周五，23:00 到次日 08:00
sideby unattended schedule add --days sat,sun --from 01:00 --to 09:00 --name "Weekend nights"
sideby unattended                                 # 生效状态、政策、本机在场探测与待决定数量
sideby unattended pending                         # 等你处理的事，按项目分组；pending done <id> 或 --all
sideby unattended pending reopen <id>             # 把标错的恢复成待决定
sideby unattended pending --urgent                # 只看待你拍板的
sideby unattended pending seen <id>               # 看过了：不再算进角标，事项还在
```

**Schedule（时间表）** 里的每个 **Slot（时段）** 是星期几、开始和结束时间，按本机时区；结束早于开始就是到第二天早上，重叠的时段算一段；时段连起来覆盖一周每个小时时没有结束时间，这时 `off` 或 `pause` 会一直暂停到你恢复或再打开。`on` 不带时间时开到当前或下一个时段结束，没有时段就开 12 小时；手动开启的期限独立于后面重叠的时段。`ask-while-here`（macOS 上初次添加时段且未显式关闭时自动打开）让时段内只要本机屏幕未锁且 10 分钟内有操作就照常提问（绝不记录按键）；`when-away` 在时段外锁屏或闲置满 10 分钟时自动开启无人值守；`pause` 可同时暂停两条自动规则（在 `when-away` 生效时运行 `off` 会写 1 小时暂停）。每次改动都会打印撤销它的命令。只想让某一个会话无人值守、不管时间表时，启动时加 `--unattended`：`sideby run <account> --unattended`、`sideby next <family> --unattended`，短命令和挑选命令后面也一样（`ccw --unattended`）。这些都可以交给你的 AI：告诉它你今晚要离开就行。

- 它覆盖你第一次用它之后 sideby 启动的 Claude 和 Codex 会话：sideby 给每个会话加上自己的 hook（Claude 走 `--settings`，Codex 走 `-c hooks`），不往账号文件夹里写任何东西。运行一次 `sideby unattended setup agy --yes` 后，本机所有 Antigravity CLI（`agy`）会话的提问也会被覆盖；运行一次 `sideby unattended setup grok --yes`（新增一个文件 `~/.grok/hooks/sideby-unattended.json`）后，主账号的 Grok Build 会话也会被覆盖，`sideby doctor grok --fix` 会把这个文件复制到其他 Grok 账号。那之前已经在跑的会话、pi、桌面应用和直接运行的 `claude`、`codex` 不受影响；自己传了 `--settings` 的 Claude 会话同样不受影响。
- Codex 要你先信任一次这些 hook 才会运行它们：在那个账号里输入 `/hooks`，信任两个 `unattended-hook`（提问前一个，回合结束时一个）。Codex 按账号分别记住信任：几个账号共用的 hooks 文件改动后，每个 Codex 账号下次启动都会再弹一次 hooks 审核，在那个账号里信任改动过的 hook 后就不再弹。Codex 和 `agy` 都只管提问并跟随本机在场状态，离开前已经弹出来的框仍会等你；Claude 会话受益最全。
- hook 每次调用都现读时间表、手动状态和本机在场探测，所以 22:30 启动的会话进入时段、锁屏或解锁时会自动切换，不用重启。hook 自己出错时，会话就像没有这个功能时一样运行。
- 早上回来，`sideby unattended pending` 按项目（会话所在的仓库，worktree 算它的主仓库）列出它们，没人碰过的在前。多数时候你直接在会话里回复，不会去点已处理，所以 sideby 读每个会话自己的记录（Claude 和 Codex）：记下之后你在那个会话里说过话的，标成 **you wrote in the session afterwards**（之后在这个会话里说过话）。这只说明你回来过，不说明事情处理完了，所以逐条看一眼，再用 `sideby unattended pending done <id>`（几条一起用 `--ids <a,b>`）标掉；标错了用 `reopen <id>` 恢复。斜杠命令、别的会话发来的消息、后台通知和 sideby 自己的提示都不算。它只读记录、只留时间，不调模型。
- 非你点头不可的几条排在最前：无人值守页最上面的 **Waiting for your OK**（待你拍板）只列没人碰过、要部署或发版、发消息、推送或合入共享分支、删除、改生产或付费的事（`sideby unattended pending --urgent`）。用固定规则挑，不调模型。菜单栏显示条数，挂了 sideby 的门户可以显示一个角标，点开就是这张清单（`#urgent`）。**Seen**（看过了）让它不再算进角标，事项留着，直到你标成已处理。
- 同一件事放一张卡片：同一会话里 15 分钟内接连记下的一个问题和它跳过的操作排在一起，带条数和一个**已处理（N）**，只标这张卡片里的这几条（撤销也只恢复这几条）。会话会被告知问题已经替你记下，只有问题没覆盖到的事才另记一条。
- Pending Decision 只存在本机，直到你标成已处理，标完 30 天后删除。一段无人值守结束时，sideby 通知插件一次（`unattended.ended` 事件，见[插件](plugins.zh-CN.md)），插件可以把它转给你自己的通知工具；sideby 自己不发任何通知。
- 提前回来了？直接在想用的会话里打字就行：你在哪个 Claude 会话里打字，那个会话在你每条消息后 30 分钟内照常问你，提问和确认框都照常出现（锁屏满 5 分钟后暂挂计时，解锁后接着算；锁屏不到 5 分钟不受影响）。其他会话照样按无人值守政策运行，之后也不用再打开。第一次生效时，会话里会显示一行说明。只有你打的字才算：后台任务的通知、`sideby send` 或别的会话发来的消息、sideby 启动会话时带的那条 prompt、AI 自己做的事都不算。替你往终端里打字的工具（比如 tmux `send-keys`）在 Claude Code 看来和你一样，会让那个会话算作有人在。例外是终端管理器的 agent 编排替你打的字，比如 Orca 的 `orca orchestration` 派活和消息提示：这些不算。这个版本之前启动的会话和 Codex 会话没有这个功能。`sideby unattended` 会列出这些会话；`sideby unattended off` 或 `pause` 全部关掉或暂停。
- 看到问题后走开了？Claude 会话给你看的提问或确认框会等你 10 分钟；只要设的不是 `off`（一直等），本机锁屏已满 5 分钟、之后又连续锁屏 60 秒，且无人值守政策允许时也会提前继续。到时还没人回答，会话就按上面的做法继续：能撤回的按推荐选项继续，确认框回答“否”，从不替你点“是”。回合末尾用文字提的问题也一样。每一条都会记下等了多久（“等了 10 分钟没人回答”）。无人值守政策关着时，问题一直等，到时段开始或离开电脑时再继续。`sideby unattended wait 30` 改等待时间（1 到 120 分钟），`sideby unattended wait off` 让问题一直等你。后台子 agent 的确认框和 Codex 仍然等你。开了 `when-away` 且不在时段内时，问题不会没显示就被拒：它先显示出来照上面这样等，会话读到的说明也写明你回来就恢复。
- `sideby config unset unattended` 之后启动的会话就不再加这个 hook。
- 用来测模型的评测脚本跑会话时设 `SIDEBY_EVAL=1`：提问和确认照样被拒，但不往你的 Pending Decision 里记任何东西。
- 面板里有单独的「无人值守」页（`sideby ui --page unattended`），macOS 菜单栏也同步显示状态、一键开关与待决定条数：清晰的三态卡片（「照常提问」「已暂停」「无人值守」）、「现在开」/「暂停」/「恢复自动规则」、「离开电脑时自动开启」、时间表上方的「人在电脑前时照常提问」、「照常问你的会话」、「没人回答时」、按项目分组的待你决定以及受保护范围。

## 进度提醒

Claude 会话常常在后台派出子任务或长命令，然后等它们跑完。等的时候它一句话也不说，很久没动静，你分不清它是在等、卡住了还是已经结束。打开进度提醒后，sideby 每 30 分钟（或你选的间隔）叫醒一次等待中的 Claude 会话，让它用一两句话告诉你在等什么、等了多久、有没有新输出。

```sh
sideby progress on               # 每 30 分钟一次
sideby progress on --every 15    # 换个间隔，1 到 240 分钟
sideby progress off
sideby progress                  # 开没开、多久一次
```

- 默认关：每次提醒是一轮模型调用，会读一遍整个对话，会用额度。间隔越长用得越少。
- 只在后台任务还在跑时提醒，一轮进行中从不提醒（不会紧跟在一次回答后面），所以任务跑完或你打了字，它自己就停。
- 打开后，之后 sideby 启动的 Claude 会话才有；关掉或改间隔，对已经在跑的会话也生效。
- 你不在时（无人值守）不提醒，除非你 30 分钟内在那个会话里打过字。
- 开着自动接力时，交接和没有提醒时一样。
- Codex 不支持：它没有办法让 sideby 叫醒等待中的会话。Grok、pi 和不经 sideby 启动的会话也不支持。
- 面板里：「设置 › 进度提醒」，开关下面选间隔（5、10、15、30 或 60 分钟，打开时是 30）。或者跟你的 AI 说：「后台任务跑着时，每 30 分钟告诉我会话在等什么。」

## Remote Control

Claude Code 的 Remote Control 把会话连到 claude.ai/code 和 Claude 手机 App，登录同一个 claude.ai 账号的设备都能看到并继续这些对话。在 `/config` 里打开「Enable Remote Control for all sessions」会在 `settings.json` 里存下 `remoteControlAtStartup: true`；账号一般都把这个文件链接到主账号，所以每个账号都会自动连接。

它开着时，面板顶部会出提示条和 **全部关闭** 按钮。点了先列出每个设置文件、改动（`remoteControlAtStartup true → false`）和用到它的账号，确认后才写入；之后的提示里有 **撤销**。**保持开启** 只在这个浏览器里不再提示。无论哪种，右上角 **设置** 里一直有一行 **Remote Control**，写着当前状态（开、默认、关）。点开是同样的列表和一个开关 **新会话自动打开：开 / 关**：切换后先列出每个文件的改动，点 **确认打开** 或 **确认关闭** 才写入（打开前会提醒：登录这个账号的设备都能看到新会话）；**撤销上次更改** 恢复 sideby 改掉的值。状态为开时，设置按钮带一个橙色圆点。命令行同样可以：

```sh
sideby remote-control            # 每个设置文件的状态：on、default（由 Claude Code 决定）、off
sideby remote-control off        # 只展示改动，退出码 10
sideby remote-control off --yes  # 写入
sideby remote-control on --yes   # 给所有账号重新打开
sideby remote-control undo --yes # 恢复原来的值
```

它只让会话不再自动连接：需要时仍可在会话里运行 `/remote-control` 手动打开。已经开着的会话要重开才断开。sideby 只写这一个键，文件里其他内容不变；链接的文件写到真实文件上；不会新建 `settings.json`（没有这个文件的账号先运行 `sideby doctor --fix` 共享主账号的）。API 账号不登录 claude.ai，提示条不算它们。

## 顾问模型（Advisor）

Claude Code 的 Advisor 让会话在关键时刻请教一个更强的模型（Fable、Opus 或 Sonnet）。模型存在 `settings.json` 的 `advisorModel` 里，会话里的 `/advisor` 可以改它。Anthropic 没给你开之前，Claude Code 会把整个功能藏起来，所以 `/advisor` 可能显示「Unknown command: /advisor」。

在面板里，**设置** → **所有设置…** → **账号** → **顾问模型（Advisor）** 写着当前模型（搜索里输入「顾问」或 advisor 也能找到）。选 Fable、Opus、Sonnet 或关：每个设置文件列出改动（`advisorModel 未设置 → "opus"`）和用到它的账号，点 **改用 Opus**（或 **确认关闭**）才写入；之后的提示里有 **撤销**，对话框里也一直有 **撤销上次更改**。选了模型还会打开 **在 sideby 启动的会话里解锁 /advisor**，这个开关也可以单独关。命令行同样可以：

```sh
sideby advisor                  # 每个设置文件的模型，以及 sideby 会不会解锁 /advisor
sideby advisor opus             # 只展示改动，退出码 10
sideby advisor opus --yes       # 写入，并打开解锁
sideby advisor off --yes        # 删掉这个键
sideby advisor undo --yes       # 恢复原来的值
sideby advisor unlock off --yes # 不再解锁，模型保留
```

解锁开着时，sideby 启动的每个 Claude 会话（`sideby run`、短命令、挑选命令、`sideby next`、自动接力、让 AI 帮你操作）环境里都有 `CLAUDE_CODE_ENABLE_EXPERIMENTAL_ADVISOR_TOOL=1`；为此不写任何文件。直接运行 `claude` 开的会话，要等 Anthropic 给你开了才有 Advisor。会话里显示「Advisor unavailable」说明 Anthropic 还没给这个账号开，sideby 改不了。Advisor 会多用额度；选的模型不要比会话本身用的弱。正在运行的会话要重开才生效。

如果 `/advisor` 显示「/advisor isn't available in this environment」，是有个设置关掉了 Claude Code 的实验功能，通常是 `settings.json` 里的 `"env": {"CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS": "1"}`。sideby 会指出来（面板上写 **被设置关掉了**），选模型时同一个预览里会列出 `env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS "1" -> removed`。删掉它也会重新打开 Claude Code 的其他实验功能；你确认之前什么都不写，**撤销** 能放回去。选关不会动它。如果还有 API 账号（比如 `claude:deepseek`）共用这个文件，它们的网关可能需要这个变量：它让 Claude Code 不发 `anthropic-beta` 请求头，有些网关不接受这种请求头。这时同一个预览还会列出 `sideby config: claude.apiBetasOff false -> true` 并点名这些账号：之后 sideby 每次启动 Claude API 账号都会带上 `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1`（它 `proxy.env` 里的值仍优先），变量从共用文件删掉也不影响它们。API 账号只能经 sideby 启动，所以不会漏。`sideby advisor` 会写明这一项开没开，**撤销** 会连同文件一起把它关回去；`sideby config set claude.apiBetasOff false` 可以单独关。如果这个变量设在你的 shell 里，sideby 不动它：请从 shell 配置文件里删掉，因为它让所有会话（包括 sideby 启动的）都没有 Advisor。

sideby 只写 `advisorModel`（选关时删掉它），选模型时再删掉上面那一项 `env`；文件里其他内容不变，`env` 的其他条目也不变；链接的文件写到真实文件上；不会新建 `settings.json`（先运行 `sideby doctor --fix`）。API 账号不算：Advisor 要用 Claude 登录。

## 文件夹信任

Claude 账号第一次打开某个文件夹时，Claude Code 会问「Is this a project you created or one you trust?」，答案只记在这个账号里。在同一个文件夹里启动另一个账号，它会再问一遍；在这里按回车选的是「No, exit」，会话就结束了，Auto Handoff 也会停在下一个账号的第一个画面。

打开「带过信任」后，sideby 会沿用你已经给过的回答：它启动交互式 Claude 会话前（`sideby run`、短命令、挑选命令、`sideby next`、Auto Handoff、让 AI 帮你做），这个账号还没信任这个文件夹、而你另一个 Claude 账号信任过时，sideby 把那一条信任标记复制进这个账号的 `.claude.json`，并打印一行：

```
sideby: claude:work now trusts ~/code/app, as claude:main does (claude.carryTrust; undo: sideby trust undo)
```

```sh
sideby trust                    # 开没开，以及 sideby 复制过什么
sideby trust on                 # 展示改动，退出码 10
sideby trust on --yes           # 打开
sideby trust --dir ~/code/app   # 开着时：每个 Claude 账号是否信任这个文件夹
sideby trust undo --yes         # 撤回 sideby 复制的信任
sideby trust off --yes          # 不再复制；已复制的保留
```

面板里在「设置」→「全部设置…」→「文件夹信任」：一个开关「沿用我其他 Claude 账号的信任」；sideby 复制过之后，「查看」逐条列出，可以「移除」。

它按 Claude Code 自己的规则，复制同一条，从不放宽：在 git 仓库里看仓库主检出的信任（关联 worktree 用它主检出的），其他地方看这个文件夹或上级文件夹的信任，从不算你的主目录或 `/`。上级文件夹的信任不覆盖它下面的 git 仓库。从文件看不出来时（子模块、单独的 git 文件夹）什么都不复制；它从不在这个文件夹里运行 `git`。你哪个账号都没信任过的文件夹，它从不信任。

sideby 只写 `projects["<文件夹>"].hasTrustDialogAccepted`（主账号写在 `~/.claude.json`），文件里其他内容不变；不经链接写，不新建文件；同一时刻 Claude Code 也改了这个文件时跳过，并说明原因，Claude Code 照常询问。`.claude.json` 里它只读这一个字段。`sideby trust undo` 只在这条仍是 sideby 写的内容时撤回，Claude Code 之后加的内容保留。无头运行（`-p`）、`sideby login` 和直接运行 `claude` 的会话都不复制。

## 共享记忆

Claude Code 会记住它在项目里学到的东西（自动记忆：一个 `MEMORY.md` 索引加几条笔记），但每个 Claude 账号各记一份。任务换到另一个账号，它在这个项目里就不知道前一个账号学到了什么。

打开共享记忆后，sideby 在其他账号里启动的每个 Claude 会话（`sideby run`、短命令、挑选命令、`sideby next`、Auto Handoff、让 AI 帮你做）都读写主账号对这个项目的记忆 `~/.claude/projects/<项目>/memory`。sideby 用它自己的 `--settings` 文件把这个文件夹告诉 Claude Code；不建链接，因为 Claude Code 拒绝经链接写记忆。

```sh
sideby memory                    # 开没开、这个文件夹的记忆放在哪、还有哪些等着移
sideby memory on                 # 显示改动，退出码 10
sideby memory on --yes           # 打开
sideby doctor claude --fix       # 把各账号已经写下的记忆移进主账号
sideby memory off --yes          # 不再共用；已经在主账号里的记忆保留
```

面板里在「设置」→「全部设置…」→「共享记忆」：一个开关「让我的 Claude 账号共用项目记忆」。账号页的「全部修复」会把各账号自己写下的记忆移过来。

项目和 Claude Code 用的一致：git 仓库的主检出（关联 worktree 和子文件夹都算它），不在 git 里就是文件夹本身；sideby 从不在文件夹里运行 `git`。拿不准时（子模块、单独的 git 文件夹），这个会话用账号自己的记忆，启动时会说明。主账号自己、headless 运行（`-p`）和你自己给了 `--settings` 的会话，也用自己的记忆。

直接运行 `claude` 或由应用自己选账号启动的会话，仍然写账号自己的记忆。体检会报出来，修复时把它移进主账号：主账号没有的项目整个搬过去；同名但内容不同的笔记另存为 `<名字>.<账号>.md`，放在主账号那份旁边；`MEMORY.md` 补上缺的行；移走的文件装进一个文件夹移到废纸篓。移动时被改过的文件留到下次修复。那个账号有会话正在这个项目里运行时，等它结束再移：体检会写明项目和占着它的会话，所有项目都在等时不提供修复。`MEMORY.md` 列了不存在的笔记、或漏列了已有的笔记（两个账号同时写可能互相覆盖），以及 Claude Code 给项目文件夹起名的方式看起来和 sideby 不一样时，体检也会提醒；后一种情况先关掉共享记忆，等更新 sideby。

## 账号撞上限额时

```sh
sideby next claude              # 选剩余额度最多的账号并启动
sideby next codex --dry-run     # 只看推荐
sideby next claude -- --model opus  # 宿主参数放在 -- 之后
sideby next claude --among work,lab  # 只在这几个账号里选
```

像第三行那样写明模型时，这个模型自己的每周额度已经用完的账号也会跳过（Claude 的 Fable 有单独的每周额度）。`cc` 这类短命令也一样：`cc --model fable`。没写明模型时，优先选每个模型都还有额度的账号，不用你记哪个用完了。

`next` 按每个账号离自己上限有多近排序，启动离上限最远的那个，并列出其余账号和没选它们的原因：

```
   ACCOUNT        STATE       NOTE
→  claude:work    ready       closest to its limit: 7d 87% of 95%
   claude:new     unknown     no quota data yet
   claude:key     api         left out; add --include-api to use it
   claude:lab     low         past its limit: 5h 91% of 85% (limits 85% for 5-hour, 95% for weekly windows) until 14:30
   claude:main    full        used up; back at 16:00
```

- 每种窗口有自己的上限，好让换过去的账号有余量干活。5 小时窗口用到 85% 以上、或每周（及更长）窗口用到 95% 以上的账号，排在所有余量更多的账号后面。两条线都跟着自动接力阈值走：5 小时窗口比阈值低 10，更长的窗口就等于阈值。一个用满的 5 小时窗口只占一周额度的五分之一左右，所以每周用了 87% 仍够好几个 5 小时窗口干活。
- 没过上限的账号里，按「每个会话分到的余量」选：余量除以这个登录上已在跑的会话数加一，大的先选。同时开很多任务时，它们会分摊到各个账号，不会都挤到最空的那个。sideby 刚启动的会话还没出现时，最多按 2 分钟算作一个在跑的会话。注释写出起决定作用的那个窗口和在跑的会话数：`7d 87% of 95%; 2 running`。已过重置时间的窗口重新按 0% 算。
- 每周额度在 24 小时内重置的账号先选，趁重置前把余量用掉；前提是每个窗口离上限都还有至少 10 个点，不然新会话很快又要交接：`Next: claude:006 (its weekly quota resets tomorrow 4:59 PM with 23% left, so it goes first)`。
- 所有账号都过了上限时，`next` 仍然启动剩得最多、没有窗口用完的那个，并说明：`Next: claude:lab (every claude account is past its limit (85% of a 5-hour window, 95% of a weekly one); this one has the most left, 5h 91% of 85%)`。它可能很快用完。自动接力不会这样接手。
- 还没有额度数据的账号排在有余量的账号后面。API 账号按次花钱，加 `--include-api` 才参与。
- 已登录的账号都有窗口用完时什么都不启动，并告诉你哪个账号最先恢复。所有账号都还没有额度数据时也不启动，因为那样的推荐只是猜测：`sideby quota claude` 会说明原因，或用 `sideby run` 自己选。
- 新账号会开一个新会话，因为每个账号各存各的会话。可以先让旧会话写一份简短的接力说明，再贴进新会话。
- 支持 Claude、Codex 和 Grok。pi 没有公开额度，`next pi` 会列出账号让你自己选。
- 登录同一个身份的两个目录共用一份额度（见[两个目录，同一个登录](#两个目录同一个登录)）；在 sideby 启动的会话里运行时，`next` 不会选另一个。

sideby 只推荐，账号由你启动；除非你打开下面的自动接力，它从不自己切换或轮换（见常见问题）。面板在每个家族里把同一个推荐账号标成「建议使用」，点它会说明为什么推荐，并给出可复制的命令。

## 自动接力（Auto Handoff）

默认关闭。最简单的开启方式是面板里的 **自动接力** 页面：点 **一键开启**，看清 sideby 要改的东西（它自己的设置、Claude 的额度显示、Grok 的钩子），确认一次即可。之后页面会显示每个账号的任务接下来交给谁、最近的接力记录，缺哪一步也能在页面里补全。**接力规则** 一栏用大白话列出每条规则，开着还是关着，每条后面是它的开关：同一工具的账号之间切换、换到其他 AI 工具以及先后顺序、让 API 账号接手。改动立刻保存，确认的提示里有 **撤销**。在终端里用 `sideby handoff enable`（先展示 config 改动，加 `--yes` 才写入）；`sideby handoff status` 按家族列出还缺什么，以及每一项要运行的命令。功能关闭时，如果某个账号的额度过了阈值，会话结束后 sideby 每天最多提示一次；面板也会显示一条带 **去设置** 的提示。

打开后，sideby 启动的会话（`sideby run`、短命令或 `sideby next`）在额度快用完时，会把任务交给下一个账号：旧会话写好接力说明（Brief），sideby 结束它，下一个账号在同一个终端里开一个新会话，从接力说明接着做。

Orca 里的 Claude Chat 也会接力，更新后由 sideby 新启动的 Chat 开始生效：下一个账号在同一个 Chat 里接着做，先撞上限额、或者过后重新打开 Chat 也一样。sideby 会在 Chat 里加一条消息，说明任务从哪个账号接来。Orca 里其他 AI 的 Chat 暂不支持；Chat 只在 Claude 账号之间换。停住的 Chat 会列在面板的 **自动接力** 页和 `sideby handoff status` 里：要么在等能接手的账号，等到了会自动继续；要么需要你在里面发一条消息。

Orca 自己也有一个开关「自动切换账户」（**Switch accounts automatically**，默认关闭），会在 Orca 里保存的账号之间换号。如果 Orca 里存了 Claude 账号，Claude 只用其中一种就好：关掉 Orca 的开关；想留给其他 AI 用，就在 Orca 里只暂停 Claude 账号。符合这种情况时，**自动接力** 页和 `sideby handoff status` 会提醒你。

```sh
sideby handoff status
sideby handoff rules                        # 用大白话列出每条规则，以及现在每个账号会交给谁
sideby handoff enable --order claude=codex001,cc002 --yes
sideby handoff enable --same-family --yes   # 也允许 cc001 → cc002；先读下面的风险
sideby handoff enable --other-ai --ai-order claude,codex --yes   # Claude 用满后换 Codex
sideby handoff enable --api --yes           # API 账号最后接手；按次计费
sideby handoff disable --yes
```

这些设置都存在 config 文件的 `handoff` 下（见[配置](configuration.zh-CN.md)的 schema）。

- **什么时候。** 最满的窗口到 80%（`prepareAt`）时，会话被要求开始写接力说明并随时更新；某个窗口快用完时，它做完当前一步、更新接力说明、结束这一轮。「快用完」按窗口分别判断（`adaptive`，默认开）：会话跑完一轮后，某个窗口剩下的额度不够最近单轮最大用量的 1.5 倍时就接力，范围在 `prepareAt` 到 99% 之间。5 小时窗口里轻活能用到 97–99% 左右，重活会早一些接力；每周窗口一般在 98–99%。还没跑完一轮时，以及 `adaptive: false` 时，每个窗口都在 95%（`threshold`）接力。提示和终端会写明是哪个窗口，例如「weekly (7d) quota is at 98%, back at Sun 20:00」，不会把每周额度误当成 5 小时额度。接力说明最后一行写 `<!-- handoff brief complete -->` 才算写完；否则会再要求一次，还没写完时 sideby 保留已写的部分，再补上从会话记录里找到的内容。满了的窗口 30 分钟内就重置时（`waitIfResetWithinMinutes`），sideby 选择等待，不接力：会话保留完整上下文，额度恢复后 Claude Code 自己接着做。额度到 95% 时会话里会显示一行说明，真撞到上限时再发一个桌面通知（支持 OSC 9 或 777 的终端，如 iTerm2、WezTerm、Ghostty）。想立刻换号，就在会话里输入 `! sideby handoff ready`：`!` 让命令不经过模型直接运行，额度用完时模型没法回话。只有会话能自己续上时 sideby 才等：Claude Code 要开着「Continue automatically at usage limit」（账号 `settings.json` 里的 `autoContinueAtUsageLimit`，默认开）；写在托管设置或项目设置里的这个开关 sideby 看不到。Codex 和 Grok 从不等。
- **交给谁。** `policy: "order"` 按你写的列表（账号或短命令，可以跨家族）；不写时选本家族每个会话分到余量最多的账号（同 `next`）；开了 `otherFamilies` 再按 `familyOrder` 换其他工具（每个工具里余量多的在前）；开了 `api` 最后才是 API 账号。一条链里每个账号只用一次，除非它当初交出去时那个额度窗口已经重置（这时它重新成为候选，规则照旧）；你手动交出去的账号，等它自己的额度显示有余量（每个窗口都在上限以下，见[账号撞上限额时](#账号撞上限额时)）才会回来，额度未知时不回；跳过已满和未登录的账号（5 小时窗口到 `threshold` 减 10、或每周窗口到 `threshold` 的也跳过，默认 95% 时分别是 85% 和 95%），也跳过不同组织的账号（先比 organization，没有就比 email 域名），除非它写在 `crossOrganization` 里。和旧账号是同一登录的账号一律跳过，`order` 里写了也跳过：它们是同一份额度。
- **谁可以接手。** 只开 `auto` 时，只交给你写进 `order` 的其他工具的账号。同一家厂商的两个账号之间接力（cc001 → cc002）还要写 `"sameFamily": true`。厂商可能认为这是在绕过用量限制并处理账号，风险由你承担。`"otherFamilies": true` 让本工具没有能接手的账号时，按 `familyOrder` 换其他 AI 工具。`"api": true` 让 API 账号最后接手；它们按次计费，sideby 不限制花费，请在服务商后台设上限。0.22 之前不用这个设置 API 账号也会接手；如果你开着自动接力又有 API 账号，面板和 `sideby handoff status` 会问你一次：不让它们接手，还是让它们接手。没有账号能接手时，sideby 会说开哪个设置就能有。
- **额度窗口。** 工具给出的每个窗口都算（5 小时、每周、计费周期）：会话最满的那个窗口到阈值就接力，每个窗口用同一个阈值；没有日额度。谁来接手则按窗口分别判断，每周窗口的线更高（见[账号撞上限额时](#账号撞上限额时)）。
- **接力之前。** 有 10 秒倒计时（`countdownSeconds`）；按回车留下，sideby 会在原账号里续接刚才的会话。
- **手动接力。** 在这类会话里运行 `sideby handoff ready`（或让 agent 运行），可以加 `--brief <file>` 用你自己的接力工具写的说明；这一轮结束后下一个账号启动。会话停在额度上限时（在等重置，或撞墙时没有账号能接），不会再有一轮结束，这时在会话里输入 `! sideby handoff ready` 会立刻交接。自动接力只在这条链用过的账号当初交出去时那个额度窗口重置之后，才会回到它（手动交出去的账号：等它自己的额度显示有余量）；想早点交回去，运行 `sideby handoff ready --to <account>`。
- **接力说明。** 放在 `~/.local/state/sideby/handoffs/<chain>/`，权限 600，不写进你的仓库；sideby 补上分支、未提交的文件和 diff 统计，从不 commit 或 stash。你给过的常设授权和限制照原样抄进说明并注明出处，不另加限制。说明用英文写，标题和你的原话除外，并写明你用什么语言，新会话就用它回答你。新会话拿到的是文件路径，不是正文。旧会话没来得及写时，sideby 从会话记录里拼一份，并注明可能不完整：你的第一个要求、最新一轮对话、你做过的决定和对应的提问、最后几次工具调用、改过的文件。像密钥的内容会先去掉。

| 宿主 | 何时发起接力 | 需要 |
|---|---|---|
| Claude Code | 80% / 95%，或某一轮撞上限额失败时 | `sideby quota setup claude`（额度 tap）；hook 由 sideby 用 `--settings` 加上 |
| Codex | 80% / 95% | 每个账号信任一次 sideby 的 hook：在 Codex 里输入 `/hooks`；第一次时 sideby 会提示 |
| Grok Build | 按它命令行查到的额度到达阈值时（见 [Grok 额度](#grok-额度)），以及某一轮撞上用量上限失败时 | `sideby handoff setup grok --yes`，再 `sideby doctor grok --fix`；默认 sandbox（`off` 或 `devbox`）；`workspace`、`read-only` 只能接手；`strict` 和自定义 profile 不参与。macOS 设备管理下发的 sandbox，sideby 看不到 |
| pi | 不发起，可以接手 | — |

Claude Code 会话结束这一轮、停下来等后台子代理时也会接力：某个窗口到了交接档，sideby 叫醒它，让它写好接力说明（写明还在跑的后台任务，它们会随会话一起停掉）再结束这一轮。这些消息只发给主会话，不发给子代理。headless 运行（`claude -p`、`codex exec`、`grok -p`；Orca 的 Claude Chat 不算）、带 `--remote` 的 Codex、不是 sideby 启动的会话，都不会接力。自动接力打开但缺 Claude 额度 tap 或 Grok hook 文件，或 `order` 为空、里面有找不到的账号时，`sideby doctor` 会提醒。`PATH` 上的 `sideby` 不存在、来自 npx 缓存，或版本太旧没有 hook 入口时，这次运行不启用自动接力，并在终端说明。

### 把运行中的会话交给另一个账号

不用等额度用完，你可以自己给一个会话指定账号：

- **在 Orca 侧栏**，或面板的 **会话** 页：打开会话那一行的 **⋯** 菜单，选 **交给另一个 AI…**。Claude 和 Antigravity 聊天里，这一项叫 **换个账号继续…**。
- **在 Claude Code 里**：输入 `/handover`。同一家 AI 的其他账号、另一个组织的账号，在那里也是点一下就交接；这时倒计时至少 5 秒，你还可以按回车留下。规则不允许的付费账号和别家 AI，它会给你一行命令自己运行，因为 sideby 在那里分不清是你点的还是 AI 点的。在 Orca 聊天里，`/handover` 只告诉你在侧栏哪里点。
- **在任何终端里**：运行 `sideby sessions handoff`，用方向键选；也可以直接写全：`sideby sessions handoff cc002 --to codex001`。

列表会写每个账号还剩多少额度，不能接手的写明原因。**自动选** 按你的接力规则来。亲手选时，同一家 AI 或另一个组织的账号也可以选，列表会写明风险。

- 正在工作的会话先做完这一轮。空闲的会话先写接力说明，然后下一个账号在同一个终端里接着做。写的时候可以取消，也可以不等，改用 sideby 拼的简短说明。
- Orca 之外的 Codex、Grok 会话，sideby 看不出它是否在工作，所以会等它下一轮结束再交。它停着的话，随便发一句就行。
- 在等你回答的会话，要先回答。
- 会话要由 sideby 启动，并且当时开着自动接力。旧版 sideby 启动的会话，重启一次就行。
- 终端里打了字但没发出去的内容，会话结束时会丢。

**Orca 里的聊天** 还是原来那个聊天。Claude 聊天可以换到另一个 Claude 账号。Antigravity 聊天可以换到另一个 `agy` 账号，不开自动接力也行：聊天之前的内容会一起带给新账号。聊天的上一轮因为额度用完而失败时，换好后会自己接着做；否则由新账号回答你的下一条消息。这需要先运行 `sideby orca setup`，而且聊天当时不在工作。Codex 和 Grok 的聊天请用 Orca 自己的 **Hand off to agent**。

下一个账号没能启动，或一启动就退出时，列表会说明，并给出回到原会话的命令。

## 开机启动

`sideby autostart on` 让面板在你登录后自动在后台启动，打开时就是最新额度。它不打开窗口，也不启动任何宿主。它先显示要写的文件（`~/Library/LaunchAgents/dev.sideby.panel.plist`）和 `launchctl` 命令；加 `--yes` 再跑一次就开启，`sideby autostart off --yes` 撤销。`sideby autostart` 告诉你是否开着、是否还指向你正在用的 sideby；`sideby update` 会让它跟着指向新版本。Linux 上写 `~/.config/autostart/dev.sideby.panel.desktop`，桌面会话登录时会运行它。WSL 里写 Windows 启动文件夹里的 `sideby-panel.vbs`，登录 Windows 时启动面板；脚本在面板运行期间挂着一个隐藏的 `wsl.exe`，防止 WSL 空闲时关掉。Windows 原生暂不支持。面板设置里有同一个开关，也可以让你的 AI 帮你开。

## 状态栏额度

在 macOS 上运行 `sideby menubar on`（或在面板「设置」里打开**在状态栏显示额度**），状态栏就会多一个 sideby 小人。各工具额度都充足时只显示小人；某个工具连最合适的账号都到了提醒级别时，旁边出现工具名和百分比，不用打开面板也能一眼看出还能不能继续干活。5 小时窗口 60% 起变橙、85% 起变红；每周窗口时间长得多，85% 起变橙、95% 起变红。面板和 `sideby quota` 用同样的颜色。点开它，第一行写着用得最多的是哪个账号，下面是每个账号的额度条，最后一列写最先用完的窗口和它的重置时间（`7d  4小时20分后`、`7d  明天 16:59`、`7d  周三 16:59`；已过重置时间的窗口变灰并写 `–`，等下次检查更新；点**刷新**后各账号的结果到一个显示一个），点任一账号直接在终端启动，或打开面板；菜单里的**从状态栏隐藏…**（或 `sideby menubar off`）会先确认再隐藏；想找回时，在面板里把开关打开，或运行 `sideby menubar on --yes`。在任何地方按 ⌥X 打开菜单，再按一次关上。想换快捷键，在面板「设置」里打开**状态栏图标 ›**，从下拉里选一个（选「自定义…」可以自己按；不知道选哪个，点下面的「让 AI 帮我挑」，AI 会查哪些组合已被占用，推荐几个单手顺手的再替你设好）；或运行 `sideby menubar hotkey ctrl+opt+s`，`off` 关闭，`default` 用回 ⌥X。每个工具的账号默认置顶的在最前，接着是首选，其余按你排的顺序；想让额度最充裕的排前面，在同一个对话框里把**状态栏账号顺序**选成**按可用额度**，或运行 `sideby menubar sort room`（`order` 改回默认）。这时用完的账号排在后面，照样显示什么时候恢复。菜单开着时行不会挪动：新数字原位更新，新顺序下次打开才换上。快捷键要带 ⌥、⌘ 或 ⌃，sideby 会拒绝 macOS 自己在用的组合，比如 ⌘Q、⌥⌘D。macOS 没有接受你的组合时，菜单和面板会提示，比如别的 App 独占了它；之后 sideby 会自动重试。sideby 只在设置快捷键和每次关上菜单时检查，不是一直查，也看不到不独占的 App；按了没反应就换一个。开关是开的却看不到图标：状态栏放不下时，macOS 会把图标收进顶栏的 «（点它就能看到），sideby 的图标被收进去时面板会直接提示；面板说没在运行时，点**重新启动**；其他情况看「系统设置 › 菜单栏」和 Ice、Bartender 这类整理工具。拿不准是哪种，就打开「状态栏图标 ›」点「让 AI 帮我排查」，或运行 `sideby ask --task menubar`。开启前先显示要写的文件（`~/Library/LaunchAgents/dev.sideby.menubar.plist`），加 `--yes` 才生效。

<img alt="sideby 状态栏下拉菜单：各工具、各账号的额度条" src="../assets/menubar.zh-CN.png" width="468">

其他设置也都有命令：`sideby config get` 列出全部设置和当前值，`sideby config set panel.theme dark` 改一项（先显示改动）。

菜单底部写着最近「检查」时间，还会显示无人值守的当前生效状态、一键切换入口和未处理的待你决定数量（点击直达面板的「无人值守」页）。每个账号的悬停说明保留额度记录时间。记录超过一小时或查询失败，额度条变灰并标为「旧数据」；但如果记录之后这台电脑没再用过这个登录，数字照常显示，悬停说明网页或其他电脑上的用量不在内。反复检查不会使旧数据变新。sideby 问不到额度的工具（一些插件工具）只在这个账号跑会话时更新，所以它们的旧数据提示写的是开一次会话，而不是点刷新。

## 宿主说明

以下版本于 2026-10-05 测试通过。sideby 启动的是 `PATH` 上的官方可执行文件，不修改也不包装它。

| 宿主 | 家族 | 测试版本 | 登录 | 额度 | 用量（近 7 天） |
|---|---|---|---|---|---|
| Claude Code | `claude` | 2.1.289 | `claude auth login` | 问 `claude` CLI（2.1.314，2026-10-30）；跑过 `quota setup claude` 后再加 status line 缓存 | 本地会话记录 |
| Codex CLI | `codex` | 0.163.0 | `codex login` | 官方 CLI；本地记录备用 | 本地会话文件 |
| Grok Build | `grok` | 1.0.60 | `grok login` | 由 `grok` 命令行查询 | 没有公开来源 |
| pi | `pi` | 1.0.2 | 进入 pi 后执行 `/login` | 没有公开来源 | 没有公开来源 |
| Antigravity CLI | `agy` | 1.5.19（2026-11-28） | 在 `agy` 里用 Google 登录 | 由 `agy` 命令行查询 | 本地对话数据库 |

用量由 sideby 自己从 Claude Code 的 `projects/**/*.jsonl`、Codex 的 `sessions/**/rollout-*.jsonl` 和 Antigravity CLI 的 `conversations/*.db` 统计，不需要 ccusage。Grok Build 的额度来自它的命令行，没有用量来源；pi 两者都没有。API 账号只显示用量，不显示额度。宿主没装时，`list` 照常列出它的账号并标注「宿主未安装」，`run` 会告诉你去哪里安装。

各宿主的差异：

- **codex**：非 main 账号默认加 `-c cli_auth_credentials_store="file"`，让每个账号的登录存在自己的 `auth.json` 里；你的参数里已经有这个键时不加。
- **grok**：Grok 的沙箱不允许某些路径是 symlink，所以 `hooks`、`hooks-paths` 用复制而不是链接，`trusted_folders.toml` 和 `config.toml` 是账号自己的文件。doctor 发现问题时会引用宿主的原话。
- **pi**：账号目录多一层（`~/.pi-<name>/agent`）。`proxy.env` 只用来加载 provider key，不会让 pi 账号变成 API 账号。
- **agy**（Antigravity CLI）：主账号留在 `~/.gemini/antigravity-cli`，沿用与桌面端共享的系统钥匙串登录（`sideby list` 里显示为未知）。副账号（`~/.gemini/antigravity-cli-<name>`，如 `sideby new agy 002 --alias agy002`）在保持真实 `HOME` 不变的前提下，通过 `--app_data_dir=antigravity-cli-<name>` 与 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` 把登录凭据独立存进本目录权限为 600 的 `antigravity-oauth-token`，同时原生共用 `~/.gemini/config/`（MCP、插件、规则和 hooks）。暂不支持 `--api` 账号和会话中途自动接力（Auto Handoff），但支持 `sideby next agy`、自动选号命令（默认建议 `ag`）和面板推荐，按主模型组排序（配置 `agy.pickGroup`，默认 `Gemini Models`）。终端按 ID 恢复（`--resume` / `--conversation` / `-r`）会自动回到存有 `conversations/<id>.db` 的账号。启用 `sideby orca setup --yes` 后，通过 Orca 新建的 Antigravity Chat（带 `ORCA_STRUCTURED_SESSION=1` 和 `ORCA_AGENT_SESSION_ID` 的 `agy acp`）会按你选的 `orca.target`（`auto` 或指定 `agy:<name>`，可在 Orca 的 **sideby Sessions** 侧栏、网页端「会话」页或 `sideby orca target` 中切换）启动，经由 `<state>/orca-chat/accounts-v2/` 在休眠唤醒后仍回到原账号，并在 Orca 列表里展示明显的 `[agy00x]` 账号标识；已有自定义标题的对话还可以一键加上 `[agy00x]` 前缀（`sideby orca tag`）。sideby 用 `agy [selectArgs] -p /usage --output-format json` 分别查各账号额度，不会开启模型对话。自动查询只在检测到该账号本地有对话活动后触发，账号在用时每 5 分钟一次（其余时候 15–20 分钟），多账号串行查询并间隔 3–5 秒；空闲账号保留上次读数，直到再次使用或手动刷新（`sideby quota agy --refresh`，或在面板账号 `…` 菜单点**刷新额度**）。额度查询发现没登录时，会提示运行 `sideby login agy:<name>`，而且从不打开浏览器：agy 想打开登录页时，sideby 会停掉它，并把登录标成已过期。agy 的会话历史按账号隔离，会出现在会话历史里按标题和项目找（搜不到对话内容）；`sideby history show <id>` 给出继续它的命令。Chat 的账号已停用、已删除或未登录时，在 Orca 侧栏该行点「换个账号打开」，或运行 `sideby orca rebind <chat-id> auto --yes`。
