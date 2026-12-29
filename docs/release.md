# 发布流程

日常发版只有一条命令；发布由 `.github/workflows/release.yml` 完成，本机不发布。

```sh
pnpm release patch    # 新功能用 minor
```

只在维护者要求时发版。发版前：

- `main` 最新一次 CI 是绿的。
- `node scripts/readme-assets.ts` 有输出时，先跑 `readme-assets` skill。发版途中它也会列出来，但不拦。

发完核对说明文件和 provenance（来源证明）：

```sh
npm view sideby readmeFilename       # 应为 README.md
npm view sideby dist.attestations    # 应有内容
```

## 发版失败怎么办

| 现象 | 处理 |
|---|---|
| tag 和版本号不一致 | 删掉这个 tag（远端删除需要 admin 绕过 ruleset），修好后重新发版 |
| `npm publish` 报 OIDC、`E403` 或 `E404` | 按下面「账号和仓库设置」逐字核对仓库名、workflow 文件名、environment 名 |
| `pnpm check` 失败 | 修好后发新的 patch 版本，不移动已有的 tag |
| npm 已发出，GitHub Release 失败 | 在 Actions 页面重跑失败的 job，不会重复发布 |
| 不确定有没有发出去 | 先跑 `npm view sideby versions`，已有这个版本就不重发 |

## 回滚

不用 `npm unpublish`：依赖这个版本的人会安装失败，版本号也不能再用。改为标记弃用，再发下一个 patch 版本：

```sh
npm deprecate sideby@<坏版本> "Broken: <一句话原因>. Use <新版本> or later."
npm dist-tag add sideby@<旧版本> latest    # 只在需要让 latest 暂时指回旧版本时
```

这两条命令需要 2FA，由维护者在浏览器里用 passkey 确认，交接方法见 [npm-release-guide](https://github.com/Adonis0123/npm-release-guide)。

## 账号和仓库设置

这些设置不在仓库里，没有检查会发现它们被改松。改动或排查时逐项核对：

| 位置 | 应有的设置 |
|---|---|
| npm Trusted Publisher | GitHub Actions，仓库 `Adonis0123/sideby`，workflow `release.yml`，environment `npm` |
| npm Publishing access | Require two-factor authentication and disallow tokens |
| npm Access Tokens | 没有能发布 sideby 的 token |
| GitHub environment `npm` | 只允许 `v*` tag；Required reviewers 可选 |
| GitHub tag ruleset `v*` | Active；限制创建、更新、删除，禁止 force push；只有 Repository admin 能绕过 |
| GitHub Actions 权限 | 默认只读，不允许创建和批准 PR |
| GitHub Advanced Security | 开启 Dependabot alerts 和 security updates |

```sh
npx npm@11 trust list sideby
gh api repos/Adonis0123/sideby/environments/npm
gh api repos/Adonis0123/sideby/rulesets
```

## 规则

- 不在本机发布。首发已经做完，没有例外。
- 不创建长期 npm token。
- 发布 job 不用缓存。
