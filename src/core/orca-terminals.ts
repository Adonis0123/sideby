// The Orca terminal of each Session, for `sideby sessions --json` only (ADR-0101): an orchestrator can type into the
// terminal a session runs in. Panel pages never get the handles.
import { ORCA_HANDLE_VAR, type OrcaDeps, orcaTabs } from '../panel/orca.ts'
import type { Env } from '../types.ts'

/** WHY: two Accounts can run one Session id (ADR-0130), so the id alone does not say whose tab it is. */
export const sessionKey = (s: { account: string; sessionId: string }): string => `${s.account} ${s.sessionId}`

/**
 * The live Orca terminal handle (`term_<uuid>`) of each Session that runs in one, by `sessionKey`. ADR-0101: Orca is
 * asked only when some Session's own process names a handle, so a listing with none starts no Orca CLI; `orcaTabs`
 * gets the handles already read, so each process's environment is read once.
 */
export async function orcaTerminals(
  deps: OrcaDeps,
  sessions: readonly { account: string; sessionId: string; pid?: number; orcaSessionId?: string }[],
): Promise<Map<string, string>> {
  const handles = new Map<number, string>()
  await Promise.all(
    [...new Set(sessions.map((s) => s.pid).filter((p): p is number => typeof p === 'number' && p > 0))].map(
      async (pid) => {
        const handle = await deps.envVar(pid, ORCA_HANDLE_VAR).catch(() => undefined)
        if (handle) handles.set(pid, handle)
      },
    ),
  )
  const inOrca = sessions.filter((s) => s.pid !== undefined && handles.has(s.pid))
  if (!inOrca.length) return new Map()
  const read: OrcaDeps = {
    ...deps,
    envVar: (pid, name) =>
      name === ORCA_HANDLE_VAR ? Promise.resolve(handles.get(pid)) : deps.envVar(pid, name),
  }
  return orcaTabs(
    read,
    inOrca.map((s) => ({ ...s, sessionId: sessionKey(s) })),
  )
}

/**
 * ADR-0136: the pane (`<tab>:<leaf>`, as `orca agent list` names it) of each listed terminal. Uses the answer of the
 * terminal list `orcaTerminals` just read, so it starts no program of its own.
 */
export async function orcaPanes(deps: Pick<OrcaDeps, 'run'>): Promise<Map<string, string>> {
  try {
    const { stdout } = await deps.run(['terminal', 'list', '--json', '--limit', '1000'])
    const rows = record(record(JSON.parse(stdout))?.result)?.terminals
    return new Map(
      (Array.isArray(rows) ? rows : [])
        .filter((t) => typeof t?.handle === 'string' && t.tabId && t.leafId)
        .map((t) => [t.handle, `${t.tabId}:${t.leafId}`]),
    )
  } catch {
    return new Map()
  }
}

const record = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v)) : undefined

/**
 * The display name of the Orca worktree the current directory is in, when Orca's CLI created it and it is not the
 * repository's main worktree (ADR-0105): an orchestrator's task name for the tab title. Undefined for anything else,
 * including Orca missing, failing or answering in another shape. Orca is asked only when `env` names an Orca terminal.
 * `orca worktree show --worktree current` picks the worktree that contains the directory the CLI runs in (Orca
 * 1.4.287, 2026-12-03).
 */
export async function orcaWorktreeName(deps: Pick<OrcaDeps, 'run'>, env: Env): Promise<string | undefined> {
  if (!env[ORCA_HANDLE_VAR]) return undefined
  try {
    const answer = await deps.run(['worktree', 'show', '--worktree', 'current', '--json'])
    if (answer.exitCode !== 0) return undefined
    const out = record(JSON.parse(answer.stdout))
    const tree = record(record(out?.result)?.worktree)
    if (out?.ok !== true || !tree || tree.isMainWorktree !== false) return undefined
    if (record(tree.cliProvenance)?.kind !== 'created-by-cli') return undefined
    const name = typeof tree.displayName === 'string' ? tree.displayName.trim() : ''
    return name || undefined
  } catch {
    return undefined
  }
}
