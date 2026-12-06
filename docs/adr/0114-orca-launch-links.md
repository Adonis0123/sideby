# ADR-0114: Orca Launch Links

Date: 2026-12-06 · Status: accepted

Builds on ADR-0006 (the Panel's Host, Origin and token checks), ADR-0111 (`sideby orca open`).

## Context

A chat card (for example a reminder about a worktree) can carry buttons, but a button can only open an http link. Users want a button that starts an agent in the matching Orca worktree with a prompt that explains the task. A link that runs something on GET could be opened by a preview, a crawler or a stray click, and a prompt in the link would leak into chat history and browser history.

Measured with Orca 1.4.291 on macOS on 2026-12-06: `orca agent launch --agent <id> --worktree path:<folder> --prompt=<text> --focus --json` starts the agent in that workspace and answers `ok: true` with `result.outcome.kind` and `result.receipt.detail`. Orca's agent ids match sideby's product ids except `antigravity` for `agy`.

## Decision

1. **`sideby orca launch-link --repo <folder> --prompt-file <file> [--agent claude] [--title <text>] [--ttl-days 7] --json`** stores the launch under a 128-bit random id in sideby's state folder (`<state>/orca-launch/`, folder 700, file 600) and prints `{ schemaVersion, url, id, expiresAt }`. The link holds only the id.
2. **The link opens the Panel**: `<Panel address>/launch/<id>`. The main Panel records the address it was last opened at (`http://<Host><basePath>`, loopback hosts only) in `<state>/panel-address.json`, so the link points at a Portal page when a Portal mounts the Panel, or at `sideby ui` otherwise. sideby does not know a Portal's page names, so it learns the address instead of guessing one.
3. **Opening the link starts it once.** The page lists the folder, agent, expiry and the full prompt, escaped. GET itself runs nothing; the page's script sends the POST once on load (2026-12-06: the owner found the extra confirmation page out of place next to their other cards). The POST goes through the Panel's existing checks (Host, Origin, `x-sideby-token`, read-only) plus a one-time confirmation the server issued with the page, bound to that id. Each answer carries a fresh confirmation, so the link can be used again until it expires. Without `force`, a link that started an agent in the last 10 minutes starts nothing (`code: recent`), so a reload or a second click on the card does not open a duplicate; the page's **Start another** button sends `force: true`. So holding the link is enough to start its registered launch once per 10 minutes: the id is 128 random bits that only the card carries, the launch and prompt were fixed on this machine when the link was made, and a page without the id cannot call the POST because it cannot read the Panel token or a confirmation.
4. **Only known agents**: `claude`, `codex`, `grok`, `pi` and `agy`. The folder must exist when the link is made and again when it is used.

## Consequences

- `schemas/orca-launch-link.json`, `llms.txt`, the skill (`SKILL.md` routing, `references/sessions.md`) and both READMEs describe it.
- A link made before the Panel was ever opened points at `sideby ui` (`127.0.0.1:17420`), which works only while `sideby ui` runs; the command says so.
- Confirmations live in the Panel process's memory: after the Panel restarts, the page asks for a reload.
- sideby sends no message itself; whoever builds the card puts the link on it.
