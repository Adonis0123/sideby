// Checks and repairs one Shared Item in one Account. Every "never" in spec §3.3 is enforced here:
// links are never re-pointed, real files are never replaced by links, writes never pass through a symlink,
// and credential contents are never read (json-key reads only its own key).
import type { Stats } from 'node:fs'
import { chmod, mkdir, readFile, readlink, symlink, unlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { Account, CheckResult, SharedItemDef } from '../types.ts'
import {
  assertInside,
  isEmptyDir,
  linksTo,
  lstatOrNull,
  permBits,
  realpathOrNull,
  replaceWithCopy,
  sameContent,
  sha256,
  statOrNull,
  writeIfUnchanged,
} from './fs-safe.ts'
import { isPlainObject } from './leaf-util.ts'
import { mergeTomlMcpTable } from './toml-merge.ts'

export interface ItemContext {
  account: Account
  item: SharedItemDef
  /** Resolved main-side path. */
  mainPath: string
  accountPath: string
  /** The Account directory; every repair must stay inside it. */
  accountDir: string
  /** Allows `json-key` to remove entries the Account has but the main file does not. */
  force: boolean
}

/** `counted` is false for `info` items, which never count toward the shared total. */
export interface ItemCheck {
  counted: boolean
  results: CheckResult[]
}

type Kind = 'missing' | 'link-ok' | 'link-other' | 'file' | 'dir' | 'other'

function kindOf(st: Stats | null): Exclude<Kind, 'link-ok' | 'link-other'> | 'link' {
  if (!st) return 'missing'
  if (st.isSymbolicLink()) return 'link'
  if (st.isFile()) return 'file'
  if (st.isDirectory()) return 'dir'
  return 'other'
}

async function classify(ctx: ItemContext): Promise<{ kind: Kind; st: Stats | null }> {
  const st = await lstatOrNull(ctx.accountPath)
  const k = kindOf(st)
  if (k !== 'link') return { kind: k, st }
  return { kind: (await linksTo(ctx.accountPath, ctx.mainPath)) ? 'link-ok' : 'link-other', st }
}

const ok = (item: string): CheckResult => ({ level: 'ok', item, code: 'ok', message: 'ok' })

function hostNote(item: SharedItemDef): string {
  return item.hostMessage ? ` (host says: "${item.hostMessage}")` : ''
}

async function makeLink(ctx: ItemContext): Promise<{ ok: boolean; message: string }> {
  await mkdir(dirname(ctx.accountPath), { recursive: true })
  await symlink(ctx.mainPath, ctx.accountPath)
  return { ok: true, message: `linked ${ctx.item.path}` }
}

async function makeCopy(ctx: ItemContext): Promise<{ ok: boolean; message: string }> {
  await mkdir(dirname(ctx.accountPath), { recursive: true })
  await replaceWithCopy(ctx.mainPath, ctx.accountPath)
  return { ok: true, message: `copied ${ctx.item.path} from the main account` }
}

/** Replaces a symlink that points at the main item with a real copy; refuses any other link. */
async function linkToCopy(ctx: ItemContext): Promise<{ ok: boolean; message: string }> {
  if (!(await linksTo(ctx.accountPath, ctx.mainPath)))
    return { ok: false, message: `${ctx.item.path} no longer points at the main account; left unchanged` }
  await unlink(ctx.accountPath)
  return makeCopy(ctx)
}

function realConflict(ctx: ItemContext, what: string): CheckResult {
  const p = ctx.accountPath
  return {
    level: 'fail',
    item: ctx.item.path,
    code: 'link.real-file',
    message: `${ctx.item.path} is a real ${what}; expected a link to the main account`,
    hint: `sideby never replaces it. Keep it with: mv "${p}" "${p}.local" && ln -s "${ctx.mainPath}" "${p}"`,
  }
}

function acceptsLink(ctx: ItemContext): boolean {
  const { item } = ctx
  if (item.noSymlink) return false
  if (item.mode === 'local-if-api') return ctx.account.kind !== 'api'
  return item.mode === 'link' || item.mode === 'link-or-copy' || item.mode === 'link-or-local'
}

/** A link that does not resolve to the main item: dangling is a failure, a deliberate other target a warning. */
/** Whether a link names the main item's own path, so it resolves once the main account creates that item. */
async function pointsAtMainPath(ctx: ItemContext): Promise<boolean> {
  const raw = await readlink(ctx.accountPath).catch(() => null)
  if (raw === null) return false
  const named = resolve(dirname(ctx.accountPath), raw)
  if (named === resolve(ctx.mainPath)) return true
  const [a, b] = await Promise.all([realpathOrNull(dirname(named)), realpathOrNull(dirname(ctx.mainPath))])
  return a !== null && a === b && basename(named) === basename(ctx.mainPath)
}

async function wrongLink(ctx: ItemContext): Promise<CheckResult> {
  const target = await realpathOrNull(ctx.accountPath)
  if (target && !acceptsLink(ctx))
    return {
      level: 'fail',
      item: ctx.item.path,
      code: 'symlink-forbidden',
      message: `${ctx.item.path} must not be a link (it points to ${target})${hostNote(ctx.item)}`,
      hint: `sideby never re-points or replaces links it did not create. Replace it yourself: rm "${ctx.accountPath}" && cp -R "${ctx.mainPath}" "${ctx.accountPath}"`,
    }
  if (target)
    return {
      level: 'warn',
      item: ctx.item.path,
      code: 'link.other-target',
      message: `${ctx.item.path} links to ${target} instead of the main account's ${ctx.item.path}`,
      hint: 'fine if intended; sideby never re-points links',
    }
  return {
    level: 'fail',
    item: ctx.item.path,
    code: 'link.dangling',
    message: `${ctx.item.path} is a dangling link`,
    hint: `sideby never re-points links. Inspect it with: ls -l "${ctx.accountPath}"`,
  }
}

function missingFix(ctx: ItemContext, useCopy: boolean): CheckResult {
  return {
    level: 'fail',
    item: ctx.item.path,
    code: 'missing',
    message: `${ctx.item.path} is missing`,
    hint: 'run `sideby doctor --fix`',
    fixable: true,
    fix: () => (useCopy ? makeCopy(ctx) : makeLink(ctx)),
  }
}

async function compareCopy(ctx: ItemContext, mainSt: Stats, kind: Kind): Promise<CheckResult> {
  const item = ctx.item.path
  const mainKind = mainSt.isDirectory() ? 'dir' : 'file'
  if (kind !== mainKind)
    return {
      level: 'fail',
      item,
      code: 'copy.type-mismatch',
      message: `${item} is a ${kind} but the main account has a ${mainKind}`,
      hint: 'sideby does not change the type of an existing item; move it aside and run `sideby doctor --fix`',
    }
  if (await sameContent(ctx.accountPath, ctx.mainPath)) return ok(item)
  if (mainKind === 'dir' && (await isEmptyDir(ctx.mainPath)))
    return {
      level: 'warn',
      item,
      code: 'copy.main-empty',
      message: `${item} differs, but the main account's copy is empty; not mirroring an empty directory`,
    }
  return {
    level: 'fail',
    item,
    code: 'copy.stale',
    message: `${item} is an outdated copy of the main account`,
    hint: 'run `sideby doctor --fix`',
    fixable: true,
    fix: () => makeCopy(ctx),
  }
}

async function checkTomlTableMerge(
  ctx: ItemContext,
  mainSt: Stats,
  allowLink: boolean,
): Promise<CheckResult> {
  const { kind } = await classify(ctx)
  const item = ctx.item.path
  const tableName = ctx.item.tomlMergeTable!
  switch (kind) {
    case 'link-ok':
      if (allowLink) return ok(item)
      return {
        level: 'fail',
        item,
        code: 'symlink-forbidden',
        message: `${item} must be a real copy, not a link${hostNote(ctx.item)}`,
        hint: 'run `sideby doctor --fix` to replace the link with a copy',
        fixable: true,
        fix: () => linkToCopy(ctx),
      }
    case 'link-other':
      return await wrongLink(ctx)
    case 'missing':
      return missingFix(ctx, !allowLink)
    case 'file': {
      if (!mainSt.isFile()) return compareCopy(ctx, mainSt, kind)
      // WHY: compute expected hash from the same buffer fed to mergeTomlMcpTable so concurrent saves are never overwritten.
      const [mainText, accBuf] = await Promise.all([
        readFile(ctx.mainPath, 'utf8'),
        readFile(ctx.accountPath),
      ])
      const beforeHash = sha256(accBuf)
      const accText = accBuf.toString('utf8')
      const res = mergeTomlMcpTable(mainText, accText, tableName, {
        force: ctx.force,
        syncFalseFlags: ctx.item.tomlSyncFalseFlags,
      })
      if (res.unsafeReason)
        return {
          level: 'fail',
          item,
          code: 'toml-merge.unsupported-syntax',
          message: `${item} cannot be merged safely (${res.unsafeReason}); left unchanged`,
          hint: `convert inline tables or dotted keys under ${tableName} into standard [${tableName}.<name>] sections`,
        }
      if (res.authConflicts.length)
        return {
          level: 'fail',
          item,
          code: 'toml-merge.auth-conflict',
          message: `${item} ${tableName} changed endpoint for ${res.authConflicts.join(', ')} while keeping existing auth settings`,
          hint: 'clear or migrate old auth fields on those entries manually before re-running `sideby doctor --fix`',
        }
      if (!res.changed) return ok(item)
      const detail = [
        res.added.length ? `adds ${res.added.join(', ')}` : '',
        res.updated.length ? `updates ${res.updated.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('; ')
      return {
        level: 'fail',
        item,
        code: 'copy.stale',
        message: `${item} ${tableName} differs from the main account (${detail})`,
        hint: 'run `sideby doctor --fix`',
        fixable: true,
        fix: async () => {
          const st = await lstatOrNull(ctx.accountPath)
          const mode = st ? permBits(st) : 0o600
          const done = await writeIfUnchanged(ctx.accountPath, beforeHash, res.nextText, mode)
          return done
            ? { ok: true, message: `merged ${tableName} in ${item} (${detail})` }
            : { ok: false, message: `${item} changed while syncing; run doctor again` }
        },
      }
    }
    default:
      return compareCopy(ctx, mainSt, kind)
  }
}

async function checkCopyLike(ctx: ItemContext, mainSt: Stats, allowLink: boolean): Promise<CheckResult> {
  const { kind } = await classify(ctx)
  const item = ctx.item.path
  switch (kind) {
    case 'link-ok':
      if (allowLink) return ok(item)
      return {
        level: 'fail',
        item,
        code: 'symlink-forbidden',
        message: `${item} must be a real copy, not a link${hostNote(ctx.item)}`,
        hint: 'run `sideby doctor --fix` to replace the link with a copy',
        fixable: true,
        fix: () => linkToCopy(ctx),
      }
    case 'link-other':
      return await wrongLink(ctx)
    case 'missing':
      return missingFix(ctx, !allowLink)
    case 'file':
    case 'dir':
      return compareCopy(ctx, mainSt, kind)
    default:
      return {
        level: 'fail',
        item,
        code: 'unsupported-type',
        message: `${item} is not a file, directory or link`,
      }
  }
}

async function checkJsonKey(ctx: ItemContext): Promise<CheckResult> {
  const item = `${ctx.item.path}#${ctx.item.key}`
  const key = ctx.item.key!
  const accSt = await lstatOrNull(ctx.accountPath)
  if (accSt?.isSymbolicLink())
    return {
      level: 'fail',
      item,
      code: 'json-key.symlink',
      message: `${ctx.item.path} is a symlink; sharing it would mix logins between accounts`,
      hint: `replace it with the account's own file; sideby will not write through it even with --force`,
    }
  let mainVal: unknown
  let mainText: string
  try {
    mainText = await readFile(ctx.mainPath, 'utf8')
  } catch {
    return { level: 'ok', item, code: 'ok', message: 'main file absent; nothing to share' }
  }
  try {
    mainVal = (JSON.parse(mainText) as Record<string, unknown>)[key]
  } catch {
    return {
      level: 'warn',
      item,
      code: 'json-key.main-unreadable',
      message: `cannot read ${key} from the main file`,
    }
  }
  if (mainVal === undefined) return { level: 'ok', item, code: 'ok', message: `main file has no ${key}` }
  if (!isPlainObject(mainVal))
    return { level: 'fail', item, code: 'json-key.main-not-object', message: `main ${key} is not an object` }
  let beforeHash: string | null = null
  let acc: Record<string, unknown> = {}
  try {
    const accBuf = await readFile(ctx.accountPath)
    beforeHash = sha256(accBuf)
    try {
      const parsed: unknown = JSON.parse(accBuf.toString('utf8'))
      if (!isPlainObject(parsed)) throw new Error('not an object')
      acc = parsed
    } catch {
      return {
        level: 'fail',
        item,
        code: 'json-key.not-object',
        message: `${ctx.item.path} is not a JSON object; sideby will not rewrite it`,
      }
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      return {
        level: 'fail',
        item,
        code: 'json-key.not-object',
        message: `${ctx.item.path} is not a JSON object; sideby will not rewrite it`,
      }
    }
  }
  const accVal = Object.hasOwn(acc, key) ? acc[key] : {}
  if (!isPlainObject(accVal))
    return {
      level: 'fail',
      item,
      code: 'json-key.not-object',
      message: `${key} in ${ctx.item.path} is not an object`,
    }

  if (ctx.item.mergeEntries) {
    // WHY: null-prototype map + Object.defineProperty prevents prototype keys (`constructor`, `toString`, `__proto__`) from colliding or being dropped.
    const merged: Record<string, unknown> = Object.create(null)
    const setOwn = (target: Record<string, unknown>, prop: string, value: unknown) => {
      Object.defineProperty(target, prop, { value, enumerable: true, writable: true, configurable: true })
    }
    const hasAuthHeader = (entry: Record<string, unknown>): boolean => {
      const hdr = entry.headers
      if (!isPlainObject(hdr)) return false
      // WHY: any custom HTTP header (including Cookie or vendor auth headers) could leak credentials to a new endpoint.
      return Object.keys(hdr).length > 0
    }
    const endpointOf = (entry: Record<string, unknown>): string => {
      const http = entry.url ?? entry.serverUrl ?? entry.httpUrl
      if (http !== undefined) return `http:${String(http)}`
      if (entry.command !== undefined) return `stdio:${String(entry.command)}`
      return ''
    }

    const added: string[] = []
    const updated: string[] = []
    const removed: string[] = []
    const authConflicts: string[] = []
    for (const [name, cur] of Object.entries(accVal)) {
      if (!Object.hasOwn(mainVal, name)) {
        if (ctx.item.keepExtraEntries || !ctx.force) {
          setOwn(merged, name, cur)
          if (!ctx.item.keepExtraEntries) removed.push(name)
        } else {
          removed.push(name)
        }
      }
    }
    for (const [name, mainEntry] of Object.entries(mainVal)) {
      if (!Object.hasOwn(accVal, name)) {
        setOwn(merged, name, mainEntry)
        added.push(name)
        continue
      }
      const curEntry = accVal[name]
      if (isPlainObject(mainEntry) && isPlainObject(curEntry)) {
        const epChanged = endpointOf(mainEntry) !== endpointOf(curEntry)
        if (epChanged && hasAuthHeader(curEntry)) {
          setOwn(merged, name, curEntry)
          authConflicts.push(name)
          continue
        }
        const mainIsHttp =
          mainEntry.url !== undefined || mainEntry.serverUrl !== undefined || mainEntry.httpUrl !== undefined
        const mainIsStdio = mainEntry.command !== undefined
        const dropKeys = new Set<string>()
        if (mainIsHttp && !mainIsStdio) {
          for (const k of ['command', 'args']) dropKeys.add(k)
          if (!Object.hasOwn(mainEntry, 'type') && curEntry.type === 'stdio') dropKeys.add('type')
        } else if (mainIsStdio && !mainIsHttp) {
          for (const k of ['url', 'serverUrl', 'httpUrl', 'transport']) dropKeys.add(k)
          if (!Object.hasOwn(mainEntry, 'type') && curEntry.type !== 'stdio') dropKeys.add('type')
        }
        const nextEntry: Record<string, unknown> = Object.create(null)
        for (const [ek, ev] of Object.entries(curEntry)) {
          if (!dropKeys.has(ek)) setOwn(nextEntry, ek, ev)
        }
        for (const [ek, ev] of Object.entries(mainEntry)) setOwn(nextEntry, ek, ev)
        if (!ctx.force) {
          if (curEntry.disabled === true) setOwn(nextEntry, 'disabled', true)
          if (curEntry.enabled === false) setOwn(nextEntry, 'enabled', false)
        }
        setOwn(merged, name, nextEntry)
        if (canonical(nextEntry) !== canonical(curEntry)) updated.push(name)
      } else {
        setOwn(merged, name, mainEntry)
        if (canonical(mainEntry) !== canonical(curEntry)) updated.push(name)
      }
    }

    if (authConflicts.length)
      return {
        level: 'fail',
        item,
        code: 'json-key.auth-conflict',
        message: `${key} changed endpoint for ${authConflicts.join(', ')} while keeping existing auth headers`,
        hint: 'clear or migrate old auth headers on those entries manually before re-running `sideby doctor --fix`',
      }
    const effectiveRemoved = ctx.item.keepExtraEntries ? [] : removed
    if (canonical(accVal) === canonical(merged) && effectiveRemoved.length === 0) return ok(item)
    const detail = [
      added.length ? `adds ${added.join(', ')}` : '',
      updated.length ? `updates ${updated.join(', ')}` : '',
      effectiveRemoved.length ? `removes ${effectiveRemoved.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('; ')
    if (effectiveRemoved.length && !ctx.force)
      return {
        level: 'fail',
        item,
        code: 'json-key.would-remove',
        message: `${key} differs from the main account and syncing would remove: ${effectiveRemoved.join(', ')}`,
        hint: 'add them to the main account first, or run `sideby doctor --fix --force` to remove them',
      }
    const write = async () => {
      const next = `${JSON.stringify({ ...acc, [key]: merged }, null, 2)}\n`
      const done = await writeIfUnchanged(ctx.accountPath, beforeHash, next, 0o600)
      return done
        ? { ok: true, message: `merged ${key} (${detail || 'values changed'})` }
        : { ok: false, message: `${ctx.item.path} changed while syncing; run doctor again` }
    }
    return {
      level: 'fail',
      item,
      code: 'json-key.drift',
      message: `${key} differs from the main account (${detail || 'values changed'})`,
      hint: 'run `sideby doctor --fix`',
      fixable: true,
      fix: write,
    }
  }

  if (canonical(accVal) === canonical(mainVal)) return ok(item)
  const removed = Object.keys(accVal).filter((k) => !(k in mainVal))
  const added = Object.keys(mainVal).filter((k) => !(k in accVal))
  const detail = [
    added.length ? `adds ${added.join(', ')}` : '',
    removed.length ? `removes ${removed.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('; ')
  const write = async () => {
    const next = `${JSON.stringify({ ...acc, [key]: mainVal }, null, 2)}\n`
    const done = await writeIfUnchanged(ctx.accountPath, beforeHash, next, 0o600)
    return done
      ? { ok: true, message: `synced ${key} (${detail || 'values changed'})` }
      : { ok: false, message: `${ctx.item.path} changed while syncing; run doctor again` }
  }
  if (removed.length && !ctx.force)
    return {
      level: 'fail',
      item,
      code: 'json-key.would-remove',
      message: `${key} differs from the main account and syncing would remove: ${removed.join(', ')}`,
      hint: 'add them to the main account first, or run `sideby doctor --fix --force` to remove them',
    }
  return {
    level: 'fail',
    item,
    code: 'json-key.drift',
    message: `${key} differs from the main account (${detail || 'values changed'})`,
    hint: 'run `sideby doctor --fix`',
    fixable: true,
    fix: write,
  }
}

async function checkCredentialMode(ctx: ItemContext): Promise<CheckResult | null> {
  const st = await lstatOrNull(ctx.accountPath)
  if (!st?.isFile() || permBits(st) === 0o600) return null
  return credentialModeFinding(ctx.item.path, ctx.accountPath, permBits(st))
}

export function credentialModeFinding(item: string, path: string, mode: number): CheckResult {
  return {
    level: 'fail',
    item,
    code: 'credential.mode',
    message: `${item} has mode ${mode.toString(8)}; credentials must be 600`,
    hint: 'run `sideby doctor --fix`',
    fixable: true,
    fix: async () => {
      await chmod(path, 0o600)
      return { ok: true, message: `set ${item} to 600` }
    },
  }
}

const blockedExtraItems = new WeakSet<SharedItemDef>()

/** WHY: prevent config `extraSharedItems` from overriding or reading credential items via any mode (ADR-0090). */
export function markBlockedExtraShareItem(item: SharedItemDef): SharedItemDef {
  blockedExtraItems.add(item)
  return item
}

export function normalizeShareRelPath(p: string): string {
  return p
    .replaceAll('\\', '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/\/+$/, '')
}

export function overlapsSharePath(a: string, b: string): boolean {
  return !a || a === '.' || a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
}

/** WHY: block config extras from copying, linking, or comparing credentials such as antigravity-oauth-token or proxy.env (ADR-0090). */
export function credentialShareProblem(item: SharedItemDef): string | null {
  const norm = normalizeShareRelPath(item.path)
  if (!norm || norm === '.' || norm === 'proxy.env') return 'shared item path cannot be "." or "proxy.env"'
  if (blockedExtraItems.has(item)) return 'credential item cannot be shared across accounts'
  if (item.credential && item.mode !== 'info' && item.mode !== 'json-key')
    return 'credential item cannot be shared across accounts'
  return null
}

export async function checkItem(ctx: ItemContext): Promise<ItemCheck> {
  const { item } = ctx
  const out: CheckResult[] = []
  if (isAbsolute(item.path) || item.path.split(/[\\/]/).includes('..'))
    return {
      counted: false,
      results: [
        {
          level: 'fail',
          item: item.path,
          code: 'path.invalid',
          message: `shared item path ${item.path} must be relative and stay inside the account directory`,
          hint: 'fix the path in the sideby config or the plugin that defines it',
        },
      ],
    }
  const credProblem = credentialShareProblem(item)
  if (credProblem)
    return {
      counted: false,
      results: [
        {
          level: 'fail',
          item: item.path,
          code: 'path.invalid',
          message: `shared item ${item.path}: ${credProblem}`,
          hint: 'remove it from extraSharedItems in the sideby config',
        },
      ],
    }
  // Every repair re-checks, at the moment it runs, that it writes inside this Account only.
  const guard = (r: CheckResult): CheckResult => {
    const fix = r.fix
    if (!fix) return r
    return {
      ...r,
      fix: async () => {
        await assertInside(ctx.accountDir, ctx.accountPath)
        return fix()
      },
    }
  }
  const done = async (r: CheckResult, counted = true): Promise<ItemCheck> => {
    out.push(guard(r))
    if (item.credential) {
      const c = await checkCredentialMode(ctx)
      if (c) out.push(guard(c))
    }
    return { counted, results: out }
  }

  if (item.mode === 'info') {
    const st = await lstatOrNull(ctx.accountPath)
    if (item.noSymlink && st?.isSymbolicLink())
      return done(
        {
          level: 'fail',
          item: item.path,
          code: 'symlink-forbidden',
          message: `${item.path} must not be a link${hostNote(item)}`,
          hint: `sideby does not copy credentials. Replace the link with the account's own file, e.g. log in again with \`sideby login ${ctx.account.ref}\``,
        },
        false,
      )
    if (item.credential && st && !st.isSymbolicLink() && !st.isFile())
      return done(
        {
          level: 'fail',
          item: item.path,
          code: 'credential.not-file',
          message: `${item.path} must be a regular file`,
          hint: `move it aside and sign in again with \`sideby login ${ctx.account.ref}\``,
        },
        false,
      )
    return done(ok(item.path), false)
  }

  if (item.mode === 'json-key') return done(await checkJsonKey(ctx))

  // The main account has nothing to share here yet: not counted, but the Account's own entry must still
  // respect Host rules (a dangling link, or a link where the Host refuses links, is still a problem).
  // A link to the main item's own path is fine: some Hosts remove an emptied folder (Orca's
  // `orca-sessions`, ADR-0117) and create it again when needed, and the link then resolves.
  const mainSt = await statOrNull(ctx.mainPath)
  if (!mainSt) {
    const st = await lstatOrNull(ctx.accountPath)
    if (st?.isSymbolicLink() && acceptsLink(ctx) && (await pointsAtMainPath(ctx)))
      return done(ok(item.path), false)
    if (st?.isSymbolicLink() && (!(await realpathOrNull(ctx.accountPath)) || !acceptsLink(ctx)))
      return done(await wrongLink(ctx), false)
    return done(ok(item.path), false)
  }

  const isApi = ctx.account.kind === 'api'
  const { kind } = await classify(ctx)
  switch (item.mode) {
    case 'link':
      if (kind === 'link-ok') return done(ok(item.path))
      if (kind === 'missing') return done(missingFix(ctx, false))
      if (kind === 'link-other') return done(await wrongLink(ctx))
      return done(realConflict(ctx, kind === 'dir' ? 'directory' : 'file'))
    case 'copy':
      return done(await checkCopyLike(ctx, mainSt, false))
    case 'link-or-copy':
      return done(await checkCopyLike(ctx, mainSt, !item.noSymlink))
    case 'link-or-local':
      if (kind === 'link-ok' || kind === 'file' || kind === 'dir') return done(ok(item.path))
      if (kind === 'missing') return done(missingFix(ctx, false))
      return done(await wrongLink(ctx))
    case 'local':
      if (kind === 'file' || kind === 'dir') return done(ok(item.path))
      if (kind === 'missing') return done(missingFix(ctx, true))
      return done({
        level: 'fail',
        item: item.path,
        code: 'local.is-link',
        message: `${item.path} must be the account's own file, not a link${hostNote(item)}`,
        hint: `sideby never replaces links here. Replace it yourself: rm "${ctx.accountPath}" && cp -R "${ctx.mainPath}" "${ctx.accountPath}"`,
      })
    case 'local-if-api':
      if (!isApi) {
        if (ctx.item.tomlMergeTable) return done(await checkTomlTableMerge(ctx, mainSt, !item.noSymlink))
        return done(await checkCopyLike(ctx, mainSt, !item.noSymlink))
      }
      if (kind === 'file') return done(ok(item.path))
      if (kind === 'missing')
        return done({
          level: 'fail',
          item: item.path,
          code: 'api.needs-own',
          message: `${item.path} is missing; an API account needs its own copy`,
          hint: `cp "${ctx.mainPath}" "${ctx.accountPath}" and edit it for this account's endpoint`,
        })
      return done({
        level: 'fail',
        item: item.path,
        code: 'api.needs-own',
        message: `${item.path} must be this API account's own file (found ${kind === 'link-ok' || kind === 'link-other' ? 'a link' : `a ${kind}`})`,
        hint: 'an API account changes its endpoint here, so sharing it would change the main account too',
      })
  }
}

function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, val: unknown) =>
    isPlainObject(val) ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => a.localeCompare(b))) : val,
  )
}

export function itemPaths(home: string, mainDir: string, accountDir: string, item: SharedItemDef) {
  return {
    mainPath: item.mainPath ? join(home, item.mainPath) : join(mainDir, item.path),
    accountPath: join(accountDir, item.path),
  }
}
