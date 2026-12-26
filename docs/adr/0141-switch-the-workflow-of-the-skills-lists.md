# ADR-0141: Switch the workflow the Skills lists show

Date: 2026-12-26. Status: accepted. Amends ADR-0135 §3 and ADR-0139 (what the Skills tab opens on; what follows a call).

## Context

The Skills tab showed one workflow, the `flow` of the hint file, all of it open, then the skills installed last. A user with 14 steps scrolled past most of them on every visit, a user without the file had no steps at all, and nobody could have two ways of working.

Measured on 2026-12-26 by replaying 624 skill calls of 30 days from one user's Session History, each predicted from the calls before it only: the 14 rows of the workflow held 42% of them, the 5 skills used most 45%, the 8 used most 58%, those 8 and the workflow together 62%. A workflow put together from the names of the skills alone held 19%.

Codex 0.180.0 (tried in a throwaway HOME, pasted and typed) lists a skill, and lets Enter pick it, only while the cursor touches `$name`. A space after the call closed that list, so users deleted it by hand. The same version draws a rule under its input and lets dots of braille drift over an idle one; sideby took both for an unknown screen and only copied.

## Decision

1. **The 8 skills used most come first**, one line each, once three have been used. The last known names are kept in the panel, so counts that come late do not push the list down.
2. **Every part folds** under a heading with its count: the skills used most, each branch of the workflow, the skills installed last. The skills used most and the first branch start open, the others shut, and each stays as the user left it: a branch in its own workflow, the other two in all of them.
3. **Workflows are a list, and one is shown.** Yours come first: the hint file's `flow` (id `mine`, named by its optional `flowName`), then one file each in `<config dir>/workflows/<id>.json` (any id but `mine` and `auto`), which any tool may write and sideby only reads. A step holds only skills that can be called in the folder. Then those that come with sideby: public skill packs whose own documentation gives an order (Superpowers, Matt Pocock, Spec Kit, gstack, Compound Engineering), offered when at least half their steps and three of them hold a skill found here; and *Idea to ship*, whose steps take skills by the words in their names. Nothing is offered that the user has no skills for.
4. **The choice is config `skillWorkflow`**, one for every list: the Skills tab in Orca, the Panel's Skills page and `sideby skills workflow <id> --yes`. It is not in the hint file, which other tools write anew. Not set, or holding nothing in a folder, the first one offered is shown, and the choice stays.
5. **`skills list --json` keeps its shape**: `flow` is that of the workflow shown, with `workflow` and `workflows` beside it.
6. **No space follows a `$name`**, typed, filled in or copied. The next call brings its own space. Other Hosts keep the space after: with Claude Code's list open, Enter would run the skill at once.

## Considered

- Folding alone: the skills used most stayed below 14 steps, or were in none of them (39% of the calls).
- Several workflows inside the hint file: a tool that writes the file anew would drop those another one added.
- Editing a workflow in the panel: an AI writes the file in one sentence, and the panel stays a list to click.
- BMAD as a pack: its documentation says its activities are not a sequence.
- Matching by description: descriptions name many steps at once, and a name says what the skill does.

## Limits

- The replay is one user's; the order of the first 8 follows each user's own calls.
- The names in *Idea to ship* are English words; a skill named in another language is not placed.
- What a user wrote in a workflow stays in their language, whatever Orca's is.
