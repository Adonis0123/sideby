// ADR-0111: `sideby orca open` starts a session in a new Orca worktree, in the first terminal Orca gives that worktree.
// Tried with Orca 1.4.287 on macOS on 2026-12-04. A terminal opened with `orca terminal create --command` or
// `orca agent launch` in a worktree Orca has not shown yet can end up `orphaned` (outside the tab layout), so this
// never opens one: it types into the worktree's own first terminal. Every check that can fail runs before the
// worktree exists; a later failure names the worktree and leaves it, never removes it.
import { createHash } from 'node:crypto'
import { readdir, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { OrcaDeps } from '../panel/orca.ts'
import { UserError } from './errors.ts'
import { ownedFolder, readSmallFile, writeFileAtomic } from './fs-safe.ts'

/** ADR-0111: a worktree name Orca and a tab title take as is. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export interface OrcaOpenInput {
  /** A folder of the repository: its own folder, a subfolder, or one of its Orca worktrees. */
  repo: string
  name: string
  /** The one line typed into the new terminal; built and checked by the caller. */
  command: string
  /** The worktree's display name in Orca, which the tab title then shows (ADR-0105); the name when absent. */
  title?: string
  /** The git branch for the worktree; Orca's default (`<user>/<name>`) when absent. */
  branch?: string
  dryRun?: boolean
  /** sideby's state folder, where each worktree this command made is recorded (ADR-0111 amendment). */
  stateDir: string
  /** How many such worktrees may exist at once; 0 for no limit. */
  limit: number
  now?: Date
}

/** One worktree `sideby orca open` made that Orca still lists (ADR-0111 amendment). */
export interface OpenedWorktree {
  name: string
  worktree: string
  at: string
}

export interface OrcaOpenResult {
  repo: string
  name: string
  command: string
  dryRun: boolean
  worktree?: string
  terminal?: string
  /** Set when Orca confirmed the display name before the session started. */
  title?: string
  /** The worktrees this command made that Orca still lists, this one included once made, and the limit. */
  opened: { limit: number; worktrees: OpenedWorktree[] }
}

export interface OrcaOpenDeps {
  /** Runs the Orca CLI; `worktree create` gets a longer limit than the others. */
  orca: OrcaDeps['run']
  createOrca?: OrcaDeps['run']
  sleep(ms: number): Promise<void>
}

const answer = (out: { exitCode: number; stdout: string }): Record<string, unknown> | undefined => {
  try {
    const v: unknown = JSON.parse(out.stdout)
    if (out.exitCode !== 0 || !v || typeof v !== 'object') return undefined
    const o = v as { ok?: unknown; result?: unknown }
    return o.ok === true && o.result && typeof o.result === 'object'
      ? (o.result as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []

async function real(path: string): Promise<string> {
  return realpath(path).catch(() => path)
}

/** DEFAULT for config `orca.openLimit` (ADR-0111 amendment). */
export const DEFAULT_OPEN_LIMIT = 3
const PARTS = ['orca-open'] as const
const recordFile = (dir: string, worktree: string) =>
  join(dir, `${createHash('sha256').update(worktree).digest('hex').slice(0, 16)}.json`)

async function readRecords(stateDir: string): Promise<(OpenedWorktree & { file: string })[]> {
  const dir = await ownedFolder(stateDir, PARTS, { create: false }).catch(() => null)
  if (!dir) return []
  const out: (OpenedWorktree & { file: string })[] = []
  for (const n of (await readdir(dir).catch(() => [] as string[])).filter((x) => x.endsWith('.json'))) {
    const file = join(dir, n)
    try {
      const v = JSON.parse((await readSmallFile(file, 64 * 1024)) ?? '') as Record<string, unknown>
      if (typeof v.name === 'string' && typeof v.worktree === 'string' && typeof v.at === 'string')
        out.push({ name: v.name, worktree: v.worktree, at: v.at, file })
    } catch {}
  }
  return out.sort((a, b) => a.at.localeCompare(b.at))
}

/** ADR-0111: the checks, then the worktree, its first terminal and the one typed line. */
export async function orcaOpen(deps: OrcaOpenDeps, input: OrcaOpenInput): Promise<OrcaOpenResult> {
  if (!NAME.test(input.name))
    throw new UserError(
      `"${input.name}" cannot name a worktree; use letters, digits, ".", "_" or "-" (at most 64), such as fix-login`,
    )
  const title = input.title?.trim()
  if (
    input.title !== undefined &&
    (!title || [...title].length > 80 || [...title].some((ch) => ch.charCodeAt(0) < 32 || ch === '\x7f'))
  )
    throw new UserError(
      'a --title is one line of at most 80 characters, such as "查 CI 为什么慢" or "Fix login"',
    )
  const branch = input.branch
  if (
    branch !== undefined &&
    (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(branch) || /\.\.|\/\/|\/\.|[/.]$|\.lock(\/|$)/.test(branch))
  )
    throw new UserError(
      `"${branch}" cannot name a branch; use letters, digits, ".", "_", "-" and "/" between parts, such as feat/fix-login`,
    )
  const run = async (args: string[], create = false) => {
    try {
      return answer(await (create ? (deps.createOrca ?? deps.orca) : deps.orca)([...args, '--json']))
    } catch {
      return undefined
    }
  }
  const status = await run(['status'])
  const runtime = status?.runtime as { reachable?: unknown } | undefined
  if (runtime?.reachable !== true)
    throw new UserError('Orca is not running or did not answer; open Orca and try again')
  let treesRead: Promise<unknown> | undefined
  const trees = () => {
    treesRead ??= run(['worktree', 'list', '--limit', '1000']).then((r) => r?.worktrees)
    return treesRead
  }
  const dir = await real(input.repo)
  const inside = (root: string) => dir === root || dir.startsWith(`${root}/`)
  const repos = list((await run(['repo', 'list']))?.repos)
  let repo: Record<string, unknown> | undefined
  for (const r of repos) if (typeof r.path === 'string' && inside(await real(r.path))) repo = r
  if (!repo) {
    for (const w of list(await trees()))
      if (typeof w.path === 'string' && inside(await real(w.path)))
        repo = repos.find((r) => r.id === w.repoId)
  }
  if (!repo || typeof repo.path !== 'string' || typeof repo.id !== 'string')
    throw new UserError(
      `Orca does not know the repository of ${input.repo}; add it with \`orca repo add --path <repository folder>\` (or in Orca), then run this from a folder of that repository or pass --repo <folder>`,
    )
  const repoDir = repo.path
  // ADR-0111 amendment: a worktree counts while Orca lists it (kept for the user too); a record of one it no longer
  // lists is dropped. When Orca's list cannot be read, every record counts.
  const records = await readRecords(input.stateDir)
  let opened: OpenedWorktree[] = records
  if (records.length) {
    const listed = await trees()
    if (Array.isArray(listed)) {
      const live = new Set<string>()
      for (const w of list(listed))
        if (typeof w.path === 'string' && w.isArchived !== true) live.add(await real(w.path))
      opened = []
      for (const r of records)
        if (live.has(await real(r.worktree))) opened.push(r)
        else await rm(r.file, { force: true })
    }
  }
  opened = opened.map(({ name, worktree, at }) => ({ name, worktree, at }))
  if (input.limit > 0 && opened.length >= input.limit)
    throw new UserError(
      `${opened.length} worktrees sideby opened are still in Orca (${opened.map((o) => o.name).join(', ')}), and the limit is ${input.limit}; ask the user to remove the finished ones in Orca, or to raise the limit with \`sideby config set orca.openLimit <n>\` (0 for none)`,
      { code: 'open-limit' },
    )
  const base = { repo: repoDir, name: input.name, command: input.command }
  if (input.dryRun) return { ...base, dryRun: true, opened: { limit: input.limit, worktrees: opened } }

  const created = await run(
    [
      'worktree',
      'create',
      '--repo',
      `id:${repo.id}`,
      '--name',
      input.name,
      ...(branch ? ['--branch', branch] : []),
      '--no-parent',
    ],
    true,
  )
  const worktree = (created?.worktree as { path?: unknown } | undefined)?.path
  if (typeof worktree !== 'string' || !worktree)
    throw new UserError(
      `Orca did not create the worktree "${input.name}"; look in Orca (the name${branch ? ' or the branch' : ''} may be taken), or try another --name${branch ? ' or --branch' : ''}`,
    )
  const made = { name: input.name, worktree, at: (input.now ?? new Date()).toISOString() }
  // WHY: the worktree exists now; a record that cannot be written only leaves it out of the count.
  await ownedFolder(input.stateDir, PARTS, { create: true, private: true })
    .then(async (d) => {
      if (d) await writeFileAtomic(recordFile(d, worktree), `${JSON.stringify(made)}\n`, 0o600)
    })
    .catch(() => {})
  opened = [...opened, made]
  // ADR-0111 amendment: sideby reads the display name once, when the session starts, so it is set before the line goes.
  const titled =
    title !== undefined &&
    (await run(['worktree', 'set', '--worktree', `path:${worktree}`, '--display-name', title])) !== undefined
  let terminal: string | undefined
  for (let i = 0; i < 20 && !terminal; i++) {
    if (i) await deps.sleep(500)
    const t = list((await run(['terminal', 'list', '--worktree', `path:${worktree}`]))?.terminals).find(
      (x) => typeof x.handle === 'string' && x.orphaned !== true && x.writable !== false,
    )
    terminal = t?.handle as string | undefined
  }
  if (!terminal)
    throw new UserError(
      `the worktree ${worktree} has no terminal yet; open it in Orca and run this in its terminal: ${input.command}`,
    )
  const sent = await run(['terminal', 'send', '--terminal', terminal, '--text', input.command, '--enter'])
  if (!sent)
    throw new UserError(
      `Orca did not take the command in the worktree ${worktree}; open it in Orca and run this in its terminal: ${input.command}`,
    )
  return {
    ...base,
    dryRun: false,
    worktree,
    terminal,
    ...(titled ? { title } : {}),
    opened: { limit: input.limit, worktrees: opened },
  }
}
