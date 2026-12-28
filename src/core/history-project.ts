// The Project of a Session (spec §3.33): the git repository its working directory is in. A worktree's `.git` is a
// file naming `<main>/.git/worktrees/<name>`, so worktrees fold into their main repository. A folder that is gone
// keeps the root known for it, else the repository it was in.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'

export interface Project {
  /** The repository root, or the working directory outside a repository. */
  path: string
  /** True when the working directory no longer exists. */
  gone: boolean
}

const SIBLINGS_MAX = 200

type PathKind = 'dir' | 'file' | 'none'

function kindSync(p: string): PathKind {
  try {
    const st = statSync(p, { throwIfNoEntry: false })
    if (!st) return 'none'
    return st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'none'
  } catch {
    return 'none'
  }
}

/** The main repository a worktree's `.git` file points into, when it has the usual `.git/worktrees/<name>` form. */
function worktreeMainSync(gitFile: string): string | undefined {
  try {
    const text = readFileSync(gitFile, 'utf8')
    const m = /^gitdir:\s*(.+)$/m.exec(text)
    if (!m) return undefined
    const gitdir = resolve(dirname(gitFile), m[1]!.trim())
    const at = gitdir.lastIndexOf(`${sep}.git${sep}worktrees${sep}`)
    return at > 0 ? gitdir.slice(0, at) : undefined
  } catch {
    return undefined
  }
}

/** Resolves Projects, remembering each working directory for the life of this object. */
export class ProjectResolver {
  #memo = new Map<string, Promise<Project>>()
  #kinds = new Map<string, PathKind>()
  #repos = new Map<string, string | undefined>()
  #worktrees = new Map<string, string | undefined>()
  #siblings = new Map<string, string | undefined>()

  /**
   * A working directory that is gone keeps the root known for it. Else it counts as the repository whose worktrees are
   * the only checkouts beside it (`<worktrees>/<repo>/<task>`, ADR-0131), else as the one its nearest folder that is
   * still there lies in (a removed worktree under `<repo>/.worktrees/`, ADR-0078), else as itself.
   */
  resolve(cwd: string | undefined, hostRoot?: string): Promise<Project> {
    const key = `${cwd ?? ''}\0${hostRoot ?? ''}`
    let p = this.#memo.get(key)
    if (!p) {
      // WHY: memoize stat/git-root lookups across sibling directories and resolve synchronously without threadpool dispatch overhead.
      p = Promise.resolve(this.#find(cwd, hostRoot))
      this.#memo.set(key, p)
    }
    return p
  }

  #kind(p: string): PathKind {
    let k = this.#kinds.get(p)
    if (k === undefined) {
      k = kindSync(p)
      this.#kinds.set(p, k)
    }
    return k
  }

  #worktreeMain(gitFile: string): string | undefined {
    if (this.#worktrees.has(gitFile)) return this.#worktrees.get(gitFile)
    const main = worktreeMainSync(gitFile)
    this.#worktrees.set(gitFile, main)
    return main
  }

  #repoOf(dir: string): string | undefined {
    if (this.#repos.has(dir)) return this.#repos.get(dir)
    const gitPath = join(dir, '.git')
    const git = this.#kind(gitPath)
    let found: string | undefined
    if (git === 'dir') found = dir
    else if (git === 'file') found = this.#worktreeMain(gitPath) ?? dir
    else {
      const up = dirname(dir)
      found = up === dir ? undefined : this.#repoOf(up)
    }
    this.#repos.set(dir, found)
    return found
  }

  #repoBeside(dir: string): string | undefined {
    if (this.#siblings.has(dir)) return this.#siblings.get(dir)
    const repos = new Set<string>()
    try {
      const names = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory())
      // WHY: a folder of worktrees is small; a home or temp folder is not worth a stat per entry.
      for (const e of names.length <= SIBLINGS_MAX ? names : []) {
        const git = join(dir, e.name, '.git')
        const kind = this.#kind(git)
        if (kind !== 'none') repos.add((kind === 'file' && this.#worktreeMain(git)) || join(dir, e.name))
      }
    } catch {}
    const found = repos.size === 1 ? [...repos][0] : undefined
    const repo = found && dirname(found) !== dir ? found : undefined
    this.#siblings.set(dir, repo)
    return repo
  }

  #find(cwd: string | undefined, hostRoot?: string): Project {
    if (!cwd || !isAbsolute(cwd)) return { path: hostRoot ?? cwd ?? '', gone: false }
    if (this.#kind(cwd) !== 'dir') {
      const resolvedCwd = resolve(cwd)
      // resolve() drops a trailing separator (Grok records `<repo>/`), so it groups with the live folder's Project.
      const root = hostRoot && isAbsolute(hostRoot) ? resolve(hostRoot) : resolvedCwd
      // WHY: when root is the missing cwd itself, `<root>/.git` cannot exist; skip redundant stat.
      const gitPath = join(root, '.git')
      const main =
        root !== resolvedCwd && this.#kind(gitPath) === 'file' ? this.#worktreeMain(gitPath) : undefined
      if (main) return { path: main, gone: true }
      if (root !== resolvedCwd && this.#kind(root) === 'dir') return { path: root, gone: true }
      const beside = this.#repoBeside(dirname(root))
      if (beside) return { path: beside, gone: true }
      let there = dirname(root)
      while (this.#kind(there) !== 'dir' && dirname(there) !== there) there = dirname(there)
      return { path: this.#repoOf(there) ?? root, gone: true }
    }
    const resolved = resolve(cwd)
    return { path: this.#repoOf(resolved) ?? resolved, gone: false }
  }
}

/** Of these Projects, those whose folder is still there. */
export const livingProjects = (paths: Iterable<string>): Set<string> =>
  new Set([...new Set(paths)].filter((p) => p && kindSync(p) === 'dir'))

/** A short name for a Project: its folder name, with as many parent folders as it takes to tell it from another Project of the same name. */
export function projectNames(paths: Iterable<string>): Map<string, string> {
  const byBase = new Map<string, string[]>()
  for (const p of new Set(paths)) {
    const b = basename(p) || p
    byBase.set(b, [...(byBase.get(b) ?? []), p])
  }
  const out = new Map<string, string>()
  for (const [b, list] of byBase) {
    if (list.length === 1) {
      out.set(list[0]!, b)
      continue
    }
    const parts = list.map((p) => p.split(/[\\/]+/).filter(Boolean))
    const tail = (seg: string[], n: number) => seg.slice(-n).join('/')
    // How many of these Projects end with each tail of `n` folders, counted once per `n`.
    const tails = new Map<number, Map<string, number>>()
    const shared = (seg: string[], n: number): boolean => {
      let count = tails.get(n)
      if (!count) {
        count = new Map()
        for (const o of parts) count.set(tail(o, n), (count.get(tail(o, n)) ?? 0) + 1)
        tails.set(n, count)
      }
      return count.get(tail(seg, n))! > 1
    }
    for (const [i, p] of list.entries()) {
      const seg = parts[i]!
      let n = 2
      while (n < seg.length && shared(seg, n)) n++
      out.set(p, tail(seg, n))
    }
  }
  return out
}

/**
 * The Projects a name given to `--project` may mean: the one whose shown name it is, else every Project whose path
 * ends with it. A shown name is unique, so it wins over a path tail it shares with a longer path (`a/app` for
 * `/a/app` beside `/x/a/app`).
 */
export function projectsNamed(names: ReadonlyMap<string, string>, p: string): string[] {
  const all = [...names.keys()]
  const named = all.filter((x) => names.get(x) === p)
  if (named.length === 1) return named
  return all.filter((x) => names.get(x) === p || x.endsWith(`/${p}`))
}

/** The folder name of the Orca bot a working directory belongs to: `~/.orca/bots/<folder>` (ADR-0130). */
export const orcaBotOf = (cwd: string | undefined): string | undefined =>
  /[\\/]\.orca[\\/]bots[\\/]([^\\/]+)/.exec(cwd ?? '')?.[1]

/** ADR-0154: `projectName` is unique among the folders asked about together; `bot` is an Orca bot's folder name. */
export interface ProjectOf {
  project: string
  projectName: string
  bot?: string
}

/** ADR-0154: the Project of each folder, named together, so every list that groups by Project says the same. */
export async function projectsOf(
  folders: Iterable<string>,
  resolver = new ProjectResolver(),
): Promise<Map<string, ProjectOf>> {
  const at = new Map<string, string>()
  for (const f of new Set(folders)) if (f) at.set(f, (await resolver.resolve(f)).path)
  const names = projectNames([...at.values()].filter(Boolean))
  return new Map(
    [...at].map(([f, project]) => {
      const bot = orcaBotOf(f)
      return [f, { project, projectName: names.get(project) || project, ...(bot ? { bot } : {}) }]
    }),
  )
}

/** ADR-0154: `sessions` with the Project each works in; one without a working directory is left as it is. */
export async function withProjects<T extends { cwd?: string }>(
  sessions: readonly T[],
): Promise<(T & Partial<ProjectOf>)[]> {
  const of = await projectsOf(sessions.flatMap((s) => (s.cwd ? [s.cwd] : [])))
  return sessions.map((s) => ({ ...s, ...(s.cwd ? of.get(s.cwd) : undefined) }))
}
