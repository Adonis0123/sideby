# Skills 和流程

[English](skills.md) | 中文

← [README](../../README.zh-CN.md)

sideby 列出你有的 skill，按你干活的顺序排好，点一下就填到你正在打字的地方。流程功能要 sideby 0.79.0 或更新的版本。

这一页写了整个功能，所以比较长。按需要跳着看：

- 使用：[流程是什么](#流程是什么)、[在哪里看](#在哪里看-skill-和流程)、[切换流程](#切换流程)、[自带的流程](#sideby-自带的流程)、[点一下会怎样](#点一下会怎样)、[只由你来叫的 skill](#只在你点的时候用)
- 换成自己的：[自己写一套流程](#自己写一套流程)、[让 AI 来写](#让-ai-来写)、[给 skill 写更好懂的说明](#给-skill-写更好懂的说明)
- 查资料：[排查问题](#排查问题)、[给脚本用的 JSON](#给脚本用的-json)、[验收清单](#验收清单)

## 流程是什么

skill 是一个带 `SKILL.md` 的文件夹，教 AI 做一种工作。流程（workflow）是一串步骤，每一步写着该用哪些 skill：先用 `review` 找 bug，再用 `deploy` 上线。

skill 多到记不住时，流程就有用：你只看自己正在做的那一步，不用翻完整个清单。流程可以有好几套，比如写代码一套、写文章一套，随时切换。

流程只负责显示 skill，不会启动任何东西，也不会替你执行这些步骤。

## 在哪里看 skill 和流程

| 在哪里 | 怎么打开 | 能看到什么 |
|---|---|---|
| Orca | **sideby Sessions** 侧栏的「**技能**」页，或用 Orca 命令 **sideby: Find a skill**（可以在 Orca 的设置里给它指定快捷键）。要先装 [Orca 插件](../../mods/orca/README.md) | 各个步骤，以及每一步用的 skill |
| 面板 | 运行 `sideby ui`，打开 **Skills** 页 | 所有 skill，以及用来选流程的「**Orca 里的流程**」。步骤本身在 Orca 里看 |
| 终端 | `sideby skills workflow` | 在这个文件夹里能选哪些流程，正在显示哪一套 |

终端里的回答是这样的。圆点标出正在显示的流程，`yours` 标出你自己写的：

```text
● ship    商城上线 · 2 skills · yours
  common  Idea to ship · 6 skills
Switch: sideby skills workflow <id> --yes
```

每行第一个词是流程的 id，写命令时用它。`common` 在 Orca 和面板的中文界面里叫「从想法到上线」。

### Orca 的「技能」页

从上到下是：

1. 搜索框。可以按名字、用途、所在的步骤，或 skill 自己的描述找到任何一个 skill。输入的每个词都要对得上，名字最接近的排在最前。`code review`、`code-review`、`codereview` 找到的是同一个。只打首字母 `cr` 也能找到，排在有词以它开头的名字后面。别的都对不上时，错一个字母（比如 `comit`）也认。
2. 「**最常用**」：你叫得最多的 8 个 skill。叫过 3 个以后才出现；没有流程时，叫过 1 个就出现。
3. 「**只在你点的时候用**」：[AI 不会自己用的 skill](#只在你点的时候用)。有这样的 skill 才出现。
4. 「**流程**」：在这里切换流程，下面是各个步骤。每一步先放你在那里叫得最多的 skill，点 `+3` 看另外 3 个。
5. 「**最近安装**」：近 30 天装的 skill，最多 6 个。日期也可以[自己写](#给-skill-写更好懂的说明)。

用快捷键打开后，先点一下搜索框再打字。在那之前，键盘还在 AI 那边。

### 收起用不到的部分

点标题可以收起或展开那一段。「最常用」、「只在你点的时候用」和流程的第一个分支一开始是展开的，其他分支和「最近安装」一开始是收起的。没有流程时，「最近安装」一开始就展开。

Orca 会记住每一段的样子。分支按流程各记各的，「最常用」和「最近安装」在所有流程里都一样。`+3` 展开的几行不记，Orca 重新加载面板后会收起。

## 切换流程

所有账号、所有文件夹共用一个选择。在一个地方切换，Orca、面板和终端都跟着变。

| 在哪里 | 切换 | 撤销 |
|---|---|---|
| Orca | 在步骤上面的「**流程**」里选另一套 | 选回原来那套 |
| 面板 | 在「**Orca 里的流程**」里选另一套 | 点提示里的「**撤销**」（提示停留 10 秒），或选回原来那套 |
| 终端 | `sideby skills workflow common --yes` | 用原来的 id 或 `auto` 再运行一次 |

不加 `--yes` 时，命令只显示改动，什么都不保存，退出码是 10：

```text
Show another workflow with your skills: the one sideby picks → Idea to ship
Run `sideby skills workflow common --yes` to save.
```

`auto` 会去掉你的选择，重新由 sideby 来选：

```sh
sideby skills workflow auto --yes
```

选择保存在 sideby 的 [`config.json`](configuration.zh-CN.md) 里，键名是 `skillWorkflow`。你自己写的流程文件不会被改动。

### 会显示哪一套

sideby 从上往下看，哪一套里有你在这个文件夹能用的 skill，就显示哪一套：

1. 你选的那套。
2. `skill-hints.json` 里的 `flow`，id 是 `mine`。
3. `workflows/` 里你的文件，按文件名排序。
4. 适合你的 skill 包，按下面表格的顺序。
5. 从想法到上线。

项目可以有自己的 skill，所以不同文件夹的结果可能不同。比如流程 `article` 用的 skill 只有博客项目才有，到了别的文件夹，你看到的是下一套合适的流程。你的选择还留着，回到博客项目就又显示 `article`。

- **Orca** 看你当前工作区的文件夹。
- **面板**看你的主目录，所以只列出到处都能用的流程。
- **终端**看当前文件夹，或 `--dir` 给的文件夹。

## sideby 自带的流程

自带的流程要能用你的 skill 填起来才会出现：至少 3 步有你能用的 skill；如果是 skill 包，还要达到它步骤数的一半。没有 skill 的步骤不显示。

| 流程 | id | 步骤（按顺序） | 至少要有 |
|---|---|---|---|
| Superpowers | `superpowers` | 理清想法、定计划、建工作目录、动手写、审查、提交发布 | 6 步里的 3 步 |
| Matt Pocock | `matt-pocock` | 理清想法、写需求说明、拆任务、动手写、审查、提交发布、回顾 | 7 步里的 4 步 |
| Spec Kit | `spec-kit` | 写需求说明、定计划、拆任务、动手写、验证 | 5 步里的 3 步 |
| gstack | `gstack` | 理清想法、定计划、审查、提交发布 | 4 步里的 3 步 |
| Compound Engineering | `compound-engineering` | 理清想法、定计划、动手写、修 bug、审查、提交发布、回顾 | 7 步里的 4 步 |
| 从想法到上线（Idea to ship） | `common` | 理清想法、定计划、动手写、修 bug、审查、验证、提交发布 | 7 步里的 3 步 |

前五个是公开的 skill 包，步骤顺序来自它们自己的文档。sideby 按完整的名字认出包里的 skill，不会替你安装这些包。

### 「从想法到上线」怎么放 skill

这一套不挑 skill。它看每个 skill 名字里的英文单词，比如 `code-review` 里的 `code` 和 `review`：

| 步骤 | 名字里有这些词就放在这一步（`*` 代表任意结尾） |
|---|---|
| 理清想法 | `brainstorm*` `grill*` `clarify` `specify` `interview` `spec` `specs` `requirements` |
| 定计划 | `plan` `plans` `planning` `autoplan` `tickets` `tasks` `roadmap` |
| 动手写 | `tdd` `driven` `executing` `implement*` `prototype` `build` `feature` `scaffold` |
| 修 bug | `debug*` `diagnos*` `bug` `bugs` `troubleshoot*` `investigate` |
| 审查 | `review*` `critique` |
| 验证 | `verif*` `qa` `e2e` `test` `testing` `tests` |
| 提交发布 | `commit` `commits` `push` `ship` `pr` `mr` `pull` `release` `publish` `deploy` `finishing` |

- 名字里有好几个这样的词时，看最后一个：`plan-review` 放在「审查」。
- `driven`、`executing`、`implement`、`implementing`、`implementation` 无论在哪个位置都优先：`implement-spec` 放在「动手写」。
- 名字里一个这样的词都没有的 skill 不在这套流程里，但仍然搜得到。想给它安排步骤，就自己写一套流程。

## 自己写一套流程

可以自己写这个文件，也可以[让 AI 来写](#让-ai-来写)。

1. 查一下你的 skill 叫什么：

   ```sh
   sideby skills list
   ```

2. 建一个放流程的文件夹：

   ```sh
   mkdir -p ~/.config/sideby/workflows
   ```

3. 把下面的内容存到那里，文件名是 `ship.json`，并把 `review` 和 `deploy` 换成你自己的 skill 名：

   ```json
   {
     "schemaVersion": 1,
     "name": "商城上线",
     "flow": [
       {
         "steps": [
           { "nodes": [{ "label": "找 bug", "skills": ["review"] }] },
           { "nodes": [{ "label": "放到线上", "skills": ["deploy"] }] }
         ]
       }
     ]
   }
   ```

4. 让所有地方都显示它：

   ```sh
   sideby skills workflow ship --yes
   ```

   你会看到 `✓ Your skills now show 商城上线.`

在 Orca 里，切到侧栏的另一页再回到「技能」页，就能看到改动。在面板里，打开另一页再回来。

设了 `XDG_CONFIG_HOME` 时，文件夹是 `$XDG_CONFIG_HOME/sideby/workflows`。Orca 在 Windows 上、sideby 在 WSL 里时，文件夹在 WSL 里。

### 文件名就是 id

文件名最多 40 个字符，只用小写字母、数字和短横线，以字母或数字开头，以 `.json` 结尾。`ship.json` 的 id 是 `ship`。

| 文件名 | 为什么不要用 |
|---|---|
| `mine.json` | 保留名。`mine` 指 `skill-hints.json` 里的 `flow` |
| `auto.json` | 保留名。`auto` 表示由 sideby 来选 |
| `common.json`、`gstack.json` 等自带流程的 id | 能用，但你的文件会顶替那套自带流程 |

### 所有字段

一套流程有几个分支，分支里有步骤，步骤里有节点。分支是一类工作，比如「要改代码」。节点是能点的一行。

| 字段 | 类型 | 必填 | 含义和上限 |
|---|---|---|---|
| `schemaVersion` | 数字 | 是 | 固定写 `1` |
| `name` | 文字 | 否 | 切换时显示的名字，最多 60 个字符。不写就显示 id |
| `flowIntro` | 文字 | 否 | 显示在步骤上面的一句话，说明怎么看这套流程，最多 400 个字符 |
| `flow` | 列表 | 是 | 各个分支，最多 20 个，至少要有一个 |
| `flow[].branch` | 文字 | 否 | 分支的标题，最多 60 个字符。不写时 Orca 显示「步骤」 |
| `flow[].steps` | 列表 | 是 | 按顺序写的步骤，每个分支最多 30 个 |
| `flow[].steps[].step` | 数字 | 否 | JSON 输出里的编号，不写就用它在列表里的位置。Orca 总是把显示出来的步骤从 1 数起 |
| `flow[].steps[].nodes` | 列表 | 是 | 这一步可能要做的事，最多 40 个。Orca 里每个占一行 |
| `flow[].steps[].nodes[].label` | 文字 | 是 | 在做什么，最多 60 个字符。没写的节点不显示 |
| `flow[].steps[].nodes[].skills` | 文字列表 | 是 | skill 的名字，最多 60 个，区分大小写 |
| `flow[].steps[].nodes[].scene` | 文字 | 否 | 属于哪类工作，最多 60 个字符。会出现在 JSON 输出里，Orca 不显示它 |

文字超长时，sideby 会截短并以 `…` 结尾。列表超出上限的部分和不认识的字段会跳过，这些都不会提示。文件最大 1 MB，sideby 只读前 50 个文件。

JSON Schema 在 [`schemas/skill-workflow.json`](../../schemas/skill-workflow.json)。

下面这个文件用到了每个字段：

```json
{
  "schemaVersion": 1,
  "name": "做商城",
  "flowIntro": "要改代码吗？那就从上往下走。",
  "flow": [
    {
      "branch": "要改代码",
      "steps": [
        {
          "step": 1,
          "nodes": [
            { "label": "修 bug", "scene": "写代码", "skills": ["debug"] },
            { "label": "加新功能", "scene": "写代码", "skills": ["plan"] }
          ]
        },
        { "step": 2, "nodes": [{ "label": "找 bug", "skills": ["review"] }] },
        { "step": 3, "nodes": [{ "label": "上线", "skills": ["commit", "deploy"] }] }
      ]
    },
    {
      "branch": "不改代码",
      "steps": [{ "nodes": [{ "label": "弄懂一段代码", "skills": ["explain"] }] }]
    }
  ]
}
```

### 不止一套流程

一套流程放一个文件。只要里面有你能用的 skill，每个文件都会列出来，一次显示一套。不想要某一套时，删掉它的文件；如果正好选着它，再运行 `sideby skills workflow auto --yes`。

## 让 AI 来写

AI 需要先装 [sideby skill](../../README.zh-CN.md)。没装的话，运行 `npx skills add Adonis0123/sideby -g`。然后直接说：

- 「给我写一套写文章用的 sideby 流程，先问我平时怎么写。」
- 「先问我平时怎么干活，再用我已有的 skill 写一套 sideby 流程。」
- 「在我的 sideby 流程 `ship` 里加一步写发布说明。」
- 「哪些 sideby 流程适合我的 skill？换成从想法到上线。」

AI 会用 `sideby skills list` 查你的 skill，在 `workflows/` 里写一个文件，再切换过去。那就是普通的流程文件，之后你可以自己改。

## 给 skill 写更好懂的说明

清单里的每行说明来自 skill 自己的描述，那通常是写给 AI 看的。想换成自己的话，就在 sideby 的配置文件夹 `~/.config/sideby/` 里放一个 `skill-hints.json`。你、你的 AI 或任何工具都可以写它，sideby 只读：

```json
{
  "schemaVersion": 1,
  "skills": {
    "deploy": {
      "when": "改动合并后要上预发环境",
      "say": "/deploy 商城应用",
      "note": "动到线上之前会先问你",
      "scene": "发布",
      "installedAt": "2026-01-31",
      "moments": ["turn-finished"]
    }
  },
  "scenes": [{ "name": "发布", "skills": ["deploy", "release-notes"], "note": "先合并" }]
}
```

`schemaVersion` 和 `skills` 必须写，`skills` 可以是空的（`{}`）。其余都可以不写：

| skill 的字段 | 含义 |
|---|---|
| `when` | 什么时候用，显示时代替描述 |
| `say` | 一个打字的例子 |
| `note` | 其他值得知道的事。面板会显示，搜索也会看它 |
| `scene` | 属于哪类工作，最多 60 个字符。面板按它分组 |
| `installedAt` | 装这个 skill 的日期，比如 `2026-01-31`。只要有一个 skill 写了日期，「最近安装」就只显示写了日期的 |
| `moments` | 会话在等你时，Orca 什么时候推荐这个 skill：`turn-finished`（刚做完一轮），或 `returned`（回复超过 15 分钟）。你自己的习惯排在前面。也可以写 `new-session`，Orca 目前还不用它 |

`scenes` 给几类工作起名，并写明各用哪些 skill。在 Orca 里搜这些名字也能找到 skill。JSON Schema 在 [`schemas/skill-hints.json`](../../schemas/skill-hints.json)。

也可以让 AI 来写：「先问我每个 skill 什么时候用，再把更好懂的说明写进 sideby 的 skill-hints.json。」

### 写在提示文件里的流程

提示文件里也能放一套流程。`flow` 和 `flowIntro` 的写法和流程文件一样，`flowName` 是名字：

```json
{
  "schemaVersion": 1,
  "skills": {},
  "flowName": "我的上线步骤",
  "flow": [
    {
      "steps": [
        { "nodes": [{ "label": "找 bug", "skills": ["review"] }] },
        { "nodes": [{ "label": "上线", "skills": ["deploy"] }] }
      ]
    }
  ]
}
```

这套流程的 id 是 `mine`，排在最前面。不写 `flowName` 时，它叫「我的流程」（终端里是 `My workflow`）。如果 `skill-hints.json` 由别的工具生成，请把流程放进 `workflows/` 的文件里，因为那个工具可能会覆盖你加的内容。

## 点一下会怎样

在 Orca 面板里，任何地方的 skill 都能点。结果取决于前面是什么：

- **当前工作区终端里的 AI**：`/deploy` 这样的写法出现在光标处。sideby 不按回车，你接着打字。要用几个 skill 就点几个。
- **Orca Chat**：只复制写法，因为 Orca 不让插件在那里打字。连着点的几个 skill 会一起复制，[粘贴一次就全部带上](#在-chat-里用几个-skill)。
- **别的内容**，比如文件或网页：只复制写法，由你粘贴到需要的地方。

AI 正在问你，或 sideby 找不到输入的地方时，只复制，这一行会写明原因。

每次点都会同时复制。行里显示的是前面那个 AI 的写法。行尾浅灰的小 `$` 或 `/` 用来复制另一种 AI 的写法，比如 Codex 的 `$deploy`。在 Codex 里，按回车从弹出的列表里选中这个 skill。

在面板里，点写法就是复制。

### 在 Chat 里用几个 skill

1. 按想要的顺序点 skill。点过的行右边会有一个绿色标记，里面是对勾和序号。同一个 skill 再点一次，不会加第二份。
2. 点进 Chat 的输入框，粘贴一次：`/review /deploy`。
3. 在 Claude Code、Codex、Antigravity CLI 的 Chat 里，再按 Tab。Orca 的列表打开着、选中的是你最后点的 skill 时，按 Tab 它就变成 skill 标签，什么都不会发送。只有列表开着的时候，回车才和 Tab 一样；列表没开，按回车就把消息发出去了。

离开面板后（去粘贴，或做别的事），下一次点击从头开始，所以不会重复粘贴。底部的「**重新开始**」效果一样，不用离开面板。

另外要知道：

- 只有最后一个会变成标签，前面几个是文字。Codex 会加载你写到的每个 skill，是不是标签都一样。Claude Code 启动写在消息最开头的 skill，并把后面的内容当作它的文字。
- 在 Claude Code 和 Antigravity CLI 里，每次粘贴后都按 Tab，不然第二次粘贴会和第一次连在一起。要粘贴在一个词后面时，先打一个空格。输入框是空的就什么都别打：Claude Code 只启动写在最开头的 skill。Codex 不用管这两点，复制的文字前面自带一个空格。
- 和 Chat 自己的命令同名的 skill，比如 `plan`、`clear`，也保持文字，因为按 Tab 会执行那条命令。这时底部那一行不提 Tab。输入框里只有它一个时，按回车会执行那条命令。
- Chat 打开之后才装的 skill，Orca 的列表里可能没有。按 Tab 或回车前看一眼选中的是哪一个：可能是另一个开头相同的 skill。列表没有打开时，它就是文字，按回车会直接发送。

在 Orca 的「运行中」里，等你下一条提问的会话还会给出最多 3 个你这时最常用的 skill。点那里的 skill 会**直接发送**给那个会话。

## 只在你点的时候用

有些 skill 只由你自己叫，比如发版时点一下的 `release-notes`，你不想让 AI 替你决定什么时候用。把它移到「**只在你点的时候用**」，AI 就看不到它了，你还是照原来的写法叫它。

每次会话开始时，AI 会读一遍所有 skill 的名字和描述，再自己挑着用。如果一个 skill 只由你来叫，这样有两个坏处：

- 每次会话都占上下文的位置，哪怕你在那次会话里根本不用它。
- AI 可能在不该用的时候用了它。

想让 AI 自己想起来用的 skill 就别移，比如改完代码后找 bug 的那种。

> [!IMPORTANT]
> 目前只有 Claude Code 能做到：你移过去的 skill 对 AI 隐藏，你叫它时仍然能运行。[其他 AI 仍会看到它](#每个-ai-会怎么处理)。

### 移过去，再移回来

| 在哪里 | 移过去 | 移回来 |
|---|---|---|
| Orca | 在「**技能**」页把鼠标移到那个 skill 上，点行尾的眼睛，再点「**只在我点的时候用**」 | 在「**只在你点的时候用**」里点它行尾划掉的眼睛，再点「**让 AI 也能用**」 |
| 面板 | 在 **Skills** 页，做法一样 | 做法一样 |
| 终端 | `sideby skills manual release-notes --yes` | `sideby skills manual release-notes --off --yes` |
| 你的 AI | 「release-notes 只在我叫的时候用」 | 「让 AI 也能用 release-notes」 |

在 Orca 和面板里，点第一下只显示改动，点第二下才保存。保存后的几秒内，可以点「**撤销**」。在终端里，不加 `--yes` 就能先看改动。这时命令什么都不保存，退出码是 10：

```text
Only when you call it: release-notes
  release-notes: hidden from the AI in Claude Code; the AI sees it in Codex, Grok Build, pi
Counts from the next session you open with sideby. You can still call it everywhere.
Run `sideby skills manual release-notes --yes` to save.
```

加上 `--yes` 才保存：

```text
✓ Only when you call it: release-notes
  release-notes: hidden from the AI in Claude Code; the AI sees it in Codex, Grok Build, pi
Counts from the next session you open with sideby. You can still call it everywhere.
Undo: sideby skills manual release-notes --off --yes
```

不写名字时，命令列出只由你来叫的 skill：

```text
Only when you call it:
  deploy  set by the skill itself; still seen by the AI in Codex
  release-notes  still seen by the AI in Codex, Grok Build, pi
Let the AI use one too: sideby skills manual <name> --off
```

这份清单没有提到 Claude Code，因为这两个 skill 它都看不到。

可以一次写几个名字，也可以照你平时叫它的写法写：`/release-notes`、`$release-notes`、`/skill:release-notes` 都行。`$release-notes` 要放在单引号里，不然 shell 会把它替换掉。

有三点要知道：

- **从下次会话起生效。** 正在运行的会话保持原样。
- **只管 sideby 启动的会话**，比如用 `sideby run` 启动的。不经过 sideby 启动的 AI，照旧看到所有 skill。
- **所有账号、所有文件夹共用一个选择。** sideby 把名字存在自己的 [`config.json`](configuration.zh-CN.md) 里，键名是 `manualSkills`。它不会改你的 skill，也不会改各个 AI 的文件夹。

### 每个 AI 会怎么处理

| AI | 你移过去的 skill | 在 `SKILL.md` 里自己写明的 skill |
|---|---|---|
| Claude Code | 看不到。`/release-notes` 仍然能运行 | 看不到 |
| Codex | 仍会看到 | 仍会看到 |
| Grok Build | 仍会看到 | 看不到 |
| pi | 仍会看到 | 看不到 |
| Antigravity CLI | 仍会看到 | 仍会看到 |

Codex 可以在一次会话里关掉某个 skill，但关掉后 `$release-notes` 也不起作用了。你叫不动的 skill 没有用，所以 sideby 不关它。在 Grok Build、pi 和 Antigravity CLI 里，sideby 也没有按会话的开关，能对 AI 隐藏 skill 又让你叫得动。清单里会写明哪个 AI 仍会看到它。

以上用 Claude Code 2.1.358 和 Codex 0.180.0 试过，日期是 2026-12-26。

### skill 自己写明时

skill 的作者可以在 `SKILL.md` 开头写 `disable-model-invocation: true`。这样的 skill 一开始就在「**只在你点的时候用**」里，Orca 标着「**技能自己设定的**」，面板标着「**skill 自己设定的**」。这一行属于 skill 自己，所以 sideby 不能把它移回来。想让 AI 也能用它，就从它的 `SKILL.md` 里删掉这一行。

### 同时设了技能范围时

如果 [`skillScopes` 或 `repoSkills`](configuration.zh-CN.md) 已经在某个文件夹里隐藏了一个 skill，以更严的设置为准。在那里被关掉的 skill 还是关着，你在那里也叫不动它。「**让 AI 也能用**」只收回你在这里做的选择。

### 手动 skill 和预期不一样时

| 现象 | 原因 | 怎么办 |
|---|---|---|
| AI 还是会自己用它 | 会话在你移动之前就开始了，或者不是 sideby 启动的 | 用 sideby 开一个新会话 |
| AI 还是会自己用它，而且不是 Claude Code | [那个 AI 仍会看到它](#每个-ai-会怎么处理) | 在 Claude Code 里用这个 skill，或告诉 AI 不要用它 |
| AI 仍会看到它，而你启动 Claude Code 时带了自己的 `--settings` | sideby 靠这个选项隐藏 skill，Claude Code 只认一份 | 启动时不带 `--settings` |
| `There is no skill "release-notes" in ~` | 这个 skill 是某个项目的，或名字写得不一样 | 用 `sideby skills list` 核对名字。项目里的 skill 要加 `--dir <文件夹>`。插件带来的和 Claude Code 自带的 skill 不在清单里，不能移动 |
| 清单里有 `not in this folder: shop-cart` | 你选过的这个 skill 在另一个项目里 | 不用管。你的选择还在，在那个项目里照样生效 |
| `Only the AI can use "…"` | 这个 skill 写了 `user-invocable: false`，你叫不动它。再对 AI 隐藏，就没有人能用它了 | 保持原样，或先从它的 `SKILL.md` 里删掉那一行 |
| 行上没有移回来的按钮 | [skill 自己写明的](#skill-自己写明时) | 从它的 `SKILL.md` 里删掉那一行 |

### `sideby skills manual` 的 JSON

`sideby skills manual --json` 输出清单：

```json
{
  "schemaVersion": 1,
  "action": "manual",
  "chosen": [
    "release-notes"
  ],
  "skills": [
    {
      "name": "deploy",
      "manualBy": "own",
      "hides": {
        "claude": true,
        "codex": false,
        "grok": true,
        "pi": true
      }
    },
    {
      "name": "release-notes",
      "manualBy": "user",
      "hides": {
        "claude": true,
        "codex": false,
        "grok": false,
        "pi": false
      }
    }
  ],
  "notHere": [],
  "changed": false,
  "applied": false
}
```

| 字段 | 含义 |
|---|---|
| `chosen` | 你选的名字，在所有文件夹都一样，也就是配置里的 `manualSkills` |
| `skills` | 这个文件夹里只由你来叫的 skill |
| `skills[].manualBy` | `user`：你选的；`own`：它的 `SKILL.md` 自己写明的，sideby 不能移回来 |
| `skills[].hides` | 每个会加载它的 AI 一项：`true` 是 AI 看不到它，`false` 是仍会看到 |
| `notHere` | 你选过、但这个文件夹里没有的 skill |
| `names` | 你写的 skill。写了名字才有，下面三个字段也一样 |
| `off` | 加了 `--off` 时是 `true` |
| `changes` | 有变化的 skill。撤销时把它们交回给命令，原来带 `--off` 就去掉，没带就加上 |
| `changesInfo` | `changes` 里每个 skill 改动后的 `hides` |
| `changed` | 这条命令改变了你的选择，或加上 `--yes` 就会改变 |
| `applied` | 改动已保存 |

| 退出码 | 含义 |
|---|---|
| 0 | 清单已显示，改动已保存，或没有东西要改 |
| 1 | 什么都没有保存。`"code"` 写明原因：`not-found`（这里没有这个 skill）、`manual-own`（skill 自己写明的）、`ai-only`（只有 AI 能用它） |
| 2 | 命令写得不对，比如写了 `--off` 却没写名字 |
| 10 | 改动已显示，等 `--yes` |

在 `sideby skills list --json` 里，只由你来叫的 skill 有同样的 `manualBy`，`families` 下每个 AI 有 `hides`。Schema 见 [`skills-manual.json`](../../schemas/skills-manual.json) 和 [`skills-list.json`](../../schemas/skills-list.json)。

### 检查手动 skill

可以在演示用的主目录里把整个功能试一遍。里面的账号和 skill 都是编的，你自己的设置不会变。需要带这个功能的 sideby，以及 `git`、Node.js 22.18 或更新的版本和 `pnpm`。新开一个终端窗口来做：

```sh
git clone https://github.com/Adonis0123/sideby
cd sideby
pnpm install --frozen-lockfile
node scripts/demo-home.ts /tmp/sideby-demo
export HOME=/tmp/sideby-demo/home
export XDG_CONFIG_HOME="$HOME/.config" XDG_STATE_HOME="$HOME/.local/state"
export PATH="/tmp/sideby-demo/bin:$PATH"
cd "$HOME"
```

最后四行只在这个窗口里有效。试完关掉窗口，再删掉 `/tmp/sideby-demo` 和克隆下来的 `sideby` 文件夹。

**在这个终端里**：

| 操作 | 应该看到 |
|---|---|
| `sideby skills manual` | 只有 `deploy`，写着 `set by the skill itself` |
| `sideby skills manual release-notes; echo $?` | `Only when you call it: release-notes`，然后是 `10` |
| `sideby skills manual` | 还是只有 `deploy`，因为没有保存 |
| `sideby skills manual release-notes --yes` | `✓ Only when you call it: release-notes` |
| `sideby skills manual` | 多了 `release-notes`，并写明哪些 AI 仍会看到它 |
| `sideby config get manualSkills` | 列表里有 `"release-notes"` |
| `sideby skills manual deploy --off; echo $?` | `"deploy" is only for your own calls because its SKILL.md says so`，然后是 `1` |
| `sideby skills manual nope; echo $?` | `There is no skill "nope"` 和文件夹，然后是 `1` |
| `sideby skills manual release-notes --off --yes` | `✓ Let the AI use it too: release-notes` |

**面板**（在同一个终端里运行 `sideby ui`，打开 **Skills**）：

| 操作 | 应该看到 |
|---|---|
| 看「**只在你点的时候用**」 | 有 `deploy`，标着「**skill 自己设定的**」 |
| 点 `release-notes` 那一行最右边的眼睛 | 哪个 AI 会看不到它、哪个仍会看到。这时还没有移动 |
| 点「**只在我点的时候用**」 | `release-notes` 到了「**只在你点的时候用**」里，并出现「**撤销**」 |
| 点「**撤销**」 | `release-notes` 回到原来的位置 |

**真正的 Claude Code**（在你自己的主目录里，把 `release-notes` 换成你自己的 skill）：

| 操作 | 应该看到 |
|---|---|
| `sideby skills manual release-notes --yes`，再用 sideby 启动 Claude Code，问「你能用哪些 skill？」 | 回答里没有 `release-notes` |
| 在同一个会话里输入 `/release-notes` | skill 运行了 |
| `sideby skills manual release-notes --off --yes`，再开一个新会话，问同样的话 | 回答里有 `release-notes` |

## 排查问题

| 现象 | 原因 | 怎么办 |
|---|---|---|
| 列表里没有你的流程 | 文件用不了 | 运行 `sideby skills list`，它会写明原因，比如 `~/.config/sideby/workflows/ship.json is not used: it is not valid JSON. Fix it or delete it`。面板的「没能正常读取」里也有同样的内容 |
| 列表里没有你的流程，也没有写原因 | 文件名里有大写字母、空格或下划线，或者里面的 skill 在这个文件夹一个都用不了 | 按 `ship.json` 的样子起名。在同一个文件夹运行 `sideby skills list`，核对名字 |
| `There is no workflow "article" here` | 里面的 skill 在这个文件夹一个都用不了 | 到有这些 skill 的文件夹去，或在命令后面加 `--dir <文件夹>` |
| 提示文件没有生效：`it has no "skills" object` | 只写 `flow` 时，也必须有 `skills` | 加上 `"skills": {}` |
| 少了一个步骤或 skill | 这里没有这个 skill，它在这里被关掉了，它只能由 AI 启动，或名字写得不一样 | 在这个文件夹运行 `sideby skills list`。少的是节点时，再看它有没有写 `label` |
| 没有「**流程**」这个选项 | 能选的流程只有一套，或一套都没有 | 装几个 skill，或[自己写一套流程](#自己写一套流程) |
| 没有「**流程**」这个选项，但 `sideby skills workflow` 列出了两套以上 | 面板只看你的主目录，只读的面板也不能切换。Orca 插件也可能早于 0.79.0 | 在主目录运行这条命令，看到的就是面板看到的。用 `sideby update` 更新 |
| Orca 里一个步骤都没有 | 没有适合你的 skill 的流程 | 同上。`sideby skills workflow` 会说 `No workflow fits the skills here yet` |
| 显示的不是你选的那套 | 你选的那套在这个文件夹里没有能用的 skill | 不用管。[你的选择还在](#会显示哪一套)，到合适的文件夹会再显示 |
| 某套自带流程不见了 | 你有一个 id 相同的文件，或有 skill 的步骤不够 | 给文件改名，或看[每套至少要有几步](#sideby-自带的流程) |
| Orca 还显示旧的步骤 | 改文件时，这一页一直开着 | 切到侧栏的另一页再回来 |

## 给脚本用的 JSON

`sideby skills workflow --json` 输出流程列表：

```json
{
  "schemaVersion": 1,
  "action": "workflow",
  "workflows": [
    { "id": "ship", "name": "商城上线", "own": true, "skills": 2 },
    { "id": "common", "name": "Idea to ship", "own": false, "skills": 6 }
  ],
  "current": "ship",
  "changed": false,
  "applied": false
}
```

| 字段 | 含义 |
|---|---|
| `workflows` | 在这个文件夹里能选的流程，你自己的在前。`own`：是你写的；`skills`：在这里有几个不同的 skill |
| `current` | 这里正在显示的那套。一套都没有时不出现 |
| `chosen` | 你选的那套。由 sideby 选时不出现。你选的那套在这里没有能用的 skill 时，它和 `current` 不同 |
| `to` | 你要求的 id，或 `auto` |
| `previous` | 切换前选的那套，或 `auto`。撤销时把它交回给命令 |
| `changed` | 这条命令改变了你的选择，或加上 `--yes` 就会改变 |
| `applied` | 改动已保存 |

| 退出码 | 含义 |
|---|---|
| 0 | 列表已显示，切换已保存，或没有东西要改 |
| 1 | 这里没有这套流程（`"code": "not-found"`） |
| 2 | 命令写得不对，比如有不认识的选项 |
| 10 | 改动已显示，等 `--yes` |

`sideby skills list --json` 里有同样的 `workflows`，正在显示的那套的 id 是 `workflow`，它的步骤是 `flow`。下面只列这三个字段，省略了其余输出：

```json
{
  "workflow": "ship",
  "workflows": [
    { "id": "ship", "name": "商城上线", "own": true, "skills": 2 },
    { "id": "common", "name": "Idea to ship", "own": false, "skills": 6 }
  ],
  "flow": [
    {
      "branch": "",
      "steps": [
        { "step": 1, "nodes": [{ "label": "找 bug", "skills": ["review"] }] },
        { "step": 2, "nodes": [{ "label": "放到线上", "skills": ["deploy"] }] }
      ]
    }
  ]
}
```

没有合适的流程时，这三个字段都不出现。同一份输出里的 `problems` 列出没用上的文件和原因。Schema 见 [`skills-workflow.json`](../../schemas/skills-workflow.json) 和 [`skills-list.json`](../../schemas/skills-list.json)。

## 验收清单

需要 sideby 0.79.0 或更新的版本，主目录里至少有两个 skill；Orca 部分还要装好 Orca 插件。先用你自己的两个 skill 名存好 [`ship.json`](#自己写一套流程)。为了检查两套流程之间的切换，再复制一份存成 `ship2.json`，把名字改成「第二套」。

**终端**（在主目录里运行）：

| 操作 | 应该看到 |
|---|---|
| `sideby skills workflow` | `ship` 和 `ship2`，都标着 `yours`，有一个圆点 |
| `sideby skills workflow ship2 --yes` | `✓ Your skills now show 第二套.` |
| `sideby skills workflow ship; echo $?` | 从「第二套」换到「商城上线」的改动，然后是 `10` |
| `sideby skills workflow` | 圆点还在 `ship2`，因为没有保存 |
| `sideby skills workflow ship --yes` | `✓ Your skills now show 商城上线.` |
| `sideby skills workflow nope; echo $?` | `There is no workflow "nope" here.` 和能选的 id，然后是 `1` |
| `echo '{ no' > ~/.config/sideby/workflows/broken.json`，再运行 `sideby skills list --limit 1` | `broken.json is not used: it is not valid JSON` |

**面板**（运行 `sideby ui`，打开 **Skills**）：

| 操作 | 应该看到 |
|---|---|
| 看「**Orca 里的流程**」 | 选中的是「商城上线」 |
| 选「第二套」 | 提示「Orca 现在显示「第二套」。」，带「**撤销**」 |
| 10 秒内点「**撤销**」 | 又选中「商城上线」 |
| 展开「没能正常读取」那条提示 | 关于 `broken.json` 的那一行 |

**Orca**（**sideby Sessions** 的「**技能**」页）：

| 操作 | 应该看到 |
|---|---|
| 看「**流程**」 | 「商城上线」，下面是你的两个步骤，编号 1 和 2 |
| 选「第二套」 | 选项变成「第二套」；在终端运行 `sideby skills workflow`，圆点在 `ship2` |
| 收起步骤，打开「运行中」，再回到「技能」页 | 步骤还是收起的 |
| 在搜索框里输入步骤里的字，比如「线上」 | 那一步的 skill |
| 点进终端里的 AI，再点一个 skill | 写法出现在光标处，没有发送 |
| 点进一个文件，再点一个 skill | 这一行显示「已复制」 |
| 点进 Orca Chat，点两个 skill，再点进输入框粘贴 | 两行显示 1 和 2，输入框里有两个写法 |

**清理**：删掉 `broken.json`、`ship2.json`，不想留的话也删掉 `ship.json`，然后运行 `sideby skills workflow auto --yes`。
