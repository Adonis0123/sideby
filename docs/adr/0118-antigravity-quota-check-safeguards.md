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
- A bucket with `disabled: true` gives no window. An answer whose buckets are all disabled is a reading with no metered window, which replaces the last one.
- Each check first runs `agy --version`, which spends nothing. When agy prints no version, the check asks nothing and says so. The version read here is the one charged if the answer shows a turn, so an update between two checks is never blamed.
- `<state>/quota/agy-run/turn-spent` (mode 600) lists the versions that spent a turn, one per line, the last 20. A version in it is never asked again, and the check says to update agy (`agy update`); any other version is asked, and the file is kept, so a rollback to a version that spent a turn is not asked again.
- Before `/usage` is sent, the file is written once (unchanged), so a turn spent by that request can be recorded. When the file is there but cannot be read, or cannot be written, the check sends nothing and names the file.
- When an answer shows a model turn (`num_turns` above 0, or any token count above 0), sideby keeps any Quota in it and adds the version to the file.

## Consequences

An agy that spends a turn on `/usage` costs the user at most one turn per version, not one every 30–45 minutes, and none at all while the file cannot be read or written. The Quota column then says why there is no new reading and what to do. Each check costs one extra `agy --version`, which spends nothing. The command line and the check's environment change, so `AGENTS.md` and spec §3.26 name them.

Known limit, accepted after review: when the guard file was written before `/usage` but the write after an answer that spent a turn fails (the disk filled in those seconds, or the check was cancelled at that moment), the version is not recorded, and a later sideby process asks it once more. Recording a pending version before every request would close this, but a hung or killed agy would then leave the version held for good, which costs the user their Quota readings far more often than this costs them a turn.
