// ADR-0039: internal on purpose, not part of the public FamilyDef, so plugin Families have no Live Sessions.
import type { LiveTitleSource } from '../core/handoff-title.ts'
import type { LiveSessionStatus } from '../core/live-sessions.ts'
import type { ProcessView } from '../core/live-sessions-procs.ts'
import type { OrcaAgentListRunner } from '../core/orca-chat.ts'
import type { Account, Env } from '../types.ts'
import { agyLiveSessions } from './agy/live-sessions.ts'
import { claudeLiveSessions } from './claude/live-sessions.ts'
import { codexLiveSessions } from './codex/live-sessions.ts'
import { grokLiveSessions } from './grok/live-sessions.ts'
import { piLiveSessions } from './pi/live-sessions.ts'
import { isSideRun } from './side-run.ts'

export interface RawLiveSession {
  sessionId: string
  title?: string
  titleFrom?: LiveTitleSource
  status: LiveSessionStatus
  cwd?: string
  pid?: number
  startedAt?: string
  updatedAt?: string
  guessed: boolean
  transcript?: string
  startedFrom?: string
  orcaSessionId?: string
  /** ADR-0088: set where a Host keeps the session outside the Account folder, so the usual command cannot find it. */
  resumeCommand?: string
}

export interface LiveSessionReadContext {
  stateDir: string
  env: Env
  now?: Date
  orcaAgents?: OrcaAgentListRunner
  deadlineAtMs?: number
}

export interface LiveSessionReader {
  family: string
  read(
    account: Account,
    procs: ProcessView,
    problems: string[],
    ctx?: LiveSessionReadContext,
  ): Promise<RawLiveSession[]>
}

const READERS: ReadonlyMap<string, LiveSessionReader> = new Map(
  [claudeLiveSessions, codexLiveSessions, grokLiveSessions, piLiveSessions, agyLiveSessions].map((r) => [
    r.family,
    {
      family: r.family,
      // WHY: ADR-0150: the run that answers a side question is not a session of the user.
      read: async (...args: Parameters<LiveSessionReader['read']>) =>
        (await r.read(...args)).filter((s) => !isSideRun(s.cwd, s.sessionId)),
    },
  ]),
)

export function liveSessionReader(familyId: string): LiveSessionReader | undefined {
  return READERS.get(familyId)
}
