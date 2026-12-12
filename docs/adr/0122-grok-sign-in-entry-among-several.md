# 0122. A Grok Build 2.0 Cursor sign-in is the Account's login, grouped by its user id alone

Date: 2026-12-12 · Status: accepted · Amends ADR-0037 and ADR-0043

## Context

ADR-0037 read the email and the Login Key only when `auth.json` held a single sign-in entry. Grok Build 2.0 signs in through Cursor and writes a `cursor::session` entry, whose `email` is null, next to an older `https://auth.x.ai::<id>` entry. Tried with Grok Build 2.0.15 on 2026-12-12: `grok login` rewrote only the `cursor::session` entry; the x.ai entry kept its creation time and an access token that had expired nine days before. So the x.ai entry no longer tells who is signed in: after a sign-in as another user it would still name the old one.

With two entries, every Grok Account showed no email and no Same Login, so two directories of one login looked like two quotas.

## Decision

- One function, `grokSignInEntry`, picks the entry that the identity and the Login Key read. With one `cursor::` entry it is that entry; without one it is the only entry, as before. Several `cursor::` entries, or several entries without a `cursor::` one, give no answer.
- A Cursor entry's Login Key is a SHA-256 hash, cut to 16 hex characters, of its `user_id` (shape `[A-Za-z0-9_|-]{8,96}`). It has no email, so sideby shows none rather than the stale x.ai one.
- A Login Key that tells a login by itself starts with `alone:` (`KEY_ALONE`); only a Cursor entry's key does. Two Subscription Accounts that both have no email are a Same Login when both have such a key and the keys are equal. An x.ai key still needs equal emails, so old single-entry files behave as under ADR-0037.
- Without an email, `sideby login` says before and after the sign-in which Accounts share the login, by name.
- `sideby browser` (ADR-0043) matches grok.com only by an x.ai user id; a Cursor sign-in gives none.
- Only `email`, `user_id` and `team_id` leave the picker. The key, like every Login Key, never reaches an output.

## Consequences

- Grok Accounts on Grok Build 2.0 group as a Same Login again, and a sign-in as another Cursor user splits them.
- Grok rows show no email until sideby has another source for it.
- An old single-entry `auth.json` behaves as under ADR-0037.
