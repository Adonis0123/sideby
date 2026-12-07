# ADR-0118: Safeguards for the Antigravity CLI quota check

Status: accepted
Date: 2026-12-07

## Context

ADR-0048 reads agy's Quota with `agy -p /usage --output-format json`, and ADR-0082 keeps that check from opening a browser. Four gaps remained, each one handled by another app that reads the same command (Orca 1.4.292, `src/main/rate-limits/providers/antigravity/` in https://github.com/stablyai/orca):

- agy updates itself in the background. A quota check every 30–45 minutes could start that update, which on Windows can take the focus.
- sideby stops agy after 15 seconds, so a hung agy is killed before it can print why.
- A bucket can carry `disabled: true`, meaning that limit is not metered. sideby drew it as an unused window, which suggests room the Account may not have.
- `/usage` starts no model turn on the agy versions sideby was tried with (1.4.4 on 2026-10-21; 1.5.25 on 2026-12-07: `num_turns` 0, every token count 0, empty `conversation_id`). Orca notes that agy before 1.1.11 spent a model turn on it. Nothing stopped sideby from spending one every 30–45 minutes on such a version.

agy 1.5.22 added `agy usage --json`. Tried with agy 1.5.25 on 2026-12-07, its answer is byte for byte the shape of `agy -p /usage --output-format json`, so sideby keeps the older command, which also works before 1.5.22.

## Decision

- The check runs `agy -p /usage --output-format json --print-timeout 12s`, so agy stops itself before sideby's 15-second limit.
- The check sets `AGY_CLI_DISABLE_AUTO_UPDATE=true` (agy 1.4.2 and later need the word `true`). It is set for the check only, never at Launch.
- A bucket with `disabled: true` gives no window.
- When an answer shows a model turn (`num_turns` above 0, or any token count above 0), sideby keeps any Quota in it and writes the output of `agy --version` to `<state>/quota/agy-run/turn-spent` (mode 600). While that file is there, each check first runs `agy --version`, which spends nothing. When it prints the same version or nothing, the check asks no more and says to update agy (`agy update`). When the version differs, sideby removes the file and asks again.

## Consequences

An agy that spends a turn on `/usage` costs the user at most one turn per version, not one every 30–45 minutes. The Quota column then says why there is no new reading and what to do. A check costs one extra `agy --version` only while the file is there. The command line and the check's environment change, so `AGENTS.md` and spec §3.26 name them.
