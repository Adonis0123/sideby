// When Claude Code last said an Account's login expired, and when it last showed it working (ADR-0071), from the
// tail of its newest main session transcripts (`<dir>/projects/<project>/<session>.jsonl`). Claude Code writes an
// expired login as an assistant record with `isApiErrorMessage: true`, `error: "authentication_failed"` and a text
// such as "Login reached its time limit · Please run /login" (Claude Code 2.1.319, 2026-11-08). Only the two times
// are kept: never the transcript text, a token, the Keychain or `.credentials.json`.
import { readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { FileMemo } from '../../core/file-memo.ts'
import { mapLimit } from '../../core/live-sessions-procs.ts'
import type { Account, LoginEvents } from '../../types.ts'
import { claudeTranscript } from './live-sessions.ts'
import { readSessionRecord, tailLinesWith } from './session-files.ts'

/** How many of the newest main transcripts are read. */
export const LOGIN_SCAN_SESSIONS = 20

/**
 * Phrases Claude Code is known to use for an expired login, compared in lower case with every run of spaces and
 * punctuation as one space. A `/login` hint or "Invalid API key" alone is not one: that is a different problem.
 */
export const EXPIRY_PHRASES = [
  'login reached its time limit',
  'oauth session expired and could not be refreshed',
] as const

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Whether a Host message says the login expired, by the phrases above. */
export function saysLoginExpired(text: string): boolean {
  const t = ` ${plain(text)} `
  return EXPIRY_PHRASES.some((p) => t.includes(` ${p} `))
}

interface Times {
  expiredAt?: number
  workingAt?: number
}

function textOf(message: unknown): string {
  const content = (message as { content?: unknown } | null)?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((b) => ((b as { type?: unknown })?.type === 'text' ? (b as { text?: unknown }).text : ''))
    .filter((t): t is string => typeof t === 'string')
    .join('\n')
}

/** The newest expiry record and the newest normal assistant turn in the tail of one transcript. */
export async function transcriptLoginTimes(file: string): Promise<Times> {
  const out: Times = {}
  for (const line of await tailLinesWith(file, '"assistant"')) {
    let row: Record<string, unknown>
    try {
      row = JSON.parse(line) as Record<string, unknown>
    } catch {
      continue
    }
    if (row?.type !== 'assistant') continue
    // A sub-agent's turn (`isSidechain`) says nothing about the main sign-in, as in history.ts.
    if (row.isSidechain === true) continue
    const at = typeof row.timestamp === 'string' ? Date.parse(row.timestamp) : Number.NaN
    if (!Number.isFinite(at)) continue
    const message = row.message as { model?: unknown } | null | undefined
    if (row.isApiErrorMessage === true) {
      if (row.error === 'authentication_failed' && saysLoginExpired(textOf(message)))
        out.expiredAt = Math.max(out.expiredAt ?? at, at)
      continue
    }
    // Claude Code's own notices (interrupted, no response) carry the model `<synthetic>`: no model answered them.
    if (message?.model === '<synthetic>' || row.error !== undefined) continue
    out.workingAt = Math.max(out.workingAt ?? at, at)
  }
  return out
}

type Listed = { file: string; st: import('node:fs').Stats }

interface DirListing {
  projectsMtimeMs: number
  projectsCtimeMs: number
  dirMtimes: Map<string, number>
  dirCtimes: Map<string, number>
  dirFiles: Map<string, string[]>
  known: Set<string>
  top: string[]
  hotDirs: Set<string>
  at: number
}

/**
 * WHY: decoupled from `PLAN_REFRESH_MS` (60 s) so periodic handoff refreshes do not miss the listing cache every
 * minute; small accounts (<= SMALL_DIR_LIMIT project folders) still re-read every folder directly so same-tick file
 * additions are seen immediately.
 */
const listings = new Map<string, DirListing>()
const inFlightListings = new Map<string, Promise<Listed[]>>()
let listingGen = 0
export const LISTING_MS = 10 * 60_000
const SMALL_DIR_LIMIT = 32

async function listJsonlInFolder(folder: string): Promise<string[]> {
  let entries: import('node:fs').Dirent[]
  try {
    entries = await readdir(folder, { withFileTypes: true })
  } catch {
    return []
  }
  const out: string[] = []
  for (const e of entries) if (e.isFile() && e.name.endsWith('.jsonl')) out.push(join(folder, e.name))
  return out
}

async function statAll(files: readonly string[]): Promise<Listed[]> {
  const rows = await mapLimit([...files], 32, async (file): Promise<Listed | null> => {
    const st = await stat(file).catch(() => null)
    return st?.isFile() ? { file, st } : null
  })
  return rows.filter((x): x is Listed => x !== null).sort((a, b) => b.st.mtimeMs - a.st.mtimeMs)
}

function hotDirsOf(top: readonly string[]): Set<string> {
  const out = new Set<string>()
  for (const f of top) out.add(dirname(f))
  return out
}

const SESSION_JSON = /^\d+\.json$/

/** WHY: running Claude sessions record their cwd+sessionId in sessions/<pid>.json, letting large accounts catch auth errors in cold project folders immediately. */
async function activeSessionTranscripts(dir: string): Promise<string[]> {
  const names = await readdir(join(dir, 'sessions')).catch(() => [] as string[])
  const files = names.filter((n) => SESSION_JSON.test(n))
  if (!files.length) return []
  const paths = await mapLimit(files, 16, async (name): Promise<string | null> => {
    const rec = await readSessionRecord(join(dir, 'sessions', name))
    if (
      !rec ||
      typeof rec.cwd !== 'string' ||
      !rec.cwd ||
      typeof rec.sessionId !== 'string' ||
      !rec.sessionId
    )
      return null
    return claudeTranscript(dir, rec.cwd, rec.sessionId)
  })
  return paths.filter((p): p is string => p !== null)
}

/** The main transcripts of an Account, newest first, at most `LOGIN_SCAN_SESSIONS`. Subagent transcripts are left out. */
async function newestTranscripts(dir: string, now = Date.now()): Promise<Listed[]> {
  // WHY: coalesce concurrent scans per account so overlapping readers never race on shared listing snapshots.
  const active = inFlightListings.get(dir)
  if (active) return active
  const gen = listingGen
  const p = scanNewestTranscripts(dir, now, gen).finally(() => {
    if (inFlightListings.get(dir) === p) inFlightListings.delete(dir)
  })
  inFlightListings.set(dir, p)
  return p
}

async function scanNewestTranscripts(dir: string, now: number, gen: number): Promise<Listed[]> {
  const projects = join(dir, 'projects')
  const projSt = await stat(projects).catch(() => null)
  if (!projSt?.isDirectory()) {
    if (gen === listingGen) listings.delete(dir)
    return []
  }
  const kept = listings.get(dir)
  const fresh = Boolean(kept && now - kept.at < LISTING_MS && now >= kept.at)

  // WHY: between full sweeps on large accounts, stat every known project folder into a fresh snapshot copy and publish
  // atomically at the end so concurrent or cancelled reads never observe partial directory signatures.
  if (kept && fresh && kept.dirFiles.size > SMALL_DIR_LIMIT) {
    const dirMtimes = new Map(kept.dirMtimes)
    const dirCtimes = new Map(kept.dirCtimes)
    const dirFiles = new Map(kept.dirFiles)
    const known = new Set(kept.known)
    let projectsMtimeMs = kept.projectsMtimeMs
    let projectsCtimeMs = kept.projectsCtimeMs
    const foldersToScan = new Set<string>(dirFiles.keys())
    const activeTranscripts = await activeSessionTranscripts(dir)
    for (const t of activeTranscripts) foldersToScan.add(dirname(t))
    if (projSt.mtimeMs !== projectsMtimeMs || projSt.ctimeMs !== projectsCtimeMs) {
      const entries = await readdir(projects, { withFileTypes: true }).catch(() => [])
      const present = new Set<string>()
      for (const e of entries) {
        if (!e.isDirectory()) continue
        const folder = join(projects, e.name)
        present.add(folder)
        if (!dirFiles.has(folder)) foldersToScan.add(folder)
      }
      for (const old of [...dirFiles.keys()]) {
        if (!present.has(old)) {
          for (const f of dirFiles.get(old) ?? []) known.delete(f)
          dirFiles.delete(old)
          dirMtimes.delete(old)
          dirCtimes.delete(old)
          foldersToScan.delete(old)
        }
      }
      projectsMtimeMs = projSt.mtimeMs
      projectsCtimeMs = projSt.ctimeMs
    }
    const added: string[] = []
    for (const t of activeTranscripts) if (!known.has(t)) added.push(t)
    await mapLimit([...foldersToScan], 64, async (folder) => {
      const st = await stat(folder).catch(() => null)
      if (!st?.isDirectory()) {
        for (const f of dirFiles.get(folder) ?? []) known.delete(f)
        dirFiles.delete(folder)
        dirMtimes.delete(folder)
        dirCtimes.delete(folder)
        return
      }
      const prevMtime = dirMtimes.get(folder)
      const prevCtime = dirCtimes.get(folder)
      // WHY: directory mtime and ctime both advance on any create/unlink/rename; skip readdir when a folder is unchanged.
      if (prevMtime !== undefined && prevMtime === st.mtimeMs && prevCtime === st.ctimeMs) return
      const files = await listJsonlInFolder(folder)
      const prev = dirFiles.get(folder) ?? []
      const nextSet = new Set(files)
      for (const f of prev) if (!nextSet.has(f)) known.delete(f)
      for (const f of files) {
        if (!known.has(f)) {
          known.add(f)
          added.push(f)
        }
      }
      dirFiles.set(folder, files)
      dirMtimes.set(folder, st.mtimeMs)
      dirCtimes.set(folder, st.ctimeMs)
    })
    const candidates =
      added.length || activeTranscripts.length
        ? [...new Set([...kept.top, ...activeTranscripts, ...added])]
        : kept.top
    const top = (await statAll(candidates)).slice(0, LOGIN_SCAN_SESSIONS)
    // WHY: if deletions shrank `top` below the scan window while other known transcripts exist, fall through to refill it.
    if (top.length >= LOGIN_SCAN_SESSIONS || top.length >= known.size) {
      const topPaths = top.map((f) => f.file)
      if (gen === listingGen) {
        listings.set(dir, {
          projectsMtimeMs,
          projectsCtimeMs,
          dirMtimes,
          dirCtimes,
          dirFiles,
          known,
          top: topPaths,
          hotDirs: hotDirsOf(topPaths),
          at: kept.at,
        })
      }
      return top
    }
  }

  let names: import('node:fs').Dirent[]
  try {
    names = await readdir(projects, { withFileTypes: true })
  } catch {
    if (gen === listingGen) listings.delete(dir)
    return []
  }
  const folders = names.filter((e) => e.isDirectory()).map((e) => join(projects, e.name))
  const small = folders.length <= SMALL_DIR_LIMIT
  const dirMtimes = new Map<string, number>()
  const dirCtimes = new Map<string, number>()
  const dirFiles = new Map<string, string[]>()
  const added: string[] = []
  let removed = false

  await mapLimit(folders, 32, async (folder) => {
    const st = await stat(folder).catch(() => null)
    if (!st?.isDirectory()) return
    dirMtimes.set(folder, st.mtimeMs)
    dirCtimes.set(folder, st.ctimeMs)
    const prevFiles = kept?.dirFiles.get(folder)
    const prevMtime = kept?.dirMtimes.get(folder)
    const prevCtime = kept?.dirCtimes.get(folder)
    // WHY: reuse unchanged cold folder listings during periodic full sweeps; small accounts and hot folders always readdir.
    if (
      !small &&
      prevFiles &&
      prevMtime === st.mtimeMs &&
      prevCtime === st.ctimeMs &&
      !kept?.hotDirs.has(folder)
    ) {
      dirFiles.set(folder, prevFiles)
      return
    }
    const files = await listJsonlInFolder(folder)
    dirFiles.set(folder, files)
    if (kept) {
      const nextSet = new Set(files)
      for (const f of prevFiles ?? []) if (!nextSet.has(f)) removed = true
      for (const f of files) if (!kept.known.has(f)) added.push(f)
    }
  })

  if (kept) {
    for (const old of kept.dirFiles.keys()) if (!dirFiles.has(old)) removed = true
  }
  const allFiles: string[] = []
  for (const list of dirFiles.values()) for (const f of list) allFiles.push(f)

  let top: Listed[]
  if (kept && fresh && !removed) {
    const candidates = added.length ? [...new Set([...kept.top, ...added])] : kept.top
    top = (await statAll(candidates)).slice(0, LOGIN_SCAN_SESSIONS)
  } else {
    top = (await statAll(allFiles)).slice(0, LOGIN_SCAN_SESSIONS)
  }
  const topPaths = top.map((f) => f.file)
  if (gen === listingGen) {
    listings.set(dir, {
      projectsMtimeMs: projSt.mtimeMs,
      projectsCtimeMs: projSt.ctimeMs,
      dirMtimes,
      dirCtimes,
      dirFiles,
      known: new Set(allFiles),
      top: topPaths,
      hotDirs: hotDirsOf(topPaths),
      at: kept && fresh && !removed ? kept.at : now,
    })
  }
  return top
}

/** Forgets every kept listing (for tests). */
export function clearLoginListings(): void {
  listingGen++
  listings.clear()
  inFlightListings.clear()
}

// WHY: persisted in its own tiny (~20 KB) shard so cold CLI invocations avoid re-reading 140 transcript tails without loading multi-MB usage caches.
export const claudeLoginMemo = new FileMemo<Times>({ name: 'claude-login', version: 2, shard: true })

const iso = (t: number | undefined) => (t === undefined ? undefined : new Date(t).toISOString())

/** `FamilyDef.readLoginEvents` for Claude Code. An API Account is never checked. */
export async function readClaudeLoginEvents(account: Account): Promise<LoginEvents> {
  if (account.kind === 'api') return {}
  const pass = claudeLoginMemo.pass(account.dir)
  let expiredAt: number | undefined
  let workingAt: number | undefined
  try {
    for (const { file, st } of await newestTranscripts(account.dir)) {
      const t = await pass.get(file, st, () => transcriptLoginTimes(file))
      if (t.expiredAt !== undefined) expiredAt = Math.max(expiredAt ?? t.expiredAt, t.expiredAt)
      if (t.workingAt !== undefined) workingAt = Math.max(workingAt ?? t.workingAt, t.workingAt)
    }
  } finally {
    pass.done()
  }
  const e = iso(expiredAt)
  const w = iso(workingAt)
  return { ...(e ? { expiredAt: e } : {}), ...(w ? { workingAt: w } : {}) }
}
