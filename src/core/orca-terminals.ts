// The Orca terminal of each Session, for `sideby sessions --json` only (ADR-0101): an orchestrator can type into the
// terminal a session runs in. Panel pages never get the handles.
import { ORCA_HANDLE_VAR, type OrcaDeps, orcaTabs } from '../panel/orca.ts'

/**
 * The live Orca terminal handle (`term_<uuid>`) of each Session that runs in one, by Session id. ADR-0101: Orca is
 * asked only when some Session's own process names a handle, so a listing with none starts no Orca CLI; `orcaTabs`
 * gets the handles already read, so each process's environment is read once.
 */
export async function orcaTerminals(
  deps: OrcaDeps,
  sessions: readonly { sessionId: string; pid?: number }[],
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
  return orcaTabs(read, inOrca)
}
