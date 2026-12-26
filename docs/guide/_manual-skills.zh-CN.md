## 只在你点的时候用

有些 skill 你只会自己叫：发版时点一下 `release-notes`，从来不想让 AI 替你决定。把它移到「**只在你点的时候用**」，AI 就看不到它了，你照样能叫它，写法不变。

每次会话开始时，AI 会读一遍所有 skill 的名字和描述，好自己挑着用。对只由你来叫的 skill，这有两个坏处：

- 每次会话都占上下文的位置，哪怕你在那次会话里根本不用它。
- AI 可能在不该用的时候用了它。

想让 AI 自己想起来用的 skill 就别移，比如改完代码后找 bug 的那种。

> [!IMPORTANT]
> 目前只有 Claude Code 能做到：你移过去的 skill 对 AI 隐藏，你叫它时仍然能运行。[其他 AI 仍会看到它](#每个-ai-会怎么处理)。

### 移过去，再移回来

| 在哪里 | 移过去 | 移回来 |
|---|---|---|
| Orca | 在「**技能**」页那个 skill 的行上，选「**只在我点的时候用**」 | 在「**只在你点的时候用**」里它的行上，选「**让 AI 也能用**」 |
| 面板 | 在 **Skills** 页，做法一样 | 做法一样 |
| 终端 | `sideby skills manual release-notes --yes` | `sideby skills manual release-notes --off --yes` |
| 你的 AI | 「release-notes 只在我叫的时候用」 | 「让 AI 也能用 release-notes」 |

Orca 和面板会先显示改动，再保存；保存后可以点「**撤销**」。在终端里，不加 `--yes` 就能先看改动。这时命令什么都不保存，退出码是 10：

@@PREVIEW@@

加上 `--yes` 才保存：

@@APPLIED@@

不写名字时，命令列出只由你来叫的 skill：

@@LIST@@

可以一次写几个名字，也可以照你平时叫它的写法写：`/release-notes`、`$release-notes`、`/skill:release-notes` 都行。`$release-notes` 要放在单引号里，不然 shell 会把它替换掉。

有三点要知道：

- **从下次会话起生效。** 正在运行的会话保持原样。
- **只管 sideby 启动的会话**，比如用 `sideby run` 启动的。不经过 sideby 启动的 AI，照旧看到所有 skill。
- **所有账号、所有文件夹共用一个选择。** sideby 把名字存在自己的 [`config.json`](configuration.zh-CN.md) 里，键名是 `manualSkills`。它不会改你的 skill，也不会改各个 AI 的文件夹。

### 每个 AI 会怎么处理

| AI | 你移过去的 skill | 自己的文件里就写明的 skill |
|---|---|---|
| Claude Code | 看不到。`/release-notes` 仍然能运行 | 看不到 |
| Codex | 仍会看到 | 仍会看到 |
| Grok Build | 仍会看到 | 看不到 |
| pi | 仍会看到 | 看不到 |
| Antigravity CLI | 仍会看到 | 仍会看到 |

Codex 可以在一次会话里关掉某个 skill，但关掉后 `$release-notes` 也不起作用了。叫不动的 skill 没有用，所以 sideby 让它开着。至于 Grok Build、pi 和 Antigravity CLI，sideby 没有办法只在一次会话里隐藏 skill 又让你叫得动。清单里会写明哪个 AI 仍会看到它。

以上用 Claude Code 2.1.358 和 Codex 0.180.0 试过，日期是 2026-12-26。

### 自己就写明的 skill

skill 的作者可以在 `SKILL.md` 开头写 `disable-model-invocation: true`。这样的 skill 一开始就在「**只在你点的时候用**」里，标着「**技能自己设定的**」。这一行属于 skill 自己，所以 sideby 不能把它移回来。想让 AI 也能用它，就从它的 `SKILL.md` 里删掉这一行。

### 同时设了技能范围时

如果 [`skillScopes` 或 `repoSkills`](configuration.zh-CN.md) 已经在某个文件夹里隐藏了一个 skill，以更严的设置为准。在那里被关掉的 skill 还是关着，你在那里也叫不动它。「**让 AI 也能用**」只收回你在这里做的选择。

### 手动 skill 不对劲时

| 现象 | 原因 | 怎么办 |
|---|---|---|
| AI 还是会自己用它 | 会话在你移动之前就开始了，或者不是 sideby 启动的 | 用 sideby 开一个新会话 |
| AI 还是会自己用它，而且不是 Claude Code | [那个 AI 仍会看到它](#每个-ai-会怎么处理) | 在 Claude Code 里用这个 skill，或告诉 AI 不要用它 |
@@TROUBLE@@
| 行上没有「**让 AI 也能用**」 | [skill 自己写明的](#自己就写明的-skill) | 从它的 `SKILL.md` 里删掉那一行 |

### `sideby skills manual` 的 JSON

@@JSON@@

### 检查手动 skill

@@CHECK@@
