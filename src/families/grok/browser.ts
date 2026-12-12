// The x.ai user id that grok.com's Local Storage key names also carry (spec §3.24, ADR-0043).
import type { Account } from '../../types.ts'
import { grokSignInIds } from './login-key.ts'

/**
 * `user_id` of the x.ai sign-in entry in `auth.json`, only for matching; it never leaves the Runtime. A Cursor
 * sign-in (ADR-0122) has no x.ai id that grok.com's key names carry, so it gives none.
 */
export async function grokSignInId(account: Account): Promise<string | undefined> {
  const ids = await grokSignInIds(account)
  return ids?.cursor ? undefined : ids?.user
}
