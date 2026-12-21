# Orca `sideby-sessions` 统一 HTML 面板与常驻桥接设计规格

- **日期**：2026-12-21
- **状态**：待评审（评审通过后合入 `docs/specs/2026-10-05-sideby-v0.1-design.md` §3.59 与 `docs/adr/0129-orca-sessions-html-panel-and-warm-bridge.md`）
- **关联决策**：ADR-0042（History Index）、ADR-0088（Orca 插件与 agy 会话）、ADR-0096（Antigravity 选号与打标）、ADR-0098（Chat/终端恢复）、ADR-0113（Orca 跳转）、ADR-0116（插件历史搜索）、ADR-0119（Orca 插件自动同步）
- **目标架构快照**：[2026-12-21-orca-sessions-html-panel.md](../architecture/2026-12-21-orca-sessions-html-panel.md)

---

## 1. 背景与目标

`sideby` 网页 Panel 的 `#sessions` 页面已具备完整的跨账号历史会话浏览、项目/分类折叠、多维筛选、工具输出扫描和只读对话阅读器；而当前 Orca 侧边栏插件 `mods/orca`（`local.sideby-sessions`）使用声明式组件模式（`ui: "components"`），在交互密度、功能完整度与响应速度上明显落后：

1. **视觉与交互天花板低**：声明式组件不能写自定义 CSS，无法实现悬停显隐按钮、搜索词高亮、紧凑分隔行、可折叠分组手风琴和原地对话阅读器；顶部 Antigravity 选号卡片常驻占去近三分之一屏高。
2. **历史会话被隐藏**：必须先在搜索框输入文字才会查询历史，且硬截 20 条、无分页、无筛选、无分组、不能预览对话内容。
3. **响应延迟高**：worker 每次查询都冷启一次 `sideby` CLI 子进程（实测单次 `history` / `projects` / `sessions` 约 680–755 ms），且缺少网页端已有的 `collapsed` 服务端折叠跳过和可取消的工具输出扫描。

### 设计目标

- **插件统一**：继续保留单一 Orca 插件 `local.sideby-sessions`（不拆第二个插件），保留全部现有 Orca 能力（双状态栏、当前工作区感知、切终端 Tab/激活 Worktree、休眠 Chat 合并、Antigravity 选号与单条打标、自动同步）。
- **原生级体验**：将侧边栏面板升级为 Orca 官方支持的 `ui: "html"` 隔离帧，适配 Orca 注入的 `--orca-*` 主题变量与明暗切换，开启 `whenHidden: "keep"` 保持滚动位与阅读态。
- **能力对齐网页版且适配窄/宽栏**：默认直出历史、多维筛选与分组折叠、跨实时与历史混合搜索、原地只读 Markdown 阅读器；拖宽右侧栏自动切换双栏/三栏布局；右上角保留一键全屏打开本地 `sideby` 网页版。
- **响应从 ~700 ms 压到几十毫秒**：新增内部常驻 stdio 桥接入口 `sideby orca-bridge`，复用单个温热 `Runtime` 与 SQLite History Index，老版本自动回退 CLI。
- **面向所有公开用户**：不依赖任何外部个人门户，零外部运行时依赖，保持现有最小能力集（`agent:read` + `workspace:read`）和严格隐私边界。

---

## 2. 平台约束与边界（已验证）

基于 Orca 官方插件文档与本机 `orca plugin validate` / `orca plugin check` 实测（Orca 1.4.291+）：

| 约束项 | 实测/文档结论 | 对设计的影响 |
| --- | --- | --- |
| 隔离帧网络 | `ui: "html"` 在 session 层阻断全部外网与 `localhost` 请求 | 面板绝不直接 `fetch` 或 `<iframe>` 嵌入本地端口；所有数据经 `window.orca.plugin.request` 走 `trusted-worker` |
| 通信限额 | `plugin.request` 入参 ≤ 64 KiB、回参 ≤ 1 MiB、120 次/10 s；`panels.post` ≤ 256 KiB、200 次/10 s | 分页（每页 40 条）+ 阅读器按 200 条游标加载 + 4000 字符截断摘要，确保单次负载远低于 1 MiB |
| 状态保持 | `whenHidden: "keep"` 需 `engines.orca >= 1.4.291` | 将 `mods/orca/orca-plugin.json` 的 `engines.orca` 从 `>=1.4.248` 提升至 `>=1.4.291` |
| 宽度伸缩 | Orca 右侧栏自带拖拽手柄（最小 `220 px`，最大至窗口宽减 `320 px`） | 利用 CSS Container Queries / `ResizeObserver` 实现 `<560px` 单栏、`560–839px` 双栏、`≥840px` 三栏自适应 |
| 本地资源 | 隔离帧支持相对路径加载本地 CSS/JS/SVG，无须外部 CDN | 面板所有样式、脚本和内置 AI SVG 图标打包在 `mods/orca/panel/` 内 |
| 多端兼容 | 桌面端与 `orca serve` 浏览器端均支持 `ui: "html"`（原 `components` 不支持 `orca serve`） | 同步考虑 `srcdoc` 回退场景，关键图标内联 SVG，避免依赖外链字体 |
| 权限审批 | 更改清单入口和最低版本后，已安装用户升级时会触发一次 Orca `--approve` 复审 | 不新增任何 capability（仍仅 `agent:read` 与 `workspace:read`），在变更说明中明确提示 |

---

## 3. 交互与视觉设计规格

### 3.1 视觉原则与 Orca 主题映射

面板完全跟随 Orca 宿主主题，不硬编码固定黑白背景，所有色彩均派生自 Orca 注入的 `--orca-*` 变量（附保守兜底值以便离线预览）：

- 画布与层次：主背景 `var(--orca-sidebar, var(--orca-background))`，卡片/浮层 `var(--orca-popover, var(--orca-card))`，微弱底色 `var(--orca-accent)`，边框 `var(--orca-border)`。
- 文字与层级：主文字 `var(--orca-foreground)`，次级信息 `var(--orca-muted-foreground)`，主强调色 `var(--orca-primary)` / `var(--orca-ring)`，状态色沿用清晰低饱和语义色（`needs-you` 琥珀、`working` 强调蓝/绿、`error` 柔红、`idle` 中性灰）。
- 动效规范：所有展开、折叠、浮层显隐、阅读器滑入控制在 `120–180 ms`（`cubic-bezier(0.2, 0, 0, 1)`）；在 `@media (prefers-reduced-motion: reduce)` 下全部关闭动画；数据刷新结果未变时**零重绘**，绝不关闭已打开的浮层或抢走输入框焦点。

### 3.2 布局分层与三档响应式

面板采用**容器宽度自适应**布局（不依赖窗口宽度，完全跟随侧边栏实际宽度）：

1. **窄栏模式（`< 560 px`，默认侧边栏宽度 320–420 px）**：
   - **顶栏（36 px）**：左侧 `历史` / `运行中` 分段切换（带计数，有 `Needs you` 时在「运行中」标签上显示琥珀圆点数字）；右侧依次为紧凑的 `Antigravity 新 Chat 胶囊`（仅 `agyAccountCount >= 2` 显示）、`刷新`、`全屏打开网页版`。
   - **异常横条（按需出现）**：仅当 Antigravity 存在 Orca 账号冲突、未执行 `sideby orca setup` 或 `agy:main` 未登录时，在顶栏下方显示 1 行紧凑提醒条，点击展开说明与命令；正常就绪状态**零占位**。
   - **搜索与筛选区（吸顶）**：
     - 单行搜索框（占位文案：`搜全部会话：标题、提问、目录…`，右侧带清空按钮和快捷键提示 `/`）。
     - 一行横向紧凑筛选胶囊：
       - `当前仓库`（Workspace 存在时显示，一键切换仅看当前项目）；
       - 时间下拉（`今天` / `7天` / `30天` / `全部`，默认 `30天`）；
       - 分组下拉（`按项目` / `按分类` / `按日期` / `按 AI` / `按账号` / `不分组`）；
       - `筛选` 按钮（带已激活筛选项数角标，点开轻量 popover：AI 家族多选/单选、账号选择、含脚本会话开关、`同时扫工具输出`开关、清空重建索引入口与来源统计折叠区）。
   - **主列表区**：滚动承载列表；点击某行时平滑切入**原地只读对话阅读器**（窄栏下同时收起搜索筛选区以释放约 76 px 垂直阅读空间，顶部保留 `← 返回列表`，返回时精准恢复之前的滚动位置、搜索筛选栏与聚焦行）。
2. **宽栏双栏模式（`560–839 px`，用户拖宽右侧栏）**：
   - 左侧列表（约 42%，最小 260 px）与右侧只读对话阅读器（约 58%）并排显示。
   - 列表选中态高亮，键盘 `↑` / `↓` 切换会话时右侧阅读器防抖（150 ms）自动加载预览；未选中时右侧显示简洁提示（快捷键指南 + 最近会话统计）。
3. **超宽三栏模式（`≥ 840 px`）**：
   - 最左额外展开可折叠的 `176 px` **项目/分类侧栏**（与网页版 `#sessions` 一致：全部项目 + 按 `project-groups` 插件分类折叠的目录树，支持点击筛选、已删目录灰标、会话计数），中间会话列表，右侧对话阅读器。

### 3.3 顶部 Antigravity 选号胶囊（替代旧大卡片）

旧版常驻约 150 px 的大卡片收敛为一个顶部胶囊按钮：
- **按钮形态**：`✦ Auto → agy002 ▾`（固定模式显示 `✦ agy002 ▾`）；有配置警告时胶囊带琥珀描边和圆点。
- **点击浮层内容**（宽度 260 px，锚定顶栏下方右对齐）：
  - 标题「New Antigravity Chat」+ 状态徽章（`Ready` / `Setup needed` / `Orca account active`）；
  - 账号选择列表（`Auto` 附当前按余量命中的账号说明，各 `agy` 账号附缓存余量摘要如 `95% left`）；
  - 开关项：`新标签页自动加 [agy00x]`；
  - 若存在冲突/未配置/主账号登出，显示清晰指引与一键复制设置命令按钮（`sideby orca setup --yes` / `sideby login agy:main`）。

### 3.4 列表行设计与悬停交互

彻底放弃粗边框卡片，改用高密度极细分隔行：

- **分组头（sticky 或随滚动）**：`▸ 项目名`（或日期/分类/AI 名）+ 右侧浅色总数。点击整行原地折叠/展开（160 ms），折叠状态持久化到 `orca.storage`（按分组维度保存，上限 100 项），并在请求 `orca-bridge` 时传入 `collapsed`，服务端直接跳过折叠组行。
- **历史会话行结构**：
  - **第一行**：`16×16` AI 家族 SVG 图标（复用 `src/families/logos.ts`，未知插件家族用首字母圆标） + 截断标题（有搜索词时 `<mark>` 高亮） + 若 `live: true` 附极小运行中圆点 + 右侧**相对时间**（`2m`、`3h`、`昨天`）。
  - **悬停/聚焦替换区**：鼠标移入行或键盘聚焦到行时，右侧相对时间无缝切换为紧凑操作组（避免宽度抖动，固定叠加在行右侧渐变遮罩上）：
    - 主按钮：
      - 运行中且在 Orca 内：`Open`（终端）或 `Workspace`（仅工作区可聚焦）；
      - 已结束：`Resume`（在 Orca 终端恢复）；对 `agy` 账号额外提供 `Chat` 图标按钮（在 Orca Chat 打开）；
      - 运行中但在 Orca 外：不显示恢复按钮（防双开），副行显示 `running outside Orca`。
    - 快捷按钮：`复制给 AI`（复制 Session Reference，成功变绿勾 1.5 s） + `…` 更多菜单（`查看对话`、`在终端继续`、`在 Chat 打开`、`复制继续命令`、`复制给 AI`、`复制短 ID`）。
  - **第二行（11.5 px 浅灰元信息）**：`账号名` · `项目名（按项目分组且已选单项目时省略）` · `分支名（等宽）` · `N 条消息` · `子会话数`（如有）· `目录已删` 标签（`cwdGone` 时）。
  - **第三行（条件显示）**：仅当存在搜索命中片段 `snippet` 或与标题不同的首条提问 `preview` 时，显示 1–2 行浅色摘要（`-webkit-line-clamp: 2`），搜索词 `<mark>` 高亮。
- **运行中会话行结构**：
  - 保留全部 Orca 独有信息：状态圆点与文字（`Needs you` 琥珀、`Working` 蓝/绿、`Idle` 灰、`Sleeping` 虚圈）、`Current` 徽章、`[agy00x]` / `Pre-existing` / `Disabled` / `Missing` 绑定徽章、一键打标按钮（`canTag` 时）、`Open` / `Workspace`、`复制给 AI`。
  - **新增能力**：点击运行中会话行也可打开只读对话阅读器（读其当前历史记录）；`…` 更多菜单提供「查看对话」「重启空闲会话」（满足 `sessions restart` 条件时）和「发一条消息」（纯文本快捷发送，复用 `sideby send`）。
- **混合搜索规则**：
  - 在「历史」或「运行中」任一模式输入搜索词后，防抖 `180 ms`（因常驻桥接只需几十毫秒，比原 300 ms 更跟手）：
    - 上方先展示命中的运行中会话（紧凑小节「运行中命中 · N」）；
    - 下方展示命中的历史会话（自动去重上方已展示的 `account + sessionId`）。
  - 开启「同时扫工具输出」且有搜索词时，下方追加可取消的「工具输出命中」区块，显示扫描进度 `已扫 X / Y` 与「停止」按钮。

### 3.5 原地只读对话阅读器

与网页版 `#sessions` 的对话弹窗对齐，并针对侧边栏阅读重新排版：

- **先读后开 / 无跳动**：窄栏点击某行时，行上显示微旋转态，拿到首包数据（通常 < 40 ms）后再切入阅读视图并自动滚动到最新消息底部；宽栏并排模式在右侧直接显示骨架屏后替换。
- **阅读器顶栏（吸顶）**：
  - 窄栏带 `← 返回` 按钮；
  - 会话标题 + AI 图标 + 元信息折行（账号 · 项目 · 分支 · 模型 · 消息数 · 最后活跃时间）；
  - 阅读器内轻搜索图标（`⌘F` 或点击展开，支持在已加载消息中 `上一个 / 下一个` 高亮跳转）。
- **消息流渲染**：
  - 默认载入最新 `200` 条消息；顶部显示「加载更早消息」（若 `before !== undefined`），加载后严格保持当前视口锚点不跳动（`scrollHeight - scrollTop` 补偿）。
  - 用户消息与 AI 回复左右视觉区分（轻微底色与左边框），AI 回复通过共享的 `mdBlocks` / `mdInline` 构造纯 DOM 节点渲染（支持标题、列表、引用、表格横向滚动、代码块带一键复制按钮，**严禁 `innerHTML`**）。
  - 连续工具调用通过 `foldToolCalls` 折叠为单行灰条（`▸ 调用工具：read_file, run_command 等（6 项）`）。
  - 单条超过 `3000` 字的消息默认截断并提供「展开全文」。
- **阅读器底栏（固定）**：
  - 主按钮：按会话状态显示 `切到 Orca`（运行中）或 `在 Orca 继续`（已结束），`agy` 会话同时提供 `在 Chat 打开`；
  - 次按钮：`复制继续命令`、`复制给 AI`；
  - 左侧小字提示「只读预览」。

### 3.6 键盘导航与五种边界状态

- **快捷键**（面板获得焦点时生效，输入法组合输入 `isComposing` 期间不拦截）：
  - `/` 或 `⌘K`：聚焦搜索框；
  - `↑` / `↓`：移动高亮行；
  - `Enter`：打开阅读器（宽栏时将焦点切入阅读器）；
  - `⌘Enter`：直接执行该行主动作（`Open` / `Resume`）；
  - `⌘C`（无文字选中时）：复制当前高亮行的 Session Reference；
  - `Esc`：有浮层先关浮层 → 窄栏在阅读器时返回列表 → 有搜索词清空搜索。
- **五种状态全覆盖**（验收必查）：
  1. **入口与正常态**：默认直接展示近 30 天历史列表 + 顶部运行中计数，零空白启动（先用 `orca.storage` 缓存的上次轻量快照元数据渲染框架，几十毫秒内平滑更新）。
  2. **空数据态**：
     - 尚无账号：引导运行 `sideby new` 或打开 `sideby` 面板添加账号；
     - 当前筛选/时间范围无命中：列出明确原因与一键放宽按钮（如「看全部时间」「清除项目筛选」「同时扫工具输出」）；
     - 无运行中会话：简洁提示 + 一键切回历史列表。
  3. **出错态**：`sideby` 不在 PATH、桥接崩溃、索引损坏或命令超时时，显示具体原因、下一步指引和「重试」按钮；恢复失败时附可复制的 `continueCommand`。
  4. **慢加载 / 首次建索引态**：首次建 History Index 超过 400 ms 显示骨架屏，超过 1.5 s 显示内联进度条（`正在建立历史索引 120 / 480…`，定时轮询增量刷新，不等全部建完即可先浏览已索引结果）。
  5. **防误触与并发态**：所有打开/恢复操作带 `in-flight` 禁用态与 120 s 防重复启动保护；搜索与翻页带单调递增序号 `seq`，丢弃过期响应；打开菜单或浮层期间暂停后台静默重绘，关闭后再补刷。

---

## 4. 技术架构与数据契约

### 4.1 整体数据流（现状 vs 改进后）

- **现状**：`panel.tsx` (`ui: "components"`) → `plugin.request` → `worker.mjs` → 每次冷启 `execFile('sideby', [...])` → 约 700 ms 返回。
- **改进后**：
  1. `mods/orca/panel/index.html` (`ui: "html"`, `whenHidden: "keep"`) 运行在 Orca 隔离帧，通过 `window.orca.plugin.request` 与 `worker.mjs` 通信，通过 `window.orca.on('theme' | ...)` 跟随主题。
  2. `mods/orca/src/worker.mjs`（`trusted-worker`）维护一条长连接子进程 `sideby orca-bridge`（NDJSON over stdio），并继续负责 Orca 侧能力：`workspace.readContext`、`agents.list`、`statusBar.update`、`orca terminal switch` / `orca worktree activate` / `orca tab create`、系统剪贴板写入（保持 `UTF-8` `pbcopy` 环境变量修复）以及出面板前的严格字段白名单脱敏。
  3. `sideby orca-bridge` 进程内常驻单个 `Runtime`，复用 `src/core/history.ts`、`src/core/project-categories.ts`、`src/core/session-*.ts`、`src/core/orca-*.ts`、`src/panel/background.ts`；当 stdin 关闭或闲置超时后优雅释放 SQLite 退出。
  4. 降级兼容：若 `sideby orca-bridge` 返回未知子命令（用户 CLI 旧于插件），worker 自动回退到现有一轮一启的 `sideby ... --json` 路径，并提示运行 `sideby update`。

### 4.2 内部常驻桥接协议 `sideby orca-bridge`

- **注册位置**：`src/cli/main.ts` 新增内部分发分支 `orca-bridge`（新模块 `src/core/orca-bridge.ts`），列入 `src/cli/skill-coverage.test.ts` 的 `INTERNAL` 集合（仅由 `sideby` 自己的 Orca 插件调用，不进入用户命令目录，同 `agy-statusline`、`agy-shim`）。
- **传输格式**：每行一个 UTF-8 JSON 对象（NDJSON），`stdout` 只写协议消息，所有日志走 `stderr`（避免污染帧解析）。
  - 请求：`{ "id": 1, "method": "history.search", "params": { ... } }`
  - 取消：`{ "id": 1, "cancel": true }`（用于中止进行中的搜索或工具输出扫描）
  - 响应：`{ "id": 1, "ok": true, "result": { ... } }` 或 `{ "id": 1, "ok": false, "code": "...", "error": "..." }`
  - 事件推送（可选，用于异步工具扫描增量回传）：`{ "event": "tools.progress", "job": "...", "done": 12, "total": 80, "hits": [...], "finished": false }`
- **支持的方法清单**：
  - `ping`：返回 `{ version, protocol: 1 }`，用于版本探测与探活。
  - `sessions.list`：返回运行中会话、账号/家族目录（含标题与图标元数据）、Orca 账号状态。
  - `history.search`：参数完整对齐 `HistoryQuery`（`q`, `since`, `family`, `account`, `project`, `category`, `group`, `collapsed`, `scripts`, `limit`, `offset`, `lang`），直接调用 `searchHistory()` 并关联运行中 `liveIds` 与 `project-groups` 分类。
  - `history.projects`：直接调用 `historyProjects()` + 缓存分类结果。
  - `history.show`：参数 `{ id, account?, before?, limit?, lang? }`，直接调用 `historyShow()`（带进程内解析缓存）。
  - `history.open`：参数 `{ id, account?, surface?, terminal?, lang? }`，调用 `openHistorySession()`（复用与网页端一致的安全过滤）。
  - `history.tools.start` / `history.tools.cancel`：启动或取消异步工具输出扫描，复用 `src/core/history.ts` 的扫描逻辑，流式推回进度与命中。
  - `history.index.clear`：清空并触发重建 History Index。
  - `orca.chats` / `orca.target` / `orca.autoTag` / `orca.tag`：替代原来每次冷启的 `sideby orca ...` CLI 调用。
  - `sessions.restart` / `sessions.send`：复用 `restartSession()` 与 `sendMessage()`（纯文本）。
  - `panel.ensureUrl`：调用 `startBackgroundPanel()` 确保本地 `sideby` 网页服务可用并返回 `http://127.0.0.1:<port>/#sessions`（若设置了 `SIDEBY_PANEL_URL` 环境变量且为合法 `http://*.localhost` / `http://127.0.0.1` 地址，优先返回配置地址，方便门户用户自定义，不硬编码私人端口）。
- **资源与生命周期保护**：
  - 单 worker 只持 1 条桥接进程，异常退出后按指数退避（最大 3 次）惰性拉起；
  - 工具输出扫描同一时刻仅允许 1 个活跃任务，新任务自动取消旧任务；
  - 进程收到 `SIGTERM` / `SIGINT` 或 `stdin` 触发 `end`/`close` 时，调用 `closeHistory(rt)` 干净退出；
  - 所有返回在 `orca-bridge` 与 `worker.mjs` 双重遵循字段白名单：绝不输出凭据、`proxy.env`、token；`worker.mjs` 再剥离 `transcript` 路径、PID、`orcaSessionId` 和原始 `orcaTerminal` 句柄后才发给 HTML 面板。

### 4.3 面板与 Worker 请求契约（`window.orca.plugin.request`）

在现有 `sessions.*` / `history.*` / `orca.*` 方法上平滑扩展（单次响应受限于 Orca 1 MiB 上限，全部严格控制字段体量）：

| 方法 | 方向与用途 | 关键返回/保护 |
| --- | --- | --- |
| `bootstrap` | 面板首次加载一次取齐：实时会话、当前工作区名、家族与账号选项、Antigravity 选号状态、上次轻量状态 | 首屏零闪烁，无需连发 4 个请求 |
| `sessions.list` / `sessions.refresh` | 获取/刷新实时会话快照 | 后台 30 s 轮询与事件驱动推 `sessions.updated` |
| `sessions.open` / `sessions.copy` / `sessions.restart` / `sessions.send` | 切 Tab/工作区、复制参考、重启空闲会话、发纯文本消息 | 发送复用 store-first 机制，不绕过 Orca 发送方校验 |
| `history.list` | 分页查询历史（空词直出 + 搜索 + 全量筛选 + 分组 + `collapsed`） | 默认 `limit: 40`，每条 `snippet ≤ 240` 字符，不持久化 |
| `history.projects` | 获取项目列表、计数与 `project-groups` 分类 | 供三栏侧栏与项目筛选器复用 |
| `history.show` | 读取单条对话（最新 200 条 + `before` 游标） | 单条消息上限裁剪避免超 1 MiB 帧上限，纯内存不落盘 |
| `history.open` / `history.resume` / `history.copy` | 切到 Orca、恢复到新终端或 Chat、复制参考或继续命令 | 保留 120 s 防重入与运行中双开保护；失败时才返回 `continueCommand` |
| `history.tools.start` / `history.tools.cancel` | 启动/取消异步工具输出扫描 | 进度经 `panels.post('history.tools', ...)` 增量推送 |
| `history.index.clear` | 清空并重建索引 | 带确认防误点 |
| `orca.setTarget` / `orca.setAutoTag` / `orca.tagChat` | Antigravity 选号、自动打标与单条打标 | 行为与现版 100% 一致 |
| `panel.openFull` | 在 Orca 内置浏览器打开本地 `sideby` 完整 `#sessions` 页面 | 优先 `orca tab create --url <url>`，不可用时返回 URL 交由面板 `orca.shell.openExternal`（仅响应用户点击） |

### 4.4 与网页版 `#sessions` 的共享复用方案

避免维护两份不同步的前端纯逻辑：

1. 将 `src/panel/page-logic.ts` 中的历史/Markdown/排序纯函数子集（`highlightParts`, `mdBlocks`, `mdInline`, `foldToolCalls`, `historyWhen`, `historyWhenNext`, `historyEmpty`, `histFilters`, `categoryOrder`, `steadyOrder`, `sessionLabelParts`）与 `src/families/logos.ts` 的 SVG 路径表抽离或通过轻量脚本 `scripts/build-orca-panel.ts`（接入 `pnpm build`）编译为零依赖自包含产物 `mods/orca/panel/shared.js` 与 `mods/orca/panel/app.js`。
2. `mods/orca/panel/` 目录结构：
   - `mods/orca/panel/index.html`：极简外壳，加载 `./style.css` 与 `<script type="module" src="./app.js">`，不含外链，兼容桌面隔离帧与 `orca serve`。
   - `mods/orca/panel/style.css`：全量基于 `--orca-*` 变量与容器查询的样式表（明暗双主题 + `prefers-reduced-motion` + 三档响应式）。
   - `mods/orca/panel/src/`：TypeScript 源码（`app.ts`, `state.ts`, `list.ts`, `reader.ts`, `picker.ts`, `i18n.ts`），经 `tsconfig.orca-panel.json` 类型检查并输出纯 ES 模块到 `mods/orca/panel/`。
3. `package.json` 的 `files` 白名单替换 `mods/orca/src/panel.tsx` 为 `mods/orca/panel/`（仅包含编译产物 `index.html`, `style.css`, `*.js`，不含 `.ts` 源码，继续满足 `npm pack --dry-run` 门禁）。
4. `pnpm check` 增加对 `tsconfig.orca-panel.json` 类型检查与 `mods/orca` 产物同步校验，避免改了 `page-logic.ts` 忘记同步。

---

## 5. 分阶段实施计划与验收标准

### 阶段 1：正式文档与契约落地
- 更新 `docs/specs/2026-10-05-sideby-v0.1-design.md` 新增 §3.59。
- 新增 `docs/adr/0129-orca-sessions-html-panel-and-warm-bridge.md`。
- 更新 `docs/agents/map.md` 与 `src/cli/skill-coverage.test.ts`（`INTERNAL` 登记 `orca-bridge`）。

### 阶段 2：常驻桥接层 `sideby orca-bridge`
- 实现 `src/core/orca-bridge.ts` 及 `src/cli/main.ts` 入口。
- 复用 `createRuntime()`、`searchHistory()`、`historyProjects()`、`historyShow()`、`openHistorySession()`、`searchToolOutput()`、`liveSessions()`、`startBackgroundPanel()`。
- 编写单元测试 `src/core/orca-bridge.test.ts`：覆盖 NDJSON 协议、并发取消、`collapsed` 跳过、stdin EOF 自动退出、敏感字段过滤。
- **验收**：单次热查询 `< 50 ms`（对比冷启 ~750 ms），退出无残留子进程。

### 阶段 3：Worker 升级与自动降级
- 升级 `mods/orca/src/worker.mjs`：接入 `orca-bridge` 惰性拉起与断线重建、实现新 `panels.handle` 路由、保留全部旧状态栏与工作区逻辑、旧版 CLI 自动降级。
- 扩展 `mods/orca/src/worker.test.mjs`：覆盖桥接正常、桥接崩溃重试、旧 CLI 降级、1 MiB 负载裁剪、隐私白名单断言。
- **验收**：`orca plugin test mods/orca --json` 全绿。

### 阶段 4：HTML 面板实现与打包接入
- 实现 `mods/orca/panel/`（列表、筛选、分组折叠、Antigravity 选号胶囊、原地阅读器、三档响应式、键盘流、双语文案随 `window.orca.locale` 切换）。
- 接入 `pnpm build`、`tsconfig.orca-panel.json`、`package.json` `files` 与 `mods/orca/orca-plugin.json`（`engines.orca: ">=1.4.291"`, `ui: "html"`, `whenHidden: "keep"`）。
- 更新 `mods/orca/README.md`、`skills/sideby/references/sessions.md`、`README.md` / `README.zh-CN.md`。
- **验收**：
  - `orca plugin validate mods/orca --json` 与 `orca plugin check mods/orca --json` 全绿；
  - `pnpm check && pnpm build && npm pack --dry-run` 全绿；
  - `pnpm local` 并在真实 Orca 内用 `orca plugin dev load` / `orca plugin shot` 采集改前/改后对比图（窄栏浅/深、宽栏双栏、阅读器、空态/出错态），验证零跳动、零闪烁、点开秒开、Open/Resume/Chat 全部打通。

---

## 6. 风险与刻意不做

- **风险 1（首次升级需复审）**：`engines.orca` 升级到 `>=1.4.291` 且清单面板入口变更，已安装用户升级时会看到 Orca 明确提示执行一次 `orca plugin update local.sideby-sessions --approve <fingerprint>`；ADR-0119 的自动刷新机制已内置该提示，不会静默失败。
- **风险 2（超长对话体积）**：极长单条消息可能逼近 `plugin.request` 的 1 MiB 返回上限；桥接层在返回 `history.show` 时对超出总预算的早期消息自动收紧条数并给出更早游标 `before`，确保永不触发帧超限失败。
- **刻意不做**：
  - 不使用 `customEditors` 伪文件强占主区（会污染用户目录并露出 `Source` 切页），待 Orca 上游主区非文件 Tab 能力正式发布后再接入；
  - 不在侧边栏内做带截图上传的重型跨会话发送表单（纯文本快捷发送足够覆盖高频需求，带图发送经右上角「全屏打开」交由网页面板）；
  - 不新增任何插件权限（不申请 `terminal:write`、`files` 等额外能力）。
