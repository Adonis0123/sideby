// Message delivery of the built-in Families (spec §3.32 step 2, ADR-0040). Internal on purpose, like the Live Session
// and Session History readers: not part of the public FamilyDef. A Family listed here has a channel into its running
// sessions; `core/messages.ts` keeps the Message, picks the Session and hands every other Family a paste.
import type { LiveSession } from '../core/live-sessions.ts'
import type { ProcessView } from '../core/live-sessions-procs.ts'
import type { MessageDeps, MessageStatus } from '../core/messages.ts'
import type { Runtime } from '../runtime.ts'
import type { Account } from '../types.ts'
import { deliverAgy } from './agy/deliver.ts'
import { deliverClaude } from './claude/deliver.ts'
import { deliverCodex } from './codex/deliver.ts'
import { deliverOrcaTerminal } from './orca-terminal.ts'

export interface DeliveryRequest {
  rt: Runtime
  to: LiveSession
  pid: number
  acct: Account
  messageId: string
  from?: LiveSession
  fromUser: boolean
  /** True when parent-PID and env sender signals contradicted each other (ADR-0088). */
  senderConflict: boolean
  targetProcStart?: number
  /** Every Live Session listed with the target, for a channel that must tell it apart from the others (ADR-0103). */
  listed?: readonly LiveSession[]
  text: string
  pasteText: string
  procs: ProcessView
  ended: () => Promise<boolean>
  deps: MessageDeps
}

export interface Delivery {
  status: MessageStatus
  note?: string
  /** The Host took it but shows it only after the user approves it in the target's terminal (ADR-0045). */
  needsApproval?: boolean
  retry?: boolean
}

export const DELIVERERS: Readonly<Record<string, (req: DeliveryRequest) => Promise<Delivery>>> = {
  agy: deliverAgy,
  claude: deliverClaude,
  codex: deliverCodex,
  grok: (req) => deliverOrcaTerminal(req, 'Grok Build cannot receive messages directly yet'),
  pi: (req) => deliverOrcaTerminal(req, 'pi cannot receive messages directly yet'),
}
