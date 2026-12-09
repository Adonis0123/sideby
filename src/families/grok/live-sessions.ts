// Grok Build's Live Sessions (spec §3.32): `<dir>/active_sessions.json` lists each running session with its pid and
// the process start time in microseconds (tried with Grok Build on 2026-10-20). The title is Grok's own
// `generated_title` from the session's `summary.json`.
import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { lstatOrNull, readRegularFile, realpathOrNull } from '../../core/fs-safe.ts'
import type { LiveTitleSource } from '../../core/handoff-title.ts'
import { isInside, mapLimit, sameStart } from '../../core/live-sessions-procs.ts'
import type { LiveSessionReader, RawLiveSession } from '../live-sessions.ts'
import { titleFromText } from '../shared/history-text.ts'

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const isSafeId = (id: string | undefined): id is string =>
  Boolean(id && !/[/\\]/.test(id) && id !== '.' && id !== '..')

/** A session's own directory: `sessions/<encoded cwd>/<id>/`. */
export const grokSessionDir = (dir: string, cwd: string, id: string): string =>
  join(dir, 'sessions', encodeURIComponent(cwd), id)

const MAX_SUMMARY_BYTES = 512 * 1024

async function summaryOf(
  sessionDir: string,
  sessionsRootReal: string | null,
): Promise<Record<string, unknown>> {
  if (!sessionsRootReal) return {}
  const file = join(sessionDir, 'summary.json')
  const st = await lstatOrNull(file)
  if (!st || st.isSymbolicLink() || !st.isFile()) return {}
  const realFile = await realpathOrNull(file)
  if (!realFile || !isInside(sessionsRootReal, realFile)) return {}
  const read = await readRegularFile(realFile, { encoding: 'utf8', maxBytes: MAX_SUMMARY_BYTES })
  if (!read.ok) return {}
  try {
    const s: unknown = JSON.parse(read.data)
    return s && typeof s === 'object' && !Array.isArray(s) ? (s as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Extracts Grok Build's session title and whether `/rename` pinned it manually (`title_is_manual`). */
export function grokTitleFromSummary(
  summary: Record<string, unknown>,
  opts?: { raw?: boolean },
): {
  title?: string
  titleFrom?: Exclude<LiveTitleSource, 'fallback'>
} {
  const generated = str(summary.generated_title)?.trim()
  if (generated) {
    const title = opts?.raw ? generated : titleFromText(generated) || undefined
    return title ? { title, titleFrom: summary.title_is_manual === true ? 'user' : 'host' } : {}
  }
  const fallback = str(summary.session_summary)?.trim()
  const title = fallback ? (opts?.raw ? fallback : titleFromText(fallback) || undefined) : undefined
  return title ? { title, titleFrom: 'host' } : {}
}

/** Reads one Grok Build session's title and source from its `summary.json`, falling back across cwd buckets when `--cwd` changed. */
export async function grokSessionTitle(
  accountDir: string,
  cwd: string,
  sessionId: string,
  opts?: { raw?: boolean },
): Promise<{ title?: string; titleFrom?: Exclude<LiveTitleSource, 'fallback'> }> {
  if (!isSafeId(sessionId)) return {}
  const rootReal = await realpathOrNull(join(accountDir, 'sessions'))
  if (!rootReal) return {}
  const direct = await summaryOf(grokSessionDir(accountDir, cwd, sessionId), rootReal)
  if (Object.keys(direct).length > 0) return grokTitleFromSummary(direct, opts)
  try {
    const buckets = await readdir(join(accountDir, 'sessions'), { withFileTypes: true })
    for (const entry of buckets) {
      if (!entry.isDirectory()) continue
      const found = await summaryOf(join(accountDir, 'sessions', entry.name, sessionId), rootReal)
      if (Object.keys(found).length > 0) return grokTitleFromSummary(found, opts)
    }
  } catch {
    // sessions dir absent or unreadable
  }
  return {}
}

export const grokLiveSessions: LiveSessionReader = {
  family: 'grok',
  async read(account, procs, problems) {
    const file = join(account.dir, 'active_sessions.json')
    let raw: string
    try {
      raw = await readFile(file, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw err
    }
    let list: unknown
    try {
      list = JSON.parse(raw)
    } catch {
      problems.push(
        `${account.ref}: could not read ${file}; Grok Build rewrites it when a session starts or ends`,
      )
      return []
    }
    if (!Array.isArray(list) || !list.length) return []
    const matched: { sessionId: string; pid: number; cwd?: string; opened?: string }[] = []
    for (const e of list as Record<string, unknown>[]) {
      const sessionId = str(e?.session_id)
      const pid = typeof e?.pid === 'number' ? e.pid : undefined
      if (!sessionId || pid === undefined) continue
      const proc = await procs.get(pid)
      if (!proc) continue
      // The pid may have been reused since; without a start time the entry cannot be tied to this process.
      if (typeof e.pid_start !== 'number' || !Number.isFinite(e.pid_start)) {
        problems.push(
          `${account.ref}: an entry of ${file} has no start time, so sideby cannot tell whether process ${pid} still runs session ${sessionId.slice(0, 8)} and leaves it out; Grok Build writes it again when the session restarts`,
        )
        continue
      }
      if (!sameStart(proc, e.pid_start / 1000)) continue
      matched.push({
        sessionId,
        pid,
        ...(str(e.cwd) ? { cwd: str(e.cwd) } : {}),
        ...(str(e.opened_at) ? { opened: str(e.opened_at) } : {}),
      })
    }
    if (!matched.length) return []
    const sessionsRootReal = await realpathOrNull(join(account.dir, 'sessions'))
    // WHY: resolve per-session summary.json and transcript stat concurrently across active Grok sessions.
    return mapLimit(matched, 16, async ({ sessionId, pid, cwd, opened }): Promise<RawLiveSession> => {
      const sessionDir = cwd && isSafeId(sessionId) ? grokSessionDir(account.dir, cwd, sessionId) : undefined
      const transcriptCandidate = sessionDir ? join(sessionDir, 'chat_history.jsonl') : undefined
      const [summary, transcriptReal] = await Promise.all([
        sessionDir ? summaryOf(sessionDir, sessionsRootReal) : Promise.resolve({} as Record<string, unknown>),
        transcriptCandidate && sessionsRootReal
          ? (async () => {
              const st = await lstatOrNull(transcriptCandidate)
              if (!st || st.isSymbolicLink() || !st.isFile()) return undefined
              const real = await realpathOrNull(transcriptCandidate)
              return real && isInside(sessionsRootReal, real) ? real : undefined
            })()
          : Promise.resolve(undefined),
      ])
      const parsedTitle = grokTitleFromSummary(summary)
      const title = parsedTitle.title ?? (cwd ? basename(cwd) : undefined)
      const titleFrom: LiveTitleSource | undefined = parsedTitle.titleFrom ?? (title ? 'fallback' : undefined)
      const updated = str(summary.updated_at) ?? str(summary.last_active_at) ?? opened
      return {
        sessionId,
        ...(title ? { title } : {}),
        ...(titleFrom ? { titleFrom } : {}),
        status: 'unknown',
        ...(cwd ? { cwd } : {}),
        pid,
        ...(opened ? { startedAt: opened } : {}),
        ...(updated ? { updatedAt: updated } : {}),
        guessed: false,
        ...(transcriptReal ? { transcript: transcriptReal } : {}),
      }
    })
  },
}
