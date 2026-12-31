import { execFileSync } from 'node:child_process'
import { posix } from 'node:path'
import { BUILTIN_THEMES } from '../../src/panel/themes.ts'
import { DEMO_HTML, markBetweenMarkers, outroMark } from '../demo-mark.ts'
import { buildTokens } from '../design-system.ts'
import { manifestText } from '../manifest.ts'
import { exists, FILES, hits, minus, ROOT, type Rule, read, repeated } from './repo.ts'

const under = (re: RegExp): string[] => FILES.filter((f) => re.test(f))
const WORKFLOWS = under(/^\.github\/workflows\/[^/]+\.ya?ml$/)
const ADRS = under(/^docs\/adr\/\d{4}-[^/]+\.md$/)
const CODE = under(/^(src|scripts|mods|testing)\/.*\.(ts|js|mjs|sh)$/)
const SPEC = 'docs/specs/2026-10-05-sideby-v0.1-design.md'
const adrOf = (f: string): string => f.slice('docs/adr/'.length, 'docs/adr/0000'.length)

/** Two decisions share 0078: shipped texts cite both, so neither can be renumbered. */
const SHARED_ADR = new Set(['0078'])

const outline = (f: string): string =>
  [
    ...read(f)
      .replace(/```[\s\S]*?```/g, '')
      .matchAll(/^(#+) /gm),
  ]
    .map((m) => m[1]?.length)
    .join()

const cited = (re: RegExp, known: ReadonlySet<string>): string[] =>
  CODE.flatMap((f) =>
    [...new Set([...read(f).matchAll(re)].map((m) => m[1] ?? ''))]
      .filter((n) => !known.has(n))
      .map((n) => `${f} cites ${n}`),
  )

function brokenLinks(): string[] {
  const docs = under(/\.md$/).filter((f) => !/^(docs\/(specs|plans)|\.agents)\//.test(f))
  const links = docs.flatMap((f) =>
    [...read(f).matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)/g)]
      .map((m) => m[1] ?? '')
      .filter((to) => !exists(posix.join(posix.dirname(f), to)))
      .map((to) => `${f} links to ${to}`),
  )
  const named = under(/^(AGENTS|CONTRIBUTING)\.md$|^docs\/agents\/.*\.md$/).flatMap((f) =>
    [
      ...read(f).matchAll(
        /`((?:src|core|families|cli|panel|scripts|docs|mods|testing)\/[\w./-]+\.(?:ts|js|mjs|md|sh|json))`/g,
      ),
    ]
      .map((m) => m[1] ?? '')
      .filter((to) => !['', 'src/', 'mods/orca/'].some((base) => exists(base + to)))
      .map((to) => `${f} names ${to}`),
  )
  return [...links, ...named]
}

function skillReferences(): string[] {
  const linked = new Set(
    [...read('skills/sideby/SKILL.md').matchAll(/`references\/([a-z-]+\.md)`/g)].map((m) => m[1] ?? ''),
  )
  const files = under(/^skills\/sideby\/references\/[^/]+\.md$/).map((f) => posix.basename(f))
  return [
    ...minus(files, linked).map((f) => `SKILL.md never links references/${f}`),
    ...minus(linked, files).map((f) => `SKILL.md links references/${f}, which does not exist`),
  ]
}

function staleTokens(): string[] {
  const notes = JSON.parse(read('design-system/notes.json')) as Parameters<typeof buildTokens>[0]
  const tokens = buildTokens(notes, { ref: '', date: '' })
  const ids = BUILTIN_THEMES.flatMap((t) => [`${t.id}-light`, `${t.id}-dark`])
  const styles = tokens.type.groups.flatMap((g) => g.styles.map((s) => s.name))
  return [
    ...minus(
      ids,
      tokens.color.themes.map((t) => t.id),
    ).map((id) => `no exported theme ${id}`),
    ...minus(
      Object.keys(notes.color),
      tokens.color.tokens.map((t) => t.name),
    ).map((n) => `color.${n} is stale`),
    ...minus(Object.keys(notes.type), styles).map((n) => `type.${n} is stale`),
  ]
}

const SUBJECT =
  /^(\S+ )?(feat|fix|docs|test|refactor|chore|perf|style|build|ci|revert|merge)(\([^)]+\))?!?: \S/

/** Commits not on origin/main yet. A shallow CI checkout has no such ref, so only a full clone checks them. */
function subjects(): string[] {
  try {
    return execFileSync('git', ['log', '--no-merges', '--format=%s', 'origin/main..HEAD'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .split('\n')
      .filter((s) => s && !(SUBJECT.test(s) && /^\p{Extended_Pictographic}/u.test(s)))
  } catch {
    console.warn('repo-lint commit-subjects: not checked, there is no origin/main here')
    return []
  }
}

export const docRules: Rule[] = [
  {
    id: 'pinned-actions',
    fix: 'Pin every action to a full commit SHA and write its version after it: `uses: owner/name@<40 hex> # v1.2.3`.',
    find: () =>
      hits(WORKFLOWS, /^(?!\s*#).*\buses['"]?\s*:(?!\s*['"]?\.\/)/).filter((at) => {
        const [file = '', line = '1'] = at.split(':')
        return !/@[0-9a-f]{40}\b.* # v/.test(read(file).split('\n')[Number(line) - 1] ?? '')
      }),
  },
  {
    id: 'workflow-secrets',
    fix: 'Publish through trusted publishing: no `pull_request_target` and no npm token in a workflow.',
    find: () => hits(WORKFLOWS, /^(?!\s*#).*(?:pull_request_target|NPM_TOKEN|NODE_AUTH_TOKEN)/),
  },
  {
    id: 'language-pairs',
    fix: 'Give the English and the Chinese page the same headings, at the same levels.',
    find: () =>
      ['README.md', ...under(/^docs\/guide\/[^/]+(?<!\.zh-CN)\.md$/)].filter((f) => {
        const zh = f.replace(/\.md$/, '.zh-CN.md')
        return !exists(zh) || outline(f) !== outline(zh)
      }),
  },
  {
    id: 'example-emails',
    fix: 'Use an address at example.com, never one a person could have.',
    find: () =>
      under(/^(src|docs|skills|testing|scripts|mods|README|CONTEXT|AGENTS|CONTRIBUTING|llms)/)
        .filter((f) => /\.(ts|js|mjs|md|json|txt)$/.test(f))
        // WHY: a licence names its authors as they wrote it, and it has to stay as it is.
        .filter((f) => !f.startsWith('mods/orca/panel/vendor/'))
        .flatMap((f) =>
          [...read(f).matchAll(/\b[\w.+-]+@([\w-]+\.(?:com|dev|io|net|org|cn))\b/gi)]
            .filter((m) => !/^(example\.|users\.noreply|x\.dev$|work\.dev$)/i.test(m[1] ?? ''))
            .filter((m) => !/^(you|me|b)@gmail\.com$/.test(m[0]))
            .map((m) => `${f}: ${m[0]}`),
        ),
  },
  {
    id: 'adr-numbers',
    fix: 'Give the newer ADR the next free number.',
    find: () => repeated(ADRS.map(adrOf)).filter((n) => !SHARED_ADR.has(n)),
  },
  {
    id: 'cited-decisions',
    fix: 'Cite an ADR in docs/adr/ or a section of the spec that exists.',
    find: () => [
      ...cited(/\bADR-(\d{4})\b/g, new Set(ADRS.map(adrOf))),
      ...cited(
        /\bspec §(\d+(?:\.\d+)+)/g,
        new Set([...read(SPEC).matchAll(/^#+ (\d+(?:\.\d+)*)/gm)].map((m) => m[1] ?? '')),
      ),
    ],
  },
  { id: 'doc-links', fix: 'Point it at a file that exists.', find: brokenLinks },
  {
    id: 'skill-references',
    fix: 'Give every file in skills/sideby/references/ a row in SKILL.md, and remove rows without a file.',
    find: skillReferences,
  },
  {
    id: 'demo-mark',
    fix: 'Run `node scripts/demo-mark.ts`, then retake the GIF.',
    find: () =>
      markBetweenMarkers(read(posix.relative(ROOT, DEMO_HTML))) === outroMark()
        ? []
        : ['docs/assets/demo.html has an old outro mark'],
  },
  {
    id: 'design-notes',
    fix: 'Rename or remove the note in design-system/notes.json.',
    find: staleTokens,
  },
  {
    id: 'plugin-warning',
    fix: "Keep saying that a plugin runs with the user's full permissions, in the template, in both outputs of `sideby plugins` and in both guides.",
    find: () =>
      Object.entries({
        'src/plugins/scaffold.ts': /full permissions/,
        'src/cli/commands.ts': /(?:Plugins run as you, with your permissions[\s\S]*){2}/,
        'docs/guide/plugins.md': /with your full permissions/,
        'docs/guide/plugins.zh-CN.md': /权限/,
      })
        .filter(([f, re]) => !re.test(read(f)))
        .map(([f]) => f),
  },
  {
    id: 'assets-manifest',
    fix: 'Run `node scripts/readme-assets.ts --mark <id>` again, or fix manifestText in scripts/manifest.ts: it writes docs/assets/manifest.json other than biome wants it.',
    find: () => {
      const text = read('docs/assets/manifest.json')
      return manifestText(JSON.parse(text)) === text ? [] : ['docs/assets/manifest.json']
    },
  },
  {
    id: 'commit-subjects',
    fix: 'Write emoji + Conventional Commits, for example `✨ feat(codex): read quota from rollout files`.',
    find: subjects,
  },
]
