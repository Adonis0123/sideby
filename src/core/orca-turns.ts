// WHY: ADR-0159. What Orca knows of each agent it shows: whether its turn ended, when, and whether the user looked at it.
// The user reads replies in Orca, so its answer is the read mark sideby could never see. `orca worktree ps --json` also
// holds prompts and replies; only the fields below are kept.
import type { OrcaDeps } from '../panel/orca.ts'
import { sessionKey } from './orca-terminals.ts'

export interface OrcaTurn {
  state: 'working' | 'waiting' | 'blocked' | 'done'
  /** WHY: when the turn took this state. It stays when Orca puts the chat to sleep, unlike the row's `updatedAt`. */
  at: number
  /** WHY: a turn that ended and that Orca has as read; false also when Orca does not say, so nothing is hidden. */
  read: boolean
  /** WHY: a Chat at its limit has no reply that says so; Orca only keeps that its last turn failed (ADR-0174). */
  failed?: true
}

export type OrcaTurns = ReadonlyMap<string, OrcaTurn>

const STATES = new Set(['working', 'waiting', 'blocked', 'done'])
const FRESH_MS = 30 * 60_000
const CLOCK_SLACK_MS = 60_000
const record = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined

export const bareChatId = (id: string): string => id.replace(/^orca_session_id:/, '')

/** WHY: empty when Orca is missing, closed, too old or answers in another shape: what sideby knows then stands. */
export async function orcaTurns(deps: Pick<OrcaDeps, 'run'>, now = Date.now()): Promise<OrcaTurns> {
  const out = new Map<string, OrcaTurn>()
  try {
    const answer = await deps.run(['worktree', 'ps', '--json'])
    const said = record(JSON.parse(answer.stdout))
    const trees = record(said?.result)?.worktrees
    if (answer.exitCode !== 0 || said?.ok !== true || !Array.isArray(trees)) return out
    for (const tree of trees) {
      const agents = record(tree)?.agents
      for (const raw of Array.isArray(agents) ? agents : []) {
        const a = record(raw)
        const [state, at] = [a?.state, a?.stateStartedAt]
        if (typeof state !== 'string' || !STATES.has(state) || typeof at !== 'number') continue
        // WHY: a time to come would mark replies as read before they are written.
        const soon = now + CLOCK_SLACK_MS
        if (!(at > 0 && at <= soon)) continue
        // WHY: Orca itself stops calling an agent working once nothing was heard from it for 30 minutes. One that asks
        // is silent until the user answers, however long that takes.
        const heard = typeof a?.updatedAt === 'number' ? a.updatedAt : 0
        if (state === 'working' && !(now - heard < FRESH_MS && heard <= soon)) continue
        const seen = record(a?.activity)
        // WHY: `{ listed: false }` is a finished turn that was read or cleared; an unread one says `unread: true`.
        const read =
          state === 'done' &&
          (seen?.unread === false || (seen?.listed === false && seen.unread === undefined))
        const failed = state === 'done' && record(a?.mainAgent)?.outcome === 'failure'
        const turn: OrcaTurn = {
          state: state as OrcaTurn['state'],
          at,
          read,
          ...(failed ? { failed: true as const } : {}),
        }
        const put = (key: string) => {
          if ((out.get(key)?.at ?? 0) <= at) out.set(key, turn)
        }
        if (typeof a?.orcaSessionId === 'string' && a.orcaSessionId) put(bareChatId(a.orcaSessionId))
        if (typeof a?.address === 'string' && a.address.startsWith('term_')) put(a.address)
      }
    }
  } catch {}
  return out
}

export const turnOf = (turns: OrcaTurns, s: { account: string; sessionId: string }): OrcaTurn | undefined =>
  turns.get(sessionKey(s))

/** The turn of each Session that runs in Orca, by `sessionKey`, like `terminals`. Orca is asked only when one of them does (ADR-0101). */
export async function turnsOf(
  sessions: readonly { account: string; sessionId: string; orcaSessionId?: string }[],
  terminals: ReadonlyMap<string, string>,
  read: () => Promise<OrcaTurns>,
): Promise<OrcaTurns> {
  const out = new Map<string, OrcaTurn>()
  const keys = sessions.flatMap((s) => {
    const key = s.orcaSessionId ? bareChatId(s.orcaSessionId) : terminals.get(sessionKey(s))
    return key ? [[sessionKey(s), key] as const] : []
  })
  if (!keys.length) return out
  const turns = await read()
  for (const [id, key] of keys) {
    const turn = turns.get(key)
    if (turn) out.set(id, turn)
  }
  return out
}
