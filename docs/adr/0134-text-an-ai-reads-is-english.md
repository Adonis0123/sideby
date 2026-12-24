# ADR-0134: Text an AI reads is English, and says which language to answer in

Date: 2026-12-24 · Status: accepted

Amends ADR-0010 (Brief rules and first prompt), ADR-0030 (Task Prompts and the Task Spec's `lang`), ADR-0053 (the held message and a refused tool call), ADR-0058 and ADR-0100 (the reasons of Unattended Mode), and ADR-0067 (Turn Retry's note). The Session Reference (ADR-0039), the line that points a Session at a Message (ADR-0040), the Progress Reminder (ADR-0076), the Orca Chat continuation prompt (ADR-0098) and the first message of `sideby orca open --brief` (ADR-0111) follow it too.

## Context

sideby writes many texts that a model reads: Task Prompts, Handoff messages, refusal reasons, the sentence a user copies from one AI to another. Their language came from three places: the Panel's language, `--lang`, or the locale. With a Chinese Panel on a computer whose locale is English, a Task Prompt was Chinese while the hook messages of the same session were English. Each text with two versions also had to be kept in step by hand, and Handoff messages mixed both: their English sentence held a weekday formatted by the locale.

A text only in English has its own risk: a model that starts from an English prompt answers in English, to a user who does not write English.

## Decision

- **The reader decides.** What a model reads is English. What the user reads stays in the user's language: the Panel, the menu bar, notices at launch, a blocked prompt (`UserPromptSubmit`), the notice of an Attended Session.
- **Words that are someone's own pass through as they are:** what the user typed, the user's permissions and limits quoted in a Brief, a Portal's own `prompt`, a session title, a held message, and the text given to `sideby send`. Text the Panel puts into a box for the user to edit and send counts as the user's own, so it stays in the Panel's language.
- **Every English prompt that starts or continues a conversation says which language to answer in.** Where sideby knows it (the Panel's language, a Task Spec's `lang`, `--lang`, else the locale), it names it: "talk to me in Chinese". A hook does not know it, so it says "the language they write in". What a model writes for the user (a final report, `sideby unattended defer` text, the Brief's `# <task title>`, which becomes the session title) is in the user's language.
- **The Handoff Brief is English** except its title line and quotations, and it names the user's language. The next session's first prompt says to answer in that language, or, for a Brief sideby put together itself, in the language the user is quoted in.
- **A blocked tool call (`PreToolUse`) is English**, because both Hosts hand the reason of a denied call to the model (ADR-0058), and asks the model to tell the user in their language.
- **`lang` stays in the Task Spec and in `taskLang`,** with a smaller meaning: it decides only the line that names the language. With a Portal's `prompt` it has no effect. `sideby sessions copy --lang` and `sideby send --lang` are accepted and have no effect, so a script that passes them keeps working; help no longer lists them.
- **Old records still count.** What recognizes sideby's own notes in session records (`SIDEBY_NOTE_MARKS`, `sidebyMessage`) keeps the Chinese forms, because records written before this change hold them.

Options considered:

- Keep both versions and pick by one shared language setting. Rejected: a hook runs in a Host's process, where the Panel's language is not known without reading config on every call, and every wording change still has to be made twice.
- English everywhere, with no word about the answer's language. Rejected: the session then starts to answer the user in English.

## Consequences

- A user with a Chinese Panel sees an English prompt when they preview or copy one, and as the first message of an AI Task; the answers are in Chinese.
- The snapshot of native Task Prompts (`src/core/fixtures/native-prompts.json`) differs between the two languages in one line only.
- The Chinese wording quoted in ADR-0058 and ADR-0100 is no longer written.
