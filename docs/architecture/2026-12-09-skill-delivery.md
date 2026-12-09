# Skill delivery per Host (target design)

Target design snapshot, written 2026-12-09, not updated with the code; where it conflicts with the code, the code wins and the mismatch should be reported.

Context: Skill Scopes, `repoSkills` and the Collapse List (ADR-0106–0108) decide which skills a session in a folder lists less. ADR-0120 moves "how each Host receives that" into one table, and adds Antigravity CLI, which has no per-session switch, through a file in each checkout of a `repoSkills` repository.

## Components

| Name | Type | Responsibility | Code path |
|---|---|---|---|
| Skill verdict | sideby function | From config and a folder: the skills to hide, list on demand or collapse, with the strictest mode per skill | `src/core/skill-scopes.ts` (`sessionSkills`) |
| Mode mapping | sideby function | Map the verdict onto the modes a Host has; a missing mode becomes `off`, a name-only skill the checkout does not ship stays listed | `src/core/skill-scopes.ts` (`modesForHost`), `src/core/skill-delivery.ts` (`hostModes`) |
| Delivery table | sideby data | One row per Host: `via` (`session` or `repo-file`), modes between on and off, session folder rule, user-override check, file format | `src/core/skill-delivery.ts` (`SKILL_DELIVERIES`) |
| Session delivery | sideby launch step | Add `skillOverrides` (Claude `--settings`) or `-c skills.config` (Codex) to a session sideby starts | `src/runtime.ts` (`skillScopesPrepared`), `src/core/skill-scopes.ts` (`skillScopeHookPart`) |
| Repo-file plan and apply | sideby function | For one repository: list checkouts, read each file's state, write, update or remove sideby's own files, add or remove the `.git/info/exclude` lines | `src/core/skill-delivery.ts` (`repoFilesPlan`, `applyRepoFiles`), `src/core/repo-skill-file.ts` |
| Launch refresh | sideby launch step | Before starting a repo-file Host in an applied repository, bring that checkout's file up to date; never fails the Launch | `src/core/skill-delivery.ts` (`refreshAtLaunch`) |
| `sideby skills` / `skills apply` | CLI | Show each Host's result and each repository's file state; preview (exit 10) and apply or remove | `src/cli/commands.ts` (`cmdSkills`, `cmdSkillsApply`) |
| Panel skill scopes | Panel section + route | Per `repoSkills` root a row for each repo-file Host the user has; Set up / Update / Remove with Undo | `src/panel/handler.ts` (`panelSkillScopes`, `/api/skills/apply`), `src/panel/client/main.ts` (`repoFileItems`) |
| `.agents/skills.json` | file in each checkout | `{"_generatedBy":"sideby","exclude":[...]}`, read by Antigravity CLI | user's repository |
| `.git/info/exclude` lines | two lines in the repository | Keep git from listing the file; record that the user applied it | user's repository |

## Relationships

| From | To | Action | Protocol or data |
|---|---|---|---|
| Session delivery | Delivery table | Looks up the Host's row by Family id | in-process |
| Session delivery | Skill verdict | Asks for the folder's verdict | config + `.git` files + skill folder names |
| Session delivery | Mode mapping | Takes the Host's modes; adds nothing when empty or the user set skills | in-process |
| Session delivery | Launch refresh | Hands over a repo-file Host instead of adding an option | in-process |
| Launch refresh | `.git/info/exclude` lines | Reads them to see whether the user applied the repository | file read |
| Launch refresh | `.agents/skills.json` | Writes, rewrites or removes the session checkout's file, only sideby's own | atomic file write |
| `sideby skills apply` | Repo-file plan and apply | Asks for the plan, then applies it with `--yes` | in-process |
| Panel skill scopes | Repo-file plan and apply | Same, through `/api/skills/apply` with a `root` taken from config | HTTP JSON (token-checked) |
| Repo-file plan and apply | `.git/worktrees/*` | Lists linked worktrees that point back at the main checkout | file read |
| Antigravity CLI | `.agents/skills.json` | Merges each `exclude` from the session folder up to the git root | file read |
