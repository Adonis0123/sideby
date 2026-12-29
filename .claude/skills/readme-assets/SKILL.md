---
name: readme-assets
description: Check and refresh sideby's README media and copy before a release or after user-visible changes. Covers the Panel screenshots, the demo GIF, the banner, the painted intro video and the README text. Use whenever the maintainer asks to update the README in any words ("更新一下 README", "更新 readme", "update the README", "refresh the README"), or says "README 素材", "重拍截图", "更新 gif", "README 要不要更新", "发版前看看 README", or when `npm version` (preversion) prints a readme-assets warning.
---

# README assets

This skill changes files only; commit when the maintainer asks.

## 1. Check

```sh
node scripts/readme-assets.ts
```

For each entry, read the listed commits (`git show --stat <sha>`, and the diff where it matters) and decide whether the medium really shows something that changed. If not, record it with `--mark <id>` (or `--mark copy`) and move on.

## 2. Auto media: retake without asking

Retake from a clean working tree, or uncommitted Panel changes end up in the README. Run the `retake` command the check prints, then Read every picture before keeping it. Each script's header lists what it needs.

| id | Look first with | Look at |
|---|---|---|
| `panel-screenshots` | `--out <dir>` | Nothing cut off or still loading |
| `menubar-screenshots` (macOS) | `--out <dir>` | No row highlighted, no desktop showing through |
| `demo-gif` | `--frames 2,8,14,20` | Every pixel that moves costs bytes, so keep borders and backgrounds still |

If a retake looks wrong, fix the cause (usually `scripts/demo-home.ts` or `docs/assets/demo.html`), not the image.

## 3. Copy: draft, then show

For each `feat` commit the check lists, decide whether a user would notice it on the README's first screen:

- A new command or Panel page the user would look for: one row in the README feature table, with a link to `docs/guide/`.
- A change to the first steps: Quick start.
- Anything else goes only in `docs/guide/<page>.md`, or nowhere.

Keep the README a short landing page. Edit each English page together with its `.zh-CN.md`, using the words the Panel and the guide already use. Show the maintainer the diff; when nothing needs to change, `--mark copy`.

## 4. Creative media: ask first, every time

These cost money and depend on taste. For each stale one, tell the maintainer which commit makes it stale, what you would change and roughly what it costs, then wait for a yes.

### banner (`docs/assets/banner.jpg`)

```sh
codex exec -s workspace-write -i docs/assets/banner.jpg \
  "Generate a new README banner for sideby: <what changes>. Keep the attached banner's painted style, palette and characters. 1920×960. Save it as /tmp/sideby-banner.png and print the path."
```

Generate two or three options and let the maintainer pick. Convert the pick (`sips -s format jpeg -s formatOptions 85 <png> --out docs/assets/banner.jpg`), keep it under about 500 KB, and keep any command shown in it valid.

### intro-video (GitHub attachment in both READMEs)

Made with the `painted-animation` skill in the film's own project, outside this repository; ask the maintainer where it is. GitHub serves README videos only as attachments: the maintainer drags the MP4 into a GitHub issue or PR comment box and gives you the link. Then update the link in both READMEs and `url` in `docs/assets/manifest.json`, and run `--mark intro-video`.

## 5. Finish

Run the check again: it should print nothing stale, or only what the maintainer chose to leave. Report what was retaken, what was marked as unchanged, and what waits for the maintainer.
