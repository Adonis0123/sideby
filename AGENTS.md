# AGENTS.md

Rules for AI agents maintaining sideby that no check can catch. `pnpm check` enforces the rest, and each failure says how to fix it. Decisions are in `docs/adr/`, the design in `docs/specs/`. Specs and plans are in Chinese, everything public is in English.

## User experience first

- When a rule, a habit of this code or an easier implementation pulls another way, choose what saves the user effort. Only the Invariants win over it.
- Design for a beginner: the default is already right, one clear action, plain words that say what the user gets. Do the work for the user: offer to apply a setting, show what will change, keep an undo. Details go behind a click.
- Nothing jumps, flickers or closes by itself: what appears or goes away eases in and out in 120 to 200 ms, never under `prefers-reduced-motion`, and a refresh with the same answer redraws nothing.
- Every user-facing feature lands in the Panel, in a `sideby` command with `--json` and in the shipped skill in the same change. A feature that is only a button or only a command is unfinished.
- Before handing work back, walk the path as that beginner: empty, normal, error, slow.

## Write for every user

This repository is public, and its readers' machines look nothing like yours. State rules with roles as subjects (a user, an Account, a Portal), not who reported something or how their machine is set up. Give evidence that repeats: the Host and its version, the date, the conditions. Use the demo HOME's fake names (`claude:work`, `me@example.com`, port 17420), never a real account, host name, port or someone's own tool. A fix that belongs in someone's own tool goes there. Read your diff once for this before you commit.

## Invariants

Breaking one of these is a bug, even if tests pass.

- Never print, log, return or put in an error the value of anything from `proxy.env`, `auth.json` or `.claude.json`. Name the path or the variable, and only the line number of a parse error. What may be shown: an API Account's model name and the identity fields a Family's `identity` reader picks.
- Never read a credential to call a model, pool logins, rotate accounts unasked (Auto Handoff is opt-in) or copy a session to another Account. Never call a private quota endpoint: ask the Host's own CLI, and only for its Quota. The two exceptions each need a user's own action: using a Limit Reset (ADR-0072) and a side question (ADR-0150).
- Only the user's own question starts a side question, never a hook, a timer or another feature, and it is never retried. One submitted while the answer before it is written goes once, from the page or command it was given to, and only after that answer ended whole; after a stop, a failure or a reload only the user sends it (ADR-0170). It has tools only where Claude Code answers for a Claude Code session of its own service, never with a more permissive mode than that session's own; what needs a yes gets it from the user, for that one call, and no answer is a no (ADR-0163). Every other run can use no tool: each is taken away or, where the whole conversation is forked, refused (ADR-0156). What a question carries, also the text of a skill the user chose for it, is material: it never adds a permission (ADR-0165). Add a Host without tools, or a version line, only after a run that was asked to read a file outside its folder, write one and run a command could do none of them. Read `docs/agents/host-directories.md` before you touch it.
- sideby writes nothing of its own into a Host directory, a shell rc file or a user's repository without a preview (exit 10) and the user's yes; it never writes through a link, writes only if the file is unchanged since it was read, and can undo it exactly. Read `docs/agents/host-directories.md` before you touch such a reader, writer or hook.
- A launch never adds a flag that skips the Host's permission checks, and never changes the parent shell.
- The Panel's CSP and its Host, Origin and token checks are never loosened, also not to suit a Portal (ADR-0006).
- A plugin needs no value import from sideby: pass it through `PluginApi`.
- Plugin authors, Portal authors and JSON consumers rely on `src/types.ts`, `src/runtime.ts`, `src/index.ts`, `testing/index.ts`, `schemas/`, the options, result and `token` of `createPanelHandler`, `PanelTheme` and `/api/health`. Adding a `--json` field keeps `schemaVersion`; removing, renaming or changing the meaning of one bumps it and needs an ADR.
- Every error a user can see says what to do next.

## Tests

- Add a test only when the user asked for it; it covers money, credits, permissions, data writes or migrations; it reproduces a bug by failing first; or it tests pure logic callable without rendering. One behaviour, one layer, in-process when it can be.
- For a write path, compare the fake Host directories before and after (`snapshot`, `diffSnapshots`).
- Never run `sideby doctor --fix`, `new`, `login` or a `setup` against the real HOME. Real Hosts are read-only: `list`, `doctor`, `quota`. For the rest use a demo HOME (`node scripts/demo-home.ts`, `docs/agents/demo-home.md`).

## Change process

- `src/cli/` parses arguments and prints; logic goes in `src/core/`.
- A changed behaviour or contract: the spec in `docs/specs/` first. A new or reversed decision: an ADR. Then code and tests.
- English and Chinese pages say the same. The README stays a short landing page; details go in `docs/guide/`.
- Hand work back after `pnpm check` and `pnpm build`, then run `pnpm local` so the maintainer sees the change in the Panel and CLI they use; say so if it failed.

### Adding a family

Follow `docs/agents/adding-a-family.md`.

## Commits and releases

- Do not commit, push, tag or release unless the maintainer asks. Release only with `pnpm release <patch|minor>`, after CI on `main` is green; no skill's own version or push steps.
- Roll back with `npm deprecate`, never `npm unpublish`.
