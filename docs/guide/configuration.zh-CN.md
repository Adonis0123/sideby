# 配置

[English](configuration.md) | 中文

← [README](../../README.zh-CN.md)

配置文件可以不存在，位置是 `${XDG_CONFIG_HOME:-~/.config}/sideby/config.json`，schema 见 [`schemas/config.json`](../../schemas/config.json)：

```json
{
  "accounts": {
    "claude:work": { "args": ["--model", "opus"] }
  },
  "aliases": {
    "cc": "claude:main",
    "ccw": "claude:work",
    "cx": "codex:main",
    "pi-kimi": { "account": "pi:main", "args": ["--model", "kimi-coding/k3"] }
  },
  "ignore": ["claude:backup"],
  "pluginDirs": ["~/code/sideby-plugins/litellm-gateway"],
  "plugins": {
    "account-script": { "enabled": true },
    "litellm-gateway": { "port": 4000 }
  },
  "extraSharedItems": {
    "claude": [
      { "path": "statusline-command.sh", "mode": "link" },
      { "path": "scripts", "mode": "link" }
    ]
  },
  "shellInitFile": { "zsh": "~/.config/sideby/shell-init.zsh" },
  "resumeRouting": true
}
```

| 字段 | 含义 |
|---|---|
| `accounts.<ref>.args` | 给单个账号加的参数。顺序是：家族默认参数，然后这里的参数，再是短命令的 `args`，最后是 `--` 之后的参数。sideby 默认不带任何危险参数，需要的话在这里按账号配置。 |
| `aliases` | 短名到账号引用的映射；也可以写成 `{ "account": "<ref>", "args": [...] }`，用固定的宿主参数（比如换个模型）启动同一个账号。`shell-init` 为每个短名生成一个 shell 函数，`sideby run`、`sideby doctor` 等命令也认这些短名；只有 `sideby run` 会加上 `args`。同一账号的几个短名共用它的登录态和会话。短名不能设置环境变量。 |
| `ignore` | 看起来像账号、其实不是的账号引用（`<family>:<name>`）。名字里有 `bak`、`backup`、`old`、`tmp` 时，doctor 会给一条 warn，建议加到这里。 |
| `pluginDirs` | 额外的插件目录，只接受绝对路径或以 `~/` 开头的路径。 |
| `plugins.<name>` | 单个插件的设置；`enabled` 控制开关，内置家族也适用。 |
| `pickCommands` | 自动选号命令：短名到家族的映射（`{ "cc": "claude", "ag": "agy" }`）。每次运行启动这个家族额度最多的账号，都没有额度数据时启动主账号。与 `aliases` 共用一套名字；用 `sideby alias add <短名> --pick <family>` 添加。 |
| `agy.pickGroup` | Antigravity CLI 自动选号时参考的模型组（`sideby next agy`、自动选号命令和面板推荐）。默认 `"Gemini Models"`。 |
| `orca.target` | 开启 `sideby orca setup` 后，Orca 新建 Antigravity Chat 默认使用的 `agy` 账号：`"auto"`（默认，优先选本地 Gemini 缓存余量最多的已登录启用账号）或 `"agy:<name>"`。 |
| `shellInitFile` | 可选，`{ "zsh": …, "bash": … }`，绝对路径或以 `~/` 开头。sideby 每次新增账号、新增或删除别名（`sideby new`、`sideby alias`、面板）后，都用 `sideby shell-init <shell>` 的输出重写这些文件，source 它的 shell 就能用上新命令。不是 `shell-init` 写的文件，它不会覆盖。 |
| `accountTitle` | 可选，默认关。设为 `true` 时，启动账号会把终端标签页标题设成 `[<短命令或 ref>]`，并用 `-c tui.terminal_title=[]` 启动 Codex，让它保留这个标题（你的参数里自己设了 `tui.terminal_title` 时不加）。其他宿主可能换成自己的标题；见[在会话里显示是哪个账号](usage.zh-CN.md#在会话里显示是哪个账号)。在编排器用 Orca CLI 建的 worktree 里，标签页标题用 worktree 的名字代替宿主自己的标题，除非你自己给会话改过名。 |
| `ask.permissions` | 可选，默认 `"checked"`。AI Task（面板的「让 AI 帮我」、`sideby ask`）怎样启动账号：`"checked"` 去掉跳过宿主权限检查的参数，Claude Code 用 auto 模式启动；`"account"` 像 `sideby run` 一样用账号自己的参数，包括你放进去的跳过权限检查的参数。用 `sideby ask --permissions account` 改（先显示改动，加 `--yes` 才保存）。见[让 AI 帮我](panel.zh-CN.md#让-ai-帮我)。 |
| `claudeMod` | 可选，默认开。sideby 启动 Claude Code 账号（2.1.287 及以上，不是 `-p`）时加 `--plugin-dir`，带上 sideby 的 mod：[Chat 消息里写在任意位置的 skill 都能运行](skills.zh-CN.md#在-chat-里用-skill)，提示框上方显示 Session Label 和本轮输出速度，收到消息时弹提示，多一个 `/sessions` 面板。设为 `false` 时不带。sideby 对每个装好的 claude 只问一次 `claude --version`，答案存在它的状态目录里。 |
| `piMod` | 可选，默认开。sideby 在终端里启动 pi 给你用时（输出没有重定向，参数里任何位置都没有 `-p`、`--mode json\|rpc`、`--export`、`--list-models`、`-ne`，也不是 `pi list` 这类子命令），加 `-e` 带上 sideby 的 extension：pi 底部状态区显示本次提问的回复输出速度（`62 token/秒`）。不往账号里写东西。终端重启后能恢复程序的终端（会设 `OSC7577_TOKEN`）里不加 `-e`，pi 的恢复命令照常可用。设为 `false` 时不带。 |
| `editor` | 可选，默认 `system`。`sideby edit` 和面板的「打开 settings.json」用什么打开账号的设置文件：`system` 用系统默认程序；`cursor`、`vscode`、`windsurf`、`zed` 通过编辑器自己的命令行启动它（macOS 先用应用里自带的那个，再用 PATH 上的命令，最后 `open -a`）。默认程序只弹出窗口、没打开文件时（当前版本的 Cursor 作为默认文本编辑器时只显示它的 Agents 窗口），选你的编辑器。面板里在「设置 › 设置文件用什么打开」改；`sideby edit --with <编辑器>` 只这一次用某个编辑器。 |
| `resumeRouting` | 可选，默认关。设为 `true` 时，`shell-init` 还会生成与宿主同名的函数（`claude`、`codex`、`grok`、`agy`），按 id 恢复会话时转到存有该会话的账号；见[从其他工具恢复会话](#从其他工具恢复会话)。 |
| `display` | 你在面板里排的工具和账号顺序，以及置顶的账号：`{ "families": ["codex", "claude"], "accounts": { "claude": ["003", "main"] }, "pinned": { "claude": ["work"] } }`，写账号名，不是 ref。没写进去的按原来的顺序排在后面。由面板写入，**恢复默认顺序** 删掉顺序、保留 `pinned`。只影响显示，见 [自己排顺序](usage.zh-CN.md#自己排顺序)。 |
| `quota.check.<family>` | 设为 `false` 就不再为这个工具做需要联网的额度查询。目前只有 Grok：每个账号最多每 15 分钟问一次它的命令行，见 [Grok 额度](usage.zh-CN.md#grok-额度)。默认开启，CI 里关闭。 |
| `unattended.schedule` | [无人值守](usage.zh-CN.md#无人值守unattended-mode)的时间表：每个时段是 `{ "name": "Weeknights", "days": ["mon", "tue", "wed", "thu", "fri"], "start": "23:00", "end": "08:00" }`，24 小时制本机时间；`end` 早于 `start` 就是到第二天早上，相等是全天。用 `sideby unattended schedule` 修改。只要有 `unattended` 这一节，sideby 启动的 Claude、Codex 会话都会加上它的 hook；`sideby config unset unattended` 就不再加。 |
| `unattended.askWhileHere` | 可选布尔值（`ADR-0094`）。设为 `true` 时，时间表时段内只要本机 macOS 屏幕未锁且 10 分钟内有操作，就照常提问；锁屏、闲置或 SSH/非本机环境时才进入无人值守。macOS 上初次添加唯一时段且未显式设置过时会自动设为 `true`。用 `sideby unattended ask-while-here on\|off` 修改。 |
| `unattended.whenAway` | 可选布尔值（默认 `false`，`ADR-0094`）。不在时间表时段内时，检测到本机 macOS 屏幕锁定满 5 分钟或键鼠闲置满 10 分钟自动进入无人值守；这时 Claude 主会话的问题仍先显示出来，按 `answerWait` 等你（`ADR-0100`）。用 `sideby unattended when-away on\|off` 修改。 |
| `unattended.answerWait` | Claude 会话给你看的提问或确认框等你多少分钟（1 到 120），之后无人值守政策生效时会话不再等（锁屏已满 5 分钟后再连续锁屏 60 秒也会提前放行，除非设成 `false`）；`false` 是一直等。没设时 10。用 `sideby unattended wait <分钟>\|off` 设置。 |
| `skillWorkflow` | 可选。Skills 清单显示的[流程](skills.zh-CN.md#切换流程)的 id。用 `sideby skills workflow <id> --yes` 修改，也可以在 Orca 或面板里切换。不设时由 sideby 选。 |
| `manualSkills` | 可选。[只由你来叫](skills.zh-CN.md#只在你点的时候用)的 skill 名字，比如 `["release-notes"]`，在所有文件夹都生效。sideby 启动的 Claude Code 会话不让 AI 看到它们，其他 AI 仍会看到。用 `sideby skills manual <名字> --yes` 修改，也可以在 Orca 或面板里改。列表空了，sideby 会删掉这个键。 |
| `extraSharedItems.<family>` | 在内置清单之外加你自己的共享项，每项要写 Share Mode（`link`、`copy`、`link-or-copy`、`link-or-local`、`local`、`local-if-api`、`info`、`json-key`）。`path` 相对于账号目录，绝对路径和 `..` 会被拒绝。 |

当前 sideby 不认识的键（较新的 sideby 写的，或者拼错了）会被忽略：命令照常运行，`sideby list` 和 `sideby doctor` 会写出这个键和怎么处理（`sideby update`，或 `sideby config unset <key> --yes`）。sideby 改配置时，这些键原样留在原位。认识的键填错了值，sideby 仍会停下，写明哪个键、怎么改。sideby 0.41.2 及更早版本遇到不认识的键也会停下，所以把配置拷到旧版本之前先升级。

## Shell 函数

```sh
# ~/.zshrc（bash 用户写进 ~/.bashrc，参数换成 bash）
eval "$(sideby shell-init zsh)"
```

它会为每个账号定义一个函数，例如 `sideby-claude-work`，再为每个别名各定义一个。按上面的配置，`ccw --resume` 等同于 `sideby run claude:work -- --resume`。之后新建的账号，要开新 shell（或再执行一次 `eval`）才有对应的函数。

新建账号时想顺手加短命令，就传 `--alias`（`sideby new claude 008 --alias cc008`），或在面板「新建账号」里填「短命令」。面板会按同一家族已有的别名推断：`cc001` … `cc007` 对应 `claude:001` … `claude:007`，就建议 `cc008`；结尾不是账号名的别名（例如指向 `codex:main` 的 `codex001`）不参与推断。短命令写进 config 文件的 `aliases`，其他键和顺序保持不变；config 不是合法 JSON 时，sideby 拒绝写入，原文件不动。账号建好了但短命令没写进去时，会明确告诉你。

给已有账号加短命令，或想用别的宿主参数启动同一个账号，用 `sideby alias add`：

```sh
sideby alias add pi-kimi pi:main -- --model kimi-coding/k3   # pi-kimi = 换了模型的 pi001
sideby alias rm pi-kimi
```

面板在账号旁边列出它的每个短命令（悬停能看到参数），搜索也能按参数找到账号。还要改环境变量的入口不算短命令，继续写在你的 shell rc 里。

### 自动启动最空的账号

自动选号命令（pick command）绑定一个工具，不绑定某个账号。每次输入它，都会启动这个工具里额度剩得最多的账号，也就是 `sideby next` 会选的那个，并打印选了谁：

```sh
sideby alias add cc --pick claude --yes    # 不加 --yes 只显示会加什么
sideby shell-init setup --yes              # 只需一次：让新终端能用短命令
# 然后在新终端里：
cc                                   # sideby: cc → claude:work (5h 12% used, the most room)
```

这个工具的账号都还没有额度数据时，启动主账号，并说明原因。它选上限之下余量最多的账号，余量按已在它上面跑的会话分摊：上限是 5 小时窗口 85%，每周窗口 95%（分别是自动接力阈值减 10 和阈值本身）；每周额度在 24 小时内重置的账号先选。所有账号都过了上限时，仍然启动剩得最多的那个，并说明（`cc → claude:lab (every claude account is past its limit, 85% of a 5-hour window or 95% of a weekly one; this one has the most left, 5h 91% used)`）。所有账号都有窗口用完或没登录时，不启动，并告诉你哪个账号最早恢复。API 账号不参与挑选。名字和电脑上已有的命令重名时（macOS 的 `cc` 是 C 编译器），sideby 会说明会遮住哪个命令。你的 shell rc 里如果有同名 alias（`alias cc=…`），alias 仍然优先；要用自动选号命令，先删掉那个 alias。`sideby alias list` 同时列出自动选号命令和短命令，`sideby alias rm cc` 删除。面板里，工具标题行在有了它之后显示「启动最空的账号」按钮；工具有两个账号时提议添加；设置里也有同一份列表。配置里它们在 `pickCommands` 下。

短命令要你的 shell 配置文件加载了才存在。`sideby shell-init setup` 先显示要加到 `~/.zshrc`（或 `~/.bashrc`）的那一行，`--yes` 才加上，`--undo` 只删掉这一行；文件里已经加载了 sideby 时什么也不做。面板在你添加短命令的地方也会提供同样的操作。

如果你想 source 一个文件、不用 `eval`（这样开新 shell 时不用启动 Node），设置 `shellInitFile` 后 source 它：

```sh
sideby shell-init zsh --write                            # 先生成一次 ~/.config/sideby/shell-init.zsh
echo 'source ~/.config/sideby/shell-init.zsh' >> ~/.zshrc
```

之后 sideby 会自动保持这个文件最新。用 `eval "$(sideby shell-init zsh)"` 的话什么都不用设置。

## 从其他工具恢复会话

Orca 这类终端管理器重开窗格时，会在 shell 里敲裸的宿主命令，比如 `claude --resume <id>`。这条命令没说会话属于哪个账号，宿主只在主账号里找，于是报 `No conversation found`。把 `"resumeRouting": true` 写进 config，再重新生成函数（`sideby shell-init --write`，用 `eval` 的话开个新 shell）。之后，对每个除主账号外还有别的账号的家族，`shell-init` 会多生成一个与宿主同名的函数：

```sh
function claude { local a; if [ -z "${CLAUDE_CONFIG_DIR-}" ]; then for a in "$@"; do case $a in ????????-????-????-????-????????????|--resume=????????-????-????-????-????????????) command sideby resume 'claude' -- "$@"; return;; esac; done; fi; command claude "$@"; }
```

`sideby resume` 找出账号目录里存有这个会话 id 的账号（Claude 是 `projects/*/<id>.jsonl`，Codex 是 `sessions/**/rollout-*-<id>.jsonl`，Grok 是 `sessions/*/<id>/`），像 `sideby run` 一样启动它。Claude 会话打开后没发过消息时没有这个文件：哪个账号都没有它时，`sideby resume` 再找起过它的账号（`session-env/<id>/`），去掉 `--resume <id>`，在那个账号开一个新会话，并在 stderr 说明。其他情况原样运行宿主，包括 `--continue`、按标题恢复、会话在主账号里。例外：开了 `handoff.auto` 时，主账号里的会话按 `sideby run` 启动，终端管理器重开标签页后 Auto Handoff 照样生效。sideby 启动的宿主已经设了选择变量，不会被二次路由。`alias claude='claude --dangerously-skip-permissions'` 这样的 alias 照常生效。只有参数里有会话 id 形状的命令才经过 sideby（多约 140 ms），其他宿主命令直接运行。sideby 不复制、不移动会话。

这个函数只管在 shell 里敲的、带会话 id 的命令，所以终端管理器新开的窗格仍然不经 sideby 启动宿主，无人值守和 Network Guard 都管不到它。要让每次启动都经过 sideby，把终端管理器里这个宿主的启动命令设成 `sideby resume <family> --`。在 Orca 里：打开 Settings → Agents，展开 Claude，在命令输入框填 `sideby resume claude --`。Orca 1.4.254 会把这条命令放在它自己的参数前面，重开窗格时的 `--resume <id>` 也一样；于是新会话在主账号里带着 sideby 的 hook 启动，恢复的会话在存有它的账号里启动。清空输入框即可恢复原样。

Orca 的子 agent 视图（在 Orca 侧栏点 Claude 子 agent）要靠 Orca 自己的 Claude Code 插件，Orca 用 `ORCA_CLAUDE_AGENT_VIEW_PLUGIN_DIR` 告诉它在哪。Claude 的 `settings.json` 里 `env` 下设了 `CLAUDE_CODE_PLUGIN_DIRS` 时，会盖掉 Orca 写进这个列表的那份，所以 sideby 在 Orca 终端里启动交互式 Claude Code 时（`sideby run` 和账号的短命令、`sideby resume`、Auto Handoff），会自己加上 `--plugin-dir <该目录>`，`"claudeMod": false` 时也加。已经开着的窗格要重新启动才带上。

## 更新

sideby 每天向 npm registry 查一次自己的最新版本（一次 `GET https://registry.npmjs.org/-/package/sideby/dist-tags`，不带任何关于你或你的账号的信息）。有新版本时：

- 命令结束后，终端显示一行，比如 `sideby 0.12.0 is available (you have 0.11.0) · run \`sideby update\``，同一版本每天最多一次。带 `--json`、输出不是终端、`shell-init`，以及宿主运行期间都不显示：`sideby run`、`next`、`resume` 等宿主退出后才打印。
- 面板「刷新」旁边出现「v0.12.0 可更新」。点它，或面板底部的版本号，可以看到更新内容、更新要执行的命令和「更新」按钮。

`sideby update` 马上查一次 registry，显示命令，带 `--yes` 才执行。执行什么取决于 sideby 是怎么装的：

| 安装方式 | 更新执行 |
|---|---|
| `npm i -g sideby` | `npm install -g sideby@<版本>`（同一个 Node prefix） |
| `pnpm add -g sideby` | `pnpm add -g sideby@<版本>` |
| `bun add -g sideby` | `bun add -g sideby@<版本>` |
| Volta（`volta install sideby`） | 不执行：打印 `volta install sideby@<版本>` |
| `npx sideby`、项目依赖、源码目录，或你没有写权限的全局目录 | 不执行：sideby 打印命令，由你自己运行 |

更新后，后台面板（`sideby ui --background`）会自己重启，打开的页面自动刷新。装了面板应用（`sideby app install`）的话，会用新版本重新安装，图标也一起换新。终端里运行的 `sideby ui` 和已经在跑的会话要重启后才用新版本。agent 读的 sideby skill（`~/.agents/skills/sideby`）会一起更新，沿用你当初装给哪些 agent 的选择；sideby 已是最新、只有 skill 旧时，`sideby update` 和面板的「更新 skill」按钮只更新 skill。skill 也对上版本才算最新：在那之前面板的版本号带圆点，关闭自动更新时终端每天提示一次。skill 在 git 仓库里（比如 dotfiles 克隆）时，sideby 不动它，交给那个仓库更新；但如果 skills 工具记录了它装在那里（`skills` 文件夹旁的 `.skill-lock.json`），sideby 照常更新，改动会出现在那个仓库的 `git status` 里。

| 设置 | 含义 |
|---|---|
| `"login": { "remind": false }` | 账号需要重新登录时不弹桌面通知。`SIDEBY_NO_LOGIN_REMINDER=1` 效果相同。面板、状态栏和 `sideby list` 照常显示。 |
| `"update": { "check": false }` | 不再每天检查，也不提示。`NO_UPDATE_NOTIFIER=1` 或 `SIDEBY_NO_UPDATE_NOTIFIER=1` 效果相同；CI 里自动关闭。`sideby update` 照常可用。 |
| `"update": { "auto": true }` | 默认关；面板的更新对话框里有同一个开关。每天检查后自动安装新版本，只对 npm、pnpm、bun 的全局安装生效，只在没有 `sideby run`、`next`、`resume` 运行时执行，不自动装大版本（0.x 到 1.0）。会一起更新 sideby skill；sideby 已是最新而 skill 落后时，也会自己把 skill 补上。下一次命令会提示一次已更新。 |

`SIDEBY_UPDATE_REGISTRY` 可以让检查走镜像，比如 `https://registry.npmmirror.com`。要走代理时，检查和 npm 一样读 `HTTPS_PROXY`（或 `ALL_PROXY`，`NO_PROXY` 里的地址除外）。
