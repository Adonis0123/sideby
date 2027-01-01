// Which Live Session a target names (spec §3.32): one rule for `sideby sessions copy`, `sessions open-run` and
// `send`. A target is a session id (or its first 8 or more characters), else an Account whose single Live Session
// it is; several Sessions, or none, are a UserError that says what to run next. A session id that an Auto Handoff
// chain passed on reaches the newest later hop that still runs (ADR-0057).
import type { Runtime } from '../runtime.ts'
import { UserError } from './errors.ts'
import { withResolvedHandoffs } from './handoff-title-lookup.ts'
import {
  accountLabels,
  type LiveSession,
  type LiveSessionsResult,
  listLiveSessions,
  shortId,
} from './live-sessions.ts'
import type { LiveSessionDeps, ProcessInfo } from './live-sessions-procs.ts'
import { ORCA_SESSION_PREFIX } from './orca-chat.ts'
import { chainIdsMatching, type HandoffChain, laterHops, readHandoffChains } from './session-handoffs.ts'

export interface SessionNext {
  verb: string
  command: (id: string) => string
}

const COPY: SessionNext = { verb: 'copy', command: (id) => `sideby sessions copy ${id}` }

export interface PickedSession {
  session: LiveSession
  handedOverFrom?: string
}

export interface Handoffs {
  chains: readonly HandoffChain[]
  accountOf?: (sessionId: string) => string | undefined
}

function handedOverId(
  target: string,
  chains: readonly HandoffChain[],
  next: SessionNext,
): string | undefined {
  const ids = chainIdsMatching(chains, target)
  if (ids.length > 1) {
    const rows = ids.map((id) => `  ${next.command(id)}`).join('\n')
    throw new UserError(
      `${target} matches ${ids.length} sessions that were handed over; ${next.verb} one by its full id:\n${rows}`,
      { code: 'several-sessions' },
    )
  }
  const id = ids[0]
  return id && laterHops(chains, id).length ? id : undefined
}

function followHandoff(
  target: string,
  sessions: readonly LiveSession[],
  next: SessionNext,
  handoffs: Handoffs,
): PickedSession | undefined {
  const from = handedOverId(target, handoffs.chains, next)
  if (!from) return undefined
  const later = laterHops(handoffs.chains, from)
  for (const id of later) {
    const live = sessions.find((s) => s.sessionId === id)
    if (live) return { session: live, handedOverFrom: from }
  }
  const last = later[0]!
  const account = handoffs.accountOf?.(last)
  throw new UserError(
    `${shortId(from)} was handed over to session ${last}${account ? ` of ${account}` : ''}, which is not running now; run \`sideby sessions\` to see the running sessions`,
    { code: 'no-session' },
  )
}

export function pickSession(
  target: string,
  sessions: readonly LiveSession[],
  account: { ref: string; label: string } | undefined,
  next: SessionNext = COPY,
  handoffs: Handoffs = { chains: [] },
): PickedSession {
  // WHY: ADR-0088 dual-ID addressing accepts ONLY exact `orca_session_id:<id>`, never bare Orca UUIDs.
  if (target.startsWith(ORCA_SESSION_PREFIX)) {
    const orcaId = target.slice(ORCA_SESSION_PREFIX.length)
    const matches = orcaId ? sessions.filter((s) => s.orcaSessionId === orcaId) : []
    if (matches.length === 1) return { session: matches[0]! }
    if (matches.length > 1) {
      const rows = matches.map((s) => `  ${next.command(shortId(s.sessionId))}    ${s.label}`).join('\n')
      throw new UserError(
        `${target} runs ${matches.length} sessions now; ${next.verb} one by its id:\n${rows}`,
        {
          code: 'several-sessions',
        },
      )
    }
    throw new UserError(
      `no running session or account named ${target}; run \`sideby sessions\` to see the running sessions`,
      { code: 'no-session' },
    )
  }
  const byId = sessions.filter(
    (s) => s.sessionId === target || (target.length >= 8 && s.sessionId.startsWith(target)),
  )
  if (byId.length === 1) return { session: byId[0]! }
  const list = byId.length ? byId : account ? sessions.filter((s) => s.account === account.ref) : []
  if (list.length === 1) return { session: list[0]! }
  if (!list.length) {
    if (!account) {
      const followed = followHandoff(target, sessions, next, handoffs)
      if (followed) return followed
    }
    if (account)
      throw new UserError(
        `${account.label} has no running session now; start one with \`sideby run ${account.label}\`, or run \`sideby sessions\` to see the others`,
        { code: 'no-session' },
      )
    throw new UserError(
      `no running session or account named ${target}; run \`sideby sessions\` to see the running sessions`,
      { code: 'no-session' },
    )
  }
  const who = account && !byId.length ? account.label : target
  // WHY: two accounts can hold the same session id, and then only the account tells them apart.
  const twins = new Set(list.map((s) => s.sessionId)).size < list.length
  const rows = list
    .map((s) => `  ${next.command(twins ? s.accountLabel : shortId(s.sessionId))}    ${s.label}`)
    .join('\n')
  throw new UserError(
    `${who} runs ${list.length} sessions now; ${next.verb} one by its ${twins ? 'account' : 'id'}:\n${rows}`,
    {
      code: 'several-sessions',
    },
  )
}

// WHY: `onListed` sees the listing before the pick, so its problems are shown also when the pick fails.
export async function selectSession(
  rt: Runtime,
  target: string,
  opts: { next?: SessionNext; deps?: LiveSessionDeps; onListed?: (listed: LiveSessionsResult) => void } = {},
): Promise<{
  session: LiveSession
  listed: LiveSessionsResult
  handedOverFrom?: string
  processes: readonly ProcessInfo[]
  targetProcStart?: number
}> {
  let processes: readonly ProcessInfo[] = []
  const raw = await listLiveSessions(
    rt,
    {
      onProcesses: (scanned) => {
        processes = scanned
      },
    },
    opts.deps,
  )
  const chains = await readHandoffChains(rt.paths.stateDir)
  const listed = { ...raw, sessions: await withResolvedHandoffs(chains, raw.sessions, () => rt.accounts()) }
  opts.onListed?.(listed)
  let account: { ref: string; label: string } | undefined
  if (!target.startsWith(ORCA_SESSION_PREFIX)) {
    try {
      account = { ref: (await rt.resolve(target)).ref, label: target }
    } catch {}
  }
  const handoffs: Handoffs = { chains }
  if (!account && !target.startsWith(ORCA_SESSION_PREFIX)) {
    const last = endedLastHop(target, listed.sessions, chains)
    if (last) {
      const label = await recordAccount(rt, last)
      handoffs.accountOf = (id) => (id === last ? label : undefined)
    }
  }
  const picked = pickSession(target, listed.sessions, account, opts.next, handoffs)
  const rawStart =
    picked.session.pid !== undefined
      ? processes.find((p) => p.pid === picked.session.pid)?.startMs
      : undefined
  const targetProcStart = rawStart !== undefined && Number.isFinite(rawStart) ? rawStart : undefined
  return {
    ...picked,
    listed,
    processes,
    ...(targetProcStart !== undefined ? { targetProcStart } : {}),
  }
}

function endedLastHop(
  target: string,
  sessions: readonly LiveSession[],
  chains: readonly HandoffChain[],
): string | undefined {
  if (sessions.some((s) => s.sessionId === target || (target.length >= 8 && s.sessionId.startsWith(target))))
    return undefined
  const ids = chainIdsMatching(chains, target)
  if (ids.length !== 1) return undefined
  const later = laterHops(chains, ids[0]!)
  if (!later.length || later.some((id) => sessions.some((s) => s.sessionId === id))) return undefined
  return later[0]
}

async function recordAccount(rt: Runtime, id: string): Promise<string | undefined> {
  const accounts = await rt.accounts()
  let best: { ref: string; at: number } | undefined
  for (const a of accounts) {
    const family = rt.families.get(a.family)
    const at =
      (await family?.sessionWrittenAt?.(a, id).catch(() => undefined)) ??
      (await family?.sessionStartedAt?.(a, id).catch(() => undefined))
    if (at !== undefined && (!best || at > best.at)) best = { ref: a.ref, at }
  }
  return best && (accountLabels(rt, accounts).get(best.ref) ?? best.ref)
}
