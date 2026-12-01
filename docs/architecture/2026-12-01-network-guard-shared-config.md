目标设计快照，写于 2026-12-01，不随代码更新；与代码冲突时以代码为准，并报告不一致

对应 ADR：`docs/adr/0099-network-guard-config-moves-to-a-shared-file.md`。

## 组件表

| 名称 | 类型 | 职责 | 代码路径 |
| --- | --- | --- | --- |
| network-portal/egress | 依赖包入口 | trace 请求、判断、缓存、重试、双语文案、共享配置读写、跳过标记常量 | network-portal `src/egress.ts` |
| Network Guard 编排 | 核心模块 | 账号到 trace 地址的对应、Launch 前检查、hook 注入、每次 Launch 设跳过标记 | `src/core/network.ts` |
| network-hook | hook 入口 | sideby 会话内检查与 Held | `src/network/hook.ts` |
| 配置迁移 | 核心模块 | 首次写入或检查时把旧 `network` 字段写成共享文件，写标记 `<state>/network/config-migrated` 后不再迁移；只读路径不写文件 | `src/core/egress.ts`（叶子模块，`network-hook` 也调用） |
| Panel 网络页 | Web 服务与前端 | 开关、改允许国家和出口 IP，显示当前出口 IP，写共享文件 | `src/panel/handler.ts`、`src/panel/page-script.ts` |
| 出口 IP 查询 | 核心模块 | 同时问两个 trace 地址拿当前出口 IP 原文，供 `ip lock` 和面板“加入当前 IP” | `src/core/network.ts` 的 `networkExits` |
| 共享配置 | 文件 | `{ version, guard, allow, allowIp? }` | `~/.config/network-guard/config.json` |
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
| Panel 网络页 | 共享配置 | 开关、改允许国家；出口 IP 只发增删（`allowIpAdd`、`allowIpRemove`、`allowIpLock`），服务端在当前文件上合并 | 本地 API `/api/network/settings` |
| Panel 网络页 | 出口 IP 查询 | 对话框打开或点“重新检查”时查当前 IP | 本地 API `/api/network/ip` |
| 出口 IP 查询 | 厂商 trace | 两个地址各问一次，结果写入共享缓存（只存哈希） | HTTPS GET，IP 原文只返回给调用方 |
| network-portal/egress | 共享配置 | 读开关、允许国家和 `allowIp` | JSON 文件 |
| network-portal/egress | 共享缓存 | 读写 60 秒结果 | JSON 文件 |
| network-portal/egress | 厂商 trace | 经宿主代理请求 | HTTPS GET，只留 `loc` 与 IP 的 SHA-256 |

## 出口 IP 限制（2026-12-01 补充，ADR-0099 修订）

共享配置多一个可选键 `allowIp: string[]`，`version` 不变。开关开着时，国家在 `allow` 里、并且 `allowIp` 为空或出口 IP 在其中才放行；开着时 `allowIp` 不合法，整个文件读作 `unreadable`，Launch 拒绝。IP 原文只出现在三处：共享配置、`sideby network ip`（含 `lock` 的输出）和面板对话框；缓存仍只存哈希，拦截提示、会话环境和 AI 任务 facts 都不带 IP。“当前 IP”由 `networkExits` 同时问 `api.anthropic.com` 和 `chatgpt.com` 得到，两个节点不同时都加。hook 读不了共享配置（含文件夹 `EACCES`）时按“查不出”拦下，不再退回启动时的国家列表，会话环境里不放 IP。CLI 的 `ip add|remove|clear|lock` 和面板都经 `setNetwork` 写入增删：先比较再写，冲突时在重读的列表上重算；`allowIp` 只在变了时写；最多 20 个，超过时只允许删除；开关关着时有坏值就拒绝打开；坏值可以用 `ip remove <原值>` 或 `ip clear` 修好。coco-skills Plugin 照旧把 sideby 会话交给 sideby。
