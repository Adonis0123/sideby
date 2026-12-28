import type { Env } from '../types.ts'

const SESSION_VARS: Record<string, string> = {
  claude: 'CLAUDE_CODE_SESSION_ID',
  codex: 'CODEX_THREAD_ID',
  agy: 'ANTIGRAVITY_CONVERSATION_ID',
}

/** WHY: ADR-0155: the Account a command was started in, when sideby started its session; a short command names none. */
export const callerAccount = (env: Env): string | undefined =>
  env.SIDEBY_ACCOUNT?.includes(':') ? env.SIDEBY_ACCOUNT : undefined

/**
 * WHY: ADR-0126: the session a command was started from, as its Host's own variable names it: one inherited from a
 * parent session of another Host would name that one. Grok and pi give none. Without an Account to name the Host, two
 * Hosts' variables mean one was inherited: no session is safer.
 */
export function callerSession(env: Env): string | undefined {
  const ref = env.SIDEBY_ACCOUNT
  if (ref?.includes(':')) return env[SESSION_VARS[ref.slice(0, ref.indexOf(':'))] ?? ''] || undefined
  const named = Object.values(SESSION_VARS).flatMap((name) => env[name] || [])
  return named.length === 1 ? named[0] : undefined
}
