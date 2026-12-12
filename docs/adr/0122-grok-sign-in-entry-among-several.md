# 0122. Grok's identity and Login Key come from the one sign-in entry with an email

Date: 2026-12-12 · Status: accepted · Amends ADR-0037

## Context

ADR-0037 read the email and the Login Key only when `auth.json` held a single sign-in entry. Grok Build 2.0 (seen with 2.0.15 on 2026-12-12) writes a second entry, `cursor::session`, whose `email` is null, next to the `https://auth.x.ai::<id>` entry. Every Grok Account then showed no email, no Same Login and no browser match, and `sideby login` said nothing about which login the Account had before and after: two directories signed in as the same x.ai login stayed two rows with no hint that they share one Quota.

## Decision

- One function, `grokSignInEntry`, picks the entry that both the identity and the Login Key read: the only entry when there is one; otherwise the only entry whose `email` is a non-empty string.
- When more than one entry has an email, there is still no answer, as before: sideby does not guess which login counts the Quota.
- Only `email`, `user_id` and `team_id` of the picked entry are read. Nothing of the `cursor::session` entry is kept or compared.

## Consequences

- Grok Accounts show their email again, group as a Same Login, and match a browser user on Grok Build 2.0.
- If a later Grok Build gives the extra entry an email, Accounts stop grouping again (no answer), rather than grouping by the wrong entry.
