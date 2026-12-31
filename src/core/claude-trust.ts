// Carried trust between Claude Accounts (spec §3.43, ADR-0078). Claude Code asks "Is this a project you created or
// one you trust?" in every Account that has not trusted a folder yet, and keeps the answer per Account as
// `projects["<path>"].hasTrustDialogAccepted` in that Account's `.claude.json`. With config `claude.carryTrust` on,
// before sideby starts an interactive Claude session it copies that one mark from another Account that already trusts
// the folder: the same key, never a wider or narrower one, never trust nobody gave.
//
// `.claude.json` is a credential file: of it only `projects.*.hasTrustDialogAccepted` is read, no other value reaches
// an output, an error or a record, and errors name the path only. No git command is ever run in the folder (an
// untrusted repository's config can run programs); its `.git` files are read instead.
import { lstat, readdir, realpath, rename, rm } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { Account } from '../types.ts'
import { isObj, type Json, render } from './claude-settings-file.ts'
import {
  ownedFolder,
  readRegularFile,
  readSmallFile,
  sha256,
  writeFileAtomic,
  writeIfUnchanged,
} from './fs-safe.ts'
import { takeFileLock } from './lock.ts'

export const TRUST_FIELD = 'hasTrustDialogAccepted'

const MAX_JSON_BYTES = 64 * 1024 * 1024

export type TrustRoot =
  | { kind: 'git'; folder: string; path: string }
  | { kind: 'folder'; folder: string; path: string }
  | { kind: 'unclear'; folder: string; why: string }

const realOrNull = (p: string) => realpath(p).catch(() => null)

export async function worktreeMain(root: string): Promise<string | null> {
  const text = await readSmallFile(join(root, '.git'), 4096)
  const m = text === undefined ? null : /^gitdir:[ \t]*(\S.*?)\s*$/m.exec(text.split('\n')[0] ?? '')
  if (!m) return null
  const dir = await realOrNull(resolve(root, m[1]!))
  if (!dir || basename(dirname(dir)) !== 'worktrees') return null
  const back = (await readSmallFile(join(dir, 'gitdir'), 4096))?.trim()
  if (!back) return null
  const [backReal, ownReal] = await Promise.all([
    realOrNull(resolve(dir, back)),
    realOrNull(join(root, '.git')),
  ])
  if (!backReal || backReal !== ownReal) return null
  const layout = await realOrNull(dirname(dirname(dir)))
  const named = (await readSmallFile(join(dir, 'commondir'), 4096))?.trim()
  const common = named ? await realOrNull(resolve(dir, named)) : layout
  if (!common || common !== layout || basename(common) !== '.git') return null
  const main = dirname(common)
  const st = await lstat(join(main, '.git')).catch(() => null)
  if (!st?.isDirectory() || (await realOrNull(join(main, '.git'))) !== common) return null
  return main
}

export async function trustRoot(cwd: string): Promise<TrustRoot> {
  const folder = await realOrNull(cwd)
  if (!folder) return { kind: 'unclear', folder: cwd, why: 'the folder cannot be found' }
  for (let d = folder; ; ) {
    const st = await lstat(join(d, '.git')).catch((err: NodeJS.ErrnoException) =>
      err.code === 'ENOENT' || err.code === 'ENOTDIR' ? null : err,
    )
    if (st instanceof Error) return { kind: 'unclear', folder, why: `${join(d, '.git')} cannot be read` }
    if (st?.isDirectory()) return { kind: 'git', folder, path: d }
    if (st?.isFile()) {
      const main = await worktreeMain(d)
      return main
        ? { kind: 'git', folder, path: main }
        : {
            kind: 'unclear',
            folder,
            why: `${join(d, '.git')} is not a linked worktree sideby can follow (a submodule or a separate git folder)`,
          }
    }
    if (st) return { kind: 'unclear', folder, why: `${join(d, '.git')} is not a folder or a file` }
    const up = dirname(d)
    if (up === d) break
    d = up
  }
  return { kind: 'folder', folder, path: folder }
}

export async function trustCandidates(root: TrustRoot, home: string): Promise<string[]> {
  if (root.kind === 'unclear') return []
  const homes = new Set([home, (await realOrNull(home)) ?? home])
  const skip = (p: string) => homes.has(p) || dirname(p) === p
  if (root.kind === 'git') return skip(root.path) ? [] : [root.path]
  const out: string[] = []
  for (let d = root.path; dirname(d) !== d; d = dirname(d)) if (!skip(d)) out.push(d)
  return out
}

// WHY: the folders are resolved once, so one swapped afterwards cannot move a write.
async function realFile(file: string): Promise<string | null> {
  try {
    return join(await realpath(dirname(file)), basename(file))
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR' ? null : Promise.reject(err)
  }
}

export type TrustRead =
  { status: 'ok'; keys: Set<string> } | { status: 'missing' } | { status: 'problem'; why: string }

async function readNoFollow(
  file: string,
): Promise<{ text: string } | { status: 'missing' } | { status: 'problem'; why: string }> {
  const res = await readRegularFile(file, { maxBytes: MAX_JSON_BYTES, encoding: 'utf8' })
  if (res.ok) return { text: res.data }
  if (res.reason === 'missing') return { status: 'missing' }
  if (res.reason === 'symlink') return { status: 'problem', why: `${file} is a link` }
  if (res.reason === 'not-file') return { status: 'problem', why: `${file} is not a regular file` }
  if (res.reason === 'too-large') return { status: 'problem', why: `${file} is too large to read` }
  return { status: 'problem', why: `${file} cannot be read` }
}

function parseObject(text: string, file: string): { obj: Json } | { why: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { why: `${file} is not valid JSON` }
  }
  return isObj(parsed) ? { obj: parsed } : { why: `${file} is not a JSON object` }
}

export async function readTrustKeys(file: string): Promise<TrustRead> {
  const read = await readNoFollow(file)
  if (!('text' in read)) return read
  const parsed = parseObject(read.text, file)
  if ('why' in parsed) return { status: 'problem', why: parsed.why }
  const projects = parsed.obj.projects
  if (projects === undefined) return { status: 'ok', keys: new Set() }
  if (!isObj(projects)) return { status: 'problem', why: `projects in ${file} is not an object` }
  const keys = new Set<string>()
  for (const [k, v] of Object.entries(projects)) if (isObj(v) && v[TRUST_FIELD] === true) keys.add(k)
  return { status: 'ok', keys }
}

export function trustedKey(read: TrustRead, candidates: readonly string[]): string | null {
  if (read.status !== 'ok') return null
  return candidates.find((k) => read.keys.has(k)) ?? null
}

export type TrustBefore = 'no-entry' | 'no-field' | 'false'

export interface WriteHooks {
  afterRead?: () => Promise<void>
}

export async function writeTrust(
  file: string,
  key: string,
  hooks: WriteHooks = {},
): Promise<{ ok: true; before: TrustBefore } | { ok: true; already: true } | { ok: false; why: string }> {
  const read = await readNoFollow(file)
  if (!('text' in read))
    return {
      ok: false,
      why:
        read.status === 'missing'
          ? `${file} does not exist yet (the account has not been started)`
          : read.why,
    }
  const parsed = parseObject(read.text, file)
  if ('why' in parsed) return { ok: false, why: parsed.why }
  const obj = parsed.obj
  const projects = obj.projects
  if (projects !== undefined && !isObj(projects))
    return { ok: false, why: `projects in ${file} is not an object` }
  const entry = projects?.[key]
  if (entry !== undefined && !isObj(entry))
    return { ok: false, why: `the entry for this folder in ${file} is not an object` }
  const field = entry?.[TRUST_FIELD]
  if (field === true) return { ok: true, already: true }
  if (field !== undefined && field !== false)
    return { ok: false, why: `the trust field for this folder in ${file} is neither true nor false` }
  const before: TrustBefore = entry === undefined ? 'no-entry' : field === undefined ? 'no-field' : 'false'
  const nextEntry = entry === undefined ? { [TRUST_FIELD]: true } : { ...entry, [TRUST_FIELD]: true }
  const next = { ...obj, projects: { ...(projects ?? {}), [key]: nextEntry } }
  await hooks.afterRead?.()
  const wrote = await writeIfUnchanged(file, sha256(read.text), render(next, read.text), 0o600).catch(
    (err: Error) => err,
  )
  if (wrote instanceof Error) return { ok: false, why: `${file} could not be written` }
  if (!wrote) return { ok: false, why: `${file} changed while sideby was writing it` }
  return { ok: true, before }
}

export interface TrustCarry {
  version: 1
  account: string
  file: string
  real: string
  key: string
  before: TrustBefore
  from: string
  at: string
}

const carriedDir = (stateDir: string, create: boolean) =>
  ownedFolder(stateDir, ['trust', 'carried'], { create, private: create })

const carryName = (file: string, key: string) => `${sha256(`${file}\0${key}`).slice(0, 32)}.json`

function isCarry(v: unknown): v is TrustCarry {
  if (!isObj(v)) return false
  return (
    v.version === 1 &&
    ['account', 'file', 'real', 'key', 'from', 'at'].every((k) => typeof v[k] === 'string') &&
    isAbsolute(v.file as string) &&
    isAbsolute(v.real as string) &&
    ['no-entry', 'no-field', 'false'].includes(v.before as string)
  )
}

export async function readCarries(
  stateDir: string,
): Promise<(TrustCarry & { record: string; parked?: true })[]> {
  const dir = await carriedDir(stateDir, false).catch(() => null)
  if (!dir) return []
  const names = (await readdir(dir).catch(() => [] as string[])).sort()
  const nameSet = new Set(names)
  const items: { name: string; parked: boolean }[] = []
  for (const name of names) {
    const parked = /^[0-9a-f]{32}\.json\.undoing$/.test(name)
    if (!parked && !/^[0-9a-f]{32}\.json$/.test(name)) continue
    if (parked && nameSet.has(name.slice(0, -'.undoing'.length))) continue
    items.push({ name, parked })
  }
  const read = await Promise.all(items.map((item) => readCarry(join(dir, item.name))))
  const out: (TrustCarry & { record: string; parked?: true })[] = []
  for (let i = 0; i < items.length; i++) {
    const carry = read[i]
    if (!carry) continue
    const { name, parked } = items[i]!
    out.push({ ...carry, record: join(dir, name), ...(parked ? { parked: true as const } : {}) })
  }
  return out.sort(
    (a, b) => a.at.localeCompare(b.at) || `${a.account}\0${a.key}`.localeCompare(`${b.account}\0${b.key}`),
  )
}

async function readCarry(record: string): Promise<TrustCarry | null> {
  const text = await readSmallFile(record, 64 * 1024)
  if (text === undefined) return null
  try {
    const v: unknown = JSON.parse(text)
    return isCarry(v) ? v : null
  } catch {
    return null
  }
}

async function recordCarry(stateDir: string, carry: TrustCarry): Promise<void> {
  const dir = await carriedDir(stateDir, true)
  if (!dir) throw new Error('no state folder')
  await writeFileAtomic(
    join(dir, carryName(carry.file, carry.key)),
    `${JSON.stringify(carry, null, 2)}\n`,
    0o600,
  )
}

export const trustLockWait = { timeoutMs: 2_000, pollMs: 50 }

async function withFileLock<T>(stateDir: string, file: string, fn: () => Promise<T>): Promise<T | null> {
  const dir = await ownedFolder(stateDir, ['settings-locks'], { create: true })
  if (!dir) return null
  const release = await takeFileLock(join(dir, `${sha256(file).slice(0, 16)}.lock`), {
    staleMs: 15_000,
    beatMs: 3_000,
    wait: { ...trustLockWait },
  })
  if (!release) return null
  try {
    return await fn()
  } finally {
    await release()
  }
}

export interface TrustContext {
  accounts: readonly Account[]
  jsonOf: (account: Account) => string
  home: string
  stateDir: string
}

export type CarryResult =
  | { status: 'no-root' }
  | { status: 'already' }
  | { status: 'none' }
  | { status: 'carried'; key: string; from: string; recordProblem?: boolean }
  | { status: 'skipped'; key: string; from: string; why: string }

export async function carryTrust(
  ctx: TrustContext,
  target: Account,
  cwd: string,
  opts: { now: Date; hooks?: WriteHooks },
): Promise<CarryResult> {
  const candidates = await trustCandidates(await trustRoot(cwd), ctx.home)
  if (!candidates.length) return { status: 'no-root' }
  const file = ctx.jsonOf(target)
  if (trustedKey(await readTrustKeys(file), candidates)) return { status: 'already' }
  let pick: { key: string; from: Account } | null = null
  const reads = new Map<string, TrustRead>()
  const others = ctx.accounts.filter(
    (a) => a.family === 'claude' && a.ref !== target.ref && ctx.jsonOf(a) !== file,
  )
  if (others.length) {
    // WHY: check the first peer (usually the main account) before reading all remaining .claude.json files in parallel.
    const firstFile = ctx.jsonOf(others[0]!)
    reads.set(firstFile, await readTrustKeys(firstFile))
    if (trustedKey(reads.get(firstFile)!, [candidates[0]!])) {
      pick = { key: candidates[0]!, from: others[0]! }
    } else {
      const restFiles = [
        ...new Set(
          others
            .slice(1)
            .map((a) => ctx.jsonOf(a))
            .filter((p) => !reads.has(p)),
        ),
      ]
      const restReads = await Promise.all(restFiles.map((p) => readTrustKeys(p)))
      for (let i = 0; i < restFiles.length; i++) reads.set(restFiles[i]!, restReads[i]!)
      for (const key of candidates) {
        for (const a of others) {
          if (trustedKey(reads.get(ctx.jsonOf(a))!, [key])) {
            pick = { key, from: a }
            break
          }
        }
        if (pick) break
      }
    }
  }
  if (!pick) return { status: 'none' }
  const { key, from } = pick
  let recorded = false
  const done = await withFileLock(ctx.stateDir, file, async () => {
    const real = await realFile(file).catch(() => null)
    if (!real) return { ok: false as const, why: `${file} cannot be read` }
    const now = await readTrustKeys(real)
    if (now.status !== 'ok')
      return { ok: false as const, why: now.status === 'missing' ? `${file} is not there` : now.why }
    if (trustedKey(now, [key])) return { ok: true as const, already: true as const }
    let dir: string | null
    try {
      dir = await carriedDir(ctx.stateDir, false)
    } catch {
      return { ok: false as const, why: "sideby's record folder is not safe to use" }
    }
    // WHY: a stale record goes before the write, or it could undo with an old `before` if the new one fails.
    if (dir) {
      const cleared = await rm(join(dir, carryName(file, key))).then(
        () => true,
        (err: NodeJS.ErrnoException) => err.code === 'ENOENT',
      )
      if (!cleared)
        return { ok: false as const, why: 'sideby could not clear its earlier record of this folder' }
    }
    const wrote = await writeTrust(real, key, opts.hooks)
    if (wrote.ok && !('already' in wrote))
      recorded = await recordCarry(ctx.stateDir, {
        version: 1,
        account: target.ref,
        file,
        real,
        key,
        before: wrote.before,
        from: from.ref,
        at: opts.now.toISOString(),
      })
        .then(() => true)
        .catch(() => false)
    return wrote
  })
  if (!done)
    return {
      status: 'skipped',
      key,
      from: from.ref,
      why: 'another sideby change of the file is still running',
    }
  if (!done.ok) return { status: 'skipped', key, from: from.ref, why: done.why }
  if ('already' in done) return { status: 'already' }
  return { status: 'carried', key, from: from.ref, ...(recorded ? {} : { recordProblem: true }) }
}

export function carryLine(r: CarryResult, target: string, show: (p: string) => string): string | null {
  if (r.status === 'carried')
    return `${target} now trusts ${show(r.key)}, as ${r.from} does (claude.carryTrust; undo: sideby trust undo)${r.recordProblem ? '; sideby could not record it, so undo will not find it' : ''}`
  if (r.status === 'skipped')
    return `${target} was not given ${r.from}'s trust of ${show(r.key)}: ${show(r.why)}. Claude Code will ask whether you trust this folder`
  return null
}

export interface TrustAccountState {
  ref: string
  trusts?: boolean
  problem?: string
  carryFrom?: string
}

export async function trustStates(
  ctx: TrustContext,
  cwd: string,
): Promise<{ root: TrustRoot; accounts: TrustAccountState[] }> {
  const root = await trustRoot(cwd)
  const candidates = await trustCandidates(root, ctx.home)
  const list = ctx.accounts.filter((a) => a.family === 'claude')
  const reads = await Promise.all(list.map((a) => readTrustKeys(ctx.jsonOf(a))))
  const trusts = reads.map((r) =>
    r.status === 'ok' && candidates.length ? Boolean(trustedKey(r, candidates)) : undefined,
  )
  const accounts = list.map((a, i): TrustAccountState => {
    const r = reads[i]!
    const own = trusts[i]
    let carryFrom: string | undefined
    for (const key of own === false ? candidates : []) {
      const j = list.findIndex(
        (b, k) => k !== i && ctx.jsonOf(b) !== ctx.jsonOf(a) && trustedKey(reads[k]!, [key]),
      )
      if (j >= 0) {
        carryFrom = list[j]!.ref
        break
      }
    }
    return {
      ref: a.ref,
      ...(own === undefined ? {} : { trusts: own }),
      ...(r.status === 'problem' ? { problem: r.why } : {}),
      ...(r.status === 'missing' ? { problem: `${ctx.jsonOf(a)} does not exist yet` } : {}),
      ...(carryFrom ? { carryFrom } : {}),
    }
  })
  return { root, accounts }
}

export type UndoStatus = 'undo' | 'undone' | 'changed' | 'gone' | 'blocked' | 'busy'

export interface UndoItem {
  id: string
  account: string
  key: string
  from: string
  at: string
  status: UndoStatus
  why?: string
}

async function undoOne(
  c: TrustCarry,
  apply: boolean,
  hooks: WriteHooks,
): Promise<{ status: UndoStatus; why?: string }> {
  const real = await realFile(c.file).catch(() => undefined)
  if (real === undefined) return { status: 'blocked', why: `${c.file} cannot be read` }
  if (real !== null && real !== c.real)
    return {
      status: 'blocked',
      why: `${c.file} now leads somewhere else than when sideby wrote it, so sideby left it alone`,
    }
  const read = await readNoFollow(c.real)
  if (!('text' in read))
    return read.status === 'missing' ? { status: 'gone' } : { status: 'blocked', why: read.why }
  const parsed = parseObject(read.text, c.real)
  if ('why' in parsed) return { status: 'blocked', why: parsed.why }
  const obj = parsed.obj
  const projects = obj.projects
  const entry = isObj(projects) ? projects[c.key] : undefined
  if (!isObj(projects) || !isObj(entry) || entry[TRUST_FIELD] !== true) return { status: 'changed' }
  if (!apply) return { status: 'undo' }
  let nextProjects: Json
  if (c.before === 'false') nextProjects = { ...projects, [c.key]: { ...entry, [TRUST_FIELD]: false } }
  else {
    const { [TRUST_FIELD]: _drop, ...rest } = entry
    if (c.before === 'no-entry' && !Object.keys(rest).length) {
      const { [c.key]: _gone, ...others } = projects
      nextProjects = others
    } else nextProjects = { ...projects, [c.key]: rest }
  }
  await hooks.afterRead?.()
  const wrote = await writeIfUnchanged(
    c.real,
    sha256(read.text),
    render({ ...obj, projects: nextProjects }, read.text),
    0o600,
  ).catch(() => null)
  if (wrote === null) return { status: 'blocked', why: `${c.file} could not be written` }
  return wrote
    ? { status: 'undone' }
    : { status: 'busy', why: `${c.file} changed while sideby was writing it` }
}

export async function undoCarries(
  stateDir: string,
  opts: {
    apply: boolean
    hooks?: WriteHooks
    only?: readonly { id: string; at: string }[]
  },
): Promise<UndoItem[]> {
  const out: UndoItem[] = []
  const idOf = (record: string) => basename(record).slice(0, 32)
  for (const c of await readCarries(stateDir)) {
    if (opts.only && !opts.only.some((o) => o.id === idOf(c.record) && o.at === c.at)) continue
    const r: { status: UndoStatus; why?: string } = c.parked
      ? {
          status: 'blocked',
          why: `an earlier undo stopped halfway, so sideby will not use this record again (${c.record}); check in Claude Code whether ${c.account} should still trust this folder`,
        }
      : opts.apply
        ? ((await withFileLock(stateDir, c.file, async () => {
            const now = await readCarry(c.record)
            if (!now || now.at !== c.at || now.before !== c.before || now.key !== c.key)
              return {
                status: 'busy' as const,
                why: 'sideby carried this trust again meanwhile; run `sideby trust undo` again',
              }
            // WHY: the record goes first: one left behind could later take back trust the user gave by hand.
            const parked = `${c.record}.undoing`
            try {
              await rename(c.record, parked)
            } catch {
              return {
                status: 'blocked' as const,
                why: `${dirname(c.record)} cannot be changed, so sideby left the trust as it is`,
              }
            }
            const res = await undoOne(c, true, opts.hooks ?? {})
            if (res.status === 'undone' || res.status === 'changed' || res.status === 'gone')
              await rm(parked, { force: true }).catch(() => {}) // a parked name is never used to undo
            else if (
              !(await rename(parked, c.record).then(
                () => true,
                () => false,
              ))
            )
              return {
                status: 'blocked' as const,
                why: `${res.why ?? 'the trust was not changed'}; sideby could not put its record back, so the next \`sideby trust undo\` lists it as stopped halfway`,
              }
            return res
          })) ?? {
            status: 'busy' as const,
            why: 'another sideby change of the file is still running',
          })
        : await undoOne(c, false, {})
    out.push({
      id: idOf(c.record),
      account: c.account,
      key: c.key,
      from: c.from,
      at: c.at,
      status: r.status,
      ...(r.why ? { why: r.why } : {}),
    })
  }
  return out
}

export interface TrustStatus {
  on: boolean
  carried: { account: string; key: string; from: string; at: string }[]
  dir?: string
  root?: { kind: TrustRoot['kind']; path?: string; why?: string }
  accounts?: TrustAccountState[]
}

export async function trustStatus(ctx: TrustContext, on: boolean, cwd?: string): Promise<TrustStatus> {
  const carried = (await readCarries(ctx.stateDir)).map(({ account, key, from, at }) => ({
    account,
    key,
    from,
    at,
  }))
  if (!on || cwd === undefined) return { on, carried }
  const { root, accounts } = await trustStates(ctx, cwd)
  return {
    on,
    carried,
    dir: root.folder,
    root: root.kind === 'unclear' ? { kind: root.kind, why: root.why } : { kind: root.kind, path: root.path },
    accounts,
  }
}
