# Demo HOME and README media

Try the CLI and the Panel by hand only in a demo HOME, a throwaway folder with fake accounts and fake Hosts:

```sh
node scripts/demo-home.ts <dir> normal    # its header lists the other variants; it prints the command to start
```

- Start sideby with the whole printed line. Without its `XDG_*` variables, a shell that exports them points the Panel at your real config and state.
- Use a Limit Reset only in a demo HOME (`resets`): against a real Codex it cannot be undone.
- Try a merge only in a demo HOME (`duplicate`).

When the maintainer asks to update the README, in any words, follow `.claude/skills/readme-assets/SKILL.md`. It covers the copy and all media, not only the text. Keep each README's `<picture>` blocks pointing at the screenshots of its own language.
