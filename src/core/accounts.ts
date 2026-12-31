import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Account, FamilyDef } from '../types.ts'
import { ACCOUNT_NAME } from './account-name.ts'
import { aliasArgs, aliasRefs, type Config } from './config.ts'
import { UserError } from './errors.ts'
import { lstatOrNull, statOrNull } from './fs-safe.ts'

export { ACCOUNT_NAME }

const BACKUP_LIKE = /(bak|backup|old|tmp)/

export function looksLikeBackup(name: string): boolean {
  return BACKUP_LIKE.test(name)
}

export function mainDirOf(family: FamilyDef, home: string): string {
  return join(home, ...family.layout.main.split('/'))
}

export function accountDirOf(family: FamilyDef, home: string, name: string): string {
  if (name === 'main') return mainDirOf(family, home)
  if (!family.layout.account) throw new UserError(mainOnlyMessage(family), { code: 'family-main-only' })
  return join(home, ...family.layout.account.replace('<name>', name).split('/'))
}

export function mainOnlyMessage(family: FamilyDef): string {
  return `${family.title} keeps one sign-in per computer, so sideby supports only its main account for now; run \`sideby run ${family.id}:main\` to use it`
}

export function layoutPathProblem(rel: unknown, opts: { withName?: boolean } = {}): string | undefined {
  if (typeof rel !== 'string' || !rel.trim()) return 'path must be non-empty'
  if (rel.includes('\\') || rel.startsWith('/') || /^[A-Za-z]:/.test(rel))
    return 'path must be relative to HOME using "/" separators'
  const segs = rel.split('/')
  if (segs.some((s) => !s || s === '.' || s === '..'))
    return 'path must not contain empty segments, ".", or ".."'
  const nameCount = rel.split('<name>').length - 1
  if (opts.withName && nameCount !== 1) return 'path must contain <name> once'
  if (!opts.withName && nameCount > 0) return 'path must not contain <name>'
  return undefined
}

function splitLayout(family: FamilyDef): {
  parentRel: string
  prefix: string
  suffix: string
  rest: string
} {
  const err = layoutPathProblem(family.layout.account, { withName: true })
  if (err) throw new Error(`family ${family.id}: layout.account ${err}`)
  const segs = family.layout.account!.split('/')
  const idx = segs.findIndex((s) => s.includes('<name>'))
  const seg = segs[idx]!
  const at = seg.indexOf('<name>')
  return {
    parentRel: segs.slice(0, idx).join('/'),
    prefix: seg.slice(0, at),
    suffix: seg.slice(at + '<name>'.length),
    rest: segs.slice(idx + 1).join('/'),
  }
}

export async function accountAt(family: FamilyDef, home: string, name: string): Promise<Account> {
  const dir = accountDirOf(family, home, name)
  const secretFile = join(dir, 'proxy.env')
  const allowSecret = !family.noApi
  const hasSecret = allowSecret && (await lstatOrNull(secretFile)) !== null
  return {
    family: family.id,
    name,
    ref: `${family.id}:${name}`,
    dir,
    isMain: name === 'main',
    kind: hasSecret && family.secretFileMeansApi !== false ? 'api' : 'subscription',
    ...(hasSecret ? { secretFile } : {}),
  }
}

async function looksLikeAccount(family: FamilyDef, dir: string): Promise<boolean> {
  const markers = [
    ...(family.noApi ? [] : ['proxy.env']),
    ...(family.markers ?? family.sharedItems.map((i) => i.path)),
  ]
  for (const p of markers) if (await lstatOrNull(join(dir, p))) return true
  try {
    // WHY: a new Account may share nothing yet; another tool's (`~/.claude-code-router`) is never empty.
    return (await readdir(dir)).length === 0
  } catch {
    return false
  }
}

export async function discoverAccounts(
  family: FamilyDef,
  home: string,
  ignore: ReadonlySet<string> = new Set(),
  dirCache?: Map<string, Promise<string[]>>,
): Promise<Account[]> {
  const out: Account[] = []
  const main = mainDirOf(family, home)
  if ((await statOrNull(main))?.isDirectory()) out.push(await accountAt(family, home, 'main'))
  if (!family.layout.account) return out
  const { parentRel, prefix, suffix, rest } = splitLayout(family)
  // WHY: no folder down to a non-main Account may be a link: a repair could write into the Main Account.
  let scanDir = home
  if (parentRel) {
    for (const seg of parentRel.split('/')) {
      scanDir = join(scanDir, seg)
      if (!(await lstatOrNull(scanDir))?.isDirectory()) return out
    }
  }
  let entries: string[] = []
  try {
    if (dirCache) {
      let cached = dirCache.get(scanDir)
      if (!cached) {
        cached = readdir(scanDir)
        dirCache.set(scanDir, cached)
      }
      entries = await cached
    } else {
      entries = await readdir(scanDir)
    }
  } catch {
    return out
  }
  const names: string[] = []
  for (const e of entries) {
    if (!e.startsWith(prefix) || !e.endsWith(suffix)) continue
    const name = e.slice(prefix.length, e.length - suffix.length)
    if (!ACCOUNT_NAME.test(name) || name === 'main') continue
    if (ignore.has(`${family.id}:${name}`)) continue
    let dir = join(scanDir, e)
    if (!(await lstatOrNull(dir))?.isDirectory()) continue
    let nestedOk = true
    if (rest) {
      for (const seg of rest.split('/')) {
        dir = join(dir, seg)
        if (!(await lstatOrNull(dir))?.isDirectory()) {
          nestedOk = false
          break
        }
      }
    }
    if (!nestedOk) continue
    if (!(await looksLikeAccount(family, dir))) continue
    names.push(name)
  }
  names.sort()
  for (const name of names) out.push(await accountAt(family, home, name))
  return out
}

export class AccountRefError extends UserError {}

export function resolveRef(
  ref: string,
  accounts: readonly Account[],
  aliases: Readonly<Record<string, string>> = {},
): Account {
  if (!ref.includes(':') && Object.hasOwn(aliases, ref)) return resolveRef(aliases[ref]!, accounts)
  if (ref.includes(':')) {
    const hit = accounts.find((a) => a.ref === ref)
    if (hit) return hit
    throw new AccountRefError(
      `no account ${ref}; run \`sideby list\` to see accounts or \`sideby new\` to create one`,
    )
  }
  const hits = accounts.filter((a) => a.name === ref)
  if (hits.length === 1) return hits[0]!
  if (hits.length === 0)
    throw new AccountRefError(`no account named ${ref}; run \`sideby list\` to see accounts`)
  throw new AccountRefError(`${ref} is ambiguous; use one of: ${hits.map((a) => a.ref).join(', ')}`)
}

export function aliasesByAccount(
  aliases: Readonly<Record<string, string>> | undefined,
  accounts: readonly Account[],
): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const [alias, target] of Object.entries(aliases ?? {})) {
    let ref: string
    try {
      ref = resolveRef(target, accounts).ref
    } catch {
      continue
    }
    out.set(ref, [...(out.get(ref) ?? []), alias].sort())
  }
  return out
}

export function startArgsOf(
  config: Pick<Config, 'accounts' | 'aliases' | 'families'>,
  accounts: readonly Account[],
): (a: Account) => string[][] {
  const byAccount = aliasesByAccount(aliasRefs(config.aliases), accounts)
  return (a) => [
    [...(config.families?.[a.family]?.args ?? []), ...(config.accounts?.[a.ref]?.args ?? [])],
    ...(byAccount.get(a.ref) ?? []).map((n) => aliasArgs(config.aliases?.[n])),
  ]
}
