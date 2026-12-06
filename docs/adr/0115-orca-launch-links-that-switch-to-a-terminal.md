# ADR-0115: Orca Launch Links That Switch to a Terminal

Date: 2026-12-06 · Status: accepted

Builds on ADR-0114 (Orca Launch Links), ADR-0101 (Orca terminal handles in `sideby sessions --json`).

## Context

A reminder that an agent waits for the user (a permission prompt, a failure) is sent to chat while the session runs in an Orca terminal. Users want a button on it that takes them to that terminal, not one that starts a new agent. The reminder's sender already knows the terminal's handle (`term_<id>`, from `ORCA_TERMINAL_HANDLE`).

Measured with Orca 1.4.291 on macOS on 2026-12-06: `orca terminal switch --terminal <handle> --json` answers `ok: true` with `result.focus` (`handle`, `tabId`, `navigated`) and Orca shows that tab, but another app in front stays in front. `open -b com.stablyai.orca` brings Orca to the front. A handle Orca no longer has answers `ok: false` with `error.code: "terminal_handle_stale"`, and `orca terminal show` then cannot say where it was. Neither `terminal list` nor `terminal show` says which terminal is active.

## Decision

1. **A second kind of link**: `sideby orca launch-link --switch-terminal <term_handle> [--title <text>] [--ttl-days 7] --json`, not combined with `--repo`, `--prompt-file` or `--agent`. The record (same folder, id and expiry as ADR-0114) holds `action: "switch"` and the handle. When the link is made, sideby asks `orca terminal show` (1 s limit) for the terminal's worktree folder and title and keeps them; Orca not answering still makes the link, without them; Orca answering that the terminal is gone makes nothing (`terminal-gone`). The output adds `action` (`launch` or `switch`).
2. **What runs comes from the record.** The page's POST (`/api/orca/launch`, the same Host, Origin, token and one-time confirmation checks) reads the stored link and, for `switch`, runs `orca terminal switch --terminal <handle> --json`, then on macOS `open -b com.stablyai.orca`. The request body never chooses the action.
3. **No guard window.** Showing a terminal changes nothing in it, so every open switches again; `lastLaunchedAt` is not written.
4. **A closed terminal** answers `{ switched: false, code: "terminal-gone" }`, and the page says the terminal has been closed and names the worktree folder kept at creation.

## Consequences

- Elsewhere than macOS, Orca shows the tab but is not brought to the front; the page asks the user to switch to the Orca window (`front: false`).
- Handles belong to one Orca runtime: after Orca restarts, an old link may report the terminal as closed although a restored tab runs the same session. The page's worktree line is how the user finds it.
- A Panel older than this ADR reads a `switch` record as unknown (404); a `sideby` older than it rejects `--switch-terminal` as a usage error (exit 2), so a caller that treats any failure as "no link" degrades to sending its card without the button.
