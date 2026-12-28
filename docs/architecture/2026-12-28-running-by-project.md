目标设计快照，写于 2026-12-28，不随代码更新；与代码冲突时以代码为准，并报告不一致

决定见 ADR-0154，行为见 spec §3.68。

## 组件

| 名称 | 类型 | 职责 | 代码路径 |
|---|---|---|---|
| Project 归属 | 核心函数 | 一批目录各属于哪个 Project、显示什么名字、是不是 Orca bot 的目录 | `src/core/history-project.ts`（`projectsOf`、`withProjects`、`orcaBotOf`） |
| 分组规则 | 纯函数 | 分组、顺序、计数、默认展开哪些，以及组名和状态用词 | `src/panel/page-logic.ts`（`projectGroups`、`groupWords`） |
| 插件共用代码 | 生成的文件 | 把分组规则带进 Orca 插件的页面 | `scripts/build-orca-panel.ts` 生成 `mods/orca/panel/shared.js` |
| 桥接 | 常驻子进程 | 回答插件 worker 的 `sessions.projects` | `src/core/orca-bridge.ts` |
| 插件 worker | Orca 插件进程 | 合并 sideby 的会话和 Orca 里休眠的 Chat，给每行标 Project 和 bot | `mods/orca/src/worker.mjs`（`projectLookup`） |
| 插件面板 | HTML 页面 | 画组头和行，记住折叠和分组方式 | `mods/orca/panel/app.js`（`projectNodes`） |
| 网页面板 | HTML 页面 | 同样的分组，多一套行内按钮 | `src/panel/client/main.ts`（`renderSessionsPage`）、`src/panel/handler.ts` |
| 命令行 | CLI | `sideby sessions --group project`，文字和 `--json` | `src/cli/commands.ts` |

## 关系

| 起点 | 终点 | 动作 | 数据 |
|---|---|---|---|
| 会话历史 | Project 归属 | 用同一个解析器认仓库 | 目录 → 主仓库 |
| 网页面板、命令行 | Project 归属 | 给正在运行的会话标归属 | `project`、`projectName`、`bot` |
| 插件 worker | 桥接 | 目录集合变了才问，失败 30 秒后再问 | NDJSON，`sessions.projects { folders }` |
| 桥接 | Project 归属 | 一次问完所有目录 | 目录列表 |
| Orca `workspace.list` | 插件 worker | 给出改过的项目名；没有回答时代替归属 | `project`、`projectId`、`path` |
| 插件 worker | 插件面板 | 推送快照 | 会话行和当前项目 |
| 插件面板、网页面板、命令行 | 分组规则 | 传会话和屏幕上已有的顺序，拿回分好的组 | `ProjectGroup[]` |
