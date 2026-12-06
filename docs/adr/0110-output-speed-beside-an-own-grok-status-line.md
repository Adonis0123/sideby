# ADR-0110: Output speed beside a Grok status line the user already has

Date: 2026-12-04 · Status: accepted

Amends ADR-0109, which left an Account with its own `[ui.status_line]` alone (`taken`) and named wrapping its command as a later decision. Follows ADR-0056, where `quota setup claude` runs Claude Code's own status line command inside `sideby statusline-tap --orig-b64`.

## Context

Many Grok users already have a status line: a script that prints the branch, the model, the context. Under ADR-0109 such an Account showed no speed at all, and the only way to get it was to delete their own status line. Grok shows one status line from one command, so the speed can only reach that row through the command Grok runs.

What Grok Build 2.0.9 does with a command status line (`user-guide/25-status-line.md`, checked 2026-12-04):

- `command` is a shell command line: a path is run directly, anything else through `sh -c`; a `~/` prefix is expanded, and a `$NAME` in it is filled from Grok's environment when the config loads.
- The JSON payload goes to stdin with a trailing newline; the script runs in the session's directory, without Grok's own credentials (`XAI_API_KEY`, `GROK_AUTH_PATH`), with `COLUMNS` and `LINES` set to its row.
- Each line printed is one line of the row, up to five; past that the last shown line reads `… N more`. Stdout past 64 KiB is cut and the script stopped. Stderr is never painted.
- Each run has a 10 second timeout (`[status line: timed out]`); a script that prints nothing and fails shows `[status line: exit N]`; anything a run leaves behind is killed when it ends.
- `type` is `builtin`, `command` or `disabled` (`off`, `none`, `hidden`). A built-in row is drawn by Grok itself; there is no command to run.

## Decision

1. **Setup wraps the command line.** For an Account whose `config.toml` defines `ui.status_line` with `type = "command"` and a `command` written as a one-line basic or literal string (in a `[ui.status_line]` table or as a dotted key), `sideby speed setup grok` replaces only that one `command` line with two lines, using the file's own line break and the line's own indent and key spelling:

   ```toml
   # Added by `sideby speed setup grok`: your status line command runs inside the next line, which adds the output speed under it. Undo with `sideby speed teardown grok`.
   command = "sideby speed-line grok --orig-b64 <base64>"
   ```

   The base64 holds JSON with the user's original line, byte for byte, and their command. No other byte changes, so `type`, `padding`, `refresh_interval` and every other key stay. The preview shows the user's own command line as removed and the two lines as added, under `@@ [ui.status_line]: your command keeps running, inside sideby's @@`; it shows no other line of the file. The Panel says it in plain words first (the command, by name, keeps running and the speed goes below it) and shows that diff only behind "Show the exact change", so the removed line does not read as lost; the plan's account row carries the command (`command`) for that. Everything else follows ADR-0109: exit 10 without `--yes`, `writeIfUnchanged`, never through a symlink, `sideby` on `PATH` and not from the npx cache. The plan's account row says `kind: "wrap"` (`"add"` for ADR-0109's block).
2. **What stays `taken`.** A built-in or turned-off status line (no command to run), one written as an inline table, a `command` that is not a one-line string (a multi-line string) and an empty or blank `command` are left alone, with the reason (`reason`: `builtin`, `off`, `inline`, `multiline`, `empty`) and the next step in plain words (for most, delete the section and set up again for ADR-0109's block). A `command` that already starts with `sideby speed-line grok` counts as on and is not wrapped again.
3. **Teardown puts the line back.** `sideby speed teardown grok` replaces the two lines with the original line decoded from the base64, only while both lines are exactly what setup would write for that original (one note in the file). Otherwise nothing is changed and the message gives the original line to put back by hand. No record is kept outside the file.
4. **The wrapper runs the command as Grok would.** `sideby speed-line grok --orig-b64 <b64>` reads stdin once, then runs the original command with that same stdin (a command naming an executable file, read as Grok reads it, with a `~/` prefix expanded and `$NAME` or `${NAME}` filled from the environment, runs that file directly, spaces and all; anything else goes to `/bin/sh -c` as written), its own environment and working directory (what Grok gave the wrapper), stderr passed through, in a process group of its own, while it works out the speed as in ADR-0109. It prints the command's stdout byte for byte, then the speed (dim) on a line of its own; when the command printed five lines, the speed goes at the end of the fifth (` · 62 tokens/s`), and when it printed more, at the end of the fourth, since Grok then shows four and `… N more`. It exits 0.
   - The command gets 8 seconds, so Node's start and the speed read fit in Grok's 10. At the limit it is killed and what it printed so far is shown. The run ends when the command exits, as in Grok: output still in the pipe is read for 150 ms, then whatever it left running is killed, so a background job holding stdout cannot keep the row waiting. Stdout past 64 KiB is cut and the command stopped. A wrapper stopped by `SIGTERM`, `SIGINT` or `SIGHUP`, or exiting, takes the command's process group with it.
   - When the command printed nothing, Grok's own words for what happened stand in for it above the speed: `[status line: exit N]`, `[status line: timed out]`, `[status line: killed by signal]` or `[status line: could not start the script: …]`. A command that prints nothing and succeeds leaves only the speed (Grok would have taken the row away).
   - On a run Grok made for `refresh_interval` (`"trigger": "refresh_interval"` on stdin), a command that failed or timed out without printing makes the wrapper print nothing and exit 1, so Grok keeps the last row as it does for a failed timer run instead of painting the failure.
   - A `--orig-b64` sideby cannot read prints `[status line: sideby could not read the command it runs]` and the speed.

Options considered:

- **Show the speed instead of the user's row.** Rejected: it takes away what they chose to see.
- **Base64 of the command only, as ADR-0056.** Rejected: teardown must give back the line as written (its quoting, spacing and comment), and the wrapper must run the command without parsing TOML several times a second; the JSON carries both.
- **A record of the original under sideby's state folder.** Rejected: a file outside the config can be lost or go stale; the line carries its own original, as ADR-0109's block carries what else setup did.
- **Wrapping a built-in row** by drawing its items in sideby. Rejected: it would copy Grok's own rendering and drift from it.
- **Putting the speed first or on the first line.** Rejected: the user's row keeps its own layout; the speed is the addition.

## Consequences

- Every Grok Account with a command status line can show the speed under its own row; `taken` now means only a row sideby cannot wrap.
- The user's command runs one Node start later (about 100 ms from the TypeScript sources), and a command slower than 8 seconds is cut there instead of at Grok's 10.
- A `$NAME` in the wrapped command is now filled when the shell runs it, from the environment Grok gives the status line, instead of from Grok's own when the config loads; a credential Grok strips from that environment no longer reaches the command line that way.
- Editing the wrapped `command` line by hand stops teardown for that Account; the message names the original line to restore.
- The row now depends on `sideby` being on the `PATH` Grok gives the status line: if sideby is uninstalled or moved, a wrapped Account loses its own row too, not just the speed. `sideby speed teardown grok` before uninstalling gives it back.
- AGENTS.md (Host directories) and `docs/agents/host-directories.md` list the wrap with ADR-0109's block.
