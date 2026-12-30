# Adding a family

Start from the skeleton of `sideby plugins new <id>`: its TODOs and the comments of `FamilyDef` in `src/types.ts` say what each field needs. The Change process in `AGENTS.md` still applies.

1. Confirm that the Host can isolate its config directory (an environment variable or arguments), and record the tested version and date. A Host that cannot is added with `mainOnly: true` (ADR-0047).
2. Write the family's row in spec §3.4. The login-state rule never reads a credential value.
3. Add `src/families/<id>/index.ts`, its mark in `src/families/logos.ts` with source and license, and an entry in `BUILTIN_PLUGINS`.
4. Read quota and usage only from local files or official CLI output (ADR-0003); otherwise leave the readers out. Do not add a dependency such as ccusage.
5. Test with a fake HOME and a fake Host: discovery, launch environment, and every Shared Item's check and fix.
6. Run `node scripts/check-families.ts`. CI runs it; `pnpm check` does not.
7. Update the supported hosts tables in both READMEs, the Host notes and the "What each account shares" table in `docs/guide/usage*.md` (compare with `sideby families <id>`), what a new account shares in `llms.txt`, and `skills/sideby/SKILL.md`.
