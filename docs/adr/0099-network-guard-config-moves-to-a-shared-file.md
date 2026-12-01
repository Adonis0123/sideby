# 0099. Network Guard's config moves to a shared file that network-portal reads and writes

Date: 2026-12-01 · Status: accepted · Amends ADR-0053

## Context

Network Guard (ADR-0053, ADR-0079) is about to have a second user besides sideby: a hook plugin in a team plugin marketplace (coco-skills `plugins/network-guard`) that guards Claude Code and Codex sessions not started by sideby, for people who do not use sideby. Both must agree on whether the check is on and which countries are allowed, and should not ask the network twice for the same answer.

ADR-0053 rejected "a local plugin per user, or a third-party hook per Host" because two configurations disagree. A plugin that keeps its own settings would bring that problem back for anyone who has both.

Options considered:

- Each keeps its own config. Rejected: the case ADR-0053 rejected.
- The plugin reads sideby's config file. Rejected: people without sideby have no such file, and the plugin would depend on sideby's private schema.
- One shared file outside both, read and written through `network-portal` (already a sideby dependency, extracted for reuse). Chosen.

## Decision

- The check itself (trace request, verdict, cache, retries, block messages, atomic writes) moves from `src/core/egress.ts` to a new `network-portal/egress` entry point, kept a leaf module. sideby keeps Account-to-trace mapping, the Launch check, hook injection, `Held` and the Panel.
- Config lives in `$XDG_CONFIG_HOME/network-guard/config.json` (default `~/.config/network-guard/config.json`): `{ "version": 1, "guard": boolean, "allow": ["US", ...] }`. Cache entries live in `$XDG_CACHE_HOME/network-guard/`. sideby's `network on|off|allow`, the Panel and the plugin's settings page all write the shared file; nothing writes the old `network` section any more.
- Reading: no file means off; a missing or empty list means off; `version` grows only on an incompatible change, and a reader that sees a higher one treats it as "cannot tell" and blocks with an upgrade hint; an unreadable file keeps, in sideby's in-session hook, the value the session started with (as before).
- Migration, once, and only on a path that writes or checks (a Launch that would be checked, `sideby network on|off|allow --yes`, saving the Panel's settings); read-only paths (`sideby network`, Panel refresh, the in-session hook) read the old section without writing anything until then. On that first write or check, when the shared file does not exist and sideby's config has a `network` section, sideby writes the shared file from it (atomically), then a mark `<state>/network/config-migrated` holding the time (atomically, mode 600). A shared file that already exists is kept, and only the mark is written. Once the mark exists sideby never reads the old section again, so a shared file deleted later means off, as no file means; the old section is left in place for an older sideby. When the shared file cannot be written, that run uses the old section's values and no mark is written, so the next run tries again.
- Writes compare, then write: `writeGuardConfig(file, config, { expect })` takes the digest of the bytes it read and returns `conflict` when the file changed since (checked again just before the rename). sideby's CLI and Panel then read again and retry once; a second conflict fails with `network-conflict`, so a reply never says applied while the file holds another value. A write follows a symlink to its target and keeps keys of v1 it does not know.
- sideby sets `NETWORK_GUARD_DECIDED_BY=sideby:<pid>` (`decidedByMark(process.pid)`, the pid of the sideby process that is the Host's parent) in every Launch's environment, checked or not (guard on, API Account, third-party endpoint, `--ignore-network`). The plugin's hook lets such a session through and leaves the decision to sideby only when `decidedBySideby(env)` holds: walking up from the hook with `ps` (at most 6 ancestors, 500 ms in all), the nearest Host process (`claude` or `codex`, native or run by node / bun) or its parent has that pid; when that Host's parent is a Host of the same family (the npm launcher of the native `codex`), the launcher is taken instead. sideby spawns the Host itself, without a shell, from the process that set the mark, on every Launch path. A nested Host started inside such a session inherits the variable but its parent is not that sideby, so its hook checks again; when the process tree cannot be read (no `ps`, timeout), the answer is no and the plugin checks. A bare `sideby` value from an older sideby counts as no. `SIDEBY_NETWORK_URL` alone is not enough: it is set only when sideby checks, so the plugin would block sessions sideby leaves alone on purpose (ADR-0079).
- `sideby config set network.*` fails with `network-moved` and names `sideby network on|off|allow`, since the old section is no longer read.

## Consequences

- One switch and one list for sideby and the plugin; a result cached by one is used by the other.
- sideby depends on a newer `network-portal`, which must be published first.
- A downgraded sideby reads the old `network` section, which holds the value from the time of migration.
- Design and snapshot: coco-skills `docs/designs/2026-12-01-network-guard-plugin-design.md`; snapshot `docs/architecture/2026-12-01-network-guard-shared-config.md`.
