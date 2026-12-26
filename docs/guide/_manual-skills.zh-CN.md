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
