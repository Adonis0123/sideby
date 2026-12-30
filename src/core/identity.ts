// ADR-0003: only the email and organization are read out of a login file; tokens and every other field are dropped as
// soon as it is parsed, and are never stored, logged or returned.
import { readFile, stat } from 'node:fs/promises'
import type { AccountIdentity } from '../types.ts'
import { FileMemo } from './file-memo.ts'

const MAX_EMAIL = 254
const MAX_ORG = 120
const EMAIL = /^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u

export function cleanEmail(v: unknown): string | undefined {
  return typeof v === 'string' && v.length <= MAX_EMAIL && EMAIL.test(v) ? v : undefined
}

export function cleanOrg(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const s = v.trim()
  return s && s.length <= MAX_ORG && !/\p{Cc}/u.test(s) ? s : undefined
}

export function identityOf(email: unknown, org?: unknown): AccountIdentity | undefined {
  const e = cleanEmail(email)
  const o = cleanOrg(org)
  if (!e && !o) return undefined
  return { ...(e ? { email: e } : {}), ...(o ? { org: o } : {}) }
}

export function jwtEmail(token: unknown): string | undefined {
  if (typeof token !== 'string') return undefined
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[1]) return undefined
  try {
    const claims: unknown = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    return typeof claims === 'object' && claims !== null
      ? cleanEmail((claims as { email?: unknown }).email)
      : undefined
  } catch {
    return undefined
  }
}

const memo = new FileMemo<AccountIdentity | null>()

export const identityMemoStats = memo.stats

export async function identityFromJsonFile(
  path: string,
  pick: (data: unknown) => AccountIdentity | undefined,
): Promise<AccountIdentity | undefined> {
  let st: Awaited<ReturnType<typeof stat>>
  try {
    st = await stat(path)
  } catch {
    return undefined
  }
  if (!st.isFile()) return undefined
  const pass = memo.pass(path)
  const value = await pass.get(path, st, async () => {
    try {
      return pick(JSON.parse(await readFile(path, 'utf8'))) ?? null
    } catch {
      return null
    }
  })
  pass.done()
  return value ?? undefined
}
