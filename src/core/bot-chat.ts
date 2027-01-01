// WHY: ADR-0175. A chat of an Orca bot that was closed keeps its history in Orca, and `orca bot chats open` gives it its
// tab back. sideby knows which chat a Session ran in from the listings that saw it run (ADR-0133).
import { orcaBotOf } from './history-project.ts'
import { closedKey, readClosed } from './session-closed.ts'

type Run = (args: string[]) => Promise<{ exitCode: number; stdout: string }>
type Ran = { account: string; sessionId: string; cwd?: string }

// WHY: the chat behind a seat in a group is read-only and opens only as its group (ADR-0130).
const CHAT_ID = /^(?!bot-group-)[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

/** ADR-0175: the Orca chat of each of these Sessions that ran as one of a bot's chats. */
export async function botChatsOf<T extends Ran>(
  stateDir: string,
  sessions: readonly T[],
): Promise<Map<T, string>> {
  const out = new Map<T, string>()
  const inBots = sessions.filter((s) => orcaBotOf(s.cwd))
  if (!inBots.length) return out
  const { open, closed } = await readClosed(stateDir)
  for (const s of inBots) {
    const key = closedKey(s)
    const chat = (open.get(key) ?? closed.get(key))?.chat?.replace(/^orca_session_id:/, '')
    if (chat && CHAT_ID.test(chat)) out.set(s, chat)
  }
  return out
}

/**
 * ADR-0175: opens the chat in its bot's tab bar and returns the bot's name, or undefined when Orca did not. A chat that is
 * open already only comes to the front.
 */
export async function reopenBotChat(
  run: Run,
  chat: string,
  cwd: string | undefined,
): Promise<string | undefined> {
  const ask = async (args: string[]) => {
    try {
      const { stdout, exitCode } = await run([...args, '--json'])
      const said = JSON.parse(stdout) as {
        ok?: unknown
        result?: { bots?: unknown }
        error?: { code?: unknown }
      } | null
      return exitCode === 0 || said?.ok === false ? said : null
    } catch {
      return null
    }
  }
  const listed = (await ask(['bot', 'list']))?.result?.bots
  const names = (Array.isArray(listed) ? listed : [])
    .map((b) => (b as { name?: unknown } | null)?.name)
    .filter((n): n is string => typeof n === 'string' && n !== '' && !n.startsWith('-'))
  // WHY: a bot's name can differ from its folder and `bot list` does not give the folder (Orca 1.4.328). Only the bot that
  // has the chat opens it; another one answers `invalid_argument` and changes nothing.
  const folder = orcaBotOf(cwd)
  for (const bot of names.sort((a, b) => Number(b === folder) - Number(a === folder))) {
    const answer = await ask(['bot', 'chats', 'open', chat, '--bot', bot, '--focus'])
    if (answer?.ok === true) return bot
    if (answer?.error?.code !== 'invalid_argument') return undefined
  }
  return undefined
}
