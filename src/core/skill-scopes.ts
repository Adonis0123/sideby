// ADR-0106, spec §3.49: Skill Scopes. A user names skills that belong to some folders only (a scope: its paths and
// its skill names). A session sideby starts whose Project lies outside every path of the scopes that list a skill
// does not see that skill: Claude Code through `skillOverrides` in sideby's own `--settings` file, Codex through
// `-c skills.config=[{name=…,enabled=false}]`. Other Families have no per-session switch and are left alone. Every
// doubt leaves the skills visible: a folder outside any git checkout, one sideby cannot follow (`trustRoot`), a
// Launch sideby does not prepare. No `git` is run, and nothing is written into a Host directory.
// ADR-0107, spec §3.50: config `repoSkills` adds an on-demand layer for the skills a repository ships in its own
// `.claude/skills` and `.agents/skills`: in a session of that repository, those outside `keep` go to Claude Code as
// `skillOverrides` at the entry's `others` and to Codex as `enabled=false`, in the same one part as Skill Scopes.
// ADR-0108, spec §3.51: an entry's `collapse` names any skill (the user's own, a scoped one, one the repository ships)
// with its own mode in that repository's sessions; the strictest mode of all three lists wins. Codex has no
// name-only: there a name-only skill the checkout does not ship stays listed.
import { type Dirent, readdirSync, statSync } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import type { Env } from '../types.ts'
import { type TrustRoot, trustRoot } from './claude-trust.ts'
import { sha256 } from './fs-safe.ts'
import { prefersChinese } from './leaf-util.ts'
import type { SessionHookPart } from './session-hooks.ts'

/** ADR-0106: one entry of config `skillScopes`. */
export interface SkillScope {
  name: string
  /** Absolute, or `~` / `~/…` for the home folder. */
  paths: string[]
  skills: string[]
}

/** ADR-0106: what a session in one folder gets. `project` is the git checkout's main root, when there is one. */
export type ScopeVerdict =
  | { status: 'hide'; project: string; skills: string[]; scopes: string[] }
  | { status: 'show'; project?: string; why: string }

/**
 * ADR-0106: a scope path with `~` taken as `home`, as its real path: links are resolved before `..`, the way the
 * system reads the path (`/tmp/..` is `/private` where `/tmp` leads to `/private/tmp`). Null when it does not exist or
 * is not absolute: such a path holds no Project.
 */
export async function scopePath(p: string, home: string): Promise<string | null> {
  const full = p === '~' ? home : p.startsWith('~/') ? `${home}/${p.slice(2)}` : p
  return isAbsolute(full) ? realpath(full).catch(() => null) : null
}

const within = (project: string, dir: string) =>
  project === dir || project.startsWith(dir.endsWith(sep) ? dir : `${dir}${sep}`)

async function scopeVerdictWithRoot(
  scopes: readonly SkillScope[],
  root: TrustRoot,
  home: string,
): Promise<ScopeVerdict> {
  if (root.kind === 'unclear') return { status: 'show', why: root.why }
  if (root.kind === 'folder') return { status: 'show', why: `${root.folder} is not inside a git repository` }
  // WHY: resolve each unique scope path once concurrently instead of sequentially per scope.
  const uniquePaths = [...new Set(scopes.flatMap((s) => s.paths))]
  const resolved = new Map(
    await Promise.all(uniquePaths.map(async (p) => [p, await scopePath(p, home)] as const)),
  )
  const keep = new Set<string>()
  const away: SkillScope[] = []
  for (const s of scopes) {
    if (
      s.paths.some((p) => {
        const d = resolved.get(p) ?? null
        return d !== null && within(root.path, d)
      })
    ) {
      for (const k of s.skills) keep.add(k)
    } else away.push(s)
  }
  const skills = [...new Set(away.flatMap((s) => s.skills))].filter((k) => !keep.has(k)).sort()
  if (!skills.length)
    return { status: 'show', project: root.path, why: 'the project is inside the scopes of its skills' }
  const names = away.filter((s) => s.skills.some((k) => skills.includes(k))).map((s) => s.name)
  return { status: 'hide', project: root.path, skills, scopes: names }
}

/**
 * ADR-0106: which skills a session sideby starts in `folder` hides. The Project is found the way Carried Trust finds
 * it (`trustRoot`, files only): a linked worktree counts as its main checkout, wherever the worktree lives. A skill
 * stays visible when any scope that lists it holds the Project; the rest of the listed skills are hidden, sorted.
 */
export async function scopeVerdict(
  scopes: readonly SkillScope[],
  folder: string,
  home: string,
): Promise<ScopeVerdict> {
  if (!scopes.some((s) => s.skills.length)) return { status: 'show', why: 'no skill scope lists a skill' }
  return scopeVerdictWithRoot(scopes, await trustRoot(folder), home)
}

/** ADR-0107: how Claude Code lists a repository's skill outside `keep`: values of its `skillOverrides` (2.1.335). */
export const REPO_SKILL_MODES = ['user-invocable-only', 'name-only', 'off'] as const
export type RepoSkillMode = (typeof REPO_SKILL_MODES)[number]

/** ADR-0107: one entry of config `repoSkills`. */
export interface RepoSkills {
  /** A repository's main checkout: absolute, or `~` / `~/…` for the home folder. */
  root: string
  keep: string[]
  /** Default `user-invocable-only`. */
  others?: RepoSkillMode
  /** ADR-0108: skills listed less in this repository's sessions, each at its own mode, `keep` notwithstanding. */
  collapse?: Record<string, RepoSkillMode>
}

/** ADR-0108: how strict a mode is; where lists name one skill, the strictest wins. */
const MODE_RANK: Record<RepoSkillMode, number> = { 'name-only': 1, 'user-invocable-only': 2, off: 3 }

/** ADR-0108: the stricter of two modes. */
export const stricterMode = (a: RepoSkillMode | undefined, b: RepoSkillMode): RepoSkillMode =>
  a !== undefined && MODE_RANK[a] >= MODE_RANK[b] ? a : b

/** ADR-0107: the folders of a checkout whose subfolders are the skills the repository ships. */
export const REPO_SKILL_FOLDERS: readonly string[] = ['.claude/skills', '.agents/skills']

/** The skill names config `skillScopes` and `repoSkills` take; a folder named otherwise is no skill sideby lists. */
export const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

const errCode = (err: unknown) => (err as NodeJS.ErrnoException).code

/**
 * ADR-0107: the skills a checkout ships: the names of the folders, or links to folders, in its `.claude/skills` and
 * `.agents/skills`, sorted, no repeats. Only names are read, synchronously and one level deep. A missing folder ships
 * none; null when one cannot be read, so a Launch changes nothing.
 */
export function repoSkillNames(checkout: string): string[] | null {
  const out = new Set<string>()
  for (const f of REPO_SKILL_FOLDERS) {
    let entries: Dirent[]
    try {
      entries = readdirSync(join(checkout, f), { withFileTypes: true })
    } catch (err) {
      if (errCode(err) === 'ENOENT' || errCode(err) === 'ENOTDIR') continue
      return null
    }
    for (const e of entries) {
      if (!SKILL_NAME.test(e.name)) continue
      if (e.isDirectory()) out.add(e.name)
      else if (e.isSymbolicLink()) {
        let dir = false
        try {
          dir = statSync(join(checkout, f, e.name)).isDirectory()
        } catch {}
        if (dir) out.add(e.name)
      }
    }
  }
  return [...out].sort()
}

/** ADR-0107: the checkout a real folder inside a git checkout lies in: the nearest folder up that holds `.git`. */
export async function checkoutOf(folder: string): Promise<string | null> {
  for (let d = folder; ; d = dirname(d)) {
    if (
      await lstat(join(d, '.git')).then(
        () => true,
        () => false,
      )
    )
      return d
    if (dirname(d) === d) return null
  }
}

/**
 * ADR-0107: what config `repoSkills` gives a session in one folder. `on-demand` when an entry's `root` is the
 * Project: `skills` are the ones the session's own checkout ships outside `keep` (a linked worktree lists its own
 * folders, not its main checkout's), `kept` the ones inside.
 */
export type RepoVerdict =
  | {
      status: 'on-demand'
      project: string
      checkout: string
      root: string
      others: RepoSkillMode
      kept: string[]
      skills: string[]
      /** ADR-0108: the entry's `collapse`, as written (empty when it has none). */
      collapse: Record<string, RepoSkillMode>
    }
  | { status: 'show'; project?: string; why: string }

async function repoVerdictWithRoot(
  list: readonly RepoSkills[],
  root: TrustRoot,
  home: string,
): Promise<RepoVerdict> {
  if (root.kind === 'unclear') return { status: 'show', why: root.why }
  if (root.kind === 'folder') return { status: 'show', why: `${root.folder} is not inside a git repository` }
  const roots = await Promise.all(list.map((e) => scopePath(e.root, home)))
  const entry = list[roots.indexOf(root.path)]
  if (!entry) return { status: 'show', project: root.path, why: 'no repoSkills entry names this project' }
  const checkout = root.folder === root.path ? root.path : await checkoutOf(root.folder)
  const names = checkout === null ? null : repoSkillNames(checkout)
  if (!checkout || !names)
    return {
      status: 'show',
      project: root.path,
      why: `the skill folders of ${checkout ?? root.folder} cannot be read`,
    }
  const keep = new Set(entry.keep)
  return {
    status: 'on-demand',
    project: root.path,
    checkout,
    root: entry.root,
    others: entry.others ?? 'user-invocable-only',
    kept: names.filter((k) => keep.has(k)),
    skills: names.filter((k) => !keep.has(k)),
    collapse: { ...entry.collapse },
  }
}

/**
 * ADR-0107: which skills a session sideby starts in `folder` lists only on demand. The Project is found as for Skill
 * Scopes (`trustRoot`); an entry applies when its `root`, as a real path, is that Project exactly. The first such
 * entry wins.
 */
export async function repoVerdict(
  list: readonly RepoSkills[],
  folder: string,
  home: string,
): Promise<RepoVerdict> {
  if (!list.length) return { status: 'show', why: 'no repoSkills entry is set' }
  return repoVerdictWithRoot(list, await trustRoot(folder), home)
}

/** ADR-0107: what a session in one folder gets from both lists. `overrides` is sorted by skill name. */
export interface SessionSkills {
  scope: ScopeVerdict
  repo: RepoVerdict
  /** Claude Code's `skillOverrides`. */
  overrides: Record<string, RepoSkillMode>
  /** The on-demand skills Skill Scopes do not already turn off. */
  onDemand: string[]
  /** ADR-0108: the skills the entry's `collapse` names, sorted. */
  collapsed: string[]
  /** ADR-0143: the folders of the user's manual skills no list already treats as strictly, sorted. */
  manual: string[]
  /** ADR-0143: `overrides` as it is without the manual skills. */
  withoutManual: Record<string, RepoSkillMode>
  /**
   * ADR-0108: the skills Codex gets as `enabled=false`, sorted: every one of `overrides` but a name-only skill the
   * session's checkout does not ship (Codex has no name-only, and a user's own skill stays listed there).
   */
  codexOff: string[]
}

/**
 * ADR-0107: Skill Scopes and `repoSkills` for one folder: the skills a scope hides are `off`, the on-demand ones take
 * their entry's `others`, and `off` wins where both name a skill. Either side failing leaves its skills visible.
 * ADR-0108: the entry's `collapse` joins in, the strictest mode winning wherever lists name one skill.
 * ADR-0143: so do `manual`, the folder names of the skills only the user calls, in every folder, git or not.
 */
export async function sessionSkills(
  scopes: readonly SkillScope[],
  repos: readonly RepoSkills[],
  folder: string,
  home: string,
  manual: readonly string[] = [],
): Promise<SessionSkills> {
  const failed = (err: unknown) => ({ status: 'show' as const, why: String(err) })
  const hasScopes = scopes.some((s) => s.skills.length)
  const hasRepos = repos.length > 0
  // WHY: resolve trustRoot once when either scopes or repoSkills are configured, avoiding duplicate .git walks.
  const sharedRoot = hasScopes || hasRepos ? await trustRoot(folder).catch((err) => err as unknown) : null
  const [scope, repo] = await Promise.all([
    !hasScopes
      ? Promise.resolve({ status: 'show' as const, why: 'no skill scope lists a skill' })
      : sharedRoot && typeof sharedRoot === 'object' && 'kind' in sharedRoot
        ? scopeVerdictWithRoot(scopes, sharedRoot as TrustRoot, home).catch(failed)
        : Promise.resolve(failed(sharedRoot)),
    !hasRepos
      ? Promise.resolve({ status: 'show' as const, why: 'no repoSkills entry is set' })
      : sharedRoot && typeof sharedRoot === 'object' && 'kind' in sharedRoot
        ? repoVerdictWithRoot(repos, sharedRoot as TrustRoot, home).catch(failed)
        : Promise.resolve(failed(sharedRoot)),
  ])
  const off = new Set(scope.status === 'hide' ? scope.skills : [])
  const onDemand = repo.status === 'on-demand' ? repo.skills.filter((k) => !off.has(k)) : []
  const modes = new Map<string, RepoSkillMode>([...off].map((k) => [k, 'off'] as const))
  const collapsed: string[] = []
  if (repo.status === 'on-demand') {
    for (const k of onDemand) modes.set(k, repo.others)
    for (const [k, m] of Object.entries(repo.collapse)) {
      modes.set(k, stricterMode(modes.get(k), m))
      collapsed.push(k)
    }
  }
  const byName = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0)
  const withoutManual = Object.fromEntries([...modes].sort(byName))
  const decided: string[] = []
  for (const k of new Set(manual)) {
    const mode = stricterMode(modes.get(k), 'user-invocable-only')
    if (mode === modes.get(k)) continue
    modes.set(k, mode)
    decided.push(k)
  }
  const overrides = Object.fromEntries([...modes].sort(byName))
  const shipped = repo.status === 'on-demand' ? [...repo.kept, ...repo.skills] : []
  const codexOff = Object.keys(modesForHost(withoutManual, shipped, []))
  return {
    scope,
    repo,
    overrides,
    onDemand,
    collapsed: collapsed.sort(),
    manual: decided.sort(),
    withoutManual,
    codexOff,
  }
}

/**
 * ADR-0120: what a Host that lists only the modes `between` (besides on and off) gets for `overrides`: a mode it has
 * stays, one it lacks becomes `off`, except a name-only skill the checkout does not ship, which stays listed (a user's
 * own skill is never turned off for want of name-only; ADR-0108).
 */
export function modesForHost(
  overrides: Readonly<Record<string, RepoSkillMode>>,
  shipped: readonly string[],
  between: readonly RepoSkillMode[],
): Record<string, RepoSkillMode> {
  const ships = new Set(shipped)
  const out: Record<string, RepoSkillMode> = {}
  for (const [k, m] of Object.entries(overrides)) {
    if (m === 'off' || between.includes(m)) out[k] = m
    else if (m !== 'name-only' || ships.has(k)) out[k] = 'off'
  }
  return out
}

/** ADR-0107: one `repoSkills` entry as `sideby skills` and the Panel show it, read from its root's own checkout. */
export interface RepoLayer {
  root: string
  others: RepoSkillMode
  kept: number
  onDemand: string[]
  /** ADR-0108: the entry's `collapse`, as written (empty when it has none). */
  collapse: Record<string, RepoSkillMode>
  /** ADR-0108: how many of the `kept` skills `collapse` names, so listed less after all. */
  keptCollapsed: number
  why?: string
}

/** ADR-0107: every `repoSkills` entry, in order, with what its root ships; `why` when that cannot be read. */
export async function repoLayers(list: readonly RepoSkills[], home: string): Promise<RepoLayer[]> {
  return Promise.all(
    list.map(async (e): Promise<RepoLayer> => {
      const base = { root: e.root, others: e.others ?? 'user-invocable-only', collapse: { ...e.collapse } }
      const dir = await scopePath(e.root, home)
      const names = dir === null ? null : repoSkillNames(dir)
      if (!names)
        return {
          ...base,
          kept: 0,
          onDemand: [],
          keptCollapsed: 0,
          why: dir === null ? 'the folder does not exist' : 'its skill folders cannot be read',
        }
      const keep = new Set(e.keep)
      const kept = names.filter((k) => keep.has(k))
      return {
        ...base,
        kept: kept.length,
        onDemand: names.filter((k) => !keep.has(k)),
        keptCollapsed: kept.filter((k) => Object.hasOwn(base.collapse, k)).length,
      }
    }),
  )
}

/**
 * ADR-0106: every value Codex's clap parser gives the option `-<short>` / `--<long>` before `--`, in order: `-C d`,
 * `-Cd`, `-C=d`, `--cd d` and `--cd=d`, before or after a subcommand.
 */
function codexValues(args: readonly string[], short: string, long: string): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--') break
    if (a === `-${short}` || a === `--${long}`) {
      if (i + 1 < args.length) out.push(args[++i]!)
    } else if (a.startsWith(`--${long}=`)) out.push(a.slice(long.length + 3))
    else if (a.startsWith(`-${short}`) && !a.startsWith('--')) out.push(a.slice(2).replace(/^=/, ''))
  }
  return out
}

/**
 * ADR-0106: the folder a Codex session works in: its last `-C` / `--cd` (a subcommand's own wins over the one before
 * it, as Codex 0.173.0's `inherit_exec_root_options` does), else the folder sideby runs in.
 */
export function codexFolder(args: readonly string[], cwd: string): string {
  const cd = codexValues(args, 'C', 'cd').at(-1)
  return cd ? resolve(cwd, cd) : cwd
}

/**
 * ADR-0106: whether Codex arguments already set `skills.config` (or the whole `skills` table) with `-c` / `--config`
 * in any form. Codex takes the key before the first `=`, trimmed (`config_override.rs`), and a second override of the
 * same key replaces the first, so sideby adds none next to the user's own.
 */
export function codexSetsSkills(args: readonly string[]): boolean {
  return codexValues(args, 'c', 'config').some((v) => {
    const eq = v.indexOf('=')
    const key = eq < 0 ? '' : v.slice(0, eq).trim()
    return key === 'skills' || key === 'skills.config'
  })
}

/**
 * ADR-0106, ADR-0107: the session part for `overrides`: Claude's `skillOverrides` in its `--settings` file (named with
 * a hash of the skills and their modes, so two lists never share a file) and one `-c skills.config=[…]` for Codex,
 * which has no listing between on and off, so every skill named there is `enabled=false`. Codex keeps the user's own
 * `skills.config` entries next to these (it reads its user and session layers rule by rule). ADR-0108: Codex gets
 * `codexOff` only, and no `-c` when it is empty.
 */
export function skillScopeHookPart(
  overrides: Readonly<Record<string, RepoSkillMode>>,
  codexOff: readonly string[] = Object.keys(overrides),
): SessionHookPart {
  const toml = codexOff.map((k) => `{name=${JSON.stringify(k)},enabled=false}`).join(',')
  const key = Object.keys(overrides)
    .map((k) => (overrides[k] === 'off' ? k : `${k}=${overrides[k]}`))
    .join('\n')
  return {
    id: 'skill-scopes',
    claude: {},
    codex: {},
    settings: { skillOverrides: { ...overrides } },
    codexConfig: codexOff.length ? [`skills.config=[${toml}]`] : [],
    fileKey: sha256(key).slice(0, 12),
  }
}

/**
 * ADR-0106, ADR-0107: the lines a Launch prints when the user's own `--settings` or `skills.config` leaves no room:
 * one for the skills scopes hide, one for the repository's on-demand skills, each only when there are some.
 * ADR-0108: one more for the skills the repository's `collapse` names. ADR-0143: and one for the manual skills.
 */
export function skillScopeOwnLines(
  env: Env,
  own: string,
  hidden: number,
  onDemand: number,
  collapsed = 0,
  manual = 0,
): string[] {
  const s = (n: number) => (n === 1 ? '' : 's')
  const zh = prefersChinese(env)
  const out: string[] = []
  if (hidden)
    out.push(
      zh
        ? `sideby：已经给了 ${own}，这个会话不隐藏技能范围之外的 ${hidden} 个技能（\`sideby skills\` 可查看）。`
        : `sideby: ${own} is already given, so this session also shows the ${hidden} skill${s(hidden)} your skill scopes keep for other folders (\`sideby skills\` lists them).`,
    )
  if (onDemand)
    out.push(
      zh
        ? `sideby：已经给了 ${own}，这个会话照常列出本仓库的 ${onDemand} 个按需技能（\`sideby skills\` 可查看）。`
        : `sideby: ${own} is already given, so this session also lists the ${onDemand} on-demand skill${s(onDemand)} of this repository as usual (\`sideby skills\` lists them).`,
    )
  if (collapsed)
    out.push(
      zh
        ? `sideby：已经给了 ${own}，这个会话照常列出本仓库收起清单里的 ${collapsed} 个技能（\`sideby skills\` 可查看）。`
        : `sideby: ${own} is already given, so this session also lists the ${collapsed} skill${s(collapsed)} this repository's collapse list names as usual (\`sideby skills\` lists them).`,
    )
  if (manual)
    out.push(
      zh
        ? `sideby：已经给了 ${own}，这个会话里 AI 仍会看到 ${manual} 个你设为只在你点的时候用的技能（\`sideby skills manual\` 可查看）。`
        : `sideby: ${own} is already given, so in this session the AI also sees the ${manual} skill${s(manual)} you keep for your own calls (\`sideby skills manual\` lists them).`,
    )
  return out
}
