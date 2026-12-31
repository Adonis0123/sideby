// ADR-0023: claude.ai's Local Storage key names carry this same account id.
import { readFile } from 'node:fs/promises'
import type { Account } from '../../types.ts'
import { claudeJsonOf } from './index.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function claudeSignInId(account: Account): Promise<string | undefined> {
  try {
    const id = (
      JSON.parse(await readFile(claudeJsonOf(account), 'utf8')) as {
        oauthAccount?: { accountUuid?: unknown }
      } | null
    )?.oauthAccount?.accountUuid
    return typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : undefined
  } catch {
    return undefined
  }
}
