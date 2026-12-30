# ADR-0164: Quota numbers follow use, and the New session menu never shows old ones as new

Date: 2026-12-30. Status: accepted. Amends ADR-0092 (the interval), ADR-0085 (who is asked more often), ADR-0051 (when a number is old) and ADR-0153 (the menu reads kept answers only).

## Context

Tried with Antigravity CLI 1.6.6 on 2026-12-30: the New session menu showed 41% left for an account whose own `/usage` said 0.42%. The kept reading was 36 minutes old. Four rules added up to it:

1. Antigravity CLI was asked every 30 to 45 minutes also while it was in use (ADR-0092). A 5-hour window went from 59% to used up in between.
2. An Orca Chat of the Main Account keeps its conversation in Orca's own `agy-sessions/<id>`, not in the Account's folder. The Account counted as idle, so it might not be asked at all.
3. The menu read kept answers and asked nobody. With only Orca open, no one did.
4. The menu's "Updated" was the newest reading of the list, and a reading under an hour counted as current whatever happened since.

ADR-0092 chose its interval for fear that Google counts quota checks as abuse. What is known on 2026-12-30:

- [Google's FAQ](https://antigravity.google/docs/faq) permits running the unmodified CLI in headless mode, and [its documentation](https://antigravity.google/docs/cli/commands/usage/) describes reading `/usage` from scripts. The [announcement of the bans](https://discuss.ai.google.dev/t/update-on-antigravity-tos-ban/131424) is about third-party tools and does not name quota checks. No safe interval is published, and one user [blames a fast third-party quota monitor](https://discuss.ai.google.dev/t/appeal-for-account-suspension-accidental-api-abuse-flag-shared-ip-quota-monitor/125844) for a ban, unconfirmed.
- [Orca](https://github.com/stablyai/orca) asks the same CLI every 15 minutes while its window is in front, and again on focus once a reading is 5 minutes old. [CodexBar](https://github.com/steipete/CodexBar/blob/main/docs/refresh-loop.md) asks after 2 to 30 minutes, sooner after its menu was opened.

## Decision

1. **Antigravity CLI is asked every 5 minutes while in use, else every 15 after use.** `activeEveryMinutes: 5`, `everyMinutes: 15`, `jitterMinutes: 5`; the spread shrinks with the interval (under 2 minutes at 5). Idle accounts are still not asked, and accounts still take turns with a gap (ADR-0092).
2. **Codex is asked every 5 minutes while in use too.** Grok Build has no local sign of use and only long windows, so it stays at 15.
3. **A Chat in Orca is use of the Main Account.** Only the modification times of `conversation_summaries.db`, its `-wal` and `conversations` in each `agy-sessions/<id>` are read, and only when the Account's own folder shows no use in the last 5 minutes.
4. **The menu asks, and shows one set of numbers.** Antigravity's rows, the button and Orca's status bar take the numbers of the same answer. Reading the choices starts the checks that are due, in the background, and says so (`checking`). The menu shows the kept numbers at once, turns its refresh button while a check runs, and reads again until it is done. An idle account is not asked; the refresh button still asks every account of that AI.
5. **One time for a list is its oldest number's.** An account whose every window has reset since it was read shows no number (it read as 100% left, however old) and does not count.
6. **A number over 15 minutes old is old once the login was used more than 10 minutes after it.** Where use is not known the hour stays.

## Consequences

- An Antigravity CLI account in constant use is asked about 10 times an hour instead of 1 or 2. `sideby quota check agy off` still stops it.
- Up to about 7 minutes of use can still be missing from a number while an account is in use. Use on the web, in the desktop app or on another computer is seen only at a refresh.
- `readUsage` of the Main Account does not count Chats kept in Orca's folder yet.
- No `--json` field changes.
