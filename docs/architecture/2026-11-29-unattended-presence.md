> 目标设计快照，写于 2026-11-29，不随代码更新；与代码冲突时以代码为准，并报告不一致。

# 无人值守在场感知与三态反馈设计

## 组件表

| 名称 | 类型 | 职责 | 代码路径 |
| --- | --- | --- | --- |
| Desktop Presence Probe | 叶子核心模块 | 免授权读取 macOS 本地图形会话锁屏与键鼠空闲（并行 `ioreg`，hook 20 ms 超时，UI 5 s 内存缓存），区分远程/沙箱阻止与本地采样异常，支持依赖注入测试 | `src/core/desktop-presence.ts`（拟新增） |
| Unattended Policy & State | 叶子核心模块 | 统一计算无人值守授权规则（`schedule`、`askWhileHere`、`whenAway`、手动开关与跨时段 `pause` 覆盖）、生效态（`asking` / `paused` / `unattended`）及旧时间表兼容口径 | `src/core/unattended-state.ts`, `src/core/config.ts` |
| Attended Session & Effective Check | 叶子核心模块 | 校验 Claude `UserPromptSubmit` 人类输入来源、在锁屏期间挂起 30 分钟单会话例外并在解锁后恢复，向 Hook 暴露统一的 `sessionUnattended()` 判定 | `src/core/unattended-attended.ts` |
| Unattended Hook | 内部 Hook 入口 | 在 `claude`/`codex`/`agy` 的决策点执行 20 ms 内单次桌面采样与策略判断；对确认在场放行，对离开或手动/会话开启立即拒绝并记录 Pending Decision | `src/unattended/hook.ts` |
| Answer Wait | 叶子核心模块 | 在提问或确认框等待期间每 3 秒轮询会话记录与桌面锁定状态；若政策授权且连续确认锁屏满 60 秒（睡眠跨跃重置）则提前放行，闲置但不锁屏仍守原等待期 | `src/core/unattended-wait.ts` |
| Progress Hook | 内部 Hook 入口 | 复用 `sessionUnattended()`：用户在电脑前照常提醒后台任务进度，锁屏或离开生效后自动静默以节省 Quota | `src/progress/hook.ts` |
| Menubar Fast Snapshot & JXA | 状态栏进程与视图 | 菜单打开时在 `main.ts` 直接分流至只读快路径绕过 Runtime、插件事件和状态清理，按序号丢弃过期回报并原位刷新三态行与主操作 | `src/cli/main.ts`, `src/menubar/unattended-fast.ts`, `src/menubar/snapshot.ts`, `src/menubar/script.ts` |
| Panel Unattended UI & CLI | 界面与命令层 | 提供 `ask-while-here`/`when-away`/`pause` 命令及 `schemaVersion: 1` 增量 JSON，在 `override.lock` 串行化写入，并在 Panel 展示三态徽标、规则来源、开关布局和撤销提示 | `src/core/unattended.ts`, `src/panel/handler.ts`, `src/panel/page-script.ts`, `src/panel/i18n.ts` |

## 关系表

| 起点 | 终点 | 动作 | 协议或数据 |
| --- | --- | --- | --- |
| `Desktop Presence Probe` | `macOS IOHIDSystem / Root` | 并行文本只读查询本机桌面锁屏、`IOConsoleUsers` 控制台归属与键鼠空闲时长（SSH/WSL/未登录/异 UID 不执行，沙箱拒绝归为 `probe-blocked`） | `/usr/sbin/ioreg -n Root -d 1 -w 0` 与 `-c IOHIDSystem -d 4 -S`（hook 共用 20 ms 截止时间） |
| `Desktop Presence Probe` | `Unattended Policy & State` | 注入桌面在场三态（`here \| away \| unknown`）与原因码（`active \| locked \| idle \| not-local \| probe-blocked \| probe-failed`） | 内存结构 `DesktopPresence` |
| `Unattended Policy & State` | `Unattended Hook` | 结合 `askWhileHere`、`whenAway`、时间表、`override.json` 与桌面在场状态计算当次生效行为 | `asking` / `paused` / `unattended` + 原因与恢复时间 |
| `Desktop Presence Probe` | `Attended Session & Effective Check` | 确认本机锁屏时挂起 30 分钟单会话例外（不删文件），解锁后恢复原到期时间 | `<state>/unattended/attended/<hash>.json` + `locked` 状态 |
| `Attended Session & Effective Check` | `Progress Hook` | 提供统一在场与策略汇总判定，决定后台长任务是否发送进度提醒 | `sessionUnattended()` 返回 `{ on, state, attended? }` |
| `Desktop Presence Probe` | `Answer Wait` | 在等待轮询中提供持续锁屏计时，连续确认锁屏满 60 秒且策略仍授权时提前终止等待 | `PermissionRequest` deny / `StopWait` stderr exit 2 |
| `Menubar JXA` | `Menubar Fast Snapshot` | 菜单展开（`menuWillOpen:`）时异步拉取最新状态与待决定条数，跳过 Runtime 加载与 `unattended.ended` | `sideby menubar snapshot --cached --unattended-only --json` |
| `Panel Unattended UI & CLI` | `Menubar JXA` | 配置变更（开关、暂停、手动开启或标为已处理）后立即发送重绘通知 | `nudgeMenubar()` → macOS 分布式通知 `dev.sideby.menubar.reload` |
