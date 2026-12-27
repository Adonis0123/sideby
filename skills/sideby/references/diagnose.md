# Diagnose and repair

## Diagnose

Start read-only:

```sh
sideby list --json        # accounts: ref, family, kind (subscription|api), dir, login, loginProblem, identity.email, model, hostInstalled, problems
sideby doctor --json      # findings: level ok|warn|fail, account, item, code, message, hint, fixable
sideby quota --json       # per account: quota windows (5h, 7d, usedPercent, resetsAt, observedAt) and 7-day tokens
sideby plugins --json     # loaded plugins (setting names only, never values) and load errors
```

Narrow with an account or family: `sideby doctor claude:work --json`, `sideby doctor codex --json`, `sideby quota work --json`. On an ambiguity error, use the full ref from the candidates listed.

Shared Items the Main Account does not have are skipped: no Finding, not counted in `shared`. A directory such as `~/.claude-code-router` that holds neither `proxy.env` nor any Shared Item is not listed as an account.

| Signal | Meaning | What to do |
|---|---|---|
| `fail` / `warn` with `fixable: true` | Safe repair exists | Offer `doctor --fix` (see Repair) |
| `fixable: false` with a `hint` | sideby will not touch it on purpose (real file where a link belongs, API account item) | Show the hint; the user decides |
| `warn` `link.other-target` | The link resolves, but not to the Main Account's item; often deliberate | Mention it; change nothing unless the user asks |
| `fail` `link.dangling` | The link points at nothing | Show the hint (`ls -l <path>`); the user decides how to repair it |
| `fail` `symlink-forbidden` without `fixable` | The Host needs a real file here, but the link points somewhere other than the Main Account | Show the hint; sideby will not replace a link it did not create |
| `warn` `codex.mcp-oauth-keyring-shared` | A non-main Codex account enables a remote HTTP MCP server without top-level `mcp_oauth_credentials_store = "file"`, so OS keyring MCP OAuth entries may be shared across `CODEX_HOME` accounts | Regular file (`fixable: true`): offer `sideby doctor codex --fix`. Shared symlink (`fixable: false`): follow "Codex MCP OAuth warning" below |
| credential item, mode not 600 | `proxy.env`, `auth.json`, `.claude.json` readable by others | `--fix` resets the mode to 600 |
| `warn` `skill.outdated` (in `general`) | The installed sideby skill is for another sideby version | Offer `sideby update` (it updates the skill; see `update.md`) |
| name looks like a backup (`bak`, `backup`, `old`, `tmp`) | A stray directory was picked up as an account | Suggest adding its ref to `ignore` in `${XDG_CONFIG_HOME:-~/.config}/sideby/config.json` |
| `login: "not-needed"` (`key` in `sideby list`) | API account; it authenticates with `proxy.env` | Nothing to do |
| `loginProblem: { kind: "expired" }` in `list --json`, `warn` `login.expired` in `doctor` (`expired` in `sideby list`) | An Expired Login: the account is still signed in on disk, but its Host said the login expired (Claude Code: "Login reached its time limit" or "OAuth session expired and could not be refreshed", or its quota check reports no subscription quota where the account had quota before) and nothing has worked since. `sideby next`, Auto Handoff and pick commands skip it | Give the user `sideby login <ref>` (see `accounts.md`, "Sign in again after an expired login"); `doctor --fix` cannot fix it |
| `config key "<key>" is not one sideby <version> knows` (stderr of `sideby list`, text of `sideby doctor`) | The config has a key this sideby does not know: a newer sideby wrote it, or it is a typo. It is ignored; everything else works | Offer `sideby update`; if the user does not want the key, `sideby config unset <key>` (exit 10, then `--yes`) |
| `problems` on an account in `list --json` | A plugin failed while reading it (for example a settings file that is not valid JSON) | Show the message; the account itself still works |
| quota `unavailable` / `not-enabled` | Quota checks for that tool are off (config `quota.check.<family>: false`) or it runs in CI | Offer `sideby quota check <family> on` |
| quota `unavailable` / `no-session` | No session since the source was enabled | Ask the user to start one session with that account |
| quota `unavailable` / `no-source` | pi: the Host has no public source | Nothing to fix |
| quota `unavailable` / `fetch-failed` | Grok: its CLI could not get the quota | Follow `detail` (update Grok, `sideby login grok:<name>`), then `sideby quota grok --refresh` |
| quota `unavailable` / `api-account` | API accounts have no quota | Nothing to fix |
| quota `unavailable` / `unrecognized` | Host changed its file format | Report it; suggest filing an issue with the Host version |
| host not installed | Accounts exist but the CLI is missing | Point to the Host's install docs; do not install it unasked |

### Whose sign-in expired

For "which login expired" or a session that says "Login reached its time limit · Please run /login": run `sideby list --json` and name every account with `loginProblem.kind: "expired"`, with `loginProblem.since` (when its Host reported it). Claude Code, Grok and Antigravity CLI subscription accounts are checked; API accounts never are. For Grok, its quota check asking for a new sign-in while the account still has `auth.json` counts (Grok then stops at its sign-in screen); a Grok account signed in with an API key does not. Among Claude Code's messages, only the Host's own words "Login reached its time limit" or "OAuth session expired and could not be refreshed" count, in a session or in a quota check's answer; a `/login` hint, "Not logged in" or "Invalid API key" alone is not an expired login (a quota check that says "Not logged in" shows as `fetch-failed` with `sideby login <ref>` in `detail`). A Claude Code sign-in that is gone without any message also counts, from the quota check alone: the account has a kept good answer of its own from that check (a status line reading or another account's shared answer is not one) and Claude Code now reports none for it. The check runs on the account sideby asks: of the accounts of a same login that is regularly one of them (`quota.md`), so a sign-in lost in another directory of that login usually shows only once a session fails there. An account without such a kept answer is not marked that way (one billed through an API key or the Console answers the same), and neither of the next two shapes means an expired login. With no other reading it shows `fetch-failed` with `sideby login <ref>` in `detail`. With a status line reading of its own, its `quota` is `status: "ok"` with the failed ask in `fetchError`. With only another account of the same login to read from, its `quota` is that shared answer (`status: "ok"`, `from: <ref>`) and the failed ask does not show. A check that got no numbers at all (offline) marks nothing. `loginProblem.signedInAt` means the user already signed in again and sideby waits for the next session or quota check to confirm it. Then follow `accounts.md` to sign it in again.

Quota is only as fresh as each account's last session; `observedAt` says when it was recorded. A window whose `resetsAt` has passed has reset.

### Codex MCP OAuth warning

`codex.mcp-oauth-keyring-shared` (`warn`, item `config.toml#mcp_servers`) fires on non-main Codex accounts whose `config.toml` enables a remote HTTP MCP server (`url` starting with `http://` or `https://`, not `enabled = false`) without top-level `mcp_oauth_credentials_store = "file"`. Codex's default `"auto"` store prefers the OS keyring (such as macOS Keychain `"Codex MCP Credentials"`), which can be shared across `CODEX_HOME` accounts. This setting applies to MCP OAuth credentials only, not Codex's own CLI login (`cli_auth_credentials_store`, already `"file"` per account via `auth.json`).

Check whether the account's `config.toml` is a regular file or a symlink before recommending a change:

- **Regular file (`fixable: true`)**: typical for API accounts or accounts with their own `config.toml`. Explain the change and, after the user agrees, run `sideby doctor <ref> --fix` to set top-level `mcp_oauth_credentials_store = "file"` in that account's own file.
- **Symlink to the Main Account (`fixable: false`)**: typical for Codex subscription accounts. Doctor intentionally refuses to write through a symlink into `~/.codex/config.toml`.
  1. Check which Codex accounts share the Main Account's `config.toml` symlink (from `sideby list --json` and `sideby doctor codex --json`) and tell the user the full scope before changing anything.
  2. Explain both options: either set top-level `mcp_oauth_credentials_store = "file"` in the Main Account's `config.toml` (keeping the shared symlink so every linked account adopts the setting while each account's own `CODEX_HOME` determines where its MCP OAuth credential file lives), or route approved delegated OAuth servers through a Shared Auth Facade.
  3. Note that existing OS keyring MCP OAuth authorizations are not copied over; the user may need to re-authorize affected remote MCP servers in each account they use. Never sign in for the user, and never read, copy, or move credential files or keyring entries.
  4. Only after the user approves, update top-level `mcp_oauth_credentials_store = "file"` in the Main Account's configuration (through Codex's config interface or `~/.codex/config.toml`) while keeping the shared symlinks intact, then re-run `sideby doctor codex --json` (or `sideby doctor --json`) to confirm the warning is gone.

## Repair

1. Run `sideby doctor [ref] --json` and show the user every finding you plan to fix, grouped by account.
2. After the user agrees, run `sideby doctor [ref] --fix`, then `sideby doctor [ref] --json` again and report what is still open.
3. `--force` is only for `json-key` items (for example `.claude.json#mcpServers`) when a fix would remove entries the account already has. Never add `--force` without telling the user exactly which entries would disappear.

`--fix` never replaces a real file with a link, never re-points an existing symlink (wrong or dangling links are only reported), never writes through a link into the Main Account, and never changes credential contents. Findings it skips need a human decision; explain the hint, do not work around it with `rm` or `ln`.

`doctor` exits 1 only when a `fail` finding is left; warnings alone exit 0.

## Context tuning

`sideby tune [ref|family] --json` estimates, per model, the auto-compact threshold that spends the fewest tokens, from the account's last 7 days of local sessions. It is read-only and an estimate: each model has `reason` (`suggested` carries `suggestion.threshold`; the others say why there is none: `insufficient-calls`, `no-compactions`, `no-optimum` (the model window is below 100K, the lowest size Claude Code accepts), `unknown-model`, `already-best`, `observe-only`). Only Claude gets suggestions; Codex is observation only; Grok and pi return `no-source`. The analysis changes nothing. To use a suggestion run `sideby tune apply <ref> [tokens]`: it prints the file, the change and every account sharing that file (a linked `settings.json` is one shared file) and exits 10. Show that to the user in plain words, and only after a yes rerun with `--yes`. `sideby tune undo <ref> --yes` puts the old value back. Do not hand-edit `settings.json` for the user.

## Tasks and commands from SKILL.md

The full routing rows, with every example phrase and command.

- **Check whose sign-in expired ("which login expired", "哪个账号登录过期了", "登录过期", "Login reached its time limit", "Please run /login")**: `sideby list --json` (`loginProblem`), `sideby doctor --json` (`login.expired`)
- **Tune the auto-compact threshold ("which compaction setting costs the fewest tokens"), use the suggestion or undo it**: `sideby tune --json`, `sideby tune apply` (exit 10 first), `sideby tune undo`
