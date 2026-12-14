// Pending Decisions (spec §3.37, ADR-0058): questions the model was not allowed to ask, permission requests nobody was
// there to answer, and actions it left undone, while Unattended Mode was on. One file each under `<state>/unattended/pending/` (folder 700, files 600), so writes
// from several sessions never meet. Kept until the user marks one done, deleted 30 days after that. A leaf module
// (Node built-ins, core/fs-safe.ts and the leaf
// core/pending-summary.ts and core/pending-urgent.ts): `unattended-hook` writes here.
//
// Both folders must be real folders of the user that nobody else can write to (`ownedFolder`); when one is not, nothing
// is read from or written there. Files are read without following a link.
import { randomBytes } from 'node:crypto'
import { lstat, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ownedFolder, readSmallFile, writeFileAtomic } from './fs-safe.ts'
import { type PendingSummaryItem, patchPendingSummary } from './pending-summary.ts'
import { urgentCategory } from './pending-urgent.ts'

export interface PendingDecision {
  id: string
  /** When it was kept (ISO). */
  at: string
  /**
   * question: a question the Host's ask tool was not allowed to show; permission: a permission request Claude Code
   * would have shown, refused; deferred: `sideby unattended defer`.
   */
  kind: PendingKind
  family: string
  /** The Account the session ran as (`SIDEBY_ACCOUNT`). */
  account?: string
  sessionId?: string
  cwd?: string
  /** The subagent that made the request, when a subagent did (Claude's `agent_id` and `agent_type`). */
  agentId?: string
  agentType?: string
  /** The question and its options, the tool and what it was to do, or the deferred text; at most 4000 characters. */
  text: string
  /**
   * Minutes the question or confirmation was on screen with nobody answering before the session went on without an
   * answer (Answer Wait, ADR-0077). Absent when it was never shown.
   */
  waited?: number
  /** When the user marked it done (ISO). */
  doneAt?: string
  /**
   * When the user looked at it as an urgent one and said so (ISO, ADR-0125): it stays open, and no longer counts in
   * the urgent badge.
   */
  seenAt?: string
  /**
   * The open Pending Decision of the same session kept within the 15 minutes before this one (ADR-0126): what a
   * `sideby unattended defer` was most likely about. Display only; the other record is never changed.
   */
  attachTo?: string
}

export type PendingKind = 'question' | 'permission' | 'deferred'
export const PENDING_KINDS: readonly PendingKind[] = ['question', 'permission', 'deferred']

export type PendingInput = Omit<PendingDecision, 'id' | 'at' | 'doneAt' | 'seenAt'>

/** ADR-0126: how close in time two records of one session are to count as one matter (attachTo and cards). */
export const PENDING_CARD_MS = 15 * 60 * 1000

export const PENDING_TEXT_MAX = 4000
const KEEP_DONE_MS = 30 * 24 * 60 * 60 * 1000
const ID = /^[a-z0-9]{6,16}-[0-9a-f]{6}$/
const FIELD = /^[\x20-\x7e]{1,256}$/

export const pendingDir = (stateDir: string): string => join(stateDir, 'unattended', 'pending')

const PARTS = ['unattended', 'pending'] as const

/** The pending folder, made (mode 700) when missing; throws `UnsafeFolderError` when a level is not safe to use. */
async function ensureDir(stateDir: string): Promise<string> {
  return (await ownedFolder(stateDir, PARTS, { create: true, private: true }))!
}

/** The pending folder when it exists and is safe to read; null otherwise. */
async function existingDir(stateDir: string): Promise<string | null> {
  return ownedFolder(stateDir, PARTS, { create: false }).catch(() => null)
}

/** At most `PENDING_TEXT_MAX` characters (whole characters, never half of one), ending in `…` when cut. */
export function clipPendingText(text: string): string {
  const trimmed = text.trim()
  // WHY: UTF-16 code unit length is always >= code point count, so short strings skip allocating a char array.
  if (trimmed.length <= PENDING_TEXT_MAX) return trimmed
  const chars = [...trimmed]
  return chars.length <= PENDING_TEXT_MAX ? trimmed : `${chars.slice(0, PENDING_TEXT_MAX - 1).join('')}…`
}

function parse(value: unknown): PendingDecision | undefined {
  if (!value || typeof value !== 'object') return undefined
  const v = value as Record<string, unknown>
  if (typeof v.id !== 'string' || !ID.test(v.id)) return undefined
  if (typeof v.at !== 'string' || !Number.isFinite(Date.parse(v.at))) return undefined
  if (!PENDING_KINDS.includes(v.kind as PendingKind)) return undefined
  if (typeof v.family !== 'string' || !FIELD.test(v.family) || typeof v.text !== 'string') return undefined
  const opt = (k: 'account' | 'sessionId' | 'cwd' | 'agentId' | 'agentType') =>
    typeof v[k] === 'string' && v[k] ? { [k]: (v[k] as string).slice(0, 4096) } : {}
  const done =
    typeof v.doneAt === 'string' && Number.isFinite(Date.parse(v.doneAt)) ? { doneAt: v.doneAt } : {}
  const seen =
    typeof v.seenAt === 'string' && Number.isFinite(Date.parse(v.seenAt)) ? { seenAt: v.seenAt } : {}
  const waited = validWaited(v.waited) ? { waited: v.waited } : {}
  const attach = typeof v.attachTo === 'string' && ID.test(v.attachTo) ? { attachTo: v.attachTo } : {}
  return {
    id: v.id,
    at: v.at,
    kind: v.kind as PendingKind,
    family: v.family,
    ...opt('account'),
    ...opt('sessionId'),
    ...opt('cwd'),
    ...opt('agentId'),
    ...opt('agentType'),
    text: clipPendingText(v.text),
    ...waited,
    ...done,
    ...seen,
    ...attach,
  }
}

// WHY: memoize parsed Pending Decision files by (ino, size, mtimeMs) so repeated Panel/CLI polls avoid re-reading and
// re-parsing hundreds of unchanged JSON files while preserving symlink/size checks via lstat + readSmallFile.
const PENDING_MEMO_MAX = 1024
const READ_CONCURRENCY = 32
const pendingMemo = new Map<string, { sig: string; value: PendingDecision | undefined }>()

async function readOne(file: string): Promise<PendingDecision | undefined> {
  const st = await lstat(file).catch(() => null)
  if (!st || st.isSymbolicLink() || !st.isFile() || st.size > 64 * 1024) {
    pendingMemo.delete(file)
    return undefined
  }
  const sig = `${st.ino}:${st.size}:${st.mtimeMs}`
  const hit = pendingMemo.get(file)
  if (hit?.sig === sig) return hit.value
  const text = await readSmallFile(file, 64 * 1024)
  let value: PendingDecision | undefined
  if (text !== undefined) {
    try {
      value = parse(JSON.parse(text))
    } catch {
      value = undefined
    }
  }
  if (pendingMemo.size >= PENDING_MEMO_MAX) pendingMemo.delete(pendingMemo.keys().next().value!)
  pendingMemo.set(file, { sig, value })
  return value
}

// WHY: bounded parallel reads prevent 500-file sequential latency while avoiding EMFILE on very large directories.
async function mapBounded<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i]!)
    }
  })
  await Promise.all(workers)
  return out
}

/** False when the folder is there but cannot be listed (ADR-0125: an unreadable folder is not an empty one). */
export async function canListPendingDecisions(stateDir: string): Promise<boolean> {
  const dir = await existingDir(stateDir)
  if (!dir) return true
  return readdir(dir).then(
    () => true,
    () => false,
  )
}

async function readAll(stateDir: string): Promise<PendingDecision[]> {
  const dir = await existingDir(stateDir)
  if (!dir) return []
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return []
  }
  const ids = names
    .filter((n) => n.endsWith('.json'))
    .map((n) => n.slice(0, -5))
    .filter((id) => ID.test(id))
  const read = await mapBounded(ids, READ_CONCURRENCY, (id) => readOne(join(dir, `${id}.json`)))
  // WHY: a write goes to the file its id names, so a file holding another id (a restored copy) would overwrite that one.
  return read
    .filter((d, i): d is PendingDecision => d !== undefined && d.id === ids[i])
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id))
}

const validWaited = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7 * 24 * 60

const fileOf = (stateDir: string, id: string) => join(pendingDir(stateDir), `${id}.json`)

/**
 * Keeps one Pending Decision and returns it. With `dedupe`, an open one of the same kind, session and text (and both
 * having waited on screen, or neither) is returned instead of a second copy (a model that asks the same question twice
 * leaves one).
 */
export async function addPendingDecision(
  stateDir: string,
  input: PendingInput,
  at: Date = new Date(),
  opts: { dedupe?: boolean } = {},
): Promise<PendingDecision> {
  const text = clipPendingText(input.text)
  if (opts.dedupe) {
    const same = (await readAll(stateDir)).find(
      (d) =>
        !d.doneAt &&
        d.kind === input.kind &&
        d.sessionId === input.sessionId &&
        d.text === text &&
        // One refused at once and one that went on after a wait are two things the user should see.
        Boolean(d.waited) === Boolean(input.waited),
    )
    if (same) return same
  }
  const dir = await ensureDir(stateDir)
  const decision: PendingDecision = {
    id: `${at.getTime().toString(36)}-${randomBytes(3).toString('hex')}`,
    at: at.toISOString(),
    kind: input.kind,
    family: input.family,
    ...(input.account ? { account: input.account } : {}),
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    ...(input.cwd ? { cwd: input.cwd } : {}),
    ...(input.agentId ? { agentId: input.agentId } : {}),
    ...(input.agentType ? { agentType: input.agentType } : {}),
    text,
    ...(validWaited(input.waited) ? { waited: input.waited } : {}),
    ...(input.attachTo && ID.test(input.attachTo) ? { attachTo: input.attachTo } : {}),
  }
  const file = join(dir, `${decision.id}.json`)
  await writeFileAtomic(file, `${JSON.stringify(decision)}\n`, 0o600)
  pendingMemo.delete(file)
  // Just kept, so nothing was typed in its session since: urgent when the rules say so (ADR-0125).
  const category = urgentCategory(decision)
  await patchPendingSummary(stateDir, (s) => ({
    open: s.open + 1,
    items: category ? [...s.items, { id: decision.id, category, seen: false }] : s.items,
  }))
  return decision
}

/**
 * The id a new record of `sessionId` attaches to (ADR-0126): the newest open one of the same Family and session kept
 * within the last 15 minutes, or undefined. No session, nothing.
 */
export function attachTarget(
  decisions: readonly PendingDecision[],
  where: { family: string; sessionId?: string },
  now: Date,
): string | undefined {
  if (!where.sessionId) return undefined
  const t = now.getTime()
  let best: PendingDecision | undefined
  for (const d of decisions) {
    if (d.doneAt || d.family !== where.family || d.sessionId !== where.sessionId) continue
    const at = Date.parse(d.at)
    if (at > t || t - at > PENDING_CARD_MS) continue
    if (!best || at > Date.parse(best.at) || (at === Date.parse(best.at) && d.id > best.id)) best = d
  }
  return best?.id
}

/**
 * Cards (ADR-0126), display only: open records of one session, each kept within 15 minutes of the one before it, or
 * linked by `attachTo`, belong together. Returns each record's card, the id of the card's first record, for cards of
 * two or more; a record alone, a done one, and one with no session are left out. Times are compared as instants, so a
 * chain goes on across midnight.
 */
export function pendingCards(decisions: readonly PendingDecision[]): Map<string, string> {
  const open = decisions
    .filter((d) => !d.doneAt)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id))
  const parent = new Map<string, string>(open.map((d) => [d.id, d.id]))
  const pos = new Map<string, number>(open.map((d, i) => [d.id, i]))
  const root = (id: string): string => {
    let r = id
    while (parent.get(r) !== r) r = parent.get(r)!
    parent.set(id, r)
    return r
  }
  // WHY: the root is always the earlier record (`open` is in time order), so the card id is the card's first record.
  const join = (earlier: string, later: string) => {
    const [x, y] = [root(earlier), root(later)]
    if (x === y) return
    if (pos.get(x)! <= pos.get(y)!) parent.set(y, x)
    else parent.set(x, y)
  }
  const last = new Map<string, PendingDecision>()
  for (const d of open) {
    if (!d.sessionId) continue
    const key = `${d.family}\0${d.sessionId}`
    const prev = last.get(key)
    if (prev && Date.parse(d.at) - Date.parse(prev.at) <= PENDING_CARD_MS) join(prev.id, d.id)
    last.set(key, d)
  }
  const byId = new Map(open.map((d) => [d.id, d]))
  for (const d of open) {
    const to = d.attachTo ? byId.get(d.attachTo) : undefined
    if (to && d.sessionId && to.sessionId === d.sessionId && to.family === d.family) join(to.id, d.id)
  }
  const size = new Map<string, number>()
  for (const d of open) size.set(root(d.id), (size.get(root(d.id)) ?? 0) + 1)
  const out = new Map<string, string>()
  for (const d of open) if ((size.get(root(d.id)) ?? 0) > 1) out.set(d.id, root(d.id))
  return out
}

/**
 * `sideby unattended defer` (ADR-0126): keeps its own record as before, naming in `attachTo` the open record of the
 * same session it most likely belongs to. Best effort and without a lock: a record kept at the same moment may be
 * missed, and no other record is changed.
 */
export async function deferPendingDecision(
  stateDir: string,
  input: PendingInput,
  at: Date = new Date(),
): Promise<PendingDecision> {
  const target = input.sessionId
    ? attachTarget(await readAll(stateDir).catch(() => []), input, at)
    : undefined
  return addPendingDecision(stateDir, { ...input, ...(target ? { attachTo: target } : {}) }, at)
}

/**
 * Takes back a Pending Decision the caller has just kept, when what it was about ended while it was being kept (Answer
 * Wait: a person answered meanwhile). Only that exact one: the id it got back, still open and kept at `at`; an older
 * one the dedupe returned is left alone. Best effort.
 */
export async function withdrawPendingDecision(
  stateDir: string,
  kept: PendingDecision,
  at: Date,
): Promise<void> {
  if (kept.at !== at.toISOString() || kept.doneAt) return
  const dir = await existingDir(stateDir)
  if (!dir || !ID.test(kept.id)) return
  // WHY: ADR-0094 never remove a Pending Decision if another process already marked it done meanwhile.
  const file = join(dir, `${kept.id}.json`)
  const current = await readOne(file)
  if (!current || current.at !== at.toISOString() || current.doneAt !== undefined) return
  const removed = await rm(file, { force: true }).then(
    () => true,
    () => false,
  )
  pendingMemo.delete(file)
  if (!removed) return
  await patchPendingSummary(stateDir, (s) => ({
    open: s.open - 1,
    items: s.items.filter((i) => i.id !== kept.id),
  }))
}

/**
 * Bounded open Pending Decision counter (`ADR-0094`) for the fast Menu Bar snapshot: never creates directories,
 * never prunes old records, and caps disk reads at `maxScan` valid entries.
 */
export async function countOpenPendingDecisions(
  stateDir: string,
  maxScan = 500,
): Promise<{ count: number; partial: boolean }> {
  const dir = await existingDir(stateDir)
  if (!dir) return { count: 0, partial: false }
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return { count: 0, partial: false }
  }
  const allIds = names
    .filter((n) => n.endsWith('.json'))
    .map((n) => n.slice(0, -5))
    .filter((id) => ID.test(id))
  const partial = allIds.length > maxScan
  const ids = allIds.slice(0, maxScan)
  // WHY: bounded parallel reads cut menu bar open-decision counting from hundreds of sequential I/O stalls to one burst.
  const read = await mapBounded(ids, READ_CONCURRENCY, (id) => readOne(join(dir, `${id}.json`)))
  let count = 0
  for (const d of read) if (d && !d.doneAt) count++
  return { count, partial }
}

/**
 * The Pending Decisions, oldest first: open ones, or with `all` the done ones too. Deletes the files of those done
 * more than 30 days ago.
 */
export async function listPendingDecisions(
  stateDir: string,
  /** `prune: false` only reads (a read-only Panel): old done ones are left out but not deleted. */
  opts: { all?: boolean; now?: Date; prune?: boolean } = {},
): Promise<PendingDecision[]> {
  const now = (opts.now ?? new Date()).getTime()
  const out: PendingDecision[] = []
  for (const d of await readAll(stateDir)) {
    if (d.doneAt && now - Date.parse(d.doneAt) > KEEP_DONE_MS) {
      if (opts.prune !== false) {
        const p = fileOf(stateDir, d.id)
        await rm(p, { force: true }).catch(() => {})
        pendingMemo.delete(p)
      }
      continue
    }
    if (opts.all || !d.doneAt) out.push(d)
  }
  return out
}

/** Opens a Pending Decision marked done again (the Panel's Undo after "Done"); throws when there is no such id. */
export async function reopenPendingDecision(stateDir: string, id: string): Promise<PendingDecision> {
  const d = (await readAll(stateDir)).find((x) => x.id === id)
  if (!d)
    throw new Error(`no Pending Decision has the id "${id}"; \`sideby unattended pending --all\` lists them`)
  if (!d.doneAt) return d
  const { doneAt: _, ...open } = d
  await ensureDir(stateDir)
  const file = fileOf(stateDir, d.id)
  await writeFileAtomic(file, `${JSON.stringify(open)}\n`, 0o600)
  pendingMemo.delete(file)
  await patchPendingSummary(stateDir, (s) => ({
    open: s.open + 1,
    items: [...s.items, ...urgentItems([open])],
  }))
  return open
}

/** ADR-0125: the summary items of decisions opened again; a reply in their session is noticed by the next full write. */
function urgentItems(ds: readonly PendingDecision[]): PendingSummaryItem[] {
  const out: PendingSummaryItem[] = []
  for (const d of ds) {
    const category = urgentCategory(d)
    if (category) out.push({ id: d.id, category, seen: Boolean(d.seenAt) })
  }
  return out
}

/**
 * Opens Pending Decisions marked done again, reading the folder once (the Panel's Undo after a bulk "Done", and
 * `sideby unattended pending reopen`). Ids no Pending Decision has, and ones that are open already, are left out:
 * it returns only the ones it opened. When none of the ids is there it throws.
 */
export async function reopenPendingDecisions(
  stateDir: string,
  ids: readonly string[],
): Promise<PendingDecision[]> {
  const want = new Set(ids)
  const found = (await readAll(stateDir)).filter((d) => want.has(d.id))
  if (!found.length)
    throw new Error(
      `no Pending Decision has the id "${ids[0] ?? ''}"; \`sideby unattended pending --all\` lists them`,
    )
  const out: PendingDecision[] = []
  for (const d of found) {
    if (!d.doneAt) continue
    const { doneAt: _, ...open } = d
    await ensureDir(stateDir)
    const file = fileOf(stateDir, d.id)
    await writeFileAtomic(file, `${JSON.stringify(open)}\n`, 0o600)
    pendingMemo.delete(file)
    out.push(open)
  }
  if (out.length)
    await patchPendingSummary(stateDir, (s) => ({
      open: s.open + out.length,
      items: [...s.items, ...urgentItems(out)],
    }))
  return out
}

/** The open Pending Decision an id names: the whole id, or a start of it that only one has. */
export async function findPendingDecision(
  stateDir: string,
  id: string,
): Promise<PendingDecision | undefined> {
  const all = await readAll(stateDir)
  const exact = all.find((d) => d.id === id)
  if (exact) return exact
  const starts = all.filter((d) => id.length >= 4 && d.id.startsWith(id))
  return starts.length === 1 ? starts[0] : undefined
}

/**
 * Marks Pending Decisions done: one by id (or a unique start of it), every open one with `'all'`, or a list of whole
 * ids read in one go (ADR-0078; ids no Pending Decision has, and ones done already, are left out, so a list returns
 * only the ones this call marked). An id, or a list, that names no Pending Decision throws an Error whose message
 * says how to list them.
 */
export async function markPendingDone(
  stateDir: string,
  id: string | 'all' | readonly string[],
  at: Date = new Date(),
): Promise<PendingDecision[]> {
  const many = typeof id !== 'string'
  const listed = new Set(many ? id : [])
  const targets =
    id === 'all'
      ? (await readAll(stateDir)).filter((d) => !d.doneAt)
      : many
        ? (await readAll(stateDir)).filter((d) => listed.has(d.id))
        : [await findPendingDecision(stateDir, id)].filter((d): d is PendingDecision => d !== undefined)
  if (id !== 'all' && !targets.length && (!many || id.length))
    throw new Error(
      `no Pending Decision has the id "${many ? (id[0] ?? '') : id}"; \`sideby unattended pending --all\` lists them`,
    )
  if (targets.length) await ensureDir(stateDir)
  const out: PendingDecision[] = []
  for (const d of targets) {
    // Only the ones this call marks: one done already (elsewhere, a moment ago) is left out, so an Undo never opens it.
    if (d.doneAt) continue
    const done = { ...d, doneAt: at.toISOString() }
    const file = fileOf(stateDir, d.id)
    await writeFileAtomic(file, `${JSON.stringify(done)}\n`, 0o600)
    pendingMemo.delete(file)
    out.push(done)
  }
  if (out.length) {
    const gone = new Set(out.map((d) => d.id))
    await patchPendingSummary(stateDir, (s) => ({
      open: s.open - out.length,
      items: s.items.filter((i) => !gone.has(i.id)),
    }))
  }
  return out
}

/**
 * Marks open Pending Decisions seen (ADR-0125), or with `seen: false` not seen again (the Panel's Undo), reading the
 * folder once. A seen one stays open: only the urgent badge stops counting it. Ids no open Pending Decision has, and
 * ones already as asked, are left out, so it returns only the ones it changed; when none of the ids is there it
 * throws.
 */
export async function markPendingSeen(
  stateDir: string,
  ids: readonly string[],
  seen: boolean,
  at: Date = new Date(),
): Promise<PendingDecision[]> {
  const want = new Set(ids)
  const found = (await readAll(stateDir)).filter((d) => want.has(d.id) && !d.doneAt)
  if (!found.length)
    throw new Error(
      `no open Pending Decision has the id "${ids[0] ?? ''}"; \`sideby unattended pending --urgent\` lists them`,
    )
  const out: PendingDecision[] = []
  for (const d of found) {
    if (Boolean(d.seenAt) === seen) continue
    await ensureDir(stateDir)
    const file = fileOf(stateDir, d.id)
    // WHY: read again right before writing, so a Done that landed since the folder was read is not undone.
    pendingMemo.delete(file)
    const now = await readOne(file)
    if (!now || now.id !== d.id || now.doneAt) continue
    const { seenAt: _, ...rest } = now
    const next: PendingDecision = seen ? { ...rest, seenAt: at.toISOString() } : rest
    await writeFileAtomic(file, `${JSON.stringify(next)}\n`, 0o600)
    pendingMemo.delete(file)
    out.push(next)
  }
  if (out.length) {
    const changed = new Set(out.map((d) => d.id))
    await patchPendingSummary(stateDir, (s) => ({
      open: s.open,
      items: s.items.map((i) => (changed.has(i.id) ? { ...i, seen } : i)),
    }))
  }
  return out
}
