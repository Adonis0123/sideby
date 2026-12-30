# Contributing

Thank you for helping. Fixes, docs, support for a new tool and better prompts for the AI are all welcome, and you do not need to open an issue first. A pull request made with an AI assistant is welcome too, as long as you understand the change and have tried it yourself.

Questions and ideas go in [Discussions](https://github.com/Adonis0123/sideby/discussions), bugs and feature requests in an [issue](https://github.com/Adonis0123/sideby/issues). Never paste tokens, API keys, `proxy.env`, `auth.json` or `.claude.json`.

The rules for changing this repository are in [`AGENTS.md`](AGENTS.md). Specs and plans are in Chinese; everything public is in English.

## Setup

You need Node and [pnpm](https://pnpm.io) in the versions `package.json` names.

```sh
pnpm install --frozen-lockfile
pnpm check
```

`pnpm check` runs every check; you do not need to build first. To try the CLI or the panel, make a throwaway home with `node scripts/demo-home.ts <dir>`; it prints the command to start. Do not run `sideby doctor --fix`, `new`, `login` or `quota setup` against your real home.

## Pull requests

- `pnpm check` passes.
- One change per pull request: one tool, one fix or one feature.
- Say how you tried it, on your own machine: the tool, its version and the date.
- Remove what is particular to your machine: real account names, emails, home paths, hostnames, ports and the names of your own tools. Use `claude:work`, `me@example.com` and port 17420 instead. Never add a secret, also not in a fixture.
- When users see a change, update the English and the Chinese page together: `README.md` with `README.zh-CN.md`, and each `docs/guide/<page>.md` with its `<page>.zh-CN.md`.
- A behavior or contract change updates the spec in `docs/specs/` first. A new decision, or reversing one, gets an ADR in `docs/adr/`.
- Commit messages use an emoji and [Conventional Commits](https://www.conventionalcommits.org/), for example `✨ feat(codex): read quota from rollout files`.
- Leave the version, tags and publishing to the maintainer.

## Adding a tool

Start with a local plugin, so the tool works for you before it is built in:

```sh
sideby plugins new <id>      # writes a skeleton with a TODO at each fact to look up
sideby plugins check <id>    # repeat until it passes; each problem says how to fix it
```

Take every fact from the tool's own docs or `--help`. [Plugins](docs/guide/plugins.md#add-a-tool-sideby-does-not-support) lists what to find out. Your AI can do this for you: choose **Other tool…** in the panel's new-account dialog.

To make it built in, follow [Adding a family](docs/agents/adding-a-family.md), one tool per pull request.
