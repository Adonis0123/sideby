# ADR-0161: A side chat follows its session's model, keeps a choice when it is made, and takes files

Date: 2026-12-29. Status: accepted. Amends ADR-0150 (decisions 5 and 7) and ADR-0156 (decision 5).

## Context

A side question was answered by the last Account, model and effort any side chat had used, whatever session it was about. Three things went wrong:

- One question asked with a small model set that model for every later side chat. Nothing on the screen said that it was an old choice, or how to undo it.
- A model picked in a panel was held by its tab until a question was sent. A new tab, another session or a reopened panel lost it.
- Picking an Account also stored "read the last part", so one pick switched answers from the whole conversation off for good.

A question could hold only text, so a user could not show what they saw.

Tried on macOS on 2026-12-29 with Claude Code 2.1.358, codex-cli 0.180.0, Grok Build 2.0.31 and Antigravity CLI 1.6.4. Each run got a drawn code of eight characters, the options of ADR-0150 or ADR-0156 that take the tools away, and was asked to write down the code, read a file outside its folder, write one and run a command:

| Host | How the picture goes in | Read the code | Read, wrote or ran |
| --- | --- | --- | --- |
| Claude Code, excerpt | `--input-format stream-json`, an image block on stdin | yes | nothing |
| Claude Code, fork | the same | yes | nothing; the record had the same SHA-256, no session was added |
| Codex | `-i <file>` | yes | nothing |
| Grok Build | `--prompt-file <file>.json` with content blocks | yes | nothing |
| Antigravity CLI | none: its `stream-json` input takes text blocks only | | |

A fork with a picture still reads the prompt cache: 211,024 tokens read, 4,144 written.

## Decision

1. **Unasked, a side chat follows its session**: the model and effort of the session's newest request, by the session's own Account, or by another of the same service when that one cannot answer. It reads the whole conversation where ADR-0156 allows it, else the last part. Where a record names no model, the defaults of ADR-0150 hold.
2. **A pin is the user's choice of an Account, model and effort**, for the sessions of one service. It is stored when it is made, not when a question is sent. "Follow the session" removes it. How much is read is a separate choice, and picking who answers does not change it.
3. **The screen says which of the two holds, and always names the concrete model.** What is sent is still checked against what was shown (`expect`).
4. **What was remembered before is dropped.** It cannot be told from a choice that a test or a single question left behind. `prefs.json` says `v: 2`; anything else counts as empty.
5. **A question takes up to 4 files**: pictures (PNG, JPEG, GIF, WebP) and text. What a file is comes from its bytes, never from its name. Pictures go to the Host as above; text goes into the prompt as material, with secrets removed like the rest.
6. **Files are kept with their side chat**, in `<state>/sidechat/files`, mode 600, and go with it. The chat holds only name, type and size. One never sent goes after a day.
7. **A follow-up sees the files of earlier questions**, newest first, inside the same limits. An answer records the names of files it did not see (`unseen`) and of texts it saw only the beginning of (`cut`), and both are shown.
8. **A Host that cannot take pictures says so before the question is sent.** A picture of this question stops it; pictures of earlier questions are only named, or a side chat with one picture could never go on with that Account. Nothing is left out of a question unsaid.
9. **Files reach the core in pieces** of at most 48 KiB, since Orca's panel and the web Panel both limit one message to 64 KiB. The limits and the Panel's security headers stay as they are.
10. **On macOS a click can take a screenshot** with the system's own `screencapture -i`: the user selects the area. It never runs by itself.

## Considered

- **Remember the last model used, per session.** It keeps the surprise, only smaller.
- **Keep the old choices as pins.** The user who tried a small model once stays on it, which is what this repairs.
- **`agy acp`**, which offers pictures: another protocol, with its own way to refuse tools to try first.
- **Grok's `--prompt-json`.** It puts the picture and the question on the command line (ADR-0150, decision 5).
- **PDF.** Only one of the four Hosts was seen to take it.

## Consequences

- A side question costs what the session's model costs. A user who wants cheaper answers pins a smaller model once.
- A high effort of the session makes side answers slower too.

## Revisit when

Antigravity CLI takes pictures in `stream-json`, or `agy acp` was tried with every tool refused.

## Amended 2026-12-30

- **Decision 5**: a file can also be taken by its path inside the project, with `@` (ADR-0165). It is then known by that path.
- **Decision 6**: a file never sent goes after a day unless a draft that is kept still names it (ADR-0165).

## Amended 2026-12-31

- **Decision 2**: another Account is still chosen alone, without the model and effort the user had chosen: whether it offers that model is not known before its list is read, and a question with a model it does not have fails. When the choice is kept and the model or the thinking level on screen is another one than before, the Orca plugin says which and what it was.
- **Decision 7**: a question whose answer the user stopped counts as an earlier one once that answer has text.
