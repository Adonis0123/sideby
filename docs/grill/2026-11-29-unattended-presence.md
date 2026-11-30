# Grill: unattended-presence

- Date: 2026-11-29
- Pairing: Interviewer Antigravity (agy), Proxy Codex (fallback from Claude: HTTP 403 verification_required), Red-team skipped: 没有难回退的决定
- Rounds: 3; stopped because frontier empty
- Duration: 约 15 分钟
- Status: proposed (no decision here has been implemented)

## Plan

我觉得这个无人值守有一点问题，分不清楚我当前是不是在这里，你看看如何迭代优化一下，给我最好的用户体验

## Decisions

| ID | Question | Decision | Status | Reversibility | Evidence |
| --- | --- | --- | --- | --- | --- |
| Q1 | 领域模型与术语分离 | 分开定义 `Unattended Policy`、`Desktop Presence` 和 `Attended Session`。保留「无人值守」作为界面名称。把词表里的 `Avoid: away` 改为「离开是根据本机活动作出的估计」。 | Decided | easy | `CONTEXT.md`; `docs/adr/0075-a-session-someone-types-in-asks-as-usual.md` |
| Q2 | 本机在场探测信号与平台范围 | 首版支持可确认归属的 macOS 本地图形会话。读取锁屏状态和距上次键鼠活动的时长，未锁屏且 10 分钟内有活动时，启用「在电脑前先问我」的时间表让普通会话照常提问。SSH、WSL、无桌面或采样失败均显示「无法检测」。Claude 按现有规则核验输入来源，只更新该会话。Panel 和菜单栏的操作只刷新状态或执行用户点选的命令。 | Decided | easy | https://developer.apple.com/documentation/coregraphics/cgeventsource/secondssincelasteventtype%28_%3Aeventtype%3A%29; `src/unattended/hook.ts` |
| Q3 | 锁屏与离开对已有例外及等待的影响 | 确认同一本机桌面已锁屏后，立即挂起对应 Claude 会话的 30 分钟例外。解锁后按原到期时间恢复。已经显示的问题，仅在连续确认锁屏满 60 秒、策略仍授权、且同一问题仍在等待时，才可提前继续。单凭空闲时长，保留会话例外和原等待期限。「一直等我」继续有效。 | Decided | easy | `src/core/unattended-wait.ts`; `src/unattended/hook.ts` |
| Q4 | 各触发规则优先级与白天离开触发 | 手动开启立刻生效，`--unattended` 只作用于指定会话。两者都只接受该会话内的新人工输入作为临时例外，当前仅 Claude 支持。支持检测的桌面上，新时间表默认开启「在电脑前先问我」。已有时间表保留原设置，可一键启用。启用后，检测未知时照常提问。「离开时自动开启」默认关闭，可在 Panel 和菜单栏开启，只有确认锁屏或闲置满 10 分钟才触发。全局暂停覆盖两个自动来源，时段内暂停到时段结束，时段外可暂停 1 小时。显式 `--unattended` 继续生效。 | Decided | easy | `src/core/unattended-state.ts`; `src/core/unattended.ts`; `docs/specs/2026-10-05-sideby-v0.1-design.md` |
| Q5 | `codex` 与 `agy` 跨端在场表现 | Codex 和 `agy` 在已有的 `PreToolUse`、`Stop` 决策点读取本机状态。只在自动规则需要时探测。复用同一套轻量判断，Panel、CLI 和菜单栏读取其结果。已弹出的 Codex 或 `agy` 问题继续等人，覆盖说明直接写明这一点。Codex 仍需信任 hooks，`agy` 仍需完成现有设置。 | Decided | easy | `src/core/unattended.ts`; `docs/adr/0089-unattended-mode-for-antigravity-cli.md`; `docs/agents/host-directories.md` |
| Q6 | 面板、菜单栏、CLI 与 Skill 状态呈现 | Panel 顶部常显「普通会话现在怎么做」，例如「照常提问 · 本机有活动」或「无人值守 · 已锁屏」。状态卡再写规则来源和结束时间，例如「你手动开启到 08:00」，并保留「照常问你的会话」的空状态。Panel 和菜单栏共用一个主操作，按当前状态显示「开启 4 小时」「暂停到 08:00」或「关闭这次开启」，操作后可撤销。菜单打开即刷新，有待决定项时显示数量和入口。CLI 文本显示同样的状态，`sideby unattended --json` 在 `schemaVersion: 1` 下追加 `presence`、`whenAway` 和 `effective`，保留已有字段含义。Skill 同步写明状态查询、`sideby unattended when-away on\|off --json` 和覆盖范围。 | Decided | easy | `src/panel/page-script.ts`; `src/menubar/script.ts`; `schemas/unattended.json`; `skills/sideby/SKILL.md`; `skills/sideby/references/unattended.md` |
| Q7 | 叶子探针架构与 SSH/沙箱降级 | 用 `src/core/desktop-presence.ts` 并行执行两条固定参数的 `/usr/sbin/ioreg`。通过 `UnattendedHookDeps` 和 Runtime 的内部依赖注入测试读数。hook 给整个探测 20 ms，超时就取消并返回，当次决策只采样一次。Panel 和 CLI 可在进程内复用最多 5 秒的读数。明确是 SSH、WSL 或无桌面时，回到时间表和会话内的人工输入规则。明确被沙箱拒绝也走这套回退，状态单独显示「检测被阻止」。本机图形会话采样超时、结果无法解析或归属不明时，照常提问。任何 `unknown` 都不能单独触发「离开时自动开启」。 | Decided | easy | `docs/agents/host-directories.md`; `src/unattended/hook.ts`; https://nodejs.org/api/child_process.html#child_processexecfilefile-args-options-callback |
| Q8 | 状态机联动（`Answer Wait`、暂停、`Progress`、插件事件） | ① 14:00 离开，14:10 闲置生效。此后新出现的问题立即按无人值守处理，前提是会话没有仍有效的人工输入例外。14:06 已经显示的问题按默认设置最早在 14:16 继续，届时规则须仍然授权。只有能确认是同一次连续锁屏满 60 秒，才提前结束已显示问题的等待。② 一小时暂停复用 `override.json` 的 `{ mode: 'pause', at, until }`，跨越时段边界也持续到期。手动开启可提前覆盖。③ `Progress Reminder` 共用 `sessionUnattended()` 的判断，恢复后按原间隔检查。检测暂时失败时也不因此唤醒会话。④ 首版 `unattended.ended` 仍只发 `slot` 和 `manual`。用户回来后可直接查看「待你决定」。 | Decided | easy | `src/core/unattended-wait.ts`; `src/core/unattended-state.ts`; `src/progress/hook.ts`; `src/types.ts`; `src/core/unattended-ended.ts` |
| Q9 | 配置、旧时间表兼容、CLI 与 JSON 契约 | 在 `config.unattended` 加两个可选布尔值 `askWhileHere`、`whenAway`。前者作用于整份时间表，已有非空时间表缺键时按 `false` 读。支持检测的 macOS 首次建立时间表时，与第一个时段一起写入 `true`。已有选择优先，清空和撤销也不能把旧规则误当成首次配置。`whenAway` 默认关，首版固定闲置 10 分钟，不加 `--minutes`。新增 `sideby unattended ask-while-here on\|off [--json]`、`sideby unattended when-away on\|off [--json]`、`sideby unattended pause [--for <duration>] [--json]` 和 `sideby unattended pause off [--json]`。省略暂停时长时，有时段就暂停到时段结束，时段外暂停一小时。 | Decided | easy | `src/core/config.ts`; `src/core/unattended.ts`; `schemas/unattended.json`; `docs/adr/0080-config-from-a-newer-sideby-still-loads.md` |
| Q10 | 菜单栏刷新机制与面板主按钮及三态外观 | 菜单每次打开都异步刷新无人值守状态和待决定数量。复用 `--cached` 的额度读取，给打开菜单的刷新走只读路径。新结果原位更新，过期时显示「正在检查」，失败后显示原因。菜单只放一行状态、一个主操作，有待决定项时再显示数量和入口。Panel 和菜单共用三种状态：「照常提问」用中性色，「已暂停」用琥珀色，「无人值守」才用月亮。23:15 人还在时显示「照常提问 · 本机有活动」，详情写「时间表到 08:00」。此时主操作是「开启无人值守 4 小时」，Panel 另保留「选择时长」。已自动开启时显示「暂停 1 小时」或「暂停到 08:00」，已暂停时显示「恢复自动规则」，纯手动开启时显示「关闭这次开启」。 | Decided | easy | `src/menubar/script.ts`; `src/cli/commands.ts`; `src/cli/main.ts`; `src/panel/page-script.ts`; `docs/adr/0086-menu-bar-rows-keep-their-order-while-the-menu-is-open.md` |
| Q11 | ADR 边界与红队审查范围 | 需要 `docs/adr/0094-desktop-presence-for-unattended-mode.md`，初始状态 `proposed`，修订 ADR-0058、0075 和 0077，并同步 §3.37 与 `CONTEXT.md`。重点审查远程和沙箱回退、跨时段暂停、锁屏与回复竞态、权限始终只能拒绝、hook 冷启动和旧版兼容。扩大公开事件的 `reason` 联合类型，或把新默认强制套用到已有时间表，均属 `costly`。本轮选用新时间表默认、旧时间表自选升级、`whenAway` 自愿开启及原有插件事件契约，无需追加用户拍板。本轮只读。 | Decided | easy | `AGENTS.md`; `docs/specs/2026-10-05-sideby-v0.1-design.md`; `src/types.ts` |
| Q12 | 菜单栏专用只读快路径与开关放置位置 | 菜单打开时用 `sideby menubar snapshot --cached --unattended-only --json` 走专用只读路径。它只读配置、桌面状态和待决定数量，跳过 Runtime 插件加载、`noticeUnattendedEnded()`、更新通知和过期记录清理。额度行沿用已有快照。完整 `MenubarSnapshot` 在 `schemaVersion: 1` 下新增可选的 `unattended: { state, headline, detail, checkedAt, action?, pendingCount }`。`state` 用 `asking \| paused \| unattended`，`action` 用 `{ kind, label }`。菜单把 `kind` 映射到固定的 `on --for 4h`、`pause`、`pause off` 或 `off`。命令成功后立即重读，CLI 和 Panel 改动也通过 `nudgeMenubar()` 通知菜单。同一轮刷新合并，菜单仍开着时原位更新。Panel 把「在电脑前先问我」放在时间表标题下、第一条时段前，旧时间表的启用提示放在同一行。「离开时自动开启」放在状态卡下方，独立于时间表。 | Decided | easy | `src/cli/main.ts`; `src/cli/commands.ts`; `src/runtime.ts`; `src/menubar/script.ts`; `src/menubar/snapshot.ts`; `src/panel/page-script.ts` |
| Q13 | 徽标与三态文案、默认开关偏好 | 时段生效且本机有活动时，保留中性徽标「照常提问 · 本机有活动」/ “Asking normally · recent activity”。状态卡补一句「时间表到 08:00」。锁屏时用「无人值守 · 已锁屏」/ “Unattended · screen locked”。闲置时用「无人值守 · 本机闲置」/ “Unattended · computer idle”。暂停时用「已暂停 · 08:00 恢复」/ “Paused · back at 08:00”。Panel 和菜单栏共用这些文案。「离开时自动开启」/ “Turn on when I’m away” 默认关闭，开关下写「锁屏或 10 分钟没有操作时开启」。 | Assumption | easy | `src/panel/i18n.ts`; `src/panel/page-script.ts` |

## Reasons

### Q1 — 领域模型与术语分离

- Reason: 策略决定会话何时可以自行继续。桌面活动描述这台电脑，会话内的人工输入只影响该会话。
- Revisit if: 将来支持在另一台设备上可靠地接收并回答指定会话的问题。

### Q2 — 本机在场探测信号与平台范围

- Reason: 系统只需提供锁屏和活动间隔，输入内容和活动历史都无需采集。`UNVERIFIED`：题面的单命令耗时尚不能证明并行探测能稳定落在 20 ms 内，需在实现阶段实测（含免授权、会话归属与冷启动）。
- Revisit if: 切换账号、远程桌面或从睡眠恢复后，系统读数会归到错误的会话。Linux 在确认 `loginctl` 能识别当前图形会话后再接入。

### Q3 — 锁屏与离开对已有例外及等待的影响

- Reason: 短暂误锁和停下来读问题都很常见。复用已有的等待检查，权限请求只能被拒绝，`Turn Retry` 从后续符合条件的失败开始生效。
- Revisit if: 实测发现解锁或用户回复后仍会误续跑。重点验收锁屏 10 秒后解锁、持续锁屏 60 秒、用户在最后一次复核时回复。

### Q4 — 各触发规则优先级与白天离开触发

- Reason: 手动开启表达的是立即执行的意图。已有时间表可能承担夜间任务，切换到按桌面活动判断应由用户主动选择。
- Revisit if: 升级后的旧时间表出现跳过，或用户无法从状态卡判断是哪条规则生效。

### Q5 — `codex` 与 `agy` 跨端在场表现

- Reason: 现有 hooks 能决定这次提问是否显示，超时续跑需要 Claude 已有的机制。`UNVERIFIED`：上线前测新增探测的 p95 是否在 20 ms 内，同时检查整条 hook 的冷启动是否仍接近现有约 40 ms。
- Revisit if: Codex 或 `agy` 提供可绑定到原问题、且能识别用户已回答的超时接口。

### Q6 — 面板、菜单栏、CLI 与 Skill 状态呈现

- Reason: 用户扫一眼就能知道接下来会不会被问，也能看出手动开启为何与本机活动同时存在。刷新只更新变化的文字，读数过期就显示「无法检测」，避免菜单重排或显示过时状态。
- Revisit if: 用户在「本机有活动，但手动开启」或「无法检测，但按原时间表运行」时，仍说不出下一次提问会发生什么。

### Q7 — 叶子探针架构与 SSH/沙箱降级

- Reason: 远程任务继续按已设置的时间表跑，本机偶发读取失败也不会吞掉提问。`UNVERIFIED`：题面的单命令耗时尚不能证明并行探测能稳定落在 20 ms 内。
- Revisit if: 实测发现正常本机采样频繁超时，或快速切换用户、从睡眠恢复后会取到另一会话的状态。

### Q8 — 状态机联动（`Answer Wait`、暂停、`Progress`、插件事件）

- Reason: 已显示的问题继续遵守用户设定的等待时长，权限等待到期也只能拒绝。现有事件靠排程回算和检查点提供至少一次投递，偶尔采样无法补出错过的离开时段，旧版读取器也会滤掉 `away`。
- Revisit if: 用户确实需要插件在返回时提醒，且有可靠的离开区间记录和事件投递办法。

### Q9 — 配置、旧时间表兼容、CLI 与 JSON 契约

- Reason: 一个开关能解释整份时间表，也能让 CLI 和 Panel 共用一次配置更新。JSON 保持 `schemaVersion: 1` 和既有字段口径，新增 `askWhileHere: boolean`、`whenAway: { enabled, idleMinutes }`、`presence: { state, reason, source, checkedAt, idleSeconds? }`、`effective: { askNormally, reason, until? }`。`state` 用 `here | away | unknown`，`reason` 区分 `active | locked | idle | not-local | probe-blocked | probe-failed`，`source` 用 `macos | none`。`effective` 表达实际行为和原因，包含新增的时段外暂停。
- Revisit if: 固定 10 分钟持续误判阅读或演示场景，再用实际反馈决定是否增加时长设置。

### Q10 — 菜单栏刷新机制与面板主按钮及三态外观

- Reason: 主状态回答下一次提问会怎样，详情回答为什么。当前 `--cached` 只保证额度不向宿主查询，CLI 的通用入口仍可能投递插件事件，打开菜单的状态读取需绕开这条路径。
- Revisit if: 原生菜单实测出现键盘焦点丢失、操作项移动，或用户点击前看到的仍是过期状态。

### Q11 — ADR 边界与红队审查范围

- Reason: 回退规则决定夜间任务能否继续，等待规则决定用户是否来得及回答。这些选择横跨多个模块，公开后也会成为调用方依赖的行为。
- Revisit if: 后续提议更改旧时间表默认、增加可触发外部通知的事件，或检测需要新的系统权限。

### Q12 — 菜单栏专用只读快路径与开关放置位置

- Reason: 现有 `--cached` 仍加载 Runtime，搭配 `--icon` 或 `--hotkey` 还会写状态，单改 `main.ts` 不足以保证只读。`UNVERIFIED`：50 ms 是验收目标，需实测从菜单打开到新读数显示。
- Revisit if: 冷启动或待决定项积累后，菜单刷新频繁超时，或旧快照能覆盖刚完成的操作。

### Q13 — 徽标与三态文案、默认开关偏好

- Reason: 徽标先说会话怎么做，状态卡再解释原因。「本机有活动」准确描述系统读数，也适用于刚操作完电脑的情况。
- Revisit if: 用户看到「照常提问」仍以为时间表没生效，或把「已暂停」理解为任务停止。

## Escalations

无。

## Assumptions

- Q13：默认保留中性顶栏徽标「照常提问 · 本机有活动」（时间表生效且人在电脑前时）与三态文案（`照常提问` / `已暂停` / `无人值守`），「离开时自动开启」默认关闭（开关下说明「锁屏或 10 分钟没有操作时开启」）。

## Glossary and decision records

- Terms updated in `CONTEXT.md`: **Unattended Policy**、**Desktop Presence**，修订 **Unattended Mode**、**Attended Session**、**Answer Wait** 与 `Avoid: away` 说明。
- Decision records written (status proposed): `docs/adr/0094-desktop-presence-for-unattended-mode.md`（附带架构快照 `docs/architecture/2026-11-29-unattended-presence.md`）。
- Run files: `.review-handoff/runtime/grill/unattended-presence/`（不进 git）。
