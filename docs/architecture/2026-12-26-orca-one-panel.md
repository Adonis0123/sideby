目标设计快照，写于 2026-12-26，不随代码更新；与代码冲突时以代码为准，并报告不一致

决定见 ADR-0140 和 ADR-0139，行为见 spec §3.61。终端那一支没有变，见同日的「orca-skills-panel」快照。

## 点一下，填进 Chat

```mermaid
sequenceDiagram
  participant P as sideby 面板「技能」页
  participant W as Worker
  participant O as Orca 自带客户端
  participant H as Orca Computer Use
  P->>W: skills.use（只有 skill 名）
  W->>O: session.tabs.list：前面是哪个 Chat
  alt 开关关着、没有允许或看不清
    W-->>P: 只复制，请用户粘贴
  else 可以填
    W->>H: 读窗口：恰好一个窗口、一个输入框
    W->>H: 点输入框
    P-->>P: 失去键盘的那一刻显示「正在填入」
    W->>O: 还是同一个 Chat 吗，不是就只复制
    W->>H: 打字（写法加一个空格，不按回车）
    W->>H: 再读窗口：多了一处写法才算填好
    W-->>P: 填好了不显示；说不准就请用户看一下
  end
  W->>W: 复制到剪贴板
```
