import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import {
  accountProcesses,
  headerFields,
  hostArgs,
  isInside,
  isoOf,
  mapLimit,
  type ProcessView,
  readHeadWithStat,
  runsHost,
} from '../../core/live-sessions-procs.ts'
import type { Account } from '../../types.ts'
import type { LiveSessionReader, RawLiveSession } from '../live-sessions.ts'
import { resumeSubcommandSession } from '../shared/sessions.ts'

const ROLLOUT_ID = /^rollout-.*-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i
const SERVERS = new Set(['app-server', 'exec-server', 'mcp-server', 'mcp', 'login', 'logout', 'proto'])
const INDEX_MAX = 8 * 1024 * 1024
const VALUED = new Set([
  '-c',
  '--config',
  '--enable',
  '--disable',
  '-i',
  '--image',
  '-m',
  '--model',
  '--local-provider',
  '-p',
  '--profile',
  '-s',
  '--sandbox',
  '-a',
  '--ask-for-approval',
  '-C',
  '--cd',
  '--add-dir',
])

export function codexSubcommand(argv: readonly string[], exact: boolean): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a === '--') return undefined
    if (a.startsWith('-')) {
      if (VALUED.has(a)) i++
      continue
    }
    if (exact || !SERVERS.has(a)) return a
    // WHY: `ps` drops quotes, so a server word may start a prompt (`codex "mcp integration needs fixing"`).
    const after = argv[i + 1]
    // WHY: ADR-0127. Codex 0.177's daemon helper shows as `codex app-server daemon pid-update-loop`.
    if (a === 'app-server' && after === 'daemon' && argv[i + 2] === 'pid-update-loop') return a
    return after === undefined || after.startsWith('-') ? a : undefined
  }
  return undefined
}

const samePath = (a: string, b: string) => resolve(a) === resolve(b)

export const codexHomeIs = (account: Account, codexHome: string | undefined): boolean =>
  codexHome ? samePath(codexHome, account.dir) : account.isMain

const MAX_TITLE_INDEX_MEMO = 32
const titleIndexMemo = new Map<string, { sig: string; resolved: Map<string, string | undefined> }>()

function lastTitleInIndex(raw: string, id: string): string | undefined {
  if (id.includes('"') || id.includes('\\')) {
    let found: string | undefined
    for (const line of raw.split('\n')) {
      if (!line) continue
      try {
        const e = JSON.parse(line) as { id?: unknown; thread_name?: unknown }
        if (e.id === id && typeof e.thread_name === 'string' && e.thread_name) found = e.thread_name
      } catch {}
    }
    return found
  }
  let pos = raw.length
  while (pos > 0) {
    const idx = raw.lastIndexOf(id, pos - 1)
    if (idx < 0) return undefined
    const lineStart = raw.lastIndexOf('\n', idx) + 1
    const nextNl = raw.indexOf('\n', idx)
    const lineEnd = nextNl < 0 ? raw.length : nextNl
    try {
      const e = JSON.parse(raw.slice(lineStart, lineEnd)) as { id?: unknown; thread_name?: unknown }
      if (e.id === id && typeof e.thread_name === 'string' && e.thread_name) return e.thread_name
    } catch {}
    pos = lineStart - 1
  }
  return undefined
}

async function titles(
  dir: string,
  wantedIds: readonly string[],
  problems: string[],
  ref: string,
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!wantedIds.length) return out
  const file = join(dir, 'session_index.jsonl')
  try {
    const st = await stat(file)
    if (st.size > INDEX_MAX) return out
    const sig = `${st.ino}:${st.size}:${st.mtimeMs}`
    let entry = titleIndexMemo.get(file)
    if (entry?.sig !== sig) {
      if (titleIndexMemo.size >= MAX_TITLE_INDEX_MEMO && !titleIndexMemo.has(file)) {
        const oldest = titleIndexMemo.keys().next().value
        if (oldest !== undefined) titleIndexMemo.delete(oldest)
      }
      entry = { sig, resolved: new Map() }
      titleIndexMemo.set(file, entry)
    }
    const missing: string[] = []
    for (const id of wantedIds) {
      if (entry.resolved.has(id)) {
        const cached = entry.resolved.get(id)
        if (cached) out.set(id, cached)
      } else {
        missing.push(id)
      }
    }
    if (missing.length) {
      const raw = await readFile(file, 'utf8')
      for (const id of missing) {
        const name = lastTitleInIndex(raw, id)
        entry.resolved.set(id, name)
        if (name) out.set(id, name)
      }
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT')
      problems.push(
        `${ref}: could not read ${file} (${(err as NodeJS.ErrnoException).code}), so its sessions show their directory names; check that the file is readable`,
      )
  }
  return out
}

export async function codexSessionTitle(dir: string, sessionId: string): Promise<string | undefined> {
  return (await titles(dir, [sessionId], [], '')).get(sessionId)
}

async function fromRollout(
  path: string,
  extra: { pid?: number; guessed: boolean },
  problems: string[],
  ref: string,
): Promise<RawLiveSession | null> {
  const idFromName = ROLLOUT_ID.exec(basename(path))?.[1]
  let head = ''
  let mtime: number | undefined
  try {
    const read = await readHeadWithStat(path)
    head = read.head
    mtime = read.mtimeMs
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT')
      problems.push(
        `${ref}: could not read ${path} (${(err as NodeJS.ErrnoException).code}); check that the file is readable`,
      )
    return null
  }
  const fields = headerFields(head, ['id', 'cwd', 'timestamp'])
  const sessionId = fields.id ?? idFromName
  if (!sessionId) return null
  const cwd = fields.cwd
  const started = fields.timestamp
  const title = cwd ? basename(cwd) : undefined
  return {
    sessionId,
    ...(title ? { title, titleFrom: 'fallback' as const } : {}),
    status: 'unknown',
    ...(cwd ? { cwd } : {}),
    ...(extra.pid !== undefined ? { pid: extra.pid } : {}),
    ...(started ? { startedAt: started } : {}),
    ...(isoOf(mtime) ? { updatedAt: isoOf(mtime) } : {}),
    guessed: extra.guessed,
    transcript: path,
  }
}

async function walkRollouts(dir: string, isRoot: boolean): Promise<string[] | undefined> {
  let entries: import('node:fs').Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return isRoot ? undefined : []
    throw err
  }
  const subdirs: string[] = []
  const files: string[] = []
  for (const e of entries) {
    if (e.isDirectory()) subdirs.push(join(dir, e.name))
    else if (
      e.isFile() &&
      e.name.endsWith('.jsonl') &&
      e.name.startsWith('rollout-') &&
      ROLLOUT_ID.test(e.name)
    ) {
      files.push(join(dir, e.name))
    }
  }
  if (subdirs.length) {
    // WHY: Node's recursive readdir walks the date folders serially.
    const nested = await mapLimit(subdirs, 32, (sub) => walkRollouts(sub, false))
    for (const list of nested) if (list) for (const f of list) files.push(f)
  }
  return files
}

async function newestRollout(
  root: string,
  problems: string[],
  ref: string,
): Promise<{ path: string; mtimeMs: number } | undefined> {
  const paths = await walkRollouts(root, true)
  if (!paths?.length) return undefined
  const stats = await mapLimit(paths, 64, async (path) => {
    try {
      const { mtimeMs } = await stat(path)
      return { path, mtimeMs }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT')
        problems.push(
          `${ref}: could not read ${path} (${(err as NodeJS.ErrnoException).code}); check that the file is readable`,
        )
      return undefined
    }
  })
  let best: { path: string; mtimeMs: number } | undefined
  for (const s of stats) {
    if (s && (!best || s.mtimeMs > best.mtimeMs)) best = s
  }
  return best
}

/** How long after a TUI starts the daemon may create its thread (ADR-0127: about 1 to 2 s with Codex 0.177.4). */
const DAEMON_THREAD_WINDOW_MS = 15_000

export function isCodexDaemon(command: string): boolean {
  if (!runsHost(command, 'codex')) return false
  const argv = hostArgs(command)
  return codexSubcommand(argv, false) === 'app-server' && argv.includes('--managed-daemon')
}

function daemonClaim(argv: readonly string[], exact: boolean): { resumed: string } | 'time' | undefined {
  if (argv.includes('--remote')) return undefined
  const sub = codexSubcommand(argv, exact)
  if (sub === undefined) return 'time'
  if (sub !== 'resume') return undefined
  const id = resumeSubcommandSession(argv)
  return id ? { resumed: id } : undefined
}

/**
 * WHY: ADR-0127. With Codex 0.177.4 a plain `codex` TUI can hand its threads to a shared `app-server --managed-daemon`,
 * which holds every rollout open while the TUI holds none. A thread no TUI or several could claim is left out rather
 * than given to the wrong one.
 */
async function daemonSessions(
  account: Account,
  procs: ProcessView,
  tuis: readonly number[],
  root: string,
  problems: string[],
): Promise<RawLiveSession[]> {
  const daemons = await accountProcesses(
    procs,
    {
      bin: 'codex',
      envName: 'CODEX_HOME',
      belongs: (home) => codexHomeIs(account, home),
      skip: (argv, exact) =>
        codexSubcommand(argv, exact) !== 'app-server' || !argv.includes('--managed-daemon'),
    },
    problems,
  )
  if (!daemons.length) return []
  const held = new Set<string>()
  for (const pid of daemons)
    for (const f of await procs.openFiles(pid))
      if (f.endsWith('.jsonl') && ROLLOUT_ID.test(basename(f)) && isInside(root, f)) held.add(f)
  const threads = (
    await mapLimit([...held], 16, async (path) => {
      try {
        const f = headerFields((await readHeadWithStat(path)).head, ['id', 'timestamp', 'parent_thread_id'])
        const created = f.timestamp ? Date.parse(f.timestamp) : Number.NaN
        if (!f.id || f.parent_thread_id || Number.isNaN(created)) return undefined
        return { path, id: f.id, created }
      } catch {
        return undefined
      }
    })
  ).filter((t) => t !== undefined)
  const tuiInfo = (
    await Promise.all(
      tuis.map(async (pid) => {
        const info = await procs.get(pid)
        const exact = await procs.argv(pid)
        const claim = info && daemonClaim(exact ?? hostArgs(info.command), exact !== undefined)
        return info && claim ? { pid, start: info.startMs, claim } : undefined
      }),
    )
  ).filter((t) => t !== undefined)
  const claims = new Map<string, number[]>()
  for (const t of tuiInfo) {
    const { claim } = t
    const mineNow =
      claim !== 'time'
        ? threads.filter((th) => th.id === claim.resumed)
        : threads.filter(
            // WHY: `ps` truncates the start to the second and the thread comes after the real start.
            (th) => th.created >= t.start && th.created <= t.start + DAEMON_THREAD_WINDOW_MS,
          )
    const first = mineNow.sort((a, b) => a.created - b.created)[0]
    if (first) claims.set(first.path, [...(claims.get(first.path) ?? []), t.pid])
  }
  const out: RawLiveSession[] = []
  for (const [path, pids] of claims) {
    if (pids.length !== 1) continue
    const s = await fromRollout(path, { pid: pids[0]!, guessed: false }, problems, account.ref)
    if (s) out.push(s)
  }
  return out
}

export const codexLiveSessions: LiveSessionReader = {
  family: 'codex',
  async read(account, procs, problems) {
    const mine = await accountProcesses(
      procs,
      {
        bin: 'codex',
        envName: 'CODEX_HOME',
        belongs: (home) => codexHomeIs(account, home),
        skip: (argv, exact) => SERVERS.has(codexSubcommand(argv, exact) ?? ''),
      },
      problems,
    )
    if (!mine.length) return []
    const root = join(account.dir, 'sessions')
    try {
      await readdir(root)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw err
    }
    // WHY: openFiles calls made at the same time share one `lsof`.
    const open = await mapLimit(mine, 32, async (pid) => ({ pid, files: await procs.openFiles(pid) }))
    const matchedFiles: { pid: number; path: string }[] = []
    for (const { pid, files } of open) {
      for (const f of files) {
        if (!f.endsWith('.jsonl') || !ROLLOUT_ID.test(basename(f)) || !isInside(root, f)) continue
        matchedFiles.push({ pid, path: f })
      }
    }
    const parsed = await mapLimit(matchedFiles, 16, ({ pid, path }) =>
      fromRollout(path, { pid, guessed: false }, problems, account.ref),
    )
    const seen = new Set<string>()
    const out: RawLiveSession[] = []
    for (const s of parsed) {
      if (s && !seen.has(s.sessionId)) {
        seen.add(s.sessionId)
        out.push(s)
      }
    }
    const owned = new Set(matchedFiles.map((f) => f.pid))
    const tuis = mine.filter((pid) => !owned.has(pid))
    if (tuis.length) {
      for (const s of await daemonSessions(account, procs, tuis, root, problems)) {
        if (!seen.has(s.sessionId)) {
          seen.add(s.sessionId)
          out.push(s)
        }
      }
    }
    if (!out.length) {
      const newest = await newestRollout(root, problems, account.ref)
      const guess = newest && (await fromRollout(newest.path, { guessed: true }, problems, account.ref))
      if (guess) out.push(guess)
    }
    if (!out.length) return []
    const names = await titles(
      account.dir,
      out.map((s) => s.sessionId),
      problems,
      account.ref,
    )
    for (const s of out) {
      const named = names.get(s.sessionId)
      if (named) {
        s.title = named
        s.titleFrom = 'host'
      }
    }
    return out
  },
}
