// ADR-0135, spec §3.61: where each built-in Host finds skills, and what a user types there to call one. One row per
// Host, so the Skills list answers "what can this session load" for that Host; a Family without a row (a plugin's) has
// no Skills list, and the list says so. Internal on purpose, like `messaging.ts`: not part of the public FamilyDef.
import { dirname, join } from 'node:path'
import { claudeBox, type ScreenState } from '../core/orca-type.ts'

export interface SkillPlaces {
  home: string
  account: string
}

/** ADR-0135: one Host's row. Folders are listed in the order the Host prefers them where it documents one. */
export interface SkillHostRow {
  family: string
  user(p: SkillPlaces): string[]
  /** The same in a project, relative to the session's folder and each folder above it up to the checkout's root. */
  project: readonly string[]
  /** Project folders the Host reads only in the session's own folder. */
  here?: readonly string[]
  invoke(name: string): string
  /**
   * ADR-0139: the Host shows its skill, and lets Enter pick it, only while the cursor touches the name, so no space
   * follows a call. Where Enter in such a list would run the skill at once, a space closes the list instead.
   */
  picks?: true
  /** What a SKILL.md must have before the Host loads it at all. */
  needs?: 'frontmatter' | 'description'
  /** Whether the Host follows `disable-model-invocation` and `user-invocable`; other Hosts are not known to. */
  honours: { manual: boolean; hidden: boolean }
  /** JSON files whose top-level `exclude` turns skills off by folder name, in every folder the Host reads. */
  excludes?: { user(p: SkillPlaces): string[]; project: string }
  /**
   * ADR-0136: what the Host's screen shows, from the lines Orca renders. `empty` only when its input box is recognised
   * and holds nothing. With `anyTurn` a running turn does not hide what the input holds. A Host without it, or not proven to run a skill sent this way, is never sent one.
   */
  box?(lines: readonly string[], anyTurn?: boolean): ScreenState
}

function boxAt(
  lines: readonly string[],
  upper: RegExp,
  open: RegExp,
  empty: RegExp,
  close: RegExp,
): ScreenState {
  for (let i = lines.length - 1; i > 0; i--)
    if (open.test(lines[i]!) && upper.test(lines[i - 1]!)) {
      if (empty.test(lines[i]!) && close.test(lines[i + 1] ?? '')) return 'empty'
      return lines.slice(i + 1).some((l) => close.test(l)) ? 'typed' : 'unreadable'
    }
  return 'unreadable'
}
const says = (lines: readonly string[], text: string) => lines.some((l) => l.includes(text))
const LINE = /^\s*─{8,}$/
// ADR-0136: Antigravity CLI 1.6.4 shows its mode as a grey text in an empty input for a while (2026-12-25).
const AGY_EMPTY = /^\s*>\s*(Auto mode: .*\(shift\+tab to cycle\))?\s*$/

const CODEX_ESC = /\besc (to )?(back|go back|close|cancel|exit)\b|\benter\b.*\besc\b|\breverse-i-search:/i

const agents = (home: string) => join(home, '.agents', 'skills')

export const SKILL_HOSTS: readonly SkillHostRow[] = [
  // ADR-0135: Claude Code's skills documentation, read on 2026-12-25 (`/name`; the Account's `skills`; `.claude/skills`
  // from the folder up to the repository root). Claude Code 2.1.356 does not list a skill only in `~/.agents/skills`.
  {
    family: 'claude',
    user: (p) => [join(p.account, 'skills')],
    project: ['.claude/skills'],
    invoke: (name) => `/${name}`,
    honours: { manual: true, hidden: true },
    // ADR-0136: Claude Code 2.1.356 in Orca 1.4.318, 2026-12-25: one send ran the skill; a draft was seen.
    box: (lines, anyTurn = false) => claudeBox(lines, { named: true, anyTurn }),
  },
  // ADR-0135: Codex 0.180.0's own `skills/list` in a throwaway HOME, 2026-12-25; `$name` from its documentation. A
  // skill without a description was not listed.
  {
    family: 'codex',
    user: (p) => [join(p.account, 'skills'), agents(p.home)],
    project: ['.agents/skills', '.codex/skills'],
    invoke: (name) => `$${name}`,
    // ADR-0139: Codex 0.180.0, 2026-12-26, pasted and typed in a throwaway HOME.
    picks: true,
    needs: 'description',
    honours: { manual: false, hidden: false },
    // ADR-0136, ADR-0139: Codex 0.180.0, 2026-12-26. It shows this hint only while its input is empty. The same sign
    // marks a row in its menus and an earlier prompt: under a prompt an answer starts at the edge, under the input
    // nothing does. Menus, views (`/status`) and its find line, which takes the keys, name the esc key below; its
    // search with ctrl+r names itself.
    box: (screen, anyTurn) => {
      // WHY: an idle Codex lets dots of braille drift around its input and over the hint in it.
      const lines = screen.map((l) => l.replace(/[\u2800-\u28ff]/g, ' ').trimEnd())
      if (!anyTurn && says(lines, 'esc to interrupt')) return 'busy'
      const at = lines.findLastIndex((l) => /^›/.test(l))
      // WHY: a rule closes the input in a window that has room for it.
      const below = lines.slice(at + 1)
      const rule = below.findLastIndex((l) => LINE.test(l))
      const end = rule < 0 ? below.findLastIndex((l) => / · [~/]/.test(l)) : rule
      const under = below.filter((l) => !LINE.test(l))
      if (under.some((l) => /^\S/.test(l)) || CODEX_ESC.test(under.join(' '))) return 'unreadable'
      // WHY: a draft may begin with the words of the hint, and then its next lines stand
      // under them, before the rule or, in a small window, the line with the model.
      const inside = screen.slice(at + 1, at + 1 + (end < 0 ? below.length : end))
      // WHY: braille can be a draft too: where a rule closes the input no dots drift, elsewhere three in a row are text.
      const more =
        below.slice(0, inside.length).some((l) => l) ||
        [screen[at] ?? '', ...inside].some((l) => /[\u2801-\u28ff]{3}/.test(l)) ||
        (rule >= 0 && inside.some((l) => l.trim()))
      if (lines[at] === '› Ask Codex to do anything') return more ? 'typed' : 'empty'
      return /^› (?!\d+\. )\S/.test(lines[at] ?? '') ? 'typed' : 'unreadable'
    },
  },
  // ADR-0135: the user guide Grok Build 2.0.25 installs, read on 2026-12-25; `grok inspect` in a throwaway HOME listed
  // the four user folders. It loads a project's skills only in a folder the user trusted.
  {
    family: 'grok',
    user: (p) => [
      join(p.account, 'skills'),
      agents(p.home),
      join(p.home, '.claude', 'skills'),
      join(p.home, '.cursor', 'skills'),
    ],
    project: ['.grok/skills', '.agents/skills', '.claude/skills', '.cursor/skills'],
    invoke: (name) => `/${name}`,
    honours: { manual: true, hidden: true },
    // ADR-0136: Grok Build 2.0.25, 2026-12-25. Orca reports no draft for a text of several lines, so the box decides.
    box: (lines, anyTurn) =>
      !anyTurn && (says(lines, 'Ctrl+c:cancel') || says(lines, '[stop]'))
        ? 'busy'
        : boxAt(lines, /^\s*╭─{8,}╮$/, /^\s*(│\s*)?❯/, /^\s*│ ❯\s*│$/, /^\s*╰─{8,}.*─╯$/),
  },
  // ADR-0135: the documentation and source pi 1.8.0 installs, read on 2026-12-25; not tried in a session.
  {
    family: 'pi',
    user: (p) => [join(p.account, 'skills'), agents(p.home)],
    project: ['.agents/skills'],
    here: ['.pi/skills'],
    invoke: (name) => `/skill:${name}`,
    needs: 'description',
    honours: { manual: true, hidden: false },
  },
  // ADR-0135, ADR-0168: the commands Antigravity CLI 1.6.4 announced over `agy acp` in a throwaway HOME, 2026-12-25, for
  // the main and a second app data folder; `/name` from its changelog; `disable-model-invocation: true` honoured in 1.6.5
  // (2026-12-30). The folders beside the Account's are the machine's own.
  {
    family: 'agy',
    user: (p) => [
      join(dirname(p.account), 'config', 'skills'),
      join(p.account, 'skills'),
      join(dirname(p.account), 'skills'),
      agents(p.home),
    ],
    project: ['.agents/skills'],
    invoke: (name) => `/${name}`,
    needs: 'frontmatter',
    honours: { manual: true, hidden: false },
    // ADR-0136: Antigravity CLI 1.6.4, 2026-12-25. Orca reports no draft for it, so the box decides.
    box: (lines, anyTurn) =>
      !anyTurn && says(lines, 'esc to cancel') ? 'busy' : boxAt(lines, LINE, /^\s*>/, AGY_EMPTY, LINE),
    excludes: {
      user: (p) => [join(dirname(p.account), 'config', 'skills.json')],
      project: '.agents/skills.json',
    },
  },
]

export const skillHostOf = (family: string): SkillHostRow | undefined =>
  SKILL_HOSTS.find((r) => r.family === family)
