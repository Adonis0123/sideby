// The Orca terminal of each Session, for `sideby sessions --json` only (ADR-0101): an orchestrator can type into the
// terminal a session runs in. Panel pages never get the handles.
import { ORCA_HANDLE_VAR, type OrcaDeps, orcaTabs } from '../panel/orca.ts'

/**
 * The live Orca terminal handle (`term_<uuid>`) of each Session that runs in one, by Session id. Orca is asked only
 * when some Session's own process names a handle, so a listing with none starts no Orca CLI.
 */
export async function orcaTerminals(
  deps: OrcaDeps,
  sessions: readonly { sessionId: string; pid?: number }[],
): Promise<Map<string, string>> {
  const named = await Promise.all(
    sessions.map(async (s) =>
      typeof s.pid === 'number' &&
      s.pid > 0 &&
      (await deps.envVar(s.pid, ORCA_HANDLE_VAR).catch(() => undefined))
        ? s
        : null,
    ),
  )
  const inOrca = named.filter((s) => s !== null)
  return inOrca.length ? orcaTabs(deps, inOrca) : new Map()
}
