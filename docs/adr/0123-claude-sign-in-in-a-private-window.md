# 0123. `sideby login` opens a Claude Account's sign-in page in a private browser window

Date: 2026-12-12 · Status: accepted · Extends spec §3.21 ("换个账号登录")

## Context

A user who signs a second Claude Account in usually has the browser signed in to the first one. The sign-in page then reuses that login, and the two directories end up as one Same Login with one Quota. sideby already says so before and after the sign-in, but the user still has to sign out in the browser or copy the link into a private window by hand.

Tried with Claude Code 2.1.341 on 2026-12-12: `claude auth login` hands its sign-in link to the program named by `BROWSER` (as `cli.js` of 2.1.112 shows: `process.env.BROWSER`, else `open`). Codex 0.175.0 opens the default browser through AppKit and reads neither; Grok Build 2.0.15 calls neither and prints its link. Both have a device-code sign-in, but Codex's must first be turned on in ChatGPT's security settings, so it is not a default.

## Decision

- For a Claude Subscription Account other than the Main Account, on macOS, `sideby login` sets `BROWSER` for the Host to a small script in sideby's state folder (`<state>/bin/private-browser`, mode 700) that runs `/usr/bin/open -na <browser> --args <private flag> <link>`. The browser is the first one installed of Google Chrome (`--incognito`), Microsoft Edge (`--inprivate`), Brave Browser (`--incognito`), Chromium (`--incognito`) and Firefox (`--private-window`). The link is the Host's normal sign-in link; nothing about the sign-in changes.
- `--private` does the same for the Main Account; `--default-browser` turns it off. No browser found, or another system: sideby says to open the link in a private window by hand, as before.
- sideby says which browser it uses before the sign-in starts. It never reads or changes the browser's data.
- Codex and Grok keep their normal sign-in and the existing hint.

## Consequences

- Signing a second Claude Account in takes no browser sign-out, and the Panel's "Sign in with another account", which runs `sideby login <ref>` in the user's terminal, gets it too.
- The script is sideby's own file; it holds only the browser's name and flag.
- If a later Claude Code stops reading `BROWSER`, the page opens in the default browser again and the after-sign-in check still reports a Same Login.
