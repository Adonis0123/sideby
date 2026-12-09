// pi's Live Sessions (spec §3.32): a running `pi` belongs to the Account its `PI_CODING_AGENT_DIR` names (the Main
// Account when it has none). pi does not say which session a process runs, so the Account's newest session file
// (`sessions/<cwd>/<time>_<id>.jsonl`, its first line a `session` header) is taken and marked `guessed`.
import type { Dirent } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { lstatOrNull, realpathOrNull } from '../../core/fs-safe.ts'
import { accountProcesses, headerField, isInside, isoOf, readHead } from '../../core/live-sessions-procs.ts'
import type { Account } from '../../types.ts'
import { TAIL_BYTES, tailLinesWith } from '../claude/session-files.ts'
import type { LiveSessionReader } from '../live-sessions.ts'
import { scanLines, titleFromText } from '../shared/history-text.ts'

const SESSION_INFO_BUF = Buffer.from('"session_info"')
const PI_NAME_MEMO_MAX = 128
const piNameMemo = new Map<string, { sig: string; name: string | undefined }>()

function parsePiSessionInfo(line: string): { matched: true; name: string | undefined } | { matched: false } {
  if (!line.includes('"session_info"')) return { matched: false }
  try {
    const rec = JSON.parse(line) as { type?: unknown; name?: unknown }
    if (rec.type === 'session_info')
      return { matched: true, name: typeof rec.name === 'string' ? rec.name.trim() || undefined : undefined }
  } catch {
    // partial line
  }
  return { matched: false }
}

/** Latest pi `session_info` name across the whole file (tail fast path, full byte-filtered scan fallback, memoized by file sig). */
async function piSessionName(
  file: string,
  st: { ino: number; size: number; mtimeMs: number },
): Promise<string | undefined> {
  const sig = `${st.ino}:${st.size}:${st.mtimeMs}`
  const hit = piNameMemo.get(file)
  if (hit?.sig === sig) return hit.name
  let foundInTail = false
  let name: string | undefined
  for (const line of await tailLinesWith(file, '"session_info"')) {
    const parsed = parsePiSessionInfo(line)
    if (parsed.matched) {
      foundInTail = true
      name = parsed.name
    }
  }
  if (!foundInTail && st.size > TAIL_BYTES) {
    await scanLines(
      file,
      (line) => {
        const parsed = parsePiSessionInfo(line)
        if (parsed.matched) name = parsed.name
      },
      (b) => b.indexOf(SESSION_INFO_BUF) !== -1,
    )
  }
  if (piNameMemo.size >= PI_NAME_MEMO_MAX && !piNameMemo.has(file)) {
    const oldest = piNameMemo.keys().next().value
    if (oldest !== undefined) piNameMemo.delete(oldest)
  }
  piNameMemo.set(file, { sig, name })
  return name
}

const piDirIs = (account: Account, dir: string | undefined): boolean =>
  dir ? resolve(dir) === resolve(account.dir) : account.isMain

async function newestSession(
  dir: string,
  problems: string[],
  ref: string,
): Promise<{ path: string; mtimeMs: number } | undefined> {
  let entries: Dirent[]
  try {
    entries = await readdir(join(dir, 'sessions'), { recursive: true, withFileTypes: true })
  } catch (err) {
    // Only a missing directory means "no sessions yet"; another error is the Account's to report.
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw err
  }
  let best: { path: string; mtimeMs: number } | undefined
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.jsonl')) continue
    const path = join(e.parentPath, e.name)
    try {
      const { mtimeMs } = await stat(path)
      if (!best || mtimeMs > best.mtimeMs) best = { path, mtimeMs }
    } catch (err) {
      // Removed while scanning is fine; anything else is said.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT')
        problems.push(
          `${ref}: could not read ${path} (${(err as NodeJS.ErrnoException).code}); check that the file is readable`,
        )
    }
  }
  return best
}

export const piLiveSessions: LiveSessionReader = {
  family: 'pi',
  async read(account, procs, problems) {
    const mine = await accountProcesses(
      procs,
      { bin: 'pi', envName: 'PI_CODING_AGENT_DIR', belongs: (dir) => piDirIs(account, dir) },
      problems,
    )
    if (!mine.length) return []
    const newest = await newestSession(account.dir, problems, account.ref)
    if (!newest) return []
    const [sessionsRootReal, realNewest, lst] = await Promise.all([
      realpathOrNull(join(account.dir, 'sessions')),
      realpathOrNull(newest.path),
      lstatOrNull(newest.path),
    ])
    if (!sessionsRootReal || !realNewest || !lst || lst.isSymbolicLink() || !lst.isFile()) return []
    if (!isInside(sessionsRootReal, realNewest)) return []
    let head: string
    try {
      head = await readHead(realNewest)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
      problems.push(
        `${account.ref}: could not read ${newest.path} (${(err as NodeJS.ErrnoException).code}); check that the file is readable`,
      )
      return []
    }
    const sessionId = headerField(head, 'id')
    if (!sessionId) return []
    const cwd = headerField(head, 'cwd')
    const started = headerField(head, 'timestamp')
    const sessionName = await piSessionName(realNewest, lst).catch(() => undefined)
    const namedTitle = sessionName ? titleFromText(sessionName) || undefined : undefined
    const title = namedTitle ?? (cwd ? basename(cwd) : undefined)
    const titleFrom = namedTitle ? ('user' as const) : title ? ('fallback' as const) : undefined
    return [
      {
        sessionId,
        ...(title ? { title } : {}),
        ...(titleFrom ? { titleFrom } : {}),
        ...(cwd ? { cwd } : {}),
        status: 'unknown',
        ...(started ? { startedAt: started } : {}),
        ...(isoOf(newest.mtimeMs) ? { updatedAt: isoOf(newest.mtimeMs) } : {}),
        guessed: true,
        transcript: realNewest,
      },
    ]
  },
}
