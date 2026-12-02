# Network check: stop Claude and Codex on the wrong network

Network Guard (spec §3.35, ADR-0053) checks the country a Host's requests leave from (its Egress): before sideby starts a Claude or Codex account, and before each prompt and tool call in a session sideby started. When the country is not one the user allows, or cannot be told, it stops and says what to do; inside a session it first asks again for up to about 30 seconds. It guards against a proxy that stopped or a node in the wrong country. It does not make use from a region the vendor does not support allowed; say so if the user seems to expect that, and never help hide where they are (time zone, fingerprints).

The reusable proxy, offline diagnosis, system probes, Network page/controller and fixed diagnostic facts live in https://github.com/Adonis0123/network-portal, and so does the check itself (`network-portal/egress`: trace, verdict, cache, retries, block messages). sideby supplies Guard targets and keeps its account model, Launch check, hooks, `Held`, Runtime, CLI, JSON schemas and Panel security/theme integration. The package never reads accounts or sideby config.

The switch and the allowed countries live in a settings file shared with other Network Guard tools: `~/.config/network-guard/config.json` (`$XDG_CONFIG_HOME/network-guard/config.json`), and results in `~/.cache/network-guard/`. sideby moved its old config `network` there once (it keeps a mark so it never does it again; a deleted file then means off); that section is no longer read. Change it only through `sideby network` or the Panel, never by editing the file. `sideby network --json` gives the path as `file`, and `problem` when the file cannot be used (`newer`: tell the user to run `sideby update`; `unreadable`: show them the file and its `reason`); Claude and Codex accounts are refused until then.

## See where requests leave from

```sh
sideby network --json         # the setting and the newest result per address, from the cache (no request)
sideby network check --json   # ask every address now
sideby network diagnose --json # offline system/route/listener/cache diagnosis (no trace)
```

Each `targets[]` row is one address sideby asks (`api.anthropic.com` for Claude, `chatgpt.com` for Codex) with `status` (`ok`, `blocked`, `unknown`, `not-checked`), `loc` (the country), `blockedByIp` (blocked because the exit IP is not in `allowIp` while the country is allowed) and the `accounts` checked there. The top-level `allowIp` lists the allowed exit IPs (empty: any). `accounts[].skip` says why an account is not checked: `api` (API accounts are never checked) or `third-party` (an endpoint set to a third party).

`network diagnose` is read-only and sends no `/cdn-cgi/trace`. In addition to the selected redacted process proxy, loopback listener and cached Guard state, its `system` facts report WARP state and Network health, macOS HTTP/HTTPS/SOCKS, PAC and automatic proxy discovery (`autoDiscoveryEnabled`) switches, the first default resolver's nameservers, and the default route. WARP Connected does not mean all traffic uses WARP. Non-loopback system proxy hosts are `redacted`; PAC URLs, exception names and DNS search domains are omitted. When a valid proxy dictionary provides no known Enable keys, including an empty `<dict>`/`<dictionary>` or one containing only other configuration keys, every known switch is off; provided switches are reported at their parsed values. Empty stdout or malformed output degrades that item to `invalid-output`, as do empty DNS and route results, instead of claiming everything is off or unconfigured. `localProxyCandidates` probes the common Clash/v2rayN ports 7897, 7890 and 10808: these labels do not identify a process, and TCP reachability does not prove the proxy protocol or upstream connectivity. Commands are fixed, offline, bounded and individually degraded; remote proxies are never resolved or connected, and no port is invented for a non-HTTP proxy that omitted one. Credentials, paths, queries and fragments are never returned or cached; the command also skips generic update and Unattended-ended notification side effects. `guardSupport: "unsupported"` means the current Guard cannot use that scheme: it supports HTTP CONNECT only. Tell the user to configure an HTTP proxy (v2rayN commonly exposes one separately from SOCKS) or direct connection; do not add a proxy protocol stack or switch the exit. Run `network check` only when the user wants a fresh online country result.

## Turn it on

Ask the user which countries their requests may leave from. Never choose for them, and never add the current country because it is current: on a wrong network that would allow the wrong country. Then:

```sh
sideby network allow US JP --json   # exit 10 with the change; rerun with --yes after they agree
sideby network on --json            # exit 10; rerun with --yes after they agree
```

`on` is refused while no country is allowed (`network-allow-empty`), and any change is refused while the settings file cannot be used (`network-config`; the message names the file and what to do). When another tool changed the file meanwhile, sideby reads it again and retries once, then fails with `network-conflict`: rerun the command. `sideby config set network.*` fails with `network-moved`; use `sideby network on|off|allow`. `sideby network off --yes --json` turns it off. Codes are two letters (ISO 3166-1 alpha-2): US, JP, SG, GB, DE.

Tell the user, once:
- Only sessions sideby starts are checked (`sideby run`, short commands, `sideby next`, Auto Handoff, AI Tasks). Running `claude` or `codex` directly is not.
- Codex runs the hook only after they trust it once: in that account type `/hooks` and trust `network-hook`. Until then Codex is checked only before starting.
- A Claude session started with its own `--settings` is checked only before starting.
- sideby asks the vendor's own `/cdn-cgi/trace` through the account's proxy settings, with no credential, and its cache keeps only the country and a hash of the address. The Panel has the same switch under **Settings › Network check**.

## Limit the exit IP too (optional)

Checking the country does not notice a proxy that moves to another node in the same country. When the user wants that caught (for example "不是这个 IP 就不能用"), add their exit IP: a request then goes through only when its country is allowed and its exit IP is in `allowIp`. An empty list means any IP; the list applies only while the check is on, and can be changed while it is off.

```sh
sideby network ip --json                   # the allowed exit IPs (no request)
sideby network ip lock --json              # asks api.anthropic.com and chatgpt.com for the IP now; exit 10 with the change
sideby network ip add 203.0.113.7 --json   # a typed one; exit 10
sideby network ip remove 203.0.113.7 --json
sideby network ip clear --json             # any IP again
```

Rerun each with `--yes` after the user agrees. `ip lock` adds every IP it found (`exits[]` says what each address saw; two when the proxy sends the vendors through different nodes) and fails with `network-unknown`, changing nothing, when neither answered: help them check the proxy first. A value that is not an IP address fails with `network-bad-ip`. At most 20 IPs: over that, adding fails with `network-ip-limit` and removing still works. When the file holds a value under `allowIp` that is not an address (typed by hand), `sideby network on` is refused with `network-bad-ip`, and while on the file reads as unreadable and everything is blocked; `sideby network ip remove '<that value>' --yes` (or `ip clear`) repairs it. Only lock an IP the user confirms is their intended node: on a wrong node that would allow the wrong IP. The IPs are kept in clear in the settings file and shown by these commands and the Panel; block messages and AI Task facts never show one, so do not paste them into other places unasked. The Panel has the same list under **Settings › Network check** (**Add current IP**, a box to type one, and a chip per IP to remove it).

## As an AI Task

The Panel's **Let AI help** (in the Network check dialog and on the wrong-network banner) starts the `network` AI Task (`sideby ask --task network`). Its prompt carries the switch, the allowed countries and the newest result per address (countries only, never an address). Follow it: run `sideby network check --json`, ask which countries, preview, then `--yes` after they agree.

**Diagnose connection** in the same dialog is manual and offline. **Let AI diagnose** starts the separate fixed `network-diagnose` task with only current errors, safe system facts, local proxy candidates, the redacted route, listener results and Guard check times. On the standalone Network page and its routes, the task accepts only facts returned by this server's `/api/network/diagnose`, rejects client-added or replaced facts, and writes the exact server-generated confirmed prompt without generating it again. The Accounts dialog and `sideby ask --task network-diagnose` keep their original entry behavior: the CLI gathers the same facts itself, and neither uses the standalone page's server-side facts snapshot or `confirmedPrompt` contract. The task excludes generic account, health, quota, version and attachment context, removes URL userinfo before preview or task-file writing, and is read-only: explain the facts and next step, never install a skill, change network settings, configuration, code or files, switch the exit, or automatically run an online check. Do not mix it with the `network` settings task.

## When something was blocked

A blocked Launch exits 1 with `code` `network-blocked` (wrong country, or an exit IP not in `allowIp`; the message then says so without naming an IP and points to `sideby network ip lock`) or `network-unknown` (could not tell). The block names the selected redacted proxy or `direct`; connection-refused wording is kept. Inside a session the prompt or tool call is stopped with the same reason, and the message says an older session may need restarting to inherit a changed proxy environment. In a Claude session, a message Claude Code made itself (a background task's result) that was stopped is kept and handed to the session once the network is right again, between `<sideby-held-message>` tags; a typed message is not, the user sends it again. Help the user check their proxy (is it running, which node), then run `sideby network check --json` to confirm. To go on once anyway, the user runs `sideby run <account> --ignore-network` (or `sideby next <family> --ignore-network`); never add it yourself without their say-so. When the user wants the check gone, show `sideby network off --json` (exit 10, a preview), then run it with `--yes` once they agree; sessions already running follow config at once, so no restart is needed.

## Tasks and commands from SKILL.md

The full routing rows, with every example phrase and command.

- **Stop Claude and Codex when the network is wrong ("网络不对时别让 Claude 用", "代理断了就拦住", "only allow US and Japan", "开网络检查"), see where requests leave from now, or a session says it was blocked**: `sideby network --json`, `sideby network check --json`, `sideby network allow <CC>... --json` and `sideby network on --json` (each exits 10 first; rerun with `--yes` after they agree)
- **Also limit the exit IP ("锁定出口 IP", "不是这个 IP 就不能用", "only allow my current IP"), or a block says the exit IP is not in the list**: `sideby network ip --json`, `sideby network ip lock --json` (adds the current exit IP), `sideby network ip add\|remove <ip>... --json`, `sideby network ip clear --json` (each change exits 10 first; rerun with `--yes` after they agree)
- **Diagnose Clash, v2rayN, direct, HTTP or SOCKS proxy connectivity without changing anything ("退出 Clash 就不能用", "v2ray 也看看", "诊断网络")**: `sideby network diagnose --json` (offline, read-only; redacted route, TCP listener and cached Guard state), or the fixed read-only `network-diagnose` AI Task
