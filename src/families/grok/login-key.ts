// Grok's Login Key (ADR-0037, ADR-0122): which x.ai or Cursor user an Account is signed in as, kept only as a hash.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { KEY_ALONE } from '../../core/same-login.ts'
import type { Account } from '../../types.ts'

// The shapes Grok Build writes; anything else gives no key rather than a key built from an unexpected value.
const ID = /^[A-Za-z0-9-]{8,64}$/
const CURSOR_ID = /^[A-Za-z0-9_|-]{8,96}$/

const isEntry = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * The sign-in entry of a parsed `auth.json` that is the Account's login now. WHY (ADR-0122): Grok Build 2.0 (2.0.15
 * on 2026-12-12) signs in through Cursor and writes a `cursor::session` entry; `grok login` rewrites only that entry
 * and leaves an older `https://auth.x.ai::<id>` entry as it was, so the x.ai entry no longer tells who is signed in.
 * With one `cursor::` entry it is that entry (its `email` is null); without one it is the only entry. Anything else
 * gives no answer. Only `email`, `user_id` and `team_id` leave it, so no token reaches a caller.
 */
export function grokSignInEntry(
  data: unknown,
): { email?: unknown; user_id?: unknown; team_id?: unknown; cursor?: true } | undefined {
  if (!isEntry(data)) return undefined
  const all = Object.entries(data)
  const cursor = all.filter(([k]) => k.startsWith('cursor::'))
  if (cursor.length > 1) return undefined
  if (cursor.length === 1) {
    const entry = cursor[0]![1]
    return isEntry(entry) ? { email: entry.email, user_id: entry.user_id, cursor: true } : undefined
  }
  const entry = all.length === 1 ? all[0]![1] : undefined
  if (!isEntry(entry)) return undefined
  const { email, user_id, team_id } = entry
  return { email, user_id, team_id }
}

/**
 * `user_id` and `team_id` of the sign-in entry `grokSignInEntry` picks, with `cursor` set for a Cursor sign-in;
 * tokens and every other field are dropped at once. A missing or null `team_id` is ''. Undefined on any problem or an
 * unexpected shape.
 */
export async function grokSignInIds(
  account: Account,
): Promise<{ user: string; team: string; cursor?: true } | undefined> {
  try {
    const entry = grokSignInEntry(JSON.parse(await readFile(join(account.dir, 'auth.json'), 'utf8')))
    const user = entry?.user_id
    if (entry?.cursor)
      return typeof user === 'string' && CURSOR_ID.test(user) ? { user, team: '', cursor: true } : undefined
    const team = entry?.team_id ?? ''
    if (typeof user !== 'string' || !ID.test(user) || typeof team !== 'string' || (team && !ID.test(team)))
      return undefined
    return { user, team }
  } catch {
    return undefined
  }
}

/**
 * A hash of the sign-in's ids, cut to 16 hex characters, only for comparing two Accounts while the Runtime groups a
 * Same Login. Undefined on any problem: the Account then simply does not group.
 */
export async function grokLoginKey(account: Account): Promise<string | undefined> {
  const ids = await grokSignInIds(account)
  if (!ids) return undefined
  const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)
  return ids.cursor
    ? `${KEY_ALONE}${hash(`grok\0cursor\0${ids.user}`)}`
    : hash(`grok\0${ids.team}\0${ids.user}`)
}
