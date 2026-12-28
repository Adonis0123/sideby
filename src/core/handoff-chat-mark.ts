// Which Account an Orca Claude Chat goes on in after an Auto Handoff (ADR-0157). Orca starts the Chat's process again
// with the same session id, so the next `sideby run` reads the mark to know the Account and the Brief.
import { createHash } from 'node:crypto'
import { mkdir, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { hasOption, optionValue } from '../families/shared/handoff-args.ts'
import type { Env } from '../types.ts'
import { chainDir, FILES, type HandoffTrigger, readJsonFile, writeJsonFile } from './handoff-chain.ts'
import { normalizeOrcaSessionId, ORCA_AGENT_SESSION_VAR, ORCA_STRUCTURED_VAR } from './orca-chat.ts'

export interface ChatMark {
  version: 1
  sessionId: string
  account: string
  chain: string
  /** ADR-0157: the Brief the Account still has to read; gone once a turn there succeeded. */
  pending?: { from: string; brief: string; trigger: HandoffTrigger }
}

export interface OrcaClaudeChat {
  orcaSessionId: string
  sessionId: string
}

const ID_OPTIONS = ['--resume', '-r', '--session-id']

/**
 * ADR-0157: the Orca Chat these arguments start, or null. A Claude Code started by a tool inside a Chat inherits Orca's
 * variables too, and is not the Chat: it has `CLAUDECODE`.
 */
export function orcaClaudeChat(env: Env, args: readonly string[]): OrcaClaudeChat | null {
  if (env[ORCA_STRUCTURED_VAR] !== '1' || env.CLAUDECODE) return null
  const orcaSessionId = normalizeOrcaSessionId(env[ORCA_AGENT_SESSION_VAR])
  const sessionId = optionValue(args, ID_OPTIONS)
  if (!orcaSessionId || !sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) return null
  if (hasOption(args, ['-p', '--print', '--fork-session'])) return null
  if (optionValue(args, ['--input-format']) !== 'stream-json') return null
  return { orcaSessionId, sessionId }
}

const markFile = (stateDir: string, orcaSessionId: string) =>
  join(
    stateDir,
    'orca-chat',
    'claude',
    `${createHash('sha256').update(orcaSessionId).digest('hex').slice(0, 32)}.json`,
  )

export async function readChatMark(stateDir: string, chat: OrcaClaudeChat): Promise<ChatMark | null> {
  const m = await readJsonFile<ChatMark>(markFile(stateDir, chat.orcaSessionId))
  if (m?.version !== 1 || m.sessionId !== chat.sessionId || typeof m.account !== 'string') return null
  return typeof m.chain === 'string' && /^[a-z0-9-]+$/.test(m.chain) ? m : null
}

export async function writeChatMark(stateDir: string, chat: OrcaClaudeChat, mark: ChatMark): Promise<void> {
  await mkdir(join(stateDir, 'orca-chat', 'claude'), { recursive: true, mode: 0o700 })
  await writeJsonFile(markFile(stateDir, chat.orcaSessionId), mark)
}

/** ADR-0157: `args` naming the Chat's session once: `--resume` where the Account has it saved, else a new one with that id. */
export function chatSessionArgs(args: readonly string[], sessionId: string, saved: boolean): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--') return [...out, `${saved ? '--resume' : '--session-id'}=${sessionId}`, ...args.slice(i)]
    if (ID_OPTIONS.includes(a)) i++
    else if (!ID_OPTIONS.some((o) => a.startsWith(`${o}=`))) out.push(a)
  }
  return [...out, `${saved ? '--resume' : '--session-id'}=${sessionId}`]
}

/** ADR-0157: a line for each Chat of the last day that was handed over but whose wake-up Orca did not accept. */
export async function unwokenChats(stateDir: string, now = Date.now()): Promise<string[]> {
  const dir = join(stateDir, 'orca-chat', 'claude')
  const out: string[] = []
  for (const name of await readdir(dir).catch(() => [])) {
    const file = join(dir, name)
    const age = now - ((await stat(file).catch(() => null))?.mtimeMs ?? 0)
    if (!name.endsWith('.json') || age < 60_000 || age > 86_400_000) continue
    const m = await readJsonFile<ChatMark>(file)
    if (!m?.pending || !/^[a-z0-9-]+$/.test(m.chain)) continue
    const wake = await readJsonFile<{ ok?: boolean }>(join(chainDir(stateDir, m.chain), FILES.wake))
    if (wake?.ok !== true)
      out.push(
        `an Orca chat was handed over from ${m.pending.from} to ${m.account} but did not start again; send any message in it (Claude session ${m.sessionId})`,
      )
  }
  return out
}
