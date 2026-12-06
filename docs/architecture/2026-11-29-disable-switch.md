目标设计快照，写于 2026-11-29，不随代码更新；与代码冲突时以代码为准，并报告不一致

## 组件表

| 名称 | 类型 | 职责 | 代码路径 |
| --- | --- | --- | --- |
| config.disabled 模式 | 配置 Schema 与读写 | 校验、去重并原子写入 `disabled.families`、`disabled.accounts` 与 `disabled.keep` | `src/core/config.ts` |
| 停用判定模块 | 核心纯逻辑 | 提供 `isFamilyDisabled`、`isAccountDisabled` 与带恢复指引的 `disabledLaunchError`（按家族停用仅停订阅，API 账号自动放行） | `src/core/disabled.ts` |
| Runtime 拦截层 | 运行时协调 | 拦截配额抓取、接力选号、`familyPick`、`prepareLaunch`、`resumeLaunch` 与默认 `doctor` | `src/runtime.ts` |
| AI Task 与桌面网关 | 运行时入口 | 从 `pickTaskAccount` / `taskChoices` 剔除停用账号，在 `openDesktopApp` 拦停禁用账号 | `src/core/ask.ts`、`src/core/task-spec.ts`、`src/core/desktop-app.ts` |
| CLI 与 MenuBar 展示 | 命令行与状态栏 | 提供 `disable` / `enable` 子命令、`list` 摘要过滤，以及从状态栏剔除停用账号 | `src/cli/main.ts`、`src/cli/commands.ts`、`src/core/cli-commands.ts`、`src/cli/json-schemas.ts` |
| Panel 面板交互 | Web 服务与前端 | 暴露 `/api/disabled` 路由，渲染顶栏快速恢复条与账号菜单停用/启用操作 | `src/panel/handler.ts`、`src/panel/page-script.ts`、`src/panel/i18n.ts` |

## 关系表

| 起点 | 终点 | 动作 | 协议或数据 |
| --- | --- | --- | --- |
| CLI `disable` / `enable` | `config.disabled` | 原子更新家族、账号及 `keep` 例外集合 | JSON 读写（`editConfigDisabled`） |
| Panel `/api/disabled` | Runtime `setDisabled` | 校验目标并写入配置，清空读缓存并通知前端刷新 | HTTP POST JSON + SSE 变更通知 |
| Runtime `ownQuota` / `handoff` / `familyPick` | 停用判定模块 | 查询 `isAccountDisabled` 跳过配额拉取并排除出选号池 | 内存配置对象 + `UnavailableReason: not-enabled` |
| Runtime `prepareLaunch` / `openDesktopApp` | 停用判定模块 | 拦截启动并返回带 `sideby enable` 命令的错误 | `UserError`（`code: 'disabled'`） |
| `taskChoices` / `menubarFamilies` | 停用判定模块 | 过滤停用订阅账号，API 账号（`proxy.env`）与 `keep` 例外保持可用 | 内存过滤，输出 `schemaVersion: 1` |
| `history.syncHistory` | `families` / `accounts()` | 继续枚举已停用家族与账号，保留历史索引与全文搜索 | `node:sqlite` 只读同步，不受停用影响 |
