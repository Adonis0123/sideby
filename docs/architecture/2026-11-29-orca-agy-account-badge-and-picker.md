> 目标设计快照，写于 2026-11-29，不随代码更新；与代码冲突时以代码为准，并报告不一致。

# Orca Chat `agy` 账号标识与选号路由

## 组件表

| 名称 | 类型 | 职责 | 代码路径 |
| --- | --- | --- | --- |
| Agy Orca PATH Shim | 独立可执行启动垫片 | 位于 sideby 自有 bin 目录的可执行入口，普通命令与无 Chat 标记的就绪探测直接 `exec` 真实 `agy`（带 `SIDEBY_AGY_SHIM_ACTIVE` 递归守卫）；仅对 `ORCA_STRUCTURED_SESSION=1`、有效 `ORCA_AGENT_SESSION_ID` 与 `acp` 委托给 sideby 路由 | 待实现（规划：`src/cli/agy-shim.ts` 与自有 shim 安装器） |
| Orca Chat Target & Config | 核心配置与选号模块 | 保存「新 Chat 默认账号」（`auto` 或指定 `agy:<name>`）；`auto` 仅对已确认新建且无绑定的 Chat 按 `agy.pickGroup` 缓存额度与本地 Pick Records 排序（无缓存时优先可用 `agy:main`），不占用 ACP `stdin`、启动热路径不跑 `/usage` | 待实现（规划：`src/core/config.ts`、`src/core/orca.ts`、`src/core/pick-commands.ts`） |
| Sticky Chat Binding v2 Store | 核心持久化模块 | 按 Chat ID 分片存储 `orca-chat/accounts-v2/`，启用时只读导入旧 `accounts.json`；所有 ACP 入口用 `bindIfAbsent` 在锁内绑定后启动；返回五态结果（`bound` / `bound-missing` / `bound-disabled` / `unreadable` / `unbound`），区分永久记录保留与近期索引淘汰，并在 `pnpm local --off` 回退后由 shim 校验兼容性 | 待实现（规划：`src/core/orca-chat-bindings.ts`、`src/runtime.ts`） |
| Sideby Orca CLI & Doctor | CLI 与体检接口 | 提供 `sideby orca status\|setup\|teardown\|target\|tag\|chats`（`--json`，`schemaVersion: 1`，变更先预览退出码 10，确认后原子写入登录 profile PATH 段或目标配置）；`sideby doctor` 检查 shim 被 PATH 抢先解析、Orca 托管 Antigravity 账号冲突及主账号未登录影响探测的问题 | 待实现（规划：`src/cli/commands.ts`、`src/cli/main.ts`、`schemas/`） |
| Sideby Orca Plugin (`local.sideby-sessions`) | Orca 插件（Worker + TSX 面板） | Worker 通过 `sideby orca chats --ids-stdin --json` 批量解析休眠 Chat 绑定、目标账号与冲突标志（不把 `orcaSessionId` 传给 UI）；面板顶部提供「新 Chat 默认账号」选择器、启停指引与冲突提示，列表行显示 `agy001`/`Unconfirmed` 徽标及手动「给标签页加 `[agy001]`」按钮；底部状态栏展示两项（「此工作区」与「新 Chat 默认」） | `mods/orca/src/worker.mjs`, `mods/orca/src/panel.tsx`, `mods/orca/orca-plugin.json` |
| Sideby Panel, Shell-Init & Skill | 多端同步层 | 在 sideby 面板提供 Orca Chat 路由状态、目标选择器与引导开关，在 `shell-init` 的 `resumeRouting` 补齐 `agy` 的 `--conversation`/`--resume`/`-r` 路由，并更新 `skills/sideby/` 路由与引用文档 | `src/panel/`, `src/core/shell-init.ts`, `skills/sideby/` |

## 关系表

| 起点 | 终点 | 动作 | 协议或数据 |
| --- | --- | --- | --- |
| `sideby orca setup --yes` | sideby shim 目录与登录 profile | 安装 `agy` shim 并在用户登录 shell profile（zsh/bash）原子写入可撤销 PATH 段 | 预览 diff（退出码 10），按原字节精确撤销 |
| Orca Antigravity Chat 运行时 | Agy Orca PATH Shim | 按合并后的登录 shell PATH 与 `agentDefaultEnv` 启动 `agy acp` 或无标记探针 | `exec` / 进程环境变量（`ORCA_STRUCTURED_SESSION`, `ORCA_AGENT_SESSION_ID`） |
| Agy Orca PATH Shim | 真实 `agy` 二进制 | 普通 `agy`、终端会话及无 Chat 标记的探针直接透传执行 | `exec real-agy` + `SIDEBY_AGY_SHIM_ACTIVE=1` |
| Agy Orca PATH Shim | Sticky Chat Binding v2 Store & Target | 对结构化 `acp` 启动按五态查询或原子 `bindIfAbsent`，确认可用后注入 `--app_data_dir` 与文件凭据开关再 `exec agy`；停用/移除/不可读时报错退出 | `orca-chat/accounts-v2/` + 缓存额度 + `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` |
| `mods/orca` Worker | `sideby orca chats --ids-stdin --json` | 按需批量查询当前休眠 Chat 绑定与默认目标状态（不暴露 `orcaSessionId` 给面板组件） | stdin JSON `{"ids":[...]}`（每批最多 100 条）→ stdout `schemaVersion: 1` |
| `mods/orca` Worker | Orca Host UI (`statusBar` & `panel.tsx`) | 更新底部状态栏双项（「此工作区」+「新 Chat 默认」）并向面板传脱敏后的徽标与状态 | `statusBar.update` + `sessions.updated`（无 `orcaSessionId`） |
| `mods/orca` Worker / `sideby orca tag` | Orca CLI (`orca chat rename`) | 用户显式触发时为已确认归属且非占位标题的 Chat 幂等加上或替换 `[agy001]` 前缀 | `orca chat rename --session <id> --name "<prefix> <title>" --json` |
