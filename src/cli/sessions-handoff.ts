// `sideby sessions handoff` (ADR-0174).
import { stripVTControlCharacters } from 'node:util'
import { type LiveSession, listLiveSessions } from '../core/live-sessions.ts'
import { runByAi } from '../core/messages.ts'
import {
  cancelSessionHandoff,
  requestSessionHandoff,
  type SessionHandoffPlan,
  sessionHandoffPlan,
} from '../core/session-handoff.ts'
import { resetWhen } from '../panel/page-logic.ts'
import type { Runtime } from '../runtime.ts'
import { type ParsedArgs, UsageError } from './args.ts'
import { type Io, json } from './commands.ts'
import { c, table } from './format.ts'
import { canPick, pick } from './pick.ts'

const HANDOFF_WARNING: Record<string, (c: { organization?: string }) => string> = {
  'same-ai': () =>
    'Moving between accounts of one AI can look to its vendor like getting around a limit; that risk is yours.',
  'other-organization': (x) =>
    `It is signed in to another organization${x.organization ? ` (${x.organization})` : ''}; the Brief goes there.`,
  paid: () => 'You pay per request there; sideby does not limit what it costs.',
}

/** ADR-0174. In a terminal it asks for what is missing; for a script or an AI it prints the plan instead. */
export async function sessionsHandoff(
  a: ParsedArgs,
  targets: string[],
  io: Io,
  rt: Runtime,
  statusText: (s: LiveSession) => string,
): Promise<number> {
  const usage =
    'usage: sideby sessions handoff [<account|session-id>] [--to <account|auto>] [--now] [--cancel] [--request <id>] [--run <id>] [--dry-run] [--json]'
  const named = a.flags.get('to')
  const to = typeof named === 'string' ? named : undefined
  const cancel = a.flags.has('cancel')
  const dry = a.flags.has('dry-run')
  // WHY: a button on a list read earlier means that one request, not the one that took its place.
  const only = a.flags.get('request')
  const run = a.flags.get('run')
  const listed = typeof run === 'string' ? run : undefined
  const ask = typeof only === 'string' ? only : undefined
  if (only !== undefined && (!ask || to || !(cancel || a.flags.has('now')))) throw new UsageError(usage)
  if (targets.length > 1 || a.rest.length || named === true || (cancel && (to || a.flags.has('now'))))
    throw new UsageError(usage)
  const wantJson = a.flags.has('json')
  const ai = runByAi(rt.env)
  const asks = !wantJson && !ai && canPick()
  let target = targets[0]
  if (!target) {
    if (!asks) throw new UsageError(`${usage}\nRun \`sideby sessions\` to see the sessions.`)
    const { sessions } = await listLiveSessions(rt)
    const mine = sessions.filter(
      (s) => rt.families.get(s.family)?.handoff?.starts.length || (s.family === 'agy' && s.orcaSessionId),
    )
    if (!mine.length) {
      io.out('No session that can be handed over is running now. Start one with `sideby run <account>`.')
      return 1
    }
    target = await pick(
      'Hand over which session?',
      mine.map((s) => ({
        value: s.sessionId,
        text: `${s.title || shortIdOf(s.sessionId)} · ${s.accountLabel} · ${stripVTControlCharacters(statusText(s))}`,
      })),
    )
    if (!target) return 0
  }
  if (cancel && !dry) {
    const r = await cancelSessionHandoff(
      rt,
      target,
      {},
      {
        ...(ask ? { ask } : {}),
        ...(listed ? { session: target, run: listed } : {}),
      },
    )
    if (wantJson) json(io, { sessionId: r.sessionId, state: r.cancelled ? 'cancelled' : 'not-asked' })
    else
      io.out(
        r.cancelled
          ? `${c.green('✓')} It stays in its account.`
          : 'No hand-over waits for this session. When its terminal already counts down, press Enter there to stay.',
      )
    return r.cancelled ? 0 : 1
  }
  const plan = await sessionHandoffPlan(rt, target)
  const skips = !to && a.flags.has('now') && Boolean(plan.pending || ask)
  if (!to && (dry || (!skips && (!asks || plan.problem || plan.pending)))) {
    if (wantJson) json(io, { state: 'planned', ...plan })
    else printHandoffPlan(plan, io)
    return plan.problem ? 1 : 0
  }
  if (to && dry) {
    const ref = to === 'auto' ? plan.auto : (await rt.resolve(to)).ref
    const choice = plan.choices.find((x) => x.ref === ref)
    if (wantJson) json(io, { state: 'planned', ...plan, ...(choice ? { to: choice.ref } : {}) })
    else if (choice?.ok) io.out(`${plan.fromLabel} → ${choice.label}. Run again without --dry-run to do it.`)
    else printHandoffPlan(plan, io)
    return choice?.ok ? 0 : 1
  }
  const picked =
    to ??
    (skips
      ? undefined
      : await pick(`Hand “${plan.title}” over to…`, [
          ...(plan.auto
            ? [
                {
                  value: 'auto',
                  text: `Automatic · now ${plan.choices.find((x) => x.ref === plan.auto)?.label}`,
                },
              ]
            : []),
          ...plan.choices.map((x) => ({
            value: x.ref,
            text: [x.label, handoffRoom(x), rt.families.get(x.family)?.title].filter(Boolean).join(' · '),
            disabled: !x.ok,
            notes: [
              ...(plan.place === 'agy-chat'
                ? [
                    `${x.label} gets what was said in this Chat so far. Commands it still runs in the background stop.`,
                  ]
                : []),
              ...x.warnings.map((w) => HANDOFF_WARNING[w]!(x)),
            ],
          })),
        ]))
  if (!picked && !skips) return 0
  const r = await requestSessionHandoff(rt, target, {
    ...(picked ? { to: picked } : {}),
    byUser: !ai,
    // WHY: not in the help: it is the `/handover` buttons' own way to say where the pick came from (ADR-0174).
    ...(a.flags.has('own-session') ? { ownSession: true } : {}),
    ...(a.flags.has('now') ? { now: true } : {}),
    seen: {
      session: listed ? target : plan.sessionId,
      from: plan.from,
      ...((listed ?? plan.run) ? { run: (listed ?? plan.run)! } : {}),
      ...(skips ? { ask: ask ?? plan.pending!.id } : {}),
    },
  })
  if (wantJson) json(io, { state: 'requested', ...r })
  else {
    const label = plan.choices.find((x) => x.ref === r.to)?.label ?? r.to
    const where = plan.place === 'terminal' ? 'the same terminal' : 'the same Chat'
    io.out(
      r.when === 'turn-end'
        ? `${c.green('✓')} ${label} takes over in ${where} when this turn ends.`
        : r.when === 'next-turn'
          ? `${c.yellow('!')} ${label} takes over in ${where} after its next turn. sideby cannot see whether one runs: write anything there if it is idle.`
          : r.when === 'brief'
            ? `${c.green('✓')} The session writes its Brief; then ${label} goes on in ${where}.`
            : r.when === 'next-message'
              ? `${c.green('✓')} ${label} answers your next message in ${where}.`
              : `${c.green('✓')} ${label} goes on in ${where} now${r.brief === 'none' ? '' : ', from a Brief sideby put together'}.`,
    )
    if (r.when === 'turn-end' || r.when === 'next-turn' || r.when === 'brief')
      io.out(c.dim(`  Take it back: sideby sessions handoff ${shortIdOf(r.sessionId)} --cancel`))
  }
  return 0
}

const shortIdOf = (id: string) => id.slice(0, 8)

const handoffRoom = (x: {
  usedPercent?: number
  resetsAt?: string
  ok: boolean
  reason?: string
  kind: string
}) =>
  x.reason === 'full'
    ? `used up${x.resetsAt ? `, back ${resetWhen(x.resetsAt, Date.now(), 'en')}` : ''}`
    : x.reason
      ? HANDOFF_REASON[x.reason]
      : x.kind === 'api'
        ? 'pay per request'
        : x.usedPercent === undefined
          ? ''
          : `${100 - x.usedPercent}% left`

const HANDOFF_REASON: Record<string, string> = {
  'same-login': 'same login, so the same quota',
  expired: 'sign-in expired',
  'signed-out': 'signed out',
  'not-installed': 'not installed',
  'cannot-take-over': 'cannot take over a task',
}

function printHandoffPlan(plan: SessionHandoffPlan, io: Io): void {
  if (plan.pending) {
    io.out(`It is already being handed over to ${plan.pending.to}.`)
    if (plan.asks) io.out('It asks you something first: answer that in its window, then it goes on.')
    else if (plan.pending.waits) io.out('It goes on after its next turn; write anything there if it is idle.')
    io.out(c.dim(`  Do not wait for its Brief: sideby sessions handoff ${shortIdOf(plan.sessionId)} --now`))
    io.out(c.dim(`  Take it back: sideby sessions handoff ${shortIdOf(plan.sessionId)} --cancel`))
    return
  }
  if (plan.problem) {
    const back = plan.problem.resetsAt
      ? ` ${plan.problem.ref} is back first, ${resetWhen(plan.problem.resetsAt, Date.now(), 'en')}.`
      : ''
    io.out(`${c.yellow('Cannot hand it over:')} ${plan.problem.detail}.${back}`)
    if (plan.problem.command) io.out(c.dim(`  ${plan.problem.command}`))
  }
  if (!plan.choices.length) return
  io.out(
    table(
      plan.choices.map((x) => [
        x.ok ? c.bold(x.label) : c.dim(x.label),
        handoffRoom(x) ?? '',
        x.warnings.map((w) => HANDOFF_WARNING[w]!(x)).join(' '),
      ]),
      ['ACCOUNT', 'ROOM', ''],
    ),
  )
  if (!plan.problem)
    io.out(`Hand it over with \`sideby sessions handoff ${shortIdOf(plan.sessionId)} --to <account>\`.`)
}
