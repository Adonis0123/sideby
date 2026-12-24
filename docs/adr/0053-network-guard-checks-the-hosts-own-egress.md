# 0053. Network Guard checks the Host's own Egress, and blocks when it cannot tell

Date: 2026-10-27 · Status: accepted, amended by ADR-0134 (what the model reads is English)

## Context

Users who are in a region Claude Code and Codex support often reach the vendors through a proxy or a company network. When the proxy stops or a node in the wrong country is picked, requests leave from another country, and the vendor may flag the account. Anthropic's rule is about where the person is ("Use by persons while physically located in an unsupported region", https://www.anthropic.com/legal/supported-regions); OpenAI says use from an unsupported country "may result in the account being blocked or suspended". A check on the Egress can only catch an accident for a user who is in a supported region; it cannot make other use compliant, and sideby says so wherever the feature appears.

sideby makes one request of its own, the Update Check (ADR-0021); quota readers make none (ADR-0003). Knowing the Egress needs a request: no local file says which country a proxy leaves from.

What others do (researched 2026-10-27):

- magpie (github.com/yetone/magpie) is a gateway in the request path. It looks at the Egress only when the user presses a proxy Test button (`cloudflare.com/cdn-cgi/trace`, `ip` and `loc`), and reacts to "location not supported" answers after the request was sent, by trying another member. sideby is not in the request path, and an answer after the fact is too late.
- claude-ip-guard (a Claude Code hook plugin) checks at `SessionStart` and lets the session through when the lookup fails. Claude Code's `SessionStart` cannot block ("the session or subagent proceeds"); `UserPromptSubmit` can ("Blocks the prompt, so it never reaches Claude"), and so can `PreToolUse`. Codex has the same events; `UserPromptSubmit` and `PreToolUse` block with exit 2, and non-managed hooks run only after the user trusts them in `/hooks`. Neither Host has a hook before every model request.
- IP services with datacenter or proxy flags (ipinfo, ip-api, ipapi.is) need a key, have low free limits, or have no HTTPS on the free tier.

Options considered:

- A local plugin per user, or a third-party hook per Host. Rejected: two configurations that disagree, and their default lets a session through when the lookup fails.
- Ask `cloudflare.com/cdn-cgi/trace`. Rejected: proxy tools that route by domain (Clash, Surge) can send it another way than the model requests.
- Watch the network and end sessions when it changes. Rejected: sideby never ends a Host (ADR-0010), and a proxy that switches nodes changes nothing on the machine.
- Ask `/cdn-cgi/trace` on the vendor's own API domain, through the Host's own proxy settings, at Launch and before each prompt and tool call, with a short cache. Chosen.

## Decision

- **Network Guard** (`CONTEXT.md`), off by default, config `network.guard` and `network.allow` (ISO country codes; it cannot be turned on with an empty list). Off, and in CI, it makes no request.
- It asks `https://api.anthropic.com/cdn-cgi/trace` for Claude, `https://chatgpt.com/cdn-cgi/trace` for Codex Subscription Accounts and `https://api.openai.com/cdn-cgi/trace` for Codex API Accounts on the official endpoint. API Accounts on a third-party base URL are not checked. The request goes through the Account's launch environment: the proxy variables the Host reads, with sideby opening the `CONNECT` tunnel through an `http://` proxy itself (Node's own `--use-env-proxy` depends on the Node version); a SOCKS or `https://` proxy counts as "cannot tell". It carries no credential, Account, path or identity, and times out after 3 seconds. Only `loc` is kept, and a SHA-256 hash of `ip` to tell that the address changed.
- **Blocks when it cannot tell.** A timeout, an error or a missing `loc` blocks like a country outside the list: a broken proxy is the usual reason, and letting it through is the risk the feature exists for. `--ignore-network` skips it for one Launch.
- **When.** Before every Launch sideby makes (run, next, Alias, Pick Command, Auto Handoff, AI Task, try, login, and `resume` running the Host unchanged, checked as the Main Account), and in sessions sideby starts through a new `network-hook` entry on `UserPromptSubmit` and `PreToolUse`, injected as Auto Handoff injects its hooks (Claude `--settings`, Codex `-c hooks.*`). The hook runs by absolute path (this Node and this sideby), because a missing or older `sideby` on PATH would fail it and a Host lets a failing hook pass. Nothing is written into a Host directory; sessions started without sideby are not covered, and sideby says so.
- **Speed.** Results are cached for 60 seconds per query URL and proxy setting, and dropped when the machine's network interfaces change. A prompt rechecks a result older than that at once (about 0.2 seconds); a tool call lets one action through while a detached process refreshes a result between 60 seconds and 5 minutes old, and rechecks at once beyond that or after a failed check. `network-hook` imports only leaf modules, like `handoff-hook`, but unlike it, it exits 2 to block.
- An address change is a notice (terminal at Launch, `sideby network`, the Panel), never a block.

## Consequences

- sideby makes a second kind of request of its own, only after the user turns the feature on. The vendor sees no more than the Host's own requests already show.
- A node switch inside a proxy tool is caught within about 60 seconds, not at once; one tool call may pass in that window.
- Codex sessions are covered in-session only after the user trusts the hooks once.
- Grok, pi and Desktop Apps are not covered in v1.

## Amendment (2026-10-29): ask again before blocking a session

"Blocks when it cannot tell" did not consider prompts the Host makes itself. Claude Code submits a background task's completion notification as a prompt; when `UserPromptSubmit` blocks it, the notification is dropped and never sent again, while a prompt the user typed can be. Observed on 2026-10-29 with sideby 0.30.2 and Claude Code: during a network outage of about one minute, three idle sessions each had their notification blocked by a 3-second timeout and stayed idle until the user typed again.

- Inside a session (`UserPromptSubmit` and `PreToolUse`), a check that cannot tell (an error, a timeout, an answer without `loc`) is asked again after waits of 1, 2, 4 and 8 seconds: at most five requests, all within 30 seconds; a try that would end past 30 seconds is not made. The first answer with a country decides. If every try fails, the hook still blocks: "cannot tell" stays a block, and the message says how many times and how long it tried.
- A country outside the list blocks at once, without asking again. A cached `ok` result is used as before.
- Before a Launch one request still decides: the user is at the terminal and can start again, and a Launch should not hang for half a minute. The detached refresh also makes one request.
- The hook must be given time for this. Claude Code waits 30 seconds for a `UserPromptSubmit` command hook by default and then lets the prompt through, so sideby now sets `timeout: 60` on its Claude network hooks. Codex waits 600 seconds for a command hook without a `timeout`, which is enough.
- Cost: during an outage a prompt or tool call waits up to about 30 seconds before it is blocked, instead of 3.

## Amendment (2026-11-16): hold a prompt the Host made itself, and hand it over later

Asking again covers only a check that cannot tell. When the exit is in a country outside the list the hook blocks at once, and a prompt Claude Code made itself (a background task's result) is then dropped for good: the session that waits for it stays idle, and a failed subagent is never heard of. Letting such a prompt through is not an option, because it starts a model request from an exit the user did not allow.

Tried with Claude Code 2.1.325 on 2026-11-16, an interactive session with an isolated `CLAUDE_CONFIG_DIR` and `ANTHROPIC_BASE_URL` pointed at a local server: a failed background command's notification reaches `UserPromptSubmit` with a `prompt` that starts with `<task-notification>`, and every hook of that submit gets the same `prompt_id`; when one command hook blocks it with exit 2, a second command hook of the same event with `asyncRewake: true` still runs, and its later exit 2 wakes the idle session with its stderr. That wake-up is itself submitted through `UserPromptSubmit`. A prompt the user typed goes back into the input box when blocked.

- Claude's `UserPromptSubmit` gets a second entry, `sideby network-hook claude Held`, with `asyncRewake: true` and a 5-hour `timeout`. It acts only on a prompt that starts with `<task-notification>` and has a `prompt_id`; for a typed prompt it ends at once and makes no request.
- The hook that checks the prompt tells `Held` what it decided through one file, `<state>/network/held/<first 32 hex of SHA-256(prompt_id)>`, holding `ok` or `blocked` and nothing of the prompt. `Held` waits up to 65 seconds for it (the 60 seconds Claude Code gives the checking hook, and a little more) and removes it; it waits for it also when the check is off by then, and hands over a prompt that was blocked just before the switch; a decision nobody read is removed after an hour. Without the file two processes would each ask the network and could disagree, which would drop the prompt or deliver it twice.
- While blocked, `Held` asks again after 15 seconds, 30 seconds, then every 60 seconds: one request each, the same `/cdn-cgi/trace` request without a credential. Before each it ends if the Host is gone, and hands the prompt over if the check was turned off. Only a new answer inside the list makes it exit 2, with a line that says why the message is late and the message itself between `<sideby-held-message>` tags (at most 8000 characters). The text stays in memory. After 4 hours 58 minutes it ends without a word.
- A wake-up that is blocked again is held again; only the text between the tags is kept, so it does not nest. The tags are read only in a prompt that starts as Claude Code's wake-up does (`<summary>Stop hook feedback</summary>`), so a notification that happens to contain them is handed over whole. The hooks stop waiting for their input after 5 seconds and then decide as if given none.
- The check, its words and its block for typed prompts and tool calls are unchanged. Nothing is let through that was blocked before.
- Codex has no background hook that can wake a session, so nothing is held there; whether Codex submits such prompts through `UserPromptSubmit` was not tried.
- Cost: one background process per blocked Host-made prompt for as long as the exit stays wrong, and one small request a minute from each.

## Amendment (2026-11-23): show the selected route and diagnose it offline

A block used to say only that the proxy might be off. When the user had already exited the proxy app, that omitted the useful fact: this process still selected its old proxy address. Show the route chosen for this check as `direct` or a URL reduced to scheme, hostname and port. Credentials, path, query and fragment never enter the message, logs, cache or AI facts. Keep connection-refused wording, retries, allowed countries and fail-closed behavior; inside a session, mention that an older session may need restarting to inherit a changed proxy environment. Never switch the exit automatically.

Add `sideby network diagnose [--json]` and the same Runtime operation behind a manual Panel button. It reads the existing cached Guard result and probes only a loopback proxy's TCP listener: a remote proxy is never resolved or connected, a non-HTTP proxy without an explicit port gets no invented default, and an IPv6 literal loses its URL brackets before the connection. Parse direct, HTTP and SOCKS/HTTPS settings the same way whether they come from Clash, v2rayN or another proxy app; never guess from the app name or port. `guardSupport` distinguishes `direct`, `http-connect`, `unsupported` and `invalid`: the current Guard supports HTTP CONNECT only, so an unsupported route names an HTTP proxy or direct connection as the next step without adding another proxy protocol stack. It sends no `/cdn-cgi/trace`, stores no proxy URL and changes no `networkOverview` grouping. The CLI entry skips generic update-check and Unattended-ended network or disk side effects for this command alone. A reachable listener proves only that a TCP connection opened, not that HTTP CONNECT, SOCKS or the upstream proxy works. `network check` remains the explicit online check, and opening the existing Network dialog keeps its current automatic-check behavior.

The separate fixed AI Task `network-diagnose` receives only current errors, the redacted route, listener results and Guard check times; the direct CLI entry gathers the same current facts. Generic account, health, quota, version and attachment context is excluded, URL userinfo is removed before both preview and task-file writing, and the fixed rules contain no skill-install or other write command. It uses the existing preview and confirmation, then the Preferred Terminal launch path. It is read-only and must not change network settings or code; the existing `network` settings task remains unchanged. No separate Network module, periodic diagnostic refresh, automatic online trace, DNS/TUN model or route switching is added.
