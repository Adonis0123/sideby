# 发布流程

sideby 用 npm trusted publishing 发布：GitHub Actions 用 OIDC 换一个短期凭据，自动附带 provenance（来源证明），仓库里不存任何长期 npm token。

npm 要求包已经存在才能配置 trusted publisher（网页和 `npm trust` 命令都是），所以 0.1.0 只能在本机手动发一次，之后全部走 tag。

维护者要求发版时，AI agent 可以执行除 2FA 确认以外的所有步骤：检查、`npm version`、推送 tag、发版后核对。需要 2FA 的步骤（本机首发、npmjs.com 设置、`npm deprecate`、`npm dist-tag`）由 agent 发起命令，维护者在浏览器里用 passkey 确认。

```mermaid
flowchart LR
  A[本机首发 0.1.0] --> B[npmjs.com 配置 trusted publisher]
  B --> C[Publishing access 禁用 token]
  C --> D[GitHub environment npm + tag ruleset]
  D --> E[推送 v0.1.0 tag，生成 GitHub Release]
  E --> F[日常：npm version + push tag]
```

## 一、首发（只做一次，作者确认后再做）

### 1. 准备

1. 在 npmjs.com 开 2FA，再在本机登录：

   - 2FA 只能用 passkey 或 USB 安全钥匙。npm 从 2025-09 起不再允许新设身份验证器 App（TOTP）。passkey 存在会跨设备同步的地方（Google Password Manager 或 iCloud Keychain），设完后生成 recovery codes 存进密码管理器。
   - 本机登录和之后需要 2FA 的命令都会打开浏览器，用 passkey 确认，不输一次性密码：

   ```sh
   npm login --auth-type=web
   npm whoami
   ```

2. 确认包名没被占用。返回 `E404` 才能继续；有返回内容说明已被占用，需要先改 spec 里的包名再继续：

   ```sh
   npm view sideby
   ```

3. 确认 GitHub 仓库 `Adonis0123/sideby` 已建好、`main` 已推送，本地工作树干净，`package.json` 的 `version` 是 `0.1.0`：

   ```sh
   git status --short          # 应无输出
   node -p "require('./package.json').version"
   ```

### 2. 检查与构建

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm build
```

### 3. 核对发布清单

```sh
npm pack --dry-run
```

逐项核对输出的文件列表：

- 只有 `dist/`、`schemas/`、`skills/`、`README.md`、`README.zh-CN.md`、`LICENSE`、`package.json`。这一步是 `npm pack --dry-run`，两份 README 都在。真正发布时脚本会先把 `README.zh-CN.md` 挪开（发完放回），registry 上的说明来自 `README.md`，见下面「说明文件」。
- `dist/` 里只有 `.js` 和 `.d.ts`，没有 `.ts` 源码，没有 `*.test.*`、`fixtures/`。
- 没有 `.env`、`proxy.env`、`auth.json`、`.review-handoff/` 之类的文件。

也可以用命令查 `.ts` 源码（输出 `[]` 才对）：

```sh
npm pack --dry-run --json | node -e 'const [p] = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(p.files.map((f) => f.path).filter((x) => x.endsWith(".ts") && !x.endsWith(".d.ts")))'
```

### 4. 发布

```sh
node scripts/pin-english-npm-readme.ts --publish    # 内部是 npm publish --access public；打开浏览器，用 passkey 确认
npm view sideby version                             # 应为 0.1.0
npm view sideby readmeFilename                      # 应为 README.md
```

### 说明文件

`sideby@0.3.0` 在 npm 上的 `readmeFilename` 是 `README.zh-CN.md`。包里的 `README.md` 仍是英文，npmjs.com 显示的是 registry 文档里的 `readme` 字段，不是 tarball 里的文件名。

npm 用 `{README,README.*}` 找说明，取第一个像 Markdown 的文件。`README.zh-CN.md` 也符合。glob 依赖的 path-scurry 把每个目录项插到列表头部，顺序和 `readdir` 相反，所以中文文件排在前面。只在 `package.json` 里写 `readmeFilename` 不够：`readme` 为空时这次选择会再跑一遍并盖掉它。

`scripts/pin-english-npm-readme.ts` 在发布前把 `README.md` 的正文写进 `package.json` 的 `readme`，把 `readmeFilename` 设为 `README.md`，并把 `README.zh-CN.md` 挪到 `.git` 里的临时目录。`postpublish` 和 `--publish` 的 `finally` 都会放回。挪开中文文件是为了 `pnpm publish`：它在 `prepublishOnly` 之前就读了 manifest，打包时用这份旧 manifest 盖过磁盘上的 `package.json`，再执行 `npm publish --ignore-scripts`。tarball 里如果还有 `README.zh-CN.md`，这次扫描仍会选中文。不能把 `embed-readme=true` 写进提交的 `.npmrc`，leak-check 把 `.npmrc` 当成凭据文件。

发布前可以确认选择，结束时工作区应无改动：

```sh
node scripts/pin-english-npm-readme.ts --check
git diff
```

本机首发没有 provenance，这是正常的；之后 CI 发的版本才有。

新包首发时，registry 先建一个公开的占位版本 `0.0.0-stage`，`npm publish` 返回 202 并提示「Your package is being processed」。约 1 分钟后 `0.1.0` 出现并成为 `latest`；在那之前 `npm view sideby version` 显示 `0.0.0-stage`，不要重发。

### 5. 首发失败怎么办

| 现象 | 原因 | 处理 |
|---|---|---|
| `E403`，提示包名和已有包太像，或没有权限 | 包名被占用或被 npm 判为近似名 | 不要换个名字直接发；先改 spec 和 `package.json`，再从第 1 步重来 |
| `E402 Payment Required` | 漏了 `--access public` | 加上参数重发 |
| `EOTP` 或浏览器确认超时 | 2FA 没在时限内完成；`https://www.npmjs.com/auth/cli/…` 链接几分钟就过期 | 重新执行命令，拿到新链接后马上用 passkey 确认 |
| `EOTP`，没出现浏览器链接 | 命令不在终端里跑（例如 AI agent 的后台命令），npm 不走浏览器确认 | 套一层伪终端：`script -q /dev/null node scripts/pin-english-npm-readme.ts --publish`，再打开它打印的 `https://www.npmjs.com/auth/cli/…` |
| 网络中断，不确定有没有发出去 | — | 先跑 `npm view sideby versions`；已经有 0.1.0 就不要重发 |
| 发出去了，但内容有问题 | — | 不要 unpublish；按下面「回滚」处理，然后发 0.1.1 |

### 6. 在 npmjs.com 配置 trusted publisher

2026-10-08 已用 npm 11.21 的命令配好，等同下面的网页操作：

```sh
npx npm@11 trust github sideby --file release.yml --repo Adonis0123/sideby --env npm --allow-publish --yes
npx npm@11 access set mfa=publish sideby    # Require 2FA and disallow tokens；要浏览器确认
npx npm@11 trust list sideby                # 复查
```

`trust list` 显示的权限是 `createPackage` 和 `createStagedPackage`，即允许 `npm publish`，也允许 `npm stage publish`。

网页上的做法：打开 npmjs.com 上 `sideby` 包的 **Settings**：

1. **Trusted Publisher** 选 **GitHub Actions**，填：
   - Organization or user：`Adonis0123`
   - Repository：`sideby`
   - Workflow filename：`release.yml`
   - Environment name：`npm`
2. **Publishing access** 选 **Require two-factor authentication and disallow tokens**。这样任何 token 都发不了包，只剩 trusted publishing 和本人带 2FA 的手动操作。
3. 保存后，如果本机或其他地方还有为 sideby 建的 automation token 或 granular token，在 **Access Tokens** 里删掉。

### 7. 在 GitHub 配置仓库

2026-10-08 已按下面各项配好（Required reviewers 未开：tag 推送后自动发布）。复查可用 `gh api repos/Adonis0123/sideby/environments/npm`、`gh api repos/Adonis0123/sideby/rulesets`。

在 `Adonis0123/sideby` 的 **Settings** 里：

1. **Environments** → 新建 `npm`：
   - **Deployment branches and tags** 选 **Selected branches and tags**，添加一条 **Tag** 规则，模式 `v*`。这样只有 `v*` tag 触发的 job 能用这个 environment。
   - 可选：**Required reviewers** 加上自己，每次发布前在 Actions 页面点一次批准。
2. **Rules → Rulesets** → **New tag ruleset**：
   - Target：包含模式 `v*`。
   - 规则：勾选 Restrict creations、Restrict updates、Restrict deletions、Block force pushes。
   - Bypass list：只加 Repository admin。
   - Enforcement status：Active。
3. **Actions → General → Workflow permissions** 选 **Read repository contents and packages permissions**，不勾选允许 Actions 创建和批准 PR。
4. **Advanced Security**（旧名 Code security）里开启 **Dependabot alerts** 和 **Dependabot security updates**。版本更新由仓库里的 `.github/dependabot.yml` 负责，每周检查 GitHub Actions 和 npm 依赖。

### 8. 补 0.1.0 的 tag 和 GitHub Release

```sh
git tag v0.1.0
git push origin v0.1.0
```

`release.yml` 会跑完检查和构建，发现 `sideby@0.1.0` 已经在 npm 上，就跳过 `npm publish`，接着由 `github-release` job 生成 GitHub Release。这一步也顺带验证了 environment、OIDC 和 tag ruleset 的配置。

## 二、日常发版

前提：在 `main` 上，工作树干净，最新一次 CI 是绿的。

```sh
git switch main
git pull --ff-only
pnpm release patch    # 新功能用 minor
```

`pnpm release`（`scripts/release.ts`）先确认在 `main`、工作树干净、没有落后 `origin/main`，然后依次：

1. `npm version <patch|minor> -m "🔖 chore(release): v%s"`；
2. `git push --atomic origin main refs/tags/v<版本号>`：只推这次的 tag，`--follow-tags` 会把本地其他没推过的附注 tag 一起推上去；
3. 每 15 秒问一次 registry，直到 `latest` 变成新版本（最多等 25 分钟；超时就去看 GitHub 上的 Release workflow）；
4. 全局 `sideby` 还挂着 `pnpm local` 的本地构建（ADR-0024）时，自动执行 `pnpm local --off`，换成刚发布的 npm 包，后台 Panel 随之重启。不是本地构建时，提示用 `sideby update`。

它自己不发布：发布仍由 `release.yml` 完成。手动做也可以：`npm version` 加 `git push --atomic origin main refs/tags/v<版本号>`，等发布完成后再跑 `pnpm local --off`。`--off` 会对比之前留下的 npm 包和 registry 上的 `latest`：留下的那份更旧（发版后总是这样）就安装 `latest`，不会退回旧版；连不上 registry 时才放回留下的那份。

`npm version` 先跑 `preversion`（`scripts/readme-assets.ts`），列出可能过期的 README 截图、GIF、banner、开场视频和文案。它只提醒、不拦发版；有输出就先让 agent 跑 `readme-assets` skill，处理完再发版。接着它会改 `package.json` 的版本号，并运行 `version` 脚本（`scripts/sync-skill-version.ts`），把 `skills/sideby/SKILL.md` 的 `metadata.version` 改成同一个版本，两者一起提交一次；`version` 脚本还会运行 `scripts/orca-catalog.ts`（需要本机有 Orca 的命令行），把这次提交和插件内容的哈希写进仓库根的 `orca-catalog.json`，作为第二次提交，`v<版本号>` tag 打在第二次提交上（ADR-0152）。版本不一致时 `pnpm check` 会失败。推送后 `release.yml` 依次执行：

1. `publish` job（environment `npm`，权限 `actions: read`、`contents: read` 加 `id-token: write`，不用任何缓存）：
   - 升级到最新 npm，并确认版本不低于 11.5.1。
   - `pnpm install --frozen-lockfile --ignore-scripts`。
   - 确认 tag 等于 `v` 加 `package.json` 里的版本号，不一致就失败。
   - 看 tag 前一个提交（推送前的 `main`）在 CI 里是否已经通过，以及版本提交是否只改了 `package.json` 和 `skills/sideby/SKILL.md` 里的版本号那一行。两条都满足就跳过 `pnpm check`，只跑版本一致性测试（`src/core/skill-version.test.ts`），因为其余检查 CI 刚跑过，一次发版从约 3 分钟缩到约 1 分钟；有一条不满足（比如不是用 `pnpm release` 打的 tag，或查不到 CI 结果）就照常跑 `pnpm check`。
   - `pnpm build`，然后 `node scripts/pin-english-npm-readme.ts --publish`（内部是 `npm publish --access public`）。provenance 由 trusted publishing 自动生成，不传 token。
2. `github-release` job（权限 `contents: write`）：用 changelogithub 按 emoji 前缀的 commit 生成发布说明。

发完检查：

```sh
npm view sideby version
npm view sideby readmeFilename       # 应为 README.md，不是 README.zh-CN.md
npm view sideby dist.attestations    # 有内容说明 provenance 已生成
```

npmjs.com 的包页面上也应该能看到 provenance 标记。

### 发版失败怎么办

| 现象 | 处理 |
|---|---|
| tag 和版本号不一致 | 删掉这个 tag（`git tag -d vX.Y.Z`，远端删除需要 admin 绕过 ruleset），修好版本号后用 `npm version` 重新打 tag |
| `npm publish` 报 OIDC 或 `E404`/`E403` | 对照第 6、7 步检查 trusted publisher 的仓库名、workflow 文件名、environment 名是否完全一致 |
| `pnpm check` 失败 | 修好代码后发一个新的 patch 版本，不要移动已有的 tag |
| npm 已发出，GitHub Release 失败 | 在 Actions 页面重跑失败的 job；`publish` 会因版本已存在而跳过发布 |

## 三、回滚

不用 `npm unpublish`。撤回会让依赖这个版本的人安装失败，而且同一个版本号以后再也不能用。

```sh
npm deprecate sideby@0.1.3 "Broken: <一句话原因>. Use 0.1.4 or later."
```

然后修复问题，按日常流程发下一个 patch 版本。如果需要让 `latest` 暂时指回旧版本：

```sh
npm dist-tag add sideby@0.1.2 latest
```

这两条命令都在本机执行，需要 2FA。

## 四、规则

- 除首发外，不在本机执行发布。本机首发和 CI 都用 `node scripts/pin-english-npm-readme.ts --publish`，不要直接跑 `npm publish`。
- 不创建长期 npm token，不在 workflow 里用 `pull_request_target`。
- workflow 里的 action 全部固定到完整 commit SHA，行尾注释版本号。Dependabot 升级 action 时会一起更新 SHA 和注释。
