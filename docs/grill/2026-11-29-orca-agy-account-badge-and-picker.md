# Grill: orca-agy-account-badge-and-picker

- Date: 2026-11-29
- Pairing: Interviewer Antigravity (agy), Proxy Codex (fallback from Claude: HTTP 403 verification_required), Red-team Grok
- Rounds: 4; stopped because frontier empty (with red-team re-answer round 4)
- Duration: 约 24 分钟
- Status: proposed (no decision here has been implemented)

## Plan

当前看不出来允许的是 agy00x ，要加一个标识，另外就是你看看 orca 里面我要用chat 怎么选择 agy00x ，自我迭代一轮

/grill-autopilot [Image #1] 

给我最好的用户体验

## Decisions

| ID | Question | Decision | Status | Reversibility | Evidence |
| --- | --- | --- | --- | --- | --- |
| Q1 | 领域边界与 Orca 原生账号切换器冲突 | `Orca Chat Target` 是新 Chat 的默认账号，可选自动或固定账号。`Sticky Chat Binding` 是已有 Chat 的账号归属，休眠和重启后继续生效。两者写入 `CONTEXT.md`。 | Decided | easy | `CONTEXT.md`; `docs/adr/0090-antigravity-cli-multi-account-through-app-data-dir.md`; Orca CLI spec `account.js` |
| Q2 | Orca Chat 启动拦截架构 | 改用需确认启用的 sideby PATH shim。首版通过 Orca 的 Antigravity 专用 PATH 接入，保留原有 PATH 顺序，真实 `agy` 留在原位。普通调用和无 Chat 标记的探测直接 `exec` 真实程序。只有 `ORCA_STRUCTURED_SESSION=1`、有效 Chat ID 和 `acp` 同时成立才开始选号。标记存在但 ID 无效时，报错停止。 | Decided | easy | Orca runtime chunks (`bot-launch-tools`, `acp-structured-launch-resolution`, `antigravity-chat-route`) |
| Q3 | 分层显示 `agy00x` 标识（默认品味） | 存活和休眠的 Chat 行默认显示醒目的账号徽标，例如 `agy002`。状态栏显示「此工作区」的账号汇总，并单独标明「新 Chat 默认」。没有可靠归属时显示「账号未确认」。`[agy002]` 标签页前缀默认关闭，首版仅提供用户主动触发的单次改名。 | Assumption | easy | `docs/adr/0088-antigravity-live-sessions-label-and-orca-delivery.md`; Orca Host API `orca-host.d.ts`; `mods/orca/src/panel.tsx`; Orca CLI spec `chat.js` |
| Q4 | 选号策略、并发与失败行为 | 保留终端 `ag` 的 §3.13 契约。无额度数据时，优先启动可用的 `agy:main`。Orca 只为已确认是新建且无绑定的 Chat 执行 `auto`，按 `agy.pickGroup` 用缓存额度和本地 Pick Records 排名。没有额度缓存时同样优先用可用的 `agy:main`，主账号不可用时从其他合格账号里选。缓存缺失或已过重置时间都不算耗尽。 | Decided | costly | `docs/specs/2026-10-05-sideby-v0.1-design.md`; `docs/adr/0091-antigravity-cli-pick-commands-and-resume-routing.md`; `src/runtime.ts`; `src/families/agy/index.ts` |
| Q5 | 新手体验、插件整合与四端对齐 | 只升级 `local.sideby-sessions`。侧栏顶部放「新 Chat 默认账号」和「新建 Chat」，账号菜单另有「仅本次用 agy002」。额度显示用缓存，刷新保留焦点和菜单状态，过渡为 120–200 ms，减少动态效果时关闭过渡。设置未生效时就地提供启用入口。命令面板能打开同一个选择器后，再启用两个快捷命令。 | Decided | easy | `mods/orca/orca-plugin.json`; `AGENTS.md`; `src/core/shell-init.ts`; `src/families/agy/index.ts` |
| Q6 | 安全不变量与 shim 故障保护 | 普通 `agy` 调用直接 `exec` 已验证的真实程序。受 sideby 管理的 ACP 启动验证结构化标记、Chat ID 和 `acp` 参数，并设 `SIDEBY_AGY_SHIM_ACTIVE` 防递归。sideby 缺失、超时或绑定失败时，启动器通过 stderr 提示修复，保留绑定。启用及撤销只经 Orca 支持的设置入口，先预览，并核对原值。仍可恢复的已绑定 Chat 必须纳入撤销检查。 | Decided | easy | `src/core/orca-chat-bindings.ts`; `src/panel/handler.ts`; `src/core/live-sessions.ts`; `docs/adr/0088-antigravity-live-sessions-label-and-orca-delivery.md` |
| Q7 | 无 `--session-id` 时的一次性「用 agy00x 新建 Chat」 | 选 **B**。首版提供「新 Chat 默认账号」和 Orca 原生 `+ New Chat`。一次性指定账号等到公开接口能传入预留 Chat ID，或能把等价的请求标识交给 ACP。 | Decided | easy | Orca CLI spec `agent-launch.js`; Orca Host API `orca-host.d.ts` |
| Q8 | 休眠 Chat、状态栏与手动加前缀精确契约 | worker 批量查询 Orca 当前返回的休眠 Chat，只取所需的账号标签和绑定状态。通用 `sideby sessions --json` 保持原样。面板收到徽标、状态和不含 Orca ID 的行键。状态栏用两项显示「此工作区」和「新 Chat 默认」。只有一个账号且 shim 关闭时隐藏后者。手动标签只改已确认归属且已有标题的 Chat，相同前缀直接返回，其他已识别的账号前缀替换一次。 | Decided | easy | `mods/orca/src/worker.mjs`; `src/cli/commands.ts`; Orca Host API `orca-host.d.ts`; Orca CLI spec `chat.js` |
| Q9 | 粘性绑定存储加固与降级安全 | 将权威绑定存到独立的 `orca-chat/accounts-v2/`，按 Chat ID 分片。启用时只读导入 `accounts.json`，之后以 v2 为准。兼容性检查放在 shim 入口，`pnpm local --off` 切到旧版时，提示换回支持 v2 的版本来恢复 Chat。近期索引可以按时间淘汰。长期不活跃的绑定保留最小账号记录，因为 Orca 列表缺席无法证明 Chat 已永久删除。有可靠的账号代际信息时，用它识别同名重建。 | Decided | costly | `src/core/orca-chat-bindings.ts`; Orca CLI spec `agent-conversations.js`; `src/cli/commands.ts`; `docs/adr/0024-local-build-replaces-the-global-sideby.md` |
| Q10 | CLI 命令空间、预览确认与 doctor 检查 | 首版发布 `sideby orca status\|setup\|teardown\|target\|tag`，`chat` 随 Q7 延后。全部支持 `--json` 和 `schemaVersion: 1`，并同步 Panel 与 Skill。`target` 无参数只读。`setup`、`teardown`、写入 `target` 和 `tag <chat>` 都先预览并退出 10，再由 `--yes` 确认。`tag` 接受唯一 Chat 引用。 | Decided | easy | `docs/adr/0036-shell-init-setup-writes-one-line-to-the-shell-rc.md`; `src/cli/commands.ts`; `AGENTS.md` |
| Q11 | 免手贴配置的自动化 PATH 接入方式 | 选 **A**。`sideby orca setup` 预览安装路径、实际 profile 文件和新增 PATH 段，退出 10。用户确认后安装 shim，并原子写入一段可撤销的配置。zsh 尊重 `ZDOTDIR`。bash 沿用它实际读取的登录文件，避免新建 `.bash_profile` 后跳过已有 `.profile`。撤销只移除原样匹配的新增字节，保留用户后续编辑。 | Decided | easy | Orca Host API `orca-host.d.ts`; `docs/adr/0036-shell-init-setup-writes-one-line-to-the-shell-rc.md`; `docs/agents/host-directories.md` |
| Q12 | `agy:main` 登出时 Orca 就绪探测边界 | 无 Chat 标记的探测直接 `exec` 真实 `agy`，原样传递参数和环境。默认配置下由 `agy:main` 应答。存在额外账号且 Orca 明确报告主账号未登录时，在 `status`、`doctor` 和侧栏提示「Orca 需要先验证主账号。请登录 `agy:main`，然后重试新建 Chat。」 | Decided | easy | Orca runtime (`antigravity-chat-route`); `src/families/agy/index.ts` |
| Q13 | Worker 批量查询接口与双语文案规范 | 用 `sideby orca chats --ids-stdin --json`。worker 从标准输入传 `{"ids":[...]}`，每批最多 100 个。返回 `schemaVersion: 1`、按请求顺序排列的 `bindings` 和 `target`。每条绑定含 `status`，有可信记录时带 `account`、`accountLabel`。状态沿用 Q9 的五种。`target` 含 `mode`，并在有数据时带 `account`、`resolvedAccount`、`resolvedLabel`。`shimActive` 和 `orcaManagedConflict` 用 `true`、`false` 或 `null`，`null` 表示未确认。 | Decided | easy | `src/core/orca-chat.ts`; `mods/orca/src/worker.mjs` |

Status is one of `Decided`, `Assumption` (a default the user may overturn) or `Escalation` (held for the user).

## Reasons

### Q1 — 领域边界与 Orca 原生账号切换器冲突

- Reason: 账号隔离沿用 ADR-0090，凭据由 `agy` 自己处理。检测到 Orca 配置了托管账号时，选择器旁提示两套入口各管什么。若托管账号正在接管启动，暂停启用 sideby 路由，并引导用户在 Orca 里处理。
- Revisit if: Orca 提供正式接口，能在单个 Chat 上指定独立的 Antigravity 数据目录，并保证恢复时沿用。

### Q2 — Orca Chat 启动拦截架构

- Reason: Orca 1.4.282 的安装包确认 Antigravity ACP 跳过 `Command`，并从专用环境的 PATH 查找 `agy`。专用 PATH 把影响限制在这个代理，启动器里的递归保护也无需改动用户的 shell 配置。
- Revisit if: Orca GUI 的实际启动绕过 shim，或主账号登出时，就绪探测挡住了已登录的 `agy002`。这两项仍是 `UNVERIFIED`。各 shell 和 Windows 的启动行为也需分别验证。

### Q3 — 分层显示 `agy00x` 标识

- Reason: `agy acp` 不渲染终端状态行，Orca Host API 也未提供当前 Chat 的焦点。现有侧栏把存活账号放在次要文字里，休眠行只显示 `agy`。`orca chat rename` 会同步改动历史和配对手机，且与自动命名的交互仍是 `UNVERIFIED`。账号标识全部由 UI 渲染，零提示词开销。
- Revisit if: Orca 支持独立于标题的 Chat 徽标。届时把徽标默认放到标签页和聊天页内。

### Q4 — 选号策略、并发与失败行为

- Reason: ACP 的 stdin 专供协议，启动器原样转交，不在里面询问账号，也不在启动时跑 `/usage`。已有绑定优先于新 Chat 默认值。固定或绑定账号被禁用、确认登出、过期或移除时，通过 stderr 和侧栏给出恢复动作。自动模式仅在没有合格账号，或合格账号的有效缓存都显示耗尽时拒绝启动。单凭 `agy:main` 的登录状态是 `unknown` 不拦截。
- Revisit if: Orca 无法可靠区分新建与恢复。这个判据仍是 `UNVERIFIED`，届时无绑定只能显示「账号未确认」，不能触发自动选号。
- Red-team: overturn: 缺额度就要求当场选账号，会占住 Orca ACP 的 stdin；主账号登录恒为 unknown，这也会改掉普通 `ag` 无额度仍回主账号的契约 → re-answered; was: 启用后默认为 `auto`，复用 `agy.pickGroup` 的 Room per Session 排名，默认组是 `Gemini Models`。优先级为已有绑定、精确匹配的一次性选择、新 Chat 默认值。启动 ACP 前原子写入绑定，并保留可恢复 Chat 的记录。禁用、已知登出、已知过期、账号移除、绑定不可读或无可用额度时，显示原因和恢复动作。自动模式缺额度数据时让用户明确选账号。

### Q5 — 新手体验、插件整合与四端对齐

- Reason: 用户在看账号的同一处就能开 Chat。sideby Panel、CLI 和 Skill 共用同一套设置与启用、停用流程。CLI 保持 `--json`、`schemaVersion: 1`，配置变更用退出码 10 预览，确认后可撤销。终端沿用可选 `resumeRouting`，支持 `--conversation`、`--resume`、`-r`，明确指定账号目录时保留原调用。
- Revisit if: Orca 提供公开的选择器或插件面板导航接口，届时让命令面板直接打开同一入口。

### Q6 — 安全不变量与 shim 故障保护

- Reason: 启动器和 worker 只需账号引用与路由状态，凭据由 `agy` 处理。现有 `/api/sessions` 已返回 `pid` 和 `transcript`，部分引用文案也含记录路径。该变更的验收要检查字段和文案，确保这两项及 `orcaSessionId` 留在 worker 或服务端。
- Revisit if: 实机发现 Orca 在启动器失效时自行回退到原生 `agy`，暂停发布接入。用户确认后，把上述约定写入拟议的 `docs/adr/0096-orca-chat-agy-account-badge-and-picker.md`，修订 ADR-0088、ADR-0091，并同步设计规格和现状、改进后架构快照。

### Q7 — 无 `--session-id` 时的一次性「用 agy00x 新建 Chat」

- Reason: 工作区锁只能排队 sideby 自己发出的启动请求。同一工作区里的原生 `+ New Chat` 仍会抢到待领取记录，随后把选错的账号永久写进绑定。缩短 TTL 也无法判断哪次启动属于哪个点击。
- Revisit if: 公开接口能把单次请求与实际 Chat 一一对应，并通过同工作区同时点击、启动超时及重试的验收。

### Q8 — 休眠 Chat、状态栏与手动加前缀精确契约

- Reason: 按需查询能显示休眠账号，也避免把全部历史绑定带进日常命令和 UI。工作区汇总与新 Chat 默认值各有明确含义。手动改名沿用 Orca 原生动作，跳过 `Antigravity Chat` 占位标题。
- Revisit if: Orca 提供公开的插件面板导航接口。届时让「新 Chat 默认」状态项直接打开已有选择器。

### Q9 — 粘性绑定存储加固与降级安全

- Reason: 旧版超过 256 KB 会把绑定读成空表，随后写入可能覆盖整表。分库避开这个问题，也让已经绑定的唤醒直接读取记录，不为更新时间等锁。终端 `sideby resume` 继续按会话文件查找账号。只有首次绑定需要短时等待并重读并发写入的结果，到期仍无可验证记录时才停止这次新建。
- Revisit if: Orca 提供可核验的永久删除记录。届时可清理对应的权威绑定。版本回退后再升级、并发首次绑定和休眠唤醒仍需验收。
- Red-team: overturn: 单文件超过已发布的 256KB 读取上限后，旧 sideby 会把库当成空并覆盖；Orca 1.4.282 的 `agent list` 没有永久删除记录，5000 条只能涨、不能安全回收 → re-answered; was: 所有 ACP 入口统一用 `bindIfAbsent`，在锁内确认并保存账号，成功后才启动。旧记录兼容读取，唤醒时更新 `lastUsedAt`。上限设为 5000，并同步调整文件大小上限。只清理已确认永久删除的 Chat。容量满且无法安全清理时，暂停创建新绑定，已有 Chat 仍可恢复。

### Q10 — CLI 命令空间、预览确认与 doctor 检查

- Reason: `status` 根据 Orca 实际解析到的程序报告启用状态。`doctor` 只读报告 shim 被抢先解析及 Orca 托管账号冲突。启用和撤销只改已确认的 Orca 专用 PATH 值。若停用会让可恢复 Chat 丢失原账号路由，`teardown` 暂停并给出处理入口。
- Revisit if: 当前 Orca 没有受支持的专用环境写入入口。此时 `setup` 引导到 Orca 设置页，并在验证生效前显示「未启用」。

### Q11 — 免手贴配置的自动化 PATH 接入方式

- Reason: Orca 1.4.282 采用登录 shell 的 PATH，插件设置接口仅能写插件自己的设置。复用 ADR-0036 的预览和撤销规则，并在新 ADR 中明确新增的 profile 写入范围。`status` 以 Orca 实际解析结果为准。只有确认 shim 被抢先解析时，`doctor` 才报 PATH 冲突。
- Revisit if: 实机验证发现后续启动文件或 Orca 专用 PATH 覆盖了该段。GUI 重新加载和实际启动仍是 `UNVERIFIED`。首版只对验过的 shell 提供自动配置。

### Q12 — `agy:main` 登出时 Orca 就绪探测边界

- Reason: Orca 自己检查登录并解释探测结果，sideby 对主账号的登录状态默认是 `unknown`。超时、Keychain 锁定和无法读取状态都保留为未知，提示对应问题，不报成已登出。UI 刷新复用已有结果。
- Revisit if: Orca 支持按目标账号做就绪探测，或实机证实主账号登出时，仍能正常用已登录的 `agy002` 新建 Chat。

### Q13 — Worker 批量查询接口与双语文案规范

- Reason: 按序返回可以省掉响应中的原始 Orca ID。worker 只把标签和展示状态传给 UI。自动选号的箭头只在缓存有可用预测时显示。
- Revisit if: 单次批量查询实测影响侧栏首屏。文案定为 `Unconfirmed` / `账号未确认`，`agy001 · 2 chats` / `agy001 · 2 个 Chat`。多账号汇总用 `agy001 + agy002`。默认目标用 `New Chat: Auto → agy002` / `新 Chat：自动 → agy002`，固定时用 `New Chat: agy002` / `新 Chat：agy002`。手动操作用 `Tag tab [agy001]` / `给标签页加 [agy001]`。

## Escalations

### Q6 — 安全不变量与 shim 故障保护（Held: side-effect）

- **Proxy 建议**: 普通 `agy` 调用直接 `exec` 已验证的真实程序。受 sideby 管理的 ACP 启动验证结构化标记、Chat ID 和 `acp` 参数，并设 `SIDEBY_AGY_SHIM_ACTIVE` 防递归。sideby 缺失、超时或绑定失败时，启动器通过 stderr 提示修复，保留绑定。启用及撤销只经 Orca 支持的设置入口，先预览，并核对原值。仍可恢复的已绑定 Chat 必须纳入撤销检查。
- **挂起原因**: 涉及启动器拦截与不可回退的静默错号风险，需由用户拍板确认。
- **用户决定**: 已于 2026-11-30 确认按推荐方案执行（接受安全边界，不静默切回 `agy:main`，将 `orcaSessionId` 隔离在服务端/worker）。

### Q10 — CLI 命令空间、预览确认与 doctor 检查（Held: side-effect, confidence: medium）

- **Proxy 建议**: 首版发布 `sideby orca status|setup|teardown|target|tag`，`chat` 随 Q7 延后。全部支持 `--json` 和 `schemaVersion: 1`，并同步 Panel 与 Skill。`target` 无参数只读。`setup`、`teardown`、写入 `target` 和 `tag <chat>` 都先预览并退出 10，再由 `--yes` 确认。`tag` 接受唯一 Chat 引用。
- **挂起原因**: `setup`/`teardown`/`tag` 会写入外部设置或更改会话标题。
- **用户决定**: 已于 2026-11-30 确认按推荐方案执行（采用整套 `sideby orca` 命令与退出码 10 预览确认机制，并同步 Panel 与 Skill）。

### Q11 — 免手贴配置的自动化 PATH 接入方式（Held: side-effect, confidence: medium）

- **Proxy 建议**: 选 **A**。`sideby orca setup` 预览安装路径、实际 profile 文件和新增 PATH 段，退出 10。用户确认后安装 shim，并原子写入一段可撤销的配置。zsh 尊重 `ZDOTDIR`。bash 沿用它实际读取的登录文件，避免新建 `.bash_profile` 后跳过已有 `.profile`。撤销只移除原样匹配的新增字节，保留用户后续编辑。
- **挂起原因**: `sideby orca setup --yes` 会在用户的登录 shell profile（如 `.zprofile` / `.bash_profile` / `.profile`）追加一段 PATH 配置。
- **用户决定**: 已于 2026-11-30 确认按推荐方案执行（安装 shim 并预览写入登录 profile 的可撤销 `PATH` 段，同时在 `status`/`doctor` 检查冲突）。

## Assumptions

### Q3 — 分层显示 `agy00x` 标识

- **Chosen default**: 存活和休眠的 Chat 行默认显示醒目的账号徽标，例如 `agy002`。状态栏显示「此工作区」的账号汇总，并单独标明「新 Chat 默认」。没有可靠归属时显示「账号未确认」。`[agy002]` 标签页前缀默认关闭，首版仅提供用户主动触发的单次改名。

## Glossary and decision records

- Terms added to `CONTEXT.md`: **Orca Chat Target**, **Sticky Chat Binding**
- Decision records written (status proposed): `docs/adr/0096-orca-chat-agy-account-badge-and-picker.md`
