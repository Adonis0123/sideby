// Bring a Live Session to the front in Orca (spec §3.32, ADR-0113): its own terminal tab when the Host process runs in
// one, else the Orca workspace its folder belongs to. Used by `sideby sessions open`; the Orca plugin does the same
// from the handles its worker already holds, and the Panel's `/api/sessions/orca` offers only the tab.
import { type OrcaDeps, orcaTabs, switchOrcaTab } from '../panel/orca.ts'
import { UserError } from './errors.ts'

export type FocusOutcome = { focused: 'tab' } | { focused: 'workspace'; workspace: string }

export const NOT_IN_ORCA =
  'This session does not run in Orca, so sideby cannot bring it to the front. Switch to the app it runs in, or copy it with `sideby sessions copy`.'

const record = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined

/** ADR-0113: the deepest local Orca worktree that is `cwd` or contains it; undefined when Orca cannot answer. */
export async function orcaWorkspaceOf(
  deps: Pick<OrcaDeps, 'run'>,
  cwd: string,
  opts: { skipArchived?: boolean } = {},
): Promise<string | undefined> {
  const dir = cwd.replace(/\/+$/, '')
  if (!dir.startsWith('/')) return undefined
  try {
    const answer = await deps.run(['worktree', 'list', '--json', '--limit', '1000'])
    const out = record(JSON.parse(answer.stdout))
    const rows = record(out?.result)?.worktrees
    if (answer.exitCode !== 0 || out?.ok !== true || !Array.isArray(rows)) return undefined
    let best: string | undefined
    for (const row of rows) {
      const r = record(row)
      const path = typeof r?.path === 'string' ? r.path.replace(/\/+$/, '') : ''
      if (!path || (r?.hostId !== undefined && r.hostId !== 'local')) continue
      if (opts.skipArchived && r?.isArchived === true) continue
      if ((dir === path || dir.startsWith(`${path}/`)) && path.length > (best?.length ?? 0)) best = path
    }
    return best
  } catch {
    return undefined
  }
}

/**
 * ADR-0113: shows the session in Orca, or throws a UserError that says what to do. `orca worktree activate` takes only
 * the exact worktree path, hence the lookup (Orca 1.4.290, 2026-12-05).
 */
export async function focusSession(
  deps: OrcaDeps,
  session: { sessionId: string; pid?: number; cwd?: string },
): Promise<FocusOutcome> {
  const handle = (await orcaTabs(deps, [session])).get(session.sessionId)
  if (handle) {
    await switchOrcaTab(deps, handle)
    return { focused: 'tab' }
  }
  const workspace = session.cwd ? await orcaWorkspaceOf(deps, session.cwd) : undefined
  if (!workspace) throw new UserError(NOT_IN_ORCA, { code: 'not-in-orca' })
  let ok = false
  try {
    const answer = await deps.run(['worktree', 'activate', '--worktree', `path:${workspace}`, '--json'])
    ok = answer.exitCode === 0 && record(JSON.parse(answer.stdout))?.ok === true
  } catch {}
  if (!ok)
    throw new UserError('Orca did not open the workspace of this session. Open Orca and try again.', {
      code: 'orca-refused',
    })
  return { focused: 'workspace', workspace }
}
