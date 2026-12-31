// ADR-0012: only `autoCompactWindow` is ever read out of `settings.json` into an output, an error or the undo record.
// A symlinked file is written at its real target; the link is never created, replaced or retargeted.
import { rm, stat } from 'node:fs/promises'
import type { Account, ReadContext } from '../types.ts'
import {
  isObj,
  type Json,
  keyRecordPath,
  locate,
  readKeyRecord,
  readObject,
  render,
  writeKeyRecord,
} from './claude-settings-file.ts'
import { UserError } from './errors.ts'
import { fileHash, sha256, writeIfUnchanged } from './fs-safe.ts'
import { MAX_COMPACT_WINDOW, MIN_COMPACT_WINDOW } from './tuning.ts'

export const TUNE_KEY = 'autoCompactWindow'
export const MIN_WINDOW = MIN_COMPACT_WINDOW
export const MAX_WINDOW = MAX_COMPACT_WINDOW

export interface TuneApplyPlan {
  status: 'ready' | 'unchanged' | 'blocked'
  file: string
  link: boolean
  affected: string[]
  current: number | null
  next: number | null
  creates: boolean
  overrides: ModelOverride[]
  reason?: string
}

export interface ModelOverride {
  model: string
  value: number
}

export interface TuneUndoRecord {
  file: string
  previous: number | null
  applied: number | null
  created: boolean
  at: string
}

function checkValue(value: number | null): void {
  if (value === null) return
  if (!Number.isInteger(value) || value < MIN_WINDOW || value > MAX_WINDOW)
    throw new UserError(
      `${value} is not a usable size: give a whole number of tokens from ${MIN_WINDOW} to ${MAX_WINDOW}, for example 160000`,
      { code: 'bad-value' },
    )
}

function overridesOf(obj: Json): ModelOverride[] {
  const ms = obj.modelSettings
  if (!isObj(ms)) return []
  const out: ModelOverride[] = []
  for (const [model, entry] of Object.entries(ms)) {
    const v = isObj(entry) ? entry[TUNE_KEY] : undefined
    if (typeof v === 'number' && Number.isFinite(v)) out.push({ model, value: v })
  }
  return out
}

const RECORDS = 'tune'

const recordPath = (ctx: ReadContext, file: string) => keyRecordPath(ctx.stateDir, RECORDS, file)

async function readRecord(ctx: ReadContext, file: string): Promise<TuneUndoRecord | null> {
  const r = await readKeyRecord(ctx.stateDir, RECORDS, file)
  return r &&
    (r.applied === null || typeof r.applied === 'number') &&
    (r.previous === null || typeof r.previous === 'number')
    ? (r as unknown as TuneUndoRecord)
    : null
}

export async function planTuneApply(
  account: Account,
  value: number | null,
  accounts: readonly Account[],
): Promise<TuneApplyPlan> {
  checkValue(value)
  const where = await locate(account)
  const base = {
    file: where.file,
    link: where.link,
    affected: [account.ref],
    current: null,
    next: value,
    creates: false,
    overrides: [] as ModelOverride[],
  }
  if (where.broken)
    return {
      ...base,
      status: 'blocked',
      reason: 'settings.json is a link to a file that does not exist; fix the link first',
    }
  if (!where.exists)
    return { ...base, status: value === null ? 'unchanged' : 'ready', creates: value !== null }
  const read = await readObject(where.file)
  if ('error' in read)
    return {
      ...base,
      status: 'blocked',
      reason: `settings.json cannot be changed safely: ${read.error}. Fix or move the file, then try again`,
    }
  const have = read.obj[TUNE_KEY]
  const current = typeof have === 'number' && Number.isFinite(have) ? have : null
  const affected = [account.ref]
  for (const other of accounts) {
    if (other.ref === account.ref) continue
    const loc = await locate(other)
    if (loc.exists && loc.file === where.file) affected.push(other.ref)
  }
  return {
    ...base,
    affected,
    current,
    overrides: overridesOf(read.obj),
    status: current === value ? 'unchanged' : 'ready',
  }
}

export interface TuneChange {
  ok: boolean
  message: string
  plan: TuneApplyPlan
}

export async function applyTune(
  account: Account,
  value: number | null,
  accounts: readonly Account[],
  ctx: ReadContext,
): Promise<TuneChange> {
  const plan = await planTuneApply(account, value, accounts)
  if (plan.status === 'blocked') return { ok: false, plan, message: plan.reason ?? 'blocked' }
  if (plan.status === 'unchanged')
    return { ok: true, plan, message: 'It is already set to that value; nothing changed.' }
  let before: string | null = null
  let obj: Json = {}
  let mode = 0o600
  if (!plan.creates) {
    const read = await readObject(plan.file)
    if ('error' in read) return { ok: false, plan, message: `settings.json changed: ${read.error}` }
    before = read.text
    obj = read.obj
    mode = (await stat(plan.file)).mode & 0o777
  }
  const have = typeof obj[TUNE_KEY] === 'number' ? (obj[TUNE_KEY] as number) : null
  const earlier = await readRecord(ctx, plan.file)
  const chained = earlier !== null && (earlier.applied ?? null) === have
  const previous = chained ? earlier.previous : have
  const changed: Json = { ...obj }
  if (value === null) delete changed[TUNE_KEY]
  else changed[TUNE_KEY] = value
  const next = render(changed, before ?? '')
  const wrote = await writeIfUnchanged(plan.file, before === null ? null : sha256(before), next, mode)
  if (!wrote)
    return {
      ok: false,
      plan,
      message: 'settings.json changed while sideby was writing, so nothing was changed. Try again.',
    }
  const record: TuneUndoRecord = {
    file: plan.file,
    previous,
    applied: value,
    created: chained ? earlier.created : plan.creates,
    at: new Date().toISOString(),
  }
  await writeKeyRecord(ctx.stateDir, RECORDS, plan.file, record)
  return {
    ok: true,
    plan,
    message: 'Done. New sessions use it; sessions already running keep the old value.',
  }
}

export async function tuneUndoInfo(account: Account, ctx: ReadContext): Promise<TuneUndoRecord | null> {
  const where = await locate(account)
  if (!where.exists) return null
  const record = await readRecord(ctx, where.file)
  if (!record) return null
  const read = await readObject(where.file)
  if ('error' in read || (read.obj[TUNE_KEY] ?? null) !== record.applied) return null
  return record
}

export async function undoTune(
  account: Account,
  ctx: ReadContext,
): Promise<{ ok: boolean; message: string }> {
  const where = await locate(account)
  const record = where.exists ? await readRecord(ctx, where.file) : null
  if (!record) return { ok: false, message: 'There is nothing from sideby to undo for this account.' }
  const read = await readObject(where.file)
  if ('error' in read) return { ok: false, message: `settings.json cannot be changed safely: ${read.error}.` }
  if ((read.obj[TUNE_KEY] ?? null) !== record.applied)
    return { ok: false, message: 'The setting was changed after sideby set it, so it was left alone.' }
  const obj: Json = { ...read.obj }
  if (record.previous === null) delete obj[TUNE_KEY]
  else obj[TUNE_KEY] = record.previous
  if (record.created && Object.keys(obj).length === 0) {
    if ((await fileHash(where.file)) !== sha256(read.text))
      return {
        ok: false,
        message: 'settings.json changed while sideby was working, so nothing was changed. Try again.',
      }
    await rm(where.file, { force: true })
  } else {
    const mode = (await stat(where.file)).mode & 0o777
    const wrote = await writeIfUnchanged(where.file, sha256(read.text), render(obj, read.text), mode)
    if (!wrote)
      return {
        ok: false,
        message: 'settings.json changed while sideby was writing, so nothing was changed. Try again.',
      }
  }
  await rm(recordPath(ctx, where.file), { force: true })
  return { ok: true, message: 'Undone. New sessions go back to the previous setting.' }
}

export async function settingsFileOf(account: Account): Promise<string> {
  return (await locate(account)).file
}

export async function readTuneSettings(
  account: Account,
): Promise<{ current: number | null; overrides: ModelOverride[] }> {
  const where = await locate(account)
  if (!where.exists) return { current: null, overrides: [] }
  const read = await readObject(where.file)
  if ('error' in read) return { current: null, overrides: [] }
  const v = read.obj[TUNE_KEY]
  return {
    current: typeof v === 'number' && Number.isFinite(v) ? v : null,
    overrides: overridesOf(read.obj),
  }
}
