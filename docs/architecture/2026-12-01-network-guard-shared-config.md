目标设计快照，写于 2026-12-01，不随代码更新；与代码冲突时以代码为准，并报告不一致

对应 ADR：`docs/adr/0099-network-guard-config-moves-to-a-shared-file.md`。

## 组件表

| 名称 | 类型 | 职责 | 代码路径 |
| --- | --- | --- | --- |
| network-portal/egress | 依赖包入口 | trace 请求、判断、缓存、重试、双语文案、共享配置读写、跳过标记常量 | network-portal `src/egress.ts` |
| Network Guard 编排 | 核心模块 | 账号到 trace 地址的对应、Launch 前检查、hook 注入、每次 Launch 设跳过标记 | `src/core/network.ts` |
| network-hook | hook 入口 | sideby 会话内检查与 Held | `src/network/hook.ts` |
| 配置迁移 | 核心模块 | 首次写入或检查时把旧 `network` 字段写成共享文件，写标记 `<state>/network/config-migrated` 后不再迁移；只读路径不写文件 | `src/core/egress.ts`（叶子模块，`network-hook` 也调用） |
| Panel 网络页 | Web 服务与前端 | 开关、改允许国家，写共享文件 | `src/panel/handler.ts`、`src/panel/page-script.ts` |
| 共享配置 | 文件 | `{ version, guard, allow }` | `~/.config/network-guard/config.json` |
| 共享缓存 | 目录 | trace 结果，sideby 与 coco-skills Plugin 共用 | `~/.cache/network-guard/` |
| coco-skills network-guard Plugin | 外部 Hook Plugin | 非 sideby 会话里的检查 | coco-skills `plugins/network-guard/` |

## 关系表

| 起点 | 终点 | 动作 | 协议或数据 |
| --- | --- | --- | --- |
| Network Guard 编排 | network-portal/egress | Launch 前判断出口 | 函数调用 |
| network-hook | network-portal/egress | 会话内判断出口 | 函数调用 |
| Network Guard 编排 | 宿主环境 | 每次 Launch 设跳过标记 | `NETWORK_GUARD_DECIDED_BY=sideby:<pid>`，插件用 `decidedBySideby` 核对最近 Host 的父进程 |
| coco-skills Plugin | 宿主环境 | 看到跳过标记就放行 | 环境变量 |
| 配置迁移 | sideby config | 读旧 `network` 字段 | JSON 文件 |
| 配置迁移 | 共享配置 | 没有标记且共享文件不存在时写出 | JSON 文件，原子写 |
| 配置迁移 | 迁移标记 | 迁移后或已有共享文件时写一次 | `<state>/network/config-migrated`，时间戳，原子写 |
| Panel 网络页 | 共享配置 | 开关、改允许国家 | 本地 API |
| network-portal/egress | 共享配置 | 读开关与允许国家 | JSON 文件 |
| network-portal/egress | 共享缓存 | 读写 60 秒结果 | JSON 文件 |
| network-portal/egress | 厂商 trace | 经宿主代理请求 | HTTPS GET，只留 `loc` 与 IP 的 SHA-256 |
