<p align="center">
  <img alt="sideby：工作号、个人号和 API key 账号，各开一个终端，配置还是同一份" src="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/banner.jpg" width="600">
</p>

<h1 align="center">sideby</h1>

<p align="center">
  <b>同时运行多个 Claude Code、Codex、Grok Build、pi 和 Antigravity 账号，共享 skills 配置，并集中查看 5 小时与每周额度。</b><br>
  每个账号独立目录、独立终端。不覆写全局配置，不上传凭据、不代理请求，纯本地运行。
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/sideby"><img alt="npm" src="https://img.shields.io/npm/v/sideby"></a>
  <a href="https://github.com/Adonis0123/sideby/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Adonis0123/sideby/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Node 22.18+" src="https://img.shields.io/badge/node-%E2%89%A522.18-339933">
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

<p align="center">
  <a href="README.md">English</a> | 中文 ·
  <a href="#快速上手">快速上手</a> ·
  <a href="#为什么不直接写个别名">与 cc-switch 对比</a> ·
  <a href="#安全边界">安全与合规</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/panel-dark.zh-CN.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/panel.zh-CN.png">
  <img alt="sideby 面板：每个账号的 5h、7d 额度，近 7 天 token 用量和健康状态" src="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/panel.zh-CN.png" width="1280">
</picture>

- **多账号真正并行，互不覆盖。** 每个账号使用独立目录（`~/.claude-work`、`~/.codex-team`）和独立终端，工作号、个人号和 API key 账号可同时运行，不改动全局配置文件。
- **一套配置，所有账号共享。** skills、hooks 和设置通过软链接指向主账号，登录态与会话记录完全隔离。配置走样时用 `sideby doctor --fix` 一键修复。
- **所有账号的 5 小时与每周额度一眼看完。** 支持命令行（`sideby quota`）、本地 Web 面板（`127.0.0.1:17420`）和 macOS 状态栏（`sideby menubar on`），直接标出剩余空间最多的推荐账号。
- **纯本地、安全边界清晰。** 直接启动 `PATH` 上的官方命令行程序，绝不打印、记录或上传任何凭据值，不代理模型请求；默认不自动切号，只有手动开启自动接力后才会接力。

## 快速上手

需要 macOS 或 Linux、Node 22.18 或更高版本（用于原生加载本地 `.ts` 插件），并且至少装好一个宿主 CLI（Claude Code、Codex、Grok Build、pi 或 Antigravity CLI）。AI agent 请改按 [`llms.txt`](llms.txt) 里 "Set up sideby for a user" 的步骤做。

先免安装试跑一次：

```sh
npx sideby
```

全局安装，3 条命令开出第二个账号（国内连 npm 慢可加 `--registry=https://registry.npmmirror.com`）：

```sh
npm i -g sideby
sideby new claude work     # 新建 ~/.claude-work，共用 ~/.claude 的 skills 和 hooks
sideby login claude:work   # 调用官方 CLI 登录一次
sideby run work            # 用 work 账号启动 Claude Code
```

打开本地额度面板（`http://127.0.0.1:17420`）或 macOS 状态栏：

```sh
sideby ui --background     # 后台运行本地面板，关掉终端依然可访问
sideby menubar on          # 开启 macOS 状态栏额度菜单（快捷键 ⌥X）
```

常用可选项：
- 会话进行中实时更新 Claude 额度：`sideby quota setup claude --yes`（撤回用 `sideby quota teardown claude`）。
- 放进 Dock 并开机后台就绪：`sideby app install` 和 `sideby autostart on`。
- 在另一个终端同时继续用主账号 `~/.claude`：`sideby run claude:main`。
- 把 `--` 之后的参数原样交给宿主：`sideby run work -- --resume`。
- 有新版本时一键更新：`sideby update`（命令结束后和面板里都会提示）。

### 让 AI 帮你装

把下面这段粘贴给 Claude Code、Codex 或其他 coding agent：

```text
帮我安装 sideby（npm 包 `sideby`）和它的 agent skill，再给我加一个 Claude Code 账号。
按 https://raw.githubusercontent.com/Adonis0123/sideby/main/llms.txt 里 "Set up sideby for a user" 的步骤来。
```

agent 会检查 Node 和宿主 CLI，装好 sideby 和 skill，建账号，告诉你它和主账号共享什么，并让短命令生效。你只需要在浏览器里登录一次，agent 会把那一行命令给你。装好 skill 之后，简短的说法也行：「再加一个 Claude 账号，叫 cc008」「我的 Codex 账号共享了什么」「哪个账号还有额度」。

## 演示

两个终端并排运行个人号与工作号、共用一套配置，切到本地额度面板，以及额度到 95% 时可选的自动接力：

<img alt="两个终端：个人号和工作号同时开着，都链接到主账号的 skills 和设置，然后切到本机的额度面板；工作号额度到 95% 时，自动接力把会话换到下一个账号" src="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/demo.gif" width="1280">

macOS 上，同样的额度也可以常驻状态栏（`sideby menubar on`）：点一下或按 `⌥X` 展开，点任意账号就能在终端里打开。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/menubar-dark.zh-CN.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/menubar.zh-CN.png">
  <img alt="sideby macOS 状态栏下拉菜单：顶部状态卡片，下面列出各工具的 5 小时与每周额度条、重置时间，并标出首选账号" src="https://raw.githubusercontent.com/Adonis0123/sideby/main/docs/assets/menubar.zh-CN.png" width="513">
</picture>

<details>
<summary>观看 25 秒手绘小故事</summary>

https://github.com/user-attachments/assets/51d9f96f-7723-4410-8c5f-136b2a66a50e

</details>

## 为什么不直接写个别名？

每个账号一条别名，再配上 `CLAUDE_CONFIG_DIR`，第二个账号确实能开起来。但它不会帮你把 skills 和设置收成一份，也看不到每个账号还剩多少额度。[会不会违反服务条款？](docs/guide/faq.zh-CN.md#terms)

| | 同时开 | skills、hooks、设置 | 额度和用量 | 准备 |
|---|---|---|---|---|
| `CLAUDE_CONFIG_DIR` 加别名 | 能。每个终端自己 export。 | 每个目录各一份。不自己做软链接，过一阵就不一样了。 | 只有当前这个会话的 status line | 一个账号一条别名 |
| [cc-switch](https://github.com/farion1231/cc-switch) | 启用一个供应商会写进宿主正在用的配置，已经打开的会话跟着变。 | 插件配置要另外复制一次。 | 当前启用的那一个，走对方的额度接口 | 装一个桌面应用 |
| sideby | 能。`sideby run` 只给这个进程选目录，不改你的 shell。 | 链到主账号。副本用 `sideby doctor --fix` 拉齐。登录和会话各留各的。 | 所有账号，读本地文件或问工具自己的命令行。 | `npm i -g sideby`，然后 `sideby new`，登录一次 |

cc-switch 自己的说明是：切换时把配置写进宿主正在用的文件（[README](https://github.com/farion1231/cc-switch#readme)）。[#1105](https://github.com/farion1231/cc-switch/issues/1105) 和 [#2908](https://github.com/farion1231/cc-switch/issues/2908) 要的是同时开好几个会话。[#1106](https://github.com/farion1231/cc-switch/issues/1106) 已经关闭，维护者说 Claude Code 的「打开终端」可以用某个供应商的配置启动，而不改全局配置。

## 还能做什么

| 你想 | 命令 | 说明 |
|---|---|---|
| 在 macOS 状态栏一眼看到额度 | 面板的「设置 › 启动」，或 `sideby menubar on` | [状态栏额度](docs/guide/usage.zh-CN.md#状态栏额度) |
| 凭记得的内容找回任何账号以前的任何会话，按项目分组，查看对话并在原处继续 | 面板的「会话 › 历史」、[Orca 插件](mods/orca/README.md)的搜索框，或 `sideby history "fix login" --project .` | [历史](docs/guide/panel.zh-CN.md#历史) |
| 账号撞上限额时换一个接着用 | `sideby next claude` | [接力](docs/guide/usage.zh-CN.md#账号撞上限额时) |
| 额度快用完时，让正在跑的任务自己交给下一个账号，Orca 里的 Claude Chat 也行（默认关闭，注意风险） | `sideby handoff enable --same-family`（或在面板里开启） | [自动接力](docs/guide/usage.zh-CN.md#自动接力auto-handoff) |
| 自己动手把正在跑的会话交给另一个账号或别家 AI，或让 Orca 聊天换个账号继续 | 面板或 [Orca 插件](mods/orca/README.md)里运行中的会话、Claude Code 里的 `/handover`，或 `sideby sessions handoff` | [交给另一个账号](docs/guide/usage.zh-CN.md#把运行中的会话交给另一个账号) |
| 加一个 API key 账号（DeepSeek、网关等） | `sideby new claude deepseek --api` | [API 账号](docs/guide/usage.zh-CN.md#api-账号) |
| 找出并修复账号之间的配置漂移 | `sideby doctor --fix` | [体检](docs/guide/usage.zh-CN.md#体检doctor) |
| 用你自己的会话找出最省的自动压缩大小，一键使用 | `sideby tune`（或面板的「上下文调优」页签） | [上下文调优](docs/guide/usage.zh-CN.md#上下文调优) |
| 请求要从你没允许的地区发出时（比如代理断了），或者（可选）从你没允许的出口 IP 发出时，拦下 Claude 和 Codex | 面板的**设置 › 网络检查**，或 `sideby network on`（出口 IP 用 `sideby network ip lock`） | [网络检查](docs/guide/usage.zh-CN.md#网络检查) |

<details>
<summary>更多功能（桌面应用多开、无人值守、Orca 集成、主题、插件等）</summary>

| 你想 | 命令 | 说明 |
|---|---|---|
| 看每个账号的额度（不用设置） | `sideby quota` | [Claude 额度](docs/guide/usage.zh-CN.md#claude-额度) |
| 按项目看每个账号正在跑什么，把一个会话复制给另一个 AI | 面板的「会话 › 运行中」，或 `sideby sessions --group project` | [会话](docs/guide/panel.zh-CN.md#会话) |
| 会话很多时，知道自己在 Orca 里正看着哪个终端、Chat 或 bot | [Orca 插件](mods/orca/README.md)「运行中」里的「当前」那一行 | [当前会话](docs/guide/panel.zh-CN.md#在-orca-里正看着哪个会话) |
| 给正在跑的会话发消息，可以带截图 | 运行中会话上的「发给它」，或 `sideby send claude:work "跑一下测试"` | [发给会话](docs/guide/panel.zh-CN.md#发给会话) |
| 不打断会话，问它现在在做什么、为什么这么做：由你自己的一个账号在旁边回答 | 运行中会话上的「侧聊」、[Orca 插件](mods/orca/README.md)的「侧聊」标签，或 `sideby sidechat ask claude:work "它现在在做什么？"` | [侧聊](docs/guide/panel.zh-CN.md#侧聊) |
| 在面板里把事情交给你自己的 AI：配账号、修问题、支持新工具 | 面板的「让 AI 帮我」，或 `sideby ask` | [让 AI 帮我](docs/guide/panel.zh-CN.md#让-ai-帮我) |
| 离开电脑时让会话不停在提问上，回来后集中处理待你决定事项（Pending Decision） | 面板的「无人值守」，或 `sideby unattended on` | [无人值守](docs/guide/usage.zh-CN.md#无人值守unattended-mode) |
| 查看每个账号的模型和 effort，并按账号设置 | `sideby model <账号>`（或在面板里点模型） | [模型与 effort](docs/guide/usage.zh-CN.md#模型与-effort) |
| 一次设置所有账号的 Claude 会话要不要自动连到 claude.ai（Remote Control） | `sideby remote-control off` 或 `on`（或面板的「设置」） | [Remote Control](docs/guide/usage.zh-CN.md#remote-control) |
| 按正在做的事找到该用的 skill，点一下就填到终端里正在打字的地方；在 Orca Chat 里是复制，粘贴即可 | [Orca 插件](mods/orca/README.md)的「**技能**」页；面板的 **Skills** 页可复制；或 `sideby skills list` | [Skills 和流程](docs/guide/skills.zh-CN.md) |
| 让某个 skill 只由你来叫，AI 不会自己用 | 在 Orca 或面板的 **Skills** 页点行尾的眼睛；或 `sideby skills manual <名字>` | [只在你点的时候用](docs/guide/skills.zh-CN.md#只在你点的时候用) |
| 让部分技能只在指定目录出现，或让仓库自带技能按需开启 | 面板的**设置 › 技能范围**，或 `sideby skills`（Antigravity CLI 用 `sideby skills apply`） | [命令](docs/guide/commands.zh-CN.md) |
| 把常用账号置顶，按自己的习惯排工具和账号，隐藏从来不用的 | `sideby pin claude:work`、`sideby order`、`sideby hide grok`（或面板的设置） | [自己排顺序](docs/guide/usage.zh-CN.md#自己排顺序) |
| 用 `ccw` 这样的短命令 | `sideby alias add ccw claude:work` | [Shell 函数](docs/guide/configuration.zh-CN.md#shell-函数) |
| 用某个账号打开 Claude Desktop 或 Codex 应用，几个账号同时开着（macOS） | `sideby desktop claude:work`（或在面板里） | [桌面应用](docs/guide/usage.zh-CN.md#桌面应用) |
| 同时开几个 Grok Bot 窗口，各登录一个账号（macOS） | `sideby desktop grok-bot:002`（或在面板里） | [Grok Bot 窗口](docs/guide/usage.zh-CN.md#grok-bot-窗口) |
| 登录电脑后面板就在后台准备好 | 面板的「设置 › 启动」，或 `sideby autostart on` | [开机启动](docs/guide/usage.zh-CN.md#开机启动) |
| 从 Dock 或应用菜单打开面板 | `sideby app install` | [面板应用](docs/guide/panel.zh-CN.md#面板应用) |
| 给面板换颜色：五套内置主题、自选主色，或让你的 AI 配一套 | 面板的**设置 › 主题**，或 `sideby theme use leaf` | [主题](docs/guide/panel.zh-CN.md#主题) |
| 把面板嵌进自己的本地页面 | `createPanelHandler()` | [嵌入面板](docs/guide/panel.zh-CN.md#嵌入面板) |
| 新增一个宿主、加启动前检查，或给历史加自己的项目分类 | 本地插件 | [插件](docs/guide/plugins.zh-CN.md) |
| 在 Orca 这类工具里重开会话时，自动进到存有它的账号 | config 里写 `"resumeRouting": true` | [从其他工具恢复会话](docs/guide/configuration.zh-CN.md#从其他工具恢复会话) |
| 选择 Orca 新建 Antigravity Chat 默认用的 `agy` 账号并显示所属标识 | 面板「会话」页、[Orca 插件](mods/orca/README.md)（`sideby orca plugin install`），或 `sideby orca setup` | [在会话里显示是哪个账号](docs/guide/usage.zh-CN.md#在会话里显示是哪个账号) |
| 在 Orca 标签页里重启空闲的 Claude Code 会话，让新插件或设置生效 | 会话「…」菜单里的「重启会话」，或 `sideby sessions restart` | [命令](docs/guide/commands.zh-CN.md) |
| 在聊天卡片上放一个按钮，点开就在 Orca worktree 里启动 agent，或切回正在运行的 Orca 终端 | `sideby orca launch-link`（切终端用 `--switch-terminal`），点开链接后由面板页面执行 | [命令](docs/guide/commands.zh-CN.md) |

</details>

## 支持的宿主

| 宿主 | 账号目录 | 登录 | 额度 | 用量（7 天） |
|---|---|---|---|---|
| Claude Code | `~/.claude`、`~/.claude-<name>` | `claude auth login` | ✓ | ✓ |
| Codex CLI | `~/.codex`、`~/.codex-<name>` | `codex login` | ✓ | ✓ |
| Grok Build | `~/.grok`、`~/.grok-<name>` | `grok login` | 每周额度，由 `grok` 命令行查询 | 无公开来源 |
| pi | `~/.pi/agent`、`~/.pi-<name>/agent` | 在 pi 里输入 `/login` | 无公开来源 | 无公开来源 |
| Antigravity CLI | `~/.gemini/antigravity-cli`、`~/.gemini/antigravity-cli-<name>` | 在 `agy` 里用 Google 登录 | 按模型组的 5 小时和每周额度，活跃时由 `agy` 命令行查询 | ✓ |

sideby 启动 `PATH` 上的官方程序，从不修改它。测试过的版本和各宿主的注意事项见[使用指南](docs/guide/usage.zh-CN.md#宿主说明)。

## 平台

在 macOS 和 Linux 上用过。CI 在 `ubuntu-latest` 上跑 Node 22 和 24，在 `macos-latest` 上跑 Node 24。**Windows 还没测过。** `sideby app` 只在 macOS 和 Linux 上装启动器。用链接共享的项是符号链接，`sideby shell-init` 只生成 bash 和 zsh 函数，Claude 的额度包装跑的是 `/bin/sh`。

## 路线图

**Gemini CLI。** Gemini 可以用 `GEMINI_CONFIG_DIR` 换一个配置目录。旧文档里的 `GEMINI_CLI_HOME` 已经标成过时；和精确的目录变量一起设的话，现在的版本启动时会直接退出。sideby 要接它，得先定一个测过的版本，确认登录状态怎么判断才不会读到 token，再列出哪些文件该链接、哪些该复制。这一步不小，所以这版先不做。

## 安全边界

- 不改宿主的全局配置来切换账号。只有你打开自动接力（Auto Handoff）时，才会把任务交给另一个账号；从不代理请求，也不合并登录。
- 本地仅解析登录文件中的邮箱与组织信息用于展示（含解码 Codex `tokens.id_token` 中的 `email` 字段），以及读取用户自行配置的 `proxy.env` 传给子进程和做输出脱敏；绝不打印、记录或上传任何凭据值。
- 账号相关数据不出本机。默认情况下，sideby 自己发出的唯一出站请求是每天向 npm registry 查一次最新版本号（用 `NO_UPDATE_NOTIFIER=1` 关闭，见[更新](docs/guide/configuration.zh-CN.md#更新)）；如果你主动开启可选的网络检查（`sideby network on`），还会向厂商端点发起 `/cdn-cgi/trace` GET 请求用于校验出口地区或 IP（见[网络检查](docs/guide/usage.zh-CN.md#网络检查)）。
- `doctor --fix` 不替换真实文件，也不改链接的指向。
- 面板只监听 `127.0.0.1`，会拒绝其他网站的网页，但信任这台电脑上的所有用户。和别人共用一台 Mac 时，不要让它在后台一直开着（[详情](docs/guide/panel.zh-CN.md#谁能访问面板)）。

细节和服务条款的问题见[常见问题](docs/guide/faq.zh-CN.md)。

使用上的问题和想法发到 [Discussions](https://github.com/Adonis0123/sideby/discussions)。

## 文档

- [使用指南](docs/guide/usage.zh-CN.md)：账号、API 账号、体检、额度、接力、宿主说明
- [命令](docs/guide/commands.zh-CN.md)：所有命令、退出码和 `--json`
- [配置](docs/guide/configuration.zh-CN.md)：`config.json`、短命令、Shell 函数
- [面板](docs/guide/panel.zh-CN.md)：面板、会话和历史、面板应用、嵌入
- [Skills 和流程](docs/guide/skills.zh-CN.md)：找 skill、切换流程、自己写一套
- [插件](docs/guide/plugins.zh-CN.md)：自己写家族、启动 hook 或项目分类
- [常见问题](docs/guide/faq.zh-CN.md)：服务条款、数据位置、同类工具对比、卸载
- [更新记录](https://github.com/Adonis0123/sideby/releases)

## 给 AI agent

- [`llms.txt`](llms.txt)：安装步骤、命令、JSON 契约和插件 API 的索引。`sideby families --json` 给出每个宿主的账号共享什么。
- [`skills/sideby/SKILL.md`](skills/sideby/SKILL.md)：一个 Agent Skill，用来查看、修复、新建账号，以及在额度用完时换账号。用 `npx skills add Adonis0123/sideby -g` 安装；装的版本和 sideby 不一致时，`sideby doctor` 会提醒。
- [`AGENTS.md`](AGENTS.md)：给维护本仓库的 agent 的规则。

## 许可证

[MIT](LICENSE)
