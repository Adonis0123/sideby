// The Pending Summary (spec §3.37 "等你批准", ADR-0125): how many Pending Decisions are open and which of them are
// urgent, in one small file, `<state>/unattended/pending-summary.json` (mode 600), so the Menu Bar Item and a Portal
// show the Panel's numbers without reading hundreds of decision files or any session record. It holds ids, categories
// and counts, never a decision's text. A leaf module (Node built-ins, core/fs-safe.ts and core/pending-urgent.ts):
// `unattended-hook` updates it when it keeps a decision.
//
// Written in full whenever the Panel (not a read-only one), `sideby unattended pending` or the background Panel
// (at most every 5 minutes, ADR-0125) works out every decision's state; between those, keeping, marking done and
// marking seen patch it. Readers trust it as it is: `at` says when it was last written in full.
import { join } from 'node:path'
import { ownedFolder, readSmallFile, writeFileAtomic } from './fs-safe.ts'
import { type UrgentCategory, urgentCategory } from './pending-urgent.ts'

/**
 * The file's contract (ADR-0125): `at` is when every state was last worked out (patches keep it); `open` counts the
 * ones not marked done, `urgent` the urgent ones, `unseen` those not marked seen (what a badge shows); `items` lists
 * the urgent ones, oldest first, `seen` from the decision's `seenAt`.
 */
export interface PendingSummaryItem {
  id: string
  category: UrgentCategory
  seen: boolean
}

export interface PendingSummary {
  schemaVersion: 1
  at: string
  open: number
  urgent: number
  unseen: number
  items: PendingSummaryItem[]
}

/** What the summary needs of each decision: its state as Pending Decisions are listed (ADR-0078). */
export interface SummaryRow {
  id: string
  kind: string
  text: string
  state: 'open' | 'replied' | 'done'
  seenAt?: string
}

const PARTS = ['unattended'] as const
const FILE = 'pending-summary.json'
const ID = /^[a-z0-9]{6,16}-[0-9a-f]{6}$/

export const pendingSummaryPath = (stateDir: string): string => join(stateDir, 'unattended', FILE)

function build(at: string, open: number, items: PendingSummaryItem[]): PendingSummary {
  return {
    schemaVersion: 1,
    at,
    open: Math.max(0, open),
    urgent: items.length,
    unseen: items.filter((i) => !i.seen).length,
    items,
  }
}

export function summarize(rows: readonly SummaryRow[], at: Date): PendingSummary {
  const items: PendingSummaryItem[] = []
  for (const r of rows) {
    if (r.state !== 'open') continue
    const category = urgentCategory(r)
    if (category) items.push({ id: r.id, category, seen: Boolean(r.seenAt) })
  }
  return build(at.toISOString(), rows.filter((r) => r.state !== 'done').length, items)
}

function parse(value: unknown): PendingSummary | undefined {
  if (!value || typeof value !== 'object') return undefined
  const v = value as Record<string, unknown>
  if (v.schemaVersion !== 1 || typeof v.at !== 'string' || !Number.isFinite(Date.parse(v.at)))
    return undefined
  if (typeof v.open !== 'number' || !Number.isInteger(v.open) || !Array.isArray(v.items)) return undefined
  const items: PendingSummaryItem[] = []
  for (const i of v.items as unknown[]) {
    const x = i as Record<string, unknown> | null
    if (!x || typeof x.id !== 'string' || !ID.test(x.id) || typeof x.category !== 'string') continue
    items.push({ id: x.id, category: x.category as UrgentCategory, seen: x.seen === true })
  }
  return build(v.at, v.open, items)
}

export async function readPendingSummary(stateDir: string): Promise<PendingSummary | undefined> {
  const dir = await ownedFolder(stateDir, PARTS, { create: false }).catch(() => null)
  if (!dir) return undefined
  const text = await readSmallFile(join(dir, FILE), 4 * 1024 * 1024).catch(() => undefined)
  if (text === undefined) return undefined
  try {
    return parse(JSON.parse(text))
  } catch {
    return undefined
  }
}

export async function writePendingSummary(stateDir: string, summary: PendingSummary): Promise<void> {
  try {
    const dir = await ownedFolder(stateDir, PARTS, { create: true, private: true })
    if (!dir) return
    const before = await readPendingSummary(stateDir)
    if (before && JSON.stringify(before) === JSON.stringify(summary)) return
    // WHY: ADR-0125 a user with nothing pending and no summary yet gets no file.
    if (!before && !summary.open && !summary.items.length) return
    await writeFileAtomic(join(dir, FILE), `${JSON.stringify(summary)}\n`, 0o600)
  } catch {
    // WHY: the summary only mirrors the decision files; a failed write leaves the last one until the next full write.
  }
}

/**
 * ADR-0125: changes an existing summary in place (a decision kept, marked done, seen or not); does nothing while there is none,
 * as only a full write knows every decision's state. Two writers at once may lose one change until the next full
 * write, which is at most 5 minutes away while the background Panel runs.
 */
export async function patchPendingSummary(
  stateDir: string,
  change: (s: { open: number; items: PendingSummaryItem[] }) => { open: number; items: PendingSummaryItem[] },
): Promise<void> {
  const before = await readPendingSummary(stateDir).catch(() => undefined)
  if (!before) return
  const next = change({ open: before.open, items: before.items.map((i) => ({ ...i })) })
  await writePendingSummary(stateDir, build(before.at, next.open, next.items))
}
