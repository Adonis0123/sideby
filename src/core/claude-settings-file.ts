import { mkdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Account } from '../types.ts'
import { lstatOrNull, realpathOrNull, sha256, writeFileAtomic, writeIfUnchanged } from './fs-safe.ts'
import { isPlainObject } from './leaf-util.ts'
import { takeFileLock } from './lock.ts'

const MAX_BYTES = 5_000_000

export type Json = Record<string, unknown>

export const isObj = isPlainObject as (v: unknown) => v is Json

export function detectIndent(text: string): string | number {
  const m = /^([ \t]+)"/m.exec(text)
  if (!m) return 2
  const lead = m[1] as string
  return lead.startsWith('\t') ? '\t' : lead.length
}

export function render(obj: Json, original: string): string {
  const out = JSON.stringify(obj, null, detectIndent(original))
  return original.endsWith('\n') || original === '' ? `${out}\n` : out
}

export async function readObject(file: string): Promise<{ text: string; obj: Json } | { error: string }> {
  const st = await stat(file).catch(() => null)
  if (!st?.isFile()) return { error: 'it is not a regular file' }
  if (st.size > MAX_BYTES) return { error: 'it is too large to be a settings file' }
  const text = await readFile(file, 'utf8')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { error: 'it is not valid JSON' }
  }
  if (!isObj(parsed)) return { error: 'it is not a JSON object' }
  return { text, obj: parsed }
}

export async function locate(
  account: Account,
): Promise<{ file: string; link: boolean; exists: boolean; broken?: boolean }> {
  const path = join(account.dir, 'settings.json')
  const lst = await lstatOrNull(path)
  if (!lst) {
    const dir = (await realpathOrNull(account.dir)) ?? account.dir
    return { file: join(dir, 'settings.json'), link: false, exists: false }
  }
  const real = await realpathOrNull(path)
  if (!lst.isSymbolicLink()) return { file: real ?? path, link: false, exists: true }
  return real
    ? { file: real, link: true, exists: true }
    : { file: path, link: true, exists: false, broken: true }
}

export async function settingsFileGroups(
  accounts: readonly Account[],
): Promise<{ file: string; accounts: string[]; where: Awaited<ReturnType<typeof locate>> }[]> {
  const byFile = new Map<
    string,
    { file: string; accounts: string[]; where: Awaited<ReturnType<typeof locate>> }
  >()
  for (const account of accounts) {
    if (account.family !== 'claude') continue
    const where = await locate(account)
    const have = byFile.get(where.file)
    if (have) have.accounts.push(account.ref)
    else byFile.set(where.file, { file: where.file, accounts: [account.ref], where })
  }
  return [...byFile.values()]
}

export async function writeSettingsKey(
  file: string,
  change: (obj: Json) => Json,
  expect: (obj: Json) => string | null,
): Promise<string | null> {
  const read = await readObject(file)
  if ('error' in read) return `settings.json cannot be changed safely: ${read.error}.`
  const refused = expect(read.obj)
  if (refused) return refused
  const mode = (await stat(file)).mode & 0o777
  const wrote = await writeIfUnchanged(
    file,
    sha256(read.text),
    render(change({ ...read.obj }), read.text),
    mode,
  )
  return wrote ? null : 'settings.json changed while sideby was writing, so nothing was changed. Try again.'
}

export const settingsLockWait = { timeoutMs: 10_000, pollMs: 50 }

export const SETTINGS_BUSY =
  'Another sideby change of this settings file is still running, so nothing was changed. Try again in a moment.'

export async function lockedSettingsChange(
  stateDir: string,
  file: string,
  fn: () => Promise<string | null>,
): Promise<string | null> {
  const dir = join(stateDir, 'settings-locks')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const release = await takeFileLock(join(dir, `${sha256(file).slice(0, 16)}.lock`), {
    staleMs: 15_000,
    beatMs: 3_000,
    wait: { ...settingsLockWait },
  })
  if (!release) return SETTINGS_BUSY
  try {
    return await fn()
  } finally {
    await release()
  }
}

export const keyRecordPath = (stateDir: string, dir: string, file: string): string =>
  join(stateDir, dir, `${sha256(file).slice(0, 16)}.json`)

export async function writeKeyRecord(
  stateDir: string,
  dir: string,
  file: string,
  record: object,
): Promise<void> {
  await mkdir(join(stateDir, dir), { recursive: true })
  await writeFileAtomic(keyRecordPath(stateDir, dir, file), `${JSON.stringify(record, null, 2)}\n`, 0o600)
}

export async function readKeyRecord(stateDir: string, dir: string, file: string): Promise<Json | null> {
  try {
    const r: unknown = JSON.parse(await readFile(keyRecordPath(stateDir, dir, file), 'utf8'))
    return isObj(r) && r.file === file ? r : null
  } catch {
    return null
  }
}

export interface KeyUndo {
  file: string
  hadKey: boolean
  previous?: unknown
  wrote: unknown
  at: string
}

export interface KeyResult {
  file: string
  accounts: string[]
  ok: boolean
  message: string
}

/** WHY: `legacyWrote` is the value a record from before `wrote` was kept stands for. */
export function settingsKey(key: string, records: string, opts: { legacyWrote?: unknown } = {}) {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const readRecord = async (stateDir: string, file: string): Promise<KeyUndo | null> => {
    const r = await readKeyRecord(stateDir, records, file)
    if (!r) return null
    const wrote = 'wrote' in r ? r.wrote : opts.legacyWrote
    if (wrote === undefined) return null
    const hadKey = typeof r.hadKey === 'boolean' ? r.hadKey : r.previous !== null && r.previous !== undefined
    return { file, hadKey, ...(hadKey ? { previous: r.previous } : {}), wrote, at: String(r.at ?? '') }
  }
  return {
    key,
    async undoable(stateDir: string, file: string, obj: Json): Promise<boolean> {
      const record = await readRecord(stateDir, file)
      return record !== null && same(obj[key], record.wrote)
    },
    async set(
      stateDir: string,
      groups: readonly { file: string; accounts: string[] }[],
      to: unknown,
      expect: (current: unknown) => string | null,
      done: string,
    ): Promise<KeyResult[]> {
      const results: KeyResult[] = []
      for (const g of groups) {
        const failed = await lockedSettingsChange(stateDir, g.file, async () => {
          let before: Pick<KeyUndo, 'hadKey' | 'previous'> = { hadKey: false }
          const failed = await writeSettingsKey(
            g.file,
            (obj) => {
              before = key in obj ? { hadKey: true, previous: obj[key] } : { hadKey: false }
              obj[key] = to
              return obj
            },
            (obj) => expect(obj[key]),
          )
          if (!failed) {
            const record: KeyUndo = { file: g.file, ...before, wrote: to, at: new Date().toISOString() }
            await writeKeyRecord(stateDir, records, g.file, record)
          }
          return failed
        })
        results.push({ file: g.file, accounts: g.accounts, ok: !failed, message: failed ?? done })
      }
      return results
    },
    async undo(
      stateDir: string,
      groups: readonly { file: string; accounts: string[] }[],
    ): Promise<KeyResult[]> {
      const results: KeyResult[] = []
      for (const g of groups) {
        let found = false
        const failed = await lockedSettingsChange(stateDir, g.file, async () => {
          const record = await readRecord(stateDir, g.file)
          if (!record) return null
          found = true
          const failed = await writeSettingsKey(
            g.file,
            (obj) => {
              if (record.hadKey) obj[key] = record.previous
              else delete obj[key]
              return obj
            },
            (obj) =>
              same(obj[key], record.wrote)
                ? null
                : 'The setting was changed after sideby set it, so it was left alone.',
          )
          if (!failed) await rm(keyRecordPath(stateDir, records, g.file), { force: true })
          return failed
        })
        if (!found && !failed) continue
        results.push({ file: g.file, accounts: g.accounts, ok: !failed, message: failed ?? 'Put back.' })
      }
      return results
    },
  }
}

export type SettingsProblem = 'no-settings' | 'broken-link' | 'unsafe'

const NO_SETTINGS =
  'this account has no settings.json; run `sideby doctor --fix` so it shares the main one, then try again'

export async function readSettingsGroups(
  accounts: readonly Account[],
): Promise<
  (
    | { file: string; accounts: string[]; obj: Json }
    | { file: string; accounts: string[]; why: SettingsProblem; reason: string }
  )[]
> {
  const out = []
  for (const { file, accounts: refs, where } of await settingsFileGroups(accounts)) {
    if (where.broken)
      out.push({
        file,
        accounts: refs,
        why: 'broken-link' as const,
        reason:
          'settings.json is a link to a file that does not exist; run `sideby doctor` to see how to fix it',
      })
    else if (!where.exists)
      out.push({ file, accounts: refs, why: 'no-settings' as const, reason: NO_SETTINGS })
    else {
      const read = await readObject(where.file)
      out.push(
        'error' in read
          ? {
              file,
              accounts: refs,
              why: 'unsafe' as const,
              reason: `settings.json cannot be changed safely: ${read.error}. Fix or move the file, then try again`,
            }
          : { file, accounts: refs, obj: read.obj },
      )
    }
  }
  return out
}
