目标设计快照，写于 2026-12-26，不随代码更新；与代码冲突时以代码为准，并报告不一致

## 组件表

| 名称 | 类型 | 职责 | 代码路径 |
| --- | --- | --- | --- |
| Orca Skills 面板视图 | Orca `ui: "html"` 隔离帧模块 | 渲染顶栏搜索框与精简四视角分段（`流程` / `速查` / `全部` / `新增`，空闲时无横幅）、仅在选中 1–6 个有序去重 skill 时浮现的 34 px 底部零位移单行胶囊（`.k-pill`：`✓` + 已复制串、纯单终端无 Chat 时的 `填入 <title>`、`×` 清空）、行内 `✓` 选中态、划词防误触守卫、无圆点极简标识，并结合宿主语言与提示文件 CJK 文本决定界面语言 | `mods/orca/panel/skills.js`、`mods/orca/panel/style.css` |
| Orca 面板顶层控制器 | Orca `ui: "html"` 壳层脚本 | 解析 `orca.locale` 与 `navigator.languages`，监听 `sessions.updated` 快照中的 `workspacePath` / `workspaceName` 变更并立即通知 Skills 视图重读当前工作区目录与前端终端状态 | `mods/orca/panel/app.js`、`mods/orca/panel/index.html` |
| Orca 插件 Worker（Skills 路由） | Orca `trusted-worker`（Node.js） | 在快照键中纳入 `workspacePath` 推送工作区切换；按焦点工作区最新 `cwd` 拉取技能表；用严格限定 `{ workspaceId }` 的 `agents.list` 与终端视觉布局判定纯单终端工作区（`skills.front`，不猜测 Chat）；从 `sideby` 技能表拼装带尾空格的多技能调用串写入剪贴板（`skills.copy`）或显式转发终端填入（`skills.add`） | `mods/orca/src/worker.mjs` |
| 常驻桥接（`orca-bridge`） | `sideby` 内部进程桥接入口 | 以单条常驻 NDJSON stdio 子进程承载 `Runtime`，服务 `skills.list`、`skills.usage` 与支持多技能名数组（`names`）的 `skills.add` 请求；旧版二进制不可用时供 Worker 回退一次性 CLI | `src/core/orca-bridge.ts`、`src/cli/main.ts` |
| 技能清单与多技能终端填入核心 | `sideby` 核心模块 | 扫描各 Family 的用户与项目技能目录及可选 `skill-hints.json`（`Runtime.skillList`）；在终端锁下校验同一进程、独占终端、未在提问且认得出输入框后，按该会话宿主语法拼装最多 6 个已校验调用串加尾空格填入 Orca 终端（不按回车）并切回终端焦点（`Runtime.skillAdd` / `addSkill`） | `src/core/skill-list.ts`、`src/families/skill-hosts.ts`、`src/core/skill-send.ts`、`src/runtime.ts` |
| 技能提示文件 | 本机只读配置文件 | 可选提供技能 `when`、`note`、`installedAt`、`scene`、`moments` 以及 `flow`、`flowIntro`、`scenes` 工作流定义；`sideby` 只读不写 | `<config dir>/skill-hints.json` |
| Orca 宿主运行时 | 外部桌面宿主 | 提供隔离帧沙箱、`workspace.readContext` 与按 `{ workspaceId }` 过滤的 `agents.list`、系统剪贴板写入，以及 `orca terminal list/read/send/switch` 终端读写与聚焦能力 | Orca `>=1.4.291` |

## 关系表

| 起点 | 终点 | 动作 | 协议或数据 |
| --- | --- | --- | --- |
| Orca 面板顶层控制器 | Orca Skills 面板视图 | 注入宿主与浏览器语言判定，并在快照 `workspacePath` 或 `workspaceName` 变化时调用 `onWorkspaceChanged` 立即刷新目录与终端状态 | 进程内模块调用（`mods/orca/panel/app.js` -> `mods/orca/panel/skills.js`） |
| Orca Skills 面板视图 | Orca 插件 Worker（Skills 路由） | 点选或回车选中技能时在本地栈切换 1–6 个技能并请求 `skills.copy`（浮现 `.k-pill`）；打开或切工作区时请求 `skills.list`、`skills.usage`、`skills.front`；仅在纯单终端无 Chat 工作区点击 `.k-pill` 内 `填入 <title>` 时请求 `skills.add` | `window.orca.plugin.request`（只传 `names: string[]` 与可选 `family`，不传原始拼接文本或本机路径） |
| Orca 插件 Worker（Skills 路由） | Orca 宿主运行时 | 读取焦点工作区（`workspace.readContext`）、严格限定 `{ workspaceId }` 的 `agents.list` 与终端布局，并在 `skills.copy` 时把拼好的带尾空格调用串写入剪贴板 | `orca.host.call`、`orca.clipboard.writeText`、`orca` CLI（`terminal list --include-visual-layouts`、`agent list`） |
| Orca 插件 Worker（Skills 路由） | 常驻桥接（`orca-bridge`） | 按最新焦点工作区 `cwd` 请求技能清单与历史调用次数，并在显式终端填入时转发 `{ names, sessionId, account }` | stdio NDJSON（无常驻桥接时回退一次性 `sideby` CLI `--json`） |
| 常驻桥接（`orca-bridge`） | 技能清单与多技能终端填入核心 | 调用 `Runtime.skillList` 与支持 `names[]` 的 `Runtime.skillAdd`（`addSkill`） | 进程内调用 |
| 技能清单与多技能终端填入核心 | 技能提示文件 | 读取各技能 `SKILL.md` 头部与可选 `<config dir>/skill-hints.json`，剔除未知技能与空分支或空场景 | 本机只读文件读取 |
| 技能清单与多技能终端填入核心 | Orca 宿主运行时 | 在终端锁下复查进程身份、独占终端、无等待提问及输入框可识别后，填入带尾空格的多技能调用串（不带 `--enter`）并切换焦点到该终端 | `orca terminal read --screen`、`orca terminal send`、`orca terminal switch` |
