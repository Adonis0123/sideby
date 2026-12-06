// WHY: ADR-0103. Grok Build and pi have no channel of their own into a running session, but Orca has one into the
// terminal they run in: mail sent to the terminal's handle waits in its mailbox, and Orca tells the agent once it is
// back at its prompt. sideby uses only that verb, never typing into another terminal (ADR-0039 item 4).
import { randomBytes } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ownedFolder, writeFileAtomic } from '../core/fs-safe.ts'
import {
  classifyOrcaSend,
  ORCA_SEND_TIMEOUT_MS,
  ORCA_STRUCTURED_VAR,
  OrcaPreSendError,
  OrcaSendTimeout,
  runOrcaSend,
} from '../core/orca-chat.ts'
import { ORCA_HANDLE_VAR, orcaHandles, systemOrca } from '../panel/orca.ts'
import type { Delivery, DeliveryRequest } from './messaging.ts'
import { verifyOrcaSender } from './orca-sender.ts'

const SEND_DIR = 'orca-send'
const TAB = 'its terminal tab'

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/**
 * Delivers through the Orca terminal the target runs in, or answers with a paste. `noChannel` is the Family's plain
 * reason for a target outside Orca. Delivery runs only when the target's own process names a terminal handle that no
 * other listed session shares (a Host started inside another agent's terminal inherits its handle), Orca still lists
 * it, the process is the one listed, and the sender is a verified Orca terminal or Chat other than that terminal.
 */
export async function deliverOrcaTerminal(req: DeliveryRequest, noChannel: string): Promise<Delivery> {
  const { rt, to, pid, procs, deps } = req
  const paste = (note: string): Delivery => ({ status: 'paste-needed', note })
  const outside = paste(`${noChannel}; paste the line into ${TAB}`)

  const [handle, structured] = await Promise.all([
    procs.envVar(pid, ORCA_HANDLE_VAR).catch(() => undefined),
    procs.envVar(pid, ORCA_STRUCTURED_VAR).catch(() => undefined),
  ])
  const terminal = handle?.trim()
  if (!terminal || structured === '1') return outside

  const others = (req.listed ?? []).filter(
    (s) => s.sessionId !== to.sessionId && s.pid !== undefined && s.pid !== pid,
  )
  const shared = await Promise.all(
    others.map((s) =>
      s.pid === undefined ? undefined : procs.envVar(s.pid, ORCA_HANDLE_VAR).catch(() => undefined),
    ),
  )
  if (shared.some((h) => h?.trim() === terminal)) {
    return paste(`another session runs in the same Orca terminal as ${to.label}; paste the line into ${TAB}`)
  }

  const fresh = await procs.get(pid)
  if (!fresh) return paste(`${to.label} stopped running; start it again, then paste this line into ${TAB}`)
  if (req.targetProcStart === undefined || fresh.startMs !== req.targetProcStart) {
    return paste(`${to.label} changed since it was listed; paste this line into ${TAB}`)
  }

  const live = deps.orcaHandles
    ? await deps.orcaHandles().catch(() => new Set<string>())
    : await orcaHandles(systemOrca(rt.env))
  if (!live.has(terminal)) return outside

  const sender = await verifyOrcaSender(req, TAB)
  if (sender.from === undefined) return paste(sender.note)
  if (sender.from === terminal) {
    return paste(`${to.label} runs in the terminal this message comes from; paste the line into ${TAB}`)
  }

  const sendDir = await ownedFolder(rt.readContext().stateDir, [SEND_DIR], { create: true, private: true })
  if (!sendDir)
    return paste(`sideby could not prepare the message transport file; paste the line into ${TAB}`)
  const bodyFile = join(sendDir, `body-${req.messageId}-${randomBytes(4).toString('hex')}.txt`)
  await writeFileAtomic(bodyFile, `${req.text}\n`, 0o600)
  const subject = (
    req.from
      ? `sideby message ${req.messageId} from ${req.from.accountLabel}`
      : `sideby message ${req.messageId}`
  )
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 80)
  const args = [
    'orchestration',
    'send',
    '--to',
    terminal,
    '--from',
    sender.from,
    // WHY: ADR-0103. Orca CLI 1.4.287's help: "Status never wakes"; a handoff is what makes the agent there act.
    '--type',
    'handoff',
    '--subject',
    subject,
    '--body-file',
    bodyFile,
    '--json',
    '--full',
  ]

  const unsure = async (why: string): Promise<Delivery> => {
    const ended = await req.ended()
    return {
      status: 'unknown',
      note: `sideby could not confirm that ${to.label} got it (${why}).${ended ? ' The session has ended since.' : ''} It may still show up; check the session before you send it again`,
    }
  }
  let answer: { exitCode: number; stdout: string }
  try {
    answer = await (deps.runOrcaSend ?? runOrcaSend)(
      args,
      rt.env,
      deps.timeoutMs ?? ORCA_SEND_TIMEOUT_MS,
      deps.killGraceMs,
    )
  } catch (err) {
    if (err instanceof OrcaPreSendError) {
      return paste(`sideby could not reach Orca (${err.message}); paste the line into ${TAB}`)
    }
    return unsure(err instanceof OrcaSendTimeout ? err.message : message(err))
  } finally {
    await rm(bodyFile, { force: true }).catch(() => {})
  }

  const outcome = classifyOrcaSend(answer)
  if (outcome.kind === 'delivered') {
    return outcome.warning ? { status: 'delivered', note: outcome.warning } : { status: 'delivered' }
  }
  if (outcome.kind === 'paste-needed') return paste(`${outcome.reason}; paste the line into ${TAB}`)
  return unsure(outcome.reason)
}
