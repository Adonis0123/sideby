# Handoff: keep working on another account

Use this when the user says an account hit its 5-hour or weekly limit ("usage limit reached", "rate limited", "resets at …") and wants to keep working, or asks which account has room. sideby recommends the account of the same family with the most room per running session, and the user starts it. Only Auto Handoff, which the user turns on in the config, moves a running task by itself (see below).

## Steps

1. Run `sideby next <family> --json` (`claude` or `codex`). It only recommends; it starts nothing. When the user wants a certain model ("which account still has Fable?"), name it: `sideby next <family> --json -- --model <m>`, and keep the same `-- --model <m>` in the command you give them in step 3.
2. Tell the user the pick and why, from `pick` and `accounts`:

   | `state` | Meaning | Can be picked |
   |---|---|---|
   | `ready` | Subscription account with every live window under its own limit. `pressure` is its fullest live window in percent; `limitUse` is the percent of its own limit that its closest window has used, and `window` names that window (`label`, `usedPercent`, `limit`) | Yes: an `expiring` one first, then the most room per running session, `(100 − limitUse) / (liveSessions + 1)` |
   | `unknown` | No quota data yet (not asked yet, quota checks are off, or the ask failed) | Yes, after `ready` |
   | `api` | API account, pay per use | Only with `--include-api` |
   | `full` | A live window is at or past its own Takeover Limit: a 5-hour window at the Auto Handoff threshold − 10 (85% by default), a weekly or longer window at the threshold (95% by default); `resetsAt` is when it is usable again | Only as a last resort, see below |
   | `logged-out` | Needs `sideby login <ref>` | No |

   `liveSessions` counts the sessions running on the account's login (any app started them) plus picks sideby made in the last two minutes that have not shown up yet, so tasks started together spread over the accounts. `expiring` on a `ready` entry is a weekly (or longer) window that resets within 24 hours while every window is still at least 10 points under its limit: that room is lost at the reset, so the account goes first. `reason` on the plan says why the pick won: `expiring` ("claude:006's weekly quota resets tomorrow with 23% left, so it goes first") or `room` ("claude:002 has the most room per running session").

   When no subscription account is `ready` or `unknown`, the pick is the `full` one with no window used up (`pressure` under 100%) and the lowest `limitUse`, ahead of API accounts, and the plan has `tight: { limit, longLimit }` (the 5-hour and the weekly limit). Tell the user every account is past its limit and the pick has the most left (for example "every claude account is past its limit; claude:008 has the most left, its 5-hour window at 88%"), so they know it may run out soon. Auto Handoff never does this.

   The two limits differ because one full 5-hour window costs only about a fifth of a week: a week at 87% is still `ready` and yellow, not red. When the user asks why such an account was picked, say that.

   Each entry's `windows` lists every counted window not reset yet (`label`, `usedPercent`, `resetsAt`): say what is left in each, such as "claude:002 has 72% of its 5-hour window and 40% of its week left". The Panel's top line, **Best to use now**, shows the same pick and numbers for one tool and starts it on a click; point a user who is not in a terminal there.

   Each entry's `observedAt` says when its quota was recorded (`quotaFrom` when it was read from another account of the same login). An entry with `sameLoginAs` is signed in as the same login as the account you run in: it shares that quota and is never picked. If `hasQuota` is `false`, no account has quota data: the pick is only a guess, so say so and suggest turning quota on (see the routing table in SKILL.md) or letting the user choose.
3. Give the user the command to run in their own terminal: `sideby next <family>` (starts the pick) or `sideby run <pick>`. Host arguments go after `--`. Do not run it yourself.
4. Offer a handoff note: the new session starts empty, because each account keeps its own sessions. Write a short note the user can paste into it: the goal, what is done, what is in progress, the files involved, and the next step.

## When nothing can be picked

`pick` is `null` and the exit code is 1:

- Every signed-in account has a window used up (100%): tell the user `earliestReset.ref` comes back at `earliestReset.at`.
- Accounts `logged-out`: the user can sign in with `sideby login <ref>`.
- Only `api` left: ask whether they want to pay per use before suggesting `sideby next <family> --include-api`.

## Other answers

- Error `code: "no-quota-source"` (pi, or a plugin family without quota): the Host publishes no quota. The message lists the family's accounts; let the user choose one for `sideby run <ref>`.
- Error `code: "no-accounts"`: the family has no account yet; see creating accounts.
- Many `unknown` Claude accounts: Claude quota checks may be off or failing. `sideby quota claude --json` shows `not-enabled` (turn them on with `sideby quota check claude on`) or `fetch-failed` with the next step in `detail`.
- Host arguments the user wants (another model, say) go after `--`: `sideby next claude -- --model opus`.
- Quota is only as fresh as its `observedAt`. Do not promise an account has room; say what the data shows and when it was recorded.

## Auto Handoff (the user turns it on)

A Claude chat in Orca ("Account limit hit" on its card) takes part as well: with `auto` and `sameFamily` on, the next Claude account goes on in the same chat by itself, and a message in the chat names the brief. When a chat stopped at its limit and did not go on, check in this order: `sideby handoff status --json` (is `auto` on, is the claude family `ready`; its `chats` list the ones standing still: `waiting` means no other Claude account can take over yet (all used up, or `sameFamily` is off) and it goes on by itself once one can, `not-started` means Orca did not start it again, and any message in that chat does), whether another Claude account has room (`sideby next claude --json`: a chat moves only between Claude accounts and never waits for a reset, so `overview.takeover`, which is for terminals, may say something else), then whether the chat was started before sideby was updated: any new message in it makes Orca start it again once its old process has ended. Codex, Grok and Antigravity chats in Orca do not take part.
Orca has its own **Switch accounts automatically** (Settings > AI Provider Accounts, off by default), which moves chats between accounts saved in Orca. When `sideby handoff status --json` gives `orcaClaudeAccounts`, both may act on one Claude chat if that switch is on (sideby cannot see it): ask the user to look, and to turn it off or pause the Claude accounts in Orca. Never change Orca's settings yourself.
"Your message was not sent" with "Claude isn't signed in" on an Orca chat: that account's sign-in is gone. With `auto` and `sameFamily` on, the chat starts in the next Claude account by itself; when it did not, `sideby handoff status --json` lists it (`chats[].reason: "login"`) or says why nobody can take over. Give the user `sideby login <ref>` either way.
Orca says an agent's Command "must start with a program Orca can find" although it starts with `sideby`: npm takes the `sideby` command away while it swaps in another version (0.35 s on an idle Mac, a few seconds on a busy one, npm 10 on 2026-12-28). Check `command -v sideby`; when it is there, start the agent again and change no setting.

With config `"handoff": { "auto": true }`, a session sideby started hands its task to the next account when quota runs low; see the guide's Auto Handoff section for the settings. If you are in such a session (the environment has `SIDEBY_HANDOFF_RUN`):

- When sideby tells you the quota is at 80%, write the handoff brief at the path it names and keep it current (do not tell the user that another account will take over; sideby decides that and says so itself): start with a short `# <task title>` heading naming the real task (sideby carries it as the session title when the Host has no title yet) in the user's language, then, in English, the goal, what is done, the remaining steps, key decisions and why, the files that matter. Reference specs, ADRs, commits and diffs by path; list the skills the next agent should use; never include keys, passwords or personal data. Name the language the user writes in, so the next agent answers in it, and quote the user in their own words. Copy any standing permission or limit the user gave word for word, untranslated, saying where it comes from (a file's path, or the user's message), and add no limit the user did not give. When the session's first message is an orchestrator's dispatch (an Orca worker preamble with a Task ID, a Dispatch ID and `orca orchestration` commands), copy its task and dispatch ids, its terminal handle and its ask and report commands word for word: they are not keys or personal data, and the next account needs them to report to the orchestrator.
- When it says a window is about to run out (the message names it, such as "weekly (7d) quota is at 98%"; each window hands over at its own pace, ADR-0032), finish the current step, update the brief, and end your turn. sideby starts the next account from it.
- End the brief with the line `<!-- handoff brief complete -->` once it is complete. Without it sideby asks once more, then adds its own records under what you wrote.
- When a user asks why a session handed over "with 95% left": the 5-hour and weekly windows are separate, and the fullest one decides when to hand over. Run `sideby quota` and read both windows. Which account takes over is judged per window: a 5-hour window stops it at 85%, a weekly one at 95% (with the default threshold).
- When the user asks to hand over now, update the brief, run `sideby handoff ready` (add `--brief <file>` when the user's own handoff tool wrote one), and end your turn. Tell the user the account it prints, not what `sideby next` says: the chain goes back to an account it already used only once the quota window that account handed over for has reset, or, for an account handed over from by hand, once its own quota shows room (not while its quota is unknown). When the user names an account ("go back to cc008"), run `sideby handoff ready --to <account>`; it works for an account this chain already used. When the quota is about to run out and sideby says the session will wait for the reset, the user can move on at once by typing `! sideby handoff ready` in the session (the model cannot answer at the limit); the same works when the session hit its limit and no account could take over then, once one can. Tell them so if they ask why nothing moved.

### Turning it on for the user

1. Run `sideby handoff status --json`. Read `auto`, `sideby` (is the `sideby` on PATH able to run the hook), each family's `starts`, `ready`, `problems` and `notes`, and `nextSteps`.
2. Tell the user what Auto Handoff does, that it is off by default, and the risk: hand-over between two subscriptions of one vendor (`--same-family`, cc001 → cc002) is the kind vendors may act on. Add `--same-family` only when the user asks for it. Other AI tools take over only with `--other-ai` (order with `--ai-order claude,codex`), and API accounts only with `--api`: they are billed per request and sideby does not cap spending, so say so and add `--api` only when the user asks. Ask which accounts each family should hand over to if they care about the order (`--order claude=codex001,cc002`; accounts or short commands, any family).
3. Run `sideby handoff enable [flags] --json`. Exit 10 means the config change was shown: show the user `diff`, ask, and only after a clear yes run the same command with `--yes`. It writes only the `handoff` key of the config and returns `nextSteps`.
4. Work through `nextSteps` in order. `sideby quota setup claude` and `sideby handoff setup grok` also exit 10 first: ask before adding `--yes`. `sideby quota setup claude` also shows up when Claude's quota is on but stops updating while a session waits on background agents; it then adds only `statusLine.refreshInterval`. `npm i -g sideby` installs or upgrades sideby on PATH; ask first. Codex needs the user to trust sideby's hooks once per account (`/hooks` in Codex); you cannot do that for them.
5. Run `sideby handoff status --json` again and report which families are `ready`.

To turn it off: `sideby handoff disable --json`, then `--yes` after the user agrees; the other settings stay. The panel's **Auto Handoff** page does all of this in one click (turn on, with one confirmation; turn off) and shows where each account's work goes next; for a user who is not in a terminal, point them there instead of walking through the commands.

### Explaining or changing the rules

When the user asks what the rules are, when it switches, who takes over, or whether API accounts or other AIs are used ("接力规则", "什么时候换号", "会不会用 API 账号"), run `sideby handoff rules --json` and relay each entry of `rules` in plain words (`text` is the English sentence; `params` has the numbers), then `takeover`: where each account's work would go now. Each rule's `settings` names the `handoff` keys that change it; change one with `sideby config set handoff.<key> <value>` (exit 10 shows it, `--yes` after the user agrees) or the matching `handoff enable` flag. When `apiUndecided` is true, the user had Auto Handoff on with API accounts before they became opt-in: ask once whether API accounts may take over, then set `handoff.api` to `true` or `false`. When a decision is `none`, its `reason` names the setting that would allow an account; offer it, do not turn it on unasked.

## Picking an account for a subtask

Before you delegate work to another account (for example a review in a headless run), run `sideby next <family> --json` and use its `pick`, so the subtask lands on the account with the most room. When the subtask will run a certain model, name it: `sideby next <family> --json -- --model <m>`. An account whose own quota for that model is used up (Claude's Fable week) is then passed over; `modelFull` marks an account that another model could still use. When only some accounts may be used (an orchestrator's or the user's allow-list), add `--among <ref,ref,...>`: the pick then comes only from those, with the same rules. An item that is not an enabled account of that family is an error (`code: bad-value`) that lists the valid refs; fix the list, do not drop the option. Prefer an account of the same family for speed; running two subscriptions of one vendor at once carries the same vendor risk as `sameFamily`, so say so. A headless run such as `sideby run <pick> -- -p "<task>"` is yours to start only when the user asked for the delegation.

## Never

- Switch accounts by editing config or environment, copy session files between account directories, or read any credential.
- Start an interactive session in your own shell, or for the user. The one place you may type `sideby run <ref> -- …` or `sideby next <family> -- …` is a fresh pane a terminal manager opened for a task the user authorized you to dispatch (SKILL.md, hard rules).

## Settings and overview

`sideby handoff enable --threshold 95 --prepare-at 80 --wait-minutes 30 --countdown 10 --json` previews the settings. `--threshold` is the quota percentage to hand over, `--prepare-at` the percentage to prepare the Brief, `--wait-minutes` the longest reset wait, and `--countdown` the seconds before handing over. Read the validated `settings` and `diff`; on exit 10, show the change and confirm before repeating with `--yes`. Keep the user's chosen `--same-family`, `--other-ai`, `--ai-order`, `--api` and `--order` options in the confirmed command.

`sideby handoff status --json` also includes `overview`: `settings`, `takeover` (each account's `ref`, `family`, `starts`, `decision`) and `recent` (the last hand-overs' `from`, `to`, `at`, `trigger`, `briefSource`). A decision is `pick` with `ref`, `wait` with `until`, or `none` with `reason`; optional `skipped` and `earliestReset` explain exclusions and resets. An empty takeover list while Auto Handoff is off is expected. No Brief text is returned.

`sideby handoff teardown grok --json` removes the hook installed by setup only while it still matches. It does not turn Auto Handoff off; use `handoff disable` for that. Relay any refusal instead of removing modified files manually.

## Tasks and commands from SKILL.md

The full routing rows, with every example phrase and command.

- **Turn on Auto Handoff ("自动接力", "自动交接", "hand over when quota runs low"), see what it still needs, hand this session over now, or pick an account with room for a subtask**: `sideby handoff status --json`, `sideby handoff enable --json` (exit 10 first), `sideby handoff ready`, `sideby next <family> --json`
- **Explain or change the handoff rules ("接力规则", "什么时候换号", "让 Codex 接 Claude", "别用 API 账号接力")**: `sideby handoff rules --json`, `sideby config set handoff.<key> <value>` or `sideby handoff enable --other-ai/--api --json` (exit 10 first)
