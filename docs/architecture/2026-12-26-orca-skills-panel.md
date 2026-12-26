目标设计快照，写于 2026-12-26，不随代码更新；与代码冲突时以代码为准，并报告不一致

取代同日的「orca-skills-stack」快照（ADR-0138）。决定见 ADR-0139，行为见 spec §3.61。

## 点一下发生什么

```mermaid
sequenceDiagram
  participant P as sideby Skills 面板
  participant W as Worker
  participant O as Orca 自带客户端
  participant B as sideby 桥接
  P->>W: skills.use（只有 skill 名；同一行半秒内的第二下不发）
  W->>O: session.tabs.list：前面是什么
  alt 前面是终端里的 AI
    W->>O: terminal.read：屏幕
    W->>B: skills.add：写法、输入框、终端锁
    B-->>W: 要填的文字，或不能填的原因
    W->>O: session.tabs.list：前面还是它吗，不是就只复制
    W->>O: terminal.send（不按回车）
    W->>B: skills.typed：放开锁
    W->>O: terminal.focus：键盘回到终端
  else Chat、网页、文件或看不清
    Note over W: 不填
  end
  W->>W: 复制到剪贴板
  W-->>P: 这一行要显示的话，填好了就没有
  Note over P: 点过的按钮重画，键盘离开面板，回到 Chat
```

## 组件表

| 名称 | 类型 | 职责 | 代码路径 |
| --- | --- | --- | --- |
| sideby Skills 面板 | Orca `ui: "components"` 面板 | 搜索框、流程或最常用、最近安装、行内提示、第二种写法的小按钮；搜索在内存里做 | `mods/orca/panel/skills.js` |
| sideby Sessions 面板 | Orca `ui: "html"` 面板 | 历史与运行中；不再含 Skills | `mods/orca/panel/app.js`、`style.css` |
| 共用函数 | 生成的模块 | 两个面板和 worker 共用的纯函数（`findSkills`、`newSkills`、`panelLang` 等） | `src/panel/page-logic.ts`，由 `scripts/build-orca-panel.ts` 生成 `mods/orca/panel/shared.js` |
| Worker | Orca `trusted-worker` | 答清单（先内存后重读）、问前面是什么、填入、复制 | `mods/orca/src/worker.mjs` |
| 前面是什么 | Worker 的模块 | 留着一个 Orca 客户端；`frontOf` 判断能不能填，任何不清楚都算不能 | `mods/orca/src/front.mjs` |
| 桥接 | `sideby orca-bridge` | `skills.list`、`skills.usage`、`skills.add`、`skills.typed`、`meta`（含界面语言） | `src/core/orca-bridge.ts` |
| 生成写法与守卫 | `sideby` 核心模块 | 按 skill 清单生成写法，认输入框，拿住和放开终端锁 | `src/core/skill-send.ts`（`holdSkill`、`typedSkill`） |
| 提示文件 | 用户的可选文件 | 流程、场景、说明、安装日期；sideby 只读 | `<config dir>/skill-hints.json` |

## 改动前后

| | 改动前（ADR-0138） | 改动后（ADR-0139） |
| --- | --- | --- |
| 点一下 | 加进组合并复制，再点底部按钮才填入 | 直接填入或复制 |
| 知道前面是什么 | 只在一个终端、没有 Chat 的工作区推断 | 点的那一刻问 Orca |
| 视图 | 四个标签页，同一个 skill 出现多次 | 一页，搜索时一个清单 |
| 提示 | 底部浮条、顶部通知、行内对勾 | 只在点的那一行 |
