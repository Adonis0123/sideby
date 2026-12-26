// ADR-0120, spec §3.57: how each Host receives what Skill Scopes, `repoSkills` and the Collapse List decide. One row
// per Host says where the change lives (`session`: an option sideby adds to a session it starts; `repo-file`: a file in
// the repository's checkouts that every session of that Host reads), which listing modes it has between on and off,
// and the Host's own details. Everything else (the verdict, the strictest-mode rule, a missing mode becoming `off`)
// is shared, so a new Host is one row here plus, for a new kind of file, one `RepoSkillFileFormat`.
import { join } from 'node:path'
import { hasOption } from '../families/shared/handoff-args.ts'
import { trustRoot } from './claude-trust.ts'
import {
  AGY_SKILL_FILE,
  type CheckoutFile,
  checkoutsOf,
  ignoreApplied,
  type RepoSkillFileFormat,
  readCheckoutFile,
  setIgnore,
  syncCheckoutFile,
} from './repo-skill-file.ts'
import {
  checkoutOf,
  codexFolder,
  codexSetsSkills,
  modesForHost,
  type RepoSkillMode,
  type RepoSkills,
  type SessionSkills,
  type SkillScope,
  scopePath,
  sessionSkills,
} from './skill-scopes.ts'

interface DeliveryBase {
  family: string
  /** The modes the Host lists between on and off; a mode it lacks becomes `off` (`modesForHost`). */
  between: readonly RepoSkillMode[]
  /** The folder a session works in, from its arguments and the folder sideby runs in. */
  folder(args: readonly string[], cwd: string): string
}

/** ADR-0120: a Host whose sessions sideby starts get an option of their own. */
export interface SessionDelivery extends DeliveryBase {
  via: 'session'
  /** Whether the user's own arguments already set what sideby would add; then sideby adds nothing. */
  userSets(args: readonly string[]): boolean
  /** The user's own option, as the Launch notice names it. */
  own: string
}

/** ADR-0120: a Host that reads a skill list from the repository's checkouts. Only `repoSkills` repositories get one. */
export interface RepoFileDelivery extends DeliveryBase {
  via: 'repo-file'
  format: RepoSkillFileFormat
}

export type SkillDelivery = SessionDelivery | RepoFileDelivery

/** ADR-0120: the Hosts sideby changes skills for, in the order they are shown. */
export const SKILL_DELIVERIES: readonly SkillDelivery[] = [
  {
    family: 'claude',
    via: 'session',
    between: ['user-invocable-only', 'name-only'],
    folder: (_args, cwd) => cwd,
    userSets: (args) => hasOption(args, ['--settings']),
    own: '`--settings`',
  },
  {
    family: 'codex',
    via: 'session',
    between: [],
    folder: codexFolder,
    userSets: codexSetsSkills,
    own: '`-c skills.config`',
  },
  { family: 'agy', via: 'repo-file', between: [], folder: (_args, cwd) => cwd, format: AGY_SKILL_FILE },
]

export const deliveryOf = (family: string): SkillDelivery | undefined =>
  SKILL_DELIVERIES.find((d) => d.family === family)

/** ADR-0106: the Families whose sessions sideby starts get the change as an option (`sideby skills --json` `families`). */
export const SKILL_SCOPE_FAMILIES: readonly string[] = SKILL_DELIVERIES.filter(
  (d) => d.via === 'session',
).map((d) => d.family)

/** ADR-0120: one Host's row in `sideby skills --json` `dir.hosts`. */
export interface SkillHost {
  family: string
  via: SkillDelivery['via']
  between: RepoSkillMode[]
  /** What the Host gets in the folder; for a repo-file Host, what its file there should hold. */
  modes: Record<string, RepoSkillMode>
}

/**
 * ADR-0120: what one Host gets in a folder, sorted by skill name. ADR-0143: a Host that cannot hide a skill and still
 * let the user call it keeps the manual ones listed: `off` would take them from the user too.
 */
export function hostModes(v: SessionSkills, d: SkillDelivery): Record<string, RepoSkillMode> {
  if (d.via === 'repo-file' && v.repo.status !== 'on-demand') return {}
  const shipped = v.repo.status === 'on-demand' ? [...v.repo.kept, ...v.repo.skills] : []
  const modes = d.between.includes('user-invocable-only') ? v.overrides : v.withoutManual
  return modesForHost(modes, shipped, d.between)
}

/** ADR-0120: `sideby skills apply` for one repository and one Host: each checkout's file now and what it should hold. */
export interface RepoFilesPlan {
  family: string
  file: string
  /** The repository's main checkout. */
  main: string
  /** The `repoSkills` entry's `root`, as written; absent when none names the repository. */
  root?: string
  /** Whether sideby's lines are in `.git/info/exclude`: the user applied it, so Launches keep the files current. */
  applied: boolean
  checkouts: CheckoutFile[]
}

/**
 * ADR-0120: the plan for the repository `dir` lies in. With `off`, every checkout should hold nothing; otherwise what
 * the Host gets in that checkout (nothing when no `repoSkills` entry names the repository). Null outside git.
 */
export async function repoFilesPlan(
  d: RepoFileDelivery,
  scopes: readonly SkillScope[],
  repos: readonly RepoSkills[],
  dir: string,
  home: string,
  off = false,
): Promise<RepoFilesPlan | null> {
  const root = await trustRoot(dir)
  if (root.kind !== 'git') return null
  const main = root.path
  const [list, named] = await Promise.all([checkoutsOf(main), entryNames(repos, main, home)])
  let entryRoot: string | undefined
  const checkouts = await Promise.all(
    list.map(async (c) => {
      const v = off ? null : await sessionSkills(scopes, repos, c, home).catch(() => null)
      if (v?.repo.status === 'on-demand') entryRoot ??= v.repo.root
      // WHY: a checkout sideby cannot read gets nothing written or removed: `unsafe` is never touched.
      // WHY: nor does one whose skill folders cannot be read while an entry names the repository (not "no skills").
      if (!off && (!v || (named && v.repo.status !== 'on-demand')))
        return { checkout: c, path: join(c, d.format.file), state: 'unsafe' as const, want: [] }
      return readCheckoutFile(d.format, c, v ? Object.keys(hostModes(v, d)) : [])
    }),
  )
  return {
    family: d.family,
    file: d.format.file,
    main,
    ...(entryRoot ? { root: entryRoot } : {}),
    applied: await ignoreApplied(d.format, main),
    checkouts,
  }
}

/** ADR-0120: whether a `repoSkills` entry names the repository whose main checkout is `main`. */
async function entryNames(repos: readonly RepoSkills[], main: string, home: string): Promise<boolean> {
  return (await Promise.all(repos.map((e) => scopePath(e.root, home)))).includes(main)
}

/** ADR-0120: whether applying `plan` would change anything. */
export const planChanges = (plan: RepoFilesPlan, off: boolean): boolean =>
  plan.applied === off || plan.checkouts.some((c) => c.state === 'missing' || c.state === 'stale')

/** ADR-0120: one checkout `apply` could not change, with what to do about it. */
export interface RepoFileFailure {
  checkout: string
  error: string
}

/**
 * ADR-0120: carries out a plan: sideby's lines first when turning on, last when turning off (and kept while any of
 * sideby's files could not be removed, so git still does not list it). A checkout that fails does not stop the others.
 */
export async function applyRepoFiles(
  d: RepoFileDelivery,
  plan: RepoFilesPlan,
  off: boolean,
): Promise<{ changed: boolean; written: string[]; removed: string[]; failed: RepoFileFailure[] }> {
  let changed = false
  if (!off) changed = (await setIgnore(d.format, plan.main, true)) || changed
  const written: string[] = []
  const removed: string[] = []
  const failed: RepoFileFailure[] = []
  for (const c of plan.checkouts) {
    try {
      const r = await syncCheckoutFile(d.format, c)
      if (r === 'written') written.push(c.checkout)
      if (r === 'removed') removed.push(c.checkout)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      failed.push({
        checkout: c.checkout,
        error: `${c.path} could not be changed${code ? ` (${code})` : ''}; check that folder's permissions and run the command again`,
      })
    }
  }
  if (off && !failed.length) changed = (await setIgnore(d.format, plan.main, false)) || changed
  return { changed: changed || written.length > 0 || removed.length > 0, written, removed, failed }
}

/**
 * ADR-0120: at a Launch of a repo-file Host, brings the file of the session's own checkout up to date, only in a
 * repository the user applied. Never throws: a Launch goes on as it would without sideby.
 */
export async function refreshAtLaunch(
  d: RepoFileDelivery,
  scopes: readonly SkillScope[],
  repos: readonly RepoSkills[],
  folder: string,
  home: string,
): Promise<'written' | 'removed' | 'none'> {
  try {
    const root = await trustRoot(folder)
    if (root.kind !== 'git' || !(await ignoreApplied(d.format, root.path))) return 'none'
    const v = await sessionSkills(scopes, repos, folder, home)
    if (v.repo.status !== 'on-demand' && (await entryNames(repos, root.path, home))) return 'none'
    // WHY: an applied repository no entry names any more (or one sideby cannot read now) gets sideby's file removed,
    // as `apply` would, so a removed entry leaves no hidden switch behind.
    const checkout = v.repo.status === 'on-demand' ? v.repo.checkout : await checkoutOf(folder)
    if (!checkout) return 'none'
    const want = v.repo.status === 'on-demand' ? Object.keys(hostModes(v, d)) : []
    return await syncCheckoutFile(d.format, await readCheckoutFile(d.format, checkout, want))
  } catch {
    return 'none'
  }
}
