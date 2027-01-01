// Which Account an Orca Claude Chat goes on in after an Auto Handoff (ADR-0157). Orca starts the Chat's process again
// with the same session id, so the next `sideby run` reads the mark to know the Account and the Brief.
import { createHash } from 'node:crypto'
import { mkdir, readdir, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { hasOption, optionValue } from '../families/shared/handoff-args.ts'
import type { Env } from '../types.ts'
import {
  chainDir,
  FILES,
  type HandoffTrigger,
  readJsonFile,
  type WaitingFile,
  writeJsonFile,
} from './handoff-chain.ts'
import { normalizeOrcaSessionId, ORCA_AGENT_SESSION_VAR, ORCA_STRUCTURED_VAR } from './orca-chat.ts'

export interface ChatMark {
  version: 1
  sessionId: string
  account: string
  chain: string
  cwd?: string
  /** ADR-0158: Accounts this Chat left because their sign-in is gone; told to the user, then dropped with `pending`. */
  signIn?: string[]
  /** ADR-0157: the Brief the Account still has to read; gone once a turn there succeeded. `wake`: which receipt
   * is this hop's. `started`: its Host has begun. `ask`: the request that led here (ADR-0174). */
  pending?: {
    from: string
    brief: string
    trigger: HandoffTrigger
    wake?: string
    started?: true
    ask?: string
  }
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
  if (m.signIn !== undefined && !Array.isArray(m.signIn)) delete m.signIn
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

export interface StoppedChat {
  /** ADR-0157: `waiting`: at its limit until an Account can take it; `not-started`: handed over, but Orca did not start it again. */
  state: 'waiting' | 'not-started'
  account: string
  /** ADR-0158: set when it waits because the Account's sign-in is gone, not because of a limit. */
  reason?: 'login'
  from?: string
  sessionId: string
  project?: string
}

/** ADR-0157: twice the time between two looks for an Account, and some: an older file is from a process that was killed. */
const WAITING_FRESH_MS = 150_000

const isText = (v: unknown): v is string => typeof v === 'string' && v !== ''
const inFolder = (cwd: unknown) => (isText(cwd) && basename(cwd) ? { project: basename(cwd) } : {})

/** ADR-0157: the Orca Claude Chats that stand still: at their limit now, or handed over within a day and not started. */
export async function stoppedChats(stateDir: string, now = Date.now()): Promise<StoppedChat[]> {
  const out: StoppedChat[] = []
  const chains = await readdir(join(stateDir, 'handoffs')).catch(() => [])
  for (const w of await Promise.all(
    chains.map((c) => readJsonFile<WaitingFile>(join(chainDir(stateDir, c), FILES.waiting))),
  )) {
    const c = w?.chat
    if (!isText(c?.account) || !isText(c.sessionId) || !isText(w?.at)) continue
    if (!(now - Date.parse(w.at) < WAITING_FRESH_MS)) continue
    out.push({
      state: 'waiting',
      account: c.account,
      sessionId: c.sessionId,
      ...(w?.trigger === 'login' ? { reason: 'login' as const } : {}),
      ...inFolder(c.cwd),
    })
  }
  const dir = join(stateDir, 'orca-chat', 'claude')
  for (const name of await readdir(dir).catch(() => [])) {
    const file = join(dir, name)
    const age = now - ((await stat(file).catch(() => null))?.mtimeMs ?? 0)
    if (!name.endsWith('.json') || age < 60_000 || age > 86_400_000) continue
    const m = await readJsonFile<ChatMark>(file)
    if (!isText(m?.account) || !isText(m.sessionId) || !isText(m.pending?.from) || m.pending.started) continue
    if (!isText(m.chain) || !/^[a-z0-9-]+$/.test(m.chain)) continue
    if (out.some((c) => c.sessionId === m.sessionId)) continue
    const id = m.pending.wake
    if (isText(id) && /^[a-z0-9-]+$/.test(id)) {
      const wake = await readJsonFile<{ ok?: boolean }>(join(chainDir(stateDir, m.chain), FILES.wake(id)))
      if (wake?.ok === true) continue
    }
    const { account, sessionId } = m
    out.push({ state: 'not-started', account, from: m.pending.from, sessionId, ...inFolder(m.cwd) })
  }
  return out
}
