// ADR-0111: `sideby orca open` starts a session in a new Orca worktree, in the first terminal Orca gives that worktree.
// Tried with Orca 1.4.287 on macOS on 2026-12-04. A terminal opened with `orca terminal create --command` or
// `orca agent launch` in a worktree Orca has not shown yet can end up `orphaned` (outside the tab layout), so this
// never opens one: it types into the worktree's own first terminal. Every check that can fail runs before the
// worktree exists; a later failure names the worktree and leaves it, never removes it.
import { realpath } from 'node:fs/promises'
import type { OrcaDeps } from '../panel/orca.ts'
import { UserError } from './errors.ts'

/** ADR-0111: a worktree name Orca and a tab title take as is. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export interface OrcaOpenInput {
  /** A folder of the repository: its own folder, a subfolder, or one of its Orca worktrees. */
  repo: string
  name: string
  /** The one line typed into the new terminal; built and checked by the caller. */
  command: string
  dryRun?: boolean
}

export interface OrcaOpenResult {
  repo: string
  name: string
  command: string
  dryRun: boolean
  worktree?: string
  terminal?: string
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

/** ADR-0111: the checks, then the worktree, its first terminal and the one typed line. */
export async function orcaOpen(deps: OrcaOpenDeps, input: OrcaOpenInput): Promise<OrcaOpenResult> {
  if (!NAME.test(input.name))
    throw new UserError(
      `"${input.name}" cannot name a worktree; use letters, digits, ".", "_" or "-" (at most 64), such as fix-login`,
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
  const dir = await real(input.repo)
  const inside = (root: string) => dir === root || dir.startsWith(`${root}/`)
  const repos = list((await run(['repo', 'list']))?.repos)
  let repo: Record<string, unknown> | undefined
  for (const r of repos) if (typeof r.path === 'string' && inside(await real(r.path))) repo = r
  if (!repo) {
    const trees = list((await run(['worktree', 'list', '--limit', '1000']))?.worktrees)
    for (const w of trees)
      if (typeof w.path === 'string' && inside(await real(w.path)))
        repo = repos.find((r) => r.id === w.repoId)
  }
  if (!repo || typeof repo.path !== 'string' || typeof repo.id !== 'string')
    throw new UserError(
      `Orca does not know the repository of ${input.repo}; add it with \`orca repo add --path <repository folder>\` (or in Orca), then run this from a folder of that repository or pass --repo <folder>`,
    )
  const repoDir = repo.path
  const base = { repo: repoDir, name: input.name, command: input.command }
  if (input.dryRun) return { ...base, dryRun: true }

  const created = await run(
    ['worktree', 'create', '--repo', `id:${repo.id}`, '--name', input.name, '--no-parent'],
    true,
  )
  const worktree = (created?.worktree as { path?: unknown } | undefined)?.path
  if (typeof worktree !== 'string' || !worktree)
    throw new UserError(
      `Orca did not create the worktree "${input.name}"; look in Orca (the name may be taken), or try another --name`,
    )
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
  return { ...base, dryRun: false, worktree, terminal }
}
