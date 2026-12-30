// WHY: ADR-0078. Of each session record only the times of the messages a person typed are kept, never their text.
import { stat } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import {
  findsSessionRecords,
  historyReader,
  type SessionRecords,
  sessionRecords,
} from '../families/history.ts'
import { uaGroupByProject } from '../panel/page-logic.ts'
import type { Account } from '../types.ts'
import { FileMemo } from './file-memo.ts'
import { SAFE_ID } from './history.ts'
import { ProjectResolver, projectNames, projectsNamed } from './history-project.ts'
import { memoStore } from './memo-store.ts'
import { type UrgentCategory, urgentCategory } from './pending-urgent.ts'
import { hostMade, orcaInjected, PROGRESS_MARK, sidebyMessage } from './prompt-origin.ts'
import { type PendingDecision, pendingCards } from './unattended-pending.ts'

export type PendingState = 'open' | 'replied' | 'done'

export interface PendingRow extends PendingDecision {
  project: string
  projectName: string
  state: PendingState
  repliedAt?: string
  replyCheck?: 'no-record' | 'unsupported'
  urgent?: UrgentCategory
  card?: string
}

/** ADR-0126: rows left after a filter (`--urgent`, `--project`) keep `card` only where another listed row shares it. */
export function keepSharedCards<R extends { card?: string }>(rows: readonly R[]): R[] {
  const n = new Map<string, number>()
  for (const r of rows) if (r.card) n.set(r.card, (n.get(r.card) ?? 0) + 1)
  return rows.map((r) => {
    if (!r.card || (n.get(r.card) ?? 0) > 1) return r
    const { card: _, ...rest } = r
    return rest as R
  })
}

export interface PendingProject {
  project: string
  projectName: string
  open: number
  replied: number
  done: number
}

export interface PendingOverview {
  rows: PendingRow[]
  projects: PendingProject[]
}

const replyMemo = new FileMemo<number[]>({ name: 'pending-replies', version: 3 })
const MEMO_SCOPE = 'pending-replies'

export const SIDEBY_NOTE_MARKS: readonly string[] = [
  "sideby's Unattended Mode is on",
  "sideby's Unattended Mode: ",
  'sideby 无人值守已开启',
  'sideby 无人值守：',
  PROGRESS_MARK,
]

const NOT_TYPED =
  /^\s*(?:[/!]|This session is being continued|sideby: |This task was handed over from \S+ by sideby\b)/

export function typedReply(text: string): boolean {
  if (!text.trim() || NOT_TYPED.test(text)) return false
  if (hostMade(text) || sidebyMessage(text) || orcaInjected(text)) return false
  return !SIDEBY_NOTE_MARKS.some((m) => text.includes(m))
}

async function replyTimes(family: string, path: string): Promise<number[]> {
  const reader = historyReader(family)
  if (!reader) return []
  const out: number[] = []
  for await (const m of reader.messages(path)) {
    if (m.role !== 'user' || !m.at || (m.origin && m.origin !== 'human') || !typedReply(m.text)) continue
    const t = Date.parse(m.at)
    if (Number.isFinite(t)) out.push(t)
  }
  return out.sort((a, b) => a - b)
}

function recordLists(): (a: Account) => Promise<SessionRecords | undefined> {
  const listed = new Map<string, Promise<SessionRecords | undefined>>()
  return (a) => {
    let got = listed.get(a.ref)
    if (!got) {
      got = sessionRecords(a.family, a).catch(() => undefined)
      listed.set(a.ref, got)
    }
    return got
  }
}

async function findRecord(
  d: PendingDecision,
  accounts: readonly Account[],
  recordsOf: (a: Account) => Promise<SessionRecords | undefined>,
): Promise<string | undefined> {
  if (!d.sessionId || !SAFE_ID.test(d.sessionId)) return undefined
  const own = accounts.filter((a) => a.family === d.family)
  const ordered = [...own.filter((a) => a.ref === d.account), ...own.filter((a) => a.ref !== d.account)]
  for (const a of ordered) {
    const path = (await recordsOf(a))?.find(d.sessionId)
    if (path) return path
  }
  return undefined
}

async function sessionReplies(
  family: string,
  path: string,
  decisions: readonly PendingDecision[],
  pass: ReturnType<FileMemo<number[]>['pass']>,
): Promise<Map<string, number | undefined>> {
  const out = new Map<string, number | undefined>()
  const st = await stat(path)
  const earliest = Math.min(...decisions.map((d) => Date.parse(d.at)))
  const times = st.mtimeMs <= earliest ? [] : await pass.get(path, st, () => replyTimes(family, path))
  for (const d of decisions)
    out.set(
      d.id,
      times.find((t) => t > Date.parse(d.at)),
    )
  return out
}

export async function pendingOverview(opts: {
  decisions: readonly PendingDecision[]
  accounts: readonly Account[]
  stateDir: string
}): Promise<PendingOverview> {
  const resolver = new ProjectResolver()
  const projectOf = new Map<string, string>()
  await Promise.all(
    opts.decisions.map(async (d) => {
      projectOf.set(d.id, d.cwd ? (await resolver.resolve(d.cwd)).path : '')
    }),
  )
  const names = projectNames([...projectOf.values()].filter(Boolean))

  const bySession = new Map<string, PendingDecision[]>()
  for (const d of opts.decisions)
    if (!d.doneAt && d.sessionId) {
      const key = `${d.family}\0${d.sessionId}`
      bySession.set(key, [...(bySession.get(key) ?? []), d])
    }
  const replied = new Map<string, number | undefined>()
  const check = new Map<string, PendingRow['replyCheck']>()
  if (bySession.size) {
    const store = memoStore(opts.stateDir)
    await store.ready(['pending-replies'])
    const pass = replyMemo.pass(MEMO_SCOPE)
    const recordsOf = recordLists()
    await eachAtMost(READ_AT_ONCE, [...bySession.values()], async (list) => {
      const first = list[0]!
      if (!findsSessionRecords(first.family)) {
        for (const d of list) check.set(d.id, 'unsupported')
        return
      }
      const found = await findRecord(first, opts.accounts, recordsOf)
      const got = found
        ? await sessionReplies(first.family, found, list, pass).catch(() => undefined)
        : undefined
      if (!got) for (const d of list) check.set(d.id, 'no-record')
      else for (const [id, t] of got) replied.set(id, t)
    })
    pass.done()
    if (replyMemo.dirty) store.saveSoon(['pending-replies'])
  }

  const cards = pendingCards(opts.decisions)
  const rows = opts.decisions.map((d): PendingRow => {
    const project = projectOf.get(d.id) ?? ''
    const at = replied.get(d.id)
    const state: PendingState = d.doneAt ? 'done' : at !== undefined ? 'replied' : 'open'
    const why = check.get(d.id)
    const urgent = state === 'open' ? urgentCategory(d) : undefined
    return {
      ...d,
      project,
      projectName: project ? (names.get(project) ?? project) : '',
      state,
      ...(state === 'replied' ? { repliedAt: new Date(at!).toISOString() } : {}),
      ...(state === 'open' && why ? { replyCheck: why } : {}),
      ...(urgent ? { urgent } : {}),
      ...(cards.has(d.id) ? { card: cards.get(d.id)! } : {}),
    }
  })
  const projects = uaGroupByProject(rows).map(
    (g): PendingProject => ({
      project: g.project,
      projectName: g.name,
      open: g.open,
      replied: g.replied,
      done: g.done,
    }),
  )
  return { rows, projects }
}

export async function pendingProjectsNamed(
  projects: readonly PendingProject[],
  name: string,
  home: string,
): Promise<string[]> {
  const paths = projects.filter((p) => p.project)
  if (isAbsolute(name) || name === '~' || name.startsWith('~/')) {
    const abs = resolve(name.startsWith('~') ? join(home, name.slice(1)) : name)
    if (paths.some((p) => p.project === abs)) return [abs]
    const found = (await new ProjectResolver().resolve(abs)).path
    return paths.some((p) => p.project === found) ? [found] : []
  }
  return projectsNamed(new Map(paths.map((p) => [p.project, p.projectName])), name.replace(/\/+$/, ''))
}

const READ_AT_ONCE = 4

async function eachAtMost<T>(n: number, items: readonly T[], fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]!)
    }),
  )
}
