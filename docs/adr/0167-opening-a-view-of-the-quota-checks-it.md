# ADR-0167: Opening a view of the quota checks it

Date: 2026-12-30. Status: accepted. Amends ADR-0092 and ADR-0164 (an idle Account is not asked), ADR-0073 (a passed reset of an idle Account) and ADR-0051 (what an old reading does to the menu's card).

## Context

Two things made the Menu Bar Item tell the user to click Refresh when it could have done better (sideby 0.95.0, Antigravity CLI 1.6.6, 2026-12-30):

1. An idle Antigravity CLI Account whose 5-hour window had reset almost three hours earlier still showed `–`, with "new numbers come with the next check". No next check was coming: idle Accounts are not asked, so only Refresh or use brought one.
2. Two Accounts of a Family whose sign-in had expired failed every check. Their old readings turned the card into "Some readings are old · refresh to check", which hid how much every other Account had left. Refresh could not mend it.

Orca asks again when its window comes to the front and a reading is 5 minutes old; CodexBar asks sooner after its menu was opened.

## Decision

1. **Opening a view counts as use of the logins it shows.** The Menu Bar Item's menu, the Panel (loaded, or back in front) and the New session menu in Orca ask as if each Account were in use now: at most every `activeEveryMinutes` (5) where a Family sets it, else every `everyMinutes`, and once per passed reset. The kept numbers show at once and the new ones land in place.
2. **A view that merely stays open does not count.** Its own rounds go by local use as before, so nothing is asked for an idle Account while nobody looks. Hidden Accounts are not looked at either.
3. **An Account whose last check failed speaks for itself.** Its row says so and its hover text says what to do. It no longer turns the card into a request to refresh, nor, once the number is over an hour old, is it the one the card or the title shows. After a day its row shows "cannot read quota" in place of the bars.
4. The words no longer send the user to Refresh. The button stays, for asking every Account at once.

## Consequences

- An idle Antigravity CLI Account is asked at most once per 5 minutes, and only when someone opens a view.
- `sideby menubar snapshot --looking` and `/api/state?looking=1` are how a view says it was opened.
- `sideby menubar snapshot --json` gains the optional row field `checkFailed`.
