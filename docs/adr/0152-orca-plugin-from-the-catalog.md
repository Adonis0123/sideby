# ADR-0152: The Orca plugin comes from Orca's catalog, and only one copy of it runs

Date: 2026-12-28. Status: accepted; §1 is changed by ADR-0158 (the plugin switches no copy off by itself, and has no default shortcut, so two copies can run and the panel says so). Extends ADR-0119, which stays the rule for a copy installed from the sideby package.

## Context

Orca has a community catalog. Its indexer reads public repositories with the topic `orca-plugin`, takes the newest `vX.Y.Z` tag and lists the plugin; nobody opens a pull request. A plugin two folders deep, as `mods/orca` is, is found only through an `orca-catalog.json` in the repository's root. An entry there pins a commit and the hash of the plugin folder.

A catalog install is another plugin to Orca than the one sideby installs: `adonis0123.sideby-sessions`, not `local.sideby-sessions`. Tried with Orca 1.4.323 on macOS on 2026-12-28, in an Orca with its own profile and a catalog of our own:

| Question | Result |
|---|---|
| Both copies enabled | Orca stops both: "plugin keybinding Mod+Alt+K conflicts with another plugin" |
| One of them switched off | The other runs at once. Switching off keeps the files, the approval and the panel's storage |
| Can a worker that Orca stops still ask for something? | `plugins.list` gets no answer until the worker is gone; `plugins.setEnabled` sent without waiting is carried out |
| An entry with no release | Refused by `orca plugin validate` |
| Orca offline, the catalog read before | It still says the plugin is listed; the download then fails at once |
| A download that hangs | Orca runs one install at a time and gives git 120 s, so no other copy can be installed meanwhile |

## Decision

1. **The catalog copy wins.** Whichever comes second, the worker that Orca stops switches the folder copy off. It never removes anything. A folder copy does not switch itself off beside a catalog copy the user switched off.
2. **Removing is the user's step.** `sideby orca plugin install` shows what it will install and which copy it removes (exit 10), as does **Install in Orca** in the Panel. The older copy goes only after the catalog copy is on disk. `uninstall` removes both.
3. **`install` asks Orca's catalog first**, for at most 5 seconds. Not listed, or no answer: the copy in the sideby package, as before, and the message says so. A Local Build always installs its own copy.
4. **A download that hangs** ends after 30 seconds with what to do, and for the next hour `install` uses the copy in the package. An install Orca refuses (its safety list) is never replaced by the folder copy.
5. **Orca updates a catalog copy**, so sideby's sync leaves it alone. It only switches off an older copy beside it, for versions from before this decision, and never beside a catalog copy the user switched off; `install` then removes nothing either and says so.
6. **View choices carry over.** Orca keeps a panel's storage per copy and deletes it with the copy, so the worker also keeps the panel's view choices in `~/.local/state/sideby/orca-panel.json` (mode 600), and a panel with none of its own reads them once.
7. **A release is two commits.** No commit can name itself, so the `version` script of `npm version` (`scripts/orca-catalog.ts`) commits the new version, asks `orca plugin release-entry` for its entry and writes it to `orca-catalog.json`; npm's release commit, which the tag is on, holds that file. The plugin folder is the same in both, so the hash is that of the tag.
8. **Without sideby the panel is one screen**: what sideby is, the install command to copy, and **Refresh**, which then goes on without a restart.

## Considered

- **Pinning the release before.** One commit, but the file in the repository is then always one release behind. The indexer accepts that; people who read the file do not know it.
- **A repository of its own for the plugin.** No catalog file in the root, and two places to release from for one feature.
- **Dropping the shortcut so that both can run.** Two icons, two workers and two status bar items for one plugin.
- **Removing the folder copy without asking.** It takes the panel's storage along and cannot be undone.
- **A message that asks folder users to move.** Both copies update by themselves, so moving gives them nothing they would notice.

## Limits

- A folder copy from before this decision cannot switch itself off. When a user who has one adds the catalog copy, Orca stops both (tried with 0.81.3). `sideby update` puts that right, as does switching the older copy off in Orca. The other way round, the running catalog copy does it.
- When Orca starts both copies at the same moment, neither worker lives long enough to switch one off, and both stay stopped. `sideby orca plugin install --yes`, **Remove the older copy** in the Panel and any `sideby update` that installs something put that right.
- View choices do not carry over from a folder copy older than this decision.
- The release needs the Orca CLI on the maintainer's machine. The release commit no longer changes only the three version files, so the release workflow runs the full check instead of reusing the one of `main`.
- Not tried: Windows and Linux.

## Consequences

- sideby makes no request for any of this. Orca reads its catalog and downloads the plugin.
- The plugin writes one more file, in sideby's own state folder.
- Every release changes `orca-catalog.json`. A plugin that was released never changes afterwards.

## Amended 2026-12-28

A confirmation without a fingerprint can only remove the older copy. When the copy from the catalog is no longer installed at that moment, the answer is a new preview and nothing is installed.
