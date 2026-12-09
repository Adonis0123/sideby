// ADR-0120, spec §3.57: a Host with no per-session skill switch (Antigravity CLI) reads a skill list a repository
// keeps in its own checkout. sideby writes that file only into the checkouts of a repository config `repoSkills`
// names, once the user applied it there (`sideby skills apply --yes`); the line that keeps git from showing it sits in
// the repository's `.git/info/exclude` and doubles as that consent. sideby owns a file only while its bytes are exactly
// what sideby renders from the list inside it; any other file (the repository's own, a user's edit, a link) is left
// alone and reported. No `git` is run.
import { lstat, mkdir, readdir, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { worktreeMain } from './claude-trust.ts'
import { fileHash, readSmallFile, sha256, writeFileAtomic, writeIfUnchanged } from './fs-safe.ts'

/** ADR-0120: how one Host's repository skill file looks. */
export interface RepoSkillFileFormat {
  /** Relative to a checkout's root. */
  file: string
  /** The words of the comment line sideby puts before its line in `.git/info/exclude`. */
  ignoreNote: string
  render(off: readonly string[]): string
  /** The list a file sideby wrote holds; null when the text is not exactly what `render` gives for it. */
  owned(text: string): string[] | null
}

/** ADR-0120: Antigravity CLI (1.5.27) merges the `exclude` of each `.agents/skills.json` from the folder up to its git root. */
export const AGY_SKILL_FILE: RepoSkillFileFormat = {
  file: '.agents/skills.json',
  ignoreNote:
    'sideby: Antigravity CLI repository skills (`sideby skills apply --off` removes these two lines)',
  render: (off) => `${JSON.stringify({ _generatedBy: 'sideby', exclude: [...off] }, null, 2)}\n`,
  owned(text) {
    let j: unknown
    try {
      j = JSON.parse(text)
    } catch {
      return null
    }
    if (typeof j !== 'object' || j === null || Array.isArray(j)) return null
    const o = j as Record<string, unknown>
    if (Object.keys(o).join(',') !== '_generatedBy,exclude' || o._generatedBy !== 'sideby') return null
    const ex = o.exclude
    if (!Array.isArray(ex) || !ex.every((s) => typeof s === 'string')) return null
    return this.render(ex) === text ? ex : null
  },
}

/**
 * ADR-0120: one checkout's file. `missing` and `stale` are what `apply` changes; `current` needs nothing (also a
 * missing file when nothing is to be turned off); `foreign` (not sideby's) and `unsafe` (a link, not a file, cannot be
 * read) are never touched.
 */
export type RepoFileState = 'missing' | 'current' | 'stale' | 'foreign' | 'unsafe'

export interface CheckoutFile {
  checkout: string
  path: string
  state: RepoFileState
  /** What sideby would have the file hold; empty means the file should not be there. */
  want: string[]
  /** What sideby's own file holds now. */
  has?: string[]
}

const MAX = 256 * 1024
const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i])

/** ADR-0120: what one checkout's file is, against the list sideby wants there. */
export async function readCheckoutFile(
  fmt: RepoSkillFileFormat,
  checkout: string,
  want: readonly string[],
): Promise<CheckoutFile> {
  const path = join(checkout, fmt.file)
  const base = { checkout, path, want: [...want] }
  const dir = await lstat(dirname(path)).catch(() => null)
  if (dir && !dir.isDirectory()) return { ...base, state: 'unsafe' }
  const st = dir ? await lstat(path).catch(() => null) : null
  if (!st) return { ...base, state: want.length ? 'missing' : 'current' }
  if (!st.isFile()) return { ...base, state: 'unsafe' }
  const text = await readSmallFile(path, MAX)
  if (text === undefined) return { ...base, state: 'unsafe' }
  const has = fmt.owned(text)
  if (!has) return { ...base, state: 'foreign' }
  return { ...base, has, state: want.length && same(has, want) ? 'current' : 'stale' }
}

/**
 * ADR-0120: brings one checkout's file to `want`: writes a missing one, rewrites or removes sideby's own, and leaves
 * the rest. Rewrites and removals happen only while the bytes are still the ones just read.
 */
export async function syncCheckoutFile(
  fmt: RepoSkillFileFormat,
  f: CheckoutFile,
): Promise<'written' | 'removed' | 'none'> {
  if (f.state !== 'missing' && f.state !== 'stale') return 'none'
  if (f.state === 'missing') {
    const dir = dirname(f.path)
    await mkdir(dir, { recursive: true })
    if (!(await lstat(dir)).isDirectory()) return 'none'
    // WHY: "still missing" is checked by lstat, not by hash: a file another program made that sideby cannot read must
    // not count as missing and be replaced.
    const missing = async () => (await lstat(f.path).catch(() => null)) === null
    if (!(await missing())) return 'none'
    return (await writeFileAtomic(f.path, fmt.render(f.want), 0o644, missing)) ? 'written' : 'none'
  }
  const dirSt = await lstat(dirname(f.path)).catch(() => null)
  if (!dirSt?.isDirectory()) return 'none'
  const text = await readSmallFile(f.path, MAX)
  if (text === undefined || !fmt.owned(text)) return 'none'
  if (!f.want.length) {
    if ((await fileHash(f.path)) !== sha256(text)) return 'none'
    await rm(f.path, { force: true })
    return 'removed'
  }
  return (await writeIfUnchanged(f.path, sha256(text), fmt.render(f.want), 0o644)) ? 'written' : 'none'
}

/**
 * ADR-0120: the two lines sideby adds to `.git/info/exclude`. The comment says when sideby also added the line break
 * before them or made the file, so removing them gives back the file byte for byte (or no file).
 */
type IgnoreKind = 'plain' | 'break' | 'created'
const IGNORE_TAIL: Record<IgnoreKind, string> = {
  plain: '',
  break: ' [sideby added the line break before this line]',
  created: ' [sideby made this file]',
}
const ignoreBlock = (fmt: RepoSkillFileFormat, k: IgnoreKind) =>
  `${k === 'break' ? '\n' : ''}# ${fmt.ignoreNote}${IGNORE_TAIL[k]}\n/${fmt.file}\n`
const ignoreKind = (fmt: RepoSkillFileFormat, text: string): IgnoreKind | null =>
  (['break', 'created', 'plain'] as const).find((k) => text.includes(ignoreBlock(fmt, k))) ?? null
const excludeFile = (main: string) => join(main, '.git', 'info', 'exclude')

/** ADR-0120: whether the repository whose main checkout is `main` has sideby's lines, i.e. was applied. */
export async function ignoreApplied(fmt: RepoSkillFileFormat, main: string): Promise<boolean> {
  return ignoreKind(fmt, (await readSmallFile(excludeFile(main), MAX)) ?? '') !== null
}

/** ADR-0120: adds or removes sideby's lines, only while the file is unchanged since read; true when it changed. */
export async function setIgnore(fmt: RepoSkillFileFormat, main: string, on: boolean): Promise<boolean> {
  const path = excludeFile(main)
  // WHY: `.git` (a folder: `trustRoot` checked it) and `.git/info` must be real folders, so a link there never leads
  // the write out of the repository.
  const info = await lstat(dirname(path)).catch(() => null)
  if (info && !info.isDirectory())
    throw new Error(
      `${dirname(path)} is not a plain folder, so sideby leaves it alone; make it one and run the command again`,
    )
  const st = await lstat(path).catch(() => null)
  if (st && !st.isFile())
    throw new Error(
      `${path} is not a regular file, so sideby leaves it alone; make it a plain file and run the command again`,
    )
  const text = st ? await readSmallFile(path, MAX) : ''
  if (text === undefined)
    throw new Error(`${path} cannot be read; check its permissions and run the command again`)
  const has = ignoreKind(fmt, text)
  if ((has !== null) === on) return false
  const changedMsg = `${path} changed while sideby was writing it; run the command again`
  if (!on) {
    const next = text.replace(ignoreBlock(fmt, has!), '')
    if (has === 'created' && next === '') {
      if ((await fileHash(path)) !== sha256(text)) throw new Error(changedMsg)
      await rm(path, { force: true })
      return true
    }
    if (!(await writeIfUnchanged(path, sha256(text), next, st!.mode & 0o777))) throw new Error(changedMsg)
    return true
  }
  const kind: IgnoreKind = !st ? 'created' : text && !text.endsWith('\n') ? 'break' : 'plain'
  if (Buffer.byteLength(text + ignoreBlock(fmt, kind)) > MAX)
    throw new Error(`${path} is too large for sideby to change safely; shorten it and run the command again`)
  if (!st) await mkdir(dirname(path), { recursive: true })
  const ok = await writeIfUnchanged(
    path,
    st ? sha256(text) : null,
    text + ignoreBlock(fmt, kind),
    st ? st.mode & 0o777 : 0o644,
  )
  if (!ok) throw new Error(changedMsg)
  return true
}

/**
 * ADR-0120: the main checkout and every linked worktree of the repository whose main checkout is `main`, from
 * `.git/worktrees/*` alone; a worktree counts only when its `.git` file points back at `main` exactly.
 */
export async function checkoutsOf(main: string): Promise<string[]> {
  const out = [main]
  const names = await readdir(join(main, '.git', 'worktrees')).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return [] as string[]
    throw new Error(
      `${join(main, '.git', 'worktrees')} cannot be read (${err.code ?? 'error'}), so sideby cannot find every worktree; check its permissions and run the command again`,
    )
  })
  for (const n of names.sort()) {
    const back = (await readSmallFile(join(main, '.git', 'worktrees', n, 'gitdir'), 4096))?.trim()
    if (!back) continue
    // WHY: git 2.48+ may record the path relative to this folder (`worktree.useRelativePaths`).
    const wt = dirname(resolve(join(main, '.git', 'worktrees', n), back))
    if ((await worktreeMain(wt)) === main) out.push(wt)
  }
  return out
}
