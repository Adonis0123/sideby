// WHY: ADR-0028. Only the hash may leave this file, never the token, either id or another claim.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Account } from '../../types.ts'

const AUTH_CLAIM = 'https://api.openai.com/auth'
const ACCOUNT_ID = /^[A-Za-z0-9-]{8,64}$/
const USER_ID = /^user-[A-Za-z0-9]{8,64}$/

export async function codexLoginKey(account: Account): Promise<string | undefined> {
  try {
    const token = (
      JSON.parse(await readFile(join(account.dir, 'auth.json'), 'utf8')) as {
        tokens?: { id_token?: unknown }
      } | null
    )?.tokens?.id_token
    if (typeof token !== 'string') return undefined
    const parts = token.split('.')
    if (parts.length !== 3 || !parts[1]) return undefined
    const auth = (
      JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown> | null
    )?.[AUTH_CLAIM] as { chatgpt_account_id?: unknown; chatgpt_user_id?: unknown } | undefined
    const ws = auth?.chatgpt_account_id
    const user = auth?.chatgpt_user_id
    if (typeof ws !== 'string' || !ACCOUNT_ID.test(ws) || typeof user !== 'string' || !USER_ID.test(user))
      return undefined
    return createHash('sha256').update(`codex\0${ws}\0${user}`).digest('hex').slice(0, 16)
  } catch {
    return undefined
  }
}
