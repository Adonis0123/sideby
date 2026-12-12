// Grok's Login Key (ADR-0037): which x.ai user and team an Account is signed in as, kept only as a hash.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Account } from '../../types.ts'

// The shapes Grok Build writes; anything else gives no key rather than a key built from an unexpected value.
const ID = /^[A-Za-z0-9-]{8,64}$/

/**
 * The x.ai sign-in entry of a parsed `auth.json`: the only entry, or, when there are several, the only one with an
 * email. WHY: Grok Build 2.0 (2.0.15 on 2026-12-12) adds a `cursor::session` entry whose `email` is null next to the
 * x.ai one. Several entries with an email give no answer. Only `email`, `user_id` and `team_id` leave it, so no
 * token reaches a caller; the identity and the Login Key both read this one entry.
 */
export function grokSignInEntry(
  data: unknown,
): { email?: unknown; user_id?: unknown; team_id?: unknown } | undefined {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return undefined
  const entries = Object.values(data).filter(
    (e): e is Record<string, unknown> => typeof e === 'object' && e !== null && !Array.isArray(e),
  )
  const only = entries.length === 1 && Object.keys(data).length === 1 ? entries : undefined
  const picked = only ?? entries.filter((e) => typeof e.email === 'string' && e.email.trim() !== '')
  if (picked.length !== 1) return undefined
  const { email, user_id, team_id } = picked[0]!
  return { email, user_id, team_id }
}

/**
 * `user_id` and `team_id` of the sign-in entry `grokSignInEntry` picks; tokens and every other field are dropped at
 * once. A missing or null `team_id` is ''. Undefined on any problem or an unexpected shape.
 */
export async function grokSignInIds(account: Account): Promise<{ user: string; team: string } | undefined> {
  try {
    const entry = grokSignInEntry(JSON.parse(await readFile(join(account.dir, 'auth.json'), 'utf8')))
    const user = entry?.user_id
    const team = entry?.team_id ?? ''
    if (typeof user !== 'string' || !ID.test(user) || typeof team !== 'string' || (team && !ID.test(team)))
      return undefined
    return { user, team }
  } catch {
    return undefined
  }
}

/**
 * A hash of `user_id` and `team_id`, cut to 16 hex characters, only for comparing two Accounts while the Runtime
 * groups a Same Login. Undefined on any problem: the Account then simply does not group.
 */
export async function grokLoginKey(account: Account): Promise<string | undefined> {
  const ids = await grokSignInIds(account)
  return ids && createHash('sha256').update(`grok\0${ids.team}\0${ids.user}`).digest('hex').slice(0, 16)
}
